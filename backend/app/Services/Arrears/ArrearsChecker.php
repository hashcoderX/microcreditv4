<?php

namespace App\Services\Arrears;

use App\Http\Controllers\Api\FinanceController;
use App\Http\Controllers\Api\MortgageController;
use App\Models\Company;
use App\Models\Finance;
use App\Models\FinanceCollection;
use App\Models\MicrofinanceLoanCollection;
use App\Models\MicrofinanceLoanRequest;
use App\Models\Mortgage;
use App\Services\ActivityLog\ActivityLogger;
use App\Services\Microfinance\LoanScheduleCalendar;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;

/**
 * Arrears checker (Super Admin, Company settings).
 *
 * Works out, for every loan, what the arrears SHOULD be today from the repayment schedule and the
 * payment history, and lists the loans whose stored arrears are different. Read-only, except
 * recover(), which fixes the loans the Super Admin picked.
 *
 * Expected arrears per module (same rules as the live screens / night jobs):
 *  - Microfinance: installments due (schedule date + grace passed, or on/before the last payment)
 *    x installment - everything collected, never more than refundable - collected.
 *    All terms due = whole remaining amount. Negative = paid ahead. Paid off = 0.
 *  - Finance leasing: contract schedule rule (FinanceController, owner decision 2026-12-03).
 *  - Speed Draft: unpaid monthly interest not yet added after due date + grace (night job rule).
 *  - Mortgage: contract installments due - paid (same as the Payment History pop-up). Shown only:
 *    the mortgage screens still use another rule, so a fix would be overwritten (owner to decide).
 */
class ArrearsChecker
{
    public const MODULES = ['microfinance', 'finance', 'speed_draft', 'mortgage'];

    /** Differences below this (rounding cents) are not reported. */
    private const TOLERANCE = 0.01;

    /** @var array<int, string>|null */
    private ?array $branchNames = null;

    public function __construct(
        private readonly LoanScheduleCalendar $calendar,
        private readonly FinanceController $finance,
        private readonly MortgageController $mortgage,
    ) {
    }

    public static function businessToday(): Carbon
    {
        return Carbon::parse(Carbon::now((string) config('app.business_timezone', 'Asia/Colombo'))->toDateString())->startOfDay();
    }

    /**
     * @param list<int> $ids only these loans (empty = all)
     * @return array{module: string, as_of: string, checked: int, rows: list<array<string, mixed>>, summary: array<string, mixed>}
     */
    public function check(string $module, ?Carbon $asOf = null, array $ids = [], bool $onlyProblems = true): array
    {
        $asOf = ($asOf ?? self::businessToday())->copy()->startOfDay();

        $all = match ($module) {
            'microfinance' => $this->checkMicrofinance($asOf, $ids),
            'finance' => $this->checkFinance($asOf, $ids, false),
            'speed_draft' => $this->checkFinance($asOf, $ids, true),
            'mortgage' => $this->checkMortgage($asOf, $ids),
            default => throw new \InvalidArgumentException('Unknown module: ' . $module),
        };

        $rows = $onlyProblems ? array_values(array_filter($all, static fn (array $row): bool => $row['problem'] !== null)) : $all;

        $wrong = array_filter($all, static fn (array $row): bool => $row['problem'] !== null && $row['expected'] !== null);

        return [
            'module' => $module,
            'as_of' => $asOf->toDateString(),
            'checked' => count($all),
            'rows' => $rows,
            'summary' => [
                'loans_checked' => count($all),
                'loans_with_problem' => count(array_filter($all, static fn (array $row): bool => $row['problem'] !== null)),
                'can_fix' => count(array_filter($all, static fn (array $row): bool => $row['problem'] !== null && $row['can_fix'])),
                'stored_total' => round(array_sum(array_column($wrong, 'stored')), 2),
                'expected_total' => round(array_sum(array_column($wrong, 'expected')), 2),
                'difference_total' => round(array_sum(array_column($wrong, 'difference')), 2),
            ],
        ];
    }

