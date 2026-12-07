# Delete Functions & Activity Log Architecture

Date: 2026-12-03
For: developers of the MicroCredit system.
Status: findings and design written 2026-12-03.
**Update 2026-12-03 – Phase 1 (delete log) and Phase 5 (screen) are built:**
- Table `activity_logs` (append-only, no foreign keys) + file copy `storage/logs/activity-YYYY-MM-DD.log`.
- Middleware `LogDeleteActivity` records every successful DELETE API call, plus system reset, full system reset, saving penalty settings and removing a role from a user. Who, when (UTC + business date), description, reason (if the page sends `deletion_reason` / `reason`), copy of the record before the delete, linked record counts, amount.
- Route list and descriptions: `backend/app/Services/ActivityLog/DeleteActivityMap.php`. A DELETE route not in the list is still logged with a plain description.
- Screen: `dashboard/activity-log`, **Super Admin only** (server checks `User::isSuperAdmin()`).
- **Restore (2026-12-03):** before each delete a full copy is saved in `storage/app/activity-restore/<uuid>/`: the record, every cascade / controller-removed row (found from the real foreign keys + `DeleteActivityMap::restoreRules()`), cleared links and files. A Super Admin can "Check restore" (dry run) and "Restore now" (reason required). See `RestoreSnapshot` and `ActivityRestorer`. Not restorable: system reset, full reset, penalty settings.
- Not done yet: Phase 0 safety fixes, Phase 2 soft delete, Phase 3 penalty rule ids, required reason box on every delete button, hash chain, CSV export.

How this was checked:
- Every `Route::delete` / `apiResource` route in `backend/routes/api.php`
- Every `->delete()`, `forceDelete()`, `truncate()`, `detach()`, `sync()`, `Storage::delete`, `unlink()` in `backend/app`
- Every database foreign key with `ON DELETE CASCADE / SET NULL / RESTRICT` (read from MySQL `information_schema`)
- Every frontend call to a DELETE endpoint
- Read-only SQL to count what each delete can reach

---

## 1. Summary

| | Count |
|---|---|
| Delete functions found (all kinds, section 3) | 56 |
| P1 – money, loan, customer, system or access data | 28 |
| Use soft delete (row kept with `deleted_at`) | only 4 (finance loan, finance payment, microfinance payment, candidate row) – all others remove rows or files for ever |
| **No permission check at all** (any logged-in user can call it) | 18 |
| Delete spreads to other tables through database CASCADE | 10 |
| Write any activity / audit record today | **1** (microfinance payment: `deleted_by`, `deletion_reason`) |

**What this means**
- Today we cannot answer "who deleted this, when, and what did it contain?" for almost every delete.
- Several deletes remove far more than the user sees, because the database cascades (one click can remove loans, payments and savings history).
- Some of the most dangerous deletes have **no permission check**.

---

## 2. Critical findings (fix before or together with the activity log)

### C1. System reset from the web app wipes the whole database
- `POST /api/system/reset` → `CompanyController::resetSystem` (`backend/app/Http/Controllers/CompanyController.php:1856`)
- `POST /api/system/reset-full` → `CompanyController::resetSystemFull` (`CompanyController.php:2035`)
- Both run `Artisan::call('migrate:fresh', ['--force' => true])`, delete **every file** on the public disk (`clearPublicStorageData`, line 1820) and delete all login tokens.
- Guard: only the Super Admin e-mail + password. No backup is taken first. Button: `frontend/app/dashboard/company-settings/page.tsx`.
- This breaks golden rule 8 ("never run `migrate:fresh` on this database").
- **Activity log impact:** a log kept only in the database is erased by this action. The log must also be written to a file outside the public disk (see section 6).

