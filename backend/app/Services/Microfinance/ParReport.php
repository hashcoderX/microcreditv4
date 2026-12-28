<?php

namespace App\Services\Microfinance;

use App\Models\MicrofinanceLoanCollection;
use App\Models\MicrofinanceLoanRequest;
use Carbon\Carbon;

/**
 * Portfolio at Risk (PAR) report for microfinance.
 *
 * Rules (standard PAR, owner can change the buckets later):
 *  - Only active loans (status approved). Paid off (released) loans owe nothing and are left out.
 *  - A loan is "at risk" when its stored arrears are more than 0 (the same arrears staff see on every screen).
 *  - Days late = days since the OLDEST installment that is still unpaid. The arrears are counted back over the
 *    schedule dates (LoanScheduleCalendar, holidays skipped), newest first, until the arrears amount is used up.
 *  - Capital at risk = loan_balance (capital still owed) of the late loans. PAR % = capital at risk / all capital owed.
 *  - Still owed (customer) = refundable - everything collected.
 */
class ParReport
{
    /** Days-late buckets: key => [from, to] (to null = no upper end). */
    public const BUCKETS = [
        'current' => [0, 0],
        'd1_30' => [1, 30],
        'd31_90' => [31, 90],
        'd90_plus' => [91, null],
    ];

    public function __construct(private readonly LoanScheduleCalendar $calendar)
    {
    }

    /**
     * @return array{as_of: string, rows: list<array<string, mixed>>}
     */
    public function build(Carbon $asOf, ?int $branchId = null): array
    {
        $asOf = $asOf->copy()->startOfDay();
        $asOfDate = new \DateTimeImmutable($asOf->toDateString());

        $query = MicrofinanceLoanRequest::query()
            ->with(['center:id,meeting_day', 'branch:id,name', 'loanProduct:id,name'])
            ->where('status', 'approved')
            ->orderBy('id');
        if ($branchId !== null) {
            $query->where('branch_id', $branchId);
        }
        $loans = $query->get();

        $paidByLoan = $loans->isEmpty() ? collect() : MicrofinanceLoanCollection::query()
            ->whereIn('mf_loan_request_id', $loans->pluck('id'))
            ->groupBy('mf_loan_request_id')
            ->selectRaw('mf_loan_request_id, SUM(collected_amount) AS paid, SUM(capital_amount) AS capital_paid, MAX(collection_date) AS last_paid')
            ->get()
            ->keyBy('mf_loan_request_id');

        $rows = [];
        foreach ($loans as $loan) {
            $paid = round((float) ($paidByLoan[$loan->id]->paid ?? 0), 2);
            $refundable = round((float) $loan->refundable_amount, 2);
            $arrears = round((float) ($loan->arrears_balance ?? 0), 2);
            $installment = round((float) ($loan->installment_amount ?? 0), 2);
            $refundOption = (string) ($loan->refund_option ?: 'month');

            [$daysLate, $oldestUnpaid, $estimated] = $arrears > 0.01
                ? $this->daysLate($loan, $arrears, $installment, $refundOption, $asOfDate)
                : [0, null, false];

            $rows[] = [
                'id' => (int) $loan->id,
                'loan_code' => (string) ($loan->loan_code ?: '#' . $loan->id),
                'customer_no' => (string) ($loan->customer_no ?? ''),
                'customer_name' => (string) ($loan->customer_name ?? ''),
                'field_officer' => trim((string) ($loan->field_officer ?? '')) ?: 'Unassigned',
                'branch_id' => (int) $loan->branch_id,
                'branch' => (string) ($loan->branch?->name ?? ''),
                'loan_scope' => (string) ($loan->loan_scope ?? ''),
                'product_id' => $loan->mf_loan_product_id ? (int) $loan->mf_loan_product_id : null,
                'product' => (string) ($loan->loanProduct?->name ?? ''),
                'refund_option' => $refundOption,
                'loan_amount' => round((float) $loan->loan_amount, 2),
                'refundable' => $refundable,
                'installment' => $installment,
                'paid' => $paid,
                'still_owed' => round(max($refundable - $paid, 0), 2),
                // loan_balance; when empty (not set yet), loan amount - capital collected (same as PortfolioTotals).
                'capital_owed' => round(max($loan->loan_balance !== null
                    ? (float) $loan->loan_balance
                    : (float) $loan->loan_amount - (float) ($paidByLoan[$loan->id]->capital_paid ?? 0), 0), 2),
                'arrears' => round(max($arrears, 0), 2),
                'paid_ahead' => $arrears < -0.01 ? round(-$arrears, 2) : 0.0,
                'installments_late' => $arrears > 0.01 && $installment > 0 ? (int) ceil($arrears / $installment - 0.0001) : 0,
                'oldest_unpaid_date' => $oldestUnpaid,
                'days_late' => $daysLate,
                'days_estimated' => $estimated,
                'bucket' => self::bucketFor($daysLate, $arrears > 0.01),
                'due_date' => $loan->due_date ? substr((string) $loan->due_date, 0, 10) : null,
                'last_paid' => isset($paidByLoan[$loan->id]) && $paidByLoan[$loan->id]->last_paid
                    ? substr((string) $paidByLoan[$loan->id]->last_paid, 0, 10)
                    : null,
            ];
        }

        return ['as_of' => $asOf->toDateString(), 'rows' => $rows];
    }

    public static function bucketFor(int $daysLate, bool $late): string
    {
        if (!$late) {
            return 'current';
        }
        if ($daysLate <= 30) {
            return 'd1_30';
        }

        return $daysLate <= 90 ? 'd31_90' : 'd90_plus';
    }

    /**
     * Walk back over the schedule dates that are already due, newest first, taking one installment of the
     * arrears each, until the arrears are used up. The date reached is the oldest unpaid installment.
     * When the schedule cannot explain the arrears (no end date, or end date that does not fit), the
     * days are estimated from the number of late installments and flagged.
     *
     * @return array{0: int, 1: ?string, 2: bool} days late, oldest unpaid date, estimated
     */
    private function daysLate(MicrofinanceLoanRequest $loan, float $arrears, float $installment, string $refundOption, \DateTimeImmutable $asOf): array
    {
        $lateCount = $installment > 0 ? (int) ceil($arrears / $installment - 0.0001) : 1;
        $lateCount = max($lateCount, 1);

        $endDate = $loan->loan_end_date ? substr((string) $loan->loan_end_date, 0, 10) : null;
        $terms = max((int) ($loan->terms_count ?? 1), 1);
        $schedule = $this->calendar->loanDueDates($endDate, $refundOption, $terms, $loan->center?->meeting_day);

        if ($schedule !== null) {
            $due = array_values(array_filter($schedule, static fn (\DateTimeImmutable $d): bool => $d < $asOf));
            $index = count($due) - $lateCount;
            if ($index >= 0) {
                $oldest = $due[$index];

                return [(int) $oldest->diff($asOf)->days, $oldest->format('Y-m-d'), false];
            }
        }

        // Estimate: one installment period per late installment.
        $unit = match ($refundOption) {
            'day' => 1,
            'week' => 7,
            'year' => 365,
            default => 30,
        };

        return [$lateCount * $unit, null, true];
    }
}
