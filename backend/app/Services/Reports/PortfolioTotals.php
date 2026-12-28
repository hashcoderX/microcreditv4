<?php

namespace App\Services\Reports;

use App\Models\Finance;
use App\Models\FinanceCollection;
use App\Models\MicrofinanceLoanCollection;
use App\Models\MicrofinanceLoanRequest;
use App\Models\Mortgage;
use App\Models\MortgagePayment;

/**
 * One place for the "what is still owed" figures used by the branch / management reports.
 *
 * Microfinance (baseprompt section 4):
 * - Running loans = status `approved` only. `released` = paid off (owes 0), hold / closed / requested are not running.
 * - Customer owes = refundable_amount - total collected (penalties included), never below 0 per loan.
 * - Arrears = positive arrears_balance (negative = paid ahead, not owed).
 *
 * Finance (same as the Finance Summary, FinanceController::summarySnapshot):
 * - Running = status `active`. Still owed = balance_amount (already net of payments).
 * - Capital owed = remaining capital after the last payment (financed amount when nothing is paid).
 *   Speed Draft: the draft value less the unpaid interest added to it (arrears).
 *
 * Mortgage (same as the Mortgages Summary, MortgageController::summarySnapshot):
 * - Running = approved / active / arrears / released (settled = paid off).
 * - Capital owed = due_amount (outstanding principal kept by the payment screen), or approved amount minus
 *   principal paid before the first payment. Outstanding = capital owed + interest due now.
 */
final class PortfolioTotals
{
    public const MICROFINANCE_RUNNING = ['approved'];

    public const MORTGAGE_RUNNING = ['approved', 'released', 'active', 'arrears'];

    /**
     * "Issued" = the money was paid out to the customer (running or already paid off).
     * Used by disbursement / cash-out figures. Rejected, pending and requested loans were never paid out.
     */
    public const FINANCE_ISSUED = ['active', 'settled'];

    public const MICROFINANCE_ISSUED = ['approved', 'released'];

    public const MORTGAGE_ISSUED = ['approved', 'released', 'active', 'arrears', 'settled'];

    /**
     * @param  array<int, int>  $branchIds
     * @return array<int, array{loans: int, refundable: float, collected: float, outstanding: float, arrears: float, capital: float}>
     */
    public static function microfinanceByBranch(array $branchIds): array
    {
        $collectedPerLoan = MicrofinanceLoanCollection::query()
            ->whereNull('deleted_at')
            ->groupBy('mf_loan_request_id')
            ->selectRaw('mf_loan_request_id, SUM(collected_amount) AS collected, SUM(capital_amount) AS capital_paid');

        $rows = MicrofinanceLoanRequest::query()
            ->leftJoinSub($collectedPerLoan, 'paid', 'paid.mf_loan_request_id', '=', 'mf_loan_requests.id')
            ->whereIn('mf_loan_requests.branch_id', $branchIds)
            ->whereIn('mf_loan_requests.status', self::MICROFINANCE_RUNNING)
            ->groupBy('mf_loan_requests.branch_id')
            ->selectRaw('mf_loan_requests.branch_id AS branch_id')
            ->selectRaw('COUNT(*) AS loans')
            ->selectRaw('COALESCE(SUM(mf_loan_requests.refundable_amount), 0) AS refundable')
            ->selectRaw('COALESCE(SUM(COALESCE(paid.collected, 0)), 0) AS collected')
            ->selectRaw('COALESCE(SUM(GREATEST(mf_loan_requests.refundable_amount - COALESCE(paid.collected, 0), 0)), 0) AS outstanding')
            ->selectRaw('COALESCE(SUM(GREATEST(mf_loan_requests.arrears_balance, 0)), 0) AS arrears')
            // Capital owed = loan_balance; when it is empty (not set yet), loan amount - capital collected
            // (same fallback as the Microfinance page's asset value).
            ->selectRaw('COALESCE(SUM(COALESCE(mf_loan_requests.loan_balance, GREATEST(mf_loan_requests.loan_amount - COALESCE(paid.capital_paid, 0), 0))), 0) AS capital')
            ->toBase()
            ->get()
            ->keyBy('branch_id');

        $mapped = [];
        foreach ($branchIds as $branchId) {
            $row = $rows->get($branchId);
            $mapped[$branchId] = [
                'loans' => (int) ($row->loans ?? 0),
                'refundable' => round((float) ($row->refundable ?? 0), 2),
                'collected' => round((float) ($row->collected ?? 0), 2),
                'outstanding' => round((float) ($row->outstanding ?? 0), 2),
                'arrears' => round((float) ($row->arrears ?? 0), 2),
                'capital' => round((float) ($row->capital ?? 0), 2),
            ];
        }

        return $mapped;
    }

