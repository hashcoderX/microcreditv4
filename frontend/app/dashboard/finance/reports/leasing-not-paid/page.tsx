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
import { ChartCard, RankBars, SplitBar, TYPE_COLORS, money } from '@/app/components/charts/SnapshotCharts';

/**
 * Finance / Leasing Not Paid report (follow-up list).
 * Numbers come from the server (/finances/reports/not-paid, FinanceController::notPaidReport):
 * active finances with NO payment in the chosen day / range. "Due" = has arrears or the next installment date has come.
 * To collect = the larger of arrears and the installment that has come due (never added twice).
 */

type NotPaidRow = {
  id: number;
  customer_id: number;
  customer_code: string;
  customer_name: string;
  nic: string;
  phone: string;
  branch: string;
  officer: string;
  type: 'leasing' | 'speed_draft';
  product: string;
  vehicle_no: string;
  frequency: string;
  installment: number;
  still_owed: number;
  arrears: number;
  next_due: string | null;
  due: boolean;
  to_collect: number;
  last_paid: string | null;
  days_since_paid: number | null;
  never_paid: boolean;
};

type ReportResponse = { from: string; to: string; today: string; active_count: number; paid_count: number; rows: NotPaidRow[] };
type ShowMode = 'due' | 'all';

const API_BASE = getApiBaseUrl();
const TYPE_LABELS: Record<string, string> = { leasing: 'Leasing', speed_draft: 'Speed Draft' };
const AGE_GROUPS = [
  { key: 'd0_30', label: 'Paid 0 - 30 days ago', test: (row: NotPaidRow) => !row.never_paid && (row.days_since_paid ?? 0) <= 30 },
  { key: 'd31_60', label: 'Paid 31 - 60 days ago', test: (row: NotPaidRow) => !row.never_paid && (row.days_since_paid ?? 0) > 30 && (row.days_since_paid ?? 0) <= 60 },
  { key: 'd61_90', label: 'Paid 61 - 90 days ago', test: (row: NotPaidRow) => !row.never_paid && (row.days_since_paid ?? 0) > 60 && (row.days_since_paid ?? 0) <= 90 },
  { key: 'd90_plus', label: 'Paid over 90 days ago', test: (row: NotPaidRow) => !row.never_paid && (row.days_since_paid ?? 0) > 90 },
  { key: 'never', label: 'No payment yet', test: (row: NotPaidRow) => row.never_paid },
];

