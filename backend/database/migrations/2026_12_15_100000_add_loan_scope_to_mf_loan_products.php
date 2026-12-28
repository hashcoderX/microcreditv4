<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Loan type a product is for: route_loan, center_loan or direct_loan.
     * NULL = all types (every existing product stays usable everywhere).
     */
    public function up(): void
    {
        if (Schema::hasColumn('mf_loan_products', 'loan_scope')) {
            return;
        }

        Schema::table('mf_loan_products', function (Blueprint $table) {
            $table->string('loan_scope', 20)->nullable()->after('name');
        });
    }

    public function down(): void
    {
        if (!Schema::hasColumn('mf_loan_products', 'loan_scope')) {
            return;
        }

        Schema::table('mf_loan_products', function (Blueprint $table) {
            $table->dropColumn('loan_scope');
        });
    }
};
