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
 * Finance / Leasing Portfolio at Risk (PAR) report.
 * Numbers come from the server (/finances/reports/par, FinanceController::parReport):
 * active finances only, late = stored arrears > 0, days late from the oldest unpaid contract installment,
 * capital owed = same figure as the Finance Summary snapshot "asset value".
 * PAR % = capital owed on late finances / all capital owed.
 */

type BucketKey = 'current' | 'd1_30' | 'd31_90' | 'd90_plus';

type ParRow = {
  id: number;
  customer_code: string;
  customer_name: string;
  phone: string;
  branch: string;
  type: 'leasing' | 'speed_draft';
  product: string;
  vehicle_no: string;
  frequency: string;
  financed_amount: number;
  installment: number;
  paid: number;
  still_owed: number;
  capital_owed: number;
  arrears: number;
  installments_late: number;
  oldest_unpaid_date: string | null;
  days_late: number;
  days_estimated: boolean;
  bucket: BucketKey;
  due_date: string | null;
  last_paid: string | null;
};

type ReportResponse = { as_of: string; rows: ParRow[] };

const API_BASE = getApiBaseUrl();
const TYPE_LABELS: Record<string, string> = { leasing: 'Leasing', speed_draft: 'Speed Draft' };

const BUCKETS: Array<{ key: BucketKey; label: string; color: string; badge: string }> = [
  { key: 'current', label: 'Current (no arrears)', color: '#10b981', badge: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  { key: 'd1_30', label: '1 - 30 days late', color: '#f59e0b', badge: 'border-amber-200 bg-amber-50 text-amber-800' },
  { key: 'd31_90', label: '31 - 90 days late', color: '#f97316', badge: 'border-orange-200 bg-orange-50 text-orange-800' },
  { key: 'd90_plus', label: 'Over 90 days late', color: '#dc2626', badge: 'border-red-200 bg-red-50 text-red-800' },
];
const bucketInfo = (key: BucketKey) => BUCKETS.find((bucket) => bucket.key === key) || BUCKETS[0];
const LATE_KEYS: BucketKey[] = ['d1_30', 'd31_90', 'd90_plus'];

const percent = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);
const formatDate = (value: string | null) => {
  if (!value) return '-';
  const parsed = new Date(`${value.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat('en-LK', { year: 'numeric', month: 'short', day: '2-digit' }).format(parsed);
};
const noopSubscribe = () => () => {};

export default function FinanceLeasingParReportPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const branchId = Number(searchParams.get('branch_id') || 0) || undefined;
  const token = useSyncExternalStore(noopSubscribe, () => localStorage.getItem('token') || '', () => '');

  const [reload, setReload] = useState(0);
  const requestKey = `${branchId ?? ''}|${reload}`;
  const [result, setResult] = useState<{ key: string; data: ReportResponse | null; error: string } | null>(null);

  const [typeFilter, setTypeFilter] = useState('all');
  const [productFilter, setProductFilter] = useState('all');
  const [bucketFilter, setBucketFilter] = useState<'all' | 'late' | BucketKey>('late');
  const [keyword, setKeyword] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(25);

  useEffect(() => {
    if (!localStorage.getItem('token')) router.push('/');
  }, [router]);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    axios
      .get(`${API_BASE}/finances/reports/par`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        params: { branch_id: branchId },
        signal: controller.signal,
      })
      .then((res) => setResult({ key: requestKey, data: res.data as ReportResponse, error: '' }))
      .catch((error: unknown) => {
        if (axios.isCancel(error)) return;
        const message =
          axios.isAxiosError(error) && typeof error.response?.data?.message === 'string'
            ? error.response.data.message
            : 'Could not load the PAR report. Please try again.';
        setResult({ key: requestKey, data: null, error: message });
      });
    return () => controller.abort();
  }, [token, branchId, requestKey]);

  const loading = !result || result.key !== requestKey;
  const data = loading ? null : result?.data ?? null;
  const error = loading ? '' : result?.error ?? '';
  const asOf = data?.as_of || '';
  const rows = useMemo(() => data?.rows ?? [], [data]);

  const productOptions = useMemo(
    () =>
      Array.from(new Set(rows.filter((row) => typeFilter === 'all' || row.type === typeFilter).map((row) => row.product).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b)
      ),
    [rows, typeFilter]
  );

  // Portfolio = finances matching type / product (bucket + search only narrow the list below).
  const portfolio = useMemo(
    () =>
      rows.filter((row) => {
        if (typeFilter !== 'all' && row.type !== typeFilter) return false;
        if (productFilter !== 'all' && row.product !== productFilter) return false;
        return true;
      }),
    [rows, typeFilter, productFilter]
  );

  const summary = useMemo(() => {
    const totalCapital = portfolio.reduce((acc, row) => acc + row.capital_owed, 0);
    const buckets = BUCKETS.map((bucket) => {
      const inBucket = portfolio.filter((row) => row.bucket === bucket.key);
      const capital = inBucket.reduce((acc, row) => acc + row.capital_owed, 0);
      return {
        ...bucket,
        count: inBucket.length,
        capital,
        stillOwed: inBucket.reduce((acc, row) => acc + row.still_owed, 0),
        arrears: inBucket.reduce((acc, row) => acc + row.arrears, 0),
        share: percent(capital, totalCapital),
      };
    });
    const capitalOf = (keys: BucketKey[]) => buckets.filter((bucket) => keys.includes(bucket.key)).reduce((acc, bucket) => acc + bucket.capital, 0);
    const atRisk = capitalOf(LATE_KEYS);
    const byType = (['leasing', 'speed_draft'] as const).map((type) => {
      const list = portfolio.filter((row) => row.type === type);
      const capital = list.reduce((acc, row) => acc + row.capital_owed, 0);
      const late = list.filter((row) => row.bucket !== 'current');
      const lateCapital = late.reduce((acc, row) => acc + row.capital_owed, 0);
      return { type, count: list.length, lateCount: late.length, capital, lateCapital, par: percent(lateCapital, capital) };
    });
    return {
      loans: portfolio.length,
      lateLoans: portfolio.filter((row) => row.bucket !== 'current').length,
      totalCapital,
      stillOwed: portfolio.reduce((acc, row) => acc + row.still_owed, 0),
      arrears: portfolio.reduce((acc, row) => acc + row.arrears, 0),
      capitalAtRisk: atRisk,
      par1: percent(atRisk, totalCapital),
      par30: percent(capitalOf(['d31_90', 'd90_plus']), totalCapital),
      par90: percent(capitalOf(['d90_plus']), totalCapital),
      buckets,
      byType,
    };
  }, [portfolio]);

  // Products ranked by capital at risk (late finances only).
  const productRisk = useMemo(() => {
    const map = new Map<string, { amount: number; count: number }>();
    portfolio
      .filter((row) => row.bucket !== 'current')
      .forEach((row) => {
        const key = row.product || 'No product';
        const entry = map.get(key) || { amount: 0, count: 0 };
        entry.amount += row.capital_owed;
        entry.count += 1;
        map.set(key, entry);
      });
    return Array.from(map.entries())
      .map(([key, value]) => ({ key, ...value }))
      .sort((a, b) => b.amount - a.amount);
  }, [portfolio]);

  const listRows = useMemo(() => {
    const term = keyword.trim().toLowerCase();
    return portfolio
      .filter((row) => {
        if (bucketFilter === 'late' && row.bucket === 'current') return false;
        if (bucketFilter !== 'all' && bucketFilter !== 'late' && row.bucket !== bucketFilter) return false;
        if (term) {
          const haystack = `${row.id} ${row.customer_code} ${row.customer_name} ${row.phone} ${row.vehicle_no} ${row.product} ${row.branch}`.toLowerCase();
          if (!haystack.includes(term)) return false;
        }
        return true;
      })
      .sort((a, b) => b.days_late - a.days_late || b.arrears - a.arrears);
  }, [portfolio, bucketFilter, keyword]);

  const totalPages = Math.max(1, Math.ceil(listRows.length / rowsPerPage));
  const page = Math.min(currentPage, totalPages);
  const pageRows = listRows.slice((page - 1) * rowsPerPage, page * rowsPerPage);

  const filterText = () =>
    [
      `Type: ${typeFilter === 'all' ? 'All' : TYPE_LABELS[typeFilter] || typeFilter}`,
      `Product: ${productFilter === 'all' ? 'All' : productFilter}`,
      `List: ${bucketFilter === 'all' ? 'All finances' : bucketFilter === 'late' ? 'Late finances' : bucketInfo(bucketFilter).label}`,
    ].join(' | ');

  const exportHead = [
    'Finance #',
    'Customer',
    'Type',
    'Product',
    'Vehicle',
    'Capital Owed',
    'Still Owed',
    'Arrears',
    'Inst. Late',
    'Oldest Unpaid',
    'Days Late',
    'Bucket',
  ];
  const exportBody = () =>
    listRows.map((row) => [
      row.id,
      `${row.customer_name} (${row.customer_code})`,
      TYPE_LABELS[row.type] || row.type,
      row.product || '-',
      row.vehicle_no || '-',
      money(row.capital_owed),
      money(row.still_owed),
      money(row.arrears),
      row.installments_late,
      formatDate(row.oldest_unpaid_date),
      `${row.days_late}${row.days_estimated ? ' (est.)' : ''}`,
      bucketInfo(row.bucket).label,
    ]);

  const handleDownloadCsv = () => {
    const escapeCsv = (value: string | number) => {
      const text = String(value ?? '');
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const summaryLines = [
      ['Finance / Leasing Portfolio at Risk report', `As of ${asOf}`],
      [filterText()],
      ['PAR (1+ days)', `${summary.par1.toFixed(2)}%`, 'PAR 30', `${summary.par30.toFixed(2)}%`, 'PAR 90', `${summary.par90.toFixed(2)}%`],
      ['Capital owed', money(summary.totalCapital), 'Capital at risk', money(summary.capitalAtRisk)],
      [],
    ];
    const csv = [...summaryLines, exportHead, ...exportBody()].map((line) => line.map(escapeCsv).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `finance-par-report-${asOf || localDateString()}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const handleDownloadPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    doc.setFontSize(16);
    doc.text('Finance / Leasing Portfolio at Risk (PAR) Report', 40, 40);
    doc.setFontSize(9);
    doc.text(`As of ${asOf} | ${filterText()}`, 40, 56);

    autoTable(doc, {
      startY: 68,
      head: [['Bucket', 'Finances', 'Capital Owed', '% of Portfolio', 'Arrears']],
      body: [
        ...summary.buckets.map((bucket) => [bucket.label, bucket.count, money(bucket.capital), `${bucket.share.toFixed(2)}%`, money(bucket.arrears)]),
        ['Total', summary.loans, money(summary.totalCapital), summary.loans > 0 ? '100.00%' : '0.00%', money(summary.arrears)],
      ],
      styles: { fontSize: 8, cellPadding: 3 },
      headStyles: { fillColor: [217, 119, 6], textColor: [255, 255, 255] },
      margin: { left: 40, right: 40 },
      tableWidth: 460,
    });

    const afterSummary = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 140;
    doc.setFontSize(10);
    doc.text(
      `PAR 1+: ${summary.par1.toFixed(2)}%   PAR 30: ${summary.par30.toFixed(2)}%   PAR 90: ${summary.par90.toFixed(2)}%   Capital at risk: LKR ${money(summary.capitalAtRisk)}`,
      40,
      afterSummary + 18
    );

    autoTable(doc, {
      startY: afterSummary + 30,
      head: [exportHead],
      body: exportBody(),
      styles: { fontSize: 7, cellPadding: 3 },
      headStyles: { fillColor: [217, 119, 6], textColor: [255, 255, 255] },
      alternateRowStyles: { fillColor: [255, 247, 237] },
      margin: { left: 24, right: 24 },
      theme: 'striped',
    });

    addSoftwareCreditFooter(doc);
    doc.save(`finance-par-report-${asOf || localDateString()}.pdf`);
  };

  if (!token || loading) {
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
              <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Finance / Leasing Reports</span>
              <h1 className="text-slate-900 mt-3 text-xl font-semibold">Portfolio at Risk (PAR) Report</h1>
              <p className="text-sm text-slate-600 mt-1">
                Active finances only, as of {formatDate(asOf)}. A finance is late when it has arrears; days late are counted from the
                oldest unpaid installment. PAR % = capital still owed on late finances ÷ all capital still owed.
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
            <button
              type="button"
              onClick={() => {
                setTypeFilter('all');
                setProductFilter('all');
                setBucketFilter('late');
                setKeyword('');
                resetPage();
              }}
              className="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold"
            >
              Reset
            </button>
          </div>

          <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-3">
            {[
              { label: 'Active finances / late', value: `${summary.loans} / ${summary.lateLoans}`, tone: 'text-slate-900' },
              { label: 'Capital still owed', value: `LKR ${money(summary.totalCapital)}`, tone: 'text-slate-900' },
              { label: 'Capital at risk', value: `LKR ${money(summary.capitalAtRisk)}`, tone: 'text-rose-700' },
              { label: 'PAR 1+ days', value: `${summary.par1.toFixed(2)}%`, tone: 'text-amber-700' },
              { label: 'PAR 30+ days', value: `${summary.par30.toFixed(2)}%`, tone: 'text-orange-700' },
              { label: 'PAR 90+ days', value: `${summary.par90.toFixed(2)}%`, tone: 'text-red-700' },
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
          <div className="mt-4 grid grid-cols-1 lg:grid-cols-3 gap-4">
            <ChartCard title="Capital owed by days late" note="Share of all capital still owed.">
              <SplitBar
                parts={summary.buckets.map((bucket) => ({
                  label: bucket.label,
                  value: bucket.capital,
                  color: bucket.color,
                  extra: `${bucket.count}`,
                }))}
              />
            </ChartCard>
            <ChartCard title="Leasing vs Speed Draft" note="PAR 1+ per type (capital on late finances ÷ capital owed).">
              <ul className="space-y-4">
                {summary.byType.map((item) => (
                  <li key={item.type}>
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="flex items-center gap-2 text-slate-700">
                        <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: TYPE_COLORS[item.type] }} aria-hidden="true" />
                        {TYPE_LABELS[item.type]}
                        <span className="text-xs text-slate-500">
                          {item.lateCount} late of {item.count}
                        </span>
                      </span>
                      <span className="font-semibold tabular-nums text-slate-900">{item.par.toFixed(2)}%</span>
                    </div>
                    <div className="mt-1 h-2.5 w-full rounded-r bg-slate-100" title={`${TYPE_LABELS[item.type]}: PAR ${item.par.toFixed(2)}%`}>
                      <div className="h-full rounded-r-[4px]" style={{ width: `${Math.min(item.par, 100)}%`, backgroundColor: TYPE_COLORS[item.type] }} />
                    </div>
                    <p className="mt-1 text-xs tabular-nums text-slate-500">
                      At risk {money(item.lateCapital)} of {money(item.capital)}
                    </p>
                  </li>
                ))}
              </ul>
            </ChartCard>
            <ChartCard title="Capital at risk by product" note="Late finances only · count after the amount.">
              <RankBars rows={productRisk} countLabel="finances" emptyText="No late finances." />
            </ChartCard>
          </div>

          <div className="mt-5 overflow-x-auto">
            <table className="min-w-full text-sm text-left text-black">
              <thead className="text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2 font-semibold">Bucket</th>
                  <th className="px-3 py-2 font-semibold text-right">Finances</th>
                  <th className="px-3 py-2 font-semibold text-right">Capital owed</th>
                  <th className="px-3 py-2 font-semibold text-right">% of portfolio</th>
                  <th className="px-3 py-2 font-semibold text-right">Customer still owes</th>
                  <th className="px-3 py-2 font-semibold text-right">Arrears</th>
                </tr>
              </thead>
              <tbody>
                {summary.buckets.map((bucket) => (
                  <tr
                    key={bucket.key}
                    onClick={() => {
                      setBucketFilter(bucket.key);
                      resetPage();
                    }}
                    className="border-b border-slate-100 cursor-pointer hover:bg-slate-50"
                  >
                    <td className="px-3 py-2">
                      <span className="inline-flex items-center gap-2 font-semibold">
                        <span className="inline-block h-3 w-3 rounded-full" style={{ backgroundColor: bucket.color }} />
                        {bucket.label}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">{bucket.count}</td>
                    <td className="px-3 py-2 text-right">{money(bucket.capital)}</td>
                    <td className="px-3 py-2 text-right font-semibold">{bucket.share.toFixed(2)}%</td>
                    <td className="px-3 py-2 text-right">{money(bucket.stillOwed)}</td>
                    <td className="px-3 py-2 text-right">{money(bucket.arrears)}</td>
                  </tr>
                ))}
                <tr className="font-bold">
                  <td className="px-3 py-2">Total</td>
                  <td className="px-3 py-2 text-right">{summary.loans}</td>
                  <td className="px-3 py-2 text-right">{money(summary.totalCapital)}</td>
                  <td className="px-3 py-2 text-right">{summary.loans > 0 ? '100.00%' : '0.00%'}</td>
                  <td className="px-3 py-2 text-right">{money(summary.stillOwed)}</td>
                  <td className="px-3 py-2 text-right">{money(summary.arrears)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-4 md:p-5">
          <div className="flex items-end justify-between gap-3 flex-wrap">
            <h2 className="text-lg font-bold text-slate-900">Finances</h2>
            <div className="flex items-end gap-2 flex-wrap">
              <input
                value={keyword}
                onChange={(e) => {
                  setKeyword(e.target.value);
                  resetPage();
                }}
                placeholder="Search customer, vehicle, product..."
                className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-black placeholder:text-slate-500"
              />
              <div>
                <label className={labelClass}>Show</label>
                <select
                  value={bucketFilter}
                  onChange={(e) => {
                    setBucketFilter(e.target.value as 'all' | 'late' | BucketKey);
                    resetPage();
                  }}
                  className={`block ${selectClass}`}
                >
                  <option value="late">Late finances only</option>
                  <option value="all">All active finances</option>
                  {BUCKETS.map((bucket) => (
                    <option key={bucket.key} value={bucket.key}>
                      {bucket.label}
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
            <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-8 text-sm text-slate-700 text-center">
              No finances found for the selected filters.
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
                      <th className="px-3 py-2 font-semibold">Type / Product</th>
                      <th className="px-3 py-2 font-semibold">Vehicle</th>
                      <th className="px-3 py-2 font-semibold text-right">Installment</th>
                      <th className="px-3 py-2 font-semibold text-right">Capital Owed</th>
                      <th className="px-3 py-2 font-semibold text-right">Still Owed</th>
                      <th className="px-3 py-2 font-semibold text-right">Arrears</th>
                      <th className="px-3 py-2 font-semibold text-right">Inst. Late</th>
                      <th className="px-3 py-2 font-semibold">Oldest Unpaid</th>
                      <th className="px-3 py-2 font-semibold text-right">Days Late</th>
                      <th className="px-3 py-2 font-semibold">Last Paid</th>
                      <th className="px-3 py-2 font-semibold">Bucket</th>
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
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-1.5">
                            <span className="inline-block h-2 w-2 rounded-sm" style={{ backgroundColor: TYPE_COLORS[row.type] }} aria-hidden="true" />
                            {TYPE_LABELS[row.type] || row.type}
                          </div>
                          <div className="text-xs text-slate-500">{row.product || '-'}</div>
                        </td>
                        <td className="px-3 py-2">{row.vehicle_no || '-'}</td>
                        <td className="px-3 py-2 text-right">{money(row.installment)}</td>
                        <td className="px-3 py-2 text-right">{money(row.capital_owed)}</td>
                        <td className="px-3 py-2 text-right">{money(row.still_owed)}</td>
                        <td className="px-3 py-2 text-right font-semibold">{money(row.arrears)}</td>
                        <td className="px-3 py-2 text-right">{row.installments_late}</td>
                        <td className="px-3 py-2">{formatDate(row.oldest_unpaid_date)}</td>
                        <td className="px-3 py-2 text-right font-semibold">
                          {row.days_late}
                          {row.days_estimated && (
                            <span className="ml-1 text-xs font-normal text-slate-500" title="Estimated from the number of late installments: the schedule does not fit the arrears.">
                              (est.)
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2">{formatDate(row.last_paid)}</td>
                        <td className="px-3 py-2">
                          <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold ${bucketInfo(row.bucket).badge}`}>
                            {bucketInfo(row.bucket).label}
                          </span>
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
