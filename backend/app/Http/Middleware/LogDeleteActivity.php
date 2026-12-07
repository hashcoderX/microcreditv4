<?php

namespace App\Http\Middleware;

use App\Services\ActivityLog\ActivityLogger;
use App\Services\ActivityLog\DeleteActivityMap;
use App\Services\ActivityLog\RestoreSnapshot;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

/**
 * Records every delete in the activity log (user, date and time, description, reason)
 * and keeps a copy so a Super Admin can restore it.
 *
 * 1. Before the controller runs: read the record that is about to be deleted, plus every
 *    linked row and file the delete will remove (RestoreSnapshot).
 * 2. After the controller: if the delete succeeded (2xx), save the log entry and the copy.
 *    If it failed, throw the copy away.
 *
 * Which routes are logged and how they are described / restored: DeleteActivityMap.
 * Errors here are only written to the Laravel log – they never block the delete.
 */
class LogDeleteActivity
{
    public function handle(Request $request, Closure $next): Response
    {
        $definition = null;
        $captured = null;
        $snapshot = null;
        $uuid = (string) Str::uuid();

        try {
            $definition = DeleteActivityMap::forRequest($request);
            if ($definition !== null) {
                $captured = DeleteActivityMap::capture($request, $definition);
                $snapshot = DeleteActivityMap::captureRestore($request, $definition, $uuid);
            }
        } catch (Throwable $e) {
            Log::error('Activity log: could not read record before delete', ['error' => $e->getMessage(), 'uri' => $request->path()]);
        }

        $response = $next($request);

        if ($definition === null) {
            return $response;
        }

        $status = $response->getStatusCode();
        if ($status < 200 || $status >= 300) {
            $snapshot?->discard();

            return $response;
        }

        try {
            $captured ??= [
                'description' => 'Deleted ' . ($definition['noun'] ?? 'record') . ' (' . $request->method() . ' ' . $request->path() . ').',
            ];

            $restore = ['restorable' => false, 'restore_note' => 'No copy was saved before the delete.', 'restore_path' => null];
            if ($snapshot !== null) {
                try {
                    $snapshot->finalize();
                } catch (Throwable $e) {
                    $snapshot->markNotRestorable('Could not check the record after the delete.');
                    report($e);
                }

                if ($snapshot->notRestorable === null) {
                    $restore = [
                        'restorable' => true,
                        'restore_note' => null,
                        'restore_path' => $snapshot->save($definition['key']),
                    ];
                } else {
                    $restore['restore_note'] = $snapshot->notRestorable;
                    $snapshot->discard();
                }
            }

            ActivityLogger::record(array_merge($captured, $restore, [
                'uuid' => $uuid,
                'module' => $definition['module'],
                'action' => $definition['action'],
                'category' => $definition['category'] ?? 'delete',
                'severity' => $definition['severity'] ?? 'normal',
                'reason' => DeleteActivityMap::reason($request),
                'status_code' => $status,
                'request_id' => $uuid,
            ]), $request);
        } catch (Throwable $e) {
            Log::error('Activity log: could not save entry', ['error' => $e->getMessage(), 'uri' => $request->path()]);
        }

        return $response;
    }
}
