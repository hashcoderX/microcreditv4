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
import { ChartCard, RankBars, SplitBar, TimeColumns, TYPE_COLORS, money } from '@/app/components/charts/SnapshotCharts';

/**
 * Finance / Leasing Disbursement report.
 * Numbers come from the server (/finances/reports/disbursements, FinanceController::disbursementReport):
 * finances started in the period; "issued" = active + settled. Disbursed = financed amount
 * (same figure as the accounting expense summary). Charges are shown on their own.
 */

type DisbursementRow = {
  id: number;
  start_date: string;
  end_date: string | null;
  status: string;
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
  asset_value: number;
  down_payment: number;
  disbursed: number;
  charges: number;
  interest_rate: number;
  tenure_months: number;
  frequency: string;
  installment: number;
  contract: number;
  paid: number;
  still_owed: number;
  arrears: number;
};

type ReportResponse = { from: string; to: string; today: string; status: string; rows: DisbursementRow[] };
type TrendPoint = { key: string; amount: number; finances: number };

const API_BASE = getApiBaseUrl();
const TYPE_LABELS: Record<string, string> = { leasing: 'Leasing', speed_draft: 'Speed Draft' };
const STATUS_OPTIONS = [
  { key: 'issued', label: 'Issued (active + settled)' },
  { key: 'active', label: 'Active' },
  { key: 'settled', label: 'Settled' },
  { key: 'rejected', label: 'Rejected (not paid out)' },
  { key: 'all', label: 'All statuses' },
];
const STATUS_BADGE: Record<string, string> = {
  active: 'border-cyan-200 bg-cyan-50 text-cyan-800',
  settled: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  rejected: 'border-rose-200 bg-rose-50 text-rose-800',
};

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

