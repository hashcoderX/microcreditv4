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
 * Finance / Leasing Outstanding Customers report.
 * Server: /finances/reports/outstanding (FinanceController::outstandingReport).
 * Every active finance that still owes. Still owed = balance_amount; capital owed = same as Summary "Asset value" / PAR;
 * arrears = stored arrears; days late = same as PAR. "Paid in period" = payments in the chosen day / range.
 */

type OutstandingRow = {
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
  start_date: string | null;
  end_date: string | null;
  contract_ended: boolean;
  installment: number;
  frequency: string;
  contract: number;
  paid: number;
  still_owed: number;
  capital_owed: number;
  arrears: number;
  days_late: number;
  days_estimated: boolean;
  next_due: string | null;
  last_paid: string | null;
  period_paid: number;
  period_payments: number;
};

type ReportResponse = { as_of: string; from: string; to: string; rows: OutstandingRow[] };
type ShowMode = 'all' | 'in_arrears' | 'not_paid' | 'paid' | 'ended';

const API_BASE = getApiBaseUrl();
const TYPE_LABELS: Record<string, string> = { leasing: 'Leasing', speed_draft: 'Speed Draft' };
const SHOW_OPTIONS: Array<{ key: ShowMode; label: string }> = [
  { key: 'all', label: 'All outstanding' },
  { key: 'in_arrears', label: 'In arrears' },
  { key: 'not_paid', label: 'Not paid in period' },
  { key: 'paid', label: 'Paid in period' },
  { key: 'ended', label: 'Contract ended, still owes' },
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

export default function FinanceLeasingOutstandingReportPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const branchId = Number(searchParams.get('branch_id') || 0) || undefined;
  const token = useSyncExternalStore(noopSubscribe, () => localStorage.getItem('token') || '', () => '');

  const [from, setFrom] = useState(() => localDateString());
  const [to, setTo] = useState(() => localDateString());
  const [reload, setReload] = useState(0);
  const requestKey = `${branchId ?? ''}|${from}|${to}|${reload}`;
  const [result, setResult] = useState<{ key: string; data: ReportResponse | null; error: string } | null>(null);

  const [showMode, setShowMode] = useState<ShowMode>('all');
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
      .get(`${API_BASE}/finances/reports/outstanding`, {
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
  const periodText = from === to ? formatDate(from) : `${formatDate(from)} to ${formatDate(to)}`;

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

  // Rows matching type / product / officer (show + search only narrow the list).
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

  const summary = useMemo(() => {
    type Key = 'still_owed' | 'capital_owed' | 'arrears' | 'period_paid' | 'contract' | 'paid' | 'period_payments';
    const sum = (list: OutstandingRow[], key: Key) => list.reduce((acc, row) => acc + row[key], 0);
    const ended = scoped.filter((row) => row.contract_ended);
    const inArrears = scoped.filter((row) => row.arrears > 0.01);
    const leasing = scoped.filter((row) => row.type === 'leasing');
    const draft = scoped.filter((row) => row.type === 'speed_draft');
    return {
      finances: scoped.length,
      customers: new Set(scoped.map((row) => row.customer_id)).size,
      stillOwed: sum(scoped, 'still_owed'),
      capitalOwed: sum(scoped, 'capital_owed'),
      arrears: sum(scoped, 'arrears'),
      inArrears: inArrears.length,
      periodPaid: sum(scoped, 'period_paid'),
      periodPayments: sum(scoped, 'period_payments'),
      payers: scoped.filter((row) => row.period_payments > 0).length,
      ended: ended.length,
      endedOwed: sum(ended, 'still_owed'),
      leasing: { amount: sum(leasing, 'still_owed'), count: leasing.length },
      draft: { amount: sum(draft, 'still_owed'), count: draft.length },
    };
  }, [scoped]);

  const rankBy = (keyOf: (row: OutstandingRow) => string) => {
    const map = new Map<string, { amount: number; count: number }>();
    scoped.forEach((row) => {
      const key = keyOf(row);
      const entry = map.get(key) || { amount: 0, count: 0 };
      entry.amount += row.still_owed;
      entry.count += 1;
      map.set(key, entry);
    });
    return Array.from(map.entries())
      .map(([key, value]) => ({ key, ...value }))
      .sort((a, b) => b.amount - a.amount);
  };
  const officerRank = rankBy((row) => row.officer || 'Unassigned');
  const productRank = rankBy((row) => row.product || 'No product');

  const listRows = useMemo(() => {
    const term = keyword.trim().toLowerCase();
    return scoped
      .filter((row) => {
        if (showMode === 'in_arrears' && row.arrears <= 0.01) return false;
        if (showMode === 'not_paid' && row.period_payments > 0) return false;
        if (showMode === 'paid' && row.period_payments === 0) return false;
        if (showMode === 'ended' && !row.contract_ended) return false;
        if (!term) return true;
        return `${row.id} ${row.customer_code} ${row.customer_name} ${row.nic} ${row.phone} ${row.vehicle_no} ${row.product} ${row.officer}`.toLowerCase().includes(term);
      })
      .sort((a, b) => b.still_owed - a.still_owed);
  }, [scoped, showMode, keyword]);
  const listTotals = useMemo(
    () => ({
      contract: listRows.reduce((acc, row) => acc + row.contract, 0),
      paid: listRows.reduce((acc, row) => acc + row.paid, 0),
      stillOwed: listRows.reduce((acc, row) => acc + row.still_owed, 0),
      capitalOwed: listRows.reduce((acc, row) => acc + row.capital_owed, 0),
      arrears: listRows.reduce((acc, row) => acc + row.arrears, 0),
      periodPaid: listRows.reduce((acc, row) => acc + row.period_paid, 0),
    }),
    [listRows]
  );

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
      `Paid in: ${periodText}`,
      `Show: ${SHOW_OPTIONS.find((option) => option.key === showMode)?.label}`,
      `Type: ${typeFilter === 'all' ? 'All' : TYPE_LABELS[typeFilter] || typeFilter}`,
      `Product: ${productFilter === 'all' ? 'All' : productFilter}`,
      `Officer: ${officerFilter === 'all' ? 'All' : officerFilter}`,
    ].join(' | ');

  const exportHead = [
    'Finance #',
    'Customer',
    'NIC',
    'Phone',
    'Officer',
    'Type',
    'Product',
    'Vehicle',
    'Contract',
    'Paid',
    'Still Owed',
    'Capital Owed',
    'Arrears',
    'Days Late',
    'Paid in Period',
    'Last Paid',
    'Next Due',
    'Contract End',
  ];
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
      money(row.contract),
      money(row.paid),
      money(row.still_owed),
      money(row.capital_owed),
      money(row.arrears),
      `${row.days_late}${row.days_estimated ? ' (est.)' : ''}`,
      money(row.period_paid),
      formatDate(row.last_paid),
      formatDate(row.next_due),
      `${formatDate(row.end_date)}${row.contract_ended ? ' (ended)' : ''}`,
    ]);
  const totalLine = ['', 'Total', '', '', '', '', '', '', money(listTotals.contract), money(listTotals.paid), money(listTotals.stillOwed), money(listTotals.capitalOwed), money(listTotals.arrears), '', money(listTotals.periodPaid), '', '', ''];
  const fileName = `finance-outstanding-${from}${from === to ? '' : `_${to}`}`;

  const handleDownloadCsv = () => {
    const escapeCsv = (value: string | number) => {
      const text = String(value ?? '');
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const summaryLines = [
      ['Finance / Leasing Outstanding Customers report', `As of ${data?.as_of || today}`],
      [filterText()],
      ['Finances', summary.finances, 'Still owed', money(summary.stillOwed), 'Capital owed', money(summary.capitalOwed), 'Arrears', money(summary.arrears)],
      [],
    ];
    const csv = [...summaryLines, exportHead, ...exportBody(), totalLine].map((line) => line.map(escapeCsv).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${fileName}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const handleDownloadPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    doc.setFontSize(16);
    doc.text('Finance / Leasing Outstanding Customers Report', 40, 40);
    doc.setFontSize(9);
    doc.text(`As of ${data?.as_of || today} | ${filterText()}`, 40, 56);
    doc.setFontSize(10);
    doc.text(
      `Finances: ${summary.finances}   Still owed: LKR ${money(summary.stillOwed)}   Capital owed: LKR ${money(summary.capitalOwed)}   Arrears: LKR ${money(summary.arrears)}`,
      40,
      74
    );
    autoTable(doc, {
      startY: 86,
      head: [exportHead],
      body: exportBody(),
      foot: [totalLine],
      styles: { fontSize: 6, cellPadding: 2 },
      headStyles: { fillColor: [8, 145, 178], textColor: [255, 255, 255] },
      footStyles: { fillColor: [226, 232, 240], textColor: [15, 23, 42], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [236, 254, 255] },
      margin: { left: 16, right: 16 },
      theme: 'striped',
    });
    addSoftwareCreditFooter(doc);
    doc.save(`${fileName}.pdf`);
  };

  if (!token || loading) {
    return <PageSkeleton />;
  }

  const selectClass = 'mt-1 px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-900';
  const labelClass = 'text-xs font-semibold text-slate-600 uppercase tracking-wide';
  const quick = (label: string, nextFrom: string, nextTo: string) => {
    const active = from === nextFrom && to === nextTo;
    return (
      <button
        key={label}
        type="button"
        onClick={() => setPeriod(nextFrom, nextTo)}
        className={`px-3 py-2 rounded-lg border text-sm font-semibold ${active ? 'border-cyan-300 bg-cyan-50 text-cyan-800' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}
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
              <h1 className="text-slate-900 mt-3 text-xl font-semibold">Outstanding Customers Report</h1>
              <p className="text-sm text-slate-600 mt-1">
                Every active finance that still owes, as of {formatDate(data?.as_of || today)}. Still owed = contract balance after payments. Capital owed = same as the
                Summary &quot;Asset value&quot;. &quot;Paid in period&quot; = payments on {periodText}.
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
              <label className={labelClass}>Paid from</label>
              <input
                type="date"
                value={from}
                max={to || today}
                onChange={(e) => e.target.value && setPeriod(e.target.value, to < e.target.value ? e.target.value : to)}
                className={`block ${selectClass}`}
              />
            </div>
            <div>
              <label className={labelClass}>Paid to</label>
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
                setShowMode('all');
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
              { label: 'Finances (customers)', value: `${summary.finances} (${summary.customers})`, note: '', tone: 'text-slate-900' },
              { label: 'Still owed', value: `LKR ${money(summary.stillOwed)}`, note: '', tone: 'text-cyan-800' },
              { label: 'Capital owed', value: `LKR ${money(summary.capitalOwed)}`, note: '', tone: 'text-slate-900' },
              { label: 'Arrears', value: `LKR ${money(summary.arrears)}`, note: `${summary.inArrears} finances`, tone: 'text-amber-700' },
              {
                label: 'Paid in period',
                value: `LKR ${money(summary.periodPaid)}`,
                note: `${summary.periodPayments} payments · ${summary.payers} finances`,
                tone: 'text-emerald-700',
              },
              { label: 'Contract ended, still owes', value: `LKR ${money(summary.endedOwed)}`, note: `${summary.ended} finances`, tone: 'text-rose-700' },
            ].map((card) => (
              <div key={card.label} className="rounded-lg bg-white border border-slate-200 shadow-sm p-4 min-w-0">
                <p className="text-xs uppercase tracking-wide text-slate-500">{card.label}</p>
                <p className={`text-base font-bold mt-1 break-words ${card.tone}`}>{card.value}</p>
                {card.note ? <p className="text-xs text-slate-500 mt-0.5">{card.note}</p> : null}
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-4 md:p-5">
          <h2 className="text-lg font-bold text-slate-900">Summary</h2>
          <div className="mt-4 grid grid-cols-1 lg:grid-cols-3 gap-4">
            <ChartCard title="Leasing vs Speed Draft" note="Still owed by type · finances after the name.">
              <SplitBar
                parts={[
                  { label: 'Leasing', value: summary.leasing.amount, color: TYPE_COLORS.leasing, extra: `${summary.leasing.count}` },
                  { label: 'Speed Draft', value: summary.draft.amount, color: TYPE_COLORS.speed_draft, extra: `${summary.draft.count}` },
                ]}
              />
            </ChartCard>
            <ChartCard title="Still owed by officer" note="Count of finances after the amount.">
              <RankBars rows={officerRank} countLabel="finances" emptyText="Nothing outstanding." />
            </ChartCard>
            <ChartCard title="Still owed by product" note="Count of finances after the amount.">
              <RankBars rows={productRank} countLabel="finances" emptyText="Nothing outstanding." />
            </ChartCard>
          </div>
        </div>

        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-4 md:p-5">
          <div className="flex items-end justify-between gap-3 flex-wrap">
            <h2 className="text-lg font-bold text-slate-900">Outstanding finances</h2>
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
                  {SHOW_OPTIONS.map((option) => (
                    <option key={option.key} value={option.key}>
                      {option.label}
                    </option>
                  ))}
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
            <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-8 text-sm text-slate-700 text-center">No finances found for the selected filters.</div>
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
                      <th className="px-3 py-2 font-semibold text-right">Contract</th>
                      <th className="px-3 py-2 font-semibold text-right">Paid</th>
                      <th className="px-3 py-2 font-semibold text-right">Still Owed</th>
                      <th className="px-3 py-2 font-semibold text-right">Capital Owed</th>
                      <th className="px-3 py-2 font-semibold text-right">Arrears</th>
                      <th className="px-3 py-2 font-semibold text-right">Paid in Period</th>
                      <th className="px-3 py-2 font-semibold">Last Paid</th>
                      <th className="px-3 py-2 font-semibold">Next Due / Ends</th>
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
                          <div className="text-xs text-slate-500">
                            {row.product || '-'}
                            {row.vehicle_no ? ` · ${row.vehicle_no}` : ''}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right">{money(row.contract)}</td>
                        <td className="px-3 py-2 text-right">{money(row.paid)}</td>
                        <td className="px-3 py-2 text-right font-semibold">{money(row.still_owed)}</td>
                        <td className="px-3 py-2 text-right">{money(row.capital_owed)}</td>
                        <td className="px-3 py-2 text-right">
                          {row.arrears > 0.01 ? (
                            <>
                              <div className="font-semibold text-amber-700">{money(row.arrears)}</div>
                              <div className="text-xs text-slate-500">
                                {row.days_late} days{row.days_estimated ? ' (est.)' : ''}
                              </div>
                            </>
                          ) : (
                            '0.00'
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {row.period_payments > 0 ? (
                            <>
                              <div className="font-semibold text-emerald-700">{money(row.period_paid)}</div>
                              <div className="text-xs text-slate-500">
                                {row.period_payments} payment{row.period_payments === 1 ? '' : 's'}
                              </div>
                            </>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">{formatDate(row.last_paid)}</td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          {formatDate(row.next_due)}
                          <div className={`text-xs ${row.contract_ended ? 'font-semibold text-rose-700' : 'text-slate-500'}`}>
                            {row.contract_ended ? 'Ended ' : 'Ends '}
                            {formatDate(row.end_date)}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 font-bold">
                    <tr>
                      <td className="px-3 py-2" colSpan={5}>
                        Total ({listRows.length} finances)
                      </td>
                      <td className="px-3 py-2 text-right">{money(listTotals.contract)}</td>
                      <td className="px-3 py-2 text-right">{money(listTotals.paid)}</td>
                      <td className="px-3 py-2 text-right">{money(listTotals.stillOwed)}</td>
                      <td className="px-3 py-2 text-right">{money(listTotals.capitalOwed)}</td>
                      <td className="px-3 py-2 text-right">{money(listTotals.arrears)}</td>
                      <td className="px-3 py-2 text-right">{money(listTotals.periodPaid)}</td>
                      <td className="px-3 py-2" colSpan={2} />
                    </tr>
                  </tfoot>
                </table>
              </div>

              <div className="flex items-center justify-between gap-3 flex-wrap">
                <p className="text-xs text-slate-600">
                  Showing {(page - 1) * rowsPerPage + 1}-{Math.min(page * rowsPerPage, listRows.length)} of {listRows.length} finances · Page {page} of{' '}
                  {totalPages} · Totals are for all pages.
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
