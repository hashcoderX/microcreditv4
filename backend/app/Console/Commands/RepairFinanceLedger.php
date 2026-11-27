<?php

namespace App\Console\Commands;

use App\Http\Controllers\Api\FinanceController;
use App\Models\Finance;
use App\Models\FinanceCollection;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * Rebuilds finance leasing loans (not Speed Draft) from their payment history. Dry-run unless --apply.
 *
 * Fixes:
 *  1. Arrears that grew every time the finance list or a loan was opened (same installment added again).
 *  2. Fixed-rate payment split: interest per payment = fixed interest per installment, rest is capital
 *     (same rule as microfinance). Totals paid do not change, only the interest / capital columns.
 *  3. Loans that collected the full contract are marked settled.
 *
 * It uses the same code as the live screens (FinanceController), so the result matches what a new
 * payment or a payment delete would produce. Running it twice changes nothing.
 */
class RepairFinanceLedger extends Command
{
    protected $signature = 'finance:repair-ledger
        {--id=* : Only these finance ids}
        {--apply : Persist changes (default is dry-run).}';

    protected $description = 'Rebuild finance leasing loans (arrears, payment split, settled status) from payment history. Dry-run by default.';

    public function handle(): int
    {
        $apply = (bool) $this->option('apply');
        $this->warn($apply ? 'APPLY MODE: changes will be saved.' : 'DRY RUN: no changes saved. Re-run with --apply to persist.');

        $query = Finance::query()
            ->where('product_type', 'not like', '%draft%')
            ->whereIn('status', ['active', 'settled'])
            ->orderBy('id');

        $ids = array_filter(array_map('intval', (array) $this->option('id')));
        if (!empty($ids)) {
            $query->whereIn('id', $ids);
        }

        $financeIds = $query->pluck('id')->all();
        if (empty($financeIds)) {
            $this->info('No finance leasing loans found.');
            return self::SUCCESS;
        }

        /** @var FinanceController $controller */
        $controller = app(FinanceController::class);

        $rows = [];
        $splitProblems = [];
        $changedCount = 0;

        DB::beginTransaction();
        try {
            foreach ($financeIds as $financeId) {
                /** @var Finance $finance */
                $finance = Finance::query()->whereKey($financeId)->lockForUpdate()->firstOrFail();
                $before = $this->snapshot($finance);

                $controller->rebuildFinanceLedger($finance);

                $finance = Finance::query()->whereKey($financeId)->firstOrFail();
                $after = $this->snapshot($finance);

                foreach (FinanceCollection::query()->where('finance_id', $financeId)->get() as $collection) {
                    $parts = round((float) $collection->interest_paid + (float) $collection->principal_paid + (float) $collection->refund_amount, 2);
                    if (abs($parts - round((float) $collection->payment_amount, 2)) > 0.01) {
                        $splitProblems[] = sprintf('#%d payment %d: %.2f paid but split adds to %.2f', $financeId, $collection->id, (float) $collection->payment_amount, $parts);
                    }
                }

                $changes = [];
                foreach ($after as $key => $value) {
                    if ($before[$key] !== $value) {
                        $changes[] = $key;
                    }
                }

                if (!empty($changes)) {
                    $changedCount++;
                }

                $rows[] = [
                    $financeId,
                    $before['status'] === $after['status'] ? $after['status'] : $before['status'] . ' -> ' . $after['status'],
                    $after['paid'],
                    $after['balance'],
                    $this->pair($before['arrears'], $after['arrears']),
                    $this->pair($before['due_date'], $after['due_date']),
                    $this->pair($before['interest_paid'], $after['interest_paid']),
                    $this->pair($before['capital_paid'], $after['capital_paid']),
                    $this->pair($before['capital_left'], $after['capital_left']),
                    empty($changes) ? 'no change' : implode(', ', $changes),
                ];
            }
        } catch (\Throwable $e) {
            DB::rollBack();
            $this->error('Failed, nothing saved: ' . $e->getMessage());
            return self::FAILURE;
        }

        $this->table(
            ['ID', 'Status', 'Paid', 'Balance', 'Arrears (before -> after)', 'Due date', 'Interest paid', 'Capital paid', 'Capital left', 'Changed'],
            $rows
        );

        if (!empty($splitProblems)) {
            DB::rollBack();
            $this->error('Payment split check failed, nothing saved:');
            foreach ($splitProblems as $problem) {
                $this->line('  ' . $problem);
            }
            return self::FAILURE;
        }

        $this->info(sprintf('%d of %d loans change.', $changedCount, count($financeIds)));

        if ($apply) {
            DB::commit();
            $this->info('All changes committed. Run "php artisan cache:clear".');
        } else {
            DB::rollBack();
            $this->warn('Dry run finished, all changes rolled back.');
        }

        return self::SUCCESS;
    }

    /**
     * @return array<string, string>
     */
    private function snapshot(Finance $finance): array
    {
        $collections = FinanceCollection::query()
            ->where('finance_id', $finance->id)
            ->orderBy('payment_date')
            ->orderBy('id')
            ->get();
        $last = $collections->last();

        return [
            'status' => (string) $finance->status,
            'refund' => number_format((float) $finance->refund_amount, 2, '.', ''),
            'paid' => number_format((float) $finance->total_paid_amount, 2, '.', ''),
            'balance' => number_format((float) $finance->balance_amount, 2, '.', ''),
            'arrears' => number_format((float) $finance->arrears, 2, '.', ''),
            'due_date' => $finance->due_date ? $finance->due_date->toDateString() : '-',
            'interest_paid' => number_format((float) $collections->sum('interest_paid'), 2, '.', ''),
            'capital_paid' => number_format((float) $collections->sum('principal_paid'), 2, '.', ''),
            'capital_left' => $last ? number_format((float) $last->remaining_capital, 2, '.', '') : number_format((float) $finance->financed_amount, 2, '.', ''),
        ];
    }

    private function pair(string $before, string $after): string
    {
        return $before === $after ? $after : $before . ' -> ' . $after;
    }
}
