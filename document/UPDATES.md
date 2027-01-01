# MicroCredit System – Update Log

This file records every change made to the system.
The newest update is at the top.

Each update says:
- **Problem** – what was wrong
- **What we changed** – the fix
- **Files** – where the change is
- **You need to do** – any action for you (if any)

---

## 2027-01-01 – Loan & Microfinance Detailed Report checked

**Problem**
- A client said the report's figures differ from the real figures.

**What we found**
- **The report adds up correctly.** For 282 issued loans, every total matches a direct database check to the cent:
  - loans, loan amount, refundable, collected, capital, interest and penalty;
  - still owed (Rs 13,238,079.40) and arrears (Rs 4,333,409.49), which also match the dashboard.
- **"Collected in the period" was easy to misread.**
  - When dates were picked, the filter used "Loan date" by default. The figure then counted only money from loans *given* in those dates.
  - December 2026 showed Rs 422,890. The money actually received in December was Rs 2,458,130.
- **False penalty from back-entered payments (needs your decision).**
  - Old payments were entered in Sep–Oct 2026 while the old 5% penalty setting was on. The 0% rule started only on 2026-12-01.
  - The system took "penalty" first from these old payments: 450 payments, 99 loans, Rs 984,887.47.
  - 58 of the 60 paid-off loans with penalty paid exactly their contract amount, so this was installment money, not extra penalty.
  - Effects:
    - capital collected is too low by Rs 617,728;
    - interest is too low by Rs 367,160;
    - "Profit earned" is too high by Rs 617,728;
    - "Profit to come" is too high by Rs 163,960;
    - capital owed (loan balance) on 39 active loans is too high by Rs 371,387.
  - Still owed, arrears and total collected are **not** affected.
- **Other items to check (need your decision):**
  - 9 possible double payments (same loan, date and amount): Rs 12,000.
  - RL-TDM-DL-001-L0053 (Rs 2,200 short) and RL-TDM-DL-002-L0101 (Rs 1,350 short) are marked paid off. Capital is paid; the unpaid part is interest.
  - RL-TDM-DL-001-L0040 was paid Rs 1,538.46 more than its contract.
  - DL-L0049 and DL-L0050 (active) have no loan balance saved.

**What we changed**
- The date filter now defaults to **Payment date (money received)**, so "in the period" figures match the money received.
- With "Loan date", the cards, chart and export now say "(loans given in these dates)".
- No data was changed.

**Files**
- `frontend/app/dashboard/microfinance/reports/loan-detail/page.tsx`

**You need to do**
- Decide whether to correct the false penalty split (a repair command with backup, dry run first).
- Check the 9 possible double payments against the receipt books.

---

## 2026-12-31 – Register customers from images

**Problem**
- Staff had to type in each new customer one by one, even when they already had a printed customer list or ID cards.

**What we changed**
- New **Register from Image** button on Microfinance → Customers, next to Register Customer.
- **How it works:**
  1. Staff upload up to 10 photos at once: a customer list or register sheet, or ID cards.
  2. Our own server reads the images with Tesseract. Nothing is sent outside and the images are not stored.
  3. It finds the name, NIC and phone number for each customer. A name on the line above, or a phone on the line below, is joined to the row.
  4. An ID card gives the name, NIC and address. Staff type the phone in.
  5. Staff see a table, correct any mistakes, and can add rows by hand.
  6. They press **Save** to register every row that is Ready.
- **What a row needs to be saved:** a name, a valid NIC and a Sri Lankan phone number. The other details are not needed.
  - Date of birth and gender come from the NIC.
  - Address is saved if it was found. Otherwise it stays empty.
  - Staff add the other details later with "Complete Customer Profile".
- **Rows that are not saved:**
  - the NIC is already registered (both old and new NIC forms are checked);
  - the same NIC appears twice in the upload;
  - the name, NIC or phone is missing or wrong.
- Each saved customer gets a new customer number and a savings account, the same as with the normal form.
- The normal form and the import share the same rule for which branch a new customer goes to.
- The NIC finder is shared by the ID document reader and the image import.

**Checked**
- Made-up test list: 3 customers saved. The row without a phone and the repeated row were skipped.
- This test ran inside a rolled-back transaction, so no real data changed (340 customers before and after).
- Made-up ID card: name, NIC and address were read, and the missing phone was shown.
- Old ID document reader: still works.

**Found (not changed – needs your decision)**
- 68 existing customers have a date of birth 1 day later than their NIC number gives.
- The Register Customer form works out the birth date with a normal calendar. The NIC numbers count February as 29 days in every year.
- The image import uses the correct NIC rule.

**Files**
- `backend/app/Services/Documents/CustomerListReader.php` (new)
- `backend/app/Services/Customers/CustomerImportChecker.php` (new)
- `backend/app/Http/Controllers/Api/CustomerImageImportController.php` (new)
- `backend/app/Http/Controllers/Api/CustomerController.php`
- `backend/app/Services/Documents/IdDocumentReader.php`
- `backend/routes/api.php`
- `frontend/app/components/microfinance/CustomerImageImport.tsx` (new)
- `frontend/app/dashboard/microfinance/customers/page.tsx`
- `document/SOFTWARE_OVERVIEW.md`

**You need to do**
- Live server: Tesseract must be installed, as it already is for the ID document reader.
- Then run `php artisan route:clear` and `php artisan cache:clear`.

---

## 2026-12-31 – New layout for the Register Customer form

**Problem**
- The Register Customer form (Microfinance → Customers) was long and crowded.
- Labels were all in capitals, and the step tabs looked like buttons.
- The photo and signature uploads were mixed in with the identity fields.
- There was no quick way to see which required fields were still empty.
- If staff clicked the Step 2 tab, Step 1 was not checked, so a customer could be saved with missing required details.

**What we changed**
- New standard form layout:
  - a clean header;
  - a numbered step bar (1 → 2);
  - grouped cards: Personal Details, Contact Details, Other Identity Documents, Residence, Employment and Business Information.
- New side panel:
  - a photo preview with Upload, Change and Remove;
  - the signature upload;
  - a "Required Details" checklist with a progress bar.
- File uploads are now neat drop boxes with file chips you can remove.
- Address has a "Same as permanent" button that copies the permanent address into Current Address.
- Nationality now starts at "Select". Before, it showed "Sri Lankan" but saved nothing.
- Header and buttons stay in place while the form scrolls.
- Checks:
  - Moving to Step 2 by clicking the step bar now checks Step 1 first.
  - On save, both steps are checked. The form jumps to the step that has a missing field.
- No change to the data saved or the API.

**Files**
- `frontend/app/dashboard/microfinance/customers/page.tsx`

---

## 2026-12-30 – Saara AI uses Claude Haiku 5.5 to save credit

**Problem**
- Saara AI and the document template reader used Claude Opus 5.5. It is the strongest model, but it costs much more per question.

**What we changed**
- The AI model is now **Claude Haiku 5.5** (`claude-haiku-5-5`). It costs $0.10 / $0.50 per million input / output tokens, against $4 / $20 for Opus 5.5, so about 40 times less.
- The backup-model option is now sent only to models that support it. Haiku has no backup model. A refused request still shows a clear message.
- The default in the code and in `.env.example` is now Haiku as well.

**Checks**
- `php artisan ai:test`: OK, model claude-haiku-5-5.
- Saara chat (EPF question from a recovery officer): correct answer (Rs 9,000 company cost), and still refused staff data. 5.8 s instead of 8.7 s.
- Document template mapping: all labels mapped correctly, including a misspelled one. 2.1 s.

**Files**
- `backend/.env` (`ANTHROPIC_MODEL=claude-haiku-5-5`, not in git)
- `backend/.env.example`
- `backend/config/services.php`
- `backend/app/Services/AI/ClaudeClient.php`

**You need to do**
- On the live server, set `ANTHROPIC_MODEL=claude-haiku-5-5` in `backend/.env`, then run `php artisan config:clear`.
- To go back to the strongest model later, set `ANTHROPIC_MODEL=claude-opus-5-5` and run `php artisan config:clear`.


## 2026-12-30 – AI Mode (black screen agent view)

**Problem**
- There was no way to see Saara's agents and how they work together.

**What we changed**
- New **AI Mode** switch in the side menu, above Logout. It is hidden when the Saara AI menu is closed for the user.
- Turning it on opens a new black full-screen page, **`/dashboard/ai-mode`**:
  - Saara is the glowing core in the middle, and the 10 agents are around it, each with its own colour and icon. Your own role agent is marked "YOUR ROLE".
  - Point at or click an agent to see its summary, topics ("Knows about"), example questions and roles.
  - **Live routing:** while you type, the agent that will answer lights up, with a moving beam from Saara. This uses a new check, `GET ai/assistant/route`, which makes no AI call and sends no data.
  - Ask from the bottom bar. The answer shows on the right and is also saved in the Saara chat.
  - "Ask this agent" pins one agent; "Back to Auto" lets Saara choose.
  - Your data access is shown at the top, and it is the same for every agent.
  - Turn the switch off, click X or press Esc to go back to the page you were on.
  - Animations stop when the computer is set to reduce motion.
- The floating Saara and WhatsApp buttons are hidden in AI Mode.

**Checks**
- Type-check and lint clean. Page loads (200).
- Screenshots with a test login: agents drawn correctly. Typing an EPF question lit up the Senior HR Manager.
- The route check sends EPF to HR, and keeps a pinned agent. Customer Portal accounts get 403.
- The temporary test login token was deleted.

**Files**
- `frontend/app/dashboard/ai-mode/page.tsx` (new)
- `frontend/app/components/DashboardSidebar.tsx`
- `frontend/app/components/saara/saaraChat.tsx`
- `frontend/app/components/saara/SaaraChatWidget.tsx`
- `backend/app/Http/Controllers/Api/AiAssistantController.php`
- `backend/app/Services/AI/RoleAgentLibrary.php`
- `backend/routes/api.php`
- `document/SOFTWARE_OVERVIEW.md`


## 2026-12-30 – Saara uses the specialist agents

**Problem**
- Saara used only one agent: the one for the user's role. A cashier asking about EPF, or a recovery officer asking about VAT, got an agent that did not know that subject well.

**What we changed**
- New **agent picker** in the Saara AI page and the floating chat:
  - **Auto** (default): Saara reads each question and sends it to the best specialist, using a new `topics:` line in each agent file. For example, EPF/ETF goes to the Senior HR Manager, VAT to the Senior Accountant, and an audit program to Senior Risk & Audit.
  - Or pick one agent by hand.
  - The choice is saved in the browser and shared by the page and the floating chat.
- An answer from a specialist shows the specialist's name.
- **Data access does not change.** A specialist gives its skills, but only gets the data the user's own role may see. Example: a recovery officer asking an HR question gets HR advice, but no staff records.
- A wrong agent key is refused (422). An unknown agent falls back to Auto.

**Checks**
- Routing tested with 12 questions for 5 users: each went to the right specialist, and the data always stayed the user's own.
- Live test (recovery officer, EPF question): the Senior HR Manager answered correctly (Rs 9,000 company cost on Rs 60,000) and refused staff details.

**Files**
- `backend/app/Services/AI/RoleAgentLibrary.php`
- `backend/app/Http/Controllers/Api/AiAssistantController.php`
- `aiagents/*.md` (new `topics:` line), `aiagents/README.md`
- `frontend/app/components/saara/saaraChat.tsx`
- `frontend/app/components/saara/SaaraChatWidget.tsx`
- `frontend/app/dashboard/assistant/page.tsx`
- `document/SOFTWARE_OVERVIEW.md`
- `document/agentskill_report.md`


## 2026-12-30 – Credit agent upgraded to Senior Credit Manager

**Problem**
- The Credit & Loans agent in `aiagents/credit.md` was short. It had no appraisal method, no repayment-capacity check, no product-fit guide, no valuation rules and no credit memo format.

**What we changed**
- Rewrote `aiagents/credit.md` as the **Senior Credit Manager Agent** (same data: company, customers, loans). It now covers:
  - its limits: it recommends and the approver decides; no promises; only the system's calculated figures;
  - the loan request steps in this system (documents first, ID read on our server, approval steps, templates);
  - the loan formulas, with two worked examples checked by calculation (flat daily Rs 50,000 → Rs 1,000 a day; reducing Rs 100,000 at 6.5% → Rs 12,256.82 a month), the 30-day month and charges;
  - appraisal with the 5 Cs and a required field visit;
  - repayment capacity: a cash-flow formula and guide limits;
  - product fit, guarantors and groups;
  - leasing, Speed Draft and mortgage checks (DMT papers, title report, independent valuer, forced-sale value, loan-to-value);
  - red flags, a credit memo format, and portfolio quality (vintage, early defaults).
- Added the roles Chief Credit Officer and Credit Analyst.
- Updated `document/agentskill_report.md` and `aiagents/README.md`.

**Files**
- `aiagents/credit.md`
- `document/agentskill_report.md`
- `aiagents/README.md`

**You need to do**
- Check the guide limits in section 5 of `aiagents/credit.md` against your credit policy: new installment at most 50–60% of the surplus, all installments at most 30–40% of income, repeat loans +25–50%. Add your leasing and mortgage loan-to-value limits to section 8.


## 2026-12-30 – Recovery agent upgraded to Senior Recovery Manager

**Problem**
- The Recovery agent in `aiagents/recovery.md` was short. It had no step-by-step recovery ladder, hardship options, repossession rules or legal hand-over checklist.

**What we changed**
- Rewrote `aiagents/recovery.md` as the **Senior Recovery Manager Agent** (same data: company, customers, loans). It now covers:
  - its limits: fair collection only (no threats, shaming, night visits, taking IDs); the debt is discussed only with the customer and guarantors; no promises of waivers; legal steps confirmed with the Legal Officer;
  - the system's arrears rules (never chase paid-off loans; 0% penalty today);
  - a priority list and visit plans by route and center;
  - a recovery ladder from day 1 to 90+ days, using the Arrears reminders SMS and letters;
  - phone and visit scripts, including "I already paid" checks;
  - hardship solutions (all need approval) and guarantor, group and blacklist rules;
  - leasing repossession done lawfully, plus Speed Draft and mortgage rules;
  - a legal hand-over file checklist and possible legal routes;
  - weekly measures: cure rate, roll rate and promise-kept rate.
- Added the roles Senior Recovery Manager and Collection Officer.
- Updated `document/agentskill_report.md` and `aiagents/README.md`.

**Files**
- `aiagents/recovery.md`
- `document/agentskill_report.md`
- `aiagents/README.md`

**You need to do**
- Ask your Legal Officer to read sections 8 and 9 of `aiagents/recovery.md` (repossession and legal routes) once, and correct anything for your company.


## 2026-12-30 – Risk & Audit agent upgraded to Senior Risk & Audit

**Problem**
- The Risk & Audit agent in `aiagents/risk-audit.md` was short. It had no audit method, no full audit programs, no risk register and no finding format.

