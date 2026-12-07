<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Company;
use App\Models\CompanyDocumentTemplate;
use App\Models\DocumentTemplateField;
use App\Services\Documents\DocumentFieldCatalogue;
use App\Services\Documents\DocumentTemplateAnalyzer;
use App\Services\Documents\DocumentTemplateTypes;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;

class CompanyDocumentTemplateController extends Controller
{
    /** Template types grouped by module, for the upload dropdown. */
    public function types(): JsonResponse
    {
        $groups = [];
        foreach (DocumentTemplateTypes::groups() as $groupKey => $group) {
            $types = [];
            foreach ($group['types'] as $key => $type) {
                $types[] = [
                    'key' => $key,
                    'label' => $type['label'],
                    'description' => $type['description'],
                    'auto_fill' => DocumentFieldCatalogue::isFillable($key),
                ];
            }
            $groups[] = ['key' => $groupKey, 'label' => $group['label'], 'types' => $types];
        }

        return response()->json(['groups' => $groups]);
    }

    public function index(Company $company): JsonResponse
    {
        $templates = $this->templatesWithCounts()
            ->where('company_id', $company->id)
            ->orderByDesc('is_active')
            ->orderByDesc('id')
            ->get()
            ->map(fn (CompanyDocumentTemplate $template) => $this->serializeTemplate($template));

        return response()->json($templates);
    }

    /**
     * Saves the template, then analyses it ONCE with Claude AI (labels only, no customer data).
     * The fill-in spots are saved in document_template_fields, so downloads need no AI.
     */
    public function store(Request $request, Company $company, DocumentTemplateAnalyzer $analyzer): JsonResponse
    {
        $validated = $request->validate([
            'template_type' => ['required', 'string', Rule::in(DocumentTemplateTypes::keys())],
            'template' => ['required', 'file', 'mimes:doc,docx', 'max:20480'],
        ]);

        $templateFile = $request->file('template');
        $templateType = (string) $validated['template_type'];

        CompanyDocumentTemplate::query()
            ->where('company_id', $company->id)
            ->where('template_type', $templateType)
            ->where('is_active', true)
            ->update(['is_active' => false]);

        $originalName = $templateFile->getClientOriginalName();
        $safeOriginalName = preg_replace('/\s+/', '_', $originalName);
        $fileName = time() . '_' . $company->id . '_' . $templateType . '_' . $safeOriginalName;
        $storedPath = $templateFile->storeAs('company_document_templates/' . $company->id, $fileName, 'public');

        $template = CompanyDocumentTemplate::create([
            'company_id' => $company->id,
            'template_type' => $templateType,
            'file_path' => $storedPath,
            'original_name' => $originalName,
            'uploaded_by' => $request->user()?->id,
            'is_active' => true,
            'analysis_status' => CompanyDocumentTemplate::ANALYSIS_PENDING,
        ]);

        $analyzer->analyze($template);

        return response()->json([
            'message' => 'Template uploaded successfully.',
            'data' => $this->serializeTemplate($this->reloadWithCounts($template)),
        ], 201);
    }

    /** Saved fill-in spots of a template, plus the fields staff can choose from. */
    public function fields(Company $company, CompanyDocumentTemplate $template): JsonResponse
    {
        if ((int) $template->company_id !== (int) $company->id) {
            return response()->json(['message' => 'Template not found for this company.'], 404);
        }

        return response()->json($this->fieldsPayload($template));
    }

    /** "Analyse again": runs the Claude analysis again. Replaces the saved spots (manual changes too). */
    public function analyze(Company $company, CompanyDocumentTemplate $template, DocumentTemplateAnalyzer $analyzer): JsonResponse
    {
        if ((int) $template->company_id !== (int) $company->id) {
            return response()->json(['message' => 'Template not found for this company.'], 404);
        }

        $analyzer->analyze($template);

        return response()->json([
            'message' => $template->analysis_status === CompanyDocumentTemplate::ANALYSIS_READY
                ? 'Template analysed.'
                : 'Template could not be analysed: ' . $template->analysis_message,
        ] + $this->fieldsPayload($template));
    }

