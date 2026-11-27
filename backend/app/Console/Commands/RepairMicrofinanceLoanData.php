<?php

namespace App\Console\Commands;

use App\Models\MicrofinanceLoanCollection;
use App\Models\MicrofinanceLoanRequest;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * One-off pre-go-live repair of microfinance loan data. Dry-run unless --apply is given.
 *
 *  1. Known bad loans (wrong refundable/installment, loan amount or rate). Each fix is
 *     guarded by the exact wrong values, so it is skipped if the loan was already fixed.
 *  2. Re-split payments into capital/interest for the loans fixed in step 1.
 *  3. loan_balance / arrears / status reconcile: paid-off ('released') loans owe nothing;
 *     active loans' loan_balance = loan amount - capital collected (+ applied extra charges).
 *  4. Duplicate loan codes: the oldest loan keeps the code, later ones get the next free code.
 */
class RepairMicrofinanceLoanData extends Command
{
    protected $signature = 'microfinance:repair-loan-data {--apply : Persist changes (default is dry-run).}';

    protected $description = 'Repairs known microfinance loan data issues before go-live (dry-run by default).';

    /** id => [loan_code, guard (current wrong values), fix (new values)] */
    private const KNOWN_FIXES = [
        // 26-day month used instead of the loan's 30-day month.
        118 => ['RL-TDM-DL-001-L0056', ['refundable_amount' => 36923.08], ['refundable_amount' => 36000.00, 'installment_amount' => 600.00]],
        19 => ['RL-TDM-DL-002-L0009', ['refundable_amount' => 146153.85], ['refundable_amount' => 140000.00, 'installment_amount' => 1166.67]],
        66 => ['RL-TDM-DL-002-L0038', ['refundable_amount' => 49230.77], ['refundable_amount' => 48000.00, 'installment_amount' => 800.00]],
        97 => ['RL-TDM-DL-001-L0040', ['refundable_amount' => 61538.46], ['refundable_amount' => 60000.00, 'installment_amount' => 1000.00]],
        // Loan amount field wrong; charges (0.7% / 1% / 0.3%) and payments prove the real amount.
        23 => ['RL-TDM-DL-002-L0013', ['loan_amount' => 50000.00], ['loan_amount' => 30000.00, 'net_disbursed_amount' => 30000.00]],
        44 => ['RL-TDM-DL-002-L0024', ['loan_amount' => 30000.00], ['loan_amount' => 20000.00, 'net_disbursed_amount' => 20000.00]],
        28 => ['RL-TDM-DL-001-L0002', ['loan_amount' => 50000.00], ['loan_amount' => 100000.00, 'net_disbursed_amount' => 100000.00]],
        // Rate stored as 10% x 26/30; refundable/payments match the product's 10%.
        128 => ['RL-TDM-DL-001-L0063', ['interest_rate' => 8.666666], ['interest_rate' => 10.0]],
        134 => ['RL-TDM-DL-002-L0059', ['interest_rate' => 8.666666], ['interest_rate' => 10.0]],
    ];

    private bool $apply = false;

    public function handle(): int
    {
        $this->apply = (bool) $this->option('apply');
        $this->warn($this->apply ? 'APPLY MODE: changes will be saved.' : 'DRY RUN: no changes saved. Re-run with --apply to persist.');

        DB::beginTransaction();
        try {
            $resplitIds = $this->applyKnownFixes();
            $this->resplitCollections($resplitIds);
            $this->capOverRecordedPenalties();
            $this->fixKnownCollectionDates();
            $this->reconcileBalances();
            $this->fixDuplicateLoanCodes();
        } catch (\Throwable $e) {
            DB::rollBack();
            $this->error('Failed, nothing saved: ' . $e->getMessage());
            return self::FAILURE;
        }

        if ($this->apply) {
            DB::commit();
            $this->info('All changes committed.');
        } else {
            DB::rollBack();
            $this->warn('Dry run finished, all changes rolled back.');
        }

        return self::SUCCESS;
    }

