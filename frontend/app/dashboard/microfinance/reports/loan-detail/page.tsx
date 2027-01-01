'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import axios from 'axios';
import { getApiBaseUrl } from '@/lib/api';
import { addSoftwareCreditFooter } from '@/lib/softwareCredit';
import { localDateString } from '@/lib/localDate';
import { WidgetCloseGate } from '@/lib/useWidgetsFixed';
import { ChartCard, RankBars, SERIES, SplitBar, TimeColumns } from '@/app/components/charts/SnapshotCharts';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

/**
 * Loan & Microfinance Detailed Report.
 * Numbers come from the server (/microfinance/collections/loan-detail-report,
 * App\Services\Microfinance\LoanDetailReport). Still owed = refundable - collected for active loans only;
 * paid off = 0. Cancelled payments are left out. Ticking loan products filters the list on screen.
 */

type ReportRow = {
  id: number;
  loan_code: string;
  customer_no: string;
  customer_name: string;
  contact_no: string;
  product_id: number | null;
  product: string;
  field_officer: string;
  branch: string;
  route: string;
  center: string;
  group: string;
  status: string;
  loan_date: string | null;
  end_date: string | null;
  next_due_date: string | null;
  refund_option: string;
  interest_type: string;
  interest_rate: number;
  terms_count: number;
  loan_amount: number;
  net_disbursed: number;
  charges: number;
  refundable: number;
  installment_amount: number;
  collected: number;
  capital_collected: number;
  interest_collected: number;
  penalty_collected: number;
  collected_in_period: number;
  capital_in_period: number;
  interest_in_period: number;
  penalty_in_period: number;
  contract_interest: number;
  interest_to_collect: number;
  payments: number;
  last_paid_date: string | null;
  owed: number | null;
  arrears: number;
};

type ProductCard = {
  id: number;
  name: string;
  loans: number;
  active_loans: number;
  loan_amount: number;
  collected: number;
  owed: number;
  interest_rate: number;
  interest_type: string;
  refund_option: string;
  terms_count: number;
  min_loan_amount: number;
  max_loan_amount: number;
  is_active: boolean;
};

type DayRow = {
  date: string;
  product_id: number;
  collected: number;
  capital: number;
  interest: number;
  penalty: number;
  payments: number;
};

type ReportResponse = {
  products: ProductCard[];
  officers: string[];
  rows: ReportRow[];
  days: DayRow[];
};

// Widget keys (hide with x; restore from the main dashboard with admin approval).
const WIDGET_PREFIX = 'mf_loan_detail_widget_';
const widgetKey = (name: string) => `${WIDGET_PREFIX}${name}`;

/** A block the user can hide with x (same widget system as the other report pages). */
function HideableWidget({
  name,
  label,
  hidden,
  onHide,
  className,
  children,
}: {
  name: string;
  label: string;
  hidden: Set<string>;
  onHide: (key: string) => void;
  className?: string;
  children: ReactNode;
}) {
  if (hidden.has(widgetKey(name))) return null;
  return (
    <div className={`relative ${className ?? ''}`}>
      <WidgetCloseGate>
        <button
          type="button"
          onClick={() => onHide(widgetKey(name))}
          className="absolute right-2 top-2 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600"
          aria-label={`Hide ${label}`}
          title={`Hide ${label}`}
        >
          ×
        </button>
      </WidgetCloseGate>
      {children}
    </div>
  );
}

type DateMode = 'all' | 'single' | 'range';
type DateBasis = 'loan_date' | 'payment_date';
type StatusKey = 'issued' | 'approved' | 'released' | 'requested' | 'hold' | 'closed' | 'all';

const API_BASE = getApiBaseUrl();

