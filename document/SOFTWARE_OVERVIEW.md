# Fintech Solution – Software Overview

This document explains what this fintech solution is and what it can do.
It is written in simple English for owners, managers and staff.

Last updated: 2026-12-29

---

## 1. What is this software?

This software is a complete fintech solution for finance and lending companies.

It runs in a web browser. Staff log in with their own account. Each person sees only the pages and buttons their role allows.

It handles the full work of a finance company in one place:

- giving loans and collecting payments
- vehicle leasing and speed drafts
- mortgages (loans against property)
- savings and fixed deposits
- staff, attendance and salaries
- cash, bank and accounts
- reports for every level, from field officer to top management

All numbers come from one database, so every page and report shows the same figures.

---

## 2. Who uses it?

| User | What they mainly do |
|---|---|
| Field officers / collectors | Collect payments from customers and centers, hand cash to the office |
| Cashiers | Take payments at the office, accept cash handovers |
| Credit officers / managers | Create loan requests, check customers, follow up arrears |
| Branch managers | Approve loans, watch branch collections and performance |
| Accountants | Approve wallet money, manage expenses, refunds, bank and cash books |
| HR staff | Manage employees, attendance, leave and payroll |
| Top management | See summaries, profit, portfolio health and all-branch reports |
| Super admin | Company settings, roles, backups and system tools |

The system already has more than 30 job roles (for example Accountant, Cashier, Branch Manager, Credit Officer, Field Officer, HR Manager, Internal Auditor). Each role can be given exactly the pages and actions it needs.

---

## 3. Main parts (modules) at a glance

| Module | Short description |
|---|---|
| Dashboard | Home page with quick numbers and shortcuts |
| Credit Hub | One place to open all credit products |
| Loans | Daily, weekly and monthly loans, with centers and groups |
| Finance / Leasing | Vehicle leasing and Speed Draft loans |
| Mortgages | Property-backed loans with valuation and schedule |
| Office Collections | Fast payment counter for the office |
| Savings & Deposits | Savings, current, investment and fixed deposit accounts |
| HRM | Employees, departments, attendance, leave, payroll, hiring |
| Branches | Branch details and branch business summary |
| My Wallet | Each collector's cash in hand and handovers |
| Accounting | Accounts, expenses, refunds, extra charges, money transfers |
| Reports | More than 60 reports across all modules |
| Action Center | Approvals and tasks waiting for you |
| Saara AI | Built-in AI helper for questions, documents and graphs |
| Company Settings | Company profile, templates, holidays, penalties, SMS, system tools |
| Widget Controls | Hide or show parts of pages for each user |
| Activity Log | Record of who did what (Super Admin only) |

---

## 4. Features in detail

### 4.1 Dashboard

- Quick view of today's key numbers.
- Shortcut cards to each module.
- Each user can hide cards they do not need (see Widget Controls).

### 4.2 Loans

This is the main loan module.

**Setup**
- **Routes** – the field areas officers travel.
- **Centers** – customer meeting places under a route, with a meeting day.
- **Groups** – customer groups inside a center.
- **Loan products** – loan types with interest rate, terms and charges.
  - Repayment can be daily, weekly or monthly.
  - Interest can be **flat** or **reducing**.
- **Loan hold / close control** – pause or close loans when needed.

**Loan life cycle**
1. **New loan request** – pick the customer, product, amount and guarantors.
   - **Documents come first** (step 1). Each file can be previewed or removed before saving.
   - A NIC, passport or driving licence image is **read by our own server** (not sent outside). The name, NIC, birth date, gender and address are shown in a "Collected Data" card.
   - On Continue the system finds the customer by NIC and fills the form. If the customer is new, a ready-filled "New customer" form saves them in one click.
   - Empty required fields (for example NIC No) are highlighted with a soft red pulse.
2. **Approvals** – the request moves through approval steps. Each step can be given to a role.
3. **Active loan** – money is given and the customer starts paying.
4. **Paid-off loans** – when everything is paid, the loan closes by itself.

**Safe calculations**
- The server always calculates the total payable and each installment. It does not trust numbers typed in a form.
- Document, stamp and insurance charges are worked out from the loan amount.
- Due dates skip holidays and follow the center meeting day.

