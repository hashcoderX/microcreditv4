'use client';

import axios from 'axios';
import { getApiBaseUrl } from '@/lib/api';
import { useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { WidgetCloseGate } from '@/lib/useWidgetsFixed';

type CollectionRow = {
  id: number;
  mf_loan_request_id: number | string;
  collection_date?: string | null;
  created_at?: string | null;
  collected_amount?: number | string;
  capital_amount?: number | string;
  interest_amount?: number | string;
  penalty_amount?: number | string;
  payment_type?: string | null;
  payment_reference?: string | null;
  loan_request?: {
    id?: number | string;
    customer_no?: string | null;
    customer_name?: string | null;
    field_officer?: string | null;
    loan_scope?: string | null;
    mf_route_id?: number | string | null;
    route_name?: string | null;
    route_code?: string | null;
    route?: {
      id?: number | string;
      name?: string | null;
      code?: string | null;
    } | null;
  } | null;
};

type TransactionRow = {
  id: number;
  date: string;
  loanId: number;
  customerNo: string;
  customerName: string;
  fieldOfficer: string;
  loanScope: string;
  routeName: string;
  collected: number;
  capital: number;
  interest: number;
  penalty: number;
  paymentType: string;
  reference: string;
};

const API_BASE = getApiBaseUrl();

export default function FieldOfficerCollectionReportPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<TransactionRow[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(25);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [officerFilter, setOfficerFilter] = useState('all');
  const [loanScopeFilter, setLoanScopeFilter] = useState('all');
  const [routeFilter, setRouteFilter] = useState('all');
  const [loadingWidgets, setLoadingWidgets] = useState(true);
  const [hiddenWidgetKeys, setHiddenWidgetKeys] = useState<Set<string>>(new Set());
  const [widgetNotice, setWidgetNotice] = useState<{ open: boolean; title: string; message: string }>({
    open: false,
    title: '',
    message: '',
  });

  const branchId = Number(searchParams.get('branch_id') || 0) || undefined;
  const widgetPrefix = 'mf_field_officer_collection_widget_';

  const fetchWidgetPreferences = async (authToken: string) => {
    setLoadingWidgets(true);
    try {
      const response = await axios.get(`${API_BASE}/dashboard/widgets`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const rows = Array.isArray(response.data?.widgets) ? response.data.widgets : [];
      const nextHidden = new Set<string>();
      for (const row of rows) {
        const key = String(row?.widget_key || '').trim();
        if (!key.startsWith(widgetPrefix)) continue;
        if (row?.is_visible === false) nextHidden.add(key);
      }
      setHiddenWidgetKeys(nextHidden);
    } catch {
      setHiddenWidgetKeys(new Set());
    } finally {
      setLoadingWidgets(false);
    }
  };

  const saveWidgetPreference = async (widgetKey: string, isVisible: boolean) => {
    if (!token) return false;
    try {
      await axios.patch(
        `${API_BASE}/dashboard/widgets`,
        { widget_key: widgetKey, is_visible: isVisible },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      return true;
    } catch {
      return false;
    }
  };

  const hideWidget = async (widgetKey: string) => {
    const previous = new Set(hiddenWidgetKeys);
    const next = new Set(hiddenWidgetKeys);
    next.add(widgetKey);
    setHiddenWidgetKeys(next);

    const ok = await saveWidgetPreference(widgetKey, false);
    if (!ok) {
      setHiddenWidgetKeys(previous);
      setWidgetNotice({
        open: true,
        title: 'Widget Update Failed',
        message: 'Failed to hide this widget. Please try again.',
      });
    }
  };

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
      return;
    }

    setToken(storedToken);
    void fetchWidgetPreferences(storedToken);
  }, [router]);

  useEffect(() => {
    if (!token) return;

    const loadReport = async () => {
      setLoading(true);
      try {
        const collectionRes = await axios.get(`${API_BASE}/microfinance/collections`, {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
          },
          params: {
            branch_id: branchId,
          },
        });

        const collections: CollectionRow[] = Array.isArray(collectionRes.data) ? collectionRes.data : [];

        const mapped: TransactionRow[] = collections
          .map((collection) => {
            const relationLoanId = Number(collection.loan_request?.id || 0);
            const loanId = Number(collection.mf_loan_request_id || relationLoanId || 0);
            const relationLoan = collection.loan_request || null;

            return {
              id: Number(collection.id),
              date: String(collection.collection_date || collection.created_at || ''),
              loanId,
              customerNo: String(relationLoan?.customer_no || '-'),
              customerName: String(relationLoan?.customer_name || '-'),
              fieldOfficer: String(relationLoan?.field_officer || 'Unassigned'),
              loanScope: String(relationLoan?.loan_scope || 'route_loan').toLowerCase(),
              routeName: String(relationLoan?.route?.name || relationLoan?.route_name || relationLoan?.route_code || 'Unassigned Route'),
              collected: Number(collection.collected_amount || 0),
              capital: Number(collection.capital_amount || 0),
              interest: Number(collection.interest_amount || 0),
              penalty: Number(collection.penalty_amount || 0),
              paymentType: String(collection.payment_type || '-').replace('_', ' '),
              reference: String(collection.payment_reference || '-'),
            };
          })
          .sort((a, b) => {
            const aTime = new Date(a.date).getTime();
            const bTime = new Date(b.date).getTime();
            return (Number.isNaN(bTime) ? 0 : bTime) - (Number.isNaN(aTime) ? 0 : aTime);
          });

        setRows(mapped);
      } catch {
        setRows([]);
      } finally {
        setLoading(false);
      }
    };

    loadReport();
  }, [token, branchId]);

  const officerOptions = useMemo(() => {
    return Array.from(new Set(rows.map((row) => row.fieldOfficer))).sort((a, b) => a.localeCompare(b));
  }, [rows]);

  const routeOptions = useMemo(() => {
    return Array.from(new Set(rows.map((row) => row.routeName))).sort((a, b) => a.localeCompare(b));
  }, [rows]);

  const filteredRows = useMemo(() => {
    const from = fromDate ? new Date(`${fromDate}T00:00:00`) : null;
    const to = toDate ? new Date(`${toDate}T23:59:59`) : null;

    return rows.filter((row) => {
      const rowDate = row.date ? new Date(row.date) : null;

      if (from && rowDate && !Number.isNaN(rowDate.getTime()) && rowDate < from) {
        return false;
      }

      if (to && rowDate && !Number.isNaN(rowDate.getTime()) && rowDate > to) {
        return false;
      }

      if (officerFilter !== 'all') {
        if (row.fieldOfficer.toLowerCase() !== officerFilter) {
          return false;
        }
      }

      if (loanScopeFilter !== 'all') {
        if (row.loanScope !== loanScopeFilter) {
          return false;
        }
      }

      if (routeFilter !== 'all') {
        if (row.routeName.toLowerCase() !== routeFilter) {
          return false;
        }
      }

      return true;
    });
  }, [rows, fromDate, toDate, officerFilter, loanScopeFilter, routeFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [fromDate, toDate, officerFilter, loanScopeFilter, routeFilter]);

  const transactionTotalPages = useMemo(() => {
    return Math.max(1, Math.ceil(filteredRows.length / rowsPerPage));
  }, [filteredRows.length, rowsPerPage]);

  useEffect(() => {
    if (currentPage > transactionTotalPages) {
      setCurrentPage(transactionTotalPages);
    }
  }, [currentPage, transactionTotalPages]);

  const paginatedTransactionRows = useMemo(() => {
    const start = (currentPage - 1) * rowsPerPage;
    return filteredRows.slice(start, start + rowsPerPage);
  }, [filteredRows, currentPage, rowsPerPage]);

  const transactionRange = useMemo(() => {
    if (filteredRows.length === 0) {
      return { from: 0, to: 0 };
    }
    const from = (currentPage - 1) * rowsPerPage + 1;
    const to = Math.min(currentPage * rowsPerPage, filteredRows.length);
    return { from, to };
  }, [filteredRows.length, currentPage, rowsPerPage]);

  const officerSummaries = useMemo(() => {
    const map = new Map<string, {
      officer: string;
      transactions: number;
      collected: number;
      capital: number;
      interest: number;
      penalty: number;
      loanIds: Set<number>;
      customerNos: Set<string>;
    }>();

    filteredRows.forEach((row) => {
      const key = row.fieldOfficer || 'Unassigned';
      const existing = map.get(key) || {
        officer: key,
        transactions: 0,
        collected: 0,
        capital: 0,
        interest: 0,
        penalty: 0,
        loanIds: new Set<number>(),
        customerNos: new Set<string>(),
      };

      existing.transactions += 1;
      existing.collected += row.collected;
      existing.capital += row.capital;
      existing.interest += row.interest;
      existing.penalty += row.penalty;
      if (row.loanId) {
        existing.loanIds.add(row.loanId);
      }
      if (row.customerNo && row.customerNo !== '-') {
        existing.customerNos.add(row.customerNo);
      }

      map.set(key, existing);
    });

    return Array.from(map.values())
      .map((item) => ({
        ...item,
        loanCount: item.loanIds.size,
        customerCount: item.customerNos.size,
      }))
      .sort((a, b) => b.collected - a.collected);
  }, [filteredRows]);

  const routeSummaries = useMemo(() => {
    const map = new Map<string, {
      routeName: string;
      transactions: number;
      collected: number;
      loanIds: Set<number>;
      customerNos: Set<string>;
    }>();

    filteredRows.forEach((row) => {
      const key = row.routeName || 'Unassigned Route';
      const existing = map.get(key) || {
        routeName: key,
        transactions: 0,
        collected: 0,
        loanIds: new Set<number>(),
        customerNos: new Set<string>(),
      };

      existing.transactions += 1;
      existing.collected += row.collected;
      if (row.loanId) {
        existing.loanIds.add(row.loanId);
      }
      if (row.customerNo && row.customerNo !== '-') {
        existing.customerNos.add(row.customerNo);
      }

      map.set(key, existing);
    });

    return Array.from(map.values())
      .map((item) => ({
        ...item,
        loanCount: item.loanIds.size,
        customerCount: item.customerNos.size,
      }))
      .sort((a, b) => b.collected - a.collected);
  }, [filteredRows]);

  const summary = useMemo(() => {
    const loanIds = new Set<number>();
    const customerNos = new Set<string>();
    const routeNames = new Set<string>();

    const totals = filteredRows.reduce(
      (acc, row) => {
        acc.collected += row.collected;
        acc.capital += row.capital;
        acc.interest += row.interest;
        acc.penalty += row.penalty;
        if (row.loanId > 0) {
          loanIds.add(row.loanId);
        }
        if (row.customerNo && row.customerNo !== '-') {
          customerNos.add(row.customerNo);
        }
        if (row.routeName) {
          routeNames.add(row.routeName);
        }
        return acc;
      },
      { collected: 0, capital: 0, interest: 0, penalty: 0 }
    );

    const transactionCount = filteredRows.length;
    const avgCollectionPerTxn = transactionCount > 0 ? totals.collected / transactionCount : 0;
    const capitalShare = totals.collected > 0 ? (totals.capital / totals.collected) * 100 : 0;
    const interestShare = totals.collected > 0 ? (totals.interest / totals.collected) * 100 : 0;
    const penaltyShare = totals.collected > 0 ? (totals.penalty / totals.collected) * 100 : 0;

    return {
      ...totals,
      transactionCount,
      officerCount: officerSummaries.length,
      customerCount: customerNos.size,
      loanCount: loanIds.size,
      routeCount: routeNames.size,
      avgCollectionPerTxn,
      capitalShare,
      interestShare,
      penaltyShare,
    };
  }, [filteredRows, officerSummaries.length]);

  const topOfficer = officerSummaries[0] || null;
  const topRoute = routeSummaries[0] || null;

  const collectionMixChart = useMemo(() => {
    const segments = [
      { label: 'Capital', value: summary.capital, color: '#10b981' },
      { label: 'Interest', value: summary.interest, color: '#3b82f6' },
      { label: 'Penalty', value: summary.penalty, color: '#f43f5e' },
    ];

    const total = segments.reduce((acc, segment) => acc + segment.value, 0);
    if (total <= 0) {
      return {
        total,
        gradient: '#e2e8f0',
        segments: segments.map((segment) => ({ ...segment, percent: 0 })),
      };
    }

    let cursor = 0;
    const gradientParts = segments.map((segment) => {
      const percent = (segment.value / total) * 100;
      const start = cursor;
      const end = cursor + percent;
      cursor = end;
      return `${segment.color} ${start}% ${end}%`;
    });

    return {
      total,
      gradient: `conic-gradient(${gradientParts.join(', ')})`,
      segments: segments.map((segment) => ({
        ...segment,
        percent: total > 0 ? (segment.value / total) * 100 : 0,
      })),
    };
  }, [summary.capital, summary.interest, summary.penalty]);

  const topOfficerShareChart = useMemo(() => {
    const top = officerSummaries.slice(0, 5).map((item, index) => ({
      label: item.officer,
      value: item.collected,
      color: ['#06b6d4', '#0ea5e9', '#3b82f6', '#6366f1', '#8b5cf6'][index],
    }));

    const othersValue = officerSummaries.slice(5).reduce((acc, item) => acc + item.collected, 0);
    const segments = othersValue > 0 ? [...top, { label: 'Others', value: othersValue, color: '#94a3b8' }] : top;
    const total = segments.reduce((acc, segment) => acc + segment.value, 0);

    if (total <= 0) {
      return {
        total,
        gradient: '#e2e8f0',
        segments: segments.map((segment) => ({ ...segment, percent: 0 })),
      };
    }

    let cursor = 0;
    const gradientParts = segments.map((segment) => {
      const percent = (segment.value / total) * 100;
      const start = cursor;
      const end = cursor + percent;
      cursor = end;
      return `${segment.color} ${start}% ${end}%`;
    });

    return {
      total,
      gradient: `conic-gradient(${gradientParts.join(', ')})`,
      segments: segments.map((segment) => ({
        ...segment,
        percent: total > 0 ? (segment.value / total) * 100 : 0,
      })),
    };
  }, [officerSummaries]);

  const formatDateTime = (value: string) => {
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      return value || '-';
    }

    return new Intl.DateTimeFormat('en-LK', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(parsed);
  };

  const formatMoney = (value: number) => Number(value || 0).toFixed(2);

  const getReportFileDate = () => new Date().toISOString().slice(0, 10);

  const handleDownloadCsv = () => {
    const headers = [
      'Date & Time',
      'Route',
      'Field Officer',
      'Loan ID',
      'Loan Code',
      'Customer',
      'Payment Type',
      'Reference',
      'Collected',
      'Capital',
      'Interest',
      'Penalty',
    ];

    const escapeCsv = (value: string | number) => {
      const text = String(value ?? '');
      if (text.includes(',') || text.includes('"') || text.includes('\n')) {
        return `"${text.replace(/"/g, '""')}"`;
      }
      return text;
    };

    const body = filteredRows.map((row) => [
      formatDateTime(row.date),
      row.routeName,
      row.fieldOfficer,
      row.loanId || '-',
      row.customerNo,
      row.customerName,
      row.paymentType,
      row.reference,
      formatMoney(row.collected),
      formatMoney(row.capital),
      formatMoney(row.interest),
      formatMoney(row.penalty),
    ]);

    const csv = [headers, ...body].map((line) => line.map(escapeCsv).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `field-officer-collection-report-${getReportFileDate()}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const handleDownloadPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    const generatedAt = new Intl.DateTimeFormat('en-LK', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date());

    const dateFilterText =
      fromDate || toDate
        ? `Range: ${fromDate || 'Start'} to ${toDate || 'End'}`
        : 'Range: All Dates';

    const officerText = officerFilter === 'all' ? 'Officer: All' : `Officer: ${officerFilter}`;
    const loanScopeText =
      loanScopeFilter === 'all'
        ? 'Loan Type: All'
        : `Loan Type: ${loanScopeFilter.replace('_', ' ')}`;
    const routeText = routeFilter === 'all' ? 'Route: All' : `Route: ${routeFilter}`;
    const summaryText = `Transactions: ${summary.transactionCount} | Customers: ${summary.customerCount} | Loans: ${summary.loanCount} | Total Collections: LKR ${formatMoney(summary.collected)}`;
    const mixText = `Capital: ${formatMoney(summary.capital)} (${summary.capitalShare.toFixed(1)}%) | Interest: ${formatMoney(summary.interest)} (${summary.interestShare.toFixed(1)}%) | Penalty: ${formatMoney(summary.penalty)} (${summary.penaltyShare.toFixed(1)}%)`;

    doc.setFontSize(16);
    doc.text('Field Officer Collection Report', 40, 40);
    doc.setFontSize(10);
    doc.text(`${dateFilterText} | ${officerText} | ${loanScopeText} | ${routeText}`, 40, 58);
    doc.text(summaryText, 40, 74);
    doc.text(mixText, 40, 90);
    doc.text(`Generated: ${generatedAt}`, 40, 106);

    autoTable(doc, {
      startY: 120,
      head: [[
        'Date & Time',
        'Route',
        'Field Officer',
        'Loan ID',
        'Loan Code',
        'Customer',
        'Payment Type',
        'Reference',
        'Collected',
        'Capital',
        'Interest',
        'Penalty',
      ]],
      body: filteredRows.map((row) => [
        formatDateTime(row.date),
        row.routeName,
        row.fieldOfficer,
        row.loanId || '-',
        row.customerNo,
        row.customerName,
        row.paymentType,
        row.reference,
        formatMoney(row.collected),
        formatMoney(row.capital),
        formatMoney(row.interest),
        formatMoney(row.penalty),
      ]),
      foot: [[
        'TOTAL',
        '-',
        '-',
        '-',
        '-',
        '-',
        '-',
        formatMoney(summary.collected),
        formatMoney(summary.capital),
        formatMoney(summary.interest),
        formatMoney(summary.penalty),
      ]],
      styles: {
        fontSize: 8,
        cellPadding: 4,
      },
      headStyles: {
        fillColor: [2, 132, 199],
        textColor: [255, 255, 255],
      },
      footStyles: {
        fillColor: [15, 23, 42],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      alternateRowStyles: {
        fillColor: [241, 245, 249],
      },
      margin: { left: 24, right: 24, top: 72, bottom: 24 },
      theme: 'striped',
    });

    doc.save(`field-officer-collection-report-${getReportFileDate()}.pdf`);
  };

  const summaryCards = [
    {
      key: `${widgetPrefix}summary_transactions`,
      label: 'Transactions',
      value: String(summary.transactionCount),
      valueClass: 'text-slate-900',
    },
    {
      key: `${widgetPrefix}summary_officers`,
      label: 'Officers',
      value: String(summary.officerCount),
      valueClass: 'text-slate-900',
    },
    {
      key: `${widgetPrefix}summary_customers`,
      label: 'Customers',
      value: String(summary.customerCount),
      valueClass: 'text-slate-900',
    },
    {
      key: `${widgetPrefix}summary_loans`,
      label: 'Loans',
      value: String(summary.loanCount),
      valueClass: 'text-slate-900',
    },
    {
      key: `${widgetPrefix}summary_collected`,
      label: 'Collected',
      value: new Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR', maximumFractionDigits: 2 }).format(summary.collected),
      valueClass: 'text-slate-900',
    },
    {
      key: `${widgetPrefix}summary_capital`,
      label: 'Capital',
      value: new Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR', maximumFractionDigits: 2 }).format(summary.capital),
      valueClass: 'text-slate-900',
    },
    {
      key: `${widgetPrefix}summary_interest`,
      label: 'Interest',
      value: new Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR', maximumFractionDigits: 2 }).format(summary.interest),
      valueClass: 'text-slate-900',
    },
    {
      key: `${widgetPrefix}summary_penalty`,
      label: 'Penalty',
      value: new Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR', maximumFractionDigits: 2 }).format(summary.penalty),
      valueClass: 'text-rose-700',
    },
  ];
  const visibleSummaryCards = summaryCards.filter((card) => !hiddenWidgetKeys.has(card.key));
  const showOfficerSummarySection = !hiddenWidgetKeys.has(`${widgetPrefix}officer_summary_section`);
  const showTransactionDetailsSection = !hiddenWidgetKeys.has(`${widgetPrefix}transaction_details_section`);

  if (!token || loading || loadingWidgets) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-50 via-cyan-50 to-teal-50 flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-cyan-600"></div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 via-cyan-50 to-teal-50 p-6 relative overflow-hidden">
      <div className="pointer-events-none absolute inset-0 opacity-45">
        <div className="absolute -top-20 left-14 h-72 w-72 rounded-full bg-blue-300 blur-3xl"></div>
        <div className="absolute top-20 right-8 h-80 w-80 rounded-full bg-cyan-300 blur-3xl"></div>
        <div className="absolute bottom-0 left-1/3 h-72 w-72 rounded-full bg-teal-300 blur-3xl"></div>
      </div>

      <div className="relative z-10 max-w-none mx-auto space-y-6">
        <div className="bg-white/82 backdrop-blur-xl rounded-3xl border border-white/70 shadow-[0_20px_60px_-30px_rgba(14,116,144,0.45)] p-6 md:p-7">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div>
              <span className="inline-flex rounded-full bg-white px-3 py-1 text-[11px] font-bold uppercase tracking-[0.16em] text-cyan-700 border border-cyan-100">
                Reports Desk
              </span>
              <h1 className="text-2xl md:text-3xl font-extrabold text-slate-900 mt-3">Field Officer Collection Report</h1>
              <p className="text-sm text-slate-600 mt-1">Measure collection outcomes by officer with contribution and trend visibility.</p>
            </div>
            <button
              onClick={() => router.back()}
              className="px-4 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold border border-slate-200 shadow-sm"
            >
              Back
            </button>
          </div>

          <div className="mt-5 grid grid-cols-1 md:grid-cols-3 xl:grid-cols-6 gap-3">
            {visibleSummaryCards.map((card) => (
              <div key={card.key} className="relative rounded-xl bg-white/90 border border-white shadow-sm p-4">
                <WidgetCloseGate>
                  <button
                    type="button"
                    onClick={() => void hideWidget(card.key)}
                    className="absolute right-3 top-3 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white/90 text-xs font-bold text-slate-600 shadow-sm transition hover:bg-rose-50 hover:text-rose-700"
                    aria-label={`Hide ${card.label} summary card`}
                  >
                    ×
                  </button>
                </WidgetCloseGate>
                <p className="text-xs uppercase tracking-wide text-slate-500">{card.label}</p>
                <p className={`text-sm font-extrabold mt-1 ${card.valueClass}`}>{card.value}</p>
              </div>
            ))}
          </div>
          {visibleSummaryCards.length === 0 && (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              All summary widgets are hidden. Restore from dashboard with admin approval.
            </div>
          )}
        </div>

        {showOfficerSummarySection && (
        <div className="relative bg-white/86 backdrop-blur-xl rounded-3xl border border-cyan-100 shadow-[0_18px_40px_-24px_rgba(14,116,144,0.5)] p-4 md:p-5">
          <WidgetCloseGate>
            <button
              type="button"
              onClick={() => void hideWidget(`${widgetPrefix}officer_summary_section`)}
              className="absolute right-4 top-4 z-10 inline-flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white/90 text-sm font-bold text-slate-600 shadow-sm transition hover:bg-rose-50 hover:text-rose-700"
              aria-label="Hide officer performance summary widget"
            >
              ×
            </button>
          </WidgetCloseGate>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h2 className="text-lg font-bold text-slate-900">Officer Performance Summary</h2>
            <div className="flex items-end gap-2 flex-wrap">
              <button
                type="button"
                onClick={handleDownloadCsv}
                className="px-3 py-2 rounded-xl bg-emerald-100 hover:bg-emerald-200 text-emerald-800 text-sm font-semibold border border-emerald-200"
              >
                Download CSV
              </button>
              <button
                type="button"
                onClick={handleDownloadPdf}
                className="px-3 py-2 rounded-xl bg-cyan-100 hover:bg-cyan-200 text-cyan-800 text-sm font-semibold border border-cyan-200"
              >
                Download PDF
              </button>
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Officer</label>
                <select
                  value={officerFilter}
                  onChange={(e) => setOfficerFilter(e.target.value)}
                  className="mt-1 px-3 py-2 rounded-xl border border-cyan-100 bg-white text-sm text-slate-900"
                >
                  <option value="all">All Officers</option>
                  {officerOptions.map((officer) => (
                    <option key={officer} value={officer.toLowerCase()}>
                      {officer}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Route</label>
                <select
                  value={routeFilter}
                  onChange={(e) => setRouteFilter(e.target.value)}
                  className="mt-1 px-3 py-2 rounded-xl border border-cyan-100 bg-white text-sm text-slate-900"
                >
                  <option value="all">All Routes</option>
                  {routeOptions.map((route) => (
                    <option key={route} value={route.toLowerCase()}>
                      {route}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Loan Type</label>
                <select
                  value={loanScopeFilter}
                  onChange={(e) => setLoanScopeFilter(e.target.value)}
                  className="mt-1 px-3 py-2 rounded-xl border border-cyan-100 bg-white text-sm text-slate-900"
                >
                  <option value="all">All Loan Types</option>
                  <option value="route_loan">Route Loan</option>
                  <option value="center_loan">Center Loan</option>
                  <option value="direct_loan">Direct Loan</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">From Date</label>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="mt-1 px-3 py-2 rounded-xl border border-cyan-100 bg-white text-sm text-slate-900"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">To Date</label>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="mt-1 px-3 py-2 rounded-xl border border-cyan-100 bg-white text-sm text-slate-900"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  setOfficerFilter('all');
                  setLoanScopeFilter('all');
                  setRouteFilter('all');
                  setFromDate('');
                  setToDate('');
                  setCurrentPage(1);
                }}
                className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold"
              >
                Reset
              </button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
            <div className="rounded-xl border border-cyan-100 bg-cyan-50/70 p-3">
              <p className="text-xs uppercase tracking-wide text-cyan-800">Average Collection / Transaction</p>
              <p className="mt-1 text-sm font-bold text-cyan-900">LKR {formatMoney(summary.avgCollectionPerTxn)}</p>
            </div>
            <div className="rounded-xl border border-emerald-100 bg-emerald-50/70 p-3">
              <p className="text-xs uppercase tracking-wide text-emerald-800">Collection Mix</p>
              <p className="mt-1 text-sm font-bold text-emerald-900">Cap {summary.capitalShare.toFixed(1)}% | Int {summary.interestShare.toFixed(1)}% | Pen {summary.penaltyShare.toFixed(1)}%</p>
            </div>
            <div className="rounded-xl border border-indigo-100 bg-indigo-50/70 p-3">
              <p className="text-xs uppercase tracking-wide text-indigo-800">Top Officer</p>
              <p className="mt-1 text-sm font-bold text-indigo-900">{topOfficer ? `${topOfficer.officer} (LKR ${formatMoney(topOfficer.collected)})` : '-'}</p>
            </div>
            <div className="rounded-xl border border-sky-100 bg-sky-50/70 p-3">
              <p className="text-xs uppercase tracking-wide text-sky-800">Top Route</p>
              <p className="mt-1 text-sm font-bold text-sky-900">{topRoute ? `${topRoute.routeName} (LKR ${formatMoney(topRoute.collected)})` : '-'}</p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 xl:grid-cols-2 gap-3">
            <div className="rounded-2xl border border-cyan-100 bg-white/90 p-4">
              <h3 className="text-sm font-bold text-slate-900">Collection Mix Preview</h3>
              <p className="mt-1 text-xs text-slate-500">Capital, interest, and penalty contribution to total collected value.</p>
              <div className="mt-4 flex items-center gap-4 flex-wrap">
                <div
                  className="h-36 w-36 rounded-full border border-slate-200 shadow-inner"
                  style={{ background: collectionMixChart.gradient }}
                  aria-label="Collection mix pie chart"
                />
                <div className="space-y-2">
                  {collectionMixChart.segments.map((segment) => (
                    <div key={segment.label} className="flex items-center gap-2 text-xs text-slate-700">
                      <span className="inline-block h-3 w-3 rounded-full" style={{ backgroundColor: segment.color }} />
                      <span className="font-semibold">{segment.label}</span>
                      <span>{segment.percent.toFixed(1)}%</span>
                      <span className="text-slate-500">(LKR {formatMoney(segment.value)})</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-cyan-100 bg-white/90 p-4">
              <h3 className="text-sm font-bold text-slate-900">Officer Share Preview</h3>
              <p className="mt-1 text-xs text-slate-500">Collected amount share by top officers (with others grouped).</p>
              <div className="mt-4 flex items-center gap-4 flex-wrap">
                <div
                  className="h-36 w-36 rounded-full border border-slate-200 shadow-inner"
                  style={{ background: topOfficerShareChart.gradient }}
                  aria-label="Officer share pie chart"
                />
                <div className="space-y-2">
                  {topOfficerShareChart.segments.map((segment) => (
                    <div key={segment.label} className="flex items-center gap-2 text-xs text-slate-700">
                      <span className="inline-block h-3 w-3 rounded-full" style={{ backgroundColor: segment.color }} />
                      <span className="font-semibold">{segment.label}</span>
                      <span>{segment.percent.toFixed(1)}%</span>
                      <span className="text-slate-500">(LKR {formatMoney(segment.value)})</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {officerSummaries.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-cyan-100 bg-gradient-to-br from-cyan-100/60 to-teal-100/40 p-8 text-sm text-slate-700 text-center">
              No data found for selected filters.
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto rounded-2xl border border-cyan-100">
              <table className="min-w-full text-sm text-left text-slate-700 bg-white">
                <thead className="bg-cyan-50/70 text-slate-700">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Field Officer</th>
                    <th className="px-3 py-2 font-semibold">Transactions</th>
                    <th className="px-3 py-2 font-semibold">Loans Covered</th>
                    <th className="px-3 py-2 font-semibold">Customers</th>
                    <th className="px-3 py-2 font-semibold">Collected</th>
                    <th className="px-3 py-2 font-semibold">Capital</th>
                    <th className="px-3 py-2 font-semibold">Interest</th>
                    <th className="px-3 py-2 font-semibold">Penalty</th>
                  </tr>
                </thead>
                <tbody>
                  {officerSummaries.map((item) => (
                    <tr key={item.officer} className="border-b border-cyan-100 last:border-b-0 hover:bg-cyan-50/40 transition-colors">
                      <td className="px-3 py-2 font-semibold text-slate-900">{item.officer}</td>
                      <td className="px-3 py-2">{item.transactions}</td>
                      <td className="px-3 py-2">{item.loanCount}</td>
                      <td className="px-3 py-2">{item.customerCount}</td>
                      <td className="px-3 py-2 font-semibold text-emerald-700">{formatMoney(item.collected)}</td>
                      <td className="px-3 py-2">{formatMoney(item.capital)}</td>
                      <td className="px-3 py-2">{formatMoney(item.interest)}</td>
                      <td className="px-3 py-2">{formatMoney(item.penalty)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        )}

        {showTransactionDetailsSection && (
        <div className="relative bg-white/86 backdrop-blur-xl rounded-3xl border border-cyan-100 shadow-[0_18px_40px_-24px_rgba(14,116,144,0.5)] p-4 md:p-5">
          <WidgetCloseGate>
            <button
              type="button"
              onClick={() => void hideWidget(`${widgetPrefix}transaction_details_section`)}
              className="absolute right-4 top-4 z-10 inline-flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white/90 text-sm font-bold text-slate-600 shadow-sm transition hover:bg-rose-50 hover:text-rose-700"
              aria-label="Hide transaction details widget"
            >
              ×
            </button>
          </WidgetCloseGate>
          <h2 className="text-lg font-bold text-slate-900">Transaction Details</h2>

          {filteredRows.length === 0 ? (
            <div className="mt-4 rounded-2xl border border-cyan-100 bg-gradient-to-br from-cyan-100/60 to-teal-100/40 p-8 text-sm text-slate-700 text-center">
              No transactions available.
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <div className="flex items-center justify-between gap-3 flex-wrap rounded-xl border border-cyan-100 bg-cyan-50/50 px-3 py-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-cyan-900">
                  Showing {transactionRange.from}-{transactionRange.to} of {filteredRows.length} transactions
                </p>
                <div className="flex items-center gap-2">
                  <label className="text-xs font-semibold uppercase tracking-wide text-slate-600">Rows</label>
                  <select
                    value={rowsPerPage}
                    onChange={(e) => {
                      setRowsPerPage(Number(e.target.value) || 25);
                      setCurrentPage(1);
                    }}
                    className="rounded-lg border border-cyan-100 bg-white px-2 py-1 text-xs text-slate-900"
                  >
                    <option value={10}>10</option>
                    <option value={25}>25</option>
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                  </select>
                </div>
              </div>
              <div className="overflow-x-auto rounded-2xl border border-cyan-100">
              <table className="min-w-full text-sm text-left text-slate-700 bg-white">
                <thead className="bg-cyan-50/70 text-slate-700">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Date & Time</th>
                    <th className="px-3 py-2 font-semibold">Route</th>
                    <th className="px-3 py-2 font-semibold">Field Officer</th>
                    <th className="px-3 py-2 font-semibold">Loan ID</th>
                    <th className="px-3 py-2 font-semibold">Loan Code</th>
                    <th className="px-3 py-2 font-semibold">Customer</th>
                    <th className="px-3 py-2 font-semibold">Payment Type</th>
                    <th className="px-3 py-2 font-semibold">Reference</th>
                    <th className="px-3 py-2 font-semibold">Collected</th>
                    <th className="px-3 py-2 font-semibold">Capital</th>
                    <th className="px-3 py-2 font-semibold">Interest</th>
                    <th className="px-3 py-2 font-semibold">Penalty</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedTransactionRows.map((row) => (
                    <tr key={row.id} className="border-b border-cyan-100 last:border-b-0 hover:bg-cyan-50/40 transition-colors">
                      <td className="px-3 py-2">{formatDateTime(row.date)}</td>
                      <td className="px-3 py-2">{row.routeName}</td>
                      <td className="px-3 py-2">{row.fieldOfficer}</td>
                      <td className="px-3 py-2">{row.loanId || '-'}</td>
                      <td className="px-3 py-2 font-semibold text-slate-900">{row.customerNo}</td>
                      <td className="px-3 py-2">{row.customerName}</td>
                      <td className="px-3 py-2 capitalize">{row.paymentType}</td>
                      <td className="px-3 py-2">{row.reference}</td>
                      <td className="px-3 py-2 font-semibold text-emerald-700">{formatMoney(row.collected)}</td>
                      <td className="px-3 py-2">{formatMoney(row.capital)}</td>
                      <td className="px-3 py-2">{formatMoney(row.interest)}</td>
                      <td className="px-3 py-2">{formatMoney(row.penalty)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <p className="text-xs text-slate-600">
                  Page {currentPage} of {transactionTotalPages}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                    disabled={currentPage <= 1}
                    className="rounded-lg border border-cyan-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    onClick={() => setCurrentPage((prev) => Math.min(transactionTotalPages, prev + 1))}
                    disabled={currentPage >= transactionTotalPages}
                    className="rounded-lg border border-cyan-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Next
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
        )}
        {!showOfficerSummarySection && !showTransactionDetailsSection && visibleSummaryCards.length === 0 && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            All widgets on this page are hidden. Use "Restore Hidden Widgets" on dashboard to show them again.
          </div>
        )}
      </div>
      {widgetNotice.open && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/35 backdrop-blur-sm" onClick={() => setWidgetNotice({ open: false, title: '', message: '' })} />
          <div className="relative w-full max-w-sm rounded-2xl border border-cyan-100 bg-white p-5 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">{widgetNotice.title}</h3>
            <p className="mt-2 text-sm text-slate-600">{widgetNotice.message}</p>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setWidgetNotice({ open: false, title: '', message: '' })}
                className="rounded-lg bg-cyan-600 px-4 py-2 text-sm font-semibold text-white hover:bg-cyan-700"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
