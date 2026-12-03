'use client';

import ModuleTopBar from '@/app/components/ModuleTopBar';
import CompanyNameText from '@/app/components/CompanyNameText';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import axios from 'axios';
import Badge from '../../_components/Badge';
import ClientMountGate from '@/app/components/ClientMountGate';
import { getApiBaseUrl } from '@/lib/api';
import { WidgetCloseGate } from '@/lib/useWidgetsFixed';
import {
  ArrowLeft,
  Banknote,
  ChevronRight,
  FileText,
  Download,
  History,
  List,
  Receipt,
  RefreshCw,
} from 'lucide-react';

type AuthUser = {
  id?: number;
  name?: string;
  email?: string;
  designation?: { id?: number; name?: string | null } | null;
  roles?: Array<{ id?: number; name?: string }>;
};

function toNumber(v: unknown): number {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? 0));
  return Number.isFinite(n) ? n : 0;
}

function parseDateValue(value: unknown): Date | null {
  if (!value) return null;
  const raw = String(value).trim();
  const dateOnly = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (dateOnly) {
    const [, year, month, day] = dateOnly;
    const parsed = new Date(Number(year), Number(month) - 1, Number(day));
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function formatAmount(v: unknown): string {
  const n = toNumber(v);
  if (!Number.isFinite(n) && v == null) return '—';
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDate(v: unknown): string {
  const date = parseDateValue(v);
  if (!date) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

function capitalizeMethod(method: unknown): string {
  const value = String(method || '—');
  if (value === '—') return value;
  return value.charAt(0).toUpperCase() + value.slice(1);
}

export default function MortgagePayments() {
  const params = useParams();
  const router = useRouter();
  const [token, setToken] = useState('');
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [actionCenterTotalCount, setActionCenterTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [payments, setPayments] = useState<any[]>([]);
  const [mortgage, setMortgage] = useState<any>(null);
  const [hiddenWidgetKeys, setHiddenWidgetKeys] = useState<Set<string>>(new Set());
  const [widgetNotice, setWidgetNotice] = useState('');
  const [downloadingCsv, setDownloadingCsv] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const id = params?.id as string;
  const widgetPrefix = 'mortgages_payments_widget_';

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
    const t = localStorage.getItem('token');
    if (!t) {
      router.push('/');
      return;
    }
    setToken(t);
    void fetchNotificationPreview(t);

    const storedUser = localStorage.getItem('auth_user');
    if (storedUser) {
      try {
        setAuthUser(JSON.parse(storedUser) as AuthUser);
      } catch {
        setAuthUser(null);
      }
    }
  }, [fetchNotificationPreview, router]);

  const loadData = async (authToken: string) => {
    setLoading(true);
    try {
      await Promise.all([fetchMortgage(authToken), fetchPayments(authToken)]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!token || !id) return;
    loadData(token);
    void fetchWidgetPreferences(token);
  }, [token, id]);

  const fetchPayments = async (authToken: string) => {
    try {
      const res = await axios.get(`${getApiBaseUrl()}/mortgages/${id}/payments`, {
        headers: { Authorization: `Bearer ${authToken}`, Accept: 'application/json' },
      });
      const data = res.data.data || res.data;
      setPayments(Array.isArray(data) ? data : []);
    } catch (e) {
      console.error(e);
      setPayments([]);
    }
  };

  const fetchMortgage = async (authToken: string) => {
    try {
      const res = await axios.get(`${getApiBaseUrl()}/mortgages/${id}`, {
        headers: { Authorization: `Bearer ${authToken}`, Accept: 'application/json' },
      });
      setMortgage(res.data?.data ?? res.data);
    } catch (e) {
      console.error(e);
      setMortgage(null);
    }
  };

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

  const parseFileNameFromHeader = (headerValue: string | null, fallback: string): string => {
    if (!headerValue) return fallback;
    const utfMatch = headerValue.match(/filename\*=UTF-8''([^;]+)/i);
    if (utfMatch && utfMatch[1]) {
      try {
        return decodeURIComponent(utfMatch[1]);
      } catch {
        return utfMatch[1];
      }
    }

    const basicMatch = headerValue.match(/filename="?([^";]+)"?/i);
    if (basicMatch && basicMatch[1]) {
      return basicMatch[1];
    }

    return fallback;
  };

  const downloadPaymentHistory = async (format: 'csv' | 'pdf') => {
    if (!token || !id) return;

    if (format === 'csv') {
      setDownloadingCsv(true);
    } else {
      setDownloadingPdf(true);
    }

    try {
      const response = await fetch(`${getApiBaseUrl()}/mortgages/${id}/payments/export/${format}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: format === 'pdf' ? 'application/pdf' : 'text/csv',
        },
      });

      if (!response.ok) {
        throw new Error(`Failed to download ${format.toUpperCase()}`);
      }

      const blob = await response.blob();
      const fallbackName = `mortgage_${id}_payment_history.${format}`;
      const fileName = parseFileNameFromHeader(response.headers.get('Content-Disposition'), fallbackName);
      const objectUrl = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(objectUrl);
    } catch (error) {
      console.error(error);
      alert(`Unable to download ${format.toUpperCase()} right now.`);
    } finally {
      if (format === 'csv') {
        setDownloadingCsv(false);
      } else {
        setDownloadingPdf(false);
      }
    }
  };

  const monthlyRate = useMemo(() => {
    const annual = toNumber(mortgage?.interest_rate) / 100;
    return annual / 12;
  }, [mortgage]);

  const principal = useMemo(() => {
    if (!mortgage) return 0;
    const raw = mortgage.approved_amount ?? mortgage.requested_amount;
    return toNumber(raw);
  }, [mortgage]);

  const parseDate = (d: string | Date | undefined): Date | null => parseDateValue(d);

  const diffMonths = (from: Date, to: Date): number => {
    const y = to.getFullYear() - from.getFullYear();
    const m = to.getMonth() - from.getMonth();
    const total = y * 12 + m;
    return total < 0 ? 0 : total;
  };

  const enriched = useMemo(() => {
    if (!mortgage) return { rows: payments, principalAfter: principal, arrears: 0 };
    const start = parseDate(mortgage.created_at) || new Date();
    let runningPrincipal = principal;
    let arrears = 0;
    let prevDate = start;
    const rows = payments.map((p) => {
      const paidDate = parseDate(p.paid_date) || prevDate;
      const missed = diffMonths(prevDate, paidDate);
      for (let i = 0; i < missed; i++) {
        const monthInterest =
          mortgage.interest_type === 'reducing' ? runningPrincipal * monthlyRate : principal * monthlyRate;
        arrears += monthInterest;
      }

      const currentInterest =
        mortgage.interest_type === 'reducing' ? runningPrincipal * monthlyRate : principal * monthlyRate;

      const amount = toNumber(p.amount);
      const payToArrears = Math.min(amount, arrears);
      arrears -= payToArrears;
      let remaining = amount - payToArrears;

      const payToCurrentInterest = Math.min(remaining, currentInterest);
      remaining -= payToCurrentInterest;

      const totalDueThisPeriod = arrears + currentInterest;
      const deficitThisPeriod = Math.max(0, totalDueThisPeriod - (payToArrears + payToCurrentInterest));
      arrears = deficitThisPeriod;

      const principalApplied = Math.max(0, remaining);
      runningPrincipal = Math.max(0, runningPrincipal - principalApplied);

      const prevPaidDate = prevDate;
      prevDate = paidDate;
      return {
        ...p,
        last_paid_date: prevPaidDate
          ? `${prevPaidDate.getFullYear()}-${String(prevPaidDate.getMonth() + 1).padStart(2, '0')}-${String(prevPaidDate.getDate()).padStart(2, '0')}`
          : '',
        interest_due: currentInterest,
        interest_paid: payToArrears + payToCurrentInterest,
        principal_applied: principalApplied,
        arrears_after: arrears,
        principal_balance_after: runningPrincipal,
      };
    });

    return { rows, principalAfter: runningPrincipal, arrears };
  }, [payments, mortgage, principal, monthlyRate]);

  const customerName = useMemo(() => {
    const c = mortgage?.customer;
    if (!c) return '—';
    return `${c.first_name || ''} ${c.last_name || ''}`.trim() || '—';
  }, [mortgage]);

  const paymentTableColumns = [
    { key: 'paid_date', label: 'Paid Date', render: (p: any) => formatDate(p.paid_date), className: 'text-sm font-semibold text-slate-900' },
    { key: 'last_paid', label: 'Last Paid', render: (p: any) => formatDate(p.last_paid_date), className: 'text-sm text-slate-600' },
    { key: 'amount', label: 'Amount', render: (p: any) => formatAmount(p.amount), className: 'text-sm font-bold text-emerald-700' },
    { key: 'method', label: 'Method', render: (p: any) => <Badge label={capitalizeMethod(p.payment_method)} variant="info" />, className: '' },
    { key: 'interest_due', label: 'Interest Due', render: (p: any) => formatAmount(p.interest_due), className: 'text-sm font-semibold text-violet-700' },
    { key: 'interest_paid', label: 'Interest Paid', render: (p: any) => formatAmount(p.interest_paid), className: 'text-sm font-semibold text-emerald-700' },
    { key: 'principal_applied', label: 'Principal Applied', render: (p: any) => formatAmount(p.principal_applied), className: 'text-sm font-semibold text-blue-700' },
    { key: 'arrears_after', label: 'Arrears After', render: (p: any) => formatAmount(p.arrears_after), className: 'text-sm font-semibold text-rose-700' },
    { key: 'principal_balance', label: 'Principal Balance', render: (p: any) => formatAmount(p.principal_balance_after), className: 'text-sm font-bold text-slate-900' },
  ];
  const visiblePaymentTableColumns = paymentTableColumns.filter((column) => !hiddenWidgetKeys.has(`${widgetPrefix}table_column_${column.key}`));

  const showHeroWidget = !hiddenWidgetKeys.has(`${widgetPrefix}hero`);
  const showPaymentHistoryWidget = !hiddenWidgetKeys.has(`${widgetPrefix}payment_history`);
  const showAnyWidget =
    showHeroWidget ||
    showPaymentHistoryWidget;

  const pageFallback = (
    <div className="flex min-h-screen items-center justify-center bg-slate-50">
      <div className="flex flex-col items-center gap-4">
        <div className="h-14 w-14 animate-spin rounded-full border-2 border-indigo-400/30 border-t-indigo-400" />
        <p className="text-sm font-medium text-indigo-100/80">Loading payment history...</p>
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
            title="Mortgage payments"
            onBack={() => router.push('/dashboard/mortgages')}
            backLabel="Back to Mortgages"
            actionCenterCount={actionCenterTotalCount}
            displayName={displayName}
            roleName={roleName}
            onLogout={handleLogout}
            inset
          />

          {widgetNotice ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-sm text-rose-700">
              {widgetNotice}
            </div>
          ) : null}

          {!showAnyWidget ? (
            <div className="rounded-lg border border-dashed border-slate-300 bg-white p-5 text-sm text-slate-600">
              All widgets are hidden. Use Restore Hidden Widgets from the dashboard to bring them back.
            </div>
          ) : null}

          {/* Hero */}
          {showHeroWidget ? (
          <section className="relative overflow-hidden rounded-lg border border-slate-200 bg-white text-slate-900 shadow-sm">
            <div className="relative p-6 md:p-8">
              <WidgetCloseGate>
                <button
                  type="button"
                  onClick={() => void hideWidget(`${widgetPrefix}hero`)}
                  className="absolute right-4 top-4 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600"
                  aria-label="Hide payments hero widget"
                >
                  ×
                </button>
              </WidgetCloseGate>
              <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
                <div className="max-w-2xl">
                  <span className="inline-flex items-center gap-2 text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    <History className="h-3.5 w-3.5" />
                    Payment Ledger
                  </span>
                  <h1 className="mt-4 text-xl font-semibold">Mortgage #{id} Payments</h1>
                  <p className="mt-2 text-sm leading-relaxed text-slate-500 md:text-base">
                    {customerName !== '—' ? (
                      <>
                        Customer: <span className="font-semibold text-slate-900">{customerName}</span> — review collections,
                        interest allocation, and principal balance progression.
                      </>
                    ) : (
                      'Review collections, interest allocation, and principal balance progression.'
                    )}
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2 text-xs text-slate-500">
                    <span className="rounded-lg bg-white px-2.5 py-1">Mortgages</span>
                    <span className="text-slate-500">/</span>
                    <span className="rounded-lg bg-white px-2.5 py-1">#{id}</span>
                    <span className="text-slate-500">/</span>
                    <span className="rounded-lg bg-slate-50 px-2.5 py-1 font-semibold text-slate-900">Payments</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => router.push(`/dashboard/mortgages/${id}`)}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 transition hover:bg-slate-50"
                  >
                    Details
                  </button>
                  <button
                    type="button"
                    onClick={() => router.push('/dashboard/mortgages/collections')}
                    className="inline-flex items-center gap-2 rounded-lg bg-indigo-400 px-4 py-2.5 text-sm font-bold text-slate-950 shadow-sm transition hover:opacity-90"
                  >
                    <Banknote className="h-4 w-4" />
                    Collect
                  </button>
                  <button
                    type="button"
                    onClick={() => router.back()}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 transition hover:bg-slate-50"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Back
                  </button>
                </div>
              </div>

              {mortgage && (
                <div className="mt-6 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => router.push(`/dashboard/mortgages/${id}/schedule`)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 hover:bg-slate-50"
                  >
                    Schedule <ChevronRight className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => router.push(`/dashboard/mortgages/${id}/documents`)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 hover:bg-slate-50"
                  >
                    <FileText className="h-3 w-3" />
                    Documents
                  </button>
                  <button
                    type="button"
                    onClick={() => router.push('/dashboard/mortgages/portfolio')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 hover:bg-slate-50"
                  >
                    Portfolio
                  </button>
                </div>
              )}
            </div>
          </section>
          ) : null}

          {/* Payments list */}
          {showPaymentHistoryWidget ? (
          <section className="relative overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
            <WidgetCloseGate>
              <button
                type="button"
                onClick={() => void hideWidget(`${widgetPrefix}payment_history`)}
                className="absolute right-3 top-3 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600"
                aria-label="Hide payment history widget"
              >
                ×
              </button>
            </WidgetCloseGate>
            <div className="flex flex-col gap-4 border-b border-slate-100 px-5 py-4 md:flex-row md:items-center md:justify-between">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Payment History</h2>
                <p className="text-sm text-slate-500">{enriched.rows.length} transaction{enriched.rows.length === 1 ? '' : 's'} recorded</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700">
                  <List className="h-3.5 w-3.5" />
                  Table
                </div>
                <button
                  type="button"
                  onClick={() => token && loadData(token)}
                  disabled={loading}
                  className="inline-flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2 text-sm font-semibold text-indigo-800 transition hover:bg-indigo-100 disabled:opacity-60"
                >
                  <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => void downloadPaymentHistory('csv')}
                  disabled={downloadingCsv || downloadingPdf || loading || enriched.rows.length === 0}
                  className="inline-flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-60"
                >
                  <Download className={`h-4 w-4 ${downloadingCsv ? 'animate-pulse' : ''}`} />
                  {downloadingCsv ? 'Downloading CSV...' : 'Download CSV'}
                </button>
                <button
                  type="button"
                  onClick={() => void downloadPaymentHistory('pdf')}
                  disabled={downloadingPdf || downloadingCsv || loading || enriched.rows.length === 0}
                  className="inline-flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-800 transition hover:bg-rose-100 disabled:opacity-60"
                >
                  <FileText className={`h-4 w-4 ${downloadingPdf ? 'animate-pulse' : ''}`} />
                  {downloadingPdf ? 'Downloading PDF...' : 'Download PDF'}
                </button>
              </div>
            </div>

            {loading ? (
              <div className="flex flex-col items-center justify-center gap-3 py-20">
                <div className="h-10 w-10 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600" />
                <p className="text-sm font-medium text-slate-500">Loading payments...</p>
              </div>
            ) : enriched.rows.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
                <div className="flex h-16 w-16 items-center justify-center rounded-lg bg-indigo-50 text-indigo-700">
                  <Receipt className="h-8 w-8" />
                </div>
                <h3 className="mt-4 text-lg font-bold text-slate-900">No payments recorded yet</h3>
                <p className="mt-1 max-w-md text-sm text-slate-500">
                  Collections posted for this mortgage will appear here with interest and principal breakdown.
                </p>
                <button
                  type="button"
                  onClick={() => router.push('/dashboard/mortgages/collections')}
                  className="mt-5 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm"
                >
                  <Banknote className="h-4 w-4" />
                  Go to Collections
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                {visiblePaymentTableColumns.length > 0 ? (
                  <table className="min-w-[1100px] w-full">
                    <thead>
                      <tr className="bg-slate-50 text-left text-[11px] font-bold uppercase tracking-[0.14em] text-slate-600">
                        {visiblePaymentTableColumns.map((column) => (
                          <th key={column.key} className="px-4 py-3">
                            <div className="flex items-center justify-between gap-2">
                              <span>{column.label}</span>
                              <WidgetCloseGate>
                                <button
                                  type="button"
                                  onClick={() => void hideWidget(`${widgetPrefix}table_column_${column.key}`)}
                                  className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-indigo-200/70 bg-white text-[10px] font-bold text-slate-700 hover:bg-rose-50 hover:text-rose-700"
                                  aria-label={`Hide ${column.label} column`}
                                >
                                  ×
                                </button>
                              </WidgetCloseGate>
                            </div>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {enriched.rows.map((p, index) => (
                        <tr
                          key={p.id ?? index}
                          className={`transition hover:bg-indigo-50/40 ${index % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}`}
                        >
                          {visiblePaymentTableColumns.map((column) => (
                            <td key={column.key} className={`px-4 py-3 ${column.className}`}>
                              {column.render(p)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <div className="py-10 text-center text-sm text-slate-600">
                    All payment table columns are hidden.
                  </div>
                )}
              </div>
            )}
          </section>
          ) : null}
        </div>
      </div>
    </ClientMountGate>
  );
}
