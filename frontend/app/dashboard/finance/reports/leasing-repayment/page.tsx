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
 * Finance / Leasing Repayment report.
 * Numbers come from the server (/finances/reports/repayment, FinanceController::repaymentReport):
 * should have paid by today = paid + arrears (stored arrears, same as PAR / Not Paid),
 * on-time % = paid / should have paid, contract progress % = paid / contract.
 * Rating: Excellent = no arrears, Good = on-time 90%+, Watch = 70-90%, Critical = under 70%.
 */

type Rating = 'excellent' | 'good' | 'watch' | 'critical';

type RepaymentRow = {
  id: number;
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
  start_date: string | null;
  end_date: string | null;
  financed_amount: number;
  installment: number;
  frequency: string;
  contract: number;
  paid: number;
  still_owed: number;
  arrears: number;
  should_have_paid: number;
  on_time_pct: number;
  progress_pct: number;
  rating: Rating;
  days_late: number;
  days_estimated: boolean;
  oldest_unpaid_date: string | null;
  next_due: string | null;
  last_paid: string | null;
  month_paid: number;
  month_payments: number;
};

type ReportResponse = { as_of: string; month: string; status: string; rows: RepaymentRow[] };

const API_BASE = getApiBaseUrl();
const TYPE_LABELS: Record<string, string> = { leasing: 'Leasing', speed_draft: 'Speed Draft' };
const RATINGS: Array<{ key: Rating; label: string; rule: string; color: string; badge: string }> = [
  { key: 'excellent', label: 'Excellent', rule: 'no arrears', color: '#10b981', badge: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  { key: 'good', label: 'Good', rule: 'on-time 90%+', color: '#0ea5e9', badge: 'border-sky-200 bg-sky-50 text-sky-800' },
  { key: 'watch', label: 'Watch', rule: 'on-time 70% - 90%', color: '#f59e0b', badge: 'border-amber-200 bg-amber-50 text-amber-800' },
  { key: 'critical', label: 'Critical', rule: 'on-time under 70%', color: '#dc2626', badge: 'border-red-200 bg-red-50 text-red-800' },
];
const ratingInfo = (key: Rating) => RATINGS.find((rating) => rating.key === key) || RATINGS[0];
const percent = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);