**What we changed**
- Rewrote `aiagents/risk-audit.md` as the **Senior Risk & Audit Agent** (same data: company, accounting, customers, loans). It now covers:
  - its limits: read only, evidence first, management decides, owner write-offs closed, fraud work kept confidential;
  - a table of the system rules to audit against;
  - a risk-based audit method: plan, scope, samples, tests, evidence and follow-up (IIA Global Internal Audit Standards);
  - 8 audit programs: loan origination, collections, arrears and status, cash/wallet/bank, expenses and refunds, payroll, savings/finance/mortgages, IT and access;
  - fraud red flags, each with a test;
  - risk management: risk register, key risk indicators, credit risk, compliance (microfinance law 2026, anti-money laundering, data protection);
  - the audit finding format (condition, criteria, cause, effect, recommendation, response) and ratings.
- Added the roles Chief Risk Officer, Compliance Officer and Senior Internal Auditor.
- Updated `document/agentskill_report.md` and `aiagents/README.md`.

**Files**
- `aiagents/risk-audit.md`
- `document/agentskill_report.md`
- `aiagents/README.md`


## 2026-12-30 – Customer Service agent upgraded to Senior Customer Experience

**Problem**
- The Customer Service agent in `aiagents/customer-service.md` was short. It had no complaint process, no honest-selling rules, no scripts or SMS rules, and no marketing or deposit guidance.

**What we changed**
- Rewrote `aiagents/customer-service.md` as the **Senior Customer Experience Agent** (same data: company and customers). It now covers:
  - its limits: no promises of approval, rate, discount or refund; account details only for the verified customer;
  - a table of customer questions: where to check and what to say;
  - honest product explanations with a worked example, and a "never say" list;
  - a 7-step complaint process: acknowledge the same day, reply in writing within 7 working days (company standard), escalate, monthly summary;
  - speaking with customers: language, vulnerable and angry customers, scam warnings;
  - SMS length rules and a ready reminder template;
  - marketing: honest adverts and consent for marketing SMS (data protection law);
  - investor relations and deposits: written terms, 10% WHT on interest, large cash steps (FIU).
- Added the roles Senior Customer Service Officer, Customer Relationship Officer and Call Center Officer.
- Updated `document/agentskill_report.md` and `aiagents/README.md`.

**Files**
- `aiagents/customer-service.md`
- `document/agentskill_report.md`
- `aiagents/README.md`

**You need to do**
- Confirm the 7-working-day complaint reply time, or set your own in section 4 of `aiagents/customer-service.md`.


## 2026-12-30 – Management agent upgraded to Senior Executive

**Problem**
- The Management agent in `aiagents/executive.md` was short. It had no dashboard measures, no strategy or compliance guidance, and no board reporting.

**What we changed**
- Rewrote `aiagents/executive.md` as the **Senior Executive Agent** (same data: all). It now covers:
  - its limits: it advises and the board decides; it uses real numbers only; owner decisions stay closed;
  - how to read the numbers correctly (still owed against the capital-only loan balance);
  - an executive dashboard with formulas and guide targets (collection rate, PAR, write-offs, yield, cost-to-income, operational self-sufficiency, liquidity, funding);
  - a business summary format;
  - strategy, growth and pricing checks, and scenarios;
  - compliance: the new microfinance law (Act No. 9 of 2026), anti-money laundering reports over Rs 1,000,000 to the FIU, data protection, directors' duties and tax;
  - risk, a board report list, people and culture, and a 24-hour crisis playbook.
- Added the roles Director and Area Manager.
- Updated `document/agentskill_report.md` and `aiagents/README.md`.

**Files**
- `aiagents/executive.md`
- `document/agentskill_report.md`
- `aiagents/README.md`

**You need to do**
- Replace the guide targets in section 3 of `aiagents/executive.md` with your board-approved targets.


## 2026-12-30 – Agent skills report

**Problem**
- There was no single document that explained what each Saara agent knows and who gets it.
- The table in `aiagents/README.md` still showed the old agent names.

**What we changed**
- New report **`document/agentskill_report.md`**. It covers:
  - how an agent is chosen;
  - the rules every agent follows;
  - a summary table (level, data access, users today);
  - each of the 10 agents: roles, skills, limits and example questions;
  - a list of recommended next actions.
- Updated the agent names in `aiagents/README.md` and added a link to the report.

**Files**
- `document/agentskill_report.md`
- `aiagents/README.md`


## 2026-12-30 – Branch Manager agent upgraded to Senior Branch Manager

**Problem**
- The Branch Manager agent in `aiagents/branch-manager.md` was short. It had no daily routine, no full loan approval checklist, and no arrears steps, cash controls or staff guidance.

**What we changed**
- Rewrote `aiagents/branch-manager.md` as the **Senior Branch Manager Agent** (same data access). It now covers:
  - its limits: it works within approval limits, uses real branch numbers only, uses codes not names, and never suggests unfair collection;
  - loan status, money terms and holiday rules;
  - a daily routine: morning lists and wallet check, approvals and spot visits, and an evening check of collections and cash;
  - a loan approval checklist: customer and CRIB check, repayment capacity (installments about 30–40% of income at most), product fit, group and guarantors, documents, officer visit, repeat loans, conflict of interest;
  - arrears and PAR: weekly measures, a follow-up ladder from 1 to 90+ days, hardship cases, officer transfer;
  - cash and fraud controls with a red-flag list;
  - customer care at centers: clear explanation, complaints in 2 working days, respect;
  - managing the team: targets, coaching, leave cover, training;
  - weekly and monthly review lists.
- Added the role Senior Branch Manager.

**Files**
- `aiagents/branch-manager.md`

**You need to do**
- Check the guide numbers against your credit policy (collection rate ≥ 98%, PAR 30 ≤ 5%, installments at most 30–40% of income). Edit them if your policy is different.


## 2026-12-30 – Accounts agent upgraded to Senior Accountant

**Problem**
- The Accounts agent in `aiagents/accounts.md` was short. It explained a few menus only. It did not know the month-end routine, controls, accounting standards or Sri Lankan tax.

**What we changed**
- Rewrote `aiagents/accounts.md` as the **Senior Accountant Agent** (same data: company, accounting, microfinance). It now covers:
  - its limits: management decides write-offs and refunds; it proves a number before calling it wrong; it uses codes, not names;
  - every accounting menu and report;
  - how the system calculates money: loan statuses, the flat-interest formula, the payment split, "still owed = refundable − collected", capital-only loan balance, finance and mortgage rules, wallet approval;
  - daily, monthly and year-end closing checklists;
  - controls: maker–checker, approval limits, cash limits, write-off approval, and signs of fraud such as teeming and lading;
  - SLFRS 9 expected credit loss stages (30 and 90 days), interest income and leases; charges are shown separately until the owner decides;
  - Sri Lankan tax at the end of 2026: income tax 30%, VAT on financial services 20.5% from 2026-07-01, SSCL exemption, WHT 10% on interest paid, APIT, EPF/ETF, stamp duty, and the new Microfinance and Credit Regulatory Authority Act No. 9 of 2026;
  - key ratios (PAR, collection efficiency, yield, cost-to-income).
- Added the roles Chief Financial Officer and Senior Accountant.

**Files**
- `aiagents/accounts.md`

**You need to do**
- Ask your external auditor or tax adviser to read sections 6 and 7 once. Edit anything that differs for your company.
- Confirm that the company's licence covers the savings and fixed deposit products.


## 2026-12-30 – General agent upgraded to Help Desk

**Problem**
- The General agent in `aiagents/general.md` was very short. Staff with a new role, or with no role yet, got little help.

**What we changed**
- Rewrote `aiagents/general.md` as the **General Help Desk Agent**. It still gets company information only (no loan, customer, account or staff data). It now covers:
  - its limits: it never guesses numbers, cannot change data, uses codes not names, and makes no money decisions;
  - a table of all modules, what each is for and who uses it;
  - simple meanings of business words (approved = active, released = paid off, still owed, arrears, PAR, wallet and others);
  - rules everyone should know: Sri Lanka business date, holidays (Sunday is a working day), night job times, approvals (nobody approves their own request), no hard delete;
  - everyday steps: reports, Action Center, wallet handover, office payment, hidden cards, password and access;
  - how to use each Saara mode, safe working habits, and a "who to ask" table.

**Files**
- `aiagents/general.md`


## 2026-12-30 – HR agent upgraded to Senior HR Manager

**Problem**
- The HR agent in `aiagents/hr.md` was short. It listed menus only and knew no Sri Lankan labour rules.
- The system cut each agent's instructions at 8,000 characters, so a full HR rule book would not fit.

**What we changed**
- Rewrote `aiagents/hr.md` as the **Senior HR Manager Agent**. It now covers:
  - its limits: it advises and management decides; staff are named by employee code only (privacy, PDPA 2022); it asks the user to confirm the law before risky steps;
  - the HRM menus, and how this system calculates payroll and approves leave (two steps);
  - Sri Lankan rules: 8 hours a day and 45 a week, overtime at 1.5×, annual 14 and casual 7 days of leave, maternity 84 working days, minimum wage Rs 30,000 a month from 2026-01-01, EPF 8% + 12%, ETF 3% (never taken from the worker), APIT tax-free amount Rs 150,000 a month, gratuity after 5 years, retirement age 60, and TEWA rules for ending a job;
  - hiring and onboarding steps, the fair discipline process (show cause, inquiry, decision, appeal), an 8-step payroll checklist, performance, training, policies and record keeping.
- More roles now use this agent: Senior HR Manager, HR Executive, HR Assistant and Payroll Officer.
- Raised the agent instruction limit from 8,000 to 16,000 characters.

**Files**
- `aiagents/hr.md`
- `backend/app/Services/AI/RoleAgentLibrary.php`

**You need to do**
- Have your HR manager or labour lawyer read `aiagents/hr.md` once. Edit any rule that differs from your company's contracts.
- In **HRM → Leaves**, add the leave types (annual, casual, sick, maternity). None are set up yet.
- Check each employee's ETF employee rate is 0%.


## 2026-12-30 – Saara AI role agents (aiagents folder)

**Problem**
- Saara was the same for every staff member. It got the same data (loans, customers, accounts and HR) whatever the user's job was.
- Customer portal accounts (role "Customer Portal") could call the Saara chat, which is meant for staff.

**What we changed**
- New folder **`aiagents/`** (next to `backend/` and `document/`). One Markdown file per agent, with skills, the roles it serves, and the data it may receive. Edit a file and Saara uses it on the next question.

| Agent | Roles | Data it gets |
|---|---|---|
| System Admin | Super Admin, System Administrator, IT | all |
| Management | MD, CEO, COO, Regional / Operations Manager, Head Office Approver | all |
| Risk & Audit | Risk, Internal Audit | company, loans, customers, accounts |
| Branch Manager | Branch Manager, Assistant BM, Branch Supervisor, Branch / Loan Approver | all |
| Accounts & Cash | Finance Manager, Accountant, Cashier, Treasury, Payment / Expense Approver | company, loans, accounts |
| Credit & Loans | Credit Manager / Officers, Loan / Field Officer, Valuation, Investigation | company, loans, customers |
| Recovery | Recovery Manager / Officers, Field Collection Officer, Legal | company, loans, customers |
| HR & Admin | HR, Training, Administration | company, HR |
| Customer Service | Customer Service, Receptionist, Marketing, Investment | company, customers |
| General | anyone else | company |

- The agent is chosen from the user's **role** (the designation is used only if no role matches). Super Admin always gets the System Admin agent. A role that contains a listed name also matches (for example "Senior Accountant" → Accounts).
- Only the data sections of the agent are built and sent. If a user asks for other data, Saara says it is not available for their role and who has it.
- The chat (button and Saara AI page) shows the agent name and example questions for the role.
- Customer portal accounts now get "Saara AI is for staff only." (403).
- Privacy is unchanged: names, NIC, phone numbers and emails are still removed for every agent.
- Checked: every staff role in the database maps to an agent; local users get the expected agent; a Field Collection Officer asking about salaries was told HR data is not available to that role.

**Files**
- `aiagents/` (new: README.md + 10 agent files)
- `backend/app/Services/AI/RoleAgentLibrary.php` (new)
- `backend/app/Http/Controllers/Api/AiAssistantController.php`
- `backend/routes/api.php` (`GET /api/ai/assistant/agent`)
- `frontend/app/components/saara/saaraChat.tsx`, `SaaraChatWidget.tsx`
- `frontend/app/dashboard/assistant/page.tsx`
- `document/SOFTWARE_OVERVIEW.md`

**You need to do**
- Deploy the `aiagents/` folder to the live server next to `backend/` (without it Saara works as before).
- Check that each staff user has the right role, because the role picks the agent.

## 2026-12-30 – Arrears reminders: send SMS or print letters (Company Settings)

**Problem**
- There was no way to remind customers who are behind on their loans. Staff had to find them by hand and write letters themselves.

**What we changed**
- New tab **Company Settings → Arrears reminders** (admins only).
- **Settings** (saved once for the company):
  - Remind when installments late ≥ N (arrears ÷ installment; default 3) and arrears at least LKR X (default 0).
  - Do not SMS the same loan again for N days (default 7).
  - Customer must pay within N days (the "pay by" date; default 7).
  - The SMS text, with fill-ins such as `{{customer_name}}`, `{{loan_ref}}`, `{{arrears_amount}}`, `{{installments_late}}`, `{{pay_by_date}}`, `{{company_phone}}`.
- **Run reminder**: pick the module (Microfinance, Finance leasing, Speed Draft, Mortgage) and branch. The list shows active loans in arrears that meet the minimums, with phone, installments late, arrears, still owed, last payment, last SMS and last letter. Tick loans, then:
  - **Send SMS**: only when the SMS gateway is on. Asks "Yes, send now" first. Each loan is checked again before sending: no SMS when it is no longer in arrears, has no valid phone, or got an SMS in the last N days. Sent in groups of 50 with progress.
  - **Print reminder letters / Print final letters**: only when the letter template is uploaded for the branch (Document templates → Payment Reminder Letter / Arrears Letter, and the Finance / Speed Draft / Mortgage letter types). One PDF, one letter per page, filled from the template on our server (no AI for the customer data).
- The cards at the top show what is ready: SMS gateway on/off and each letter template.
- Reminder and arrears letter templates can now be **filled automatically** (new letter fields: customer, address, loan number, arrears, installments late, still owed, last payment, pay by date, company details). Templates uploaded earlier are analysed the first time they are used (labels only, as for agreements).
- Every SMS and letter is saved in the new table `arrears_reminders`. SMS also stays in the SMS report (module "Arrears Reminder").
- Nothing here changes a loan, a payment or arrears.
- Checked locally with a fake SMS gateway (no real SMS) and all test data rolled back:
  - Microfinance list: 116 loans (same as SQL: active, arrears ÷ installment ≥ 3). Finance 4, Speed Draft 4, Mortgage 3.
  - SMS: 3 sent; the same 3 again were skipped ("already sent, wait 7 days").
  - Letters: a test template was analysed (all 7 labels mapped), and 3 letters came out as one 3-page PDF (21 spots filled).
  - Final letter without a template gives a clear message.

