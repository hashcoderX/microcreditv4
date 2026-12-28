<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Finance early settlement: interest deducted when the customer settles the whole loan early.
 * payment_amount stays the cash received; interest_rebate is the interest the company gave up.
 * Payment + rebate clears the balance. Kept on its own column so a ledger rebuild
 * (after a payment is deleted) keeps the deduction.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('finance_collections', function (Blueprint $table) {
            if (!Schema::hasColumn('finance_collections', 'interest_rebate')) {
                $table->decimal('interest_rebate', 15, 2)->default(0)->after('interest_paid');
            }
        });
    }

    public function down(): void
    {
        Schema::table('finance_collections', function (Blueprint $table) {
            if (Schema::hasColumn('finance_collections', 'interest_rebate')) {
                $table->dropColumn('interest_rebate');
            }
        });
    }
};
