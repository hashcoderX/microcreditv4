<?php

namespace App\Services\ActivityLog;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Throwable;

/**
 * Which API calls delete data, and how to describe each one in the activity log.
 * One entry per route (see document/DELETE_FUNCTIONS_AND_ACTIVITY_LOG.md, section 3).
 *
 * Entry keys:
 *  - module, action, severity (critical = money / loan / customer / system, normal = staff / setup)
 *  - noun:    what is deleted, in plain words ("microfinance payment")
 *  - table / param: the table and the route parameter that holds the record id
 *  - label:   fn(array $row): string – short name of the record (loan code, receipt no …), no NIC
 *  - details: fn(array $row): string – extra words for the description (amount, date …)
 *  - amount:  fn(array $row): ?float – money removed / affected
 *  - related: [name => SQL with one "?" for the record id] – linked rows that go with it
 *  - snapshot: fn(Request $request): array – for actions without one record (reset, settings)
 *
 * Everything is read BEFORE the delete runs, so the log keeps what was removed.
 */
class DeleteActivityMap
{
    /** Personal / technical deletes that are not logged (own notifications, own dashboard layout). */
    private const IGNORED_ROUTES = ['api/notifications/read', 'api/dashboard/widgets'];

    public static function forRequest(Request $request): ?array
    {
        $route = $request->route();
        if (!$route) {
            return null;
        }

        $uri = $route->uri();
        if (in_array($uri, self::IGNORED_ROUTES, true)) {
            return null;
        }

        $definitions = self::definitions();
        $definition = $definitions[$request->method() . ' ' . $uri] ?? null;

        // Safety net: any other DELETE route is still logged with a plain description.
        if ($definition === null && $request->isMethod('DELETE') && str_starts_with($uri, 'api/')) {
            $definition = [
                'module' => 'other',
                'action' => 'record.deleted',
                'severity' => 'normal',
                'noun' => 'record',
            ];
        }

        if ($definition === null) {
            return null;
        }

        $definition['key'] = $request->method() . ' ' . $uri;

        return $definition;
    }

    /**
     * Read the record (and linked counts) before the delete.
     *
     * @return array{subject_type: ?string, subject_id: ?string, subject_label: ?string, branch_id: ?int,
     *               description: string, before: mixed, related: ?array, amount_impact: ?float}
     */
    public static function capture(Request $request, array $definition): array
    {
        $table = $definition['table'] ?? null;
        $id = isset($definition['param']) ? self::routeId($request, $definition['param']) : self::lastRouteId($request);
        $row = null;

        if ($table && $id !== null) {
            $found = DB::table($table)->where('id', $id)->first();
            $row = $found ? (array) $found : null;
        }

        $before = $row;
        if (isset($definition['snapshot'])) {
            $before = self::safe(fn () => ($definition['snapshot'])($request), []);
        }

        $related = [];
        foreach (($definition['related'] ?? []) as $name => $sql) {
            if ($id === null) {
                break;
            }
            $value = self::safe(fn () => DB::selectOne($sql, [$id])?->v, null);
            if ($value !== null && (float) $value != 0.0) {
                $related[$name] = is_numeric($value) ? $value + 0 : $value;
            }
        }

        $label = null;
        if ($row && isset($definition['label'])) {
            $label = self::safe(fn () => ($definition['label'])($row), null);
        } elseif (isset($definition['label_from_request'])) {
            $label = self::safe(fn () => ($definition['label_from_request'])($request), null);
        }
        if (($label === null || $label === '') && $id !== null) {
            $label = '#' . $id;
        }

        $details = $row && isset($definition['details']) ? self::safe(fn () => ($definition['details'])($row), '') : '';
        if (isset($definition['details_from_request'])) {
            $details = self::safe(fn () => ($definition['details_from_request'])($request, $before), '');
        }

        $amount = $row && isset($definition['amount']) ? self::safe(fn () => ($definition['amount'])($row), null) : null;

        $description = trim(($definition['verb'] ?? 'Deleted') . ' ' . $definition['noun'] . ($label ? ' ' . $label : '')) . '.';
        if ($details !== '') {
            $description .= ' ' . rtrim($details, '.') . '.';
        }
        if ($related !== []) {
            $description .= ' Linked records at that time: ' . self::describeRelated($related) . '.';
        }
        if ($table && $id !== null && $row === null) {
            $description .= ' (Record was not found before the delete.)';
        }

        $branchId = $row['branch_id'] ?? $row['company_id'] ?? null;

        return [
            'subject_type' => $table,
            'subject_id' => $id !== null ? (string) $id : null,
            'subject_label' => $label,
            'branch_id' => is_numeric($branchId) ? (int) $branchId : null,
            'description' => $description,
            'before' => $before,
            'related' => $related !== [] ? $related : null,
            'amount_impact' => is_numeric($amount) ? (float) $amount : null,
        ];
    }