const STATUS_OPTIONS: Array<{ key: StatusKey; label: string }> = [
  { key: 'issued', label: 'Issued (active + paid off)' },
  { key: 'approved', label: 'Active' },
  { key: 'released', label: 'Paid off' },
  { key: 'requested', label: 'Requested' },
  { key: 'hold', label: 'On hold' },
  { key: 'closed', label: 'Closed / rejected' },
  { key: 'all', label: 'All loans' },
];
const STATUS_BADGES: Record<string, { label: string; badge: string }> = {
  approved: { label: 'Active', badge: 'border-cyan-200 bg-cyan-50 text-cyan-800' },
  released: { label: 'Paid off', badge: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  requested: { label: 'Requested', badge: 'border-slate-200 bg-slate-50 text-slate-700' },
  hold: { label: 'On hold', badge: 'border-amber-200 bg-amber-50 text-amber-800' },
  closed: { label: 'Closed', badge: 'border-slate-300 bg-slate-100 text-slate-700' },
  rejected: { label: 'Rejected', badge: 'border-rose-200 bg-rose-50 text-rose-800' },
};
const statusInfo = (status: string) => STATUS_BADGES[status] || { label: status || '-', badge: 'border-slate-200 bg-slate-50 text-slate-700' };
const REFUND_LABELS: Record<string, string> = { day: 'Daily', week: 'Weekly', month: 'Monthly', year: 'Yearly' };

const money = (value: number | null | undefined) =>
  Number(value || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const percent = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : '-');

const formatDate = (value: string | null) => {
  if (!value) return '-';
  const parsed = new Date(`${value.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat('en-LK', { year: 'numeric', month: 'short', day: '2-digit' }).format(parsed);
};

const noopSubscribe = () => () => {};

export default function LoanDetailReportPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const branchId = Number(searchParams.get('branch_id') || 0) || undefined;
  // Token from the browser only (server render gets '').
  const token = useSyncExternalStore(
    noopSubscribe,
    () => localStorage.getItem('token') || '',
    () => ''
  );

  const [dateMode, setDateMode] = useState<DateMode>('all');
  const [singleDate, setSingleDate] = useState(() => localDateString());
  const [fromDate, setFromDate] = useState(() => `${localDateString().slice(0, 8)}01`);
  const [toDate, setToDate] = useState(() => localDateString());
  const [dateBasis, setDateBasis] = useState<DateBasis>('payment_date');
  const [officer, setOfficer] = useState('');
  const [status, setStatus] = useState<StatusKey>('issued');
  const [reload, setReload] = useState(0);
  const [selectedProducts, setSelectedProducts] = useState<number[]>([]);
  const [keyword, setKeyword] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(50);

  const dateFrom = dateMode === 'single' ? singleDate : dateMode === 'range' ? fromDate : '';
  const dateTo = dateMode === 'single' ? singleDate : dateMode === 'range' ? toDate : '';
  const hasDate = dateFrom !== '' || dateTo !== '';
  // Loan-date basis: the period figures cover only loans given in these dates (not all money received).
  const periodLabel = dateBasis === 'loan_date' ? ' (loans given in these dates)' : '';
  const requestKey = `${branchId ?? ''}|${dateFrom}|${dateTo}|${dateBasis}|${officer}|${status}|${reload}`;
  const [result, setResult] = useState<{ key: string; data: ReportResponse | null; error: string } | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined' && !localStorage.getItem('token')) router.push('/');
  }, [router]);

  // Hidden widgets for this page (saved per user on the server).
  const [hiddenWidgets, setHiddenWidgets] = useState<Set<string>>(new Set());
  const [widgetError, setWidgetError] = useState('');
  useEffect(() => {
    if (!token) return;
    axios
      .get(`${API_BASE}/dashboard/widgets`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } })
      .then((res) => {
        const list: Array<{ widget_key?: unknown; is_visible?: unknown }> = Array.isArray(res.data?.widgets)
          ? res.data.widgets
          : Array.isArray(res.data?.data)
            ? res.data.data
            : [];
        const next = new Set<string>();
        list.forEach((item) => {
          const key = String(item?.widget_key || '').trim();
          if (key.startsWith(WIDGET_PREFIX) && (item?.is_visible === false || Number(item?.is_visible) === 0)) next.add(key);
        });
        setHiddenWidgets(next);
      })
      .catch(() => setHiddenWidgets(new Set()));
  }, [token]);

  const hideWidget = useCallback(
    (key: string) => {
      setHiddenWidgets((current) => new Set(current).add(key));
      axios
        .patch(
          `${API_BASE}/dashboard/widgets`,
          { widget_key: key, is_visible: false },
          { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } }
        )
        .then(() => setWidgetError(''))
        .catch(() => {
          setHiddenWidgets((current) => {
            const next = new Set(current);
            next.delete(key);
            return next;
          });
          setWidgetError('Could not hide this item. Please try again.');
        });
    },
    [token]
  );

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    axios
      .get(`${API_BASE}/microfinance/collections/loan-detail-report`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        params: {
          branch_id: branchId,
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
          date_basis: dateBasis,
          officer: officer || undefined,
          status,
        },
        signal: controller.signal,
      })
      .then((res) => setResult({ key: requestKey, data: res.data as ReportResponse, error: '' }))
      .catch((error: unknown) => {
        if (axios.isCancel(error)) return;
        const message =
          axios.isAxiosError(error) && typeof error.response?.data?.message === 'string'
            ? error.response.data.message
            : 'Could not load the report. Please try again.';
        setResult({ key: requestKey, data: null, error: message });
      });
    return () => controller.abort();
  }, [token, branchId, dateFrom, dateTo, dateBasis, officer, status, requestKey]);

  const loading = !result || result.key !== requestKey;
  const data = loading ? null : result?.data ?? null;
  const error = loading ? '' : result?.error ?? '';
  const rows = useMemo(() => data?.rows ?? [], [data]);
  const products = useMemo(() => data?.products ?? [], [data]);
  const officers = data?.officers ?? [];

  // Ticked products filter the list. Nothing ticked = all products.
  const productFiltered = useMemo(() => {
    if (selectedProducts.length === 0) return rows;
    const set = new Set(selectedProducts);
    return rows.filter((row) => set.has(row.product_id ?? 0));
  }, [rows, selectedProducts]);

  const filtered = useMemo(() => {
    const term = keyword.trim().toLowerCase();
    if (!term) return productFiltered;
    return productFiltered.filter((row) =>
      `${row.loan_code} ${row.customer_no} ${row.customer_name} ${row.contact_no} ${row.field_officer} ${row.route} ${row.center} ${row.product}`
        .toLowerCase()
        .includes(term)
    );
  }, [productFiltered, keyword]);

  const summary = useMemo(() => {
    const sum = (pick: (row: ReportRow) => number) => filtered.reduce((acc, row) => acc + pick(row), 0);
    return {
      loans: filtered.length,
      active: filtered.filter((row) => row.status === 'approved').length,
      paidOff: filtered.filter((row) => row.status === 'released').length,
      loanAmount: sum((row) => row.loan_amount),
      refundable: sum((row) => row.refundable),
      collected: sum((row) => row.collected),
      capital: sum((row) => row.capital_collected),
      interest: sum((row) => row.interest_collected),
      penalty: sum((row) => row.penalty_collected),
      inPeriod: sum((row) => row.collected_in_period),
      capitalInPeriod: sum((row) => row.capital_in_period),
      interestInPeriod: sum((row) => row.interest_in_period),
      penaltyInPeriod: sum((row) => row.penalty_in_period),
      owed: sum((row) => row.owed ?? 0),
      // Only money customers are behind on (paid-ahead credit is not taken off).
      arrears: sum((row) => (row.status === 'approved' ? Math.max(row.arrears, 0) : 0)),
      // Profit: contract interest = refundable - loan amount; still to come = active loans only.
      contractInterest: sum((row) => row.contract_interest),
      interestToCollect: sum((row) => row.interest_to_collect),
      charges: sum((row) => row.charges),
    };
  }, [filtered]);
  const profitEarned = summary.interest + summary.penalty;
  const profitInPeriod = summary.interestInPeriod + summary.penaltyInPeriod;
  // Contract interest not collected and not expected any more (paid off early, written off, or loan not active).
  const interestNotCollected = Math.max(summary.contractInterest - summary.interest - summary.interestToCollect, 0);

  const byProduct = useMemo(() => {
    const map = new Map<string, { key: string; amount: number; count: number }>();
    filtered.forEach((row) => {
      const entry = map.get(row.product) || { key: row.product, amount: 0, count: 0 };
      entry.amount += row.interest_collected + row.penalty_collected;
      entry.count += 1;
      map.set(row.product, entry);
    });
    return Array.from(map.values()).sort((a, b) => b.amount - a.amount);
  }, [filtered]);

  // Daily money in the chosen dates, following the ticked products (search box not applied).
  const dailyProfit = useMemo(() => {
    const set = new Set(selectedProducts);
    const map = new Map<string, { key: string; amount: number; interest: number; penalty: number; capital: number; collected: number; payments: number }>();
    (data?.days ?? []).forEach((day) => {
      if (set.size > 0 && !set.has(day.product_id)) return;
      const entry = map.get(day.date) || { key: day.date, amount: 0, interest: 0, penalty: 0, capital: 0, collected: 0, payments: 0 };
      entry.interest += day.interest;
      entry.penalty += day.penalty;
      entry.amount = entry.interest + entry.penalty;
      entry.capital += day.capital;
      entry.collected += day.collected;
      entry.payments += day.payments;
      map.set(day.date, entry);
    });
    return Array.from(map.values()).sort((a, b) => a.key.localeCompare(b.key));
  }, [data, selectedProducts]);

  const byOfficer = useMemo(() => {
    const map = new Map<string, { officer: string; loans: number; active: number; loanAmount: number; collected: number; profit: number; owed: number; arrears: number }>();
    filtered.forEach((row) => {
      const entry = map.get(row.field_officer) || { officer: row.field_officer, loans: 0, active: 0, loanAmount: 0, collected: 0, profit: 0, owed: 0, arrears: 0 };
      entry.loans += 1;
      if (row.status === 'approved') entry.active += 1;
      entry.loanAmount += row.loan_amount;
      entry.collected += row.collected;
      entry.profit += row.interest_collected + row.penalty_collected;
      entry.owed += row.owed ?? 0;
      entry.arrears += row.status === 'approved' ? Math.max(row.arrears, 0) : 0;
      map.set(row.field_officer, entry);
    });
    return Array.from(map.values()).sort((a, b) => b.owed - a.owed);
  }, [filtered]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / rowsPerPage));
  const page = Math.min(currentPage, totalPages);
  const pageRows = filtered.slice((page - 1) * rowsPerPage, page * rowsPerPage);
  const resetPage = () => setCurrentPage(1);

  const toggleProduct = (id: number) => {
    setSelectedProducts((current) => (current.includes(id) ? current.filter((value) => value !== id) : [...current, id]));
    resetPage();
  };

  const selectedProductNames = products.filter((product) => selectedProducts.includes(product.id)).map((product) => product.name);
  const dateText =
    dateMode === 'all'
      ? 'All dates'
      : `${dateBasis === 'loan_date' ? 'Loan date' : 'Payment date'}: ${dateMode === 'single' ? singleDate : `${fromDate} to ${toDate}`}`;
  const filterText = () =>
    [
      dateText,
      `Officer: ${officer || 'All'}`,
      `Status: ${STATUS_OPTIONS.find((option) => option.key === status)?.label || status}`,
      `Loan products: ${selectedProductNames.length ? selectedProductNames.join(', ') : 'All'}`,
      keyword.trim() ? `Search: ${keyword.trim()}` : '',
    ]
      .filter(Boolean)
      .join(' | ');

  const exportHead = [
    'No',
    'Loan Code',
    'Product',
    'Customer',
    'Field Officer',
    'Route / Center',
    'Loan Date',
    'Status',
    'Loan Amount',
    'Refundable',
    'Installment',
    'Collected',
    'Profit Earned',
    'Profit To Come',
    ...(hasDate ? [dateBasis === 'loan_date' ? 'In Period (loans given)' : 'In Period'] : []),
    'Still Owed',
    'Arrears',
    'Last Paid',
  ];
  const exportBody = () =>
    filtered.map((row, index) => [
      index + 1,
      row.loan_code,
      row.product,
      `${row.customer_name} (${row.customer_no})`,
      row.field_officer,
      [row.route, row.center].filter(Boolean).join(' / ') || '-',
      row.loan_date || '-',
      statusInfo(row.status).label,
      money(row.loan_amount),
      money(row.refundable),
      money(row.installment_amount),
      money(row.collected),
      money(row.interest_collected + row.penalty_collected),
      money(row.interest_to_collect),
      ...(hasDate ? [money(row.collected_in_period)] : []),
      row.owed === null ? '-' : money(row.owed),
      row.arrears < 0 ? `ahead ${money(Math.abs(row.arrears))}` : money(row.arrears),
      row.last_paid_date || '-',
    ]);
  const fileDate = localDateString();

  const handleDownloadCsv = () => {
    const escapeCsv = (value: string | number) => {
      const text = String(value ?? '');
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const lines = [
      ['Loan & Microfinance Detailed Report', fileDate],
      [filterText()],
      ['Loans', summary.loans, 'Loan amount', money(summary.loanAmount), 'Collected', money(summary.collected), 'Still owed', money(summary.owed), 'Arrears', money(summary.arrears)],
      ['Contract interest', money(summary.contractInterest), 'Profit earned (interest + penalty)', money(profitEarned), 'Interest', money(summary.interest), 'Penalty', money(summary.penalty), 'Profit to come (active)', money(summary.interestToCollect), 'Charges (not in profit)', money(summary.charges), ...(hasDate ? ['Profit in period', money(profitInPeriod)] : [])],
      [],
      exportHead,
      ...exportBody(),
    ];
    const csv = lines.map((line) => line.map(escapeCsv).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `loan-detail-report-${fileDate}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const handleDownloadPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    doc.setFontSize(16);
    doc.text('Loan & Microfinance Detailed Report', 40, 40);
    doc.setFontSize(9);
    doc.text(filterText(), 40, 56, { maxWidth: 760 });
    doc.setFontSize(10);
    doc.text(
      `Loans: ${summary.loans} (active ${summary.active}, paid off ${summary.paidOff})   Loan amount: LKR ${money(summary.loanAmount)}   Collected: LKR ${money(summary.collected)}   Still owed: LKR ${money(summary.owed)}   Arrears: LKR ${money(summary.arrears)}`,
      40,
      82,
      { maxWidth: 760 }
    );
    doc.text(
      `Contract interest: LKR ${money(summary.contractInterest)}   Profit earned: LKR ${money(profitEarned)} (interest ${money(summary.interest)} + penalty ${money(summary.penalty)})   Profit to come (active): LKR ${money(summary.interestToCollect)}${hasDate ? `   Profit in period: LKR ${money(profitInPeriod)}` : ''}`,
      40,
      96,
      { maxWidth: 760 }
    );
    autoTable(doc, {
      startY: 110,
      head: [exportHead],
      body: exportBody(),
      foot: [[
        '', 'Total', '', '', '', '', '', '',
        money(summary.loanAmount), money(summary.refundable), '', money(summary.collected), money(profitEarned), money(summary.interestToCollect),
        ...(hasDate ? [money(summary.inPeriod)] : []),
        money(summary.owed), money(summary.arrears), '',
      ]],
      styles: { fontSize: 6.5, cellPadding: 2.5 },
      headStyles: { fillColor: [8, 145, 178], textColor: [255, 255, 255] },
      footStyles: { fillColor: [226, 232, 240], textColor: [15, 23, 42], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [240, 249, 255] },
      margin: { left: 20, right: 20 },
      theme: 'striped',
    });
    addSoftwareCreditFooter(doc);
    doc.save(`loan-detail-report-${fileDate}.pdf`);
  };

  if (!token) {
    return <PageSkeleton />;
  }

  const inputClass = 'mt-1 block px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-900';
  const labelClass = 'text-xs font-semibold text-slate-600 uppercase tracking-wide';
  const productsWithLoans = products.filter((product) => product.loans > 0).length;

  return (
    <div className="min-h-screen bg-slate-50 p-6">
      <div className="max-w-none mx-auto space-y-6">
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-6 md:p-7">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div>
              <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Reports Desk</span>
              <h1 className="text-slate-900 mt-3 text-xl font-semibold">Loan &amp; Microfinance Detailed Report</h1>
              <p className="text-sm text-slate-600 mt-1">
                Every loan with its product, officer, amounts, payments and what is still owed. Still owed = refundable minus
                collected (active loans only; paid off loans owe nothing). Cancelled payments are left out.
              </p>
            </div>
            <button
              onClick={() => router.back()}
              className="px-4 py-2 rounded-lg bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold border border-slate-200 shadow-sm"
            >
              Back
            </button>
          </div>

          <div className="mt-5 flex items-end gap-3 flex-wrap">
            <div>
              <label className={labelClass}>Date</label>
              <select value={dateMode} onChange={(e) => { setDateMode(e.target.value as DateMode); resetPage(); }} className={inputClass}>
                <option value="all">All dates</option>
                <option value="single">Single date</option>
                <option value="range">Date range</option>
              </select>
            </div>
            {dateMode === 'single' && (
              <div>
                <label className={labelClass}>On</label>
                <input type="date" value={singleDate} onChange={(e) => { if (e.target.value) setSingleDate(e.target.value); resetPage(); }} className={inputClass} />
              </div>
            )}
            {dateMode === 'range' && (
              <>
                <div>
                  <label className={labelClass}>From</label>
                  <input type="date" value={fromDate} onChange={(e) => { if (e.target.value) setFromDate(e.target.value); resetPage(); }} className={inputClass} />
                </div>
                <div>
                  <label className={labelClass}>To</label>
                  <input type="date" value={toDate} onChange={(e) => { if (e.target.value) setToDate(e.target.value); resetPage(); }} className={inputClass} />
                </div>
              </>
            )}
            {dateMode !== 'all' && (
              <div>
                <label className={labelClass}>Date Applies To</label>
                <select value={dateBasis} onChange={(e) => { setDateBasis(e.target.value as DateBasis); resetPage(); }} className={inputClass}>
                  <option value="payment_date">Payment date (money received)</option>
                  <option value="loan_date">Loan date (loans given)</option>
                </select>
              </div>
            )}
            <div>
              <label className={labelClass}>Officer</label>
              <select value={officer} onChange={(e) => { setOfficer(e.target.value); resetPage(); }} className={inputClass}>
                <option value="">All Officers</option>
                {officers.map((value) => (
                  <option key={value} value={value}>{value}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Status</label>
              <select value={status} onChange={(e) => { setStatus(e.target.value as StatusKey); resetPage(); }} className={inputClass}>
                {STATUS_OPTIONS.map((option) => (
                  <option key={option.key} value={option.key}>{option.label}</option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => setReload((n) => n + 1)}
              className="px-3 py-2 rounded-lg bg-cyan-50 hover:bg-cyan-100 text-cyan-800 text-sm font-semibold border border-cyan-200"
            >
              Refresh
            </button>
            <button
              type="button"
              onClick={() => {
                setDateMode('all');
                setSingleDate(localDateString());
                setFromDate(`${localDateString().slice(0, 8)}01`);
                setToDate(localDateString());
                setDateBasis('payment_date');
                setOfficer('');
                setStatus('issued');
                setSelectedProducts([]);
                setKeyword('');
                resetPage();
              }}
              className="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold"
            >
              Reset
            </button>
          </div>

          {error && <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}

          {loading ? (
            <div className="mt-5 text-sm text-slate-500">Loading...</div>
          ) : (
            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-3">
              {[
                { name: 'card_loans', label: 'Loans', value: `${summary.loans}`, note: `Active ${summary.active} · Paid off ${summary.paidOff}`, tone: 'text-slate-900' },
                { name: 'card_loan_amount', label: 'Loan amount', value: `LKR ${money(summary.loanAmount)}`, note: `Refundable LKR ${money(summary.refundable)}`, tone: 'text-slate-900' },
                {
                  name: 'card_collected',
                  label: 'Collected (all time)',
                  value: `LKR ${money(summary.collected)}`,
                  note: `Capital ${money(summary.capital)} · Interest ${money(summary.interest)} · Penalty ${money(summary.penalty)}`,
                  tone: 'text-emerald-700',
                },
                ...(hasDate
                  ? [{ name: 'card_in_period', label: `Collected in the period${periodLabel}`, value: `LKR ${money(summary.inPeriod)}`, note: `${dateMode === 'single' ? formatDate(singleDate) : `${formatDate(fromDate)} – ${formatDate(toDate)}`}${dateBasis === 'loan_date' ? ' · for all money received, choose Payment date' : ''}`, tone: 'text-emerald-800' }]
                  : []),
                { name: 'card_owed', label: 'Still owed (active)', value: `LKR ${money(summary.owed)}`, note: 'Refundable − collected', tone: 'text-cyan-800' },
                { name: 'card_arrears', label: 'Arrears (active)', value: `LKR ${money(summary.arrears)}`, note: 'Behind on installments', tone: 'text-rose-700' },
              ].map((card) => (
                <HideableWidget key={card.name} name={card.name} label={`${card.label} card`} hidden={hiddenWidgets} onHide={hideWidget} className="min-w-0">
                  <div className="h-full rounded-lg bg-white border border-slate-200 shadow-sm p-4 pr-9 min-w-0">
                    <p className="text-xs uppercase tracking-wide text-slate-500">{card.label}</p>
                    <p className={`text-base font-bold mt-1 break-words ${card.tone}`}>{card.value}</p>
                    <p className="text-[11px] text-slate-500 mt-1">{card.note}</p>
                  </div>
                </HideableWidget>
              ))}
            </div>
          )}

          {widgetError && <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{widgetError}</div>}
          {hiddenWidgets.size > 0 && (
            <p className="mt-3 text-[11px] text-slate-500">
              {hiddenWidgets.size} item(s) hidden on this page. To show them again use &quot;Restore Hidden Widgets&quot; on the main dashboard (admin approval).
            </p>
          )}
        </div>

        {/* Profit snapshot */}
        <HideableWidget name="profit_snapshot" label="profit snapshot" hidden={hiddenWidgets} onHide={hideWidget}>
          <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-4 md:p-5">
            <div className="pr-8">
              <h2 className="text-lg font-bold text-slate-900">Profit snapshot</h2>
              <p className="text-xs text-slate-600 mt-1">
                Profit = interest + penalty collected. Contract interest = refundable − loan amount. Profit to come = interest not yet
                collected on active loans. Charges are shown on their own and are not counted in profit. Follows every filter and the ticked products.
              </p>
            </div>

            {loading ? (
              <div className="mt-4 text-sm text-slate-500">Loading...</div>
            ) : (
              <div className="mt-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-3">
                  {[
                    {
                      name: 'profit_earned',
                      label: 'Profit earned',
                      value: profitEarned,
                      note: `Interest ${money(summary.interest)} · Penalty ${money(summary.penalty)}`,
                      tone: 'text-emerald-700',
                    },
                    ...(hasDate
                      ? [{
                          name: 'profit_in_period',
                          label: `Profit in the period${periodLabel}`,
                          value: profitInPeriod,
                          note: `Interest ${money(summary.interestInPeriod)} · Penalty ${money(summary.penaltyInPeriod)}`,
                          tone: 'text-emerald-800',
                        }]
                      : []),
                    {
                      name: 'profit_contract',
                      label: 'Contract interest',
                      value: summary.contractInterest,
                      note: `${percent(summary.interest, summary.contractInterest)} collected so far`,
                      tone: 'text-slate-900',
                    },
                    {
                      name: 'profit_to_come',
                      label: 'Profit to come (active)',
                      value: summary.interestToCollect,
                      note: `From ${summary.active} active loan(s)`,
                      tone: 'text-cyan-800',
                    },
                    {
                      name: 'profit_margin',
                      label: 'Profit on loan amount',
                      value: null,
                      text: percent(profitEarned, summary.loanAmount),
                      note: `Profit earned ÷ loan amount ${money(summary.loanAmount)}`,
                      tone: 'text-slate-900',
                    },
                    {
                      name: 'profit_charges',
                      label: 'Charges taken',
                      value: summary.charges,
                      note: 'Document, stamp, insurance (not in profit)',
                      tone: 'text-slate-900',
                    },
                  ].map((tile) => (
                    <HideableWidget key={tile.name} name={tile.name} label={`${tile.label} card`} hidden={hiddenWidgets} onHide={hideWidget} className="min-w-0">
                      <div className="h-full rounded-lg border border-slate-200 bg-slate-50 p-4 pr-9 min-w-0">
                        <p className="text-xs uppercase tracking-wide text-slate-500">{tile.label}</p>
                        <p className={`text-base font-bold mt-1 break-words tabular-nums ${tile.tone}`}>
                          {tile.value === null ? tile.text : `LKR ${money(tile.value)}`}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-1">{tile.note}</p>
                      </div>
                    </HideableWidget>
                  ))}
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <HideableWidget name="chart_contract_interest" label="contract interest chart" hidden={hiddenWidgets} onHide={hideWidget}>
                    <ChartCard title="Contract interest" note={`LKR ${money(summary.contractInterest)} on ${summary.loans} loan(s)`}>
                      <SplitBar
                        parts={[
                          { label: 'Collected', value: summary.interest, color: SERIES[0] },
                          { label: 'To come (active loans)', value: summary.interestToCollect, color: SERIES[3] },
                          { label: 'Not collected (paid off early, written off, not active)', value: interestNotCollected, color: SERIES[4] },
                        ]}
                      />
                    </ChartCard>
                  </HideableWidget>
                  <HideableWidget name="chart_money_split" label="money collected chart" hidden={hiddenWidgets} onHide={hideWidget}>
                    <ChartCard title="Money collected" note={`LKR ${money(summary.collected)} · interest and penalty are profit`}>
                      <SplitBar
                        parts={[
                          { label: 'Interest (profit)', value: summary.interest, color: SERIES[0] },
                          { label: 'Capital', value: summary.capital, color: SERIES[1] },
                          { label: 'Penalty (profit)', value: summary.penalty, color: SERIES[2] },
                        ]}
                      />
                    </ChartCard>
                  </HideableWidget>
                  {hasDate && (
                    <HideableWidget name="chart_daily_profit" label="daily profit chart" hidden={hiddenWidgets} onHide={hideWidget} className="lg:col-span-2">
                      <ChartCard title="Daily profit" note={`Interest + penalty collected each day in the chosen dates${dateBasis === 'loan_date' ? ', from loans given in these dates only' : ''} (follows the ticked products)`}>
                        <TimeColumns
                          points={dailyProfit}
                          formatKey={(key) => formatDate(key)}
                          emptyText={dateMode === 'range' && (Date.parse(toDate) - Date.parse(fromDate)) / 86400000 > 400 ? 'Pick a range of 400 days or less to see the daily chart.' : 'No payments in these dates.'}
                          detail={(day) => `Interest ${money(day.interest)} · Penalty ${money(day.penalty)} · Capital ${money(day.capital)} · ${day.payments} payment(s)`}
                        />
                      </ChartCard>
                    </HideableWidget>
                  )}
                  <HideableWidget name="chart_profit_product" label="profit by product chart" hidden={hiddenWidgets} onHide={hideWidget}>
                    <ChartCard title="Profit by loan product" note="Profit earned · number of loans">
                      <RankBars rows={byProduct} countLabel="loan(s)" emptyText="No profit for these filters." />
                    </ChartCard>
                  </HideableWidget>
                  <HideableWidget name="chart_profit_officer" label="profit by officer chart" hidden={hiddenWidgets} onHide={hideWidget}>
                    <ChartCard title="Profit by field officer" note="Profit earned · number of loans">
                      <RankBars
                        rows={byOfficer.map((entry) => ({ key: entry.officer, amount: entry.profit, count: entry.loans })).sort((a, b) => b.amount - a.amount)}
                        countLabel="loan(s)"
                        emptyText="No profit for these filters."
                      />
                    </ChartCard>
                  </HideableWidget>
                </div>
              </div>
            )}
          </div>
        </HideableWidget>

        {/* Loan product preview with check boxes */}
        <HideableWidget name="products" label="loan products panel" hidden={hiddenWidgets} onHide={hideWidget}>
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-4 md:p-5">
          <div className="flex items-end justify-between gap-3 flex-wrap">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Loan products</h2>
              <p className="text-xs text-slate-600 mt-1">
                Tick products to show only their loans. Nothing ticked = all products. Counts follow the date, officer and status filters.
              </p>
            </div>
            <div className="flex items-center gap-2 pr-8">
              <span className="text-xs text-slate-600">
                {selectedProducts.length === 0 ? `All ${products.length} products` : `${selectedProducts.length} of ${products.length} ticked`}
                {' · '}
                {productsWithLoans} with loans
              </span>
              <button
                type="button"
                onClick={() => { setSelectedProducts(products.filter((product) => product.loans > 0).map((product) => product.id)); resetPage(); }}
                disabled={loading || productsWithLoans === 0}
                className="px-3 py-1.5 rounded-lg bg-cyan-50 hover:bg-cyan-100 text-cyan-800 text-xs font-semibold border border-cyan-200 disabled:opacity-50"
              >
                Tick all with loans
              </button>
              <button
                type="button"
                onClick={() => { setSelectedProducts([]); resetPage(); }}
                disabled={selectedProducts.length === 0}
                className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold disabled:opacity-50"
              >
                Clear
              </button>
            </div>
          </div>

          {loading ? (
            <div className="mt-4 text-sm text-slate-500">Loading products...</div>
          ) : (
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 2xl:grid-cols-5 gap-3">
              {products.map((product) => {
                const checked = selectedProducts.includes(product.id);
                const empty = product.loans === 0;
                return (
                  <label
                    key={product.id}
                    className={`relative flex cursor-pointer gap-3 rounded-lg border p-3 transition ${
                      checked ? 'border-cyan-500 bg-cyan-50 ring-1 ring-cyan-500' : 'border-slate-200 bg-white hover:border-cyan-300'
                    } ${empty && !checked ? 'opacity-60' : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleProduct(product.id)}
                      className="mt-1 h-4 w-4 shrink-0 accent-cyan-600"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-semibold text-slate-900 break-words">{product.name}</p>
                        {!product.is_active && <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">Inactive</span>}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {product.id === 0
                          ? 'Older loans saved without a product'
                          : [
                              REFUND_LABELS[product.refund_option] || product.refund_option,
                              product.interest_type ? (product.interest_type === 'reducing' ? 'Reducing' : 'Flat') : '',
                              product.interest_rate ? `${product.interest_rate}%` : '',
                              product.terms_count ? `${product.terms_count} terms` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                      </p>
                      <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                        <span className="text-slate-500">Loans</span>
                        <span className="text-right font-semibold text-slate-900">
                          {product.loans}
                          {product.active_loans ? <span className="font-normal text-slate-500"> ({product.active_loans} active)</span> : null}
                        </span>
                        <span className="text-slate-500">Loan amount</span>
                        <span className="text-right text-slate-900">{money(product.loan_amount)}</span>
                        <span className="text-slate-500">Still owed</span>
                        <span className="text-right font-semibold text-cyan-800">{money(product.owed)}</span>
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </div>
        </HideableWidget>

        {!loading && byOfficer.length > 0 && (
          <HideableWidget name="officer_table" label="by field officer table" hidden={hiddenWidgets} onHide={hideWidget}>
          <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-4 md:p-5">
            <h2 className="text-lg font-bold text-slate-900">By field officer</h2>
            <div className="mt-3 overflow-x-auto">
              <table className="min-w-full text-sm text-left text-black">
                <thead className="text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Field Officer</th>
                    <th className="px-3 py-2 font-semibold text-right">Loans</th>
                    <th className="px-3 py-2 font-semibold text-right">Active</th>
                    <th className="px-3 py-2 font-semibold text-right">Loan amount</th>
                    <th className="px-3 py-2 font-semibold text-right">Collected</th>
                    <th className="px-3 py-2 font-semibold text-right">Profit earned</th>
                    <th className="px-3 py-2 font-semibold text-right">Still owed</th>
                    <th className="px-3 py-2 font-semibold text-right">Arrears</th>
                  </tr>
                </thead>
                <tbody>
                  {byOfficer.map((entry) => (
                    <tr
                      key={entry.officer}
                      onClick={() => { setOfficer(entry.officer); resetPage(); }}
                      className="border-b border-slate-100 cursor-pointer hover:bg-slate-50"
                      title="Show only this officer"
                    >
                      <td className="px-3 py-2 font-semibold">{entry.officer}</td>
                      <td className="px-3 py-2 text-right">{entry.loans}</td>
                      <td className="px-3 py-2 text-right">{entry.active}</td>
                      <td className="px-3 py-2 text-right">{money(entry.loanAmount)}</td>
                      <td className="px-3 py-2 text-right text-emerald-700">{money(entry.collected)}</td>
                      <td className="px-3 py-2 text-right font-semibold">{money(entry.profit)}</td>
                      <td className="px-3 py-2 text-right font-semibold text-cyan-800">{money(entry.owed)}</td>
                      <td className="px-3 py-2 text-right text-rose-700">{money(entry.arrears)}</td>
                    </tr>
                  ))}
                  <tr className="font-bold">
                    <td className="px-3 py-2">Total</td>
                    <td className="px-3 py-2 text-right">{summary.loans}</td>
                    <td className="px-3 py-2 text-right">{summary.active}</td>
                    <td className="px-3 py-2 text-right">{money(summary.loanAmount)}</td>
                    <td className="px-3 py-2 text-right">{money(summary.collected)}</td>
                    <td className="px-3 py-2 text-right">{money(profitEarned)}</td>
                    <td className="px-3 py-2 text-right">{money(summary.owed)}</td>
                    <td className="px-3 py-2 text-right">{money(summary.arrears)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
          </HideableWidget>
        )}

        <HideableWidget name="loans_table" label="loans list" hidden={hiddenWidgets} onHide={hideWidget}>
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-4 md:p-5">
          <div className="flex items-end justify-between gap-3 flex-wrap">
            <h2 className="text-lg font-bold text-slate-900">Loans</h2>
            <div className="flex items-end gap-2 flex-wrap pr-8">
              <input
                value={keyword}
                onChange={(e) => { setKeyword(e.target.value); resetPage(); }}
                placeholder="Search loan, customer, phone, center..."
                className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-black placeholder:text-slate-500"
              />
              <button
                type="button"
                onClick={handleDownloadCsv}
                disabled={loading || filtered.length === 0}
                className="px-3 py-2 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-800 text-sm font-semibold border border-emerald-200 disabled:opacity-50"
              >
                Download CSV
              </button>
              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={loading || filtered.length === 0}
                className="px-3 py-2 rounded-lg bg-cyan-100 hover:bg-cyan-200 text-cyan-800 text-sm font-semibold border border-cyan-200 disabled:opacity-50"
              >
                Download PDF
              </button>
            </div>
          </div>

          {loading ? (
            <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-8 text-sm text-slate-700 text-center">Loading...</div>
          ) : filtered.length === 0 ? (
            <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-8 text-sm text-slate-700 text-center">
              No loans for the selected filters.
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="min-w-full text-sm text-left text-black bg-white">
                  <thead className="bg-slate-50 text-slate-700">
                    <tr>
                      <th className="px-3 py-2 font-semibold">No</th>
                      <th className="px-3 py-2 font-semibold">Loan Code</th>
                      <th className="px-3 py-2 font-semibold">Customer</th>
                      <th className="px-3 py-2 font-semibold">Field Officer</th>
                      <th className="px-3 py-2 font-semibold">Route / Center</th>
                      <th className="px-3 py-2 font-semibold">Loan Date</th>
                      <th className="px-3 py-2 font-semibold">Status</th>
                      <th className="px-3 py-2 font-semibold text-right">Loan Amount</th>
                      <th className="px-3 py-2 font-semibold text-right">Refundable</th>
                      <th className="px-3 py-2 font-semibold text-right">Installment</th>
                      <th className="px-3 py-2 font-semibold text-right">Collected</th>
                      <th className="px-3 py-2 font-semibold text-right">Profit</th>
                      {hasDate && <th className="px-3 py-2 font-semibold text-right">In Period</th>}
                      <th className="px-3 py-2 font-semibold text-right">Still Owed</th>
                      <th className="px-3 py-2 font-semibold text-right">Arrears</th>
                      <th className="px-3 py-2 font-semibold">Last Paid</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((row, index) => (
                      <tr key={row.id} className="border-b border-slate-100 last:border-b-0 hover:bg-slate-50 align-top">
                        <td className="px-3 py-2">{(page - 1) * rowsPerPage + index + 1}</td>
                        <td className="px-3 py-2 font-semibold whitespace-nowrap">
                          {row.loan_code}
                          <div className="text-xs font-normal text-slate-500">
                            {row.product} · {REFUND_LABELS[row.refund_option] || row.refund_option}
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          <div>{row.customer_name || '-'}</div>
                          <div className="text-xs text-slate-500">
                            {row.customer_no}
                            {row.contact_no ? ` · ${row.contact_no}` : ''}
                          </div>
                        </td>
                        <td className="px-3 py-2">{row.field_officer}</td>
                        <td className="px-3 py-2">
                          <div>{row.route || '-'}</div>
                          {row.center ? <div className="text-xs text-slate-500">{row.center}</div> : null}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          {formatDate(row.loan_date)}
                          {row.end_date ? <div className="text-xs text-slate-500">ends {formatDate(row.end_date)}</div> : null}
                        </td>
                        <td className="px-3 py-2">
                          <span className={`inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold ${statusInfo(row.status).badge}`}>
                            {statusInfo(row.status).label}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right">{money(row.loan_amount)}</td>
                        <td className="px-3 py-2 text-right">{money(row.refundable)}</td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          {money(row.installment_amount)}
                          <div className="text-xs text-slate-500">x {row.terms_count}</div>
                        </td>
                        <td className="px-3 py-2 text-right text-emerald-700">
                          {money(row.collected)}
                          <div className="text-xs text-slate-500">{row.payments} payments</div>
                        </td>
                        <td className="px-3 py-2 text-right" title="Interest + penalty collected · interest still to come (active loans)">
                          <span className="font-semibold text-slate-900">{money(row.interest_collected + row.penalty_collected)}</span>
                          {row.interest_to_collect > 0 ? <div className="text-xs text-slate-500">to come {money(row.interest_to_collect)}</div> : null}
                        </td>
                        {hasDate && <td className="px-3 py-2 text-right text-emerald-800">{money(row.collected_in_period)}</td>}
                        <td className="px-3 py-2 text-right font-bold text-cyan-800">{row.owed === null ? '-' : money(row.owed)}</td>
                        <td className="px-3 py-2 text-right">
                          {row.arrears < -0.009 ? (
                            <span className="text-emerald-700">
                              {money(Math.abs(row.arrears))}
                              <span className="block text-[11px]">paid ahead</span>
                            </span>
                          ) : (
                            <span className={row.arrears > 0.009 ? 'text-rose-700 font-semibold' : 'text-slate-500'}>{money(row.arrears)}</span>
                          )}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">{formatDate(row.last_paid_date)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 font-bold">
                    <tr>
                      <td className="px-3 py-2" colSpan={7}>Total ({filtered.length} loans)</td>
                      <td className="px-3 py-2 text-right">{money(summary.loanAmount)}</td>
                      <td className="px-3 py-2 text-right">{money(summary.refundable)}</td>
                      <td className="px-3 py-2"></td>
                      <td className="px-3 py-2 text-right">{money(summary.collected)}</td>
                      <td className="px-3 py-2 text-right">{money(profitEarned)}</td>
                      {hasDate && <td className="px-3 py-2 text-right">{money(summary.inPeriod)}</td>}
                      <td className="px-3 py-2 text-right">{money(summary.owed)}</td>
                      <td className="px-3 py-2 text-right">{money(summary.arrears)}</td>
                      <td className="px-3 py-2"></td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              <div className="flex items-center justify-between gap-3 flex-wrap">
                <p className="text-xs text-slate-600">
                  Showing {(page - 1) * rowsPerPage + 1}-{Math.min(page * rowsPerPage, filtered.length)} of {filtered.length} loans · Page {page} of {totalPages}
                </p>
                <div className="flex items-center gap-2">
                  <select
                    value={rowsPerPage}
                    onChange={(e) => { setRowsPerPage(Number(e.target.value) || 50); resetPage(); }}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900"
                  >
                    {[25, 50, 100, 200].map((size) => (
                      <option key={size} value={size}>{size} rows</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setCurrentPage(Math.max(1, page - 1))}
                    disabled={page <= 1}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    onClick={() => setCurrentPage(Math.min(totalPages, page + 1))}
                    disabled={page >= totalPages}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Next
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
        </HideableWidget>
      </div>
    </div>
  );
}
