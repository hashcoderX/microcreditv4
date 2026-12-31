<?php

use App\Http\Controllers\AuthController;
use App\Http\Controllers\CompanyController;
use App\Http\Controllers\Api\HR\DepartmentController;
use App\Http\Controllers\Api\HR\DesignationController;
use App\Http\Controllers\Api\HR\EmployeeController;
use App\Http\Controllers\Api\HR\AttendanceController;
use App\Http\Controllers\Api\HR\LeaveController;
use App\Http\Controllers\Api\HR\LeaveTypeController;
use App\Http\Controllers\Api\HR\PayrollController;
use App\Http\Controllers\Api\HR\CandidateController;
use App\Http\Controllers\Api\HR\CandidateDocumentController;
use App\Http\Controllers\Api\HR\CandidateEducationController;
use App\Http\Controllers\Api\HR\CandidateExperienceController;
use App\Http\Controllers\Api\HR\CandidateInterviewController;
use App\Http\Controllers\Api\HR\EmployeeDocumentController;
use App\Http\Controllers\Api\HR\EmployeeEducationController;
use App\Http\Controllers\Api\HR\EmployeeExperienceController;
use App\Http\Controllers\Api\HR\EmployeeAllowanceDeductionController;
use App\Http\Controllers\Api\MortgageController;
use App\Http\Controllers\Api\CustomerController;
use App\Http\Controllers\Api\CustomerDocumentController;
use App\Http\Controllers\Api\AccountingExpenseController;
use App\Http\Controllers\Api\AccountingRefundController;
use App\Http\Controllers\Api\AccountingLoanExtraChargeController;
use App\Http\Controllers\Api\AccountingOverviewController;
use App\Http\Controllers\Api\AccountingReportsController;
use App\Http\Controllers\Api\UserDashboardWidgetController;
use App\Http\Controllers\Api\UserNotificationController;
use App\Http\Controllers\Api\ActivityLogController;
use App\Http\Controllers\Api\CompanyAccountController;
use App\Http\Controllers\Api\CompanyDocumentTemplateController;
use App\Http\Controllers\Api\Microfinance\RouteController as MicrofinanceRouteController;
use App\Http\Controllers\Api\Microfinance\GroupController as MicrofinanceGroupController;
use App\Http\Controllers\Api\Microfinance\CenterController as MicrofinanceCenterController;
use App\Http\Controllers\Api\Microfinance\HolidayController as MicrofinanceHolidayController;
use App\Http\Controllers\Api\Microfinance\PenaltySettingController as MicrofinancePenaltySettingController;
use App\Http\Controllers\Api\Microfinance\LoanProductController as MicrofinanceLoanProductController;
use App\Http\Controllers\Api\Microfinance\LoanRequestController as MicrofinanceLoanRequestController;
use App\Http\Controllers\Api\Microfinance\LoanCollectionController as MicrofinanceLoanCollectionController;
use App\Http\Controllers\Api\Microfinance\ActionCenterStepRoleController;
use App\Http\Controllers\Api\FinanceController;
use App\Http\Controllers\Api\FinanceProductTypeController;
use App\Http\Controllers\Api\LoanProductController as LoanModuleProductController;
use App\Http\Controllers\Api\Microfinance\LoanRequestController as LoanWorkflowRequestController;
use App\Http\Controllers\Api\OfficeCollectionController;
use App\Http\Controllers\Api\AiAssistantController;
use App\Http\Controllers\Reports\BranchCollectionReportController;
use App\Http\Controllers\Reports\EmployeeHierarchyReportController;
use App\Http\Controllers\Reports\BranchPerformanceReportController;
use App\Http\Controllers\Reports\BranchRepaymentReportController;
use App\Http\Controllers\Api\SavingsAccountController;
use App\Http\Controllers\Api\SavingsDepositsSettingsController;
use App\Http\Controllers\RoleController;
use App\Http\Controllers\PermissionController;
use App\Models\User;
use App\Models\Role;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Route;

Route::get('/user', function (Request $request) {
    $user = $request->user()?->load([
        'branch:id,name',
        'designation:id,name',
        'employee:id,first_name,last_name,email,branch_id,designation_id,monthly_target',
        'employee.wallet:id,employee_id,wallet_no,opening_balance,current_balance,status',
        'roles:id,name,description',
        'roles.permissions:id,name,module,description',
    ]);

    if ($user) {
        $user->ensureExecutiveAdminRole();
        $user->load([
            'roles:id,name,description',
            'roles.permissions:id,name,module,description',
        ]);
    }

    if (
        $user &&
        $user->roles->isEmpty() &&
        $user->designation &&
        !empty($user->designation->name)
    ) {
        $matchedRole = Role::where('name', $user->designation->name)->first();

        if ($matchedRole) {
            $user->roles()->syncWithoutDetaching([
                $matchedRole->id => [
                    'assigned_by' => $user->id,
                    'assigned_at' => now(),
                ],
            ]);

            $user->load([
                'roles:id,name,description',
                'roles.permissions:id,name,module,description',
            ]);
        }
    }

    return $user;
})->middleware('auth:sanctum');

