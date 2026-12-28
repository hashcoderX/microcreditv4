'use client';

import ModuleTopBar from '@/app/components/ModuleTopBar';
import CompanyNameText from '@/app/components/CompanyNameText';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import ClientMountGate from '@/app/components/ClientMountGate';
import { getApiBaseUrl } from '@/lib/api';
import { WidgetCloseGate } from '@/lib/useWidgetsFixed';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ChevronRight,
  FileText,
  Plus,
  ReceiptText,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

type MortgageStatusRow = {
  id: number;
  status?: string | null;
  processing_fee?: number | string | null;
  document_charges?: number | string | null;
  stamp_charges?: number | string | null;
  additional_charges?: number | string | null;
};

type DashboardStats = {
  total: number;
  draft: number;
  submitted: number;
  approved: number;
  active: number;
  arrears: number;
  settled: number;
  released: number;
};

/** Response of GET /api/mortgages/summary-snapshot (MortgageController::summarySnapshot). */
type MortgageSnapshot = {
  as_of: string;
  month_start: string;
  active_mortgages: number;
  mortgages_in_arrears: number;
  total_outstanding: number;
  total_arrears: number;
  asset_value: number;
  imagine_profit: number;
  today_collection: number;
  today_profit: number;
  today_payments: number;
  month_collection: number;
  month_profit: number;
  month_payments: number;
};

type HubModule = {
  title: string;
  description: string;
  tag: string;
  path: string;
  icon: typeof Plus;
  color: string;
  bg: string;
  accent: string;
};

type AuthUser = {
  id?: number;
  name?: string;
  email?: string;
  designation?: { id?: number; name?: string | null } | null;
  roles?: Array<{ id?: number; name?: string }>;
};

