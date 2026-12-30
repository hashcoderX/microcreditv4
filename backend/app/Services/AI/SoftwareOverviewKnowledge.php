<?php

namespace App\Services\AI;

/**
 * The software overview Saara AI uses to explain features, pages and how the system works.
 *
 * Source: document/SOFTWARE_OVERVIEW.md (one source of truth: update that file and Saara
 * knows the change straight away). It describes the software only, no customer data.
 * If the file is missing on a server, Saara still works, just without this knowledge.
 */
class SoftwareOverviewKnowledge
{
    /** Enough for the whole overview; a much bigger file is cut so cost stays small. */
    private const MAX_CHARS = 40000;

    public function path(): string
    {
        return base_path('../document/SOFTWARE_OVERVIEW.md');
    }

    public function text(): string
    {
        $path = $this->path();
        if (!is_file($path) || !is_readable($path)) {
            return '';
        }

        $text = trim((string) file_get_contents($path));

        return mb_substr($text, 0, self::MAX_CHARS);
    }
}
