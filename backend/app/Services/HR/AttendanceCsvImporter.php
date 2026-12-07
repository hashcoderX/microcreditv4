<?php

namespace App\Services\HR;

use App\Models\Attendance;
use App\Models\Employee;
use Illuminate\Support\Facades\DB;

/**
 * Reads an attendance CSV (system template or fingerprint machine export) and saves one row per employee per day.
 *
 * - Header names are matched loosely (Employee_ID / employee_code / Check_In / in_time …). Extra columns are ignored.
 * - Excel files with a BOM, comma / semicolon / tab separated files and blank lines are accepted.
 * - Dates: 2026-11-09, or day first 09/11/2026 = 9 November 2026 (owner decision 2026-12-04). Future dates are refused.
 * - Times: 08:30, 08:30:00, 8:30 AM. Night shift: out time earlier than in time = next day (22:00 → 06:00 = 8 hours).
 * - Status: present / late / half day / absent (any case). Empty status: present when there is an in time, else absent.
 * - Same employee + date again: the saved record is updated (upload again to correct mistakes). Nothing is duplicated.
 * - check only: shows what would be saved, saves nothing.
 */
class AttendanceCsvImporter
{
    private const COLUMN_ALIASES = [
        'employee_code' => ['employee_code', 'emp_code', 'employee_id', 'employee_no', 'emp_id', 'emp_no', 'staff_id', 'code'],
        'date' => ['date', 'attendance_date', 'work_date', 'day'],
        'in_time' => ['in_time', 'check_in', 'checkin', 'time_in', 'clock_in', 'in'],
        'out_time' => ['out_time', 'check_out', 'checkout', 'time_out', 'clock_out', 'out'],
        'status' => ['status', 'attendance_status'],
        'notes' => ['notes', 'note', 'remarks', 'remark', 'comment'],
    ];

    private const STATUS_ALIASES = [
        'present' => 'present', 'p' => 'present',
        'late' => 'late', 'l' => 'late',
        'halfday' => 'half_day', 'half' => 'half_day', 'hd' => 'half_day',
        'absent' => 'absent', 'a' => 'absent',
    ];

