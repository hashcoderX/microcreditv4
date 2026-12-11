<?php

namespace App\Services\System;

use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Throwable;

/**
 * On / Off switches for the night arrears jobs (Company Settings → System admin).
 *
 * Stored in system_settings as "night_job.<job>" = "1" / "0".
 * routes/console.php asks isEnabled() before each scheduled run, so "Off" means the
 * scheduler skips the job. Running the command by hand still works.
 * When a switch was never saved, the default below is used (= the behaviour before
 * the switch existed).
 */
class NightJobSettings
{
    /**
     * @return array<string, array{label: string, time: string, command: string, description: string, log: string}>
     */
    public static function jobs(): array
    {
        return [
            'microfinance_arrears' => [
                'label' => 'Microfinance night arrears job',
                'time' => '00:10',
                'command' => 'microfinance:recalculate-arrears',
                'description' => 'Adds one installment to arrears for each due date whose grace period has passed (active microfinance loans).',
                'log' => 'logs/microfinance-arrears.log',
            ],
            'finance_arrears' => [
                'label' => 'Finance leasing night arrears job',
                'time' => '00:15',
                'command' => 'finance:recalculate-arrears --apply',
                'description' => 'Brings arrears and due dates of leasing loans up to today, following the contract schedule.',
                'log' => 'logs/finance-arrears.log',
            ],
            'speed_draft_arrears' => [
                'label' => 'Speed Draft night arrears job',
                'time' => '00:20',
                'command' => 'finance:speed-draft-arrears --apply',
                'description' => 'Adds unpaid interest to the draft value after the due date and grace days.',
                'log' => 'logs/finance-speed-draft-arrears.log',
            ],
        ];
    }

    public static function exists(string $job): bool
    {
        return isset(self::jobs()[$job]);
    }

    /** Value used when the switch was never saved (same as before the switch existed). */
    public static function defaultFor(string $job): bool
    {
        return match ($job) {
            'speed_draft_arrears' => (bool) config('finance.speed_draft_auto_arrears_enabled', false),
            default => true,
        };
    }

    public static function isEnabled(string $job): bool
    {
        if (!self::exists($job)) {
            return false;
        }

        try {
            if (!Schema::hasTable('system_settings')) {
                return self::defaultFor($job);
            }
            $value = DB::table('system_settings')->where('key', self::key($job))->value('value');
        } catch (Throwable) {
            // Database not reachable: keep the old behaviour rather than silently stopping the job.
            return self::defaultFor($job);
        }

        return $value === null ? self::defaultFor($job) : $value === '1';
    }

    public static function setEnabled(string $job, bool $enabled, ?string $changedBy = null): void
    {
        if (!self::exists($job)) {
            return;
        }

        $before = self::isEnabled($job);
        DB::table('system_settings')->updateOrInsert(
            ['key' => self::key($job)],
            ['value' => $enabled ? '1' : '0', 'updated_at' => now(), 'created_at' => now()]
        );

        if ($before !== $enabled) {
            // Leave a line in the job's own log, so the morning log check shows why it did not run.
            $line = '[' . now(config('app.business_timezone', 'Asia/Colombo'))->format('Y-m-d H:i:s') . '] '
                . 'Night job turned ' . ($enabled ? 'ON' : 'OFF') . ' in System admin'
                . ($changedBy ? ' by ' . $changedBy : '') . PHP_EOL;
            @file_put_contents(storage_path(self::jobs()[$job]['log']), $line, FILE_APPEND);
        }
    }

    /**
     * @return list<array{key: string, label: string, time: string, description: string, enabled: bool, is_default: bool, last_log_at: ?string}>
     */
    public static function all(): array
    {
        $saved = [];
        try {
            if (Schema::hasTable('system_settings')) {
                $saved = DB::table('system_settings')
                    ->whereIn('key', array_map([self::class, 'key'], array_keys(self::jobs())))
                    ->pluck('value', 'key')
                    ->all();
            }
        } catch (Throwable) {
            $saved = [];
        }

        $rows = [];
        foreach (self::jobs() as $job => $info) {
            $logPath = storage_path($info['log']);
            $rows[] = [
                'key' => $job,
                'label' => $info['label'],
                'time' => $info['time'],
                'description' => $info['description'],
                'enabled' => self::isEnabled($job),
                'is_default' => !array_key_exists(self::key($job), $saved),
                'last_log_at' => is_file($logPath)
                    ? Carbon::createFromTimestamp((int) filemtime($logPath))
                        ->setTimezone(config('app.business_timezone', 'Asia/Colombo'))
                        ->format('Y-m-d H:i')
                    : null,
            ];
        }

        return $rows;
    }

    private static function key(string $job): string
    {
        return 'night_job.' . $job;
    }
}
