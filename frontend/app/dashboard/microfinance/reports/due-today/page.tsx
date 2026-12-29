'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import axios from 'axios';
import { getApiBaseUrl } from '@/lib/api';
import { addSoftwareCreditFooter } from '@/lib/softwareCredit';
import { localDateString } from '@/lib/localDate';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

/**
 * Loan amount to be collected today (microfinance).
 * Numbers come from the server (/microfinance/collections/due-today, App\Services\Microfinance\DueTodayReport):
 * active loans with an installment on the date. To collect = today's installment + earlier unpaid
 * (installments before the date - everything paid before the date), never more than still owed.
 */

type DueState = 'paid' | 'part_paid' | 'not_paid' | 'covered';

type DueRow = {
  id: number;
  loan_code: string;
  customer_no: string;
  customer_name: string;
  contact_no: string;
  field_officer: string;
  branch: string;
  loan_scope: string;
  product: string;
  route: string;
  center: string;
  group: string;
  refund_option: string;
  due_today: boolean;
  installment_no: number | null;
  terms_count: number;
  installment_amount: number;
  today_installment: number;
  earlier_unpaid: number;
  to_collect: number;
  paid_today: number;
  still_to_collect: number;
  outstanding: number;
  last_paid_date: string | null;
  next_due_date: string | null;
  state: DueState;
};

type DueResponse = {
  date: string;
  today: string;
  is_holiday: boolean;
  rows: DueRow[];
};

const API_BASE = getApiBaseUrl();

