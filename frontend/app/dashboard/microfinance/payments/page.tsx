'use client';

import ModuleTopBar from '@/app/components/ModuleTopBar';
import CompanyNameText from '@/app/components/CompanyNameText';
import axios from 'axios';
import { getApiBaseUrl, getBackendOrigin, resolveStorageAssetUrl } from '@/lib/api';
import CollectionReceiptBill, { type CollectionReceipt } from '@/app/components/collections/CollectionReceiptBill';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';

type AuthUser = {
  id: number;
  name?: string;
  email?: string;
  branch_id?: number | null;
  designation?: { id: number; name: string } | null;
  employee?: { id: number; first_name?: string; last_name?: string; email?: string } | null;
  roles?: Array<{ id?: number; name?: string }>;
};

type LoanLookupRow = {
  id: number;
  loan_code: string;
  customer_no: string;
  customer_name: string;
  customer_nic: string;
  field_officer: string;
  issue_amount: number;
  issue_date: string;
};

type PaymentRow = {
  id: number;
  invoice_no?: string | null;
  mf_loan_request_id: number;
  collection_date?: string | null;
  created_at?: string | null;
  collected_amount?: number | string;
  capital_amount?: number | string;
  interest_amount?: number | string;
  penalty_amount?: number | string;
  payment_type?: 'cash' | 'check' | 'bank_transfer' | string;
  payment_reference?: string | null;
  note?: string | null;
  loanRequest?: {
    id?: number | string;
    branch_id?: number | string;
    customer_no?: string;
    customer_name?: string;
    nic?: string;
    loan_code?: string;
    field_officer?: string;
    field_officer_id?: number | string;
    loan_amount?: number | string;
    net_disbursed_amount?: number | string;
    loan_request_date?: string;
    created_at?: string;
  } | null;
  loan_request?: {
    id?: number | string;
    branch_id?: number | string;
    customer_no?: string;
    customer_name?: string;
    nic?: string;
    loan_code?: string;
    field_officer?: string;
    field_officer_id?: number | string;
    loan_amount?: number | string;
    net_disbursed_amount?: number | string;
    loan_request_date?: string;
    created_at?: string;
  } | null;
  customer_no?: string;
  loan_code?: string;
  customer_name?: string;
  customer_nic?: string;
  field_officer?: string;
  field_officer_id?: number;
  balance?: number | string | null;
  remaining_balance?: number | string | null;
  outstanding_balance?: number | string | null;
  loan_balance?: number | string | null;
  arrears_balance?: number | string | null;
  arrears_outstanding_after?: number | string | null;
  deleted_at?: string | null;
  deleted_by?: number | null;
  deleted_by_name?: string | null;
  deleted_by_email?: string | null;
  deletion_reason?: string | null;
  is_deleted?: boolean;
};

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const parseDateValue = (value?: string | null) => {
  const raw = String(value || '').trim();
  if (!raw) return null;

  if (DATE_ONLY_PATTERN.test(raw)) {
    const [yearText, monthText, dayText] = raw.split('-');
    const year = Number(yearText);
    const month = Number(monthText);
    const day = Number(dayText);

    if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
      return null;
    }

    const parsed = new Date(year, month - 1, day, 0, 0, 0, 0);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  const normalized = raw.includes('T') ? raw : raw.replace(' ', 'T');
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const hasExplicitTime = (value?: string | null) => {
  const raw = String(value || '').trim();
  return /T\d{2}:\d{2}|\s\d{2}:\d{2}/.test(raw);
};

const extractDateOnlyText = (value?: string | null) => {
  const raw = String(value || '').trim();
  if (!raw) return '';

  if (DATE_ONLY_PATTERN.test(raw)) return raw;

  const datePrefix = raw.slice(0, 10);
  if (DATE_ONLY_PATTERN.test(datePrefix)) return datePrefix;

  return '';
};

const formatDateOnlyText = (value?: string | null) => {
  const dateText = extractDateOnlyText(value);
  if (!dateText) return '';

  const [yearText, monthText, dayText] = dateText.split('-');
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);

  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
    return dateText;
  }

  const parsed = new Date(year, month - 1, day, 0, 0, 0, 0);
  if (Number.isNaN(parsed.getTime())) return dateText;

  return new Intl.DateTimeFormat('en-LK', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  }).format(parsed);
};

const getPaymentPrimaryDate = (row: PaymentRow) => {
  const collectionRaw = String(row.collection_date || '').trim();
  const createdRaw = String(row.created_at || '').trim();

  if (collectionRaw !== '') {
    return parseDateValue(collectionRaw);
  }

  return parseDateValue(createdRaw);
};

const API_BASE = getApiBaseUrl();
const PAYMENTS_CACHE_VERSION = 'v1';
const PAYMENTS_CACHE_TTL_MS = 2 * 60 * 1000;

type PaymentsCachePayload = {
  savedAt: number;
  payments: PaymentRow[];
  loansCatalog: LoanLookupRow[];
};

const buildPaymentsCacheKey = (
  branchId: number,
  datasetMode: 'fast' | 'full',
  includeDeleted: boolean,
  userId: number
) => {
  return `mf_payments_cache:${PAYMENTS_CACHE_VERSION}:${branchId}:${datasetMode}:${includeDeleted ? 1 : 0}:${userId}`;
};

const readPaymentsCache = (key: string): PaymentsCachePayload | null => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PaymentsCachePayload;
    if (!parsed || typeof parsed.savedAt !== 'number') return null;
    if (!Array.isArray(parsed.payments) || !Array.isArray(parsed.loansCatalog)) return null;
    if (Date.now() - parsed.savedAt > PAYMENTS_CACHE_TTL_MS) return null;
    return parsed;
  } catch {
    return null;
  }
};

const writePaymentsCache = (key: string, payload: PaymentsCachePayload) => {
  try {
    localStorage.setItem(key, JSON.stringify(payload));
  } catch {
    // Ignore quota and serialization errors.
  }
};

const resolveInvoiceNo = (row: Pick<PaymentRow, 'id' | 'invoice_no' | 'payment_reference'>) => {
  const explicitInvoice = String(row.invoice_no || '').trim();
  if (explicitInvoice !== '') return explicitInvoice;

  const reference = String(row.payment_reference || '').trim();
  if (/^inv[-_/\s]?/i.test(reference)) return reference;

  const id = Number(row.id || 0);
  if (id > 0) return `INV-MF-${String(id).padStart(6, '0')}`;
  return '-';
};

