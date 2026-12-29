<?php

namespace App\Console\Commands;

use App\Http\Controllers\Api\MortgageController;
use App\Models\Mortgage;
use App\Models\MortgagePayment;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * Fixed-interest mortgages: re-split every payment by the contract (same rule as storePayment, and as microfinance):
 * payments in date order; each takes interest first, up to one installment's contract interest, the rest is capital.
 * Saves interest / capital / profit / capital-left of each payment, and the mortgage's
 * due_amount (capital still owed) and due_interest_amount (contract interest still owed).
 *
 * Dry run by default; --apply saves. Every write checks the stored value is still the one read,
 * and only changed rows are written, so a second run changes nothing.
 * Reducing-balance mortgages are not touched.
 */
class RepairMortgageFixedInterest extends Command
{
    protected $signature = 'mortgage:repair-fixed-interest
        {--apply : Save the new values (default is a dry run)}
        {--details : List every payment}
        {--id=* : Only these mortgage ids}';

    protected $description = 'Re-split fixed-interest mortgage payments by the contract (dry run unless --apply)';

    public function handle(MortgageController $controller): int
    {
        $apply = (bool) $this->option('apply');

        $query = Mortgage::query()
            ->whereNotIn('status', ['draft', 'submitted', 'rejected'])
            ->orderBy('id');
        $ids = array_filter(array_map('intval', (array) $this->option('id')));
        if ($ids !== []) {
            $query->whereIn('id', $ids);
        }

        $summary = [];
        $details = [];
        $byMonth = [];
        $paymentChanges = 0;
        $mortgageChanges = 0;
        $plans = [];

        foreach ($query->get() as $mortgage) {
            if (!$controller->isFixedInterestMortgage($mortgage)) {
                continue;
            }
            $contract = $controller->fixedContractPosition($mortgage, 0, 0);
            if ($contract['contract_total'] <= 0) {
                $summary[] = ['#' . $mortgage->id, $mortgage->status, '-', '-', '-', '-', '-', 'no contract rows, skipped'];
                continue;
            }

            $payments = MortgagePayment::query()
                ->where('mortgage_id', $mortgage->id)
                ->orderBy('paid_date')
                ->orderBy('id')
                ->get();

            $interestSoFar = 0.0;
            $capitalSoFar = 0.0;
            $position = $contract;
            $oldProfit = 0.0;
            $newProfit = 0.0;
            $changedHere = 0;
            $paymentPlans = [];
            foreach ($payments as $payment) {
                $split = $controller->fixedPaymentSplit((float) $payment->amount, $position);
                $interest = round($split['interest'], 2);
                $capital = round($split['capital'], 2);
                $interestSoFar = round($interestSoFar + $interest, 2);
                $capitalSoFar = round($capitalSoFar + $capital, 2);
                $position = $controller->fixedContractPosition($mortgage, $interestSoFar, $capitalSoFar);
                $capitalLeft = round($position['capital_left'], 2);

                $storedProfit = round((float) $payment->profit_amount, 2);
                $storedInterest = round((float) $payment->interest_amount, 2);
                $storedCapital = round((float) $payment->principal_amount, 2);
                $storedLeft = round((float) $payment->outstanding_principal_after, 2);
                $differs = abs($storedProfit - $interest) > 0.009
                    || abs($storedInterest - $interest) > 0.009
                    || abs($storedCapital - $capital) > 0.009
                    || abs($storedLeft - $capitalLeft) > 0.009;

                $oldProfit += $storedProfit;
                $newProfit += $interest;
                $month = substr((string) $payment->paid_date?->format('Y-m-d'), 0, 7);
                $byMonth[$month]['old'] = ($byMonth[$month]['old'] ?? 0) + $storedProfit;
                $byMonth[$month]['new'] = ($byMonth[$month]['new'] ?? 0) + $interest;

                if ($differs) {
                    $changedHere++;
                    $paymentPlans[] = [
                        'id' => (int) $payment->id,
                        'raw' => [
                            'interest_amount' => $payment->getRawOriginal('interest_amount'),
                            'principal_amount' => $payment->getRawOriginal('principal_amount'),
                            'profit_amount' => $payment->getRawOriginal('profit_amount'),
                        ],
                        'new' => [
                            'interest_amount' => $interest,
                            'principal_amount' => $capital,
                            'profit_amount' => $interest,
                            'outstanding_principal_after' => $capitalLeft,
                        ],
                    ];
                }

                if ($this->option('details')) {
                    $details[] = [
                        '#' . $mortgage->id,
                        $payment->id,
                        $payment->paid_date?->format('Y-m-d'),
                        number_format((float) $payment->amount, 2),
                        number_format($storedProfit, 2) . ' / ' . number_format($storedCapital, 2),
                        number_format($interest, 2) . ' / ' . number_format($capital, 2),
                        number_format($capitalLeft, 2),
                        $differs ? 'change' : 'ok',
                    ];
                }
            }

            $settled = $position['balance'] <= 0.01;
            $newDueAmount = $settled ? 0.0 : round($position['capital_left'], 2);
            $newDueInterest = $settled ? 0.0 : round($position['interest_left'], 2);
            $storedDueAmount = round((float) $mortgage->due_amount, 2);
            $storedDueInterest = round((float) $mortgage->due_interest_amount, 2);
            $mortgageDiffers = abs($storedDueAmount - $newDueAmount) > 0.009 || abs($storedDueInterest - $newDueInterest) > 0.009;

            $paymentChanges += $changedHere;
            if ($mortgageDiffers) {
                $mortgageChanges++;
            }

            $summary[] = [
                '#' . $mortgage->id,
                $mortgage->status,
                $changedHere . '/' . $payments->count(),
                number_format($oldProfit, 2) . ' -> ' . number_format($newProfit, 2),
                number_format($storedDueAmount, 2) . ' -> ' . number_format($newDueAmount, 2),
                number_format($storedDueInterest, 2) . ' -> ' . number_format($newDueInterest, 2),
                number_format($storedDueAmount + $storedDueInterest, 2) . ' -> ' . number_format($newDueAmount + $newDueInterest, 2),
                $settled ? 'fully paid' : (($changedHere > 0 || $mortgageDiffers) ? ($apply ? 'saved' : 'will change') : 'ok'),
            ];

            $plans[] = [
                'mortgage' => $mortgage,
                'payments' => $paymentPlans,
                'mortgage_differs' => $mortgageDiffers,
                'due_amount' => $newDueAmount,
                'due_interest_amount' => $newDueInterest,
                'settled' => $settled,
            ];
        }

        if ($apply) {
            DB::transaction(function () use ($plans): void {
                foreach ($plans as $plan) {
                    foreach ($plan['payments'] as $p) {
                        // Guard: only write when the stored split is still the one read.
                        $done = MortgagePayment::query()
                            ->whereKey($p['id'])
                            ->where('interest_amount', $p['raw']['interest_amount'])
                            ->where('principal_amount', $p['raw']['principal_amount'])
                            ->where('profit_amount', $p['raw']['profit_amount'])
                            ->update($p['new']);
                        if ($done !== 1) {
                            throw new \RuntimeException('Payment #' . $p['id'] . ' changed while repairing. Nothing saved; run again.');
                        }
                    }

                    if ($plan['mortgage_differs']) {
                        /** @var Mortgage $mortgage */
                        $mortgage = $plan['mortgage'];
                        $done = Mortgage::query()
                            ->whereKey($mortgage->id)
                            ->where('due_amount', $mortgage->getRawOriginal('due_amount'))
                            ->where('due_interest_amount', $mortgage->getRawOriginal('due_interest_amount'))
                            ->update([
                                'due_amount' => $plan['due_amount'],
                                'due_interest_amount' => $plan['due_interest_amount'],
                            ]);
                        if ($done !== 1) {
                            throw new \RuntimeException('Mortgage #' . $mortgage->id . ' changed while repairing. Nothing saved; run again.');
                        }
                    }
                }
            });
        }

        $this->info('Fixed-interest mortgages' . ($apply ? ' (APPLY)' : ' (dry run)'));
        $this->table(['Mortgage', 'Status', 'Payments to change', 'Total profit', 'Capital owed', 'Interest owed', 'Customer owes', 'Result'], $summary);

        ksort($byMonth);
        $monthRows = [];
        foreach ($byMonth as $month => $values) {
            $monthRows[] = [$month, number_format($values['old'], 2), number_format($values['new'], 2), number_format($values['new'] - $values['old'], 2)];
        }
        $this->info('Mortgage profit by payment month (these fixed mortgages only)');
        $this->table(['Month', 'Profit now', 'Profit after', 'Difference'], $monthRows);

        if ($details !== []) {
            $this->table(['Mortgage', 'Payment', 'Date', 'Amount', 'Now profit / capital', 'New profit / capital', 'New capital left', 'Result'], $details);
        }

        $this->info($paymentChanges . ' payment(s) and ' . $mortgageChanges . ' mortgage(s) ' . ($apply ? 'updated.' : 'would change. Run with --apply to save.'));

        return self::SUCCESS;
    }
}