Route::get('/users', function (Request $request) {
    $user = $request->user();
    if (!$user || !$user->isSystemAdmin()) {
        return response()->json(['message' => 'Unauthorized.'], 403);
    }

    return User::query()
        ->select(['id', 'name', 'email', 'branch_id', 'designation_id', 'created_at'])
        ->orderBy('id')
        ->get();
})->middleware(['auth:sanctum', 'throttle:30,1']);

Route::post('/reset-password', function (Request $request) {
    $user = $request->user();
    if (!$user || !$user->isSystemAdmin()) {
        return response()->json(['message' => 'Unauthorized.'], 403);
    }

    $validated = $request->validate([
        'email' => ['required', 'string', 'email', 'max:255'],
        'new_password' => ['required', 'string', 'min:12', 'confirmed'],
    ]);

    $email = strtolower(trim((string) $validated['email']));
    $targetUser = User::query()
        ->whereRaw('LOWER(TRIM(email)) = ?', [$email])
        ->first();

    if (!$targetUser) {
        return response()->json(['message' => 'User not found.'], 404);
    }

    $targetUser->password = Hash::make((string) $validated['new_password']);
    $targetUser->save();

    $targetUser->tokens()->delete();

    return response()->json([
        'message' => 'Password reset successful.',
    ]);
})->middleware(['auth:sanctum', 'throttle:5,1']);

Route::post('/register', [AuthController::class, 'register'])
    ->middleware(['auth:sanctum', 'permission:create_users', 'throttle:20,1']);
Route::post('/login', [AuthController::class, 'login'])->middleware('throttle:10,1');
Route::post('/logout', [AuthController::class, 'logout'])->middleware(['auth:sanctum', 'throttle:30,1']);

