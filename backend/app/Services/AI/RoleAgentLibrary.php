<?php

namespace App\Services\AI;

use App\Models\User;

/**
 * Saara AI role agents, read from the aiagents/ folder (one Markdown file per agent, see aiagents/README.md).
 *
 * forUser() picks the agent for the logged-in user's roles / designation. The agent gives Saara
 * its skills (instructions) and the list of data sections it may receive. Files are read again
 * when they change, so editing a file changes Saara on the next question.
 *
 * If the folder is missing (for example not deployed yet), Saara works as before:
 * no extra instructions and every data section.
 */
class RoleAgentLibrary
{
    /** Data sections an agent can receive (keys of the chat system_context). */
    public const DATA_SECTIONS = ['company', 'microfinance', 'customers', 'accounting', 'hr'];

    private const MAX_INSTRUCTIONS = 16000;

    /** @var array<string, array<string, mixed>>|null */
    private ?array $agents = null;

    public function directory(): string
    {
        return base_path('../aiagents');
    }

    /**
     * Every agent, by key.
     *
     * @return array<string, array<string, mixed>>
     */
    public function all(): array
    {
        if ($this->agents !== null) {
            return $this->agents;
        }

        $agents = [];
        foreach (glob($this->directory() . DIRECTORY_SEPARATOR . '*.md') ?: [] as $path) {
            if (strcasecmp(basename($path), 'README.md') === 0) {
                continue;
            }
            $agent = $this->parse($path);
            if ($agent !== null && !isset($agents[$agent['key']])) {
                $agents[$agent['key']] = $agent;
            }
        }

        return $this->agents = $agents;
    }

    /**
     * The agent for this user, with matched_role (the role or designation that chose it).
     *
     * @return array<string, mixed>
     */
    public function forUser(?User $user): array
    {
        $agents = $this->all();
        if ($agents === []) {
            return $this->builtInAgent();
        }

        if ($user instanceof User && $user->isSuperAdmin() && isset($agents['admin'])) {
            return $agents['admin'] + ['matched_role' => 'Super Admin'];
        }

        // The user's roles decide; the designation (job title) is used only when no role matches.
        $groups = [];
        if ($user instanceof User) {
            $groups[] = array_map('strval', $this->roleNames($user));
            $designation = (string) optional($user->designation)->name;
            if ($designation !== '') {
                $groups[] = [$designation];
            }
        }

        foreach ($groups as $names) {
            // Exact name first, then "role contains the listed name" (Senior Accountant → Accountant).
            foreach (['exact', 'contains'] as $pass) {
                $best = null;
                foreach ($agents as $agent) {
                    foreach ($agent['roles'] as $listed) {
                        foreach ($names as $name) {
                            $have = self::normalize($name);
                            $want = self::normalize($listed);
                            $hit = $pass === 'exact' ? $have === $want : ($want !== '' && str_contains($have, $want));
                            if ($hit && ($best === null || $agent['priority'] > $best['priority'])) {
                                $best = $agent + ['matched_role' => $name];
                            }
                        }
                    }
                }
                if ($best !== null) {
                    return $best;
                }
            }
        }

        return ($agents['general'] ?? $this->builtInAgent()) + ['matched_role' => null];
    }

    /**
     * The agent that answers this question.
     *
     * - $choice "auto" (default): the user's own agent, unless the question is clearly about another
     *   agent's topics (topics: line), then that specialist answers.
     * - $choice = an agent key: that agent answers (picked by hand in the chat).
     *
     * The specialist gives the skills only. The data always stays what the user's own role may see
     * (data = home agent's data), so picking an agent never shows more data.
     *
     * @return array{agent: array<string, mixed>, home: array<string, mixed>, routed: bool, choice: string}
     */
    public function resolve(?User $user, string $question, ?string $choice = null): array
    {
        $home = $this->forUser($user);
        $agents = $this->all();
        $choice = strtolower(trim((string) $choice));

        $agent = $home;
        if ($choice !== '' && $choice !== 'auto' && isset($agents[$choice])) {
            $agent = $agents[$choice];
        } else {
            $choice = 'auto';
            $agent = $this->specialistFor($home, $question) ?? $home;
        }

        $routed = $agent['key'] !== $home['key'];
        if ($routed) {
            $agent['data'] = $home['data'];
            $agent['matched_role'] = $home['matched_role'] ?? null;
        }

        return ['agent' => $agent, 'home' => $home, 'routed' => $routed, 'choice' => $choice];
    }

    /**
     * The specialist whose topics fit the question better than the user's own agent, or null.
     * A specialist is used when it matches more topics than the home agent, and either matches
     * 2 or more topics or the home agent matches none.
     *
     * @param array<string, mixed> $home
     * @return array<string, mixed>|null
     */
    public function specialistFor(array $home, string $question): ?array
    {
        $text = self::normalize($question);
        if ($text === '') {
            return null;
        }

        $scores = [];
        foreach ($this->all() as $key => $agent) {
            $scores[$key] = self::topicScore($agent['topics'] ?? [], $text);
        }
        $homeScore = $scores[$home['key']] ?? 0;

        $best = null;
        $bestScore = 0;
        foreach ($this->all() as $key => $agent) {
            $score = $scores[$key];
            if ($score > $bestScore || ($score === $bestScore && $best !== null && $score > 0 && $agent['priority'] > $best['priority'])) {
                $best = $agent;
                $bestScore = $score;
            }
        }

        if ($best === null || $best['key'] === $home['key'] || $bestScore <= $homeScore) {
            return null;
        }

        return ($bestScore >= 2 || $homeScore === 0) ? $best : null;
    }

