<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('loan_penalty_rules', function (Blueprint $table) {
            if (!Schema::hasColumn('loan_penalty_rules', 'penalty_base')) {
                $table->string('penalty_base', 40)
                    ->default('installment_amount')
                    ->after('amount_or_rate');
            }
        });
    }

    public function down(): void
    {
        Schema::table('loan_penalty_rules', function (Blueprint $table) {
            if (Schema::hasColumn('loan_penalty_rules', 'penalty_base')) {
                $table->dropColumn('penalty_base');
            }
        });
    }
};
