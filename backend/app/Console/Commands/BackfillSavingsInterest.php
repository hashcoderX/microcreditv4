<?php

namespace App\Console\Commands;

use App\Models\SavingsAccount;
use App\Models\SavingsAccountTransaction;
use Carbon\Carbon;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * One-off back-fill of month-end interest that was never recorded. Dry-run unless --apply.
 *
 * Owner decisions (2026-12-03):
 *  - Basis: month-end balance x the account's own yearly rate / 12, compounded monthly
 *    (each month's interest is part of the balance from the next month).
 *  - From the first deposit (opening deposit or first transaction, whichever is earlier) to --until.
 *  - One "interest_credit" row per month, dated the last day of the month, reference INT-YYYYMM
 *    (the same reference the month-end job uses, so a month is never credited twice).
 *  - Running balances (balance_before / balance_after) of the account are recalculated in date order.
 *
 * Only the accounts listed below: on 2026-12-03 they had a yearly rate but no interest recorded at all
 * (daily-collection investment accounts at 18%, savings at 7.2%). Investment accounts whose interest staff
 * entered by hand each month (24% / 30%, and #423 whose November interest 16,670 was entered on 2026-12-01)
 * are NOT back-filled.
 */
class BackfillSavingsInterest extends Command
{
    protected $signature = 'savings:backfill-interest
        {--until=2026-11-30 : Last month end to credit}
        {--account=* : Only these account ids (must be in the list)}
        {--apply : Save the changes (default is dry-run)}';

    protected $description = 'Back-fill missing month-end interest for accounts that never had interest (dry-run by default).';

    private const ACCOUNT_IDS = [
        116, 118, 119, 120, 122, 123, 124, 129, 130, 135, 136, 141, 145, 164, 165, 167, 168, 170, 171, 172,
        174, 191, 192, 193, 194, 195, 200, 203, 217, 218, 219, 220, 222, 223, 224, 225, 247, 295, 302, 383,
        385, 398, 415, 417, 421, 431, 435, 437, 445,
    ];

    public function handle(): int
    {
        $apply = (bool) $this->option('apply');
        $until = Carbon::parse((string) $this->option('until'))->endOfMonth()->startOfDay();
        $this->warn(($apply ? 'APPLY MODE: changes will be saved.' : 'DRY RUN: nothing is saved. Re-run with --apply to save.') . ' Until: ' . $until->toDateString());

        $ids = self::ACCOUNT_IDS;
        $only = array_filter(array_map('intval', (array) $this->option('account')));
        if (!empty($only)) {
            $ids = array_values(array_intersect($ids, $only));
        }

        $rows = [];
        $grandTotal = 0.0;
        $grandMonths = 0;
        $chainFixed = 0;

        foreach ($ids as $id) {
            DB::beginTransaction();
            try {
                /** @var SavingsAccount|null $account */
                $account = SavingsAccount::query()->whereKey($id)->lockForUpdate()->first();
                if (!$account) {
                    DB::rollBack();
                    $rows[] = [$id, '-', '-', 'SKIP (not found)', '', '', '', ''];
                    continue;
                }

                $result = $this->backfillAccount($account, $until);
            } catch (\Throwable $e) {
                DB::rollBack();
                $this->error("#{$id}: failed, nothing saved for this account: " . $e->getMessage());
                continue;
            }

            $apply ? DB::commit() : DB::rollBack();

            $grandTotal += $result['total'];
            $grandMonths += $result['months'];
            $chainFixed += $result['chain_fixed'];
            $rows[] = [
                $id,
                $account->account_type,
                number_format((float) $account->interest_rate, 2) . '%',
                $result['status'],
                $result['first_month'] ?? '-',
                $result['months'],
                number_format($result['total'], 2),
                number_format($result['balance_before'], 2) . ' -> ' . number_format($result['balance_after'], 2),
            ];
        }

        $this->table(['Account', 'Type', 'Rate', 'Result', 'From', 'Months', 'Interest added', 'Balance'], $rows);
        $this->info(sprintf('%d account(s), %d month(s) credited, total interest %s, %d existing row(s) got new running balances.%s',
            count($rows), $grandMonths, number_format($grandTotal, 2), $chainFixed, $apply ? '' : ' (dry run, nothing saved)'));

        $line = sprintf('[%s] %s accounts=%d months=%d total=%.2f', now()->toDateTimeString(), $apply ? 'APPLY' : 'DRY', count($rows), $grandMonths, $grandTotal);
        @file_put_contents(storage_path('logs/savings-interest-backfill.log'), $line . PHP_EOL, FILE_APPEND);

        return self::SUCCESS;
    }

    /**
     * @return array{status:string, first_month:?string, months:int, total:float, balance_before:float, balance_after:float, chain_fixed:int}
     */
    private function backfillAccount(SavingsAccount $account, Carbon $until): array
    {
        $rate = round(max((float) $account->interest_rate, 0), 4);
        $balanceBefore = round((float) $account->balance, 2);
        $result = ['status' => 'NOTHING TO ADD', 'first_month' => null, 'months' => 0, 'total' => 0.0,
            'balance_before' => $balanceBefore, 'balance_after' => $balanceBefore, 'chain_fixed' => 0];

        if ($rate <= 0) {
            $result['status'] = 'SKIP (0% rate)';
            return $result;
        }

        $transactions = SavingsAccountTransaction::query()
            ->where('savings_account_id', $account->id)
            ->orderBy('transaction_date')
            ->orderBy('id')
            ->get();

        // Guard: the stored balance must equal opening deposit + all movements, or we stop for this account.
        $opening = round((float) $account->opening_deposit, 2);
        $net = $transactions->sum(fn ($t) => $t->transaction_type === 'withdrawal' ? -(float) $t->amount : (float) $t->amount);
        if (abs(($opening + $net) - $balanceBefore) > 0.01) {
            $result['status'] = 'SKIP (balance does not match history)';
            return $result;
        }

        $starts = array_filter([
            $account->opened_at ? Carbon::parse((string) $account->opened_at)->startOfDay() : null,
            $transactions->isNotEmpty() ? Carbon::parse((string) $transactions->first()->transaction_date)->startOfDay() : null,
        ]);
        if (empty($starts)) {
            return $result;
        }
        $monthEnd = min($starts)->copy()->endOfMonth()->startOfDay();

        $existingRefs = $transactions
            ->where('transaction_type', 'interest_credit')
            ->pluck('reference_no')
            ->map(fn ($r) => (string) $r)
            ->all();

        $added = 0;
        $total = 0.0;
        while ($monthEnd->lte($until)) {
            $reference = 'INT-' . $monthEnd->format('Ym');
            $dateString = $monthEnd->toDateString();

            // Month-end balance: opening + every movement up to and including this day (interest already
            // credited in earlier months included, so it compounds).
            $balance = $opening + $transactions
                ->filter(fn ($t) => Carbon::parse((string) $t->transaction_date)->toDateString() <= $dateString)
                ->sum(fn ($t) => $t->transaction_type === 'withdrawal' ? -(float) $t->amount : (float) $t->amount);
            $balance = round($balance, 2);

            if (!in_array($reference, $existingRefs, true) && $balance > 0) {
                $interest = round($balance * $rate / 1200, 2);
                if ($interest > 0) {
                    $created = SavingsAccountTransaction::create([
                        'savings_account_id' => $account->id,
                        'transaction_type' => 'interest_credit',
                        'amount' => $interest,
                        'balance_before' => $balance,
                        'balance_after' => round($balance + $interest, 2),
                        'transaction_date' => $dateString,
                        'reference_no' => $reference,
                        'note' => 'Month-end interest (back-filled 2026-12-03) @ ' . number_format($rate, 2, '.', '') . '% p.a. on balance ' . number_format($balance, 2, '.', ''),
                        'created_by' => null,
                    ]);
                    $transactions->push($created);
                    $existingRefs[] = $reference;
                    $result['first_month'] ??= $monthEnd->format('Y-m');
                    $added++;
                    $total += $interest;
                }
            }

            $monthEnd = $monthEnd->copy()->addDay()->endOfMonth()->startOfDay();
        }

        // Recalculate running balances in date order (interest rows are newest, so they come last on their day).
        $running = $opening;
        $chainFixed = 0;
        $ordered = $transactions->sortBy(fn ($t) => sprintf('%s-%012d', Carbon::parse((string) $t->transaction_date)->toDateString(), $t->id))->values();
        foreach ($ordered as $t) {
            $signed = $t->transaction_type === 'withdrawal' ? -(float) $t->amount : (float) $t->amount;
            $before = round($running, 2);
            $after = round($running + $signed, 2);
            if (abs((float) $t->balance_before - $before) > 0.004 || abs((float) $t->balance_after - $after) > 0.004) {
                if ($t->transaction_type !== 'interest_credit' || $t->wasRecentlyCreated === false) {
                    $chainFixed++;
                }
                $t->balance_before = $before;
                $t->balance_after = $after;
                $t->save();
            }
            $running = $after;
        }

        $newBalance = round($running, 2);
        if (abs($newBalance - round($balanceBefore + $total, 2)) > 0.01) {
            throw new \RuntimeException("balance check failed: {$newBalance} vs " . round($balanceBefore + $total, 2));
        }
        if ($added > 0) {
            $account->balance = $newBalance;
            $account->save();
        }

        $result['status'] = $added > 0 ? 'ADDED' : 'NOTHING TO ADD';
        $result['months'] = $added;
        $result['total'] = round($total, 2);
        $result['balance_after'] = $newBalance;
        $result['chain_fixed'] = $chainFixed;

        return $result;
    }
}