### C2. Deleting a microfinance route / center / group deletes all its loans and payments
- `DELETE /api/microfinance/settings/routes/{id}` → `Microfinance/RouteController::destroy` (line 55)
- `DELETE /api/microfinance/settings/centers/{id}` → `Microfinance/CenterController::destroy` (line 67)
- `DELETE /api/microfinance/settings/groups/{id}` → `Microfinance/GroupController::destroy` (line 67)
- **No permission check.** The function is one line: `$route->delete()`.
- Database: `mf_routes → mf_centers, mf_groups, mf_loan_requests` are `CASCADE`, and `mf_loan_requests → mf_loan_collections, mf_loan_guarantors, mf_loan_request_documents` are `CASCADE`.
- Today there are only **3 routes** holding **247 loans** and **8,260 payments**. One click on the settings page (`frontend/app/dashboard/microfinance/settings/page.tsx`) can remove a large part of the loan book for ever.

### C3. Deleting a customer deletes their finance loans and savings history
- `DELETE /api/customers/{id}` → `CustomerController::destroy` (`backend/app/Http/Controllers/Api/CustomerController.php:913`)
- Guard: only "can this user see the customer". No role check. No check for active loans or money.
- `Customer` has no soft delete, so the row is removed and the database cascades:
  - `finances` (+ `finance_collections`, `finance_documents`, `finance_workflow_events`) – the finance soft delete is skipped, rows are gone for ever
  - `savings_accounts` (+ `savings_account_transactions`)
  - `draft_loans`, `customer_documents` (rows only; the files stay on disk)
- Microfinance loans link to the customer only by `customer_no` text, so they stay but point to a customer that no longer exists.
- Reach today: 64 customers have finance loans, 316 have savings accounts (6,591 savings transactions).
- No delete button was found in the frontend, but the API is open to any logged-in user who can see the customer.

### C4. Deleting a microfinance loan is a hard delete
- `DELETE /api/microfinance/loan-requests/{id}` → `Microfinance/LoanRequestController::destroy` (line 6022). Guard: Super Admin.
- Deletes document files, then `collections()->withTrashed()->forceDelete()` (also removes payments that were already soft-deleted – the only record of earlier deletes), then the loan row. Guarantors and document rows go by CASCADE.
- Breaks golden rule 6 ("never hard-delete loans, payments or customers"). Compare: finance loan delete is already a soft delete.

### C5. Deleting an employee removes wallet and payroll history
- `DELETE /api/hr/employees/{id}` → `HR/EmployeeController::destroy` (line 1926). Guard: `delete_employees` permission.
- Hard deletes attendance, payrolls, leaves, the employee's login user, then `forceDelete()` the employee. CASCADE also removes `employee_wallets`, `employee_wallet_bank_deposits`, `employee_wallet_cash_handovers` (collector cash history), documents, education, experience, allowances.
- Payments the person collected keep their amount, but `created_by` / `deleted_by` become NULL (the `users` → `mf_loan_collections` link is `SET NULL`), so we lose who collected the money.

### C6. Accounting deletes have weak or no permission checks
| Delete | Function | Guard |
|---|---|---|
| Bank account | `CompanyAccountController::destroy` (line 310) | **None** – any logged-in user, any branch |
| Expense | `AccountingExpenseController::destroy` (line 194) | Admin, or any user of that branch |
| Refund | `AccountingRefundController::destroy` (line 147) | Admin, or any user of that branch |
| Loan extra charge | `AccountingLoanExtraChargeController::destroy` (line 220) | Admin, or any user of that branch. Also takes the amount off the loan balance |

All are hard deletes.

### C7. Saving penalty settings deletes and re-creates all penalty rules (ids change)
- `POST /api/system/penalty-settings` → `CompanyController::updatePenaltySettings` → `writePenaltySettingsConfig` (line 150) runs `LoanPenaltyRule::query()->delete()` and creates the rules again.
- Loans store the rule as `rule_<id>`. After a save the ids are new.
- **Evidence today:** `loan_penalty_rules` holds ids 2 ("Zero Penalty Daily Loan") and 3 ("Finance Panelty"). But 244 microfinance loans have `penalty_scheme = rule_1` (a rule that no longer exists) and 3 loans have `rule_2`. The base prompt says the loans use rule 1 "Zero Penalty Daily Loan" – that rule now has id 2.
- Effect today is small because the rule is 0%, but it must be fixed before any non-zero penalty is used. **Owner question:** which rule should the 3 `rule_2` loans have?

