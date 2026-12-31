<?php

namespace App\Services\AI;

use Anthropic\Client;
use GuzzleHttp\Client as GuzzleClient;
use RuntimeException;

/**
 * Small wrapper around the official Anthropic PHP SDK.
 *
 * Settings come from config/services.php → 'anthropic' (which reads .env).
 * Call this only from the backend so the API key never reaches the browser.
 *
 * Privacy (project rule 9): never send customer names, NIC numbers,
 * phone numbers or emails in a prompt.
 */
class ClaudeClient
{
    private ?Client $client = null;

    public function isConfigured(): bool
    {
        return filled(config('services.anthropic.key'));
    }

    public function model(): string
    {
        return (string) config('services.anthropic.model', 'claude-haiku-5-5');
    }

    /**
     * Send one question and return Claude's text answer.
     *
     * @param  string  $prompt  The user message.
     * @param  string|null  $system  Optional instructions (role, tone, rules).
     * @param  string  $effort  low | medium | high | xhigh | max (how hard Claude thinks).
     * @param  array<string, mixed>|null  $jsonSchema  If given, Claude must answer with JSON that matches this schema.
     * @return array{text: string, stop_reason: ?string, model: string, input_tokens: int, output_tokens: int}
     */
    public function ask(string $prompt, ?string $system = null, int $maxTokens = 16000, string $effort = 'medium', ?array $jsonSchema = null): array
    {
        $model = $this->model();
        $params = [
            'model' => $model,
            'maxTokens' => $maxTokens,
            'messages' => [
                ['role' => 'user', 'content' => $prompt],
            ],
            'outputConfig' => $jsonSchema === null
                ? ['effort' => $effort]
                : ['effort' => $effort, 'format' => ['type' => 'json_schema', 'schema' => $jsonSchema]],
        ];
        // If the model declines for a safety reason, the API retries on its default backup model.
        // Haiku models have no backup model, so the option is not sent for them.
        if (!str_starts_with($model, 'claude-haiku')) {
            $params['fallbacks'] = 'default';
            $params['betas'] = ['server-side-fallback-2026-07-01'];
        }
        if ($system !== null && $system !== '') {
            $params['system'] = $system;
        }

        $message = $this->client()->beta->messages->create(...$params);

        if ($message->stopReason === 'refusal') {
            $category = $message->stopDetails->category ?? 'unknown';
            throw new RuntimeException("Claude declined this request (category: {$category}).");
        }

        $text = '';
        foreach ($message->content as $block) {
            if ($block->type === 'text') {
                $text .= $block->text;
            }
        }

        return [
            'text' => $text,
            'stop_reason' => $message->stopReason,
            'model' => (string) $message->model,
            'input_tokens' => (int) $message->usage->inputTokens,
            'output_tokens' => (int) $message->usage->outputTokens,
        ];
    }

    private function client(): Client
    {
        if ($this->client !== null) {
            return $this->client;
        }

        $key = config('services.anthropic.key');
        if (blank($key)) {
            throw new RuntimeException('ANTHROPIC_API_KEY is not set in backend/.env. Add it, then run: php artisan config:clear');
        }

        return $this->client = new Client(
            apiKey: $key,
            requestOptions: [
                'transporter' => new GuzzleClient(['timeout' => (float) config('services.anthropic.timeout', 120)]),
                'maxRetries' => 2,
            ],
        );
    }
}
