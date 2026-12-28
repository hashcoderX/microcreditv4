'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import axios from 'axios';
import { getApiBaseUrl } from '@/lib/api';
import { addSoftwareCreditFooter } from '@/lib/softwareCredit';
import { localDateString } from '@/lib/localDate';
import { Fragment, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ChartCard, RankBars, SplitBar, TYPE_COLORS, money } from '@/app/components/charts/SnapshotCharts';

/**
 * Finance / Leasing Active Member report.
 * Numbers come from the server (/finances/reports/active-members, FinanceController::activeMembersReport):
 * one row per ACTIVE finance; this page groups them by customer (a member = customer with an active finance).
 * Still owed = balance_amount, arrears = stored finance arrears (same as the PAR report).
 */

type FinanceRow = {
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
  start_date: string | null;
  end_date: string | null;
  financed_amount: number;
  installment: number;
  contract: number;
  paid: number;
  still_owed: number;
  arrears: number;
  next_due: string | null;
  last_paid: string | null;
};

type ReportResponse = { as_of: string; rows: FinanceRow[] };

type Member = {
  customerId: number;
  code: string;
  name: string;
  nic: string;
  phone: string;
  branch: string;
  officers: string[];
  finances: FinanceRow[];
  financed: number;
  contract: number;
  paid: number;
  stillOwed: number;
  arrears: number;
  nextDue: string | null;
  lastPaid: string | null;
};

type PayState = 'all' | 'up_to_date' | 'in_arrears';

const API_BASE = getApiBaseUrl();
const TYPE_LABELS: Record<string, string> = { leasing: 'Leasing', speed_draft: 'Speed Draft' };
const STATE_COLORS = { up_to_date: '#10b981', in_arrears: '#f59e0b' } as const;