**Files**
- `backend/app/Services/Reminders/ArrearsReminderService.php` (new)
- `backend/app/Http/Controllers/Api/ArrearsReminderController.php` (new)
- `backend/app/Models/ArrearsReminder.php` (new)
- `backend/database/migrations/2026_12_30_150000_create_arrears_reminders_table.php` (new)
- `backend/routes/api.php`
- `backend/app/Services/Documents/DocumentFieldCatalogue.php` (letter fields)
- `backend/app/Services/Documents/DocxTemplateFiller.php` (many letters in one file)
- `backend/app/Services/Documents/DocumentTemplateAnalyzer.php`, `DocumentTemplateTypes.php`, `AgreementFieldMapper.php`
- `frontend/app/components/settings/ArrearsRemindersPanel.tsx` (new)
- `frontend/app/dashboard/company-settings/page.tsx`

**You need to do**
- On the live server run `php artisan migrate` (adds the `arrears_reminders` table).
- Turn on the SMS gateway (Company Settings → SMS gateway) to send SMS.
- Upload the letter templates (.docx) in Company Settings → Document templates. Put each label next to an empty table cell or at the end of a line (for example "Customer Name:", "Loan No:", "Arrears Amount:", "Pay before:").
- Microsoft Word (or LibreOffice) must be on the server to make the letters PDF (same as Download Agreement).

## 2026-12-30 – Profit snapshot and hide/show widgets on the Loan & Microfinance Detailed Report

**Problem**
- The detailed report showed loans and money collected, but no profit.
- Its parts could not be hidden like on the other report pages.

**What we changed**
- New **Profit snapshot** section. It follows every filter and the ticked loan products.
  - **Profit earned** = interest + penalty collected (all time).
  - **Profit in the period** = interest + penalty collected inside the chosen dates (only when a date is chosen).
  - **Contract interest** = refundable − loan amount, with the % already collected.
  - **Profit to come (active)** = contract interest not yet collected, active (`approved`) loans only.
  - **Profit on loan amount** = profit earned ÷ loan amount.
  - **Charges taken** (document, stamp, insurance) are shown on their own and are **not** counted in profit.
  - Charts: contract interest (collected / to come / not collected), money collected (interest / capital / penalty), daily profit (when dates are chosen, up to 400 days), profit by loan product, profit by field officer.
- New **Profit** column in the loan list, the officer table, CSV and PDF.
- **Widgets**: every card, chart and section has a × button to hide it (saved per user, same system as the other reports). Hidden items come back with "Restore Hidden Widgets" on the main dashboard (admin approval).
- Small fix: the server product filter now also accepts "No product" (id 0).
- Checked against direct SQL on the local database (all matched):

| Number | Report | SQL |
|---|---|---|
| Contract interest (issued loans) | 7,385,838.40 | 7,385,838.40 |
| Interest collected | 3,165,306.06 | 3,165,306.06 |
| Penalty collected | 984,887.47 | 984,887.47 |
| Profit to come (active) | 4,005,226.67 | 4,005,226.67 |
| 2026-12-01 to 2026-12-29: collected / capital / interest | 2,041,320.00 / 1,568,579.78 / 472,740.22 | same |

**Files**
- `backend/app/Services/Microfinance/LoanDetailReport.php`
- `frontend/app/dashboard/microfinance/reports/loan-detail/page.tsx`

## 2026-12-30 – New Loan & Microfinance Detailed Report

**Problem**
- There was no single report that shows every loan with its product, officer, amounts, payments and what is still owed, with loan product, date and officer filters.

**What we changed**
- New report: **Microfinance → Reports → Loan & Microfinance Detailed Report**.
- **Loan products preview**: one card per product (type, rate, terms, loans, active loans, loan amount, still owed) with a **check box**. Tick one or more products to show only their loans. Nothing ticked = all products. Buttons: "Tick all with loans" and "Clear". Old loans saved without a product are shown as "No product".
- **Date filter**: All dates, Single date, or Date range. You choose whether the date means the **loan date** (loans given in that time) or the **payment date** (loans that paid in that time, with "Collected in the period").
- **Officer filter** (field officer) and **Status filter** (default: issued = active + paid off).
- Summary cards, a "By field officer" table (click a row to filter by that officer), a loan list with search, totals and pages, and **CSV / PDF** download.
- Money rules: still owed = refundable − collected, only for active (`approved`) loans; paid off loans owe 0. Arrears total counts only active loans that are behind. Cancelled payments are left out.
- Checked against direct SQL on the local database (all matched):

| Filter | Loans | Collected | Still owed |
|---|---|---|---|
| None (issued) | 281 | 14,866,380.46 | 13,595,289.40 |
| Payment date 2026-12-01 to 2026-12-29 | 136 | 2,041,320.00 in the period | 4,696,910.00 |
| Loan date 2026-12-01 to 2026-12-29 | 41 | loan amount 1,867,000.00 | 2,088,340.00 |

**Files**
- `backend/app/Services/Microfinance/LoanDetailReport.php` (new – all report numbers)
- `backend/app/Http/Controllers/Api/Microfinance/LoanCollectionController.php` (`loanDetailReport`)
- `backend/routes/api.php` (`GET /api/microfinance/collections/loan-detail-report`)
- `frontend/app/dashboard/microfinance/reports/loan-detail/page.tsx` (new)
- `frontend/app/dashboard/microfinance/page.tsx` (report card)
- `document/SOFTWARE_OVERVIEW.md`

**You need to do**
- Some officer names are saved in two ways (for example "K.A. Rusiru Hashan Chandrasiri" and "Rusiru Hashan Chandrasiri"), so they show as two officers. Tell us if you want them joined.
- If staff do not see the new card, allow "Loan & Microfinance Detailed Report" in their role permissions / Widget Controls.

## 2026-12-30 – Office Collections search no longer changes loans

**Problem**
- Every Office Collections search (also opening the page or changing a filter) saved new arrears on every microfinance loan it found:
  - paid-off (`released`) loans got arrears again (admins and managers see paid-off loans in the search);
  - paid-ahead credit (negative arrears) was set back to 0;
  - installments were added with simple date steps (no holiday skip, no cap at what is owed).
- Evidence: all 17 paid-off loans with arrears were saved in the same second (2026-12-26 07:47), and many active loans in the same second today (2026-12-30 06:21). The night job never touches paid-off loans.
- A second bug: typing anything in the search failed, because it searched a column `loan_product` that microfinance loans do not have.

**What we changed**
- The search is now **read-only**. Arrears are added only by the night job (`microfinance:recalculate-arrears`) and by posting a payment. The old saving code was removed.
- Typed search works again. It searches the real loan product name, and the product shown (and on the receipt) is the real product.
- Test: three searches as admin (empty, "RL", "DL-L00") changed 0 of 287 loans.
- Data repair (local database, owner chose "all fixable"): `php artisan arrears:check --module=microfinance --apply`
  - 63 loans set to the value from their schedule and payment history (all 17 paid-off loans back to 0; paid-ahead credit back on 6 active loans, for example RL-TDM-DL-002-L0085 = -9,100).
  - Stored arrears total 585,542.82 -> 386,181.22 + 3 unchanged loans. Each change is in the activity log (`arrears_corrected`).
  - Second run: 0 loans to fix.
  - Backups: `backend/storage/app/backups/office_search_arrears_mf_loan_requests_20261230_121544.sql` and `backend/storage/app/backups/arrears_checker_microfinance_20261230_064554.json`.
- Not changed, waiting for the owner: RL-TDM-DL-001-L0091 (paid 7,000 ahead but shows 0; its loan end date looks wrong), and two loans with 0.30 / 0.02 rounding differences.

**Files**
- `backend/app/Http/Controllers/Api/OfficeCollectionController.php`

**You need to do**
- Live server: deploy, then run `php artisan arrears:check --module=microfinance` (dry run), check the list, then run it again with `--apply`.
- Check the night job on each computer that runs the system: the local log shows its last run for 2026-11-27.

## 2026-12-30 – Collection report: filter by loan product

**Problem**
- The microfinance Collection Report could not be filtered by loan product.
- The "Product" column showed the loan scope (for example "Center Loan"), not the real loan product.

**What we changed**
- New **Loan Product** filter on the Collection Report, next to Officer. The Reset button clears it too.
- The "Product" column (screen, mobile cards, PDF and Excel) now shows the real loan product name (for example "TD Daily Flex"). Older loans with no product still show their loan scope.
- The collections API now also sends each loan's product id and name.

**Files**
- `frontend/app/dashboard/microfinance/reports/collection/page.tsx`
- `backend/app/Http/Controllers/Api/Microfinance/LoanCollectionController.php`

## 2026-12-29 – Saara AI learned the software overview

**Problem**
- Saara AI did not know the features and pages of the system. For "how do I…" questions it gave general answers or said it did not know the screen.

**What we changed**
- Saara now reads `document/SOFTWARE_OVERVIEW.md` in every mode. It uses it to explain features, pages and the steps to follow.
- Saara is told not to invent pages, buttons or menus. If a feature does not exist, it says so and gives the closest way to do it.
- One source of truth: when the overview file is updated, Saara knows the change straight away. If the file is missing on a server, Saara still works without it.
- The overview itself was brought up to date:
  - Request Loan: documents first, preview, ID reading on our server, find or create the customer by NIC, required-field highlight.
  - Finance: officers see only their own finances in collections, plus the "Amount To Be Collected Today" report.
  - Mortgages: Fixed vs Reducing Balance interest.
  - Saara AI: Claude AI, the floating button, and the Database mode.
  - Technology: Claude AI and the local Tesseract reader. Other documents: the ER diagram files.
- Privacy: the overview describes the software only. It has no customer data.

**Files**
- `backend/app/Services/AI/SoftwareOverviewKnowledge.php` (new)
- `backend/app/Http/Controllers/Api/AiAssistantController.php`
- `document/SOFTWARE_OVERVIEW.md`

**You need to do**
- Live server: make sure the `document` folder is deployed next to `backend` (Saara reads `document/SOFTWARE_OVERVIEW.md`).
- When a feature changes, update `document/SOFTWARE_OVERVIEW.md` too, so Saara stays correct.

## 2026-12-29 – Saara AI learned the database (ER diagram skill)

**Problem**
- Saara AI did not know the tables, columns and links of the system, so it could not explain the database or help write reports.

**What we changed**
- New **Database** mode in Saara AI (on the Saara AI page and in the floating chat), plus a "Database Map" quick starter.
- Saara now gets a database map: every table, its columns, enum values (for example loan status values), and every link. Links with no database foreign key are marked.
- The map follows the same rules as the ER diagram (`document/ER_DIAGRAM.md`). It also has key business notes: `approved` = active loan, `released` = paid off, customer owes = refundable − collected, cancelled payments have `deleted_at`, branches are rows in `companies`.
- The map is built from the live database **structure** and the models, so it is always up to date on each server. It is kept for one day and rebuilt after a new migration.
- Saara can draw an ER diagram for only the tables you ask about.
- Saara gives **read-only SELECT** queries only, never queries that change data.
- In other modes, questions that mention tables, columns, schema, SQL or the ER diagram also get the map.
- Privacy: the map has only table and column names. No customer rows are read or sent.

**Files**
- `backend/app/Services/AI/DatabaseSchemaKnowledge.php` (new)
- `backend/app/Http/Controllers/Api/AiAssistantController.php`
- `frontend/app/components/saara/saaraChat.tsx`
- `frontend/app/components/saara/SaaraChatWidget.tsx`
- `frontend/app/dashboard/assistant/page.tsx`

## 2026-12-29 – Database ER diagram added

**Problem**
- There was no picture of the database tables and how they link.

**What we changed**
- New ER diagram, made from the models, the migrations and the local database they built (83 tables, 169 links).
- It has one overview of how the modules connect, one diagram of the main business tables, and one diagram for each module (Core, Customers, Microfinance, General loans, Finance, Mortgages, Savings, Accounting & Wallets, HR & Payroll, Recruitment).
- Solid line = protected by a database foreign key. Dotted line = not protected in the database.
- A full list of every table and column is in a second file.
- It also lists things found on the way, for later: 41 links with no database foreign key, 4 columns that can point to different tables, 3 old model links to a removed column, and 1 migration that has not run locally yet.
- No code or data was changed.

**Files**
- `document/ER_DIAGRAM.md` (diagrams and relationship tables)
- `document/ER_TABLES.md` (all tables and columns)
- `document/ER_DIAGRAM.html` (open in a browser to see the diagrams as pictures)

## 2026-12-29 – All AI now uses Claude (OpenAI removed)

**Problem**
- Saara AI chat and the loan agreement PDF used OpenAI. The owner wants every AI feature to use Claude (Anthropic) only.
- The agreement PDF sent the customer's name, NIC and address to the AI. This broke our privacy rule.

**What we changed**
- **Saara AI chat** (page and floating button) now uses Claude (`claude-opus-5-5`). Help mode answers fast; Document, Graph and Detail Finder modes think a little more. Clear messages if the key is wrong, the limit is reached or the internet is down.
- **Loan agreement PDF** (confirm document verification step) now uses Claude, and it is private:
  - Claude sees only the blank company template, with each blank marked by a field name (for example `{{borrower_name}}`), and the list of field names. It never sees customer names, NIC, phone, address or amounts.
  - Our server fills in the real values after Claude answers.
  - If Claude's layout lost any value, the PDF uses our own plain layout, so nothing is ever missing.
  - Claude's answer is kept for 30 days per template, so most downloads do not call Claude at all (faster, lower cost).
- No code uses OpenAI any more.

**Files**
- `backend/app/Services/Documents/AgreementAiFormatter.php` (new)
- `backend/app/Http/Controllers/Api/AiAssistantController.php`
- `backend/app/Http/Controllers/Api/Microfinance/LoanRequestController.php`
- `backend/app/Http/Controllers/Api/LoanRequestController.php` (old copy, same change)

**You need to do**
- Live server: put `ANTHROPIC_API_KEY=...` in `backend/.env`, then run `php artisan config:clear` and `php artisan ai:test`.
- `OPENAI_API_KEY` and `OPENAI_MODEL` in `.env` are not used any more. You can delete them.

## 2026-12-29 – Floating Saara AI chat button

**Problem**
- To ask Saara AI, staff had to leave their work and open the Saara AI page.

**What we changed**
- A round Saara AI button now floats on every dashboard page, just above the WhatsApp button. It is always on top of everything.
- Click it and a chat panel slides in from the left side of the screen. Staff can chat while the page stays open.
- Same modes as the Saara AI page (Help, Document, Graph, Detail Finder). Enter sends, Shift + Enter makes a new line, Esc closes.
- The panel and the Saara AI page share the same chat (saved in this browser only). A button opens the full page.
- The button is hidden on the Saara AI page itself and when printing.
- Privacy is the same as before: names, NIC, phone and email are removed on the server before anything goes to the AI.
- The chat parts used by both the page and the panel are now in one shared file, so they always work the same way.

