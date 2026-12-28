<?php

namespace App\Services\Microfinance;

use App\Models\MicrofinanceLoanCollection;
use App\Models\MicrofinanceLoanRequest;

/**
 * "Loan amount to be collected today" report for microfinance.
 *
 * Rules:
 *  - Active loans only (status approved, not on hold, not closed). Paid off (released) loans owe nothing.
 *  - A loan is "due today" when one of its schedule dates is the chosen date
 *    (LoanScheduleCalendar::loanDueDates: holidays skipped, center meeting day).
 *  - Earlier unpaid = schedule installments before the date - everything collected before the date
 *    (negative = paid ahead), never more than still owed. Grace days are not used here: an installment that was
 *    due yesterday is still money to collect today.
 *  - To collect = today's installment + earlier unpaid, kept between 0 and what the customer still owes.
 *  - Paid today = collections on the date. Still to collect = to collect - paid today (not below 0).
 *  - With $includeArrears, loans with no installment on the date but earlier unpaid money are listed too.
 */
class DueTodayReport
{
    public function __construct(private readonly LoanScheduleCalendar $calendar)
    {
    }

    /**
     * @return array{date: string, is_holiday: bool, rows: list<array<string, mixed>>, summary: array<string, float|int>}
     */
    public function build(string $date, ?int $branchId = null, bool $includeArrears = false): array
    {
        $day = new \DateTimeImmutable($date);

        $query = MicrofinanceLoanRequest::query()
            ->with(['center:id,name,meeting_day', 'route:id,name', 'group:id,name', 'branch:id,name', 'loanProduct:id,name'])
            ->where('status', 'approved')
            ->whereNull('hold_at')
            ->whereNull('closed_at')
            ->whereRaw('DATE(COALESCE(loan_request_date, created_at)) <= ?', [$date])
            ->orderBy('id');
        if ($branchId !== null) {
            $query->where('branch_id', $branchId);
        }
        $loans = $query->get();

        $sums = $loans->isEmpty() ? collect() : MicrofinanceLoanCollection::query()
            ->whereIn('mf_loan_request_id', $loans->pluck('id'))
            ->groupBy('mf_loan_request_id')
            ->selectRaw('mf_loan_request_id,
                SUM(CASE WHEN DATE(collection_date) < ? THEN collected_amount ELSE 0 END) AS paid_before,
                SUM(CASE WHEN DATE(collection_date) < ? THEN COALESCE(settlement_discount_amount, 0) ELSE 0 END) AS discount_before,
                SUM(CASE WHEN DATE(collection_date) = ? THEN collected_amount ELSE 0 END) AS paid_today,
                MAX(CASE WHEN DATE(collection_date) < ? AND collected_amount > 0 THEN DATE(collection_date) END) AS last_paid', [$date, $date, $date, $date])
            ->get()
            ->keyBy('mf_loan_request_id');

        $rows = [];
        foreach ($loans as $loan) {
            $installment = round((float) ($loan->installment_amount ?? 0), 2);
            $terms = max((int) ($loan->terms_count ?? 1), 1);
            $refundOption = (string) ($loan->refund_option ?: 'month');
            $schedule = $this->calendar->loanDueDates(
                $loan->loan_end_date ? substr((string) $loan->loan_end_date, 0, 10) : null,
                $refundOption,
                $terms,
                $loan->center?->meeting_day
            );
            if ($schedule === null || $installment <= 0) {
                continue;
            }

            $dueBefore = 0;
            $todayNo = null;
            $nextDue = null;
            foreach ($schedule as $index => $scheduleDate) {
                if ($scheduleDate < $day) {
                    $dueBefore++;
                } elseif ($scheduleDate == $day) {
                    $todayNo = $index + 1;
                } elseif ($nextDue === null) {
                    $nextDue = $scheduleDate->format('Y-m-d');
                }
            }

            $refundable = round((float) $loan->refundable_amount, 2);
            $paidBefore = round((float) ($sums[$loan->id]->paid_before ?? 0), 2);
            $discountBefore = round((float) ($sums[$loan->id]->discount_before ?? 0), 2);
            $paidToday = round((float) ($sums[$loan->id]->paid_today ?? 0), 2);
            $owedBefore = round(max($refundable - $paidBefore - $discountBefore, 0), 2);
            if ($owedBefore <= 0.009) {
                continue;
            }

            // All installments before the date are due: everything still owed is earlier unpaid.
            $earlier = $dueBefore >= $terms
                ? $owedBefore
                : round(min($dueBefore * $installment - $paidBefore, $owedBefore), 2);
            $todayInstallment = $todayNo !== null ? round(min($installment, $owedBefore), 2) : 0.0;

            if ($todayNo === null && !($includeArrears && $earlier > 0.009)) {
                continue;
            }

            $toCollect = round(min(max($todayInstallment + $earlier, 0), $owedBefore), 2);
            $stillToCollect = round(max($toCollect - $paidToday, 0), 2);
            $state = match (true) {
                $toCollect <= 0.009 => 'covered',
                $paidToday <= 0.009 => 'not_paid',
                $stillToCollect <= 0.009 => 'paid',
                default => 'part_paid',
            };

            $rows[] = [
                'id' => (int) $loan->id,
                'loan_code' => (string) ($loan->loan_code ?: '#' . $loan->id),
                'customer_no' => (string) ($loan->customer_no ?? ''),
                'customer_name' => (string) ($loan->customer_name ?? ''),
                'contact_no' => (string) ($loan->contact_no ?? ''),
                'field_officer' => trim((string) ($loan->field_officer ?? '')) ?: 'Unassigned',
                'branch_id' => (int) $loan->branch_id,
                'branch' => (string) ($loan->branch?->name ?? ''),
                'loan_scope' => (string) ($loan->loan_scope ?? ''),
                'product' => (string) ($loan->loanProduct?->name ?? ''),
                'route' => (string) ($loan->route?->name ?? ''),
                'center' => (string) ($loan->center?->name ?? ''),
                'group' => (string) ($loan->group?->name ?? ''),
                'refund_option' => $refundOption,
                'due_today' => $todayNo !== null,
                'installment_no' => $todayNo,
                'terms_count' => $terms,
                'installment_amount' => $installment,
                'today_installment' => $todayInstallment,
                'earlier_unpaid' => $earlier,
                'to_collect' => $toCollect,
                'paid_today' => $paidToday,
                'still_to_collect' => $stillToCollect,
                'outstanding' => round(max($owedBefore - $paidToday, 0), 2),
                'last_paid_date' => $sums[$loan->id]->last_paid ?? null,
                'next_due_date' => $nextDue,
                'state' => $state,
            ];
        }

        usort($rows, static fn ($a, $b) => [$a['field_officer'], $a['route'], $a['center'], $a['loan_code']] <=> [$b['field_officer'], $b['route'], $b['center'], $b['loan_code']]);

        $sum = static fn (string $key): float => round(array_sum(array_column($rows, $key)), 2);
        $count = static fn (string $state): int => count(array_filter($rows, static fn ($row) => $row['state'] === $state));

        return [
            'date' => $date,
            'is_holiday' => $this->calendar->skipHolidays($day)->format('Y-m-d') !== $date,
            'rows' => $rows,
            'summary' => [
                'loans' => count($rows),
                'due_today_loans' => count(array_filter($rows, static fn ($row) => $row['due_today'])),
                'today_installments' => $sum('today_installment'),
                'earlier_unpaid' => round(array_sum(array_map(static fn ($row) => max($row['earlier_unpaid'], 0), $rows)), 2),
                'to_collect' => $sum('to_collect'),
                'paid_today' => $sum('paid_today'),
                'still_to_collect' => $sum('still_to_collect'),
                'paid' => $count('paid'),
                'part_paid' => $count('part_paid'),
                'not_paid' => $count('not_paid'),
                'covered' => $count('covered'),
            ],
        ];
    }
}
