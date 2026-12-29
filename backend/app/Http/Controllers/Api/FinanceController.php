<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\AccountingExpense;
use App\Models\AccountingRefund;
use App\Models\Company;
use App\Models\CompanyDocumentTemplate;
use App\Models\CompanyAccount;
use App\Models\Customer;
use App\Models\DraftLoan;
use App\Models\Finance;
use App\Models\FinanceCollection;
use App\Models\FinanceDocument;
use App\Models\FinanceWorkflowEvent;
use App\Models\LoanPenaltyRule;
use App\Models\MicrofinanceActionCenterStepRole;
use App\Models\Role;
use App\Models\UserNotification;
use App\Models\LoanRequest;
use App\Models\LoanRequestCollection;
use App\Models\MicrofinanceLoanCollection;
use App\Models\MicrofinanceLoanRequest;
use App\Models\Mortgage;
use App\Models\MortgagePayment;
use App\Models\SavingsAccount;
use App\Models\EmployeeWalletBankDeposit;
use App\Models\EmployeeWalletCashHandover;
use App\Models\Employee;
use App\Models\User;
use App\Services\SmsGatewayService;
use App\Services\WhatsappGatewayService;
use App\Services\SpeedDraftCalculator;
use App\Services\Documents\DocumentTemplateAnalyzer;
use App\Services\Documents\DocumentTemplateTypes;
use App\Services\Documents\DocxPdfConverter;
use App\Services\Documents\DocxTemplateFiller;
use Carbon\Carbon;
use Illuminate\Support\Arr;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

class FinanceController extends Controller
{
    private const FINANCE_APPROVAL_WORKFLOW_STEPS = [
        1 => 'CRO Check Pending',
        2 => 'Pending Call Confirmation',
        3 => 'BM Approval',
        4 => 'Head Office Approval',
        5 => 'Cash Allocation',
        6 => 'Cash Request',
        7 => 'Cash Withdrawal',
        8 => 'Second Call Confirmation',
        9 => 'Loan Signature Check',
        10 => 'Document Filing',
        11 => 'Insurance Request',
        12 => 'Branch Insurance Request',
        13 => 'Head Office Insurance Request',
        14 => 'Grant',
    ];

    /**
     * Fields that decide what the customer pays. Locked once a loan has a payment.
     */
    private const FINANCE_MONEY_TERM_FIELDS = [
        'product_type',
        'amount',
        'down_payment',
        'interest_rate',
        'interest_type',
        'tenure_months',
        'installment_frequency',
        'manual_installment_amount',
        'installment_amount',
        'start_date',
        'next_due_date',
        'repayment_plan',
    ];

    public function __construct(private readonly SpeedDraftCalculator $speedDraftCalculator)
    {
    }

    /**
     * Money terms the edit request tries to change on a loan that already has payments.
     * Only real changes count: the edit form always sends every field, so same values are fine.
     *
     * @return array<int, string> human labels of changed terms
     */
    private function detectFinanceMoneyTermChanges(Finance $finance, array $validated): array
    {
        $changed = [];
        $isSpeedDraft = self::isDraftLoanProductType((string) ($finance->product_type ?? ''));
        $moneyDiffers = static fn ($a, $b): bool => abs(round((float) $a, 2) - round((float) $b, 2)) > 0.009;
        $dateText = static function ($value): ?string {
            $raw = trim((string) ($value ?? ''));
            if ($raw === '') {
                return null;
            }
            try {
                return Carbon::parse($raw)->toDateString();
            } catch (\Throwable) {
                return $raw;
            }
        };

        if (array_key_exists('product_type', $validated)
            && trim((string) ($validated['product_type'] ?? '')) !== ''
            && strtolower(trim((string) $validated['product_type'])) !== strtolower(trim((string) ($finance->product_type ?? '')))) {
            $changed[] = 'product';
        }

        if (array_key_exists('amount', $validated) && $moneyDiffers($validated['amount'], $finance->amount)) {
            $changed[] = 'amount';
        }

        if (array_key_exists('down_payment', $validated) && $moneyDiffers($validated['down_payment'] ?? 0, $finance->down_payment ?? 0)) {
            $changed[] = 'down payment';
        }

        if (array_key_exists('interest_rate', $validated)
            && abs(round((float) $validated['interest_rate'], 4) - round((float) ($finance->interest_rate ?? 0), 4)) > 0.00001) {
            $changed[] = 'interest rate';
        }

        if (array_key_exists('interest_type', $validated)
            && !empty($validated['interest_type'])
            && strtolower((string) $validated['interest_type']) !== strtolower((string) ($finance->interest_type ?? 'fixed'))) {
            $changed[] = 'interest type';
        }

        if (array_key_exists('tenure_months', $validated) && (int) $validated['tenure_months'] !== (int) ($finance->tenure_months ?? 0)) {
            $changed[] = 'tenure';
        }

        // Speed Draft is always monthly on the server, whatever the form shows.
        if (!$isSpeedDraft
            && array_key_exists('installment_frequency', $validated)
            && !empty($validated['installment_frequency'])
            && strtolower((string) $validated['installment_frequency']) !== strtolower((string) ($finance->installment_frequency ?? 'monthly'))) {
            $changed[] = 'installment frequency';
        }

        foreach (['manual_installment_amount', 'installment_amount'] as $installmentField) {
            if (array_key_exists($installmentField, $validated)
                && $validated[$installmentField] !== null
                && (float) $validated[$installmentField] > 0
                && $moneyDiffers($validated[$installmentField], $finance->installment_amount ?? 0)) {
                $changed[] = 'installment amount';
                break;
            }
        }

        if (array_key_exists('start_date', $validated)
            && $dateText($validated['start_date']) !== null
            && $dateText($validated['start_date']) !== $dateText($finance->start_date)) {
            $changed[] = 'start date';
        }

        if (array_key_exists('next_due_date', $validated)
            && $dateText($validated['next_due_date']) !== null
            && $dateText($validated['next_due_date']) !== $dateText($finance->due_date)) {
            $changed[] = 'next due date';
        }

        if (array_key_exists('repayment_plan', $validated) && is_array($validated['repayment_plan'])) {
            $incoming = $validated['repayment_plan'];
            $current = is_array($finance->repayment_plan) ? $finance->repayment_plan : [];

            if (array_key_exists('installments', $incoming)) {
                $incomingRows = array_map(
                    static fn ($row) => [$row['payment_date'], round((float) $row['amount'], 2)],
                    $this->extractInstallmentPlanRows($incoming)
                );
                $currentRows = array_map(
                    static fn ($row) => [$row['payment_date'], round((float) $row['amount'], 2)],
                    $this->extractInstallmentPlanRows($current)
                );
                if ($incomingRows !== $currentRows) {
                    $changed[] = 'repayment schedule';
                }
            }

            if (array_key_exists('grace_period_days', $incoming)
                && (int) ($incoming['grace_period_days'] ?? 0) !== (int) ($current['grace_period_days'] ?? 0)) {
                $changed[] = 'grace days';
            }
            // Penalty scheme is not compared: the form auto-selects a scheme when the loan has none.
            // For a loan with payments the whole repayment_plan from the form is ignored anyway.
        }

        return array_values(array_unique($changed));
    }

    /**
     * @return array<int, string>
     */
    private function supportedFinancePenaltySchemeTypes(): array
    {
        return ['fixed_daily', 'daily_percentage', 'fixed_weekly', 'weekly_percentage', 'one_time', 'monthly_percentage'];
    }

    /**
     * @return array{scheme:string,value_mode:string,amount_or_rate:float,penalty_base:string}|null
     */
    private function resolveActiveFinancePenaltyRule(?string $scheme): ?array
    {
        $rawScheme = trim((string) $scheme);
        $normalizedScheme = strtolower($rawScheme);

        if (preg_match('/^rule_(\d+)$/i', $rawScheme, $matches) === 1) {
            $ruleId = (int) ($matches[1] ?? 0);
            if ($ruleId > 0) {
                $rule = LoanPenaltyRule::query()
                    ->where('id', $ruleId)
                    ->where('applicable_for', 'finance')
                    ->where('is_active', true)
                    ->first();

                if ($rule) {
                    $type = strtolower(trim((string) ($rule->penalty_type ?? 'daily_percentage')));
                    if (!in_array($type, $this->supportedFinancePenaltySchemeTypes(), true)) {
                        $type = 'daily_percentage';
                    }

                    $defaultMode = in_array($type, ['daily_percentage', 'weekly_percentage', 'monthly_percentage'], true)
                        ? 'percentage'
                        : 'amount';
                    $valueMode = strtolower(trim((string) ($rule->value_mode ?? $defaultMode)));
                    if (!in_array($valueMode, ['amount', 'percentage'], true)) {
                        $valueMode = $defaultMode;
                    }

                    return [
                        'scheme' => $type,
                        'value_mode' => $valueMode,
                        'amount_or_rate' => max((float) ($rule->amount_or_rate ?? 0), 0),
                        'penalty_base' => in_array((string) ($rule->penalty_base ?? ''), ['installment_amount', 'arrears_amount', 'loan_amount'], true)
                            ? (string) $rule->penalty_base
                            : 'installment_amount',
                    ];
                }
            }
        }

        if (!in_array($normalizedScheme, $this->supportedFinancePenaltySchemeTypes(), true)) {
            $normalizedScheme = 'daily_percentage';
        }

        $defaultValueMode = in_array($normalizedScheme, ['daily_percentage', 'weekly_percentage', 'monthly_percentage'], true)
            ? 'percentage'
            : 'amount';

        $rule = LoanPenaltyRule::query()
            ->where('applicable_for', 'finance')
            ->where('penalty_type', $normalizedScheme)
            ->where('is_active', true)
            ->orderBy('display_order')
            ->orderBy('id')
            ->first();

        if (!$rule) {
            return null;
        }

        $valueMode = strtolower(trim((string) ($rule->value_mode ?? $defaultValueMode)));
        if (!in_array($valueMode, ['amount', 'percentage'], true)) {
            $valueMode = $defaultValueMode;
        }

        return [
            'scheme' => $normalizedScheme,
            'value_mode' => $valueMode,
            'amount_or_rate' => max((float) ($rule->amount_or_rate ?? 0), 0),
            'penalty_base' => in_array((string) ($rule->penalty_base ?? ''), ['installment_amount', 'arrears_amount', 'loan_amount'], true)
                ? (string) $rule->penalty_base
                : 'installment_amount',
        ];
    }

    /**
     * @param array<string, mixed> $repaymentPlan
     * @return array<string, mixed>
     */
    private function normalizeFinanceRepaymentPenaltyScheme(array $repaymentPlan): array
    {
        $rawScheme = trim((string) ($repaymentPlan['penalty_scheme'] ?? ''));
        $existingType = strtolower(trim((string) ($repaymentPlan['penalty_scheme_type'] ?? $repaymentPlan['penalty_type'] ?? '')));

        $fallbackScheme = in_array($existingType, $this->supportedFinancePenaltySchemeTypes(), true)
            ? $existingType
            : 'daily_percentage';

        $lookupScheme = $rawScheme !== '' ? $rawScheme : $fallbackScheme;
        $rule = $this->resolveActiveFinancePenaltyRule($lookupScheme);
        if ($rule === null) {
            return $repaymentPlan;
        }

        $amountOrRate = round(max((float) ($rule['amount_or_rate'] ?? 0), 0), 4);
        $schemeType = (string) ($rule['scheme'] ?? $fallbackScheme);
        $valueMode = in_array((string) ($rule['value_mode'] ?? ''), ['amount', 'percentage'], true)
            ? (string) $rule['value_mode']
            : (in_array($schemeType, ['daily_percentage', 'weekly_percentage', 'monthly_percentage'], true) ? 'percentage' : 'amount');

        $repaymentPlan['penalty_scheme'] = $rawScheme !== '' ? $rawScheme : $schemeType;
        $repaymentPlan['penalty_scheme_type'] = $schemeType;
        $repaymentPlan['penalty_type'] = $schemeType;
        $repaymentPlan['penalty_value_mode'] = $valueMode;
        $repaymentPlan['penalty_amount_or_rate'] = $amountOrRate;
        $repaymentPlan['penalty_base'] = in_array((string) ($rule['penalty_base'] ?? ''), ['installment_amount', 'arrears_amount', 'loan_amount'], true)
            ? (string) $rule['penalty_base']
            : 'installment_amount';
        $repaymentPlan['penalty_rate_percent'] = $valueMode === 'percentage' ? $amountOrRate : 0;

        return $repaymentPlan;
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

    private function normalizeAccessKeyword(?string $value): string
    {
        return strtolower(trim((string) $value));
    }

    private function userMatchesRoleKeyword(?User $user, string $keyword): bool
    {
        if (!$user) {
            return false;
        }

        $needle = $this->normalizeAccessKeyword($keyword);
        if ($needle === '') {
            return false;
        }

        $designationName = $this->normalizeAccessKeyword((string) optional($user->designation)->name);
        if ($designationName !== '' && str_contains($designationName, $needle)) {
            return true;
        }

        $employeeDesignationName = $this->normalizeAccessKeyword((string) optional(optional($user->employee)->designation)->name);
        if ($employeeDesignationName !== '' && str_contains($employeeDesignationName, $needle)) {
            return true;
        }

        foreach ($user->roles()->pluck('name') as $roleName) {
            $normalized = $this->normalizeAccessKeyword((string) $roleName);
            if ($normalized !== '' && str_contains($normalized, $needle)) {
                return true;
            }
        }

        return false;
    }

    private function hasPrivilegedFinanceApprovalAccess(?User $user): bool
    {
        if (!$user) {
            return false;
        }

        if ($user->isSystemAdmin() || $this->isAdminUser($user)) {
            return true;
        }

        return $this->userMatchesRoleKeyword($user, 'managing director')
            || $this->userMatchesRoleKeyword($user, 'business owner')
            || $this->userMatchesRoleKeyword($user, 'admin')
            || $this->userMatchesRoleKeyword($user, 'super admin')
            || $this->userMatchesRoleKeyword($user, 'md');
    }

    /**
     * Collection screens: who sees every finance (of their branch).
     * Admins / directors, and office staff who take payments for any customer at the counter.
     * Everyone else (field officers, other staff) sees only the finances assigned to them.
     */
    private function canSeeAllFinanceCollections(?User $user): bool
    {
        if ($this->hasPrivilegedFinanceApprovalAccess($user)) {
            return true;
        }

        foreach (['cashier', 'accountant', 'branch manager'] as $keyword) {
            if ($this->userMatchesRoleKeyword($user, $keyword)) {
                return true;
            }
        }

        return false;
    }

    /** Only finances assigned to this account: its employee is the responsible officer, or it is the branch manager. */
    private function applyAssignedFinanceScope($query, ?User $user): void
    {
        $userId = (int) ($user?->id ?? 0);
        $employeeId = (int) ($user?->employee_id ?? 0);

        $query->where(function ($q) use ($userId, $employeeId) {
            $q->where('branch_manager_user_id', $userId);
            if ($employeeId > 0) {
                $q->orWhere('responsible_officer_employee_id', $employeeId);
            }
        });
    }

    private function isSuperAdminUser(?User $user): bool
    {
        if (!$user) {
            return false;
        }

        if (method_exists($user, 'isSystemAdmin') && $user->isSystemAdmin()) {
            return true;
        }

        return $this->userMatchesRoleKeyword($user, 'super admin');
    }

    private function canDirectApproveFinance(?User $user): bool
    {
        if (!$user) {
            return false;
        }

        if ($this->isSuperAdminUser($user)) {
            return true;
        }

        // Level 1 employees are users allowed to handle Step 1.
        $configuredLevelOneAccess = $this->userHasConfiguredFinanceStepAccess($user, 1);
        if ($configuredLevelOneAccess !== null) {
            return $configuredLevelOneAccess;
        }

        return $this->userMatchesRoleKeyword($user, 'cro')
            || $this->userMatchesRoleKeyword($user, 'loan approver')
            || $this->userMatchesRoleKeyword($user, 'finance manager');
    }

    private function canRemoveFinanceLoan(?User $user): bool
    {
        if (!$user) {
            return false;
        }

        if (method_exists($user, 'isSystemAdmin') && $user->isSystemAdmin()) {
            return true;
        }

        return $this->userMatchesRoleKeyword($user, 'super admin');
    }

    private function canEditFinanceTerms(?User $user): bool
    {
        if (!$user) {
            return false;
        }

        if ($this->hasPrivilegedFinanceApprovalAccess($user)) {
            return true;
        }

        return $this->userMatchesRoleKeyword($user, 'finance manager')
            || $this->userMatchesRoleKeyword($user, 'loan approver')
            || $this->userMatchesRoleKeyword($user, 'branch manager');
    }

    /**
     * Deleting a payment changes the customer's balance, arrears and payment split, so only the
     * roles that may change loan terms can do it (finance manager, loan approver, branch manager,
     * admins / privileged approvers).
     */
    private function canDeleteFinancePayment(?User $user): bool
    {
        return $this->canEditFinanceTerms($user);
    }

    private function canUserHandleFinanceStep(?User $user, int $step, string $action): bool
    {
        if ($this->hasPrivilegedFinanceApprovalAccess($user)) {
            return true;
        }

        if ($action === 'approve' || $action === 'activate') {
            return false;
        }

        $configuredAccess = $this->userHasConfiguredFinanceStepAccess($user, $step);
        if ($configuredAccess !== null) {
            return $configuredAccess;
        }

        return match ($step) {
            1 => $this->userMatchesRoleKeyword($user, 'cro')
                || $this->userMatchesRoleKeyword($user, 'loan approver')
                || $this->userMatchesRoleKeyword($user, 'finance manager'),
            2 => $this->userMatchesRoleKeyword($user, 'cro')
                || $this->userMatchesRoleKeyword($user, 'loan approver')
                || $this->userMatchesRoleKeyword($user, 'finance manager'),
            3 => $this->userMatchesRoleKeyword($user, 'branch manager'),
            4 => $this->userMatchesRoleKeyword($user, 'head office')
                || $this->userMatchesRoleKeyword($user, 'finance manager'),
            5, 6, 7 => $this->userMatchesRoleKeyword($user, 'cash')
                || $this->userMatchesRoleKeyword($user, 'finance manager')
                || $this->userMatchesRoleKeyword($user, 'accountant'),
            8, 9, 10 => $this->userMatchesRoleKeyword($user, 'loan approver')
                || $this->userMatchesRoleKeyword($user, 'finance manager')
                || $this->userMatchesRoleKeyword($user, 'document'),
            11, 12, 13 => $this->userMatchesRoleKeyword($user, 'insurance')
                || $this->userMatchesRoleKeyword($user, 'finance manager'),
            default => false,
        };
    }

    private function normalizeStepRoleIds(array $roleIds): array
    {
        return array_values(array_unique(array_filter(array_map('intval', $roleIds), fn ($id) => $id > 0)));
    }

    private function resolveUserRoleIds(?User $user): array
    {
        if (!$user || !method_exists($user, 'roles')) {
            return [];
        }

        return $this->normalizeStepRoleIds(
            $user->roles()->pluck('roles.id')->map(fn ($id) => (int) $id)->all()
        );
    }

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
                $normalizedKeyword = strtolower(trim((string) $keyword));
                if ($normalizedKeyword !== '' && str_contains($name, $normalizedKeyword)) {
                    $ids[] = (int) $role->id;
                    break;
                }
            }
        }

        return $this->normalizeStepRoleIds($ids);
    }

    /**
     * @return array{allow_all_roles: bool, role_ids: array<int>}
     */
    private function financeStepRoleFallbackRule(int $step): array
    {
        $safeStep = max(1, min(14, $step));

        $map = [
            1 => ['allow_all_roles' => false, 'role_ids' => $this->resolveRoleIdsByKeywords(['cro', 'loan approver', 'finance manager'])],
            2 => ['allow_all_roles' => false, 'role_ids' => $this->resolveRoleIdsByKeywords(['cro', 'loan approver', 'finance manager'])],
            3 => ['allow_all_roles' => false, 'role_ids' => $this->resolveRoleIdsByKeywords(['branch manager'])],
            4 => ['allow_all_roles' => false, 'role_ids' => $this->resolveRoleIdsByKeywords(['head office', 'finance manager'])],
            5 => ['allow_all_roles' => false, 'role_ids' => $this->resolveRoleIdsByKeywords(['cash', 'finance manager', 'accountant'])],
            6 => ['allow_all_roles' => false, 'role_ids' => $this->resolveRoleIdsByKeywords(['cash', 'finance manager', 'accountant'])],
            7 => ['allow_all_roles' => false, 'role_ids' => $this->resolveRoleIdsByKeywords(['cash', 'finance manager', 'accountant'])],
            8 => ['allow_all_roles' => false, 'role_ids' => $this->resolveRoleIdsByKeywords(['loan approver', 'finance manager', 'document'])],
            9 => ['allow_all_roles' => false, 'role_ids' => $this->resolveRoleIdsByKeywords(['loan approver', 'finance manager', 'document'])],
            10 => ['allow_all_roles' => false, 'role_ids' => $this->resolveRoleIdsByKeywords(['loan approver', 'finance manager', 'document'])],
            11 => ['allow_all_roles' => false, 'role_ids' => $this->resolveRoleIdsByKeywords(['insurance', 'finance manager'])],
            12 => ['allow_all_roles' => false, 'role_ids' => $this->resolveRoleIdsByKeywords(['insurance', 'finance manager'])],
            13 => ['allow_all_roles' => false, 'role_ids' => $this->resolveRoleIdsByKeywords(['insurance', 'finance manager'])],
            14 => ['allow_all_roles' => false, 'role_ids' => []],
        ];

        return $map[$safeStep] ?? ['allow_all_roles' => false, 'role_ids' => []];
    }

    private function financeStepRoleRule(int $step): ?array
    {
        $safeStep = max(1, min(14, $step));

        if (!Schema::hasTable('mf_action_center_step_roles')) {
            return null;
        }

        $row = MicrofinanceActionCenterStepRole::query()
            ->where('workflow_step', $safeStep)
            ->first();

        if (!$row) {
            return $this->financeStepRoleFallbackRule($safeStep);
        }

        return [
            'allow_all_roles' => (bool) ($row->allow_all_roles ?? false),
            'role_ids' => $this->normalizeStepRoleIds((array) ($row->role_ids ?? [])),
        ];
    }

    private function userHasConfiguredFinanceStepAccess(?User $user, int $step): ?bool
    {
        if (!$user) {
            return false;
        }

        $rule = $this->financeStepRoleRule($step);
        if ($rule === null) {
            return null;
        }

        if (!empty($rule['allow_all_roles'])) {
            return true;
        }

        $allowedRoleIds = $this->normalizeStepRoleIds((array) ($rule['role_ids'] ?? []));
        if (count($allowedRoleIds) === 0) {
            return false;
        }

        $userRoleIds = $this->resolveUserRoleIds($user);
        if (count($userRoleIds) === 0) {
            return false;
        }

        return count(array_intersect($allowedRoleIds, $userRoleIds)) > 0;
    }

    private function allowedConfiguredFinanceSteps(?User $user): ?array
    {
        if (!$user) {
            return [];
        }

        if ($this->hasPrivilegedFinanceApprovalAccess($user)) {
            return range(1, 14);
        }

        $anyConfiguredRule = false;
        $allowed = [];
        for ($step = 1; $step <= 14; $step++) {
            $hasAccess = $this->userHasConfiguredFinanceStepAccess($user, $step);
            if ($hasAccess === null) {
                continue;
            }

            $anyConfiguredRule = true;
            if ($hasAccess) {
                $allowed[] = $step;
            }
        }

        if (!$anyConfiguredRule) {
            return null;
        }

        return $allowed;
    }

    private function scopedBranchId(Request $request): ?int
    {
        $requestedBranchId = (int) ($request->get('branch_id', 0));

        if ($this->isAdminUser($request->user())) {
            return $requestedBranchId > 0 ? $requestedBranchId : null;
        }

        $branchId = (int) ($request->user()?->branch_id ?? 0);
        return $branchId > 0 ? $branchId : null;
    }

    private function appendFinanceWorkflowPermissions(Finance $finance, ?User $viewer): Finance
    {
        $repaymentPlan = is_array($finance->repayment_plan) ? $finance->repayment_plan : [];
        $workflow = $this->normalizeFinanceApprovalWorkflowState($repaymentPlan['approval_workflow'] ?? null);
        $maxSteps = count(self::FINANCE_APPROVAL_WORKFLOW_STEPS);
        $currentStep = (int) ($workflow['current_step'] ?? 1);
        $isPrivileged = $this->hasPrivilegedFinanceApprovalAccess($viewer);

        $bmComments = trim((string) (($repaymentPlan['bm_approval_payload']['bm_comments'] ?? '')));
        $isBmLockedForCurrentUser = $currentStep === 3 && $bmComments !== '' && !$isPrivileged;

        $canHandleCurrentStep = $this->canUserHandleFinanceStep($viewer, $currentStep, 'advance');
        $canAdvanceCurrentStep = $canHandleCurrentStep && $currentStep < $maxSteps && !$isBmLockedForCurrentUser;
        $canSendBackCurrentStep = $this->canUserHandleFinanceStep($viewer, $currentStep, 'send_back') && $currentStep > 1;
        $canRejectCurrentStep = $this->canUserHandleFinanceStep($viewer, $currentStep, 'reject');
        $canFinalApprove = $currentStep >= $maxSteps && $isPrivileged;
        $canDirectApprove = $this->canDirectApproveFinance($viewer);
        $canEditTerms = $this->canEditFinanceTerms($viewer);

        $finance->setAttribute('workflow_permissions', [
            'current_step' => $currentStep,
            'is_final_step' => $currentStep >= $maxSteps,
            'is_bm_locked_for_current_user' => $isBmLockedForCurrentUser,
            'can_handle_current_step' => $canHandleCurrentStep,
            'can_advance_current_step' => $canAdvanceCurrentStep,
            'can_send_back_current_step' => $canSendBackCurrentStep,
            'can_reject_current_step' => $canRejectCurrentStep,
            'can_final_approve' => $canFinalApprove,
            'can_direct_approve' => $canDirectApprove,
            'can_edit_terms' => $canEditTerms,
            'can_delete_payment' => $this->canDeleteFinancePayment($viewer),
            'allowed_configured_steps' => $this->allowedConfiguredFinanceSteps($viewer),
        ]);

        return $finance;
    }

    private function resolveBranchManagerUserId(int $branchId): ?int
    {
        if ($branchId <= 0) {
            return null;
        }

        $manager = User::query()
            ->with(['designation:id,name'])
            ->where('branch_id', $branchId)
            ->where(function ($query) {
                $query
                    ->whereHas('designation', function ($designationQuery) {
                        $designationQuery->whereRaw('LOWER(name) LIKE ?', ['%branch manager%']);
                    })
                    ->orWhereHas('employee.designation', function ($designationQuery) {
                        $designationQuery->whereRaw('LOWER(name) LIKE ?', ['%branch manager%']);
                    })
                    ->orWhereHas('roles', function ($roleQuery) {
                        $roleQuery->whereRaw('LOWER(name) LIKE ?', ['%branch manager%']);
                    });
            })
            ->orderBy('id')
            ->first();

        return $manager ? (int) $manager->id : null;
    }

    private function resolveBranchManagerEmployee(int $branchId): ?Employee
    {
        if ($branchId <= 0) {
            return null;
        }

        return Employee::query()
            ->with(['designation:id,name'])
            ->where('branch_id', $branchId)
            ->whereHas('designation', function ($query) {
                $query->whereRaw('LOWER(name) LIKE ?', ['%branch manager%']);
            })
            ->orderByRaw("CASE WHEN status IS NULL OR LOWER(status) = 'active' THEN 0 ELSE 1 END")
            ->orderBy('id')
            ->first();
    }

    public function assignmentOptions(Request $request): JsonResponse
    {
        $branchId = $this->scopedBranchId($request);
        $customerNo = trim((string) $request->get('customer_no', ''));

        if (($branchId === null || $branchId <= 0) && $customerNo !== '') {
            $customer = $this->resolveCustomerFromReference($customerNo);
            $branchFromCustomer = (int) ($customer?->branch_id ?? 0);
            if ($branchFromCustomer > 0) {
                $branchId = $branchFromCustomer;
            }
        }

        if ($branchId === null) {
            $branchId = (int) ($request->get('branch_id', 0));
        }

        if (!$branchId || $branchId <= 0) {
            return response()->json([
                'branch_id' => null,
                'branch_manager' => null,
                'responsible_officers' => [],
            ]);
        }

        $branchManagerUser = User::query()
            ->with(['employee:id,first_name,last_name,employee_code', 'designation:id,name'])
            ->where('branch_id', $branchId)
            ->where(function ($query) {
                $query
                    ->whereHas('designation', function ($designationQuery) {
                        $designationQuery->whereRaw('LOWER(name) LIKE ?', ['%branch manager%']);
                    })
                    ->orWhereHas('employee.designation', function ($designationQuery) {
                        $designationQuery->whereRaw('LOWER(name) LIKE ?', ['%branch manager%']);
                    })
                    ->orWhereHas('roles', function ($roleQuery) {
                        $roleQuery->whereRaw('LOWER(name) LIKE ?', ['%branch manager%']);
                    });
            })
            ->orderBy('id')
            ->first();

        $branchManagerEmployee = $this->resolveBranchManagerEmployee($branchId);

        $branchManager = null;
        if ($branchManagerUser || $branchManagerEmployee) {
            $employee = $branchManagerUser?->employee ?: $branchManagerEmployee;
            $fullName = trim((string) ($employee?->first_name ?? '') . ' ' . (string) ($employee?->last_name ?? ''));
            $branchManager = [
                'user_id' => $branchManagerUser ? (int) $branchManagerUser->id : null,
                'employee_id' => $employee ? (int) $employee->id : null,
                'name' => $fullName !== '' ? $fullName : (string) ($branchManagerUser?->name ?? 'N/A'),
                'employee_code' => (string) ($employee?->employee_code ?? ''),
                'designation' => (string) ($employee?->designation?->name ?? $branchManagerUser?->designation?->name ?? ''),
            ];
        }

        $responsibleOfficers = Employee::query()
            ->with(['designation:id,name'])
            ->where('branch_id', $branchId)
            ->orderBy('first_name')
            ->orderBy('last_name')
            ->get()
            ->map(function ($employee) {
                $fullName = trim((string) ($employee->first_name ?? '') . ' ' . (string) ($employee->last_name ?? ''));
                return [
                    'id' => (int) $employee->id,
                    'name' => $fullName !== '' ? $fullName : 'N/A',
                    'employee_code' => (string) ($employee->employee_code ?? ''),
                    'designation' => (string) ($employee->designation?->name ?? ''),
                ];
            })
            ->values();

        return response()->json([
            'branch_id' => $branchId,
            'branch_manager' => $branchManager,
            'responsible_officers' => $responsibleOfficers,
        ]);
    }

    private function resolveCustomerFromReference(string $reference): ?Customer
    {
        $normalized = strtoupper(trim($reference));
        if ($normalized === '') {
            return null;
        }

        if (ctype_digit($normalized) && strlen($normalized) <= 5) {
            $serial = str_pad($normalized, 5, '0', STR_PAD_LEFT);
            $bySerial = Customer::where('customer_code', 'like', '%-' . $serial)
                ->orderByDesc('id')
                ->first();
            if ($bySerial) {
                return $bySerial;
            }
        }

        $byCode = Customer::whereRaw('UPPER(customer_code) = ?', [$normalized])->first();
        if ($byCode) {
            return $byCode;
        }

        $account = SavingsAccount::query()
            ->with('customer')
            ->whereIn('account_type', ['savings', 'investment'])
            ->whereRaw('UPPER(account_number) = ?', [$normalized])
            ->orderByRaw("CASE WHEN account_type = 'savings' THEN 0 ELSE 1 END")
            ->first();

        if ($account?->customer) {
            return $account->customer;
        }

        return null;
    }

    private function resolveCanonicalCustomerNo(Customer $customer): string
    {
        $account = SavingsAccount::query()
            ->where('customer_id', (int) $customer->id)
            ->whereIn('account_type', ['savings', 'investment'])
            ->orderByRaw("CASE WHEN account_type = 'savings' THEN 0 ELSE 1 END")
            ->orderByRaw("CASE WHEN status = 'active' THEN 0 ELSE 1 END")
            ->orderBy('id')
            ->first();

        $accountNo = trim((string) ($account->account_number ?? ''));
        if ($accountNo !== '') {
            return $accountNo;
        }

        return (string) ($customer->customer_code ?? '');
    }

    private function periodGroupExpression(string $column, string $groupBy): string
    {
        if ($groupBy === 'day') {
            return "DATE({$column})";
        }

        return "DATE_FORMAT({$column}, '%Y-%m-01')";
    }

    private function applyFinanceBranchScope($query, Request $request, string $column = 'branch_id')
    {
        $branchId = $this->scopedBranchId($request);
        if ($branchId !== null) {
            $query->where($column, $branchId);
        }

        return $query;
    }

    private function resolveFinanceOrFail(Request $request, int $id, array $with = []): Finance
    {
        $query = Finance::query();
        if (!empty($with)) {
            $query->with($with);
        }

        $this->applyFinanceBranchScope($query, $request);

        return $query->findOrFail($id);
    }

    private function normalizeFinanceCustomer(?Customer $customer): ?Customer
    {
        if (!$customer) {
            return null;
        }

        $customer->repairCustomerCodeIfNeeded();

        return $customer->fresh();
    }

    /**
     * Charge totals for the Finance main page (Charge Preview), added up on the server.
     *
     * - status: "issued" (default) = active + settled, "all" = every status, or one exact status.
     *   Rejected / pending contracts were never given out, so their charges are not counted by default.
     * - from / to: contract start date (start_date), not the date the record was typed in.
     * - product_type, search: optional filters.
     */
    public function chargeSummary(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'status' => ['nullable', 'string', 'max:50'],
            'product_type' => ['nullable', 'string', 'max:100'],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d'],
            'search' => ['nullable', 'string', 'max:100'],
        ]);

        $base = Finance::query();
        $this->applyFinanceBranchScope($base, $request);

        $statusOptions = (clone $base)->whereNotNull('status')->where('status', '<>', '')
            ->distinct()->orderBy('status')->pluck('status')->map(fn ($s) => strtolower((string) $s))->unique()->values();
        $productOptions = (clone $base)->whereNotNull('product_type')->where('product_type', '<>', '')
            ->distinct()->orderBy('product_type')->pluck('product_type')->values();

        $query = clone $base;

        $status = strtolower(trim((string) ($validated['status'] ?? 'issued')));
        if ($status === '' || $status === 'issued') {
            $status = 'issued';
            $query->whereIn('status', ['active', 'settled']);
        } elseif ($status !== 'all') {
            $query->where('status', $status);
        }

        if (!empty($validated['product_type'])) {
            $query->where('product_type', (string) $validated['product_type']);
        }
        if (!empty($validated['from'])) {
            $query->whereDate('start_date', '>=', (string) $validated['from']);
        }
        if (!empty($validated['to'])) {
            $query->whereDate('start_date', '<=', (string) $validated['to']);
        }

        $search = trim((string) ($validated['search'] ?? ''));
        if ($search !== '') {
            $like = '%' . str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $search) . '%';
            $query->where(function ($q) use ($search, $like) {
                if (ctype_digit($search)) {
                    $q->orWhere('id', (int) $search);
                }
                $q->orWhere('finance_type', 'like', $like)
                    ->orWhere('product_type', 'like', $like)
                    ->orWhere('asset_reference', 'like', $like)
                    ->orWhere('status', 'like', $like)
                    ->orWhereHas('customer', function ($c) use ($like) {
                        $c->where('customer_code', 'like', $like)
                            ->orWhereRaw("CONCAT(COALESCE(first_name, ''), ' ', COALESCE(last_name, '')) LIKE ?", [$like]);
                    });
            });
        }

        $totals = $query->selectRaw('
            COUNT(*) AS row_count,
            COALESCE(SUM(document_charges), 0) AS document_total,
            COALESCE(SUM(insurance_charges), 0) AS insurance_total,
            COALESCE(SUM(stamp_charges), 0) AS stamp_total,
            COALESCE(SUM(processing_fee), 0) AS processing_total,
            COALESCE(SUM(other_charges), 0) AS other_total
        ')->first();

        $document = round((float) ($totals->document_total ?? 0), 2);
        $insurance = round((float) ($totals->insurance_total ?? 0), 2);
        $stamp = round((float) ($totals->stamp_total ?? 0), 2);
        $processing = round((float) ($totals->processing_total ?? 0), 2);
        $other = round((float) ($totals->other_total ?? 0), 2);

        return response()->json([
            'filters' => [
                'status' => $status,
                'product_type' => $validated['product_type'] ?? null,
                'from' => $validated['from'] ?? null,
                'to' => $validated['to'] ?? null,
                'date_field' => 'start_date',
            ],
            'rows' => (int) ($totals->row_count ?? 0),
            'document' => $document,
            'insurance' => $insurance,
            'stamp' => $stamp,
            'processing' => $processing,
            'other' => $other,
            'total' => round($document + $insurance + $stamp + $processing + $other, 2),
            'status_options' => $statusOptions,
            'product_options' => $productOptions,
        ]);
    }

    /**
     * Finance / Leasing charges report (date range, default this month to today).
     * - Contract charges: document, insurance, stamp, processing and other charges on each finance, dated by its
     *   start date (same rule as "Charges taken" on the Finance page). Status "issued" (default) = active + settled;
     *   rejected / pending contracts were never given out.
     * - Extra charges: charges added to a finance later (accounting_loan_extra_charges, product_type finance), dated by charge date.
     */
    public function chargesReport(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d'],
            'status' => ['nullable', 'string', 'max:50'],
        ]);
        $today = $this->businessToday()->toDateString();
        $from = (string) ($validated['from'] ?? $this->businessToday()->startOfMonth()->toDateString());
        $to = (string) ($validated['to'] ?? $today);
        if ($from > $to) {
            return response()->json(['message' => 'The "From" date must be on or before the "To" date.'], 422);
        }
        $status = strtolower(trim((string) ($validated['status'] ?? 'issued'))) ?: 'issued';

        $query = Finance::query()
            ->leftJoin('customers', 'customers.id', '=', 'finances.customer_id')
            ->leftJoin('companies as branch', 'branch.id', '=', 'finances.branch_id')
            ->whereBetween('finances.start_date', [$from, $to]);
        $this->applyFinanceBranchScope($query, $request, 'finances.branch_id');
        if ($status === 'issued') {
            $query->whereIn('finances.status', ['active', 'settled']);
        } elseif ($status !== 'all') {
            $query->where('finances.status', $status);
        }

        $rows = $query->orderBy('finances.start_date')->orderBy('finances.id')->get([
            'finances.id',
            'finances.start_date',
            'finances.status',
            'finances.product_type',
            'finances.finance_type',
            'finances.asset_reference',
            'finances.vehicle_details',
            'finances.financed_amount',
            'finances.document_charges',
            'finances.insurance_charges',
            'finances.stamp_charges',
            'finances.processing_fee',
            'finances.other_charges',
            'branch.name as branch_name',
            'customers.customer_code',
            'customers.first_name',
            'customers.last_name',
            'customers.phone',
        ])->map(function ($row) {
            $vehicle = is_array($row->vehicle_details) ? $row->vehicle_details : (json_decode((string) ($row->vehicle_details ?? ''), true) ?: []);
            $document = round((float) ($row->document_charges ?? 0), 2);
            $insurance = round((float) ($row->insurance_charges ?? 0), 2);
            $stamp = round((float) ($row->stamp_charges ?? 0), 2);
            $processing = round((float) ($row->processing_fee ?? 0), 2);
            $other = round((float) ($row->other_charges ?? 0), 2);

            return [
                'id' => (int) $row->id,
                'start_date' => substr((string) $row->start_date, 0, 10),
                'status' => (string) ($row->status ?? ''),
                'type' => self::isDraftLoanProductType((string) ($row->product_type ?? '')) ? 'speed_draft' : 'leasing',
                'product' => (string) ($row->product_type ?: $row->finance_type ?: ''),
                'vehicle_no' => (string) ($vehicle['vehicle_no'] ?? $row->asset_reference ?? ''),
                'customer_code' => (string) ($row->customer_code ?? ''),
                'customer_name' => trim(((string) ($row->first_name ?? '')) . ' ' . ((string) ($row->last_name ?? ''))),
                'phone' => (string) ($row->phone ?? ''),
                'branch' => (string) ($row->branch_name ?? ''),
                'financed_amount' => round((float) ($row->financed_amount ?? 0), 2),
                'document' => $document,
                'insurance' => $insurance,
                'stamp' => $stamp,
                'processing' => $processing,
                'other' => $other,
                'total' => round($document + $insurance + $stamp + $processing + $other, 2),
            ];
        })->values();

        // Charges added to a finance after it was issued.
        $extraQuery = DB::table('accounting_loan_extra_charges as extra')
            ->join('finances', 'finances.id', '=', 'extra.source_loan_id')
            ->leftJoin('customers', 'customers.id', '=', 'finances.customer_id')
            ->where('extra.product_type', 'finance')
            ->whereNull('finances.deleted_at')
            ->whereBetween('extra.charge_date', [$from, $to]);
        $this->applyFinanceBranchScope($extraQuery, $request, 'finances.branch_id');
        $extraRows = $extraQuery->orderBy('extra.charge_date')->orderBy('extra.id')->get([
            'extra.id',
            'extra.source_loan_id',
            'extra.charge_date',
            'extra.charge_type',
            'extra.title',
            'extra.amount',
            'extra.apply_to_loan_balance',
            'extra.reference_no',
            'finances.product_type',
            'customers.customer_code',
            'customers.first_name',
            'customers.last_name',
        ])->map(fn ($row) => [
            'id' => (int) $row->id,
            'finance_id' => (int) $row->source_loan_id,
            'charge_date' => substr((string) $row->charge_date, 0, 10),
            'charge_type' => (string) ($row->charge_type ?? ''),
            'title' => (string) ($row->title ?? ''),
            'amount' => round((float) ($row->amount ?? 0), 2),
            'added_to_balance' => (bool) $row->apply_to_loan_balance,
            'reference' => (string) ($row->reference_no ?? ''),
            'type' => self::isDraftLoanProductType((string) ($row->product_type ?? '')) ? 'speed_draft' : 'leasing',
            'customer_code' => (string) ($row->customer_code ?? ''),
            'customer_name' => trim(((string) ($row->first_name ?? '')) . ' ' . ((string) ($row->last_name ?? ''))),
        ])->values();

        $sum = fn (string $key): float => round((float) $rows->sum($key), 2);

        return response()->json([
            'from' => $from,
            'to' => $to,
            'today' => $today,
            'status' => $status,
            'summary' => [
                'finances' => $rows->count(),
                'document' => $sum('document'),
                'insurance' => $sum('insurance'),
                'stamp' => $sum('stamp'),
                'processing' => $sum('processing'),
                'other' => $sum('other'),
                'contract_total' => $sum('total'),
                'extra_count' => $extraRows->count(),
                'extra_total' => round((float) $extraRows->sum('amount'), 2),
            ],
            'rows' => $rows,
            'extra_rows' => $extraRows,
        ]);
    }

    /**
     * Finance / Leasing collection report: every payment taken in a date range (default: this month to today).
     * - Payments only (payment_amount > 0). Interest-charge rows made by the system ("system", amount 0) are left out.
     * - Cash = payment_amount - refund_amount (same as the Summary snapshot). Interest = interest_paid, capital = principal_paid.
     * - Early settlement deduction (interest_rebate) is shown separately; it is not cash.
     * - Branch: the loan's branch (same rule as the other finance screens). Deleted payments are not counted.
     */
    public function collectionReport(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d'],
            'type' => ['nullable', 'string', 'in:all,leasing,speed_draft'],
        ]);
        $today = $this->businessToday()->toDateString();
        $from = (string) ($validated['from'] ?? $this->businessToday()->startOfMonth()->toDateString());
        $to = (string) ($validated['to'] ?? $today);
        if ($from > $to) {
            return response()->json(['message' => 'The "From" date must be on or before the "To" date.'], 422);
        }
        $type = (string) ($validated['type'] ?? 'all');

        $query = FinanceCollection::query()
            ->join('finances', 'finances.id', '=', 'finance_collections.finance_id')
            ->leftJoin('customers', 'customers.id', '=', 'finances.customer_id')
            ->leftJoin('users as collector', 'collector.id', '=', DB::raw('COALESCE(finance_collections.collector_id, finance_collections.created_by)'))
            ->leftJoin('companies as branch', 'branch.id', '=', 'finances.branch_id')
            ->whereNull('finances.deleted_at')
            ->where('finance_collections.payment_amount', '>', 0)
            ->whereBetween('finance_collections.payment_date', [$from, $to]);
        $this->applyFinanceBranchScope($query, $request, 'finances.branch_id');

        $rows = $query
            ->orderBy('finance_collections.payment_date')
            ->orderBy('finance_collections.id')
            ->get([
                'finance_collections.id',
                'finance_collections.finance_id',
                'finance_collections.payment_date',
                'finance_collections.payment_amount',
                'finance_collections.refund_amount',
                'finance_collections.pay_type',
                'finance_collections.reference_no',
                'finance_collections.cheque_no',
                'finance_collections.interest_paid',
                'finance_collections.principal_paid',
                'finance_collections.interest_rebate',
                'finance_collections.arrears',
                'finance_collections.remaining_capital',
                'finance_collections.meta',
                'finances.product_type',
                'finances.finance_type',
                'finances.asset_reference',
                'finances.vehicle_details',
                'finances.status as finance_status',
                'finances.balance_amount',
                'finances.branch_id',
                'branch.name as branch_name',
                'customers.customer_code',
                'customers.first_name',
                'customers.last_name',
                'customers.phone',
                'collector.name as collector_name',
            ])
            ->map(function ($row) {
                $isDraft = self::isDraftLoanProductType((string) ($row->product_type ?? ''));
                $vehicle = is_array($row->vehicle_details) ? $row->vehicle_details : (json_decode((string) ($row->vehicle_details ?? ''), true) ?: []);
                $meta = is_array($row->meta) ? $row->meta : (json_decode((string) ($row->meta ?? ''), true) ?: []);
                $cash = round(max((float) $row->payment_amount - (float) ($row->refund_amount ?? 0), 0), 2);

                return [
                    'id' => (int) $row->id,
                    'bill_no' => 'BILL-FIN-' . (int) $row->finance_id . '-' . (int) $row->id,
                    'finance_id' => (int) $row->finance_id,
                    'payment_date' => substr((string) $row->payment_date, 0, 10),
                    'type' => $isDraft ? 'speed_draft' : 'leasing',
                    'product' => (string) ($row->product_type ?: $row->finance_type ?: ''),
                    'vehicle_no' => (string) ($vehicle['vehicle_no'] ?? $row->asset_reference ?? ''),
                    'customer_code' => (string) ($row->customer_code ?? ''),
                    'customer_name' => trim(((string) ($row->first_name ?? '')) . ' ' . ((string) ($row->last_name ?? ''))),
                    'phone' => (string) ($row->phone ?? ''),
                    'branch' => (string) ($row->branch_name ?? ''),
                    'pay_type' => (string) ($row->pay_type ?? ''),
                    'reference' => (string) ($row->reference_no ?: $row->cheque_no ?: ''),
                    'collector' => (string) ($row->collector_name ?? ''),
                    'amount' => $cash,
                    'interest' => round((float) ($row->interest_paid ?? 0), 2),
                    'capital' => round((float) ($row->principal_paid ?? 0), 2),
                    'rebate' => round((float) ($row->interest_rebate ?? 0), 2),
                    'early_settlement' => !empty($meta['early_settlement']),
                    'arrears_after' => round((float) ($row->arrears ?? 0), 2),
                    'capital_after' => round((float) ($row->remaining_capital ?? 0), 2),
                    'finance_status' => (string) ($row->finance_status ?? ''),
                ];
            })
            ->filter(fn (array $row) => $type === 'all' || $row['type'] === $type)
            ->values();

        $sum = fn (string $key, ?string $only = null): float => round((float) $rows
            ->filter(fn ($row) => $only === null || $row['type'] === $only)
            ->sum($key), 2);

        return response()->json([
            'from' => $from,
            'to' => $to,
            'today' => $today,
            'type' => $type,
            'summary' => [
                'payments' => $rows->count(),
                'loans' => $rows->pluck('finance_id')->unique()->count(),
                'amount' => $sum('amount'),
                'interest' => $sum('interest'),
                'capital' => $sum('capital'),
                'rebate' => $sum('rebate'),
                'leasing_amount' => $sum('amount', 'leasing'),
                'speed_draft_amount' => $sum('amount', 'speed_draft'),
            ],
            'rows' => $rows,
        ]);
    }

    /**
     * Portfolio at Risk (PAR) for finance / leasing (same rules as the microfinance PAR report):
     * - Active finances only (settled = paid off, owes nothing).
     * - A finance is late when its stored arrears are more than 0 (the arrears staff see on every finance screen).
     * - Days late = days since the OLDEST unpaid installment: walk back over the contract schedule dates already
     *   passed, newest first, taking one installment of the arrears each, until the arrears are used up.
     *   When the schedule cannot explain the arrears, days are estimated from the number of late installments.
     * - Capital owed = capital still out (financeCapitalOwed, same as the Summary "Asset value").
     *   PAR % = capital owed on late finances / all capital owed. Still owed (customer) = balance_amount.
     */
    public function parReport(Request $request): JsonResponse
    {
        $asOf = $this->businessToday();

        $query = Finance::query()
            ->with(['customer:id,customer_code,first_name,last_name,phone'])
            ->where('status', 'active')
            ->orderBy('id');
        $this->applyFinanceBranchScope($query, $request);
        $finances = $query->get();
        $branchNames = Company::query()->whereIn('id', $finances->pluck('branch_id')->filter()->unique())->pluck('name', 'id');

        $latestCapital = [];
        $lastPaid = [];
        if ($finances->isNotEmpty()) {
            FinanceCollection::query()
                ->whereIn('finance_id', $finances->pluck('id'))
                ->orderBy('finance_id')
                ->orderBy('payment_date')
                ->orderBy('id')
                ->get(['finance_id', 'remaining_capital', 'payment_date', 'payment_amount'])
                ->each(function ($row) use (&$latestCapital, &$lastPaid): void {
                    $latestCapital[(int) $row->finance_id] = (float) $row->remaining_capital;
                    if ((float) $row->payment_amount > 0) {
                        $lastPaid[(int) $row->finance_id] = substr((string) $row->payment_date, 0, 10);
                    }
                });
        }

        $rows = [];
        foreach ($finances as $finance) {
            $arrears = round((float) ($finance->arrears ?? 0), 2);
            $installment = round(max((float) ($finance->installment_amount ?? 0), 0), 2);
            $late = $arrears > 0.01;

            ['days_late' => $daysLate, 'oldest_unpaid' => $oldestUnpaid, 'estimated' => $estimated, 'late_count' => $lateCount]
                = $this->financeDaysLate($finance, $arrears, $asOf);

            $customer = $finance->customer;
            $vehicle = is_array($finance->vehicle_details) ? $finance->vehicle_details : [];
            $rows[] = [
                'id' => (int) $finance->id,
                'customer_code' => (string) ($customer?->customer_code ?? ''),
                'customer_name' => trim(((string) ($customer?->first_name ?? '')) . ' ' . ((string) ($customer?->last_name ?? ''))),
                'phone' => (string) ($customer?->phone ?? ''),
                'branch' => (string) ($branchNames[(int) $finance->branch_id] ?? ''),
                'type' => self::isDraftLoanProductType((string) ($finance->product_type ?? '')) ? 'speed_draft' : 'leasing',
                'product' => (string) ($finance->product_type ?: $finance->finance_type ?: ''),
                'vehicle_no' => (string) ($vehicle['vehicle_no'] ?? $finance->asset_reference ?? ''),
                'frequency' => (string) ($finance->installment_frequency ?? ''),
                'financed_amount' => round((float) ($finance->financed_amount ?? 0), 2),
                'installment' => $installment,
                'paid' => round((float) ($finance->total_paid_amount ?? 0), 2),
                'still_owed' => round(max((float) ($finance->balance_amount ?? 0), 0), 2),
                'capital_owed' => $this->financeCapitalOwed($finance, $latestCapital[(int) $finance->id] ?? null),
                'arrears' => max($arrears, 0),
                'installments_late' => $lateCount,
                'oldest_unpaid_date' => $oldestUnpaid,
                'days_late' => $daysLate,
                'days_estimated' => $estimated,
                'bucket' => \App\Services\Microfinance\ParReport::bucketFor($daysLate, $late),
                'due_date' => $finance->due_date ? substr((string) $finance->due_date, 0, 10) : null,
                'last_paid' => $lastPaid[(int) $finance->id] ?? null,
            ];
        }

        return response()->json(['as_of' => $asOf->toDateString(), 'rows' => $rows]);
    }

    /**
     * Active Member report for finance / leasing.
     * - A member = a customer with at least one ACTIVE finance (settled = paid off, rejected = never issued).
     * - One row per active finance; the page groups them by customer.
     * - Contract = refund_amount (total contract payable). Paid = total_paid_amount.
     *   Still owed = balance_amount (already net of payments, includes extra charges added to the balance).
     * - Arrears = stored finances.arrears (same figure as every finance screen and the PAR report).
     */
    public function activeMembersReport(Request $request): JsonResponse
    {
        $asOf = $this->businessToday();

        $query = Finance::query()
            ->with(['customer:id,customer_code,first_name,last_name,phone,nic_passport'])
            ->where('status', 'active')
            ->orderBy('customer_id')
            ->orderBy('id');
        $this->applyFinanceBranchScope($query, $request);
        $finances = $query->get();

        $branchNames = Company::query()->whereIn('id', $finances->pluck('branch_id')->filter()->unique())->pluck('name', 'id');
        $officerNames = Employee::query()
            ->whereIn('id', $finances->pluck('responsible_officer_employee_id')->filter()->unique())
            ->get(['id', 'first_name', 'last_name'])
            ->mapWithKeys(fn ($employee) => [(int) $employee->id => trim(((string) $employee->first_name) . ' ' . ((string) $employee->last_name))]);

        $lastPaid = [];
        if ($finances->isNotEmpty()) {
            FinanceCollection::query()
                ->whereIn('finance_id', $finances->pluck('id'))
                ->where('payment_amount', '>', 0)
                ->groupBy('finance_id')
                ->selectRaw('finance_id, MAX(payment_date) as last_paid')
                ->get()
                ->each(function ($row) use (&$lastPaid): void {
                    $lastPaid[(int) $row->finance_id] = substr((string) $row->last_paid, 0, 10);
                });
        }

        $rows = $finances->map(function (Finance $finance) use ($branchNames, $officerNames, $lastPaid) {
            $customer = $finance->customer;
            $vehicle = is_array($finance->vehicle_details) ? $finance->vehicle_details : [];
            $nextDue = $finance->next_collection_date ?: $finance->due_date;

            return [
                'id' => (int) $finance->id,
                'customer_id' => (int) $finance->customer_id,
                'customer_code' => (string) ($customer?->customer_code ?? ''),
                'customer_name' => trim(((string) ($customer?->first_name ?? '')) . ' ' . ((string) ($customer?->last_name ?? ''))),
                'nic' => (string) ($customer?->nic_passport ?? ''),
                'phone' => (string) ($customer?->phone ?? ''),
                'branch' => (string) ($branchNames[(int) $finance->branch_id] ?? ''),
                'officer' => (string) ($officerNames[(int) $finance->responsible_officer_employee_id] ?? ''),
                'type' => self::isDraftLoanProductType((string) ($finance->product_type ?? '')) ? 'speed_draft' : 'leasing',
                'product' => (string) ($finance->product_type ?: $finance->finance_type ?: ''),
                'vehicle_no' => (string) ($vehicle['vehicle_no'] ?? $finance->asset_reference ?? ''),
                'frequency' => (string) ($finance->installment_frequency ?? ''),
                'start_date' => $finance->start_date ? substr((string) $finance->start_date, 0, 10) : null,
                'end_date' => $finance->finance_end_date ? substr((string) $finance->finance_end_date, 0, 10) : null,
                'financed_amount' => round((float) ($finance->financed_amount ?? 0), 2),
                'installment' => round(max((float) ($finance->installment_amount ?? 0), 0), 2),
                'contract' => round((float) ($finance->refund_amount ?? 0), 2),
                'paid' => round((float) ($finance->total_paid_amount ?? 0), 2),
                'still_owed' => round(max((float) ($finance->balance_amount ?? 0), 0), 2),
                'arrears' => round(max((float) ($finance->arrears ?? 0), 0), 2),
                'next_due' => $nextDue ? substr((string) $nextDue, 0, 10) : null,
                'last_paid' => $lastPaid[(int) $finance->id] ?? null,
            ];
        })->values();

        return response()->json(['as_of' => $asOf->toDateString(), 'rows' => $rows]);
    }

    /**
     * Not Paid report for finance / leasing (follow-up list).
     * - Period: one day (date) or a range (date_from + date_to). Default: today (business date). No future dates.
     * - Rows: ACTIVE finances started on or before the period end with NO payment (payment_amount > 0) in the period.
     * - "Due" = the finance has arrears, or its next installment date is on or before the period end.
     *   To collect = the larger of arrears and (installment when the next date has come) - arrears already include
     *   passed installments, so they are never added twice.
     * - Still owed = balance_amount; arrears = stored finances.arrears (same as the PAR / Active Member reports).
     */
    public function notPaidReport(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'date' => ['nullable', 'date_format:Y-m-d'],
            'date_from' => ['nullable', 'date_format:Y-m-d'],
            'date_to' => ['nullable', 'date_format:Y-m-d'],
        ]);

        $today = $this->businessToday()->toDateString();
        $periodFrom = $validated['date_from'] ?? $validated['date'] ?? $today;
        $periodTo = $validated['date_to'] ?? $validated['date'] ?? ($validated['date_from'] ?? null ? $today : $periodFrom);
        if ($periodFrom > $periodTo) {
            return response()->json(['message' => 'The "From" date must be on or before the "To" date.'], 422);
        }
        if ($periodTo > $today) {
            return response()->json(['message' => 'The date cannot be after today (' . $today . ').'], 422);
        }

        $query = Finance::query()
            ->with(['customer:id,customer_code,first_name,last_name,phone,nic_passport'])
            ->where('status', 'active')
            ->where(fn ($q) => $q->whereNull('start_date')->orWhereDate('start_date', '<=', $periodTo))
            ->orderBy('id');
        $this->applyFinanceBranchScope($query, $request);
        $finances = $query->get();

        $paidInPeriod = [];
        $lastPaid = [];
        if ($finances->isNotEmpty()) {
            $ids = $finances->pluck('id');
            $paidInPeriod = FinanceCollection::query()
                ->whereIn('finance_id', $ids)
                ->where('payment_amount', '>', 0)
                ->whereDate('payment_date', '>=', $periodFrom)
                ->whereDate('payment_date', '<=', $periodTo)
                ->distinct()
                ->pluck('finance_id')
                ->map(fn ($id) => (int) $id)
                ->flip()
                ->all();
            // Last payment on or before the period end (what staff knew on that day).
            FinanceCollection::query()
                ->whereIn('finance_id', $ids)
                ->where('payment_amount', '>', 0)
                ->whereDate('payment_date', '<=', $periodTo)
                ->groupBy('finance_id')
                ->selectRaw('finance_id, MAX(payment_date) as last_paid')
                ->get()
                ->each(function ($row) use (&$lastPaid): void {
                    $lastPaid[(int) $row->finance_id] = substr((string) $row->last_paid, 0, 10);
                });
        }

        $unpaid = $finances->reject(fn (Finance $finance) => isset($paidInPeriod[(int) $finance->id]));
        $branchNames = Company::query()->whereIn('id', $unpaid->pluck('branch_id')->filter()->unique())->pluck('name', 'id');
        $officerNames = Employee::query()
            ->whereIn('id', $unpaid->pluck('responsible_officer_employee_id')->filter()->unique())
            ->get(['id', 'first_name', 'last_name'])
            ->mapWithKeys(fn ($employee) => [(int) $employee->id => trim(((string) $employee->first_name) . ' ' . ((string) $employee->last_name))]);

        $periodEnd = Carbon::parse($periodTo)->startOfDay();
        $rows = $unpaid->map(function (Finance $finance) use ($branchNames, $officerNames, $lastPaid, $periodTo, $periodEnd) {
            $customer = $finance->customer;
            $vehicle = is_array($finance->vehicle_details) ? $finance->vehicle_details : [];
            $nextDueRaw = $finance->next_collection_date ?: $finance->due_date;
            $nextDue = $nextDueRaw ? substr((string) $nextDueRaw, 0, 10) : null;
            $arrears = round(max((float) ($finance->arrears ?? 0), 0), 2);
            $installment = round(max((float) ($finance->installment_amount ?? 0), 0), 2);
            $stillOwed = round(max((float) ($finance->balance_amount ?? 0), 0), 2);
            $installmentDue = $nextDue !== null && $nextDue <= $periodTo;
            $due = $arrears > 0.01 || $installmentDue;
            $toCollect = $due ? min(max($arrears, $installmentDue ? $installment : 0), $stillOwed) : 0.0;
            $last = $lastPaid[(int) $finance->id] ?? null;
            $sinceFrom = $last ?? ($finance->start_date ? substr((string) $finance->start_date, 0, 10) : null);

            return [
                'id' => (int) $finance->id,
                'customer_id' => (int) $finance->customer_id,
                'customer_code' => (string) ($customer?->customer_code ?? ''),
                'customer_name' => trim(((string) ($customer?->first_name ?? '')) . ' ' . ((string) ($customer?->last_name ?? ''))),
                'nic' => (string) ($customer?->nic_passport ?? ''),
                'phone' => (string) ($customer?->phone ?? ''),
                'branch' => (string) ($branchNames[(int) $finance->branch_id] ?? ''),
                'officer' => (string) ($officerNames[(int) $finance->responsible_officer_employee_id] ?? ''),
                'type' => self::isDraftLoanProductType((string) ($finance->product_type ?? '')) ? 'speed_draft' : 'leasing',
                'product' => (string) ($finance->product_type ?: $finance->finance_type ?: ''),
                'vehicle_no' => (string) ($vehicle['vehicle_no'] ?? $finance->asset_reference ?? ''),
                'frequency' => (string) ($finance->installment_frequency ?? ''),
                'installment' => $installment,
                'still_owed' => $stillOwed,
                'arrears' => $arrears,
                'next_due' => $nextDue,
                'due' => $due,
                'to_collect' => round($toCollect, 2),
                'last_paid' => $last,
                'days_since_paid' => $sinceFrom ? (int) Carbon::parse($sinceFrom)->startOfDay()->diffInDays($periodEnd) : null,
                'never_paid' => $last === null,
            ];
        })->sortByDesc('to_collect')->values();

        return response()->json([
            'from' => $periodFrom,
            'to' => $periodTo,
            'today' => $today,
            'active_count' => $finances->count(),
            'paid_count' => count($paidInPeriod),
            'rows' => $rows,
        ]);
    }

    /**
     * Finance / Leasing "amount to be collected today" (same idea as the microfinance Due Today report).
     *
     * Who sees what (decided here, so the browser cannot widen it):
     *  - Admin / privileged users: every finance in their branch scope, with an optional officer filter.
     *  - Everyone else: only finances assigned to their account
     *    (responsible officer = their employee record, or branch manager = their user).
     *
     * Figures are the position at the START of the date; payments on the date are "paid today".
     *  - Active finances, plus finances that a payment on the date paid off.
     *  - Leasing: contract schedule (financeContractSchedule). Earlier unpaid = installments due before the
     *    date - paid before the date (negative = paid ahead), never more than still owed. After the last due
     *    date everything still owed is earlier unpaid. Grace days are not used: an installment due yesterday
     *    is still money to collect today (same as microfinance).
     *  - Speed Draft: due when its open due date is on or before the date. Installment = that month's interest.
     *    Earlier unpaid = arrears (unpaid interest already added to the draft value).
     *  - To collect = installment + earlier unpaid (0 .. still owed). Still to collect = to collect - paid today.
     */
    public function dueTodayReport(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'date' => ['nullable', 'date_format:Y-m-d'],
            'include_arrears' => ['nullable', 'boolean'],
            'officer_employee_id' => ['nullable', 'integer', 'min:1'],
        ]);

        $today = $this->businessToday()->toDateString();
        $date = (string) ($validated['date'] ?? $today);
        $includeArrears = filter_var($validated['include_arrears'] ?? false, FILTER_VALIDATE_BOOLEAN);

        /** @var User|null $user */
        $user = $request->user();
        $seeAll = $this->canSeeAllFinanceCollections($user);
        $employeeId = (int) ($user?->employee_id ?? 0);

        $paidOffOnDate = FinanceCollection::query()
            ->whereDate('payment_date', $date)
            ->where('payment_amount', '>', 0)
            ->select('finance_id');

        $query = Finance::query()
            ->with(['customer:id,customer_code,first_name,last_name,phone'])
            ->where(function ($q) use ($paidOffOnDate) {
                $q->where('status', 'active')
                    ->orWhere(fn ($settled) => $settled->where('status', 'settled')->whereIn('id', $paidOffOnDate));
            })
            ->where(fn ($q) => $q->whereNull('start_date')->orWhereDate('start_date', '<=', $date))
            ->orderBy('id');
        $this->applyFinanceBranchScope($query, $request);

        if (!$seeAll) {
            // Only finances assigned to the logged-in account.
            $this->applyAssignedFinanceScope($query, $user);
        } elseif ((int) ($validated['officer_employee_id'] ?? 0) > 0) {
            $query->where('responsible_officer_employee_id', (int) $validated['officer_employee_id']);
        }

        $finances = $query->get();

        $collections = $finances->isEmpty() ? collect() : FinanceCollection::query()
            ->whereIn('finance_id', $finances->pluck('id'))
            ->orderBy('payment_date')
            ->orderBy('id')
            ->get(['id', 'finance_id', 'payment_date', 'payment_amount', 'refund_amount', 'arrears', 'remaining_capital', 'meta'])
            ->groupBy('finance_id');

        $officerIds = $finances->pluck('responsible_officer_employee_id')->filter()->unique();
        if ($seeAll) {
            $officerScope = Finance::query()->where('status', 'active')->whereNotNull('responsible_officer_employee_id');
            $this->applyFinanceBranchScope($officerScope, $request);
            $officerIds = $officerIds->merge($officerScope->distinct()->pluck('responsible_officer_employee_id'))->unique();
        }
        $officerNames = Employee::query()
            ->whereIn('id', $officerIds->values())
            ->get(['id', 'first_name', 'last_name'])
            ->mapWithKeys(fn ($employee) => [(int) $employee->id => trim(((string) $employee->first_name) . ' ' . ((string) $employee->last_name))]);
        $branchNames = Company::query()->whereIn('id', $finances->pluck('branch_id')->filter()->unique())->pluck('name', 'id');

        $dayOf = static fn ($collection): string => substr((string) $collection->payment_date, 0, 10);
        $netPaid = static fn ($collection): float => max((float) $collection->payment_amount - (float) ($collection->refund_amount ?? 0), 0);

        $rows = [];
        foreach ($finances as $finance) {
            $history = $collections->get($finance->id, collect());
            $before = $history->filter(fn ($c) => $dayOf($c) < $date);
            $onDate = $history->filter(fn ($c) => $dayOf($c) === $date);
            $after = $history->filter(fn ($c) => $dayOf($c) > $date);
            $paidBefore = round((float) $before->sum($netPaid), 2);
            $paidToday = round((float) $onDate->sum($netPaid), 2);
            $paidAfter = round((float) $after->sum($netPaid), 2);
            $lastPaid = $before->filter(fn ($c) => (float) $c->payment_amount > 0)->last();
            $isDraft = self::isDraftLoanProductType((string) ($finance->product_type ?? ''));

            $installmentNo = null;
            $terms = null;
            $nextDue = null;
            if ($isDraft) {
                // Speed Draft position at the start of the date.
                $latestBefore = $before->last();
                $changedSince = $onDate->isNotEmpty() || $after->isNotEmpty();
                if (!$changedSince) {
                    // Nothing recorded on or after the date: the stored figures are the start-of-day figures.
                    $owed = round(max((float) ($finance->balance_amount ?? 0), 0), 2);
                    $earlier = round(max((float) ($finance->arrears ?? 0), 0), 2);
                    $openDue = $finance->due_date ? substr((string) $finance->due_date, 0, 10) : null;
                    $interest = round(max((float) ($finance->installment_amount ?? 0), 0), 2);
                } else {
                    $owed = round(max($latestBefore ? (float) $latestBefore->remaining_capital : (float) ($finance->financed_amount ?? 0), 0), 2);
                    $earlier = round(max($latestBefore ? (float) $latestBefore->arrears : 0, 0), 2);
                    $meta = $latestBefore && is_array($latestBefore->meta) ? $latestBefore->meta : [];
                    $openDue = match (true) {
                        $latestBefore === null => $this->resolveFinanceFirstDueDate($finance)->toDateString(),
                        ($meta['model'] ?? '') === self::SPEED_DRAFT_ARREARS_MODEL && !empty($meta['next_due_date']) => substr((string) $meta['next_due_date'], 0, 10),
                        default => $this->computeNextDueDate(Carbon::parse($dayOf($latestBefore))->startOfDay(), 'monthly')->toDateString(),
                    };
                    $interest = round($owed * ((float) ($finance->interest_rate ?? 0)) / 12 / 100, 2);
                }
                if ($owed <= 0.009) {
                    continue;
                }
                $due = $openDue !== null && $openDue <= $date;
                $todayInstallment = $due ? $interest : 0.0;
                $installmentAmount = $interest;
                $dueDate = $openDue;
                $nextDue = $due ? null : $openDue;
                $toCollect = round(max($todayInstallment + $earlier, 0), 2);
                $stillOwedAfter = round(max($owed + $todayInstallment - $paidToday, 0), 2);
            } else {
                // Leasing: contract schedule.
                $owed = round(max((float) ($finance->balance_amount ?? 0) + $paidToday + $paidAfter, 0), 2);
                $schedule = $this->financeContractSchedule($finance);
                if ($owed <= 0.009 || empty($schedule)) {
                    continue;
                }
                $terms = count($schedule);
                $dueBefore = 0.0;
                $dueBeforeCount = 0;
                $todayAmount = 0.0;
                foreach ($schedule as $index => $item) {
                    $itemDate = $item['due_date']->toDateString();
                    if ($itemDate < $date) {
                        $dueBefore = round($dueBefore + $item['amount'], 2);
                        $dueBeforeCount++;
                    } elseif ($itemDate === $date) {
                        $todayAmount = round($todayAmount + $item['amount'], 2);
                        $installmentNo = $index + 1;
                    } elseif ($nextDue === null) {
                        $nextDue = $itemDate;
                    }
                }
                $earlier = $dueBeforeCount >= $terms
                    ? $owed
                    : round(min($dueBefore - $paidBefore, $owed), 2);
                $due = $installmentNo !== null;
                $todayInstallment = $due ? round(min($todayAmount, $owed), 2) : 0.0;
                $installmentAmount = round(max((float) ($finance->installment_amount ?? 0), 0), 2);
                $dueDate = $due ? $date : null;
                $toCollect = round(min(max($todayInstallment + $earlier, 0), $owed), 2);
                $stillOwedAfter = round(max($owed - $paidToday, 0), 2);
            }

            if (!$due && !($includeArrears && $earlier > 0.009)) {
                continue;
            }

            $stillToCollect = round(max($toCollect - $paidToday, 0), 2);
            $state = match (true) {
                $toCollect <= 0.009 => 'covered',
                $paidToday <= 0.009 => 'not_paid',
                $stillToCollect <= 0.009 => 'paid',
                default => 'part_paid',
            };
            $customer = $finance->customer;
            $vehicle = is_array($finance->vehicle_details) ? $finance->vehicle_details : [];
            $officerId = (int) ($finance->responsible_officer_employee_id ?? 0);

            $rows[] = [
                'id' => (int) $finance->id,
                'customer_id' => (int) $finance->customer_id,
                'customer_code' => (string) ($customer?->customer_code ?? ''),
                'customer_name' => trim(((string) ($customer?->first_name ?? '')) . ' ' . ((string) ($customer?->last_name ?? ''))),
                'phone' => (string) ($customer?->phone ?? ''),
                'branch' => (string) ($branchNames[(int) $finance->branch_id] ?? ''),
                'officer_employee_id' => $officerId > 0 ? $officerId : null,
                'officer' => (string) ($officerNames[$officerId] ?? '') ?: 'Unassigned',
                'type' => $isDraft ? 'speed_draft' : 'leasing',
                'product' => (string) ($finance->product_type ?: $finance->finance_type ?: ''),
                'vehicle_no' => (string) ($vehicle['vehicle_no'] ?? $finance->asset_reference ?? ''),
                'frequency' => $isDraft ? 'monthly' : (string) ($finance->installment_frequency ?? ''),
                'status' => (string) $finance->status,
                'due_today' => $due,
                'due_date' => $dueDate,
                'installment_no' => $installmentNo,
                'terms_count' => $terms,
                'installment_amount' => $installmentAmount,
                'today_installment' => $todayInstallment,
                'earlier_unpaid' => $earlier,
                'to_collect' => $toCollect,
                'paid_today' => $paidToday,
                'still_to_collect' => $stillToCollect,
                'still_owed' => $stillOwedAfter,
                'last_paid_date' => $lastPaid ? $dayOf($lastPaid) : null,
                'next_due_date' => $nextDue,
                'state' => $state,
            ];
        }

        usort($rows, static fn ($a, $b) => [$a['officer'], -$a['still_to_collect'], $a['id']] <=> [$b['officer'], -$b['still_to_collect'], $b['id']]);

        $officers = $officerNames
            ->map(fn ($name, $id) => ['id' => (int) $id, 'name' => $name !== '' ? $name : 'Employee #' . $id])
            ->sortBy('name')
            ->values();

        return response()->json([
            'date' => $date,
            'today' => $today,
            'scope' => $seeAll ? 'all' : 'mine',
            'viewer' => [
                'name' => trim((string) ($user?->name ?? '')),
                'employee_id' => $employeeId > 0 ? $employeeId : null,
            ],
            'officers' => $seeAll ? $officers : [],
            'rows' => $rows,
        ]);
    }

    /**
     * Disbursement report for finance / leasing.
     * - Finances started (start_date) in the period. Status "issued" (default) = active + settled, same as the
     *   Charges report; rejected finances were never paid out.
     * - Disbursed = financed_amount (same figure the accounting expense summary uses for finance disbursement).
     *   Charges are shown on their own: the system does not record whether they were taken from the payout.
     * - Contract = refund_amount, paid = total_paid_amount, still owed = balance_amount (0 when settled),
     *   arrears = stored arrears (active only).
     */
    public function disbursementReport(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d'],
            'status' => ['nullable', 'string', 'in:issued,all,active,settled,rejected'],
        ]);
        $today = $this->businessToday()->toDateString();
        $from = (string) ($validated['from'] ?? $this->businessToday()->startOfMonth()->toDateString());
        $to = (string) ($validated['to'] ?? $today);
        if ($from > $to) {
            return response()->json(['message' => 'The "From" date must be on or before the "To" date.'], 422);
        }
        $status = strtolower(trim((string) ($validated['status'] ?? 'issued'))) ?: 'issued';

        $query = Finance::query()
            ->with(['customer:id,customer_code,first_name,last_name,phone,nic_passport'])
            ->whereDate('start_date', '>=', $from)
            ->whereDate('start_date', '<=', $to)
            ->orderBy('start_date')
            ->orderBy('id');
        $this->applyFinanceBranchScope($query, $request);
        if ($status === 'issued') {
            $query->whereIn('status', ['active', 'settled']);
        } elseif ($status !== 'all') {
            $query->where('status', $status);
        }
        $finances = $query->get();

        $branchNames = Company::query()->whereIn('id', $finances->pluck('branch_id')->filter()->unique())->pluck('name', 'id');
        $officerNames = Employee::query()
            ->whereIn('id', $finances->pluck('responsible_officer_employee_id')->filter()->unique())
            ->get(['id', 'first_name', 'last_name'])
            ->mapWithKeys(fn ($employee) => [(int) $employee->id => trim(((string) $employee->first_name) . ' ' . ((string) $employee->last_name))]);

        $rows = $finances->map(function (Finance $finance) use ($branchNames, $officerNames) {
            $customer = $finance->customer;
            $vehicle = is_array($finance->vehicle_details) ? $finance->vehicle_details : [];
            $state = strtolower((string) $finance->status);
            $charges = round(
                (float) ($finance->document_charges ?? 0) + (float) ($finance->insurance_charges ?? 0) + (float) ($finance->stamp_charges ?? 0)
                + (float) ($finance->processing_fee ?? 0) + (float) ($finance->other_charges ?? 0),
                2
            );

            return [
                'id' => (int) $finance->id,
                'start_date' => substr((string) $finance->start_date, 0, 10),
                'end_date' => $finance->finance_end_date ? substr((string) $finance->finance_end_date, 0, 10) : null,
                'status' => $state,
                'customer_id' => (int) $finance->customer_id,
                'customer_code' => (string) ($customer?->customer_code ?? ''),
                'customer_name' => trim(((string) ($customer?->first_name ?? '')) . ' ' . ((string) ($customer?->last_name ?? ''))),
                'nic' => (string) ($customer?->nic_passport ?? ''),
                'phone' => (string) ($customer?->phone ?? ''),
                'branch' => (string) ($branchNames[(int) $finance->branch_id] ?? ''),
                'officer' => (string) ($officerNames[(int) $finance->responsible_officer_employee_id] ?? ''),
                'type' => self::isDraftLoanProductType((string) ($finance->product_type ?? '')) ? 'speed_draft' : 'leasing',
                'product' => (string) ($finance->product_type ?: $finance->finance_type ?: ''),
                'vehicle_no' => (string) ($vehicle['vehicle_no'] ?? $finance->asset_reference ?? ''),
                'asset_value' => round((float) ($finance->amount ?? 0), 2),
                'down_payment' => round((float) ($finance->down_payment ?? 0), 2),
                'disbursed' => round((float) ($finance->financed_amount ?? 0), 2),
                'charges' => $charges,
                'interest_rate' => round((float) ($finance->interest_rate ?? 0), 4),
                'tenure_months' => (int) ($finance->tenure_months ?? 0),
                'frequency' => (string) ($finance->installment_frequency ?? ''),
                'installment' => round(max((float) ($finance->installment_amount ?? 0), 0), 2),
                'contract' => round((float) ($finance->refund_amount ?? 0), 2),
                'paid' => round((float) ($finance->total_paid_amount ?? 0), 2),
                'still_owed' => $state === 'active' ? round(max((float) ($finance->balance_amount ?? 0), 0), 2) : 0.0,
                'arrears' => $state === 'active' ? round(max((float) ($finance->arrears ?? 0), 0), 2) : 0.0,
            ];
        })->values();

        return response()->json(['from' => $from, 'to' => $to, 'today' => $today, 'status' => $status, 'rows' => $rows]);
    }

    /**
     * Days late for a finance with arrears (PAR and Repayment reports share this):
     * walk back over the contract dates already passed (before $asOf), newest first, taking one installment
     * of the arrears each, until the arrears are used up; the oldest one reached is the oldest unpaid date.
     * When the schedule cannot explain the arrears, days are estimated from the number of late installments.
     *
     * @return array{days_late: int, oldest_unpaid: ?string, estimated: bool, late_count: int}
     */
    private function financeDaysLate(Finance $finance, float $arrears, Carbon $asOf): array
    {
        if ($arrears <= 0.01) {
            return ['days_late' => 0, 'oldest_unpaid' => null, 'estimated' => false, 'late_count' => 0];
        }

        $due = array_values(array_filter(
            $this->financeContractSchedule($finance),
            static fn (array $row): bool => $row['due_date']->lt($asOf)
        ));
        $left = $arrears;
        $lateCount = 0;
        $oldest = null;
        for ($i = count($due) - 1; $i >= 0 && $left > 0.01; $i--) {
            $left = round($left - max($due[$i]['amount'], 0.01), 2);
            $lateCount++;
            $oldest = $due[$i]['due_date'];
        }
        if ($oldest !== null && $left <= 0.01) {
            return ['days_late' => (int) $oldest->diffInDays($asOf), 'oldest_unpaid' => $oldest->toDateString(), 'estimated' => false, 'late_count' => $lateCount];
        }

        // Estimate: one period per late installment.
        $installment = max((float) ($finance->installment_amount ?? 0), 0);
        $lateCount = $installment > 0 ? max((int) ceil($arrears / $installment - 0.0001), 1) : 1;
        $unit = match (strtolower((string) $finance->installment_frequency)) {
            'daily' => 1,
            'weekly' => 7,
            'quarterly' => 91,
            'yearly' => 365,
            default => 30,
        };

        return ['days_late' => $lateCount * $unit, 'oldest_unpaid' => null, 'estimated' => true, 'late_count' => $lateCount];
    }

    /**
     * Repayment report for finance / leasing (how well each finance is being repaid).
     * - Finances: active (default), settled, or both ("all"). Rejected finances were never paid out.
     * - Paid = total_paid_amount. Arrears = stored finances.arrears (same as PAR / Not Paid / Active Member).
     * - Should have paid by today = paid + arrears (a finance paid ahead has 0 arrears, so it shows 100%).
     *   On-time % = paid / (paid + arrears). Contract progress % = paid / contract (refund_amount).
     * - Rating: Excellent = no arrears, Good = on-time 90%+, Watch = 70% - 90%, Critical = under 70%.
     * - Days late: shared financeDaysLate (same as the PAR report).
     * - Month columns: payments (payment_amount > 0, not deleted) in the chosen month (YYYY-MM).
     */
    public function repaymentReport(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'month' => ['nullable', 'date_format:Y-m'],
            'status' => ['nullable', 'string', 'in:active,settled,all'],
        ]);
        $asOf = $this->businessToday();
        $month = (string) ($validated['month'] ?? $asOf->format('Y-m'));
        $monthStart = Carbon::createFromFormat('Y-m-d', $month . '-01')->startOfDay();
        $monthEnd = $monthStart->copy()->endOfMonth();
        $status = (string) ($validated['status'] ?? 'active');

        $query = Finance::query()
            ->with(['customer:id,customer_code,first_name,last_name,phone,nic_passport'])
            ->whereIn('status', $status === 'all' ? ['active', 'settled'] : [$status])
            ->orderBy('id');
        $this->applyFinanceBranchScope($query, $request);
        $finances = $query->get();

        $branchNames = Company::query()->whereIn('id', $finances->pluck('branch_id')->filter()->unique())->pluck('name', 'id');
        $officerNames = Employee::query()
            ->whereIn('id', $finances->pluck('responsible_officer_employee_id')->filter()->unique())
            ->get(['id', 'first_name', 'last_name'])
            ->mapWithKeys(fn ($employee) => [(int) $employee->id => trim(((string) $employee->first_name) . ' ' . ((string) $employee->last_name))]);

        $lastPaid = [];
        $monthPaid = [];
        $monthCount = [];
        if ($finances->isNotEmpty()) {
            $ids = $finances->pluck('id');
            FinanceCollection::query()
                ->whereIn('finance_id', $ids)
                ->where('payment_amount', '>', 0)
                ->groupBy('finance_id')
                ->selectRaw('finance_id, MAX(payment_date) as last_paid')
                ->get()
                ->each(function ($row) use (&$lastPaid): void {
                    $lastPaid[(int) $row->finance_id] = substr((string) $row->last_paid, 0, 10);
                });
            FinanceCollection::query()
                ->whereIn('finance_id', $ids)
                ->where('payment_amount', '>', 0)
                ->whereDate('payment_date', '>=', $monthStart->toDateString())
                ->whereDate('payment_date', '<=', $monthEnd->toDateString())
                ->groupBy('finance_id')
                ->selectRaw('finance_id, ROUND(SUM(payment_amount), 2) as paid, COUNT(*) as payments')
                ->get()
                ->each(function ($row) use (&$monthPaid, &$monthCount): void {
                    $monthPaid[(int) $row->finance_id] = round((float) $row->paid, 2);
                    $monthCount[(int) $row->finance_id] = (int) $row->payments;
                });
        }

        $rows = $finances->map(function (Finance $finance) use ($asOf, $branchNames, $officerNames, $lastPaid, $monthPaid, $monthCount) {
            $state = strtolower((string) $finance->status);
            $active = $state === 'active';
            $paid = round(max((float) ($finance->total_paid_amount ?? 0), 0), 2);
            $contract = round(max((float) ($finance->refund_amount ?? 0), 0), 2);
            $arrears = $active ? round(max((float) ($finance->arrears ?? 0), 0), 2) : 0.0;
            $shouldHavePaid = round($paid + $arrears, 2);
            $onTime = $shouldHavePaid > 0 ? round($paid / $shouldHavePaid * 100, 2) : 100.0;
            $rating = $arrears <= 0.01 ? 'excellent' : ($onTime >= 90 ? 'good' : ($onTime >= 70 ? 'watch' : 'critical'));
            $late = $active ? $this->financeDaysLate($finance, $arrears, $asOf) : ['days_late' => 0, 'oldest_unpaid' => null, 'estimated' => false, 'late_count' => 0];
            $customer = $finance->customer;
            $vehicle = is_array($finance->vehicle_details) ? $finance->vehicle_details : [];
            $nextDue = $finance->next_collection_date ?: $finance->due_date;

            return [
                'id' => (int) $finance->id,
                'status' => $state,
                'customer_id' => (int) $finance->customer_id,
                'customer_code' => (string) ($customer?->customer_code ?? ''),
                'customer_name' => trim(((string) ($customer?->first_name ?? '')) . ' ' . ((string) ($customer?->last_name ?? ''))),
                'nic' => (string) ($customer?->nic_passport ?? ''),
                'phone' => (string) ($customer?->phone ?? ''),
                'branch' => (string) ($branchNames[(int) $finance->branch_id] ?? ''),
                'officer' => (string) ($officerNames[(int) $finance->responsible_officer_employee_id] ?? ''),
                'type' => self::isDraftLoanProductType((string) ($finance->product_type ?? '')) ? 'speed_draft' : 'leasing',
                'product' => (string) ($finance->product_type ?: $finance->finance_type ?: ''),
                'vehicle_no' => (string) ($vehicle['vehicle_no'] ?? $finance->asset_reference ?? ''),
                'start_date' => $finance->start_date ? substr((string) $finance->start_date, 0, 10) : null,
                'end_date' => $finance->finance_end_date ? substr((string) $finance->finance_end_date, 0, 10) : null,
                'financed_amount' => round((float) ($finance->financed_amount ?? 0), 2),
                'installment' => round(max((float) ($finance->installment_amount ?? 0), 0), 2),
                'frequency' => (string) ($finance->installment_frequency ?? ''),
                'contract' => $contract,
                'paid' => $paid,
                'still_owed' => $active ? round(max((float) ($finance->balance_amount ?? 0), 0), 2) : 0.0,
                'arrears' => $arrears,
                'should_have_paid' => $shouldHavePaid,
                'on_time_pct' => $onTime,
                'progress_pct' => $contract > 0 ? round(min($paid / $contract * 100, 100), 2) : ($state === 'settled' ? 100.0 : 0.0),
                'rating' => $rating,
                'days_late' => $late['days_late'],
                'days_estimated' => $late['estimated'],
                'oldest_unpaid_date' => $late['oldest_unpaid'],
                'next_due' => $active && $nextDue ? substr((string) $nextDue, 0, 10) : null,
                'last_paid' => $lastPaid[(int) $finance->id] ?? null,
                'month_paid' => $monthPaid[(int) $finance->id] ?? 0.0,
                'month_payments' => $monthCount[(int) $finance->id] ?? 0,
            ];
        })->values();

        return response()->json([
            'as_of' => $asOf->toDateString(),
            'month' => $month,
            'status' => $status,
            'rows' => $rows,
        ]);
    }

    /**
     * Customer payment history for finance / leasing.
     * - Without customer_id: every customer who has a finance (rejected ones left out), with totals, for the picker.
     * - With customer_id: that customer's finances and every payment on them (optional from / to on the payment date).
     * Payment rules = the Collection report: payment_amount > 0, not deleted, cash = payment_amount - refund_amount,
     * interest = interest_paid, capital = principal_paid, early settlement deduction = interest_rebate (not cash).
     * Still owed = balance_amount (0 when settled); arrears = stored arrears (active only).
     */
    public function customerHistoryReport(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'customer_id' => ['nullable', 'integer', 'min:1'],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d'],
        ]);
        $customerId = (int) ($validated['customer_id'] ?? 0);
        $from = $validated['from'] ?? null;
        $to = $validated['to'] ?? null;
        if ($from && $to && $from > $to) {
            return response()->json(['message' => 'The "From" date must be on or before the "To" date.'], 422);
        }

        $query = Finance::query()
            ->with(['customer:id,customer_code,first_name,last_name,phone,nic_passport'])
            ->where('status', '!=', 'rejected')
            ->when($customerId > 0, fn ($q) => $q->where('customer_id', $customerId))
            ->orderBy('id');
        $this->applyFinanceBranchScope($query, $request);
        $finances = $query->get();

        $paidStats = [];
        if ($finances->isNotEmpty()) {
            FinanceCollection::query()
                ->whereIn('finance_id', $finances->pluck('id'))
                ->where('payment_amount', '>', 0)
                ->groupBy('finance_id')
                ->selectRaw('finance_id, COUNT(*) as payments, MAX(payment_date) as last_paid, MIN(payment_date) as first_paid')
                ->get()
                ->each(function ($row) use (&$paidStats): void {
                    $paidStats[(int) $row->finance_id] = [
                        'payments' => (int) $row->payments,
                        'last_paid' => substr((string) $row->last_paid, 0, 10),
                        'first_paid' => substr((string) $row->first_paid, 0, 10),
                    ];
                });
        }

        $financeRows = $finances->map(function (Finance $finance) use ($paidStats) {
            $state = strtolower((string) $finance->status);
            $active = $state === 'active';
            $vehicle = is_array($finance->vehicle_details) ? $finance->vehicle_details : [];
            $stats = $paidStats[(int) $finance->id] ?? null;

            return [
                'id' => (int) $finance->id,
                'customer_id' => (int) $finance->customer_id,
                'status' => $state,
                'type' => self::isDraftLoanProductType((string) ($finance->product_type ?? '')) ? 'speed_draft' : 'leasing',
                'product' => (string) ($finance->product_type ?: $finance->finance_type ?: ''),
                'vehicle_no' => (string) ($vehicle['vehicle_no'] ?? $finance->asset_reference ?? ''),
                'start_date' => $finance->start_date ? substr((string) $finance->start_date, 0, 10) : null,
                'end_date' => $finance->finance_end_date ? substr((string) $finance->finance_end_date, 0, 10) : null,
                'financed_amount' => round((float) ($finance->financed_amount ?? 0), 2),
                'installment' => round(max((float) ($finance->installment_amount ?? 0), 0), 2),
                'frequency' => (string) ($finance->installment_frequency ?? ''),
                'contract' => round((float) ($finance->refund_amount ?? 0), 2),
                'paid' => round((float) ($finance->total_paid_amount ?? 0), 2),
                'still_owed' => $active ? round(max((float) ($finance->balance_amount ?? 0), 0), 2) : 0.0,
                'arrears' => $active ? round(max((float) ($finance->arrears ?? 0), 0), 2) : 0.0,
                'payments' => $stats['payments'] ?? 0,
                'first_paid' => $stats['first_paid'] ?? null,
                'last_paid' => $stats['last_paid'] ?? null,
            ];
        })->values();

        $customerOf = function (Finance $finance): array {
            $customer = $finance->customer;

            return [
                'customer_id' => (int) $finance->customer_id,
                'customer_code' => (string) ($customer?->customer_code ?? ''),
                'customer_name' => trim(((string) ($customer?->first_name ?? '')) . ' ' . ((string) ($customer?->last_name ?? ''))),
                'nic' => (string) ($customer?->nic_passport ?? ''),
                'phone' => (string) ($customer?->phone ?? ''),
            ];
        };

        if ($customerId <= 0) {
            // Picker: one line per customer.
            $customers = $finances->groupBy('customer_id')->map(function ($list) use ($customerOf, $financeRows) {
                $rows = $financeRows->whereIn('id', $list->pluck('id')->all());
                $vehicles = $rows->pluck('vehicle_no')->filter()->unique()->values()->all();

                return $customerOf($list->first()) + [
                    'finances' => $rows->count(),
                    'active' => $rows->where('status', 'active')->count(),
                    'vehicles' => $vehicles,
                    'paid' => round((float) $rows->sum('paid'), 2),
                    'still_owed' => round((float) $rows->sum('still_owed'), 2),
                    'arrears' => round((float) $rows->sum('arrears'), 2),
                    'payments' => (int) $rows->sum('payments'),
                    'last_paid' => $rows->pluck('last_paid')->filter()->max(),
                ];
            })->values();

            return response()->json(['customers' => $customers]);
        }

        if ($finances->isEmpty()) {
            return response()->json(['message' => 'No finances found for this customer.'], 404);
        }

        $payments = FinanceCollection::query()
            ->leftJoin('users as collector', 'collector.id', '=', DB::raw('COALESCE(finance_collections.collector_id, finance_collections.created_by)'))
            ->whereIn('finance_collections.finance_id', $finances->pluck('id'))
            ->where('finance_collections.payment_amount', '>', 0)
            ->when($from, fn ($q) => $q->whereDate('finance_collections.payment_date', '>=', $from))
            ->when($to, fn ($q) => $q->whereDate('finance_collections.payment_date', '<=', $to))
            ->orderBy('finance_collections.payment_date')
            ->orderBy('finance_collections.id')
            ->get([
                'finance_collections.id',
                'finance_collections.finance_id',
                'finance_collections.payment_date',
                'finance_collections.payment_amount',
                'finance_collections.refund_amount',
                'finance_collections.pay_type',
                'finance_collections.reference_no',
                'finance_collections.cheque_no',
                'finance_collections.interest_paid',
                'finance_collections.principal_paid',
                'finance_collections.interest_rebate',
                'finance_collections.arrears',
                'finance_collections.meta',
                'collector.name as collector_name',
            ])
            ->map(function ($row) {
                $meta = is_array($row->meta) ? $row->meta : (json_decode((string) ($row->meta ?? ''), true) ?: []);

                return [
                    'id' => (int) $row->id,
                    'bill_no' => 'BILL-FIN-' . (int) $row->finance_id . '-' . (int) $row->id,
                    'finance_id' => (int) $row->finance_id,
                    'payment_date' => substr((string) $row->payment_date, 0, 10),
                    'pay_type' => (string) ($row->pay_type ?? ''),
                    'reference' => (string) ($row->reference_no ?: $row->cheque_no ?: ''),
                    'collector' => (string) ($row->collector_name ?? ''),
                    'amount' => round(max((float) $row->payment_amount - (float) ($row->refund_amount ?? 0), 0), 2),
                    'refund' => round(max((float) ($row->refund_amount ?? 0), 0), 2),
                    'interest' => round((float) ($row->interest_paid ?? 0), 2),
                    'capital' => round((float) ($row->principal_paid ?? 0), 2),
                    'rebate' => round(max((float) ($row->interest_rebate ?? 0), 0), 2),
                    'arrears_after' => round(max((float) ($row->arrears ?? 0), 0), 2),
                    'early_settlement' => (bool) ($meta['early_settlement'] ?? false),
                ];
            })
            ->values();

        return response()->json([
            'customer' => $customerOf($finances->first()),
            'from' => $from,
            'to' => $to,
            'finances' => $financeRows,
            'payments' => $payments,
        ]);
    }

    /**
     * Outstanding customers for finance / leasing: every ACTIVE finance that still owes (balance_amount > 0).
     * - Still owed = balance_amount. Capital owed = financeCapitalOwed (same as Summary "Asset value" / PAR).
     * - Arrears = stored arrears; days late = financeDaysLate (same as PAR).
     * - Paid in period: payments (payment_amount > 0, not deleted) in the chosen day / range (default today; no future dates).
     */
    public function outstandingReport(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'date_from' => ['nullable', 'date_format:Y-m-d'],
            'date_to' => ['nullable', 'date_format:Y-m-d'],
        ]);
        $asOf = $this->businessToday();
        $today = $asOf->toDateString();
        $periodFrom = (string) ($validated['date_from'] ?? $today);
        $periodTo = (string) ($validated['date_to'] ?? (isset($validated['date_from']) ? $today : $periodFrom));
        if ($periodFrom > $periodTo) {
            return response()->json(['message' => 'The "From" date must be on or before the "To" date.'], 422);
        }
        if ($periodTo > $today) {
            return response()->json(['message' => 'The date cannot be after today (' . $today . ').'], 422);
        }

        $query = Finance::query()
            ->with(['customer:id,customer_code,first_name,last_name,phone,nic_passport'])
            ->where('status', 'active')
            ->where('balance_amount', '>', 0.009)
            ->orderBy('id');
        $this->applyFinanceBranchScope($query, $request);
        $finances = $query->get();

        $branchNames = Company::query()->whereIn('id', $finances->pluck('branch_id')->filter()->unique())->pluck('name', 'id');
        $officerNames = Employee::query()
            ->whereIn('id', $finances->pluck('responsible_officer_employee_id')->filter()->unique())
            ->get(['id', 'first_name', 'last_name'])
            ->mapWithKeys(fn ($employee) => [(int) $employee->id => trim(((string) $employee->first_name) . ' ' . ((string) $employee->last_name))]);

        $latestCapital = [];
        $lastPaid = [];
        $periodPaid = [];
        $periodCount = [];
        if ($finances->isNotEmpty()) {
            FinanceCollection::query()
                ->whereIn('finance_id', $finances->pluck('id'))
                ->orderBy('finance_id')
                ->orderBy('payment_date')
                ->orderBy('id')
                ->get(['finance_id', 'remaining_capital', 'payment_date', 'payment_amount', 'refund_amount'])
                ->each(function ($row) use (&$latestCapital, &$lastPaid, &$periodPaid, &$periodCount, $periodFrom, $periodTo): void {
                    $id = (int) $row->finance_id;
                    // Same as the PAR report: latest remaining capital on any collection row.
                    $latestCapital[$id] = (float) $row->remaining_capital;
                    if ((float) $row->payment_amount <= 0) {
                        return;
                    }
                    $date = substr((string) $row->payment_date, 0, 10);
                    $lastPaid[$id] = $date;
                    if ($date >= $periodFrom && $date <= $periodTo) {
                        $periodPaid[$id] = round(($periodPaid[$id] ?? 0) + max((float) $row->payment_amount - (float) ($row->refund_amount ?? 0), 0), 2);
                        $periodCount[$id] = ($periodCount[$id] ?? 0) + 1;
                    }
                });
        }

        $rows = $finances->map(function (Finance $finance) use ($asOf, $today, $branchNames, $officerNames, $latestCapital, $lastPaid, $periodPaid, $periodCount) {
            $id = (int) $finance->id;
            $arrears = round(max((float) ($finance->arrears ?? 0), 0), 2);
            $late = $this->financeDaysLate($finance, $arrears, $asOf);
            $customer = $finance->customer;
            $vehicle = is_array($finance->vehicle_details) ? $finance->vehicle_details : [];
            $nextDue = $finance->next_collection_date ?: $finance->due_date;
            $endDate = $finance->finance_end_date ? substr((string) $finance->finance_end_date, 0, 10) : null;

            return [
                'id' => $id,
                'customer_id' => (int) $finance->customer_id,
                'customer_code' => (string) ($customer?->customer_code ?? ''),
                'customer_name' => trim(((string) ($customer?->first_name ?? '')) . ' ' . ((string) ($customer?->last_name ?? ''))),
                'nic' => (string) ($customer?->nic_passport ?? ''),
                'phone' => (string) ($customer?->phone ?? ''),
                'branch' => (string) ($branchNames[(int) $finance->branch_id] ?? ''),
                'officer' => (string) ($officerNames[(int) $finance->responsible_officer_employee_id] ?? ''),
                'type' => self::isDraftLoanProductType((string) ($finance->product_type ?? '')) ? 'speed_draft' : 'leasing',
                'product' => (string) ($finance->product_type ?: $finance->finance_type ?: ''),
                'vehicle_no' => (string) ($vehicle['vehicle_no'] ?? $finance->asset_reference ?? ''),
                'start_date' => $finance->start_date ? substr((string) $finance->start_date, 0, 10) : null,
                'end_date' => $endDate,
                'contract_ended' => $endDate !== null && $endDate < $today,
                'installment' => round(max((float) ($finance->installment_amount ?? 0), 0), 2),
                'frequency' => (string) ($finance->installment_frequency ?? ''),
                'contract' => round((float) ($finance->refund_amount ?? 0), 2),
                'paid' => round((float) ($finance->total_paid_amount ?? 0), 2),
                'still_owed' => round(max((float) ($finance->balance_amount ?? 0), 0), 2),
                'capital_owed' => $this->financeCapitalOwed($finance, $latestCapital[$id] ?? null),
                'arrears' => $arrears,
                'days_late' => $late['days_late'],
                'days_estimated' => $late['estimated'],
                'next_due' => $nextDue ? substr((string) $nextDue, 0, 10) : null,
                'last_paid' => $lastPaid[$id] ?? null,
                'period_paid' => $periodPaid[$id] ?? 0.0,
                'period_payments' => $periodCount[$id] ?? 0,
            ];
        })->sortByDesc('still_owed')->values();

        return response()->json(['as_of' => $today, 'from' => $periodFrom, 'to' => $periodTo, 'rows' => $rows]);
    }

    /**
     * Capital still out on a finance (Summary "Asset value" and PAR "capital at risk"):
     * remaining capital after the last payment, or the financed amount when nothing is paid.
     * Speed Draft: the draft value less the unpaid interest added to it (arrears).
     */
    private function financeCapitalOwed(Finance $finance, ?float $latestRemainingCapital): float
    {
        // One rule for every screen and report: see PortfolioTotals.
        return \App\Services\Reports\PortfolioTotals::financeCapitalOwed($finance, $latestRemainingCapital);
    }

    /**
     * Live snapshot for the Finance main page (same cards as the Microfinance summary).
     *
     * - total_outstanding: what active customers still owe = balance_amount (already net of payments).
     * - asset_value: capital still out = remaining capital after the last payment (financed amount
     *   when nothing is paid). Speed Draft: draft value less the unpaid interest added to it (arrears).
     * - imagine_profit: contract interest of active loans = (balance + total paid) − financed amount.
     * - today / month collection: cash received (payment − refund), every loan, business date.
     * - today / month profit: interest paid in those payments.
     */
    public function summarySnapshot(Request $request): JsonResponse
    {
        $today = $this->businessToday();
        $todayText = $today->toDateString();
        $monthStart = $today->copy()->startOfMonth()->toDateString();

        $activeQuery = Finance::query()->where('status', 'active');
        $this->applyFinanceBranchScope($activeQuery, $request);
        $active = $activeQuery->get(['id', 'product_type', 'financed_amount', 'balance_amount', 'total_paid_amount', 'arrears']);

        $latestCapital = [];
        if ($active->isNotEmpty()) {
            FinanceCollection::query()
                ->whereIn('finance_id', $active->pluck('id'))
                ->orderBy('finance_id')
                ->orderBy('payment_date')
                ->orderBy('id')
                ->get(['finance_id', 'remaining_capital'])
                ->each(function ($row) use (&$latestCapital): void {
                    $latestCapital[(int) $row->finance_id] = (float) $row->remaining_capital;
                });
        }

        $groups = [
            'leasing' => ['loans' => 0, 'outstanding' => 0.0, 'asset_value' => 0.0, 'imagine_profit' => 0.0],
            'speed_draft' => ['loans' => 0, 'outstanding' => 0.0, 'asset_value' => 0.0, 'imagine_profit' => 0.0],
        ];
        foreach ($active as $finance) {
            $isDraft = self::isDraftLoanProductType((string) ($finance->product_type ?? ''));
            $key = $isDraft ? 'speed_draft' : 'leasing';
            $balance = max((float) $finance->balance_amount, 0);
            $paid = max((float) $finance->total_paid_amount, 0);
            $financed = max((float) $finance->financed_amount, 0);
            $capital = $this->financeCapitalOwed($finance, $latestCapital[(int) $finance->id] ?? null);

            $groups[$key]['loans']++;
            $groups[$key]['outstanding'] += $balance;
            $groups[$key]['asset_value'] += $capital;
            $groups[$key]['imagine_profit'] += max($balance + $paid - $financed, 0);
        }

        $collectionTotals = function (string $from, string $to) use ($request): array {
            $query = FinanceCollection::query()
                ->join('finances', 'finances.id', '=', 'finance_collections.finance_id')
                ->whereNull('finances.deleted_at')
                ->whereBetween('finance_collections.payment_date', [$from, $to]);
            $this->applyFinanceBranchScope($query, $request, 'finances.branch_id');

            $row = $query->selectRaw('
                COALESCE(SUM(GREATEST(finance_collections.payment_amount - COALESCE(finance_collections.refund_amount, 0), 0)), 0) AS cash,
                COALESCE(SUM(finance_collections.interest_paid), 0) AS interest,
                SUM(CASE WHEN finance_collections.payment_amount > 0 THEN 1 ELSE 0 END) AS payments
            ')->first();

            return [
                'collection' => round((float) ($row->cash ?? 0), 2),
                'profit' => round((float) ($row->interest ?? 0), 2),
                'payments' => (int) ($row->payments ?? 0),
            ];
        };

        $todayTotals = $collectionTotals($todayText, $todayText);
        $monthTotals = $collectionTotals($monthStart, $todayText);

        $sum = fn (string $field): float => round($groups['leasing'][$field] + $groups['speed_draft'][$field], 2);
        foreach ($groups as $key => $group) {
            foreach (['outstanding', 'asset_value', 'imagine_profit'] as $field) {
                $groups[$key][$field] = round($group[$field], 2);
            }
        }

        return response()->json([
            'as_of' => $todayText,
            'month_start' => $monthStart,
            'active_loans' => $active->count(),
            'total_outstanding' => $sum('outstanding'),
            'asset_value' => $sum('asset_value'),
            'imagine_profit' => $sum('imagine_profit'),
            'today_collection' => $todayTotals['collection'],
            'today_profit' => $todayTotals['profit'],
            'today_payments' => $todayTotals['payments'],
            'month_collection' => $monthTotals['collection'],
            'month_profit' => $monthTotals['profit'],
            'month_payments' => $monthTotals['payments'],
            'by_type' => $groups,
        ]);
    }

    public function index(Request $request): JsonResponse
    {
        $perPage = (int) ($request->get('per_page', 20));

        $query = Finance::with(['customer', 'documents'])
            ->orderBy('id', 'desc');

        $this->applyFinanceBranchScope($query, $request);

        if ($request->filled('customer_id')) {
            $query->where('customer_id', (int) $request->get('customer_id'));
        }

        if ($request->filled('status')) {
            $query->where('status', (string) $request->get('status'));
        }

        $statusFilter = strtolower(trim((string) $request->get('status', '')));
        if ($statusFilter === 'pending_approval') {
            $allowedSteps = $this->allowedConfiguredFinanceSteps($request->user());
            if (is_array($allowedSteps)) {
                if (count($allowedSteps) === 0) {
                    $query->whereRaw('1 = 0');
                } else {
                    $query->whereIn(DB::raw("CAST(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(repayment_plan, '$.approval_workflow.current_step')), '1') AS UNSIGNED)"), $allowedSteps);
                }
            }
        }

        $viewer = $request->user();
        $viewerUser = $viewer instanceof User ? $viewer : null;

        // Collection screen: an officer sees only the finances assigned to them.
        // The server decides who may see all; the request can only ask for the scope, never widen it.
        $collectorScope = null;
        if (filter_var($request->get('collector_scope', false), FILTER_VALIDATE_BOOLEAN)) {
            $collectorScope = $this->canSeeAllFinanceCollections($viewerUser) ? 'all' : 'mine';
            if ($collectorScope === 'mine') {
                $this->applyAssignedFinanceScope($query, $viewerUser);
            }
        }

        $data = $query->paginate($perPage);
        // Arrears are not re-calculated here any more (a list request must not write to the database).
        // They are kept up to date by the night job finance:recalculate-arrears (00:15 Asia/Colombo),
        // and when a single loan is opened, edited or paid (show / update / storeCollection).
        $data->getCollection()->transform(function (Finance $finance) use ($viewerUser) {
            if ($finance->relationLoaded('customer') && $finance->customer) {
                $finance->setRelation('customer', $this->normalizeFinanceCustomer($finance->customer));
            }

            $this->appendFinanceWorkflowPermissions($finance, $viewerUser);

            return $finance;
        });

        if ($collectorScope !== null) {
            $payload = $data->toArray();
            $payload['collector_scope'] = $collectorScope;

            return response()->json($payload);
        }

        return response()->json($data);
    }

    public function show(Request $request, int $id): JsonResponse
    {
        $finance = $this->resolveFinanceOrFail($request, $id, ['customer', 'documents', 'workflowEvents' => function ($query) {
            $query->orderByDesc('id');
        }, 'collections' => function ($query) {
            $query->orderByDesc('payment_date')->orderByDesc('id');
        }]);

        $this->applyAutomaticFinanceArrearsAccrual($finance);

        if ($finance->relationLoaded('customer') && $finance->customer) {
            $finance->setRelation('customer', $this->normalizeFinanceCustomer($finance->customer));
        }

        $viewer = $request->user();
        $viewerUser = $viewer instanceof User ? $viewer : null;
        $this->appendFinanceWorkflowPermissions($finance, $viewerUser);

        $payload = $finance->toArray();
        $payload['arrears_breakdown'] = $this->buildFinanceArrearsBreakdown($finance);

        return response()->json($payload);
    }

    public function update(Request $request, int $id): JsonResponse
    {
        $viewer = $request->user();
        $viewerUser = $viewer instanceof User ? $viewer : null;

        if (!$this->canEditFinanceTerms($viewerUser)) {
            return response()->json([
                'message' => 'You do not have permission to edit finance terms.',
            ], 403);
        }

        $validated = $request->validate([
            'finance_type' => ['nullable', 'string', 'max:100'],
            'product_type' => ['nullable', 'string', 'max:100'],
            'asset_reference' => ['nullable', 'string', 'max:190'],
            'amount' => ['nullable', 'numeric', 'min:0.01'],
            'down_payment' => ['nullable', 'numeric', 'min:0'],
            'interest_rate' => ['nullable', 'numeric', 'min:0'],
            'interest_type' => ['nullable', 'in:fixed,reducing'],
            'arrears' => ['nullable', 'numeric', 'min:0'],
            'penalty' => ['nullable', 'numeric', 'min:0'],
            'start_date' => ['nullable', 'date'],
            'next_due_date' => ['nullable', 'date'],
            'tenure_months' => ['nullable', 'integer', 'min:1', 'max:600'],
            'installment_frequency' => ['nullable', 'in:daily,weekly,monthly,quarterly,yearly'],
            'manual_installment_amount' => ['nullable', 'numeric', 'min:0.01'],
            'installment_amount' => ['nullable', 'numeric', 'min:0.01'],
            'responsible_officer_employee_id' => ['nullable', 'integer', 'exists:employees,id'],
            'vehicle_details' => ['nullable', 'array'],
            'valuation_details' => ['nullable', 'array'],
            'guarantor_details' => ['nullable', 'array'],
            'family_financial_details' => ['nullable', 'array'],
            'evaluation_payload_version' => ['nullable', 'integer', 'min:1', 'max:10'],
            'evaluation_payload' => ['nullable', 'array'],
            'document_charges' => ['nullable', 'numeric', 'min:0'],
            'insurance_charges' => ['nullable', 'numeric', 'min:0'],
            'stamp_charges' => ['nullable', 'numeric', 'min:0'],
            'processing_fee' => ['nullable', 'numeric', 'min:0'],
            'other_charges' => ['nullable', 'numeric', 'min:0'],
            'repayment_plan' => ['nullable', 'array'],
            'repayment_plan.installments' => ['nullable', 'array'],
            'repayment_plan.installments.*.installment_no' => ['nullable', 'integer', 'min:1'],
            'repayment_plan.installments.*.payment_date' => ['required_with:repayment_plan.installments', 'date'],
            'repayment_plan.installments.*.amount' => ['required_with:repayment_plan.installments', 'numeric', 'min:0.01'],
            'note' => ['nullable', 'string', 'max:1000'],
        ]);

        $hasUpdateFields =
            array_key_exists('start_date', $validated)
            || array_key_exists('next_due_date', $validated)
            || array_key_exists('tenure_months', $validated)
            || array_key_exists('installment_frequency', $validated)
            || array_key_exists('manual_installment_amount', $validated)
            || array_key_exists('installment_amount', $validated)
            || array_key_exists('repayment_plan', $validated)
            || array_key_exists('finance_type', $validated)
            || array_key_exists('product_type', $validated)
            || array_key_exists('asset_reference', $validated)
            || array_key_exists('amount', $validated)
            || array_key_exists('down_payment', $validated)
            || array_key_exists('interest_rate', $validated)
            || array_key_exists('interest_type', $validated)
            || array_key_exists('arrears', $validated)
            || array_key_exists('penalty', $validated)
            || array_key_exists('responsible_officer_employee_id', $validated)
            || array_key_exists('vehicle_details', $validated)
            || array_key_exists('valuation_details', $validated)
            || array_key_exists('guarantor_details', $validated)
            || array_key_exists('family_financial_details', $validated)
            || array_key_exists('evaluation_payload_version', $validated)
            || array_key_exists('evaluation_payload', $validated)
            || array_key_exists('document_charges', $validated)
            || array_key_exists('insurance_charges', $validated)
            || array_key_exists('stamp_charges', $validated)
            || array_key_exists('processing_fee', $validated)
            || array_key_exists('other_charges', $validated);

        if (!$hasUpdateFields) {
            return response()->json([
                'message' => 'Provide at least one editable field to update the finance record.',
            ], 422);
        }

        $finance = $this->resolveFinanceOrFail($request, $id);

        // Arrears and penalty are worked out by the system from the schedule and payments.
        // The edit form must not overwrite them with whatever is on screen.
        unset($validated['arrears'], $validated['penalty']);

        $hasPayments = FinanceCollection::query()->where('finance_id', $finance->id)->exists();
        if ($hasPayments) {
            $changedMoneyTerms = $this->detectFinanceMoneyTermChanges($finance, $validated);
            if (!empty($changedMoneyTerms)) {
                return response()->json([
                    'message' => 'This loan already has payments. Money terms cannot be changed: ' . implode(', ', $changedMoneyTerms) . '. You can still edit vehicle, guarantor, officer and other details.',
                    'blocked_fields' => $changedMoneyTerms,
                ], 422);
            }

            // Nothing changed in the money terms: keep the stored values exactly as they are.
            foreach (self::FINANCE_MONEY_TERM_FIELDS as $moneyField) {
                unset($validated[$moneyField]);
            }
        }

        if (array_key_exists('responsible_officer_employee_id', $validated) && (int) ($validated['responsible_officer_employee_id'] ?? 0) > 0) {
            $officer = Employee::query()->find((int) $validated['responsible_officer_employee_id']);
            if (!$officer) {
                return response()->json([
                    'message' => 'Selected responsible officer was not found.',
                ], 422);
            }

            if ((int) ($finance->branch_id ?? 0) > 0 && (int) ($officer->branch_id ?? 0) !== (int) ($finance->branch_id ?? 0)) {
                return response()->json([
                    'message' => 'Responsible officer must belong to the same branch as the finance customer.',
                ], 422);
            }
        }

        $repaymentPlan = is_array($finance->repayment_plan) ? $finance->repayment_plan : [];
        $workflow = $this->normalizeFinanceApprovalWorkflowState($repaymentPlan['approval_workflow'] ?? null);
        $currentWorkflowStep = (int) ($workflow['current_step'] ?? 1);

        if (array_key_exists('finance_type', $validated)) {
            $finance->finance_type = (string) ($validated['finance_type'] ?? $finance->finance_type);
        }

        if (array_key_exists('product_type', $validated)) {
            $finance->product_type = (string) ($validated['product_type'] ?? $finance->product_type);
        }

        if (array_key_exists('asset_reference', $validated)) {
            $finance->asset_reference = $validated['asset_reference'];
        }

        if (array_key_exists('interest_type', $validated)) {
            $finance->interest_type = (string) ($validated['interest_type'] ?? 'fixed');
        }

        if (array_key_exists('start_date', $validated)) {
            $finance->start_date = $validated['start_date'] ? Carbon::parse((string) $validated['start_date'])->toDateString() : null;
        }

        if (array_key_exists('interest_rate', $validated)) {
            $finance->setAttribute('interest_rate', round((float) $validated['interest_rate'], 4));
        }

        if (array_key_exists('tenure_months', $validated)) {
            $finance->tenure_months = (int) $validated['tenure_months'];
        }

        if (array_key_exists('installment_frequency', $validated)) {
            $finance->installment_frequency = (string) $validated['installment_frequency'];
        }

        if (array_key_exists('responsible_officer_employee_id', $validated)) {
            $finance->responsible_officer_employee_id = (int) ($validated['responsible_officer_employee_id'] ?? 0) > 0
                ? (int) $validated['responsible_officer_employee_id']
                : null;
        }

        if (array_key_exists('vehicle_details', $validated)) {
            $finance->vehicle_details = is_array($validated['vehicle_details']) ? $validated['vehicle_details'] : null;
        }

        if (array_key_exists('valuation_details', $validated)) {
            $finance->valuation_details = is_array($validated['valuation_details']) ? $validated['valuation_details'] : null;
        }

        if (array_key_exists('guarantor_details', $validated)) {
            $finance->guarantor_details = is_array($validated['guarantor_details']) ? $validated['guarantor_details'] : null;
        }

        if (array_key_exists('family_financial_details', $validated)) {
            $finance->family_financial_details = is_array($validated['family_financial_details']) ? $validated['family_financial_details'] : null;
        }

        if (array_key_exists('evaluation_payload_version', $validated)) {
            $finance->evaluation_payload_version = isset($validated['evaluation_payload_version'])
                ? (int) $validated['evaluation_payload_version']
                : null;
        }

        if (array_key_exists('evaluation_payload', $validated)) {
            $finance->evaluation_payload = is_array($validated['evaluation_payload']) ? $validated['evaluation_payload'] : null;
        }

        if (array_key_exists('document_charges', $validated)) {
            $finance->setAttribute('document_charges', number_format((float) ($validated['document_charges'] ?? 0), 2, '.', ''));
        }

        if (array_key_exists('insurance_charges', $validated)) {
            $finance->setAttribute('insurance_charges', number_format((float) ($validated['insurance_charges'] ?? 0), 2, '.', ''));
        }

        if (array_key_exists('stamp_charges', $validated)) {
            $finance->setAttribute('stamp_charges', number_format((float) ($validated['stamp_charges'] ?? 0), 2, '.', ''));
        }

        if (array_key_exists('processing_fee', $validated)) {
            $finance->setAttribute('processing_fee', number_format((float) ($validated['processing_fee'] ?? 0), 2, '.', ''));
        }

        if (array_key_exists('other_charges', $validated)) {
            $finance->setAttribute('other_charges', number_format((float) ($validated['other_charges'] ?? 0), 2, '.', ''));
        }

        $planRows = $this->extractInstallmentPlanRows($repaymentPlan);

        if ($hasPayments) {
            // Loan already has payments: money terms are locked (checked above). Save only the
            // other details and leave balance, due date and schedule exactly as they are.
            $finance->save();
        } else {
            $amount = array_key_exists('amount', $validated)
                ? (float) $validated['amount']
                : (float) ($finance->amount ?? 0);
            $downPayment = array_key_exists('down_payment', $validated)
                ? (float) ($validated['down_payment'] ?? 0)
                : (float) ($finance->down_payment ?? 0);

            if ($amount <= 0) {
                return response()->json([
                    'message' => 'Asset or loan amount must be greater than zero.',
                ], 422);
            }

            $financedAmount = round(max($amount - $downPayment, 0), 2);

            $annualRate = ((float) ($finance->interest_rate ?? 0)) / 100;
            $tenureMonths = max(1, (int) ($finance->tenure_months ?? 1));
            $frequency = (string) ($finance->installment_frequency ?? 'monthly');
            $interestType = (string) ($finance->interest_type ?? 'fixed');

            $installmentsPerYear = match (strtolower($frequency)) {
                'daily' => 365,
                'weekly' => 52,
                'quarterly' => 4,
                'yearly' => 1,
                default => 12,
            };

            $years = $tenureMonths / 12;
            $installmentCount = max(1, (int) round($years * $installmentsPerYear));
            $periodRate = $installmentsPerYear > 0 ? $annualRate / $installmentsPerYear : 0.0;

            if ($interestType === 'reducing' && $periodRate > 0) {
                $pow = pow(1 + $periodRate, $installmentCount);
                $calculatedInstallment = $financedAmount * $periodRate * $pow / ($pow - 1);
            } else {
                $totalInterest = $financedAmount * $annualRate * $years;
                $calculatedInstallment = ($financedAmount + $totalInterest) / $installmentCount;
            }

            // Server formula decides the installment; a different amount only comes from a full manual schedule.
            $installmentAmount = round($calculatedInstallment, 2);

            if (array_key_exists('repayment_plan', $validated)) {
                $incomingRepaymentPlan = is_array($validated['repayment_plan']) ? $validated['repayment_plan'] : [];
                $candidatePlanRows = $this->extractInstallmentPlanRows($incomingRepaymentPlan);
                $isDraftProduct = self::isDraftLoanProductType((string) ($finance->product_type ?? ''));
                $scheduleError = $this->validateFinanceSchedule(
                    $incomingRepaymentPlan,
                    $candidatePlanRows,
                    $isDraftProduct ? 0.0 : $financedAmount,
                    $finance->start_date ? Carbon::parse((string) $finance->start_date)->toDateString() : null
                );
                if ($scheduleError !== null) {
                    return response()->json(['message' => $scheduleError], 422);
                }

                $repaymentPlan = [
                    ...$repaymentPlan,
                    ...$incomingRepaymentPlan,
                ];

                if (array_key_exists('installments', $incomingRepaymentPlan)) {
                    $repaymentPlan['installments'] = $candidatePlanRows;
                }

                $repaymentPlan = $this->normalizeFinanceRepaymentPenaltyScheme($repaymentPlan);
                $finance->penalty_scheme = isset($repaymentPlan['penalty_scheme'])
                    ? (string) $repaymentPlan['penalty_scheme']
                    : null;
            }

            if (array_key_exists('next_due_date', $validated) && !empty($validated['next_due_date'])) {
                // Remember the first due date staff chose, so later arrears checks start from it.
                $repaymentPlan['first_due_date'] = Carbon::parse((string) $validated['next_due_date'])->toDateString();
            }

            $repaymentPlan['approval_workflow'] = $this->normalizeFinanceApprovalWorkflowState($repaymentPlan['approval_workflow'] ?? $workflow);

            $planRows = $this->extractInstallmentPlanRows($repaymentPlan);
            $startDate = $finance->start_date ? Carbon::parse((string) $finance->start_date) : $this->businessToday();

            if (!empty($planRows)) {
                // No payments yet, so the schedule starts at row 1.
                $installmentAmount = round((float) ($planRows[0]['amount'] ?? $installmentAmount), 2);
                $repaymentPlan['next_installment_index'] = 0;
                $repaymentPlan['total_planned_amount'] = round(array_sum(array_map(static fn ($row) => (float) $row['amount'], $planRows)), 2);
            }

            $isSpeedDraft = self::isDraftLoanProductType((string) ($finance->product_type ?? ''));
            if ($isSpeedDraft) {
                $installmentAmount = round($financedAmount * ($annualRate / 12), 2);
                $finance->installment_frequency = 'monthly';
            }

            $finance->installment_amount = $installmentAmount;
            $finance->forceFill([
                'amount' => number_format($amount, 2, '.', ''),
                'down_payment' => number_format($downPayment, 2, '.', ''),
                'financed_amount' => number_format($financedAmount, 2, '.', ''),
                'repayment_plan' => !empty($repaymentPlan) ? $repaymentPlan : null,
            ]);

            $dueAmount = !empty($planRows)
                ? round((float) ($planRows[0]['amount'] ?? $finance->installment_amount), 2)
                : round((float) $finance->installment_amount, 2);

            $dueDate = array_key_exists('next_due_date', $validated) && !empty($validated['next_due_date'])
                ? Carbon::parse((string) $validated['next_due_date'])
                : $this->resolveFinanceFirstDueDate($finance);

            // Same contract total as approval uses (initializeApprovalTrackingFields):
            // Speed Draft = draft amount, leasing = schedule total or formula total.
            $totalPayable = $isSpeedDraft
                ? round($financedAmount, 2)
                : $this->computeTotalPayableAmount($finance);

            $totalPaid = round((float) ($finance->total_paid_amount ?? 0), 2);
            $balanceAmount = round(max($totalPayable - $totalPaid, 0), 2);

            $dueCapitalAmount = $isSpeedDraft ? 0.00 : $this->computeDueCapitalAmount($finance);
            $dueInterestAmount = $isSpeedDraft
                ? $dueAmount
                : $this->financeNextDueInterest($finance, $financedAmount, $periodRate);
            $financeEndDate = (clone $startDate)->addMonthsNoOverflow((int) $finance->tenure_months);

            $finance->forceFill([
                'refund_amount' => number_format($totalPayable, 2, '.', ''),
                'balance_amount' => number_format($balanceAmount, 2, '.', ''),
                'due_date' => $dueDate,
                'next_collection_date' => $dueDate,
                'due_amount' => number_format($dueAmount, 2, '.', ''),
                'due_capital_amount' => number_format($dueCapitalAmount, 2, '.', ''),
                'due_interest_amount' => number_format($dueInterestAmount, 2, '.', ''),
                'finance_end_date' => $financeEndDate,
                'repayment_plan' => !empty($repaymentPlan) ? $repaymentPlan : null,
            ]);
            $finance->save();

            // Active loan without payments: bring arrears and next due date up to today.
            $this->applyAutomaticFinanceArrearsAccrual($finance);
        }

        $this->logFinanceWorkflowEvent(
            $finance,
            'edit_terms',
            $currentWorkflowStep,
            $currentWorkflowStep,
            $viewerUser,
            (string) ($validated['note'] ?? ''),
            [
                'finance_type' => $finance->finance_type,
                'product_type' => $finance->product_type,
                'start_date' => $finance->start_date,
                'next_due_date' => $finance->due_date,
                'amount' => $finance->amount,
                'down_payment' => $finance->down_payment,
                'financed_amount' => $finance->financed_amount,
                'tenure_months' => $finance->tenure_months,
                'installment_frequency' => $finance->installment_frequency,
                'installment_amount' => $finance->installment_amount,
                'schedule_rows_count' => count($planRows),
            ],
            $workflow
        );

        $fresh = $this->resolveFinanceOrFail($request, $id, ['customer', 'documents', 'workflowEvents' => function ($query) {
            $query->orderByDesc('id');
        }]);

        if ($fresh->relationLoaded('customer') && $fresh->customer) {
            $fresh->setRelation('customer', $this->normalizeFinanceCustomer($fresh->customer));
        }

        $this->appendFinanceWorkflowPermissions($fresh, $viewerUser);

        return response()->json([
            'message' => 'Finance record updated successfully.',
            'data' => $fresh,
        ]);
    }

    public function destroy(Request $request, int $id): JsonResponse
    {
        if (!$this->canRemoveFinanceLoan($request->user())) {
            return response()->json([
                'message' => 'Only Super Admin can remove loans.',
            ], 403);
        }

        $finance = Finance::query()->find($id);
        if (!$finance) {
            return response()->json([
                'message' => 'Finance record not found.',
            ], 404);
        }

        // Soft delete only (base prompt rule 6): the loan and its payments get deleted_at and drop
        // out of every screen and report, but stay in the database for audit and recovery.
        // Documents, workflow history and the Speed Draft mirror row are kept as they are.
        DB::transaction(function () use ($finance) {
            FinanceCollection::query()->where('finance_id', $finance->id)->delete();
            $finance->delete();
        });

        return response()->json([
            'message' => 'Loan removed successfully.',
        ]);
    }

    public function incomeExpenseReport(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'from_date' => ['nullable', 'date'],
            'to_date' => ['nullable', 'date'],
            'product_type' => ['nullable', 'string', 'max:100'],
            'status' => ['nullable', 'string', 'max:50'],
            'group_by' => ['nullable', 'in:day,month'],
            'company_id' => ['nullable', 'integer', 'exists:companies,id'],
            'branch_id' => ['nullable', 'integer', 'exists:companies,id'],
        ]);

        $groupBy = (string) ($validated['group_by'] ?? 'month');

        $collectionsBase = FinanceCollection::query()
            ->join('finances', 'finances.id', '=', 'finance_collections.finance_id');

        // Only finances that were paid out (rejected / pending were never disbursed).
        $disbursementsBase = Finance::query()->whereIn('finances.status', \App\Services\Reports\PortfolioTotals::FINANCE_ISSUED);

        $requestedCompanyId = (int) ($validated['company_id'] ?? $validated['branch_id'] ?? 0);
        $branchId = $requestedCompanyId > 0 ? $requestedCompanyId : $this->scopedBranchId($request);
        $company = $branchId ? Company::query()->find($branchId) : null;

        if ($branchId !== null) {
            $collectionsBase->where('finances.branch_id', $branchId);
            $disbursementsBase->where('finances.branch_id', $branchId);
        }

        if (!empty($validated['from_date'])) {
            $collectionsBase->whereDate('finance_collections.payment_date', '>=', $validated['from_date']);
            $disbursementsBase->whereDate('finances.start_date', '>=', $validated['from_date']);
        }

        if (!empty($validated['to_date'])) {
            $collectionsBase->whereDate('finance_collections.payment_date', '<=', $validated['to_date']);
            $disbursementsBase->whereDate('finances.start_date', '<=', $validated['to_date']);
        }

        if (!empty($validated['product_type'])) {
            $productType = strtolower(trim((string) $validated['product_type']));
            $collectionsBase->whereRaw('LOWER(finances.product_type) = ?', [$productType]);
            $disbursementsBase->whereRaw('LOWER(finances.product_type) = ?', [$productType]);
        }

        if (!empty($validated['status'])) {
            $status = strtolower(trim((string) $validated['status']));
            $collectionsBase->whereRaw('LOWER(finances.status) = ?', [$status]);
            $disbursementsBase->whereRaw('LOWER(finances.status) = ?', [$status]);
        }

        $incomeRows = (clone $collectionsBase)
            ->selectRaw($this->periodGroupExpression('finance_collections.payment_date', $groupBy) . ' as period')
            ->selectRaw('SUM(finance_collections.interest_paid) as interest_income')
            ->selectRaw('SUM(finance_collections.payment_amount) as total_collections')
            ->selectRaw('SUM(finance_collections.refund_amount) as refund_expense')
            ->groupBy('period')
            ->orderBy('period')
            ->get();

        $disbursementRows = (clone $disbursementsBase)
            ->selectRaw($this->periodGroupExpression('finances.start_date', $groupBy) . ' as period')
            ->selectRaw('SUM(finances.financed_amount) as disbursement_expense')
            ->selectRaw('COUNT(*) as disbursement_accounts')
            ->groupBy('period')
            ->orderBy('period')
            ->get();

        $loanCollectionsBase = LoanRequestCollection::query()
            ->join('loan_requests', 'loan_requests.id', '=', 'loan_request_collections.loan_request_id');

        $loanDisbursementsBase = LoanRequest::query()
            ->whereIn('loan_requests.status', ['approved', 'closed']);

        if ($branchId !== null) {
            $loanCollectionsBase->where('loan_requests.branch_id', $branchId);
            $loanDisbursementsBase->where('loan_requests.branch_id', $branchId);
        }

        if (!empty($validated['from_date'])) {
            $loanCollectionsBase->whereDate('loan_request_collections.collection_date', '>=', $validated['from_date']);
            $loanDisbursementsBase->whereRaw('DATE(COALESCE(loan_requests.last_action_at, loan_requests.created_at)) >= ?', [$validated['from_date']]);
        }

        if (!empty($validated['to_date'])) {
            $loanCollectionsBase->whereDate('loan_request_collections.collection_date', '<=', $validated['to_date']);
            $loanDisbursementsBase->whereRaw('DATE(COALESCE(loan_requests.last_action_at, loan_requests.created_at)) <= ?', [$validated['to_date']]);
        }

        if (!empty($validated['product_type'])) {
            $productType = strtolower(trim((string) $validated['product_type']));
            $loanCollectionsBase->whereRaw('LOWER(loan_requests.loan_product) = ?', [$productType]);
            $loanDisbursementsBase->whereRaw('LOWER(loan_requests.loan_product) = ?', [$productType]);
        }

        if (!empty($validated['status'])) {
            $status = strtolower(trim((string) $validated['status']));
            if ($status === 'active') {
                $loanCollectionsBase->where('loan_requests.status', 'approved');
                $loanDisbursementsBase->where('loan_requests.status', 'approved');
            } else {
                $loanCollectionsBase->whereRaw('LOWER(loan_requests.status) = ?', [$status]);
                $loanDisbursementsBase->whereRaw('LOWER(loan_requests.status) = ?', [$status]);
            }
        }

        $instantLoanCollectionCount = (int) (clone $loanCollectionsBase)->count('loan_request_collections.id');

        $loanCollectionRows = (clone $loanCollectionsBase)
            ->selectRaw($this->periodGroupExpression('loan_request_collections.collection_date', $groupBy) . ' as period')
            ->selectRaw('SUM(loan_request_collections.collected_amount) as total_collections')
            ->selectRaw(
                'SUM(loan_request_collections.collected_amount * CASE WHEN loan_requests.total_payable > 0 '
                . 'THEN GREATEST(loan_requests.total_payable - loan_requests.principal, 0) / loan_requests.total_payable '
                . 'ELSE 0 END) as interest_income'
            )
            ->groupBy('period')
            ->orderBy('period')
            ->get();

        $loanDisbursementRows = (clone $loanDisbursementsBase)
            ->selectRaw($this->periodGroupExpression('COALESCE(loan_requests.last_action_at, loan_requests.created_at)', $groupBy) . ' as period')
            ->selectRaw('SUM(loan_requests.principal) as disbursement_expense')
            ->selectRaw('COUNT(*) as disbursement_accounts')
            ->groupBy('period')
            ->orderBy('period')
            ->get();

        $periodMap = [];

        $ensurePeriod = static function (array &$map, string $period): void {
            if (!isset($map[$period])) {
                $map[$period] = [
                    'period' => $period,
                    'interest_income' => 0.0,
                    'collection_inflow' => 0.0,
                    'refund_expense' => 0.0,
                    'disbursement_expense' => 0.0,
                    'disbursement_accounts' => 0,
                ];
            }
        };

        foreach ($incomeRows as $row) {
            $period = (string) $row->period;
            $ensurePeriod($periodMap, $period);
            $periodMap[$period]['interest_income'] += round((float) ($row->interest_income ?? 0), 2);
            $periodMap[$period]['collection_inflow'] += round((float) ($row->total_collections ?? 0), 2);
            $periodMap[$period]['refund_expense'] += round((float) ($row->refund_expense ?? 0), 2);
        }

        foreach ($loanCollectionRows as $row) {
            $period = (string) $row->period;
            $ensurePeriod($periodMap, $period);
            $periodMap[$period]['interest_income'] += round((float) ($row->interest_income ?? 0), 2);
            $periodMap[$period]['collection_inflow'] += round((float) ($row->total_collections ?? 0), 2);
        }

        foreach ($disbursementRows as $row) {
            $period = (string) $row->period;
            $ensurePeriod($periodMap, $period);
            $periodMap[$period]['disbursement_expense'] += round((float) ($row->disbursement_expense ?? 0), 2);
            $periodMap[$period]['disbursement_accounts'] += (int) ($row->disbursement_accounts ?? 0);
        }

        foreach ($loanDisbursementRows as $row) {
            $period = (string) $row->period;
            $ensurePeriod($periodMap, $period);
            $periodMap[$period]['disbursement_expense'] += round((float) ($row->disbursement_expense ?? 0), 2);
            $periodMap[$period]['disbursement_accounts'] += (int) ($row->disbursement_accounts ?? 0);
        }

        ksort($periodMap);

        $periods = array_map(function (array $row) {
            $totalExpense = round((float) $row['disbursement_expense'] + (float) $row['refund_expense'], 2);
            $netProfit = round((float) $row['interest_income'] - $totalExpense, 2);

            return [
                ...$row,
                'total_expense' => $totalExpense,
                'net_profit' => $netProfit,
            ];
        }, array_values($periodMap));

        $summary = [
            'periods_count' => count($periods),
            'total_interest_income' => round((float) collect($periods)->sum('interest_income'), 2),
            'total_collection_inflow' => round((float) collect($periods)->sum('collection_inflow'), 2),
            'total_disbursement_expense' => round((float) collect($periods)->sum('disbursement_expense'), 2),
            'total_refund_expense' => round((float) collect($periods)->sum('refund_expense'), 2),
            'total_expense' => round((float) collect($periods)->sum('total_expense'), 2),
            'net_profit' => round((float) collect($periods)->sum('net_profit'), 2),
            'disbursement_accounts' => (int) collect($periods)->sum('disbursement_accounts'),
            'instant_loan_collections' => $instantLoanCollectionCount,
        ];

        return response()->json([
            'summary' => $summary,
            'periods' => $periods,
            'company' => $company ? [
                'id' => $company->id,
                'name' => $company->name,
                'currency' => $company->currency ?: 'LKR',
            ] : null,
            'filters' => [
                'from_date' => $validated['from_date'] ?? null,
                'to_date' => $validated['to_date'] ?? null,
                'product_type' => $validated['product_type'] ?? null,
                'status' => $validated['status'] ?? null,
                'group_by' => $groupBy,
                'branch_id' => $branchId,
                'company_id' => $branchId,
            ],
        ]);
    }

    private function emptyCashFlowPeriodRow(string $period): array
    {
        return [
            'period' => $period,
            'cash_in' => 0.0,
            'cash_out' => 0.0,
            'refund_out' => 0.0,
            'collection_count' => 0,
            'disbursement_count' => 0,
        ];
    }

    private function ensureCashFlowPeriod(array &$periodMap, string $period): void
    {
        if (!isset($periodMap[$period])) {
            $periodMap[$period] = $this->emptyCashFlowPeriodRow($period);
        }
    }

    private function applyCashFlowInflowRows(array &$periodMap, $rows): void
    {
        foreach ($rows as $row) {
            $period = (string) $row->period;
            $this->ensureCashFlowPeriod($periodMap, $period);
            $periodMap[$period]['cash_in'] = round($periodMap[$period]['cash_in'] + (float) ($row->cash_in ?? 0), 2);
            $periodMap[$period]['collection_count'] += (int) ($row->collection_count ?? 0);
        }
    }

    private function applyCashFlowOutflowRows(array &$periodMap, $rows): void
    {
        foreach ($rows as $row) {
            $period = (string) $row->period;
            $this->ensureCashFlowPeriod($periodMap, $period);
            $periodMap[$period]['cash_out'] = round($periodMap[$period]['cash_out'] + (float) ($row->cash_out ?? 0), 2);
            $periodMap[$period]['disbursement_count'] += (int) ($row->disbursement_count ?? 0);
        }
    }

    private function applyCashFlowRefundRows(array &$periodMap, $rows): void
    {
        foreach ($rows as $row) {
            $period = (string) $row->period;
            $this->ensureCashFlowPeriod($periodMap, $period);
            $periodMap[$period]['refund_out'] = round($periodMap[$period]['refund_out'] + (float) ($row->refund_out ?? 0), 2);
        }
    }

    private function mergeCashFlowPeriodMaps(array ...$maps): array
    {
        $merged = [];

        foreach ($maps as $map) {
            foreach ($map as $period => $row) {
                $this->ensureCashFlowPeriod($merged, (string) $period);
                $merged[$period]['cash_in'] = round($merged[$period]['cash_in'] + (float) ($row['cash_in'] ?? 0), 2);
                $merged[$period]['cash_out'] = round($merged[$period]['cash_out'] + (float) ($row['cash_out'] ?? 0), 2);
                $merged[$period]['refund_out'] = round($merged[$period]['refund_out'] + (float) ($row['refund_out'] ?? 0), 2);
                $merged[$period]['collection_count'] += (int) ($row['collection_count'] ?? 0);
                $merged[$period]['disbursement_count'] += (int) ($row['disbursement_count'] ?? 0);
            }
        }

        return $merged;
    }

    private function finalizeCashFlowPeriodMap(array $periodMap): array
    {
        ksort($periodMap);

        $runningBalance = 0.0;

        return array_map(function (array $row) use (&$runningBalance) {
            $effectiveCashOut = round((float) $row['cash_out'] + (float) $row['refund_out'], 2);
            $netCashFlow = round((float) $row['cash_in'] - $effectiveCashOut, 2);
            $runningBalance = round($runningBalance + $netCashFlow, 2);

            return [
                ...$row,
                'effective_cash_out' => $effectiveCashOut,
                'net_cash_flow' => $netCashFlow,
                'running_cash_balance' => $runningBalance,
            ];
        }, array_values($periodMap));
    }

    private function summarizeCashFlowPeriods(array $periods): array
    {
        return [
            'periods_count' => count($periods),
            'total_cash_in' => round((float) collect($periods)->sum('cash_in'), 2),
            'total_cash_out' => round((float) collect($periods)->sum('cash_out'), 2),
            'total_refund_out' => round((float) collect($periods)->sum('refund_out'), 2),
            'total_effective_cash_out' => round((float) collect($periods)->sum('effective_cash_out'), 2),
            'net_cash_flow' => round((float) collect($periods)->sum('net_cash_flow'), 2),
            'ending_cash_balance' => count($periods) > 0 ? (float) ($periods[count($periods) - 1]['running_cash_balance'] ?? 0) : 0.0,
            'total_collections' => (int) collect($periods)->sum('collection_count'),
            'total_disbursements' => (int) collect($periods)->sum('disbursement_count'),
        ];
    }

    private function buildFinanceCashFlowPeriodMap(?int $branchId, array $validated, string $groupBy): array
    {
        $collectionsBase = FinanceCollection::query()
            ->join('finances', 'finances.id', '=', 'finance_collections.finance_id');

        // Only finances that were paid out (rejected / pending were never disbursed).
        $disbursementsBase = Finance::query()->whereIn('finances.status', \App\Services\Reports\PortfolioTotals::FINANCE_ISSUED);

        if ($branchId !== null) {
            $collectionsBase->where('finances.branch_id', $branchId);
            $disbursementsBase->where('finances.branch_id', $branchId);
        }

        if (!empty($validated['from_date'])) {
            $collectionsBase->whereDate('finance_collections.payment_date', '>=', $validated['from_date']);
            $disbursementsBase->whereDate('finances.start_date', '>=', $validated['from_date']);
        }

        if (!empty($validated['to_date'])) {
            $collectionsBase->whereDate('finance_collections.payment_date', '<=', $validated['to_date']);
            $disbursementsBase->whereDate('finances.start_date', '<=', $validated['to_date']);
        }

        if (!empty($validated['product_type'])) {
            $productType = strtolower(trim((string) $validated['product_type']));
            $collectionsBase->whereRaw('LOWER(finances.product_type) = ?', [$productType]);
            $disbursementsBase->whereRaw('LOWER(finances.product_type) = ?', [$productType]);
        }

        if (!empty($validated['status'])) {
            $status = strtolower(trim((string) $validated['status']));
            $collectionsBase->whereRaw('LOWER(finances.status) = ?', [$status]);
            $disbursementsBase->whereRaw('LOWER(finances.status) = ?', [$status]);
        }

        $periodMap = [];

        $inflowRows = (clone $collectionsBase)
            ->selectRaw($this->periodGroupExpression('finance_collections.payment_date', $groupBy) . ' as period')
            ->selectRaw('SUM(finance_collections.payment_amount) as cash_in')
            ->selectRaw('SUM(CASE WHEN finance_collections.payment_amount > 0 THEN 1 ELSE 0 END) as collection_count')
            ->groupBy('period')
            ->orderBy('period')
            ->get();

        $outflowRows = (clone $disbursementsBase)
            ->selectRaw($this->periodGroupExpression('finances.start_date', $groupBy) . ' as period')
            ->selectRaw('SUM(finances.financed_amount) as cash_out')
            ->selectRaw('COUNT(*) as disbursement_count')
            ->groupBy('period')
            ->orderBy('period')
            ->get();

        $refundRows = (clone $collectionsBase)
            ->selectRaw($this->periodGroupExpression('finance_collections.payment_date', $groupBy) . ' as period')
            ->selectRaw('SUM(finance_collections.refund_amount) as refund_out')
            ->groupBy('period')
            ->orderBy('period')
            ->get();

        $this->applyCashFlowInflowRows($periodMap, $inflowRows);
        $this->applyCashFlowOutflowRows($periodMap, $outflowRows);
        $this->applyCashFlowRefundRows($periodMap, $refundRows);

        return $periodMap;
    }

    private function buildMicrofinanceCashFlowPeriodMap(?int $branchId, array $validated, string $groupBy): array
    {
        if ($branchId === null) {
            return [];
        }

        $collectionsBase = MicrofinanceLoanCollection::query()
            ->join('mf_loan_requests', 'mf_loan_requests.id', '=', 'mf_loan_collections.mf_loan_request_id')
            ->where('mf_loan_requests.branch_id', $branchId);

        $disbursementsBase = MicrofinanceLoanRequest::query()
            ->where('branch_id', $branchId)
            // released = paid off; approved = running. Both were paid out.
            ->whereIn('status', \App\Services\Reports\PortfolioTotals::MICROFINANCE_ISSUED);

        if (!empty($validated['from_date'])) {
            $collectionsBase->whereDate('mf_loan_collections.collection_date', '>=', $validated['from_date']);
            $disbursementsBase->whereDate('loan_request_date', '>=', $validated['from_date']);
        }

        if (!empty($validated['to_date'])) {
            $collectionsBase->whereDate('mf_loan_collections.collection_date', '<=', $validated['to_date']);
            $disbursementsBase->whereDate('loan_request_date', '<=', $validated['to_date']);
        }

        $periodMap = [];

        $inflowRows = (clone $collectionsBase)
            ->selectRaw($this->periodGroupExpression('mf_loan_collections.collection_date', $groupBy) . ' as period')
            ->selectRaw('SUM(mf_loan_collections.collected_amount) as cash_in')
            ->selectRaw('COUNT(*) as collection_count')
            ->groupBy('period')
            ->orderBy('period')
            ->get();

        $outflowRows = (clone $disbursementsBase)
            ->selectRaw($this->periodGroupExpression('mf_loan_requests.loan_request_date', $groupBy) . ' as period')
            ->selectRaw('SUM(COALESCE(NULLIF(mf_loan_requests.net_disbursed_amount, 0), mf_loan_requests.loan_amount)) as cash_out')
            ->selectRaw('COUNT(*) as disbursement_count')
            ->groupBy('period')
            ->orderBy('period')
            ->get();

        $this->applyCashFlowInflowRows($periodMap, $inflowRows);
        $this->applyCashFlowOutflowRows($periodMap, $outflowRows);

        return $periodMap;
    }

    private function buildMortgageCashFlowPeriodMap(?int $branchId, array $validated, string $groupBy): array
    {
        if ($branchId === null) {
            return [];
        }

        $collectionsBase = MortgagePayment::query()->where('branch_id', $branchId);

        $disbursementsBase = Mortgage::query()
            ->where('branch_id', $branchId)
            ->whereIn('status', \App\Services\Reports\PortfolioTotals::MORTGAGE_ISSUED)
            ->whereNotNull('approved_at');

        if (!empty($validated['from_date'])) {
            $collectionsBase->whereDate('paid_date', '>=', $validated['from_date']);
            $disbursementsBase->whereDate('approved_at', '>=', $validated['from_date']);
        }

        if (!empty($validated['to_date'])) {
            $collectionsBase->whereDate('paid_date', '<=', $validated['to_date']);
            $disbursementsBase->whereDate('approved_at', '<=', $validated['to_date']);
        }

        $periodMap = [];

        $inflowRows = (clone $collectionsBase)
            ->selectRaw($this->periodGroupExpression('paid_date', $groupBy) . ' as period')
            ->selectRaw('SUM(amount) as cash_in')
            ->selectRaw('COUNT(*) as collection_count')
            ->groupBy('period')
            ->orderBy('period')
            ->get();

        $outflowRows = (clone $disbursementsBase)
            ->selectRaw($this->periodGroupExpression('approved_at', $groupBy) . ' as period')
            ->selectRaw('SUM(COALESCE(approved_amount, 0)) as cash_out')
            ->selectRaw('COUNT(*) as disbursement_count')
            ->groupBy('period')
            ->orderBy('period')
            ->get();

        $this->applyCashFlowInflowRows($periodMap, $inflowRows);
        $this->applyCashFlowOutflowRows($periodMap, $outflowRows);

        return $periodMap;
    }

    private function buildInstantLoanCashFlowPeriodMap(?int $branchId, array $validated, string $groupBy): array
    {
        if ($branchId === null) {
            return [];
        }

        $collectionsBase = LoanRequestCollection::query()
            ->join('loan_requests', 'loan_requests.id', '=', 'loan_request_collections.loan_request_id')
            ->where('loan_requests.branch_id', $branchId);

        $disbursementsBase = LoanRequest::query()
            ->where('loan_requests.branch_id', $branchId)
            ->whereIn('loan_requests.status', ['approved', 'closed']);

        if (!empty($validated['from_date'])) {
            $collectionsBase->whereDate('loan_request_collections.collection_date', '>=', $validated['from_date']);
            $disbursementsBase->whereRaw('DATE(COALESCE(loan_requests.last_action_at, loan_requests.created_at)) >= ?', [$validated['from_date']]);
        }

        if (!empty($validated['to_date'])) {
            $collectionsBase->whereDate('loan_request_collections.collection_date', '<=', $validated['to_date']);
            $disbursementsBase->whereRaw('DATE(COALESCE(loan_requests.last_action_at, loan_requests.created_at)) <= ?', [$validated['to_date']]);
        }

        $periodMap = [];

        $inflowRows = (clone $collectionsBase)
            ->selectRaw($this->periodGroupExpression('loan_request_collections.collection_date', $groupBy) . ' as period')
            ->selectRaw('SUM(loan_request_collections.collected_amount) as cash_in')
            ->selectRaw('COUNT(*) as collection_count')
            ->groupBy('period')
            ->orderBy('period')
            ->get();

        $outflowRows = (clone $disbursementsBase)
            ->selectRaw($this->periodGroupExpression('COALESCE(loan_requests.last_action_at, loan_requests.created_at)', $groupBy) . ' as period')
            ->selectRaw('SUM(loan_requests.principal) as cash_out')
            ->selectRaw('COUNT(*) as disbursement_count')
            ->groupBy('period')
            ->orderBy('period')
            ->get();

        $this->applyCashFlowInflowRows($periodMap, $inflowRows);
        $this->applyCashFlowOutflowRows($periodMap, $outflowRows);

        return $periodMap;
    }

    private function buildCashFlowSourcePayload(string $key, string $label, array $periodMap): array
    {
        $periods = $this->finalizeCashFlowPeriodMap($periodMap);

        return [
            'key' => $key,
            'label' => $label,
            'summary' => $this->summarizeCashFlowPeriods($periods),
            'periods' => $periods,
        ];
    }

    public function cashFlowReport(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'from_date' => ['nullable', 'date'],
            'to_date' => ['nullable', 'date'],
            'product_type' => ['nullable', 'string', 'max:100'],
            'status' => ['nullable', 'string', 'max:50'],
            'group_by' => ['nullable', 'in:day,month'],
            'source' => ['nullable', 'in:all,finance,microfinance,mortgage,instant_loan'],
            'company_id' => ['nullable', 'integer', 'exists:companies,id'],
            'branch_id' => ['nullable', 'integer', 'exists:companies,id'],
        ]);

        $groupBy = (string) ($validated['group_by'] ?? 'month');
        $sourceFilter = strtolower(trim((string) ($validated['source'] ?? 'all')));

        $requestedCompanyId = (int) ($validated['company_id'] ?? $validated['branch_id'] ?? 0);
        $branchId = $requestedCompanyId > 0 ? $requestedCompanyId : $this->scopedBranchId($request);
        $company = $branchId ? Company::query()->find($branchId) : null;

        $includeFinance = $sourceFilter === 'all' || $sourceFilter === 'finance';
        $includeMicrofinance = $sourceFilter === 'all' || $sourceFilter === 'microfinance';
        $includeMortgage = $sourceFilter === 'all' || $sourceFilter === 'mortgage';
        $includeInstantLoan = $sourceFilter === 'all' || $sourceFilter === 'instant_loan';

        $financeMap = $includeFinance ? $this->buildFinanceCashFlowPeriodMap($branchId, $validated, $groupBy) : [];
        $microfinanceMap = $includeMicrofinance ? $this->buildMicrofinanceCashFlowPeriodMap($branchId, $validated, $groupBy) : [];
        $mortgageMap = $includeMortgage ? $this->buildMortgageCashFlowPeriodMap($branchId, $validated, $groupBy) : [];
        $instantLoanMap = $includeInstantLoan ? $this->buildInstantLoanCashFlowPeriodMap($branchId, $validated, $groupBy) : [];

        $combinedMap = $this->mergeCashFlowPeriodMaps($financeMap, $microfinanceMap, $mortgageMap, $instantLoanMap);
        $periods = $this->finalizeCashFlowPeriodMap($combinedMap);
        $summary = $this->summarizeCashFlowPeriods($periods);

        $sources = [];

        if ($includeFinance) {
            $sources['finance'] = $this->buildCashFlowSourcePayload('finance', 'Finance', $financeMap);
        }
        if ($includeMicrofinance) {
            $sources['microfinance'] = $this->buildCashFlowSourcePayload('microfinance', 'Micro Credit', $microfinanceMap);
        }
        if ($includeMortgage) {
            $sources['mortgage'] = $this->buildCashFlowSourcePayload('mortgage', 'Mortgage', $mortgageMap);
        }
        if ($includeInstantLoan) {
            $sources['instant_loan'] = $this->buildCashFlowSourcePayload('instant_loan', 'Instant Loan', $instantLoanMap);
        }

        return response()->json([
            'company' => $company ? [
                'id' => (int) $company->id,
                'name' => (string) $company->name,
                'currency' => $company->currency,
            ] : null,
            'summary' => $summary,
            'periods' => $periods,
            'sources' => $sources,
            'filters' => [
                'from_date' => $validated['from_date'] ?? null,
                'to_date' => $validated['to_date'] ?? null,
                'product_type' => $validated['product_type'] ?? null,
                'status' => $validated['status'] ?? null,
                'group_by' => $groupBy,
                'source' => $sourceFilter,
                'branch_id' => $branchId,
            ],
        ]);
    }

    public function generalLedgerSnapshot(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'from_date' => ['nullable', 'date'],
            'to_date' => ['nullable', 'date'],
            'product_type' => ['nullable', 'string', 'max:100'],
            'status' => ['nullable', 'string', 'max:50'],
            'company_id' => ['nullable', 'integer', 'exists:companies,id'],
            'branch_id' => ['nullable', 'integer', 'exists:companies,id'],
        ]);

        $fromDate = $validated['from_date'] ?? null;
        $toDate = $validated['to_date'] ?? null;

        $requestedCompanyId = (int) ($validated['company_id'] ?? $validated['branch_id'] ?? 0);
        $branchId = $requestedCompanyId > 0 ? $requestedCompanyId : $this->scopedBranchId($request);

        $company = $branchId ? Company::query()->find($branchId) : null;

        $collectionsBase = FinanceCollection::query()
            ->join('finances', 'finances.id', '=', 'finance_collections.finance_id');

        // Only finances that were paid out (rejected / pending were never disbursed).
        $financesBase = Finance::query()->whereIn('finances.status', \App\Services\Reports\PortfolioTotals::FINANCE_ISSUED);

        if ($branchId !== null) {
            $collectionsBase->where('finances.branch_id', $branchId);
            $financesBase->where('finances.branch_id', $branchId);
        }

        if (!empty($validated['product_type'])) {
            $productType = strtolower(trim((string) $validated['product_type']));
            $collectionsBase->whereRaw('LOWER(finances.product_type) = ?', [$productType]);
            $financesBase->whereRaw('LOWER(finances.product_type) = ?', [$productType]);
        }

        if (!empty($validated['status'])) {
            $status = strtolower(trim((string) $validated['status']));
            $collectionsBase->whereRaw('LOWER(finances.status) = ?', [$status]);
            $financesBase->whereRaw('LOWER(finances.status) = ?', [$status]);
        }

        $applyDateWindow = function ($query, string $dateColumn, string $windowType) use ($fromDate, $toDate) {
            if ($windowType === 'opening') {
                if (!empty($fromDate)) {
                    $query->whereDate($dateColumn, '<', $fromDate);
                } else {
                    $query->whereRaw('1 = 0');
                }

                return;
            }

            if (!empty($fromDate)) {
                $query->whereDate($dateColumn, '>=', $fromDate);
            }

            if (!empty($toDate)) {
                $query->whereDate($dateColumn, '<=', $toDate);
            }
        };

        $disbursementOpening = (float) ((clone $financesBase)->tap(fn ($q) => $applyDateWindow($q, 'finances.start_date', 'opening'))->sum('finances.financed_amount') ?: 0);
        $disbursementPeriod = (float) ((clone $financesBase)->tap(fn ($q) => $applyDateWindow($q, 'finances.start_date', 'period'))->sum('finances.financed_amount') ?: 0);

        $principalOpening = (float) ((clone $collectionsBase)->tap(fn ($q) => $applyDateWindow($q, 'finance_collections.payment_date', 'opening'))->sum('finance_collections.principal_paid') ?: 0);
        $principalPeriod = (float) ((clone $collectionsBase)->tap(fn ($q) => $applyDateWindow($q, 'finance_collections.payment_date', 'period'))->sum('finance_collections.principal_paid') ?: 0);

        $interestOpening = (float) ((clone $collectionsBase)->tap(fn ($q) => $applyDateWindow($q, 'finance_collections.payment_date', 'opening'))->sum('finance_collections.interest_paid') ?: 0);
        $interestPeriod = (float) ((clone $collectionsBase)->tap(fn ($q) => $applyDateWindow($q, 'finance_collections.payment_date', 'period'))->sum('finance_collections.interest_paid') ?: 0);

        $cashInOpening = (float) ((clone $collectionsBase)->tap(fn ($q) => $applyDateWindow($q, 'finance_collections.payment_date', 'opening'))->sum('finance_collections.payment_amount') ?: 0);
        $cashInPeriod = (float) ((clone $collectionsBase)->tap(fn ($q) => $applyDateWindow($q, 'finance_collections.payment_date', 'period'))->sum('finance_collections.payment_amount') ?: 0);

        $refundOpening = (float) ((clone $collectionsBase)->tap(fn ($q) => $applyDateWindow($q, 'finance_collections.payment_date', 'opening'))->sum('finance_collections.refund_amount') ?: 0);
        $refundPeriod = (float) ((clone $collectionsBase)->tap(fn ($q) => $applyDateWindow($q, 'finance_collections.payment_date', 'period'))->sum('finance_collections.refund_amount') ?: 0);

        $manualExpensesBase = AccountingExpense::query();
        $accountingRefundsBase = AccountingRefund::query();
        $walletDepositsBase = EmployeeWalletBankDeposit::query()->where('status', 'approved');
        $walletTransfersBase = EmployeeWalletCashHandover::query()
            ->where('status', 'approved')
            ->whereNotNull('branch_cash_transferred_at');

        if ($branchId !== null) {
            $manualExpensesBase->where('company_id', $branchId);
            $accountingRefundsBase->where('company_id', $branchId);
            $walletDepositsBase->where('branch_id', $branchId);
            $walletTransfersBase->where('branch_id', $branchId);
        }

        $manualExpenseOpeningTotal = (float) ((clone $manualExpensesBase)->tap(fn ($q) => $applyDateWindow($q, 'expense_date', 'opening'))->sum('amount') ?: 0);
        $manualExpensePeriodTotal = (float) ((clone $manualExpensesBase)->tap(fn ($q) => $applyDateWindow($q, 'expense_date', 'period'))->sum('amount') ?: 0);

        $accountingRefundOpeningTotal = (float) ((clone $accountingRefundsBase)->tap(fn ($q) => $applyDateWindow($q, 'refund_date', 'opening'))->sum('amount') ?: 0);
        $accountingRefundPeriodTotal = (float) ((clone $accountingRefundsBase)->tap(fn ($q) => $applyDateWindow($q, 'refund_date', 'period'))->sum('amount') ?: 0);

        $manualExpenseOpeningByMethod = (clone $manualExpensesBase)
            ->tap(fn ($q) => $applyDateWindow($q, 'expense_date', 'opening'))
            ->selectRaw('payment_method, SUM(amount) as total_amount')
            ->groupBy('payment_method')
            ->pluck('total_amount', 'payment_method')
            ->map(fn ($value) => round((float) $value, 2))
            ->all();

        $manualExpensePeriodByMethod = (clone $manualExpensesBase)
            ->tap(fn ($q) => $applyDateWindow($q, 'expense_date', 'period'))
            ->selectRaw('payment_method, SUM(amount) as total_amount')
            ->groupBy('payment_method')
            ->pluck('total_amount', 'payment_method')
            ->map(fn ($value) => round((float) $value, 2))
            ->all();

        $accountingRefundOpeningByMethod = (clone $accountingRefundsBase)
            ->tap(fn ($q) => $applyDateWindow($q, 'refund_date', 'opening'))
            ->selectRaw('payment_method, SUM(amount) as total_amount')
            ->groupBy('payment_method')
            ->pluck('total_amount', 'payment_method')
            ->map(fn ($value) => round((float) $value, 2))
            ->all();

        $accountingRefundPeriodByMethod = (clone $accountingRefundsBase)
            ->tap(fn ($q) => $applyDateWindow($q, 'refund_date', 'period'))
            ->selectRaw('payment_method, SUM(amount) as total_amount')
            ->groupBy('payment_method')
            ->pluck('total_amount', 'payment_method')
            ->map(fn ($value) => round((float) $value, 2))
            ->all();

        $walletDepositOpeningByAccount = (clone $walletDepositsBase)
            ->tap(fn ($q) => $applyDateWindow($q, 'approved_at', 'opening'))
            ->selectRaw('bank_account_id, SUM(amount) as total_amount')
            ->whereNotNull('bank_account_id')
            ->groupBy('bank_account_id')
            ->pluck('total_amount', 'bank_account_id')
            ->map(fn ($value) => round((float) $value, 2))
            ->all();

        $walletDepositPeriodByAccount = (clone $walletDepositsBase)
            ->tap(fn ($q) => $applyDateWindow($q, 'approved_at', 'period'))
            ->selectRaw('bank_account_id, SUM(amount) as total_amount')
            ->whereNotNull('bank_account_id')
            ->groupBy('bank_account_id')
            ->pluck('total_amount', 'bank_account_id')
            ->map(fn ($value) => round((float) $value, 2))
            ->all();

        $walletTransferOpeningByAccount = (clone $walletTransfersBase)
            ->tap(fn ($q) => $applyDateWindow($q, 'branch_cash_transferred_at', 'opening'))
            ->selectRaw('cash_account_id, SUM(amount) as total_amount')
            ->whereNotNull('cash_account_id')
            ->groupBy('cash_account_id')
            ->pluck('total_amount', 'cash_account_id')
            ->map(fn ($value) => round((float) $value, 2))
            ->all();

        $walletTransferPeriodByAccount = (clone $walletTransfersBase)
            ->tap(fn ($q) => $applyDateWindow($q, 'branch_cash_transferred_at', 'period'))
            ->selectRaw('cash_account_id, SUM(amount) as total_amount')
            ->whereNotNull('cash_account_id')
            ->groupBy('cash_account_id')
            ->pluck('total_amount', 'cash_account_id')
            ->map(fn ($value) => round((float) $value, 2))
            ->all();

        $walletPostingOpeningTotal = round(
            array_sum(array_map('floatval', $walletDepositOpeningByAccount))
            + array_sum(array_map('floatval', $walletTransferOpeningByAccount)),
            2
        );
        $walletPostingPeriodTotal = round(
            array_sum(array_map('floatval', $walletDepositPeriodByAccount))
            + array_sum(array_map('floatval', $walletTransferPeriodByAccount)),
            2
        );

        $recalculateLine = static function (array $line): array {
            $openingDebit = round((float) ($line['opening_debit'] ?? 0), 2);
            $openingCredit = round((float) ($line['opening_credit'] ?? 0), 2);
            $periodDebit = round((float) ($line['period_debit'] ?? 0), 2);
            $periodCredit = round((float) ($line['period_credit'] ?? 0), 2);

            $openingBalance = round($openingDebit - $openingCredit, 2);
            $periodMovement = round($periodDebit - $periodCredit, 2);
            $closingBalance = round($openingBalance + $periodMovement, 2);

            return [
                'account_code' => (string) ($line['account_code'] ?? ''),
                'account_name' => (string) ($line['account_name'] ?? ''),
                'account_type' => $line['account_type'] ?? null,
                'source' => $line['source'] ?? null,
                'opening_debit' => $openingDebit,
                'opening_credit' => $openingCredit,
                'period_debit' => $periodDebit,
                'period_credit' => $periodCredit,
                'opening_balance' => $openingBalance,
                'period_movement' => $periodMovement,
                'closing_balance' => $closingBalance,
                'closing_side' => $closingBalance >= 0 ? 'debit' : 'credit',
                'closing_debit' => $closingBalance >= 0 ? abs($closingBalance) : 0.0,
                'closing_credit' => $closingBalance < 0 ? abs($closingBalance) : 0.0,
            ];
        };

        $mergeLine = static function (array $existing, array $incoming) use ($recalculateLine): array {
            return $recalculateLine([
                'account_code' => $existing['account_code'],
                'account_name' => $existing['account_name'] ?: $incoming['account_name'],
                'account_type' => $existing['account_type'] ?? $incoming['account_type'] ?? null,
                'source' => $existing['source'] === 'company_account' || ($incoming['source'] ?? null) === 'company_account'
                    ? 'company_account'
                    : ($existing['source'] ?? $incoming['source'] ?? 'finance'),
                'opening_debit' => ($existing['opening_debit'] ?? 0) + ($incoming['opening_debit'] ?? 0),
                'opening_credit' => ($existing['opening_credit'] ?? 0) + ($incoming['opening_credit'] ?? 0),
                'period_debit' => ($existing['period_debit'] ?? 0) + ($incoming['period_debit'] ?? 0),
                'period_credit' => ($existing['period_credit'] ?? 0) + ($incoming['period_credit'] ?? 0),
            ]);
        };

        $lineMap = [];

        $upsertLine = function (array $line) use (&$lineMap, $recalculateLine, $mergeLine): void {
            $normalized = $recalculateLine($line);
            $code = $normalized['account_code'];

            if ($code === '') {
                return;
            }

            if (isset($lineMap[$code])) {
                $lineMap[$code] = $mergeLine($lineMap[$code], $normalized);
                return;
            }

            $lineMap[$code] = $normalized;
        };

        if ($branchId) {
            $companyAccounts = CompanyAccount::query()
                ->where('company_id', $branchId)
                ->where('is_active', true)
                ->orderBy('account_type')
                ->orderBy('id')
                ->get();

            foreach ($companyAccounts as $account) {
                $code = trim((string) ($account->account_code ?: CompanyAccount::defaultAccountCode((string) $account->account_type)));
                $opening = round((float) ($account->opening_balance ?? 0), 2);
                $name = trim((string) $account->account_name);

                if ($account->account_type === CompanyAccount::TYPE_MAIN) {
                    $upsertLine([
                        'account_code' => $code,
                        'account_name' => $name,
                        'account_type' => $account->account_type,
                        'source' => 'company_account',
                        'opening_debit' => 0.0,
                        'opening_credit' => $opening,
                        'period_debit' => 0.0,
                        'period_credit' => 0.0,
                    ]);
                    continue;
                }

                $upsertLine([
                    'account_code' => $code,
                    'account_name' => $name,
                    'account_type' => $account->account_type,
                    'source' => 'company_account',
                    'opening_debit' => $opening,
                    'opening_credit' => 0.0,
                    'period_debit' => 0.0,
                    'period_credit' => 0.0,
                ]);
            }
        }

        $activeAccountsByType = [];
        if ($branchId) {
            $activeAccountsByType = CompanyAccount::query()
                ->where('company_id', $branchId)
                ->where('is_active', true)
                ->orderBy('id')
                ->get()
                ->groupBy('account_type');
        }

        $resolveAccountByMethod = static function (string $method) use ($activeAccountsByType): ?CompanyAccount {
            $normalized = strtolower(trim($method));
            $targetType = match ($normalized) {
                'cash' => CompanyAccount::TYPE_CASH,
                'bank' => CompanyAccount::TYPE_BANK,
                default => CompanyAccount::TYPE_MAIN,
            };

            $bucket = $activeAccountsByType[$targetType] ?? collect();
            /** @var CompanyAccount|null $account */
            $account = $bucket instanceof \Illuminate\Support\Collection ? $bucket->first() : null;
            return $account;
        };

        $financeLines = [
            [
                'account_code' => '1100',
                'account_name' => 'Cash Account (Collections)',
                'account_type' => 'cash',
                'source' => 'finance',
                'opening_debit' => $cashInOpening,
                'opening_credit' => $disbursementOpening + $refundOpening,
                'period_debit' => $cashInPeriod,
                'period_credit' => $disbursementPeriod + $refundPeriod,
            ],
            [
                'account_code' => '1150',
                'account_name' => 'Loan Receivable',
                'account_type' => 'receivable',
                'source' => 'finance',
                'opening_debit' => $disbursementOpening,
                'opening_credit' => $principalOpening,
                'period_debit' => $disbursementPeriod,
                'period_credit' => $principalPeriod,
            ],
            [
                'account_code' => '4100',
                'account_name' => 'Interest Income',
                'account_type' => 'income',
                'source' => 'finance',
                'opening_debit' => 0.0,
                'opening_credit' => $interestOpening,
                'period_debit' => 0.0,
                'period_credit' => $interestPeriod,
            ],
            [
                'account_code' => '5100',
                'account_name' => 'Refund Expense',
                'account_type' => 'expense',
                'source' => 'finance',
                'opening_debit' => $refundOpening,
                'opening_credit' => 0.0,
                'period_debit' => $refundPeriod,
                'period_credit' => 0.0,
            ],
        ];

        foreach ($financeLines as $financeLine) {
            $upsertLine($financeLine);
        }

        $upsertAccountCreditByMethod = function (
            array $openingByMethod,
            array $periodByMethod
        ) use ($upsertLine, $resolveAccountByMethod): void {
            foreach (['cash', 'bank', 'main'] as $method) {
                $openingAmount = round((float) ($openingByMethod[$method] ?? 0), 2);
                $periodAmount = round((float) ($periodByMethod[$method] ?? 0), 2);
                if ($openingAmount <= 0 && $periodAmount <= 0) {
                    continue;
                }

                $account = $resolveAccountByMethod($method);
                $accountCode = $account
                    ? trim((string) ($account->account_code ?: CompanyAccount::defaultAccountCode((string) $account->account_type)))
                    : CompanyAccount::defaultAccountCode(match ($method) {
                        'cash' => CompanyAccount::TYPE_CASH,
                        'bank' => CompanyAccount::TYPE_BANK,
                        default => CompanyAccount::TYPE_MAIN,
                    });
                $accountName = $account?->account_name ?: strtoupper($method) . ' Account';
                $accountType = $account?->account_type ?: match ($method) {
                    'cash' => CompanyAccount::TYPE_CASH,
                    'bank' => CompanyAccount::TYPE_BANK,
                    default => CompanyAccount::TYPE_MAIN,
                };

                $upsertLine([
                    'account_code' => $accountCode,
                    'account_name' => (string) $accountName,
                    'account_type' => $accountType,
                    'source' => 'accounting',
                    'opening_debit' => 0.0,
                    'opening_credit' => $openingAmount,
                    'period_debit' => 0.0,
                    'period_credit' => $periodAmount,
                ]);
            }
        };

        $upsertAccountCreditByMethod($manualExpenseOpeningByMethod, $manualExpensePeriodByMethod);
        $upsertAccountCreditByMethod($accountingRefundOpeningByMethod, $accountingRefundPeriodByMethod);

        if ($manualExpenseOpeningTotal > 0 || $manualExpensePeriodTotal > 0) {
            $upsertLine([
                'account_code' => '5200',
                'account_name' => 'Operating Expense',
                'account_type' => 'expense',
                'source' => 'accounting',
                'opening_debit' => $manualExpenseOpeningTotal,
                'opening_credit' => 0.0,
                'period_debit' => $manualExpensePeriodTotal,
                'period_credit' => 0.0,
            ]);
        }

        if ($accountingRefundOpeningTotal > 0 || $accountingRefundPeriodTotal > 0) {
            $upsertLine([
                'account_code' => '5100',
                'account_name' => 'Refund Expense',
                'account_type' => 'expense',
                'source' => 'accounting',
                'opening_debit' => $accountingRefundOpeningTotal,
                'opening_credit' => 0.0,
                'period_debit' => $accountingRefundPeriodTotal,
                'period_credit' => 0.0,
            ]);
        }

        $upsertWalletAccountDebits = function (array $openingByAccount, array $periodByAccount) use ($upsertLine): void {
            foreach (array_unique(array_merge(array_keys($openingByAccount), array_keys($periodByAccount))) as $accountId) {
                $id = (int) $accountId;
                if ($id <= 0) {
                    continue;
                }
                $openingAmount = round((float) ($openingByAccount[$accountId] ?? 0), 2);
                $periodAmount = round((float) ($periodByAccount[$accountId] ?? 0), 2);
                if ($openingAmount <= 0 && $periodAmount <= 0) {
                    continue;
                }

                $account = CompanyAccount::query()->find($id);
                if (!$account) {
                    continue;
                }

                $code = trim((string) ($account->account_code ?: CompanyAccount::defaultAccountCode((string) $account->account_type)));
                $upsertLine([
                    'account_code' => $code,
                    'account_name' => (string) $account->account_name,
                    'account_type' => (string) $account->account_type,
                    'source' => 'wallet',
                    'opening_debit' => $openingAmount,
                    'opening_credit' => 0.0,
                    'period_debit' => $periodAmount,
                    'period_credit' => 0.0,
                ]);
            }
        };

        $upsertWalletAccountDebits($walletDepositOpeningByAccount, $walletDepositPeriodByAccount);
        $upsertWalletAccountDebits($walletTransferOpeningByAccount, $walletTransferPeriodByAccount);

        if ($walletPostingOpeningTotal > 0 || $walletPostingPeriodTotal > 0) {
            $upsertLine([
                'account_code' => '2300',
                'account_name' => 'Collector Wallet Clearing',
                'account_type' => 'liability',
                'source' => 'wallet',
                'opening_debit' => 0.0,
                'opening_credit' => $walletPostingOpeningTotal,
                'period_debit' => 0.0,
                'period_credit' => $walletPostingPeriodTotal,
            ]);
        }

        $lines = array_values($lineMap);
        usort($lines, static fn (array $a, array $b) => strcmp((string) $a['account_code'], (string) $b['account_code']));

        $summary = [
            'opening_debits' => round((float) collect($lines)->sum('opening_debit'), 2),
            'opening_credits' => round((float) collect($lines)->sum('opening_credit'), 2),
            'period_debits' => round((float) collect($lines)->sum('period_debit'), 2),
            'period_credits' => round((float) collect($lines)->sum('period_credit'), 2),
            'closing_debits' => round((float) collect($lines)->sum('closing_debit'), 2),
            'closing_credits' => round((float) collect($lines)->sum('closing_credit'), 2),
            'net_period_movement' => round((float) collect($lines)->sum('period_movement'), 2),
            'accounts_count' => count($lines),
        ];

        return response()->json([
            'summary' => $summary,
            'lines' => $lines,
            'company' => $company ? [
                'id' => $company->id,
                'name' => $company->name,
                'currency' => $company->currency ?: 'LKR',
            ] : null,
            'filters' => [
                'from_date' => $fromDate,
                'to_date' => $toDate,
                'product_type' => $validated['product_type'] ?? null,
                'status' => $validated['status'] ?? null,
                'branch_id' => $branchId,
                'company_id' => $branchId,
            ],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $user = $request->user();

        $validated = $request->validate([
            'customer_id' => ['nullable', 'integer', 'exists:customers,id'],
            'customer_no' => ['nullable', 'string', 'max:60'],
            'finance_type' => ['required', 'string', 'max:100'],
            'product_type' => ['required', 'string', 'max:100'],
            'asset_reference' => ['nullable', 'string', 'max:190'],
            'amount' => ['required', 'numeric', 'min:0.01'],
            'down_payment' => ['nullable', 'numeric', 'min:0'],
            'interest_rate' => ['required', 'numeric', 'min:0'],
            'interest_type' => ['nullable', 'in:fixed,reducing'],
            'arrears' => ['nullable', 'numeric', 'min:0'],
            'penalty' => ['nullable', 'numeric', 'min:0'],
            'tenure_months' => ['required', 'integer', 'min:1'],
            'installment_frequency' => ['nullable', 'in:daily,weekly,monthly,quarterly,yearly'],
            'manual_installment_amount' => ['nullable', 'numeric', 'min:0.01'],
            'start_date' => ['nullable', 'date'],
            // New finance loans always go through the approval workflow.
            'status' => ['nullable', 'in:pending_approval'],
            'responsible_officer_employee_id' => ['nullable', 'integer', 'exists:employees,id'],
            'vehicle_details' => ['nullable', 'array'],
            'valuation_details' => ['nullable', 'array'],
            'guarantor_details' => ['nullable', 'array'],
            'family_financial_details' => ['nullable', 'array'],
            'evaluation_payload_version' => ['nullable', 'integer', 'min:1', 'max:10'],
            'evaluation_payload' => ['nullable', 'array'],
            'document_charges' => ['nullable', 'numeric', 'min:0'],
            'insurance_charges' => ['nullable', 'numeric', 'min:0'],
            'stamp_charges' => ['nullable', 'numeric', 'min:0'],
            'processing_fee' => ['nullable', 'numeric', 'min:0'],
            'other_charges' => ['nullable', 'numeric', 'min:0'],
            'repayment_plan' => ['nullable', 'array'],
            'repayment_plan.installments' => ['nullable', 'array'],
            'repayment_plan.installments.*.installment_no' => ['nullable', 'integer', 'min:1'],
            'repayment_plan.installments.*.payment_date' => ['required_with:repayment_plan.installments', 'date'],
            'repayment_plan.installments.*.amount' => ['required_with:repayment_plan.installments', 'numeric', 'min:0.01'],
        ]);

        $customer = null;
        if (!empty($validated['customer_id'])) {
            $customer = Customer::findOrFail((int) $validated['customer_id']);
        } elseif (!empty($validated['customer_no'])) {
            $customer = $this->resolveCustomerFromReference((string) $validated['customer_no']);
            if (!$customer) {
                return response()->json([
                    'message' => 'Customer not found for provided Customer No.',
                ], 422);
            }
        }

        if (!$customer) {
            return response()->json([
                'message' => 'customer_id or customer_no is required.',
            ], 422);
        }

        $scopedBranchId = $this->scopedBranchId($request);
        if ($scopedBranchId !== null && (int) ($customer->branch_id ?? 0) !== $scopedBranchId) {
            return response()->json([
                'message' => 'You can create finance records only for customers in your branch.',
            ], 403);
        }

        $customerBranchId = (int) ($customer->branch_id ?? 0);
        $responsibleOfficerId = (int) ($validated['responsible_officer_employee_id'] ?? 0);
        if ($responsibleOfficerId > 0) {
            $officer = Employee::query()->find($responsibleOfficerId);
            if (!$officer) {
                return response()->json([
                    'message' => 'Selected responsible officer was not found.',
                ], 422);
            }

            if ($customerBranchId > 0 && (int) ($officer->branch_id ?? 0) !== $customerBranchId) {
                return response()->json([
                    'message' => 'Responsible officer must belong to the same branch as the customer.',
                ], 422);
            }
        }

        $downPayment = (float) ($validated['down_payment'] ?? 0);
        $assetAmount = (float) $validated['amount'];
        $financedAmount = max($assetAmount - $downPayment, 0);

        $annualRate = (float) $validated['interest_rate'] / 100;
        $tenureMonths = (int) $validated['tenure_months'];
        $frequency = (string) ($validated['installment_frequency'] ?? 'monthly');
        $interestType = (string) ($validated['interest_type'] ?? 'fixed');
        $repaymentPlan = is_array($validated['repayment_plan'] ?? null) ? $validated['repayment_plan'] : [];

        $installmentsPerYear = match (strtolower($frequency)) {
            'daily' => 365,
            'weekly' => 52,
            'quarterly' => 4,
            'yearly' => 1,
            default => 12,
        };

        $years = $tenureMonths / 12;
        $installmentCount = max(1, (int) round($years * $installmentsPerYear));

        if ($financedAmount <= 0 || $installmentCount <= 0) {
            return response()->json([
                'message' => 'Financed amount or tenure invalid for calculating installment.',
            ], 422);
        }

        // Simple vehicle finance model: fixed-rate by default, reducing if asked.
        $effectiveAnnualRate = $annualRate;
        $periodRate = $effectiveAnnualRate / $installmentsPerYear;

        if ($interestType === 'reducing' && $periodRate > 0) {
            $pow = pow(1 + $periodRate, $installmentCount);
            $installment = $financedAmount * $periodRate * $pow / ($pow - 1);
        } else {
            $totalInterest = $financedAmount * $annualRate * $years;
            $installment = ($financedAmount + $totalInterest) / $installmentCount;
        }

        // The server formula decides the installment. A different amount is only accepted as part
        // of a full manual schedule (repayment_plan.installments), which is checked below.
        $installmentAmount = round($installment, 2);

        $planInstallments = $this->extractInstallmentPlanRows($repaymentPlan);
        $startDateForSchedule = (string) ($validated['start_date'] ?? $this->businessToday()->toDateString());
        $scheduleError = $this->validateFinanceSchedule(
            $repaymentPlan,
            $planInstallments,
            self::isDraftLoanProductType((string) ($validated['product_type'] ?? '')) ? 0.0 : $financedAmount,
            $startDateForSchedule
        );
        if ($scheduleError !== null) {
            return response()->json(['message' => $scheduleError], 422);
        }

        if (!empty($planInstallments)) {
            $installmentAmount = round((float) ($planInstallments[0]['amount'] ?? $installmentAmount), 2);
            $repaymentPlan = [
                ...$repaymentPlan,
                'installments' => $planInstallments,
                'next_installment_index' => 0,
                'total_planned_amount' => round(array_sum(array_map(static fn ($row) => (float) $row['amount'], $planInstallments)), 2),
            ];
        }

        $repaymentPlan = $this->normalizeFinanceRepaymentPenaltyScheme($repaymentPlan);

        $repaymentPlan['approval_workflow'] = $this->normalizeFinanceApprovalWorkflowState($repaymentPlan['approval_workflow'] ?? null);

        $isDraftLoan = self::isDraftLoanProductType((string) ($validated['product_type'] ?? ''));
        if ($isDraftLoan) {
            // Speed Draft uses monthly interest based on draft/financed amount.
            $installmentAmount = round($financedAmount * ($annualRate / 12), 2);
        }

        $effectiveFrequency = $isDraftLoan ? 'monthly' : ($validated['installment_frequency'] ?? 'monthly');

        $result = DB::transaction(function () use ($validated, $user, $customer, $financedAmount, $installmentAmount, $repaymentPlan, $isDraftLoan, $effectiveFrequency, $customerBranchId, $responsibleOfficerId, $startDateForSchedule) {
            $initialStatus = 'pending_approval';
            $branchManagerUserId = $this->resolveBranchManagerUserId($customerBranchId);

            $finance = Finance::create([
                'tenant_id' => 1,
                'branch_id' => $customer->branch_id ?? null,
                'customer_id' => $customer->id,
                'finance_type' => $validated['finance_type'],
                'product_type' => $validated['product_type'] ?? null,
                'asset_reference' => $validated['asset_reference'] ?? null,
                'vehicle_details' => $validated['vehicle_details'] ?? null,
                'valuation_details' => $validated['valuation_details'] ?? null,
                'guarantor_details' => $validated['guarantor_details'] ?? null,
                'family_financial_details' => $validated['family_financial_details'] ?? null,
                'evaluation_payload' => $validated['evaluation_payload'] ?? null,
                'evaluation_payload_version' => $validated['evaluation_payload_version'] ?? null,
                'document_charges' => round((float) ($validated['document_charges'] ?? 0), 2),
                'insurance_charges' => round((float) ($validated['insurance_charges'] ?? 0), 2),
                'stamp_charges' => round((float) ($validated['stamp_charges'] ?? 0), 2),
                'processing_fee' => round((float) ($validated['processing_fee'] ?? 0), 2),
                'other_charges' => round((float) ($validated['other_charges'] ?? 0), 2),
                'repayment_plan' => !empty($repaymentPlan) ? $repaymentPlan : null,
                'amount' => $validated['amount'],
                'down_payment' => $validated['down_payment'] ?? 0,
                'financed_amount' => $financedAmount,
                'interest_rate' => $validated['interest_rate'],
                'interest_type' => $validated['interest_type'] ?? 'fixed',
                'tenure_months' => $validated['tenure_months'],
                'installment_frequency' => $effectiveFrequency,
                'installment_amount' => $installmentAmount,
                'arrears' => round((float) ($validated['arrears'] ?? 0), 2),
                'penalty' => round((float) ($validated['penalty'] ?? 0), 2),
                'penalty_scheme' => isset($repaymentPlan['penalty_scheme'])
                    ? (string) $repaymentPlan['penalty_scheme']
                    : null,
                'status' => $initialStatus,
                'start_date' => $startDateForSchedule,
                'branch_manager_user_id' => $branchManagerUserId,
                'responsible_officer_employee_id' => $responsibleOfficerId > 0 ? $responsibleOfficerId : null,
                'created_by' => $user?->id,
            ]);

            $draftLoanId = null;
            if ($isDraftLoan) {
                $monthlyInterestAmount = round(
                    ((float) $finance->financed_amount) * ((((float) $finance->interest_rate) / 12) / 100),
                    2,
                );

                $draftLoan = DraftLoan::create([
                    'finance_id' => $finance->id,
                    'tenant_id' => (int) $finance->tenant_id,
                    'branch_id' => $finance->branch_id,
                    'customer_id' => $finance->customer_id,
                    'customer_no' => $this->resolveCanonicalCustomerNo($customer),
                    'finance_type' => $finance->finance_type,
                    'product_type' => $finance->product_type,
                    'asset_reference' => $finance->asset_reference,
                    'vehicle_details' => $finance->vehicle_details,
                    'valuation_details' => $finance->valuation_details,
                    'guarantor_details' => $finance->guarantor_details,
                    'amount' => $finance->amount,
                    'interest_rate' => $finance->interest_rate,
                    'tenure_months' => $finance->tenure_months,
                    'installment_frequency' => $finance->installment_frequency,
                    'interest_amount' => max($monthlyInterestAmount, 0),
                    'status' => $finance->status,
                    'start_date' => $finance->start_date,
                    'due_date' => $finance->due_date,
                    'due_amount' => round((float) ($finance->due_amount ?? 0), 2),
                    'total_paid_amount' => round((float) ($finance->total_paid_amount ?? 0), 2),
                    'balance_amount' => round((float) ($finance->balance_amount ?? 0), 2),
                    'next_collection_date' => $finance->next_collection_date,
                    'created_by' => $finance->created_by,
                ]);

                $draftLoanId = $draftLoan->id;
            }

            $workflow = $this->normalizeFinanceApprovalWorkflowState($repaymentPlan['approval_workflow'] ?? null);
            $this->logFinanceWorkflowEvent(
                $finance,
                'workflow_started',
                null,
                (int) ($workflow['current_step'] ?? 1),
                $user instanceof User ? $user : null,
                null,
                [
                    'source' => 'finance_store',
                ],
                $workflow
            );

            return [
                'finance' => $finance,
                'draft_loan_id' => $draftLoanId,
            ];
        });

        /** @var \App\Models\Finance $finance */
        $finance = $result['finance'];
        $draftLoanId = $result['draft_loan_id'];

        $this->notifyFinanceCreated($finance, $customer, $request->user());

        return response()->json([
            'id' => $finance->id,
            'status' => $finance->status,
            'branch_manager_user_id' => $finance->branch_manager_user_id,
            'responsible_officer_employee_id' => $finance->responsible_officer_employee_id,
            'installment_amount' => $finance->installment_amount,
            'draft_loan_id' => $draftLoanId,
            'saved_table' => $draftLoanId ? 'draft_loans' : 'finances',
        ], 201);
    }

    private function notifyFinanceCreated(Finance $finance, ?Customer $customer, ?User $actor): void
    {
        try {
            $recipientIds = [];

            $branchManagerUserId = (int) ($finance->branch_manager_user_id ?? 0);
            if ($branchManagerUserId > 0) {
                $recipientIds[] = $branchManagerUserId;
            }

            $officerEmployeeId = (int) ($finance->responsible_officer_employee_id ?? 0);
            if ($officerEmployeeId > 0) {
                $officerUserId = (int) User::query()
                    ->where('employee_id', $officerEmployeeId)
                    ->value('id');
                if ($officerUserId > 0) {
                    $recipientIds[] = $officerUserId;
                }
            }

            $actorUserId = (int) ($actor?->id ?? 0);
            if ($actorUserId > 0) {
                $recipientIds[] = $actorUserId;
            }

            $recipientIds = array_values(array_unique(array_filter($recipientIds, static fn ($id) => (int) $id > 0)));
            if (empty($recipientIds)) {
                return;
            }

            $customerName = trim(
                ((string) ($customer?->first_name ?? '')) . ' ' .
                ((string) ($customer?->last_name ?? ''))
            );
            if ($customerName === '') {
                $customerName = 'Customer';
            }

            $customerNo = $this->resolveCanonicalCustomerNo($customer);
            $financeRef = 'FIN-' . str_pad((string) $finance->id, 6, '0', STR_PAD_LEFT);
            $financeAmount = number_format((float) ($finance->amount ?? 0), 2, '.', ',');

            foreach ($recipientIds as $recipientId) {
                UserNotification::query()->create([
                    'user_id' => $recipientId,
                    'title' => 'New Finance Registration',
                    'message' => sprintf('%s submitted %s for %s LKR. Please review.', $customerName, $financeRef, $financeAmount),
                    'type' => 'finance',
                    'is_read' => false,
                    'is_important' => true,
                    'action_url' => '/dashboard/finance/approvals',
                    'meta' => [
                        'finance_id' => (int) $finance->id,
                        'finance_ref' => $financeRef,
                        'customer_no' => $customerNo,
                        'status' => (string) ($finance->status ?? 'pending_approval'),
                    ],
                ]);

                UserNotification::query()->create([
                    'user_id' => $recipientId,
                    'title' => 'Finance Workflow Started',
                    'message' => sprintf('%s is now in Step 1: Basic details and terms.', $financeRef),
                    'type' => 'step_1',
                    'is_read' => false,
                    'is_important' => true,
                    'action_url' => '/dashboard/finance/approvals',
                    'meta' => [
                        'finance_id' => (int) $finance->id,
                        'finance_ref' => $financeRef,
                        'customer_no' => $customerNo,
                        'workflow_step' => 1,
                        'workflow_step_title' => 'Basic details and terms',
                        'status' => (string) ($finance->status ?? 'pending_approval'),
                    ],
                ]);
            }
        } catch (\Throwable) {
            // Do not fail finance registration if notification creation fails.
        }
    }

    private static function isDraftLoanProductType(string $productType): bool
    {
        $normalized = strtolower(trim(str_replace(['_', '-'], ' ', $productType)));
        $normalized = preg_replace('/\s+/', ' ', $normalized) ?? $normalized;

        return str_contains($normalized, 'draft');
    }

    private function appendFinanceReviewLog(
        array &$repaymentPlan,
        string $action,
        int $fromStep,
        int $toStep,
        ?User $actor = null,
        ?string $note = null,
        array $payload = []
    ): void {
        $reviewData = is_array($repaymentPlan['review_data'] ?? null)
            ? $repaymentPlan['review_data']
            : [];

        $reviewData[] = [
            'action' => trim($action) !== '' ? trim($action) : 'review',
            'from_step' => $fromStep,
            'to_step' => $toStep,
            'from_step_title' => $this->financeApprovalWorkflowStepTitle($fromStep),
            'to_step_title' => $this->financeApprovalWorkflowStepTitle($toStep),
            'review_note' => trim((string) ($note ?? '')),
            'review_payload' => !empty($payload) ? $payload : null,
            'reviewed_at' => now()->toDateTimeString(),
            'reviewed_by' => (int) ($actor?->id ?? 0),
        ];

        if (count($reviewData) > 300) {
            $reviewData = array_slice($reviewData, -300);
        }

        $repaymentPlan['review_data'] = $reviewData;
    }

    public function updateStatus(Request $request, int $id): JsonResponse
    {
        $validated = $request->validate([
            'action' => ['required', 'in:approve,reject,activate,advance,send_back,direct_approve'],
            'note' => ['nullable', 'string'],
            'target_step' => ['nullable', 'integer', 'min:1'],
            'call_confirmation_payload' => ['nullable', 'array'],
            'call_confirmation_payload.no_of_times_called' => ['nullable', 'integer', 'min:1'],
            'call_confirmation_payload.called_date' => ['nullable', 'date'],
            'call_confirmation_payload.answered_by_customer' => ['nullable', 'boolean'],
            'call_confirmation_payload.answered_by_spouse' => ['nullable', 'boolean'],
            'call_confirmation_payload.customer_contact_no' => ['nullable', 'string', 'max:50'],
            'call_confirmation_payload.spouse_contact_no' => ['nullable', 'string', 'max:50'],
            'call_confirmation_payload.customer_full_name' => ['nullable', 'string', 'max:255'],
            'call_confirmation_payload.nic_or_dob' => ['nullable', 'string', 'max:100'],
            'call_confirmation_payload.loan_amount' => ['nullable', 'numeric', 'min:0'],
            'call_confirmation_payload.given_date' => ['nullable', 'date'],
            'call_confirmation_payload.business_type' => ['nullable', 'string', 'max:255'],
            'call_confirmation_payload.repayment_card_given' => ['nullable', 'in:yes,no'],
            'call_confirmation_payload.business_details' => ['nullable', 'string'],
            'call_confirmation_payload.special_notes' => ['nullable', 'string'],
            'call_confirmation_payload.disbursement_otp' => ['nullable', 'string', 'max:120'],
            'bm_approval_payload' => ['nullable', 'array'],
            'bm_approval_payload.bm_comments' => ['nullable', 'string', 'max:5000'],
            'bm_approval_payload.bm_additional_notes' => ['nullable', 'string', 'max:5000'],
            'ho_approval_payload' => ['nullable', 'array'],
            'ho_approval_payload.confirm_customer_photo' => ['nullable', 'boolean'],
            'ho_approval_payload.confirm_customer_signature' => ['nullable', 'boolean'],
            'ho_approval_payload.ho_additional_notes' => ['nullable', 'string', 'max:5000'],
            'cash_allocation_payload' => ['nullable', 'array'],
            'cash_allocation_payload.branch_id' => ['nullable', 'integer', 'exists:companies,id'],
            'cash_allocation_payload.branch_name' => ['nullable', 'string', 'max:255'],
            'cash_allocation_payload.today_cash_requirement' => ['nullable', 'numeric', 'min:0'],
            'cash_allocation_payload.tomorrow_cash_requirement' => ['nullable', 'numeric', 'min:0'],
            'cash_allocation_payload.today_allocation_amount' => ['nullable', 'numeric', 'min:0'],
            'cash_allocation_payload.tomorrow_allocation_amount' => ['nullable', 'numeric', 'min:0'],
            'cash_request_payload' => ['nullable', 'array'],
            'cash_request_payload.customer_name' => ['nullable', 'string', 'max:255'],
            'cash_request_payload.customer_number' => ['nullable', 'string', 'max:120'],
            'cash_request_payload.loan_amount' => ['nullable', 'numeric', 'min:0.01'],
            'cash_withdrawal_payload' => ['nullable', 'array'],
            'cash_withdrawal_payload.customer_name' => ['nullable', 'string', 'max:255'],
            'cash_withdrawal_payload.customer_number' => ['nullable', 'string', 'max:120'],
            'cash_withdrawal_payload.loan_amount' => ['nullable', 'numeric', 'min:0.01'],
            'second_call_confirmation_payload' => ['nullable', 'array'],
            'second_call_confirmation_payload.customer_full_name' => ['nullable', 'string', 'max:255'],
            'second_call_confirmation_payload.nic_number' => ['nullable', 'string', 'max:120'],
            'second_call_confirmation_payload.registered_mobile_number' => ['nullable', 'string', 'max:120'],
            'second_call_confirmation_payload.date_of_birth' => ['nullable', 'string', 'max:120'],
            'second_call_confirmation_payload.address' => ['nullable', 'string', 'max:1000'],
            'second_call_confirmation_payload.loan_amount' => ['nullable', 'string', 'max:120'],
            'second_call_confirmation_payload.loan_purpose' => ['nullable', 'string', 'max:255'],
            'second_call_confirmation_payload.loan_term' => ['nullable', 'string', 'max:120'],
            'second_call_confirmation_payload.installment' => ['nullable', 'string', 'max:120'],
            'second_call_confirmation_payload.payment_frequency' => ['nullable', 'string', 'max:120'],
            'second_call_confirmation_payload.interest_rate' => ['nullable', 'string', 'max:120'],
            'second_call_confirmation_payload.first_payment_date' => ['nullable', 'string', 'max:120'],
            'second_call_confirmation_payload.number_of_installments' => ['nullable', 'string', 'max:120'],
            'second_call_confirmation_payload.confirm_customer_full_name' => ['nullable', 'boolean'],
            'second_call_confirmation_payload.confirm_nic_number' => ['nullable', 'boolean'],
            'second_call_confirmation_payload.confirm_registered_mobile_number' => ['nullable', 'boolean'],
            'second_call_confirmation_payload.confirm_date_of_birth' => ['nullable', 'boolean'],
            'second_call_confirmation_payload.confirm_address' => ['nullable', 'boolean'],
            'second_call_confirmation_payload.confirm_loan_amount' => ['nullable', 'boolean'],
            'second_call_confirmation_payload.confirm_loan_purpose' => ['nullable', 'boolean'],
            'second_call_confirmation_payload.confirm_loan_term' => ['nullable', 'boolean'],
            'second_call_confirmation_payload.confirm_installment' => ['nullable', 'boolean'],
            'second_call_confirmation_payload.confirm_payment_frequency' => ['nullable', 'boolean'],
            'second_call_confirmation_payload.confirm_interest_rate' => ['nullable', 'boolean'],
            'second_call_confirmation_payload.confirm_first_payment_date' => ['nullable', 'boolean'],
            'second_call_confirmation_payload.confirm_number_of_installments' => ['nullable', 'boolean'],
            'loan_signature_check_payload' => ['nullable', 'array'],
            'loan_signature_check_payload.confirm_customer_photo' => ['nullable', 'boolean'],
            'loan_signature_check_payload.confirm_customer_signature' => ['nullable', 'boolean'],
            'loan_signature_check_payload.customer_photo_url' => ['nullable', 'string', 'max:2000'],
            'loan_signature_check_payload.customer_signature_url' => ['nullable', 'string', 'max:2000'],
            'document_filing_payload' => ['nullable', 'array'],
            'document_filing_payload.documents' => ['nullable', 'array'],
            'document_filing_payload.documents.*.key' => ['nullable', 'string', 'max:80'],
            'document_filing_payload.documents.*.label' => ['nullable', 'string', 'max:120'],
            'document_filing_payload.documents.*.document_url' => ['nullable', 'string', 'max:2000'],
            'document_filing_payload.documents.*.document_available' => ['nullable', 'boolean'],
            'document_filing_payload.documents.*.verify' => ['nullable', 'boolean'],
            'document_filing_payload.documents.*.not_required' => ['nullable', 'boolean'],
            'deduction_order' => ['nullable', 'array'],
            'deduction_order.mode' => ['required_with:deduction_order', 'in:flat,front_loaded,installment_wise'],
            'deduction_order.profit_percentage' => ['required_with:deduction_order', 'numeric', 'min:0', 'max:100'],
            'deduction_order.capital_percentage' => ['nullable', 'numeric', 'min:0', 'max:100'],
            'deduction_order.initial_installments' => ['nullable', 'integer', 'min:0', 'max:600'],
            'deduction_order.initial_profit_percentage' => ['nullable', 'numeric', 'min:0', 'max:100'],
            'deduction_order.remaining_profit_percentage' => ['nullable', 'numeric', 'min:0', 'max:100'],
            'deduction_order.installment_rules' => ['nullable', 'array'],
            'deduction_order.installment_rules.*.installment_no' => ['required_with:deduction_order.installment_rules', 'integer', 'min:1'],
            'deduction_order.installment_rules.*.profit_percentage' => ['required_with:deduction_order.installment_rules', 'numeric', 'min:0', 'max:100'],
            'deduction_order.installment_rules.*.installment_amount' => ['nullable', 'numeric', 'min:0'],
        ]);

        $finance = $this->resolveFinanceOrFail($request, $id);
        $action = (string) $validated['action'];
        $wasActive = $finance->status === 'active';
        $actor = $request->user();
        $actorUser = $actor instanceof User ? $actor : null;
        $repaymentPlan = is_array($finance->repayment_plan) ? $finance->repayment_plan : [];
        $workflow = $this->normalizeFinanceApprovalWorkflowState($repaymentPlan['approval_workflow'] ?? null);
        $maxWorkflowSteps = count(self::FINANCE_APPROVAL_WORKFLOW_STEPS);
        $currentWorkflowStep = (int) ($workflow['current_step'] ?? 1);
        $canDirectApprove = $this->canDirectApproveFinance($actorUser);

        if ($action === 'direct_approve' && !$canDirectApprove) {
            return response()->json([
                'message' => 'Only Level 1 employees or Super Admin can use direct approval.',
                'workflow' => $workflow,
            ], 403);
        }

        if ($action !== 'direct_approve' && !$this->canUserHandleFinanceStep($actorUser, $currentWorkflowStep, $action)) {
            return response()->json([
                'message' => 'You do not have permission to complete this step. This approval action is restricted to related role users or Admin/Managing Director.',
                'workflow' => $workflow,
            ], 403);
        }

        if (
            $currentWorkflowStep === 3
            && $action === 'advance'
            && !$this->hasPrivilegedFinanceApprovalAccess($actorUser)
            && is_array($repaymentPlan['bm_approval_payload'] ?? null)
            && !empty(trim((string) (($repaymentPlan['bm_approval_payload']['bm_comments'] ?? ''))))
        ) {
            return response()->json([
                'message' => 'BM approval is already submitted. Branch Manager cannot edit or modify it again.',
                'workflow' => $workflow,
            ], 422);
        }

        if ($action === 'advance') {
            $currentStep = (int) ($workflow['current_step'] ?? 1);
            $nextStep = min($maxWorkflowSteps, $currentStep + 1);
            $eventPayload = [];

            if ($currentStep === 2) {
                $callPayload = is_array($validated['call_confirmation_payload'] ?? null)
                    ? $validated['call_confirmation_payload']
                    : null;

                if (!$callPayload) {
                    return response()->json([
                        'message' => 'Call confirmation details are required at Step 2 before moving to next step.',
                    ], 422);
                }

                $requiredKeys = ['no_of_times_called', 'called_date', 'customer_full_name', 'nic_or_dob', 'loan_amount', 'given_date', 'repayment_card_given'];
                foreach ($requiredKeys as $key) {
                    $value = $callPayload[$key] ?? null;
                    $isMissing = $value === null || (is_string($value) && trim($value) === '');
                    if ($isMissing) {
                        return response()->json([
                            'message' => 'Call confirmation details are incomplete. Please fill all required fields.',
                        ], 422);
                    }
                }

                $answeredByCustomer = (bool) ($callPayload['answered_by_customer'] ?? false);
                $answeredBySpouse = (bool) ($callPayload['answered_by_spouse'] ?? false);
                if (!$answeredByCustomer && !$answeredBySpouse) {
                    return response()->json([
                        'message' => 'Select at least one answer source: customer or spouse.',
                    ], 422);
                }

                $normalizedCallPayload = [
                    'no_of_times_called' => (int) ($callPayload['no_of_times_called'] ?? 1),
                    'called_date' => (string) ($callPayload['called_date'] ?? ''),
                    'answered_by_customer' => $answeredByCustomer,
                    'answered_by_spouse' => $answeredBySpouse,
                    'customer_contact_no' => (string) ($callPayload['customer_contact_no'] ?? ''),
                    'spouse_contact_no' => (string) ($callPayload['spouse_contact_no'] ?? ''),
                    'customer_full_name' => trim((string) ($callPayload['customer_full_name'] ?? '')),
                    'nic_or_dob' => trim((string) ($callPayload['nic_or_dob'] ?? '')),
                    'loan_amount' => round((float) ($callPayload['loan_amount'] ?? 0), 2),
                    'given_date' => (string) ($callPayload['given_date'] ?? ''),
                    'business_type' => trim((string) ($callPayload['business_type'] ?? '')),
                    'repayment_card_given' => (string) ($callPayload['repayment_card_given'] ?? 'no'),
                    'business_details' => trim((string) ($callPayload['business_details'] ?? '')),
                    'special_notes' => trim((string) ($callPayload['special_notes'] ?? '')),
                    'disbursement_otp' => trim((string) ($callPayload['disbursement_otp'] ?? '')),
                ];

                $repaymentPlan['call_confirmation_payload'] = $normalizedCallPayload;
                $eventPayload['call_confirmation_payload'] = $normalizedCallPayload;
            }

            if ($currentStep === 3) {
                $bmPayload = is_array($validated['bm_approval_payload'] ?? null)
                    ? $validated['bm_approval_payload']
                    : null;

                $bmComments = trim((string) ($bmPayload['bm_comments'] ?? ''));
                if ($bmComments === '') {
                    return response()->json([
                        'message' => 'Please add BM comments before approval.',
                    ], 422);
                }

                $normalizedBmPayload = [
                    'bm_comments' => $bmComments,
                    'bm_additional_notes' => trim((string) ($bmPayload['bm_additional_notes'] ?? '')),
                    'reviewed_at' => now()->toDateTimeString(),
                    'reviewed_by' => (int) ($request->user()?->id ?? 0),
                ];

                $repaymentPlan['bm_approval_payload'] = $normalizedBmPayload;
                $eventPayload['bm_approval_payload'] = $normalizedBmPayload;
            }

            if ($currentStep === 4) {
                $hoPayload = is_array($validated['ho_approval_payload'] ?? null)
                    ? $validated['ho_approval_payload']
                    : null;

                $photoChecked = (bool) ($hoPayload['confirm_customer_photo'] ?? false);
                $signatureChecked = (bool) ($hoPayload['confirm_customer_signature'] ?? false);

                if (!$photoChecked || !$signatureChecked) {
                    return response()->json([
                        'message' => 'Please confirm both customer photo and customer signature before moving to Cash Allocation.',
                    ], 422);
                }

                $normalizedHoPayload = [
                    'confirm_customer_photo' => $photoChecked,
                    'confirm_customer_signature' => $signatureChecked,
                    'ho_additional_notes' => trim((string) ($hoPayload['ho_additional_notes'] ?? '')),
                    'reviewed_at' => now()->toDateTimeString(),
                    'reviewed_by' => (int) ($request->user()?->id ?? 0),
                ];

                $repaymentPlan['ho_approval_payload'] = $normalizedHoPayload;
                $eventPayload['ho_approval_payload'] = $normalizedHoPayload;
            }

            if ($currentStep === 5) {
                $cashAllocationPayload = is_array($validated['cash_allocation_payload'] ?? null)
                    ? $validated['cash_allocation_payload']
                    : null;

                $branchId = (int) ($cashAllocationPayload['branch_id'] ?? 0);
                $branchName = trim((string) ($cashAllocationPayload['branch_name'] ?? ''));
                if ($branchName === '' && $branchId > 0) {
                    $branchName = trim((string) (Company::query()->whereKey($branchId)->value('name') ?? ''));
                }
                $todayRequirement = isset($cashAllocationPayload['today_cash_requirement'])
                    ? (float) $cashAllocationPayload['today_cash_requirement']
                    : null;
                $tomorrowRequirement = isset($cashAllocationPayload['tomorrow_cash_requirement'])
                    ? (float) $cashAllocationPayload['tomorrow_cash_requirement']
                    : 0.0;
                $todayAllocation = isset($cashAllocationPayload['today_allocation_amount'])
                    ? (float) $cashAllocationPayload['today_allocation_amount']
                    : null;
                $tomorrowAllocation = isset($cashAllocationPayload['tomorrow_allocation_amount'])
                    ? (float) $cashAllocationPayload['tomorrow_allocation_amount']
                    : null;

                if (
                    $branchId <= 0
                    ||
                    $branchName === ''
                    || $todayRequirement === null
                    || $todayAllocation === null
                    || $tomorrowAllocation === null
                ) {
                    return response()->json([
                        'message' => 'Cash allocation details are required at Step 5 before moving to Cash Request.',
                    ], 422);
                }

                $normalizedCashAllocationPayload = [
                    'branch_id' => $branchId,
                    'branch_name' => $branchName,
                    'today_cash_requirement' => round($todayRequirement, 2),
                    'tomorrow_cash_requirement' => round($tomorrowRequirement, 2),
                    'today_allocation_amount' => round($todayAllocation, 2),
                    'tomorrow_allocation_amount' => round($tomorrowAllocation, 2),
                    'reviewed_at' => now()->toDateTimeString(),
                    'reviewed_by' => (int) ($request->user()?->id ?? 0),
                ];

                $repaymentPlan['cash_allocation_payload'] = $normalizedCashAllocationPayload;
                $eventPayload['cash_allocation_payload'] = $normalizedCashAllocationPayload;
            }

            if ($currentStep === 6) {
                $cashRequestPayload = is_array($validated['cash_request_payload'] ?? null)
                    ? $validated['cash_request_payload']
                    : null;

                $customerName = trim((string) ($cashRequestPayload['customer_name'] ?? ''));
                $customerNumber = trim((string) ($cashRequestPayload['customer_number'] ?? ''));
                $loanAmount = isset($cashRequestPayload['loan_amount'])
                    ? (float) $cashRequestPayload['loan_amount']
                    : null;

                if (
                    $customerName === ''
                    || $customerNumber === ''
                    || $loanAmount === null
                    || $loanAmount <= 0
                ) {
                    return response()->json([
                        'message' => 'Cash request details are required at Step 6 before moving to Cash Withdrawal.',
                    ], 422);
                }

                $normalizedCashRequestPayload = [
                    'customer_name' => $customerName,
                    'customer_number' => $customerNumber,
                    'loan_amount' => round($loanAmount, 2),
                    'requested_at' => now()->toDateTimeString(),
                    'requested_by' => (int) ($request->user()?->id ?? 0),
                ];

                $repaymentPlan['cash_request_payload'] = $normalizedCashRequestPayload;
                $eventPayload['cash_request_payload'] = $normalizedCashRequestPayload;
            }

            if ($currentStep === 7) {
                $cashWithdrawalPayload = is_array($validated['cash_withdrawal_payload'] ?? null)
                    ? $validated['cash_withdrawal_payload']
                    : null;

                $customerName = trim((string) ($cashWithdrawalPayload['customer_name'] ?? ''));
                $customerNumber = trim((string) ($cashWithdrawalPayload['customer_number'] ?? ''));
                $loanAmount = isset($cashWithdrawalPayload['loan_amount'])
                    ? (float) $cashWithdrawalPayload['loan_amount']
                    : null;

                if (
                    $customerName === ''
                    || $customerNumber === ''
                    || $loanAmount === null
                    || $loanAmount <= 0
                ) {
                    return response()->json([
                        'message' => 'Cash withdrawal details are required at Step 7 before moving to Second Call.',
                    ], 422);
                }

                $normalizedCashWithdrawalPayload = [
                    'customer_name' => $customerName,
                    'customer_number' => $customerNumber,
                    'loan_amount' => round($loanAmount, 2),
                    'withdrawn_at' => now()->toDateTimeString(),
                    'withdrawn_by' => (int) ($request->user()?->id ?? 0),
                ];

                $repaymentPlan['cash_withdrawal_payload'] = $normalizedCashWithdrawalPayload;
                $eventPayload['cash_withdrawal_payload'] = $normalizedCashWithdrawalPayload;
            }

            if ($currentStep === 8) {
                $secondCallPayload = is_array($validated['second_call_confirmation_payload'] ?? null)
                    ? $validated['second_call_confirmation_payload']
                    : null;

                if (!$secondCallPayload) {
                    return response()->json([
                        'message' => 'Second call confirmation details are required at Step 8 before moving to Signature Check.',
                    ], 422);
                }

                $requiredChecks = [
                    'confirm_customer_full_name',
                    'confirm_nic_number',
                    'confirm_registered_mobile_number',
                    'confirm_date_of_birth',
                    'confirm_address',
                    'confirm_loan_amount',
                    'confirm_loan_purpose',
                    'confirm_loan_term',
                    'confirm_installment',
                    'confirm_payment_frequency',
                    'confirm_interest_rate',
                    'confirm_first_payment_date',
                    'confirm_number_of_installments',
                ];

                foreach ($requiredChecks as $checkKey) {
                    if (!(bool) ($secondCallPayload[$checkKey] ?? false)) {
                        return response()->json([
                            'message' => 'Please confirm all second call details before moving to Signature Check.',
                        ], 422);
                    }
                }

                $normalizedSecondCallPayload = [
                    'customer_full_name' => trim((string) ($secondCallPayload['customer_full_name'] ?? '')),
                    'nic_number' => trim((string) ($secondCallPayload['nic_number'] ?? '')),
                    'registered_mobile_number' => trim((string) ($secondCallPayload['registered_mobile_number'] ?? '')),
                    'date_of_birth' => trim((string) ($secondCallPayload['date_of_birth'] ?? '')),
                    'address' => trim((string) ($secondCallPayload['address'] ?? '')),
                    'loan_amount' => trim((string) ($secondCallPayload['loan_amount'] ?? '')),
                    'loan_purpose' => trim((string) ($secondCallPayload['loan_purpose'] ?? '')),
                    'loan_term' => trim((string) ($secondCallPayload['loan_term'] ?? '')),
                    'installment' => trim((string) ($secondCallPayload['installment'] ?? '')),
                    'payment_frequency' => trim((string) ($secondCallPayload['payment_frequency'] ?? '')),
                    'interest_rate' => trim((string) ($secondCallPayload['interest_rate'] ?? '')),
                    'first_payment_date' => trim((string) ($secondCallPayload['first_payment_date'] ?? '')),
                    'number_of_installments' => trim((string) ($secondCallPayload['number_of_installments'] ?? '')),
                    'confirm_customer_full_name' => true,
                    'confirm_nic_number' => true,
                    'confirm_registered_mobile_number' => true,
                    'confirm_date_of_birth' => true,
                    'confirm_address' => true,
                    'confirm_loan_amount' => true,
                    'confirm_loan_purpose' => true,
                    'confirm_loan_term' => true,
                    'confirm_installment' => true,
                    'confirm_payment_frequency' => true,
                    'confirm_interest_rate' => true,
                    'confirm_first_payment_date' => true,
                    'confirm_number_of_installments' => true,
                    'confirmed_at' => now()->toDateTimeString(),
                    'confirmed_by' => (int) ($request->user()?->id ?? 0),
                ];

                $repaymentPlan['second_call_confirmation_payload'] = $normalizedSecondCallPayload;
                $eventPayload['second_call_confirmation_payload'] = $normalizedSecondCallPayload;
            }

            if ($currentStep === 9) {
                $signaturePayload = is_array($validated['loan_signature_check_payload'] ?? null)
                    ? $validated['loan_signature_check_payload']
                    : null;

                $photoConfirmed = (bool) ($signaturePayload['confirm_customer_photo'] ?? false);
                $signatureConfirmed = (bool) ($signaturePayload['confirm_customer_signature'] ?? false);

                if (!$photoConfirmed || !$signatureConfirmed) {
                    return response()->json([
                        'message' => 'Please confirm both customer photo and customer signature before moving to Document Filing.',
                    ], 422);
                }

                $normalizedSignaturePayload = [
                    'confirm_customer_photo' => true,
                    'confirm_customer_signature' => true,
                    'customer_photo_url' => trim((string) ($signaturePayload['customer_photo_url'] ?? '')),
                    'customer_signature_url' => trim((string) ($signaturePayload['customer_signature_url'] ?? '')),
                    'checked_at' => now()->toDateTimeString(),
                    'checked_by' => (int) ($request->user()?->id ?? 0),
                ];

                $repaymentPlan['loan_signature_check_payload'] = $normalizedSignaturePayload;
                $eventPayload['loan_signature_check_payload'] = $normalizedSignaturePayload;
            }

            if ($currentStep === 10) {
                $documentPayload = is_array($validated['document_filing_payload'] ?? null)
                    ? $validated['document_filing_payload']
                    : null;

                $documentRows = is_array($documentPayload['documents'] ?? null)
                    ? $documentPayload['documents']
                    : [];

                if ($documentRows === []) {
                    return response()->json([
                        'message' => 'Document verification details are required at Step 10 before moving to Insurance Request.',
                    ], 422);
                }

                $rowsByKey = [];
                foreach ($documentRows as $row) {
                    if (!is_array($row)) {
                        continue;
                    }

                    $key = trim((string) ($row['key'] ?? ''));
                    if ($key === '') {
                        continue;
                    }

                    $rowsByKey[$key] = $row;
                }

                $requiredDocuments = [
                    ['key' => 'customer_national_id', 'label' => 'Customer National ID'],
                    ['key' => 'passport', 'label' => 'Passport'],
                    ['key' => 'driving_license', 'label' => 'Driving License'],
                    ['key' => 'bank_statements', 'label' => 'Bank Statements'],
                    ['key' => 'epf_reports', 'label' => 'EPF Reports'],
                    ['key' => 'tax_returns', 'label' => 'Tax Returns'],
                    ['key' => 'paysheets', 'label' => 'Paysheets'],
                    ['key' => 'business_documents', 'label' => 'Business Documents'],
                    ['key' => 'guarantor_image', 'label' => 'Guarantor Image'],
                    ['key' => 'guarantor_signature', 'label' => 'Guarantor Signature'],
                ];

                $normalizedDocumentRows = [];
                foreach ($requiredDocuments as $documentMeta) {
                    $row = $rowsByKey[$documentMeta['key']] ?? null;
                    if (!is_array($row)) {
                        return response()->json([
                            'message' => 'Please complete verification for all required documents before moving to Insurance Request.',
                        ], 422);
                    }

                    $verified = (bool) ($row['verify'] ?? false);
                    $notRequired = (bool) ($row['not_required'] ?? false);

                    if ($verified === $notRequired) {
                        return response()->json([
                            'message' => 'Each document must be marked either Verify or Not Required before moving to Insurance Request.',
                        ], 422);
                    }

                    $normalizedDocumentRows[] = [
                        'key' => $documentMeta['key'],
                        'label' => $documentMeta['label'],
                        'document_url' => trim((string) ($row['document_url'] ?? '')),
                        'document_available' => (bool) ($row['document_available'] ?? false),
                        'verify' => $verified,
                        'not_required' => $notRequired,
                    ];
                }

                $normalizedDocumentPayload = [
                    'documents' => $normalizedDocumentRows,
                    'checked_at' => now()->toDateTimeString(),
                    'checked_by' => (int) ($request->user()?->id ?? 0),
                ];

                $repaymentPlan['document_filing_payload'] = $normalizedDocumentPayload;
                $eventPayload['document_filing_payload'] = $normalizedDocumentPayload;
            }

            $history = is_array($workflow['history'] ?? null) ? $workflow['history'] : [];
            $history[] = [
                'from_step' => $currentStep,
                'to_step' => $nextStep,
                'from_title' => $this->financeApprovalWorkflowStepTitle($currentStep),
                'to_title' => $this->financeApprovalWorkflowStepTitle($nextStep),
                'changed_at' => now()->toDateTimeString(),
                'changed_by' => (int) ($request->user()?->id ?? 0),
                'note' => trim((string) ($validated['note'] ?? '')),
            ];

            $repaymentPlan['approval_workflow'] = [
                'current_step' => $nextStep,
                'max_steps' => $maxWorkflowSteps,
                'step_title' => $this->financeApprovalWorkflowStepTitle($nextStep),
                'updated_at' => now()->toDateTimeString(),
                'history' => $history,
            ];

            $this->appendFinanceReviewLog(
                $repaymentPlan,
                'advance',
                $currentStep,
                $nextStep,
                $actor instanceof User ? $actor : null,
                (string) ($validated['note'] ?? ''),
                $eventPayload
            );

            if ((string) $finance->status !== 'active' && (string) $finance->status !== 'rejected') {
                $finance->status = 'pending_approval';
            }

            $finance->repayment_plan = $repaymentPlan;
            $finance->save();

            $this->notifyFinanceWorkflowStepTransition(
                $finance,
                $currentStep,
                $nextStep,
                $actor instanceof User ? $actor : null
            );

            $this->logFinanceWorkflowEvent(
                $finance,
                'advance',
                $currentStep,
                $nextStep,
                $actor instanceof User ? $actor : null,
                (string) ($validated['note'] ?? ''),
                $eventPayload,
                $repaymentPlan['approval_workflow']
            );

            return response()->json([
                'id' => $finance->id,
                'status' => $finance->status,
                'workflow' => $repaymentPlan['approval_workflow'],
                'message' => $nextStep >= $maxWorkflowSteps
                    ? 'Finance record reached final workflow step (Grant). You can approve now.'
                    : 'Finance workflow moved to the next step.',
            ]);
        }

        if ($action === 'send_back') {
            $currentStep = (int) ($workflow['current_step'] ?? 1);
            if ($currentStep <= 1) {
                return response()->json([
                    'message' => 'Step 1 records cannot be sent back further.',
                    'workflow' => $workflow,
                ], 422);
            }

            $rawTargetStep = isset($validated['target_step']) ? (int) $validated['target_step'] : ($currentStep - 1);
            $targetStep = max(1, min($maxWorkflowSteps, $rawTargetStep));
            if ($targetStep >= $currentStep) {
                $targetStep = $currentStep - 1;
            }

            $history = is_array($workflow['history'] ?? null) ? $workflow['history'] : [];
            $history[] = [
                'from_step' => $currentStep,
                'to_step' => $targetStep,
                'from_title' => $this->financeApprovalWorkflowStepTitle($currentStep),
                'to_title' => $this->financeApprovalWorkflowStepTitle($targetStep),
                'changed_at' => now()->toDateTimeString(),
                'changed_by' => (int) ($request->user()?->id ?? 0),
                'note' => trim((string) ($validated['note'] ?? '')),
                'direction' => 'backward',
            ];

            $repaymentPlan['approval_workflow'] = [
                'current_step' => $targetStep,
                'max_steps' => $maxWorkflowSteps,
                'step_title' => $this->financeApprovalWorkflowStepTitle($targetStep),
                'updated_at' => now()->toDateTimeString(),
                'history' => $history,
            ];

            if ((string) $finance->status !== 'active' && (string) $finance->status !== 'rejected') {
                $finance->status = 'pending_approval';
            }

            $this->appendFinanceReviewLog(
                $repaymentPlan,
                'send_back',
                $currentStep,
                $targetStep,
                $actor instanceof User ? $actor : null,
                (string) ($validated['note'] ?? ''),
                [
                    'target_step' => $targetStep,
                    'direction' => 'backward',
                ]
            );

            $finance->repayment_plan = $repaymentPlan;
            $finance->save();

            $this->notifyFinanceWorkflowStepTransition(
                $finance,
                $currentStep,
                $targetStep,
                $actor instanceof User ? $actor : null
            );

            $this->logFinanceWorkflowEvent(
                $finance,
                'send_back',
                $currentStep,
                $targetStep,
                $actor instanceof User ? $actor : null,
                (string) ($validated['note'] ?? ''),
                [
                    'target_step' => $targetStep,
                    'direction' => 'backward',
                ],
                $repaymentPlan['approval_workflow']
            );

            return response()->json([
                'id' => $finance->id,
                'status' => $finance->status,
                'workflow' => $repaymentPlan['approval_workflow'],
                'message' => sprintf('Finance workflow sent back to Step %d.', $targetStep),
            ]);
        }

        if ($action === 'direct_approve') {
            $currentStep = (int) ($workflow['current_step'] ?? 1);
            $history = is_array($workflow['history'] ?? null) ? $workflow['history'] : [];

            $history[] = [
                'from_step' => $currentStep,
                'to_step' => $maxWorkflowSteps,
                'from_title' => $this->financeApprovalWorkflowStepTitle($currentStep),
                'to_title' => $this->financeApprovalWorkflowStepTitle($maxWorkflowSteps),
                'changed_at' => now()->toDateTimeString(),
                'changed_by' => (int) ($request->user()?->id ?? 0),
                'note' => trim((string) ($validated['note'] ?? '')),
                'direction' => 'forward',
                'direct_approve' => true,
            ];

            $repaymentPlan['approval_workflow'] = [
                'current_step' => $maxWorkflowSteps,
                'max_steps' => $maxWorkflowSteps,
                'step_title' => $this->financeApprovalWorkflowStepTitle($maxWorkflowSteps),
                'updated_at' => now()->toDateTimeString(),
                'history' => $history,
            ];

            $this->appendFinanceReviewLog(
                $repaymentPlan,
                'direct_approve',
                $currentStep,
                $maxWorkflowSteps,
                $actor instanceof User ? $actor : null,
                (string) ($validated['note'] ?? ''),
                [
                    'skip_workflow_steps' => true,
                ]
            );

            $finance->status = 'active';
            $finance->repayment_plan = $repaymentPlan;

            if (!$wasActive) {
                $this->initializeApprovalTrackingFields($finance);
            }

            $finance->save();

            if ($currentStep !== $maxWorkflowSteps) {
                $this->notifyFinanceWorkflowStepTransition(
                    $finance,
                    $currentStep,
                    $maxWorkflowSteps,
                    $actor instanceof User ? $actor : null
                );
            }

            $this->logFinanceWorkflowEvent(
                $finance,
                'direct_approve',
                $currentStep,
                $maxWorkflowSteps,
                $actor instanceof User ? $actor : null,
                (string) ($validated['note'] ?? ''),
                [
                    'skip_workflow_steps' => true,
                ],
                $repaymentPlan['approval_workflow']
            );

            return response()->json([
                'id' => $finance->id,
                'status' => $finance->status,
                'workflow' => $repaymentPlan['approval_workflow'],
                'message' => 'Finance granted directly without workflow steps.',
            ]);
        }

        if (($action === 'approve' || $action === 'activate') && (int) ($workflow['current_step'] ?? 1) < $maxWorkflowSteps) {
            return response()->json([
                'message' => 'Complete all workflow steps before final approval.',
                'workflow' => $workflow,
            ], 422);
        }

        if ($action === 'approve' || $action === 'activate') {
            $finance->status = 'active';
            $normalizedDeductionOrderForLog = null;

            if (!empty($validated['deduction_order']) && is_array($validated['deduction_order'])) {
                $deductionOrder = $validated['deduction_order'];
                $mode = (string) ($deductionOrder['mode'] ?? 'flat');
                $profitPercentage = round((float) ($deductionOrder['profit_percentage'] ?? 0), 2);
                $capitalPercentage = round(max(0, 100 - $profitPercentage), 2);

                $normalizedDeductionOrder = [
                    'mode' => $mode,
                    'profit_percentage' => $profitPercentage,
                    'capital_percentage' => $capitalPercentage,
                ];

                if ($mode === 'front_loaded') {
                    $initialProfit = round((float) ($deductionOrder['initial_profit_percentage'] ?? $profitPercentage), 2);
                    $remainingProfit = round((float) ($deductionOrder['remaining_profit_percentage'] ?? $profitPercentage), 2);

                    $normalizedDeductionOrder['initial_installments'] = (int) ($deductionOrder['initial_installments'] ?? 0);
                    $normalizedDeductionOrder['initial_profit_percentage'] = $initialProfit;
                    $normalizedDeductionOrder['initial_capital_percentage'] = round(max(0, 100 - $initialProfit), 2);
                    $normalizedDeductionOrder['remaining_profit_percentage'] = $remainingProfit;
                    $normalizedDeductionOrder['remaining_capital_percentage'] = round(max(0, 100 - $remainingProfit), 2);
                } elseif ($mode === 'installment_wise') {
                    $rules = is_array($deductionOrder['installment_rules'] ?? null)
                        ? $deductionOrder['installment_rules']
                        : [];

                    $normalizedRules = [];
                    foreach ($rules as $rule) {
                        if (!is_array($rule)) {
                            continue;
                        }

                        $ruleInstallmentNo = (int) ($rule['installment_no'] ?? 0);
                        $ruleProfit = round((float) ($rule['profit_percentage'] ?? $profitPercentage), 2);
                        $ruleCapital = round(max(0, 100 - $ruleProfit), 2);

                        if ($ruleInstallmentNo <= 0) {
                            continue;
                        }

                        $normalizedRule = [
                            'installment_no' => $ruleInstallmentNo,
                            'profit_percentage' => $ruleProfit,
                            'capital_percentage' => $ruleCapital,
                        ];

                        if (isset($rule['installment_amount']) && is_numeric($rule['installment_amount'])) {
                            $normalizedRule['installment_amount'] = round((float) $rule['installment_amount'], 2);
                            $normalizedRule['profit_amount'] = round(((float) $normalizedRule['installment_amount']) * ($ruleProfit / 100), 2);
                            $normalizedRule['capital_amount'] = round(((float) $normalizedRule['installment_amount']) * ($ruleCapital / 100), 2);
                        }

                        $normalizedRules[] = $normalizedRule;
                    }

                    usort($normalizedRules, static fn ($a, $b) => $a['installment_no'] <=> $b['installment_no']);
                    $normalizedDeductionOrder['installment_rules'] = $normalizedRules;
                }

                $repaymentPlan['deduction_order'] = $normalizedDeductionOrder;
                $normalizedDeductionOrderForLog = $normalizedDeductionOrder;
                $finance->repayment_plan = $repaymentPlan;
            }

            $currentStepForFinalAction = (int) ($workflow['current_step'] ?? 1);
            $this->appendFinanceReviewLog(
                $repaymentPlan,
                $action,
                $currentStepForFinalAction,
                $currentStepForFinalAction,
                $actor instanceof User ? $actor : null,
                (string) ($validated['note'] ?? ''),
                [
                    'deduction_order' => $normalizedDeductionOrderForLog,
                ]
            );
            $finance->repayment_plan = $repaymentPlan;

            if (!$wasActive) {
                $this->initializeApprovalTrackingFields($finance);
            }
        } elseif ($action === 'reject') {
            $finance->status = 'rejected';

            $currentStepForReject = (int) ($workflow['current_step'] ?? 1);
            $this->appendFinanceReviewLog(
                $repaymentPlan,
                'reject',
                $currentStepForReject,
                $currentStepForReject,
                $actor instanceof User ? $actor : null,
                (string) ($validated['note'] ?? ''),
                []
            );
            $finance->repayment_plan = $repaymentPlan;
        }

        $finance->save();

        if ($action === 'approve' || $action === 'activate') {
            $this->logFinanceWorkflowEvent(
                $finance,
                $action,
                (int) ($workflow['current_step'] ?? 1),
                (int) ($workflow['current_step'] ?? 1),
                $actor instanceof User ? $actor : null,
                (string) ($validated['note'] ?? ''),
                [
                    'deduction_order' => $validated['deduction_order'] ?? null,
                ],
                $workflow
            );
        }

        if ($action === 'reject') {
            $this->logFinanceWorkflowEvent(
                $finance,
                'reject',
                (int) ($workflow['current_step'] ?? 1),
                (int) ($workflow['current_step'] ?? 1),
                $actor instanceof User ? $actor : null,
                (string) ($validated['note'] ?? ''),
                [],
                $workflow
            );
        }

        return response()->json([
            'id' => $finance->id,
            'status' => $finance->status,
        ]);
    }

    private function normalizeFinanceApprovalWorkflowState(mixed $value): array
    {
        $maxSteps = count(self::FINANCE_APPROVAL_WORKFLOW_STEPS);

        if (!is_array($value)) {
            return [
                'current_step' => 1,
                'max_steps' => $maxSteps,
                'step_title' => $this->financeApprovalWorkflowStepTitle(1),
                'updated_at' => null,
                'history' => [],
            ];
        }

        $currentStepRaw = (int) ($value['current_step'] ?? 1);
        $currentStep = max(1, min($maxSteps, $currentStepRaw));

        return [
            'current_step' => $currentStep,
            'max_steps' => $maxSteps,
            'step_title' => $this->financeApprovalWorkflowStepTitle($currentStep),
            'updated_at' => $value['updated_at'] ?? null,
            'history' => is_array($value['history'] ?? null) ? $value['history'] : [],
        ];
    }

    private function financeApprovalWorkflowStepTitle(int $step): string
    {
        $safeStep = max(1, min(count(self::FINANCE_APPROVAL_WORKFLOW_STEPS), $step));
        return self::FINANCE_APPROVAL_WORKFLOW_STEPS[$safeStep] ?? 'Workflow Step';
    }

    private function financeWorkflowNotificationRecipientIds(Finance $finance, int $actorUserId = 0): array
    {
        $recipientIds = [];

        $branchManagerUserId = (int) ($finance->branch_manager_user_id ?? 0);
        if ($branchManagerUserId > 0) {
            $recipientIds[] = $branchManagerUserId;
        }

        $officerEmployeeId = (int) ($finance->responsible_officer_employee_id ?? 0);
        if ($officerEmployeeId > 0) {
            $officerUserId = (int) User::query()
                ->where('employee_id', $officerEmployeeId)
                ->value('id');
            if ($officerUserId > 0) {
                $recipientIds[] = $officerUserId;
            }
        }

        $createdByUserId = (int) ($finance->created_by ?? 0);
        if ($createdByUserId > 0) {
            $recipientIds[] = $createdByUserId;
        }

        if ($actorUserId > 0) {
            $recipientIds[] = $actorUserId;
        }

        return array_values(array_unique(array_filter($recipientIds, static fn ($id) => (int) $id > 0)));
    }

    private function notifyFinanceWorkflowStepTransition(
        Finance $finance,
        int $fromStep,
        int $toStep,
        ?User $actor = null
    ): void {
        try {
            $actorUserId = (int) ($actor?->id ?? 0);
            $recipientIds = $this->financeWorkflowNotificationRecipientIds($finance, $actorUserId);
            if (empty($recipientIds)) {
                return;
            }

            $maxSteps = count(self::FINANCE_APPROVAL_WORKFLOW_STEPS);
            $fromStep = max(1, min($maxSteps, $fromStep));
            $toStep = max(1, min($maxSteps, $toStep));
            $fromType = 'step_' . $fromStep;
            $toType = 'step_' . $toStep;
            $toTitle = $this->financeApprovalWorkflowStepTitle($toStep);

            $financeRef = 'FIN-' . str_pad((string) $finance->id, 6, '0', STR_PAD_LEFT);
            $actorName = trim((string) ($actor?->name ?? 'Workflow reviewer'));

            UserNotification::query()
                ->whereIn('user_id', $recipientIds)
                ->where('is_read', false)
                ->where('type', $fromType)
                ->where('meta->finance_id', (int) $finance->id)
                ->update([
                    'is_read' => true,
                    'read_at' => now(),
                ]);

            foreach ($recipientIds as $recipientId) {
                UserNotification::query()->create([
                    'user_id' => $recipientId,
                    'title' => 'Finance Workflow Updated',
                    'message' => sprintf('%s moved %s to Step %d: %s.', $actorName, $financeRef, $toStep, $toTitle),
                    'type' => $toType,
                    'is_read' => false,
                    'is_important' => true,
                    'action_url' => '/dashboard/finance/approvals',
                    'meta' => [
                        'finance_id' => (int) $finance->id,
                        'finance_ref' => $financeRef,
                        'from_step' => $fromStep,
                        'to_step' => $toStep,
                        'workflow_step' => $toStep,
                        'workflow_step_title' => $toTitle,
                        'status' => (string) ($finance->status ?? 'pending_approval'),
                    ],
                ]);
            }
        } catch (\Throwable) {
            // Do not fail workflow update when notifications fail.
        }
    }

    private function logFinanceWorkflowEvent(
        Finance $finance,
        string $eventType,
        ?int $fromStep,
        ?int $toStep,
        ?User $actor = null,
        ?string $note = null,
        array $eventPayload = [],
        ?array $workflowSnapshot = null
    ): void {
        try {
            $safeToStep = $toStep !== null
                ? max(1, min(count(self::FINANCE_APPROVAL_WORKFLOW_STEPS), (int) $toStep))
                : null;

            FinanceWorkflowEvent::query()->create([
                'finance_id' => (int) $finance->id,
                'event_type' => trim($eventType) !== '' ? $eventType : 'update',
                'from_step' => $fromStep,
                'to_step' => $safeToStep,
                'step_title' => $safeToStep !== null ? $this->financeApprovalWorkflowStepTitle($safeToStep) : null,
                'actor_user_id' => (int) ($actor?->id ?? 0) > 0 ? (int) $actor?->id : null,
                'status' => (string) ($finance->status ?? ''),
                'note' => trim((string) ($note ?? '')) !== '' ? trim((string) $note) : null,
                'event_payload' => !empty($eventPayload) ? $eventPayload : null,
                'workflow_snapshot' => $workflowSnapshot,
            ]);
        } catch (\Throwable) {
            // Do not fail main finance flow if audit logging fails.
        }
    }

    private function initializeApprovalTrackingFields(Finance $finance): void
    {
        $isSpeedDraft = self::isDraftLoanProductType((string) ($finance->product_type ?? ''));
        $planRows = $this->extractInstallmentPlanRows($finance->repayment_plan);
        $planFirst = $planRows[0] ?? null;

        $startDate = $finance->start_date
            ? Carbon::parse($finance->start_date)
            : $this->businessToday();

        $dueDate = $this->resolveFinanceFirstDueDate($finance);
        $financeEndDate = (clone $startDate)->addMonthsNoOverflow((int) $finance->tenure_months);

        $annualRate = ((float) $finance->interest_rate) / 100;
        $installmentsPerYear = $isSpeedDraft
            ? 12
            : match (strtolower((string) $finance->installment_frequency)) {
                'daily' => 365,
                'weekly' => 52,
                'quarterly' => 4,
                'yearly' => 1,
                default => 12,
            };

        $periodRate = $installmentsPerYear > 0 ? $annualRate / $installmentsPerYear : 0.0;
        $dueInterestAmount = $this->financeNextDueInterest($finance, (float) $finance->financed_amount, $periodRate);
        $dueCapitalAmount = $isSpeedDraft ? 0.0 : $this->computeDueCapitalAmount($finance);

        $totalPayable = $this->computeTotalPayableAmount($finance);
        $openingOutstanding = $isSpeedDraft
            ? round((float) $finance->financed_amount, 2)
            : $totalPayable;

        $dueInstallmentAmount = $isSpeedDraft
            ? $dueInterestAmount
            : ($planFirst
                ? round((float) ($planFirst['amount'] ?? $finance->installment_amount), 2)
                : round((float) $finance->installment_amount, 2));

        $repaymentPlan = is_array($finance->repayment_plan) ? $finance->repayment_plan : [];
        if (!empty($planRows)) {
            $repaymentPlan['next_installment_index'] = 0;
            $repaymentPlan['total_planned_amount'] = round(array_sum(array_map(static fn ($row) => (float) $row['amount'], $planRows)), 2);
        }

        $finance->forceFill([
            'refund_amount' => $openingOutstanding,
            'total_paid_amount' => 0.00,
            'balance_amount' => $openingOutstanding,
            'due_date' => $dueDate->toDateString(),
            'due_amount' => $dueInstallmentAmount,
            'due_capital_amount' => $dueCapitalAmount,
            'due_interest_amount' => $dueInterestAmount,
            'arrears' => 0.00,
            'penalty' => 0.00,
            'next_collection_date' => $dueDate->toDateString(),
            'finance_end_date' => $financeEndDate->toDateString(),
            'repayment_plan' => !empty($repaymentPlan) ? $repaymentPlan : null,
        ]);
    }

    private function computeNextDueDate(Carbon $baseDate, string $frequency): Carbon
    {
        return match (strtolower($frequency)) {
            'daily' => (clone $baseDate)->addDay(),
            'weekly' => (clone $baseDate)->addWeek(),
            'quarterly' => (clone $baseDate)->addMonthsNoOverflow(3),
            'yearly' => (clone $baseDate)->addYear(),
            default => (clone $baseDate)->addMonthNoOverflow(),
        };
    }

    private function computeInstallmentCount(Finance $finance): int
    {
        $installmentsPerYear = match (strtolower((string) $finance->installment_frequency)) {
            'daily' => 365,
            'weekly' => 52,
            'quarterly' => 4,
            'yearly' => 1,
            default => 12,
        };

        $years = ((int) $finance->tenure_months) / 12;
        return max(1, (int) round($years * $installmentsPerYear));
    }

    private function computeTotalPayableAmount(Finance $finance): float
    {
        $planRows = $this->extractInstallmentPlanRows($finance->repayment_plan);
        if (!empty($planRows)) {
            return round(array_sum(array_map(static fn ($row) => (float) $row['amount'], $planRows)), 2);
        }

        $isDraftLoan = self::isDraftLoanProductType((string) ($finance->product_type ?? ''));
        $interestType = strtolower((string) ($finance->interest_type ?? 'fixed'));
        $financedAmount = (float) ($finance->financed_amount ?? 0);
        $annualRatePercent = (float) ($finance->interest_rate ?? 0);
        $tenureMonths = max(0, (int) ($finance->tenure_months ?? 0));

        if (!$isDraftLoan && $interestType === 'fixed' && $financedAmount > 0 && $tenureMonths > 0) {
            $years = $tenureMonths / 12;
            $interestAmount = $financedAmount * ($annualRatePercent / 100) * $years;
            return round($financedAmount + $interestAmount, 2);
        }

        $count = $this->computeInstallmentCount($finance);
        return round((float) $finance->installment_amount * $count, 2);
    }

    private function resolveFinanceRefundAmount(Finance $finance): float
    {
        $currentRefund = round(max((float) ($finance->refund_amount ?? 0), 0), 2);
        $derivedFromOutstanding = round(
            max((float) ($finance->balance_amount ?? 0), 0) + max((float) ($finance->total_paid_amount ?? 0), 0),
            2
        );
        $computedPayable = round(max($this->computeTotalPayableAmount($finance), 0), 2);

        if ($derivedFromOutstanding > 0) {
            return $derivedFromOutstanding;
        }

        if ($computedPayable > 0) {
            return $computedPayable;
        }

        return $currentRefund;
    }

    /**
     * @param mixed $repaymentPlan
     * @return array<int, array{installment_no:int,payment_date:string,amount:float}>
     */
    private function extractInstallmentPlanRows(mixed $repaymentPlan): array
    {
        if (!is_array($repaymentPlan)) {
            return [];
        }

        $rows = Arr::get($repaymentPlan, 'installments', []);
        if (!is_array($rows)) {
            return [];
        }

        $normalized = [];
        foreach ($rows as $index => $row) {
            if (!is_array($row)) {
                continue;
            }

            $amount = (float) ($row['amount'] ?? 0);
            $paymentDate = (string) ($row['payment_date'] ?? '');
            if ($amount <= 0 || $paymentDate === '') {
                continue;
            }

            $normalized[] = [
                'installment_no' => (int) ($row['installment_no'] ?? ($index + 1)),
                'payment_date' => Carbon::parse($paymentDate)->toDateString(),
                'amount' => round($amount, 2),
            ];
        }

        usort($normalized, static fn ($a, $b) => ($a['installment_no'] <=> $b['installment_no']));
        return $normalized;
    }

    private function computeDueCapitalAmount(Finance $finance): float
    {
        if ((int) $finance->tenure_months <= 0) {
            return 0.0;
        }

        // Capital per installment = financed / number of installments (not months),
        // so weekly / daily loans get the right figure.
        return round(((float) $finance->financed_amount) / $this->financeInstallmentCount($finance), 2);
    }

    /**
     * Business "today" (Asia/Colombo) as a start-of-day Carbon. The server runs in UTC.
     */
    private function businessToday(): Carbon
    {
        return Carbon::parse(
            Carbon::now((string) config('app.business_timezone', 'Asia/Colombo'))->toDateString()
        )->startOfDay();
    }

    private function financeInstallmentCount(Finance $finance): int
    {
        $planRows = $this->extractInstallmentPlanRows($finance->repayment_plan);

        return !empty($planRows) ? count($planRows) : $this->computeInstallmentCount($finance);
    }

    /**
     * Fixed (flat) rate leasing = every non Speed Draft loan that is not "reducing".
     */
    private function isFixedRateFinance(Finance $finance): bool
    {
        return !self::isDraftLoanProductType((string) ($finance->product_type ?? ''))
            && strtolower((string) ($finance->interest_type ?? 'fixed')) !== 'reducing';
    }

    /**
     * Fixed interest per installment = (contract total - financed amount) / installments.
     * Example: 300,000 at 47.4% for 24 months -> (584,400 - 300,000) / 24 = 11,850.
     */
    private function fixedInterestPerInstallment(Finance $finance): float
    {
        $contractTotal = $this->computeTotalPayableAmount($finance);
        $totalInterest = max($contractTotal - (float) ($finance->financed_amount ?? 0), 0);

        return round($totalInterest / max($this->financeInstallmentCount($finance), 1), 2);
    }

    /**
     * One place that splits a finance payment into interest and capital.
     * Used by storeCollection() and recalculateFinanceCollectionsState() so both give the same result.
     *
     * @return array{interest: float, interest_paid: float, principal_paid: float, new_capital: float, new_arrears: float}
     */
    private function calculateFinancePaymentSplit(
        Finance $finance,
        float $capital,
        float $periodRatePercent,
        float $payment,
        float $arrears,
        float $paidInterestInPeriod
    ): array {
        if (self::isDraftLoanProductType((string) ($finance->product_type ?? ''))) {
            return $this->speedDraftCalculator->calculateSpeedDraftMonthlyPaymentWithHistory(
                $capital,
                $periodRatePercent,
                $payment,
                $paidInterestInPeriod,
            );
        }

        if ($this->isFixedRateFinance($finance)) {
            return $this->speedDraftCalculator->calculateFixedRatePayment(
                $capital,
                $this->fixedInterestPerInstallment($finance),
                $payment,
            );
        }

        return $this->speedDraftCalculator->calculateMonthlyPayment(
            $capital,
            $periodRatePercent,
            $payment,
            $arrears,
        );
    }

    /**
     * Interest shown as "due" for the next installment.
     */
    private function financeNextDueInterest(Finance $finance, float $newCapital, float $periodRateDecimal): float
    {
        if ($this->isFixedRateFinance($finance)) {
            return $this->fixedInterestPerInstallment($finance);
        }

        return round($newCapital * $periodRateDecimal, 2);
    }

    /**
     * When a finance loan is finished.
     * - Speed Draft: capital fully paid.
     * - Fixed rate: the full contract has been collected (balance 0). Paying capital early does
     *   not settle the loan, the customer still owes the rest of the contract.
     * - Reducing: balance 0, or capital and interest arrears fully paid.
     *
     * @param array{new_capital: float, new_arrears: float} $calculation
     */
    private function isFinancePaidOff(Finance $finance, array $calculation, float $newBalance): bool
    {
        if (self::isDraftLoanProductType((string) ($finance->product_type ?? ''))) {
            return (float) $calculation['new_capital'] <= 0.0 && (float) $calculation['new_arrears'] <= 0.0;
        }

        if ($newBalance <= 0.009) {
            return true;
        }

        if ($this->isFixedRateFinance($finance)) {
            return false;
        }

        return (float) $calculation['new_capital'] <= 0.0 && (float) $calculation['new_arrears'] <= 0.0;
    }

    /**
     * Server check for a manual repayment schedule sent from the form.
     * - every row needs a valid date and an amount above 0
     * - no installment date before the loan start date
     * - schedule total must be at least the financed amount (capital must come back)
     *
     * @param array<int, array{installment_no:int,payment_date:string,amount:float}> $planRows
     * @return string|null error message, or null when the schedule is fine
     */
    private function validateFinanceSchedule(array $repaymentPlan, array $planRows, float $financedAmount, ?string $startDate): ?string
    {
        $rawRows = $repaymentPlan['installments'] ?? [];
        if (!is_array($rawRows) || count($rawRows) === 0) {
            return null;
        }

        if (count($planRows) !== count($rawRows)) {
            return 'Repayment schedule is invalid. Every installment row needs a payment date and an amount above 0.';
        }

        if ($startDate !== null && trim($startDate) !== '') {
            $start = Carbon::parse($startDate)->startOfDay();
            foreach ($planRows as $row) {
                if (Carbon::parse((string) $row['payment_date'])->startOfDay()->lt($start)) {
                    return sprintf(
                        'Installment #%d date %s is before the loan start date %s.',
                        (int) $row['installment_no'],
                        (string) $row['payment_date'],
                        $start->toDateString()
                    );
                }
            }
        }

        $scheduleTotal = round(array_sum(array_map(static fn ($row) => (float) $row['amount'], $planRows)), 2);
        if ($financedAmount > 0 && $scheduleTotal + 0.009 < round($financedAmount, 2)) {
            return sprintf(
                'Repayment schedule total (%s) is less than the financed amount (%s). The schedule must at least pay back the capital.',
                number_format($scheduleTotal, 2),
                number_format($financedAmount, 2)
            );
        }

        return null;
    }

    /**
     * Schedule arrears can never be more than what the customer still owes.
     * After the schedule end date (+ grace) the whole remaining balance is overdue.
     */
    private function capFinanceArrears(Finance $finance, float $arrears, float $balance, Carbon $asOf): float
    {
        $balance = round(max($balance, 0), 2);
        $repaymentPlan = is_array($finance->repayment_plan) ? $finance->repayment_plan : [];
        $graceDays = max(0, (int) ($repaymentPlan['grace_period_days'] ?? 0));
        $scheduleEndDate = $this->resolveFinanceScheduleEndDate($finance);

        if ($scheduleEndDate && $asOf->copy()->startOfDay()->gt((clone $scheduleEndDate)->addDays($graceDays))) {
            return $balance;
        }

        return round(min(max($arrears, 0), $balance), 2);
    }

    /**
     * First installment due date: schedule row 1, then a date staff chose, then start date + one period.
     */
    private function resolveFinanceFirstDueDate(Finance $finance): Carbon
    {
        $repaymentPlan = is_array($finance->repayment_plan) ? $finance->repayment_plan : [];
        $planRows = $this->extractInstallmentPlanRows($repaymentPlan);
        if (!empty($planRows)) {
            return Carbon::parse((string) $planRows[0]['payment_date'])->startOfDay();
        }

        foreach (['first_due_date', 'first_installment_date'] as $key) {
            $raw = trim((string) ($repaymentPlan[$key] ?? ''));
            if ($raw !== '') {
                try {
                    return Carbon::parse($raw)->startOfDay();
                } catch (\Throwable) {
                    // ignore invalid value and fall back
                }
            }
        }

        $startDate = $finance->start_date
            ? Carbon::parse((string) $finance->start_date)->startOfDay()
            : $this->businessToday();
        $isSpeedDraft = self::isDraftLoanProductType((string) ($finance->product_type ?? ''));

        return $this->computeNextDueDate($startDate, $isSpeedDraft ? 'monthly' : (string) $finance->installment_frequency);
    }

    /**
     * Due date that was open right after the given payment (leasing without a manual schedule).
     * Rule used since the start: next due = payment date + one period, never after the schedule end.
     * With no payment yet it is the first due date.
     */
    private function resolveFinanceRollingDueDate(Finance $finance, ?FinanceCollection $latest): Carbon
    {
        if (!$latest || empty($latest->payment_date)) {
            return $this->resolveFinanceFirstDueDate($finance);
        }

        $dueDate = $this->computeNextDueDate(
            Carbon::parse((string) $latest->payment_date)->startOfDay(),
            (string) $finance->installment_frequency
        );

        $scheduleEndDate = $this->resolveFinanceScheduleEndDate($finance);
        if ($scheduleEndDate && $dueDate->gt($scheduleEndDate)) {
            return $scheduleEndDate->copy();
        }

        return $dueDate;
    }

    /**
     * Leasing arrears as of a date (owner decision 2026-12-03): follow the CONTRACT schedule.
     *
     * arrears = every installment whose contract due date (+ grace days) has passed
     *         - everything paid up to that date
     * kept between 0 and the balance still owed (paid ahead = 0). After the last due date
     * (+ grace) the whole balance is overdue.
     *
     * Before this, due dates were counted from "last payment date + one period", so a late or
     * small payment moved the due date and the missed months were lost from arrears.
     *
     * @return array{arrears: float, next_due_date: ?string, accrued_count: int, accrued_items: list<array{due_date: string, amount: float}>, opening_arrears: float, last_payment_date: ?string, schedule_credit: float, whole_balance_due: bool, schedule_end_date: ?string, grace_days: int, paid_total: float, due_total: float}
     */
    private function computeFinanceArrearsAsOf(Finance $finance, Carbon $asOf): array
    {
        $state = $this->financeContractArrears($finance, $asOf);

        $lastPaymentDate = FinanceCollection::query()
            ->where('finance_id', $finance->id)
            ->whereDate('payment_date', '<=', $asOf->toDateString())
            ->where('payment_amount', '>', 0)
            ->max('payment_date');

        return [
            'arrears' => $state['arrears'],
            'next_due_date' => $state['next_due_date'],
            'accrued_count' => count($state['due_items']),
            'accrued_items' => $state['due_items'],
            'opening_arrears' => 0.0,
            'last_payment_date' => $lastPaymentDate ? Carbon::parse((string) $lastPaymentDate)->toDateString() : null,
            'schedule_credit' => 0.0,
            'whole_balance_due' => $state['whole_balance_due'],
            'schedule_end_date' => $state['schedule_end_date'],
            'grace_days' => $state['grace_days'],
            'paid_total' => $state['paid_total'],
            'due_total' => $state['due_total'],
        ];
    }

    /**
     * Contract installment schedule of a leasing loan: the manual plan rows if there are any,
     * otherwise one installment per period from the first due date (start date + one period).
     *
     * @return list<array{due_date: Carbon, amount: float}>
     */
    private function financeContractSchedule(Finance $finance): array
    {
        $repaymentPlan = is_array($finance->repayment_plan) ? $finance->repayment_plan : [];
        $planRows = $this->extractInstallmentPlanRows($repaymentPlan);
        if (!empty($planRows)) {
            return array_map(static fn (array $row): array => [
                'due_date' => Carbon::parse((string) $row['payment_date'])->startOfDay(),
                'amount' => round((float) ($row['amount'] ?? 0), 2),
            ], $planRows);
        }

        $amount = round(max((float) ($finance->installment_amount ?? 0), 0), 2);
        if ($amount <= 0) {
            return [];
        }

        $first = $this->resolveFinanceFirstDueDate($finance);
        $frequency = strtolower((string) $finance->installment_frequency);
        $rows = [];
        for ($i = 0, $count = $this->computeInstallmentCount($finance); $i < $count; $i++) {
            // Counted from the first due date each time, so a 31st never drifts to the 28th for good.
            $rows[] = [
                'due_date' => match ($frequency) {
                    'daily' => $first->copy()->addDays($i),
                    'weekly' => $first->copy()->addWeeks($i),
                    'quarterly' => $first->copy()->addMonthsNoOverflow(3 * $i),
                    'yearly' => $first->copy()->addYears($i),
                    default => $first->copy()->addMonthsNoOverflow($i),
                },
                'amount' => $amount,
            ];
        }

        return $rows;
    }

    /**
     * Contract-schedule arrears (see computeFinanceArrearsAsOf). One source of truth for the loan,
     * each payment row ("arrears after this payment") and the Payment History pop-up.
     *
     * @param float|null $paid    total paid to count (default: all payments dated on or before $asOf)
     * @param float|null $balance balance owed at that point (default: the loan's current balance)
     * @return array{arrears: float, due_total: float, paid_total: float, due_items: list<array{due_date: string, amount: float}>, next_due_date: ?string, whole_balance_due: bool, schedule_end_date: ?string, grace_days: int}
     */
    private function financeContractArrears(Finance $finance, Carbon $asOf, ?float $paid = null, ?float $balance = null): array
    {
        $asOf = $asOf->copy()->startOfDay();
        $repaymentPlan = is_array($finance->repayment_plan) ? $finance->repayment_plan : [];
        $graceDays = max(0, (int) ($repaymentPlan['grace_period_days'] ?? 0));
        $scheduleEndDate = $this->resolveFinanceScheduleEndDate($finance);

        if ($paid === null) {
            $paid = (float) FinanceCollection::query()
                ->where('finance_id', $finance->id)
                ->whereDate('payment_date', '<=', $asOf->toDateString())
                ->selectRaw('COALESCE(SUM(GREATEST(payment_amount - COALESCE(refund_amount, 0), 0)), 0) AS paid')
                ->value('paid');
        }
        $paid = round(max($paid, 0), 2);
        $balance = round(max($balance ?? (float) ($finance->balance_amount ?? 0), 0), 2);

        $dueTotal = 0.0;
        $dueItems = [];
        $nextDueDate = null;
        $schedule = $this->financeContractSchedule($finance);
        foreach ($schedule as $row) {
            if ($asOf->gt((clone $row['due_date'])->addDays($graceDays))) {
                $dueTotal = round($dueTotal + $row['amount'], 2);
                $dueItems[] = ['due_date' => $row['due_date']->toDateString(), 'amount' => $row['amount']];
            } elseif ($nextDueDate === null) {
                $nextDueDate = $row['due_date']->toDateString();
            }
        }
        if ($nextDueDate === null && !empty($schedule)) {
            $nextDueDate = $schedule[count($schedule) - 1]['due_date']->toDateString();
        }

        return [
            'arrears' => $this->capFinanceArrears($finance, round($dueTotal - $paid, 2), $balance, $asOf),
            'due_total' => $dueTotal,
            'paid_total' => $paid,
            'due_items' => $dueItems,
            'next_due_date' => $nextDueDate,
            'whole_balance_due' => $scheduleEndDate !== null && $asOf->gt((clone $scheduleEndDate)->addDays($graceDays)),
            'schedule_end_date' => $scheduleEndDate?->toDateString(),
            'grace_days' => $graceDays,
        ];
    }

    /**
     * Leasing: write "arrears after this payment" on every payment row from the contract schedule,
     * using only the payments up to and including that row. Returns how many rows changed.
     */
    public function syncFinanceCollectionArrears(Finance $finance, bool $persist = true): int
    {
        if (self::isDraftLoanProductType((string) ($finance->product_type ?? ''))) {
            return 0;
        }

        $contractTotal = round(max((float) ($finance->refund_amount ?? 0), 0), 2);
        $paidSoFar = 0.0;
        $changed = 0;

        $rows = FinanceCollection::query()
            ->where('finance_id', $finance->id)
            ->orderBy('payment_date')
            ->orderBy('id')
            ->get();

        foreach ($rows as $row) {
            $paidSoFar = round($paidSoFar + max((float) $row->payment_amount - (float) ($row->refund_amount ?? 0), 0), 2);
            $state = $this->financeContractArrears(
                $finance,
                Carbon::parse((string) $row->payment_date),
                $paidSoFar,
                max($contractTotal - $paidSoFar, 0)
            );

            if (abs((float) $row->arrears - $state['arrears']) > 0.004) {
                $changed++;
                if ($persist) {
                    $row->arrears = $state['arrears'];
                    $row->save();
                }
            }
        }

        return $changed;
    }

    /**
     * Where a leasing loan's current arrears come from, for the Payment History pop-up:
     * arrears left after the last payment + each installment that fell due unpaid since then.
     * Read-only. Uses computeFinanceArrearsAsOf(), the same calculation that sets the stored
     * arrears, so the rows always add up to the arrears on the loan.
     * Null for Speed Draft (its arrears are saved as "arrears added" collection rows) and for
     * loans that are not active.
     *
     * @return array<string, mixed>|null
     */
    private function buildFinanceArrearsBreakdown(Finance $finance): ?array
    {
        if (self::isDraftLoanProductType((string) ($finance->product_type ?? ''))) {
            return null;
        }

        if (in_array((string) ($finance->status ?? ''), ['settled', 'pending_approval', 'rejected'], true)) {
            return null;
        }

        $asOf = $this->businessToday();
        $state = $this->computeFinanceArrearsAsOf($finance, $asOf);

        return [
            'as_of' => $asOf->toDateString(),
            'rule' => 'contract_schedule',
            'paid_total' => $state['paid_total'],
            'due_total' => $state['due_total'],
            'arrears' => $state['arrears'],
            'opening_arrears' => $state['opening_arrears'],
            'last_payment_date' => $state['last_payment_date'],
            'schedule_credit' => $state['schedule_credit'],
            'items' => $state['accrued_items'],
            'whole_balance_due' => $state['whole_balance_due'],
            'schedule_end_date' => $state['schedule_end_date'],
            'grace_days' => $state['grace_days'],
        ];
    }

    /**
     * Rebuild one finance loan from its payment history, then bring arrears up to the business date.
     * Used by the repair command (finance:repair-ledger). Saves the changes; the caller decides
     * whether to commit or roll back the surrounding transaction.
     */
    public function rebuildFinanceLedger(Finance $finance, bool $resetWhenNoPayments = false): void
    {
        $hasCollections = FinanceCollection::query()->where('finance_id', $finance->id)->exists();
        if ($hasCollections) {
            $this->recalculateFinanceCollectionsState($finance);
            $finance->refresh();
            $this->syncFinanceCollectionArrears($finance);
        } elseif ($resetWhenNoPayments) {
            // The last payment was deleted: put the loan back to its state before any payment
            // (opening balance, total paid 0, first due date, active), then arrears up to today.
            $this->recalculateFinanceCollectionsState($finance);
            $finance->refresh();
        }

        $this->applyAutomaticFinanceArrearsAccrual($finance);
    }

    /**
     * Extra charges that staff added to this loan's balance (Accounting → Loan extra charges,
     * "apply to loan balance"). They raise balance_amount and refund_amount, so a rebuild from
     * the opening balance must add them back, or they are lost.
     */
    private function financeExtraChargesOnBalance(Finance $finance): float
    {
        if (!Schema::hasTable('accounting_loan_extra_charges')) {
            return 0.0;
        }

        return round((float) DB::table('accounting_loan_extra_charges')
            ->where('product_type', 'finance')
            ->where('source_loan_id', $finance->id)
            ->where('apply_to_loan_balance', true)
            ->sum(DB::raw('COALESCE(extra_charges, amount)')), 2);
    }

    /**
     * Bring one loan's arrears, due date and contract total up to the given business date.
     * Used by the night job (finance:recalculate-arrears). Saves the changes; the caller decides
     * whether to commit or roll back the surrounding transaction.
     */
    /**
     * Read-only: the leasing arrears the contract schedule gives on a date (nothing is saved).
     * Used by the Arrears checker (App\Services\Arrears\ArrearsChecker).
     *
     * @return array<string, mixed> see computeFinanceArrearsAsOf
     */
    public function contractArrearsCheck(Finance $finance, Carbon $asOf): array
    {
        return $this->computeFinanceArrearsAsOf($finance, $asOf->copy()->startOfDay());
    }

    public function refreshFinanceArrears(Finance $finance, ?Carbon $asOfDate = null): void
    {
        $this->applyAutomaticFinanceArrearsAccrual($finance, $asOfDate);
    }

    private function applyAutomaticFinanceArrearsAccrual(Finance $finance, ?Carbon $asOfDate = null): void
    {
        if (self::isDraftLoanProductType((string) ($finance->product_type ?? ''))) {
            return;
        }

        if (in_array((string) ($finance->status ?? ''), ['settled', 'pending_approval', 'rejected'], true)) {
            return;
        }

        $asOf = $asOfDate ? $asOfDate->copy()->startOfDay() : $this->businessToday();
        $updated = false;

        $refundAmount = $this->resolveFinanceRefundAmount($finance);
        $currentRefundAmount = round(max((float) ($finance->refund_amount ?? 0), 0), 2);
        if (abs($refundAmount - $currentRefundAmount) > 0.009) {
            $finance->forceFill([
                'refund_amount' => number_format($refundAmount, 2, '.', ''),
            ]);
            $updated = true;
        }

        // Worked out from the payment history every time (not added on top of the stored value),
        // so opening the list or a loan many times never adds the same installment twice.
        $state = $this->computeFinanceArrearsAsOf($finance, $asOf);
        $newArrears = number_format((float) $state['arrears'], 2, '.', '');
        $newDueDate = $state['next_due_date'];

        $currentDueDate = $finance->due_date ? Carbon::parse((string) $finance->due_date)->toDateString() : null;
        $currentNextCollection = $finance->next_collection_date ? Carbon::parse((string) $finance->next_collection_date)->toDateString() : null;

        if (
            abs((float) ($finance->arrears ?? 0) - (float) $newArrears) > 0.009
            || $currentDueDate !== $newDueDate
            || $currentNextCollection !== $newDueDate
        ) {
            $finance->forceFill([
                'arrears' => $newArrears,
                'due_date' => $newDueDate,
                'next_collection_date' => $newDueDate,
            ]);
            $updated = true;
        }

        if ($updated) {
            $finance->save();
        }
    }

    private function resolveFinanceScheduleEndDate(Finance $finance): ?Carbon
    {
        $explicitEnd = trim((string) ($finance->finance_end_date ?? ''));
        if ($explicitEnd !== '') {
            try {
                return Carbon::parse($explicitEnd)->startOfDay();
            } catch (\Throwable) {
                // fall through to computed end date
            }
        }

        $startDateRaw = trim((string) ($finance->start_date ?? ''));
        $tenureMonths = (int) ($finance->tenure_months ?? 0);
        if ($startDateRaw === '' || $tenureMonths <= 0) {
            return null;
        }

        try {
            return Carbon::parse($startDateRaw)->startOfDay()->addMonthsNoOverflow($tenureMonths);
        } catch (\Throwable) {
            return null;
        }
    }

    public function collections(Request $request, int $id): JsonResponse
    {
        $finance = $this->resolveFinanceOrFail($request, $id);

        $collections = FinanceCollection::where('finance_id', $finance->id)
            ->orderByDesc('payment_date')
            ->orderByDesc('id')
            ->get();

        return response()->json([
            'data' => $collections,
        ]);
    }

    /**
     * Speed Draft interest already paid (or already added as arrears) in the payment's calendar month.
     * Returns SPEED_DRAFT_INTEREST_ALREADY_CHARGED when this month's interest was added as arrears.
     */
    private function speedDraftPaidInterestInPeriod(Finance $finance, Carbon $paymentDate): float
    {
        $periodStart = (clone $paymentDate)->startOfMonth()->toDateString();
        $periodEnd = (clone $paymentDate)->endOfMonth()->toDateString();

        $paid = round((float) FinanceCollection::query()
            ->where('finance_id', $finance->id)
            ->whereBetween('payment_date', [$periodStart, $periodEnd])
            ->sum('interest_paid'), 2);

        // This month's interest was already added to the draft value as arrears, so it is not
        // charged again: the payment goes fully to the draft value (clearing arrears first).
        $arrearsAddedThisMonth = FinanceCollection::query()
            ->where('finance_id', $finance->id)
            ->whereBetween('payment_date', [$periodStart, $paymentDate->toDateString()])
            ->where('reference_no', 'like', 'AUTO-ARREARS-%')
            ->exists();

        return $arrearsAddedThisMonth ? self::SPEED_DRAFT_INTEREST_ALREADY_CHARGED : $paid;
    }

    /**
     * Early settlement figures for a finance loan on a date (read-only).
     *
     * payoff_amount       = what clears the loan today with no deduction
     * capital_outstanding = capital still owed (must always be paid in full)
     * max_rebate          = all interest still owed in the payoff (the most that can be deducted;
     *                       same rule as microfinance early settlement, owner decision 2026-12-11)
     * suggested_rebate    = interest of the installments that are not due yet (unearned interest)
     *
     * Fixed rate leasing: payoff = balance (includes all future interest).
     *   interest still owed = balance − capital − extra charges on the balance.
     *   suggested = installments due after the date × fixed interest per installment (capped at max).
     * Reducing leasing: payoff = balance; suggested = interest still owed − one period's interest.
     * Speed Draft: payoff = draft value + this month's interest not charged yet; that interest is
     *   both the maximum and the suggestion (future months are never charged in advance).
     *
     * @return array<string, mixed>
     */
    private function financeSettlementQuote(Finance $finance, Carbon $date): array
    {
        $date = $date->copy()->startOfDay();
        $isSpeedDraft = self::isDraftLoanProductType((string) ($finance->product_type ?? ''));

        $latest = FinanceCollection::where('finance_id', $finance->id)
            ->orderByDesc('payment_date')
            ->orderByDesc('id')
            ->first();
        $capital = round(max($latest ? (float) $latest->remaining_capital : (float) $finance->financed_amount, 0), 2);

        $installmentsPerYear = $isSpeedDraft
            ? 12
            : match (strtolower((string) $finance->installment_frequency)) {
                'daily' => 365,
                'weekly' => 52,
                'quarterly' => 4,
                'yearly' => 1,
                default => 12,
            };
        $periodRatePercent = $installmentsPerYear > 0
            ? ((float) $finance->interest_rate) / $installmentsPerYear
            : (float) $finance->interest_rate;

        $futureInstallments = 0;
        $interestPerInstallment = 0.0;
        $extraCharges = 0.0;

        if ($isSpeedDraft) {
            $paidThisMonth = $this->speedDraftPaidInterestInPeriod($finance, $date);
            $periodInterest = round($capital * ($periodRatePercent / 100), 2);
            $interestDue = round(max($periodInterest - $paidThisMonth, 0), 2);
            $payoff = round($capital + $interestDue, 2);
            $maxRebate = $interestDue;
            $suggested = $interestDue;
            $model = 'speed_draft';
        } else {
            $payoff = round(max((float) $finance->balance_amount, 0), 2);
            $extraCharges = $this->financeExtraChargesOnBalance($finance);
            $maxRebate = round(max($payoff - $capital - $extraCharges, 0), 2);

            if ($this->isFixedRateFinance($finance)) {
                $interestPerInstallment = $this->fixedInterestPerInstallment($finance);
                foreach ($this->financeContractSchedule($finance) as $row) {
                    if ($row['due_date']->gt($date)) {
                        $futureInstallments++;
                    }
                }
                $suggested = round(min($futureInstallments * $interestPerInstallment, $maxRebate), 2);
                $model = 'fixed_rate';
            } else {
                $suggested = round(max($maxRebate - round($capital * ($periodRatePercent / 100), 2), 0), 2);
                $model = 'reducing';
            }
        }

        return [
            'model' => $model,
            'date' => $date->toDateString(),
            'payoff_amount' => $payoff,
            'capital_outstanding' => $capital,
            'extra_charges' => $extraCharges,
            'max_rebate' => $maxRebate,
            'suggested_rebate' => $suggested,
            'future_installments' => $futureInstallments,
            'interest_per_installment' => $interestPerInstallment,
            'arrears' => round(max((float) ($finance->arrears ?? 0), 0), 2),
            'total_paid_amount' => round((float) ($finance->total_paid_amount ?? 0), 2),
        ];
    }

    /**
     * Early settlement row: the split already saw cash + deduction (so the loan clears). Take the
     * deduction off the interest paid. Speed Draft: everything that cleared the loan (this month's
     * interest + the draft value) counts toward the balance, not as an over-payment.
     *
     * @return array{0: float, 1: float, 2: array}
     */
    private function applyFinanceSettlementSplit(bool $isSpeedDraft, float $payment, float $paidToward, float $overPayment, array $calculation, float $rebate): array
    {
        if ($isSpeedDraft) {
            $paidToward = round((float) $calculation['interest_paid'] + (float) $calculation['principal_paid'], 2);
            $overPayment = round(max($payment - $paidToward, 0), 2);
        }
        $calculation['interest_paid'] = round(max((float) $calculation['interest_paid'] - $rebate, 0), 2);

        return [$paidToward, $overPayment, $calculation];
    }

    /**
     * Interest deduction on early settlement gives up company income, so only top management may
     * do it (same people as microfinance early settlement).
     */
    private function canGiveFinanceSettlementDiscount(?User $user): bool
    {
        if (!$user) {
            return false;
        }
        if ($this->isAdminUser($user)) {
            return true;
        }
        foreach (['owner', 'ceo', 'managing director', 'regional manager', 'business owner', 'director', 'senior management'] as $keyword) {
            if ($this->userMatchesRoleKeyword($user, $keyword)) {
                return true;
            }
        }

        return false;
    }

    public function settlementQuote(Request $request, int $id): JsonResponse
    {
        $validated = $request->validate([
            'date' => ['nullable', 'date'],
        ]);

        $finance = $this->resolveFinanceOrFail($request, $id);
        if ((string) ($finance->status ?? '') !== 'active') {
            return response()->json([
                'message' => 'Early settlement is only for active finance loans. This loan is ' . ((string) ($finance->status ?? 'unknown')) . '.',
            ], 422);
        }

        $businessToday = $this->businessToday();
        $date = !empty($validated['date']) ? Carbon::parse((string) $validated['date'])->startOfDay() : $businessToday;
        if ($date->gt($businessToday)) {
            return response()->json([
                'message' => 'Settlement date cannot be in the future (today is ' . $businessToday->toDateString() . ').',
            ], 422);
        }

        $this->applyAutomaticFinanceArrearsAccrual($finance);
        $user = $request->user();

        return response()->json([
            'quote' => $this->financeSettlementQuote($finance, $date),
            'can_give_discount' => $this->canGiveFinanceSettlementDiscount($user instanceof User ? $user : null),
        ]);
    }

    public function storeCollection(Request $request, int $id): JsonResponse
    {
        $validated = $request->validate([
            'payment_date' => ['required', 'date'],
            'payment_amount' => ['required', 'numeric', 'min:0'],
            // "Past data": staff entering old payment history. Only then may the amount be 0,
            // which records "customer did not pay" on that date (arrears grow, nothing collected).
            'is_past_data' => ['nullable', 'boolean'],
            // Early settlement: pay off the whole loan now, optionally with an interest deduction.
            'early_settlement' => ['nullable', 'boolean'],
            'interest_rebate' => ['nullable', 'numeric', 'min:0'],
            'pay_type' => ['nullable', 'in:cash,bank_transfer,cheque,card,online'],
            'reference_no' => ['nullable', 'string', 'max:100'],
            'cheque_no' => ['nullable', 'required_if:pay_type,cheque', 'string', 'max:100'],
            'cheque_date' => ['nullable', 'required_if:pay_type,cheque', 'date'],
            'cheque_bank' => ['nullable', 'required_if:pay_type,cheque', 'string', 'max:120'],
        ]);

        $isPastData = (bool) ($validated['is_past_data'] ?? false);
        $isNotPaid = round((float) $validated['payment_amount'], 2) <= 0.0;
        if ($isNotPaid && !$isPastData) {
            return response()->json([
                'message' => 'Enter a payment amount greater than 0. To record an old date when the customer did not pay, tick "Past data" and enter 0.',
            ], 422);
        }

        $businessToday = $this->businessToday();
        $paymentDay = Carbon::parse((string) $validated['payment_date'])->startOfDay();
        if ($paymentDay->gt($businessToday)) {
            return response()->json([
                'message' => 'Payment date cannot be in the future (today is ' . $businessToday->toDateString() . ').',
            ], 422);
        }
        if ($isPastData && !$paymentDay->lt($businessToday)) {
            return response()->json([
                'message' => 'Past data must have a date before today (' . $businessToday->toDateString() . '). For today\'s payment, untick "Past data".',
            ], 422);
        }

        $finance = $this->resolveFinanceOrFail($request, $id);

        if ((string) ($finance->status ?? '') !== 'active') {
            return response()->json([
                'message' => 'Payments can be added only to active finance loans. This loan is ' . ((string) ($finance->status ?? 'unknown')) . '.',
            ], 422);
        }

        $this->applyAutomaticFinanceArrearsAccrual($finance);
        $user = $request->user();

        $latest = FinanceCollection::where('finance_id', $finance->id)
            ->orderByDesc('payment_date')
            ->orderByDesc('id')
            ->first();
        $previousPaymentDate = $latest && !empty($latest->payment_date)
            ? Carbon::parse((string) $latest->payment_date)
            : null;

        // Past data is calculated on top of the last history row, so it must be entered oldest first.
        // A row dated before the last row would be split from the wrong capital and arrears.
        if ($isPastData && $previousPaymentDate && $paymentDay->lt($previousPaymentDate->copy()->startOfDay())) {
            return response()->json([
                'message' => 'Past data must be entered oldest first. The last history row is dated '
                    . $previousPaymentDate->toDateString() . ', so the date must be on or after it.',
            ], 422);
        }

        $previousScheduleCredit = max(0.0, round((float) data_get($latest?->meta, 'schedule_credit', 0), 2));

        $isSpeedDraft = self::isDraftLoanProductType((string) ($finance->product_type ?? ''));
        $currentCapital = $latest ? (float) $latest->remaining_capital : (float) $finance->financed_amount;
        $currentArrears = $latest ? (float) $latest->arrears : 0.0;
        $paymentAmount = (float) $validated['payment_amount'];
        $paymentDate = Carbon::parse((string) $validated['payment_date']);
        $installmentsPerYear = $isSpeedDraft
            ? 12
            : match (strtolower((string) $finance->installment_frequency)) {
                'daily' => 365,
                'weekly' => 52,
                'quarterly' => 4,
                'yearly' => 1,
                default => 12,
            };
        $periodRatePercent = $installmentsPerYear > 0
            ? ((float) $finance->interest_rate) / $installmentsPerYear
            : (float) $finance->interest_rate;

        $paidInterestInPeriod = $isSpeedDraft ? $this->speedDraftPaidInterestInPeriod($finance, $paymentDate) : 0.0;

        // Early settlement: the customer pays the whole loan now. Staff may deduct interest
        // (interest_rebate). Cash + deduction must clear the full settlement amount.
        $isEarlySettlement = (bool) ($validated['early_settlement'] ?? false);
        $interestRebate = $isEarlySettlement ? round(max((float) ($validated['interest_rebate'] ?? 0), 0), 2) : 0.0;
        $settlementQuote = null;
        if ($isEarlySettlement) {
            if ($isPastData || $isNotPaid) {
                return response()->json([
                    'message' => 'Early settlement needs a real payment. Untick "Past data" and enter the settlement amount.',
                ], 422);
            }

            $settlementQuote = $this->financeSettlementQuote($finance, $paymentDate);
            if ($settlementQuote['payoff_amount'] <= 0) {
                return response()->json(['message' => 'This finance loan has nothing left to settle.'], 422);
            }
            if ($interestRebate > $settlementQuote['max_rebate'] + 0.005) {
                return response()->json([
                    'message' => 'Interest deduction cannot be more than ' . number_format($settlementQuote['max_rebate'], 2) . ' (interest still owed on this loan).',
                ], 422);
            }
            if ($interestRebate > 0 && !$this->canGiveFinanceSettlementDiscount($user instanceof User ? $user : null)) {
                return response()->json([
                    'message' => 'Only top management can give an interest deduction. Settle with deduction 0, or ask top management.',
                ], 403);
            }

            $needed = round($settlementQuote['payoff_amount'] - $interestRebate, 2);
            if (round($paymentAmount, 2) + 0.005 < $needed) {
                return response()->json([
                    'message' => 'Early settlement needs ' . number_format($needed, 2) . ' (settlement '
                        . number_format($settlementQuote['payoff_amount'], 2) . ' − deduction '
                        . number_format($interestRebate, 2) . ').',
                ], 422);
            }
        }
        $cashAmount = round($paymentAmount, 2);
        // All calculations below see cash + deduction, so the loan clears; only the cash is "paid".
        $paymentAmount = round($cashAmount + $interestRebate, 2);

        $openingOutstanding = (float) $finance->balance_amount;
        if ($openingOutstanding <= 0) {
            if (!$isSpeedDraft && (float) $finance->total_paid_amount > 0) {
                return response()->json([
                    'message' => 'This finance loan is already fully paid. No balance is left to collect.',
                ], 422);
            }

            $openingOutstanding = $isSpeedDraft
                ? round((float) $finance->financed_amount, 2)
                : $this->computeTotalPayableAmount($finance);
        }

        $paidTowardOutstanding = round(min($paymentAmount, $openingOutstanding), 2);
        $txnOverPayment = round(max($paymentAmount - $paidTowardOutstanding, 0), 2);

        // Fixed rate: only the part that pays the contract is split (any extra is recorded as refund).
        $calculation = $this->calculateFinancePaymentSplit(
            $finance,
            $currentCapital,
            $periodRatePercent,
            $this->isFixedRateFinance($finance) ? $paidTowardOutstanding : $paymentAmount,
            $currentArrears,
            $paidInterestInPeriod,
        );
        if ($isEarlySettlement) {
            [$paidTowardOutstanding, $txnOverPayment, $calculation] = $this->applyFinanceSettlementSplit(
                $isSpeedDraft,
                $paymentAmount,
                $paidTowardOutstanding,
                $txnOverPayment,
                $calculation,
                $interestRebate,
            );
        }

        // Only cash counts as paid; the interest deduction is not money received.
        $newTotalPaid = round((float) $finance->total_paid_amount + $paidTowardOutstanding - $interestRebate, 2);
        $newBalance = $isSpeedDraft
            ? round((float) $calculation['new_capital'], 2)
            : round(max($openingOutstanding - $paidTowardOutstanding, 0), 2);
        $contractRefundTotal = $this->resolveFinanceRefundAmount($finance);

        $planRows = $this->extractInstallmentPlanRows($finance->repayment_plan);
        $usesScheduleCredit = !$isSpeedDraft && !empty($planRows);
        $planState = is_array($finance->repayment_plan) ? $finance->repayment_plan : [];
        $currentInstallmentIndex = max(0, (int) ($planState['next_installment_index'] ?? 0));
        $currentPlanRow = $planRows[$currentInstallmentIndex] ?? null;
        $currentDueAmount = $currentPlanRow
            ? round((float) ($currentPlanRow['amount'] ?? $finance->installment_amount), 2)
            : round((float) $finance->due_amount > 0 ? (float) $finance->due_amount : (float) $finance->installment_amount, 2);
        $graceDays = max(0, (int) ($planState['grace_period_days'] ?? 0));
        // Leasing without a manual schedule: start from the due date that was open after the last
        // payment (not the stored due_date, which the daily arrears check has already moved on),
        // otherwise installments already overdue would be lost from arrears.
        $currentDueDate = $currentPlanRow && !empty($currentPlanRow['payment_date'])
            ? Carbon::parse((string) $currentPlanRow['payment_date'])
            : ($isSpeedDraft
                ? ($finance->due_date ? Carbon::parse((string) $finance->due_date) : $paymentDate)
                : $this->resolveFinanceRollingDueDate($finance, $latest));
        $nextDueBaseDate = $isSpeedDraft ? $paymentDate : $currentDueDate;
        $nextDueDate = $isSpeedDraft
            ? $this->computeNextDueDate($nextDueBaseDate, 'monthly')
            : $this->computeNextDueDate($nextDueBaseDate, (string) $finance->installment_frequency);
        $periodRateDecimal = $periodRatePercent / 100;
        $nextDueInterest = $this->financeNextDueInterest($finance, (float) $calculation['new_capital'], $periodRateDecimal);
        $dueCapitalAmount = $isSpeedDraft ? 0.0 : $this->computeDueCapitalAmount($finance);
        $graceEndDate = (clone $currentDueDate)->addDays($graceDays);
        $isPastGrace = $paymentDate->gt($graceEndDate);
        $accruedScheduleAmount = 0.0;
        if (!$isSpeedDraft) {
            if (!empty($planRows)) {
                $scanIndex = $currentInstallmentIndex;
                while (isset($planRows[$scanIndex])) {
                    $scanRow = $planRows[$scanIndex];
                    $scanDueDate = Carbon::parse((string) $scanRow['payment_date']);
                    $scanGraceEnd = (clone $scanDueDate)->addDays($graceDays);
                    if ($previousPaymentDate && $previousPaymentDate->gt($scanGraceEnd)) {
                        $scanIndex++;
                        continue;
                    }
                    if (!$paymentDate->gt($scanGraceEnd)) {
                        break;
                    }

                    $accruedScheduleAmount = round($accruedScheduleAmount + (float) ($scanRow['amount'] ?? 0), 2);
                    $scanIndex++;
                }
            } elseif ($isPastGrace) {
                $scanDueDate = clone $currentDueDate;
                $safeDueAmount = max($currentDueAmount, 0.0);
                while ($safeDueAmount > 0 && $paymentDate->gt((clone $scanDueDate)->addDays($graceDays))) {
                    $scanGraceEnd = (clone $scanDueDate)->addDays($graceDays);
                    if ($previousPaymentDate && $previousPaymentDate->gt($scanGraceEnd)) {
                        $scanDueDate = $this->computeNextDueDate($scanDueDate, (string) $finance->installment_frequency);
                        continue;
                    }

                    $accruedScheduleAmount = round($accruedScheduleAmount + $safeDueAmount, 2);
                    $scanDueDate = $this->computeNextDueDate($scanDueDate, (string) $finance->installment_frequency);
                }
            }
        }

        $effectivePreviousScheduleCredit = $usesScheduleCredit ? $previousScheduleCredit : 0.0;
        // What the customer was behind by on the payment date, before this payment (shown on the receipt).
        $arrearsBeforePayment = $isSpeedDraft
            ? round(max($currentArrears, 0), 2)
            : $this->capFinanceArrears(
                $finance,
                round(($currentArrears + $accruedScheduleAmount) - $effectivePreviousScheduleCredit, 2),
                $openingOutstanding,
                $paymentDate
            );
        $scheduleRawOutstanding = round(($currentArrears + $accruedScheduleAmount) - $effectivePreviousScheduleCredit - $paymentAmount, 2);
        $scheduleArrears = ($isSpeedDraft)
            ? 0.0
            : round(max($scheduleRawOutstanding, 0), 2);
        $scheduleCredit = (!$usesScheduleCredit)
            ? 0.0
            : (($isSpeedDraft)
            ? 0.0
            : round(max(-$scheduleRawOutstanding, 0), 2));
        // Speed Draft: arrears = unpaid interest added to the draft value; capital paid reduces it.
        $finalArrears = $isSpeedDraft
            ? $this->speedDraftArrearsAfterChange($currentArrears, $currentCapital, (float) $calculation['new_capital'])
            : $this->capFinanceArrears($finance, $scheduleArrears, $newBalance, $paymentDate);

        $updatedInstallmentIndex = $currentInstallmentIndex;
        $nextPlanRow = null;
        $currentPlanDueDate = clone $currentDueDate;
        $standardDueDateAfterCoverage = clone $currentDueDate;

        $scheduleCoverageBudget = $usesScheduleCredit
            ? round(max(($paymentAmount + $previousScheduleCredit) - max($currentArrears, 0), 0), 2)
            : 0.0;

        if ($isSpeedDraft) {
            $scheduleCoverageBudget = 0.0;
        }

        $fallbackNextDueDateFromPayment = (!$isSpeedDraft && empty($planRows))
            ? $this->computeNextDueDate($paymentDate, (string) $finance->installment_frequency)
            : null;

        $scheduleEndDate = $this->resolveFinanceScheduleEndDate($finance);
        if ($fallbackNextDueDateFromPayment && $scheduleEndDate && $fallbackNextDueDateFromPayment->gt($scheduleEndDate)) {
            $fallbackNextDueDateFromPayment = $scheduleEndDate->copy();
        }

        $scheduleCoverageBudget = $isSpeedDraft
            ? 0.0
            : $scheduleCoverageBudget;

        if (!$isSpeedDraft && !empty($planRows)) {
            $scanIndex = $currentInstallmentIndex;
            while (isset($planRows[$scanIndex])) {
                $scanDueAmount = round((float) ($planRows[$scanIndex]['amount'] ?? 0), 2);
                if ($scanDueAmount <= 0 || $scheduleCoverageBudget + 0.0001 < $scanDueAmount) {
                    break;
                }

                $scheduleCoverageBudget = round($scheduleCoverageBudget - $scanDueAmount, 2);
                $scanIndex++;
            }

            $updatedInstallmentIndex = $scanIndex;
            $nextPlanRow = $planRows[$updatedInstallmentIndex] ?? null;
        } elseif (!$isSpeedDraft) {
            $safeDueAmount = max($currentDueAmount, 0.0);
            if ($safeDueAmount > 0) {
                while ($scheduleCoverageBudget + 0.0001 >= $safeDueAmount) {
                    $scheduleCoverageBudget = round($scheduleCoverageBudget - $safeDueAmount, 2);
                    $standardDueDateAfterCoverage = $this->computeNextDueDate($standardDueDateAfterCoverage, (string) $finance->installment_frequency);
                }
            }
        }

        $collection = DB::transaction(function () use ($finance, $validated, $paymentAmount, $cashAmount, $interestRebate, $isEarlySettlement, $settlementQuote, $txnOverPayment, $calculation, $currentCapital, $currentArrears, $previousScheduleCredit, $effectivePreviousScheduleCredit, $scheduleCredit, $user, $newTotalPaid, $newBalance, $contractRefundTotal, $nextDueDate, $nextDueInterest, $dueCapitalAmount, $periodRatePercent, $planState, $planRows, $updatedInstallmentIndex, $nextPlanRow, $currentPlanRow, $currentDueAmount, $currentPlanDueDate, $standardDueDateAfterCoverage, $fallbackNextDueDateFromPayment, $finalArrears, $isSpeedDraft, $paidInterestInPeriod, $arrearsBeforePayment, $isPastData, $isNotPaid) {
            /** @var \App\Models\FinanceCollection $created */
            $created = FinanceCollection::create([
                'finance_id' => $finance->id,
                'branch_id' => $finance->branch_id ?? $user?->branch_id,
                'collector_id' => $user?->id,
                'payment_date' => $validated['payment_date'],
                'payment_amount' => $cashAmount,
                'refund_amount' => $txnOverPayment,
                'pay_type' => (string) ($validated['pay_type'] ?? 'cash'),
                'reference_no' => $validated['reference_no'] ?? null,
                'cheque_no' => $validated['cheque_no'] ?? null,
                'cheque_date' => $validated['cheque_date'] ?? null,
                'cheque_bank' => $validated['cheque_bank'] ?? null,
                'interest_charged' => $calculation['interest'],
                'interest_paid' => $calculation['interest_paid'],
                'interest_rebate' => $interestRebate,
                'principal_paid' => $calculation['principal_paid'],
                'arrears' => $finalArrears,
                'remaining_capital' => $calculation['new_capital'],
                'meta' => [
                    'model' => $isSpeedDraft ? 'speed_draft_interest_first' : 'standard_interest_first',
                    'opening_capital' => round($currentCapital, 2),
                    'opening_arrears' => round($currentArrears, 2),
                    'arrears_before_payment' => $arrearsBeforePayment,
                    'opening_schedule_credit' => round($effectivePreviousScheduleCredit, 2),
                    'schedule_credit' => $scheduleCredit,
                    'interest_rate_period' => round($periodRatePercent, 4),
                    'interest_paid_in_period_before' => $paidInterestInPeriod >= self::SPEED_DRAFT_INTEREST_ALREADY_CHARGED ? 'interest already added as arrears this month' : round($paidInterestInPeriod, 2),
                    'due_amount' => $currentDueAmount,
                    'past_data' => $isPastData,
                    'not_paid' => $isNotPaid,
                    'early_settlement' => $isEarlySettlement,
                    'settlement' => $settlementQuote ? [
                        'payoff_amount' => $settlementQuote['payoff_amount'],
                        'capital_outstanding' => $settlementQuote['capital_outstanding'],
                        'interest_remaining' => $settlementQuote['max_rebate'],
                        'suggested_rebate' => $settlementQuote['suggested_rebate'],
                        'interest_rebate' => $interestRebate,
                    ] : null,
                ],
                'created_by' => $user?->id,
            ]);

            $plan = $planState;
            if (!$isSpeedDraft && !empty($planRows)) {
                $plan['next_installment_index'] = $updatedInstallmentIndex;
            }

            if ($this->isFinancePaidOff($finance, $calculation, $newBalance)) {
                $finance->forceFill([
                    'status' => 'settled',
                    'refund_amount' => $interestRebate > 0 ? $newTotalPaid : round($contractRefundTotal, 2), // contract after the settlement deduction
                    'total_paid_amount' => $newTotalPaid,
                    'balance_amount' => 0.00,
                    'installment_amount' => $isSpeedDraft ? 0.00 : $finance->installment_amount,
                    'due_amount' => 0.00,
                    'due_capital_amount' => 0.00,
                    'due_interest_amount' => 0.00,
                    'arrears' => 0.00,
                    'due_date' => null,
                    'next_collection_date' => null,
                    'repayment_plan' => !empty($plan) ? $plan : null,
                ]);
            } else {
                $finance->forceFill([
                    'refund_amount' => round($contractRefundTotal, 2),
                    'total_paid_amount' => $newTotalPaid,
                    'balance_amount' => $newBalance,
                    'installment_amount' => $isSpeedDraft ? $nextDueInterest : $finance->installment_amount,
                    'due_amount' => $isSpeedDraft
                        ? $nextDueInterest
                        : ($nextPlanRow
                            ? round((float) ($nextPlanRow['amount'] ?? $finance->installment_amount), 2)
                            : ($currentPlanRow
                                ? round((float) ($currentPlanRow['amount'] ?? $finance->installment_amount), 2)
                                : round((float) $finance->installment_amount, 2))),
                    'due_capital_amount' => $dueCapitalAmount,
                    'due_interest_amount' => $nextDueInterest,
                    'arrears' => $finalArrears,
                    'due_date' => $isSpeedDraft
                        ? $nextDueDate->toDateString()
                        : ($nextPlanRow
                            ? Carbon::parse((string) $nextPlanRow['payment_date'])->toDateString()
                            : (!empty($planRows)
                                ? $currentPlanDueDate->toDateString()
                                : ($fallbackNextDueDateFromPayment
                                    ? $fallbackNextDueDateFromPayment->toDateString()
                                    : $standardDueDateAfterCoverage->toDateString()))),
                    'next_collection_date' => $isSpeedDraft
                        ? $nextDueDate->toDateString()
                        : ($nextPlanRow
                            ? Carbon::parse((string) $nextPlanRow['payment_date'])->toDateString()
                            : (!empty($planRows)
                                ? $currentPlanDueDate->toDateString()
                                : ($fallbackNextDueDateFromPayment
                                    ? $fallbackNextDueDateFromPayment->toDateString()
                                    : $standardDueDateAfterCoverage->toDateString()))),
                    'repayment_plan' => !empty($plan) ? $plan : null,
                ]);
            }

            $finance->save();

            if ($isSpeedDraft) {
                $draftLoan = DraftLoan::where('finance_id', $finance->id)->first();
                if ($draftLoan) {
                    $draftLoan->forceFill([
                        'status' => $finance->status,
                        'interest_amount' => round((float) ($finance->due_interest_amount ?? 0), 2),
                        'due_amount' => round((float) ($finance->due_amount ?? 0), 2),
                        'total_paid_amount' => round((float) ($finance->total_paid_amount ?? 0), 2),
                        'balance_amount' => round((float) ($finance->balance_amount ?? 0), 2),
                        'due_date' => $finance->due_date,
                        'next_collection_date' => $finance->next_collection_date,
                    ]);
                    $draftLoan->save();
                }
            }

            if (!$isSpeedDraft) {
                // Leasing: arrears follow the contract schedule (owner decision 2026-12-03).
                $this->syncFinanceCollectionArrears($finance);
                $this->applyAutomaticFinanceArrearsAccrual($finance);
                $created->refresh();
            }

            return $created;
        });

        if (!$isSpeedDraft) {
            $finalArrears = round((float) $collection->arrears, 2);
        }

        $finance->loadMissing('customer:id,first_name,last_name,phone');
        $customerPhone = trim((string) optional($finance->customer)->phone);
        // No payment message for old history entered by staff (this includes 0 "not paid" rows).
        if ($customerPhone !== '' && !$isPastData) {
            /** @var SmsGatewayService $smsService */
            $smsService = app(SmsGatewayService::class);
            $customerName = trim(
                ((string) optional($finance->customer)->first_name) . ' ' .
                ((string) optional($finance->customer)->last_name)
            ) ?: 'Customer';
            $messageContext = [
                'customer_name' => $customerName,
                'amount' => number_format((float) $cashAmount, 2, '.', ''),
                'date' => (string) $validated['payment_date'],
                'reference' => (string) ($finance->id ?? 'FIN'),
                'module' => 'Finance',
            ];
            $smsMessage = $smsService->buildCollectionMessage($messageContext);
            $smsService->send($customerPhone, $smsMessage, [
                'module' => 'Finance Collection',
                'reference' => (string) ($finance->id ?? 'FIN'),
                'customer_name' => $customerName,
                'branch_id' => (int) ($finance->branch_id ?? 0),
                'user_id' => (int) ($finance->updated_by ?? $finance->created_by ?? 0),
            ]);

            /** @var WhatsappGatewayService $whatsappService */
            $whatsappService = app(WhatsappGatewayService::class);
            $whatsappMessage = $whatsappService->buildCollectionMessage($messageContext);
            $whatsappService->send($customerPhone, $whatsappMessage);
        }

        return response()->json([
            'message' => $isNotPaid ? 'Not paid recorded. Arrears updated.' : 'Collection posted successfully',
            'collection' => $collection,
            'calculation' => [
                'interest' => $calculation['interest'],
                'interest_paid' => $calculation['interest_paid'],
                'principal_paid' => $calculation['principal_paid'],
                'profit_collected' => $calculation['interest_paid'],
                'capital_collected' => $calculation['principal_paid'],
                'new_capital' => $calculation['new_capital'],
                'arrears_before' => $arrearsBeforePayment,
                'new_arrears' => $finalArrears,
                'interest_rebate' => $interestRebate,
                'early_settlement' => $isEarlySettlement,
                'refund_amount' => $txnOverPayment,
                'total_paid_amount' => $newTotalPaid,
                'balance_amount' => $newBalance,
                'status' => (string) $finance->status,
                // Due date after this payment (receipt "Next due date"); null when the loan is settled.
                'next_due_date' => $finance->next_collection_date
                    ? Carbon::parse((string) $finance->next_collection_date)->toDateString()
                    : null,
            ],
        ], 201);
    }

    public function destroyCollection(Request $request, int $id, int $collectionId): JsonResponse
    {
        $viewer = $request->user();
        if (!$this->canDeleteFinancePayment($viewer instanceof User ? $viewer : null)) {
            return response()->json([
                'message' => 'You do not have permission to delete finance payments. Ask a branch manager or finance manager.',
            ], 403);
        }

        $finance = $this->resolveFinanceOrFail($request, $id);

        $collection = FinanceCollection::query()
            ->where('finance_id', $finance->id)
            ->whereKey($collectionId)
            ->first();

        if (!$collection) {
            return response()->json([
                'message' => 'Collection payment not found for this finance record.',
            ], 404);
        }

        DB::transaction(function () use ($finance, $collection): void {
            $collection->delete();

            /** @var Finance $lockedFinance */
            $lockedFinance = Finance::query()->whereKey($finance->id)->lockForUpdate()->firstOrFail();
            $this->rebuildFinanceLedger($lockedFinance, resetWhenNoPayments: true);
        });

        return response()->json([
            'message' => 'Collection payment deleted and loan values recovered successfully.',
        ]);
    }

    private function recalculateFinanceCollectionsState(Finance $finance): void
    {
        $isSpeedDraft = self::isDraftLoanProductType((string) ($finance->product_type ?? ''));

        $existingPlan = is_array($finance->repayment_plan) ? $finance->repayment_plan : [];
        $planRows = $this->extractInstallmentPlanRows($existingPlan);

        $this->initializeApprovalTrackingFields($finance);

        // Leasing: extra charges on the balance are part of what the customer owes. Add them back
        // to the opening balance (same as AccountingLoanExtraChargeController does when adding one).
        $extraCharges = $isSpeedDraft ? 0.0 : $this->financeExtraChargesOnBalance($finance);
        if ($extraCharges > 0) {
            $finance->forceFill([
                'balance_amount' => round((float) $finance->balance_amount + $extraCharges, 2),
                'refund_amount' => round((float) $finance->refund_amount + $extraCharges, 2),
            ]);
        }

        if (!empty($planRows)) {
            $resetPlan = is_array($finance->repayment_plan) ? $finance->repayment_plan : [];
            $resetPlan['next_installment_index'] = 0;
            $resetPlan['installments'] = $planRows;
            $resetPlan['total_planned_amount'] = round(array_sum(array_map(static fn ($row) => (float) $row['amount'], $planRows)), 2);
            $finance->repayment_plan = $resetPlan;
        }

        if (!in_array((string) $finance->status, ['pending_approval', 'rejected'], true)) {
            $finance->status = 'active';
        }

        $finance->save();

        $collections = FinanceCollection::query()
            ->where('finance_id', $finance->id)
            ->orderBy('payment_date')
            ->orderBy('id')
            ->get();

        if ($collections->isEmpty()) {
            $this->syncDraftLoanFromFinance($finance);
            return;
        }

        $installmentsPerYear = $isSpeedDraft
            ? 12
            : match (strtolower((string) $finance->installment_frequency)) {
                'daily' => 365,
                'weekly' => 52,
                'quarterly' => 4,
                'yearly' => 1,
                default => 12,
            };
        $periodRatePercent = $installmentsPerYear > 0
            ? ((float) $finance->interest_rate) / $installmentsPerYear
            : (float) $finance->interest_rate;
        $periodRateDecimal = $periodRatePercent / 100;

        $planState = is_array($finance->repayment_plan) ? $finance->repayment_plan : [];
        $usesScheduleCredit = !$isSpeedDraft && !empty($planRows);
        $contractRefundTotal = $this->resolveFinanceRefundAmount($finance);
        $currentInstallmentIndex = 0;
        $openingOutstanding = (float) $finance->balance_amount;
        $runningTotalPaid = 0.0;
        $runningBalance = (float) $finance->balance_amount;
        $runningArrears = 0.0;
        $runningCapital = (float) $finance->financed_amount;
        $previousPaymentDate = null;
        $runningScheduleCredit = 0.0;
        $runningRebate = 0.0;

        $speedDraftInterestPaidByPeriod = [];

        foreach ($collections as $entry) {
            // Early settlement row: cash + interest deduction cleared the loan (same as storeCollection).
            $entryMeta = is_array($entry->meta) ? $entry->meta : [];
            $entryRebate = round(max((float) ($entry->interest_rebate ?? 0), 0), 2);
            $entryIsSettlement = $entryRebate > 0 || (bool) ($entryMeta['early_settlement'] ?? false);
            $paymentAmount = round((float) $entry->payment_amount + $entryRebate, 2);
            $paymentDate = Carbon::parse((string) $entry->payment_date);
            $paidInterestInPeriod = 0.0;

            // Speed Draft "arrears added" row: interest on the draft value at that point is added
            // to the draft value. Recalculated here so it stays right after a payment is deleted.
            if ($isSpeedDraft && $this->isSpeedDraftArrearsRow($entry)) {
                $addedInterest = round($runningCapital * $periodRateDecimal, 2);
                $capitalAfter = round($runningCapital + $addedInterest, 2);
                $arrearsAfter = $this->speedDraftArrearsAfterChange($runningArrears, $runningCapital, $capitalAfter);
                $nextInterestAfter = round($capitalAfter * $periodRateDecimal, 2);
                $meta = is_array($entry->meta) ? $entry->meta : [];
                $nextDueAfter = (string) ($meta['next_due_date'] ?? '');

                $entry->forceFill([
                    'refund_amount' => 0,
                    'interest_charged' => $addedInterest,
                    'interest_paid' => 0,
                    'principal_paid' => 0,
                    'arrears' => $arrearsAfter,
                    'remaining_capital' => $capitalAfter,
                    'meta' => array_merge($meta, ['opening_capital' => round($runningCapital, 2)]),
                ]);
                $entry->save();

                $finance->forceFill([
                    'status' => in_array((string) $finance->status, ['pending_approval', 'rejected'], true) ? $finance->status : 'active',
                    'balance_amount' => $capitalAfter,
                    'installment_amount' => $nextInterestAfter,
                    'due_amount' => $nextInterestAfter,
                    'due_interest_amount' => $nextInterestAfter,
                    'arrears' => $arrearsAfter,
                    'due_date' => $nextDueAfter !== '' ? $nextDueAfter : $finance->due_date,
                    'next_collection_date' => $nextDueAfter !== '' ? $nextDueAfter : $finance->next_collection_date,
                ]);
                $finance->save();

                $runningCapital = $capitalAfter;
                $runningBalance = $capitalAfter;
                $openingOutstanding = $capitalAfter;
                $runningArrears = $arrearsAfter;
                $previousPaymentDate = clone $paymentDate;
                // Same rule as storeCollection: no second interest charge in this calendar month.
                $speedDraftInterestPaidByPeriod[$paymentDate->format('Y-m')] = self::SPEED_DRAFT_INTEREST_ALREADY_CHARGED;
                continue;
            }

            if ($isSpeedDraft) {
                $periodKey = $paymentDate->format('Y-m');
                $paidInterestInPeriod = round((float) ($speedDraftInterestPaidByPeriod[$periodKey] ?? 0), 2);
            }

            $paidTowardOutstanding = round(min($paymentAmount, $openingOutstanding), 2);
            $txnOverPayment = round(max($paymentAmount - $paidTowardOutstanding, 0), 2);

            $calculation = $this->calculateFinancePaymentSplit(
                $finance,
                $runningCapital,
                $periodRatePercent,
                $this->isFixedRateFinance($finance) ? $paidTowardOutstanding : $paymentAmount,
                $runningArrears,
                $paidInterestInPeriod,
            );
            if ($entryIsSettlement) {
                [$paidTowardOutstanding, $txnOverPayment, $calculation] = $this->applyFinanceSettlementSplit(
                    $isSpeedDraft,
                    $paymentAmount,
                    $paidTowardOutstanding,
                    $txnOverPayment,
                    $calculation,
                    $entryRebate,
                );
                $runningRebate = round($runningRebate + $entryRebate, 2);
            }
            // Only cash counts as paid; an interest deduction is not money received.
            $newTotalPaid = round($runningTotalPaid + $paidTowardOutstanding - $entryRebate, 2);
            $newBalance = $isSpeedDraft
                ? round((float) $calculation['new_capital'], 2)
                : round(max($openingOutstanding - $paidTowardOutstanding, 0), 2);
            $currentPlanRow = $planRows[$currentInstallmentIndex] ?? null;
            $currentDueAmount = $currentPlanRow
                ? round((float) ($currentPlanRow['amount'] ?? $finance->installment_amount), 2)
                : round((float) $finance->due_amount > 0 ? (float) $finance->due_amount : (float) $finance->installment_amount, 2);

            $graceDays = max(0, (int) ($planState['grace_period_days'] ?? 0));
            $currentDueDate = $currentPlanRow && !empty($currentPlanRow['payment_date'])
                ? Carbon::parse((string) $currentPlanRow['payment_date'])
                : ($finance->due_date ? Carbon::parse((string) $finance->due_date) : $paymentDate);
            $nextDueBaseDate = $isSpeedDraft ? $paymentDate : $currentDueDate;
            $nextDueDate = $isSpeedDraft
                ? $this->computeNextDueDate($nextDueBaseDate, 'monthly')
                : $this->computeNextDueDate($nextDueBaseDate, (string) $finance->installment_frequency);
            $nextDueInterest = $this->financeNextDueInterest($finance, (float) $calculation['new_capital'], $periodRateDecimal);
            $dueCapitalAmount = $isSpeedDraft ? 0.0 : $this->computeDueCapitalAmount($finance);
            $graceEndDate = (clone $currentDueDate)->addDays($graceDays);
            $isPastGrace = $paymentDate->gt($graceEndDate);
            $accruedScheduleAmount = 0.0;
            if (!$isSpeedDraft) {
                if (!empty($planRows)) {
                    $scanIndex = $currentInstallmentIndex;
                    while (isset($planRows[$scanIndex])) {
                        $scanRow = $planRows[$scanIndex];
                        $scanDueDate = Carbon::parse((string) $scanRow['payment_date']);
                        $scanGraceEnd = (clone $scanDueDate)->addDays($graceDays);
                        if ($previousPaymentDate && $previousPaymentDate->gt($scanGraceEnd)) {
                            $scanIndex++;
                            continue;
                        }
                        if (!$paymentDate->gt($scanGraceEnd)) {
                            break;
                        }

                        $accruedScheduleAmount = round($accruedScheduleAmount + (float) ($scanRow['amount'] ?? 0), 2);
                        $scanIndex++;
                    }
                } elseif ($isPastGrace) {
                    $scanDueDate = clone $currentDueDate;
                    $safeDueAmount = max($currentDueAmount, 0.0);
                    while ($safeDueAmount > 0 && $paymentDate->gt((clone $scanDueDate)->addDays($graceDays))) {
                        $scanGraceEnd = (clone $scanDueDate)->addDays($graceDays);
                        if ($previousPaymentDate && $previousPaymentDate->gt($scanGraceEnd)) {
                            $scanDueDate = $this->computeNextDueDate($scanDueDate, (string) $finance->installment_frequency);
                            continue;
                        }

                        $accruedScheduleAmount = round($accruedScheduleAmount + $safeDueAmount, 2);
                        $scanDueDate = $this->computeNextDueDate($scanDueDate, (string) $finance->installment_frequency);
                    }
                }
            }

            $effectiveRunningScheduleCredit = $usesScheduleCredit ? $runningScheduleCredit : 0.0;
            $scheduleRawOutstanding = round(($runningArrears + $accruedScheduleAmount) - $effectiveRunningScheduleCredit - $paymentAmount, 2);
            $scheduleArrears = ($isSpeedDraft)
                ? 0.0
                : round(max($scheduleRawOutstanding, 0), 2);
            $scheduleCredit = (!$usesScheduleCredit)
                ? 0.0
                : (($isSpeedDraft)
                ? 0.0
                : round(max(-$scheduleRawOutstanding, 0), 2));
            $finalArrears = $isSpeedDraft
                ? $this->speedDraftArrearsAfterChange($runningArrears, $runningCapital, (float) $calculation['new_capital'])
                : $this->capFinanceArrears($finance, $scheduleArrears, $newBalance, $paymentDate);

            $updatedInstallmentIndex = $currentInstallmentIndex;
            $nextPlanRow = null;
            $currentPlanDueDate = clone $currentDueDate;
            $standardDueDateAfterCoverage = clone $currentDueDate;

            $scheduleCoverageBudget = $isSpeedDraft
                ? 0.0
                : ($usesScheduleCredit
                    ? round(max(($paymentAmount + $runningScheduleCredit) - max($runningArrears, 0), 0), 2)
                    : 0.0);

            $fallbackNextDueDateFromPayment = (!$isSpeedDraft && empty($planRows))
                ? $this->computeNextDueDate($paymentDate, (string) $finance->installment_frequency)
                : null;

            $scheduleEndDate = $this->resolveFinanceScheduleEndDate($finance);
            if ($fallbackNextDueDateFromPayment && $scheduleEndDate && $fallbackNextDueDateFromPayment->gt($scheduleEndDate)) {
                $fallbackNextDueDateFromPayment = $scheduleEndDate->copy();
            }

            if (!$isSpeedDraft && !empty($planRows)) {
                $scanIndex = $currentInstallmentIndex;
                while (isset($planRows[$scanIndex])) {
                    $scanDueAmount = round((float) ($planRows[$scanIndex]['amount'] ?? 0), 2);
                    if ($scanDueAmount <= 0 || $scheduleCoverageBudget + 0.0001 < $scanDueAmount) {
                        break;
                    }

                    $scheduleCoverageBudget = round($scheduleCoverageBudget - $scanDueAmount, 2);
                    $scanIndex++;
                }

                $updatedInstallmentIndex = $scanIndex;
                $nextPlanRow = $planRows[$updatedInstallmentIndex] ?? null;
                $planState['next_installment_index'] = $updatedInstallmentIndex;
            } elseif (!$isSpeedDraft) {
                $safeDueAmount = max($currentDueAmount, 0.0);
                if ($safeDueAmount > 0) {
                    while ($scheduleCoverageBudget + 0.0001 >= $safeDueAmount) {
                        $scheduleCoverageBudget = round($scheduleCoverageBudget - $safeDueAmount, 2);
                        $standardDueDateAfterCoverage = $this->computeNextDueDate($standardDueDateAfterCoverage, (string) $finance->installment_frequency);
                    }
                }
            }

            $entry->forceFill([
                'refund_amount' => $txnOverPayment,
                'interest_charged' => round((float) $calculation['interest'], 2),
                'interest_paid' => round((float) $calculation['interest_paid'], 2),
                'principal_paid' => round((float) $calculation['principal_paid'], 2),
                'arrears' => $finalArrears,
                'remaining_capital' => round((float) $calculation['new_capital'], 2),
                'meta' => [
                    'model' => $isSpeedDraft ? 'speed_draft_interest_first' : 'standard_interest_first',
                    'opening_capital' => round($runningCapital, 2),
                    'opening_arrears' => round($runningArrears, 2),
                    'opening_schedule_credit' => round($effectiveRunningScheduleCredit, 2),
                    'schedule_credit' => $scheduleCredit,
                    'interest_rate_period' => round($periodRatePercent, 4),
                    'interest_paid_in_period_before' => $paidInterestInPeriod >= self::SPEED_DRAFT_INTEREST_ALREADY_CHARGED ? 'interest already added as arrears this month' : round($paidInterestInPeriod, 2),
                    'due_amount' => $currentDueAmount,
                ] + array_intersect_key($entryMeta, array_flip(['early_settlement', 'settlement'])),
            ]);
            $entry->save();

            if ($this->isFinancePaidOff($finance, $calculation, $newBalance)) {
                $finance->forceFill([
                    'status' => 'settled',
                    'refund_amount' => $runningRebate > 0 ? $newTotalPaid : round($contractRefundTotal, 2), // contract after the settlement deduction
                    'total_paid_amount' => $newTotalPaid,
                    'balance_amount' => 0.00,
                    'installment_amount' => $isSpeedDraft ? 0.00 : $finance->installment_amount,
                    'due_amount' => 0.00,
                    'due_capital_amount' => 0.00,
                    'due_interest_amount' => 0.00,
                    'arrears' => 0.00,
                    'due_date' => null,
                    'next_collection_date' => null,
                    'repayment_plan' => !empty($planState) ? $planState : null,
                ]);
            } else {
                $finance->forceFill([
                    'status' => in_array((string) $finance->status, ['pending_approval', 'rejected'], true)
                        ? $finance->status
                        : 'active',
                    'refund_amount' => round($contractRefundTotal, 2),
                    'total_paid_amount' => $newTotalPaid,
                    'balance_amount' => $newBalance,
                    'installment_amount' => $isSpeedDraft ? $nextDueInterest : $finance->installment_amount,
                    'due_amount' => $isSpeedDraft
                        ? $nextDueInterest
                        : ($nextPlanRow
                            ? round((float) ($nextPlanRow['amount'] ?? $finance->installment_amount), 2)
                            : ($currentPlanRow
                                ? round((float) ($currentPlanRow['amount'] ?? $finance->installment_amount), 2)
                                : round((float) $finance->installment_amount, 2))),
                    'due_capital_amount' => $dueCapitalAmount,
                    'due_interest_amount' => $nextDueInterest,
                    'arrears' => $finalArrears,
                    'due_date' => $isSpeedDraft
                        ? $nextDueDate->toDateString()
                        : ($nextPlanRow
                            ? Carbon::parse((string) $nextPlanRow['payment_date'])->toDateString()
                            : (!empty($planRows)
                                ? $currentPlanDueDate->toDateString()
                                : ($fallbackNextDueDateFromPayment
                                    ? $fallbackNextDueDateFromPayment->toDateString()
                                    : $standardDueDateAfterCoverage->toDateString()))),
                    'next_collection_date' => $isSpeedDraft
                        ? $nextDueDate->toDateString()
                        : ($nextPlanRow
                            ? Carbon::parse((string) $nextPlanRow['payment_date'])->toDateString()
                            : (!empty($planRows)
                                ? $currentPlanDueDate->toDateString()
                                : ($fallbackNextDueDateFromPayment
                                    ? $fallbackNextDueDateFromPayment->toDateString()
                                    : $standardDueDateAfterCoverage->toDateString()))),
                    'repayment_plan' => !empty($planState) ? $planState : null,
                ]);
            }

            $finance->save();

            if ($isSpeedDraft) {
                $periodKey = $paymentDate->format('Y-m');
                $speedDraftInterestPaidByPeriod[$periodKey] = round(
                    ((float) ($speedDraftInterestPaidByPeriod[$periodKey] ?? 0)) + (float) $calculation['interest_paid'],
                    2,
                );
            }

            $runningTotalPaid = $newTotalPaid;
            $runningBalance = $newBalance;
            $openingOutstanding = $runningBalance;
            $runningCapital = round((float) $calculation['new_capital'], 2);
            $runningArrears = $finalArrears;
            $runningScheduleCredit = $scheduleCredit;
            $currentInstallmentIndex = $updatedInstallmentIndex;
            $previousPaymentDate = clone $paymentDate;
        }

        if ($isSpeedDraft) {
            // Speed Draft contract total = draft value now + paid so far (added interest raises it).
            // The loop above set it once from the opening value, so set it from the final state.
            $finance->forceFill([
                'refund_amount' => round(max((float) $finance->balance_amount, 0) + max((float) $finance->total_paid_amount, 0), 2),
            ]);
            $finance->save();
        }

        $this->syncDraftLoanFromFinance($finance);
    }

    public const SPEED_DRAFT_ARREARS_MODEL = 'speed_draft_arrears_added';

    /** Marks "this month's interest is already charged" so the calculator charges 0 interest. */
    private const SPEED_DRAFT_INTEREST_ALREADY_CHARGED = 999999999.99;

    /**
     * Grace days for a Speed Draft: the loan's own repayment_plan.grace_period_days,
     * otherwise the default in config/finance.php.
     */
    private function speedDraftGraceDays(Finance $finance): int
    {
        $plan = is_array($finance->repayment_plan) ? $finance->repayment_plan : [];
        if (isset($plan['grace_period_days']) && $plan['grace_period_days'] !== '' && $plan['grace_period_days'] !== null) {
            return max(0, (int) $plan['grace_period_days']);
        }

        return max(0, (int) config('finance.speed_draft_grace_days', 3));
    }

    private function isSpeedDraftArrearsRow(FinanceCollection $collection): bool
    {
        return data_get($collection->meta, 'model') === self::SPEED_DRAFT_ARREARS_MODEL;
    }

    /**
     * Speed Draft arrears = unpaid interest that was added to the draft value and is not paid back yet.
     * Any change of the draft value moves it: added interest raises it, capital paid lowers it.
     * Never below 0 and never more than the draft value.
     */
    private function speedDraftArrearsAfterChange(float $arrearsBefore, float $capitalBefore, float $capitalAfter): float
    {
        $arrears = round($arrearsBefore + ($capitalAfter - $capitalBefore), 2);

        return round(min(max($arrears, 0), max($capitalAfter, 0)), 2);
    }

    /**
     * Speed Draft: for every due date whose grace period has passed without a payment,
     * add that month's interest to the draft value (as arrears) and move the due date one month.
     * Each addition is saved as a 0-amount history row, so it shows in the payment history,
     * survives a payment delete (replay) and is never added twice.
     *
     * @return array<int, array{due_date: string, added_on: string, interest: float, draft_value_before: float, draft_value_after: float, arrears_after: float}>
     */
    public function applySpeedDraftAutoArrears(Finance $finance, ?Carbon $asOfDate = null, bool $persist = true): array
    {
        if (!self::isDraftLoanProductType((string) ($finance->product_type ?? ''))) {
            return [];
        }
        if ((string) ($finance->status ?? '') !== 'active' || empty($finance->due_date)) {
            return [];
        }

        $asOf = $asOfDate ? $asOfDate->copy()->startOfDay() : $this->businessToday();
        $graceDays = $this->speedDraftGraceDays($finance);
        $monthlyRate = ((float) ($finance->interest_rate ?? 0)) / 12 / 100;
        if ($monthlyRate <= 0) {
            return [];
        }

        /** @var FinanceCollection|null $latest */
        $latest = FinanceCollection::query()
            ->where('finance_id', $finance->id)
            ->orderByDesc('payment_date')
            ->orderByDesc('id')
            ->first();

        $capital = $latest ? round((float) $latest->remaining_capital, 2) : round((float) $finance->financed_amount, 2);
        $arrears = $latest ? round(max((float) $latest->arrears, 0), 2) : 0.0;
        $dueDate = Carbon::parse((string) $finance->due_date)->startOfDay();
        $additions = [];
        $guard = 0;

        while ($capital > 0 && $guard < 120 && $asOf->gt((clone $dueDate)->addDays($graceDays))) {
            $guard++;
            $reference = 'AUTO-ARREARS-' . $dueDate->format('Ymd');
            $alreadyAdded = FinanceCollection::query()
                ->where('finance_id', $finance->id)
                ->where('reference_no', $reference)
                ->exists();
            if ($alreadyAdded) {
                break;
            }

            $addedOn = (clone $dueDate)->addDays($graceDays + 1);
            $interest = round($capital * $monthlyRate, 2);
            $capitalBefore = $capital;
            $capital = round($capital + $interest, 2);
            $arrears = $this->speedDraftArrearsAfterChange($arrears, $capitalBefore, $capital);
            $nextDueDate = (clone $dueDate)->addMonthNoOverflow();

            $additions[] = [
                'due_date' => $dueDate->toDateString(),
                'added_on' => $addedOn->toDateString(),
                'interest' => $interest,
                'draft_value_before' => $capitalBefore,
                'draft_value_after' => $capital,
                'arrears_after' => $arrears,
            ];

            if ($persist) {
                FinanceCollection::create([
                    'finance_id' => $finance->id,
                    'branch_id' => $finance->branch_id,
                    'collector_id' => null,
                    'payment_date' => $addedOn->toDateString(),
                    'payment_amount' => 0,
                    'refund_amount' => 0,
                    'pay_type' => 'system',
                    'reference_no' => $reference,
                    'interest_charged' => $interest,
                    'interest_paid' => 0,
                    'principal_paid' => 0,
                    'arrears' => $arrears,
                    'remaining_capital' => $capital,
                    'meta' => [
                        'model' => self::SPEED_DRAFT_ARREARS_MODEL,
                        'note' => 'Interest not paid by due date + grace; added to draft value as arrears.',
                        'due_date' => $dueDate->toDateString(),
                        'grace_days' => $graceDays,
                        'next_due_date' => $nextDueDate->toDateString(),
                        'opening_capital' => $capitalBefore,
                        'interest_rate_period' => round($monthlyRate * 100, 4),
                    ],
                    'created_by' => null,
                ]);
            }

            $dueDate = $nextDueDate;
        }

        if ($persist && !empty($additions)) {
            $nextInterest = round($capital * $monthlyRate, 2);
            $finance->forceFill([
                'balance_amount' => $capital,
                'installment_amount' => $nextInterest,
                'due_amount' => $nextInterest,
                'due_interest_amount' => $nextInterest,
                'arrears' => $arrears,
                'due_date' => $dueDate->toDateString(),
                'next_collection_date' => $dueDate->toDateString(),
            ]);
            $finance->save();
            $this->syncDraftLoanFromFinance($finance);
        }

        return $additions;
    }

    private function syncDraftLoanFromFinance(Finance $finance): void
    {
        if (!self::isDraftLoanProductType((string) ($finance->product_type ?? ''))) {
            return;
        }

        $draftLoan = DraftLoan::where('finance_id', $finance->id)->first();
        if (!$draftLoan) {
            return;
        }

        $draftLoan->forceFill([
            'status' => $finance->status,
            'interest_amount' => round((float) ($finance->due_interest_amount ?? 0), 2),
            'due_amount' => round((float) ($finance->due_amount ?? 0), 2),
            'total_paid_amount' => round((float) ($finance->total_paid_amount ?? 0), 2),
            'balance_amount' => round((float) ($finance->balance_amount ?? 0), 2),
            'due_date' => $finance->due_date,
            'next_collection_date' => $finance->next_collection_date,
        ]);
        $draftLoan->save();
    }

    public function documents(Request $request, int $id): JsonResponse
    {
        $finance = $this->resolveFinanceOrFail($request, $id);
        $documents = FinanceDocument::where('finance_id', $finance->id)->get();
        return response()->json([
            'data' => $documents,
        ]);
    }

    public function storeDocument(Request $request, int $id): JsonResponse
    {
        $request->validate([
            'document_type' => ['required', 'string', 'max:100'],
            'file' => ['required', 'file', 'mimes:pdf,doc,docx,jpg,jpeg,png,webp', 'max:10240'],
        ]);

        $finance = $this->resolveFinanceOrFail($request, $id);
        $user = $request->user();

        if (!$request->hasFile('file')) {
            return response()->json([
                'message' => 'No file uploaded',
            ], 400);
        }

        $file = $request->file('file');
        $originalName = $file->getClientOriginalName();
        $fileName = time() . '_' . $originalName;
        $filePath = $file->storeAs('finance_documents', $fileName, 'public');

        $document = FinanceDocument::create([
            'finance_id' => $finance->id,
            'document_type' => $request->document_type,
            'file_path' => $filePath,
            'original_name' => $originalName,
            'uploaded_by' => $user?->id,
        ]);

        return response()->json([
            'message' => 'Document uploaded successfully',
            'document' => $document,
        ], 201);
    }

    /**
     * Download agreement: fills the branch's active "Loan Agreement" template
     * (Company Settings → Document templates) with this finance's details.
     *
     * No AI here. The template was analysed once on upload (DocumentTemplateAnalyzer):
     * each fill-in spot's Word position and data field are saved in
     * document_template_fields. This only writes the values at those positions.
     * Result: PDF (same layout as the template), or the filled .docx when no
     * PDF converter is available on the server.
     */
    public function downloadAgreement(
        Request $request,
        int $id,
        DocxTemplateFiller $filler,
        DocumentTemplateAnalyzer $analyzer,
        DocxPdfConverter $converter
    ) {
        $finance = $this->resolveFinanceOrFail($request, $id, ['customer']);

        // Speed Draft: own agreement first, then the leasing agreement, then the shared one.
        $templateType = self::isDraftLoanProductType((string) $finance->product_type) ? 'speed_draft_agreement' : 'finance_agreement';
        $template = CompanyDocumentTemplate::activeFor((int) $finance->branch_id, $templateType);
        if (!$template) {
            return response()->json([
                'message' => 'No active "' . DocumentTemplateTypes::label($templateType) . '" template for this branch. Upload one in Company Settings → Document templates.',
            ], 404);
        }

        $workDir = storage_path('app/tmp/agreements');
        if (!is_dir($workDir)) {
            mkdir($workDir, 0775, true);
        }
        $baseName = 'agreement_FIN-' . str_pad((string) $finance->id, 6, '0', STR_PAD_LEFT);
        $docxPath = $workDir . DIRECTORY_SEPARATOR . $baseName . '_' . Str::random(8) . '.docx';

        try {
            // Templates uploaded before this feature are analysed here once, then saved.
            $template = $analyzer->ensureReady($template);
            $fills = $analyzer->fillsFor($template, $this->agreementFieldValues($finance));
            $filled = $filler->fillAt($analyzer->templatePath($template), $fills, $docxPath);
        } catch (\RuntimeException $e) {
            @unlink($docxPath);

            return response()->json(['message' => $e->getMessage()], 422);
        }

        // PDF only: the Word file is a working copy and is never sent to the user.
        $pdfPath = $converter->convert($docxPath);
        @unlink($docxPath);
        if ($pdfPath === null) {
            return response()->json([
                'message' => 'The agreement PDF could not be created on the server. Microsoft Word (or LibreOffice) must be installed on the server. Details are in the backend log.',
            ], 500);
        }

        return response()->download($pdfPath, $baseName . '.pdf', [
            'Content-Type' => 'application/pdf',
            'X-Agreement-Format' => 'pdf',
            'X-Agreement-Mapping' => (string) $template->analysis_source,
            'X-Agreement-Filled' => (string) $filled,
            'Access-Control-Expose-Headers' => 'Content-Disposition, X-Agreement-Mapping, X-Agreement-Filled, X-Agreement-Format',
        ])->deleteFileAfterSend(true);
    }

    /**
     * Real values for the agreement, worked out on the server with the same helpers
     * as the rest of the Finance module. Never sent to Claude.
     *
     * @return array<string, string>
     */
    private function agreementFieldValues(Finance $finance): array
    {
        $customer = $finance->customer ? $this->normalizeFinanceCustomer($finance->customer) : null;
        $company = Company::query()->find((int) $finance->branch_id);
        $vehicle = is_array($finance->vehicle_details) ? $finance->vehicle_details : [];
        $money = static fn ($value): string => number_format((float) $value, 2);
        $date = static fn ($value): string => $value ? Carbon::parse((string) $value)->format('Y-m-d') : '';

        $endDate = $this->resolveFinanceScheduleEndDate($finance);
        $schedule = $this->financeContractSchedule($finance);
        $frequency = strtolower(trim((string) $finance->installment_frequency));

        return array_map(static fn ($value) => trim((string) $value), [
            'customer_name' => trim(((string) ($customer?->first_name ?? '')) . ' ' . ((string) ($customer?->last_name ?? ''))),
            'customer_address' => (string) ($customer?->permanent_address ?: $customer?->current_address ?: ''),
            'customer_phone' => (string) ($customer?->phone ?? ''),
            'customer_nic' => (string) ($customer?->nic_passport ?: $customer?->old_nic ?: $customer?->passport_no ?: ''),
            'customer_code' => (string) ($customer?->customer_code ?? ''),
            'finance_ref' => 'FIN-' . str_pad((string) $finance->id, 6, '0', STR_PAD_LEFT),
            'loan_date' => $date($finance->start_date),
            'complete_date' => $endDate ? $endDate->format('Y-m-d') : '',
            'loan_amount' => $money($finance->financed_amount ?: $finance->amount),
            'interest_rate' => number_format((float) $finance->interest_rate, 2) . '% per year',
            'loan_period' => ((int) $finance->tenure_months) > 0 ? ((int) $finance->tenure_months) . ' months' : '',
            'installment_amount' => $money($finance->installment_amount),
            'installment_count' => count($schedule) > 0 ? (string) count($schedule) : '',
            'installment_frequency' => $frequency !== '' ? ucfirst($frequency) : '',
            'first_due_date' => count($schedule) > 0 ? $schedule[0]['due_date']->format('Y-m-d') : '',
            'maturity_amount' => $money($this->resolveFinanceRefundAmount($finance)),
            'down_payment' => (float) $finance->down_payment > 0 ? $money($finance->down_payment) : '',
            'product_name' => (string) ($finance->product_type ?? ''),
            'vehicle_reg_no' => (string) ($vehicle['vehicle_no'] ?? $vehicle['registration_no'] ?? ''),
            'vehicle_engine_no' => (string) ($vehicle['engine_no'] ?? ''),
            'vehicle_chassis_no' => (string) ($vehicle['chassis_no'] ?? ''),
            'vehicle_make_model' => (string) ($vehicle['make_model'] ?? ''),
            'vehicle_year' => (string) ($vehicle['year'] ?? ''),
            'agreement_date' => $this->businessToday()->format('Y-m-d'),
            'company_name' => (string) ($company?->name ?? ''),
            'company_address' => (string) ($company?->address ?? ''),
            'company_phone' => (string) ($company?->phone ?? ''),
        ]);
    }
}
