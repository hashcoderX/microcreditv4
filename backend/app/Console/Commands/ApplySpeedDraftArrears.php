<?php

namespace App\Console\Commands;

use App\Http\Controllers\Api\FinanceController;
use App\Models\Finance;
use Carbon\Carbon;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * Speed Draft automatic arrears. Dry-run unless --apply.
 *
 * For every active Speed Draft whose due date + grace days has passed without the monthly
 * interest being paid, that interest is added to the draft value (shown as arrears), the due
 * date moves one month, and the next interest is calculated on the new draft value.
 * Each addition is a 0-amount history row "AUTO-ARREARS-<due date>", so running twice adds nothing.
 */
class ApplySpeedDraftArrears extends Command
{
    protected $signature = 'finance:speed-draft-arrears
        {--date= : Business date to check against (default: today in Asia/Colombo)}
        {--id=* : Only these finance ids}
        {--apply : Save the changes (default is dry-run)}';

    protected $description = 'Add unpaid Speed Draft interest to the draft value after the grace period (dry-run by default).';

    public function handle(): int
    {
        $apply = (bool) $this->option('apply');
        $asOf = $this->option('date')
            ? Carbon::parse((string) $this->option('date'))->startOfDay()
            : Carbon::parse(Carbon::now((string) config('app.business_timezone', 'Asia/Colombo'))->toDateString())->startOfDay();

        $this->warn(($apply ? 'APPLY MODE: changes will be saved.' : 'DRY RUN: nothing is saved. Re-run with --apply to save.') . ' Date: ' . $asOf->toDateString());

        $query = Finance::query()
            ->where('product_type', 'like', '%draft%')
            ->where('status', 'active')
            ->orderBy('id');
        $ids = array_filter(array_map('intval', (array) $this->option('id')));
        if (!empty($ids)) {
            $query->whereIn('id', $ids);
        }

        /** @var FinanceController $controller */
        $controller = app(FinanceController::class);
        $rows = [];
        $totalAdded = 0.0;
        $loansChanged = 0;

        foreach ($query->pluck('id') as $financeId) {
            try {
                $additions = DB::transaction(function () use ($financeId, $controller, $asOf, $apply) {
                    /** @var Finance $finance */
                    $finance = Finance::query()->whereKey($financeId)->lockForUpdate()->firstOrFail();

                    return $controller->applySpeedDraftAutoArrears($finance, $asOf, $apply);
                });
            } catch (\Throwable $e) {
                $this->error("#{$financeId}: failed, nothing saved for this loan: " . $e->getMessage());
                continue;
            }

            if (empty($additions)) {
                continue;
            }

            $loansChanged++;
            foreach ($additions as $addition) {
                $totalAdded += $addition['interest'];
                $rows[] = [
                    $financeId,
                    $addition['due_date'],
                    $addition['added_on'],
                    number_format($addition['draft_value_before'], 2),
                    number_format($addition['interest'], 2),
                    number_format($addition['draft_value_after'], 2),
                    number_format($addition['arrears_after'], 2),
                ];
            }
        }

        if (!empty($rows)) {
            $this->table(['Finance', 'Due date', 'Added on', 'Draft value before', 'Interest added', 'Draft value after', 'Arrears'], $rows);
        }

        $this->info(sprintf(
            '%d loan(s), %d addition(s), total interest added %s.%s',
            $loansChanged,
            count($rows),
            number_format($totalAdded, 2),
            $apply ? '' : ' (dry run, nothing saved)'
        ));

        $line = sprintf('[%s] %s loans=%d additions=%d total=%.2f', now()->toDateTimeString(), $apply ? 'APPLY' : 'DRY', $loansChanged, count($rows), $totalAdded);
        @file_put_contents(storage_path('logs/finance-speed-draft-arrears.log'), $line . PHP_EOL, FILE_APPEND);

        return self::SUCCESS;
    }
}