const formatDate = (value: string | null) => {
  if (!value) return '-';
  const parsed = new Date(`${value.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat('en-LK', { year: 'numeric', month: 'short', day: '2-digit' }).format(parsed);
};
const formatMonth = (value: string) => {
  const parsed = new Date(`${value}-01T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? value : new Intl.DateTimeFormat('en-LK', { month: 'long', year: 'numeric' }).format(parsed);
};
const noopSubscribe = () => () => {};

export default function FinanceLeasingRepaymentReportPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const branchId = Number(searchParams.get('branch_id') || 0) || undefined;
  const token = useSyncExternalStore(noopSubscribe, () => localStorage.getItem('token') || '', () => '');

  const [month, setMonth] = useState(() => localDateString().slice(0, 7));
  const [status, setStatus] = useState('active');
  const [reload, setReload] = useState(0);
  const requestKey = `${branchId ?? ''}|${month}|${status}|${reload}`;
  const [result, setResult] = useState<{ key: string; data: ReportResponse | null; error: string } | null>(null);

  const [typeFilter, setTypeFilter] = useState('all');
  const [productFilter, setProductFilter] = useState('all');
  const [officerFilter, setOfficerFilter] = useState('all');
  const [ratingFilter, setRatingFilter] = useState<'all' | Rating>('all');
  const [keyword, setKeyword] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(25);

  useEffect(() => {
    if (!localStorage.getItem('token')) router.push('/');
  }, [router]);

  useEffect(() => {
    if (!token || !month) return;
    const controller = new AbortController();
    axios
      .get(`${API_BASE}/finances/reports/repayment`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        params: { branch_id: branchId, month, status },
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
  }, [token, branchId, month, status, requestKey]);

  const loading = !result || result.key !== requestKey;
  const data = loading ? null : result?.data ?? null;
  const error = loading ? '' : result?.error ?? '';
  const asOf = data?.as_of || '';
  const rows = useMemo(() => data?.rows ?? [], [data]);
  const monthLabel = formatMonth(data?.month || month);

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

  // Portfolio = rows matching type / product / officer (rating + search only narrow the list).
  const portfolio = useMemo(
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
    const sum = (list: RepaymentRow[], key: 'paid' | 'arrears' | 'should_have_paid' | 'contract' | 'still_owed' | 'month_paid' | 'month_payments') =>
      list.reduce((acc, row) => acc + row[key], 0);
    const ratings = RATINGS.map((rating) => {
      const list = portfolio.filter((row) => row.rating === rating.key);
      return { ...rating, count: list.length, stillOwed: sum(list, 'still_owed'), arrears: sum(list, 'arrears') };
    });
    const byType = (['leasing', 'speed_draft'] as const).map((type) => {
      const list = portfolio.filter((row) => row.type === type);
      const paid = sum(list, 'paid');
      const should = sum(list, 'should_have_paid');
      return { type, count: list.length, paid, should, onTime: should > 0 ? percent(paid, should) : 100 };
    });
    const paid = sum(portfolio, 'paid');
    const should = sum(portfolio, 'should_have_paid');
    return {
      finances: portfolio.length,
      paid,
      should,
      arrears: sum(portfolio, 'arrears'),
      contract: sum(portfolio, 'contract'),
      stillOwed: sum(portfolio, 'still_owed'),
      onTime: should > 0 ? percent(paid, should) : 100,
      progress: percent(paid, sum(portfolio, 'contract')),
      monthPaid: sum(portfolio, 'month_paid'),
      monthPayments: sum(portfolio, 'month_payments'),
      monthPayers: portfolio.filter((row) => row.month_payments > 0).length,
      ratings,
      byType,
    };
  }, [portfolio]);

  const officerMonth = useMemo(() => {
    const map = new Map<string, { amount: number; count: number }>();
    portfolio
      .filter((row) => row.month_paid > 0)
      .forEach((row) => {
        const key = row.officer || 'Unassigned';
        const entry = map.get(key) || { amount: 0, count: 0 };
        entry.amount += row.month_paid;
        entry.count += row.month_payments;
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
        if (ratingFilter !== 'all' && row.rating !== ratingFilter) return false;
        if (term) {
          const haystack = `${row.id} ${row.customer_code} ${row.customer_name} ${row.nic} ${row.phone} ${row.vehicle_no} ${row.product} ${row.officer}`.toLowerCase();
          if (!haystack.includes(term)) return false;
        }
        return true;
      })
      .sort((a, b) => a.on_time_pct - b.on_time_pct || b.arrears - a.arrears);
  }, [portfolio, ratingFilter, keyword]);

  const totalPages = Math.max(1, Math.ceil(listRows.length / rowsPerPage));
  const page = Math.min(currentPage, totalPages);
  const pageRows = listRows.slice((page - 1) * rowsPerPage, page * rowsPerPage);
  const resetPage = () => setCurrentPage(1);

  const filterText = () =>
    [
      `Month: ${monthLabel}`,
      `Status: ${status === 'all' ? 'Active + settled' : status}`,
      `Type: ${typeFilter === 'all' ? 'All' : TYPE_LABELS[typeFilter] || typeFilter}`,
      `Product: ${productFilter === 'all' ? 'All' : productFilter}`,
      `Officer: ${officerFilter === 'all' ? 'All' : officerFilter}`,
      `Rating: ${ratingFilter === 'all' ? 'All' : ratingInfo(ratingFilter).label}`,
    ].join(' | ');

  const exportHead = [
    'Finance #',
    'Customer',
    'Officer',
    'Type',
    'Product',
    'Vehicle',
    'Contract',
    'Paid',
    'Arrears',
    'On-time %',
    'Progress %',
    'Days Late',
    `Paid in ${monthLabel}`,
    'Last Paid',
    'Next Due',
    'Rating',
  ];
  const exportBody = () =>
    listRows.map((row) => [
      row.id,
      `${row.customer_name} (${row.customer_code})`,
      row.officer || '-',
      TYPE_LABELS[row.type] || row.type,
      row.product || '-',
      row.vehicle_no || '-',
      money(row.contract),
      money(row.paid),
      money(row.arrears),
      `${row.on_time_pct.toFixed(2)}%`,
      `${row.progress_pct.toFixed(2)}%`,
      `${row.days_late}${row.days_estimated ? ' (est.)' : ''}`,
      money(row.month_paid),
      formatDate(row.last_paid),
      formatDate(row.next_due),
      ratingInfo(row.rating).label,
    ]);
  const fileName = `finance-repayment-${data?.month || month}`;

  const handleDownloadCsv = () => {
    const escapeCsv = (value: string | number) => {
      const text = String(value ?? '');
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const summaryLines = [
      ['Finance / Leasing Repayment report', `As of ${asOf}`],
      [filterText()],
      ['Should have paid', money(summary.should), 'Paid', money(summary.paid), 'On-time', `${summary.onTime.toFixed(2)}%`, 'Arrears', money(summary.arrears)],
      [`Paid in ${monthLabel}`, money(summary.monthPaid), 'Payments', summary.monthPayments],
      [],
    ];
    const csv = [...summaryLines, exportHead, ...exportBody()].map((line) => line.map(escapeCsv).join(',')).join('\n');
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
    doc.text('Finance / Leasing Repayment Report', 40, 40);
    doc.setFontSize(9);
    doc.text(`As of ${asOf} | ${filterText()}`, 40, 56);

    autoTable(doc, {
      startY: 68,
      head: [['Rating', 'Rule', 'Finances', 'Still Owed', 'Arrears']],
      body: summary.ratings.map((rating) => [rating.label, rating.rule, rating.count, money(rating.stillOwed), money(rating.arrears)]),
      styles: { fontSize: 8, cellPadding: 3 },
      headStyles: { fillColor: [79, 70, 229], textColor: [255, 255, 255] },
      margin: { left: 40, right: 40 },
      tableWidth: 460,
    });
    const afterSummary = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 140;
    doc.setFontSize(10);
    doc.text(
      `Should have paid: LKR ${money(summary.should)}   Paid: LKR ${money(summary.paid)}   On-time: ${summary.onTime.toFixed(2)}%   Paid in ${monthLabel}: LKR ${money(summary.monthPaid)}`,
      40,
      afterSummary + 18
    );
    autoTable(doc, {
      startY: afterSummary + 30,
      head: [exportHead],
      body: exportBody(),
      styles: { fontSize: 6.5, cellPadding: 2.5 },
      headStyles: { fillColor: [79, 70, 229], textColor: [255, 255, 255] },
      alternateRowStyles: { fillColor: [238, 242, 255] },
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
  const thisMonth = localDateString().slice(0, 7);

  return (
    <div className="min-h-screen bg-slate-50 p-6">
      <div className="max-w-none mx-auto space-y-6">
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-6 md:p-7">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div>
              <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Finance / Leasing Reports</span>
              <h1 className="text-slate-900 mt-3 text-xl font-semibold">Repayment Report</h1>
              <p className="text-sm text-slate-600 mt-1">
                As of {formatDate(asOf)}. Should have paid = paid + arrears. On-time % = paid ÷ should have paid. Progress % = paid ÷ contract.
                The month columns show payments in {monthLabel}.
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
              <label className={labelClass}>Month</label>
              <input
                type="month"
                value={month}
                max={thisMonth}
                onChange={(e) => {
                  if (!e.target.value) return;
                  setMonth(e.target.value);
                  resetPage();
                }}
                className={`block ${selectClass}`}
              />
            </div>
            <div>
              <label className={labelClass}>Finances</label>
              <select
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  resetPage();
                }}
                className={`block ${selectClass}`}
              >
                <option value="active">Active</option>
                <option value="settled">Settled</option>
                <option value="all">Active + settled</option>
              </select>
            </div>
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
                setMonth(thisMonth);
                setStatus('active');
                setTypeFilter('all');
                setProductFilter('all');
                setOfficerFilter('all');
                setRatingFilter('all');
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
              { label: 'Finances', value: String(summary.finances), tone: 'text-slate-900' },
              { label: 'Should have paid', value: `LKR ${money(summary.should)}`, tone: 'text-slate-900' },
              { label: 'Paid so far', value: `LKR ${money(summary.paid)}`, tone: 'text-emerald-700' },
              { label: 'On-time repayment', value: `${summary.onTime.toFixed(2)}%`, tone: 'text-indigo-700' },
              { label: 'Arrears', value: `LKR ${money(summary.arrears)}`, tone: 'text-amber-700' },
              {
                label: `Paid in ${monthLabel}`,
                value: `LKR ${money(summary.monthPaid)}`,
                note: `${summary.monthPayments} payments · ${summary.monthPayers} finances`,
                tone: 'text-cyan-800',
              },
            ].map((card) => (
              <div key={card.label} className="rounded-lg bg-white border border-slate-200 shadow-sm p-4 min-w-0">
                <p className="text-xs uppercase tracking-wide text-slate-500">{card.label}</p>
                <p className={`text-base font-bold mt-1 break-words ${card.tone}`}>{card.value}</p>
                {'note' in card && card.note ? <p className="text-xs text-slate-500 mt-0.5">{card.note}</p> : null}
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-4 md:p-5">
          <h2 className="text-lg font-bold text-slate-900">Summary</h2>
          <div className="mt-4 grid grid-cols-1 lg:grid-cols-3 gap-4">
            <ChartCard title="Still owed by rating" note="Finance count after the name.">
              <SplitBar
                parts={summary.ratings.map((rating) => ({
                  label: rating.label,
                  value: rating.stillOwed,
                  color: rating.color,
                  extra: `${rating.count}`,
                }))}
              />
            </ChartCard>
            <ChartCard title="On-time repayment by type" note="Paid ÷ should have paid.">
              <ul className="space-y-4">
                {summary.byType.map((item) => (
                  <li key={item.type}>
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="flex items-center gap-2 text-slate-700">
                        <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: TYPE_COLORS[item.type] }} aria-hidden="true" />
                        {TYPE_LABELS[item.type]}
                        <span className="text-xs text-slate-500">{item.count} finances</span>
                      </span>
                      <span className="font-semibold tabular-nums text-slate-900">{item.onTime.toFixed(2)}%</span>
                    </div>
                    <div className="mt-1 h-2.5 w-full rounded-r bg-slate-100" title={`${TYPE_LABELS[item.type]}: ${item.onTime.toFixed(2)}%`}>
                      <div className="h-full rounded-r-[4px]" style={{ width: `${Math.min(item.onTime, 100)}%`, backgroundColor: TYPE_COLORS[item.type] }} />
                    </div>
                    <p className="mt-1 text-xs tabular-nums text-slate-500">
                      Paid {money(item.paid)} of {money(item.should)}
                    </p>
                  </li>
                ))}
              </ul>
            </ChartCard>
            <ChartCard title={`Paid in ${monthLabel} by officer`} note="Count of payments after the amount.">
              <RankBars rows={officerMonth} countLabel="payments" emptyText="No payments in this month." />
            </ChartCard>
          </div>

          <div className="mt-5 overflow-x-auto">
            <table className="min-w-full text-sm text-left text-black">
              <thead className="text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2 font-semibold">Rating</th>
                  <th className="px-3 py-2 font-semibold">Rule</th>
                  <th className="px-3 py-2 font-semibold text-right">Finances</th>
                  <th className="px-3 py-2 font-semibold text-right">Still owed</th>
                  <th className="px-3 py-2 font-semibold text-right">Arrears</th>
                </tr>
              </thead>
              <tbody>
                {summary.ratings.map((rating) => (
                  <tr
                    key={rating.key}
                    onClick={() => {
                      setRatingFilter(rating.key);
                      resetPage();
                    }}
                    className="border-b border-slate-100 cursor-pointer hover:bg-slate-50"
                  >
                    <td className="px-3 py-2">
                      <span className="inline-flex items-center gap-2 font-semibold">
                        <span className="inline-block h-3 w-3 rounded-full" style={{ backgroundColor: rating.color }} />
                        {rating.label}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-slate-600">{rating.rule}</td>
                    <td className="px-3 py-2 text-right">{rating.count}</td>
                    <td className="px-3 py-2 text-right">{money(rating.stillOwed)}</td>
                    <td className="px-3 py-2 text-right">{money(rating.arrears)}</td>
                  </tr>
                ))}
                <tr className="font-bold">
                  <td className="px-3 py-2" colSpan={2}>
                    Total
                  </td>
                  <td className="px-3 py-2 text-right">{summary.finances}</td>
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
                placeholder="Search name, NIC, vehicle..."
                className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-black placeholder:text-slate-500"
              />
              <div>
                <label className={labelClass}>Rating</label>
                <select
                  value={ratingFilter}
                  onChange={(e) => {
                    setRatingFilter(e.target.value as 'all' | Rating);
                    resetPage();
                  }}
                  className={`block ${selectClass}`}
                >
                  <option value="all">All ratings</option>
                  {RATINGS.map((rating) => (
                    <option key={rating.key} value={rating.key}>
                      {rating.label}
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
                      <th className="px-3 py-2 font-semibold text-right">Arrears</th>
                      <th className="px-3 py-2 font-semibold text-right">On-time</th>
                      <th className="px-3 py-2 font-semibold text-right">Progress</th>
                      <th className="px-3 py-2 font-semibold text-right">Days Late</th>
                      <th className="px-3 py-2 font-semibold text-right whitespace-nowrap">Paid in {monthLabel}</th>
                      <th className="px-3 py-2 font-semibold">Last Paid</th>
                      <th className="px-3 py-2 font-semibold">Next Due</th>
                      <th className="px-3 py-2 font-semibold">Rating</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((row, index) => (
                      <tr key={row.id} className="border-b border-slate-100 last:border-b-0 hover:bg-slate-50">
                        <td className="px-3 py-2">{(page - 1) * rowsPerPage + index + 1}</td>
                        <td className="px-3 py-2 font-semibold">
                          #{row.id}
                          {row.status !== 'active' ? <div className="text-xs font-normal capitalize text-slate-500">{row.status}</div> : null}
                        </td>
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
                        <td className="px-3 py-2 text-right">{row.arrears > 0.01 ? <span className="font-semibold text-amber-700">{money(row.arrears)}</span> : '0.00'}</td>
                        <td className="px-3 py-2 text-right font-semibold">{row.on_time_pct.toFixed(2)}%</td>
                        <td className="px-3 py-2 text-right">
                          <div>{row.progress_pct.toFixed(1)}%</div>
                          <div className="mt-1 h-1.5 w-16 ml-auto rounded-r bg-slate-100" aria-hidden="true">
                            <div className="h-full rounded-r-[4px] bg-indigo-500" style={{ width: `${Math.min(row.progress_pct, 100)}%` }} />
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right">
                          {row.days_late}
                          {row.days_estimated && (
                            <span className="ml-1 text-xs text-slate-500" title="Estimated from the number of late installments: the schedule does not fit the arrears.">
                              (est.)
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {row.month_paid > 0 ? (
                            <>
                              <div className="font-semibold text-emerald-700">{money(row.month_paid)}</div>
                              <div className="text-xs text-slate-500">
                                {row.month_payments} payment{row.month_payments === 1 ? '' : 's'}
                              </div>
                            </>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                        <td className="px-3 py-2">{formatDate(row.last_paid)}</td>
                        <td className="px-3 py-2">{formatDate(row.next_due)}</td>
                        <td className="px-3 py-2">
                          <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold ${ratingInfo(row.rating).badge}`}>
                            {ratingInfo(row.rating).label}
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
                  {totalPages} · Lowest on-time % first.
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