    /**
     * Fix the chosen loans. Each item carries the stored arrears the Super Admin saw in the preview;
     * a loan is only changed when it still has that value and is still wrong (safe to run twice).
     * The full loan rows are written to storage/app/backups first, and each change goes to the activity log.
     *
     * @param list<array{id: int, stored: float}> $items
     * @return array{backup: ?string, results: list<array{id: int, code: string, result: string, message: string, before?: float, after?: float}>}
     */
    public function recover(string $module, array $items, ?Carbon $asOf = null, ?string $reason = null): array
    {
        if (!in_array($module, self::MODULES, true)) {
            throw new \InvalidArgumentException('Unknown module: ' . $module);
        }
        $asOf = ($asOf ?? self::businessToday())->copy()->startOfDay();

        $seen = [];
        foreach ($items as $item) {
            $seen[(int) $item['id']] = round((float) $item['stored'], 2);
        }
        $ids = array_keys($seen);
        if ($ids === []) {
            return ['backup' => null, 'results' => []];
        }

        $backup = $this->backupRows($module, $ids);
        $results = [];

        foreach ($ids as $id) {
            try {
                $results[] = DB::transaction(function () use ($module, $id, $seen, $asOf, $reason): array {
                    $this->lockLoan($module, $id);
                    $row = $this->check($module, $asOf, [$id], false)['rows'][0] ?? null;

                    if ($row === null) {
                        return ['id' => $id, 'code' => '#' . $id, 'result' => 'skipped', 'message' => 'Loan not found or not active.'];
                    }
                    if (abs($row['stored'] - $seen[$id]) > self::TOLERANCE) {
                        return ['id' => $id, 'code' => $row['code'], 'result' => 'skipped', 'message' => 'Arrears changed since the preview (now ' . number_format($row['stored'], 2) . '). Check again.'];
                    }
                    if ($row['problem'] === null) {
                        return ['id' => $id, 'code' => $row['code'], 'result' => 'skipped', 'message' => 'Already correct.'];
                    }
                    if (!$row['can_fix']) {
                        return ['id' => $id, 'code' => $row['code'], 'result' => 'skipped', 'message' => $row['fix_note'] ?? 'This loan cannot be fixed here.'];
                    }

                    $this->applyFix($module, $id, $row, $asOf);

                    $after = $this->check($module, $asOf, [$id], false)['rows'][0];
                    ActivityLogger::record([
                        'module' => $module === 'mortgage' ? 'mortgage' : ($module === 'microfinance' ? 'microfinance' : 'finance'),
                        'action' => 'arrears_corrected',
                        'category' => 'update',
                        'severity' => 'warning',
                        'subject_type' => $this->subjectType($module),
                        'subject_id' => $id,
                        'subject_label' => $row['code'],
                        'branch_id' => $row['branch_id'],
                        'description' => sprintf(
                            'Arrears checker: %s arrears %s -> %s, next due %s -> %s.',
                            $row['code'],
                            number_format($row['stored'], 2),
                            number_format($after['stored'], 2),
                            $row['stored_due_date'] ?? '-',
                            $after['stored_due_date'] ?? '-'
                        ),
                        'reason' => $reason,
                        'before' => ['arrears' => $row['stored'], 'due_date' => $row['stored_due_date'], 'explanation' => $row['explanation']],
                        'amount_impact' => round($after['stored'] - $row['stored'], 2),
                    ]);

                    return [
                        'id' => $id,
                        'code' => $row['code'],
                        'result' => $after['problem'] === null ? 'fixed' : 'partly_fixed',
                        'message' => $after['problem'] === null ? 'Fixed.' : 'Saved, but still differs: ' . $after['problem'],
                        'before' => $row['stored'],
                        'after' => $after['stored'],
                    ];
                });
            } catch (\Throwable $e) {
                $results[] = ['id' => $id, 'code' => '#' . $id, 'result' => 'failed', 'message' => 'Nothing saved for this loan: ' . $e->getMessage()];
            }
        }

        return ['backup' => $backup, 'results' => $results];
    }