export default function FinanceLeasingDisbursementReportPage() {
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
  const [officerFilter, setOfficerFilter] = useState('all');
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
      .get(`${API_BASE}/finances/reports/disbursements`, {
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

  const term = keyword.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      rows.filter((row) => {
        if (typeFilter !== 'all' && row.type !== typeFilter) return false;
        if (productFilter !== 'all' && row.product !== productFilter) return false;
        if (officerFilter !== 'all' && row.officer !== officerFilter) return false;
        if (term) {
          const haystack = `${row.id} ${row.customer_code} ${row.customer_name} ${row.nic} ${row.phone} ${row.vehicle_no} ${row.product} ${row.officer}`.toLowerCase();
          if (!haystack.includes(term)) return false;
        }
        return true;
      }),
    [rows, typeFilter, productFilter, officerFilter, term]
  );

  const summary = useMemo(() => {
    const sum = (list: DisbursementRow[], key: 'disbursed' | 'charges' | 'contract' | 'paid' | 'still_owed' | 'arrears' | 'asset_value' | 'down_payment') =>
      list.reduce((acc, row) => acc + row[key], 0);
    const leasing = filtered.filter((row) => row.type === 'leasing');
    const draft = filtered.filter((row) => row.type === 'speed_draft');
    return {
      finances: filtered.length,
      customers: new Set(filtered.map((row) => row.customer_id)).size,
      disbursed: sum(filtered, 'disbursed'),
      charges: sum(filtered, 'charges'),
      contract: sum(filtered, 'contract'),
      paid: sum(filtered, 'paid'),
      stillOwed: sum(filtered, 'still_owed'),
      arrears: sum(filtered, 'arrears'),
      assetValue: sum(filtered, 'asset_value'),
      downPayment: sum(filtered, 'down_payment'),
      average: filtered.length > 0 ? sum(filtered, 'disbursed') / filtered.length : 0,
      leasing: { amount: sum(leasing, 'disbursed'), count: leasing.length },
      draft: { amount: sum(draft, 'disbursed'), count: draft.length },
    };
  }, [filtered]);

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
      const entry = map.get(key) || { key, amount: 0, finances: 0 };
      entry.amount += row.disbursed;
      entry.finances += 1;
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
        points.push(map.get(key) ?? { key, amount: 0, finances: 0 });
        c.setMonth(c.getMonth() + 1);
      }
    } else {
      for (let i = 0; i < days; i++) {
        const key = ymd(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
        points.push(map.get(key) ?? { key, amount: 0, finances: 0 });
      }
    }
    return points;
  }, [filtered, data, from, to]);

  const rankBy = (keyOf: (row: DisbursementRow) => string) => {
    const map = new Map<string, { amount: number; count: number }>();
    filtered.forEach((row) => {
      const key = keyOf(row);
      const entry = map.get(key) || { amount: 0, count: 0 };
      entry.amount += row.disbursed;
      entry.count += 1;
      map.set(key, entry);
    });
    return Array.from(map.entries())
      .map(([key, value]) => ({ key, ...value }))
      .sort((a, b) => b.amount - a.amount);
  };
  const productRank = rankBy((row) => row.product || 'No product');
  const officerRank = rankBy((row) => row.officer || 'Unassigned');

  const listRows = useMemo(() => [...filtered].sort((a, b) => b.start_date.localeCompare(a.start_date) || b.id - a.id), [filtered]);
  const totalPages = Math.max(1, Math.ceil(listRows.length / rowsPerPage));
  const page = Math.min(currentPage, totalPages);
  const pageRows = listRows.slice((page - 1) * rowsPerPage, page * rowsPerPage);
  const resetPage = () => setCurrentPage(1);

  const periodFrom = data?.from || from;
  const periodTo = data?.to || to;
  const periodText = periodFrom === ALL_TIME_FROM ? `All time to ${formatDate(periodTo)}` : `${formatDate(periodFrom)} to ${formatDate(periodTo)}`;
  const setPeriod = (nextFrom: string) => {
    setFrom(nextFrom);
    setTo(localDateString());
    resetPage();
  };

  const filterText = () =>
    [
      `Period: ${periodText}`,
      `Status: ${STATUS_OPTIONS.find((option) => option.key === status)?.label || status}`,
      `Type: ${typeFilter === 'all' ? 'All' : TYPE_LABELS[typeFilter] || typeFilter}`,
      `Product: ${productFilter === 'all' ? 'All' : productFilter}`,
      `Officer: ${officerFilter === 'all' ? 'All' : officerFilter}`,
    ].join(' | ');

  const exportHead = [
    'Date',
    'Finance #',
    'Customer',
    'NIC',
    'Officer',
    'Type',
    'Product',
    'Vehicle',
    'Disbursed',
    'Charges',
    'Rate %',
    'Months',
    'Installment',
    'Contract',
    'Paid',
    'Still Owed',
    'Status',
  ];
  const exportBody = () =>
    listRows.map((row) => [
      row.start_date,
      row.id,
      `${row.customer_name} (${row.customer_code})`,
      row.nic || '-',
      row.officer || '-',
      TYPE_LABELS[row.type] || row.type,
      row.product || '-',
      row.vehicle_no || '-',
      money(row.disbursed),
      money(row.charges),
      row.interest_rate,
      row.tenure_months,
      money(row.installment),
      money(row.contract),
      money(row.paid),
      money(row.still_owed),
      row.status,
    ]);
  const fileName = `finance-disbursement-${periodFrom === ALL_TIME_FROM ? 'all' : periodFrom}-to-${periodTo}`;

  const handleDownloadCsv = () => {
    const escapeCsv = (value: string | number) => {
      const text = String(value ?? '');
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const summaryLines = [
      ['Finance / Leasing Disbursement report'],
      [filterText()],
      ['Finances', summary.finances, 'Disbursed', money(summary.disbursed), 'Charges', money(summary.charges), 'Contract', money(summary.contract)],
      [],
    ];
    const totalLine = ['', '', 'Total', '', '', '', '', '', money(summary.disbursed), money(summary.charges), '', '', '', money(summary.contract), money(summary.paid), money(summary.stillOwed), ''];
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
    doc.text('Finance / Leasing Disbursement Report', 40, 40);
    doc.setFontSize(9);
    doc.text(filterText(), 40, 56);
    doc.setFontSize(10);
    doc.text(
      `Finances: ${summary.finances}   Disbursed: LKR ${money(summary.disbursed)}   Charges: LKR ${money(summary.charges)}   Contract: LKR ${money(summary.contract)}`,
      40,
      74
    );
    autoTable(doc, {
      startY: 86,
      head: [exportHead],
      body: exportBody(),
      foot: [['', '', 'Total', '', '', '', '', '', money(summary.disbursed), money(summary.charges), '', '', '', money(summary.contract), money(summary.paid), money(summary.stillOwed), '']],
      styles: { fontSize: 6.5, cellPadding: 2.5 },
      headStyles: { fillColor: [8, 145, 178], textColor: [255, 255, 255] },
      footStyles: { fillColor: [226, 232, 240], textColor: [15, 23, 42], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [236, 254, 255] },
      margin: { left: 20, right: 20 },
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
  const quickButton = 'px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold';
  const today = localDateString();

  return (
    <div className="min-h-screen bg-slate-50 p-6">
      <div className="max-w-none mx-auto space-y-6">
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-6 md:p-7">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div>
              <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Finance / Leasing Reports</span>
              <h1 className="text-slate-900 mt-3 text-xl font-semibold">Disbursement Report</h1>
              <p className="text-sm text-slate-600 mt-1">
                Finances started {periodText}. Disbursed = financed amount. Charges are shown on their own and are not taken off the disbursed figure.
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
                max={to}
                onChange={(e) => {
                  if (!e.target.value) return;
                  setFrom(e.target.value);
                  if (to < e.target.value) setTo(e.target.value);
                  resetPage();
                }}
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
                onChange={(e) => {
                  if (!e.target.value) return;
                  setTo(e.target.value);
                  if (from > e.target.value) setFrom(e.target.value);
                  resetPage();
                }}
                className={`block ${selectClass}`}
              />
            </div>
            <button type="button" className={quickButton} onClick={() => setPeriod(monthStart())}>
              This month
            </button>
            <button type="button" className={quickButton} onClick={() => setPeriod(yearStart())}>
              This year
            </button>
            <button type="button" className={quickButton} onClick={() => setPeriod(ALL_TIME_FROM)}>
              All time
            </button>
            <div>
              <label className={labelClass}>Status</label>
              <select
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  resetPage();
                }}
                className={`block ${selectClass}`}
              >
                {STATUS_OPTIONS.map((option) => (
                  <option key={option.key} value={option.key}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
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
                setKeyword('');
                setStatus('issued');
                setPeriod(monthStart());
              }}
              className="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold"
            >
              Reset
            </button>
          </div>

          <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-3">
            {[
              { label: 'Finances (customers)', value: `${summary.finances} (${summary.customers})`, tone: 'text-slate-900' },
              { label: 'Disbursed', value: `LKR ${money(summary.disbursed)}`, tone: 'text-cyan-800' },
              { label: 'Average per finance', value: `LKR ${money(summary.average)}`, tone: 'text-slate-900' },
              { label: 'Charges', value: `LKR ${money(summary.charges)}`, tone: 'text-slate-900' },
              { label: 'Contract total', value: `LKR ${money(summary.contract)}`, tone: 'text-slate-900' },
              { label: 'Paid so far / still owed', value: `${money(summary.paid)} / ${money(summary.stillOwed)}`, tone: 'text-emerald-700' },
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
          <div className="mt-4 grid grid-cols-1 lg:grid-cols-2 gap-4">
            <ChartCard title="Disbursed over time" note={(trend[0]?.key.length ?? 0) === 7 ? 'By month.' : 'By day.'}>
              <TimeColumns
                points={trend}
                formatKey={formatPeriodKey}
                detail={(point) => `${point.finances} finance${point.finances === 1 ? '' : 's'}`}
                emptyText="No finances started in this period."
              />
            </ChartCard>
            <ChartCard title="Leasing vs Speed Draft" note="Disbursed by type · finances after the name.">
              <SplitBar
                parts={[
                  { label: 'Leasing', value: summary.leasing.amount, color: TYPE_COLORS.leasing, extra: `${summary.leasing.count}` },
                  { label: 'Speed Draft', value: summary.draft.amount, color: TYPE_COLORS.speed_draft, extra: `${summary.draft.count}` },
                ]}
              />
            </ChartCard>
            <ChartCard title="Disbursed by product" note="Count of finances after the amount.">
              <RankBars rows={productRank} countLabel="finances" emptyText="No finances started in this period." />
            </ChartCard>
            <ChartCard title="Disbursed by officer" note="Count of finances after the amount.">
              <RankBars rows={officerRank} countLabel="finances" emptyText="No finances started in this period." />
            </ChartCard>
          </div>
        </div>

        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-4 md:p-5">
          <div className="flex items-end justify-between gap-3 flex-wrap">
            <h2 className="text-lg font-bold text-slate-900">Finances disbursed</h2>
            <div className="flex items-end gap-2 flex-wrap">
              <input
                value={keyword}
                onChange={(e) => {
                  setKeyword(e.target.value);
                  resetPage();
                }}
                placeholder="Search name, NIC, vehicle, product..."
                className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-black placeholder:text-slate-500"
              />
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
                      <th className="px-3 py-2 font-semibold">Date</th>
                      <th className="px-3 py-2 font-semibold">Finance #</th>
                      <th className="px-3 py-2 font-semibold">Customer</th>
                      <th className="px-3 py-2 font-semibold">Officer</th>
                      <th className="px-3 py-2 font-semibold">Type / Product</th>
                      <th className="px-3 py-2 font-semibold">Vehicle</th>
                      <th className="px-3 py-2 font-semibold text-right">Disbursed</th>
                      <th className="px-3 py-2 font-semibold text-right">Charges</th>
                      <th className="px-3 py-2 font-semibold text-right">Rate / Term</th>
                      <th className="px-3 py-2 font-semibold text-right">Installment</th>
                      <th className="px-3 py-2 font-semibold text-right">Contract</th>
                      <th className="px-3 py-2 font-semibold text-right">Paid</th>
                      <th className="px-3 py-2 font-semibold text-right">Still Owed</th>
                      <th className="px-3 py-2 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((row, index) => (
                      <tr key={row.id} className="border-b border-slate-100 last:border-b-0 hover:bg-slate-50">
                        <td className="px-3 py-2">{(page - 1) * rowsPerPage + index + 1}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{formatDate(row.start_date)}</td>
                        <td className="px-3 py-2 font-semibold">#{row.id}</td>
                        <td className="px-3 py-2">
                          <div>{row.customer_name || '-'}</div>
                          <div className="text-xs text-slate-500">
                            {row.customer_code}
                            {row.nic ? ` · ${row.nic}` : ''}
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
                        <td className="px-3 py-2 text-right font-semibold">
                          {money(row.disbursed)}
                          {row.down_payment > 0 ? <div className="text-xs font-normal text-slate-500">down {money(row.down_payment)}</div> : null}
                        </td>
                        <td className="px-3 py-2 text-right">{money(row.charges)}</td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          {row.interest_rate}% · {row.tenure_months} mo
                        </td>
                        <td className="px-3 py-2 text-right">
                          {money(row.installment)}
                          {row.frequency ? <div className="text-xs text-slate-500">{row.frequency}</div> : null}
                        </td>
                        <td className="px-3 py-2 text-right">{money(row.contract)}</td>
                        <td className="px-3 py-2 text-right">{money(row.paid)}</td>
                        <td className="px-3 py-2 text-right">
                          {money(row.still_owed)}
                          {row.arrears > 0.01 ? <div className="text-xs text-amber-700">arrears {money(row.arrears)}</div> : null}
                        </td>
                        <td className="px-3 py-2">
                          <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold capitalize ${STATUS_BADGE[row.status] || 'border-slate-200 bg-slate-50 text-slate-700'}`}>
                            {row.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 font-bold">
                    <tr>
                      <td className="px-3 py-2" colSpan={7}>
                        Total ({summary.finances} finances)
                      </td>
                      <td className="px-3 py-2 text-right">{money(summary.disbursed)}</td>
                      <td className="px-3 py-2 text-right">{money(summary.charges)}</td>
                      <td className="px-3 py-2" colSpan={2} />
                      <td className="px-3 py-2 text-right">{money(summary.contract)}</td>
                      <td className="px-3 py-2 text-right">{money(summary.paid)}</td>
                      <td className="px-3 py-2 text-right">{money(summary.stillOwed)}</td>
                      <td className="px-3 py-2" />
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
                      setRowsPerPage(Number(e.target.value) || 50);
                      resetPage();
                    }}
                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-900"
                  >
                    {[25, 50, 100, 200].map((size) => (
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
