# Base Prompt – MicroCredit System (for AI agents)

Read this whole file before you do any work in this project.
These rules are mandatory. If a user request conflicts with a rule, stop and ask the user.

---

## 1. What this system is

A live microfinance / lending system for a real company in Sri Lanka.
It holds **real customers and real money**. A wrong number means a customer pays the wrong amount.

Modules: Microfinance loans (daily / weekly / monthly), Finance (vehicle leasing, speed draft), Mortgages, Savings, HR / Payroll, Accounting reports, SMS.

## 2. Stack and environment

| Part | Details |
|---|---|
| Backend | Laravel 12, PHP 8.2+, Sanctum tokens – `backend/` |
| Frontend | Next.js 16, React 19, TypeScript – `frontend/` (calls `/api/*`, proxied to `http://127.0.0.1:8000`) |
| Database | MySQL (XAMPP), database `microfinanceprov4`, user `root`, no password |
| OS | Windows (XAMPP). Shell is Git Bash or PowerShell |
| MySQL client | `/c/xampp/mysql/bin/mysql -uroot microfinanceprov4` |
| PHP | `C:\xampp\php\php.exe` |
| Cache | `CACHE_STORE=failover` (database first, then file) |
| Scheduler | Windows Task Scheduler runs `backend/scripts/windows/run-scheduler.bat` every minute |

## 3. Golden rules (never break these)

1. **Never change live data without a backup.** Before any data change, dump the affected tables to `backend/storage/app/backups/<name>_<YYYYMMDD_HHMMSS>.sql`.
2. **Dry run first.** Any data repair must be an artisan command with a dry-run default and an `--apply` option. Show the dry-run result before applying.
3. **Guard data fixes.** A fix for a specific record must check the current wrong value first, so running it twice changes nothing.
4. **Ask before deciding money questions.** Refunds, write-offs, which customer keeps a loan code, which value is "correct" when evidence is unclear: show the evidence, then ask. Do not guess.
5. **Prove the correct value.** Use evidence (payments history, charges %, product settings, formula) before calling a value wrong. Show your calculation.
6. **Do not delete records.** Payments use soft delete (`deleted_at`). Never hard-delete loans, payments or customers.
7. **Do not commit or push** unless the user asks. Never commit `.env`, database dumps or backups.
8. **Never run destructive commands** (`migrate:fresh`, `migrate:reset`, `db:wipe`, `DROP`, `TRUNCATE`, `git reset --hard`) on this database.
9. **Keep customer data private.** Do not send names, NIC numbers, phone numbers or emails to any outside service.
10. **Record every change** in `document/UPDATES.md` (see section 8).

## 4. Business rules you must know (Microfinance)

### Loan status meaning (important – names are not obvious)
| Status | Meaning |
|---|---|
| `requested` | Request created, in approval workflow |
| `approved` | **Active loan** – money given, customer is paying |
| `released` | **Paid off / settled** – nothing more is owed |
| `hold` | Paused |
| `closed` / `rejected` | Ended / refused |

### Loan formula (flat interest)
```
unitDays(day)=1, week=monthDays/4, month=monthDays, year=monthDays*12
ratePerInstallment = rate% * unitDays(refund_option) / unitDays(product.interest_calculation_scheme)
refundable  = loan_amount + loan_amount * ratePerInstallment * terms
installment = refundable / terms
```
Reducing interest uses the standard annuity formula with the same `ratePerInstallment`.
`assumed_month_days` is normally **30**. A 26-day value caused wrong loans before – watch for it.
The server calculates refundable and installment itself (`enforceServerRepaymentAmounts`). Never trust form values.

### Charges
Document / stamp / insurance charges are a % of the **loan amount** (from the product). They are good evidence of the real loan amount.

### Payments (`mf_loan_collections`)
- Split per payment: penalty first, then interest (fixed per installment = (refundable − loan_amount) / terms), rest is capital.
- Penalty taken can never be more than the payment.
- Capital is capped at the outstanding principal. Extra goes to interest.
- `capital_amount + interest_amount + penalty_amount` must equal `collected_amount`.
- No future payment dates (checked against the business date).

