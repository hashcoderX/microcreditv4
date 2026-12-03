# Finance Module – Issues Found

**Date checked:** 2026-12-03
**Page checked:** `frontend/app/dashboard/finance/page.tsx` (the Finance main page, `/dashboard/finance`)
**Also checked:** the API it calls (`GET /api/finances` in `backend/app/Http/Controllers/Api/FinanceController.php`) and the real data in the `finances` table (read-only).

---

## Progress (updated 2026-12-03)

| # | Status |
|---|---|
| 1, 2, 3 | **Fixed.** Charge totals now come from the server, use the contract start date, count only issued contracts by default, and show a red message (no 0.00) if loading fails. |
| 4 | **Fixed for the Finance main page** (server adds up all contracts, no 1,000 limit). Customers and Approvals pages still load 1,000 rows – not changed yet. |
| 5 | **Fixed.** The list no longer saves arrears. New night job `finance:recalculate-arrears` (00:15). The list still loads documents because the Approvals page uses them. |
| 6 | **Closed – owner decision 2026-12-03: finance type = the security asset** (a Speed Draft secured by a vehicle is correctly "vehicle"). No data change. The code already uses it this way (Approvals picks "Vehicle / Land / Gold details" from it), and no report adds up totals by finance type. The only count that mixed them (`vehicleAccounts` on the Finance page) was removed. Group by **product** when you need leasing vs Speed Draft. |
| 7 | **Closed – owner decision 2026-12-03: correct, leave as is.** The 8 contracts with charges are exactly the ones issued in the system since 2026-11-03. The 63 older contracts were typed in later from old records without charges, on purpose. Charge totals therefore cover contracts issued in the system from 2026-11-03. |
| 8, 9, 10, 11, 13, 14 | **Fixed.** |
| 12 | **Fixed on the Finance main page** with a new shared helper `frontend/lib/logout.ts`. Other pages still use their own logout – can be switched later. |

---

## Summary

| # | Issue | Type | Level |
|---|---|---|---|
| 1 | Charge date filter uses the "entered in system" date, not the contract start date | Wrong numbers | High |
| 2 | Charge totals include contracts that were never issued | Wrong numbers | Medium |
| 3 | If the data fails to load, the page shows 0.00 charges with no warning | Wrong numbers | Medium |
| 4 | Page loads only the first 1,000 contracts | Wrong numbers (later) | Medium |
| 5 | Opening the page re-calculates and saves arrears for every contract | Speed / safety | Medium |
| 6 | "Finance type" (vehicle / other) is mixed up with the product | Data quality | Medium |
| 7 | Only 8 of 71 contracts have any charges recorded | Data question | Owner question |
| 8 | About 600 lines of an old "Register Finance" form that can never open | Dead code | Low |
| 9 | Numbers are calculated but never shown (arrears, portfolio, installment book) | Dead code | Low |
| 10 | Page text promises things the page does not show | Wording | Low |
| 11 | Whole page waits for all contracts before showing anything | Speed | Low |
| 12 | Logout leaves the user's details in the browser | Safety | Low |
| 13 | Old look still left on some parts of the page | Look | Low |
| 14 | Small code problems (unused imports, hook warnings, button inside button) | Code | Low |

---

## 1. Charge date filter uses the wrong date (High)

**Where:** `page.tsx` lines 391–399 (Finance Charge Preview, From / To date).

**Problem**
The From / To date filter checks `created_at`. That is the date the contract was **typed into the system**, not the date the contract **started**.
Many old contracts were entered in Aug–Nov 2026, but they started much earlier.

**Evidence (real data)**

| Field | Earliest | Latest |
|---|---|---|
| `created_at` (entered in system) | 2026-08-28 | 2026-11-30 |
| `start_date` (contract start) | 2024-09-02 | 2026-11-30 |

- 59 of 71 contracts have a `created_at` date that is different from the `start_date`.
- Example result: choose "From 2024-01-01 To 2024-12-31" and the page shows **0 contracts and 0.00 charges**, even though contracts started in 2024.

**Suggested fix**
Filter by `start_date` (or the issue/disbursement date), and say so in the label ("Contract start date").

---

## 2. Charge totals include contracts that were never issued (Medium)

**Where:** `page.tsx` lines 363–444. The default filter is "All statuses".