    // ---------------------------------------------------------------- Microfinance

    /** @return list<array<string, mixed>> */
    private function checkMicrofinance(Carbon $asOf, array $ids): array
    {
        $query = MicrofinanceLoanRequest::query()
            ->with('center:id,meeting_day')
            ->whereIn('status', ['approved', 'released'])
            ->whereNull('hold_at')
            ->whereNull('closed_at')
            ->orderBy('id');
        if ($ids !== []) {
            $query->whereIn('id', $ids);
        }
        $loans = $query->get();
        if ($loans->isEmpty()) {
            return [];
        }

        $totals = MicrofinanceLoanCollection::query()
            ->whereIn('mf_loan_request_id', $loans->pluck('id'))
            ->groupBy('mf_loan_request_id')
            ->selectRaw('mf_loan_request_id, SUM(collected_amount) AS paid, MAX(CASE WHEN collected_amount > 0 THEN collection_date END) AS last_paid, MIN(CASE WHEN collected_amount > 0 THEN collection_date END) AS first_paid')
            ->get()
            ->keyBy('mf_loan_request_id');

        $asOfDate = new \DateTimeImmutable($asOf->toDateString());
        $rows = [];

        foreach ($loans as $loan) {
            $paid = round((float) ($totals[$loan->id]->paid ?? 0), 2);
            $lastPaidRaw = $totals[$loan->id]->last_paid ?? null;
            $refundable = round((float) $loan->refundable_amount, 2);
            $stored = round((float) ($loan->arrears_balance ?? 0), 2);
            $storedDue = $this->dateOnly($loan->due_date);
            $row = $this->baseRow(
                (int) $loan->id,
                (string) ($loan->loan_code ?: '#' . $loan->id),
                (string) ($loan->customer_name ?? ''),
                (int) $loan->branch_id,
                (string) $loan->status,
                $stored,
                $storedDue
            );

            if ($loan->status === 'released') {
                $row['explanation'] = ['Paid off (released): nothing is owed, so arrears must be 0.'];

                $rows[] = $this->finish($row, 0.0, $storedDue);
                continue;
            }

            $installment = round((float) ($loan->installment_amount ?? 0), 2);
            $terms = max((int) ($loan->terms_count ?? 1), 1);
            $refundOption = (string) ($loan->refund_option ?: 'month');
            $meetingDay = $loan->center?->meeting_day;
            $grace = max((int) ($loan->penalty_grace_days ?? 2), 0);
            $schedule = $this->calendar->loanDueDates($this->dateOnly($loan->loan_end_date), $refundOption, $terms, $meetingDay);

            if ($installment <= 0 || $schedule === null) {
                $row['explanation'] = [$installment <= 0 ? 'Installment amount is 0.' : 'Loan has no end date, so the schedule cannot be built.'];
                $row['problem'] = 'Cannot check';
                $row['can_fix'] = false;
                $row['fix_note'] = 'Fix the loan details (installment / end date) first.';
                $rows[] = $row;
                continue;
            }

            // Payment posting adds every installment due on or before the payment date (up to the end date),
            // the night job adds the rest once the grace days have passed.
            $paidCap = null;
            if ($lastPaidRaw) {
                $paidCap = new \DateTimeImmutable(substr((string) $lastPaidRaw, 0, 10));
                $end = $this->dateOnly($loan->loan_end_date);
                if ($end && new \DateTimeImmutable($end) < $paidCap) {
                    $paidCap = new \DateTimeImmutable($end);
                }
            }
            $dueCount = 0;
            foreach ($schedule as $date) {
                if ($date->modify('+' . $grace . ' days') <= $asOfDate || ($paidCap && $date <= $paidCap)) {
                    $dueCount++;
                } else {
                    break;
                }
            }

            $remaining = round(max($refundable - $paid, 0), 2);
            $dueTotal = round($dueCount * $installment, 2);
            $expected = $dueCount >= $terms ? $remaining : round(min($dueTotal - $paid, $remaining), 2);
            $nextDue = $dueCount < $terms
                ? $schedule[$dueCount]
                : $this->calendar->shift($schedule[$terms - 1], $refundOption, 1, $meetingDay);

            $row['explanation'] = [
                sprintf('%d of %d installments due (date + %d grace days passed, or paid on/after the date) x %s = %s',
                    $dueCount, $terms, $grace, $this->money($installment), $this->money($dueTotal)),
                sprintf('Collected so far (penalties included): %s. Refundable %s, still owed %s.',
                    $this->money($paid), $this->money($refundable), $this->money($remaining)),
                $dueCount >= $terms
                    ? 'All installments are due, so the whole amount still owed is arrears.'
                    : sprintf('Arrears = %s - %s = %s%s', $this->money($dueTotal), $this->money($paid), $this->money($expected), $expected < 0 ? ' (paid ahead)' : ''),
            ];
            // The schedule is anchored on loan_end_date. If that date is wrong, the expected value is wrong too:
            // then show the evidence and leave the decision to the owner (no fix from here).
            $firstDue = $schedule[0];
            $firstPaidRaw = $totals[$loan->id]->first_paid ?? null;
            $requestDate = $this->dateOnly($loan->loan_request_date);
            $loanStart = $requestDate ? new \DateTimeImmutable($requestDate) : null;
            if ($firstPaidRaw) {
                $firstPaid = new \DateTimeImmutable(substr((string) $firstPaidRaw, 0, 10));
                $loanStart = $loanStart === null || $firstPaid < $loanStart ? $firstPaid : $loanStart;
                if ($firstPaid < $this->calendar->shift($firstDue, $refundOption, -1)->modify('-3 days')) {
                    $row['warnings'][] = sprintf('Payments started on %s, long before the first due date %s. The loan end date (%s) may be wrong.',
                        $firstPaid->format('Y-m-d'), $firstDue->format('Y-m-d'), $this->dateOnly($loan->loan_end_date));
                    $row['schedule_doubt'] = true;
                }
            }
            if ($loanStart && $firstDue < $loanStart->modify('-1 day')) {
                $row['warnings'][] = sprintf('First due date %s is before the loan started (%s). The loan end date (%s) may be wrong.',
                    $firstDue->format('Y-m-d'), $loanStart->format('Y-m-d'), $this->dateOnly($loan->loan_end_date));
                $row['schedule_doubt'] = true;
            }
            if (!empty($row['schedule_doubt'])) {
                $row['can_fix'] = false;
                $row['fix_note'] = 'The schedule does not match the loan dates. Check the loan end date with the owner before changing arrears.';
            }
            unset($row['schedule_doubt']);

            if (abs($installment * $terms - $refundable) > 1) {
                $row['warnings'][] = sprintf('Installment x terms (%s) does not match refundable (%s). Check the loan amounts.',
                    $this->money($installment * $terms), $this->money($refundable));
            }
            if ($paid >= $refundable - 0.01) {
                $row['warnings'][] = 'Paid in full but still active. Status should be paid off (released).';
                $row['can_fix'] = false;
                $row['fix_note'] = 'Paid in full but still active: check the loan status, not only the arrears.';
            }

            $rows[] = $this->finish($row, $expected, $nextDue->format('Y-m-d'));
        }

        return $rows;
    }