    /**
     * @return array<string, mixed>
     */
    public function import(string $path, bool $apply, string $today): array
    {
        $content = (string) file_get_contents($path);
        $content = preg_replace('/^\xEF\xBB\xBF/', '', $content) ?? $content;
        $lines = preg_split('/\r\n|\r|\n/', rtrim($content, "\r\n")) ?: [];

        // Header = first non-empty line.
        $headerLineNo = null;
        foreach ($lines as $index => $line) {
            if (trim($line) !== '') {
                $headerLineNo = $index;
                break;
            }
        }
        if ($headerLineNo === null) {
            return ['ok' => false, 'error' => 'The CSV file is empty.'];
        }

        $delimiter = $this->detectDelimiter($lines[$headerLineNo]);
        $rawHeader = str_getcsv($lines[$headerLineNo], $delimiter, '"', '');
        $header = array_map(fn ($name) => trim((string) preg_replace('/[^a-z0-9]+/', '_', strtolower(trim((string) $name))), '_'), $rawHeader);

        $columns = [];
        foreach (self::COLUMN_ALIASES as $field => $aliases) {
            foreach ($aliases as $alias) {
                $position = array_search($alias, $header, true);
                if ($position !== false) {
                    $columns[$field] = $position;
                    break;
                }
            }
        }

        if (!isset($columns['employee_code'], $columns['date'])) {
            $missing = array_values(array_diff(['employee_code', 'date'], array_keys($columns)));

            return [
                'ok' => false,
                'error' => 'Missing column(s): ' . implode(', ', $missing)
                    . '. The file needs an employee code column (employee_code or Employee_ID) and a Date column. Found: '
                    . implode(', ', array_filter(array_map('trim', $rawHeader))),
            ];
        }

        $employees = Employee::query()
            ->get(['id', 'employee_code', 'branch_id', 'tenant_id', 'status'])
            ->keyBy(fn (Employee $employee) => strtolower(trim((string) $employee->employee_code)));

        $errors = [];
        $errorRows = 0;
        $skippedRows = 0;
        $valid = [];
        $seen = [];

        for ($index = $headerLineNo + 1; $index < count($lines); $index++) {
            $lineNo = $index + 1;
            if (trim($lines[$index]) === '') {
                $skippedRows++;
                continue;
            }
            $cells = str_getcsv($lines[$index], $delimiter, '"', '');
            if (count(array_filter($cells, fn ($cell) => trim((string) $cell) !== '')) === 0) {
                $skippedRows++;
                continue;
            }

            $get = fn (string $field) => isset($columns[$field]) ? trim((string) ($cells[$columns[$field]] ?? '')) : '';
            $rowErrors = [];

            $code = $get('employee_code');
            $employee = $code !== '' ? ($employees[strtolower($code)] ?? null) : null;
            if ($code === '') {
                $rowErrors[] = 'employee code is empty';
            } elseif (!$employee) {
                $rowErrors[] = "employee code {$code} not found";
            }

            $dateRaw = $get('date');
            $date = $this->parseDate($dateRaw);
            if ($date === null) {
                $rowErrors[] = $dateRaw === '' ? 'date is empty' : "date \"{$dateRaw}\" is not valid (use 2026-11-09 or 09/11/2026)";
            } elseif ($date > $today) {
                $rowErrors[] = "date {$date} is in the future";
            }

            $inRaw = $get('in_time');
            $outRaw = $get('out_time');
            $inTime = $this->parseTime($inRaw);
            $outTime = $this->parseTime($outRaw);
            if ($inTime === false) {
                $rowErrors[] = "in time \"{$inRaw}\" is not valid";
            }
            if ($outTime === false) {
                $rowErrors[] = "out time \"{$outRaw}\" is not valid";
            }

            $statusRaw = $get('status');
            $statusKey = str_replace(['_', '-', ' '], '', strtolower($statusRaw));
            $status = $statusRaw === ''
                ? (is_string($inTime) ? 'present' : 'absent')
                : (self::STATUS_ALIASES[$statusKey] ?? null);
            if ($status === null) {
                $rowErrors[] = "status \"{$statusRaw}\" is not valid (use present, late, half day or absent)";
            }

            if ($rowErrors === [] && $employee && $date) {
                $key = $employee->id . '|' . $date;
                if (isset($seen[$key])) {
                    $rowErrors[] = "same employee and date as row {$seen[$key]}";
                } else {
                    $seen[$key] = $lineNo;
                }
            }

            if ($rowErrors !== []) {
                $errorRows++;
                if (count($errors) < 200) {
                    $errors[] = "Row {$lineNo}: " . implode('; ', $rowErrors);
                }
                continue;
            }

            $inTime = is_string($inTime) ? $inTime : null;
            $outTime = is_string($outTime) ? $outTime : null;
            $notes = $get('notes');

            $valid[] = [
                'employee' => $employee,
                'date' => $date,
                'in_time' => $inTime,
                'out_time' => $outTime,
                'work_hours' => $this->workHours($inTime, $outTime),
                'status' => $status,
                'notes' => $notes !== '' ? $notes : null,
            ];
        }

        $created = 0;
        $updated = 0;
        $unchanged = 0;
        $months = [];

        $save = function () use ($valid, $apply, &$created, &$updated, &$unchanged, &$months) {
            foreach ($valid as $row) {
                /** @var Employee $employee */
                $employee = $row['employee'];
                $values = [
                    'in_time' => $row['in_time'],
                    'out_time' => $row['out_time'],
                    'work_hours' => $row['work_hours'],
                    'status' => $row['status'],
                    'notes' => $row['notes'],
                ];

                $existing = Attendance::query()->where('employee_id', $employee->id)->whereDate('date', $row['date'])->first();
                if ($existing) {
                    $current = [
                        'in_time' => $existing->in_time ? substr((string) $existing->in_time, 0, 8) : null,
                        'out_time' => $existing->out_time ? substr((string) $existing->out_time, 0, 8) : null,
                        'work_hours' => $existing->work_hours !== null ? round((float) $existing->work_hours, 2) : null,
                        'status' => $existing->status,
                        'notes' => $existing->notes !== null && $existing->notes !== '' ? $existing->notes : null,
                    ];
                    if ($current == $values) {
                        $unchanged++;
                    } else {
                        $updated++;
                        if ($apply) {
                            $existing->update($values);
                        }
                    }
                } else {
                    $created++;
                    if ($apply) {
                        Attendance::query()->create($values + [
                            'tenant_id' => 1, // same default tenant as the rest of HR
                            'branch_id' => $employee->branch_id,
                            'employee_id' => $employee->id,
                            'date' => $row['date'],
                        ]);
                    }
                }

                $monthKey = substr($row['date'], 0, 7) . '|' . (int) $employee->branch_id;
                $months[$monthKey]['month_year'] = substr($row['date'], 0, 7);
                $months[$monthKey]['branch_id'] = (int) $employee->branch_id;
                $months[$monthKey]['rows'] = ($months[$monthKey]['rows'] ?? 0) + 1;
                $months[$monthKey]['employee_ids'][$employee->id] = true;
            }
        };

        if ($apply) {
            DB::transaction($save);
        } else {
            $save();
        }

        $branchNames = DB::table('companies')
            ->whereIn('id', array_unique(array_column($months, 'branch_id')))
            ->pluck('name', 'id');

        $monthList = array_values(array_map(fn ($month) => [
            'month_year' => $month['month_year'],
            'branch_id' => $month['branch_id'],
            'branch_name' => $branchNames[$month['branch_id']] ?? ('Branch #' . $month['branch_id']),
            'rows' => $month['rows'],
            'employees' => count($month['employee_ids']),
        ], $months));
        usort($monthList, fn ($a, $b) => [$a['month_year'], $a['branch_name']] <=> [$b['month_year'], $b['branch_name']]);

        $usedColumns = [];
        foreach ($columns as $field => $position) {
            $usedColumns[$field] = trim((string) ($rawHeader[$position] ?? ''));
        }

        return [
            'ok' => true,
            'check_only' => !$apply,
            'created_records' => $created,
            'updated_records' => $updated,
            'unchanged_records' => $unchanged,
            'skipped_rows' => $skippedRows,
            'error_rows' => $errorRows,
            'errors' => $errors,
            'months' => $monthList,
            'columns_used' => $usedColumns,
        ];
    }

