'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import axios from 'axios';
import { getApiBaseUrl, getBackendOrigin } from '@/lib/api';
import { addSoftwareCreditFooter } from '@/lib/softwareCredit';
import { localDateString } from '@/lib/localDate';
import { WidgetCloseGate } from '@/lib/useWidgetsFixed';
import { useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

type LoanRow = {
  loan_code?: string | null;
  customer_no?: string | null;
  customer_name?: string | null;
  field_officer?: string | null;
  installment_amount?: number | string | null;
  loan_scope?: string | null;
  mf_loan_product_id?: number | string | null;
  loan_product?: {
    id?: number | string;
    name?: string | null;
  } | null;
  refund_option?: string | null;
  status?: string | null;
  route?: {
    id?: number | string;
    name?: string | null;
    code?: string | null;
  } | null;
  center?: {
    id?: number | string;
    name?: string | null;
    code?: string | null;
    meeting_day?: string | null;
  } | null;
  group?: {
    id?: number | string;
    name?: string | null;
    code?: string | null;
  } | null;
};

type CollectionRow = {
  id: number;
  mf_loan_request_id: number | string;
  collection_date?: string | null;
  created_at?: string | null;
  collected_amount?: number | string;
  capital_amount?: number | string;
  interest_amount?: number | string;
  penalty_amount?: number | string;
  correction_amount?: number | string;
  payment_type?: string | null;
  payment_reference?: string | null;
  loan_request?: LoanRow | null;
};

type ReportRow = {
  id: number;
  date: string;
  loanCode: string;
  customerNo: string;
  customerName: string;
  fieldOfficer: string;
  routeName: string;
  centerName: string;
  groupName: string;
  productName: string;
  meetingDay: string;
  loanStatus: string;
  loanTotalInstallment: number;
  collected: number;
  capital: number;
  interest: number;
  penalty: number;
  correction: number;
  breakdownGap: number;
  paymentType: string;
  reference: string;
};

const API_BASE = getApiBaseUrl();

export default function MicrofinanceCollectionReportPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const branchId = searchParams.get('branch_id') || '';
  const normalizedBranchId = branchId.trim().toLowerCase();
  const isAllBranchScope = normalizedBranchId === '' || normalizedBranchId === 'all';
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [loadingWidgets, setLoadingWidgets] = useState(true);
  const [hiddenWidgetKeys, setHiddenWidgetKeys] = useState<Set<string>>(new Set());
  const [widgetNotice, setWidgetNotice] = useState<{ open: boolean; title: string; message: string }>({
    open: false,
    title: '',
    message: '',
  });
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [routeFilter, setRouteFilter] = useState('all');
  const [centerFilter, setCenterFilter] = useState('all');
  const [officerFilter, setOfficerFilter] = useState('all');
  const [paymentTypeFilter, setPaymentTypeFilter] = useState('all');
  const [productFilter, setProductFilter] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [selectedBranchScopeId, setSelectedBranchScopeId] = useState('');

  useEffect(() => {
    if (/^\d+$/.test(normalizedBranchId) && Number(normalizedBranchId) > 0) {
      setSelectedBranchScopeId(String(Number(normalizedBranchId)));
    }
  }, [normalizedBranchId]);

  const handleBranchScopeChange = (scope: 'all' | 'selected') => {
    const params = new URLSearchParams(searchParams.toString());

    if (scope === 'all') {
      params.set('branch_id', 'all');
    } else if (selectedBranchScopeId !== '') {
      params.set('branch_id', selectedBranchScopeId);
    } else {
      params.delete('branch_id');
    }

    const query = params.toString();
    router.replace(query ? `/dashboard/microfinance/reports/collection?${query}` : '/dashboard/microfinance/reports/collection');
  };


  const fetchWidgetPreferences = async (authToken: string) => {
    setLoadingWidgets(true);
    try {
      const response = await axios.get(`${API_BASE}/dashboard/widgets`, {
        headers: {
          Authorization: `Bearer ${authToken}`,
          Accept: 'application/json',
        },
      });
      const list = Array.isArray(response.data?.widgets) ? response.data.widgets : [];
      const nextHidden = new Set<string>();
      for (const row of list) {
        const key = String(row?.widget_key || '').trim();
        if (!key.startsWith('mf_collection_widget_')) continue;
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
        {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
          },
        }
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
        message: 'Failed to hide this item. Please try again.',
      });
    }
  };

  const handleBack = () => router.back();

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

        const mapped: ReportRow[] = collections
          .map((collection) => {
            const loanId = Number(collection.mf_loan_request_id || 0);
            const loan = collection.loan_request || null;
            const routeName = String(loan?.route?.name || 'Unassigned Route');
            const centerName = String(loan?.center?.name || 'Unassigned Center');
            const groupName = String(loan?.group?.name || 'Unassigned Group');
            const loanScope = String(loan?.loan_scope || '').trim().toLowerCase();
            const scopeLabel = loanScope ? loanScope.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()) : 'Center Loan';
            // The real loan product; older loans without a product show their loan scope.
            const productName = String(loan?.loan_product?.name || '').trim() || scopeLabel;
            const collected = Number(collection.collected_amount || 0);
            const capital = Number(collection.capital_amount || 0);
            const interest = Number(collection.interest_amount || 0);
            const penalty = Number(collection.penalty_amount || 0);
            const correction = Number(collection.correction_amount || 0);
            const installmentAmount = Number(loan?.installment_amount || 0);
            const breakdownGap = Number((collected - (capital + interest + penalty + correction)).toFixed(2));

            return {
              id: Number(collection.id),
              date: String(collection.collection_date || collection.created_at || ''),
              loanCode: String(loan?.loan_code || '').trim() || `LR-${loanId || 0}`,
              customerNo: String(loan?.customer_no || '-'),
              customerName: String(loan?.customer_name || '-'),
              fieldOfficer: String(loan?.field_officer || 'Unassigned'),
              routeName,
              centerName,
              groupName,
              productName,
              meetingDay: String(loan?.center?.meeting_day || '-'),
              loanStatus: String(loan?.status || '-'),
              loanTotalInstallment: Number.isFinite(installmentAmount) ? installmentAmount : 0,
              collected,
              capital,
              interest,
              penalty,
              correction,
              breakdownGap,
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

  const routeOptions = useMemo(() => Array.from(new Set(rows.map((row) => row.routeName))).sort((a, b) => a.localeCompare(b)), [rows]);
  const centerOptions = useMemo(() => Array.from(new Set(rows.map((row) => row.centerName))).sort((a, b) => a.localeCompare(b)), [rows]);
  const officerOptions = useMemo(() => Array.from(new Set(rows.map((row) => row.fieldOfficer))).sort((a, b) => a.localeCompare(b)), [rows]);
  const productOptions = useMemo(() => Array.from(new Set(rows.map((row) => row.productName))).sort((a, b) => a.localeCompare(b)), [rows]);
  const paymentTypeOptions = useMemo(() => Array.from(new Set(rows.map((row) => row.paymentType))).sort((a, b) => a.localeCompare(b)), [rows]);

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

      if (routeFilter !== 'all' && row.routeName !== routeFilter) {
        return false;
      }

      if (centerFilter !== 'all' && row.centerName !== centerFilter) {
        return false;
      }

      if (officerFilter !== 'all' && row.fieldOfficer !== officerFilter) {
        return false;
      }

      if (paymentTypeFilter !== 'all' && row.paymentType !== paymentTypeFilter) {
        return false;
      }

      if (productFilter !== 'all' && row.productName !== productFilter) {
        return false;
      }

      return true;
    });
  }, [rows, fromDate, toDate, routeFilter, centerFilter, officerFilter, paymentTypeFilter, productFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [fromDate, toDate, routeFilter, centerFilter, officerFilter, paymentTypeFilter, productFilter, rows.length, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, safePage, pageSize]);

  const pageStart = filteredRows.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const pageEnd = Math.min(safePage * pageSize, filteredRows.length);

  const summary = useMemo(() => {
    let totalCollected = 0;
    let totalCapital = 0;
    let totalInterest = 0;
    let totalPenalty = 0;
    let totalCorrection = 0;
    let totalBreakdownGap = 0;

    const today = localDateString();
    let todayCollected = 0;

    const officers = new Set<string>();
    const routes = new Set<string>();
    const centers = new Set<string>();
    const products = new Set<string>();
    const qualityIssueRows = new Set<number>();

    filteredRows.forEach((row) => {
      totalCollected += row.collected;
      totalCapital += row.capital;
      totalInterest += row.interest;
      totalPenalty += row.penalty;
      totalCorrection += row.correction;
      totalBreakdownGap += row.breakdownGap;

      if (String(row.date).slice(0, 10) === today) {
        todayCollected += row.collected;
      }

      if (row.fieldOfficer && row.fieldOfficer !== 'Unassigned') {
        officers.add(row.fieldOfficer);
      }

      if (row.routeName && !row.routeName.includes('Unassigned')) {
        routes.add(row.routeName);
      }

      if (row.centerName && !row.centerName.includes('Unassigned')) {
        centers.add(row.centerName);
      }

      if (row.productName) {
        products.add(row.productName);
      }

      if (Math.abs(row.breakdownGap) > 0.02) {
        qualityIssueRows.add(row.id);
      }
    });

    return {
      totalCollected,
      totalCapital,
      totalInterest,
      totalPenalty,
      totalCorrection,
      totalBreakdownGap,
      todayCollected,
      transactionCount: filteredRows.length,
      officerCount: officers.size,
      routeCount: routes.size,
      centerCount: centers.size,
      productCount: products.size,
      qualityIssueCount: qualityIssueRows.size,
      averageTicket: filteredRows.length > 0 ? totalCollected / filteredRows.length : 0,
    };
  }, [filteredRows]);

  const summaryCards = [
    { key: 'mf_collection_widget_summary_transactions', label: 'Transactions', value: String(summary.transactionCount), style: 'text-slate-900' },
    {
      key: 'mf_collection_widget_summary_total_collected',
      label: 'Total Collected',
      value: new Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR', maximumFractionDigits: 2 }).format(summary.totalCollected),
      style: 'text-emerald-700',
    },
    {
      key: 'mf_collection_widget_summary_capital',
      label: 'Capital',
      value: new Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR', maximumFractionDigits: 2 }).format(summary.totalCapital),
      style: 'text-slate-900',
    },
    {
      key: 'mf_collection_widget_summary_interest',
      label: 'Interest',
      value: new Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR', maximumFractionDigits: 2 }).format(summary.totalInterest),
      style: 'text-slate-900',
    },
    {
      key: 'mf_collection_widget_summary_penalty',
      label: 'Penalty',
      value: new Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR', maximumFractionDigits: 2 }).format(summary.totalPenalty),
      style: 'text-rose-700',
    },
    {
      key: 'mf_collection_widget_summary_today_officers',
      label: 'Today / Officers / Routes',
      value: `${new Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR', maximumFractionDigits: 2 }).format(summary.todayCollected)} / ${summary.officerCount} / ${summary.routeCount}`,
      style: 'text-cyan-800',
    },
    {
      key: 'mf_collection_widget_summary_avg_ticket',
      label: 'Avg Ticket / Centers',
      value: `${new Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR', maximumFractionDigits: 2 }).format(summary.averageTicket)} / ${summary.centerCount}`,
      style: 'text-indigo-700',
    },
    {
      key: 'mf_collection_widget_summary_quality',
      label: 'Data Quality Alerts',
      value: `${summary.qualityIssueCount} issue(s)`,
      style: summary.qualityIssueCount > 0 ? 'text-rose-700' : 'text-emerald-700',
    },
  ];
  const visibleSummaryCards = summaryCards.filter((card) => !hiddenWidgetKeys.has(card.key));
  const showHeaderBack = !hiddenWidgetKeys.has('mf_collection_widget_header_back');
  const showToolbar = !hiddenWidgetKeys.has('mf_collection_widget_toolbar');
  const showMobileCards = !hiddenWidgetKeys.has('mf_collection_widget_mobile_cards');
  const tableColumns = [
    { key: 'date', label: 'Date & Time' },
    { key: 'loanCode', label: 'Loan Code' },
    { key: 'product', label: 'Product' },
    { key: 'route', label: 'Route' },
    { key: 'center', label: 'Center' },
    { key: 'customerNo', label: 'Customer No' },
    { key: 'customer', label: 'Customer' },
    { key: 'fieldOfficer', label: 'Field Officer' },
    { key: 'loanStatus', label: 'Loan Status' },
    { key: 'loanTotalInstallment', label: 'Installment Amount' },
    { key: 'paymentType', label: 'Payment Type' },
    { key: 'reference', label: 'Reference' },
    { key: 'collected', label: 'Collected' },
    { key: 'capital', label: 'Capital' },
    { key: 'interest', label: 'Interest' },
    { key: 'penalty', label: 'Penalty' },
    { key: 'correction', label: 'Correction' },
    { key: 'gap', label: 'Gap' },
  ];
  const visibleTableColumns = tableColumns.filter((column) => !hiddenWidgetKeys.has(`mf_collection_widget_col_${column.key}`));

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

  const getReportFileDate = () => localDateString();

  const handleDownloadCsv = () => {
    const headers = [
      'Date & Time',
      'Loan Code',
      'Product',
      'Route',
      'Center',
      'Group',
      'Customer No',
      'Customer',
      'Field Officer',
      'Loan Status',
      'Installment Amount',
      'Payment Type',
      'Reference',
      'Collected',
      'Capital',
      'Interest',
      'Penalty',
      'Correction',
      'Breakdown Gap',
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
      row.loanCode,
      row.productName,
      row.routeName,
      row.centerName,
      row.groupName,
      row.customerNo,
      row.customerName,
      row.fieldOfficer,
      row.loanStatus,
      formatMoney(row.loanTotalInstallment),
      row.paymentType,
      row.reference,
      formatMoney(row.collected),
      formatMoney(row.capital),
      formatMoney(row.interest),
      formatMoney(row.penalty),
      formatMoney(row.correction),
      formatMoney(row.breakdownGap),
    ]);

    const csv = [headers, ...body].map((line) => line.map(escapeCsv).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `collection-report-${getReportFileDate()}.csv`;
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

    doc.setFontSize(16);
    doc.text('Micro Finance Collection Report', 40, 40);
    doc.setFontSize(10);
    doc.text(`${dateFilterText} | Generated: ${generatedAt}`, 40, 58);

    autoTable(doc, {
      startY: 72,
      head: [[
        'Date & Time',
        'Loan Code',
        'Product',
        'Route',
        'Center',
        'Customer No',
        'Customer',
        'Field Officer',
        'Installment Amount',
        'Payment Type',
        'Reference',
        'Collected',
        'Capital',
        'Interest',
        'Penalty',
        'Gap',
      ]],
      body: filteredRows.map((row) => [
        formatDateTime(row.date),
        row.loanCode,
        row.productName,
        row.routeName,
        row.centerName,
        row.customerNo,
        row.customerName,
        row.fieldOfficer,
        formatMoney(row.loanTotalInstallment),
        row.paymentType,
        row.reference,
        formatMoney(row.collected),
        formatMoney(row.capital),
        formatMoney(row.interest),
        formatMoney(row.penalty),
        formatMoney(row.breakdownGap),
      ]),
      styles: {
        fontSize: 8,
        cellPadding: 4,
      },
      headStyles: {
        fillColor: [8, 145, 178],
        textColor: [255, 255, 255],
      },
      alternateRowStyles: {
        fillColor: [241, 250, 252],
      },
      margin: { left: 24, right: 24, top: 72, bottom: 24 },
      theme: 'striped',
    });

    addSoftwareCreditFooter(doc);
    doc.save(`collection-report-${getReportFileDate()}.pdf`);
  };

  if (!token || loading || loadingWidgets) {
    return (
      <PageSkeleton />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 px-3 py-4 sm:px-4 sm:py-6 md:px-6 relative overflow-hidden">
      

      <div className="relative z-10 max-w-none mx-auto space-y-6">
        <div className="bg-white rounded-lg border border-slate-200 shadow-sm p-6 md:p-7">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div>
              <span className="inline-flex items-center gap-2 text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Reports Desk
              </span>
              <h1 className="text-slate-900 mt-3 text-xl font-semibold">Micro Finance Collection Report</h1>
              <p className="text-sm sm:text-base text-slate-600 mt-2 max-w-2xl">Period-wise collection performance with capital, interest, and penalty breakdown.</p>
              <p className="text-xs sm:text-sm text-cyan-700 mt-2 font-semibold">
                Scope: {isAllBranchScope ? 'All Branches' : `Branch ${selectedBranchScopeId || branchId}`}
              </p>
            </div>
            {showHeaderBack && (
              <div className="relative">
                <WidgetCloseGate>
<button
                  type="button"
                  onClick={() => void hideWidget('mf_collection_widget_header_back')}
                  className="absolute -top-2 -left-2 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600"
                  aria-label="Hide back button"
                >
                  ×
                </button>
</WidgetCloseGate>
                <button
                  onClick={handleBack}
                  className="px-4 py-2.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold border border-slate-200 shadow-sm w-full sm:w-auto"
                >
                  Back
                </button>
                </div>
              )}
              {!showMobileCards && (
                <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 lg:hidden">
                  Mobile cards are hidden. Restore from dashboard with admin approval.
                </div>
              )}
          </div>

          <div className="mt-5 h-1.5 w-40 rounded-full bg-cyan-500"></div>

          <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            {visibleSummaryCards.map((card) => (
              <div key={card.key} className="relative overflow-hidden rounded-lg border border-cyan-100 bg-white p-4 shadow-sm">
                <WidgetCloseGate>
<button
                  type="button"
                  onClick={() => void hideWidget(card.key)}
                  className="absolute right-3 top-3 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600"
                  aria-label={`Hide ${card.label} card`}
                >
                  ×
                </button>
</WidgetCloseGate>
                <p className="mt-2 text-[11px] uppercase tracking-wide text-slate-500">{card.label}</p>
                <p className={`text-sm sm:text-base font-bold mt-1 break-words [overflow-wrap:anywhere] ${card.style}`}>
                  {card.value}
                </p>
              </div>
            ))}
          {visibleSummaryCards.length === 0 && (
            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              All summary cards are hidden. Restore from dashboard with admin approval.
            </div>
          )}
          </div>
        </div>

        <div className="bg-white rounded-lg border border-cyan-100 shadow-sm p-4 md:p-5">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h2 className="text-lg font-bold text-slate-900">Collection Transactions</h2>
            {showToolbar && (
              <div className="relative flex flex-col sm:flex-row sm:items-end gap-2 w-full lg:w-auto lg:flex-wrap">
              <WidgetCloseGate>
<button
                type="button"
                onClick={() => void hideWidget('mf_collection_widget_toolbar')}
                className="absolute -top-2 -left-2 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600"
                aria-label="Hide toolbar"
              >
                ×
              </button>
</WidgetCloseGate>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2 w-full lg:w-auto">
                <div>
                  <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Branch Scope</label>
                  <select
                    value={isAllBranchScope ? 'all' : 'selected'}
                    onChange={(e) => handleBranchScopeChange(e.target.value === 'all' ? 'all' : 'selected')}
                    className="mt-1 w-full px-3 py-2.5 rounded-lg border border-cyan-100 bg-white text-sm text-slate-900"
                  >
                    <option value="all">All Branches</option>
                    <option value="selected" disabled={selectedBranchScopeId === ''}>
                      {selectedBranchScopeId !== '' ? `Branch ${selectedBranchScopeId}` : 'Selected Branch'}
                    </option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">From Date</label>
                  <input
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                    className="mt-1 w-full px-3 py-2.5 rounded-lg border border-cyan-100 bg-white text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">To Date</label>
                  <input
                    type="date"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                    className="mt-1 w-full px-3 py-2.5 rounded-lg border border-cyan-100 bg-white text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Route</label>
                  <select
                    value={routeFilter}
                    onChange={(e) => setRouteFilter(e.target.value)}
                    className="mt-1 w-full px-3 py-2.5 rounded-lg border border-cyan-100 bg-white text-sm text-slate-900"
                  >
                    <option value="all">All Routes</option>
                    {routeOptions.map((option) => (
                      <option key={option} value={option}>{option}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Center</label>
                  <select
                    value={centerFilter}
                    onChange={(e) => setCenterFilter(e.target.value)}
                    className="mt-1 w-full px-3 py-2.5 rounded-lg border border-cyan-100 bg-white text-sm text-slate-900"
                  >
                    <option value="all">All Centers</option>
                    {centerOptions.map((option) => (
                      <option key={option} value={option}>{option}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Officer</label>
                  <select
                    value={officerFilter}
                    onChange={(e) => setOfficerFilter(e.target.value)}
                    className="mt-1 w-full px-3 py-2.5 rounded-lg border border-cyan-100 bg-white text-sm text-slate-900"
                  >
                    <option value="all">All Officers</option>
                    {officerOptions.map((option) => (
                      <option key={option} value={option}>{option}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Loan Product</label>
                  <select
                    value={productFilter}
                    onChange={(e) => setProductFilter(e.target.value)}
                    className="mt-1 w-full px-3 py-2.5 rounded-lg border border-cyan-100 bg-white text-sm text-slate-900"
                  >
                    <option value="all">All Loan Products</option>
                    {productOptions.map((option) => (
                      <option key={option} value={option}>{option}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Payment Type</label>
                  <select
                    value={paymentTypeFilter}
                    onChange={(e) => setPaymentTypeFilter(e.target.value)}
                    className="mt-1 w-full px-3 py-2.5 rounded-lg border border-cyan-100 bg-white text-sm text-slate-900"
                  >
                    <option value="all">All Payment Types</option>
                    {paymentTypeOptions.map((option) => (
                      <option key={option} value={option}>{option}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => {
                    setFromDate('');
                    setToDate('');
                    setRouteFilter('all');
                    setCenterFilter('all');
                    setOfficerFilter('all');
                    setPaymentTypeFilter('all');
                    setProductFilter('all');
                  }}
                  className="px-3 py-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold"
                >
                  Reset
                </button>
                <button
                  type="button"
                  onClick={handleDownloadCsv}
                  className="px-3 py-2.5 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-800 text-sm font-semibold border border-emerald-200"
                >
                  Download CSV
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  className="px-3 py-2.5 rounded-lg bg-cyan-100 hover:bg-cyan-200 text-cyan-800 text-sm font-semibold border border-cyan-200"
                >
                  Download PDF
                </button>
              </div>
              </div>
            )}
          {!showToolbar && (
            <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              Toolbar controls are hidden. Restore from dashboard with admin approval.
            </div>
          )}

          <div className="mt-3 rounded-lg border border-cyan-100 bg-cyan-50/80 px-3 py-2 text-xs sm:text-sm text-slate-600">
            Showing <span className="font-bold text-slate-800">{pageStart}-{pageEnd}</span> of <span className="font-bold text-slate-800">{filteredRows.length}</span> transaction(s)
            {fromDate || toDate ? ` for ${fromDate || 'Start'} to ${toDate || 'End'}` : ' for all dates'}.
          </div>

          <div className="mt-3 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
            <div className="rounded-lg border border-cyan-100 bg-white p-3">
              <p className="text-[11px] uppercase tracking-wide text-slate-500">Portfolio Mix</p>
              <p className="mt-1 text-sm font-semibold text-slate-900">{summary.productCount} product segment(s)</p>
            </div>
            <div className="rounded-lg border border-cyan-100 bg-white p-3">
              <p className="text-[11px] uppercase tracking-wide text-slate-500">Geographic Coverage</p>
              <p className="mt-1 text-sm font-semibold text-slate-900">{summary.routeCount} routes / {summary.centerCount} centers</p>
            </div>
            <div className="rounded-lg border border-cyan-100 bg-white p-3">
              <p className="text-[11px] uppercase tracking-wide text-slate-500">Transaction Integrity Gap</p>
              <p className={`mt-1 text-sm font-semibold ${Math.abs(summary.totalBreakdownGap) > 0.02 ? 'text-rose-700' : 'text-emerald-700'}`}>
                {formatMoney(summary.totalBreakdownGap)}
              </p>
            </div>
            <div className="rounded-lg border border-cyan-100 bg-white p-3">
              <p className="text-[11px] uppercase tracking-wide text-slate-500">Data Accuracy Flags</p>
              <p className={`mt-1 text-sm font-semibold ${summary.qualityIssueCount > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                {summary.qualityIssueCount} row(s)
              </p>
            </div>
          </div>

          {filteredRows.length === 0 ? (
            <div className="mt-4 rounded-lg border border-cyan-100 bg-cyan-100/60 p-8 text-sm text-slate-700 text-center">
              No collection data found for selected period.
            </div>
          ) : (
            <>
              {showMobileCards && (
                <div className="relative mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 lg:hidden">
                <WidgetCloseGate>
<button
                  type="button"
                  onClick={() => void hideWidget('mf_collection_widget_mobile_cards')}
                  className="absolute -top-2 -left-2 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600"
                  aria-label="Hide mobile cards"
                >
                  ×
                </button>
</WidgetCloseGate>
                {paginatedRows.map((row) => (
                  <div
                    key={row.id}
                    className="rounded-lg border border-cyan-100 bg-white p-4 shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs uppercase tracking-wide text-slate-500">Date & Time</p>
                        <p className="text-sm font-semibold text-slate-900">{formatDateTime(row.date)}</p>
                      </div>
                      <span className="rounded-full bg-cyan-50 border border-cyan-100 px-2 py-0.5 text-[11px] font-semibold text-cyan-700">
                        {row.loanCode}
                      </span>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                      <p className="text-slate-500">Loan Code</p>
                      <p className="font-semibold text-slate-900 text-right">{row.loanCode}</p>

                      <p className="text-slate-500">Product</p>
                      <p className="font-semibold text-slate-900 text-right">{row.productName}</p>

                      <p className="text-slate-500">Route / Center</p>
                      <p className="font-semibold text-slate-900 text-right">{row.routeName} / {row.centerName}</p>

                      <p className="text-slate-500">Customer No</p>
                      <p className="font-semibold text-slate-900 text-right">{row.customerNo}</p>

                      <p className="text-slate-500">Customer</p>
                      <p className="font-semibold text-slate-900 text-right">{row.customerName}</p>

                      <p className="text-slate-500">Officer</p>
                      <p className="text-slate-800 text-right">{row.fieldOfficer}</p>

                      <p className="text-slate-500">Loan Status</p>
                      <p className="text-slate-800 text-right capitalize">{row.loanStatus.replace(/_/g, ' ')}</p>

                      <p className="text-slate-500">Installment Amount</p>
                      <p className="text-slate-800 text-right">{formatMoney(row.loanTotalInstallment)}</p>

                      <p className="text-slate-500">Payment</p>
                      <p className="capitalize text-slate-800 text-right">{row.paymentType}</p>

                      <p className="text-slate-500">Reference</p>
                      <p className="text-slate-800 text-right break-words [overflow-wrap:anywhere]">{row.reference}</p>
                    </div>

                    <div className="mt-3 rounded-lg border border-cyan-100 bg-cyan-50/40 p-3 grid grid-cols-2 gap-2 text-sm">
                      <div>
                        <p className="text-[11px] uppercase tracking-wide text-slate-500">Collected</p>
                        <p className="font-bold text-emerald-700">{formatMoney(row.collected)}</p>
                      </div>
                      <div>
                        <p className="text-[11px] uppercase tracking-wide text-slate-500">Capital</p>
                        <p className="font-semibold text-slate-900">{formatMoney(row.capital)}</p>
                      </div>
                      <div>
                        <p className="text-[11px] uppercase tracking-wide text-slate-500">Interest</p>
                        <p className="font-semibold text-slate-900">{formatMoney(row.interest)}</p>
                      </div>
                      <div>
                        <p className="text-[11px] uppercase tracking-wide text-slate-500">Penalty</p>
                        <p className="font-semibold text-rose-700">{formatMoney(row.penalty)}</p>
                      </div>
                      <div>
                        <p className="text-[11px] uppercase tracking-wide text-slate-500">Correction</p>
                        <p className="font-semibold text-slate-900">{formatMoney(row.correction)}</p>
                      </div>
                      <div>
                        <p className="text-[11px] uppercase tracking-wide text-slate-500">Gap</p>
                        <p className={`font-semibold ${Math.abs(row.breakdownGap) > 0.02 ? 'text-rose-700' : 'text-emerald-700'}`}>{formatMoney(row.breakdownGap)}</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              )}

              <div className="mt-4 overflow-x-auto rounded-lg border border-cyan-100 hidden lg:block">
                <table className="min-w-full text-sm text-left text-slate-700 bg-white">
                  <thead className="bg-cyan-50/70 text-slate-700 sticky top-0">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Date & Time</th>
                      <th className="px-3 py-2 font-semibold">Loan Code</th>
                      <th className="px-3 py-2 font-semibold">Product</th>
                      <th className="px-3 py-2 font-semibold">Route</th>
                      <th className="px-3 py-2 font-semibold">Center</th>
                      <th className="px-3 py-2 font-semibold">Customer No</th>
                      <th className="px-3 py-2 font-semibold">Customer</th>
                      <th className="px-3 py-2 font-semibold">Field Officer</th>
                      <th className="px-3 py-2 font-semibold">Loan Status</th>
                      <th className="px-3 py-2 font-semibold">Installment Amount</th>
                      <th className="px-3 py-2 font-semibold">Payment Type</th>
                      <th className="px-3 py-2 font-semibold">Reference</th>
                      <th className="px-3 py-2 font-semibold">Collected</th>
                      <th className="px-3 py-2 font-semibold">Capital</th>
                      <th className="px-3 py-2 font-semibold">Interest</th>
                      <th className="px-3 py-2 font-semibold">Penalty</th>
                      <th className="px-3 py-2 font-semibold">Correction</th>
                      <th className="px-3 py-2 font-semibold">Gap</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedRows.map((row) => (
                      <tr key={row.id} className="border-b border-cyan-100 last:border-b-0 hover:bg-cyan-50/40 transition-colors">
                        <td className="px-3 py-2">{formatDateTime(row.date)}</td>
                        <td className="px-3 py-2 font-semibold text-slate-900">{row.loanCode}</td>
                        <td className="px-3 py-2">{row.productName}</td>
                        <td className="px-3 py-2">{row.routeName}</td>
                        <td className="px-3 py-2">{row.centerName}</td>
                        <td className="px-3 py-2">{row.customerNo}</td>
                        <td className="px-3 py-2">{row.customerName}</td>
                        <td className="px-3 py-2">{row.fieldOfficer}</td>
                        <td className="px-3 py-2 capitalize">{row.loanStatus.replace(/_/g, ' ')}</td>
                        <td className="px-3 py-2">{formatMoney(row.loanTotalInstallment)}</td>
                        <td className="px-3 py-2 capitalize">{row.paymentType}</td>
                        <td className="px-3 py-2">{row.reference}</td>
                        <td className="px-3 py-2 font-semibold text-emerald-700">{formatMoney(row.collected)}</td>
                        <td className="px-3 py-2">{formatMoney(row.capital)}</td>
                        <td className="px-3 py-2">{formatMoney(row.interest)}</td>
                        <td className="px-3 py-2">{formatMoney(row.penalty)}</td>
                        <td className="px-3 py-2">{formatMoney(row.correction)}</td>
                        <td className={`px-3 py-2 font-semibold ${Math.abs(row.breakdownGap) > 0.02 ? 'text-rose-700' : 'text-emerald-700'}`}>{formatMoney(row.breakdownGap)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-3 flex items-center justify-between gap-3 text-sm text-slate-600">
                <p>
                  Page {safePage} of {totalPages}
                </p>
                <div className="flex items-center gap-2">
                  <label className="text-xs uppercase tracking-wide text-slate-500">Rows</label>
                  <select
                    value={pageSize}
                    onChange={(e) => setPageSize(Number(e.target.value))}
                    className="rounded-lg border border-cyan-100 bg-white px-2 py-1.5 text-xs text-black"
                  >
                    <option value={10}>10</option>
                    <option value={15}>15</option>
                    <option value={25}>25</option>
                    <option value={50}>50</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                    disabled={safePage <= 1}
                    className="rounded-lg border border-cyan-100 px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-50"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                    disabled={safePage >= totalPages}
                    className="rounded-lg border border-cyan-100 px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-50"
                  >
                    Next
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
    </div>
  );
}