    // ---------------------------------------------------------------- Finance + Speed Draft

    /** @return list<array<string, mixed>> */
    private function checkFinance(Carbon $asOf, array $ids, bool $speedDraft): array
    {
        $query = Finance::query()
            ->with('customer:id,customer_code,first_name,last_name')
            ->where('product_type', $speedDraft ? 'like' : 'not like', '%draft%')
            ->whereIn('status', ['active', 'settled'])
            ->orderBy('id');
        if ($ids !== []) {
            $query->whereIn('id', $ids);
        }

        $rows = [];
        foreach ($query->get() as $finance) {
            $stored = round((float) ($finance->arrears ?? 0), 2);
            $storedDue = $this->dateOnly($finance->due_date);
            $row = $this->baseRow(
                (int) $finance->id,
                '#' . $finance->id . ($finance->customer?->customer_code ? ' (' . $finance->customer->customer_code . ')' : ''),
                trim(($finance->customer?->first_name ?? '') . ' ' . ($finance->customer?->last_name ?? '')),
                (int) $finance->branch_id,
                (string) $finance->status,
                $stored,
                $storedDue
            );

            if ($finance->status === 'settled') {
                $row['explanation'] = ['Settled: nothing is owed, so arrears must be 0.'];
                $rows[] = $this->finish($row, 0.0, $storedDue);
                continue;
            }

            if ($speedDraft) {
                $latestArrears = FinanceCollection::query()
                    ->where('finance_id', $finance->id)
                    ->orderByDesc('payment_date')
                    ->orderByDesc('id')
                    ->value('arrears');
                $latestArrears = round(max((float) ($latestArrears ?? 0), 0), 2);
                $additions = $this->finance->applySpeedDraftAutoArrears($finance, $asOf, false);

                if ($additions !== []) {
                    $last = $additions[count($additions) - 1];
                    $expected = round((float) $last['arrears_after'], 2);
                    $row['explanation'] = [sprintf('%d monthly interest charge(s) not paid after due date + grace and not yet added (total %s).',
                        count($additions), $this->money(array_sum(array_column($additions, 'interest'))))];
                    foreach ($additions as $addition) {
                        $row['explanation'][] = sprintf('Due %s: interest %s on draft value %s', $addition['due_date'], $this->money($addition['interest']), $this->money($addition['draft_value_before']));
                    }
                    $nextDue = Carbon::parse($last['due_date'])->addMonthNoOverflow()->toDateString();
                } else {
                    $expected = $latestArrears;
                    $row['explanation'] = ['Arrears on the latest payment history row: ' . $this->money($latestArrears) . '.'];
                    $nextDue = $storedDue;
                }

                $rows[] = $this->finish($row, $expected, $nextDue);
                continue;
            }

            $state = $this->finance->contractArrearsCheck($finance, $asOf);
            $row['explanation'] = [
                sprintf('%d contract installment(s) past due date + %d grace days = %s', $state['accrued_count'], $state['grace_days'], $this->money($state['due_total'])),
                'Paid up to ' . $asOf->toDateString() . ': ' . $this->money($state['paid_total']) . '.',
                $state['whole_balance_due']
                    ? 'Contract ended (' . $state['schedule_end_date'] . '): the whole balance is arrears.'
                    : sprintf('Arrears = %s - %s, kept between 0 and the balance = %s', $this->money($state['due_total']), $this->money($state['paid_total']), $this->money($state['arrears'])),
            ];

            $rows[] = $this->finish($row, round((float) $state['arrears'], 2), $state['next_due_date']);
        }

        return $rows;
    }

