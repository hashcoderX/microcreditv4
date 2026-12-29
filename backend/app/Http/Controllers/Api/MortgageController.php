<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Requests\StoreMortgageRequest;
use App\Models\LoanPenaltyRule;
use App\Models\Mortgage;
use App\Models\MortgageAsset;
use App\Models\MortgageGuarantor;
use App\Models\MortgageValuation;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use App\Models\MortgageSchedule;
use App\Models\MortgagePayment;
use App\Models\MortgageDocument;
use App\Models\User;
use Illuminate\Validation\ValidationException;
use App\Services\Penalty\PenaltyFormula;
use App\Services\SmsGatewayService;
use App\Services\WhatsappGatewayService;
use Barryvdh\DomPDF\Facade\Pdf;
use Carbon\Carbon;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Illuminate\Support\Str;

class MortgageController extends Controller
{
    /**
     * @return array<int, string>
     */
    private function supportedPenaltySchemeTypes(): array
    {
        return ['fixed_daily', 'daily_percentage', 'fixed_weekly', 'weekly_percentage', 'one_time', 'monthly_percentage'];
    }

    private function penaltySchemeLabel(string $type): string
    {
        return match ($type) {
            'fixed_daily' => 'Fixed Daily Penalty',
            'daily_percentage' => 'Daily Percentage',
            'fixed_weekly' => 'Fixed Weekly Penalty',
            'weekly_percentage' => 'Weekly Percentage',
            'one_time' => 'One-time Penalty',
            'monthly_percentage' => 'Monthly Percentage Penalty',
            default => 'Penalty Scheme',
        };
    }

    /**
     * @return array{scheme_type:string,value_mode:string,amount_or_rate:float,penalty_base:string}|null
     */
    private function resolveMortgagePenaltyRule(?string $scheme): ?array
    {
        $rawScheme = trim((string) $scheme);
        $normalizedScheme = strtolower($rawScheme);

        if (!Schema::hasTable('loan_penalty_rules')) {
            return null;
        }

        if (preg_match('/^rule_(\d+)$/i', $rawScheme, $matches) === 1) {
            $ruleId = (int) ($matches[1] ?? 0);
            if ($ruleId > 0) {
                $rule = LoanPenaltyRule::query()
                    ->where('id', $ruleId)
                    ->where('applicable_for', 'mortgage')
                    ->where('is_active', true)
                    ->first();

                if ($rule) {
                    $type = strtolower(trim((string) ($rule->penalty_type ?? 'daily_percentage')));
                    if (!in_array($type, $this->supportedPenaltySchemeTypes(), true)) {
                        $type = 'daily_percentage';
                    }

                    $defaultMode = in_array($type, ['daily_percentage', 'weekly_percentage', 'monthly_percentage'], true)
                        ? 'percentage'
                        : 'amount';
                    $valueMode = strtolower(trim((string) ($rule->value_mode ?? $defaultMode)));
                    if (!in_array($valueMode, ['amount', 'percentage'], true)) {
                        $valueMode = $defaultMode;
                    }

                    return [
                        'scheme_type' => $type,
                        'value_mode' => $valueMode,
                        'amount_or_rate' => max((float) ($rule->amount_or_rate ?? 0), 0),
                        'penalty_base' => in_array((string) ($rule->penalty_base ?? ''), ['installment_amount', 'arrears_amount', 'loan_amount'], true)
                            ? (string) $rule->penalty_base
                            : 'installment_amount',
                    ];
                }
            }
        }

        if (!in_array($normalizedScheme, $this->supportedPenaltySchemeTypes(), true)) {
            return null;
        }

        $rule = LoanPenaltyRule::query()
            ->where('applicable_for', 'mortgage')
            ->where('penalty_type', $normalizedScheme)
            ->where('is_active', true)
            ->orderBy('display_order')
            ->orderBy('id')
            ->first();

        if (!$rule) {
            return null;
        }

        $defaultMode = in_array($normalizedScheme, ['daily_percentage', 'weekly_percentage', 'monthly_percentage'], true)
            ? 'percentage'
            : 'amount';
        $valueMode = strtolower(trim((string) ($rule->value_mode ?? $defaultMode)));
        if (!in_array($valueMode, ['amount', 'percentage'], true)) {
            $valueMode = $defaultMode;
        }

        return [
            'scheme_type' => $normalizedScheme,
            'value_mode' => $valueMode,
            'amount_or_rate' => max((float) ($rule->amount_or_rate ?? 0), 0),
            'penalty_base' => in_array((string) ($rule->penalty_base ?? ''), ['installment_amount', 'arrears_amount', 'loan_amount'], true)
                ? (string) $rule->penalty_base
                : 'installment_amount',
        ];
    }

    public function penaltySchemes(Request $request): JsonResponse
    {
        if (!Schema::hasTable('loan_penalty_rules')) {
            return response()->json([
                'source' => 'table_missing',
                'schemes' => [],
            ]);
        }

        $allowedTypes = $this->supportedPenaltySchemeTypes();
        $schemes = [];

        $rules = LoanPenaltyRule::query()
            ->where('applicable_for', 'mortgage')
            ->where('is_active', true)
            ->orderBy('display_order')
            ->orderBy('id')
            ->get(['id', 'identification', 'penalty_type', 'value_mode', 'amount_or_rate', 'penalty_base']);

        foreach ($rules as $rule) {
            $penaltyType = strtolower(trim((string) ($rule->penalty_type ?? '')));
            if (!in_array($penaltyType, $allowedTypes, true)) {
                continue;
            }

            $valueMode = strtolower(trim((string) ($rule->value_mode ?? '')));
            $labelBase = trim((string) ($rule->identification ?? ''));
            $value = 'rule_' . (int) ($rule->id ?? 0);
            if ($value === 'rule_0') {
                continue;
            }

            $schemes[] = [
                'value' => $value,
                'penalty_type' => $penaltyType,
                'label' => $labelBase !== ''
                    ? ($labelBase . ' - ' . $this->penaltySchemeLabel($penaltyType))
                    : $this->penaltySchemeLabel($penaltyType),
                'value_mode' => in_array($valueMode, ['amount', 'percentage'], true) ? $valueMode : null,
                'amount_or_rate' => is_numeric($rule->amount_or_rate ?? null) ? (float) $rule->amount_or_rate : null,
                'penalty_base' => in_array((string) ($rule->penalty_base ?? ''), ['installment_amount', 'arrears_amount', 'loan_amount'], true)
                    ? (string) $rule->penalty_base
                    : 'installment_amount',
            ];
        }

        return response()->json([
            'source' => 'loan_penalty_rules',
            'schemes' => $schemes,
        ]);
    }

    private function generateUniqueMortgageQrCode(int $mortgageId): string
    {
        do {
            $candidate = sprintf('MQR-%d-%s', $mortgageId, strtoupper(Str::random(10)));
            $exists = Mortgage::query()
                ->where('mortgage_qr_code', $candidate)
                ->exists();
        } while ($exists);

        return $candidate;
    }

    private function userHasKeyword(?object $user, array $keywords): bool
    {
        if (!$user) {
            return false;
        }

        $normalizedKeywords = array_map(
            static fn (string $keyword) => strtolower(trim($keyword)),
            $keywords
        );

        $matchesKeyword = static function (string $value) use ($normalizedKeywords): bool {
            $normalized = strtolower(trim($value));
            if ($normalized === '') {
                return false;
            }

            foreach ($normalizedKeywords as $keyword) {
                if ($keyword !== '' && str_contains($normalized, $keyword)) {
                    return true;
                }
            }

            return false;
        };

        if ($matchesKeyword((string) optional($user->designation)->name)) {
            return true;
        }

        if (!method_exists($user, 'roles')) {
            return false;
        }

        foreach ($user->roles()->pluck('name') as $roleName) {
            if ($matchesKeyword((string) $roleName)) {
                return true;
            }
        }

        return false;
    }

    private function resolveBranchManagerForBranch(int $branchId): ?User
    {
        if ($branchId <= 0) {
            return null;
        }

        return User::query()
            ->with(['designation:id,name'])
            ->where('branch_id', $branchId)
            ->where(function ($query) {
                $query
                    ->whereHas('designation', function ($designationQuery) {
                        $designationQuery->whereRaw('LOWER(name) LIKE ?', ['%branch manager%']);
                    })
                    ->orWhereHas('roles', function ($roleQuery) {
                        $roleQuery->whereRaw('LOWER(name) LIKE ?', ['%branch manager%']);
                    });
            })
            ->orderBy('id')
            ->first();
    }

    private function sendMortgageApprovalSms(Mortgage $mortgage): void
    {
        try {
            $mortgage->loadMissing('customer:id,first_name,last_name,phone');
            $phone = trim((string) ($mortgage->customer?->phone ?? ''));
            if ($phone === '') {
                return;
            }

            $customerName = trim(((string) ($mortgage->customer?->first_name ?? '')) . ' ' . ((string) ($mortgage->customer?->last_name ?? '')));
            $amount = (float) ($mortgage->approved_amount ?? $mortgage->requested_amount ?? 0);

            /** @var SmsGatewayService $smsService */
            $smsService = app(SmsGatewayService::class);
            $smsMessage = $smsService->buildMortgageApprovalMessage([
                'customer_name' => $customerName !== '' ? $customerName : 'Customer',
                'module' => 'Mortgage',
                'amount' => number_format($amount, 2, '.', ''),
                'date' => now()->toDateString(),
                'reference' => 'MORT-' . (int) $mortgage->id,
            ]);

            $smsResult = $smsService->send($phone, $smsMessage, [
                'module' => 'Mortgage Approval',
                'reference' => 'MORT-' . (int) $mortgage->id,
                'customer_name' => $customerName !== '' ? $customerName : 'Customer',
                'branch_id' => (int) ($mortgage->branch_id ?? 0),
                'user_id' => (int) ($mortgage->updated_by ?? $mortgage->created_by ?? 0),
            ]);
            if (!($smsResult['ok'] ?? false)) {
                Log::warning('Mortgage approval SMS failed', [
                    'mortgage_id' => (int) $mortgage->id,
                    'phone' => $phone,
                    'result' => $smsResult,
                ]);
            }
        } catch (\Throwable $exception) {
            Log::warning('Mortgage approval SMS dispatch exception', [
                'mortgage_id' => (int) $mortgage->id,
                'error' => $exception->getMessage(),
            ]);
        }
    }

    private function isAdminUser(?object $user): bool
    {
        if (!$user) {
            return false;
        }

        if (method_exists($user, 'isSystemAdmin') && $user->isSystemAdmin()) {
            return true;
        }

        $designationName = strtolower(trim((string) optional($user->designation)->name));
        if ($designationName !== '' && str_contains($designationName, 'admin')) {
            return true;
        }

        if (!method_exists($user, 'roles')) {
            return false;
        }

        foreach ($user->roles()->pluck('name') as $roleName) {
            $normalized = strtolower(trim((string) $roleName));
            if ($normalized !== '' && str_contains($normalized, 'admin')) {
                return true;
            }
        }

        return false;
    }

    private function canDeleteMortgage(?object $user): bool
    {
        if (!$user) {
            return false;
        }

        if (method_exists($user, 'isSystemAdmin') && $user->isSystemAdmin()) {
            return true;
        }

        $matchesRole = static function (string $name): bool {
            $normalized = strtolower(trim($name));

            return in_array($normalized, ['admin', 'superadmin', 'super admin'], true);
        };

        $designationName = (string) optional($user->designation)->name;
        if ($matchesRole($designationName)) {
            return true;
        }

        if (!method_exists($user, 'roles')) {
            return false;
        }

        foreach ($user->roles()->pluck('name') as $roleName) {
            if ($matchesRole((string) $roleName)) {
                return true;
            }
        }

        return false;
    }

    private function scopedBranchId(Request $request): ?int
    {
        $requestedBranchId = (int) ($request->get('branch_id', 0));

        if ($this->isAdminUser($request->user())) {
            return $requestedBranchId > 0 ? $requestedBranchId : null;
        }

        $branchId = (int) ($request->user()?->branch_id ?? 0);
        return $branchId > 0 ? $branchId : null;
    }

    private function applyMortgageBranchScope($query, Request $request, string $column = 'branch_id')
    {
        $branchId = $this->scopedBranchId($request);
        if ($branchId !== null) {
            $query->where($column, $branchId);
        }

        return $query;
    }

    private function resolveMortgageOrFail(Request $request, int $id, array $with = []): Mortgage
    {
        $query = Mortgage::query();
        if (!empty($with)) {
            $query->with($with);
        }

        $this->applyMortgageBranchScope($query, $request);

        return $query->findOrFail($id);
    }

    private function resolveMortgageGraceDays(Mortgage $mortgage): int
    {
        static $hasGraceDaysColumn = null;

        if ($hasGraceDaysColumn === null) {
            $hasGraceDaysColumn = Schema::hasColumn('mortgages', 'penalty_grace_days');
        }

        if ($hasGraceDaysColumn) {
            return max(0, (int) ($mortgage->getAttribute('penalty_grace_days') ?? 0));
        }

        return 0;
    }

    /**
     * Arrears of a mortgage by the contract rule (same as the Payment History pop-up and the Arrears checker):
     * installments whose due date + grace days has passed (start date + 1 period for each installment)
     * minus everything paid, kept between 0 and the contract balance.
     *
     * The saved mortgage_schedules rows are not used: on mortgages entered after they started, those rows
     * were dated from the entry day, so they showed nothing late and the whole payoff was booked as arrears.
     */
    private function computeMortgageArrearsByDate(Mortgage $mortgage, Carbon $asOfDate): float
    {
        $asOf = $asOfDate->copy()->startOfDay();
        $graceDays = $this->resolveMortgageGraceDays($mortgage);
        $schedule = $this->mortgageContractSchedule($mortgage);
        if ($schedule === []) {
            return 0.0;
        }

        $contractTotal = round(array_sum(array_column($schedule, 'amount')), 2);
        $paid = round((float) MortgagePayment::query()->where('mortgage_id', $mortgage->id)->sum('amount'), 2);

        $dueTotal = 0.0;
        foreach ($schedule as $row) {
            if ($asOf->gt($row['due_date']->copy()->addDays($graceDays))) {
                $dueTotal = round($dueTotal + $row['amount'], 2);
            }
        }
        $balance = round(max($contractTotal - $paid, 0), 2);

        return round(min(max($dueTotal - $paid, 0), $balance), 2);
    }

    /**
     * Read-only: mortgage arrears by the contract rule of the Payment History pop-up
     * (installments past due date + grace - everything paid, kept between 0 and what is owed),
     * next to the value the mortgage screens work out (unpaid schedule rows). Nothing is saved.
     * Used by the Arrears checker (App\Services\Arrears\ArrearsChecker).
     *
     * @return array{arrears: float, screen_arrears: float, due_total: float, paid_total: float, contract_total: float, balance: float, installments_due: int, installments_total: int, grace_days: int, next_due_date: ?string}
     */
    public function contractArrearsCheck(Mortgage $mortgage, Carbon $asOf): array
    {
        $asOf = $asOf->copy()->startOfDay();
        $graceDays = $this->resolveMortgageGraceDays($mortgage);
        $schedule = $this->mortgageContractSchedule($mortgage);
        $contractTotal = round(array_sum(array_column($schedule, 'amount')), 2);
        $paid = round((float) MortgagePayment::query()->where('mortgage_id', $mortgage->id)->sum('amount'), 2);

        $dueTotal = 0.0;
        $dueCount = 0;
        $nextDue = null;
        foreach ($schedule as $row) {
            if ($asOf->gt($row['due_date']->copy()->addDays($graceDays))) {
                $dueTotal = round($dueTotal + $row['amount'], 2);
                $dueCount++;
            } elseif ($nextDue === null) {
                $nextDue = $row['due_date']->toDateString();
            }
        }
        $balance = round(max($contractTotal - $paid, 0), 2);

        return [
            'arrears' => round(min(max($dueTotal - $paid, 0), $balance), 2),
            'screen_arrears' => $this->computeMortgageArrearsByDate($mortgage, $asOf),
            'due_total' => $dueTotal,
            'paid_total' => $paid,
            'contract_total' => $contractTotal,
            'balance' => $balance,
            'installments_due' => $dueCount,
            'installments_total' => count($schedule),
            'grace_days' => $graceDays,
            'next_due_date' => $nextDue,
        ];
    }

