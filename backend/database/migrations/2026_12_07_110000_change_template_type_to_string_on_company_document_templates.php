<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * template_type was a fixed MySQL ENUM (6 values). Every new template type needed a migration.
 * Now it is a plain string; the allowed values live in one place:
 * App\Services\Documents\DocumentTemplateTypes (checked on upload).
 * Existing values are kept as they are.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('company_document_templates') || DB::getDriverName() !== 'mysql') {
            return;
        }

        DB::statement('ALTER TABLE company_document_templates MODIFY template_type VARCHAR(60) NOT NULL');
    }

    public function down(): void
    {
        if (!Schema::hasTable('company_document_templates') || DB::getDriverName() !== 'mysql') {
            return;
        }

        // Only safe while no template uses a new type.
        DB::statement("ALTER TABLE company_document_templates MODIFY template_type ENUM('loan_agreement','reminder_letter','arrears_letter','mortgage_agreement','mortgage_reminder','mortgage_legal_letter') NOT NULL");
    }
};
