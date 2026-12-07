<?php

namespace App\Services\HR;

use Illuminate\Validation\ValidationException;

/**
 * Employment type and pay pattern of an employee (data for pay sheets).
 * One place for the allowed values, the shift times and the save rules (used by create and update).
 */
class EmployeeWorkPattern
{
    /** Employment types. "contract" is an old value kept for existing data. */
    public const TYPES = ['full_time', 'part_time', 'daily_wage', 'shift', 'freelance', 'contract'];

    /** How the employee is paid. "monthly" uses basic_salary; the others use pay_rate. */
    public const PAY_BASES = ['monthly', 'hourly', 'daily', 'per_shift', 'per_task'];

    /** Pay types allowed for each employment type. The first one is the default. */
    public const ALLOWED_PAY_BASES = [
        'full_time' => ['monthly'],
        'part_time' => ['hourly', 'monthly'],
        'daily_wage' => ['daily'],
        'shift' => ['monthly', 'per_shift'],
        'freelance' => ['per_task', 'hourly', 'daily', 'monthly'],
        'contract' => ['monthly', 'hourly', 'daily', 'per_shift', 'per_task'],
    ];

    /** Fixed shifts (8 hours each). The night shift ends the next morning. */
    public const SHIFTS = [
        'morning' => ['label' => 'Morning shift', 'start' => '06:00', 'end' => '14:00', 'hours' => 8],
        'evening' => ['label' => 'Evening shift', 'start' => '14:00', 'end' => '22:00', 'hours' => 8],
        'night' => ['label' => 'Night shift', 'start' => '22:00', 'end' => '06:00', 'hours' => 8],
    ];

    /** Validation rules (the combination checks are in normalize()). */
    public static function rules(): array
    {
        return [
            'employee_type' => 'nullable|in:' . implode(',', self::TYPES),
            'pay_basis' => 'nullable|in:' . implode(',', self::PAY_BASES),
            'pay_rate' => 'nullable|numeric|min:0|max:99999999',
            'work_shift' => 'nullable|in:' . implode(',', array_keys(self::SHIFTS)),
            'hours_per_day' => 'nullable|numeric|min:0.5|max:24',
            'working_days_per_week' => 'nullable|integer|min:1|max:7',
            'contract_start_date' => 'nullable|date',
            'contract_end_date' => 'nullable|date|after_or_equal:contract_start_date',
            'work_notes' => 'nullable|string|max:2000',
        ];
    }

    /**
     * Columns to save. Returns [] when the request does not send employee_type (update keeps the current values).
     * Values that do not belong to the chosen type are cleared, so pay sheets never read old values.
     *
     * @throws ValidationException
     */
    public static function normalize(array $validated, bool $isCreate, float $basicSalary): array
    {
        if (!array_key_exists('employee_type', $validated) || $validated['employee_type'] === null) {
            return $isCreate ? ['employee_type' => 'full_time', 'pay_basis' => 'monthly'] : [];
        }

        $type = (string) $validated['employee_type'];
        $allowed = self::ALLOWED_PAY_BASES[$type] ?? ['monthly'];
        $basis = (string) ($validated['pay_basis'] ?? '');
        if ($basis === '') {
            $basis = $allowed[0];
        }

        $errors = [];
        if (!in_array($basis, $allowed, true)) {
            $errors['pay_basis'] = 'This pay type can not be used for the selected employment type.';
        }

        $rate = isset($validated['pay_rate']) && $validated['pay_rate'] !== '' ? round((float) $validated['pay_rate'], 2) : null;
        if ($basis !== 'monthly' && ($rate === null || $rate <= 0)) {
            $errors['pay_rate'] = 'Enter the pay rate (' . self::payBasisLabel($basis) . ').';
        }
        if ($basis === 'monthly' && $basicSalary <= 0) {
            $errors['basic_salary'] = 'Enter the monthly basic salary.';
        }

        $shift = $type === 'shift' ? ($validated['work_shift'] ?? null) : null;
        if ($type === 'shift' && !$shift) {
            $errors['work_shift'] = 'Select the shift.';
        }

        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }

        $hasContract = !in_array($type, ['full_time'], true);
        $hoursPerDay = isset($validated['hours_per_day']) && $validated['hours_per_day'] !== '' ? round((float) $validated['hours_per_day'], 2) : null;
        if ($shift && $hoursPerDay === null) {
            $hoursPerDay = (float) self::SHIFTS[$shift]['hours'];
        }

        return [
            'employee_type' => $type,
            'pay_basis' => $basis,
            'pay_rate' => $basis === 'monthly' ? null : $rate,
            'work_shift' => $shift,
            'hours_per_day' => $hoursPerDay,
            'working_days_per_week' => isset($validated['working_days_per_week']) && $validated['working_days_per_week'] !== ''
                ? (int) $validated['working_days_per_week']
                : null,
            'contract_start_date' => $hasContract ? ($validated['contract_start_date'] ?? null) : null,
            'contract_end_date' => $hasContract ? ($validated['contract_end_date'] ?? null) : null,
            'work_notes' => isset($validated['work_notes']) && trim((string) $validated['work_notes']) !== ''
                ? trim((string) $validated['work_notes'])
                : null,
        ];
    }

    public static function payBasisLabel(string $basis): string
    {
        return match ($basis) {
            'hourly' => 'per hour',
            'daily' => 'per day',
            'per_shift' => 'per shift',
            'per_task' => 'per task / job',
            default => 'per month',
        };
    }
}