**Problem**
With "All statuses", the totals also add charges from `rejected` and `pending_approval` contracts. These contracts were never given out, so their charges were never taken.

**Evidence**
- Today 1 contract is `rejected` and 0 are `pending_approval`. The rejected one has 0.00 charges, so **today's totals are still right**.
- But as soon as a contract with charges is rejected or waiting for approval, the total will be too high.

**Suggested fix**
By default, count only issued contracts (`active` and `settled`). Keep the status filter for people who want to see the others.

---

## 3. A failed load shows 0.00 with no warning (Medium)

**Where:** `page.tsx` lines 202–203 (`catch { setRows([]) }`).

**Problem**
If `/api/finances` fails (server down, session expired, timeout), the page quietly shows **0 rows and 0.00 for every charge**. Staff cannot tell the difference between "no charges" and "could not load".

**Suggested fix**
Show a clear red message ("Could not load finance data. Please refresh.") and do not show the totals.

---

## 4. Only the first 1,000 contracts are loaded (Medium – later)

**Where:** `page.tsx` line 192 (`per_page: 1000`).

**Problem**
The page asks for one page of 1,000 contracts and adds up only those. When there are more than 1,000 contracts, the charge totals will be too low, with no warning.
Today there are 71 contracts, so this is not a problem yet.

The same pattern is used in `finance/customers/page.tsx` (1,000) and `finance/approvals/page.tsx` (1,000).

**Suggested fix**
Let the server add up the charge totals (one small API call that returns the totals for the chosen filters), instead of downloading every contract to the browser.

---

## 5. Opening the page re-calculates and saves arrears for every contract (Medium)

**Where:** `FinanceController::index()` → `applyAutomaticFinanceArrearsAccrual()` (runs for every row in the list).

**Problem**
- Every time anyone opens the Finance page, the server loads up to 1,000 contracts, works out arrears and the next due date for each one from the payment history, and **saves** any change.
- The list also loads every contract's documents (`with(['customer', 'documents'])`), which this page does not use.
- A "read" request that writes to the database is risky: two people opening the page at the same time both write. As the number of contracts grows, the page will get slower.

**Good news:** the comment in the code says the arrears are worked out fresh from the payment history each time, so opening the page many times does **not** add the same installment twice.

**Suggested fix**
- Do the arrears update in the night job (like Microfinance does with `microfinance:recalculate-arrears`), not on page open.
- Do not load `documents` in the list.

---

## 6. "Finance type" is mixed up with the product (Medium)

**Problem**
The `finance_type` field (vehicle / equipment / other) does not match the product. Speed Draft contracts are saved as all three types.

**Evidence (real data)**

| Finance type | Product | Contracts |
|---|---|---|
| vehicle | Vehicle leasing products | 19 |
| vehicle | TD Speed Draft | 12 |
| other | TD Speed Draft | 39 |
| equipment | TD Speed Draft | 1 |

So any count of "vehicle finance" (for example `metrics.vehicleAccounts` in this page) mixes 19 real leases with 12 Speed Drafts.

**Suggested fix / question for the owner**
Decide what `finance_type` should mean for Speed Draft. Then make the Issue Finance form set it the same way every time, and fix the old records with a dry-run repair command.

---

## 7. Only 8 of 71 contracts have any charges recorded (Owner question)

**Evidence**
- 8 contracts have document / insurance / stamp / processing / other charges above 0. All 8 are active.
- The other 63 contracts have 0.00 in every charge field.

**Question for the owner**
Is this right? For example: were the old contracts typed in without their charges, or do Speed Drafts have no charges?
If charges are missing, the Charge Preview totals are too low. **We will not change any charge without your decision.**

---

## 8. Old "Register Finance" form that can never open (Low)

**Where:** `page.tsx` lines 105–138 (state), 446–629 (logic), 989–1399 (form). About 600 lines in total.

**Problem**
There is a 4-step "Register New Finance Agreement" form, but nothing on the page opens it (`setRegisterOpen(true)` is never called). Issuing finance now uses the separate Issue Finance page (`/dashboard/finance/issue`).

It also contains a risky button: **"Load Latest"** fills in the customer number of the **newest customer in the system**, not the customer you are serving. If this form were switched on again, a contract could be saved to the wrong customer.

