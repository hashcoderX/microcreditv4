# Widgets and Page Access

This page explains how hiding (closing) widgets works, and how a closed widget blocks a page.

Last updated: 2026-12-28 (widget controls moved to their own page)

---

## 1. What a widget is

A widget is one block on a page: a banner, a KPI card, a module card, a report card or a tab.
Most widgets have a small **X** button. Pressing X hides the widget for **that user only**.
Other users still see it.

Hidden widgets are saved on the server, in the `user_dashboard_widgets` table:

| Column | Meaning |
|---|---|
| `user_id` | Who hid the widget |
| `widget_key` | Name of the widget, for example `module_hrm` |
| `is_visible` | `0` = hidden, `1` = shown |
| `hidden_route_path` | The page the widget opens (only for widgets that are a link to a page) |
| `hidden_at` | When it was hidden |

---

## 2. Two kinds of widgets

| Kind | Examples | What happens when closed |
|---|---|---|
| **Page-link widget** | Main dashboard module cards (HRM, Accounting, Branches…), setting cards (Company settings, Notifications, AI assistant), Reports hub report cards | The card is hidden **and the page it opens is blocked**, even if the user types the URL |
| **Page-part widget** | Banners, KPI rows, KPI cards, Company Settings tabs and every card inside them, Today Collection blocks | Only that part of the page is hidden. The page itself still opens |

### Pages blocked by main dashboard cards

| Widget key | Blocked pages (and every page inside) |
|---|---|
| `module_credit` | `/dashboard/credit` |
| `module_office_collection_center` | `/dashboard/office-collections` |
| `module_hrm` | `/dashboard/hrm` |
| `module_savings_deposits` | `/dashboard/savings-deposits` |
| `module_customer` | `/dashboard/microfinance/customers` |
| `module_branch_management` | `/dashboard/branches` |
| `module_accounting` | `/dashboard/accounting` |
| `module_reports` | `/dashboard/reports` |
| `setting_notifications` | `/dashboard/action-center` |
| `setting_ai_assistant` | `/dashboard/assistant` |
| `setting_company_settings` | `/dashboard/company-settings` |

Extra rule: `/dashboard/reports/expenses` is also blocked when the Reports module, the Accounting
report group, or the Expenses report card is hidden.

### Pages blocked by Reports hub report cards

Closing a report card (key starts with `reports_hub_widget_report_`) blocks that report's page.
Example: closing the PAR report card blocks `/dashboard/microfinance/reports/par`.
If the same report is listed in two groups, closing either card blocks the report.

### Never blocked

- The main dashboard `/dashboard` is never blocked, so the user always has a place to land.
- **Widget Controls** (`/dashboard/widget-controls`) is never blocked and its sidebar link is never hidden, so hidden widgets can always be restored.
- A page-part widget never blocks its own page, even if a page path was saved with it.

---

## 3. How the block works

1. On every page change, the dashboard layout (`frontend/app/dashboard/layout.tsx`) loads the
   user's widget list from the server.
2. `frontend/lib/widgetRouteAccess.ts` checks if a hidden page-link widget covers the page.
3. If yes, the user is sent to `/dashboard?blocked=hidden-widget` and sees a message.

URL tricks do not get around the check. Before comparing, the page address is cleaned:
upper case is lowered, `?…` and `#…` are removed, double or trailing slashes are removed,
and `%2F` is read as `/`. So `/dashboard/HRM/`, `/dashboard//hrm/employees` and
`/dashboard/hrm%2Femployees` are all blocked like `/dashboard/hrm`.

**If the server cannot be reached**, the layout uses the last widget list saved in this browser
tab, so closed widgets still block their pages. With no saved list (first page after login and
the server is down), the page opens, so office work is not stopped. The saved list is tied to the
login and is cleared on logout.

---

## 4. Showing a hidden widget again (admin only)

| Way | Who | Where |
|---|---|---|
| Restore hidden widgets | Any user, **with admin email + password** | Sidebar → System → **Widget Controls** |
| Restore one employee's widgets | Admin / Super Admin | HRM → Employees |
| Unhide one widget of an employee | Admin / Super Admin | HRM → Employees → profile |

The server refuses every other way. A normal user who sends "show this widget" from the browser
gets **403 – Only an admin can show a hidden widget again**. Hiding is always allowed.

Every Company Settings tab can be hidden, System admin included. If all tabs are hidden, the page
shows a button to open Widget Controls.

**Fix widgets** mode (Widget Controls page, needs admin approval) removes all X buttons,
so nobody can close more widgets on that computer.

The Widget Controls page also lists **your hidden widgets**, which page each one blocks, and when
it was hidden.

---

## 5. Server security rules

`backend/app/Http/Controllers/Api/UserDashboardWidgetController.php`

| Rule | Why |
|---|---|
| Showing a hidden widget again needs an admin user | Stops users from opening a blocked page by calling the API directly |
| Widget key must be letters, numbers, `_ . : -` (max 120) | Stops junk or script text being saved |
| Saved page path must be a clean `/dashboard/...` path | A path with `..`, a web address, `?`, `#` or odd characters is not saved |
| Viewing another employee's hidden widgets needs admin | Keeps one user's settings private from other users |
| Restore (`DELETE /api/dashboard/widgets`) and admin approval (`POST /api/dashboard/widgets/authorize-admin`) allow 10 tries per minute | Stops guessing the admin password through these forms |

---

## 6. Important: what this feature is not

Closing a widget hides **screens**. It is a tidy-up and focus feature, not a permission system.
Who may **read or change data** is decided by user roles and permissions on the server
(for example the `permission:` rules in `backend/routes/api.php`). To stop a person from using a
module, change their role or permissions. Do not rely on hiding a widget.

---

## 7. For developers: adding a new widget

- Pick a key with a page prefix, for example `my_page_widget_hero`.
- Hide with `PATCH /api/dashboard/widgets` `{ widget_key, is_visible: false }`.
- Wrap the X button in `<WidgetCloseGate>` so it disappears in Fix widgets mode.
- If the widget is a **link to a page** and that page must be blocked when the widget is closed:
  - send `hidden_route_path` with the page path, and
  - add the key (or its prefix) in `frontend/lib/widgetRouteAccess.ts`
    (`DASHBOARD_WIDGET_ROUTE_MAP` or `PAGE_LINK_WIDGET_KEY_PREFIXES`).
- Never send `is_visible: true` from a normal page. Showing again is admin-only (section 4).