### C8. Other money deletes that leave no trace
| Delete | Function | What happens |
|---|---|---|
| Mortgage | `MortgageController::destroy` (line 842), Admin / Super Admin | Hard delete of mortgage, payments, schedules, document files; CASCADE assets, guarantors, valuations |
| Savings transaction | `SavingsAccountController::destroyTransaction` (line 1063), Super Admin | Hard delete; rewrites `balance_before/after` of every later row and the account balance |
| Microfinance holiday | `Microfinance/HolidayController::destroy` (line 98), **no check** | Moves loan due dates back (`restoreLoanDatesFromHolidayShifts` or a "legacy inference" guess) – changes loan data |
| Microfinance loan product | `Microfinance/LoanProductController::destroy` (line 109), **no check** | Hard delete; loans keep `mf_loan_product_id` pointing to nothing (no FK) |
| Branch | `CompanyController::destroy` (line 1467), **no check** | Blocked if HR / customers / mortgages exist; otherwise CASCADE removes the branch's expenses, refunds, extra charges, bank accounts, templates |

---

## 3. Full list of delete functions

Legend
- **Type:** `SOFT` = `deleted_at`, row kept · `HARD` = row removed · `FILE` = file removed from disk · `CASCADE` = database removes child rows too · `REPLACE` = old rows deleted and new ones written
- **Guard:** who may call it. "None" = any logged-in user (route only has `auth:sanctum`).
- **Log:** priority for the activity log. **P1** = money / loan / customer / system, must log with before-snapshot and reason. **P2** = staff / setup data, log. **P3** = personal or technical, optional.
- File paths are under `backend/app/Http/Controllers/`. Line = start of the function.

### 3.1 Microfinance

| # | Action (UI page) | API | Function | Type | Guard | Log |
|---|---|---|---|---|---|---|
| 1 | Delete loan (`microfinance/loans/released`) | `DELETE microfinance/loan-requests/{id}` | `Api/Microfinance/LoanRequestController::destroy` :6022 | HARD + FILE + CASCADE (guarantors, documents); force-deletes payments | Super Admin | P1 |
| 2 | Delete payment / invoice (`microfinance/payments`) | `DELETE microfinance/collections/{id}` | `Api/Microfinance/LoanCollectionController::destroy` :1134 | SOFT (`deleted_by`, optional `deletion_reason`); reverses collector wallet; rebuilds loan | Admin or manager, own branch | P1 |
| 3 | Delete route (`microfinance/settings`) | `DELETE microfinance/settings/routes/{id}` | `Api/Microfinance/RouteController::destroy` :55 | HARD + CASCADE centers, groups, **loans, payments** | **None** | P1 |
| 4 | Delete center (`microfinance/settings`) | `DELETE microfinance/settings/centers/{id}` | `Api/Microfinance/CenterController::destroy` :67 | HARD + CASCADE **loans, payments**; groups SET NULL | **None** | P1 |
| 5 | Delete group (`microfinance/settings`) | `DELETE microfinance/settings/groups/{id}` | `Api/Microfinance/GroupController::destroy` :67 | HARD + CASCADE **loans, payments** | **None** | P1 |
| 6 | Delete loan product (`microfinance/settings`) | `DELETE microfinance/settings/loan-products/{id}` | `Api/Microfinance/LoanProductController::destroy` :109 | HARD (loans keep a dead product id) | **None** | P1 |
| 7 | Delete holiday (`microfinance/settings`) | `DELETE microfinance/settings/holidays/{id}` | `Api/Microfinance/HolidayController::destroy` :98 | HARD + CASCADE shift rows; **changes loan due dates** | **None** | P1 |
| 8 | Edit loan request (guarantors) | `PUT microfinance/loan-requests/{id}` | `Api/Microfinance/LoanRequestController::update` :4384 (delete at :4649) | REPLACE guarantors | as update | P2 |
| 9 | Upload guarantor photo / signature | (guarantor media) | `Api/Microfinance/LoanRequestController::storeGuarantorMedia` :4787 | FILE (old image replaced) | as upload | P3 |
| 10 | Save penalty settings | `POST system/penalty-settings` | `CompanyController::updatePenaltySettings` :717 → `writePenaltySettingsConfig` :150 | REPLACE all penalty rules (**ids change**, see C7) | System admin | P1 |