**Files**
- `frontend/app/components/saara/SaaraChatWidget.tsx` (new)
- `frontend/app/components/saara/saaraChat.tsx` (new, shared chat parts)
- `frontend/app/dashboard/assistant/page.tsx`
- `frontend/app/dashboard/layout.tsx`

## 2026-12-29 – Request Loan: empty required fields are highlighted

**Problem**
- In "New customer from documents" it was easy to miss an empty required field (for example NIC No when the document did not show it).

**What we changed**
- Every required field that is still empty (Full name, NIC No, Birth date, Gender, Phone, Permanent address) has a soft red pulsing border and a small "Required" note. It stops as soon as the field is filled.
- Pressing **Save customer** with an empty required field puts the cursor in the first empty one.
- Users who turn off animations in their computer settings see a still red border instead of the pulse.

**Files**
- `frontend/app/dashboard/microfinance/loans/request/page.tsx`

## 2026-12-29 – Request Loan: customer found or filled in from the documents

**Problem**
- After reading the documents, staff still had to search the customer, or create a new customer on another page and type everything again.

**What we changed**
- When staff press **Continue** on the Documents step, the system looks up the NIC that was read (old and new NIC forms count as the same number, both NIC fields are checked). If the customer exists, it is **selected automatically** and the customer fields fill in.
- If the NIC is not in the system, **Customer Details** shows a **New customer from documents** form, already filled with name, NIC, birth date, gender, address and passport number. Staff check it, add the **phone number** (it is never on an ID document and is required) and press **Save customer**. The new customer is saved and selected.
- A customer is never saved without staff pressing Save: a misread NIC must not create a wrong customer. A NIC that already exists is refused.
- Saving works like the normal customer form: a customer code is made and the default savings account is opened.
- "Use data from documents" button in Customer Details runs the same steps again (for example when the documents were still being read).
- Passport reading fixed: works for any issuing country, and also reads birth date and gender from the passport.
- New: `GET /api/customers/find-by-nic` (exact NIC lookup, branch access applies).

**Files**
- `frontend/app/dashboard/microfinance/loans/request/page.tsx`
- `backend/app/Http/Controllers/Api/CustomerController.php` (`findByNic`)
- `backend/routes/api.php`
- `backend/app/Services/Documents/IdDocumentReader.php`
- `backend/app/Http/Controllers/Api/IdDocumentReadController.php`

## 2026-12-29 – Request Loan: read name, address and NIC from ID documents

**Problem**
- Staff had to read the customer's ID documents by eye and compare the NIC with the customer record.

**What we changed**
- When a **National ID**, **Passport** or **Driving License** is picked in the Documents step, the server reads it with Tesseract OCR.
- A new **Collected Data** card under the Live Summary card shows what was read: NIC number (old or new format), birth date and gender (worked out from the NIC), name, address, passport number. "Show text read" shows the full text.
- The card says whether the NIC **matches the selected customer** (old and new NIC formats are compared correctly).
- Privacy (owner decision 2026-12-29, rule 9): the document is read **on our own server only**. Nothing is sent to an outside service, the file is not stored, and the text is not logged. The data is only shown; it does not change the customer record.
- Only photos and scans (JPG, PNG, BMP, TIFF, WEBP) can be read. A PDF shows a clear message.
- Only English text is read today. Sinhala / Tamil names are not read yet.

**Files**
- `backend/app/Services/Documents/IdDocumentReader.php` (new)
- `backend/app/Http/Controllers/Api/IdDocumentReadController.php` (new)
- `backend/routes/api.php` (`POST /api/documents/read-id`)
- `backend/config/services.php` (`TESSERACT_PATH`)
- `frontend/app/dashboard/microfinance/loans/request/page.tsx`

**You need to do**
- Live server: install Tesseract OCR (Windows: `C:\Program Files\Tesseract-OCR`; Linux: `apt install tesseract-ocr`). If it is in another place, set `TESSERACT_PATH` in `.env`, then `php artisan config:clear`.
- Optional: add the Sinhala (`sin`) and Tamil (`tam`) language files to Tesseract so names in those languages can be read later.

## 2026-12-29 – Request Loan: preview the picked documents

**Problem**
- In the Documents step, after picking a file, staff could only see the file name. There was no way to check the file before submitting.

**What we changed**
- Under each document box there is now a list of the picked files (name and size) with **Preview** and **Remove**.
- Preview opens a pop-up: pictures and PDF files are shown inside the page; other file types have "Open in new tab".
- Boxes with many files (Bank Statements, EPF Reports, Tax Returns, Paysheets, Business Documents) now **add** files to the list, so staff can pick files in more than one go. The same file is not added twice.
- Files are still uploaded only when the request is submitted. Nothing is sent to the server for the preview.

**Files**
- `frontend/app/dashboard/microfinance/loans/request/page.tsx`

## 2026-12-29 – Request Loan: Documents is now step 1

**Problem**
- Staff wanted to collect the customer's documents first. On Request Loan, Documents was step 5.

**What we changed**
- Steps are now shown in this order: 1 Documents, 2 Location Mapping, 3 Officer & Team, 4 Customer Details, 5 Family & Financial, 6 Residence Images, 7 Evaluation, 8 Guarantors, 9 Loan Details. The page opens on Documents.
- Back / Continue, the step tabs and the progress bar follow the new order. The checks of each step are the same as before.
- Documents can be picked before a customer is chosen. Choosing the customer no longer clears the picked documents. They are still saved to the selected customer when the request is submitted.
- Messages that said "Step 3" now say "Customer Details".
- The "edit requested loan" pop-up is not changed (it has no Documents step).

**Files**
- `frontend/app/dashboard/microfinance/loans/request/page.tsx`

## 2026-12-29 – Mortgage profit follows the Interest Type (Fixed / Reducing Balance)

**Problem**
- Mortgage #6: the payment of 20,500.00 on 2026-12-25 showed profit 166.45. It should be 11,745.00.
- Since 2026-11-22 the code reads the mortgage rate as a yearly rate (4.5 → 0.375% a month). The 4 mortgages were entered with a monthly rate (4.5% a month), so the next interest was about 12 times too small.
- All payments were split by "interest on the capital left", even when the mortgage Interest Type is **Fixed**. So the profit, the balance and the settle amount did not follow the contract. Example #6: the system would settle for 24,143.00, but the contract says 244,350.00 is still owed.

**What we changed**
- **Fixed** mortgages now use the contract interest (the schedule). Each payment takes interest first, up to one installment's interest, and the rest is capital (same rule as microfinance loans). Anything more goes to interest only when the capital is fully paid.
- Fixed: what the customer owes = contract total − paid. A payment more than that is refused. The mortgage is settled when the whole contract is paid.
- Fixed: "Due amount" = capital still owed, "Interest due" = contract interest still owed. So the Outstanding totals on the reports = contract balance.
- Fixed: status follows the contract arrears (arrears / active).
- **Reducing Balance** mortgages work as before (interest on the capital left).
- New repair command `php artisan mortgage:repair-fixed-interest` (dry run; `--details` lists every payment; `--apply` saves). It re-splits all payments of Fixed mortgages by the same rule and fixes the stored balances. Running it twice changes nothing.

**Files**
- `backend/app/Http/Controllers/Api/MortgageController.php`
- `backend/app/Console/Commands/RepairMortgageFixedInterest.php`

- Mortgages page Summary: the "Total outstanding" note now says "still owed (capital + interest)".
- Applied on this database 2026-12-29 (backup `backend/storage/app/backups/mortgage_fixed_interest_20261229_183129.sql`): 35 payments and 4 mortgages fixed; a second run changed nothing. Payment of #6 on 2026-12-25 is now profit 11,745.00 + capital 8,755.00. Month profit (December) 166.45 → 11,745.00.

**Files (also)**
- `frontend/app/dashboard/mortgages/page.tsx`

**You need to do**
- On the live server: back up `mortgage_payments` and `mortgages`, then run `php artisan mortgage:repair-fixed-interest` (check), then with `--apply`, then `php artisan cache:clear`.
- Past months' mortgage profit in reports will go up (about +87,000 in total for these 4 mortgages). If staff commission is based on company profit, payroll worked out for those months may change if it is recalculated.

## 2026-12-29 – Finance collections: officers see only their own finances

**Problem**
- On Finance → Collections every user saw every finance. A field officer had to search the whole list to find their own customers.

**What we changed**
- The Collections page now asks the server for the logged-in user's finances. The server decides; the browser cannot widen it.
- Who sees **all** finances (of their branch): admins and directors, and office staff who collect at the counter – Cashier, Accountant, Branch Manager (role or designation).
- **Everyone else** (for example Field Collection Officers) sees only finances where they are the **responsible officer** or the **branch manager**. A blue note at the top says so. If nothing is assigned, the page says to ask the manager.
- The "Amount To Be Collected Today" report uses the same rule, so Cashier and Accountant now see all finances there too.
- Other pages that list finances (approvals, customers, reports) are not changed.
- Posting a payment is not blocked by this rule (Office Collections still works for everyone as before).

**Files**
- `backend/app/Http/Controllers/Api/FinanceController.php`
- `frontend/app/dashboard/finance/collections/page.tsx`

**You need to do**
- Set the **Responsible officer** on each finance (Issue Finance, or edit the finance). Today all 75 active finances have the same officer (EMP0013), so field officers will see an empty list until finances are assigned to them.

## 2026-12-29 – New report: Finance / Lease Amount To Be Collected Today

**Problem**
- Microfinance had a "Loan Amount To Be Collected Today" report, but Finance / Leasing did not.
- Staff need to see only the finances that are theirs.

**What we changed**
- New report page: Finance → Reports → "Finance / Lease Amount To Be Collected Today".
- **Who sees what (checked on the server, the browser cannot change it):**
  - Admins and directors see every finance, with an "Officer" filter.
  - Everyone else sees only the finances assigned to their own account: they are the responsible officer, or the branch manager of the finance. A user with no assigned finances sees an empty list.
- **How the amounts are worked out (position at the start of the day):**
  - Leasing: from the contract schedule. Installment due today + earlier unpaid installments (minus money paid ahead), never more than the customer still owes.
  - Speed Draft: due when its due date has come. The month's interest + unpaid interest that was added to the draft value.
  - Paid today = payments on that date. Still to collect = to collect − paid today.
- Filters: date, officer (admins), type, product, status, search. Option to also show finances that have arrears but nothing due on the date.
- CSV and PDF download.
- Read-only report. No data changed.

**Files**
- `backend/app/Http/Controllers/Api/FinanceController.php` (new `dueTodayReport`)
- `backend/routes/api.php` (new route `GET /api/finances/reports/due-today`)
- `frontend/app/dashboard/finance/reports/leasing-due-today/page.tsx` (new)
- `frontend/app/dashboard/finance/page.tsx` (new card in Reports)

---

## 2026-12-29 – Due Today report: filter by loan product

**Problem**
- The Due Today report could filter by loan type, but not by loan product.

**What we changed**
- Added a "Loan Product" filter next to "Loan Type".
- The product list shows only products in the report. When a loan type is picked, it shows only that type's products.
- Changing the loan type, or pressing Reset, sets the product back to "All Products".
- The chosen product is printed on the CSV and PDF downloads.
- Totals and the "by officer" table follow the filter. No numbers or data changed.

**Files**
- `frontend/app/dashboard/microfinance/reports/due-today/page.tsx`

---

## 2026-12-29 – New document: software overview and features

**Problem**
- There was no single document that explains what the software is and what it can do.

**What we changed**
- Added a new document with an overview, who uses the system, every module and its features, the night jobs, safety rules and the technology used.
- The document calls the software a "fintech solution". It does not use the word "microfinance". The loan module is called "Loans".
- No code or data changed.

**Files**
- `document/SOFTWARE_OVERVIEW.md`

---

## 2026-12-28 – Repayment report: 5 empty rows under each center

**Problem**
- The center-based repayment sheet had no space to write extra lines by hand.

**What we changed**
- Added 5 empty rows under each center, after the "Center Total" row.
- The rows show on the screen table and in the downloaded PDF.
- The CSV download is not changed (it is for data, not for printing).
- No numbers or totals changed.

**Files**
- `frontend/app/dashboard/microfinance/reports/repayment/page.tsx`

---

## 2026-12-28 – Saara AI: new design, modes, and customer privacy fix

**Problem**
- The AI assistant page needed the new "Saara AI" design.
- Privacy problem: every question sent the 12 newest customers' names, NIC numbers, phone numbers and emails to OpenAI. Customer lookups also sent one customer's full details, income and credit score. Employee names and emails, today's loan customer names, and the staff user's name and email were sent too. This broke the rule "customer data must never go to an outside service".

**What we changed**
- New page design: "Work with SaaraAI" header, Ask Assistant box with 4 modes (Help, Document, Graph, Detail Finder), and a Quick Starter list. Ctrl + Enter sends.
- Document answers show headings, lists and bold text. Graph answers are drawn as a flow chart (Mermaid, safe "strict" mode) with a Show code button. Every answer has a Copy button.
- The chat is kept in this browser only (last 40 messages). "New chat" clears it.
- Server: names, NIC, phone, email, income and credit score are removed before anything is sent to OpenAI. Saara AI now refers to people by their code (customer code, employee code, loan code).
- Server: NIC numbers, phone numbers and emails typed in a question are replaced with "[hidden …]" before sending. The record lookup still works, because it runs inside our server with the original text.
- Server: dates in the AI data now use the business time zone (Asia/Colombo).
- Sidebar and dashboard card renamed from "AI Assistant" to "Saara AI".

