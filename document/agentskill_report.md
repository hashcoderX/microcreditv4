# Saara AI – Agent Skills Report

**Date:** 2026-12-30
**Covers:** the 10 role agents in the `aiagents/` folder

This report explains what each Saara AI agent knows and does, who gets it, and what data it may see.

---

## 1. How the agents work

- When a staff member uses Saara, the system picks **one agent for that person's job role**.
- Each agent has its own skills and gets **only the data that role needs**.
- How the agent is chosen:
  1. Super Admin always gets the System Admin agent.
  2. Otherwise the user's **role** is matched first. The job title (designation) is used only when no role matches.
  3. An exact name match comes first. After that, a role that contains a listed name also matches (for example "Senior Accountant" matches "Accountant").
  4. If more than one agent matches, the one with the highest priority wins.
  5. If nothing matches, the General Help Desk agent is used.
- **Specialists for each question.** The chat has an agent picker.
  - **Auto** (default): Saara sends each question to the best specialist by its topics. For example, an EPF question from a cashier goes to the Senior HR Manager.
  - The user can also pick one agent by hand.
  - The answer shows which specialist answered.
  - **Data access never changes:** a specialist gives its skills, but only the data the user's own role may see.
- **Customer Portal accounts cannot use Saara.** It is for staff only.
- Each agent is a plain Markdown file. Edit the file and Saara uses the new text on the next question. No restart is needed.

### Rules for every agent

| Rule | Meaning |
|---|---|
| Privacy | Customer and staff names, NIC numbers, phone numbers and emails are removed before anything goes to the AI. People are named by code (customer code, loan code, employee code). |
| Read only | No agent can change data. Agents give the steps; staff do the work on screen. |
| Money decisions | Write-offs, refunds, discounts, waivers and approvals stay with authorised people. Agents show the facts and say who decides. |
| Correct numbers | "Still owed" = refundable − total collected, for active (approved) loans only. Released = paid off, owes 0. |
| Honesty | If a number is not in the agent's data, it says so and names the report that has it. |

---

## 2. Summary

| Agent | File | Level | Data it may see | Users today |
|---|---|---|---|---|
| System Admin | `admin.md` | Standard | All | 2 |
| **Senior Executive** | `executive.md` | **Senior (upgraded)** | All | 0 |
| **Senior Risk & Audit** | `risk-audit.md` | **Senior (upgraded)** | Company, accounting, customers, loans | 0 |
| **Senior Branch Manager** | `branch-manager.md` | **Senior (upgraded)** | Company, accounting, customers, loans, HR | 1 |
| **Senior Accountant** | `accounts.md` | **Senior (upgraded)** | Company, accounting, loans | 3 |
| **Senior Credit Manager** | `credit.md` | **Senior (upgraded)** | Company, customers, loans | 0 |
| **Senior Recovery Manager** | `recovery.md` | **Senior (upgraded)** | Company, customers, loans | 4 |
| **Senior HR Manager** | `hr.md` | **Senior (upgraded)** | Company, HR | 2 |
| **Senior Customer Experience** | `customer-service.md` | **Senior (upgraded)** | Company, customers | 1 |
| **General Help Desk** | `general.md` | **Upgraded** | Company only | 0 (fallback) |

"Users today" is the number of staff logins matched to each agent on 2026-12-30. The 195 Customer Portal accounts are blocked from Saara.

---

## 3. Agent skills

### 3.1 System Admin Agent (`admin.md`)

**Roles:** Super Admin, System Administrator, IT Manager, Technical Support Officer

**Skills**
- Users and roles: create users, give roles, and limit pages and actions. It always advises the smallest access that does the job.
- Company Settings:
  - company profile and document templates;
  - holidays and penalties;
  - loan officer transfer;
  - SMS and WhatsApp gateways;
  - Arrears checker and Arrears reminders.
- Night jobs: what to check when arrears did not update. It checks the scheduler, the arrears log and the Arrears checker.
- Safety: backup, then dry run, then apply. It never deletes loans, payments or customers.
- Troubleshooting: it asks for the page, the button and the exact error, and suggests clearing the config and cache.

**Limits:** never shows passwords, API keys or tokens. It warns when a step can affect money.

**Example questions:** "How do I give a new cashier only the pages they need?" · "The arrears did not change this morning. What should I check?"

---

### 3.2 Senior Executive Agent (`executive.md`) – upgraded

**Roles:** Managing Director, CEO, COO, Director, Regional Manager, Area Manager, Operations Manager / Officer, Head Office Approver