### 3.2 Finance (leasing / Speed Draft)

| # | Action (UI page) | API | Function | Type | Guard | Log |
|---|---|---|---|---|---|---|
| 11 | Remove loan (`finance/approvals`) | `DELETE finances/{id}` | `Api/FinanceController::destroy` :1498 | SOFT loan + SOFT payments | Super Admin | P1 |
| 12 | Delete payment (`finance/collections`) | `DELETE finances/{id}/collections/{cid}` | `Api/FinanceController::destroyCollection` :5172 | SOFT + rebuilds the whole ledger (see issues L3/L4 in `FINANCE_ARREARS_PENALTY_ISSUES.md`) | Branch / finance manager (`canEditFinanceTerms`) | P1 |

Note: `finance_workflow_events` already records approvals (523 rows) but **no delete event**. It is also `CASCADE` on `finances`, so a hard delete (e.g. through C3) removes the history too.

### 3.3 Mortgages

| # | Action (UI page) | API | Function | Type | Guard | Log |
|---|---|---|---|---|---|---|
| 13 | Delete mortgage (`mortgages/approvals`) | `DELETE mortgages/{id}` | `Api/MortgageController::destroy` :842 | HARD mortgage, payments, schedules + FILE + CASCADE assets, guarantors, valuations, documents | Admin / Super Admin | P1 |

### 3.4 Customers

| # | Action (UI page) | API | Function | Type | Guard | Log |
|---|---|---|---|---|---|---|
| 14 | Delete customer (no button found) | `DELETE customers/{id}` | `Api/CustomerController::destroy` :913 | HARD + CASCADE **finances, finance payments, savings accounts, savings transactions**, draft loans, document rows | Can see the customer | P1 |
| 15 | Delete customer document (`microfinance/customers`) | `DELETE customers/{id}/documents/{doc}` | `Api/CustomerDocumentController::destroy` :124 | HARD + FILE | Can see the customer | P1 |
| 16 | Replace customer photo | (photo upload) | `Api/CustomerController::uploadPhotoByCode` :538 | FILE (old photo) | as upload | P3 |

### 3.5 Savings

| # | Action (UI page) | API | Function | Type | Guard | Log |
|---|---|---|---|---|---|---|
| 17 | Remove account (`savings-deposits/accounts`) | `DELETE savings-accounts/{id}` | `Api/SavingsAccountController::destroy` :407 | HARD (only if no transactions) | Admin | P1 |
| 18 | Delete transaction (`savings-deposits/transactions`) | `DELETE savings-accounts/{id}/transactions/{tid}` | `Api/SavingsAccountController::destroyTransaction` :1063 | HARD + rewrites later balances | Super Admin | P1 |

### 3.6 Accounting

| # | Action (UI page) | API | Function | Type | Guard | Log |
|---|---|---|---|---|---|---|
| 19 | Delete bank account (accounting panel) | `DELETE companies/{c}/accounts/{a}` | `Api/CompanyAccountController::destroy` :310 | HARD (main / cash accounts blocked) | **None** | P1 |
| 20 | Delete expense (`accounting/expenses`) | `DELETE companies/{c}/expenses/{e}` | `Api/AccountingExpenseController::destroy` :194 | HARD | Admin or branch user | P1 |
| 21 | Delete refund | `DELETE companies/{c}/refunds/{r}` | `Api/AccountingRefundController::destroy` :147 | HARD | Admin or branch user | P1 |
| 22 | Delete loan extra charge (`accounting/loan-extra-charges`) | `DELETE companies/{c}/loan-extra-charges/{x}` | `Api/AccountingLoanExtraChargeController::destroy` :220 | HARD + **changes loan balance** | Admin or branch user | P1 |

### 3.7 Branches, company and system

