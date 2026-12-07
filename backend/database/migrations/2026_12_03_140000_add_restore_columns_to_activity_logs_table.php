<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Restore support for the activity log.
 * - restorable / restore_note: can this delete be undone (and if not, why)
 * - restore_path: file in storage/app/activity-restore with every row (and file) the delete removed
 * - restores_log_id: on a "restore" entry, the delete entry it undid
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('activity_logs', function (Blueprint $table) {
            if (!Schema::hasColumn('activity_logs', 'restorable')) {
                $table->boolean('restorable')->default(false)->after('amount_impact');
            }
            if (!Schema::hasColumn('activity_logs', 'restore_note')) {
                $table->string('restore_note', 255)->nullable()->after('restorable');
            }
            if (!Schema::hasColumn('activity_logs', 'restore_path')) {
                $table->string('restore_path', 255)->nullable()->after('restore_note');
            }
            if (!Schema::hasColumn('activity_logs', 'restores_log_id')) {
                $table->unsignedBigInteger('restores_log_id')->nullable()->after('restore_path');
                $table->index('restores_log_id');
            }
        });
    }

    public function down(): void
    {
        // Never drop activity log columns automatically – they are part of the audit history.
    }
};
