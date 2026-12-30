<?php

namespace App\Services\AI;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Throwable;

/**
 * The "database map" Saara AI uses for its Database skill (same rules as document/ER_DIAGRAM.md).
 *
 * Built from the live database STRUCTURE (information_schema: tables, columns, foreign keys)
 * and the Eloquent models (belongsTo / hasMany). It never reads table rows, so no customer
 * data is in it (project rule 9).
 *
 * Cached for a day; a new migration or table builds a fresh map.
 */
class DatabaseSchemaKnowledge
{
    /** Tables Laravel uses for itself. */
    private const FRAMEWORK = ['cache', 'cache_locks', 'jobs', 'job_batches', 'failed_jobs', 'migrations', 'sessions', 'password_reset_tokens', 'personal_access_tokens', 'test'];

    /** Columns that point to a table by name only (no foreign key, no model relation). */
    private const BY_NAME = [
        'branch_id' => 'companies', 'tenant_id' => 'companies', 'actor_branch_id' => 'companies',
        'user_id' => 'users', 'actor_user_id' => 'users', 'branch_manager_user_id' => 'users', 'updated_by_user_id' => 'users',
        'collector_id' => 'users', 'created_by' => 'users',
        'responsible_officer_employee_id' => 'employees', 'restores_log_id' => 'activity_logs',
    ];

    /** Columns whose target table is chosen by another column. */
    private const POLYMORPHIC = [
        'activity_logs.subject_id' => 'subject_type',
        'accounting_loan_extra_charges.source_loan_id' => 'product_type',
        'mf_holiday_loan_date_shifts.loan_id' => 'loan_type',
        'personal_access_tokens.tokenable_id' => 'tokenable_type',
    ];

    private const NOTES = [
        'Branches are rows in the companies table: every branch_id and tenant_id points to companies.id.',
        'Microfinance loan status (mf_loan_requests.status): requested = in approval, approved = ACTIVE loan (customer is paying), released = PAID OFF, hold = paused, closed/rejected = ended.',
        'Microfinance customer owes = refundable_amount - total collected. loan_balance is capital only. Collections: capital_amount + interest_amount + penalty_amount = collected_amount.',
        'finances.refund_amount is the total contract payable (not a refund). finances.balance_amount is already net of payments.',
        'Payments use soft delete (deleted_at). A row with deleted_at set is cancelled and must be left out of totals.',
        'Mortgage interest follows mortgages.interest_type (fixed uses mortgage_schedules; reducing uses the capital left).',
        'Holidays: mf_holidays (active rows) are closed days. Schedule dates shifted by a holiday are in mf_holiday_loan_date_shifts.',
    ];

    public function text(): string
    {
        try {
            $database = DB::connection()->getDatabaseName();
            $version = DB::selectOne('select (select count(*) from information_schema.tables where table_schema = ?) as t, (select count(*) from information_schema.columns where table_schema = ?) as c', [$database, $database]);
            $migrations = DB::table('migrations')->count();
            $key = 'saara_db_map:v1:'.md5($database.'|'.$version->t.'|'.$version->c.'|'.$migrations);

            return Cache::remember($key, now()->addDay(), fn () => $this->build($database));
        } catch (Throwable $e) {
            Log::warning('Saara database map could not be built', ['error' => $e->getMessage()]);

            return '';
        }
    }

    private function build(string $database): string
    {
        $columns = [];
        foreach (DB::select('select table_name as t, column_name as c, column_type as ty, column_key as k from information_schema.columns where table_schema = ? order by table_name, ordinal_position', [$database]) as $row) {
            $columns[$row->t][] = ['name' => $row->c, 'type' => strtolower($row->ty), 'key' => $row->k];
        }

        // link key "table.column" => [parent table, enforced?]
        $links = [];
        foreach (DB::select('select table_name as t, column_name as c, referenced_table_name as rt from information_schema.key_column_usage where table_schema = ? and referenced_table_name is not null', [$database]) as $row) {
            $links["{$row->t}.{$row->c}"] = [$row->rt, true];
        }
        $hasColumn = fn (string $table, string $column) => collect($columns[$table] ?? [])->contains('name', $column);
        $addLink = function (string $table, string $column, ?string $parent) use (&$links, $columns, $hasColumn) {
            if ($parent && isset($columns[$table], $columns[$parent]) && $hasColumn($table, $column) && !isset($links["$table.$column"])) {
                $links["$table.$column"] = [$parent, false];
            }
        };

        foreach ($this->modelRelations() as $relation) {
            [$type, $table, $relatedTable, $foreignKey, $ownerClass] = $relation;
            if ($type === 'belongsTo') {
                $addLink($table, $foreignKey, $relatedTable);
            } else {
                // hasMany / hasOne: the key is on the related table.
                $addLink($relatedTable, $foreignKey ?? Str::snake($ownerClass).'_id', $table);
            }
        }
        foreach ($columns as $table => $cols) {
            foreach ($cols as $column) {
                if (!isset(self::POLYMORPHIC["$table.{$column['name']}"]) && isset(self::BY_NAME[$column['name']])) {
                    $addLink($table, $column['name'], self::BY_NAME[$column['name']]);
                }
            }
        }

        $byModule = [];
        foreach (array_keys($columns) as $table) {
            if (in_array($table, self::FRAMEWORK, true)) {
                continue;
            }
            $byModule[$this->moduleOf($table)][] = $table;
        }

        $lines = [
            'DATABASE MAP of this system (MySQL). Same as the ER diagram in document/ER_DIAGRAM.md.',
            'Format: table(column, column→parent_table, column→parent_table*, ...). → = points to parent_table.id. * = link not enforced by a database foreign key. enum values are in brackets.',
            'Notes:',
        ];
        foreach (self::NOTES as $note) {
            $lines[] = '- '.$note;
        }
        foreach ($byModule as $module => $tables) {
            $lines[] = '';
            $lines[] = "## $module";
            foreach ($tables as $table) {
                $parts = [];
                foreach ($columns[$table] as $column) {
                    $name = $column['name'];
                    $part = $name;
                    if (isset($links["$table.$name"])) {
                        [$parent, $enforced] = $links["$table.$name"];
                        $part .= '→'.$parent.($enforced ? '' : '*');
                    } elseif (isset(self::POLYMORPHIC["$table.$name"])) {
                        $part .= '→(table chosen by '.self::POLYMORPHIC["$table.$name"].')';
                    } elseif ($column['key'] === 'PRI') {
                        $part .= ' PK';
                    } elseif (str_starts_with($column['type'], 'enum(')) {
                        $part .= '['.str_replace(["'", ','], ['', '|'], substr($column['type'], 5, -1)).']';
                    } elseif (str_starts_with($column['type'], 'decimal')) {
                        $part .= ':money';
                    } elseif (in_array($column['type'], ['date', 'datetime', 'timestamp'], true)) {
                        $part .= ':'.$column['type'];
                    }
                    $parts[] = $part;
                }
                $lines[] = $table.'('.implode(', ', $parts).')';
            }
        }

        return implode("\n", $lines);
    }

