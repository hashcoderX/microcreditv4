<?php

namespace App\Http\Controllers\Api\Microfinance;

use App\Http\Controllers\Controller;
use App\Models\Customer;
use App\Models\EmployeeWallet;
use App\Models\LoanPenaltyRule;
use App\Models\MicrofinanceLoanCollection;
use App\Models\MicrofinanceLoanRequest;
use App\Models\User;
use App\Services\ActivityLog\ActivityLogger;
use App\Services\Microfinance\LoanScheduleCalendar;
use App\Services\Microfinance\ParReport;
use App\Services\Penalty\PenaltyFormula;
use App\Services\SmsGatewayService;
use Carbon\Carbon;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

class LoanCollectionController extends Controller
{
    private const INDEX_CACHE_REGISTRY_KEY = 'mf_collections:index:cache_keys';
    private const INDEX_CACHE_TTL_SECONDS = 20;
    private const INDEX_CACHE_MAX_KEYS = 200;
    private const INDEX_CACHE_MAX_LIMIT = 500;
    /** @var array<string, true>|null */
    private ?LoanScheduleCalendar $scheduleCalendar = null;

    /**
     * @return array{scheme:string,value_mode:string,amount_or_rate:float,penalty_base:string}
     */
    private function resolveMicrofinancePenaltyRule(?string $scheme): array
    {
        $rawScheme = trim((string) $scheme);
        $normalizedScheme = strtolower($rawScheme);

        if (preg_match('/^rule_(\d+)$/i', $rawScheme, $matches) === 1) {
            $ruleId = (int) ($matches[1] ?? 0);
            if ($ruleId > 0) {
                $rule = LoanPenaltyRule::query()
                    ->where('id', $ruleId)
                    ->where('applicable_for', 'microfinance')
                    ->where('is_active', true)
                    ->first();

                if ($rule) {
                    $type = strtolower(trim((string) ($rule->penalty_type ?? 'daily_percentage')));
                    if (!in_array($type, ['fixed_daily', 'daily_percentage', 'fixed_weekly', 'weekly_percentage', 'one_time', 'monthly_percentage'], true)) {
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
                        'scheme' => $type,
                        'value_mode' => $valueMode,
                        'amount_or_rate' => max((float) ($rule->amount_or_rate ?? 0), 0),
                        'penalty_base' => in_array((string) ($rule->penalty_base ?? ''), ['installment_amount', 'arrears_amount', 'loan_amount'], true)
                            ? (string) $rule->penalty_base
                            : 'installment_amount',
                    ];
                }
            }
        }

        if (!in_array($normalizedScheme, ['fixed_daily', 'daily_percentage', 'fixed_weekly', 'weekly_percentage', 'one_time', 'monthly_percentage'], true)) {
            $normalizedScheme = 'daily_percentage';
        }

        $defaultValueMode = in_array($normalizedScheme, ['daily_percentage', 'weekly_percentage', 'monthly_percentage'], true)
            ? 'percentage'
            : 'amount';

        $rule = LoanPenaltyRule::query()
            ->where('applicable_for', 'microfinance')
            ->where('penalty_type', $normalizedScheme)
            ->where('is_active', true)
            ->orderBy('display_order')
            ->orderBy('id')
            ->first();

        if (!$rule) {
            return [
                'scheme' => $normalizedScheme,
                'value_mode' => $defaultValueMode,
                'amount_or_rate' => 0.0,
                'penalty_base' => 'installment_amount',
            ];
        }

        $valueMode = strtolower(trim((string) ($rule->value_mode ?? $defaultValueMode)));
        if (!in_array($valueMode, ['amount', 'percentage'], true)) {
            $valueMode = $defaultValueMode;
        }

        return [
            'scheme' => $normalizedScheme,
            'value_mode' => $valueMode,
            'amount_or_rate' => max((float) ($rule->amount_or_rate ?? 0), 0),
            'penalty_base' => in_array((string) ($rule->penalty_base ?? ''), ['installment_amount', 'arrears_amount', 'loan_amount'], true)
                ? (string) $rule->penalty_base
                : 'installment_amount',
        ];
    }

    private function resolvePenaltyBaseAmount(string $penaltyBase, float $installmentAmount, float $arrearsAmount, float $loanAmount): float
    {
        return match ($penaltyBase) {
            'arrears_amount' => max($arrearsAmount, 0),
            'loan_amount' => max($loanAmount, 0),
            default => max($installmentAmount, 0),
        };
    }

    /**
     * @return array{penalty_amount:float,late_days:int,rate_or_amount:float,value_mode:string,scheme:string,penalty_base:string,base_amount:float}
     */
    private function calculatePenaltyByScheme(
        ?string $dueDate,
        string $collectionDate,
        int $graceDays,
        float $installmentAmount,
        float $arrearsAmount,
        float $loanAmount,
        ?string $penaltyScheme
    ): array {
        $lateDays = 0;
        if (!empty($dueDate)) {
            $due = new \DateTimeImmutable((string) $dueDate);
            $paid = new \DateTimeImmutable($collectionDate);
            $dayDiff = (int) $due->diff($paid)->format('%r%a');
            if ($dayDiff > $graceDays) {
                $lateDays = $dayDiff - $graceDays;
            }
        }

        $rule = $this->resolveMicrofinancePenaltyRule($penaltyScheme);
        $rateOrAmount = max((float) ($rule['amount_or_rate'] ?? 0), 0);
        $valueMode = (string) ($rule['value_mode'] ?? 'amount');
        $scheme = (string) ($rule['scheme'] ?? 'daily_percentage');
        $penaltyBase = (string) ($rule['penalty_base'] ?? 'installment_amount');
        $baseAmount = $this->resolvePenaltyBaseAmount($penaltyBase, $installmentAmount, $arrearsAmount, $loanAmount);

        if ($lateDays <= 0 || $rateOrAmount <= 0) {
            return [
                'penalty_amount' => 0.0,
                'late_days' => max($lateDays, 0),
                'rate_or_amount' => $rateOrAmount,
                'value_mode' => $valueMode,
                'scheme' => $scheme,
                'penalty_base' => $penaltyBase,
                'base_amount' => $baseAmount,
            ];
        }

        if ($valueMode === 'percentage' && $baseAmount <= 0) {
            return [
                'penalty_amount' => 0.0,
                'late_days' => max($lateDays, 0),
                'rate_or_amount' => $rateOrAmount,
                'value_mode' => $valueMode,
                'scheme' => $scheme,
                'penalty_base' => $penaltyBase,
                'base_amount' => $baseAmount,
            ];
        }

        // Shared formula (same as the mortgage Payment History).
        $penaltyAmount = $scheme === 'one_time'
            ? PenaltyFormula::oneTime($valueMode, $rateOrAmount, $baseAmount)
            : PenaltyFormula::forLateDays($scheme, $valueMode, $rateOrAmount, $baseAmount, $lateDays);

        return [
            'penalty_amount' => round(max($penaltyAmount, 0), 2),
            'late_days' => $lateDays,
            'rate_or_amount' => $rateOrAmount,
            'value_mode' => $valueMode,
            'scheme' => $scheme,
            'penalty_base' => $penaltyBase,
            'base_amount' => $baseAmount,
        ];
    }

    private function cacheScopeKey(Request $request, bool $includeDeleted, bool $compact, int $limit, int $loanRequestId, string $dateFrom, string $dateTo, bool $todayOnly, bool $selfOnly): string
    {
        $user = $request->user();
        $requestedBranchId = $this->scopedBranchId($request);
        $requestedBranchScope = $requestedBranchId !== null ? (string) $requestedBranchId : 'all';
        $scope = $this->isAdminUser($user)
            ? ('admin_' . $requestedBranchScope)
            : ('branch_' . ((int) ($user?->branch_id ?? 0)));

        return implode(':', [
            'mf_collections',
            'index',
            $scope,
            'deleted_' . ($includeDeleted ? '1' : '0'),
            'compact_' . ($compact ? '1' : '0'),
            'loan_' . ($loanRequestId > 0 ? $loanRequestId : 'all'),
            'date_from_' . ($dateFrom !== '' ? $dateFrom : 'all'),
            'date_to_' . ($dateTo !== '' ? $dateTo : 'all'),
            'today_' . ($todayOnly ? '1' : '0'),
            'self_' . ($selfOnly ? '1' : '0'),
            'limit_' . ($limit > 0 ? $limit : 'all'),
            'page_' . max((int) $request->get('page', 1), 1),
            'per_page_' . max((int) $request->get('per_page', 0), 0),
        ]);
    }

