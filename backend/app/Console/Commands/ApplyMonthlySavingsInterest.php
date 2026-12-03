<?php

namespace App\Console\Commands;

use App\Models\SavingsAccount;
use App\Models\SavingsAccountTransaction;
use Carbon\Carbon;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

class ApplyMonthlySavingsInterest extends Command
{
    protected $signature = 'savings:apply-monthly-interest {--date=} {--force : Run even if date is not month-end} {--types= : Comma-separated account types (savings,current,fixed_deposit,investment)} {--dry-run : Show what would be credited without saving}';

    protected $description = 'Apply monthly interest to savings/investment accounts on month end (each account\'s own rate, month-end balance)';

    /**
     * @return list<string>
     */
    private function resolveSelectedAccountTypes(): array
    {
        $allowed = ['savings', 'current', 'fixed_deposit', 'investment'];
        $raw = strtolower(trim((string) ($this->option('types') ?? '')));
        if ($raw === '') {
            return $allowed;
        }

        $parts = array_values(array_unique(array_filter(array_map(
            static fn (string $value): string => strtolower(trim($value)),
            explode(',', $raw)
        ))));

        $selected = array_values(array_filter($parts, static fn (string $value): bool => in_array($value, $allowed, true)));
        if (count($selected) === 0) {
            return $allowed;
        }

        return $selected;
    }

    public function handle(): int
    {
        $asOfDate = $this->option('date')
            ? Carbon::parse((string) $this->option('date'))->endOfDay()
            : Carbon::parse(Carbon::now((string) config('app.business_timezone', 'Asia/Colombo'))->toDateString())->endOfDay();
        $dryRun = (bool) $this->option('dry-run');

        $isMonthEnd = $asOfDate->isSameDay($asOfDate->copy()->endOfMonth());
        if (!$isMonthEnd && !$this->option('force')) {
            $this->info('Skipped: today is not month-end. Use --force to run manually.');
            return self::SUCCESS;
        }

        $periodKey = $asOfDate->format('Ym');
        $transactionDate = $asOfDate->toDateString();
        $selectedAccountTypes = $this->resolveSelectedAccountTypes();

        $eligibleAccounts = SavingsAccount::query()
            ->where('status', 'active')
            ->whereIn('account_type', $selectedAccountTypes)
            ->where('balance', '>', 0)
            ->orderBy('id')
            ->get();

        $credited = 0;
        $skipped = 0;
        $totalInterest = 0.0;

        foreach ($eligibleAccounts as $account) {
            /** @var \App\Models\SavingsAccount $account */
            $alreadyCredited = SavingsAccountTransaction::query()
                ->where('savings_account_id', $account->id)
                ->where('transaction_type', 'interest_credit')
                ->where('reference_no', 'INT-' . $periodKey)
                ->exists();

            if ($alreadyCredited) {
                $skipped++;
                continue;
            }

            // Each account's own yearly rate (set when the account was opened). 0% accounts earn nothing.
            $annualRatePercent = round(max((float) ($account->interest_rate ?? 0), 0), 4);
            if ($annualRatePercent <= 0) {
                $skipped++;
                continue;
            }

            $balanceBefore = round((float) $account->balance, 2);
            $monthlyRate = ($annualRatePercent / 100) / 12;
            $interestAmount = round($balanceBefore * $monthlyRate, 2);

            if ($interestAmount <= 0) {
                $skipped++;
                continue;
            }

            $totalInterest += $interestAmount;
            if ($dryRun) {
                $this->line(sprintf('#%d %s %s @ %s%% on %s = %s', $account->id, $account->account_number, $account->account_type,
                    number_format($annualRatePercent, 2), number_format($balanceBefore, 2), number_format($interestAmount, 2)));
                $credited++;
                continue;
            }

            DB::transaction(function () use ($account, $balanceBefore, $interestAmount, $transactionDate, $periodKey, $annualRatePercent) {
                $balanceAfter = round($balanceBefore + $interestAmount, 2);

                SavingsAccountTransaction::create([
                    'savings_account_id' => $account->id,
                    'transaction_type' => 'interest_credit',
                    'amount' => $interestAmount,
                    'balance_before' => $balanceBefore,
                    'balance_after' => $balanceAfter,
                    'transaction_date' => $transactionDate,
                    'reference_no' => 'INT-' . $periodKey,
                    'note' => 'Month-end interest @ ' . number_format($annualRatePercent, 2, '.', '') . '% p.a. on balance ' . number_format($balanceBefore, 2, '.', ''),
                    'created_by' => null,
                ]);

                $account->balance = $balanceAfter;
                $account->save();
            });

            $credited++;
        }

        $typesLabel = implode(', ', $selectedAccountTypes);
        $this->info(sprintf('Monthly interest %s. Date: %s. Types: %s. Credited: %d, Skipped: %d, Total interest: %s',
            $dryRun ? 'DRY RUN (nothing saved)' : 'completed', $transactionDate, $typesLabel, $credited, $skipped, number_format($totalInterest, 2)));

        return self::SUCCESS;
    }
}