    /**
     * @param  array<int, int>  $branchIds
     * @return array<int, array{accounts: int, capital_owed: float, interest_due: float, outstanding: float, arrears: float}>
     */
    public static function mortgageByBranch(array $branchIds): array
    {
        $mortgages = Mortgage::query()
            ->whereIn('branch_id', $branchIds)
            ->whereIn('status', self::MORTGAGE_RUNNING)
            ->get(['id', 'branch_id', 'approved_amount', 'requested_amount', 'due_amount', 'due_interest_amount', 'arrears_amount']);

        $principalPaid = $mortgages->isEmpty() ? [] : MortgagePayment::query()
            ->whereIn('mortgage_id', $mortgages->pluck('id'))
            ->groupBy('mortgage_id')
            ->selectRaw('mortgage_id, COALESCE(SUM(principal_amount), 0) AS total')
            ->pluck('total', 'mortgage_id')
            ->all();

        $mapped = [];
        foreach ($branchIds as $branchId) {
            $mapped[$branchId] = ['accounts' => 0, 'capital_owed' => 0.0, 'interest_due' => 0.0, 'outstanding' => 0.0, 'arrears' => 0.0];
        }
        foreach ($mortgages as $mortgage) {
            $branchId = (int) $mortgage->branch_id;
            if (!isset($mapped[$branchId])) {
                continue;
            }
            $capital = self::mortgageCapitalOwed($mortgage, (float) ($principalPaid[$mortgage->id] ?? 0));
            $interest = max((float) ($mortgage->due_interest_amount ?? 0), 0);
            $mapped[$branchId]['accounts']++;
            $mapped[$branchId]['capital_owed'] += $capital;
            $mapped[$branchId]['interest_due'] += $interest;
            $mapped[$branchId]['outstanding'] += $capital + $interest;
            $mapped[$branchId]['arrears'] += max((float) ($mortgage->arrears_amount ?? 0), 0);
        }
        foreach ($mapped as $branchId => $totals) {
            foreach (['capital_owed', 'interest_due', 'outstanding', 'arrears'] as $key) {
                $mapped[$branchId][$key] = round($totals[$key], 2);
            }
        }

        return $mapped;
    }

    /**
     * @param  array<int, int>  $branchIds
     * @return array<int, array{accounts: int, still_owed: float, capital: float, arrears: float}>
     */
    public static function financeByBranch(array $branchIds): array
    {
        $finances = Finance::query()
            ->whereIn('branch_id', $branchIds)
            ->where('status', 'active')
            ->get(['id', 'branch_id', 'product_type', 'financed_amount', 'balance_amount', 'arrears']);

        $latestCapital = self::latestRemainingCapital($finances->pluck('id')->all());

        $mapped = [];
        foreach ($branchIds as $branchId) {
            $mapped[$branchId] = ['accounts' => 0, 'still_owed' => 0.0, 'capital' => 0.0, 'arrears' => 0.0];
        }
        foreach ($finances as $finance) {
            $branchId = (int) $finance->branch_id;
            if (!isset($mapped[$branchId])) {
                continue;
            }
            $mapped[$branchId]['accounts']++;
            $mapped[$branchId]['still_owed'] += max((float) $finance->balance_amount, 0);
            $mapped[$branchId]['capital'] += self::financeCapitalOwed($finance, $latestCapital[(int) $finance->id] ?? null);
            $mapped[$branchId]['arrears'] += max((float) ($finance->arrears ?? 0), 0);
        }
        foreach ($mapped as $branchId => $totals) {
            foreach (['still_owed', 'capital', 'arrears'] as $key) {
                $mapped[$branchId][$key] = round($totals[$key], 2);
            }
        }

        return $mapped;
    }

    /**
     * Remaining capital after the last payment of each finance (by payment date, then id).
     *
     * @param  array<int, int>  $financeIds
     * @return array<int, float>
     */
    public static function latestRemainingCapital(array $financeIds): array
    {
        $latest = [];
        if (empty($financeIds)) {
            return $latest;
        }
        FinanceCollection::query()
            ->whereIn('finance_id', $financeIds)
            ->orderBy('finance_id')
            ->orderBy('payment_date')
            ->orderBy('id')
            ->get(['finance_id', 'remaining_capital'])
            ->each(function ($row) use (&$latest): void {
                $latest[(int) $row->finance_id] = (float) $row->remaining_capital;
            });

        return $latest;
    }

    /** Capital still out on one finance (see class note). */
    public static function financeCapitalOwed(Finance $finance, ?float $latestRemainingCapital): float
    {
        $capital = max($latestRemainingCapital ?? (float) ($finance->financed_amount ?? 0), 0);
        if (self::isSpeedDraft((string) ($finance->product_type ?? ''))) {
            $capital = max($capital - max((float) ($finance->arrears ?? 0), 0), 0);
        }

        return round($capital, 2);
    }

    /** Products with "draft" in the name are Speed Draft (baseprompt section 5). */
    public static function isSpeedDraft(string $productType): bool
    {
        $normalized = strtolower(trim(str_replace(['_', '-'], ' ', $productType)));
        $normalized = preg_replace('/\s+/', ' ', $normalized) ?? $normalized;

        return str_contains($normalized, 'draft');
    }

    /** Capital still owed on one mortgage (see class note). */
    public static function mortgageCapitalOwed(Mortgage $mortgage, float $principalPaid): float
    {
        if ($mortgage->due_amount !== null) {
            return max((float) $mortgage->due_amount, 0);
        }
        $principal = (float) ($mortgage->approved_amount ?? $mortgage->requested_amount ?? 0);

        return max($principal - $principalPaid, 0);
    }
}
