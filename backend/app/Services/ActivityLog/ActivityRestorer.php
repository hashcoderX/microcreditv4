<?php

namespace App\Services\ActivityLog;

use App\Http\Controllers\Api\FinanceController;
use App\Http\Controllers\Api\Microfinance\HolidayController;
use App\Http\Controllers\Api\Microfinance\LoanCollectionController;
use App\Http\Controllers\Api\SavingsAccountController;
use App\Models\ActivityLog;
use App\Models\Finance;
use App\Models\User;
use Illuminate\Database\QueryException;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use Throwable;

/**
 * Undo a delete from the activity log ("restore as before").
 *
 * Steps (all in one database transaction):
 *  1. Put back every saved row that is missing, with the same id (parents first).
 *  2. Rows that were soft-deleted by this action get deleted_at cleared.
 *  3. Rows the delete changed (links set to NULL, staff moved, balances reduced) are put back –
 *     only if nobody changed them since (exact), or by adding back the same difference (delta).
 *  4. The same recalculation the system uses runs (loan rebuild + collector wallet, finance ledger,
 *     savings balances, holiday date shifts).
 * Check mode runs all of this and then rolls back, so the Super Admin sees the result first.
 * Apply mode commits, copies the saved files back, and writes a "restored" entry in the log.
 */
class ActivityRestorer
{
    /** Tables where a watched row was changed after the delete (old values could not be put back). */
    private array $conflictTables = [];

    /** @return array{ok: bool, applied: bool, message: string, report: array} */
    public function run(ActivityLog $log, User $user, bool $apply, ?string $reason = null): array
    {
        $report = [
            'inserted' => [],
            'undeleted' => [],
            'already_present' => [],
            'links_restored' => 0,
            'balances_restored' => 0,
            'skipped_changed' => [],
            'files_to_restore' => 0,
            'recalculation' => null,
        ];

        try {
            $data = $this->loadSnapshot($log);
        } catch (RuntimeException $e) {
            return ['ok' => false, 'applied' => false, 'message' => $e->getMessage(), 'report' => $report];
        }

        $this->conflictTables = [];
        DB::beginTransaction();
        try {
            $this->guardRoot($data);
            $this->restoreRows($data, $report);
            $this->restoreWatchedRows($data, $report);
            $report['recalculation'] = $this->runHook($data);
            $report['files_to_restore'] = count($this->missingFiles($data));

            if (!$apply) {
                DB::rollBack();

                return ['ok' => true, 'applied' => false, 'message' => 'Check only – nothing was saved.', 'report' => $report];
            }

            $restoreEntry = ActivityLogger::record([
                'module' => $log->module,
                'action' => preg_replace('/\.deleted$/', '', (string) $log->action) . '.restored',
                'category' => 'restore',
                'severity' => $log->severity,
                'subject_type' => $log->subject_type,
                'subject_id' => $log->subject_id,
                'subject_label' => $log->subject_label,
                'branch_id' => $log->branch_id,
                'description' => 'Restored (undo of activity log #' . $log->id . '): ' . $log->description,
                'reason' => $reason,
                'amount_impact' => $log->amount_impact,
                'related' => ['restore_summary' => $report],
                'restores_log_id' => $log->id,
                'actor' => $user,
            ]);

            if (!$restoreEntry) {
                throw new RuntimeException('Could not write the restore entry in the activity log.');
            }

            DB::commit();
        } catch (Throwable $e) {
            DB::rollBack();

            return ['ok' => false, 'applied' => false, 'message' => $this->friendlyError($e), 'report' => $report];
        }

        $report['files_restored'] = $this->copyFilesBack($data);
        $this->clearCaches();

        return ['ok' => true, 'applied' => true, 'message' => 'Restored successfully.', 'report' => $report];
    }

    /** Short summary of the saved copy, for the detail screen. */
    public function summary(ActivityLog $log): array
    {
        try {
            $data = $this->loadSnapshot($log);
        } catch (RuntimeException $e) {
            return ['available' => false, 'note' => $e->getMessage()];
        }

        $tables = [];
        foreach ($data['rows'] as $table => $rows) {
            $tables[$table] = count($rows);
        }

        return [
            'available' => true,
            'tables' => $tables,
            'linked_changes' => count($data['watch']),
            'files' => count($data['files']),
            'recalculation' => $data['hook'],
        ];
    }

