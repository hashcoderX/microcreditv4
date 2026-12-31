# Saara AI – role agents

Each file in this folder is one **skilled AI agent** for a group of user roles.
When a staff member chats with Saara, the system picks the agent for **their role**
and gives Saara that agent's skills and only the data that role needs.

| File | Agent | Roles |
|---|---|---|
| `admin.md` | System Admin Agent | Super Admin, System Administrator, IT Manager, Technical Support Officer |
| `executive.md` | Senior Executive Agent | Managing Director, CEO, COO, Director, Regional Manager, Area Manager, Operations Manager / Officer, Head Office Approver |
| `risk-audit.md` | Senior Risk & Audit Agent | Chief Risk Officer, Risk Manager / Officer, Compliance Officer, Internal Audit Manager, Senior Internal Auditor, Internal Auditor |
| `branch-manager.md` | Senior Branch Manager Agent | Senior Branch Manager, Branch Manager, Assistant Branch Manager, Branch Supervisor, Branch Approver, Loan Approver |
| `accounts.md` | Senior Accountant Agent | CFO, Finance Manager, Senior Accountant, Accountant, Cashier, Accounts Assistant, Treasury, Payment / Expense Approver |
| `credit.md` | Senior Credit Manager Agent | Chief Credit Officer, Credit Manager, Senior Credit Officer, Credit Analyst, Credit / Loan / Field Officer, Valuation Officer, Investigation Officer |
| `recovery.md` | Senior Recovery Manager Agent | Recovery Manager / Senior Recovery Manager / Officers, Collection Officer, Field Collection Officer, Recovery Field Officer, Legal Manager / Officer |
| `hr.md` | Senior HR Manager Agent | HR Manager / Senior HR Manager / HR Executive / Officer / Assistant, Payroll Officer, Training Officer, Administration Manager / Officer / Clerk |
| `customer-service.md` | Senior Customer Experience Agent | Customer Service / Relationship / Call Center, Receptionist, Marketing, Business Development, Investment / Investor Relations |
| `general.md` | General Help Desk Agent | Anyone whose role is not in another file (default) |

## How an agent is chosen

1. Super Admin always gets the **admin** agent.
2. Otherwise the user's roles are compared with the `roles:` line of every file (the designation is used only when no role matches)
   (same name, upper / lower case does not matter).
3. If nothing matches exactly, a role that *contains* a listed name also matches
   (for example "Senior Accountant" matches "Accountant").
4. If several agents match, the one with the highest `priority:` wins.
5. If none match, the **general** agent is used.

## Specialists for each question

- The chat has an **agent picker**. **Auto** (default): Saara reads each question and, when it is clearly about
  another agent's `topics:`, that specialist answers. Otherwise the user's own agent answers.
  The user can also pick one agent by hand.
- A specialist is used when it matches more topics than the user's own agent, and either matches 2 or more
  topics or the user's own agent matches none.
- **Data never changes:** a specialist gives its skills, but it only gets the data the user's own role may see.

## File format

```
---
key: recovery                      # short id (letters, numbers, dashes)
name: Recovery Agent               # shown in the chat
priority: 50                       # higher wins when a user has several roles
roles: Recovery Manager, Recovery Officer, Field Collection Officer
data: company, customers, microfinance
summary: One line that tells the user what this agent helps with.
examples: First example question | Second example question | Third example question
topics: arrears, overdue, reminder sms   # words or phrases that send a question to this agent (Auto)
---

# Instructions for the agent (Markdown)
What the agent does, how it answers, and what it must not do.
```

`data:` is the business data the agent may receive (from the user's own branch):

| Value | What it is |
|---|---|
| `company` | Branch and company summary |
| `microfinance` | Loan counts, status, collections summary, recent loans (by code) |
| `customers` | Customer counts and lookup by customer code (no names, NIC or phone) |
| `accounting` | Expense summary and recent expenses |
| `hr` | Employee counts and lookup by employee code |
| `all` | Everything above |

Names, NIC numbers, phone numbers and emails are **always removed** before anything is
sent to the AI, for every agent.

## Changing an agent

Edit the file and save. Saara uses the change on the next question (no restart).
Keep instructions short and practical. Use page and menu names from
`document/SOFTWARE_OVERVIEW.md`, so the agent does not invent pages.

On the live server this folder must be deployed next to `backend/` and `document/`.

Full skills report: `document/agentskill_report.md`.
