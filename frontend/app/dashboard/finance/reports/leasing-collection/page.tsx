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
import SummaryCharts, { type DayPoint } from './SummaryCharts';

/**
 * Finance / Leasing collection report.
 * Numbers come from the server (/finances/reports/collections, FinanceController::collectionReport):
 * every payment taken in the date range. Amount = cash received (payment - refund),
 * interest = interest paid, capital = capital paid. Early settlement deduction is shown separately (not cash).
 */

type CollectionRow = {
  id: number;
  bill_no: string;
  finance_id: number;
  payment_date: string;
  type: 'leasing' | 'speed_draft';
  product: string;
  vehicle_no: string;
  customer_code: string;
  customer_name: string;
  phone: string;
  branch: string;
  pay_type: string;
  reference: string;
  collector: string;
  amount: number;
  interest: number;
  capital: number;
  rebate: number;
  early_settlement: boolean;
  arrears_after: number;
  capital_after: number;
  finance_status: string;
};

type ReportResponse = {
  from: string;
  to: string;
  today: string;
  rows: CollectionRow[];
};

const API_BASE = getApiBaseUrl();
const TYPE_LABELS: Record<string, string> = { leasing: 'Leasing', speed_draft: 'Speed Draft' };

const money = (value: number) =>
  Number(value || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const formatDate = (value: string | null) => {
  if (!value) return '-';
  const parsed = new Date(`${value.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat('en-LK', { year: 'numeric', month: 'short', day: '2-digit' }).format(parsed);
};

const monthStart = () => `${localDateString().slice(0, 8)}01`;
const noopSubscribe = () => () => {};
const optionsOf = (rows: CollectionRow[], pick: (row: CollectionRow) => string) =>
  Array.from(new Set(rows.map(pick).filter((value) => value !== ''))).sort((a, b) => a.localeCompare(b));

type Group = { key: string; payments: number; amount: number; interest: number; capital: number };
const groupBy = (rows: CollectionRow[], pick: (row: CollectionRow) => string): Group[] => {
  const map = new Map<string, Group>();
  rows.forEach((row) => {
    const key = pick(row);
    const entry = map.get(key) || { key, payments: 0, amount: 0, interest: 0, capital: 0 };
    entry.payments += 1;
    entry.amount += row.amount;
    entry.interest += row.interest;
    entry.capital += row.capital;
    map.set(key, entry);
  });
  return Array.from(map.values());
};

export default function FinanceLeasingCollectionReportPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const branchId = Number(searchParams.get('branch_id') || 0) || undefined;
  const token = useSyncExternalStore(noopSubscribe, () => localStorage.getItem('token') || '', () => '');

  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(() => localDateString());
  const [reload, setReload] = useState(0);
  const requestKey = `${branchId ?? ''}|${from}|${to}|${reload}`;
  const [result, setResult] = useState<{ key: string; data: ReportResponse | null; error: string } | null>(null);

  const [typeFilter, setTypeFilter] = useState('all');
  const [collectorFilter, setCollectorFilter] = useState('all');
  const [payTypeFilter, setPayTypeFilter] = useState('all');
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
      .get(`${API_BASE}/finances/reports/collections`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        params: { branch_id: branchId, from, to },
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

  const collectorOptions = useMemo(() => optionsOf(rows, (row) => row.collector || 'Unknown'), [rows]);
  const payTypeOptions = useMemo(() => optionsOf(rows, (row) => row.pay_type), [rows]);

  const filtered = useMemo(() => {
    const term = keyword.trim().toLowerCase();
    return rows.filter((row) => {
      if (typeFilter !== 'all' && row.type !== typeFilter) return false;
      if (collectorFilter !== 'all' && (row.collector || 'Unknown') !== collectorFilter) return false;
      if (payTypeFilter !== 'all' && row.pay_type !== payTypeFilter) return false;
      if (term) {
        const haystack = `${row.bill_no} ${row.finance_id} ${row.customer_code} ${row.customer_name} ${row.phone} ${row.vehicle_no} ${row.product} ${row.reference} ${row.collector}`.toLowerCase();
        if (!haystack.includes(term)) return false;
      }
      return true;
    });
  }, [rows, typeFilter, collectorFilter, payTypeFilter, keyword]);

  const summary = useMemo(() => {
    const sum = (list: CollectionRow[], pick: (row: CollectionRow) => number) => list.reduce((acc, row) => acc + pick(row), 0);
    const leasing = filtered.filter((row) => row.type === 'leasing');
    const draft = filtered.filter((row) => row.type === 'speed_draft');
    return {
      payments: filtered.length,
      loans: new Set(filtered.map((row) => row.finance_id)).size,
      amount: sum(filtered, (row) => row.amount),
      interest: sum(filtered, (row) => row.interest),
      capital: sum(filtered, (row) => row.capital),
      rebate: sum(filtered, (row) => row.rebate),
      leasingAmount: sum(leasing, (row) => row.amount),
      leasingCount: leasing.length,
      draftAmount: sum(draft, (row) => row.amount),
      draftCount: draft.length,
    };
  }, [filtered]);

  const byDay = useMemo(() => groupBy(filtered, (row) => row.payment_date).sort((a, b) => a.key.localeCompare(b.key)), [filtered]);
  const byCollector = useMemo(() => groupBy(filtered, (row) => row.collector || 'Unknown').sort((a, b) => b.amount - a.amount), [filtered]);

  // Every day of the period (0 on days with no payment), so the time axis is true. Long periods: days with payments only.
  const chartDays = useMemo<DayPoint[]>(() => {
    const rangeFrom = data?.from || from;
    const rangeTo = data?.to || to;
    const byKey = new Map(byDay.map((day) => [day.key, day]));
    const start = new Date(`${rangeFrom}T00:00:00`);
    const end = new Date(`${rangeTo}T00:00:00`);
    const span = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
    if (Number.isNaN(span) || span <= 0 || span > 62) return byDay;
    const days: DayPoint[] = [];
    for (let i = 0; i < span; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      days.push(byKey.get(key) ?? { key, payments: 0, amount: 0, interest: 0, capital: 0 });
    }
    return days;
  }, [byDay, data, from, to]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / rowsPerPage));
  const page = Math.min(currentPage, totalPages);
  const pageRows = filtered.slice((page - 1) * rowsPerPage, page * rowsPerPage);
  const resetPage = () => setCurrentPage(1);
  const period = `${data?.from || from} to ${data?.to || to}`;

  const filterText = () =>
    [
      `Period: ${period}`,
      `Type: ${typeFilter === 'all' ? 'All' : TYPE_LABELS[typeFilter] || typeFilter}`,
      `Collector: ${collectorFilter === 'all' ? 'All' : collectorFilter}`,
      `Pay type: ${payTypeFilter === 'all' ? 'All' : payTypeFilter}`,
    ].join(' | ');

  const exportHead = ['No', 'Date', 'Bill No', 'Finance', 'Customer', 'Vehicle', 'Type', 'Pay Type', 'Collector', 'Amount', 'Interest', 'Capital', 'Settle Deduction'];
  const exportBody = () =>
    filtered.map((row, index) => [
      index + 1,
      row.payment_date,
      row.bill_no,
      `#${row.finance_id}`,
      `${row.customer_name}${row.customer_code ? ` (${row.customer_code})` : ''}`,
      row.vehicle_no || '-',
      TYPE_LABELS[row.type] || row.type,
      row.pay_type || '-',
      row.collector || '-',
      money(row.amount),
      money(row.interest),
      money(row.capital),
      row.rebate > 0 ? money(row.rebate) : '',
    ]);

  const handleDownloadCsv = () => {
    const escapeCsv = (value: string | number) => {
      const text = String(value ?? '');
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const lines = [
      ['Finance / Leasing Collection Report'],
      [filterText()],
      ['Payments', summary.payments, 'Amount', money(summary.amount), 'Interest', money(summary.interest), 'Capital', money(summary.capital)],
      [],
      exportHead,
      ...exportBody(),
      ['', '', '', '', '', '', '', '', 'Total', money(summary.amount), money(summary.interest), money(summary.capital), money(summary.rebate)],
    ];
    const csv = lines.map((line) => line.map(escapeCsv).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `finance-collection-${data?.from || from}-to-${data?.to || to}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const handleDownloadPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    doc.setFontSize(16);
    doc.text('Finance / Leasing Collection Report', 40, 40);
    doc.setFontSize(9);
    doc.text(filterText(), 40, 56, { maxWidth: 760 });
    doc.setFontSize(10);
    doc.text(
      `Payments: ${summary.payments}   Amount: LKR ${money(summary.amount)}   Interest: LKR ${money(summary.interest)}   Capital: LKR ${money(summary.capital)}`,
      40,
      76
    );
    autoTable(doc, {
      startY: 88,
      head: [exportHead],
      body: exportBody(),
      foot: [['', '', '', '', '', '', '', '', 'Total', money(summary.amount), money(summary.interest), money(summary.capital), money(summary.rebate)]],
      styles: { fontSize: 7, cellPadding: 3 },
      headStyles: { fillColor: [8, 145, 178], textColor: [255, 255, 255] },
      footStyles: { fillColor: [226, 232, 240], textColor: [15, 23, 42], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [240, 249, 255] },
      margin: { left: 24, right: 24 },
      theme: 'striped',
    });
    addSoftwareCreditFooter(doc);
    doc.save(`finance-collection-${data?.from || from}-to-${data?.to || to}.pdf`);
  };

  if (!token) {
    return <PageSkeleton />;
  }

  const selectClass = 'mt-1 px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-900';
  const labelClass = 'text-xs font-semibold text-slate-600 uppercase tracking-wide';
  const quickButton = 'px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold';

  const groupTable = (title: string, label: string, groups: Group[], format: (key: string) => string, onPick?: (key: string) => void) => (
    <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-4 md:p-5 min-w-0">
      <h2 className="text-lg font-bold text-slate-900">{title}</h2>
      <div className="mt-3 max-h-80 overflow-auto">
        <table className="min-w-full text-sm text-left text-black">
          <thead className="sticky top-0 bg-white text-slate-600 border-b border-slate-200">
            <tr>
              <th className="px-3 py-2 font-semibold">{label}</th>
              <th className="px-3 py-2 font-semibold text-right">Payments</th>
              <th className="px-3 py-2 font-semibold text-right">Amount</th>
              <th className="px-3 py-2 font-semibold text-right">Interest</th>
              <th className="px-3 py-2 font-semibold text-right">Capital</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((group) => (
              <tr
                key={group.key}
                onClick={onPick ? () => onPick(group.key) : undefined}
                className={`border-b border-slate-100 ${onPick ? 'cursor-pointer hover:bg-slate-50' : ''}`}
              >
                <td className="px-3 py-2 font-semibold">{format(group.key)}</td>
                <td className="px-3 py-2 text-right">{group.payments}</td>
                <td className="px-3 py-2 text-right font-semibold text-cyan-800">{money(group.amount)}</td>
                <td className="px-3 py-2 text-right text-indigo-700">{money(group.interest)}</td>
                <td className="px-3 py-2 text-right text-emerald-700">{money(group.capital)}</td>
              </tr>
            ))}
            <tr className="font-bold">
              <td className="px-3 py-2">Total</td>
              <td className="px-3 py-2 text-right">{summary.payments}</td>
              <td className="px-3 py-2 text-right">{money(summary.amount)}</td>
              <td className="px-3 py-2 text-right">{money(summary.interest)}</td>
              <td className="px-3 py-2 text-right">{money(summary.capital)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 p-6">
      <div className="max-w-none mx-auto space-y-6">
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-6 md:p-7">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div>
              <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Finance Reports</span>
              <h1 className="text-slate-900 mt-3 text-xl font-semibold">Finance / Leasing Collection Report</h1>
              <p className="text-sm text-slate-600 mt-1">
                Every payment taken from {formatDate(data?.from || from)} to {formatDate(data?.to || to)}. Amount = cash received;
                interest and capital are the parts of each payment. An early settlement deduction is not cash and is shown on its own.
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
            <button type="button" className={quickButton} onClick={() => { const today = localDateString(); setFrom(today); setTo(today); resetPage(); }}>
              Today
            </button>
            <button type="button" className={quickButton} onClick={() => { setFrom(monthStart()); setTo(localDateString()); resetPage(); }}>
              This month
            </button>
            <div>
              <label className={labelClass}>Type</label>
              <select value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); resetPage(); }} className={`block ${selectClass}`}>
                <option value="all">Leasing + Speed Draft</option>
                <option value="leasing">Leasing</option>
                <option value="speed_draft">Speed Draft</option>
              </select>
            </div>
            <div>
              <label className={labelClass}>Collector</label>
              <select value={collectorFilter} onChange={(e) => { setCollectorFilter(e.target.value); resetPage(); }} className={`block ${selectClass}`}>
                <option value="all">All Collectors</option>
                {collectorOptions.map((value) => (
                  <option key={value} value={value}>{value}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Pay Type</label>
              <select value={payTypeFilter} onChange={(e) => { setPayTypeFilter(e.target.value); resetPage(); }} className={`block ${selectClass}`}>
                <option value="all">All</option>
                {payTypeOptions.map((value) => (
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
                setFrom(monthStart());
                setTo(localDateString());
                setTypeFilter('all');
                setCollectorFilter('all');
                setPayTypeFilter('all');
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
                { label: 'Payments / loans', value: `${summary.payments} / ${summary.loans}`, tone: 'text-slate-900', note: '' },
                { label: 'Total collected', value: `LKR ${money(summary.amount)}`, tone: 'text-cyan-800', note: '' },
                { label: 'Interest (profit)', value: `LKR ${money(summary.interest)}`, tone: 'text-indigo-700', note: '' },
                { label: 'Capital', value: `LKR ${money(summary.capital)}`, tone: 'text-emerald-700', note: '' },
                { label: 'Leasing', value: `LKR ${money(summary.leasingAmount)}`, tone: 'text-slate-900', note: `${summary.leasingCount} payment(s)` },
                { label: 'Speed Draft', value: `LKR ${money(summary.draftAmount)}`, tone: 'text-slate-900', note: `${summary.draftCount} payment(s)` },
              ].map((card) => (
                <div key={card.label} className="rounded-lg bg-white border border-slate-200 shadow-sm p-4 min-w-0">
                  <p className="text-xs uppercase tracking-wide text-slate-500">{card.label}</p>
                  <p className={`text-base font-bold mt-1 break-words ${card.tone}`}>{card.value}</p>
                  {card.note ? <p className="mt-0.5 text-[11px] text-slate-500">{card.note}</p> : null}
                </div>
              ))}
            </div>
          )}
          {!loading && summary.rebate > 0 && (
            <p className="mt-3 text-xs text-amber-800">
              Early settlement deductions in this period: LKR {money(summary.rebate)} (interest given up, not cash).
            </p>
          )}
        </div>

        {!loading && (
          <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-4 md:p-5">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="text-lg font-bold text-slate-900">Summary</h2>
              <span className="rounded-full border border-cyan-200 bg-cyan-50 px-2.5 py-1 text-xs font-semibold text-cyan-700">Snapshot · {period}</span>
            </div>
            <SummaryCharts
              days={chartDays}
              collectors={byCollector}
              interest={summary.interest}
              capital={summary.capital}
              leasingAmount={summary.leasingAmount}
              leasingCount={summary.leasingCount}
              draftAmount={summary.draftAmount}
              draftCount={summary.draftCount}
              rebate={summary.rebate}
            />
          </div>
        )}

        {!loading && filtered.length > 0 && (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            {groupTable('By day', 'Date', byDay, (key) => formatDate(key))}
            {groupTable('By collector', 'Collector', byCollector, (key) => key, (key) => { setCollectorFilter(key); resetPage(); })}
          </div>
        )}

        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-4 md:p-5">
          <div className="flex items-end justify-between gap-3 flex-wrap">
            <h2 className="text-lg font-bold text-slate-900">Payments</h2>
            <div className="flex items-end gap-2 flex-wrap">
              <input
                value={keyword}
                onChange={(e) => { setKeyword(e.target.value); resetPage(); }}
                placeholder="Search bill, customer, vehicle, phone..."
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
              No payments found for the selected period and filters.
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="min-w-full text-sm text-left text-black bg-white">
                  <thead className="bg-slate-50 text-slate-700">
                    <tr>
                      <th className="px-3 py-2 font-semibold">No</th>
                      <th className="px-3 py-2 font-semibold">Date</th>
                      <th className="px-3 py-2 font-semibold">Bill No</th>
                      <th className="px-3 py-2 font-semibold">Customer</th>
                      <th className="px-3 py-2 font-semibold">Finance</th>
                      <th className="px-3 py-2 font-semibold">Pay Type</th>
                      <th className="px-3 py-2 font-semibold">Collector</th>
                      <th className="px-3 py-2 font-semibold text-right">Amount</th>
                      <th className="px-3 py-2 font-semibold text-right">Interest</th>
                      <th className="px-3 py-2 font-semibold text-right">Capital</th>
                      <th className="px-3 py-2 font-semibold text-right">Arrears After</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((row, index) => (
                      <tr key={row.id} className="border-b border-slate-100 last:border-b-0 hover:bg-slate-50">
                        <td className="px-3 py-2">{(page - 1) * rowsPerPage + index + 1}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{formatDate(row.payment_date)}</td>
                        <td className="px-3 py-2 font-semibold text-cyan-800 whitespace-nowrap">{row.bill_no}</td>
                        <td className="px-3 py-2">
                          <div>{row.customer_name || '-'}</div>
                          <div className="text-xs text-slate-500">
                            {row.customer_code}
                            {row.phone ? ` · ${row.phone}` : ''}
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          <div className="font-semibold">#{row.finance_id} · {TYPE_LABELS[row.type] || row.type}</div>
                          <div className="text-xs text-slate-500">{[row.product, row.vehicle_no].filter(Boolean).join(' · ') || '-'}</div>
                        </td>
                        <td className="px-3 py-2 capitalize">
                          {row.pay_type || '-'}
                          {row.reference ? <div className="text-xs normal-case text-slate-500">{row.reference}</div> : null}
                        </td>
                        <td className="px-3 py-2">{row.collector || '-'}</td>
                        <td className="px-3 py-2 text-right font-bold text-cyan-800">
                          {money(row.amount)}
                          {row.early_settlement ? (
                            <div className="text-[11px] font-medium text-amber-700">
                              Settled early{row.rebate > 0 ? ` · ${money(row.rebate)} deducted` : ''}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-3 py-2 text-right text-indigo-700">{money(row.interest)}</td>
                        <td className="px-3 py-2 text-right text-emerald-700">{money(row.capital)}</td>
                        <td className="px-3 py-2 text-right">{money(row.arrears_after)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 font-bold">
                    <tr>
                      <td className="px-3 py-2" colSpan={7}>Total ({filtered.length} payments)</td>
                      <td className="px-3 py-2 text-right">{money(summary.amount)}</td>
                      <td className="px-3 py-2 text-right">{money(summary.interest)}</td>
                      <td className="px-3 py-2 text-right">{money(summary.capital)}</td>
                      <td className="px-3 py-2"></td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              <div className="flex items-center justify-between gap-3 flex-wrap">
                <p className="text-xs text-slate-600">
                  Showing {(page - 1) * rowsPerPage + 1}-{Math.min(page * rowsPerPage, filtered.length)} of {filtered.length} payments · Page {page} of {totalPages}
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
      </div>
    </div>
  );
}