    private function applyAutomaticMortgageArrearsAccrual(Mortgage $mortgage, ?Carbon $asOfDate = null): void
    {
        if (in_array((string) ($mortgage->status ?? ''), ['draft', 'submitted', 'rejected', 'settled'], true)) {
            return;
        }

        $asOf = $asOfDate
            ? $asOfDate->copy()->startOfDay()
            : Carbon::parse(Carbon::now((string) config('app.business_timezone', 'Asia/Colombo'))->toDateString())->startOfDay();
        $computedArrears = $this->computeMortgageArrearsByDate($mortgage, $asOf);
        $currentArrears = round(max((float) ($mortgage->arrears_amount ?? 0), 0), 2);

        if (abs($computedArrears - $currentArrears) <= 0.009) {
            return;
        }

        $mortgage->setAttribute('arrears_amount', $computedArrears);
        $mortgage->save();
    }

    /**
     * Live snapshot for the Mortgages main page (Summary cards).
     *
     * - Running mortgages: status approved / released / active / arrears (settled = paid off).
     * - Outstanding: due principal + interest due (the same figures storePayment uses for a full settlement).
     *   Fixed interest: capital + contract interest still owed (= contract total - paid).
     *   Reducing balance: capital left + the current period's interest.
     * - Asset value: due principal (capital still out, unpaid interest added to it is included).
     * - Imagine profit: interest in the contract schedule of the running mortgages.
     * - Collection / profit: payments in the date range (profit = interest taken, as in the profit report).
     */
    public function summarySnapshot(Request $request): JsonResponse
    {
        $today = Carbon::parse(Carbon::now((string) config('app.business_timezone', 'Asia/Colombo'))->toDateString())->startOfDay();
        $todayText = $today->toDateString();
        $monthStart = $today->copy()->startOfMonth()->toDateString();

        $activeQuery = Mortgage::query()->whereIn('status', ['approved', 'released', 'active', 'arrears']);
        $this->applyMortgageBranchScope($activeQuery, $request);
        $active = $activeQuery->get(['id', 'approved_amount', 'requested_amount', 'due_amount', 'due_interest_amount', 'arrears_amount']);

        $principalPaid = [];
        $scheduleInterest = [];
        if ($active->isNotEmpty()) {
            $ids = $active->pluck('id');
            $principalPaid = MortgagePayment::query()
                ->whereIn('mortgage_id', $ids)
                ->groupBy('mortgage_id')
                ->selectRaw('mortgage_id, COALESCE(SUM(principal_amount), 0) AS total')
                ->pluck('total', 'mortgage_id')
                ->all();
            $scheduleInterest = MortgageSchedule::query()
                ->whereIn('mortgage_id', $ids)
                ->groupBy('mortgage_id')
                ->selectRaw('mortgage_id, COALESCE(SUM(interest), 0) AS total')
                ->pluck('total', 'mortgage_id')
                ->all();
        }

        $outstanding = 0.0;
        $assetValue = 0.0;
        $imagineProfit = 0.0;
        $arrears = 0.0;
        $inArrears = 0;
        foreach ($active as $mortgage) {
            // due_amount is empty only before the first payment: then the capital not yet paid is still out.
            $duePrincipal = \App\Services\Reports\PortfolioTotals::mortgageCapitalOwed($mortgage, (float) ($principalPaid[$mortgage->id] ?? 0));
            $dueInterest = max((float) ($mortgage->due_interest_amount ?? 0), 0);

            $outstanding += $duePrincipal + $dueInterest;
            $assetValue += $duePrincipal;
            $imagineProfit += max((float) ($scheduleInterest[$mortgage->id] ?? 0), 0);
            $mortgageArrears = max((float) ($mortgage->arrears_amount ?? 0), 0);
            $arrears += $mortgageArrears;
            if ($mortgageArrears > 0.009) {
                $inArrears++;
            }
        }

        $profitSql = $this->mortgagePaymentEffectiveProfitSql();
        $paymentTotals = function (string $from, string $to) use ($request, $profitSql): array {
            $query = MortgagePayment::query()
                ->join('mortgages', 'mortgages.id', '=', 'mortgage_payments.mortgage_id')
                ->whereBetween('mortgage_payments.paid_date', [$from, $to]);
            $this->applyMortgageBranchScope($query, $request, 'mortgages.branch_id');

            $row = $query->selectRaw("
                COALESCE(SUM(mortgage_payments.amount), 0) AS cash,
                COALESCE(SUM({$profitSql}), 0) AS profit,
                SUM(CASE WHEN mortgage_payments.amount > 0 THEN 1 ELSE 0 END) AS payments
            ")->first();

            return [
                'collection' => round((float) ($row->cash ?? 0), 2),
                'profit' => round((float) ($row->profit ?? 0), 2),
                'payments' => (int) ($row->payments ?? 0),
            ];
        };

        $todayTotals = $paymentTotals($todayText, $todayText);
        $monthTotals = $paymentTotals($monthStart, $todayText);

        return response()->json([
            'as_of' => $todayText,
            'month_start' => $monthStart,
            'active_mortgages' => $active->count(),
            'mortgages_in_arrears' => $inArrears,
            'total_outstanding' => round($outstanding, 2),
            'total_arrears' => round($arrears, 2),
            'asset_value' => round($assetValue, 2),
            'imagine_profit' => round($imagineProfit, 2),
            'today_collection' => $todayTotals['collection'],
            'today_profit' => $todayTotals['profit'],
            'today_payments' => $todayTotals['payments'],
            'month_collection' => $monthTotals['collection'],
            'month_profit' => $monthTotals['profit'],
            'month_payments' => $monthTotals['payments'],
        ]);
    }

    // List mortgages
    public function index(Request $request): JsonResponse
    {
        $perPage = (int)($request->get('per_page', 20));
        $query = Mortgage::with(['customer', 'asset', 'valuation', 'guarantors'])->orderBy('id', 'desc');

        $this->applyMortgageBranchScope($query, $request);

        if ($request->filled('id')) {
            $query->where('id', (int)$request->get('id'));
        }

        if ($request->filled('nic')) {
            $nic = $request->get('nic');
            $query->whereExists(function ($sub) use ($nic) {
                $sub->select('id')
                    ->from('customers')
                    ->whereColumn('customers.id', 'mortgages.customer_id')
                    ->where('customers.nic_passport', 'like', "%$nic%");
            });
        }

        if ($request->filled('mobile')) {
            $mobile = $request->get('mobile');
            $query->whereExists(function ($sub) use ($mobile) {
                $sub->select('id')
                    ->from('customers')
                    ->whereColumn('customers.id', 'mortgages.customer_id')
                    ->where('customers.phone', 'like', "%$mobile%");
            });
        }

        if ($request->filled('vehicle_no')) {
            $vehicle = $request->get('vehicle_no');
            $query->whereExists(function ($sub) use ($vehicle) {
                $sub->select('id')
                    ->from('mortgage_assets')
                    ->whereColumn('mortgage_assets.mortgage_id', 'mortgages.id')
                    ->where('mortgage_assets.vehicle_reg_no', 'like', "%$vehicle%");
            });
        }

        if ($request->filled('deed_no')) {
            $deed = $request->get('deed_no');
            $query->whereExists(function ($sub) use ($deed) {
                $sub->select('id')
                    ->from('mortgage_assets')
                    ->whereColumn('mortgage_assets.mortgage_id', 'mortgages.id')
                    ->where('mortgage_assets.deed_number', 'like', "%$deed%");
            });
        }

        if ($request->filled('status')) {
            $query->where('status', (string) $request->get('status'));
        }

        if ($request->boolean('with_payment_totals')) {
            $query->withSum('payments as total_paid_amount', 'amount');
        }

        $query->withMax('payments as last_paid_date', 'paid_date');

        $data = $query->paginate($perPage);

        $data->getCollection()->transform(function (Mortgage $mortgage) {
            $this->applyAutomaticMortgageArrearsAccrual($mortgage);

            $rule = $this->resolveMortgagePenaltyRule((string) ($mortgage->penalty_scheme ?? ''));
            if ($rule) {
                $mortgage->setAttribute('penalty_scheme_type', (string) ($rule['scheme_type'] ?? ''));
                $mortgage->setAttribute('penalty_value_mode', (string) ($rule['value_mode'] ?? 'percentage'));
                $mortgage->setAttribute('penalty_amount_or_rate', (float) ($rule['amount_or_rate'] ?? 0));
                $mortgage->setAttribute('penalty_base', (string) ($rule['penalty_base'] ?? 'installment_amount'));
            } else {
                $fallbackRate = max((float) ($mortgage->penalty_rate ?? 0), 0);
                $mortgage->setAttribute('penalty_scheme_type', null);
                $mortgage->setAttribute('penalty_value_mode', 'percentage');
                $mortgage->setAttribute('penalty_amount_or_rate', $fallbackRate);
                $mortgage->setAttribute('penalty_base', 'installment_amount');
            }

            return $mortgage;
        });

        return response()->json($data);
    }

    // Create mortgage (persist)
    public function store(StoreMortgageRequest $request): JsonResponse
    {
        $user = $request->user();
        
        if (!$user) {
            return response()->json(['message' => 'Unauthorized'], 401);
        }
        
        $validated = $request->validated();

        try {
            return DB::transaction(function () use ($validated, $user) {
                Log::info('Creating mortgage with data:', $validated);

                $installmentAmount = $this->calculateInstallmentAmount($validated);
                
                // Check if customer exists
                $customer = \App\Models\Customer::find($validated['customer_id']);
                if (!$customer) {
                    throw new \Exception('Customer not found');
                }

                if (!$this->isAdminUser($user)) {
                    $userBranchId = (int) ($user->branch_id ?? 0);
                    $customerBranchId = (int) ($customer->branch_id ?? 0);

                    if ($userBranchId > 0 && $customerBranchId > 0 && $userBranchId !== $customerBranchId) {
                        throw new \Exception('You can create mortgages only for customers in your branch');
                    }
                }

                $resolvedBranchId = (int) ($user->branch_id ?? $customer->branch_id ?? 1);
                $entryOfficerName = trim((string) ($validated['entry_officer_name'] ?? $user->name ?? ''));
                $entryOfficerDesignation = trim((string) ($validated['entry_officer_designation'] ?? optional($user->designation)->name ?? ''));

                $responsibleManagerId = (int) ($validated['responsible_manager_user_id'] ?? 0);
                $responsibleManagerName = trim((string) ($validated['responsible_manager_name'] ?? ''));

                $creatorIsOfficer = $this->userHasKeyword($user, ['officer']);
                if ($creatorIsOfficer && ($responsibleManagerId <= 0 || $responsibleManagerName === '')) {
                    $manager = $this->resolveBranchManagerForBranch($resolvedBranchId);
                    if ($manager) {
                        $responsibleManagerId = (int) $manager->id;
                        $responsibleManagerName = trim((string) ($manager->name ?? ''));
                    }
                }
                
            $mortgage = Mortgage::create([
                'tenant_id' => (int) ($user->tenant_id ?? 1),
                'branch_id' => $resolvedBranchId,
                'customer_id' => $validated['customer_id'],
                'mortgage_type' => $validated['mortgage_type'],
                'requested_amount' => $validated['requested_amount'],
                'approved_amount' => $validated['approved_amount'] ?? null,
                'interest_rate' => $validated['interest_rate'],
                'interest_type' => $validated['interest_type'],
                'tenure_months' => $validated['tenure_months'],
                'installment_frequency' => $validated['installment_frequency'],
                'interest_calculation_frequency' => $validated['interest_calculation_frequency'],
                'installment_amount' => $installmentAmount,
                'penalty_scheme' => isset($validated['penalty_scheme'])
                    ? trim((string) $validated['penalty_scheme'])
                    : null,
                'penalty_rate' => $validated['penalty_rate'] ?? 0,
                'processing_fee' => $validated['processing_fee'] ?? 0,
                'document_charges' => $validated['document_charges'] ?? 0,
                'stamp_charges' => $validated['stamp_charges'] ?? 0,
                'additional_charges' => $validated['additional_charges'] ?? 0,
                'insurance_fee' => $validated['insurance_fee'] ?? 0,
                'start_date' => $validated['start_date'] ?? null,
                'previous_mortgages' => isset($validated['previous_mortgages'])
                    ? trim((string) $validated['previous_mortgages'])
                    : null,
                'status' => 'draft',
                'created_by' => $user->id,
                'entry_officer_name' => $entryOfficerName !== '' ? $entryOfficerName : null,
                'entry_officer_designation' => $entryOfficerDesignation !== '' ? $entryOfficerDesignation : null,
                'responsible_manager_user_id' => $responsibleManagerId > 0 ? $responsibleManagerId : null,
                'responsible_manager_name' => $responsibleManagerName !== '' ? $responsibleManagerName : null,
            ]);

            if (!empty($validated['asset'])) {
                $assetData = [
                    'mortgage_id' => $mortgage->id,
                    'asset_type' => $validated['asset']['asset_type'] ?? 'land',
                    'description' => $validated['asset']['description'] ?? '',
                    'ownership_type' => $validated['asset']['ownership_type'] ?? 'single',
                    'address' => $validated['asset']['physical']['address'] ?? $validated['asset']['address'] ?? null,
                    'deed_number' => $validated['asset']['legal']['deed_number'] ?? $validated['asset']['deed_number'] ?? null,
                    'deed_date' => isset($validated['asset']['legal']['deed_date']) ? $validated['asset']['legal']['deed_date'] : (isset($validated['asset']['deed_date']) ? $validated['asset']['deed_date'] : null),
                    'survey_plan_number' => $validated['asset']['legal']['survey_plan_number'] ?? $validated['asset']['survey_plan_number'] ?? null,
                    'registration_office' => $validated['asset']['legal']['registration_office'] ?? $validated['asset']['registration_office'] ?? null,
                    'lawyer_name' => $validated['asset']['legal']['lawyer_name'] ?? null,
                    'land_size_or_area' => $validated['asset']['physical']['area'] ?? $validated['asset']['land_size_or_area'] ?? null,
                    'boundaries' => $validated['asset']['physical']['boundaries'] ?? null,
                    'vehicle_reg_no' => $validated['asset']['vehicle']['registration_number'] ?? $validated['asset']['vehicle_reg_no'] ?? null,
                    'engine_no' => $validated['asset']['vehicle']['engine_number'] ?? $validated['asset']['engine_no'] ?? null,
                    'chassis_no' => $validated['asset']['vehicle']['chassis_number'] ?? $validated['asset']['chassis_no'] ?? null,
                    'created_by' => $user->id,
                ];

                if (Schema::hasColumn('mortgage_assets', 'manufacture_year')) {
                    $assetData['manufacture_year'] = $validated['asset']['vehicle']['manufacture_year'] ?? null;
                }

                MortgageAsset::create($assetData);
            }

            $valuationSource = $validated['asset']['valuation'] ?? $validated['valuation'] ?? null;
            if (!empty($valuationSource)) {
                MortgageValuation::create([
                    'mortgage_id' => $mortgage->id,
                    'market_value' => $valuationSource['market_value'] ?? null,
                    'forced_sale_value' => $valuationSource['forced_sale_value'] ?? null,
                    'valuation_date' => $valuationSource['valuation_date'] ?? null,
                    'valuer_name' => $valuationSource['valuer_name'] ?? null,
                    'remarks' => null,
                ]);
            }

            $normalizedGuarantors = [];

            $collectGuarantor = function (array $raw, string $keyPrefix) use (&$normalizedGuarantors): void {
                $name = trim((string) ($raw['name'] ?? $raw['full_name'] ?? ''));
                $nic = trim((string) ($raw['nic'] ?? ''));
                $relationship = trim((string) ($raw['relationship'] ?? ''));
                $address = trim((string) ($raw['address'] ?? ''));
                $contact = trim((string) ($raw['contact_number'] ?? ''));
                $incomeRaw = $raw['income'] ?? $raw['monthly_income'] ?? null;

                $incomeProvided = !is_null($incomeRaw) && trim((string) $incomeRaw) !== '';
                $income = $incomeProvided ? (float) $incomeRaw : null;

                $hasAny =
                    $name !== '' ||
                    $nic !== '' ||
                    $relationship !== '' ||
                    $address !== '' ||
                    $contact !== '' ||
                    $incomeProvided;

                if (!$hasAny) {
                    return;
                }

                $errors = [];
                if ($name === '') {
                    $errors["{$keyPrefix}.name"] = ['Guarantor name is required.'];
                }
                if ($nic === '') {
                    $errors["{$keyPrefix}.nic"] = ['Guarantor NIC or passport is required.'];
                }
                if ($relationship === '') {
                    $errors["{$keyPrefix}.relationship"] = ['Guarantor relationship is required.'];
                }
                if ($address === '') {
                    $errors["{$keyPrefix}.address"] = ['Guarantor address is required.'];
                }
                if (!$incomeProvided || $income <= 0) {
                    $errors["{$keyPrefix}.income"] = ['Guarantor monthly income must be greater than zero.'];
                }

                if (!empty($errors)) {
                    throw ValidationException::withMessages($errors);
                }

                $normalizedGuarantors[] = [
                    'name' => $name,
                    'nic' => $nic,
                    'relationship' => $relationship,
                    'address' => $address,
                    'income' => $income,
                    'contact_number' => $contact !== '' ? $contact : null,
                ];
            };

            if (!empty($validated['guarantors']) && is_array($validated['guarantors'])) {
                foreach ($validated['guarantors'] as $index => $g) {
                    if (!is_array($g)) {
                        continue;
                    }
                    $collectGuarantor($g, "guarantors.{$index}");
                }
            }

            // Backward compatibility for older clients that still post co_borrower.
            if (!empty($validated['co_borrower']) && is_array($validated['co_borrower'])) {
                $collectGuarantor($validated['co_borrower'], 'co_borrower');
            }

            foreach ($normalizedGuarantors as $g) {
                MortgageGuarantor::create([
                    'mortgage_id' => $mortgage->id,
                    'name' => $g['name'],
                    'nic' => $g['nic'],
                    'relationship' => $g['relationship'],
                    'address' => $g['address'],
                    'income' => $g['income'],
                    'contact_number' => $g['contact_number'],
                ]);
            }

            return response()->json([
                'id' => $mortgage->id,
                'status' => $mortgage->status,
            ], 201);
        });
        } catch (\Exception $e) {
            Log::error('Mortgage creation failed:', [
                'message' => $e->getMessage(),
                'trace' => $e->getTraceAsString(),
                'user_id' => $user ? $user->id : null,
                'validated_data' => $validated
            ]);
            
            return response()->json([
                'message' => 'Failed to create mortgage',
                'error' => $e->getMessage(),
                'line' => $e->getLine(),
                'file' => basename($e->getFile())
            ], 500);
        }
    }

    // Show mortgage
    public function show(Request $request, int $id): JsonResponse
    {
        $mortgage = $this->resolveMortgageOrFail($request, $id, ['customer', 'asset', 'valuation', 'guarantors']);
        $mortgage->loadSum('payments as total_paid_amount', 'amount');
        $this->applyAutomaticMortgageArrearsAccrual($mortgage);

        $rule = $this->resolveMortgagePenaltyRule((string) ($mortgage->penalty_scheme ?? ''));
        if ($rule) {
            $mortgage->setAttribute('penalty_scheme_type', (string) ($rule['scheme_type'] ?? ''));
            $mortgage->setAttribute('penalty_value_mode', (string) ($rule['value_mode'] ?? 'percentage'));
            $mortgage->setAttribute('penalty_amount_or_rate', (float) ($rule['amount_or_rate'] ?? 0));
            $mortgage->setAttribute('penalty_base', (string) ($rule['penalty_base'] ?? 'installment_amount'));
        } else {
            $fallbackRate = max((float) ($mortgage->penalty_rate ?? 0), 0);
            $mortgage->setAttribute('penalty_scheme_type', null);
            $mortgage->setAttribute('penalty_value_mode', 'percentage');
            $mortgage->setAttribute('penalty_amount_or_rate', $fallbackRate);
            $mortgage->setAttribute('penalty_base', 'installment_amount');
        }

        return response()->json($mortgage);
    }

    public function destroy(Request $request, int $id): JsonResponse
    {
        if (!$this->canDeleteMortgage($request->user())) {
            return response()->json([
                'message' => 'Only Admin or Super Admin can delete mortgages.',
            ], 403);
        }

        $mortgage = $this->resolveMortgageOrFail($request, $id);
        $mortgageId = (int) $mortgage->id;

        $deletedPayments = 0;
        $deletedSchedules = 0;

        DB::transaction(function () use ($mortgage, $mortgageId, &$deletedPayments, &$deletedSchedules): void {
            foreach (MortgageDocument::where('mortgage_id', $mortgageId)->get() as $document) {
                $path = trim((string) $document->file_path);
                if ($path !== '' && Storage::disk('public')->exists($path)) {
                    Storage::disk('public')->delete($path);
                }
            }

            $deletedPayments = MortgagePayment::where('mortgage_id', $mortgageId)->delete();
            $deletedSchedules = MortgageSchedule::where('mortgage_id', $mortgageId)->delete();

            $mortgage->delete();
        });

        return response()->json([
            'message' => 'Mortgage and related payment history deleted successfully.',
            'deleted_payments' => $deletedPayments,
            'deleted_schedules' => $deletedSchedules,
        ]);
    }

    private function calculateInstallmentAmount(array $validated): float
    {
        $principal = (float) ($validated['approved_amount'] ?? 0);
        if ($principal <= 0) {
            $principal = (float) ($validated['requested_amount'] ?? 0);
        }

        $ratePercent = (float) ($validated['interest_rate'] ?? 0);
        $tenureMonths = max(1, (int) ($validated['tenure_months'] ?? 1));
        $interestType = (string) ($validated['interest_type'] ?? 'fixed');
        $installmentFrequency = (string) ($validated['installment_frequency'] ?? 'monthly');
        $interestCalculationFrequency = (string) ($validated['interest_calculation_frequency'] ?? 'monthly');

        $installmentsPerYear = $this->installmentsPerYear($installmentFrequency);
        $calcPeriodsPerYear = $this->installmentsPerYear($interestCalculationFrequency);

        $years = $tenureMonths / 12;
        $installmentCount = max(1, (int) ceil($years * $installmentsPerYear));

        $annualRate = max($ratePercent, 0) / 100;
        $periodRate = $this->getPeriodInterestRate($ratePercent, $interestCalculationFrequency, $installmentFrequency);

        if ($interestType === 'reducing') {
            if ($periodRate <= 0) {
                return round($principal / $installmentCount, 2);
            }

            $pow = pow(1 + $periodRate, $installmentCount);
            $installment = $principal * $periodRate * $pow / ($pow - 1);
            return round($installment, 2);
        }

        // Fixed/flat interest uses period rate over configured calculation periods.
        $calculationPeriodsInTenure = max(1, (int) ceil($years * $calcPeriodsPerYear));
        $calculationPeriodRate = $calcPeriodsPerYear > 0 ? ($annualRate / $calcPeriodsPerYear) : 0;
        $totalInterest = $principal * $calculationPeriodRate * $calculationPeriodsInTenure;
        $installment = ($principal + $totalInterest) / $installmentCount;
        return round($installment, 2);
    }

    public function payments(Request $request, int $id): JsonResponse
    {
        $mortgage = $this->resolveMortgageOrFail($request, $id);

        $payments = MortgagePayment::where('mortgage_id', $mortgage->id)
            ->orderBy('paid_date', 'asc')
            ->get()
            ->map(function ($p) {
                return [
                    'id' => $p->id,
                    'paid_date' => $p->paid_date?->format('Y-m-d'),
                    'amount' => $p->amount,
                    'payment_method' => $p->payment_method,
                    'remarks' => $p->remarks,
                ];
            });

        return response()->json(['data' => $payments]);
    }

    /**
     * Contract schedule of a mortgage (owner decision 2026-12-03, same rule as leasing):
     * due date n = contract start date + n periods (counted from the start each time, no month-end drift),
     * amount n = installment n of the mortgage's own schedule (or installment_amount when there is none).
     *
     * @return list<array{installment_no: int, due_date: Carbon, amount: float}>
     */
    private function mortgageContractSchedule(Mortgage $mortgage): array
    {
        $startRaw = $mortgage->start_date ?? $mortgage->approved_at;
        if (!$startRaw) {
            return [];
        }
        $start = Carbon::parse($startRaw)->startOfDay();

        $amounts = MortgageSchedule::query()
            ->where('mortgage_id', $mortgage->id)
            ->orderBy('installment_no')
            ->pluck('total_amount')
            ->map(static fn ($amount) => round((float) $amount, 2))
            ->all();

        if ($amounts === []) {
            $installment = round(max((float) ($mortgage->installment_amount ?? 0), 0), 2);
            $tenure = max((int) ($mortgage->tenure_months ?? 0), 0);
            $count = match (strtolower((string) $mortgage->installment_frequency)) {
                'weekly' => (int) round($tenure * 52 / 12),
                'quarterly' => (int) ceil($tenure / 3),
                'yearly', 'annually' => (int) ceil($tenure / 12),
                default => $tenure,
            };
            $amounts = $installment > 0 ? array_fill(0, $count, $installment) : [];
        }

        $rows = [];
        foreach ($amounts as $index => $amount) {
            $step = $index + 1;
            $rows[] = [
                'installment_no' => $step,
                'due_date' => match (strtolower((string) $mortgage->installment_frequency)) {
                    'weekly' => $start->copy()->addWeeks($step),
                    'quarterly' => $start->copy()->addMonthsNoOverflow(3 * $step),
                    'yearly', 'annually' => $start->copy()->addYears($step),
                    default => $start->copy()->addMonthsNoOverflow($step),
                },
                'amount' => $amount,
            ];
        }

        return $rows;
    }

    /**
     * Penalty of each contract installment, worked out day by day up to yesterday (today is not complete yet).
     *
     * - Payments pay the oldest unpaid installment first; money paid ahead is used when the next installment falls due.
     * - An installment is late from (due date + grace days) until the day it is fully paid.
     *   Paid on day P => late days = P - due date - grace days (same count as microfinance).
     * - Base "installment_amount": the full installment, for each late installment.
     *   Base "arrears_amount" (percentage): the unpaid part of each late installment (together = the arrears).
     *   Base "loan_amount", or a fixed amount on arrears: charged once per day for the whole mortgage
     *   (booked on the oldest late installment), not once per installment.
     * - one_time: charged once when an installment becomes late.
     * The formula itself is App\Services\Penalty\PenaltyFormula (shared with microfinance).
     *
     * @param list<array{installment_no: int, due_date: Carbon, amount: float}> $schedule
     * @param iterable<MortgagePayment> $payments
     * @param array{scheme_type:string,value_mode:string,amount_or_rate:float,penalty_base:string}|null $rule
     * @return array{by_installment: array<int, float>, total: float}
     */
    private function mortgagePenaltyByInstallment(array $schedule, iterable $payments, Carbon $today, int $graceDays, ?array $rule, float $loanAmount): array
    {
        $result = ['by_installment' => [], 'total' => 0.0];
        if ($rule === null || (float) ($rule['amount_or_rate'] ?? 0) <= 0 || $schedule === []) {
            return $result;
        }

        $scheme = (string) $rule['scheme_type'];
        $mode = (string) $rule['value_mode'];
        $rate = (float) $rule['amount_or_rate'];
        $base = (string) $rule['penalty_base'];
        $perInstallment = $base === 'installment_amount' || ($base === 'arrears_amount' && $mode === 'percentage');

        $paidByDate = [];
        foreach ($payments as $payment) {
            if (!$payment->paid_date) {
                continue;
            }
            $key = Carbon::parse($payment->paid_date)->toDateString();
            $paidByDate[$key] = round(($paidByDate[$key] ?? 0) + (float) $payment->amount, 2);
        }

        $dueByDate = [];
        foreach ($schedule as $index => $row) {
            $dueByDate[$row['due_date']->toDateString()][] = $index;
        }

        $firstDate = $schedule[0]['due_date']->copy();
        if ($paidByDate !== []) {
            $firstPaid = Carbon::parse(min(array_keys($paidByDate)))->startOfDay();
            if ($firstPaid->lt($firstDate)) {
                $firstDate = $firstPaid;
            }
        }

        $penalty = [];
        foreach ($schedule as $row) {
            $penalty[$row['installment_no']] = 0.0;
        }
        $unpaid = [];
        $credit = 0.0;

        for ($day = $firstDate->copy(); $day->lt($today); $day->addDay()) {
            $key = $day->toDateString();

            // 1. Installments that fall due today (money paid ahead is used first).
            foreach ($dueByDate[$key] ?? [] as $index) {
                $use = min($credit, $schedule[$index]['amount']);
                $credit = round($credit - $use, 2);
                $unpaid[$index] = round($schedule[$index]['amount'] - $use, 2);
            }

            // 2. Payments of today pay the oldest unpaid installment first.
            if (isset($paidByDate[$key])) {
                $money = $paidByDate[$key];
                foreach ($unpaid as $index => $left) {
                    if ($money <= 0.009) {
                        break;
                    }
                    if ($left <= 0.009) {
                        continue;
                    }
                    $use = min($money, $left);
                    $unpaid[$index] = round($left - $use, 2);
                    $money = round($money - $use, 2);
                }
                $credit = round($credit + max($money, 0), 2);
            }

            // 3. Penalty for today on installments that are late and still unpaid after today's payments.
            $oldestLate = null;
            $lateUnpaid = 0.0;
            foreach ($unpaid as $index => $left) {
                if ($left <= 0.009) {
                    continue;
                }
                $lateFrom = $schedule[$index]['due_date']->copy()->addDays($graceDays);
                if ($day->lt($lateFrom)) {
                    continue;
                }
                $oldestLate ??= $index;
                $lateUnpaid += $left;
                $number = $schedule[$index]['installment_no'];

                if ($scheme === 'one_time') {
                    if ($day->eq($lateFrom)) {
                        $baseAmount = match ($base) {
                            'arrears_amount' => $left,
                            'loan_amount' => $loanAmount,
                            default => $schedule[$index]['amount'],
                        };
                        $penalty[$number] += PenaltyFormula::oneTime($mode, $rate, $baseAmount);
                    }
                    continue;
                }

                if ($perInstallment) {
                    $baseAmount = $base === 'arrears_amount' ? $left : $schedule[$index]['amount'];
                    $penalty[$number] += PenaltyFormula::forLateDays($scheme, $mode, $rate, $baseAmount, 1);
                }
            }

            if ($scheme !== 'one_time' && !$perInstallment && $oldestLate !== null) {
                $baseAmount = $base === 'loan_amount' ? $loanAmount : $lateUnpaid;
                $penalty[$schedule[$oldestLate]['installment_no']] += PenaltyFormula::forLateDays($scheme, $mode, $rate, $baseAmount, 1);
            }
        }

        foreach ($penalty as $number => $amount) {
            $result['by_installment'][$number] = round($amount, 2);
        }
        $result['total'] = round(array_sum($result['by_installment']), 2);

        return $result;
    }

    /**
     * Payment History pop-up (read-only, nothing is saved).
     * Lines in date order: each payment, and each contract installment whose due date (+ grace days) has passed.
     * Arrears after each line = installments due so far − paid so far, kept between 0 and what is still owed.
     * Loan balance after each line = contract total − paid so far.
     * The stored arrears_amount is returned as well, so the screen can show when it differs.
     */
    public function paymentHistory(Request $request, int $id): JsonResponse
    {
        $mortgage = $this->resolveMortgageOrFail($request, $id);
        $mortgage->loadMissing('customer:id,customer_code,first_name,last_name');

        $today = Carbon::parse(Carbon::now((string) config('app.business_timezone', 'Asia/Colombo'))->toDateString())->startOfDay();
        $graceDays = $this->resolveMortgageGraceDays($mortgage);
        $schedule = $this->mortgageContractSchedule($mortgage);
        $contractTotal = round(array_sum(array_column($schedule, 'amount')), 2);

        $payments = MortgagePayment::query()
            ->where('mortgage_id', $mortgage->id)
            ->orderBy('paid_date')
            ->orderBy('id')
            ->get();

        $events = [];
        $nextDue = null;
        foreach ($schedule as $row) {
            if ($today->gt($row['due_date']->copy()->addDays($graceDays))) {
                $events[] = ['kind' => 'due', 'date' => $row['due_date']->toDateString(), 'order' => 0, 'id' => $row['installment_no'], 'amount' => $row['amount']];
            } elseif ($nextDue === null) {
                $nextDue = ['date' => $row['due_date']->toDateString(), 'amount' => $row['amount'], 'installment_no' => $row['installment_no']];
            }
        }
        foreach ($payments as $payment) {
            $events[] = [
                'kind' => 'payment',
                'date' => $payment->paid_date?->format('Y-m-d') ?? (string) $payment->paid_date,
                'order' => 1,
                'id' => (int) $payment->id,
                'amount' => round((float) $payment->amount, 2),
                'payment' => $payment,
            ];
        }
        // Same day: the installment falls due first, then the payment of that day pays it.
        usort($events, static fn ($a, $b) => [$a['date'], $a['order'], $a['id']] <=> [$b['date'], $b['order'], $b['id']]);

        $dueSoFar = 0.0;
        $paidSoFar = 0.0;
        $arrears = 0.0;
        $lines = [];
        foreach ($events as $event) {
            $previousArrears = $arrears;
            if ($event['kind'] === 'due') {
                $dueSoFar = round($dueSoFar + $event['amount'], 2);
            } else {
                $paidSoFar = round($paidSoFar + $event['amount'], 2);
            }
            $balance = round(max($contractTotal - $paidSoFar, 0), 2);
            $arrears = round(min(max($dueSoFar - $paidSoFar, 0), $balance), 2);

            $line = [
                'key' => $event['kind'] . '-' . $event['id'],
                'kind' => $event['kind'],
                'date' => $event['date'],
                'paid' => $event['kind'] === 'payment' ? $event['amount'] : null,
                'installment_no' => $event['kind'] === 'due' ? $event['id'] : null,
                'installment_amount' => $event['kind'] === 'due' ? $event['amount'] : null,
                'arrears_added' => $event['kind'] === 'due' ? round(max($arrears - $previousArrears, 0), 2) : null,
                'arrears_balance' => $arrears,
                'balance' => $balance,
                'status' => null,
                'late_days' => null,
            ];

            if ($event['kind'] === 'payment') {
                $payment = $event['payment'];
                $line['interest'] = round((float) ($payment->interest_amount ?? 0), 2);
                $line['principal'] = round((float) ($payment->principal_amount ?? 0), 2);
                $line['principal_after'] = $payment->outstanding_principal_after !== null ? round((float) $payment->outstanding_principal_after, 2) : null;
                $line['method'] = $payment->payment_method;
                $line['remarks'] = $payment->remarks;
            }

            $lines[] = $line;
        }

        // Which installments are still unpaid today: the arrears now belong to the latest due installments.
        $stillUnpaid = $arrears;
        for ($i = count($lines) - 1; $i >= 0; $i--) {
            if ($lines[$i]['kind'] !== 'due') {
                continue;
            }
            $unpaidPart = round(min($lines[$i]['installment_amount'], max($stillUnpaid, 0)), 2);
            if ($unpaidPart > 0.009) {
                $lines[$i]['status'] = 'not_paid';
                $lines[$i]['unpaid_amount'] = $unpaidPart;
                $lines[$i]['late_days'] = Carbon::parse($lines[$i]['date'])->diffInDays($today);
                $stillUnpaid = round($stillUnpaid - $unpaidPart, 2);
            } elseif ($lines[$i]['arrears_added'] <= 0.009) {
                $lines[$i]['status'] = 'covered';
            } else {
                $lines[$i]['status'] = 'paid_later';
            }
        }

        // Penalty by the mortgage's own penalty scheme (shown only – mortgage payments do not collect penalty).
        $penaltyRule = $this->resolveMortgagePenaltyRule((string) ($mortgage->penalty_scheme ?? ''));
        $loanAmount = round((float) ($mortgage->approved_amount ?? $mortgage->requested_amount ?? 0), 2);
        $penalty = $this->mortgagePenaltyByInstallment($schedule, $payments, $today, $graceDays, $penaltyRule, $loanAmount);
        foreach ($lines as &$line) {
            if ($line['kind'] === 'due') {
                $line['penalty'] = $penalty['by_installment'][$line['installment_no']] ?? 0.0;
            }
        }
        unset($line);

        $customer = $mortgage->customer;

        return response()->json([
            'data' => [
                'mortgage' => [
                    'id' => (int) $mortgage->id,
                    'customer_code' => $customer?->customer_code,
                    'customer_name' => trim(((string) ($customer?->first_name ?? '')) . ' ' . ((string) ($customer?->last_name ?? ''))),
                    'mortgage_type' => $mortgage->mortgage_type,
                    'status' => $mortgage->status,
                    'start_date' => $mortgage->start_date?->format('Y-m-d'),
                    'installment_amount' => round((float) ($mortgage->installment_amount ?? 0), 2),
                    'installment_frequency' => $mortgage->installment_frequency,
                    'tenure_months' => (int) ($mortgage->tenure_months ?? 0),
                    'approved_amount' => round((float) ($mortgage->approved_amount ?? $mortgage->requested_amount ?? 0), 2),
                ],
                'as_of' => $today->toDateString(),
                'grace_days' => $graceDays,
                'contract_total' => $contractTotal,
                'installments_total' => count($schedule),
                'installments_due' => count(array_filter($events, static fn ($e) => $e['kind'] === 'due')),
                'total_paid' => round($paidSoFar, 2),
                'balance_now' => round(max($contractTotal - $paidSoFar, 0), 2),
                'arrears_now' => $arrears,
                'stored_arrears' => round((float) ($mortgage->arrears_amount ?? 0), 2),
                'penalty_now' => $penalty['total'],
                'penalty_scheme' => [
                    'configured' => $penaltyRule !== null,
                    'stored_scheme' => $mortgage->penalty_scheme,
                    'scheme_type' => $penaltyRule['scheme_type'] ?? null,
                    'label' => $penaltyRule ? $this->penaltySchemeLabel((string) $penaltyRule['scheme_type']) : null,
                    'value_mode' => $penaltyRule['value_mode'] ?? null,
                    'amount_or_rate' => $penaltyRule ? round((float) $penaltyRule['amount_or_rate'], 4) : null,
                    'penalty_base' => $penaltyRule['penalty_base'] ?? null,
                ],
                'next_due' => $nextDue,
                'schedule_end_date' => $schedule !== [] ? $schedule[count($schedule) - 1]['due_date']->toDateString() : null,
                'lines' => $lines,
            ],
        ]);
    }

    public function exportPaymentsCsv(Request $request, int $id): StreamedResponse
    {
        $mortgage = $this->resolveMortgageOrFail($request, $id);
        $mortgage->loadMissing(
            'customer:id,customer_code,first_name,last_name',
            'asset:id,mortgage_id,asset_type,description,ownership_type,address,deed_number,survey_plan_number,registration_office,land_size_or_area,vehicle_reg_no,engine_no,chassis_no'
        );

        $payments = MortgagePayment::query()
            ->where('mortgage_id', $mortgage->id)
            ->orderBy('paid_date', 'asc')
            ->orderBy('id', 'asc')
            ->get();

        $customerCode = (string) ($mortgage->customer?->customer_code ?? 'NA');
        $asset = $mortgage->asset;
        $assetType = (string) ($asset?->asset_type ?? '');
        $assetDescription = (string) ($asset?->description ?? '');
        $assetOwnershipType = (string) ($asset?->ownership_type ?? '');
        $assetAddress = (string) ($asset?->address ?? '');
        $assetDeedNumber = (string) ($asset?->deed_number ?? '');
        $assetSurveyPlanNumber = (string) ($asset?->survey_plan_number ?? '');
        $assetRegistrationOffice = (string) ($asset?->registration_office ?? '');
        $assetLandSize = (string) ($asset?->land_size_or_area ?? '');
        $assetVehicleRegNo = (string) ($asset?->vehicle_reg_no ?? '');
        $assetEngineNo = (string) ($asset?->engine_no ?? '');
        $assetChassisNo = (string) ($asset?->chassis_no ?? '');
        $fileName = sprintf('mortgage_%d_payment_history_%s.csv', (int) $mortgage->id, $customerCode);

        return response()->streamDownload(function () use (
            $payments,
            $assetType,
            $assetDescription,
            $assetOwnershipType,
            $assetAddress,
            $assetDeedNumber,
            $assetSurveyPlanNumber,
            $assetRegistrationOffice,
            $assetLandSize,
            $assetVehicleRegNo,
            $assetEngineNo,
            $assetChassisNo
        ): void {
            $out = fopen('php://output', 'w');
            if ($out === false) {
                return;
            }

            fputcsv($out, [
                'Payment ID',
                'Paid Date',
                'Amount',
                'Interest Amount',
                'Principal Amount',
                'Profit Amount',
                'Outstanding Principal After',
                'Payment Method',
                'Remarks',
                'Asset Type',
                'Asset Description',
                'Asset Ownership Type',
                'Asset Address',
                'Asset Deed Number',
                'Asset Survey Plan Number',
                'Asset Registration Office',
                'Asset Land Size / Area',
                'Asset Vehicle Reg No',
                'Asset Engine No',
                'Asset Chassis No',
            ]);

            foreach ($payments as $payment) {
                fputcsv($out, [
                    (int) $payment->id,
                    !empty($payment->paid_date) ? Carbon::parse((string) $payment->paid_date)->format('Y-m-d') : '',
                    number_format((float) ($payment->amount ?? 0), 2, '.', ''),
                    number_format((float) ($payment->interest_amount ?? 0), 2, '.', ''),
                    number_format((float) ($payment->principal_amount ?? 0), 2, '.', ''),
                    number_format((float) ($payment->profit_amount ?? 0), 2, '.', ''),
                    number_format((float) ($payment->outstanding_principal_after ?? 0), 2, '.', ''),
                    (string) ($payment->payment_method ?? ''),
                    (string) ($payment->remarks ?? ''),
                    $assetType,
                    $assetDescription,
                    $assetOwnershipType,
                    $assetAddress,
                    $assetDeedNumber,
                    $assetSurveyPlanNumber,
                    $assetRegistrationOffice,
                    $assetLandSize,
                    $assetVehicleRegNo,
                    $assetEngineNo,
                    $assetChassisNo,
                ]);
            }

            fclose($out);
        }, $fileName, [
            'Content-Type' => 'text/csv; charset=UTF-8',
        ]);
    }

    public function exportPaymentsPdf(Request $request, int $id)
    {
        $mortgage = $this->resolveMortgageOrFail($request, $id);
        $mortgage->loadMissing(
            'customer:id,customer_code,first_name,last_name',
            'asset:id,mortgage_id,asset_type,description,ownership_type,address,deed_number,survey_plan_number,registration_office,land_size_or_area,vehicle_reg_no,engine_no,chassis_no'
        );

        $payments = MortgagePayment::query()
            ->where('mortgage_id', $mortgage->id)
            ->orderBy('paid_date', 'asc')
            ->orderBy('id', 'asc')
            ->get();

        $customer = trim((string) (($mortgage->customer?->first_name ?? '') . ' ' . ($mortgage->customer?->last_name ?? '')));
        $customerCode = (string) ($mortgage->customer?->customer_code ?? 'NA');
        $asset = $mortgage->asset;
        $totalAmount = (float) $payments->sum(static fn ($payment) => (float) ($payment->amount ?? 0));
        $totalInterest = (float) $payments->sum(static fn ($payment) => (float) ($payment->interest_amount ?? 0));
        $totalPrincipal = (float) $payments->sum(static fn ($payment) => (float) ($payment->principal_amount ?? 0));

        $rowsHtml = '';
        foreach ($payments as $payment) {
            $rowsHtml .= '<tr>'
                . '<td>' . (int) $payment->id . '</td>'
                . '<td>' . e(!empty($payment->paid_date) ? Carbon::parse((string) $payment->paid_date)->format('Y-m-d') : '') . '</td>'
                . '<td style="text-align:right;">' . number_format((float) ($payment->amount ?? 0), 2, '.', ',') . '</td>'
                . '<td style="text-align:right;">' . number_format((float) ($payment->interest_amount ?? 0), 2, '.', ',') . '</td>'
                . '<td style="text-align:right;">' . number_format((float) ($payment->principal_amount ?? 0), 2, '.', ',') . '</td>'
                . '<td>' . e((string) ($payment->payment_method ?? '')) . '</td>'
                . '<td>' . e((string) ($payment->remarks ?? '')) . '</td>'
                . '</tr>';
        }

        if ($rowsHtml === '') {
            $rowsHtml = '<tr><td colspan="7" style="text-align:center; color:#666;">No payments recorded.</td></tr>';
        }

        $html = '<!doctype html><html><head><meta charset="utf-8"><style>'
            . 'body{font-family: DejaVu Sans, sans-serif; font-size:12px; color:#111;}'
            . 'h1{font-size:18px; margin:0 0 6px;}'
            . '.meta{margin:0 0 10px; color:#444;}'
            . '.summary{margin:10px 0 14px;}'
            . '.summary td{padding:4px 8px; border:1px solid #ddd;}'
            . 'table{width:100%; border-collapse:collapse;}'
            . 'th,td{border:1px solid #ddd; padding:6px 8px; font-size:11px;}'
            . 'th{background:#f3f4f6; text-align:left;}'
            . '</style></head><body>'
            . '<h1>Mortgage Payment History</h1>'
            . '<p class="meta">Mortgage ID: ' . (int) $mortgage->id . ' | Customer Code: ' . e($customerCode) . ' | Customer: ' . e($customer !== '' ? $customer : 'N/A') . '</p>'
            . '<table class="summary"><tr><td><strong>Total Payments</strong></td><td>' . (int) $payments->count() . '</td><td><strong>Total Amount</strong></td><td>' . number_format($totalAmount, 2, '.', ',') . '</td></tr>'
            . '<tr><td><strong>Total Interest</strong></td><td>' . number_format($totalInterest, 2, '.', ',') . '</td><td><strong>Total Principal</strong></td><td>' . number_format($totalPrincipal, 2, '.', ',') . '</td></tr></table>'
            . '<h3 style="font-size:13px; margin:10px 0 6px;">Asset Details</h3>'
            . '<table class="summary">'
            . '<tr><td><strong>Type</strong></td><td>' . e((string) ($asset?->asset_type ?? 'N/A')) . '</td><td><strong>Ownership</strong></td><td>' . e((string) ($asset?->ownership_type ?? 'N/A')) . '</td></tr>'
            . '<tr><td><strong>Description</strong></td><td colspan="3">' . e((string) ($asset?->description ?? 'N/A')) . '</td></tr>'
            . '<tr><td><strong>Address</strong></td><td colspan="3">' . e((string) ($asset?->address ?? 'N/A')) . '</td></tr>'
            . '<tr><td><strong>Deed No</strong></td><td>' . e((string) ($asset?->deed_number ?? 'N/A')) . '</td><td><strong>Survey Plan No</strong></td><td>' . e((string) ($asset?->survey_plan_number ?? 'N/A')) . '</td></tr>'
            . '<tr><td><strong>Registration Office</strong></td><td>' . e((string) ($asset?->registration_office ?? 'N/A')) . '</td><td><strong>Land Size/Area</strong></td><td>' . e((string) ($asset?->land_size_or_area ?? 'N/A')) . '</td></tr>'
            . '<tr><td><strong>Vehicle Reg No</strong></td><td>' . e((string) ($asset?->vehicle_reg_no ?? 'N/A')) . '</td><td><strong>Engine / Chassis</strong></td><td>' . e(trim((string) (($asset?->engine_no ?? 'N/A') . ' / ' . ($asset?->chassis_no ?? 'N/A')))) . '</td></tr>'
            . '</table>'
            . '<table><thead><tr><th>ID</th><th>Paid Date</th><th>Amount</th><th>Interest</th><th>Principal</th><th>Method</th><th>Remarks</th></tr></thead><tbody>'
            . $rowsHtml
            . '</tbody></table>'
            . '<p style="text-align:center; font-size:10px; color:#666; margin-top:16px;">' . e((string) config('app.software_credit')) . '</p>'
            . '</body></html>';

        $fileName = sprintf('mortgage_%d_payment_history_%s.pdf', (int) $mortgage->id, $customerCode);

        return Pdf::loadHTML($html)->download($fileName);
    }

    public function collectionReport(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'from_date' => ['nullable', 'date'],
            'to_date' => ['nullable', 'date'],
            'payment_method' => ['nullable', 'in:cash,bank,transfer,cheque,card'],
            'status' => ['nullable', 'string', 'max:50'],
            'search' => ['nullable', 'string', 'max:120'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:200'],
        ]);

        $perPage = (int) ($validated['per_page'] ?? 25);

        $baseQuery = MortgagePayment::query()
            ->with([
                'mortgage:id,mortgage_type,status,customer_id',
                'mortgage.customer:id,customer_code,first_name,last_name,nic_passport,phone',
            ])
            ->orderByDesc('paid_date')
            ->orderByDesc('id');

        $branchId = $this->scopedBranchId($request);
        if ($branchId !== null) {
            $baseQuery->whereHas('mortgage', function ($query) use ($branchId) {
                $query->where('branch_id', $branchId);
            });
        }

        if (!empty($validated['from_date'])) {
            $baseQuery->whereDate('paid_date', '>=', $validated['from_date']);
        }

        if (!empty($validated['to_date'])) {
            $baseQuery->whereDate('paid_date', '<=', $validated['to_date']);
        }

        if (!empty($validated['payment_method'])) {
            $baseQuery->where('payment_method', $validated['payment_method']);
        }

        if (!empty($validated['status'])) {
            $status = strtolower(trim((string) $validated['status']));
            $baseQuery->whereHas('mortgage', function ($query) use ($status) {
                $query->whereRaw('LOWER(status) = ?', [$status]);
            });
        }

        if (!empty($validated['search'])) {
            $search = trim((string) $validated['search']);
            $baseQuery->where(function ($query) use ($search) {
                $query
                    ->where('id', 'like', "%{$search}%")
                    ->orWhere('mortgage_id', 'like', "%{$search}%")
                    ->orWhere('remarks', 'like', "%{$search}%")
                    ->orWhereHas('mortgage', function ($mortgageQuery) use ($search) {
                        $mortgageQuery
                            ->where('mortgage_type', 'like', "%{$search}%")
                            ->orWhere('status', 'like', "%{$search}%")
                            ->orWhereHas('customer', function ($customerQuery) use ($search) {
                                $customerQuery
                                    ->where('customer_code', 'like', "%{$search}%")
                                    ->orWhere('first_name', 'like', "%{$search}%")
                                    ->orWhere('last_name', 'like', "%{$search}%")
                                    ->orWhere('nic_passport', 'like', "%{$search}%")
                                    ->orWhere('phone', 'like', "%{$search}%");
                            });
                    });
            });
        }

        $summaryQuery = clone $baseQuery;

        $summary = [
            'total_collections' => (int) (clone $summaryQuery)->count(),
            'total_amount' => (float) ((clone $summaryQuery)->sum('amount') ?: 0),
            'total_principal' => (float) ((clone $summaryQuery)->sum('principal_amount') ?: 0),
            'total_interest' => (float) ((clone $summaryQuery)->sum('interest_amount') ?: 0),
            'total_profit' => (float) ((clone $summaryQuery)->sum('profit_amount') ?: 0),
            'unique_mortgages' => (int) (clone $summaryQuery)->distinct('mortgage_id')->count('mortgage_id'),
        ];

        $records = $baseQuery->paginate($perPage);

        return response()->json([
            'summary' => $summary,
            'data' => $records,
        ]);
    }

