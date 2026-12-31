<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\Reminders\ArrearsReminderService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use RuntimeException;

/**
 * Company settings → Arrears reminders (admins only, checked on every request).
 *
 * GET  arrears-reminders/settings   settings + what is ready (SMS gateway, letter templates)
 * POST arrears-reminders/settings   save settings
 * GET  arrears-reminders            preview: active loans in arrears that meet the minimums
 * POST arrears-reminders/sms        send SMS to the picked loans
 * POST arrears-reminders/letters    one PDF with a letter per picked loan
 *
 * Nothing here changes a loan.
 */
class ArrearsReminderController extends Controller
{
    public function __construct(private readonly ArrearsReminderService $reminders)
    {
    }

    public function settings(Request $request): JsonResponse
    {
        if ($denied = $this->denyUnlessAdmin($request)) {
            return $denied;
        }

        return response()->json([
            'settings' => $this->reminders->settings(),
            'default_sms_template' => ArrearsReminderService::DEFAULT_SMS_TEMPLATE,
            'placeholders' => ArrearsReminderService::SMS_PLACEHOLDERS,
            'status' => $this->reminders->status($this->branchId($request)),
        ]);
    }

    public function saveSettings(Request $request): JsonResponse
    {
        if ($denied = $this->denyUnlessAdmin($request)) {
            return $denied;
        }

        $validated = $request->validate([
            'min_installments_late' => ['required', 'numeric', 'min:0', 'max:1000'],
            'min_arrears_amount' => ['required', 'numeric', 'min:0', 'max:100000000'],
            'resend_after_days' => ['required', 'integer', 'min:0', 'max:365'],
            'pay_within_days' => ['required', 'integer', 'min:0', 'max:365'],
            'sms_template' => ['nullable', 'string', 'max:640'],
        ]);

        return response()->json(['settings' => $this->reminders->saveSettings($validated), 'message' => 'Reminder settings saved.']);
    }

    public function index(Request $request): JsonResponse
    {
        if ($denied = $this->denyUnlessAdmin($request)) {
            return $denied;
        }

        $validated = $request->validate([
            'module' => ['required', 'in:' . implode(',', ArrearsReminderService::MODULES)],
            'min_installments_late' => ['nullable', 'numeric', 'min:0', 'max:1000'],
            'min_arrears_amount' => ['nullable', 'numeric', 'min:0'],
            'search' => ['nullable', 'string', 'max:100'],
        ]);

        $result = $this->reminders->candidates($validated['module'], $this->branchId($request), $validated);
        $template = $this->reminders->settings()['sms_template'];
        $payWithin = $this->reminders->settings()['pay_within_days'];
        $result['rows'] = array_map(fn (array $row): array => $row + ['sms_text' => $this->reminders->smsText($template, $row, $payWithin)], $result['rows']);

        return response()->json($result);
    }

    public function sendSms(Request $request): JsonResponse
    {
        if ($denied = $this->denyUnlessAdmin($request)) {
            return $denied;
        }

        $validated = $request->validate([
            'module' => ['required', 'in:' . implode(',', ArrearsReminderService::MODULES)],
            'ids' => ['required', 'array', 'min:1', 'max:' . ArrearsReminderService::MAX_SMS_PER_REQUEST],
            'ids.*' => ['integer', 'min:1'],
            'min_installments_late' => ['required', 'numeric', 'min:0', 'max:1000'],
            'min_arrears_amount' => ['required', 'numeric', 'min:0'],
        ]);

        // One send at a time per module, so a double click cannot send twice.
        $lock = Cache::lock('arrears-reminder-sms-' . $validated['module'], 600);
        if (!$lock->get()) {
            return response()->json(['message' => 'Reminder SMS are being sent already. Wait until it finishes.'], 409);
        }

        try {
            @set_time_limit(600);
            $result = $this->reminders->sendSms(
                $validated['module'],
                array_map('intval', $validated['ids']),
                $this->branchId($request),
                $request->user()?->id,
                (float) $validated['min_installments_late'],
                (float) $validated['min_arrears_amount']
            );
        } catch (RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        } finally {
            $lock->release();
        }

        return response()->json($result);
    }

    public function printLetters(Request $request)
    {
        if ($denied = $this->denyUnlessAdmin($request)) {
            return $denied;
        }

        $validated = $request->validate([
            'module' => ['required', 'in:' . implode(',', ArrearsReminderService::MODULES)],
            'kind' => ['required', 'in:reminder,final'],
            'ids' => ['required', 'array', 'min:1', 'max:' . ArrearsReminderService::MAX_LETTERS_PER_PRINT],
            'ids.*' => ['integer', 'min:1'],
        ]);

        try {
            @set_time_limit(300);
            $letters = $this->reminders->printLetters(
                $validated['module'],
                $validated['kind'],
                array_map('intval', $validated['ids']),
                $this->branchId($request),
                $request->user()?->id
            );
        } catch (RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }

        return response()->download($letters['path'], $letters['name'], [
            'Content-Type' => 'application/pdf',
            'X-Letters-Count' => (string) $letters['count'],
            'X-Letters-Filled' => (string) $letters['filled'],
            'Access-Control-Expose-Headers' => 'Content-Disposition, X-Letters-Count, X-Letters-Filled',
        ])->deleteFileAfterSend(true);
    }

    /** null = all branches. */
    private function branchId(Request $request): ?int
    {
        $branch = (int) $request->input('branch_id', 0);

        return $branch > 0 ? $branch : null;
    }

    private function denyUnlessAdmin(Request $request): ?JsonResponse
    {
        $user = $request->user();
        if ($user instanceof User && ($user->isSuperAdmin() || $user->isSystemAdmin())) {
            return null;
        }

        return response()->json(['message' => 'Only an admin can send arrears reminders.'], 403);
    }
}
