<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One fill-in spot of a document template: its label, its Word position and
 * the data field written there. See migration create_document_template_fields_table.
 */
class DocumentTemplateField extends Model
{
    public const KIND_TABLE_CELL = 'table_cell';

    public const KIND_LINE = 'line';

    protected $fillable = [
        'company_document_template_id',
        'slot_no',
        'kind',
        'label',
        'table_no',
        'row_no',
        'column_no',
        'paragraph_no',
        'field_key',
        'mapped_by',
    ];

    protected $casts = [
        'company_document_template_id' => 'integer',
        'slot_no' => 'integer',
        'table_no' => 'integer',
        'row_no' => 'integer',
        'column_no' => 'integer',
        'paragraph_no' => 'integer',
    ];

    public function template(): BelongsTo
    {
        return $this->belongsTo(CompanyDocumentTemplate::class, 'company_document_template_id');
    }

    /** Readable position, e.g. "Table 1 · Row 3 · Column 2" or "Paragraph 14" (counted from 1). */
    public function positionText(): string
    {
        return $this->kind === self::KIND_TABLE_CELL
            ? 'Table ' . ($this->table_no + 1) . ' · Row ' . ($this->row_no + 1) . ' · Column ' . ($this->column_no + 1)
            : 'Paragraph ' . ($this->paragraph_no + 1);
    }
}