    /**
     * Before the delete: copy every row (and file) it will remove, so it can be restored as before.
     * Never throws – if something goes wrong the entry is only marked "cannot be restored".
     */
    public static function captureRestore(Request $request, array $definition, string $uuid): RestoreSnapshot
    {
        $snapshot = new RestoreSnapshot($uuid);

        try {
            $rule = self::restoreRules()[$definition['key'] ?? ''] ?? [];

            if (($rule['restorable'] ?? true) === false) {
                $snapshot->markNotRestorable($rule['note'] ?? 'This action cannot be restored.');

                return $snapshot;
            }

            $table = $definition['table'] ?? null;
            $id = isset($definition['param']) ? self::routeId($request, $definition['param']) : null;
            $row = null;

            if ($table && $id !== null) {
                $found = DB::table($table)->where('id', $id)->first();
                $row = $found ? (array) $found : null;
                if ($row === null) {
                    $snapshot->markNotRestorable('The record was not found before the delete.');

                    return $snapshot;
                }
                $snapshot->setRoot($table, $id);
                $snapshot->addRows($table, [$id], $rule['skip_tables'] ?? []);
            } elseif (!isset($rule['prepare'])) {
                $snapshot->markNotRestorable('No restore rule for this action.');

                return $snapshot;
            }

            if (isset($rule['prepare'])) {
                ($rule['prepare'])($snapshot, $row ?? [], $request);
            }

            $snapshot->copyFiles();
        } catch (Throwable $e) {
            report($e);
            $snapshot->markNotRestorable('Could not copy the record before the delete.');
        }

        return $snapshot;
    }

    /**
     * How each delete is undone, besides putting the saved rows back.
     *  - restorable false + note: cannot be restored
     *  - skip_tables: cascade tables not copied, because the hook rebuilds them
     *  - prepare: fn(RestoreSnapshot, array $row, Request): extra rows the controller removes itself,
     *             rows it changes (watch), and the hook that recalculates after restore
     */
    private static function restoreRules(): array
    {
        $mfCache = fn (RestoreSnapshot $s) => $s->useHook('mf_cache');

        return [
            'DELETE api/microfinance/loan-requests/{loanRequest}' => ['prepare' => $mfCache],
            'DELETE api/microfinance/settings/routes/{route}' => ['prepare' => $mfCache],
            'DELETE api/microfinance/settings/centers/{center}' => ['prepare' => $mfCache],
            'DELETE api/microfinance/settings/groups/{group}' => ['prepare' => $mfCache],
            'DELETE api/microfinance/collections/{collection}' => [
                // destroy(): collector wallet −amount, then the loan and its other payments are recalculated.
                // Restore: wallet +amount (delta), loan and payments get their exact old values back.
                // Only if the loan was changed after the delete, the loan is rebuilt instead.
                'prepare' => function (RestoreSnapshot $s, array $r) {
                    $loanId = (int) $r['mf_loan_request_id'];
                    $s->watchAllColumns('mf_loan_requests', 'id', $loanId);
                    $s->watchAllColumns('mf_loan_collections', 'mf_loan_request_id', $loanId, 'exact', ['deleted_at', 'deleted_by', 'deletion_reason']);
                    $employeeId = DB::table('users')->where('id', (int) ($r['created_by'] ?? 0))->value('employee_id');
                    if ($employeeId) {
                        foreach (DB::table('employee_wallets')->where('employee_id', $employeeId)->pluck('id') as $walletId) {
                            $s->watchColumns('employee_wallets', $walletId, ['current_balance'], 'delta');
                        }
                    }
                    $s->useHook('mf_payment', ['loan_id' => $loanId]);
                },
            ],
            'DELETE api/microfinance/settings/holidays/{holiday}' => [
                // destroy() moved loan dates back. Restore re-adds the holiday and moves them forward again
                // (new shift rows are written by the same code that adds a holiday).
                'skip_tables' => ['mf_holiday_loan_date_shifts'],
                'prepare' => fn (RestoreSnapshot $s, array $r) => $s->useHook('holiday', ['holiday_id' => (int) $r['id']]),
            ],
            'POST api/system/penalty-settings' => [
                'restorable' => false,
                'note' => 'Penalty settings are not restored from here. The old rules are saved in this entry; set them again in Company Settings.',
            ],
            'POST api/system/reset' => ['restorable' => false, 'note' => 'A system reset cannot be restored from here. Use a database backup.'],
            'POST api/system/reset-full' => ['restorable' => false, 'note' => 'A system reset cannot be restored from here. Use a database backup.'],
            'DELETE api/finances/{finance}/collections/{collection}' => [
                // destroyCollection() rebuilds the whole ledger. Restore puts the exact old values of the
                // loan and its payments back; only if the loan was changed after the delete is it rebuilt.
                'prepare' => function (RestoreSnapshot $s, array $r) {
                    $financeId = (int) $r['finance_id'];
                    $s->watchAllColumns('finances', 'id', $financeId);
                    $s->watchAllColumns('finance_collections', 'finance_id', $financeId, 'exact', ['deleted_at']);
                    $s->useHook('finance_payment', ['finance_id' => $financeId]);
                },
            ],
            'DELETE api/savings-accounts/{account}/transactions/{transaction}' => [
                'prepare' => fn (RestoreSnapshot $s, array $r) => $s->useHook('savings_transaction', ['account_id' => (int) $r['savings_account_id']]),
            ],
            'DELETE api/companies/{company}/loan-extra-charges/{loanExtraCharge}' => [
                // destroy() took the charge off the loan balance. Restore adds back exactly what was taken off.
                'prepare' => function (RestoreSnapshot $s, array $r) {
                    if ((int) ($r['apply_to_loan_balance'] ?? 0) !== 1) {
                        return;
                    }
                    $loanId = (int) ($r['source_loan_id'] ?? 0) ?: (int) ($r['mf_loan_request_id'] ?? 0);
                    [$table, $columns] = match ((string) ($r['product_type'] ?: 'microfinance')) {
                        'finance' => ['finances', ['refund_amount', 'balance_amount']],
                        'mortgage' => ['mortgages', ['due_amount', 'arrears_amount']],
                        default => ['mf_loan_requests', ['refundable_amount', 'loan_balance']],
                    };
                    if ($loanId > 0) {
                        $s->watchColumns($table, $loanId, $columns, 'delta');
                    }
                },
            ],
            'DELETE api/hr/employees/{employee}' => [
                // destroy() also removes attendance, payrolls, leaves and the login user, and clears
                // leave approver links. The login user's roles etc. follow through foreign keys.
                'prepare' => function (RestoreSnapshot $s, array $r) {
                    $employeeId = $r['id'];
                    foreach (['attendance', 'payrolls', 'leaves', 'users'] as $table) {
                        $s->addRowsWhere($table, 'employee_id', $employeeId);
                    }
                    foreach (['approved_by', 'section_head_approved_by', 'hr_approved_by'] as $column) {
                        if (Schema::hasColumn('leaves', $column)) {
                            $s->watchWhere('leaves', $column, $employeeId, [$column]);
                        }
                    }
                },
            ],
            'DELETE api/hr/designations/{designation}' => [
                // destroy() moves staff to a fallback designation. Restore moves them back (if not changed since).
                'prepare' => function (RestoreSnapshot $s, array $r) {
                    $s->watchWhere('employees', 'designation_id', $r['id'], ['designation_id']);
                    $s->watchWhere('users', 'designation_id', $r['id'], ['designation_id']);
                },
            ],
            'POST api/roles/remove-from-user' => [
                'prepare' => function (RestoreSnapshot $s, array $r, Request $request) {
                    $ids = DB::table('user_roles')
                        ->where('user_id', (int) $request->input('user_id'))
                        ->where('role_id', (int) $request->input('role_id'))
                        ->pluck('id')->all();
                    if ($ids === []) {
                        $s->markNotRestorable('The user did not have this role.');

                        return;
                    }
                    $s->setRoot('user_roles', $ids[0]);
                    $s->addRows('user_roles', $ids);
                },
            ],
        ];
    }