    private function applyKnownFixes(): array
    {
        $this->line('');
        $this->info('1) Known loan corrections');
        $rows = [];
        $fixedIds = [];

        foreach (self::KNOWN_FIXES as $id => [$code, $guard, $fix]) {
            $loan = MicrofinanceLoanRequest::query()->find($id);
            if (!$loan || strtoupper((string) $loan->loan_code) !== $code) {
                $rows[] = [$id, $code, 'SKIP (loan not found / code differs)', ''];
                continue;
            }

            $matches = true;
            foreach ($guard as $field => $value) {
                if (abs((float) $loan->{$field} - $value) > 0.005) {
                    $matches = false;
                }
            }
            if (!$matches) {
                $rows[] = [$id, $code, 'SKIP (already corrected)', ''];
                continue;
            }

            $before = [];
            foreach ($fix as $field => $value) {
                $before[] = "$field " . (float) $loan->{$field} . ' -> ' . $value;
                $loan->{$field} = $value;
            }
            $loan->save();
            $fixedIds[] = $id;
            $rows[] = [$id, $code, 'FIXED', implode('; ', $before)];
        }

        $this->table(['id', 'loan', 'result', 'change'], $rows);

        // Loans whose principal/interest split depends on the corrected figures.
        return array_values(array_intersect($fixedIds, [118, 19, 66, 97, 23, 44, 28]));
    }

    private function resplitCollections(array $loanIds): void
    {
        $this->line('');
        $this->info('2) Re-split payments (capital / interest) for corrected loans');
        $rows = [];

        foreach ($loanIds as $id) {
            $loan = MicrofinanceLoanRequest::query()->find($id);
            $loanAmount = (float) $loan->loan_amount;
            $terms = max((int) $loan->terms_count, 1);
            $interestPerInstallment = round(max((float) $loan->refundable_amount - $loanAmount, 0) / $terms, 2);

            $capitalSoFar = 0.0;
            $changed = 0;
            $collected = 0.0;
            $interestTotal = 0.0;

            $collections = MicrofinanceLoanCollection::query()
                ->where('mf_loan_request_id', $id)
                ->orderBy('collection_date')
                ->orderBy('id')
                ->get();

            foreach ($collections as $c) {
                $remaining = max((float) $c->collected_amount - (float) $c->penalty_amount, 0);
                $interest = min($remaining, $interestPerInstallment);
                $capital = $remaining - $interest;
                $outstanding = max($loanAmount - $capitalSoFar, 0);
                if ($capital > $outstanding) {
                    $interest += $capital - $outstanding;
                    $capital = $outstanding;
                }
                $capital = round($capital, 2);
                $interest = round($interest, 2);

                if (abs((float) $c->capital_amount - $capital) > 0.004 || abs((float) $c->interest_amount - $interest) > 0.004) {
                    $c->capital_amount = $capital;
                    $c->interest_amount = $interest;
                    $c->save();
                    $changed++;
                }

                $capitalSoFar += $capital;
                $collected += (float) $c->collected_amount;
                $interestTotal += $interest;
            }

            $overpaid = round(max($collected - (float) $loan->refundable_amount, 0), 2);
            $rows[] = [$id, $loan->loan_code, $collections->count(), $changed, number_format($capitalSoFar, 2), number_format($interestTotal, 2), $overpaid > 0 ? number_format($overpaid, 2) : '-'];
        }

        $this->table(['id', 'loan', 'payments', 'rows changed', 'capital total', 'interest total', 'OVERPAID'], $rows);
    }

