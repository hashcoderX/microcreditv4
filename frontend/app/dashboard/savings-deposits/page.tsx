'use client';

import CompanyNameText from '@/app/components/CompanyNameText';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import { ArrowLeft, ArrowRight, BarChart3, Search, UserPlus, PiggyBank, Wallet, SlidersHorizontal } from 'lucide-react';
import { WidgetCloseGate } from '@/lib/useWidgetsFixed';
import { SAVINGS_ACCOUNT_TYPES, formatAccountTypeLabel } from '@/lib/savingsAccountConfig';
import { fetchAllSavingsAccounts } from '@/lib/savingsAccountsApi';

type SavingsAccountRow = {
  id: number;
  account_number?: string | null;
  account_type?: 'savings' | 'current' | 'fixed_deposit' | 'investment' | null;
  opening_deposit?: number | string | null;
  balance?: number | string | null;
  interest_rate?: number | string | null;
  status?: string | null;
  opened_at?: string | null;
  customer?: CustomerSummary | null;
};

type CustomerSummary = {
  id: number;
  customer_code?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  phone?: string | null;
  nic_passport?: string | null;
};

type AuthUser = {
  id?: number;
  name?: string;
  email?: string;
  designation?: { id?: number; name?: string | null } | null;
  roles?: Array<{ id?: number; name?: string }>;
};