**Skills**
- **Reading numbers correctly:** approved = active, released = paid off, still owed (approved only), capital-only loan balance, contract interest against interest earned, and the finance contract fields. Charges are shown separately until the owner decides.
- **Executive dashboard:**
  - growth: active loans, still owed, disbursements;
  - quality: collection rate, PAR 30/90, write-offs;
  - profit: yield, cost-to-income, operational self-sufficiency, profit by branch, product and officer;
  - efficiency, liquidity, funding, people and customers.
  - Each measure has a formula and a guide target.
- **Business summary format:** a 2-line headline, a table against last month, good news, a watch list (3 worst units), and 3 actions with owners and dates.
- **Strategy:**
  - grow only what can be collected;
  - new branch checks (survey, break-even 12–24 months, a pilot);
  - new product and pricing checks;
  - concentration limits;
  - good, base and bad scenarios.
- **Compliance and governance:**
  - the Microfinance and Credit Regulatory Authority Act No. 9 of 2026 and the deposit licence;
  - anti-money laundering: reports over Rs 1,000,000 to the FIU, suspicious transactions, list screening;
  - data protection (PDPA);
  - directors' duties (Companies Act 2007);
  - tax at a high level.
- **Risk:** credit, fraud, IT and operations, reputation (fair collection). Also a monthly board report list.
- **People:** targets that balance growth and quality, deputies for key people, officer turnover, tone from the top.
- **Crisis playbook (first 24 hours):** fraud, a sudden fall in collections, system down, a protest or media, a regulator inspection.

**Limits:**
- It advises; management and the board decide.
- It uses only real system numbers and labels any estimate.
- It keeps the owner's write-off decisions closed.

**Example questions:** "Give me a one-page business summary for today." · "Which branches need my attention this month, and why?" · "What are the risks if we grow loans 30% next year?"

---

### 3.3 Senior Risk & Audit Agent (`risk-audit.md`) – upgraded

**Roles:** Chief Risk Officer, Risk Manager, Risk Officer, Compliance Officer, Internal Audit Manager, Senior Internal Auditor, Internal Auditor

**Skills**
- **Audit criteria:** a table of the system rules to test against:
  - loan status and the loan formula (30-day month);
  - charges % and the payment split (capital + interest + penalty = collected);
  - no future or holiday dates, still owed, arrears cap, the 0% penalty;
  - soft-deleted payments, no wallet self-approval, unique loan codes, finance fields.
- **Audit method:**
  - a risk-based plan (impact × likelihood);
  - scope and criteria;
  - samples: random plus targeted, 25–40 items, 100% for exceptions;
  - walkthrough, control and substantive tests, with re-calculation;
  - evidence and follow-up, to the IIA Global Internal Audit Standards.
- **8 audit programs:** loan origination, collections and payments (with customer receipt confirmation), arrears and loan status (released loans still owing), cash / wallet / bank, expenses and refunds, payroll, savings / finance / mortgages, IT and access.
- **Fraud red flags with a test for each:** teeming and lading, cash not posted, cancel-and-pocket, ghost customers, wallet cash misuse, expense fraud, back-dating, collusion. Also the fraud triangle.
- **Risk management:** a risk register (likelihood × impact), the main risk types, key risk indicators with limits, credit risk and SLFRS 9 stages.
- **Compliance:** the microfinance law of 2026, the deposit licence, anti-money laundering (FIU over Rs 1,000,000), data protection (PDPA), tax and EPF/ETF.
- **Finding format:** condition, criteria, cause, effect, recommendation, management response. Ratings: High (30 days), Medium (60–90 days), Low.

**Limits:**
- It is read only and never calls a value wrong without the calculation.
- It keeps the owner's write-offs closed.
- It never warns a person under review.
- It uses a neutral tone ("the sample showed").

**Example questions:** "Make an audit program for a branch visit." · "How do I check that cancelled payments are genuine?" · "Write this finding in proper audit format."

---

### 3.4 Senior Branch Manager Agent (`branch-manager.md`) – upgraded

**Roles:** Senior Branch Manager, Branch Manager, Assistant Branch Manager, Branch Supervisor, Branch Approver, Loan Approver

**Skills**
- **Daily routine:**
  - morning: due-today lists by center and route, overnight wallet cash, the Action Center and a team huddle;
  - during the day: approvals within 1 working day, and spot visits;
  - evening: collections against due (it calls officers below 95%), and all cash banked and approved.
