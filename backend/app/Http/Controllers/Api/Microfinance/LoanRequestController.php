<?php

namespace App\Http\Controllers\Api\Microfinance;

use Barryvdh\DomPDF\Facade\Pdf;
use App\Http\Controllers\Controller;
use App\Models\Company;
use App\Models\CompanyAccount;
use App\Models\CompanyDocumentTemplate;
use App\Models\Customer;
use App\Models\Employee;
use App\Models\EmployeeWallet;
use App\Models\MicrofinanceCenter;
use App\Models\MicrofinanceGroup;
use App\Models\MicrofinanceLoanGuarantor;
use App\Models\MicrofinanceActionCenterStepRole;
use App\Models\MicrofinanceLoanProduct;
use App\Models\MicrofinanceLoanRequest;
use App\Models\LoanPenaltyRule;
use App\Models\MicrofinanceRoute;
use App\Models\Role;
use App\Models\SavingsAccount;
use App\Models\User;
use App\Models\UserNotification;
use App\Services\System\NightJobSettings;
use App\Services\Microfinance\LoanScheduleCalendar;
use App\Services\Microfinance\PenaltyRuleResolver;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

class LoanRequestController extends Controller
{
    private const DEFAULT_LOAN_REQUEST_MIN_PROFILE_COMPLETION = 30;
    private const LOAN_REQUEST_MIN_DOCUMENT_COMPLETION = 0;
    private const WORKFLOW_FINAL_STEP = 14;
    private const INDEX_CACHE_TTL_SECONDS = 20;

    /**
     * @return array<int, string>
     */
    private function supportedPenaltySchemeTypes(): array
    {
        return ['fixed_daily', 'daily_percentage', 'fixed_weekly', 'weekly_percentage', 'one_time', 'monthly_percentage'];
    }

