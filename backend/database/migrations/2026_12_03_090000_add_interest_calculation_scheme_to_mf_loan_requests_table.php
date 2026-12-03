<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Keep the interest calculation scheme (day / week / month / year) on each loan.
 * Needed for loans issued without a product: the server works out refundable and
 * installment from it (and again on edit), instead of trusting the form.
 * Existing loans stay NULL (their product, if any, still decides the scheme).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('mf_loan_requests', function (Blueprint $table) {
            if (!Schema::hasColumn('mf_loan_requests', 'interest_calculation_scheme')) {
                $table->string('interest_calculation_scheme', 10)->nullable()->after('interest_type');
            }
        });
    }

    public function down(): void
    {
        Schema::table('mf_loan_requests', function (Blueprint $table) {
            if (Schema::hasColumn('mf_loan_requests', 'interest_calculation_scheme')) {
                $table->dropColumn('interest_calculation_scheme');
            }
        });
    }
};
