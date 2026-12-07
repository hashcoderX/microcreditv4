<?php

namespace App\Services\ActivityLog;

use App\Models\ActivityLog;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

/**
 * The only place that writes the activity log.
 * Saves one row in `activity_logs` and the same entry as a JSON line in
 * storage/logs/activity-YYYY-MM-DD.log (the file survives a system reset).
 * Never throws: a logging problem must not break the action itself.
 */
class ActivityLogger
{
    /** Columns never copied into a snapshot. */
    private const HIDDEN_KEYS = ['password', 'remember_token', 'token', 'api_token', 'two_factor_secret', 'two_factor_recovery_codes'];

    /**
     * @param array{
     *   module: string, action: string, description: string,
     *   category?: string, severity?: string,
     *   subject_type?: ?string, subject_id?: mixed, subject_label?: ?string,
     *   branch_id?: mixed, reason?: ?string, before?: mixed, related?: mixed,
     *   amount_impact?: mixed, status_code?: ?int, request_id?: ?string, actor?: mixed,
     *   uuid?: string, restorable?: bool, restore_note?: ?string, restore_path?: ?string, restores_log_id?: ?int
     * } $entry
     */
    public static function record(array $entry, ?Request $request = null): ?ActivityLog
    {
        $request ??= request();

        try {
            $payload = self::buildPayload($entry, $request);
        } catch (Throwable $e) {
            Log::error('Activity log: could not build entry', ['error' => $e->getMessage(), 'action' => $entry['action'] ?? null]);

            return null;
        }

        // File copy first, so the event is kept even if the database write fails.
        try {
            Log::channel('activity')->info($payload['action'], $payload);
        } catch (Throwable $e) {
            Log::error('Activity log: file write failed', ['error' => $e->getMessage(), 'uuid' => $payload['uuid']]);
        }

        try {
            return ActivityLog::create($payload);
        } catch (Throwable $e) {
            Log::error('Activity log: database write failed', ['error' => $e->getMessage(), 'uuid' => $payload['uuid']]);

            return null;
        }
    }

    private static function buildPayload(array $entry, ?Request $request): array
    {
        $now = Carbon::now('UTC');
        $businessTimezone = (string) config('app.business_timezone', 'Asia/Colombo');
        $actor = self::actorSnapshot($entry['actor'] ?? $request?->user());

        $reason = trim((string) ($entry['reason'] ?? ''));

        return [
            'uuid' => isset($entry['uuid']) && $entry['uuid'] !== '' ? (string) $entry['uuid'] : (string) Str::uuid(),
            'occurred_at' => $now->toDateTimeString(),
            'business_date' => $now->copy()->setTimezone($businessTimezone)->toDateString(),
            'actor_user_id' => $actor['id'],
            'actor_name' => $actor['name'],
            'actor_email' => $actor['email'],
            'actor_role' => $actor['role'],
            'actor_branch_id' => $actor['branch_id'],
            'module' => Str::limit((string) $entry['module'], 40, ''),
            'action' => Str::limit((string) $entry['action'], 80, ''),
            'category' => (string) ($entry['category'] ?? 'delete'),
            'severity' => (string) ($entry['severity'] ?? 'normal'),
            'subject_type' => isset($entry['subject_type']) ? (string) $entry['subject_type'] : null,
            'subject_id' => isset($entry['subject_id']) && $entry['subject_id'] !== '' ? (string) $entry['subject_id'] : null,
            'subject_label' => isset($entry['subject_label']) ? Str::limit((string) $entry['subject_label'], 190, '') : null,
            'branch_id' => is_numeric($entry['branch_id'] ?? null) ? (int) $entry['branch_id'] : null,
            'description' => (string) $entry['description'],
            'reason' => $reason !== '' ? Str::limit($reason, 2000, '') : null,
            'before' => self::clean($entry['before'] ?? null),
            'related' => self::clean($entry['related'] ?? null),
            'amount_impact' => is_numeric($entry['amount_impact'] ?? null) ? round((float) $entry['amount_impact'], 2) : null,
            'restorable' => (bool) ($entry['restorable'] ?? false),
            'restore_note' => isset($entry['restore_note']) ? Str::limit((string) $entry['restore_note'], 255, '') : null,
            'restore_path' => $entry['restore_path'] ?? null,
            'restores_log_id' => isset($entry['restores_log_id']) ? (int) $entry['restores_log_id'] : null,
            'http_method' => $request?->method(),
            'route' => $request?->route()?->uri(),
            'url' => $request ? Str::limit($request->fullUrl(), 500, '') : null,
            'status_code' => $entry['status_code'] ?? null,
            'ip_address' => $request?->ip(),
            'user_agent' => $request ? Str::limit((string) $request->userAgent(), 500, '') : null,
            'request_id' => $entry['request_id'] ?? null,
            'created_at' => $now->toDateTimeString(),
        ];
    }

    /**
     * @return array{id: ?int, name: ?string, email: ?string, role: ?string, branch_id: ?int}
     */
    private static function actorSnapshot(mixed $user): array
    {
        $snapshot = ['id' => null, 'name' => null, 'email' => null, 'role' => null, 'branch_id' => null];
        if (!is_object($user)) {
            return $snapshot;
        }

        $snapshot['id'] = isset($user->id) ? (int) $user->id : null;
        $snapshot['name'] = isset($user->name) ? (string) $user->name : null;
        $snapshot['email'] = isset($user->email) ? (string) $user->email : null;
        $snapshot['branch_id'] = is_numeric($user->branch_id ?? null) ? (int) $user->branch_id : null;

        // Role names may be unreadable after a system reset – keep what we can.
        try {
            $roles = method_exists($user, 'roles') ? $user->roles()->pluck('name')->filter()->implode(', ') : '';
            $designation = (string) optional($user->designation ?? null)->name;
            $snapshot['role'] = Str::limit(trim($roles !== '' ? $roles : $designation), 190, '') ?: null;
        } catch (Throwable) {
            $snapshot['role'] = null;
        }

        return $snapshot;
    }

    /** Remove secrets from snapshots (recursively). */
    private static function clean(mixed $value): mixed
    {
        if (is_object($value)) {
            $value = method_exists($value, 'toArray') ? $value->toArray() : (array) $value;
        }

        if (!is_array($value)) {
            return $value;
        }

        $out = [];
        foreach ($value as $key => $item) {
            if (is_string($key) && in_array(strtolower($key), self::HIDDEN_KEYS, true)) {
                continue;
            }
            $out[$key] = self::clean($item);
        }

        return $out;
    }
}
