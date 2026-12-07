<?php

namespace App\Console\Commands;

use Anthropic\Core\Exceptions\APIConnectionException;
use Anthropic\Core\Exceptions\APIStatusException;
use Anthropic\Core\Exceptions\AuthenticationException;
use Anthropic\Core\Exceptions\PermissionDeniedException;
use Anthropic\Core\Exceptions\RateLimitException;
use App\Services\AI\ClaudeClient;
use Illuminate\Console\Command;

class TestClaudeApi extends Command
{
    protected $signature = 'ai:test {message=Hello, world : Text to send to Claude}';

    protected $description = 'Send one test message to the Claude API and print the answer (checks the API key works)';

    public function handle(ClaudeClient $claude): int
    {
        if (! $claude->isConfigured()) {
            $this->error('ANTHROPIC_API_KEY is not set in backend/.env. Add it, then run: php artisan config:clear');

            return self::FAILURE;
        }

        $this->info('Model: '.$claude->model());
        $this->line('Sending: '.$this->argument('message'));

        try {
            $result = $claude->ask((string) $this->argument('message'), null, 1024, 'low');
        } catch (AuthenticationException $e) {
            $this->error('The API key was refused (401). Check ANTHROPIC_API_KEY in backend/.env.');

            return self::FAILURE;
        } catch (PermissionDeniedException $e) {
            $this->error('This key may not use this model or feature (403): '.$e->getMessage());

            return self::FAILURE;
        } catch (RateLimitException $e) {
            $this->error('Rate limit reached (429). Wait a little and try again.');

            return self::FAILURE;
        } catch (APIStatusException $e) {
            $this->error('Claude API error ('.$e->getType().'): '.$e->getMessage());

            return self::FAILURE;
        } catch (APIConnectionException $e) {
            $this->error('Could not reach api.anthropic.com: '.$e->getMessage());

            return self::FAILURE;
        } catch (\RuntimeException $e) {
            $this->error($e->getMessage());

            return self::FAILURE;
        }

        $this->newLine();
        $this->line($result['text']);
        $this->newLine();
        $this->info("OK – model {$result['model']}, {$result['input_tokens']} input tokens, {$result['output_tokens']} output tokens.");

        return self::SUCCESS;
    }
}