export default function MicrofinancePaymentsPage() {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [actionCenterTotalCount, setActionCenterTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [isSyncingData, setIsSyncingData] = useState(false);
  const [loadProgress, setLoadProgress] = useState(0);
  const [loadStage, setLoadStage] = useState('Preparing data...');
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [loansCatalog, setLoansCatalog] = useState<LoanLookupRow[]>([]);
  const [query, setQuery] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [fieldOfficerFilter, setFieldOfficerFilter] = useState('all');
  const [loanIdFilter, setLoanIdFilter] = useState('');
  const [customerNoFilter, setCustomerNoFilter] = useState('');
  const [customerNicFilter, setCustomerNicFilter] = useState('');
  const [customerNameFilter, setCustomerNameFilter] = useState('');
  const [invoiceNoFilter, setInvoiceNoFilter] = useState('');
  const [showDeleted, setShowDeleted] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedLoanId, setSelectedLoanId] = useState<number | null>(null);
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [deletingInvoiceId, setDeletingInvoiceId] = useState<number | null>(null);
  // Bill copy (re-print) of a saved payment.
  const [billReceipt, setBillReceipt] = useState<CollectionReceipt | null>(null);
  const [billLoadingId, setBillLoadingId] = useState<number | null>(null);
  const [billCompany, setBillCompany] = useState<{ name: string; address: string; contactNo: string; logoUrl: string } | null>(null);
  const [reloadCounter, setReloadCounter] = useState(0);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [pendingDeleteInvoiceId, setPendingDeleteInvoiceId] = useState<number | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [datasetMode, setDatasetMode] = useState<'fast' | 'full'>('fast');
  const [alertModal, setAlertModal] = useState<{ open: boolean; title: string; message: string }>({
    open: false,
    title: '',
    message: '',
  });

  const normalizeText = (value: string) =>
    String(value || '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const designationName = normalizeText(String(authUser?.designation?.name || ''));
  const roleNames = (authUser?.roles || []).map((role) => normalizeText(String(role?.name || '')));

  const isAdmin =
    normalizeText(String(authUser?.email || '')) === 'superadmin softcodelk com' ||
    designationName.includes('managing director') ||
    designationName.includes('business owner') ||
    designationName.includes('admin') ||
    roleNames.some((name) => name.includes('admin') || name.includes('managing director') || name.includes('business owner'));

  const isManager =
    designationName.includes('manager') ||
    designationName.includes('managing director') ||
    designationName.includes('business owner') ||
    roleNames.some((name) => name.includes('manager') || name.includes('managing director') || name.includes('business owner'));

  const isCollectionOfficer =
    designationName.includes('collection officer') ||
    roleNames.some((name) => name.includes('collection officer'));

  const canDeletePayments = isManager || isAdmin;

  const headers = useMemo(
    () => ({
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    }),
    [token]
  );

  /** Company name / address / logo for the bill header (loaded once, on the first bill). */
  const loadBillCompany = async () => {
    if (billCompany) return billCompany;
    const fallback = { name: 'BMS Collection Center', address: '', contactNo: '', logoUrl: '/media/company/logo' };
    try {
      const response = await axios.get(`${API_BASE}/companies`, { headers });
      const list: Array<Record<string, unknown>> = Array.isArray(response.data)
        ? response.data
        : Array.isArray(response.data?.data)
          ? response.data.data
          : [];
      const branchId = Number(authUser?.branch_id || 0);
      const company = list.find((item) => Number(item.id) === branchId) || list[0];
      if (!company) return fallback;
      const logoSource = String(company.logo_url || company.logo_path || '').trim();
      const logo = logoSource ? resolveStorageAssetUrl(logoSource) : '/media/company/logo';
      const info = {
        name: String(company.name || fallback.name),
        address: String(company.address || ''),
        contactNo: String(company.phone || ''),
        logoUrl: logoSource && logo.startsWith('/') ? `${getBackendOrigin()}${logo}` : logo,
      };
      setBillCompany(info);
      return info;
    } catch {
      return fallback;
    }
  };

  const openBillCopy = async (collectionId: number) => {
    if (!token || !collectionId || billLoadingId) return;
    setBillLoadingId(collectionId);
    try {
      const [response] = await Promise.all([
        axios.get(`${API_BASE}/microfinance/collections/${collectionId}/receipt`, { headers }),
        loadBillCompany(),
      ]);
      const receipt = response.data?.receipt as CollectionReceipt | undefined;
      if (!receipt) {
        openAlert('Bill not available', 'Could not build the bill for this payment.');
        return;
      }
      setBillReceipt(receipt);
    } catch (error) {
      const message =
        axios.isAxiosError(error) && typeof error.response?.data?.message === 'string'
          ? error.response.data.message
          : 'Could not load the bill. Please try again.';
      openAlert('Bill not available', message);
    } finally {
      setBillLoadingId(null);
    }
  };

  const fetchNotificationPreview = async (authToken: string) => {
    try {
      const response = await axios.get(`${API_BASE}/notifications/preview`, {
        headers: {
          Authorization: `Bearer ${authToken}`,
          Accept: 'application/json',
        },
        params: { limit: 4 },
      });
      setActionCenterTotalCount(Number(response.data?.action_center_total || 0));
    } catch {
      setActionCenterTotalCount(0);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('auth_user');
    router.push('/');
  };

  const displayName = String(authUser?.name || authUser?.email || 'User').trim();
  const roleName = String(authUser?.designation?.name || authUser?.roles?.[0]?.name || 'Staff').trim();

  const officerNameCandidates = useMemo(() => {
    const fullName = [authUser?.employee?.first_name || '', authUser?.employee?.last_name || '']
      .join(' ')
      .trim();

    return [authUser?.name, fullName, authUser?.email, authUser?.employee?.email]
        .map((v) => normalizeText(String(v || '')))
      .filter((v, i, arr) => v !== '' && arr.indexOf(v) === i);
  }, [authUser]);

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
      return;
    }

    setToken(storedToken);
    void fetchNotificationPreview(storedToken);

    const storedUser = localStorage.getItem('auth_user');
    if (storedUser) {
      try {
        setAuthUser(JSON.parse(storedUser));
      } catch {
        setAuthUser(null);
      }
    }
  }, [router]);

  useEffect(() => {
    if (!token) return;

    const loadPayments = async () => {
      const branchId = Number(authUser?.branch_id || 0);
      const userId = Number(authUser?.id || 0);
      const includeDeleted = canDeletePayments && showDeleted;
      const cacheKey = buildPaymentsCacheKey(branchId, datasetMode, includeDeleted, userId);

      const cached = readPaymentsCache(cacheKey);
      setIsSyncingData(true);
      setLoadStage(cached ? 'Refreshing cached payment data...' : 'Requesting payment records...');
      setLoadProgress(cached ? 28 : 8);

      if (cached) {
        setPayments(cached.payments);
        setLoansCatalog(cached.loansCatalog);
        setLoading(false);
      } else {
        setLoading(true);
      }

      try {
        const paymentRes = await axios.get(`${API_BASE}/microfinance/collections`, {
          headers,
          params: {
            include_deleted: includeDeleted ? 1 : 0,
            limit: datasetMode === 'fast' ? 500 : undefined,
          },
        });
        setLoadStage('Normalizing payment data...');
        setLoadProgress((prev) => Math.max(prev, 56));

        const rawPayments: PaymentRow[] = Array.isArray(paymentRes.data) ? paymentRes.data : [];

        const allPayments: PaymentRow[] = rawPayments.map((row) => {
          const relationMeta = row.loanRequest || row.loan_request;

          const customerNo =
            String(row.customer_no || relationMeta?.customer_no || '').trim();
          const loanCode = String(row.loan_code || relationMeta?.loan_code || '').trim();
          const customerName =
            String(row.customer_name || relationMeta?.customer_name || '').trim();
          const customerNic = String(row.customer_nic || relationMeta?.nic || '').trim();
          const normalizedOfficer = String(row.field_officer || relationMeta?.field_officer || '').trim();

          return {
            ...row,
            loan_code: loanCode || '-',
            customer_no: customerNo || '-',
            customer_name: customerName || '-',
            customer_nic: customerNic || '-',
            field_officer: normalizedOfficer || 'Unassigned',
            field_officer_id: Number(row.field_officer_id || relationMeta?.field_officer_id || 0),
            loanRequest: {
              id: relationMeta?.id,
              branch_id: relationMeta?.branch_id,
              customer_no: customerNo || '-',
              customer_name: customerName || '-',
              nic: customerNic || '-',
              loan_code: loanCode || '-',
              field_officer: normalizedOfficer || 'Unassigned',
              field_officer_id: Number(row.field_officer_id || relationMeta?.field_officer_id || 0),
              loan_amount: relationMeta?.loan_amount,
              net_disbursed_amount: relationMeta?.net_disbursed_amount,
              loan_request_date: relationMeta?.loan_request_date,
              created_at: relationMeta?.created_at,
            },
          };
        });
        setLoadStage('Applying branch and officer filters...');
        setLoadProgress((prev) => Math.max(prev, 74));

        const branchId = Number(authUser?.branch_id || 0);
        const authOfficerId = Number(authUser?.employee?.id || 0);

        const scopedPayments = allPayments.filter((row) => {
          const relationMeta = row.loanRequest || row.loan_request;
          const loanBranchId = Number(relationMeta?.branch_id || 0);
          const loanOfficerId = Number(row.field_officer_id || relationMeta?.field_officer_id || 0);
          const loanOfficer = normalizeText(String(row.field_officer || relationMeta?.field_officer || '').trim());

          if (isAdmin) {
            return true;
          }

          if (isManager) {
            return branchId > 0 && loanBranchId === branchId;
          }

          if (isCollectionOfficer) {
            const isOfficerIdMatch = authOfficerId > 0 && loanOfficerId > 0 ? loanOfficerId === authOfficerId : false;
            const isOfficerNameMatch = loanOfficer !== '' ? officerNameCandidates.includes(loanOfficer) : false;
            const isBranchMatch = branchId > 0 ? loanBranchId === branchId : true;
            return isBranchMatch && (isOfficerIdMatch || isOfficerNameMatch);
          }

          return branchId > 0 ? loanBranchId === branchId : false;
        });

        setPayments(scopedPayments);
        setLoadStage('Building loan lookup index...');
        setLoadProgress((prev) => Math.max(prev, 88));

        const loanMap = new Map<number, LoanLookupRow>();
        scopedPayments.forEach((row) => {
          const relationMeta = row.loanRequest || row.loan_request;
          const loanId = Number(row.mf_loan_request_id || relationMeta?.id || 0);
          if (!loanId || loanMap.has(loanId)) return;

          loanMap.set(loanId, {
            id: loanId,
            loan_code: String(row.loan_code || relationMeta?.loan_code || '-'),
            customer_no: String(row.customer_no || relationMeta?.customer_no || '-'),
            customer_name: String(row.customer_name || relationMeta?.customer_name || '-'),
            customer_nic: String(row.customer_nic || relationMeta?.nic || '-'),
            field_officer: String(row.field_officer || relationMeta?.field_officer || 'Unassigned'),
            issue_amount: Number(relationMeta?.net_disbursed_amount || relationMeta?.loan_amount || 0),
            issue_date: String(relationMeta?.loan_request_date || relationMeta?.created_at || ''),
          });
        });

        const catalog = Array.from(loanMap.values()).sort((a, b) => b.id - a.id);
        setLoansCatalog(catalog);
        writePaymentsCache(cacheKey, {
          savedAt: Date.now(),
          payments: scopedPayments,
          loansCatalog: catalog,
        });
        setLoadStage('Data loaded');
        setLoadProgress(100);
      } catch {
        setLoadStage('Unable to refresh data');
        setLoadProgress(100);
        if (!cached) {
          setPayments([]);
          setLoansCatalog([]);
        }
      } finally {
        setLoading(false);
        window.setTimeout(() => {
          setIsSyncingData(false);
        }, 380);
      }
    };

    loadPayments();
  }, [token, headers, isAdmin, isManager, isCollectionOfficer, authUser?.id, authUser?.branch_id, authUser?.employee?.id, officerNameCandidates, reloadCounter, canDeletePayments, showDeleted, datasetMode]);

  useEffect(() => {
    const hasLoanOrCustomerFilter = loanIdFilter.trim() !== '' || customerNoFilter.trim() !== '';
    if (hasLoanOrCustomerFilter && datasetMode === 'fast') {
      setDatasetMode('full');
    }
  }, [loanIdFilter, customerNoFilter, datasetMode]);

  useEffect(() => {
    if (!isSyncingData) return;

    const timer = window.setInterval(() => {
      setLoadProgress((prev) => {
        if (prev >= 92) return prev;
        return Math.min(92, prev + 3);
      });
    }, 180);

    return () => {
      window.clearInterval(timer);
    };
  }, [isSyncingData]);

  const openDeleteConfirm = (invoiceId: number) => {
    if (!canDeletePayments) {
      openAlert('Access Denied', 'Only manager-level users can delete payments.');
      return;
    }
    setPendingDeleteInvoiceId(invoiceId);
    setDeleteReason('');
    setDeleteConfirmOpen(true);
  };

  const closeDeleteConfirm = () => {
    setDeleteConfirmOpen(false);
    setPendingDeleteInvoiceId(null);
    setDeleteReason('');
  };

  const openAlert = (title: string, message: string) => {
    setAlertModal({ open: true, title, message });
  };

  const closeAlert = () => {
    setAlertModal({ open: false, title: '', message: '' });
  };

  const deleteInvoice = async () => {
    if (!token || deletingInvoiceId) return;
    if (!pendingDeleteInvoiceId) return;
    if (!canDeletePayments) {
      openAlert('Access Denied', 'Only manager-level users can delete payments.');
      return;
    }

    setDeletingInvoiceId(pendingDeleteInvoiceId);
    try {
      await axios.delete(`${API_BASE}/microfinance/collections/${pendingDeleteInvoiceId}`, {
        headers,
        data: {
          deletion_reason: deleteReason.trim() === '' ? null : deleteReason.trim(),
        },
      });

      setReloadCounter((prev) => prev + 1);
      closeDeleteConfirm();
      openAlert('Deleted', 'Invoice deleted. Loan balances were reversed successfully.');
    } catch (error: unknown) {
      const apiMessage =
        axios.isAxiosError(error) && typeof error.response?.data?.message === 'string'
          ? error.response.data.message
          : 'Failed to delete invoice. Please try again.';
      openAlert('Delete Failed', String(apiMessage));
    } finally {
      setDeletingInvoiceId(null);
    }
  };

  const filteredPayments = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    const from = fromDate ? new Date(`${fromDate}T00:00:00`) : null;
    const to = toDate ? new Date(`${toDate}T23:59:59`) : null;

    return payments.filter((row) => {
      const rowDate = getPaymentPrimaryDate(row);

      if (from && rowDate && !Number.isNaN(rowDate.getTime()) && rowDate < from) {
        return false;
      }

      if (to && rowDate && !Number.isNaN(rowDate.getTime()) && rowDate > to) {
        return false;
      }

      if (fieldOfficerFilter !== 'all') {
        const officer = String(row.field_officer || '').trim().toLowerCase();
        if (officer !== fieldOfficerFilter) {
          return false;
        }
      }

      if (loanIdFilter.trim() !== '' && !String(row.mf_loan_request_id || '').includes(loanIdFilter.trim())) {
        return false;
      }

      if (customerNoFilter.trim() !== '') {
        const customerNo = String(row.loanRequest?.customer_no || row.customer_no || '').toLowerCase();
        if (!customerNo.includes(customerNoFilter.trim().toLowerCase())) {
          return false;
        }
      }

      if (customerNicFilter.trim() !== '') {
        const customerNic = String(row.customer_nic || '').toLowerCase();
        if (!customerNic.includes(customerNicFilter.trim().toLowerCase())) {
          return false;
        }
      }

      if (customerNameFilter.trim() !== '') {
        const customerName = String(row.loanRequest?.customer_name || row.customer_name || '').toLowerCase();
        if (!customerName.includes(customerNameFilter.trim().toLowerCase())) {
          return false;
        }
      }

      if (invoiceNoFilter.trim() !== '') {
        const invoiceNo = resolveInvoiceNo(row).toLowerCase();
        if (!invoiceNo.includes(invoiceNoFilter.trim().toLowerCase())) {
          return false;
        }
      }

      if (!keyword) return true;

      const haystack = [
        resolveInvoiceNo(row),
        row.loanRequest?.customer_no || '',
        row.loanRequest?.customer_name || '',
        row.customer_nic || '',
        row.field_officer || '',
        row.payment_type || '',
        row.payment_reference || '',
        row.collection_date || '',
        row.note || '',
      ]
        .join(' ')
        .toLowerCase();

      return haystack.includes(keyword);
    });
  }, [
    payments,
    query,
    fromDate,
    toDate,
    fieldOfficerFilter,
    loanIdFilter,
    customerNoFilter,
    customerNicFilter,
    customerNameFilter,
    invoiceNoFilter,
  ]);

  const officerOptions = useMemo(() => {
    const values = Array.from(
      new Set(
        payments
          .map((row) => String(row.field_officer || '').trim())
          .filter((value) => value !== '' && value !== 'Unassigned')
      )
    ).sort((a, b) => a.localeCompare(b));

    return values;
  }, [payments]);

  const showLoanLookup =
    loanIdFilter.trim() !== '' ||
    customerNoFilter.trim() !== '' ||
    customerNicFilter.trim() !== '' ||
    customerNameFilter.trim() !== '';

  const matchingLoans = useMemo(() => {
    if (!showLoanLookup) return [];

    const loanIdKeyword = loanIdFilter.trim().toLowerCase();
    const loanCodeKeyword = customerNoFilter.trim().toLowerCase();
    const nicKeyword = customerNicFilter.trim().toLowerCase();
    const nameKeyword = customerNameFilter.trim().toLowerCase();

    return loansCatalog
      .filter((loan) => {
        if (loanIdKeyword && !String(loan.id).toLowerCase().includes(loanIdKeyword)) return false;
        if (loanCodeKeyword && !String(loan.customer_no || '').toLowerCase().includes(loanCodeKeyword)) return false;
        if (nicKeyword && !String(loan.customer_nic || '').toLowerCase().includes(nicKeyword)) return false;
        if (nameKeyword && !String(loan.customer_name || '').toLowerCase().includes(nameKeyword)) return false;
        return true;
      })
      .slice(0, 20);
  }, [showLoanLookup, loansCatalog, loanIdFilter, customerNoFilter, customerNicFilter, customerNameFilter]);

  const selectedLoan = useMemo(
    () => loansCatalog.find((loan) => loan.id === selectedLoanId) || null,
    [loansCatalog, selectedLoanId]
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [query, fromDate, toDate, fieldOfficerFilter, loanIdFilter, customerNoFilter, customerNicFilter, customerNameFilter, invoiceNoFilter, pageSize]);

  const selectedLoanPayments = useMemo(() => {
    if (!selectedLoanId) return [];

    return payments
      .filter((row) => Number(row.mf_loan_request_id || 0) === selectedLoanId)
      .sort((a, b) => {
        const aTime = getPaymentPrimaryDate(a)?.getTime() ?? 0;
        const bTime = getPaymentPrimaryDate(b)?.getTime() ?? 0;
        return (Number.isNaN(bTime) ? 0 : bTime) - (Number.isNaN(aTime) ? 0 : aTime);
      });
  }, [payments, selectedLoanId]);

  const selectedLoanTimeline = useMemo(() => {
    if (!selectedLoan) return [];

    const orderedPayments = [...selectedLoanPayments].sort((a, b) => {
      const aTime = getPaymentPrimaryDate(a)?.getTime() ?? 0;
      const bTime = getPaymentPrimaryDate(b)?.getTime() ?? 0;
      return (Number.isNaN(aTime) ? 0 : aTime) - (Number.isNaN(bTime) ? 0 : bTime);
    });

    let runningBalance = Number(selectedLoan.issue_amount || 0);

    const timeline: Array<{
      id: string | number;
      kind: 'issue' | 'payment';
      date: string;
      created_at?: string | null;
      customer_no: string;
      customer_name: string;
      field_officer: string;
      payment_type: string;
      payment_reference: string;
      invoice_no?: string;
      collected_amount: number;
      capital_amount: number;
      interest_amount: number;
      penalty_amount: number;
      balance: number;
      note: string;
      is_deleted?: boolean;
      deleted_by_name?: string;
      deletion_reason?: string;
    }> = [
      {
        id: `issue-${selectedLoan.id}`,
        kind: 'issue',
        date: selectedLoan.issue_date,
        customer_no: selectedLoan.customer_no,
        customer_name: selectedLoan.customer_name,
        field_officer: selectedLoan.field_officer,
        payment_type: 'loan_issue',
        payment_reference: '-',
        collected_amount: 0,
        capital_amount: 0,
        interest_amount: 0,
        penalty_amount: 0,
        balance: runningBalance,
        note: 'Loan issued',
        is_deleted: false,
        deleted_by_name: '',
        deletion_reason: '',
      },
    ];

    orderedPayments.forEach((row) => {
      const capitalDeduction = Number(row.capital_amount || 0);
      runningBalance = Math.max(runningBalance - capitalDeduction, 0);

      timeline.push({
        id: row.id,
        kind: 'payment',
        date: String(row.collection_date || row.created_at || ''),
        created_at: row.created_at,
        customer_no: row.loanRequest?.customer_no || row.customer_no || '-',
        customer_name: row.loanRequest?.customer_name || row.customer_name || '-',
        field_officer: row.field_officer || '-',
        payment_type: String(row.payment_type || '-'),
        payment_reference: row.payment_reference || '-',
        invoice_no: resolveInvoiceNo(row),
        collected_amount: Number(row.collected_amount || 0),
        capital_amount: Number(row.capital_amount || 0),
        interest_amount: Number(row.interest_amount || 0),
        penalty_amount: Number(row.penalty_amount || 0),
        balance: runningBalance,
        note: row.note || '-',
        is_deleted: Boolean(row.is_deleted),
        deleted_by_name: String(row.deleted_by_name || ''),
        deletion_reason: String(row.deletion_reason || ''),
      });
    });

    return timeline;
  }, [selectedLoan, selectedLoanPayments]);

  const selectedLoanHistoryStats = useMemo(() => {
    return selectedLoanPayments.reduce(
      (acc, row) => {
        acc.count += 1;
        acc.collected += Number(row.collected_amount || 0);
        acc.capital += Number(row.capital_amount || 0);
        acc.interest += Number(row.interest_amount || 0);
        return acc;
      },
      { count: 0, collected: 0, capital: 0, interest: 0 }
    );
  }, [selectedLoanPayments]);

  const totals = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);

    let totalAmount = 0;
    let totalCapital = 0;
    let totalInterest = 0;
    let todayAmount = 0;
    let cashCount = 0;
    let bankCount = 0;

    filteredPayments.forEach((row) => {
      const amount = Number(row.collected_amount || 0);
      const capital = Number(row.capital_amount || 0);
      const interest = Number(row.interest_amount || 0);
      const date = String(row.collection_date || '').slice(0, 10);
      const payType = String(row.payment_type || '').toLowerCase();

      totalAmount += amount;
      totalCapital += capital;
      totalInterest += interest;
      if (date === today) todayAmount += amount;

      if (payType === 'cash') {
        cashCount += 1;
      } else if (payType === 'check' || payType === 'bank_transfer') {
        bankCount += 1;
      }
    });

    return {
      count: filteredPayments.length,
      totalAmount,
      totalCapital,
      totalInterest,
      todayAmount,
      cashCount,
      bankCount,
    };
  }, [filteredPayments]);

  const totalPages = Math.max(1, Math.ceil(filteredPayments.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const paginatedPayments = filteredPayments.slice(startIndex, startIndex + pageSize);

  const formatDisplayDateTime = (collectionDate?: string | null, createdAt?: string | null) => {
    const dateText = String(collectionDate || '').trim();
    const createdText = String(createdAt || '').trim();

    // Business collection date should be treated as a pure date, without timezone-converted time.
    const collectionDateOnly = formatDateOnlyText(dateText);
    if (collectionDateOnly) {
      const parsedCreated = parseDateValue(createdText);
      const createdHasTime = hasExplicitTime(createdText);

      if (parsedCreated && createdHasTime) {
        const timePart = new Intl.DateTimeFormat('en-LK', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        }).format(parsedCreated);

        return `${collectionDateOnly} ${timePart}`;
      }

      return collectionDateOnly;
    }

    const parsedCollection = parseDateValue(dateText);
    const parsedCreated = parseDateValue(createdText);

    const hasCollection = parsedCollection !== null;
    const hasCreated = parsedCreated !== null;

    if (!hasCollection && !hasCreated) {
      return dateText || createdText || '-';
    }

    const baseDate = hasCollection ? parsedCollection! : parsedCreated!;
    const datePart = new Intl.DateTimeFormat('en-LK', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
    }).format(baseDate);

    // Show time only when the source value explicitly includes time.
    const collectionHasTime = hasExplicitTime(dateText);
    const createdHasTime = hasExplicitTime(createdText);

    let timeSource: Date | null = null;
    if (hasCollection && collectionHasTime) {
      timeSource = parsedCollection;
    } else if (!hasCollection && hasCreated && createdHasTime) {
      timeSource = parsedCreated;
    }

    if (!timeSource) return datePart;

    const timePart = new Intl.DateTimeFormat('en-LK', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(timeSource);

    return `${datePart} ${timePart}`;
  };

  if (!token) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="h-14 w-14 animate-spin rounded-full border-4 border-cyan-100 border-t-cyan-600" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 p-6 relative overflow-hidden">

      <div className="relative z-10 max-w-none mx-auto space-y-6">
        <ModuleTopBar
          title="Payments"
          onBack={() => router.push('/dashboard/microfinance')}
          backLabel="Back to Microfinance"
          actionCenterCount={actionCenterTotalCount}
          displayName={displayName}
          roleName={roleName}
          onLogout={handleLogout}
          inset
        />

        <div className="rounded-lg border border-slate-200 bg-white p-6 text-slate-900 shadow-sm md:p-7">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div>
              <span className="inline-flex items-center gap-2 text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Finance Collections Studio
              </span>
              <h1 className="text-slate-900 mt-3 text-xl font-semibold">Microfinance Payments</h1>
              <p className="text-sm text-slate-500 mt-1 max-w-2xl">Track received payments, methods, and transaction references with a richer real-time operations view.</p>
            </div>
            <button
              onClick={() => router.push('/dashboard/microfinance')}
              className="px-4 py-2 rounded-lg bg-white hover:bg-slate-50 text-slate-900 text-sm font-semibold border border-slate-200 shadow-sm"
            >
              Back
            </button>
          </div>

          <div className="mt-5 grid grid-cols-1 md:grid-cols-3 xl:grid-cols-6 gap-3">
            <div className="rounded-lg bg-white border border-slate-200 p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">Payments</p>
              <p className="text-xl font-bold text-slate-900 mt-1">{totals.count}</p>
            </div>
            <div className="rounded-lg bg-white border border-cyan-100 shadow-sm p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">Total Collection</p>
              <p className="text-lg md:text-xl font-bold text-slate-900 mt-1">
                {new Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR', maximumFractionDigits: 2 }).format(totals.totalAmount)}
              </p>
            </div>
            <div className="rounded-lg bg-white border border-sky-100 shadow-sm p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">Total Capital</p>
              <p className="text-lg md:text-xl font-bold text-slate-900 mt-1">
                {new Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR', maximumFractionDigits: 2 }).format(totals.totalCapital)}
              </p>
            </div>
            <div className="rounded-lg bg-white border border-indigo-100 shadow-sm p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">Total Interest</p>
              <p className="text-lg md:text-xl font-bold text-slate-900 mt-1">
                {new Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR', maximumFractionDigits: 2 }).format(totals.totalInterest)}
              </p>
            </div>
            <div className="rounded-lg bg-white border border-emerald-100 shadow-sm p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">Today Collected</p>
              <p className="text-lg md:text-xl font-bold text-emerald-700 mt-1">
                {new Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR', maximumFractionDigits: 2 }).format(totals.todayAmount)}
              </p>
            </div>
            <div className="rounded-lg bg-white border border-amber-100 shadow-sm p-4">
              <p className="text-xs uppercase tracking-wide text-slate-500">Cash / Bank</p>
              <p className="text-xl font-bold text-slate-900 mt-1">{totals.cashCount} / {totals.bankCount}</p>
            </div>
          </div>

          <div className="mt-4 rounded-lg border border-cyan-100/70 bg-white px-3 py-2 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
            <p>
              Data mode: <span className="font-bold uppercase">{datasetMode}</span>
              {datasetMode === 'fast' ? ' (loads latest 500 transactions first)' : ' (loads full transaction history)'}
            </p>
            <button
              type="button"
              onClick={() => setDatasetMode((prev) => (prev === 'fast' ? 'full' : 'fast'))}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-900 hover:bg-slate-50"
            >
              {datasetMode === 'fast' ? 'Load Full History' : 'Use Fast Mode'}
            </button>
          </div>
        </div>

        <div className="bg-white rounded-lg border border-cyan-100 shadow-sm p-4 md:p-5">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <h2 className="text-xl font-semibold text-slate-900">
              {selectedLoan
                ? `Payment History - ${selectedLoan.customer_no} | ${selectedLoan.customer_name}`
                : 'Payment Transactions'}
            </h2>
            <div className="relative min-w-[280px]">
              <input
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-cyan-100 bg-white text-sm text-black shadow-sm focus:outline-none focus:ring-2 focus:ring-cyan-200"
                placeholder="Search by loan, customer, field officer, type, reference"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <span className="absolute left-3 top-2.5 text-slate-400 text-sm">⌕</span>
            </div>
          </div>

          {(loading || isSyncingData) && (
            <div className="mt-3 rounded-lg border border-cyan-100 bg-white px-3 py-2.5">
              <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-cyan-900">
                <span>{loadStage}</span>
                <span>{Math.max(0, Math.min(100, Math.round(loadProgress)))}%</span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-cyan-100">
                <div
                  className="h-full rounded-full bg-cyan-500 transition ease-out"
                  style={{ width: `${Math.max(0, Math.min(100, loadProgress))}%` }}
                />
              </div>
            </div>
          )}

          <div className="mt-3 grid grid-cols-1 md:grid-cols-4 gap-2 rounded-lg border border-cyan-100 bg-cyan-50/70 p-3">
            <div>
              <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">From Date</label>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border border-cyan-100 bg-white text-sm text-slate-900 shadow-sm"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">To Date</label>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border border-cyan-100 bg-white text-sm text-slate-900 shadow-sm"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Field Officer</label>
              <select
                value={fieldOfficerFilter}
                onChange={(e) => setFieldOfficerFilter(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border border-cyan-100 bg-white text-sm text-slate-900 shadow-sm"
              >
                <option value="all">All Officers</option>
                {officerOptions.map((officer) => (
                  <option key={officer} value={officer.toLowerCase()}>
                    {officer}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end">
              <button
                type="button"
                onClick={() => {
                  setFromDate('');
                  setToDate('');
                  setFieldOfficerFilter('all');
                  setLoanIdFilter('');
                  setCustomerNoFilter('');
                  setCustomerNicFilter('');
                  setCustomerNameFilter('');
                  setInvoiceNoFilter('');
                  setSelectedLoanId(null);
                  setIsHistoryModalOpen(false);
                  setQuery('');
                  setShowDeleted(false);
                }}
                className="w-full px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold border border-slate-200"
              >
                Reset Filters
              </button>
            </div>
          </div>

          {canDeletePayments && (
            <div className="mt-2 flex items-center justify-end">
              <label className="inline-flex items-center gap-2 rounded-lg border border-cyan-100 bg-cyan-50/60 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-cyan-800">
                <input
                  type="checkbox"
                  checked={showDeleted}
                  onChange={(e) => setShowDeleted(e.target.checked)}
                  className="h-4 w-4 rounded border-cyan-300 text-cyan-600 focus:ring-cyan-500"
                />
                Show Deleted Records
              </label>
            </div>
          )}

          <div className="mt-2 grid grid-cols-1 md:grid-cols-5 gap-2 rounded-lg border border-cyan-100 bg-white p-3">
            <div>
              <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Loan ID</label>
              <input
                value={loanIdFilter}
                onChange={(e) => {
                  setSelectedLoanId(null);
                  setIsHistoryModalOpen(false);
                  setLoanIdFilter(e.target.value);
                }}
                className="mt-1 w-full px-3 py-2 rounded-lg border border-cyan-100 bg-white text-sm text-slate-900 shadow-sm"
                placeholder="e.g. 120"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Loan Code / Customer No</label>
              <input
                value={customerNoFilter}
                onChange={(e) => {
                  setSelectedLoanId(null);
                  setIsHistoryModalOpen(false);
                  setCustomerNoFilter(e.target.value);
                }}
                className="mt-1 w-full px-3 py-2 rounded-lg border border-cyan-100 bg-white text-sm text-slate-900 shadow-sm"
                placeholder="e.g. RL-001"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Customer NIC</label>
              <input
                value={customerNicFilter}
                onChange={(e) => {
                  setSelectedLoanId(null);
                  setIsHistoryModalOpen(false);
                  setCustomerNicFilter(e.target.value);
                }}
                className="mt-1 w-full px-3 py-2 rounded-lg border border-cyan-100 bg-white text-sm text-slate-900 shadow-sm"
                placeholder="NIC / passport"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Customer Name</label>
              <input
                value={customerNameFilter}
                onChange={(e) => {
                  setSelectedLoanId(null);
                  setIsHistoryModalOpen(false);
                  setCustomerNameFilter(e.target.value);
                }}
                className="mt-1 w-full px-3 py-2 rounded-lg border border-cyan-100 bg-white text-sm text-slate-900 shadow-sm"
                placeholder="Customer name"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Invoice No</label>
              <input
                value={invoiceNoFilter}
                onChange={(e) => {
                  setSelectedLoanId(null);
                  setIsHistoryModalOpen(false);
                  setInvoiceNoFilter(e.target.value);
                }}
                className="mt-1 w-full px-3 py-2 rounded-lg border border-cyan-100 bg-white text-sm text-slate-900 shadow-sm"
                placeholder="e.g. INV-MF-000123"
              />
            </div>
          </div>

          {datasetMode === 'full' && (loanIdFilter.trim() !== '' || customerNoFilter.trim() !== '') && (
            <p className="mt-2 text-xs font-semibold text-cyan-800">
              Full invoice history loaded for Loan ID / Customer No filtering.
            </p>
          )}

          {showLoanLookup && (
            <div className="mt-3 rounded-lg border border-cyan-100 bg-cyan-50/60 p-3">
              <p className="text-xs font-semibold text-cyan-800 uppercase tracking-wide mb-2">Matching Loans</p>
              {matchingLoans.length === 0 ? (
                <p className="text-sm text-slate-600">No matching loans found.</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-52 overflow-auto pr-1">
                  {matchingLoans.map((loan) => (
                    <button
                      key={loan.id}
                      type="button"
                      onClick={() => {
                        setSelectedLoanId(loan.id);
                        setLoanIdFilter(String(loan.id));
                        setCustomerNoFilter(loan.customer_no);
                        setCustomerNicFilter(loan.customer_nic === '-' ? '' : loan.customer_nic);
                        setCustomerNameFilter(loan.customer_name === '-' ? '' : loan.customer_name);
                        setIsHistoryModalOpen(true);
                      }}
                      className={`text-left rounded-lg border px-3 py-2 transition-colors ${
 selectedLoanId === loan.id
 ? 'border-cyan-300 bg-white text-cyan-900'
 : 'border-cyan-100 bg-white hover:bg-white text-slate-700'
 }`}
                    >
                      <p className="text-sm font-semibold">{loan.loan_code || '-'} | {loan.customer_no}</p>
                      <p className="text-xs text-slate-600">{loan.customer_name} | NIC: {loan.customer_nic}</p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {loading ? (
            <div className="mt-4 rounded-lg border border-cyan-100 bg-cyan-100/60 p-8 text-sm text-slate-700 text-center">
              Loading payment records...
            </div>
          ) : filteredPayments.length === 0 ? (
            <div className="mt-4 rounded-lg border border-cyan-100 bg-cyan-100/60 p-8 text-sm text-slate-700 text-center">
              No payment records found.
            </div>
          ) : (
            <>
              <div className="mt-4 overflow-x-auto rounded-lg border border-cyan-100 shadow-sm">
                <table className="min-w-full text-sm text-left text-slate-700 bg-white">
                  <thead className="bg-cyan-50 text-slate-700">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Date & Time</th>
                      <th className="px-3 py-2 font-semibold">Invoice No</th>
                      <th className="px-3 py-2 font-semibold">Loan Code</th>
                      <th className="px-3 py-2 font-semibold">Customer No</th>
                      <th className="px-3 py-2 font-semibold">Customer</th>
                      <th className="px-3 py-2 font-semibold">Customer NIC</th>
                      <th className="px-3 py-2 font-semibold">Field Officer</th>
                      <th className="px-3 py-2 font-semibold">Type</th>
                      <th className="px-3 py-2 font-semibold">Reference</th>
                      <th className="px-3 py-2 font-semibold">Collected</th>
                      <th className="px-3 py-2 font-semibold">Capital</th>
                      <th className="px-3 py-2 font-semibold">Interest</th>
                      <th className="px-3 py-2 font-semibold">Penalty</th>
                      <th className="px-3 py-2 font-semibold">Note</th>
                      <th className="px-3 py-2 font-semibold">Record</th>
                      <th className="px-3 py-2 font-semibold">Deleted By</th>
                      <th className="px-3 py-2 font-semibold">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedPayments.map((row) => (
                      <tr key={row.id} className="border-b border-cyan-100/90 last:border-b-0 odd:bg-white even:bg-cyan-50/25 hover:bg-cyan-50/55 transition-colors">
                        <td className="px-3 py-2">{formatDisplayDateTime(row.collection_date, row.created_at)}</td>
                        <td className="px-3 py-2 font-semibold text-cyan-800">{resolveInvoiceNo(row)}</td>
                        <td className="px-3 py-2 font-semibold text-slate-900">{row.loan_code || '-'}</td>
                        <td className="px-3 py-2">{row.loanRequest?.customer_no || row.customer_no || '-'}</td>
                        <td className="px-3 py-2">{row.loanRequest?.customer_name || row.customer_name || '-'}</td>
                        <td className="px-3 py-2">{row.customer_nic || '-'}</td>
                        <td className="px-3 py-2">{row.field_officer || '-'}</td>
                        <td className="px-3 py-2 capitalize">{String(row.payment_type || '-').replace('_', ' ')}</td>
                        <td className="px-3 py-2">{row.payment_reference || '-'}</td>
                        <td className="px-3 py-2 font-semibold text-emerald-700">{Number(row.collected_amount || 0).toFixed(2)}</td>
                        <td className="px-3 py-2">{Number(row.capital_amount || 0).toFixed(2)}</td>
                        <td className="px-3 py-2">{Number(row.interest_amount || 0).toFixed(2)}</td>
                        <td className="px-3 py-2">{Number(row.penalty_amount || 0).toFixed(2)}</td>
                        <td className="px-3 py-2">{row.note || '-'}</td>
                        <td className="px-3 py-2">
                          <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold ${row.is_deleted ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>
                            {row.is_deleted ? 'Deleted' : 'Active'}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-xs text-slate-600">
                          {row.is_deleted
                            ? `${row.deleted_by_name || '-'}${row.deletion_reason ? ` (${row.deletion_reason})` : ''}`
                            : '-'}
                        </td>
                        <td className="px-3 py-2">
                          {row.is_deleted ? (
                            <span className="text-xs text-slate-400">-</span>
                          ) : (
                            <div className="flex items-center gap-1.5 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => void openBillCopy(row.id)}
                                disabled={billLoadingId !== null}
                                title="Preview and print a copy of this bill"
                                className="rounded-lg bg-indigo-100 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-200 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                {billLoadingId === row.id ? 'Loading...' : 'Bill'}
                              </button>
                              {canDeletePayments && (
                                <button
                                  type="button"
                                  onClick={() => openDeleteConfirm(row.id)}
                                  disabled={deletingInvoiceId === row.id}
                                  className="rounded-lg bg-rose-100 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-200 disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                  {deletingInvoiceId === row.id ? 'Deleting...' : 'Delete'}
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-slate-600">
                  Showing {filteredPayments.length === 0 ? 0 : startIndex + 1}-{Math.min(startIndex + pageSize, filteredPayments.length)} of {filteredPayments.length}
                </p>

                <div className="flex items-center gap-2">
                  <label className="text-sm text-slate-600">Rows:</label>
                  <select
                    className="px-2 py-1 rounded-lg border border-cyan-100 bg-white text-sm text-slate-800"
                    value={pageSize}
                    onChange={(e) => setPageSize(Number(e.target.value))}
                  >
                    <option value={5}>5</option>
                    <option value={10}>10</option>
                    <option value={20}>20</option>
                    <option value={50}>50</option>
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                    disabled={safePage === 1}
                    className="px-3 py-1.5 rounded-lg border border-cyan-100 bg-white text-sm text-slate-700 disabled:opacity-50"
                  >
                    Prev
                  </button>
                  <span className="px-3 py-1.5 rounded-lg border border-cyan-100 bg-white text-sm text-slate-700">
                    Page {safePage} of {totalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                    disabled={safePage === totalPages}
                    className="px-3 py-1.5 rounded-lg border border-cyan-100 bg-white text-sm text-slate-700 disabled:opacity-50"
                  >
                    Next
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {isHistoryModalOpen && selectedLoan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 md:p-6">
          <button
            type="button"
            aria-label="Close payment history modal"
            className="absolute inset-0 bg-slate-900/60-[2px]"
            onClick={() => setIsHistoryModalOpen(false)}
          />

          <div className="relative z-10 w-full max-w-6xl max-h-[90vh] overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
            
            

            <div className="relative border-b border-cyan-100/80 px-5 py-5 md:px-6 bg-cyan-100/80">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="inline-flex items-center gap-2 text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    Loan Payment History
                  </p>
                  <h3 className="text-xl font-extrabold text-slate-900 mt-3">
                  {selectedLoan.loan_code || '-'} | {selectedLoan.customer_no}
                  </h3>
                  <p className="text-sm text-slate-700 mt-1.5">
                    {selectedLoan.customer_name} | NIC: {selectedLoan.customer_nic}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsHistoryModalOpen(false)}
                  className="shrink-0 rounded-lg border border-cyan-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-white transition-colors"
                >
                  Close
                </button>
              </div>

              <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                <div className="rounded-lg border border-slate-200 bg-white px-3 py-3 sm:px-4 sm:py-3.5 min-h-[84px] flex flex-col justify-between">
                  <p className="text-[10px] sm:text-[11px] uppercase tracking-wide text-slate-500">Payments</p>
                  <p className="text-base sm:text-lg lg:text-xl leading-tight font-extrabold text-slate-900 break-words">{selectedLoanHistoryStats.count}</p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white px-3 py-3 sm:px-4 sm:py-3.5 min-h-[84px] flex flex-col justify-between">
                  <p className="text-[10px] sm:text-[11px] uppercase tracking-wide text-slate-500">Collected</p>
                  <p className="text-base sm:text-lg lg:text-xl leading-tight font-extrabold text-emerald-700 break-words [overflow-wrap:anywhere]">
                    {new Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR', maximumFractionDigits: 2 }).format(selectedLoanHistoryStats.collected)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white px-3 py-3 sm:px-4 sm:py-3.5 min-h-[84px] flex flex-col justify-between">
                  <p className="text-[10px] sm:text-[11px] uppercase tracking-wide text-slate-500">Capital</p>
                  <p className="text-base sm:text-lg lg:text-xl leading-tight font-extrabold text-slate-900 break-words [overflow-wrap:anywhere]">
                    {new Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR', maximumFractionDigits: 2 }).format(selectedLoanHistoryStats.capital)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white px-3 py-3 sm:px-4 sm:py-3.5 min-h-[84px] flex flex-col justify-between">
                  <p className="text-[10px] sm:text-[11px] uppercase tracking-wide text-slate-500">Interest</p>
                  <p className="text-base sm:text-lg lg:text-xl leading-tight font-extrabold text-slate-900 break-words [overflow-wrap:anywhere]">
                    {new Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR', maximumFractionDigits: 2 }).format(selectedLoanHistoryStats.interest)}
                  </p>
                </div>
              </div>
            </div>

            <div className="relative p-5 md:p-6 overflow-auto max-h-[72vh]">
              {selectedLoanTimeline.length === 0 ? (
                <div className="rounded-lg border border-cyan-100 bg-cyan-50/80 p-10 text-sm text-slate-700 text-center">
                  No payment records found for this loan.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-cyan-100 shadow-sm">
                  <table className="min-w-full text-sm text-left text-slate-700 bg-white">
                    <thead className="sticky top-0 z-10 bg-cyan-50 text-slate-700">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Date & Time</th>
                        <th className="px-3 py-2 font-semibold">Invoice No</th>
                        <th className="px-3 py-2 font-semibold">Loan Code</th>
                        <th className="px-3 py-2 font-semibold">Customer</th>
                        <th className="px-3 py-2 font-semibold">Field Officer</th>
                        <th className="px-3 py-2 font-semibold">Type</th>
                        <th className="px-3 py-2 font-semibold">Reference</th>
                        <th className="px-3 py-2 font-semibold">Collected</th>
                        <th className="px-3 py-2 font-semibold">Capital</th>
                        <th className="px-3 py-2 font-semibold">Interest</th>
                        <th className="px-3 py-2 font-semibold">Penalty</th>
                        <th className="px-3 py-2 font-semibold">Balance</th>
                        <th className="px-3 py-2 font-semibold">Note</th>
                        <th className="px-3 py-2 font-semibold">Record</th>
                        <th className="px-3 py-2 font-semibold">Deleted By</th>
                        <th className="px-3 py-2 font-semibold">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedLoanTimeline.map((row) => (
                        <tr key={row.id} className="border-b border-cyan-100/80 last:border-b-0 odd:bg-white even:bg-cyan-50/25 hover:bg-cyan-50/60 transition-colors">
                          <td className="px-3 py-2">{formatDisplayDateTime(row.date, row.created_at)}</td>
                          <td className="px-3 py-2 font-semibold text-cyan-800">{row.kind === 'payment' ? String(row.invoice_no || '-') : '-'}</td>
                          <td className="px-3 py-2 font-semibold text-slate-900">{row.customer_no}</td>
                          <td className="px-3 py-2">{row.customer_name}</td>
                          <td className="px-3 py-2">{row.field_officer}</td>
                          <td className="px-3 py-2">
                            <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold capitalize ${
 row.kind === 'issue'
 ? 'border-violet-200 bg-violet-50 text-violet-800'
 : 'border-cyan-200 bg-cyan-50 text-cyan-800'
 }`}>
                              {String(row.payment_type || '-').replace('_', ' ')}
                            </span>
                          </td>
                          <td className="px-3 py-2">{row.payment_reference}</td>
                          <td className={`px-3 py-2 font-semibold ${row.kind === 'issue' ? 'text-violet-700' : 'text-emerald-700'}`}>
                            {Number(row.collected_amount || 0).toFixed(2)}
                          </td>
                          <td className="px-3 py-2">{Number(row.capital_amount || 0).toFixed(2)}</td>
                          <td className="px-3 py-2">{Number(row.interest_amount || 0).toFixed(2)}</td>
                          <td className="px-3 py-2">{Number(row.penalty_amount || 0).toFixed(2)}</td>
                          <td className="px-3 py-2 font-semibold text-rose-700">{Number(row.balance || 0).toFixed(2)}</td>
                          <td className="px-3 py-2">{row.note}</td>
                          <td className="px-3 py-2">
                            <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold ${row.is_deleted ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>
                              {row.is_deleted ? 'Deleted' : 'Active'}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-xs text-slate-600">
                            {row.is_deleted
                              ? `${row.deleted_by_name || '-'}${row.deletion_reason ? ` (${row.deletion_reason})` : ''}`
                              : '-'}
                          </td>
                          <td className="px-3 py-2">
                            {row.kind === 'payment' && !row.is_deleted ? (
                              <div className="flex items-center gap-1.5 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => void openBillCopy(Number(row.id))}
                                  disabled={billLoadingId !== null}
                                  title="Preview and print a copy of this bill"
                                  className="rounded-lg bg-indigo-100 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-200 disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                  {billLoadingId === Number(row.id) ? 'Loading...' : 'Bill'}
                                </button>
                                {canDeletePayments && (
                                  <button
                                    type="button"
                                    onClick={() => openDeleteConfirm(Number(row.id))}
                                    disabled={deletingInvoiceId === Number(row.id)}
                                    className="rounded-lg bg-rose-100 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-200 disabled:cursor-not-allowed disabled:opacity-60"
                                  >
                                    {deletingInvoiceId === Number(row.id) ? 'Deleting...' : 'Delete'}
                                  </button>
                                )}
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">-</span>
                            )}
                          </td>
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

      <CollectionReceiptBill
        open={billReceipt !== null}
        receipt={billReceipt}
        companyName={billCompany?.name}
        companyAddress={billCompany?.address}
        companyContactNo={billCompany?.contactNo}
        companyLogoUrl={billCompany?.logoUrl}
        onClose={() => setBillReceipt(null)}
      />

      {canDeletePayments && deleteConfirmOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Close delete confirmation"
            className="absolute inset-0 bg-slate-900/55-[2px]"
            onClick={closeDeleteConfirm}
          />
          <div className="relative z-10 w-full max-w-md rounded-lg border border-rose-100 bg-white p-5 shadow-xl">
            <h3 className="text-lg font-bold text-slate-900">Delete Invoice</h3>
            <p className="mt-2 text-sm text-slate-600">
              Deleting this invoice will reverse the loan balance and related repayment values. This action keeps the deleted record for audit history.
            </p>
            <label className="mt-4 block text-xs font-semibold uppercase tracking-wide text-slate-600">Reason (Optional)</label>
            <textarea
              value={deleteReason}
              onChange={(e) => setDeleteReason(e.target.value)}
              rows={3}
              className="mt-1 w-full rounded-lg border border-rose-100 bg-white px-3 py-2 text-sm text-slate-900"
              placeholder="Reason for deletion"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={closeDeleteConfirm}
                className="rounded-lg bg-slate-100 px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={deleteInvoice}
                disabled={deletingInvoiceId !== null}
                className="rounded-lg bg-rose-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {deletingInvoiceId !== null ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {alertModal.open && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Close alert"
            className="absolute inset-0 bg-slate-900/55-[2px]"
            onClick={closeAlert}
          />
          <div className="relative z-10 w-full max-w-sm rounded-lg border border-cyan-100 bg-white p-5 shadow-xl">
            <h3 className="text-lg font-bold text-slate-900">{alertModal.title}</h3>
            <p className="mt-2 text-sm text-slate-600">{alertModal.message}</p>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={closeAlert}
                className="rounded-lg bg-cyan-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-cyan-700"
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
