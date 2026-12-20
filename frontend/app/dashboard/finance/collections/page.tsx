'use client';

import ModuleTopBar from '@/app/components/ModuleTopBar';
import PageSkeleton, { InlineSkeleton } from '@/app/components/PageSkeleton';
import CompanyNameText from '@/app/components/CompanyNameText';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import CollectionReceiptBill, { type CollectionReceipt } from '@/app/components/collections/CollectionReceiptBill';
import { getApiBaseUrl, getBackendOrigin, resolveStorageAssetUrl } from '@/lib/api';
import { SOFTWARE_CREDIT } from '@/lib/softwareCredit';
import { WidgetCloseGate } from '@/lib/useWidgetsFixed';
import { ArrowLeft, CalendarDays, Eye, HandCoins, History, Search, ShieldCheck, Trash2, Users, Wallet } from 'lucide-react';

type FinanceRow = {
  id: number;
  finance_type?: string | null;
  product_type?: string | null;
  asset_reference?: string | null;
  amount?: number | string | null;
  down_payment?: number | string | null;
  vehicle_details?: {
    vehicle_no?: string | null;
    chassis_no?: string | null;
    engine_no?: string | null;
    make_model?: string | null;
    year?: string | number | null;
  } | null;
  valuation_details?: {
    valuation_amount?: string | number | null;
    valuation_date?: string | null;
    valuer_name?: string | null;
  } | null;
  guarantor_details?: Array<{
    name?: string | null;
    nic?: string | null;
    phone?: string | null;
    address?: string | null;
  }> | null;
  repayment_plan?: {
    schedule_mode?: 'auto' | 'fixed_day' | 'custom_date' | null;
    first_installment_date?: string | null;
    collection_day_of_month?: number | string | null;
    grace_period_days?: number | string | null;
    penalty_scheme?: string | null;
    penalty_scheme_type?: 'fixed_daily' | 'daily_percentage' | 'one_time' | 'monthly_percentage' | string | null;
    penalty_type?: 'fixed_daily' | 'daily_percentage' | 'one_time' | 'monthly_percentage' | string | null;
    penalty_value_mode?: 'amount' | 'percentage' | string | null;
    penalty_amount_or_rate?: number | string | null;
    penalty_rate_percent?: number | string | null;
    installment_mode?: 'auto' | 'manual' | null;
    manual_installment_amount?: number | string | null;
    total_planned_amount?: number | string | null;
    next_installment_index?: number | string | null;
    installments?: Array<{
      installment_no?: number | string | null;
      payment_date?: string | null;
      amount?: number | string | null;
    }> | null;
  } | null;
  documents?: Array<{
    id: number;
    document_type?: string | null;
    original_name?: string | null;
    file_path?: string | null;
  }> | null;
  collections?: Array<{
    id: number;
    payment_date?: string | null;
    payment_amount?: number | string | null;
    refund_amount?: number | string | null;
    pay_type?: string | null;
    reference_no?: string | null;
    cheque_no?: string | null;
    cheque_date?: string | null;
    cheque_bank?: string | null;
    interest_charged?: number | string | null;
    interest_paid?: number | string | null;
    principal_paid?: number | string | null;
    arrears?: number | string | null;
    remaining_capital?: number | string | null;
    meta?: {
      opening_capital?: number | string | null;
      opening_arrears?: number | string | null;
      arrears_before_payment?: number | string | null;
      model?: string | null;
      due_date?: string | null;
      interest_rate_period?: number | string | null;
      interest_rate_monthly?: number | string | null;
      past_data?: boolean | null;
      not_paid?: boolean | null;
    } | null;
    created_at?: string | null;
  }> | null;
  financed_amount?: number | string | null;
  due_capital_amount?: number | string | null;
  due_amount?: number | string | null;
  due_date?: string | null;
  next_collection_date?: string | null;
  installment_amount?: number | string | null;
  refund_amount?: number | string | null;
  total_paid_amount?: number | string | null;
  balance_amount?: number | string | null;
  arrears?: number | string | null;
  penalty?: number | string | null;
  interest_rate?: number | string | null;
  interest_type?: string | null;
  tenure_months?: number | string | null;
  finance_end_date?: string | null;
  installment_frequency?: string | null;
  status?: string | null;
  created_at?: string | null;
  start_date?: string | null;
  workflow_permissions?: {
    can_delete_payment?: boolean | null;
  } | null;
  // Leasing only (from GET /finances/{id}): where the current arrears come from.
  // Same calculation as the stored arrears, so the rows add up to it.
  arrears_breakdown?: {
    as_of?: string | null;
    // 'contract_schedule': items = every contract due date that has passed (since 2026-12-03).
    rule?: string | null;
    paid_total?: number | string | null;
    due_total?: number | string | null;
    arrears?: number | string | null;
    opening_arrears?: number | string | null;
    last_payment_date?: string | null;
    schedule_credit?: number | string | null;
    items?: Array<{ due_date?: string | null; amount?: number | string | null }> | null;
    whole_balance_due?: boolean | null;
    schedule_end_date?: string | null;
    grace_days?: number | string | null;
  } | null;
  customer?: {
    customer_code?: string | null;
    first_name?: string | null;
    last_name?: string | null;
    phone?: string | null;
    nic_passport?: string | null;
    email?: string | null;
    address?: string | null;
  } | null;
};

// One line of the Payment History pop-up.
type PaymentHistoryLine = {
  key: string;
  kind: 'payment' | 'draft_arrears' | 'due' | 'contract_end';
  date: string;
  lateDays: number | null;
  paid: number | null;
  refund: number;
  arrearsAdded: number | null;
  arrearsBalance: number;
  balance: number;
};