    /** Staff correction of one spot: which data field goes there ("none" = leave empty). */
    public function updateField(Request $request, Company $company, CompanyDocumentTemplate $template, DocumentTemplateField $field): JsonResponse
    {
        if ((int) $template->company_id !== (int) $company->id || (int) $field->company_document_template_id !== (int) $template->id) {
            return response()->json(['message' => 'Field not found for this template.'], 404);
        }

        $catalogue = DocumentFieldCatalogue::forTemplateType((string) $template->template_type) ?? [];
        $validated = $request->validate([
            'field_key' => ['required', 'string', Rule::in([...array_keys($catalogue), DocumentFieldCatalogue::NONE])],
        ]);

        $field->forceFill([
            'field_key' => $validated['field_key'],
            'mapped_by' => 'manual',
        ])->save();

        return response()->json([
            'message' => 'Field saved.',
            'field' => $this->serializeField($field),
        ]);
    }

    public function view(Company $company, CompanyDocumentTemplate $template)
    {
        if ((int) $template->company_id !== (int) $company->id) {
            return response()->json(['message' => 'Template not found for this company.'], 404);
        }

        if (!Storage::disk('public')->exists($template->file_path)) {
            return response()->json(['message' => 'Template file not found.'], 404);
        }

        $absolutePath = Storage::disk('public')->path($template->file_path);
        $mimeType = mime_content_type($absolutePath) ?: 'application/octet-stream';

        return response()->file($absolutePath, [
            'Content-Type' => $mimeType,
            'Content-Disposition' => 'inline; filename="' . $template->original_name . '"',
        ]);
    }

    public function destroy(Company $company, CompanyDocumentTemplate $template): JsonResponse
    {
        if ((int) $template->company_id !== (int) $company->id) {
            return response()->json(['message' => 'Template not found for this company.'], 404);
        }

        // Delete the file from storage if it exists
        if (Storage::disk('public')->exists($template->file_path)) {
            Storage::disk('public')->delete($template->file_path);
        }

        // Delete the database record (its saved fields go with it: cascade)
        $template->delete();

        return response()->json([
            'message' => 'Template deleted successfully.',
        ]);
    }

    private function templatesWithCounts()
    {
        return CompanyDocumentTemplate::query()->withCount([
            'fields',
            'fields as mapped_fields_count' => fn ($query) => $query->where('field_key', '!=', DocumentFieldCatalogue::NONE),
        ]);
    }

    private function reloadWithCounts(CompanyDocumentTemplate $template): CompanyDocumentTemplate
    {
        return $this->templatesWithCounts()->findOrFail($template->id);
    }

    /** @return array<string, mixed> */
    private function serializeTemplate(CompanyDocumentTemplate $template): array
    {
        return [
            'id' => $template->id,
            'template_type' => $template->template_type,
            'file_path' => $template->file_path,
            'original_name' => $template->original_name,
            'is_active' => (bool) $template->is_active,
            'uploaded_by' => $template->uploaded_by,
            'created_at' => $template->created_at,
            'updated_at' => $template->updated_at,
            'file_url' => asset('storage/' . ltrim($template->file_path, '/')),
            'analysis_status' => $template->analysis_status,
            'analysis_source' => $template->analysis_source,
            'analysis_message' => $template->analysis_message,
            'analyzed_at' => $template->analyzed_at,
            'fields_count' => (int) ($template->fields_count ?? 0),
            'mapped_fields_count' => (int) ($template->mapped_fields_count ?? 0),
        ];
    }

    /** @return array<string, mixed> */
    private function fieldsPayload(CompanyDocumentTemplate $template): array
    {
        $catalogue = DocumentFieldCatalogue::forTemplateType((string) $template->template_type) ?? [];
        $options = [];
        foreach ($catalogue as $key => $info) {
            $options[] = ['key' => $key, 'description' => $info['description']];
        }

        return [
            'template' => $this->serializeTemplate($this->reloadWithCounts($template)),
            'fields' => $template->fields()->get()->map(fn (DocumentTemplateField $field) => $this->serializeField($field))->values(),
            'field_options' => $options,
        ];
    }

    /** @return array<string, mixed> */
    private function serializeField(DocumentTemplateField $field): array
    {
        return [
            'id' => $field->id,
            'slot_no' => $field->slot_no,
            'kind' => $field->kind,
            'label' => $field->label,
            'table_no' => $field->table_no,
            'row_no' => $field->row_no,
            'column_no' => $field->column_no,
            'paragraph_no' => $field->paragraph_no,
            'position' => $field->positionText(),
            'field_key' => $field->field_key,
            'mapped_by' => $field->mapped_by,
        ];
    }
}