    private function detectDelimiter(string $headerLine): string
    {
        $counts = [',' => substr_count($headerLine, ','), ';' => substr_count($headerLine, ';'), "\t" => substr_count($headerLine, "\t")];
        arsort($counts);

        return (string) array_key_first($counts);
    }

    /** Y-m-d / Y/m/d, or day first d/m/Y, d-m-Y, d.m.Y (a time part after the date is ignored). */
    private function parseDate(string $raw): ?string
    {
        $raw = trim($raw);
        if ($raw === '') {
            return null;
        }

        if (preg_match('/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})(?:[ T].*)?$/', $raw, $m)) {
            [$year, $month, $day] = [(int) $m[1], (int) $m[2], (int) $m[3]];
        } elseif (preg_match('/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})(?:\s.*)?$/', $raw, $m)) {
            [$day, $month, $year] = [(int) $m[1], (int) $m[2], (int) $m[3]];
        } elseif (preg_match('/^(\d{1,2})[- ]([A-Za-z]{3,9})[- ,]+(\d{4})$/', $raw, $m)) {
            $monthNumber = date_parse($m[2] . ' 1 2000')['month'] ?? false;
            if (!$monthNumber) {
                return null;
            }
            [$day, $month, $year] = [(int) $m[1], (int) $monthNumber, (int) $m[3]];
        } else {
            return null;
        }

        if ($year < 2000 || !checkdate($month, $day, $year)) {
            return null;
        }

        return sprintf('%04d-%02d-%02d', $year, $month, $day);
    }

    /** @return string|false|null "H:i:s", false when not valid, null when empty. */
    private function parseTime(string $raw): string|false|null
    {
        $raw = trim($raw);
        if ($raw === '' || $raw === '-' || $raw === '--') {
            return null;
        }

        if (!preg_match('/(?:^|\s)(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp]\.?[Mm]\.?)?$/', $raw, $m)) {
            return false;
        }

        $hour = (int) $m[1];
        $minute = (int) $m[2];
        $second = isset($m[3]) && $m[3] !== '' ? (int) $m[3] : 0;
        $meridiem = strtolower(str_replace('.', '', $m[4] ?? ''));
        if ($meridiem !== '') {
            if ($hour < 1 || $hour > 12) {
                return false;
            }
            if ($meridiem === 'pm' && $hour < 12) {
                $hour += 12;
            }
            if ($meridiem === 'am' && $hour === 12) {
                $hour = 0;
            }
        }
        if ($hour > 23 || $minute > 59 || $second > 59) {
            return false;
        }

        return sprintf('%02d:%02d:%02d', $hour, $minute, $second);
    }

    /** Hours between in and out. Out earlier than in = the next day (night shift). */
    private function workHours(?string $inTime, ?string $outTime): ?float
    {
        if ($inTime === null || $outTime === null) {
            return null;
        }

        $toMinutes = static fn (string $time) => ((int) substr($time, 0, 2)) * 60 + (int) substr($time, 3, 2);
        $minutes = $toMinutes($outTime) - $toMinutes($inTime);
        if ($minutes < 0) {
            $minutes += 24 * 60;
        }

        return round($minutes / 60, 2);
    }
}