| # | Action (UI page) | API | Function | Type | Guard | Log |
|---|---|---|---|---|---|---|
| 23 | System reset (`company-settings`) | `POST system/reset` | `CompanyController::resetSystem` :1856 | `migrate:fresh` + seed, all public files, all tokens | Super Admin e-mail + password | P1 |
| 24 | Full system reset (`company-settings`) | `POST system/reset-full` | `CompanyController::resetSystemFull` :2035 | `migrate:fresh`, all public files, all tokens | Super Admin e-mail + password | P1 |
| 25 | Delete branch (`branches`) | `DELETE companies/{id}` | `CompanyController::destroy` :1467 | HARD + CASCADE expenses, refunds, extra charges, bank accounts, templates | **None** | P1 |
| 26 | Save branch leaders | (branch save) | `CompanyController::syncLeadershipAssignments` :227 | REPLACE | as update | P2 |
| 27 | Delete document template | `DELETE companies/{c}/document-templates/{t}` | `Api/CompanyDocumentTemplateController::destroy` :103 | HARD + FILE | **None** | P2 |
| 28 | Replace company logo | (logo upload) | `CompanyController::uploadLogo` :1451 | FILE | as upload | P3 |
| 29 | Backup temp files | (backup download) | `CompanyController::backup` :1483, `databaseBackup` :1713 | FILE (temp only) | as backup | P3 |

### 3.8 HR

| # | Action (UI page) | API | Function | Type | Guard | Log |
|---|---|---|---|---|---|---|
| 30 | Delete employee (`hrm/employees`) | `DELETE hr/employees/{id}` | `Api/HR/EmployeeController::destroy` :1926 | HARD (`forceDelete`) + attendance, payrolls, leaves, login user + CASCADE **wallets, bank deposits, cash handovers**, docs | `delete_employees` | P1 |
| 31 | Delete payroll | `DELETE hr/payrolls/{id}` | `Api/HR/PayrollController::destroy` :275 | HARD | **None** | P1 |
| 32 | Delete allowance / deduction (`hrm/employees`) | `DELETE hr/employees/{e}/allowances-deductions/{id}` | `Api/HR/EmployeeAllowanceDeductionController::destroy` :168 | HARD | `edit_employees` | P2 |
| 33 | Delete attendance | `DELETE hr/attendance/{id}` | `Api/HR/AttendanceController::destroy` :250 | HARD | **None** | P2 |
| 34 | Delete leave (`hrm/leaves`) | `DELETE hr/leaves/{id}` | `Api/HR/LeaveController::destroy` :165 | HARD | **None** | P2 |
| 35 | Delete leave type (`hrm/leaves`) | `DELETE hr/leave-types/{id}` | `Api/HR/LeaveTypeController::destroy` :68 | HARD | **None** | P2 |
| 36 | Delete department (`hrm/departments`) | `DELETE hr/departments/{id}` | `Api/HR/DepartmentController::destroy` :198 | HARD (blocked if staff assigned) | **None** | P2 |
| 37 | Delete designation (`hrm/designations`) | `DELETE hr/designations/{id}` | `Api/HR/DesignationController::destroy` :99 | HARD; moves staff to a fallback designation | **None** | P2 |
| 38 | Delete employee document | `DELETE hr/employees/{e}/documents/{d}` | `Api/HR/EmployeeDocumentController::destroy` :91 | HARD + FILE | `edit_employees` | P2 |
| 39 | Delete employee education | `DELETE hr/employees/{e}/education/{id}` | `Api/HR/EmployeeEducationController::destroy` :114 | HARD | `edit_employees` | P2 |
| 40 | Delete employee experience | `DELETE hr/employees/{e}/experience/{id}` | `Api/HR/EmployeeExperienceController::destroy` :114 | HARD | `edit_employees` | P2 |
| 41 | Delete candidate (`hrm/candidates`) | `DELETE hr/candidates/{id}` | `Api/HR/CandidateController::destroy` :220 | SOFT row, but CV / letter / photo files HARD deleted | **None** | P2 |
| 42 | Delete candidate document | `DELETE hr/candidates/{c}/documents/{d}` | `Api/HR/CandidateDocumentController::destroy` :40 | HARD + FILE | **None** | P2 |
| 43 | Delete candidate education | `DELETE hr/candidates/{c}/educations/{id}` | `Api/HR/CandidateEducationController::destroy` :56 | HARD | **None** | P2 |
| 44 | Delete candidate experience | `DELETE hr/candidates/{c}/experiences/{id}` | `Api/HR/CandidateExperienceController::destroy` :56 | HARD | **None** | P2 |
| 45 | Edit candidate (CV / photo / interviewers) | `PUT hr/candidates/{id}` | `Api/HR/CandidateController::update` :115 | FILE + REPLACE interviewers | as update | P3 |
| 46 | Schedule / edit interview | interview routes | `CandidateController::scheduleInterview` :169, `CandidateInterviewController::store` :20 / `update` :50 | REPLACE interviewers | as update | P3 |