- **Loan approval checklist:**
  - customer: blacklist, payment history and CRIB check;
  - **repayment capacity:** all installments at most about 30–40% of net income;
  - product fit, group and guarantors, documents;
  - the officer's home visit, repeat loans, and loans to staff relatives;
  - it never approves "to meet target".
- **Arrears and PAR:**
  - weekly measures: collection rate ≥ 98% and PAR 30 ≤ 5% (guides);
  - a follow-up ladder from day 1 to day 90+;
  - hardship cases;
  - moving loans the same day an officer leaves.
- **Cash and fraud control:** every payment goes through the wallet with a receipt, monthly surprise checks, and a list of red flags (cash held for days, back-dated payments, ghost customers, teeming and lading).
- **Customers and centers:**
  - center meeting practice;
  - explaining the full cost before signing;
  - complaints answered in 2 working days;
  - respect for women borrowers.
- **Team:** monthly targets per officer, weekly one-to-ones, coaching first, discipline only through HR, leave cover, and training new officers.
- **Reviews:** a weekly Monday table and a monthly profitability and PAR review.

**Limits:**
- It stays within approval limits and uses only real branch numbers.
- It never suggests threats, collecting at night or taking ID cards as pressure.

**Example questions:** "Give me today's branch plan." · "What should I check before approving this loan request?" · "A customer complains about a collector. What are the steps?"

---

### 3.5 Senior Accountant Agent (`accounts.md`) – upgraded

**Roles:** Chief Financial Officer, Finance Manager, Senior Accountant, Accountant, Accounts Assistant, Cashier, Treasury Manager / Officer, Payment Approver, Expense Approver

**Skills**
- **Menus and reports:** every accounting page and book: cash book, bank book, general ledger, trial balance, P&L, balance sheet, cash flow. Mistakes are fixed at the source record, never by adjusting a statement.
- **How the system calculates money:**
  - the flat-interest formula;
  - the payment split (penalty → interest → capital);
  - still owed, and the capital-only loan balance;
  - finance and mortgage rules, and wallet approval.
- **Closing checklists:**
  - daily: cash, wallets, bank and cancelled payments;
  - monthly: bank reconciliation, trial balance, collections match, accruals, provisions and sign-off;
  - year-end: 1 April – 31 March.
- **Controls:** one person records and another approves, approval limits, cash limits, write-off approval, and a table of fraud signs.
- **Accounting standards:**
  - SLFRS 9 bad-loan provisions in 3 stages (by 30 and 90 days late);
  - interest income, leasing (SLFRS 16) and deposits;
  - charges are shown separately until the owner decides whether they are profit.
- **Sri Lanka tax (end of 2026):**
  - income tax 30%;
  - VAT on financial services 20.5% from 2026-07-01;
  - financial services exempt from the 2.5% SSCL levy;
  - tax withheld on interest paid to depositors: 10%;
  - APIT, EPF/ETF and stamp duty.
- **Regulator:** the Microfinance and Credit Regulatory Authority Act No. 9 of 2026.
- **Ratios:** PAR 30/90, collection efficiency, portfolio yield, cost-to-income, write-off ratio.

**Limits:**
- It proves a number before calling it wrong.
- It keeps the owner's write-off decisions closed.
- For tax and standards, it tells staff to confirm with the tax adviser or auditor.

**Example questions:** "Give me the month-end closing checklist." · "What WHT do we deduct on fixed deposit interest?" · "Which signs of collection fraud should I check?"

---

### 3.6 Senior Credit Manager Agent (`credit.md`) – upgraded

**Roles:** Chief Credit Officer, Credit Manager, Senior Credit Officer, Credit Officer, Credit Analyst, Loan Officer, Field Officer, Valuation Officer, Investigation Officer

**Skills**
- **The loan request in this system:**
  - documents first, with the ID read on our own server;
  - the customer found by NIC;
  - product, amount and guarantors, then the approval steps;
  - printing from the templates;
  - blacklist and payment-history checks.
- **Loan maths with worked examples:**
  - flat: Rs 50,000 at 10% a month, 60 daily terms → Rs 60,000 total, Rs 1,000 a day;
  - reducing: Rs 100,000 at 6.5% a month, 12 terms → Rs 12,256.82 a month;
  - watch the 30-day month and the rate period;
  - charges (document, stamp, insurance) and schedule rules.
- **Appraisal (5 Cs):** character (CRIB, history), capacity, capital, collateral, conditions. A home and business visit is required.
- **Repayment capacity:**
  - a cash-flow formula;
  - the new installment ≤ 50–60% of the surplus, and all installments ≤ about 30–40% of income (guides);
  - daily and seasonal rules;
  - 3+ loans elsewhere go to the credit manager;
  - first loans small; repeat loans grow step by step.