**Collections and payments**
- Collect payments by center, group or customer.
- Each payment is split into penalty, interest and capital automatically.
- Future-dated payments are blocked.
- Early settlement is supported, with interest discount saved.
- A receipt (bill copy) can be printed.
- Deleted payments are kept as a record (soft delete), never wiped.

**Arrears (late payments)**
- A night job runs every day at 00:10. It adds missed installments to each active loan's arrears.
- It never adds more arrears than the customer still owes.
- "Paid ahead" amounts are shown when a customer pays early.

**Penalties**
- Penalty rules can be set per product.
- The list preview and the real penalty use the same method, so they always match.

**Customers**
- Customer profile with code, contact details, documents and photos.
- Customer status: active, inactive or **blacklisted**.
- Customer payment history.

### 4.3 Finance / Leasing

For vehicle leasing and **Speed Draft** loans.

- **Issue finance** – step-by-step form with customer, guarantor, vehicle or asset details and documents. Drafts can be saved and finished later.
- **Approvals** – finance requests go through approval before release.
- **Collections** – take leasing and speed draft payments, print receipts.
  - A field officer sees only the finances given to them (as branch manager or responsible officer). Cashiers, accountants, branch managers and admins see all.
- **Amount To Be Collected Today** report – what each officer must collect today.
- **Speed Draft** – interest-only installments. Unpaid interest is added after the grace period by a night job (00:20).
- **Leasing arrears** – brought up to date every night (00:15).
- **Charges summary** – shows all charges taken.

### 4.4 Mortgages

For loans given against property.

- **Mortgage application** – step-by-step form. Each step unlocks the next.
- Live estimate of amount, interest, installments and total payable while you type.
- Property (asset) details, **valuation**, guarantors and documents.
- **Approvals** before release.
- **Payment schedule** for each mortgage.
- **Collections** and payment history.
- **Interest follows the interest type:**
  - **Fixed** – interest comes from the contract schedule. Each payment pays that installment's interest first, the rest is capital.
  - **Reducing balance** – interest is worked out on the capital still owed.
- **Portfolio** view of all mortgages.
- Arrears follow the contract dates.

### 4.5 Office Collections

- A fast collection counter for office staff.
- Search a customer or loan and take the payment in a few clicks.
- Works for loans, leasing / speed draft and mortgages from one screen.

### 4.6 Savings & Deposits

- Account types: **savings**, **current**, **investment** and **fixed deposit** (with a lock period in months).
- Open accounts for customers.
- **Deposits and withdrawals**, with SMS to the customer if SMS is turned on.
- **Interest** is added automatically at month end (night job at 23:55).
- Default interest rates are set in Savings Settings.
- Savings reports: account type, deposit growth, ledger and maturity.

### 4.7 HRM (staff management)

- **Employees** – profile, education, work history, documents, allowances and deductions. Admins reset staff passwords here.
- **Departments** and **designations**.
- **Attendance** – mark in and out, upload a CSV, or sync from a **fingerprint machine**.
- **Leaves** – leave types and leave requests.
- **Payroll** – generate monthly salaries with basic salary, allowances, deductions and overtime. Payroll can be recalculated.
- **Candidates** – hiring: candidate profile, education, experience, documents and interview dates.
- **Roles** – create roles and choose which pages and actions each role may use.

### 4.8 Branches

- Branch details, contact and location.
- Business summary for each branch.
- Branch reports: collection, repayment, performance and profitability.

### 4.9 My Wallet (collector cash)

Every collector has a wallet that shows the cash they have collected.

- See linked bank accounts and live balances.
- **Bank deposit** – move collected cash from the wallet to a bank account.
- **Cash handover** – hand collected cash to the office cash or main account.
- Each request needs **approval by an accountant**. A person cannot approve their own request.
- A reason must be given when a request is rejected. It is saved.
- Timeline of all handovers and deposits.

### 4.10 Accounting

- **Accounts** – company bank and cash accounts.
- **Expenses** – record expenses with receipts, with approval.
- **Refunds** – refund to cash or to a bank account.
- **Loan extra charges** – add extra charges to a loan and, if needed, add them to the loan balance.
- **Payment receive and transfer** – approve wallet deposits and cash handovers, then transfer money. Move funds between branches.
- **Accounting overview** – the main money numbers on one page.