### 3.9 Users, roles and login

| # | Action (UI page) | API | Function | Type | Guard | Log |
|---|---|---|---|---|---|---|
| 47 | Delete role (`hrm/roles`) | `DELETE roles/{id}` | `RoleController::destroy` :101 | HARD + removed from all users | `delete_roles` | P1 |
| 48 | Remove role from user | `POST roles/remove-from-user` | `RoleController::removeFromUser` :146 | detach | `assign_roles` | P1 |
| 49 | Change role permissions | `PUT roles/{id}`, permissions route | `RoleController::update` :76, `updatePermissions` :169 | REPLACE | `edit_roles` | P1 |
| 50 | Delete permission | `DELETE permissions/{id}` | `PermissionController::destroy` :144 | HARD + CASCADE role links | `delete_permissions` | P1 |
| 51 | Reset password | `POST reset-password` | closure in `routes/api.php` :118 (delete at :141) | all tokens of the user | reset token | P2 |
| 52 | Logout | `POST logout` | `AuthController::logout` :186 | current token | logged in | P3 |
| 53 | Forgot password | `POST forgot-password` | `AuthController::forgotPassword` :193 | old reset tokens | public, throttled | P3 |

### 3.10 Personal and technical

| # | Action | API / command | Function | Type | Log |
|---|---|---|---|---|---|
| 54 | Clear read notifications | `DELETE notifications/read` | `Api/UserNotificationController::clearRead` :950 | HARD (own rows) | P3 |
| 55 | Reset dashboard widgets | `DELETE dashboard/widgets` | `Api/UserDashboardWidgetController::reset` :96 | HARD (own rows) | P3 |
| 56 | Prune expired cache | artisan command | `Console/Commands/PruneExpiredDatabaseCache::handle` | HARD (cache rows) | none |

### 3.11 Dead code
- `backend/app/Http/Controllers/Api/LoanRequestController.php` has the same `destroy` (:5333), `update` and `storeGuarantorMedia` as the microfinance controller, but **no route uses it**. Remove it later so nobody adds a route to the old copy by mistake.

---

## 4. What is recorded today

| Place | What it keeps | Gaps |
|---|---|---|
| `mf_loan_collections.deleted_by`, `deletion_reason`, `deleted_at` | Who deleted a microfinance payment and when | Reason is optional (only 3 of 93 deleted payments have one). Lost when the loan is deleted (C4 force-deletes them) |
| `finances.deleted_at`, `finance_collections.deleted_at` | When | Not who, not why |
| `finance_workflow_events` | Finance approval steps | No delete events; removed by CASCADE on a hard delete |
| `employees.deleted_at`, `candidates.deleted_at` | – | Employee delete uses `forceDelete`, so this is never used |
| Laravel log (`storage/logs`) | Only errors | No user actions |

---

## 5. Requirements for the activity log

1. **Who** – user id, plus a copy of name, role and branch at that moment (the user may be deleted later).
2. **What** – action name, the record type and id, and a readable label (e.g. loan code `RL-TDM-DL-001-L0026`, receipt no).
3. **Before / after** – full snapshot of the record before a delete or change, **including the child rows a cascade will remove**.
4. **Why** – a reason, **required** for every P1 delete.
5. **When** – UTC time and the business date (`Asia/Colombo`).
6. **Where** – IP address, user agent, request id, page / route.
7. **Money impact** – amount affected (payment amount, balance change), so the log can be totalled.
8. **Cannot be changed** – no update or delete of log rows from the application; tamper check with a hash chain.
9. **Survives everything** – a delete, a cascade, and even a system reset (C1).
10. **Private** – snapshots contain customer data. Only Super Admin / auditor can read it. Never sent to outside services (golden rule 9).

