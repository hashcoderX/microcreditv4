<?php

namespace App\Console\Commands;

use App\Http\Controllers\Api\MortgageController;
use App\Models\Mortgage;
use Carbon\Carbon;
use Illuminate\Console\Command;

/**
 * Re-saves mortgages.arrears_amount by the contract rule (same as the Payment History pop-up):
 * installments past due date + grace days - everything paid, kept between 0 and the contract balance.
 * Dry run by default; --apply saves. Only rows whose stored value differs are changed, so a second run changes nothing.
 * Status is not changed.
 */
class RecalculateMortgageArrears extends Command
{
    protected $signature = 'mortgage:recalculate-arrears
        {--apply : Save the new values (default is a dry run)}
        {--id=* : Only these mortgage ids}';

    protected $description = 'Recalculate stored mortgage arrears by the contract dates (dry run unless --apply)';

    public function handle(MortgageController $controller): int
    {
        $apply = (bool) $this->option('apply');
        $asOf = Carbon::parse(Carbon::now((string) config('app.business_timezone', 'Asia/Colombo'))->toDateString())->startOfDay();

        $query = Mortgage::query()
            ->whereNotIn('status', ['draft', 'submitted', 'rejected', 'settled'])
            ->orderBy('id');
        $ids = array_filter(array_map('intval', (array) $this->option('id')));
        if ($ids !== []) {
            $query->whereIn('id', $ids);
        }

        $rows = [];
        $changed = 0;
        foreach ($query->get() as $mortgage) {
            $check = $controller->contractArrearsCheck($mortgage, $asOf);
            $stored = round((float) ($mortgage->arrears_amount ?? 0), 2);
            $new = round((float) $check['arrears'], 2);
            $differs = abs($new - $stored) > 0.009;

            $rows[] = [
                '#' . $mortgage->id,
                $mortgage->status,
                $check['installments_due'] . '/' . $check['installments_total'],
                number_format($check['due_total'], 2),
                number_format($check['paid_total'], 2),
                number_format($stored, 2),
                number_format($new, 2),
                $differs ? ($apply ? 'saved' : 'will change') : 'ok',
            ];

            if ($differs) {
                $changed++;
                if ($apply) {
                    // Guard: only write when the stored value is still the one we read.
                    Mortgage::query()
                        ->whereKey($mortgage->id)
                        ->where('arrears_amount', $mortgage->getRawOriginal('arrears_amount'))
                        ->update(['arrears_amount' => $new]);
                }
            }
        }

        $this->info('As of ' . $asOf->toDateString() . ($apply ? ' (APPLY)' : ' (dry run)'));
        $this->table(['Mortgage', 'Status', 'Due inst.', 'Due total', 'Paid', 'Stored arrears', 'New arrears', 'Result'], $rows);
        $this->info($changed . ' mortgage(s) ' . ($apply ? 'updated.' : 'would change. Run with --apply to save.'));

        return self::SUCCESS;
    }
}
