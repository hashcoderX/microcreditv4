<?php

namespace App\Http\Controllers\Api\HR;

use App\Http\Controllers\Controller;
use App\Models\Payroll;
use App\Models\Employee;
use App\Models\Attendance;
use App\Models\FinanceCollection;
use App\Models\LoanRequestCollection;
use App\Models\MicrofinanceLoanCollection;
use App\Models\MortgagePayment;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;

class PayrollController extends Controller
{
    private function calculateOwnBusinessAchievement(int $employeeId, int $branchId, Carbon $monthStart, Carbon $monthEnd): float
    {
        $employee = Employee::with('user:id,employee_id')->find($employeeId);
        $userId = (int) ($employee?->user?->id ?? 0);

        if ($userId <= 0) {
            return 0.0;
        }

        $financeCollections = (float) FinanceCollection::query()
            ->where('branch_id', $branchId)
            ->where('collector_id', $userId)
            ->whereBetween('payment_date', [$monthStart->toDateString(), $monthEnd->toDateString()])
            ->sum('payment_amount');

        $instantCollections = (float) LoanRequestCollection::query()
            ->join('loan_requests', 'loan_requests.id', '=', 'loan_request_collections.loan_request_id')
            ->where('loan_requests.branch_id', $branchId)
            ->where('loan_request_collections.created_by', $userId)
            ->whereBetween('loan_request_collections.collection_date', [$monthStart->toDateString(), $monthEnd->toDateString()])
            ->sum('loan_request_collections.collected_amount');

        $microfinanceCollections = (float) MicrofinanceLoanCollection::query()
            ->join('mf_loan_requests', 'mf_loan_requests.id', '=', 'mf_loan_collections.mf_loan_request_id')
            ->where('mf_loan_requests.branch_id', $branchId)
            ->where('mf_loan_collections.created_by', $userId)
            ->whereBetween('mf_loan_collections.collection_date', [$monthStart->toDateString(), $monthEnd->toDateString()])
            ->sum('mf_loan_collections.collected_amount');

        $mortgageCollections = (float) MortgagePayment::query()
            ->where('branch_id', $branchId)
            ->where(function ($query) use ($userId) {
                $query->where('user_id', $userId)
                    ->orWhere('collected_by', $userId);
            })
            ->whereBetween('paid_date', [$monthStart->toDateString(), $monthEnd->toDateString()])
            ->sum('amount');

        return round($financeCollections + $instantCollections + $microfinanceCollections + $mortgageCollections, 2);
    }

    private function calculateCompanyProfitAchievement(int $branchId, Carbon $monthStart, Carbon $monthEnd): float
    {
        $financeProfit = (float) FinanceCollection::query()
            ->where('branch_id', $branchId)
            ->whereBetween('payment_date', [$monthStart->toDateString(), $monthEnd->toDateString()])
            ->sum('interest_paid');

        $microfinanceProfit = (float) MicrofinanceLoanCollection::query()
            ->join('mf_loan_requests', 'mf_loan_requests.id', '=', 'mf_loan_collections.mf_loan_request_id')
            ->where('mf_loan_requests.branch_id', $branchId)
            ->whereBetween('mf_loan_collections.collection_date', [$monthStart->toDateString(), $monthEnd->toDateString()])
            ->sum(DB::raw('COALESCE(mf_loan_collections.interest_amount, 0) + COALESCE(mf_loan_collections.penalty_amount, 0)'));

        $instantLoanProfit = (float) LoanRequestCollection::query()
            ->join('loan_requests', 'loan_requests.id', '=', 'loan_request_collections.loan_request_id')
            ->where('loan_requests.branch_id', $branchId)
            ->whereBetween('loan_request_collections.collection_date', [$monthStart->toDateString(), $monthEnd->toDateString()])
            ->sum(DB::raw(
                'loan_request_collections.collected_amount * CASE WHEN loan_requests.total_payable > 0 '
                . 'THEN ((loan_requests.total_payable - loan_requests.principal) / loan_requests.total_payable) ELSE 0 END'
            ));

        $mortgageProfit = (float) MortgagePayment::query()
            ->where('branch_id', $branchId)
            ->whereBetween('paid_date', [$monthStart->toDateString(), $monthEnd->toDateString()])
            ->sum(DB::raw('COALESCE(NULLIF(profit_amount, 0), interest_amount, 0)'));

        return round($financeProfit + $microfinanceProfit + $instantLoanProfit + $mortgageProfit, 2);
    }

