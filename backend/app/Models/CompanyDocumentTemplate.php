<?php

namespace App\Models;

use App\Services\Documents\DocumentTemplateTypes;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class CompanyDocumentTemplate extends Model
{
    use HasFactory;

    protected $fillable = [
        'company_id',
        'template_type',
        'file_path',
        'original_name',
        'uploaded_by',
        'is_active',
        'file_hash',
        'analysis_status',
        'analysis_source',
        'analysis_message',
        'analyzed_at',
    ];

    protected $casts = [
        'company_id' => 'integer',
        'uploaded_by' => 'integer',
        'is_active' => 'boolean',
        'analyzed_at' => 'datetime',
    ];

    public const ANALYSIS_PENDING = 'pending';

    public const ANALYSIS_READY = 'ready';

    public const ANALYSIS_UNSUPPORTED = 'unsupported';

    public const ANALYSIS_FAILED = 'failed';

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    /**
     * Active template of a branch for a document, trying the module's own type first,
     * then the shared old type (DocumentTemplateTypes::fallbacks()).
     */
    public static function activeFor(int $companyId, string $type): ?self
    {
        foreach (DocumentTemplateTypes::fallbacks($type) as $candidate) {
            $template = self::query()
                ->where('company_id', $companyId)
                ->where('template_type', $candidate)
                ->where('is_active', true)
                ->latest('id')
                ->first();
            if ($template) {
                return $template;
            }
        }

        return null;
    }

    public function fields(): HasMany
    {
        return $this->hasMany(DocumentTemplateField::class)->orderBy('slot_no');
    }
}
