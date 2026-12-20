'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import axios from 'axios';
import { getApiBaseUrl } from '@/lib/api';
import { addSoftwareCreditFooter } from '@/lib/softwareCredit';
import { localDateString } from '@/lib/localDate';
import { useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

/**
 * Portfolio at Risk (PAR) report.
 * Numbers come from the server (/microfinance/collections/par-report):
 * active (approved) loans only, days late from the oldest unpaid installment,
 * PAR % = capital still owed on late loans / all capital still owed.
 */

type BucketKey = 'current' | 'd1_30' | 'd31_90' | 'd90_plus';

type ParRow = {
  id: number;
  loan_code: string;
  customer_no: string;
  customer_name: string;
  field_officer: string;
  branch: string;
  loan_scope: string;
  product_id: number | null;
  product: string;
  refund_option: string;
  loan_amount: number;
  refundable: number;
  installment: number;
  paid: number;
  still_owed: number;
  capital_owed: number;
  arrears: number;
  paid_ahead: number;
  installments_late: number;
  oldest_unpaid_date: string | null;
  days_late: number;
  days_estimated: boolean;
  bucket: BucketKey;
  last_paid: string | null;
};

const API_BASE = getApiBaseUrl();

const BUCKETS: Array<{ key: BucketKey; label: string; color: string; badge: string }> = [
  { key: 'current', label: 'Current (no arrears)', color: '#10b981', badge: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  { key: 'd1_30', label: '1 - 30 days late', color: '#f59e0b', badge: 'border-amber-200 bg-amber-50 text-amber-800' },
  { key: 'd31_90', label: '31 - 90 days late', color: '#f97316', badge: 'border-orange-200 bg-orange-50 text-orange-800' },
  { key: 'd90_plus', label: 'Over 90 days late', color: '#dc2626', badge: 'border-red-200 bg-red-50 text-red-800' },
];
const bucketInfo = (key: BucketKey) => BUCKETS.find((bucket) => bucket.key === key) || BUCKETS[0];

const LOAN_SCOPE_LABELS: Record<string, string> = {
  center_loan: 'Center',
  route_loan: 'Route',
  direct_loan: 'Direct',
};
const NO_PRODUCT_KEY = '__none__';

const money = (value: number) =>
  Number(value || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const percent = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);

const formatDate = (value: string | null) => {
  if (!value) return '-';
  const parsed = new Date(`${value}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat('en-LK', { year: 'numeric', month: 'short', day: '2-digit' }).format(parsed);
};

export default function ParReportPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const branchId = Number(searchParams.get('branch_id') || 0) || undefined;

  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [asOf, setAsOf] = useState('');
  const [rows, setRows] = useState<ParRow[]>([]);

  const [officerFilter, setOfficerFilter] = useState('all');
  const [scopeFilter, setScopeFilter] = useState('all');
  const [productFilter, setProductFilter] = useState('all');
  const [bucketFilter, setBucketFilter] = useState<'all' | 'late' | BucketKey>('late');
  const [keyword, setKeyword] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(25);

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
      return;
    }
    setToken(storedToken);
  }, [router]);

  useEffect(() => {
    if (!token) return;
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const res = await axios.get(`${API_BASE}/microfinance/collections/par-report`, {
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
          params: { branch_id: branchId },
        });
        setRows(Array.isArray(res.data?.rows) ? res.data.rows : []);
        setAsOf(String(res.data?.as_of || ''));
      } catch {
        setRows([]);
        setError('Could not load the PAR report. Please try again.');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [token, branchId]);

  const officerOptions = useMemo(
    () => Array.from(new Set(rows.map((row) => row.field_officer))).sort((a, b) => a.localeCompare(b)),
    [rows]
  );
  const productOptions = useMemo(() => {
    const map = new Map<string, string>();
    rows.forEach((row) => {
      const key = row.product_id ? String(row.product_id) : NO_PRODUCT_KEY;
      map.set(key, row.product_id ? row.product || `Product #${row.product_id}` : 'No product');
    });
    return Array.from(map.entries())
      .map(([key, name]) => ({ key, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [rows]);

  // Portfolio = loans matching officer / type / product (bucket + search only narrow the list below).
  const portfolio = useMemo(
    () =>
      rows.filter((row) => {
        if (officerFilter !== 'all' && row.field_officer !== officerFilter) return false;
        if (scopeFilter !== 'all' && row.loan_scope !== scopeFilter) return false;
        if (productFilter !== 'all' && (row.product_id ? String(row.product_id) : NO_PRODUCT_KEY) !== productFilter) return false;
        return true;
      }),
    [rows, officerFilter, scopeFilter, productFilter]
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
    const capitalOf = (keys: BucketKey[]) =>
      buckets.filter((bucket) => keys.includes(bucket.key)).reduce((acc, bucket) => acc + bucket.capital, 0);
    const late = capitalOf(['d1_30', 'd31_90', 'd90_plus']);
    return {
      loans: portfolio.length,
      lateLoans: portfolio.filter((row) => row.bucket !== 'current').length,
      totalCapital,
      stillOwed: portfolio.reduce((acc, row) => acc + row.still_owed, 0),
      arrears: portfolio.reduce((acc, row) => acc + row.arrears, 0),
      capitalAtRisk: late,
      par1: percent(late, totalCapital),
      par30: percent(capitalOf(['d31_90', 'd90_plus']), totalCapital),
      par90: percent(capitalOf(['d90_plus']), totalCapital),
      buckets,
    };
  }, [portfolio]);

  const pieGradient = useMemo(() => {
    if (summary.totalCapital <= 0) return '#e2e8f0';
    let cursor = 0;
    const parts = summary.buckets.map((bucket) => {
      const start = cursor;
      cursor += bucket.share;
      return `${bucket.color} ${start}% ${cursor}%`;
    });
    return `conic-gradient(${parts.join(', ')})`;
  }, [summary]);

  const listRows = useMemo(() => {
    const term = keyword.trim().toLowerCase();
    return portfolio
      .filter((row) => {
        if (bucketFilter === 'late' && row.bucket === 'current') return false;
        if (bucketFilter !== 'all' && bucketFilter !== 'late' && row.bucket !== bucketFilter) return false;
        if (term) {
          const haystack = `${row.loan_code} ${row.customer_no} ${row.customer_name} ${row.field_officer} ${row.branch}`.toLowerCase();
          if (!haystack.includes(term)) return false;
        }
        return true;
      })
      .sort((a, b) => b.days_late - a.days_late || b.arrears - a.arrears);
  }, [portfolio, bucketFilter, keyword]);

  useEffect(() => {
    setCurrentPage(1);
  }, [officerFilter, scopeFilter, productFilter, bucketFilter, keyword, rowsPerPage]);

  const totalPages = Math.max(1, Math.ceil(listRows.length / rowsPerPage));
  const page = Math.min(currentPage, totalPages);
  const pageRows = listRows.slice((page - 1) * rowsPerPage, page * rowsPerPage);

  const filterText = () =>
    [
      `Officer: ${officerFilter === 'all' ? 'All' : officerFilter}`,
      `Loan type: ${scopeFilter === 'all' ? 'All' : LOAN_SCOPE_LABELS[scopeFilter] || scopeFilter}`,
      `Product: ${productFilter === 'all' ? 'All' : productOptions.find((option) => option.key === productFilter)?.name || productFilter}`,
      `List: ${bucketFilter === 'all' ? 'All loans' : bucketFilter === 'late' ? 'Late loans' : bucketInfo(bucketFilter).label}`,
    ].join(' | ');

  const exportBody = () =>
    listRows.map((row) => [
      row.loan_code,
      row.customer_name,
      row.field_officer,
      row.product || '-',
      money(row.capital_owed),
      money(row.still_owed),
      money(row.arrears),
      row.installments_late,
      formatDate(row.oldest_unpaid_date),
      `${row.days_late}${row.days_estimated ? ' (est.)' : ''}`,
      bucketInfo(row.bucket).label,
    ]);
  const exportHead = [
    'Loan Code',
    'Customer',
    'Field Officer',
    'Product',
    'Capital Owed',
    'Still Owed',
    'Arrears',
    'Inst. Late',
    'Oldest Unpaid',
    'Days Late',
    'Bucket',
  ];

  const handleDownloadCsv = () => {
    const escapeCsv = (value: string | number) => {
      const text = String(value ?? '');
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const summaryLines = [
      ['Portfolio at Risk report', `As of ${asOf}`],
      [filterText()],
      ['PAR (1+ days)', `${summary.par1.toFixed(2)}%`, 'PAR 30', `${summary.par30.toFixed(2)}%`, 'PAR 90', `${summary.par90.toFixed(2)}%`],
      ['Capital owed', money(summary.totalCapital), 'Capital at risk', money(summary.capitalAtRisk)],
      [],
    ];
    const csv = [...summaryLines, exportHead, ...exportBody()].map((line) => line.map(escapeCsv).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `par-report-${asOf || localDateString()}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const handleDownloadPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    doc.setFontSize(16);
    doc.text('Portfolio at Risk (PAR) Report', 40, 40);
    doc.setFontSize(9);
    doc.text(`As of ${asOf} | ${filterText()}`, 40, 56);

    autoTable(doc, {
      startY: 68,
      head: [['Bucket', 'Loans', 'Capital Owed', '% of Portfolio', 'Arrears']],
      body: [
        ...summary.buckets.map((bucket) => [bucket.label, bucket.count, money(bucket.capital), `${bucket.share.toFixed(2)}%`, money(bucket.arrears)]),
        ['Total', summary.loans, money(summary.totalCapital), '100.00%', money(summary.arrears)],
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
    doc.save(`par-report-${asOf || localDateString()}.pdf`);
  };

  if (!token || loading) {
    return <PageSkeleton />;
  }

  const selectClass = 'mt-1 px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-900';
  const labelClass = 'text-xs font-semibold text-slate-600 uppercase tracking-wide';

  return (
    <div className="min-h-screen bg-slate-50 p-6">
      <div className="max-w-none mx-auto space-y-6">
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-6 md:p-7">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div>
              <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Reports Desk</span>
              <h1 className="text-slate-900 mt-3 text-xl font-semibold">Portfolio at Risk (PAR) Report</h1>
              <p className="text-sm text-slate-600 mt-1">
                Active loans only, as of {formatDate(asOf)}. A loan is late when it has arrears; days late are counted from the
                oldest unpaid installment. PAR % = capital still owed on late loans ÷ all capital still owed.
              </p>
            </div>
            <button
              onClick={() => router.back()}
              className="px-4 py-2 rounded-lg bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold border border-slate-200 shadow-sm"
            >
              Back
            </button>
          </div>

          {error && <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}

          <div className="mt-5 flex items-end gap-3 flex-wrap">
            <div>
              <label className={labelClass}>Officer</label>
              <select value={officerFilter} onChange={(e) => setOfficerFilter(e.target.value)} className={`block ${selectClass}`}>
                <option value="all">All Officers</option>
                {officerOptions.map((officer) => (
                  <option key={officer} value={officer}>
                    {officer}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Loan Type</label>
              <select value={scopeFilter} onChange={(e) => setScopeFilter(e.target.value)} className={`block ${selectClass}`}>
                <option value="all">All Types</option>
                {Object.entries(LOAN_SCOPE_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Loan Product</label>
              <select value={productFilter} onChange={(e) => setProductFilter(e.target.value)} className={`block ${selectClass}`}>
                <option value="all">All Products</option>
                {productOptions.map((option) => (
                  <option key={option.key} value={option.key}>
                    {option.name}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => {
                setOfficerFilter('all');
                setScopeFilter('all');
                setProductFilter('all');
                setBucketFilter('late');
                setKeyword('');
              }}
              className="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold"
            >
              Reset
            </button>
          </div>

          <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-3">
            {[
              { label: 'Active loans / late', value: `${summary.loans} / ${summary.lateLoans}`, tone: 'text-slate-900' },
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
          <h2 className="text-lg font-bold text-slate-900">Portfolio by days late</h2>
          <div className="mt-4 flex gap-6 flex-wrap items-center">
            <div
              className="h-36 w-36 rounded-full border border-slate-200 shadow-inner shrink-0"
              style={{ background: pieGradient }}
              aria-label="Capital still owed by days late"
            />
            <div className="overflow-x-auto flex-1 min-w-[320px]">
              <table className="min-w-full text-sm text-left text-black">
                <thead className="text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Bucket</th>
                    <th className="px-3 py-2 font-semibold text-right">Loans</th>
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
                      onClick={() => setBucketFilter(bucket.key)}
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
        </div>

        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-4 md:p-5">
          <div className="flex items-end justify-between gap-3 flex-wrap">
            <h2 className="text-lg font-bold text-slate-900">Loans</h2>
            <div className="flex items-end gap-2 flex-wrap">
              <input
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="Search loan, customer, officer..."
                className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-black placeholder:text-slate-500"
              />
              <div>
                <label className={labelClass}>Show</label>
                <select
                  value={bucketFilter}
                  onChange={(e) => setBucketFilter(e.target.value as 'all' | 'late' | BucketKey)}
                  className={`block ${selectClass}`}
                >
                  <option value="late">Late loans only</option>
                  <option value="all">All active loans</option>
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
              No loans found for the selected filters.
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
                      <th className="px-3 py-2 font-semibold">Product</th>
                      <th className="px-3 py-2 font-semibold text-right">Capital Owed</th>
                      <th className="px-3 py-2 font-semibold text-right">Still Owed</th>
                      <th className="px-3 py-2 font-semibold text-right">Arrears</th>
                      <th className="px-3 py-2 font-semibold text-right">Inst. Late</th>
                      <th className="px-3 py-2 font-semibold">Oldest Unpaid</th>
                      <th className="px-3 py-2 font-semibold text-right">Days Late</th>
                      <th className="px-3 py-2 font-semibold">Bucket</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((row, index) => (
                      <tr key={row.id} className="border-b border-slate-100 last:border-b-0 hover:bg-slate-50">
                        <td className="px-3 py-2">{(page - 1) * rowsPerPage + index + 1}</td>
                        <td className="px-3 py-2 font-semibold">{row.loan_code}</td>
                        <td className="px-3 py-2">
                          <div>{row.customer_name || '-'}</div>
                          <div className="text-xs text-slate-500">{row.customer_no}</div>
                        </td>
                        <td className="px-3 py-2">{row.field_officer}</td>
                        <td className="px-3 py-2">{row.product || '-'}</td>
                        <td className="px-3 py-2 text-right">{money(row.capital_owed)}</td>
                        <td className="px-3 py-2 text-right">{money(row.still_owed)}</td>
                        <td className="px-3 py-2 text-right font-semibold">
                          {row.arrears > 0 ? money(row.arrears) : row.paid_ahead > 0 ? <span className="text-emerald-700">ahead {money(row.paid_ahead)}</span> : '0.00'}
                        </td>
                        <td className="px-3 py-2 text-right">{row.installments_late}</td>
                        <td className="px-3 py-2">{formatDate(row.oldest_unpaid_date)}</td>
                        <td className="px-3 py-2 text-right font-semibold">
                          {row.days_late}
                          {row.days_estimated && (
                            <span className="ml-1 text-xs font-normal text-slate-500" title="Estimated from the number of late installments: the loan end date does not fit the arrears.">
                              (est.)
                            </span>
                          )}
                        </td>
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
                  Showing {(page - 1) * rowsPerPage + 1}-{Math.min(page * rowsPerPage, listRows.length)} of {listRows.length} loans · Page {page} of {totalPages}
                </p>
                <div className="flex items-center gap-2">
                  <select
                    value={rowsPerPage}
                    onChange={(e) => setRowsPerPage(Number(e.target.value) || 25)}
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
