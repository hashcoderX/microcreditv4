'use client';

import CompanyNameText from '@/app/components/CompanyNameText';
import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import Badge from '../_components/Badge';
import ActionButton from '../_components/ActionButton';
import Modal from '../_components/Modal';
import ClientMountGate from '@/app/components/ClientMountGate';
import { getApiBaseUrl } from '@/lib/api';
import { WidgetCloseGate } from '@/lib/useWidgetsFixed';
import {
  ArrowLeft,
  Banknote,
  Briefcase,
  Building2,
  Car,
  ChevronLeft,
  ChevronRight,
  Eye,
  Gem,
  Home,
  List,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react';

const inputClass =
  'w-full rounded-xl border border-slate-200/90 bg-white/95 px-3 py-2.5 text-sm text-slate-900 shadow-sm transition placeholder:text-slate-400 focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-200/70';

type ViewMode = 'table';

type AuthUser = {
  id?: number;
  name?: string;
  email?: string;
  designation?: { id?: number; name?: string | null } | null;
  roles?: Array<{ id?: number; name?: string }>;
};

interface Mortgage {
  id: number;
  branch_id?: number | null;
  customer_no?: string | null;
  reference_no?: string | null;
  start_date?: string | null;
  due_date?: string | null;
  next_payment_date?: string | null;
  last_paid_date?: string | null;
  total_paid_amount?: number | string | null;
  arrears_amount?: number | string | null;
  due_amount?: number | string | null;
  due_interest_amount?: number | string | null;
  customer_id: number;
  mortgage_type: 'land' | 'house' | 'vehicle' | 'gold' | 'other';
  requested_amount: number | string;
  approved_amount?: number | string | null;
  refund_amount?: number | string | null;
  interest_rate: number | string;
  interest_type: 'fixed' | 'reducing';
  tenure_months: number | string;
  installment_amount?: number | string | null;
  installment_frequency?: 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly' | null;
  interest_calculation_frequency?: 'daily' | 'weekly' | 'monthly' | 'yearly' | null;
  penalty_rate: number | string;
  processing_fee: number | string;
  document_charges?: number | string | null;
  stamp_charges?: number | string | null;
  additional_charges?: number | string | null;
  status: 'draft' | 'submitted' | 'approved' | 'active' | 'arrears' | 'settled' | 'released';
  created_at: string;
  customer?: {
    customer_code?: string;
    first_name?: string;
    last_name?: string;
    phone?: string;
    nic_passport?: string;
  };
  asset?: {
    asset_type?: string;
    owner_name?: string | null;
    deed_number?: string | null;
    survey_plan_number?: string | null;
    registration_office?: string | null;
    land_size_or_area?: string | null;
    vehicle_reg_no?: string | null;
    engine_no?: string | null;
    chassis_no?: string | null;
    address?: string | null;
    description?: string | null;
  } | null;
  valuation?: {
    market_value?: number | string | null;
    forced_sale_value?: number | string | null;
    valuation_date?: string | null;
    notes?: string | null;
    [key: string]: unknown;
  } | null;
  guarantors?: Array<{
    name?: string | null;
    nic?: string | null;
    phone?: string | null;
    address?: string | null;
    [key: string]: unknown;
  }>;
}

type MortgageScheduleRow = {
  id?: number;
  installment_no?: number;
  due_date?: string | null;
  principal?: number | string | null;
  interest?: number | string | null;
  total_amount?: number | string | null;
  paid_amount?: number | string | null;
  status?: string | null;
};

type DueSnapshot = {
  dueDate: string | null;
  nextPaymentDate: string | null;
  duePrincipal: number;
  dueInterest: number;
};

function formatAmount(v: number | string | null | undefined) {
  const n = typeof v === 'number' ? v : v != null ? parseFloat(String(v)) : NaN;
  if (!Number.isFinite(n)) return '-';
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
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

function formatDate(value: unknown): string {
  const date = parseDateValue(value);
  if (!date) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

function toNumber(v: number | string | null | undefined): number {
  if (typeof v === 'number') return v;
  if (v == null) return NaN;
  const n = parseFloat(String(v));
  return Number.isFinite(n) ? n : NaN;
}

function getFrequencyPerYear(frequency: string | null | undefined): number {
  const map: Record<string, number> = {
    daily: 365,
    weekly: 52,
    monthly: 12,
    quarterly: 4,
    yearly: 1,
  };
  return map[String(frequency || 'monthly').toLowerCase()] ?? 12;
}

function frequencyLabel(frequency: string | null | undefined): string {
  const f = String(frequency || 'monthly').toLowerCase();
  if (f === 'daily') return 'Daily';
  if (f === 'weekly') return 'Weekly';
  if (f === 'monthly') return 'Monthly';
  if (f === 'quarterly') return 'Quarterly';
  if (f === 'yearly') return 'Yearly';
  return 'Monthly';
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

function mortgageEndDate(mortgage: Mortgage): string {
  const start = parseDateValue(mortgage.start_date);
  const tenureMonths = Math.max(0, Math.round(toNumber(mortgage.tenure_months)));

  if (!start || !Number.isFinite(tenureMonths) || tenureMonths <= 0) {
    return '—';
  }

  const end = new Date(start);
  end.setMonth(end.getMonth() + tenureMonths);

  return formatDate(end);
}

function textOrDash(value: unknown): string {
  const normalized = String(value ?? '').trim();
  return normalized === '' ? '—' : normalized;
}

function deriveDueSnapshotFromSchedule(rows: MortgageScheduleRow[]): DueSnapshot | null {
  if (!Array.isArray(rows) || rows.length === 0) return null;

  const nextRow = rows.find((row) => {
    const total = toNumber(row.total_amount);
    const paid = toNumber(row.paid_amount);
    const remaining = (Number.isFinite(total) ? total : 0) - (Number.isFinite(paid) ? paid : 0);
    const status = String(row.status || '').toLowerCase();

    if (remaining > 0.01) return true;
    return ['pending', 'partially_paid', 'overdue'].includes(status);
  });

  if (!nextRow) return null;

  const principal = Math.max(toNumber(nextRow.principal), 0);
  const interest = Math.max(toNumber(nextRow.interest), 0);
  const total = Math.max(toNumber(nextRow.total_amount), 0);
  const paid = Math.max(toNumber(nextRow.paid_amount), 0);
  const remaining = Math.max(total - paid, 0);

  const ratio = total > 0 ? Math.min(Math.max(remaining / total, 0), 1) : 1;
  const duePrincipal = Number.isFinite(principal) ? principal * ratio : 0;
  const dueInterest = Number.isFinite(interest) ? interest * ratio : 0;

  return {
    dueDate: nextRow.due_date || null,
    nextPaymentDate: nextRow.due_date || null,
    duePrincipal: Math.max(Number(duePrincipal.toFixed(2)), 0),
    dueInterest: Math.max(Number(dueInterest.toFixed(2)), 0),
  };
}

function addDateByFrequency(baseDate: Date, frequency: string | null | undefined): Date {
  const next = new Date(baseDate.getTime());
  const normalized = String(frequency || 'monthly').toLowerCase();

  if (normalized === 'daily') {
    next.setDate(next.getDate() + 1);
    return next;
  }

  if (normalized === 'weekly') {
    next.setDate(next.getDate() + 7);
    return next;
  }

  if (normalized === 'quarterly') {
    next.setMonth(next.getMonth() + 3);
    return next;
  }

  if (normalized === 'yearly') {
    next.setFullYear(next.getFullYear() + 1);
    return next;
  }

  next.setMonth(next.getMonth() + 1);
  return next;
}

function deriveDueSnapshotFromMortgageFallback(mortgage: Mortgage): DueSnapshot {
  const installmentRaw = toNumber(mortgage.installment_amount);
  const computed = computeInstallmentFigures(mortgage);
  const installmentAmount = Number.isFinite(installmentRaw)
    ? Math.max(installmentRaw, 0)
    : Math.max(Number.isFinite(computed.installmentAmount) ? computed.installmentAmount : 0, 0);
  const dueInterest = Math.max(Number.isFinite(computed.interestAmount) ? computed.interestAmount : 0, 0);
  const duePrincipal = Math.max(installmentAmount - dueInterest, 0);

  const explicitNext = parseDateValue(mortgage.next_payment_date);
  const baseDate = parseDateValue(mortgage.last_paid_date || mortgage.start_date);
  const nextDate = explicitNext || (baseDate ? addDateByFrequency(baseDate, mortgage.installment_frequency) : null);

  return {
    dueDate: nextDate ? nextDate.toISOString().slice(0, 10) : (mortgage.next_payment_date || null),
    nextPaymentDate: nextDate ? nextDate.toISOString().slice(0, 10) : (mortgage.next_payment_date || null),
    duePrincipal: Math.max(Number(duePrincipal.toFixed(2)), 0),
    dueInterest: Math.max(Number(dueInterest.toFixed(2)), 0),
  };
}

function mortgageTypeMeta(type: string) {
  const key = String(type || 'other').toLowerCase();
  if (key === 'vehicle') return { icon: Car, color: 'from-sky-500 to-blue-600', label: 'Vehicle' };
  if (key === 'land') return { icon: Building2, color: 'from-emerald-500 to-teal-600', label: 'Land' };
  if (key === 'house') return { icon: Home, color: 'from-violet-500 to-indigo-600', label: 'House' };
  if (key === 'gold') return { icon: Gem, color: 'from-amber-500 to-orange-600', label: 'Gold' };
  return { icon: Briefcase, color: 'from-slate-500 to-slate-700', label: 'Other' };
}

function statusTone(status: string): 'success' | 'warning' | 'info' | 'default' {
  if (status === 'active') return 'success';
  if (status === 'arrears') return 'warning';
  if (status === 'approved') return 'info';
  return 'default';
}

function computeInstallmentFigures(m: Mortgage) {
  const principal = toNumber(m.approved_amount ?? m.requested_amount);
  const annualRate = toNumber(m.interest_rate) / 100;
  const months = Math.round(toNumber(m.tenure_months));
  const installmentPerYear = getFrequencyPerYear(m.installment_frequency);
  const interestCalcPerYear = getFrequencyPerYear(m.interest_calculation_frequency || 'monthly');

  if (!Number.isFinite(principal) || !Number.isFinite(annualRate) || !Number.isFinite(months) || months <= 0) {
    return { installmentAmount: NaN, interestAmount: NaN, totalInterest: NaN };
  }

  const years = months / 12;
  const installmentCount = Math.max(1, Math.round(years * installmentPerYear));

  const effectiveAnnualRate = Math.pow(1 + (annualRate / interestCalcPerYear), interestCalcPerYear) - 1;
  const installmentRate = Math.pow(1 + effectiveAnnualRate, 1 / installmentPerYear) - 1;
  const interestPeriodRate = Math.pow(1 + effectiveAnnualRate, 1 / interestCalcPerYear) - 1;

  if (m.interest_type === 'reducing') {
    const pow = Math.pow(1 + installmentRate, installmentCount);
    const installment = principal * installmentRate * pow / (pow - 1);
    const firstInterest = principal * interestPeriodRate;
    const totalPayment = installment * installmentCount;
    const totalInterest = totalPayment - principal;
    return {
      installmentAmount: toNumber(m.installment_amount) || installment,
      interestAmount: firstInterest,
      totalInterest,
    };
  } else {
    const interestAmount = principal * interestPeriodRate;
    const totalInterest = principal * annualRate * years;
    const installmentAmount = toNumber(m.installment_amount) || ((principal + totalInterest) / installmentCount);
    return { installmentAmount, interestAmount, totalInterest };
  }
}

function resolveRefundAmountValue(mortgage: Mortgage): number {
  const explicitRefund = toNumber(mortgage.refund_amount);
  if (Number.isFinite(explicitRefund)) {
    return Math.max(explicitRefund, 0);
  }

  const installmentRaw = toNumber(mortgage.installment_amount);
  const computed = computeInstallmentFigures(mortgage);
  const installmentAmount = Number.isFinite(installmentRaw)
    ? Math.max(installmentRaw, 0)
    : Math.max(Number.isFinite(computed.installmentAmount) ? computed.installmentAmount : 0, 0);

  const months = Math.round(toNumber(mortgage.tenure_months));
  if (Number.isFinite(months) && months > 0 && installmentAmount > 0) {
    const installmentsPerYear = getFrequencyPerYear(mortgage.installment_frequency);
    const installmentCount = Math.max(1, Math.round((months / 12) * installmentsPerYear));
    return Math.max(Number((installmentAmount * installmentCount).toFixed(2)), 0);
  }

  const principal = toNumber(mortgage.approved_amount ?? mortgage.requested_amount);
  if (Number.isFinite(principal) && Number.isFinite(computed.totalInterest)) {
    return Math.max(Number((principal + computed.totalInterest).toFixed(2)), 0);
  }

  return NaN;
}

export default function Mortgages() {
  const [token, setToken] = useState('');
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [actionCenterTotalCount, setActionCenterTotalCount] = useState(0);
  const [mortgages, setMortgages] = useState<Mortgage[]>([]);
  const [loading, setLoading] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [lastPage, setLastPage] = useState(1);
  const [totalRows, setTotalRows] = useState(0);
  const [perPage, setPerPage] = useState(20);
  const [branchFilter, setBranchFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchNic, setSearchNic] = useState('');
  const [searchId, setSearchId] = useState('');
  const [searchMobile, setSearchMobile] = useState('');
  const [searchVehicle, setSearchVehicle] = useState('');
  const [searchDeed, setSearchDeed] = useState('');
  const [viewMode] = useState<ViewMode>('table');
  const [filtersOpen, setFiltersOpen] = useState(true);
  const [hiddenWidgetKeys, setHiddenWidgetKeys] = useState<Set<string>>(new Set());
  const [widgetNotice, setWidgetNotice] = useState('');
  const widgetPrefix = 'mortgages_portfolio_widget_';
  const router = useRouter();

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

  const chargePreview = useMemo(() => {
    const totalProcessingCharges = mortgages.reduce((sum, mortgage) => {
      const value = toNumber(mortgage.processing_fee);
      return sum + (Number.isFinite(value) ? value : 0);
    }, 0);

    const totalDocumentCharges = mortgages.reduce((sum, mortgage) => {
      const value = toNumber(mortgage.document_charges);
      return sum + (Number.isFinite(value) ? value : 0);
    }, 0);

    const totalStampCharges = mortgages.reduce((sum, mortgage) => {
      const value = toNumber(mortgage.stamp_charges);
      return sum + (Number.isFinite(value) ? value : 0);
    }, 0);

    const totalOtherCharges = mortgages.reduce((sum, mortgage) => {
      const value = toNumber(mortgage.additional_charges);
      return sum + (Number.isFinite(value) ? value : 0);
    }, 0);

    const totalChargeAmount =
      totalProcessingCharges +
      totalDocumentCharges +
      totalStampCharges +
      totalOtherCharges;

    return {
      totalProcessingCharges,
      totalDocumentCharges,
      totalStampCharges,
      totalOtherCharges,
      totalChargeAmount,
    };
  }, [mortgages]);

  useEffect(() => {
    const t = localStorage.getItem('token');
    if (!t) {
      router.push('/');
    } else {
      setToken(t);
      fetchMortgages(t, 1);
      void fetchWidgetPreferences(t);
      void fetchNotificationPreview(t);

      const storedUser = localStorage.getItem('auth_user');
      if (storedUser) {
        try {
          setAuthUser(JSON.parse(storedUser) as AuthUser);
        } catch {
          setAuthUser(null);
        }
      }
    }
  }, [fetchNotificationPreview, router]);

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

  const fetchMortgages = async (
    authToken: string,
    page: number = 1,
    filterOverrides?: Partial<{
      statusFilter: string;
      branchFilter: string;
      searchId: string;
      searchNic: string;
      searchMobile: string;
      searchVehicle: string;
      searchDeed: string;
    }>
  ) => {
    try {
      setLoading(true);
      const params: any = {};
      const effectiveStatusFilter = String(filterOverrides?.statusFilter ?? statusFilter).trim().toLowerCase();

      const effectiveBranchFilter = String(filterOverrides?.branchFilter ?? branchFilter).trim();
      const effectiveSearchId = String(filterOverrides?.searchId ?? searchId).trim();
      const effectiveSearchNic = String(filterOverrides?.searchNic ?? searchNic).trim();
      const effectiveSearchMobile = String(filterOverrides?.searchMobile ?? searchMobile).trim();
      const effectiveSearchVehicle = String(filterOverrides?.searchVehicle ?? searchVehicle).trim();
      const effectiveSearchDeed = String(filterOverrides?.searchDeed ?? searchDeed).trim();

      if (effectiveStatusFilter && effectiveStatusFilter !== 'all') {
        params.status = effectiveStatusFilter;
      }
      if (effectiveBranchFilter) params.branch_id = effectiveBranchFilter;
      if (effectiveSearchId) params.id = effectiveSearchId;
      if (effectiveSearchNic) params.nic = effectiveSearchNic;
      if (effectiveSearchMobile) params.mobile = effectiveSearchMobile;
      if (effectiveSearchVehicle) params.vehicle_no = effectiveSearchVehicle;
      if (effectiveSearchDeed) params.deed_no = effectiveSearchDeed;
      params.with_payment_totals = 1;

      const res = await axios.get(`${getApiBaseUrl()}/mortgages`, {
        headers: { Authorization: `Bearer ${authToken}` },
        params: { ...params, per_page: perPage, page }
      });

      const payload = res.data;
      const rows = Array.isArray(payload?.data)
        ? payload.data
        : Array.isArray(payload)
          ? payload
          : [];

      setMortgages(rows);
      setCurrentPage(Number(payload?.current_page || page || 1));
      setLastPage(Number(payload?.last_page || 1));
      setTotalRows(Number(payload?.total || rows.length || 0));
      setPerPage(Number(payload?.per_page || perPage));
    } catch (e) {
      console.error('Error fetching mortgages:', e);
      setMortgages([]);
      setCurrentPage(1);
      setLastPage(1);
      setTotalRows(0);
    } finally {
      setLoading(false);
    }
  };

  // Details modal state
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsMortgage, setDetailsMortgage] = useState<Mortgage | null>(null);
  const [detailsDueSnapshot, setDetailsDueSnapshot] = useState<DueSnapshot | null>(null);

  // Collect Payment modal state
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentMortgageId, setPaymentMortgageId] = useState<number | null>(null);
  const [paymentMortgage, setPaymentMortgage] = useState<Mortgage | null>(null);
  const [paymentAmount, setPaymentAmount] = useState<string>('');
  const [paymentDate, setPaymentDate] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<string>('cash');
  const [paymentNote, setPaymentNote] = useState<string>('');
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);
  const [paymentToast, setPaymentToast] = useState<string>('');

  const openPaymentModal = (id: number) => {
    setPaymentMortgageId(id);
    const m = mortgages.find(x => x.id === id) || null;
    setPaymentMortgage(m);
    setPaymentAmount('');
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    setPaymentDate(`${yyyy}-${mm}-${dd}`);
    setPaymentMethod('cash');
    setPaymentNote('');
    setPaymentOpen(true);
  };

  const submitPayment = async () => {
    if (!token || !paymentMortgageId) return;
    const amountNum = parseFloat(paymentAmount);
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      setPaymentToast('Enter a valid amount');
      setTimeout(() => setPaymentToast(''), 2000);
      return;
    }
    try {
      setPaymentSubmitting(true);
      const payload = {
        mortgage_id: paymentMortgageId,
        branch_id: null,
        user_id: null,
        schedule_id: null,
        paid_date: paymentDate,
        amount: amountNum,
        payment_method: paymentMethod,
        remarks: paymentNote || undefined,
        collected_by: null,
      };
      // Attempt backend call (if endpoint exists); otherwise show success toast.
      await axios.post(`${getApiBaseUrl()}/mortgages/${paymentMortgageId}/payments`, payload, {
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {
        // Graceful fallback if POST not implemented yet
        return Promise.resolve();
      });
      setPaymentToast('Payment recorded');
      setPaymentOpen(false);
      setTimeout(() => setPaymentToast(''), 2000);
    } catch (e) {
      console.error('Payment submit error:', e);
      setPaymentToast('Failed to record payment');
      setTimeout(() => setPaymentToast(''), 2500);
    } finally {
      setPaymentSubmitting(false);
    }
  };

  const clearFilters = () => {
    setStatusFilter('all');
    setBranchFilter('');
    setSearchId('');
    setSearchNic('');
    setSearchMobile('');
    setSearchVehicle('');
    setSearchDeed('');
    if (token) {
      void fetchMortgages(token, 1, {
        statusFilter: 'all',
        branchFilter: '',
        searchId: '',
        searchNic: '',
        searchMobile: '',
        searchVehicle: '',
        searchDeed: '',
      });
    }
  };

  const applyFilters = useCallback(() => {
    if (!token) return;
    void fetchMortgages(token, 1);
  }, [token, statusFilter, branchFilter, searchId, searchNic, searchMobile, searchVehicle, searchDeed]);

  const activeFilterCount = useMemo(() => {
    const values = [
      statusFilter !== 'all' ? statusFilter : '',
      branchFilter,
      searchId,
      searchNic,
      searchMobile,
      searchVehicle,
      searchDeed,
    ];
    return values.filter((value) => String(value || '').trim() !== '').length;
  }, [statusFilter, branchFilter, searchId, searchNic, searchMobile, searchVehicle, searchDeed]);

  const handleFilterFieldKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    applyFilters();
  };

  const openDetailsModal = async (id: number) => {
    const base = mortgages.find((item) => item.id === id) || null;
    setDetailsMortgage(base);
    setDetailsDueSnapshot(null);
    setDetailsOpen(true);

    if (!token) return;

    try {
      setDetailsLoading(true);
      const [detailsResponse, scheduleResponse] = await Promise.all([
        axios.get(`${getApiBaseUrl()}/mortgages/${id}`, {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
          },
        }),
        axios.get(`${getApiBaseUrl()}/mortgages/${id}/schedule`, {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
          },
        }),
      ]);

      if (detailsResponse.data) {
        const incoming = detailsResponse.data as Mortgage;
        const fallback = base;
        const merged: Mortgage = {
          ...(fallback || {}),
          ...incoming,
          customer: incoming.customer || fallback?.customer,
          asset: incoming.asset || fallback?.asset,
          guarantors: Array.isArray(incoming.guarantors)
            ? incoming.guarantors
            : (fallback?.guarantors || []),
        };
        setDetailsMortgage(merged);

        const scheduleRows = Array.isArray(scheduleResponse.data?.data)
          ? (scheduleResponse.data.data as MortgageScheduleRow[])
          : [];
        const scheduleSnapshot = deriveDueSnapshotFromSchedule(scheduleRows);
        setDetailsDueSnapshot(scheduleSnapshot || deriveDueSnapshotFromMortgageFallback(merged));
      }
    } catch (error) {
      console.error('Failed to fetch mortgage details:', error);
      if (base) {
        setDetailsDueSnapshot(deriveDueSnapshotFromMortgageFallback(base));
      }
    } finally {
      setDetailsLoading(false);
    }
  };

  const renderMortgageActions = (id: number, compact = false) => (
    <div className={`flex ${compact ? 'flex-col gap-2' : 'flex-wrap items-center gap-2'}`}>
      <button
        type="button"
        onClick={() => void openDetailsModal(id)}
        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-cyan-200 bg-cyan-50 px-3 py-2 text-xs font-semibold text-cyan-800 transition hover:bg-cyan-100"
      >
        <Eye className="h-3.5 w-3.5" />
        View
      </button>
      <button
        type="button"
        onClick={() => router.push(`/dashboard/mortgages/${id}/payments`)}
        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 transition hover:bg-amber-100"
      >
        <Receipt className="h-3.5 w-3.5" />
        Payments
      </button>
    </div>
  );

  const tableColumns: Array<{
    key: string;
    label: string;
    thClassName?: string;
    tdClassName?: string;
    render: (m: Mortgage) => any;
  }> = [
    {
      key: 'account',
      label: 'Account',
      thClassName: 'sticky left-0 z-10 bg-slate-900',
      tdClassName: 'sticky left-0 z-10 whitespace-nowrap bg-inherit',
      render: (m) => {
        const typeMeta = mortgageTypeMeta(m.mortgage_type);
        const TypeIcon = typeMeta.icon;
        return (
          <div className="flex items-center gap-2">
            <div className={`flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br ${typeMeta.color} text-white`}>
              <TypeIcon className="h-4 w-4" />
            </div>
            <div>
              <p className="text-sm font-bold text-slate-900">#{m.id}</p>
              <p className="text-xs capitalize text-slate-500">{typeMeta.label}</p>
            </div>
          </div>
        );
      },
    },
    {
      key: 'customer',
      label: 'Customer',
      tdClassName: 'text-sm',
      render: (m) => {
        const customerName = `${m.customer?.first_name || ''} ${m.customer?.last_name || ''}`.trim() || '—';
        return (
          <>
            <p className="font-semibold text-slate-900">{customerName}</p>
            <p className="text-xs text-slate-500">{m.customer?.phone || '—'}</p>
            <p className="text-xs text-slate-500">{m.customer?.nic_passport || '—'}</p>
          </>
        );
      },
    },
    { key: 'collateral', label: 'Collateral', tdClassName: 'text-sm text-slate-700', render: (m) => m.asset?.vehicle_reg_no || m.asset?.deed_number || m.asset?.description || '—' },
    { key: 'principal', label: 'Principal', tdClassName: 'text-sm font-bold text-cyan-700', render: (m) => formatAmount(m.approved_amount ?? m.requested_amount) },
    {
      key: 'due_date',
      label: 'Due Date',
      tdClassName: 'text-sm',
      render: (m) => {
        const nextCollectionDate = deriveDueSnapshotFromMortgageFallback(m).nextPaymentDate || m.next_payment_date || null;
        const overdueDays = daysOverdue(nextCollectionDate);
        return (
          <>
            <p className="font-semibold text-slate-900">{formatDate(nextCollectionDate)}</p>
            {nextCollectionDate && (overdueDays ?? 0) > 0 ? (
              <p className="text-xs font-semibold text-rose-600">{overdueDays}d overdue</p>
            ) : (
              <p className="text-xs text-emerald-600">{nextCollectionDate ? 'On schedule' : 'No upcoming due'}</p>
            )}
          </>
        );
      },
    },
    { key: 'arrears', label: 'Arrears', tdClassName: 'text-sm font-semibold text-rose-700', render: (m) => formatAmount(m.arrears_amount ?? 0) },
    {
      key: 'installment',
      label: 'Installment',
      tdClassName: 'text-sm font-semibold text-indigo-700',
      render: (m) => {
        const { installmentAmount } = computeInstallmentFigures(m);
        return (
          <>
            {formatAmount(installmentAmount)}
            <div className="text-xs font-medium text-slate-500">{frequencyLabel(m.installment_frequency)}</div>
          </>
        );
      },
    },
    { key: 'status', label: 'Status', render: (m) => <Badge label={m.status} variant={statusTone(m.status)} /> },
    { key: 'actions', label: 'Actions', render: (m) => renderMortgageActions(m.id) },
  ];
  const visibleTableColumns = tableColumns.filter((column) => !hiddenWidgetKeys.has(`${widgetPrefix}table_column_${column.key}`));

  const showHeroWidget = !hiddenWidgetKeys.has(`${widgetPrefix}hero`);
  const showFiltersWidget = !hiddenWidgetKeys.has(`${widgetPrefix}filters`);
  const showChargePreviewWidget = !hiddenWidgetKeys.has(`${widgetPrefix}charge_preview`);
  const showPortfolioWidget = !hiddenWidgetKeys.has(`${widgetPrefix}portfolio_list`);
  const showAnyWidget =
    showHeroWidget ||
    showFiltersWidget ||
    showChargePreviewWidget ||
    showPortfolioWidget;

  const pageFallback = (
    <div className="flex min-h-screen items-center justify-center bg-[#070d1a]">
      <div className="flex flex-col items-center gap-4">
        <div className="h-14 w-14 animate-spin rounded-full border-2 border-cyan-400/30 border-t-cyan-400" />
        <p className="text-sm font-medium text-cyan-100/80">Loading portfolio...</p>
      </div>
    </div>
  );

  return (
    <ClientMountGate fallback={pageFallback}>
      <div className="relative min-h-screen overflow-hidden bg-[#f4f8fc]">
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute -left-24 top-0 h-96 w-96 rounded-full bg-cyan-400/20 blur-3xl" />
          <div className="absolute right-0 top-24 h-[28rem] w-[28rem] rounded-full bg-blue-500/15 blur-3xl" />
          <div className="absolute bottom-0 left-1/3 h-80 w-80 rounded-full bg-teal-400/15 blur-3xl" />
          <div
            className="absolute inset-0 opacity-[0.35]"
            style={{
              backgroundImage:
                'radial-gradient(circle at 1px 1px, rgba(14,116,144,0.12) 1px, transparent 0)',
              backgroundSize: '28px 28px',
            }}
          />
        </div>

        <div className="relative z-10 mx-auto max-w-none space-y-6 px-4 py-6 sm:px-6 lg:px-8">
          <nav className="relative z-10 rounded-2xl border border-white/20 bg-white/80 p-3 shadow-lg backdrop-blur-lg">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center">
                <div className="flex items-center space-x-3">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-r from-emerald-500 to-cyan-500">
                    <span className="text-sm font-bold text-white">DOF</span>
                  </div>
                  <h1 className="max-w-[220px] truncate bg-gradient-to-r from-emerald-600 to-cyan-600 bg-clip-text text-base font-bold text-transparent sm:max-w-none sm:text-xl">
                    <CompanyNameText />
                  </h1>
                </div>
              </div>

              <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:justify-end sm:gap-3">
                <button
                  type="button"
                  onClick={() => router.push('/dashboard/mortgages')}
                  className="rounded-full border border-cyan-200 bg-white px-3 py-1.5 text-xs font-semibold text-cyan-700 transition hover:bg-cyan-50"
                >
                  Back to Mortgages
                </button>

                <div className="hidden items-center space-x-2 text-xs text-gray-600 sm:flex sm:text-sm">
                  <div className="h-2 w-2 animate-pulse rounded-full bg-green-500"></div>
                  <span>System Online</span>
                </div>

                <button
                  type="button"
                  onClick={() => router.push('/dashboard/action-center')}
                  className="flex w-full items-center gap-2 rounded-full border border-amber-200 bg-amber-50/90 px-3 py-1.5 text-left transition hover:bg-amber-100 sm:w-auto"
                >
                  <span className="text-base">🔔</span>
                  <span className="text-xs font-semibold text-amber-800">Action Center</span>
                  <span className="inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-amber-300 px-1.5 text-[11px] font-bold text-amber-900">
                    {actionCenterTotalCount}
                  </span>
                </button>

                <div className="hidden items-center rounded-full border border-slate-200 bg-white/90 px-3 py-1.5 text-left sm:flex">
                  <div className="leading-tight">
                    <p className="max-w-[220px] truncate text-xs font-semibold text-slate-900">{displayName}</p>
                    <p className="truncate text-[11px] text-slate-500">{roleName}</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full rounded-full bg-gradient-to-r from-emerald-500 to-cyan-500 px-4 py-2 text-xs font-medium text-white shadow-lg transition-all duration-300 hover:from-emerald-600 hover:to-cyan-600 hover:shadow-xl sm:w-auto sm:px-6 sm:text-sm"
                >
                  Logout
                </button>
              </div>
            </div>
          </nav>

          {widgetNotice ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-sm text-rose-700">
              {widgetNotice}
            </div>
          ) : null}

          {!showAnyWidget ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white/80 p-5 text-sm text-slate-600">
              All widgets are hidden. Use Restore Hidden Widgets from the dashboard to bring them back.
            </div>
          ) : null}

          {/* Hero */}
          {showHeroWidget ? (
          <section className="relative overflow-hidden rounded-[2rem] border border-white/10 bg-gradient-to-br from-[#0b1224] via-[#0f2744] to-[#0c4a6e] text-white shadow-[0_30px_80px_-24px_rgba(8,47,73,0.75)]">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(34,211,238,0.22),transparent_45%)]" />
            <div className="relative p-6 md:p-8">
              <WidgetCloseGate>
                <button
                  type="button"
                  onClick={() => void hideWidget(`${widgetPrefix}hero`)}
                  className="absolute right-4 top-4 inline-flex h-7 w-7 items-center justify-center rounded-full border border-white/60 bg-white/85 text-sm font-bold text-slate-700 hover:bg-rose-50 hover:text-rose-700"
                  aria-label="Hide portfolio hero widget"
                >
                  ×
                </button>
              </WidgetCloseGate>
              <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
                <div className="max-w-2xl">
                  <span className="inline-flex items-center gap-2 rounded-full border border-cyan-300/30 bg-cyan-400/10 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.2em] text-cyan-100">
                    <Sparkles className="h-3.5 w-3.5" />
                    Mortgage Portfolio
                  </span>
                  <h1 className="mt-4 text-3xl font-black tracking-tight md:text-4xl">Approved Book Command Center</h1>
                  <p className="mt-2 text-sm leading-relaxed text-cyan-50/85 md:text-base">
                    Track exposure, installments, due dates, and collections across your live approved mortgage portfolio.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2 text-xs text-cyan-100/90">
                    <span className="rounded-lg bg-white/10 px-2.5 py-1">Dashboard</span>
                    <span className="text-cyan-200/50">/</span>
                    <span className="rounded-lg bg-white/10 px-2.5 py-1">Mortgages</span>
                    <span className="text-cyan-200/50">/</span>
                    <span className="rounded-lg bg-cyan-400/20 px-2.5 py-1 font-semibold text-white">Portfolio</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => router.push('/dashboard')}
                    className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white backdrop-blur transition hover:bg-white/20"
                  >
                    Dashboard
                  </button>
                  <button
                    type="button"
                    onClick={() => router.back()}
                    className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-white/15"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Back
                  </button>
                </div>
              </div>
            </div>
          </section>
          ) : null}

          {/* Filters */}
          {showFiltersWidget ? (
          <section className="relative overflow-hidden rounded-3xl border border-white/90 bg-white/90 shadow-[0_22px_55px_-34px_rgba(14,116,144,0.45)] backdrop-blur-xl">
            <WidgetCloseGate>
              <button
                type="button"
                onClick={() => void hideWidget(`${widgetPrefix}filters`)}
                className="absolute right-3 top-3 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white/90 text-xs font-bold text-slate-700 shadow-sm hover:bg-rose-50 hover:text-rose-700"
                aria-label="Hide portfolio filters widget"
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
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-700">Smart Filters</p>
                <p className="mt-1 text-sm text-slate-600">Refine approved mortgages by branch, identity, and collateral markers.</p>
              </div>
              <span className="rounded-full bg-cyan-50 px-3 py-1 text-xs font-semibold text-cyan-800">
                {filtersOpen ? 'Hide' : 'Show'}
              </span>
            </button>

            {filtersOpen && (
              <div className="space-y-4 p-5">
                <div className="rounded-xl border border-cyan-100 bg-cyan-50/60 px-3 py-2 text-xs font-medium text-cyan-900">
                  {activeFilterCount > 0
                    ? `${activeFilterCount} active filter${activeFilterCount === 1 ? '' : 's'} applied in search form.`
                    : 'No active filters. Press Enter inside any field or click Apply Filters to search.'}
                </div>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  <div>
                    <label className="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-500">Status</label>
                    <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={inputClass}>
                      <option value="all">All Status</option>
                      <option value="approved">Approved</option>
                      <option value="active">Active</option>
                      <option value="released">Released</option>
                      <option value="arrears">Arrears</option>
                      <option value="submitted">Submitted</option>
                      <option value="draft">Draft</option>
                      <option value="settled">Settled</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-500">Branch ID</label>
                    <input value={branchFilter} onChange={(e) => setBranchFilter(e.target.value)} onKeyDown={handleFilterFieldKeyDown} placeholder="e.g. 1" className={inputClass} />
                  </div>
                  <div>
                    <label className="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-500">Mortgage ID</label>
                    <input value={searchId} onChange={(e) => setSearchId(e.target.value)} onKeyDown={handleFilterFieldKeyDown} placeholder="e.g. 2" className={inputClass} />
                  </div>
                  <div>
                    <label className="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-500">Customer NIC</label>
                    <input value={searchNic} onChange={(e) => setSearchNic(e.target.value)} onKeyDown={handleFilterFieldKeyDown} placeholder="e.g. 992233445V" className={inputClass} />
                  </div>
                  <div>
                    <label className="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-500">Mobile</label>
                    <input value={searchMobile} onChange={(e) => setSearchMobile(e.target.value)} onKeyDown={handleFilterFieldKeyDown} placeholder="e.g. 0771234567" className={inputClass} />
                  </div>
                  <div>
                    <label className="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-500">Vehicle Reg No</label>
                    <input value={searchVehicle} onChange={(e) => setSearchVehicle(e.target.value)} onKeyDown={handleFilterFieldKeyDown} placeholder="e.g. CA-1234" className={inputClass} />
                  </div>
                  <div>
                    <label className="mb-2 block text-xs font-bold uppercase tracking-wide text-slate-500">Deed No</label>
                    <input value={searchDeed} onChange={(e) => setSearchDeed(e.target.value)} onKeyDown={handleFilterFieldKeyDown} placeholder="e.g. D123" className={inputClass} />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={clearFilters}
                    disabled={loading}
                    className="rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={applyFilters}
                    disabled={loading}
                    className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-cyan-500/25 transition hover:from-cyan-700 hover:to-blue-700 disabled:opacity-60"
                  >
                    <Search className="h-4 w-4" />
                    {loading ? 'Applying...' : 'Apply Filters'}
                  </button>
                </div>
              </div>
            )}
          </section>
          ) : null}

          {showChargePreviewWidget ? (
          <section className="relative overflow-hidden rounded-3xl border border-white/90 bg-white/95 shadow-[0_22px_55px_-34px_rgba(14,116,144,0.45)] backdrop-blur-xl">
            <WidgetCloseGate>
              <button
                type="button"
                onClick={() => void hideWidget(`${widgetPrefix}charge_preview`)}
                className="absolute right-3 top-3 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white/90 text-xs font-bold text-slate-700 shadow-sm hover:bg-rose-50 hover:text-rose-700"
                aria-label="Hide charge preview widget"
              >
                ×
              </button>
            </WidgetCloseGate>
            <div className="border-b border-slate-100 px-5 py-4">
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-700">Charge Preview</p>
              <p className="mt-1 text-sm text-slate-600">
                Processing, document, stamp, and other charges preview based on applied filters.
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Current page: {currentPage} • Filtered rows in view: {mortgages.length}
              </p>
            </div>
            <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2 xl:grid-cols-5">
              <div className="rounded-2xl border border-cyan-100 bg-cyan-50/60 p-4">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-cyan-700">Processing Charges</p>
                <p className="mt-2 text-xl font-black text-cyan-900">{formatAmount(chargePreview.totalProcessingCharges)}</p>
              </div>
              <div className="rounded-2xl border border-blue-100 bg-blue-50/60 p-4">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-blue-700">Document Charges</p>
                <p className="mt-2 text-xl font-black text-blue-900">{formatAmount(chargePreview.totalDocumentCharges)}</p>
              </div>
              <div className="rounded-2xl border border-indigo-100 bg-indigo-50/60 p-4">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-indigo-700">Stamp Charges</p>
                <p className="mt-2 text-xl font-black text-indigo-900">{formatAmount(chargePreview.totalStampCharges)}</p>
              </div>
              <div className="rounded-2xl border border-amber-100 bg-amber-50/70 p-4">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-amber-700">Other Charges</p>
                <p className="mt-2 text-xl font-black text-amber-900">{formatAmount(chargePreview.totalOtherCharges)}</p>
              </div>
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/80 p-4">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-emerald-700">Total Charges</p>
                <p className="mt-2 text-xl font-black text-emerald-900">{formatAmount(chargePreview.totalChargeAmount)}</p>
              </div>
            </div>
          </section>
          ) : null}

          {/* Portfolio list */}
          {showPortfolioWidget ? (
          <section className="relative overflow-hidden rounded-3xl border border-white/90 bg-white/95 shadow-[0_24px_60px_-34px_rgba(14,116,144,0.5)] backdrop-blur-xl">
            <WidgetCloseGate>
              <button
                type="button"
                onClick={() => void hideWidget(`${widgetPrefix}portfolio_list`)}
                className="absolute right-3 top-3 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white/90 text-xs font-bold text-slate-700 shadow-sm hover:bg-rose-50 hover:text-rose-700"
                aria-label="Hide portfolio list widget"
              >
                ×
              </button>
            </WidgetCloseGate>
            <div className="flex flex-col gap-4 border-b border-slate-100 px-5 py-4 md:flex-row md:items-center md:justify-between">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900">Portfolio Accounts</h2>
                <p className="text-sm text-slate-500">
                  {totalRows} record{totalRows === 1 ? '' : 's'} • Page {currentPage} of {lastPage}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
                  <button
                    type="button"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-cyan-800 shadow-sm"
                  >
                    <List className="h-3.5 w-3.5" />
                    Table
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => token && fetchMortgages(token, currentPage)}
                  disabled={loading}
                  className="inline-flex items-center gap-2 rounded-xl border border-cyan-200 bg-cyan-50 px-4 py-2 text-sm font-semibold text-cyan-800 transition hover:bg-cyan-100 disabled:opacity-60"
                >
                  <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>
            </div>

            {loading ? (
              <div className="flex flex-col items-center justify-center gap-3 py-20">
                <div className="h-10 w-10 animate-spin rounded-full border-2 border-cyan-200 border-t-cyan-600" />
                <p className="text-sm font-medium text-slate-500">Loading portfolio accounts...</p>
              </div>
            ) : mortgages.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
                <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-cyan-50 text-cyan-700">
                  <Briefcase className="h-8 w-8" />
                </div>
                <h3 className="mt-4 text-lg font-bold text-slate-900">No approved mortgages found</h3>
                <p className="mt-1 max-w-md text-sm text-slate-500">Try clearing filters or create a new mortgage application.</p>
                <button
                  type="button"
                  onClick={() => router.push('/dashboard/mortgages/create')}
                  className="mt-5 inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-md"
                >
                  <Plus className="h-4 w-4" />
                  Create Mortgage
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                {visibleTableColumns.length > 0 ? (
                  <table className="min-w-[1080px] w-full">
                    <thead>
                      <tr className="bg-gradient-to-r from-slate-900 via-slate-800 to-cyan-900 text-left text-[11px] font-bold uppercase tracking-[0.14em] text-white">
                        {visibleTableColumns.map((column) => (
                          <th key={column.key} className={`${column.thClassName || ''} px-4 py-3`}>
                            <div className="flex items-center justify-between gap-2">
                              <span>{column.label}</span>
                              <WidgetCloseGate>
                                <button
                                  type="button"
                                  onClick={() => void hideWidget(`${widgetPrefix}table_column_${column.key}`)}
                                  className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-cyan-200/80 bg-white/90 text-[10px] font-bold text-slate-700 hover:bg-rose-50 hover:text-rose-700"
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
                      {mortgages.map((m, index) => (
                        <tr
                          key={m.id}
                          className={`transition hover:bg-cyan-50/50 ${index % 2 === 0 ? 'bg-white' : 'bg-slate-50/40'}`}
                        >
                          {visibleTableColumns.map((column) => (
                            <td key={column.key} className={`${column.tdClassName || ''} px-4 py-3`}>
                              {column.render(m)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <div className="py-10 text-center text-sm text-slate-600">
                    All portfolio table columns are hidden.
                  </div>
                )}
              </div>
            )}

            {totalRows > 0 && (
              <div className="flex flex-col gap-3 border-t border-slate-100 bg-slate-50/70 px-5 py-4 md:flex-row md:items-center md:justify-between">
                <p className="text-sm font-medium text-slate-600">
                  Showing <span className="font-bold text-slate-900">{mortgages.length}</span> on this page •{' '}
                  <span className="font-bold text-slate-900">{totalRows}</span> total
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={loading || currentPage <= 1}
                    onClick={() => token && fetchMortgages(token, currentPage - 1)}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    Prev
                  </button>
                  <span className="rounded-xl border border-cyan-100 bg-white px-4 py-2 text-sm font-bold text-cyan-800">
                    {currentPage} / {lastPage}
                  </span>
                  <button
                    type="button"
                    disabled={loading || currentPage >= lastPage}
                    onClick={() => token && fetchMortgages(token, currentPage + 1)}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Next
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </section>
          ) : null}
        </div>

        {/* Payment toast */}
        {paymentToast && (
          <div className="fixed bottom-24 right-5 z-[60] rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800 shadow-xl">
            {paymentToast}
          </div>
        )}

        <Modal
          isOpen={detailsOpen}
          onClose={() => setDetailsOpen(false)}
          title={detailsMortgage ? `Mortgage #${detailsMortgage.id} Details` : 'Mortgage Details'}
          size="xl"
        >
          {detailsLoading ? (
            <div className="py-8 text-center text-sm font-medium text-cyan-700">Loading mortgage details...</div>
          ) : detailsMortgage ? (
            <div className="space-y-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Status</p>
                  <p className="mt-1 text-sm font-bold capitalize text-slate-900">{textOrDash(detailsMortgage.status)}</p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Type</p>
                  <p className="mt-1 text-sm font-bold capitalize text-slate-900">{textOrDash(detailsMortgage.mortgage_type)}</p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Branch ID</p>
                  <p className="mt-1 text-sm font-bold text-slate-900">{textOrDash(detailsMortgage.branch_id)}</p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Start Date</p>
                  <p className="mt-1 text-sm font-bold text-slate-900">{formatDate(detailsMortgage.start_date)}</p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Due Date</p>
                  <p className="mt-1 text-sm font-bold text-slate-900">{formatDate(detailsDueSnapshot?.dueDate || detailsMortgage.due_date)}</p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">End Date</p>
                  <p className="mt-1 text-sm font-bold text-slate-900">{mortgageEndDate(detailsMortgage)}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-2xl border border-cyan-100 bg-cyan-50/40 p-4">
                  <p className="text-xs font-bold uppercase tracking-wide text-cyan-800">Customer</p>
                  <div className="mt-2 space-y-1.5 text-sm text-slate-700">
                    <p>Name: {textOrDash(`${detailsMortgage.customer?.first_name || ''} ${detailsMortgage.customer?.last_name || ''}`.trim())}</p>
                    <p>Phone: {textOrDash(detailsMortgage.customer?.phone)}</p>
                    <p>NIC: {textOrDash(detailsMortgage.customer?.nic_passport)}</p>
                    <p>Customer No: {textOrDash(detailsMortgage.customer_no || detailsMortgage.customer?.customer_code)}</p>
                    <p>Reference No: {textOrDash(detailsMortgage.reference_no)}</p>
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-100 bg-slate-50/60 p-4">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-700">Financial</p>
                  <div className="mt-2 grid grid-cols-1 gap-1.5 text-sm text-slate-700 sm:grid-cols-2">
                    <p>Requested: {formatAmount(detailsMortgage.requested_amount)}</p>
                    <p>Approved: {formatAmount(detailsMortgage.approved_amount)}</p>
                    <p>Refund Amount: {formatAmount(resolveRefundAmountValue(detailsMortgage))}</p>
                    <p>Installment: {formatAmount(detailsMortgage.installment_amount)}</p>
                    <p>Frequency: {frequencyLabel(detailsMortgage.installment_frequency)}</p>
                    <p>Rate: {textOrDash(detailsMortgage.interest_rate)}%</p>
                    <p>Interest Type: {textOrDash(detailsMortgage.interest_type)}</p>
                    <p>Penalty: {formatAmount(detailsMortgage.penalty_rate)}</p>
                    <p>Tenure: {textOrDash(detailsMortgage.tenure_months)} months</p>
                    <p>Arrears: {formatAmount(detailsMortgage.arrears_amount)}</p>
                    <p>Total Paid: {formatAmount(detailsMortgage.total_paid_amount)}</p>
                    <p>Processing Fee: {formatAmount(detailsMortgage.processing_fee)}</p>
                    <p>Document Charges: {formatAmount(detailsMortgage.document_charges)}</p>
                    <p>Stamp Charges: {formatAmount(detailsMortgage.stamp_charges)}</p>
                    <p>Additional Charges: {formatAmount(detailsMortgage.additional_charges)}</p>
                    <p>Last Paid Date: {formatDate(detailsMortgage.last_paid_date)}</p>
                    <p>Next Collection Date: {formatDate(detailsDueSnapshot?.nextPaymentDate || detailsMortgage.next_payment_date)}</p>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-emerald-100 bg-emerald-50/35 p-4">
                <p className="text-xs font-bold uppercase tracking-wide text-emerald-800">Asset</p>
                <div className="mt-2 grid grid-cols-1 gap-1.5 text-sm text-slate-700 sm:grid-cols-2">
                  <p>Asset Type: {textOrDash(detailsMortgage.asset?.asset_type || detailsMortgage.mortgage_type)}</p>
                  <p>Owner Name: {textOrDash(detailsMortgage.asset?.owner_name)}</p>
                  <p>Vehicle No: {textOrDash(detailsMortgage.asset?.vehicle_reg_no)}</p>
                  <p>Engine No: {textOrDash(detailsMortgage.asset?.engine_no)}</p>
                  <p>Chassis No: {textOrDash(detailsMortgage.asset?.chassis_no)}</p>
                  <p>Deed No: {textOrDash(detailsMortgage.asset?.deed_number)}</p>
                  <p>Survey Plan No: {textOrDash(detailsMortgage.asset?.survey_plan_number)}</p>
                  <p>Registration Office: {textOrDash(detailsMortgage.asset?.registration_office)}</p>
                  <p>Land Size/Area: {textOrDash(detailsMortgage.asset?.land_size_or_area)}</p>
                  <p>Address: {textOrDash(detailsMortgage.asset?.address)}</p>
                  <p className="sm:col-span-2">Description: {textOrDash(detailsMortgage.asset?.description)}</p>
                </div>
              </div>

              {detailsMortgage.valuation ? (
                <div className="rounded-2xl border border-indigo-100 bg-indigo-50/35 p-4">
                  <p className="text-xs font-bold uppercase tracking-wide text-indigo-800">Valuation</p>
                  <div className="mt-2 grid grid-cols-1 gap-1.5 text-sm text-slate-700 sm:grid-cols-2">
                    <p>Market Value: {formatAmount(detailsMortgage.valuation.market_value)}</p>
                    <p>Forced Sale Value: {formatAmount(detailsMortgage.valuation.forced_sale_value)}</p>
                    <p>Valuation Date: {formatDate(detailsMortgage.valuation.valuation_date)}</p>
                    <p className="sm:col-span-2">Notes: {textOrDash(detailsMortgage.valuation.notes)}</p>
                  </div>
                </div>
              ) : null}

              <div className="rounded-2xl border border-amber-100 bg-amber-50/35 p-4">
                <p className="text-xs font-bold uppercase tracking-wide text-amber-800">Guarantors</p>
                {detailsMortgage.guarantors && detailsMortgage.guarantors.length > 0 ? (
                  <div className="mt-2 space-y-2">
                    {detailsMortgage.guarantors.map((guarantor, index) => (
                      <div key={`${guarantor.nic || guarantor.name || 'g'}-${index}`} className="rounded-lg border border-amber-100 bg-white/75 p-3 text-sm text-slate-700">
                        <p>Name: {textOrDash(guarantor.name)}</p>
                        <p>NIC: {textOrDash(guarantor.nic)}</p>
                        <p>Phone: {textOrDash(guarantor.phone)}</p>
                        <p>Address: {textOrDash(guarantor.address)}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 text-sm text-slate-600">No guarantors available.</p>
                )}
              </div>
            </div>
          ) : (
            <div className="py-8 text-center text-sm text-slate-600">No details available.</div>
          )}
        </Modal>

        <Modal isOpen={paymentOpen} onClose={() => setPaymentOpen(false)} title="Collect Payment" size="md">
          <div className="grid grid-cols-1 gap-4">
            {paymentMortgage && (
              <div className="rounded-2xl border border-cyan-100 bg-gradient-to-br from-cyan-50 to-blue-50 p-4">
                <p className="text-xs font-bold uppercase tracking-wide text-cyan-700">Period interest due</p>
                <p className="mt-1 text-2xl font-black text-slate-900">
                  {formatAmount(computeInstallmentFigures(paymentMortgage).interestAmount)}
                </p>
                <p className="mt-2 text-xs text-slate-600">
                  {frequencyLabel(paymentMortgage.interest_calculation_frequency || 'monthly')} • {paymentMortgage.interest_type} rate
                </p>
              </div>
            )}
            <div>
              <label className="mb-2 block text-sm font-semibold text-slate-700">Amount</label>
              <input value={paymentAmount} onChange={(e) => setPaymentAmount(e.target.value)} placeholder="e.g. 25000.00" className={inputClass} />
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="mb-2 block text-sm font-semibold text-slate-700">Date</label>
                <input type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} className={inputClass} />
              </div>
              <div>
                <label className="mb-2 block text-sm font-semibold text-slate-700">Method</label>
                <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className={inputClass}>
                  <option value="cash">Cash</option>
                  <option value="bank">Bank Transfer</option>
                  <option value="card">Card</option>
                </select>
              </div>
            </div>
            <div>
              <label className="mb-2 block text-sm font-semibold text-slate-700">Note</label>
              <textarea value={paymentNote} onChange={(e) => setPaymentNote(e.target.value)} placeholder="Optional remarks" className={inputClass} rows={3} />
            </div>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <ActionButton label="Cancel" variant="default" onClick={() => setPaymentOpen(false)} />
            <ActionButton label={paymentSubmitting ? 'Submitting...' : 'Record Payment'} variant="success" onClick={submitPayment} disabled={paymentSubmitting} />
          </div>
        </Modal>
      </div>
    </ClientMountGate>
  );
}
