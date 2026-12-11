<?php

namespace App\Console\Commands;

use App\Models\MicrofinanceLoanCollection;
use App\Models\MicrofinanceLoanRequest;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * Early settlements made before 2026-12-11 saved the interest deduction only in the
 * payment note ("interest_discount=..."). So "customer owes = refundable − collected"
 * still showed the deduction as owed.
 *
 * This saves the deduction on the settlement payment and lowers refundable by it
 * (MicrofinanceLoanRequest::applySettlementDiscounts). Dry run by default.
 *
 * Guards: only payments with an EARLY_SETTLEMENT note and no saved deduction yet, and
 * only when the loan's "owed" amount equals the deduction in the note exactly.
 * Running it twice changes nothing.
 */
class BackfillEarlySettlementDiscounts extends Command
{
    protected $signature = 'microfinance:backfill-settlement-discounts {--apply : Save the changes (default is a dry run)}';

    protected $description = 'Save early settlement interest deductions and lower refundable by them (dry run by default).';

    public function handle(): int
    {
        $apply = (bool) $this->option('apply');
        $this->warn($apply ? 'APPLY MODE: changes will be saved.' : 'DRY RUN: nothing is saved. Run again with --apply to save.');

        $payments = MicrofinanceLoanCollection::query()
            ->where('note', 'like', '%EARLY_SETTLEMENT%')
            ->where('settlement_discount_amount', 0)
            ->orderBy('id')
            ->get();

        $rows = [];
        $changed = 0;

        DB::beginTransaction();
        try {
            foreach ($payments as $payment) {
                $loan = MicrofinanceLoanRequest::query()->whereKey($payment->mf_loan_request_id)->lockForUpdate()->first();
                if (!$loan) {
                    continue;
                }

                $discount = preg_match('/interest_discount=([0-9]+(?:\.[0-9]+)?)/', (string) $payment->note, $m) ? round((float) $m[1], 2) : 0.0;
                $collected = round((float) MicrofinanceLoanCollection::query()->where('mf_loan_request_id', $loan->id)->sum('collected_amount'), 2);
                $refundableBefore = round((float) $loan->refundable_amount, 2);
                $owedBefore = round($refundableBefore - $collected, 2);

                $result = 'OK';
                if ($discount <= 0) {
                    $result = 'SKIP (no deduction in note)';
                } elseif ($loan->original_refundable_amount !== null) {
                    $result = 'SKIP (loan already has a saved deduction)';
                } elseif ((string) $loan->status !== 'released') {
                    $result = 'SKIP (loan is not paid off – check by hand)';
                } elseif (abs($owedBefore - $discount) > 0.01) {
                    $result = 'SKIP (owed ' . number_format($owedBefore, 2) . ' ≠ deduction – check by hand)';
                }

                $refundableAfter = $refundableBefore;
                if ($result === 'OK') {
                    $payment->forceFill(['settlement_discount_amount' => $discount])->save();
                    $loan->applySettlementDiscounts();
                    $loan->save();
                    $refundableAfter = round((float) $loan->refundable_amount, 2);
                    $changed++;
                }

                $rows[] = [
                    $loan->id,
                    $loan->loan_code,
                    $payment->id,
                    number_format($discount, 2),
                    number_format($refundableBefore, 2) . ' -> ' . number_format($refundableAfter, 2),
                    number_format($collected, 2),
                    number_format($owedBefore, 2) . ' -> ' . number_format(round($refundableAfter - $collected, 2), 2),
                    $result,
                ];
            }

            if ($apply) {
                DB::commit();
            } else {
                DB::rollBack();
            }
        } catch (\Throwable $e) {
            DB::rollBack();
            $this->error('Failed, nothing saved: ' . $e->getMessage());

            return self::FAILURE;
        }

        if ($rows === []) {
            $this->info('Nothing to do: every early settlement deduction is already saved.');

            return self::SUCCESS;
        }

        $this->table(['loan id', 'loan code', 'payment id', 'deduction', 'refundable', 'collected', 'owed', 'result'], $rows);
        $this->info("{$changed} loan(s) " . ($apply ? 'changed.' : 'would change (dry run, nothing saved).'));

        return self::SUCCESS;
    }
}
