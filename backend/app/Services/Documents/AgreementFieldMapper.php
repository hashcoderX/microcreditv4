<?php

namespace App\Services\Documents;

use App\Services\AI\ClaudeClient;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Decides which system field belongs next to each label of a document template.
 *
 * Claude AI reads ONLY the template (its labels and fixed wording) and the list
 * of field names. It never sees customer names, NIC, phone, address or amounts
 * (project rule 9).
 *
 * Called once when a template is uploaded (DocumentTemplateAnalyzer). The answer
 * is saved in document_template_fields, so downloads never call Claude.
 * If Claude is not available, a simple built-in word match is used instead.
 */
class AgreementFieldMapper
{
    public const NONE = DocumentFieldCatalogue::NONE;

    public function __construct(private readonly ClaudeClient $claude)
    {
    }

    /**
     * @param  list<array{label: string, kind: string}>  $labels  unique labels
     * @param  array<string, array{description: string, synonyms: list<string>}>  $fields
     * @return array{mapping: array<string, string>, source: string, message: ?string} normalized label => field key
     */
    public function map(array $labels, string $templateText, array $fields): array
    {
        if (!$this->claude->isConfigured()) {
            return [
                'mapping' => $this->mapBasic($labels, $fields),
                'source' => 'basic',
                'message' => 'Claude AI is not set up (no API key). A basic word match was used. Please check the fields.',
            ];
        }

        try {
            return ['mapping' => $this->mapWithClaude($labels, $templateText, $fields), 'source' => 'claude', 'message' => null];
        } catch (Throwable $e) {
            Log::warning('Template field mapping by Claude failed, using basic match', ['error' => $e->getMessage()]);

            return [
                'mapping' => $this->mapBasic($labels, $fields),
                'source' => 'basic',
                'message' => 'Claude AI could not be reached. A basic word match was used. Please check the fields or click "Analyse again".',
            ];
        }
    }

    /**
     * @param  list<array{label: string, kind: string}>  $labels
     * @param  array<string, array{description: string, synonyms: list<string>}>  $fields
     * @return array<string, string>
     */
    private function mapWithClaude(array $labels, string $templateText, array $fields): array
    {
        $fieldLines = [];
        foreach ($fields as $key => $field) {
            $fieldLines[] = "- {$key}: {$field['description']}";
        }
        $labelLines = [];
        foreach ($labels as $index => $label) {
            $where = $label['kind'] === 'table_cell' ? 'table label, value goes in the empty cell next to it' : 'line in the page or a text box, value goes after it';
            $labelLines[] = ($index + 1) . ". \"{$label['label']}\" ({$where})";
        }

        $system = 'You map the fill-in labels of a loan document template (Sri Lanka: loan or leasing agreement, reminder or arrears letter) to system data fields. '
            . 'Labels may be misspelled, in Sinhala or in English. '
            . 'Choose "none" for section headings, titles, signature lines, or when no field clearly fits. Do not guess.';

        $prompt = "Template wording (labels and fixed text only):\n<template>\n" . mb_substr($templateText, 0, 12000) . "\n</template>\n\n"
            . "Available fields:\n" . implode("\n", $fieldLines) . "\n- none: leave this label empty\n\n"
            . "Labels to map:\n" . implode("\n", $labelLines) . "\n\n"
            . 'Return one mapping per label, using the label text exactly as given.';

        $schema = [
            'type' => 'object',
            'properties' => [
                'mappings' => [
                    'type' => 'array',
                    'items' => [
                        'type' => 'object',
                        'properties' => [
                            'label' => ['type' => 'string'],
                            'field' => ['type' => 'string', 'enum' => [...array_keys($fields), self::NONE]],
                        ],
                        'required' => ['label', 'field'],
                        'additionalProperties' => false,
                    ],
                ],
            ],
            'required' => ['mappings'],
            'additionalProperties' => false,
        ];

        $answer = $this->claude->ask($prompt, $system, 4096, 'low', $schema);
        $decoded = json_decode($answer['text'], true);
        if (!is_array($decoded) || !is_array($decoded['mappings'] ?? null)) {
            throw new \RuntimeException('Claude did not return a valid mapping.');
        }

        $known = [];
        foreach ($labels as $label) {
            $known[DocxTemplateFiller::normalizeLabel($label['label'])] = true;
        }

        $mapping = [];
        foreach ($decoded['mappings'] as $row) {
            $key = DocxTemplateFiller::normalizeLabel((string) ($row['label'] ?? ''));
            $field = (string) ($row['field'] ?? self::NONE);
            if (isset($known[$key]) && ($field === self::NONE || isset($fields[$field]))) {
                $mapping[$key] = $field;
            }
        }

        Log::info('Template field mapping by Claude', [
            'mapping' => $mapping,
            'input_tokens' => $answer['input_tokens'],
            'output_tokens' => $answer['output_tokens'],
        ]);

        return $mapping;
    }

    /**
     * Simple fallback: a label matches a field when it equals one of its synonyms.
     *
     * @param  list<array{label: string, kind: string}>  $labels
     * @param  array<string, array{description: string, synonyms: list<string>}>  $fields
     * @return array<string, string>
     */
    private function mapBasic(array $labels, array $fields): array
    {
        $mapping = [];
        foreach ($labels as $label) {
            $key = DocxTemplateFiller::normalizeLabel($label['label']);
            $mapping[$key] = self::NONE;
            foreach ($fields as $field => $info) {
                foreach ($info['synonyms'] as $synonym) {
                    if ($key === DocxTemplateFiller::normalizeLabel($synonym)) {
                        $mapping[$key] = $field;
                        continue 3;
                    }
                }
            }
        }

        return $mapping;
    }
}