### 4.11 Reports

There are more than 60 reports. Most can be filtered by date, branch, product or officer, and downloaded as **PDF** or **CSV**.

**Loan reports**
- Today collection, collection, center collection, field officer collection
- **Loan & Microfinance Detailed Report**: every loan with product, officer, amounts, payments and still owed; tick loan products, filter by loan or payment date (single date or range), officer and status
- Due today, arrears, not-paid customers, outstanding customers
- Repayment sheet (center based, with empty rows for hand writing)
- **PAR** (portfolio at risk), recovery, loan disbursement, charges
- Active members, blacklisted customers, customer payment history
- Year-end summary

**Finance / Leasing reports**
- Leasing collection, repayment, outstanding, not-paid, PAR
- Disbursement, charges, active members, customer history

**Mortgage reports**
- Portfolio, collection, arrears, PAR, profit

**Savings reports**
- Account type, deposit growth, ledger, maturity

**Accounting and management reports**
- Cash book, bank book, general ledger, journal entries, trial balance
- Profit and loss, balance sheet, cash flow, income and expense
- Interest income, loan receivable, loan disbursement
- Expenses, all-branch expenses
- Branch collection, repayment, performance and profitability
- Overall credit summary, top management overview, investor funding
- Collector wallet deposits, team member wallets
- Employee hierarchy, SMS communication log

### 4.12 Action Center and notifications

- One list of everything waiting for you: approvals, alerts and workflow steps.
- Mark notifications as read one by one or all together.

### 4.13 Saara AI (built-in assistant)

A built-in AI helper that answers questions about the business. It uses **Claude AI** (Anthropic).

- **Where:** the Saara AI page, or the round Saara button on every page (above the WhatsApp button). The button opens a chat on the left side, so you can keep working.
- **Modes:** Help, Document, Graph, Detail Finder and Database.
- **Help** – ask how to do something in the system, for example arrears follow-up.
- **Document** – draft SOPs, letters, notes and summaries.
- **Graph** – draws simple flow charts and diagrams.
- **Detail Finder** – look up a loan, customer or employee by their code.
- **Database** – explains tables, columns and how they link, draws an ER diagram, and gives read-only report queries.
- **What Saara knows:** this software overview (all features and pages) and the database map (same as the ER diagram).
- **Role agents:** Saara works as a skilled senior agent for your job role (System Admin, Senior Executive, Senior Risk & Audit, Senior Branch Manager, Senior Accountant, Senior Credit Manager, Senior Recovery Manager, Senior HR Manager, Senior Customer Experience, General Help Desk). Each agent has its own skills. The agent name and example questions are shown in the chat. Agents are files in the `aiagents` folder. Customer portal accounts cannot use Saara.
- **Specialist agents:** with the agent picker set to **Auto**, Saara sends each question to the best specialist (for example an EPF question goes to the Senior HR Manager). You can also pick one agent by hand. The answer shows which specialist answered. **Your data access never changes:** a specialist gives its skills, but only the data your own role may see.
- **AI Mode:** an **AI Mode** switch in the side menu (above Logout) turns the screen black. It shows Saara in the middle and the 10 agents around it, as a live network.
  - Point at an agent to see its skills, topics, example questions and roles.
  - While you type a question, the agent that will answer lights up, with a beam from Saara.
  - Ask from the bar at the bottom. The answer shows on the right and is saved in the Saara chat too.
  - Use "Ask this agent" to pin one agent, or "Back to Auto".
  - Turn the switch off (or press Esc) to go back to the page you were on.
  - Data rules are the same as the chat: each agent gets only the data your own role may see.
- Answers can be copied. The chat is kept in your browser and shared between the page and the button.

**Privacy:** customer and staff names, NIC numbers, phone numbers and emails are **removed** before anything is sent to the AI service. People are referred to by their codes only.

### 4.14 Company Settings

Organised in tabs:

- **Company profile** – name, details and logo.
- **Accounting** settings.
- **Document templates** – upload Word templates. The system fills in customer and loan details to make:
  - loan application form, loan agreement, guarantor agreement
  - group / center agreement, loan release voucher
  - payment reminder letter, arrears / legal letter