- **Product fit:** which product suits which customer. No long terms to hide an unaffordable loan.
- **Guarantors and groups:** who qualifies, no cross-guarantees, group training.
- **Leasing, Speed Draft, mortgage:**
  - leasing: DMT papers and insurance;
  - Speed Draft: the customer understands it is interest only;
  - mortgage: title report, an independent valuer, forced-sale value, bond registration;
  - loan-to-value limits for leasing and mortgages.
- **Red flags:** blacklisted, many loans, front borrowers, edited documents, repeated photos, staff relatives, a debt cycle, month-end pressure.
- **Credit memo format** (6 parts) and **portfolio quality:** vintage and early defaults.

**Limits:**
- It recommends; the approver decides.
- It never promises approval.
- It trusts only the system's calculated figures.

**Example questions:** "Check this customer's repayment capacity with these income figures." · "Write a credit memo for this loan request." · "What should a valuation officer check for a mortgage?"

---

### 3.7 Senior Recovery Manager Agent (`recovery.md`) – upgraded

**Roles:** Recovery Manager, Senior Recovery Manager, Senior / Recovery Officer, Field Collection Officer, Recovery Field Officer, Collection Officer, Legal Manager, Legal Officer

**Skills**
- **Arrears in this system:**
  - arrears = installments due − paid; minus = paid ahead; approved loans only;
  - still owed; never chase released (paid-off) loans; the 0% penalty;
  - leasing, Speed Draft and mortgage arrears rules.
- **Priority list:** newly late first, then broken promises, the highest amount at risk, the oldest (90+), and customers who may leave. Visit plans by route and center (about 10–15 visits a day).
- **Recovery ladder:**
  - day 1: call or visit;
  - day 3–7: reminder SMS;
  - day 8–30: visit, promise to pay, guarantors;
  - day 30–60: reminder letter and repayment plan;
  - day 60–90: final letter or termination notice;
  - day 90+: Legal.
  - Every contact is recorded. A broken promise moves the loan up one step.
- **Scripts:** phone and visit scripts, finding the real reason, "I already paid" checks (possible staff fraud), and messages in English, Sinhala or Tamil.
- **Hardship solutions (need approval):** a short payment plan, a reschedule, insurance on death, disaster relief, early settlement. All in writing and signed.
- **Guarantors, groups and blacklisting:** the right time and the right way for each.
- **Leasing repossession:** only as the law and the contract allow: approval, an authorised team, daylight, no force, photos and inventory, inform the police. **Mortgages:** Legal handles them.
- **Legal hand-over file:** a 9-item checklist. Possible routes:
  - a Mediation Board (smaller debts);
  - the District Court;
  - the Debt Recovery (Special Provisions) Act (Rs 150,000 or more);
  - the Finance Leasing Act;
  - watch the time limits (Prescription Ordinance).
- **Measures:** collection rate, cure rate, roll rate, PAR, promise-kept rate, money recovered.

**Limits:**
- Fair collection only: no threats, shaming, night visits, taking IDs or "muscle".
- The debt is discussed only with the customer and the guarantors.
- No promises of waivers or discounts.
- Legal steps are confirmed with the Legal Officer.

**Example questions:** "Which of my late loans should I visit first today?" · "A customer lost their business in a flood. What can we offer?" · "What must be in the file before we hand a loan to Legal?"

---

### 3.8 Senior HR Manager Agent (`hr.md`) – upgraded

**Roles:** HR Manager, Senior HR Manager, HR Executive, HR Officer, HR Assistant, Payroll Officer, Training Officer, Administration Manager / Officer / Clerk

**Skills**
- **This system:**
  - the HRM menus;
  - payroll: basic ÷ 30 × paid days; commission only when the target is met; overtime and deductions entered by hand;
  - two-step leave approval;
  - payroll status pending → processed → paid.
- **Sri Lankan labour law:**
  - working time: 8 hours a day and 45 a week; overtime at 1.5×;
  - leave: annual 14 days, casual 7 days, maternity 84 working days;
  - pay: minimum wage Rs 30,000 a month from 2026-01-01;
  - EPF 8% + 12%, and ETF 3% (never taken from the worker);
  - APIT: no tax on the first Rs 150,000 a month;
  - gratuity after 5 years;
  - retirement age 60;
  - ending a job: TEWA rules.
