<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Pay sheet details so each pay sheet shows how the salary was worked out
 * (paid days incl. late / half days, work hours, pay type and rate, earned salary, commission).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('payrolls', function (Blueprint $table) {
            if (!Schema::hasColumn('payrolls', 'late_days')) {
                $table->unsignedInteger('late_days')->default(0)->after('present_days');
            }
            if (!Schema::hasColumn('payrolls', 'half_days')) {
                $table->unsignedInteger('half_days')->default(0)->after('late_days');
            }
            if (!Schema::hasColumn('payrolls', 'paid_days')) {
                $table->decimal('paid_days', 6, 2)->default(0)->after('half_days');
            }
            if (!Schema::hasColumn('payrolls', 'work_hours')) {
                $table->decimal('work_hours', 8, 2)->default(0)->after('paid_days');
            }
            if (!Schema::hasColumn('payrolls', 'pay_basis')) {
                $table->string('pay_basis', 20)->default('monthly')->after('basic_salary');
            }
            if (!Schema::hasColumn('payrolls', 'pay_rate')) {
                $table->decimal('pay_rate', 12, 2)->nullable()->after('pay_basis');
            }
            if (!Schema::hasColumn('payrolls', 'earned_salary')) {
                $table->decimal('earned_salary', 12, 2)->default(0)->after('pay_rate');
            }
            if (!Schema::hasColumn('payrolls', 'commission_amount')) {
                $table->decimal('commission_amount', 12, 2)->default(0)->after('earned_salary');
            }
        });
    }

    public function down(): void
    {
        // Intentionally empty: pay sheet data must not be dropped by a rollback.
    }
};