### Balances
- **Customer owes = refundable_amount − total collected (penalties included).** Do not change this rule without the owner – it decides every customer's balance.
- Totals of "outstanding", "pending", "expected profit", "default rate" use **`approved` loans only** (`released` = paid off, owes 0). Never use `max(loan_balance, refundable − collected)` – `loan_balance` is capital only.
- `loan_balance` = loan_amount − capital collected (+ extra charges applied to balance). Reports read this field.
- Loan is paid off when capital is fully paid **or** the full refundable amount is collected → status `released`, `loan_balance = 0`, `arrears_balance = 0`.
- `arrears_balance`: positive = customer owes; negative = paid ahead. Never more than what the customer still owes.

### Penalties
- All active loans use rule 1 "Zero Penalty Daily Loan" (0%) today.
- List preview and actual charge use the same method (late days from the current `due_date`). Before enabling a non-zero penalty rule, the penalty design must be reviewed with the owner.

### Business date
- Server runs in UTC. For business dates ("today", no-future-date checks, night job) use `config('app.business_timezone')` = `Asia/Colombo`. In the frontend never use `toISOString()` for a date – use the local date.

### Holidays and working days
- A date in the holiday list (`mf_holidays`, active) = office closed. No collections, no due dates.
- Every other day is a working day, **including Sunday**. Sunday is closed only if it is added to the holiday list. Do not add automatic Sunday skipping.

### Dates
- All schedule dates go through `App\Services\Microfinance\LoanScheduleCalendar` (holiday skip + center meeting day). Do not write your own date-step code.
- Schedule = `terms_count` due dates. First due = `loan_end_date` minus (terms − 1) steps. Each step skips holidays, so the schedule can run past `loan_end_date`.
- Night job `microfinance:recalculate-arrears` (00:10) adds one installment for each schedule date whose grace period has passed, until all terms are due. It keeps existing arrears (never rebuilds from zero – staff may have adjusted them). Arrears are capped at what is left on the contract. Only `approved` loans. Log: `backend/storage/logs/microfinance-arrears.log`.

### Owner decisions (do not reopen)
- RL-TDM-DL-001-L0026 (2,000 short) and RL-TDM-DL-002-L0056 (10,000 short) are written off by the owner. Leave them as paid off.

### Loan codes
Format `<PREFIX>-L0001`. Next code = highest number used for that prefix + 1. Codes must be unique.

## 5. Finance module (vehicle leasing / speed draft)
- `refund_amount` on `finances` = **total contract payable** (not a refund).
- `balance_amount` is already net of payments. Opening contract = `balance_amount + total_paid_amount`.
- Products with "draft" in the name are Speed Draft (interest-only installments).

## 6. How to work

1. **Understand first.** Read the related code and check real data with read-only SQL before changing anything.
2. **Find the root cause.** Fix the cause in code, then repair the data. Do not only patch numbers.
3. **Small, focused changes.** Match the existing code style. No unrelated refactors.
4. **One source of truth.** If two places calculate the same thing, make them share code.
5. **Check all similar records.** If one loan is wrong, audit all loans for the same problem and report a list.
6. **Explain in simple English.** The user reads every report. Short sentences, tables for numbers, no jargon.

## 7. How to verify (do this before saying "done")

| Change | Check |
|---|---|
| PHP file | `php -l <file>` |
| Frontend file | `cd frontend && npx tsc --noEmit -p .` (check only your files' errors) |
| Data repair | dry run → apply → run again (must change nothing) → re-audit |
| Calculation | test with real records and compare against the stored values |
| After data/API changes | `php artisan cache:clear` |

Note: `php artisan test` fails on SQLite because old migrations use MySQL-only `MODIFY`. This is a known old problem, not your change. Say so if tests fail for this reason.

Report honestly: what you checked, what passed, what you could not check.

## 8. Update log (required)

After **every** change, add an entry at the **top** of `document/UPDATES.md`:

```
## YYYY-MM-DD – Short title

**Problem**
- what was wrong

**What we changed**
- the fix

**Files**
- `path/to/file`

**You need to do**
- actions for the user (only if there are any)
```

Use simple English and real dates (YYYY-MM-DD).

## 9. Going live checklist

1. Back up the live database.
2. Deploy code.
3. `php artisan migrate`
4. Run repair commands as a dry run, check, then with `--apply`.
5. `php artisan config:clear` and `php artisan cache:clear`
6. `.env`: `CACHE_STORE=failover`
7. Scheduler task is installed (section 2) and the arrears log shows a run next morning.
