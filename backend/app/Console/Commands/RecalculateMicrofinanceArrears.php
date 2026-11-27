<?php

namespace App\Console\Commands;

use App\Models\MicrofinanceLoanCollection;
use App\Models\MicrofinanceLoanRequest;
use App\Services\Microfinance\LoanScheduleCalendar;
use Illuminate\Console\Command;

class RecalculateMicrofinanceArrears extends Command
{
    /**
     * The name and signature of the console command.
     */
    protected $signature = 'microfinance:recalculate-arrears
                            {--date= : Accrue arrears up to this date (YYYY-MM-DD). Defaults to today.}
                            {--branch_id= : Only process loans for a single branch id.}
                            {--chunk=500 : Chunk size for processing.}
                            {--dry-run : Calculate changes without persisting.}';

    /**
     * The console command description.
     */
    protected $description = 'Accrues microfinance arrears_balance automatically based on the repayment schedule and advances due_date as schedules pass.';

    public function handle(LoanScheduleCalendar $calendar): int
    {
        $dateOption = (string) ($this->option('date') ?? '');
        $asOfDate = $dateOption !== ''
            ? new \DateTimeImmutable($dateOption)
            // Business "today" (Sri Lanka) as a plain date, in the same time zone as the schedule dates.
            : new \DateTimeImmutable(
                (new \DateTimeImmutable('now', new \DateTimeZone((string) config('app.business_timezone', 'Asia/Colombo'))))->format('Y-m-d')
            );

        $branchId = (int) ($this->option('branch_id') ?? 0);
        $chunkSize = max(50, (int) ($this->option('chunk') ?? 500));
        $dryRun = (bool) $this->option('dry-run');

        // Only active loans accrue. 'released' means paid off / settled.
        $query = MicrofinanceLoanRequest::query()
            ->with('center:id,meeting_day')
            ->where('status', 'approved')
            ->whereNull('hold_at')
            ->whereNull('closed_at')
            ->orderBy('id');

        if ($branchId > 0) {
            $query->where('branch_id', $branchId);
        }

        $processed = 0;
        $updated = 0;
        $totalAccruedInstallments = 0;
        $totalAccruedAmount = 0.0;

        $query->chunkById($chunkSize, function ($loans) use ($calendar, $asOfDate, $dryRun, &$processed, &$updated, &$totalAccruedInstallments, &$totalAccruedAmount): void {
            // Total already paid per loan (soft-deleted rows excluded). The customer owes refundable minus this.
            $totalPaid = MicrofinanceLoanCollection::query()
                ->whereIn('mf_loan_request_id', $loans->pluck('id'))
                ->groupBy('mf_loan_request_id')
                ->selectRaw('mf_loan_request_id, SUM(collected_amount) as paid')
                ->pluck('paid', 'mf_loan_request_id');

            foreach ($loans as $loan) {
                $processed++;

                $installmentAmount = (float) ($loan->installment_amount ?? 0);
                if ($installmentAmount <= 0) {
                    continue;
                }

                $refundOption = (string) ($loan->refund_option ?: 'month');
                $termCount = max((int) ($loan->terms_count ?? 1), 1);
                $meetingDay = $loan->center?->meeting_day;

                $dueCursor = $this->resolveScheduleCursor($calendar, $loan, $refundOption, $termCount, $meetingDay);
                if (!$dueCursor) {
                    continue;
                }

                $graceDays = max((int) ($loan->penalty_grace_days ?? 2), 0);
                $storedArrears = (float) ($loan->arrears_balance ?? 0);
                $newArrears = $storedArrears;
                $accruedInstallments = 0;

                $schedule = $this->buildSchedule($calendar, $loan, $refundOption, $termCount, $meetingDay);
                if ($schedule !== null) {
                    // Installment-count schedule: every one of the loan's terms falls due once.
                    // Holidays push dates forward, so the schedule may run past loan_end_date.
                    $index = count(array_filter($schedule, static fn (\DateTimeImmutable $d): bool => $d < $dueCursor));
                    while ($index < $termCount && $schedule[$index]->modify('+' . $graceDays . ' days') <= $asOfDate) {
                        $newArrears += $installmentAmount;
                        $index++;
                        $accruedInstallments++;
                    }
                    $dueCursor = $index < $termCount
                        ? $schedule[$index]
                        : $calendar->shift($schedule[$termCount - 1], $refundOption, 1, $meetingDay);
                } else {
                    // No end date to anchor the schedule: step from the current due date.
                    while ($dueCursor->modify('+' . $graceDays . ' days') <= $asOfDate && $accruedInstallments < $termCount) {
                        $newArrears += $installmentAmount;
                        $dueCursor = $calendar->shift($dueCursor, $refundOption, 1, $meetingDay);
                        $accruedInstallments++;
                    }
                }

                if ($accruedInstallments > 0) {
                    // Arrears can never be more than what is still left on the contract.
                    $remainingOnContract = max(
                        (float) $loan->refundable_amount - (float) ($totalPaid[$loan->id] ?? 0),
                        0
                    );
                    $newArrears = min($newArrears, max($remainingOnContract, $storedArrears));
                }

                $nextDueDate = $dueCursor->format('Y-m-d');
                $penaltyStartsOn = $dueCursor->modify('+' . ($graceDays + 1) . ' days')->format('Y-m-d');

                // next_payment_date may be later than due_date when the customer paid ahead;
                // keep the later of the two instead of overwriting it.
                $currentNext = $this->toDate($loan->next_payment_date);
                $nextPaymentDate = ($currentNext && $currentNext > $dueCursor) ? $currentNext->format('Y-m-d') : $nextDueDate;

                $needsScheduleSync = $this->dateString($loan->due_date) !== $nextDueDate
                    || $this->dateString($loan->next_payment_date) !== $nextPaymentDate
                    || $this->dateString($loan->penalty_starts_on) !== $penaltyStartsOn;

                if ($accruedInstallments <= 0 && !$needsScheduleSync) {
                    continue;
                }

                if (!$dryRun) {
                    if ($accruedInstallments > 0) {
                        $loan->arrears_balance = round($newArrears, 2);
                    }
                    $loan->setAttribute('due_date', $nextDueDate);
                    $loan->next_payment_date = $nextPaymentDate;
                    $loan->penalty_starts_on = $penaltyStartsOn;
                    $loan->save();
                }

                $updated++;
                $totalAccruedInstallments += $accruedInstallments;
                $totalAccruedAmount += $newArrears - $storedArrears;
            }
        });

        $this->info(sprintf(
            'Microfinance arrears recalculation complete. processed=%d updated=%d accrued_installments=%d accrued_amount=%s date=%s%s',
            $processed,
            $updated,
            $totalAccruedInstallments,
            number_format($totalAccruedAmount, 2, '.', ''),
            $asOfDate->format('Y-m-d'),
            $dryRun ? ' (dry-run)' : ''
        ));

        return self::SUCCESS;
    }

