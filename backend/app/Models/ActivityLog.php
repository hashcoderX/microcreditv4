<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use RuntimeException;

/**
 * One activity log entry. Append-only: rows can be added, never changed or deleted
 * from the application. Write only through App\Services\ActivityLog\ActivityLogger.
 */
class ActivityLog extends Model
{
    public const UPDATED_AT = null;

    protected $table = 'activity_logs';

    protected $guarded = ['id'];

    protected $hidden = [];

    protected function casts(): array
    {
        return [
            'occurred_at' => 'datetime',
            'business_date' => 'date:Y-m-d',
            'before' => 'array',
            'related' => 'array',
            'amount_impact' => 'decimal:2',
            'restorable' => 'boolean',
        ];
    }

    protected static function booted(): void
    {
        // Only a restore copy may be attached later (restorable / restore_note / restore_path).
        // Who, when, what and why can never be changed.
        static::updating(function (ActivityLog $log) {
            $allowed = ['restorable', 'restore_note', 'restore_path'];
            if (array_diff(array_keys($log->getDirty()), $allowed) !== []) {
                throw new RuntimeException('Activity log entries cannot be changed.');
            }
        });

        static::deleting(function () {
            throw new RuntimeException('Activity log entries cannot be deleted.');
        });
    }
}
