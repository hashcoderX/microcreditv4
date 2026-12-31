'use client';

import axios from 'axios';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  Building2,
  Car,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  HandCoins,
  Landmark,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Menu,
  Network,
  PiggyBank,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import { getApiBaseUrl } from '@/lib/api';
import { useCompanyName } from '@/app/components/CompanyNameText';
import CompanyLogo from '@/app/components/CompanyLogo';
import { AI_MODE_PATH, rememberAiModeReturn } from '@/app/components/saara/saaraChat';

type NavLink = { label: string; href: string };

type NavGroup = {
  key: string;
  label: string;
  icon: LucideIcon;
  /** Single-page entry (no sub menu). */
  href?: string;
  /** Sub menu. */
  children?: NavLink[];
  /**
   * Dashboard widget keys. If the user has hidden any of them on the dashboard,
   * the entry is hidden here too (same rule the dashboard layout uses to block routes).
   */
  widgetKeys?: string[];
  /** Shown only to Super Admin (the server checks again). */
  superAdminOnly?: boolean;
};

type NavSection = { title: string; groups: NavGroup[] };

const NAV_SECTIONS: NavSection[] = [
  {
    title: 'Main',
    groups: [
      { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, href: '/dashboard' },
      { key: 'credit', label: 'Credit Hub', icon: HandCoins, href: '/dashboard/credit', widgetKeys: ['module_credit'] },
    ],
  },
  {
    title: 'Credit',
    groups: [
      {
        key: 'microfinance',
        label: 'Microfinance',
        icon: HandCoins,
        widgetKeys: ['module_credit', 'credit_widget_microfinance'],
        children: [
          { label: 'Overview & Reports', href: '/dashboard/microfinance' },
          { label: 'Loans', href: '/dashboard/microfinance/loans' },
          { label: 'New Loan Request', href: '/dashboard/microfinance/loans/request' },
          { label: 'Loan Approvals', href: '/dashboard/microfinance/loans/approvals' },
          { label: 'Paid-off Loans', href: '/dashboard/microfinance/loans/released' },
          { label: 'Collections', href: '/dashboard/microfinance/collections' },
          { label: 'Payments', href: '/dashboard/microfinance/payments' },
          { label: 'Customers', href: '/dashboard/microfinance/customers' },
          { label: 'Settings', href: '/dashboard/microfinance/settings' },
        ],
      },
      {
        key: 'finance',
        label: 'Finance / Leasing',
        icon: Car,
        widgetKeys: ['module_credit', 'credit_widget_finance_management'],
        children: [
          { label: 'Overview', href: '/dashboard/finance' },
          { label: 'Issue Finance', href: '/dashboard/finance/issue' },
          { label: 'Approvals', href: '/dashboard/finance/approvals' },
          { label: 'Collections', href: '/dashboard/finance/collections' },
          { label: 'Customers', href: '/dashboard/finance/customers' },
          { label: 'Reports', href: '/dashboard/finance/reports' },
        ],
      },
      {
        key: 'mortgages',
        label: 'Mortgages',
        icon: Landmark,
        widgetKeys: ['module_credit', 'credit_widget_mortgage_management'],
        children: [
          { label: 'Overview', href: '/dashboard/mortgages' },
          { label: 'New Mortgage', href: '/dashboard/mortgages/create' },
          { label: 'Approvals', href: '/dashboard/mortgages/approvals' },
          { label: 'Portfolio', href: '/dashboard/mortgages/portfolio' },
          { label: 'Collections', href: '/dashboard/mortgages/collections' },
          { label: 'Reports', href: '/dashboard/mortgages/reports' },
        ],
      },
      {
        key: 'office_collections',
        label: 'Office Collections',
        icon: Building2,
        href: '/dashboard/office-collections',
        widgetKeys: ['module_office_collection_center'],
      },
    ],
  },
  {
    title: 'Operations',
    groups: [
      {
        key: 'savings',
        label: 'Savings & Deposits',
        icon: PiggyBank,
        widgetKeys: ['module_savings_deposits'],
        children: [
          { label: 'Overview', href: '/dashboard/savings-deposits' },
          { label: 'Customers', href: '/dashboard/savings-deposits/customers' },
          { label: 'Accounts', href: '/dashboard/savings-deposits/accounts' },
          { label: 'Deposits & Withdrawals', href: '/dashboard/savings-deposits/transactions' },
          { label: 'Settings', href: '/dashboard/savings-deposits/settings' },
        ],
      },
      {
        key: 'hrm',
        label: 'HRM',
        icon: Users,
        widgetKeys: ['module_hrm'],
        children: [
          { label: 'Overview', href: '/dashboard/hrm' },
          { label: 'Employees', href: '/dashboard/hrm/employees' },
          { label: 'Departments', href: '/dashboard/hrm/departments' },
          { label: 'Designations', href: '/dashboard/hrm/designations' },
          { label: 'Attendance', href: '/dashboard/hrm/attendance' },
          { label: 'Leaves', href: '/dashboard/hrm/leaves' },
          { label: 'Payroll', href: '/dashboard/hrm/payroll' },
          { label: 'Candidates', href: '/dashboard/hrm/candidates' },
          { label: 'Roles', href: '/dashboard/hrm/roles' },
        ],
      },
      {
        key: 'branches',
        label: 'Branches',
        icon: Network,
        href: '/dashboard/branches',
        widgetKeys: ['module_branch_management'],
      },
      { key: 'wallet', label: 'My Wallet', icon: Wallet, href: '/dashboard/wallet' },
    ],
  },
  {
    title: 'Accounts & Reports',
    groups: [
      {
        key: 'accounting',
        label: 'Accounting',
        icon: BookOpen,
        widgetKeys: ['module_accounting'],
        children: [
          { label: 'Accounting Hub', href: '/dashboard/accounting' },
          { label: 'Overview', href: '/dashboard/accounting/overview' },
          { label: 'Accounts', href: '/dashboard/accounting/accounts' },
          { label: 'Expenses', href: '/dashboard/accounting/expenses' },
          { label: 'Refunds', href: '/dashboard/accounting/refunds' },
          { label: 'Loan Extra Charges', href: '/dashboard/accounting/loan-extra-charges' },
          { label: 'Payment Receive & Transfer', href: '/dashboard/accounting/payment-receive' },
        ],
      },
      { key: 'reports', label: 'Reports', icon: BarChart3, href: '/dashboard/reports', widgetKeys: ['module_reports'] },
    ],
  },
  {
    title: 'System',
    groups: [
      { key: 'action_center', label: 'Action Center', icon: Bell, href: '/dashboard/action-center', widgetKeys: ['setting_notifications'] },
      { key: 'assistant', label: 'Saara AI', icon: Bot, href: '/dashboard/assistant', widgetKeys: ['setting_ai_assistant'] },
      { key: 'company_settings', label: 'Company Settings', icon: Settings, href: '/dashboard/company-settings', widgetKeys: ['setting_company_settings'] },
      // No widgetKeys: this link is never hidden, so hidden widgets can always be restored.
      { key: 'widget_controls', label: 'Widget Controls', icon: LayoutGrid, href: '/dashboard/widget-controls' },
      { key: 'activity_log', label: 'Activity Log', icon: ShieldCheck, href: '/dashboard/activity-log', superAdminOnly: true },
    ],
  },
];

