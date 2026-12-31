<?php

namespace App\Services\Documents;

/**
 * Finds customers (name, NIC, phone) in the OCR text of one image, for "Import customers from image".
 *
 * The text comes from IdDocumentReader (Tesseract, on this server). Nothing is sent to an outside service.
 * Nothing is guessed: a value the text does not show stays null, and staff check every row before saving.
 *
 * Two kinds of image are understood:
 * - a list / register sheet: one customer per line ("1. K.A. Perera  851234567V  0771234567");
 *   a name on the line above, or a phone on the line below, is joined to the row;
 * - one ID card: name (and address) from the card labels, NIC from the card. The phone is then typed in by staff.
 */
class CustomerListReader
{
    /** Words that are labels or headings, not part of a name. */
    private const LABEL_WORDS = [
        'name', 'names', 'full', 'customer', 'nic', 'no', 'id', 'number', 'tel', 'tp', 'phone', 'mobile', 'mob',
        'contact', 'nic/no', 'national', 'card', 'identity', 'mr', 'mrs', 'miss', 'ms',
    ];

    /**
     * @return list<array{name: ?string, nic: ?string, phone: ?string, other_phones: list<string>, address: ?string, line: string}>
     */
    public static function rows(string $text): array
    {
        $text = str_replace("\r", '', $text);
        $lines = array_values(array_filter(
            array_map(static fn ($line) => trim(preg_replace('/\s+/', ' ', $line)), explode("\n", $text)),
            static fn ($line) => $line !== ''
        ));

        $rows = [];
        $usedLines = [];
        foreach ($lines as $index => $line) {
            $tokens = IdDocumentReader::nicTokens($line);
            if ($tokens === []) {
                continue;
            }

            $token = $tokens[0];
            foreach ($tokens as $candidate) {
                $details = IdDocumentReader::nicDetails($candidate['value']);
                if ($details !== null && $details['valid']) {
                    $token = $candidate;
                    break;
                }
            }

            $rest = self::removeFirst($line, $token['raw']);
            [$phones, $rest] = self::takePhones($rest);
            $name = self::cleanName($rest);
            $usedLines[$index] = true;

            // Two-line layout: the name on the line above (a line with no NIC and no phone of its own).
            if ($name === null && $index > 0 && !isset($usedLines[$index - 1])) {
                $above = $lines[$index - 1];
                [$abovePhones] = self::takePhones($above);
                if (IdDocumentReader::nicTokens($above) === [] && $abovePhones === []) {
                    $name = self::cleanName($above);
                    if ($name !== null) {
                        $usedLines[$index - 1] = true;
                    }
                }
            }

            // Phone on the line below (a line with no NIC).
            if ($phones === [] && isset($lines[$index + 1]) && IdDocumentReader::nicTokens($lines[$index + 1]) === []) {
                [$belowPhones, $belowRest] = self::takePhones($lines[$index + 1]);
                if ($belowPhones !== [] && self::cleanName($belowRest) === null) {
                    $phones = $belowPhones;
                    $usedLines[$index + 1] = true;
                }
            }

            $rows[$index] = [
                'name' => $name,
                'nic' => $token['value'],
                'phone' => $phones[0] ?? null,
                'other_phones' => array_values(array_slice($phones, 1)),
                'address' => null,
                'line' => mb_substr($line, 0, 300),
            ];
        }

        // A line with a name and a phone but no NIC: kept, so staff can type the NIC in.
        foreach ($lines as $index => $line) {
            if (isset($usedLines[$index]) || IdDocumentReader::nicTokens($line) !== []) {
                continue;
            }
            [$phones, $rest] = self::takePhones($line);
            $name = self::cleanName($rest);
            if ($phones === [] || $name === null) {
                continue;
            }
            $rows[$index] = [
                'name' => $name,
                'nic' => null,
                'phone' => $phones[0],
                'other_phones' => array_values(array_slice($phones, 1)),
                'address' => null,
                'line' => mb_substr($line, 0, 300),
            ];
        }
        ksort($rows);
        $rows = array_values($rows);

        // One ID card: the card labels give the name and address.
        if (count($rows) === 1 && $rows[0]['nic'] !== null) {
            $card = IdDocumentReader::parse($text);
            if (($card['nic']['value'] ?? null) === $rows[0]['nic']) {
                if ($card['name'] !== null && ($rows[0]['name'] === null || mb_strlen($rows[0]['name']) < 4)) {
                    $rows[0]['name'] = self::cleanName($card['name']) ?? $rows[0]['name'];
                }
                $rows[0]['address'] = $card['address'];
                if ($rows[0]['phone'] === null) {
                    $withoutNics = $text;
                    foreach (IdDocumentReader::nicTokens($text) as $nicToken) {
                        $withoutNics = str_replace($nicToken['raw'], ' ', $withoutNics);
                    }
                    [$phones] = self::takePhones($withoutNics);
                    $rows[0]['phone'] = $phones[0] ?? null;
                }
            }
        }

        return $rows;
    }

