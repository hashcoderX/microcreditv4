<?php

namespace App\Console\Commands;

use App\Http\Controllers\Api\FinanceController;
use App\Models\Finance;
use Carbon\Carbon;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * Night job for finance leasing loans (not Speed Draft). Dry-run unless --apply.
 *
 * Brings arrears, due date / next collection date and the contract total up to the business date,
 * using the same code as the live screens (FinanceController). Arrears are worked out from the
 * payment history each time, so running it twice changes nothing.
 *
 * Before 2026-12-03 this ran every time the finance list was opened. It now runs once a night
 * (scheduled with --apply at 00:15 Asia/Colombo), and when a single loan is opened, edited or paid.
 */
class RecalculateFinanceArrears extends Command
{
    protected $signature = 'finance:recalculate-arrears
        {--date= : Business date to check against (default: today in Asia/Colombo)}
        {--id=* : Only these finance ids}
        {--apply : Save the changes (default is dry-run)}';

    protected $description = 'Bring finance leasing arrears and due dates up to the business date (dry-run by default).';

    public function handle(): int
    {
        $apply = (bool) $this->option('apply');
        $asOf = $this->option('date')
            ? Carbon::parse((string) $this->option('date'))->startOfDay()
            : Carbon::parse(Carbon::now((string) config('app.business_timezone', 'Asia/Colombo'))->toDateString())->startOfDay();

        $this->warn(($apply ? 'APPLY MODE: changes will be saved.' : 'DRY RUN: nothing is saved. Re-run with --apply to save.') . ' Date: ' . $asOf->toDateString());

        $query = Finance::query()
            ->where('product_type', 'not like', '%draft%')
            ->where('status', 'active')
            ->orderBy('id');
        $ids = array_filter(array_map('intval', (array) $this->option('id')));
        if (!empty($ids)) {
            $query->whereIn('id', $ids);
        }

        /** @var FinanceController $controller */
        $controller = app(FinanceController::class);
        $rows = [];
        $checked = 0;
        $failed = 0;

        foreach ($query->pluck('id') as $financeId) {
            $checked++;
            DB::beginTransaction();
            try {
                /** @var Finance $finance */
                $finance = Finance::query()->whereKey($financeId)->lockForUpdate()->firstOrFail();
                $before = $this->snapshot($finance);

                $controller->refreshFinanceArrears($finance, $asOf);

                $after = $this->snapshot(Finance::query()->whereKey($financeId)->firstOrFail());
            } catch (\Throwable $e) {
                DB::rollBack();
                $failed++;
                $this->error("#{$financeId}: failed, nothing saved for this loan: " . $e->getMessage());
                continue;
            }

            $apply ? DB::commit() : DB::rollBack();

            if ($before === $after) {
                continue;
            }

            $rows[] = [
                $financeId,
                $this->pair($before['arrears'], $after['arrears']),
                $this->pair($before['due_date'], $after['due_date']),
                $this->pair($before['next_collection_date'], $after['next_collection_date']),
                $this->pair($before['refund_amount'], $after['refund_amount']),
            ];
        }

        if (!empty($rows)) {
            $this->table(['Finance', 'Arrears', 'Due date', 'Next collection', 'Contract total'], $rows);
        }

        $this->info(sprintf(
            '%d loan(s) checked, %d changed, %d failed.%s',
            $checked,
            count($rows),
            $failed,
            $apply ? '' : ' (dry run, nothing saved)'
        ));

        return $failed > 0 ? self::FAILURE : self::SUCCESS;
    }

    /**
     * @return array<string, string>
     */
    private function snapshot(Finance $finance): array
    {
        $date = static fn ($value) => $value ? Carbon::parse((string) $value)->toDateString() : '-';

        return [
            'arrears' => number_format((float) ($finance->arrears ?? 0), 2, '.', ''),
            'due_date' => $date($finance->due_date),
            'next_collection_date' => $date($finance->next_collection_date),
            'refund_amount' => number_format((float) ($finance->refund_amount ?? 0), 2, '.', ''),
        ];
    }

    private function pair(string $before, string $after): string
    {
        return $before === $after ? $after : "{$before} -> {$after}";
    }
}