    private function loadSnapshot(ActivityLog $log): array
    {
        if (!$log->restorable || !$log->restore_path) {
            throw new RuntimeException($log->restore_note ?: 'This entry cannot be restored.');
        }

        if (ActivityLog::query()->where('restores_log_id', $log->id)->exists()) {
            throw new RuntimeException('This delete was already restored.');
        }

        $path = storage_path('app/' . $log->restore_path);
        if (!is_file($path)) {
            throw new RuntimeException('The saved copy for this delete is missing (' . $log->restore_path . ').');
        }

        $data = json_decode((string) file_get_contents($path), true);
        if (!is_array($data) || !isset($data['rows']) || !is_array($data['rows'])) {
            throw new RuntimeException('The saved copy for this delete cannot be read.');
        }

        $data['watch'] = is_array($data['watch'] ?? null) ? $data['watch'] : [];
        $data['files'] = is_array($data['files'] ?? null) ? $data['files'] : [];
        $data['hook_args'] = is_array($data['hook_args'] ?? null) ? $data['hook_args'] : [];

        return $data;
    }

    /** The main record must not be back already (e.g. created again by hand). */
    private function guardRoot(array $data): void
    {
        $root = $data['root'] ?? null;
        if (!$root) {
            return;
        }

        $current = DB::table($root['table'])->where('id', $root['id'])->first();
        if ($current && (!property_exists($current, 'deleted_at') || $current->deleted_at === null)) {
            throw new RuntimeException('The record already exists again (' . $root['table'] . ' #' . $root['id'] . '). Nothing to restore.');
        }
    }

    private function restoreRows(array $data, array &$report): void
    {
        foreach ($this->tablesParentsFirst(array_keys($data['rows'])) as $table) {
            $hasDeletedAt = Schema::hasColumn($table, 'deleted_at');
            $columns = array_flip(Schema::getColumnListing($table));

            foreach ($data['rows'][$table] as $id => $row) {
                $current = DB::table($table)->where('id', $id)->first();

                if (!$current) {
                    // Only columns that still exist in the table (a later migration may have removed one).
                    DB::table($table)->insert(array_intersect_key($row, $columns));
                    $report['inserted'][$table] = ($report['inserted'][$table] ?? 0) + 1;
                    continue;
                }

                if ($hasDeletedAt && ($row['deleted_at'] ?? null) === null && $current->deleted_at !== null) {
                    $update = ['deleted_at' => null];
                    foreach (['deleted_by', 'deletion_reason'] as $column) {
                        if (isset($columns[$column])) {
                            $update[$column] = $row[$column] ?? null;
                        }
                    }
                    DB::table($table)->where('id', $id)->update($update);
                    $report['undeleted'][$table] = ($report['undeleted'][$table] ?? 0) + 1;
                    continue;
                }

                $report['already_present'][$table] = ($report['already_present'][$table] ?? 0) + 1;
            }
        }
    }

    private function restoreWatchedRows(array $data, array &$report): void
    {
        foreach ($data['watch'] as $item) {
            if (!empty($item['gone']) || !is_array($item['after'] ?? null)) {
                continue; // the row itself was removed – put back by restoreRows()
            }

            $table = (string) $item['table'];
            $current = DB::table($table)->where('id', $item['id'])->first(array_keys($item['before']));
            if (!$current) {
                $report['skipped_changed'][] = "{$table} #{$item['id']} no longer exists";
                $this->conflictTables[$table] = true;
                continue;
            }
            $current = (array) $current;

            $update = [];
            foreach ($item['before'] as $column => $before) {
                $after = $item['after'][$column] ?? null;
                if ($this->same($before, $after)) {
                    continue; // the delete did not change this column
                }

                if (($item['mode'] ?? 'exact') === 'delta') {
                    // Money balance: add back exactly what the delete took off.
                    $update[$column] = number_format(round((float) $current[$column] + ((float) $before - (float) $after), 2), 2, '.', '');
                    continue;
                }

                if ($this->same($current[$column] ?? null, $after)) {
                    $update[$column] = $before;
                } elseif (!$this->same($current[$column] ?? null, $before)) {
                    $report['skipped_changed'][] = "{$table} #{$item['id']} {$column} was changed after the delete – left as it is";
                    $this->conflictTables[$table] = true;
                }
            }

            if ($update !== []) {
                DB::table($table)->where('id', $item['id'])->update($update);
                if (($item['mode'] ?? 'exact') === 'delta') {
                    $report['balances_restored']++;
                } else {
                    $report['links_restored']++;
                }
            }
        }
    }