    /**
     * Reads belongsTo / hasMany / hasOne from the model files.
     *
     * @return list<array{0: string, 1: string, 2: string, 3: ?string, 4: string}> [type, model table, related table, foreign key, model class]
     */
    private function modelRelations(): array
    {
        $tables = [];
        $sources = [];
        foreach (glob(app_path('Models/*.php')) ?: [] as $file) {
            $class = basename($file, '.php');
            $fqcn = 'App\\Models\\'.$class;
            try {
                if (!class_exists($fqcn) || !is_subclass_of($fqcn, \Illuminate\Database\Eloquent\Model::class)) {
                    continue;
                }
                $tables[$class] = (new $fqcn())->getTable();
                $sources[$class] = (string) file_get_contents($file);
            } catch (Throwable) {
                continue;
            }
        }

        $relations = [];
        foreach ($sources as $class => $source) {
            preg_match_all('/function\s+(\w+)\s*\([^)]*\)[^{]*\{(.*?)\n    \}/s', $source, $methods, PREG_SET_ORDER);
            foreach ($methods as $method) {
                preg_match_all('/\$this->(belongsTo|hasMany|hasOne)\(\s*\\\\?([\w\\\\]+)::class\s*(?:,\s*[\'"]([^\'"]+)[\'"])?/', $method[2], $found, PREG_SET_ORDER);
                foreach ($found as $match) {
                    $related = class_basename($match[2]);
                    if (!isset($tables[$related])) {
                        continue;
                    }
                    $foreignKey = ($match[3] ?? '') !== '' ? $match[3] : null;
                    if ($match[1] === 'belongsTo' && $foreignKey === null) {
                        $foreignKey = Str::snake($method[1]).'_id';
                    }
                    $relations[] = [$match[1], $tables[$class], $tables[$related], $foreignKey, $class];
                }
            }
        }

        return $relations;
    }

    private function moduleOf(string $table): string
    {
        return match (true) {
            in_array($table, ['users', 'roles', 'permissions', 'role_permissions', 'user_roles', 'companies', 'system_settings', 'user_dashboard_widgets', 'user_notifications', 'activity_logs', 'sms_message_logs'], true) => 'Core, Users & Security',
            in_array($table, ['customers', 'customer_documents', 'company_document_templates', 'document_template_fields'], true) => 'Customers & Document Templates',
            str_starts_with($table, 'mf_') || $table === 'loan_penalty_rules' => 'Microfinance Loans',
            in_array($table, ['loan_products', 'loan_requests', 'loan_request_collections', 'loan_request_documents', 'draft_loans'], true) => 'General Loan Requests (older module)',
            str_starts_with($table, 'finance') => 'Finance (Vehicle Leasing / Speed Draft)',
            str_starts_with($table, 'mortgage') => 'Mortgages',
            str_starts_with($table, 'savings_') => 'Savings',
            str_starts_with($table, 'accounting_') || $table === 'company_accounts' || str_starts_with($table, 'employee_wallet') => 'Accounting & Wallets',
            str_starts_with($table, 'candidate') => 'Recruitment (Candidates)',
            in_array($table, ['employees', 'employee_allowances_deductions', 'employee_documents', 'employee_educations', 'employee_experiences', 'departments', 'designations', 'attendance', 'leaves', 'leave_types', 'payrolls', 'company_leadership_assignments'], true) => 'HR & Payroll',
            default => 'Other',
        };
    }
}
