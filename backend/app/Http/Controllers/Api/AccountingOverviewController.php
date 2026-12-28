<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\AccountingExpense;
use App\Models\Company;
use App\Models\CompanyAccount;
use App\Models\EmployeeWalletBankDeposit;
use App\Models\EmployeeWalletCashHandover;
use App\Models\Finance;
use App\Models\FinanceCollection;
use App\Models\LoanRequest;
use App\Models\LoanRequestCollection;
use App\Models\MicrofinanceLoanRequest;
use App\Models\Mortgage;
use App\Models\MortgagePayment;
use App\Models\SavingsAccount;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class AccountingOverviewController extends Controller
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

    private function sumIncomeForRange(int $branchId, ?string $fromDate, ?string $toDate): array
    {
        $financeCollections = FinanceCollection::query()
            ->join('finances', 'finances.id', '=', 'finance_collections.finance_id')
            ->where('finances.branch_id', $branchId);

        if ($fromDate) {
            $financeCollections->whereDate('finance_collections.payment_date', '>=', $fromDate);
        }
        if ($toDate) {
            $financeCollections->whereDate('finance_collections.payment_date', '<=', $toDate);
        }

        $financeInterest = (float) (clone $financeCollections)->sum('finance_collections.interest_paid');
        $financeRefund = (float) (clone $financeCollections)->sum('finance_collections.refund_amount');
        $financeOther = (float) (clone $financeCollections)->selectRaw(
            'COALESCE(SUM(GREATEST(finance_collections.payment_amount - finance_collections.interest_paid - finance_collections.principal_paid, 0)), 0) as total'
        )->value('total');

        $mfCollections = DB::table('mf_loan_collections')
            ->join('mf_loan_requests', 'mf_loan_requests.id', '=', 'mf_loan_collections.mf_loan_request_id')
            ->whereNull('mf_loan_collections.deleted_at') // deleted payments are not income
            ->where('mf_loan_requests.branch_id', $branchId);

        if ($fromDate) {
            $mfCollections->whereDate('mf_loan_collections.collection_date', '>=', $fromDate);
        }
        if ($toDate) {
            $mfCollections->whereDate('mf_loan_collections.collection_date', '<=', $toDate);
        }

        $mfInterest = (float) (clone $mfCollections)->sum('mf_loan_collections.interest_amount');
        $mfPenalty = (float) (clone $mfCollections)->sum('mf_loan_collections.penalty_amount');

        $mortgagePayments = MortgagePayment::query()
            ->where('branch_id', $branchId);

        if ($fromDate) {
            $mortgagePayments->whereDate('paid_date', '>=', $fromDate);
        }
        if ($toDate) {
            $mortgagePayments->whereDate('paid_date', '<=', $toDate);
        }

        // profit_amount is the same money as interest_amount (it is not extra income): count it once.
        $mortgageInterest = (float) (clone $mortgagePayments)->sum('interest_amount');

        $instantCollections = LoanRequestCollection::query()
            ->join('loan_requests', 'loan_requests.id', '=', 'loan_request_collections.loan_request_id')
            ->where('loan_requests.branch_id', $branchId);

        if ($fromDate) {
            $instantCollections->whereDate('loan_request_collections.collection_date', '>=', $fromDate);
        }
        if ($toDate) {
            $instantCollections->whereDate('loan_request_collections.collection_date', '<=', $toDate);
        }

        $instantInterest = (float) (clone $instantCollections)->selectRaw(
            'COALESCE(SUM(loan_request_collections.collected_amount * CASE WHEN loan_requests.total_payable > 0 '
            . 'THEN GREATEST(loan_requests.total_payable - loan_requests.principal, 0) / loan_requests.total_payable '
            . 'ELSE 0 END), 0) as total'
        )->value('total');

        $mfProcessing = MicrofinanceLoanRequest::query()
            ->where('branch_id', $branchId)
            ->where('status', 'released');

        if ($fromDate) {
            $mfProcessing->whereDate('loan_request_date', '>=', $fromDate);
        }
        if ($toDate) {
            $mfProcessing->whereDate('loan_request_date', '<=', $toDate);
        }

        $mfProcessingTotal = (float) (clone $mfProcessing)->selectRaw(
            'COALESCE(SUM(COALESCE(document_charges, 0) + COALESCE(stamp_charges, 0) + COALESCE(insurance_charges, 0)), 0) as total'
        )->value('total');

        $mortgageProcessing = Mortgage::query()
            ->where('branch_id', $branchId)
            ->whereIn('status', ['approved', 'active', 'released']);

        if ($fromDate) {
            $mortgageProcessing->whereDate('approved_at', '>=', $fromDate);
        }
        if ($toDate) {
            $mortgageProcessing->whereDate('approved_at', '<=', $toDate);
        }

        $mortgageProcessingTotal = (float) (clone $mortgageProcessing)->selectRaw(
            'COALESCE(SUM(COALESCE(processing_fee, 0) + COALESCE(insurance_fee, 0)), 0) as total'
        )->value('total');

        $interestIncome = $financeInterest + $mfInterest + $mortgageInterest + $instantInterest;
        $processingFees = $mfProcessingTotal + $mortgageProcessingTotal;
        $penaltyIncome = $mfPenalty;
        $otherIncome = max(0, $financeOther);

        return [
            'interest_income' => $this->roundMoney($interestIncome),
            'processing_fees' => $this->roundMoney($processingFees),
            'penalty_income' => $this->roundMoney($penaltyIncome),
            'other_income' => $this->roundMoney($otherIncome),
            'total_income' => $this->roundMoney($interestIncome + $processingFees + $penaltyIncome + $otherIncome),
            'refund_expenses' => $this->roundMoney($financeRefund),
        ];
    }

    private function sumManualExpensesForRange(int $branchId, ?string $fromDate, ?string $toDate): array
    {
        $query = AccountingExpense::query()->where('company_id', $branchId);

        if ($fromDate) {
            $query->whereDate('expense_date', '>=', $fromDate);
        }
        if ($toDate) {
            $query->whereDate('expense_date', '<=', $toDate);
        }

        $salaries = (float) (clone $query)->where('category', AccountingExpense::CATEGORY_SALARIES)->sum('amount');
        $office = (float) (clone $query)->whereIn('category', [
            AccountingExpense::CATEGORY_RENT,
            AccountingExpense::CATEGORY_UTILITIES,
            AccountingExpense::CATEGORY_OFFICE_SUPPLIES,
            AccountingExpense::CATEGORY_MAINTENANCE,
            AccountingExpense::CATEGORY_OTHER,
        ])->sum('amount');
        $fuel = (float) (clone $query)->where('category', AccountingExpense::CATEGORY_TRANSPORT)->sum('amount');
        $marketing = (float) (clone $query)->where('category', AccountingExpense::CATEGORY_MARKETING)->sum('amount');

        return [
            'salaries' => $this->roundMoney($salaries),
            'office_expenses' => $this->roundMoney($office),
            'fuel_expenses' => $this->roundMoney($fuel),
            'marketing_expenses' => $this->roundMoney($marketing),
            'manual_total' => $this->roundMoney($salaries + $office + $fuel + $marketing),
        ];
    }

    private function sumWalletIncomePreviewForRange(int $branchId, ?string $fromDate, ?string $toDate): array
    {
        $deposits = EmployeeWalletBankDeposit::query()
            ->where('branch_id', $branchId)
            ->where('status', 'approved');

        if ($fromDate) {
            $deposits->whereDate('deposit_date', '>=', $fromDate);
        }
        if ($toDate) {
            $deposits->whereDate('deposit_date', '<=', $toDate);
        }

        $handovers = EmployeeWalletCashHandover::query()
            ->where('branch_id', $branchId)
            ->where('status', 'approved');

        if ($fromDate) {
            $handovers->whereDate('handover_date', '>=', $fromDate);
        }
        if ($toDate) {
            $handovers->whereDate('handover_date', '<=', $toDate);
        }

        $transfersToBranchCash = EmployeeWalletCashHandover::query()
            ->where('branch_id', $branchId)
            ->where('status', 'approved')
            ->whereNotNull('branch_cash_transferred_at');

        if ($fromDate) {
            $transfersToBranchCash->whereDate('branch_cash_transferred_at', '>=', $fromDate);
        }
        if ($toDate) {
            $transfersToBranchCash->whereDate('branch_cash_transferred_at', '<=', $toDate);
        }

        $depositsAmount = (float) (clone $deposits)->sum('amount');
        $depositsCount = (int) (clone $deposits)->count();

        $handoversAmount = (float) (clone $handovers)->sum('amount');
        $handoversCount = (int) (clone $handovers)->count();

        $transfersAmount = (float) (clone $transfersToBranchCash)->sum('amount');
        $transfersCount = (int) (clone $transfersToBranchCash)->count();

        return [
            'collector_bank_deposits_preview' => $this->roundMoney($depositsAmount),
            'cash_handovers_preview' => $this->roundMoney($handoversAmount),
            'branch_cash_transfers_preview' => $this->roundMoney($transfersAmount),
            'wallet_income_preview_total' => $this->roundMoney($depositsAmount + $handoversAmount + $transfersAmount),
            'collector_bank_deposits_count' => $depositsCount,
            'cash_handovers_count' => $handoversCount,
            'branch_cash_transfers_count' => $transfersCount,
        ];
    }

    public function show(Request $request, Company $company): JsonResponse
    {
        if ($denied = $this->ensureCompanyAccess($request, $company)) {
            return $denied;
        }

        $validated = $request->validate([
            'from_date' => ['nullable', 'date'],
            'to_date' => ['nullable', 'date'],
        ]);

        $branchId = (int) $company->id;
        $today = Carbon::today();
        $fromDate = $validated['from_date'] ?? $today->copy()->startOfMonth()->toDateString();
        $toDate = $validated['to_date'] ?? $today->toDateString();

        $monthStart = $today->copy()->startOfMonth()->toDateString();
        $monthEnd = $today->copy()->endOfMonth()->toDateString();
        $yearStart = $today->copy()->startOfYear()->toDateString();
        $yearEnd = $today->copy()->endOfYear()->toDateString();

        $cashAccount = CompanyAccount::query()
            ->where('company_id', $branchId)
            ->where('account_type', CompanyAccount::TYPE_CASH)
            ->where('is_active', true)
            ->first();

        $bankBalance = (float) CompanyAccount::query()
            ->where('company_id', $branchId)
            ->where('account_type', CompanyAccount::TYPE_BANK)
            ->where('is_active', true)
            ->sum('current_balance');

        $mainAccount = CompanyAccount::query()
            ->where('company_id', $branchId)
            ->where('account_type', CompanyAccount::TYPE_MAIN)
            ->where('is_active', true)
            ->first();

        $cashInHand = (float) ($cashAccount?->current_balance ?? 0);

        // Loan receivable = capital still owed on running loans (future interest is not yet earned, so it is
        // not an asset). Same figures as the Finance / Mortgage Summary "asset value" (see PortfolioTotals).
        $financeReceivable = (float) (\App\Services\Reports\PortfolioTotals::financeByBranch([$branchId])[$branchId]['capital'] ?? 0);

        $mfReceivable = (float) (\App\Services\Reports\PortfolioTotals::microfinanceByBranch([$branchId])[$branchId]['capital'] ?? 0);

        $instantReceivable = (float) LoanRequest::query()
            ->where('branch_id', $branchId)
            ->whereIn('status', ['approved', 'closed'])
            ->selectRaw('COALESCE(SUM(GREATEST(principal - COALESCE(total_collected, 0), 0)), 0) as total')
            ->value('total');

        $mortgageReceivable = (float) (\App\Services\Reports\PortfolioTotals::mortgageByBranch([$branchId])[$branchId]['capital_owed'] ?? 0);

        $loanReceivable = $financeReceivable + $mfReceivable + $instantReceivable + $mortgageReceivable;
        $totalAssets = $cashInHand + $bankBalance + $loanReceivable;

        $investorDeposits = (float) SavingsAccount::query()
            ->where('branch_id', $branchId)
            ->where('status', 'active')
            ->sum('balance');

        $borrowedFunds = (float) ($mainAccount?->current_balance ?? 0);
        $totalLiabilities = $investorDeposits + $borrowedFunds;

        $periodIncome = $this->sumIncomeForRange($branchId, $fromDate, $toDate);
        $periodManualExpenses = $this->sumManualExpensesForRange($branchId, $fromDate, $toDate);
        $walletIncomePreview = $this->sumWalletIncomePreviewForRange($branchId, $fromDate, $toDate);

        $periodIncome = array_merge($periodIncome, [
            'collector_bank_deposits_preview' => $walletIncomePreview['collector_bank_deposits_preview'],
            'cash_handovers_preview' => $walletIncomePreview['cash_handovers_preview'],
            'branch_cash_transfers_preview' => $walletIncomePreview['branch_cash_transfers_preview'],
            'wallet_income_preview_total' => $walletIncomePreview['wallet_income_preview_total'],
        ]);

        $refundExpenses = $periodIncome['refund_expenses'];
        unset($periodIncome['refund_expenses']);

        $expenses = [
            'salaries' => $periodManualExpenses['salaries'],
            'office_expenses' => $periodManualExpenses['office_expenses'],
            'fuel_expenses' => $periodManualExpenses['fuel_expenses'],
            'marketing_expenses' => $periodManualExpenses['marketing_expenses'],
            'refund_expenses' => $refundExpenses,
            'total_expenses' => $this->roundMoney(
                $periodManualExpenses['manual_total'] + $refundExpenses
            ),
        ];

        $periodProfit = $this->roundMoney($periodIncome['total_income'] - $expenses['total_expenses']);

        $monthIncome = $this->sumIncomeForRange($branchId, $monthStart, $monthEnd);
        $monthManualExpenses = $this->sumManualExpensesForRange($branchId, $monthStart, $monthEnd);
        $monthRefund = $monthIncome['refund_expenses'];
        $monthlyProfit = $this->roundMoney(
            $monthIncome['total_income'] - ($monthManualExpenses['manual_total'] + $monthRefund)
        );

        $yearIncome = $this->sumIncomeForRange($branchId, $yearStart, $yearEnd);
        $yearManualExpenses = $this->sumManualExpensesForRange($branchId, $yearStart, $yearEnd);
        $yearRefund = $yearIncome['refund_expenses'];
        $yearlyProfit = $this->roundMoney(
            $yearIncome['total_income'] - ($yearManualExpenses['manual_total'] + $yearRefund)
        );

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
            'assets' => [
                'cash_in_hand' => $this->roundMoney($cashInHand),
                'bank_balance' => $this->roundMoney($bankBalance),
                'loan_receivable' => $this->roundMoney($loanReceivable),
                'total_assets' => $this->roundMoney($totalAssets),
            ],
            'liabilities' => [
                'investor_deposits' => $this->roundMoney($investorDeposits),
                'borrowed_funds' => $this->roundMoney($borrowedFunds),
                'total_liabilities' => $this->roundMoney($totalLiabilities),
            ],
            'income' => $periodIncome,
            'expenses' => $expenses,
            'profit' => [
                'period_profit' => $periodProfit,
                'monthly_profit' => $monthlyProfit,
                'yearly_profit' => $yearlyProfit,
            ],
            'breakdown' => [
                'loan_receivable' => [
                    'finance' => $this->roundMoney($financeReceivable),
                    'microfinance' => $this->roundMoney($mfReceivable),
                    'instant_loans' => $this->roundMoney($instantReceivable),
                    'mortgages' => $this->roundMoney($mortgageReceivable),
                ],
                'wallet_income_preview' => [
                    'collector_bank_deposits' => $walletIncomePreview['collector_bank_deposits_preview'],
                    'cash_handovers' => $walletIncomePreview['cash_handovers_preview'],
                    'branch_cash_transfers' => $walletIncomePreview['branch_cash_transfers_preview'],
                    'total' => $walletIncomePreview['wallet_income_preview_total'],
                    'collector_bank_deposits_count' => $walletIncomePreview['collector_bank_deposits_count'],
                    'cash_handovers_count' => $walletIncomePreview['cash_handovers_count'],
                    'branch_cash_transfers_count' => $walletIncomePreview['branch_cash_transfers_count'],
                ],
            ],
        ]);
    }

    /**
     * Branch overall snapshot: Microfinance, Finance / Leasing, Mortgage, Savings & Deposits,
     * plus branch income and expenses, for today and this month (Sri Lanka business date).
     * Every figure comes from the code the product pages and reports already use:
     * PortfolioTotals (outstanding / capital / arrears), the Finance and Mortgage summary snapshots,
     * and sumIncomeForRange / sumManualExpensesForRange (Accounting Overview). Nothing is counted twice.
     */
    public function branchSnapshot(Request $request, Company $company): JsonResponse
    {
        if ($denied = $this->ensureCompanyAccess($request, $company)) {
            return $denied;
        }

        return response()->json($this->buildBranchSnapshot($request, $company));
    }

    /**
     * Whole business snapshot: every branch the user may see (admins: all branches, others: their own),
     * added together, plus one summary row per branch. Each branch uses buildBranchSnapshot(), so the
     * totals are exactly the sum of the branch snapshots.
     */
    public function businessSnapshot(Request $request): JsonResponse
    {
        $user = $request->user();
        $branchesQuery = Company::query()->orderBy('name');
        if (!$this->isAdminUser($user)) {
            $branchesQuery->where('id', (int) ($user?->branch_id ?? 0));
        }
        $branches = $branchesQuery->get(['id', 'name']);

        $totals = null;
        $rows = [];
        foreach ($branches as $branch) {
            $snapshot = $this->buildBranchSnapshot($request, $branch);
            $totals = $totals === null ? $snapshot : $this->addSnapshots($totals, $snapshot);

            $mf = $snapshot['microfinance'];
            $fin = $snapshot['finance'];
            $mort = $snapshot['mortgage'];
            $rows[] = [
                'branch_id' => (int) $branch->id,
                'branch_name' => (string) $branch->name,
                'total_outstanding' => $this->roundMoney((float) $mf['total_outstanding'] + (float) ($fin['total_outstanding'] ?? 0) + (float) ($mort['total_outstanding'] ?? 0)),
                'asset_value' => $this->roundMoney((float) $mf['asset_value'] + (float) ($fin['asset_value'] ?? 0) + (float) ($mort['asset_value'] ?? 0)),
                'total_arrears' => $this->roundMoney((float) $mf['total_arrears'] + (float) ($fin['total_arrears'] ?? 0) + (float) ($mort['total_arrears'] ?? 0)),
                'month_collection' => $this->roundMoney((float) $mf['month_collection'] + (float) ($fin['month_collection'] ?? 0) + (float) ($mort['month_collection'] ?? 0)),
                'running_loans' => (int) $mf['active_loans'] + (int) ($fin['active_loans'] ?? 0) + (int) ($mort['active_mortgages'] ?? 0),
                'month_income' => (float) $snapshot['month']['income']['total_income'],
                'month_expenses' => (float) $snapshot['month']['expenses']['total_expenses'],
                'month_net_profit' => (float) $snapshot['month']['net_profit'],
                'savings_balance' => (float) $snapshot['savings']['total_balance'],
            ];
        }

        if ($totals === null) {
            return response()->json(['message' => 'No branch found for your account.'], 404);
        }

        unset($totals['branch']);
        $totals['branch_count'] = count($rows);
        $totals['branches'] = $rows;

        return response()->json($totals);
    }

    /**
     * Adds two snapshots: numbers are summed (money rounded to 2 places), text (dates) is kept from the first.
     *
     * @param array<string, mixed> $a
     * @param array<string, mixed> $b
     * @return array<string, mixed>
     */
    private function addSnapshots(array $a, array $b): array
    {
        foreach ($b as $key => $value) {
            if (!array_key_exists($key, $a)) {
                $a[$key] = $value;
            } elseif (is_array($value) && is_array($a[$key])) {
                $a[$key] = $this->addSnapshots($a[$key], $value);
            } elseif (is_int($value) && is_int($a[$key])) {
                $a[$key] = $a[$key] + $value;
            } elseif (is_numeric($value) && is_numeric($a[$key]) && !is_string($value)) {
                $a[$key] = $this->roundMoney((float) $a[$key] + (float) $value);
            }
        }

        return $a;
    }

    /**
     * @return array<string, mixed>
     */
    private function buildBranchSnapshot(Request $request, Company $company): array
    {
        $branchId = (int) $company->id;
        $now = Carbon::now((string) config('app.business_timezone', 'Asia/Colombo'));
        $today = $now->toDateString();
        $monthStart = $now->copy()->startOfMonth()->toDateString();

        // Microfinance: running (approved) loans only. Paid-off (released) loans owe nothing.
        $mfPortfolio = \App\Services\Reports\PortfolioTotals::microfinanceByBranch([$branchId])[$branchId] ?? [];
        $mfRunning = MicrofinanceLoanRequest::query()
            ->where('branch_id', $branchId)
            ->whereIn('status', \App\Services\Reports\PortfolioTotals::MICROFINANCE_RUNNING);
        $mfImagineProfit = (float) (clone $mfRunning)
            ->selectRaw('COALESCE(SUM(GREATEST(COALESCE(refundable_amount, 0) - COALESCE(loan_amount, 0), 0)), 0) as total')
            ->value('total');
        $mfInArrears = (int) (clone $mfRunning)->where('arrears_balance', '>', 0)->count();
        $mfCollections = function (string $from, string $to) use ($branchId): array {
            $row = DB::table('mf_loan_collections')
                ->join('mf_loan_requests', 'mf_loan_requests.id', '=', 'mf_loan_collections.mf_loan_request_id')
                ->whereNull('mf_loan_collections.deleted_at')
                ->where('mf_loan_requests.branch_id', $branchId)
                ->whereDate('mf_loan_collections.collection_date', '>=', $from)
                ->whereDate('mf_loan_collections.collection_date', '<=', $to)
                ->selectRaw('COALESCE(SUM(mf_loan_collections.collected_amount), 0) as cash')
                ->selectRaw('COALESCE(SUM(mf_loan_collections.interest_amount + mf_loan_collections.penalty_amount), 0) as profit')
                ->selectRaw('COUNT(*) as payments')
                ->first();

            return [
                'collection' => $this->roundMoney((float) ($row->cash ?? 0)),
                'profit' => $this->roundMoney((float) ($row->profit ?? 0)),
                'payments' => (int) ($row->payments ?? 0),
            ];
        };
        $mfToday = $mfCollections($today, $today);
        $mfMonth = $mfCollections($monthStart, $today);

        $microfinance = [
            'active_loans' => (int) ($mfPortfolio['loans'] ?? 0),
            'loans_in_arrears' => $mfInArrears,
            'total_outstanding' => $this->roundMoney((float) ($mfPortfolio['outstanding'] ?? 0)),
            'total_arrears' => $this->roundMoney((float) ($mfPortfolio['arrears'] ?? 0)),
            'asset_value' => $this->roundMoney((float) ($mfPortfolio['capital'] ?? 0)),
            'imagine_profit' => $this->roundMoney($mfImagineProfit),
            'today_collection' => $mfToday['collection'],
            'today_profit' => $mfToday['profit'],
            'today_payments' => $mfToday['payments'],
            'month_collection' => $mfMonth['collection'],
            'month_profit' => $mfMonth['profit'],
            'month_payments' => $mfMonth['payments'],
        ];

        // Finance / Leasing and Mortgage: the same summary snapshots their own pages show.
        $scoped = $request->duplicate(array_merge($request->query(), ['branch_id' => $branchId]));
        $scoped->setUserResolver(fn () => $request->user());
        $finance = app(FinanceController::class)->summarySnapshot($scoped)->getData(true);
        $finance['total_arrears'] = $this->roundMoney((float) (\App\Services\Reports\PortfolioTotals::financeByBranch([$branchId])[$branchId]['arrears'] ?? 0));
        $mortgage = app(MortgageController::class)->summarySnapshot($scoped)->getData(true);

        // Savings & Deposits: money customers keep with the branch (a liability, not income).
        $savingsAccounts = SavingsAccount::query()
            ->where('branch_id', $branchId)
            ->whereIn('status', ['active', 'dormant'])
            ->selectRaw('account_type, COUNT(*) as accounts, COALESCE(SUM(balance), 0) as balance')
            ->groupBy('account_type')
            ->get();
        $savingsByType = [];
        foreach ($savingsAccounts as $row) {
            $savingsByType[(string) $row->account_type] = [
                'accounts' => (int) $row->accounts,
                'balance' => $this->roundMoney((float) $row->balance),
            ];
        }
        $savingsMovement = function (string $from, string $to) use ($branchId): array {
            $rows = DB::table('savings_account_transactions')
                ->join('savings_accounts', 'savings_accounts.id', '=', 'savings_account_transactions.savings_account_id')
                ->where('savings_accounts.branch_id', $branchId)
                ->whereDate('savings_account_transactions.transaction_date', '>=', $from)
                ->whereDate('savings_account_transactions.transaction_date', '<=', $to)
                ->selectRaw('savings_account_transactions.transaction_type as type, COALESCE(SUM(savings_account_transactions.amount), 0) as amount, COUNT(*) as entries')
                ->groupBy('savings_account_transactions.transaction_type')
                ->get()
                ->keyBy('type');
            $pick = fn (string $type): float => $this->roundMoney((float) ($rows[$type]->amount ?? 0));
            $deposits = $pick('deposit');
            $withdrawals = $pick('withdrawal');

            return [
                'deposits' => $deposits,
                'withdrawals' => $withdrawals,
                'net_inflow' => $this->roundMoney($deposits - $withdrawals),
                'interest_credited' => $pick('interest_credit'),
                'entries' => (int) $rows->sum('entries'),
            ];
        };
        $savings = [
            'accounts' => (int) array_sum(array_column($savingsByType, 'accounts')),
            'total_balance' => $this->roundMoney((float) array_sum(array_column($savingsByType, 'balance'))),
            'by_type' => $savingsByType,
            'today' => $savingsMovement($today, $today),
            'month' => $savingsMovement($monthStart, $today),
        ];

        // Income and expenses: the same rules as the Accounting Overview (profit & loss).
        $incomeAndExpense = function (string $from, string $to) use ($branchId): array {
            $income = $this->sumIncomeForRange($branchId, $from, $to);
            $manual = $this->sumManualExpensesForRange($branchId, $from, $to);
            $refunds = (float) ($income['refund_expenses'] ?? 0);
            unset($income['refund_expenses']);
            $expenses = [
                'salaries' => $manual['salaries'],
                'office_expenses' => $manual['office_expenses'],
                'fuel_expenses' => $manual['fuel_expenses'],
                'marketing_expenses' => $manual['marketing_expenses'],
                'refund_expenses' => $this->roundMoney($refunds),
                'total_expenses' => $this->roundMoney((float) $manual['manual_total'] + $refunds),
            ];

            return [
                'income' => $income,
                'expenses' => $expenses,
                'net_profit' => $this->roundMoney((float) $income['total_income'] - (float) $expenses['total_expenses']),
            ];
        };

        return [
            'branch' => ['id' => $branchId, 'name' => (string) $company->name],
            'as_of' => $today,
            'month_start' => $monthStart,
            'microfinance' => $microfinance,
            'finance' => $finance,
            'mortgage' => $mortgage,
            'savings' => $savings,
            'today' => $incomeAndExpense($today, $today),
            'month' => $incomeAndExpense($monthStart, $today),
        ];
    }
}