    private function calculateMonthlyAchievement(Employee $employee, int $branchId, Carbon $monthStart, Carbon $monthEnd): float
    {
        $base = (string) ($employee->commission_base ?? 'own_business');

        if ($base === 'company_profit') {
            return $this->calculateCompanyProfitAchievement($branchId, $monthStart, $monthEnd);
        }

        return $this->calculateOwnBusinessAchievement((int) $employee->id, $branchId, $monthStart, $monthEnd);
    }

    /**
     * Display a listing of the resource.
     */
    public function index(Request $request): JsonResponse
    {
        $tenantId = $request->input('tenant_id');
        $branchId = $request->input('branch_id');
        $monthYear = $request->input('month_year');

        $query = Payroll::with('employee');

        if ($tenantId) {
            $query->where('tenant_id', $tenantId);
        }

        if ($branchId) {
            $query->where('branch_id', $branchId);
        }

        if ($monthYear) {
            $query->where('month_year', $monthYear);
        }

        $payrolls = $query->paginate(15);

        return response()->json($payrolls);
    }

    /**
     * Generate payroll for a specific month
     */
    public function generate(Request $request): JsonResponse
    {
        $request->validate([
            'branch_id' => 'nullable|exists:companies,id',
            'month_year' => 'required|date_format:Y-m',
        ]);

        $user = $request->user();
        $tenantId = 1; // Default tenant for now
        $branchId = $request->branch_id ?? $user->branch_id;
        $monthYear = $request->month_year;
        $monthStart = Carbon::createFromFormat('Y-m', $monthYear)->startOfMonth();
        $monthEnd = (clone $monthStart)->endOfMonth();

        // Get all active employees for the branch
        $employees = Employee::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('status', 'active')
            ->get();

        $generatedPayrolls = [];
        $skippedNoAttendance = [];

        foreach ($employees as $employee) {
            // Check if payroll already exists
            $existingPayroll = Payroll::where('employee_id', $employee->id)
                ->where('month_year', $monthYear)
                ->first();

            if ($existingPayroll) {
                continue; // Skip if already generated (use Recalculate to update pending pay sheets)
            }

            $data = $this->buildPayrollData($employee, (int) $branchId, $monthStart, $monthEnd);
            if (!$this->shouldCreatePayroll($employee, $data)) {
                $skippedNoAttendance[] = (string) $employee->employee_code;
                continue;
            }

            $payroll = Payroll::create($data + [
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'employee_id' => $employee->id,
                'month_year' => $monthYear,
                'deductions' => 0,
                'status' => 'pending',
            ]);

            $generatedPayrolls[] = $payroll->load('employee');
        }

        return response()->json([
            'message' => 'Payroll generated successfully',
            'payrolls' => $generatedPayrolls,
            'skipped_no_attendance' => $skippedNoAttendance,
        ]);
    }