    /** Re-run the system's own calculation for this kind of record. */
    private function runHook(array $data): ?string
    {
        $args = $data['hook_args'];

        switch ($data['hook'] ?? null) {
            case 'mf_payment':
                if (!isset($this->conflictTables['mf_loan_requests']) && !isset($this->conflictTables['mf_loan_collections'])) {
                    return 'Loan, payments and collector wallet put back exactly as before.';
                }
                app(LoanCollectionController::class)->rebuildLoanAfterRestore((int) $args['loan_id']);

                return 'The loan was changed after the delete, so it was recalculated from its payments. Collector wallet put back.';
            case 'finance_payment':
                if (!isset($this->conflictTables['finances']) && !isset($this->conflictTables['finance_collections'])) {
                    return 'Finance loan and payments put back exactly as before.';
                }
                $finance = Finance::query()->whereKey((int) $args['finance_id'])->lockForUpdate()->first();
                if ($finance) {
                    app(FinanceController::class)->rebuildFinanceLedger($finance);
                }

                return 'The loan was changed after the delete, so its balance and arrears were recalculated (please check extra charges on this loan).';
            case 'savings_transaction':
                app(SavingsAccountController::class)->recalculateBalancesAfterRestore((int) $args['account_id']);

                return 'Savings running balances and account balance recalculated.';
            case 'holiday':
                $shifted = app(HolidayController::class)->reapplyHolidayAfterRestore((int) $args['holiday_id']);

                return "Loan due / collection dates moved forward again ({$shifted}).";
            case 'mf_cache':
                return 'Microfinance lists refreshed.';
            default:
                return null;
        }
    }

    /** @return string[] */
    private function missingFiles(array $data): array
    {
        $disk = Storage::disk('public');
        $directory = RestoreSnapshot::directory((string) $data['uuid']);

        return array_values(array_filter($data['files'], static fn ($path) => !$disk->exists($path) && is_file($directory . '/files/' . $path)));
    }

    private function copyFilesBack(array $data): int
    {
        $copied = 0;
        try {
            $disk = Storage::disk('public');
            $directory = RestoreSnapshot::directory((string) $data['uuid']);
            foreach ($this->missingFiles($data) as $path) {
                $target = $disk->path($path);
                File::ensureDirectoryExists(dirname($target));
                File::copy($directory . '/files/' . $path, $target);
                $copied++;
            }
        } catch (Throwable $e) {
            report($e);
        }

        return $copied;
    }

    private function clearCaches(): void
    {
        try {
            app(LoanCollectionController::class)->clearIndexCache();
        } catch (Throwable $e) {
            report($e);
        }
    }

    /**
     * Order tables so a parent is inserted before rows that point at it.
     *
     * @param string[] $tables
     * @return string[]
     */
    private function tablesParentsFirst(array $tables): array
    {
        $set = array_flip($tables);
        $parentsOf = array_fill_keys($tables, []);
        foreach (RestoreSnapshot::foreignKeys() as $parent => $children) {
            if (!isset($set[$parent])) {
                continue;
            }
            foreach ($children as [$child]) {
                if (isset($set[$child]) && $child !== $parent) {
                    $parentsOf[$child][$parent] = true;
                }
            }
        }

        $ordered = [];
        while ($parentsOf !== []) {
            $ready = array_keys(array_filter($parentsOf, static fn ($parents) => $parents === []));
            if ($ready === []) {
                // Circular links: keep the remaining order as captured.
                $ready = array_keys($parentsOf);
            }
            foreach ($ready as $table) {
                $ordered[] = $table;
                unset($parentsOf[$table]);
                foreach ($parentsOf as $child => $parents) {
                    unset($parentsOf[$child][$table]);
                }
            }
        }

        return $ordered;
    }

    private function same(mixed $a, mixed $b): bool
    {
        if ($a === null || $b === null) {
            return $a === $b || ((string) $a === '' && (string) $b === '');
        }
        if (is_numeric($a) && is_numeric($b)) {
            return abs((float) $a - (float) $b) < 0.000001;
        }

        return (string) $a === (string) $b;
    }

    private function friendlyError(Throwable $e): string
    {
        if ($e instanceof HttpResponseException) {
            $payload = json_decode((string) $e->getResponse()->getContent(), true);

            return (string) ($payload['message'] ?? 'The system refused the restore.');
        }

        if ($e instanceof QueryException) {
            $code = (string) ($e->errorInfo[1] ?? '');
            if ($code === '1062') {
                return 'Cannot restore: a code or number of this record is now used by another record (' . $this->shortSqlMessage($e) . ').';
            }
            if ($code === '1452') {
                return 'Cannot restore: a record it belongs to (for example a branch, route or customer) no longer exists.';
            }

            return 'Cannot restore: database error (' . $this->shortSqlMessage($e) . ').';
        }

        if ($e instanceof RuntimeException) {
            return $e->getMessage();
        }

        report($e);

        return 'Cannot restore: ' . $e->getMessage();
    }

    private function shortSqlMessage(QueryException $e): string
    {
        return mb_substr((string) ($e->errorInfo[2] ?? $e->getMessage()), 0, 160);
    }
}