    /**
     * All due dates of the loan (one per term). The first due date is anchored on
     * loan_end_date the same way approval sets it (end = first due + (terms - 1) steps),
     * then each step skips holidays / aligns to the meeting day.
     *
     * @return list<\DateTimeImmutable>|null
     */
    private function buildSchedule(
        LoanScheduleCalendar $calendar,
        MicrofinanceLoanRequest $loan,
        string $refundOption,
        int $termCount,
        ?string $meetingDay
    ): ?array {
        $endDate = $this->toDate($loan->loan_end_date);
        if (!$endDate) {
            return null;
        }

        $unit = match ($refundOption) {
            'day' => 'day',
            'week' => 'week',
            default => 'month',
        };
        $firstDue = $calendar->normalize(
            $endDate->modify('-' . max($termCount - 1, 0) . ' ' . $unit),
            $refundOption,
            $meetingDay
        );

        $schedule = [$firstDue];
        for ($i = 1; $i < $termCount; $i++) {
            $schedule[] = $calendar->shift($schedule[$i - 1], $refundOption, 1, $meetingDay);
        }

        return $schedule;
    }

    private function resolveScheduleCursor(
        LoanScheduleCalendar $calendar,
        MicrofinanceLoanRequest $loan,
        string $refundOption,
        int $termCount,
        ?string $meetingDay
    ): ?\DateTimeImmutable {
        foreach ([$loan->due_date, $loan->next_payment_date] as $candidate) {
            $date = $this->toDate($candidate);
            if ($date) {
                return $calendar->normalize($date, $refundOption, $meetingDay);
            }
        }

        $requestDate = $this->toDate($loan->loan_request_date);
        if ($requestDate) {
            return $calendar->shift($requestDate, $refundOption, 1, $meetingDay);
        }

        $endDate = $this->toDate($loan->loan_end_date);
        if ($endDate) {
            return $termCount <= 1
                ? $endDate
                : $calendar->shift($endDate, $refundOption, 0 - ($termCount - 1), $meetingDay);
        }

        return null;
    }

    private function toDate(mixed $value): ?\DateTimeImmutable
    {
        $string = $this->dateString($value);
        if ($string === null) {
            return null;
        }

        try {
            return new \DateTimeImmutable($string);
        } catch (\Throwable) {
            return null;
        }
    }

    /** Normalise date / datetime / Carbon values to 'Y-m-d' so comparisons are exact. */
    private function dateString(mixed $value): ?string
    {
        if ($value instanceof \DateTimeInterface) {
            return $value->format('Y-m-d');
        }

        $string = trim((string) ($value ?? ''));

        return $string === '' ? null : substr($string, 0, 10);
    }
}