const formatDate = (value: string | null) => {
  if (!value) return '-';
  const parsed = new Date(`${value.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat('en-LK', { year: 'numeric', month: 'short', day: '2-digit' }).format(parsed);
};
const shiftDays = (date: string, days: number) => {
  const parsed = new Date(`${date}T00:00:00`);
  parsed.setDate(parsed.getDate() + days);
  return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
};
const noopSubscribe = () => () => {};

export default function FinanceLeasingNotPaidReportPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const branchId = Number(searchParams.get('branch_id') || 0) || undefined;
  const token = useSyncExternalStore(noopSubscribe, () => localStorage.getItem('token') || '', () => '');

  const [from, setFrom] = useState(() => localDateString());
  const [to, setTo] = useState(() => localDateString());
  const [reload, setReload] = useState(0);
  const requestKey = `${branchId ?? ''}|${from}|${to}|${reload}`;
  const [result, setResult] = useState<{ key: string; data: ReportResponse | null; error: string } | null>(null);

  const [showMode, setShowMode] = useState<ShowMode>('due');
  const [typeFilter, setTypeFilter] = useState('all');
  const [productFilter, setProductFilter] = useState('all');
  const [officerFilter, setOfficerFilter] = useState('all');
  const [keyword, setKeyword] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(25);

  useEffect(() => {
    if (!localStorage.getItem('token')) router.push('/');
  }, [router]);

  useEffect(() => {
    if (!token || !from || !to) return;
    const controller = new AbortController();
    axios
      .get(`${API_BASE}/finances/reports/not-paid`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        params: { branch_id: branchId, date_from: from, date_to: to },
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
  }, [token, branchId, from, to, requestKey]);

  const loading = !result || result.key !== requestKey;
  const data = loading ? null : result?.data ?? null;
  const error = loading ? '' : result?.error ?? '';
  const rows = useMemo(() => data?.rows ?? [], [data]);
  const today = localDateString();
  const isSingleDay = from === to;
  const periodText = isSingleDay ? formatDate(from) : `${formatDate(from)} to ${formatDate(to)}`;

  const productOptions = useMemo(
    () =>
      Array.from(new Set(rows.filter((row) => typeFilter === 'all' || row.type === typeFilter).map((row) => row.product).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b)
      ),
    [rows, typeFilter]
  );
  const officerOptions = useMemo(
    () => Array.from(new Set(rows.map((row) => row.officer).filter(Boolean))).sort((a, b) => a.localeCompare(b)),
    [rows]
  );

  // Not-paid finances matching type / product / officer (search + "show" narrow only the list).
  const scoped = useMemo(
    () =>
      rows.filter((row) => {
        if (typeFilter !== 'all' && row.type !== typeFilter) return false;
        if (productFilter !== 'all' && row.product !== productFilter) return false;
        if (officerFilter !== 'all' && row.officer !== officerFilter) return false;
        return true;
      }),
    [rows, typeFilter, productFilter, officerFilter]
  );
  const dueRows = useMemo(() => scoped.filter((row) => row.due), [scoped]);

  const summary = useMemo(() => {
    const sum = (list: NotPaidRow[], key: 'to_collect' | 'arrears' | 'still_owed') => list.reduce((acc, row) => acc + row[key], 0);
    const byType = (type: 'leasing' | 'speed_draft') => {
      const list = dueRows.filter((row) => row.type === type);
      return { amount: sum(list, 'to_collect'), count: list.length };
    };
    return {
      notPaid: scoped.length,
      customers: new Set(scoped.map((row) => row.customer_id)).size,
      due: dueRows.length,
      toCollect: sum(dueRows, 'to_collect'),
      arrears: sum(scoped, 'arrears'),
      stillOwed: sum(scoped, 'still_owed'),
      leasing: byType('leasing'),
      draft: byType('speed_draft'),
    };
  }, [scoped, dueRows]);

  const officerRank = useMemo(() => {
    const map = new Map<string, { amount: number; count: number }>();
    dueRows.forEach((row) => {
      const key = row.officer || 'Unassigned';
      const entry = map.get(key) || { amount: 0, count: 0 };
      entry.amount += row.to_collect;
      entry.count += 1;
      map.set(key, entry);
    });
    return Array.from(map.entries())
      .map(([key, value]) => ({ key, ...value }))
      .sort((a, b) => b.amount - a.amount);
  }, [dueRows]);

  // Fixed order (not sorted): how long since the last payment, for due finances.
  const ageRank = useMemo(
    () =>
      AGE_GROUPS.map((group) => {
        const list = dueRows.filter(group.test);
        return { key: group.label, amount: list.reduce((acc, row) => acc + row.to_collect, 0), count: list.length };
      }).filter((group) => group.count > 0),
    [dueRows]
  );

  const listRows = useMemo(() => {
    const term = keyword.trim().toLowerCase();
    return (showMode === 'due' ? dueRows : scoped)
      .filter((row) => {
        if (!term) return true;
        const haystack = `${row.id} ${row.customer_code} ${row.customer_name} ${row.nic} ${row.phone} ${row.vehicle_no} ${row.product} ${row.officer}`.toLowerCase();
        return haystack.includes(term);
      })
      .sort((a, b) => b.to_collect - a.to_collect || (b.days_since_paid ?? 0) - (a.days_since_paid ?? 0));
  }, [scoped, dueRows, showMode, keyword]);

  const totalPages = Math.max(1, Math.ceil(listRows.length / rowsPerPage));
  const page = Math.min(currentPage, totalPages);
  const pageRows = listRows.slice((page - 1) * rowsPerPage, page * rowsPerPage);
  const resetPage = () => setCurrentPage(1);

  const setPeriod = (nextFrom: string, nextTo: string) => {
    setFrom(nextFrom);
    setTo(nextTo);
    resetPage();
  };

  const filterText = () =>
    [
      `Period: ${periodText}`,
      `Show: ${showMode === 'due' ? 'Due / in arrears' : 'All not paid'}`,
      `Type: ${typeFilter === 'all' ? 'All' : TYPE_LABELS[typeFilter] || typeFilter}`,
      `Product: ${productFilter === 'all' ? 'All' : productFilter}`,
      `Officer: ${officerFilter === 'all' ? 'All' : officerFilter}`,
    ].join(' | ');

  const exportHead = ['Finance #', 'Customer', 'NIC', 'Phone', 'Officer', 'Type', 'Product', 'Vehicle', 'Installment', 'Arrears', 'To Collect', 'Still Owed', 'Next Due', 'Last Paid', 'Days Since Paid'];
  const exportBody = () =>
    listRows.map((row) => [
      row.id,
      `${row.customer_name} (${row.customer_code})`,
      row.nic || '-',
      row.phone || '-',
      row.officer || '-',
      TYPE_LABELS[row.type] || row.type,
      row.product || '-',
      row.vehicle_no || '-',
      money(row.installment),
      money(row.arrears),
      money(row.to_collect),
      money(row.still_owed),
      formatDate(row.next_due),
      row.never_paid ? 'Never paid' : formatDate(row.last_paid),
      row.days_since_paid ?? '-',
    ]);

  const handleDownloadCsv = () => {
    const escapeCsv = (value: string | number) => {
      const text = String(value ?? '');
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const summaryLines = [
      ['Finance / Leasing Not Paid report'],
      [filterText()],
      ['Not paid', summary.notPaid, 'Due / in arrears', summary.due, 'To collect', money(summary.toCollect)],
      [],
    ];
    const csv = [...summaryLines, exportHead, ...exportBody()].map((line) => line.map(escapeCsv).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `finance-not-paid-${from}${isSingleDay ? '' : `_${to}`}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const handleDownloadPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    doc.setFontSize(16);
    doc.text('Finance / Leasing Not Paid Report', 40, 40);
    doc.setFontSize(9);
    doc.text(filterText(), 40, 56);
    doc.setFontSize(10);
    doc.text(
      `Not paid: ${summary.notPaid}   Due / in arrears: ${summary.due}   To collect: LKR ${money(summary.toCollect)}   Arrears: LKR ${money(summary.arrears)}`,
      40,
      74
    );
    autoTable(doc, {
      startY: 86,
      head: [exportHead],
      body: exportBody(),
      styles: { fontSize: 6.5, cellPadding: 2.5 },
      headStyles: { fillColor: [225, 29, 72], textColor: [255, 255, 255] },
      alternateRowStyles: { fillColor: [255, 241, 242] },
      margin: { left: 20, right: 20 },
      theme: 'striped',
    });
    addSoftwareCreditFooter(doc);
    doc.save(`finance-not-paid-${from}${isSingleDay ? '' : `_${to}`}.pdf`);
  };

  if (!token || loading) {
    return <PageSkeleton />;
  }

  const selectClass = 'mt-1 px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-900';
  const labelClass = 'text-xs font-semibold text-slate-600 uppercase tracking-wide';
  const quickClass = 'px-3 py-2 rounded-lg border text-sm font-semibold';
  const quick = (label: string, nextFrom: string, nextTo: string) => {
    const active = from === nextFrom && to === nextTo;
    return (
      <button
        key={label}
        type="button"
        onClick={() => setPeriod(nextFrom, nextTo)}
        className={`${quickClass} ${active ? 'border-rose-300 bg-rose-50 text-rose-800' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}
      >
        {label}
      </button>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 p-6">
      <div className="max-w-none mx-auto space-y-6">
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-6 md:p-7">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div>
              <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Finance / Leasing Reports</span>
              <h1 className="text-slate-900 mt-3 text-xl font-semibold">Not Paid Report</h1>
              <p className="text-sm text-slate-600 mt-1">
                Active finances with no payment on {periodText}. &quot;Due&quot; = the finance has arrears or its next installment date has come.
                Arrears and next due dates are today&apos;s figures.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setReload((value) => value + 1)}
                className="px-4 py-2 rounded-lg bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold border border-slate-200 shadow-sm"
              >
                Refresh
              </button>
              <button
                onClick={() => router.back()}
                className="px-4 py-2 rounded-lg bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold border border-slate-200 shadow-sm"
              >
                Back
              </button>
            </div>
          </div>

          {error && <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}

          <div className="mt-5 flex items-end gap-3 flex-wrap">
            <div>
              <label className={labelClass}>From</label>
              <input
                type="date"
                value={from}
                max={to || today}
                onChange={(e) => e.target.value && setPeriod(e.target.value, to < e.target.value ? e.target.value : to)}
                className={`block ${selectClass}`}
              />
            </div>
            <div>
              <label className={labelClass}>To</label>
              <input
                type="date"
                value={to}
                min={from}
                max={today}
                onChange={(e) => e.target.value && setPeriod(from > e.target.value ? e.target.value : from, e.target.value)}
                className={`block ${selectClass}`}
              />
            </div>
            {quick('Today', today, today)}
            {quick('Yesterday', shiftDays(today, -1), shiftDays(today, -1))}
            {quick('Last 7 days', shiftDays(today, -6), today)}
            {quick('This month', `${today.slice(0, 8)}01`, today)}
          </div>

          <div className="mt-3 flex items-end gap-3 flex-wrap">
            <div>
              <label className={labelClass}>Type</label>
              <select
                value={typeFilter}
                onChange={(e) => {
                  setTypeFilter(e.target.value);
                  setProductFilter('all');
                  resetPage();
                }}
                className={`block ${selectClass}`}
              >
                <option value="all">All Types</option>
                <option value="leasing">Leasing</option>
                <option value="speed_draft">Speed Draft</option>
              </select>
            </div>
            <div>
              <label className={labelClass}>Product</label>
              <select
                value={productFilter}
                onChange={(e) => {
                  setProductFilter(e.target.value);
                  resetPage();
                }}
                className={`block ${selectClass}`}
              >
                <option value="all">All Products</option>
                {productOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Officer</label>
              <select
                value={officerFilter}
                onChange={(e) => {
                  setOfficerFilter(e.target.value);
                  resetPage();
                }}
                className={`block ${selectClass}`}
              >
                <option value="all">All Officers</option>
                {officerOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => {
                setTypeFilter('all');
                setProductFilter('all');
                setOfficerFilter('all');
                setShowMode('due');
                setKeyword('');
                setPeriod(today, today);
              }}
              className="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold"
            >
              Reset
            </button>
          </div>

          <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-3">
            {[
              { label: 'Active finances / paid', value: `${data?.active_count ?? 0} / ${data?.paid_count ?? 0}`, tone: 'text-slate-900' },
              { label: 'Not paid (customers)', value: `${summary.notPaid} (${summary.customers})`, tone: 'text-slate-900' },
              { label: 'Due & not paid', value: String(summary.due), tone: 'text-rose-700' },
              { label: 'To collect (due)', value: `LKR ${money(summary.toCollect)}`, tone: 'text-rose-700' },
              { label: 'Arrears (not paid)', value: `LKR ${money(summary.arrears)}`, tone: 'text-amber-700' },
              { label: 'Still owed (not paid)', value: `LKR ${money(summary.stillOwed)}`, tone: 'text-cyan-800' },
            ].map((card) => (
              <div key={card.label} className="rounded-lg bg-white border border-slate-200 shadow-sm p-4 min-w-0">
                <p className="text-xs uppercase tracking-wide text-slate-500">{card.label}</p>
                <p className={`text-base font-bold mt-1 break-words ${card.tone}`}>{card.value}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-4 md:p-5">
          <h2 className="text-lg font-bold text-slate-900">Summary</h2>
          <p className="text-xs text-slate-500">Due finances only (arrears or installment date has come).</p>
          <div className="mt-4 grid grid-cols-1 lg:grid-cols-3 gap-4">
            <ChartCard title="Leasing vs Speed Draft" note="To collect by type · finances after the name.">
              <SplitBar
                parts={[
                  { label: 'Leasing', value: summary.leasing.amount, color: TYPE_COLORS.leasing, extra: `${summary.leasing.count}` },
                  { label: 'Speed Draft', value: summary.draft.amount, color: TYPE_COLORS.speed_draft, extra: `${summary.draft.count}` },
                ]}
              />
            </ChartCard>
            <ChartCard title="To collect by officer" note="Count of finances after the amount.">
              <RankBars rows={officerRank} countLabel="finances" emptyText="Nothing due." />
            </ChartCard>
            <ChartCard title="Time since last payment" note="To collect · count of finances after the amount.">
              <RankBars rows={ageRank} top={AGE_GROUPS.length} countLabel="finances" emptyText="Nothing due." />
            </ChartCard>
          </div>
        </div>

        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-4 md:p-5">
          <div className="flex items-end justify-between gap-3 flex-wrap">
            <h2 className="text-lg font-bold text-slate-900">Finances not paid</h2>
            <div className="flex items-end gap-2 flex-wrap">
              <input
                value={keyword}
                onChange={(e) => {
                  setKeyword(e.target.value);
                  resetPage();
                }}
                placeholder="Search name, NIC, phone, vehicle..."
                className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-black placeholder:text-slate-500"
              />
              <div>
                <label className={labelClass}>Show</label>
                <select
                  value={showMode}
                  onChange={(e) => {
                    setShowMode(e.target.value as ShowMode);
                    resetPage();
                  }}
                  className={`block ${selectClass}`}
                >
                  <option value="due">Due / in arrears only</option>
                  <option value="all">All not paid</option>
                </select>
              </div>
              <button
                type="button"
                onClick={handleDownloadCsv}
                className="px-3 py-2 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-800 text-sm font-semibold border border-emerald-200"
              >
                Download CSV
              </button>
              <button
                type="button"
                onClick={handleDownloadPdf}
                className="px-3 py-2 rounded-lg bg-cyan-100 hover:bg-cyan-200 text-cyan-800 text-sm font-semibold border border-cyan-200"
              >
                Download PDF
              </button>
            </div>
          </div>

          {listRows.length === 0 ? (
            <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-8 text-sm text-slate-700 text-center">
              {showMode === 'due' ? 'Every due finance has paid in this period.' : 'Every active finance has paid in this period.'}
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="min-w-full text-sm text-left text-black bg-white">
                  <thead className="bg-slate-50 text-slate-700">
                    <tr>
                      <th className="px-3 py-2 font-semibold">No</th>
                      <th className="px-3 py-2 font-semibold">Finance #</th>
                      <th className="px-3 py-2 font-semibold">Customer</th>
                      <th className="px-3 py-2 font-semibold">Officer</th>
                      <th className="px-3 py-2 font-semibold">Type / Product</th>
                      <th className="px-3 py-2 font-semibold">Vehicle</th>
                      <th className="px-3 py-2 font-semibold text-right">Installment</th>
                      <th className="px-3 py-2 font-semibold text-right">Arrears</th>
                      <th className="px-3 py-2 font-semibold text-right">To Collect</th>
                      <th className="px-3 py-2 font-semibold text-right">Still Owed</th>
                      <th className="px-3 py-2 font-semibold">Next Due</th>
                      <th className="px-3 py-2 font-semibold">Last Paid</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((row, index) => (
                      <tr key={row.id} className="border-b border-slate-100 last:border-b-0 hover:bg-slate-50">
                        <td className="px-3 py-2">{(page - 1) * rowsPerPage + index + 1}</td>
                        <td className="px-3 py-2 font-semibold">#{row.id}</td>
                        <td className="px-3 py-2">
                          <div>{row.customer_name || '-'}</div>
                          <div className="text-xs text-slate-500">
                            {row.customer_code}
                            {row.phone ? ` · ${row.phone}` : ''}
                          </div>
                        </td>
                        <td className="px-3 py-2">{row.officer || '-'}</td>
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-1.5">
                            <span className="inline-block h-2 w-2 rounded-sm" style={{ backgroundColor: TYPE_COLORS[row.type] }} aria-hidden="true" />
                            {TYPE_LABELS[row.type] || row.type}
                          </div>
                          <div className="text-xs text-slate-500">{row.product || '-'}</div>
                        </td>
                        <td className="px-3 py-2">{row.vehicle_no || '-'}</td>
                        <td className="px-3 py-2 text-right">
                          {money(row.installment)}
                          {row.frequency ? <div className="text-xs text-slate-500">{row.frequency}</div> : null}
                        </td>
                        <td className="px-3 py-2 text-right">{row.arrears > 0.01 ? <span className="text-amber-700">{money(row.arrears)}</span> : '0.00'}</td>
                        <td className="px-3 py-2 text-right font-semibold">{row.due ? money(row.to_collect) : <span className="font-normal text-slate-500">Not due</span>}</td>
                        <td className="px-3 py-2 text-right">{money(row.still_owed)}</td>
                        <td className="px-3 py-2">{formatDate(row.next_due)}</td>
                        <td className="px-3 py-2">
                          {row.never_paid ? (
                            <span className="text-rose-700">No payment yet</span>
                          ) : (
                            <>
                              <div>{formatDate(row.last_paid)}</div>
                              <div className="text-xs text-slate-500">{row.days_since_paid} days ago</div>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between gap-3 flex-wrap">
                <p className="text-xs text-slate-600">
                  Showing {(page - 1) * rowsPerPage + 1}-{Math.min(page * rowsPerPage, listRows.length)} of {listRows.length} finances · Page {page} of{' '}
                  {totalPages}
                </p>
                <div className="flex items-center gap-2">
                  <select
                    value={rowsPerPage}
                    onChange={(e) => {
                      setRowsPerPage(Number(e.target.value) || 25);
                      resetPage();
                    }}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900"
                  >
                    {[10, 25, 50, 100].map((size) => (
                      <option key={size} value={size}>
                        {size} rows
                      </option>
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