**Checks**
- Built the exact data that would be sent for 4 test questions (customer by code, customer by NIC, employee by code, today's loans). Checked it against 294 real names, NIC numbers, phones and emails: 0 found. The lookups still matched the right records.
- No message was sent to OpenAI during the checks.

**Files**
- `backend/app/Http/Controllers/Api/AiAssistantController.php`
- `frontend/app/dashboard/assistant/page.tsx`
- `frontend/app/components/DashboardSidebar.tsx`
- `frontend/app/dashboard/page.tsx`
- `frontend/package.json`, `frontend/package-lock.json` (new package: `mermaid`)

**You need to do**
- On the live server run `npm install` in `frontend/` (new package `mermaid`), then build as usual.
- Saara AI can no longer read out a customer's phone or NIC. Staff open the customer record using the code it gives.
- Names typed in a question are still sent (they cannot be detected safely). Ask staff to use customer codes in questions.

---

## 2026-12-28 – Company Settings: close button on every card

**Problem**
- Inside the Company Settings tabs, the cards could not be closed. Only the tabs, banner and KPI cards had an X.

**What we changed**
- Every card inside every tab now has a small X on its top-right corner (29 cards). Examples: Company logo, Holiday list, Saved penalty rules, Night arrears jobs, System access, Backups, Danger zone, SMS and WhatsApp gateway settings.
- The X sits on the outside corner, so it never covers the card's own buttons.
- A closed card is saved per user as `company_settings_widget_card_<name>`. It only hides the card. It does not block any page.
- The X buttons disappear in Fix widgets mode. Closed cards come back with "Restore hidden widgets" on the Widget Controls page.
- `document/WIDGETS_AND_PAGE_ACCESS.md` updated.

**Files**
- `frontend/app/dashboard/company-settings/page.tsx`
- `document/WIDGETS_AND_PAGE_ACCESS.md`

---

## 2026-12-28 – Widget Controls: own page in the sidebar

**Problem**
- "Restore hidden widgets" and "Fix widgets" were inside Company Settings → System admin. If Company Settings or that tab was hidden, nobody could restore widgets from there. So the System admin tab had no close button.

**What we changed**
- New page **Widget Controls** (`/dashboard/widget-controls`), linked in the sidebar under System.
- It has "Restore hidden widgets" and "Fix widgets", both still needing admin email + password.
- It also shows how many widgets you hid, how many pages they block, and a list of your hidden widgets with the page each one blocks.
- The page is never blocked and its sidebar link is never hidden, so restoring is always possible.
- Company Settings: the controls are removed. System admin now shows a short note with an "Open Widget Controls" button.
- Company Settings: every tab can now be closed, System admin included. If all tabs are hidden, the page shows a button to open Widget Controls.
- `document/WIDGETS_AND_PAGE_ACCESS.md` updated.

**Files**
- `frontend/app/dashboard/widget-controls/page.tsx` (new)
- `frontend/app/dashboard/company-settings/page.tsx`
- `frontend/app/components/DashboardSidebar.tsx`
- `frontend/lib/widgetRouteAccess.ts`
- `document/WIDGETS_AND_PAGE_ACCESS.md`

---

## 2026-12-28 – Widgets: closed widget blocks its page, safer server rules

**Problem**
- Closing a report card on the Reports hub hid the card, but the report page still opened by typing its URL.
- Only an admin should show a hidden widget again, but the server let any user do it by calling the API from the browser. That also re-opened blocked pages.
- The page check could be skipped with URL tricks such as `/dashboard/HRM/` or `/dashboard//hrm`.
- If the widget server call failed, every blocked page opened.
- Any user could read another employee's hidden widget list.
- The admin email + password forms for widgets had no limit on tries.

**What we changed**
- One shared check (`frontend/lib/widgetRouteAccess.ts`) decides if a page is blocked. The dashboard layout uses it on every page change.
- Closing a page-link widget blocks its page: main dashboard module and setting cards (as before) and now also Reports hub report cards.
- Banners, KPI cards, tabs and other page parts only hide that part. They never block the page.
- The page address is cleaned before the check (case, `?`, `#`, double or end slashes, `%2F`), so URL tricks do not work.
- If the server cannot be reached, the last widget list from this browser tab is used, so blocked pages stay blocked. The list is cleared on logout.
- Server: showing a hidden widget again is refused (403) for users who are not admin. Hiding is still allowed for everyone.
- Server: widget names and saved page paths are checked. Bad values are refused or not saved.
- Server: only admins can see another employee's hidden widgets.
- Server: widget restore and admin approval allow 10 tries per minute.
- New document `document/WIDGETS_AND_PAGE_ACCESS.md` explains the whole feature.

**Checks**
- Real hidden widgets of a user tested: blocked pages stay blocked, including URL tricks; `/dashboard` and pages with only page-part widgets hidden stay open.
- Non-admin "show again" refused with 403. Hidden rows before and after the test: 22 / 22 (test was rolled back, no data changed).
- No report cards are hidden by anyone today, so no user loses a page after this update.

**Files**
- `frontend/lib/widgetRouteAccess.ts` (new)
- `frontend/app/dashboard/layout.tsx`
- `frontend/lib/logout.ts`
- `backend/app/Http/Controllers/Api/UserDashboardWidgetController.php`
- `backend/routes/api.php`
- `document/WIDGETS_AND_PAGE_ACCESS.md` (new)

**You need to do**
- Closing a widget hides screens only. To stop a person from using a module, change their role or permissions.

---

## 2026-12-28 – Company Settings page: hide/show widgets

**Problem**
- Every other dashboard page lets users hide widgets with an X button. The Company Settings page did not.

**What we changed**
- The top banner (hero), the whole KPI row, and each KPI card (Companies, Templates, Holidays, System) now have an X button to hide them.
- Hidden widgets are saved per user, the same way as on the other pages.
- The X buttons disappear when "Fix widgets" mode is on.
- "Restore hidden widgets" now also shows the hidden widgets on this page again straight away.
- Each settings tab (Company profile, Company accounting, Document templates, Global holidays, Panelty settings, Transfer loans, SMS gateway, WhatsApp gateway, Connect device, Arrears checker) has a small X to hide that tab.
- The **System admin** tab could not be hidden at first (it held "Restore hidden widgets"). Changed later the same day: see "Widget Controls: own page in the sidebar".
- If the open tab is hidden, the page opens the first tab that is still shown.

**Files**
- `frontend/app/dashboard/company-settings/page.tsx`

---

## 2026-12-27 – Branches page: Business Summary for all branches

**Problem**
- The Branches page listed the branches but gave no business-wide picture. You had to open each branch to see its numbers.

**What we changed**
- New "Business Summary" on the Branches page, below the stat cards. It uses the same cards and sections as the Branch Snapshot (Overall, Income & Expenses, Microfinance, Finance / Leasing, Mortgage, Savings & Deposits), with all branches added together.
- New "Branch Comparison" table: one row per branch with running loans, outstanding, asset value, arrears, month collection, month income, month expenses, net profit and savings held, plus a total row. Click a branch name to open that branch.
- New API: `GET /api/reports/business-snapshot`. Admins see all branches. Other users see only their own branch.
- The business totals are built by adding the branch snapshots, so they always equal the sum of the branches. With one branch today, all 89 figures match the branch snapshot exactly.
- The snapshot component moved to `frontend/app/components/BranchSnapshot.tsx` so both pages share it.

**Files**
- `backend/app/Http/Controllers/Api/AccountingOverviewController.php`
- `backend/routes/api.php`
- `frontend/app/components/BranchSnapshot.tsx` (moved from `app/dashboard/branches/[id]/BranchSnapshot.tsx`)
- `frontend/app/dashboard/branches/page.tsx`
- `frontend/app/dashboard/branches/[id]/page.tsx`

---

## 2026-12-27 – Branch page: overall Branch Snapshot (all products, income and expenses)

**Problem**
- The branch page had no overall picture of the branch. You had to open Microfinance, Finance, Mortgage, Savings and Accounting one by one.
- While checking the numbers we found a bug: 7 new running Microfinance loans (approved 15–25 Dec, no payments yet) had an empty capital field (`loan_balance`). Approving a loan never filled it in. So the server reports counted their capital as 0, and the branch asset value, Loan Receivable and PAR were 704,800.00 too low. The Microfinance page showed the right value (10,126,248.66) because it used a fallback.

**What we changed**
- New "Branch Snapshot" at the top of the branch page, in the same card style as the Microfinance summary:
  - **Overall**: total outstanding, asset value, month collection and arrears for all loans; month income, month expenses, month net profit; savings & deposits held.
  - **Branch Income & Expenses**: income this month (interest, penalty, processing fees, other) and expenses this month (salaries, office, fuel, marketing, refunds). Same rules as the Accounting Overview. A warning shows when no expenses are recorded.
  - **Microfinance**, **Finance / Leasing**, **Mortgage**: total outstanding, today and month collection, asset value, imagine profit, today and month profit, arrears. These are the same figures as each product's own summary page.
  - **Savings & Deposits**: balance by account type, month deposits, withdrawals, net inflow and interest credited.
- New API: `GET /api/companies/{id}/branch-snapshot`. Non-admins can see only their own branch.
- Root-cause fix: approving a Microfinance loan now sets its capital (`loan_balance`) = loan amount − capital already collected.
- Reports (PortfolioTotals, PAR) now use loan amount − capital collected when the capital field is empty, the same as the Microfinance page.

**Checked (27 Dec 2026)**
| Figure | Value |
|---|---|
| MF outstanding | 13,595,289.40 (same as MF page) |
| MF asset value | 10,126,248.66 (same as MF page; was 9,421,448.66 in reports) |
| Finance outstanding | 8,337,371.66 (same as Finance page) |
| Mortgage outstanding | 558,173.58 (same as Mortgage page) |
| Month income | 611,616.06 = MF 472,740.22 + Finance 138,709.39 + Mortgage 166.45 |
| Month expenses | 0.00 (none recorded) |
| Savings & deposits held | 57,185,841.96 (497 accounts) |
| Loan receivable | 17,032,835.34 (was 16,328,035.34) |

**Files**
- `backend/app/Http/Controllers/Api/AccountingOverviewController.php`
- `backend/routes/api.php`
- `backend/app/Services/Reports/PortfolioTotals.php`
- `backend/app/Services/Microfinance/ParReport.php`
- `backend/app/Http/Controllers/Api/Microfinance/LoanRequestController.php`
- `frontend/app/dashboard/branches/[id]/BranchSnapshot.tsx` (new; later moved to `frontend/app/components/BranchSnapshot.tsx`)
- `frontend/app/dashboard/branches/[id]/page.tsx`

**You need to do**
- Data repair waiting for approval: `php artisan microfinance:repair-loan-data`. The dry run shows it would fill in capital on the 7 loans (+704,800.00) and clear leftover arrears on 17 paid-off loans (−169,599.98).

---

## 2026-12-26 – Wallet: accountant can approve own deposit saved before the new rule

**Problem**
- The accountant's deposit #2 (7,854,888.46 to BOC Bank) still showed "Waiting for accountant".
- It was made at 18:04 Sri Lanka time, two minutes before the "accountant deposits go straight to the bank" rule went live (18:06). So it was saved as waiting, and the accountant could not approve it, because nobody could approve their own request.

**What we changed**
- The accountant may now approve or reject a deposit from their own wallet. This matches the owner decision that the accountant's deposits need no approval. New accountant deposits still go straight to the bank.
- The normal approval checks still run, and the wallet must still hold the cash.
- Extra guard: moving an accepted handover into the Cash / Main account is refused if that cash is already in a waiting deposit or handover from the receiver's wallet. So the same cash cannot go to both the bank and the cash account.
- No data was changed by hand.

**Files**
- `backend/app/Http/Controllers/Api/HR/EmployeeController.php`

**You need to do**
- The accountant opens My Wallet → "Requests Waiting for Your Acceptance" and approves deposit #2. Then the wallet goes to 0.00 and BOC Bank goes from 235,637.37 to 8,090,525.83.
- Owner question: handover #1 (7,854,888.46 from EMP0010 to the accountant) still shows "waiting for accountant" to move into the Cash account. That cash is going to the bank through deposit #2 instead. After deposit #2 is approved, handover #1 cannot be moved, because the wallet will be empty. Decide whether to mark it as finished via deposit #2.

---

## 2026-12-26 – Wallet: accountant's own bank deposits go straight to the bank

**Problem**
- When the accountant deposited cash from their own wallet, the deposit waited for approval. Nobody can approve their own request, so it needed someone else.

**What we changed** (owner decision 2026-12-26)
- A bank deposit made by the accountant from their own wallet needs no approval now.
- It is saved as approved straight away. The wallet goes down and the bank account goes up at once.
- The record notes "Deposited directly by the accountant (no approval needed)" and keeps the accountant's name and the time.
- The deposit pop-up tells the accountant that the money goes straight into the bank account.
- Everyone else's bank deposits still wait for the accountant's approval.

**Checked**
| User | Their deposit |
|---|---|
| Accountant | Straight to the bank |
| Branch Manager | Waits for accountant |
| Managing Director | Waits for accountant |
| Field Collection Officer | Waits for accountant |

**Files**
- `backend/app/Http/Controllers/Api/HR/EmployeeController.php`
- `frontend/app/dashboard/wallet/page.tsx`

---

## 2026-12-26 – Cash Handover: accountant added to the receiver list

**Problem**
- In the Cash Handover pop-up, the "Manager" list showed only managers. The accountant could not be chosen to receive cash.

**What we changed**
- The list now shows staff with a user login whose designation or role is Branch Manager (including Assistant Branch Manager), Bank / Regional Manager, Head Office, or **Accountant**.
- Inactive staff are no longer listed.
- Each name now shows the job title, for example "K.A. Ajantha Kumari (EMP0003) – Accountant".
- The field is now called "Receiver (Branch Manager / Accountant)".
- After the receiver accepts the cash, the accountant still has to approve moving it into the Cash / Main account. If the accountant received the cash, an admin approves that step, because nobody approves their own request.

**Checked**
- Branch receivers now listed: H.K. Nandana Wijerathna (Branch Manager), K.A. Ajantha Kumari (Accountant), A. Pasindu Madushanka De Silva (Assistant Branch Manager).
- Deposit #1 (2,387,252.00) was approved by the accountant: the wallet went to 0.00 and Coomercial Bank Account went from 573,265.00 to 2,960,517.00.

**Files**
- `backend/app/Http/Controllers/Api/HR/EmployeeController.php`
- `frontend/app/dashboard/wallet/page.tsx`

---

## 2026-12-26 – Wallet page: accountant sees and approves waiting bank deposits

**Problem**
- The accountant opened My Wallet and did not see the waiting deposit. The "Requests Waiting for Your Acceptance" box was shown only to admins and managers, and it listed only cash handovers.

**What we changed**
- The box is now shown to the accountant too.
- It lists waiting bank deposits: date, requested by, bank account, amount, note, with **Approve** and **Reject** (reject needs a reason; the cash stays in the wallet).
- People who may not approve (for example the person who made the deposit) see the reason instead of the buttons.
- The same deposits can still be approved on Accounting → Payment Receive & Transfer.

**Files**
- `frontend/app/dashboard/wallet/page.tsx`

---

## 2026-12-26 – Wallet: accountant must approve money going into bank / cash / main accounts

**Problem**
- A wallet bank deposit was approved by the branch manager or any admin. The accountant could not even see it.
- The person who made a deposit could approve it themselves. Example: the Managing Director made deposit #1 (2,387,252.00) and could approve it.
- When a manager accepted a cash handover, the money moved into the branch Cash / Main account straight away, with no accountant check.
- The wallet page did not show that a deposit was still waiting. The 2,387,252.00 deposit looked finished, but the bank balance had not changed.
- Staff could send several requests for the same cash. Only cash in hand was checked, not cash already in waiting requests.

**What we changed** (owner decision 2026-12-26)
- Wallet bank deposit: the accountant approves or rejects it on Accounting → Payment Receive & Transfer. The bank balance changes only after approval.
- Cash handover: the manager still accepts the cash into their wallet. Moving it into the branch Cash / Main account now waits for the accountant. It is no longer automatic.
- Nobody can approve a request they are part of (the person who made it, the wallet owner, or the manager holding the cash).
- A system admin can approve only when the branch has no other active accountant.
- An accountant of the main branch (head office) covers all branches.
- Payment Receive page: the Accept button shows only for the person allowed to approve. Others see the reason. Deposits now have a Reject button with a reason. The cash stays in the wallet.
- Wallet page:
  - Recent Deposits has a Status column: Waiting for accountant / Added to bank / Rejected (with reason).
  - The Cash Vault shows the amount waiting for approval and the cash you can still use.
  - Handovers show "Waiting for manager", "Received · waiting for accountant" or "Complete".
- A new deposit or handover cannot be more than cash in hand minus requests still waiting.
- No data was changed. Deposit #1 (2,387,252.00) is still waiting for the accountant.

**Checked**
| User | Sees deposit #1 | Can approve |
|---|---|---|
| Accountant | Yes | Yes |
| Branch Manager | No | No |
| Managing Director (made it) | Yes | No – own request |
| Super Admin | Yes | No – an accountant exists |

**Files**
- `backend/app/Http/Controllers/Api/HR/EmployeeController.php`
- `frontend/app/dashboard/accounting/payment-receive/page.tsx`
- `frontend/app/dashboard/wallet/page.tsx`

**You need to do**
- Ask the accountant to open Accounting → Payment Receive & Transfer and accept or reject deposit #1 (2,387,252.00 to Coomercial Bank Account).

---

## 2026-12-26 – Login page: new fintech background video

**Problem**
- You asked for a new background video on the login page.

**What we changed**
- The login page now plays the new fintech video as its background. It is muted and loops.
- A dark layer sits on top so the text stays easy to read.
- If the video cannot play, or a user's computer is set to reduce motion, the page shows the dark gradient instead.
- The video file was renamed from `public/Animate_fintech_corporate_backgr…_53b87f2a_1080p.mp4` to `public/videos/login-background.mp4`. The old name had a "…" character, which does not work well in web addresses.
- The drifting glow animation was removed. The data protection points still appear one after another.

**Files**
- `frontend/app/page.tsx`
- `frontend/app/globals.css`
- `frontend/public/videos/login-background.mp4` (moved)

**You need to do**
- Copy `frontend/public/videos/login-background.mp4` to the live server when you deploy.

---

## 2026-12-26 – Login page: background video replaced with a simple animation

**Problem**
- The login page played a background video. It was not wanted.

**What we changed**
- Removed the video.
- New plain background: a dark gradient with two soft green glows that drift slowly.
- The sign-in box fades in once, and the data protection points appear one after another.
- If a user's computer is set to reduce motion, all movement stops.
- The page also loads faster now, because the video is no longer downloaded.

**Files**
- `frontend/app/page.tsx`
- `frontend/app/globals.css`

**You need to do**
- Nothing is required. The old video file `frontend/public/videos/12716-241674181_medium.mp4` is no longer used. You can delete it if you like.

---

## 2026-12-26 – Login page: new standard design with data protection notes

**Problem**
- The login page was a plain small box. It did not tell staff how their data and customer data are protected.

**What we changed**
- New two-part design. On large screens the sign-in form is on the right. On the left a panel, "How we protect your data", lists the real protections:
  - Passwords are stored only in hashed form. No one can read them.
  - Too many wrong sign-ins are blocked for a short time (10 tries per minute).
  - Each user sees only what their role allows.
  - Deletions and important money changes are recorded in an activity log.
  - Signing out ends the session on the server.
- On phones the form comes first and the protection list is below it.
- Added a show / hide password eye button, a "Caps Lock is on" warning and a loading spinner.
- Added a clear message when sign-in is blocked for too many tries.
- Added an "Authorised staff only" notice: do not share your password, staff will never ask for it, and sign out on shared computers.
- The page lists only protections the system really has. It does not claim two-step sign-in or automatic sign-out after a set time, because the system does not have them.
- The login itself works the same as before.

**Files**
- `frontend/app/page.tsx`

---

## 2026-12-26 – Login page: unsafe "Forgot your password?" removed

**Problem**
- The login page had a "Forgot your password?" link. It let anyone type any user's email and set a new password, with no code and no email check.
- So anyone who knew a staff email could take over that account, including admin accounts.

**What we changed**
- Removed the link and the reset pop-up from the login page. In its place: "Forgot your password? Please ask your system administrator to reset it."
- Removed the open `/api/forgot-password` route and its code on the server. It now returns 404.
- To reset a password, an admin opens HRM → Employees, edits the employee and types a new password.

**Files**
- `frontend/app/page.tsx`
- `backend/routes/api.php`
- `backend/app/Http/Controllers/AuthController.php`

**You need to do**
- Deploy this to the live server soon, because the open route is live there now.
- After deploying, run `php artisan route:clear`.
- Check the live server's web access log for `POST /api/forgot-password`. If you find calls you do not know about, tell the users of those accounts and reset their passwords.

---

## 2026-12-26 – Reports folder: accuracy check of all reports

**Problem**
We checked every report in the Reports menu against the real data. These were wrong:
- Branch Collection, Branch Performance, Branch Repayment, Overall Credit Summary and Top Management showed different "outstanding" figures for the same loans. Some counted paid-off micro credit loans. Mortgage outstanding was left out of the total.
- Finance "transactions" counted rows with 0 payment (43 instead of 25 real payments).
- Branch Performance charges counted every loan ever made, not only loans issued in the chosen period.
- Interest Income and the Accounting Overview counted deleted micro credit payments (316.66). They also counted mortgage interest twice (166.45).
- Cash Flow counted only paid-off micro credit loans as money paid out. Cash Flow, Loan Disbursement, Income & Expense and the General Ledger also counted rejected finance contracts (4 contracts, 400,000).
- Loan Receivable used its own outstanding rule and showed wrong days overdue. It did not match the PAR reports.
- The Employee Hierarchy report did not open for top-level users (server error).

**What we changed**
- New shared calculator `PortfolioTotals`. All branch and overview reports now use the same rule:
  - Micro credit: owes = refundable − collected, active (`approved`) loans only.
  - Finance: still owed on active contracts.
  - Mortgage: capital owed + interest due on running mortgages.
- Mortgage outstanding is now in the totals. Branch Collection has a new Mortgage "Pend." column (screen, CSV and PDF), so each row adds up.
- Finance transactions count real payments only.
- Branch Performance charges count only loans issued in the period.
- Interest: deleted payments are left out, and mortgage interest is counted once.
- Cash Flow, Disbursement, Income & Expense and the General Ledger count issued loans only. Rejected contracts are left out.
- Loan Receivable takes its rows from the Finance, Micro credit and Mortgage PAR reports. Outstanding = capital owed.
- The Employee Hierarchy report works again.
- These are display changes only. No data was changed.

**Checked figures (1–26 Dec 2026)**
| Report | Figure |
|---|---|
| Collected (all products) | 2,414,460.00 |
| Total outstanding | 22,490,834.64 |
| Total arrears | 5,422,356.25 |
| Profit (interest + penalty) | 611,616.06 |
| Loan receivable (capital) | 16,328,035.34 |
| Loans paid out | 2,897,000.00 (54 loans) |
| Team wallets | 15,256,568.21 |

**Files**
- `backend/app/Services/Reports/PortfolioTotals.php` (new)
- `backend/app/Http/Controllers/Reports/BranchCollectionReportController.php`
- `backend/app/Http/Controllers/Reports/BranchPerformanceReportController.php`
- `backend/app/Http/Controllers/Reports/BranchRepaymentReportController.php`
- `backend/app/Http/Controllers/Reports/EmployeeHierarchyReportController.php`
- `backend/app/Http/Controllers/Api/FinanceController.php`
- `backend/app/Http/Controllers/Api/AccountingReportsController.php`
- `backend/app/Http/Controllers/Api/AccountingOverviewController.php`
- `frontend/app/dashboard/reports/branch-collection/page.tsx`

**You need to do**
- Owner questions are still open: repayment rate meaning, which charges count as income, and the accounting books (General Ledger, Cash Book, Bank Book, Balance Sheet). No change was made to these.
- 17 paid-off micro credit loans still hold arrears (169,599.98 in total). You can fix them with the Arrears Checker in Company Settings after you check them.

---

## 2026-12-26 – Mortgage arrears and portfolio reports: correct due dates and days overdue

**Problem**
- The Arrears report showed "Days Overdue" and "Due Date" from the saved mortgage due date. That date comes from schedule rows that were dated from the entry day, so it was wrong (for example 25 days instead of 278 days).
- The report used the server (UTC) date, not the Sri Lanka business date.

**What we changed**
- The Arrears report now works out dates from the contract (start date + one period for each installment), the same rule used for arrears.
- New columns: Oldest Unpaid, Next Due, and installments late. Days Overdue counts from the oldest unpaid installment.
- The date filter on the Arrears report now filters by the oldest unpaid date.
- The Portfolio report "Due Date" column is now "Next Due" from the contract.
- This is display only. No data was changed.
- The Mortgage Collection report now shows the transactions as a table only. The card view and the Cards / Table switch were removed.
- The Mortgages page: the "Charge Summary" box was removed. A "Reports" section was added (same style as Finance) with links to the Arrears, Collection, Profit and Portfolio reports and the Mortgage Report Center.

- New Mortgage PAR (Portfolio at Risk) report: running mortgages, late = has arrears, days late from the oldest unpaid contract installment, capital owed = same figure as the Mortgages Summary. Buckets 1-30, 31-90, over 90 days; PAR 1, 30, 90 %. Charts, CSV and PDF. Card added to the Mortgages page Reports section and a link in the Report Center.
**Files**
- `backend/app/Http/Controllers/Api/MortgageController.php`
- `frontend/app/dashboard/mortgages/reports/arrears/page.tsx`
- `frontend/app/dashboard/mortgages/reports/portfolio/page.tsx`
- `frontend/app/dashboard/mortgages/reports/collection/page.tsx`
- `frontend/app/dashboard/mortgages/page.tsx`
- `frontend/app/dashboard/mortgages/reports/par/page.tsx` (new)
- `frontend/app/dashboard/mortgages/reports/page.tsx`
- `backend/routes/api.php`

---

## 2026-12-26 – Finance / Leasing Outstanding Customers report

**Problem**
- Microfinance had an Outstanding Customers report, but Finance / Leasing did not.

**What we changed**
- New report: Finance → Reports → **Finance / Leasing Outstanding Customers** (ninth card).
- The list shows every active finance that still owes money (balance more than 0), largest first.
- Still owed = balance after payments. Capital owed = the same figure as the Summary "Asset value" and the PAR report. Arrears = the arrears saved on each finance. Days late = the same calculation as the PAR report.
- Paid in period: payments in the chosen day or date range (Today, Yesterday, Last 7 days, This month). Default is today. Future dates are not allowed.
- Show: all outstanding, in arrears, not paid in the period, paid in the period, or contract ended but still owes.
- Summary charts: Leasing vs Speed Draft, still owed by officer, and still owed by product. The table has a total line.
- Filters: type, product, officer, and search. You can download the report as CSV or PDF.
- Checked on 2026-12-26 against the database (all match):

  | Figure | Value |
  |---|---|
  | Outstanding finances | 75 (72 customers) |
  | Still owed | 8,337,371.66 |
  | Capital owed | 6,358,239.24 (same as the Summary "Asset value") |
  | Arrears | 867,559.29 |
  | Paid Dec 1 – 26 | 352,640.00 (25 payments, same as the Collection report) |
  | Contract ended, still owes | 10 finances |

**Files**
- `backend/app/Http/Controllers/Api/FinanceController.php` (`outstandingReport`)
- `backend/routes/api.php` (GET `finances/reports/outstanding`)
- `frontend/app/dashboard/finance/reports/leasing-outstanding/page.tsx` (new)
- `frontend/app/dashboard/finance/page.tsx` (report card)

**You need to do**
- Nothing.

---

## 2026-12-26 – Finance / Leasing Repayment Report

**Problem**
- Microfinance had a Repayment report, but Finance / Leasing did not. There was no single view of how well each finance is being repaid.

**What we changed**
- New report: Finance → Reports → **Finance / Leasing Repayment Report** (seventh card).
- Rules (they use the saved arrears, the same as the PAR, Not Paid and Active Member reports):
  - Should have paid by today = paid + arrears.
  - On-time % = paid ÷ should have paid. A finance with no arrears (or paid ahead) is 100%.
  - Progress % = paid ÷ contract total.
  - Rating: Excellent = no arrears, Good = on-time 90% or more, Watch = 70% to 90%, Critical = under 70%. The owner can change these levels.
  - Days late = same calculation as the PAR report (now shared code, so both always agree).
  - Month: the payments (amount and count) for each finance in the chosen month. Deleted payments do not count.
- Finances: Active (default), Settled, or both.
- Summary charts: still owed by rating, on-time % for Leasing vs Speed Draft, and month payments by officer. A rating table under the charts can be clicked to filter the list.
- Filters: month, type, product, officer, rating, and search. You can download the report as CSV or PDF.
- PAR report: the days-late code moved into one shared function. Its numbers did not change (checked: 26 late, PAR 1+ 40.47%).
- Checked on 2026-12-26 against the database:

  | Figure | Value |
  |---|---|
  | Active finances | 75 |
  | Paid | 5,448,845.00 |
  | Arrears | 867,559.29 |
  | On-time repayment | 86.26% |
  | Ratings | Excellent 49, Good 9, Watch 7, Critical 10 |
  | Paid in December 2026 | 352,640.00 (25 payments, same as the Collection report) |
  | Paid in November 2026 | 515,125.00 (45 payments) |

**Files**
- `backend/app/Http/Controllers/Api/FinanceController.php` (`repaymentReport`, shared `financeDaysLate`, `parReport` uses it)
- `backend/routes/api.php` (GET `finances/reports/repayment`)
- `frontend/app/dashboard/finance/reports/leasing-repayment/page.tsx` (new)
- `frontend/app/dashboard/finance/page.tsx` (report card)

**You need to do**
- Check the rating levels (90% / 70%). Tell us if you want other levels.

---

## 2026-12-26 – Finance / Leasing Disbursement Report

**Problem**
- Microfinance had a Loan Disbursement report, but Finance / Leasing did not.

**What we changed**
- New report: Finance → Reports → **Finance / Leasing Disbursement Report** (sixth card).
- It lists the finances started (start date) in the chosen period. Quick buttons: This month, This year, All time.
- Status: "Issued" (active + settled) by default, the same as the Charges report. You can also choose Active, Settled, Rejected (not paid out) or All.
- Disbursed = financed amount. This is the same figure the accounting expense summary uses. Charges are shown in their own column and are not taken off. The system does not record whether charges were taken from the payout.
- Each row shows: date, customer, NIC, officer, type and product, vehicle, disbursed (and down payment), charges, rate and term, installment, contract, paid, still owed (and arrears), status. A total line is at the bottom.
- Summary charts: disbursed over time (by day, or by month for long periods), Leasing vs Speed Draft, by product, and by officer.
- Filters: type, product, officer, and search. You can download the report as CSV or PDF.
- Checked on 2026-12-26 against the database (all match):

  | Period | Finances | Disbursed | Charges |
  |---|---|---|---|
  | This month (issued) | 13 | 1,030,000.00 | 58,150.00 |
  | All time (issued) | 75 | 8,928,190.00 | 537,395.00 |
  | All time (all statuses) | 79 | 9,328,190.00 | 559,395.00 |

**Files**
- `backend/app/Http/Controllers/Api/FinanceController.php` (`disbursementReport`)
- `backend/routes/api.php` (GET `finances/reports/disbursements`)
- `frontend/app/dashboard/finance/reports/leasing-disbursement/page.tsx` (new)
- `frontend/app/dashboard/finance/page.tsx` (report card)

**You need to do**
- Tell us if charges are taken off the money given to the customer. If they are, we can add a "Net paid out" column.

---

## 2026-12-26 – Finance / Leasing Not Paid Report

**Problem**
- Microfinance had a Not Paid Customers report, but Finance / Leasing did not. Staff had no follow-up list of finance customers who did not pay.

**What we changed**
- New report: Finance → Reports → **Finance / Leasing Not Paid Report** (fifth card, after the Active Member Report).
- Period: one day or a date range (quick buttons: Today, Yesterday, Last 7 days, This month). Default is today. Future dates are not allowed.
- The list shows active finances that started on or before the period end and have no payment in the period. Deleted payments do not count.
- "Due" = the finance has arrears, or its next installment date has come. By default the list shows due finances only. Choose "All not paid" to see every finance.
- To collect = the larger of the arrears and the installment that has come due. Arrears already include passed installments, so nothing is counted twice.
- Arrears and next due dates are today's figures, also when you choose an older date.
- Summary charts: Leasing vs Speed Draft, to collect by officer, and time since the last payment.
- Filters: type, product, officer, and search. You can download the report as CSV or PDF.
- Checked on 2026-12-26 against the database:

  | Period | Active | Paid | Not paid | Due | To collect |
  |---|---|---|---|---|---|
  | Today (Dec 26) | 75 | 0 | 75 | 31 | 896,065.06 |
  | Dec 1 – 26 | 75 | 25 | 50 | 28 | 884,374.50 |

**Files**
- `backend/app/Http/Controllers/Api/FinanceController.php` (`notPaidReport`)
- `backend/routes/api.php` (GET `finances/reports/not-paid`)
- `frontend/app/dashboard/finance/reports/leasing-not-paid/page.tsx` (new)
- `frontend/app/dashboard/finance/page.tsx` (report card)

**You need to do**
- Nothing.

---

## 2026-12-26 – Finance / Leasing Active Member Report

**Problem**
- Microfinance had an Active Member report, but Finance / Leasing did not.

**What we changed**
- New report: Finance → Reports → **Finance / Leasing Active Member Report** (fourth card, after the PAR Report).
- A member = a customer with at least one active finance. One line per member. Click a member to see each of their finances.
- Columns: customer, NIC, phone, officer, number of finances, financed, contract total, paid, still owed, arrears, next due date, last paid date.
- Still owed = balance after payments (`balance_amount`). Arrears = the arrears saved on each finance (same as the PAR report). A member is "in arrears" when any of their finances has arrears.
- Summary charts: still owed by members up to date vs in arrears, Leasing vs Speed Draft, and still owed by product.
- Filters: type, product, officer, payment state (up to date / in arrears), and search. You can download the report as CSV or PDF (one line per finance).
- Checked on 2026-12-26 against the database (all match):

  | Figure | Value |
  |---|---|
  | Active members | 72 (3 customers have 2 finances) |
  | Active finances | 75 (18 Leasing, 57 Speed Draft) |
  | Contract total | 13,353,184.12 |
  | Paid | 5,448,845.00 |
  | Still owed | 8,337,371.66 |
  | Arrears | 867,559.29 (25 members) |

**Files**
- `backend/app/Http/Controllers/Api/FinanceController.php` (`activeMembersReport`)
- `backend/routes/api.php` (GET `finances/reports/active-members`)
- `frontend/app/dashboard/finance/reports/leasing-active-members/page.tsx` (new)
- `frontend/app/dashboard/finance/page.tsx` (report card)

**You need to do**
- Nothing.

---

## 2026-12-26 – Finance / Leasing Portfolio at Risk (PAR) Report

**Problem**
- Microfinance had a PAR report, but Finance / Leasing did not. There was no way to see how much finance capital is at risk from late customers.

**What we changed**
- New report: Finance → Reports → **Finance / Leasing PAR Report** (third card, after the Charges Report).
- Rules (same as the microfinance PAR):
  - Active finances only. Settled finances are paid off.
  - A finance is late when its arrears are more than 0.
  - Days late = days since the oldest unpaid installment on the contract schedule. When the schedule does not fit the arrears, the days are estimated and marked "(est.)".
  - Capital owed = the same figure as the Summary "Asset value".
  - PAR % = capital owed on late finances ÷ all capital owed. PAR 1+, PAR 30+ and PAR 90+ are shown.
- Groups: Current, 1–30, 31–90, over 90 days late.
- Summary charts: capital by days late, Leasing vs Speed Draft PAR, and capital at risk by product. A table under the charts shows the same numbers.
- Filters: type (Leasing / Speed Draft), product, list (late only, all, or one group), and search. You can download the report as CSV or PDF.
- Checked on 2026-12-26 against the real data:

  | Figure | Value |
  |---|---|
  | Active finances | 75 |
  | Late finances | 26 |
  | Capital owed | 6,358,239.24 (same as the Summary "Asset value") |
  | Capital at risk | 2,573,390.20 |
  | PAR 1+ | 40.47% |

**Files**
- `backend/app/Http/Controllers/Api/FinanceController.php` (`parReport`, shared `financeCapitalOwed`)
- `backend/routes/api.php` (GET `finances/reports/par`)
- `frontend/app/dashboard/finance/reports/leasing-par/page.tsx` (new)
- `frontend/app/dashboard/finance/page.tsx` (report card)

**You need to do**
- Nothing.

---

## 2026-12-26 – New report: Finance / Leasing Charges Report

**Problem**
- Finance charges could only be seen as totals ("Charges taken" on the Finance page). There was no list of which finance paid which charge.

**What we changed**
- New report in the Finance → Reports section: **Finance / Leasing Charges Report** (`/dashboard/finance/reports/leasing-charges`).
  - Contract charges (document, insurance, stamp, processing, other) of finances started in the period, by contract start date. This is the same rule as "Charges taken". Status "Issued" = active + settled (default); you can also pick active, settled, rejected or all.
  - Extra charges added to a finance later (by charge date) in their own table.
  - Boxes for each charge type, extra charges and the total.
  - Summary snapshot with charts: charges by day (or by month for long periods), by charge type, Leasing vs Speed Draft, by product.
  - By product table, finance list with every charge, CSV and PDF download.
  - Quick periods: This month, This year, All time. Filters: status, type, product, search.
- New read-only link: `GET /api/finances/reports/charges?from=&to=&status=`.
- The chart pieces are now shared (`frontend/app/components/charts/SnapshotCharts.tsx`), so the collection report and the charges report look the same.
- Also fixed: a code comment for the Finance Summary snapshot had been moved away from its function by the collection report change. No behaviour change.
- Checked: all time, issued = 75 finances, 537,395.00 (document 297,265.00, insurance 148,820.00, stamp 91,310.00), the same as "Charges taken". Extra charges: 1, 13,200.00. This month: 13 finances, 58,150.00.

**Files**
- `backend/app/Http/Controllers/Api/FinanceController.php`
- `backend/routes/api.php`
- `frontend/app/components/charts/SnapshotCharts.tsx` (new)
- `frontend/app/dashboard/finance/reports/leasing-charges/page.tsx` (new)
- `frontend/app/dashboard/finance/reports/leasing-collection/SummaryCharts.tsx`
- `frontend/app/dashboard/finance/page.tsx`

---

## 2026-12-26 – Finance / Leasing Collection Report: Summary snapshot with charts

**Problem**
- The collection report showed only numbers and tables. There was no quick picture of the period.

**What we changed**
- New "Summary" box under the report header, with a "Snapshot" badge showing the period:
  - **Daily collection**: one column per day (days with no payment show as empty, up to 62 days). Point at a day to see its total, interest, capital and number of payments.
  - **Interest and capital**: one bar split into interest (profit) and capital, with amounts and %. Early settlement deductions are noted (not cash).
  - **Leasing and Speed Draft**: one bar split by finance type, with amounts, % and number of payments.
  - **By collector**: bars for the top 6 collectors (the rest grouped as "Other").
- The charts follow all filters on the page (date, type, collector, pay type, search). The By day and By collector tables stay below as the table view.
- Colors were checked for color-blind readers. Every chart also shows its numbers as text.

**Files**
- `frontend/app/dashboard/finance/reports/leasing-collection/SummaryCharts.tsx` (new)
- `frontend/app/dashboard/finance/reports/leasing-collection/page.tsx`

---

## 2026-12-26 – Finance: new Reports section and Finance / Leasing Collection Report

**Problem**
- The Finance main page had no Reports section. The old "Finance Collection Report" lists loans, not the payments taken in a period.

**What we changed**
- New "Reports" section on the Finance main page, after "Charges taken". It can be hidden like the other sections. More reports can be added to it later.
- First report: **Finance / Leasing Collection Report** (`/dashboard/finance/reports/leasing-collection`):
  - Every payment taken in a date range (default: this month to today). Quick buttons: Today, This month.
  - Boxes: payments / loans, total collected, interest (profit), capital, Leasing total, Speed Draft total.
  - Tables: by day, and by collector (click a collector to filter).
  - Payment list: date, bill no, customer (code, phone), finance # and type, product / vehicle, pay type, collector, amount, interest, capital, arrears after the payment. Early settlements show the interest deducted.
  - Filters: type (Leasing / Speed Draft), collector, pay type, search. CSV and PDF download.
- Amount = cash received (payment − refund), the same as the Summary snapshot. "System" interest rows (amount 0) and deleted payments are not counted.
- New read-only link: `GET /api/finances/reports/collections?from=&to=` (branch rules as other finance screens).
- Checked for 2026-12-01 to 2026-12-26: 25 payments, 352,640.00 collected, interest 138,709.39, capital 213,930.61. Same as SQL and the Summary snapshot.

**Files**
- `backend/app/Http/Controllers/Api/FinanceController.php`
- `backend/routes/api.php`
- `frontend/app/dashboard/finance/page.tsx`
- `frontend/app/dashboard/finance/reports/leasing-collection/page.tsx` (new)

---

## 2026-12-26 – New report: Loan Amount To Be Collected Today (microfinance)

**Problem**
- There was no report showing which loans have an installment due today and how much money should be collected.

**What we changed**
- New report in Microfinance → Reports (and on the branch page): "Loan Amount To Be Collected Today".
- It lists active loans (approved, not on hold or closed) with an installment due on the chosen date (today by default). The date uses the loan schedule (holidays skipped, center meeting day).
- For each loan:
  - **Today's installment**.
  - **Earlier unpaid**: installments before the date − everything paid before the date. Negative = paid ahead (shown in green). Grace days are not used here: an installment due yesterday is still money to collect today.
  - **To collect** = today's installment + earlier unpaid, kept between 0 and what the customer still owes.
  - **Paid today**, **Still to collect**, Outstanding, Last paid date and status (Not paid / Part paid / Paid / Covered by money paid ahead).
- Summary boxes, totals by field officer, filters (date, officer, route, center, loan type, status, search), CSV and PDF download.
- Tick box "Also show loans with arrears" adds loans with no installment on the date that still have unpaid installments.
- A holiday date shows a note (office closed, nothing falls due).
- New link: `GET /api/microfinance/collections/due-today?date=&include_arrears=` (read-only, branch rules as other reports).
- Checked today (2026-12-26): 105 loans due, today's installments 139,293.61, total to collect 1,131,794.64. On 2026-12-25: paid 72,650.00 of the 74,650.00 collected that day (the other 2,000.00 came from loans with no installment that day).

**Files**
- `backend/app/Services/Microfinance/DueTodayReport.php` (new)
- `backend/app/Http/Controllers/Api/Microfinance/LoanCollectionController.php`
- `backend/routes/api.php`
- `frontend/app/dashboard/microfinance/reports/due-today/page.tsx` (new)
- `frontend/app/dashboard/microfinance/page.tsx`
- `frontend/app/dashboard/branches/[id]/page.tsx`

---

## 2026-12-26 – Customer Payment History pop-up: arrears and loan balance timeline

**Problem**
- The payment history pop-up of a microfinance loan showed only the payments. It did not show when installments fell due, the arrears, or the loan balance, like the Finance and Mortgage pop-ups do.

**What we changed**
- New "Arrears & Loan Balance" section in the pop-up, after the summary boxes:
  - Boxes: Refundable, Total paid, Loan balance now, Arrears now (or "Paid ahead now").
  - Table in date order: installment due rows and payment rows, with Paid Amount, Arrears Amount, Arrears Balance and Loan Balance.
  - Due rows say "covered" (paid by money paid ahead), "paid later", or "not paid" with the days late.
  - Next installment date and the last installment date.
  - A yellow note when the arrears saved on the loan is different from the schedule (nothing is changed).
- New read-only link `GET /api/microfinance/loan-requests/{id}/payment-timeline`. It uses the same rule as the night job and the Arrears checker (schedule from the loan end date, holidays skipped, grace days; loan balance = refundable − collected).
- Checked on all 281 issued loans: "Arrears now" equals the Arrears checker on every loan. On 37 active loans the saved arrears differ from the schedule (these already show in the Arrears checker).

**Files**
- `backend/app/Http/Controllers/Api/Microfinance/LoanRequestController.php`
- `backend/routes/api.php`
- `frontend/app/dashboard/microfinance/reports/customer-payment-history/page.tsx`

---

## 2026-12-26 – Customer Payment History report: Arrears column

**Problem**
- The "Issued Loans" table showed Outstanding but not the arrears of each loan.

**What we changed**
- New "Arrears" column after "Outstanding". It shows the loan's saved arrears (the same value as the collections page and the night job).
  - More than 0: amount the customer is behind (orange).
  - Less than 0: shown in green with "paid ahead".
  - Paid-off loans (released) show 0.00.
- The saved loan list in the browser uses a new key, so old saved lists without arrears are not shown.
- Today: 112 active loans are in arrears (4,285,032.18 in total), 47 show 0, none are paid ahead.

**Files**
- `frontend/app/dashboard/microfinance/reports/customer-payment-history/page.tsx`

---

## 2026-12-26 – Mortgage arrears: use the contract dates (fix too-high arrears)

**Problem**
- The mortgage list showed the whole payoff amount as arrears on #5, #7 and #8. Example #8: 72,226.39 (capital 69,315.15 + interest 2,911.24), but Payment History showed 57,093.28.
- Cause: the saved schedule rows of these mortgages were dated from the day they were entered (30 Oct 2026), not from the real start date. So no installment looked late, and the code then fell back to counting everything owed as arrears.

**What we changed**
- Owner decision: mortgage arrears follow the contract dates, the same rule as the Payment History pop-up and the Arrears checker:
  - installments past due date + grace days (start date + 1 month for each) − everything paid, kept between 0 and the contract balance.
- The list, payment save, Summary card and reports all use this one rule now. The "whole balance" fallback is removed.
- The auto-update uses the Sri Lanka date.
- New command `php artisan mortgage:recalculate-arrears` (dry run; `--apply` saves; `--id=` for one mortgage). Status is not changed.
- Data fixed (backup first: `backend/storage/app/backups/mortgage_arrears_before_contract_rule_20261226_122439.sql`):

| Mortgage | Installments due | Due total | Paid | Old arrears | New arrears |
|---|---|---|---|---|---|
| #5 | 14 / 36 | 138,810.42 | 42,050.00 | 223,075.75 | 96,760.42 |
| #7 | 14 / 36 | 155,711.08 | 39,800.00 | 238,728.44 | 115,911.08 |
| #8 | 12 / 18 | 119,993.28 | 62,900.00 | 72,226.39 | 57,093.28 |
| #6 | 17 / 30 | 347,565.00 | 369,000.00 | 0.00 | 0.00 |

- Total arrears: 534,030.58 → 269,764.78. Second run changed nothing. A test payment of 5,000 on #8 (rolled back) gave 52,093.28.

**Files**
- `backend/app/Http/Controllers/Api/MortgageController.php`
- `backend/app/Console/Commands/RecalculateMortgageArrears.php` (new)
- `backend/app/Services/Arrears/ArrearsChecker.php`

**You need to do**
- On live: back up, deploy, then `php artisan mortgage:recalculate-arrears` (check), then `php artisan mortgage:recalculate-arrears --apply`, then `php artisan cache:clear`.

---

## 2026-12-26 – Mortgages main page: Summary (Live Snapshot)

**Problem**
- The Mortgages main page had no quick view of money figures, like the one on the Finance page.

**What we changed**
- New "Summary" box with a "Live Snapshot" badge and a Refresh button, after the quick action cards. Every card can be hidden.
- The server adds up the figures (new link `GET /api/mortgages/summary-snapshot`, today = Sri Lanka date, branch rules as other mortgage pages):
  - **Total Outstanding**: what the running mortgages need to settle today = capital due + interest due (the same figures a full settlement payment uses).
  - **Asset Value Total**: capital still out.
  - **Arrears**: stored arrears of running mortgages and how many are in arrears.
  - **Imagine Profit**: interest in the payment schedules of running mortgages.
  - **Today / Month Collection**: money in mortgage payments.
  - **Today / Month Profit**: interest in those payments (same rule as the mortgage profit report).
- "Running" = status approved, released, active or arrears. Settled mortgages are paid off and not counted.
- Checked against the database today: 4 running, outstanding 558,173.58, asset value 548,347.44, arrears 534,030.58 (before the arrears fix above; now 269,764.78), imagine profit 695,401.20, month collection 20,500.00, month profit 166.45. All match.

**Files**
- `backend/app/Http/Controllers/Api/MortgageController.php`
- `backend/routes/api.php`
- `frontend/app/dashboard/mortgages/page.tsx`

---

## 2026-12-26 – Finance main page: Summary (Live Snapshot)

**Problem**
- The Finance main page had no summary of the portfolio and collections like the Microfinance page.

**What we changed**
- New **Summary** section on the Finance main page (Live Snapshot). It has the same seven cards as Microfinance, each with a small split for leasing and Speed Draft. Each card can be hidden like other widgets, and a **Refresh** button reloads it.
  - **Total Outstanding Amount**: what active customers still owe (`balance_amount`, already net of payments).
  - **Today Collection** / **Month Collection**: cash received (payment − refund) on the business date (Asia/Colombo) / this month, all finance loans.
  - **Asset Value Total**: capital still out = remaining capital after the last payment (financed amount if nothing is paid). Speed Draft: the draft value less the unpaid interest added to it.
  - **Imagine Profit**: contract interest of active loans = (balance + total paid) − financed amount.
  - **Today Profit** / **Month Profit**: interest paid in those payments.
- The figures are added up on the server by a new endpoint, `GET /api/finances/summary-snapshot`, using the user's branch scope.
- Checked against direct SQL on 2026-12-26: 75 active loans, outstanding 8,337,371.66, imagine profit 4,858,026.66, month collection 352,640.00, month profit 138,709.39, today 0. All match.

**Files**
- `backend/app/Http/Controllers/Api/FinanceController.php` (`summarySnapshot`)
- `backend/routes/api.php`
- `frontend/app/dashboard/finance/page.tsx`

---

## 2026-12-26 – Finance: early settlement with an interest deduction

**Problem**
- A finance customer (leasing or Speed Draft) could not settle the loan early with less interest. The only option was to pay the full balance, which for fixed-rate leasing includes the interest of every future installment.

**What we changed**
- **Early settlement** option in the finance record → Post Collection. Tick it and the system shows:
  - **Settlement amount**: what clears the loan today with no deduction.
  - **Capital to pay**: always paid in full.
  - **Interest still owed**: the maximum deduction. This is the same rule as microfinance early settlement (owner decision 2026-12-11).
  - **Suggested deduction**, prefilled and editable:
    - Fixed-rate leasing: installments not yet due × fixed interest per installment. Interest of installments already due is not deducted. Example, loan 136: 6 × 4,740 = 28,440. Settlement 57,660 − 28,440 = customer pays 29,220 (capital 19,740 + interest 9,480).
    - Speed Draft: settlement = draft value + this month's interest not charged yet. The suggestion is that interest. Example, loan 153: 60,000 + 3,900. If this month's interest was already added as arrears, the maximum is 0.
  - **Customer pays** = settlement − deduction (the payment amount is filled in automatically).
- Only **top management** (same people as microfinance early settlement) can give a deduction above 0. Anyone who can collect can settle with deduction 0.
- The server works out all figures again. It refuses a deduction above the maximum and a payment below settlement − deduction.
- Saving: the payment row keeps the cash received (`payment_amount`) and the deduction (new column `interest_rebate`). Interest paid = interest less the deduction. Capital is paid in full and the loan becomes **settled** with balance 0. Total paid counts cash only. The loan's contract total becomes the amount actually paid (contract after the deduction).
- A ledger rebuild (for example after another payment is deleted) keeps the deduction.
- Collection History shows "Settled early: X deducted" under the interest paid.
- Checks: tested inside rolled-back transactions with no SMS or WhatsApp sent. Leasing 136 and Speed Draft 153 settled correctly, and a rebuild after settling gave the same figures. Rebuilding all 75 active loans changes no payment rows, balances, totals or arrears compared with before.
- Noticed, not changed: when a Speed Draft is paid off fully as a normal payment (not with Early settlement), the interest part is saved as "refund". No Speed Draft has been settled yet. Early settlement does not have this problem.

**Files**
- `backend/database/migrations/2026_12_26_100000_add_interest_rebate_to_finance_collections.php` (new)
- `backend/app/Models/FinanceCollection.php`
- `backend/app/Http/Controllers/Api/FinanceController.php` (new `settlementQuote`, settlement handling in `storeCollection` and the ledger rebuild)
- `backend/routes/api.php` (`GET finances/{finance}/settlement-quote`)
- `frontend/app/dashboard/finance/collections/page.tsx`

**You need to do**
- Live server: back up the database, then run `php artisan migrate --path=database/migrations/2026_12_26_100000_add_interest_rebate_to_finance_collections.php` (only this migration; `2026_12_15_100000_add_loan_scope_to_mf_loan_products` is still waiting for your decision).
- Local database: this migration has already been run. Backup: `backend/storage/app/backups/finance_before_interest_rebate_20261226_115050.sql`.

---

## 2026-12-26 – Penalty uses the rule from Penalty settings; collect pop-up late days fixed

**Problem**
- Collect Installment pop-up (example RL-TDM-DL-001-L0053) showed **Late days 0** and **Est. penalty 0.00**, while showing "Penalty config 5%".
- Late days 0 was a bug. The API sends the due date as `2026-12-14T00:00:00.000000Z`, and the pop-up could not read that date. The correct figure: due 2026-12-14, paid 2026-12-26 = 12 days, minus 2 grace days = 10 late days.
- Root cause of the penalty problem: saving **Company Settings → Penalty settings** deleted every rule and created it again with a new id. Loans store their rule as `rule_<id>`, so after the save on 2026-12-01, 244 loans (117 active) pointed to `rule_1`, which no longer existed.
  - Saving a payment found no rule and charged 0.
  - The list and pop-up fell back to the loan's old `penalty_rate` (5%) and showed that instead.
  - Approving the 4 requested loans on `rule_1` was blocked ("configure an active penalty rule").
- Real data: penalties were charged until 2026-10-24 (5% of the installment per late day; 450 payments, 984,887.47 in total). None since then.

**What we changed** (owner: "calculate penalty using the selected penalty rules in Company Settings → Penalty settings")
- New shared class `PenaltyRuleResolver`. The loan list preview, the collect pop-up, saving a payment and loan approval all use it, so the preview always equals the amount charged.
  - The loan's own rule is used when it exists and is active.
  - If the loan's rule is missing or switched off, the **microfinance rule from Penalty settings** is used (the first active microfinance rule in that list).
  - If there is no active microfinance rule at all, the penalty is 0. The loan's old `penalty_rate` is never used.
- Saving Penalty settings now **keeps rule ids**. New rules get new ids. A removed rule that loans still use is switched off instead of deleted, so loans never point to a missing rule again.
- Collect pop-up: reads the due date correctly, always shows late days, and shows which rule is used (for example "Rule from Penalty settings: Zero Penalty Daily Loan").
- Payment split is unchanged: penalty first, then interest, then capital. Penalty is never more than the payment.
- **Amounts today:** the only active microfinance rule is "Zero Penalty Daily Loan" (0%), so penalty is still 0. As soon as that rule (or the first active microfinance rule) is changed in Penalty settings, the new rate applies to all loans that use it.
- Test (inside a rolled-back transaction, no SMS): with the settings rule set to 5% of the installment per day, L0053 showed 10 late days and an estimate of 216.67. Saving 433.33 stored penalty 216.67, interest 100.00 and capital 116.66, the same as the estimate.

**Files**
- `backend/app/Services/Microfinance/PenaltyRuleResolver.php` (new)
- `backend/app/Http/Controllers/Api/Microfinance/LoanCollectionController.php`
- `backend/app/Http/Controllers/Api/Microfinance/LoanRequestController.php`
- `backend/app/Http/Controllers/CompanyController.php`
- `frontend/app/dashboard/microfinance/collections/page.tsx`

**You need to do**
- To charge a penalty, open Company Settings → Penalty settings and edit the microfinance rule (type, rate, base, grace days come from each loan). Keep the rule you want at the top of the microfinance rules.
- Be careful with large rates: penalty is counted from the loan's current due date. For example, at 5% per day DL-L0039 (742 late days) would owe 335,023, and every payment would go to penalty first.

---

## 2026-12-24 – "Print bill" prints on the connected printer

**Problem**
- The "Print bill" button always opened the browser print window. It did not use the printer connected in Company Settings → Connect device.

**What we changed**
- **Connect device tab.** Every printer now has a **Use for bills** button (installed, Bluetooth, serial/COM port and network printers). A new "Bill printer on this computer" card at the top shows the chosen printer. It has a receipt paper choice (80 mm or 58 mm) and **Stop using (browser print)**.
- **Print bill button** (bill pop-up on Microfinance collections, Payments → Bill copy and Finance collections). When a bill printer is chosen, the bill goes straight to that printer and the pop-up shows "Bill sent to …". If printing fails, it shows the reason. A **Browser print** button is always there as a fallback.
- **Bulk member receipts** (group collection) go to the chosen bill printer too. If the printer fails, they open in the browser print window as before.
- Printers installed in Windows get the same bill layout as the screen. Bluetooth, serial and network receipt printers get a text bill with the same lines and amounts.
- The choice is saved on each computer. With no printer chosen, everything works as before.

**Files**
- `frontend/lib/printerDevices.ts`
- `frontend/lib/receiptLines.ts` (new)
- `frontend/app/components/collections/CollectionReceiptBill.tsx`
- `frontend/app/components/settings/DeviceConnectPanel.tsx`
- `frontend/app/dashboard/microfinance/collections/page.tsx`

**You need to do**
- On each computer: Company Settings → Connect device. Click **Use for bills** on the receipt printer, then make one test bill.
- Installed and network printers need QZ Tray running. Bluetooth printers connected from the browser must be connected again after the browser is restarted, unless Chrome remembers them.

---

## 2026-12-24 – Company Settings: new "Connect device" tab (printers)

**Problem**
- There was no place to see or test the printers on the computer that prints bills.

**What we changed**
- New **Connect device** tab in Company Settings, right after **Arrears checker**. All users who can open Company Settings can see it.
- **Printers installed on this computer.** Lists every Windows printer: paired Bluetooth, network, USB and other. Each one shows its type, port or address and driver, with a filter and a **Test print** button. A web page cannot read the Windows printer list by itself, so this part uses the free print agent **QZ Tray**. If QZ Tray is not running, the tab shows how to install it.
- **Bluetooth and serial printers (Chrome / Edge).** "Find Bluetooth printer" pairs Bluetooth Low Energy receipt printers. "Add paired Bluetooth / USB port" opens printers already paired in Windows (classic Bluetooth) or connected by USB. Both have a test print and a remove button.
- **Network printers by IP address.** Save a receipt printer's IP address and port (default 9100). Test print works through QZ Tray.
- Device settings are saved on each computer (in the browser), not on the server. Nothing in the database changes.
- Bills still print the same way as before (through the browser print window). This tab only lists, connects and tests devices.

**Files**
- `frontend/app/components/settings/DeviceConnectPanel.tsx` (new)
- `frontend/lib/printerDevices.ts` (new)
- `frontend/app/dashboard/company-settings/page.tsx`
- `frontend/global.d.ts`
- `frontend/package.json`, `frontend/package-lock.json` (new package `qz-tray` 2.2.4)

**You need to do**
- On the live server, run `npm install` in `frontend/` and then build again.
- On each computer that should list all its printers, install QZ Tray from qz.io/download and keep it running. Click **Allow** when it asks about the website.
- Pair Bluetooth printers in Windows Settings → Bluetooth & devices first.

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