- **Holidays** – office closed days. No collections and no due dates on these days. Sunday is a normal working day unless added here.
- **Penalty rules** – create and apply penalty rules.
- **Loan officer transfer** – move loans from one officer to another.
- **SMS gateway** – send SMS on payment collection, loan release, mortgage approval, deposits and withdrawals.
- **WhatsApp gateway** settings.
- **Arrears checker** (Super Admin only) – find loans with wrong arrears and fix them safely.
- **Arrears reminders** (admins) – list active loans behind on installments (minimums you set), then send a reminder SMS (when the SMS gateway is on) or print reminder / final letters from the uploaded templates (one PDF, one letter per page). Every reminder is saved; the same loan is not sent an SMS again within the days you set.
- **System admin** – night job status, storage link, clean up, backups and system tools.

### 4.15 Widget Controls

- Every card, tab and section on many pages has a small **X** button to hide it.
- A hidden page card also **blocks that page's web address** for that user.
- Only an admin can bring hidden items back, using admin email and password.
- **Fix mode** locks the layout so close buttons are hidden.

### 4.16 Activity Log

- Records important actions: who did it, what changed and when.
- Deleted payments keep a restore copy.
- Only a **Super Admin** can view it.

---

## 5. Automatic night jobs

These jobs run every day by themselves (Windows Task Scheduler runs the scheduler every minute).

| Time (Sri Lanka) | Job | What it does |
|---|---|---|
| 23:55 | Savings interest | Adds month-end interest to savings and investment accounts |
| 00:10 | Loan arrears | Adds missed installments to active loans' arrears |
| 00:15 | Leasing arrears | Brings leasing arrears and due dates up to date |
| 00:20 | Speed Draft arrears | Adds unpaid speed draft interest after the grace period |
| Regular | Cache clean up | Removes old cached data |

All business dates use **Sri Lanka time** (Asia/Colombo).

---

## 6. Safety and security

- **Login with a personal account.** Each user has their own password. Passwords can be reset.
- **Roles and permissions.** Users see only what their role allows.
- **Approvals.** Loans, finance, mortgages, expenses and wallet money need approval. Wallet money cannot be self-approved.
- **No hard delete.** Payments are soft-deleted and kept for audit.
- **Server-side calculations.** Loan totals and installments are always calculated by the server.
- **Activity log** for audit.
- **Limited tries** on admin password checks to stop guessing.
- **Customer privacy** in Saara AI (personal data is removed).
- **Data repair tools** always run as a "dry run" first. Changes are only made with a separate apply step.
- **Backups** can be taken from System admin.

---

## 7. Technology (for the IT team)

| Part | Technology |
|---|---|
| Backend (server) | Laravel 12, PHP 8.2+ |
| Frontend (screens) | Next.js 16, React 19, TypeScript, Tailwind CSS |
| Database | MySQL |
| Login tokens | Laravel Sanctum |
| PDF and Excel | jsPDF, AutoTable, CSV export |
| Documents | Word (.docx) templates filled by the system, converted to PDF |
| Graphs in Saara AI | Mermaid |
| AI (Saara AI, agreement layout) | Claude AI by Anthropic (`ANTHROPIC_API_KEY` in `backend/.env`) |
| Reading NIC / passport images and customer list images (Register from Image) | Tesseract, installed on our own server (images never leave the server) |
| Server | Windows with XAMPP |

---

## 8. Other documents

| File | About |
|---|---|
| `document/UPDATES.md` | Every change made to the system, newest first |
| `document/ER_DIAGRAM.md` / `ER_DIAGRAM.html` | Database ER diagram: tables and how they link |
| `document/ER_TABLES.md` | Every table and column |
| `document/WIDGETS_AND_PAGE_ACCESS.md` | How hiding widgets and blocking pages works |
| `document/DELETE_FUNCTIONS_AND_ACTIVITY_LOG.md` | How delete and the activity log work |
| `document/FINANCE_ISSUES.md` | Finance module notes |
| `document/FINANCE_ARREARS_PENALTY_ISSUES.md` | Finance arrears and penalty notes |
