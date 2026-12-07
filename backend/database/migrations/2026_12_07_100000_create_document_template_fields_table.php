<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Saved fill-in spots of each document template.
 *
 * A template is analysed once when it is uploaded (Claude AI reads only the labels).
 * Each spot's Word position and its data field are saved here, so downloading a
 * filled document needs no AI call.
 *
 * Position (all numbers start at 0, in document order):
 *   - kind = table_cell → table_no / row_no / column_no of the empty cell
 *   - kind = line       → paragraph_no of the label paragraph
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('document_template_fields')) {
            Schema::create('document_template_fields', function (Blueprint $table) {
                $table->id();
                $table->foreignId('company_document_template_id')
                    ->constrained('company_document_templates')
                    ->cascadeOnDelete();
                $table->unsignedInteger('slot_no');
                $table->string('kind', 20);
                $table->string('label', 255);
                $table->unsignedInteger('table_no')->nullable();
                $table->unsignedInteger('row_no')->nullable();
                $table->unsignedInteger('column_no')->nullable();
                $table->unsignedInteger('paragraph_no')->nullable();
                $table->string('field_key', 60)->default('none');
                $table->string('mapped_by', 20)->default('basic');
                $table->timestamps();

                $table->unique(['company_document_template_id', 'slot_no'], 'doc_template_fields_template_slot_unique');
            });
        }

        Schema::table('company_document_templates', function (Blueprint $table) {
            if (!Schema::hasColumn('company_document_templates', 'file_hash')) {
                $table->char('file_hash', 64)->nullable()->after('original_name');
            }
            if (!Schema::hasColumn('company_document_templates', 'analysis_status')) {
                // pending | ready | unsupported | failed
                $table->string('analysis_status', 20)->default('pending')->after('is_active');
            }
            if (!Schema::hasColumn('company_document_templates', 'analysis_source')) {
                // claude | basic
                $table->string('analysis_source', 20)->nullable()->after('analysis_status');
            }
            if (!Schema::hasColumn('company_document_templates', 'analysis_message')) {
                $table->string('analysis_message', 500)->nullable()->after('analysis_source');
            }
            if (!Schema::hasColumn('company_document_templates', 'analyzed_at')) {
                $table->timestamp('analyzed_at')->nullable()->after('analysis_message');
            }
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('document_template_fields');

        Schema::table('company_document_templates', function (Blueprint $table) {
            foreach (['file_hash', 'analysis_status', 'analysis_source', 'analysis_message', 'analyzed_at'] as $column) {
                if (Schema::hasColumn('company_document_templates', $column)) {
                    $table->dropColumn($column);
                }
            }
        });
    }
};
