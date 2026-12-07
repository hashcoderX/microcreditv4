<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\User;
use App\Services\ActivityLog\ActivityLogger;
use App\Services\ActivityLog\ActivityRestorer;
use App\Services\ActivityLog\RestoreSnapshot;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Activity log screen (read-only). Super Admin only – the entries can contain customer data.
 * There is no route to change or delete log entries.
 */
class ActivityLogController extends Controller
{
    /** Summary entry written by clear(). Kept forever: it can not be selected or deleted. */
    public const CLEARED_ACTION = 'activity_log.cleared';

    private const LIST_COLUMNS = [
        'id', 'occurred_at', 'business_date', 'actor_user_id', 'actor_name', 'actor_email', 'actor_role',
        'module', 'action', 'category', 'severity', 'subject_type', 'subject_id', 'subject_label',
        'branch_id', 'description', 'reason', 'amount_impact', 'ip_address',
        'restorable', 'restore_note', 'restores_log_id',
    ];

    public function index(Request $request): JsonResponse
    {
        if ($denied = $this->denyUnlessSuperAdmin($request)) {
            return $denied;
        }

        $validated = $request->validate([
            'from' => 'nullable|date_format:Y-m-d',
            'to' => 'nullable|date_format:Y-m-d',
            'module' => 'nullable|string|max:40',
            'severity' => 'nullable|in:critical,normal,info',
            'actor_user_id' => 'nullable|integer',
            'search' => 'nullable|string|max:100',
            'per_page' => 'nullable|integer|min:10|max:100',
        ]);

        $query = ActivityLog::query()->select(self::LIST_COLUMNS);

        if (!empty($validated['from'])) {
            $query->where('business_date', '>=', $validated['from']);
        }
        if (!empty($validated['to'])) {
            $query->where('business_date', '<=', $validated['to']);
        }
        if (!empty($validated['module'])) {
            $query->where('module', $validated['module']);
        }
        if (!empty($validated['severity'])) {
            $query->where('severity', $validated['severity']);
        }
        if (!empty($validated['actor_user_id'])) {
            $query->where('actor_user_id', (int) $validated['actor_user_id']);
        }
        if (!empty($validated['search'])) {
            $term = '%' . str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], trim($validated['search'])) . '%';
            $query->where(function ($inner) use ($term) {
                $inner->where('description', 'like', $term)
                    ->orWhere('subject_label', 'like', $term)
                    ->orWhere('reason', 'like', $term)
                    ->orWhere('actor_name', 'like', $term)
                    ->orWhere('actor_email', 'like', $term);
            });
        }

        $page = $query->orderByDesc('id')->paginate((int) ($validated['per_page'] ?? 25));
        $items = collect($page->items());
        $restoredBy = $this->restoreEntriesFor($items->pluck('id')->all());
        $items = $items->map(function (ActivityLog $row) use ($restoredBy) {
            $data = $row->toArray();
            $data['restored_by'] = $restoredBy[$row->id] ?? null;

            return $data;
        });

        return response()->json([
            'data' => $items->values(),
            'meta' => [
                'current_page' => $page->currentPage(),
                'last_page' => $page->lastPage(),
                'per_page' => $page->perPage(),
                'total' => $page->total(),
            ],
            'filters' => [
                'modules' => ActivityLog::query()->distinct()->orderBy('module')->pluck('module')->values(),
                'actors' => ActivityLog::query()
                    ->whereNotNull('actor_user_id')
                    ->selectRaw('actor_user_id as id, max(actor_name) as name, max(actor_email) as email')
                    ->groupBy('actor_user_id')
                    ->orderBy('name')
                    ->get(),
            ],
        ]);
    }

    public function show(Request $request, int $id): JsonResponse
    {
        if ($denied = $this->denyUnlessSuperAdmin($request)) {
            return $denied;
        }

        $log = ActivityLog::query()->find($id);
        if (!$log) {
            return response()->json(['message' => 'Activity log entry not found.'], 404);
        }

        $data = $log->toArray();
        unset($data['restore_path']);
        $data['restored_by'] = $this->restoreEntriesFor([$log->id])[$log->id] ?? null;
        $data['restore'] = $log->restorable ? app(ActivityRestorer::class)->summary($log) : null;

        return response()->json(['data' => $data]);
    }

    /**
     * Restore a deleted record as it was. Super Admin only.
     * apply = false (default): check only – runs the restore, rolls it back and shows the result.
     * apply = true: restore for real and write a "restored" entry in the log (reason required).
     */
    public function restore(Request $request, int $id): JsonResponse
    {
        if ($denied = $this->denyUnlessSuperAdmin($request)) {
            return $denied;
        }

        $validated = $request->validate([
            'apply' => 'nullable|boolean',
            'reason' => 'nullable|string|max:500',
        ]);

        $log = ActivityLog::query()->find($id);
        if (!$log) {
            return response()->json(['message' => 'Activity log entry not found.'], 404);
        }

        $apply = (bool) ($validated['apply'] ?? false);
        $reason = trim((string) ($validated['reason'] ?? ''));
        if ($apply && $reason === '') {
            return response()->json(['message' => 'Please enter the reason for this restore.'], 422);
        }

        $result = app(ActivityRestorer::class)->run($log, $request->user(), $apply, $reason !== '' ? $reason : null);

        return response()->json($result, $result['ok'] ? 200 : 409);
    }

    /**
     * Delete activity log entries for real (selected ids, or all). Super Admin only.
     * Their restore copies are deleted too, so those deletes can no longer be restored.
     * The daily file copy (storage/logs/activity-*.log) is kept.
     * A summary entry "activity_log.cleared" is written; summary entries themselves are never deleted.
     */
    public function clear(Request $request): JsonResponse
    {
        if ($denied = $this->denyUnlessSuperAdmin($request)) {
            return $denied;
        }

        $validated = $request->validate([
            'all' => 'nullable|boolean',
            'ids' => 'nullable|array|max:1000',
            'ids.*' => 'integer|min:1',
            'reason' => 'nullable|string|max:500',
        ]);

        $all = (bool) ($validated['all'] ?? false);
        $ids = array_values(array_unique(array_map('intval', $validated['ids'] ?? [])));
        if (!$all && $ids === []) {
            return response()->json(['message' => 'Select at least one entry to delete.'], 422);
        }

        $query = ActivityLog::query()->where('action', '!=', self::CLEARED_ACTION);
        if (!$all) {
            $query->whereIn('id', $ids);
        }

        $targets = $query->get(['id', 'uuid', 'restore_path']);
        if ($targets->isEmpty()) {
            return response()->json(['message' => 'Nothing to delete.'], 422);
        }

        $deletedIds = $targets->pluck('id')->map(fn ($id) => (int) $id)->all();
        $restoreDirs = $targets->filter(fn (ActivityLog $row) => !empty($row->restore_path))
            ->map(fn (ActivityLog $row) => RestoreSnapshot::directory((string) $row->uuid))
            ->values()
            ->all();

        $count = DB::transaction(function () use ($deletedIds, $all, $request, $validated) {
            // Query-builder delete on purpose: the ActivityLog model refuses single-row deletes.
            $count = 0;
            foreach (array_chunk($deletedIds, 500) as $chunk) {
                $count += DB::table('activity_logs')->whereIn('id', $chunk)->where('action', '!=', self::CLEARED_ACTION)->delete();
            }

            ActivityLogger::record([
                'module' => 'system',
                'action' => self::CLEARED_ACTION,
                'category' => 'delete',
                'severity' => 'critical',
                'subject_type' => 'activity_logs',
                'subject_label' => $all ? 'all entries' : count($deletedIds) . ' selected entries',
                'description' => sprintf(
                    'Deleted %d activity log entr%s (%s). Their restore copies were removed; the daily log files were kept.',
                    $count,
                    $count === 1 ? 'y' : 'ies',
                    $all ? 'clear all' : 'selected entries'
                ),
                'reason' => $validated['reason'] ?? null,
                'related' => ['deleted_entry_ids' => array_slice($deletedIds, 0, 1000), 'deleted_count' => $count],
                'actor' => $request->user(),
            ], $request);

            return $count;
        });

        foreach ($restoreDirs as $directory) {
            try {
                File::deleteDirectory($directory);
            } catch (\Throwable $e) {
                report($e);
            }
        }

        return response()->json([
            'message' => sprintf('Deleted %d activity log entr%s.', $count, $count === 1 ? 'y' : 'ies'),
            'deleted' => $count,
        ]);
    }

    /** @return array<int, array{id: int, actor_name: ?string, occurred_at: mixed, reason: ?string}> delete entry id => its restore entry */
    private function restoreEntriesFor(array $ids): array
    {
        if ($ids === []) {
            return [];
        }

        return ActivityLog::query()
            ->whereIn('restores_log_id', $ids)
            ->get(['id', 'restores_log_id', 'actor_name', 'occurred_at', 'reason'])
            ->mapWithKeys(fn (ActivityLog $row) => [(int) $row->restores_log_id => [
                'id' => (int) $row->id,
                'actor_name' => $row->actor_name,
                'occurred_at' => $row->occurred_at,
                'reason' => $row->reason,
            ]])
            ->all();
    }

    private function denyUnlessSuperAdmin(Request $request): ?JsonResponse
    {
        $user = $request->user();
        if ($user instanceof User && $user->isSuperAdmin()) {
            return null;
        }

        return response()->json(['message' => 'Only Super Admin can view the activity log.'], 403);
    }
}
