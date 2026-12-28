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
import { ChartCard, RankBars, SERIES, SplitBar, TimeColumns, TYPE_COLORS, money } from '@/app/components/charts/SnapshotCharts';

/**
 * Finance / Leasing charges report.
 * Numbers come from the server (/finances/reports/charges, FinanceController::chargesReport):
 * contract charges (document, insurance, stamp, processing, other) of finances started in the period
 * (status "issued" = active + settled, same as "Charges taken"), plus extra charges added later.
 */

type ChargeRow = {
  id: number;
  start_date: string;
  status: string;
  type: 'leasing' | 'speed_draft';
  product: string;
  vehicle_no: string;
  customer_code: string;
  customer_name: string;
  phone: string;
  branch: string;
  financed_amount: number;
  document: number;
  insurance: number;
  stamp: number;
  processing: number;
  other: number;
  total: number;
};

type ExtraRow = {
  id: number;
  finance_id: number;
  charge_date: string;
  charge_type: string;
  title: string;
  amount: number;
  added_to_balance: boolean;
  reference: string;
  type: 'leasing' | 'speed_draft';
  customer_code: string;
  customer_name: string;
};

type ReportResponse = { from: string; to: string; today: string; status: string; rows: ChargeRow[]; extra_rows: ExtraRow[] };

const API_BASE = getApiBaseUrl();
const TYPE_LABELS: Record<string, string> = { leasing: 'Leasing', speed_draft: 'Speed Draft' };
const CHARGE_KEYS = [
  { key: 'document', label: 'Document' },
  { key: 'insurance', label: 'Insurance' },
  { key: 'stamp', label: 'Stamp' },
  { key: 'processing', label: 'Processing' },
  { key: 'other', label: 'Other' },
] as const;
type ChargeKey = (typeof CHARGE_KEYS)[number]['key'];

