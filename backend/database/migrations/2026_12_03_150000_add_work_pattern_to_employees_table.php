<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Employment type and pay pattern (part time, daily wage, shift, freelance) – data for pay sheets.
 * Existing employees keep employee_type = full_time and get pay_basis = monthly (column default).
 */
return new class extends Migration
{
    public function up(): void
    {
        // Add the new employment types. Old values stay valid.
        if (DB::getDriverName() === 'mysql') {
            DB::statement("ALTER TABLE employees MODIFY employee_type ENUM('full_time','part_time','daily_wage','shift','freelance','contract') NOT NULL DEFAULT 'full_time'");
        }

        Schema::table('employees', function (Blueprint $table) {
            if (!Schema::hasColumn('employees', 'pay_basis')) {
                $table->string('pay_basis', 20)->default('monthly')->after('employee_type');
            }
            if (!Schema::hasColumn('employees', 'pay_rate')) {
                $table->decimal('pay_rate', 12, 2)->nullable()->after('pay_basis');
            }
            if (!Schema::hasColumn('employees', 'work_shift')) {
                $table->string('work_shift', 20)->nullable()->after('pay_rate');
            }
            if (!Schema::hasColumn('employees', 'hours_per_day')) {
                $table->decimal('hours_per_day', 4, 2)->nullable()->after('work_shift');
            }
            if (!Schema::hasColumn('employees', 'working_days_per_week')) {
                $table->unsignedTinyInteger('working_days_per_week')->nullable()->after('hours_per_day');
            }
            if (!Schema::hasColumn('employees', 'contract_start_date')) {
                $table->date('contract_start_date')->nullable()->after('working_days_per_week');
            }
            if (!Schema::hasColumn('employees', 'contract_end_date')) {
                $table->date('contract_end_date')->nullable()->after('contract_start_date');
            }
            if (!Schema::hasColumn('employees', 'work_notes')) {
                $table->text('work_notes')->nullable()->after('contract_end_date');
            }
        });
    }

    public function down(): void
    {
        // Intentionally empty: these columns hold pay sheet data and must not be dropped by a rollback.
    }
};
