'use client';

import ModuleTopBar from '@/app/components/ModuleTopBar';
import { InlineSkeleton } from '@/app/components/PageSkeleton';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import { getApiBaseUrl } from '@/lib/api';
import { logoutUser } from '@/lib/logout';
import { WidgetCloseGate } from '@/lib/useWidgetsFixed';
import { Banknote, ClipboardCheck, FileBarChart2, HandCoins, House, Receipt, ReceiptText, ShieldAlert, UserCog, UserX, Users, Wallet, TrendingUp, History, Scale, Hourglass, type LucideIcon } from 'lucide-react';

type AuthUser = {
  name?: string;
  email?: string;
  designation?: { name?: string } | null;
  roles?: Array<{ name?: string }>;
};

/** Response of GET /api/finances/summary-snapshot (FinanceController::summarySnapshot). */
type SnapshotGroup = { loans: number; outstanding: number; asset_value: number; imagine_profit: number };
type FinanceSnapshot = {
  as_of: string;
  active_loans: number;
  total_outstanding: number;
  asset_value: number;
  imagine_profit: number;
  today_collection: number;
  today_profit: number;
  today_payments: number;
  month_collection: number;
  month_profit: number;
  month_payments: number;
  by_type: { leasing: SnapshotGroup; speed_draft: SnapshotGroup };
};

/** Response of GET /api/finances/charge-summary (totals are added up on the server). */
type ChargeSummary = {
  rows: number;
  document: number;
  insurance: number;
  stamp: number;
  processing: number;
  other: number;
  total: number;
  status_options: string[];
  product_options: string[];
};

type OperationItem = {
  key: string;
  title: string;
  description: string;
  path: string;
  icon: LucideIcon;
};

const widgetPrefix = 'finance_dashboard_widget_';

const operationItems: OperationItem[] = [
  { key: 'issue_finance', title: 'Issue Finance', description: 'Create a new finance agreement.', path: '/dashboard/finance/issue', icon: Banknote },
  { key: 'approvals', title: 'Approvals', description: 'Review, approve or reject applications.', path: '/dashboard/finance/approvals', icon: ClipboardCheck },
  { key: 'customer_handling', title: 'Customers', description: 'Finance customers and their contracts.', path: '/dashboard/finance/customers', icon: UserCog },
  { key: 'finance_reports', title: 'Reports', description: 'Portfolio, arrears and collection reports.', path: '/dashboard/finance/reports', icon: FileBarChart2 },
  { key: 'finance_collection', title: 'Collections', description: 'Take payments and check dues.', path: '/dashboard/finance/collections', icon: HandCoins },
];

// Reports section (after Charges Taken). Add more reports here.
const reportItems: OperationItem[] = [
  {
    key: 'leasing_due_today',
    title: 'Finance / Lease Amount To Be Collected Today',
    description: 'Finances due today: amount to collect, paid today and still to collect. Staff see only finances assigned to their account.',
    path: '/dashboard/finance/reports/leasing-due-today',
    icon: Hourglass,
  },
  {
    key: 'leasing_collection',
    title: 'Finance / Leasing Collection Report',
    description: 'Payments taken in a date range: amount, interest, capital, by day and by collector.',
    path: '/dashboard/finance/reports/leasing-collection',
    icon: ReceiptText,
  },
  {
    key: 'leasing_charges',
    title: 'Finance / Leasing Charges Report',
    description: 'Document, insurance, stamp and other charges of finances started in a period, plus extra charges.',
    path: '/dashboard/finance/reports/leasing-charges',
    icon: Receipt,
  },
  {
    key: 'leasing_par',
    title: 'Finance / Leasing PAR Report',
    description: 'Portfolio at Risk: capital owed on late finances, grouped by days late (PAR 1, 30, 90).',
    path: '/dashboard/finance/reports/leasing-par',
    icon: ShieldAlert,
  },
  {
    key: 'leasing_active_members',
    title: 'Finance / Leasing Active Member Report',
    description: 'Customers with active finances: contract, paid, still owed and arrears per member.',
    path: '/dashboard/finance/reports/leasing-active-members',
    icon: Users,
  },
  {
    key: 'leasing_not_paid',
    title: 'Finance / Leasing Not Paid Report',
    description: 'Active finances with no payment on a day or in a date range, with what is due to collect.',
    path: '/dashboard/finance/reports/leasing-not-paid',
    icon: UserX,
  },
  {
    key: 'leasing_disbursement',
    title: 'Finance / Leasing Disbursement Report',
    description: 'Finances paid out in a date range: amount disbursed, charges, contract, by product and officer.',
    path: '/dashboard/finance/reports/leasing-disbursement',
    icon: Wallet,
  },
  {
    key: 'leasing_repayment',
    title: 'Finance / Leasing Repayment Report',
    description: 'How well each finance is repaid: paid vs should have paid, on-time %, rating and payments in a month.',
    path: '/dashboard/finance/reports/leasing-repayment',
    icon: TrendingUp,
  },
  {
    key: 'leasing_customer_history',
    title: 'Finance / Leasing Customer Payment History',
    description: 'Pick a customer: all their finances, every payment, and the payment timeline with arrears and balance.',
    path: '/dashboard/finance/reports/leasing-customer-history',
    icon: History,
  },
  {
    key: 'leasing_outstanding',
    title: 'Finance / Leasing Outstanding Customers',
    description: 'Every active finance that still owes: still owed, capital owed, arrears and what was paid in a period.',
    path: '/dashboard/finance/reports/leasing-outstanding',
    icon: Scale,
  },
];

