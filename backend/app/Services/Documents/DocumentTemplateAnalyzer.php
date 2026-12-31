<?php

namespace App\Services\Documents;

use App\Models\CompanyDocumentTemplate;
use App\Models\DocumentTemplateField;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use Throwable;

/**
 * Analyses a document template ONCE (on upload, or when staff click "Analyse again")
 * and saves every fill-in spot with its Word position and data field in
 * document_template_fields.
 *
 * Downloads then fill the template from these saved rows with no AI call,
 * so Claude credits are used only once per template.
 */
class DocumentTemplateAnalyzer
{
    public function __construct(
        private readonly DocxTemplateFiller $filler,
        private readonly AgreementFieldMapper $mapper,
    ) {
    }

    /**
     * Reads the template, asks Claude which field goes in each spot, and saves the result.
     * Never throws: the outcome is stored in analysis_status / analysis_message.
     */
    public function analyze(CompanyDocumentTemplate $template): CompanyDocumentTemplate
    {
        $fields = DocumentFieldCatalogue::forTemplateType((string) $template->template_type);
        if ($fields === null) {
            return $this->markStatus($template, CompanyDocumentTemplate::ANALYSIS_UNSUPPORTED, 'This template type is not filled automatically yet.');
        }
        if (!str_ends_with(strtolower((string) $template->file_path), '.docx')) {
            return $this->markStatus($template, CompanyDocumentTemplate::ANALYSIS_UNSUPPORTED, 'Only .docx files can be filled. Save the file as .docx in Word and upload it again.');
        }

        try {
            $path = $this->templatePath($template);
            $slots = $this->filler->slots($path);
            if ($slots === []) {
                return $this->markStatus($template, CompanyDocumentTemplate::ANALYSIS_FAILED, 'No fill-in spots were found. Use labels with an empty table cell next to them, or short lines such as "ENGINE NO:".');
            }

            $uniqueLabels = [];
            foreach ($slots as $slot) {
                $key = DocxTemplateFiller::normalizeLabel($slot['label']);
                if ($key !== '' && !isset($uniqueLabels[$key])) {
                    $uniqueLabels[$key] = ['label' => $slot['label'], 'kind' => $slot['kind']];
                }
            }

            $result = $this->mapper->map(array_values($uniqueLabels), $this->filler->templateText($path), $fields);
            $hash = hash_file('sha256', $path);

            DB::transaction(function () use ($template, $slots, $result, $hash) {
                // Old spots belong to the old analysis of this same template; replace them.
                $template->fields()->delete();
                $now = now();
                $rows = [];
                foreach ($slots as $index => $slot) {
                    $rows[] = [
                        'company_document_template_id' => $template->id,
                        'slot_no' => $index,
                        'kind' => $slot['kind'],
                        'label' => mb_substr($slot['label'], 0, 255),
                        'table_no' => $slot['table_no'],
                        'row_no' => $slot['row_no'],
                        'column_no' => $slot['column_no'],
                        'paragraph_no' => $slot['paragraph_no'],
                        'field_key' => $result['mapping'][DocxTemplateFiller::normalizeLabel($slot['label'])] ?? DocumentFieldCatalogue::NONE,
                        'mapped_by' => $result['source'],
                        'created_at' => $now,
                        'updated_at' => $now,
                    ];
                }
                DocumentTemplateField::query()->insert($rows);

                $template->forceFill([
                    'file_hash' => $hash,
                    'analysis_status' => CompanyDocumentTemplate::ANALYSIS_READY,
                    'analysis_source' => $result['source'],
                    'analysis_message' => $result['message'],
                    'analyzed_at' => $now,
                ])->save();
            });
        } catch (Throwable $e) {
            Log::warning('Document template analysis failed', ['template_id' => $template->id, 'error' => $e->getMessage()]);

            return $this->markStatus($template, CompanyDocumentTemplate::ANALYSIS_FAILED, $e->getMessage());
        }

        return $template->refresh();
    }

    /**
     * Makes sure a template has saved fields before a download.
     * Analyses only when it was never analysed, or the file on disk changed.
     *
     * @throws RuntimeException with a message for the user when the template cannot be filled.
     */
    public function ensureReady(CompanyDocumentTemplate $template): CompanyDocumentTemplate
    {
        $path = $this->templatePath($template);
        $changed = $template->file_hash !== null && is_file($path) && hash_file('sha256', $path) !== $template->file_hash;

        // A type that could not be filled when it was uploaded (for example reminder letters before 2026-12-30)
        // is analysed now that it can be.
        $nowFillable = $template->analysis_status === CompanyDocumentTemplate::ANALYSIS_UNSUPPORTED
            && DocumentFieldCatalogue::isFillable((string) $template->template_type)
            && str_ends_with(strtolower((string) $template->file_path), '.docx');

        if ($template->analysis_status === CompanyDocumentTemplate::ANALYSIS_PENDING || $changed || $nowFillable) {
            $template = $this->analyze($template);
        }

        if ($template->analysis_status !== CompanyDocumentTemplate::ANALYSIS_READY) {
            throw new RuntimeException(
                'The template cannot be filled: '
                . ($template->analysis_message ?: 'it is not analysed.')
                . ' Fix it in Company Settings → Document templates.'
            );
        }

        return $template;
    }

    /**
     * Fill list for DocxTemplateFiller::fillAt() from the saved spots. No AI.
     *
     * @param  array<string, string>  $values  field key => real value
     * @return list<array{kind: string, label: string, table_no: ?int, row_no: ?int, column_no: ?int, paragraph_no: ?int, value: string}>
     */
    public function fillsFor(CompanyDocumentTemplate $template, array $values): array
    {
        $fills = [];
        foreach ($template->fields()->get() as $field) {
            if ($field->field_key === DocumentFieldCatalogue::NONE || !isset($values[$field->field_key])) {
                continue;
            }
            $fills[] = [
                'kind' => $field->kind,
                'label' => $field->label,
                'table_no' => $field->table_no,
                'row_no' => $field->row_no,
                'column_no' => $field->column_no,
                'paragraph_no' => $field->paragraph_no,
                'value' => $values[$field->field_key],
            ];
        }

        return $fills;
    }

    public function templatePath(CompanyDocumentTemplate $template): string
    {
        if (!Storage::disk('public')->exists((string) $template->file_path)) {
            throw new RuntimeException('The template file is missing. Please upload it again.');
        }

        return Storage::disk('public')->path((string) $template->file_path);
    }

    private function markStatus(CompanyDocumentTemplate $template, string $status, string $message): CompanyDocumentTemplate
    {
        $template->forceFill([
            'analysis_status' => $status,
            'analysis_source' => null,
            'analysis_message' => mb_substr($message, 0, 500),
            'analyzed_at' => now(),
        ])->save();

        return $template;
    }
}