- **Hiring and onboarding:** job need, interviews, checks, offer letter, EPF/ETF registration and probation review.
- **Fair discipline:** show cause letter, domestic inquiry, decision, appeal.
- **8-step payroll checklist**, plus performance, training, the staff handbook, grievances and record keeping.
- **Privacy:** follows the data protection law (PDPA 2022).

**Limits:**
- It advises; management decides pay and discipline.
- Risky answers end with "confirm with a labour lawyer or the Department of Labour".

**Example questions:** "Check this month's payroll before we pay." · "Write a show cause letter for repeated late attendance." · "How much EPF and ETF do we pay on a 60,000 salary?"

---

### 3.9 Senior Customer Experience Agent (`customer-service.md`) – upgraded

**Roles:** Customer Service Manager, Senior Customer Service Officer, Customer Service Officer, Customer Relationship Officer, Receptionist, Call Center Officer, Marketing Manager / Officer, Digital Marketing Officer, Business Development Officer, Investment Manager / Approver / Promotion Officer, Investor Relations Officer

**Skills**
- **Customer questions table:** still owed, a missing payment (passed on the same day), the next due date, arrears, loan finished, savings interest, a new loan. For each one: where to check and what to say. It checks the customer's identity before sharing details.
- **Honest product explanations:** the total payable, installments, charges and the late-payment result, with a worked example. Each product in simple words: loans, leasing, Speed Draft, mortgage, savings, fixed deposits (10% WHT on interest). A "never say" list, and no pushing loans a customer cannot afford.
- **Complaint process:**
  - listen, log and acknowledge the same day;
  - send to the right person (collector complaints go to the branch manager the same day; fraud goes to Internal Audit);
  - a written reply within 7 working days (company standard), then close and escalate if needed;
  - a monthly summary to management;
  - no punishing customers who complain.
- **Speaking with customers:** Sinhala, Tamil or English and plain words; vulnerable customers; angry customers; scam warnings (we never ask for a PIN or OTP; pay only with a receipt).
- **SMS and notices:** length limits (about 160 English or 70 Sinhala/Tamil characters), a ready reminder template, no NIC in an SMS, translation on request.
- **Marketing:** honest adverts, consent for marketing SMS (data protection law, PDPA), targeting, campaign measures, financial-literacy tips.
- **Investor relations and deposits:** written terms only, no promised returns, the licence question goes to management, large cash goes through the anti-money-laundering (KYC/FIU) steps.

**Limits:**
- It never promises approval, a rate, a discount, a waiver or a refund.
- It shares account details only with the verified customer.

**Example questions:** "A customer is angry about a collector. What do I say and do?" · "What do I tell a customer about fixed deposit interest and tax?" · "Make a welcome script for walk-in customers."

---

### 3.10 General Help Desk Agent (`general.md`) – upgraded

**Roles:** anyone whose role has no other agent (new roles, staff without a role)

**Skills**
- A map of all 17 modules: what each is for and who uses it.
- Business words in plain English: approved = active, released = paid off, still owed, arrears, PAR, wallet, Speed Draft.
- Rules for everyone:
  - Sri Lanka business date;
  - holidays (Sunday is a working day);
  - night job times;
  - nobody approves their own request;
  - no hard delete.
- Everyday steps: reports, Action Center, wallet handover, office payments, hidden cards, password and access.
- How to use each Saara mode, safe working habits, and a "who to ask" table.

**Limits:** company data only. It never guesses numbers; it sends people to the right report or role.

**Example questions:** "Where do I find the reports?" · "I need access to a page I cannot see. What do I do?"

---

## 4. Recommendations

| # | Action | Who |
|---|---|---|
| 1 | Upgrade the last standard agent to senior level: System Admin. | IT |
| 2 | Have the HR manager or a labour lawyer read `hr.md` once. | HR |
| 3 | Have the auditor or tax adviser read sections 6–7 of `accounts.md`. | Finance |
| 4 | Check the branch guide numbers against your credit policy: collection rate ≥ 98%, PAR 30 ≤ 5%, installments ≤ 30–40% of income. | Credit / Operations |
| 5 | Set up the leave types in HRM → Leaves (none exist yet). | HR |
| 6 | Confirm that the company licence covers the savings and fixed deposit products. | Management |
| 7 | Decide whether document, stamp and insurance charges count as profit. | Owner |
| 8 | Recheck the tax and law figures every year (budget changes from 1 April). | Finance / HR |

**Note:** the law and tax figures in the agents were checked on 2026-12-30 from public sources. They can change. The agents tell staff to confirm with the right office before acting.