const formatDate = (value: string | null) => {
  if (!value) return '-';
  const parsed = new Date(`${value.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat('en-LK', { year: 'numeric', month: 'short', day: '2-digit' }).format(parsed);
};
const formatPeriodKey = (key: string) => {
  if (key.length === 7) {
    const parsed = new Date(`${key}-01T00:00:00`);
    return Number.isNaN(parsed.getTime()) ? key : new Intl.DateTimeFormat('en-LK', { month: 'short', year: '2-digit' }).format(parsed);
  }
  const parsed = new Date(`${key}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? key : new Intl.DateTimeFormat('en-LK', { month: 'short', day: '2-digit' }).format(parsed);
};
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const monthStart = () => `${localDateString().slice(0, 8)}01`;
const yearStart = () => `${localDateString().slice(0, 4)}-01-01`;
const ALL_TIME_FROM = '2000-01-01';
const noopSubscribe = () => () => {};

type TrendPoint = { key: string; amount: number; finances: number; extra: number };

export default function FinanceLeasingChargesReportPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const branchId = Number(searchParams.get('branch_id') || 0) || undefined;
  const token = useSyncExternalStore(noopSubscribe, () => localStorage.getItem('token') || '', () => '');

  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(() => localDateString());
  const [status, setStatus] = useState('issued');
  const [reload, setReload] = useState(0);
  const requestKey = `${branchId ?? ''}|${from}|${to}|${status}|${reload}`;
  const [result, setResult] = useState<{ key: string; data: ReportResponse | null; error: string } | null>(null);

  const [typeFilter, setTypeFilter] = useState('all');
  const [productFilter, setProductFilter] = useState('all');
  const [keyword, setKeyword] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(50);

  useEffect(() => {
    if (!localStorage.getItem('token')) router.push('/');
  }, [router]);

  useEffect(() => {
    if (!token || !from || !to) return;
    const controller = new AbortController();
    axios
      .get(`${API_BASE}/finances/reports/charges`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        params: { branch_id: branchId, from, to, status },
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
  }, [token, branchId, from, to, status, requestKey]);

  const loading = !result || result.key !== requestKey;
  const data = loading ? null : result?.data ?? null;
  const error = loading ? '' : result?.error ?? '';
  const rows = useMemo(() => data?.rows ?? [], [data]);
  const extraRows = useMemo(() => data?.extra_rows ?? [], [data]);

  const productOptions = useMemo(
    () => Array.from(new Set(rows.map((row) => row.product).filter(Boolean))).sort((a, b) => a.localeCompare(b)),
    [rows]
  );

  const term = keyword.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      rows.filter((row) => {
        if (typeFilter !== 'all' && row.type !== typeFilter) return false;
        if (productFilter !== 'all' && row.product !== productFilter) return false;
        if (term) {
          const haystack = `${row.id} ${row.customer_code} ${row.customer_name} ${row.phone} ${row.vehicle_no} ${row.product} ${row.status}`.toLowerCase();
          if (!haystack.includes(term)) return false;
        }
        return true;
      }),
    [rows, typeFilter, productFilter, term]
  );
  // Extra charges follow the type filter and search (they have no product of their own here).
  const filteredExtra = useMemo(
    () =>
      extraRows.filter((row) => {
        if (typeFilter !== 'all' && row.type !== typeFilter) return false;
        if (term) {
          const haystack = `${row.finance_id} ${row.customer_code} ${row.customer_name} ${row.title} ${row.reference}`.toLowerCase();
          if (!haystack.includes(term)) return false;
        }
        return true;
      }),
    [extraRows, typeFilter, term]
  );

  const summary = useMemo(() => {
    const sum = (list: ChargeRow[], key: ChargeKey | 'total' | 'financed_amount') => list.reduce((acc, row) => acc + row[key], 0);
    const leasing = filtered.filter((row) => row.type === 'leasing');
    const draft = filtered.filter((row) => row.type === 'speed_draft');
    const byCharge = Object.fromEntries(CHARGE_KEYS.map(({ key }) => [key, sum(filtered, key)])) as Record<ChargeKey, number>;
    const contract = sum(filtered, 'total');
    const extra = filteredExtra.reduce((acc, row) => acc + row.amount, 0);
    return {
      finances: filtered.length,
      financed: sum(filtered, 'financed_amount'),
      byCharge,
      contract,
      extra,
      extraCount: filteredExtra.length,
      grand: contract + extra,
      leasing: sum(leasing, 'total'),
      leasingCount: leasing.length,
      draft: sum(draft, 'total'),
      draftCount: draft.length,
    };
  }, [filtered, filteredExtra]);

  // Trend: by day for short periods, by month for long ones. Every period step is shown (0 when empty).
  const trend = useMemo<TrendPoint[]>(() => {
    const rangeFrom = data?.from || from;
    const rangeTo = data?.to || to;
    const start = new Date(`${rangeFrom}T00:00:00`);
    const end = new Date(`${rangeTo}T00:00:00`);
    const days = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
    if (Number.isNaN(days) || days <= 0) return [];
    const byMonth = days > 62;
    const keyOf = (date: string) => (byMonth ? date.slice(0, 7) : date.slice(0, 10));
    const map = new Map<string, TrendPoint>();
    filtered.forEach((row) => {
      const key = keyOf(row.start_date);
      const entry = map.get(key) || { key, amount: 0, finances: 0, extra: 0 };
      entry.amount += row.total;
      entry.finances += 1;
      map.set(key, entry);
    });
    filteredExtra.forEach((row) => {
      const key = keyOf(row.charge_date);
      const entry = map.get(key) || { key, amount: 0, finances: 0, extra: 0 };
      entry.amount += row.amount;
      entry.extra += row.amount;
      map.set(key, entry);
    });
    // All time: start at the first month with data, not in the year 2000.
    let cursor = start;
    if (byMonth && map.size > 0) {
      const first = Array.from(map.keys()).sort()[0];
      const firstDate = new Date(`${first}-01T00:00:00`);
      if (firstDate > cursor) cursor = firstDate;
    }
    const points: TrendPoint[] = [];
    if (byMonth) {
      const c = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
      while (c <= end && points.length < 240) {
        const key = ymd(c).slice(0, 7);
        points.push(map.get(key) ?? { key, amount: 0, finances: 0, extra: 0 });
        c.setMonth(c.getMonth() + 1);
      }
    } else {
      for (let i = 0; i < days; i++) {
        const key = ymd(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
        points.push(map.get(key) ?? { key, amount: 0, finances: 0, extra: 0 });
      }
    }
    return points;
  }, [filtered, filteredExtra, data, from, to]);
  const trendByMonth = trend.length > 0 && trend[0].key.length === 7;

  const byProduct = useMemo(() => {
    const map = new Map<string, { key: string; amount: number; count: number; parts: Record<ChargeKey, number> }>();
    filtered.forEach((row) => {
      const key = row.product || 'No product';
      const entry = map.get(key) || { key, amount: 0, count: 0, parts: { document: 0, insurance: 0, stamp: 0, processing: 0, other: 0 } };
      entry.amount += row.total;
      entry.count += 1;
      CHARGE_KEYS.forEach(({ key: k }) => {
        entry.parts[k] += row[k];
      });
      map.set(key, entry);
    });
    return Array.from(map.values()).sort((a, b) => b.amount - a.amount);
  }, [filtered]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / rowsPerPage));
  const page = Math.min(currentPage, totalPages);
  const pageRows = filtered.slice((page - 1) * rowsPerPage, page * rowsPerPage);
  const resetPage = () => setCurrentPage(1);
  const periodFrom = data?.from || from;
  const periodTo = data?.to || to;
  const periodText = periodFrom === ALL_TIME_FROM ? `All time to ${periodTo}` : `${periodFrom} to ${periodTo}`;
  const statusText = status === 'issued' ? 'Issued (active + settled)' : status === 'all' ? 'All statuses' : status;

  const filterText = () =>
    [
      `Period: ${periodText}`,
      `Status: ${statusText}`,
      `Type: ${typeFilter === 'all' ? 'All' : TYPE_LABELS[typeFilter] || typeFilter}`,
      `Product: ${productFilter === 'all' ? 'All' : productFilter}`,
    ].join(' | ');

  const exportHead = ['No', 'Start Date', 'Finance', 'Customer', 'Product', 'Vehicle', 'Status', 'Financed', 'Document', 'Insurance', 'Stamp', 'Processing', 'Other', 'Total'];
  const exportBody = () =>
    filtered.map((row, index) => [
      index + 1,
      row.start_date,
      `#${row.id} ${TYPE_LABELS[row.type] || row.type}`,
      `${row.customer_name}${row.customer_code ? ` (${row.customer_code})` : ''}`,
      row.product || '-',
      row.vehicle_no || '-',
      row.status,
      money(row.financed_amount),
      money(row.document),
      money(row.insurance),
      money(row.stamp),
      money(row.processing),
      money(row.other),
      money(row.total),
    ]);
  const exportFoot = [
    '', 'Total', '', '', '', '', '',
    money(summary.financed),
    money(summary.byCharge.document),
    money(summary.byCharge.insurance),
    money(summary.byCharge.stamp),
    money(summary.byCharge.processing),
    money(summary.byCharge.other),
    money(summary.contract),
  ];
  const extraHead = ['Date', 'Finance', 'Customer', 'Charge', 'Reference', 'Added to balance', 'Amount'];
  const extraBody = () =>
    filteredExtra.map((row) => [
      row.charge_date,
      `#${row.finance_id}`,
      `${row.customer_name}${row.customer_code ? ` (${row.customer_code})` : ''}`,
      row.title || row.charge_type || '-',
      row.reference || '-',
      row.added_to_balance ? 'Yes' : 'No',
      money(row.amount),
    ]);
  const fileName = `finance-charges-${periodFrom === ALL_TIME_FROM ? 'all' : periodFrom}-to-${periodTo}`;

  const handleDownloadCsv = () => {
    const escapeCsv = (value: string | number) => {
      const text = String(value ?? '');
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const lines: Array<Array<string | number>> = [
      ['Finance / Leasing Charges Report'],
      [filterText()],
      ['Contract charges', money(summary.contract), 'Extra charges', money(summary.extra), 'Total', money(summary.grand)],
      [],
      exportHead,
      ...exportBody(),
      exportFoot,
    ];
    if (filteredExtra.length > 0) {
      lines.push([], ['Extra charges added later'], extraHead, ...extraBody(), ['', '', '', '', '', 'Total', money(summary.extra)]);
    }
    const csv = lines.map((line) => line.map(escapeCsv).join(',')).join('\n');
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
    doc.text('Finance / Leasing Charges Report', 40, 40);
    doc.setFontSize(9);
    doc.text(filterText(), 40, 56, { maxWidth: 760 });
    doc.setFontSize(10);
    doc.text(
      `Finances: ${summary.finances}   Contract charges: LKR ${money(summary.contract)}   Extra charges: LKR ${money(summary.extra)}   Total: LKR ${money(summary.grand)}`,
      40,
      76
    );
    autoTable(doc, {
      startY: 88,
      head: [exportHead],
      body: exportBody(),
      foot: [exportFoot],
      styles: { fontSize: 7, cellPadding: 3 },
      headStyles: { fillColor: [8, 145, 178], textColor: [255, 255, 255] },
      footStyles: { fillColor: [226, 232, 240], textColor: [15, 23, 42], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [240, 249, 255] },
      margin: { left: 24, right: 24 },
      theme: 'striped',
    });
    if (filteredExtra.length > 0) {
      const after = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 120;
      doc.setFontSize(11);
      doc.text('Extra charges added later', 24, after + 22);
      autoTable(doc, {
        startY: after + 30,
        head: [extraHead],
        body: extraBody(),
        foot: [['', '', '', '', '', 'Total', money(summary.extra)]],
        styles: { fontSize: 7, cellPadding: 3 },
        headStyles: { fillColor: [8, 145, 178], textColor: [255, 255, 255] },
        footStyles: { fillColor: [226, 232, 240], textColor: [15, 23, 42], fontStyle: 'bold' },
        margin: { left: 24, right: 24 },
        theme: 'striped',
      });
    }
    addSoftwareCreditFooter(doc);
    doc.save(`${fileName}.pdf`);
  };

  if (!token) {
    return <PageSkeleton />;
  }

  const selectClass = 'mt-1 px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-900';
  const labelClass = 'text-xs font-semibold text-slate-600 uppercase tracking-wide';
  const quickButton = 'px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold';
  const setPeriod = (nextFrom: string) => {
    setFrom(nextFrom);
    setTo(localDateString());
    resetPage();
  };

  return (
    <div className="min-h-screen bg-slate-50 p-6">
      <div className="max-w-none mx-auto space-y-6">
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-6 md:p-7">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div>
              <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Finance Reports</span>
              <h1 className="text-slate-900 mt-3 text-xl font-semibold">Finance / Leasing Charges Report</h1>
              <p className="text-sm text-slate-600 mt-1">
                Charges of finances started in the period ({periodText}), by contract start date, plus extra charges added later.
                &quot;Issued&quot; = active and settled contracts (rejected or pending ones were never given out).
              </p>
            </div>
            <button
              onClick={() => router.push('/dashboard/finance')}
              className="px-4 py-2 rounded-lg bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold border border-slate-200 shadow-sm"
            >
              Back
            </button>
          </div>

          <div className="mt-5 flex items-end gap-3 flex-wrap">
            <div>
              <label className={labelClass}>From</label>
              <input type="date" value={from} max={to} onChange={(e) => { if (e.target.value) setFrom(e.target.value); resetPage(); }} className={`block ${selectClass}`} />
            </div>
            <div>
              <label className={labelClass}>To</label>
              <input type="date" value={to} min={from} onChange={(e) => { if (e.target.value) setTo(e.target.value); resetPage(); }} className={`block ${selectClass}`} />
            </div>
            <button type="button" className={quickButton} onClick={() => setPeriod(monthStart())}>This month</button>
            <button type="button" className={quickButton} onClick={() => setPeriod(yearStart())}>This year</button>
            <button type="button" className={quickButton} onClick={() => setPeriod(ALL_TIME_FROM)}>All time</button>
            <div>
              <label className={labelClass}>Status</label>
              <select value={status} onChange={(e) => { setStatus(e.target.value); resetPage(); }} className={`block ${selectClass}`}>
                <option value="issued">Issued (active + settled)</option>
                <option value="active">Active</option>
                <option value="settled">Settled</option>
                <option value="rejected">Rejected</option>
                <option value="all">All statuses</option>
              </select>
            </div>
            <div>
              <label className={labelClass}>Type</label>
              <select value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); resetPage(); }} className={`block ${selectClass}`}>
                <option value="all">Leasing + Speed Draft</option>
                <option value="leasing">Leasing</option>
                <option value="speed_draft">Speed Draft</option>
              </select>
            </div>
            <div>
              <label className={labelClass}>Product</label>
              <select value={productFilter} onChange={(e) => { setProductFilter(e.target.value); resetPage(); }} className={`block ${selectClass}`}>
                <option value="all">All Products</option>
                {productOptions.map((value) => (
                  <option key={value} value={value}>{value}</option>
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
                setPeriod(monthStart());
                setStatus('issued');
                setTypeFilter('all');
                setProductFilter('all');
                setKeyword('');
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
            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-8 gap-3">
              {[
                { label: 'Finances', value: String(summary.finances), tone: 'text-slate-900' },
                ...CHARGE_KEYS.map(({ key, label }) => ({ label, value: `LKR ${money(summary.byCharge[key])}`, tone: 'text-slate-900' })),
                { label: 'Extra charges', value: `LKR ${money(summary.extra)}`, tone: 'text-amber-700' },
                { label: 'Total charges', value: `LKR ${money(summary.grand)}`, tone: 'text-cyan-800' },
              ].map((card) => (
                <div key={card.label} className="rounded-lg bg-white border border-slate-200 shadow-sm p-4 min-w-0">
                  <p className="text-xs uppercase tracking-wide text-slate-500">{card.label}</p>
                  <p className={`text-base font-bold mt-1 break-words ${card.tone}`}>{card.value}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        {!loading && (
          <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-4 md:p-5">
            <div className="mb-4 flex items-center justify-between gap-3 flex-wrap">
              <h2 className="text-lg font-bold text-slate-900">Summary</h2>
              <span className="rounded-full border border-cyan-200 bg-cyan-50 px-2.5 py-1 text-xs font-semibold text-cyan-700">Snapshot · {periodText}</span>
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-4">
              <div className="lg:col-span-2">
                <ChartCard title={trendByMonth ? 'Charges by month' : 'Charges by day'} note="Contract charges by start date + extra charges by charge date">
                  <TimeColumns
                    points={trend}
                    formatKey={formatPeriodKey}
                    emptyText="No charges in this period."
                    detail={(point) => `${point.finances} finance(s)${point.extra > 0 ? ` · extra ${money(point.extra)}` : ''}`}
                  />
                </ChartCard>
              </div>
              <ChartCard title="By charge type" note="Contract charges">
                <SplitBar parts={CHARGE_KEYS.map(({ key, label }, index) => ({ label, value: summary.byCharge[key], color: SERIES[index] }))} />
              </ChartCard>
              <ChartCard title="Leasing and Speed Draft" note="Contract charges by finance type">
                <SplitBar
                  parts={[
                    { label: 'Leasing', value: summary.leasing, color: TYPE_COLORS.leasing, extra: `${summary.leasingCount} fin.` },
                    { label: 'Speed Draft', value: summary.draft, color: TYPE_COLORS.speed_draft, extra: `${summary.draftCount} fin.` },
                  ]}
                />
              </ChartCard>
              <div className="lg:col-span-2 2xl:col-span-4">
                <ChartCard title="By product" note="Contract charges · number of finances">
                  <RankBars rows={byProduct} top={8} countLabel="finance(s)" emptyText="No charges in this period." />
                </ChartCard>
              </div>
            </div>
          </div>
        )}

        {!loading && byProduct.length > 0 && (
          <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-4 md:p-5">
            <h2 className="text-lg font-bold text-slate-900">By product</h2>
            <div className="mt-3 overflow-x-auto">
              <table className="min-w-full text-sm text-left text-black">
                <thead className="text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Product</th>
                    <th className="px-3 py-2 font-semibold text-right">Finances</th>
                    {CHARGE_KEYS.map(({ key, label }) => (
                      <th key={key} className="px-3 py-2 font-semibold text-right">{label}</th>
                    ))}
                    <th className="px-3 py-2 font-semibold text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {byProduct.map((entry) => (
                    <tr
                      key={entry.key}
                      onClick={() => { setProductFilter(entry.key === 'No product' ? 'all' : entry.key); resetPage(); }}
                      className="border-b border-slate-100 cursor-pointer hover:bg-slate-50"
                    >
                      <td className="px-3 py-2 font-semibold">{entry.key}</td>
                      <td className="px-3 py-2 text-right">{entry.count}</td>
                      {CHARGE_KEYS.map(({ key }) => (
                        <td key={key} className="px-3 py-2 text-right">{money(entry.parts[key])}</td>
                      ))}
                      <td className="px-3 py-2 text-right font-semibold text-cyan-800">{money(entry.amount)}</td>
                    </tr>
                  ))}
                  <tr className="font-bold">
                    <td className="px-3 py-2">Total</td>
                    <td className="px-3 py-2 text-right">{summary.finances}</td>
                    {CHARGE_KEYS.map(({ key }) => (
                      <td key={key} className="px-3 py-2 text-right">{money(summary.byCharge[key])}</td>
                    ))}
                    <td className="px-3 py-2 text-right">{money(summary.contract)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-4 md:p-5">
          <div className="flex items-end justify-between gap-3 flex-wrap">
            <h2 className="text-lg font-bold text-slate-900">Finances</h2>
            <div className="flex items-end gap-2 flex-wrap">
              <input
                value={keyword}
                onChange={(e) => { setKeyword(e.target.value); resetPage(); }}
                placeholder="Search finance, customer, vehicle, phone..."
                className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-black placeholder:text-slate-500"
              />
              <button
                type="button"
                onClick={handleDownloadCsv}
                disabled={loading || (filtered.length === 0 && filteredExtra.length === 0)}
                className="px-3 py-2 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-800 text-sm font-semibold border border-emerald-200 disabled:opacity-50"
              >
                Download CSV
              </button>
              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={loading || (filtered.length === 0 && filteredExtra.length === 0)}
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
              No finances started in this period for the selected filters.
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="min-w-full text-sm text-left text-black bg-white">
                  <thead className="bg-slate-50 text-slate-700">
                    <tr>
                      <th className="px-3 py-2 font-semibold">No</th>
                      <th className="px-3 py-2 font-semibold">Start Date</th>
                      <th className="px-3 py-2 font-semibold">Finance</th>
                      <th className="px-3 py-2 font-semibold">Customer</th>
                      <th className="px-3 py-2 font-semibold">Status</th>
                      <th className="px-3 py-2 font-semibold text-right">Financed</th>
                      {CHARGE_KEYS.map(({ key, label }) => (
                        <th key={key} className="px-3 py-2 font-semibold text-right">{label}</th>
                      ))}
                      <th className="px-3 py-2 font-semibold text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((row, index) => (
                      <tr key={row.id} className="border-b border-slate-100 last:border-b-0 hover:bg-slate-50">
                        <td className="px-3 py-2">{(page - 1) * rowsPerPage + index + 1}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{formatDate(row.start_date)}</td>
                        <td className="px-3 py-2">
                          <div className="font-semibold">#{row.id} · {TYPE_LABELS[row.type] || row.type}</div>
                          <div className="text-xs text-slate-500">{[row.product, row.vehicle_no].filter(Boolean).join(' · ') || '-'}</div>
                        </td>
                        <td className="px-3 py-2">
                          <div>{row.customer_name || '-'}</div>
                          <div className="text-xs text-slate-500">
                            {row.customer_code}
                            {row.phone ? ` · ${row.phone}` : ''}
                          </div>
                        </td>
                        <td className="px-3 py-2 capitalize">{row.status}</td>
                        <td className="px-3 py-2 text-right">{money(row.financed_amount)}</td>
                        {CHARGE_KEYS.map(({ key }) => (
                          <td key={key} className="px-3 py-2 text-right">{money(row[key])}</td>
                        ))}
                        <td className="px-3 py-2 text-right font-bold text-cyan-800">{money(row.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 font-bold">
                    <tr>
                      <td className="px-3 py-2" colSpan={5}>Total ({filtered.length} finances)</td>
                      <td className="px-3 py-2 text-right">{money(summary.financed)}</td>
                      {CHARGE_KEYS.map(({ key }) => (
                        <td key={key} className="px-3 py-2 text-right">{money(summary.byCharge[key])}</td>
                      ))}
                      <td className="px-3 py-2 text-right">{money(summary.contract)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              <div className="flex items-center justify-between gap-3 flex-wrap">
                <p className="text-xs text-slate-600">
                  Showing {(page - 1) * rowsPerPage + 1}-{Math.min(page * rowsPerPage, filtered.length)} of {filtered.length} finances · Page {page} of {totalPages}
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

        {!loading && (
          <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-4 md:p-5">
            <h2 className="text-lg font-bold text-slate-900">Extra charges added later</h2>
            <p className="mt-0.5 text-xs text-slate-500">Charges added to a finance after it was issued, by charge date.</p>
            {filteredExtra.length === 0 ? (
              <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-6 text-sm text-slate-700 text-center">No extra charges in this period.</div>
            ) : (
              <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200">
                <table className="min-w-full text-sm text-left text-black bg-white">
                  <thead className="bg-slate-50 text-slate-700">
                    <tr>
                      {extraHead.map((head) => (
                        <th key={head} className={`px-3 py-2 font-semibold ${head === 'Amount' ? 'text-right' : ''}`}>{head}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredExtra.map((row) => (
                      <tr key={row.id} className="border-b border-slate-100 last:border-b-0">
                        <td className="px-3 py-2 whitespace-nowrap">{formatDate(row.charge_date)}</td>
                        <td className="px-3 py-2 font-semibold">#{row.finance_id} · {TYPE_LABELS[row.type] || row.type}</td>
                        <td className="px-3 py-2">
                          {row.customer_name || '-'}
                          {row.customer_code ? <div className="text-xs text-slate-500">{row.customer_code}</div> : null}
                        </td>
                        <td className="px-3 py-2">{row.title || row.charge_type || '-'}</td>
                        <td className="px-3 py-2">{row.reference || '-'}</td>
                        <td className="px-3 py-2">{row.added_to_balance ? 'Yes' : 'No'}</td>
                        <td className="px-3 py-2 text-right font-semibold">{money(row.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 font-bold">
                    <tr>
                      <td className="px-3 py-2" colSpan={6}>Total ({filteredExtra.length})</td>
                      <td className="px-3 py-2 text-right">{money(summary.extra)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
