'use client';

import axios from 'axios';
import { getApiBaseUrl } from '@/lib/api';
import { addSoftwareCreditFooter } from '@/lib/softwareCredit';
import { localDateString } from '@/lib/localDate';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';

type IssuedLoanRow = {
  id: number;
  branchId: number;
  loanCode: string;
  customerNo: string;
  customerName: string;
  fieldOfficer: string;
  routeName: string;
  centerName: string;
  groupName: string;
  status: string;
  issueAmount: number;
  refundableAmount: number;
  totalPaidAmount: number;
  outstandingAmount: number;
  // Stored arrears_balance: positive = customer owes, negative = paid ahead. Paid off (released) = 0.
  arrearsAmount: number;
  lastPayDate: string;
  issueDate: string;
};

type CollectionRow = {
  id: number;
  mf_loan_request_id: number | string;
  invoice_no?: string | null;
  collection_date?: string | null;
  created_at?: string | null;
  collected_amount?: number | string | null;
  capital_amount?: number | string | null;
  interest_amount?: number | string | null;
  penalty_amount?: number | string | null;
  payment_type?: string | null;
  payment_reference?: string | null;
};

type ExtraChargeApiRow = {
  id?: number | string | null;
  charge_date?: string | null;
  charge_type?: string | null;
  title?: string | null;
  reference_no?: string | null;
  extra_charges?: number | string | null;
  amount?: number | string | null;
};

type LoanApiRow = {
  id?: number | string | null;
  branch_id?: number | string | null;
  loan_code?: string | null;
  customer_no?: string | null;
  customer_name?: string | null;
  field_officer?: string | null;
  route_name?: string | null;
  route?: { name?: string | null } | null;
  center?: { name?: string | null } | null;
  group?: { name?: string | null } | null;
  status?: string | null;
  net_disbursed_amount?: number | string | null;
  loan_amount?: number | string | null;
  refundable_amount?: number | string | null;
  total_paid_amount?: number | string | null;
  collections_sum_collected_amount?: number | string | null;
  arrears_balance?: number | string | null;
  last_pay_date?: string | null;
  loan_request_date?: string | null;
  created_at?: string | null;
};

/** GET /api/microfinance/loan-requests/{id}/payment-timeline (LoanRequestController::paymentTimeline). */
type TimelineLine = {
  key: string;
  kind: 'due' | 'payment';
  date: string;
  installment_no: number | null;
  installment_amount: number | null;
  arrears_added: number | null;
  arrears_balance: number;
  balance: number;
  status: 'not_paid' | 'covered' | 'paid_later' | null;
  late_days: number | null;
  unpaid_amount?: number;
  collection_id?: number;
  paid?: number;
  capital?: number;
  interest?: number;
  penalty?: number;
  discount?: number;
  payment_type?: string | null;
};

type LoanTimeline = {
  as_of: string;
  grace_days: number;
  schedule_found: boolean;
  refundable: number;
  total_paid: number;
  settlement_discount: number;
  installments_due: number;
  installments_total: number;
  balance_now: number;
  arrears_now: number;
  stored_arrears: number;
  next_due: { installment_no: number; date: string; amount: number } | null;
  schedule_end_date: string | null;
  lines: TimelineLine[];
};

type HistoryRow = {
  id: string;
  date: string;
  invoiceNo: string;
  loanId: number;
  loanCode: string;
  customerNo: string;
  customerName: string;
  fieldOfficer: string;
  collected: number;
  capital: number;
  interest: number;
  penalty: number;
  extraCharges: number;
  paymentType: string;
  reference: string;
};

type JsPdfCtor = new (options?: { orientation?: 'portrait' | 'landscape'; unit?: string; format?: string }) => {
  setFontSize: (size: number) => void;
  text: (text: string, x: number, y: number) => void;
  save: (fileName: string) => void;
  lastAutoTable?: { finalY?: number };
};

type JsPdfAutoTable = (
  doc: InstanceType<JsPdfCtor>,
  options: {
    startY?: number;
    head: string[][];
    body: Array<Array<string | number>>;
    styles?: Record<string, unknown>;
    headStyles?: Record<string, unknown>;
    columnStyles?: Record<number, Record<string, unknown>>;
  }
) => void;

const API_BASE = getApiBaseUrl();
const ISSUED_STATUSES = new Set(['approved', 'released']);
const LOANS_CACHE_KEY = 'mf_customer_payment_history_loans_v2';
const HISTORY_CACHE_KEY_PREFIX = 'mf_customer_payment_history_history_v1';
const LOANS_CACHE_TTL_MS = 2 * 60 * 1000;
const HISTORY_CACHE_TTL_MS = 2 * 60 * 1000;

type LoansCachePayload = {
  cachedAt: string;
  rows: IssuedLoanRow[];
};

type HistoryCachePayload = {
  cachedAt: string;
  rows: HistoryRow[];
};

const formatMoney = (value: number) => Number(value || 0).toFixed(2);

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

const formatDisplayDate = (value?: string | null) => {
  if (!value) return '-';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat('en-LK', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  }).format(parsed);
};

const mapCollectionToHistory = (collection: CollectionRow, loan: IssuedLoanRow): HistoryRow => {
  const loanId = Number(collection.mf_loan_request_id || loan.id);
  const explicitInvoice = String(collection.invoice_no || '').trim();
  const reference = String(collection.payment_reference || '-').trim();
  const fallbackInvoice = Number(collection.id || 0) > 0 ? `INV-MF-${String(collection.id).padStart(6, '0')}` : '-';
  const invoiceNo =
    explicitInvoice !== ''
      ? explicitInvoice
      : /^inv[-_/\s]?/i.test(reference)
        ? reference
        : fallbackInvoice;

  return {
    id: `collection-${String(collection.id || loanId)}`,
    date: String(collection.collection_date || collection.created_at || ''),
    invoiceNo,
    loanId,
    loanCode: loan.loanCode,
    customerNo: loan.customerNo,
    customerName: loan.customerName,
    fieldOfficer: loan.fieldOfficer,
    collected: Number(collection.collected_amount || 0),
    capital: Number(collection.capital_amount || 0),
    interest: Number(collection.interest_amount || 0),
    penalty: Number(collection.penalty_amount || 0),
    extraCharges: 0,
    paymentType: String(collection.payment_type || '-').replace('_', ' '),
    reference,
  };
};