    /** The reason typed by the user, if the page sends one. */
    public static function reason(Request $request): ?string
    {
        foreach (['deletion_reason', 'delete_reason', 'reason', 'remarks'] as $key) {
            $value = trim((string) $request->input($key, ''));
            if ($value !== '') {
                return $value;
            }
        }

        return null;
    }

    // ---------------------------------------------------------------------------------
    // Definitions
    // ---------------------------------------------------------------------------------

    private static function definitions(): array
    {
        $loanPayments = 'select count(*) v from mf_loan_collections where deleted_at is null and mf_loan_request_id in (select id from mf_loan_requests where %s = ?)';
        $loanPaymentsTotal = 'select coalesce(sum(collected_amount),0) v from mf_loan_collections where deleted_at is null and mf_loan_request_id in (select id from mf_loan_requests where %s = ?)';

        return [
            // ---------------- Microfinance ----------------
            'DELETE api/microfinance/loan-requests/{loanRequest}' => [
                'module' => 'microfinance', 'action' => 'mf_loan.deleted', 'severity' => 'critical',
                'noun' => 'microfinance loan', 'table' => 'mf_loan_requests', 'param' => 'loanRequest',
                'label' => fn ($r) => (string) ($r['loan_code'] ?: ('#' . $r['id'])),
                'details' => fn ($r) => sprintf('Status %s, loan amount %s, refundable %s, balance %s',
                    $r['status'], self::money($r['loan_amount']), self::money($r['refundable_amount']), self::money($r['loan_balance'])),
                'amount' => fn ($r) => $r['loan_amount'],
                'related' => [
                    'payments' => 'select count(*) v from mf_loan_collections where mf_loan_request_id = ?',
                    'payments total' => 'select coalesce(sum(collected_amount),0) v from mf_loan_collections where deleted_at is null and mf_loan_request_id = ?',
                    'guarantors' => 'select count(*) v from mf_loan_guarantors where mf_loan_request_id = ?',
                ],
            ],
            'DELETE api/microfinance/collections/{collection}' => [
                'module' => 'microfinance', 'action' => 'mf_payment.deleted', 'severity' => 'critical',
                'noun' => 'microfinance payment', 'table' => 'mf_loan_collections', 'param' => 'collection',
                'label' => fn ($r) => '#' . $r['id'] . ' of loan ' . self::loanCode($r['mf_loan_request_id']),
                'details' => fn ($r) => sprintf('Amount %s paid on %s (capital %s, interest %s, penalty %s)%s',
                    self::money($r['collected_amount']), $r['collection_date'], self::money($r['capital_amount']),
                    self::money($r['interest_amount']), self::money($r['penalty_amount']),
                    $r['payment_reference'] ? ', reference ' . $r['payment_reference'] : ''),
                'amount' => fn ($r) => $r['collected_amount'],
            ],
            'DELETE api/microfinance/settings/routes/{route}' => [
                'module' => 'microfinance', 'action' => 'mf_route.deleted', 'severity' => 'critical',
                'noun' => 'microfinance route', 'table' => 'mf_routes', 'param' => 'route',
                'label' => fn ($r) => self::nameCode($r),
                'related' => [
                    'centers' => 'select count(*) v from mf_centers where mf_route_id = ?',
                    'groups' => 'select count(*) v from mf_groups where mf_route_id = ?',
                    'loans' => 'select count(*) v from mf_loan_requests where mf_route_id = ?',
                    'payments' => sprintf($loanPayments, 'mf_route_id'),
                    'payments total' => sprintf($loanPaymentsTotal, 'mf_route_id'),
                ],
            ],
            'DELETE api/microfinance/settings/centers/{center}' => [
                'module' => 'microfinance', 'action' => 'mf_center.deleted', 'severity' => 'critical',
                'noun' => 'microfinance center', 'table' => 'mf_centers', 'param' => 'center',
                'label' => fn ($r) => self::nameCode($r),
                'related' => [
                    'groups' => 'select count(*) v from mf_groups where mf_center_id = ?',
                    'loans' => 'select count(*) v from mf_loan_requests where mf_center_id = ?',
                    'payments' => sprintf($loanPayments, 'mf_center_id'),
                    'payments total' => sprintf($loanPaymentsTotal, 'mf_center_id'),
                ],
            ],
            'DELETE api/microfinance/settings/groups/{group}' => [
                'module' => 'microfinance', 'action' => 'mf_group.deleted', 'severity' => 'critical',
                'noun' => 'microfinance group', 'table' => 'mf_groups', 'param' => 'group',
                'label' => fn ($r) => self::nameCode($r),
                'related' => [
                    'loans' => 'select count(*) v from mf_loan_requests where mf_group_id = ?',
                    'payments' => sprintf($loanPayments, 'mf_group_id'),
                    'payments total' => sprintf($loanPaymentsTotal, 'mf_group_id'),
                ],
            ],
            'DELETE api/microfinance/settings/loan-products/{loan_product}' => [
                'module' => 'microfinance', 'action' => 'mf_product.deleted', 'severity' => 'critical',
                'noun' => 'microfinance loan product', 'table' => 'mf_loan_products', 'param' => 'loan_product',
                'label' => fn ($r) => (string) $r['name'],
                'details' => fn ($r) => sprintf('Rate %s%%, %s terms, %s', (float) $r['interest_rate'], $r['terms_count'], $r['refund_option']),
                'related' => ['loans using it' => 'select count(*) v from mf_loan_requests where mf_loan_product_id = ?'],
            ],
            'DELETE api/microfinance/settings/holidays/{holiday}' => [
                'module' => 'microfinance', 'action' => 'mf_holiday.deleted', 'severity' => 'critical',
                'noun' => 'holiday', 'table' => 'mf_holidays', 'param' => 'holiday',
                'label' => fn ($r) => $r['holiday_date'] . ' (' . $r['name'] . ')',
                'details' => fn () => 'Loan due dates on this day may move',
            ],
            'POST api/system/penalty-settings' => [
                'module' => 'microfinance', 'action' => 'penalty_rules.replaced', 'severity' => 'critical',
                'verb' => 'Saved', 'noun' => 'penalty settings',
                'label_from_request' => fn () => '',
                'snapshot' => fn () => ['loan_penalty_rules' => DB::table('loan_penalty_rules')->orderBy('id')->get()->map(fn ($r) => (array) $r)->all()],
                'details_from_request' => fn ($request, $before) => sprintf('All penalty rules were deleted and saved again (%d rules before, rule ids change)', count($before['loan_penalty_rules'] ?? [])),
            ],

            // ---------------- Finance / leasing ----------------
            'DELETE api/finances/{finance}' => [
                'module' => 'finance', 'action' => 'finance.deleted', 'severity' => 'critical',
                'noun' => 'finance loan', 'table' => 'finances', 'param' => 'finance',
                'label' => fn ($r) => '#' . $r['id'] . ' (' . ($r['product_type'] ?: $r['finance_type']) . ')',
                'details' => fn ($r) => sprintf('Status %s, financed %s, paid %s, balance %s, customer %s',
                    $r['status'], self::money($r['financed_amount']), self::money($r['total_paid_amount']),
                    self::money($r['balance_amount']), self::customerCode($r['customer_id'])),
                'amount' => fn ($r) => $r['balance_amount'],
                'related' => [
                    'payments' => 'select count(*) v from finance_collections where deleted_at is null and finance_id = ?',
                    'payments total' => 'select coalesce(sum(payment_amount),0) v from finance_collections where deleted_at is null and finance_id = ?',
                ],
            ],
            'DELETE api/finances/{finance}/collections/{collection}' => [
                'module' => 'finance', 'action' => 'finance_payment.deleted', 'severity' => 'critical',
                'noun' => 'finance payment', 'table' => 'finance_collections', 'param' => 'collection',
                'label' => fn ($r) => '#' . $r['id'] . ' of finance #' . $r['finance_id'],
                'details' => fn ($r) => sprintf('Amount %s paid on %s%s', self::money($r['payment_amount']), $r['payment_date'],
                    $r['reference_no'] ? ', reference ' . $r['reference_no'] : ''),
                'amount' => fn ($r) => $r['payment_amount'],
            ],

            // ---------------- Mortgages ----------------
            'DELETE api/mortgages/{mortgage}' => [
                'module' => 'mortgage', 'action' => 'mortgage.deleted', 'severity' => 'critical',
                'noun' => 'mortgage', 'table' => 'mortgages', 'param' => 'mortgage',
                'label' => fn ($r) => '#' . $r['id'] . ' (' . $r['mortgage_type'] . ')',
                'details' => fn ($r) => sprintf('Status %s, approved %s, customer %s', $r['status'],
                    self::money($r['approved_amount'] ?? $r['requested_amount']), self::customerCode($r['customer_id'])),
                'amount' => fn ($r) => $r['approved_amount'] ?? $r['requested_amount'],
                'related' => [
                    'payments' => 'select count(*) v from mortgage_payments where mortgage_id = ?',
                    'payments total' => 'select coalesce(sum(amount),0) v from mortgage_payments where mortgage_id = ?',
                    'schedule rows' => 'select count(*) v from mortgage_schedules where mortgage_id = ?',
                ],
            ],

            // ---------------- Customers ----------------
            'DELETE api/customers/{customer}' => [
                'module' => 'customer', 'action' => 'customer.deleted', 'severity' => 'critical',
                'noun' => 'customer', 'table' => 'customers', 'param' => 'customer',
                'label' => fn ($r) => (string) ($r['customer_code'] ?: ('#' . $r['id'])),
                'related' => [
                    'finance loans' => 'select count(*) v from finances where customer_id = ?',
                    'savings accounts' => 'select count(*) v from savings_accounts where customer_id = ?',
                    'savings transactions' => 'select count(*) v from savings_account_transactions where savings_account_id in (select id from savings_accounts where customer_id = ?)',
                    'speed draft loans' => 'select count(*) v from draft_loans where customer_id = ?',
                    'mortgages' => 'select count(*) v from mortgages where customer_id = ?',
                    'documents' => 'select count(*) v from customer_documents where customer_id = ?',
                ],
            ],
            'DELETE api/customers/{customer}/documents/{document}' => [
                'module' => 'customer', 'action' => 'customer_document.deleted', 'severity' => 'critical',
                'noun' => 'customer document', 'table' => 'customer_documents', 'param' => 'document',
                'label' => fn ($r) => $r['document_type'] . ' – ' . $r['original_name'],
                'details' => fn ($r) => 'Customer ' . self::customerCode($r['customer_id']),
            ],

            // ---------------- Savings ----------------
            'DELETE api/savings-accounts/{savings_account}' => [
                'module' => 'savings', 'action' => 'savings_account.deleted', 'severity' => 'critical',
                'noun' => 'savings account', 'table' => 'savings_accounts', 'param' => 'savings_account',
                'label' => fn ($r) => (string) $r['account_number'],
                'details' => fn ($r) => sprintf('Type %s, balance %s, customer %s', $r['account_type'], self::money($r['balance']), self::customerCode($r['customer_id'])),
                'amount' => fn ($r) => $r['balance'],
                'related' => ['transactions' => 'select count(*) v from savings_account_transactions where savings_account_id = ?'],
            ],
            'DELETE api/savings-accounts/{account}/transactions/{transaction}' => [
                'module' => 'savings', 'action' => 'savings_transaction.deleted', 'severity' => 'critical',
                'noun' => 'savings transaction', 'table' => 'savings_account_transactions', 'param' => 'transaction',
                'label' => fn ($r) => '#' . $r['id'] . ' of account ' . self::value('select account_number v from savings_accounts where id = ?', [$r['savings_account_id']]),
                'details' => fn ($r) => sprintf('%s of %s on %s (balance %s → %s)%s', ucfirst((string) $r['transaction_type']),
                    self::money($r['amount']), $r['transaction_date'], self::money($r['balance_before']), self::money($r['balance_after']),
                    $r['reference_no'] ? ', reference ' . $r['reference_no'] : ''),
                'amount' => fn ($r) => $r['amount'],
            ],

            // ---------------- Accounting ----------------
            'DELETE api/companies/{company}/accounts/{account}' => [
                'module' => 'accounting', 'action' => 'bank_account.deleted', 'severity' => 'critical',
                'noun' => 'company account', 'table' => 'company_accounts', 'param' => 'account',
                'label' => fn ($r) => trim($r['account_name'] . ' ' . ($r['account_code'] ? '(' . $r['account_code'] . ')' : '')),
                'details' => fn ($r) => sprintf('Type %s, current balance %s', $r['account_type'], self::money($r['current_balance'])),
                'amount' => fn ($r) => $r['current_balance'],
            ],
            'DELETE api/companies/{company}/expenses/{accountingExpense}' => [
                'module' => 'accounting', 'action' => 'expense.deleted', 'severity' => 'critical',
                'noun' => 'expense', 'table' => 'accounting_expenses', 'param' => 'accountingExpense',
                'label' => fn ($r) => trim($r['title'] . ($r['reference_no'] ? ' (' . $r['reference_no'] . ')' : '')),
                'details' => fn ($r) => sprintf('Amount %s on %s, category %s', self::money($r['amount']), $r['expense_date'], $r['category']),
                'amount' => fn ($r) => $r['amount'],
            ],
            'DELETE api/companies/{company}/refunds/{accountingRefund}' => [
                'module' => 'accounting', 'action' => 'refund.deleted', 'severity' => 'critical',
                'noun' => 'refund', 'table' => 'accounting_refunds', 'param' => 'accountingRefund',
                'label' => fn ($r) => trim($r['title'] . ($r['reference_no'] ? ' (' . $r['reference_no'] . ')' : '')),
                'details' => fn ($r) => sprintf('Amount %s on %s', self::money($r['amount']), $r['refund_date']),
                'amount' => fn ($r) => $r['amount'],
            ],
            'DELETE api/companies/{company}/loan-extra-charges/{loanExtraCharge}' => [
                'module' => 'accounting', 'action' => 'loan_extra_charge.deleted', 'severity' => 'critical',
                'noun' => 'loan extra charge', 'table' => 'accounting_loan_extra_charges', 'param' => 'loanExtraCharge',
                'label' => fn ($r) => trim($r['title'] . ' – loan ' . ($r['mf_loan_request_id'] ? self::loanCode($r['mf_loan_request_id']) : ($r['product_type'] . ' #' . $r['source_loan_id']))),
                'details' => fn ($r) => sprintf('Amount %s on %s%s', self::money($r['amount']), $r['charge_date'],
                    (int) $r['apply_to_loan_balance'] === 1 ? ', was added to the loan balance' : ''),
                'amount' => fn ($r) => $r['amount'],
            ],

            // ---------------- Branches, company, system ----------------
            'DELETE api/companies/{company}' => [
                'module' => 'system', 'action' => 'branch.deleted', 'severity' => 'critical',
                'noun' => 'branch', 'table' => 'companies', 'param' => 'company',
                'label' => fn ($r) => (string) $r['name'],
                'related' => [
                    'company accounts' => 'select count(*) v from company_accounts where company_id = ?',
                    'expenses' => 'select count(*) v from accounting_expenses where company_id = ?',
                    'refunds' => 'select count(*) v from accounting_refunds where company_id = ?',
                    'loan extra charges' => 'select count(*) v from accounting_loan_extra_charges where company_id = ?',
                    'customers' => 'select count(*) v from customers where branch_id = ?',
                    'microfinance loans' => 'select count(*) v from mf_loan_requests where branch_id = ?',
                ],
            ],
            'DELETE api/companies/{company}/document-templates/{template}' => [
                'module' => 'system', 'action' => 'document_template.deleted', 'severity' => 'normal',
                'noun' => 'document template', 'table' => 'company_document_templates', 'param' => 'template',
                'label' => fn ($r) => $r['template_type'] . ' – ' . $r['original_name'],
            ],
            'POST api/system/reset' => [
                'module' => 'system', 'action' => 'system.reset', 'severity' => 'critical',
                'verb' => 'Ran', 'noun' => 'system reset',
                'label_from_request' => fn () => '',
                'snapshot' => fn () => self::systemCounts(),
                'details_from_request' => fn () => 'The whole database was wiped and set up again (migrate:fresh + seed). Counts before the reset are saved with this entry',
            ],
            'POST api/system/reset-full' => [
                'module' => 'system', 'action' => 'system.reset_full', 'severity' => 'critical',
                'verb' => 'Ran', 'noun' => 'full system reset',
                'label_from_request' => fn () => '',
                'snapshot' => fn () => self::systemCounts(),
                'details_from_request' => fn () => 'The whole database was wiped (migrate:fresh). Counts before the reset are saved with this entry',
            ],

            // ---------------- HR ----------------
            'DELETE api/hr/employees/{employee}' => [
                'module' => 'hr', 'action' => 'employee.deleted', 'severity' => 'critical',
                'noun' => 'employee', 'table' => 'employees', 'param' => 'employee',
                'label' => fn ($r) => (string) ($r['employee_code'] ?: ('#' . $r['id'])),
                'details' => fn ($r) => 'Status ' . $r['status'],
                'related' => [
                    'payrolls' => 'select count(*) v from payrolls where employee_id = ?',
                    'attendance days' => 'select count(*) v from attendance where employee_id = ?',
                    'leaves' => 'select count(*) v from leaves where employee_id = ?',
                    'wallets' => 'select count(*) v from employee_wallets where employee_id = ?',
                    'wallet cash handovers' => 'select count(*) v from employee_wallet_cash_handovers where employee_id = ?',
                    'wallet bank deposits' => 'select count(*) v from employee_wallet_bank_deposits where employee_id = ?',
                ],
            ],
            'DELETE api/hr/payrolls/{payroll}' => [
                'module' => 'hr', 'action' => 'payroll.deleted', 'severity' => 'critical',
                'noun' => 'payroll', 'table' => 'payrolls', 'param' => 'payroll',
                'label' => fn ($r) => $r['month_year'] . ' for employee ' . self::employeeCode($r['employee_id']),
                'details' => fn ($r) => sprintf('Net salary %s, status %s', self::money($r['net_salary']), $r['status']),
                'amount' => fn ($r) => $r['net_salary'],
            ],
            'DELETE api/hr/employees/{employee}/allowances-deductions/{allowanceDeduction}' => [
                'module' => 'hr', 'action' => 'allowance_deduction.deleted', 'severity' => 'normal',
                'noun' => 'allowance / deduction', 'table' => 'employee_allowances_deductions', 'param' => 'allowanceDeduction',
                'label' => fn ($r) => $r['name'] . ' (' . $r['type'] . ')',
                'details' => fn ($r) => sprintf('Amount %s (%s), employee %s', self::money($r['amount']), $r['amount_type'], self::employeeCode($r['employee_id'])),
                'amount' => fn ($r) => $r['amount'],
            ],
            'DELETE api/hr/attendance/{attendance}' => self::simple('hr', 'attendance.deleted', 'attendance record', 'attendance', 'attendance',
                fn ($r) => $r['date'] . ' for employee ' . self::employeeCode($r['employee_id'])),
            'DELETE api/hr/leaves/{leaf}' => self::simple('hr', 'leave.deleted', 'leave', 'leaves', 'leaf',
                fn ($r) => $r['start_date'] . ' to ' . $r['end_date'] . ' for employee ' . self::employeeCode($r['employee_id']) . ' (' . $r['status'] . ')'),
            'DELETE api/hr/leave-types/{leave_type}' => self::simple('hr', 'leave_type.deleted', 'leave type', 'leave_types', 'leave_type',
                fn ($r) => (string) $r['name']),
            'DELETE api/hr/departments/{department}' => self::simple('hr', 'department.deleted', 'department', 'departments', 'department',
                fn ($r) => (string) $r['name']),
            'DELETE api/hr/designations/{designation}' => self::simple('hr', 'designation.deleted', 'designation', 'designations', 'designation',
                fn ($r) => (string) $r['name']),
            'DELETE api/hr/employees/{employee}/documents/{document}' => self::simple('hr', 'employee_document.deleted', 'employee document', 'employee_documents', 'document',
                fn ($r) => $r['type'] . ' – ' . $r['original_name'] . ' of employee ' . self::employeeCode($r['employee_id'])),
            'DELETE api/hr/employees/{employee}/education/{education}' => self::simple('hr', 'employee_education.deleted', 'employee education', 'employee_educations', 'education',
                fn ($r) => $r['institution'] . ' – ' . $r['degree'] . ' of employee ' . self::employeeCode($r['employee_id'])),
            'DELETE api/hr/employees/{employee}/experience/{experience}' => self::simple('hr', 'employee_experience.deleted', 'employee experience', 'employee_experiences', 'experience',
                fn ($r) => $r['company'] . ' – ' . $r['role'] . ' of employee ' . self::employeeCode($r['employee_id'])),
            'DELETE api/hr/candidates/{candidate}' => self::simple('hr', 'candidate.deleted', 'candidate', 'candidates', 'candidate',
                fn ($r) => $r['candidate_code'] . ' (' . $r['position_applied'] . ')'),
            'DELETE api/hr/candidates/{candidate}/documents/{document}' => self::simple('hr', 'candidate_document.deleted', 'candidate document', 'candidate_documents', 'document',
                fn ($r) => $r['type'] . ' – ' . $r['original_name']),
            'DELETE api/hr/candidates/{candidate}/educations/{education}' => self::simple('hr', 'candidate_education.deleted', 'candidate education', 'candidate_educations', 'education',
                fn ($r) => $r['institution'] . ' – ' . $r['degree']),
            'DELETE api/hr/candidates/{candidate}/experiences/{experience}' => self::simple('hr', 'candidate_experience.deleted', 'candidate experience', 'candidate_experiences', 'experience',
                fn ($r) => $r['company'] . ' – ' . $r['role']),

            // ---------------- Users, roles, products ----------------
            'DELETE api/roles/{role}' => [
                'module' => 'access', 'action' => 'role.deleted', 'severity' => 'critical',
                'noun' => 'role', 'table' => 'roles', 'param' => 'role',
                'label' => fn ($r) => (string) $r['name'],
                'related' => [
                    'users with this role' => 'select count(*) v from user_roles where role_id = ?',
                    'permissions' => 'select count(*) v from role_permissions where role_id = ?',
                ],
            ],
            'DELETE api/permissions/{permission}' => [
                'module' => 'access', 'action' => 'permission.deleted', 'severity' => 'critical',
                'noun' => 'permission', 'table' => 'permissions', 'param' => 'permission',
                'label' => fn ($r) => (string) $r['name'],
                'related' => ['roles with this permission' => 'select count(*) v from role_permissions where permission_id = ?'],
            ],
            'POST api/roles/remove-from-user' => [
                'module' => 'access', 'action' => 'role.removed_from_user', 'severity' => 'critical',
                'verb' => 'Removed', 'noun' => 'role',
                'label_from_request' => fn ($request) => '"' . self::value('select name v from roles where id = ?', [$request->input('role_id')]) . '"'
                    . ' from user ' . self::value('select email v from users where id = ?', [$request->input('user_id')]),
                'snapshot' => fn ($request) => ['user_id' => $request->input('user_id'), 'role_id' => $request->input('role_id')],
            ],
            'DELETE api/loan-products/{loan_product}' => self::simple('system', 'loan_product.deleted', 'loan product', 'loan_products', 'loan_product',
                fn ($r) => (string) $r['name'], 'critical'),
        ];
    }

