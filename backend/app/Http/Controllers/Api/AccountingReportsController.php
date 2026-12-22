<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\AccountingExpense;
use App\Models\AccountingRefund;
use App\Models\Company;
use App\Models\CompanyAccount;
use App\Models\Customer;
use App\Models\Employee;
use App\Models\EmployeeWalletCashHandover;
use App\Models\Finance;
use App\Models\FinanceCollection;
use App\Models\LoanRequestCollection;
use App\Models\LoanRequest;
use App\Models\EmployeeWalletBankDeposit;
use App\Models\MicrofinanceLoanCollection;
use App\Models\MicrofinanceLoanRequest;
use App\Models\Mortgage;
use App\Models\MortgagePayment;
use App\Models\SavingsAccount;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

class AccountingReportsController extends Controller
{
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
        if ($this->isAdminUser($request->user())) {
            $requested = (int) ($request->get('branch_id', $request->get('company_id', 0)));
            return $requested > 0 ? $requested : null;
        }

        $branchId = (int) ($request->user()?->branch_id ?? 0);
        return $branchId > 0 ? $branchId : null;
    }

    private function ensureCompanyAccess(Request $request, Company $company): ?JsonResponse
    {
        if ($this->isAdminUser($request->user())) {
            return null;
        }

        $branchId = (int) ($request->user()?->branch_id ?? 0);
        if ($branchId <= 0 || $branchId !== (int) $company->id) {
            return response()->json(['message' => 'You do not have access to this branch.'], 403);
        }

        return null;
    }

    private function roundMoney(float $value): float
    {
        return round($value, 2);
    }

    private function daysOverdueFromDate(?string $dueDate): int
    {
        $raw = trim((string) $dueDate);
        if ($raw === '') {
            return 0;
        }

        try {
            $date = Carbon::parse($raw)->startOfDay();
        } catch (\Throwable) {
            return 0;
        }

        $today = Carbon::today();
        if ($date->greaterThan($today)) {
            return 0;
        }

        return $date->diffInDays($today);
    }

    private function agingBucket(int $daysOverdue): string
    {
        if ($daysOverdue <= 0) {
            return 'current';
        }
        if ($daysOverdue <= 30) {
            return '1-30';
        }
        if ($daysOverdue <= 60) {
            return '31-60';
        }
        if ($daysOverdue <= 90) {
            return '61-90';
        }

        return '90+';
    }

    private function userName(?int $userId): string
    {
        if (!$userId) {
            return '';
        }

        return (string) (User::query()->whereKey($userId)->value('name') ?? '');
    }

    private function customerLabel(?Customer $customer): string
    {
        if (!$customer) {
            return 'Unknown Customer';
        }

        $name = trim((string) $customer->first_name . ' ' . (string) $customer->last_name);
        $code = trim((string) ($customer->customer_code ?? ''));

        if ($name !== '' && $code !== '') {
            return $name . ' (' . $code . ')';
        }

        return $name !== '' ? $name : ($code !== '' ? $code : 'Customer #' . $customer->id);
    }

    public function loanReceivableReport(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'branch_id' => ['nullable', 'integer', 'exists:companies,id'],
            'company_id' => ['nullable', 'integer', 'exists:companies,id'],
            'product_type' => ['nullable', 'string', 'max:100'],
        ]);

        $branchId = (int) ($validated['branch_id'] ?? $validated['company_id'] ?? 0);
        if ($branchId <= 0) {
            $branchId = (int) ($this->scopedBranchId($request) ?? 0);
        } elseif (!$this->isAdminUser($request->user())) {
            $scoped = (int) ($request->user()?->branch_id ?? 0);
            if ($scoped <= 0 || $scoped !== $branchId) {
                return response()->json(['message' => 'You do not have access to this branch.'], 403);
            }
        }

        if ($branchId <= 0) {
            return response()->json(['message' => 'Select a branch to view loan receivable data.'], 422);
        }

        $company = Company::query()->findOrFail($branchId);
        $productFilter = strtolower(trim((string) ($validated['product_type'] ?? '')));
        $rows = [];

        if ($productFilter === '' || $productFilter === 'finance') {
            $financeRows = Finance::query()
                ->with('customer:id,customer_code,first_name,last_name')
                ->where('branch_id', $branchId)
                ->whereIn('status', ['active', 'approved', 'released', 'arrears'])
                ->where('balance_amount', '>', 0)
                ->orderByDesc('balance_amount')
                ->get();

            foreach ($financeRows as $finance) {
                $dueDate = $finance->due_date ? (string) $finance->due_date : null;
                $daysOverdue = $this->daysOverdueFromDate($dueDate);
                $rows[] = [
                    'product' => 'finance',
                    'product_label' => 'Finance',
                    'reference' => 'FIN-' . $finance->id,
                    'customer' => $this->customerLabel($finance->customer),
                    'customer_id' => (int) ($finance->customer_id ?? 0),
                    'status' => (string) ($finance->status ?? ''),
                    'due_date' => $dueDate,
                    'days_overdue' => $daysOverdue,
                    'aging_bucket' => $this->agingBucket($daysOverdue),
                    'outstanding' => $this->roundMoney((float) ($finance->balance_amount ?? 0)),
                ];
            }
        }

        if ($productFilter === '' || $productFilter === 'microfinance') {
            $mfRows = MicrofinanceLoanRequest::query()
                ->where('branch_id', $branchId)
                ->whereIn('status', ['released', 'approved', 'hold', 'closed'])
                ->where('loan_balance', '>', 0)
                ->orderByDesc('loan_balance')
                ->get();

            foreach ($mfRows as $loan) {
                $dueDate = $loan->due_date ? (string) $loan->due_date : null;
                $daysOverdue = $this->daysOverdueFromDate($dueDate);
                $rows[] = [
                    'product' => 'microfinance',
                    'product_label' => 'Micro Credit',
                    'reference' => (string) ($loan->loan_code ?: ('MF-' . $loan->id)),
                    'customer' => trim((string) ($loan->customer_name ?: $loan->customer_no ?: 'Customer')),
                    'customer_id' => 0,
                    'status' => (string) ($loan->status ?? ''),
                    'due_date' => $dueDate,
                    'days_overdue' => $daysOverdue,
                    'aging_bucket' => $this->agingBucket($daysOverdue),
                    'outstanding' => $this->roundMoney((float) ($loan->loan_balance ?? 0)),
                ];
            }
        }

        if ($productFilter === '' || $productFilter === 'instant') {
            $instantRows = LoanRequest::query()
                ->where('branch_id', $branchId)
                ->whereIn('status', ['approved', 'closed'])
                ->selectRaw('loan_requests.*, GREATEST(total_payable - COALESCE(total_collected, 0), 0) as outstanding_amount')
                ->having('outstanding_amount', '>', 0)
                ->orderByDesc('outstanding_amount')
                ->get();

            foreach ($instantRows as $loan) {
                $dueDate = $loan->next_due_date ? (string) $loan->next_due_date : ($loan->due_date ? (string) $loan->due_date : null);
                $daysOverdue = $this->daysOverdueFromDate($dueDate);
                $rows[] = [
                    'product' => 'instant',
                    'product_label' => 'Instant Loan',
                    'reference' => (string) ($loan->request_no ?: ('IL-' . $loan->id)),
                    'customer' => trim((string) ($loan->customer_full_name ?: $loan->customer_no ?: 'Customer')),
                    'customer_id' => 0,
                    'status' => (string) ($loan->status ?? ''),
                    'due_date' => $dueDate,
                    'days_overdue' => $daysOverdue,
                    'aging_bucket' => $this->agingBucket($daysOverdue),
                    'outstanding' => $this->roundMoney((float) ($loan->outstanding_amount ?? 0)),
                ];
            }
        }

        if ($productFilter === '' || $productFilter === 'mortgage') {
            $mortgageRows = DB::table('mortgages as m')
                ->leftJoin('customers as c', 'c.id', '=', 'm.customer_id')
                ->leftJoin(
                    DB::raw('(SELECT mortgage_id, COALESCE(SUM(principal_amount), 0) as paid FROM mortgage_payments GROUP BY mortgage_id) mp'),
                    'mp.mortgage_id',
                    '=',
                    'm.id'
                )
                ->where('m.branch_id', $branchId)
                ->whereIn('m.status', ['approved', 'active', 'arrears', 'released'])
                ->selectRaw(
                    'm.id, m.customer_id, m.status, m.due_date, c.customer_code, c.first_name, c.last_name, '
                    . 'CASE WHEN COALESCE(m.due_amount, 0) > 0 '
                    . 'THEN GREATEST(COALESCE(m.due_amount, 0), 0) '
                    . 'ELSE GREATEST(COALESCE(m.approved_amount, 0) - COALESCE(mp.paid, 0), 0) END as outstanding_amount'
                )
                ->having('outstanding_amount', '>', 0)
                ->orderByDesc('outstanding_amount')
                ->get();

            foreach ($mortgageRows as $loan) {
                $customer = new Customer([
                    'id' => (int) ($loan->customer_id ?? 0),
                    'customer_code' => $loan->customer_code ?? null,
                    'first_name' => $loan->first_name ?? null,
                    'last_name' => $loan->last_name ?? null,
                ]);

                $rows[] = [
                    'product' => 'mortgage',
                    'product_label' => 'Mortgage',
                    'reference' => 'MORT-' . (string) ($loan->id ?? 0),
                    'customer' => $this->customerLabel($customer),
                    'customer_id' => (int) ($loan->customer_id ?? 0),
                    'status' => (string) ($loan->status ?? ''),
                    'due_date' => !empty($loan->due_date) ? (string) $loan->due_date : null,
                    'days_overdue' => $this->daysOverdueFromDate(!empty($loan->due_date) ? (string) $loan->due_date : null),
                    'aging_bucket' => $this->agingBucket($this->daysOverdueFromDate(!empty($loan->due_date) ? (string) $loan->due_date : null)),
                    'outstanding' => $this->roundMoney((float) ($loan->outstanding_amount ?? 0)),
                ];
            }
        }

        usort($rows, static fn (array $a, array $b) => $b['outstanding'] <=> $a['outstanding']);

        $totalOutstanding = $this->roundMoney((float) collect($rows)->sum('outstanding'));
        $overdueRows = collect($rows)->filter(fn (array $row) => (int) ($row['days_overdue'] ?? 0) > 0);

        $summary = [
            'accounts_count' => count($rows),
            'total_outstanding' => $totalOutstanding,
            'average_outstanding' => count($rows) > 0 ? $this->roundMoney($totalOutstanding / count($rows)) : 0,
            'overdue_accounts_count' => $overdueRows->count(),
            'overdue_outstanding' => $this->roundMoney((float) $overdueRows->sum('outstanding')),
            'by_product' => collect($rows)
                ->groupBy('product')
                ->map(fn ($group, $product) => [
                    'product' => $product,
                    'product_label' => (string) ($group->first()['product_label'] ?? $product),
                    'accounts_count' => $group->count(),
                    'total_outstanding' => $this->roundMoney((float) $group->sum('outstanding')),
                    'overdue_accounts_count' => (int) $group->filter(fn (array $row) => (int) ($row['days_overdue'] ?? 0) > 0)->count(),
                ])
                ->values()
                ->all(),
            'by_aging_bucket' => collect($rows)
                ->groupBy('aging_bucket')
                ->map(fn ($group, $bucket) => [
                    'bucket' => (string) $bucket,
                    'accounts_count' => $group->count(),
                    'total_outstanding' => $this->roundMoney((float) $group->sum('outstanding')),
                ])
                ->values()
                ->all(),
        ];

        return response()->json([
            'company' => [
                'id' => $company->id,
                'name' => $company->name,
                'currency' => $company->currency ?: 'LKR',
            ],
            'filters' => [
                'branch_id' => $branchId,
                'product_type' => $validated['product_type'] ?? null,
            ],
            'summary' => $summary,
            'rows' => $rows,
        ]);
    }

    public function interestIncomeReport(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'from_date' => ['nullable', 'date'],
            'to_date' => ['nullable', 'date'],
            'branch_id' => ['nullable', 'integer', 'exists:companies,id'],
            'company_id' => ['nullable', 'integer', 'exists:companies,id'],
            'product_type' => ['nullable', 'string', 'max:100'],
            'route_id' => ['nullable', 'integer', 'exists:mf_routes,id'],
            'center_id' => ['nullable', 'integer', 'exists:mf_centers,id'],
            'officer' => ['nullable', 'string', 'max:150'],
        ]);

        $branchId = (int) ($validated['branch_id'] ?? $validated['company_id'] ?? 0);
        if ($branchId <= 0) {
            $branchId = (int) ($this->scopedBranchId($request) ?? 0);
        } elseif (!$this->isAdminUser($request->user())) {
            $scoped = (int) ($request->user()?->branch_id ?? 0);
            if ($scoped <= 0 || $scoped !== $branchId) {
                return response()->json(['message' => 'You do not have access to this branch.'], 403);
            }
        }

        if ($branchId <= 0) {
            return response()->json(['message' => 'Select a branch to view interest income.'], 422);
        }

        $company = Company::query()->findOrFail($branchId);
        $fromDate = $validated['from_date'] ?? Carbon::today()->startOfMonth()->toDateString();
        $toDate = $validated['to_date'] ?? Carbon::today()->toDateString();
        $productFilter = strtolower(trim((string) ($validated['product_type'] ?? '')));
        $routeIdFilter = (int) ($validated['route_id'] ?? 0);
        $centerIdFilter = (int) ($validated['center_id'] ?? 0);
        $officerFilter = trim((string) ($validated['officer'] ?? ''));
        $officerFilterLower = strtolower($officerFilter);

        $financeInterest = 0.0;
        if ($productFilter === '' || $productFilter === 'finance') {
            $financeInterest = (float) FinanceCollection::query()
                ->join('finances', 'finances.id', '=', 'finance_collections.finance_id')
                ->where('finances.branch_id', $branchId)
                ->whereDate('finance_collections.payment_date', '>=', $fromDate)
                ->whereDate('finance_collections.payment_date', '<=', $toDate)
                ->sum('finance_collections.interest_paid');
        }

        $mfInterest = 0.0;
        $mfPenalty = 0.0;
        $mfBreakdownRows = [];
        if ($productFilter === '' || $productFilter === 'microfinance') {
            $mfBase = DB::table('mf_loan_collections as collections')
                ->join('mf_loan_requests as loans', 'loans.id', '=', 'collections.mf_loan_request_id')
                ->where('loans.branch_id', $branchId)
                ->whereDate('collections.collection_date', '>=', $fromDate)
                ->whereDate('collections.collection_date', '<=', $toDate)
                ->when($routeIdFilter > 0, fn ($query) => $query->where('loans.mf_route_id', $routeIdFilter))
                ->when($centerIdFilter > 0, fn ($query) => $query->where('loans.mf_center_id', $centerIdFilter))
                ->when($officerFilterLower !== '', fn ($query) => $query->whereRaw('LOWER(COALESCE(loans.field_officer, "")) = ?', [$officerFilterLower]));

            $mfInterest = (float) (clone $mfBase)->sum('collections.interest_amount');
            $mfPenalty = (float) (clone $mfBase)->sum('collections.penalty_amount');

            $mfBreakdownRows = (clone $mfBase)
                ->leftJoin('mf_routes as routes', 'routes.id', '=', 'loans.mf_route_id')
                ->leftJoin('mf_centers as centers', 'centers.id', '=', 'loans.mf_center_id')
                ->selectRaw('COALESCE(routes.id, 0) as route_id')
                ->selectRaw('COALESCE(routes.name, "Unassigned Route") as route_name')
                ->selectRaw('COALESCE(centers.id, 0) as center_id')
                ->selectRaw('COALESCE(centers.name, "Unassigned Center") as center_name')
                ->selectRaw('COALESCE(loans.field_officer, "Unassigned") as officer')
                ->selectRaw('COUNT(*) as transactions_count')
                ->selectRaw('ROUND(COALESCE(SUM(collections.interest_amount), 0), 2) as interest_income')
                ->selectRaw('ROUND(COALESCE(SUM(collections.penalty_amount), 0), 2) as penalty_income')
                ->selectRaw('ROUND(COALESCE(SUM(collections.interest_amount), 0) + COALESCE(SUM(collections.penalty_amount), 0), 2) as total_income')
                ->groupBy('route_id', 'route_name', 'center_id', 'center_name', 'officer')
                ->orderByDesc('total_income')
                ->get()
                ->map(fn ($row) => [
                    'route_id' => (int) ($row->route_id ?? 0),
                    'route_name' => (string) ($row->route_name ?? 'Unassigned Route'),
                    'center_id' => (int) ($row->center_id ?? 0),
                    'center_name' => (string) ($row->center_name ?? 'Unassigned Center'),
                    'officer' => (string) ($row->officer ?? 'Unassigned'),
                    'transactions_count' => (int) ($row->transactions_count ?? 0),
                    'interest_income' => $this->roundMoney((float) ($row->interest_income ?? 0)),
                    'penalty_income' => $this->roundMoney((float) ($row->penalty_income ?? 0)),
                    'total_income' => $this->roundMoney((float) ($row->total_income ?? 0)),
                ])
                ->values()
                ->all();
        }

        $mortgageInterest = 0.0;
        $mortgageProfit = 0.0;
        if ($productFilter === '' || $productFilter === 'mortgage') {
            $mortgageInterest = (float) DB::table('mortgage_payments')
                ->where('branch_id', $branchId)
                ->whereDate('paid_date', '>=', $fromDate)
                ->whereDate('paid_date', '<=', $toDate)
                ->sum('interest_amount');

            $mortgageProfit = (float) DB::table('mortgage_payments')
                ->where('branch_id', $branchId)
                ->whereDate('paid_date', '>=', $fromDate)
                ->whereDate('paid_date', '<=', $toDate)
                ->sum('profit_amount');
        }

        $instantInterest = 0.0;
        if ($productFilter === '' || $productFilter === 'instant') {
            $instantInterest = (float) DB::table('loan_request_collections')
                ->join('loan_requests', 'loan_requests.id', '=', 'loan_request_collections.loan_request_id')
                ->where('loan_requests.branch_id', $branchId)
                ->whereDate('loan_request_collections.collection_date', '>=', $fromDate)
                ->whereDate('loan_request_collections.collection_date', '<=', $toDate)
                ->selectRaw(
                    'COALESCE(SUM(loan_request_collections.collected_amount * CASE WHEN loan_requests.total_payable > 0 '
                    . 'THEN GREATEST(loan_requests.total_payable - loan_requests.principal, 0) / loan_requests.total_payable '
                    . 'ELSE 0 END), 0) as total'
                )
                ->value('total');
        }

        $products = [];
        if ($productFilter === '' || $productFilter === 'finance') {
            $products[] = ['product' => 'finance', 'label' => 'Finance', 'interest_income' => $this->roundMoney($financeInterest), 'penalty_income' => 0.0];
        }
        if ($productFilter === '' || $productFilter === 'microfinance') {
            $products[] = ['product' => 'microfinance', 'label' => 'Micro Credit', 'interest_income' => $this->roundMoney($mfInterest), 'penalty_income' => $this->roundMoney($mfPenalty)];
        }
        if ($productFilter === '' || $productFilter === 'mortgage') {
            $products[] = ['product' => 'mortgage', 'label' => 'Mortgage', 'interest_income' => $this->roundMoney($mortgageInterest + $mortgageProfit), 'penalty_income' => 0.0];
        }
        if ($productFilter === '' || $productFilter === 'instant') {
            $products[] = ['product' => 'instant', 'label' => 'Instant Loan', 'interest_income' => $this->roundMoney($instantInterest), 'penalty_income' => 0.0];
        }

        $totalInterest = $this->roundMoney(collect($products)->sum('interest_income'));
        $totalPenalty = $this->roundMoney(collect($products)->sum('penalty_income'));

        return response()->json([
            'company' => [
                'id' => $company->id,
                'name' => $company->name,
                'currency' => $company->currency ?: 'LKR',
            ],
            'filters' => [
                'from_date' => $fromDate,
                'to_date' => $toDate,
                'branch_id' => $branchId,
                'product_type' => $productFilter !== '' ? $productFilter : null,
                'route_id' => $routeIdFilter > 0 ? $routeIdFilter : null,
                'center_id' => $centerIdFilter > 0 ? $centerIdFilter : null,
                'officer' => $officerFilter !== '' ? $officerFilter : null,
            ],
            'summary' => [
                'total_interest_income' => $totalInterest,
                'total_penalty_income' => $totalPenalty,
                'grand_total' => $this->roundMoney($totalInterest + $totalPenalty),
            ],
            'products' => $products,
            'microfinance_breakdown' => $mfBreakdownRows,
            'branches' => [[
                'branch_id' => $company->id,
                'branch_name' => $company->name,
                'interest_income' => $totalInterest,
                'penalty_income' => $totalPenalty,
                'total' => $this->roundMoney($totalInterest + $totalPenalty),
            ]],
        ]);
    }

    public function loanDisbursementReport(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'from_date' => ['nullable', 'date'],
            'to_date' => ['nullable', 'date'],
            'branch_id' => ['nullable', 'integer', 'exists:companies,id'],
            'company_id' => ['nullable', 'integer', 'exists:companies,id'],
            'product_type' => ['nullable', 'string', 'max:100'],
            'route_id' => ['nullable', 'integer', 'exists:mf_routes,id'],
            'center_id' => ['nullable', 'integer', 'exists:mf_centers,id'],
        ]);

        $branchId = (int) ($validated['branch_id'] ?? $validated['company_id'] ?? 0);
        if ($branchId <= 0) {
            $branchId = (int) ($this->scopedBranchId($request) ?? 0);
        } elseif (!$this->isAdminUser($request->user())) {
            $scoped = (int) ($request->user()?->branch_id ?? 0);
            if ($scoped <= 0 || $scoped !== $branchId) {
                return response()->json(['message' => 'You do not have access to this branch.'], 403);
            }
        }

        if ($branchId <= 0) {
            return response()->json(['message' => 'Select a branch to view disbursement data.'], 422);
        }

        $company = Company::query()->findOrFail($branchId);
        $fromDate = $validated['from_date'] ?? Carbon::today()->startOfMonth()->toDateString();
        $toDate = $validated['to_date'] ?? Carbon::today()->toDateString();
        $productFilter = strtolower(trim((string) ($validated['product_type'] ?? '')));
        $routeIdFilter = (int) ($validated['route_id'] ?? 0);
        $centerIdFilter = (int) ($validated['center_id'] ?? 0);
        $rows = [];

        if ($productFilter === '' || $productFilter === 'finance') {
            $financeRows = Finance::query()
                ->with('customer:id,customer_code,first_name,last_name')
                ->where('branch_id', $branchId)
                ->whereDate('start_date', '>=', $fromDate)
                ->whereDate('start_date', '<=', $toDate)
                ->orderByDesc('start_date')
                ->get();

            foreach ($financeRows as $finance) {
                $rows[] = [
                    'date' => optional($finance->start_date)->format('Y-m-d'),
                    'product' => 'finance',
                    'product_label' => 'Finance',
                    'reference' => 'FIN-' . $finance->id,
                    'customer' => $this->customerLabel($finance->customer),
                    'amount' => $this->roundMoney((float) ($finance->financed_amount ?? 0)),
                    'officer' => $this->userName((int) ($finance->created_by ?? 0)),
                    'route_id' => null,
                    'route_name' => 'N/A',
                    'center_id' => null,
                    'center_name' => 'N/A',
                    'branch_name' => $company->name,
                ];
            }
        }

        if ($productFilter === '' || $productFilter === 'microfinance') {
            $mfRows = MicrofinanceLoanRequest::query()
                ->with([
                    'route:id,name',
                    'center:id,name,mf_route_id',
                ])
                ->where('branch_id', $branchId)
                ->whereIn('status', ['released', 'approved'])
                ->whereDate('loan_request_date', '>=', $fromDate)
                ->whereDate('loan_request_date', '<=', $toDate)
                ->when($routeIdFilter > 0, fn ($query) => $query->where('mf_route_id', $routeIdFilter))
                ->when($centerIdFilter > 0, fn ($query) => $query->where('mf_center_id', $centerIdFilter))
                ->orderByDesc('loan_request_date')
                ->get();

            foreach ($mfRows as $loan) {
                $rows[] = [
                    'date' => optional($loan->loan_request_date)->format('Y-m-d'),
                    'product' => 'microfinance',
                    'product_label' => 'Micro Credit',
                    'reference' => (string) ($loan->loan_code ?: ('MF-' . $loan->id)),
                    'customer' => trim((string) ($loan->customer_name ?: $loan->customer_no ?: 'Customer')),
                    'amount' => $this->roundMoney((float) ($loan->loan_amount ?? 0)),
                    'officer' => trim((string) ($loan->field_officer ?? '')),
                    'route_id' => $loan->mf_route_id ? (int) $loan->mf_route_id : null,
                    'route_name' => trim((string) optional($loan->route)->name) ?: 'Unassigned Route',
                    'center_id' => $loan->mf_center_id ? (int) $loan->mf_center_id : null,
                    'center_name' => trim((string) optional($loan->center)->name) ?: 'Unassigned Center',
                    'branch_name' => $company->name,
                ];
            }
        }

        if ($productFilter === '' || $productFilter === 'instant') {
            $instantRows = LoanRequest::query()
                ->where('branch_id', $branchId)
                ->whereIn('status', ['approved', 'closed'])
                ->whereRaw('DATE(COALESCE(last_action_at, created_at)) >= ?', [$fromDate])
                ->whereRaw('DATE(COALESCE(last_action_at, created_at)) <= ?', [$toDate])
                ->orderByDesc('last_action_at')
                ->get();

            foreach ($instantRows as $loan) {
                $rows[] = [
                    'date' => Carbon::parse($loan->last_action_at ?? $loan->created_at)->toDateString(),
                    'product' => 'instant',
                    'product_label' => 'Instant Loan',
                    'reference' => (string) ($loan->request_no ?: ('IL-' . $loan->id)),
                    'customer' => trim((string) ($loan->customer_full_name ?: $loan->customer_no ?: 'Customer')),
                    'amount' => $this->roundMoney((float) ($loan->principal ?? 0)),
                    'officer' => $this->userName((int) ($loan->created_by ?? 0)),
                    'route_id' => null,
                    'route_name' => 'N/A',
                    'center_id' => null,
                    'center_name' => 'N/A',
                    'branch_name' => $company->name,
                ];
            }
        }

        if ($productFilter === '' || $productFilter === 'mortgage') {
            $mortgageRows = Mortgage::query()
                ->with('customer:id,customer_code,first_name,last_name')
                ->where('branch_id', $branchId)
                ->whereIn('status', ['approved', 'active', 'released'])
                ->whereDate('approved_at', '>=', $fromDate)
                ->whereDate('approved_at', '<=', $toDate)
                ->orderByDesc('approved_at')
                ->get();

            foreach ($mortgageRows as $mortgage) {
                $rows[] = [
                    'date' => optional($mortgage->approved_at)->format('Y-m-d'),
                    'product' => 'mortgage',
                    'product_label' => 'Mortgage',
                    'reference' => 'MG-' . $mortgage->id,
                    'customer' => $this->customerLabel($mortgage->customer),
                    'amount' => $this->roundMoney((float) ($mortgage->approved_amount ?? 0)),
                    'officer' => $this->userName((int) ($mortgage->approved_by ?? $mortgage->created_by ?? 0)),
                    'route_id' => null,
                    'route_name' => 'N/A',
                    'center_id' => null,
                    'center_name' => 'N/A',
                    'branch_name' => $company->name,
                ];
            }
        }

        if ($routeIdFilter > 0) {
            $rows = array_values(array_filter($rows, static fn (array $row) => (int) ($row['route_id'] ?? 0) === $routeIdFilter));
        }

        if ($centerIdFilter > 0) {
            $rows = array_values(array_filter($rows, static fn (array $row) => (int) ($row['center_id'] ?? 0) === $centerIdFilter));
        }

        usort($rows, static fn (array $a, array $b) => strcmp((string) ($b['date'] ?? ''), (string) ($a['date'] ?? '')));

        return response()->json([
            'company' => [
                'id' => $company->id,
                'name' => $company->name,
                'currency' => $company->currency ?: 'LKR',
            ],
            'filters' => [
                'from_date' => $fromDate,
                'to_date' => $toDate,
                'branch_id' => $branchId,
                'product_type' => $validated['product_type'] ?? null,
                'route_id' => $routeIdFilter > 0 ? $routeIdFilter : null,
                'center_id' => $centerIdFilter > 0 ? $centerIdFilter : null,
            ],
            'summary' => [
                'disbursement_count' => count($rows),
                'total_disbursed' => $this->roundMoney((float) collect($rows)->sum('amount')),
            ],
            'rows' => $rows,
        ]);
    }

    public function branchProfitabilityReport(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'from_date' => ['nullable', 'date'],
            'to_date' => ['nullable', 'date'],
            'branch_id' => ['nullable', 'integer', 'exists:companies,id'],
        ]);

        $fromDate = $validated['from_date'] ?? Carbon::today()->startOfMonth()->toDateString();
        $toDate = $validated['to_date'] ?? Carbon::today()->toDateString();
        $scopedBranchId = $this->scopedBranchId($request);
        $requestedBranchId = (int) ($validated['branch_id'] ?? 0);

        $branchesQuery = Company::query()->orderBy('name');
        if ($scopedBranchId !== null) {
            $branchesQuery->where('id', $scopedBranchId);
        } elseif ($requestedBranchId > 0) {
            $branchesQuery->where('id', $requestedBranchId);
        }

        $overviewController = app(AccountingOverviewController::class);
        $rows = [];

        foreach ($branchesQuery->get() as $branch) {
            $branchId = (int) $branch->id;
            $income = $this->invokePrivate($overviewController, 'sumIncomeForRange', [$branchId, $fromDate, $toDate]);
            $expenses = $this->invokePrivate($overviewController, 'sumManualExpensesForRange', [$branchId, $fromDate, $toDate]);
            $refundExpenses = (float) ($income['refund_expenses'] ?? 0);
            unset($income['refund_expenses']);

            $totalIncome = (float) ($income['total_income'] ?? 0);
            $totalExpense = (float) ($expenses['manual_total'] ?? 0) + $refundExpenses;
            $profit = $this->roundMoney($totalIncome - $totalExpense);

            $rows[] = [
                'branch_id' => $branchId,
                'branch_name' => $branch->name,
                'income' => $this->roundMoney($totalIncome),
                'expense' => $this->roundMoney($totalExpense),
                'profit' => $profit,
            ];
        }

        return response()->json([
            'filters' => [
                'from_date' => $fromDate,
                'to_date' => $toDate,
                'branch_id' => $requestedBranchId > 0 ? $requestedBranchId : null,
            ],
            'summary' => [
                'branch_count' => count($rows),
                'total_income' => $this->roundMoney((float) collect($rows)->sum('income')),
                'total_expense' => $this->roundMoney((float) collect($rows)->sum('expense')),
                'total_profit' => $this->roundMoney((float) collect($rows)->sum('profit')),
            ],
            'rows' => $rows,
        ]);
    }

    public function investorFundingReport(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'branch_id' => ['nullable', 'integer', 'exists:companies,id'],
            'company_id' => ['nullable', 'integer', 'exists:companies,id'],
        ]);

        $branchId = (int) ($validated['branch_id'] ?? $validated['company_id'] ?? 0);
        if ($branchId <= 0) {
            $branchId = (int) ($this->scopedBranchId($request) ?? 0);
        } elseif (!$this->isAdminUser($request->user())) {
            $scoped = (int) ($request->user()?->branch_id ?? 0);
            if ($scoped <= 0 || $scoped !== $branchId) {
                return response()->json(['message' => 'You do not have access to this branch.'], 403);
            }
        }

        if ($branchId <= 0) {
            return response()->json(['message' => 'Select a branch to view investor funding.'], 422);
        }

        $company = Company::query()->findOrFail($branchId);

        $accounts = SavingsAccount::query()
            ->with(['customer:id,customer_code,first_name,last_name,phone'])
            ->where('branch_id', $branchId)
            ->where('status', 'active')
            ->where('balance', '>', 0)
            ->orderByDesc('balance')
            ->get();

        $rows = $accounts->map(function (SavingsAccount $account) {
            $customer = $account->customer;
            $name = $this->customerLabel($customer);

            return [
                'investor' => $name,
                'customer_id' => (int) ($account->customer_id ?? 0),
                'account_number' => (string) ($account->account_number ?? ''),
                'account_type' => (string) ($account->account_type ?? ''),
                'capital' => $this->roundMoney((float) ($account->balance ?? 0)),
                'interest_rate' => $this->roundMoney((float) ($account->interest_rate ?? 0)),
                'profit_share' => null,
            ];
        })->values()->all();

        return response()->json([
            'company' => [
                'id' => $company->id,
                'name' => $company->name,
                'currency' => $company->currency ?: 'LKR',
            ],
            'summary' => [
                'investor_count' => count($rows),
                'total_capital' => $this->roundMoney((float) collect($rows)->sum('capital')),
            ],
            'rows' => $rows,
        ]);
    }

    public function journalEntriesReport(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'from_date' => ['nullable', 'date'],
            'to_date' => ['nullable', 'date'],
            'branch_id' => ['nullable', 'integer', 'exists:companies,id'],
            'company_id' => ['nullable', 'integer', 'exists:companies,id'],
        ]);

        $branchId = (int) ($validated['branch_id'] ?? $validated['company_id'] ?? 0);
        if ($branchId <= 0) {
            $branchId = (int) ($this->scopedBranchId($request) ?? 0);
        }

        if ($branchId <= 0) {
            return response()->json(['message' => 'Select a branch to view journal entries.'], 422);
        }

        $company = Company::query()->findOrFail($branchId);
        $fromDate = $validated['from_date'] ?? Carbon::today()->startOfMonth()->toDateString();
        $toDate = $validated['to_date'] ?? Carbon::today()->toDateString();

        $ledgerRequest = Request::create('/api/finances/reports/general-ledger', 'GET', [
            'branch_id' => $branchId,
            'company_id' => $branchId,
            'from_date' => $fromDate,
            'to_date' => $toDate,
        ]);
        $ledgerRequest->setUserResolver(fn () => $request->user());

        $ledgerPayload = app(FinanceController::class)->generalLedgerSnapshot($ledgerRequest)->getData(true);
        $entries = [];

        foreach (($ledgerPayload['lines'] ?? []) as $line) {
            $periodDebit = $this->roundMoney((float) ($line['period_debit'] ?? 0));
            $periodCredit = $this->roundMoney((float) ($line['period_credit'] ?? 0));

            if ($periodDebit <= 0 && $periodCredit <= 0) {
                continue;
            }

            $entries[] = [
                'date' => $toDate,
                'voucher' => (string) ($line['account_code'] ?? ''),
                'description' => (string) ($line['account_name'] ?? ''),
                'debit' => $periodDebit,
                'credit' => $periodCredit,
                'account_type' => $line['account_type'] ?? null,
                'source' => $line['source'] ?? null,
            ];
        }

        return response()->json([
            'company' => [
                'id' => $company->id,
                'name' => $company->name,
                'currency' => $company->currency ?: 'LKR',
            ],
            'filters' => [
                'from_date' => $fromDate,
                'to_date' => $toDate,
                'branch_id' => $branchId,
            ],
            'summary' => [
                'entries_count' => count($entries),
                'total_debit' => $this->roundMoney((float) collect($entries)->sum('debit')),
                'total_credit' => $this->roundMoney((float) collect($entries)->sum('credit')),
            ],
            'entries' => $entries,
        ]);
    }

    public function bankBookReport(Request $request, Company $company): JsonResponse
    {
        if ($denied = $this->ensureCompanyAccess($request, $company)) {
            return $denied;
        }

        $validated = $request->validate([
            'from_date' => ['nullable', 'date'],
            'to_date' => ['nullable', 'date'],
        ]);

        $fromDate = $validated['from_date'] ?? Carbon::today()->startOfMonth()->toDateString();
        $toDate = $validated['to_date'] ?? Carbon::today()->toDateString();
        $branchId = (int) $company->id;

        $banks = CompanyAccount::query()
            ->where('company_id', $branchId)
            ->where('account_type', CompanyAccount::TYPE_BANK)
            ->where('is_active', true)
            ->orderBy('account_name')
            ->get()
            ->map(fn (CompanyAccount $account) => [
                'account_id' => $account->id,
                'account_name' => (string) $account->account_name,
                'bank_name' => (string) ($account->bank_name ?? $account->account_name),
                'account_number' => (string) ($account->account_number ?? ''),
                'opening_balance' => $this->roundMoney((float) ($account->opening_balance ?? 0)),
                'current_balance' => $this->roundMoney((float) ($account->current_balance ?? 0)),
            ])
            ->values()
            ->all();

        $ledgerRequest = Request::create('/api/finances/reports/general-ledger', 'GET', [
            'branch_id' => $branchId,
            'company_id' => $branchId,
            'from_date' => $fromDate,
            'to_date' => $toDate,
        ]);
        $ledgerRequest->setUserResolver(fn () => $request->user());
        $ledgerPayload = app(FinanceController::class)->generalLedgerSnapshot($ledgerRequest)->getData(true);

        $movements = collect($ledgerPayload['lines'] ?? [])
            ->filter(fn (array $line) => ($line['account_type'] ?? null) === CompanyAccount::TYPE_BANK)
            ->map(fn (array $line) => [
                'account_code' => (string) ($line['account_code'] ?? ''),
                'account_name' => (string) ($line['account_name'] ?? ''),
                'deposits' => $this->roundMoney((float) ($line['period_debit'] ?? 0)),
                'withdrawals' => $this->roundMoney((float) ($line['period_credit'] ?? 0)),
                'transfers' => 0.0,
                'closing_balance' => $this->roundMoney(abs((float) ($line['closing_balance'] ?? 0))),
            ])
            ->values()
            ->all();

        return response()->json([
            'company' => [
                'id' => $company->id,
                'name' => $company->name,
                'currency' => $company->currency ?: 'LKR',
            ],
            'filters' => [
                'from_date' => $fromDate,
                'to_date' => $toDate,
            ],
            'banks' => $banks,
            'movements' => $movements,
            'summary' => [
                'bank_count' => count($banks),
                'total_current_balance' => $this->roundMoney((float) collect($banks)->sum('current_balance')),
                'period_deposits' => $this->roundMoney((float) collect($movements)->sum('deposits')),
                'period_withdrawals' => $this->roundMoney((float) collect($movements)->sum('withdrawals')),
            ],
        ]);
    }

    public function cashBookReport(Request $request, Company $company): JsonResponse
    {
        if ($denied = $this->ensureCompanyAccess($request, $company)) {
            return $denied;
        }

        $validated = $request->validate([
            'from_date' => ['nullable', 'date'],
            'to_date' => ['nullable', 'date'],
        ]);

        $fromDate = $validated['from_date'] ?? Carbon::today()->startOfMonth()->toDateString();
        $toDate = $validated['to_date'] ?? Carbon::today()->toDateString();
        $branchId = (int) $company->id;

        $cashAccount = CompanyAccount::query()
            ->where('company_id', $branchId)
            ->where('account_type', CompanyAccount::TYPE_CASH)
            ->where('is_active', true)
            ->first();

        $openingBase = $this->roundMoney((float) ($cashAccount?->opening_balance ?? 0));
        $openingIn = 0.0;
        $openingOut = 0.0;
        $transactions = [];

        $pushTransaction = static function (
            array &$target,
            string $date,
            string $particulars,
            string $source,
            string $reference,
            string $paymentMethod,
            float $receipt,
            float $payment,
            int $sourceId
        ): void {
            $target[] = [
                'date' => $date,
                'particulars' => $particulars,
                'source' => $source,
                'reference' => $reference,
                'payment_method' => $paymentMethod,
                'receipt' => round($receipt, 2),
                'payment' => round($payment, 2),
                'source_id' => $sourceId,
            ];
        };

        $loanCashBefore = LoanRequestCollection::query()
            ->join('loan_requests', 'loan_requests.id', '=', 'loan_request_collections.loan_request_id')
            ->where('loan_requests.branch_id', $branchId)
            ->whereDate('loan_request_collections.collection_date', '<', $fromDate)
            ->whereRaw('LOWER(COALESCE(loan_request_collections.payment_type, ?)) = ?', ['cash', 'cash'])
            ->sum('loan_request_collections.collected_amount');
        $openingIn += (float) $loanCashBefore;

        $loanCashRows = LoanRequestCollection::query()
            ->join('loan_requests', 'loan_requests.id', '=', 'loan_request_collections.loan_request_id')
            ->where('loan_requests.branch_id', $branchId)
            ->whereDate('loan_request_collections.collection_date', '>=', $fromDate)
            ->whereDate('loan_request_collections.collection_date', '<=', $toDate)
            ->whereRaw('LOWER(COALESCE(loan_request_collections.payment_type, ?)) = ?', ['cash', 'cash'])
            ->orderBy('loan_request_collections.collection_date')
            ->orderBy('loan_request_collections.id')
            ->get([
                'loan_request_collections.id as id',
                'loan_request_collections.collection_date as txn_date',
                'loan_request_collections.collected_amount as amount',
                'loan_request_collections.payment_type as payment_type',
                'loan_request_collections.payment_reference as reference',
                'loan_requests.request_no as loan_reference',
                'loan_requests.customer_full_name as customer_name',
            ]);

        foreach ($loanCashRows as $row) {
            $pushTransaction(
                $transactions,
                (string) $row->txn_date,
                'Instant Loan Collection - ' . trim((string) ($row->customer_name ?? 'Customer')),
                'loan_collection',
                (string) ($row->reference ?: $row->loan_reference ?: ('LOAN-' . (int) $row->id)),
                (string) ($row->payment_type ?: 'cash'),
                (float) ($row->amount ?? 0),
                0.0,
                (int) $row->id
            );
        }

        $financeCashBeforeIn = FinanceCollection::query()
            ->where('branch_id', $branchId)
            ->whereDate('payment_date', '<', $fromDate)
            ->whereRaw('LOWER(COALESCE(pay_type, ?)) = ?', ['cash', 'cash'])
            ->sum('payment_amount');
        $financeCashBeforeOut = FinanceCollection::query()
            ->where('branch_id', $branchId)
            ->whereDate('payment_date', '<', $fromDate)
            ->whereRaw('LOWER(COALESCE(pay_type, ?)) = ?', ['cash', 'cash'])
            ->sum('refund_amount');
        $openingIn += (float) $financeCashBeforeIn;
        $openingOut += (float) $financeCashBeforeOut;

        $financeCashRows = FinanceCollection::query()
            ->where('branch_id', $branchId)
            ->whereDate('payment_date', '>=', $fromDate)
            ->whereDate('payment_date', '<=', $toDate)
            ->whereRaw('LOWER(COALESCE(pay_type, ?)) = ?', ['cash', 'cash'])
            ->orderBy('payment_date')
            ->orderBy('id')
            ->get(['id', 'payment_date', 'payment_amount', 'refund_amount', 'pay_type', 'reference_no']);

        foreach ($financeCashRows as $row) {
            $receiptAmount = (float) ($row->payment_amount ?? 0);
            if ($receiptAmount > 0) {
                $pushTransaction(
                    $transactions,
                    (string) $row->payment_date,
                    'Finance Collection',
                    'finance_collection',
                    (string) ($row->reference_no ?: ('FIN-' . (int) $row->id)),
                    (string) ($row->pay_type ?: 'cash'),
                    $receiptAmount,
                    0.0,
                    (int) $row->id
                );
            }

            $refundAmount = (float) ($row->refund_amount ?? 0);
            if ($refundAmount > 0) {
                $pushTransaction(
                    $transactions,
                    (string) $row->payment_date,
                    'Finance Refund',
                    'finance_refund',
                    (string) ($row->reference_no ?: ('FIN-R-' . (int) $row->id)),
                    (string) ($row->pay_type ?: 'cash'),
                    0.0,
                    $refundAmount,
                    (int) $row->id
                );
            }
        }

        $microCashBefore = MicrofinanceLoanCollection::query()
            ->join('mf_loan_requests', 'mf_loan_requests.id', '=', 'mf_loan_collections.mf_loan_request_id')
            ->where('mf_loan_requests.branch_id', $branchId)
            ->whereDate('mf_loan_collections.collection_date', '<', $fromDate)
            ->whereNull('mf_loan_collections.deleted_at')
            ->whereRaw('LOWER(COALESCE(mf_loan_collections.payment_type, ?)) = ?', ['cash', 'cash'])
            ->sum('mf_loan_collections.collected_amount');
        $openingIn += (float) $microCashBefore;

        $microCashRows = MicrofinanceLoanCollection::query()
            ->join('mf_loan_requests', 'mf_loan_requests.id', '=', 'mf_loan_collections.mf_loan_request_id')
            ->where('mf_loan_requests.branch_id', $branchId)
            ->whereDate('mf_loan_collections.collection_date', '>=', $fromDate)
            ->whereDate('mf_loan_collections.collection_date', '<=', $toDate)
            ->whereNull('mf_loan_collections.deleted_at')
            ->whereRaw('LOWER(COALESCE(mf_loan_collections.payment_type, ?)) = ?', ['cash', 'cash'])
            ->orderBy('mf_loan_collections.collection_date')
            ->orderBy('mf_loan_collections.id')
            ->get([
                'mf_loan_collections.id as id',
                'mf_loan_collections.collection_date as txn_date',
                'mf_loan_collections.collected_amount as amount',
                'mf_loan_collections.payment_type as payment_type',
                'mf_loan_collections.payment_reference as reference',
                'mf_loan_requests.loan_code as loan_code',
                'mf_loan_requests.customer_name as customer_name',
            ]);

        foreach ($microCashRows as $row) {
            $pushTransaction(
                $transactions,
                (string) $row->txn_date,
                'Microfinance Collection - ' . trim((string) ($row->customer_name ?? 'Customer')),
                'microfinance_collection',
                (string) ($row->reference ?: $row->loan_code ?: ('MF-' . (int) $row->id)),
                (string) ($row->payment_type ?: 'cash'),
                (float) ($row->amount ?? 0),
                0.0,
                (int) $row->id
            );
        }

        $mortgageCashBefore = MortgagePayment::query()
            ->where('branch_id', $branchId)
            ->whereDate('paid_date', '<', $fromDate)
            ->whereRaw('LOWER(COALESCE(payment_method, ?)) = ?', ['cash', 'cash'])
            ->sum('amount');
        $openingIn += (float) $mortgageCashBefore;

        $mortgageCashRows = MortgagePayment::query()
            ->where('branch_id', $branchId)
            ->whereDate('paid_date', '>=', $fromDate)
            ->whereDate('paid_date', '<=', $toDate)
            ->whereRaw('LOWER(COALESCE(payment_method, ?)) = ?', ['cash', 'cash'])
            ->orderBy('paid_date')
            ->orderBy('id')
            ->get(['id', 'paid_date', 'amount', 'payment_method', 'remarks', 'mortgage_id']);

        foreach ($mortgageCashRows as $row) {
            $pushTransaction(
                $transactions,
                (string) $row->paid_date,
                'Mortgage Collection',
                'mortgage_collection',
                'MORT-' . (int) ($row->mortgage_id ?? 0),
                (string) ($row->payment_method ?: 'cash'),
                (float) ($row->amount ?? 0),
                0.0,
                (int) $row->id
            );
        }

        $expenseBefore = AccountingExpense::query()
            ->where('company_id', $branchId)
            ->whereDate('expense_date', '<', $fromDate)
            ->whereIn('payment_method', [AccountingExpense::PAYMENT_CASH, AccountingExpense::PAYMENT_MAIN])
            ->sum('amount');
        $openingOut += (float) $expenseBefore;

        $expenseRows = AccountingExpense::query()
            ->where('company_id', $branchId)
            ->whereDate('expense_date', '>=', $fromDate)
            ->whereDate('expense_date', '<=', $toDate)
            ->whereIn('payment_method', [AccountingExpense::PAYMENT_CASH, AccountingExpense::PAYMENT_MAIN])
            ->orderBy('expense_date')
            ->orderBy('id')
            ->get(['id', 'expense_date', 'category', 'title', 'amount', 'payment_method', 'reference_no']);

        foreach ($expenseRows as $row) {
            $pushTransaction(
                $transactions,
                (string) $row->expense_date,
                'Expense - ' . trim((string) ($row->title ?: $row->category ?: 'Expense')),
                'expense',
                (string) ($row->reference_no ?: ('EXP-' . (int) $row->id)),
                (string) ($row->payment_method ?: 'cash'),
                0.0,
                (float) ($row->amount ?? 0),
                (int) $row->id
            );
        }

        $refundBefore = AccountingRefund::query()
            ->where('company_id', $branchId)
            ->whereDate('refund_date', '<', $fromDate)
            ->where('payment_method', AccountingRefund::PAYMENT_CASH)
            ->sum('amount');
        $openingIn += (float) $refundBefore;

        $refundRows = AccountingRefund::query()
            ->where('company_id', $branchId)
            ->whereDate('refund_date', '>=', $fromDate)
            ->whereDate('refund_date', '<=', $toDate)
            ->where('payment_method', AccountingRefund::PAYMENT_CASH)
            ->orderBy('refund_date')
            ->orderBy('id')
            ->get(['id', 'refund_date', 'title', 'amount', 'payment_method', 'reference_no']);

        foreach ($refundRows as $row) {
            $pushTransaction(
                $transactions,
                (string) $row->refund_date,
                'Refund Received - ' . trim((string) ($row->title ?: 'Refund')),
                'refund',
                (string) ($row->reference_no ?: ('REF-' . (int) $row->id)),
                (string) ($row->payment_method ?: 'cash'),
                (float) ($row->amount ?? 0),
                0.0,
                (int) $row->id
            );
        }

        $handoverBefore = EmployeeWalletCashHandover::query()
            ->where('branch_id', $branchId)
            ->whereDate('handover_date', '<', $fromDate)
            ->where('status', 'approved')
            ->sum('amount');
        $openingIn += (float) $handoverBefore;

        $handoverRows = EmployeeWalletCashHandover::query()
            ->where('branch_id', $branchId)
            ->whereDate('handover_date', '>=', $fromDate)
            ->whereDate('handover_date', '<=', $toDate)
            ->where('status', 'approved')
            ->orderBy('handover_date')
            ->orderBy('id')
            ->get(['id', 'handover_date', 'amount', 'note']);

        foreach ($handoverRows as $row) {
            $pushTransaction(
                $transactions,
                (string) $row->handover_date,
                'Collector Cash Handover',
                'cash_handover',
                'HANDOVER-' . (int) $row->id,
                'cash',
                (float) ($row->amount ?? 0),
                0.0,
                (int) $row->id
            );
        }

        $bankDepositBefore = EmployeeWalletBankDeposit::query()
            ->where('branch_id', $branchId)
            ->whereDate('deposit_date', '<', $fromDate)
            ->where('status', 'approved')
            ->sum('amount');
        $openingOut += (float) $bankDepositBefore;

        $bankDepositRows = EmployeeWalletBankDeposit::query()
            ->where('branch_id', $branchId)
            ->whereDate('deposit_date', '>=', $fromDate)
            ->whereDate('deposit_date', '<=', $toDate)
            ->where('status', 'approved')
            ->orderBy('deposit_date')
            ->orderBy('id')
            ->get(['id', 'deposit_date', 'amount', 'note']);

        foreach ($bankDepositRows as $row) {
            $pushTransaction(
                $transactions,
                (string) $row->deposit_date,
                'Cash Deposited to Bank',
                'bank_deposit',
                'DEP-' . (int) $row->id,
                'cash',
                0.0,
                (float) ($row->amount ?? 0),
                (int) $row->id
            );
        }

        usort($transactions, static function (array $a, array $b): int {
            $dateCompare = strcmp((string) ($a['date'] ?? ''), (string) ($b['date'] ?? ''));
            if ($dateCompare !== 0) {
                return $dateCompare;
            }

            return ((int) ($a['source_id'] ?? 0)) <=> ((int) ($b['source_id'] ?? 0));
        });

        $openingBalance = $this->roundMoney($openingBase + $openingIn - $openingOut);
        $running = $openingBalance;
        $cashIn = 0.0;
        $cashOut = 0.0;

        $lines = collect($transactions)->map(function (array $entry) use (&$running, &$cashIn, &$cashOut) {
            $receipt = (float) ($entry['receipt'] ?? 0);
            $payment = (float) ($entry['payment'] ?? 0);
            $cashIn += $receipt;
            $cashOut += $payment;
            $running = round($running + $receipt - $payment, 2);

            return [
                'date' => (string) ($entry['date'] ?? ''),
                'particulars' => (string) ($entry['particulars'] ?? ''),
                'source' => (string) ($entry['source'] ?? ''),
                'reference' => (string) ($entry['reference'] ?? ''),
                'payment_method' => (string) ($entry['payment_method'] ?? ''),
                'receipt' => $this->roundMoney($receipt),
                'payment' => $this->roundMoney($payment),
                'running_balance' => $this->roundMoney($running),
            ];
        })->values()->all();

        $closingBalance = $this->roundMoney($openingBalance + $cashIn - $cashOut);

        return response()->json([
            'company' => [
                'id' => $company->id,
                'name' => $company->name,
                'currency' => $company->currency ?: 'LKR',
            ],
            'filters' => [
                'from_date' => $fromDate,
                'to_date' => $toDate,
            ],
            'cash_account' => $cashAccount ? [
                'account_name' => (string) $cashAccount->account_name,
                'opening_balance' => $this->roundMoney((float) ($cashAccount->opening_balance ?? 0)),
                'current_balance' => $this->roundMoney((float) ($cashAccount->current_balance ?? 0)),
            ] : null,
            'summary' => [
                'opening_balance' => $openingBalance,
                'cash_received' => $this->roundMoney($cashIn),
                'cash_paid' => $this->roundMoney($cashOut),
                'net_movement' => $this->roundMoney($cashIn - $cashOut),
                'closing_balance' => $closingBalance,
            ],
            'lines' => $lines,
        ]);
    }

    public function collectorWalletDepositsReport(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'from_date' => ['nullable', 'date'],
            'to_date' => ['nullable', 'date'],
            'branch_id' => ['nullable', 'integer', 'exists:companies,id'],
            'company_id' => ['nullable', 'integer', 'exists:companies,id'],
            'employee_id' => ['nullable', 'integer', 'exists:employees,id'],
        ]);

        $branchId = (int) ($validated['branch_id'] ?? $validated['company_id'] ?? 0);
        if ($branchId <= 0) {
            $branchId = (int) ($this->scopedBranchId($request) ?? 0);
        } elseif (!$this->isAdminUser($request->user())) {
            $scoped = (int) ($request->user()?->branch_id ?? 0);
            if ($scoped <= 0 || $scoped !== $branchId) {
                return response()->json(['message' => 'You do not have access to this branch.'], 403);
            }
        }

        if ($branchId <= 0) {
            return response()->json(['message' => 'Select a branch to view deposit transactions.'], 422);
        }

        $company = Company::query()->findOrFail($branchId);
        $fromDate = $validated['from_date'] ?? Carbon::today()->startOfMonth()->toDateString();
        $toDate = $validated['to_date'] ?? Carbon::today()->toDateString();

        $query = EmployeeWalletBankDeposit::query()
            ->with([
                'employee:id,employee_code,first_name,last_name',
                'bankAccount:id,company_id,account_type,account_name,bank_name,account_number',
            ])
            ->where('branch_id', $branchId)
            ->whereDate('deposit_date', '>=', $fromDate)
            ->whereDate('deposit_date', '<=', $toDate);

        if (!empty($validated['employee_id'])) {
            $query->where('employee_id', (int) $validated['employee_id']);
        }

        $rows = $query
            ->orderByDesc('deposit_date')
            ->orderByDesc('id')
            ->get()
            ->map(function (EmployeeWalletBankDeposit $row) {
                $employeeCode = trim((string) ($row->employee?->employee_code ?? ''));
                $employeeName = trim((string) ($row->employee?->first_name ?? '') . ' ' . (string) ($row->employee?->last_name ?? ''));
                $bankLabel = trim((string) ($row->bankAccount?->account_name ?? ''));
                if ($bankLabel === '') {
                    $bankLabel = trim((string) ($row->bankAccount?->bank_name ?? ''));
                }

                return [
                    'id' => (int) $row->id,
                    'deposit_date' => (string) ($row->deposit_date ?? ''),
                    'amount' => $this->roundMoney((float) ($row->amount ?? 0)),
                    'employee_id' => (int) ($row->employee_id ?? 0),
                    'employee_code' => $employeeCode,
                    'employee_name' => $employeeName,
                    'bank_account_id' => (int) ($row->bank_account_id ?? 0),
                    'bank_account_name' => $bankLabel,
                    'bank_name' => (string) ($row->bankAccount?->bank_name ?? ''),
                    'account_number' => (string) ($row->bankAccount?->account_number ?? ''),
                    'account_type' => (string) ($row->bankAccount?->account_type ?? ''),
                    'note' => (string) ($row->note ?? ''),
                ];
            })
            ->values();

        $employees = $rows
            ->groupBy('employee_id')
            ->map(function ($group) {
                return [
                    'employee_id' => (int) ($group->first()['employee_id'] ?? 0),
                    'employee_code' => (string) ($group->first()['employee_code'] ?? ''),
                    'employee_name' => (string) ($group->first()['employee_name'] ?? ''),
                    'transactions' => $group->count(),
                    'total_amount' => $this->roundMoney((float) $group->sum('amount')),
                ];
            })
            ->sortByDesc('total_amount')
            ->values()
            ->all();

        return response()->json([
            'company' => [
                'id' => $company->id,
                'name' => $company->name,
                'currency' => $company->currency ?: 'LKR',
            ],
            'filters' => [
                'branch_id' => $branchId,
                'from_date' => $fromDate,
                'to_date' => $toDate,
                'employee_id' => isset($validated['employee_id']) ? (int) $validated['employee_id'] : null,
            ],
            'summary' => [
                'transaction_count' => $rows->count(),
                'employee_count' => count($employees),
                'total_amount' => $this->roundMoney((float) $rows->sum('amount')),
            ],
            'employee_totals' => $employees,
            'rows' => $rows,
        ]);
    }

    public function teamMemberWalletsReport(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'branch_id' => ['nullable', 'integer', 'exists:companies,id'],
            'company_id' => ['nullable', 'integer', 'exists:companies,id'],
            'manager_employee_id' => ['nullable', 'integer', 'exists:employees,id'],
            'wallet_status' => ['nullable', 'string', 'max:30'],
            'q' => ['nullable', 'string', 'max:120'],
        ]);

        $branchId = (int) ($validated['branch_id'] ?? $validated['company_id'] ?? 0);
        if ($branchId <= 0) {
            $branchId = (int) ($this->scopedBranchId($request) ?? 0);
        } elseif (!$this->isAdminUser($request->user())) {
            $scoped = (int) ($request->user()?->branch_id ?? 0);
            if ($scoped <= 0 || $scoped !== $branchId) {
                return response()->json(['message' => 'You do not have access to this branch.'], 403);
            }
        }

        if ($branchId <= 0) {
            return response()->json(['message' => 'Select a branch to view team wallets.'], 422);
        }

        $company = Company::query()->findOrFail($branchId);
        $isAdmin = $this->isAdminUser($request->user());
        $actorEmployeeId = (int) ($request->user()?->employee_id ?? 0);
        $requestedManagerId = (int) ($validated['manager_employee_id'] ?? 0);
        $search = mb_strtolower(trim((string) ($validated['q'] ?? '')));
        $walletStatusFilter = mb_strtolower(trim((string) ($validated['wallet_status'] ?? 'all')));
        if ($walletStatusFilter === '') {
            $walletStatusFilter = 'all';
        }

        $employees = Employee::query()
            ->with([
                'wallet:id,employee_id,wallet_no,opening_balance,current_balance,status',
                'designation:id,name',
            ])
            ->where('branch_id', $branchId)
            ->orderBy('first_name')
            ->orderBy('last_name')
            ->get([
                'id',
                'branch_id',
                'employee_code',
                'first_name',
                'last_name',
                'email',
                'designation_id',
                'reporting_person',
                'status',
            ]);

        /** @var array<int, Employee> $employeesById */
        $employeesById = [];
        /** @var array<string, Employee> $employeesByEmail */
        $employeesByEmail = [];
        /** @var array<string, Employee> $employeesByCode */
        $employeesByCode = [];
        /** @var array<string, Employee> $employeesByFullName */
        $employeesByFullName = [];

        foreach ($employees as $employee) {
            $employeeId = (int) ($employee->id ?? 0);
            if ($employeeId <= 0) {
                continue;
            }

            $employeesById[$employeeId] = $employee;

            $email = mb_strtolower(trim((string) ($employee->email ?? '')));
            if ($email !== '') {
                $employeesByEmail[$email] = $employee;
            }

            $code = mb_strtolower(trim((string) ($employee->employee_code ?? '')));
            if ($code !== '') {
                $employeesByCode[$code] = $employee;
            }

            $fullName = mb_strtolower(trim((string) ($employee->first_name ?? '') . ' ' . (string) ($employee->last_name ?? '')));
            if ($fullName !== '') {
                $employeesByFullName[$fullName] = $employee;
            }
        }

        $resolveManager = function (string $rawValue) use ($employeesById, $employeesByEmail, $employeesByCode, $employeesByFullName): ?Employee {
            $value = trim($rawValue);
            if ($value === '') {
                return null;
            }

            if (ctype_digit($value)) {
                $candidate = $employeesById[(int) $value] ?? null;
                if ($candidate instanceof Employee) {
                    return $candidate;
                }
            }

            $normalized = mb_strtolower($value);

            $emailCandidate = $employeesByEmail[$normalized] ?? null;
            if ($emailCandidate instanceof Employee) {
                return $emailCandidate;
            }

            $codeCandidate = $employeesByCode[$normalized] ?? null;
            if ($codeCandidate instanceof Employee) {
                return $codeCandidate;
            }

            $nameCandidate = $employeesByFullName[$normalized] ?? null;
            if ($nameCandidate instanceof Employee) {
                return $nameCandidate;
            }

            return null;
        };

        $managerCounts = [];
        $rows = [];

        foreach ($employees as $employee) {
            $managerEmployee = $resolveManager((string) ($employee->reporting_person ?? ''));
            $managerEmployeeId = (int) ($managerEmployee?->id ?? 0);

            if ($managerEmployeeId > 0) {
                $managerCounts[$managerEmployeeId] = (int) ($managerCounts[$managerEmployeeId] ?? 0) + 1;
            }

            if (!$isAdmin) {
                if ($actorEmployeeId <= 0) {
                    continue;
                }

                if ($managerEmployeeId !== $actorEmployeeId) {
                    continue;
                }
            }

            if ($requestedManagerId > 0 && $managerEmployeeId !== $requestedManagerId) {
                continue;
            }

            $wallet = $employee->wallet;
            $walletStatus = mb_strtolower(trim((string) ($wallet?->status ?? '')));
            $walletStatus = $walletStatus !== '' ? $walletStatus : 'no_wallet';

            if ($walletStatusFilter !== 'all' && $walletStatusFilter !== $walletStatus) {
                continue;
            }

            $employeeName = trim((string) ($employee->first_name ?? '') . ' ' . (string) ($employee->last_name ?? ''));
            $managerName = trim((string) ($managerEmployee?->first_name ?? '') . ' ' . (string) ($managerEmployee?->last_name ?? ''));
            $designationName = trim((string) ($employee->designation?->name ?? ''));
            $searchText = mb_strtolower(implode(' ', [
                (string) ($employee->employee_code ?? ''),
                $employeeName,
                (string) ($employee->email ?? ''),
                $designationName,
                (string) ($wallet?->wallet_no ?? ''),
                $managerName,
            ]));

            if ($search !== '' && !str_contains($searchText, $search)) {
                continue;
            }

            $rows[] = [
                'employee_id' => (int) $employee->id,
                'employee_code' => (string) ($employee->employee_code ?? ''),
                'employee_name' => $employeeName,
                'employee_email' => (string) ($employee->email ?? ''),
                'employee_status' => (string) ($employee->status ?? ''),
                'designation' => $designationName,
                'reporting_person' => (string) ($employee->reporting_person ?? ''),
                'manager_employee_id' => $managerEmployeeId > 0 ? $managerEmployeeId : null,
                'manager_employee_code' => (string) ($managerEmployee?->employee_code ?? ''),
                'manager_name' => $managerName,
                'wallet_id' => (int) ($wallet?->id ?? 0),
                'wallet_no' => (string) ($wallet?->wallet_no ?? ''),
                'wallet_status' => $walletStatus,
                'opening_balance' => $this->roundMoney((float) ($wallet?->opening_balance ?? 0)),
                'current_balance' => $this->roundMoney((float) ($wallet?->current_balance ?? 0)),
            ];
        }

        usort($rows, static function (array $a, array $b): int {
            $balanceCompare = ((float) ($b['current_balance'] ?? 0)) <=> ((float) ($a['current_balance'] ?? 0));
            if ($balanceCompare !== 0) {
                return $balanceCompare;
            }

            return strcmp((string) ($a['employee_name'] ?? ''), (string) ($b['employee_name'] ?? ''));
        });

        $managerOptions = [];
        foreach ($managerCounts as $managerId => $directReports) {
            if ($managerId <= 0 || !isset($employeesById[$managerId])) {
                continue;
            }

            $manager = $employeesById[$managerId];
            $managerName = trim((string) ($manager->first_name ?? '') . ' ' . (string) ($manager->last_name ?? ''));
            if ($managerName === '') {
                $managerName = 'Employee #' . $managerId;
            }

            $managerOptions[] = [
                'employee_id' => $managerId,
                'employee_code' => (string) ($manager->employee_code ?? ''),
                'name' => $managerName,
                'direct_reports' => (int) $directReports,
            ];
        }

        usort($managerOptions, static function (array $a, array $b): int {
            return strcmp((string) ($a['name'] ?? ''), (string) ($b['name'] ?? ''));
        });

        if (!$isAdmin) {
            if ($actorEmployeeId <= 0) {
                return response()->json(['message' => 'No employee profile linked to this account.'], 422);
            }

            $managerOptions = array_values(array_filter(
                $managerOptions,
                static fn (array $row): bool => (int) ($row['employee_id'] ?? 0) === $actorEmployeeId
            ));

            if ($requestedManagerId > 0 && $requestedManagerId !== $actorEmployeeId) {
                return response()->json(['message' => 'You can only view your own team wallet balances.'], 403);
            }
        }

        $totalCurrent = array_sum(array_map(static fn (array $row): float => (float) ($row['current_balance'] ?? 0), $rows));
        $totalOpening = array_sum(array_map(static fn (array $row): float => (float) ($row['opening_balance'] ?? 0), $rows));
        $walletHolders = count(array_filter($rows, static fn (array $row): bool => (int) ($row['wallet_id'] ?? 0) > 0));
        $noWalletCount = count($rows) - $walletHolders;

        return response()->json([
            'company' => [
                'id' => $company->id,
                'name' => $company->name,
                'currency' => $company->currency ?: 'LKR',
            ],
            'filters' => [
                'branch_id' => $branchId,
                'manager_employee_id' => $requestedManagerId > 0 ? $requestedManagerId : null,
                'wallet_status' => $walletStatusFilter,
                'q' => $search,
            ],
            'scope' => [
                'is_admin' => $isAdmin,
                'actor_employee_id' => $actorEmployeeId > 0 ? $actorEmployeeId : null,
            ],
            'summary' => [
                'team_members' => count($rows),
                'wallet_holders' => $walletHolders,
                'no_wallet_members' => $noWalletCount,
                'total_opening_balance' => $this->roundMoney((float) $totalOpening),
                'total_current_balance' => $this->roundMoney((float) $totalCurrent),
            ],
            'manager_options' => $managerOptions,
            'rows' => $rows,
        ]);
    }

    public function activeMembersReport(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'branch_id' => ['nullable', 'integer', 'exists:companies,id'],
            'company_id' => ['nullable', 'integer', 'exists:companies,id'],
            'status' => ['nullable', 'string', 'in:all,approved,released'],
            'officer' => ['nullable', 'string', 'max:150'],
        ]);

        $branchId = (int) ($validated['branch_id'] ?? $validated['company_id'] ?? 0);
        if ($branchId <= 0) {
            $branchId = (int) ($this->scopedBranchId($request) ?? 0);
        } elseif (!$this->isAdminUser($request->user())) {
            $scoped = (int) ($request->user()?->branch_id ?? 0);
            if ($scoped <= 0 || $scoped !== $branchId) {
                return response()->json(['message' => 'You do not have access to this branch.'], 403);
            }
        }

        if ($branchId <= 0 && $this->isAdminUser($request->user())) {
            // Admins without explicit branch scope can default to the first available company branch.
            $branchId = (int) (Company::query()->orderBy('id')->value('id') ?? 0);
        }

        if ($branchId <= 0) {
            return response()->json(['message' => 'Select a branch to view active members.'], 422);
        }

        $company = Company::query()->findOrFail($branchId);
        $statusFilter = strtolower(trim((string) ($validated['status'] ?? 'all')));
        $officerFilter = strtolower(trim((string) ($validated['officer'] ?? '')));

        $collectionSums = DB::table('mf_loan_collections')
            ->whereNull('deleted_at')
            ->selectRaw('mf_loan_request_id, ROUND(COALESCE(SUM(collected_amount), 0), 2) as collected_amount')
            ->groupBy('mf_loan_request_id');

        $rows = DB::table('mf_loan_requests as loans')
            ->leftJoinSub($collectionSums, 'col', function ($join) {
                $join->on('col.mf_loan_request_id', '=', 'loans.id');
            })
            ->where('loans.branch_id', $branchId)
            ->whereIn('loans.status', ['approved', 'released'])
            ->when($statusFilter !== '' && $statusFilter !== 'all', fn ($query) => $query->whereRaw('LOWER(loans.status) = ?', [$statusFilter]))
            ->when($officerFilter !== '', fn ($query) => $query->whereRaw('LOWER(COALESCE(loans.field_officer, "")) = ?', [$officerFilter]))
            ->selectRaw('loans.id as loan_id')
            ->selectRaw('COALESCE(loans.customer_no, "-") as customer_no')
            ->selectRaw('COALESCE(loans.customer_name, "-") as customer_name')
            ->selectRaw('COALESCE(loans.nic, "-") as nic')
            ->selectRaw('COALESCE(loans.contact_no, "-") as contact_no')
            ->selectRaw('COALESCE(loans.field_officer, "Unassigned") as field_officer')
            ->selectRaw('COALESCE(loans.status, "-") as status')
            ->selectRaw('ROUND(COALESCE(loans.loan_amount, 0), 2) as loan_amount')
            ->selectRaw('ROUND(COALESCE(loans.refundable_amount, 0), 2) as refundable_amount')
            ->selectRaw('ROUND(COALESCE(col.collected_amount, 0), 2) as collected_amount')
            ->selectRaw('ROUND(CASE WHEN LOWER(COALESCE(loans.status, "")) IN ("released", "completed") THEN 0 ELSE GREATEST(COALESCE(loans.refundable_amount, 0) - COALESCE(col.collected_amount, 0), 0) END, 2) as pending_amount')
            ->selectRaw('DATE_FORMAT(loans.due_date, "%Y-%m-%d") as due_date')
            ->havingRaw('pending_amount > 0.009')
            ->orderByDesc('pending_amount')
            ->get()
            ->map(fn ($row) => [
                'loanId' => (int) ($row->loan_id ?? 0),
                'customerNo' => (string) ($row->customer_no ?? '-'),
                'customerName' => (string) ($row->customer_name ?? '-'),
                'nic' => (string) ($row->nic ?? '-'),
                'contact' => (string) ($row->contact_no ?? '-'),
                'fieldOfficer' => (string) ($row->field_officer ?? 'Unassigned'),
                'status' => (string) ($row->status ?? '-'),
                'loanAmount' => $this->roundMoney((float) ($row->loan_amount ?? 0)),
                'refundableAmount' => $this->roundMoney((float) ($row->refundable_amount ?? 0)),
                'collectedAmount' => $this->roundMoney((float) ($row->collected_amount ?? 0)),
                'pendingAmount' => $this->roundMoney((float) ($row->pending_amount ?? 0)),
                'dueDate' => (string) ($row->due_date ?? '-'),
            ])
            ->values();

        $summary = [
            'member_count' => $rows->count(),
            'loan_amount' => $this->roundMoney((float) $rows->sum('loanAmount')),
            'refundable' => $this->roundMoney((float) $rows->sum('refundableAmount')),
            'collected' => $this->roundMoney((float) $rows->sum('collectedAmount')),
            'pending' => $this->roundMoney((float) $rows->sum('pendingAmount')),
        ];

        return response()->json([
            'company' => [
                'id' => $company->id,
                'name' => $company->name,
                'currency' => $company->currency ?: 'LKR',
            ],
            'filters' => [
                'branch_id' => $branchId,
                'status' => $statusFilter,
                'officer' => $officerFilter !== '' ? $officerFilter : null,
            ],
            'summary' => $summary,
            'rows' => $rows,
        ]);
    }

    /** Customers who still owe and have NOT paid today (daily follow-up list). */
    public function notPaidCustomersReport(Request $request): JsonResponse
    {
        return $this->customerBalanceReport($request, true);
    }

    /** Every customer who still owes money, whether or not they paid today. */
    public function outstandingCustomersReport(Request $request): JsonResponse
    {
        return $this->customerBalanceReport($request, false);
    }

    private function customerBalanceReport(Request $request, bool $excludePaidToday): JsonResponse
    {
        $validated = $request->validate([
            'branch_id' => ['nullable', 'integer', 'exists:companies,id'],
            'company_id' => ['nullable', 'integer', 'exists:companies,id'],
            'status' => ['nullable', 'string', 'in:all,approved,released,completed'],
            'loan_scope' => ['nullable', 'string', 'in:all,route_loan,center_loan,direct_loan'],
            'officer' => ['nullable', 'string', 'max:150'],
            'q' => ['nullable', 'string', 'max:150'],
            // Payment period: one day (date) or a range (date_from + date_to). Default: today.
            'date' => ['nullable', 'date_format:Y-m-d'],
            'date_from' => ['nullable', 'date_format:Y-m-d'],
            'date_to' => ['nullable', 'date_format:Y-m-d'],
        ]);

        $branchId = (int) ($validated['branch_id'] ?? $validated['company_id'] ?? 0);
        if ($branchId <= 0) {
            $branchId = (int) ($this->scopedBranchId($request) ?? 0);
        } elseif (!$this->isAdminUser($request->user())) {
            $scoped = (int) ($request->user()?->branch_id ?? 0);
            if ($scoped <= 0 || $scoped !== $branchId) {
                return response()->json(['message' => 'You do not have access to this branch.'], 403);
            }
        }

        if ($branchId <= 0 && $this->isAdminUser($request->user())) {
            $branchId = (int) (Company::query()->orderBy('id')->value('id') ?? 0);
        }

        if ($branchId <= 0) {
            return response()->json(['message' => 'Select a branch to view unpaid customers.'], 422);
        }

        // Business date (Sri Lanka); the server runs in UTC.
        $today = Carbon::now((string) config('app.business_timezone', 'Asia/Colombo'))->toDateString();
        $periodFrom = $validated['date_from'] ?? $validated['date'] ?? $today;
        $periodTo = $validated['date_to'] ?? $validated['date'] ?? $periodFrom;
        if (!empty($validated['date_from']) && empty($validated['date_to'])) {
            $periodTo = $today;
        }
        if ($periodFrom > $periodTo) {
            return response()->json(['message' => 'The "From" date must be on or before the "To" date.'], 422);
        }
        if ($periodTo > $today) {
            return response()->json(['message' => 'The date cannot be after today (' . $today . ').'], 422);
        }

        $company = Company::query()->findOrFail($branchId);
        $statusFilter = strtolower(trim((string) ($validated['status'] ?? 'all')));
        $loanScopeFilter = strtolower(trim((string) ($validated['loan_scope'] ?? 'all')));
        $officerFilter = strtolower(trim((string) ($validated['officer'] ?? '')));
        $search = strtolower(trim((string) ($validated['q'] ?? '')));

        $collectionSums = DB::table('mf_loan_collections')
            ->whereNull('deleted_at')
            ->selectRaw('mf_loan_request_id, ROUND(COALESCE(SUM(collected_amount), 0), 2) as collected_amount, DATE_FORMAT(MAX(collection_date), "%Y-%m-%d") as last_paid_date')
            ->groupBy('mf_loan_request_id');

        // Paid in the chosen period (today by default).
        $todaySums = DB::table('mf_loan_collections')
            ->whereNull('deleted_at')
            ->selectRaw('mf_loan_request_id, ROUND(COALESCE(SUM(collected_amount), 0), 2) as paid_today_amount')
            ->whereDate('collection_date', '>=', $periodFrom)
            ->whereDate('collection_date', '<=', $periodTo)
            ->groupBy('mf_loan_request_id');

        $base = DB::table('mf_loan_requests as loans')
            ->leftJoinSub($collectionSums, 'col', function ($join) {
                $join->on('col.mf_loan_request_id', '=', 'loans.id');
            })
            ->leftJoinSub($todaySums, 'today_col', function ($join) {
                $join->on('today_col.mf_loan_request_id', '=', 'loans.id');
            })
            ->where('loans.branch_id', $branchId)
            ->whereIn('loans.status', ['approved', 'released', 'completed'])
            ->when($statusFilter !== '' && $statusFilter !== 'all', fn ($query) => $query->whereRaw('LOWER(loans.status) = ?', [$statusFilter]))
            ->when($loanScopeFilter !== '' && $loanScopeFilter !== 'all', fn ($query) => $query->whereRaw('LOWER(COALESCE(loans.loan_scope, "")) = ?', [$loanScopeFilter]))
            // Not-paid list: a loan that started after the period could not have been paid in it.
            ->when($excludePaidToday, fn ($query) => $query->whereRaw('DATE(COALESCE(loans.loan_request_date, loans.created_at)) <= ?', [$periodTo]))
            ->selectRaw('loans.id as loan_id')
            ->selectRaw('COALESCE(loans.loan_code, "") as loan_code')
            ->selectRaw('COALESCE(loans.loan_scope, "") as loan_scope')
            ->selectRaw('COALESCE(loans.customer_no, "-") as customer_no')
            ->selectRaw('COALESCE(loans.customer_name, "-") as customer_name')
            ->selectRaw('COALESCE(loans.field_officer, "Unassigned") as field_officer')
            ->selectRaw('COALESCE(loans.status, "-") as status')
            ->selectRaw('ROUND(COALESCE(loans.loan_amount, 0), 2) as loan_amount')
            ->selectRaw('ROUND(COALESCE(loans.refundable_amount, 0), 2) as refundable_amount')
            ->selectRaw('ROUND(COALESCE(col.collected_amount, 0), 2) as collected_amount')
            ->selectRaw('ROUND(COALESCE(today_col.paid_today_amount, 0), 2) as paid_today_amount')
            ->selectRaw('ROUND(CASE WHEN LOWER(COALESCE(loans.status, "")) IN ("released", "completed") THEN 0 ELSE GREATEST(COALESCE(loans.refundable_amount, 0) - COALESCE(col.collected_amount, 0), 0) END, 2) as outstanding_amount')
            // Arrears can never be more than what the customer still owes.
            ->selectRaw('ROUND(LEAST(GREATEST(COALESCE(loans.arrears_balance, 0), 0), CASE WHEN LOWER(COALESCE(loans.status, "")) IN ("released", "completed") THEN 0 ELSE GREATEST(COALESCE(loans.refundable_amount, 0) - COALESCE(col.collected_amount, 0), 0) END), 2) as arrears_amount')
            ->selectRaw('DATE_FORMAT(loans.due_date, "%Y-%m-%d") as due_date')
            ->selectRaw('DATE_FORMAT(loans.next_payment_date, "%Y-%m-%d") as next_payment_date')
            ->selectRaw('col.last_paid_date as last_paid_date');

        $rows = $base
            ->havingRaw('outstanding_amount > 0.009')
            ->when($excludePaidToday, fn ($query) => $query->havingRaw('paid_today_amount <= 0.009'))
            ->when($officerFilter !== '', fn ($query) => $query->whereRaw('LOWER(COALESCE(loans.field_officer, "")) = ?', [$officerFilter]))
            ->when($search !== '', function ($query) use ($search) {
                $like = '%' . $search . '%';
                $query->where(function ($nested) use ($like) {
                    $nested
                        ->whereRaw('LOWER(COALESCE(loans.loan_code, "")) LIKE ?', [$like])
                        ->orWhereRaw('LOWER(COALESCE(loans.customer_no, "")) LIKE ?', [$like])
                        ->orWhereRaw('LOWER(COALESCE(loans.customer_name, "")) LIKE ?', [$like])
                        ->orWhereRaw('LOWER(COALESCE(loans.field_officer, "")) LIKE ?', [$like]);
                });
            })
            ->orderByDesc('outstanding_amount')
            ->orderBy('due_date')
            ->get()
            ->map(fn ($row) => [
                'loanId' => (int) ($row->loan_id ?? 0),
                'loanCode' => trim((string) ($row->loan_code ?? '')) !== '' ? (string) $row->loan_code : ('LR-' . (int) ($row->loan_id ?? 0)),
                'loanScope' => strtolower(trim((string) ($row->loan_scope ?? ''))),
                'customerNo' => (string) ($row->customer_no ?? '-'),
                'customerName' => (string) ($row->customer_name ?? '-'),
                'fieldOfficer' => (string) ($row->field_officer ?? 'Unassigned'),
                'status' => (string) ($row->status ?? '-'),
                'loanAmount' => $this->roundMoney((float) ($row->loan_amount ?? 0)),
                'refundableAmount' => $this->roundMoney((float) ($row->refundable_amount ?? 0)),
                'collectedAmount' => $this->roundMoney((float) ($row->collected_amount ?? 0)),
                'paidTodayAmount' => $this->roundMoney((float) ($row->paid_today_amount ?? 0)),
                'outstandingAmount' => $this->roundMoney((float) ($row->outstanding_amount ?? 0)),
                'arrearsAmount' => $this->roundMoney((float) ($row->arrears_amount ?? 0)),
                'dueDate' => (string) ($row->due_date ?? '-'),
                'nextPaymentDate' => (string) ($row->next_payment_date ?? '-'),
                'lastPaidDate' => (string) ($row->last_paid_date ?? ''),
            ])
            ->values();

        $officerOptions = $rows
            ->pluck('fieldOfficer')
            ->map(fn ($name) => trim((string) $name) !== '' ? trim((string) $name) : 'Unassigned')
            ->unique()
            ->sort()
            ->values();

        $uniqueCustomers = $rows
            ->map(function (array $row) {
                $customerNo = strtolower(trim((string) ($row['customerNo'] ?? '')));
                if ($customerNo !== '' && $customerNo !== '-') {
                    return $customerNo;
                }

                $customerName = strtolower(trim((string) ($row['customerName'] ?? '')));
                return 'name:' . ($customerName !== '' ? $customerName : '-');
            })
            ->unique()
            ->count();

        return response()->json([
            'company' => [
                'id' => $company->id,
                'name' => $company->name,
                'currency' => $company->currency ?: 'LKR',
            ],
            'filters' => [
                'branch_id' => $branchId,
                'status' => $statusFilter,
                'loan_scope' => $loanScopeFilter !== '' ? $loanScopeFilter : 'all',
                'officer' => $officerFilter !== '' ? $officerFilter : null,
                'q' => $search !== '' ? $search : null,
                'date' => $today,
                'date_from' => $periodFrom,
                'date_to' => $periodTo,
            ],
            'summary' => [
                'customers' => $uniqueCustomers,
                'loan_accounts' => $rows->count(),
                'loan_amount' => $this->roundMoney((float) $rows->sum('loanAmount')),
                'refundable' => $this->roundMoney((float) $rows->sum('refundableAmount')),
                'collected' => $this->roundMoney((float) $rows->sum('collectedAmount')),
                'outstanding' => $this->roundMoney((float) $rows->sum('outstandingAmount')),
                'arrears' => $this->roundMoney((float) $rows->sum('arrearsAmount')),
            ],
            'officer_options' => $officerOptions,
            'rows' => $rows,
        ]);
    }

    public function smsCommunicationReport(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'branch_id' => ['nullable', 'integer', 'exists:companies,id'],
            'company_id' => ['nullable', 'integer', 'exists:companies,id'],
            'status' => ['nullable', 'string', 'in:all,sent,failed'],
            'module' => ['nullable', 'string', 'max:80'],
            'phone' => ['nullable', 'string', 'max:30'],
            'q' => ['nullable', 'string', 'max:150'],
            'from_date' => ['nullable', 'date'],
            'to_date' => ['nullable', 'date'],
            'limit' => ['nullable', 'integer', 'min:10', 'max:1000'],
        ]);

        if (!Schema::hasTable('sms_message_logs')) {
            return response()->json([
                'filters' => [
                    'status' => 'all',
                    'module' => null,
                    'phone' => null,
                    'q' => null,
                    'from_date' => null,
                    'to_date' => null,
                ],
                'summary' => [
                    'total' => 0,
                    'sent' => 0,
                    'failed' => 0,
                    'success_rate' => 0,
                ],
                'module_options' => [],
                'rows' => [],
            ]);
        }

        $statusFilter = strtolower(trim((string) ($validated['status'] ?? 'all')));
        $moduleFilter = trim((string) ($validated['module'] ?? ''));
        $phoneFilter = trim((string) ($validated['phone'] ?? ''));
        $keyword = trim((string) ($validated['q'] ?? ''));
        $fromDate = $validated['from_date'] ?? Carbon::today()->subDays(30)->toDateString();
        $toDate = $validated['to_date'] ?? Carbon::today()->toDateString();
        $limit = (int) ($validated['limit'] ?? 300);

        $isAdmin = $this->isAdminUser($request->user());
        $branchId = null;
        if ($isAdmin) {
            $requestedBranch = (int) ($validated['branch_id'] ?? $validated['company_id'] ?? 0);
            $branchId = $requestedBranch > 0 ? $requestedBranch : null;
        } else {
            $scoped = (int) ($this->scopedBranchId($request) ?? 0);
            if ($scoped <= 0) {
                return response()->json(['message' => 'Select a branch to view SMS records.'], 422);
            }
            $branchId = $scoped;
        }

        $base = DB::table('sms_message_logs as logs')
            ->when($branchId !== null, fn ($query) => $query->where('logs.branch_id', '=', (int) $branchId))
            ->when($statusFilter !== '' && $statusFilter !== 'all', fn ($query) => $query->whereRaw('LOWER(COALESCE(logs.status, "")) = ?', [$statusFilter]))
            ->when($moduleFilter !== '', fn ($query) => $query->whereRaw('LOWER(COALESCE(logs.module, "")) = ?', [strtolower($moduleFilter)]))
            ->when($phoneFilter !== '', fn ($query) => $query->whereRaw('COALESCE(logs.phone, "") LIKE ?', ['%' . $phoneFilter . '%']))
            ->when($keyword !== '', function ($query) use ($keyword) {
                $like = '%' . strtolower($keyword) . '%';
                $query->where(function ($nested) use ($like) {
                    $nested
                        ->whereRaw('LOWER(COALESCE(logs.reference, "")) LIKE ?', [$like])
                        ->orWhereRaw('LOWER(COALESCE(logs.customer_name, "")) LIKE ?', [$like])
                        ->orWhereRaw('LOWER(COALESCE(logs.phone, "")) LIKE ?', [$like])
                        ->orWhereRaw('LOWER(COALESCE(logs.message, "")) LIKE ?', [$like])
                        ->orWhereRaw('LOWER(COALESCE(logs.error_message, "")) LIKE ?', [$like]);
                });
            })
            ->whereDate(DB::raw('COALESCE(logs.sent_at, logs.created_at)'), '>=', $fromDate)
            ->whereDate(DB::raw('COALESCE(logs.sent_at, logs.created_at)'), '<=', $toDate);

        $total = (clone $base)->count();
        $sent = (clone $base)->whereRaw('LOWER(COALESCE(logs.status, "")) = ?', ['sent'])->count();
        $failed = (clone $base)->whereRaw('LOWER(COALESCE(logs.status, "")) = ?', ['failed'])->count();

        $rows = (clone $base)
            ->selectRaw('logs.id')
            ->selectRaw('logs.branch_id')
            ->selectRaw('logs.user_id')
            ->selectRaw('COALESCE(logs.module, "General") as module')
            ->selectRaw('COALESCE(logs.reference, "") as reference')
            ->selectRaw('COALESCE(logs.customer_name, "") as customer_name')
            ->selectRaw('COALESCE(logs.phone, "") as phone')
            ->selectRaw('COALESCE(logs.message, "") as message')
            ->selectRaw('COALESCE(logs.status, "failed") as status')
            ->selectRaw('COALESCE(logs.error_message, "") as error_message')
            ->selectRaw('logs.provider_status_code')
            ->selectRaw('COALESCE(logs.provider_response, "") as provider_response')
            ->selectRaw('COALESCE(logs.sent_at, logs.created_at) as sent_at')
            ->orderByDesc(DB::raw('COALESCE(logs.sent_at, logs.created_at)'))
            ->orderByDesc('logs.id')
            ->limit($limit)
            ->get()
            ->map(function ($row) {
                return [
                    'id' => (int) ($row->id ?? 0),
                    'branchId' => isset($row->branch_id) ? (int) $row->branch_id : null,
                    'userId' => isset($row->user_id) ? (int) $row->user_id : null,
                    'module' => (string) ($row->module ?? 'General'),
                    'reference' => (string) ($row->reference ?? ''),
                    'customerName' => (string) ($row->customer_name ?? ''),
                    'phone' => (string) ($row->phone ?? ''),
                    'message' => (string) ($row->message ?? ''),
                    'status' => strtolower((string) ($row->status ?? 'failed')),
                    'errorMessage' => (string) ($row->error_message ?? ''),
                    'providerStatusCode' => isset($row->provider_status_code) ? (int) $row->provider_status_code : null,
                    'providerResponse' => (string) ($row->provider_response ?? ''),
                    'sentAt' => $row->sent_at ? Carbon::parse((string) $row->sent_at)->toDateTimeString() : null,
                ];
            })
            ->values();

        $moduleOptions = DB::table('sms_message_logs')
            ->when($branchId !== null, fn ($query) => $query->where('branch_id', '=', (int) $branchId))
            ->selectRaw('COALESCE(module, "General") as module')
            ->groupBy('module')
            ->orderBy('module')
            ->pluck('module')
            ->filter(fn ($value) => trim((string) $value) !== '')
            ->values();

        return response()->json([
            'filters' => [
                'branch_id' => $branchId,
                'status' => $statusFilter,
                'module' => $moduleFilter !== '' ? $moduleFilter : null,
                'phone' => $phoneFilter !== '' ? $phoneFilter : null,
                'q' => $keyword !== '' ? $keyword : null,
                'from_date' => $fromDate,
                'to_date' => $toDate,
                'limit' => $limit,
            ],
            'summary' => [
                'total' => $total,
                'sent' => $sent,
                'failed' => $failed,
                'success_rate' => $total > 0 ? $this->roundMoney(($sent / $total) * 100) : 0,
            ],
            'module_options' => $moduleOptions,
            'rows' => $rows,
        ]);
    }

    public function teamMemberWalletTransactions(Request $request, Employee $employee): JsonResponse
    {
        $validated = $request->validate([
            'branch_id' => ['nullable', 'integer', 'exists:companies,id'],
            'company_id' => ['nullable', 'integer', 'exists:companies,id'],
            'limit' => ['nullable', 'integer', 'min:1', 'max:50'],
        ]);

        $branchId = (int) ($validated['branch_id'] ?? $validated['company_id'] ?? 0);
        if ($branchId <= 0) {
            $branchId = (int) ($this->scopedBranchId($request) ?? 0);
        } elseif (!$this->isAdminUser($request->user())) {
            $scoped = (int) ($request->user()?->branch_id ?? 0);
            if ($scoped <= 0 || $scoped !== $branchId) {
                return response()->json(['message' => 'You do not have access to this branch.'], 403);
            }
        }

        if ($branchId <= 0) {
            return response()->json(['message' => 'Select a branch to view wallet transactions.'], 422);
        }

        if ((int) ($employee->branch_id ?? 0) !== $branchId) {
            return response()->json(['message' => 'Employee does not belong to the selected branch.'], 403);
        }

        $isAdmin = $this->isAdminUser($request->user());
        $actorEmployeeId = (int) ($request->user()?->employee_id ?? 0);

        if (!$isAdmin) {
            if ($actorEmployeeId <= 0) {
                return response()->json(['message' => 'No employee profile linked to this account.'], 422);
            }

            $reportingPerson = mb_strtolower(trim((string) ($employee->reporting_person ?? '')));
            $actorEmployee = Employee::query()->find($actorEmployeeId);
            $actorCode = mb_strtolower(trim((string) ($actorEmployee?->employee_code ?? '')));
            $actorEmail = mb_strtolower(trim((string) ($actorEmployee?->email ?? '')));
            $actorName = mb_strtolower(trim((string) ($actorEmployee?->first_name ?? '') . ' ' . (string) ($actorEmployee?->last_name ?? '')));

            $canAccess = false;
            if ($reportingPerson !== '') {
                if ($reportingPerson === (string) $actorEmployeeId) {
                    $canAccess = true;
                }
                if (!$canAccess && $actorCode !== '' && $reportingPerson === $actorCode) {
                    $canAccess = true;
                }
                if (!$canAccess && $actorEmail !== '' && $reportingPerson === $actorEmail) {
                    $canAccess = true;
                }
                if (!$canAccess && $actorName !== '' && $reportingPerson === $actorName) {
                    $canAccess = true;
                }
            }

            if (!$canAccess) {
                return response()->json(['message' => 'You can only view transactions for your own team members.'], 403);
            }
        }

        $limit = (int) ($validated['limit'] ?? 10);
        $company = Company::query()->findOrFail($branchId);

        $wallet = $employee->wallet()
            ->first(['id', 'employee_id', 'wallet_no', 'opening_balance', 'current_balance', 'status']);

        if (!$wallet) {
            return response()->json([
                'company' => [
                    'id' => $company->id,
                    'name' => $company->name,
                    'currency' => $company->currency ?: 'LKR',
                ],
                'employee' => [
                    'id' => (int) $employee->id,
                    'employee_code' => (string) ($employee->employee_code ?? ''),
                    'name' => trim((string) ($employee->first_name ?? '') . ' ' . (string) ($employee->last_name ?? '')),
                ],
                'wallet' => null,
                'summary' => [
                    'deposit_count' => 0,
                    'handover_count' => 0,
                    'total_deposit_amount' => 0,
                    'total_handover_amount' => 0,
                ],
                'recent_deposits' => [],
                'recent_handovers' => [],
            ]);
        }

        $recentDeposits = EmployeeWalletBankDeposit::query()
            ->with('bankAccount:id,account_name,bank_name,account_type,account_number')
            ->where('employee_wallet_id', (int) $wallet->id)
            ->orderByDesc('deposit_date')
            ->orderByDesc('id')
            ->limit($limit)
            ->get()
            ->map(fn (EmployeeWalletBankDeposit $row): array => [
                'id' => (int) $row->id,
                'deposit_date' => (string) ($row->deposit_date ?? ''),
                'amount' => $this->roundMoney((float) ($row->amount ?? 0)),
                'status' => (string) ($row->status ?? ''),
                'note' => (string) ($row->note ?? ''),
                'bank_account_name' => (string) ($row->bankAccount?->account_name ?? ''),
                'bank_name' => (string) ($row->bankAccount?->bank_name ?? ''),
                'account_type' => (string) ($row->bankAccount?->account_type ?? ''),
            ])
            ->values();

        $recentHandovers = EmployeeWalletCashHandover::query()
            ->with([
                'cashAccount:id,account_name,bank_name,account_type,account_number',
                'managerEmployee:id,employee_code,first_name,last_name',
            ])
            ->where('employee_wallet_id', (int) $wallet->id)
            ->orderByDesc('handover_date')
            ->orderByDesc('id')
            ->limit($limit)
            ->get()
            ->map(fn (EmployeeWalletCashHandover $row): array => [
                'id' => (int) $row->id,
                'handover_date' => (string) ($row->handover_date ?? ''),
                'amount' => $this->roundMoney((float) ($row->amount ?? 0)),
                'status' => (string) ($row->status ?? ''),
                'received_by' => (string) ($row->received_by ?? ''),
                'note' => (string) ($row->note ?? ''),
                'cash_account_name' => (string) ($row->cashAccount?->account_name ?? ''),
                'cash_account_type' => (string) ($row->cashAccount?->account_type ?? ''),
                'manager_name' => trim((string) ($row->managerEmployee?->first_name ?? '') . ' ' . (string) ($row->managerEmployee?->last_name ?? '')),
                'manager_employee_code' => (string) ($row->managerEmployee?->employee_code ?? ''),
            ])
            ->values();

        $depositCount = (int) EmployeeWalletBankDeposit::query()
            ->where('employee_wallet_id', (int) $wallet->id)
            ->count();

        $handoverCount = (int) EmployeeWalletCashHandover::query()
            ->where('employee_wallet_id', (int) $wallet->id)
            ->count();

        $totalDepositAmount = (float) EmployeeWalletBankDeposit::query()
            ->where('employee_wallet_id', (int) $wallet->id)
            ->sum('amount');

        $totalHandoverAmount = (float) EmployeeWalletCashHandover::query()
            ->where('employee_wallet_id', (int) $wallet->id)
            ->sum('amount');

        return response()->json([
            'company' => [
                'id' => $company->id,
                'name' => $company->name,
                'currency' => $company->currency ?: 'LKR',
            ],
            'employee' => [
                'id' => (int) $employee->id,
                'employee_code' => (string) ($employee->employee_code ?? ''),
                'name' => trim((string) ($employee->first_name ?? '') . ' ' . (string) ($employee->last_name ?? '')),
            ],
            'wallet' => [
                'id' => (int) $wallet->id,
                'wallet_no' => (string) ($wallet->wallet_no ?? ''),
                'status' => (string) ($wallet->status ?? ''),
                'opening_balance' => $this->roundMoney((float) ($wallet->opening_balance ?? 0)),
                'current_balance' => $this->roundMoney((float) ($wallet->current_balance ?? 0)),
            ],
            'summary' => [
                'deposit_count' => $depositCount,
                'handover_count' => $handoverCount,
                'total_deposit_amount' => $this->roundMoney($totalDepositAmount),
                'total_handover_amount' => $this->roundMoney($totalHandoverAmount),
            ],
            'recent_deposits' => $recentDeposits,
            'recent_handovers' => $recentHandovers,
        ]);
    }

    /**
     * @param  array<int, mixed>  $arguments
     */
    private function invokePrivate(object $object, string $method, array $arguments = []): mixed
    {
        $reflection = new \ReflectionMethod($object, $method);
        $reflection->setAccessible(true);

        return $reflection->invoke($object, ...$arguments);
    }
}