    private function trackIndexCacheKey(string $cacheKey): void
    {
        $registry = Cache::get(self::INDEX_CACHE_REGISTRY_KEY, []);
        if (!is_array($registry)) {
            $registry = [];
        }

        $registry[$cacheKey] = now()->getTimestamp();

        if (count($registry) > self::INDEX_CACHE_MAX_KEYS) {
            asort($registry);
            $keysToDrop = array_slice(array_keys($registry), 0, count($registry) - self::INDEX_CACHE_MAX_KEYS);

            foreach ($keysToDrop as $keyToDrop) {
                Cache::forget((string) $keyToDrop);
                unset($registry[$keyToDrop]);
            }
        }

        Cache::forever(self::INDEX_CACHE_REGISTRY_KEY, $registry);
    }

    private function invalidateIndexCache(): void
    {
        $registry = Cache::get(self::INDEX_CACHE_REGISTRY_KEY, []);
        if (!is_array($registry) || empty($registry)) {
            return;
        }

        foreach (array_keys($registry) as $cacheKey) {
            Cache::forget((string) $cacheKey);
        }

        Cache::forget(self::INDEX_CACHE_REGISTRY_KEY);
    }

    private function buildBaseWalletNo(int $employeeId): string
    {
        return 'EW' . str_pad((string) $employeeId, 6, '0', STR_PAD_LEFT);
    }

    private function generateUniqueWalletNo(int $employeeId): string
    {
        $baseWalletNo = $this->buildBaseWalletNo($employeeId);
        $walletNo = $baseWalletNo;
        $suffix = 1;

        while (EmployeeWallet::query()->where('wallet_no', $walletNo)->exists()) {
            $walletNo = $baseWalletNo . '-' . $suffix;
            $suffix++;
        }

        return $walletNo;
    }

    private function ensureCollectorWallet(
        MicrofinanceLoanRequest $loanRequest,
        User $collectorUser,
        int $employeeId
    ): ?EmployeeWallet {
        $existing = EmployeeWallet::query()
            ->where('employee_id', $employeeId)
            ->lockForUpdate()
            ->first();

        if ($existing) {
            return $existing;
        }

        $employee = $collectorUser->employee;
        if (!$employee || (int) $employee->id !== $employeeId) {
            return null;
        }

        try {
            return EmployeeWallet::create([
                'tenant_id' => (int) ($employee->tenant_id ?? $loanRequest->tenant_id ?? $loanRequest->branch_id ?? 1),
                'branch_id' => (int) ($employee->branch_id ?? $loanRequest->branch_id ?? 1),
                'employee_id' => $employeeId,
                'wallet_no' => $this->generateUniqueWalletNo($employeeId),
                'opening_balance' => 0,
                'current_balance' => 0,
                'status' => 'active',
            ]);
        } catch (UniqueConstraintViolationException) {
            // Another payment created this collector's wallet at the same moment; use that one.
            return EmployeeWallet::query()->where('employee_id', $employeeId)->lockForUpdate()->first();
        }
    }

