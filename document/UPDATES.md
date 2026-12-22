# MicroCredit System – Update Log

This file records every change made to the system.
The newest update is at the top.

Each update says:
- **Problem** – what was wrong
- **What we changed** – the fix
- **Files** – where the change is
- **You need to do** – any action for you (if any)

---

## 2026-12-22 – Repayment report: customer phone and center name

**Problem**
- The center repayment sheet did not show the customer's phone number or the center name.

**What we changed**
- PDF: the phone number is printed under the member name ("Tel: 07…").
- PDF: a bold "Center: <name> (<code>)" heading row is printed above each center's groups.
- Screen table: the phone number is shown under the name.
- CSV: new "Phone" column.
- The phone comes from the loan's contact number. Every loan has one, and where the customer profile also has a phone, the two are the same.
- Note: in the real-data copy no loan is linked to a center yet (222 route loans, 49 direct loans), so the heading shows "Unassigned Center" until loans are linked to centers.

**Files**
- `frontend/app/dashboard/microfinance/reports/repayment/page.tsx`

---

## 2026-12-22 – Repayment report PDF: black table lines

**Problem**
- In the Repayment report PDF the row and column lines were very light grey, which is hard to read on paper.

**What we changed**
- Both PDFs of the Repayment report (the center repayment sheet and the repayment list):
  - Every row and column line is black (0.75pt), including the header and the outer border.
  - Body text is black.
- The repayment list now uses grid lines as well (before it had stripes only).

**Files**
- `frontend/app/dashboard/microfinance/reports/repayment/page.tsx`

---

## 2026-12-21 – Not Paid Customers report: date and date range filter

**Problem**
- The Not Paid Customers report could only show who did not pay **today**.

**What we changed**
- New "Payment Date" filter with three choices:
  - Today (the same as before).
  - Single date: customers who still owe and made no payment on that date.
  - Date range: customers who still owe and made **no payment at all** from the "From" date to the "To" date.
- Loans that started after the chosen period are left out, because they could not have been paid in it.
- New "Last Paid" column (screen, CSV and PDF). It shows "Never" when the customer has not paid yet.
- The PDF heading shows the chosen period.
- Future dates and a "From" date after the "To" date are refused with a clear message.
- Amount owed and arrears are still as of today.
- Checked on the real-data copy:

| Period | Customers listed |
|---|---|
| 2026-12-19 | 78 |
| 2026-12-14 to 2026-12-19 | 58 (matches a direct database count) |

**Files**
- `backend/app/Http/Controllers/Api/AccountingReportsController.php` (`date`, `date_from`, `date_to` on `/api/reports/not-paid-customers`; the Outstanding Customers report is unchanged)
- `frontend/app/dashboard/microfinance/reports/not-paid-customers/page.tsx`

---

## 2026-12-21 – "Software by Softcodelk (Pvt) Ltd - 0702932000" on every bill and report

**Problem**
- Bills and reports did not show who made the software.

**What we changed**
- Every bill now ends with "Software by Softcodelk (Pvt) Ltd - 0702932000":
  - The shared receipt pop-up: microfinance collections, payment bill copy, finance collections and office collections.
  - The microfinance batch bill print.
  - The mortgage collection bill.
  - The finance bill HTML download.
- Every report PDF has the line at the bottom of **every page**. That is 21 report screens, including microfinance reports, PAR, branch reports, interest income, mortgage reports and the customer list.
- Server PDFs: the loan repayment report and the mortgage payment history PDF.
- The text is kept in one place on each side: `frontend/lib/softwareCredit.ts` and `config('app.software_credit')` in `backend/config/app.php`.
- Not changed: the finance agreement and the HR appointment letter. They are legal documents, not bills or reports.

**Files**
- `frontend/lib/softwareCredit.ts` (new)
- `frontend/app/components/collections/CollectionReceiptBill.tsx`
- `frontend/app/dashboard/microfinance/collections/page.tsx`, `mortgages/collections/page.tsx`, `finance/collections/page.tsx`
- 21 report pages that download a PDF (each calls `addSoftwareCreditFooter(doc)` before saving)
- `backend/config/app.php`, `backend/resources/views/reports/loan-repayment.blade.php`, `backend/app/Http/Controllers/Api/MortgageController.php`

**You need to do**
- On the live server, run `php artisan config:clear` after deploying.

---

## 2026-12-21 – Print a bill copy from the Payments page

**Problem**
- There was no way to print a bill again after the payment was saved (for example when the customer lost it).

**What we changed**
- Payments page: new "Bill" button in the Action column. It is in the main list and in the loan payment history pop-up, and every user can see it. Delete stays for managers only.
- It opens the normal receipt pop-up (Thermal 80mm / Dot matrix / A4) and prints it. The bill is clearly marked "*** COPY - DUPLICATE BILL ***", with the date and time the copy was printed.
- New server endpoint `GET /api/microfinance/collections/{id}/receipt`:
  - Same bill number as the original.
  - Amount, capital, interest and penalty come from the saved payment.
  - "Total paid to date" and "Outstanding" are as they were right after that payment.
  - Arrears before and after, and the next due date at that time, are not saved anywhere. The copy leaves those lines out, so it never prints wrong values.
  - Deleted payments cannot be printed. Other branches' payments are refused.
- Every copy is written to the activity log ("receipt_reprinted"), so duplicate bills can be checked later.
- Tested on the real-data copy (loan RL-TDM-DL-001-L0066): the last bill copy shows 52,000.00 paid and 13,000.00 outstanding, which matches the loan.

**Files**
- `backend/app/Http/Controllers/Api/Microfinance/LoanCollectionController.php`
- `backend/routes/api.php`
- `frontend/app/components/collections/CollectionReceiptBill.tsx`
- `frontend/app/dashboard/microfinance/payments/page.tsx`

---

## 2026-12-21 – Microfinance reports checked and corrected

**Problem**
I checked all 13 microfinance reports against the real-data copy. These were wrong:
- Loan Disbursement used "the larger of loan_balance and refundable − paid" for outstanding. Paid-off loans also showed an amount owed. Outstanding was 215,465.87 too high (13,469,765.27 instead of 13,254,299.40).
- Charges counted charges on loans that were never given out (4 requested, 1 on hold): 15,884.00 too much.
- Customer Payment History showed an amount owed on paid-off loans (the written-off L0026 showed 2,000 and L0056 showed 10,000).
- Blacklisted Customers counted requested, rejected and paid-off loans as money owed. No customer is blacklisted today, so no numbers are wrong yet.
- Field officers saw only the payments they entered themselves. So one loan's payment history was incomplete, and paid totals in Loan Disbursement and Blacklisted were too low.
- "Today only" payments used the UTC date. Between 00:00 and 05:30 it showed yesterday. The Collection report's "Today collected" had the same problem.
- The Collection report showed "MF-<id>" instead of the real loan code.
- Every report named its download files with the UTC date.

**What we changed**
- Loan Disbursement:
  - Outstanding = refundable − paid, active loans only. Paid off = 0.
  - Paid comes from the loan's own total.
- Charges: shows "Given out loans" (active + paid off) by default. "All" and each status can still be picked.
- Customer Payment History: paid-off loans owe 0.
- Blacklisted Customers: only loans that were given out. Amount owed and arrears come from active loans only.
- Payments list (server):
  - "Today only" uses the Sri Lanka date.
  - A single loan's history shows every payment of that loan to field officers too.
  - The normal list still shows field officers only their own entries.
- Collection report: real loan code. "Today collected" uses the local date.
- New shared `localDateString()` for the local date. It is used by all reports for file names and month defaults.
- Checked and correct (no change needed): Active Members, Not Paid Customers, Outstanding Customers, Center Collection, Field Officer Collection, Today Collection, Year-End Summary.

**Files**
- `backend/app/Http/Controllers/Api/Microfinance/LoanCollectionController.php`
- `frontend/lib/localDate.ts` (new)
- `frontend/app/dashboard/microfinance/reports/*/page.tsx` (loan-disbursement, charges, customer-payment-history, blacklisted-customers, collection, and the date fix in the others)

**You need to do**
- Owner: one officer is saved under two names: "Rusiru Hashan Chandrasiri" (18 loans) and "K.A. Rusiru Hashan Chandrasiri" (2 loans). His totals are split in every officer report. Confirm it is the same person, then the names can be joined (with a backup).
- Owner: Field Officer Collection groups payments by the officer assigned to the loan, not by who took the money. About 430 payments (2.4 million) were entered by other staff, for example Thaaridu Dushmantha. Decide which one the report should show.

---

## 2026-12-21 – New PAR report, Arrears report numbers corrected

**Problem**
- The "Portfolio at Risk (PAR) Report" link only opened the Arrears report. There was no real PAR.
- The Arrears report counted paid-off (released) loans. The two loans the owner wrote off (L0026, L0056) showed as "Overdue".
- "Outstanding" used the larger of loan_balance and refundable − paid. It was 187,565.87 too high on the real-data copy.
- "Overdue days" counted from the current due date, which moves forward every installment. 78 of 105 loans in arrears showed 0 days.
- Field officers saw only their own payments, so "Paid" was too low for them.
- "Loan Code" column showed the customer number. File names used the UTC date.

**What we changed**
- New server report `GET /api/microfinance/collections/par-report`:
  - Active (approved) loans only.
  - Paid = all payments for the loan, so every user sees the same figure.
  - Still owed = refundable − paid.
  - Days late = days since the oldest unpaid installment. The arrears are counted back over the schedule dates (holidays skipped), newest first.
  - When the loan end date does not fit the arrears, the days are estimated and marked "(est.)".
- New PAR page:
  - PAR 1+, PAR 30+ and PAR 90+ %, where PAR % = capital still owed on late loans ÷ all capital still owed.
  - Buckets: Current, 1–30, 31–90 and over 90 days.
  - Filters for officer, loan type and loan product. Loan list with CSV and PDF.
- Arrears report now uses the same server numbers:
  - No paid-off loans.
  - Correct "Still owed".
  - "Days Late" from the oldest unpaid installment.
  - Paid-ahead loans are not shown as overdue.
  - Real loan code shown, local date in file names.
- Checked on the real-data copy:
  - 157 active loans and 105 in arrears.
  - Still owed on loans in arrears is 10,860,571.40, and arrears are 4,242,111.71. Both match a direct database count.
  - PAR 1+ 84.54%, PAR 30+ 62.68%, PAR 90+ 55.97%.

**Files**
- `backend/app/Services/Microfinance/ParReport.php` (new)
- `backend/app/Http/Controllers/Api/Microfinance/LoanCollectionController.php`
- `backend/routes/api.php`
- `frontend/app/dashboard/microfinance/reports/par/page.tsx`
- `frontend/app/dashboard/microfinance/reports/arrears/page.tsx`

**You need to do**
- PAR is only as correct as the stored arrears. Run the Arrears checker (Company settings) and fix the wrong arrears first.
- Owner: confirm the PAR rule (capital still owed) and the day buckets (1–30, 31–90, over 90).

---

## 2026-12-19 – Arrears checker (Company settings, Super Admin only)

**Problem**
- There was no way to see which loans have wrong arrears. Microfinance arrears are added in three places (night job, opening a loan, taking a payment), so a missed night job or a manual edit leaves a wrong value that nobody notices.
- Mortgages use three different arrears rules (schedule rows, contract vs payments, payment screen).

**What we changed**
- New tab **Company settings → Arrears checker**. Only Super Admin sees it, and the server refuses everyone else (403).
- Pick a module: Microfinance, Finance leasing, Speed Draft or Mortgage. The page lists every loan whose stored arrears or next due date differ from what the schedule and payment history give today. Click a loan to see the calculation.
- Rules used (the same as the existing screens and night jobs):
  - **Microfinance**: installments due (date + grace passed, or paid on/after the date) × installment − everything collected. Never more than refundable − collected. All terms due = whole amount owed. Paid off = 0.
  - **Finance leasing**: contract schedule rule (owner decision 2026-12-03).
  - **Speed Draft**: unpaid monthly interest the night job has not added yet.
  - **Mortgage**: contract installments due − paid (Payment History pop-up). **Preview only**, see below.
- **Fix selected loans**: tick loans, write a reason, confirm. Before any change the loan rows are saved to `storage/app/backups/arrears_checker_<module>_<date_time>.json`. Each change is written to the activity log (before value, after value, reason).
- Safety: a loan is changed only if its arrears are still the value shown in the preview, and only if it is still wrong. Running the fix twice changes nothing. A preview from an earlier day must be checked again first.
- Table text is black and easy to read.
- Microfinance fixes also move the next due date, so the night job does not add the same installments again.
- Not fixable from the screen (shown with a warning):
  - Microfinance loans whose schedule does not match the loan dates (payments started long before the first due date, or the first due date is before the loan started). The loan end date may be wrong. Found locally: RL-TDM-DL-001-L0044, RL-TDM-DL-001-L0024, RL-TDM-DL-001-L0053, DL-L0041.
  - Microfinance loans paid in full but still active.
  - Mortgages: the mortgage list recalculates arrears with another rule each time it is opened, so a fix would be overwritten.
- Same check from the terminal: `php artisan arrears:check [--module=microfinance|finance|speed_draft|mortgage] [--id=..] [--details]` (dry run). `--apply` fixes the listed loans the same way.
- The microfinance schedule (due dates from the loan end date) now comes from one place, `LoanScheduleCalendar::loanDueDates`, used by both the night job and the checker. The night job's result is unchanged (checked with a dry run before and after).

**Files**
- `backend/app/Services/Arrears/ArrearsChecker.php` (new)
- `backend/app/Http/Controllers/Api/ArrearsCheckerController.php` (new)
- `backend/app/Console/Commands/CheckLoanArrears.php` (new)
- `backend/app/Services/Microfinance/LoanScheduleCalendar.php`
- `backend/app/Console/Commands/RecalculateMicrofinanceArrears.php`
- `backend/app/Http/Controllers/Api/FinanceController.php` (read-only `contractArrearsCheck`)
- `backend/app/Http/Controllers/Api/MortgageController.php` (read-only `contractArrearsCheck`)
- `backend/routes/api.php`
- `frontend/app/components/settings/ArrearsCheckerPanel.tsx` (new)
- `frontend/lib/superAdmin.ts` (new)
- `frontend/app/dashboard/company-settings/page.tsx`

**You need to do**
- After deploying, open the checker on the live system and review the list before fixing anything.
- Owner decision needed: which mortgage arrears rule is correct. Until then mortgages are preview only.
- Check the loan end dates of the loans listed above with the owner.

---

## 2026-12-15 – Microfinance Collections page: Loan Type and Loan Product filters

**Problem**
- The Collections page could filter by officer, route and center, but not by loan type or loan product.

**What we changed**
- Two new filters next to Officer / Route / Center:
  - **Loan Type**: All / Center Loan / Route Loan / Direct Loan.
  - **Loan Product**: the products used by the loaded loans. When a loan type is picked, only that type's products are listed. Loans saved without a product show as "No product".
- One shared check drives every view on the page (Center, Route, Today, Next day, Office and the totals), so they all show the same loans.
- Finding a loan by its loan code or QR code still searches all loans, whatever the filters are.

**Files**
- `frontend/app/dashboard/microfinance/collections/page.tsx`

---

## 2026-12-15 – Loan Disbursement report: Loan Type and Loan Product filters

**Problem**
- The Micro Finance Loan Disbursement report could not be filtered by loan product, or by loan type (Center / Route / Direct).