    private function penaltySchemeLabel(string $type): string
    {
        return match ($type) {
            'fixed_daily' => 'Fixed Daily Penalty',
            'daily_percentage' => 'Daily Percentage',
            'fixed_weekly' => 'Fixed Weekly Penalty',
            'weekly_percentage' => 'Weekly Percentage',
            'one_time' => 'One-time Penalty',
            'monthly_percentage' => 'Monthly Percentage Penalty',
            default => 'Penalty Scheme',
        };
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    private function defaultPenaltySchemeOptions(): array
    {
        return collect($this->supportedPenaltySchemeTypes())
            ->map(fn (string $type) => [
                'value' => $type,
                'label' => $this->penaltySchemeLabel($type),
                'value_mode' => null,
                'amount_or_rate' => null,
            ])
            ->values()
            ->all();
    }

    /**
     * @return array{scheme:string,value_mode:string,amount_or_rate:float,penalty_base:string}|null
     */
    private function resolveActiveMicrofinancePenaltyRule(?string $scheme): ?array
    {
        // Same lookup as the loan list and saving a payment. A missing or switched-off rule uses the
        // microfinance rule from Penalty settings; null only when no active microfinance rule exists.
        $rule = (new PenaltyRuleResolver())->resolve($scheme);
        if ($rule['source'] === 'none') {
            return null;
        }

        return [
            'scheme' => $rule['scheme'],
            'value_mode' => $rule['value_mode'],
            'amount_or_rate' => $rule['amount_or_rate'],
            'penalty_base' => $rule['penalty_base'],
        ];
    }

    private function resolveTermMonths(int $termsCount, string $refundOption, int $assumedMonthDays): float
    {
        $terms = max($termsCount, 0);
        if ($terms <= 0) {
            return 0.0;
        }

        $safeMonthDays = max($assumedMonthDays, 1);
        $unitDays = match (strtolower(trim($refundOption))) {
            'day' => 1.0,
            'week' => $safeMonthDays / 4,
            default => (float) $safeMonthDays,
        };

        return ($terms * $unitDays) / $safeMonthDays;
    }

    private function validatePenaltySchemeSelection(?string $scheme): ?string
    {
        $rawScheme = trim((string) $scheme);
        if ($rawScheme === '') {
            return null;
        }

        if (preg_match('/^rule_(\d+)$/i', $rawScheme, $matches) === 1) {
            $ruleId = (int) ($matches[1] ?? 0);
            if ($ruleId <= 0) {
                return 'Selected penalty scheme is invalid.';
            }

            $exists = LoanPenaltyRule::query()
                ->where('id', $ruleId)
                ->where('applicable_for', 'microfinance')
                ->where('is_active', true)
                ->exists();

            if (!$exists) {
                return 'Selected penalty scheme is not active for microfinance.';
            }

            return null;
        }

        $normalizedScheme = strtolower($rawScheme);
        if (!in_array($normalizedScheme, $this->supportedPenaltySchemeTypes(), true)) {
            return 'Selected penalty scheme is invalid.';
        }

        return null;
    }

    private function resolveDocumentChargesAmount(
        float $loanAmount,
        int $termsCount,
        string $refundOption,
        int $assumedMonthDays,
        mixed $providedDocumentCharges,
        ?MicrofinanceLoanProduct $loanProduct
    ): float {
        $fallback = max((float) ($providedDocumentCharges ?? 0), 0);
        if (!$loanProduct || $loanAmount <= 0) {
            return round($fallback, 2);
        }

        $basePct = (float) ($loanProduct->document_charge_percentage ?? 0);
        $extraPctPerMonth = (float) ($loanProduct->additional_document_charge_per_extra_month_percentage ?? 0);
        $baseMonths = max((int) ($loanProduct->base_document_charge_allowed_months ?? 1), 0);

        $termMonths = $this->resolveTermMonths($termsCount, $refundOption, $assumedMonthDays);
        $extraMonths = max($termMonths - $baseMonths, 0);
        $effectivePct = $basePct + ($extraMonths * max($extraPctPerMonth, 0));

        return round(max(($loanAmount * $effectivePct) / 100, 0), 2);
    }

    private function resolveExtraDocumentChargesAmount(
        float $loanAmount,
        int $termsCount,
        string $refundOption,
        int $assumedMonthDays,
        mixed $providedExtraDocumentCharges,
        ?MicrofinanceLoanProduct $loanProduct
    ): float {
        $fallback = max((float) ($providedExtraDocumentCharges ?? 0), 0);
        if (!$loanProduct || $loanAmount <= 0) {
            return round($fallback, 2);
        }

        $extraPctPerMonth = (float) ($loanProduct->additional_document_charge_per_extra_month_percentage ?? 0);
        $baseMonths = max((int) ($loanProduct->base_document_charge_allowed_months ?? 1), 0);
        $termMonths = $this->resolveTermMonths($termsCount, $refundOption, $assumedMonthDays);
        $extraMonths = max($termMonths - $baseMonths, 0);

        return round(max(($loanAmount * $extraMonths * max($extraPctPerMonth, 0)) / 100, 0), 2);
    }

    private function getLoanRequestMinProfileCompletionPercent(): int
    {
        if (!Schema::hasTable('system_settings')) {
            return self::DEFAULT_LOAN_REQUEST_MIN_PROFILE_COMPLETION;
        }

        $value = DB::table('system_settings')
            ->where('key', 'customer_profile_min_completion_percent')
            ->value('value');

        $normalized = (int) ($value ?? self::DEFAULT_LOAN_REQUEST_MIN_PROFILE_COMPLETION);
        if ($normalized < 0) {
            return 0;
        }

        if ($normalized > 100) {
            return 100;
        }

        return $normalized;
    }

    /**
     * @var array<int, string>
     */
    private const WORKFLOW_STEP_TITLES = [
        1 => 'CRO Check Pending',
        2 => 'Pending Call Confirmation',
        3 => 'BM approval',
        4 => 'Head Office Approval',
        5 => 'Cash Allocation',
        6 => 'Cash Request',
        7 => 'Cash Withdrawal',
        8 => 'Second Call Confirmation',
        9 => 'Loan Signature Check',
        10 => 'Document failing',
        11 => 'Insurance Request',
        12 => 'Branch Insurance Request',
        13 => 'Head Office Insurance Request',
        14 => 'Grant',
    ];

    private function normalizeWorkflowStep(int $step): int
    {
        if ($step < 1) {
            return 1;
        }

        if ($step > self::WORKFLOW_FINAL_STEP) {
            return self::WORKFLOW_FINAL_STEP;
        }

        return $step;
    }

    private function resolveWorkflowStep(MicrofinanceLoanRequest $loanRequest): int
    {
        return $this->normalizeWorkflowStep((int) ($loanRequest->workflow_step ?? 1));
    }

    private function workflowStepTitle(int $step): string
    {
        $normalized = $this->normalizeWorkflowStep($step);
        return self::WORKFLOW_STEP_TITLES[$normalized] ?? 'Workflow Step';
    }

    private function normalizeEvaluationNumber(mixed $value): ?float
    {
        if ($value === null) {
            return null;
        }

        if (is_string($value)) {
            $value = trim($value);
            if ($value === '') {
                return null;
            }
        }

        if (!is_numeric($value)) {
            return null;
        }

        $numeric = (float) $value;
        if (!is_finite($numeric) || $numeric < 0) {
            return null;
        }

        return round($numeric, 2);
    }

    /**
     * @param mixed $payload
     */
    private function sanitizeEvaluationPayload(mixed $payload): ?array
    {
        if (!is_array($payload)) {
            return null;
        }

        $sanitized = $payload;

        $numericKeys = [
            'other_loans_monthly_installment',
            'leasing_monthly_installment',
            'family_income_without_business',
            'family_income_item_1',
            'family_income_item_2',
            'family_income_item_3',
            'family_wage_earner_1_salary',
            'family_wage_earner_2_salary',
            'family_wage_earner_3_salary',
            'family_rent_out_house',
            'family_rent_out_vehicle',
            'family_interest_commission',
            'family_other_income',
            'family_monthly_expenses',
            'family_monthly_income',
            'family_wage_contribution',
            'business_1_unit_selling_price',
            'business_1_units',
            'business_1_income',
            'business_2_unit_selling_price',
            'business_2_units',
            'business_2_income',
            'total_family_expenses_a',
            'total_income_family_b',
            'total_loans_and_leasing_c',
            'loan_payments_and_family_expenses_d',
            'remaining_cash_with_family_e',
            'average_cash_per_week',
            'business_monthly_expenses',
            'business_monthly_income',
        ];

        foreach ($numericKeys as $key) {
            if (array_key_exists($key, $sanitized)) {
                $sanitized[$key] = $this->normalizeEvaluationNumber($sanitized[$key]);
            }
        }

        foreach (['family_expense_breakdown', 'business_expense_breakdown'] as $breakdownKey) {
            $rawBreakdown = $sanitized[$breakdownKey] ?? null;
            if (!is_array($rawBreakdown)) {
                continue;
            }

            foreach ($rawBreakdown as $itemKey => $itemValue) {
                $rawBreakdown[$itemKey] = $this->normalizeEvaluationNumber($itemValue);
            }

            $sanitized[$breakdownKey] = $rawBreakdown;
        }

        return $sanitized;
    }

    /**
     * Refundable/installment are derived values: recompute them on the server from the
     * loan terms instead of trusting the submitted figures.
     *
     * Interest calculation scheme, first one found:
     *  1. the loan product's scheme
     *  2. the scheme sent with the request (loans issued without a product)
     *  3. the scheme saved on the loan ($savedScheme, when editing)
     * Only old loans with no product and no saved scheme keep the submitted values.
     * The scheme used is written back to $validated['interest_calculation_scheme'].
     */
    private function enforceServerRepaymentAmounts(array &$validated, ?MicrofinanceLoanProduct $loanProduct, ?string $savedScheme = null): void
    {
        $allowedSchemes = ['day', 'week', 'month', 'year'];
        $scheme = strtolower(trim((string) ($loanProduct?->interest_calculation_scheme ?? '')));
        if ($loanProduct && !in_array($scheme, $allowedSchemes, true)) {
            $scheme = 'month';
        }
        if ($scheme === '') {
            $scheme = strtolower(trim((string) ($validated['interest_calculation_scheme'] ?? '')));
        }
        if ($scheme === '') {
            $scheme = strtolower(trim((string) ($savedScheme ?? '')));
        }
        if (!in_array($scheme, $allowedSchemes, true)) {
            // Old loan without product and without a saved scheme: keep the submitted values.
            unset($validated['interest_calculation_scheme']);
            return;
        }
        $validated['interest_calculation_scheme'] = $scheme;

        $amount = max((float) ($validated['loan_amount'] ?? 0), 0);
        $terms = max((int) ($validated['terms_count'] ?? 0), 0);
        if ($amount <= 0 || $terms <= 0) {
            return;
        }

        $monthDays = max((int) ($validated['assumed_month_days'] ?? ($loanProduct?->assumed_month_days ?? 30)), 1);
        $unitDays = static fn (string $unit): float => match (strtolower(trim($unit))) {
            'day' => 1.0,
            'week' => $monthDays / 4,
            'year' => $monthDays * 12.0,
            default => (float) $monthDays,
        };

        $schemeDays = $unitDays($scheme);
        $ratePerInstallment = $schemeDays > 0
            ? (max((float) ($validated['interest_rate'] ?? 0), 0) / 100) * ($unitDays((string) ($validated['refund_option'] ?? 'month')) / $schemeDays)
            : 0.0;

        if (strtolower((string) ($validated['interest_type'] ?? 'flat')) === 'reducing') {
            if ($ratePerInstallment > 0) {
                $factor = (1 + $ratePerInstallment) ** $terms;
                $installment = ($amount * $ratePerInstallment * $factor) / ($factor - 1);
            } else {
                $installment = $amount / $terms;
            }
            $refundable = $installment * $terms;
        } else {
            $refundable = $amount + ($amount * $ratePerInstallment * $terms);
            $installment = $refundable / $terms;
        }

        $validated['refundable_amount'] = round($refundable, 2);
        $validated['installment_amount'] = round($installment, 2);
    }

    private function nextLoanCodeForPrefix(string $codePrefix, ?int $ignoreLoanId = null): string
    {
        $like = $codePrefix . '-L%';
        $pattern = '/^' . preg_quote($codePrefix, '/') . '-L(\d+)$/';

        $codes = MicrofinanceLoanRequest::query()
            ->when($ignoreLoanId, fn ($q) => $q->where('id', '!=', $ignoreLoanId))
            ->where(function ($q) use ($like) {
                $q->where('loan_code', 'like', $like)->orWhere('reference_no', 'like', $like);
            })
            ->get(['loan_code', 'reference_no']);

        $max = 0;
        foreach ($codes as $row) {
            foreach ([$row->loan_code, $row->reference_no] as $code) {
                if (preg_match($pattern, strtoupper(trim((string) $code)), $m) === 1) {
                    $max = max($max, (int) $m[1]);
                }
            }
        }

        return sprintf('%s-L%04d', $codePrefix, $max + 1);
    }

    /**
     * Assign a loan code at approval time, guaranteeing no other loan already uses it.
     */
    private function assignUniqueLoanCode(MicrofinanceLoanRequest $loanRequest): void
    {
        $candidate = strtoupper(trim($this->resolveLoanReference($loanRequest)));

        $taken = MicrofinanceLoanRequest::query()
            ->where('id', '!=', (int) $loanRequest->id)
            ->where('loan_code', $candidate)
            ->exists();

        if ($taken && preg_match('/^(.*)-L\d+$/', $candidate, $m) === 1) {
            $candidate = $this->nextLoanCodeForPrefix($m[1], (int) $loanRequest->id);
            $loanRequest->reference_no = $candidate;
        } elseif ($taken) {
            $candidate = 'MF-' . (int) $loanRequest->id;
        }

        $loanRequest->loan_code = $candidate;
    }

    private function resolveLoanReference(MicrofinanceLoanRequest $loanRequest): string
    {
        $loanCode = trim((string) ($loanRequest->loan_code ?? ''));
        if ($loanCode !== '') {
            return $loanCode;
        }

        $referenceNo = trim((string) ($loanRequest->reference_no ?? ''));
        if ($referenceNo !== '') {
            return $referenceNo;
        }

        return 'MF-' . (int) $loanRequest->id;
    }

    private function resolveCanonicalCustomerNo(Customer $customer): string
    {
        $account = SavingsAccount::query()
            ->where('customer_id', (int) $customer->id)
            ->where('account_type', 'investment')
            ->orderByRaw("CASE WHEN status = 'active' THEN 0 ELSE 1 END")
            ->orderBy('id')
            ->first();

        $accountNo = trim((string) ($account->account_number ?? ''));
        if ($accountNo !== '') {
            return $accountNo;
        }

        return strtoupper(trim((string) ($customer->customer_code ?? '')));
    }

    private function findCustomerByIdentifier(string $identifier): ?Customer
    {
        $normalized = strtoupper(trim($identifier));
        if ($normalized === '') {
            return null;
        }

        $byCode = Customer::query()
            ->whereRaw('UPPER(customer_code) = ?', [$normalized])
            ->first();
        if ($byCode) {
            return $byCode;
        }

        $account = SavingsAccount::query()
            ->with('customer')
            ->where('account_type', 'investment')
            ->whereRaw('UPPER(account_number) = ?', [$normalized])
            ->first();
        if ($account?->customer) {
            return $account->customer;
        }

        return null;
    }

    private function applyLoanRequestCustomerProfilePayload(Customer $customer, array $profilePayload): Customer
    {
        $additionalDetailsIncoming = is_array($profilePayload['additional_details'] ?? null)
            ? $profilePayload['additional_details']
            : [];
        $onboardingPayloadIncoming = is_array($profilePayload['onboarding_payload'] ?? null)
            ? $profilePayload['onboarding_payload']
            : [];

        $existingAdditionalDetails = is_array($customer->additional_details)
            ? $customer->additional_details
            : [];
        $existingOnboardingPayload = is_array($customer->onboarding_payload)
            ? $customer->onboarding_payload
            : [];

        $mergedAdditionalDetails = array_replace_recursive($existingAdditionalDetails, $additionalDetailsIncoming);
        $mergedOnboardingPayload = array_replace_recursive($existingOnboardingPayload, $onboardingPayloadIncoming);

        $customer->additional_details = $mergedAdditionalDetails;
        $customer->onboarding_payload = $mergedOnboardingPayload;

        if (array_key_exists('existing_loans', $profilePayload)) {
            $customer->existing_loans = (bool) $profilePayload['existing_loans'];
        }
        if (array_key_exists('monthly_loan_obligations', $profilePayload)) {
            $customer->monthly_loan_obligations = $profilePayload['monthly_loan_obligations'] === null
                ? null
                : (float) $profilePayload['monthly_loan_obligations'];
        }
        if (array_key_exists('credit_score', $profilePayload)) {
            $customer->credit_score = $profilePayload['credit_score'] === null
                ? null
                : (int) $profilePayload['credit_score'];
        }

        $customer->save();

        return $customer->fresh();
    }

    /**
     * @return array<int>
     */
    private function approvalNotificationRecipientIds(?int $branchId, ?int $actorUserId = null): array
    {
        $usersQuery = User::query()
            ->with(['designation:id,name', 'roles:id,name']);

        if (($actorUserId ?? 0) > 0) {
            $usersQuery->where('id', '!=', (int) $actorUserId);
        }

        $users = $usersQuery->get();

        $recipientIds = [];

        foreach ($users as $user) {
            if (!$this->hasLoanApprovalAccess($user)) {
                continue;
            }

            $isSystemAdmin = method_exists($user, 'isSystemAdmin') && $user->isSystemAdmin();
            if (!$isSystemAdmin && $branchId !== null && (int) ($user->branch_id ?? 0) !== (int) $branchId) {
                continue;
            }

            $recipientIds[] = (int) $user->id;
        }

        return array_values(array_unique($recipientIds));
    }

    /**
     * @return array<int>
     */
    private function workflowNotificationRecipientIds(MicrofinanceLoanRequest $loanRequest, int $actorUserId = 0): array
    {
        $recipientIds = [];

        $assignedApproverEmployeeId = (int) ($loanRequest->approval_employee_id ?? 0);
        if ($assignedApproverEmployeeId > 0) {
            $assignedApprover = Employee::query()
                ->with(['user:id,employee_id'])
                ->find($assignedApproverEmployeeId);

            $assignedApproverUserId = (int) ($assignedApprover?->user?->id ?? 0);
            if ($assignedApproverUserId > 0) {
                $recipientIds[] = $assignedApproverUserId;
            }
        }

        $createdByUserId = (int) ($loanRequest->created_by ?? 0);
        if ($createdByUserId > 0) {
            $recipientIds[] = $createdByUserId;
        }

        if ($actorUserId > 0) {
            $recipientIds[] = $actorUserId;
        }

        return array_values(array_unique(array_filter($recipientIds, fn ($id) => (int) $id > 0)));
    }

    private function notifyWorkflowStepTransition(
        MicrofinanceLoanRequest $loanRequest,
        int $fromStep,
        int $toStep,
        ?User $actor = null
    ): void {
        $actorUserId = (int) ($actor?->id ?? 0);
        $recipientIds = $this->workflowNotificationRecipientIds($loanRequest, $actorUserId);
        if (empty($recipientIds)) {
            return;
        }

        $fromStep = $this->normalizeWorkflowStep($fromStep);
        $toStep = $this->normalizeWorkflowStep($toStep);
        $fromType = 'step_' . $fromStep;
        $toType = 'step_' . $toStep;
        $toTitle = $this->workflowStepTitle($toStep);

        $customerName = trim((string) ($loanRequest->customer_name ?? 'Customer'));
        $reference = $this->resolveLoanReference($loanRequest);
        $actorName = trim((string) ($actor?->name ?? 'Workflow reviewer'));

        UserNotification::query()
            ->whereIn('user_id', $recipientIds)
            ->where('is_read', false)
            ->where('type', $fromType)
            ->where('meta->loan_request_id', (int) $loanRequest->id)
            ->update([
                'is_read' => true,
                'read_at' => now(),
            ]);

        foreach ($recipientIds as $recipientId) {
            UserNotification::query()->create([
                'user_id' => $recipientId,
                'title' => 'Loan Workflow Updated',
                'message' => sprintf('%s moved %s (%s) to Step %d: %s.', $actorName, $customerName, $reference, $toStep, $toTitle),
                'type' => $toType,
                'is_read' => false,
                'is_important' => true,
                'action_url' => '/dashboard/microfinance/loans/approvals',
                'meta' => [
                    'loan_request_id' => (int) $loanRequest->id,
                    'loan_code' => $reference,
                    'reference_no' => (string) ($loanRequest->reference_no ?? ''),
                    'customer_no' => (string) ($loanRequest->customer_no ?? ''),
                    'from_step' => $fromStep,
                    'to_step' => $toStep,
                    'workflow_step' => $toStep,
                    'workflow_step_title' => $toTitle,
                ],
            ]);
        }
    }

    private function notifyLoanRequestCreated(MicrofinanceLoanRequest $loanRequest, Request $request): void
    {
        $actorUserId = (int) ($request->user()?->id ?? 0);
        $branchId = (int) ($loanRequest->branch_id ?? 0);

        $recipientIds = [];

        $assignedApproverEmployeeId = (int) ($loanRequest->approval_employee_id ?? 0);
        if ($assignedApproverEmployeeId > 0) {
            $assignedApprover = Employee::query()
                ->with(['user:id,employee_id'])
                ->find($assignedApproverEmployeeId);

            $assignedApproverUserId = (int) ($assignedApprover?->user?->id ?? 0);
            if ($assignedApproverUserId > 0 && $assignedApproverUserId !== $actorUserId) {
                $recipientIds[] = $assignedApproverUserId;
            }
        }

        $createdByUserId = (int) ($loanRequest->created_by ?? 0);
        if ($createdByUserId > 0) {
            $recipientIds[] = $createdByUserId;
        }

        // Also notify branch up-level approval users (Credit Officer / approvers) for Step 1 visibility.
        $branchApproverUsers = User::query()
            ->with(['designation:id,name', 'roles:id,name'])
            ->where(function ($query) use ($branchId) {
                if ($branchId > 0) {
                    $query->where('branch_id', $branchId)
                        ->orWhereNull('branch_id');
                }
            })
            ->get(['id', 'branch_id', 'designation_id']);

        foreach ($branchApproverUsers as $candidateUser) {
            $candidateId = (int) ($candidateUser->id ?? 0);
            if ($candidateId <= 0 || $candidateId === $actorUserId) {
                continue;
            }

            if (!$this->hasLoanApprovalAccess($candidateUser)) {
                continue;
            }

            $recipientIds[] = $candidateId;
        }

        $recipientIds = array_values(array_unique(array_filter($recipientIds, fn ($id) => (int) $id > 0)));

        if (empty($recipientIds)) {
            return;
        }

        $customerName = trim((string) ($loanRequest->customer_name ?? 'Customer'));
        $reference = $this->resolveLoanReference($loanRequest);
        $requestedAmount = number_format((float) ($loanRequest->loan_amount ?? 0), 2, '.', ',');

        foreach ($recipientIds as $recipientId) {
            UserNotification::query()->create([
                'user_id' => $recipientId,
                'title' => 'New Microfinance Loan Request',
                'message' => sprintf('%s submitted %s for %s LKR. Review approval queue.', $customerName, $reference, $requestedAmount),
                'type' => 'microfinance_loan_request',
                'is_read' => false,
                'is_important' => true,
                'action_url' => '/dashboard/microfinance/loans/approvals',
                'meta' => [
                    'loan_request_id' => (int) $loanRequest->id,
                    'loan_code' => $reference,
                    'reference_no' => (string) ($loanRequest->reference_no ?? ''),
                    'customer_no' => (string) ($loanRequest->customer_no ?? ''),
                    'status' => (string) ($loanRequest->status ?? 'requested'),
                ],
            ]);

            UserNotification::query()->create([
                'user_id' => $recipientId,
                'title' => 'Loan Workflow Started',
                'message' => sprintf('%s is now in Step 1: %s.', $reference, $this->workflowStepTitle(1)),
                'type' => 'step_1',
                'is_read' => false,
                'is_important' => true,
                'action_url' => '/dashboard/microfinance/loans/approvals',
                'meta' => [
                    'loan_request_id' => (int) $loanRequest->id,
                    'loan_code' => $reference,
                    'reference_no' => (string) ($loanRequest->reference_no ?? ''),
                    'customer_no' => (string) ($loanRequest->customer_no ?? ''),
                    'workflow_step' => 1,
                    'workflow_step_title' => $this->workflowStepTitle(1),
                    'status' => (string) ($loanRequest->status ?? 'requested'),
                ],
            ]);
        }
    }

    private function buildBaseWalletNo(int $employeeId): string
    {
        return 'EW' . str_pad((string) $employeeId, 6, '0', STR_PAD_LEFT);
    }

    private function generateUniqueWalletNo(int $employeeId): string
    {
        $baseWalletNo = $this->buildBaseWalletNo($employeeId);
        $walletNo = $baseWalletNo;
        $suffix = 1;

        while (EmployeeWallet::query()->where('wallet_no', $walletNo)->exists()) {
            $walletNo = $baseWalletNo . '-' . $suffix;
            $suffix++;
        }

        return $walletNo;
    }

    private function ensureCollectorWallet(User $collectorUser, int $fallbackBranchId): ?EmployeeWallet
    {
        $employeeId = (int) ($collectorUser->employee_id ?? 0);
        if ($employeeId <= 0) {
            return null;
        }

        $existing = EmployeeWallet::query()
            ->where('employee_id', $employeeId)
            ->lockForUpdate()
            ->first();

        if ($existing) {
            return $existing;
        }

        $employee = $collectorUser->employee;
        if (!$employee || (int) $employee->id !== $employeeId) {
            return null;
        }

        $resolvedBranchId = (int) ($employee->branch_id ?? $fallbackBranchId ?: 1);
        $resolvedTenantId = (int) ($employee->tenant_id ?? $resolvedBranchId ?: 1);

        return EmployeeWallet::create([
            'tenant_id' => $resolvedTenantId,
            'branch_id' => $resolvedBranchId,
            'employee_id' => $employeeId,
            'wallet_no' => $this->generateUniqueWalletNo($employeeId),
            'opening_balance' => 0,
            'current_balance' => 0,
            'status' => 'active',
        ]);
    }

    private function creditCollectorWalletForCharges(MicrofinanceLoanRequest $loanRequest, float $chargeAmount): bool
    {
        if ($chargeAmount <= 0) {
            return false;
        }

        if (!empty($loanRequest->charges_wallet_credited_at)) {
            return false;
        }

        $createdByUserId = (int) ($loanRequest->created_by ?? 0);
        if ($createdByUserId <= 0) {
            return false;
        }

        $collectorUser = User::query()->with('employee')->find($createdByUserId);
        if (!$collectorUser) {
            return false;
        }

        $wallet = $this->ensureCollectorWallet($collectorUser, (int) ($loanRequest->branch_id ?? 0));
        if (!$wallet) {
            return false;
        }

        $wallet->setAttribute('current_balance', round((float) ($wallet->current_balance ?? 0) + $chargeAmount, 2));
        $wallet->save();

        $loanRequest->charges_wallet_credited_at = now();
        $loanRequest->save();

        return true;
    }

    private function refundCollectorWalletForCharges(MicrofinanceLoanRequest $loanRequest, float $chargeAmount): bool
    {
        if ($chargeAmount <= 0) {
            return false;
        }

        if (empty($loanRequest->charges_wallet_credited_at)) {
            return false;
        }

        $createdByUserId = (int) ($loanRequest->created_by ?? 0);
        if ($createdByUserId <= 0) {
            return false;
        }

        $collectorUser = User::query()->with('employee')->find($createdByUserId);
        if (!$collectorUser) {
            return false;
        }

        $employeeId = (int) ($collectorUser->employee_id ?? 0);
        if ($employeeId <= 0) {
            return false;
        }

        $wallet = EmployeeWallet::query()
            ->where('employee_id', $employeeId)
            ->lockForUpdate()
            ->first();

        if (!$wallet) {
            return false;
        }

        $wallet->setAttribute('current_balance', round((float) ($wallet->current_balance ?? 0) - $chargeAmount, 2));
        $wallet->save();

        // Mark as reversed to avoid duplicate refund attempts.
        $loanRequest->charges_wallet_credited_at = null;
        $loanRequest->save();

        return true;
    }

    private function resolveCashWithdrawalAmount(MicrofinanceLoanRequest $loanRequest): float
    {
        $payload = is_array($loanRequest->cash_allocation_payload) ? $loanRequest->cash_allocation_payload : [];
        $amount = round((float) ($payload['today_allocation_amount'] ?? 0), 2);

        if ($amount <= 0) {
            $amount = round((float) ($loanRequest->loan_amount ?? 0), 2);
        }

        return $amount > 0 ? $amount : 0.0;
    }

    /**
     * @return array{ok: bool, status?: int, message?: string}
     */
    private function applyCashWithdrawalToBranchMainAccount(MicrofinanceLoanRequest $loanRequest): array
    {
        $branchId = (int) ($loanRequest->branch_id ?? 0);
        if ($branchId <= 0) {
            return [
                'ok' => false,
                'status' => 422,
                'message' => 'Branch is missing for this loan. Unable to update Branch Main Account.',
            ];
        }

        $amount = $this->resolveCashWithdrawalAmount($loanRequest);
        if ($amount <= 0) {
            return [
                'ok' => false,
                'status' => 422,
                'message' => 'Cash withdrawal amount must be greater than zero to update Branch Main Account.',
            ];
        }

        $mainAccount = CompanyAccount::query()
            ->where('company_id', $branchId)
            ->where('account_type', CompanyAccount::TYPE_MAIN)
            ->lockForUpdate()
            ->first();

        if (!$mainAccount) {
            $company = Company::query()->find($branchId);
            if (!$company) {
                return [
                    'ok' => false,
                    'status' => 422,
                    'message' => 'Branch record not found. Unable to update Branch Main Account.',
                ];
            }

            $mainAccount = CompanyAccount::query()->create([
                'company_id' => $branchId,
                'account_type' => CompanyAccount::TYPE_MAIN,
                'account_name' => CompanyAccount::defaultAccountName(CompanyAccount::TYPE_MAIN, (string) ($company->name ?? '')),
                'account_code' => CompanyAccount::defaultAccountCode(CompanyAccount::TYPE_MAIN),
                'opening_balance' => 0,
                'current_balance' => 0,
                'is_active' => true,
            ]);
        }

        $mainAccount->current_balance = round((float) ($mainAccount->current_balance ?? 0) + $amount, 2);
        $mainAccount->save();

        return ['ok' => true];
    }

    private function extractTemplateTextFromDocx(string $docxPath): string
    {
        $zip = new \ZipArchive();
        if ($zip->open($docxPath) !== true) {
            return '';
        }

        $textChunks = [];

        for ($i = 0; $i < $zip->numFiles; $i++) {
            $entryName = $zip->getNameIndex($i);
            if (!$entryName || !str_starts_with($entryName, 'word/') || !str_ends_with($entryName, '.xml')) {
                continue;
            }

            $content = $zip->getFromIndex($i);
            if (!is_string($content) || $content === '') {
                continue;
            }

            // Preserve basic paragraph/line structure before removing XML tags.
            $normalized = str_replace(['</w:p>', '</w:tr>', '</w:tc>', '<w:br/>', '<w:br />'], ["\n", "\n", ' ', "\n", "\n"], $content);
            $plain = preg_replace('/<[^>]+>/', '', $normalized);
            $plain = html_entity_decode((string) $plain, ENT_QUOTES | ENT_XML1, 'UTF-8');
            $plain = preg_replace('/\s+\n/', "\n", (string) $plain);

            if (trim((string) $plain) !== '') {
                $textChunks[] = trim((string) $plain);
            }
        }

        $zip->close();

        return trim(implode("\n\n", $textChunks));
    }

    private function generateAgreementHtmlWithOpenAi(string $filledTemplateText, array $loanData, array $companyDetails = []): string
    {
        $apiKey = (string) env('OPENAI_API_KEY', '');
        if ($apiKey === '') {
            return '';
        }

        $templateExcerpt = mb_substr($filledTemplateText, 0, 15000);

        $promptPayload = [
            'task' => 'Convert the provided FILLED loan agreement text into print-ready HTML while preserving original sequence and wording.',
            'rules' => [
                'Return JSON only with one key: html.',
                'Return only inner HTML fragments (no html/head/body tags).',
                'Do not add new legal clauses, sections, or extra pages.',
                'Keep the same order and wording from filled_template_text.',
                'Keep all loan values exactly as provided in filled_template_text.',
                'Use clean legal formatting with paragraphs, numbered lists, and spacing only.',
            ],
            'filled_template_text' => $templateExcerpt,
            'loan_data' => $loanData,
            'company_details' => $companyDetails,
        ];

        $requests = [
            [
                'model' => env('OPENAI_MODEL', 'gpt-4o-mini'),
                'messages' => [
                    [
                        'role' => 'system',
                        'content' => 'You produce strict JSON output and expert legal-document HTML formatting.',
                    ],
                    [
                        'role' => 'user',
                        'content' => json_encode($promptPayload, JSON_UNESCAPED_UNICODE),
                    ],
                ],
                'temperature' => 0,
                'response_format' => ['type' => 'json_object'],
            ],
            [
                'model' => env('OPENAI_MODEL', 'gpt-4o-mini'),
                'messages' => [
                    [
                        'role' => 'system',
                        'content' => 'Return only JSON: {"html":"..."}. Do not include markdown fences.',
                    ],
                    [
                        'role' => 'user',
                        'content' => json_encode($promptPayload, JSON_UNESCAPED_UNICODE),
                    ],
                ],
                'temperature' => 0,
            ],
        ];

        foreach ($requests as $index => $payload) {
            try {
                $response = Http::withToken($apiKey)
                    ->timeout(40)
                    ->post('https://api.openai.com/v1/chat/completions', $payload);

                if (!$response->successful()) {
                    Log::warning('OpenAI agreement generation request failed', [
                        'attempt' => $index + 1,
                        'status' => $response->status(),
                        'body' => mb_substr((string) $response->body(), 0, 500),
                    ]);
                    continue;
                }

                $content = (string) data_get($response->json(), 'choices.0.message.content', '');
                if ($content === '') {
                    continue;
                }

                $decoded = json_decode($content, true);
                $html = '';

                if (is_array($decoded) && array_key_exists('html', $decoded)) {
                    $html = (string) $decoded['html'];
                } elseif (str_contains($content, '<') && str_contains($content, '>')) {
                    // Some models may return HTML directly.
                    $html = $content;
                }

                $html = trim((string) $html);
                $html = preg_replace('/^```(?:html|json)?\s*/i', '', $html);
                $html = preg_replace('/\s*```$/', '', (string) $html);
                $html = preg_replace('/<\/?(?:html|head|body)[^>]*>/i', '', (string) $html);

                if (trim((string) $html) !== '') {
                    return trim((string) $html);
                }
            } catch (\Throwable $e) {
                Log::error('OpenAI agreement HTML generation failed', [
                    'attempt' => $index + 1,
                    'message' => $e->getMessage(),
                ]);
            }
        }

        return '';
    }

    private function applyMappingToTemplateText(string $templateText, array $mapping): string
    {
        $filledText = $templateText;

        foreach ($mapping as $key => $value) {
            if (!is_string($value)) {
                continue;
            }

            $escapedKey = preg_quote((string) $key, '/');
            $filledText = preg_replace('/\{\{\s*' . $escapedKey . '\s*\}\}/', $value, (string) $filledText);
            $filledText = preg_replace('/\$\{\s*' . $escapedKey . '\s*\}/', $value, (string) $filledText);
        }

        // Fill common underscore placeholders while preserving template appearance.
        $labelPatterns = [
            '/(Lender\s*:\s*Name\s*:\s*)_{3,}/i' => ($mapping['lender_name'] ?? '__________'),
            '/(Lender\s*:\s*Address\s*:\s*)_{3,}/i' => ($mapping['lender_address'] ?? '__________'),
            '/(Lender\s*:\s*(?:NIC\/Company\s*No\s*:|NIC\s*:)\s*)_{3,}/i' => ($mapping['lender_nic'] ?? '__________'),
            '/(Borrower\s*:\s*Name\s*:\s*)_{3,}/i' => ($mapping['borrower_name'] ?? '__________'),
            '/(Borrower\s*:\s*Address\s*:\s*)_{3,}/i' => ($mapping['borrower_address'] ?? '__________'),
            '/(Borrower\s*:\s*(?:NIC\/Company\s*No\s*:|NIC\s*:)\s*)_{3,}/i' => ($mapping['borrower_nic'] ?? '__________'),
            '/(Customer\s*Name\s*:\s*)_{3,}/i' => ($mapping['customer_name'] ?? '__________'),
            '/(Customer\s*No\s*:\s*)_{3,}/i' => ($mapping['customer_no'] ?? '__________'),
            '/(Address\s*:\s*)_{3,}/i' => ($mapping['address'] ?? '__________'),
            '/(Contact\s*:\s*)_{3,}/i' => ($mapping['contact_no'] ?? '__________'),
        ];

        foreach ($labelPatterns as $pattern => $replacementValue) {
            $filledText = preg_replace($pattern, '$1' . (string) $replacementValue, (string) $filledText);
        }

        // Handle templates that use plain labels + blanks (no {{placeholders}}).
        $lines = preg_split('/\R/', (string) $filledText) ?: [];
        $context = '';

        foreach ($lines as $index => $line) {
            $trimmed = trim((string) $line);

            if (preg_match('/^Lender\s*:/i', $trimmed)) {
                $context = 'lender';
                continue;
            }

            if (preg_match('/^Borrower\s*:/i', $trimmed)) {
                $context = 'borrower';
                continue;
            }

            if (preg_match('/^This\s+Loan\s+Agreement\s+is\s+made\s+on\s+this\s*$/i', $trimmed)) {
                $lines[$index] = 'This Loan Agreement is made on this ' . (string) ($mapping['issue_date'] ?? '__________');
                continue;
            }

            if (preg_match('/^Date\s*:\s*$/i', $trimmed)) {
                $lines[$index] = 'Date: ' . (string) ($mapping['today_date'] ?? $mapping['issue_date'] ?? '');
                continue;
            }

            if (preg_match('/^To\s*:\s*$/i', $trimmed)) {
                $toValue = trim(((string) ($mapping['customer_name'] ?? '')) . ' - ' . ((string) ($mapping['address'] ?? '')));
                $lines[$index] = 'To: ' . trim($toValue, ' -');
                continue;
            }

            if (preg_match('/^Subject\s*:\s*Reminder\s+for\s+Loan\s+Payment\s*$/i', $trimmed)) {
                $subjectLoanRef = (string) ($mapping['loan_code'] ?? $mapping['customer_no'] ?? '');
                $lines[$index] = 'Subject: Reminder for Loan Payment' . ($subjectLoanRef !== '' ? ' - ' . $subjectLoanRef : '');
                continue;
            }

            if (preg_match('/^Name\s*:\s*$/i', $trimmed)) {
                $name = $context === 'lender'
                    ? (string) ($mapping['lender_name'] ?? '')
                    : (string) ($mapping['borrower_name'] ?? $mapping['customer_name'] ?? '');
                if (trim($name) !== '') {
                    $lines[$index] = 'Name: ' . $name;
                }
                continue;
            }

            if (preg_match('/^Address\s*:?\s*$/i', $trimmed)) {
                $address = $context === 'lender'
                    ? (string) ($mapping['lender_address'] ?? '')
                    : (string) ($mapping['borrower_address'] ?? $mapping['address'] ?? '');
                if (trim($address) !== '') {
                    $lines[$index] = str_ends_with($trimmed, ':') ? 'Address: ' . $address : 'Address ' . $address;
                }
                continue;
            }

            if (preg_match('/^(NIC\/Company\s*No\s*:|NIC\s*:)\s*$/i', $trimmed, $m)) {
                $nic = $context === 'lender'
                    ? (string) ($mapping['lender_nic'] ?? '')
                    : (string) ($mapping['borrower_nic'] ?? $mapping['nic'] ?? '');
                if (trim($nic) !== '') {
                    $lines[$index] = $m[1] . ' ' . $nic;
                }
                continue;
            }

            if (preg_match('/^Amount\s*:\s*LKR/i', $trimmed)) {
                $lines[$index] = 'Amount: LKR ' . (string) ($mapping['loan_amount'] ?? $mapping['principal'] ?? '0.00');
                continue;
            }

            if (preg_match('/^(Loan\s*(No|Number|Code)\s*:)\s*$/i', $trimmed, $m)) {
                $lines[$index] = $m[1] . ' ' . (string) ($mapping['loan_code'] ?? $mapping['customer_no'] ?? '');
                continue;
            }

            if (preg_match('/^(Customer\s*Name\s*:)\s*$/i', $trimmed, $m)) {
                $lines[$index] = $m[1] . ' ' . (string) ($mapping['customer_name'] ?? '');
                continue;
            }

            if (preg_match('/^(Customer\s*No\s*:)\s*$/i', $trimmed, $m)) {
                $lines[$index] = $m[1] . ' ' . (string) ($mapping['customer_no'] ?? '');
                continue;
            }

            if (preg_match('/^(Issue\s*Date\s*:)\s*$/i', $trimmed, $m)) {
                $lines[$index] = $m[1] . ' ' . (string) ($mapping['issue_date'] ?? '');
                continue;
            }

            if (preg_match('/^(Due\s*Date\s*:)\s*$/i', $trimmed, $m)) {
                $lines[$index] = $m[1] . ' ' . (string) ($mapping['due_date'] ?? '');
                continue;
            }

            if (preg_match('/^(Next\s*Payment\s*Date\s*:)\s*$/i', $trimmed, $m)) {
                $lines[$index] = $m[1] . ' ' . (string) ($mapping['next_payment_date'] ?? '');
                continue;
            }

            if (preg_match('/^(Outstanding\s*Amount\s*:)\s*$/i', $trimmed, $m)) {
                $lines[$index] = $m[1] . ' LKR ' . (string) ($mapping['outstanding_amount'] ?? $mapping['total_payable'] ?? '0.00');
                continue;
            }

            if (preg_match('/^(Arrears\s*(Amount|Balance)\s*:)\s*$/i', $trimmed, $m)) {
                $lines[$index] = $m[1] . ' LKR ' . (string) ($mapping['arrears_balance'] ?? '0.00');
                continue;
            }

            if (preg_match('/^(Field\s*Officer\s*:)\s*$/i', $trimmed, $m)) {
                $lines[$index] = $m[1] . ' ' . (string) ($mapping['field_officer'] ?? '');
                continue;
            }

            if (preg_match('/^(Manager\s*Name\s*:)\s*$/i', $trimmed, $m)) {
                $lines[$index] = $m[1] . ' ' . (string) ($mapping['manager_name'] ?? '');
                continue;
            }

            if (preg_match('/^Installment\s+Amount\s*:\s*LKR/i', $trimmed)) {
                $lines[$index] = 'Installment Amount: LKR ' . (string) ($mapping['installment'] ?? '0.00');
                continue;
            }

            if (preg_match('/^Payment\s+Frequency\s*:\s*$/i', $trimmed)) {
                $lines[$index] = 'Payment Frequency: ' . (string) ($mapping['refund_option'] ?? '');
                continue;
            }

            if (preg_match('/^Number\s+of\s+Installments\s*:\s*$/i', $trimmed)) {
                $lines[$index] = 'Number of Installments: ' . (string) ($mapping['terms_count'] ?? '');
                continue;
            }

            if (preg_match('/^Start\s+Date\s*:/i', $trimmed)) {
                $issueDate = (string) ($mapping['issue_date'] ?? '');
                $formattedDate = $issueDate;
                if ($issueDate !== '' && strtotime($issueDate) !== false) {
                    $formattedDate = date('d / m / Y', strtotime($issueDate));
                }
                $lines[$index] = 'Start Date: ' . ($formattedDate !== '' ? $formattedDate : '___ / ___ / ______');
                continue;
            }

            if (preg_match('/^Payments\s+shall\s+be\s+made\s+to\s*:\s*$/i', $trimmed)) {
                $lines[$index] = 'Payments shall be made to: ' . (string) ($mapping['lender_name'] ?? '');
                continue;
            }

            if (preg_match('/^A\s+late\s+fee\s+of\s+LKR/i', $trimmed)) {
                $lines[$index] = 'A late fee of LKR 0.00 or 0% will be charged.';
                continue;
            }

            if (str_contains(mb_strtolower($trimmed), 'installment of lkr') && str_contains(mb_strtolower($trimmed), 'was due on')) {
                $lines[$index] = 'According to our agreement, your installment of LKR ' . (string) ($mapping['installment'] ?? '0.00') . ' was due on ' . (string) ($mapping['due_date'] ?? $mapping['next_payment_date'] ?? '') . '.';
                continue;
            }

            if (preg_match('/^Please\s+contact\s+us\s+at\s*:?\s*$/i', $trimmed)) {
                $contactBits = array_filter([
                    (string) ($mapping['company_phone'] ?? $mapping['lender_phone'] ?? ''),
                    (string) ($mapping['company_email'] ?? ''),
                ], fn ($v) => trim((string) $v) !== '');
                $lines[$index] = 'Please contact us at: ' . (count($contactBits) > 0 ? implode(' | ', $contactBits) : '');
                continue;
            }

            if (preg_match('/^Branch\s*:\s*$/i', $trimmed)) {
                $lines[$index] = 'Branch: ' . (string) ($mapping['center_name'] ?? $mapping['route_name'] ?? '');
                continue;
            }

            if (str_contains($trimmed, '[Due / Overdue by days]')) {
                $statusText = (string) ($mapping['payment_status_text'] ?? 'Due');
                $lines[$index] = str_replace('[Due / Overdue by days]', $statusText, $trimmed);
                continue;
            }
        }

        $filledText = implode("\n", $lines);
        $filledText = str_replace('[Due / Overdue by days]', (string) ($mapping['payment_status_text'] ?? 'Due'), $filledText);

        return (string) $filledText;
    }

    private function applyMappingToHtml(string $html, array $mapping): string
    {
        $updated = $html;

        foreach ($mapping as $key => $value) {
            if (!is_string($value)) {
                continue;
            }

            $escapedKey = preg_quote((string) $key, '/');
            $updated = preg_replace('/\{\{\s*' . $escapedKey . '\s*\}\}/', $value, (string) $updated);
            $updated = preg_replace('/\$\{\s*' . $escapedKey . '\s*\}/', $value, (string) $updated);
        }

        // Apply the same underscore-based replacements to AI HTML just before PDF rendering.
        $updated = $this->applyMappingToTemplateText((string) $updated, $mapping);

        return (string) $updated;
    }

    private function buildTemplateFaithfulPdfHtml(string $filledTemplateText, string $aiInnerHtml): string
    {
        $lines = preg_split('/\R/', (string) $filledTemplateText) ?: [];
        $chunks = [];

        foreach ($lines as $line) {
            $trimmed = trim((string) $line);

            if ($trimmed === '') {
                $chunks[] = '<div class="spacer"></div>';
                continue;
            }

            if (preg_match('/^LOAN\s+AGREEMENT$/i', $trimmed)) {
                $chunks[] = '<h1 class="title">' . e($trimmed) . '</h1>';
                continue;
            }

            if (preg_match('/^BETWEEN\s*:?$/i', $trimmed)) {
                $chunks[] = '<h2 class="section-title">' . e($trimmed) . '</h2>';
                continue;
            }

            if (preg_match('/^\d+\./', $trimmed)) {
                $chunks[] = '<h3 class="clause-title">' . e($trimmed) . '</h3>';
                continue;
            }

            if (preg_match('/^(Lender|Borrower)\s*:\s*$/i', $trimmed)) {
                $chunks[] = '<p class="party-label"><strong>' . e($trimmed) . '</strong></p>';
                continue;
            }

            if (preg_match('/^(Name|Address|NIC\/Company\s*No|Customer\s*No|Loan\s*Code|Amount|Installment\s*Amount|Payment\s*Frequency|Number\s*of\s*Installments|Start\s*Date|Date|Witness\s*\d+|Lender\s*Signature|Borrower\s*Signature)\s*:/i', $trimmed)) {
                $chunks[] = '<p class="label-line">' . e($trimmed) . '</p>';
                continue;
            }

            $chunks[] = '<p class="body-line">' . e($trimmed) . '</p>';
        }

        $docLikeContent = implode("\n", $chunks);
        $bodyContent = trim($aiInnerHtml) !== '' ? $aiInnerHtml : $docLikeContent;

        return '<!doctype html><html><head><meta charset="UTF-8"><style>@page{margin:26px 34px;}body{font-family:"Times New Roman", DejaVu Serif, serif;font-size:12pt;line-height:1.5;color:#000;} .title{text-align:center;font-size:24pt;font-weight:700;margin:0 0 16px 0;letter-spacing:0.3px;} .section-title{font-size:15pt;font-weight:700;margin:16px 0 8px 0;text-transform:uppercase;} .clause-title{font-size:13.2pt;font-weight:700;margin:14px 0 6px 0;} .party-label{margin:8px 0 2px 0;} .label-line{margin:2px 0 6px 0;} .body-line{margin:0 0 7px 0;text-align:justify;} .spacer{height:9px;} p{orphans:3;widows:3;} h1,h2,h3{page-break-after:avoid;} </style></head><body>' . $bodyContent . '</body></html>';
    }

    private function buildFallbackAgreementHtml(string $templateText, array $mapping): string
    {
        $filledText = $templateText;

        foreach ($mapping as $key => $value) {
            if (!is_string($value)) {
                continue;
            }

            $escapedKey = preg_quote((string) $key, '/');
            $filledText = preg_replace('/\{\{\s*' . $escapedKey . '\s*\}\}/', $value, (string) $filledText);
            $filledText = preg_replace('/\$\{\s*' . $escapedKey . '\s*\}/', $value, (string) $filledText);
        }

        $safeText = nl2br(e((string) $filledText));

        return '<!doctype html><html><head><meta charset="UTF-8"><style>body{font-family: DejaVu Sans, sans-serif; font-size: 12px; line-height: 1.5; margin: 28px; color:#111;} h1{font-size:18px; margin-bottom:16px;} p{margin:0 0 8px;}</style></head><body>' . $safeText . '</body></html>';
    }

        private function buildProfessionalAgreementHtml(array $loanData, ?Company $company, string $templateText, string $aiClauseHtml): string
        {
                $value = function (string $key, string $fallback = 'N/A') use ($loanData): string {
                        $raw = isset($loanData[$key]) ? (string) $loanData[$key] : '';
                        $trimmed = trim($raw);
                        return $trimmed !== '' ? e($trimmed) : e($fallback);
                };

                $companyName = $company ? (string) ($company->name ?? '') : '';
                $companyAddress = $company ? (string) ($company->address ?? '') : '';
                $companyPhone = $company ? (string) ($company->phone ?? '') : '';

                $lenderName = trim($companyName) !== '' ? e($companyName) : 'Microfinance Company';
                $lenderAddress = trim($companyAddress) !== '' ? e($companyAddress) : 'Company Address';
                $lenderPhone = trim($companyPhone) !== '' ? e($companyPhone) : 'N/A';

                $safeAiClauseHtml = trim($aiClauseHtml);
                if ($safeAiClauseHtml === '') {
                        $safeAiClauseHtml = '<p>The Borrower agrees to repay the loan in scheduled installments, and the Lender may apply applicable charges for late payments as per policy.</p>';
                }

                $templateSnapshot = trim($templateText) !== ''
                        ? nl2br(e(mb_substr($templateText, 0, 2500)))
                        : 'N/A';

                return '<!doctype html>
<html>
<head>
    <meta charset="UTF-8">
    <style>
        @page { margin: 26px 30px; }
        body { font-family: DejaVu Sans, sans-serif; font-size: 12px; color: #111827; line-height: 1.55; }
        .header { border-bottom: 2px solid #0f766e; padding-bottom: 10px; margin-bottom: 16px; }
        .title { font-size: 20px; font-weight: 700; color: #0f172a; margin: 0 0 6px 0; }
        .subtitle { font-size: 11px; color: #475569; margin: 0; }
        .section { margin-top: 14px; }
        .section h2 { font-size: 14px; margin: 0 0 8px 0; color: #0f172a; border-left: 4px solid #0f766e; padding-left: 8px; }
        table { width: 100%; border-collapse: collapse; margin-top: 6px; }
        th, td { border: 1px solid #cbd5e1; padding: 7px 8px; vertical-align: top; }
        th { background: #f1f5f9; text-align: left; width: 34%; font-weight: 700; }
        .note { font-size: 10px; color: #64748b; }
        .signature-wrap { margin-top: 28px; }
        .signature-table td { border: none; width: 50%; padding: 18px 10px 0 0; }
        .line { border-top: 1px solid #1f2937; margin-top: 30px; padding-top: 4px; font-size: 11px; }
    </style>
</head>
<body>
    <div class="header">
        <p class="title">Loan Agreement</p>
        <p class="subtitle">This agreement is made on ' . $value('issue_date') . ' between the Lender and Borrower named below.</p>
    </div>

    <div class="section">
        <h2>1. Parties</h2>
        <table>
            <tr><th>Lender Name</th><td>' . $lenderName . '</td></tr>
            <tr><th>Lender Address</th><td>' . $lenderAddress . '</td></tr>
            <tr><th>Lender Contact</th><td>' . $lenderPhone . '</td></tr>
            <tr><th>Borrower Name</th><td>' . $value('customer_name') . '</td></tr>
            <tr><th>Borrower NIC</th><td>' . $value('nic') . '</td></tr>
            <tr><th>Borrower Address</th><td>' . $value('address') . '</td></tr>
            <tr><th>Borrower Contact</th><td>' . $value('contact_no') . '</td></tr>
        </table>
    </div>

    <div class="section">
        <h2>2. Loan Details</h2>
        <table>
            <tr><th>Request No</th><td>' . $value('request_no') . '</td></tr>
            <tr><th>Customer No</th><td>' . $value('customer_no') . '</td></tr>
            <tr><th>Loan Code</th><td>' . $value('loan_code') . '</td></tr>
            <tr><th>Principal Amount</th><td>' . $value('principal') . '</td></tr>
            <tr><th>Total Payable</th><td>' . $value('total_payable') . '</td></tr>
            <tr><th>Installment Amount</th><td>' . $value('installment') . '</td></tr>
            <tr><th>Interest Rate</th><td>' . $value('interest_rate') . '% (' . $value('interest_type') . ')</td></tr>
            <tr><th>Terms</th><td>' . $value('terms_count') . ' installments (' . $value('refund_option') . ' basis)</td></tr>
            <tr><th>Route / Center / Group</th><td>' . $value('route_name') . ' / ' . $value('center_name') . ' / ' . $value('group_name') . '</td></tr>
        </table>
    </div>

    <div class="section">
        <h2>3. Agreement Clauses</h2>
        ' . $safeAiClauseHtml . '
    </div>

    <div class="section">
        <h2>4. Template Reference Snapshot</h2>
        <p class="note">For traceability, the source template text excerpt used for AI processing is included below.</p>
        <p>' . $templateSnapshot . '</p>
    </div>

    <div class="signature-wrap">
        <table class="signature-table">
            <tr>
                <td>
                    <div class="line">Authorized Signatory (Lender)</div>
                </td>
                <td>
                    <div class="line">Borrower Signature</div>
                </td>
            </tr>
            <tr>
                <td>
                    <div class="line">Witness 1</div>
                </td>
                <td>
                    <div class="line">Witness 2</div>
                </td>
            </tr>
        </table>
    </div>
</body>
</html>';
        }

    public function buildLoanAgreementVariables(MicrofinanceLoanRequest $loanRequest): array
    {
        $issueDate = $loanRequest->loan_request_date ?: date('Y-m-d');
        $todayDate = date('Y-m-d');
        $routeName = optional($loanRequest->route)->name ?: '-';
        $centerName = optional($loanRequest->center)->name ?: '-';
        $groupName = optional($loanRequest->group)->name ?: '-';
        $totalCollected = (float) $loanRequest->collections()->sum('collected_amount');
        $totalPayable = (float) ($loanRequest->refundable_amount ?: 0);
        $outstandingAmount = max($totalPayable - $totalCollected, 0);

        $dueDate = (string) ($loanRequest->due_date ?: '');
        $overdueDays = 0;
        if ($dueDate !== '' && strtotime($dueDate) !== false) {
            $todayTs = strtotime($todayDate);
            $dueTs = strtotime($dueDate);
            if ($todayTs !== false && $dueTs !== false && $todayTs > $dueTs) {
                $overdueDays = (int) floor(($todayTs - $dueTs) / 86400);
            }
        }

        $paymentStatusText = $overdueDays > 0 ? ('Overdue by ' . $overdueDays . ' days') : 'Due';

        return [
            'customer_name' => (string) ($loanRequest->customer_name ?: ''),
            'customer_no' => (string) ($loanRequest->customer_no ?: ''),
            'loan_code' => $this->resolveLoanReference($loanRequest),
            'reference_no' => (string) ($loanRequest->reference_no ?: ''),
            'nic' => (string) ($loanRequest->nic ?: ''),
            'issue_date' => (string) $issueDate,
            'today_date' => (string) $todayDate,
            'loan_amount' => number_format((float) ($loanRequest->loan_amount ?: 0), 2, '.', ''),
            'principal' => number_format((float) ($loanRequest->loan_amount ?: 0), 2, '.', ''),
            'refundable_amount' => number_format((float) ($loanRequest->refundable_amount ?: 0), 2, '.', ''),
            'total_payable' => number_format($totalPayable, 2, '.', ''),
            'total_collected' => number_format($totalCollected, 2, '.', ''),
            'installment' => number_format((float) ($loanRequest->installment_amount ?: 0), 2, '.', ''),
            'interest_rate' => number_format((float) ($loanRequest->interest_rate ?: 0), 2, '.', ''),
            'interest_type' => (string) ($loanRequest->interest_type ?: ''),
            'terms_count' => (string) ($loanRequest->terms_count ?: ''),
            'refund_option' => (string) ($loanRequest->refund_option ?: ''),
            'address' => (string) ($loanRequest->address ?: ''),
            'contact_no' => (string) ($loanRequest->contact_no ?: ''),
            'manager_name' => (string) ($loanRequest->manager_name ?: ''),
            'field_officer' => (string) ($loanRequest->field_officer ?: ''),
            'group_leader' => (string) ($loanRequest->group_leader ?: ''),
            'route_name' => (string) $routeName,
            'center_name' => (string) $centerName,
            'group_name' => (string) $groupName,
            'request_no' => (string) ($loanRequest->id ?: ''),
            'reason' => (string) ($loanRequest->reason ?: ''),
            'status' => (string) ($loanRequest->status ?: ''),
            'due_date' => (string) ($loanRequest->due_date ?: ''),
            'next_payment_date' => (string) ($loanRequest->next_payment_date ?: ''),
            'loan_end_date' => (string) ($loanRequest->loan_end_date ?: ''),
            'arrears_balance' => number_format((float) ($loanRequest->arrears_balance ?: 0), 2, '.', ''),
            'outstanding_amount' => number_format($outstandingAmount, 2, '.', ''),
            'overdue_days' => (string) $overdueDays,
            'payment_status_text' => (string) $paymentStatusText,
        ];
    }

    public function extractPlaceholdersFromDocx(string $docxPath): array
    {
        $zip = new \ZipArchive();
        if ($zip->open($docxPath) !== true) {
            return [];
        }

        $placeholders = [];
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $entryName = $zip->getNameIndex($i);
            if (!$entryName || !str_starts_with($entryName, 'word/') || !str_ends_with($entryName, '.xml')) {
                continue;
            }

            $content = $zip->getFromIndex($i);
            if (!is_string($content) || $content === '') {
                continue;
            }

            // Extract standard {{field}} and ${field} patterns
            if (preg_match_all('/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}|\$\{\s*([a-zA-Z0-9_]+)\s*\}/', $content, $matches, PREG_SET_ORDER)) {
                foreach ($matches as $match) {
                    $key = $match[1] !== '' ? $match[1] : $match[2];
                    if ($key !== '') {
                        $placeholders[$key] = true;
                    }
                }
            }
        }

        $zip->close();
        return $placeholders;
    }

    private function mapPlaceholdersWithOpenAi(array $placeholders, array $loanData): array
    {
        $mapping = [];

        // Seed mapping from all available loan data so replacement works even if placeholder extraction is incomplete.
        foreach ($loanData as $key => $value) {
            $mapping[$key] = is_scalar($value) ? (string) $value : '';
        }

        // Create mapping for context-based underscore placeholders
        $date = strtotime($loanData['issue_date'] ?? 'now');
        $mapping['day'] = date('j', $date); // Day of month
        $mapping['month'] = date('F', $date); // Full month name
        $mapping['lender_name'] = trim((string) ($mapping['lender_name'] ?? '')) !== ''
            ? (string) $mapping['lender_name']
            : 'Microfinance Company';
        $mapping['lender_address'] = trim((string) ($mapping['lender_address'] ?? '')) !== ''
            ? (string) $mapping['lender_address']
            : 'Company Address';
        $mapping['lender_nic'] = trim((string) ($mapping['lender_nic'] ?? '')) !== ''
            ? (string) $mapping['lender_nic']
            : 'Company Registration No';
        $mapping['borrower_name'] = trim((string) ($mapping['borrower_name'] ?? '')) !== ''
            ? (string) $mapping['borrower_name']
            : (string) ($loanData['customer_name'] ?? '');
        $mapping['borrower_address'] = trim((string) ($mapping['borrower_address'] ?? '')) !== ''
            ? (string) $mapping['borrower_address']
            : (string) ($loanData['address'] ?? '');
        $mapping['borrower_nic'] = trim((string) ($mapping['borrower_nic'] ?? '')) !== ''
            ? (string) $mapping['borrower_nic']
            : (string) ($loanData['nic'] ?? '');

        $apiKey = (string) env('OPENAI_API_KEY', '');
        if ($apiKey === '') {
            return $mapping;
        }

        // Use OpenAI for any remaining standard placeholders
        $standardPlaceholders = array_filter($placeholders, function($value) {
            return is_bool($value);
        });

        if (count($standardPlaceholders) > 0) {
            $prompt = [
                'task' => 'Map document placeholder keys to values using provided loan data.',
                'rules' => [
                    'Return JSON object only, no markdown.',
                    'Use only these placeholder keys.',
                    'If value is missing, return empty string.',
                ],
                'placeholders' => array_keys($standardPlaceholders),
                'loan_data' => $loanData,
            ];

            try {
                $response = Http::withToken($apiKey)
                    ->timeout(25)
                    ->post('https://api.openai.com/v1/chat/completions', [
                        'model' => env('OPENAI_MODEL', 'gpt-4o-mini'),
                        'messages' => [
                            [
                                'role' => 'system',
                                'content' => 'You are a strict JSON mapping assistant.',
                            ],
                            [
                                'role' => 'user',
                                'content' => json_encode($prompt, JSON_UNESCAPED_UNICODE),
                            ],
                        ],
                        'temperature' => 0,
                        'response_format' => ['type' => 'json_object'],
                    ]);

                if ($response->successful()) {
                    $content = (string) data_get($response->json(), 'choices.0.message.content', '');
                    if ($content !== '') {
                        $decoded = json_decode($content, true);
                        if (is_array($decoded)) {
                            foreach ($standardPlaceholders as $placeholder => $value) {
                                if (array_key_exists($placeholder, $decoded)) {
                                    $mapping[$placeholder] = is_scalar($decoded[$placeholder]) ? (string) $decoded[$placeholder] : '';
                                }
                            }
                        }
                    }
                }
            } catch (\Throwable $e) {
                // Keep existing mapping
            }
        }

        return $mapping;
    }

    private function fillDocxTemplate(string $inputPath, string $outputPath, array $mapping): bool
    {
        if (!copy($inputPath, $outputPath)) {
            return false;
        }

        $zip = new \ZipArchive();
        if ($zip->open($outputPath) !== true) {
            return false;
        }

        for ($i = 0; $i < $zip->numFiles; $i++) {
            $entryName = $zip->getNameIndex($i);
            if (!$entryName || !str_starts_with($entryName, 'word/') || !str_ends_with($entryName, '.xml')) {
                continue;
            }

            $content = $zip->getFromIndex($i);
            if (!is_string($content) || $content === '') {
                continue;
            }

            // Replace standard {{field}} and ${field} patterns first.
            foreach ($mapping as $pattern => $value) {
                if (!is_string($value)) {
                    continue;
                }

                $escapedPattern = preg_quote((string) $pattern, '/');
                $content = preg_replace('/\{\{\s*' . $escapedPattern . '\s*\}\}/', $value, $content);
                $content = preg_replace('/\$\{\s*' . $escapedPattern . '\s*\}/', $value, $content);
            }

            // Handle context-based underscore patterns with regex replacement
            $patterns = [
                '/(day of)\s+_{3,}/' => function($matches) use ($mapping) {
                    return $matches[1] . ' ' . ($mapping['day'] ?? '___');
                },
                '/(day of)\s+_{5,}\s+(20)/' => function($matches) use ($mapping) {
                    return $matches[1] . ' ' . ($mapping['month'] ?? '_______') . ' ' . $matches[2];
                },
                '/(Lender:)\s*(Name:)\s*_{10,}/' => function($matches) use ($mapping) {
                    return $matches[1] . ' ' . $matches[2] . ' ' . ($mapping['lender_name'] ?? '__________________________');
                },
                '/(Lender:)\s*(Address:)\s*_{10,}/' => function($matches) use ($mapping) {
                    return $matches[1] . ' ' . $matches[2] . ' ' . ($mapping['lender_address'] ?? '________________________');
                },
                '/(Lender:)\s*(NIC\/Company No:)\s*_{5,}/' => function($matches) use ($mapping) {
                    return $matches[1] . ' ' . $matches[2] . ' ' . ($mapping['lender_nic'] ?? '________________');
                },
                '/(Borrower:)\s*(Name:)\s*_{10,}/' => function($matches) use ($mapping) {
                    return $matches[1] . ' ' . $matches[2] . ' ' . ($mapping['borrower_name'] ?? '__________________________');
                },
                '/(Borrower:)\s*(Address:)\s*_{10,}/' => function($matches) use ($mapping) {
                    return $matches[1] . ' ' . $matches[2] . ' ' . ($mapping['borrower_address'] ?? '________________________');
                },
                '/(Borrower:)\s*(NIC\/Company No:)\s*_{5,}/' => function($matches) use ($mapping) {
                    return $matches[1] . ' ' . $matches[2] . ' ' . ($mapping['borrower_nic'] ?? '________________');
                },
            ];

            foreach ($patterns as $pattern => $replacementCallback) {
                $content = preg_replace_callback($pattern, $replacementCallback, $content);
            }

            $zip->addFromString($entryName, $content);
        }

        $zip->close();
        return true;
    }

    private function shiftByRefundOption(\DateTimeImmutable $date, string $refundOption, int $steps = 1): \DateTimeImmutable
    {
        if ($steps === 0) {
            return $date;
        }

        $safeSteps = abs($steps);
        $direction = $steps >= 0 ? '+' : '-';

        if ($refundOption === 'day') {
            return $date->modify($direction . $safeSteps . ' days');
        }

        if ($refundOption === 'week') {
            return $date->modify($direction . ($safeSteps * 7) . ' days');
        }

        return $date->modify($direction . $safeSteps . ' months');
    }

    private function resolveArrearsScheduleCursor(MicrofinanceLoanRequest $loan, string $refundOption, int $termCount): ?\DateTimeImmutable
    {
        if (!empty($loan->due_date)) {
            try {
                return new \DateTimeImmutable((string) $loan->due_date);
            } catch (\Throwable) {
                // ignore and continue fallback chain
            }
        }

        if (!empty($loan->next_payment_date)) {
            try {
                return new \DateTimeImmutable((string) $loan->next_payment_date);
            } catch (\Throwable) {
                // ignore and continue fallback chain
            }
        }

        if (!empty($loan->loan_request_date)) {
            try {
                $startDate = new \DateTimeImmutable((string) $loan->loan_request_date);
                return $this->shiftByRefundOption($startDate, $refundOption, 1);
            } catch (\Throwable) {
                // ignore and continue fallback chain
            }
        }

        if (!empty($loan->loan_end_date)) {
            try {
                $loanEndDate = new \DateTimeImmutable((string) $loan->loan_end_date);
                if ($termCount <= 1) {
                    return $loanEndDate;
                }

                return $this->shiftByRefundOption($loanEndDate, $refundOption, 0 - ($termCount - 1));
            } catch (\Throwable) {
                return null;
            }
        }

        return null;
    }

    private function accrueLoanArrearsUpToDate(MicrofinanceLoanRequest $loan, \DateTimeImmutable $asOfDate): bool
    {
        // Only active loans get arrears. 'released' = paid off, owes nothing (it used to add arrears to them).
        if ((string) ($loan->status ?? '') !== 'approved') {
            return false;
        }

        if (!empty($loan->hold_at) || !empty($loan->closed_at)) {
            return false;
        }

        $installmentAmount = (float) ($loan->installment_amount ?? 0);
        if ($installmentAmount <= 0) {
            return false;
        }

        $refundOption = (string) ($loan->refund_option ?: 'month');
        $termCount = max((int) ($loan->terms_count ?? 1), 1);

        $dueCursor = $this->resolveArrearsScheduleCursor($loan, $refundOption, $termCount);
        if (!$dueCursor) {
            return false;
        }

        $capDate = $asOfDate;
        if (!empty($loan->loan_end_date)) {
            try {
                $endDate = new \DateTimeImmutable((string) $loan->loan_end_date);
                if ($endDate < $capDate) {
                    $capDate = $endDate;
                }
            } catch (\Throwable) {
                // keep as-of date cap
            }
        }

        $newArrears = (float) ($loan->arrears_balance ?? 0);
        $accruedInstallments = 0;
        $graceDays = max((int) ($loan->penalty_grace_days ?? 2), 0);

        while (true) {
            $graceEnd = $dueCursor->modify('+' . $graceDays . ' days');
            if ($graceEnd > $capDate) {
                break;
            }

            $newArrears += $installmentAmount;
            $dueCursor = $this->shiftByRefundOption($dueCursor, $refundOption, 1);
            $accruedInstallments++;

            if ($accruedInstallments > 5000) {
                break;
            }
        }

        $nextDueDate = $dueCursor->format('Y-m-d');
        $penaltyStartsOn = $dueCursor
            ->modify('+' . ($graceDays + 1) . ' days')
            ->format('Y-m-d');

        $shouldPersist = $accruedInstallments > 0
            || empty($loan->due_date)
            || empty($loan->next_payment_date)
            || empty($loan->penalty_starts_on)
            || (string) ($loan->due_date ?? '') !== $nextDueDate
            || (string) ($loan->next_payment_date ?? '') !== $nextDueDate;

        if (!$shouldPersist) {
            return false;
        }

        $loan->arrears_balance = round($newArrears, 2);
        $loan->setAttribute('due_date', $nextDueDate);
        $loan->next_payment_date = $nextDueDate;
        $loan->penalty_starts_on = $penaltyStartsOn;
        $loan->save();

        return true;
    }

    /**
     * @param \Illuminate\Support\Collection<int, MicrofinanceLoanRequest> $loans
     */
    private function applyAutomaticArrearsAccrual($loans): void
    {
        if ($loans->isEmpty()) {
            return;
        }

        // Backup for the night job: when the Microfinance night arrears job is switched Off
        // in System admin, opening the list must not add arrears either.
        if (!NightJobSettings::isEnabled('microfinance_arrears')) {
            return;
        }

        // Business date (Colombo), not the server's UTC date.
        $asOfDate = new \DateTimeImmutable(
            (new \DateTimeImmutable('now', new \DateTimeZone((string) config('app.business_timezone', 'Asia/Colombo'))))->format('Y-m-d')
        );

        foreach ($loans as $loan) {
            if (!$loan instanceof MicrofinanceLoanRequest) {
                continue;
            }

            $this->accrueLoanArrearsUpToDate($loan, $asOfDate);
        }
    }

    private function normalizeAccessText(?string $value): string
    {
        return strtolower(trim((string) $value));
    }

    private function isExecutiveLoanRequester(?object $user): bool
    {
        if (!$user) {
            return false;
        }

        $keywords = ['executive', 'cro', 'credit officer', 'field officer'];

        $designation = $this->normalizeAccessText((string) optional($user->designation)->name);
        foreach ($keywords as $keyword) {
            if ($designation !== '' && str_contains($designation, $keyword)) {
                return true;
            }
        }

        if (!method_exists($user, 'roles')) {
            return false;
        }

        foreach ($user->roles()->pluck('name') as $roleName) {
            $normalized = $this->normalizeAccessText((string) $roleName);
            foreach ($keywords as $keyword) {
                if ($normalized !== '' && str_contains($normalized, $keyword)) {
                    return true;
                }
            }
        }

        return false;
    }

    private function resolveReportingApproverEmployee(?object $user): ?Employee
    {
        if (!$user) {
            return null;
        }

        $employeeId = (int) ($user->employee_id ?? 0);
        if ($employeeId <= 0) {
            return null;
        }

        $employee = Employee::query()
            ->with(['user:id,employee_id,designation_id,name,email', 'user.designation:id,name', 'user.roles:id,name'])
            ->find($employeeId);

        if (!$employee) {
            return null;
        }

        $reportingPerson = trim((string) ($employee->reporting_person ?? ''));
        if ($reportingPerson === '') {
            return null;
        }

        $reportingEmployeeQuery = Employee::query()
            ->with(['branch:id,name', 'designation:id,name', 'user:id,employee_id,designation_id,name,email', 'user.designation:id,name', 'user.roles:id,name']);

        if (Schema::hasColumn('employees', 'status')) {
            $reportingEmployeeQuery->where('status', 'active');
        }

        $reportingEmployeeQuery->where(function ($query) use ($reportingPerson) {
            $query->whereRaw('LOWER(TRIM(employee_code)) = ?', [mb_strtolower($reportingPerson)])
                ->orWhereRaw('LOWER(TRIM(email)) = ?', [mb_strtolower($reportingPerson)])
                ->orWhereRaw('LOWER(TRIM(CONCAT(first_name, " ", last_name))) = ?', [mb_strtolower($reportingPerson)]);

            if (ctype_digit($reportingPerson)) {
                $query->orWhere('id', (int) $reportingPerson);
            }
        });

        $reportingEmployee = $reportingEmployeeQuery
            ->orderByDesc('id')
            ->first();

        if (!$reportingEmployee) {
            return null;
        }

        $reportingUser = $reportingEmployee->user;
        if (!$reportingUser || !$this->hasLoanApprovalAccess($reportingUser)) {
            return null;
        }

        return $reportingEmployee;
    }

    private function canAssignToRequestedApprover(?object $requester, Employee $candidate): bool
    {
        if ($this->isAdminUser($requester)) {
            return true;
        }

        if (!$this->isExecutiveLoanRequester($requester)) {
            return true;
        }

        $reportingApprover = $this->resolveReportingApproverEmployee($requester);
        if (!$reportingApprover) {
            return false;
        }

        return (int) $reportingApprover->id === (int) $candidate->id;
    }

    private function toApprovalCandidatePayload(object $employee): array
    {
        $candidateUser = $employee->user;

        $fullName = trim((string) (($employee->first_name ?? '') . ' ' . ($employee->last_name ?? '')));
        if ($fullName === '') {
            $fullName = trim((string) ($candidateUser?->name ?? ''));
        }

        return [
            'id' => (int) $employee->id,
            'name' => $fullName,
            'employee_code' => (string) ($employee->employee_code ?? ''),
            'designation' => (string) (optional($employee->designation)->name ?? optional($candidateUser?->designation)->name ?? ''),
            'branch_id' => $employee->branch_id !== null ? (int) $employee->branch_id : null,
            'branch_name' => (string) (optional($employee->branch)->name ?? ''),
            'email' => (string) ($candidateUser?->email ?? ''),
        ];
    }

    private function canReviewLoan(?object $user): bool
    {
        if (!$user) {
            return false;
        }

        return $this->hasLoanApprovalAccess($user);
    }

    private function hasAdministrativeWorkflowOverride(?object $user): bool
    {
        if (!$user) {
            return false;
        }

        if (method_exists($user, 'isSystemAdmin') && $user->isSystemAdmin()) {
            return true;
        }

        $keywords = ['super admin', 'superadmin', 'admin', 'managing director', 'md', 'ceo', 'director', 'business owner'];

        $designation = strtolower(trim((string) optional($user->designation)->name));
        if ($designation !== '') {
            foreach ($keywords as $keyword) {
                if (str_contains($designation, $keyword)) {
                    return true;
                }
            }
        }

        if (!method_exists($user, 'roles')) {
            return false;
        }

        foreach ($user->roles()->pluck('name') as $roleName) {
            $normalized = strtolower(trim((string) $roleName));
            if ($normalized === '') {
                continue;
            }

            foreach ($keywords as $keyword) {
                if (str_contains($normalized, $keyword)) {
                    return true;
                }
            }
        }

        return false;
    }

    /**
     * @return array<int, array{allow_all_roles: bool, role_ids: array<int>}>
     */
    private function actionCenterDefaultStepRoleRules(): array
    {
        return [
            1 => ['allow_all_roles' => true, 'role_ids' => []],
            2 => ['allow_all_roles' => false, 'role_ids' => $this->resolveRoleIdsByKeywords(['credit officer'])],
            3 => ['allow_all_roles' => false, 'role_ids' => $this->resolveRoleIdsByKeywords(['branch manager'])],
            4 => ['allow_all_roles' => false, 'role_ids' => $this->resolveRoleIdsByKeywords(['loan approver', 'finance manager', 'managing director', 'director', 'ceo', 'admin'])],
            5 => ['allow_all_roles' => false, 'role_ids' => $this->resolveRoleIdsByKeywords(['loan approver', 'finance manager', 'managing director', 'director', 'ceo', 'admin'])],
            6 => ['allow_all_roles' => false, 'role_ids' => $this->resolveRoleIdsByKeywords(['loan approver', 'finance manager', 'managing director', 'director', 'ceo', 'admin'])],
            7 => ['allow_all_roles' => false, 'role_ids' => $this->resolveRoleIdsByKeywords(['loan approver', 'finance manager', 'managing director', 'director', 'ceo', 'admin'])],
            8 => ['allow_all_roles' => false, 'role_ids' => $this->resolveRoleIdsByKeywords(['loan approver', 'finance manager', 'managing director', 'director', 'ceo', 'admin'])],
            9 => ['allow_all_roles' => false, 'role_ids' => $this->resolveRoleIdsByKeywords(['loan approver', 'finance manager', 'managing director', 'director', 'ceo', 'admin'])],
            10 => ['allow_all_roles' => false, 'role_ids' => $this->resolveRoleIdsByKeywords(['loan approver', 'finance manager', 'managing director', 'director', 'ceo', 'admin'])],
            11 => ['allow_all_roles' => false, 'role_ids' => $this->resolveRoleIdsByKeywords(['loan approver', 'finance manager', 'managing director', 'director', 'ceo', 'admin'])],
            12 => ['allow_all_roles' => false, 'role_ids' => $this->resolveRoleIdsByKeywords(['loan approver', 'finance manager', 'managing director', 'director', 'ceo', 'admin'])],
            13 => ['allow_all_roles' => false, 'role_ids' => $this->resolveRoleIdsByKeywords(['loan approver', 'finance manager', 'managing director', 'director', 'ceo', 'admin'])],
            14 => ['allow_all_roles' => false, 'role_ids' => $this->resolveRoleIdsByKeywords(['loan approver', 'finance manager', 'managing director', 'director', 'ceo', 'admin'])],
        ];
    }

    /**
     * @param array<int, string> $keywords
     * @return array<int>
     */
    private function resolveRoleIdsByKeywords(array $keywords): array
    {
        if (count($keywords) === 0) {
            return [];
        }

        $roles = Role::query()->get(['id', 'name']);
        $ids = [];

        foreach ($roles as $role) {
            $name = strtolower(trim((string) $role->name));
            if ($name === '') {
                continue;
            }

            foreach ($keywords as $keyword) {
                if (str_contains($name, strtolower(trim((string) $keyword)))) {
                    $ids[] = (int) $role->id;
                    break;
                }
            }
        }

        return array_values(array_unique(array_filter($ids, fn ($id) => $id > 0)));
    }

    /**
     * @return array{allow_all_roles: bool, role_ids: array<int>}
     */
    private function actionCenterStepRoleRule(int $step): array
    {
        $safeStep = max(1, min(14, $step));
        $defaults = $this->actionCenterDefaultStepRoleRules();
        $fallback = $defaults[$safeStep] ?? ['allow_all_roles' => false, 'role_ids' => []];

        if (!Schema::hasTable('mf_action_center_step_roles')) {
            return $fallback;
        }

        $row = MicrofinanceActionCenterStepRole::query()
            ->where('workflow_step', $safeStep)
            ->first();

        if (!$row) {
            return $fallback;
        }

        $rawRoleIds = $row->role_ids;
        if (is_string($rawRoleIds)) {
            $decodedRoleIds = json_decode($rawRoleIds, true);
            $rawRoleIds = is_array($decodedRoleIds) ? $decodedRoleIds : [];
        }

        $roleIds = array_values(array_unique(array_filter(array_map('intval', (array) ($rawRoleIds ?? [])), fn ($id) => $id > 0)));

        return [
            'allow_all_roles' => (bool) ($row->allow_all_roles ?? false),
            'role_ids' => $roleIds,
        ];
    }

    /**
     * @return array<int>
     */
    private function resolveUserRoleIds(?object $user): array
    {
        if (!$user || !method_exists($user, 'roles')) {
            return [];
        }

        $loadedRoles = $user->relationLoaded('roles') ? $user->roles : null;
        if ($loadedRoles) {
            $loadedRoleIds = $loadedRoles
                ->pluck('id')
                ->map(fn ($id) => (int) $id)
                ->filter(fn ($id) => $id > 0)
                ->unique()
                ->values()
                ->all();

            if (count($loadedRoleIds) > 0) {
                return $loadedRoleIds;
            }
        }

        $userRoleIds = $user->roles()
            ->select('roles.id')
            ->pluck('roles.id')
            ->map(fn ($id) => (int) $id)
            ->filter(fn ($id) => $id > 0)
            ->unique()
            ->values()
            ->all();

        if (count($userRoleIds) > 0) {
            return $userRoleIds;
        }

        $fallbackRoleIds = $user->roles()->pluck('roles.id')->map(fn ($id) => (int) $id)->filter(fn ($id) => $id > 0)->unique()->values()->all();
        if (count($fallbackRoleIds) > 0) {
            return $fallbackRoleIds;
        }

        $designationName = strtolower(trim((string) optional($user->designation)->name));
        if ($designationName === '') {
            return [];
        }

        $designationRoleIds = Role::query()
            ->get(['id', 'name'])
            ->filter(function (Role $role) use ($designationName) {
                $roleName = strtolower(trim((string) $role->name));
                if ($roleName === '') {
                    return false;
                }

                return $roleName === $designationName
                    || str_contains($roleName, $designationName)
                    || str_contains($designationName, $roleName);
            })
            ->map(fn (Role $role) => (int) $role->id)
            ->filter(fn (int $id) => $id > 0)
            ->unique()
            ->values()
            ->all();

        return $designationRoleIds;
    }

    private function userHasActionCenterStepAccess(?object $user, int $step): bool
    {
        if (!$user) {
            return false;
        }

        if ($this->hasAdministrativeWorkflowOverride($user)) {
            return true;
        }

        $rule = $this->actionCenterStepRoleRule($step);
        if (!empty($rule['allow_all_roles'])) {
            return true;
        }

        $allowedRoleIds = $rule['role_ids'] ?? [];
        if (count($allowedRoleIds) === 0) {
            return false;
        }

        $userRoleIds = $this->resolveUserRoleIds($user);
        if (count($userRoleIds) === 0) {
            return false;
        }

        return count(array_intersect($allowedRoleIds, $userRoleIds)) > 0;
    }

    /**
     * @return array<int>
     */
    private function allowedActionCenterStepsForUser(?object $user): array
    {
        if (!$user) {
            return [];
        }

        if ($this->hasAdministrativeWorkflowOverride($user)) {
            return range(1, 14);
        }

        $allowed = [];
        for ($step = 1; $step <= 14; $step++) {
            if ($this->userHasActionCenterStepAccess($user, $step)) {
                $allowed[] = $step;
            }
        }

        return $allowed;
    }

    private function canCreditOfficerHandlePendingCallConfirmation(?object $user, MicrofinanceLoanRequest $loanRequest): bool
    {
        return $this->canPerformConfiguredStepAction($user, $loanRequest, 2);
    }

    private function canCreditOfficerSendBack(?object $user, MicrofinanceLoanRequest $loanRequest): bool
    {
        $currentStep = $this->resolveWorkflowStep($loanRequest);
        if ($currentStep <= 1) {
            return false;
        }

        return $this->canPerformConfiguredStepAction($user, $loanRequest, $currentStep);
    }

    private function canCreditOfficerAdvanceStepOne(?object $user, MicrofinanceLoanRequest $loanRequest): bool
    {
        if (!$user) {
            return false;
        }

        if ($this->canLoanRequesterAdvanceStepOne($user, $loanRequest)) {
            return true;
        }

        return $this->canPerformConfiguredStepAction($user, $loanRequest, 1);
    }

    private function canPerformConfiguredStepAction(?object $user, MicrofinanceLoanRequest $loanRequest, int $step): bool
    {
        if (!$user) {
            return false;
        }

        if ($this->hasAdministrativeWorkflowOverride($user)) {
            return true;
        }

        if (!$this->userHasActionCenterStepAccess($user, $step)) {
            return false;
        }

        if (!in_array((string) ($loanRequest->status ?? ''), ['requested', 'hold'], true)) {
            return false;
        }

        $viewerBranchId = $this->resolveUserBranchId($user);
        if ($viewerBranchId <= 0) {
            return false;
        }

        if ((int) ($loanRequest->branch_id ?? 0) !== $viewerBranchId) {
            return false;
        }

        return $this->resolveWorkflowStep($loanRequest) === $step;
    }

    private function resolveUserBranchId(?object $user): int
    {
        $directBranchId = (int) ($user?->branch_id ?? 0);
        if ($directBranchId > 0) {
            return $directBranchId;
        }

        $directEmployeeId = (int) ($user?->employee_id ?? 0);
        if ($directEmployeeId > 0) {
            $employeeBranchId = (int) (Employee::query()->where('id', $directEmployeeId)->value('branch_id') ?? 0);
            if ($employeeBranchId > 0) {
                return $employeeBranchId;
            }
        }

        $userId = (int) ($user?->id ?? 0);
        if ($userId > 0 && Schema::hasColumn('employees', 'user_id')) {
            $employeeByUserIdBranchId = (int) (Employee::query()->where('user_id', $userId)->orderByDesc('id')->value('branch_id') ?? 0);
            if ($employeeByUserIdBranchId > 0) {
                return $employeeByUserIdBranchId;
            }
        }

        $email = strtolower(trim((string) ($user?->email ?? '')));
        if ($email !== '') {
            $employeeByEmailBranchId = (int) (Employee::query()
                ->whereRaw('LOWER(TRIM(email)) = ?', [$email])
                ->orderByDesc('id')
                ->value('branch_id') ?? 0);
            if ($employeeByEmailBranchId > 0) {
                return $employeeByEmailBranchId;
            }
        }

        return 0;
    }

    private function canLoanRequesterAdvanceStepOne(?object $user, MicrofinanceLoanRequest $loanRequest): bool
    {
        if (!$user) {
            return false;
        }

        $userId = (int) ($user->id ?? 0);
        if ($userId <= 0) {
            return false;
        }

        if ((int) ($loanRequest->created_by ?? 0) !== $userId) {
            return false;
        }

        if (!in_array((string) ($loanRequest->status ?? ''), ['requested', 'hold'], true)) {
            return false;
        }

        return $this->resolveWorkflowStep($loanRequest) === 1;
    }

    private function hasLoanApprovalAccess(?object $user): bool
    {
        if (!$user) {
            return false;
        }

        if (method_exists($user, 'isSystemAdmin') && $user->isSystemAdmin()) {
            return true;
        }

        $allowedKeywords = ['loan approver', 'finance manager', 'branch manager', 'managing director', 'ceo', 'director', 'business owner', 'admin', 'super admin'];

        $designationName = strtolower((string) optional($user->designation)->name);
        foreach ($allowedKeywords as $keyword) {
            if ($designationName !== '' && str_contains($designationName, $keyword)) {
                return true;
            }
        }

        if (!method_exists($user, 'roles')) {
            return false;
        }

        $roleNames = $user->roles()->pluck('name')->map(function ($name) {
            return strtolower((string) $name);
        });

        foreach ($roleNames as $roleName) {
            foreach ($allowedKeywords as $keyword) {
                if ($roleName !== '' && str_contains($roleName, $keyword)) {
                    return true;
                }
            }
        }

        return false;
    }

    private function hasDirectGrantAccess(?object $user): bool
    {
        if (!$user) {
            return false;
        }

        if (method_exists($user, 'isSystemAdmin') && $user->isSystemAdmin()) {
            return true;
        }

        $keywords = [
            'level 1 senior management',
            'level 1 - senior management',
            'board ownership',
            'chairman',
            'chairperson',
            'vice chairman',
            'non executive director',
            'executive director',
            'board director',
            'super admin',
            'superadmin',
        ];

        $designation = strtolower(trim((string) optional($user->designation)->name));
        foreach ($keywords as $keyword) {
            if ($designation !== '' && str_contains($designation, $keyword)) {
                return true;
            }
        }

        if (!method_exists($user, 'roles')) {
            return false;
        }

        foreach ($user->roles()->pluck('name') as $roleName) {
            $normalized = strtolower(trim((string) $roleName));
            if ($normalized === '') {
                continue;
            }

            foreach ($keywords as $keyword) {
                if (str_contains($normalized, $keyword)) {
                    return true;
                }
            }
        }

        return false;
    }

    private function hasSpecialLoanRequestPermission(?object $user): bool
    {
        if ($this->hasLoanApprovalAccess($user)) {
            return true;
        }

        if (!$user) {
            return false;
        }

        $designationName = strtolower(trim((string) optional($user->designation)->name));
        if ($designationName !== '' && str_contains($designationName, 'special permission')) {
            return true;
        }

        if (!method_exists($user, 'roles')) {
            return false;
        }

        foreach ($user->roles()->pluck('name') as $roleName) {
            $normalized = strtolower(trim((string) $roleName));
            if ($normalized !== '' && str_contains($normalized, 'special permission')) {
                return true;
            }
        }

        return false;
    }

    private function hasProfileValue(mixed $value): bool
    {
        if ($value === null) {
            return false;
        }

        if (is_string($value)) {
            return trim($value) !== '';
        }

        if (is_numeric($value)) {
            return true;
        }

        if (is_bool($value)) {
            return true;
        }

        if (is_array($value)) {
            return count($value) > 0;
        }

        return !empty($value);
    }

    private function calculateCustomerProfileCompletionScore(Customer $customer): int
    {
        $details = is_array($customer->additional_details) ? $customer->additional_details : [];
        $identity = is_array($details['identity'] ?? null) ? $details['identity'] : [];
        $contact = is_array($details['contact'] ?? null) ? $details['contact'] : [];
        $residence = is_array($details['residence'] ?? null) ? $details['residence'] : [];
        $employment = is_array($details['employment'] ?? null) ? $details['employment'] : [];
        $family = is_array($details['family_information'] ?? null) ? $details['family_information'] : [];
        $banking = is_array($details['banking_relationships'] ?? null) ? $details['banking_relationships'] : [];
        $risk = is_array($details['risk_assessment'] ?? null) ? $details['risk_assessment'] : [];
        $residenceEnvironment = is_array($details['residence_environment'] ?? null) ? $details['residence_environment'] : [];
        $relationals = is_array($family['relationals'] ?? null) ? $family['relationals'] : [];

        $fullName = trim(((string) ($customer->first_name ?? '')) . ' ' . ((string) ($customer->last_name ?? '')));

        $checks = [
            $this->hasProfileValue($customer->customer_code),
            $this->hasProfileValue($identity['full_name_with_initials'] ?? null) || $this->hasProfileValue($fullName),
            $this->hasProfileValue($customer->phone),
            $this->hasProfileValue($customer->nic_passport) || $this->hasProfileValue($customer->old_nic),
            $this->hasProfileValue($customer->current_address) || $this->hasProfileValue($customer->permanent_address) || $this->hasProfileValue($residence['current_address'] ?? null),
            $this->hasProfileValue($contact['second_mobile'] ?? null),
            $this->hasProfileValue($contact['office_phone'] ?? null),
            $this->hasProfileValue($contact['whatsapp_number'] ?? null),
            $this->hasProfileValue($contact['emergency_contact'] ?? null),
            $this->hasProfileValue($contact['preferred_communication_method'] ?? null),
            $this->hasProfileValue($employment['employment_type'] ?? null),
            $this->hasProfileValue($employment['employer_name'] ?? null),
            $this->hasProfileValue($employment['monthly_salary'] ?? null),
            count($relationals) > 0,
            $this->hasProfileValue($banking['primary_bank_name'] ?? null),
            $this->hasProfileValue($risk['total_score'] ?? null),
            ((int) ($residenceEnvironment['images_count'] ?? 0)) > 0,
        ];

        $completed = count(array_filter($checks, fn ($value) => $value));
        return (int) round(($completed / max(count($checks), 1)) * 100);
    }

    private function calculateCustomerDocumentCompletionScore(Customer $customer): int
    {
        $details = is_array($customer->additional_details) ? $customer->additional_details : [];
        $employment = is_array($details['employment'] ?? null) ? $details['employment'] : [];
        $business = is_array($details['business_information'] ?? null) ? $details['business_information'] : [];
        $residenceEnvironment = is_array($details['residence_environment'] ?? null) ? $details['residence_environment'] : [];

        $checks = [
            ((int) ($employment['paysheet_files_count'] ?? 0)) > 0,
            ((int) ($employment['bank_statement_files_count'] ?? 0)) > 0,
            ((int) ($employment['epf_report_files_count'] ?? 0)) > 0,
            ((int) ($employment['tax_return_files_count'] ?? 0)) > 0,
            ((int) ($business['business_documents_count'] ?? 0)) > 0,
            ((int) ($residenceEnvironment['images_count'] ?? 0)) > 0,
        ];

        $completed = count(array_filter($checks, fn ($value) => $value));
        return (int) round(($completed / max(count($checks), 1)) * 100);
    }

    private function hasReleasedLoanActionAccess(?object $user): bool
    {
        if (!$user) {
            return false;
        }

        if (method_exists($user, 'isSystemAdmin') && $user->isSystemAdmin()) {
            return true;
        }

        $allowedKeywords = ['finance manager', 'branch manager', 'managing director', 'admin'];

        $designationName = strtolower((string) optional($user->designation)->name);
        foreach ($allowedKeywords as $keyword) {
            if ($designationName !== '' && str_contains($designationName, $keyword)) {
                return true;
            }
        }

        if (!method_exists($user, 'roles')) {
            return false;
        }

        $roleNames = $user->roles()->pluck('name')->map(function ($name) {
            return strtolower((string) $name);
        });

        foreach ($roleNames as $roleName) {
            foreach ($allowedKeywords as $keyword) {
                if ($roleName !== '' && str_contains($roleName, $keyword)) {
                    return true;
                }
            }
        }

        return false;
    }

    private function canEditLoanRequest(?object $user, MicrofinanceLoanRequest $loanRequest): bool
    {
        return $user !== null
            && method_exists($user, 'isSystemAdmin')
            && $user->isSystemAdmin();
    }

    private function canRemoveLoan(?object $user): bool
    {
        return $user !== null
            && method_exists($user, 'isSystemAdmin')
            && $user->isSystemAdmin();
    }

    private function isAdminUser(?object $user): bool
    {
        if (!$user) {
            return false;
        }

        if (method_exists($user, 'isSystemAdmin') && $user->isSystemAdmin()) {
            return true;
        }

        $designationName = strtolower(trim((string) optional($user->designation)->name));
        if ($designationName !== '' && str_contains($designationName, 'admin')) {
            return true;
        }

        if (!method_exists($user, 'roles')) {
            return false;
        }

        foreach ($user->roles()->pluck('name') as $roleName) {
            $normalized = strtolower(trim((string) $roleName));
            if ($normalized !== '' && str_contains($normalized, 'admin')) {
                return true;
            }
        }

        return false;
    }

    private function scopedBranchId(Request $request): ?int
    {
        if ($this->isAdminUser($request->user())) {
            return null;
        }

        $branchId = $this->resolveUserBranchId($request->user());
        return $branchId > 0 ? $branchId : null;
    }

    /**
     * @return array<int, string>
     */
    private function resolveViewerFieldOfficerKeys(?object $user): array
    {
        if (!$user) {
            return [];
        }

        $keys = [];

        $userName = trim((string) ($user->name ?? ''));
        if ($userName !== '') {
            $keys[] = mb_strtolower($userName);
        }

        $employeeId = (int) ($user->employee_id ?? 0);
        if ($employeeId > 0) {
            $employee = Employee::query()->find($employeeId);
            if ($employee) {
                $fullName = trim((string) (($employee->first_name ?? '') . ' ' . ($employee->last_name ?? '')));
                if ($fullName !== '') {
                    $keys[] = mb_strtolower($fullName);
                }

                $employeeCode = trim((string) ($employee->employee_code ?? ''));
                if ($employeeCode !== '') {
                    $keys[] = mb_strtolower($employeeCode);
                }
            }
        }

        $keys = array_values(array_unique(array_filter($keys, static fn ($value) => $value !== '')));
        return $keys;
    }

    public function index(Request $request)
    {
        $status = $request->get('status');
        $branchId = (int)$request->get('branch_id', 0);
        $fieldOfficer = trim((string)$request->get('field_officer', ''));
        $collectionPreview = filter_var($request->get('collection_preview', false), FILTER_VALIDATE_BOOLEAN);
        $dashboardSummary = filter_var($request->get('dashboard_summary', false), FILTER_VALIDATE_BOOLEAN);
        $compact = filter_var($request->get('compact', false), FILTER_VALIDATE_BOOLEAN);
        $limit = (int) $request->get('limit', 0);
        if ($limit < 0) {
            $limit = 0;
        }
        if ($limit > 5000) {
            $limit = 5000;
        }
        $viewer = $request->user();
        $viewerUserId = (int) ($viewer?->id ?? 0);
        $viewerBranchId = $this->resolveUserBranchId($viewer);

        $statusValuesForKey = [];
        if ($status) {
            if (is_array($status)) {
                foreach ($status as $rawStatus) {
                    $normalized = strtolower(trim((string) $rawStatus));
                    if ($normalized !== '') {
                        $statusValuesForKey[] = $normalized;
                    }
                }
            } else {
                foreach (explode(',', (string) $status) as $rawStatus) {
                    $normalized = strtolower(trim((string) $rawStatus));
                    if ($normalized !== '') {
                        $statusValuesForKey[] = $normalized;
                    }
                }
            }
        }
        $statusValuesForKey = array_values(array_unique($statusValuesForKey));
        sort($statusValuesForKey);

        $cacheKey = implode(':', [
            'mf_loan_requests',
            'index',
            'user_' . $viewerUserId,
            'viewer_branch_' . max($viewerBranchId, 0),
            'status_' . (count($statusValuesForKey) > 0 ? implode(',', $statusValuesForKey) : 'all'),
            'branch_filter_' . max($branchId, 0),
            'field_officer_' . md5(mb_strtolower($fieldOfficer)),
            'dashboard_summary_' . ($dashboardSummary ? '1' : '0'),
            'compact_' . ($compact ? '1' : '0'),
            'limit_' . ($limit > 0 ? $limit : 'all'),
        ]);

        $buildPayload = function () use ($compact, $viewer, $status, $request, $branchId, $fieldOfficer, $limit, $collectionPreview, $dashboardSummary) {
            $relations = [
                'branch:id,name',
                'approvalEmployee:id,first_name,last_name',
                'createdBy:id,name,email,employee_id,branch_id',
                'createdBy.employee:id,first_name,last_name,employee_code,branch_id',
                'route:id,name,code',
                'loanProduct',
                'center:id,name,code,meeting_day',
                'group:id,name,code',
            ];

            if (!$compact) {
                $relations[] = 'guarantors';
                $relations[] = 'documents';
            }

            $query = MicrofinanceLoanRequest::with($relations)
                ->withMax('collections as last_pay_date', 'collection_date')
                ->withSum('collections as total_paid_amount', 'collected_amount')
                ->orderBy('id', 'desc');

            if ($status) {
                $statusValues = [];

                if (is_array($status)) {
                    foreach ($status as $rawStatus) {
                        $normalized = strtolower(trim((string) $rawStatus));
                        if ($normalized !== '') {
                            $statusValues[] = $normalized;
                        }
                    }
                } else {
                    $parts = explode(',', (string) $status);
                    foreach ($parts as $rawStatus) {
                        $normalized = strtolower(trim((string) $rawStatus));
                        if ($normalized !== '') {
                            $statusValues[] = $normalized;
                        }
                    }
                }

                $statusValues = array_values(array_unique($statusValues));

                if (count($statusValues) === 1) {
                    $query->where('status', $statusValues[0]);
                } elseif (count($statusValues) > 1) {
                    $query->whereIn('status', $statusValues);
                }
            }

            $collectionPreviewForApproved = false;
            if ($collectionPreview) {
                $requestedStatuses = [];

                if (is_array($status)) {
                    foreach ($status as $rawStatus) {
                        $normalized = strtolower(trim((string) $rawStatus));
                        if ($normalized !== '') {
                            $requestedStatuses[] = $normalized;
                        }
                    }
                } else {
                    foreach (explode(',', (string) $status) as $rawStatus) {
                        $normalized = strtolower(trim((string) $rawStatus));
                        if ($normalized !== '') {
                            $requestedStatuses[] = $normalized;
                        }
                    }
                }

                $requestedStatuses = array_values(array_unique($requestedStatuses));

                $collectionPreviewAllowedStatuses = ['approved', 'released'];
                $collectionPreviewForApproved = count($requestedStatuses) > 0;

                foreach ($requestedStatuses as $requestedStatus) {
                    if (!in_array($requestedStatus, $collectionPreviewAllowedStatuses, true)) {
                        $collectionPreviewForApproved = false;
                        break;
                    }
                }
            }

            if (!$collectionPreviewForApproved && !$dashboardSummary) {
                $scopedBranchId = $this->scopedBranchId($request);
                if ($scopedBranchId !== null) {
                    $query->where('branch_id', $scopedBranchId);
                } elseif ($branchId > 0) {
                    $query->where('branch_id', $branchId);
                }
            } elseif ($dashboardSummary && $branchId > 0) {
                // In global dashboard-summary mode, keep optional explicit branch filter.
                $query->where('branch_id', $branchId);
            }

            if ($fieldOfficer !== '') {
                $query->whereRaw('LOWER(TRIM(field_officer)) = ?', [mb_strtolower($fieldOfficer)]);
            }

            if (!$this->isAdminUser($viewer) && !$collectionPreviewForApproved && !$dashboardSummary) {
                $viewerUserId = (int) ($viewer?->id ?? 0);
                $viewerEmployeeId = (int) ($viewer?->employee_id ?? 0);
                $viewerBranchId = $this->resolveUserBranchId($viewer);
                $viewerFieldOfficerKeys = $this->resolveViewerFieldOfficerKeys($viewer);
                $allowedBranchSteps = $this->allowedActionCenterStepsForUser($viewer);
                $hasBranchWorkflowScope = $viewerBranchId > 0 && count($allowedBranchSteps) > 0;

                if ($viewerUserId <= 0 && $viewerEmployeeId <= 0) {
                    if (!$hasBranchWorkflowScope) {
                        $query->whereRaw('1 = 0');
                    }
                }

                $query->where(function ($scope) use ($viewerUserId, $viewerEmployeeId, $viewerBranchId, $allowedBranchSteps, $hasBranchWorkflowScope, $viewerFieldOfficerKeys) {
                    if ($viewerUserId > 0) {
                        $scope->orWhere('created_by', $viewerUserId);
                    }

                    if ($viewerEmployeeId > 0) {
                        $scope->orWhere('approval_employee_id', $viewerEmployeeId);
                    }

                    if (!empty($viewerFieldOfficerKeys)) {
                        $scope->orWhereIn(DB::raw('LOWER(TRIM(field_officer))'), $viewerFieldOfficerKeys);
                    }

                    if ($hasBranchWorkflowScope) {
                        $scope->orWhere(function ($branchScope) use ($viewerBranchId, $allowedBranchSteps) {
                            $branchScope->where('branch_id', $viewerBranchId);

                            if (count($allowedBranchSteps) > 0) {
                                $branchScope->whereIn('workflow_step', $allowedBranchSteps);
                            }
                        });
                    }
                });
            }

            if ($limit > 0) {
                $query->limit($limit);
            }

            $loans = $query->get();

            // Fallback daily accrual to keep direct-loan arrears current even if scheduler is delayed.
            $this->applyAutomaticArrearsAccrual($loans);

            // Same rule lookup as saving a payment (LoanCollectionController), so preview = amount charged.
            // No matching active rule = no penalty; the loan's own penalty_rate is not used.
            $penaltyRules = new PenaltyRuleResolver();

            $loans->each(function ($loan) use ($penaltyRules): void {
                $rawScheme = trim((string) ($loan->penalty_scheme ?? ''));
                $rule = $penaltyRules->resolve($rawScheme);
                $scheme = (string) $rule['scheme'];
                $valueMode = (string) $rule['value_mode'];
                $amountOrRate = (float) $rule['amount_or_rate'];
                $penaltyBase = (string) $rule['penalty_base'];

                $loan->penalty_scheme = $rawScheme !== '' ? $rawScheme : $scheme;
                $loan->penalty_scheme_type = $scheme;
                $loan->penalty_value_mode = $valueMode;
                $loan->penalty_amount_or_rate = $amountOrRate;
                $loan->penalty_rule_found = (bool) $rule['rule_found'];
                $loan->penalty_rule_source = (string) $rule['source'];
                $loan->penalty_rule_name = (string) $rule['rule_name'];
                $loan->penalty_base = $penaltyBase;

                $penaltyLapseDays = 0;
                $penaltyPreviewAmount = 0.0;
                $dueDateRaw = trim((string) ($loan->due_date ?? ''));
                $installmentAmount = max((float) ($loan->installment_amount ?? 0), 0);
                $arrearsBalance = max((float) ($loan->arrears_balance ?? 0), 0);
                $loanAmount = max((float) ($loan->loan_amount ?? 0), 0);
                $graceDays = max((int) ($loan->penalty_grace_days ?? 2), 0);
                $baseAmount = match ($penaltyBase) {
                    'arrears_amount' => $arrearsBalance,
                    'loan_amount' => $loanAmount,
                    default => $installmentAmount,
                };

                if ($dueDateRaw !== '') { // late days always shown; amount is 0 when the rate is 0
                    try {
                        // Same method as the penalty actually charged when a payment is saved
                        // (LoanCollectionController::calculatePenaltyByScheme): late days counted
                        // from the loan's current due_date, so preview = amount charged.
                        $effectiveDueDate = (new \DateTimeImmutable(substr($dueDateRaw, 0, 10)))->setTime(0, 0, 0);

                        $today = new \DateTimeImmutable(
                            (new \DateTimeImmutable('now', new \DateTimeZone((string) config('app.business_timezone', 'Asia/Colombo'))))->format('Y-m-d')
                        );
                        $dayDiff = (int) $effectiveDueDate->diff($today)->format('%r%a');

                        if ($dayDiff > $graceDays) {
                            $penaltyLapseDays = $dayDiff - $graceDays;

                            if ($scheme === 'one_time') {
                                $penaltyPreviewAmount = $valueMode === 'percentage'
                                    ? ($baseAmount * $amountOrRate) / 100
                                    : $amountOrRate;
                            } elseif ($scheme === 'monthly_percentage') {
                                $lateMonths = $penaltyLapseDays / 30;
                                $penaltyPreviewAmount = $valueMode === 'percentage'
                                    ? ($baseAmount * $amountOrRate * $lateMonths) / 100
                                    : ($amountOrRate * $lateMonths);
                            } elseif ($scheme === 'fixed_weekly' || $scheme === 'weekly_percentage') {
                                $lateWeeks = $penaltyLapseDays / 7;
                                $penaltyPreviewAmount = $valueMode === 'percentage'
                                    ? ($baseAmount * $amountOrRate * $lateWeeks) / 100
                                    : ($amountOrRate * $lateWeeks);
                            } else {
                                $penaltyPreviewAmount = $valueMode === 'percentage'
                                    ? ($baseAmount * $amountOrRate * $penaltyLapseDays) / 100
                                    : ($amountOrRate * $penaltyLapseDays);
                            }
                        }
                    } catch (\Throwable) {
                        $penaltyLapseDays = 0;
                        $penaltyPreviewAmount = 0.0;
                    }
                }

                $loan->penalty_lapse_days = max($penaltyLapseDays, 0);
                $loan->penalty_preview_amount = round(max($penaltyPreviewAmount, 0), 2);
            });

            if (!$compact) {
                $loans->each(function (MicrofinanceLoanRequest $loan) use ($viewer) {
                    $currentStep = $this->resolveWorkflowStep($loan);
                    $canConfiguredStepAction = $this->canPerformConfiguredStepAction($viewer, $loan, $currentStep);
                    $canRequesterAdvance = $this->canLoanRequesterAdvanceStepOne($viewer, $loan);
                    $canCreditOfficerMarkCalled = $this->canCreditOfficerHandlePendingCallConfirmation($viewer, $loan);
                    $canCreditOfficerSendBack = $this->canCreditOfficerSendBack($viewer, $loan);
                    $loan->setAttribute('can_advance_workflow', $canConfiguredStepAction || $canRequesterAdvance);
                    $loan->setAttribute('can_send_back_workflow', $canCreditOfficerSendBack);
                    $loan->setAttribute('can_mark_called_workflow', $canCreditOfficerMarkCalled);
                });

                $this->attachCustomerPhotoUrls($loans);
            }

            return $loans->toArray();
        };

        $shouldCache = $compact;
        if (!$shouldCache) {
            return response()->json($buildPayload());
        }

        try {
            $payload = Cache::remember($cacheKey, now()->addSeconds(self::INDEX_CACHE_TTL_SECONDS), $buildPayload);
        } catch (\Throwable) {
            $payload = $buildPayload();
        }

        return response()->json($payload);
    }

    private function attachCustomerPhotoUrls($loans): void
    {
        if ($loans->isEmpty()) {
            return;
        }

        $customerCodes = $loans
            ->map(fn ($loan) => strtoupper(trim((string) $loan->customer_no)))
            ->filter()
            ->unique()
            ->values();

        $nics = $loans
            ->map(fn ($loan) => trim((string) $loan->nic))
            ->filter()
            ->unique()
            ->values();

        $customersByReference = collect();
        if ($customerCodes->isNotEmpty()) {
            $customersByCode = Customer::query()
                ->whereIn(DB::raw('UPPER(customer_code)'), $customerCodes->all())
                ->whereNotNull('photo_path')
                ->orderByDesc('id')
                ->get()
                ->unique(fn (Customer $customer) => strtoupper((string) $customer->customer_code))
                ->keyBy(fn (Customer $customer) => strtoupper((string) $customer->customer_code));

            $customersByReference = $customersByReference->merge($customersByCode);

            $accounts = SavingsAccount::query()
                ->with(['customer:id,customer_code,photo_path'])
                ->where('account_type', 'investment')
                ->whereIn(DB::raw('UPPER(account_number)'), $customerCodes->all())
                ->get();

            foreach ($accounts as $account) {
                $customer = $account->customer;
                if (!$customer || empty($customer->photo_path)) {
                    continue;
                }

                $accountNumber = strtoupper(trim((string) ($account->account_number ?? '')));
                if ($accountNumber !== '') {
                    $customersByReference->put($accountNumber, $customer);
                }
            }
        }

        $customersByNic = collect();
        if ($nics->isNotEmpty()) {
            $customersByNic = Customer::query()
                ->whereIn('nic_passport', $nics->all())
                ->whereNotNull('photo_path')
                ->orderByDesc('id')
                ->get()
                ->unique('nic_passport')
                ->keyBy('nic_passport');
        }

        foreach ($loans as $loan) {
            $loan->setAttribute(
                'customer_photo_url',
                $this->resolveLoanCustomerPhotoUrl($loan, $customersByReference, $customersByNic)
            );
        }
    }

    private function resolveLoanCustomerPhotoUrl(
        MicrofinanceLoanRequest $loan,
        $customersByReference,
        $customersByNic
    ): ?string {
        foreach ($loan->documents as $document) {
            if (stripos((string) $document->document_type, 'customer photo') === false) {
                continue;
            }

            if (!$document->file_path) {
                continue;
            }

            return $document->file_url;
        }

        $customerReference = strtoupper(trim((string) $loan->customer_no));
        if ($customerReference !== '' && $customersByReference->has($customerReference)) {
            return $customersByReference->get($customerReference)?->photo_url;
        }

        $nic = trim((string) $loan->nic);
        if ($nic !== '' && $customersByNic->has($nic)) {
            return $customersByNic->get($nic)?->photo_url;
        }

        return null;
    }

    /**
     * Read-only timeline of one loan: installments falling due and payments, with the running
     * arrears balance and loan balance (like the Finance / Mortgage Payment History pop-ups).
     *
     * Same rule as the night job and the Arrears checker (App\Services\Arrears\ArrearsChecker):
     * - Schedule = LoanScheduleCalendar::loanDueDates (holidays skipped, center meeting day).
     * - An installment counts once its date + grace days has passed, or a payment was made on/after its date.
     * - Arrears = installments counted - collected (negative = paid ahead), never more than still owed;
     *   once all installments count, the whole amount still owed is arrears.
     * - Loan balance = refundable - collected (penalties included) - early settlement discount.
     * Nothing is saved. The stored arrears_balance is returned too (staff may have adjusted it).
     */
    public function paymentTimeline(Request $request, MicrofinanceLoanRequest $loanRequest)
    {
        $scopedBranchId = $this->scopedBranchId($request);
        if ($scopedBranchId !== null && (int) ($loanRequest->branch_id ?? 0) !== (int) $scopedBranchId) {
            return response()->json(['message' => 'Loan request not found for current branch scope.'], 404);
        }

        $loanRequest->loadMissing('center:id,meeting_day');
        $tz = (string) config('app.business_timezone', 'Asia/Colombo');
        $today = new \DateTimeImmutable(now($tz)->toDateString());

        $refundable = round((float) ($loanRequest->refundable_amount ?? 0), 2);
        $installment = round((float) ($loanRequest->installment_amount ?? 0), 2);
        $terms = max((int) ($loanRequest->terms_count ?? 1), 1);
        $refundOption = (string) ($loanRequest->refund_option ?: 'month');
        $grace = max((int) ($loanRequest->penalty_grace_days ?? 2), 0);
        $endDate = $loanRequest->loan_end_date ? substr((string) $loanRequest->loan_end_date, 0, 10) : null;
        $schedule = (new LoanScheduleCalendar())->loanDueDates($endDate, $refundOption, $terms, $loanRequest->center?->meeting_day) ?? [];
        $isReleased = (string) $loanRequest->status === 'released';

        $collections = \App\Models\MicrofinanceLoanCollection::query()
            ->where('mf_loan_request_id', $loanRequest->id)
            ->orderBy('collection_date')
            ->orderBy('id')
            ->get(['id', 'collection_date', 'collected_amount', 'capital_amount', 'interest_amount', 'penalty_amount', 'settlement_discount_amount', 'payment_type', 'payment_reference']);

        // Payment posting counts every installment due on or before the payment date (up to the end date).
        $paidCap = null;
        foreach ($collections as $collection) {
            if ((float) $collection->collected_amount > 0) {
                $paidCap = new \DateTimeImmutable(substr((string) $collection->collection_date, 0, 10));
            }
        }
        if ($paidCap && $endDate && new \DateTimeImmutable($endDate) < $paidCap) {
            $paidCap = new \DateTimeImmutable($endDate);
        }

        $events = [];
        $nextDue = null;
        foreach ($schedule as $index => $date) {
            if ($date->modify('+' . $grace . ' days') <= $today || ($paidCap && $date <= $paidCap)) {
                $events[] = ['kind' => 'due', 'date' => $date->format('Y-m-d'), 'order' => 0, 'id' => $index + 1];
            } else {
                $nextDue = $nextDue ?? ['installment_no' => $index + 1, 'date' => $date->format('Y-m-d'), 'amount' => $installment];
            }
        }
        foreach ($collections as $collection) {
            $events[] = ['kind' => 'payment', 'date' => substr((string) $collection->collection_date, 0, 10), 'order' => 1, 'id' => (int) $collection->id, 'row' => $collection];
        }
        // Same day: the installment falls due first, then the payment of that day pays it.
        usort($events, static fn ($a, $b) => [$a['date'], $a['order'], $a['id']] <=> [$b['date'], $b['order'], $b['id']]);

        $dueCount = 0;
        $paid = 0.0;
        $discount = 0.0;
        $arrears = 0.0;
        $lines = [];
        foreach ($events as $event) {
            $previous = $arrears;
            if ($event['kind'] === 'due') {
                $dueCount++;
            } else {
                $paid = round($paid + (float) $event['row']->collected_amount, 2);
                $discount = round($discount + (float) ($event['row']->settlement_discount_amount ?? 0), 2);
            }
            $balance = round(max($refundable - $paid - $discount, 0), 2);
            $arrears = $dueCount >= $terms
                ? $balance
                : round(min($dueCount * $installment - $paid, $balance), 2);

            $line = [
                'key' => $event['kind'] . '-' . $event['id'],
                'kind' => $event['kind'],
                'date' => $event['date'],
                'installment_no' => $event['kind'] === 'due' ? $event['id'] : null,
                'installment_amount' => $event['kind'] === 'due' ? $installment : null,
                // Only the part that becomes arrears: money paid ahead covers a new installment first.
                'arrears_added' => $event['kind'] === 'due' ? round(max(max($arrears, 0) - max($previous, 0), 0), 2) : null,
                'arrears_balance' => $arrears,
                'balance' => $balance,
                'status' => null,
                'late_days' => null,
            ];
            if ($event['kind'] === 'payment') {
                $row = $event['row'];
                $line['collection_id'] = (int) $row->id;
                $line['paid'] = round((float) $row->collected_amount, 2);
                $line['capital'] = round((float) ($row->capital_amount ?? 0), 2);
                $line['interest'] = round((float) ($row->interest_amount ?? 0), 2);
                $line['penalty'] = round((float) ($row->penalty_amount ?? 0), 2);
                $line['discount'] = round((float) ($row->settlement_discount_amount ?? 0), 2);
                $line['payment_type'] = $row->payment_type;
                $line['reference'] = $row->payment_reference;
            }
            $lines[] = $line;
        }

        // Which installments are still unpaid today: the arrears now belong to the latest due installments.
        $stillUnpaid = $isReleased ? 0.0 : max($arrears, 0);
        for ($i = count($lines) - 1; $i >= 0; $i--) {
            if ($lines[$i]['kind'] !== 'due') {
                continue;
            }
            $unpaidPart = round(min($installment, $stillUnpaid), 2);
            if ($unpaidPart > 0.009) {
                $lines[$i]['status'] = 'not_paid';
                $lines[$i]['unpaid_amount'] = $unpaidPart;
                $lines[$i]['late_days'] = (int) (new \DateTimeImmutable($lines[$i]['date']))->diff($today)->days;
                $stillUnpaid = round($stillUnpaid - $unpaidPart, 2);
            } elseif ($lines[$i]['arrears_added'] <= 0.009) {
                $lines[$i]['status'] = 'covered';
            } else {
                $lines[$i]['status'] = 'paid_later';
            }
        }

        return response()->json([
            'data' => [
                'loan' => [
                    'id' => (int) $loanRequest->id,
                    'loan_code' => $loanRequest->loan_code,
                    'status' => $loanRequest->status,
                    'refund_option' => $refundOption,
                    'installment_amount' => $installment,
                    'terms_count' => $terms,
                    'loan_end_date' => $endDate,
                ],
                'as_of' => $today->format('Y-m-d'),
                'grace_days' => $grace,
                'schedule_found' => $schedule !== [],
                'refundable' => $refundable,
                'total_paid' => $paid,
                'settlement_discount' => $discount,
                'installments_due' => $dueCount,
                'installments_total' => $terms,
                'balance_now' => $isReleased ? 0.0 : round(max($refundable - $paid - $discount, 0), 2),
                'arrears_now' => $isReleased ? 0.0 : $arrears,
                'stored_arrears' => round((float) ($loanRequest->arrears_balance ?? 0), 2),
                'next_due' => $isReleased ? null : $nextDue,
                'schedule_end_date' => $schedule !== [] ? end($schedule)->format('Y-m-d') : null,
                'lines' => $lines,
            ],
        ]);
    }

    public function customerProfile(Request $request, MicrofinanceLoanRequest $loanRequest)
    {
        $scopedBranchId = $this->scopedBranchId($request);
        if ($scopedBranchId !== null && (int) ($loanRequest->branch_id ?? 0) !== (int) $scopedBranchId) {
            return response()->json([
                'message' => 'Loan request not found for current branch scope.'
            ], 404);
        }

        $customerCode = strtoupper(trim((string) ($loanRequest->customer_no ?? '')));
        $loanNic = strtoupper(trim((string) ($loanRequest->nic ?? '')));

        $customerQuery = Customer::query()->with(['documents' => function ($query) {
            $query->latest();
        }]);

        if ($customerCode !== '' && $loanNic !== '') {
            $customerQuery->where(function ($query) use ($customerCode, $loanNic) {
                $query->whereRaw('UPPER(customer_code) = ?', [$customerCode])
                    ->orWhereHas('savingsAccounts', function ($accountQuery) use ($customerCode) {
                        $accountQuery->where('account_type', 'investment')
                            ->whereRaw('UPPER(account_number) = ?', [$customerCode]);
                    })
                    ->orWhereRaw('UPPER(nic_passport) = ?', [$loanNic])
                    ->orWhereRaw('UPPER(old_nic) = ?', [$loanNic]);
            });
        } elseif ($customerCode !== '') {
            $customerQuery->where(function ($query) use ($customerCode) {
                $query->whereRaw('UPPER(customer_code) = ?', [$customerCode])
                    ->orWhereHas('savingsAccounts', function ($accountQuery) use ($customerCode) {
                        $accountQuery->where('account_type', 'investment')
                            ->whereRaw('UPPER(account_number) = ?', [$customerCode]);
                    });
            });
        } elseif ($loanNic !== '') {
            $customerQuery->where(function ($query) use ($loanNic) {
                $query->whereRaw('UPPER(nic_passport) = ?', [$loanNic])
                    ->orWhereRaw('UPPER(old_nic) = ?', [$loanNic]);
            });
        } else {
            return response()->json([
                'found' => false,
                'message' => 'Customer reference not available in this loan request.',
                'customer' => null,
                'customer_documents' => [],
            ]);
        }

        $customer = $customerQuery->orderByDesc('id')->first();
        if (!$customer) {
            return response()->json([
                'found' => false,
                'message' => 'Customer record not found for this loan request.',
                'customer' => null,
                'customer_documents' => [],
            ]);
        }

        $customerDocuments = $customer->documents->map(function ($document) {
            $rawPath = (string) ($document->file_path ?? '');
            $normalizedPath = ltrim(preg_replace('/^public\//', '', $rawPath) ?? $rawPath, '/');
            $fileUrl = $normalizedPath !== '' ? asset('storage/' . $normalizedPath) : null;

            return [
                'id' => (int) $document->id,
                'document_type' => (string) ($document->document_type ?? ''),
                'file_path' => $rawPath,
                'original_name' => (string) ($document->original_name ?? ''),
                'file_url' => $fileUrl,
                'uploaded_by' => (int) ($document->uploaded_by ?? 0),
                'created_at' => optional($document->created_at)?->toISOString(),
            ];
        })->values();

        $customerPayload = $customer->toArray();
        $customerPayload['photo_url'] = $customer->photo_url;

        return response()->json([
            'found' => true,
            'customer' => $customerPayload,
            'customer_documents' => $customerDocuments,
        ]);
    }

    public function meta(Request $request)
    {
        $scope = $request->get('loan_scope', 'center_loan');
        $routeId = (int)$request->get('mf_route_id');
        $centerId = (int)$request->get('mf_center_id');

        if (!in_array($scope, ['route_loan', 'center_loan', 'direct_loan'], true)) {
            return response()->json(['message' => 'Invalid loan scope.'], 422);
        }

        if ($scope === 'route_loan' && !$routeId) {
            return response()->json([
                'customer_no' => null,
                'registered_customer_count' => 0,
                'issued_loan_count' => 0,
            ]);
        }

        if ($scope === 'center_loan' && (!$routeId || !$centerId)) {
            return response()->json([
                'customer_no' => null,
                'registered_customer_count' => 0,
                'issued_loan_count' => 0,
            ]);
        }

        $query = MicrofinanceLoanRequest::query()->where('loan_scope', $scope);
        $codePrefix = 'DL';

        $scopedBranchId = $this->scopedBranchId($request);
        if ($scopedBranchId !== null) {
            $query->where('branch_id', $scopedBranchId);
        }

        if ($scope === 'route_loan') {
            $route = MicrofinanceRoute::find($routeId);
            if (!$route) {
                return response()->json(['message' => 'Invalid route.'], 422);
            }

            $query->where('mf_route_id', $routeId);
            $codePrefix = sprintf('RL-%s', strtoupper($route->code));
        }

        if ($scope === 'center_loan') {
            $route = MicrofinanceRoute::find($routeId);
            $center = MicrofinanceCenter::find($centerId);

            if (!$route || !$center) {
                return response()->json(['message' => 'Invalid route or center.'], 422);
            }

            $query->where('mf_route_id', $routeId)
                ->where('mf_center_id', $centerId);

            $codePrefix = sprintf('CL-%s-%s', strtoupper($route->code), strtoupper($center->code));
        }

        $loanCount = (clone $query)->count();
        $issuedLoanCount = (clone $query)->where('status', 'released')->count();

        // Use the highest sequence already issued for this prefix (not the row count),
        // so deleted loans or concurrent requests can never reuse an existing code.
        $customerNo = $this->nextLoanCodeForPrefix($codePrefix);
        $registeredCustomerCount = $loanCount;

        return response()->json([
            'reference_no' => $customerNo,
            'customer_no' => $customerNo,
            'registered_customer_count' => $registeredCustomerCount,
            'issued_loan_count' => $issuedLoanCount,
        ]);
    }

    public function penaltySchemes(Request $request)
    {
        if (!Schema::hasTable('loan_penalty_rules')) {
            return response()->json([
                'source' => 'table_missing',
                'schemes' => [],
            ]);
        }

        $allowedTypes = $this->supportedPenaltySchemeTypes();
        $schemes = [];

        $rules = LoanPenaltyRule::query()
            ->where('applicable_for', 'microfinance')
            ->where('is_active', true)
            ->orderBy('display_order')
            ->orderBy('id')
            ->get(['id', 'identification', 'penalty_type', 'value_mode', 'amount_or_rate', 'penalty_base']);

        foreach ($rules as $rule) {
            $penaltyType = strtolower(trim((string) ($rule->penalty_type ?? '')));
            if (!in_array($penaltyType, $allowedTypes, true)) {
                continue;
            }

            $valueMode = strtolower(trim((string) ($rule->value_mode ?? '')));
            $labelBase = trim((string) ($rule->identification ?? ''));
            $value = 'rule_' . (int) ($rule->id ?? 0);
            if ($value === 'rule_0') {
                continue;
            }

            $schemes[] = [
                'value' => $value,
                'penalty_type' => $penaltyType,
                'label' => $labelBase !== ''
                    ? ($labelBase . ' - ' . $this->penaltySchemeLabel($penaltyType))
                    : $this->penaltySchemeLabel($penaltyType),
                'value_mode' => in_array($valueMode, ['amount', 'percentage'], true) ? $valueMode : null,
                'amount_or_rate' => is_numeric($rule->amount_or_rate ?? null) ? (float) $rule->amount_or_rate : null,
                'penalty_base' => in_array((string) ($rule->penalty_base ?? ''), ['installment_amount', 'arrears_amount', 'loan_amount'], true) 
                    ? (string) $rule->penalty_base 
                    : 'installment_amount',
            ];
        }

        return response()->json([
            'source' => 'loan_penalty_rules',
            'schemes' => $schemes,
        ]);
    }

    public function approvalCandidates(Request $request)
    {
        $user = $request->user();
        if (!$this->canReviewLoan($user)) {
            return response()->json([
                'message' => 'Only Loan Approver, Finance Manager, Branch Manager, and Admin can request additional approvals.'
            ], 403);
        }

        $isSystemAdmin = method_exists($user, 'isSystemAdmin') && $user->isSystemAdmin();
        $viewerBranchId = (int) ($user->branch_id ?? 0);

        $employeeQuery = Employee::query()
            ->with([
                'branch:id,name',
                'designation:id,name',
                'user:id,employee_id,branch_id,designation_id,name,email',
                'user.designation:id,name',
                'user.roles:id,name',
            ])
            ->orderBy('first_name')
            ->orderBy('last_name');

        if (\Illuminate\Support\Facades\Schema::hasColumn('employees', 'status')) {
            $employeeQuery->where('status', 'active');
        }

        if (!$isSystemAdmin && $viewerBranchId > 0) {
            $employeeQuery->where('branch_id', $viewerBranchId);
        }

        $rows = $employeeQuery->get();

        $candidates = [];
        foreach ($rows as $employee) {
            $candidateUser = $employee->user;
            if (!$candidateUser || !$this->hasLoanApprovalAccess($candidateUser)) {
                continue;
            }

            $candidates[] = $this->toApprovalCandidatePayload($employee);
        }

        return response()->json([
            'data' => $candidates,
        ]);
    }

    public function requestApproval(Request $request, MicrofinanceLoanRequest $loanRequest)
    {
        $user = $request->user();
        if (!$this->canReviewLoan($user)) {
            return response()->json([
                'message' => 'Only Loan Approver, Finance Manager, Branch Manager, and Admin can request additional approvals.'
            ], 403);
        }

        if (!in_array($loanRequest->status, ['requested', 'hold'], true)) {
            return response()->json([
                'message' => 'Only requested or hold loans can be reassigned for approval.'
            ], 422);
        }

        $validated = $request->validate([
            'approval_employee_id' => 'required|exists:employees,id',
        ]);

        $approvalEmployee = Employee::query()
            ->with(['user:id,employee_id,branch_id,designation_id,name,email', 'user.designation:id,name', 'user.roles:id,name'])
            ->findOrFail((int) $validated['approval_employee_id']);

        $approvalUser = $approvalEmployee->user;
        if (!$approvalUser || !$this->hasLoanApprovalAccess($approvalUser)) {
            return response()->json([
                'message' => 'Selected employee does not have loan approval access.'
            ], 422);
        }

        $isRequesterSystemAdmin = method_exists($user, 'isSystemAdmin') && $user->isSystemAdmin();
        $isCandidateSystemAdmin = method_exists($approvalUser, 'isSystemAdmin') && $approvalUser->isSystemAdmin();

        if (
            !$isRequesterSystemAdmin &&
            !$isCandidateSystemAdmin &&
            $loanRequest->branch_id !== null &&
            (int) $approvalEmployee->branch_id !== (int) $loanRequest->branch_id
        ) {
            return response()->json([
                'message' => 'Selected approver must belong to the same branch.'
            ], 422);
        }

        $loanRequest->approval_employee_id = (int) $approvalEmployee->id;
        $loanRequest->save();

        if ($user instanceof User) {
            $this->notifyApprovalRequested($loanRequest, $user, $approvalUser, $approvalEmployee);
        }

        $loanRequest->load(['approvalEmployee:id,first_name,last_name,employee_code,designation_id']);

        return response()->json([
            'message' => 'Approval requested successfully from selected user.',
            'loan' => $loanRequest,
        ]);
    }

    public function sendBack(Request $request, MicrofinanceLoanRequest $loanRequest)
    {
        $user = $request->user();
        if (!$this->canCreditOfficerSendBack($user, $loanRequest)) {
            return response()->json([
                'message' => 'You are not allowed to send back this loan based on current Action Center flow settings.'
            ], 403);
        }

        if (!in_array($loanRequest->status, ['requested', 'hold'], true)) {
            return response()->json([
                'message' => 'Only requested or hold loans can be sent back.'
            ], 422);
        }

        $validated = $request->validate([
            'target_step' => 'required|integer|min:1',
            'note' => 'required|string|max:1000',
        ]);

        $note = trim((string) $validated['note']);
        $actor = $user instanceof User ? $user : null;

        $result = DB::transaction(function () use ($loanRequest, $validated, $note, $actor) {
            $lockedLoan = MicrofinanceLoanRequest::query()
                ->where('id', (int) $loanRequest->id)
                ->lockForUpdate()
                ->firstOrFail();

            $currentStep = $this->resolveWorkflowStep($lockedLoan);
            if ($currentStep <= 1) {
                return [
                    'ok' => false,
                    'status' => 422,
                    'message' => 'Step 1 loans cannot be moved back.',
                ];
            }

            $targetStep = $this->normalizeWorkflowStep((int) $validated['target_step']);
            if ($targetStep >= $currentStep) {
                return [
                    'ok' => false,
                    'status' => 422,
                    'message' => sprintf('Send back step must be lower than current step (%d).', $currentStep),
                ];
            }

            $lockedLoan->status = 'hold';
            $lockedLoan->hold_at = now();
            $lockedLoan->hold_reason = $note;
            $lockedLoan->workflow_step = $targetStep;
            $lockedLoan->workflow_step_updated_at = now();
            $lockedLoan->save();

            $this->notifyWorkflowStepTransition($lockedLoan, $currentStep, $targetStep, $actor);

            if ($actor instanceof User) {
                $this->notifyLoanSendBack($lockedLoan, $actor, $note, $currentStep, $targetStep);
            }

            return [
                'ok' => true,
                'message' => sprintf('Loan request sent back to Step %d: %s.', $targetStep, $this->workflowStepTitle($targetStep)),
                'loan' => $lockedLoan,
                'from_step' => $currentStep,
                'to_step' => $targetStep,
            ];
        });

        if (empty($result['ok'])) {
            return response()->json([
                'message' => $result['message'] ?? 'Failed to send back this loan request.',
            ], (int) ($result['status'] ?? 422));
        }

        $loan = $result['loan'];
        if ($loan instanceof MicrofinanceLoanRequest) {
            $loan->load([
                'approvalEmployee:id,first_name,last_name,employee_code,designation_id',
                'createdBy:id,name,email,employee_id,branch_id',
                'createdBy.employee:id,first_name,last_name,employee_code,branch_id',
            ]);
        }

        return response()->json([
            'message' => $result['message'],
            'loan' => $loan,
            'from_step' => $result['from_step'],
            'to_step' => $result['to_step'],
        ]);
    }

    private function notifyApprovalRequested(
        MicrofinanceLoanRequest $loanRequest,
        User $requester,
        User $approverUser,
        Employee $approverEmployee
    ): void {
        $recipientUserId = (int) ($approverUser->id ?? 0);
        $requesterUserId = (int) ($requester->id ?? 0);

        if ($recipientUserId <= 0 || $recipientUserId === $requesterUserId) {
            return;
        }

        $customerName = trim((string) ($loanRequest->customer_name ?? 'Customer'));
        $reference = $this->resolveLoanReference($loanRequest);
        $requesterName = trim((string) ($requester->name ?? 'A reviewer'));
        $approverName = trim((string) (($approverEmployee->first_name ?? '') . ' ' . ($approverEmployee->last_name ?? '')));

        UserNotification::query()->create([
            'user_id' => $recipientUserId,
            'title' => 'Approval Request Assigned',
            'message' => sprintf(
                '%s requested your approval for %s (%s) - %s.',
                $requesterName,
                $customerName,
                $reference,
                number_format((float) ($loanRequest->loan_amount ?? 0), 2, '.', ',') . ' LKR'
            ),
            'type' => 'microfinance_approval_request',
            'is_read' => false,
            'is_important' => true,
            'action_url' => '/dashboard/microfinance/loans/approvals',
            'meta' => [
                'loan_request_id' => (int) $loanRequest->id,
                'loan_code' => $reference,
                    'reference_no' => (string) ($loanRequest->reference_no ?? ''),
                'customer_no' => (string) ($loanRequest->customer_no ?? ''),
                'requested_by_user_id' => $requesterUserId,
                'requested_by_name' => $requesterName,
                'assigned_approver_employee_id' => (int) ($approverEmployee->id ?? 0),
                'assigned_approver_name' => $approverName,
            ],
        ]);
    }

    private function notifyLoanSendBack(
        MicrofinanceLoanRequest $loanRequest,
        User $sender,
        string $note,
        int $fromStep,
        int $toStep
    ): void {
        $senderUserId = (int) ($sender->id ?? 0);
        $recipientUserIds = [];

        $createdByUserId = (int) ($loanRequest->created_by ?? 0);
        if ($createdByUserId > 0) {
            $recipientUserIds[] = $createdByUserId;
        }

        $approvalEmployeeId = (int) ($loanRequest->approval_employee_id ?? 0);
        if ($approvalEmployeeId > 0) {
            $approvalUser = User::query()
                ->select(['id'])
                ->where('employee_id', $approvalEmployeeId)
                ->orderByDesc('id')
                ->first();

            if ($approvalUser) {
                $recipientUserIds[] = (int) $approvalUser->id;
            }
        }

        $recipientUserIds = array_values(array_unique(array_filter($recipientUserIds)));

        if (empty($recipientUserIds)) {
            return;
        }

        $customerName = trim((string) ($loanRequest->customer_name ?? 'Customer'));
        $reference = $this->resolveLoanReference($loanRequest);
        $senderName = trim((string) ($sender->name ?? 'A reviewer'));
        $fromStep = $this->normalizeWorkflowStep($fromStep);
        $toStep = $this->normalizeWorkflowStep($toStep);
        $fromTitle = $this->workflowStepTitle($fromStep);
        $toTitle = $this->workflowStepTitle($toStep);

        foreach ($recipientUserIds as $recipientUserId) {
            if ($recipientUserId <= 0 || $recipientUserId === $senderUserId) {
                continue;
            }

            UserNotification::query()->create([
                'user_id' => $recipientUserId,
                'title' => 'Loan Request Sent Back For Correction',
                'message' => sprintf(
                    '%s sent back %s (%s) from Step %d: %s to Step %d: %s. Note: %s',
                    $senderName,
                    $customerName,
                    $reference,
                    $fromStep,
                    $fromTitle,
                    $toStep,
                    $toTitle,
                    $note
                ),
                'type' => 'microfinance_send_back',
                'is_read' => false,
                'is_important' => true,
                'action_url' => '/dashboard/microfinance/loans/request',
                'meta' => [
                    'loan_request_id' => (int) $loanRequest->id,
                    'loan_code' => $reference,
                    'reference_no' => (string) ($loanRequest->reference_no ?? ''),
                    'customer_no' => (string) ($loanRequest->customer_no ?? ''),
                    'sent_by_user_id' => $senderUserId,
                    'sent_by_name' => $senderName,
                    'from_step' => $fromStep,
                    'to_step' => $toStep,
                    'workflow_step' => $toStep,
                    'workflow_step_title' => $toTitle,
                    'note' => $note,
                ],
            ]);
        }
    }

    private function buildCustomerPortalEmail(string $customerCode, int $customerId, ?int $companyId = null): string
    {
        $base = strtolower(trim($customerCode));
        $base = preg_replace('/[^a-z0-9]+/', '.', $base ?? '') ?? '';
        $base = trim($base, '.');
        if ($base === '') {
            $base = 'customer.' . $customerId;
        }

        $domain = Company::customerPortalEmailDomain($companyId);
        $email = $base . '@' . $domain;
        $suffix = 1;

        while (User::query()->whereRaw('LOWER(email) = ?', [strtolower($email)])->exists()) {
            $email = $base . '.' . $suffix . '@' . $domain;
            $suffix++;
        }

        return $email;
    }

    /**
     * @return array{is_new_account:bool,email:string,password:?string,linked_user_id:int}|null
     */
    private function ensureCustomerPortalAccess(Customer $customer, int $assignedByUserId): ?array
    {
        $hasCustomerUserColumn = Schema::hasColumn('customers', 'user_id');
        if ($hasCustomerUserColumn && (int) ($customer->user_id ?? 0) > 0) {
            $existingLinkedUser = User::query()->find((int) $customer->user_id);
            if ($existingLinkedUser) {
                return null;
            }
        }

        $existingByEmail = null;
        if (!empty($customer->email)) {
            $existingByEmail = User::query()
                ->whereRaw('LOWER(email) = ?', [strtolower((string) $customer->email)])
                ->first();
        }

        if ($existingByEmail) {
            if ($hasCustomerUserColumn) {
                $customer->user_id = (int) $existingByEmail->id;
            }
            $customer->save();

            return [
                'is_new_account' => false,
                'email' => (string) $existingByEmail->email,
                'password' => null,
                'linked_user_id' => (int) $existingByEmail->id,
            ];
        }

        $email = $this->buildCustomerPortalEmail((string) ($customer->customer_code ?? ''), (int) $customer->id, (int) ($customer->branch_id ?? 0) ?: null);
        $phoneDigits = preg_replace('/\D+/', '', (string) ($customer->phone ?? '')) ?? '';
        $passwordPlain = 'Cus@' . ($phoneDigits !== '' ? substr($phoneDigits, -6) : Str::upper(Str::random(6)));

        $userName = trim(((string) $customer->first_name) . ' ' . ((string) $customer->last_name));
        if ($userName === '') {
            $userName = 'Customer ' . (string) ($customer->customer_code ?: $customer->id);
        }

        $portalUser = User::query()->create([
            'name' => $userName,
            'email' => $email,
            'password' => Hash::make($passwordPlain),
            'branch_id' => (int) ($customer->branch_id ?? 0) ?: null,
        ]);

        if (Schema::hasTable('roles') && Schema::hasTable('user_roles')) {
            $customerRole = Role::query()->firstOrCreate(
                ['name' => 'Customer Portal'],
                ['description' => 'Customer login access for loan and savings visibility']
            );

            if ($assignedByUserId > 0) {
                $portalUser->roles()->syncWithoutDetaching([
                    $customerRole->id => [
                        'assigned_at' => now(),
                        'assigned_by' => $assignedByUserId,
                    ],
                ]);
            }
        }

        if (empty($customer->email)) {
            $customer->email = $email;
        }
        if ($hasCustomerUserColumn) {
            $customer->user_id = (int) $portalUser->id;
        }
        $customer->save();

        return [
            'is_new_account' => true,
            'email' => $email,
            'password' => $passwordPlain,
            'linked_user_id' => (int) $portalUser->id,
        ];
    }

    public function store(Request $request)
    {
        $validated = $request->validate([
            'branch_id' => 'nullable|exists:companies,id',
            'manager_employee_id' => 'nullable|exists:employees,id',
            'approval_employee_id' => 'required|exists:employees,id',
            'loan_scope' => 'required|in:route_loan,center_loan,direct_loan',
            'mf_route_id' => 'nullable|exists:mf_routes,id|required_if:loan_scope,route_loan,center_loan',
            'mf_center_id' => 'nullable|exists:mf_centers,id|required_if:loan_scope,center_loan',
            'mf_group_id' => 'nullable|exists:mf_groups,id|required_if:loan_scope,center_loan',
            'manager_name' => 'required|string|max:255',
            'field_officer' => 'required|string|max:255',
            'group_leader' => 'nullable|string|max:255',
            'loan_code' => 'nullable|string|max:100',
            'reference_no' => 'nullable|string|max:100',
            'customer_no' => 'nullable|string|max:100',
            'selected_customer_id' => 'nullable|exists:customers,id',
            'customer_code' => 'nullable|string|max:60|required_without:nic',
            'customer_name' => 'nullable|string|max:255',
            'nick_name' => 'nullable|string|max:255',
            'nic' => 'nullable|string|max:100|required_without:customer_code',
            'address' => 'nullable|string',
            'contact_no' => 'nullable|string|max:100',
            'customer_profile_payload' => 'nullable|array',
            'customer_profile_payload.additional_details' => 'nullable|array',
            'customer_profile_payload.onboarding_payload' => 'nullable|array',
            'customer_profile_payload.existing_loans' => 'nullable|boolean',
            'customer_profile_payload.monthly_loan_obligations' => 'nullable|numeric|min:0',
            'customer_profile_payload.credit_score' => 'nullable|numeric|min:0',
            'evaluation_payload_version' => 'nullable|integer|min:1|max:10',
            'evaluation_payload' => 'nullable|array',
            'evaluation_payload.business_expense_breakdown' => 'nullable|array',
            'evaluation_payload.business_expense_breakdown.*' => 'nullable|numeric|min:0',
            'evaluation_payload.business_1_unit_selling_price' => 'nullable|numeric|min:0',
            'evaluation_payload.business_1_units' => 'nullable|numeric|min:0',
            'evaluation_payload.business_2_unit_selling_price' => 'nullable|numeric|min:0',
            'evaluation_payload.business_2_units' => 'nullable|numeric|min:0',
            'evaluation_payload.business_monthly_expenses' => 'nullable|numeric|min:0',
            'evaluation_payload.business_monthly_income' => 'nullable|numeric|min:0',
            'bank_name' => 'nullable|string|max:190',
            'bank_branch' => 'nullable|string|max:190',
            'bank_account_no' => 'nullable|string|max:80',
            'loan_amount' => 'required|numeric|min:0',
            'loan_product_id' => 'nullable|exists:mf_loan_products,id',
            'interest_calculation_scheme' => 'nullable|in:day,week,month,year',
            'reason' => 'nullable|string',
            'refund_option' => 'required|in:day,week,month',
            'assumed_month_days' => 'nullable|integer|min:20|max:31',
            'interest_type' => 'required|in:flat,reducing',
            'interest_rate' => 'required|numeric|min:0',
            'terms_count' => 'required|integer|min:1',
            'penalty_scheme' => 'nullable|string|max:64',
            'penalty_grace_days' => 'nullable|integer|min:0|max:365',
            'refundable_amount' => 'required|numeric|min:0',
            'installment_amount' => 'required|numeric|min:0',
            'loan_balance' => 'nullable|numeric|min:0',
            'arrears_balance' => 'nullable|numeric',
            'document_charges' => 'nullable|numeric|min:0',
            'extra_document_charges' => 'nullable|numeric|min:0',
            'stamp_charges' => 'nullable|numeric|min:0',
            'insurance_charges' => 'nullable|numeric|min:0',
            'charge_payment_mode' => 'required|in:deduct_from_loan,hand_cash,wallet',
            'charges_collection_status' => 'nullable|in:pending,done',
            'loan_request_date' => 'required|date',
            'guarantors' => 'nullable|array',
            'guarantors.*.name' => 'required|string|max:255',
            'guarantors.*.nic' => 'nullable|string|max:100',
            'guarantors.*.address' => 'nullable|string',
            'guarantors.*.contact_no' => 'nullable|string|max:100',
            'guarantors.*.relationship' => 'nullable|string|max:100',
        ]);

        $validated['nic'] = strtoupper(trim((string)($validated['nic'] ?? '')));
        $validated['customer_code'] = strtoupper(trim((string)($validated['customer_code'] ?? '')));

        if ($validated['customer_code'] === '' && $validated['nic'] === '') {
            return response()->json([
                'message' => 'Customer number or NIC is required.'
            ], 422);
        }

        $penaltySchemeError = $this->validatePenaltySchemeSelection($validated['penalty_scheme'] ?? null);
        if ($penaltySchemeError !== null) {
            return response()->json([
                'message' => $penaltySchemeError,
            ], 422);
        }

        $rawEvaluationPayload = null;
        if (is_array($validated['evaluation_payload'] ?? null)) {
            $rawEvaluationPayload = $validated['evaluation_payload'];
        } elseif (is_array($validated['customer_profile_payload']['additional_details']['evaluation'] ?? null)) {
            $rawEvaluationPayload = $validated['customer_profile_payload']['additional_details']['evaluation'];
        }

        $evaluationPayload = $this->sanitizeEvaluationPayload($rawEvaluationPayload);
        $evaluationPayloadVersion = null;
        if (is_array($evaluationPayload)) {
            $evaluationPayloadVersion = (int) ($validated['evaluation_payload_version']
                ?? ($evaluationPayload['payload_version'] ?? 2));
            $evaluationPayload['payload_version'] = $evaluationPayloadVersion;
        }

        $validated['reference_no'] = strtoupper(trim((string)($validated['reference_no'] ?? $validated['customer_no'] ?? '')));

        $customerRecord = null;
        $selectedCustomerId = (int) ($validated['selected_customer_id'] ?? 0);
        if ($selectedCustomerId > 0) {
            $customerRecord = Customer::query()->find($selectedCustomerId);
        }

        if (!$customerRecord && $validated['customer_code'] !== '') {
            $customerRecord = $this->findCustomerByIdentifier((string) $validated['customer_code']);
        }

        if (!$customerRecord && !empty($validated['customer_no'])) {
            $customerRecord = $this->findCustomerByIdentifier((string) $validated['customer_no']);
        }

        if (!$customerRecord && $validated['nic'] !== '') {
            $customerRecord = Customer::query()
                ->where(function ($query) use ($validated) {
                    $query->whereRaw('UPPER(nic_passport) = ?', [$validated['nic']])
                        ->orWhereRaw('UPPER(old_nic) = ?', [$validated['nic']]);
                })
                ->first();
        }

        if (!$customerRecord) {
            return response()->json([
                'message' => 'No existing customer found for the selected customer number or NIC.'
            ], 422);
        }

        if (is_array($validated['customer_profile_payload'] ?? null)) {
            $customerRecord = $this->applyLoanRequestCustomerProfilePayload($customerRecord, $validated['customer_profile_payload']);
        }

        $profileCompletionScore = $this->calculateCustomerProfileCompletionScore($customerRecord);
        $documentCompletionScore = $this->calculateCustomerDocumentCompletionScore($customerRecord);
        $minProfileCompletionPercent = $this->getLoanRequestMinProfileCompletionPercent();
        $minDocumentCompletionPercent = self::LOAN_REQUEST_MIN_DOCUMENT_COMPLETION;

        if (
            (
                $profileCompletionScore < $minProfileCompletionPercent
                || $documentCompletionScore < $minDocumentCompletionPercent
            )
            && !$this->hasSpecialLoanRequestPermission($request->user())
        ) {
            return response()->json([
                'message' => sprintf(
                    'Loan request blocked. Customer profile completion is %d%% (required %d%%) and document completion is %d%% (required %d%%) unless you have special permission.',
                    $profileCompletionScore,
                    $minProfileCompletionPercent,
                    $documentCompletionScore,
                    $minDocumentCompletionPercent
                ),
            ], 403);
        }

        $additionalDetails = is_array($customerRecord->additional_details)
            ? $customerRecord->additional_details
            : [];

        $identity = is_array($additionalDetails['identity'] ?? null)
            ? $additionalDetails['identity']
            : [];
        $banking = is_array($additionalDetails['banking_relationships'] ?? null)
            ? $additionalDetails['banking_relationships']
            : [];

        $customerNoForLoan = $this->resolveCanonicalCustomerNo($customerRecord);
        $customerNicForLoan = strtoupper(trim((string) ($customerRecord->nic_passport ?? '')));
        $customerNameForLoan = trim((string) ($identity['full_name_with_initials'] ?? ''));
        if ($customerNameForLoan === '') {
            $customerNameForLoan = trim(((string) ($customerRecord->first_name ?? '')) . ' ' . ((string) ($customerRecord->last_name ?? '')));
        }
        if ($customerNameForLoan === '') {
            $customerNameForLoan = 'Customer';
        }

        $customerAddressForLoan = trim((string) ($customerRecord->current_address ?: $customerRecord->permanent_address ?: ''));
        $customerContactForLoan = trim((string) ($customerRecord->phone ?? ''));
        $customerNickNameForLoan = trim((string) ($validated['nick_name'] ?? $customerRecord->nick_name ?? ''));

        $scope = $validated['loan_scope'];
        $routeId = $validated['mf_route_id'] ?? null;
        $centerId = $validated['mf_center_id'] ?? null;
        $groupId = $validated['mf_group_id'] ?? null;

        if ($scope === 'direct_loan') {
            $routeId = null;
            $centerId = null;
            $groupId = null;
        }

        if ($scope === 'route_loan') {
            $centerId = null;
            $groupId = null;
        }

        if ($scope === 'center_loan') {
            $center = MicrofinanceCenter::findOrFail($centerId);
            $group = MicrofinanceGroup::findOrFail($groupId);

            if ((int)$center->mf_route_id !== (int)$routeId) {
                return response()->json(['message' => 'Selected center does not belong to selected route.'], 422);
            }

            if ((int)$group->mf_route_id !== (int)$routeId) {
                return response()->json(['message' => 'Selected group does not belong to selected route.'], 422);
            }

            if ((int)$group->mf_center_id !== (int)$centerId) {
                return response()->json(['message' => 'Selected group does not belong to selected center.'], 422);
            }
        }

        $loanAmount = (float)$validated['loan_amount'];
        $loanProduct = !empty($validated['loan_product_id'])
            ? MicrofinanceLoanProduct::query()->find((int) $validated['loan_product_id'])
            : null;
        $this->enforceServerRepaymentAmounts($validated, $loanProduct);
        $resolvedGraceDays = array_key_exists('penalty_grace_days', $validated)
            ? max(0, (int) ($validated['penalty_grace_days'] ?? 0))
            : max(0, (int) ($loanProduct?->penalty_grace_days ?? 2));

        $resolvedDocumentCharges = $this->resolveDocumentChargesAmount(
            $loanAmount,
            (int) ($validated['terms_count'] ?? 0),
            (string) ($validated['refund_option'] ?? 'month'),
            (int) ($validated['assumed_month_days'] ?? 30),
            $validated['document_charges'] ?? 0,
            $loanProduct
        );
        $resolvedExtraDocumentCharges = $this->resolveExtraDocumentChargesAmount(
            $loanAmount,
            (int) ($validated['terms_count'] ?? 0),
            (string) ($validated['refund_option'] ?? 'month'),
            (int) ($validated['assumed_month_days'] ?? 30),
            $validated['extra_document_charges'] ?? 0,
            $loanProduct
        );

        $totalCharges = (float) $resolvedDocumentCharges
            + (float) $resolvedExtraDocumentCharges
            + (float)($validated['stamp_charges'] ?? 0)
            + (float)($validated['insurance_charges'] ?? 0);
        $hasBankNameColumn = Schema::hasColumn('mf_loan_requests', 'bank_name');
        $hasBankBranchColumn = Schema::hasColumn('mf_loan_requests', 'bank_branch');
        $hasBankAccountNoColumn = Schema::hasColumn('mf_loan_requests', 'bank_account_no');

        if ($validated['charge_payment_mode'] === 'deduct_from_loan' && $totalCharges > $loanAmount) {
            return response()->json([
                'message' => 'Total charges cannot exceed loan amount when deducting charges from the loan.'
            ], 422);
        }

        $approvalEmployee = Employee::query()
            ->with(['user:id,employee_id,branch_id,designation_id,name,email', 'user.designation:id,name', 'user.roles:id,name'])
            ->findOrFail((int) $validated['approval_employee_id']);

        $approvalUser = $approvalEmployee->user;
        if (!$approvalUser || !$this->hasLoanApprovalAccess($approvalUser)) {
            return response()->json([
                'message' => 'Selected approval person does not have loan approval access.'
            ], 422);
        }

        $managerEmployee = null;
        if (!empty($validated['manager_employee_id'])) {
            $managerEmployee = Employee::find($validated['manager_employee_id']);
        }

        if (!$managerEmployee && !empty($validated['manager_name'])) {
            $managerEmployee = Employee::query()
                ->whereRaw("TRIM(CONCAT(first_name, ' ', last_name)) = ?", [$validated['manager_name']])
                ->orWhere('email', $validated['manager_name'])
                ->first();
        }

        $resolvedBranchId = (int) (
            $validated['branch_id']
            ?? optional($managerEmployee)->branch_id
            ?? optional($request->user())->branch_id
            ?? 0
        );

        if ($resolvedBranchId <= 0) {
            return response()->json([
                'message' => 'Unable to resolve branch for this loan request. Please select a valid branch manager or sign in with a branch-linked account.',
            ], 422);
        }

        $customerPortalCredentials = null;
        $loanRequest = DB::transaction(function () use ($request, $validated, $loanAmount, $totalCharges, $resolvedDocumentCharges, $resolvedExtraDocumentCharges, $resolvedGraceDays, $managerEmployee, $scope, $routeId, $centerId, $groupId, $customerRecord, $customerNoForLoan, $customerNameForLoan, $customerNickNameForLoan, $customerNicForLoan, $customerAddressForLoan, $customerContactForLoan, $banking, $evaluationPayload, $evaluationPayloadVersion, &$customerPortalCredentials, $hasBankNameColumn, $hasBankBranchColumn, $hasBankAccountNoColumn, $resolvedBranchId, $loanProduct) {
            $createdBy = optional($request->user())->id ?? 1;

            $loanPayload = [
                'branch_id' => $resolvedBranchId,
                'loan_scope' => $scope,
                'mf_route_id' => $routeId,
                'mf_center_id' => $centerId,
                'mf_group_id' => $groupId,
                'manager_name' => $validated['manager_name'],
                'approval_employee_id' => (int) $validated['approval_employee_id'],
                'field_officer' => $validated['field_officer'],
                'group_leader' => $validated['group_leader'] ?? '',
                'loan_code' => null,
                'reference_no' => $validated['reference_no'] !== '' ? $validated['reference_no'] : null,
                'customer_no' => $customerNoForLoan,
                'customer_name' => $customerNameForLoan,
                'nick_name' => $customerNickNameForLoan !== '' ? $customerNickNameForLoan : null,
                'nic' => $customerNicForLoan,
                'address' => $customerAddressForLoan,
                'contact_no' => $customerContactForLoan,
                'evaluation_payload' => $evaluationPayload,
                'evaluation_payload_version' => $evaluationPayloadVersion,
                'mf_loan_product_id' => $loanProduct?->id,
                'loan_amount' => $validated['loan_amount'],
                'reason' => $validated['reason'] ?? null,
                'refund_option' => $validated['refund_option'],
                'assumed_month_days' => (int) ($validated['assumed_month_days'] ?? 30),
                'interest_type' => $validated['interest_type'],
                'interest_rate' => $validated['interest_rate'],
                'terms_count' => $validated['terms_count'],
                'penalty_scheme' => (string) ($validated['penalty_scheme'] ?? 'daily_percentage'),
                'penalty_grace_days' => $resolvedGraceDays,
                'refundable_amount' => $validated['refundable_amount'],
                'installment_amount' => $validated['installment_amount'],
                'document_charges' => $resolvedDocumentCharges,
                'extra_document_charges' => $resolvedExtraDocumentCharges,
                'stamp_charges' => $validated['stamp_charges'] ?? 0,
                'insurance_charges' => $validated['insurance_charges'] ?? 0,
                'charge_payment_mode' => $validated['charge_payment_mode'],
                'charges_collection_status' => $validated['charge_payment_mode'] === 'deduct_from_loan'
                    ? 'done'
                    : (($validated['charges_collection_status'] ?? 'pending') === 'done' ? 'done' : 'pending'),
                'net_disbursed_amount' => $validated['charge_payment_mode'] === 'deduct_from_loan'
                    ? $loanAmount - $totalCharges
                    : $loanAmount,
                'loan_request_date' => $validated['loan_request_date'],
                'status' => 'requested',
                'workflow_step' => 1,
                'workflow_step_updated_at' => now(),
                'created_by' => optional($request->user())->id,
            ];
            if ($hasBankNameColumn) {
                $loanPayload['bank_name'] = !empty($banking['primary_bank_name']) ? $banking['primary_bank_name'] : null;
            }
            if ($hasBankBranchColumn) {
                $loanPayload['bank_branch'] = !empty($banking['bank_branch']) ? $banking['bank_branch'] : null;
            }
            if ($hasBankAccountNoColumn) {
                $loanPayload['bank_account_no'] = !empty($banking['account_number']) ? $banking['account_number'] : null;
            }
            // Scheme used for refundable / installment (product's, or the one chosen for a loan without product).
            if (Schema::hasColumn('mf_loan_requests', 'interest_calculation_scheme')) {
                $loanPayload['interest_calculation_scheme'] = $validated['interest_calculation_scheme'] ?? null;
            }
            $loanRequest = MicrofinanceLoanRequest::create($loanPayload);

            if (trim((string) ($loanRequest->reference_no ?? '')) === '') {
                $loanRequest->reference_no = 'MF-' . (int) $loanRequest->id;
                $loanRequest->save();
            }

            if ($customerRecord) {
                $customerPortalCredentials = $this->ensureCustomerPortalAccess($customerRecord, (int) $createdBy);
            }

            foreach ($validated['guarantors'] ?? [] as $guarantor) {
                $loanRequest->guarantors()->create([
                    'name' => $guarantor['name'],
                    'nic' => $guarantor['nic'] ?? null,
                    'address' => $guarantor['address'] ?? null,
                    'contact_no' => $guarantor['contact_no'] ?? null,
                    'relationship' => $guarantor['relationship'] ?? null,
                ]);
            }

            if (
                in_array((string) ($validated['charge_payment_mode'] ?? ''), ['hand_cash', 'wallet'], true)
                && ($loanRequest->charges_collection_status ?? 'pending') === 'done'
            ) {
                $this->creditCollectorWalletForCharges($loanRequest, $totalCharges);
            }

            return $loanRequest;
        });

        try {
            $this->notifyLoanRequestCreated($loanRequest, $request);
        } catch (\Throwable $exception) {
            Log::warning('Failed to create microfinance approval notifications', [
                'loan_request_id' => (int) $loanRequest->id,
                'error' => $exception->getMessage(),
            ]);
        }

        $payload = $loanRequest->load([
            'route:id,name,code',
            'loanProduct',
            'center:id,name,code',
            'group:id,name,code',
            'guarantors',
            'documents',
        ])->toArray();
        $payload['customer_portal_credentials'] = $customerPortalCredentials;

        return response()->json($payload, 201);
    }

    public function update(Request $request, MicrofinanceLoanRequest $loanRequest)
    {
        if (!$this->canEditLoanRequest($request->user(), $loanRequest)) {
            return response()->json([
                'message' => 'Only Super Admin can edit loan details.'
            ], 403);
        }

        $validated = $request->validate([
            'loan_scope' => 'required|in:route_loan,center_loan,direct_loan',
            'mf_route_id' => 'nullable|exists:mf_routes,id|required_if:loan_scope,route_loan,center_loan',
            'mf_center_id' => 'nullable|exists:mf_centers,id|required_if:loan_scope,center_loan',
            'mf_group_id' => 'nullable|exists:mf_groups,id|required_if:loan_scope,center_loan',
            'approval_employee_id' => 'nullable|exists:employees,id',
            'manager_name' => 'required|string|max:255',
            'field_officer' => 'required|string|max:255',
            'group_leader' => 'nullable|string|max:255',
            'reference_no' => 'nullable|string|max:100',
            'evaluation_payload_version' => 'nullable|integer|min:1|max:10',
            'evaluation_payload' => 'nullable|array',
            'evaluation_payload.business_expense_breakdown' => 'nullable|array',
            'evaluation_payload.business_expense_breakdown.*' => 'nullable|numeric|min:0',
            'evaluation_payload.business_1_unit_selling_price' => 'nullable|numeric|min:0',
            'evaluation_payload.business_1_units' => 'nullable|numeric|min:0',
            'evaluation_payload.business_2_unit_selling_price' => 'nullable|numeric|min:0',
            'evaluation_payload.business_2_units' => 'nullable|numeric|min:0',
            'evaluation_payload.business_monthly_expenses' => 'nullable|numeric|min:0',
            'evaluation_payload.business_monthly_income' => 'nullable|numeric|min:0',
            'customer_name' => 'required|string|max:255',
            'nick_name' => 'nullable|string|max:255',
            'address' => 'required|string',
            'contact_no' => 'required|string|max:100',
            'bank_name' => 'nullable|string|max:190',
            'bank_branch' => 'nullable|string|max:190',
            'bank_account_no' => 'nullable|string|max:80',
            'reason' => 'nullable|string',
            'loan_amount' => 'required|numeric|min:0',
            'loan_product_id' => 'nullable|exists:mf_loan_products,id',
            'interest_calculation_scheme' => 'nullable|in:day,week,month,year',
            'refund_option' => 'required|in:day,week,month',
            'assumed_month_days' => 'nullable|integer|min:20|max:31',
            'interest_type' => 'required|in:flat,reducing',
            'interest_rate' => 'required|numeric|min:0',
            'terms_count' => 'required|integer|min:1',
            'penalty_scheme' => 'nullable|string|max:64',
            'penalty_grace_days' => 'nullable|integer|min:0|max:365',
            'refundable_amount' => 'required|numeric|min:0',
            'installment_amount' => 'required|numeric|min:0',
            'document_charges' => 'nullable|numeric|min:0',
            'extra_document_charges' => 'nullable|numeric|min:0',
            'stamp_charges' => 'nullable|numeric|min:0',
            'insurance_charges' => 'nullable|numeric|min:0',
            'charge_payment_mode' => 'required|in:deduct_from_loan,hand_cash,wallet',
            'charges_collection_status' => 'nullable|in:pending,done',
            'loan_request_date' => 'nullable|date',
            'loan_end_date' => 'nullable|date',
            'next_payment_date' => 'nullable|date',
            'due_date' => 'nullable|date',
            'guarantors' => 'nullable|array',
            'guarantors.*.name' => 'required|string|max:255',
            'guarantors.*.nic' => 'nullable|string|max:100',
            'guarantors.*.address' => 'nullable|string',
            'guarantors.*.contact_no' => 'nullable|string|max:100',
            'guarantors.*.relationship' => 'nullable|string|max:100',
        ]);

        $scope = $validated['loan_scope'];
        $penaltySchemeError = $this->validatePenaltySchemeSelection($validated['penalty_scheme'] ?? null);
        if ($penaltySchemeError !== null) {
            return response()->json([
                'message' => $penaltySchemeError,
            ], 422);
        }

        $routeId = $validated['mf_route_id'] ?? null;
        $centerId = $validated['mf_center_id'] ?? null;
        $groupId = $validated['mf_group_id'] ?? null;

        if ($scope === 'direct_loan') {
            $routeId = null;
            $centerId = null;
            $groupId = null;
        }

        if ($scope === 'route_loan') {
            $centerId = null;
            $groupId = null;
        }

        if ($scope === 'center_loan') {
            $center = MicrofinanceCenter::findOrFail($centerId);
            $group = MicrofinanceGroup::findOrFail($groupId);

            if ((int)$center->mf_route_id !== (int)$routeId) {
                return response()->json(['message' => 'Selected center does not belong to selected route.'], 422);
            }

            if ((int)$group->mf_route_id !== (int)$routeId) {
                return response()->json(['message' => 'Selected group does not belong to selected route.'], 422);
            }

            if ((int)$group->mf_center_id !== (int)$centerId) {
                return response()->json(['message' => 'Selected group does not belong to selected center.'], 422);
            }
        }

        $loanAmount = (float) $validated['loan_amount'];
        $loanProduct = !empty($validated['loan_product_id'])
            ? MicrofinanceLoanProduct::query()->find((int) $validated['loan_product_id'])
            : null;
        $validated['assumed_month_days'] = $validated['assumed_month_days'] ?? ($loanRequest->assumed_month_days ?? 30);
        $this->enforceServerRepaymentAmounts($validated, $loanProduct ?? $loanRequest->loanProduct, $loanRequest->interest_calculation_scheme ?? null);
        $resolvedGraceDays = array_key_exists('penalty_grace_days', $validated)
            ? max(0, (int) ($validated['penalty_grace_days'] ?? 0))
            : max(0, (int) ($loanProduct?->penalty_grace_days ?? ($loanRequest->penalty_grace_days ?? 2)));

        $resolvedDocumentCharges = $this->resolveDocumentChargesAmount(
            $loanAmount,
            (int) ($validated['terms_count'] ?? 0),
            (string) ($validated['refund_option'] ?? 'month'),
            (int) ($validated['assumed_month_days'] ?? ($loanRequest->assumed_month_days ?? 30)),
            $validated['document_charges'] ?? 0,
            $loanProduct
        );
        $resolvedExtraDocumentCharges = $this->resolveExtraDocumentChargesAmount(
            $loanAmount,
            (int) ($validated['terms_count'] ?? 0),
            (string) ($validated['refund_option'] ?? 'month'),
            (int) ($validated['assumed_month_days'] ?? ($loanRequest->assumed_month_days ?? 30)),
            $validated['extra_document_charges'] ?? 0,
            $loanProduct
        );

        $totalCharges = (float) $resolvedDocumentCharges
            + (float) $resolvedExtraDocumentCharges
            + (float) ($validated['stamp_charges'] ?? 0)
            + (float) ($validated['insurance_charges'] ?? 0);
        $hasBankNameColumn = Schema::hasColumn('mf_loan_requests', 'bank_name');
        $hasBankBranchColumn = Schema::hasColumn('mf_loan_requests', 'bank_branch');
        $hasBankAccountNoColumn = Schema::hasColumn('mf_loan_requests', 'bank_account_no');

        if ($validated['charge_payment_mode'] === 'deduct_from_loan' && $totalCharges > $loanAmount) {
            return response()->json([
                'message' => 'Total charges cannot exceed loan amount when deducting charges from the loan.'
            ], 422);
        }

        $resolvedEvaluationPayload = array_key_exists('evaluation_payload', $validated)
            ? (is_array($validated['evaluation_payload']) ? $this->sanitizeEvaluationPayload($validated['evaluation_payload']) : null)
            : $loanRequest->evaluation_payload;

        $resolvedEvaluationPayloadVersion = array_key_exists('evaluation_payload_version', $validated)
            ? ($validated['evaluation_payload_version'] !== null ? (int) $validated['evaluation_payload_version'] : null)
            : (is_array($resolvedEvaluationPayload)
                ? (int) ($resolvedEvaluationPayload['payload_version'] ?? ($loanRequest->evaluation_payload_version ?? 2))
                : $loanRequest->evaluation_payload_version);

        if (is_array($resolvedEvaluationPayload) && $resolvedEvaluationPayloadVersion !== null) {
            $resolvedEvaluationPayload['payload_version'] = $resolvedEvaluationPayloadVersion;
        }

        $updatePayload = [
            'loan_scope' => $scope,
            'mf_route_id' => $routeId,
            'mf_center_id' => $centerId,
            'mf_group_id' => $groupId,
            'manager_name' => $validated['manager_name'],
            'approval_employee_id' => array_key_exists('approval_employee_id', $validated)
                ? ($validated['approval_employee_id'] !== null ? (int) $validated['approval_employee_id'] : null)
                : $loanRequest->approval_employee_id,
            'field_officer' => $validated['field_officer'],
            'group_leader' => $validated['group_leader'] ?? '',
            'loan_code' => $loanRequest->loan_code,
            'reference_no' => array_key_exists('reference_no', $validated)
                ? (trim((string)$validated['reference_no']) !== '' ? strtoupper(trim((string)$validated['reference_no'])) : $loanRequest->reference_no)
                : $loanRequest->reference_no,
            'evaluation_payload' => $resolvedEvaluationPayload,
            'evaluation_payload_version' => $resolvedEvaluationPayloadVersion,
            'customer_name' => $validated['customer_name'],
            'nick_name' => $validated['nick_name'] ?? null,
            'address' => $validated['address'],
            'contact_no' => $validated['contact_no'],
            'reason' => $validated['reason'] ?? null,
            'mf_loan_product_id' => $loanProduct?->id ?? $loanRequest->mf_loan_product_id,
            'loan_amount' => $validated['loan_amount'],
            'refund_option' => $validated['refund_option'],
            'assumed_month_days' => (int) ($validated['assumed_month_days'] ?? ($loanRequest->assumed_month_days ?? 30)),
            'interest_type' => $validated['interest_type'],
            'interest_rate' => $validated['interest_rate'],
            'terms_count' => $validated['terms_count'],
            'penalty_scheme' => (string) ($validated['penalty_scheme'] ?? ($loanRequest->penalty_scheme ?? 'daily_percentage')),
            'penalty_grace_days' => $resolvedGraceDays,
            'refundable_amount' => $validated['refundable_amount'],
            'installment_amount' => $validated['installment_amount'],
            'document_charges' => $resolvedDocumentCharges,
            'extra_document_charges' => $resolvedExtraDocumentCharges,
            'stamp_charges' => $validated['stamp_charges'] ?? 0,
            'insurance_charges' => $validated['insurance_charges'] ?? 0,
            'charge_payment_mode' => $validated['charge_payment_mode'],
            'charges_collection_status' => $validated['charge_payment_mode'] === 'deduct_from_loan'
                ? 'done'
                : (($validated['charges_collection_status'] ?? $loanRequest->charges_collection_status ?? 'pending') === 'done' ? 'done' : 'pending'),
            'net_disbursed_amount' => $validated['charge_payment_mode'] === 'deduct_from_loan'
                ? max($loanAmount - $totalCharges, 0)
                : $loanAmount,
            'loan_request_date' => $validated['loan_request_date'] ?? $loanRequest->loan_request_date,
        ];

        // Outstanding and arrears balances are sensitive and editable by Super Admin only.
        if (method_exists($request->user(), 'isSystemAdmin') && $request->user()->isSystemAdmin()) {
            if (array_key_exists('loan_balance', $validated)) {
                $updatePayload['loan_balance'] = $validated['loan_balance'];
            }
            if (array_key_exists('arrears_balance', $validated)) {
                $updatePayload['arrears_balance'] = $validated['arrears_balance'];
            }
        }

        if ($hasBankNameColumn) {
            $updatePayload['bank_name'] = array_key_exists('bank_name', $validated) ? ($validated['bank_name'] ?? null) : $loanRequest->bank_name;
        }
        if ($hasBankBranchColumn) {
            $updatePayload['bank_branch'] = array_key_exists('bank_branch', $validated) ? ($validated['bank_branch'] ?? null) : $loanRequest->bank_branch;
        }
        if ($hasBankAccountNoColumn) {
            $updatePayload['bank_account_no'] = array_key_exists('bank_account_no', $validated) ? ($validated['bank_account_no'] ?? null) : $loanRequest->bank_account_no;
        }
        $previousStatus = strtolower(trim((string) ($loanRequest->status ?? '')));

        if (Schema::hasColumn('mf_loan_requests', 'interest_calculation_scheme')) {
            $updatePayload['interest_calculation_scheme'] = $validated['interest_calculation_scheme'] ?? $loanRequest->interest_calculation_scheme;
        }
        $loanRequest->fill($updatePayload);

        if ($previousStatus === 'hold') {
            $loanRequest->status = 'requested';
            $loanRequest->hold_at = null;
            $loanRequest->hold_reason = null;
        }

        if (array_key_exists('loan_end_date', $validated)) {
            $loanRequest->loan_end_date = $validated['loan_end_date'] ?? null;
        }

        $collectionDate = $validated['due_date'] ?? $validated['next_payment_date'] ?? null;
        if ($collectionDate !== null && $collectionDate !== '') {
            $loanRequest->next_payment_date = $collectionDate;
            $loanRequest->setAttribute('due_date', $collectionDate);

            $graceDays = max((int) ($loanRequest->penalty_grace_days ?? 2), 0);
            $loanRequest->penalty_starts_on = (new \DateTimeImmutable((string) $collectionDate))
                ->modify('+' . ($graceDays + 1) . ' days')
                ->format('Y-m-d');
        }

        $loanRequest->save();

        if (
            in_array((string) ($loanRequest->charge_payment_mode ?? ''), ['hand_cash', 'wallet'], true)
            && ($loanRequest->charges_collection_status ?? 'pending') === 'done'
        ) {
            $this->creditCollectorWalletForCharges($loanRequest, $totalCharges);
        }

        if (array_key_exists('guarantors', $validated)) {
            $loanRequest->guarantors()->delete();

            foreach ($validated['guarantors'] ?? [] as $guarantor) {
                $loanRequest->guarantors()->create([
                    'name' => $guarantor['name'],
                    'nic' => $guarantor['nic'] ?? null,
                    'address' => $guarantor['address'] ?? null,
                    'contact_no' => $guarantor['contact_no'] ?? null,
                    'relationship' => $guarantor['relationship'] ?? null,
                ]);
            }
        }

        $customerName = trim((string) $loanRequest->customer_name);
        $nameParts = preg_split('/\s+/', $customerName, 2);
        $firstName = trim($nameParts[0] ?? 'Customer');
        $lastName = trim($nameParts[1] ?? 'Customer');

        $customer = Customer::query()
            ->where('nic_passport', $loanRequest->nic)
            ->first();

        if ($customer) {
            $customer->update([
                'first_name' => $firstName,
                'last_name' => $lastName,
                'phone' => $loanRequest->contact_no,
                'permanent_address' => $loanRequest->address,
                'current_address' => $loanRequest->address,
            ]);
        }

        return response()->json([
            'message' => 'Loan updated successfully.',
            'data' => $loanRequest->load([
                'route:id,name,code',
                'loanProduct',
                'center:id,name,code',
                'group:id,name,code',
                'guarantors',
                'documents',
            ]),
        ]);
    }

    public function updateLifecycle(Request $request, MicrofinanceLoanRequest $loanRequest)
    {
        $validated = $request->validate([
            'action' => 'required|in:hold,close',
            'reason' => 'nullable|string|max:1000',
        ]);

        $action = (string) $validated['action'];
        $status = strtolower((string) $loanRequest->status);

        if ($action === 'hold') {
            if (!in_array($status, ['approved', 'released'], true)) {
                return response()->json([
                    'message' => 'Only approved or released loans can be put on hold.'
                ], 422);
            }

            $loanRequest->status = 'hold';
            $loanRequest->due_date = null;
            $loanRequest->next_payment_date = null;
            $loanRequest->penalty_starts_on = null;
            $loanRequest->arrears_balance = 0;
            $loanRequest->hold_at = now();
            $loanRequest->hold_reason = $validated['reason'] ?? null;
            $loanRequest->save();

            return response()->json([
                'message' => 'Loan has been put on hold. Due date and arrears calculations are paused.',
                'data' => $loanRequest,
            ]);
        }

        if (!in_array($status, ['requested', 'approved', 'released', 'hold'], true)) {
            return response()->json([
                'message' => 'This loan cannot be marked as closed from its current status.'
            ], 422);
        }

        $loanRequest->status = 'closed';
        $loanRequest->due_date = null;
        $loanRequest->next_payment_date = null;
        $loanRequest->penalty_starts_on = null;
        $loanRequest->arrears_balance = 0;
        $loanRequest->closed_at = now();
        $loanRequest->closed_reason = $validated['reason'] ?? null;
        $loanRequest->save();

        return response()->json([
            'message' => 'Loan has been marked as closed.',
            'data' => $loanRequest,
        ]);
    }

    public function storeDocuments(Request $request, MicrofinanceLoanRequest $loanRequest)
    {
        $validated = $request->validate([
            'document_types' => 'required|array|min:1',
            'document_types.*' => 'required|string|max:120',
            'documents' => 'required|array|min:1',
            'documents.*' => 'required|file|max:10240',
        ]);

        $documentTypes = $validated['document_types'];
        $documents = $request->file('documents', []);

        if (count($documentTypes) !== count($documents)) {
            return response()->json([
                'message' => 'Document type count and uploaded file count must be equal.'
            ], 422);
        }

        $saved = [];

        foreach ($documents as $index => $file) {
            $path = $file->store(
                'microfinance/loan-requests/' . $loanRequest->id . '/documents',
                'public'
            );

            $saved[] = $loanRequest->documents()->create([
                'document_type' => $documentTypes[$index],
                'file_path' => $path,
                'original_name' => $file->getClientOriginalName(),
                'uploaded_by' => optional($request->user())->id,
            ]);
        }

        return response()->json([
            'message' => 'Documents uploaded successfully.',
            'data' => $saved,
        ], 201);
    }

    public function storeGuarantorMedia(Request $request, MicrofinanceLoanRequest $loanRequest, MicrofinanceLoanGuarantor $guarantor)
    {
        if ((int) $guarantor->mf_loan_request_id !== (int) $loanRequest->id) {
            return response()->json([
                'message' => 'Guarantor does not belong to this loan request.',
            ], 404);
        }

        $request->validate([
            'image' => 'nullable|file|mimes:jpg,jpeg,png,webp|max:5120',
            'signature' => 'nullable|file|mimes:jpg,jpeg,png,webp|max:5120',
        ]);

        if (!$request->hasFile('image') && !$request->hasFile('signature')) {
            return response()->json([
                'message' => 'At least one file is required: image or signature.',
            ], 422);
        }

        if ($request->hasFile('image')) {
            if (!empty($guarantor->image_path)) {
                Storage::delete($guarantor->image_path);
            }

            $imageFile = $request->file('image');
            $guarantor->image_path = $imageFile->store(
                'public/microfinance/loan-requests/' . $loanRequest->id . '/guarantors/' . $guarantor->id
            );
            $guarantor->image_original_name = $imageFile->getClientOriginalName();
        }

        if ($request->hasFile('signature')) {
            if (!empty($guarantor->signature_path)) {
                Storage::delete($guarantor->signature_path);
            }

            $signatureFile = $request->file('signature');
            $guarantor->signature_path = $signatureFile->store(
                'public/microfinance/loan-requests/' . $loanRequest->id . '/guarantors/' . $guarantor->id
            );
            $guarantor->signature_original_name = $signatureFile->getClientOriginalName();
        }

        $guarantor->save();

        return response()->json([
            'message' => 'Guarantor media uploaded successfully.',
            'data' => $guarantor,
        ], 201);
    }

    public function approve(Request $request, MicrofinanceLoanRequest $loanRequest)
    {
        if ($loanRequest->status !== 'requested') {
            return response()->json([
                'message' => 'Only requested loans can be approved.'
            ], 422);
        }

        $currentWorkflowStep = $this->resolveWorkflowStep($loanRequest);
        if ($currentWorkflowStep < self::WORKFLOW_FINAL_STEP) {
            return response()->json([
                'message' => sprintf(
                    'Loan must reach Step %d: %s before final approval.',
                    self::WORKFLOW_FINAL_STEP,
                    $this->workflowStepTitle(self::WORKFLOW_FINAL_STEP)
                )
            ], 422);
        }

        if (!$this->canPerformConfiguredStepAction($request->user(), $loanRequest, self::WORKFLOW_FINAL_STEP)) {
            return response()->json([
                'message' => 'You are not allowed to approve this loan based on current Action Center flow settings.'
            ], 403);
        }

        $penaltyRule = $this->resolveActiveMicrofinancePenaltyRule((string) ($loanRequest->penalty_scheme ?? 'daily_percentage'));
        if (!$penaltyRule) {
            return response()->json([
                'message' => 'Please configure an active penalty rule in Panelty settings before approving loans.'
            ], 422);
        }

        $validated = $request->validate([
            'approval_date' => ['nullable', 'date'],
            'next_payment_date' => ['nullable', 'date'],
            'loan_end_date' => ['nullable', 'date'],
        ]);

        $graceDays = max((int) ($loanRequest->penalty_grace_days ?? 2), 0);
        ['next_payment_date' => $nextPaymentDate, 'loan_end_date' => $loanEndDate] = $this->resolveApprovalSchedule($loanRequest, $validated);
        $dueDate = $nextPaymentDate;

        $penaltyStartsOn = (new \DateTimeImmutable($dueDate))
            ->modify('+' . ($graceDays + 1) . ' days')
            ->format('Y-m-d');

        $loanRequest->status = 'approved';
        $loanRequest->workflow_step = self::WORKFLOW_FINAL_STEP;
        $loanRequest->workflow_step_updated_at = now();
        if (trim((string) ($loanRequest->loan_code ?? '')) === '') {
            $this->assignUniqueLoanCode($loanRequest);
        }
        $loanRequest->next_payment_date = $nextPaymentDate;
        $loanRequest->setAttribute('due_date', $dueDate);
        $loanRequest->loan_end_date = $loanEndDate;
        $loanRequest->arrears_balance = 0;
        // Capital still owed starts at the loan amount (minus any capital already collected).
        // Reports and the asset value read loan_balance, so it must never stay empty on a running loan.
        if ($loanRequest->loan_balance === null) {
            $capitalCollected = (float) \App\Models\MicrofinanceLoanCollection::query()
                ->where('mf_loan_request_id', (int) $loanRequest->id)
                ->whereNull('deleted_at')
                ->sum('capital_amount');
            $loanRequest->loan_balance = round(max((float) ($loanRequest->loan_amount ?? 0) - $capitalCollected, 0), 2);
        }
        $loanRequest->penalty_rate = (float) ($penaltyRule['amount_or_rate'] ?? 0);
        $loanRequest->penalty_grace_days = $graceDays;
        $loanRequest->penalty_starts_on = $penaltyStartsOn;
        $loanRequest->save();

        return response()->json([
            'message' => 'Loan approved successfully.',
            'data' => $loanRequest->load([
                'route:id,name,code',
                'loanProduct',
                'center:id,name,code,meeting_day',
                'group:id,name,code',
                'guarantors',
            ]),
        ]);
    }

    public function directApprove(Request $request, MicrofinanceLoanRequest $loanRequest)
    {
        if (!in_array((string) ($loanRequest->status ?? ''), ['requested', 'hold'], true)) {
            return response()->json([
                'message' => 'Only requested or hold loans can be directly approved.'
            ], 422);
        }

        if (!$this->hasDirectGrantAccess($request->user())) {
            return response()->json([
                'message' => 'Direct approval is allowed only for Level 1 - Senior Management and Super Admin.'
            ], 403);
        }

        $penaltyRule = $this->resolveActiveMicrofinancePenaltyRule((string) ($loanRequest->penalty_scheme ?? 'daily_percentage'));
        if (!$penaltyRule) {
            return response()->json([
                'message' => 'Please configure an active penalty rule in Panelty settings before approving loans.'
            ], 422);
        }

        $validated = $request->validate([
            'approval_date' => ['nullable', 'date'],
            'next_payment_date' => ['nullable', 'date'],
            'loan_end_date' => ['nullable', 'date'],
        ]);

        $graceDays = max((int) ($loanRequest->penalty_grace_days ?? 2), 0);
        ['next_payment_date' => $nextPaymentDate, 'loan_end_date' => $loanEndDate] = $this->resolveApprovalSchedule($loanRequest, $validated);
        $dueDate = $nextPaymentDate;

        $penaltyStartsOn = (new \DateTimeImmutable($dueDate))
            ->modify('+' . ($graceDays + 1) . ' days')
            ->format('Y-m-d');

        $loanRequest->status = 'approved';
        $loanRequest->workflow_step = self::WORKFLOW_FINAL_STEP;
        $loanRequest->workflow_step_updated_at = now();
        if (trim((string) ($loanRequest->loan_code ?? '')) === '') {
            $this->assignUniqueLoanCode($loanRequest);
        }
        $loanRequest->next_payment_date = $nextPaymentDate;
        $loanRequest->setAttribute('due_date', $dueDate);
        $loanRequest->loan_end_date = $loanEndDate;
        $loanRequest->arrears_balance = 0;
        // Capital still owed starts at the loan amount (minus any capital already collected).
        // Reports and the asset value read loan_balance, so it must never stay empty on a running loan.
        if ($loanRequest->loan_balance === null) {
            $capitalCollected = (float) \App\Models\MicrofinanceLoanCollection::query()
                ->where('mf_loan_request_id', (int) $loanRequest->id)
                ->whereNull('deleted_at')
                ->sum('capital_amount');
            $loanRequest->loan_balance = round(max((float) ($loanRequest->loan_amount ?? 0) - $capitalCollected, 0), 2);
        }
        $loanRequest->penalty_rate = (float) ($penaltyRule['amount_or_rate'] ?? 0);
        $loanRequest->penalty_grace_days = $graceDays;
        $loanRequest->penalty_starts_on = $penaltyStartsOn;
        $loanRequest->save();

        return response()->json([
            'message' => 'Loan directly approved and granted successfully.',
            'data' => $loanRequest->load([
                'route:id,name,code',
                'loanProduct',
                'center:id,name,code,meeting_day',
                'group:id,name,code',
                'guarantors',
            ]),
        ]);
    }

    /**
     * Approval dates preview for the approvals screen. Uses the same rule as approve / direct approve.
     */
    public function approvalSchedulePreview(Request $request, MicrofinanceLoanRequest $loanRequest)
    {
        $validated = $request->validate([
            'approval_date' => ['nullable', 'date'],
            'next_payment_date' => ['nullable', 'date'],
            'loan_end_date' => ['nullable', 'date'],
        ]);

        $loanRequest->loadMissing('center:id,name,code,meeting_day');

        return response()->json([
            'data' => $this->resolveApprovalSchedule($loanRequest, $validated) + [
                'center_name' => $loanRequest->center?->name,
            ],
        ]);
    }

    /**
     * First payment date and loan end date at approval. One rule for approve, direct approve and the preview.
     *
     * Center loans (weekly / monthly) pay at the center meeting:
     * - weekly: first payment = the nearest meeting day after the approval date;
     * - monthly: first payment = the first meeting day on or after one month from approval.
     * Holidays are skipped (LoanScheduleCalendar). Staff may pick a later meeting date.
     * Other loans keep the plain rule: approval date + one step.
     *
     * @param  array<string, mixed>  $input  approval_date, next_payment_date, loan_end_date (all optional)
     * @return array{approval_base_date:string,next_payment_date:string,loan_end_date:string,meeting_day:?string,meeting_options:list<string>}
     */
    private function resolveApprovalSchedule(MicrofinanceLoanRequest $loanRequest, array $input): array
    {
        $approveDate = !empty($input['approval_date'])
            ? new \DateTimeImmutable((string) $input['approval_date'])
            : new \DateTimeImmutable(now((string) config('app.business_timezone', 'Asia/Colombo'))->toDateString());
        $refundOption = (string) $loanRequest->refund_option;
        $termCount = max((int) $loanRequest->terms_count, 1);

        $approvalBase = $approveDate;
        if (!empty($loanRequest->loan_request_date)) {
            try {
                $requestDate = new \DateTimeImmutable((string) $loanRequest->loan_request_date);
                if ($requestDate > $approveDate) {
                    $approvalBase = $requestDate;
                }
            } catch (\Throwable $e) {
                // keep approval date fallback
            }
        }

        $meetingDay = $this->centerLoanMeetingDay($loanRequest);
        if ($meetingDay === null) {
            $nextPaymentDate = !empty($input['next_payment_date'])
                ? (string) $input['next_payment_date']
                : $this->shiftByRefundOption($approvalBase, $refundOption, 1)->format('Y-m-d');
            $loanEndDate = !empty($input['loan_end_date'])
                ? (string) $input['loan_end_date']
                : $this->shiftByRefundOption(new \DateTimeImmutable($nextPaymentDate), $refundOption, max($termCount - 1, 0))->format('Y-m-d');

            return [
                'approval_base_date' => $approvalBase->format('Y-m-d'),
                'next_payment_date' => $nextPaymentDate,
                'loan_end_date' => $loanEndDate,
                'meeting_day' => null,
                'meeting_options' => [],
            ];
        }

        $calendar = new LoanScheduleCalendar();
        $start = $refundOption === 'week' ? $approvalBase->modify('+1 day') : $approvalBase->modify('+1 month');
        $firstMeeting = $calendar->alignToMeetingDay($start, $meetingDay);
        $options = [];
        for ($i = 0; $i < 6; $i++) {
            $options[] = $calendar->skipHolidays($firstMeeting->modify('+' . (7 * $i) . ' days'))->format('Y-m-d');
        }
        $options = array_values(array_unique($options));

        $nextPaymentDate = $options[0];
        if (!empty($input['next_payment_date'])) {
            $requested = (new \DateTimeImmutable((string) $input['next_payment_date']))->format('Y-m-d');
            if (!in_array($requested, $options, true)) {
                $requested = $calendar->normalize(new \DateTimeImmutable($requested), $refundOption, $meetingDay)->format('Y-m-d');
            }
            if ($requested >= $options[0]) {
                $nextPaymentDate = $requested;
            }
        }

        $loanEndDate = $calendar->shift(new \DateTimeImmutable($nextPaymentDate), $refundOption, $termCount - 1, $meetingDay)->format('Y-m-d');
        if (!empty($input['loan_end_date'])) {
            $requestedEnd = (new \DateTimeImmutable((string) $input['loan_end_date']))->format('Y-m-d');
            if ($requestedEnd !== $loanEndDate) {
                $requestedEnd = $calendar->normalize(new \DateTimeImmutable($requestedEnd), $refundOption, $meetingDay)->format('Y-m-d');
            }
            if ($requestedEnd >= $nextPaymentDate) {
                $loanEndDate = $requestedEnd;
            }
        }

        return [
            'approval_base_date' => $approvalBase->format('Y-m-d'),
            'next_payment_date' => $nextPaymentDate,
            'loan_end_date' => $loanEndDate,
            'meeting_day' => $meetingDay,
            'meeting_options' => $options,
        ];
    }

    /** Meeting day of a weekly / monthly center loan, or null when the loan does not pay at a center meeting. */
    private function centerLoanMeetingDay(MicrofinanceLoanRequest $loanRequest): ?string
    {
        if ((string) $loanRequest->loan_scope !== 'center_loan' || !in_array((string) $loanRequest->refund_option, ['week', 'month'], true)) {
            return null;
        }

        $meetingDay = strtolower(trim((string) optional($loanRequest->center)->meeting_day));

        return in_array($meetingDay, ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'], true) ? $meetingDay : null;
    }

    private function alignDateToMeetingDay(string $date, string $meetingDay): string
    {
        $normalizedDay = strtolower(trim($meetingDay));
        if ($normalizedDay === '') {
            return $date;
        }

        $dayMap = [
            'sunday' => 0,
            'monday' => 1,
            'tuesday' => 2,
            'wednesday' => 3,
            'thursday' => 4,
            'friday' => 5,
            'saturday' => 6,
        ];

        if (!array_key_exists($normalizedDay, $dayMap)) {
            return $date;
        }

        try {
            $cursor = new \DateTimeImmutable($date);
        } catch (\Throwable $e) {
            return $date;
        }

        $targetDow = $dayMap[$normalizedDay];
        $currentDow = (int) $cursor->format('w');
        $delta = ($targetDow - $currentDow + 7) % 7;

        return $cursor->modify('+' . $delta . ' days')->format('Y-m-d');
    }

    private function alignDateToUpcomingMeetingDay(string $date, string $meetingDay): string
    {
        $aligned = $this->alignDateToMeetingDay($date, $meetingDay);

        try {
            $original = new \DateTimeImmutable($date);
            $next = new \DateTimeImmutable($aligned);
        } catch (\Throwable $e) {
            return $aligned;
        }

        if ($next < $original) {
            return $next->modify('+7 days')->format('Y-m-d');
        }

        return $aligned;
    }

    public function reject(Request $request, MicrofinanceLoanRequest $loanRequest)
    {
        $validated = $request->validate([
            'rejection_reason' => 'nullable|string|max:1000',
        ]);

        if ($loanRequest->status !== 'requested') {
            return response()->json([
                'message' => 'Only requested loans can be rejected.'
            ], 422);
        }

        $currentStep = $this->resolveWorkflowStep($loanRequest);
        if (!$this->canPerformConfiguredStepAction($request->user(), $loanRequest, $currentStep)) {
            return response()->json([
                'message' => 'You are not allowed to reject this loan based on current Action Center flow settings.'
            ], 403);
        }

        $result = DB::transaction(function () use ($loanRequest, $validated) {
            $lockedLoanRequest = MicrofinanceLoanRequest::query()
                ->where('id', (int) $loanRequest->id)
                ->lockForUpdate()
                ->firstOrFail();

            if ($lockedLoanRequest->status !== 'requested') {
                return [
                    'ok' => false,
                    'message' => 'Only requested loans can be rejected.',
                    'status' => 422,
                ];
            }

            $lockedLoanRequest->status = 'rejected';
            $lockedLoanRequest->rejection_reason = $validated['rejection_reason'] ?? null;
            $lockedLoanRequest->rejected_at = now();
            $lockedLoanRequest->save();

            $totalCharges = (float) ($lockedLoanRequest->document_charges ?? 0)
                + (float) ($lockedLoanRequest->extra_document_charges ?? 0)
                + (float) ($lockedLoanRequest->stamp_charges ?? 0)
                + (float) ($lockedLoanRequest->insurance_charges ?? 0);

            $refunded = false;
            if (
                in_array((string) ($lockedLoanRequest->charge_payment_mode ?? ''), ['hand_cash', 'wallet'], true)
                && (string) ($lockedLoanRequest->charges_collection_status ?? 'pending') === 'done'
            ) {
                $refunded = $this->refundCollectorWalletForCharges($lockedLoanRequest, $totalCharges);
            }

            return [
                'ok' => true,
                'message' => $refunded
                    ? 'Loan rejected successfully. Charges refunded to collector wallet.'
                    : 'Loan rejected successfully.',
                'data' => $lockedLoanRequest,
                'refund' => [
                    'attempted' => $totalCharges > 0,
                    'refunded' => $refunded,
                    'amount' => round($totalCharges, 2),
                ],
            ];
        });

        if (empty($result['ok'])) {
            return response()->json([
                'message' => $result['message'] ?? 'Unable to reject loan.',
            ], (int) ($result['status'] ?? 422));
        }

        return response()->json([
            'message' => $result['message'],
            'data' => $result['data'],
            'refund' => $result['refund'],
        ]);
    }

    public function requestDocuments(Request $request, MicrofinanceLoanRequest $loanRequest)
    {
        $validated = $request->validate([
            'document_request_note' => 'nullable|string|max:1000',
        ]);

        if ($loanRequest->status !== 'requested') {
            return response()->json([
                'message' => 'Document request can be sent only for requested loans.'
            ], 422);
        }

        $currentStep = $this->resolveWorkflowStep($loanRequest);
        if (!$this->canPerformConfiguredStepAction($request->user(), $loanRequest, $currentStep)) {
            return response()->json([
                'message' => 'You are not allowed to request documents for this loan.'
            ], 403);
        }

        $loanRequest->documents_requested = true;
        $loanRequest->document_request_note = $validated['document_request_note'] ?? null;
        $loanRequest->document_requested_at = now();
        $loanRequest->save();

        return response()->json([
            'message' => 'Document request has been marked for this loan.',
            'data' => $loanRequest,
        ]);
    }

    public function advanceWorkflowStep(Request $request, MicrofinanceLoanRequest $loanRequest)
    {
        $actorUser = $request->user();
        $currentStep = $this->resolveWorkflowStep($loanRequest);
        $canStepConfigured = $this->canPerformConfiguredStepAction($actorUser, $loanRequest, $currentStep);
        $canRequesterAdvance = $this->canLoanRequesterAdvanceStepOne($actorUser, $loanRequest);
        $canCreditOfficerAdvance = $this->canCreditOfficerAdvanceStepOne($actorUser, $loanRequest);

        if (!$canStepConfigured && !$canRequesterAdvance && !$canCreditOfficerAdvance) {
            return response()->json([
                'message' => 'You are not allowed to move this workflow step based on current Action Center flow settings.'
            ], 403);
        }

        if (!in_array($loanRequest->status, ['requested', 'hold'], true)) {
            return response()->json([
                'message' => 'Only requested or hold loans can be moved to the next workflow step.'
            ], 422);
        }

        $actor = $actorUser;

        $result = DB::transaction(function () use ($loanRequest, $actor) {
            $lockedLoan = MicrofinanceLoanRequest::query()
                ->where('id', (int) $loanRequest->id)
                ->lockForUpdate()
                ->firstOrFail();

            $currentStep = $this->resolveWorkflowStep($lockedLoan);
            if ($currentStep >= self::WORKFLOW_FINAL_STEP) {
                return [
                    'ok' => false,
                    'status' => 422,
                    'message' => 'Loan is already at the final workflow step (Grant).',
                ];
            }

            if ($currentStep === 7) {
                $balanceResult = $this->applyCashWithdrawalToBranchMainAccount($lockedLoan);
                if (empty($balanceResult['ok'])) {
                    return [
                        'ok' => false,
                        'status' => (int) ($balanceResult['status'] ?? 422),
                        'message' => (string) ($balanceResult['message'] ?? 'Unable to update Branch Main Account for cash withdrawal.'),
                    ];
                }
            }

            $nextStep = $currentStep + 1;
            if ($lockedLoan->status === 'hold') {
                $lockedLoan->status = 'requested';
                $lockedLoan->hold_at = null;
                $lockedLoan->hold_reason = null;
            }
            $lockedLoan->workflow_step = $nextStep;
            $lockedLoan->workflow_step_updated_at = now();
            $lockedLoan->save();

            $this->notifyWorkflowStepTransition($lockedLoan, $currentStep, $nextStep, $actor instanceof User ? $actor : null);

            return [
                'ok' => true,
                'message' => sprintf('Loan moved to Step %d: %s.', $nextStep, $this->workflowStepTitle($nextStep)),
                'data' => $lockedLoan,
                'from_step' => $currentStep,
                'to_step' => $nextStep,
            ];
        });

        if (empty($result['ok'])) {
            return response()->json([
                'message' => $result['message'] ?? 'Unable to move workflow step.',
            ], (int) ($result['status'] ?? 422));
        }

        return response()->json([
            'message' => $result['message'],
            'data' => $result['data'],
            'from_step' => $result['from_step'],
            'to_step' => $result['to_step'],
        ]);
    }

    public function markAsCalled(Request $request, MicrofinanceLoanRequest $loanRequest)
    {
        $actorUser = $request->user();
        if (!$this->canCreditOfficerHandlePendingCallConfirmation($actorUser, $loanRequest)) {
            return response()->json([
                'message' => 'You are not allowed to mark calls for this workflow step based on current Action Center flow settings.'
            ], 403);
        }

        if (!in_array($loanRequest->status, ['requested', 'hold'], true)) {
            return response()->json([
                'message' => 'Only requested or hold loans can be marked as called.'
            ], 422);
        }

        $validated = $request->validate([
            'no_of_times_called' => 'required|integer|min:1|max:1000',
            'answered_by_customer' => 'required|boolean',
            'answered_by_spouse' => 'required|boolean',
            'customer_contact_no' => 'nullable|string|max:50',
            'spouse_contact_no' => 'nullable|string|max:50',
            'customer_full_name' => 'required|string|max:255',
            'nic_or_dob' => 'required|string|max:255',
            'loan_amount' => 'required|numeric|min:0',
            'given_date' => 'required|date',
            'business_details' => 'nullable|string|max:2000',
            'repayment_card_given' => 'required|in:yes,no',
            'special_notes' => 'nullable|string|max:2000',
            'disbursement_otp' => 'nullable|string|max:255',
            'business_type' => 'nullable|string|max:255',
            'called_date' => 'required|date',
        ]);

        $actor = $actorUser;

        $result = DB::transaction(function () use ($loanRequest, $validated, $actor) {
            $lockedLoan = MicrofinanceLoanRequest::query()
                ->where('id', (int) $loanRequest->id)
                ->lockForUpdate()
                ->firstOrFail();

            $currentStep = $this->resolveWorkflowStep($lockedLoan);
            if ($currentStep !== 2) {
                return [
                    'ok' => false,
                    'status' => 422,
                    'message' => sprintf('Mark as Called is only allowed in Step 2. Current step is %d.', $currentStep),
                ];
            }

            $payload = [
                'no_of_times_called' => (int) $validated['no_of_times_called'],
                'answered_by_customer' => (bool) $validated['answered_by_customer'],
                'answered_by_spouse' => (bool) $validated['answered_by_spouse'],
                'customer_contact_no' => trim((string) ($validated['customer_contact_no'] ?? '')),
                'spouse_contact_no' => trim((string) ($validated['spouse_contact_no'] ?? '')),
                'customer_full_name' => trim((string) $validated['customer_full_name']),
                'nic_or_dob' => trim((string) $validated['nic_or_dob']),
                'loan_amount' => round((float) $validated['loan_amount'], 2),
                'given_date' => (string) $validated['given_date'],
                'business_details' => trim((string) ($validated['business_details'] ?? '')),
                'repayment_card_given' => (string) $validated['repayment_card_given'],
                'special_notes' => trim((string) ($validated['special_notes'] ?? '')),
                'disbursement_otp' => trim((string) ($validated['disbursement_otp'] ?? '')),
                'business_type' => trim((string) ($validated['business_type'] ?? '')),
                'called_date' => (string) $validated['called_date'],
                'marked_by_user_id' => (int) ($actor?->id ?? 0),
                'marked_by_name' => trim((string) ($actor?->name ?? '')),
                'marked_at' => now()->toDateTimeString(),
            ];

            $nextStep = 3;
            $lockedLoan->call_confirmation_payload = $payload;
            $lockedLoan->call_confirmed_at = now();
            $lockedLoan->status = 'requested';
            $lockedLoan->workflow_step = $nextStep;
            $lockedLoan->workflow_step_updated_at = now();
            $lockedLoan->save();

            $this->notifyWorkflowStepTransition($lockedLoan, $currentStep, $nextStep, $actor instanceof User ? $actor : null);

            return [
                'ok' => true,
                'message' => sprintf('Call confirmation saved and moved to Step %d: %s.', $nextStep, $this->workflowStepTitle($nextStep)),
                'data' => $lockedLoan,
                'from_step' => $currentStep,
                'to_step' => $nextStep,
            ];
        });

        if (empty($result['ok'])) {
            return response()->json([
                'message' => $result['message'] ?? 'Unable to save call confirmation.',
            ], (int) ($result['status'] ?? 422));
        }

        return response()->json([
            'message' => $result['message'],
            'data' => $result['data'],
            'from_step' => $result['from_step'],
            'to_step' => $result['to_step'],
        ]);
    }

    public function approveBmStep(Request $request, MicrofinanceLoanRequest $loanRequest)
    {
        if (!$this->canPerformConfiguredStepAction($request->user(), $loanRequest, 3)) {
            return response()->json([
                'message' => 'You are not allowed to complete BM approval based on current Action Center flow settings.'
            ], 403);
        }

        if (!in_array($loanRequest->status, ['requested', 'hold'], true)) {
            return response()->json([
                'message' => 'Only requested or hold loans can be BM approved.'
            ], 422);
        }

        $validated = $request->validate([
            'bm_comments' => 'required|string|max:2000',
            'bm_additional_notes' => 'nullable|string|max:2000',
        ]);

        $actor = $request->user();

        $result = DB::transaction(function () use ($loanRequest, $validated, $actor) {
            $lockedLoan = MicrofinanceLoanRequest::query()
                ->where('id', (int) $loanRequest->id)
                ->lockForUpdate()
                ->firstOrFail();

            $currentStep = $this->resolveWorkflowStep($lockedLoan);
            if ($currentStep !== 3) {
                return [
                    'ok' => false,
                    'status' => 422,
                    'message' => sprintf('BM approval is only allowed in Step 3. Current step is %d.', $currentStep),
                ];
            }

            if ($lockedLoan->status === 'hold') {
                $lockedLoan->status = 'requested';
                $lockedLoan->hold_at = null;
                $lockedLoan->hold_reason = null;
            }

            $nextStep = 4;
            $lockedLoan->bm_approval_payload = [
                'bm_comments' => trim((string) $validated['bm_comments']),
                'bm_additional_notes' => trim((string) ($validated['bm_additional_notes'] ?? '')),
                'approved_by_user_id' => (int) ($actor?->id ?? 0),
                'approved_by_name' => trim((string) ($actor?->name ?? '')),
                'approved_at' => now()->toDateTimeString(),
            ];
            $lockedLoan->bm_approved_at = now();
            $lockedLoan->workflow_step = $nextStep;
            $lockedLoan->workflow_step_updated_at = now();
            $lockedLoan->save();

            $this->notifyWorkflowStepTransition($lockedLoan, $currentStep, $nextStep, $actor instanceof User ? $actor : null);

            return [
                'ok' => true,
                'message' => 'Branch Manager approval saved and moved to Head Office approval step.',
                'data' => $lockedLoan,
                'from_step' => $currentStep,
                'to_step' => $nextStep,
            ];
        });

        if (empty($result['ok'])) {
            return response()->json([
                'message' => $result['message'] ?? 'Unable to complete BM approval.',
            ], (int) ($result['status'] ?? 422));
        }

        return response()->json([
            'message' => $result['message'],
            'data' => $result['data'],
            'from_step' => $result['from_step'],
            'to_step' => $result['to_step'],
        ]);
    }

    public function completeCashAllocationStep(Request $request, MicrofinanceLoanRequest $loanRequest)
    {
        if (!$this->canPerformConfiguredStepAction($request->user(), $loanRequest, 5)) {
            return response()->json([
                'message' => 'You are not allowed to complete cash allocation based on current Action Center flow settings.'
            ], 403);
        }

        if (!in_array($loanRequest->status, ['requested', 'hold'], true)) {
            return response()->json([
                'message' => 'Only requested or hold loans can complete cash allocation.'
            ], 422);
        }

        $validated = $request->validate([
            'branch_name' => 'required|string|max:255',
            'today_cash_requirement' => 'required|numeric|min:0',
            'tomorrow_cash_requirement' => 'required|numeric|min:0',
            'today_allocation_amount' => 'required|numeric|min:0',
            'tomorrow_allocation_amount' => 'required|numeric|min:0',
        ]);

        $actor = $request->user();

        $result = DB::transaction(function () use ($loanRequest, $validated, $actor) {
            $lockedLoan = MicrofinanceLoanRequest::query()
                ->where('id', (int) $loanRequest->id)
                ->lockForUpdate()
                ->firstOrFail();

            $currentStep = $this->resolveWorkflowStep($lockedLoan);
            if ($currentStep !== 5) {
                return [
                    'ok' => false,
                    'status' => 422,
                    'message' => sprintf('Cash allocation is only allowed in Step 5. Current step is %d.', $currentStep),
                ];
            }

            if ($lockedLoan->status === 'hold') {
                $lockedLoan->status = 'requested';
                $lockedLoan->hold_at = null;
                $lockedLoan->hold_reason = null;
            }

            $nextStep = 6;
            $lockedLoan->cash_allocation_payload = [
                'branch_name' => trim((string) $validated['branch_name']),
                'today_cash_requirement' => round((float) $validated['today_cash_requirement'], 2),
                'tomorrow_cash_requirement' => round((float) $validated['tomorrow_cash_requirement'], 2),
                'today_allocation_amount' => round((float) $validated['today_allocation_amount'], 2),
                'tomorrow_allocation_amount' => round((float) $validated['tomorrow_allocation_amount'], 2),
                'allocated_by_user_id' => (int) ($actor?->id ?? 0),
                'allocated_by_name' => trim((string) ($actor?->name ?? '')),
                'allocated_at' => now()->toDateTimeString(),
            ];
            $lockedLoan->cash_allocated_at = now();
            $lockedLoan->workflow_step = $nextStep;
            $lockedLoan->workflow_step_updated_at = now();
            $lockedLoan->save();

            $this->notifyWorkflowStepTransition($lockedLoan, $currentStep, $nextStep, $actor instanceof User ? $actor : null);

            return [
                'ok' => true,
                'message' => 'Cash allocation saved and moved to Cash Request step.',
                'data' => $lockedLoan,
                'from_step' => $currentStep,
                'to_step' => $nextStep,
            ];
        });

        if (empty($result['ok'])) {
            return response()->json([
                'message' => $result['message'] ?? 'Unable to complete cash allocation.',
            ], (int) ($result['status'] ?? 422));
        }

        return response()->json([
            'message' => $result['message'],
            'data' => $result['data'],
            'from_step' => $result['from_step'],
            'to_step' => $result['to_step'],
        ]);
    }

    public function confirmSecondCallStep(Request $request, MicrofinanceLoanRequest $loanRequest)
    {
        if (!$this->canPerformConfiguredStepAction($request->user(), $loanRequest, 8)) {
            return response()->json([
                'message' => 'You are not allowed to complete second call confirmation based on current Action Center flow settings.'
            ], 403);
        }

        if (!in_array($loanRequest->status, ['requested', 'hold'], true)) {
            return response()->json([
                'message' => 'Only requested or hold loans can complete second call confirmation.'
            ], 422);
        }

        $validated = $request->validate([
            'customer_full_name' => 'required|string|max:255',
            'nic_number' => 'required|string|max:255',
            'registered_mobile_number' => 'required|string|max:50',
            'date_of_birth' => 'nullable|string|max:255',
            'address' => 'required|string|max:1000',
            'loan_amount' => 'required|numeric|min:0',
            'loan_purpose' => 'nullable|string|max:1000',
            'loan_term' => 'required|string|max:255',
            'installment' => 'required|numeric|min:0',
            'payment_frequency' => 'required|string|max:100',
            'interest_rate' => 'required|numeric|min:0',
            'first_payment_date' => 'nullable|string|max:255',
            'number_of_installments' => 'required|integer|min:1',
            'confirm_customer_full_name' => 'accepted',
            'confirm_nic_number' => 'accepted',
            'confirm_registered_mobile_number' => 'accepted',
            'confirm_date_of_birth' => 'accepted',
            'confirm_address' => 'accepted',
            'confirm_loan_amount' => 'accepted',
            'confirm_loan_purpose' => 'accepted',
            'confirm_loan_term' => 'accepted',
            'confirm_installment' => 'accepted',
            'confirm_payment_frequency' => 'accepted',
            'confirm_interest_rate' => 'accepted',
            'confirm_first_payment_date' => 'accepted',
            'confirm_number_of_installments' => 'accepted',
        ]);

        $actor = $request->user();

        $result = DB::transaction(function () use ($loanRequest, $validated, $actor) {
            $lockedLoan = MicrofinanceLoanRequest::query()
                ->where('id', (int) $loanRequest->id)
                ->lockForUpdate()
                ->firstOrFail();

            $currentStep = $this->resolveWorkflowStep($lockedLoan);
            if ($currentStep !== 8) {
                return [
                    'ok' => false,
                    'status' => 422,
                    'message' => sprintf('Second call confirmation is only allowed in Step 8. Current step is %d.', $currentStep),
                ];
            }

            if ($lockedLoan->status === 'hold') {
                $lockedLoan->status = 'requested';
                $lockedLoan->hold_at = null;
                $lockedLoan->hold_reason = null;
            }

            $nextStep = 9;
            $lockedLoan->second_call_confirmation_payload = [
                'customer_full_name' => trim((string) $validated['customer_full_name']),
                'nic_number' => trim((string) $validated['nic_number']),
                'registered_mobile_number' => trim((string) $validated['registered_mobile_number']),
                'date_of_birth' => trim((string) ($validated['date_of_birth'] ?? '')),
                'address' => trim((string) $validated['address']),
                'loan_amount' => round((float) $validated['loan_amount'], 2),
                'loan_purpose' => trim((string) ($validated['loan_purpose'] ?? '')),
                'loan_term' => trim((string) $validated['loan_term']),
                'installment' => round((float) $validated['installment'], 2),
                'payment_frequency' => trim((string) $validated['payment_frequency']),
                'interest_rate' => round((float) $validated['interest_rate'], 2),
                'first_payment_date' => trim((string) ($validated['first_payment_date'] ?? '')),
                'number_of_installments' => (int) $validated['number_of_installments'],
                'confirmations' => [
                    'customer_full_name' => true,
                    'nic_number' => true,
                    'registered_mobile_number' => true,
                    'date_of_birth' => true,
                    'address' => true,
                    'loan_amount' => true,
                    'loan_purpose' => true,
                    'loan_term' => true,
                    'installment' => true,
                    'payment_frequency' => true,
                    'interest_rate' => true,
                    'first_payment_date' => true,
                    'number_of_installments' => true,
                ],
                'confirmed_by_user_id' => (int) ($actor?->id ?? 0),
                'confirmed_by_name' => trim((string) ($actor?->name ?? '')),
                'confirmed_at' => now()->toDateTimeString(),
            ];
            $lockedLoan->second_call_confirmed_at = now();
            $lockedLoan->workflow_step = $nextStep;
            $lockedLoan->workflow_step_updated_at = now();
            $lockedLoan->save();

            $this->notifyWorkflowStepTransition($lockedLoan, $currentStep, $nextStep, $actor instanceof User ? $actor : null);

            return [
                'ok' => true,
                'message' => 'Second call confirmation saved and moved to Step 9: Loan Signature Check.',
                'data' => $lockedLoan,
                'from_step' => $currentStep,
                'to_step' => $nextStep,
            ];
        });

        if (empty($result['ok'])) {
            return response()->json([
                'message' => $result['message'] ?? 'Unable to complete second call confirmation.',
            ], (int) ($result['status'] ?? 422));
        }

        return response()->json([
            'message' => $result['message'],
            'data' => $result['data'],
            'from_step' => $result['from_step'],
            'to_step' => $result['to_step'],
        ]);
    }

    public function confirmDocumentVerificationStep(Request $request, MicrofinanceLoanRequest $loanRequest)
    {
        if (!$this->canPerformConfiguredStepAction($request->user(), $loanRequest, 10)) {
            return response()->json([
                'message' => 'You are not allowed to complete document verification based on current Action Center flow settings.'
            ], 403);
        }

        if (!in_array($loanRequest->status, ['requested', 'hold'], true)) {
            return response()->json([
                'message' => 'Only requested or hold loans can complete document verification.'
            ], 422);
        }

        $validated = $request->validate([
            'documents' => 'required|array',
            'documents.customer_national_id' => 'required|array',
            'documents.passport' => 'required|array',
            'documents.driving_license' => 'required|array',
            'documents.bank_statements' => 'required|array',
            'documents.epf_reports' => 'required|array',
            'documents.tax_returns' => 'required|array',
            'documents.paysheets' => 'required|array',
            'documents.business_documents' => 'required|array',
            'documents.guarantor_image' => 'required|array',
            'documents.guarantor_signature' => 'required|array',
            'documents.customer_national_id.confirmed' => 'required|boolean',
            'documents.passport.confirmed' => 'required|boolean',
            'documents.driving_license.confirmed' => 'required|boolean',
            'documents.bank_statements.confirmed' => 'required|boolean',
            'documents.epf_reports.confirmed' => 'required|boolean',
            'documents.tax_returns.confirmed' => 'required|boolean',
            'documents.paysheets.confirmed' => 'required|boolean',
            'documents.business_documents.confirmed' => 'required|boolean',
            'documents.guarantor_image.confirmed' => 'required|boolean',
            'documents.guarantor_signature.confirmed' => 'required|boolean',
            'documents.customer_national_id.not_required' => 'required|boolean',
            'documents.passport.not_required' => 'required|boolean',
            'documents.driving_license.not_required' => 'required|boolean',
            'documents.bank_statements.not_required' => 'required|boolean',
            'documents.epf_reports.not_required' => 'required|boolean',
            'documents.tax_returns.not_required' => 'required|boolean',
            'documents.paysheets.not_required' => 'required|boolean',
            'documents.business_documents.not_required' => 'required|boolean',
            'documents.guarantor_image.not_required' => 'required|boolean',
            'documents.guarantor_signature.not_required' => 'required|boolean',
            'documents.customer_national_id.available' => 'required|boolean',
            'documents.passport.available' => 'required|boolean',
            'documents.driving_license.available' => 'required|boolean',
            'documents.bank_statements.available' => 'required|boolean',
            'documents.epf_reports.available' => 'required|boolean',
            'documents.tax_returns.available' => 'required|boolean',
            'documents.paysheets.available' => 'required|boolean',
            'documents.business_documents.available' => 'required|boolean',
            'documents.guarantor_image.available' => 'required|boolean',
            'documents.guarantor_signature.available' => 'required|boolean',
            'documents.customer_national_id.label' => 'required|string|max:255',
            'documents.passport.label' => 'required|string|max:255',
            'documents.driving_license.label' => 'required|string|max:255',
            'documents.bank_statements.label' => 'required|string|max:255',
            'documents.epf_reports.label' => 'required|string|max:255',
            'documents.tax_returns.label' => 'required|string|max:255',
            'documents.paysheets.label' => 'required|string|max:255',
            'documents.business_documents.label' => 'required|string|max:255',
            'documents.guarantor_image.label' => 'required|string|max:255',
            'documents.guarantor_signature.label' => 'required|string|max:255',
            'documents.customer_national_id.url' => 'nullable|string|max:2048',
            'documents.passport.url' => 'nullable|string|max:2048',
            'documents.driving_license.url' => 'nullable|string|max:2048',
            'documents.bank_statements.url' => 'nullable|string|max:2048',
            'documents.epf_reports.url' => 'nullable|string|max:2048',
            'documents.tax_returns.url' => 'nullable|string|max:2048',
            'documents.paysheets.url' => 'nullable|string|max:2048',
            'documents.business_documents.url' => 'nullable|string|max:2048',
            'documents.guarantor_image.url' => 'nullable|string|max:2048',
            'documents.guarantor_signature.url' => 'nullable|string|max:2048',
        ]);

        $documents = $validated['documents'];
        $nationalIdVerified = (bool) ($documents['customer_national_id']['confirmed'] ?? false);
        $nationalIdAvailable = (bool) ($documents['customer_national_id']['available'] ?? false);

        foreach ($documents as $key => $item) {
            $confirmed = (bool) ($item['confirmed'] ?? false);
            $notRequired = (bool) ($item['not_required'] ?? false);
            $available = (bool) ($item['available'] ?? false);
            $label = trim((string) ($item['label'] ?? $key));

            if (!$confirmed && !$notRequired) {
                if (
                    in_array($key, ['passport', 'driving_license'], true)
                    && $nationalIdVerified
                    && $nationalIdAvailable
                ) {
                    // Passport and driving license are optional when NIC is verified.
                } else {
                    return response()->json([
                        'message' => sprintf('%s must be either verified or marked as not required.', $label),
                    ], 422);
                }
            }

            if (!$available && !$notRequired) {
                if (
                    in_array($key, ['passport', 'driving_license'], true)
                    && $nationalIdVerified
                    && $nationalIdAvailable
                ) {
                    continue;
                }

                return response()->json([
                    'message' => sprintf('%s is missing. Upload it or mark as not required.', $label),
                ], 422);
            }
        }

        $actor = $request->user();

        $result = DB::transaction(function () use ($loanRequest, $validated, $actor) {
            $lockedLoan = MicrofinanceLoanRequest::query()
                ->where('id', (int) $loanRequest->id)
                ->lockForUpdate()
                ->firstOrFail();

            $currentStep = $this->resolveWorkflowStep($lockedLoan);
            if ($currentStep !== 10) {
                return [
                    'ok' => false,
                    'status' => 422,
                    'message' => sprintf('Document verification is only allowed in Step 10. Current step is %d.', $currentStep),
                ];
            }

            if ($lockedLoan->status === 'hold') {
                $lockedLoan->status = 'requested';
                $lockedLoan->hold_at = null;
                $lockedLoan->hold_reason = null;
            }

            $documentPayload = [];
            foreach ($validated['documents'] as $key => $item) {
                $documentPayload[$key] = [
                    'label' => trim((string) ($item['label'] ?? '')),
                    'available' => (bool) ($item['available'] ?? false),
                    'confirmed' => (bool) ($item['confirmed'] ?? false),
                    'not_required' => (bool) ($item['not_required'] ?? false),
                    'url' => trim((string) ($item['url'] ?? '')),
                ];
            }

            $nextStep = 11;
            $lockedLoan->document_verification_payload = [
                'documents' => $documentPayload,
                'verified_by_user_id' => (int) ($actor?->id ?? 0),
                'verified_by_name' => trim((string) ($actor?->name ?? '')),
                'verified_at' => now()->toDateTimeString(),
            ];
            $lockedLoan->document_verified_at = now();
            $lockedLoan->workflow_step = $nextStep;
            $lockedLoan->workflow_step_updated_at = now();
            $lockedLoan->save();

            $this->notifyWorkflowStepTransition($lockedLoan, $currentStep, $nextStep, $actor instanceof User ? $actor : null);

            return [
                'ok' => true,
                'message' => 'Document verification saved and moved to Step 11: Insurance Request.',
                'data' => $lockedLoan,
                'from_step' => $currentStep,
                'to_step' => $nextStep,
            ];
        });

        if (empty($result['ok'])) {
            return response()->json([
                'message' => $result['message'] ?? 'Unable to complete document verification.',
            ], (int) ($result['status'] ?? 422));
        }

        return response()->json([
            'message' => $result['message'],
            'data' => $result['data'],
            'from_step' => $result['from_step'],
            'to_step' => $result['to_step'],
        ]);
    }

    private function downloadLoanDocumentByTemplate(MicrofinanceLoanRequest $loanRequest, string $templateType, string $filePrefix)
    {
        $companyId = (int) ($loanRequest->branch_id ?: 0);
        if ($companyId <= 0) {
            Log::warning('Download loan document failed: No company ID for loan request', [
                'loan_id' => $loanRequest->id,
                'template_type' => $templateType,
            ]);
            return response()->json([
                'message' => 'Company is not linked to this loan request.'
            ], 422);
        }

        // Microfinance's own template first (e.g. mf_loan_agreement), then the shared old type.
        $template = CompanyDocumentTemplate::activeFor($companyId, $templateType);

        if (!$template) {
            Log::warning('Download loan document failed: No active template found', [
                'company_id' => $companyId,
                'loan_id' => $loanRequest->id,
                'template_type' => $templateType,
            ]);
            return response()->json([
                'message' => 'Active template not found for this company.'
            ], 404);
        }

        if (!Storage::disk('public')->exists($template->file_path)) {
            Log::error('Download loan document failed: Template file not found', [
                'template_id' => $template->id,
                'file_path' => $template->file_path,
                'loan_id' => $loanRequest->id,
                'template_type' => $templateType,
            ]);
            return response()->json([
                'message' => 'Template file does not exist in storage.'
            ], 404);
        }

        $inputPath = Storage::disk('public')->path($template->file_path);
        $placeholderKeys = $this->extractPlaceholdersFromDocx($inputPath);
        $templateText = $this->extractTemplateTextFromDocx($inputPath);

        Log::info('Download loan document processing', [
            'loan_id' => $loanRequest->id,
            'template_id' => $template->id,
            'template_type' => $templateType,
            'placeholders_found' => count($placeholderKeys),
            'placeholder_keys' => $placeholderKeys,
            'template_text_length' => strlen($templateText),
        ]);

        if ($templateText === '') {
            return response()->json([
                'message' => 'Template text could not be extracted for AI processing.'
            ], 422);
        }

        $loanData = $this->buildLoanAgreementVariables($loanRequest->load(['route:id,name,code', 'center:id,name,code', 'group:id,name,code']));
        $company = Company::query()->find($companyId);

        if ($company) {
            $loanData['lender_name'] = (string) ($company->name ?? '');
            $loanData['lender_address'] = (string) ($company->address ?? '');
            $loanData['lender_phone'] = (string) ($company->phone ?? '');
            $loanData['company_name'] = (string) ($company->name ?? '');
            $loanData['company_address'] = (string) ($company->address ?? '');
            $loanData['company_phone'] = (string) ($company->phone ?? '');
            $loanData['company_email'] = (string) ($company->email ?? '');
            $loanData['company_website'] = (string) ($company->website ?? '');
            $loanData['company_country'] = (string) ($company->country ?? '');
            $loanData['company_currency'] = (string) ($company->currency ?? '');
        }

        $companyDetails = [
            'name' => (string) ($company?->name ?? ''),
            'address' => (string) ($company?->address ?? ''),
            'phone' => (string) ($company?->phone ?? ''),
            'email' => (string) ($company?->email ?? ''),
            'website' => (string) ($company?->website ?? ''),
            'country' => (string) ($company?->country ?? ''),
            'currency' => (string) ($company?->currency ?? ''),
        ];

        $mapping = $this->mapPlaceholdersWithOpenAi($placeholderKeys, $loanData);
        $filledTemplateText = $this->applyMappingToTemplateText($templateText, $mapping);
        $aiHtml = $this->generateAgreementHtmlWithOpenAi($filledTemplateText, $loanData, $companyDetails);

        if (trim($aiHtml) === '') {
            Log::warning('AI generation unavailable, falling back to deterministic filled content', [
                'loan_id' => $loanRequest->id,
                'template_type' => $templateType,
                'template_text_length' => strlen($templateText),
                'filled_text_length' => strlen($filledTemplateText),
            ]);
        }

        $safeAiHtml = $this->applyMappingToHtml($aiHtml, $mapping);
        $safeFilledTemplateText = $this->applyMappingToTemplateText($filledTemplateText, $mapping);
        $finalHtml = $this->buildTemplateFaithfulPdfHtml($safeFilledTemplateText, $safeAiHtml);

        Log::info('Loan document mapping completed', [
            'loan_id' => $loanRequest->id,
            'template_type' => $templateType,
            'mapping_count' => count($mapping),
            'sample_mapping' => array_slice($mapping, 0, 5),
            'used_ai_html' => $aiHtml !== '',
            'filled_text_length' => strlen($safeFilledTemplateText),
            'filled_text_preview' => mb_substr(preg_replace('/\s+/', ' ', $safeFilledTemplateText), 0, 300),
            'final_html_length' => strlen($finalHtml),
        ]);

        $downloadName = $filePrefix . '_' . ($loanRequest->customer_no ?: $loanRequest->id) . '.pdf';

        Log::info('Download loan document successful', [
            'loan_id' => $loanRequest->id,
            'template_type' => $templateType,
            'download_name' => $downloadName
        ]);

        return Pdf::loadHTML($finalHtml)
            ->setPaper('a4', 'portrait')
            ->download($downloadName);
    }

    public function downloadAgreement(Request $request, MicrofinanceLoanRequest $loanRequest)
    {
        if (!$this->hasReleasedLoanActionAccess($request->user())) {
            return response()->json([
                'message' => 'Only Finance Manager, Branch Manager, and Admin can download agreements.'
            ], 403);
        }

        return $this->downloadLoanDocumentByTemplate($loanRequest, 'mf_loan_agreement', 'loan_agreement');
    }

    public function downloadReminderLetter(Request $request, MicrofinanceLoanRequest $loanRequest)
    {
        if (!$this->hasReleasedLoanActionAccess($request->user())) {
            return response()->json([
                'message' => 'Only Finance Manager, Branch Manager, and Admin can download reminder letters.'
            ], 403);
        }

        return $this->downloadLoanDocumentByTemplate($loanRequest, 'mf_reminder_letter', 'reminder_letter');
    }

    public function downloadLegalLetter(Request $request, MicrofinanceLoanRequest $loanRequest)
    {
        if (!$this->hasReleasedLoanActionAccess($request->user())) {
            return response()->json([
                'message' => 'Only Finance Manager, Branch Manager, and Admin can download legal letters.'
            ], 403);
        }

        return $this->downloadLoanDocumentByTemplate($loanRequest, 'mf_arrears_letter', 'legal_letter');
    }

    public function destroy(Request $request, MicrofinanceLoanRequest $loanRequest)
    {
        if (!$this->canRemoveLoan($request->user())) {
            return response()->json([
                'message' => 'Only Super Admin can remove loans.',
            ], 403);
        }

        DB::transaction(function () use ($loanRequest): void {
            foreach ($loanRequest->documents()->get() as $document) {
                $path = trim((string) $document->file_path);
                if ($path !== '' && Storage::disk('public')->exists($path)) {
                    Storage::disk('public')->delete($path);
                }
            }

            $loanRequest->collections()->withTrashed()->forceDelete();
            $loanRequest->delete();
        });

        return response()->json([
            'message' => 'Loan removed successfully.',
        ]);
    }
}