const mapExtraChargeToHistory = (charge: ExtraChargeApiRow, loan: IssuedLoanRow): HistoryRow => {
  const extra = Number(charge.extra_charges ?? charge.amount ?? 0);

  return {
    id: `charge-${String(charge.id || `${loan.id}-${charge.charge_date || ''}`)}`,
    date: String(charge.charge_date || ''),
    invoiceNo: '-',
    loanId: loan.id,
    loanCode: loan.loanCode,
    customerNo: loan.customerNo,
    customerName: loan.customerName,
    fieldOfficer: loan.fieldOfficer,
    collected: 0,
    capital: 0,
    interest: 0,
    penalty: 0,
    extraCharges: extra,
    paymentType: 'extra charge',
    reference: String(charge.reference_no || charge.title || charge.charge_type || '-'),
  };
};

export default function CustomerPaymentHistoryReportPage() {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [loansLoading, setLoansLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyRefreshing, setHistoryRefreshing] = useState(false);
  const [loansProgressVisible, setLoansProgressVisible] = useState(false);
  const [loansProgress, setLoansProgress] = useState(0);
  const [historyProgressVisible, setHistoryProgressVisible] = useState(false);
  const [historyProgress, setHistoryProgress] = useState(0);
  const [issuedLoans, setIssuedLoans] = useState<IssuedLoanRow[]>([]);
  const [paymentHistory, setPaymentHistory] = useState<HistoryRow[]>([]);
  // Arrears timeline of the open loan. null = loading; error set when it did not load.
  const [timeline, setTimeline] = useState<{ loanId: number; data: LoanTimeline | null; error: string } | null>(null);
  const [selectedLoanId, setSelectedLoanId] = useState<number | null>(null);
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [loanSearch, setLoanSearch] = useState('');
  const [loanCurrentPage, setLoanCurrentPage] = useState(1);
  const [loanPageSize, setLoanPageSize] = useState(10);
  const [historySearch, setHistorySearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [exportingCsv, setExportingCsv] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const closeHistoryModal = useCallback(() => {
    setIsHistoryModalOpen(false);
  }, []);

  const headers = useMemo(
    () => ({
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    }),
    [token]
  );

  const loadLoansFromCache = useCallback((): IssuedLoanRow[] | null => {
    if (typeof window === 'undefined') return null;
    const raw = sessionStorage.getItem(LOANS_CACHE_KEY);
    if (!raw) return null;

    try {
      const payload = JSON.parse(raw) as LoansCachePayload;
      const cachedAt = new Date(String(payload.cachedAt || '')).getTime();
      if (!Number.isFinite(cachedAt)) return null;
      if (Date.now() - cachedAt > LOANS_CACHE_TTL_MS) return null;
      return Array.isArray(payload.rows) ? payload.rows : null;
    } catch {
      return null;
    }
  }, []);

  const saveLoansToCache = useCallback((rows: IssuedLoanRow[]) => {
    if (typeof window === 'undefined') return;
    const payload: LoansCachePayload = {
      cachedAt: new Date().toISOString(),
      rows,
    };
    sessionStorage.setItem(LOANS_CACHE_KEY, JSON.stringify(payload));
  }, []);

  const loadHistoryFromCache = useCallback((loanId: number): HistoryRow[] | null => {
    if (typeof window === 'undefined') return null;
    const raw = sessionStorage.getItem(`${HISTORY_CACHE_KEY_PREFIX}_${loanId}`);
    if (!raw) return null;

    try {
      const payload = JSON.parse(raw) as HistoryCachePayload;
      const cachedAt = new Date(String(payload.cachedAt || '')).getTime();
      if (!Number.isFinite(cachedAt)) return null;
      if (Date.now() - cachedAt > HISTORY_CACHE_TTL_MS) return null;
      return Array.isArray(payload.rows) ? payload.rows : null;
    } catch {
      return null;
    }
  }, []);

  const saveHistoryToCache = useCallback((loanId: number, rows: HistoryRow[]) => {
    if (typeof window === 'undefined') return;
    const payload: HistoryCachePayload = {
      cachedAt: new Date().toISOString(),
      rows,
    };
    sessionStorage.setItem(`${HISTORY_CACHE_KEY_PREFIX}_${loanId}`, JSON.stringify(payload));
  }, []);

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

    const loadIssuedLoans = async () => {
      const cachedRows = loadLoansFromCache();
      if (cachedRows && cachedRows.length > 0) {
        setIssuedLoans(cachedRows);
        setLoansLoading(false);
      } else {
        setLoansLoading(true);
      }

      setLoansProgressVisible(true);
      setLoansProgress(12);
      const progressTimer = window.setInterval(() => {
        setLoansProgress((prev) => {
          if (prev >= 88) return prev;
          return Math.min(88, prev + Math.max(2, Math.ceil((88 - prev) / 6)));
        });
      }, 160);

      try {
        const loanRes = await axios.get(`${API_BASE}/microfinance/loan-requests`, { headers });
        const loansRaw: LoanApiRow[] = Array.isArray(loanRes.data)
          ? loanRes.data
          : Array.isArray(loanRes.data?.data)
            ? loanRes.data.data
            : [];

        const mapped: IssuedLoanRow[] = loansRaw
          .filter((loan) => ISSUED_STATUSES.has(String(loan.status || '').toLowerCase()))
          .map((loan) => {
            const id = Number(loan.id || 0);
            const loanCode = String(loan.loan_code || loan.customer_no || '').trim() || `LR-${id}`;

            return {
              id,
              branchId: Number(loan.branch_id || 0),
              loanCode,
              customerNo: String(loan.customer_no || '-'),
              customerName: String(loan.customer_name || '-'),
              fieldOfficer: String(loan.field_officer || 'Unassigned'),
              routeName: String(loan.route?.name || loan.route_name || '-'),
              centerName: String(loan.center?.name || '-'),
              groupName: String(loan.group?.name || '-'),
              status: String(loan.status || '-'),
              issueAmount: Number(loan.net_disbursed_amount || loan.loan_amount || 0),
              refundableAmount: Number(loan.refundable_amount || 0),
              totalPaidAmount: Number(loan.total_paid_amount || loan.collections_sum_collected_amount || 0),
              // Paid off (released) owes 0, even when the owner wrote off a small short amount.
              outstandingAmount:
                String(loan.status || '').toLowerCase() === 'approved'
                  ? Math.max(
                      Number(loan.refundable_amount || 0) - Number(loan.total_paid_amount || loan.collections_sum_collected_amount || 0),
                      0
                    )
                  : 0,
              arrearsAmount:
                String(loan.status || '').toLowerCase() === 'approved' ? Number(loan.arrears_balance || 0) || 0 : 0,
              lastPayDate: String(loan.last_pay_date || ''),
              issueDate: String(loan.loan_request_date || loan.created_at || ''),
            };
          })
          .sort((a, b) => b.id - a.id);

        setIssuedLoans(mapped);
        saveLoansToCache(mapped);
        setLoansProgress(100);
      } catch {
        if (!cachedRows) {
          setIssuedLoans([]);
        }
        setLoansProgress(100);
      } finally {
        window.clearInterval(progressTimer);
        setLoansLoading(false);
        window.setTimeout(() => {
          setLoansProgressVisible(false);
          setLoansProgress(0);
        }, 450);
      }
    };

    loadIssuedLoans();
  }, [token, headers, loadLoansFromCache, saveLoansToCache]);

  useEffect(() => {
    if (!isHistoryModalOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsHistoryModalOpen(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isHistoryModalOpen]);

  const selectedLoan = useMemo(
    () => issuedLoans.find((loan) => loan.id === selectedLoanId) || null,
    [issuedLoans, selectedLoanId]
  );

  const loadPaymentHistory = useCallback(
    async (loan: IssuedLoanRow) => {
      if (!token) return;

      setIsHistoryModalOpen(true);
      setSelectedLoanId(loan.id);
      setHistorySearch('');
      setFromDate('');
      setToDate('');

      // Arrears timeline loads on its own: a failure here must not hide the payments.
      setTimeline(null);
      axios
        .get(`${API_BASE}/microfinance/loan-requests/${loan.id}/payment-timeline`, { headers })
        .then((response) => {
          setTimeline({ loanId: loan.id, data: (response.data?.data ?? null) as LoanTimeline | null, error: '' });
        })
        .catch(() => {
          setTimeline({ loanId: loan.id, data: null, error: 'Could not load the arrears timeline. Please try again.' });
        });

      const cachedRows = loadHistoryFromCache(loan.id);
      if (cachedRows && cachedRows.length > 0) {
        setPaymentHistory(cachedRows);
        setHistoryLoading(false);
        setHistoryRefreshing(true);
      } else {
        setHistoryLoading(true);
        setHistoryRefreshing(false);
        setPaymentHistory([]);
      }

      setHistoryProgressVisible(true);
      setHistoryProgress(10);
      const progressTimer = window.setInterval(() => {
        setHistoryProgress((prev) => {
          if (prev >= 90) return prev;
          return Math.min(90, prev + Math.max(2, Math.ceil((90 - prev) / 7)));
        });
      }, 150);

      try {
        const requests = [
          axios.get(`${API_BASE}/microfinance/collections`, {
            headers,
            params: { loan_request_id: loan.id },
          }),
        ];

        if (loan.branchId > 0) {
          requests.push(
            axios.get(`${API_BASE}/companies/${loan.branchId}/loan-extra-charges`, {
              headers,
              params: {
                mf_loan_request_id: loan.id,
                product_type: 'microfinance',
              },
            })
          );
        }

        const [collectionRes, extraChargeRes] = await Promise.all(requests);

        const collections: CollectionRow[] = Array.isArray(collectionRes.data)
          ? collectionRes.data
          : Array.isArray(collectionRes.data?.data)
            ? collectionRes.data.data
            : [];

        const extraCharges: ExtraChargeApiRow[] = Array.isArray(extraChargeRes?.data?.charges)
          ? extraChargeRes.data.charges
          : [];

        const mappedCollections = collections
          .map((collection) => mapCollectionToHistory(collection, loan))
          .sort((a, b) => {
            const aTime = new Date(a.date).getTime();
            const bTime = new Date(b.date).getTime();
            return (Number.isNaN(bTime) ? 0 : bTime) - (Number.isNaN(aTime) ? 0 : aTime);
          });

        const mappedCharges = extraCharges.map((charge) => mapExtraChargeToHistory(charge, loan));

        const mapped = [...mappedCollections, ...mappedCharges]
          .sort((a, b) => {
            const aTime = new Date(a.date).getTime();
            const bTime = new Date(b.date).getTime();
            return (Number.isNaN(bTime) ? 0 : bTime) - (Number.isNaN(aTime) ? 0 : aTime);
          });

        setPaymentHistory(mapped);
        saveHistoryToCache(loan.id, mapped);
        setHistoryProgress(100);
      } catch {
        if (!cachedRows) {
          setPaymentHistory([]);
        }
        setHistoryProgress(100);
      } finally {
        window.clearInterval(progressTimer);
        setHistoryLoading(false);
        setHistoryRefreshing(false);
        window.setTimeout(() => {
          setHistoryProgressVisible(false);
          setHistoryProgress(0);
        }, 450);
      }
    },
    [token, headers, loadHistoryFromCache, saveHistoryToCache]
  );

  const filteredLoans = useMemo(() => {
    const keyword = loanSearch.trim().toLowerCase();
    if (!keyword) return issuedLoans;

    return issuedLoans.filter((loan) => {
      const haystack = [loan.loanCode, loan.customerNo, loan.customerName, loan.fieldOfficer, loan.status]
        .join(' ')
        .toLowerCase();
      return haystack.includes(keyword);
    });
  }, [issuedLoans, loanSearch]);

  useEffect(() => {
    setLoanCurrentPage(1);
  }, [loanSearch, issuedLoans.length, loanPageSize]);

  const loanTotalPages = Math.max(1, Math.ceil(filteredLoans.length / loanPageSize));
  const safeLoanPage = Math.min(loanCurrentPage, loanTotalPages);
  const paginatedLoans = useMemo(() => {
    const start = (safeLoanPage - 1) * loanPageSize;
    return filteredLoans.slice(start, start + loanPageSize);
  }, [filteredLoans, loanPageSize, safeLoanPage]);

  const loanPageStart = filteredLoans.length === 0 ? 0 : (safeLoanPage - 1) * loanPageSize + 1;
  const loanPageEnd = Math.min(safeLoanPage * loanPageSize, filteredLoans.length);

  const filteredHistory = useMemo(() => {
    const keyword = historySearch.trim().toLowerCase();
    const from = fromDate ? new Date(`${fromDate}T00:00:00`) : null;
    const to = toDate ? new Date(`${toDate}T23:59:59`) : null;

    return paymentHistory.filter((row) => {
      const rowDate = row.date ? new Date(row.date) : null;

      if (from && rowDate && !Number.isNaN(rowDate.getTime()) && rowDate < from) {
        return false;
      }

      if (to && rowDate && !Number.isNaN(rowDate.getTime()) && rowDate > to) {
        return false;
      }

      if (!keyword) return true;

      const haystack = [row.customerNo, row.customerName, row.loanCode, row.fieldOfficer, row.reference, row.paymentType]
        .concat([row.invoiceNo || ''])
        .join(' ')
        .toLowerCase();

      return haystack.includes(keyword);
    });
  }, [paymentHistory, historySearch, fromDate, toDate]);

  const historySummary = useMemo(() => {
    return filteredHistory.reduce(
      (acc, row) => {
        acc.transactions += 1;
        acc.collected += row.collected;
        acc.capital += row.capital;
        acc.interest += row.interest;
        acc.penalty += row.penalty;
        acc.extraCharges += row.extraCharges;
        return acc;
      },
      { transactions: 0, collected: 0, capital: 0, interest: 0, penalty: 0, extraCharges: 0 }
    );
  }, [filteredHistory]);

  const exportHistoryCsv = useCallback(() => {
    if (!selectedLoan || filteredHistory.length === 0) return;

    setExportingCsv(true);
    try {
      const escapeCsv = (value: string | number) => {
        const text = String(value ?? '');
        if (/[",\n]/.test(text)) {
          return `"${text.replace(/"/g, '""')}"`;
        }
        return text;
      };

      const header = [
        'Loan Code',
        'Customer No',
        'Customer Name',
        'Field Officer',
        'Route',
        'Center',
        'Group',
        'Date Time',
        'Invoice No',
        'Pay Type',
        'Reference',
        'Collected',
        'Capital',
        'Interest',
        'Penalty',
        'Extra Charges',
      ];

      const rows = filteredHistory.map((row) => [
        selectedLoan.loanCode,
        selectedLoan.customerNo,
        selectedLoan.customerName,
        selectedLoan.fieldOfficer,
        selectedLoan.routeName,
        selectedLoan.centerName,
        selectedLoan.groupName,
        formatDateTime(row.date),
        row.invoiceNo || '-',
        row.paymentType,
        row.reference,
        formatMoney(row.collected),
        formatMoney(row.capital),
        formatMoney(row.interest),
        formatMoney(row.penalty),
        formatMoney(row.extraCharges),
      ]);

      const summaryRow = [
        'TOTAL',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        formatMoney(historySummary.collected),
        formatMoney(historySummary.capital),
        formatMoney(historySummary.interest),
        formatMoney(historySummary.penalty),
        formatMoney(historySummary.extraCharges),
      ];

      const csv = [header, ...rows, summaryRow].map((line) => line.map(escapeCsv).join(',')).join('\n');

      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const fileDate = localDateString();
      link.href = url;
      link.download = `payment-history-${selectedLoan.loanCode || selectedLoan.id}-${fileDate}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } finally {
      setExportingCsv(false);
    }
  }, [selectedLoan, filteredHistory, historySummary]);

  const exportHistoryPdf = useCallback(async () => {
    if (!selectedLoan || filteredHistory.length === 0) return;

    setExportingPdf(true);
    try {
      const [{ jsPDF }, autoTableModule] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
      const autoTable = (autoTableModule.default || autoTableModule) as JsPdfAutoTable;
      const doc = new (jsPDF as unknown as JsPdfCtor)({ orientation: 'landscape', unit: 'pt', format: 'a4' });

      doc.setFontSize(14);
      doc.text('Customer Payment History Report', 36, 34);
      doc.setFontSize(10);
      doc.text(
        `Loan: ${selectedLoan.loanCode} | Customer: ${selectedLoan.customerNo} - ${selectedLoan.customerName}`,
        36,
        52
      );
      doc.text(
        `Route: ${selectedLoan.routeName} | Center: ${selectedLoan.centerName} | Group: ${selectedLoan.groupName}`,
        36,
        66
      );

      autoTable(doc as InstanceType<JsPdfCtor>, {
        startY: 78,
        head: [[
          'Date & Time',
          'Invoice No',
          'Pay Type',
          'Reference',
          'Collected',
          'Capital',
          'Interest',
          'Penalty',
          'Extra Charges',
        ]],
        body: filteredHistory.map((row) => [
          formatDateTime(row.date),
          row.invoiceNo || '-',
          row.paymentType,
          row.reference,
          formatMoney(row.collected),
          formatMoney(row.capital),
          formatMoney(row.interest),
          formatMoney(row.penalty),
          formatMoney(row.extraCharges),
        ]),
        styles: { fontSize: 8, cellPadding: 4 },
        headStyles: { fillColor: [139, 92, 246] },
        columnStyles: {
          0: { cellWidth: 120 },
          1: { cellWidth: 92 },
          2: { cellWidth: 70 },
          3: { cellWidth: 130 },
          4: { halign: 'right' },
          5: { halign: 'right' },
          6: { halign: 'right' },
          7: { halign: 'right' },
          8: { halign: 'right' },
        },
      });

      const tableEndY = Number(doc.lastAutoTable?.finalY || 90);
      doc.setFontSize(10);
      doc.text(`Transactions: ${historySummary.transactions}`, 36, tableEndY + 18);
      doc.text(`Collected: ${formatMoney(historySummary.collected)}`, 180, tableEndY + 18);
      doc.text(`Capital: ${formatMoney(historySummary.capital)}`, 300, tableEndY + 18);
      doc.text(`Interest: ${formatMoney(historySummary.interest)}`, 410, tableEndY + 18);
      doc.text(`Penalty: ${formatMoney(historySummary.penalty)}`, 520, tableEndY + 18);
      doc.text(`Extra: ${formatMoney(historySummary.extraCharges)}`, 620, tableEndY + 18);

      const fileDate = localDateString();
      addSoftwareCreditFooter(doc);
      doc.save(`payment-history-${selectedLoan.loanCode || selectedLoan.id}-${fileDate}.pdf`);
    } finally {
      setExportingPdf(false);
    }
  }, [selectedLoan, filteredHistory, historySummary]);

  const chartData = useMemo(() => {
    const componentRows = [
      { key: 'collected', label: 'Collected', value: historySummary.collected, color: 'bg-cyan-600' },
      { key: 'capital', label: 'Capital', value: historySummary.capital, color: 'bg-emerald-600' },
      { key: 'interest', label: 'Interest', value: historySummary.interest, color: 'bg-indigo-600' },
      { key: 'penalty', label: 'Penalty', value: historySummary.penalty, color: 'bg-rose-600' },
      { key: 'extraCharges', label: 'Extra Charges', value: historySummary.extraCharges, color: 'bg-violet-600' },
    ];

    const maxComponent = componentRows.reduce((max, row) => Math.max(max, row.value), 0) || 1;

    const timelineRows = [...filteredHistory]
      .sort((a, b) => {
        const aTime = new Date(a.date).getTime();
        const bTime = new Date(b.date).getTime();
        return (Number.isNaN(aTime) ? 0 : aTime) - (Number.isNaN(bTime) ? 0 : bTime);
      })
      .slice(-12)
      .map((row, index) => {
        const parsed = new Date(row.date);
        const label = Number.isNaN(parsed.getTime())
          ? `P${index + 1}`
          : new Intl.DateTimeFormat('en-LK', { month: 'short', day: '2-digit' }).format(parsed);

        return {
          label,
          amount: row.collected,
        };
      });

    const maxTimeline = timelineRows.reduce((max, row) => Math.max(max, row.amount), 0) || 1;

    return {
      componentRows,
      maxComponent,
      timelineRows,
      maxTimeline,
    };
  }, [filteredHistory, historySummary]);

  const timelinePoints = useMemo(() => {
    const rows = chartData.timelineRows;
    if (rows.length === 0) return '';

    const width = 760;
    const height = 220;
    const left = 30;
    const right = 24;
    const top = 20;
    const bottom = 26;
    const usableWidth = width - left - right;
    const usableHeight = height - top - bottom;

    return rows
      .map((row, index) => {
        const x = left + (index / Math.max(rows.length - 1, 1)) * usableWidth;
        const y = top + (1 - row.amount / chartData.maxTimeline) * usableHeight;
        return `${x.toFixed(2)},${y.toFixed(2)}`;
      })
      .join(' ');
  }, [chartData]);

  return (
    <div className="min-h-screen bg-slate-50 p-5 md:p-7">
      <div className="mx-auto max-w-none space-y-6">
        <div className="rounded-lg border border-fuchsia-100 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <p className="inline-flex rounded-full bg-fuchsia-100 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-fuchsia-700">
                Report Center
              </p>
              <h1 className="mt-2 text-slate-900 text-xl font-semibold">Customer Payment History Report</h1>
              <p className="mt-1 text-sm text-slate-600">
                Select an issued loan to load its full payment history.
              </p>
            </div>
            <button
              type="button"
              onClick={() => router.back()}
              className="rounded-lg bg-cyan-700 px-4 py-2 text-sm font-semibold text-white hover:bg-cyan-800"
            >
              Back
            </button>
          </div>
        </div>

        <div className="rounded-lg border border-fuchsia-100 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h2 className="text-lg font-bold text-slate-900">Issued Loans</h2>
            <p className="text-sm text-slate-600">{filteredLoans.length} loan(s)</p>
          </div>

          <div className="mt-3">
            <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">Search Loans</label>
            <input
              value={loanSearch}
              onChange={(e) => setLoanSearch(e.target.value)}
              placeholder="Loan code, customer no, name, field officer"
              className="mt-1 w-full rounded-lg border border-fuchsia-100 bg-white px-3 py-2.5 text-sm text-black focus:outline-none focus:ring-2 focus:ring-fuchsia-200"
            />
          </div>

          {loansProgressVisible && (
            <div className="mt-3 rounded-lg border border-fuchsia-100 bg-fuchsia-50/40 p-3">
              <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-fuchsia-700">
                <span>Loading issued loans data...</span>
                <span>{Math.round(loansProgress)}%</span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-fuchsia-100">
                <div
                  className="h-full rounded-full bg-fuchsia-500 transition-all duration-200"
                  style={{ width: `${Math.max(0, Math.min(100, loansProgress))}%` }}
                />
              </div>
            </div>
          )}

          {loansLoading ? (
            <p className="py-8 text-center text-slate-600">Loading issued loans...</p>
          ) : filteredLoans.length === 0 ? (
            <p className="py-8 text-center text-slate-600">No issued loans found.</p>
          ) : (
            <>
              <div className="mt-4 flex items-center justify-between gap-3 text-sm text-slate-600">
                <span>
                  Showing {loanPageStart}-{loanPageEnd} of {filteredLoans.length} loans
                </span>
                <div className="flex items-center gap-2">
                  <label className="text-xs uppercase tracking-wide text-slate-500">Rows</label>
                  <select
                    value={loanPageSize}
                    onChange={(e) => setLoanPageSize(Number(e.target.value) || 10)}
                    className="rounded-lg border border-fuchsia-100 bg-white px-2 py-1.5 text-xs text-black focus:outline-none focus:ring-2 focus:ring-fuchsia-200"
                  >
                    <option value={10}>10</option>
                    <option value={15}>15</option>
                    <option value={25}>25</option>
                    <option value={50}>50</option>
                  </select>
                </div>
              </div>

              <div className="mt-2 overflow-x-auto rounded-lg border border-fuchsia-100">
                <table className="min-w-full text-sm text-left text-slate-700 bg-white">
                  <thead className="bg-fuchsia-50 text-slate-700">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Loan Code</th>
                      <th className="px-3 py-2 font-semibold">Customer No</th>
                      <th className="px-3 py-2 font-semibold">Customer</th>
                      <th className="px-3 py-2 font-semibold">Field Officer</th>
                      <th className="px-3 py-2 font-semibold">Route</th>
                      <th className="px-3 py-2 font-semibold">Center</th>
                      <th className="px-3 py-2 font-semibold">Group</th>
                      <th className="px-3 py-2 font-semibold">Status</th>
                      <th className="px-3 py-2 font-semibold">Issue Date</th>
                      <th className="px-3 py-2 font-semibold">Issue Amount</th>
                      <th className="px-3 py-2 font-semibold">Refundable</th>
                      <th className="px-3 py-2 font-semibold">Total Paid</th>
                      <th className="px-3 py-2 font-semibold">Outstanding</th>
                      <th className="px-3 py-2 font-semibold">Arrears</th>
                      <th className="px-3 py-2 font-semibold">Last Payment</th>
                      <th className="px-3 py-2 font-semibold">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedLoans.map((loan) => {
                      const isSelected = selectedLoanId === loan.id;

                      return (
                        <tr
                          key={loan.id}
                          onClick={() => loadPaymentHistory(loan)}
                          className={`border-b border-fuchsia-100 last:border-b-0 cursor-pointer transition-colors ${
 isSelected ? 'bg-fuchsia-100/70' : 'hover:bg-fuchsia-50/50'
 }`}
                        >
                          <td className="px-3 py-2 font-semibold text-slate-900">{loan.loanCode}</td>
                          <td className="px-3 py-2">{loan.customerNo}</td>
                          <td className="px-3 py-2">{loan.customerName}</td>
                          <td className="px-3 py-2">{loan.fieldOfficer}</td>
                          <td className="px-3 py-2">{loan.routeName}</td>
                          <td className="px-3 py-2">{loan.centerName}</td>
                          <td className="px-3 py-2">{loan.groupName}</td>
                          <td className="px-3 py-2 capitalize">{loan.status}</td>
                          <td className="px-3 py-2">{formatDisplayDate(loan.issueDate)}</td>
                          <td className="px-3 py-2 font-semibold text-cyan-700">{formatMoney(loan.issueAmount)}</td>
                          <td className="px-3 py-2 font-semibold text-indigo-700">{formatMoney(loan.refundableAmount)}</td>
                          <td className="px-3 py-2 font-semibold text-emerald-700">{formatMoney(loan.totalPaidAmount)}</td>
                          <td className="px-3 py-2 font-semibold text-rose-700">{formatMoney(loan.outstandingAmount)}</td>
                          <td className="px-3 py-2 font-semibold">
                            {loan.arrearsAmount > 0.009 ? (
                              <span className="text-orange-700">{formatMoney(loan.arrearsAmount)}</span>
                            ) : loan.arrearsAmount < -0.009 ? (
                              <span className="text-emerald-700" title="Customer has paid ahead of the schedule">
                                {formatMoney(Math.abs(loan.arrearsAmount))}
                                <span className="block text-[11px] font-medium">paid ahead</span>
                              </span>
                            ) : (
                              <span className="text-slate-500">{formatMoney(0)}</span>
                            )}
                          </td>
                          <td className="px-3 py-2">{formatDisplayDate(loan.lastPayDate)}</td>
                          <td className="px-3 py-2">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                loadPaymentHistory(loan);
                              }}
                              className="rounded-lg bg-fuchsia-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-fuchsia-600"
                            >
                              Preview History
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="mt-3 flex items-center justify-between gap-3">
                <p className="text-xs text-slate-500">
                  Page {safeLoanPage} of {loanTotalPages}
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setLoanCurrentPage((prev) => Math.max(1, prev - 1))}
                    disabled={safeLoanPage <= 1}
                    className="rounded-lg border border-fuchsia-100 px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-50"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    onClick={() => setLoanCurrentPage((prev) => Math.min(loanTotalPages, prev + 1))}
                    disabled={safeLoanPage >= loanTotalPages}
                    className="rounded-lg border border-fuchsia-100 px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-50"
                  >
                    Next
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="rounded-lg border border-fuchsia-100 bg-white p-4 text-sm text-slate-600 shadow-sm">
          Click a loan row or the Preview History button to open payment history in a modal.
        </div>

        {isHistoryModalOpen && (
          <div className="fixed inset-0 z-[95] flex items-start justify-center p-4 md:p-6">
            <div className="absolute inset-0 bg-slate-900/45" onClick={closeHistoryModal} />
            <div className="relative w-full max-w-7xl max-h-[92vh] overflow-y-auto rounded-lg border border-fuchsia-200 bg-white p-5 shadow-sm">
              <button
                type="button"
                onClick={closeHistoryModal}
                className="absolute right-4 top-4 z-10 inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-lg font-bold text-slate-600 shadow-sm transition hover:bg-fuchsia-50 hover:text-fuchsia-700"
                aria-label="Close history preview"
              >
                ×
              </button>

              <div className="rounded-lg border border-fuchsia-100 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Payment History</h2>
              {selectedLoan ? (
                <p className="mt-1 text-sm text-slate-600">
                  {selectedLoan.loanCode} | {selectedLoan.customerNo} | {selectedLoan.customerName}
                </p>
              ) : (
                <p className="mt-1 text-sm text-slate-600">Click a loan row or Payment History button to load payments.</p>
              )}
            </div>
            {selectedLoan && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={exportHistoryCsv}
                  disabled={historyLoading || filteredHistory.length === 0 || exportingCsv}
                  className="rounded-lg border border-cyan-200 bg-cyan-50 px-3 py-2 text-xs font-semibold text-cyan-800 hover:bg-cyan-100 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {exportingCsv ? 'Exporting CSV...' : 'Download CSV'}
                </button>
                <button
                  type="button"
                  onClick={() => void exportHistoryPdf()}
                  disabled={historyLoading || filteredHistory.length === 0 || exportingPdf}
                  className="rounded-lg border border-fuchsia-200 bg-fuchsia-50 px-3 py-2 text-xs font-semibold text-fuchsia-800 hover:bg-fuchsia-100 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {exportingPdf ? 'Exporting PDF...' : 'Download PDF'}
                </button>
              </div>
            )}
          </div>

          {selectedLoan && (
            <>
              {historyProgressVisible && (
                <div className="mt-4 rounded-lg border border-cyan-100 bg-cyan-50/40 p-3">
                  <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-cyan-700">
                    <span>{historyRefreshing ? 'Refreshing payment history...' : 'Loading payment history...'}</span>
                    <span>{Math.round(historyProgress)}%</span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-cyan-100">
                    <div
                      className="h-full rounded-full bg-cyan-500 transition-all duration-200"
                      style={{ width: `${Math.max(0, Math.min(100, historyProgress))}%` }}
                    />
                  </div>
                </div>
              )}

              {historyRefreshing && (
                <p className="mt-3 text-xs font-semibold text-cyan-700">Showing cached history while refreshing latest records...</p>
              )}

              <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">Search Payments</label>
                  <input
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder="Invoice no, reference, pay type, officer"
                    className="mt-1 w-full rounded-lg border border-fuchsia-100 bg-white px-3 py-2.5 text-sm text-black focus:outline-none focus:ring-2 focus:ring-fuchsia-200"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">From Date</label>
                  <input
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-fuchsia-100 bg-white px-3 py-2.5 text-sm text-black focus:outline-none focus:ring-2 focus:ring-fuchsia-200"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">To Date</label>
                  <input
                    type="date"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-fuchsia-100 bg-white px-3 py-2.5 text-sm text-black focus:outline-none focus:ring-2 focus:ring-fuchsia-200"
                  />
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                <div className="rounded-lg border border-fuchsia-100 bg-fuchsia-50/70 p-3">
                  <p className="text-xs text-fuchsia-700 uppercase tracking-wide">Transactions</p>
                  <p className="mt-1 text-xl font-extrabold text-fuchsia-700">{historySummary.transactions}</p>
                </div>
                <div className="rounded-lg border border-cyan-100 bg-cyan-50/70 p-3">
                  <p className="text-xs text-cyan-700 uppercase tracking-wide">Collected</p>
                  <p className="mt-1 text-xl font-extrabold text-cyan-700">{formatMoney(historySummary.collected)}</p>
                </div>
                <div className="rounded-lg border border-emerald-100 bg-emerald-50/70 p-3">
                  <p className="text-xs text-emerald-700 uppercase tracking-wide">Capital</p>
                  <p className="mt-1 text-xl font-extrabold text-emerald-700">{formatMoney(historySummary.capital)}</p>
                </div>
                <div className="rounded-lg border border-indigo-100 bg-indigo-50/70 p-3">
                  <p className="text-xs text-indigo-700 uppercase tracking-wide">Interest</p>
                  <p className="mt-1 text-xl font-extrabold text-indigo-700">{formatMoney(historySummary.interest)}</p>
                </div>
                <div className="rounded-lg border border-rose-100 bg-rose-50/70 p-3">
                  <p className="text-xs text-rose-700 uppercase tracking-wide">Penalty</p>
                  <p className="mt-1 text-xl font-extrabold text-rose-700">{formatMoney(historySummary.penalty)}</p>
                </div>
                <div className="rounded-lg border border-violet-100 bg-violet-50/70 p-3">
                  <p className="text-xs text-violet-700 uppercase tracking-wide">Extra Charges</p>
                  <p className="mt-1 text-xl font-extrabold text-violet-700">{formatMoney(historySummary.extraCharges)}</p>
                </div>
              </div>

              {(() => {
                const current = timeline && timeline.loanId === selectedLoan.id ? timeline : null;
                const data = current?.data ?? null;
                if (!current) {
                  return <p className="mt-4 text-sm text-slate-500">Loading arrears timeline...</p>;
                }
                if (!data) {
                  return (
                    <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                      {current.error || 'Could not load the arrears timeline.'}
                    </div>
                  );
                }
                const storedDiffers = Math.abs(data.stored_arrears - data.arrears_now) > 0.009;
                return (
                  <div className="mt-4 rounded-lg border border-cyan-100 bg-white">
                    <div className="border-b border-cyan-100 bg-cyan-50/60 px-4 py-3">
                      <h3 className="text-sm font-bold uppercase tracking-wide text-slate-800">Arrears &amp; Loan Balance</h3>
                      <p className="mt-0.5 text-xs text-slate-600">
                        Installments falling due and payments, in date order. {data.installments_due} of {data.installments_total} installments due
                        {data.grace_days > 0 ? ` (after ${data.grace_days} grace day${data.grace_days === 1 ? '' : 's'})` : ''}. The date filters above do not apply here.
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-3 p-4 lg:grid-cols-4">
                      <div className="rounded-lg border border-cyan-100 bg-white p-3">
                        <p className="text-xs text-slate-500">Refundable</p>
                        <p className="mt-0.5 font-bold text-slate-900">{formatMoney(data.refundable)}</p>
                      </div>
                      <div className="rounded-lg border border-emerald-100 bg-white p-3">
                        <p className="text-xs text-slate-500">Total paid</p>
                        <p className="mt-0.5 font-bold text-emerald-700">{formatMoney(data.total_paid)}</p>
                      </div>
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <p className="text-xs text-slate-500">Loan balance now</p>
                        <p className="mt-0.5 font-bold text-slate-900">{formatMoney(data.balance_now)}</p>
                      </div>
                      <div className={`rounded-lg border p-3 ${data.arrears_now < -0.009 ? 'border-emerald-100 bg-emerald-50/50' : 'border-rose-100 bg-rose-50/50'}`}>
                        <p className="text-xs text-slate-500">{data.arrears_now < -0.009 ? 'Paid ahead now' : 'Arrears now'}</p>
                        <p className={`mt-0.5 font-bold ${data.arrears_now < -0.009 ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {formatMoney(Math.abs(data.arrears_now))}
                        </p>
                      </div>
                    </div>
                    <div className="space-y-1 px-4 pb-3 text-xs text-slate-600">
                      {data.next_due ? (
                        <p>
                          Next installment: <strong>#{data.next_due.installment_no}</strong> on <strong>{formatDisplayDate(data.next_due.date)}</strong> – {formatMoney(data.next_due.amount)}
                          {data.schedule_end_date ? ` · Last installment ${formatDisplayDate(data.schedule_end_date)}` : ''}
                        </p>
                      ) : null}
                      {!data.schedule_found ? (
                        <p className="text-amber-700">This loan has no end date, so its installment dates cannot be shown.</p>
                      ) : null}
                      {storedDiffers ? (
                        <p className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-amber-800">
                          Arrears here follow the loan schedule. The arrears saved on this loan is <strong>{formatMoney(data.stored_arrears)}</strong> (staff may have adjusted it, or it needs a check in the Arrears checker). Nothing was changed.
                        </p>
                      ) : null}
                    </div>
                    <div className="max-h-[28rem] overflow-auto border-t border-cyan-100">
                      <table className="min-w-full text-sm text-slate-700">
                        <thead className="sticky top-0 bg-cyan-50 text-slate-700">
                          <tr>
                            <th className="px-3 py-2 text-left font-semibold">#</th>
                            <th className="px-3 py-2 text-left font-semibold">Date</th>
                            <th className="px-3 py-2 text-left font-semibold">Details</th>
                            <th className="px-3 py-2 text-right font-semibold">Paid Amount</th>
                            <th className="px-3 py-2 text-right font-semibold">Arrears Amount</th>
                            <th className="px-3 py-2 text-right font-semibold">Arrears Balance</th>
                            <th className="px-3 py-2 text-right font-semibold">Loan Balance</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.lines.length === 0 ? (
                            <tr>
                              <td colSpan={7} className="px-3 py-6 text-center text-slate-500">No installment is due yet and no payment was made.</td>
                            </tr>
                          ) : (
                            data.lines.map((line, index) => {
                              const isDue = line.kind === 'due';
                              const dueLabel =
                                line.status === 'not_paid'
                                  ? 'not paid'
                                  : line.status === 'paid_later'
                                    ? 'paid later'
                                    : 'covered';
                              return (
                                <tr key={line.key} className={`border-b border-cyan-50 last:border-b-0 ${isDue ? 'bg-rose-50/40' : ''}`}>
                                  <td className="px-3 py-2 text-slate-500">{index + 1}</td>
                                  <td className="px-3 py-2 whitespace-nowrap">{formatDisplayDate(line.date)}</td>
                                  <td className="px-3 py-2">
                                    {isDue ? (
                                      <>
                                        <span className={`font-semibold ${line.status === 'covered' ? 'text-slate-600' : 'text-rose-700'}`}>
                                          Installment {line.installment_no} due – {dueLabel}
                                        </span>
                                        {line.status === 'not_paid' && line.late_days !== null && line.late_days > 0 ? (
                                          <span className="block text-[11px] text-slate-500">{line.late_days} days late</span>
                                        ) : null}
                                      </>
                                    ) : (
                                      <>
                                        <span className="font-semibold text-emerald-700">
                                          Payment received{line.payment_type ? ` · ${String(line.payment_type).replace('_', ' ')}` : ''}
                                        </span>
                                        <span className="block text-[11px] text-slate-500">
                                          Capital {formatMoney(line.capital ?? 0)} · Interest {formatMoney(line.interest ?? 0)}
                                          {(line.penalty ?? 0) > 0 ? ` · Penalty ${formatMoney(line.penalty ?? 0)}` : ''}
                                          {(line.discount ?? 0) > 0 ? ` · Settlement discount ${formatMoney(line.discount ?? 0)}` : ''}
                                        </span>
                                      </>
                                    )}
                                  </td>
                                  <td className="px-3 py-2 text-right font-semibold text-emerald-700">{isDue ? '—' : formatMoney(line.paid ?? 0)}</td>
                                  <td className="px-3 py-2 text-right font-semibold text-rose-700">
                                    {isDue && (line.arrears_added ?? 0) > 0.009 ? `+${formatMoney(line.arrears_added ?? 0)}` : '—'}
                                  </td>
                                  <td
                                    className={`px-3 py-2 text-right font-semibold ${
                                      line.arrears_balance > 0.009 ? 'text-rose-700' : line.arrears_balance < -0.009 ? 'text-emerald-700' : 'text-slate-500'
                                    }`}
                                  >
                                    {line.arrears_balance < -0.009 ? (
                                      <>
                                        {formatMoney(Math.abs(line.arrears_balance))}
                                        <span className="block text-[10px] font-medium">paid ahead</span>
                                      </>
                                    ) : (
                                      formatMoney(Math.max(line.arrears_balance, 0))
                                    )}
                                  </td>
                                  <td className="px-3 py-2 text-right font-bold text-slate-900">{formatMoney(line.balance)}</td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })()}

              {filteredHistory.length > 0 && (
                <div className="mt-4 rounded-lg border border-fuchsia-100 bg-white">
                  <div className="border-b border-fuchsia-100 bg-fuchsia-50/80 px-4 py-3">
                    <h3 className="text-sm font-bold uppercase tracking-wide text-slate-700">Graphical Preview</h3>
                    <p className="mt-1 text-xs text-slate-500">Compare payment components and review collected amount trend for latest transactions.</p>
                  </div>

                  <div className="grid grid-cols-1 gap-4 p-4 lg:grid-cols-2">
                    <div className="rounded-lg border border-fuchsia-100 bg-fuchsia-50/40 p-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-fuchsia-700">Amount Components</p>
                      <div className="mt-3 space-y-3">
                        {chartData.componentRows.map((row) => {
                          const width = Math.max((row.value / chartData.maxComponent) * 100, row.value > 0 ? 3 : 0);
                          return (
                            <div key={row.key}>
                              <div className="mb-1 flex items-center justify-between text-xs text-slate-700">
                                <span className="font-semibold">{row.label}</span>
                                <span>{formatMoney(row.value)}</span>
                              </div>
                              <div className="h-3 rounded-full bg-white">
                                <div className={`h-3 rounded-full ${row.color}`} style={{ width: `${width}%` }} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="rounded-lg border border-cyan-100 bg-cyan-50/35 p-3">
                      <div className="mb-2 flex items-center justify-between">
                        <p className="text-xs font-semibold uppercase tracking-wide text-cyan-700">Collected Trend</p>
                        <p className="text-xs text-slate-500">Latest {chartData.timelineRows.length} payments</p>
                      </div>
                      <svg viewBox="0 0 760 220" className="h-44 w-full">
                        <rect x="0" y="0" width="760" height="220" fill="transparent" />
                        {[0, 1, 2, 3, 4].map((step) => {
                          const y = 20 + (step / 4) * (220 - 46);
                          return <line key={`h-grid-${step}`} x1="30" y1={y} x2="736" y2={y} stroke="#bae6fd" strokeWidth="1" />;
                        })}
                        <polyline
                          points={timelinePoints}
                          fill="none"
                          stroke="#0891b2"
                          strokeWidth="3"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        {chartData.timelineRows.map((row, index) => {
                          const x = 30 + (index / Math.max(chartData.timelineRows.length - 1, 1)) * (760 - 30 - 24);
                          const y = 20 + (1 - row.amount / chartData.maxTimeline) * (220 - 20 - 26);
                          return (
                            <g key={`timeline-point-${index}`}>
                              <circle cx={x} cy={y} r="4" fill="#06b6d4" />
                              <text x={x} y={212} textAnchor="middle" fontSize="10" fill="#475569">
                                {row.label}
                              </text>
                            </g>
                          );
                        })}
                      </svg>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          {!selectedLoan ? (
            <p className="py-8 text-center text-slate-600">Select a loan to view payment history.</p>
          ) : historyLoading ? (
            <p className="py-8 text-center text-slate-600">Loading payment history...</p>
          ) : filteredHistory.length === 0 ? (
            <p className="py-8 text-center text-slate-600">No payment history found for this loan.</p>
          ) : (
            <div className="mt-4 overflow-x-auto rounded-lg border border-fuchsia-100">
              <table className="min-w-full text-sm text-left text-slate-700 bg-white">
                <thead className="bg-fuchsia-50 text-slate-700">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Date & Time</th>
                    <th className="px-3 py-2 font-semibold">Invoice No</th>
                    <th className="px-3 py-2 font-semibold">Pay Type</th>
                    <th className="px-3 py-2 font-semibold">Reference</th>
                    <th className="px-3 py-2 font-semibold">Collected</th>
                    <th className="px-3 py-2 font-semibold">Capital</th>
                    <th className="px-3 py-2 font-semibold">Interest</th>
                    <th className="px-3 py-2 font-semibold">Penalty</th>
                    <th className="px-3 py-2 font-semibold">Extra Charges</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredHistory.map((row) => (
                    <tr key={row.id} className="border-b border-fuchsia-100 last:border-b-0 hover:bg-fuchsia-50/40">
                      <td className="px-3 py-2">{formatDateTime(row.date)}</td>
                      <td className="px-3 py-2 font-semibold text-cyan-800">{row.invoiceNo || '-'}</td>
                      <td className="px-3 py-2 capitalize">{row.paymentType}</td>
                      <td className="px-3 py-2">{row.reference}</td>
                      <td className="px-3 py-2 text-cyan-700 font-semibold">{formatMoney(row.collected)}</td>
                      <td className="px-3 py-2 text-emerald-700 font-semibold">{formatMoney(row.capital)}</td>
                      <td className="px-3 py-2">{formatMoney(row.interest)}</td>
                      <td className="px-3 py-2">{formatMoney(row.penalty)}</td>
                      <td className="px-3 py-2 text-violet-700 font-semibold">{formatMoney(row.extraCharges)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