    /**
     * Effective profit per mortgage_payments row (interest realized on collection).
     */
    private function mortgagePaymentEffectiveProfitSql(string $table = 'mortgage_payments'): string
    {
        return "COALESCE(NULLIF({$table}.profit_amount, 0), {$table}.interest_amount, 0)";
    }

    private function applyMortgagePaymentReportFilters($query, array $validated, Request $request): void
    {
        $profitSql = $this->mortgagePaymentEffectiveProfitSql();

        $branchId = $this->scopedBranchId($request);
        if ($branchId !== null) {
            $query->where(function ($branchQuery) use ($branchId) {
                $branchQuery
                    ->where('mortgage_payments.branch_id', $branchId)
                    ->orWhereHas('mortgage', function ($mortgageQuery) use ($branchId) {
                        $mortgageQuery->where('branch_id', $branchId);
                    });
            });
        }

        if (!empty($validated['from_date'])) {
            $query->whereDate('mortgage_payments.paid_date', '>=', $validated['from_date']);
        }

        if (!empty($validated['to_date'])) {
            $query->whereDate('mortgage_payments.paid_date', '<=', $validated['to_date']);
        }

        if (!empty($validated['payment_method'])) {
            $query->where('mortgage_payments.payment_method', $validated['payment_method']);
        }

        if (!empty($validated['mortgage_type'])) {
            $type = strtolower(trim((string) $validated['mortgage_type']));
            $query->whereHas('mortgage', function ($mortgageQuery) use ($type) {
                $mortgageQuery->whereRaw('LOWER(mortgage_type) = ?', [$type]);
            });
        }

        if (!empty($validated['status'])) {
            $status = strtolower(trim((string) $validated['status']));
            $query->whereHas('mortgage', function ($mortgageQuery) use ($status) {
                $mortgageQuery->whereRaw('LOWER(status) = ?', [$status]);
            });
        }

        if (!empty($validated['search'])) {
            $search = trim((string) $validated['search']);
            $query->where(function ($searchQuery) use ($search) {
                $searchQuery
                    ->where('mortgage_payments.id', 'like', "%{$search}%")
                    ->orWhere('mortgage_payments.mortgage_id', 'like', "%{$search}%")
                    ->orWhere('mortgage_payments.remarks', 'like', "%{$search}%")
                    ->orWhereHas('mortgage', function ($mortgageQuery) use ($search) {
                        $mortgageQuery
                            ->where('mortgage_type', 'like', "%{$search}%")
                            ->orWhere('status', 'like', "%{$search}%")
                            ->orWhereHas('customer', function ($customerQuery) use ($search) {
                                $customerQuery
                                    ->where('customer_code', 'like', "%{$search}%")
                                    ->orWhere('first_name', 'like', "%{$search}%")
                                    ->orWhere('last_name', 'like', "%{$search}%")
                                    ->orWhere('nic_passport', 'like', "%{$search}%")
                                    ->orWhere('phone', 'like', "%{$search}%");
                            });
                    });
            });
        }

        if (isset($validated['min_profit']) && $validated['min_profit'] !== null && $validated['min_profit'] !== '') {
            $query->whereRaw("({$profitSql}) >= ?", [(float) $validated['min_profit']]);
        }
    }

