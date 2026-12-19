<?php

namespace App\Console\Commands;

use App\Services\Arrears\ArrearsChecker;
use Carbon\Carbon;
use Illuminate\Console\Command;

/**
 * Arrears checker from the terminal (same code as Company settings > Arrears checker). Dry-run unless --apply.
 * Lists loans whose stored arrears / next due date differ from the schedule and payment history.
 * With --apply the listed loans are fixed (backup in storage/app/backups, each change in the activity log).
 * Running it again after --apply changes nothing.
 */
class CheckLoanArrears extends Command
{
    protected $signature = 'arrears:check
        {--module=all : microfinance, finance, speed_draft, mortgage or all}
        {--id=* : Only these loan ids (with one module)}
        {--date= : Business date to check against (default: today in Asia/Colombo)}
        {--details : Show how each expected value was worked out}
        {--apply : Fix the listed loans (default is dry-run)}';

    protected $description = 'Find loans with wrong arrears (dry-run by default).';

    public function handle(ArrearsChecker $checker): int
    {
        $apply = (bool) $this->option('apply');
        $asOf = $this->option('date') ? Carbon::parse((string) $this->option('date'))->startOfDay() : ArrearsChecker::businessToday();
        $module = (string) $this->option('module');
        $modules = $module === 'all' ? ArrearsChecker::MODULES : [$module];
        if (array_diff($modules, ArrearsChecker::MODULES) !== []) {
            $this->error('Unknown module. Use: ' . implode(', ', ArrearsChecker::MODULES) . ' or all.');

            return self::FAILURE;
        }
        $ids = array_values(array_filter(array_map('intval', (array) $this->option('id'))));

        $this->warn(($apply ? 'APPLY MODE: listed loans will be fixed.' : 'DRY RUN: nothing is saved. Re-run with --apply to fix.') . ' Date: ' . $asOf->toDateString());

        foreach ($modules as $name) {
            $result = $checker->check($name, $asOf, $ids);
            $summary = $result['summary'];
            $this->newLine();
            $this->info(sprintf('== %s: %d checked, %d with a problem (%d can be fixed). Stored %s, expected %s, difference %s',
                $name, $summary['loans_checked'], $summary['loans_with_problem'], $summary['can_fix'],
                number_format($summary['stored_total'], 2), number_format($summary['expected_total'], 2), number_format($summary['difference_total'], 2)));

            if ($result['rows'] === []) {
                continue;
            }

            $this->table(
                ['ID', 'Loan', 'Status', 'Stored', 'Expected', 'Difference', 'Due date', 'Problem', 'Fix'],
                array_map(fn (array $row): array => [
                    $row['id'],
                    $row['code'],
                    $row['status'],
                    number_format($row['stored'], 2),
                    $row['expected'] === null ? '-' : number_format($row['expected'], 2),
                    $row['difference'] === null ? '-' : number_format($row['difference'], 2),
                    ($row['stored_due_date'] ?? '-') === ($row['expected_due_date'] ?? '-') ? ($row['stored_due_date'] ?? '-') : ($row['stored_due_date'] ?? '-') . ' -> ' . ($row['expected_due_date'] ?? '-'),
                    $row['problem'],
                    $row['can_fix'] ? 'yes' : 'no',
                ], $result['rows'])
            );

            if ($this->option('details')) {
                foreach ($result['rows'] as $row) {
                    $this->line("  {$row['code']}:");
                    foreach (array_merge($row['explanation'], array_map(static fn ($w) => 'WARNING: ' . $w, $row['warnings'])) as $line) {
                        $this->line('    ' . $line);
                    }
                }
            }

            if ($apply) {
                $items = array_map(static fn (array $row): array => ['id' => $row['id'], 'stored' => $row['stored']],
                    array_values(array_filter($result['rows'], static fn (array $row): bool => $row['can_fix'])));
                $fixed = $checker->recover($name, $items, $asOf, 'arrears:check --apply');
                if ($fixed['backup']) {
                    $this->line('Backup: ' . $fixed['backup']);
                }
                $this->table(['ID', 'Loan', 'Result', 'Message'], array_map(static fn ($r) => [$r['id'], $r['code'], $r['result'], $r['message']], $fixed['results']));
            }
        }

        return self::SUCCESS;
    }
}
