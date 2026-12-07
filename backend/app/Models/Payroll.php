<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Payroll extends Model
{
    protected $fillable = [
        'tenant_id',
        'branch_id',
        'employee_id',
        'month_year',
        'basic_salary',
        'pay_basis',
        'pay_rate',
        'earned_salary',
        'commission_amount',
        'allowances',
        'deductions',
        'net_salary',
        'working_days',
        'present_days',
        'late_days',
        'half_days',
        'paid_days',
        'work_hours',
        'absent_days',
        'overtime_hours',
        'overtime_amount',
        'status',
        'processed_at',
    ];

    protected $casts = [
        'basic_salary' => 'decimal:2',
        'allowances' => 'decimal:2',
        'deductions' => 'decimal:2',
        'net_salary' => 'decimal:2',
        'pay_rate' => 'decimal:2',
        'earned_salary' => 'decimal:2',
        'commission_amount' => 'decimal:2',
        'paid_days' => 'decimal:2',
        'work_hours' => 'decimal:2',
        'overtime_hours' => 'decimal:2',
        'overtime_amount' => 'decimal:2',
        'processed_at' => 'date',
    ];

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Company::class, 'tenant_id');
    }

    public function branch(): BelongsTo
    {
        return $this->belongsTo(Company::class, 'branch_id');
    }

    public function employee(): BelongsTo
    {
        return $this->belongsTo(Employee::class);
    }
}