    /**
     * Create missing pay sheets and update pending ones for a month (for example after an attendance CSV upload).
     * Processed and paid pay sheets are never changed.
     * On an updated pay sheet the hand-entered part of allowances and the deductions are kept.
     */
    public function recalculate(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'branch_id' => 'nullable|exists:companies,id',
            'month_year' => 'required|date_format:Y-m',
        ]);

        $tenantId = 1; // Default tenant for now (same as generate)
        $monthYear = $validated['month_year'];
        $monthStart = Carbon::createFromFormat('Y-m', $monthYear)->startOfMonth();
        $monthEnd = (clone $monthStart)->endOfMonth();

        $employees = Employee::query()
            ->where('tenant_id', $tenantId)
            ->where('status', 'active')
            ->when(!empty($validated['branch_id']), fn ($query) => $query->where('branch_id', (int) $validated['branch_id']))
            ->orderBy('id')
            ->get();

        $summary = ['created' => 0, 'updated' => 0, 'unchanged' => 0, 'skipped_paid' => 0, 'skipped_processed' => 0, 'skipped_no_attendance' => 0];
        $skippedNoAttendance = [];

        DB::transaction(function () use ($employees, $monthYear, $monthStart, $monthEnd, $tenantId, &$summary, &$skippedNoAttendance) {
            foreach ($employees as $employee) {
                $branchId = (int) $employee->branch_id;
                $data = $this->buildPayrollData($employee, $branchId, $monthStart, $monthEnd);
                $existing = Payroll::query()
                    ->where('employee_id', $employee->id)
                    ->where('month_year', $monthYear)
                    ->lockForUpdate()
                    ->first();

                if ($existing) {
                    if ($existing->status === 'paid') {
                        $summary['skipped_paid']++;
                        continue;
                    }
                    if ($existing->status === 'processed') {
                        $summary['skipped_processed']++;
                        continue;
                    }

                    // Keep what staff typed by hand: allowances above the old commission, and the deductions.
                    $manualAllowance = max(round((float) $existing->allowances - (float) $existing->commission_amount, 2), 0);
                    $deductions = round((float) $existing->deductions, 2);
                    $data['allowances'] = round($data['commission_amount'] + $manualAllowance, 2);
                    $data['net_salary'] = round($data['earned_salary'] + $data['allowances'] - $deductions, 2);

                    $existing->fill($data);
                    if ($existing->isDirty()) {
                        $existing->save();
                        $summary['updated']++;
                    } else {
                        $summary['unchanged']++;
                    }
                    continue;
                }

                if (!$this->shouldCreatePayroll($employee, $data)) {
                    $summary['skipped_no_attendance']++;
                    $skippedNoAttendance[] = (string) $employee->employee_code;
                    continue;
                }

                Payroll::create($data + [
                    'tenant_id' => $tenantId,
                    'branch_id' => $branchId,
                    'employee_id' => $employee->id,
                    'month_year' => $monthYear,
                    'deductions' => 0,
                    'status' => 'pending',
                ]);
                $summary['created']++;
            }
        });

        return response()->json([
            'message' => 'Payroll recalculated',
            'summary' => $summary,
            'skipped_no_attendance' => $skippedNoAttendance,
        ]);
    }

    /**
     * Pay for one employee for one month, from attendance (owner decisions 2026-12-04):
     * - paid days = present + late + 0.5 x half day (late day = full day, half day = half a day)
     * - monthly: basic salary / 30 x paid days; per day and per shift: rate x paid days;
     *   per hour: rate x work hours (present, late and half days); per task: 0 (entered by hand as an allowance)
     * - commission: as before, rate % of the earned salary when the monthly target is met
     */
    private function buildPayrollData(Employee $employee, int $branchId, Carbon $monthStart, Carbon $monthEnd): array
    {
        $attendance = Attendance::query()
            ->where('employee_id', $employee->id)
            ->whereBetween('date', [$monthStart->toDateString(), $monthEnd->toDateString()])
            ->get(['status', 'work_hours']);

        $presentOnly = $attendance->where('status', 'present')->count();
        $lateDays = $attendance->where('status', 'late')->count();
        $halfDays = $attendance->where('status', 'half_day')->count();
        $absentDays = $attendance->where('status', 'absent')->count();
        $paidDays = $presentOnly + $lateDays + 0.5 * $halfDays;
        $workHours = round((float) $attendance
            ->whereIn('status', ['present', 'late', 'half_day'])
            ->sum(fn ($row) => (float) ($row->work_hours ?? 0)), 2);

        $payBasis = (string) ($employee->pay_basis ?: 'monthly');
        $payRate = round((float) ($employee->pay_rate ?? 0), 2);
        $basicSalary = round((float) $employee->basic_salary, 2);

        $earnedSalary = round(match ($payBasis) {
            'daily', 'per_shift' => $payRate * $paidDays,
            'hourly' => $payRate * $workHours,
            'per_task' => 0.0,
            default => ($basicSalary / 30) * $paidDays, // Assuming 30 days, as before
        }, 2);

        $commissionAmount = 0.0;
        $commissionRate = (float) ($employee->commission ?? 0);
        if ($commissionRate > 0 && $earnedSalary > 0) {
            $monthlyTarget = (float) ($employee->monthly_target ?? 0);
            $isTargetMet = $monthlyTarget <= 0
                || $this->calculateMonthlyAchievement($employee, $branchId, $monthStart, $monthEnd) >= $monthlyTarget;
            $commissionAmount = $isTargetMet ? round($earnedSalary * ($commissionRate / 100), 2) : 0.0;
        }

        return [
            'basic_salary' => $basicSalary,
            'pay_basis' => $payBasis,
            'pay_rate' => $payBasis === 'monthly' ? null : $payRate,
            'earned_salary' => $earnedSalary,
            'commission_amount' => $commissionAmount,
            'allowances' => $commissionAmount, // Commission is included only when monthly target is met.
            'net_salary' => round($earnedSalary + $commissionAmount, 2), // deductions start at 0
            'working_days' => $attendance->count(),
            'present_days' => $presentOnly + $lateDays,
            'late_days' => $lateDays,
            'half_days' => $halfDays,
            'paid_days' => $paidDays,
            'work_hours' => $workHours,
            'absent_days' => $absentDays,
            'overtime_hours' => 0, // Add overtime calculation
            'overtime_amount' => 0,
        ];
    }

    /** A pay sheet is made when the employee has attendance that month (per task employees always get one, to enter the amount). */
    private function shouldCreatePayroll(Employee $employee, array $data): bool
    {
        return $data['working_days'] > 0 || ($employee->pay_basis ?? 'monthly') === 'per_task';
    }

    /**
     * Store a newly created resource in storage.
     */
    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'employee_id' => 'required|exists:employees,id',
            'month_year' => 'required|date_format:Y-m',
            'basic_salary' => 'required|numeric|min:0',
            'allowances' => 'numeric|min:0',
            'deductions' => 'numeric|min:0',
            'net_salary' => 'required|numeric|min:0',
            'working_days' => 'required|integer|min:0',
            'present_days' => 'required|integer|min:0',
            'absent_days' => 'required|integer|min:0',
            'overtime_hours' => 'numeric|min:0',
            'overtime_amount' => 'numeric|min:0',
            'status' => 'in:pending,processed,paid',
        ]);

        // Get tenant_id and branch_id from authenticated user
        $user = $request->user();
        $validated['tenant_id'] = 1; // Default tenant for now
        $validated['branch_id'] = $user->branch_id;

        $payroll = Payroll::create($validated);

        return response()->json($payroll->load('employee'), 201);
    }

    /**
     * Display the specified resource.
     */
    public function show(Payroll $payroll): JsonResponse
    {
        return response()->json($payroll->load('employee'));
    }

    /**
     * Update the specified resource in storage.
     */
    public function update(Request $request, Payroll $payroll): JsonResponse
    {
        $validated = $request->validate([
            'allowances' => 'numeric|min:0',
            'deductions' => 'numeric|min:0',
            'net_salary' => 'numeric|min:0',
            'status' => 'in:pending,processed,paid',
            'processed_at' => 'nullable|date',
        ]);

        $payroll->update($validated);

        return response()->json($payroll->load('employee'));
    }

    /**
     * Remove the specified resource from storage.
     */
    public function destroy(Payroll $payroll): JsonResponse
    {
        $payroll->delete();

        return response()->json(['message' => 'Payroll record deleted successfully']);
    }

    /**
     * Generate PDF payslip
     */
    public function payslip(Payroll $payroll): JsonResponse
    {
        // This would require a PDF package like dompdf or tcpdf
        // For now, return JSON
        return response()->json([
            'payslip' => $payroll->load('employee'),
            'message' => 'PDF generation would be implemented here',
        ]);
    }
}