const closeButtonClass =
  'inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600';
const fieldClass =
  'w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500';
const labelClass = 'mb-1 block text-xs font-medium text-slate-500';

// Login details live in browser storage. Read them with useSyncExternalStore so the server render
// (no storage) and the first browser render match.
function subscribeStorage(onChange: () => void) {
  window.addEventListener('storage', onChange);
  return () => window.removeEventListener('storage', onChange);
}
function readStorage(key: string): string {
  try {
    return localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function formatAmount(v: number): string {
  return Number.isFinite(v) ? v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-';
}

function statusLabel(status: string): string {
  return status.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

export default function FinanceManagementPage() {
  const router = useRouter();
  const token = useSyncExternalStore(subscribeStorage, () => readStorage('token'), () => '');
  const storedUser = useSyncExternalStore(subscribeStorage, () => readStorage('auth_user'), () => '');
  const authUser = useMemo<AuthUser | null>(() => {
    if (!storedUser) return null;
    try {
      return JSON.parse(storedUser) as AuthUser;
    } catch {
      return null;
    }
  }, [storedUser]);
  const [actionCenterTotalCount, setActionCenterTotalCount] = useState(0);
  const [hiddenWidgetKeys, setHiddenWidgetKeys] = useState<string[]>([]);
  const [widgetNotice, setWidgetNotice] = useState('');

  // Charge Preview filters. Default "issued" = active + settled (rejected / pending were never given out).
  const [chargeSearch, setChargeSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [chargeStatusFilter, setChargeStatusFilter] = useState('issued');
  const [chargeProductFilter, setChargeProductFilter] = useState('all');
  const [chargeFromDate, setChargeFromDate] = useState('');
  const [chargeToDate, setChargeToDate] = useState('');
  const [chargeReload, setChargeReload] = useState(0);
  // Last answer from the server, tagged with the filters it was for. "Loading" = the filters changed
  // since the last answer. summary is null when the request failed.
  const [chargeResult, setChargeResult] = useState<{ key: string; summary: ChargeSummary | null; error: string } | null>(null);
  const [lastSummary, setLastSummary] = useState<ChargeSummary | null>(null);

  // Live snapshot (Summary cards). null = loading.
  const [snapshot, setSnapshot] = useState<{ data: FinanceSnapshot | null; error: string } | null>(null);
  const [snapshotReload, setSnapshotReload] = useState(0);

  useEffect(() => {
    if (!readStorage('token')) router.push('/');
  }, [router]);

  const authHeaders = useCallback(
    (authToken: string) => ({ Authorization: `Bearer ${authToken}`, Accept: 'application/json' }),
    []
  );

  // Action Center count for the top bar.
  useEffect(() => {
    if (!token) return;
    axios
      .get(`${getApiBaseUrl()}/notifications/preview`, { headers: authHeaders(token), params: { limit: 4 } })
      .then((response) => setActionCenterTotalCount(Number(response.data?.action_center_total || 0)))
      .catch(() => setActionCenterTotalCount(0));
  }, [token, authHeaders]);

  // Widget preferences (hidden cards).
  useEffect(() => {
    if (!token) return;
    axios
      .get(`${getApiBaseUrl()}/dashboard/widgets`, { headers: authHeaders(token) })
      .then((response) => {
        const rows: Array<{ widget_key?: unknown; is_visible?: unknown }> = Array.isArray(response.data?.data)
          ? response.data.data
          : Array.isArray(response.data?.widgets)
            ? response.data.widgets
            : [];
        setHiddenWidgetKeys(
          rows
            .filter(
              (item) =>
                typeof item.widget_key === 'string' &&
                item.widget_key.startsWith(widgetPrefix) &&
                (item.is_visible === false || Number(item.is_visible) === 0)
            )
            .map((item) => String(item.widget_key))
        );
      })
      .catch(() => setWidgetNotice('Failed to load widget preferences.'));
  }, [token, authHeaders]);

  const hideWidget = useCallback(
    async (widgetKey: string) => {
      setHiddenWidgetKeys((prev) => (prev.includes(widgetKey) ? prev : [...prev, widgetKey]));
      if (!token) return;
      try {
        await axios.post(
          `${getApiBaseUrl()}/dashboard/widgets`,
          { widget_key: widgetKey, is_visible: 0 },
          { headers: authHeaders(token) }
        );
        setWidgetNotice('');
      } catch {
        setWidgetNotice('Failed to save widget preference.');
      }
    },
    [token, authHeaders]
  );

  // Wait until the user stops typing before asking the server.
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(chargeSearch.trim()), 350);
    return () => clearTimeout(timer);
  }, [chargeSearch]);

  const dateRangeInvalid = Boolean(chargeFromDate && chargeToDate && chargeFromDate > chargeToDate);
  const chargeRequestKey = JSON.stringify([chargeStatusFilter, chargeProductFilter, chargeFromDate, chargeToDate, debouncedSearch, chargeReload]);
  const chargeLoading = !dateRangeInvalid && chargeResult?.key !== chargeRequestKey;
  const chargeError = chargeResult?.key === chargeRequestKey ? chargeResult.error : '';
  // While new totals load, keep showing the last good ones (faded). Never show totals after a failed load.
  const chargeSummary = chargeError ? null : chargeResult?.key === chargeRequestKey ? chargeResult.summary : lastSummary;

  // Charge totals are added up on the server, for all contracts (no 1,000-row limit).
  useEffect(() => {
    if (!token || dateRangeInvalid) return;
    const controller = new AbortController();
    const requestKey = chargeRequestKey;

    axios
      .get(`${getApiBaseUrl()}/finances/charge-summary`, {
        headers: authHeaders(token),
        signal: controller.signal,
        params: {
          status: chargeStatusFilter,
          product_type: chargeProductFilter === 'all' ? undefined : chargeProductFilter,
          from: chargeFromDate || undefined,
          to: chargeToDate || undefined,
          search: debouncedSearch || undefined,
        },
      })
      .then((response) => {
        const d = response.data || {};
        const summary: ChargeSummary = {
          rows: Number(d.rows || 0),
          document: Number(d.document || 0),
          insurance: Number(d.insurance || 0),
          stamp: Number(d.stamp || 0),
          processing: Number(d.processing || 0),
          other: Number(d.other || 0),
          total: Number(d.total || 0),
          status_options: Array.isArray(d.status_options) ? d.status_options.map(String) : [],
          product_options: Array.isArray(d.product_options) ? d.product_options.map(String) : [],
        };
        setLastSummary(summary);
        setChargeResult({ key: requestKey, summary, error: '' });
      })
      .catch((error: unknown) => {
        if (axios.isCancel(error)) return;
        // Never show 0.00 when the data did not load: hide the totals and say so.
        setChargeResult({ key: requestKey, summary: null, error: 'Could not load the charge totals. Please try again.' });
      });

    return () => controller.abort();
  }, [token, authHeaders, chargeStatusFilter, chargeProductFilter, chargeFromDate, chargeToDate, debouncedSearch, dateRangeInvalid, chargeRequestKey]);

  // Summary figures are added up on the server (all active loans and payments, business date).
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    axios
      .get(`${getApiBaseUrl()}/finances/summary-snapshot`, { headers: authHeaders(token), signal: controller.signal })
      .then((response) => setSnapshot({ data: response.data as FinanceSnapshot, error: '' }))
      .catch((error: unknown) => {
        if (axios.isCancel(error)) return;
        // Never show 0.00 when the data did not load.
        setSnapshot({ data: null, error: 'Could not load the summary. Please try again.' });
      });
    return () => controller.abort();
  }, [token, authHeaders, snapshotReload]);

  const handleLogout = () => void logoutUser((path) => router.push(path));

  const displayName = String(authUser?.name || authUser?.email || 'User').trim();
  const roleName = String(authUser?.designation?.name || authUser?.roles?.[0]?.name || 'Staff').trim();

  const showHeaderWidget = !hiddenWidgetKeys.includes(`${widgetPrefix}header`);
  const showOperationsWidget = !hiddenWidgetKeys.includes(`${widgetPrefix}operations`);
  const showChargePreviewWidget = !hiddenWidgetKeys.includes(`${widgetPrefix}charge_preview`);
  const showSummaryWidget = !hiddenWidgetKeys.includes(`${widgetPrefix}summary`);
  const visibleOperationItems = operationItems.filter(
    (item) => !hiddenWidgetKeys.includes(`${widgetPrefix}operation_${item.key}`)
  );
  const showReportsWidget = !hiddenWidgetKeys.includes(`${widgetPrefix}reports`);
  const visibleReportItems = reportItems.filter((item) => !hiddenWidgetKeys.includes(`${widgetPrefix}report_${item.key}`));
  const showAnyWidget = showHeaderWidget || showSummaryWidget || showOperationsWidget || showChargePreviewWidget || showReportsWidget;

  const statusOptions = ['issued', 'all', ...(chargeSummary?.status_options ?? []).filter((s) => s !== 'issued' && s !== 'all')];
  const productOptions = chargeSummary?.product_options ?? [];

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
          note: `${snapshotData.active_loans} active · Leasing ${formatAmount(snapshotData.by_type.leasing.outstanding)} · Speed Draft ${formatAmount(snapshotData.by_type.speed_draft.outstanding)}`,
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
          note: `Capital still out · Leasing ${formatAmount(snapshotData.by_type.leasing.asset_value)} · Speed Draft ${formatAmount(snapshotData.by_type.speed_draft.asset_value)}`,
        },
        {
          key: 'month_collection',
          label: 'Month Collection',
          value: lkr(snapshotData.month_collection),
          tone: 'bg-indigo-500',
          note: `${snapshotData.month_payments} payment(s) this month`,
        },
        {
          key: 'imagine_profit',
          label: 'Imagine Profit',
          value: lkr(snapshotData.imagine_profit),
          tone: 'bg-emerald-500',
          note: `Contract interest of active loans · Leasing ${formatAmount(snapshotData.by_type.leasing.imagine_profit)} · Speed Draft ${formatAmount(snapshotData.by_type.speed_draft.imagine_profit)}`,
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
      ].filter((card) => !hiddenWidgetKeys.includes(`${widgetPrefix}summary_${card.key}`))
    : [];

  const chargeTiles = chargeSummary
    ? [
        { label: 'Contracts', value: String(chargeSummary.rows) },
        { label: 'Document', value: formatAmount(chargeSummary.document) },
        { label: 'Insurance', value: formatAmount(chargeSummary.insurance) },
        { label: 'Stamp', value: formatAmount(chargeSummary.stamp) },
        { label: 'Processing + other', value: formatAmount(chargeSummary.processing + chargeSummary.other) },
        { label: 'Total charges', value: formatAmount(chargeSummary.total), strong: true },
      ]
    : [];

  if (!token) {
    return <div className="min-h-screen bg-slate-50" />;
  }

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-6">
      <ModuleTopBar
        title="Finance"
        onBack={() => router.push('/dashboard')}
        backLabel="Back to Dashboard"
        actionCenterCount={actionCenterTotalCount}
        displayName={displayName}
        roleName={roleName}
        onLogout={handleLogout}
        inset
      />

      <div className="mt-6 space-y-6">
        {widgetNotice ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">{widgetNotice}</div>
        ) : null}

        {!showAnyWidget ? (
          <div className="rounded-lg border border-slate-200 bg-white px-4 py-5 text-sm text-slate-600">
            All sections are hidden. Use &quot;Restore Hidden Widgets&quot; on the main dashboard to show them again.
          </div>
        ) : null}

        {showHeaderWidget ? (
          <div className="relative flex flex-wrap items-start justify-between gap-4 rounded-lg border border-slate-200 bg-white p-5 pr-12">
            <WidgetCloseGate>
              <button
                type="button"
                onClick={() => void hideWidget(`${widgetPrefix}header`)}
                className={`absolute right-3 top-3 ${closeButtonClass}`}
                aria-label="Hide finance header"
              >
                ×
              </button>
            </WidgetCloseGate>
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Finance</p>
              <h1 className="mt-1 text-xl font-semibold text-slate-900">Vehicle leasing and Speed Draft</h1>
              <p className="mt-1 max-w-xl text-sm text-slate-500">
                Issue new finance, approve applications, take payments and check the charges taken.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => router.push('/dashboard/finance/issue')}
                className="inline-flex items-center gap-2 rounded-md bg-cyan-700 px-4 py-2 text-sm font-medium text-white hover:bg-cyan-800"
              >
                <Banknote className="h-4 w-4" aria-hidden="true" />
                Issue Finance
              </button>
              <button
                type="button"
                onClick={() => router.push('/dashboard/mortgages')}
                className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:border-cyan-300 hover:text-cyan-800"
              >
                <House className="h-4 w-4" aria-hidden="true" />
                Mortgages
              </button>
            </div>
          </div>
        ) : null}

        {showSummaryWidget ? (
          <section className="relative rounded-lg border border-slate-200 bg-white p-5">
            <WidgetCloseGate>
              <button
                type="button"
                onClick={() => void hideWidget(`${widgetPrefix}summary`)}
                className={`absolute right-3 top-3 ${closeButtonClass}`}
                aria-label="Hide finance summary"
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
              <InlineSkeleton lines={3} />
            ) : snapshot?.error ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{snapshot.error}</div>
            ) : summaryCards.length === 0 ? (
              <div className="rounded-lg border border-slate-200 bg-white px-4 py-4 text-sm text-slate-500">All summary cards are hidden.</div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {summaryCards.map((card) => (
                  <div key={card.key} className="relative rounded-lg border border-cyan-100 bg-white p-4">
                    <WidgetCloseGate>
                      <button
                        type="button"
                        onClick={() => void hideWidget(`${widgetPrefix}summary_${card.key}`)}
                        className={`absolute right-3 top-3 z-10 ${closeButtonClass}`}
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

        {showOperationsWidget ? (
          <section className="relative">
            <WidgetCloseGate>
              <button
                type="button"
                onClick={() => void hideWidget(`${widgetPrefix}operations`)}
                className={`absolute right-0 top-0 ${closeButtonClass}`}
                aria-label="Hide finance sections"
              >
                ×
              </button>
            </WidgetCloseGate>
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Sections</h2>

            {visibleOperationItems.length > 0 ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
                {visibleOperationItems.map((item) => (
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
                        onClick={() => void hideWidget(`${widgetPrefix}operation_${item.key}`)}
                        className={`absolute right-2 top-2 ${closeButtonClass}`}
                        aria-label={`Hide ${item.title}`}
                      >
                        ×
                      </button>
                    </WidgetCloseGate>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-lg border border-slate-200 bg-white px-4 py-4 text-sm text-slate-500">All finance sections are hidden.</div>
            )}
          </section>
        ) : null}

        {showChargePreviewWidget ? (
          <section className="relative space-y-4 rounded-lg border border-slate-200 bg-white p-5">
            <WidgetCloseGate>
              <button
                type="button"
                onClick={() => void hideWidget(`${widgetPrefix}charge_preview`)}
                className={`absolute right-3 top-3 ${closeButtonClass}`}
                aria-label="Hide charge preview"
              >
                ×
              </button>
            </WidgetCloseGate>

            <div className="pr-8">
              <h2 className="text-sm font-semibold text-slate-900">Charges taken</h2>
              <p className="mt-1 text-xs text-slate-500">
                Document, insurance, stamp, processing and other charges. By default only issued contracts (active and settled) are counted. Dates are the contract start date.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-5">
              <div>
                <label htmlFor="charge-search" className={labelClass}>Search</label>
                <input
                  id="charge-search"
                  value={chargeSearch}
                  onChange={(e) => setChargeSearch(e.target.value)}
                  placeholder="ID, customer, product, vehicle"
                  className={fieldClass}
                />
              </div>
              <div>
                <label htmlFor="charge-status" className={labelClass}>Status</label>
                <select id="charge-status" value={chargeStatusFilter} onChange={(e) => setChargeStatusFilter(e.target.value)} className={fieldClass}>
                  {statusOptions.map((status) => (
                    <option key={`status-${status}`} value={status}>
                      {status === 'issued' ? 'Issued (active + settled)' : status === 'all' ? 'All statuses' : statusLabel(status)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="charge-product" className={labelClass}>Product</label>
                <select id="charge-product" value={chargeProductFilter} onChange={(e) => setChargeProductFilter(e.target.value)} className={fieldClass}>
                  <option value="all">All products</option>
                  {productOptions.map((product) => (
                    <option key={`product-${product}`} value={product}>{product}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="charge-from" className={labelClass}>Start date from</label>
                <input id="charge-from" type="date" value={chargeFromDate} onChange={(e) => setChargeFromDate(e.target.value)} className={fieldClass} />
              </div>
              <div>
                <label htmlFor="charge-to" className={labelClass}>Start date to</label>
                <input id="charge-to" type="date" value={chargeToDate} onChange={(e) => setChargeToDate(e.target.value)} className={fieldClass} />
              </div>
            </div>

            {dateRangeInvalid ? (
              <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                &quot;Start date from&quot; is after &quot;Start date to&quot;. Please fix the dates.
              </div>
            ) : chargeError ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                <span>{chargeError}</span>
                <button
                  type="button"
                  onClick={() => setChargeReload((n) => n + 1)}
                  className="rounded-md border border-red-200 bg-white px-3 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                >
                  Try again
                </button>
              </div>
            ) : chargeLoading && !chargeSummary ? (
              <InlineSkeleton lines={2} />
            ) : (
              <div className={`grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6 ${chargeLoading ? 'opacity-60' : ''}`} aria-busy={chargeLoading}>
                {chargeTiles.map((tile) => (
                  <div key={tile.label} className={`rounded-md border p-3 ${tile.strong ? 'border-cyan-200 bg-cyan-50' : 'border-slate-200 bg-slate-50'}`}>
                    <p className="text-xs font-medium text-slate-500">{tile.label}</p>
                    <p className={`mt-1 text-base font-semibold ${tile.strong ? 'text-cyan-900' : 'text-slate-900'}`}>{tile.value}</p>
                  </div>
                ))}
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
                className={`absolute right-0 top-0 ${closeButtonClass}`}
                aria-label="Hide finance reports"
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
                        className={`absolute right-2 top-2 ${closeButtonClass}`}
                        aria-label={`Hide ${item.title}`}
                      >
                        ×
                      </button>
                    </WidgetCloseGate>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-lg border border-slate-200 bg-white px-4 py-4 text-sm text-slate-500">All finance reports are hidden.</div>
            )}
          </section>
        ) : null}
      </div>
    </div>
  );
}
