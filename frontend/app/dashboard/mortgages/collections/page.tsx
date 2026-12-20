'use client';

import ModuleTopBar from '@/app/components/ModuleTopBar';
import CompanyNameText from '@/app/components/CompanyNameText';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import Badge from '../_components/Badge';
import ClientMountGate from '@/app/components/ClientMountGate';
import { getApiBaseUrl } from '@/lib/api';
import { SOFTWARE_CREDIT } from '@/lib/softwareCredit';
import { WidgetCloseGate } from '@/lib/useWidgetsFixed';
import {
  AlertTriangle,
  ArrowLeft,
  Banknote,
  Briefcase,
  Building2,
  Car,
  CheckCircle2,
  Eye,
  Gem,
  Home,
  List,
  Printer,
  ReceiptText,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';

const inputClass =
  'w-full rounded-lg border border-slate-200/90 bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm transition placeholder:text-slate-400 focus:border-emerald-400 focus:outline-none focus:ring-2 focus:ring-emerald-200/70';

type ViewMode = 'table' | 'cards';

type MortgageRow = {
  id: number;
  start_date?: string | null;
  due_date?: string | null;
  mortgage_end_date?: string | null;
  loan_end_date?: string | null;
  end_date?: string | null;
  maturity_date?: string | null;
  last_payment_date?: string | null;
  last_paid_date?: string | null;
  last_paid_at?: string | null;
  next_collection_date?: string | null;
  next_payment_date?: string | null;
  refund_frequency?: string | null;
  refund_option?: string | null;
  penalty_scheme?: string | null;
  penalty_scheme_type?: string | null;
  penalty_value_mode?: 'amount' | 'percentage' | string | null;
  penalty_amount_or_rate?: number | string | null;
  penalty_rate?: number | string | null;
  arrears_amount?: number | string | null;
  due_amount?: number | string | null;
  due_interest_amount?: number | string | null;
  created_at?: string | null;
  mortgage_type?: string | null;
  requested_amount?: number | string | null;
  approved_amount?: number | string | null;
  refund_amount?: number | string | null;
  installment_amount?: number | string | null;
  total_paid_amount?: number | string | null;
  installment_frequency?: string | null;
  interest_rate?: number | string | null;
  interest_type?: string | null;
  tenure_months?: number | string | null;
  status?: string | null;
  vehicle_reg_no?: string | null;
  vehicle_no?: string | null;
  engine_no?: string | null;
  engine_number?: string | null;
  chassis_no?: string | null;
  chassis_number?: string | null;
  chessis_no?: string | null;
  deed_no?: string | null;
  land_name?: string | null;
  plot_no?: string | null;
  lot_no?: string | null;
  land_location?: string | null;
  customer?: {
    first_name?: string;
    last_name?: string;
    phone?: string;
    nic_passport?: string;
  } | null;
  asset?: {
    deed_number?: string | null;
    deed_no?: string | null;
    vehicle_reg_no?: string | null;
    vehicle_no?: string | null;
    engine_no?: string | null;
    engine_number?: string | null;
    chassis_no?: string | null;
    chassis_number?: string | null;
    chessis_no?: string | null;
    land_name?: string | null;
    plot_no?: string | null;
    lot_no?: string | null;
    location?: string | null;
    address?: string | null;
    description?: string | null;
  } | null;
};

type MortgageHistoryLine = {
  key: string;
  kind: 'due' | 'payment';
  date: string;
  paid: number | null;
  installment_no: number | null;
  installment_amount: number | null;
  arrears_added: number | null;
  arrears_balance: number;
  balance: number;
  status: 'not_paid' | 'paid_later' | 'covered' | null;
  late_days: number | null;
  unpaid_amount?: number;
  penalty?: number;
  interest?: number;
  principal?: number;
  principal_after?: number | null;
  method?: string | null;
  remarks?: string | null;
};

type MortgageHistoryData = {
  mortgage: {
    id: number;
    customer_code?: string | null;
    customer_name?: string | null;
    mortgage_type?: string | null;
    status?: string | null;
    start_date?: string | null;
    installment_amount?: number;
    installment_frequency?: string | null;
    tenure_months?: number;
  };
  as_of: string;
  grace_days: number;
  contract_total: number;
  installments_total: number;
  installments_due: number;
  total_paid: number;
  balance_now: number;
  arrears_now: number;
  stored_arrears: number;
  penalty_now: number;
  penalty_scheme: {
    configured: boolean;
    stored_scheme?: string | null;
    scheme_type?: string | null;
    label?: string | null;
    value_mode?: string | null;
    amount_or_rate?: number | null;
    penalty_base?: string | null;
  };
  next_due: { date: string; amount: number; installment_no: number } | null;
  schedule_end_date: string | null;
  lines: MortgageHistoryLine[];
};

type AuthUser = {
  id?: number;
  name?: string;
  email?: string;
  designation?: { id?: number; name?: string | null } | null;
  roles?: Array<{ id?: number; name?: string }>;
};

function toNumber(v: unknown): number {
  if (typeof v === 'number') return v;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

function parseDateValue(value: unknown): Date | null {
  if (!value) return null;
  const raw = String(value).trim();
  const dateOnly = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (dateOnly) {
    const [, year, month, day] = dateOnly;
    const parsed = new Date(Number(year), Number(month) - 1, Number(day));
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function formatAmount(v: unknown): string {
  const n = toNumber(v);
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDate(v: unknown): string {
  const date = parseDateValue(v);
  if (!date) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

function resolveLastPayDate(row: MortgageRow): string | null {
  return row.last_payment_date || row.last_paid_date || row.last_paid_at || null;
}

function normalizeRefundFrequencyToken(row: MortgageRow): string {
  const raw = String(row.refund_frequency || row.refund_option || row.installment_frequency || '').trim().toLowerCase();
  if (raw === 'day') return 'daily';
  if (raw === 'week') return 'weekly';
  if (raw === 'month') return 'monthly';
  return raw;
}

function addCollectionInterval(baseDate: Date, frequency: string): Date {
  const next = new Date(baseDate.getTime());
  if (frequency === 'daily') {
    next.setDate(next.getDate() + 1);
    return next;
  }

  if (frequency === 'weekly') {
    next.setDate(next.getDate() + 7);
    return next;
  }

  if (frequency === 'quarterly') {
    next.setMonth(next.getMonth() + 3);
    return next;
  }

  if (frequency === 'yearly') {
    next.setFullYear(next.getFullYear() + 1);
    return next;
  }

  next.setMonth(next.getMonth() + 1);
  return next;
}

function resolveUpcomingCollectionDateValue(row: MortgageRow): string | Date | null {
  const explicitDate = row.next_collection_date || row.next_payment_date;
  if (explicitDate) return explicitDate;

  const baseDate = parseDateValue(resolveLastPayDate(row) || row.start_date);
  if (!baseDate) return row.due_date || null;

  const normalizedFrequency = normalizeRefundFrequencyToken(row);
  if (!normalizedFrequency) return row.due_date || null;

  return addCollectionInterval(baseDate, normalizedFrequency);
}

function resolveNextCollectionDate(row: MortgageRow): string | Date | null {
  return resolveUpcomingCollectionDateValue(row);
}

function resolveMortgageEndDate(row: MortgageRow): string | null {
  return row.mortgage_end_date || row.loan_end_date || row.end_date || row.maturity_date || row.due_date || null;
}

function frequencyLabel(frequency: unknown): string {
  const f = String(frequency || 'monthly').toLowerCase();
  if (f === 'daily') return 'Daily';
  if (f === 'weekly') return 'Weekly';
  if (f === 'monthly') return 'Monthly';
  if (f === 'quarterly') return 'Quarterly';
  if (f === 'yearly') return 'Yearly';
  return 'Monthly';
}

function resolveRefundFrequencyLabel(row: MortgageRow): string {
  const raw = normalizeRefundFrequencyToken(row);
  if (!raw) return '—';

  return frequencyLabel(raw);
}

function resolvePenaltySchemeLabel(row: MortgageRow): string {
  const raw = String(row.penalty_scheme_type || row.penalty_scheme || '').trim();
  if (!raw) return '—';

  const normalized = raw
    .replace(/^rule_\d+$/i, 'Custom Rule')
    .replace(/[_-]+/g, ' ')
    .trim();

  return normalized.replace(/\b\w/g, (char) => char.toUpperCase());
}

function firstNonEmpty(...values: Array<unknown>): string {
  for (const value of values) {
    const normalized = String(value ?? '').trim();
    if (normalized !== '') return normalized;
  }
  return '—';
}

function resolveAssetDetailLines(row: MortgageRow): Array<{ label: string; value: string }> {
  const type = String(row.mortgage_type || '').trim().toLowerCase();

  if (type === 'vehicle') {
    return [
      {
        label: 'Vehicle No',
        value: firstNonEmpty(
          row.asset?.vehicle_reg_no,
          row.asset?.vehicle_no,
          row.vehicle_reg_no,
          row.vehicle_no
        ),
      },
      {
        label: 'Engine No',
        value: firstNonEmpty(
          row.asset?.engine_no,
          row.asset?.engine_number,
          row.engine_no,
          row.engine_number
        ),
      },
      {
        label: 'Chassis No',
        value: firstNonEmpty(
          row.asset?.chassis_no,
          row.asset?.chassis_number,
          row.asset?.chessis_no,
          row.chassis_no,
          row.chassis_number,
          row.chessis_no
        ),
      },
    ];
  }

  if (type === 'land') {
    return [
      {
        label: 'Deed No',
        value: firstNonEmpty(row.asset?.deed_number, row.asset?.deed_no, row.deed_no),
      },
      {
        label: 'Land Name',
        value: firstNonEmpty(row.asset?.land_name, row.land_name),
      },
      {
        label: 'Plot/Lot No',
        value: firstNonEmpty(row.asset?.plot_no, row.asset?.lot_no, row.plot_no, row.lot_no),
      },
      {
        label: 'Land Location',
        value: firstNonEmpty(row.asset?.location, row.asset?.address, row.land_location, row.asset?.description),
      },
    ];
  }

  return [];
}

function daysOverdue(dueDate: string | null | undefined): number | null {
  const due = parseDateValue(dueDate);
  if (!due) return null;
  const today = new Date();
  due.setHours(0, 0, 0, 0);
  today.setHours(0, 0, 0, 0);
  const diff = Math.floor((today.getTime() - due.getTime()) / (1000 * 60 * 60 * 24));
  return diff > 0 ? diff : 0;
}

function mortgageTypeMeta(type: string) {
  const key = String(type || 'other').toLowerCase();
  if (key === 'vehicle') return { icon: Car, color: 'bg-sky-500', label: 'Vehicle' };
  if (key === 'land') return { icon: Building2, color: 'bg-emerald-500', label: 'Land' };
  if (key === 'house') return { icon: Home, color: 'bg-violet-500', label: 'House' };
  if (key === 'gold') return { icon: Gem, color: 'bg-amber-500', label: 'Gold' };
  return { icon: Briefcase, color: 'bg-slate-500', label: 'Other' };
}

function statusTone(status: string): 'success' | 'warning' | 'info' | 'default' {
  const s = status.toLowerCase();
  if (s === 'active' || s === 'released') return 'success';
  if (s === 'arrears') return 'warning';
  if (s === 'approved') return 'info';
  return 'default';
}

function getInstallmentCount(tenureMonths: unknown, frequency: unknown): number {
  const tenure = toNumber(tenureMonths);
  if (!Number.isFinite(tenure) || tenure <= 0) return 0;

  const perYearMap: Record<string, number> = {
    daily: 365,
    weekly: 52,
    monthly: 12,
    quarterly: 4,
    yearly: 1,
  };

  const perYear = perYearMap[String(frequency || 'monthly').toLowerCase()] ?? 12;
  const years = tenure / 12;
  return Math.max(1, Math.round(years * perYear));
}

function describeHistoryPenaltyScheme(data: MortgageHistoryData): string {
  const scheme = data.penalty_scheme;
  if (!scheme?.configured) {
    return scheme?.stored_scheme
      ? `Penalty scheme "${scheme.stored_scheme}" is not active for mortgages, so no penalty is calculated.`
      : 'No penalty scheme is set on this mortgage, so no penalty is calculated.';
  }

  const value = Number(scheme.amount_or_rate ?? 0);
  const type = String(scheme.scheme_type || '');
  const per = type === 'one_time'
    ? 'once per late installment'
    : type.includes('weekly')
      ? 'per late week'
      : type.includes('monthly')
        ? 'per late month (30 days)'
        : 'per late day';
  const baseLabel = scheme.penalty_base === 'arrears_amount'
    ? 'the unpaid arrears'
    : scheme.penalty_base === 'loan_amount'
      ? 'the loan amount'
      : 'the installment';
  const amount = scheme.value_mode === 'amount' ? formatAmount(value) : `${value.toFixed(2)}% of ${baseLabel}`;
  const grace = data.grace_days > 0 ? `, after ${data.grace_days} grace day${data.grace_days === 1 ? '' : 's'}` : '';

  return `Penalty scheme: ${scheme.label || type} – ${amount} ${per}${grace}.`;
}

function formatPenaltyValue(row: MortgageRow): string {
  const mode = String(row.penalty_value_mode || '').toLowerCase();
  const configured = toNumber(row.penalty_amount_or_rate);
  const fallback = toNumber(row.penalty_rate);
  const value = Number.isFinite(configured) ? configured : fallback;

  if (!Number.isFinite(value)) return '—';

  if (mode === 'amount') {
    return formatAmount(value);
  }

  return `${value.toFixed(2)}%`;
}

function totalOutstandingValue(row: MortgageRow): number {
  const refundAmount = refundAmountValue(row);
  const paid = toNumber(row.total_paid_amount);
  const safePaid = Number.isFinite(paid) ? paid : 0;

  if (Number.isFinite(refundAmount)) {
    return Math.max(refundAmount - safePaid, 0);
  }

  const approved = toNumber(row.approved_amount);

  if (Number.isFinite(approved)) {
    return Math.max(approved - safePaid, 0);
  }

  const duePrincipal = toNumber(row.due_amount);
  const dueInterest = toNumber(row.due_interest_amount);
  const arrears = toNumber(row.arrears_amount);

  const principalPart = Number.isFinite(duePrincipal) ? duePrincipal : 0;
  const interestPart = Number.isFinite(dueInterest) ? dueInterest : 0;
  const arrearsPart = Number.isFinite(arrears) ? arrears : 0;

  return Math.max(principalPart + interestPart + arrearsPart, 0);
}

function refundAmountValue(row: MortgageRow): number {
  const explicitRefund = toNumber(row.refund_amount);
  if (Number.isFinite(explicitRefund)) {
    return Math.max(explicitRefund, 0);
  }

  const installment = toNumber(row.installment_amount);
  const count = getInstallmentCount(row.tenure_months, row.installment_frequency);
  if (Number.isFinite(installment) && count > 0) {
    return Math.max(installment * count, 0);
  }

  const approved = toNumber(row.approved_amount);
  if (Number.isFinite(approved)) {
    return Math.max(approved, 0);
  }

  return NaN;
}

export default function MortgageCollectionsPage() {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [actionCenterTotalCount, setActionCenterTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<MortgageRow[]>([]);
  const [query, setQuery] = useState('');
  const [dueFrom, setDueFrom] = useState('');
  const [dueTo, setDueTo] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('table');
  const [filtersOpen, setFiltersOpen] = useState(true);
  const [statusFilter, setStatusFilter] = useState('all');
  const [hiddenWidgetKeys, setHiddenWidgetKeys] = useState<Set<string>>(new Set());
  const [widgetNotice, setWidgetNotice] = useState('');
  const widgetPrefix = 'mortgages_collections_widget_';

  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentRow, setPaymentRow] = useState<MortgageRow | null>(null);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [paymentNote, setPaymentNote] = useState('');
  const [savingPayment, setSavingPayment] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsRow, setDetailsRow] = useState<MortgageRow | null>(null);
  const [billOpen, setBillOpen] = useState(false);
  const [billData, setBillData] = useState<{
    billNo: string;
    paymentId: number;
    mortgageId: number;
    paidDate: string;
    customerName: string;
    amount: number;
    paymentMethod: string;
    remarks?: string;
    interestPaid?: number;
    principalPaid?: number;
    dueAmount?: number;
    dueInterestAmount?: number;
    arrearsAmount?: number;
  } | null>(null);

  const [toast, setToast] = useState<{ kind: 'success' | 'error'; message: string } | null>(null);

  const [historyState, setHistoryState] = useState<{
    open: boolean;
    mortgageId: number | null;
    loading: boolean;
    error: string;
    data: MortgageHistoryData | null;
  }>({ open: false, mortgageId: null, loading: false, error: '', data: null });
  const historyRequestRef = useRef(0);

  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustRow, setAdjustRow] = useState<MortgageRow | null>(null);
  const [adjustMode, setAdjustMode] = useState<'waive' | 'add'>('waive');
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustNote, setAdjustNote] = useState('');
  const [savingAdjust, setSavingAdjust] = useState(false);

  const fetchNotificationPreview = useCallback(async (authToken: string) => {
    try {
      const response = await fetch(`${getApiBaseUrl()}/notifications/preview?limit=4`, {
        headers: {
          Authorization: `Bearer ${authToken}`,
          Accept: 'application/json',
        },
      });

      if (!response.ok) throw new Error('Failed to load notifications preview');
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

  const openToast = (kind: 'success' | 'error', message: string) => {
    setToast({ kind, message });
    setTimeout(() => setToast(null), 2600);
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

  const fetchRows = async (authToken: string) => {
    setLoading(true);
    try {
      const response = await axios.get(`${getApiBaseUrl()}/mortgages`, {
        headers: {
          Authorization: `Bearer ${authToken}`,
          Accept: 'application/json',
        },
        params: { per_page: 1000, with_payment_totals: 1 },
      });

      const data = Array.isArray(response.data?.data)
        ? response.data.data
        : Array.isArray(response.data)
          ? response.data
          : [];

      const allowed = new Set(['approved', 'active', 'arrears', 'released']);
      setRows(data.filter((row: MortgageRow) => allowed.has(String(row.status || '').toLowerCase())));
    } catch {
      setRows([]);
      openToast('error', 'Failed to load collection accounts.');
    } finally {
      setLoading(false);
    }
  };

  async function fetchWidgetPreferences(authToken: string) {
    try {
      const response = await axios.get(`${getApiBaseUrl()}/dashboard/widgets`, {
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
    }
  }

  const saveWidgetPreference = useCallback(async (widgetKey: string, isVisible: boolean) => {
    if (!token) return false;
    try {
      await axios.patch(
        `${getApiBaseUrl()}/dashboard/widgets`,
        { widget_key: widgetKey, is_visible: isVisible },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      return true;
    } catch {
      return false;
    }
  }, [token]);

  const hideWidget = useCallback(async (widgetKey: string) => {
    setWidgetNotice('');
    const previous = new Set(hiddenWidgetKeys);
    const next = new Set(hiddenWidgetKeys);
    next.add(widgetKey);
    setHiddenWidgetKeys(next);
    const ok = await saveWidgetPreference(widgetKey, false);
    if (!ok) {
      setHiddenWidgetKeys(previous);
      setWidgetNotice('Failed to hide widget. Please try again.');
    }
  }, [hiddenWidgetKeys, saveWidgetPreference]);

  useEffect(() => {
    if (!token) return;
    fetchRows(token);
    void fetchWidgetPreferences(token);
  }, [token]);

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((row) => {
      const status = String(row.status || '').toLowerCase();
      if (statusFilter !== 'all' && status !== statusFilter) return false;

      const customerName = `${row.customer?.first_name || ''} ${row.customer?.last_name || ''}`.trim();
      const haystack = [
        row.id,
        row.mortgage_type || '',
        row.status || '',
        customerName,
        row.customer?.phone || '',
        row.customer?.nic_passport || '',
      ]
        .join(' ')
        .toLowerCase();

      const matchesText = !q || haystack.includes(q);

      const due = parseDateValue(row.due_date);
      const fromDate = dueFrom ? parseDateValue(dueFrom) : null;
      const toDate = dueTo ? parseDateValue(dueTo) : null;
      if (fromDate) fromDate.setHours(0, 0, 0, 0);
      if (toDate) toDate.setHours(23, 59, 59, 999);

      const matchesDueFrom = !fromDate || (!!due && due >= fromDate);
      const matchesDueTo = !toDate || (!!due && due <= toDate);

      return matchesText && matchesDueFrom && matchesDueTo;
    });
  }, [rows, query, dueFrom, dueTo, statusFilter]);

  const stats = useMemo(() => {
    let totalArrears = 0;
    let totalDuePrincipal = 0;
    let totalDueInterest = 0;
    let totalPaid = 0;
    let overdueCount = 0;

    filteredRows.forEach((row) => {
      const arrears = toNumber(row.arrears_amount);
      const duePrincipal = toNumber(row.due_amount);
      const dueInterest = toNumber(row.due_interest_amount);
      const paid = toNumber(row.total_paid_amount);
      if (Number.isFinite(arrears)) totalArrears += arrears;
      if (Number.isFinite(duePrincipal)) totalDuePrincipal += duePrincipal;
      if (Number.isFinite(dueInterest)) totalDueInterest += dueInterest;
      if (Number.isFinite(paid)) totalPaid += paid;
      if ((daysOverdue(row.due_date) ?? 0) > 0) overdueCount += 1;
    });

    const installmentBook = filteredRows.reduce((sum, row) => {
      const value = toNumber(row.installment_amount);
      return sum + (Number.isFinite(value) ? value : 0);
    }, 0);

    const arrearsAccounts = filteredRows.filter((row) => String(row.status || '').toLowerCase() === 'arrears').length;

    return {
      total: filteredRows.length,
      arrearsAccounts,
      installmentBook,
      totalArrears,
      totalDuePrincipal,
      totalDueInterest,
      totalPaid,
      overdueCount,
    };
  }, [filteredRows]);

  const statusOptions = useMemo(() => {
    const values = Array.from(new Set(rows.map((r) => String(r.status || '').toLowerCase()).filter(Boolean)));
    return values.sort();
  }, [rows]);

  const openPaymentModal = (row: MortgageRow) => {
    setPaymentRow(row);
    setPaymentAmount(String(toNumber(row.installment_amount) || ''));
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    setPaymentDate(`${yyyy}-${mm}-${dd}`);
    setPaymentMethod('cash');
    setPaymentNote('');
    setPaymentOpen(true);
  };

  const openAdjustModal = (row: MortgageRow) => {
    setAdjustRow(row);
    setAdjustMode('waive');
    setAdjustAmount('');
    setAdjustNote('');
    setAdjustOpen(true);
  };

  const openDetailsModal = async (row: MortgageRow) => {
    setDetailsRow(row);
    setDetailsOpen(true);

    if (!token) return;

    try {
      setDetailsLoading(true);
      const response = await axios.get(`${getApiBaseUrl()}/mortgages/${row.id}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
      });

      const data = response?.data;
      if (data && typeof data === 'object') {
        setDetailsRow((prev) => ({ ...(prev || row), ...data }));
      }
    } catch {
      openToast('error', `Failed to load full details for mortgage #${row.id}.`);
    } finally {
      setDetailsLoading(false);
    }
  };

  const openHistoryModal = async (mortgageId: number) => {
    const requestId = historyRequestRef.current + 1;
    historyRequestRef.current = requestId;
    setHistoryState({ open: true, mortgageId, loading: true, error: '', data: null });
    if (!token) {
      setHistoryState({ open: true, mortgageId, loading: false, error: 'Please sign in again.', data: null });
      return;
    }

    try {
      const response = await axios.get(`${getApiBaseUrl()}/mortgages/${mortgageId}/payment-history`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      if (historyRequestRef.current !== requestId) return;
      const data = (response?.data?.data ?? null) as MortgageHistoryData | null;
      setHistoryState({ open: true, mortgageId, loading: false, error: data ? '' : 'No history data returned.', data });
    } catch (error: unknown) {
      if (historyRequestRef.current !== requestId) return;
      const message = axios.isAxiosError(error)
        ? String((error.response?.data as { message?: string } | undefined)?.message || 'Could not load the payment history.')
        : 'Could not load the payment history.';
      setHistoryState({ open: true, mortgageId, loading: false, error: message, data: null });
    }
  };

  const closeHistoryModal = () => {
    historyRequestRef.current += 1;
    setHistoryState({ open: false, mortgageId: null, loading: false, error: '', data: null });
  };

  const submitPayment = async () => {
    if (!token || !paymentRow) return;

    const amount = toNumber(paymentAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      openToast('error', 'Enter a valid collection amount.');
      return;
    }

    try {
      setSavingPayment(true);
      const response = await axios.post(
        `${getApiBaseUrl()}/mortgages/${paymentRow.id}/payments`,
        {
          mortgage_id: paymentRow.id,
          branch_id: null,
          user_id: null,
          schedule_id: null,
          paid_date: paymentDate,
          amount,
          payment_method: paymentMethod,
          remarks: paymentNote.trim() || undefined,
          collected_by: null,
        },
        {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
          },
        }
      );

      const resData = response?.data || {};
      const today = new Date();
      const yyyy = today.getFullYear();
      const mm = String(today.getMonth() + 1).padStart(2, '0');
      const dd = String(today.getDate()).padStart(2, '0');

      const customerName = `${paymentRow.customer?.first_name || ''} ${paymentRow.customer?.last_name || ''}`.trim() || 'N/A';
      const paymentId = Number(resData.id || 0);
      const billNo = `BILL-MTG-${paymentRow.id}-${paymentId || `${yyyy}${mm}${dd}`}`;

      setBillData({
        billNo,
        paymentId,
        mortgageId: paymentRow.id,
        paidDate: paymentDate,
        customerName,
        amount,
        paymentMethod,
        remarks: paymentNote.trim() || undefined,
        interestPaid: Number(resData.interest_paid || 0),
        principalPaid: Number(resData.principal_paid || 0),
        dueAmount: Number(resData.due_amount || 0),
        dueInterestAmount: Number(resData.due_interest_amount || 0),
        arrearsAmount: Number(resData.arrears_amount || 0),
      });

      setRows((prev) =>
        prev
          .map((r) => {
            if (r.id !== paymentRow.id) return r;
            return {
              ...r,
              due_amount: Number(resData.due_amount ?? r.due_amount ?? 0),
              due_interest_amount: Number(resData.due_interest_amount ?? r.due_interest_amount ?? 0),
              arrears_amount: Number(resData.arrears_amount ?? r.arrears_amount ?? 0),
              due_date: (resData.due_date ?? r.due_date ?? null) as string | null,
              status: String(resData.mortgage_status || r.status || 'active'),
            };
          })
          .filter((r) => {
            const allowed = new Set(['approved', 'active', 'arrears', 'released']);
            return allowed.has(String(r.status || '').toLowerCase());
          })
      );

      await fetchRows(token);

      setPaymentOpen(false);
      setBillOpen(true);
      openToast('success', `Collection recorded for mortgage #${paymentRow.id}.`);
    } catch {
      openToast('error', 'Failed to record collection.');
    } finally {
      setSavingPayment(false);
    }
  };

  const submitAdjust = async () => {
    if (!token || !adjustRow) return;
    const value = toNumber(adjustAmount);
    if (!Number.isFinite(value) || value <= 0) {
      openToast('error', 'Enter a valid adjustment amount.');
      return;
    }
    try {
      setSavingAdjust(true);
      const response = await axios.post(
        `${getApiBaseUrl()}/mortgages/${adjustRow.id}/interest-adjustments`,
        {
          mode: adjustMode,
          amount: value,
          note: adjustNote.trim() || undefined,
        },
        {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
          },
        }
      );

      const data = response?.data || {};

      setRows((prev) =>
        prev.map((r) => {
          if (r.id !== adjustRow.id) return r;
          return {
            ...r,
            due_interest_amount: Number(data.due_interest_amount ?? r.due_interest_amount ?? 0),
            arrears_amount: Number(data.arrears_amount ?? r.arrears_amount ?? 0),
            status: String(data.status || r.status || 'active'),
          };
        })
      );

      openToast('success', 'Interest adjusted successfully.');
      setAdjustOpen(false);
    } catch {
      openToast('error', 'Failed to adjust interest.');
    } finally {
      setSavingAdjust(false);
    }
  };

  const printBill = () => {
    if (!billData) return;

    const content = `
      <html>
        <head>
          <title>Mortgage Bill ${billData.billNo}</title>
          <style>
            body { font-family: Arial, sans-serif; padding: 24px; color: #0f172a; }
            h1 { margin: 0 0 8px; }
            .meta { margin-bottom: 18px; color: #475569; }
            table { width: 100%; border-collapse: collapse; margin-top: 12px; }
            th, td { border: 1px solid #cbd5e1; padding: 10px; text-align: left; }
            th { background: #f1f5f9; }
          </style>
        </head>
        <body>
          <h1>Mortgage Collection Bill</h1>
          <div class="meta">
            <div>Bill No: ${billData.billNo}</div>
            <div>Payment ID: ${billData.paymentId || '—'}</div>
            <div>Date: ${formatDate(billData.paidDate)}</div>
            <div>Mortgage ID: #${billData.mortgageId}</div>
            <div>Customer: ${billData.customerName}</div>
          </div>
          <table>
            <tr><th>Description</th><th>Amount</th></tr>
            <tr><td>Collected Amount</td><td>${formatAmount(billData.amount)}</td></tr>
            <tr><td>Interest Paid (Profit)</td><td>${formatAmount(billData.interestPaid ?? 0)}</td></tr>
            <tr><td>Principal Paid</td><td>${formatAmount(billData.principalPaid ?? 0)}</td></tr>
            <tr><td>Remaining Due Principal</td><td>${formatAmount(billData.dueAmount ?? 0)}</td></tr>
            <tr><td>Next Due Interest</td><td>${formatAmount(billData.dueInterestAmount ?? 0)}</td></tr>
            <tr><td>Arrears</td><td>${formatAmount(billData.arrearsAmount ?? 0)}</td></tr>
            <tr><td>Payment Method</td><td>${billData.paymentMethod}</td></tr>
            <tr><td>Remarks</td><td>${billData.remarks || '—'}</td></tr>
          </table>
          <p style="text-align:center; font-size:11px; color:#64748b; margin-top:16px;">${SOFTWARE_CREDIT}</p>
        </body>
      </html>
    `;

    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) return;
    win.document.write(content);
    win.document.close();
    win.focus();
    win.print();
  };

  const clearFilters = () => {
    setQuery('');
    setDueFrom('');
    setDueTo('');
    setStatusFilter('all');
  };

  const renderRowActions = (row: MortgageRow, compact = false) => (
    <div className={`flex ${compact ? 'flex-col gap-2' : 'flex-wrap gap-2'}`}>
      <button
        type="button"
        onClick={() => openDetailsModal(row)}
        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-100"
      >
        <Eye className="h-3.5 w-3.5" />
        Details
      </button>
      <button
        type="button"
        onClick={() => openPaymentModal(row)}
        className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-600"
      >
        <Banknote className="h-3.5 w-3.5" />
        Collect
      </button>
      <button
        type="button"
        onClick={() => void openHistoryModal(row.id)}
        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 transition hover:bg-indigo-100"
      >
        <ReceiptText className="h-3.5 w-3.5" />
        History
      </button>
      <button
        type="button"
        onClick={() => openAdjustModal(row)}
        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 transition hover:bg-amber-100"
      >
        <SlidersHorizontal className="h-3.5 w-3.5" />
        Adjust
      </button>
    </div>
  );

  const tableColumns: Array<{
    key: string;
    label: string;
    thClassName?: string;
    tdClassName?: string;
    render: (row: MortgageRow, index: number) => any;
  }> = [
    {
      key: 'account',
      label: 'Account',
      thClassName: 'sticky left-0 z-10 bg-slate-50',
      tdClassName: 'sticky left-0 z-10 bg-inherit',
      render: (row) => {
        const typeMeta = mortgageTypeMeta(String(row.mortgage_type || 'other'));
        const TypeIcon = typeMeta.icon;
        return (
          <div className="flex items-center gap-2">
            <div className={`flex h-9 w-9 items-center justify-center rounded-lg r ${typeMeta.color} text-white`}>
              <TypeIcon className="h-4 w-4" />
            </div>
            <div>
              <p className="text-sm font-bold text-slate-900">#{row.id}</p>
              <p className="text-xs capitalize text-slate-500">{typeMeta.label}</p>
            </div>
          </div>
        );
      },
    },
    {
      key: 'customer',
      label: 'Customer',
      render: (row) => {
        const customerName = `${row.customer?.first_name || ''} ${row.customer?.last_name || ''}`.trim() || '—';
        return (
          <div className="text-sm">
            <p className="font-semibold text-slate-900">{customerName}</p>
            <p className="text-xs text-slate-500">{row.customer?.phone || '—'}</p>
          </div>
        );
      },
    },
    {
      key: 'mortgage_amount',
      label: 'Mortgage Amount',
      tdClassName: 'text-sm font-bold text-sky-700',
      render: (row) => {
        const approved = toNumber(row.approved_amount);
        const requested = toNumber(row.requested_amount);
        const primaryAmount = Number.isFinite(approved) ? approved : requested;

        return (
          <div>
            <p>{formatAmount(primaryAmount)}</p>
            {Number.isFinite(requested) && Number.isFinite(approved) && requested !== approved ? (
              <p className="text-xs font-medium text-slate-500">Requested: {formatAmount(requested)}</p>
            ) : null}
          </div>
        );
      },
    },
    {
      key: 'installment',
      label: 'Installment',
      tdClassName: 'text-sm font-bold text-emerald-700',
      render: (row) => (
        <>
          {formatAmount(row.installment_amount)}
          <div className="text-xs font-medium text-slate-500">{frequencyLabel(row.installment_frequency)}</div>
        </>
      ),
    },
    {
      key: 'refund_amount',
      label: 'Refund Amount',
      tdClassName: 'text-sm font-bold text-cyan-700',
      render: (row) => formatAmount(refundAmountValue(row)),
    },
    { key: 'paid_amount', label: 'Paid Amount', tdClassName: 'text-sm font-bold text-violet-800', render: (row) => formatAmount(row.total_paid_amount ?? 0) },
    {
      key: 'total_outstanding',
      label: 'Total Outstanding',
      tdClassName: 'text-sm font-bold text-rose-700',
      render: (row) => formatAmount(totalOutstandingValue(row)),
    },
    {
      key: 'penalty',
      label: 'Penalty',
      tdClassName: 'text-sm font-bold text-amber-800',
      render: (row) => formatPenaltyValue(row),
    },
    {
      key: 'start_date',
      label: 'Start Date',
      tdClassName: 'text-sm font-semibold text-slate-900',
      render: (row) => formatDate(row.start_date),
    },
    {
      key: 'due_date',
      label: 'Due Date',
      render: (row) => {
        const overdueDays = daysOverdue(row.due_date);
        return (
          <div className="text-sm">
            <p className="font-semibold text-slate-900">{formatDate(row.due_date)}</p>
            {(overdueDays ?? 0) > 0 ? (
              <p className="text-xs font-semibold text-rose-600">{overdueDays}d overdue</p>
            ) : (
              <p className="text-xs text-emerald-600">On schedule</p>
            )}
          </div>
        );
      },
    },
    { key: 'arrears', label: 'Arrears', tdClassName: 'text-sm font-bold text-rose-700', render: (row) => formatAmount(row.arrears_amount ?? 0) },
    { key: 'status', label: 'Status', render: (row) => <Badge label={String(row.status || '—')} variant={statusTone(String(row.status || ''))} /> },
    { key: 'actions', label: 'Actions', render: (row) => renderRowActions(row) },
  ];
  const visibleTableColumns = tableColumns.filter((column) => !hiddenWidgetKeys.has(`${widgetPrefix}table_column_${column.key}`));

  const showHeroWidget = !hiddenWidgetKeys.has(`${widgetPrefix}hero`);
  const showFiltersWidget = !hiddenWidgetKeys.has(`${widgetPrefix}filters`);
  const showListWidget = !hiddenWidgetKeys.has(`${widgetPrefix}list`);
  const showAnyWidget =
    showHeroWidget ||
    showFiltersWidget ||
    showListWidget;

  const pageFallback = (
    <div className="flex min-h-screen items-center justify-center bg-slate-50">
      <div className="flex flex-col items-center gap-4">
        <div className="h-14 w-14 animate-spin rounded-full border-2 border-emerald-400/30 border-t-emerald-400" />
        <p className="text-sm font-medium text-emerald-100/80">Loading collections desk...</p>
      </div>
    </div>
  );

  if (!token) {
    return <ClientMountGate fallback={pageFallback}>{pageFallback}</ClientMountGate>;
  }

  return (
    <ClientMountGate fallback={pageFallback}>
      <div className="relative min-h-screen overflow-hidden bg-slate-50">

        <div className="relative z-10 mx-auto max-w-none space-y-6 px-4 py-6 sm:px-6 lg:px-8">
          <ModuleTopBar
            title="Mortgage collections"
            onBack={() => router.push('/dashboard/mortgages')}
            backLabel="Back to Mortgages"
            actionCenterCount={actionCenterTotalCount}
            displayName={displayName}
            roleName={roleName}
            onLogout={handleLogout}
            inset
          />

          {widgetNotice ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-sm text-rose-700">
              {widgetNotice}
            </div>
          ) : null}

          {!showAnyWidget ? (
            <div className="rounded-lg border border-dashed border-slate-300 bg-white p-5 text-sm text-slate-600">
              All widgets are hidden. Use Restore Hidden Widgets from the dashboard to bring them back.
            </div>
          ) : null}

          {/* Hero */}
          {showHeroWidget ? (
          <section className="relative overflow-hidden rounded-lg border border-slate-200 bg-white text-slate-900 shadow-sm">
            <div className="relative p-6 md:p-8">
              <WidgetCloseGate>
                <button
                  type="button"
                  onClick={() => void hideWidget(`${widgetPrefix}hero`)}
                  className="absolute right-4 top-4 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600"
                  aria-label="Hide collections hero widget"
                >
                  ×
                </button>
              </WidgetCloseGate>
              <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
                <div className="max-w-2xl">
                  <span className="inline-flex items-center gap-2 text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    Collection Desk
                  </span>
                  <h1 className="mt-4 text-xl font-semibold">Mortgage Collection Command</h1>
                  <p className="mt-2 text-sm leading-relaxed text-slate-500 md:text-base">
                    Post collections, monitor arrears exposure, adjust interest, and print bills — all from one premium workspace.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2 text-xs text-slate-500">
                    <span className="rounded-lg bg-white px-2.5 py-1">Mortgages</span>
                    <span className="text-slate-500">/</span>
                    <span className="rounded-lg bg-slate-50 px-2.5 py-1 font-semibold text-slate-900">Collections</span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => router.push('/dashboard/mortgages')}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 transition hover:bg-slate-50"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Mortgages Hub
                  </button>
                  <button
                    type="button"
                    onClick={() => token && fetchRows(token)}
                    disabled={loading}
                    className="inline-flex items-center gap-2 rounded-lg bg-emerald-400 px-4 py-2.5 text-sm font-bold text-slate-950 shadow-sm transition hover:opacity-90 disabled:opacity-60"
                  >
                    <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                    Refresh
                  </button>
                </div>
              </div>
            </div>
          </section>
          ) : null}

          {/* Filters */}
          {showFiltersWidget ? (
          <section className="relative overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
            <WidgetCloseGate>
              <button
                type="button"
                onClick={() => void hideWidget(`${widgetPrefix}filters`)}
                className="absolute right-3 top-3 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600"
                aria-label="Hide collections filters widget"
              >
                ×
              </button>
            </WidgetCloseGate>
            <button
              type="button"
              onClick={() => setFiltersOpen((v) => !v)}
              className="flex w-full items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 text-left transition hover:bg-slate-50/80"
            >
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-emerald-700">Search & Filters</p>
                <p className="mt-1 text-sm text-slate-600">Find accounts by customer, status, or due date window.</p>
              </div>
              <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">{filtersOpen ? 'Hide' : 'Show'}</span>
            </button>

            {filtersOpen && (
              <div className="space-y-4 p-5">
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  <div className="relative lg:col-span-5">
                    <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                    <input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      className={`${inputClass} pl-9`}
                      placeholder="Search id, customer, NIC, phone..."
                    />
                  </div>
                  <div className="lg:col-span-2">
                    <label className="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-500">Status</label>
                    <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={inputClass}>
                      <option value="all">All Status</option>
                      {statusOptions.map((status) => (
                        <option key={status} value={status}>
                          {status}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="lg:col-span-2">
                    <label className="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-500">Due From</label>
                    <input type="date" value={dueFrom} onChange={(e) => setDueFrom(e.target.value)} className={inputClass} />
                  </div>
                  <div className="lg:col-span-2">
                    <label className="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-500">Due To</label>
                    <input type="date" value={dueTo} onChange={(e) => setDueTo(e.target.value)} className={inputClass} />
                  </div>
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  <button type="button" onClick={clearFilters} className="rounded-lg border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                    Clear
                  </button>
                </div>
              </div>
            )}
          </section>
          ) : null}

          {/* List */}
          {showListWidget ? (
          <section className="relative overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
            <WidgetCloseGate>
              <button
                type="button"
                onClick={() => void hideWidget(`${widgetPrefix}list`)}
                className="absolute right-3 top-3 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600"
                aria-label="Hide collections list widget"
              >
                ×
              </button>
            </WidgetCloseGate>
            <div className="flex flex-col gap-4 border-b border-slate-100 px-5 py-4 md:flex-row md:items-center md:justify-between">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Collection-Eligible Accounts</h2>
                <p className="text-sm text-slate-500">
                  {filteredRows.length} visible • Total arrears {formatAmount(stats.totalArrears)}
                </p>
              </div>
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 shadow-sm"
                >
                  <List className="h-3.5 w-3.5" />
                  Table
                </button>
              </div>
            </div>

            {loading ? (
              <div className="flex flex-col items-center justify-center gap-3 py-20">
                <div className="h-10 w-10 animate-spin rounded-full border-2 border-emerald-200 border-t-emerald-600" />
                <p className="text-sm font-medium text-slate-500">Loading accounts...</p>
              </div>
            ) : filteredRows.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
                <div className="flex h-16 w-16 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                  <Banknote className="h-8 w-8" />
                </div>
                <h3 className="mt-4 text-lg font-bold text-slate-900">No accounts match your filters</h3>
                <p className="mt-1 max-w-md text-sm text-slate-500">Clear filters or refresh to load the latest collection-eligible mortgages.</p>
                <button type="button" onClick={clearFilters} className="mt-5 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm">
                  Clear Filters
                </button>
              </div>
            ) : viewMode === 'cards' ? (
              <div className="grid grid-cols-1 gap-4 p-5 lg:grid-cols-2">
                {filteredRows.map((row) => {
                  const overdueDays = daysOverdue(row.due_date);
                  const typeMeta = mortgageTypeMeta(String(row.mortgage_type || 'other'));
                  const TypeIcon = typeMeta.icon;
                  const customerName = `${row.customer?.first_name || ''} ${row.customer?.last_name || ''}`.trim() || '—';
                  const isOverdue = (overdueDays ?? 0) > 0;
                  const isArrears = String(row.status || '').toLowerCase() === 'arrears' || toNumber(row.arrears_amount) > 0;

                  return (
                    <article
                      key={row.id}
                      className={`group relative overflow-hidden rounded-lg border p-5 shadow-sm transition hover:-translate-y-0.5 ${
 isArrears
 ? 'border-rose-200/90 bg-rose-50/50'
 : 'border-slate-200/90 bg-white'
 }`}
                    >
                      <div className={`absolute inset-x-0 top-0 h-1 ${typeMeta.color}`} />
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3">
                          <div className={`flex h-12 w-12 items-center justify-center rounded-lg r ${typeMeta.color} text-white shadow-sm`}>
                            <TypeIcon className="h-5 w-5" />
                          </div>
                          <div>
                            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                              #{row.id} • {typeMeta.label}
                            </p>
                            <h3 className="mt-1 text-lg font-extrabold text-slate-900">{customerName}</h3>
                            <p className="text-sm text-slate-500">
                              {row.customer?.phone || '—'} • {row.customer?.nic_passport || '—'}
                            </p>
                          </div>
                        </div>
                        <Badge label={String(row.status || '—')} variant={statusTone(String(row.status || ''))} />
                      </div>

                      <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                        <div className="rounded-lg border border-emerald-100 bg-emerald-50/50 p-3">
                          <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-800">Installment</p>
                          <p className="mt-1 font-bold text-emerald-700">{formatAmount(row.installment_amount)}</p>
                          <p className="text-xs text-slate-500">{frequencyLabel(row.installment_frequency)}</p>
                        </div>
                        <div className="rounded-lg border border-slate-100 bg-white p-3">
                          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Due Date</p>
                          <p className="mt-1 font-bold text-slate-900">{formatDate(row.due_date)}</p>
                          <p className={`mt-0.5 text-xs font-semibold ${isOverdue ? 'text-rose-600' : 'text-emerald-600'}`}>
                            {isOverdue ? `${overdueDays}d overdue` : 'On schedule'}
                          </p>
                        </div>
                        <div className="rounded-lg border border-rose-100 bg-rose-50/40 p-3">
                          <p className="text-[11px] font-bold uppercase tracking-wide text-rose-700">Arrears</p>
                          <p className="mt-1 font-bold text-rose-700">{formatAmount(row.arrears_amount ?? 0)}</p>
                        </div>
                        <div className="rounded-lg border border-amber-100 bg-amber-50/40 p-3">
                          <p className="text-[11px] font-bold uppercase tracking-wide text-amber-800">Due Interest</p>
                          <p className="mt-1 font-bold text-amber-800">{formatAmount(row.due_interest_amount ?? 0)}</p>
                        </div>
                        <div className="col-span-2 rounded-lg border border-violet-100 bg-violet-50/40 p-3">
                          <p className="text-[11px] font-bold uppercase tracking-wide text-violet-800">Paid Amount</p>
                          <p className="mt-1 font-bold text-violet-800">{formatAmount(row.total_paid_amount ?? 0)}</p>
                        </div>
                      </div>

                      <div className="mt-3 rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2 text-xs text-slate-600">
                        Start: <span className="font-bold text-slate-900">{formatDate(row.start_date)}</span>
                        {' • '}
                        Principal due: <span className="font-bold text-slate-900">{formatAmount(row.due_amount ?? 0)}</span>
                        {' • '}
                        Paid: <span className="font-bold text-violet-800">{formatAmount(row.total_paid_amount ?? 0)}</span>
                        {' • '}
                        Approved: <span className="font-bold">{formatAmount(row.approved_amount)}</span>
                      </div>

                      <div className="mt-4 border-t border-slate-100 pt-4">{renderRowActions(row, true)}</div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="overflow-x-auto">
                {visibleTableColumns.length > 0 ? (
                  <table className="min-w-[1320px] w-full">
                    <thead>
                      <tr className="bg-slate-50 text-left text-[11px] font-bold uppercase tracking-[0.14em] text-slate-600">
                        {visibleTableColumns.map((column) => (
                          <th key={column.key} className={`${column.thClassName || ''} px-4 py-3`}>
                            <div className="flex items-center justify-between gap-2">
                              <span>{column.label}</span>
                              <WidgetCloseGate>
                                <button
                                  type="button"
                                  onClick={() => void hideWidget(`${widgetPrefix}table_column_${column.key}`)}
                                  className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-emerald-200/80 bg-white text-[10px] font-bold text-slate-700 hover:bg-rose-50 hover:text-rose-700"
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
                    <tbody className="divide-y divide-slate-100">
                      {filteredRows.map((row, index) => (
                        <tr
                          key={row.id}
                          className={`transition hover:bg-emerald-50/40 ${index % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}`}
                        >
                          {visibleTableColumns.map((column) => (
                            <td key={column.key} className={`${column.tdClassName || ''} px-4 py-3`}>
                              {column.render(row, index)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <div className="py-8 text-center text-sm text-slate-600">
                    All collections table columns are hidden.
                  </div>
                )}
              </div>
            )}
          </section>
          ) : null}
        </div>

        {/* Details modal */}
        {detailsOpen && detailsRow && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 px-4">
            <div className="max-h-[90vh] w-full max-w-4xl overflow-hidden rounded-lg border border-emerald-100 bg-white shadow-xl">
              <div className="flex items-start justify-between gap-3 border-b border-emerald-100 bg-emerald-50 px-6 py-4">
                <div>
                  <h3 className="text-xl font-black text-slate-900">Mortgage #{detailsRow.id}</h3>
                  <p className="text-sm text-slate-600">Full account snapshot for collection decisions.</p>
                </div>
                <button type="button" onClick={() => setDetailsOpen(false)} className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="max-h-[calc(90vh-80px)] space-y-5 overflow-y-auto p-6">
                {detailsLoading && <p className="text-sm font-medium text-emerald-700">Loading full details...</p>}
                <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                  {[
                    { label: 'Status', value: detailsRow.status || '—', tone: 'text-slate-900' },
                    { label: 'Due Date', value: formatDate(resolveUpcomingCollectionDateValue(detailsRow)), tone: 'text-slate-900' },
                    { label: 'Mortgage End Date', value: formatDate(resolveMortgageEndDate(detailsRow)), tone: 'text-slate-900' },
                    { label: 'Last Pay Date', value: formatDate(resolveLastPayDate(detailsRow)), tone: 'text-slate-900' },
                    { label: 'Next Collection Date', value: formatDate(resolveNextCollectionDate(detailsRow)), tone: 'text-emerald-700' },
                    { label: 'Refund Frequency', value: resolveRefundFrequencyLabel(detailsRow), tone: 'text-slate-900' },
                    { label: 'Arrears', value: formatAmount(detailsRow.arrears_amount ?? 0), tone: 'text-rose-700' },
                    { label: 'Refundable Amount', value: formatAmount(refundAmountValue(detailsRow)), tone: 'text-cyan-700' },
                    { label: 'Paid Amount', value: formatAmount(detailsRow.total_paid_amount ?? 0), tone: 'text-violet-800' },
                    { label: 'Installment', value: formatAmount(detailsRow.installment_amount), tone: 'text-emerald-700' },
                    {
                      label: 'Penalty Scheme',
                      value: resolvePenaltySchemeLabel(detailsRow),
                      tone: 'text-slate-900',
                      subValue: `Penalty: ${formatPenaltyValue(detailsRow)}`,
                    },
                  ].map((item) => (
                    <div key={item.label} className="rounded-lg border border-slate-100 bg-slate-50/80 p-3">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{item.label}</p>
                      <p className={`mt-1 text-sm font-bold capitalize ${item.tone}`}>{item.value}</p>
                      {item.subValue ? <p className="mt-1 text-xs font-semibold text-amber-700">{item.subValue}</p> : null}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="rounded-lg border border-emerald-100 bg-emerald-50/40 p-4 space-y-2">
                    <p className="text-xs font-bold uppercase tracking-wide text-emerald-800">Customer</p>
                    <p className="text-sm font-semibold text-slate-900">
                      {(detailsRow.customer?.first_name || detailsRow.customer?.last_name)
                        ? `${detailsRow.customer?.first_name ?? ''} ${detailsRow.customer?.last_name ?? ''}`.trim()
                        : '—'}
                    </p>
                    <p className="text-sm text-slate-600">Phone: {detailsRow.customer?.phone || '—'}</p>
                    <p className="text-sm text-slate-600">NIC: {detailsRow.customer?.nic_passport || '—'}</p>
                  </div>
                  <div className="rounded-lg border border-slate-100 bg-slate-50/60 p-4 space-y-2">
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-600">Loan Terms</p>
                    <p className="text-sm text-slate-700 capitalize">Type: {detailsRow.mortgage_type || '—'}</p>
                    <p className="text-sm text-slate-700">Approved: {formatAmount(detailsRow.approved_amount)}</p>
                    <p className="text-sm text-slate-700">Start Date: {formatDate(detailsRow.start_date)}</p>
                    <p className="text-sm text-slate-700">
                      Interest: {Number.isFinite(toNumber(detailsRow.interest_rate)) ? `${toNumber(detailsRow.interest_rate).toFixed(2)}%` : '—'} ({detailsRow.interest_type || '—'})
                    </p>
                    <p className="text-sm text-slate-700">Tenure: {detailsRow.tenure_months || '—'} months</p>
                    {resolveAssetDetailLines(detailsRow).length > 0 ? (
                      <div className="mt-2 space-y-1.5 border-t border-slate-200 pt-2">
                        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Asset Details</p>
                        {resolveAssetDetailLines(detailsRow).map((item) => (
                          <p key={item.label} className="text-sm text-slate-700">
                            {item.label}: {item.value}
                          </p>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>
                <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
                  <button type="button" onClick={() => { setDetailsOpen(false); openPaymentModal(detailsRow); }} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white">
                    Collect Now
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Payment modal */}
        {paymentOpen && paymentRow && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 px-4">
            <div className="w-full max-w-lg overflow-hidden rounded-lg border border-emerald-100 bg-white shadow-xl">
              <div className="border-b border-emerald-100 bg-emerald-50 px-6 py-4">
                <h3 className="text-xl font-black text-slate-900">Record Collection</h3>
                <p className="mt-1 text-sm text-slate-600">
                  Mortgage #{paymentRow.id} • Suggested {formatAmount(paymentRow.installment_amount)}
                </p>
              </div>
              <div className="space-y-4 p-6">
                <div>
                  <label className="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-500">Amount</label>
                  <input value={paymentAmount} onChange={(e) => setPaymentAmount(e.target.value)} placeholder="e.g. 25000" className={inputClass} />
                </div>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <label className="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-500">Date</label>
                    <input type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} className={inputClass} />
                  </div>
                  <div>
                    <label className="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-500">Method</label>
                    <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className={inputClass}>
                      <option value="cash">Cash</option>
                      <option value="bank">Bank Transfer</option>
                      <option value="transfer">Transfer</option>
                      <option value="card">Card</option>
                      <option value="cheque">Cheque</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-500">Note</label>
                  <textarea value={paymentNote} onChange={(e) => setPaymentNote(e.target.value)} rows={3} placeholder="Optional collection note" className={inputClass} />
                </div>
              </div>
              <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-6 py-4">
                <button type="button" onClick={() => setPaymentOpen(false)} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700">
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={submitPayment}
                  disabled={savingPayment}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm disabled:opacity-60"
                >
                  {savingPayment ? 'Saving...' : 'Record Collection'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Adjust modal */}
        {adjustOpen && adjustRow && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 px-4">
            <div className="w-full max-w-lg overflow-hidden rounded-lg border border-amber-100 bg-white shadow-xl">
              <div className="border-b border-amber-100 bg-amber-50 px-6 py-4">
                <h3 className="text-xl font-black text-slate-900">Interest Adjustment</h3>
                <p className="mt-1 text-sm text-slate-600">Mortgage #{adjustRow.id}</p>
              </div>
              <div className="space-y-4 p-6">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <label className="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-500">Action</label>
                    <select value={adjustMode} onChange={(e) => setAdjustMode(e.target.value as 'waive' | 'add')} className={inputClass}>
                      <option value="waive">Waive / Cutoff Interest</option>
                      <option value="add">Add Special Interest</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-500">Amount</label>
                    <input value={adjustAmount} onChange={(e) => setAdjustAmount(e.target.value)} placeholder="e.g. 1000" className={inputClass} />
                  </div>
                </div>
                <div>
                  <label className="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-500">Note</label>
                  <textarea value={adjustNote} onChange={(e) => setAdjustNote(e.target.value)} rows={3} placeholder="Reason for adjustment" className={inputClass} />
                </div>
              </div>
              <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-6 py-4">
                <button type="button" onClick={() => setAdjustOpen(false)} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700">
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={savingAdjust}
                  onClick={submitAdjust}
                  className="rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
                >
                  {savingAdjust ? 'Saving...' : 'Apply Adjustment'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Payment History modal (contract dates, read-only) */}
        {historyState.open && (
          <div
            className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/55 px-4 py-6"
            onClick={closeHistoryModal}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="mortgage-history-title"
              className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-cyan-100 bg-white shadow-xl"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3 border-b border-cyan-100 bg-cyan-50 px-5 py-4">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-cyan-700">Payment History</p>
                  <h3 id="mortgage-history-title" className="mt-1 text-lg font-extrabold text-slate-900">
                    Mortgage #{historyState.mortgageId}
                    {historyState.data?.mortgage.customer_name ? ` · ${historyState.data.mortgage.customer_name}` : ''}
                  </h3>
                  {historyState.data && (
                    <p className="mt-1 text-xs text-slate-600">
                      {historyState.data.mortgage.mortgage_type || '-'}
                      {historyState.data.mortgage.customer_code ? ` · ${historyState.data.mortgage.customer_code}` : ''}
                      {historyState.data.mortgage.status ? ` · ${historyState.data.mortgage.status}` : ''}
                      {historyState.data.mortgage.start_date ? ` · Start ${formatDate(historyState.data.mortgage.start_date)}` : ''}
                      {` · ${historyState.data.installments_due} of ${historyState.data.installments_total} installments due`}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={closeHistoryModal}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-cyan-200 bg-white text-cyan-700 hover:bg-cyan-50"
                  aria-label="Close payment history"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5">
                {historyState.loading ? (
                  <div className="space-y-2" aria-busy="true">
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {[0, 1, 2, 3].map((i) => (
                        <div key={i} className="h-12 animate-pulse rounded-lg bg-slate-100" />
                      ))}
                    </div>
                    {[0, 1, 2, 3, 4].map((i) => (
                      <div key={i} className="h-8 animate-pulse rounded bg-slate-100" />
                    ))}
                  </div>
                ) : historyState.error ? (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                    <p>{historyState.error}</p>
                    <button
                      type="button"
                      onClick={() => historyState.mortgageId && void openHistoryModal(historyState.mortgageId)}
                      className="mt-2 rounded-md border border-rose-300 bg-white px-3 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                    >
                      Try again
                    </button>
                  </div>
                ) : historyState.data ? (
                  <>
                    <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
                      <div className="rounded-lg border border-cyan-100 bg-cyan-50/40 px-3 py-2">
                        <p className="text-[11px] font-semibold text-slate-500">Contract total</p>
                        <p className="text-sm font-bold text-slate-900">{formatAmount(historyState.data.contract_total)}</p>
                      </div>
                      <div className="rounded-lg border border-emerald-100 bg-emerald-50/40 px-3 py-2">
                        <p className="text-[11px] font-semibold text-slate-500">Total paid</p>
                        <p className="text-sm font-bold text-emerald-700">{formatAmount(historyState.data.total_paid)}</p>
                      </div>
                      <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                        <p className="text-[11px] font-semibold text-slate-500">Loan balance now</p>
                        <p className="text-sm font-bold text-slate-900">{formatAmount(historyState.data.balance_now)}</p>
                      </div>
                      <div className="rounded-lg border border-rose-100 bg-rose-50/40 px-3 py-2">
                        <p className="text-[11px] font-semibold text-slate-500">Arrears now</p>
                        <p className={`text-sm font-bold ${historyState.data.arrears_now > 0.009 ? 'text-rose-700' : 'text-slate-900'}`}>
                          {formatAmount(historyState.data.arrears_now)}
                        </p>
                      </div>
                      <div className="rounded-lg border border-amber-100 bg-amber-50/40 px-3 py-2">
                        <p className="text-[11px] font-semibold text-slate-500">Penalty now</p>
                        <p className={`text-sm font-bold ${historyState.data.penalty_now > 0.009 ? 'text-amber-800' : 'text-slate-900'}`}>
                          {formatAmount(historyState.data.penalty_now)}
                        </p>
                      </div>
                    </div>

                    <p className="mb-2 text-xs text-slate-600">
                      {describeHistoryPenaltyScheme(historyState.data)}
                      {historyState.data.penalty_scheme?.configured ? ' Penalty is shown only – mortgage payments do not collect penalty.' : ''}
                    </p>

                    {historyState.data.next_due && (
                      <p className="mb-3 text-xs text-slate-600">
                        Next installment: <span className="font-semibold text-slate-800">#{historyState.data.next_due.installment_no}</span> on{' '}
                        <span className="font-semibold text-slate-800">{formatDate(historyState.data.next_due.date)}</span> –{' '}
                        <span className="font-semibold text-slate-800">{formatAmount(historyState.data.next_due.amount)}</span>
                        {historyState.data.schedule_end_date ? ` · Last installment ${formatDate(historyState.data.schedule_end_date)}` : ''}
                      </p>
                    )}

                    {Math.abs(historyState.data.arrears_now - historyState.data.stored_arrears) > 0.009 && (
                      <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                        Arrears on this screen follow the contract dates (start date + 1 month for each installment).
                        The arrears saved on this mortgage is <span className="font-semibold">{formatAmount(historyState.data.stored_arrears)}</span>.
                        This screen only shows the history – nothing was changed.
                      </div>
                    )}

                    {historyState.data.lines.length === 0 ? (
                      <div className="rounded-lg border border-cyan-100 bg-cyan-50/35 p-6 text-center text-sm text-slate-600">
                        No payments recorded and no installment is due yet.
                      </div>
                    ) : (
                      <div className="overflow-x-auto rounded-lg border border-cyan-100">
                        <table className="min-w-full bg-white text-left text-sm text-slate-700">
                          <thead className="bg-cyan-50/70 text-slate-700">
                            <tr>
                              <th className="px-3 py-2 font-semibold">#</th>
                              <th className="px-3 py-2 font-semibold">Date</th>
                              <th className="px-3 py-2 font-semibold">Details</th>
                              <th className="px-3 py-2 text-right font-semibold">Paid Amount</th>
                              <th className="px-3 py-2 text-right font-semibold" title="Installment that fell due and was not paid by then">Arrears Amount</th>
                              <th className="px-3 py-2 text-right font-semibold" title="Penalty for this installment by the penalty scheme, up to the day it was paid (or up to today)">Penalty</th>
                              <th className="px-3 py-2 text-right font-semibold" title="Total arrears still unpaid after this line">Arrears Balance</th>
                              <th className="px-3 py-2 text-right font-semibold" title="Contract total minus everything paid so far">Loan Balance</th>
                            </tr>
                          </thead>
                          <tbody>
                            {historyState.data.lines.map((line, index) => {
                              const isPayment = line.kind === 'payment';
                              const added = line.arrears_added ?? 0;
                              const rowTone = !isPayment && added > 0.009 ? 'bg-rose-50/60' : '';
                              return (
                                <tr key={line.key} className={`border-b border-cyan-100 last:border-b-0 ${rowTone}`}>
                                  <td className="px-3 py-2 text-slate-500">{index + 1}</td>
                                  <td className="whitespace-nowrap px-3 py-2">{formatDate(line.date)}</td>
                                  <td className="px-3 py-2 text-xs">
                                    {isPayment ? (
                                      <>
                                        <span className="font-semibold text-emerald-800">Payment received</span>
                                        {line.method ? <span className="text-slate-500"> · {line.method}</span> : null}
                                        {((line.interest ?? 0) > 0.009 || (line.principal ?? 0) > 0.009) && (
                                          <span className="block text-[11px] text-slate-500">
                                            Interest {formatAmount(line.interest ?? 0)} · Capital {formatAmount(line.principal ?? 0)}
                                          </span>
                                        )}
                                        {line.remarks ? <span className="block text-[11px] text-slate-500">{line.remarks}</span> : null}
                                      </>
                                    ) : line.status === 'not_paid' ? (
                                      <>
                                        <span className="font-semibold text-rose-800">
                                          Installment {line.installment_no} due –{' '}
                                          {(line.unpaid_amount ?? 0) < (line.installment_amount ?? 0) - 0.009
                                            ? `${formatAmount(line.unpaid_amount ?? 0)} not paid`
                                            : 'not paid'}
                                        </span>
                                        {line.late_days !== null && line.late_days > 0 && (
                                          <span className="block text-[11px] text-slate-500">{line.late_days} day{line.late_days === 1 ? '' : 's'} late</span>
                                        )}
                                      </>
                                    ) : line.status === 'paid_later' ? (
                                      <span className="font-semibold text-rose-800">Installment {line.installment_no} due – paid later</span>
                                    ) : (
                                      <span className="font-semibold text-slate-600">Installment {line.installment_no} due – covered by earlier payment</span>
                                    )}
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-2 text-right">
                                    {line.paid !== null ? <span className="font-semibold text-emerald-700">{formatAmount(line.paid)}</span> : <span className="text-slate-400">—</span>}
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-2 text-right">
                                    {!isPayment && added > 0.009 ? (
                                      <span className="font-semibold text-rose-700">+{formatAmount(added)}</span>
                                    ) : (
                                      <span className="text-slate-400">—</span>
                                    )}
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-2 text-right">
                                    {!isPayment && (line.penalty ?? 0) > 0.009 ? (
                                      <span className="font-semibold text-amber-800">{formatAmount(line.penalty ?? 0)}</span>
                                    ) : (
                                      <span className="text-slate-400">—</span>
                                    )}
                                  </td>
                                  <td className={`whitespace-nowrap px-3 py-2 text-right ${line.arrears_balance > 0.009 ? 'font-semibold text-rose-700' : 'text-slate-500'}`}>
                                    {formatAmount(line.arrears_balance)}
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-2 text-right font-semibold text-slate-900">{formatAmount(line.balance)}</td>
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

        {/* Bill modal */}
        {billOpen && billData && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 px-4">
            <div className="w-full max-w-2xl overflow-hidden rounded-lg border border-emerald-100 bg-white shadow-xl">
              <div className="border-b border-emerald-100 bg-emerald-50 px-6 py-4">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                  <h3 className="text-xl font-black text-slate-900">Collection Bill Generated</h3>
                </div>
                <p className="mt-1 text-sm text-slate-600">{billData.billNo}</p>
              </div>
              <div className="grid grid-cols-1 gap-3 p-6 text-sm md:grid-cols-2">
                {[
                  ['Mortgage', `#${billData.mortgageId}`],
                  ['Date', formatDate(billData.paidDate)],
                  ['Customer', billData.customerName],
                  ['Method', billData.paymentMethod],
                  ['Collected', formatAmount(billData.amount)],
                  ['Interest (Profit)', formatAmount(billData.interestPaid ?? 0)],
                  ['Principal Paid', formatAmount(billData.principalPaid ?? 0)],
                  ['Due Principal', formatAmount(billData.dueAmount ?? 0)],
                  ['Due Interest', formatAmount(billData.dueInterestAmount ?? 0)],
                  ['Arrears', formatAmount(billData.arrearsAmount ?? 0)],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2">
                    <span className="text-slate-500">{label}: </span>
                    <span className="font-semibold text-slate-900">{value}</span>
                  </div>
                ))}
                <div className="md:col-span-2 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2">
                  <span className="text-slate-500">Remarks: </span>
                  <span className="font-semibold text-slate-900">{billData.remarks || '—'}</span>
                </div>
              </div>
              <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-6 py-4">
                <button type="button" onClick={() => setBillOpen(false)} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700">
                  Close
                </button>
                <button
                  type="button"
                  onClick={printBill}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white"
                >
                  <Printer className="h-4 w-4" />
                  Print Bill
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Toast */}
        {toast && (
          <div className="fixed bottom-24 right-5 z-[60]">
            <div
              className={`flex items-center gap-2 rounded-lg border px-4 py-3 text-sm font-semibold shadow-sm ${
 toast.kind === 'success'
 ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
 : 'border-rose-200 bg-rose-50 text-rose-800'
 }`}
            >
              {toast.kind === 'success' ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
              {toast.message}
            </div>
          </div>
        )}
      </div>
    </ClientMountGate>
  );
}