    /** @param list<string> $topics */
    private static function topicScore(array $topics, string $text): int
    {
        $score = 0;
        foreach ($topics as $topic) {
            $topic = self::normalize($topic);
            if ($topic !== '' && preg_match('/(?<![\p{L}\p{N}])' . preg_quote($topic, '/') . '(?![\p{L}\p{N}])/u', $text) === 1) {
                $score++;
            }
        }

        return $score;
    }

    /**
     * Every agent for the chat's agent picker (no instructions).
     *
     * @return list<array<string, mixed>>
     */
    public function directoryList(): array
    {
        $list = [];
        foreach ($this->all() as $agent) {
            $list[] = [
                'key' => $agent['key'],
                'name' => $agent['name'],
                'summary' => $agent['summary'],
                'examples' => $agent['examples'],
                'topics' => array_slice($agent['topics'] ?? [], 0, 14),
                'roles' => array_slice($agent['roles'], 0, 12),
            ];
        }
        usort($list, static fn (array $a, array $b): int => strcmp($a['name'], $b['name']));

        return $list;
    }

    /**
     * Customer accounts (role "Customer Portal" only) may not use Saara: it is a staff assistant
     * and receives company data.
     */
    public function isCustomerOnly(?User $user): bool
    {
        if (!$user instanceof User || $user->isSuperAdmin()) {
            return false;
        }
        $roles = array_map([self::class, 'normalize'], $this->roleNames($user));

        return $roles !== [] && array_diff($roles, ['customer portal']) === [];
    }

    /** @return list<string> */
    private function roleNames(User $user): array
    {
        $names = $user->relationLoaded('roles') ? $user->roles->pluck('name') : $user->roles()->pluck('name');

        return array_values(array_map('strval', $names->all()));
    }

    /** Short public view for the chat screen (no instructions). */
    public static function publicView(array $agent): array
    {
        return [
            'key' => $agent['key'],
            'name' => $agent['name'],
            'summary' => $agent['summary'],
            'examples' => $agent['examples'],
            'data' => $agent['data'],
            'matched_role' => $agent['matched_role'] ?? null,
        ];
    }

    /** @return array<string, mixed>|null */
    private function parse(string $path): ?array
    {
        $text = (string) @file_get_contents($path);
        $text = str_replace("\r\n", "\n", $text);
        if (!preg_match('/^---\n(.*?)\n---\n?(.*)$/s', $text, $parts)) {
            return null;
        }

        $meta = [];
        foreach (explode("\n", $parts[1]) as $line) {
            $line = preg_replace('/\s+#.*$/', '', $line) ?? $line;
            if (preg_match('/^([a-z_]+):\s*(.*)$/', trim($line), $m)) {
                $meta[$m[1]] = trim($m[2]);
            }
        }

        $key = strtolower(trim((string) ($meta['key'] ?? pathinfo($path, PATHINFO_FILENAME))));
        if (!preg_match('/^[a-z0-9-]{1,40}$/', $key)) {
            return null;
        }

        $list = static fn (string $value, string $separator): array => array_values(array_filter(array_map('trim', explode($separator, $value)), static fn (string $item): bool => $item !== ''));
        $data = array_map('strtolower', $list((string) ($meta['data'] ?? 'company'), ','));
        $data = in_array('all', $data, true) ? self::DATA_SECTIONS : array_values(array_intersect(self::DATA_SECTIONS, $data));

        return [
            'key' => $key,
            'name' => mb_substr((string) ($meta['name'] ?? ucfirst($key) . ' Agent'), 0, 80),
            'priority' => (int) ($meta['priority'] ?? 0),
            'roles' => $list((string) ($meta['roles'] ?? ''), ','),
            'data' => $data,
            'summary' => mb_substr((string) ($meta['summary'] ?? ''), 0, 300),
            'examples' => array_slice($list((string) ($meta['examples'] ?? ''), '|'), 0, 6),
            'topics' => array_slice($list((string) ($meta['topics'] ?? ''), ','), 0, 80),
            'instructions' => mb_substr(trim($parts[2]), 0, self::MAX_INSTRUCTIONS),
        ];
    }

    /** Used only when the aiagents folder is missing: same as Saara before role agents. */
    private function builtInAgent(): array
    {
        return [
            'key' => 'saara',
            'name' => 'Saara AI',
            'priority' => 0,
            'roles' => [],
            'data' => self::DATA_SECTIONS,
            'summary' => '',
            'examples' => [],
            'topics' => [],
            'instructions' => '',
            'matched_role' => null,
        ];
    }

    private static function normalize(string $value): string
    {
        return trim(preg_replace('/\s+/', ' ', mb_strtolower($value)) ?? '');
    }
}
