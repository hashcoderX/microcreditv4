# Finance & Speed Draft – Arrears and Penalty Check

**Date checked:** 2026-12-03 (business date, Asia/Colombo)
**What was checked:**
- Arrears code in `backend/app/Http/Controllers/Api/FinanceController.php` (`computeFinanceArrearsAsOf`, `storeCollection`, `recalculateFinanceCollectionsState`, `initializeApprovalTrackingFields`, `capFinanceArrears`, `applySpeedDraftAutoArrears`) and `backend/app/Services/SpeedDraftCalculator.php`
- Penalty rules (`loan_penalty_rules`) and how finance uses them
- Every leasing loan (20) and every active Speed Draft (47) in the database

**How it was checked:**
- Read-only SQL.
- Two dry runs that save nothing: `finance:repair-ledger` and `finance:speed-draft-arrears`.
- A replay of every Speed Draft history inside a database transaction that was rolled back.

**Nothing was changed** – no code and no data.

---

## Summary

| # | Problem | Module | Level |
|---|---|---|---|
| L1 | The due date restarts from the payment date, so late payers show too little arrears | Leasing | **High** |
| L2 | Money paid ahead is not carried to the next installment, so customers who paid ahead show arrears | Leasing | **High** |
| L3 | Deleting a payment (or the repair command) works the arrears out differently from the live screen | Leasing | **High** |
| L4 | Deleting a payment (or the repair command) removes extra charges added to the balance | Leasing | **High** |
| L5 | The database was imported again after the 2026-11-28 repair. Old wrong splits are back, and #41 is paid in full but still "active" | Leasing data | Medium |
| S1 | Months with no payment are never charged interest while the night job is off | Speed Draft | **High** |
| S2 | Interest is matched to the calendar month of the payment, not the due period (double or missed interest) | Speed Draft | Medium |
| S3 | Arrears are too low on 4 loans whose old history recorded unpaid interest as 0-amount rows | Speed Draft data | Medium |
| S4 | The automatic arrears were applied once (6 loans), but the nightly run is still switched off | Speed Draft | Medium |
| P1 | A 5% finance penalty rule is active, but no finance loan is ever charged a penalty | Penalty | Owner decision |