**Suggested fix**
Remove the dead form and its state. This makes the file about 40% smaller and easier to work on.

---

## 9. Numbers calculated but never shown (Low)

**Where:** `page.tsx` lines 307–361.

`metrics` (portfolio total, vehicle portfolio, running installment book, settled count), `runningVehicleRows` and `arrearsRows` are calculated on every load but never shown.
Also, `arrearsAccounts` and `arrearsAmount` are fixed at `0` and `arrearsRows` is always empty ("can be added later").

**Suggested fix**
Either remove them, or show real numbers using the server's arrears values (the `arrears` field on each contract is already filled by the server).

---

## 10. Page text promises things the page does not show (Low)

| Where | Text | Problem |
|---|---|---|
| Header (line 760) | "Monitor your vehicle finance portfolio, arrears exposure, and running installment book in one dedicated view." | None of these numbers are on the page. |
| Header title | "Vehicle Finance Control Center" | More than half the contracts are Speed Drafts, not vehicles. |
| Insight card "Portfolio Quality" | "…vehicle and other **mortgage** products." | This is Finance, not Mortgages. |
| Insight cards (all 3) | Describe views and planning tools | They are plain text, not links. Clicking does nothing. |
| Header button "Main Dashboard" | — | Same as the Back button in the top bar. |
| Header button "Go to Mortgage Module" | Uses a car icon | Wrong icon, and an odd shortcut on the Finance page. |

**Suggested fix**
Change the wording to match what is on the page, or add the real numbers (portfolio, arrears, installments due) as cards at the top, the same as the Microfinance page.

---

## 11. Whole page waits for all contracts (Low)

**Where:** `page.tsx` line 708 (`if (!token || loading) return <PageSkeleton />`).

The navigation cards (Issue Finance, Approvals, Collections…) do not need contract data, but they are hidden until all contracts load (and, because of issue 5, until arrears are re-calculated for all of them).

**Suggested fix**
Show the page straight away, and show a loading state only inside the Charge Preview box.

---

## 12. Logout leaves user details in the browser (Low)

**Where:** `page.tsx` lines 176–179.

Logout removes only `token`. It leaves `auth_user` (name, email, role) in the browser, and it does not tell the server to cancel the token. The main dashboard also clears its auth cache; this page does not.

**Suggested fix**
Use one shared logout helper for all pages: call the server logout, then remove `token`, `auth_user` and the auth cache.

---

## 13. Old look still left on parts of the page (Low)

The 2026-12-02 restyle did not fully reach this page:
- Hide (×) buttons are big cyan circles (`h-8 w-8`), not the small grey ones used elsewhere.
- Charge tiles use six different colours and extra-bold numbers.
- Headings use `font-bold` / `font-extrabold` and `text-lg`.
- Card borders are cyan (`border-cyan-100/200`) instead of `border-slate-200`.
- The operation cards use coloured icons with no icon tile, unlike the dashboard cards.

---

## 14. Small code problems (Low)

ESLint on this file: 0 errors, 9 warnings.

| Line | Warning |
|---|---|
| 5 | `CompanyNameText` imported but not used |
| 11 | `FileText`, `TrendingUp` imported but not used |
| 77 | `formatDate` defined but not used |
| 243 | `useEffect` missing dependency `fetchProductTypes` |
| 307, 351, 359 | `metrics`, `runningVehicleRows`, `arrearsRows` never used |
| 361 | `useMemo` has an unneeded dependency `rows` |

Other:
- Lines 814–844: each operation card is a `<button>` with a clickable `<span role="button">` (the × ) inside it. A button inside a button is not valid HTML and is hard to use with a keyboard or screen reader.
- `fetchData` calls `/api/finances` directly, but other calls on the same page use `getApiBaseUrl()`. They should all use the same way.

---

## Suggested order of work

1. **Issues 1, 2, 3** – fix the Charge Preview so its numbers can be trusted (code only, no data change).
2. **Issue 7** – owner answers the charges question.
3. **Issue 6** – owner decides what `finance_type` means, then a dry-run repair.
4. **Issues 4, 5, 11** – move totals and arrears work to the server / night job.
5. **Issues 8, 9, 10, 12, 13, 14** – clean-up.