function formatAmount(value: number): string {
  if (!Number.isFinite(value)) return '0.00';
  return value.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

// Reports section on the Mortgages page. Add more mortgage reports here.
type ReportItem = { key: string; title: string; description: string; path: string; icon: LucideIcon };

const reportItems: ReportItem[] = [
  {
    key: 'mortgage_arrears',
    title: 'Mortgage Arrears Report',
    description: 'Accounts behind on payments: arrears, oldest unpaid date, days overdue and next due.',
    path: '/dashboard/mortgages/reports/arrears',
    icon: AlertTriangle,
  },
  {
    key: 'mortgage_par',
    title: 'Mortgage PAR Report',
    description: 'Portfolio at Risk: capital owed on late mortgages, grouped by days late (PAR 1, 30, 90).',
    path: '/dashboard/mortgages/reports/par',
    icon: ShieldAlert,
  },
  {
    key: 'mortgage_collection',
    title: 'Mortgage Collection Report',
    description: 'Payments taken in a date range: amount, principal, interest and payment method.',
    path: '/dashboard/mortgages/reports/collection',
    icon: ReceiptText,
  },
  {
    key: 'mortgage_profit',
    title: 'Mortgage Profit Report',
    description: 'Interest earned from mortgage payments in a period.',
    path: '/dashboard/mortgages/reports/profit',
    icon: TrendingUp,
  },
  {
    key: 'mortgage_portfolio',
    title: 'Mortgage Portfolio Report',
    description: 'All running mortgages: approved amount, due principal, arrears and next due.',
    path: '/dashboard/mortgages/reports/portfolio',
    icon: BarChart3,
  },
  {
    key: 'mortgage_report_center',
    title: 'Mortgage Report Center',
    description: 'Running, rejected and settled mortgages with payment history and exports.',
    path: '/dashboard/mortgages/reports',
    icon: FileText,
  },
];

export default function MortgagesDashboard() {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [actionCenterTotalCount, setActionCenterTotalCount] = useState(0);
  const [hiddenWidgetKeys, setHiddenWidgetKeys] = useState<Set<string>>(new Set());
  const [widgetNotice, setWidgetNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<DashboardStats>({
    total: 0,
    draft: 0,
    submitted: 0,
    approved: 0,
    active: 0,
    arrears: 0,
    settled: 0,
    released: 0,
  });
  const widgetPrefix = 'mortgages_dashboard_widget_';

  const fetchNotificationPreview = useCallback(async (authToken: string) => {
    try {
      const response = await fetch(`${getApiBaseUrl()}/notifications/preview?limit=4`, {
        headers: {
          Authorization: `Bearer ${authToken}`,
          Accept: 'application/json',
        },
      });

      if (!response.ok) throw new Error('Failed to load notifications preview');
      const payload = await response.json();
      setActionCenterTotalCount(Number(payload?.action_center_total || 0));
    } catch {
      setActionCenterTotalCount(0);
    }
  }, []);

  const handleLogout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('auth_user');
    router.push('/');
  };

  const displayName = String(authUser?.name || authUser?.email || 'User').trim();
  const roleName = String(authUser?.designation?.name || authUser?.roles?.[0]?.name || 'Staff').trim();

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
      return;
    }
    setToken(storedToken);
    void fetchWidgetPreferences(storedToken);
    void fetchNotificationPreview(storedToken);

    const storedUser = localStorage.getItem('auth_user');
    if (storedUser) {
      try {
        setAuthUser(JSON.parse(storedUser) as AuthUser);
      } catch {
        setAuthUser(null);
      }
    }
  }, [fetchNotificationPreview, router]);

  const loadStats = useCallback(async (authToken: string) => {
    setLoading(true);
    try {
      const response = await axios.get(`${getApiBaseUrl()}/mortgages`, {
        headers: {
          Authorization: `Bearer ${authToken}`,
          Accept: 'application/json',
        },
        params: { per_page: 1000 },
      });

      const rows = Array.isArray(response.data?.data)
        ? response.data.data
        : Array.isArray(response.data)
          ? response.data
          : [];

      const normalized = rows as MortgageStatusRow[];
      const count = (status: string) =>
        normalized.filter((m) => String(m.status || '').toLowerCase() === status).length;

      setStats({
        total: normalized.length,
        draft: count('draft'),
        submitted: count('submitted'),
        approved: count('approved'),
        active: count('active'),
        arrears: count('arrears'),
        settled: count('settled'),
        released: count('released'),
      });
    } catch {
      setStats({
        total: 0,
        draft: 0,
        submitted: 0,
        approved: 0,
        active: 0,
        arrears: 0,
        settled: 0,
        released: 0,
      });
    } finally {
      setLoading(false);
    }
  }, []);

  async function fetchWidgetPreferences(authToken: string) {
    try {
      const response = await axios.get(`${getApiBaseUrl()}/dashboard/widgets`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const rows = Array.isArray(response.data?.widgets) ? response.data.widgets : [];
      const nextHidden = new Set<string>();
      for (const row of rows) {
        const key = String(row?.widget_key || '').trim();
        if (!key.startsWith(widgetPrefix)) continue;
        if (row?.is_visible === false) nextHidden.add(key);
      }
      setHiddenWidgetKeys(nextHidden);
    } catch {
      setHiddenWidgetKeys(new Set());
    }
  }

  const saveWidgetPreference = useCallback(async (widgetKey: string, isVisible: boolean) => {
    if (!token) return false;
    try {
      await axios.patch(
        `${getApiBaseUrl()}/dashboard/widgets`,
        { widget_key: widgetKey, is_visible: isVisible },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      return true;
    } catch {
      return false;
    }
  }, [token]);

  const hideWidget = useCallback(async (widgetKey: string) => {
    setWidgetNotice('');
    const previous = new Set(hiddenWidgetKeys);
    const next = new Set(hiddenWidgetKeys);
    next.add(widgetKey);
    setHiddenWidgetKeys(next);
    const ok = await saveWidgetPreference(widgetKey, false);
    if (!ok) {
      setHiddenWidgetKeys(previous);
      setWidgetNotice('Failed to hide widget. Please try again.');
    }
  }, [hiddenWidgetKeys, saveWidgetPreference]);

  useEffect(() => {
    if (!token) return;
    loadStats(token);
  }, [token, loadStats]);

  // Live snapshot (Summary cards). null = loading. Figures are added up on the server (business date).
  const [snapshot, setSnapshot] = useState<{ data: MortgageSnapshot | null; error: string } | null>(null);
  const [snapshotReload, setSnapshotReload] = useState(0);
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    axios
      .get(`${getApiBaseUrl()}/mortgages/summary-snapshot`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        signal: controller.signal,
      })
      .then((response) => setSnapshot({ data: response.data as MortgageSnapshot, error: '' }))
      .catch((error: unknown) => {
        if (axios.isCancel(error)) return;
        // Never show 0.00 when the data did not load.
        setSnapshot({ data: null, error: 'Could not load the summary. Please try again.' });
      });
    return () => controller.abort();
  }, [token, snapshotReload]);

  const modules = useMemo<HubModule[]>(
    () => [
      {
        title: 'Create Mortgage',
        description: 'Register a new mortgage request with customer profile, collateral, and documents.',
        tag: 'Origination',
        path: '/dashboard/mortgages/create',
        icon: Plus,
        color: 'bg-cyan-500',
        bg: 'bg-cyan-50/90',
        accent: 'bg-cyan-500',
      },
      {
        title: 'Mortgage Approvals',
        description: 'Review pending applications, approve or reject, and move accounts to release.',
        tag: 'Approval Desk',
        path: '/dashboard/mortgages/approvals',
        icon: CheckCircle2,
        color: 'bg-emerald-500',
        bg: 'bg-emerald-50/90',
        accent: 'bg-emerald-500',
      },
      {
        title: 'Mortgage Portfolio',
        description: 'Browse all mortgages with filters, schedules, status tracking, and account actions.',
        tag: 'Portfolio',
        path: '/dashboard/mortgages/portfolio',
        icon: BarChart3,
        color: 'bg-indigo-500',
        bg: 'bg-indigo-50/90',
        accent: 'bg-indigo-500',
      },
      {
        title: 'Collection Management',
        description: 'Post collections, monitor arrears, adjust interest, and print payment receipts.',
        tag: 'Collections',
        path: '/dashboard/mortgages/collections',
        icon: Wallet,
        color: 'bg-teal-500',
        bg: 'bg-teal-50/90',
        accent: 'bg-teal-500',
      },
      {
        title: 'Mortgage Reports',
        description: 'Collection, profit, arrears, and portfolio analytics with export-ready views.',
        tag: 'Reports',
        path: '/dashboard/mortgages/reports',
        icon: FileText,
        color: 'bg-rose-500',
        bg: 'bg-rose-50/90',
        accent: 'bg-rose-500',
      },
    ],
    []
  );

  const quickActions = [
    {
      key: 'quick_start_application',
      icon: Plus,
      title: 'Start Application',
      desc: 'Capture customer, financials, collateral, and supporting documents.',
      color: 'text-cyan-700',
      href: '/dashboard/mortgages/create',
    },
    {
      key: 'quick_approval_queue',
      icon: CheckCircle2,
      title: 'Approval Queue',
      desc: `${stats.submitted} submitted application${stats.submitted === 1 ? '' : 's'} awaiting review.`,
      color: 'text-emerald-700',
      href: '/dashboard/mortgages/approvals',
    },
    {
      key: 'quick_arrears_focus',
      icon: AlertTriangle,
      title: 'Arrears Focus',
      desc: `${stats.arrears} account${stats.arrears === 1 ? '' : 's'} currently in arrears status.`,
      color: 'text-rose-700',
      href: '/dashboard/mortgages/collections',
    },
  ] as const;
  const showHeroWidget = !hiddenWidgetKeys.has(`${widgetPrefix}hero`);
  const visibleQuickActions = quickActions.filter((action) => !hiddenWidgetKeys.has(`${widgetPrefix}${action.key}`));
  const visibleModules = modules.filter((module) => !hiddenWidgetKeys.has(`${widgetPrefix}module_${module.path.replace(/\//g, '_')}`));
  const showWorkspacesWidget = !hiddenWidgetKeys.has(`${widgetPrefix}workspaces`);
  const showReportsWidget = !hiddenWidgetKeys.has(`${widgetPrefix}reports`);
  const visibleReportItems = reportItems.filter((item) => !hiddenWidgetKeys.has(`${widgetPrefix}report_${item.key}`));
  const showSummaryWidget = !hiddenWidgetKeys.has(`${widgetPrefix}summary`);

  const snapshotData = snapshot?.data ?? null;
  const snapshotLoading = snapshot === null;
  const lkr = (v: number) => `LKR ${formatAmount(v)}`;
  const summaryCards = snapshotData
    ? [
        {
          key: 'total_outstanding',
          label: 'Total Outstanding Amount',
          value: lkr(snapshotData.total_outstanding),
          tone: 'bg-amber-500',
          note: `${snapshotData.active_mortgages} running · amount to settle today (capital + interest due)`,
        },
        {
          key: 'today_collection',
          label: 'Today Collection',
          value: lkr(snapshotData.today_collection),
          tone: 'bg-blue-500',
          note: `${snapshotData.today_payments} payment(s) on ${snapshotData.as_of}`,
        },
        {
          key: 'asset_value',
          label: 'Asset Value Total',
          value: lkr(snapshotData.asset_value),
          tone: 'bg-lime-500',
          note: 'Capital still out',
        },
        {
          key: 'month_collection',
          label: 'Month Collection',
          value: lkr(snapshotData.month_collection),
          tone: 'bg-indigo-500',
          note: `${snapshotData.month_payments} payment(s) this month`,
        },
        {
          key: 'arrears',
          label: 'Arrears',
          value: lkr(snapshotData.total_arrears),
          tone: 'bg-rose-500',
          note: `${snapshotData.mortgages_in_arrears} mortgage(s) in arrears`,
        },
        {
          key: 'imagine_profit',
          label: 'Imagine Profit',
          value: lkr(snapshotData.imagine_profit),
          tone: 'bg-emerald-500',
          note: 'Interest in the schedules of running mortgages',
        },
        {
          key: 'today_profit',
          label: 'Today Profit',
          value: lkr(snapshotData.today_profit),
          tone: 'bg-teal-500',
          note: 'Interest in today\'s payments',
        },
        {
          key: 'month_profit',
          label: 'Month Profit',
          value: lkr(snapshotData.month_profit),
          tone: 'bg-sky-500',
          note: 'Interest in this month\'s payments',
        },
      ].filter((card) => !hiddenWidgetKeys.has(`${widgetPrefix}summary_${card.key}`))
    : [];

  const isAnyWidgetVisible =
    showSummaryWidget ||
    showHeroWidget ||
    visibleQuickActions.length > 0 ||
    showWorkspacesWidget ||
    showReportsWidget;

  const pageFallback = (
    <div className="flex min-h-screen items-center justify-center bg-slate-50">
      <div className="flex flex-col items-center gap-4">
        <div className="h-14 w-14 animate-spin rounded-full border-2 border-cyan-400/30 border-t-cyan-400" />
        <p className="text-sm font-medium text-cyan-100/80">Loading mortgage hub...</p>
      </div>
    </div>
  );

  if (!token) {
    return <ClientMountGate fallback={pageFallback}>{pageFallback}</ClientMountGate>;
  }

  return (
    <ClientMountGate fallback={pageFallback}>
      <div className="relative min-h-screen overflow-hidden bg-slate-50">

        <div className="relative z-10 mx-auto max-w-none space-y-6 px-4 py-6 sm:px-6 lg:px-8">
          <ModuleTopBar
            title="Mortgages"
            onBack={() => router.push('/dashboard')}
            backLabel="Back to Dashboard"
            actionCenterCount={actionCenterTotalCount}
            displayName={displayName}
            roleName={roleName}
            onLogout={handleLogout}
            inset
          />

          {widgetNotice ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              {widgetNotice}
            </div>
          ) : null}
          {!isAnyWidgetVisible ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              All widgets are hidden on this page. Restore hidden widgets from dashboard.
            </div>
          ) : null}

          {showHeroWidget ? (
          <section className="relative overflow-hidden rounded-lg border border-slate-200 bg-white text-slate-900 shadow-sm">
            <WidgetCloseGate>
              <button
                type="button"
                onClick={() => void hideWidget(`${widgetPrefix}hero`)}
                className="absolute right-3 top-3 z-20 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600"
                aria-label="Hide hero widget"
              >
                ×
              </button>
            </WidgetCloseGate>
            <div className="relative p-6 md:p-8">
              <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
                <div className="max-w-2xl">
                  <span className="inline-flex items-center gap-2 text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    Mortgage Command Center
                  </span>
                  <h1 className="mt-4 text-xl font-semibold">Mortgage Operations Hub</h1>
                  <p className="mt-2 text-sm leading-relaxed text-slate-500 md:text-base">
                    Originate applications, process approvals, manage collections, and analyze portfolio performance from one workspace.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2 text-xs text-slate-500">
                    <span className="rounded-lg bg-white px-2.5 py-1">Dashboard</span>
                    <span className="text-slate-500">/</span>
                    <span className="rounded-lg bg-slate-50 px-2.5 py-1 font-semibold text-slate-900">Mortgages</span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => router.push('/dashboard/mortgages/create')}
                    className="inline-flex items-center gap-2 rounded-lg bg-cyan-700 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-cyan-800"
                  >
                    <Plus className="h-4 w-4" />
                    New Application
                  </button>
                  <button
                    type="button"
                    onClick={() => router.push('/dashboard')}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 transition hover:bg-slate-50"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Dashboard
                  </button>
                  <button
                    type="button"
                    onClick={() => token && loadStats(token)}
                    disabled={loading}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 transition hover:bg-slate-50 disabled:opacity-60"
                  >
                    <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                    Refresh
                  </button>
                </div>
              </div>

              <div className="mt-6 flex flex-wrap gap-2">
                {[
                  { label: 'Approvals', href: '/dashboard/mortgages/approvals' },
                  { label: 'Portfolio', href: '/dashboard/mortgages/portfolio' },
                  { label: 'Collections', href: '/dashboard/mortgages/collections' },
                  { label: 'Reports', href: '/dashboard/mortgages/reports' },
                ].map((link) => (
                  <button
                    key={link.href}
                    type="button"
                    onClick={() => router.push(link.href)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 transition hover:bg-slate-50"
                  >
                    {link.label}
                  </button>
                ))}
              </div>
            </div>
          </section>
          ) : null}

          {visibleQuickActions.length > 0 ? (
          <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {visibleQuickActions.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => router.push(item.href)}
                className="rounded-lg border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-cyan-200 relative"
              >
                <WidgetCloseGate>
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      void hideWidget(`${widgetPrefix}${item.key}`);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        event.stopPropagation();
                        void hideWidget(`${widgetPrefix}${item.key}`);
                      }
                    }}
                    className="absolute right-2 top-2 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600"
                    aria-label={`Hide ${item.title} widget`}
                  >
                    ×
                  </span>
                </WidgetCloseGate>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <item.icon className={`h-5 w-5 ${item.color}`} />
                    <p className="font-bold text-slate-900">{item.title}</p>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                </div>
                <p className="mt-2 text-sm text-slate-600">{item.desc}</p>
              </button>
            ))}
          </section>
          ) : null}

          {showSummaryWidget ? (
          <section className="relative rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
            <WidgetCloseGate>
              <button
                type="button"
                onClick={() => void hideWidget(`${widgetPrefix}summary`)}
                className="absolute right-3 top-3 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600"
                aria-label="Hide mortgage summary"
              >
                ×
              </button>
            </WidgetCloseGate>
            <div className="mb-4 flex items-center justify-between gap-3 pr-8">
              <h2 className="text-sm font-semibold text-slate-900">Summary</h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSnapshot(null);
                    setSnapshotReload((n) => n + 1);
                  }}
                  className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-600 hover:border-cyan-300 hover:text-cyan-800"
                >
                  Refresh
                </button>
                <span className="rounded-full border border-cyan-200 bg-cyan-50 px-2.5 py-1 text-xs font-semibold text-cyan-700">Live Snapshot</span>
              </div>
            </div>
            {snapshotLoading ? (
              <div className="space-y-2">
                <div className="h-4 w-2/3 animate-pulse rounded bg-slate-100" />
                <div className="h-4 w-1/2 animate-pulse rounded bg-slate-100" />
                <div className="h-4 w-3/4 animate-pulse rounded bg-slate-100" />
              </div>
            ) : snapshot?.error ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{snapshot.error}</div>
            ) : summaryCards.length === 0 ? (
              <div className="rounded-lg border border-slate-200 bg-white px-4 py-4 text-sm text-slate-500">All summary cards are hidden.</div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
                {summaryCards.map((card) => (
                  <div key={card.key} className="relative rounded-lg border border-cyan-100 bg-white p-4">
                    <WidgetCloseGate>
                      <button
                        type="button"
                        onClick={() => void hideWidget(`${widgetPrefix}summary_${card.key}`)}
                        className="absolute right-3 top-3 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600"
                        aria-label={`Hide ${card.label} summary card`}
                      >
                        ×
                      </button>
                    </WidgetCloseGate>
                    <div className={`mb-3 h-1.5 w-20 rounded-full ${card.tone}`}></div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{card.label}</p>
                    <p className="mt-1 text-lg font-extrabold text-slate-900">{card.value}</p>
                    <p className="mt-1 text-[11px] text-slate-500">{card.note}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
          ) : null}

          {showWorkspacesWidget ? (
          <section className="relative">
            <WidgetCloseGate>
              <button
                type="button"
                onClick={() => void hideWidget(`${widgetPrefix}workspaces`)}
                className="absolute right-0 top-0 z-20 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600"
                aria-label="Hide workspaces widget"
              >
                ×
              </button>
            </WidgetCloseGate>
            <div className="mb-4 flex items-end justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-700">Modules</p>
                <h2 className="mt-1 text-lg font-semibold text-slate-900">Mortgage Workspaces</h2>
                <p className="text-sm text-slate-500">Open a dedicated page for each mortgage operation.</p>
              </div>
            </div>

            {visibleModules.length === 0 ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                All workspace cards are hidden. Restore hidden widgets from dashboard.
              </div>
            ) : (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
              {visibleModules.map((option) => {
                const Icon = option.icon;
                return (
                  <button
                    key={option.title}
                    type="button"
                    onClick={() => router.push(option.path)}
                    className="group relative overflow-hidden rounded-lg border border-slate-200 bg-white text-left shadow-sm transition hover:-translate-y-0.5"
                  >
                    <WidgetCloseGate>
                      <span
                        role="button"
                        tabIndex={0}
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          void hideWidget(`${widgetPrefix}module_${option.path.replace(/\//g, '_')}`);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            event.stopPropagation();
                            void hideWidget(`${widgetPrefix}module_${option.path.replace(/\//g, '_')}`);
                          }
                        }}
                        className="absolute right-2 top-2 z-20 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600"
                        aria-label={`Hide ${option.title} widget`}
                      >
                        ×
                      </span>
                    </WidgetCloseGate>
                    <div className={`absolute inset-x-0 top-0 h-1 ${option.accent}`} />
                    <div className={`absolute inset-0 r ${option.bg} opacity-0 transition group-hover:opacity-100`} />
                    <div className="relative p-6">
                      <div className="flex items-start justify-between gap-3">
                        <div className={`flex h-14 w-14 items-center justify-center rounded-lg r ${option.color} text-white shadow-sm transition`}>
                          <Icon className="h-7 w-7" />
                        </div>
                        <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-slate-600">
                          {option.tag}
                        </span>
                      </div>
                      <h3 className="mt-4 text-xl font-black tracking-tight text-slate-900">{option.title}</h3>
                      <p className="mt-2 text-sm leading-relaxed text-slate-600">{option.description}</p>
                      <div className="mt-5 inline-flex items-center gap-2 text-sm font-bold text-cyan-800 transition group-hover:gap-3">
                        Open workspace
                        <ArrowRight className="h-4 w-4" />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
            )}
          </section>
          ) : null}

          {showReportsWidget ? (
          <section className="relative">
            <WidgetCloseGate>
              <button
                type="button"
                onClick={() => void hideWidget(`${widgetPrefix}reports`)}
                className="absolute right-0 top-0 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600"
                aria-label="Hide mortgage reports"
              >
                ×
              </button>
            </WidgetCloseGate>
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Reports</h2>

            {visibleReportItems.length > 0 ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
                {visibleReportItems.map((item) => (
                  <div
                    key={item.key}
                    className="dash-fade-in dash-card-bg group relative rounded-lg border border-slate-200 transition duration-200 hover:-translate-y-0.5 hover:border-cyan-300 hover:shadow-md motion-reduce:hover:translate-y-0"
                  >
                    <button type="button" onClick={() => router.push(item.path)} className="block w-full p-5 pr-10 text-left">
                      <span className="flex h-10 w-10 items-center justify-center rounded-md bg-cyan-50 text-cyan-700 transition-colors group-hover:bg-cyan-100">
                        <item.icon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <span className="mt-3 block text-sm font-semibold text-slate-900">{item.title}</span>
                      <span className="mt-1 block text-xs leading-relaxed text-slate-500">{item.description}</span>
                    </button>
                    <WidgetCloseGate>
                      <button
                        type="button"
                        onClick={() => void hideWidget(`${widgetPrefix}report_${item.key}`)}
                        className="absolute right-2 top-2 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600"
                        aria-label={`Hide ${item.title}`}
                      >
                        ×
                      </button>
                    </WidgetCloseGate>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-lg border border-slate-200 bg-white px-4 py-4 text-sm text-slate-500">All mortgage reports are hidden.</div>
            )}
          </section>
          ) : null}
        </div>
      </div>
    </ClientMountGate>
  );
}