    /**
     * Sri Lankan phone number as stored in the system (0XXXXXXXXX), or null.
     * Accepts 0771234567, 077 123 4567, 077-1234567, +94771234567, 94771234567, 771234567.
     */
    public static function normalizePhone(string $value): ?string
    {
        $digits = preg_replace('/\D/', '', strtr($value, ['O' => '0', 'o' => '0', 'I' => '1', 'l' => '1', '|' => '1']));
        if (preg_match('/^0[1-9]\d{8}$/', $digits)) {
            return $digits;
        }
        if (preg_match('/^94([1-9]\d{8})$/', $digits, $m)) {
            return '0' . $m[1];
        }
        if (preg_match('/^7\d{8}$/', $digits)) {
            return '0' . $digits;
        }

        return null;
    }

    /**
     * Phone numbers in the text (in reading order) and the text without them.
     *
     * @return array{0: list<string>, 1: string}
     */
    private static function takePhones(string $text): array
    {
        $phones = [];
        $rest = preg_replace_callback(
            '/(?<![A-Za-z0-9])\+?[0-9Oo][0-9OoIl|\s\-]{7,16}[0-9Oo](?![A-Za-z0-9])/',
            static function (array $m) use (&$phones): string {
                $digits = preg_replace('/\D/', '', strtr($m[0], ['O' => '0', 'o' => '0', 'I' => '1', 'l' => '1', '|' => '1']));
                if (strlen($digits) > 13) {
                    return $m[0];
                }
                // A row number may be in front ("1 0771234567"): look for the phone at the end of the digits.
                // Only when the digits are split by a space or dash, so a NIC number is never read as a phone.
                $phone = self::normalizePhone($digits);
                if ($phone === null && preg_match('/[\s\-]/', trim($m[0])) && preg_match('/(?:94|0)[1-9]\d{8}$/', $digits, $inner)) {
                    $phone = self::normalizePhone($inner[0]);
                }
                if ($phone === null) {
                    return $m[0];
                }
                $phones[] = $phone;

                return ' ';
            },
            $text
        );

        return [array_values(array_unique($phones)), (string) $rest];
    }

    /** A person's name from the leftover text of a row, or null when no name is left. */
    private static function cleanName(string $text): ?string
    {
        // Keep letters, dots, apostrophes and hyphens; drop numbers, table lines and labels.
        $text = preg_replace('/[^\p{L}.\'\-\s]/u', ' ', $text);
        $words = array_filter(
            preg_split('/\s+/', trim((string) $text)),
            static function (string $word): bool {
                $plain = strtolower(trim($word, ".'-"));
                if ($plain === '') {
                    return false;
                }

                return !in_array($plain, self::LABEL_WORDS, true);
            }
        );
        $name = trim(preg_replace('/\s+/', ' ', implode(' ', $words)), " .'-");
        $name = preg_replace('/\s*\.\s*/', '.', $name);
        $name = preg_replace('/\.(?=\p{L}{2,})/u', '. ', (string) $name);

        if ($name === null || preg_match_all('/\p{L}/u', $name) < 3) {
            return null;
        }

        return mb_substr(trim($name), 0, 255);
    }

    private static function removeFirst(string $haystack, string $needle): string
    {
        $position = strpos($haystack, $needle);

        return $position === false ? $haystack : substr_replace($haystack, ' ', $position, strlen($needle));
    }
}