    public function profitReport(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'branch_id' => ['nullable', 'integer', 'min:1'],
            'from_date' => ['nullable', 'date'],
            'to_date' => ['nullable', 'date'],
            'payment_method' => ['nullable', 'in:cash,bank,transfer,cheque,card'],
            'mortgage_type' => ['nullable', 'string', 'max:80'],
            'status' => ['nullable', 'string', 'max:50'],
            'search' => ['nullable', 'string', 'max:120'],
            'min_profit' => ['nullable', 'numeric', 'min:0'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:200'],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);

        $perPage = (int) ($validated['per_page'] ?? 25);
        $profitSql = $this->mortgagePaymentEffectiveProfitSql();

        $filteredQuery = MortgagePayment::query();
        $this->applyMortgagePaymentReportFilters($filteredQuery, $validated, $request);

        $summaryQuery = (clone $filteredQuery)->reorder();

        $totalAmount = (float) ((clone $summaryQuery)->sum('mortgage_payments.amount') ?: 0);
        $totalProfit = (float) ((clone $summaryQuery)->selectRaw("COALESCE(SUM({$profitSql}), 0) as aggregate")->value('aggregate') ?: 0);
        $totalInterest = (float) ((clone $summaryQuery)->sum('mortgage_payments.interest_amount') ?: 0);
        $totalPrincipal = (float) ((clone $summaryQuery)->sum('mortgage_payments.principal_amount') ?: 0);

        $summary = [
            'total_collections' => (int) (clone $summaryQuery)->count('mortgage_payments.id'),
            'total_amount' => $totalAmount,
            'total_principal' => $totalPrincipal,
            'total_interest' => $totalInterest,
            'total_profit' => $totalProfit,
            'unique_mortgages' => (int) (clone $summaryQuery)->distinct('mortgage_payments.mortgage_id')->count('mortgage_payments.mortgage_id'),
            'average_profit_per_collection' => 0,
            'profit_share_of_collections' => 0,
        ];

        if ($summary['total_collections'] > 0) {
            $summary['average_profit_per_collection'] = round($totalProfit / $summary['total_collections'], 2);
        }

        if ($totalAmount > 0) {
            $summary['profit_share_of_collections'] = round(($totalProfit / $totalAmount) * 100, 2);
        }

        $byMethod = (clone $summaryQuery)
            ->selectRaw("mortgage_payments.payment_method as payment_method, COUNT(*) as collections, COALESCE(SUM(mortgage_payments.amount), 0) as total_amount, COALESCE(SUM({$profitSql}), 0) as total_profit")
            ->groupBy('mortgage_payments.payment_method')
            ->orderByDesc('total_profit')
            ->get()
            ->map(fn ($row) => [
                'payment_method' => (string) ($row->payment_method ?: 'unknown'),
                'collections' => (int) $row->collections,
                'total_amount' => (float) $row->total_amount,
                'total_profit' => (float) $row->total_profit,
            ])
            ->values();

        $byMonth = (clone $summaryQuery)
            ->selectRaw("DATE_FORMAT(mortgage_payments.paid_date, '%Y-%m') as period, COUNT(*) as collections, COALESCE(SUM({$profitSql}), 0) as total_profit, COALESCE(SUM(mortgage_payments.amount), 0) as total_amount")
            ->groupBy('period')
            ->orderBy('period')
            ->get()
            ->map(fn ($row) => [
                'period' => (string) $row->period,
                'collections' => (int) $row->collections,
                'total_profit' => (float) $row->total_profit,
                'total_amount' => (float) $row->total_amount,
            ])
            ->values();

        $byMortgageType = (clone $summaryQuery)
            ->join('mortgages', 'mortgages.id', '=', 'mortgage_payments.mortgage_id')
            ->selectRaw("mortgages.mortgage_type as mortgage_type, COUNT(*) as collections, COALESCE(SUM({$profitSql}), 0) as total_profit")
            ->groupBy('mortgages.mortgage_type')
            ->orderByDesc('total_profit')
            ->get()
            ->map(fn ($row) => [
                'mortgage_type' => (string) ($row->mortgage_type ?: 'unknown'),
                'collections' => (int) $row->collections,
                'total_profit' => (float) $row->total_profit,
            ])
            ->values();

        $records = (clone $filteredQuery)
            ->with([
                'mortgage:id,mortgage_type,status,customer_id',
                'mortgage.customer:id,customer_code,first_name,last_name,nic_passport,phone',
            ])
            ->orderByDesc('mortgage_payments.profit_amount')
            ->orderByDesc('mortgage_payments.paid_date')
            ->orderByDesc('mortgage_payments.id')
            ->paginate($perPage);

        $records->getCollection()->transform(function (MortgagePayment $payment) {
            $effectiveProfit = (float) ($payment->profit_amount ?? 0);
            if ($effectiveProfit <= 0 && (float) ($payment->interest_amount ?? 0) > 0) {
                $effectiveProfit = (float) $payment->interest_amount;
            }
            $payment->setAttribute('profit_amount', round($effectiveProfit, 2));

            return $payment;
        });

        return response()->json([
            'summary' => $summary,
            'breakdown' => [
                'by_payment_method' => $byMethod,
                'by_month' => $byMonth,
                'by_mortgage_type' => $byMortgageType,
            ],
            'data' => $records,
        ]);
    }

    public function arrearsReport(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'from_due_date' => ['nullable', 'date'],
            'to_due_date' => ['nullable', 'date'],
            'mortgage_type' => ['nullable', 'string', 'max:80'],
            'status' => ['nullable', 'string', 'max:50'],
            'search' => ['nullable', 'string', 'max:120'],
            'min_arrears' => ['nullable', 'numeric', 'min:0'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:200'],
        ]);

        $perPage = (int) ($validated['per_page'] ?? 25);
        // Business date (Sri Lanka); the server runs in UTC.
        $asOf = Carbon::parse(Carbon::now((string) config('app.business_timezone', 'Asia/Colombo'))->toDateString());

        // Arrears accounts = mortgages whose stored arrears (contract-date rule, owner decision 2026-12-26) are above 0.
        // The old "due_date passed" test is not used: mortgages.due_date comes from schedule rows, which can be dated wrong.
        $baseQuery = Mortgage::query()
            ->with([
                'customer:id,customer_code,first_name,last_name,nic_passport,phone',
                'asset:id,mortgage_id,asset_type,deed_number,vehicle_reg_no',
            ])
            ->whereNotIn('status', ['settled', 'rejected'])
            ->where('arrears_amount', '>', 0.009)
            ->orderByDesc('arrears_amount')
            ->orderBy('id');

        $this->applyMortgageBranchScope($baseQuery, $request);

        if (!empty($validated['mortgage_type'])) {
            $baseQuery->whereRaw('LOWER(mortgage_type) = ?', [strtolower(trim((string) $validated['mortgage_type']))]);
        }

        if (!empty($validated['status'])) {
            $baseQuery->whereRaw('LOWER(status) = ?', [strtolower(trim((string) $validated['status']))]);
        }

        if (isset($validated['min_arrears']) && $validated['min_arrears'] !== null) {
            $baseQuery->where('arrears_amount', '>=', (float) $validated['min_arrears']);
        }

        if (!empty($validated['search'])) {
            $search = trim((string) $validated['search']);
            $baseQuery->where(function ($query) use ($search) {
                $query
                    ->where('id', 'like', "%{$search}%")
                    ->orWhere('mortgage_type', 'like', "%{$search}%")
                    ->orWhereHas('customer', function ($customerQuery) use ($search) {
                        $customerQuery
                            ->where('customer_code', 'like', "%{$search}%")
                            ->orWhere('first_name', 'like', "%{$search}%")
                            ->orWhere('last_name', 'like', "%{$search}%")
                            ->orWhere('nic_passport', 'like', "%{$search}%")
                            ->orWhere('phone', 'like', "%{$search}%");
                    })
                    ->orWhereHas('asset', function ($assetQuery) use ($search) {
                        $assetQuery
                            ->where('deed_number', 'like', "%{$search}%")
                            ->orWhere('vehicle_reg_no', 'like', "%{$search}%");
                    });
            });
        }

        // Contract dates for every matching mortgage (few rows), then the due-date filter, summary and page.
        $mortgages = $baseQuery->get()->map(fn (Mortgage $mortgage) => $this->withMortgageContractStatus($mortgage, $asOf));
        if (!empty($validated['from_due_date'])) {
            $mortgages = $mortgages->filter(fn (Mortgage $m) => $m->getAttribute('oldest_unpaid_date') !== null && $m->getAttribute('oldest_unpaid_date') >= $validated['from_due_date']);
        }
        if (!empty($validated['to_due_date'])) {
            $mortgages = $mortgages->filter(fn (Mortgage $m) => $m->getAttribute('oldest_unpaid_date') !== null && $m->getAttribute('oldest_unpaid_date') <= $validated['to_due_date']);
        }
        $mortgages = $mortgages->values();

        $summary = [
            'arrears_accounts' => $mortgages->count(),
            'total_arrears' => round((float) $mortgages->sum(fn (Mortgage $m) => (float) $m->arrears_amount), 2),
            'total_due_principal' => round((float) $mortgages->sum(fn (Mortgage $m) => (float) ($m->due_amount ?? 0)), 2),
            'total_due_interest' => round((float) $mortgages->sum(fn (Mortgage $m) => (float) ($m->due_interest_amount ?? 0)), 2),
            'overdue_accounts' => $mortgages->filter(fn (Mortgage $m) => (int) $m->getAttribute('days_overdue') > 0)->count(),
            'high_risk_accounts' => $mortgages->filter(fn (Mortgage $m) => (float) $m->arrears_amount >= 50000)->count(),
            'as_of' => $asOf->toDateString(),
        ];

        $page = max((int) $request->query('page', 1), 1);
        $records = new \Illuminate\Pagination\LengthAwarePaginator(
            $mortgages->forPage($page, $perPage)->values(),
            $mortgages->count(),
            $perPage,
            $page,
            ['path' => $request->url(), 'query' => $request->query()]
        );

        return response()->json([
            'summary' => $summary,
            'data' => $records,
        ]);
    }

