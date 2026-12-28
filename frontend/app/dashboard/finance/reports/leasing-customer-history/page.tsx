'use client';

import PageSkeleton, { InlineSkeleton } from '@/app/components/PageSkeleton';
import FinancePaymentHistoryView from '@/app/components/finance/FinancePaymentHistoryView';
import axios from 'axios';
import { getApiBaseUrl } from '@/lib/api';
import { addSoftwareCreditFooter } from '@/lib/softwareCredit';
import { localDateString } from '@/lib/localDate';
import { buildFinancePaymentHistory, type FinanceHistoryRecord } from '@/lib/financePaymentHistory';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ChartCard, TimeColumns, TYPE_COLORS, money } from '@/app/components/charts/SnapshotCharts';

/**
 * Finance / Leasing Customer Payment History report.
 * Server: /finances/reports/customer-history (FinanceController::customerHistoryReport).
 * - Picker: every customer with a finance (rejected left out).
 * - One customer: their finances + every payment (Collection report rules: cash = amount - refund).
 * - Timeline per finance: GET /finances/{id}, built with the shared buildFinancePaymentHistory
 *   (same as the Collections "Payment History" pop-up).
 */

type CustomerRow = {
  customer_id: number;
  customer_code: string;
  customer_name: string;
  nic: string;
  phone: string;
  finances: number;
  active: number;
  vehicles: string[];
  paid: number;
  still_owed: number;
  arrears: number;
  payments: number;
  last_paid: string | null;
};

type FinanceRow = {
  id: number;
  customer_id: number;
  status: string;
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
  payments: number;
  first_paid: string | null;
  last_paid: string | null;
};

type PaymentRow = {
  id: number;
  bill_no: string;
  finance_id: number;
  payment_date: string;
  pay_type: string;
  reference: string;
  collector: string;
  amount: number;
  refund: number;
  interest: number;
  capital: number;
  rebate: number;
  arrears_after: number;
  early_settlement: boolean;
};

type CustomerDetail = {
  customer: { customer_id: number; customer_code: string; customer_name: string; nic: string; phone: string };
  from: string | null;
  to: string | null;
  finances: FinanceRow[];
  payments: PaymentRow[];
};

type TimelineRecord = FinanceHistoryRecord & { id: number; status?: string | null; vehicle_details?: { vehicle_no?: string | null } | null };

const API_BASE = getApiBaseUrl();
const TYPE_LABELS: Record<string, string> = { leasing: 'Leasing', speed_draft: 'Speed Draft' };
const STATUS_BADGE: Record<string, string> = {
  active: 'border-cyan-200 bg-cyan-50 text-cyan-800',
  settled: 'border-emerald-200 bg-emerald-50 text-emerald-800',
};