**Do not run `php artisan finance:repair-ledger --apply` now.** Because of L3 and L4 it would:
- cut arrears on 4 loans (for example #49 from 67,301.61 to 2,638.33)
- remove the 13,200 insurance charge from loan #55

---

## Part 1 – Leasing (vehicle leasing, fixed rate)

All 20 leasing loans are monthly, fixed (flat) rate, and have **no manual schedule**. So all of them use the "rolling due date" code path described below.

### L1. The due date restarts from the payment date (High)

**Where:** `resolveFinanceRollingDueDate()`. It is used by `computeFinanceArrearsAsOf()` (night job and screens) and by `storeCollection()` (new payments).

**The rule in the code**
> next due date = **last payment date + 1 month** (not the contract's own due date)

**Why it is wrong**
A leasing contract has fixed due dates (start date + 1, 2, 3 … months). With the current rule, a late payment moves every later due date. Those days are never counted.

Example of the effect:
- A customer who pays a small amount every 25 days never gets a new installment added to arrears.
- The arrears stay at the same number while the customer falls further behind.
- The truth only shows after the contract end date, when the whole balance becomes overdue.

**Example – loan #63** (start 2026-07-28, installment 14,258.33)

| | Fixed contract dates | What the system does |
|---|---|---|
| Due dates passed by 2026-12-03 | 08-28, 09-28, 10-28, 11-28 = **4** | last payment 10-07 → next due 11-07 → **1** counted since then |
| Should have paid | 4 × 14,258.33 = 57,033.32 | – |
| Paid | 28,600.00 | 28,600.00 |
| **Arrears** | **28,433.32** (2 installments behind) | **14,258.33** (1 installment) |

**Example – loan #52** (start 2025-06-02, only one payment of 10,600 on 2026-11-30)
- Fixed contract dates: 18 installments due → 189,930.06 − 10,600 = **179,330.06**.
- System: **168,778.39**. The 2026-12-02 installment is not counted, because the 30 Nov payment moved the next due date to 30 Dec.

### L2. Money paid ahead is not carried forward (High)

**Where:** `storeCollection()` and `recalculateFinanceCollectionsState()`. The "schedule credit" (money paid above the arrears) is kept only for loans with a manual schedule (`$usesScheduleCredit = !$isSpeedDraft && !empty($planRows)`). No leasing loan has one, so extra money is ignored when arrears are worked out.

**Example – loan #44** (installment 17,196.67)
- 4 installments due so far = 68,786.68. The customer has paid **119,000.00**, so they are **50,213.32 ahead** (almost 3 installments).
- On **2026-12-17** (next due date) the system will show **17,196.67 arrears**. A test run with a later date confirmed this (dry run, nothing saved).
- With fixed contract dates the arrears would be **0**: the customer is still 33,016.65 ahead.
- Staff would chase a customer who is not behind.

Smaller cases of the same problem: #47 (1,100 ahead), #50 (780 ahead), #56 (1,183.38 ahead).

### Leasing arrears – every loan

Columns:
- **Stored now** = the value in the database today.
- **Current code (replay)** = what the payment-delete / repair code would set (from the `finance:repair-ledger` dry run).
- **Fixed contract dates** = installments due by 2026-12-03 × installment − total paid, never above the balance. After the end date, the whole balance is overdue.

| Loan | Stored now | Current code (replay) | Fixed contract dates | Note |
|---|---:|---:|---:|---|
| 41 | 0.00 | 0.00 | 0.00 | Paid in full, still "active" (see L5) |
| 42 | 48,700.00 | 48,700.00 | 48,700.00 | OK |
| 43 | 0.00 | 0.00 | **6,650.00** | L1 |
| 44 | 0.00 | 0.00 | 0.00 | 50,213.32 paid ahead – wrong arrears from 2026-12-17 (L2) |
| 45 | 29,826.00 | 21,466.00 | **43,462.00** | L1, L3 |
| 46 | 99,836.74 | 63,880.03 | 99,836.74 | L3 |
| 47 | 0.00 | 175.00 | 0.00 | 1,100 paid ahead (L2) |
| 48 | 0.00 | 0.00 | 0.00 | OK |
| 49 | 67,301.61 | **2,638.33** | 67,301.61 | L3 – big drop if a payment is deleted |
| 50 | 0.00 | 0.00 | 0.00 | 780 paid ahead (L2) |
| 51 | 142,965.24 | 142,965.24 | 142,965.24 | OK (no payments) |
| 52 | 168,778.39 | 168,778.39 | **179,330.06** | L1 |
| 53 | 5,390.00 | 5,390.00 | 5,390.00 | OK (end date passed, whole balance) |
| 54 | 0.00 | 0.00 | **907.53** | L1 |
| 55 | 116,899.20 | 116,899.20 | **137,073.40** | L1; replay also drops 13,200 charge (L4) |
| 56 | 13,798.33 | 13,798.33 | **12,614.95** | 1,183.38 paid ahead (L2) |
| 61 | 68,290.00 | 52,995.00 | **98,880.00** | L1, L3 |
| 62 | 0.00 | 0.00 | **10,204.43** | L1 |
| 63 | 14,258.33 | 14,258.33 | **28,433.32** | L1 |
| 73 | 0.00 | 0.00 | 0.00 | New loan, first due 2027-01-02 |
| **Total** | **776,043.84** | | **881,749.28** | **105,705.44 more with fixed contract dates** |

Check of one row (#49): start 2025-06-13, first due 2025-07-13, 17 due dates before 2026-12-03 → 17 × 26,238.33 = 446,051.61 − 378,750.00 paid = **67,301.61**.

### L3. Deleting a payment changes the arrears (High)

**Where:**
- `destroyCollection()` → `rebuildFinanceLedger()` → `recalculateFinanceCollectionsState()`
- the same path is used by `finance:repair-ledger`

**Problem**
- The stored arrears on several loans came from the old system. They match the fixed contract dates (for example #46 and #49).
- When any payment is deleted, the whole history is replayed with the L1 and L2 rules, and the arrears change a lot.

| Loan | Arrears now | After a payment delete / repair |
|---|---:|---:|
| 49 | 67,301.61 | 2,638.33 |
| 46 | 99,836.74 | 63,880.03 |
| 61 | 68,290.00 | 52,995.00 |
| 45 | 29,826.00 | 21,466.00 |

So the same loan can show different arrears depending on whether a payment was ever deleted.

### L4. Deleting a payment removes extra charges from the balance (High)

**Where:** `initializeApprovalTrackingFields()` (called by `recalculateFinanceCollectionsState()`).

**Problem**
- The rebuild resets the opening balance to the formula total (`computeTotalPayableAmount`). It ignores extra charges from Accounting → Loan Extra Charges that were added to the balance (`apply_to_loan_balance = 1`).
- It also overwrites `finance_end_date` and sets `penalty` to 0.

**Evidence – loan #55**
- Extra charge #1: "For annual motorcycle insurance", **13,200.00**, 2026-03-20, added to the balance.
- Balance now 210,499.00 + paid 164,055.00 = 374,554.00 = 361,354.00 contract + 13,200.00 charge. ✔
- After any payment delete or `finance:repair-ledger`, the balance becomes **197,299.00**, so the 13,200 charge is lost.

### L5. Data: the database was imported again after the repair (Medium)

**Problem**
- `UPDATES.md` (2026-11-28) says `finance:repair-ledger --apply` was run: 16 loans fixed, and #41 settled.
- Today's data is the state from before that repair. A newer database was imported later (loan #73 was created on 2026-12-02), and the repair was not run again.

| What | Today |
|---|---|
| Loan #41 | Paid 584,400.00 = full contract, balance 0, but status **active** |
| Payment split (interest / capital) | 17 of 20 leasing loans still have the old "reducing" split. Example: #41 shows 509,202.98 interest paid. The correct fixed split is 284,400.00. |

This affects interest-income and capital reports.

**But** do not run the repair until L3 and L4 are fixed (see the warning at the top).

---

## Part 2 – Speed Draft

All 47 active Speed Drafts: rate 78% a year = 6.5% a month, interest-only, on the "draft value" (the amount lent plus any unpaid interest added to it).

### S1. Months with no payment are never charged (High)

**Where:**
- `storeCollection()`: a payment is charged only **one** month's interest, however long it has been since the last payment.
- The fix for missed months is the night job `finance:speed-draft-arrears`. It is **switched off**: `FINANCE_SPEED_DRAFT_AUTO_ARREARS` is not set in `.env`.

**Evidence – long gaps where only one month's interest was charged**

| Loan | Last payment | Next payment | Days | Interest charged |
|---|---|---|---:|---|
| 34 | 2026-09-01 | 2026-11-30 | 90 | 1 month (1,945.24) – about 2 months missed |
| 4 | 2025-09-10 | 2025-11-15 | 66 | 1 month |
| 28 | 2026-09-25 | 2026-11-30 | 66 | 1 month |
| 60 | 2026-09-30 | 2026-11-30 | 61 | 1 month |
| 15 | 2026-10-01 | 2026-11-28 | 58 | 1 month |

### S2. Interest follows the calendar month, not the due period (Medium)

**Where:** `storeCollection()`. `paidInterestInPeriod` adds up the interest paid **between the 1st and the last day of the payment's calendar month**. The same is done in `recalculateFinanceCollectionsState()`.

**Problems**
- **Two payments a few days apart, on either side of a month end, are each charged a full month.**
  Evidence: loan **#2** (now settled) paid on 2026-10-31 (interest 6,363.66) and again on 2026-11-10 (interest **6,322.30**). That is two months' interest for 10 days.
- **A late payment restarts the period.** Next due = payment date + 1 month, so the days between the due date and a late payment are never charged. This is the same problem as leasing L1.

**Owner question:** loan #2 may have been charged about 6,322.30 too much. Should it be refunded? (Not decided – show the owner.)

### S3. Arrears too low on 4 loans with old history (Medium)

**Problem**
- In the old system, unpaid interest was recorded as **0-amount payment rows**. These rows raised the draft value but left arrears at 0.
- So the draft value is right, but the arrears (unpaid interest still owed) are too low.
- A replay with today's rules (inside a rolled-back transaction) keeps the same draft values and gives these arrears:

| Loan | Amount lent | Draft value now | Arrears stored | Arrears after replay |
|---|---:|---:|---:|---:|
| 4 | 150,000.00 | 173,598.78 | 0.00 | **25,593.25** |
| 12 | 150,000.00 | 151,773.40 | 0.00 | **2,141.00** |
| 17 | 15,000.00 | 32,759.55 | 3,876.79 | **19,516.17** |
| 60 | 99,500.00 | 133,455.24 | 0.00 | **33,955.24** |

- The replay also moves the due date of #4 and #12 from 2026-11-30 to 2026-11-29 (last payment 10-29 + 1 month).
- **Lists, reports and the "In Arrears" status read the stored arrears, so these 4 customers show as up to date or almost up to date.**

### S4. The automatic arrears were applied once, then left switched off (Medium)

**Evidence**

`storage/logs/finance-speed-draft-arrears.log`:

```
[2026-12-02 06:30] DRY   loans=11 additions=15 total=71169.89
[2026-12-02 07:06] DRY   loans=6  additions=8  total=35496.51
[2026-12-02 07:15] APPLY loans=6  additions=8  total=35496.51
```

| Loans with automatic arrears rows (2026-12-02) | 3, 17, 18, 24, 32, 35 |
|---|---|

`.env` has no `FINANCE_SPEED_DRAFT_AUTO_ARREARS=true`, so the nightly run does not happen.

**Effect**
- Loans **4, 12, 26, 29, 35** were due on 2026-11-30. Their 3 grace days end today.
- From tomorrow they will be overdue, but no interest will be added.
- Six customers had unpaid interest added once and the others did not, so customers are treated differently.

**Owner decision:** switch the nightly run on (as the 2026-12-02 entry suggested), or remove the 6 loans' automatic rows. Do not leave it half on.

---

## Part 3 – Penalties

### P1. The finance penalty rule is never used (Owner decision)

**Evidence**

| Rule | For | Type | Rate | Base | Active |
|---|---|---|---|---|---|
| Zero Penalty Daily Loan | microfinance | fixed daily | 0% | installment | yes |
| **Finance Panelty** | **finance** | **monthly %** | **5%** | **arrears amount** | **yes** |

- No finance loan has a penalty scheme saved (`repayment_plan.penalty_*` is empty on all 72 loans).
- `finances.penalty` is **0.00 on all 72 loans**.
- The server never works out a penalty for finance or Speed Draft:
  - `penalty` is only copied from the form when a loan is created.
  - It is reset to 0 by the rebuild.
  - It is never charged when a payment is posted.
- The Issue Finance page shows a "Calculated Penalty" preview and sends `calculated_penalty`, but the server ignores it.
- The Collections page shows the stored penalty, which is always 0.

**Result:** customers in arrears (for example #52, #51, #55) pay **no penalty**, although a 5%-a-month finance rule is set as active. (The rule name is also spelled "Panelty".)

**Owner question:**
- Should finance loans be charged a penalty? If yes:
  - which rule (5% a month on arrears?)
  - from which date
  - leasing only, or Speed Draft too?
- If no, switch the "Finance Panelty" rule off so nobody thinks it is charged.
- As `baseprompt.md` says, any non-zero penalty must be designed with the owner before it is switched on.

---

## Other notes (not mistakes, for information)

- **Grace days:** leasing has 0 grace days (no loan has `grace_period_days`), so an installment is in arrears the day after its due date. Speed Draft uses 3 days (config default).
- **Speed Draft compounding:** unpaid interest is added to the draft value, and next month's interest is charged on the new value (interest on interest). This is the documented product rule.
- **After the end date:** the whole leasing balance is overdue (#53: 5,390.00). This is correct.
- **Contract totals:** all 20 leasing contracts match the formula (financed × (1 + rate × years)). #55 is the formula plus the 13,200 charge.

---

## Decisions needed from the owner

1. **Leasing arrears rule (L1, L2):** use the fixed contract due dates (start + 1, 2, 3 … months), with money paid ahead counted? Then arrears = installments due − total paid, never above the balance. This would change arrears on 9 loans today (+105,705.44 in total, see the table), and stops #44 being shown in arrears from 2026-12-17.
2. **Speed Draft missed months (S1, S4):** switch the nightly automatic arrears on, or not?
3. **Speed Draft interest period (S2):** charge interest per due period (due date to due date) instead of per calendar month? And should loan #2's possible double interest (6,322.30) be refunded?
4. **Speed Draft old history (S3):** correct the arrears on #4, #12, #17 and #60 to the replay values (dry-run repair, backup first)?
5. **Penalty (P1):** charge a finance penalty or switch the rule off?

## Suggested order of work (after the decisions)

1. Fix L4 (keep extra charges in the rebuild). This is safe and needs no decision.
2. Fix L1 + L2 + L3 together: one shared arrears function used by the screens, new payments, payment delete and the night job.
3. Back up, then run `finance:repair-ledger` (dry run → check → `--apply` → run again: no change) to fix the splits and #41 (L5).
4. Speed Draft: S2 and S1 / S4 as decided, then a dry-run repair for S3.
5. Penalty, only after the owner has agreed the design.