    // ---------------------------------------------------------------- Mortgage

    /** @return list<array<string, mixed>> */
    private function checkMortgage(Carbon $asOf, array $ids): array
    {
        $query = Mortgage::query()
            ->with('customer:id,customer_code,first_name,last_name')
            ->whereNotIn('status', ['draft', 'submitted', 'rejected'])
            ->orderBy('id');
        if ($ids !== []) {
            $query->whereIn('id', $ids);
        }

        $rows = [];
        foreach ($query->get() as $mortgage) {
            $stored = round((float) ($mortgage->arrears_amount ?? 0), 2);
            $storedDue = $this->dateOnly($mortgage->due_date);
            $row = $this->baseRow(
                (int) $mortgage->id,
                '#' . $mortgage->id . ($mortgage->customer?->customer_code ? ' (' . $mortgage->customer->customer_code . ')' : ''),
                trim(($mortgage->customer?->first_name ?? '') . ' ' . ($mortgage->customer?->last_name ?? '')),
                (int) $mortgage->branch_id,
                (string) $mortgage->status,
                $stored,
                $storedDue
            );

            if ($mortgage->status === 'settled') {
                $row['explanation'] = ['Settled: nothing is owed, so arrears must be 0.'];
                $rows[] = $this->finish($row, 0.0, $storedDue);
                continue;
            }

            $state = $this->mortgage->contractArrearsCheck($mortgage, $asOf);
            $row['explanation'] = [
                sprintf('%d of %d contract installment(s) past due date + %d grace days = %s', $state['installments_due'], $state['installments_total'], $state['grace_days'], $this->money($state['due_total'])),
                sprintf('Paid so far: %s. Contract total %s, still owed %s.', $this->money($state['paid_total']), $this->money($state['contract_total']), $this->money($state['balance'])),
                sprintf('Arrears = %s - %s, kept between 0 and what is owed = %s', $this->money($state['due_total']), $this->money($state['paid_total']), $this->money($state['arrears'])),
                'The mortgage screens use another rule (unpaid schedule rows): ' . $this->money($state['screen_arrears']) . '.',
            ];

            $row = $this->finish($row, round((float) $state['arrears'], 2), $state['next_due_date'] ?? $storedDue);
            $row['can_fix'] = false;
            $row['fix_note'] = 'Mortgage arrears are recalculated by the mortgage screens with a different rule, so a fix here would be overwritten. The owner must choose one rule first.';
            $rows[] = $row;
        }

        return $rows;
    }

