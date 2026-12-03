<?php

namespace App\Console\Commands;

use App\Http\Controllers\Api\FinanceController;
use App\Models\Finance;
use Carbon\Carbon;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * One-off repair (2026-12-03): leasing arrears follow the contract schedule. Dry-run unless --apply.
 *
 * Before, due dates were counted from "last payment date + one period", so missed months were lost.
 * For every leasing loan (not Speed Draft) this recalculates, from the contract schedule:
 *  - "arrears after this payment" on each payment row (active and settled loans),
 *  - the loan's arrears and next due date (active loans).
 * Worked out from the payment history each time, so running it twice changes nothing.
 */
class RepairFinanceContractArrears extends Command
{
    protected $signature = 'finance:repair-contract-arrears
        {--id=* : Only these finance ids}
        {--apply : Save the changes (default is dry-run)}';

    protected $description = 'Recalculate leasing arrears from the contract schedule (dry-run by default).';

    public function handle(): int
    {
        $apply = (bool) $this->option('apply');
        $this->warn($apply ? 'APPLY MODE: changes will be saved.' : 'DRY RUN: nothing is saved. Re-run with --apply to save.');

        $query = Finance::query()
            ->where('product_type', 'not like', '%draft%')
            ->whereIn('status', ['active', 'settled'])
            ->orderBy('id');
        $ids = array_filter(array_map('intval', (array) $this->option('id')));
        if (!empty($ids)) {
            $query->whereIn('id', $ids);
        }

        /** @var FinanceController $controller */
        $controller = app(FinanceController::class);
        $rows = [];
        $loanDelta = 0.0;
        $rowsChanged = 0;

        foreach ($query->pluck('id') as $financeId) {
            DB::beginTransaction();
            try {
                /** @var Finance $finance */
                $finance = Finance::query()->whereKey($financeId)->lockForUpdate()->firstOrFail();
                $before = ['arrears' => round((float) $finance->arrears, 2), 'due' => $finance->due_date ? Carbon::parse((string) $finance->due_date)->toDateString() : '-'];

                $changed = $controller->syncFinanceCollectionArrears($finance);
                $controller->refreshFinanceArrears($finance);

                $after = Finance::query()->whereKey($financeId)->firstOrFail();
                $afterVals = ['arrears' => round((float) $after->arrears, 2), 'due' => $after->due_date ? Carbon::parse((string) $after->due_date)->toDateString() : '-'];
            } catch (\Throwable $e) {
                DB::rollBack();
                $this->error("#{$financeId}: failed, nothing saved for this loan: " . $e->getMessage());
                continue;
            }

            $apply ? DB::commit() : DB::rollBack();

            if ($changed === 0 && $before === $afterVals) {
                continue;
            }

            $rowsChanged += $changed;
            $loanDelta += $afterVals['arrears'] - $before['arrears'];
            $rows[] = [
                $financeId,
                (string) $finance->status,
                number_format($before['arrears'], 2) . ($before['arrears'] === $afterVals['arrears'] ? '' : ' -> ' . number_format($afterVals['arrears'], 2)),
                $before['due'] === $afterVals['due'] ? $afterVals['due'] : $before['due'] . ' -> ' . $afterVals['due'],
                $changed,
            ];
        }

        $this->table(['Finance', 'Status', 'Arrears', 'Due date', 'Payment rows corrected'], $rows);
        $this->info(sprintf('%d loan(s) changed, %d payment row(s) corrected, loan arrears total change %s.%s',
            count($rows), $rowsChanged, number_format($loanDelta, 2), $apply ? '' : ' (dry run, nothing saved)'));

        return self::SUCCESS;
    }
}