    /**
     * Contract-date status of a mortgage for the reports (same dates as the arrears rule: start date + 1 period each):
     * - next_due_date: first contract date not yet passed (date + grace).
     * - oldest_unpaid_date / days_overdue: payments cover the oldest installments first; the first installment
     *   that is not fully covered and whose date + grace has passed. Days are counted from its date.
     * - installments_late: passed installments not fully covered. contract_balance = contract total - paid.
     * Read-only: nothing is saved.
     */
    /**
     * Mortgage Portfolio at Risk (PAR) report.
     * - Running mortgages only (approved / active / arrears / released). settled = paid off, owes nothing.
     * - Late = stored arrears_amount > 0 (contract-date rule, owner decision 2026-12-26).
     * - Days late = from the oldest unpaid contract installment (withMortgageContractStatus), business date.
     * - Capital owed = same figure as the Mortgages Summary "asset value": due_amount (outstanding principal kept by
     *   the payment screen), or approved amount minus principal paid before the first payment.
     * The page works out the buckets and PAR % from these rows.
     */
    public function parReport(Request $request): JsonResponse
    {
        $asOf = Carbon::parse(Carbon::now((string) config('app.business_timezone', 'Asia/Colombo'))->toDateString());

        $query = Mortgage::query()
            ->with([
                'customer:id,customer_code,first_name,last_name,phone',
                'asset:id,mortgage_id,asset_type,deed_number,vehicle_reg_no',
            ])
            ->whereIn('status', ['approved', 'released', 'active', 'arrears'])
            ->orderBy('id');
        $this->applyMortgageBranchScope($query, $request);
        $mortgages = $query->get();

        $principalPaid = [];
        $lastPaid = [];
        if ($mortgages->isNotEmpty()) {
            $ids = $mortgages->pluck('id');
            $principalPaid = MortgagePayment::query()
                ->whereIn('mortgage_id', $ids)
                ->groupBy('mortgage_id')
                ->selectRaw('mortgage_id, COALESCE(SUM(principal_amount), 0) AS total')
                ->pluck('total', 'mortgage_id')
                ->all();
            $lastPaid = MortgagePayment::query()
                ->whereIn('mortgage_id', $ids)
                ->where('amount', '>', 0)
                ->groupBy('mortgage_id')
                ->selectRaw('mortgage_id, MAX(paid_date) AS last_paid')
                ->pluck('last_paid', 'mortgage_id')
                ->all();
        }
        $branchNames = \App\Models\Company::query()
            ->whereIn('id', $mortgages->pluck('branch_id')->filter()->unique())
            ->pluck('name', 'id');

        $rows = [];
        foreach ($mortgages as $mortgage) {
            $this->withMortgageContractStatus($mortgage, $asOf);
            $principal = (float) ($mortgage->approved_amount ?? $mortgage->requested_amount ?? 0);
            $capitalOwed = \App\Services\Reports\PortfolioTotals::mortgageCapitalOwed($mortgage, (float) ($principalPaid[$mortgage->id] ?? 0));
            $arrears = round(max((float) ($mortgage->arrears_amount ?? 0), 0), 2);
            $late = $arrears > 0.009;
            $daysLate = $late ? (int) $mortgage->days_overdue : 0;
            $customer = $mortgage->customer;
            $asset = $mortgage->asset;

            $rows[] = [
                'id' => (int) $mortgage->id,
                'customer_code' => (string) ($customer?->customer_code ?? ''),
                'customer_name' => trim(((string) ($customer?->first_name ?? '')) . ' ' . ((string) ($customer?->last_name ?? ''))),
                'phone' => (string) ($customer?->phone ?? ''),
                'branch' => (string) ($branchNames[(int) $mortgage->branch_id] ?? ''),
                'status' => (string) ($mortgage->status ?? ''),
                'mortgage_type' => (string) ($mortgage->mortgage_type ?? ''),
                'asset_type' => (string) ($asset?->asset_type ?? ''),
                'asset_ref' => (string) ($asset?->deed_number ?: $asset?->vehicle_reg_no ?: ''),
                'approved_amount' => round($principal, 2),
                'installment' => round(max((float) ($mortgage->installment_amount ?? 0), 0), 2),
                'capital_owed' => round($capitalOwed, 2),
                'arrears' => $arrears,
                'installments_late' => $late ? (int) $mortgage->installments_late : 0,
                'oldest_unpaid_date' => $late ? $mortgage->oldest_unpaid_date : null,
                'days_late' => $daysLate,
                // Arrears on the account but no contract installment is late yet (should not happen): flag it.
                'days_estimated' => $late && $mortgage->oldest_unpaid_date === null,
                'bucket' => \App\Services\Microfinance\ParReport::bucketFor($daysLate, $late),
                'next_due_date' => $mortgage->next_due_date,
                'last_paid' => isset($lastPaid[$mortgage->id]) ? substr((string) $lastPaid[$mortgage->id], 0, 10) : null,
            ];
        }

        return response()->json(['as_of' => $asOf->toDateString(), 'rows' => $rows]);
    }

