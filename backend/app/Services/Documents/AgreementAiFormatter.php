<?php

namespace App\Services\Documents;

use App\Services\AI\ClaudeClient;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Claude AI help for the loan agreement PDF (the "confirm document verification" download).
 *
 * Privacy (project rule 9): Claude sees ONLY the blank company template and the NAMES of
 * the system fields. It never sees the customer's name, NIC, phone, address or amounts.
 * The real values are filled in on our server after Claude answers.
 *
 * Because no customer data goes in, the answers are the same for every customer, so they
 * are cached per template. If Claude is not set up or fails, an empty answer is returned
 * and the caller uses its own layout (the PDF is still made).
 */
class AgreementAiFormatter
{
    private const CACHE_DAYS = 30;

    public function __construct(private readonly ClaudeClient $claude)
    {
    }

    /**
     * For each template placeholder, pick the system field that holds its value.
     *
     * @param  list<string>  $placeholderKeys  placeholder names found in the template
     * @param  list<string>  $fieldKeys  names of the available system fields (names only, no values)
     * @return array<string, string> placeholder => field key (only good matches)
     */
    public function mapPlaceholderKeys(array $placeholderKeys, array $fieldKeys): array
    {
        $placeholderKeys = array_values(array_unique(array_filter(array_map('strval', $placeholderKeys), fn ($k) => trim($k) !== '')));
        $fieldKeys = array_values(array_unique(array_filter(array_map('strval', $fieldKeys), fn ($k) => trim($k) !== '')));
        if ($placeholderKeys === [] || $fieldKeys === [] || !$this->claude->isConfigured()) {
            return [];
        }

        $cacheKey = 'agreement_ai_map:'.sha1(json_encode([$placeholderKeys, $fieldKeys, $this->claude->model()]));
        $cached = Cache::get($cacheKey);
        if (is_array($cached)) {
            return $cached;
        }

        $schema = [
            'type' => 'object',
            'properties' => [
                'pairs' => [
                    'type' => 'array',
                    'items' => [
                        'type' => 'object',
                        'properties' => [
                            'placeholder' => ['type' => 'string'],
                            'field' => ['type' => 'string'],
                        ],
                        'required' => ['placeholder', 'field'],
                        'additionalProperties' => false,
                    ],
                ],
            ],
            'required' => ['pairs'],
            'additionalProperties' => false,
        ];

        $prompt = json_encode([
            'task' => 'A loan agreement template has placeholders. For each placeholder, choose the system field whose value belongs there.',
            'rules' => [
                'Use only field names from available_fields, spelled exactly.',
                'If no field fits a placeholder, use an empty string for field.',
                'Give one pair for every placeholder.',
            ],
            'placeholders' => $placeholderKeys,
            'available_fields' => $fieldKeys,
        ], JSON_UNESCAPED_UNICODE);

        try {
            $result = $this->claude->ask(
                (string) $prompt,
                'You match document placeholder names to database field names. Answer with JSON only.',
                4000,
                'low',
                $schema,
            );
        } catch (Throwable $e) {
            Log::warning('Agreement placeholder mapping by Claude failed', ['error' => $e->getMessage()]);

            return [];
        }

        $decoded = json_decode((string) $result['text'], true);
        $allowedPlaceholders = array_flip($placeholderKeys);
        $allowedFields = array_flip($fieldKeys);
        $mapping = [];
        foreach ((array) ($decoded['pairs'] ?? []) as $pair) {
            $placeholder = (string) ($pair['placeholder'] ?? '');
            $field = (string) ($pair['field'] ?? '');
            if (isset($allowedPlaceholders[$placeholder], $allowedFields[$field])) {
                $mapping[$placeholder] = $field;
            }
        }

        Cache::put($cacheKey, $mapping, now()->addDays(self::CACHE_DAYS));

        return $mapping;
    }

    /**
     * Turn the BLANK template text into print-ready HTML. Placeholders ({{key}}, ${key})
     * and blank lines (____) are kept so our server can fill them afterwards.
     */
    public function formatTemplateHtml(string $templateText): string
    {
        $templateText = mb_substr(trim($templateText), 0, 15000);
        if ($templateText === '' || !$this->claude->isConfigured()) {
            return '';
        }

        $cacheKey = 'agreement_ai_html:'.sha1($templateText.'|'.$this->claude->model());
        $cached = Cache::get($cacheKey);
        if (is_string($cached) && $cached !== '') {
            return $cached;
        }

        $schema = [
            'type' => 'object',
            'properties' => ['html' => ['type' => 'string']],
            'required' => ['html'],
            'additionalProperties' => false,
        ];

        $prompt = json_encode([
            'task' => 'Convert this loan agreement template text into print-ready HTML, keeping the original order and wording.',
            'rules' => [
                'Return only inner HTML fragments (no html, head or body tags, no script or style tags).',
                'Do not add, remove or reword any clause, section or page.',
                'Keep every placeholder such as {{name}} or ${name} exactly as written.',
                'Keep every blank line made of underscores (____) exactly as written.',
                'Keep each "Label: ____" or "Label: {{name}}" on one line as plain text, with no HTML tag between the label and the blank or placeholder.',
                'Use clean legal formatting: headings, paragraphs, numbered lists and spacing only.',
            ],
            'template_text' => $templateText,
        ], JSON_UNESCAPED_UNICODE);

        try {
            $result = $this->claude->ask(
                (string) $prompt,
                'You format legal documents as clean HTML for printing. Answer with JSON only.',
                16000,
                'low',
                $schema,
            );
        } catch (Throwable $e) {
            Log::warning('Agreement HTML formatting by Claude failed', ['error' => $e->getMessage()]);

            return '';
        }

        $decoded = json_decode((string) $result['text'], true);
        $html = trim((string) ($decoded['html'] ?? ''));
        $html = (string) preg_replace('/^```(?:html|json)?\s*/i', '', $html);
        $html = (string) preg_replace('/\s*```$/', '', $html);
        $html = (string) preg_replace('/<\/?(?:html|head|body)[^>]*>/i', '', $html);
        $html = (string) preg_replace('/<(script|style)\b[^>]*>.*?<\/\1>/is', '', $html);
        $html = trim($html);

        if ($html !== '') {
            Cache::put($cacheKey, $html, now()->addDays(self::CACHE_DAYS));
        }

        return $html;
    }

    /**
     * True when the filled AI HTML still shows every value that our own filled text shows.
     * If Claude moved a blank so a value could not be filled, the caller must not use the AI HTML.
     *
     * @param  array<string, mixed>  $mapping
     */
    public static function keepsAllValues(string $filledHtml, string $filledText, array $mapping): bool
    {
        $normalize = fn (string $text) => mb_strtolower(trim((string) preg_replace('/\s+/u', ' ', $text)));
        $htmlText = $normalize(html_entity_decode(strip_tags($filledHtml), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
        $plainText = $normalize($filledText);

        foreach ($mapping as $value) {
            if (!is_scalar($value)) {
                continue;
            }
            $value = $normalize((string) $value);
            if (mb_strlen($value) < 3 || !str_contains($plainText, $value)) {
                continue;
            }
            if (!str_contains($htmlText, $value)) {
                return false;
            }
        }

        // Blanks our own text filled must not stay blank in the AI HTML.
        $blankRuns = fn (string $text) => preg_match_all('/_{3,}/', $text);

        return $blankRuns($htmlText) <= $blankRuns($plainText);
    }
}
