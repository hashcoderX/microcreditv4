<?php

namespace App\Services\Documents;

use Carbon\Carbon;
use Illuminate\Support\Facades\Process;

/**
 * Reads customer ID documents (National ID, passport, driving licence) ON THIS SERVER with Tesseract OCR.
 *
 * Privacy (project rule 9, owner decision 2026-12-29): the document never leaves the server.
 * No outside service is called, the file is not stored and the text is not logged.
 *
 * Sri Lankan NIC numbers:
 * - old: 9 digits + V or X (e.g. 851234567V): YY, day of year (3), serial
 * - new: 12 digits (e.g. 198512345678): YYYY, day of year (3), serial
 * Day of year + 500 = female. The NIC counts every year as a leap year (Feb always has 29 days).
 */
class IdDocumentReader
{
    public function binary(): string
    {
        $configured = trim((string) config('services.tesseract.path', ''));
        if ($configured !== '') {
            return $configured;
        }

        $windowsDefault = 'C:\\Program Files\\Tesseract-OCR\\tesseract.exe';

        return is_file($windowsDefault) ? $windowsDefault : 'tesseract';
    }

    public function isAvailable(): bool
    {
        $result = Process::timeout(10)->run([$this->binary(), '--version']);

        return $result->successful();
    }

    /**
     * Text Tesseract reads from the image (English). Throws when the reader cannot run.
     * $psm = Tesseract page layout mode (null = automatic; 6 = one block, keeps table rows on one line).
     */
    public function readText(string $imagePath, ?int $psm = null): string
    {
        $command = [$this->binary(), $imagePath, 'stdout', '-l', 'eng'];
        if ($psm !== null) {
            $command[] = '--psm';
            $command[] = (string) $psm;
        }

        $result = Process::timeout(60)->run($command);
        if (!$result->successful()) {
            throw new \RuntimeException('The document reader could not read this file.');
        }

        return (string) $result->output();
    }

    /**
     * Data found in the text. Nothing is guessed: a field the text does not show stays null.
     *
     * @return array{nic: ?array, birth_date: ?string, gender: ?string, other_nics: list<string>, name: ?string, address: ?string, passport_no: ?string, warnings: list<string>}
     */
    public static function parse(string $text): array
    {
        $text = str_replace("\r", '', $text);
        $lines = array_values(array_filter(array_map(static fn ($line) => trim(preg_replace('/\s+/', ' ', $line)), explode("\n", $text)), static fn ($line) => $line !== ''));
        $warnings = [];

        $candidates = array_map(static fn (array $token) => $token['value'], self::nicTokens($text));
        foreach (explode("\n", strtoupper($text)) as $mrzLine) {
            $mrzLine = str_replace(' ', '', trim($mrzLine));
            if (strlen($mrzLine) >= 42 && preg_match('/^[A-Z0-9<]{9}\d[A-Z]{3}\d{6}/', $mrzLine)) {
                $personal = trim(substr($mrzLine, 28, 14), '<');
                if (preg_match('/^\d{9}[VX]$/', $personal) || preg_match('/^(19|20)\d{10}$/', $personal)) {
                    $candidates[] = $personal;
                }
            }
        }
        $candidates = array_values(array_unique($candidates));

        $nic = null;
        foreach ($candidates as $candidate) {
            $details = self::nicDetails($candidate);
            if ($details !== null && $details['valid']) {
                $nic = $details;
                break;
            }
        }
        if ($nic === null && $candidates !== []) {
            $nic = self::nicDetails($candidates[0]);
            $warnings[] = 'The NIC number found does not look valid. Please check it against the document.';
        }
        $otherNics = array_values(array_filter($candidates, static fn ($c) => $nic === null || $c !== $nic['value']));

        // Passport machine-readable lines (MRZ): P<LKASURNAME<<GIVEN<NAMES  /  N1234567<8LKA...
        // Any issuing country (OCR often misreads the 3 letters, and reads "<" as K).
        $passportNo = null;
        $name = null;
        $mrzBirthDate = null;
        $mrzGender = null;
        foreach ($lines as $index => $line) {
            $compact = strtoupper(str_replace(' ', '', $line));
            if (preg_match('/^P[<K]?[A-Z0-9]{3}([A-Z<]*<<[A-Z<]+)$/', $compact, $m)) {
                $parts = explode('<<', trim($m[1], '<'), 2);
                $clean = static function (string $value): string {
                    $words = array_filter(explode(' ', str_replace('<', ' ', $value)), static fn ($w) => $w !== '' && !preg_match('/^K{2,}$/', $w));

                    return implode(' ', $words);
                };
                $surname = $clean($parts[0] ?? '');
                $given = $clean($parts[1] ?? '');
                $name = trim($given . ' ' . $surname) ?: null;

                $next = strtoupper(str_replace(' ', '', $lines[$index + 1] ?? ''));
                // Line 2: document no (9), check, nationality (3), birth YYMMDD, check, sex.
                if (preg_match('/^([A-Z0-9<]{9})\d[A-Z0-9<]{3}(\d{2})(\d{2})(\d{2})\d([MF<])/', $next, $p)) {
                    $passportNo = rtrim($p[1], '<') ?: null;
                    $yy = (int) $p[2];
                    $century = $yy > (int) date('y') ? 1900 : 2000;
                    if (checkdate((int) $p[3], (int) $p[4], $century + $yy)) {
                        $mrzBirthDate = sprintf('%04d-%02d-%02d', $century + $yy, (int) $p[3], (int) $p[4]);
                    }
                    $mrzGender = $p[5] === 'F' ? 'female' : ($p[5] === 'M' ? 'male' : null);
                }
                break;
            }
        }

        // Labelled fields: "Name: ..." / "Address ..." (value on the same line, or on the next line).
        $valueAfter = static function (array $labels, int $maxLines) use ($lines): ?string {
            foreach ($lines as $index => $line) {
                foreach ($labels as $label) {
                    if (!preg_match('/^(?:\d+\.?\s*)?' . $label . '\b\s*[:.\-]?\s*(.*)$/i', $line, $m)) {
                        continue;
                    }
                    $parts = [];
                    $same = trim($m[1]);
                    if ($same !== '') {
                        $parts[] = $same;
                    }
                    for ($i = 1; count($parts) < $maxLines && isset($lines[$index + $i]); $i++) {
                        $next = $lines[$index + $i];
                        if (preg_match('/^(?:\d+\.?\s*)?(name|address|date|sex|gender|nic|no\b|place|signature|issue|expiry|blood)/i', $next)) {
                            break;
                        }
                        $parts[] = $next;
                    }
                    $parts = array_values(array_filter(array_map(static fn ($part) => trim($part, " ,.:-"), $parts), static fn ($part) => $part !== ''));
                    $value = trim(preg_replace('/\s+/', ' ', implode(', ', $parts)), " ,.:-");

                    return $value !== '' ? $value : null;
                }
            }

            return null;
        };

        $name ??= $valueAfter(['full name', 'name', 'surname'], 1);
        $address = $valueAfter(['permanent address', 'address'], 3);

        if ($name === null) {
            $warnings[] = 'No name found. Sinhala / Tamil text is not read yet; check the document.';
        }
        if ($nic === null) {
            $warnings[] = 'No NIC number found.';
        }

        return [
            'nic' => $nic,
            'birth_date' => ($nic['valid'] ?? false) ? $nic['birth_date'] : $mrzBirthDate,
            'gender' => ($nic['valid'] ?? false) ? $nic['gender'] : $mrzGender,
            'other_nics' => $otherNics,
            'name' => $name,
            'address' => $address,
            'passport_no' => $passportNo,
            'warnings' => $warnings,
        ];
    }