    private function withMortgageContractStatus(Mortgage $mortgage, Carbon $asOf): Mortgage
    {
        $asOf = $asOf->copy()->startOfDay();
        $graceDays = $this->resolveMortgageGraceDays($mortgage);
        $schedule = $this->mortgageContractSchedule($mortgage);
        $paid = round((float) MortgagePayment::query()->where('mortgage_id', $mortgage->id)->sum('amount'), 2);
        $contractTotal = round(array_sum(array_column($schedule, 'amount')), 2);

        $left = $paid;
        $oldest = null;
        $late = 0;
        $nextDue = null;
        foreach ($schedule as $row) {
            $covered = min($left, $row['amount']);
            $left = round($left - $covered, 2);
            $passed = $asOf->gt($row['due_date']->copy()->addDays($graceDays));
            if ($passed && $row['amount'] - $covered > 0.009) {
                $oldest ??= $row['due_date'];
                $late++;
            }
            if (!$passed && $nextDue === null) {
                $nextDue = $row['due_date'];
            }
        }

        $mortgage->setAttribute('next_due_date', $nextDue?->toDateString());
        $mortgage->setAttribute('oldest_unpaid_date', $oldest?->toDateString());
        $mortgage->setAttribute('days_overdue', $oldest ? (int) $oldest->diffInDays($asOf) : 0);
        $mortgage->setAttribute('installments_late', $late);
        $mortgage->setAttribute('contract_balance', round(max($contractTotal - $paid, 0), 2));

        return $mortgage;
    }

    public function portfolioReport(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'from_date' => ['nullable', 'date'],
            'to_date' => ['nullable', 'date'],
            'mortgage_type' => ['nullable', 'string', 'max:80'],
            'status' => ['nullable', 'string', 'max:50'],
            'search' => ['nullable', 'string', 'max:120'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:200'],
        ]);

        $perPage = (int) ($validated['per_page'] ?? 25);

        $baseQuery = Mortgage::query()
            ->with([
                'customer:id,customer_code,first_name,last_name,nic_passport,phone',
                'asset:id,mortgage_id,asset_type,deed_number,vehicle_reg_no',
                'valuation:id,mortgage_id,market_value,forced_sale_value',
            ])
            ->orderByDesc('id');

        $this->applyMortgageBranchScope($baseQuery, $request);

        if (!empty($validated['from_date'])) {
            $baseQuery->whereDate('created_at', '>=', $validated['from_date']);
        }

        if (!empty($validated['to_date'])) {
            $baseQuery->whereDate('created_at', '<=', $validated['to_date']);
        }

        if (!empty($validated['mortgage_type'])) {
            $baseQuery->whereRaw('LOWER(mortgage_type) = ?', [strtolower(trim((string) $validated['mortgage_type']))]);
        }

        if (!empty($validated['status'])) {
            $baseQuery->whereRaw('LOWER(status) = ?', [strtolower(trim((string) $validated['status']))]);
        }

        if (!empty($validated['search'])) {
            $search = trim((string) $validated['search']);
            $baseQuery->where(function ($query) use ($search) {
                $query
                    ->where('id', 'like', "%{$search}%")
                    ->orWhere('mortgage_type', 'like', "%{$search}%")
                    ->orWhere('status', 'like', "%{$search}%")
                    ->orWhereHas('customer', function ($customerQuery) use ($search) {
                        $customerQuery
                            ->where('customer_code', 'like', "%{$search}%")
                            ->orWhere('first_name', 'like', "%{$search}%")
                            ->orWhere('last_name', 'like', "%{$search}%")
                            ->orWhere('nic_passport', 'like', "%{$search}%")
                            ->orWhere('phone', 'like', "%{$search}%");
                    })
                    ->orWhereHas('asset', function ($assetQuery) use ($search) {
                        $assetQuery
                            ->where('deed_number', 'like', "%{$search}%")
                            ->orWhere('vehicle_reg_no', 'like', "%{$search}%");
                    });
            });
        }

        $summaryQuery = clone $baseQuery;
        $summaryRows = (clone $summaryQuery)->get([
            'status',
            'mortgage_type',
            'requested_amount',
            'approved_amount',
            'due_amount',
            'due_interest_amount',
            'arrears_amount',
        ]);

        $summary = [
            'total_accounts' => $summaryRows->count(),
            'total_requested' => (float) $summaryRows->sum(fn ($row) => (float) ($row->requested_amount ?? 0)),
            'total_approved' => (float) $summaryRows->sum(fn ($row) => (float) ($row->approved_amount ?? 0)),
            'total_due_principal' => (float) $summaryRows->sum(fn ($row) => (float) ($row->due_amount ?? 0)),
            'total_due_interest' => (float) $summaryRows->sum(fn ($row) => (float) ($row->due_interest_amount ?? 0)),
            'total_arrears' => (float) $summaryRows->sum(fn ($row) => (float) ($row->arrears_amount ?? 0)),
            'submitted_accounts' => (int) $summaryRows->filter(fn ($row) => strtolower((string) $row->status) === 'submitted')->count(),
            'active_accounts' => (int) $summaryRows->filter(fn ($row) => in_array(strtolower((string) $row->status), ['active', 'released', 'approved'], true))->count(),
            'arrears_accounts' => (int) $summaryRows->filter(fn ($row) => strtolower((string) $row->status) === 'arrears' || (float) ($row->arrears_amount ?? 0) > 0)->count(),
            'settled_accounts' => (int) $summaryRows->filter(fn ($row) => strtolower((string) $row->status) === 'settled')->count(),
        ];

        $statusBreakdown = $summaryRows
            ->groupBy(fn ($row) => strtolower((string) ($row->status ?? 'unknown')))
            ->map(function ($group, $status) {
                return [
                    'status' => $status,
                    'count' => $group->count(),
                    'approved' => (float) $group->sum(fn ($row) => (float) ($row->approved_amount ?? 0)),
                    'arrears' => (float) $group->sum(fn ($row) => (float) ($row->arrears_amount ?? 0)),
                ];
            })
            ->values();

        $typeBreakdown = $summaryRows
            ->groupBy(fn ($row) => strtolower((string) ($row->mortgage_type ?? 'unknown')))
            ->map(function ($group, $type) {
                return [
                    'mortgage_type' => $type,
                    'count' => $group->count(),
                    'requested' => (float) $group->sum(fn ($row) => (float) ($row->requested_amount ?? 0)),
                    'approved' => (float) $group->sum(fn ($row) => (float) ($row->approved_amount ?? 0)),
                ];
            })
            ->values();

        $records = $baseQuery->paginate($perPage);

        // Next due date / days overdue by contract dates (mortgages.due_date comes from schedule rows, which can be dated wrong).
        $asOf = Carbon::parse(Carbon::now((string) config('app.business_timezone', 'Asia/Colombo'))->toDateString());
        $records->getCollection()->transform(function (Mortgage $mortgage) use ($asOf) {
            return in_array(strtolower((string) $mortgage->status), ['settled', 'rejected', 'draft', 'submitted'], true)
                ? $mortgage
                : $this->withMortgageContractStatus($mortgage, $asOf);
        });

