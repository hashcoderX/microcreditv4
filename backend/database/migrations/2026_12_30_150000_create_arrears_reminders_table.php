<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * One row per arrears reminder (SMS sent / failed, or letter printed).
 * Company Settings → Arrears reminders reads it for "last reminder" and the
 * "do not send again within N days" rule.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('arrears_reminders')) {
            return;
        }

        Schema::create('arrears_reminders', function (Blueprint $table) {
            $table->id();
            $table->string('module', 30);
            $table->unsignedBigInteger('loan_id');
            $table->string('reference', 60);
            $table->unsignedBigInteger('branch_id')->nullable();
            $table->string('channel', 20); // sms | letter
            $table->string('letter_type', 60)->nullable();
            $table->string('status', 20); // sent | failed | printed
            $table->string('phone', 30)->nullable();
            $table->text('message')->nullable();
            $table->string('error', 500)->nullable();
            $table->decimal('arrears_amount', 15, 2)->default(0);
            $table->decimal('installments_late', 10, 2)->default(0);
            $table->unsignedBigInteger('user_id')->nullable();
            $table->timestamps();

            $table->index(['module', 'loan_id', 'channel', 'created_at'], 'arrears_reminders_loan_channel_idx');
            $table->index(['branch_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('arrears_reminders');
    }
};