**What we changed**
- Two new filters on the report:
  - **Loan Type**: All / Center Loan / Route Loan / Direct Loan (uses the loan's own type).
  - **Loan Product**: the products used by the disbursed loans. When a loan type is picked, only the products used for that type are listed. Loans saved without a product show as "No product".
- New **Type** and **Product** columns in the table, the CSV and the PDF. The PDF heading shows the chosen type and product.
- The search box also finds the product name.
- The summary cards follow the new filters.
- An earlier change the same day (a "Loan Type" field on Settings → Loan Products) was undone at the user's request. Its database column `mf_loan_products.loan_scope` is still in `microfinanceprov4`. It is empty and not used.

**Files**
- `frontend/app/dashboard/microfinance/reports/loan-disbursement/page.tsx`

---

## 2026-12-13 – Microfinance Repayment report: arrears, outstanding and column fix

**Problem**
- Center-Based Repayment showed **Arrears −550.00** for loan RL-002-L0001. The customer paid one installment (550) on 2026-12-13, one day before the first due date (2026-12-14). The stored `arrears_balance = −550` is correct: negative means "paid ahead". But the report showed it as arrears and added it into the arrears totals, so the totals went down.
- The table header had 10 columns but each row had 11. The month's paid amount showed under the first "Date ___/12/2026" column.
- Outstanding used `max(loan_balance, refundable − collected)`, which the business rules forbid. A paid-off (`released`) loan could still show money owed.
- Overdue days were counted even when the customer was not behind.

**What we changed**
- Arrears = only the positive part of `arrears_balance`, capped at what the customer still owes. A loan paid ahead shows 0.00 with a green "Paid ahead 550.00" note. The Arrears card shows the paid-ahead total separately.
- Outstanding = refundable − total collected, for `approved` loans only. Paid-off loans show 0.
- Overdue days are counted only when the customer has arrears.
- Added the missing "Paid (month)" header column, so the columns line up.
- CSV and PDF exports use the same corrected values.
- The other reports already ignored negative arrears. No data change: the stored values are correct.

**Files**
- `frontend/app/dashboard/microfinance/reports/repayment/page.tsx`

---

## 2026-12-13 – Super Admin login for the xtmicro database

**Problem**
- `backend/.env` now uses the database `xtmicro`. It was empty, with no users and no roles, so nobody could log in.

**What we changed**
- Ran `backend/create_user.php` on `xtmicro`. It added the default roles and permissions and created the Super Admin user (id 1).
- Login: `superadmin@softcodelk.com` / `password`.
- Backup before the change: `backend/storage/app/backups/xtmicro_superadmin_20261213_220336.sql`.
- `microfinanceprov4` was not changed.

**Files**
- None (data only).

**You need to do**
- Change the password after the first login. `password` is not safe on a live server.
- In `.env` the line is `DB_DATABASE=xtmicro ` with a space at the end. Remove the space.

---

## 2026-12-13 – Finance: "Past data" tick box and 0 = not paid

**Problem**
- In the Full Finance Record pop-up, Collect Payment only took amounts above 0.
- Staff entering old payment history could not record a month when the customer paid nothing.

**What we changed**
- New **Past data** tick box above the payment fields.
  - Not ticked: a normal payment for today, same as before (amount must be above 0).
  - Ticked: old history. The amount may be **0**, which means "customer did not pay on this date".
- Rules for past data:
  - Date must be before today.
  - Enter oldest first. The date cannot be before the last row in the history, because each row is calculated from the row before it.
  - No SMS or WhatsApp is sent, and no receipt is shown for a 0 row.
- What a 0 ("not paid") row does:
  - Leasing: nothing is collected and the balance does not change. Arrears on the row are worked out from the contract schedule up to that date. The schedule already counts missed installments, so nothing is counted twice.
  - Speed Draft: that month's interest is not paid, so it is added to the draft value as arrears.
- The pop-up asks for confirmation before it saves a "not paid" row.
- Collection History shows a red **Not paid** label on 0 rows, with no receipt button.
- The row is saved with `meta.past_data` and `meta.not_paid`.

**Files**
- `backend/app/Http/Controllers/Api/FinanceController.php` (`storeCollection`)
- `frontend/app/dashboard/finance/collections/page.tsx`

**You need to do**
- Nothing. No database change.

---

## 2026-12-12 – Frontend: Next.js updated to 16.5.1

**Problem**
- The frontend used Next.js 16.0.7, an old version. Newer versions have fixes and security updates.

**What we changed**
- `next` 16.0.7 → **16.5.1** (newest 16.5 version).
- `eslint-config-next` 16.0.7 → **16.5.1** (must match Next.js).
- React stays at 19.2.0. Next.js 16.5.1 supports it.
- Checked: production build passes (`npm run build`), type check passes (`npx tsc --noEmit`). No code changes were needed.

**Files**
- `frontend/package.json`
- `frontend/package-lock.json`

**You need to do**
- On the live server, in `frontend/`: run `npm install`, then `npm run build`, then restart the frontend.
- Stop and start `npm run dev` on your PC if it is running.

---

## 2026-12-11 – Center loans: first payment on the nearest center meeting day

**Problem**
- When a center loan was approved, the next payment date was just approval date + 7 days (or + 1 month). The center meeting day was ignored, even though the screen said "calculated from center meeting day".
  - Example: Oolu center meets on Monday. A weekly loan approved on Friday got its first payment on the next Friday.
- In the date calendar, a meeting moved by a holiday (Mon → Tue) made the next step skip a whole meeting (Tue + 7 days → the Monday after).

**What we changed**
- One rule in the server for Approve, Direct Approve and the approval screen (center loans, weekly or monthly, with a meeting day):
  - Weekly: first payment = the **nearest meeting day after the approval date**. Approved on the meeting day itself → the next meeting.
  - Monthly: the first meeting day on or after one month from approval.
  - Holidays are skipped. The loan end date is the last meeting (first payment + terms).
- Approval screen (center loans): "Next Payment Date (center meeting)" shows the center, its meeting day and a list of the next 6 meeting dates. The nearest is selected and marked; a date moved for a holiday is marked too. Staff can choose a later meeting. The end date updates by itself.
- If the screen cannot load the dates, the server still uses the nearest meeting date on approval.
- Route loans and direct loans: no change.
- Calendar fix: the next step now starts from the real meeting day, not the holiday-moved day.
- The approval date default now uses the Colombo business date.

**Checked**
- Loan 265 (Oolu, Monday, weekly, 12 terms): approved Fri 11 Dec → first payment Mon 14 Dec, end Mon 1 Mar 2027. Approved Mon 14 Dec → Mon 21 Dec.
- Holiday on Mon 14 Dec (test, rolled back): first payment Tue 15 Dec, then Mon 21 Dec …, end Mon 1 Mar 2027.
- No active loan has a center meeting day today, so payments and the night job for existing loans are not affected.

**Files**
- `backend/app/Http/Controllers/Api/Microfinance/LoanRequestController.php` (new `resolveApprovalSchedule`, `approvalSchedulePreview`)
- `backend/app/Services/Microfinance/LoanScheduleCalendar.php`
- `backend/routes/api.php` (GET `microfinance/loan-requests/{id}/approval-schedule`)
- `frontend/app/dashboard/microfinance/loans/approvals/page.tsx`

---

## 2026-12-11 – Customer portal login email uses the registered company name

**Problem**
- New customer portal logins (made when a loan request is registered) used a fixed old domain: `cus.xxx@customers.globalcapital.local`.

**What we changed**
- The domain is now made from the company name in the `companies` table: the customer's branch company, otherwise the main company.
  - Example: "TD Investment & Micro Credit (Pvt) LTD" → `cus.261202.71746@customers.td-investment-micro-credit.local`
  - Words like Pvt / Ltd / Limited / PLC are left out to keep it short.
- If the company name changes, new logins use the new name.

**Files**
- `backend/app/Models/Company.php`
- `backend/app/Http/Controllers/Api/Microfinance/LoanRequestController.php`
- `backend/app/Http/Controllers/Api/LoanRequestController.php` (old unused copy, kept the same)

**You need to do**
- Nothing. The 179 existing customer logins keep their old `@customers.globalcapital.local` email so customers can still sign in. Tell me if you want them changed too.

---

## 2026-12-11 – Company logo in the top bar and side menu

**Problem**
- The dashboard top bar, the side menu and 10 other page headers showed a fixed "DOF" badge, not the company logo.

**What we changed**
- New shared `CompanyLogo` component. It shows the logged-in user's branch logo, otherwise the main company logo (Company Settings → Company logo). If there is no logo, or the file cannot load, it shows the old "DOF" badge.
- The logo is loaded through `/media/companies/{id}/logo` (works on Windows, where `public/storage` is not a link). The address changes when a new logo is uploaded, so browsers show the new one. One request per page; the last logo is remembered for a fast start.
- Uploading a logo in Company Settings refreshes it straight away.

**Files**
- `frontend/app/components/CompanyLogo.tsx` (new)
- `frontend/app/components/DashboardSidebar.tsx`, `frontend/app/dashboard/company-settings/page.tsx`
- `frontend/app/dashboard/page.tsx` and the headers of: loan, loan/request, notifications, office-collections, reports, savings-deposits (main, accounts, customers, transactions), wallet

**You need to do**
- On this PC the logo file saved in the database (`company_logos/NJXkvp…png`) is missing from disk, so "DOF" still shows here. Upload the logo again in Company Settings (or copy the `storage/app/public/company_logos` folder from the live server).

---

## 2026-12-11 – Early settlement: deducted interest no longer shows as owed

**Problem**
- Early Loan Settlement saved the interest deduction only in the payment note. "Customer owes = refundable − collected" then showed the deduction as still owed:
  - L0017: 20,000 · L0027: 5,000 · L0016: 30,000
- Staff could even settle the same loan again and collect the deduction.
- Opening the microfinance loan list added arrears to **paid-off** loans too (rule: only active loans). 15 paid-off loans had **261,199.97** of wrong arrears (most added today at 09:30 when the list was opened). It also ignored the night-job Off switch and used the server's UTC date.

**Owner decisions (2026-12-11)**
- The deduction **lowers refundable**. The original amount and the deduction are kept in new columns. The "customer owes" rule does not change.
- The list backup accrual stays, but only for active loans and only when the Microfinance night job is ON.
- Repair the 18 loans found by the repair dry run.

**What we changed**
- New columns: `mf_loan_requests.original_refundable_amount`, `mf_loan_requests.settlement_discount_amount`, `mf_loan_collections.settlement_discount_amount`.
- One rule (`MicrofinanceLoanRequest::applySettlementDiscounts`): refundable = original refundable − deductions of payments that are not deleted.
  - Early settlement saves the deduction on its payment and lowers refundable.
  - Deleting the settlement payment puts refundable back; restoring it (Activity Log) lowers it again. Tested on L0027 (rolled back).
- Loan list accrual: active (`approved`) loans only, Colombo business date, skipped when the Microfinance night job is OFF.
- New command `microfinance:backfill-settlement-discounts` (dry run by default, `--apply`). Only changes a loan when owed = the deduction in the note.

**Data repaired** (backup: `backend/storage/app/backups/mf_loans_before_settlement_fix_20261211_093817.sql`)
- Early settlements: L0017 refundable 260,000 → 240,000 · L0027 70,000 → 65,000 · L0016 240,000 → 210,000. Owed is now 0 on all three. Second run: nothing to do.
- `microfinance:repair-loan-data --apply`: 18 loans.
  - 15 paid-off loans: arrears → 0 (L0002, L0016, L0040, L0041, L0045, L0063, L0056 (002), L0059, L0060, L0061, DL-L0013, L0068, L0004 (003), L0005 (003), L0006 (003)).
  - L0044: arrears 18,600.10 → 15,500.00 (capped at what is left on the contract).
  - L0106 and L0089: empty loan_balance → 20,000 and 30,000 (the loan amount; no payments yet).
  - Second run: 0 changes. Now 0 paid-off loans have arrears.

**Files**
- `backend/database/migrations/2026_12_11_100000_add_settlement_discount_to_microfinance_loans.php` (new)
- `backend/app/Console/Commands/BackfillEarlySettlementDiscounts.php` (new)
- `backend/app/Models/MicrofinanceLoanRequest.php`, `backend/app/Models/MicrofinanceLoanCollection.php`
- `backend/app/Http/Controllers/Api/Microfinance/LoanCollectionController.php`
- `backend/app/Http/Controllers/Api/Microfinance/LoanRequestController.php`

**You need to do**
- Live deploy: back up, `php artisan migrate`, `php artisan microfinance:backfill-settlement-discounts` (check) then `--apply`, `php artisan microfinance:repair-loan-data` (check) then `--apply`, `php artisan cache:clear`.
- Open question: L0106 and L0089 were saved with an empty loan_balance. New loans should start with loan_balance = loan amount. Tell me if you want me to check where new loans are created.

---

## 2026-12-11 – On / Off switch for the night arrears jobs (System admin)

**Problem**
- The night arrears jobs (see 2026-11-27 "Night arrears job fixed") always ran. There was no way to stop them for a while without changing code or `.env`.

**What we changed**
- Company Settings → **System admin** → new card **Night arrears jobs** with an **On / Off** radio button for each job:
  - Microfinance night arrears job (every night 00:10)
  - Finance leasing night arrears job (00:15)
  - Speed Draft night arrears job (00:20)
- **Off** = the scheduler skips the job every night until it is turned On again. Running the command by hand (`php artisan microfinance:recalculate-arrears`) still works.
- Turning a job Off asks for confirmation. Each change writes a line (who, when) in that job's log file, so the morning log check shows why the job did not run.
- The card shows the time of the last log entry of each job.
- Saved in `system_settings` (`night_job.microfinance_arrears`, `night_job.finance_arrears`, `night_job.speed_draft_arrears`). If a switch was never saved, the old behaviour stays: Microfinance ON, Finance ON, Speed Draft follows `FINANCE_SPEED_DRAFT_AUTO_ARREARS` in `.env` (OFF now).
- Only admins can see and change the switches. New API: `GET` / `POST /api/system/night-jobs`.
- Not affected: arrears that are worked out when staff take or delete a payment.
- Tested (rolled back): with Microfinance OFF and Speed Draft ON, the scheduler skips the Microfinance job and runs the Speed Draft job. Other jobs (savings interest) are not affected.

**Files**
- `backend/app/Services/System/NightJobSettings.php` (new)
- `backend/routes/console.php`
- `backend/app/Http/Controllers/CompanyController.php`
- `backend/routes/api.php`
- `frontend/app/dashboard/company-settings/page.tsx`

**You need to do**
- On this PC the Windows task "MicroCredit Laravel Scheduler" is **not installed**, so no night job has run here since 2026-11-27 (the switches only matter when the scheduler runs). Install it on the live server as written in the 2026-11-27 entry, and check the logs next morning.

---

## 2026-12-10 – Finance: deleting a payment puts the loan back as it was

**Problem** (found by testing a delete on all 61 finance loans with payments; every test was rolled back)
- Deleting the **only** payment of a loan changed nothing: total paid, balance and status stayed as if the payment still existed (loans #52, #57, #59).
- Deleting any payment on a loan with an **extra charge on the balance** lost that charge. Loan #55 would lose 13,200 (charge #1).
- Speed Draft: after a delete, the contract total (`refund_amount`) was set back to the draft amount instead of draft value + total paid.

**What we changed**
- After a delete with no payments left, the loan is reset to its state before any payment: opening balance, total paid 0, first due date, status active, then arrears up to today. The Speed Draft copy (`draft_loans`) is updated too.
- The rebuild adds back leasing extra charges that were applied to the loan balance (same as when the charge was added).
- Speed Draft contract total after a rebuild = draft value + total paid.
- Tested (rolled back): delete the latest payment on all 61 loans → total paid goes down by exactly that payment and the balance goes up by the same amount on every loan (before the fix: 3 wrong). Loan #55 keeps its 13,200.
- The repair command `finance:repair-ledger` also keeps extra charges now.

**Files**
- `backend/app/Http/Controllers/Api/FinanceController.php`

**You need to do**
- **Loan #41** (TD Two-Year Vehicle Leasing): total paid 584,400 = full contract 584,400, balance 0, but status is still "active". It should be settled. Not changed yet – waiting for your OK to run `php artisan finance:repair-ledger --id=41 --apply`.
- On this PC the finance night job has not updated leasing arrears for some days (13 loans differ in its dry run). Check that the Windows scheduler task runs on the live server.

---

## 2026-12-07 – Download Agreement gives PDF only (PDF failed under the web server)

**Problem**
- Download Agreement gave a Word (.docx) file instead of a PDF.
- Cause 1: `php artisan serve` starts the web server with almost no Windows environment variables (it keeps only `SYSTEMROOT` in capitals; Windows writes `SystemRoot`). PowerShell could not start: error 8009001d. Then the system fell back to the .docx.
- Cause 2: without `TEMP`, the process helper tried to write temp files to `C:\Windows` (not allowed).
- Cause 3: the Word script called `Quit` the wrong way, so **Word stayed open in the background after every PDF**.

**What we changed**
- The PDF converter now gives PowerShell and Word the Windows variables they need, and writes its temp files to `backend/storage/app/tmp`.
- The Word script fills the user's folders (profile, AppData, temp) from Windows itself when they are missing, turns off all Word prompts and macros, and closes Word correctly.
- Download Agreement now sends **PDF only**. If the PDF cannot be made, the user sees a clear error. The Word file is never sent.
- Errors from PowerShell are now readable in `laravel.log`.
- Tested with an empty environment (same as `artisan serve`): PDF made in about 4 seconds, no Word left running.
- Closed 4 hidden Word processes left over from the tests.

**Files**
- `backend/app/Services/Documents/DocxPdfConverter.php`
- `backend/scripts/windows/docx-to-pdf.ps1`
- `backend/app/Http/Controllers/Api/FinanceController.php`
- `frontend/app/dashboard/finance/approvals/page.tsx`

**You need to do**
- Microsoft Word must stay installed on the server PC (or set `DOCUMENT_PDF_LIBREOFFICE_PATH` in `.env`).

---

## 2026-12-07 – More document template types, one set per module

**Problem**
- Only 6 template types. Microfinance and Finance (leasing) both used the same "Loan Agreement" file, and a branch can have only one active. A leasing agreement and a microfinance agreement could not both be kept.
- No types for Instant Loan, Speed Draft, application forms, guarantor agreements, valuation reports or settlement letters.
- The type list was a fixed database list (ENUM), so each new type needed a database change.

**What we changed**
- 34 template types, grouped by module in the upload dropdown:
  - **Microfinance**: Loan Application Form, Loan Agreement, Guarantor Agreement, Group / Center Agreement, Loan Release Voucher, Payment Reminder Letter, Arrears / Legal Letter, Loan Settlement Letter
  - **Instant Loan**: Application Form, Agreement, Reminder Letter, Arrears / Legal Letter, Settlement Letter
  - **Finance (Vehicle Leasing / Hire Purchase)**: Leasing Application Form, Leasing / Hire Purchase Agreement, Guarantor Agreement, Vehicle Inspection / Valuation Report, RMV Letter (Absolute Owner), Rental Reminder Letter, Default / Termination Notice, Settlement & Ownership Transfer Letter
  - **Speed Draft**: Agreement, Reminder Letter, Settlement Letter
  - **Mortgage**: Application Form, Agreement, Mortgage Bond (Deed), Guarantor Agreement, Property Valuation Report, Reminder, Legal Letter, Release Letter
  - **Shared (old)**: Loan Agreement, Reminder Letter, Arrears Letter. These still work as a fallback.
- The list lives in one place: `DocumentTemplateTypes` (backend). The dropdown loads it from `GET /api/document-template-types`. To add a type later, edit only that file.
- `template_type` column changed from ENUM to text (VARCHAR 60). Existing values are kept.
- Download buttons now look for the module's own template first, then the shared old one:
  - Finance **Download Agreement**: Leasing / Hire Purchase Agreement → shared Loan Agreement
  - Speed Draft products: Speed Draft Agreement → Leasing Agreement → shared Loan Agreement
  - Microfinance agreement / reminder / legal letter: Microfinance type → shared type
- Auto-fill (analysed once on upload) works for: Leasing / Hire Purchase Agreement, Speed Draft Agreement and the shared Loan Agreement. Other types are stored for staff to download and print; they are not filled automatically yet.

**Files**
- `backend/app/Services/Documents/DocumentTemplateTypes.php` (new)
- `backend/database/migrations/2026_12_07_110000_change_template_type_to_string_on_company_document_templates.php` (new)
- `backend/app/Models/CompanyDocumentTemplate.php` (`activeFor()`)
- `backend/app/Services/Documents/DocumentFieldCatalogue.php`
- `backend/app/Http/Controllers/Api/CompanyDocumentTemplateController.php`, `FinanceController.php`, `Microfinance/LoanRequestController.php`
- `backend/routes/api.php`
- `frontend/app/dashboard/company-settings/page.tsx`

**You need to do**
- Backup before the change: `backend/storage/app/backups/company_document_templates_20261207_124706.sql`.
- The old Agreement_Template.docx was deleted from the settings page at 12:42 (Activity Log, can be restored). Upload it again as **Finance → Leasing / Hire Purchase Agreement**.
- Live deploy: `php artisan migrate`, then `php artisan cache:clear`.
- Instant Loan and Mortgage have no download buttons yet. Their templates are only stored for now.

---

## 2026-12-07 – Document templates: Claude AI analyses the template once on upload, downloads use no AI

**Problem**
- Each agreement download depended on Claude AI (the answer was only kept in the cache). If the cache was cleared, Claude was asked again, using AI credits.
- Nobody could see or correct where each value is written in the template.

**What we changed**
- **On upload** (Company Settings → Document templates), the system reads the .docx once. Claude AI gets **only the labels** (for example "NIC No", "CHASSISS NO"), never customer data, and says which field goes in each spot.
- Each fill-in spot is saved in a **new table `document_template_fields`** with its position in the Word file:
  - table spot: table / row / column of the empty cell (like X / Y in a grid)
  - line spot: paragraph number
  - the field to write there (`field_key`), and who set it (`claude`, `basic` or `manual`)
- New columns on `company_document_templates`: `file_hash`, `analysis_status` (pending / ready / unsupported / failed), `analysis_source`, `analysis_message`, `analyzed_at`.
- **On download** (Download Agreement button), the values are written at the saved positions. **No AI call.** Tested: two downloads of FIN-000075, 26 spots filled each time, 0 Claude calls.
- Safety: if a saved position no longer has the same label (template file changed), the download stops with a clear message instead of writing in the wrong place. If the file on disk changes, it is analysed again automatically.
- If Claude is not available on upload, a simple word match is used and the page says to check the fields.
- Settings page: new "Auto-fill" column (for example "26 of 31 spots (Claude AI)") and a **Fields** button. It opens a list of every spot (label, position, field). Staff can change a field (saved at once, marked "Staff") or click **Analyse again**.
- The old template (Agreement_Template.docx) was analysed once: 31 spots, 26 filled, 5 left empty (headings like "VEHICLE", "Loan Details").
- The field list now lives in one place (`DocumentFieldCatalogue`) for upload, the Fields editor and the download.
- Only "Loan Agreement" templates are filled for now. Other types show "Not filled automatically". `.doc` files must be saved as `.docx`.

**Files**
- `backend/database/migrations/2026_12_07_100000_create_document_template_fields_table.php` (new)
- `backend/app/Models/DocumentTemplateField.php` (new), `backend/app/Models/CompanyDocumentTemplate.php`
- `backend/app/Services/Documents/DocumentTemplateAnalyzer.php` (new), `DocumentFieldCatalogue.php` (new), `DocxTemplateFiller.php`, `AgreementFieldMapper.php`
- `backend/app/Http/Controllers/Api/CompanyDocumentTemplateController.php`, `backend/app/Http/Controllers/Api/FinanceController.php`
- `backend/routes/api.php` (new: `GET .../document-templates/{template}/fields`, `POST .../{template}/analyze`, `PATCH .../{template}/fields/{field}`)
- `frontend/app/dashboard/company-settings/page.tsx`

**You need to do**
- Backup taken before the change: `backend/storage/app/backups/company_document_templates_20261207_123820.sql`.
- Live deploy: `php artisan migrate`, then `php artisan cache:clear`. Old templates are analysed on their first download (one Claude call each), or open Fields → Analyse again.
- Restart the backend (`php artisan serve`) so the `zip` extension is on.

---

## 2026-12-07 – Finance approvals: Download Agreement and Upload Agreement buttons

**Problem**
- Staff had to type the loan agreement by hand for every vehicle / finance loan.
- There was no place to keep the signed agreement with the loan.

**What we changed**
- New **Download Agreement** button on each card in Finance → Pending Approval Queue.
  - It takes the branch's active "Loan Agreement" template (Company Settings → Document templates, must be `.docx`).
  - It fills in the customer, loan and vehicle details (name, address, NIC, loan amount, interest rate, period, installment, maturity amount, engine / chassis / reg no, dates...).
  - It gives a PDF with the same layout as the template (made with Microsoft Word on this PC). If PDF cannot be made, it gives the filled Word file.
  - Claude AI reads **only the template labels** (for example "NIC No", "CHASSISS NO") and says which field goes there. Customer details are never sent to Claude. The answer is saved, so Claude is asked only once per template. If Claude is not available, a simple word match is used.
- New **Upload Agreement** button. It saves the signed agreement (PDF, photo or Word, max 10 MB) with the loan's documents, type `signed_agreement`. After upload a green "Signed agreement uploaded" link shows on the card.
- New API: `GET /api/finances/{id}/agreement/download`.
- Tested on 2026-12-07 with FIN-000075: PDF created, all 18 data labels matched correctly, headings left empty.

**Files**
- `backend/app/Http/Controllers/Api/FinanceController.php`
- `backend/app/Services/Documents/DocxTemplateFiller.php`
- `backend/app/Services/Documents/AgreementFieldMapper.php`
- `backend/app/Services/Documents/DocxPdfConverter.php`
- `backend/scripts/windows/docx-to-pdf.ps1`
- `backend/config/services.php`
- `backend/routes/api.php`
- `frontend/app/dashboard/finance/approvals/page.tsx`

**You need to do**
- The PHP `zip` extension must be on (`extension=zip` in `C:\xampp\php\php.ini`). It is on now. **Restart the backend** (`php artisan serve`) so it is used.
- Microsoft Word must be installed on the server for PDF output. Or set `DOCUMENT_PDF_LIBREOFFICE_PATH` in `.env` to LibreOffice's `soffice.exe`.
- Each branch needs its own active Loan Agreement template (`.docx`). Branches without one get a clear message.

---

## 2026-12-07 – Claude AI (Anthropic API) connected to the backend

**Problem**
- The system had no connection to the Claude AI API.

**What we changed**
- Installed the official Anthropic PHP SDK (`anthropic-ai/sdk` 1.17).
- New settings in `config/services.php` → `anthropic` (key, model, timeout). They are read from `.env`.
- New service `App\Services\AI\ClaudeClient`. Call `ask($prompt, $system)` from any backend code. It returns Claude's text answer and the token counts.
  - Model: `claude-opus-5-5`.
  - If Claude declines a request for a safety reason, the API retries it on a backup model.
- New command `php artisan ai:test "your message"` sends one test message. It shows the answer, or a clear error if the key is wrong.
- Tested on 2026-12-07: "Hello, world" got an answer (13 input tokens, 55 output tokens).
- No feature uses Claude yet. This is only the connection.

**Files**
- `backend/composer.json`, `backend/composer.lock`
- `backend/config/services.php`
- `backend/app/Services/AI/ClaudeClient.php`
- `backend/app/Console/Commands/TestClaudeApi.php`
- `backend/.env.example` (empty placeholder)

**You need to do**
- The API key is only in `backend/.env`. Never commit it. On the live server, add the same three lines (`ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `ANTHROPIC_TIMEOUT`) to its `.env`.
- Live deploy: `composer install`, then `php artisan config:clear`, then `php artisan ai:test`.
- Do not send customer names, NIC numbers, phone numbers or emails to Claude.
- This PC runs PHP 8.5. One old package (used by dompdf) says it supports PHP up to 8.4 only, so on this PC Composer needs `--ignore-platform-req=php`.

---

## 2026-12-04 – Attendance CSV upload fixed, pay sheets from uploaded attendance

**Problem** (each one tested with sample CSV files; the tests were rolled back)
- The fingerprint machine format shown on the page was refused: "Missing required headers".
- CSV files saved by Excel (with a BOM) were refused.
- Times with seconds (08:30:00) and status "Present" with a capital P were refused.
- 09/11/2026 was saved as **11 September** instead of 9 November.
- Future dates were accepted.
- A night shift (22:00 → 06:00) was saved as 16 hours instead of 8.
- Uploading the same file again gave a "duplicate" error for every row. A corrected file could not be uploaded.
- Payroll paid only "present" days. A **late** day and a **half day** earned nothing.
- Payroll paid daily, hourly and per shift employees 0.
- The payroll **Recalculate** button called an address that did not exist, so it always failed.
- The payslip pop-up showed the full basic salary as "Earned Basic" and showed commission twice.

**What we changed**
- **CSV upload** (new `AttendanceCsvImporter`):
  - Accepts the system template and fingerprint exports. Column names are matched loosely (Employee_ID / employee_code, Check_In / in_time …) and other columns are ignored.
  - Accepts Excel BOM, comma / semicolon / tab separators and blank lines.
  - Dates: 2026-11-09 or **day/month/year** 09/11/2026 (owner decision). Future dates are refused.
  - Times: 08:30, 08:30:00 or 8:30 AM. An out time earlier than the in time is the next day (night shift).
  - Status: present / late / half day / absent, any case. If the status is empty, the row is present when it has an in time, otherwise absent.
  - The same employee + date again **updates** that day. Nothing is doubled.
  - New **Check file** button: shows what would be added or updated and lists the errors. It saves nothing.
  - Each error row is listed with its row number. Good rows are saved in one transaction.
- **Upload screen**:
  - Explains the accepted columns and has a **Download CSV template** button.
  - The result shows boxes for added / updated / already the same / blank rows / rows with errors, plus a list of the months in the file.
  - Each month has a **Create / update pay sheets** button.
- **Pay sheets** (owner decisions 2026-12-04):
  - Paid days = present + late + ½ × half days. A late day is a full day; a half day is half a day.
  - Monthly: basic ÷ 30 × paid days. Per day and per shift: rate × paid days. Per hour: rate × work hours. Per task: 0, entered by hand as an allowance.
  - Commission stays as before.
  - Pay sheets are made only for employees with attendance that month (per task employees always get one).
- **Recalculate** (new `POST /api/hr/payrolls/recalculate`):
  - Creates missing pay sheets and updates **pending** ones.
  - **Processed and paid pay sheets are never changed.**
  - Hand-entered extra allowances and deductions are kept.
  - Running it twice changes nothing.
- New pay sheet fields: pay type, rate, paid days, late days, half days, work hours, earned salary, commission.
- **Payslip pop-up** shows the pay type, paid days (present / late / half / absent), work hours, the real earned salary, and "Other allowances" without the commission.
- The attendance page now uses the local date, not the UTC date. Before 5:30 AM the UTC date is still yesterday.

**Checked (test data rolled back, nothing saved)**

| Employee | Pay type | Attendance | Pay sheet |
|---|---|---|---|
| EMP0001 | Monthly 100,000 | 1 present, 1 late, 1 half day, 1 absent = 2.5 days | 100,000 ÷ 30 × 2.5 = 8,333.33 |
| EMP0004 | 400 per hour (night shift) | 8 + 8.5 hours | 400 × 16.5 = 6,600.00 |
| EMP0005 | 2,500 per day | 1 present, 1 late, 1 half day = 2.5 days | 6,250.00 + 1% commission 62.50 = 6,312.50 |

- Recalculate after more attendance: EMP0001 went to 3.5 days = 11,666.67. The hand-entered +1,000 allowance and the −500 deduction were kept, so net = 12,166.67. The paid pay sheet was not changed.

**Files**
- `backend/app/Services/HR/AttendanceCsvImporter.php` (new)
- `backend/app/Http/Controllers/Api/HR/AttendanceController.php` – `uploadCsv()`
- `backend/app/Http/Controllers/Api/HR/PayrollController.php` – shared `buildPayrollData()`, `generate()`, new `recalculate()`
- `backend/app/Models/Payroll.php`
- `backend/routes/api.php` – `payrolls/recalculate`
- `backend/database/migrations/2026_12_04_100000_add_pay_details_to_payrolls_table.php` (new)
- `frontend/app/dashboard/hrm/attendance/page.tsx`
- `frontend/app/dashboard/hrm/payroll/page.tsx`

**Backup**
- `backend/storage/app/backups/payrolls_attendance_before_pay_details_20261204_000320.sql` (both tables were empty)

**You need to do**
- On the live server, run `php artisan migrate` (after a backup).
- The machine's employee ID must be the same as the employee code in the system (e.g. EMP0001).
- Not done yet (owner decision needed): EPF / ETF / APIT, late-hour deduction and overtime are **not** taken off or added on the pay sheet. They were not before either. The "Download payslip" button saves data, not a real PDF.

---

## 2026-12-03 – Candidate form: clearer layout

**Problem**
- The Add / Edit Candidate form was one long column of fields in no clear order.
- The file pickers did not show clearly which file was chosen, or whether a CV or photo was already saved.

**What we changed**
- The form is now split into section cards:
  1. **Personal Details** – First name, Last name, Email, Phone, Address
  2. **Application** – Position applied, Expected salary, Notes
  3. **CV & Photo** – upload boxes that show the chosen file name and size. There is a button to remove the chosen file. When editing, the box says if a CV or photo is already saved.
  4. **Hiring Progress** (edit only) – Status buttons (Applied, Shortlisted, Interviewed, Selected, Rejected, Hired), Interview date and time, Joining date, Offered salary, Interview notes
- 2 fields per row, so the form is shorter.
- Required fields have a red *.
- Position Applied suggests the designations, and you can still type any position.
- The title bar and the Cancel / Create buttons stay visible while you scroll.
- The browser no longer fills in the email by itself.
- Only the layout changed. The same fields are saved in the same way.

**Files**
- `frontend/app/dashboard/hrm/candidates/page.tsx`

---

## 2026-12-03 – Employees: employment type, shifts and pay rate (data for pay sheets)

**Problem**
- Some employees work part time, some get a daily wage, some work fixed shifts, and some are freelance.
- The system could only save a monthly basic salary. Every employee was saved as "full time".
- Pay sheets had no data about how each employee is paid.

**What we changed**
- New section in the employee form: **Employment Type & Work Pattern**.
  - **Employment type:** Full Time, Part Time, Daily Wage, Shift Worker or Freelance.
  - **Shift** (only for shift workers):

    | Shift | Time |
    |---|---|
    | Morning | 6:00 AM – 2:00 PM |
    | Evening | 2:00 PM – 10:00 PM |
    | Night | 10:00 PM – 6:00 AM (next day) |

  - **Pay type**, which depends on the employment type:

    | Employment type | Pay types you can choose |
    |---|---|
    | Full Time | Monthly salary |
    | Part Time | Per hour, or Monthly salary |
    | Daily Wage | Per day |
    | Shift Worker | Monthly salary, or Per shift |
    | Freelance | Per task / job, Per hour, Per day, or Monthly salary |

  - **Pay rate** (LKR), for every pay type except monthly. Monthly pay uses the Basic Salary.
  - **Hours per day** (shift workers get 8 by default) and **working days per week**.
  - **Contract start / end date**, for all types except Full Time.
  - **Work notes**. For freelance this is the work and agreement details.
  - A **pay sheet summary** line, for example "Shift Worker · Night shift · LKR 3,000.00 per shift · 8 h/day".
- Basic Salary is now required only when the pay type is monthly.
- The employee profile shows the employment type, shift, pay, contract dates and notes.
- The server checks the data:
  - a pay rate is required when pay is not monthly;
  - a shift is required for shift workers;
  - the pay type must fit the employment type;
  - the contract end date can not be before the start date.
- Values that do not belong to the chosen type are cleared, so pay sheets never read old values.
- New database columns on `employees`: `pay_basis`, `pay_rate`, `work_shift`, `hours_per_day`, `working_days_per_week`, `contract_start_date`, `contract_end_date`, `work_notes`. The employee type list now also has `daily_wage`, `shift` and `freelance`.
- All 12 existing employees stay **Full Time / Monthly salary**. No pay amounts changed.

**Checked**
- 12 save cases (good and bad input) gave the expected result.
- A real update was tested inside a transaction and rolled back. The employee is unchanged.

**Files**
- `backend/database/migrations/2026_12_03_150000_add_work_pattern_to_employees_table.php` (new)
- `backend/app/Services/HR/EmployeeWorkPattern.php` (new – types, shifts, rules)
- `backend/app/Http/Requests/StoreEmployeeRequest.php`
- `backend/app/Http/Controllers/Api/HR/EmployeeController.php`
- `backend/app/Models/Employee.php`
- `frontend/app/dashboard/hrm/employees/page.tsx`

**Backup**
- `backend/storage/app/backups/employees_before_work_pattern_20261203_234157.sql`

**You need to do**
- On the live server, run `php artisan migrate` (after a backup).
- Payroll does **not** use the new data yet. It still pays everyone "basic salary ÷ 30 × present days". So a daily wage, hourly, per shift or freelance employee with no basic salary would get 0. The owner needs to decide the payroll rules before payroll is changed.

---

## 2026-12-03 – Employee form: clearer layout

**Problem**
- The Add / Edit Employee form was one long list of fields in no clear order.
  - Login fields were mixed with personal details.
  - Branch and Designation were at the very bottom.
- The browser filled in a saved email and password by itself when the form opened.
- The Save button was only at the very end of a long form.

**What we changed**
- The form is now split into clear sections, each in its own card:
  1. **Personal Details** – First name, Last name, NIC, Date of birth, Phone, Email, Address, Profile image
  2. **Job Details** – Branch, Department, Designation, Hire date, Status, Reporting person
  3. **Login Account** – User ID, Password (with a show / hide button), System role (set from the Designation)
  4. **Salary & Commission** – Basic salary, Overtime per hour, Deduction per late hour, Commission base, Commission %, Monthly target
  5. **EPF / ETF & Tax** – EPF / ETF % and the PAYE / APIT setup with the monthly estimate
  6. **Employee Wallet** – only when adding a new employee
  7. **Leave Details** – leave balances
- 3 fields per row on wide screens, so the form is shorter.
- Required fields have a red *.
- The title bar and the Cancel / Create buttons stay visible while you scroll.
- The browser no longer fills in the Email, User ID or Password by itself.
- Only the layout changed. The same fields are saved in the same way.

**Files**
- `frontend/app/dashboard/hrm/employees/page.tsx`

---

## 2026-12-03 – Mortgage Payment History: penalty by the penalty scheme

**Problem**
- The mortgage Payment History pop-up showed arrears, but no penalty.
- There was no penalty calculation for mortgages at all. Only the scheme settings existed.

**What we changed**
- The pop-up now calculates penalty with the mortgage's own penalty scheme. The scheme is the "mortgage" rule in Penalty Settings.
- New "Penalty now" box. New "Penalty" column, which shows the penalty for each installment.
- A line under the boxes says which scheme is used. If there is no scheme, it says no penalty is calculated.
- How penalty is counted:
  - Payments pay the oldest unpaid installment first.
  - An installment is late from its due date (+ grace days) until the day it is fully paid. If it is still unpaid, it is late until today.
  - Late days = paid date − due date − grace days. This is the same count as microfinance.
  - Base "installment amount": the full installment, for each late installment.
  - Base "arrears amount" (%): the unpaid part of each late installment. Together these equal the arrears.
  - Base "loan amount", or a fixed amount on arrears: charged once per day for the whole mortgage, not once per installment.
  - Daily = per late day. Weekly = late days / 7. Monthly = late days / 30. One-time = once per late installment.
- Penalty is **shown only**. Mortgage payments do not collect penalty. Penalty is not added to arrears or to the balance. No data is changed.
- The penalty formula is now in one shared place, `PenaltyFormula`. Microfinance collections use the same formula. The math did not change: old and new gave the same result in 20,000 random tests.

**Checked**
- Today, none of the 4 mortgages has a penalty scheme, and there is no active "mortgage" penalty rule. So penalty shows 0.00 with the note "No penalty scheme is set on this mortgage".
- We tested sample schemes on mortgage #8's real payments (direct test, nothing saved). Each result matched a separate hand calculation:

| Sample scheme | Result | Hand check |
|---|---|---|
| 0.1% of installment per day | 8,229.55 | 8,229.54 (rounding) |
| 5% of arrears per month | 12,171.24 | 12,171.22 (rounding) |
| 50.00 fixed per day | 41,150.00 | 41,150.00 |
| 500.00 one-time | 5,500.00 | 11 late installments × 500 |
| 0.01% of loan amount (150,000) per day | 4,560.00 | 304 days in arrears × 15.00 |

**Files**
- `backend/app/Services/Penalty/PenaltyFormula.php` (new)
- `backend/app/Http/Controllers/Api/MortgageController.php` – new `mortgagePenaltyByInstallment()`; `paymentHistory()` returns the penalty
- `backend/app/Http/Controllers/Api/Microfinance/LoanCollectionController.php` – uses the shared formula (same result)
- `frontend/app/dashboard/mortgages/collections/page.tsx` – Penalty box, line and column

**You need to do**
- To see a penalty, create an active penalty rule for "mortgage" in Penalty Settings. Then pick it on each mortgage.
- Please check the penalty method above with the owner before you turn on a non-zero mortgage penalty.

---

## 2026-12-03 – Mortgage collections: Payment History opens in a pop-up

**Problem**
- On the mortgage collections page, the History button opened a new page.
- That page showed only the payments. It did not show arrears or the balance after each line.

**What we changed**
- The History button now opens a pop-up on the same page. It looks like the finance Payment History.
- At the top are 4 boxes: Contract total, Total paid, Loan balance now and Arrears now.
- The table has these columns: #, Date, Details, Paid Amount, Arrears Amount, Arrears Balance and Loan Balance.
- Each payment row shows the method, the interest and capital split, and any remarks.
- An installment that is still unpaid shows in red with "N days late".
- Arrears use the **contract dates**. Installment 1 is due 1 month after the start date, installment 2 is due 2 months after it, and so on. Each amount comes from the mortgage's own schedule.
- An installment counts as due the day after its due date (grace days are 0).
- Arrears = installments due so far − paid so far. This is never below 0 and never more than the balance.
- Loan balance = contract total − paid so far.
- The pop-up only shows information. It does **not** change the arrears saved on the mortgage.
- If the saved arrears are different, a yellow note shows the saved amount.
- The old page `/dashboard/mortgages/{id}/payments` still works. It is not changed.
- New read-only API: `GET /api/mortgages/{id}/payment-history`.

**Checked against real data (today 2026-12-03)**

| Mortgage | Contract total | Paid | Balance | Arrears (contract dates) | Saved arrears |
|---|---|---|---|---|---|
| #5 | 356,941.20 | 42,050.00 | 314,891.20 | 86,845.39 | 223,075.75 |
| #6 | 613,350.00 | 348,500.00 | 264,850.00 | 0.00 | 0.00 |
| #7 | 400,400.00 | 39,800.00 | 360,600.00 | 104,788.86 | 238,728.44 |
| #8 | 179,990.00 | 62,900.00 | 117,090.00 | 47,093.84 | 72,226.39 |

- For #5, #7 and #8, the saved arrears are higher than the arrears by contract dates. No data was changed. The owner should decide whether the saved arrears should be fixed.

**Files**
- `backend/app/Http/Controllers/Api/MortgageController.php` – new `paymentHistory()` and `mortgageContractSchedule()`
- `backend/routes/api.php` – new route
- `frontend/app/dashboard/mortgages/collections/page.tsx` – History pop-up

**You need to do**
- Decide whether the saved mortgage arrears (#5, #7, #8) should be fixed to match the contract dates. If yes, we will build a repair command with a dry run first.

---

## 2026-12-03 – Activity log: delete selected entries or clear all

**Problem**
- There was no way to remove old or test entries from the activity log.

**What we changed** (owner decision 2026-12-03: delete for real)
- **Activity Log screen:**
  - New checkbox on every row, plus a header checkbox to select the whole page.
  - **Delete selected (N)** deletes the ticked entries.
  - **Clear all** deletes every entry, on all pages and across all filters.
  - Both open a confirm box. You must type DELETE; a reason is optional.
- The entries are deleted from the database together with their restore copies, so **those deletes can no longer be restored**.
- One summary entry ("Deleted N activity log entries", with who, when, reason and the deleted ids) is always written. Summary entries have no checkbox and are never deleted. This keeps a trace that the log was cleared.
- The daily log files (`storage/logs/activity-*.log`) are not touched.
- Super Admin only (server checks). New API: `POST /api/activity-logs/clear` with `{ids: [...]}` or `{all: true}`.

**Files**
- `backend/app/Http/Controllers/Api/ActivityLogController.php` (`clear()`)
- `backend/routes/api.php`
- `frontend/app/dashboard/activity-log/page.tsx`

**Checked**
- Rolled-back test:
  - delete selected removed only the chosen entry and its restore copy;
  - clear all removed every entry except the summary entries;
  - a second clear all found nothing left to delete;
  - an empty selection was refused (422), and a cashier was refused (403).
- The real restore copy for payment #8294 was copied aside before the test and put back after it.
- PHP lint, TypeScript check: 0 errors. ESLint clean.
- Payment #8294 was restored by Super Admin at 18:39 Sri Lanka time (entry #43, reason "wrong deletion"). Checked:
  - payment back;
  - loan 20 balance 24,666.35, arrears 12,000.00, next payment 2026-12-03;
  - wallet 3,567,380.00. Exactly as before the delete.

---

## 2026-12-03 – Restore button in the Activity Log list; payment #8294 can be restored

**Problem**
- The list only had a "View" button. Restore was inside the View pop-up, so it was hard to find.
- Payment #8294 (loan RL-TDM-DL-002-L0010, 1,000.00) was deleted at 18:16 Sri Lanka time, with reason "Wrong Data", before restore existed. It had no saved copy, so it could not be restored.
- Found while checking it: deleting a microfinance payment recalculates the loan in a wrong way (see "Open issue" below). For this loan:

  | Field | Before delete (backup 08:37) | After delete |
  |---|---|---|
  | Loan balance | 24,666.35 | 25,333.02 |
  | Arrears | 12,000.00 owed | −104,000.00 (shown as paid ahead) |
  | Next payment date | 2026-12-03 | 2027-03-04 |
  | Due date | 2026-12-03 | 2026-12-02 |
  | Penalty starts on | 2026-12-06 | 2026-12-05 |

**What we changed**
- New green **Restore** button in the row, next to View, for every delete that can be restored. It opens the entry and runs "Check restore" at once. "Restore now" still needs a reason.
- New one-off command `activity:attach-restore-copy-8294` (dry run unless `--apply`). It saves a restore copy for payment #8294:
  - the "before" values are taken from the backup `mf_loan_requests_before_scheme_column_20261203_083756.sql`. Nothing else changed on this loan between that backup and the delete.
  - the collector wallet gets back the 1,000.00.
- Applied 2026-12-03. A second run changed nothing. The log row was backed up first to `storage/app/backups/activity_logs_before_restore_copy_8294_20261203_183628.json`.
  - This only attaches the copy. **The payment is still deleted** until a Super Admin clicks Restore.
- Activity log rows can now get a restore copy attached later. Who, when, what and why still can never be changed.

**Files**
- `frontend/app/dashboard/activity-log/page.tsx`
- `backend/app/Console/Commands/AttachRestoreCopyPayment8294.php` (new)
- `backend/app/Models/ActivityLog.php`

**Checked**
- Check restore for #8294 (rolled back):
  - payment un-deleted;
  - loan 20 back to balance 24,666.35, arrears 12,000.00, next payment 2026-12-03, due 2026-12-03, penalty starts 2026-12-06;
  - wallet back to 3,567,380.00.
- After the rollback nothing had changed.
- PHP lint, TypeScript check: 0 errors. ESLint clean.

**Open issue (needs owner decision)**
- Deleting a microfinance payment runs `rebuildLoanStateFromCollections`, which works arrears out again from zero. It counts installments only up to the last payment date and moves the next payment date one step for every payment. This breaks the rule "never rebuild arrears from zero".
- Loans that had a payment deleted before may have wrong arrears or next payment dates. 94 deleted payments exist. They should be audited.

**You need to do**
- If payment #8294 should come back: System → Activity Log → **Restore** on that row → check the result → enter a reason → **Restore now**. Do it before tonight's night job (00:10). The night job changes arrears, and after that the loan cannot get its exact old values back.

---

## 2026-12-03 – Activity log: restore a deleted record as it was

**Problem**
- The activity log showed what was deleted, but a wrong delete could not be undone.

**What we changed**
- Before every delete, the system now saves a full copy of what the delete will remove:
  - the record itself;
  - every linked row removed with it, for example a route's loans, payments and guarantors, a customer's finance loans and savings, or an employee's login user and roles;
  - links the delete clears or moves, for example the "created by" user on payments or staff moved to another designation;
  - uploaded files.
- The copy is kept in `storage/app/activity-restore/<id>/` (not in the database).
- In **System → Activity Log → View**, a Super Admin now has:
  1. **Check restore** – a dry run. The server does the full restore, then undoes it, and shows what would be put back. Nothing is saved.
  2. **Restore now** – needs a reason. Puts everything back with the same ids, then writes a new "Restore" entry in the log. The deleted entry is marked "Restored", with who and when.
- **How "as before" is kept:**
  - Missing rows are put back exactly as saved.
  - Soft-deleted rows (finance loans and payments, microfinance payments, candidates) are un-deleted.
  - Links and balances the delete changed are put back only if nobody changed them since. Money balances (collector wallet, loan balance after an extra charge) get back exactly the amount the delete took off.
  - A microfinance or finance payment gets its loan and other payments back with their exact old values. Only if the loan was changed after the delete (new payment, night job) is it recalculated with the system's normal rebuild. The screen then says so.
  - A savings transaction is recalculated with the same running-balance code as the delete. That code is now one shared method.
  - A holiday is put back and the loan dates are moved forward again by the same code that adds a holiday.
- **Cannot be restored:** system reset, full reset, saving penalty settings, and deletes made before this update (no copy was saved).
- A restore is refused if it was already done, if the record exists again, or if a code or number is now used by another record. In those cases nothing is changed.

**Files**
- `backend/database/migrations/2026_12_03_140000_add_restore_columns_to_activity_logs_table.php` (new)
- `backend/app/Services/ActivityLog/RestoreSnapshot.php` (new)
- `backend/app/Services/ActivityLog/ActivityRestorer.php` (new)
- `backend/app/Services/ActivityLog/DeleteActivityMap.php`, `ActivityLogger.php`
- `backend/app/Http/Middleware/LogDeleteActivity.php`
- `backend/app/Http/Controllers/Api/ActivityLogController.php` (new `POST activity-logs/{id}/restore`)
- `backend/app/Http/Controllers/Api/Microfinance/LoanCollectionController.php` (`rebuildLoanAfterRestore`, `clearIndexCache`)
- `backend/app/Http/Controllers/Api/Microfinance/HolidayController.php` (`reapplyHolidayAfterRestore`)
- `backend/app/Http/Controllers/Api/SavingsAccountController.php` (running balance code shared by delete and restore)
- `backend/app/Models/ActivityLog.php`, `backend/routes/api.php`
- `frontend/app/dashboard/activity-log/page.tsx`

**Checked**
- Tested with real records inside a rolled-back transaction: delete, then check restore, then restore, then compare every linked table with the state before the delete:

  | Deleted | Result after restore |
  |---|---|
  | Microfinance payment (loan, other payments, collector wallet) | Same as before |
  | Finance payment #524 (loan #55 and its payments) | Same as before |
  | Savings transaction | Same as before |
  | Loan extra charge 13,200 (finance #55 balance) | Same as before |
  | Holiday (loan dates) | Same as before |
  | Route Ingiriya (11 loans, 239 payments, 18 guarantors) | Same as before |
  | Employee (login user, roles, wallet, 7 payments' "created by") | Same as before |
  | Customer (finance loan, savings account, documents) | Same as before |
  | Designation (2 staff moved back) | Same as before, but the empty "Unassigned Designation" the delete creates stays |
  | Payment where the loan changed after the delete | Changed value kept, loan recalculated, warning shown |

- Check mode changed nothing. A second restore was refused. A cashier was refused (403). Restore without a reason was refused.
- PHP lint, TypeScript check: 0 errors. ESLint clean.

**You need to do**
- On the live server: `php artisan migrate`, `php artisan config:clear`, `route:clear`, `cache:clear`, rebuild the frontend.
- Add `backend/storage/app/activity-restore/` to the server backup. It holds the copies needed for restore and contains customer data, so keep it private.
- Note: a finance payment delete still rebuilds the whole ledger, which drops extra charges from the contract total (issue L3/L4). Restore puts the old values back, but the delete itself still has this problem.

---

## 2026-12-03 – Activity log: every delete is saved (Super Admin only)

**Problem**
- When someone deleted a payment, loan, customer, route, expense or any other record, the system did not save who did it, when, or what was removed. Only microfinance payments kept "deleted by".

**What we changed**
- New table `activity_logs`. Every successful delete is saved with:
  - **User** – name, e-mail and role at that moment
  - **Date and time** – UTC time and the Sri Lanka business date
  - **Description** – written by the system, e.g. "Deleted microfinance payment #8294 of loan RL-TDM-DL-002-L0010. Amount 1,000.00 paid on 2026-12-02 (capital 666.67, interest 333.33, penalty 0.00)."
  - **Reason** – the reason typed by the user, when the page sends one
  - A copy of the record before it was deleted, the linked records at that time (e.g. a route with 11 loans and 237 payments) and the amount
  - IP address and browser
- Covers all 38 delete actions in the system, plus system reset, full system reset, saving penalty settings and removing a role from a user. A new delete route that is not in the list is still saved with a plain description. Own notifications and own dashboard layout are not logged.
- Failed deletes (no permission, not found, error) are not logged.
- Entries cannot be changed or deleted from the system. A copy of each entry is also written to `storage/logs/activity-YYYY-MM-DD.log`, so it is kept even after a system reset.
- New page **System → Activity Log** (`/dashboard/activity-log`). Only Super Admin sees the menu item and the page; the server also refuses everyone else. Filters: date range, module, user, level, search. "View" shows the full entry and the record before delete.
- No existing data was changed. No change to how any delete works.

**Files**
- `backend/database/migrations/2026_12_03_130000_create_activity_logs_table.php` (new)
- `backend/app/Models/ActivityLog.php` (new)
- `backend/app/Services/ActivityLog/ActivityLogger.php` (new)
- `backend/app/Services/ActivityLog/DeleteActivityMap.php` (new)
- `backend/app/Http/Middleware/LogDeleteActivity.php` (new)
- `backend/app/Http/Controllers/Api/ActivityLogController.php` (new)
- `backend/app/Models/User.php` (`isSuperAdmin()`)
- `backend/bootstrap/app.php`, `backend/routes/api.php`, `backend/config/logging.php`
- `frontend/app/dashboard/activity-log/page.tsx` (new)
- `frontend/app/components/DashboardSidebar.tsx`
- `document/DELETE_FUNCTIONS_AND_ACTIVITY_LOG.md` (status)

**Checked**
- Test inside a rolled-back transaction with real records: deleting a payment and a holiday as Super Admin saved 2 correct entries (with reason); a delete of a missing record (404) and a cashier delete (403) saved nothing; a cashier opening the log got 403; changing or deleting a log entry was blocked. After rollback nothing was changed.
- Description built from real records for all 42 logged actions.
- PHP lint, TypeScript check: 0 errors. ESLint clean.

**You need to do**
- On the live server: `php artisan migrate`, then `php artisan config:clear`, `php artisan route:clear`, `php artisan cache:clear`, and rebuild the frontend.
- Add `backend/storage/logs/activity-*.log` to the server backup and never delete these files.
- Note: a system reset still wipes the `activity_logs` table (the file copy stays). Please decide on switching off system reset on the live server (section 8 of the delete document).

---

## 2026-12-03 – Delete functions list and activity log design

**Problem**
- We need an activity log, but we did not know every place where the system deletes data, or what each delete really removes.

**What we changed**
- New document `document/DELETE_FUNCTIONS_AND_ACTIVITY_LOG.md` (no code or data changed):
  - All 56 delete functions, with API route, function, what is removed, who may do it, and log priority.
  - Critical findings: system reset runs `migrate:fresh` from the web app; deleting a microfinance route / center / group or a customer also deletes loans, payments and savings through database cascades; 18 deletes have no permission check; microfinance loan delete is a hard delete; saving penalty settings changes the rule ids (244 loans now point to `rule_1`, which no longer exists).
  - A design for the activity log (append-only table + file copy that survives a reset) and an order of work.

**Files**
- `document/DELETE_FUNCTIONS_AND_ACTIVITY_LOG.md`

**You need to do**
- Read section 2 (critical findings) and answer the owner questions in section 8, mainly: switch off system reset on the live server, and who may delete routes, centers, groups and customers.

---

## 2026-12-03 – Finance collections: Payment History button

**Problem**
- In the Collection Accounts table, staff had to open the full record to see a loan's past payments.

**What we changed**
- New **Payment History** button next to **View** in each row.
- It opens a pop-up with every payment: pay date, amount, arrears balance and loan balance after that payment (oldest first). Refunded overpayments and Speed Draft "arrears added" rows are marked.
- Arrears balance = arrears still unpaid right after that payment (the value saved with the payment). Shown in red when above zero, so staff can explain to the customer how the arrears changed.
- **Arrears date and amount (leasing):** after the payments, the pop-up lists each installment that fell due and was not paid since the last payment: due date, how many days late, arrears amount, and the arrears balance after it. Columns: Date, Details, Paid Amount, Arrears Amount, Arrears Balance, Loan Balance.
  - The list comes from the server (new `arrears_breakdown` in the loan details, `GET /finances/{id}`). It uses the same calculation that sets the stored arrears, so the rows always add up to the arrears on the loan. Read-only – nothing is saved.
  - If the contract end date has passed, a last row "Contract ended – whole balance is due" is shown. The arrears balance never goes above what the customer still owes.
  - Speed Draft loans: their "arrears added" rows (date and interest amount) already come from the payment records and are shown in the same columns.
- The top of the pop-up shows the contract total, total paid, the balance now and the arrears now (same value as the Arrears column in the table).
- The balance after each payment uses the same calculation as the Collection History table in the full record (moved into one shared function, so both always agree).
- Checked against the database: for all 18 leasing loans and 42 Speed Draft loans with payments, the last balance in the pop-up equals the loan's stored balance. For all 20 active leasing loans, the arrears rows add up to the stored arrears (example #63: due 2026-11-07, 14,258.33 not paid).

**Files**
- `frontend/app/dashboard/finance/collections/page.tsx`
- `backend/app/Http/Controllers/Api/FinanceController.php`

**You need to do**
- Leasing arrears follow the current rule (next due date = last payment date + one month). If the owner changes that rule (issue L1 in `FINANCE_ARREARS_PENALTY_ISSUES.md`), these rows will change with it.

---

## 2026-12-03 – Leasing arrears follow the contract schedule (missed months were lost)

**Problem**
- For leasing loans without a manual schedule, the next due date was counted from "last payment date + one month", not from the contract date. Every payment (even a small or late one) moved the due date, so missed months dropped out of arrears.
- Example #61 (2.5-year T-D leasing, installment 15,295, due on the 17th from 2025-10-17): 14 installments due by 2026-12-03 = 214,130, paid 115,250, so arrears should be 98,880. The loan showed 68,290 (the 2026-10-17 and 2026-11-17 installments were missing).
- 8 of 20 active leasing loans were too low and 1 too high (#56, by 1,183.38).
- The Payment History pop-up showed only payments, so months without a payment were not visible.

**What we changed** (owner decision 2026-12-03)
- New rule, one source of truth (`financeContractArrears` in FinanceController): arrears = every installment whose contract due date (+ grace days) has passed − everything paid up to that date, kept between 0 and the balance owed (paid ahead = 0). After the last due date (+ grace) the whole balance is due. Contract dates = the manual schedule if there is one, else start date + 1, 2, 3 … months.
- Used for the loan's arrears and next due date (night job, opening / editing a loan, after a payment) and for "arrears after this payment" on every payment row (new payment, payment deleted).
- Payment History pop-up: every contract due date is a row ("Installment due – not paid  +15,295", or "covered by earlier payment"), in date order with the payments; the arrears balance after each row follows the same rule.
- New command `finance:repair-contract-arrears` (dry run by default, `--apply` to save).
- Applied on the live server 2026-12-03: 17 loans changed, 31 payment rows corrected, total leasing arrears +105,705.44 (776,043.84 → 881,749.28). A second run changed nothing.

**Files**
- `backend/app/Http/Controllers/Api/FinanceController.php`
- `backend/app/Console/Commands/RepairFinanceContractArrears.php` (new)
- `frontend/app/dashboard/finance/collections/page.tsx`

**Checked**
- Dry run → apply → second run (0 changes). Stored arrears = contract rule on all 20 active leasing loans.
- Rolled-back test: a 15,295 payment on #61 gives arrears 98,880 → 83,585 on the receipt, the payment row and the loan.
- PHP lint, TypeScript check: 0 errors.

**You need to do**
- Backups: `backend/storage/app/backups/finance_tables_20261203_121420.sql` and `db-pre-contract-arrears-20261203_121420.sql.gz`.

---

## 2026-12-03 – Savings: month-end interest uses each account's own rate

**Problem**
- The month-end interest job used one default rate per account type, not the rate set on each account.
- It used the server date (UTC), not the Sri Lanka business date.
- Some accounts with a yearly rate never had any interest recorded.

**What we changed**
- `savings:apply-monthly-interest` now uses each account's own yearly rate. Accounts at 0% get nothing.
- It uses the business date (Asia/Colombo) and has a new `--dry-run` option that shows the interest without saving.
- New command `savings:backfill-interest` adds the missing month-end interest for a fixed list of 49 accounts (month-end balance × own rate / 12, compounded monthly, reference `INT-YYYYMM` so a month is never credited twice). It is a dry run unless `--apply` is given.

**Files**
- `backend/app/Console/Commands/ApplyMonthlySavingsInterest.php`
- `backend/app/Console/Commands/BackfillSavingsInterest.php`

**You need to do**
- Before using `savings:backfill-interest --apply` on live: back up the savings tables, run it without `--apply` and check the list.

---

## 2026-12-03 – Microfinance loan request: issue a loan without a product

**Problem**
- In the loan request form (Loan Details step), leaving the product empty showed a "Custom Loan Details" box, but the loan amount was locked and the charges could not be typed in, so a loan without a product could not really be entered.
- For a loan without a product, the server trusted the refundable and installment amounts sent by the form (it only checked them when a product was linked). The interest calculation scheme of such a loan was not saved anywhere.

**What we changed**
- Loan Details now starts with a clear choice: **Use a loan product** or **Issue without product**.
  - With a product: same as before, but a product must now be selected.
  - Without a product: every field can be typed in (loan amount, reason, refund option, rate, calculation scheme, interest type, terms, grace days, penalty scheme, document / extra document / stamp / insurance charges, charge collection, request date). Only the reference number is set by the system. Refundable, installment and balance are still worked out automatically.
- Server: refundable and installment are always worked out on the server – from the product's scheme, or for a loan without a product from the scheme chosen on the form (also again when the loan is edited). Old loans with no product and no saved scheme are not changed.
- New column `mf_loan_requests.interest_calculation_scheme` keeps the scheme on each new or edited loan.
- Tested on the server (nothing saved): 50,000 at 5% a month × 12 → 80,000 / 6,666.67; daily refund 60 days at 5% a month → 55,000 / 916.67; reducing 5% × 12 → 5,641.27 a month; a product loan still uses the product's scheme.

**Files**
- `frontend/app/dashboard/microfinance/loans/request/page.tsx`
- `backend/app/Http/Controllers/Api/Microfinance/LoanRequestController.php`
- `backend/app/Models/MicrofinanceLoanRequest.php`
- `backend/database/migrations/2026_12_03_090000_add_interest_calculation_scheme_to_mf_loan_requests_table.php` (new, already run here)

**Backup**
- `backend/storage/app/backups/mf_loan_requests_before_scheme_column_20261203_083756.sql` (before the migration)

**You need to do**
- Going live: back up, deploy, run `php artisan migrate`, then `php artisan cache:clear`.
- Charges on a loan without a product are whatever staff type in (there is no product percentage to check them against).

---

## 2026-12-03 – Finance & Speed Draft: arrears and penalty check

**Problem**
- Arrears and penalties on finance (leasing) and Speed Draft loans needed a check.

**What we changed**
- Checked the arrears and penalty code and every leasing loan (20) and active Speed Draft (47). Read-only SQL, dry runs and a rolled-back replay only.
- Wrote the results in `document/FINANCE_ARREARS_PENALTY_ISSUES.md`: 10 problems, with loan-by-loan numbers.
- Main points: leasing arrears move with the payment date and ignore money paid ahead (105,705.44 less arrears than fixed contract dates); deleting a payment changes arrears and removes extra charges (#55, 13,200); Speed Draft months without a payment are not charged; the 5% finance penalty rule is never used.
- No code or data was changed.

**Files**
- `document/FINANCE_ARREARS_PENALTY_ISSUES.md` (new)

**You need to do**
- **Do not run `php artisan finance:repair-ledger --apply` for now** (it would lower arrears on 4 loans and remove #55's 13,200 charge).
- Read the "Decisions needed from the owner" list at the end of the document (5 questions).

---

## 2026-12-03 – Finance page: charge totals fixed, arrears moved to a night job

**Problem**
- Charge Preview on the Finance page: the date filter used the date a contract was typed in, not the contract start date (a 2024 search showed 0 contracts); totals also counted rejected / pending contracts; a failed load showed 0.00 with no warning; only the first 1,000 contracts were added up.
- Opening any finance list re-calculated and saved arrears for every contract (slow, and a "read" page wrote to the database).
- The page had about 600 lines of an old form that could never open, numbers that were worked out but never shown, text promising things the page did not show, and it waited for every contract to load before showing anything.
- Logout left the user's details in the browser and did not cancel the login on the server.

**What we changed**
- New API `GET /api/finances/charge-summary`: the server adds up the charges for all contracts. Default = issued contracts only (active + settled). Dates filter on the contract start date. Checked against a direct database sum: 70 contracts, 37,450.00 – same.
- Finance page: uses the new API, shows "Start date from / to" labels, a red message with "Try again" when loading fails (no totals shown), a warning when the From date is after the To date. The page shows straight away; only the charge box waits.
- Removed the dead "Register Finance" form, unused numbers, the 3 text-only insight cards and the duplicate "Main Dashboard" button. Header text now says what the page does. Same look as the dashboard (small × buttons, icon tiles, plain tiles).
- Finance list API no longer saves arrears. New night job `finance:recalculate-arrears` (00:15 Asia/Colombo) brings leasing arrears and due dates up to date, using the same code as before. Arrears are still updated straight away when a single loan is opened, edited or paid. Speed Draft is not affected.
- New shared logout helper: cancels the login on the server and clears the token and user details.
- No data was changed. The night job dry run today: 19 loans checked, 0 changes (already up to date).

**Files**
- `backend/app/Http/Controllers/Api/FinanceController.php`
- `backend/app/Console/Commands/RecalculateFinanceArrears.php` (new)
- `backend/routes/api.php`
- `backend/routes/console.php`
- `frontend/app/dashboard/finance/page.tsx`
- `frontend/lib/logout.ts` (new)
- `document/FINANCE_ISSUES.md`

**You need to do**
- Make sure the Windows scheduler task is running on the live server. Finance lists now depend on the night job for up-to-date arrears. Check `backend/storage/logs/finance-arrears.log` the next morning.

**Owner decisions (2026-12-03)**
- Old contracts with 0.00 charges are correct (typed in from old records without charges). Leave as is.
- "Finance type" means the security asset (vehicle / equipment / other), not the product. Speed Drafts secured by a vehicle stay "vehicle". No data change.

---

## 2026-12-03 – Finance page: list of issues found

**Problem**
- The Finance main page needed a check for problems.

**What we changed**
- Checked the Finance main page, the API it uses and the real finance data (read-only).
- Wrote the problems found in a new document, `document/FINANCE_ISSUES.md` (14 issues, each with the evidence and a suggested fix).
- No code or data was changed.

**Files**
- `document/FINANCE_ISSUES.md` (new)

**You need to do**
- Read the document. Two items need your decision: issue 6 (what "finance type" should mean for Speed Draft) and issue 7 (only 8 of 71 contracts have charges recorded – is that right?).

---

## 2026-12-02 – Microfinance, Finance and Mortgage pages: same simple look as the dashboard

**Problem**
- The 46 pages in Microfinance, Finance and Mortgages still had the old look: a busy top bar (blinking "System Online" dot, 🔔 emoji, pill buttons), dark "workspace" banners, gradient and dotted backgrounds, big titles, coloured pill labels, emoji icons and large rounded boxes with heavy shadows.

**What we changed**
- New shared top bar on 26 pages (`ModuleTopBar`): back button, company name + page name, user name and role, Action Center (count turns amber when there is work), Logout. The back button goes to the same place as before.
- Dark banners (Mortgages, Microfinance Payments, Recovery report) are now white with dark text. Their buttons and numbers are kept.
- Removed gradient page backgrounds, dotted patterns and glow overlays. Pages use the plain light grey background.
- Titles are smaller. Coloured pill labels ("Reports Desk", "Approval Desk") are now plain small labels. Dark table header rows are light grey.
- Microfinance main page: removed the big "Microfinance Management" banner. The 4 number cards are now at the top, then the section cards and report cards in the dashboard card style.
- Emoji icons replaced with simple line icons (Microfinance main page, Loans page, Settings tabs).
- Smaller corners, light shadows, the same small hide (×) buttons, dark buttons now use the dashboard cyan.
- Only the look changed. No data, calculations or API calls were changed. Receipt layouts were not touched.

**Files**
- `frontend/app/components/ModuleTopBar.tsx` (new)
- All page files under `frontend/app/dashboard/microfinance/`, `frontend/app/dashboard/finance/` and `frontend/app/dashboard/mortgages/`

**You need to do**
- Open the pages you use most and check they look right. If a page looks wrong, tell us the page name.

---

## 2026-12-02 – Credit page: same simple look as the dashboard

**Problem**
- The Credit page had a "Section / Credit" banner, a big purple Collection Center box, emoji icons, coloured hover effects and a busy top bar.

**What we changed**
- Removed the "Section / Credit" banner.
- Top bar: back button, company name with the title "Credit", user name and role, Action Center (count turns amber when there is work), Logout.
- Collection Center is a plain white card with an icon, short text and an "Open" button.
- Credit products (Finance, Loan And Microfinance, Mortgage) use the same cards as the dashboard: line icon, name, one short line of text.
- Cards can be opened with the keyboard (Enter/Space). Hide (×) buttons work the same as before.

**Files**
- `frontend/app/dashboard/credit/page.tsx`

---

## 2026-12-02 – HRM inner pages: same simple look as the HRM page

**Problem**
- The HRM inner pages (Attendance, Candidates, Departments, Designations, Employees, Leaves, Payroll, Roles) each had their own heavy top bar and a big banner (emoji, large title, sales-style text, numbers). Pop-ups had bright blue/green headers, menus used emojis, and buttons and boxes were large and very round.
- Designations had no "Add" button (the form only opened through Edit).

**What we changed**
- New shared top bar for all HRM pages: back button, page title, one short line, the page's main buttons (Add, Refresh, Generate payroll, Default roles/departments) and Logout.
- Removed the big banners. Payroll keeps its 4 number cards (rows, total net salary, pending, processed/paid) under the top bar.
- Pop-up headers are white with dark text and a simple line icon (no emoji).
- Action menu emojis (View, Edit, Delete, Download, ...) are replaced with simple line icons.
- Main colour is the same dark cyan as the dashboard. Status colours (red, green, amber) are unchanged.
- Smaller corners, light shadows, normal-size buttons and inputs, square-corner tabs, small hide (×) buttons.
- Added an "Add designation" button.
- Only the look changed. No data, calculations or API calls were changed.

**Files**
- `frontend/app/components/hrm/HrmPageHeader.tsx` (new)
- `frontend/app/dashboard/hrm/{attendance,candidates,departments,designations,employees,leaves,payroll,roles}/page.tsx`

**You need to do**
- Open each HRM page and check it looks right.
- Note: the Designations list has no Edit or Delete buttons (this was already so before this change). Tell us if you want them added.

---

## 2026-12-02 – HRM page: simpler layout, big banner removed

**Problem**
- The HRM page had a large banner ("Human Resource Management", emoji icon, sales-style text and three numbers). It took space and looked generated, not designed.
- "Marked today" used the UTC date, so before 5:30 a.m. Sri Lanka time it counted the previous day's attendance.

**What we changed**
- Removed the banner.
- Top bar: back button, "Human Resources" title and a short line of text, Logout.
- Section cards (Employees, Departments, Designations, Attendance, Leaves, Roles, Payroll) look like the dashboard cards: simple line icon, name, short text and one clear number. Leaves waiting for approval and pending payroll show in amber when more than 0. Employees shows "active of total".
- Quick actions are a plain list of small buttons with icons (no coloured header, no emoji).
- "Marked today" now uses the Sri Lanka date.
- Hide (×) buttons still work the same way.

**Files**
- `frontend/app/dashboard/hrm/page.tsx`

---

## 2026-12-02 – Inner pages: same simple look as the dashboard

**Problem**
- The inner pages (Accounting, Action Center, Branches, Company Settings, Credit, Finance, HRM, Loan, Microfinance, Mortgages, Notifications, Office Collections, Reports, Savings & Deposits, Wallet) still had the old heavy look: colour gradients, blurred blobs, glass panels, big shadows, bouncing hover effects and round spinners. They did not match the new dashboard.

**What we changed**
- Page backgrounds are plain light grey (`bg-slate-50`). Cards are white with a thin border and small corners.
- All gradients now use one solid colour. Gradient title text is now plain dark text.
- Removed blurred blobs, glass blur, coloured glows, zoom/rotate hover effects and pulsing dots. Hover effects are short and simple.
- Loading spinners are replaced with grey skeleton blocks (new `PageSkeleton` component: full page, and `InlineSkeleton` for panels).
- Only the look changed. No data, calculations or API calls were changed. Receipt and print layouts were not touched.

**Files**
- `frontend/app/components/PageSkeleton.tsx` (new)
- 123 page files under `frontend/app/dashboard/<the 15 modules above>/` and `frontend/app/components/accounting/`

**You need to do**
- Open the pages you use most and check they look right. If a page looks wrong, tell us the page name.

---

## 2026-12-02 – Dashboard cards: clean background (no coins)

**What we changed**
- The dashboard module and System cards now use `credit-background-clean.svg`: the same light teal waves, without the coin stacks. Checked: no scripts or outside links.
- The old `credit-background.svg` is no longer used. It is still in `public/images/` and can be deleted.

**Files**
- `frontend/public/images/credit-background-clean.svg` (from the user)
- `frontend/app/globals.css`

---

## 2026-12-02 – Dashboard cards: credit background image

**What we changed**
- The dashboard module cards and System cards use `credit-background.svg` as their background: light teal waves and coin stacks on the right, white on the left where the text is. Its gentle built-in movement stops on devices set to reduce motion.
- The file was moved from `public/videos/` to `public/images/credit-background.svg`, and a shared CSS class `dash-card-bg` uses it.
- Checked: the SVG has no scripts or outside links.

**Files**
- `frontend/public/images/credit-background.svg` (from the user)
- `frontend/app/globals.css`
- `frontend/app/dashboard/page.tsx`

---

## 2026-12-02 – Dashboard Action Center: icons for each step

**What we changed**
- Each Action Center step box shows a simple line icon next to its count: clipboard (CRO check), phone (call confirmation), user check (BM approval), building (head office approval), coins (cash allocation), hand with coins (cash request), banknote (cash withdrawal), phone forward (second call), pen (loan signature), folder (document filing), shields (insurance requests) and a badge (grant).
- The icon is amber when requests are waiting and grey when there are none.

**Files**
- `frontend/app/dashboard/page.tsx`

---

## 2026-12-02 – Dashboard home: simple design and skeleton loading

**What we changed**
- New plain look for the dashboard home: a light grey page, white cards with thin borders, slate text and one accent colour (cyan, the same as the side menu). Removed the colour blobs, glass effect, gradient title and buttons, sparkle and "ping" effects, and the tilting / zooming cards.
- Simple line icons (same set as the side menu) replace the emoji in gradient boxes. Each module card has a real one-line description.
- Action Center: each step is a small box with its count. Amber means requests are waiting, grey means none.
- Top bar: plain internet status dot (no pulsing), branch, user, Action Center, wallet and an outlined Logout button.
- Simple animation: cards fade in once and lift slightly on hover. This is switched off when the device asks for reduced motion.
- Skeleton loading: grey blocks in the shape of the page replace the spinner, both while the dashboard loads and in the Action Center pop-up. The layout's red loading spinner (shown briefly before every page) is now a neutral skeleton.
- Pop-up buttons: solid colours instead of gradients.
- Everything works as before (widget hiding, counts, wallet, pop-ups, links). Module cards can also be opened with the keyboard.

**Files**
- `frontend/app/dashboard/page.tsx`
- `frontend/app/dashboard/layout.tsx`
- `frontend/app/globals.css` (small `dash-fade-in` animation)

---

## 2026-12-02 – Login page: background video now plays

**What we changed**
- The login page now plays `frontend/public/videos/12716-241674181_medium.mp4` (H.264, 20.6 MB, set up to start before it fully downloads) as the muted, looping background.

**Files**
- `frontend/app/page.tsx`
- `frontend/public/videos/12716-241674181_medium.mp4` (video file added by the user)

**You need to do**
- Refresh the login page with Ctrl+F5.

---

## 2026-12-02 – Login page: video background (green on black)

**What we changed**
- The login page can now show a full-screen background video: muted, looping, behind a dark layer so the card stays easy to read.
- The colours match a "green grass on black background" video: a near-black page, a white company name and footer, and the button, links and focus colour changed from teal to grass green.
- The page plays `frontend/public/videos/login-bg.mp4`. If the file is not there, the page shows the same dark background without video. The video is also hidden for users whose device is set to reduce motion.
- The Pinterest video itself was not copied: its file cannot be downloaded from the page, and no owner or licence is shown.

**Files**
- `frontend/app/page.tsx`

**You need to do**
- Put a video you are allowed to use at `frontend/public/videos/login-bg.mp4` (short loop, about 5–15 seconds, 1280–1920 px wide, ideally under 5 MB).

---

## 2026-12-02 – Login page: simpler design

**What we changed**
- New simple login page: plain light background and one white card. The company logo and name are at the top, followed by a "Sign in" heading, plain inputs, one solid button, a "Forgot your password?" link, and a small © line.
- Removed the blurred colour blobs, glass effect, gradient text and buttons, the marketing text, and the "Role Based" / "Business Preview" boxes.
- Login errors and the "password reset" success message now show inside the card instead of a pop-up. Added Show / Hide for the password. The reset-password window keeps the same simple style.
- Login, password reset and the company name / logo work exactly as before.

**Files**
- `frontend/app/page.tsx`

---

## 2026-12-02 – Finance collection report: click a row to see its payment history

**What we changed**
- In the Finance collection report (Reports → Finance collections), clicking a row (or pressing Enter on it) opens a "Payment history" window for that loan:
  - Summary: financed / draft value at start, total paid, outstanding / draft value now, arrears.
  - Every entry, oldest first: date, type (Payment + pay type, or the amber **"Arrears added (not paid)"** row for Speed Draft), paid, interest, capital / draft value paid, arrears after, balance (or draft value) after, and reference.
  - Totals: payments, interest, capital, and interest added as arrears.
- Close with the button, Esc, or a click outside. Full screen on phones.

**Files**
- `frontend/app/dashboard/finance/reports/collections/page.tsx`

**Also recorded**
- Speed Draft arrears were applied on this database at 07:15 on 2026-12-02 (`finance:speed-draft-arrears --apply`, run outside this session). 6 loans and 8 additions, 35,496.51 in total, exactly as in the dry run (#3, #17, #18, #24, #32, #35). Log: `storage/logs/finance-speed-draft-arrears.log`.

---

## 2026-12-02 – Finance Collections: filter by product

**What we changed**
- Added an "All Products" dropdown next to the search box and the status filter. It lists every product that exists in the loans, with a count (for example "TD Speed Draft (52)"). It works together with the search and status filter, updates the record count and totals, and returns to page 1 when changed.

**Files**
- `frontend/app/dashboard/finance/collections/page.tsx`

---

## 2026-12-02 – Speed Draft: unpaid interest added as arrears after the grace period

**Problem**
- When a Speed Draft customer did not pay the monthly interest, nothing happened. The balance stayed the same, no arrears were shown, and that month's interest was effectively lost. On 2026-12-02, 19 active Speed Draft loans were past their due date (for example #34, due since 2026-10-01).
- The screens showed "Arrears: n/a" for Speed Draft.

**What we changed**
- New rule: when due date + grace days pass and the month's interest is not paid, that interest (draft value × rate ÷ 12) is **added to the draft value and shown as arrears**. The due date moves one month, and the next interest is calculated on the new draft value.
- Grace days come from the loan (`finances.repayment_plan.grace_period_days`). If empty (true for all Speed Drafts today), the default in `config/finance.php` is used: **3 days** (`FINANCE_SPEED_DRAFT_GRACE_DAYS`).
- Each addition is a 0-amount row in the payment history, "Arrears added (not paid)" (reference `AUTO-ARREARS-<due date>`). It is never added twice, and it is rebuilt correctly if a payment is deleted. It is not counted as money collected.
- Arrears = unpaid interest added and not paid back. Money paid above the month's interest reduces it.
- In a month where interest was already added as arrears, a payment in that same month is **not charged interest again**: it goes fully to the draft value (clearing arrears first).
- Speed Draft arrears now show as an amount (not "n/a") in the Finance Collections list, detail and status ("In Arrears"), and in the Finance Collection report (which reads the loan's arrears). The `draft_loans` mirror is updated as well.
- New command `php artisan finance:speed-draft-arrears` (dry run by default, `--apply` to save, `--date=`, `--id=`). It is scheduled daily at 00:20 (Sri Lanka), but **switched off** until `FINANCE_SPEED_DRAFT_AUTO_ARREARS=true` is set in `.env`. Log: `storage/logs/finance-speed-draft-arrears.log`.

**Files**
- `backend/app/Http/Controllers/Api/FinanceController.php`
- `backend/app/Console/Commands/ApplySpeedDraftArrears.php` (new)
- `backend/config/finance.php` (new)
- `backend/routes/console.php`
- `frontend/app/dashboard/finance/collections/page.tsx`

**Checked**
- Dry run (2026-12-02, 3 grace days): 11 loans, 15 additions, 71,169.89 interest added in total. Nothing saved.
- Rolled-back test on #34: 2 additions (draft 29,926.75 → 33,943.67, arrears 4,016.92, next interest 2,206.34). A second run adds nothing. A payment of 5,000 in the same month went fully to the draft value and cleared the arrears. Deleting it rebuilt the same state. Every row: interest + capital + refund = payment.
- PHP lint, type check and lint: 0 errors. Page loads. Cache cleared.

**You need to do**
1. Check the dry run: `php artisan finance:speed-draft-arrears`.
2. If correct: back up the database, run `php artisan finance:speed-draft-arrears --apply`, then set `FINANCE_SPEED_DRAFT_AUTO_ARREARS=true` in `.env` and run `php artisan config:clear` so it runs every night.
3. Optional: change the default grace days with `FINANCE_SPEED_DRAFT_GRACE_DAYS` in `.env`.

---

## 2026-11-30 – Pop-up windows no longer go under the side menu

**Problem**
- On desktop, some pop-up windows (for example "Register New Customer" on Microfinance Customers) opened under the side menu, so their left part was hidden.
- Cause: many pages wrap their content (and their pop-ups) in a "relative z-10" layer. A pop-up cannot rise above its wrapper's layer, so it stayed under the side menu (layer 40).

**What we changed**
- Fixed once for all pages, in the side menu component. On desktop the page area is now its own layer above the side menu, so every page pop-up covers the whole screen including the menu.
- The page area now starts beside the menu (left margin instead of padding), so it never sits on top of the menu and the menu stays clickable. Phone layout is unchanged.

**Files**
- `frontend/app/components/DashboardSidebar.tsx`

**Checked**
- Type check and lint: 0 errors. Dashboard, Microfinance Customers and HRM Employees load without errors. Please open "Register New Customer" again to confirm (refresh with Ctrl+F5).

---

## 2026-11-30 – Finance Customers page works on phones and tablets

**Problem**
- On phones the page needed sideways scrolling. The record table has 12 columns (4 of them repeat the customer details already shown above it), and the customer summary boxes had a fixed minimum width. Padding was large and the "Full Finance Record" window did not fit a phone screen.

**What we changed**
- Smaller padding and title on phones. The summary cards are 2 + 1 on phones and 3 in a row on tablets and up.
- Customer card: the summary boxes use the full width on phones (no fixed minimum), and long names, emails and addresses wrap.
- Records: on phones each finance record is a card (ID, type, product, status, financed, installment, terms, with full-width View / Edit buttons). From tablet size up it is the table. The 4 repeated customer columns show only on wide screens.
- Paging bars stack on phones.
- "Full Finance Record" window: full screen on phones, with the header stacked; a centred window on tablets and up.

**Files**
- `frontend/app/dashboard/finance/customers/page.tsx`

**Checked**
- Type check and lint: 0 errors. The page loads without errors. Not checked on a real phone here, so please check it on a phone.

---

## 2026-11-30 – Office Collection Center: general search box removed

**What we changed**
- Removed the "Search customer name, number, reference, product…" box, as requested. Customers are found with the Customer name, Customer no and NIC filters (and route, date and product filters).
- Note: searching by loan reference (e.g. DL-L0047) or product name is no longer possible on this page.

**Files**
- `frontend/app/dashboard/office-collections/page.tsx`

---

## 2026-11-30 – Office Collection Center: filters fixed

**Problem**
- The extra filters (customer name, customer no, NIC, route, group, center, due date, next payment date) filtered only the 15 rows on the current page. A customer on another page was never found, and the page count and totals ignored the filters.
- The server never sent NIC, route, group or center, so those filters always showed "no records".
- Group and center are not set on any loan, so typing in them could never match anything.
- The Status column showed "Complete" for every row that could not be collected right now, even when the customer still owed money. Example: DL-L0047, active, 56,168 outstanding, next payment 2026-12-27, shown as "Complete".
- Search did not match microfinance NIC. The payment date default used the UTC date.

**What we changed**
- All filters now run on the server before paging, so results, page numbers, "Showing x–y of N" and the product counts are correct.
- The server returns customer NIC and route / center / group names for each row, and search matches microfinance NIC.
- Route, group and center are dropdowns with the values that really exist. Group and center are hidden while no loan uses them.
- Typed filters wait 350 ms after the last key. Only the newest search result is shown (an older slow reply cannot overwrite it). Any filter change goes back to page 1. "Clear all" also clears the search box.
- Status: "Not due yet" (amber, with the next payment date on hover) when a balance is owed but nothing is due today. "Complete" or "Paid off" only when nothing is owed. The button says "Not due" instead of "Completed".
- Payment date default uses the Sri Lanka business date. The "Due Day" label is now "Due date".

**Files**
- `backend/app/Http/Controllers/Api/OfficeCollectionController.php`
- `frontend/app/dashboard/office-collections/page.tsx`

**Checked**
- Tested in a rolled-back transaction: no filter = 215 accounts. Route filter = 44, matching the database (active loans on that route). A row from page 3 is found from page 1 by NIC. The due date filter returns only matching rows. An unknown center returns 0. Type check and lint: 0 errors. Page loads without errors. Cache cleared.

**You need to do – owner decision**
- On this page a microfinance loan can be collected only when an installment is due. Customers who come in early to pay ahead cannot pay here, but the Microfinance Collections page allows it. Should the office counter also accept early payments?

---

## 2026-11-28 – Customer names removed from this log (before pushing to GitHub)

**What we changed**
- Removed 8 customer names from earlier entries in this file (the duplicate loan code tables and one loan note), because the file is pushed to GitHub and customer data must stay private (rule 9). The loan codes are kept, and they are enough to find each loan in the system.

**Files**
- `document/UPDATES.md`

---

## 2026-11-28 – Logged-in company name instead of "Desk of Finance"

**What we changed**
- The top-bar title on every page (38 pages) and the side menu header now show the logged-in user's company name, instead of the fixed text "Desk of Finance".
- The name is the user's own branch (company) name. A user with no branch (for example Super Admin) sees the main company name (today: TD Investment & Micro Credit (Pvt) LTD). "Desk of Finance" is shown only until the name is known, or when nobody is logged in (login page).
- The browser tab title and app name (`app/layout.tsx`) still say "Desk of Finance".

**Files**
- `frontend/app/components/CompanyNameText.tsx` (new)
- `frontend/app/components/DashboardSidebar.tsx`
- 38 page files under `frontend/app/` (title text replaced by `<CompanyNameText />`)

**Checked**
- Type check and lint: 0 errors. Sample pages load without errors.
- Note: the dev server returns 404 for `/` (login page) with or without this change, so that is an older issue and not caused by this update.

---

## 2026-11-28 – Dashboard home: logo / status section removed

**What we changed**
- Removed the middle section of the dashboard home (company logo, which showed a rocket when the logo did not load, plus the "All Systems Operational" and "Real-time Updates" labels), as requested. The module cards now follow the Action Center directly.

**Files**
- `frontend/app/dashboard/page.tsx`

---

## 2026-11-28 – Side menu: "Loans" group removed

**What we changed**
- Removed the "Loans" group (Overview, New Request, Requests) from the side menu, as requested. The pages still exist and can be reached from the Credit Hub.

**Files**
- `frontend/app/components/DashboardSidebar.tsx`

---

## 2026-11-28 – Savings & Deposits: clearer screens, fewer mistakes

**Problem**
- No clear daily flow. The hub had two back buttons, 4 action cards in a 3-column grid, and the 4 savings reports were not linked anywhere in the module.
- There was no way to find an account. The Accounts page showed only the first 15 accounts, and the hub list had no search.
- Wrong totals: the Accounts page loaded only 200 of 412 accounts. The hub and the Deposit page loaded at most 500.
- Search by NIC never worked (the account list API did not return the customer's NIC).
- Staff could register a customer who already exists (customers are shared with loans). The error only came after the whole form was filled. Also, the form kept the last customer number after saving.
- Deposit and withdrawal forms were side by side, money was posted with no check step, and the balance was shown only at the bottom.
- Opening the Deposit page from a link selected the account but left the search box empty.
- Dates used the UTC date (wrong between 00:00 and 05:30 Sri Lanka time). Transaction times were shown in UTC.
- "Apply Interest Now" credited interest to all accounts with one click, with no confirmation and no count of accounts credited.
- Settings had no explanations. "Interest Posting Frequency" is saved but not used by the system.

**What we changed**
- **Hub:** a 3-step guide (Find customer → Open account → Deposit/Withdraw), Savings Reports links, separate Savings and Investment totals, and an "All Accounts" list with search (account no, customer no, name, phone, NIC), type filter, paging and a **Deposit / Withdraw** button per row.
- **Customers (Step 1):** search is now above the form. A note explains that customers are shared. While the NIC is typed, the page warns if that NIC is already registered and offers **Open account for this customer**. Every row has an **Open Account** button, and after registering there is a button to open an account for the new customer. The customer number is cleared after saving.
- **Open Account (Step 2):** opened from a customer, the customer is already selected. The accounts list has search and paging (all accounts) and a **Deposit / Withdraw** button.
- **Deposit / Withdraw (Step 3):** the customer, account, balance and "can withdraw" amount show right after the account is picked. A Deposit / Withdrawal switch shows one form at a time. Every posting shows a summary (customer, account, amount, date, balance before and after) that must be confirmed. Future dates are blocked. Transaction types have coloured labels and times are local.
- **Settings:** a short explanation under each setting. A clear note that monthly interest uses the default rate per account type. A note that interest is posted monthly whatever "frequency" says. "Apply Interest Now" asks for confirmation (month, types, rates) and then shows how many accounts were credited or skipped.
- One shared loader for all accounts (`lib/savingsAccountsApi.ts`), so lists and totals are never cut off.
- Backend (read-only): the account list returns the customer's NIC, and the search also matches NIC.

**Files**
- `frontend/app/dashboard/savings-deposits/page.tsx`
- `frontend/app/dashboard/savings-deposits/customers/page.tsx`
- `frontend/app/dashboard/savings-deposits/accounts/page.tsx`
- `frontend/app/dashboard/savings-deposits/transactions/page.tsx`
- `frontend/app/dashboard/savings-deposits/settings/page.tsx`
- `frontend/lib/savingsAccountsApi.ts` (new)
- `backend/app/Http/Controllers/Api/SavingsAccountController.php` (NIC in list + search)

**Checked**
- Type check: 0 errors. The 6 savings pages load from the dev server without errors. The API returns all 412 accounts over 3 pages, with NIC. Cache cleared. No money logic and no data were changed.

**You need to do – owner decision (urgent)**
- The monthly interest job (`savings:apply-monthly-interest`, 23:55 every day, runs on the last day of the month) has **never run yet**: there are no interest records at all. It uses the **default rate per account type** (built-in: savings 4.5%, investment 12%), **not the rate saved on each account**. Investment accounts are saved at 18% / 24% / 30% (97 accounts, 55.4 million). The first run, on 2026-11-30 wherever the scheduler is installed, would credit about 553,785 LKR to investment balances at 12%.
- Please decide before then: (a) pause the job until the rules are confirmed, (b) use each account's own rate, or (c) keep the default rates. Also confirm whether investment interest should be added to the balance or paid out (2 accounts are "monthly payout").

---

## 2026-11-28 – HRM Employees page: "Network Error" when loading branches

**Problem**
- The Employees page showed "Console AxiosError: Network Error" for `GET /api/companies` (branch list).
- The backend did not fail: the server log shows the request was answered. The real cause was the page loading everything 2–3 times. The start-up code re-ran after it saved the login token, plus React's development double-run. So each visit sent about 21 requests instead of 7.
- The local backend (`php artisan serve` on Windows) answers one request at a time, so the extra requests queued up. The browser cut off a waiting request (also when the dev server reloaded the page), and that showed as "Network Error". When it happened, the branch list stayed empty.

**What we changed**
- The page loads its data only once per visit.

**Files**
- `frontend/app/dashboard/hrm/employees/page.tsx`

**You need to do**
- Refresh the Employees page (Ctrl+F5). If "Network Error" still appears, check that `php artisan serve` is still running.

---

## 2026-11-28 – All sub-pages use full width

**Problem**
- Almost every page (finance, microfinance, mortgages, HRM, accounting, reports, savings, wallet, assistant and others) was limited to a fixed width (`max-w-5xl` to `max-w-7xl`, or 1400 / 1500 px). This left empty space on the left and right of wide screens.

**What we changed**
- Page containers on 96 pages (123 places, including top bars) now use the full width next to the side menu. Side padding is unchanged.
- Pop-up windows keep their size (for example the microfinance customer profile / register pop-ups, the loan details pop-up, and all approval pop-ups), so forms stay easy to read.

**Files**
- 96 page files under `frontend/app/dashboard/` and `frontend/app/components/accounting/AccountingReportShell.tsx` (width class changed to `max-w-none`; no other change)

**Checked**
- Type check: 0 errors. Only the 3 pop-up windows still have a width cap. 12 pages from different modules loaded from the dev server without errors.

---

## 2026-11-28 – Dashboard home uses full width

**Problem**
- The dashboard home (top bar, Action Center, module cards, settings) was limited to a fixed width (`max-w-7xl`). This left big empty space on the left and right of wide screens.

**What we changed**
- The top bar and main content now use the full width next to the side menu (container-fluid), with the same small side padding as before. Pop-up windows keep their normal size.

**Files**
- `frontend/app/dashboard/page.tsx`

---

## 2026-11-28 – Side menu (sidebar) for the whole app

**Problem**
- There was no main menu. To move between modules, staff had to go back to the dashboard and open each module's hub page.

**What we changed**
- New side menu on every dashboard page.
  - **Desktop (large screens):** fixed on the left. A "Collapse" button turns it into an icon-only strip, and the choice is remembered in the browser.
  - **Phone / tablet:** a round menu button at the bottom-left opens the menu as a slide-in panel. It closes after you pick a page.
- Menu groups: Dashboard, Credit Hub, Microfinance, Finance / Leasing, Mortgages, Loans, Office Collections, Savings & Deposits, HRM, Branches, My Wallet, Accounting, Reports, Action Center, AI Assistant, Company Settings (54 links, all checked to exist).
- The current page is highlighted, and its group opens by itself.
- A "Find a page..." box filters the menu.
- The user's name, role and a Logout button are at the bottom.
- A module the user has hidden on the dashboard is also hidden in the menu (same rule that already blocks those pages).
- The menu is hidden when printing, and page pop-ups still appear above it.

**Files**
- `frontend/app/components/DashboardSidebar.tsx` (new)
- `frontend/app/dashboard/layout.tsx`

**Checked**
- Type check and lint: 0 errors. 4 pages loaded from the running dev server without compile errors. Not checked by screenshot (no browser tool here). Please look at it on a PC and a phone.

---

## 2026-11-28 – Finance Collections page: misleading screens fixed

**Problem**
- The "last payment" summary (interest / capital / new arrears) was cleared straight after posting, so it never showed.
- The Penalty column was calculated on the page only. Finance payments never charge a penalty, so the figure was never collected.
- No "Settled" filter or count. The 6 settled loans could only be found under "All".
- "Due Date Count" and "Collection Health" looked only at the next due date. The due date moves with each payment, so 12 active leasing loans that owe arrears showed "On Time" or "Xd left".
- Speed Draft: "Due Draft Value" always showed 0, and Arrears always showed 0 (Speed Draft has no arrears).
- If loading failed, the page showed "No collection records found" with no error. A refresh failure after posting was reported as "Failed to post collection".
- The list loaded at most 1,000 loans in one request.

**What we changed**
- Reloading after a payment keeps the summary on screen.
- Penalty shows the value stored on the loan by the server (no page-side calculation).
- Added the "Settled" filter option and a "Settled" count card.
- Arrears come first: a loan that owes arrears shows "In arrears <amount>" in the table and "In Arrears" in Collection Health. Day counts use the Sri Lanka business date.
- Speed Draft: the capital-due line is hidden, the due amount is labelled "Interest Due (this month)", and Arrears shows "n/a" with an explanation.
- A load failure shows a red message with a Retry button. A refresh failure no longer looks like a failed payment.
- The list loads every page (200 per request) until all loans are loaded.

**Files**
- `frontend/app/dashboard/finance/collections/page.tsx`

**Checked**
- Frontend type check: 0 errors. Day-count logic tested with a real due date from the API, including on a PC set to another time zone.

---

## 2026-11-28 – Finance Collections page: receipt, payment date, payment checks, delete permission

**Problem**
- The receipt showed the old next due date (from the loan before the payment was posted).
- "Arrears (before)" on the receipt left out installments that fell due since the last payment. Example: #42 printed 0 but really owed 24,350.
- The default payment date used `toISOString()`, so between 00:00 and 05:30 Sri Lanka time it was yesterday.
- Any user could delete a payment.
- The payment form showed for settled, rejected and pending loans.
- 0 could be entered, and an amount above the balance was saved as a refund with no warning.

**What we changed**
- The server now returns `arrears_before` and `next_due_date` with each payment (also saved in the payment's meta as `arrears_before_payment`). The receipt uses them.
- Payment date uses the Sri Lanka business date. The date picker cannot go past today, and the page also checks for a future date.
- Payment delete: only roles that may change loan terms (Super Admin, finance manager, loan approver, branch manager, privileged approvers) can delete. The server returns 403 for others, and the Delete button is hidden for them. Today this means users 1 and 2 (Super Admin), 8 (Recovery Manager) and 12 (Administration Clerk).
- The payment form is replaced by a message when the loan is not active or is already fully paid.
- Amount must be above 0. For leasing, an amount above the balance asks for confirmation, showing how much becomes a refund.

**Files**
- `backend/app/Http/Controllers/Api/FinanceController.php`
- `frontend/app/dashboard/finance/collections/page.tsx`

**Checked**
- PHP lint and frontend type check passed (0 errors).
- Tested in a rolled-back transaction: #42 payment of 24,350 returns arrears_before 24,350, new arrears 0, next due 2026-12-28. Cashier delete → 403 and the row stays. Admin delete → soft-deleted.
- Business date at 00:10 Sri Lanka time = today (old code gave yesterday).

---

## 2026-11-28 – Finance (leasing) fixes: arrears, payment split, edit lock, soft delete

**Problem**
- Arrears on leasing loans grew every time someone opened the finance list or a loan. The same overdue installment was added again each time. Example: loan #42 had 5,040,450 arrears on a 584,400 contract (one installment added 207 times). 6 loans were badly wrong (#41, #42, #49, #54, #56, #63), and arrears were never capped at the balance.
- When a payment was posted, an installment that was already overdue could be lost from arrears (example: #47 is really 175 short on its 2026-11-20 payment).
- Fixed-rate leasing payments were split like reducing loans. Late payments went almost all to interest. Loan #41 paid the full contract (584,400) but stayed "active" with 224,803 capital showing as unpaid.
- Editing a loan with payments could move the due date back to installment 1, and saved the arrears/penalty typed on screen.
- The schedule builder on the issue page moved every installment date one day earlier (Sri Lanka time zone, `toISOString()`).
- A new loan could be created directly as "active" (skipping approval). The installment amount typed in the form was trusted.
- Payments: no future-date check, amount 0 allowed, payments allowed on settled or pending loans.
- Deleting a payment or a loan removed it from the database for ever.

**What we changed**
- Arrears are now worked out from the payment history each time (last payment's arrears + installments due since then). Opening a page many times gives the same number. Arrears are never more than the balance. After the end date, the whole balance is overdue.
- Payment posting starts from the due date that was open after the last payment, so no overdue installment is lost.
- Fixed-rate leasing split = same rule as microfinance: interest = fixed interest per installment ((contract − financed) ÷ installments, for example 11,850), the rest is capital, and capital is capped at what is left. One shared function is used for new payments and for rebuilding history.
- Fixed-rate loans are settled when the full contract is collected (balance 0).
- Once a loan has a payment, money terms are locked (amount, down payment, rate, tenure, frequency, installment, start date, due date, schedule, product). Other details can still be edited. Arrears and penalty from the form are ignored.
- Manual schedules: every row needs a date and an amount, no date before the start date, and the total must be at least the financed amount.
- New loans always start as "pending approval". The server formula decides the installment, unless a full manual schedule is given.
- Payments: no future date (Sri Lanka business date), minimum 0.01, active loans only, no payment on a fully paid loan.
- Payments and loans are soft-deleted (`deleted_at`). After a payment is deleted, the loan is rebuilt and brought up to today.
- Capital per installment uses the number of installments (correct for weekly / daily).
- Issue page: dates use the local date, and month steps match the server (31 Jan → 28 Feb). The arrears box is read-only.
- New repair command `php artisan finance:repair-ledger` (dry run by default, `--apply` to save). It rebuilds leasing loans (not Speed Draft) from payment history.

**Files**
- `backend/app/Http/Controllers/Api/FinanceController.php`
- `backend/app/Services/SpeedDraftCalculator.php`
- `backend/app/Models/Finance.php`, `backend/app/Models/FinanceCollection.php`
- `backend/app/Console/Commands/RepairFinanceLedger.php` (new)
- `backend/database/migrations/2026_11_27_120000_add_soft_deletes_to_finance_tables.php` (new, already run)
- `frontend/app/dashboard/finance/issue/page.tsx`

**Backup**
- `backend/storage/app/backups/finance_ledger_repair_20261127_235912.sql` (taken before the migration)
- `backend/storage/app/backups/finance_ledger_before_apply_20261128_000333.sql` (taken just before `--apply`)

**Done on this database**
- Migration run. Repair run as a dry run, then `--apply`: 16 of 19 leasing loans changed. A second run changed nothing. Cache cleared.
- Arrears now: #41 0 (settled), #42 24,350, #49 26,238.33, #54 7,984.17, #56 13,798.33, #63 14,258.33, #53 5,390 (end date passed), #47 175.
- Checks: 0 arrears above balance, 0 fully paid loans still active, 0 payments where interest + capital + refund ≠ amount paid, 0 loans with capital above financed, 0 future payments.
- Tested in a rolled-back transaction: payment split (24,350 → 11,850 interest + 12,500 capital), future date blocked, settled loan blocked, money-term edit blocked, other edits allowed, payment delete keeps the row (`deleted_at`).

**You need to do**
- Going live: back up, deploy, run `php artisan migrate`, then `php artisan finance:repair-ledger` (dry run), check the result, then `php artisan finance:repair-ledger --apply`, then `php artisan cache:clear`.

---

## 2026-11-27 – New database backup imported: all data fixes applied again + Active Loans Excel

**What happened**
- A new database backup (newer data from the live server) was imported at about 22:21 Sri Lanka time. It did not have today's data fixes, and it had no `cache` table.

**What we did**
1. Took a full backup of the imported database: `backend/storage/app/backups/new_db_before_fixes_20261127_231809.sql`
2. Created the `cache` table again.
3. Added the L0056 correction to the repair command (it was done by hand before), so the command now covers every data fix.
4. Ran `php artisan microfinance:repair-loan-data` (dry run, then `--apply`):
   - 9 loans corrected (L0056, L0009, L0038, L0040, L0013, L0024, L0002, L0063, L0059) and their payments re-split
   - 103 payment rows: over-recorded penalty removed (1,557,750.05)
   - Payment of L0058 dated 2027-09-08 → 2026-09-08
   - 15 fully paid loans marked paid off
   - Loan balance and arrears reconciled on 235 loans
   - 7 duplicate loan codes renumbered. **Note:** with the new data the two DL-002 codes became **RL-TDM-DL-002-L0101** (was L0061) and **RL-TDM-DL-002-L0102** (was L0062), because L0099 and L0100 are now used by new loans. The other five are the same as before (L0082–L0086).
5. Night arrears job: nothing to add today.

**Checked:** 0 bad payment rows, 0 future dates, 0 duplicate codes, 0 fully paid loans still active, 0 arrears above amount owed. Second repair run changes nothing. L0056 = 36,000 / 600.

**Active Loans Excel**
- File: `backend/storage/app/exports/Active_Loans_2026-11-27.xlsx`
- 3 sheets: Microfinance (148 loans), Finance (64), Mortgage (4).
- Columns: Loan Ref, Customer No, Customer Name, Loan Amount, Refundable Amount, Paid Total, Balance (+ total row).

| Sheet | Loan Amount | Refundable | Paid Total | Balance |
|---|---|---|---|---|
| Microfinance | 13,292,943.00 | 18,336,519.40 | 5,293,290.00 | 13,043,229.40 |
| Finance | 8,410,580.00 | 12,122,201.19 | 5,283,280.00 | 7,975,172.50 |
| Mortgage | 855,280.00 | 1,550,681.20 | 493,250.00 | 1,057,431.20 |

**You need to do**
- When you import a new database again, run the repair command again (dry run first, then `--apply`), then `php artisan cache:clear`.
- The Excel file has customer names – share it only with staff who need it.

---

## 2026-11-27 – Outstanding Customers report fixed

**Problem**
1. The "Outstanding Customers" report used the same code as the "Not Paid Customers" report. That code hides everyone who paid **today**. So on a collection day, 70–78 customers disappeared from the Outstanding report even though they still owe money, and the total was too low.
2. On 10 loans the arrears were higher than what the customer still owes (too high by 21,006.46 in total; DL-L0002 alone by 17,966.67). These were saved before the night job's limit was corrected.
3. The report's "today" used the UTC date (wrong before 5:30 am Sri Lanka time).

**What we changed**
- Outstanding Customers now has its own function: it shows **every** customer who still owes, paid today or not.
- Not Paid Customers is unchanged: it still hides customers who paid today.
- In both reports, arrears are never shown higher than the amount owed.
- "Today" uses the Sri Lanka date.
- Data: arrears of the 10 loans reduced to the amount each customer owes (repair command; also runs on the live server).

| Loan | Arrears before | Arrears after |
|---|---|---|
| DL-L0002 | 22,166.67 | 4,200.00 |
| RL-TDM-DL-001-L0029 | 28,841.67 | 27,300.00 |
| DL-L0007 | 14,250.00 | 13,500.00 |
| RL-TDM-DL-001-L0015 | 70,617.52 | 70,000.00 |
| RL-TDM-DL-001-L0013 | 7,090.30 | 7,000.00 |
| RL-TDM-DL-001-L0052 | 3,390.00 | 3,350.00 |
| 4 others | rounding (0.02–0.20) | fixed |

**Checked**
- Report today: 147 accounts, outstanding 13,078,181.40 (matches dashboard), arrears 4,347,772.93, no row with arrears above amount owed.
- Test with a payment dated today (rolled back): Outstanding report still lists the customer; Not Paid report hides them.

**Files**
- `backend/app/Http/Controllers/Api/AccountingReportsController.php`
- `backend/routes/api.php`
- `backend/app/Console/Commands/RepairMicrofinanceLoanData.php`

**Backup**
- `backend/storage/app/backups/pre_outstanding_report_fix_20261127_220505.sql`

---

## 2026-11-27 – Microfinance dashboard "Summary Report" values fixed

**Problem**
- **Total Outstanding Amount** was too high (13,348,647.27):
  - It counted paid-off loans (`released`) – 5 settled / written-off loans added 67,000.
  - It used "the bigger of loan balance or amount owed". On 17 loans part of the payments went to penalties, so loan balance (capital) was bigger than what the customer really owes (+203,465.87).
- **Imagine Profit** (6,734,700.40) included interest of 85 loans that are already paid off (1,700,692.00).
- Pending payments and default rate also counted paid-off loans, and ignored penalties paid.
- The accounting "pending" and "outstanding" reports used the same wrong formula.

**What we changed**
- Dashboard: "active loans" = `approved` only. Paid-off loans are no longer counted.
- Outstanding = refundable − everything paid (same rule as the rest of the system).
- Imagine Profit = total interest of active loans (refundable − loan amount).
- Accounting pending/outstanding reports: same formula; paid-off loans count as 0.

**New values (today)**
| Card | Before | After |
|---|---|---|
| Total Outstanding Amount | 13,348,647.27 | **13,078,181.40** |
| Imagine Profit | 6,734,700.40 | **5,034,008.40** |
| Today Collection, Asset Value, Month Collection, Today Profit, Month Profit | – | no change (already correct) |

**Files**
- `frontend/app/dashboard/microfinance/page.tsx`
- `backend/app/Http/Controllers/Api/AccountingReportsController.php`

**You need to do**
- Nothing. If the dashboard first shows old numbers, wait for "Live Snapshot" to finish loading (the page shows saved numbers first).
- If you want Imagine Profit to show only interest **still to collect** (3,917,607.84 today), tell me.

---

## 2026-11-27 – Microfinance collections page: calculations and logic fixed

**Problems found**
1. 13 loans were fully paid (customer paid the full contract amount) but stayed "active" with capital owed, and the system refused any new payment. Cause: penalties were taken from payments first, so capital never reached the loan amount.
2. Some payments saved a penalty **bigger than the payment** (example: 10,000 paid, 34,144.45 penalty). Total over-recorded penalty: **1,557,750.05** in 103 payment rows (mostly old payments back-entered on 15–16 Oct).
3. The "Today" list hid overdue customers (84 daily loans).
4. Green "paid" / red "pending" row colours never showed "paid".
5. "Grace ends" and "Arrears from" dates showed 1 day early.
6. Between midnight and 5:30 am the page used yesterday's date (UTC time).
7. A payment could be saved with a future date. One payment of RL-TDM-DL-002-L0058 was saved as 2027-09-08.
8. Bulk collection said "3 failed" but not which customers.
9. Penalty shown in the list was calculated differently from the penalty actually charged.
10. Penalty preview in the payment popup ignored the penalty base (arrears / loan amount) and showed weekly penalties 7 times too high.
11. Night job could add arrears to loans that cannot take any more payment.

**Decision (by the engineer, no customer balance changes)**
- What a customer owes = **refundable − everything paid** (penalties included). This is what the screens already showed, so no customer's amount owed changed.
- A loan is finished when the full contract amount is paid **or** capital is fully paid.

**What we changed**
- Payment saving: penalty can never be more than the payment; loan becomes paid off when the full contract amount is received; future dates are rejected (uses Sri Lanka date).
- A collector's first wallet is created safely even if two payments arrive at the same time. (Wallet balance updates were already safe.)
- Night job: arrears capped at what the customer still owes; runs at 00:10 **Sri Lanka time** and uses the Sri Lanka date.
- List penalty preview now uses the same method as the real charge.
- Collections page:
  - Today / date lists now include overdue loans and loans already paid that day.
  - Paid (green) = paid on that date. Pending (red) = due on or before that date and not paid.
  - Expected amount for a date = the installment, or the arrears if more is overdue.
  - All dates use the local (Sri Lanka) date, not UTC.
  - Bulk collection lists every customer whose payment was NOT saved, with the reason.
  - Penalty preview uses the penalty base and weekly schemes like the server, and never shows more than the amount paid.
- New setting `business_timezone` (default `Asia/Colombo`) in `backend/config/app.php`.

**Data corrected** (repair command, backup taken first)
- 103 payment rows: penalty reduced to what was really taken (1,557,750.05 removed). Amounts paid did not change.
- Payment of RL-TDM-DL-002-L0058 dated 2027-09-08 → **2026-09-08** (year typo).
- 13 fully paid loans marked paid off (balance 0, arrears 0): L0011, L0004, L0009, L0010, L0027, L0032, L0033, L0036, L0040, L0042, L0055, DL-L0012, DL-L0013.

**Checked**
- Payment test (rolled back, no data changed): future date rejected, normal payment reduces balance, final payment closes the loan, every payment row adds up.
- After repair: 0 payment rows that don't add up, 0 future-dated payments, 0 fully paid loans still active. Second repair run changes nothing.

**Files**
- `backend/app/Http/Controllers/Api/Microfinance/LoanCollectionController.php`
- `backend/app/Http/Controllers/Api/Microfinance/LoanRequestController.php`
- `backend/app/Console/Commands/RecalculateMicrofinanceArrears.php`
- `backend/app/Console/Commands/RepairMicrofinanceLoanData.php`
- `backend/config/app.php`, `backend/routes/console.php`
- `frontend/app/dashboard/microfinance/collections/page.tsx`

**Backup**
- `backend/storage/app/backups/pre_collection_fix_20261127_213155.sql`

**You need to do**
- Tell your accountant: penalty income in reports goes down by 1,557,750.05 (it was never really received).
- **Before turning penalties on** (all loans use the 0% rule today): the penalty design needs review. Late days are counted from the current due date, which moves forward every night, so penalties would almost never be charged.
- On the live server, run the repair command again (dry run first, then `--apply`).

---

## 2026-11-27 – Night arrears job: last installments now counted

**Problem**
- The night job stopped at the loan end date. Installments due in the last days before the end date were never added to arrears.
- A holiday moves a due date forward, but the loan end date does not move. So a daily loan with holidays had fewer due dates before its end date than its number of installments (example: L0056 has 60 installments, but only 54 dates before its end date). The missing installments were never added to arrears.
- Result: 26 active loans were missing **169,063.68** of arrears.

**What we changed**
- The night job now counts **installments**, not days. Every installment of the loan falls due once. If holidays push the dates forward, the loan's schedule simply runs past its end date.
- Safety rule: arrears can never be more than what is still left on the contract (refundable minus capital and interest already paid).
- Existing arrears are kept. The job only adds new installments when they fall due.

**Decisions recorded**
- **Holidays:** a day in the holiday list is a closed day. Every other day (including Sunday) is a working day. To close on a Sunday, add it to the holiday list.
- **RL-TDM-DL-001-L0026 (short 2,000) and RL-TDM-DL-002-L0056 (short 10,000):** owner decided to give up these amounts. The loans stay as paid off. No change.

**Files**
- `backend/app/Console/Commands/RecalculateMicrofinanceArrears.php`

**You need to do**
- Nothing extra. When the scheduler runs tonight (00:10), these 26 loans get their missing arrears (169,063.68).
- If you want it now, run: `php artisan microfinance:recalculate-arrears`

---

## 2026-11-27 – "Requested Loan List Preview" table removed from Loan Request page

**Problem**
The Loan Request page showed a "Requested Loan List Preview" table that is not needed there.

**What we changed**
- Removed the table (and its "Open Approvals" button) from the Loan Request page.
- Loans can still be viewed and edited on the **Loan Approvals** page.
- The edit popup code is still in the file but not used, so the table can be brought back easily if needed.

**Files**
- `frontend/app/dashboard/microfinance/loans/request/page.tsx`

---

## 2026-11-27 – Base prompt for AI agents added

**Problem**
AI agents had no written rules for this project. They could change live money data in an unsafe way, or not know business rules (for example: `released` means "paid off").

**What we changed**
- Added `baseprompt.md` in the project root. It has:
  - golden safety rules (backup first, dry run first, ask before money decisions, never delete records)
  - business rules (loan status meaning, loan formula, payment split, balances, dates, loan codes)
  - how to work, how to verify, and the going-live checklist
  - the rule to always update this file
- Added `CLAUDE.md` in the project root. Claude Code reads this file automatically, and it loads `baseprompt.md`.

**Files**
- `baseprompt.md` (new)
- `CLAUDE.md` (new)

**You need to do**
- Read `baseprompt.md` once and tell me if any rule is wrong.
- If you use another AI tool, tell it to read `baseprompt.md` first.
- When the business rules change, update `baseprompt.md` too.

---

## 2026-11-27 – Night arrears job fixed

**Problem**
- The night job that adds arrears (runs at 00:10) never ran by itself. Nothing on this computer starts Laravel's scheduler.
- When it did run, it saved all 160 active loans every time, even when nothing changed (date comparison bug).
- It did not skip holidays or use the center meeting day. The payment screen does. So the two could give different due dates.
- It overwrote the "next payment date" every night, even when a customer had paid ahead.

**What we changed**
- New shared calendar code. The payment screen and the night job now use the same code for due dates, holidays and meeting days.
- The night job now:
  - compares dates correctly (it saves a loan only when something really changes)
  - works only on active loans (`approved`), not paid-off loans
  - keeps the later "next payment date" if the customer paid ahead
  - writes a short report to `backend/storage/logs/microfinance-arrears.log` after every run
- Added a small Windows script to start the scheduler without opening a window.

**Files**
- `backend/app/Services/Microfinance/LoanScheduleCalendar.php` (new)
- `backend/app/Console/Commands/RecalculateMicrofinanceArrears.php`
- `backend/app/Http/Controllers/Api/Microfinance/LoanCollectionController.php`
- `backend/routes/console.php`
- `backend/scripts/windows/run-scheduler.bat` (new)
- `backend/scripts/windows/run-scheduler-hidden.vbs` (new)

**You need to do**
1. Open **PowerShell as Administrator** and run this one time:
   ```
   schtasks /create /tn "MicroCredit Laravel Scheduler" /sc minute /mo 1 /ru SYSTEM /tr "C:\xampp\htdocs\microcreditv4\backend\scripts\windows\run-scheduler.bat" /f
   ```
2. Next morning, open `backend/storage/logs/microfinance-arrears.log` and check that the job ran.
3. Know that after this is turned on:
   - About 86 overdue daily loans will get one installment added to arrears on the first night. This is correct.
   - The savings month-end interest job will also start running (on the last day of each month). It will not add interest twice for the same month.

---

## 2026-11-27 – Loan data repaired before go-live

**Problem**
An audit of all 236 microfinance loans found these problems:
1. **8 loans had wrong amounts.**
   - L0009, L0038, L0040: refundable and installment were calculated with a 26-day month instead of 30.
   - L0013, L0024, L0002: the loan amount field was wrong. The charges and payments show the real amount.
   - L0063, L0059: the interest rate was saved as 8.67% instead of 10%.
2. **Loan balance was not going down.** Posting a payment did not reduce `loan_balance`. Reports showed about **1.2 million** more outstanding than the real amount.
3. **Paid-off loans still had arrears.** The night job kept adding arrears to finished loans (about **963,000** of wrong arrears).
4. **7 loan codes were used twice** (two different customers had the same code).

**What we changed – code (so it does not happen again)**
- The server now calculates refundable and installment itself. It does not trust the numbers sent from the form.
- Every payment now reduces the loan balance. When a loan is fully paid, balance and arrears become 0.
- The night job no longer touches paid-off loans.
- New loan codes now use "highest number used + 1", not "number of loans + 1". At approval the system checks again that the code is free.

**What we changed – data**
- Corrected the 8 loans:
  - L0009, L0038, L0040: refundable and installment fixed
  - L0013 → loan amount 30,000
  - L0024 → loan amount 20,000
  - L0002 → loan amount 100,000
  - L0063, L0059 → interest rate 10%
- Re-split payments into capital and interest for these loans.
- Fixed loan balance on 230 loans and removed wrong arrears from paid-off loans.
- Gave new codes to 7 duplicate loans. The older loan kept the old code:

| Old code | New code |
|---|---|
| RL-TDM-DL-001-L0053 | RL-TDM-DL-001-L0082 |
| RL-TDM-DL-001-L0058 | RL-TDM-DL-001-L0083 |
| RL-TDM-DL-001-L0064 | RL-TDM-DL-001-L0084 |
| RL-TDM-DL-001-L0065 | RL-TDM-DL-001-L0085 |
| RL-TDM-DL-001-L0066 | RL-TDM-DL-001-L0086 |
| RL-TDM-DL-002-L0061 | RL-TDM-DL-002-L0099 |
| RL-TDM-DL-002-L0062 | RL-TDM-DL-002-L0100 |

**Files**
- `backend/app/Console/Commands/RepairMicrofinanceLoanData.php` (new repair command)
- `backend/app/Http/Controllers/Api/Microfinance/LoanRequestController.php`
- `backend/app/Http/Controllers/Api/Microfinance/LoanCollectionController.php`
- `backend/app/Console/Commands/RecalculateMicrofinanceArrears.php`

**Backup taken before the repair**
- `backend/storage/app/backups/pre_live_fix_20261127_200226.sql`

**You need to do**
1. **L0040** – the customer paid **1,538.46** more than they owed. Decide: refund it, or keep it as credit.
2. Tell your accountant: interest income reports for Sep–Nov will change a little for the corrected loans.
3. If any letters or documents were printed with the old loan codes above, update them.
4. On the live server, run these in order:
   1. Back up the live database.
   2. Deploy the code.
   3. `php artisan migrate`
   4. `php artisan microfinance:repair-loan-data` (only shows what will change)
   5. `php artisan microfinance:repair-loan-data --apply` (saves the changes)
   6. `php artisan cache:clear`

   It is safe to run the repair again; a second run changes nothing.

---

## 2026-11-27 – Loan L0056 corrected

**Problem**
Loan RL-TDM-DL-001-L0056 showed refundable **36,923.08** and installment **615.38**. Correct values are **36,000.00** and **600.00** (30,000 at 10% flat for 60 days, 30-day month). The customer was always paying 600 a day.

**What we changed**
| Field | Before | After |
|---|---|---|
| Refundable | 36,923.08 | 36,000.00 |
| Installment | 615.38 | 600.00 |
| Loan balance | 23,000.00 | 1,000.00 |
| Arrears | -1,200.00 | 1,200.00 (2 installments still owed) |

- 43 payments were re-split to 500 capital + 100 interest (same as the first payments).

**Note**
Interest income for this loan goes down by 661.34 and capital goes up by the same amount.

---

## 2026-11-27 – Loan product shown in loan details

**Problem**
Loans did not save which loan product was used, so the details screen could not show it.

**What we changed**
- New column `mf_loan_product_id` on loans. New loans save the product.
- Old loans were linked to a product only when exactly one product matched (172 loans → TD Daily Flex, and others). 18 loans matched more than one product, so they were left empty.
- The "Loan and Customer Full Details" popup now has a **Selected Loan Product** card: interest, terms, refund type, grace days, loan range and charge percentages.

**Files**
- `backend/database/migrations/2026_11_27_100000_add_mf_loan_product_id_to_mf_loan_requests_table.php` (new)
- `backend/app/Models/MicrofinanceLoanRequest.php`
- `backend/app/Http/Controllers/Api/Microfinance/LoanRequestController.php`
- `frontend/app/dashboard/microfinance/loans/released/page.tsx`

**Note**
The card shows the product's current settings. If someone edits the product later, old loans will show the new settings.

---

## 2026-11-27 – Pagination on the loan table (Microfinance Settings)

**What we changed**
- The loan table (Put on Hold / Close Loan) now shows 10 rows per page.
- You can choose 10, 25, 50 or 100 rows per page.
- Search and filters still work on all loans. Changing a filter goes back to page 1.

**Files**
- `frontend/app/dashboard/microfinance/settings/page.tsx`

---

## 2026-11-26 – Finance collections screen

**Problem**
- Finance #48 showed no collection history and Total Paid 0.00.
- The Balance column in the history table was wrong (payments were taken away twice).

**What we found**
- Finance #48 really has no payments in the system. It was entered on 2026-10-02 with a start date of 2025-07-08, and old payments were never posted. The same is true for #51, #52 and #55.

**What we changed**
- Fixed the Balance column and receipts. They now start from the full contract amount.
- Overpayment refunds are no longer counted as paid toward the loan.
- Renamed labels to make them clear: "Contract Total (Opening)" and "Total Payable (Refund)".
- Added a **Total Paid** column to the Collection Accounts table.

**Files**
- `frontend/app/dashboard/finance/collections/page.tsx`

**You need to do**
- If you have old payment records for finance #48, #51, #52 and #55, post them with their real payment dates (oldest first).

---

## 2026-11-26 – Login error fixed (cache table missing)

**Problem**
Login failed with: `Table 'microfinanceprov4.cache' doesn't exist`. The database was restored from a backup that did not include the `cache` table. Login needs the cache to count login attempts.

**What we changed**
- Created the missing `cache` table again.
- Added a "failover" cache: it uses the database first, and if that fails it uses files. A missing table can no longer stop login.

**Files**
- `backend/config/cache.php`
- `backend/.env` → `CACHE_STORE=failover`

**You need to do**
- On the live server, set `CACHE_STORE=failover` in `.env`.