        return response()->json([
            'summary' => $summary,
            'status_breakdown' => $statusBreakdown,
            'type_breakdown' => $typeBreakdown,
            'data' => $records,
        ]);
    }

    public function documents(Request $request, int $id): JsonResponse
    {
        $mortgage = $this->resolveMortgageOrFail($request, $id);

        $documents = MortgageDocument::where('mortgage_id', $mortgage->id)->get();
        return response()->json([
            'data' => $documents,
        ]);
    }

    public function storeDocument(Request $request, int $id): JsonResponse
    {
        $request->validate([
            'document_type' => 'required|string',
            'file' => 'required|file|mimes:pdf,doc,docx,jpg,jpeg,png|max:10240',
        ]);

        $mortgage = $this->resolveMortgageOrFail($request, $id);
        $user = $request->user();

        if ($request->hasFile('file')) {
            $file = $request->file('file');
            $originalName = $file->getClientOriginalName();
            $fileName = time() . '_' . $originalName;
            $filePath = $file->storeAs('mortgage_documents', $fileName, 'public');

            $document = MortgageDocument::create([
                'mortgage_id' => $id,
                'document_type' => $request->document_type,
                'file_path' => $filePath,
                'original_name' => $originalName,
                'uploaded_by' => $user->id,
            ]);

            return response()->json([
                'message' => 'Document uploaded successfully',
                'document' => $document,
            ], 201);
        }

        return response()->json(['message' => 'No file uploaded'], 400);
    }

    public function schedule(Request $request, int $id): JsonResponse
    {
        $mortgage = $this->resolveMortgageOrFail($request, $id);

        $schedules = MortgageSchedule::where('mortgage_id', $mortgage->id)->orderBy('installment_no')->get();
        return response()->json([
            'data' => $schedules,
        ]);
    }

    // Update status with allowed transitions
    public function updateStatus(Request $request, int $id): JsonResponse
    {
        $user = $request->user();
        $validated = $request->validate([
            'action' => ['required', 'in:submit,approve,reject,release'],
            'note' => ['nullable', 'string'],
        ]);

        $mortgage = $this->resolveMortgageOrFail($request, $id);

        $map = [
            'draft' => [
                'submit' => 'submitted',
                'approve' => 'approved',
                'reject' => 'rejected',
            ],
            'submitted' => [
                'approve' => 'approved',
                'reject' => 'rejected',
            ],
            'approved' => [
                'release' => 'released',
            ],
        ];

        $current = strtolower(trim((string) ($mortgage->status ?? 'draft')));
        $action = $validated['action'];

        if (!isset($map[$current]) || !isset($map[$current][$action])) {
            return response()->json([
                'message' => "Cannot {$action} mortgage while status is \"{$current}\".",
                'current' => $current,
                'action' => $action,
            ], 422);
        }

        $next = $map[$current][$action];

        $mortgage->status = $next;
        if ($next === 'approved') {
            $mortgage->approved_by = $user->id ?? null;
            $mortgage->approved_at = now();

            $principal = (float) ($mortgage->approved_amount ?? $mortgage->requested_amount ?? 0);
            $mortgage->setAttribute('due_amount', round(max($principal, 0), 2));
            $mortgage->setAttribute('due_interest_amount', round($this->calculateCurrentInterestDue($mortgage, $principal), 2));

            // Generate exactly one QR identity per mortgage and keep it stable forever.
            if (trim((string) ($mortgage->mortgage_qr_code ?? '')) === '') {
                $mortgage->setAttribute('mortgage_qr_code', $this->generateUniqueMortgageQrCode((int) $mortgage->id));
            }
            if (empty($mortgage->mortgage_qr_generated_at)) {
                $mortgage->setAttribute('mortgage_qr_generated_at', now());
            }

            // Build schedule immediately and use first upcoming installment as collection due date.
            $mortgage->save();
            $this->ensureScheduleRecords($mortgage);

            if ($this->isFixedInterestMortgage($mortgage)) {
                // Fixed interest: what is owed is the contract (capital + all contract interest).
                $position = $this->fixedContractPosition($mortgage, 0, 0);
                if ($position['contract_total'] > 0) {
                    $mortgage->setAttribute('due_amount', $position['capital_left']);
                    $mortgage->setAttribute('due_interest_amount', $position['interest_left']);
                }
            }

            $nextDueDate = $this->resolveNextScheduleDueDate((int) $mortgage->id);
            if ($nextDueDate) {
                $mortgage->setAttribute('due_date', $nextDueDate->toDateString());
            }
        }
        $mortgage->save();

        if ($next === 'approved') {
            $this->sendMortgageApprovalSms($mortgage);
        }

        return response()->json([
            'id' => $mortgage->id,
            'status' => $mortgage->status,
            'due_date' => $mortgage->due_date,
            'due_amount' => $mortgage->due_amount,
            'due_interest_amount' => $mortgage->due_interest_amount,
            'mortgage_qr_code' => $mortgage->mortgage_qr_code,
            'mortgage_qr_generated_at' => $mortgage->mortgage_qr_generated_at,
        ]);
    }

    /**
     * Store a payment for a mortgage
     */
    public function storePayment(Request $request, int $id): JsonResponse
    {
        $user = $request->user();
        $validated = $request->validate([
            'mortgage_id' => ['nullable', 'integer'],
            'branch_id' => ['nullable', 'integer'],
            'user_id' => ['nullable', 'integer'],
            'amount' => ['required', 'numeric', 'min:0.01'],
            'paid_date' => ['nullable', 'date'],
            'date' => ['nullable', 'date'],
            'payment_method' => ['nullable', 'in:cash,bank,transfer,cheque,card'],
            'method' => ['nullable', 'in:cash,bank,transfer,cheque,card'],
            'remarks' => ['nullable', 'string'],
            'note' => ['nullable', 'string'],
            'schedule_id' => ['nullable', 'integer'],
            'collected_by' => ['nullable', 'integer'],
        ]);

        $mortgage = $this->resolveMortgageOrFail($request, $id);

        if (!empty($validated['mortgage_id']) && (int) $validated['mortgage_id'] !== (int) $mortgage->id) {
            return response()->json([
                'message' => 'mortgage_id mismatch with route mortgage id',
            ], 422);
        }

        $paidDate = (string) ($validated['paid_date'] ?? $validated['date'] ?? now()->toDateString());
        $paymentMethod = (string) ($validated['payment_method'] ?? $validated['method'] ?? 'cash');
        $remarks = $validated['remarks'] ?? $validated['note'] ?? null;
        $collectorId = (int) ($validated['collected_by'] ?? ($user->id ?? 1));
        $branchId = (int) ($validated['branch_id'] ?? ($user->branch_id ?? $mortgage->branch_id ?? 1));
        $userId = (int) ($validated['user_id'] ?? ($user->id ?? $collectorId));
        $amount = round((float) $validated['amount'], 2);

        $result = DB::transaction(function () use ($mortgage, $validated, $paidDate, $paymentMethod, $remarks, $collectorId, $branchId, $userId, $amount) {
            $this->ensureScheduleRecords($mortgage);

            $principalBase = (float) ($mortgage->approved_amount ?? $mortgage->requested_amount ?? 0);
            $totalPrincipalPaid = (float) MortgagePayment::where('mortgage_id', $mortgage->id)->sum('principal_amount');
            $outstandingBefore = round(max($principalBase - $totalPrincipalPaid, 0), 2);

            $fixedBefore = null;
            if ($this->isFixedInterestMortgage($mortgage)) {
                $fixedBefore = $this->fixedContractPosition(
                    $mortgage,
                    (float) MortgagePayment::where('mortgage_id', $mortgage->id)->sum('interest_amount'),
                    $totalPrincipalPaid
                );
                if ($fixedBefore['contract_total'] <= 0) {
                    $fixedBefore = null;
                }
            }

            if ($fixedBefore !== null) {
                // Fixed interest: profit is the contract interest (one installment's interest first, the rest capital).
                // What is owed = contract total - everything paid.
                if ($amount > $fixedBefore['balance'] + 0.01) {
                    throw ValidationException::withMessages([
                        'amount' => 'The amount is more than the customer still owes (' . number_format($fixedBefore['balance'], 2) . ').',
                    ]);
                }

                $split = $this->fixedPaymentSplit($amount, $fixedBefore);
                $interestDueBefore = $fixedBefore['interest_left'];
                $interestPaid = round($split['interest'], 2);
                $principalPaid = round($split['capital'], 2);
                $profitAmount = $interestPaid;
                $arrearsAmount = 0.0; // set from the contract below, once the payment is saved
                $newDueAmount = round(max($fixedBefore['capital_left'] - $principalPaid, 0), 2);
                $newDueInterest = round(max($fixedBefore['interest_left'] - $interestPaid, 0), 2);
                $outstandingAfter = $newDueAmount;
                $isFullSettlement = ($newDueAmount + $newDueInterest) <= 0.01;
                if ($isFullSettlement) {
                    $newDueAmount = 0.0;
                    $newDueInterest = 0.0;
                    $outstandingAfter = 0.0;
                }
            } else {
                // Reducing balance, interest-first algorithm:
                // - If payment < current interest due: all payment is profit and unpaid interest is capitalized to due principal.
                // - If payment >= current interest due: interest due is profit, remaining amount reduces due principal.
                // - Next due interest is recalculated from the new due principal.
                $principalDueBefore = max((float) ($mortgage->due_amount ?? $outstandingBefore), 0);
                $interestDueBefore = max((float) ($mortgage->due_interest_amount ?? $this->calculateCurrentInterestDue($mortgage, $principalDueBefore)), 0);
                $totalDueBefore = round($principalDueBefore + $interestDueBefore, 2);
                $isFullSettlement = $amount >= ($totalDueBefore - 0.01);

                if ($isFullSettlement) {
                    $interestPaid = round($interestDueBefore, 2);
                    $principalPaid = round($principalDueBefore, 2);
                    $profitAmount = $interestPaid;
                    $arrearsAmount = 0.0;
                    $newDueAmount = 0.0;
                    $newDueInterest = 0.0;
                    $outstandingAfter = 0.0;
                } else {
                    $interestPaid = round(min($amount, $interestDueBefore), 2);
                    $profitAmount = $interestPaid;
                    $arrearsAmount = $amount < $interestDueBefore ? round($interestDueBefore - $amount, 2) : 0.0;

                    if ($amount >= $interestDueBefore) {
                        $principalPaid = round($amount - $interestDueBefore, 2);
                        $principalPaid = min($principalPaid, $principalDueBefore);
                        $newDueAmount = round(max($principalDueBefore - $principalPaid, 0), 2);
                    } else {
                        $principalPaid = 0.0;
                        $unpaidInterest = round($interestDueBefore - $amount, 2);
                        $newDueAmount = round($principalDueBefore + $unpaidInterest, 2);
                    }

                    $outstandingAfter = $newDueAmount;
                    $newDueInterest = round($this->calculateCurrentInterestDue($mortgage, $newDueAmount), 2);
                }
            }

            $mortgage->setAttribute('due_amount', $newDueAmount);
            $mortgage->setAttribute('due_interest_amount', $newDueInterest);
            $mortgage->setAttribute('arrears_amount', $arrearsAmount);

            $paidAt = Carbon::parse($paidDate);
            $nextDueDate = $this->addFrequency($paidAt, (string) ($mortgage->installment_frequency ?? 'monthly'));
            $mortgage->setAttribute('due_date', $nextDueDate->toDateString());

            if ((float) $mortgage->due_amount <= 0.01 && (float) $mortgage->due_interest_amount <= 0.01) {
                $mortgage->status = 'settled';
                $mortgage->due_date = null;
                $mortgage->setAttribute('arrears_amount', 0);
            } elseif ($arrearsAmount > 0) {
                $mortgage->status = 'arrears';
            } elseif ($mortgage->status === 'arrears') {
                $mortgage->status = 'active';
            }

            // Persist updated mortgage snapshot (due amounts, arrears, status, due date)
            $mortgage->save();

            $targetSchedule = null;
            if (!empty($validated['schedule_id'])) {
                $targetSchedule = MortgageSchedule::where('mortgage_id', $mortgage->id)
                    ->where('id', (int) $validated['schedule_id'])
                    ->first();
            }

            $payment = MortgagePayment::create([
                'mortgage_id' => $mortgage->id,
                'branch_id' => $branchId,
                'user_id' => $userId,
                'schedule_id' => $targetSchedule?->id,
                'paid_date' => $paidDate,
                'amount' => $amount,
                'interest_amount' => $interestPaid,
                'principal_amount' => $principalPaid,
                'profit_amount' => $profitAmount,
                'outstanding_principal_after' => $outstandingAfter,
                'payment_method' => $paymentMethod,
                'remarks' => $remarks,
                'collected_by' => $collectorId,
            ]);

            $this->applyPaymentToSchedules($mortgage, $amount, $targetSchedule?->id, $paidDate);

            // Stored arrears follow the contract rule (same as the list and Payment History), now that the payment is saved.
            if ($mortgage->status !== 'settled') {
                $mortgage->setAttribute('arrears_amount', $this->computeMortgageArrearsByDate(
                    $mortgage,
                    Carbon::parse(Carbon::now((string) config('app.business_timezone', 'Asia/Colombo'))->toDateString())
                ));
                if ($fixedBefore !== null) {
                    // Fixed interest: the status follows the contract arrears.
                    if ((float) $mortgage->arrears_amount > 0.009) {
                        $mortgage->status = 'arrears';
                    } elseif ($mortgage->status === 'arrears') {
                        $mortgage->status = 'active';
                    }
                }
            }
            $this->recalculateScheduleInterest($mortgage, $outstandingAfter);

            $scheduleDueDate = $this->resolveNextScheduleDueDate((int) $mortgage->id);
            if ($scheduleDueDate) {
                $mortgage->setAttribute('due_date', $scheduleDueDate->toDateString());
            } elseif ($mortgage->status === 'settled') {
                $mortgage->setAttribute('due_date', null);
            }
            $mortgage->save();

            if ($isFullSettlement) {
                $this->closeSchedulesOnSettlement($mortgage);
            }

            return [
                'payment' => $payment,
                'mortgage_status' => (string) $mortgage->status,
                'due_date' => $mortgage->due_date,
                'interest_due' => $interestDueBefore,
                'interest_paid' => $interestPaid,
                'principal_paid' => $principalPaid,
                'profit_amount' => $profitAmount,
                'outstanding_principal_after' => $outstandingAfter,
                'due_amount' => (float) $mortgage->due_amount,
                'due_interest_amount' => (float) $mortgage->due_interest_amount,
                'arrears_amount' => (float) $mortgage->arrears_amount,
                'is_settled' => $isFullSettlement,
            ];
        });

        $mortgage->loadMissing('customer:id,first_name,last_name,phone');
        $customerPhone = trim((string) optional($mortgage->customer)->phone);
        if ($customerPhone !== '') {
            /** @var SmsGatewayService $smsService */
            $smsService = app(SmsGatewayService::class);
            $customerName = trim(
                ((string) optional($mortgage->customer)->first_name) . ' ' .
                ((string) optional($mortgage->customer)->last_name)
            ) ?: 'Customer';
            $messageContext = [
                'customer_name' => $customerName,
                'amount' => number_format((float) $amount, 2, '.', ''),
                'date' => $paidDate,
                'reference' => 'MOR-' . (string) $mortgage->id,
                'module' => 'Mortgage',
            ];
            $smsMessage = $smsService->buildCollectionMessage($messageContext);
            $smsService->send($customerPhone, $smsMessage, [
                'module' => 'Mortgage Collection',
                'reference' => 'MOR-' . (string) $mortgage->id,
                'customer_name' => $customerName,
                'branch_id' => (int) ($mortgage->branch_id ?? 0),
                'user_id' => (int) ($mortgage->updated_by ?? $mortgage->created_by ?? 0),
            ]);

            /** @var WhatsappGatewayService $whatsappService */
            $whatsappService = app(WhatsappGatewayService::class);
            $whatsappMessage = $whatsappService->buildCollectionMessage($messageContext);
            $whatsappService->send($customerPhone, $whatsappMessage);
        }

        return response()->json([
            'id' => $result['payment']->id,
            'status' => 'recorded',
            'mortgage_status' => $result['mortgage_status'],
            'due_date' => $result['due_date'],
            'interest_due' => $result['interest_due'],
            'interest_paid' => $result['interest_paid'],
            'principal_paid' => $result['principal_paid'],
            'profit_amount' => $result['profit_amount'],
            'outstanding_principal_after' => $result['outstanding_principal_after'],
            'due_amount' => $result['due_amount'],
            'due_interest_amount' => $result['due_interest_amount'],
            'arrears_amount' => $result['arrears_amount'],
            'is_settled' => $result['is_settled'],
        ], 201);
    }

    /**
     * Manually adjust interest due on a mortgage.
     *
     * Used by officers when interest and principal are paid on different dates
     * and a manual waiver or special interest charge is required.
     */
    public function adjustInterest(Request $request, int $id): JsonResponse
    {
        $user = $request->user();

        $validated = $request->validate([
            'mode' => ['required', 'in:waive,add'],
            'amount' => ['required', 'numeric', 'min:0.01'],
            'note' => ['nullable', 'string'],
        ]);

        $mortgage = $this->resolveMortgageOrFail($request, $id);

        if (in_array($mortgage->status, ['settled', 'rejected'], true)) {
            return response()->json([
                'message' => 'Cannot adjust interest for settled or rejected mortgages.',
            ], 422);
        }

        $amount = round((float) $validated['amount'], 2);

        DB::transaction(function () use ($mortgage, $validated, $amount, $user) {
            $currentInterest = max((float) ($mortgage->due_interest_amount ?? 0), 0);
            $currentArrears = max((float) ($mortgage->arrears_amount ?? 0), 0);

            if ($validated['mode'] === 'waive') {
                // Waive (cut off) part of the interest due.
                $delta = min($amount, $currentInterest);
                $newInterest = round(max($currentInterest - $delta, 0), 2);

                // Also reduce arrears by the same waived amount (up to zero)
                $newArrears = round(max($currentArrears - $delta, 0), 2);
                $mortgage->setAttribute('arrears_amount', $newArrears);

                $mortgage->setAttribute('due_interest_amount', $newInterest);

                // If arrears cleared, move account back to active if previously in arrears
                if ($newArrears <= 0.01 && $mortgage->status === 'arrears') {
                    $mortgage->status = 'active';
                }
            } else {
                // Add special interest amount (e.g. extra week interest)
                $newInterest = round($currentInterest + $amount, 2);
                $mortgage->setAttribute('due_interest_amount', $newInterest);
                // Do not automatically change arrears here; it will follow future collections.
            }

            $mortgage->save();
        });

        // Refresh snapshot
        $mortgage->refresh();

        return response()->json([
            'id' => $mortgage->id,
            'status' => $mortgage->status,
            'due_amount' => (float) ($mortgage->due_amount ?? 0),
            'due_interest_amount' => (float) ($mortgage->due_interest_amount ?? 0),
            'arrears_amount' => (float) ($mortgage->arrears_amount ?? 0),
        ]);
    }

    private function closeSchedulesOnSettlement(Mortgage $mortgage): void
    {
        /** @var \Illuminate\Database\Eloquent\Collection<int, \App\Models\MortgageSchedule> $schedules */
        $schedules = MortgageSchedule::where('mortgage_id', $mortgage->id)
            ->whereIn('status', ['pending', 'partially_paid', 'overdue'])
            ->get();

        foreach ($schedules as $schedule) {
            $schedule->paid_amount = $schedule->total_amount;
            $schedule->status = 'paid';
            $schedule->save();
        }
    }

    /** Interest type "Fixed" (default) uses the contract's flat interest; only "Reducing Balance" works on the capital left. */
    public function isFixedInterestMortgage(Mortgage $mortgage): bool
    {
        return strtolower(trim((string) ($mortgage->interest_type ?? 'fixed'))) !== 'reducing';
    }

    /**
     * Fixed interest: the contract decides the interest (mortgage_schedules rows: principal + interest).
     * What is still owed = contract capital/interest minus the capital/interest of all payments so far.
     *
     * @return array{contract_interest: float, contract_capital: float, contract_total: float, installment_interest: float, interest_left: float, capital_left: float, balance: float}
     */
    public function fixedContractPosition(Mortgage $mortgage, float $interestPaid, float $capitalPaid): array
    {
        $rows = MortgageSchedule::query()
            ->where('mortgage_id', $mortgage->id)
            ->orderBy('installment_no')
            ->get(['interest', 'principal']);

        $contractInterest = (int) round((float) $rows->sum('interest') * 100);
        $contractCapital = (int) round((float) $rows->sum('principal') * 100);
        $installmentInterest = $rows->isEmpty() ? 0 : (int) round((float) $rows->first()->interest * 100);
        $interestLeft = max($contractInterest - (int) round($interestPaid * 100), 0);
        $capitalLeft = max($contractCapital - (int) round($capitalPaid * 100), 0);

        return [
            'contract_interest' => $contractInterest / 100,
            'contract_capital' => $contractCapital / 100,
            'contract_total' => ($contractInterest + $contractCapital) / 100,
            'installment_interest' => $installmentInterest / 100,
            'interest_left' => $interestLeft / 100,
            'capital_left' => $capitalLeft / 100,
            'balance' => ($interestLeft + $capitalLeft) / 100,
        ];
    }

    /**
     * Fixed interest split of one payment (same rule as microfinance):
     * interest first, up to one installment's contract interest; the rest is capital (capped at the capital left);
     * anything more (capital already fully paid) is interest. Never more interest than the contract interest left.
     *
     * @param array{installment_interest: float, interest_left: float, capital_left: float} $position
     * @return array{interest: float, capital: float}
     */
    public function fixedPaymentSplit(float $amount, array $position): array
    {
        $left = max((int) round($amount * 100), 0);
        $interestLeft = (int) round($position['interest_left'] * 100);
        $capitalLeft = (int) round($position['capital_left'] * 100);

        $interest = min($left, (int) round($position['installment_interest'] * 100), $interestLeft);
        $left -= $interest;
        $capital = min($left, $capitalLeft);
        $left -= $capital;
        $extra = min($left, $interestLeft - $interest);
        $interest += $extra;

        return ['interest' => $interest / 100, 'capital' => $capital / 100];
    }

    private function calculateCurrentInterestDue(Mortgage $mortgage, float $principal): float
    {
        if ($principal <= 0) {
            return 0.0;
        }

        $periodRate = $this->getPeriodInterestRate(
            (float) ($mortgage->interest_rate ?? 0),
            (string) ($mortgage->interest_calculation_frequency ?? 'monthly'),
            (string) ($mortgage->installment_frequency ?? 'monthly')
        );
        return max(round($principal * $periodRate, 2), 0);
    }

    private function getPeriodInterestRate(float $ratePercent, string $calculationFrequency, string $targetFrequency): float
    {
        $annualRate = max($ratePercent, 0) / 100;
        $calcPeriodsPerYear = match (strtolower(trim($calculationFrequency))) {
            'daily' => 365,
            'weekly' => 52,
            'monthly' => 12,
            'quarterly' => 4,
            'yearly' => 1,
            default => 12,
        };

        $targetPeriodsPerYear = match (strtolower(trim($targetFrequency))) {
            'daily' => 365,
            'weekly' => 52,
            'monthly' => 12,
            'quarterly' => 4,
            'yearly' => 1,
            default => 12,
        };

        if ($annualRate <= 0 || $calcPeriodsPerYear <= 0 || $targetPeriodsPerYear <= 0) {
            return 0.0;
        }

        $calcPeriodRate = $annualRate / $calcPeriodsPerYear;
        $effectiveAnnualRate = pow(1 + $calcPeriodRate, $calcPeriodsPerYear) - 1;

        return pow(1 + $effectiveAnnualRate, 1 / $targetPeriodsPerYear) - 1;
    }

    private function installmentsPerYear(string $frequency): int
    {
        return match (strtolower(trim($frequency))) {
            'daily' => 365,
            'weekly' => 52,
            'quarterly' => 4,
            'yearly' => 1,
            default => 12,
        };
    }

    private function addFrequency(Carbon $date, string $frequency): Carbon
    {
        return match (strtolower(trim($frequency))) {
            'daily' => $date->copy()->addDay(),
            'weekly' => $date->copy()->addWeek(),
            'quarterly' => $date->copy()->addMonths(3),
            'yearly' => $date->copy()->addYear(),
            default => $date->copy()->addMonth(),
        };
    }

    private function resolveNextScheduleDueDate(int $mortgageId): ?Carbon
    {
        $next = MortgageSchedule::query()
            ->where('mortgage_id', $mortgageId)
            ->whereIn('status', ['pending', 'partially_paid', 'overdue'])
            ->orderBy('installment_no')
            ->orderBy('due_date')
            ->first();

        if (!$next || empty($next->due_date)) {
            return null;
        }

        return Carbon::parse((string) $next->due_date);
    }

    private function ensureScheduleRecords(Mortgage $mortgage): void
    {
        $hasSchedule = MortgageSchedule::where('mortgage_id', $mortgage->id)->exists();
        if ($hasSchedule) {
            return;
        }

        $principal = (float) ($mortgage->approved_amount ?? $mortgage->requested_amount ?? 0);
        $tenureMonths = max(1, (int) ($mortgage->tenure_months ?? 1));
        $frequency = (string) ($mortgage->installment_frequency ?? 'monthly');
        $interestCalculationFrequency = (string) ($mortgage->interest_calculation_frequency ?? 'monthly');
        $ratePercent = (float) ($mortgage->interest_rate ?? 0);
        $installmentsPerYear = $this->installmentsPerYear($frequency);
        $installmentCount = max(1, (int) ceil(($tenureMonths / 12) * $installmentsPerYear));
        $calculationPeriodsPerYear = $this->installmentsPerYear($interestCalculationFrequency);

        if ($principal <= 0) {
            return;
        }

        $remainingPrincipal = $principal;
        $principalPerInstallment = round($principal / $installmentCount, 2);
        $periodRate = $this->getPeriodInterestRate($ratePercent, $interestCalculationFrequency, $frequency);
        $annualRate = max($ratePercent, 0) / 100;
        $fixedRatePerCalcPeriod = $calculationPeriodsPerYear > 0 ? ($annualRate / $calculationPeriodsPerYear) : 0;
        $fixedCalculationPeriodsInTenure = max(1, (int) ceil(($tenureMonths / 12) * $calculationPeriodsPerYear));
        $fixedInterestTotal = $principal * $fixedRatePerCalcPeriod * $fixedCalculationPeriodsInTenure;
        $fixedInterestPerInstallment = round($fixedInterestTotal / $installmentCount, 2);

        $scheduleBaseDate = $mortgage->start_date ?? $mortgage->approved_at ?? $mortgage->created_at ?? now();
        $dueDate = Carbon::parse($scheduleBaseDate);

        for ($i = 1; $i <= $installmentCount; $i++) {
            $dueDate = $this->addFrequency($dueDate, $frequency);
            $principalPart = $i === $installmentCount ? round($remainingPrincipal, 2) : $principalPerInstallment;
            $interestPart = strtolower((string) $mortgage->interest_type) === 'reducing'
                ? round($remainingPrincipal * $periodRate, 2)
                : $fixedInterestPerInstallment;

            MortgageSchedule::create([
                'mortgage_id' => $mortgage->id,
                'installment_no' => $i,
                'due_date' => $dueDate->toDateString(),
                'principal' => $principalPart,
                'interest' => $interestPart,
                'total_amount' => round($principalPart + $interestPart, 2),
                'paid_amount' => 0,
                'status' => 'pending',
            ]);

            $remainingPrincipal = max($remainingPrincipal - $principalPart, 0);
        }
    }

    private function applyPaymentToSchedules(Mortgage $mortgage, float $amount, ?int $scheduleId, string $paidDate): void
    {
        $remaining = $amount;
        $paidAt = Carbon::parse($paidDate)->startOfDay();

        $scheduleQuery = MortgageSchedule::where('mortgage_id', $mortgage->id)
            ->whereIn('status', ['pending', 'partially_paid', 'overdue'])
            ->orderBy('installment_no');

        if ($scheduleId) {
            $startSchedule = MortgageSchedule::where('mortgage_id', $mortgage->id)->where('id', $scheduleId)->first();
            if ($startSchedule) {
                $scheduleQuery->where('installment_no', '>=', $startSchedule->installment_no);
            }
        }

        /** @var \Illuminate\Database\Eloquent\Collection<int, \App\Models\MortgageSchedule> $schedules */
        $schedules = $scheduleQuery->get();
        foreach ($schedules as $schedule) {
            if ($remaining <= 0) {
                break;
            }

            $currentPaid = (float) $schedule->paid_amount;
            $dueTotal = (float) $schedule->total_amount;
            $balance = max($dueTotal - $currentPaid, 0);
            if ($balance <= 0) {
                continue;
            }

            $apply = min($remaining, $balance);
            $schedule->paid_amount = round($currentPaid + $apply, 2);
            $remaining = round($remaining - $apply, 2);

            if ((float) $schedule->paid_amount >= $dueTotal - 0.01) {
                $schedule->status = 'paid';
            } elseif ($schedule->due_date && Carbon::parse($schedule->due_date)->lt($paidAt)) {
                $schedule->status = 'overdue';
            } else {
                $schedule->status = 'partially_paid';
            }

            $schedule->save();
        }
    }

    private function recalculateScheduleInterest(Mortgage $mortgage, float $startingOutstandingPrincipal): void
    {
        /** @var \Illuminate\Database\Eloquent\Collection<int, \App\Models\MortgageSchedule> $pendingSchedules */
        $pendingSchedules = MortgageSchedule::where('mortgage_id', $mortgage->id)
            ->whereIn('status', ['pending', 'partially_paid', 'overdue'])
            ->orderBy('installment_no')
            ->get();

        if ($pendingSchedules->isEmpty()) {
            return;
        }

        $outstanding = $startingOutstandingPrincipal;
        $periodRate = $this->getPeriodInterestRate(
            (float) ($mortgage->interest_rate ?? 0),
            (string) ($mortgage->interest_calculation_frequency ?? 'monthly'),
            (string) ($mortgage->installment_frequency ?? 'monthly')
        );

        foreach ($pendingSchedules as $schedule) {
            $principalPart = (float) $schedule->principal;
            if (strtolower((string) $mortgage->interest_type) === 'reducing') {
                $interestPart = round($outstanding * $periodRate, 2);
                $schedule->interest = $interestPart;
                $schedule->total_amount = round($principalPart + $interestPart, 2);
            }

            if ((float) $schedule->paid_amount >= (float) $schedule->total_amount - 0.01) {
                $schedule->status = 'paid';
            } elseif ($schedule->due_date && Carbon::parse($schedule->due_date)->lt(now())) {
                $schedule->status = 'overdue';
            } elseif ((float) $schedule->paid_amount > 0) {
                $schedule->status = 'partially_paid';
            } else {
                $schedule->status = 'pending';
            }

            $schedule->save();
            $outstanding = max($outstanding - $principalPart, 0);
        }
    }

    private function refreshMortgageArrears(Mortgage $mortgage): void
    {
        $arrears = (float) MortgageSchedule::where('mortgage_id', $mortgage->id)
            ->whereIn('status', ['overdue', 'partially_paid'])
            ->sum(DB::raw('GREATEST(total_amount - paid_amount, 0)'));

        $mortgage->setAttribute('arrears_amount', round(max($arrears, 0), 2));
        if ($mortgage->arrears_amount > 0 && in_array($mortgage->status, ['approved', 'active', 'released'], true)) {
            $mortgage->status = 'arrears';
        }
        $mortgage->save();
    }

}
