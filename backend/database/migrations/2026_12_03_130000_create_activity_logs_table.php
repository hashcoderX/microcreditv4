<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Activity log: one row each time someone deletes data (who, when, what, why).
 * Append-only. No foreign keys on purpose, so deleting a user, loan or branch
 * can never remove a log row through a cascade.
 * Only Super Admin can read it (see ActivityLogController).
 */
return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('activity_logs')) {
            return;
        }

        Schema::create('activity_logs', function (Blueprint $table) {
            $table->id();
            $table->char('uuid', 36)->unique();
            $table->timestamp('occurred_at')->useCurrent();
            $table->date('business_date');

            // Who (copied at that moment – the user may be changed or deleted later).
            $table->unsignedBigInteger('actor_user_id')->nullable();
            $table->string('actor_name', 150)->nullable();
            $table->string('actor_email', 190)->nullable();
            $table->string('actor_role', 190)->nullable();
            $table->unsignedBigInteger('actor_branch_id')->nullable();

            // What
            $table->string('module', 40);
            $table->string('action', 80);
            $table->string('category', 20)->default('delete');
            $table->string('severity', 20)->default('normal');
            $table->string('subject_type', 80)->nullable();
            $table->string('subject_id', 64)->nullable();
            $table->string('subject_label', 190)->nullable();
            $table->unsignedBigInteger('branch_id')->nullable();
            $table->text('description');
            $table->text('reason')->nullable();
            $table->json('before')->nullable();
            $table->json('related')->nullable();
            $table->decimal('amount_impact', 15, 2)->nullable();

            // Where
            $table->string('http_method', 10)->nullable();
            $table->string('route', 190)->nullable();
            $table->string('url', 500)->nullable();
            $table->unsignedSmallInteger('status_code')->nullable();
            $table->string('ip_address', 45)->nullable();
            $table->string('user_agent', 500)->nullable();
            $table->char('request_id', 36)->nullable();

            $table->timestamp('created_at')->nullable();

            $table->index(['module', 'action']);
            $table->index(['subject_type', 'subject_id']);
            $table->index('actor_user_id');
            $table->index('business_date');
            $table->index('branch_id');
        });
    }

    public function down(): void
    {
        // Never drop the activity log automatically – it is the audit history.
    }
};