---

## 6. Proposed architecture

### 6.1 Overview

```
 Controller action (delete / money change)
        │
        │ 1. load record + children (snapshot)        ┌──────────────────────────┐
        │ 2. ActivityLogger::record(...)  ───────────▶│ activity_logs (MySQL)    │  same DB transaction
        │ 3. do the delete                            │ append-only, hash chain  │  → rolls back with the delete
        │                                             └──────────────────────────┘
        │ after commit                                 ┌──────────────────────────┐
        └────────────────────────────────────────────▶│ storage/logs/activity-   │  JSON line per event
                                                       │ YYYY-MM-DD.log (file)    │  → survives migrate:fresh
                                                       └──────────────────────────┘
 Safety net: LogsActivity trait on every model (Eloquent created / updated / deleted events)
```

### 6.2 Table `activity_logs`

| Column | Type | Notes |
|---|---|---|
| `id` | bigint, auto | |
| `uuid` | char(36), unique | stable id for the file mirror |
| `occurred_at` | timestamp (UTC) | |
| `business_date` | date | from `config('app.business_timezone')` |
| `actor_user_id` | bigint, nullable, **no FK** | no FK, so deleting a user never removes the log |
| `actor_name`, `actor_role`, `actor_branch_id` | snapshot at that time | |
| `ip_address`, `user_agent`, `request_id`, `route` | | |
| `module` | varchar(40) | `microfinance`, `finance`, `mortgage`, `savings`, `accounting`, `customer`, `hr`, `access`, `system` |
| `action` | varchar(80), indexed | e.g. `mf_loan.deleted`, `finance_payment.deleted`, `system.reset` |
| `category` | enum | `delete`, `soft_delete`, `restore`, `update`, `create`, `money`, `auth`, `system` |
| `severity` | enum | `critical` (P1), `normal` (P2), `info` (P3) |
| `subject_type`, `subject_id` | **no FK** | e.g. `mf_loan_requests`, 123 |
| `subject_label` | varchar(120) | loan code, receipt no, account no – **not** names / NIC |
| `branch_id` | bigint, nullable | for branch filtering |
| `reason` | text, nullable | required for P1 deletes |
| `before` | JSON | full row before the change |
| `after` | JSON, nullable | row after (updates) |
| `related` | JSON, nullable | child rows removed by cascade (or counts + ids when very large) |
| `amount_impact` | decimal(15,2), nullable | money moved / removed |
| `prev_hash`, `row_hash` | char(64) | `row_hash = sha256(prev_hash + payload)`; a broken chain shows tampering |

Indexes: `(module, action)`, `(subject_type, subject_id)`, `actor_user_id`, `business_date`, `branch_id`.

Rules:
- **No foreign keys** to other tables, so no cascade can ever remove a log row.
- The `ActivityLog` model throws on `updating` and `deleting` (append-only). No API route to change or delete logs.
- Known limit: the app uses MySQL `root`. True write-only protection needs a separate DB user with `INSERT, SELECT` only on `activity_logs` (owner / server decision).