    /**
     * Some payments stored a penalty larger than the money received (e.g. 10,000 paid,
     * 34,144.45 penalty). The penalty actually taken is what was left after capital and
     * interest, so cap it to that. This only corrects the split; amounts paid are unchanged.
     */
    private function capOverRecordedPenalties(): void
    {
        $this->line('');
        $this->info('2b) Cap penalties that are larger than the payment');

        $rows = MicrofinanceLoanCollection::query()
            ->whereRaw('capital_amount + interest_amount + penalty_amount > collected_amount + 0.01')
            ->get();

        $loansTouched = [];
        $overstated = 0.0;
        foreach ($rows as $c) {
            $taken = round(max((float) $c->collected_amount - (float) $c->capital_amount - (float) $c->interest_amount, 0), 2);
            $overstated += (float) $c->penalty_amount - $taken;
            $loansTouched[$c->mf_loan_request_id] = true;
            $c->penalty_amount = $taken;
            $c->save();
        }

        $this->line(sprintf('Payment rows corrected: %d | loans: %d | penalty over-recorded removed: %s',
            $rows->count(), count($loansTouched), number_format($overstated, 2)));
    }

    /** Payment dates typed wrongly (guarded by id + exact wrong date). */
    private function fixKnownCollectionDates(): void
    {
        $this->line('');
        $this->info('2c) Wrong payment dates');

        // RL-TDM-DL-002-L0058: entered on 2026-10-03 in sequence before 2026-09-10; loan opened 2026-09-07.
        $fixes = [4197 => [133, '2027-09-08', '2026-09-08']];
        $rows = [];
        foreach ($fixes as $id => [$loanId, $wrong, $correct]) {
            $c = MicrofinanceLoanCollection::query()->where('id', $id)->where('mf_loan_request_id', $loanId)->first();
            if (!$c || substr((string) $c->collection_date, 0, 10) !== $wrong) {
                $rows[] = [$id, $wrong, $correct, 'SKIP (already corrected)'];
                continue;
            }
            $c->collection_date = $correct;
            $c->save();
            $rows[] = [$id, $wrong, $correct, 'FIXED'];
        }

        $this->table(['payment id', 'wrong date', 'correct date', 'result'], $rows);
    }

    private function reconcileBalances(): void
    {
        $this->line('');
        $this->info('3) Reconcile loan_balance / arrears / status');

        $capitalByLoan = MicrofinanceLoanCollection::query()
            ->selectRaw('mf_loan_request_id, SUM(capital_amount) as capital, SUM(collected_amount) as collected, COUNT(*) as n')
            ->groupBy('mf_loan_request_id')
            ->get()
            ->keyBy('mf_loan_request_id');

        $extraByLoan = DB::table('accounting_loan_extra_charges')
            ->whereNotNull('mf_loan_request_id')
            ->where('apply_to_loan_balance', true)
            ->selectRaw('mf_loan_request_id, SUM(amount) as total')
            ->groupBy('mf_loan_request_id')
            ->pluck('total', 'mf_loan_request_id');

        $rows = [];
        $balanceDelta = 0.0;
        $arrearsDelta = 0.0;

        MicrofinanceLoanRequest::query()
            ->whereIn('status', ['approved', 'released', 'hold'])
            ->orderBy('id')
            ->each(function (MicrofinanceLoanRequest $loan) use ($capitalByLoan, $extraByLoan, &$rows, &$balanceDelta, &$arrearsDelta): void {
                $capital = (float) ($capitalByLoan[$loan->id]->capital ?? 0);
                $hasPayments = (int) ($capitalByLoan[$loan->id]->n ?? 0) > 0;
                $principal = round(max((float) $loan->loan_amount - $capital, 0), 2);
                $extra = (float) ($extraByLoan[$loan->id] ?? 0);

                $oldStatus = (string) $loan->status;
                $oldBalance = $loan->loan_balance === null ? null : round((float) $loan->loan_balance, 2);
                $oldArrears = round((float) $loan->arrears_balance, 2);

                $newStatus = $oldStatus;
                $paidInFull = (float) ($capitalByLoan[$loan->id]->collected ?? 0) >= ((float) $loan->refundable_amount - 0.01);
                if ($oldStatus === 'approved' && $hasPayments && ($principal <= 0.01 || $paidInFull)) {
                    $newStatus = 'released'; // capital fully repaid, or full contract amount received
                }

                if ($newStatus === 'released') {
                    $newBalance = 0.0;
                    $newArrears = 0.0;
                } else {
                    $newBalance = round($principal + $extra, 2);
                    // Arrears can never be more than what the customer still owes.
                    $owed = round(max((float) $loan->refundable_amount - (float) ($capitalByLoan[$loan->id]->collected ?? 0), 0), 2);
                    $newArrears = min($oldArrears, $owed);
                }

                $balanceChanged = $oldBalance === null || abs($oldBalance - $newBalance) > 0.004;
                $arrearsChanged = abs($oldArrears - $newArrears) > 0.004;
                if (!$balanceChanged && !$arrearsChanged && $newStatus === $oldStatus) {
                    return;
                }

                $loan->setAttribute('loan_balance', number_format($newBalance, 2, '.', ''));
                $loan->arrears_balance = $newArrears;
                $loan->status = $newStatus;
                $loan->save();

                $balanceDelta += $newBalance - (float) ($oldBalance ?? 0);
                $arrearsDelta += $newArrears - $oldArrears;
                $rows[] = [
                    $loan->id, $loan->loan_code ?: '-',
                    $oldStatus === $newStatus ? $oldStatus : "$oldStatus -> $newStatus",
                    $oldBalance === null ? 'NULL' : number_format($oldBalance, 2), number_format($newBalance, 2),
                    number_format($oldArrears, 2), number_format($newArrears, 2),
                ];
            });

        $this->table(['id', 'loan', 'status', 'balance before', 'balance after', 'arrears before', 'arrears after'], $rows);
        $this->line(sprintf('Loans changed: %d | loan_balance total change: %s | arrears total change: %s',
            count($rows), number_format($balanceDelta, 2), number_format($arrearsDelta, 2)));
    }