    private function adjustCollectorWalletBalance(MicrofinanceLoanRequest $loanRequest, ?int $createdByUserId, float $amountDelta): void
    {
        if ($amountDelta == 0.0 || !$createdByUserId) {
            return;
        }

        $collectorUser = User::query()->with('employee')->find((int) $createdByUserId);
        if (!$collectorUser) {
            return;
        }

        $employeeId = (int) ($collectorUser->employee_id ?? 0);
        if ($employeeId <= 0) {
            return;
        }

        $wallet = $this->ensureCollectorWallet($loanRequest, $collectorUser, $employeeId);
        if (!$wallet) {
            return;
        }

        $newBalance = round((float) ($wallet->current_balance ?? 0) + $amountDelta, 2);
        $wallet->setAttribute('current_balance', $newBalance);
        $wallet->save();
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

    private function scopedBranchId(Request $request): ?int
    {
        $requestedBranch = strtolower(trim((string) $request->get('branch_id', '')));
        $requestedBranchId = (int) $requestedBranch;

        if ($this->isAdminUser($request->user())) {
            if ($requestedBranch === '' || $requestedBranch === 'all') {
                return null;
            }

            return $requestedBranchId > 0 ? $requestedBranchId : null;
        }

        $branchId = (int) ($request->user()?->branch_id ?? 0);
        return $branchId > 0 ? $branchId : null;
    }

    private function isManagerUser(?object $user): bool
    {
        if (!$user) {
            return false;
        }

        $designationName = strtolower(trim((string) optional($user->designation)->name));
        if ($designationName !== '' && str_contains($designationName, 'manager')) {
            return true;
        }

        if (!method_exists($user, 'roles')) {
            return false;
        }

        foreach ($user->roles()->pluck('name') as $roleName) {
            $normalized = strtolower(trim((string) $roleName));
            if ($normalized !== '' && str_contains($normalized, 'manager')) {
                return true;
            }
        }

        return false;
    }

    private function isFieldOfficerUser(?object $user): bool
    {
        if (!$user) {
            return false;
        }

        $designationName = strtolower(trim((string) optional($user->designation)->name));
        if ($designationName !== '' && str_contains($designationName, 'field officer')) {
            return true;
        }

        if (!method_exists($user, 'roles')) {
            return false;
        }

        foreach ($user->roles()->pluck('name') as $roleName) {
            $normalized = strtolower(trim((string) $roleName));
            if ($normalized !== '' && str_contains($normalized, 'field officer')) {
                return true;
            }
        }

        return false;
    }

    private function isTopManagementUser(?object $user): bool
    {
        if ($this->isAdminUser($user)) {
            return true;
        }

        if (!$user) {
            return false;
        }

        $keywords = ['owner', 'ceo', 'managing director', 'regional manager', 'business owner', 'director', 'senior management'];

        $matches = static function (string $value) use ($keywords): bool {
            $normalized = strtolower(trim($value));
            if ($normalized === '') {
                return false;
            }

            foreach ($keywords as $keyword) {
                if (str_contains($normalized, $keyword)) {
                    return true;
                }
            }

            return false;
        };

        if ($matches((string) optional($user->designation)->name)) {
            return true;
        }

        if (!method_exists($user, 'roles')) {
            return false;
        }

        foreach ($user->roles()->pluck('name') as $roleName) {
            if ($matches((string) $roleName)) {
                return true;
            }
        }

        return false;
    }

    /** Today's date in the business time zone (Sri Lanka), e.g. for "no future payment dates". */
    private function businessToday(): string
    {
        return Carbon::now((string) config('app.business_timezone', 'Asia/Colombo'))->toDateString();
    }

    // Schedule date helpers delegate to the shared calendar so payment posting and the
    // nightly arrears job always produce identical due dates.
    private function scheduleCalendar(): LoanScheduleCalendar
    {
        return $this->scheduleCalendar ??= app(LoanScheduleCalendar::class);
    }

    private function alignDateToMeetingDay(\DateTimeImmutable $date, ?string $meetingDay): \DateTimeImmutable
    {
        return $this->scheduleCalendar()->alignToMeetingDay($date, $meetingDay);
    }

    private function shiftDateByRefundOption(
        \DateTimeImmutable $date,
        string $refundOption,
        int $steps = 1,
        ?string $meetingDay = null
    ): \DateTimeImmutable
    {
        return $this->scheduleCalendar()->shift($date, $refundOption, $steps, $meetingDay);
    }

    private function adjustDateForHoliday(\DateTimeImmutable $date): \DateTimeImmutable
    {
        return $this->scheduleCalendar()->skipHolidays($date);
    }

    private function dispatchCollectionSmsAlert(MicrofinanceLoanRequest $loanRequest, float $amount, string $collectionDate): void
    {
        $phone = $this->resolveCollectionRecipientPhone($loanRequest);
        if ($phone === '') {
            Log::info('Microfinance collection SMS skipped: no recipient phone resolved', [
                'loan_request_id' => (int) $loanRequest->id,
                'customer_no' => (string) ($loanRequest->customer_no ?? ''),
                'nic' => (string) ($loanRequest->nic ?? ''),
            ]);
            return;
        }

        try {
            /** @var SmsGatewayService $smsService */
            $smsService = app(SmsGatewayService::class);
            $messageContext = [
                'customer_name' => (string) ($loanRequest->customer_name ?? 'Customer'),
                'amount' => number_format($amount, 2, '.', ''),
                'date' => $collectionDate,
                'reference' => (string) ($loanRequest->loan_code ?: ('MF-' . $loanRequest->id)),
                'module' => 'Microfinance',
            ];

            $smsMessage = $smsService->buildCollectionMessage($messageContext);
            $smsResult = $smsService->send($phone, $smsMessage, [
                'module' => 'Microfinance Collection',
                'reference' => (string) ($loanRequest->loan_code ?: ('MF-' . $loanRequest->id)),
                'customer_name' => (string) ($loanRequest->customer_name ?? 'Customer'),
                'branch_id' => (int) ($loanRequest->branch_id ?? 0),
                'user_id' => (int) ($loanRequest->updated_by ?? $loanRequest->created_by ?? 0),
            ]);
            if (!($smsResult['ok'] ?? false)) {
                Log::warning('Microfinance collection SMS failed', [
                    'loan_request_id' => (int) $loanRequest->id,
                    'phone' => $phone,
                    'result' => $smsResult,
                ]);
            }
        } catch (\Throwable $exception) {
            Log::warning('Microfinance collection SMS dispatch exception', [
                'loan_request_id' => (int) $loanRequest->id,
                'error' => $exception->getMessage(),
            ]);
        }
    }

    private function resolveCollectionRecipientPhone(MicrofinanceLoanRequest $loanRequest): string
    {
        $customerNo = strtoupper(trim((string) ($loanRequest->customer_no ?? '')));
        $loanNic = strtoupper(trim((string) ($loanRequest->nic ?? '')));

        $nicCandidates = [];
        if ($loanNic !== '') {
            $nicCandidates[] = $loanNic;

            // For 12-digit NIC, also attempt legacy matches: 9-digit core + V/X.
            if (preg_match('/^\d{12}$/', $loanNic) === 1) {
                $legacyCore = substr($loanNic, 2, 9);
                $nicCandidates[] = $legacyCore;
                $nicCandidates[] = $legacyCore . 'V';
                $nicCandidates[] = $legacyCore . 'X';
            }
        }
        $nicCandidates = array_values(array_unique(array_filter($nicCandidates, static fn ($v) => trim((string) $v) !== '')));

        $customer = null;
        if ($customerNo !== '' || !empty($nicCandidates)) {
            $customer = Customer::query()
                ->where(function ($query) use ($customerNo, $nicCandidates) {
                    $hasAny = false;

                    if ($customerNo !== '') {
                        $hasAny = true;
                        $query->whereRaw('REPLACE(UPPER(customer_code), " ", "") = ?', [str_replace(' ', '', $customerNo)]);
                    }

                    if (!empty($nicCandidates)) {
                        $placeholders = implode(',', array_fill(0, count($nicCandidates), '?'));
                        if ($hasAny) {
                            $query->orWhereRaw("UPPER(nic_passport) IN ($placeholders)", $nicCandidates)
                                ->orWhereRaw("UPPER(old_nic) IN ($placeholders)", $nicCandidates);
                        } else {
                            $query->whereRaw("UPPER(nic_passport) IN ($placeholders)", $nicCandidates)
                                ->orWhereRaw("UPPER(old_nic) IN ($placeholders)", $nicCandidates);
                        }
                    }
                })
                ->orderByDesc('id')
                ->first();
        }

        if (!$customer) {
            $loanCustomerName = trim((string) ($loanRequest->customer_name ?? ''));
            $loanBranchId = (int) ($loanRequest->branch_id ?? 0);

            if ($loanCustomerName !== '') {
                $customer = Customer::query()
                    ->when($loanBranchId > 0, function ($query) use ($loanBranchId) {
                        $query->where('branch_id', $loanBranchId);
                    })
                    ->whereRaw("TRIM(CONCAT(COALESCE(first_name, ''), ' ', COALESCE(last_name, ''))) = ?", [$loanCustomerName])
                    ->orderByDesc('id')
                    ->first();
            }
        }

        $customerPhone = trim((string) ($customer?->phone ?? ''));
        if ($customerPhone !== '') {
            return $customerPhone;
        }

        // Fallback to the loan request contact only when customer profile has no phone.
        return trim((string) ($loanRequest->contact_no ?? ''));
    }

    /**
     * Portfolio at Risk report (active loans only, days late from the oldest unpaid installment).
     * Paid amounts are worked out here from all payments, so every user sees the same numbers.
     */
    public function parReport(Request $request, ParReport $report)
    {
        $asOf = Carbon::parse(Carbon::now((string) config('app.business_timezone', 'Asia/Colombo'))->toDateString());

        return response()->json($report->build($asOf, $this->scopedBranchId($request)));
    }

    public function index(Request $request)
    {
        $user = $request->user();
        $includeDeletedRequested = filter_var($request->get('include_deleted', false), FILTER_VALIDATE_BOOLEAN);
        $canViewDeleted = $this->isAdminUser($user) || $this->isManagerUser($user);
        $includeDeleted = $includeDeletedRequested && $canViewDeleted;
        $compact = filter_var($request->get('compact', false), FILTER_VALIDATE_BOOLEAN);
        $loanRequestId = (int) $request->get('loan_request_id', 0);
        $limit = (int) $request->get('limit', 0);
        if ($limit < 0) {
            $limit = 0;
        }
        if ($limit > 2000) {
            $limit = 2000;
        }
        $page = max((int) $request->get('page', 1), 1);
        $perPage = max((int) $request->get('per_page', 0), 0);
        if ($perPage > 500) {
            $perPage = 500;
        }
        $usePagination = $perPage > 0;
        $todayOnly = filter_var($request->get('today_only', false), FILTER_VALIDATE_BOOLEAN);
        $selfOnlyRequested = filter_var($request->get('self_only', false), FILTER_VALIDATE_BOOLEAN);
        // Field officers see only the payments they entered, except in one loan's payment history:
        // there every payment of the loan is needed, or the history (and its balance) is incomplete.
        $selfOnly = $selfOnlyRequested || ($this->isFieldOfficerUser($user) && $loanRequestId <= 0);

        $datePattern = '/^\d{4}-\d{2}-\d{2}$/';
        $dateFrom = trim((string) $request->get('date_from', ''));
        $dateTo = trim((string) $request->get('date_to', ''));

        if (!preg_match($datePattern, $dateFrom)) {
            $dateFrom = '';
        }
        if (!preg_match($datePattern, $dateTo)) {
            $dateTo = '';
        }

        if ($todayOnly) {
            // Business date (Sri Lanka): the server runs in UTC, which is still "yesterday" until 05:30.
            $today = Carbon::now((string) config('app.business_timezone', 'Asia/Colombo'))->toDateString();
            $dateFrom = $today;
            $dateTo = $today;
        }

        $cacheKey = $this->cacheScopeKey($request, $includeDeleted, $compact, $limit, $loanRequestId, $dateFrom, $dateTo, $todayOnly, $selfOnly);

        $buildPayload = function () use ($request, $includeDeleted, $compact, $limit, $loanRequestId, $usePagination, $perPage, $page, $dateFrom, $dateTo, $selfOnly, $user) {
            $query = MicrofinanceLoanCollection::query()
                ->orderByDesc('id');

            if ($compact) {
                $query->select(['id', 'mf_loan_request_id', 'collected_amount', 'collection_date']);
            } else {
                $query->with([
                    'loanRequest:id,branch_id,customer_no,customer_name,nic,field_officer,loan_code,mf_route_id,mf_center_id,mf_group_id,loan_scope,refund_option,status,loan_amount,net_disbursed_amount,loan_request_date,created_at,installment_amount,terms_count,refundable_amount',
                    'loanRequest.route:id,name,code',
                    'loanRequest.center:id,name,code,meeting_day,mf_route_id',
                    'loanRequest.group:id,name,code,mf_center_id,mf_route_id',
                    'deletedByUser:id,name,email',
                ]);
            }

            if ($includeDeleted) {
                $query->withTrashed();
            }

            if ($loanRequestId > 0) {
                $query->where('mf_loan_request_id', $loanRequestId);
            }

            if ($dateFrom !== '') {
                $query->whereDate('collection_date', '>=', $dateFrom);
            }

            if ($dateTo !== '') {
                $query->whereDate('collection_date', '<=', $dateTo);
            }

            if ($selfOnly) {
                $authUserId = (int) ($user?->id ?? 0);
                if ($authUserId > 0) {
                    $query->where('created_by', $authUserId);
                }
            }

            $branchId = $this->scopedBranchId($request);
            if ($branchId !== null) {
                $query->whereHas('loanRequest', function ($loanQuery) use ($branchId) {
                    $loanQuery->where('branch_id', $branchId);
                });
            }

            if ($limit > 0) {
                $query->limit($limit);
            }

            if ($usePagination) {
                $total = (clone $query)->count();
                $query->forPage($page, $perPage);

                if ($compact) {
                    $rows = $query->get()->map(function (MicrofinanceLoanCollection $collection) {
                        $collectionDate = $collection->collection_date;
                        if ($collectionDate instanceof \DateTimeInterface) {
                            $collectionDate = $collectionDate->format('Y-m-d');
                        }

                        return [
                            'id' => (int) $collection->id,
                            'mf_loan_request_id' => (int) $collection->mf_loan_request_id,
                            'collected_amount' => (float) ($collection->collected_amount ?? 0),
                            'collection_date' => $collectionDate ? (string) $collectionDate : null,
                        ];
                    })->values()->all();
                } else {
                    $rows = $query->get()->map(function (MicrofinanceLoanCollection $collection) {
                        $payload = $collection->toArray();
                        $collectionDate = $collection->collection_date;
                        if ($collectionDate instanceof \DateTimeInterface) {
                            $payload['collection_date'] = $collectionDate->format('Y-m-d');
                        } else {
                            $payload['collection_date'] = $collectionDate ? (string) $collectionDate : null;
                        }
                        $interestAmount = (float) ($collection->interest_amount ?? 0);
                        $penaltyAmount = (float) ($collection->penalty_amount ?? 0);
                        $payload['profit_amount'] = round($interestAmount + $penaltyAmount, 2);
                        $payload['is_deleted'] = $collection->trashed();
                        $payload['deleted_by_name'] = $collection->deletedByUser?->name;
                        $payload['deleted_by_email'] = $collection->deletedByUser?->email;

                        return $payload;
                    })->values()->all();
                }

                return [
                    'data' => $rows,
                    'meta' => [
                        'total' => (int) $total,
                        'page' => (int) $page,
                        'per_page' => (int) $perPage,
                        'last_page' => (int) max((int) ceil($total / max($perPage, 1)), 1),
                    ],
                ];
            }

            if ($compact) {
                return $query->get()->map(function (MicrofinanceLoanCollection $collection) {
                    $collectionDate = $collection->collection_date;
                    if ($collectionDate instanceof \DateTimeInterface) {
                        $collectionDate = $collectionDate->format('Y-m-d');
                    }

                    return [
                        'id' => (int) $collection->id,
                        'mf_loan_request_id' => (int) $collection->mf_loan_request_id,
                        'collected_amount' => (float) ($collection->collected_amount ?? 0),
                        'collection_date' => $collectionDate ? (string) $collectionDate : null,
                    ];
                })->values()->all();
            }

            return $query->get()->map(function (MicrofinanceLoanCollection $collection) {
                $payload = $collection->toArray();
                $collectionDate = $collection->collection_date;
                if ($collectionDate instanceof \DateTimeInterface) {
                    $payload['collection_date'] = $collectionDate->format('Y-m-d');
                } else {
                    $payload['collection_date'] = $collectionDate ? (string) $collectionDate : null;
                }
                $interestAmount = (float) ($collection->interest_amount ?? 0);
                $penaltyAmount = (float) ($collection->penalty_amount ?? 0);
                $payload['profit_amount'] = round($interestAmount + $penaltyAmount, 2);
                $payload['is_deleted'] = $collection->trashed();
                $payload['deleted_by_name'] = $collection->deletedByUser?->name;
                $payload['deleted_by_email'] = $collection->deletedByUser?->email;

                return $payload;
            })->values()->all();
        };

        // Keep cache only for small compact payloads; avoid caching heavy full responses.
        $shouldCache = $compact && !$usePagination && $limit > 0 && $limit <= self::INDEX_CACHE_MAX_LIMIT;
        if (!$shouldCache) {
            return response()->json($buildPayload());
        }

        $payload = Cache::remember($cacheKey, now()->addSeconds(self::INDEX_CACHE_TTL_SECONDS), $buildPayload);
        $this->trackIndexCacheKey($cacheKey);

        return response()->json($payload);
    }

    public function store(Request $request)
    {
        $validated = $request->validate([
            'loan_request_id' => 'required|exists:mf_loan_requests,id',
            'collection_date' => 'required|date|before_or_equal:' . $this->businessToday(),
            'collected_amount' => 'required|numeric|min:0.01',
            'payment_type' => 'required|in:cash,check,bank_transfer',
            'payment_reference' => 'nullable|string|max:255|required_unless:payment_type,cash',
            'note' => 'nullable|string|max:1000',
            'client_reference' => 'nullable|string|max:64',
        ]);

        if (!empty($validated['client_reference'])) {
            $existing = MicrofinanceLoanCollection::query()
                ->where('client_reference', $validated['client_reference'])
                ->first();

            if ($existing) {
                $loanRequest = MicrofinanceLoanRequest::find($existing->mf_loan_request_id);
                $breakdown = [
                    'arrears_outstanding_before' => null,
                    'arrears_deducted' => null,
                    'arrears_outstanding_after' => round((float) ($loanRequest?->arrears_balance ?? 0), 2),
                    'extra_payment_after' => null,
                    'capital_amount' => round((float) ($existing->capital_amount ?? 0), 2),
                    'interest_amount' => round((float) ($existing->interest_amount ?? 0), 2),
                    'penalty_amount' => round((float) ($existing->penalty_amount ?? 0), 2),
                    'outstanding_principal_after' => null,
                ];

                return response()->json([
                    'message' => 'Collection already synced.',
                    'data' => $existing,
                    'loan_dates' => [
                        'next_payment_date' => $loanRequest?->next_payment_date,
                        'due_date' => $loanRequest?->due_date,
                    ],
                    'breakdown' => $breakdown,
                    'receipt' => $loanRequest
                        ? $this->buildReceipt(
                            $loanRequest,
                            $existing,
                            $breakdown,
                            (string) ($loanRequest->due_date ?? ''),
                            (string) ($existing->payment_type ?? 'cash'),
                            $existing->payment_reference,
                            $existing->note
                        )
                        : null,
                    'synced_from_offline' => true,
                ], 200);
            }
        }

        $loanRequest = MicrofinanceLoanRequest::with('center:id,meeting_day')->findOrFail((int)$validated['loan_request_id']);
        $meetingDay = (string) optional($loanRequest->center)->meeting_day;

        $branchId = $this->scopedBranchId($request);
        if ($branchId !== null && (int) ($loanRequest->branch_id ?? 0) !== $branchId) {
            return response()->json([
                'message' => 'You can collect payments only for loans in your branch.'
            ], 403);
        }

        if (!in_array($loanRequest->status, ['approved', 'released'], true)) {
            return response()->json([
                'message' => 'Collections can be added only for approved or released loans.'
            ], 422);
        }

        $loanAmount = (float)$loanRequest->loan_amount;
        $termCount = max((int)$loanRequest->terms_count, 1);
        $installmentAmount = (float)$loanRequest->installment_amount;

        $principalPerInstallment = $loanAmount / $termCount;
        $interestPerInstallment = max($installmentAmount - $principalPerInstallment, 0);

        $collectedAmount = (float)$validated['collected_amount'];
        $totalCollectedAmount = (float) MicrofinanceLoanCollection::query()
            ->where('mf_loan_request_id', $loanRequest->id)
            ->sum('collected_amount');
        $outstandingAmount = max((float) $loanRequest->refundable_amount - $totalCollectedAmount, 0);

        if ($collectedAmount - $outstandingAmount > 0.0001) {
            return response()->json([
                'message' => 'Collected amount cannot be greater than outstanding amount.',
                'outstanding_amount' => round($outstandingAmount, 2),
            ], 422);
        }

        $collectionDate = new \DateTimeImmutable((string)$validated['collection_date']);
        $refundOption = (string)($loanRequest->refund_option ?: 'month');
        $dueCursor = !empty($loanRequest->due_date)
            ? new \DateTimeImmutable((string)$loanRequest->due_date)
            : $collectionDate;
        if ($refundOption !== 'day') {
            $dueCursor = $this->alignDateToMeetingDay($dueCursor, $meetingDay);
        }
        $dueCursor = $this->adjustDateForHoliday($dueCursor);

        $accrualCapDate = $collectionDate;
        if (!empty($loanRequest->loan_end_date)) {
            try {
                $loanEndDate = new \DateTimeImmutable((string) $loanRequest->loan_end_date);
                if ($loanEndDate < $accrualCapDate) {
                    $accrualCapDate = $loanEndDate;
                }
            } catch (\Throwable) {
                // Ignore invalid loan_end_date
            }
        }

        $arrearsBalanceBefore = (float)($loanRequest->arrears_balance ?? 0);
        $accruedInstallmentCount = 0;

        // Accrue expected installments for all due cycles reached by collection date.
        while ($dueCursor <= $accrualCapDate) {
            $arrearsBalanceBefore += $installmentAmount;
            $dueCursor = $this->shiftDateByRefundOption($dueCursor, $refundOption, 1, $meetingDay);
            $accruedInstallmentCount++;
        }

        $arrearsOutstandingBefore = max($arrearsBalanceBefore, 0);
        $arrearsDeducted = min($collectedAmount, $arrearsOutstandingBefore);
        $arrearsBalanceAfterPayment = $arrearsBalanceBefore - $collectedAmount;
        $arrearsOutstandingAfter = max($arrearsBalanceAfterPayment, 0);
        $extraPaymentAfter = max(-$arrearsBalanceAfterPayment, 0);

        $penaltyRate = (float)($loanRequest->penalty_rate ?? 0);
        $graceDays = max((int)($loanRequest->penalty_grace_days ?? 2), 0);
        $penaltyBreakdown = $this->calculatePenaltyByScheme(
            !empty($loanRequest->due_date) ? (string) $loanRequest->due_date : null,
            (string) $validated['collection_date'],
            $graceDays,
            $installmentAmount,
            $arrearsOutstandingBefore,
            $loanAmount,
            (string) ($loanRequest->penalty_scheme ?? 'daily_percentage')
        );
        $lateDays = (int) ($penaltyBreakdown['late_days'] ?? 0);
        // A payment can never contain more penalty than the money actually received.
        $penaltyAmount = round(min(max((float) ($penaltyBreakdown['penalty_amount'] ?? 0), 0), $collectedAmount), 2);
        $penaltyRate = (float) ($penaltyBreakdown['rate_or_amount'] ?? $penaltyRate);

        $totalCapitalCollected = (float)MicrofinanceLoanCollection::query()
            ->where('mf_loan_request_id', $loanRequest->id)
            ->sum('capital_amount');

        $outstandingPrincipal = max($loanAmount - $totalCapitalCollected, 0);

        // For accounting split, allocate from collected amount after penalty.
        // Arrears remains a schedule-tracking figure and should not zero-out principal/interest split.
        $remainingAfterPenalty = max($collectedAmount - $penaltyAmount, 0);
        $interestAmount = min($remainingAfterPenalty, $interestPerInstallment);
        $capitalAmount = max($remainingAfterPenalty - $interestAmount, 0);

        if ($capitalAmount > $outstandingPrincipal) {
            $overflow = $capitalAmount - $outstandingPrincipal;
            $capitalAmount = $outstandingPrincipal;
            $interestAmount += $overflow;
        }

        $collection = null;

        // The customer owes refundable minus everything paid (penalties included), so the loan
        // is finished once the full contract amount has been received.
        $paidInFullAfterPayment = ($totalCollectedAmount + $collectedAmount) >= ((float) $loanRequest->refundable_amount - 0.01);

        $nextPaymentBaseDate = !empty($loanRequest->next_payment_date)
            ? new \DateTimeImmutable((string)$loanRequest->next_payment_date)
            : $collectionDate;
        if ($refundOption !== 'day') {
            $nextPaymentBaseDate = $this->alignDateToMeetingDay($nextPaymentBaseDate, $meetingDay);
        }
        $nextPaymentBaseDate = $this->adjustDateForHoliday($nextPaymentBaseDate);

        if ($collectionDate > $nextPaymentBaseDate) {
            $nextPaymentBaseDate = $collectionDate;
        }

        $dueBaseDate = !empty($loanRequest->due_date)
            ? new \DateTimeImmutable((string)$loanRequest->due_date)
            : $collectionDate;
        if ($refundOption !== 'day') {
            $dueBaseDate = $this->alignDateToMeetingDay($dueBaseDate, $meetingDay);
        }
        $dueBaseDate = $this->adjustDateForHoliday($dueBaseDate);

        if ($collectionDate > $dueBaseDate) {
            $dueBaseDate = $collectionDate;
        }

        DB::transaction(function () use (
            $request,
            $validated,
            $loanRequest,
            $collectedAmount,
            $capitalAmount,
            $interestAmount,
            $penaltyAmount,
            $nextPaymentBaseDate,
            $meetingDay,
            $dueCursor,
            $arrearsBalanceAfterPayment,
            $outstandingPrincipal,
            $paidInFullAfterPayment,
            &$collection
        ): void {
            $collection = MicrofinanceLoanCollection::create([
                'mf_loan_request_id' => $loanRequest->id,
                'collection_date' => $validated['collection_date'],
                'collected_amount' => $collectedAmount,
                'capital_amount' => $capitalAmount,
                'interest_amount' => $interestAmount,
                'penalty_amount' => $penaltyAmount,
                'payment_type' => $validated['payment_type'],
                'payment_reference' => $validated['payment_reference'] ?? null,
                'note' => $validated['note'] ?? null,
                'client_reference' => $validated['client_reference'] ?? null,
                'created_by' => optional($request->user())->id,
            ]);

            $loanRequest->next_payment_date = $this->shiftDateByRefundOption(
                $nextPaymentBaseDate,
                (string) $loanRequest->refund_option,
                1,
                $meetingDay
            )->format('Y-m-d');

            // Due date must represent the next unpaid schedule point after accrual.
            $loanRequest->due_date = $dueCursor->format('Y-m-d');
            $loanRequest->arrears_balance = round($arrearsBalanceAfterPayment, 2);

            // Keep the outstanding principal in sync on every payment (reports read loan_balance).
            // Reduce the stored balance (it may include extra charges applied to the loan balance).
            $principalAfterPayment = round(max($outstandingPrincipal - $capitalAmount, 0), 2);
            $balanceBefore = $loanRequest->loan_balance !== null
                ? (float) $loanRequest->loan_balance
                : $outstandingPrincipal;
            $loanRequest->setAttribute('loan_balance', number_format(round(max($balanceBefore - $capitalAmount, 0), 2), 2, '.', ''));

            if ($principalAfterPayment <= 0.01 || $paidInFullAfterPayment) {
                // Paid off: nothing further is owed, so clear balance and arrears.
                $loanRequest->status = 'released';
                $loanRequest->setAttribute('loan_balance', 0);
                $loanRequest->arrears_balance = 0;
            }

            $loanRequest->save();

            // Credit collector wallet with received payment amount.
            $this->adjustCollectorWalletBalance($loanRequest, (int) ($collection?->created_by ?? 0), (float) $collectedAmount);
        });

        if (!$collection instanceof MicrofinanceLoanCollection) {
            return response()->json([
                'message' => 'Failed to save collection record.'
            ], 500);
        }

        $this->invalidateIndexCache();

        $this->dispatchCollectionSmsAlert(
            $loanRequest,
            (float) $collectedAmount,
            (string) $validated['collection_date']
        );

        $breakdown = [
            'arrears_outstanding_before' => round($arrearsOutstandingBefore, 2),
            'arrears_deducted' => round($arrearsDeducted, 2),
            'arrears_outstanding_after' => round($arrearsOutstandingAfter, 2),
            'extra_payment_after' => round($extraPaymentAfter, 2),
            'accrued_installment_count' => $accruedInstallmentCount,
            'capital_amount' => round($capitalAmount, 2),
            'interest_amount' => round($interestAmount, 2),
            'penalty_amount' => round($penaltyAmount, 2),
            'penalty_rate' => round($penaltyRate, 4),
            'penalty_scheme' => (string) ($penaltyBreakdown['scheme'] ?? ($loanRequest->penalty_scheme ?? 'daily_percentage')),
            'penalty_value_mode' => (string) ($penaltyBreakdown['value_mode'] ?? 'amount'),
            'grace_days' => $graceDays,
            'late_days' => $lateDays,
            'profit_amount' => round($interestAmount + $penaltyAmount, 2),
            'business_fund_amount' => round($capitalAmount, 2),
            'outstanding_principal_after' => round(max($outstandingPrincipal - $capitalAmount, 0), 2),
        ];

        return response()->json([
            'message' => 'Collection saved successfully.',
            'data' => $collection,
            'loan_dates' => [
                'next_payment_date' => $loanRequest->next_payment_date,
                'due_date' => $loanRequest->due_date,
            ],
            'breakdown' => $breakdown,
            'receipt' => $this->buildReceipt(
                $loanRequest,
                $collection,
                $breakdown,
                (string) $loanRequest->due_date,
                (string) $validated['payment_type'],
                $validated['payment_reference'] ?? null,
                $validated['note'] ?? null
            ),
        ], 201);
    }

    /**
     * Copy of the bill for a saved payment (re-print).
     * Amounts come from the saved payment. "Total paid to date" and "Outstanding" are worked out
     * as they were right after this payment (earlier payments + this one, deleted ones left out).
     * Arrears and next due date at that time are not saved anywhere, so the copy leaves them out
     * instead of printing today's values. Every re-print goes to the activity log.
     */
    public function receiptCopy(Request $request, MicrofinanceLoanCollection $collection)
    {
        $loanRequest = MicrofinanceLoanRequest::find($collection->mf_loan_request_id);
        if (!$loanRequest) {
            return response()->json(['message' => 'Loan not found for this payment.'], 404);
        }

        $branchId = $this->scopedBranchId($request);
        if ($branchId !== null && (int) ($loanRequest->branch_id ?? 0) !== $branchId) {
            return response()->json(['message' => 'You can print bills only for loans in your branch.'], 403);
        }

        $paymentDate = Carbon::parse($collection->collection_date)->toDateString();
        $paidToDate = (float) MicrofinanceLoanCollection::query()
            ->where('mf_loan_request_id', $loanRequest->id)
            ->where(function ($query) use ($paymentDate, $collection) {
                $query->whereDate('collection_date', '<', $paymentDate)
                    ->orWhere(function ($sameDay) use ($paymentDate, $collection) {
                        $sameDay->whereDate('collection_date', '=', $paymentDate)
                            ->where('id', '<=', $collection->id);
                    });
            })
            ->sum('collected_amount');
        $refundable = (float) ($loanRequest->refundable_amount ?? 0);
        $reference = trim((string) ($collection->payment_reference ?? ''));
        $note = trim((string) ($collection->note ?? ''));

        $receipt = [
            'bill_no' => sprintf('BILL-MIC-%d-%d', $loanRequest->id, $collection->id),
            'product_type' => 'microfinance',
            'product_label' => 'Micro Credit',
            'reference' => (string) ($loanRequest->loan_code ?: ('MF-' . $loanRequest->id)),
            'source_id' => (int) $loanRequest->id,
            'customer_name' => (string) ($loanRequest->customer_name ?: ''),
            'customer_no' => $loanRequest->customer_no,
            'loan_product' => 'Micro Loan',
            'payment_date' => $paymentDate,
            'payment_type' => (string) ($collection->payment_type ?: 'cash'),
            'payment_reference' => $reference !== '' ? $reference : null,
            'paid_amount' => round((float) $collection->collected_amount, 2),
            'principal_paid' => round((float) ($collection->capital_amount ?? 0), 2),
            'interest_paid' => round((float) ($collection->interest_amount ?? 0), 2),
            'penalty_paid' => round((float) ($collection->penalty_amount ?? 0), 2),
            'arrears_before' => null,
            'arrears_after' => null,
            'outstanding' => round(max($refundable - $paidToDate, 0), 2),
            'total_paid_cumulative' => round($paidToDate, 2),
            'installment_amount' => round((float) ($loanRequest->installment_amount ?? 0), 2),
            'next_due_date' => null,
            'note' => $note !== '' ? $note : null,
            'collection_id' => (int) $collection->id,
            'is_copy' => true,
            'printed_at' => now()->toIso8601String(),
        ];

        ActivityLogger::record([
            'module' => 'microfinance',
            'action' => 'receipt_reprinted',
            'category' => 'view',
            'severity' => 'info',
            'subject_type' => MicrofinanceLoanCollection::class,
            'subject_id' => (int) $collection->id,
            'subject_label' => $receipt['bill_no'],
            'branch_id' => (int) ($loanRequest->branch_id ?? 0),
            'description' => sprintf('Bill copy %s opened for %s (%s, LKR %s).', $receipt['bill_no'], $receipt['reference'], $paymentDate, number_format($receipt['paid_amount'], 2)),
        ]);

        return response()->json(['receipt' => $receipt]);
    }

    public function destroy(Request $request, MicrofinanceLoanCollection $collection)
    {
        $user = $request->user();
        if (!$this->isAdminUser($user) && !$this->isManagerUser($user)) {
            return response()->json([
                'message' => 'Only manager-level users can delete payment invoices.'
            ], 403);
        }

        if ($collection->trashed()) {
            return response()->json([
                'message' => 'Invoice is already deleted.'
            ], 422);
        }

        $validated = $request->validate([
            'deletion_reason' => 'nullable|string|max:500',
        ]);

        $loanRequest = MicrofinanceLoanRequest::find($collection->mf_loan_request_id);
        if (!$loanRequest) {
            return response()->json([
                'message' => 'Loan request not found for this invoice.'
            ], 404);
        }

        $branchId = $this->scopedBranchId($request);
        if ($branchId !== null && (int) ($loanRequest->branch_id ?? 0) !== $branchId) {
            return response()->json([
                'message' => 'You can delete invoices only for loans in your branch.'
            ], 403);
        }

        DB::transaction(function () use ($request, $collection, $validated, $loanRequest): void {
            // Reverse collector wallet balance for deleted invoice amount.
            $this->adjustCollectorWalletBalance($loanRequest, (int) ($collection->created_by ?? 0), 0 - (float) ($collection->collected_amount ?? 0));

            $collection->deleted_by = optional($request->user())->id;
            $collection->deletion_reason = $validated['deletion_reason'] ?? null;
            $collection->save();
            $collection->delete();

            $this->rebuildLoanStateFromCollections($loanRequest);
        });

        $this->invalidateIndexCache();

        return response()->json([
            'message' => 'Invoice deleted successfully. Loan balances and related totals were reversed.',
        ]);
    }

    /**
     * Activity log restore: a deleted payment is back, but the loan was changed after the delete,
     * so its old values cannot simply be put back. Rebuild the loan from its payments (same as destroy()).
     */
    public function rebuildLoanAfterRestore(int $loanRequestId): void
    {
        $loanRequest = MicrofinanceLoanRequest::find($loanRequestId);
        if ($loanRequest) {
            $this->rebuildLoanStateFromCollections($loanRequest);
        }
    }

    /** Activity log restore: loan / payment lists must show the restored rows. */
    public function clearIndexCache(): void
    {
        $this->invalidateIndexCache();
    }

    public function settleEarly(Request $request)
    {
        $user = $request->user();
        if (!$this->isTopManagementUser($user)) {
            return response()->json([
                'message' => 'Only top management can perform early settlement with interest deduction.'
            ], 403);
        }

        $validated = $request->validate([
            'loan_request_id' => 'required|exists:mf_loan_requests,id',
            'collection_date' => 'required|date|before_or_equal:' . $this->businessToday(),
            'payment_type' => 'required|in:cash,check,bank_transfer',
            'payment_reference' => 'nullable|string|max:255|required_unless:payment_type,cash',
            'interest_discount_amount' => 'nullable|numeric|min:0',
            'note' => 'nullable|string|max:1000',
        ]);

        $loanRequest = MicrofinanceLoanRequest::with('center:id,meeting_day')
            ->findOrFail((int) $validated['loan_request_id']);

        $branchId = $this->scopedBranchId($request);
        if ($branchId !== null && (int) ($loanRequest->branch_id ?? 0) !== $branchId) {
            return response()->json([
                'message' => 'You can settle only loans in your branch.'
            ], 403);
        }

        if (!in_array((string) $loanRequest->status, ['approved', 'released'], true)) {
            return response()->json([
                'message' => 'Early settlement is allowed only for approved or released loans.'
            ], 422);
        }

        $loanAmount = (float) ($loanRequest->loan_amount ?? 0);
        $refundableAmount = (float) ($loanRequest->refundable_amount ?? 0);

        $totals = MicrofinanceLoanCollection::query()
            ->where('mf_loan_request_id', $loanRequest->id)
            ->selectRaw('COALESCE(SUM(collected_amount), 0) as total_collected')
            ->selectRaw('COALESCE(SUM(capital_amount), 0) as total_capital')
            ->first();

        $totalCollected = (float) ($totals?->total_collected ?? 0);
        $totalCapitalCollected = (float) ($totals?->total_capital ?? 0);

        $outstandingAmount = round(max($refundableAmount - $totalCollected, 0), 2);
        if ($outstandingAmount <= 0) {
            return response()->json([
                'message' => 'This loan has no outstanding amount left for settlement.'
            ], 422);
        }

        $outstandingPrincipal = round(max($loanAmount - $totalCapitalCollected, 0), 2);
        $remainingInterest = round(max($outstandingAmount - $outstandingPrincipal, 0), 2);

        $requestedDiscount = round((float) ($validated['interest_discount_amount'] ?? 0), 2);
        $interestDiscountAmount = round(min(max($requestedDiscount, 0), $remainingInterest), 2);
        $settlementCollected = round(max($outstandingAmount - $interestDiscountAmount, 0), 2);

        if ($settlementCollected <= 0) {
            return response()->json([
                'message' => 'Settlement payable amount is zero after deduction. Please review discount amount.'
            ], 422);
        }

        $capitalAmount = round(min($outstandingPrincipal, $settlementCollected), 2);
        $interestAmount = round(max($settlementCollected - $capitalAmount, 0), 2);
        $penaltyAmount = 0.0;

        $userNote = trim((string) ($validated['note'] ?? ''));
        $systemNote = sprintf(
            'EARLY_SETTLEMENT | outstanding_before=%.2f | principal_before=%.2f | interest_remaining=%.2f | interest_discount=%.2f | settled_amount=%.2f',
            $outstandingAmount,
            $outstandingPrincipal,
            $remainingInterest,
            $interestDiscountAmount,
            $settlementCollected
        );
        $finalNote = $userNote !== '' ? ($userNote . ' | ' . $systemNote) : $systemNote;

        $collection = null;
        DB::transaction(function () use ($request, $validated, $loanRequest, $settlementCollected, $capitalAmount, $interestAmount, $penaltyAmount, $interestDiscountAmount, $finalNote, &$collection): void {
            $collection = MicrofinanceLoanCollection::create([
                'mf_loan_request_id' => $loanRequest->id,
                'collection_date' => $validated['collection_date'],
                'collected_amount' => $settlementCollected,
                'capital_amount' => $capitalAmount,
                'interest_amount' => $interestAmount,
                'penalty_amount' => $penaltyAmount,
                // The deducted interest is not owed any more: refundable is lowered by it below.
                'settlement_discount_amount' => $interestDiscountAmount,
                'payment_type' => $validated['payment_type'],
                'payment_reference' => $validated['payment_reference'] ?? null,
                'note' => $finalNote,
                'created_by' => optional($request->user())->id,
            ]);

            $loanRequest->applySettlementDiscounts();
            $loanRequest->status = 'released';
            $loanRequest->setAttribute('loan_balance', 0);
            $loanRequest->arrears_balance = 0;
            $loanRequest->due_date = null;
            $loanRequest->next_payment_date = null;
            $loanRequest->penalty_starts_on = null;
            $loanRequest->save();

            $this->adjustCollectorWalletBalance($loanRequest, (int) ($collection?->created_by ?? 0), (float) $settlementCollected);
        });

        if (!$collection instanceof MicrofinanceLoanCollection) {
            return response()->json([
                'message' => 'Failed to save early settlement record.'
            ], 500);
        }

        $this->invalidateIndexCache();

        $this->dispatchCollectionSmsAlert(
            $loanRequest,
            (float) $settlementCollected,
            (string) $validated['collection_date']
        );

        $breakdown = [
            'early_settlement' => true,
            'outstanding_before' => $outstandingAmount,
            'outstanding_after' => 0.0,
            'outstanding_principal_before' => $outstandingPrincipal,
            'interest_remaining_before' => $remainingInterest,
            'interest_discount_amount' => $interestDiscountAmount,
            'capital_amount' => $capitalAmount,
            'interest_amount' => $interestAmount,
            'penalty_amount' => $penaltyAmount,
            'profit_amount' => round($interestAmount + $penaltyAmount, 2),
            'business_fund_amount' => $capitalAmount,
            'arrears_outstanding_before' => round((float) ($loanRequest->arrears_balance ?? 0), 2),
            'arrears_deducted' => round((float) ($loanRequest->arrears_balance ?? 0), 2),
            'arrears_outstanding_after' => 0.0,
            'extra_payment_after' => 0.0,
            'outstanding_principal_after' => 0.0,
        ];

        return response()->json([
            'message' => 'Loan settled early with interest deduction and final payment record saved.',
            'data' => $collection,
            'loan_status' => [
                'status' => $loanRequest->status,
                'due_date' => $loanRequest->due_date,
                'next_payment_date' => $loanRequest->next_payment_date,
                'arrears_balance' => $loanRequest->arrears_balance,
                'loan_balance' => $loanRequest->loan_balance,
            ],
            'breakdown' => $breakdown,
            'receipt' => $this->buildReceipt(
                $loanRequest,
                $collection,
                $breakdown,
                null,
                (string) $validated['payment_type'],
                $validated['payment_reference'] ?? null,
                $finalNote
            ),
        ], 201);
    }

    private function rebuildLoanStateFromCollections(MicrofinanceLoanRequest $loanRequest): void
    {
        // Early settlement deduction follows its payment: deleted settlement → refundable back to original.
        $loanRequest->applySettlementDiscounts();
        $loanRequest->loadMissing('center:id,meeting_day');
        $loanAmount = (float) $loanRequest->loan_amount;
        $termCount = max((int) $loanRequest->terms_count, 1);
        $installmentAmount = (float) $loanRequest->installment_amount;
        $refundOption = (string) ($loanRequest->refund_option ?: 'month');
        $meetingDay = (string) optional($loanRequest->center)->meeting_day;

        $loanEndDate = null;
        if (!empty($loanRequest->loan_end_date)) {
            try {
                $loanEndDate = new \DateTimeImmutable((string) $loanRequest->loan_end_date);
            } catch (\Throwable) {
                $loanEndDate = null;
            }
        }

        $firstDueDate = $this->resolveFirstDueDate($loanRequest, $refundOption, $termCount);
        $dueCursor = $firstDueDate;
        $nextPaymentDate = $firstDueDate;

        $arrearsBalance = 0.0;
        $totalCapitalCollected = 0.0;

        $collections = MicrofinanceLoanCollection::query()
            ->where('mf_loan_request_id', $loanRequest->id)
            ->orderBy('collection_date')
            ->orderBy('id')
            ->get();

        foreach ($collections as $row) {
            $collectionDate = new \DateTimeImmutable((string) $row->collection_date);
            $accrualCapDate = $collectionDate;
            if ($loanEndDate instanceof \DateTimeImmutable && $loanEndDate < $accrualCapDate) {
                $accrualCapDate = $loanEndDate;
            }
            $collectedAmount = (float) $row->collected_amount;

            while ($dueCursor <= $accrualCapDate) {
                $arrearsBalance += $installmentAmount;
                $dueCursor = $this->shiftDateByRefundOption($dueCursor, $refundOption, 1, $meetingDay);
            }

            $arrearsBalance = round($arrearsBalance - $collectedAmount, 2);
            $totalCapitalCollected += (float) $row->capital_amount;

            if ($collectionDate > $nextPaymentDate) {
                $nextPaymentDate = $collectionDate;
            }

            $nextPaymentDate = $this->shiftDateByRefundOption($nextPaymentDate, $refundOption, 1, $meetingDay);
        }

        $graceDays = max((int) ($loanRequest->penalty_grace_days ?? 2), 0);
        $outstandingPrincipal = max($loanAmount - $totalCapitalCollected, 0);

        $loanRequest->setAttribute('loan_balance', number_format($outstandingPrincipal, 2, '.', ''));
        $loanRequest->arrears_balance = round($arrearsBalance, 2);
        $loanRequest->setAttribute('due_date', $dueCursor->format('Y-m-d'));
        $loanRequest->next_payment_date = $nextPaymentDate->format('Y-m-d');
        $loanRequest->penalty_starts_on = $dueCursor->modify('+' . ($graceDays + 1) . ' days')->format('Y-m-d');
        $paidInFull = (float) $collections->sum('collected_amount') >= ((float) $loanRequest->refundable_amount - 0.01);
        $loanRequest->status = ($outstandingPrincipal <= 0.01 || $paidInFull) ? 'released' : 'approved';
        if ($loanRequest->status === 'released') {
            $loanRequest->setAttribute('loan_balance', 0);
            $loanRequest->arrears_balance = 0;
        }
        $loanRequest->save();
    }

    /**
     * @param  array<string, mixed>  $breakdown
     * @return array<string, mixed>
     */
    private function buildReceipt(
        MicrofinanceLoanRequest $loanRequest,
        MicrofinanceLoanCollection $collection,
        array $breakdown,
        ?string $nextDueDate,
        string $paymentType,
        ?string $paymentReference,
        ?string $note
    ): array {
        $referenceCode = (string) ($loanRequest->loan_code ?: ('MF-' . $loanRequest->id));
        $refundable = (float) ($loanRequest->refundable_amount ?? 0);
        $totalPaidCumulative = (float) MicrofinanceLoanCollection::query()
            ->where('mf_loan_request_id', $loanRequest->id)
            ->sum('collected_amount');
        $arrearsAfter = (float) ($breakdown['arrears_outstanding_after'] ?? $loanRequest->arrears_balance ?? 0);
        $extraAfter = (float) ($breakdown['extra_payment_after'] ?? 0);

        return [
            'bill_no' => sprintf('BILL-MIC-%d-%d', $loanRequest->id, $collection->id),
            'product_type' => 'microfinance',
            'product_label' => 'Micro Credit',
            'reference' => $referenceCode,
            'source_id' => (int) $loanRequest->id,
            'customer_name' => (string) ($loanRequest->customer_name ?: ''),
            'customer_no' => $loanRequest->customer_no,
            'loan_product' => 'Micro Loan',
            'payment_date' => (string) $collection->collection_date,
            'payment_type' => $paymentType,
            'payment_reference' => $paymentReference !== null && $paymentReference !== '' ? $paymentReference : null,
            'paid_amount' => round((float) $collection->collected_amount, 2),
            'principal_paid' => round((float) ($breakdown['capital_amount'] ?? $collection->capital_amount ?? 0), 2),
            'interest_paid' => round((float) ($breakdown['interest_amount'] ?? $collection->interest_amount ?? 0), 2),
            'penalty_paid' => round((float) ($breakdown['penalty_amount'] ?? $collection->penalty_amount ?? 0), 2),
            'arrears_before' => round((float) ($breakdown['arrears_outstanding_before'] ?? 0), 2),
            'arrears_after' => round(max($arrearsAfter - $extraAfter, 0), 2),
            'outstanding' => round(max($refundable - $totalPaidCumulative, 0), 2),
            'total_paid_cumulative' => round($totalPaidCumulative, 2),
            'installment_amount' => round((float) ($loanRequest->installment_amount ?? 0), 2),
            'next_due_date' => $nextDueDate
                ? Carbon::parse($nextDueDate)->toDateString()
                : null,
            'note' => $note,
            'collection_id' => (int) $collection->id,
            'printed_at' => now()->toDateTimeString(),
        ];
    }

    private function resolveFirstDueDate(MicrofinanceLoanRequest $loanRequest, string $refundOption, int $termCount): \DateTimeImmutable
    {
        $meetingDay = (string) optional($loanRequest->center)->meeting_day;
        $shouldAlignToMeetingDay = $refundOption !== 'day';

        if (!empty($loanRequest->loan_end_date)) {
            $loanEndDate = new \DateTimeImmutable((string) $loanRequest->loan_end_date);
            if ($termCount <= 1) {
                $baseDate = $shouldAlignToMeetingDay
                    ? $this->alignDateToMeetingDay($loanEndDate, $meetingDay)
                    : $loanEndDate;

                return $this->adjustDateForHoliday($baseDate);
            }

            return $this->shiftDateByRefundOption($loanEndDate, $refundOption, 0 - ($termCount - 1), $meetingDay);
        }

        if (!empty($loanRequest->next_payment_date)) {
            $baseDate = new \DateTimeImmutable((string) $loanRequest->next_payment_date);
            if ($shouldAlignToMeetingDay) {
                $baseDate = $this->alignDateToMeetingDay($baseDate, $meetingDay);
            }

            return $this->adjustDateForHoliday($baseDate);
        }

        if (!empty($loanRequest->due_date)) {
            $baseDate = new \DateTimeImmutable((string) $loanRequest->due_date);
            if ($shouldAlignToMeetingDay) {
                $baseDate = $this->alignDateToMeetingDay($baseDate, $meetingDay);
            }

            return $this->adjustDateForHoliday($baseDate);
        }

        $baseDate = new \DateTimeImmutable(date('Y-m-d'));
        if ($shouldAlignToMeetingDay) {
            $baseDate = $this->alignDateToMeetingDay($baseDate, $meetingDay);
        }

        return $this->adjustDateForHoliday($baseDate);
    }
}
