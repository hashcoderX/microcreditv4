/**
 * Page blocking for closed (hidden) widgets.
 *
 * When a user closes a widget that is a link to a page, that page is blocked for the user,
 * even if they type the URL. The dashboard layout checks every page change with this file.
 * Only an admin can show a hidden widget again (the server refuses it for other users).
 */

export type WidgetPreferenceRow = {
  widget_key?: unknown;
  is_visible?: unknown;
  hidden_route_path?: unknown;
};

/** Main dashboard module / setting cards and the page area each one opens. */
export const DASHBOARD_WIDGET_ROUTE_MAP: Record<string, string> = {
  module_credit: '/dashboard/credit',
  module_office_collection_center: '/dashboard/office-collections',
  module_hrm: '/dashboard/hrm',
  module_savings_deposits: '/dashboard/savings-deposits',
  module_customer: '/dashboard/microfinance/customers',
  module_branch_management: '/dashboard/branches',
  module_accounting: '/dashboard/accounting',
  module_reports: '/dashboard/reports',
  setting_notifications: '/dashboard/action-center',
  setting_ai_assistant: '/dashboard/assistant',
  setting_company_settings: '/dashboard/company-settings',
};

/** Extra pages blocked when any of the listed widgets is hidden. */
export const DASHBOARD_ROUTE_HIDDEN_KEY_RULES: Array<{ routePrefix: string; hiddenKeys: string[] }> = [
  {
    routePrefix: '/dashboard/reports/expenses',
    hiddenKeys: [
      'module_reports',
      'reports_hub_widget_category_accounting',
      'reports_hub_widget_report_accounting_expenses_report',
    ],
  },
];

/**
 * Widgets that are a link to one page. When hidden, the page path saved with the widget is
 * blocked. Other widgets (banners, KPI cards, tabs) only hide part of a page, so the page
 * path saved with them is ignored.
 */
const PAGE_LINK_WIDGET_KEY_PREFIXES = ['reports_hub_widget_report_'];

/** Pages that are never blocked: the place to restore hidden widgets must always open. */
const ALWAYS_OPEN_PAGES = ['/dashboard/widget-controls'];

/** Lower case, no query or "#", no double or trailing slashes. Stops "/Dashboard/HRM/" tricks. */
export function normalizeDashboardPath(path: string): string {
  let clean = String(path || '').trim();
  try {
    clean = decodeURIComponent(clean);
  } catch {
    // Bad % encoding: compare the raw text.
  }
  clean = clean.split(/[?#]/)[0] ?? '';
  clean = clean.replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/\/+$/, '');
  return clean.toLowerCase();
}

function pathIsInside(pathname: string, routePrefix: string): boolean {
  const prefix = normalizeDashboardPath(routePrefix);
  if (!prefix.startsWith('/dashboard/')) return false; // never block the whole dashboard
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function rowIsHidden(row: WidgetPreferenceRow): boolean {
  return row?.is_visible === false || row?.is_visible === 0 || row?.is_visible === '0';
}

/**
 * Returns the key of the hidden widget that blocks this page, or null when the page is open.
 * The main dashboard (/dashboard) and Widget Controls are never blocked, so the user always has a
 * place to land and a place to restore hidden widgets.
 */
export function findBlockingHiddenWidget(pathname: string, rows: WidgetPreferenceRow[]): string | null {
  const path = normalizeDashboardPath(pathname);
  if (!path.startsWith('/dashboard/')) return null;
  if (ALWAYS_OPEN_PAGES.some((page) => path === page || path.startsWith(`${page}/`))) return null;

  const hiddenKeys = new Set<string>();
  const savedRoutes: Array<{ key: string; route: string }> = [];

  for (const row of Array.isArray(rows) ? rows : []) {
    const key = String(row?.widget_key || '').trim();
    if (!key || !rowIsHidden(row)) continue;
    hiddenKeys.add(key);

    const route = String(row?.hidden_route_path || '').trim();
    const isPageLinkWidget =
      key in DASHBOARD_WIDGET_ROUTE_MAP || PAGE_LINK_WIDGET_KEY_PREFIXES.some((prefix) => key.startsWith(prefix));
    if (route && isPageLinkWidget) savedRoutes.push({ key, route });
  }

  for (const [key, routePrefix] of Object.entries(DASHBOARD_WIDGET_ROUTE_MAP)) {
    if (hiddenKeys.has(key) && pathIsInside(path, routePrefix)) return key;
  }

  for (const rule of DASHBOARD_ROUTE_HIDDEN_KEY_RULES) {
    if (!pathIsInside(path, rule.routePrefix)) continue;
    const key = rule.hiddenKeys.find((hiddenKey) => hiddenKeys.has(hiddenKey));
    if (key) return key;
  }

  for (const { key, route } of savedRoutes) {
    if (pathIsInside(path, route)) return key;
  }

  return null;
}

/*
 * Last known widget list, kept for this browser tab only. If the widget check cannot reach the
 * server, the layout uses this list instead of letting every page open. It is tied to the
 * current login token, so another user's list is never used.
 */
const CACHE_KEY = 'dashboard_widget_prefs_cache';

function tokenTag(token: string): string {
  return token.slice(-16);
}

export function saveWidgetPreferenceCache(token: string, rows: WidgetPreferenceRow[]): void {
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ tag: tokenTag(token), rows }));
  } catch {
    // Storage blocked: the check still works online.
  }
}

export function readWidgetPreferenceCache(token: string): WidgetPreferenceRow[] | null {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(CACHE_KEY) || 'null');
    if (!parsed || parsed.tag !== tokenTag(token) || !Array.isArray(parsed.rows)) return null;
    return parsed.rows as WidgetPreferenceRow[];
  } catch {
    return null;
  }
}

export function clearWidgetPreferenceCache(): void {
  try {
    sessionStorage.removeItem(CACHE_KEY);
  } catch {
    // Storage blocked: nothing to clear.
  }
}