function amount(v: unknown): string {
  const n = Number(v);
  if (!Number.isFinite(n)) return '-';
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function SavingsDepositsPage() {
  const OVERVIEW_PAGE_SIZE = 10;
  const router = useRouter();
  const [token, setToken] = useState('');
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [actionCenterTotalCount, setActionCenterTotalCount] = useState(0);
  const [hiddenWidgetKeys, setHiddenWidgetKeys] = useState<Set<string>>(new Set());
  const [widgetNotice, setWidgetNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [accounts, setAccounts] = useState<SavingsAccountRow[]>([]);
  const [overviewPage, setOverviewPage] = useState(1);
  const [accountSearch, setAccountSearch] = useState('');
  const [accountTypeFilter, setAccountTypeFilter] = useState<string>('all');
  const widgetPrefix = 'savings_deposits_widget_';

  const fetchWidgetPreferences = async (authToken: string) => {
    try {
      const response = await axios.get('/api/dashboard/widgets', {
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
  };

  const saveWidgetPreference = async (widgetKey: string, isVisible: boolean) => {
    if (!token) return false;
    try {
      await axios.patch(
        '/api/dashboard/widgets',
        { widget_key: widgetKey, is_visible: isVisible },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      return true;
    } catch {
      return false;
    }
  };

  const hideWidget = async (widgetKey: string) => {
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
  };

  const fetchNotificationPreview = async (authToken: string) => {
    try {
      const response = await fetch('/api/notifications/preview?limit=4', {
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
  };

  const handleLogout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('auth_user');
    router.push('/');
  };

  const displayName = String(authUser?.name || authUser?.email || 'User').trim();
  const roleName = String(authUser?.designation?.name || authUser?.roles?.[0]?.name || 'Staff').trim();

  useEffect(() => {
    const t = localStorage.getItem('token');
    if (!t) {
      router.push('/');
      return;
    }

    setToken(t);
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
  }, [router]);

  const loadAccounts = async (authToken: string) => {
    setLoading(true);
    try {
      setAccounts(await fetchAllSavingsAccounts<SavingsAccountRow>(authToken));
    } catch {
      setAccounts([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!token) return;
    loadAccounts(token);
  }, [token]);

  const dashboardMetrics = useMemo(() => {
    const totalAccounts = accounts.length;
    const activeAccounts = accounts.filter((row) => String(row.status || '').toLowerCase() === 'active').length;
    const totalBalances = accounts.reduce((sum, row) => {
      const n = Number(row.balance);
      return sum + (Number.isFinite(n) ? n : 0);
    }, 0);

    // Count and balance per account type, so savings and investment money are not mixed up.
    const byType = (type: string) => {
      const rows = accounts.filter((row) => String(row.account_type || '').toLowerCase() === type);
      const balance = rows.reduce((sum, row) => {
        const n = Number(row.balance);
        return sum + (Number.isFinite(n) ? n : 0);
      }, 0);
      return { count: rows.length, balance };
    };

    return {
      totalAccounts,
      activeAccounts,
      totalBalances,
      savings: byType('savings'),
      investment: byType('investment'),
    };
  }, [accounts]);

  // Search + type filter for the accounts list (account no, customer no, name, phone, NIC).
  const filteredAccounts = useMemo(() => {
    const term = accountSearch.trim().toLowerCase();
    return accounts.filter((row) => {
      if (accountTypeFilter !== 'all' && String(row.account_type || '').toLowerCase() !== accountTypeFilter) return false;
      if (!term) return true;
      const haystack = [
        row.account_number,
        row.customer?.customer_code,
        row.customer?.first_name,
        row.customer?.last_name,
        row.customer?.phone,
        row.customer?.nic_passport,
      ].map((value) => String(value || '').toLowerCase()).join(' ');
      return haystack.includes(term);
    });
  }, [accounts, accountSearch, accountTypeFilter]);

  const showHeaderWidget = !hiddenWidgetKeys.has(`${widgetPrefix}header`);
  const statCards = [
    { key: 'stat_total_accounts', label: 'Total Accounts', value: dashboardMetrics.totalAccounts, hint: `${dashboardMetrics.activeAccounts} active`, valueClass: 'text-2xl font-extrabold text-slate-900 mt-1' },
    { key: 'stat_total_balance', label: 'Total Balance (all accounts)', value: amount(dashboardMetrics.totalBalances), hint: 'Money customers hold with us', valueClass: 'text-2xl font-extrabold text-orange-700 mt-1' },
    { key: 'stat_savings_accounts', label: 'Savings Accounts', value: amount(dashboardMetrics.savings.balance), hint: `${dashboardMetrics.savings.count} accounts`, valueClass: 'text-2xl font-extrabold text-emerald-700 mt-1' },
    { key: 'stat_active_accounts', label: 'Investment Accounts', value: amount(dashboardMetrics.investment.balance), hint: `${dashboardMetrics.investment.count} accounts`, valueClass: 'text-2xl font-extrabold text-violet-700 mt-1' },
  ];
  const visibleStatCards = statCards.filter((card) => !hiddenWidgetKeys.has(`${widgetPrefix}${card.key}`));
  // The normal daily flow is steps 1 -> 2 -> 3. Settings is not a step, so it is not numbered.
  const actionCards = [
    { key: 'action_register_customer', path: '/dashboard/savings-deposits/customers', step: 'Step 1', title: 'Find or Register Customer', desc: 'Search first. Only register a new person if they are not found (customers are shared with loans).', Icon: UserPlus },
    { key: 'action_open_account', path: '/dashboard/savings-deposits/accounts', step: 'Step 2', title: 'Open Account', desc: 'Open a savings or investment account for an existing customer.', Icon: PiggyBank },
    { key: 'action_transactions', path: '/dashboard/savings-deposits/transactions', step: 'Step 3', title: 'Deposit / Withdraw', desc: 'Put money in or take money out of an account, and see its history.', Icon: Wallet },
    { key: 'action_settings', path: '/dashboard/savings-deposits/settings', step: 'Admin', title: 'Savings Settings', desc: 'Withdrawal limits, minimum deposit, default interest rates, interest posting.', Icon: SlidersHorizontal },
  ];
  const reportLinks = [
    { path: '/dashboard/savings-deposits/reports/ledger', title: 'Account Ledger', desc: 'Every deposit, withdrawal and interest per account.' },
    { path: '/dashboard/savings-deposits/reports/deposit-growth', title: 'Deposit Growth', desc: 'How deposits grow month by month.' },
    { path: '/dashboard/savings-deposits/reports/maturity', title: 'Maturity', desc: 'Accounts reaching maturity and amounts due.' },
    { path: '/dashboard/savings-deposits/reports/account-type', title: 'By Account Type', desc: 'Accounts and balances split by type.' },
  ];
  const visibleActionCards = actionCards.filter((card) => !hiddenWidgetKeys.has(`${widgetPrefix}${card.key}`));
  const showOverviewWidget = !hiddenWidgetKeys.has(`${widgetPrefix}overview`);
  const tableColumns = [
    { key: 'account_number', label: 'Account No' },
    { key: 'customer', label: 'Customer' },
    { key: 'type', label: 'Type' },
    { key: 'opening_deposit', label: 'Opening Deposit' },
    { key: 'balance', label: 'Balance' },
    { key: 'rate', label: 'Rate %' },
    { key: 'status', label: 'Status' },
  ] as const;
  const visibleTableColumns = tableColumns.filter((col) => !hiddenWidgetKeys.has(`${widgetPrefix}col_${col.key}`));
  const overviewPageCount = Math.max(1, Math.ceil(filteredAccounts.length / OVERVIEW_PAGE_SIZE));
  const safeOverviewPage = Math.min(Math.max(overviewPage, 1), overviewPageCount);
  const pagedAccounts = useMemo(
    () => filteredAccounts.slice((safeOverviewPage - 1) * OVERVIEW_PAGE_SIZE, safeOverviewPage * OVERVIEW_PAGE_SIZE),
    [filteredAccounts, safeOverviewPage],
  );
  const overviewRangeStart = filteredAccounts.length === 0 ? 0 : (safeOverviewPage - 1) * OVERVIEW_PAGE_SIZE + 1;
  const overviewRangeEnd = Math.min(safeOverviewPage * OVERVIEW_PAGE_SIZE, filteredAccounts.length);
  const isAnyWidgetVisible =
    showHeaderWidget ||
    visibleStatCards.length > 0 ||
    visibleActionCards.length > 0 ||
    showOverviewWidget;



  if (!token) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-yellow-50 via-orange-50 to-amber-50 flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-orange-600"></div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-yellow-50 via-orange-50 to-amber-50 p-6 relative overflow-hidden">
      <div className="pointer-events-none absolute inset-0 opacity-45">
        <div className="absolute -top-20 left-14 h-72 w-72 rounded-full bg-yellow-300 blur-3xl"></div>
        <div className="absolute top-20 right-8 h-80 w-80 rounded-full bg-orange-300 blur-3xl"></div>
        <div className="absolute bottom-0 left-1/3 h-72 w-72 rounded-full bg-amber-300 blur-3xl"></div>
      </div>

      <div className="relative z-10 max-w-none mx-auto space-y-6">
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
                onClick={() => router.push('/dashboard')}
                className="inline-flex items-center justify-center gap-1.5 rounded-full border border-cyan-200 bg-white px-3 py-1.5 text-xs font-semibold text-cyan-700 transition hover:bg-cyan-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Dashboard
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
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            {widgetNotice}
          </div>
        ) : null}
        {!isAnyWidgetVisible ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            All widgets are hidden on this page. Restore hidden widgets from dashboard.
          </div>
        ) : null}

        {showHeaderWidget ? (
        <div className="bg-white/90 rounded-3xl border border-orange-100 p-6 flex items-start justify-between gap-3 flex-wrap relative">
          <WidgetCloseGate>
            <button
              type="button"
              onClick={() => void hideWidget(`${widgetPrefix}header`)}
              className="absolute right-3 top-3 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs font-bold text-slate-600 shadow-sm hover:bg-rose-50 hover:text-rose-700"
              aria-label="Hide header widget"
            >
              ×
            </button>
          </WidgetCloseGate>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-orange-700">Savings & Deposits</p>
            <h1 className="text-2xl font-extrabold text-slate-900 mt-1">Savings & Deposits</h1>
            <p className="text-sm text-slate-600 mt-1">
              Daily work in 3 steps: <span className="font-semibold text-slate-800">1. find the customer</span> →{' '}
              <span className="font-semibold text-slate-800">2. open an account</span> →{' '}
              <span className="font-semibold text-slate-800">3. deposit or withdraw</span>. To work on an existing account, search it in the list below.
            </p>
          </div>
        </div>
        ) : null}

        {visibleStatCards.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {visibleStatCards.map((card) => (
              <div key={card.key} className="rounded-2xl border border-orange-100 bg-white/90 p-4 relative">
                <WidgetCloseGate>
                  <button
                    type="button"
                    onClick={() => void hideWidget(`${widgetPrefix}${card.key}`)}
                    className="absolute right-2 top-2 inline-flex h-5 w-5 items-center justify-center rounded-full border border-slate-200 bg-white text-[10px] font-bold text-slate-600 hover:bg-rose-50 hover:text-rose-700"
                    aria-label={`Hide ${card.label} widget`}
                  >
                    ×
                  </button>
                </WidgetCloseGate>
                <p className="text-[11px] uppercase tracking-wide text-slate-500">{card.label}</p>
                <p className={card.valueClass}>{loading ? '-' : card.value}</p>
                <p className="mt-0.5 text-xs text-slate-500">{loading ? '' : card.hint}</p>
              </div>
            ))}
          </div>
        ) : null}

        {visibleActionCards.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {visibleActionCards.map((card) => (
              <button
                key={card.key}
                type="button"
                onClick={() => router.push(card.path)}
                className="rounded-2xl border border-orange-200 bg-white hover:bg-orange-50 text-left p-5 transition-colors relative"
              >
                <WidgetCloseGate>
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      void hideWidget(`${widgetPrefix}${card.key}`);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        event.stopPropagation();
                        void hideWidget(`${widgetPrefix}${card.key}`);
                      }
                    }}
                    className="absolute right-2 top-2 inline-flex h-5 w-5 items-center justify-center rounded-full border border-slate-200 bg-white text-[10px] font-bold text-slate-600 hover:bg-rose-50 hover:text-rose-700"
                    aria-label={`Hide ${card.title} widget`}
                  >
                    ×
                  </span>
                </WidgetCloseGate>
                <div className="flex items-center gap-2">
                  <card.Icon className="h-5 w-5 text-orange-700" />
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${card.step === 'Admin' ? 'bg-slate-100 text-slate-600' : 'bg-orange-100 text-orange-800'}`}>
                    {card.step}
                  </span>
                </div>
                <p className="mt-2 text-sm font-bold text-slate-900">{card.title}</p>
                <p className="mt-1 text-xs text-slate-600">{card.desc}</p>
              </button>
            ))}
          </div>
        ) : null}

        {/* Savings reports were only reachable from the main Reports page before. */}
        <div className="rounded-3xl border border-orange-100 bg-white/90 p-5">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-orange-700" />
            <h2 className="text-lg font-bold text-slate-900">Savings Reports</h2>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {reportLinks.map((report) => (
              <button
                key={report.path}
                type="button"
                onClick={() => router.push(report.path)}
                className="group flex items-start justify-between gap-2 rounded-xl border border-orange-100 bg-orange-50/40 p-3 text-left hover:border-orange-300 hover:bg-orange-50"
              >
                <span>
                  <span className="block text-sm font-semibold text-slate-900">{report.title}</span>
                  <span className="mt-0.5 block text-xs text-slate-600">{report.desc}</span>
                </span>
                <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-orange-400 group-hover:text-orange-700" />
              </button>
            ))}
          </div>
        </div>

        {showOverviewWidget ? (
        <div className="bg-white/90 rounded-3xl border border-orange-100 p-5 space-y-4 relative">
          <WidgetCloseGate>
            <button
              type="button"
              onClick={() => void hideWidget(`${widgetPrefix}overview`)}
              className="absolute right-3 top-3 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs font-bold text-slate-600 shadow-sm hover:bg-rose-50 hover:text-rose-700"
              aria-label="Hide overview widget"
            >
              ×
            </button>
          </WidgetCloseGate>
          <div className="flex items-center justify-between gap-3 flex-wrap pr-8">
            <h2 className="text-lg font-bold text-slate-900">All Accounts</h2>
            <span className="text-xs font-semibold text-slate-500">{filteredAccounts.length} of {accounts.length} accounts</span>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <label className="flex flex-1 items-center gap-2 rounded-xl border border-orange-100 bg-white px-3 py-2 focus-within:border-orange-300">
              <Search className="h-4 w-4 text-slate-400" />
              <input
                value={accountSearch}
                onChange={(e) => {
                  setAccountSearch(e.target.value);
                  setOverviewPage(1);
                }}
                placeholder="Search account no, customer no, name, phone or NIC"
                className="w-full bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400"
              />
            </label>
            <select
              value={accountTypeFilter}
              onChange={(e) => {
                setAccountTypeFilter(e.target.value);
                setOverviewPage(1);
              }}
              className="rounded-xl border border-orange-100 bg-white px-3 py-2 text-sm text-slate-900"
              aria-label="Filter by account type"
            >
              <option value="all">All types</option>
              {SAVINGS_ACCOUNT_TYPES.map((type) => (
                <option key={type.value} value={type.value}>{type.label}</option>
              ))}
            </select>
          </div>

          {loading ? (
            <div className="py-8 text-sm text-slate-500">Loading accounts...</div>
          ) : accounts.length === 0 ? (
            <div className="py-8 text-sm text-slate-500">No accounts yet. Start with Step 1: find or register the customer.</div>
          ) : filteredAccounts.length === 0 ? (
            <div className="py-8 text-sm text-slate-500">No account matches “{accountSearch}”. Check the spelling or clear the filter.</div>
          ) : visibleTableColumns.length === 0 ? (
            <div className="py-8 text-sm text-amber-800">All table columns are hidden. Restore hidden widgets from dashboard.</div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase tracking-wide text-slate-500 border-b border-orange-100">
                      {visibleTableColumns.map((column) => (
                        <th key={column.key} className="py-2 pr-3 relative">
                          {column.label}
                          <WidgetCloseGate>
                            <button
                              type="button"
                              onClick={(event) => {
                                event.preventDefault();
                                event.stopPropagation();
                                void hideWidget(`${widgetPrefix}col_${column.key}`);
                              }}
                              className="absolute right-0 top-0 inline-flex h-4 w-4 items-center justify-center rounded-full border border-orange-200 bg-white text-[10px] font-bold text-orange-700 hover:bg-rose-50 hover:text-rose-700"
                              aria-label={`Hide ${column.label} column`}
                            >
                              ×
                            </button>
                          </WidgetCloseGate>
                        </th>
                      ))}
                      <th className="py-2 pr-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedAccounts.map((row) => (
                      <tr key={row.id} className="border-b border-orange-50 text-slate-700 hover:bg-orange-50/40">
                        {visibleTableColumns.map((column) => {
                          if (column.key === 'account_number') {
                            return <td key={column.key} className="py-2 pr-3 font-semibold">{row.account_number || '-'}</td>;
                          }
                          if (column.key === 'customer') {
                            const name = `${row.customer?.first_name || ''} ${row.customer?.last_name || ''}`.trim();
                            return (
                              <td key={column.key} className="py-2 pr-3">
                                <span className="block font-medium text-slate-800">{name || '-'}</span>
                                <span className="block text-xs text-slate-500">{row.customer?.customer_code || ''}</span>
                              </td>
                            );
                          }
                          if (column.key === 'type') {
                            return <td key={column.key} className="py-2 pr-3">{formatAccountTypeLabel(row.account_type)}</td>;
                          }
                          if (column.key === 'opening_deposit') {
                            return <td key={column.key} className="py-2 pr-3 tabular-nums">{amount(row.opening_deposit)}</td>;
                          }
                          if (column.key === 'balance') {
                            return <td key={column.key} className="py-2 pr-3 font-semibold tabular-nums text-emerald-800">{amount(row.balance)}</td>;
                          }
                          if (column.key === 'rate') {
                            return <td key={column.key} className="py-2 pr-3 tabular-nums">{amount(row.interest_rate)}%</td>;
                          }
                          return <td key={column.key} className="py-2 pr-3 capitalize">{row.status || '-'}</td>;
                        })}
                        <td className="py-2 pr-3 text-right">
                          <button
                            type="button"
                            onClick={() => router.push(`/dashboard/savings-deposits/transactions?account_id=${row.id}`)}
                            className="whitespace-nowrap rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-800 hover:bg-orange-100"
                          >
                            Deposit / Withdraw
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {accounts.length > 0 && (
                <div className="flex flex-col gap-2 border-t border-orange-100 pt-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-xs text-slate-600">
                    Showing {overviewRangeStart} - {overviewRangeEnd} of {filteredAccounts.length}
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setOverviewPage((prev) => Math.max(prev - 1, 1))}
                      disabled={safeOverviewPage <= 1}
                      className="rounded-lg border border-orange-200 bg-white px-3 py-1.5 text-xs font-semibold text-orange-800 disabled:opacity-50"
                    >
                      Previous
                    </button>
                    <span className="text-xs font-semibold text-slate-600">
                      Page {safeOverviewPage} / {overviewPageCount}
                    </span>
                    <button
                      type="button"
                      onClick={() => setOverviewPage((prev) => Math.min(prev + 1, overviewPageCount))}
                      disabled={safeOverviewPage >= overviewPageCount}
                      className="rounded-lg border border-orange-200 bg-white px-3 py-1.5 text-xs font-semibold text-orange-800 disabled:opacity-50"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
        ) : null}
      </div>
    </div>
  );
}
