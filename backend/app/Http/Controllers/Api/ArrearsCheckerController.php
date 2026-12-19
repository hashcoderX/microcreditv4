<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\Arrears\ArrearsChecker;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;

/**
 * Company settings > Arrears checker. Super Admin only (checked on every request).
 * GET  arrears-checker          preview: loans whose stored arrears differ from the schedule + payments
 * POST arrears-checker/recover  fix the loans the Super Admin picked (backup + activity log)
 */
class ArrearsCheckerController extends Controller
{
    public function __construct(private readonly ArrearsChecker $checker)
    {
    }

    public function index(Request $request): JsonResponse
    {
        if ($denied = $this->denyUnlessSuperAdmin($request)) {
            return $denied;
        }

        $validated = $request->validate([
            'module' => ['required', 'in:' . implode(',', ArrearsChecker::MODULES)],
            'show_all' => ['nullable', 'boolean'],
        ]);

        return response()->json([
            'data' => $this->checker->check($validated['module'], null, [], !($validated['show_all'] ?? false)),
        ]);
    }

    public function recover(Request $request): JsonResponse
    {
        if ($denied = $this->denyUnlessSuperAdmin($request)) {
            return $denied;
        }

        $validated = $request->validate([
            'module' => ['required', 'in:' . implode(',', ArrearsChecker::MODULES)],
            'as_of' => ['required', 'date_format:Y-m-d'],
            'reason' => ['required', 'string', 'min:5', 'max:500'],
            'items' => ['required', 'array', 'min:1', 'max:500'],
            'items.*.id' => ['required', 'integer', 'min:1'],
            'items.*.stored' => ['required', 'numeric'],
        ]);

        // The preview must be from today: a fix uses today's schedule, not the date of an old preview.
        $today = ArrearsChecker::businessToday();
        if ($validated['as_of'] !== $today->toDateString()) {
            return response()->json(['message' => 'The preview is from ' . $validated['as_of'] . '. Check again before fixing.'], 422);
        }

        // One fix at a time, so two clicks cannot change the same loans together.
        $lock = Cache::lock('arrears-checker-recover', 120);
        if (!$lock->get()) {
            return response()->json(['message' => 'Another arrears fix is running. Try again in a minute.'], 409);
        }

        try {
            $result = $this->checker->recover(
                $validated['module'],
                array_map(static fn (array $item): array => ['id' => (int) $item['id'], 'stored' => (float) $item['stored']], $validated['items']),
                $today,
                $validated['reason']
            );
        } finally {
            $lock->release();
        }

        return response()->json(['data' => $result]);
    }

    private function denyUnlessSuperAdmin(Request $request): ?JsonResponse
    {
        $user = $request->user();
        if ($user instanceof User && $user->isSuperAdmin()) {
            return null;
        }

        return response()->json(['message' => 'Only Super Admin can use the arrears checker.'], 403);
    }
}