    // ---------------------------------------------------------------- Fixing

    private function lockLoan(string $module, int $id): void
    {
        match ($module) {
            'microfinance' => MicrofinanceLoanRequest::query()->whereKey($id)->lockForUpdate()->first(),
            'finance', 'speed_draft' => Finance::query()->whereKey($id)->lockForUpdate()->first(),
            'mortgage' => Mortgage::query()->whereKey($id)->lockForUpdate()->first(),
        };
    }

    /** @param array<string, mixed> $row */
    private function applyFix(string $module, int $id, array $row, Carbon $asOf): void
    {
        if ($module === 'microfinance') {
            /** @var MicrofinanceLoanRequest $loan */
            $loan = MicrofinanceLoanRequest::query()->whereKey($id)->firstOrFail();
            $loan->arrears_balance = round((float) $row['expected'], 2);
            if ($loan->status === 'approved' && $row['expected_due_date']) {
                // Move the schedule cursor with the arrears, so the night job does not add the same installments again.
                $due = $row['expected_due_date'];
                $grace = max((int) ($loan->penalty_grace_days ?? 2), 0);
                $currentNext = $this->dateOnly($loan->next_payment_date);
                $loan->setAttribute('due_date', $due);
                $loan->next_payment_date = ($currentNext && $currentNext > $due) ? $currentNext : $due;
                $loan->penalty_starts_on = Carbon::parse($due)->addDays($grace + 1)->toDateString();
            }
            $loan->save();

            return;
        }

        if ($module === 'finance' || $module === 'speed_draft') {
            /** @var Finance $finance */
            $finance = Finance::query()->whereKey($id)->firstOrFail();
            if ($finance->status === 'settled') {
                $finance->forceFill(['arrears' => 0])->save();

                return;
            }
            if ($module === 'finance') {
                // Same code as the night job: arrears, due date and contract total from the payment history.
                $this->finance->refreshFinanceArrears($finance, $asOf);

                return;
            }
            $additions = $this->finance->applySpeedDraftAutoArrears($finance, $asOf, true);
            if ($additions === []) {
                $finance->forceFill(['arrears' => number_format((float) $row['expected'], 2, '.', '')])->save();
            }

            return;
        }

        throw new \RuntimeException('Mortgage arrears cannot be fixed here yet.');
    }