const COLLAPSED_STORAGE_KEY = 'dof_sidebar_collapsed';

function groupLinks(group: NavGroup): NavLink[] {
  if (group.children && group.children.length > 0) return group.children;
  return group.href ? [{ label: group.label, href: group.href }] : [];
}

function matchesPath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

type StoredUser = {
  name?: string | null;
  email?: string | null;
  designation?: { name?: string | null } | null;
  roles?: Array<{ name?: string | null }> | null;
};

// The dashboard layout renders this only in the browser (the server renders the loading
// spinner while the route check runs), so reading localStorage during the first render is safe.
function readCollapsedPreference(): boolean {
  try {
    return typeof window !== 'undefined' && localStorage.getItem(COLLAPSED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Same rule as the server (User::isSuperAdmin). */
function isSuperAdminUser(user: StoredUser | null): boolean {
  if (!user) return false;
  if (String(user.email || '').trim().toLowerCase() === 'superadmin@softcodelk.com') return true;
  if (String(user.designation?.name || '').toLowerCase().includes('super admin')) return true;
  return (user.roles || []).some((role) => String(role?.name || '').toLowerCase().includes('super admin'));
}

function readStoredUser(): StoredUser | null {
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem('auth_user') : null;
    return raw ? (JSON.parse(raw) as StoredUser) : null;
  } catch {
    return null;
  }
}

export default function DashboardSidebar({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || '/dashboard';
  const router = useRouter();
  // Remember the collapsed / expanded choice per browser.
  const [collapsed, setCollapsed] = useState<boolean>(readCollapsedPreference);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [hiddenWidgetKeys, setHiddenWidgetKeys] = useState<Set<string>>(new Set());
  // Groups the user opened or closed by hand. Others: only the current page's group is open.
  const [groupToggles, setGroupToggles] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState('');
  const [user] = useState<StoredUser | null>(readStoredUser);
  const companyName = useCompanyName();
  const isSuperAdmin = useMemo(() => isSuperAdminUser(user), [user]);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(COLLAPSED_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  // Modules the user hid on the dashboard are hidden here as well.
  useEffect(() => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
    if (!token) return;

    let cancelled = false;
    axios
      .get(`${getApiBaseUrl()}/dashboard/widgets`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      })
      .then((response) => {
        const rows = Array.isArray(response.data?.widgets)
          ? response.data.widgets
          : Array.isArray(response.data?.data)
            ? response.data.data
            : [];
        const hidden = new Set<string>();
        for (const row of rows as Array<{ widget_key?: unknown; is_visible?: unknown }>) {
          const key = String(row?.widget_key || '').trim();
          if (key && (row?.is_visible === false || Number(row?.is_visible) === 0)) {
            hidden.add(key);
          }
        }
        if (!cancelled) setHiddenWidgetKeys(hidden);
      })
      .catch(() => {
        // Fail open: show the full menu if preferences cannot be loaded.
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const visibleSections = useMemo(() => {
    const term = search.trim().toLowerCase();

    return NAV_SECTIONS.map((section) => {
      const groups = section.groups
        .filter((group) => !group.superAdminOnly || isSuperAdmin)
        .filter((group) => !(group.widgetKeys || []).some((key) => hiddenWidgetKeys.has(key)))
        .map((group) => {
          if (!term) return group;
          const groupHit = group.label.toLowerCase().includes(term);
          if (groupHit || !group.children) return groupHit ? group : null;
          const children = group.children.filter((link) => link.label.toLowerCase().includes(term));
          return children.length > 0 ? { ...group, children } : null;
        })
        .filter((group): group is NavGroup => group !== null);
      return { ...section, groups };
    }).filter((section) => section.groups.length > 0);
  }, [hiddenWidgetKeys, isSuperAdmin, search]);

  // The single best (longest) match is highlighted, so "/dashboard/finance" is not also
  // highlighted while on "/dashboard/finance/collections".
  const activeHref = useMemo(() => {
    let best = '';
    for (const section of NAV_SECTIONS) {
      for (const group of section.groups) {
        for (const link of groupLinks(group)) {
          if (matchesPath(pathname, link.href) && link.href.length > best.length) {
            best = link.href;
          }
        }
      }
    }
    return best;
  }, [pathname]);

  const activeGroupKey = useMemo(() => {
    for (const section of NAV_SECTIONS) {
      for (const group of section.groups) {
        if (groupLinks(group).some((link) => link.href === activeHref)) return group.key;
      }
    }
    return '';
  }, [activeHref]);

  // The current page's group is open unless the user closed it; others follow the user's toggles.
  const isGroupOpen = (key: string) => (key in groupToggles ? groupToggles[key] : key === activeGroupKey);

  const toggleGroup = (key: string) => {
    setGroupToggles((prev) => ({ ...prev, [key]: !isGroupOpen(key) }));
  };

  // Close the mobile drawer when a menu link is used.
  const closeMobile = () => setMobileOpen(false);

  // AI Mode: black full-screen view of Saara's agents. Hidden when the Saara AI menu is closed for this user.
  const aiModeOn = pathname === AI_MODE_PATH;
  const showAiModeToggle = !hiddenWidgetKeys.has('setting_ai_assistant');
  const toggleAiMode = () => {
    closeMobile();
    if (aiModeOn) {
      router.push('/dashboard');
      return;
    }
    rememberAiModeReturn(pathname);
    router.push(AI_MODE_PATH);
  };

  const handleLogout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('auth_user');
    router.push('/');
  };

  const displayName = String(user?.name || user?.email || 'User').trim();
  const roleName = String(user?.designation?.name || user?.roles?.[0]?.name || 'Staff').trim();
  const searching = search.trim() !== '';

  const renderNav = (isRail: boolean) => (
    <nav className="flex-1 overflow-y-auto px-2 py-3" aria-label="Main menu">
      {visibleSections.map((section) => (
        <div key={section.title} className="mb-3">
          {!isRail && (
            <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">{section.title}</p>
          )}
          <ul className="space-y-0.5">
            {section.groups.map((group) => {
              const Icon = group.icon;
              const isGroupActive = group.key === activeGroupKey;
              const hasChildren = Boolean(group.children && group.children.length > 0);
              const isOpen = searching || isGroupOpen(group.key);
              const baseItem = `group flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                isGroupActive ? 'bg-cyan-50 text-cyan-800' : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
              } ${isRail ? 'justify-center px-0' : ''}`;

              if (!hasChildren && group.href) {
                return (
                  <li key={group.key}>
                    <Link
                      href={group.href}
                      onClick={closeMobile}
                      className={baseItem}
                      title={isRail ? group.label : undefined}
                      aria-current={activeHref === group.href ? 'page' : undefined}
                    >
                      <Icon className={`h-5 w-5 shrink-0 ${isGroupActive ? 'text-cyan-700' : 'text-slate-500 group-hover:text-slate-700'}`} />
                      {!isRail && <span className="truncate">{group.label}</span>}
                    </Link>
                  </li>
                );
              }

              return (
                <li key={group.key}>
                  <button
                    type="button"
                    className={baseItem}
                    title={isRail ? group.label : undefined}
                    aria-expanded={isRail ? undefined : isOpen}
                    onClick={() => {
                      if (isRail) {
                        // Rail mode: open the full sidebar on this group.
                        setCollapsed(false);
                        try {
                          localStorage.setItem(COLLAPSED_STORAGE_KEY, '0');
                        } catch {
                          // ignore
                        }
                        setGroupToggles((prev) => ({ ...prev, [group.key]: true }));
                        return;
                      }
                      toggleGroup(group.key);
                    }}
                  >
                    <Icon className={`h-5 w-5 shrink-0 ${isGroupActive ? 'text-cyan-700' : 'text-slate-500 group-hover:text-slate-700'}`} />
                    {!isRail && (
                      <>
                        <span className="flex-1 truncate text-left">{group.label}</span>
                        <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                      </>
                    )}
                  </button>
                  {!isRail && isOpen && (
                    <ul className="mb-1 ml-5 mt-0.5 space-y-0.5 border-l border-slate-200 pl-3">
                      {(group.children || []).map((link) => {
                        const isActive = activeHref === link.href;
                        return (
                          <li key={link.href}>
                            <Link
                              href={link.href}
                              onClick={closeMobile}
                              aria-current={isActive ? 'page' : undefined}
                              className={`block truncate rounded-md px-2.5 py-1.5 text-[13px] transition-colors ${
                                isActive
                                  ? 'bg-cyan-600 font-semibold text-white'
                                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                              }`}
                            >
                              {link.label}
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {visibleSections.length === 0 && (
        <p className="px-3 py-4 text-sm text-slate-500">No menu item matches “{search}”.</p>
      )}
    </nav>
  );

  const renderPanel = (isRail: boolean, onClose?: () => void) => (
    <div className="flex h-full flex-col bg-white">
      <div className={`flex items-center gap-2 border-b border-slate-200 px-3 py-3 ${isRail ? 'justify-center' : ''}`}>
        <Link href="/dashboard" onClick={closeMobile} className="flex min-w-0 items-center gap-2" title={companyName}>
          <CompanyLogo className="h-8 w-8 rounded-lg" fallbackClassName="bg-gradient-to-r from-emerald-500 to-cyan-500" />
          {!isRail && <span className="truncate text-sm font-bold text-slate-900">{companyName}</span>}
        </Link>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="ml-auto inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
            aria-label="Close menu"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {!isRail && (
        <div className="px-3 pt-3">
          <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 focus-within:border-cyan-400 focus-within:bg-white">
            <Search className="h-4 w-4 shrink-0 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Find a page..."
              className="w-full bg-transparent text-sm text-slate-800 outline-none placeholder:text-slate-400"
              aria-label="Find a page in the menu"
            />
            {searching && (
              <button type="button" onClick={() => setSearch('')} aria-label="Clear search" className="text-slate-400 hover:text-slate-600">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </label>
        </div>
      )}

      {renderNav(isRail)}

      <div className="border-t border-slate-200 p-2">
        {!isRail && (
          <div className="mb-2 px-2">
            <p className="truncate text-sm font-semibold text-slate-900">{displayName}</p>
            <p className="truncate text-xs text-slate-500">{roleName}</p>
          </div>
        )}
        {showAiModeToggle && (
          <button
            type="button"
            role="switch"
            aria-checked={aiModeOn}
            onClick={toggleAiMode}
            title={isRail ? 'AI Mode' : 'See Saara and its agents on a black screen'}
            className={`mb-1 flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
              aiModeOn ? 'bg-neutral-900 text-emerald-300' : 'text-slate-700 hover:bg-slate-900 hover:text-emerald-300'
            } ${isRail ? 'justify-center px-0' : ''}`}
          >
            <Sparkles className="h-5 w-5 shrink-0" />
            {!isRail && (
              <>
                <span>AI Mode</span>
                <span
                  className={`ml-auto inline-flex h-5 w-9 items-center rounded-full p-0.5 transition ${aiModeOn ? 'justify-end bg-emerald-500' : 'justify-start bg-slate-300'}`}
                  aria-hidden="true"
                >
                  <span className="h-4 w-4 rounded-full bg-white shadow" />
                </span>
              </>
            )}
          </button>
        )}
        <button
          type="button"
          onClick={handleLogout}
          title={isRail ? 'Logout' : undefined}
          className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50 ${isRail ? 'justify-center px-0' : ''}`}
        >
          <LogOut className="h-5 w-5 shrink-0" />
          {!isRail && <span>Logout</span>}
        </button>
        {!onClose && (
          <button
            type="button"
            onClick={toggleCollapsed}
            title={isRail ? 'Expand menu' : 'Collapse menu'}
            className={`mt-1 flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-500 hover:bg-slate-100 ${isRail ? 'justify-center px-0' : ''}`}
          >
            {isRail ? <ChevronsRight className="h-5 w-5" /> : <ChevronsLeft className="h-5 w-5" />}
            {!isRail && <span>Collapse</span>}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen">
      {/* Desktop: fixed sidebar (full or icon rail). Page modals (z-50) still cover it. */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 hidden border-r border-slate-200 shadow-sm transition-[width] duration-200 lg:block print:hidden ${
          collapsed ? 'w-[4.5rem]' : 'w-64'
        }`}
      >
        {renderPanel(collapsed)}
      </aside>

      {/* Mobile / tablet: menu button + slide-in drawer. Bottom-left so it never covers page headers. */}
      <button
        type="button"
        onClick={() => setMobileOpen(true)}
        className="fixed bottom-5 left-5 z-40 inline-flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-r from-emerald-500 to-cyan-500 text-white shadow-lg lg:hidden print:hidden"
        aria-label="Open menu"
      >
        <Menu className="h-6 w-6" />
      </button>

      {mobileOpen && (
        <div className="fixed inset-0 z-[60] lg:hidden print:hidden" role="dialog" aria-modal="true" aria-label="Main menu">
          <button
            type="button"
            className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
            aria-label="Close menu"
          />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] shadow-2xl">
            {renderPanel(false, () => setMobileOpen(false))}
          </aside>
        </div>
      )}

      {/*
        Page area. On desktop it is its own layer ABOVE the side menu (z-45 > z-40), so page
        pop-ups (fixed, full screen) always cover the menu, even when a page wraps them in a
        low layer such as "relative z-10". It uses a left margin (not padding) so the page box
        starts beside the menu and never sits on top of it (the menu stays clickable).
      */}
      <div className={`transition-[margin] duration-200 lg:relative lg:z-[45] ${collapsed ? 'lg:ml-[4.5rem]' : 'lg:ml-64'} print:ml-0`}>
        {children}
      </div>
    </div>
  );
}