    /**
     * NIC-number-like words in the text, in reading order: the word as written ("raw") and the cleaned number ("value").
     * OCR often reads 0 as O and 1 as I/l inside numbers: that is fixed only inside number-like words.
     *
     * @return list<array{raw: string, value: string}>
     */
    public static function nicTokens(string $text): array
    {
        $tokens = [];
        foreach (preg_split('/[^A-Za-z0-9]+/', $text) as $word) {
            if (strlen($word) < 10 || strlen($word) > 13) {
                continue;
            }
            if (preg_match_all('/\d/', $word) < 8) {
                continue;
            }
            $fixed = strtoupper($word);
            $last = substr($fixed, -1);
            $body = strtr(substr($fixed, 0, -1), ['O' => '0', 'D' => '0', 'I' => '1', 'L' => '1', '|' => '1', 'S' => '5', 'B' => '8']);
            $last = in_array($last, ['V', 'X'], true) ? $last : strtr($last, ['O' => '0', 'I' => '1', 'L' => '1', 'S' => '5', 'B' => '8']);
            $fixed = $body . $last;
            if (preg_match('/^\d{9}[VX]$/', $fixed) || preg_match('/^(19|20)\d{10}$/', $fixed)) {
                $tokens[] = ['raw' => $word, 'value' => $fixed];
            }
        }

        return $tokens;
    }

    /**
     * Birth date and gender from a Sri Lankan NIC number. Null when the text is not a NIC number.
     *
     * @return array{value: string, format: string, birth_date: ?string, gender: ?string, valid: bool}|null
     */
    public static function nicDetails(string $nic): ?array
    {
        $nic = strtoupper(trim($nic));
        if (preg_match('/^(\d{2})(\d{3})\d{4}[VX]$/', $nic, $m)) {
            $format = 'old';
            $year = 1900 + (int) $m[1];
            $days = (int) $m[2];
        } elseif (preg_match('/^((?:19|20)\d{2})(\d{3})\d{5}$/', $nic, $m)) {
            $format = 'new';
            $year = (int) $m[1];
            $days = (int) $m[2];
        } else {
            return null;
        }

        $gender = 'male';
        if ($days > 500) {
            $gender = 'female';
            $days -= 500;
        }

        $birthDate = null;
        $valid = $days >= 1 && $days <= 366;
        if ($valid) {
            // NIC day numbers follow a leap-year calendar: work out month/day on 2000 (a leap year).
            $monthDay = Carbon::create(2000, 1, 1)->addDays($days - 1);
            $isLeap = ($year % 4 === 0 && $year % 100 !== 0) || $year % 400 === 0;
            if ($monthDay->month === 2 && $monthDay->day === 29 && !$isLeap) {
                $valid = false;
            } else {
                $birthDate = sprintf('%04d-%02d-%02d', $year, $monthDay->month, $monthDay->day);
            }
        }

        return [
            'value' => $nic,
            'format' => $format,
            'birth_date' => $birthDate,
            'gender' => $valid ? $gender : null,
            'valid' => $valid,
        ];
    }
}