Route::middleware(['auth:sanctum', 'system.online'])->group(function () {
    Route::get('dashboard/widgets', [UserDashboardWidgetController::class, 'index']);
    Route::patch('dashboard/widgets', [UserDashboardWidgetController::class, 'upsert']);
    Route::delete('dashboard/widgets', [UserDashboardWidgetController::class, 'reset'])->middleware('throttle:10,1');
    Route::post('dashboard/widgets/authorize-admin', [UserDashboardWidgetController::class, 'authorizeAdminAction'])->middleware('throttle:10,1');
    Route::post('dashboard/widgets/restore-employee', [UserDashboardWidgetController::class, 'restoreEmployeeWidgets']);
    Route::post('dashboard/widgets/unhide-employee-widget', [UserDashboardWidgetController::class, 'unhideEmployeeWidget']);
    Route::get('dashboard/widgets/employee-hidden', [UserDashboardWidgetController::class, 'employeeHiddenWidgets']);
    Route::get('notifications', [UserNotificationController::class, 'index']);
    Route::get('notifications/preview', [UserNotificationController::class, 'preview']);
    Route::get('microfinance/action-center/step-roles', [ActionCenterStepRoleController::class, 'index']);
    Route::put('microfinance/action-center/step-roles', [ActionCenterStepRoleController::class, 'update']);
    Route::patch('notifications/{notification}/read', [UserNotificationController::class, 'markRead']);
    Route::patch('notifications/{notification}/important', [UserNotificationController::class, 'toggleImportant']);
    Route::patch('notifications/read-all', [UserNotificationController::class, 'markAllRead']);
    Route::delete('notifications/read', [UserNotificationController::class, 'clearRead']);
    Route::get('ai/assistant/agent', [AiAssistantController::class, 'agent']);
    Route::get('ai/assistant/route', [AiAssistantController::class, 'routePreview'])->middleware('throttle:120,1');
    Route::post('ai/assistant/chat', [AiAssistantController::class, 'chat']);
    // Request Loan → Documents: read name / address / NIC from an ID document on this server (no outside service).
    Route::post('documents/read-id', [\App\Http\Controllers\Api\IdDocumentReadController::class, 'read'])->middleware('throttle:30,1');

    // Activity log (read-only, Super Admin only – checked in the controller).
    Route::get('activity-logs', [ActivityLogController::class, 'index']);
    Route::get('activity-logs/{id}', [ActivityLogController::class, 'show'])->whereNumber('id');
    Route::post('activity-logs/{id}/restore', [ActivityLogController::class, 'restore'])->whereNumber('id');
    Route::post('activity-logs/clear', [ActivityLogController::class, 'clear']);

    // Arrears checker (Company settings, Super Admin only – checked in the controller).
    Route::get('arrears-checker', [\App\Http\Controllers\Api\ArrearsCheckerController::class, 'index']);
    Route::post('arrears-checker/recover', [\App\Http\Controllers\Api\ArrearsCheckerController::class, 'recover']);

    // Arrears reminders (Company settings, admins only – checked in the controller). Sends SMS / prints letters; never changes a loan.
    Route::get('arrears-reminders/settings', [\App\Http\Controllers\Api\ArrearsReminderController::class, 'settings']);
    Route::post('arrears-reminders/settings', [\App\Http\Controllers\Api\ArrearsReminderController::class, 'saveSettings']);
    Route::get('arrears-reminders', [\App\Http\Controllers\Api\ArrearsReminderController::class, 'index']);
    Route::post('arrears-reminders/sms', [\App\Http\Controllers\Api\ArrearsReminderController::class, 'sendSms'])->middleware('throttle:30,1');
    Route::post('arrears-reminders/letters', [\App\Http\Controllers\Api\ArrearsReminderController::class, 'printLetters'])->middleware('throttle:30,1');

    Route::get('system/status', [CompanyController::class, 'getSystemStatus']);
    Route::post('system/status', [CompanyController::class, 'updateSystemStatus']);
    Route::get('system/storage-link', [CompanyController::class, 'getStorageLinkStatus']);
    Route::post('system/storage-link', [CompanyController::class, 'createStorageLink']);
    Route::post('system/optimize', [CompanyController::class, 'optimizeSystem']);
    Route::get('system/night-jobs', [CompanyController::class, 'getNightJobSettings']);
    Route::post('system/night-jobs', [CompanyController::class, 'updateNightJobSetting']);
    Route::get('system/customer-profile-completion', [CompanyController::class, 'getCustomerProfileCompletionSetting']);
    Route::post('system/customer-profile-completion', [CompanyController::class, 'updateCustomerProfileCompletionSetting']);
    Route::get('system/sms-gateway', [CompanyController::class, 'getSmsGatewayConfig']);
    Route::post('system/sms-gateway', [CompanyController::class, 'updateSmsGatewayConfig']);
    Route::post('system/sms-gateway/test', [CompanyController::class, 'testSmsGateway']);
    Route::get('system/whatsapp-gateway', [CompanyController::class, 'getWhatsappGatewayConfig']);
    Route::post('system/whatsapp-gateway', [CompanyController::class, 'updateWhatsappGatewayConfig']);
    Route::post('system/whatsapp-gateway/test', [CompanyController::class, 'testWhatsappGateway']);
    Route::get('system/penalty-settings', [CompanyController::class, 'getPenaltySettings']);
    Route::post('system/penalty-settings', [CompanyController::class, 'updatePenaltySettings']);
    Route::post('system/penalty-settings/bulk-update', [CompanyController::class, 'bulkUpdatePenaltyScheme']);
    Route::get('system/loan-officer-transfer/officers', [CompanyController::class, 'transferLoanOfficerCandidates']);
    Route::post('system/loan-officer-transfer/preview', [CompanyController::class, 'previewLoanOfficerTransfer']);
    Route::post('system/loan-officer-transfer/apply', [CompanyController::class, 'applyLoanOfficerTransfer']);
    Route::get('system/savings-deposits-settings', [SavingsDepositsSettingsController::class, 'show']);
    Route::post('system/savings-deposits-settings', [SavingsDepositsSettingsController::class, 'update']);
    Route::post('system/savings-deposits-settings/apply-interest-manual', [SavingsDepositsSettingsController::class, 'applyInterestManual']);
    Route::post('system/reset', [CompanyController::class, 'resetSystem']);
    Route::post('system/reset-full', [CompanyController::class, 'resetSystemFull']);
    Route::get('manager-candidates', [CompanyController::class, 'managerCandidates']);
    Route::apiResource('companies', CompanyController::class);
    Route::post('companies/{company}/logo', [CompanyController::class, 'uploadLogo']);
    Route::get('companies/{company}/backup', [CompanyController::class, 'backup']);
    Route::get('companies/{company}/database-backup', [CompanyController::class, 'databaseBackup']);
    Route::get('document-template-types', [CompanyDocumentTemplateController::class, 'types']);
    Route::get('companies/{company}/document-templates', [CompanyDocumentTemplateController::class, 'index']);
    Route::post('companies/{company}/document-templates', [CompanyDocumentTemplateController::class, 'store']);
    Route::get('companies/{company}/document-templates/{template}/view', [CompanyDocumentTemplateController::class, 'view']);
    Route::get('companies/{company}/document-templates/{template}/fields', [CompanyDocumentTemplateController::class, 'fields']);
    Route::post('companies/{company}/document-templates/{template}/analyze', [CompanyDocumentTemplateController::class, 'analyze']);
    Route::patch('companies/{company}/document-templates/{template}/fields/{field}', [CompanyDocumentTemplateController::class, 'updateField']);
    Route::delete('companies/{company}/document-templates/{template}', [CompanyDocumentTemplateController::class, 'destroy']);
    Route::get('companies/{company}/accounts', [CompanyAccountController::class, 'index']);
    Route::post('companies/{company}/accounts', [CompanyAccountController::class, 'store']);
    Route::post('companies/{company}/accounts/transfer-to-branch', [CompanyAccountController::class, 'transferToBranch']);
    Route::get('companies/{company}/wallet-user', [CompanyAccountController::class, 'companyWalletStatus']);
    Route::post('companies/{company}/wallet-user/provision', [CompanyAccountController::class, 'provisionCompanyWalletUser']);
    Route::put('companies/{company}/accounts/{account}', [CompanyAccountController::class, 'update']);
    Route::delete('companies/{company}/accounts/{account}', [CompanyAccountController::class, 'destroy']);
    Route::get('companies/{company}/expenses', [AccountingExpenseController::class, 'index']);
    Route::get('reports/all-branch-expenses', [AccountingExpenseController::class, 'allBranchReport']);
    Route::post('companies/{company}/expenses', [AccountingExpenseController::class, 'store']);
    Route::delete('companies/{company}/expenses/{accountingExpense}', [AccountingExpenseController::class, 'destroy']);
    Route::get('companies/{company}/refunds', [AccountingRefundController::class, 'index']);
    Route::post('companies/{company}/refunds', [AccountingRefundController::class, 'store']);
    Route::delete('companies/{company}/refunds/{accountingRefund}', [AccountingRefundController::class, 'destroy']);
    Route::get('companies/{company}/loan-extra-charges', [AccountingLoanExtraChargeController::class, 'index']);
    Route::post('companies/{company}/loan-extra-charges', [AccountingLoanExtraChargeController::class, 'store']);
    Route::delete('companies/{company}/loan-extra-charges/{loanExtraCharge}', [AccountingLoanExtraChargeController::class, 'destroy']);
    Route::get('companies/{company}/accounting-overview', [AccountingOverviewController::class, 'show']);
    Route::get('companies/{company}/branch-snapshot', [AccountingOverviewController::class, 'branchSnapshot']);
    Route::get('reports/business-snapshot', [AccountingOverviewController::class, 'businessSnapshot']);
    Route::get('companies/{company}/reports/bank-book', [AccountingReportsController::class, 'bankBookReport']);
    Route::get('companies/{company}/reports/cash-book', [AccountingReportsController::class, 'cashBookReport']);

    // HRM Routes
    Route::prefix('hr')->group(function () {
        Route::get('wallet/my', [EmployeeController::class, 'myWallet']);
        Route::post('wallet/my/deposit-bank', [EmployeeController::class, 'depositToBank']);
        Route::post('wallet/my/cash-handover', [EmployeeController::class, 'handoverCash']);
        Route::get('wallet/pending-transactions', [EmployeeController::class, 'pendingWalletTransactions']);
        Route::post('wallet/pending-transactions/{type}/{id}/approve', [EmployeeController::class, 'approvePendingWalletTransaction']);
        Route::post('wallet/pending-transactions/{type}/{id}/reject', [EmployeeController::class, 'rejectPendingWalletTransaction']);
        Route::post('wallet/accepted-handovers/{id}/transfer-cash', [EmployeeController::class, 'transferAcceptedHandoverToBranchCash']);

        Route::apiResource('departments', DepartmentController::class);
        Route::apiResource('designations', DesignationController::class);
        Route::get('employees/designation-widget-template', [EmployeeController::class, 'designationWidgetTemplateSummary']);
        Route::apiResource('employees', EmployeeController::class);
        Route::post('employees/{employee}/resign', [EmployeeController::class, 'resign']);
        Route::post('employees/{employee}/wallet', [EmployeeController::class, 'createWallet']);
        Route::put('employees/{employee}/wallet', [EmployeeController::class, 'updateWallet']);
        Route::apiResource('candidates', CandidateController::class);

        // Candidate nested resources
        Route::get('candidates/{candidate}/documents', [CandidateDocumentController::class, 'index']);
        Route::post('candidates/{candidate}/documents', [CandidateDocumentController::class, 'store']);
        Route::delete('candidates/{candidate}/documents/{document}', [CandidateDocumentController::class, 'destroy']);
        Route::get('candidates/{candidate}/documents/{document}/download', [CandidateDocumentController::class, 'download']);

        Route::get('candidates/{candidate}/educations', [CandidateEducationController::class, 'index']);
        Route::post('candidates/{candidate}/educations', [CandidateEducationController::class, 'store']);
        Route::put('candidates/{candidate}/educations/{education}', [CandidateEducationController::class, 'update']);
        Route::delete('candidates/{candidate}/educations/{education}', [CandidateEducationController::class, 'destroy']);

        Route::get('candidates/{candidate}/experiences', [CandidateExperienceController::class, 'index']);
        Route::post('candidates/{candidate}/experiences', [CandidateExperienceController::class, 'store']);
        Route::put('candidates/{candidate}/experiences/{experience}', [CandidateExperienceController::class, 'update']);
        Route::delete('candidates/{candidate}/experiences/{experience}', [CandidateExperienceController::class, 'destroy']);
        Route::post('candidates/{candidate}/generate-appointment-letter', [CandidateController::class, 'generateAppointmentLetter']);
        Route::post('candidates/{candidate}/convert-to-employee', [CandidateController::class, 'convertToEmployee']);
        Route::post('candidates/{candidate}/schedule-interview', [CandidateController::class, 'scheduleInterview']);
        // Multiple interviews per candidate
        Route::get('candidates/{candidate}/interviews', [CandidateInterviewController::class, 'index']);
        Route::post('candidates/{candidate}/interviews', [CandidateInterviewController::class, 'store']);
        Route::put('candidates/{candidate}/interviews/{interview}', [CandidateInterviewController::class, 'update']);
        Route::get('interviews/upcoming', [CandidateInterviewController::class, 'upcoming']);
        Route::get('candidates/{candidate}/download-cv', [CandidateController::class, 'downloadCv']);
        Route::get('candidates/{candidate}/download-appointment-letter', [CandidateController::class, 'downloadAppointmentLetter']);

        // Employee nested resources
        Route::get('employees/{employee}/documents', [EmployeeDocumentController::class, 'index']);
        Route::post('employees/{employee}/documents', [EmployeeDocumentController::class, 'store'])->middleware('permission:edit_employees');
        Route::delete('employees/{employee}/documents/{document}', [EmployeeDocumentController::class, 'destroy'])->middleware('permission:edit_employees');
        Route::get('employees/{employee}/documents/{document}/download', [EmployeeDocumentController::class, 'download']);

        Route::get('employees/{employee}/education', [EmployeeEducationController::class, 'index']);
        Route::post('employees/{employee}/education', [EmployeeEducationController::class, 'store'])->middleware('permission:edit_employees');
        Route::put('employees/{employee}/education/{education}', [EmployeeEducationController::class, 'update'])->middleware('permission:edit_employees');
        Route::delete('employees/{employee}/education/{education}', [EmployeeEducationController::class, 'destroy'])->middleware('permission:edit_employees');

        Route::get('employees/{employee}/experience', [EmployeeExperienceController::class, 'index']);
        Route::post('employees/{employee}/experience', [EmployeeExperienceController::class, 'store'])->middleware('permission:edit_employees');
        Route::put('employees/{employee}/experience/{experience}', [EmployeeExperienceController::class, 'update'])->middleware('permission:edit_employees');
        Route::delete('employees/{employee}/experience/{experience}', [EmployeeExperienceController::class, 'destroy'])->middleware('permission:edit_employees');

        // Employee Allowances and Deductions
        Route::get('employees/{employee}/allowances-deductions', [EmployeeAllowanceDeductionController::class, 'index']);
        Route::post('employees/{employee}/allowances-deductions', [EmployeeAllowanceDeductionController::class, 'store'])->middleware('permission:edit_employees');
        Route::put('employees/{employee}/allowances-deductions/{allowanceDeduction}', [EmployeeAllowanceDeductionController::class, 'update'])->middleware('permission:edit_employees');
        Route::delete('employees/{employee}/allowances-deductions/{allowanceDeduction}', [EmployeeAllowanceDeductionController::class, 'destroy'])->middleware('permission:edit_employees');

        Route::get('attendance/fingerprint-config', [AttendanceController::class, 'fingerprintConfig']);
        Route::put('attendance/fingerprint-config', [AttendanceController::class, 'updateFingerprintConfig']);
        Route::post('attendance/fingerprint-sync', [AttendanceController::class, 'syncFingerprintLogs']);
        Route::apiResource('attendance', AttendanceController::class);
        Route::post('attendance/mark', [AttendanceController::class, 'markBasic']);
        Route::post('attendance/mark-out', [AttendanceController::class, 'markOut']);
        Route::post('attendance/upload-csv', [AttendanceController::class, 'uploadCsv']);
        Route::get('attendance/employee/{employeeId}', [AttendanceController::class, 'getEmployeeAttendance']);
        Route::apiResource('leaves', LeaveController::class);
        Route::post('leaves/{leave}/section-head-approve', [LeaveController::class, 'sectionHeadApprove']);
        Route::post('leaves/{leave}/hr-approve', [LeaveController::class, 'hrApprove']);
        Route::apiResource('leave-types', LeaveTypeController::class);
        Route::apiResource('payrolls', PayrollController::class);
        Route::post('payrolls/generate', [PayrollController::class, 'generate']);
        Route::post('payrolls/recalculate', [PayrollController::class, 'recalculate']);
        Route::get('payrolls/{payroll}/payslip', [PayrollController::class, 'payslip']);
    });

    // Role and Permission Management Routes
    Route::get('roles', [RoleController::class, 'index']);
    Route::get('permissions', [PermissionController::class, 'index']);
    Route::get('permissions/template-file', [PermissionController::class, 'permissionFileTemplates']);
    
    Route::middleware('permission:view_roles')->group(function () {
        Route::get('roles/{role}', [RoleController::class, 'show']);
        Route::get('users/{userId}/roles', [RoleController::class, 'getUserRoles']);
    });
    Route::middleware('permission:create_roles')->group(function () {
        Route::post('roles', [RoleController::class, 'store']);
    });
    Route::middleware('permission:edit_roles')->group(function () {
        Route::put('roles/{role}', [RoleController::class, 'update']);
        Route::put('roles/{role}/permissions', [RoleController::class, 'updatePermissions']);
    });
    Route::middleware('permission:delete_roles')->group(function () {
        Route::delete('roles/{role}', [RoleController::class, 'destroy']);
    });
    Route::middleware('permission:assign_roles')->group(function () {
        Route::post('roles/assign-to-user', [RoleController::class, 'assignToUser']);
        Route::post('roles/remove-from-user', [RoleController::class, 'removeFromUser']);
    });

    Route::middleware('permission:view_permissions')->group(function () {
        Route::get('permissions/{permission}', [PermissionController::class, 'show']);
    });
    Route::middleware('permission:create_permissions')->group(function () {
        Route::post('permissions', [PermissionController::class, 'store']);
    });
    Route::middleware('permission:edit_permissions')->group(function () {
        Route::put('permissions/{permission}', [PermissionController::class, 'update']);
    });
    Route::post('permissions/sync-routes', [PermissionController::class, 'syncFromRoutes']);
    Route::middleware('permission:delete_permissions')->group(function () {
        Route::delete('permissions/{permission}', [PermissionController::class, 'destroy']);
    });

    // Mortgage Management Routes
    Route::get('mortgages/penalty-schemes', [MortgageController::class, 'penaltySchemes']);
    Route::get('mortgages/summary-snapshot', [MortgageController::class, 'summarySnapshot']);
    Route::apiResource('mortgages', MortgageController::class)->only(['index', 'store', 'show', 'destroy']);
    Route::post('mortgages/{mortgage}/status', [MortgageController::class, 'updateStatus']);
    Route::get('mortgages/reports/collections', [MortgageController::class, 'collectionReport']);
    Route::get('mortgages/reports/profit', [MortgageController::class, 'profitReport']);
    Route::get('mortgages/reports/arrears', [MortgageController::class, 'arrearsReport']);
    Route::get('mortgages/reports/portfolio', [MortgageController::class, 'portfolioReport']);
    Route::get('mortgages/reports/par', [MortgageController::class, 'parReport']);
    Route::get('mortgages/{mortgage}/payments', [MortgageController::class, 'payments']);
    Route::get('mortgages/{mortgage}/payment-history', [MortgageController::class, 'paymentHistory']);
    Route::get('mortgages/{mortgage}/payments/export/csv', [MortgageController::class, 'exportPaymentsCsv']);
    Route::get('mortgages/{mortgage}/payments/export/pdf', [MortgageController::class, 'exportPaymentsPdf']);
    Route::post('mortgages/{mortgage}/payments', [MortgageController::class, 'storePayment']);
    Route::post('mortgages/{mortgage}/interest-adjustments', [MortgageController::class, 'adjustInterest']);
    Route::get('mortgages/{mortgage}/documents', [MortgageController::class, 'documents']);
    Route::post('mortgages/{mortgage}/documents', [MortgageController::class, 'storeDocument']);
    Route::get('mortgages/{mortgage}/schedule', [MortgageController::class, 'schedule']);

    // Finance Management Routes (non-mortgage finance agreements)
    Route::get('finances/reports/collections', [FinanceController::class, 'collectionReport']);
    Route::get('finances/reports/charges', [FinanceController::class, 'chargesReport']);
    Route::get('finances/reports/par', [FinanceController::class, 'parReport']);
    Route::get('finances/reports/active-members', [FinanceController::class, 'activeMembersReport']);
    Route::get('finances/reports/not-paid', [FinanceController::class, 'notPaidReport']);
    Route::get('finances/reports/due-today', [FinanceController::class, 'dueTodayReport']);
    Route::get('finances/reports/disbursements', [FinanceController::class, 'disbursementReport']);
    Route::get('finances/reports/repayment', [FinanceController::class, 'repaymentReport']);
    Route::get('finances/reports/customer-history', [FinanceController::class, 'customerHistoryReport']);
    Route::get('finances/reports/outstanding', [FinanceController::class, 'outstandingReport']);
    Route::get('finances/reports/income-expense', [FinanceController::class, 'incomeExpenseReport']);
    Route::get('finances/reports/cash-flow', [FinanceController::class, 'cashFlowReport']);
    Route::get('finances/reports/general-ledger', [FinanceController::class, 'generalLedgerSnapshot']);
    Route::get('finances/reports/journal-entries', [AccountingReportsController::class, 'journalEntriesReport']);
    Route::get('finances/reports/loan-receivable', [AccountingReportsController::class, 'loanReceivableReport']);
    Route::get('finances/reports/interest-income', [AccountingReportsController::class, 'interestIncomeReport']);
    Route::get('finances/reports/loan-disbursement', [AccountingReportsController::class, 'loanDisbursementReport']);
    Route::get('finances/assignment-options', [FinanceController::class, 'assignmentOptions']);
    Route::get('finances/charge-summary', [FinanceController::class, 'chargeSummary']);
    Route::get('finances/summary-snapshot', [FinanceController::class, 'summarySnapshot']);
    Route::apiResource('finances', FinanceController::class)->only(['index', 'store', 'show', 'update']);
    Route::delete('finances/{finance}', [FinanceController::class, 'destroy']);
    Route::post('finances/{finance}/status', [FinanceController::class, 'updateStatus']);
    Route::get('finances/{finance}/collections', [FinanceController::class, 'collections']);
    Route::get('finances/{finance}/settlement-quote', [FinanceController::class, 'settlementQuote']);
    Route::post('finances/{finance}/collections', [FinanceController::class, 'storeCollection']);
    Route::delete('finances/{finance}/collections/{collection}', [FinanceController::class, 'destroyCollection']);
    Route::get('finances/{finance}/documents', [FinanceController::class, 'documents']);
    Route::post('finances/{finance}/documents', [FinanceController::class, 'storeDocument']);
    Route::get('finances/{finance}/agreement/download', [FinanceController::class, 'downloadAgreement']);
    Route::get('finance-product-types', [FinanceProductTypeController::class, 'index']);
    Route::post('finance-product-types', [FinanceProductTypeController::class, 'store']);

    // Reports
    Route::get('reports/branch-performance', [BranchPerformanceReportController::class, 'index']);
    Route::get('reports/overall-credit-summary', [BranchPerformanceReportController::class, 'overallCreditSummary']);
    Route::get('reports/top-management-overview', [BranchPerformanceReportController::class, 'topManagementOverview']);
    Route::get('reports/branch-profitability', [AccountingReportsController::class, 'branchProfitabilityReport']);
    Route::get('reports/investor-funding', [AccountingReportsController::class, 'investorFundingReport']);
    Route::get('reports/collector-wallet-deposits', [AccountingReportsController::class, 'collectorWalletDepositsReport']);
    Route::get('reports/active-members', [AccountingReportsController::class, 'activeMembersReport']);
    Route::get('reports/not-paid-customers', [AccountingReportsController::class, 'notPaidCustomersReport']);
    Route::get('reports/outstanding-customers', [AccountingReportsController::class, 'outstandingCustomersReport']);
    Route::get('reports/sms-communications', [AccountingReportsController::class, 'smsCommunicationReport']);
    Route::get('reports/team-member-wallets', [AccountingReportsController::class, 'teamMemberWalletsReport']);
    Route::get('reports/team-member-wallets/{employee}/transactions', [AccountingReportsController::class, 'teamMemberWalletTransactions']);
    Route::get('reports/employee-hierarchy', [EmployeeHierarchyReportController::class, 'index']);
    Route::get('reports/branch-collection', [BranchCollectionReportController::class, 'index']);
    Route::get('reports/branch-repayment', [BranchRepaymentReportController::class, 'index']);

    // Office collection center (unified installment collection)
    Route::get('office-collections/search', [OfficeCollectionController::class, 'search']);
    Route::post('office-collections/collect', [OfficeCollectionController::class, 'collect']);

    // Loan Requests (step-by-step loan module)
    Route::apiResource('loan-products', LoanModuleProductController::class)->only(['index', 'store', 'show', 'update', 'destroy']);
    Route::get('loan-requests', [LoanWorkflowRequestController::class, 'index']);
    Route::get('loan-requests/summary', [LoanWorkflowRequestController::class, 'summary']);
    Route::post('loan-requests', [LoanWorkflowRequestController::class, 'store']);
    Route::get('loan-requests/{id}', [LoanWorkflowRequestController::class, 'show']);
    Route::post('loan-requests/{id}/status', [LoanWorkflowRequestController::class, 'updateStatus']);

    // Customers
    Route::get('customers/generate-code', [CustomerController::class, 'generateCode']);
    // Import customers from image: read on this server (Tesseract), then save the rows staff checked.
    Route::post('customers/import-image/read', [\App\Http\Controllers\Api\CustomerImageImportController::class, 'read'])->middleware('throttle:20,1');
    Route::post('customers/import-image/save', [CustomerController::class, 'importFromImage'])->middleware('throttle:20,1');
    Route::get('customers/finance-lookup', [CustomerController::class, 'financeLookup']);
    Route::get('customers/find-by-nic', [CustomerController::class, 'findByNic']);
    Route::get('customers/finance-search', [CustomerController::class, 'financeSearch']);
    Route::get('customers/by-code/{customerCode}', [CustomerController::class, 'findByCode']);
    Route::get('customers/by-code/{customerCode}/photo', [CustomerController::class, 'photoByCode']);
    Route::post('customers/by-code/{customerCode}/photo', [CustomerController::class, 'uploadPhotoByCode']);
    Route::apiResource('customers', CustomerController::class);
    Route::get('customers/{customer}/documents', [CustomerDocumentController::class, 'index']);
    Route::post('customers/{customer}/documents', [CustomerDocumentController::class, 'store']);
    Route::delete('customers/{customer}/documents/{document}', [CustomerDocumentController::class, 'destroy']);
    Route::get('customers/{customer}/documents/{document}/download', [CustomerDocumentController::class, 'download']);

    // Savings & Deposits
    Route::get('savings-accounts/reports/ledger', [SavingsAccountController::class, 'ledgerReport']);
    Route::get('savings-accounts/reports/deposit-growth', [SavingsAccountController::class, 'depositGrowthReport']);
    Route::get('savings-accounts/reports/account-type', [SavingsAccountController::class, 'accountTypeReport']);
    Route::get('savings-accounts/reports/maturity', [SavingsAccountController::class, 'maturityReport']);
    Route::apiResource('savings-accounts', SavingsAccountController::class)->only(['index', 'store', 'show', 'update', 'destroy']);
    Route::get('savings-accounts/{account}/transactions', [SavingsAccountController::class, 'transactions']);
    Route::delete('savings-accounts/{account}/transactions/{transaction}', [SavingsAccountController::class, 'destroyTransaction']);
    Route::post('savings-accounts/{account}/deposit', [SavingsAccountController::class, 'deposit']);
    Route::post('savings-accounts/{account}/withdraw', [SavingsAccountController::class, 'withdraw']);

    // Microfinance Settings
    Route::prefix('microfinance/settings')->group(function () {
        Route::apiResource('routes', MicrofinanceRouteController::class);
        Route::apiResource('groups', MicrofinanceGroupController::class);
        Route::apiResource('centers', MicrofinanceCenterController::class);
        Route::apiResource('loan-products', MicrofinanceLoanProductController::class);
        Route::apiResource('holidays', MicrofinanceHolidayController::class);
        Route::get('penalty-rate', [MicrofinancePenaltySettingController::class, 'show']);
        Route::post('penalty-rate', [MicrofinancePenaltySettingController::class, 'store']);
        Route::put('penalty-rate/{penaltySetting}', [MicrofinancePenaltySettingController::class, 'update']);
    });

    // Microfinance Loan Requests
    Route::prefix('microfinance/loan-requests')->group(function () {
        Route::get('/', [MicrofinanceLoanRequestController::class, 'index']);
        Route::get('/meta', [MicrofinanceLoanRequestController::class, 'meta']);
        Route::get('/penalty-schemes', [MicrofinanceLoanRequestController::class, 'penaltySchemes']);
        Route::get('/approval-candidates', [MicrofinanceLoanRequestController::class, 'approvalCandidates']);
        Route::post('/', [MicrofinanceLoanRequestController::class, 'store']);
        Route::put('/{loanRequest}', [MicrofinanceLoanRequestController::class, 'update']);
        Route::delete('/{loanRequest}', [MicrofinanceLoanRequestController::class, 'destroy']);
        Route::post('/{loanRequest}/lifecycle', [MicrofinanceLoanRequestController::class, 'updateLifecycle']);
        Route::post('/{loanRequest}/documents', [MicrofinanceLoanRequestController::class, 'storeDocuments']);
        Route::get('/{loanRequest}/customer-profile', [MicrofinanceLoanRequestController::class, 'customerProfile']);
        Route::get('/{loanRequest}/payment-timeline', [MicrofinanceLoanRequestController::class, 'paymentTimeline']);
        Route::post('/{loanRequest}/guarantors/{guarantor}/media', [MicrofinanceLoanRequestController::class, 'storeGuarantorMedia']);
        Route::get('/{loanRequest}/download-agreement', [MicrofinanceLoanRequestController::class, 'downloadAgreement']);
        Route::get('/{loanRequest}/download-reminder-letter', [MicrofinanceLoanRequestController::class, 'downloadReminderLetter']);
        Route::get('/{loanRequest}/download-legal-letter', [MicrofinanceLoanRequestController::class, 'downloadLegalLetter']);
        Route::post('/{loanRequest}/approve', [MicrofinanceLoanRequestController::class, 'approve']);
        Route::get('/{loanRequest}/approval-schedule', [MicrofinanceLoanRequestController::class, 'approvalSchedulePreview']);
        Route::post('/{loanRequest}/direct-approve', [MicrofinanceLoanRequestController::class, 'directApprove']);
        Route::post('/{loanRequest}/reject', [MicrofinanceLoanRequestController::class, 'reject']);
        Route::post('/{loanRequest}/request-approval', [MicrofinanceLoanRequestController::class, 'requestApproval']);
        Route::post('/{loanRequest}/approve-bm-step', [MicrofinanceLoanRequestController::class, 'approveBmStep']);
        Route::post('/{loanRequest}/complete-cash-allocation-step', [MicrofinanceLoanRequestController::class, 'completeCashAllocationStep']);
        Route::post('/{loanRequest}/confirm-second-call-step', [MicrofinanceLoanRequestController::class, 'confirmSecondCallStep']);
        Route::post('/{loanRequest}/confirm-document-verification-step', [MicrofinanceLoanRequestController::class, 'confirmDocumentVerificationStep']);
        Route::post('/{loanRequest}/advance-workflow-step', [MicrofinanceLoanRequestController::class, 'advanceWorkflowStep']);
        Route::post('/{loanRequest}/mark-as-called', [MicrofinanceLoanRequestController::class, 'markAsCalled']);
        Route::post('/{loanRequest}/send-back', [MicrofinanceLoanRequestController::class, 'sendBack']);
        Route::post('/{loanRequest}/request-documents', [MicrofinanceLoanRequestController::class, 'requestDocuments']);
    });

    // Microfinance Collections
    Route::prefix('microfinance/collections')->group(function () {
        Route::get('/', [MicrofinanceLoanCollectionController::class, 'index']);
        Route::get('/par-report', [MicrofinanceLoanCollectionController::class, 'parReport']);
        Route::get('/due-today', [MicrofinanceLoanCollectionController::class, 'dueTodayReport']);
        Route::get('/loan-detail-report', [MicrofinanceLoanCollectionController::class, 'loanDetailReport']);
        Route::get('/{collection}/receipt', [MicrofinanceLoanCollectionController::class, 'receiptCopy']);
        Route::post('/', [MicrofinanceLoanCollectionController::class, 'store']);
        Route::post('/early-settlement', [MicrofinanceLoanCollectionController::class, 'settleEarly']);
        Route::delete('/{collection}', [MicrofinanceLoanCollectionController::class, 'destroy']);
    });
});