// Whole days from one YYYY-MM-DD date to another (no time zone shift).
function daysBetweenDateTexts(from: string, to: string): number | null {
  const a = Date.parse(`${String(from).slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${String(to).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86400000);
}

type AuthUser = {
  id?: number;
  name?: string;
  email?: string;
  branch_id?: number | null;
  designation?: { id?: number; name?: string | null } | null;
  roles?: Array<{ id?: number; name?: string }>;
};

type FinanceCollectionItem = NonNullable<FinanceRow['collections']>[number];
type ReceiptPaperSize = 'thermal-80' | 'dot-matrix' | 'a4';

type CompanyInfo = {
  id: number;
  name?: string | null;
  address?: string | null;
  phone?: string | null;
  logo_path?: string | null;
  logo_url?: string | null;
};

type UiModalState = {
  open: boolean;
  title: string;
  message: string;
};

type UiConfirmState = {
  open: boolean;
  title: string;
  message: string;
  onConfirm: null | (() => void | Promise<void>);
  confirmLabel: string;
  cancelLabel: string;
};

function toNumber(v: unknown): number {
  if (typeof v === 'number') return v;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

function formatAmount(v: unknown): string {
  const n = toNumber(v);
  if (!Number.isFinite(n)) return '-';
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDate(v: unknown): string {
  if (!v) return '-';
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString();
}
function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

// Opening (contract) outstanding = what was owed before any collection.
// balance_amount is already net of payments, so add total_paid back.
function openingOutstandingFor(record: FinanceRow | null): number {
  if (!record) return 0;

  if (isDraftProductType(record.product_type)) {
    const draftValue = toNumber(record.financed_amount);
    if (Number.isFinite(draftValue)) {
      return roundCurrency(Math.max(draftValue, 0));
    }
  }

  const outstanding = toNumber(record.balance_amount);
  const paid = toNumber(record.total_paid_amount);
  if (Number.isFinite(outstanding)) {
    return roundCurrency(Math.max(outstanding, 0) + (Number.isFinite(paid) ? Math.max(paid, 0) : 0));
  }

  const refundable = toNumber(record.refund_amount);
  if (Number.isFinite(refundable)) {
    return roundCurrency(Math.max(refundable, 0));
  }

  const financed = toNumber(record.financed_amount);
  return Number.isFinite(financed) ? roundCurrency(Math.max(financed, 0)) : 0;
}

// Collections oldest first (by payment date, then id).
function sortCollectionsByDate(collections: FinanceCollectionItem[]): FinanceCollectionItem[] {
  return [...collections].sort((a, b) => {
    const aTime = Date.parse(String(a.payment_date || ''));
    const bTime = Date.parse(String(b.payment_date || ''));
    const safeATime = Number.isNaN(aTime) ? 0 : aTime;
    const safeBTime = Number.isNaN(bTime) ? 0 : bTime;
    if (safeATime !== safeBTime) {
      return safeATime - safeBTime;
    }

    return Number(a.id || 0) - Number(b.id || 0);
  });
}

// Loan balance left after each collection, by collection id.
// Used by the Collection History table and the Payment History pop-up (one source of truth).
function collectionBalancesFor(record: FinanceRow | null): Map<number, number> {
  const outstandingById = new Map<number, number>();
  if (!record || !Array.isArray(record.collections)) {
    return outstandingById;
  }

  const isDraft = isDraftProductType(record.product_type);
  const openingOutstanding = openingOutstandingFor(record);
  let runningPaid = 0;
  for (const item of sortCollectionsByDate(record.collections)) {
    const key = Number(item.id);
    if (!Number.isFinite(key)) {
      continue;
    }

    if (isDraft) {
      outstandingById.set(key, roundCurrency(Math.max(Number(item.remaining_capital || 0), 0)));
      continue;
    }

    // Overpayment is refunded, so only the applied portion reduces the balance.
    const paidNow = Math.max(0, Number(item.payment_amount || 0) - Math.max(0, Number(item.refund_amount || 0)));
    runningPaid = roundCurrency(runningPaid + paidNow);
    outstandingById.set(key, roundCurrency(Math.max(openingOutstanding - runningPaid, 0)));
  }

  return outstandingById;
}

// Business date (Sri Lanka) as YYYY-MM-DD. Never use toISOString() for a date:
// it gives the UTC date, which is still "yesterday" between 00:00 and 05:30 in Sri Lanka.
function businessTodayText(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

// Days from the due date to the business date (Sri Lanka): > 0 overdue, < 0 days left, null if no date.
function daysPastDue(v: unknown): number | null {
  const raw = String(v || '').trim();
  if (!raw) return null;

  const datePart = raw.includes('T') ? raw.split('T')[0] : raw;
  const due = Date.parse(`${datePart}T00:00:00Z`);
  const today = Date.parse(`${businessTodayText()}T00:00:00Z`);
  if (Number.isNaN(due) || Number.isNaN(today)) return null;

  return Math.round((today - due) / (24 * 60 * 60 * 1000));
}

// Arrears owed. For Speed Draft this is the unpaid interest that was added to the draft value
// after the due date + grace days (not paid back yet).
function rowArrears(row: Pick<FinanceRow, 'arrears' | 'product_type'>): number | null {
  const arrears = toNumber(row.arrears);
  return Number.isFinite(arrears) ? Math.max(arrears, 0) : 0;
}

// "Due Date Count" column. The due date moves on with each payment, so a customer can owe
// arrears while the next due date is still in the future. Arrears always win.
function dueDateCountLabel(row: FinanceRow): string {
  if (String(row.status || '') !== 'active') return '-';

  const arrears = rowArrears(row);
  if (arrears !== null && arrears > 0.009) {
    return `In arrears ${formatAmount(arrears)}`;
  }

  const diffDays = daysPastDue(row.due_date);
  if (diffDays === null) return '-';
  if (diffDays > 0) return `${diffDays}d overdue`;
  if (diffDays < 0) return `${Math.abs(diffDays)}d left`;
  return 'Today';
}

type CustomerLike = {
  customer_code?: string | null;
  nic_passport?: string | null;
} | null | undefined;

function looksLikeNic(value: string): boolean {
  const normalized = value.trim().toUpperCase();
  if (!normalized) return false;
  return /^\d{9}[VX]$|^\d{12}$/.test(normalized);
}

function looksLikeProperCustomerCode(value: string): boolean {
  return /^CUS-\d{6}-\d{5}$/i.test(value.trim());
}

function displayCustomerNo(customer: CustomerLike): string {
  const code = String(customer?.customer_code || '').trim();
  const nic = String(customer?.nic_passport || '').trim();
  if (!code) return '-';
  if (nic && code.toUpperCase() === nic.toUpperCase()) return '-';
  if (!looksLikeProperCustomerCode(code) && looksLikeNic(code)) return '-';
  return code;
}

function isDraftProductType(productType: unknown): boolean {
  const normalized = String(productType || '')
    .toLowerCase()
    .replace(/[_-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return normalized.includes('draft');
}

function getCollectionHealth(row: FinanceRow | null): {
  label: 'On Time' | 'In Grace' | 'Past Grace' | 'In Arrears' | 'No Due Date';
  tone: string;
  hint: string;
} {
  // Arrears first: the next due date can be in the future while the customer is still behind.
  const arrears = row ? rowArrears(row) : null;
  if (row && arrears !== null && arrears > 0.009) {
    return {
      label: 'In Arrears',
      tone: 'border-rose-300 bg-rose-100 text-rose-800',
      hint: `Customer is behind by ${formatAmount(arrears)} (overdue installments not yet paid).`,
    };
  }

  const diffDays = daysPastDue(row?.due_date);
  if (diffDays === null) {
    return {
      label: 'No Due Date',
      tone: 'border-slate-200 bg-slate-100 text-slate-700',
      hint: 'No schedule due date is currently set for this account.',
    };
  }

  if (diffDays <= 0) {
    return {
      label: 'On Time',
      tone: 'border-emerald-300 bg-emerald-100 text-emerald-800',
      hint: 'Collection is before or on the scheduled due date.',
    };
  }

  const graceDays = Math.max(0, Number(row?.repayment_plan?.grace_period_days || 0));
  if (diffDays <= graceDays) {
    return {
      label: 'In Grace',
      tone: 'border-amber-300 bg-amber-100 text-amber-800',
      hint: 'Past due date but still inside configured grace period.',
    };
  }

  return {
    label: 'Past Grace',
    tone: 'border-rose-300 bg-rose-100 text-rose-800',
    hint: 'Past due date and outside grace period; arrears may apply.',
  };
}

export default function FinanceCollectionsPage() {
  const PAGE_SIZE = 10;
  const widgetPrefix = 'finance_collections_widget_';
  const router = useRouter();
  const backendOrigin = useMemo(() => getBackendOrigin(), []);
  const [token, setToken] = useState('');
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [actionCenterTotalCount, setActionCenterTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<FinanceRow[]>([]);
  const [loadError, setLoadError] = useState('');
  const [reloadingRows, setReloadingRows] = useState(false);
  const [hiddenWidgetKeys, setHiddenWidgetKeys] = useState<string[]>([]);
  const [widgetNotice, setWidgetNotice] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'pending_approval' | 'settled' | 'rejected'>('all');
  // Product filter ('all' or an exact product name from the loaded loans).
  const [productFilter, setProductFilter] = useState<string>('all');
  const [page, setPage] = useState(1);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [selectedRecord, setSelectedRecord] = useState<FinanceRow | null>(null);
  const [collecting, setCollecting] = useState(false);
  const [collectionDate, setCollectionDate] = useState(() => businessTodayText());
  const [collectionAmount, setCollectionAmount] = useState('');
  // Past data: staff entering old payment history. Allows 0 = customer did not pay on that date.
  const [collectionIsPastData, setCollectionIsPastData] = useState(false);
  const [collectionPayType, setCollectionPayType] = useState<'cash' | 'bank_transfer' | 'cheque' | 'card' | 'online'>('cash');
  const [collectionReference, setCollectionReference] = useState('');
  const [chequeNo, setChequeNo] = useState('');
  const [chequeDate, setChequeDate] = useState('');
  const [chequeBank, setChequeBank] = useState('');
  const [collectionError, setCollectionError] = useState('');
  const [deletingCollectionId, setDeletingCollectionId] = useState<number | null>(null);
  // Payment History pop-up (from the Collection Accounts table): pay date, amount, loan balance.
  const [paymentHistory, setPaymentHistory] = useState<{
    open: boolean;
    financeId: number | null;
    loading: boolean;
    error: string;
    record: FinanceRow | null;
  }>({ open: false, financeId: null, loading: false, error: '', record: null });
  const [lastCalculation, setLastCalculation] = useState<{
    interest: number;
    interest_paid: number;
    principal_paid: number;
    profit_collected: number;
    capital_collected: number;
    new_capital: number;
    new_arrears: number;
    refund_amount: number;
    total_paid_amount: number;
    balance_amount: number;
  } | null>(null);
  const [receiptModal, setReceiptModal] = useState<{ open: boolean; receipt: CollectionReceipt | null }>({
    open: false,
    receipt: null,
  });
  const [uiAlert, setUiAlert] = useState<UiModalState>({
    open: false,
    title: '',
    message: '',
  });
  const [uiConfirm, setUiConfirm] = useState<UiConfirmState>({
    open: false,
    title: '',
    message: '',
    onConfirm: null,
    confirmLabel: 'Confirm',
    cancelLabel: 'Cancel',
  });
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [downloadReceiptModal, setDownloadReceiptModal] = useState<{
    open: boolean;
    item: FinanceCollectionItem | null;
    paperSize: ReceiptPaperSize;
  }>({
    open: false,
    item: null,
    paperSize: 'thermal-80',
  });
  const [receiptCompany, setReceiptCompany] = useState<{
    name: string;
    address: string;
    contactNo: string;
    logoUrl: string;
  }>({
    name: 'BMS Collection Center',
    address: '',
    contactNo: '',
    logoUrl: '/media/company/logo',
  });

  const fetchNotificationPreview = useCallback(async (authToken: string) => {
    try {
      const response = await fetch(`${getApiBaseUrl()}/notifications/preview?limit=4`, {
        headers: {
          Authorization: `Bearer ${authToken}`,
          Accept: 'application/json',
        },
      });

      if (!response.ok) throw new Error('Failed to load notification preview');
      const payload = await response.json();
      setActionCenterTotalCount(Number(payload?.action_center_total || 0));
    } catch {
      setActionCenterTotalCount(0);
    }
  }, []);

  const handleLogout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('auth_user');
    router.push('/');
  };

  const displayName = String(authUser?.name || authUser?.email || 'User').trim();
  const roleName = String(authUser?.designation?.name || authUser?.roles?.[0]?.name || 'Staff').trim();

  const resolveCompanyLogoUrl = useCallback(
    (company: CompanyInfo | null) => {
      const direct = String(company?.logo_url || '').trim();
      if (direct) {
        const normalized = resolveStorageAssetUrl(direct);
        return normalized.startsWith('/') ? `${backendOrigin}${normalized}` : normalized;
      }

      const path = String(company?.logo_path || '').trim();
      if (path) {
        const normalized = resolveStorageAssetUrl(path);
        return normalized.startsWith('/') ? `${backendOrigin}${normalized}` : normalized;
      }

      return '/media/company/logo';
    },
    [backendOrigin]
  );

  const buildCollectionReceipt = useCallback(
    (
      finance: FinanceRow,
      payment: {
        amount: number;
        date: string;
        payType: string;
        referenceNo: string;
      },
      payload: Record<string, unknown>
    ): CollectionReceipt => {
      const collection = (payload?.collection as Record<string, unknown> | undefined) || {};
      const calc = (payload?.calculation as Record<string, unknown> | undefined) || {};
      const fullName = `${finance.customer?.first_name || ''} ${finance.customer?.last_name || ''}`.trim();
      const customerNo = displayCustomerNo(finance.customer);
      const paidAmount = Number(collection.payment_amount ?? payment.amount ?? 0);
      const previousTotalPaid = Number(finance.total_paid_amount || 0);
      const nextTotalPaid = Number(calc.total_paid_amount ?? previousTotalPaid + paidAmount);
      const collectionMeta = (collection.meta as { arrears_before_payment?: unknown; opening_arrears?: unknown } | undefined) || {};
      // Arrears on the payment date before this payment, worked out by the server
      // (includes installments that fell due since the last payment).
      const arrearsBefore = Number(
        calc.arrears_before
        ?? collectionMeta.arrears_before_payment
        ?? collectionMeta.opening_arrears
        ?? finance.arrears
        ?? 0
      );
      // Next due date AFTER this payment comes from the server response; `finance` is the
      // record as it was before the payment, so its due date is out of date.
      const nextDueDate = Object.prototype.hasOwnProperty.call(calc, 'next_due_date')
        ? (String(calc.next_due_date || '').trim() || null)
        : (String(finance.next_collection_date || finance.due_date || '').trim() || null);

      return {
        bill_no: `BILL-FIN-${finance.id}-${Number(collection.id || Date.now())}`,
        product_type: String(finance.product_type || 'finance').toLowerCase(),
        product_label: String(finance.product_type || 'Finance Collection'),
        reference: String(finance.asset_reference || `FIN-${finance.id}`),
        source_id: Number(finance.id),
        customer_name: fullName || 'Customer',
        customer_no: customerNo === '-' ? null : customerNo,
        loan_product: String(finance.product_type || finance.finance_type || 'Finance'),
        payment_date: String(collection.payment_date || payment.date),
        payment_type: String(collection.pay_type || payment.payType || 'cash'),
        payment_reference: String(collection.reference_no || payment.referenceNo || '').trim() || null,
        paid_amount: paidAmount,
        principal_paid: Number(calc.principal_paid ?? collection.principal_paid ?? 0),
        interest_paid: Number(calc.interest_paid ?? collection.interest_paid ?? 0),
        penalty_paid: 0,
        arrears_before: Number.isFinite(arrearsBefore) ? arrearsBefore : 0,
        arrears_after: Number(calc.new_arrears ?? collection.arrears ?? 0),
        outstanding: Number(calc.balance_amount ?? collection.remaining_capital ?? finance.balance_amount ?? 0),
        total_paid_cumulative: nextTotalPaid,
        installment_amount: Number(finance.installment_amount || 0),
        next_due_date: nextDueDate,
        note: null,
        collection_id: Number(collection.id || 0) || null,
        printed_at: new Date().toISOString(),
      };
    },
    []
  );

  // Loads every page of finance loans (no silent cut-off at a fixed number of rows).
  // Never throws: a failure is shown as a message, so it is not mistaken for "no records"
  // and a refresh failure after posting is not reported as a failed payment.
  const fetchFinanceRows = async (authToken: string): Promise<boolean> => {
    const perPage = 200;
    const maxPages = 100;
    const allRows: FinanceRow[] = [];

    try {
      let currentPage = 1;
      let lastPage = 1;

      do {
        const response = await fetch(`/api/finances?per_page=${perPage}&page=${currentPage}`, {
          headers: {
            Authorization: `Bearer ${authToken}`,
            Accept: 'application/json',
          },
        });

        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        const payload = await response.json();
        const data = Array.isArray(payload?.data)
          ? payload.data
          : Array.isArray(payload)
            ? payload
            : [];
        allRows.push(...(data as FinanceRow[]));

        lastPage = Number.isFinite(Number(payload?.last_page)) ? Number(payload.last_page) : 1;
        currentPage += 1;
      } while (currentPage <= lastPage && currentPage <= maxPages);

      setRows(allRows);
      setLoadError('');
      return true;
    } catch (error) {
      const detail = error instanceof Error ? ` (${error.message})` : '';
      setLoadError(`Could not load finance records${detail}. The list below may be empty or out of date. Please try again.`);
      return false;
    }
  };

  useEffect(() => {
    const t = localStorage.getItem('token');
    if (!t) {
      router.push('/');
      return;
    }
    setToken(t);
    void fetchNotificationPreview(t);

    const rawUser = localStorage.getItem('auth_user');
    if (rawUser) {
      try {
        setAuthUser(JSON.parse(rawUser) as AuthUser);
      } catch {
        setAuthUser(null);
      }
    }
  }, [fetchNotificationPreview, router]);

  useEffect(() => {
    if (!token) return;

    const run = async () => {
      setLoading(true);
      try {
        await fetchFinanceRows(token);
      } finally {
        setLoading(false);
      }
    };

    run();
  }, [token]);

  useEffect(() => {
    if (!token) return;

    const loadReceiptCompany = async () => {
      try {
        const response = await axios.get(`${getApiBaseUrl()}/companies`, {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
          },
        });

        const list = Array.isArray(response.data)
          ? response.data
          : Array.isArray(response.data?.data)
            ? response.data.data
            : [];

        const branchId = Number(authUser?.branch_id || 0);
        const matched = (list as CompanyInfo[]).find((item) => Number(item.id) === branchId) || (list[0] as CompanyInfo | undefined);
        if (!matched) return;

        setReceiptCompany({
          name: String(matched.name || 'BMS Collection Center'),
          address: String(matched.address || ''),
          contactNo: String(matched.phone || ''),
          logoUrl: resolveCompanyLogoUrl(matched),
        });
      } catch {
        setReceiptCompany((prev) => ({ ...prev, logoUrl: '/media/company/logo' }));
      }
    };

    void loadReceiptCompany();
  }, [authUser?.branch_id, resolveCompanyLogoUrl, token]);

  const fetchWidgetPreferences = useCallback(async (authToken: string) => {
    try {
      const response = await axios.get(`${getApiBaseUrl()}/dashboard/widgets`, {
        headers: {
          Authorization: `Bearer ${authToken}`,
          Accept: 'application/json',
        },
      });
      const widgets = Array.isArray(response.data?.data)
        ? response.data.data
        : Array.isArray(response.data?.widgets)
          ? response.data.widgets
          : [];
      const hidden = widgets
        .filter(
          (item: { widget_key?: unknown; is_visible?: unknown }) =>
            typeof item.widget_key === 'string' &&
            item.widget_key.startsWith(widgetPrefix) &&
            (item.is_visible === false || Number(item.is_visible) === 0)
        )
        .map((item: { widget_key: string }) => item.widget_key);
      setHiddenWidgetKeys(hidden);
    } catch {
      setWidgetNotice('Failed to load widget preferences.');
    }
  }, []);

  const saveWidgetPreference = useCallback(
    async (widgetKey: string, isVisible: boolean) => {
      if (!token) return;
      try {
        await axios.post(
          `${getApiBaseUrl()}/dashboard/widgets`,
          { widget_key: widgetKey, is_visible: isVisible ? 1 : 0 },
          {
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: 'application/json',
            },
          }
        );
        setWidgetNotice('');
      } catch {
        setWidgetNotice('Failed to save widget preference.');
      }
    },
    [token]
  );

  const hideWidget = useCallback(
    async (widgetKey: string) => {
      setHiddenWidgetKeys((prev) => (prev.includes(widgetKey) ? prev : [...prev, widgetKey]));
      await saveWidgetPreference(widgetKey, false);
    },
    [saveWidgetPreference]
  );

  useEffect(() => {
    if (!token) return;
    void fetchWidgetPreferences(token);
  }, [token, fetchWidgetPreferences]);

  // Product names that exist in the loans, with a count for each (for the product dropdown).
  const productOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of rows) {
      const name = String(row.product_type || '').trim();
      if (name) counts.set(name, (counts.get(name) || 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }));
  }, [rows]);

  const filteredRows = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();

    const statusMatched = rows.filter((r) =>
      (statusFilter === 'all' || (r.status || '') === statusFilter)
      && (productFilter === 'all' || String(r.product_type || '').trim() === productFilter)
    );

    if (!term) return statusMatched;

    return statusMatched.filter((row) => {
      const customerName = `${row.customer?.first_name || ''} ${row.customer?.last_name || ''}`.trim().toLowerCase();
      const customerCode = displayCustomerNo(row.customer).toLowerCase();
      const nic = String(row.customer?.nic_passport || '').toLowerCase();
      const phone = String(row.customer?.phone || '').toLowerCase();
      const financeId = String(row.id || '').toLowerCase();
      const product = String(row.product_type || '').toLowerCase();
      const vehicleNo = String(row.vehicle_details?.vehicle_no || '').toLowerCase();
      return customerName.includes(term)
        || customerCode.includes(term)
        || nic.includes(term)
        || phone.includes(term)
        || financeId.includes(term)
        || product.includes(term)
        || vehicleNo.includes(term);
    });
  }, [rows, searchTerm, statusFilter, productFilter]);

  const totalAccounts = filteredRows.length;
  const activeAccounts = filteredRows.filter((r) => r.status === 'active').length;
  const pendingAccounts = filteredRows.filter((r) => r.status === 'pending_approval').length;
  const settledAccounts = filteredRows.filter((r) => r.status === 'settled').length;
  const expectedInstallment = filteredRows
    .filter((r) => r.status === 'active')
    .reduce((sum, r) => sum + (Number.isFinite(toNumber(r.installment_amount)) ? toNumber(r.installment_amount) : 0), 0);

  const pageCount = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(page, 1), pageCount);
  const pagedRows = filteredRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const statsCards = [
    { key: 'accounts', title: 'Accounts', value: String(totalAccounts), icon: Users, tone: 'text-cyan-700', border: 'border-cyan-100' },
    { key: 'active', title: 'Active', value: String(activeAccounts), icon: ShieldCheck, tone: 'text-emerald-700', border: 'border-emerald-100' },
    { key: 'pending', title: 'Pending', value: String(pendingAccounts), icon: CalendarDays, tone: 'text-amber-700', border: 'border-amber-100' },
    { key: 'settled', title: 'Settled', value: String(settledAccounts), icon: HandCoins, tone: 'text-slate-700', border: 'border-slate-200' },
    { key: 'installment_book', title: 'Installment Book', value: formatAmount(expectedInstallment), icon: Wallet, tone: 'text-violet-700', border: 'border-violet-100' },
  ];
  const tableColumns = [
    { key: 'finance_id', label: 'Finance ID' },
    { key: 'customer_no', label: 'Customer No' },
    { key: 'customer', label: 'Customer' },
    { key: 'phone', label: 'Phone' },
    { key: 'vehicle_no', label: 'Vehicle No' },
    { key: 'product', label: 'Product' },
    { key: 'financed', label: 'Financed' },
    { key: 'penalty', label: 'Penalty' },
    { key: 'arrears', label: 'Arrears' },
    { key: 'installment', label: 'Installment' },
    { key: 'total_paid', label: 'Total Paid' },
    { key: 'terms', label: 'Terms' },
    { key: 'start_date', label: 'Start Date' },
    { key: 'due_date', label: 'Due Date' },
    { key: 'due_date_count', label: 'Due Date Count' },
    { key: 'status', label: 'Status' },
    { key: 'action', label: 'Action' },
  ];
  const showHeaderWidget = !hiddenWidgetKeys.includes(`${widgetPrefix}header`);
  const showStatsWidget = !hiddenWidgetKeys.includes(`${widgetPrefix}stats`);
  const showFiltersWidget = !hiddenWidgetKeys.includes(`${widgetPrefix}filters`);
  const showTableWidget = !hiddenWidgetKeys.includes(`${widgetPrefix}table`);
  const visibleStatsCards = statsCards.filter((card) => !hiddenWidgetKeys.includes(`${widgetPrefix}stat_${card.key}`));
  const visibleTableColumns = tableColumns.filter((column) => !hiddenWidgetKeys.includes(`${widgetPrefix}col_${column.key}`));
  const showAnyWidget = showHeaderWidget || showStatsWidget || showFiltersWidget || showTableWidget;
  const collectionHealth = useMemo(
    () => getCollectionHealth(selectedRecord),
    [selectedRecord],
  );
  const isSelectedRecordDraft = useMemo(
    () => isDraftProductType(selectedRecord?.product_type),
    [selectedRecord?.product_type],
  );
  // Same rules as the server (FinanceController::storeCollection): only active loans that
  // still have a balance can take a payment.
  const collectionBlock = useMemo((): { allowed: boolean; reason: string } => {
    if (!selectedRecord) return { allowed: false, reason: '' };

    const status = String(selectedRecord.status || '').trim();
    if (status !== 'active') {
      const label = status === 'settled'
        ? 'settled (fully paid)'
        : status === 'pending_approval'
          ? 'still pending approval'
          : status || 'not active';
      return { allowed: false, reason: `Payments can be added only to active loans. This loan is ${label}.` };
    }

    const balance = toNumber(selectedRecord.balance_amount);
    const paid = toNumber(selectedRecord.total_paid_amount);
    if (!isDraftProductType(selectedRecord.product_type) && Number.isFinite(balance) && balance <= 0 && Number.isFinite(paid) && paid > 0) {
      return { allowed: false, reason: 'This loan is already fully paid. No balance is left to collect.' };
    }

    return { allowed: true, reason: '' };
  }, [selectedRecord]);
  const canDeletePayment = Boolean(selectedRecord?.workflow_permissions?.can_delete_payment);
  const openingOutstandingAmount = useMemo(() => openingOutstandingFor(selectedRecord), [selectedRecord]);
  // Penalty = the value stored on the loan by the server. The page no longer makes up its own
  // penalty: finance payments do not charge a penalty, so a page-side figure was never collected.
  const selectedRecordPenalty = Number.isFinite(toNumber(selectedRecord?.penalty)) ? toNumber(selectedRecord?.penalty) : 0;
  const collectionOutstandingById = useMemo(() => collectionBalancesFor(selectedRecord), [selectedRecord]);
  const loanEndDatePreview = useMemo(() => {
    if (!selectedRecord) return null;

    const explicitEndDate = String(selectedRecord.finance_end_date || '').trim();
    if (explicitEndDate) {
      return explicitEndDate;
    }

    const startDateRaw = String(selectedRecord.start_date || '').trim();
    const tenureMonths = toNumber(selectedRecord.tenure_months);
    if (!startDateRaw || !Number.isFinite(tenureMonths) || tenureMonths <= 0) {
      return null;
    }

    const startDate = new Date(startDateRaw);
    if (Number.isNaN(startDate.getTime())) {
      return null;
    }

    const months = Math.max(1, Math.floor(tenureMonths));
    const endDate = new Date(startDate);
    endDate.setMonth(endDate.getMonth() + months);

    const year = endDate.getFullYear();
    const month = String(endDate.getMonth() + 1).padStart(2, '0');
    const day = String(endDate.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }, [selectedRecord]);

  // keepResult: reload after posting a payment without clearing the "last payment" summary.
  const openPaymentHistory = async (id: number) => {
    if (!token) return;
    setPaymentHistory({ open: true, financeId: id, loading: true, error: '', record: null });

    try {
      const response = await fetch(`/api/finances/${id}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const payload = (await response.json()) as FinanceRow;
      // Ignore the answer if the user closed the pop-up or opened another loan meanwhile.
      setPaymentHistory((prev) => (prev.open && prev.financeId === id
        ? { ...prev, loading: false, error: '', record: payload }
        : prev));
    } catch (error) {
      const detail = error instanceof Error ? ` (${error.message})` : '';
      setPaymentHistory((prev) => (prev.open && prev.financeId === id
        ? { ...prev, loading: false, error: `Could not load payment history${detail}. Please try again.` }
        : prev));
    }
  };

  const closePaymentHistory = () => {
    setPaymentHistory({ open: false, financeId: null, loading: false, error: '', record: null });
  };

  const paymentHistoryView = useMemo(() => {
    const record = paymentHistory.record;
    if (!record) return null;

    const balances = collectionBalancesFor(record);
    const items = sortCollectionsByDate(Array.isArray(record.collections) ? record.collections : []);
    const totalPaid = items.reduce((sum, item) => {
      if (item.meta?.model === 'speed_draft_arrears_added') return sum;
      const applied = Math.max(0, toNumber(item.payment_amount) || 0) - Math.max(0, toNumber(item.refund_amount) || 0);
      return roundCurrency(sum + Math.max(applied, 0));
    }, 0);

    const currentBalance = toNumber(record.balance_amount);
    const lines: PaymentHistoryLine[] = items.map((item) => {
      const isArrearsRow = item.meta?.model === 'speed_draft_arrears_added';
      return {
        key: `c-${item.id}`,
        kind: isArrearsRow ? 'draft_arrears' : 'payment',
        date: String(item.payment_date || ''),
        lateDays: null,
        paid: isArrearsRow ? null : toNumber(item.payment_amount) || 0,
        refund: isArrearsRow ? 0 : Math.max(0, toNumber(item.refund_amount) || 0),
        arrearsAdded: isArrearsRow ? toNumber(item.interest_charged) || 0 : null,
        arrearsBalance: Math.max(0, toNumber(item.arrears) || 0),
        balance: balances.get(Number(item.id)) ?? (toNumber(item.remaining_capital) || 0),
      };
    });

    // Leasing (contract schedule): every contract due date and every payment in date order.
    // Arrears after each line = installments due so far - paid so far, between 0 and the balance owed.
    // Same rule as the server, so the last line equals the loan's arrears.
    const breakdown = record.arrears_breakdown;
    if (breakdown && breakdown.rule === 'contract_schedule' && Array.isArray(breakdown.items)) {
      const asOf = String(breakdown.as_of || businessTodayText());
      const opening = openingOutstandingFor(record);
      const finalArrears = Math.max(0, toNumber(breakdown.arrears) || 0);

      // Which installments are still (partly) unpaid today: payments cover the oldest first.
      let coverage = Math.max(0, toNumber(breakdown.paid_total) || 0);
      const unpaidByIndex = breakdown.items.map((due) => {
        const amount = Math.max(0, toNumber(due.amount) || 0);
        const covered = Math.min(amount, coverage);
        coverage = roundCurrency(coverage - covered);
        return roundCurrency(amount - covered);
      });

      type Event = { date: string; order: number; due?: { amount: number; index: number }; line?: PaymentHistoryLine; paid?: number };
      const events: Event[] = [
        ...lines.map((line, i) => ({
          date: line.date.slice(0, 10),
          order: i,
          line,
          paid: Math.max(0, (line.paid || 0) - line.refund),
        })),
        ...breakdown.items.map((due, index) => ({
          date: String(due.due_date || '').slice(0, 10),
          // A payment on the due date itself is on time, so it is listed before the installment.
          order: 100000 + index,
          due: { amount: Math.max(0, toNumber(due.amount) || 0), index },
        })),
      ].sort((a, b) => (a.date === b.date ? a.order - b.order : a.date < b.date ? -1 : 1));

      let dueSoFar = 0;
      let paidSoFar = 0;
      let running = 0;
      const merged: PaymentHistoryLine[] = [];
      events.forEach((event) => {
        if (event.due) {
          dueSoFar = roundCurrency(dueSoFar + event.due.amount);
        } else {
          paidSoFar = roundCurrency(paidSoFar + (event.paid || 0));
        }
        const balanceAtLine = Math.max(0, roundCurrency(opening - paidSoFar));
        const next = Math.min(balanceAtLine, Math.max(0, roundCurrency(dueSoFar - paidSoFar)));
        if (event.due) {
          const unpaid = unpaidByIndex[event.due.index] || 0;
          const added = roundCurrency(Math.max(0, next - running));
          merged.push({
            key: `d-${event.due.index}-${event.date}`,
            kind: 'due',
            date: event.date,
            lateDays: unpaid > 0.009 ? daysBetweenDateTexts(event.date, asOf) : null,
            paid: null,
            refund: 0,
            // null = this installment was already covered by earlier (advance) payments.
            arrearsAdded: added > 0.009 ? added : null,
            arrearsBalance: next,
            balance: balanceAtLine,
          });
        } else if (event.line) {
          merged.push({ ...event.line, arrearsBalance: next });
        }
        running = next;
      });

      if (breakdown.whole_balance_due && breakdown.schedule_end_date) {
        merged.push({
          key: 'contract-end',
          kind: 'contract_end',
          date: String(breakdown.schedule_end_date),
          lateDays: daysBetweenDateTexts(String(breakdown.schedule_end_date), asOf),
          paid: null,
          refund: 0,
          arrearsAdded: roundCurrency(Math.max(0, finalArrears - running)),
          arrearsBalance: finalArrears,
          balance: Number.isFinite(currentBalance) ? currentBalance : 0,
        });
      }

      lines.splice(0, lines.length, ...merged);
    } else if (breakdown && Array.isArray(breakdown.items)) {
      // Older server response: installments that fell due unpaid since the last payment.
      const finalArrears = Math.max(0, toNumber(breakdown.arrears) || 0);
      const asOf = String(breakdown.as_of || businessTodayText());
      const balanceNow = Number.isFinite(currentBalance) ? currentBalance : 0;
      let running = Math.min(
        finalArrears,
        Math.max(0, roundCurrency((toNumber(breakdown.opening_arrears) || 0) - (toNumber(breakdown.schedule_credit) || 0))),
      );
      breakdown.items.forEach((due, index) => {
        const dueDate = String(due.due_date || '');
        const next = Math.min(finalArrears, roundCurrency(running + Math.max(0, toNumber(due.amount) || 0)));
        lines.push({
          key: `d-${index}-${dueDate}`,
          kind: 'due',
          date: dueDate,
          lateDays: daysBetweenDateTexts(dueDate, asOf),
          paid: null,
          refund: 0,
          arrearsAdded: roundCurrency(next - running),
          arrearsBalance: next,
          balance: balanceNow,
        });
        running = next;
      });

      if (breakdown.whole_balance_due && breakdown.schedule_end_date) {
        lines.push({
          key: 'contract-end',
          kind: 'contract_end',
          date: String(breakdown.schedule_end_date),
          lateDays: daysBetweenDateTexts(String(breakdown.schedule_end_date), asOf),
          paid: null,
          refund: 0,
          arrearsAdded: roundCurrency(Math.max(0, finalArrears - running)),
          arrearsBalance: finalArrears,
          balance: balanceNow,
        });
      }
    }

    return {
      record,
      lines,
      isDraft: isDraftProductType(record.product_type),
      opening: openingOutstandingFor(record),
      totalPaid,
      currentBalance,
      currentArrears: rowArrears(record),
    };
  }, [paymentHistory.record]);

  const openFullRecord = async (id: number, options: { keepResult?: boolean } = {}) => {
    if (!token) return;
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailError('');
    setSelectedRecord(null);

    try {
      const response = await fetch(`/api/finances/${id}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
      });

      if (!response.ok) throw new Error('Failed to load finance details');

      const payload = await response.json();
      setSelectedRecord(payload as FinanceRow);
      setCollectionError('');
      if (!options.keepResult) {
        setLastCalculation(null);
      }
      setCollectionAmount('');
      setCollectionPayType('cash');
      setCollectionReference('');
      setChequeNo('');
      setChequeDate('');
      setChequeBank('');
      // Keep "Past data" ticked after posting on the same loan, so staff can enter
      // several old months in a row. Opening another loan starts unticked.
      if (!options.keepResult) {
        setCollectionIsPastData(false);
      }
      if (!options.keepResult || !collectionIsPastData) {
        setCollectionDate(businessTodayText());
      }
    } catch {
      setDetailError('Failed to load full finance record details.');
    } finally {
      setDetailLoading(false);
    }
  };

  const submitCollection = async () => {
    if (!token || !selectedRecord) return;

    if (!collectionBlock.allowed) {
      setCollectionError(collectionBlock.reason);
      return;
    }

    const amount = roundCurrency(Number(collectionAmount));
    if (!collectionAmount.trim() || !Number.isFinite(amount) || amount < 0) {
      setCollectionError(collectionIsPastData ? 'Enter the payment amount (0 if the customer did not pay).' : 'Enter a payment amount greater than 0.');
      return;
    }
    if (amount <= 0 && !collectionIsPastData) {
      setCollectionError('Enter a payment amount greater than 0. To record an old date when the customer did not pay, tick "Past data" and enter 0.');
      return;
    }

    if (!collectionDate) {
      setCollectionError('Payment date is required.');
      return;
    }

    const today = businessTodayText();
    if (collectionDate > today) {
      setCollectionError(`Payment date cannot be in the future (today is ${today}).`);
      return;
    }
    if (collectionIsPastData && collectionDate >= today) {
      setCollectionError(`Past data must have a date before today (${today}). For today's payment, untick "Past data".`);
      return;
    }

    if (amount <= 0) {
      // Not paid: nothing is collected, the installments due by that date become arrears.
      setCollectionError('');
      setUiConfirm({
        open: true,
        title: 'Record "not paid"?',
        message: `This records that the customer paid nothing on ${formatDate(collectionDate)}. No money is collected. Unpaid installments up to that date are added to arrears${isSelectedRecordDraft ? ' (Speed Draft: the month\'s unpaid interest is added to the draft value)' : ''}. Continue?`,
        confirmLabel: 'Record Not Paid',
        cancelLabel: 'Cancel',
        onConfirm: () => postCollection(0),
      });
      return;
    }

    if (collectionPayType === 'cheque') {
      if (!chequeNo.trim() || !chequeDate || !chequeBank.trim()) {
        setCollectionError('Cheque No, Cheque Date, and Cheque Bank are required for cheque payments.');
        return;
      }
    }

    // Leasing: anything above the balance is saved as a refund (over payment). Make staff confirm it,
    // so a typing mistake (e.g. 245,000 instead of 24,500) is caught before it is posted.
    // Speed Draft is not checked here: its balance is capital only, so the final payment
    // (capital + interest) is normally above it.
    const balance = toNumber(selectedRecord.balance_amount);
    if (!isSelectedRecordDraft && Number.isFinite(balance) && amount - balance > 0.009) {
      const extra = roundCurrency(amount - Math.max(balance, 0));
      setCollectionError('');
      setUiConfirm({
        open: true,
        title: 'Amount is more than the balance',
        message: `Payment ${formatAmount(amount)} is more than the balance ${formatAmount(balance)}. The extra ${formatAmount(extra)} will be recorded as a refund to the customer. Check the amount. Post it anyway?`,
        confirmLabel: 'Post Payment',
        cancelLabel: 'Change Amount',
        onConfirm: () => postCollection(amount),
      });
      return;
    }

    await postCollection(amount);
  };

  const postCollection = async (amount: number) => {
    if (!token || !selectedRecord) return;

    try {
      setCollecting(true);
      setCollectionError('');

      const response = await fetch(`/api/finances/${selectedRecord.id}/collections`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          payment_date: collectionDate,
          payment_amount: amount,
          is_past_data: collectionIsPastData,
          pay_type: collectionPayType,
          reference_no: collectionReference.trim() || null,
          cheque_no: collectionPayType === 'cheque' ? chequeNo.trim() : null,
          cheque_date: collectionPayType === 'cheque' ? chequeDate : null,
          cheque_bank: collectionPayType === 'cheque' ? chequeBank.trim() : null,
        }),
      });

      const payload = await response.json();
      if (!response.ok) {
        setCollectionError(String(payload?.message || 'Failed to post collection.'));
        return;
      }

      // No receipt for a "not paid" row: no money was received.
      if (amount > 0) {
        const receipt = buildCollectionReceipt(
          selectedRecord,
          {
            amount,
            date: collectionDate,
            payType: collectionPayType,
            referenceNo: collectionReference,
          },
          (payload || {}) as Record<string, unknown>
        );
        setReceiptModal({ open: true, receipt });
      }

      const calc = payload?.calculation;
      if (calc) {
        setLastCalculation({
          interest: Number(calc.interest || 0),
          interest_paid: Number(calc.interest_paid || 0),
          principal_paid: Number(calc.principal_paid || 0),
          profit_collected: Number(calc.profit_collected ?? calc.interest_paid ?? 0),
          capital_collected: Number(calc.capital_collected ?? calc.principal_paid ?? 0),
          new_capital: Number(calc.new_capital || 0),
          new_arrears: Number(calc.new_arrears || 0),
          refund_amount: Number(calc.refund_amount || 0),
          total_paid_amount: Number(calc.total_paid_amount || 0),
          balance_amount: Number(calc.balance_amount || 0),
        });
      }

      await openFullRecord(selectedRecord.id, { keepResult: true });
      await fetchFinanceRows(token);
      setCollectionAmount('');
      setCollectionReference('');
      setChequeNo('');
      setChequeDate('');
      setChequeBank('');
    } catch {
      setCollectionError('Failed to post collection.');
    } finally {
      setCollecting(false);
    }
  };

  const downloadCollectionReceipt = useCallback(
    (item: FinanceCollectionItem, paperSize: ReceiptPaperSize) => {
      if (!selectedRecord) return;

      const payTypeRaw = String(item.pay_type || 'cash').trim();
      const outstandingAfterPayment = collectionOutstandingById.get(Number(item.id));
      const receipt = buildCollectionReceipt(
        selectedRecord,
        {
          amount: Number(item.payment_amount || 0),
          date: String(item.payment_date || ''),
          payType: payTypeRaw,
          referenceNo: String(item.reference_no || ''),
        },
        {
          collection: item,
          calculation: {
            interest_paid: item.interest_paid,
            principal_paid: item.principal_paid,
            new_arrears: item.arrears,
            balance_amount: outstandingAfterPayment ?? item.remaining_capital,
            total_paid_amount: selectedRecord.total_paid_amount,
          },
        }
      );

      const formatAmount = (value: unknown) => {
        const n = Number(value);
        if (!Number.isFinite(n)) return '0.00';
        return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      };

      const formatDate = (value: string | null | undefined) => {
        if (!value) return '-';
        const d = new Date(value);
        if (Number.isNaN(d.getTime())) return value;
        return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
      };

      const escapeHtml = (value: unknown) =>
        String(value ?? '')
          .replaceAll('&', '&amp;')
          .replaceAll('<', '&lt;')
          .replaceAll('>', '&gt;')
          .replaceAll('"', '&quot;')
          .replaceAll("'", '&#39;');

      const layout =
        paperSize === 'thermal-80'
          ? {
              bodyWidth: '72mm',
              pageSize: '80mm auto',
              margin: '3mm',
              fontSize: '11px',
            }
          : paperSize === 'dot-matrix'
            ? {
                bodyWidth: '180mm',
                pageSize: 'auto',
                margin: '8mm',
                fontSize: '12px',
              }
            : {
                bodyWidth: '180mm',
                pageSize: 'A4 portrait',
                margin: '12mm',
                fontSize: '12px',
              };

      const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(receipt.bill_no)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: "Courier New", monospace;
      background:#fff;
      color:#000;
      width:${layout.bodyWidth};
      max-width:${layout.bodyWidth};
      margin:10px auto;
      padding:8px;
      font-size:${layout.fontSize};
      line-height:1.35;
    }
    .c { text-align:center; }
    .r { display:flex; justify-content:space-between; gap:8px; margin:2px 0; font-size:12px; }
    .d { border-top:1px dashed #111; margin:8px 0; }
    .box { border:1px solid #111; padding:6px; text-align:center; margin:8px 0; }
    .r span:last-child { text-align:right; max-width:58%; word-break:break-word; }
    @media print {
      @page { size: ${layout.pageSize}; margin: ${layout.margin}; }
      body { margin:0 auto; padding:0; width:${layout.bodyWidth}; max-width:${layout.bodyWidth}; }
    }
  </style>
</head>
<body>
  <div class="c">
    <strong>${escapeHtml(receiptCompany.name || 'BMS Collection Center')}</strong>
    ${receiptCompany.address ? `<div>${escapeHtml(receiptCompany.address)}</div>` : ''}
    ${receiptCompany.contactNo ? `<div>Contact: ${escapeHtml(receiptCompany.contactNo)}</div>` : ''}
    <div><strong>OFFICIAL COLLECTION RECEIPT</strong></div>
  </div>
  <div class="d"></div>
  <div class="r"><span>Bill No</span><span>${escapeHtml(receipt.bill_no)}</span></div>
  <div class="r"><span>Date</span><span>${escapeHtml(formatDate(receipt.payment_date))}</span></div>
  <div class="r"><span>Reference</span><span>${escapeHtml(receipt.reference)}</span></div>
  <div class="r"><span>Customer</span><span>${escapeHtml(receipt.customer_name)}</span></div>
  <div class="r"><span>Customer No</span><span>${escapeHtml(receipt.customer_no || '-')}</span></div>
  <div class="r"><span>Product</span><span>${escapeHtml(receipt.loan_product || '-')}</span></div>
  <div class="d"></div>
  <div class="box">
    <div>AMOUNT PAID TODAY</div>
    <div><strong>LKR ${escapeHtml(formatAmount(receipt.paid_amount))}</strong></div>
  </div>
  <div class="r"><span>Principal paid</span><span>${escapeHtml(formatAmount(receipt.principal_paid))}</span></div>
  <div class="r"><span>Interest paid</span><span>${escapeHtml(formatAmount(receipt.interest_paid))}</span></div>
  <div class="r"><span>Arrears (after)</span><span>${escapeHtml(formatAmount(receipt.arrears_after))}</span></div>
  <div class="r"><span>Outstanding</span><span>${escapeHtml(formatAmount(receipt.outstanding))}</span></div>
  <div class="r"><span>Pay type</span><span>${escapeHtml(String(receipt.payment_type || '').replaceAll('_', ' ').toUpperCase())}</span></div>
  ${receipt.payment_reference ? `<div class="r"><span>Reference no</span><span>${escapeHtml(receipt.payment_reference)}</span></div>` : ''}
  <div class="d"></div>
  <div class="c" style="font-size:9px;">${escapeHtml(SOFTWARE_CREDIT)}</div>
</body>
</html>`;

      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${receipt.bill_no}-${paperSize}.html`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    },
    [
      buildCollectionReceipt,
      collectionOutstandingById,
      receiptCompany.address,
      receiptCompany.contactNo,
      receiptCompany.name,
      selectedRecord,
    ]
  );

  const deleteCollection = async (collectionId: number) => {
    if (!token || !selectedRecord) return;

    setUiConfirm({
      open: true,
      title: 'Delete Collection Payment',
      message: 'Delete this payment? Loan balances and schedule will be recalculated from remaining payments.',
      confirmLabel: 'Delete Payment',
      cancelLabel: 'Cancel',
      onConfirm: async () => {
        try {
          setDeletingCollectionId(collectionId);
          setCollectionError('');

          const response = await fetch(`/api/finances/${selectedRecord.id}/collections/${collectionId}`, {
            method: 'DELETE',
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: 'application/json',
            },
          });

          const payload = await response.json();
          if (!response.ok) {
            const msg = String(payload?.message || 'Failed to delete payment.');
            setCollectionError(msg);
            setUiAlert({
              open: true,
              title: 'Delete Failed',
              message: msg,
            });
            return;
          }

          setLastCalculation(null);
          await openFullRecord(selectedRecord.id);
          await fetchFinanceRows(token);
        } catch {
          const msg = 'Failed to delete payment.';
          setCollectionError(msg);
          setUiAlert({
            open: true,
            title: 'Delete Failed',
            message: msg,
          });
        } finally {
          setDeletingCollectionId(null);
        }
      },
    });
  };

  useEffect(() => {
    setPage(1);
  }, [searchTerm, statusFilter, productFilter]);

  if (!token || loading) {
    return (
      <PageSkeleton />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 p-6 relative overflow-hidden">
      

      <div className="relative z-10 max-w-none mx-auto space-y-5">
        <ModuleTopBar
          title="Finance collections"
          onBack={() => router.push('/dashboard/finance')}
          backLabel="Back to Finance"
          actionCenterCount={actionCenterTotalCount}
          displayName={displayName}
          roleName={roleName}
          onLogout={handleLogout}
          inset
        />

        {widgetNotice ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-800">
            {widgetNotice}
          </div>
        ) : null}

        {loadError ? (
          <div className="flex flex-col gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700 sm:flex-row sm:items-center sm:justify-between">
            <span>{loadError}</span>
            <button
              type="button"
              disabled={reloadingRows}
              onClick={async () => {
                setReloadingRows(true);
                try {
                  await fetchFinanceRows(token);
                } finally {
                  setReloadingRows(false);
                }
              }}
              className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
            >
              {reloadingRows ? 'Retrying...' : 'Retry'}
            </button>
          </div>
        ) : null}

        {!showAnyWidget ? (
          <div className="rounded-lg border border-cyan-200 bg-cyan-50 px-4 py-5 text-sm font-semibold text-cyan-900">
            All widgets are currently hidden. Use `Restore Hidden Widgets` from the main dashboard to show them again.
          </div>
        ) : null}

        {showHeaderWidget ? (
        <div className="relative bg-white rounded-lg border border-cyan-100 p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <WidgetCloseGate>
            <button
              type="button"
              onClick={() => void hideWidget(`${widgetPrefix}header`)}
              className="absolute right-4 top-4 inline-flex h-8 w-8 items-center justify-center rounded-full border border-cyan-200 bg-white text-cyan-700 hover:bg-cyan-50"
              aria-label="Hide finance collection header widget"
            >
              ×
            </button>
          </WidgetCloseGate>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-cyan-700">Finance Section</p>
            <h1 className="text-slate-900 mt-2 text-xl font-semibold">Finance Collection</h1>
            <p className="text-sm text-slate-600 mt-1">Collections desk with active account tracking and installment monitoring.</p>
          </div>
          <button
            type="button"
            onClick={() => router.push('/dashboard/finance')}
            className="px-4 py-2 rounded-lg bg-white border border-cyan-200 text-cyan-800 text-sm font-semibold inline-flex items-center gap-2"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </button>
        </div>
        ) : null}

        {showStatsWidget ? (
          <div className="relative">
            <WidgetCloseGate>
              <button
                type="button"
                onClick={() => void hideWidget(`${widgetPrefix}stats`)}
                className="absolute right-2 -top-3 z-20 inline-flex h-8 w-8 items-center justify-center rounded-full border border-cyan-200 bg-white text-cyan-700 hover:bg-cyan-50"
                aria-label="Hide collection stats widget"
              >
                ×
              </button>
            </WidgetCloseGate>
            {visibleStatsCards.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
                {visibleStatsCards.map((card) => (
                  <div key={card.key} className={`relative rounded-lg border ${card.border} bg-white p-4`}>
                    <WidgetCloseGate>
                      <button
                        type="button"
                        onClick={() => void hideWidget(`${widgetPrefix}stat_${card.key}`)}
                        className="absolute right-2 top-2 inline-flex h-6 w-6 items-center justify-center rounded-full border border-cyan-200 bg-white text-cyan-700 hover:bg-cyan-50"
                        aria-label={`Hide ${card.title} stat widget`}
                      >
                        ×
                      </button>
                    </WidgetCloseGate>
                    <div className={`inline-flex items-center gap-2 ${card.tone}`}>
                      <card.icon className="h-4 w-4" />
                      <p className="text-xs font-bold uppercase tracking-wide">{card.title}</p>
                    </div>
                    <p className="mt-2 text-2xl font-extrabold text-slate-900">{card.value}</p>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-lg border border-cyan-200 bg-cyan-50 px-4 py-4 text-sm font-medium text-cyan-900">
                All collection stat widgets are hidden.
              </div>
            )}
          </div>
        ) : null}

        {showFiltersWidget ? (
        <div className="relative bg-white rounded-lg border border-cyan-100 p-5 space-y-3">
          <WidgetCloseGate>
            <button
              type="button"
              onClick={() => void hideWidget(`${widgetPrefix}filters`)}
              className="absolute right-4 top-4 inline-flex h-7 w-7 items-center justify-center rounded-full border border-cyan-200 bg-white text-cyan-700 hover:bg-cyan-50"
              aria-label="Hide collection filters widget"
            >
              ×
            </button>
          </WidgetCloseGate>
          <div className="flex flex-col md:flex-row gap-3">
            <div className="flex-1 flex items-center gap-2 rounded-lg border border-cyan-100 bg-cyan-50/50 px-3 py-2">
              <Search className="h-4 w-4 text-cyan-700" />
              <input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search by customer, customer no, phone, vehicle no, finance id, product"
                className="w-full bg-transparent text-sm text-slate-800 placeholder:text-slate-500 outline-none"
              />
            </div>

            <select
              value={productFilter}
              onChange={(e) => setProductFilter(e.target.value)}
              className="rounded-lg border border-cyan-100 bg-white px-3 py-2 text-sm text-slate-900 md:min-w-[220px]"
              aria-label="Filter by product"
            >
              <option value="all">All Products</option>
              {productOptions.map((option) => (
                <option key={option.name} value={option.name}>
                  {option.name} ({option.count})
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'pending_approval' | 'settled' | 'rejected')}
              className="rounded-lg border border-cyan-100 bg-white px-3 py-2 text-sm text-slate-900 md:min-w-[180px]"
              aria-label="Filter by status"
            >
              <option value="all">All Status</option>
              <option value="active">Active</option>
              <option value="pending_approval">Pending Approval</option>
              <option value="settled">Settled</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>
        </div>
        ) : null}

        {showTableWidget ? (
        <div className="relative bg-white rounded-lg border border-cyan-100 p-5">
          <WidgetCloseGate>
            <button
              type="button"
              onClick={() => void hideWidget(`${widgetPrefix}table`)}
              className="absolute right-4 top-4 inline-flex h-8 w-8 items-center justify-center rounded-full border border-cyan-200 bg-white text-cyan-700 hover:bg-cyan-50"
              aria-label="Hide collection table widget"
            >
              ×
            </button>
          </WidgetCloseGate>
          <div className="flex items-center justify-between mb-3">
            <div className="inline-flex items-center gap-2 text-cyan-800">
              <HandCoins className="h-5 w-5" />
              <p className="font-bold">Collection Accounts</p>
            </div>
            <span className="inline-flex rounded-full border border-cyan-200 bg-cyan-50 px-3 py-1 text-xs font-bold text-cyan-700">{filteredRows.length} records</span>
          </div>

          {filteredRows.length === 0 ? (
            <div className="rounded-lg border border-cyan-100 bg-cyan-50/35 p-8 text-center">
              <HandCoins className="h-10 w-10 text-cyan-700 mx-auto" />
              <p className="mt-3 text-lg font-bold text-slate-900">No collection records found</p>
              <p className="mt-1 text-sm text-slate-600">Adjust your search or filter to view finance collection accounts.</p>
            </div>
          ) : visibleTableColumns.length === 0 ? (
            <div className="rounded-lg border border-cyan-200 bg-cyan-50 px-4 py-4 text-sm font-medium text-cyan-900">
              All collection table columns are hidden.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-cyan-100">
              <table className="min-w-full text-sm text-left text-slate-700 bg-white">
                <thead className="bg-cyan-50/70 text-slate-700">
                  <tr>
                    {visibleTableColumns.map((column) => (
                      <th key={column.key} className="px-3 py-2 font-semibold">
                        <div className="inline-flex items-center gap-2">
                          <span>{column.label}</span>
                          <WidgetCloseGate>
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                void hideWidget(`${widgetPrefix}col_${column.key}`);
                              }}
                              className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-cyan-200 bg-white text-cyan-700 hover:bg-cyan-50"
                              aria-label={`Hide ${column.label} column`}
                            >
                              ×
                            </button>
                          </WidgetCloseGate>
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {pagedRows.map((row) => {
                    const customer = `${row.customer?.first_name || ''} ${row.customer?.last_name || ''}`.trim();
                    const storedPenalty = Number.isFinite(toNumber(row.penalty)) ? toNumber(row.penalty) : 0;
                    const arrearsValue = rowArrears(row);
                    return (
                      <tr key={row.id} className="border-b border-cyan-100 last:border-b-0 hover:bg-cyan-50/40 transition-colors">
                        {visibleTableColumns.map((column) => {
                          if (column.key === 'finance_id') return <td key={column.key} className="px-3 py-2 font-semibold text-slate-900">#{row.id}</td>;
                          if (column.key === 'customer_no') return <td key={column.key} className="px-3 py-2">{displayCustomerNo(row.customer)}</td>;
                          if (column.key === 'customer') return <td key={column.key} className="px-3 py-2">{customer || '-'}</td>;
                          if (column.key === 'phone') return <td key={column.key} className="px-3 py-2">{row.customer?.phone || '-'}</td>;
                          if (column.key === 'vehicle_no') return <td key={column.key} className="px-3 py-2">{row.vehicle_details?.vehicle_no || '-'}</td>;
                          if (column.key === 'product') return <td key={column.key} className="px-3 py-2">{row.product_type || '-'}</td>;
                          if (column.key === 'financed') return <td key={column.key} className="px-3 py-2">{formatAmount(row.financed_amount)}</td>;
                          if (column.key === 'penalty') return <td key={column.key} className="px-3 py-2">{formatAmount(storedPenalty)}</td>;
                          if (column.key === 'arrears') {
                            return (
                              <td
                                key={column.key}
                                className={`px-3 py-2 ${arrearsValue !== null && arrearsValue > 0.009 ? 'font-semibold text-rose-700' : ''}`}
                                title={isDraftProductType(row.product_type) ? 'Speed Draft: unpaid interest added to the draft value after the grace period.' : undefined}
                              >
                                {formatAmount(arrearsValue ?? 0)}
                              </td>
                            );
                          }
                          if (column.key === 'installment') return <td key={column.key} className="px-3 py-2">{formatAmount(row.installment_amount)}</td>;
                          if (column.key === 'total_paid') return <td key={column.key} className="px-3 py-2 font-semibold text-emerald-700">{formatAmount(row.total_paid_amount)}</td>;
                          if (column.key === 'terms') return <td key={column.key} className="px-3 py-2">{Number.isFinite(toNumber(row.interest_rate)) ? `${toNumber(row.interest_rate).toFixed(2)}%` : '-'} / {row.tenure_months || '-'} mo</td>;
                          if (column.key === 'start_date') return <td key={column.key} className="px-3 py-2">{formatDate(row.start_date)}</td>;
                          if (column.key === 'due_date') return <td key={column.key} className="px-3 py-2">{formatDate(row.due_date)}</td>;
                          if (column.key === 'due_date_count') return <td key={column.key} className="px-3 py-2">{dueDateCountLabel(row)}</td>;
                          if (column.key === 'status') {
                            return (
                              <td key={column.key} className="px-3 py-2">
                                <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-bold ${row.status === 'active' ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' : row.status === 'pending_approval' ? 'bg-amber-100 text-amber-800 border border-amber-200' : 'bg-slate-100 text-slate-700 border border-slate-200'}`}>
                                  <ShieldCheck className="h-3.5 w-3.5" />
                                  {row.status || '-'}
                                </span>
                              </td>
                            );
                          }
                          return (
                            <td key={column.key} className="px-3 py-2">
                              <div className="flex items-center gap-1.5 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => openFullRecord(row.id)}
                                  className="rounded-lg bg-cyan-100 hover:bg-cyan-200 border border-cyan-200 px-3 py-1.5 text-xs font-semibold text-cyan-800 inline-flex items-center gap-1.5"
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                  View
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void openPaymentHistory(row.id)}
                                  className="rounded-lg bg-white hover:bg-cyan-50 border border-cyan-200 px-3 py-1.5 text-xs font-semibold text-cyan-800 inline-flex items-center gap-1.5"
                                >
                                  <History className="h-3.5 w-3.5" />
                                  Payment History
                                </button>
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {pageCount > 1 && (
                <div className="flex items-center justify-between gap-3 px-3 py-2 border-t border-cyan-100 bg-cyan-50/30">
                  <p className="text-xs text-slate-600">
                    Showing {(safePage - 1) * PAGE_SIZE + 1} - {Math.min(safePage * PAGE_SIZE, filteredRows.length)} of {filteredRows.length}
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      disabled={safePage <= 1}
                      className="rounded-lg border border-cyan-200 bg-white px-3 py-1.5 text-xs font-semibold text-cyan-800 disabled:opacity-50"
                    >
                      Previous
                    </button>
                    <span className="text-xs font-semibold text-slate-600">Page {safePage} / {pageCount}</span>
                    <button
                      type="button"
                      onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
                      disabled={safePage >= pageCount}
                      className="rounded-lg border border-cyan-200 bg-white px-3 py-1.5 text-xs font-semibold text-cyan-800 disabled:opacity-50"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
        ) : null}
      </div>

      {detailOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center px-4 py-6">
          <div className="w-full max-w-5xl h-[88vh] rounded-lg bg-white border border-cyan-100 shadow-xl overflow-hidden flex flex-col">
            <div className="px-6 py-4 border-b border-cyan-100 bg-cyan-50 flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-cyan-700">Full Finance Record</p>
                <h3 className="text-xl font-extrabold text-slate-900 mt-1">
                  {selectedRecord ? `Finance #${selectedRecord.id}` : 'Loading Record'}
                </h3>
                <p className="text-sm text-slate-600 mt-1">Complete details with related documents.</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDetailOpen(false);
                  setSelectedRecord(null);
                  setDetailError('');
                }}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 text-sm font-semibold"
              >
                Close
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 bg-slate-50/40 space-y-4">
              {detailLoading && (
                <div className="h-full min-h-[260px] flex items-center justify-center">
                  <InlineSkeleton />
                </div>
              )}

              {!detailLoading && detailError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
                  {detailError}
                </div>
              )}

              {!detailLoading && !detailError && selectedRecord && (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="rounded-lg border border-cyan-100 bg-white p-4">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-cyan-700">Customer</p>
                      <p className="mt-2 text-sm font-semibold text-slate-900">{`${selectedRecord.customer?.first_name || ''} ${selectedRecord.customer?.last_name || ''}`.trim() || '-'}</p>
                      <p className="text-xs text-slate-500 mt-1">Customer No: {displayCustomerNo(selectedRecord.customer)}</p>
                      <p className="text-xs text-slate-500">NIC: {selectedRecord.customer?.nic_passport || '-'}</p>
                      <p className="text-xs text-slate-500">Phone: {selectedRecord.customer?.phone || '-'}</p>
                      <p className="text-xs text-slate-500">Email: {selectedRecord.customer?.email || '-'}</p>
                    </div>

                    <div className="rounded-lg border border-cyan-100 bg-white p-4">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-cyan-700">Agreement</p>
                      <p className="mt-2 text-sm font-semibold text-slate-900 capitalize">{selectedRecord.finance_type || '-'}</p>
                      <p className="text-xs text-slate-500 mt-1">Product: {selectedRecord.product_type || '-'}</p>
                      <p className="text-xs text-slate-500">Status: {selectedRecord.status || '-'}</p>
                      <p className="text-xs text-slate-500">Ref: {selectedRecord.asset_reference || '-'}</p>
                    </div>

                    <div className="rounded-lg border border-cyan-100 bg-white p-4">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-cyan-700">Timeline</p>
                      <p className="mt-2 text-xs text-slate-500">Start: {formatDate(selectedRecord.start_date)}</p>
                      <p className="text-xs text-slate-500">Created: {formatDate(selectedRecord.created_at)}</p>
                      <p className="text-xs text-slate-500">Loan End: {formatDate(loanEndDatePreview)}</p>
                      <p className="text-xs text-slate-500">Frequency: {selectedRecord.installment_frequency || '-'}</p>
                    </div>
                  </div>

                  <div className="rounded-lg border border-cyan-100 bg-white p-4">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-cyan-700 mb-3">Financial Terms</p>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
                      <div><span className="text-slate-500">Asset Value: </span><span className="font-semibold text-slate-900">{formatAmount(selectedRecord.amount)}</span></div>
                      <div><span className="text-slate-500">Down Payment: </span><span className="font-semibold text-slate-900">{formatAmount(selectedRecord.down_payment)}</span></div>
                      <div><span className="text-slate-500">{isSelectedRecordDraft ? 'Draft Value: ' : 'Financed: '}</span><span className="font-semibold text-slate-900">{formatAmount(selectedRecord.financed_amount)}</span></div>
                      <div><span className="text-slate-500">Installment: </span><span className="font-semibold text-slate-900">{formatAmount(selectedRecord.installment_amount)}</span></div>
                      {/* Speed Draft installments are interest only (no capital due), so the capital line is hidden for it. */}
                      {!isSelectedRecordDraft && (
                        <div><span className="text-slate-500">Due Capital: </span><span className="font-semibold text-slate-900">{formatAmount(selectedRecord.due_capital_amount)}</span></div>
                      )}
                      <div><span className="text-slate-500">{isSelectedRecordDraft ? 'Interest Due (this month): ' : 'Current Due Amount: '}</span><span className="font-semibold text-slate-900">{formatAmount(selectedRecord.due_amount)}</span></div>
                      <div><span className="text-slate-500">Current Due Date: </span><span className="font-semibold text-slate-900">{formatDate(selectedRecord.due_date)}</span></div>
                      <div><span className="text-slate-500">Next Collection Date: </span><span className="font-semibold text-slate-900">{formatDate(selectedRecord.next_collection_date)}</span></div>
                      <div><span className="text-slate-500">Interest: </span><span className="font-semibold text-slate-900">{Number.isFinite(toNumber(selectedRecord.interest_rate)) ? `${toNumber(selectedRecord.interest_rate).toFixed(2)}%` : '-'}</span></div>
                      <div><span className="text-slate-500">Interest Type: </span><span className="font-semibold text-slate-900 capitalize">{selectedRecord.interest_type || '-'}</span></div>
                      <div><span className="text-slate-500">{isSelectedRecordDraft ? 'Opening Draft Value: ' : 'Contract Total (Opening): '}</span><span className="font-semibold text-slate-900">{formatAmount(openingOutstandingAmount)}</span></div>
                      <div><span className="text-slate-500">Total Paid: </span><span className="font-semibold text-slate-900">{formatAmount(selectedRecord.total_paid_amount)}</span></div>
                      <div><span className="text-slate-500">Balance: </span><span className="font-semibold text-slate-900">{formatAmount(selectedRecord.balance_amount)}</span></div>
                      <div><span className="text-slate-500">Total Payable (Refund): </span><span className="font-semibold text-slate-900">{formatAmount(selectedRecord.refund_amount)}</span></div>
                      <div>
                        <span className="text-slate-500">Arrears: </span>
                        <span className={`font-semibold ${toNumber(selectedRecord.arrears) > 0.009 ? 'text-rose-700' : 'text-slate-900'}`}>{formatAmount(selectedRecord.arrears)}</span>
                        {isSelectedRecordDraft ? (
                          <span className="block text-[11px] text-slate-500">Unpaid interest added to the draft value after due date + grace days. Included in the balance.</span>
                        ) : null}
                      </div>
                      <div><span className="text-slate-500">Penalty: </span><span className="font-semibold text-slate-900">{formatAmount(selectedRecordPenalty)}</span></div>
                    </div>
                  </div>

                  <div className="rounded-lg border border-cyan-100 bg-white p-4">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-cyan-700 mb-3">Repayment Plan</p>
                    <div className="mb-3 rounded-lg border border-cyan-100 bg-cyan-50/40 px-3 py-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-cyan-700">Collection Health</span>
                        <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-bold ${collectionHealth.tone}`}>
                          {collectionHealth.label}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-600">{collectionHealth.hint}</p>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm mb-3">
                      <div><span className="text-slate-500">Installment Mode: </span><span className="font-semibold text-slate-900 capitalize">{selectedRecord.repayment_plan?.installment_mode || 'auto'}</span></div>
                      <div><span className="text-slate-500">Schedule Mode: </span><span className="font-semibold text-slate-900 capitalize">{String(selectedRecord.repayment_plan?.schedule_mode || 'auto').replace('_', ' ')}</span></div>
                      <div><span className="text-slate-500">First Installment: </span><span className="font-semibold text-slate-900">{formatDate(selectedRecord.repayment_plan?.first_installment_date)}</span></div>
                      <div><span className="text-slate-500">Collection Day: </span><span className="font-semibold text-slate-900">{selectedRecord.repayment_plan?.collection_day_of_month || '-'}</span></div>
                      <div><span className="text-slate-500">Grace Days: </span><span className="font-semibold text-slate-900">{selectedRecord.repayment_plan?.grace_period_days || 0}</span></div>
                      <div><span className="text-slate-500">Grace Until: </span><span className="font-semibold text-slate-900">{(() => {
                        const due = selectedRecord.due_date;
                        const grace = Math.max(0, Number(selectedRecord.repayment_plan?.grace_period_days || 0));
                        if (!due) return '-';
                        const d = new Date(String(due));
                        if (Number.isNaN(d.getTime())) return '-';
                        d.setDate(d.getDate() + grace);
                        return d.toLocaleDateString();
                      })()}</span></div>
                      <div><span className="text-slate-500">Planned Total: </span><span className="font-semibold text-slate-900">{formatAmount(selectedRecord.repayment_plan?.total_planned_amount)}</span></div>
                    </div>

                    {Array.isArray(selectedRecord.repayment_plan?.installments) && selectedRecord.repayment_plan?.installments.length > 0 ? (
                      <div className="overflow-x-auto rounded-lg border border-cyan-100">
                        <div className="px-2 py-2 text-[11px] font-semibold text-cyan-800 bg-cyan-50/60 border-b border-cyan-100">
                          Upcoming installment highlighted based on saved schedule progress.
                        </div>
                        <table className="min-w-full text-xs text-left text-slate-700 bg-white">
                          <thead className="bg-cyan-50/70">
                            <tr>
                              <th className="px-2 py-2 font-semibold">Installment #</th>
                              <th className="px-2 py-2 font-semibold">Payment Date</th>
                              <th className="px-2 py-2 font-semibold">Amount</th>
                            </tr>
                          </thead>
                          <tbody>
                            {selectedRecord.repayment_plan.installments.map((item, index) => {
                              const nextIndexRaw = toNumber(selectedRecord.repayment_plan?.next_installment_index);
                              const nextIndex = Number.isFinite(nextIndexRaw) ? Math.max(0, Math.floor(nextIndexRaw)) : 0;
                              const isUpcoming = index === nextIndex;

                              return (
                              <tr key={`rp-${index}`} className={`border-b border-cyan-100 last:border-b-0 ${isUpcoming ? 'bg-emerald-50/70' : ''}`}>
                                <td className="px-2 py-2">
                                  {item.installment_no || index + 1}
                                  {isUpcoming && (
                                    <span className="ml-2 inline-flex rounded-full border border-emerald-300 bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">Upcoming</span>
                                  )}
                                </td>
                                <td className="px-2 py-2">{formatDate(item.payment_date)}</td>
                                <td className="px-2 py-2">{formatAmount(item.amount)}</td>
                              </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="text-sm text-slate-500">Default equal-installment plan (no custom installment rows).</p>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="rounded-lg border border-cyan-100 bg-white p-4">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-cyan-700 mb-3">Vehicle Details</p>
                      <div className="space-y-1 text-sm">
                        <p><span className="text-slate-500">Vehicle No: </span><span className="text-slate-900 font-semibold">{selectedRecord.vehicle_details?.vehicle_no || '-'}</span></p>
                        <p><span className="text-slate-500">Chassis No: </span><span className="text-slate-900 font-semibold">{selectedRecord.vehicle_details?.chassis_no || '-'}</span></p>
                        <p><span className="text-slate-500">Engine No: </span><span className="text-slate-900 font-semibold">{selectedRecord.vehicle_details?.engine_no || '-'}</span></p>
                        <p><span className="text-slate-500">Make/Model: </span><span className="text-slate-900 font-semibold">{selectedRecord.vehicle_details?.make_model || '-'}</span></p>
                        <p><span className="text-slate-500">Year: </span><span className="text-slate-900 font-semibold">{selectedRecord.vehicle_details?.year || '-'}</span></p>
                      </div>
                    </div>

                    <div className="rounded-lg border border-cyan-100 bg-white p-4">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-cyan-700 mb-3">Valuation Details</p>
                      <div className="space-y-1 text-sm">
                        <p><span className="text-slate-500">Amount: </span><span className="text-slate-900 font-semibold">{formatAmount(selectedRecord.valuation_details?.valuation_amount)}</span></p>
                        <p><span className="text-slate-500">Date: </span><span className="text-slate-900 font-semibold">{formatDate(selectedRecord.valuation_details?.valuation_date)}</span></p>
                        <p><span className="text-slate-500">Valuer: </span><span className="text-slate-900 font-semibold">{selectedRecord.valuation_details?.valuer_name || '-'}</span></p>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-lg border border-cyan-100 bg-white p-4">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-cyan-700 mb-3">Guarantors</p>
                    {Array.isArray(selectedRecord.guarantor_details) && selectedRecord.guarantor_details.length > 0 ? (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {selectedRecord.guarantor_details.map((g, index) => (
                          <div key={`g-${index}`} className="rounded-lg border border-cyan-100 bg-cyan-50/35 p-3 text-sm">
                            <p><span className="text-slate-500">Name: </span><span className="text-slate-900 font-semibold">{g.name || '-'}</span></p>
                            <p><span className="text-slate-500">NIC: </span><span className="text-slate-900 font-semibold">{g.nic || '-'}</span></p>
                            <p><span className="text-slate-500">Phone: </span><span className="text-slate-900 font-semibold">{g.phone || '-'}</span></p>
                            <p><span className="text-slate-500">Address: </span><span className="text-slate-900 font-semibold">{g.address || '-'}</span></p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-slate-500">No guarantor details found.</p>
                    )}
                  </div>

                  <div className="rounded-lg border border-cyan-100 bg-white p-4">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-cyan-700 mb-3">Documents</p>
                    {Array.isArray(selectedRecord.documents) && selectedRecord.documents.length > 0 ? (
                      <div className="space-y-2">
                        {selectedRecord.documents.map((doc) => (
                          <div key={doc.id} className="rounded-lg border border-cyan-100 bg-cyan-50/35 px-3 py-2 text-sm text-slate-700">
                            <span className="font-semibold text-slate-900">{doc.original_name || 'Unnamed file'}</span>
                            <span className="text-slate-500"> ({doc.document_type || 'document'})</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-slate-500">No documents uploaded.</p>
                    )}
                  </div>

                  <div className="rounded-lg border border-emerald-100 bg-white p-4">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-700 mb-3">Post Collection</p>
                    {!collectionBlock.allowed ? (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-700">
                        {collectionBlock.reason}
                      </div>
                    ) : (
                    <>
                    <label className={`mb-3 flex items-start gap-2 rounded-lg border px-3 py-2 text-sm cursor-pointer ${collectionIsPastData ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-slate-50'}`}>
                      <input
                        type="checkbox"
                        checked={collectionIsPastData}
                        onChange={(e) => {
                          const next = e.target.checked;
                          setCollectionIsPastData(next);
                          setCollectionError('');
                          if (!next) setCollectionDate(businessTodayText());
                        }}
                        className="mt-0.5 h-4 w-4 accent-amber-600"
                      />
                      <span>
                        <span className="font-semibold text-slate-900">Past data</span>
                        <span className="block text-xs text-slate-600">
                          {collectionIsPastData
                            ? 'Entering old payment history. Use a date before today, oldest first. Enter 0 if the customer did not pay on that date: arrears go up and nothing is collected. No SMS is sent.'
                            : 'Tick this to enter old payment history (including 0 = not paid). Leave it unticked for today\'s payment.'}
                        </span>
                      </span>
                    </label>
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Payment Date</label>
                        <input
                          type="date"
                          value={collectionDate}
                          max={businessTodayText()}
                          onChange={(e) => setCollectionDate(e.target.value)}
                          className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Payment Amount</label>
                        <input
                          type="number"
                          min={collectionIsPastData ? '0' : '0.01'}
                          step="0.01"
                          value={collectionAmount}
                          onChange={(e) => setCollectionAmount(e.target.value)}
                          className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-900"
                          placeholder="0.00"
                        />
                        {collectionIsPastData && collectionAmount.trim() !== '' && Number(collectionAmount) === 0 && (
                          <p className="mt-1 text-[11px] font-semibold text-amber-700">0 = not paid. Arrears will go up.</p>
                        )}
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Pay Type</label>
                        <select
                          value={collectionPayType}
                          onChange={(e) => {
                            const next = e.target.value as 'cash' | 'bank_transfer' | 'cheque' | 'card' | 'online';
                            setCollectionPayType(next);
                            if (next !== 'cheque') {
                              setChequeNo('');
                              setChequeDate('');
                              setChequeBank('');
                            }
                          }}
                          className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-900"
                        >
                          <option value="cash">Cash</option>
                          <option value="bank_transfer">Bank Transfer</option>
                          <option value="cheque">Cheque</option>
                          <option value="card">Card</option>
                          <option value="online">Online</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1">Reference No</label>
                        <input
                          value={collectionReference}
                          onChange={(e) => setCollectionReference(e.target.value)}
                          className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-900"
                          placeholder="Receipt / TXN reference"
                        />
                      </div>
                    </div>

                    {collectionPayType === 'cheque' && (
                      <div className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1">Cheque No</label>
                          <input
                            value={chequeNo}
                            onChange={(e) => setChequeNo(e.target.value)}
                            className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-900"
                            placeholder="Cheque number"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1">Cheque Date</label>
                          <input
                            type="date"
                            value={chequeDate}
                            onChange={(e) => setChequeDate(e.target.value)}
                            className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-900"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-600 mb-1">Cheque Bank</label>
                          <input
                            value={chequeBank}
                            onChange={(e) => setChequeBank(e.target.value)}
                            className="w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm text-slate-900"
                            placeholder="Bank name"
                          />
                        </div>
                      </div>
                    )}

                    <div className="mt-3 grid grid-cols-1 md:grid-cols-4 gap-3">
                      <div className="flex items-end">
                        <button
                          type="button"
                          onClick={submitCollection}
                          disabled={collecting || detailLoading}
                          className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white border border-emerald-700 px-3 py-2 text-sm font-semibold disabled:opacity-60"
                        >
                          {collecting
                            ? 'Posting...'
                            : collectionIsPastData && collectionAmount.trim() !== '' && Number(collectionAmount) === 0
                              ? 'Record Not Paid'
                              : collectionIsPastData
                                ? 'Save Past Payment'
                                : 'Collect Payment'}
                        </button>
                      </div>
                    </div>
                    </>
                    )}

                    {collectionError && (
                      <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                        {collectionError}
                      </div>
                    )}

                    {lastCalculation && (
                      <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 grid grid-cols-1 md:grid-cols-8 gap-2 text-xs">
                        <div><span className="text-slate-500">Profit Due (Period): </span><span className="font-bold text-slate-900">{formatAmount(lastCalculation.interest)}</span></div>
                        <div><span className="text-slate-500">Profit Collected: </span><span className="font-bold text-slate-900">{formatAmount(lastCalculation.profit_collected)}</span></div>
                        <div><span className="text-slate-500">{isSelectedRecordDraft ? 'Draft Value Collected: ' : 'Capital Collected: '}</span><span className="font-bold text-slate-900">{formatAmount(lastCalculation.capital_collected)}</span></div>
                        <div><span className="text-slate-500">{isSelectedRecordDraft ? 'New Draft Value: ' : 'New Capital: '}</span><span className="font-bold text-slate-900">{formatAmount(lastCalculation.new_capital)}</span></div>
                        <div><span className="text-slate-500">New Arrears: </span><span className="font-bold text-slate-900">{formatAmount(lastCalculation.new_arrears)}</span></div>
                        <div><span className="text-slate-500">Refund: </span><span className="font-bold text-slate-900">{formatAmount(lastCalculation.refund_amount)}</span></div>
                        <div><span className="text-slate-500">Total Paid: </span><span className="font-bold text-slate-900">{formatAmount(lastCalculation.total_paid_amount)}</span></div>
                        <div><span className="text-slate-500">Balance: </span><span className="font-bold text-slate-900">{formatAmount(lastCalculation.balance_amount)}</span></div>
                      </div>
                    )}
                  </div>

                  <div className="rounded-lg border border-cyan-100 bg-white p-4">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-cyan-700 mb-3">Collection History</p>
                    {Array.isArray(selectedRecord.collections) && selectedRecord.collections.length > 0 ? (
                      <div className="overflow-x-auto rounded-lg border border-cyan-100">
                        <table className="min-w-full text-xs text-left text-slate-700 bg-white">
                          <thead className="bg-cyan-50/70">
                            <tr>
                              <th className="px-2 py-2 font-semibold">Date</th>
                              <th className="px-2 py-2 font-semibold">Paid</th>
                              <th className="px-2 py-2 font-semibold">Refund</th>
                              <th className="px-2 py-2 font-semibold">Pay Type</th>
                              <th className="px-2 py-2 font-semibold">Reference</th>
                              <th className="px-2 py-2 font-semibold">Cheque Details</th>
                              <th className="px-2 py-2 font-semibold">Profit</th>
                              <th className="px-2 py-2 font-semibold">{isSelectedRecordDraft ? 'Draft Value' : 'Capital'}</th>
                              <th className="px-2 py-2 font-semibold">Arrears</th>
                              <th className="px-2 py-2 font-semibold">{isSelectedRecordDraft ? 'Draft Balance' : 'Balance'}</th>
                              <th className="px-2 py-2 font-semibold">Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {selectedRecord.collections.map((item) => {
                              // Automatic Speed Draft row: interest not paid by due date + grace, added to draft value.
                              const isArrearsRow = item.meta?.model === 'speed_draft_arrears_added';
                              // Staff-entered 0 row: customer did not pay on that date.
                              const isNotPaidRow = !isArrearsRow && (item.meta?.not_paid === true || toNumber(item.payment_amount) <= 0);
                              return (
                              <tr key={item.id} className={`border-b border-cyan-100 last:border-b-0 ${isArrearsRow ? 'bg-amber-50/70' : ''}`}>
                                <td className="px-2 py-2">{formatDate(item.payment_date)}</td>
                                <td className="px-2 py-2">{isArrearsRow ? '—' : formatAmount(item.payment_amount)}</td>
                                <td className="px-2 py-2">{isArrearsRow ? '—' : formatAmount(item.refund_amount)}</td>
                                <td className="px-2 py-2 capitalize">
                                  {isArrearsRow ? (
                                    <span className="whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold normal-case text-amber-800">Arrears added (not paid)</span>
                                  ) : isNotPaidRow ? (
                                    <span className="whitespace-nowrap rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold normal-case text-rose-700">Not paid</span>
                                  ) : (
                                    String(item.pay_type || 'cash').replace('_', ' ')
                                  )}
                                </td>
                                <td className="px-2 py-2">{isArrearsRow ? `Due ${formatDate(String(item.meta?.due_date || ''))} not paid` : (item.reference_no || '-')}</td>
                                <td className="px-2 py-2">
                                  {item.pay_type === 'cheque'
                                    ? `${item.cheque_no || '-'} / ${formatDate(item.cheque_date)} / ${item.cheque_bank || '-'}`
                                    : '-'}
                                </td>
                                <td className="px-2 py-2">
                                  {isArrearsRow ? (
                                    <span className="font-semibold text-amber-800" title="Interest moved into the draft value">+{formatAmount(item.interest_charged)} added</span>
                                  ) : (
                                    formatAmount(item.interest_paid)
                                  )}
                                </td>
                                <td className="px-2 py-2">{isArrearsRow ? '—' : formatAmount(item.principal_paid)}</td>
                                <td className={`px-2 py-2 ${toNumber(item.arrears) > 0.009 ? 'font-semibold text-rose-700' : ''}`}>{formatAmount(item.arrears)}</td>
                                <td className="px-2 py-2">{formatAmount(collectionOutstandingById.get(Number(item.id)) ?? item.remaining_capital)}</td>
                                <td className="px-2 py-2">
                                  {!isArrearsRow && !isNotPaidRow && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDownloadReceiptModal({
                                        open: true,
                                        item,
                                        paperSize: 'thermal-80',
                                      })
                                    }
                                    disabled={collecting || detailLoading}
                                    className="mr-2 inline-flex items-center gap-1 rounded-md border border-cyan-200 bg-cyan-50 px-2 py-1 text-[11px] font-semibold text-cyan-700 hover:bg-cyan-100 disabled:opacity-60"
                                  >
                                    Download receipt
                                  </button>
                                  )}
                                  {canDeletePayment && (
                                    <button
                                      type="button"
                                      onClick={() => deleteCollection(item.id)}
                                      disabled={deletingCollectionId === item.id || collecting || detailLoading}
                                      className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                      {deletingCollectionId === item.id ? 'Deleting...' : 'Delete'}
                                    </button>
                                  )}
                                </td>
                              </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="text-sm text-slate-500">No collections posted yet.</p>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      <CollectionReceiptBill
        open={receiptModal.open}
        receipt={receiptModal.receipt}
        onClose={() => setReceiptModal({ open: false, receipt: null })}
        companyName={receiptCompany.name}
        companyAddress={receiptCompany.address}
        companyContactNo={receiptCompany.contactNo}
        companyLogoUrl={receiptCompany.logoUrl}
      />

      {uiAlert.open && (
        <div className="fixed inset-0 z-[90] bg-slate-900/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-lg border border-cyan-100 bg-white p-5 shadow-xl">
            <p className="text-[11px] font-bold uppercase tracking-wide text-cyan-700">Notification</p>
            <h4 className="mt-1 text-lg font-extrabold text-slate-900">{uiAlert.title || 'Message'}</h4>
            <p className="mt-2 text-sm text-slate-600">{uiAlert.message}</p>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setUiAlert({ open: false, title: '', message: '' })}
                className="rounded-lg bg-cyan-600 px-4 py-2.5 text-sm font-bold text-white"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}

      {uiConfirm.open && (
        <div className="fixed inset-0 z-[90] bg-slate-900/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-lg border border-rose-100 bg-white p-5 shadow-xl">
            <p className="text-[11px] font-bold uppercase tracking-wide text-rose-700">Confirmation Required</p>
            <h4 className="mt-1 text-lg font-extrabold text-slate-900">{uiConfirm.title || 'Please confirm'}</h4>
            <p className="mt-2 text-sm text-slate-600">{uiConfirm.message}</p>

            <div className="mt-4 flex gap-2">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => {
                  setUiConfirm({
                    open: false,
                    title: '',
                    message: '',
                    onConfirm: null,
                    confirmLabel: 'Confirm',
                    cancelLabel: 'Cancel',
                  });
                }}
                className="flex-1 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-60"
              >
                {uiConfirm.cancelLabel || 'Cancel'}
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={async () => {
                  if (!uiConfirm.onConfirm) {
                    setUiConfirm({
                      open: false,
                      title: '',
                      message: '',
                      onConfirm: null,
                      confirmLabel: 'Confirm',
                      cancelLabel: 'Cancel',
                    });
                    return;
                  }

                  setConfirmBusy(true);
                  try {
                    await uiConfirm.onConfirm();
                  } finally {
                    setConfirmBusy(false);
                    setUiConfirm({
                      open: false,
                      title: '',
                      message: '',
                      onConfirm: null,
                      confirmLabel: 'Confirm',
                      cancelLabel: 'Cancel',
                    });
                  }
                }}
                className="flex-1 rounded-lg bg-rose-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60"
              >
                {confirmBusy ? 'Please wait...' : (uiConfirm.confirmLabel || 'Confirm')}
              </button>
            </div>
          </div>
        </div>
      )}

      {paymentHistory.open && (
        <div
          className="fixed inset-0 z-[70] bg-slate-900/55 flex items-center justify-center px-4 py-6"
          onClick={closePaymentHistory}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="payment-history-title"
            className="w-full max-w-4xl max-h-[88vh] rounded-lg bg-white border border-cyan-100 shadow-xl overflow-hidden flex flex-col"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-cyan-100 bg-cyan-50 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-cyan-700">Payment History</p>
                <h3 id="payment-history-title" className="text-lg font-extrabold text-slate-900 mt-1">
                  Finance #{paymentHistory.financeId}
                  {paymentHistoryView?.record.customer
                    ? ` · ${`${paymentHistoryView.record.customer.first_name || ''} ${paymentHistoryView.record.customer.last_name || ''}`.trim()}`
                    : ''}
                </h3>
                {paymentHistoryView && (
                  <p className="text-xs text-slate-600 mt-1">
                    {paymentHistoryView.record.product_type || '-'}
                    {paymentHistoryView.record.vehicle_details?.vehicle_no ? ` · ${paymentHistoryView.record.vehicle_details.vehicle_no}` : ''}
                    {paymentHistoryView.record.status ? ` · ${paymentHistoryView.record.status}` : ''}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={closePaymentHistory}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-cyan-200 bg-white text-cyan-700 hover:bg-cyan-50"
                aria-label="Close payment history"
              >
                ×
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {paymentHistory.loading ? (
                <InlineSkeleton />
              ) : paymentHistory.error ? (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                  <p>{paymentHistory.error}</p>
                  <button
                    type="button"
                    onClick={() => paymentHistory.financeId && void openPaymentHistory(paymentHistory.financeId)}
                    className="mt-2 rounded-md border border-rose-300 bg-white px-3 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    Try again
                  </button>
                </div>
              ) : paymentHistoryView ? (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
                    <div className="rounded-lg border border-cyan-100 bg-cyan-50/40 px-3 py-2">
                      <p className="text-[11px] font-semibold text-slate-500">{paymentHistoryView.isDraft ? 'Opening draft value' : 'Contract total (opening)'}</p>
                      <p className="text-sm font-bold text-slate-900">{formatAmount(paymentHistoryView.opening)}</p>
                    </div>
                    <div className="rounded-lg border border-emerald-100 bg-emerald-50/40 px-3 py-2">
                      <p className="text-[11px] font-semibold text-slate-500">Total paid</p>
                      <p className="text-sm font-bold text-emerald-700">{formatAmount(paymentHistoryView.totalPaid)}</p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                      <p className="text-[11px] font-semibold text-slate-500">{paymentHistoryView.isDraft ? 'Draft balance now' : 'Loan balance now'}</p>
                      <p className="text-sm font-bold text-slate-900">{formatAmount(paymentHistoryView.currentBalance)}</p>
                    </div>
                    <div className="rounded-lg border border-rose-100 bg-rose-50/40 px-3 py-2">
                      <p className="text-[11px] font-semibold text-slate-500">Arrears now</p>
                      <p className={`text-sm font-bold ${(paymentHistoryView.currentArrears ?? 0) > 0.009 ? 'text-rose-700' : 'text-slate-900'}`}>
                        {formatAmount(paymentHistoryView.currentArrears ?? 0)}
                      </p>
                    </div>
                  </div>

                  {paymentHistoryView.lines.length === 0 ? (
                    <div className="rounded-lg border border-cyan-100 bg-cyan-50/35 p-6 text-center text-sm text-slate-600">
                      No payments recorded for this loan yet.
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-cyan-100">
                      <table className="min-w-full text-sm text-left text-slate-700 bg-white">
                        <thead className="bg-cyan-50/70 text-slate-700">
                          <tr>
                            <th className="px-3 py-2 font-semibold">#</th>
                            <th className="px-3 py-2 font-semibold">Date</th>
                            <th className="px-3 py-2 font-semibold">Details</th>
                            <th className="px-3 py-2 font-semibold text-right">Paid Amount</th>
                            <th className="px-3 py-2 font-semibold text-right" title="Installment or interest that fell due and was not paid">Arrears Amount</th>
                            <th className="px-3 py-2 font-semibold text-right" title="Total arrears still unpaid after this line">Arrears Balance</th>
                            <th className="px-3 py-2 font-semibold text-right">{paymentHistoryView.isDraft ? 'Draft Balance' : 'Loan Balance'}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {paymentHistoryView.lines.map((line, index) => {
                            const isPayment = line.kind === 'payment';
                            const rowTone = (line.kind === 'due' && line.arrearsAdded !== null) || line.kind === 'contract_end'
                              ? 'bg-rose-50/60'
                              : line.kind === 'draft_arrears'
                                ? 'bg-amber-50/70'
                                : '';
                            return (
                              <tr key={line.key} className={`border-b border-cyan-100 last:border-b-0 ${rowTone}`}>
                                <td className="px-3 py-2 text-slate-500">{index + 1}</td>
                                <td className="px-3 py-2 whitespace-nowrap">{formatDate(line.date)}</td>
                                <td className="px-3 py-2 text-xs">
                                  {isPayment && <span className="font-semibold text-emerald-800">Payment received</span>}
                                  {line.kind === 'draft_arrears' && <span className="font-semibold text-amber-800">Interest not paid – added as arrears</span>}
                                  {line.kind === 'due' && (line.arrearsAdded !== null
                                    ? <span className="font-semibold text-rose-800">Installment due – not paid</span>
                                    : <span className="font-semibold text-slate-600">Installment due – covered by earlier payment</span>)}
                                  {line.kind === 'contract_end' && <span className="font-semibold text-rose-800">Contract ended – whole balance is due</span>}
                                  {line.lateDays !== null && line.lateDays > 0 && (
                                    <span className="block text-[11px] text-slate-500">{line.lateDays} day{line.lateDays === 1 ? '' : 's'} late</span>
                                  )}
                                  {line.refund > 0.009 && (
                                    <span className="block text-[11px] text-slate-500">Refunded {formatAmount(line.refund)}</span>
                                  )}
                                </td>
                                <td className="px-3 py-2 text-right whitespace-nowrap">
                                  {line.paid !== null ? <span className="font-semibold text-emerald-700">{formatAmount(line.paid)}</span> : <span className="text-slate-400">—</span>}
                                </td>
                                <td className="px-3 py-2 text-right whitespace-nowrap">
                                  {line.arrearsAdded !== null ? (
                                    <span className={`font-semibold ${line.kind === 'draft_arrears' ? 'text-amber-800' : 'text-rose-700'}`}>+{formatAmount(line.arrearsAdded)}</span>
                                  ) : (
                                    <span className="text-slate-400">—</span>
                                  )}
                                </td>
                                <td className={`px-3 py-2 text-right whitespace-nowrap ${line.arrearsBalance > 0.009 ? 'font-semibold text-rose-700' : 'text-slate-500'}`}>
                                  {formatAmount(line.arrearsBalance)}
                                </td>
                                <td className="px-3 py-2 text-right font-semibold text-slate-900 whitespace-nowrap">{formatAmount(line.balance)}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {downloadReceiptModal.open && (
        <div className="fixed inset-0 z-[80] bg-slate-900/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-lg border border-cyan-100 bg-white p-5 shadow-xl">
            <p className="text-[11px] font-bold uppercase tracking-wide text-cyan-700">Download Receipt</p>
            <h4 className="mt-1 text-lg font-extrabold text-slate-900">Choose Paper Size</h4>
            <p className="mt-1 text-sm text-slate-600">Receipt file layout will be aligned to selected paper size.</p>

            <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-2">
              {([
                { id: 'thermal-80', label: 'Thermal 80mm' },
                { id: 'dot-matrix', label: 'Dot matrix' },
                { id: 'a4', label: 'A4 / Letter' },
              ] as Array<{ id: ReceiptPaperSize; label: string }>).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setDownloadReceiptModal((prev) => ({ ...prev, paperSize: option.id }))}
                  className={`rounded-lg border px-3 py-2 text-left transition ${
 downloadReceiptModal.paperSize === option.id
 ? 'border-cyan-500 bg-cyan-50 ring-1 ring-cyan-200'
 : 'border-slate-200 bg-white hover:bg-slate-50'
 }`}
                >
                  <p className="text-xs font-bold text-slate-900">{option.label}</p>
                </button>
              ))}
            </div>

            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  if (!downloadReceiptModal.item) return;
                  downloadCollectionReceipt(downloadReceiptModal.item, downloadReceiptModal.paperSize);
                  setDownloadReceiptModal({ open: false, item: null, paperSize: 'thermal-80' });
                }}
                className="flex-1 rounded-lg bg-cyan-600 px-4 py-2.5 text-sm font-bold text-white"
              >
                Download
              </button>
              <button
                type="button"
                onClick={() => setDownloadReceiptModal({ open: false, item: null, paperSize: 'thermal-80' })}
                className="flex-1 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 hover:bg-slate-50"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