const STATES: Array<{ key: DueState; label: string; badge: string }> = [
  { key: 'not_paid', label: 'Not paid', badge: 'border-rose-200 bg-rose-50 text-rose-800' },
  { key: 'part_paid', label: 'Part paid', badge: 'border-amber-200 bg-amber-50 text-amber-800' },
  { key: 'paid', label: 'Paid', badge: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  { key: 'covered', label: 'Covered (paid ahead)', badge: 'border-sky-200 bg-sky-50 text-sky-800' },
];
const stateInfo = (key: DueState) => STATES.find((state) => state.key === key) || STATES[0];

const LOAN_SCOPE_LABELS: Record<string, string> = {
  center_loan: 'Center',
  route_loan: 'Route',
  direct_loan: 'Direct',
};
const REFUND_LABELS: Record<string, string> = { day: 'Daily', week: 'Weekly', month: 'Monthly', year: 'Yearly' };

const money = (value: number) =>
  Number(value || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const formatDate = (value: string | null) => {
  if (!value) return '-';
  const parsed = new Date(`${value.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat('en-LK', { year: 'numeric', month: 'short', day: '2-digit' }).format(parsed);
};

const noopSubscribe = () => () => {};

const optionsOf = (rows: DueRow[], pick: (row: DueRow) => string) =>
  Array.from(new Set(rows.map(pick).filter((value) => value !== ''))).sort((a, b) => a.localeCompare(b));

export default function DueTodayReportPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const branchId = Number(searchParams.get('branch_id') || 0) || undefined;
  // Token from the browser only (server render gets '').
  const token = useSyncExternalStore(
    noopSubscribe,
    () => localStorage.getItem('token') || '',
    () => ''
  );

  const [date, setDate] = useState(() => localDateString());
  const [includeArrears, setIncludeArrears] = useState(false);
  const [reload, setReload] = useState(0);
  const requestKey = `${branchId ?? ''}|${date}|${includeArrears ? 1 : 0}|${reload}`;
  const [result, setResult] = useState<{ key: string; data: DueResponse | null; error: string } | null>(null);

  const [officerFilter, setOfficerFilter] = useState('all');
  const [routeFilter, setRouteFilter] = useState('all');
  const [centerFilter, setCenterFilter] = useState('all');
  const [scopeFilter, setScopeFilter] = useState('all');
  const [productFilter, setProductFilter] = useState('all');
  const [stateFilter, setStateFilter] = useState<'all' | 'open' | DueState>('all');
  const [keyword, setKeyword] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(50);

  useEffect(() => {
    if (typeof window !== 'undefined' && !localStorage.getItem('token')) router.push('/');
  }, [router]);

  useEffect(() => {
    if (!token || !date) return;
    const controller = new AbortController();
    axios
      .get(`${API_BASE}/microfinance/collections/due-today`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        params: { branch_id: branchId, date, include_arrears: includeArrears ? 1 : 0 },
        signal: controller.signal,
      })
      .then((res) => setResult({ key: requestKey, data: res.data as DueResponse, error: '' }))
      .catch((error: unknown) => {
        if (axios.isCancel(error)) return;
        const message =
          axios.isAxiosError(error) && typeof error.response?.data?.message === 'string'
            ? error.response.data.message
            : 'Could not load the report. Please try again.';
        setResult({ key: requestKey, data: null, error: message });
      });
    return () => controller.abort();
  }, [token, branchId, date, includeArrears, requestKey]);

  const loading = !result || result.key !== requestKey;
  const data = loading ? null : result?.data ?? null;
  const error = loading ? '' : result?.error ?? '';
  const rows = useMemo(() => data?.rows ?? [], [data]);

  const officerOptions = useMemo(() => optionsOf(rows, (row) => row.field_officer), [rows]);
  const routeOptions = useMemo(() => optionsOf(rows, (row) => row.route), [rows]);
  const centerOptions = useMemo(() => optionsOf(rows, (row) => row.center), [rows]);
  // Product list follows the chosen loan type.
  const productOptions = useMemo(
    () => optionsOf(rows.filter((row) => scopeFilter === 'all' || row.loan_scope === scopeFilter), (row) => row.product),
    [rows, scopeFilter]
  );

  const filtered = useMemo(() => {
    const term = keyword.trim().toLowerCase();
    return rows.filter((row) => {
      if (officerFilter !== 'all' && row.field_officer !== officerFilter) return false;
      if (routeFilter !== 'all' && row.route !== routeFilter) return false;
      if (centerFilter !== 'all' && row.center !== centerFilter) return false;
      if (scopeFilter !== 'all' && row.loan_scope !== scopeFilter) return false;
      if (productFilter !== 'all' && row.product !== productFilter) return false;
      if (stateFilter === 'open' && (row.state === 'paid' || row.state === 'covered')) return false;
      if (stateFilter !== 'all' && stateFilter !== 'open' && row.state !== stateFilter) return false;
      if (term) {
        const haystack = `${row.loan_code} ${row.customer_no} ${row.customer_name} ${row.contact_no} ${row.field_officer} ${row.route} ${row.center}`.toLowerCase();
        if (!haystack.includes(term)) return false;
      }
      return true;
    });
  }, [rows, officerFilter, routeFilter, centerFilter, scopeFilter, productFilter, stateFilter, keyword]);

  const summary = useMemo(() => {
    const sum = (pick: (row: DueRow) => number) => filtered.reduce((acc, row) => acc + pick(row), 0);
    const count = (state: DueState) => filtered.filter((row) => row.state === state).length;
    return {
      loans: filtered.length,
      dueToday: filtered.filter((row) => row.due_today).length,
      todayInstallments: sum((row) => row.today_installment),
      earlierUnpaid: sum((row) => Math.max(row.earlier_unpaid, 0)),
      toCollect: sum((row) => row.to_collect),
      paidToday: sum((row) => row.paid_today),
      stillToCollect: sum((row) => row.still_to_collect),
      paid: count('paid'),
      partPaid: count('part_paid'),
      notPaid: count('not_paid'),
      covered: count('covered'),
    };
  }, [filtered]);

  // Totals by field officer (who goes out to collect).
  const byOfficer = useMemo(() => {
    const map = new Map<string, { officer: string; loans: number; toCollect: number; paidToday: number; still: number }>();
    filtered.forEach((row) => {
      const entry = map.get(row.field_officer) || { officer: row.field_officer, loans: 0, toCollect: 0, paidToday: 0, still: 0 };
      entry.loans += 1;
      entry.toCollect += row.to_collect;
      entry.paidToday += row.paid_today;
      entry.still += row.still_to_collect;
      map.set(row.field_officer, entry);
    });
    return Array.from(map.values()).sort((a, b) => b.still - a.still);
  }, [filtered]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / rowsPerPage));
  const page = Math.min(currentPage, totalPages);
  const pageRows = filtered.slice((page - 1) * rowsPerPage, page * rowsPerPage);
  const reportDate = data?.date || date;

  const filterText = () =>
    [
      `Date: ${reportDate}`,
      `Officer: ${officerFilter === 'all' ? 'All' : officerFilter}`,
      `Route: ${routeFilter === 'all' ? 'All' : routeFilter}`,
      `Center: ${centerFilter === 'all' ? 'All' : centerFilter}`,
      `Loan type: ${scopeFilter === 'all' ? 'All' : LOAN_SCOPE_LABELS[scopeFilter] || scopeFilter}`,
      `Loan product: ${productFilter === 'all' ? 'All' : productFilter}`,
      `Status: ${stateFilter === 'all' ? 'All' : stateFilter === 'open' ? 'Still to collect' : stateInfo(stateFilter).label}`,
      includeArrears ? 'Includes loans with arrears and no installment today' : 'Installments due on the date',
    ].join(' | ');

  const exportHead = [
    'No',
    'Loan Code',
    'Customer',
    'Phone',
    'Field Officer',
    'Route / Center',
    'Inst.',
    "Today's Inst.",
    'Earlier Unpaid',
    'To Collect',
    'Paid Today',
    'Still To Collect',
    'Status',
  ];
  const exportBody = () =>
    filtered.map((row, index) => [
      index + 1,
      row.loan_code,
      `${row.customer_name} (${row.customer_no})`,
      row.contact_no || '-',
      row.field_officer,
      [row.route, row.center].filter(Boolean).join(' / ') || '-',
      row.installment_no ? `${row.installment_no}/${row.terms_count}` : '-',
      money(row.today_installment),
      row.earlier_unpaid < 0 ? `ahead ${money(Math.abs(row.earlier_unpaid))}` : money(row.earlier_unpaid),
      money(row.to_collect),
      money(row.paid_today),
      money(row.still_to_collect),
      stateInfo(row.state).label,
    ]);

  const handleDownloadCsv = () => {
    const escapeCsv = (value: string | number) => {
      const text = String(value ?? '');
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const lines = [
      ['Loan amount to be collected today', reportDate],
      [filterText()],
      ['Loans', summary.loans, 'To collect', money(summary.toCollect), 'Paid today', money(summary.paidToday), 'Still to collect', money(summary.stillToCollect)],
      [],
      exportHead,
      ...exportBody(),
    ];
    const csv = lines.map((line) => line.map(escapeCsv).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `due-today-${reportDate}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const handleDownloadPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    doc.setFontSize(16);
    doc.text('Loan Amount To Be Collected Today', 40, 40);
    doc.setFontSize(9);
    doc.text(filterText(), 40, 56, { maxWidth: 760 });
    doc.setFontSize(10);
    doc.text(
      `Loans: ${summary.loans}   To collect: LKR ${money(summary.toCollect)}   Paid today: LKR ${money(summary.paidToday)}   Still to collect: LKR ${money(summary.stillToCollect)}`,
      40,
      82
    );
    autoTable(doc, {
      startY: 94,
      head: [exportHead],
      body: exportBody(),
      foot: [['', 'Total', '', '', '', '', '', money(summary.todayInstallments), money(summary.earlierUnpaid), money(summary.toCollect), money(summary.paidToday), money(summary.stillToCollect), '']],
      styles: { fontSize: 7, cellPadding: 3 },
      headStyles: { fillColor: [8, 145, 178], textColor: [255, 255, 255] },
      footStyles: { fillColor: [226, 232, 240], textColor: [15, 23, 42], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [240, 249, 255] },
      margin: { left: 24, right: 24 },
      theme: 'striped',
    });
    addSoftwareCreditFooter(doc);
    doc.save(`due-today-${reportDate}.pdf`);
  };

  if (!token) {
    return <PageSkeleton />;
  }

  const selectClass = 'mt-1 px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-900';
  const labelClass = 'text-xs font-semibold text-slate-600 uppercase tracking-wide';
  const resetPage = () => setCurrentPage(1);

  return (
    <div className="min-h-screen bg-slate-50 p-6">
      <div className="max-w-none mx-auto space-y-6">
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-6 md:p-7">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div>
              <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Reports Desk</span>
              <h1 className="text-slate-900 mt-3 text-xl font-semibold">Loan Amount To Be Collected Today</h1>
              <p className="text-sm text-slate-600 mt-1">
                Active loans with an installment due on {formatDate(reportDate)}. To collect = today&apos;s installment + earlier
                unpaid installments (minus money paid ahead), never more than the customer still owes.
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
              <input
                type="date"
                value={date}
                onChange={(e) => {
                  if (e.target.value) setDate(e.target.value);
                  resetPage();
                }}
                className={`block ${selectClass}`}
              />
            </div>
            <div>
              <label className={labelClass}>Officer</label>
              <select value={officerFilter} onChange={(e) => { setOfficerFilter(e.target.value); resetPage(); }} className={`block ${selectClass}`}>
                <option value="all">All Officers</option>
                {officerOptions.map((value) => (
                  <option key={value} value={value}>{value}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Route</label>
              <select value={routeFilter} onChange={(e) => { setRouteFilter(e.target.value); resetPage(); }} className={`block ${selectClass}`}>
                <option value="all">All Routes</option>
                {routeOptions.map((value) => (
                  <option key={value} value={value}>{value}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Center</label>
              <select value={centerFilter} onChange={(e) => { setCenterFilter(e.target.value); resetPage(); }} className={`block ${selectClass}`}>
                <option value="all">All Centers</option>
                {centerOptions.map((value) => (
                  <option key={value} value={value}>{value}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Loan Type</label>
              <select value={scopeFilter} onChange={(e) => { setScopeFilter(e.target.value); setProductFilter('all'); resetPage(); }} className={`block ${selectClass}`}>
                <option value="all">All Types</option>
                {Object.entries(LOAN_SCOPE_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>{label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Loan Product</label>
              <select value={productFilter} onChange={(e) => { setProductFilter(e.target.value); resetPage(); }} className={`block ${selectClass}`}>
                <option value="all">All Products</option>
                {productOptions.map((value) => (
                  <option key={value} value={value}>{value}</option>
                ))}
              </select>
            </div>
            <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={includeArrears}
                onChange={(e) => {
                  setIncludeArrears(e.target.checked);
                  resetPage();
                }}
              />
              Also show loans with arrears (no installment on this date)
            </label>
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
                setDate(localDateString());
                setOfficerFilter('all');
                setRouteFilter('all');
                setCenterFilter('all');
                setScopeFilter('all');
                setProductFilter('all');
                setStateFilter('all');
                setIncludeArrears(false);
                setKeyword('');
                resetPage();
              }}
              className="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold"
            >
              Reset
            </button>
          </div>

          {error && <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}
          {data?.is_holiday && (
            <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              {formatDate(reportDate)} is a holiday (office closed). No installment falls due on this date.
            </div>
          )}

          {loading ? (
            <div className="mt-5 text-sm text-slate-500">Loading...</div>
          ) : (
            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-3">
              {[
                { label: 'Loans due', value: `${summary.dueToday}${includeArrears ? ` (+${summary.loans - summary.dueToday} in arrears)` : ''}`, tone: 'text-slate-900' },
                { label: "Today's installments", value: `LKR ${money(summary.todayInstallments)}`, tone: 'text-slate-900' },
                { label: 'Earlier unpaid', value: `LKR ${money(summary.earlierUnpaid)}`, tone: 'text-orange-700' },
                { label: 'Total to collect', value: `LKR ${money(summary.toCollect)}`, tone: 'text-cyan-800' },
                { label: 'Paid today', value: `LKR ${money(summary.paidToday)}`, tone: 'text-emerald-700' },
                { label: 'Still to collect', value: `LKR ${money(summary.stillToCollect)}`, tone: 'text-rose-700' },
              ].map((card) => (
                <div key={card.label} className="rounded-lg bg-white border border-slate-200 shadow-sm p-4 min-w-0">
                  <p className="text-xs uppercase tracking-wide text-slate-500">{card.label}</p>
                  <p className={`text-base font-bold mt-1 break-words ${card.tone}`}>{card.value}</p>
                </div>
              ))}
            </div>
          )}
          {!loading && (
            <p className="mt-3 text-xs text-slate-600">
              Not paid {summary.notPaid} · Part paid {summary.partPaid} · Paid {summary.paid} · Covered by money paid ahead {summary.covered}
            </p>
          )}
        </div>

        {!loading && byOfficer.length > 0 && (
          <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-4 md:p-5">
            <h2 className="text-lg font-bold text-slate-900">By field officer</h2>
            <div className="mt-3 overflow-x-auto">
              <table className="min-w-full text-sm text-left text-black">
                <thead className="text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Field Officer</th>
                    <th className="px-3 py-2 font-semibold text-right">Loans</th>
                    <th className="px-3 py-2 font-semibold text-right">To collect</th>
                    <th className="px-3 py-2 font-semibold text-right">Paid today</th>
                    <th className="px-3 py-2 font-semibold text-right">Still to collect</th>
                  </tr>
                </thead>
                <tbody>
                  {byOfficer.map((entry) => (
                    <tr
                      key={entry.officer}
                      onClick={() => {
                        setOfficerFilter(entry.officer);
                        resetPage();
                      }}
                      className="border-b border-slate-100 cursor-pointer hover:bg-slate-50"
                    >
                      <td className="px-3 py-2 font-semibold">{entry.officer}</td>
                      <td className="px-3 py-2 text-right">{entry.loans}</td>
                      <td className="px-3 py-2 text-right">{money(entry.toCollect)}</td>
                      <td className="px-3 py-2 text-right text-emerald-700">{money(entry.paidToday)}</td>
                      <td className="px-3 py-2 text-right font-semibold text-rose-700">{money(entry.still)}</td>
                    </tr>
                  ))}
                  <tr className="font-bold">
                    <td className="px-3 py-2">Total</td>
                    <td className="px-3 py-2 text-right">{summary.loans}</td>
                    <td className="px-3 py-2 text-right">{money(summary.toCollect)}</td>
                    <td className="px-3 py-2 text-right">{money(summary.paidToday)}</td>
                    <td className="px-3 py-2 text-right">{money(summary.stillToCollect)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-4 md:p-5">
          <div className="flex items-end justify-between gap-3 flex-wrap">
            <h2 className="text-lg font-bold text-slate-900">Loans</h2>
            <div className="flex items-end gap-2 flex-wrap">
              <input
                value={keyword}
                onChange={(e) => {
                  setKeyword(e.target.value);
                  resetPage();
                }}
                placeholder="Search loan, customer, phone, officer..."
                className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-black placeholder:text-slate-500"
              />
              <div>
                <label className={labelClass}>Show</label>
                <select
                  value={stateFilter}
                  onChange={(e) => {
                    setStateFilter(e.target.value as 'all' | 'open' | DueState);
                    resetPage();
                  }}
                  className={`block ${selectClass}`}
                >
                  <option value="all">All loans</option>
                  <option value="open">Still to collect</option>
                  {STATES.map((state) => (
                    <option key={state.key} value={state.key}>{state.label}</option>
                  ))}
                </select>
              </div>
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
              No loans to collect for the selected date and filters.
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
                      <th className="px-3 py-2 font-semibold text-right">Inst.</th>
                      <th className="px-3 py-2 font-semibold text-right">Today&apos;s Inst.</th>
                      <th className="px-3 py-2 font-semibold text-right">Earlier Unpaid</th>
                      <th className="px-3 py-2 font-semibold text-right">To Collect</th>
                      <th className="px-3 py-2 font-semibold text-right">Paid Today</th>
                      <th className="px-3 py-2 font-semibold text-right">Still To Collect</th>
                      <th className="px-3 py-2 font-semibold text-right">Outstanding</th>
                      <th className="px-3 py-2 font-semibold">Last Paid</th>
                      <th className="px-3 py-2 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((row, index) => (
                      <tr key={row.id} className="border-b border-slate-100 last:border-b-0 hover:bg-slate-50">
                        <td className="px-3 py-2">{(page - 1) * rowsPerPage + index + 1}</td>
                        <td className="px-3 py-2 font-semibold">
                          {row.loan_code}
                          <div className="text-xs font-normal text-slate-500">{REFUND_LABELS[row.refund_option] || row.refund_option}</div>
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
                        <td className="px-3 py-2 text-right whitespace-nowrap">{row.installment_no ? `${row.installment_no}/${row.terms_count}` : '-'}</td>
                        <td className="px-3 py-2 text-right">{money(row.today_installment)}</td>
                        <td className="px-3 py-2 text-right">
                          {row.earlier_unpaid < -0.009 ? (
                            <span className="text-emerald-700">
                              {money(Math.abs(row.earlier_unpaid))}
                              <span className="block text-[11px]">paid ahead</span>
                            </span>
                          ) : (
                            <span className={row.earlier_unpaid > 0.009 ? 'text-orange-700 font-semibold' : 'text-slate-500'}>{money(row.earlier_unpaid)}</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-bold text-cyan-800">{money(row.to_collect)}</td>
                        <td className="px-3 py-2 text-right text-emerald-700">{money(row.paid_today)}</td>
                        <td className="px-3 py-2 text-right font-bold text-rose-700">{money(row.still_to_collect)}</td>
                        <td className="px-3 py-2 text-right">{money(row.outstanding)}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{formatDate(row.last_paid_date)}</td>
                        <td className="px-3 py-2">
                          <span className={`inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold ${stateInfo(row.state).badge}`}>
                            {stateInfo(row.state).label}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 font-bold">
                    <tr>
                      <td className="px-3 py-2" colSpan={6}>Total ({filtered.length} loans)</td>
                      <td className="px-3 py-2 text-right">{money(summary.todayInstallments)}</td>
                      <td className="px-3 py-2 text-right">{money(summary.earlierUnpaid)}</td>
                      <td className="px-3 py-2 text-right">{money(summary.toCollect)}</td>
                      <td className="px-3 py-2 text-right">{money(summary.paidToday)}</td>
                      <td className="px-3 py-2 text-right">{money(summary.stillToCollect)}</td>
                      <td className="px-3 py-2" colSpan={3}></td>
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
                    onChange={(e) => {
                      setRowsPerPage(Number(e.target.value) || 50);
                      resetPage();
                    }}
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
      </div>
    </div>
  );
}