const formatDate = (value: string | null) => {
  if (!value) return '-';
  const parsed = new Date(`${value.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat('en-LK', { year: 'numeric', month: 'short', day: '2-digit' }).format(parsed);
};
const formatMonthKey = (key: string) => {
  const parsed = new Date(`${key}-01T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? key : new Intl.DateTimeFormat('en-LK', { month: 'short', year: '2-digit' }).format(parsed);
};
const noopSubscribe = () => () => {};
const errorText = (error: unknown, fallback: string) =>
  axios.isAxiosError(error) && typeof error.response?.data?.message === 'string' ? error.response.data.message : fallback;

export default function FinanceLeasingCustomerHistoryPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const branchId = Number(searchParams.get('branch_id') || 0) || undefined;
  const token = useSyncExternalStore(noopSubscribe, () => localStorage.getItem('token') || '', () => '');

  // Customer picker.
  const pickerKey = `${branchId ?? ''}`;
  const [picker, setPicker] = useState<{ key: string; customers: CustomerRow[]; error: string } | null>(null);
  const [keyword, setKeyword] = useState('');
  const [onlyActive, setOnlyActive] = useState(false);
  const [pickerPage, setPickerPage] = useState(1);

  // Selected customer.
  const [customerId, setCustomerId] = useState<number>(() => Number(searchParams.get('customer_id') || 0) || 0);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const detailKey = `${branchId ?? ''}|${customerId}|${from}|${to}`;
  const [detail, setDetail] = useState<{ key: string; data: CustomerDetail | null; error: string } | null>(null);
  const [financeFilter, setFinanceFilter] = useState('all');

  // Timeline (one finance).
  const [timeline, setTimeline] = useState<{ financeId: number; loading: boolean; error: string; record: TimelineRecord | null } | null>(null);

  useEffect(() => {
    if (!localStorage.getItem('token')) router.push('/');
  }, [router]);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    axios
      .get(`${API_BASE}/finances/reports/customer-history`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        params: { branch_id: branchId },
        signal: controller.signal,
      })
      .then((res) => setPicker({ key: pickerKey, customers: Array.isArray(res.data?.customers) ? res.data.customers : [], error: '' }))
      .catch((error: unknown) => {
        if (axios.isCancel(error)) return;
        setPicker({ key: pickerKey, customers: [], error: errorText(error, 'Could not load customers. Please try again.') });
      });
    return () => controller.abort();
  }, [token, branchId, pickerKey]);

  useEffect(() => {
    if (!token || !customerId) return;
    const controller = new AbortController();
    axios
      .get(`${API_BASE}/finances/reports/customer-history`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        params: { branch_id: branchId, customer_id: customerId, from: from || undefined, to: to || undefined },
        signal: controller.signal,
      })
      .then((res) => setDetail({ key: detailKey, data: res.data as CustomerDetail, error: '' }))
      .catch((error: unknown) => {
        if (axios.isCancel(error)) return;
        setDetail({ key: detailKey, data: null, error: errorText(error, 'Could not load this customer. Please try again.') });
      });
    return () => controller.abort();
  }, [token, branchId, customerId, from, to, detailKey]);

  const pickerLoading = !picker || picker.key !== pickerKey;
  const customers = useMemo(() => (pickerLoading ? [] : picker?.customers ?? []), [picker, pickerLoading]);
  const detailLoading = customerId > 0 && (!detail || detail.key !== detailKey);
  const detailData = !detailLoading && customerId > 0 ? detail?.data ?? null : null;
  const detailError = !detailLoading && customerId > 0 ? detail?.error ?? '' : '';

  const pickerRows = useMemo(() => {
    const term = keyword.trim().toLowerCase();
    return customers
      .filter((row) => {
        if (onlyActive && row.active === 0) return false;
        if (!term) return true;
        return `${row.customer_code} ${row.customer_name} ${row.nic} ${row.phone} ${row.vehicles.join(' ')}`.toLowerCase().includes(term);
      })
      .sort((a, b) => a.customer_name.localeCompare(b.customer_name));
  }, [customers, keyword, onlyActive]);
  const pickerPageSize = 10;
  const pickerPages = Math.max(1, Math.ceil(pickerRows.length / pickerPageSize));
  const pickerPageSafe = Math.min(pickerPage, pickerPages);
  const pickerPageRows = pickerRows.slice((pickerPageSafe - 1) * pickerPageSize, pickerPageSafe * pickerPageSize);

  const finances = useMemo(() => detailData?.finances ?? [], [detailData]);
  const payments = useMemo(
    () => (detailData?.payments ?? []).filter((row) => financeFilter === 'all' || String(row.finance_id) === financeFilter),
    [detailData, financeFilter]
  );
  const financeById = useMemo(() => new Map(finances.map((row) => [row.id, row])), [finances]);

  const totals = useMemo(
    () => ({
      contract: finances.reduce((acc, row) => acc + row.contract, 0),
      paid: finances.reduce((acc, row) => acc + row.paid, 0),
      stillOwed: finances.reduce((acc, row) => acc + row.still_owed, 0),
      arrears: finances.reduce((acc, row) => acc + row.arrears, 0),
      listAmount: payments.reduce((acc, row) => acc + row.amount, 0),
      listInterest: payments.reduce((acc, row) => acc + row.interest, 0),
      listCapital: payments.reduce((acc, row) => acc + row.capital, 0),
      listRebate: payments.reduce((acc, row) => acc + row.rebate, 0),
    }),
    [finances, payments]
  );

  // Payments by month (every month from the first to the last payment, 0 when none).
  const monthly = useMemo(() => {
    if (payments.length === 0) return [] as Array<{ key: string; amount: number; count: number }>;
    const map = new Map<string, { key: string; amount: number; count: number }>();
    payments.forEach((row) => {
      const key = row.payment_date.slice(0, 7);
      const entry = map.get(key) || { key, amount: 0, count: 0 };
      entry.amount += row.amount;
      entry.count += 1;
      map.set(key, entry);
    });
    const keys = Array.from(map.keys()).sort();
    const points: Array<{ key: string; amount: number; count: number }> = [];
    const cursor = new Date(`${keys[0]}-01T00:00:00`);
    const last = keys[keys.length - 1];
    while (points.length < 240) {
      const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`;
      points.push(map.get(key) ?? { key, amount: 0, count: 0 });
      if (key >= last) break;
      cursor.setMonth(cursor.getMonth() + 1);
    }
    return points;
  }, [payments]);

  const timelineView = useMemo(() => (timeline?.record ? buildFinancePaymentHistory(timeline.record) : null), [timeline]);

  const selectCustomer = (id: number) => {
    setCustomerId(id);
    setFinanceFilter('all');
    setTimeline(null);
    const params = new URLSearchParams(searchParams.toString());
    if (id) params.set('customer_id', String(id));
    else params.delete('customer_id');
    router.replace(`?${params.toString()}`, { scroll: false });
  };

  const openTimeline = async (financeId: number) => {
    if (!token) return;
    setTimeline({ financeId, loading: true, error: '', record: null });
    try {
      const res = await axios.get(`${API_BASE}/finances/${financeId}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
      setTimeline((prev) => (prev && prev.financeId === financeId ? { ...prev, loading: false, record: res.data as TimelineRecord } : prev));
    } catch (error) {
      setTimeline((prev) =>
        prev && prev.financeId === financeId ? { ...prev, loading: false, error: errorText(error, 'Could not load the timeline. Please try again.') } : prev
      );
    }
  };

  const customer = detailData?.customer;
  const periodText = from || to ? `${from ? formatDate(from) : 'start'} to ${to ? formatDate(to) : 'today'}` : 'All dates';
  const fileName = `finance-payment-history-${customer?.customer_code || customerId}-${localDateString()}`;

  const paymentHead = ['Date', 'Bill No', 'Finance #', 'Vehicle', 'Amount', 'Interest', 'Capital', 'Settlement Deduction', 'Arrears After', 'Collector', 'Pay Type / Ref'];
  const paymentBody = () =>
    payments.map((row) => [
      row.payment_date,
      row.bill_no,
      row.finance_id,
      financeById.get(row.finance_id)?.vehicle_no || '-',
      money(row.amount),
      money(row.interest),
      money(row.capital),
      row.rebate > 0 ? money(row.rebate) : '-',
      money(row.arrears_after),
      row.collector || '-',
      `${row.pay_type || '-'}${row.reference ? ` / ${row.reference}` : ''}`,
    ]);
  const financeHead = ['Finance #', 'Type', 'Product', 'Vehicle', 'Status', 'Started', 'Contract', 'Paid', 'Still Owed', 'Arrears', 'Payments', 'Last Paid'];
  const financeBody = () =>
    finances.map((row) => [
      row.id,
      TYPE_LABELS[row.type] || row.type,
      row.product || '-',
      row.vehicle_no || '-',
      row.status,
      formatDate(row.start_date),
      money(row.contract),
      money(row.paid),
      money(row.still_owed),
      money(row.arrears),
      row.payments,
      formatDate(row.last_paid),
    ]);

  const handleDownloadCsv = () => {
    if (!customer) return;
    const escapeCsv = (value: string | number) => {
      const text = String(value ?? '');
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const lines = [
      ['Finance / Leasing Customer Payment History'],
      [`${customer.customer_name} (${customer.customer_code})`, `NIC ${customer.nic || '-'}`, `Phone ${customer.phone || '-'}`],
      [`Payments: ${periodText}`],
      [],
      financeHead,
      ...financeBody(),
      [],
      paymentHead,
      ...paymentBody(),
      ['', '', '', 'Total', money(totals.listAmount), money(totals.listInterest), money(totals.listCapital), money(totals.listRebate), '', '', ''],
    ];
    const csv = lines.map((line) => line.map(escapeCsv).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${fileName}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const handleDownloadPdf = () => {
    if (!customer) return;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    doc.setFontSize(16);
    doc.text('Finance / Leasing Customer Payment History', 40, 40);
    doc.setFontSize(10);
    doc.text(`${customer.customer_name} (${customer.customer_code})   NIC: ${customer.nic || '-'}   Phone: ${customer.phone || '-'}`, 40, 58);
    doc.setFontSize(9);
    doc.text(`Payments: ${periodText}   Printed: ${localDateString()}`, 40, 72);
    autoTable(doc, {
      startY: 84,
      head: [financeHead],
      body: financeBody(),
      styles: { fontSize: 7, cellPadding: 2.5 },
      headStyles: { fillColor: [8, 145, 178], textColor: [255, 255, 255] },
      margin: { left: 20, right: 20 },
    });
    const after = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 140;
    autoTable(doc, {
      startY: after + 16,
      head: [paymentHead],
      body: paymentBody(),
      foot: [['', '', '', 'Total', money(totals.listAmount), money(totals.listInterest), money(totals.listCapital), money(totals.listRebate), '', '', '']],
      styles: { fontSize: 7, cellPadding: 2.5 },
      headStyles: { fillColor: [8, 145, 178], textColor: [255, 255, 255] },
      footStyles: { fillColor: [226, 232, 240], textColor: [15, 23, 42], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [236, 254, 255] },
      margin: { left: 20, right: 20 },
      theme: 'striped',
    });
    addSoftwareCreditFooter(doc);
    doc.save(`${fileName}.pdf`);
  };

  if (!token || pickerLoading) {
    return <PageSkeleton />;
  }

  const inputClass = 'mt-1 px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-900';
  const labelClass = 'text-xs font-semibold text-slate-600 uppercase tracking-wide';
  const today = localDateString();

  return (
    <div className="min-h-screen bg-slate-50 p-6">
      <div className="max-w-none mx-auto space-y-6">
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-6 md:p-7">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div>
              <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500">Finance / Leasing Reports</span>
              <h1 className="text-slate-900 mt-3 text-xl font-semibold">Customer Payment History</h1>
              <p className="text-sm text-slate-600 mt-1">
                Pick a customer to see all their finances, every payment, and the payment timeline (arrears and loan balance after each line).
              </p>
            </div>
            <button
              onClick={() => router.back()}
              className="px-4 py-2 rounded-lg bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold border border-slate-200 shadow-sm"
            >
              Back
            </button>
          </div>
          {picker?.error && <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{picker.error}</div>}

          <div className="mt-5 flex items-end gap-3 flex-wrap">
            <input
              value={keyword}
              onChange={(e) => {
                setKeyword(e.target.value);
                setPickerPage(1);
              }}
              placeholder="Search name, code, NIC, phone, vehicle..."
              className="min-w-[280px] px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-black placeholder:text-slate-500"
            />
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={onlyActive}
                onChange={(e) => {
                  setOnlyActive(e.target.checked);
                  setPickerPage(1);
                }}
              />
              Only customers with an active finance
            </label>
            <span className="text-xs text-slate-500">{pickerRows.length} customers</span>
          </div>

          <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200">
            <table className="min-w-full text-sm text-left text-black bg-white">
              <thead className="bg-slate-50 text-slate-700">
                <tr>
                  <th className="px-3 py-2 font-semibold">Customer</th>
                  <th className="px-3 py-2 font-semibold">NIC</th>
                  <th className="px-3 py-2 font-semibold">Phone</th>
                  <th className="px-3 py-2 font-semibold">Vehicles</th>
                  <th className="px-3 py-2 font-semibold text-right">Finances</th>
                  <th className="px-3 py-2 font-semibold text-right">Paid</th>
                  <th className="px-3 py-2 font-semibold text-right">Still Owed</th>
                  <th className="px-3 py-2 font-semibold text-right">Arrears</th>
                  <th className="px-3 py-2 font-semibold">Last Paid</th>
                </tr>
              </thead>
              <tbody>
                {pickerPageRows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-3 py-6 text-center text-slate-500">
                      No customers found.
                    </td>
                  </tr>
                ) : (
                  pickerPageRows.map((row) => (
                    <tr
                      key={row.customer_id}
                      onClick={() => selectCustomer(row.customer_id)}
                      className={`border-b border-slate-100 last:border-b-0 cursor-pointer hover:bg-cyan-50/60 ${row.customer_id === customerId ? 'bg-cyan-50' : ''}`}
                    >
                      <td className="px-3 py-2">
                        <div className="font-semibold">{row.customer_name || '-'}</div>
                        <div className="text-xs text-slate-500">{row.customer_code}</div>
                      </td>
                      <td className="px-3 py-2">{row.nic || '-'}</td>
                      <td className="px-3 py-2">{row.phone || '-'}</td>
                      <td className="px-3 py-2 text-xs">{row.vehicles.join(', ') || '-'}</td>
                      <td className="px-3 py-2 text-right">
                        {row.finances}
                        {row.active > 0 ? <span className="text-xs text-slate-500"> ({row.active} active)</span> : null}
                      </td>
                      <td className="px-3 py-2 text-right">{money(row.paid)}</td>
                      <td className="px-3 py-2 text-right">{money(row.still_owed)}</td>
                      <td className="px-3 py-2 text-right">{row.arrears > 0.01 ? <span className="text-amber-700 font-semibold">{money(row.arrears)}</span> : '0.00'}</td>
                      <td className="px-3 py-2">{formatDate(row.last_paid)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="mt-2 flex items-center justify-end gap-2 text-xs">
            <span className="text-slate-600">
              Page {pickerPageSafe} of {pickerPages}
            </span>
            <button
              type="button"
              onClick={() => setPickerPage(Math.max(1, pickerPageSafe - 1))}
              disabled={pickerPageSafe <= 1}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 disabled:opacity-50"
            >
              Previous
            </button>
            <button
              type="button"
              onClick={() => setPickerPage(Math.min(pickerPages, pickerPageSafe + 1))}
              disabled={pickerPageSafe >= pickerPages}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>

        {customerId > 0 && (
          <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-4 md:p-5">
            {detailLoading ? (
              <InlineSkeleton />
            ) : detailError ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{detailError}</div>
            ) : customer ? (
              <>
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">{customer.customer_name}</h2>
                    <p className="text-sm text-slate-600">
                      {customer.customer_code} · NIC {customer.nic || '-'} · {customer.phone || '-'}
                    </p>
                  </div>
                  <div className="flex gap-2">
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
                    <button
                      type="button"
                      onClick={() => selectCustomer(0)}
                      className="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold"
                    >
                      Close
                    </button>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {[
                    { label: 'Contract total', value: money(totals.contract), tone: 'text-slate-900' },
                    { label: 'Paid', value: money(totals.paid), tone: 'text-emerald-700' },
                    { label: 'Still owed', value: money(totals.stillOwed), tone: 'text-cyan-800' },
                    { label: 'Arrears', value: money(totals.arrears), tone: totals.arrears > 0.01 ? 'text-amber-700' : 'text-slate-900' },
                  ].map((card) => (
                    <div key={card.label} className="rounded-lg border border-slate-200 p-3">
                      <p className="text-xs uppercase tracking-wide text-slate-500">{card.label}</p>
                      <p className={`text-base font-bold mt-1 ${card.tone}`}>LKR {card.value}</p>
                    </div>
                  ))}
                </div>

                <h3 className="mt-6 text-sm font-bold text-slate-900">Finances</h3>
                <div className="mt-2 overflow-x-auto rounded-lg border border-slate-200">
                  <table className="min-w-full text-sm text-left text-black bg-white">
                    <thead className="bg-slate-50 text-slate-700">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Finance #</th>
                        <th className="px-3 py-2 font-semibold">Type / Product</th>
                        <th className="px-3 py-2 font-semibold">Vehicle</th>
                        <th className="px-3 py-2 font-semibold">Started / Ends</th>
                        <th className="px-3 py-2 font-semibold text-right">Installment</th>
                        <th className="px-3 py-2 font-semibold text-right">Contract</th>
                        <th className="px-3 py-2 font-semibold text-right">Paid</th>
                        <th className="px-3 py-2 font-semibold text-right">Still Owed</th>
                        <th className="px-3 py-2 font-semibold text-right">Arrears</th>
                        <th className="px-3 py-2 font-semibold text-right">Payments</th>
                        <th className="px-3 py-2 font-semibold">Status</th>
                        <th className="px-3 py-2 font-semibold" />
                      </tr>
                    </thead>
                    <tbody>
                      {finances.map((row) => (
                        <tr key={row.id} className={`border-b border-slate-100 last:border-b-0 ${timeline?.financeId === row.id ? 'bg-cyan-50/60' : ''}`}>
                          <td className="px-3 py-2 font-semibold">#{row.id}</td>
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-1.5">
                              <span className="inline-block h-2 w-2 rounded-sm" style={{ backgroundColor: TYPE_COLORS[row.type] }} aria-hidden="true" />
                              {TYPE_LABELS[row.type] || row.type}
                            </div>
                            <div className="text-xs text-slate-500">{row.product || '-'}</div>
                          </td>
                          <td className="px-3 py-2">{row.vehicle_no || '-'}</td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            {formatDate(row.start_date)}
                            <div className="text-xs text-slate-500">{formatDate(row.end_date)}</div>
                          </td>
                          <td className="px-3 py-2 text-right">
                            {money(row.installment)}
                            {row.frequency ? <div className="text-xs text-slate-500">{row.frequency}</div> : null}
                          </td>
                          <td className="px-3 py-2 text-right">{money(row.contract)}</td>
                          <td className="px-3 py-2 text-right">{money(row.paid)}</td>
                          <td className="px-3 py-2 text-right">{money(row.still_owed)}</td>
                          <td className="px-3 py-2 text-right">{row.arrears > 0.01 ? <span className="font-semibold text-amber-700">{money(row.arrears)}</span> : '0.00'}</td>
                          <td className="px-3 py-2 text-right">
                            {row.payments}
                            <div className="text-xs text-slate-500">last {formatDate(row.last_paid)}</div>
                          </td>
                          <td className="px-3 py-2">
                            <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold capitalize ${STATUS_BADGE[row.status] || 'border-slate-200 bg-slate-50 text-slate-700'}`}>
                              {row.status}
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            <button
                              type="button"
                              onClick={() => (timeline?.financeId === row.id ? setTimeline(null) : void openTimeline(row.id))}
                              className="whitespace-nowrap rounded-md border border-cyan-200 bg-white px-2.5 py-1 text-xs font-semibold text-cyan-700 hover:bg-cyan-50"
                            >
                              {timeline?.financeId === row.id ? 'Hide timeline' : 'Timeline'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {timeline && (
                  <div className="mt-4 rounded-lg border border-cyan-100 p-4">
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <p className="text-sm font-bold text-slate-900">
                        Payment timeline · Finance #{timeline.financeId}
                        {financeById.get(timeline.financeId)?.vehicle_no ? ` · ${financeById.get(timeline.financeId)?.vehicle_no}` : ''}
                      </p>
                      <button type="button" onClick={() => setTimeline(null)} className="text-xs font-semibold text-slate-500 hover:text-slate-800">
                        Close
                      </button>
                    </div>
                    {timeline.loading ? (
                      <InlineSkeleton />
                    ) : timeline.error ? (
                      <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{timeline.error}</div>
                    ) : timelineView ? (
                      <FinancePaymentHistoryView history={timelineView} />
                    ) : null}
                  </div>
                )}

                <div className="mt-6 flex items-end justify-between gap-3 flex-wrap">
                  <h3 className="text-sm font-bold text-slate-900">Payments · {periodText}</h3>
                  <div className="flex items-end gap-2 flex-wrap">
                    <div>
                      <label className={labelClass}>Finance</label>
                      <select value={financeFilter} onChange={(e) => setFinanceFilter(e.target.value)} className={`block ${inputClass}`}>
                        <option value="all">All finances</option>
                        {finances.map((row) => (
                          <option key={row.id} value={String(row.id)}>
                            #{row.id} {row.vehicle_no ? `· ${row.vehicle_no}` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={labelClass}>From</label>
                      <input type="date" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} className={`block ${inputClass}`} />
                    </div>
                    <div>
                      <label className={labelClass}>To</label>
                      <input type="date" value={to} min={from || undefined} max={today} onChange={(e) => setTo(e.target.value)} className={`block ${inputClass}`} />
                    </div>
                    {(from || to) && (
                      <button
                        type="button"
                        onClick={() => {
                          setFrom('');
                          setTo('');
                        }}
                        className="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold"
                      >
                        All dates
                      </button>
                    )}
                  </div>
                </div>

                {payments.length > 0 && (
                  <div className="mt-3">
                    <ChartCard title="Paid by month" note={`${payments.length} payments · LKR ${money(totals.listAmount)}`}>
                      <TimeColumns
                        points={monthly}
                        formatKey={formatMonthKey}
                        detail={(point) => `${point.count} payment${point.count === 1 ? '' : 's'}`}
                        emptyText="No payments."
                      />
                    </ChartCard>
                  </div>
                )}

                {payments.length === 0 ? (
                  <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-6 text-center text-sm text-slate-600">No payments for the selected filters.</div>
                ) : (
                  <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200">
                    <table className="min-w-full text-sm text-left text-black bg-white">
                      <thead className="bg-slate-50 text-slate-700">
                        <tr>
                          <th className="px-3 py-2 font-semibold">No</th>
                          <th className="px-3 py-2 font-semibold">Date</th>
                          <th className="px-3 py-2 font-semibold">Bill No</th>
                          <th className="px-3 py-2 font-semibold">Finance</th>
                          <th className="px-3 py-2 font-semibold text-right">Amount</th>
                          <th className="px-3 py-2 font-semibold text-right">Interest</th>
                          <th className="px-3 py-2 font-semibold text-right">Capital</th>
                          <th className="px-3 py-2 font-semibold text-right">Settlement Deduction</th>
                          <th className="px-3 py-2 font-semibold text-right">Arrears After</th>
                          <th className="px-3 py-2 font-semibold">Collector</th>
                          <th className="px-3 py-2 font-semibold">Pay Type / Ref</th>
                        </tr>
                      </thead>
                      <tbody>
                        {payments.map((row, index) => (
                          <tr key={row.id} className="border-b border-slate-100 last:border-b-0 hover:bg-slate-50">
                            <td className="px-3 py-2 text-slate-500">{index + 1}</td>
                            <td className="px-3 py-2 whitespace-nowrap">{formatDate(row.payment_date)}</td>
                            <td className="px-3 py-2 text-xs">{row.bill_no}</td>
                            <td className="px-3 py-2">
                              #{row.finance_id}
                              <div className="text-xs text-slate-500">{financeById.get(row.finance_id)?.vehicle_no || ''}</div>
                            </td>
                            <td className="px-3 py-2 text-right font-semibold text-emerald-700">
                              {money(row.amount)}
                              {row.refund > 0 ? <div className="text-xs font-normal text-slate-500">refunded {money(row.refund)}</div> : null}
                            </td>
                            <td className="px-3 py-2 text-right">{money(row.interest)}</td>
                            <td className="px-3 py-2 text-right">{money(row.capital)}</td>
                            <td className="px-3 py-2 text-right">
                              {row.rebate > 0 ? money(row.rebate) : <span className="text-slate-400">-</span>}
                              {row.early_settlement ? <div className="text-xs text-slate-500">early settlement</div> : null}
                            </td>
                            <td className="px-3 py-2 text-right">{money(row.arrears_after)}</td>
                            <td className="px-3 py-2">{row.collector || '-'}</td>
                            <td className="px-3 py-2 text-xs">
                              <span className="capitalize">{row.pay_type || '-'}</span>
                              {row.reference ? ` / ${row.reference}` : ''}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="bg-slate-50 font-bold">
                        <tr>
                          <td className="px-3 py-2" colSpan={4}>
                            Total ({payments.length} payments)
                          </td>
                          <td className="px-3 py-2 text-right">{money(totals.listAmount)}</td>
                          <td className="px-3 py-2 text-right">{money(totals.listInterest)}</td>
                          <td className="px-3 py-2 text-right">{money(totals.listCapital)}</td>
                          <td className="px-3 py-2 text-right">{money(totals.listRebate)}</td>
                          <td className="px-3 py-2" colSpan={3} />
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
