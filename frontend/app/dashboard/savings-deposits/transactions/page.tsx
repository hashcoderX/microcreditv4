'use client';

import CompanyNameText from '@/app/components/CompanyNameText';
import { useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import axios from 'axios';
import { ArrowLeft, Wallet, TrendingDown, TrendingUp } from 'lucide-react';
import { WidgetCloseGate } from '@/lib/useWidgetsFixed';
import { formatAccountTypeLabel } from '@/lib/savingsAccountConfig';
import { fetchAllSavingsAccounts } from '@/lib/savingsAccountsApi';

type CustomerSummary = {
  id: number;
  customer_code?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  nic_passport?: string | null;
  phone?: string | null;
};

type SavingsAccountRow = {
  id: number;
  account_number?: string | null;
  account_type?: string | null;
  balance?: number | string | null;
  customer?: CustomerSummary | null;
  opened_at?: string | null;
  status?: string | null;
};

type SavingsTransactionRow = {
  id: number;
  transaction_type: 'deposit' | 'withdrawal' | 'interest_credit';
  amount?: number | string | null;
  balance_before?: number | string | null;
  balance_after?: number | string | null;
  transaction_date?: string | null;
  created_at?: string | null;
  reference_no?: string | null;
};

type AuthUser = {
  id?: number;
  name?: string;
  email?: string;
  designation?: { id?: number; name?: string | null } | null;
  roles?: Array<{ id?: number; name?: string }>;
};

type SavingsValidationSettings = {
  minimum_hold_amount: number;
  maximum_daily_withdrawal_amount: number;
};

function amount(v: unknown): string {
  const n = Number(v);
  if (!Number.isFinite(n)) return '-';
  return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDateTime(value?: string | null, createdAt?: string | null): string {
  const raw = String(value || '').trim();
  const created = String(createdAt || '').trim();
  if (!raw && !created) return '-';

  const dateMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  const createdMatch = created.match(/^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})(?::(\d{2}))?/);

  if (dateMatch) {
    const year = dateMatch[1];
    const month = Number(dateMatch[2]);
    const day = dateMatch[3];
    let hour = dateMatch[4] ?? '00';
    let minute = dateMatch[5] ?? '00';
    let second = dateMatch[6] ?? '00';

    const hasOnlyDate = !dateMatch[4] && !dateMatch[5] && !dateMatch[6];
    if (hasOnlyDate && createdMatch) {
      // created_at is stored in UTC; show the time in the user's local time (Sri Lanka).
      const createdDate = new Date(created);
      if (!Number.isNaN(createdDate.getTime())) {
        hour = String(createdDate.getHours()).padStart(2, '0');
        minute = String(createdDate.getMinutes()).padStart(2, '0');
        second = String(createdDate.getSeconds()).padStart(2, '0');
      } else {
        hour = createdMatch[4] ?? '00';
        minute = createdMatch[5] ?? '00';
        second = createdMatch[6] ?? '00';
      }
    }

    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const monthName = monthNames[month - 1] || dateMatch[2];
    return `${day} ${monthName} ${year}, ${hour}:${minute}:${second}`;
  }

  const parsed = new Date(raw || created);
  if (Number.isNaN(parsed.getTime())) {
    return raw || created;
  }

  return parsed.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

// Business date (Sri Lanka) as YYYY-MM-DD. toISOString() gives the UTC date, which is
// still "yesterday" between 00:00 and 05:30 in Sri Lanka.
function businessTodayText(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

const TRANSACTION_TYPE_LABELS: Record<string, { label: string; className: string }> = {
  deposit: { label: 'Deposit', className: 'bg-emerald-100 text-emerald-800' },
  withdrawal: { label: 'Withdrawal', className: 'bg-rose-100 text-rose-800' },
  interest_credit: { label: 'Interest', className: 'bg-violet-100 text-violet-800' },
};

function normalizeText(value: string): string {
  return String(value || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export default function SavingsTransactionsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [token, setToken] = useState('');
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [actionCenterTotalCount, setActionCenterTotalCount] = useState(0);
  const [hiddenWidgetKeys, setHiddenWidgetKeys] = useState<Set<string>>(new Set());
  const [widgetNotice, setWidgetNotice] = useState('');
  const [accounts, setAccounts] = useState<SavingsAccountRow[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [accountSearchText, setAccountSearchText] = useState('');
  const [showAccountSuggestions, setShowAccountSuggestions] = useState(false);
  const [transactions, setTransactions] = useState<SavingsTransactionRow[]>([]);
  const [loadingTransactions, setLoadingTransactions] = useState(false);
  const [deletingTransactionId, setDeletingTransactionId] = useState<number | null>(null);
  const [postingDeposit, setPostingDeposit] = useState(false);
  const [postingWithdrawal, setPostingWithdrawal] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [validationSettings, setValidationSettings] = useState<SavingsValidationSettings | null>(null);

  const [depositAmount, setDepositAmount] = useState('');
  const [depositDate, setDepositDate] = useState('');
  const [depositReferenceNo, setDepositReferenceNo] = useState('');
  const [depositNote, setDepositNote] = useState('');
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawDate, setWithdrawDate] = useState('');
  const [withdrawReferenceNo, setWithdrawReferenceNo] = useState('');
  const [withdrawNote, setWithdrawNote] = useState('');
  // One form at a time, so a deposit is not posted as a withdrawal by mistake.
  const [mode, setMode] = useState<'deposit' | 'withdrawal'>('deposit');
  // Money is only posted after the user checks a summary.
  const [pendingPost, setPendingPost] = useState<'deposit' | 'withdrawal' | null>(null);
  const widgetPrefix = 'savings_transactions_widget_';

  const accountDisplay = (row: SavingsAccountRow): string => {
    const code = String(row.customer?.customer_code || '-');
    const first = String(row.customer?.first_name || '').trim();
    const last = String(row.customer?.last_name || '').trim();
    const name = `${first} ${last}`.trim();
    return `${row.account_number || '-'} - ${code}${name ? ` - ${name}` : ''}`;
  };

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
  const canDeleteTransactions = useMemo(() => {
    const designation = normalizeText(String(authUser?.designation?.name || ''));
    const roleNames = (authUser?.roles || []).map((role) => normalizeText(String(role?.name || '')));
    const email = String(authUser?.email || '').trim().toLowerCase();

    if (designation.includes('super admin')) return true;
    if (roleNames.some((name) => name.includes('super admin'))) return true;
    if (email === 'superadmin@softcodelk.com') return true;

    return false;
  }, [authUser]);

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
    try {
      setAccounts(await fetchAllSavingsAccounts<SavingsAccountRow>(authToken));
    } catch {
      setAccounts([]);
    }
  };

  const loadValidationSettings = async (authToken: string) => {
    try {
      const response = await axios.get('/api/system/savings-deposits-settings', {
        headers: {
          Authorization: `Bearer ${authToken}`,
          Accept: 'application/json',
        },
      });

      const config = response.data?.config;
      if (!config || typeof config !== 'object') {
        setValidationSettings({ minimum_hold_amount: 0, maximum_daily_withdrawal_amount: 0 });
        return;
      }

      const minimumHoldAmount = Number((config as { minimum_hold_amount?: unknown }).minimum_hold_amount ?? 0);
      const maximumDailyWithdrawalAmount = Number((config as { maximum_daily_withdrawal_amount?: unknown }).maximum_daily_withdrawal_amount ?? 0);

      setValidationSettings({
        minimum_hold_amount: Number.isFinite(minimumHoldAmount) ? Math.max(minimumHoldAmount, 0) : 0,
        maximum_daily_withdrawal_amount: Number.isFinite(maximumDailyWithdrawalAmount) ? Math.max(maximumDailyWithdrawalAmount, 0) : 0,
      });
    } catch {
      setValidationSettings(null);
    }
  };

  const loadTransactions = async (authToken: string, accountId: number) => {
    setLoadingTransactions(true);
    try {
      const response = await axios.get(`/api/savings-accounts/${accountId}/transactions`, {
        headers: {
          Authorization: `Bearer ${authToken}`,
          Accept: 'application/json',
        },
        params: { per_page: 100 },
      });

      const rows = Array.isArray(response.data?.data)
        ? response.data.data
        : Array.isArray(response.data)
          ? response.data
          : [];

      setTransactions(rows as SavingsTransactionRow[]);
    } catch {
      setTransactions([]);
    } finally {
      setLoadingTransactions(false);
    }
  };

  useEffect(() => {
    if (!token) return;
    loadAccounts(token);
    void loadValidationSettings(token);
  }, [token]);

  useEffect(() => {
    const accountIdFromQuery = Number(searchParams.get('account_id') || 0);
    if (!Number.isInteger(accountIdFromQuery) || accountIdFromQuery <= 0) {
      return;
    }

    setSelectedAccountId(String(accountIdFromQuery));
  }, [searchParams]);

  useEffect(() => {
    if (!token || !selectedAccountId) {
      setTransactions([]);
      return;
    }

    const accountId = Number(selectedAccountId);
    if (!Number.isFinite(accountId) || accountId <= 0) {
      setTransactions([]);
      return;
    }

    loadTransactions(token, accountId);
  }, [token, selectedAccountId]);

  const selectedAccount = useMemo(() => {
    const accountId = Number(selectedAccountId);
    if (!Number.isFinite(accountId) || accountId <= 0) return null;
    return accounts.find((row) => row.id === accountId) || null;
  }, [accounts, selectedAccountId]);

  const accountSuggestions = useMemo(() => {
    const keyword = accountSearchText.trim().toLowerCase();
    if (keyword.length < 1) {
      return accounts.slice(0, 8);
    }

    return accounts
      .filter((row) => {
        const accountNo = String(row.account_number || '').toLowerCase();
        const customerCode = String(row.customer?.customer_code || '').toLowerCase();
        const customerNic = String(row.customer?.nic_passport || '').toLowerCase();
        const customerName = `${row.customer?.first_name || ''} ${row.customer?.last_name || ''}`.toLowerCase();
        return (
          accountNo.includes(keyword)
          || customerCode.includes(keyword)
          || customerNic.includes(keyword)
          || customerName.includes(keyword)
        );
      })
      .slice(0, 8);
  }, [accounts, accountSearchText]);

  const selectAccount = (row: SavingsAccountRow) => {
    setSelectedAccountId(String(row.id));
    setAccountSearchText(accountDisplay(row));
    setShowAccountSuggestions(false);
  };

  const showHeaderWidget = !hiddenWidgetKeys.has(`${widgetPrefix}header`);
  const showPostWidget = !hiddenWidgetKeys.has(`${widgetPrefix}post_transaction`);
  const showDepositCardWidget = !hiddenWidgetKeys.has(`${widgetPrefix}deposit_card`);
  const showWithdrawalCardWidget = !hiddenWidgetKeys.has(`${widgetPrefix}withdrawal_card`);
  const showRecentWidget = !hiddenWidgetKeys.has(`${widgetPrefix}recent_transactions`);
  const transactionColumns = [
    { key: 'date', label: 'Date' },
    { key: 'type', label: 'Type' },
    { key: 'amount', label: 'Amount' },
    { key: 'before', label: 'Before' },
    { key: 'after', label: 'After' },
    { key: 'reference', label: 'Reference' },
  ] as const;
  const visibleTransactionColumns = transactionColumns.filter(
    (col) => !hiddenWidgetKeys.has(`${widgetPrefix}col_${col.key}`)
  );
  const isAnyWidgetVisible = showHeaderWidget || showPostWidget || showRecentWidget;

  // First call (confirmed = false) only checks the input and opens the summary.
  // The money is posted when the user presses "Confirm" in the summary.
  const postTransaction = async (type: 'deposit' | 'withdrawal', confirmed = false) => {
    if (!token) return;

    const accountId = Number(selectedAccountId);
    if (!Number.isFinite(accountId) || accountId <= 0) {
      setErrorMessage('Please select an account first.');
      return;
    }

    const value = Number(type === 'deposit' ? depositAmount : withdrawAmount);
    if (!Number.isFinite(value) || value <= 0) {
      setErrorMessage('Transaction amount must be a valid value greater than zero.');
      return;
    }

    if (type === 'withdrawal') {
      const currentBalance = Number(selectedAccount?.balance ?? 0);
      if (Number.isFinite(currentBalance) && value > currentBalance) {
        setErrorMessage('Insufficient balance for withdrawal.');
        return;
      }

      if (validationSettings) {
        const minimumHold = Math.max(Number(validationSettings.minimum_hold_amount || 0), 0);
        const remainingBalance = currentBalance - value;
        if (Number.isFinite(currentBalance) && remainingBalance < minimumHold) {
          setErrorMessage(`Withdrawal would breach minimum hold amount of ${minimumHold.toFixed(2)}.`);
          return;
        }

        const maximumDaily = Math.max(Number(validationSettings.maximum_daily_withdrawal_amount || 0), 0);
        if (maximumDaily > 0) {
          const transactionDate = String(withdrawDate || businessTodayText());
          const alreadyWithdrawnForDate = transactions.reduce((sum, row) => {
            if (row.transaction_type !== 'withdrawal') return sum;
            const rowDate = String(row.transaction_date || '').slice(0, 10);
            if (rowDate !== transactionDate) return sum;
            const rowAmount = Number(row.amount || 0);
            return sum + (Number.isFinite(rowAmount) ? rowAmount : 0);
          }, 0);

          if ((alreadyWithdrawnForDate + value) > maximumDaily) {
            setErrorMessage(`Daily withdrawal limit exceeded. Maximum allowed is ${maximumDaily.toFixed(2)}.`);
            return;
          }
        }
      }
    }

    const chosenDate = (type === 'deposit' ? depositDate : withdrawDate) || '';
    if (chosenDate && chosenDate > businessTodayText()) {
      setErrorMessage(`Date cannot be in the future (today is ${businessTodayText()}).`);
      return;
    }

    if (!confirmed) {
      setErrorMessage('');
      setPendingPost(type);
      return;
    }
    setPendingPost(null);

    try {
      if (type === 'deposit') setPostingDeposit(true);
      if (type === 'withdrawal') setPostingWithdrawal(true);
      setErrorMessage('');
      setSuccessMessage('');

      await axios.post(
        `/api/savings-accounts/${accountId}/${type === 'deposit' ? 'deposit' : 'withdraw'}`,
        {
          amount: value,
          transaction_date: (type === 'deposit' ? depositDate : withdrawDate) || undefined,
          reference_no: (type === 'deposit' ? depositReferenceNo : withdrawReferenceNo).trim() || undefined,
          note: (type === 'deposit' ? depositNote : withdrawNote).trim() || undefined,
        },
        {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
          },
        },
      );

      setSuccessMessage(
        `${type === 'deposit' ? 'Deposit' : 'Withdrawal'} of LKR ${amount(value)} posted to ${selectedAccount?.account_number || 'the account'}.`
      );
      if (type === 'deposit') {
        setDepositAmount('');
        setDepositReferenceNo('');
        setDepositNote('');
      } else {
        setWithdrawAmount('');
        setWithdrawReferenceNo('');
        setWithdrawNote('');
      }
      await Promise.all([loadAccounts(token), loadTransactions(token, accountId)]);
    } catch (error: unknown) {
      if (axios.isAxiosError(error)) {
        setErrorMessage(String(error.response?.data?.message || 'Failed to post transaction.'));
      } else {
        setErrorMessage('Failed to post transaction.');
      }
    } finally {
      if (type === 'deposit') setPostingDeposit(false);
      if (type === 'withdrawal') setPostingWithdrawal(false);
    }
  };

  const deleteTransaction = async (transactionId: number) => {
    if (!token || !canDeleteTransactions) return;

    const accountId = Number(selectedAccountId);
    if (!Number.isFinite(accountId) || accountId <= 0) {
      setErrorMessage('Please select an account first.');
      return;
    }

    const confirmed = window.confirm('Delete this transaction? This will recalculate account balances.');
    if (!confirmed) return;

    try {
      setDeletingTransactionId(transactionId);
      setErrorMessage('');
      setSuccessMessage('');

      const response = await axios.delete(`/api/savings-accounts/${accountId}/transactions/${transactionId}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
      });

      setSuccessMessage(String(response.data?.message || 'Transaction deleted successfully.'));
      await Promise.all([loadAccounts(token), loadTransactions(token, accountId)]);
    } catch (error: unknown) {
      if (axios.isAxiosError(error)) {
        setErrorMessage(String(error.response?.data?.message || 'Failed to delete transaction.'));
      } else {
        setErrorMessage('Failed to delete transaction.');
      }
    } finally {
      setDeletingTransactionId(null);
    }
  };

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
            <h1 className="text-2xl font-extrabold text-slate-900 mt-1">Step 3 · Deposit / Withdraw</h1>
            <p className="text-sm text-slate-600 mt-1">Pick the account, choose Deposit or Withdrawal, enter the amount, then check the summary and confirm.</p>
          </div>
          <button
            type="button"
            onClick={() => router.push('/dashboard/savings-deposits')}
            className="px-4 py-2 rounded-xl bg-white border border-orange-200 text-orange-800 text-sm font-semibold inline-flex items-center gap-2"
          >
            <ArrowLeft className="h-4 w-4" />
            Savings Dashboard
          </button>
        </div>
        ) : null}

        {errorMessage && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{errorMessage}</div>}
        {successMessage && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{successMessage}</div>}

        {showPostWidget ? (
        <div className="bg-white/90 rounded-3xl border border-orange-100 p-5 space-y-4 relative">
          <WidgetCloseGate>
            <button
              type="button"
              onClick={() => void hideWidget(`${widgetPrefix}post_transaction`)}
              className="absolute right-3 top-3 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs font-bold text-slate-600 shadow-sm hover:bg-rose-50 hover:text-rose-700"
              aria-label="Hide post transaction widget"
            >
              ×
            </button>
          </WidgetCloseGate>
          <div className="flex items-center gap-2">
            <Wallet className="h-5 w-5 text-orange-700" />
            <h2 className="text-lg font-bold text-slate-900">Post Transaction</h2>
          </div>

          <div className="grid grid-cols-1 gap-3">
            <div className="relative max-w-3xl">
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-2">Account *</label>
              <input
                value={accountSearchText || (selectedAccount ? accountDisplay(selectedAccount) : '')}
                onChange={(e) => {
                  setAccountSearchText(e.target.value);
                  setShowAccountSuggestions(true);
                  if (selectedAccountId) {
                    setSelectedAccountId('');
                  }
                }}
                onFocus={() => setShowAccountSuggestions(true)}
                onBlur={() => setTimeout(() => setShowAccountSuggestions(false), 120)}
                placeholder="Type account no, customer number, NIC, or name"
                className="w-full rounded-xl border border-orange-100 bg-white px-3 py-2 text-sm text-slate-900"
              />

              {showAccountSuggestions && accountSuggestions.length > 0 && (
                <div className="absolute z-20 mt-1 w-full rounded-xl border border-orange-200 bg-white shadow-lg overflow-hidden">
                  {accountSuggestions.map((row) => (
                    <button
                      key={row.id}
                      type="button"
                      onMouseDown={() => selectAccount(row)}
                      className="w-full border-b border-orange-100 px-3 py-2.5 text-left hover:bg-orange-50 last:border-b-0"
                    >
                      <p className="text-sm font-semibold text-slate-900">{row.account_number || '—'}</p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {row.customer?.customer_code || '-'} · {row.customer?.first_name || ''} {row.customer?.last_name || ''}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Selected account: shown before the amount is typed, so staff can check the right person and balance. */}
          {selectedAccount ? (
            <div className="grid max-w-3xl grid-cols-2 gap-3 rounded-2xl border border-orange-200 bg-orange-50/60 p-4 sm:grid-cols-4">
              <div className="col-span-2">
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Customer</p>
                <p className="text-sm font-bold text-slate-900">
                  {`${selectedAccount.customer?.first_name || ''} ${selectedAccount.customer?.last_name || ''}`.trim() || '-'}
                </p>
                <p className="text-xs text-slate-600">
                  {selectedAccount.account_number || '-'} · {formatAccountTypeLabel(selectedAccount.account_type)} · {selectedAccount.customer?.customer_code || '-'}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Current balance</p>
                <p className="text-lg font-extrabold tabular-nums text-orange-800">{amount(selectedAccount.balance)}</p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Can withdraw</p>
                <p className="text-lg font-extrabold tabular-nums text-emerald-700">
                  {amount(Math.max(Number(selectedAccount.balance || 0) - Math.max(Number(validationSettings?.minimum_hold_amount || 0), 0), 0))}
                </p>
                <p className="text-[10px] text-slate-500">
                  Keeps minimum {amount(validationSettings?.minimum_hold_amount || 0)}
                  {Number(validationSettings?.maximum_daily_withdrawal_amount || 0) > 0
                    ? ` · daily limit ${amount(validationSettings?.maximum_daily_withdrawal_amount)}`
                    : ''}
                </p>
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-500">Search and pick an account first. Its balance will show here.</p>
          )}

          {/* One form at a time: choose Deposit or Withdrawal. */}
          <div className="inline-flex rounded-xl border border-orange-200 bg-white p-1" role="tablist" aria-label="Transaction type">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'deposit'}
              onClick={() => setMode('deposit')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold transition ${mode === 'deposit' ? 'bg-emerald-600 text-white shadow' : 'text-slate-600 hover:bg-emerald-50'}`}
            >
              <TrendingUp className="h-4 w-4" />
              Deposit (money in)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'withdrawal'}
              onClick={() => setMode('withdrawal')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold transition ${mode === 'withdrawal' ? 'bg-rose-600 text-white shadow' : 'text-slate-600 hover:bg-rose-50'}`}
            >
              <TrendingDown className="h-4 w-4" />
              Withdrawal (money out)
            </button>
          </div>

          <div className="grid max-w-3xl grid-cols-1 gap-4">
            {showDepositCardWidget && mode === 'deposit' ? (
            <div className="relative rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-3">
              <WidgetCloseGate>
                <button
                  type="button"
                  onClick={() => void hideWidget(`${widgetPrefix}deposit_card`)}
                  className="absolute right-3 top-3 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs font-bold text-slate-600 shadow-sm hover:bg-rose-50 hover:text-rose-700"
                  aria-label="Hide deposit card widget"
                >
                  ×
                </button>
              </WidgetCloseGate>
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-emerald-700" />
                <h3 className="text-sm font-bold text-emerald-900">Deposit</h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-2">Amount *</label>
                  <input value={depositAmount} onChange={(e) => setDepositAmount(e.target.value)} className="w-full rounded-xl border border-emerald-100 bg-white px-3 py-2 text-sm text-slate-900" placeholder="0.00" />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-2">Date <span className="normal-case font-normal text-slate-400">(empty = today)</span></label>
                  <input type="date" max={businessTodayText()} value={depositDate} onChange={(e) => setDepositDate(e.target.value)} className="w-full rounded-xl border border-emerald-100 bg-white px-3 py-2 text-sm text-slate-900" />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-2">Reference No</label>
                  <input value={depositReferenceNo} onChange={(e) => setDepositReferenceNo(e.target.value)} className="w-full rounded-xl border border-emerald-100 bg-white px-3 py-2 text-sm text-slate-900" />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-2">Note</label>
                  <input value={depositNote} onChange={(e) => setDepositNote(e.target.value)} className="w-full rounded-xl border border-emerald-100 bg-white px-3 py-2 text-sm text-slate-900" />
                </div>
              </div>

              <button type="button" disabled={postingDeposit} onClick={() => postTransaction('deposit')} className="w-full px-4 py-2 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-sm font-semibold disabled:opacity-60 inline-flex items-center justify-center gap-2">
                <TrendingUp className="h-4 w-4" />
                {postingDeposit ? 'Posting Deposit...' : 'Post Deposit'}
              </button>
            </div>
            ) : null}

            {showWithdrawalCardWidget && mode === 'withdrawal' ? (
            <div className="relative rounded-2xl border border-rose-200 bg-rose-50/40 p-4 space-y-3">
              <WidgetCloseGate>
                <button
                  type="button"
                  onClick={() => void hideWidget(`${widgetPrefix}withdrawal_card`)}
                  className="absolute right-3 top-3 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs font-bold text-slate-600 shadow-sm hover:bg-rose-50 hover:text-rose-700"
                  aria-label="Hide withdrawal card widget"
                >
                  ×
                </button>
              </WidgetCloseGate>
              <div className="flex items-center gap-2">
                <TrendingDown className="h-4 w-4 text-rose-700" />
                <h3 className="text-sm font-bold text-rose-900">Withdrawal</h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-2">Amount *</label>
                  <input value={withdrawAmount} onChange={(e) => setWithdrawAmount(e.target.value)} className="w-full rounded-xl border border-rose-100 bg-white px-3 py-2 text-sm text-slate-900" placeholder="0.00" />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-2">Date <span className="normal-case font-normal text-slate-400">(empty = today)</span></label>
                  <input type="date" max={businessTodayText()} value={withdrawDate} onChange={(e) => setWithdrawDate(e.target.value)} className="w-full rounded-xl border border-rose-100 bg-white px-3 py-2 text-sm text-slate-900" />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-2">Reference No</label>
                  <input value={withdrawReferenceNo} onChange={(e) => setWithdrawReferenceNo(e.target.value)} className="w-full rounded-xl border border-rose-100 bg-white px-3 py-2 text-sm text-slate-900" />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600 mb-2">Note</label>
                  <input value={withdrawNote} onChange={(e) => setWithdrawNote(e.target.value)} className="w-full rounded-xl border border-rose-100 bg-white px-3 py-2 text-sm text-slate-900" />
                </div>
              </div>

              <button type="button" disabled={postingWithdrawal} onClick={() => postTransaction('withdrawal')} className="w-full px-4 py-2 rounded-lg bg-gradient-to-r from-rose-600 to-orange-600 hover:from-rose-700 hover:to-orange-700 text-white text-sm font-semibold disabled:opacity-60 inline-flex items-center justify-center gap-2">
                <TrendingDown className="h-4 w-4" />
                {postingWithdrawal ? 'Posting Withdrawal...' : 'Post Withdrawal'}
              </button>
            </div>
            ) : null}
          </div>


          {(mode === 'deposit' && !showDepositCardWidget) || (mode === 'withdrawal' && !showWithdrawalCardWidget) ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              The {mode === 'deposit' ? 'deposit' : 'withdrawal'} form is hidden. Restore hidden widgets from the dashboard.
            </div>
          ) : null}

        </div>
        ) : null}

        {showRecentWidget ? (
        <div className="bg-white/90 rounded-3xl border border-orange-100 p-5 space-y-4 relative">
          <WidgetCloseGate>
            <button
              type="button"
              onClick={() => void hideWidget(`${widgetPrefix}recent_transactions`)}
              className="absolute right-3 top-3 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs font-bold text-slate-600 shadow-sm hover:bg-rose-50 hover:text-rose-700"
              aria-label="Hide recent transactions widget"
            >
              ×
            </button>
          </WidgetCloseGate>
          <h2 className="text-lg font-bold text-slate-900">Recent Transactions</h2>

          {!selectedAccount ? (
            <div className="py-6 text-sm text-slate-500">Choose an account to view its transactions.</div>
          ) : loadingTransactions ? (
            <div className="py-6 text-sm text-slate-500">Loading transactions...</div>
          ) : transactions.length === 0 ? (
            <div className="py-6 text-sm text-slate-500">No transactions found for selected account.</div>
          ) : visibleTransactionColumns.length === 0 ? (
            <div className="py-6 text-sm text-amber-800">All table columns are hidden. Restore hidden widgets from dashboard.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-slate-500 border-b border-orange-100">
                    {visibleTransactionColumns.map((column) => (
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
                    {canDeleteTransactions ? <th className="py-2 pr-3 text-right">Action</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {transactions.map((row) => (
                    <tr key={row.id} className="border-b border-orange-50 text-slate-700">
                      {visibleTransactionColumns.map((column) => {
                        if (column.key === 'date') {
                          return <td key={column.key} className="py-2 pr-3">{formatDateTime(row.transaction_date, row.created_at)}</td>;
                        }
                        if (column.key === 'type') {
                          const typeMeta = TRANSACTION_TYPE_LABELS[String(row.transaction_type || '')];
                          return (
                            <td key={column.key} className="py-2 pr-3">
                              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${typeMeta?.className || 'bg-slate-100 text-slate-700'}`}>
                                {typeMeta?.label || String(row.transaction_type || '-').replace(/_/g, ' ')}
                              </span>
                            </td>
                          );
                        }
                        if (column.key === 'amount') {
                          return <td key={column.key} className="py-2 pr-3 font-semibold">{amount(row.amount)}</td>;
                        }
                        if (column.key === 'before') {
                          return <td key={column.key} className="py-2 pr-3">{amount(row.balance_before)}</td>;
                        }
                        if (column.key === 'after') {
                          return <td key={column.key} className="py-2 pr-3">{amount(row.balance_after)}</td>;
                        }
                        return <td key={column.key} className="py-2 pr-3">{row.reference_no || '-'}</td>;
                      })}
                      {canDeleteTransactions ? (
                        <td className="py-2 pr-3 text-right">
                          <button
                            type="button"
                            onClick={() => void deleteTransaction(row.id)}
                            disabled={deletingTransactionId === row.id}
                            className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                          >
                            {deletingTransactionId === row.id ? 'Deleting...' : 'Delete'}
                          </button>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        ) : null}

        {pendingPost && selectedAccount ? (() => {
          const isDeposit = pendingPost === 'deposit';
          const value = Number(isDeposit ? depositAmount : withdrawAmount) || 0;
          const before = Number(selectedAccount.balance || 0);
          const after = isDeposit ? before + value : before - value;
          const dateText = (isDeposit ? depositDate : withdrawDate) || `Today (${businessTodayText()})`;
          const reference = (isDeposit ? depositReferenceNo : withdrawReferenceNo).trim();
          const customerName = `${selectedAccount.customer?.first_name || ''} ${selectedAccount.customer?.last_name || ''}`.trim();
          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4" role="dialog" aria-modal="true" aria-label="Confirm transaction">
              <div className="w-full max-w-md rounded-2xl border border-orange-100 bg-white p-5 shadow-2xl">
                <p className={`text-[11px] font-bold uppercase tracking-wide ${isDeposit ? 'text-emerald-700' : 'text-rose-700'}`}>Please check before posting</p>
                <h3 className="mt-1 text-lg font-extrabold text-slate-900">
                  {isDeposit ? 'Deposit' : 'Withdraw'} LKR {amount(value)}
                </h3>
                <dl className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
                  {[
                    ['Customer', customerName || '-'],
                    ['Account', `${selectedAccount.account_number || '-'} (${formatAccountTypeLabel(selectedAccount.account_type)})`],
                    ['Date', dateText],
                    ['Reference', reference || '-'],
                    ['Balance now', amount(before)],
                    ['Balance after', amount(after)],
                  ].map(([label, text]) => (
                    <div key={label} className="flex justify-between gap-3 px-3 py-2">
                      <dt className="text-slate-500">{label}</dt>
                      <dd className="text-right font-semibold text-slate-900">{text}</dd>
                    </div>
                  ))}
                </dl>
                <div className="mt-4 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPendingPost(null)}
                    className="flex-1 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
                  >
                    Go back
                  </button>
                  <button
                    type="button"
                    disabled={postingDeposit || postingWithdrawal}
                    onClick={() => void postTransaction(pendingPost, true)}
                    className={`flex-1 rounded-xl px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60 ${isDeposit ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700'}`}
                  >
                    Confirm {isDeposit ? 'deposit' : 'withdrawal'}
                  </button>
                </div>
              </div>
            </div>
          );
        })() : null}
      </div>
    </div>
  );
}
