<?php

namespace App\Console\Commands;

use App\Models\ActivityLog;
use App\Services\ActivityLog\RestoreSnapshot;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;

/**
 * One-off (2026-12-03): make the delete of microfinance payment #8294 restorable from the Activity Log.
 *
 * The payment (loan RL-TDM-DL-002-L0010, 1,000.00) was deleted at 2026-12-03 12:46:47 UTC, before the
 * restore feature existed, so no restore copy was saved. The payment row is only soft-deleted.
 * The loan values from before the delete are proven from the backup
 * storage/app/backups/mf_loan_requests_before_scheme_column_20261203_083756.sql (taken after the payment
 * was made; no other payment or change on this loan until the delete).
 *
 * This command only writes the restore copy and marks log entry #3 as restorable. It does NOT restore
 * anything – a Super Admin does that with "Check restore" / "Restore now" on the Activity Log screen.
 * Dry run unless --apply. Running it again changes nothing.
 */
class AttachRestoreCopyPayment8294 extends Command
{
    protected $signature = 'activity:attach-restore-copy-8294 {--apply : Save the restore copy (default is dry-run)}';

    protected $description = 'Attach a restore copy to the activity log entry for deleted payment #8294 (dry-run by default).';

    private const LOG_ID = 3;
    private const PAYMENT_ID = 8294;
    private const LOAN_ID = 20;
    private const WALLET_ID = 8;
    private const DELETED_AT = '2026-12-03 12:46:47';

    /** Loan 20 before the delete (from the backup). */
    private const LOAN_BEFORE = [
        'loan_balance' => '24666.35',
        'next_payment_date' => '2026-12-03',
        'due_date' => '2026-12-03',
        'arrears_balance' => '12000.00',
        'penalty_starts_on' => '2026-12-06',
    ];

    /** Loan 20 right after the delete (written by the delete at 12:46:47). */
    private const LOAN_AFTER = [
        'loan_balance' => '25333.02',
        'next_payment_date' => '2027-03-04',
        'due_date' => '2026-12-02',
        'arrears_balance' => '-104000.00',
        'penalty_starts_on' => '2026-12-05',
    ];

    /** Collector wallet: the delete took 1,000.00 off. */
    private const WALLET_BEFORE = '3567380.00';
    private const WALLET_AFTER = '3566380.00';

    public function handle(): int
    {
        $apply = (bool) $this->option('apply');
        $this->warn($apply ? 'APPLY MODE: the restore copy will be saved.' : 'DRY RUN: nothing is saved. Re-run with --apply to save.');

        $log = ActivityLog::query()->find(self::LOG_ID);
        if (!$log || $log->action !== 'mf_payment.deleted' || (string) $log->subject_id !== (string) self::PAYMENT_ID) {
            $this->error('Activity log entry #' . self::LOG_ID . ' is not the delete of payment #' . self::PAYMENT_ID . '. Nothing done.');

            return self::FAILURE;
        }

        if ($log->restorable && $log->restore_path) {
            $this->info('Entry #' . self::LOG_ID . ' already has a restore copy (' . $log->restore_path . '). Nothing to do.');

            return self::SUCCESS;
        }

        if (ActivityLog::query()->where('restores_log_id', $log->id)->exists()) {
            $this->info('This delete was already restored. Nothing to do.');

            return self::SUCCESS;
        }

        $payment = DB::table('mf_loan_collections')->where('id', self::PAYMENT_ID)->first();
        if (!$payment || (string) $payment->deleted_at !== self::DELETED_AT || (int) $payment->mf_loan_request_id !== self::LOAN_ID) {
            $this->error('Payment #' . self::PAYMENT_ID . ' is not in the expected deleted state. Nothing done.');

            return self::FAILURE;
        }

        $loan = (array) DB::table('mf_loan_requests')->where('id', self::LOAN_ID)->first(array_keys(self::LOAN_AFTER));
        $rows = [];
        $changedSince = false;
        foreach (self::LOAN_AFTER as $column => $after) {
            $now = (string) ($loan[$column] ?? '');
            $same = $now === $after;
            $changedSince = $changedSince || !$same;
            $rows[] = [$column, self::LOAN_BEFORE[$column], $after, $now, $same ? 'yes' : 'NO'];
        }
        $this->table(['Loan 20 field', 'Before delete (backup)', 'After delete', 'Now', 'Unchanged since delete'], $rows);

        $wallet = (string) DB::table('employee_wallets')->where('id', self::WALLET_ID)->value('current_balance');
        $this->line('Collector wallet #' . self::WALLET_ID . ': before delete ' . self::WALLET_BEFORE . ', after delete ' . self::WALLET_AFTER
            . ', now ' . $wallet . ' → restore adds back 1,000.00.');

        if ($changedSince) {
            $this->warn('The loan was changed after the delete. The copy can still be saved; on restore the changed fields stay as they are now and the loan is recalculated instead.');
        }

        $paymentRow = (array) $payment;
        $paymentRow['deleted_at'] = null;
        $paymentRow['deleted_by'] = null;
        $paymentRow['deletion_reason'] = null;

        $payload = [
            'version' => 1,
            'uuid' => $log->uuid,
            'definition' => 'DELETE api/microfinance/collections/{collection}',
            'root' => ['table' => 'mf_loan_collections', 'id' => (string) self::PAYMENT_ID],
            'hook' => 'mf_payment',
            'hook_args' => ['loan_id' => self::LOAN_ID],
            'rows' => ['mf_loan_collections' => [(string) self::PAYMENT_ID => $paymentRow]],
            'watch' => [
                ['table' => 'mf_loan_requests', 'id' => (string) self::LOAN_ID, 'mode' => 'exact', 'before' => self::LOAN_BEFORE, 'after' => self::LOAN_AFTER, 'gone' => false],
                ['table' => 'employee_wallets', 'id' => (string) self::WALLET_ID, 'mode' => 'delta', 'before' => ['current_balance' => self::WALLET_BEFORE], 'after' => ['current_balance' => self::WALLET_AFTER], 'gone' => false],
            ],
            'files' => [],
            'source' => 'Attached later by activity:attach-restore-copy-8294 (loan values from backup mf_loan_requests_before_scheme_column_20261203_083756.sql).',
        ];

        if (!$apply) {
            $this->info('Dry run finished. With --apply, entry #' . self::LOG_ID . ' gets a restore copy and shows a Restore button.');

            return self::SUCCESS;
        }

        // Backup of the log row before changing it (golden rule 1).
        $backupDir = storage_path('app/backups');
        File::ensureDirectoryExists($backupDir);
        $backupFile = $backupDir . '/activity_logs_before_restore_copy_8294_' . now('Asia/Colombo')->format('Ymd_His') . '.json';
        File::put($backupFile, json_encode(DB::table('activity_logs')->where('id', self::LOG_ID)->first(), JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
        $this->line('Backup: ' . $backupFile);

        $directory = RestoreSnapshot::directory($log->uuid);
        File::ensureDirectoryExists($directory);
        File::put($directory . '/restore.json', json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));

        $log->restorable = true;
        $log->restore_note = null;
        $log->restore_path = 'activity-restore/' . $log->uuid . '/restore.json';
        $log->save();

        $this->info('Saved. Open System → Activity Log, entry for payment #' . self::PAYMENT_ID . ', and use Restore.');

        return self::SUCCESS;
    }
}