    private function fixDuplicateLoanCodes(): void
    {
        $this->line('');
        $this->info('4) Duplicate loan codes (oldest loan keeps its code)');

        $duplicates = MicrofinanceLoanRequest::query()
            ->whereNotNull('loan_code')
            ->select('loan_code')
            ->groupBy('loan_code')
            ->havingRaw('COUNT(*) > 1')
            ->pluck('loan_code');

        $rows = [];
        foreach ($duplicates as $code) {
            $loans = MicrofinanceLoanRequest::query()->where('loan_code', $code)->orderBy('id')->get();
            foreach ($loans->slice(1) as $loan) {
                if (preg_match('/^(.*)-L\d+$/', (string) $code, $m) !== 1) {
                    $rows[] = [$loan->id, $code, 'SKIP (unrecognised format)', $loan->customer_name];
                    continue;
                }
                $newCode = $this->nextCode($m[1]);
                if (strtoupper((string) $loan->reference_no) === strtoupper((string) $code)) {
                    $loan->reference_no = $newCode;
                }
                $loan->loan_code = $newCode;
                $loan->save();
                $rows[] = [$loan->id, $code, $newCode, $loan->customer_name];
            }
        }

        $this->table(['id', 'old code', 'new code', 'customer'], $rows);
    }

    private function nextCode(string $prefix): string
    {
        $pattern = '/^' . preg_quote($prefix, '/') . '-L(\d+)$/';
        $max = 0;
        MicrofinanceLoanRequest::query()
            ->where(fn ($q) => $q->where('loan_code', 'like', $prefix . '-L%')->orWhere('reference_no', 'like', $prefix . '-L%'))
            ->get(['loan_code', 'reference_no'])
            ->each(function ($row) use ($pattern, &$max): void {
                foreach ([$row->loan_code, $row->reference_no] as $c) {
                    if (preg_match($pattern, strtoupper(trim((string) $c)), $m) === 1) {
                        $max = max($max, (int) $m[1]);
                    }
                }
            });

        return sprintf('%s-L%04d', $prefix, $max + 1);
    }
}