    /**
     * Full copies of the loan rows before any change: storage/app/backups/arrears_checker_<module>_<YYYYMMDD_HHMMSS>.json
     *
     * @param list<int> $ids
     */
    private function backupRows(string $module, array $ids): string
    {
        $table = match ($module) {
            'microfinance' => 'mf_loan_requests',
            'finance', 'speed_draft' => 'finances',
            'mortgage' => 'mortgages',
        };
        File::ensureDirectoryExists(storage_path('app/backups'));
        // Never overwrite an earlier backup (two fixes in the same second).
        $base = 'arrears_checker_' . $module . '_' . now()->format('Ymd_His');
        $name = $base . '.json';
        for ($n = 2; File::exists(storage_path('app/backups/' . $name)); $n++) {
            $name = $base . '_' . $n . '.json';
        }
        // No backup, no change: a failed write stops the whole fix.
        if (File::put(storage_path('app/backups/' . $name), json_encode([
            'table' => $table,
            'taken_at' => now()->toDateTimeString(),
            'rows' => DB::table($table)->whereIn('id', $ids)->get(),
        ], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE)) === false) {
            throw new \RuntimeException('Could not write the backup file. Nothing was changed.');
        }

        return 'storage/app/backups/' . $name;
    }

    // ---------------------------------------------------------------- Helpers

    /** @return array<string, mixed> */
    private function baseRow(int $id, string $code, string $customer, int $branchId, string $status, float $stored, ?string $storedDue): array
    {
        return [
            'id' => $id,
            'code' => $code,
            'customer' => $customer,
            'branch_id' => $branchId ?: null,
            'branch' => $this->branchName($branchId),
            'status' => $status,
            'stored' => $stored,
            'expected' => null,
            'difference' => null,
            'stored_due_date' => $storedDue,
            'expected_due_date' => null,
            'problem' => null,
            'can_fix' => true,
            'fix_note' => null,
            'explanation' => [],
            'warnings' => [],
        ];
    }

    /**
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    private function finish(array $row, float $expected, ?string $expectedDue): array
    {
        $row['expected'] = round($expected, 2);
        $row['difference'] = round($row['stored'] - $row['expected'], 2);
        $row['expected_due_date'] = $expectedDue;

        $problems = [];
        if (abs($row['difference']) > self::TOLERANCE) {
            $problems[] = $row['difference'] > 0 ? 'Arrears too high' : 'Arrears too low';
        }
        if ($row['status'] !== 'released' && $row['status'] !== 'settled' && $expectedDue !== null && $row['stored_due_date'] !== $expectedDue) {
            $problems[] = 'Next due date wrong';
        }
        $row['problem'] = $problems === [] ? null : implode(', ', $problems);

        return $row;
    }

    private function branchName(int $branchId): ?string
    {
        if ($this->branchNames === null) {
            $this->branchNames = Company::query()->pluck('name', 'id')->map(static fn ($name) => (string) $name)->all();
        }

        return $this->branchNames[$branchId] ?? null;
    }

    private function subjectType(string $module): string
    {
        return match ($module) {
            'microfinance' => MicrofinanceLoanRequest::class,
            'mortgage' => Mortgage::class,
            default => Finance::class,
        };
    }

    private function dateOnly(mixed $value): ?string
    {
        if ($value instanceof \DateTimeInterface) {
            return $value->format('Y-m-d');
        }
        $string = trim((string) ($value ?? ''));

        return $string === '' ? null : substr($string, 0, 10);
    }

    private function money(float $value): string
    {
        return number_format($value, 2);
    }
}