    private static function simple(string $module, string $action, string $noun, string $table, string $param, callable $label, string $severity = 'normal'): array
    {
        return compact('module', 'action', 'noun', 'table', 'param', 'label', 'severity');
    }

    // ---------------------------------------------------------------------------------
    // Helpers
    // ---------------------------------------------------------------------------------

    private static function routeId(Request $request, string $param): string|int|null
    {
        $value = $request->route($param);
        if ($value instanceof Model) {
            return $value->getKey();
        }
        if (is_scalar($value) && (string) $value !== '') {
            return (string) $value;
        }

        return null;
    }

    private static function lastRouteId(Request $request): string|int|null
    {
        $params = $request->route()?->parameters() ?? [];
        $last = end($params);
        if ($last instanceof Model) {
            return $last->getKey();
        }

        return is_scalar($last) && (string) $last !== '' ? (string) $last : null;
    }

    private static function describeRelated(array $related): string
    {
        $parts = [];
        foreach ($related as $name => $value) {
            $parts[] = $name . ' ' . (str_ends_with($name, 'total') ? self::money($value) : (string) $value);
        }

        return implode(', ', $parts);
    }

    private static function systemCounts(): array
    {
        $tables = ['customers', 'mf_loan_requests', 'mf_loan_collections', 'finances', 'finance_collections', 'mortgages',
            'mortgage_payments', 'savings_accounts', 'savings_account_transactions', 'employees', 'users', 'companies'];
        $counts = [];
        foreach ($tables as $table) {
            $counts[$table] = self::safe(fn () => Schema::hasTable($table) ? DB::table($table)->count() : null, null);
        }

        return ['row_counts_before_reset' => $counts];
    }

    private static function money(mixed $value): string
    {
        return number_format((float) $value, 2);
    }

    private static function nameCode(array $row): string
    {
        return trim((string) $row['name'] . (!empty($row['code']) ? ' (' . $row['code'] . ')' : ''));
    }

    private static function loanCode(mixed $loanId): string
    {
        return (string) (self::value('select loan_code v from mf_loan_requests where id = ?', [$loanId]) ?: ('#' . $loanId));
    }

    private static function customerCode(mixed $customerId): string
    {
        return (string) (self::value('select customer_code v from customers where id = ?', [$customerId]) ?: ('#' . $customerId));
    }

    private static function employeeCode(mixed $employeeId): string
    {
        return (string) (self::value('select employee_code v from employees where id = ?', [$employeeId]) ?: ('#' . $employeeId));
    }

    private static function value(string $sql, array $bindings): mixed
    {
        return self::safe(fn () => DB::selectOne($sql, $bindings)?->v, null);
    }

    private static function safe(callable $fn, mixed $fallback): mixed
    {
        try {
            return $fn();
        } catch (Throwable) {
            return $fallback;
        }
    }
}
