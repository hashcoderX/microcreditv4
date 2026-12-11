<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Early settlement interest deduction (owner decision 2026-12-11).
 *
 * The deduction lowers refundable_amount, so "customer owes = refundable − collected"
 * stays correct everywhere. The original contract amount and the deduction are kept:
 *   - mf_loan_requests.original_refundable_amount: refundable before any deduction
 *   - mf_loan_requests.settlement_discount_amount: total deduction now in force
 *   - mf_loan_collections.settlement_discount_amount: deduction given with that payment
 * Rule: refundable = original_refundable − deductions of payments that are not deleted.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('mf_loan_requests', function (Blueprint $table) {
            if (!Schema::hasColumn('mf_loan_requests', 'original_refundable_amount')) {
                $table->decimal('original_refundable_amount', 15, 2)->nullable()->after('refundable_amount');
            }
            if (!Schema::hasColumn('mf_loan_requests', 'settlement_discount_amount')) {
                $table->decimal('settlement_discount_amount', 15, 2)->default(0)->after('original_refundable_amount');
            }
        });

        Schema::table('mf_loan_collections', function (Blueprint $table) {
            if (!Schema::hasColumn('mf_loan_collections', 'settlement_discount_amount')) {
                $table->decimal('settlement_discount_amount', 14, 2)->default(0)->after('penalty_amount');
            }
        });
    }

    public function down(): void
    {
        Schema::table('mf_loan_collections', function (Blueprint $table) {
            if (Schema::hasColumn('mf_loan_collections', 'settlement_discount_amount')) {
                $table->dropColumn('settlement_discount_amount');
            }
        });

        Schema::table('mf_loan_requests', function (Blueprint $table) {
            foreach (['settlement_discount_amount', 'original_refundable_amount'] as $column) {
                if (Schema::hasColumn('mf_loan_requests', $column)) {
                    $table->dropColumn($column);
                }
            }
        });
    }
};