const formatDate = (value: string | null) => {
  if (!value) return '-';
  const parsed = new Date(`${value.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat('en-LK', { year: 'numeric', month: 'short', day: '2-digit' }).format(parsed);
};
const minDate = (a: string | null, b: string | null) => (!a ? b : !b ? a : a < b ? a : b);
const maxDate = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b);
const noopSubscribe = () => () => {};

export default function FinanceLeasingActiveMembersReportPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const branchId = Number(searchParams.get('branch_id') || 0) || undefined;
  const token = useSyncExternalStore(noopSubscribe, () => localStorage.getItem('token') || '', () => '');

  const [reload, setReload] = useState(0);
  const requestKey = `${branchId ?? ''}|${reload}`;
  const [result, setResult] = useState<{ key: string; data: ReportResponse | null; error: string } | null>(null);

  const [typeFilter, setTypeFilter] = useState('all');
  const [productFilter, setProductFilter] = useState('all');
  const [officerFilter, setOfficerFilter] = useState('all');
  const [stateFilter, setStateFilter] = useState<PayState>('all');
  const [keyword, setKeyword] = useState('');
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(25);

  useEffect(() => {
    if (!localStorage.getItem('token')) router.push('/');
  }, [router]);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    axios
      .get(`${API_BASE}/finances/reports/active-members`, {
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
            : 'Could not load the report. Please try again.';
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
  const officerOptions = useMemo(
    () => Array.from(new Set(rows.map((row) => row.officer).filter(Boolean))).sort((a, b) => a.localeCompare(b)),
    [rows]
  );

  // Finances matching type / product / officer; members are built from these.
  const financeRows = useMemo(
    () =>
      rows.filter((row) => {
        if (typeFilter !== 'all' && row.type !== typeFilter) return false;
        if (productFilter !== 'all' && row.product !== productFilter) return false;
        if (officerFilter !== 'all' && row.officer !== officerFilter) return false;
        return true;
      }),
    [rows, typeFilter, productFilter, officerFilter]
  );

  const members = useMemo<Member[]>(() => {
    const map = new Map<number, Member>();
    financeRows.forEach((row) => {
      const member =
        map.get(row.customer_id) ||
        ({
          customerId: row.customer_id,
          code: row.customer_code,
          name: row.customer_name,
          nic: row.nic,
          phone: row.phone,
          branch: row.branch,
          officers: [],
          finances: [],
          financed: 0,
          contract: 0,
          paid: 0,
          stillOwed: 0,
          arrears: 0,
          nextDue: null,
          lastPaid: null,
        } as Member);
      member.finances.push(row);
      if (row.officer && !member.officers.includes(row.officer)) member.officers.push(row.officer);
      member.financed += row.financed_amount;
      member.contract += row.contract;
      member.paid += row.paid;
      member.stillOwed += row.still_owed;
      member.arrears += row.arrears;
      member.nextDue = minDate(member.nextDue, row.next_due);
      member.lastPaid = maxDate(member.lastPaid, row.last_paid);
      map.set(row.customer_id, member);
    });
    return Array.from(map.values());
  }, [financeRows]);

  const summary = useMemo(() => {
    const inArrears = members.filter((member) => member.arrears > 0.01);
    const typeOwed = (type: 'leasing' | 'speed_draft') => {
      const list = financeRows.filter((row) => row.type === type);
      return { owed: list.reduce((acc, row) => acc + row.still_owed, 0), count: list.length, members: new Set(list.map((row) => row.customer_id)).size };
    };
    return {
      members: members.length,
      finances: financeRows.length,
      financed: members.reduce((acc, m) => acc + m.financed, 0),
      contract: members.reduce((acc, m) => acc + m.contract, 0),
      paid: members.reduce((acc, m) => acc + m.paid, 0),
      stillOwed: members.reduce((acc, m) => acc + m.stillOwed, 0),
      arrears: members.reduce((acc, m) => acc + m.arrears, 0),
      inArrears: inArrears.length,
      inArrearsOwed: inArrears.reduce((acc, m) => acc + m.stillOwed, 0),
      upToDate: members.length - inArrears.length,
      upToDateOwed: members.reduce((acc, m) => acc + m.stillOwed, 0) - inArrears.reduce((acc, m) => acc + m.stillOwed, 0),
      leasing: typeOwed('leasing'),
      draft: typeOwed('speed_draft'),
    };
  }, [members, financeRows]);

  const productOwed = useMemo(() => {
    const map = new Map<string, { amount: number; count: number }>();
    financeRows.forEach((row) => {
      const key = row.product || 'No product';
      const entry = map.get(key) || { amount: 0, count: 0 };
      entry.amount += row.still_owed;
      entry.count += 1;
      map.set(key, entry);
    });
    return Array.from(map.entries())
      .map(([key, value]) => ({ key, ...value }))
      .sort((a, b) => b.amount - a.amount);
  }, [financeRows]);

  const listMembers = useMemo(() => {
    const term = keyword.trim().toLowerCase();
    return members
      .filter((member) => {
        if (stateFilter === 'in_arrears' && member.arrears <= 0.01) return false;
        if (stateFilter === 'up_to_date' && member.arrears > 0.01) return false;
        if (term) {
          const haystack = `${member.code} ${member.name} ${member.nic} ${member.phone} ${member.branch} ${member.officers.join(' ')} ${member.finances
            .map((row) => `${row.id} ${row.vehicle_no} ${row.product}`)
            .join(' ')}`.toLowerCase();
          if (!haystack.includes(term)) return false;
        }
        return true;
      })
      .sort((a, b) => b.stillOwed - a.stillOwed);
  }, [members, stateFilter, keyword]);

  const totalPages = Math.max(1, Math.ceil(listMembers.length / rowsPerPage));
  const page = Math.min(currentPage, totalPages);
  const pageMembers = listMembers.slice((page - 1) * rowsPerPage, page * rowsPerPage);
  const resetPage = () => setCurrentPage(1);
  const toggle = (customerId: number) =>
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(customerId)) next.delete(customerId);
      else next.add(customerId);
      return next;
    });

  const filterText = () =>
    [
      `Type: ${typeFilter === 'all' ? 'All' : TYPE_LABELS[typeFilter] || typeFilter}`,
      `Product: ${productFilter === 'all' ? 'All' : productFilter}`,
      `Officer: ${officerFilter === 'all' ? 'All' : officerFilter}`,
      `Payment: ${stateFilter === 'all' ? 'All' : stateFilter === 'in_arrears' ? 'In arrears' : 'Up to date'}`,
    ].join(' | ');

  // Export: one line per finance (member columns repeated), so every finance is visible.
  const exportHead = [
    'Customer Code',
    'Customer',
    'NIC',
    'Phone',
    'Officer',
    'Finance #',
    'Type',
    'Product',
    'Vehicle',
    'Financed',
    'Contract',
    'Paid',
    'Still Owed',
    'Arrears',
    'Next Due',
    'Last Paid',
  ];
  const exportBody = () =>
    listMembers.flatMap((member) =>
      member.finances.map((row) => [
        member.code,
        member.name,
        member.nic,
        member.phone,
        row.officer || '-',
        row.id,
        TYPE_LABELS[row.type] || row.type,
        row.product || '-',
        row.vehicle_no || '-',
        money(row.financed_amount),
        money(row.contract),
        money(row.paid),
        money(row.still_owed),
        money(row.arrears),
        formatDate(row.next_due),
        formatDate(row.last_paid),
      ])
    );

  const handleDownloadCsv = () => {
    const escapeCsv = (value: string | number) => {
      const text = String(value ?? '');
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const summaryLines = [
      ['Finance / Leasing Active Member report', `As of ${asOf}`],
      [filterText()],
      ['Active members', summary.members, 'Active finances', summary.finances, 'In arrears', summary.inArrears],
      ['Still owed', money(summary.stillOwed), 'Arrears', money(summary.arrears)],
      [],
    ];
    const csv = [...summaryLines, exportHead, ...exportBody()].map((line) => line.map(escapeCsv).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `finance-active-members-${asOf || localDateString()}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const handleDownloadPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    doc.setFontSize(16);
    doc.text('Finance / Leasing Active Member Report', 40, 40);
    doc.setFontSize(9);
    doc.text(`As of ${asOf} | ${filterText()}`, 40, 56);
    doc.setFontSize(10);
    doc.text(
      `Members: ${summary.members}   Finances: ${summary.finances}   In arrears: ${summary.inArrears}   Still owed: LKR ${money(summary.stillOwed)}   Arrears: LKR ${money(summary.arrears)}`,
      40,
      74
    );

    autoTable(doc, {
      startY: 86,
      head: [exportHead],
      body: exportBody(),
      styles: { fontSize: 6.5, cellPadding: 2.5 },
      headStyles: { fillColor: [8, 145, 178], textColor: [255, 255, 255] },
      alternateRowStyles: { fillColor: [236, 254, 255] },
      margin: { left: 20, right: 20 },
      theme: 'striped',
    });

    addSoftwareCreditFooter(doc);
    doc.save(`finance-active-members-${asOf || localDateString()}.pdf`);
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
              <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Finance / Leasing Reports</span>
              <h1 className="text-slate-900 mt-3 text-xl font-semibold">Active Member Report</h1>
              <p className="text-sm text-slate-600 mt-1">
                Customers with at least one active finance, as of {formatDate(asOf)}. Still owed = contract balance after payments; a member is
                &quot;in arrears&quot; when any of their finances has arrears.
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
                setStateFilter('all');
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
              { label: 'Active members', value: String(summary.members), tone: 'text-slate-900' },
              { label: 'Active finances', value: String(summary.finances), tone: 'text-slate-900' },
              { label: 'Contract total', value: `LKR ${money(summary.contract)}`, tone: 'text-slate-900' },
              { label: 'Paid', value: `LKR ${money(summary.paid)}`, tone: 'text-emerald-700' },
              { label: 'Still owed', value: `LKR ${money(summary.stillOwed)}`, tone: 'text-cyan-800' },
              { label: 'Arrears', value: `LKR ${money(summary.arrears)}`, tone: 'text-amber-700' },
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
            <ChartCard title="Members: up to date vs in arrears" note="Still owed by each group · member count after the name.">
              <SplitBar
                parts={[
                  { label: 'Up to date', value: summary.upToDateOwed, color: STATE_COLORS.up_to_date, extra: `${summary.upToDate} members` },
                  { label: 'In arrears', value: summary.inArrearsOwed, color: STATE_COLORS.in_arrears, extra: `${summary.inArrears} members` },
                ]}
              />
            </ChartCard>
            <ChartCard title="Leasing vs Speed Draft" note="Still owed by type · finances after the name.">
              <SplitBar
                parts={[
                  { label: 'Leasing', value: summary.leasing.owed, color: TYPE_COLORS.leasing, extra: `${summary.leasing.count} finances` },
                  { label: 'Speed Draft', value: summary.draft.owed, color: TYPE_COLORS.speed_draft, extra: `${summary.draft.count} finances` },
                ]}
              />
            </ChartCard>
            <ChartCard title="Still owed by product" note="Count of finances after the amount.">
              <RankBars rows={productOwed} countLabel="finances" emptyText="No active finances." />
            </ChartCard>
          </div>
        </div>

        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-4 md:p-5">
          <div className="flex items-end justify-between gap-3 flex-wrap">
            <h2 className="text-lg font-bold text-slate-900">Members</h2>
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
                <label className={labelClass}>Payment</label>
                <select
                  value={stateFilter}
                  onChange={(e) => {
                    setStateFilter(e.target.value as PayState);
                    resetPage();
                  }}
                  className={`block ${selectClass}`}
                >
                  <option value="all">All members</option>
                  <option value="up_to_date">Up to date</option>
                  <option value="in_arrears">In arrears</option>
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

          {listMembers.length === 0 ? (
            <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-8 text-sm text-slate-700 text-center">
              No members found for the selected filters.
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="min-w-full text-sm text-left text-black bg-white">
                  <thead className="bg-slate-50 text-slate-700">
                    <tr>
                      <th className="px-3 py-2 font-semibold">No</th>
                      <th className="px-3 py-2 font-semibold">Customer</th>
                      <th className="px-3 py-2 font-semibold">NIC</th>
                      <th className="px-3 py-2 font-semibold">Phone</th>
                      <th className="px-3 py-2 font-semibold">Officer</th>
                      <th className="px-3 py-2 font-semibold text-right">Finances</th>
                      <th className="px-3 py-2 font-semibold text-right">Financed</th>
                      <th className="px-3 py-2 font-semibold text-right">Contract</th>
                      <th className="px-3 py-2 font-semibold text-right">Paid</th>
                      <th className="px-3 py-2 font-semibold text-right">Still Owed</th>
                      <th className="px-3 py-2 font-semibold text-right">Arrears</th>
                      <th className="px-3 py-2 font-semibold">Next Due</th>
                      <th className="px-3 py-2 font-semibold">Last Paid</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageMembers.map((member, index) => {
                      const open = expanded.has(member.customerId);
                      return (
                        <Fragment key={member.customerId}>
                          <tr onClick={() => toggle(member.customerId)} className="border-b border-slate-100 cursor-pointer hover:bg-slate-50">
                            <td className="px-3 py-2">{(page - 1) * rowsPerPage + index + 1}</td>
                            <td className="px-3 py-2">
                              <div className="font-semibold">
                                <span className="mr-1 text-slate-400" aria-hidden="true">
                                  {open ? '▾' : '▸'}
                                </span>
                                {member.name || '-'}
                              </div>
                              <div className="text-xs text-slate-500">{member.code}</div>
                            </td>
                            <td className="px-3 py-2">{member.nic || '-'}</td>
                            <td className="px-3 py-2">{member.phone || '-'}</td>
                            <td className="px-3 py-2">{member.officers.join(', ') || '-'}</td>
                            <td className="px-3 py-2 text-right">{member.finances.length}</td>
                            <td className="px-3 py-2 text-right">{money(member.financed)}</td>
                            <td className="px-3 py-2 text-right">{money(member.contract)}</td>
                            <td className="px-3 py-2 text-right">{money(member.paid)}</td>
                            <td className="px-3 py-2 text-right font-semibold">{money(member.stillOwed)}</td>
                            <td className="px-3 py-2 text-right">
                              {member.arrears > 0.01 ? (
                                <span className="font-semibold text-amber-700">{money(member.arrears)}</span>
                              ) : (
                                <span className="text-emerald-700">Up to date</span>
                              )}
                            </td>
                            <td className="px-3 py-2">{formatDate(member.nextDue)}</td>
                            <td className="px-3 py-2">{formatDate(member.lastPaid)}</td>
                          </tr>
                          {open && (
                            <tr className="border-b border-slate-100 bg-slate-50/70">
                              <td />
                              <td colSpan={12} className="px-3 py-2">
                                <table className="min-w-full text-xs text-left">
                                  <thead className="text-slate-500">
                                    <tr>
                                      <th className="px-2 py-1 font-semibold">Finance #</th>
                                      <th className="px-2 py-1 font-semibold">Type / Product</th>
                                      <th className="px-2 py-1 font-semibold">Vehicle</th>
                                      <th className="px-2 py-1 font-semibold">Started</th>
                                      <th className="px-2 py-1 font-semibold">Ends</th>
                                      <th className="px-2 py-1 font-semibold text-right">Installment</th>
                                      <th className="px-2 py-1 font-semibold text-right">Contract</th>
                                      <th className="px-2 py-1 font-semibold text-right">Paid</th>
                                      <th className="px-2 py-1 font-semibold text-right">Still Owed</th>
                                      <th className="px-2 py-1 font-semibold text-right">Arrears</th>
                                      <th className="px-2 py-1 font-semibold">Next Due</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {member.finances.map((row) => (
                                      <tr key={row.id} className="border-t border-slate-200">
                                        <td className="px-2 py-1 font-semibold">#{row.id}</td>
                                        <td className="px-2 py-1">
                                          <span className="mr-1 inline-block h-2 w-2 rounded-sm" style={{ backgroundColor: TYPE_COLORS[row.type] }} aria-hidden="true" />
                                          {TYPE_LABELS[row.type] || row.type} · {row.product || '-'}
                                        </td>
                                        <td className="px-2 py-1">{row.vehicle_no || '-'}</td>
                                        <td className="px-2 py-1">{formatDate(row.start_date)}</td>
                                        <td className="px-2 py-1">{formatDate(row.end_date)}</td>
                                        <td className="px-2 py-1 text-right">
                                          {money(row.installment)}
                                          {row.frequency ? <span className="text-slate-500"> / {row.frequency}</span> : null}
                                        </td>
                                        <td className="px-2 py-1 text-right">{money(row.contract)}</td>
                                        <td className="px-2 py-1 text-right">{money(row.paid)}</td>
                                        <td className="px-2 py-1 text-right">{money(row.still_owed)}</td>
                                        <td className="px-2 py-1 text-right">{money(row.arrears)}</td>
                                        <td className="px-2 py-1">{formatDate(row.next_due)}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between gap-3 flex-wrap">
                <p className="text-xs text-slate-600">
                  Showing {(page - 1) * rowsPerPage + 1}-{Math.min(page * rowsPerPage, listMembers.length)} of {listMembers.length} members · Page {page} of{' '}
                  {totalPages} · Click a member to see each finance.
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