### 6.3 File mirror (survives a system reset)
- New log channel `activity` (daily file `storage/logs/activity-YYYY-MM-DD.log`, one JSON line per event, written with `DB::afterCommit`).
- `storage/logs` is not on the public disk, so `clearPublicStorageData()` and `migrate:fresh` do not touch it.
- Add these files to the server backup. Keep them at least 7 years (or the owner's retention rule).

### 6.4 Code pieces
| Piece | Job |
|---|---|
| `App\Services\ActivityLog\ActivityLogger` | One method `record(action, subject, before, after, related, reason, amount)`. Fills actor, IP, business date, hash; writes DB row; queues the file line after commit. One source of truth – no controller writes `activity_logs` directly. |
| `App\Services\ActivityLog\DeletionSnapshot` | Builds `before` + `related` for a record, following the cascade map from section 2 / 3 (e.g. route → centers, groups, loans, payments). |
| `App\Models\Concerns\LogsActivity` (trait) | Safety net on all models: logs Eloquent `created / updated / deleted / restored`. Catches deletes nobody remembered. |
| `App\Http\Middleware\AssignRequestId` | Adds a request id to every request, so all log rows from one click can be grouped. |
| Request rule `deletion_reason` | `required|string|min:5|max:500` on every P1 delete endpoint. |
| Frontend `ConfirmDeleteDialog` | Shared dialog that shows what will be removed (including cascaded counts from the API) and asks for the reason. |

**Why both the trait and explicit calls:** the trait does **not** see query-builder deletes (`Model::where(...)->delete()`, `DB::table(...)->delete()` – used in finance, mortgage, employee deletes) and does **not** see database cascades. So P1 actions call `ActivityLogger` explicitly with a full snapshot; the trait covers everything else.

**Package option:** `spatie/laravel-activitylog` gives the trait part ready-made. It does not give the cascade snapshot, hash chain or file mirror, so we would still build those. Recommendation: build the small service ourselves (no new dependency, fits our rules); consider Spatie only if we want its viewer helpers.

### 6.5 Activity Log screen
- New page `dashboard/activity-log` (read-only). Filters: date range (business date), user, branch, module, action, severity, record (e.g. loan code).
- Row opens a detail view: before / after side by side, related (cascaded) rows, reason.
- Permission `view_activity_log` (Super Admin and an "Auditor" role). Export to CSV for the auditor.
- A "verify chain" button that re-checks the hashes.

### 6.6 Beyond deletes (later phases)
Once the logger exists, also log: payment create, loan approve / release / hold / close, edit of loan terms, manual arrears change, holiday add (it moves due dates), wallet approve / reject, login / failed login, role and permission changes, data repair commands run with `--apply`, night jobs (summary only).

---

## 7. Suggested order of work

| Phase | Work | Why first |
|---|---|---|
| **0 – Safety (urgent)** | 1. Turn off `system/reset` and `system/reset-full` on the live server (env flag, default off). 2. Add permission checks to the 18 unguarded deletes (start with routes / centers / groups, customers, bank accounts, branch, holidays, MF loan products, payroll). 3. Block delete when children exist (route / center / group with loans, customer with loans or savings, product used by loans). 4. Migration: change `customers → finances / savings_accounts / draft_loans` and `mf_routes / mf_centers / mf_groups → mf_loan_requests` from `CASCADE` to `RESTRICT`. | Each of these can remove real money records today in one click, and no log could bring them back. |
| **1 – Logger** | `activity_logs` table, `ActivityLogger`, file mirror, request id. Log all P1 deletes (section 3) with snapshot + required reason. | Gives "who / what / when / why" for the risky actions. |
| **2 – Soft delete** | Change P1 hard deletes to soft delete: MF loan (stop `forceDelete` of payments), customer, mortgage + payments, savings transaction, accounting expense / refund / extra charge, payroll. Add a Super Admin "restore" with its own log entry. | Golden rule 6; makes recovery possible. |
| **3 – Penalty rule ids** | Save penalty settings by update / insert, never delete-all; repair `rule_1` / `rule_2` on loans (dry-run first, owner decides – C7). | Must be done before any non-zero penalty. |
| **4 – Coverage** | `LogsActivity` trait on all models; log P2 / P3; non-delete money actions (section 6.6). | Completeness. |
| **5 – Screen** | Activity Log page, export, chain check. | Lets the owner and auditor use it. |

---

## 8. Owner decisions needed

1. May we switch off the system reset buttons on the live server (C1)?
2. Who may delete: routes / centers / groups, customers, branches, bank accounts, holidays, payroll? (Suggestion: Super Admin only, with a reason.)
3. Should deleting a customer that has loans or savings be blocked completely (suggested), or only soft-deleted?
4. Penalty rules (C7): the 3 loans on `rule_2` – which rule should they have?
5. How long must the activity log be kept (suggestion: at least 7 years, never deleted)?
6. Who may read the activity log (it contains customer data)?
