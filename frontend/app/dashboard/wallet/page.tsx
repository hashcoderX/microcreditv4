'use client';

import CompanyNameText from '@/app/components/CompanyNameText';
import CompanyLogo from '@/app/components/CompanyLogo';
import axios from 'axios';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getApiBaseUrl } from '@/lib/api';

type WalletSummary = {
  id?: number;
  wallet_no?: string;
  cash_in_hand?: number;
  total_deposited?: number;
  total_handed_over?: number;
  opening_balance?: number;
  status?: string;
  // Cash in hand minus requests still waiting for approval (from the server).
  available_cash?: number;
  pending_deposit_amount?: number;
  pending_handover_amount?: number;
};

type WalletBankAccount = {
  id: number;
  account_name?: string;
  bank_name?: string;
  account_number?: string;
  current_balance?: number;
};

type WalletManager = {
  employee_id: number;
  name: string;
  employee_code?: string;
  branch_id?: number;
  designation?: string;
};

type HeadOfficeOption = {
  branch_id: number;
  branch_name?: string;
  is_main_branch?: boolean;
  managers?: WalletManager[];
};

type WalletDepositHistory = {
  id: number;
  amount?: number;
  deposit_date?: string;
  note?: string | null;
  status?: string;
  approval_note?: string | null;
  approved_at?: string | null;
  bank_account?: {
    account_name?: string;
    bank_name?: string;
  } | null;
};

type WalletCashHandoverHistory = {
  id: number;
  amount?: number;
  handover_date?: string;
  received_by?: string | null;
  note?: string | null;
  status?: string;
  approved_at?: string | null;
  branch_cash_transferred_at?: string | null;
  approval_note?: string | null;
  manager_employee?: {
    first_name?: string;
    last_name?: string;
    employee_code?: string;
  } | null;
};

type PendingWalletDeposit = {
  id: number;
  amount?: number;
  deposit_date?: string;
  note?: string | null;
  employee?: {
    first_name?: string;
    last_name?: string;
    employee_code?: string;
  } | null;
  bank_account?: {
    account_name?: string;
    bank_name?: string;
    account_number?: string;
  } | null;
  // From the server: false when this user may not approve (own request, or not the accountant).
  can_approve?: boolean;
  approval_block_reason?: string | null;
};

type PendingWalletHandover = {
  id: number;
  amount?: number;
  handover_date?: string;
  received_by?: string | null;
  note?: string | null;
  status?: string;
  employee?: {
    first_name?: string;
    last_name?: string;
    employee_code?: string;
  } | null;
  manager_employee?: {
    first_name?: string;
    last_name?: string;
    employee_code?: string;
  } | null;
};

type AuthRole = {
  id?: number;
  name?: string;
};

type AuthUser = {
  id?: number;
  name?: string;
  email?: string;
  role?: string;
  branch_id?: number;
  branch?: {
    name?: string;
  } | null;
  employee?: {
    branch_id?: number;
    branch_name?: string;
    branch?: {
      name?: string;
    } | null;
  } | null;
  designation?: {
    name?: string;
  } | null;
  roles?: AuthRole[];
};

export default function WalletPage() {
  const router = useRouter();
  const apiBaseUrl = getApiBaseUrl();

  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [walletSummary, setWalletSummary] = useState<WalletSummary | null>(null);
  const [walletBankAccounts, setWalletBankAccounts] = useState<WalletBankAccount[]>([]);
  const [walletManagers, setWalletManagers] = useState<WalletManager[]>([]);
  const [headOfficeOptions, setHeadOfficeOptions] = useState<HeadOfficeOption[]>([]);
  const [walletRecentDeposits, setWalletRecentDeposits] = useState<WalletDepositHistory[]>([]);
  const [walletRecentHandovers, setWalletRecentHandovers] = useState<WalletCashHandoverHistory[]>([]);
  const [handoverPage, setHandoverPage] = useState(1);
  const [pendingHandovers, setPendingHandovers] = useState<PendingWalletHandover[]>([]);
  const [pendingDeposits, setPendingDeposits] = useState<PendingWalletDeposit[]>([]);
  const [pendingLoading, setPendingLoading] = useState(false);
  const [pendingBusyKey, setPendingBusyKey] = useState<string | null>(null);
  const [rejectModal, setRejectModal] = useState<{
    open: boolean;
    type: 'handover' | 'deposit';
    handoverId: number | null;
    reason: string;
    saving: boolean;
  }>({
    open: false,
    type: 'handover',
    handoverId: null,
    reason: '',
    saving: false,
  });
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [notificationUnreadCount, setNotificationUnreadCount] = useState(0);
  const [walletNotice, setWalletNotice] = useState<{ open: boolean; title: string; message: string }>({
    open: false,
    title: '',
    message: '',
  });
  const [depositModal, setDepositModal] = useState<{
    open: boolean;
    amount: string;
    bankAccountId: string;
    depositDate: string;
    note: string;
    saving: boolean;
  }>({
    open: false,
    amount: '',
    bankAccountId: '',
    depositDate: new Date().toISOString().slice(0, 10),
    note: '',
    saving: false,
  });
  const [handoverModal, setHandoverModal] = useState<{
    open: boolean;
    handoverTarget: 'branch' | 'head_office';
    targetBranchId: string;
    amount: string;
    managerEmployeeId: string;
    handoverDate: string;
    receivedBy: string;
    note: string;
    saving: boolean;
  }>({
    open: false,
    handoverTarget: 'branch',
    targetBranchId: '',
    amount: '',
    managerEmployeeId: '',
    handoverDate: new Date().toISOString().slice(0, 10),
    receivedBy: '',
    note: '',
    saving: false,
  });
  const [walletMode, setWalletMode] = useState<'employee' | 'company' | 'none'>('none');

  const normalizeText = (value: string) =>
    String(value || '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const isPrivilegedForCompanyWallet = (user: AuthUser | null): boolean => {
    if (!user) return false;
    const roleNames = (user.roles || []).map((role) => normalizeText(String(role?.name || '')));
    const designationName = normalizeText(String(user.designation?.name || ''));
    const directRoleName = normalizeText(String(user.role || ''));
    const sources = [directRoleName, designationName, ...roleNames].filter(Boolean);
    return sources.some((value) => value.includes('admin'));
  };

  const canReviewPendingWalletTransactions = (user: AuthUser | null): boolean => {
    if (!user) return false;

    const roleNames = (user.roles || []).map((role) => normalizeText(String(role?.name || '')));
    const designationName = normalizeText(String(user.designation?.name || ''));
    const directRoleName = normalizeText(String(user.role || ''));
    const sources = [directRoleName, designationName, ...roleNames].filter(Boolean);

    return sources.some((value) =>
      value.includes('admin') ||
      value.includes('accountant') ||
      value.includes('manager') ||
      value.includes('branch manager') ||
      value.includes('bank manager') ||
      value.includes('regional manager')
    );
  };

  const formatLkr = (value: number) =>
    `LKR ${Number(value || 0).toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  const formatDate = (value?: string) => {
    const raw = String(value || '').trim();
    if (!raw) return '-';
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) return raw;
    return parsed.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  };

  const fetchNavContext = async (authToken: string) => {
    try {
      const userResponse = await axios.get(`${apiBaseUrl}/user`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      setAuthUser((userResponse.data || null) as AuthUser | null);
    } catch {
      setAuthUser(null);
    }

    try {
      const notificationResponse = await axios.get(`${apiBaseUrl}/notifications/preview`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      setNotificationUnreadCount(Number(notificationResponse.data?.unread_count || 0));
    } catch {
      setNotificationUnreadCount(0);
    }
  };

  const getHandoverBadge = (row: WalletCashHandoverHistory) => {
    const status = String(row.status || '').trim().toLowerCase();
    if (status === 'approved' && row.branch_cash_transferred_at) {
      return { label: 'Complete', className: 'border-emerald-200 bg-emerald-50 text-emerald-700' };
    }
    if (status === 'approved') {
      return { label: 'Received · waiting for accountant', className: 'border-sky-200 bg-sky-50 text-sky-700' };
    }
    if (status === 'pending') {
      return { label: 'Waiting for manager', className: 'border-amber-200 bg-amber-50 text-amber-700' };
    }
    if (status === 'rejected') {
      return { label: 'Rejected', className: 'border-rose-200 bg-rose-50 text-rose-700' };
    }
    return { label: 'Draft', className: 'border-slate-200 bg-slate-50 text-slate-600' };
  };

  const getDepositBadge = (row: WalletDepositHistory) => {
    const status = String(row.status || '').trim().toLowerCase();
    if (status === 'approved') {
      return { label: 'Added to bank', className: 'border-emerald-200 bg-emerald-50 text-emerald-700' };
    }
    if (status === 'rejected') {
      return { label: 'Rejected', className: 'border-rose-200 bg-rose-50 text-rose-700' };
    }
    return { label: 'Waiting for accountant', className: 'border-amber-200 bg-amber-50 text-amber-700' };
  };

  const fetchWalletData = async (authToken: string) => {
    setLoading(true);
    try {
      const walletResponse = await axios.get(`${apiBaseUrl}/hr/wallet/my`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });

      const walletData = (walletResponse.data?.wallet || null) as WalletSummary | null;
      setWalletSummary(
        walletData
          ? {
              ...walletData,
              available_cash:
                walletResponse.data?.available_cash !== undefined ? Number(walletResponse.data.available_cash) : undefined,
              pending_deposit_amount: Number(walletResponse.data?.pending?.deposit_amount || 0),
              pending_handover_amount: Number(walletResponse.data?.pending?.handover_amount || 0),
            }
          : null
      );
      setWalletMode('employee');
      setWalletBankAccounts(
        Array.isArray(walletResponse.data?.bank_accounts)
          ? (walletResponse.data.bank_accounts as WalletBankAccount[])
          : []
      );
      setWalletManagers(
        Array.isArray(walletResponse.data?.managers)
          ? (walletResponse.data.managers as WalletManager[])
          : []
      );
      setHeadOfficeOptions(
        Array.isArray(walletResponse.data?.head_office_options)
          ? (walletResponse.data.head_office_options as HeadOfficeOption[])
          : []
      );
      setWalletRecentDeposits(
        Array.isArray(walletResponse.data?.recent_deposits)
          ? (walletResponse.data.recent_deposits as WalletDepositHistory[])
          : []
      );
      setWalletRecentHandovers(
        Array.isArray(walletResponse.data?.recent_handovers)
          ? (walletResponse.data.recent_handovers as WalletCashHandoverHistory[])
          : []
      );

      void fetchPendingHandovers(authToken, true);
    } catch (error: unknown) {
      try {
        const userResponse = await axios.get(`${apiBaseUrl}/user`, {
          headers: { Authorization: `Bearer ${authToken}` },
        });

        const user = (userResponse.data || null) as AuthUser | null;
        const branchId = Number(user?.branch_id || user?.employee?.branch_id || 0);
        const canUseCompanyWallet = branchId > 0 && isPrivilegedForCompanyWallet(user);

        if (!canUseCompanyWallet) {
          throw error;
        }

        const accountResponse = await axios.get(`${apiBaseUrl}/companies/${branchId}/accounts`, {
          headers: { Authorization: `Bearer ${authToken}` },
        });

        const summary = accountResponse.data?.summary || {};
        const main = summary?.main || null;
        const totalCurrentBalance = Number(summary?.total_current_balance || 0);

        setWalletMode('company');
        setWalletSummary({
          id: Number(main?.id || 0) || undefined,
          wallet_no: `CW${String(branchId).padStart(6, '0')}`,
          cash_in_hand: totalCurrentBalance > 0 ? totalCurrentBalance : Number(main?.current_balance || 0),
          total_deposited: 0,
          total_handed_over: 0,
          opening_balance: Number(main?.opening_balance || 0),
          status: main ? 'active' : 'inactive',
        });
        setWalletBankAccounts(Array.isArray(summary?.banks) ? (summary.banks as WalletBankAccount[]) : []);
        setWalletManagers([]);
        setHeadOfficeOptions([]);
        setWalletRecentDeposits([]);
        setWalletRecentHandovers([]);
        if (canReviewPendingWalletTransactions(user)) {
          void fetchPendingHandovers(authToken, true);
        } else {
          setPendingHandovers([]);
          setPendingDeposits([]);
        }
      } catch {
        const message =
          axios.isAxiosError(error) && typeof error.response?.data?.message === 'string'
            ? error.response.data.message
            : 'Failed to load wallet details.';
        setWalletMode('none');
        setWalletSummary(null);
        setWalletBankAccounts([]);
        setWalletManagers([]);
        setHeadOfficeOptions([]);
        setWalletRecentDeposits([]);
        setWalletRecentHandovers([]);
        setPendingHandovers([]);
        setPendingDeposits([]);
        setWalletNotice({ open: true, title: 'Wallet', message });
      }
    } finally {
      setLoading(false);
    }
  };

  const fetchPendingHandovers = async (authToken: string, silent = false) => {
    if (!silent) {
      setPendingLoading(true);
    }

    try {
      const response = await axios.get(`${apiBaseUrl}/hr/wallet/pending-transactions`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });

      setPendingHandovers(
        Array.isArray(response.data?.handovers) ? (response.data.handovers as PendingWalletHandover[]) : []
      );
      setPendingDeposits(
        Array.isArray(response.data?.deposits) ? (response.data.deposits as PendingWalletDeposit[]) : []
      );
    } catch {
      setPendingHandovers([]);
      setPendingDeposits([]);
    } finally {
      setPendingLoading(false);
    }
  };

  const approvePendingHandover = async (id: number) => {
    if (!token) return;

    const key = `handover-${id}`;
    try {
      setPendingBusyKey(key);
      await axios.post(
        `${apiBaseUrl}/hr/wallet/pending-transactions/handover/${id}/approve`,
        {},
        { headers: { Authorization: `Bearer ${token}` } }
      );

      // The cash is now in the manager's wallet. Moving it into the branch Cash / Main account is
      // done by the accountant on Accounting > Payment Receive & Transfer.
      setWalletNotice({
        open: true,
        title: 'Success',
        message:
          'Handover accepted. The cash is now in your wallet. The accountant will move it into the branch Cash / Main account.',
      });
      await fetchWalletData(token);
      await fetchPendingHandovers(token, true);
    } catch (error: unknown) {
      const message =
        axios.isAxiosError(error) && typeof error.response?.data?.message === 'string'
          ? error.response?.data?.message
          : 'Failed to approve handover request.';
      setWalletNotice({ open: true, title: 'Approval Error', message });
    } finally {
      setPendingBusyKey(null);
    }
  };

  const approvePendingDeposit = async (id: number) => {
    if (!token) return;

    const key = `deposit-${id}`;
    try {
      setPendingBusyKey(key);
      const response = await axios.post(
        `${apiBaseUrl}/hr/wallet/pending-transactions/deposit/${id}/approve`,
        {},
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setWalletNotice({
        open: true,
        title: 'Success',
        message: response.data?.message
          ? `${response.data.message} The amount is now added to the bank account.`
          : 'Deposit approved. The amount is now added to the bank account.',
      });
      await fetchWalletData(token);
      await fetchPendingHandovers(token, true);
    } catch (error: unknown) {
      const message =
        axios.isAxiosError(error) && typeof error.response?.data?.message === 'string'
          ? error.response?.data?.message
          : 'Failed to approve the deposit.';
      setWalletNotice({ open: true, title: 'Approval Error', message });
    } finally {
      setPendingBusyKey(null);
    }
  };

  const openRejectModal = (handoverId: number, type: 'handover' | 'deposit' = 'handover') => {
    setRejectModal({
      open: true,
      type,
      handoverId,
      reason: '',
      saving: false,
    });
  };

  const closeRejectModal = () => {
    if (rejectModal.saving) return;
    setRejectModal({
      open: false,
      type: 'handover',
      handoverId: null,
      reason: '',
      saving: false,
    });
  };

  const rejectPendingHandover = async () => {
    if (!token || !rejectModal.handoverId) return;

    const reason = rejectModal.reason.trim();
    if (!reason) {
      setWalletNotice({ open: true, title: 'Validation', message: 'Please enter a reason for rejection.' });
      return;
    }

    const key = `${rejectModal.type}-reject-${rejectModal.handoverId}`;
    try {
      setRejectModal((prev) => ({ ...prev, saving: true }));
      setPendingBusyKey(key);

      const response = await axios.post(
        `${apiBaseUrl}/hr/wallet/pending-transactions/${rejectModal.type}/${rejectModal.handoverId}/reject`,
        { rejection_reason: reason },
        { headers: { Authorization: `Bearer ${token}` } }
      );

      setWalletNotice({
        open: true,
        title: 'Rejected',
        message:
          response.data?.message ||
          (rejectModal.type === 'deposit' ? 'Deposit rejected. The cash stays in the wallet.' : 'Handover request rejected successfully.'),
      });

      closeRejectModal();
      await fetchWalletData(token);
      await fetchPendingHandovers(token, true);
    } catch (error: unknown) {
      const message =
        axios.isAxiosError(error) && typeof error.response?.data?.message === 'string'
          ? error.response?.data?.message
          : 'Failed to reject handover request.';
      setWalletNotice({ open: true, title: 'Reject Error', message });
      setRejectModal((prev) => ({ ...prev, saving: false }));
    } finally {
      setPendingBusyKey(null);
    }
  };

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
      return;
    }

    setToken(storedToken);
    void fetchNavContext(storedToken);
    void fetchWalletData(storedToken);
  }, [router]);

  const displayName = String(authUser?.name || authUser?.email || 'User').trim();
  const firstRoleName =
    authUser?.roles?.find((role) => String(role?.name || '').trim())?.name ||
    authUser?.designation?.name ||
    authUser?.role ||
    'User';
  const primaryRoleName = String(firstRoleName || 'User').trim();
  const resolvedBranchName = String(
    authUser?.branch?.name || authUser?.employee?.branch?.name || authUser?.employee?.branch_name || ''
  ).trim();
  const resolvedBranchId = Number(authUser?.branch_id || authUser?.employee?.branch_id || 0);
  const branchBadgeLabel = resolvedBranchName || (resolvedBranchId > 0 ? `Branch #${resolvedBranchId}` : 'No Branch');
  const walletPreviewBalance = Number(walletSummary?.cash_in_hand ?? 0);
  const walletPreviewHasWallet = Boolean(walletSummary?.wallet_no);
  const walletPreviewNo = String(walletSummary?.wallet_no || '-');
  const canReviewPending = canReviewPendingWalletTransactions(authUser);
  // The accountant's own bank deposits go straight to the bank (the server decides; this only changes the text).
  const isAccountantUser = [
    String(authUser?.role || ''),
    String(authUser?.designation?.name || ''),
    ...(authUser?.roles || []).map((role) => String(role?.name || '')),
  ].some((value) => value.toLowerCase().includes('accountant'));
  const selectedHeadOffice = headOfficeOptions.find(
    (row) => String(row.branch_id) === String(handoverModal.targetBranchId)
  );
  const availableHandoverManagers =
    handoverModal.handoverTarget === 'head_office'
      ? (selectedHeadOffice?.managers || [])
      : walletManagers;

  const handleLogout = () => {
    localStorage.removeItem('token');
    router.push('/');
  };

  const cashInHand = Number(walletSummary?.cash_in_hand ?? 0);
  const totalDeposited = Number(walletSummary?.total_deposited ?? 0);
  const totalHandedOver = Number(walletSummary?.total_handed_over ?? 0);
  const hasWallet = Boolean(walletSummary?.wallet_no);
  const portfolioTotal = Math.max(cashInHand + totalDeposited + totalHandedOver, 1);
  const cashShare = Math.min((cashInHand / portfolioTotal) * 100, 100);
  const depositShare = Math.min((totalDeposited / portfolioTotal) * 100, 100);
  const handoverShare = Math.min((totalHandedOver / portfolioTotal) * 100, 100);
  const pendingApprovalAmount =
    Number(walletSummary?.pending_deposit_amount || 0) + Number(walletSummary?.pending_handover_amount || 0);
  // Cash that can still go into a new request (the server checks the same rule).
  const availableCash = walletSummary?.available_cash !== undefined ? Number(walletSummary.available_cash) : cashInHand;
  const totalBankBalance = walletBankAccounts.reduce((sum, row) => sum + Number(row.current_balance || 0), 0);

  const recentDepositBars = walletRecentDeposits.slice(0, 6);
  const maxDepositBarAmount = Math.max(
    1,
    ...recentDepositBars.map((row) => Number(row.amount || 0))
  );
  const recentHandoverBars = walletRecentHandovers.slice(0, 6);
  const maxHandoverBarAmount = Math.max(
    1,
    ...recentHandoverBars.map((row) => Number(row.amount || 0))
  );
  const handoversPerPage = 5;
  const totalHandoverPages = Math.max(1, Math.ceil(walletRecentHandovers.length / handoversPerPage));
  const pagedHandoverStart = (handoverPage - 1) * handoversPerPage;
  const pagedHandoverEnd = pagedHandoverStart + handoversPerPage;
  const pagedRecentHandovers = walletRecentHandovers.slice(pagedHandoverStart, pagedHandoverEnd);

  useEffect(() => {
    if (handoverPage > totalHandoverPages) {
      setHandoverPage(totalHandoverPages);
    }
  }, [handoverPage, totalHandoverPages]);

  const openDepositModal = () => {
    const defaultBankId = walletBankAccounts[0]?.id ? String(walletBankAccounts[0].id) : '';
    setDepositModal({
      open: true,
      amount: '',
      bankAccountId: defaultBankId,
      depositDate: new Date().toISOString().slice(0, 10),
      note: '',
      saving: false,
    });
  };

  const closeDepositModal = () => {
    if (depositModal.saving) return;
    setDepositModal((prev) => ({ ...prev, open: false }));
  };

  const openHandoverModal = () => {
    const defaultHeadOfficeBranchId = headOfficeOptions[0]?.branch_id ? String(headOfficeOptions[0].branch_id) : '';
    const defaultHeadOfficeManagers = headOfficeOptions[0]?.managers || [];
    const defaultManagerId = walletManagers[0]?.employee_id ? String(walletManagers[0].employee_id) : '';
    const fallbackHeadOfficeManagerId = defaultHeadOfficeManagers[0]?.employee_id
      ? String(defaultHeadOfficeManagers[0].employee_id)
      : '';
    const roleSource = normalizeText(
      `${authUser?.role || ''} ${authUser?.designation?.name || ''} ${(authUser?.roles || []).map((r) => r.name || '').join(' ')}`
    );
    const shouldDefaultToHeadOffice =
      headOfficeOptions.length > 0 &&
      (roleSource.includes('branch manager') || roleSource.includes('bank manager') || roleSource.includes('manager'));

    setHandoverModal({
      open: true,
      handoverTarget: shouldDefaultToHeadOffice ? 'head_office' : 'branch',
      targetBranchId: defaultHeadOfficeBranchId,
      amount: '',
      managerEmployeeId: shouldDefaultToHeadOffice
        ? fallbackHeadOfficeManagerId
        : (defaultManagerId || fallbackHeadOfficeManagerId),
      handoverDate: new Date().toISOString().slice(0, 10),
      receivedBy: shouldDefaultToHeadOffice ? (defaultHeadOfficeManagers[0]?.name || '') : '',
      note: '',
      saving: false,
    });
  };

  const closeHandoverModal = () => {
    if (handoverModal.saving) return;
    setHandoverModal((prev) => ({ ...prev, open: false }));
  };

  const submitWalletDeposit = async () => {
    const amount = Number(depositModal.amount || 0);
    const bankAccountId = Number(depositModal.bankAccountId || 0);

    if (amount <= 0) {
      setWalletNotice({ open: true, title: 'Validation', message: 'Please enter a valid deposit amount.' });
      return;
    }
    if (amount > availableCash) {
      setWalletNotice({
        open: true,
        title: 'Validation',
        message: `Deposit amount cannot be more than the cash you can still use (${formatLkr(Math.max(availableCash, 0))}). Cash already in waiting requests is not counted.`,
      });
      return;
    }
    if (bankAccountId <= 0) {
      setWalletNotice({ open: true, title: 'Validation', message: 'Please select a branch bank account.' });
      return;
    }

    try {
      setDepositModal((prev) => ({ ...prev, saving: true }));
      const response = await axios.post(
        `${apiBaseUrl}/hr/wallet/my/deposit-bank`,
        {
          amount,
          bank_account_id: bankAccountId,
          deposit_date: depositModal.depositDate,
          note: depositModal.note.trim() || undefined,
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );

      await fetchWalletData(token);
      setWalletNotice({
        open: true,
        title: 'Success',
        message: response.data?.message || 'Wallet deposit posted successfully.',
      });
      setDepositModal((prev) => ({ ...prev, open: false, saving: false }));
    } catch (error: unknown) {
      const message =
        axios.isAxiosError(error) && typeof error.response?.data?.message === 'string'
          ? error.response?.data?.message
          : 'Failed to deposit wallet amount to bank. Please try again.';
      setWalletNotice({ open: true, title: 'Deposit Error', message });
      setDepositModal((prev) => ({ ...prev, saving: false }));
    }
  };

  const submitWalletHandover = async () => {
    const amount = Number(handoverModal.amount || 0);
    const managerEmployeeId = Number(handoverModal.managerEmployeeId || 0);
    const targetBranchId = Number(handoverModal.targetBranchId || 0);

    if (amount <= 0) {
      setWalletNotice({ open: true, title: 'Validation', message: 'Please enter a valid handover amount.' });
      return;
    }
    if (amount > availableCash) {
      setWalletNotice({
        open: true,
        title: 'Validation',
        message: `Handover amount cannot be more than the cash you can still use (${formatLkr(Math.max(availableCash, 0))}). Cash already in waiting requests is not counted.`,
      });
      return;
    }
    if (managerEmployeeId <= 0) {
      setWalletNotice({ open: true, title: 'Validation', message: 'Please select a manager.' });
      return;
    }
    if (handoverModal.handoverTarget === 'head_office' && targetBranchId <= 0) {
      setWalletNotice({ open: true, title: 'Validation', message: 'Please select a head office destination.' });
      return;
    }

    try {
      setHandoverModal((prev) => ({ ...prev, saving: true }));
      const response = await axios.post(
        `${apiBaseUrl}/hr/wallet/my/cash-handover`,
        {
          amount,
          manager_employee_id: managerEmployeeId,
          handover_target: handoverModal.handoverTarget,
          target_branch_id: handoverModal.handoverTarget === 'head_office' ? targetBranchId : undefined,
          handover_date: handoverModal.handoverDate,
          received_by: handoverModal.receivedBy.trim() || undefined,
          note: handoverModal.note.trim() || undefined,
        },
        { headers: { Authorization: `Bearer ${token}` } }
      );

      await fetchWalletData(token);
      setWalletNotice({
        open: true,
        title: 'Success',
        message: response.data?.message || 'Cash handover posted successfully.',
      });
      setHandoverModal((prev) => ({ ...prev, open: false, saving: false }));
    } catch (error: unknown) {
      const message =
        axios.isAxiosError(error) && typeof error.response?.data?.message === 'string'
          ? error.response?.data?.message
          : 'Failed to complete cash handover. Please try again.';
      setWalletNotice({ open: true, title: 'Handover Error', message });
      setHandoverModal((prev) => ({ ...prev, saving: false }));
    }
  };

  return (
    <div className="relative min-h-screen overflow-hidden bg-[radial-gradient(circle_at_15%_20%,rgba(16,185,129,0.14),transparent_40%),radial-gradient(circle_at_85%_12%,rgba(6,182,212,0.16),transparent_42%),linear-gradient(120deg,#f8fafc_0%,#f0fdfa_55%,#ecfeff_100%)] p-4 sm:p-6 lg:p-8">
      
      
      <div className="pointer-events-none absolute inset-0 opacity-[0.16]" style={{ backgroundImage: 'linear-gradient(rgba(15,23,42,0.09) 1px, transparent 1px), linear-gradient(90deg, rgba(15,23,42,0.08) 1px, transparent 1px)', backgroundSize: '28px 28px' }} />

      <nav className="relative z-20 mb-6 rounded-2xl border border-white/70 bg-white shadow-lg">
        <div className="mx-auto max-w-none px-4 sm:px-6">
          <div className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center">
              <div className="flex items-center space-x-3">
                <CompanyLogo className="h-9 w-9 rounded-md" />
                <h1 className="max-w-[180px] truncate text-base font-bold text-slate-900 sm:max-w-none sm:text-xl">
                  <CompanyNameText />
                </h1>
              </div>
            </div>

            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:justify-end sm:gap-3">
              <div className="hidden items-center space-x-2 text-xs text-gray-600 sm:flex sm:text-sm">
                <div className="h-2 w-2 animate-pulse rounded-full bg-green-500" />
                <span>System Online</span>
              </div>

              <div className="hidden items-center rounded-full border border-sky-100 bg-sky-50/80 px-3 py-1.5 text-xs font-semibold text-sky-900 sm:flex">
                <span className="mr-1.5 inline-flex h-2 w-2 rounded-full bg-sky-500" />
                {branchBadgeLabel}
              </div>

              <div className="hidden items-center rounded-full border border-red-100 bg-white px-3 py-1.5 text-left sm:flex">
                <div className="leading-tight">
                  <p className="text-xs font-semibold text-slate-900">{displayName}</p>
                  <p className="text-[11px] font-medium text-slate-500">{primaryRoleName}</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => router.push('/dashboard/action-center')}
                className="flex w-full items-center gap-2 rounded-full border border-amber-200 bg-amber-50/90 px-3 py-1.5 text-left transition hover:bg-amber-100 sm:w-auto"
              >
                <span className="text-sm">🔔</span>
                <span className="text-xs font-semibold text-amber-800">Action Center</span>
                <span className="rounded-full bg-amber-200 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                  {notificationUnreadCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => router.push('/dashboard/wallet')}
                className="flex w-full items-center rounded-full border border-emerald-200 bg-emerald-50/90 px-3 py-1.5 text-left transition hover:bg-emerald-100 sm:w-auto"
              >
                <div className="leading-tight">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-emerald-700">Wallet Preview</p>
                  <p className="text-xs font-semibold text-emerald-900">{formatLkr(walletPreviewBalance)}</p>
                  <p className="text-[11px] font-medium text-emerald-700">Wallet No: {walletPreviewHasWallet ? walletPreviewNo : 'Not created'}</p>
                </div>
              </button>

              <button
                onClick={handleLogout}
                className="inline-flex w-full items-center justify-center rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700 sm:w-auto"
              >
                Logout
              </button>
            </div>
          </div>
        </div>
      </nav>

      <div className="relative mx-auto max-w-none space-y-6">
        <div className="relative overflow-hidden rounded-xl border border-white/80 bg-white p-5 shadow-md sm:p-7">
          
          
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                Wallet Command Deck
              </p>
              <h1 className="mt-3 text-2xl font-bold text-slate-900 sm:text-3xl">
                {walletMode === 'company' ? 'Company Wallet' : 'Employee Wallet'}
              </h1>
              <p className="mt-1 text-sm text-slate-600">
                {walletMode === 'company'
                  ? 'View company fund available in the main company account.'
                  : 'Track balance, bank deposits, and cash handovers in one place.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="rounded-xl border border-emerald-100 bg-emerald-50/80 px-3 py-2 text-xs text-emerald-800">
                <p className="font-semibold">Cash</p>
                <p>{formatLkr(cashInHand)}</p>
              </div>
              <div className="rounded-xl border border-cyan-100 bg-cyan-50/80 px-3 py-2 text-xs text-cyan-800">
                <p className="font-semibold">Bank</p>
                <p>{formatLkr(totalBankBalance)}</p>
              </div>
              <button
                onClick={() => router.push('/dashboard')}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm transition hover:-translate-y-0.5 hover:bg-slate-100"
              >
                Back to Dashboard
              </button>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="rounded-2xl border border-white/80 bg-white p-10 text-center text-slate-500 shadow-lg">
            Loading wallet...
          </div>
        ) : !hasWallet ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-900 shadow-sm">
            No wallet is linked to this account yet.
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-2xl border border-emerald-100 bg-emerald-50 p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                <p className="text-xs uppercase tracking-wide text-emerald-700">Wallet No</p>
                <p className="mt-2 text-sm font-semibold text-slate-900">{walletSummary?.wallet_no || '-'}</p>
              </div>
              <div className="rounded-2xl border border-emerald-100 bg-emerald-50 p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                <p className="text-xs uppercase tracking-wide text-emerald-700">Cash In Hand</p>
                <p className="mt-2 text-lg font-bold text-emerald-800">{formatLkr(cashInHand)}</p>
              </div>
              <div className="rounded-2xl border border-cyan-100 bg-cyan-50 p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                <p className="text-xs uppercase tracking-wide text-cyan-700">Total Deposited</p>
                <p className="mt-2 text-lg font-bold text-cyan-800">{formatLkr(totalDeposited)}</p>
              </div>
              <div className="rounded-2xl border border-amber-100 bg-amber-50 p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                <p className="text-xs uppercase tracking-wide text-amber-700">Total Handed Over</p>
                <p className="mt-2 text-lg font-bold text-amber-800">{formatLkr(totalHandedOver)}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 xl:grid-cols-5">
              <div className="relative overflow-hidden rounded-xl border border-emerald-100 bg-emerald-900 p-6 text-white shadow-md xl:col-span-2">
                <div className="pointer-events-none absolute -right-12 -top-12 h-36 w-36 rounded-full bg-white/10" />
                <div className="pointer-events-none absolute -left-10 bottom-6 h-24 w-24 rounded-full bg-white/10" />
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-100/90">Cash Vault</p>
                <p className="mt-2 text-3xl font-black tracking-tight">{formatLkr(cashInHand)}</p>
                <p className="mt-2 text-sm text-emerald-50/90">
                  Ready cash available now for field collection operations and immediate movements.
                </p>
                <div className="mt-5 grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-white/15 bg-white/10 p-3">
                    <p className="text-[11px] uppercase tracking-wide text-emerald-100">Opening</p>
                    <p className="mt-1 text-sm font-semibold">{formatLkr(Number(walletSummary?.opening_balance || 0))}</p>
                  </div>
                  <div className="rounded-xl border border-white/15 bg-white/10 p-3">
                    <p className="text-[11px] uppercase tracking-wide text-emerald-100">Status</p>
                    <p className="mt-1 text-sm font-semibold capitalize">{walletSummary?.status || 'active'}</p>
                  </div>
                </div>
                {pendingApprovalAmount > 0 ? (
                  <div className="mt-3 rounded-xl border border-amber-300/40 bg-amber-400/15 p-3">
                    <p className="text-[11px] uppercase tracking-wide text-amber-100">Waiting for approval</p>
                    <p className="mt-1 text-sm font-semibold">{formatLkr(pendingApprovalAmount)}</p>
                    <p className="mt-1 text-xs text-emerald-50/90">
                      This cash leaves the wallet only after approval. You can still use {formatLkr(Math.max(availableCash, 0))}.
                    </p>
                  </div>
                ) : null}
              </div>

              <div className="rounded-xl border border-cyan-100 bg-white p-6 shadow-lg xl:col-span-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">Bank Accounts</h3>
                    <p className="mt-1 text-xs text-slate-500">Linked branch/company bank accounts and live balances.</p>
                  </div>
                  <div className="rounded-xl border border-cyan-100 bg-cyan-50 px-3 py-2 text-right">
                    <p className="text-[11px] uppercase tracking-wide text-cyan-700">Total Bank Balance</p>
                    <p className="text-sm font-bold text-cyan-800">{formatLkr(totalBankBalance)}</p>
                  </div>
                </div>

                {walletBankAccounts.length === 0 ? (
                  <div className="mt-4 rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
                    No bank account is connected to this wallet yet.
                  </div>
                ) : (
                  <div className="mt-4 space-y-3">
                    {walletBankAccounts.map((account) => (
                      <div
                        key={account.id}
                        className="group rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 transition hover:-translate-y-0.5 hover:border-cyan-200 hover:shadow-md"
                      >
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                          <div>
                            <p className="text-sm font-semibold text-slate-900">{account.account_name || 'Bank Account'}</p>
                            <p className="text-xs text-slate-500">
                              {account.bank_name || 'Unknown bank'}
                              {account.account_number ? ` | ${account.account_number}` : ''}
                            </p>
                          </div>
                          <div className="rounded-lg border border-cyan-100 bg-cyan-50 px-3 py-1.5 text-sm font-bold text-cyan-800">
                            {formatLkr(Number(account.current_balance || 0))}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {walletMode === 'employee' && (
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
              <div className="rounded-2xl border border-white/80 bg-white p-5 shadow-lg xl:col-span-1">
                <h3 className="text-sm font-semibold text-slate-900">Wallet Distribution</h3>
                <p className="mt-1 text-xs text-slate-500">Visual split of current wallet movement.</p>
                <div className="mt-5 space-y-4">
                  <div>
                    <div className="mb-1 flex items-center justify-between text-xs font-medium text-emerald-700">
                      <span>Cash In Hand</span>
                      <span>{cashShare.toFixed(1)}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-emerald-100">
                      <div className="h-2 rounded-full bg-emerald-500" style={{ width: `${cashShare}%` }} />
                    </div>
                  </div>
                  <div>
                    <div className="mb-1 flex items-center justify-between text-xs font-medium text-cyan-700">
                      <span>Total Deposited</span>
                      <span>{depositShare.toFixed(1)}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-cyan-100">
                      <div className="h-2 rounded-full bg-cyan-500" style={{ width: `${depositShare}%` }} />
                    </div>
                  </div>
                  <div>
                    <div className="mb-1 flex items-center justify-between text-xs font-medium text-amber-700">
                      <span>Total Handed Over</span>
                      <span>{handoverShare.toFixed(1)}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-amber-100">
                      <div className="h-2 rounded-full bg-amber-500" style={{ width: `${handoverShare}%` }} />
                    </div>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-white/80 bg-white p-5 shadow-lg xl:col-span-1">
                <h3 className="text-sm font-semibold text-slate-900">Recent Deposits Graph</h3>
                <p className="mt-1 text-xs text-slate-500">Last six deposit transactions.</p>
                <div className="mt-4 flex h-36 items-end gap-2">
                  {recentDepositBars.length === 0 ? (
                    <p className="text-sm text-slate-500">No deposit data.</p>
                  ) : (
                    recentDepositBars.map((row) => {
                      const value = Number(row.amount || 0);
                      const heightPct = Math.max((value / maxDepositBarAmount) * 100, 8);
                      return (
                        <div key={`dep-bar-${row.id}`} className="flex flex-1 flex-col items-center">
                          <div
                            className="w-full rounded-t-md bg-cyan-500"
                            style={{ height: `${heightPct}%` }}
                            title={`${formatDate(row.deposit_date)} - ${formatLkr(value)}`}
                          />
                          <span className="mt-2 text-[10px] font-medium text-slate-500">{formatDate(row.deposit_date)}</span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-white/80 bg-white p-5 shadow-lg xl:col-span-1">
                <h3 className="text-sm font-semibold text-slate-900">Recent Handovers Graph</h3>
                <p className="mt-1 text-xs text-slate-500">Last six cash handovers.</p>
                <div className="mt-4 flex h-36 items-end gap-2">
                  {recentHandoverBars.length === 0 ? (
                    <p className="text-sm text-slate-500">No handover data.</p>
                  ) : (
                    recentHandoverBars.map((row) => {
                      const value = Number(row.amount || 0);
                      const heightPct = Math.max((value / maxHandoverBarAmount) * 100, 8);
                      return (
                        <div key={`han-bar-${row.id}`} className="flex flex-1 flex-col items-center">
                          <div
                            className="w-full rounded-t-md bg-amber-500"
                            style={{ height: `${heightPct}%` }}
                            title={`${formatDate(row.handover_date)} - ${formatLkr(value)}`}
                          />
                          <span className="mt-2 text-[10px] font-medium text-slate-500">{formatDate(row.handover_date)}</span>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
            )}

            {walletMode === 'employee' ? (
              <div className="flex flex-wrap gap-3 rounded-2xl border border-white/80 bg-white p-4 shadow-sm">
                <button
                  onClick={openDepositModal}
                  className="rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-white shadow transition hover:-translate-y-0.5 hover:bg-emerald-600"
                >
                  Deposit to Bank
                </button>
                <button
                  onClick={openHandoverModal}
                  className="rounded-xl bg-amber-500 px-4 py-2 text-sm font-semibold text-white shadow transition hover:-translate-y-0.5 hover:bg-amber-600"
                >
                  Cash Handover
                </button>
              </div>
            ) : (
              <div className="rounded-2xl border border-cyan-100 bg-cyan-50 px-4 py-3 text-sm text-cyan-900">
                Company wallet view is enabled for this login. Use Company Accounting tab to add or manage company funds.
              </div>
            )}

            {walletMode !== 'none' && canReviewPending && (
              <div className="overflow-hidden rounded-2xl border border-amber-100 bg-white shadow-lg">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-100 bg-amber-50/70 px-5 py-4">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-900">Requests Waiting for Your Acceptance</h4>
                    <p className="mt-1 text-xs text-slate-600">
                      Bank deposits waiting for the accountant, and cash handovers routed to your office.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void fetchPendingHandovers(token)}
                    disabled={pendingLoading}
                    className="rounded-lg border border-amber-200 bg-white px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-60"
                  >
                    {pendingLoading ? 'Refreshing...' : 'Refresh'}
                  </button>
                </div>

                {!pendingLoading && pendingDeposits.length > 0 ? (
                  <div className="overflow-x-auto border-b border-amber-100">
                    <p className="px-5 pt-4 text-xs font-semibold uppercase tracking-wide text-emerald-800">
                      Bank deposits · the bank balance changes only after the accountant approves
                    </p>
                    <table className="mt-2 min-w-full text-sm text-left text-slate-700">
                      <thead className="bg-slate-50/80 text-xs uppercase tracking-wide text-slate-600">
                        <tr>
                          <th className="px-5 py-3 font-semibold">Date</th>
                          <th className="px-5 py-3 font-semibold">Requested By</th>
                          <th className="px-5 py-3 font-semibold">Bank Account</th>
                          <th className="px-5 py-3 text-right font-semibold">Amount</th>
                          <th className="px-5 py-3 font-semibold">Note</th>
                          <th className="px-5 py-3 text-right font-semibold">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pendingDeposits.map((row) => {
                          const requesterName = row.employee
                            ? `${row.employee.first_name || ''} ${row.employee.last_name || ''}`.trim() || '-'
                            : '-';
                          const busy = pendingBusyKey === `deposit-${row.id}` || pendingBusyKey === `deposit-reject-${row.id}`;

                          return (
                            <tr key={`pending-deposit-${row.id}`} className="border-t border-slate-100 hover:bg-slate-50/70">
                              <td className="px-5 py-3">{formatDate(row.deposit_date)}</td>
                              <td className="px-5 py-3">
                                <div className="font-medium text-slate-900">{requesterName}</div>
                                <div className="text-xs text-slate-500">{row.employee?.employee_code || ''}</div>
                              </td>
                              <td className="px-5 py-3">
                                <div className="font-medium text-slate-900">{row.bank_account?.account_name || '-'}</div>
                                <div className="text-xs text-slate-500">
                                  {[row.bank_account?.bank_name, row.bank_account?.account_number].filter(Boolean).join(' | ')}
                                </div>
                              </td>
                              <td className="px-5 py-3 text-right font-semibold text-slate-900">{formatLkr(Number(row.amount || 0))}</td>
                              <td className="px-5 py-3 text-slate-600">{row.note || '-'}</td>
                              <td className="px-5 py-3 text-right">
                                {row.can_approve === false ? (
                                  <p className="ml-auto max-w-[240px] text-xs font-medium text-amber-700">
                                    {row.approval_block_reason || 'Waiting for the accountant.'}
                                  </p>
                                ) : (
                                  <div className="flex justify-end gap-2">
                                    <button
                                      type="button"
                                      onClick={() => openRejectModal(row.id, 'deposit')}
                                      disabled={busy || rejectModal.saving}
                                      className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                                    >
                                      Reject
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void approvePendingDeposit(row.id)}
                                      disabled={busy || rejectModal.saving}
                                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow hover:bg-emerald-700 disabled:opacity-60"
                                    >
                                      {pendingBusyKey === `deposit-${row.id}` ? 'Approving...' : 'Approve'}
                                    </button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : null}

                {pendingLoading ? (
                  <p className="px-5 py-6 text-sm text-slate-500">Loading pending requests...</p>
                ) : pendingHandovers.length === 0 ? (
                  <p className="px-5 py-6 text-sm text-slate-500">
                    {pendingDeposits.length > 0 ? 'No pending cash handover requests right now.' : 'No requests waiting right now.'}
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-sm text-left text-slate-700">
                      <thead className="bg-slate-50/80 text-xs uppercase tracking-wide text-slate-600">
                        <tr>
                          <th className="px-5 py-3 font-semibold">Date</th>
                          <th className="px-5 py-3 font-semibold">Requested By</th>
                          <th className="px-5 py-3 font-semibold">Received By</th>
                          <th className="px-5 py-3 text-right font-semibold">Amount</th>
                          <th className="px-5 py-3 font-semibold">Note</th>
                          <th className="px-5 py-3 text-right font-semibold">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pendingHandovers.map((row) => {
                          const requesterName = row.employee
                            ? `${row.employee.first_name || ''} ${row.employee.last_name || ''}`.trim() || '-'
                            : '-';
                          const busy = pendingBusyKey === `handover-${row.id}`;

                          return (
                            <tr key={`pending-handover-${row.id}`} className="border-t border-slate-100 hover:bg-slate-50/70">
                              <td className="px-5 py-3">{formatDate(row.handover_date)}</td>
                              <td className="px-5 py-3">
                                <div className="font-medium text-slate-900">{requesterName}</div>
                                <div className="text-xs text-slate-500">{row.employee?.employee_code || ''}</div>
                              </td>
                              <td className="px-5 py-3 text-slate-700">{row.received_by || '-'}</td>
                              <td className="px-5 py-3 text-right font-semibold text-slate-900">{formatLkr(Number(row.amount || 0))}</td>
                              <td className="px-5 py-3 text-slate-600">{row.note || '-'}</td>
                              <td className="px-5 py-3 text-right">
                                <div className="flex justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => openRejectModal(row.id)}
                                    disabled={busy || rejectModal.saving}
                                    className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                                  >
                                    Reject
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void approvePendingHandover(row.id)}
                                    disabled={busy || rejectModal.saving}
                                    className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white shadow hover:bg-amber-600 disabled:opacity-60"
                                  >
                                    {busy ? 'Approving...' : 'Approve'}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {walletMode === 'employee' && (
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              <div className="overflow-hidden rounded-2xl border border-white/80 bg-white shadow-lg">
                <div className="border-b border-slate-100 bg-slate-50/90 px-5 py-4">
                  <h4 className="text-sm font-semibold text-slate-900">Recent Deposits</h4>
                </div>
                {walletRecentDeposits.length === 0 ? (
                  <p className="px-5 py-6 text-sm text-slate-500">No deposits yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-sm text-left text-slate-700">
                      <thead className="bg-slate-50/80 text-xs uppercase tracking-wide text-slate-600">
                        <tr>
                          <th className="px-5 py-3 font-semibold">Date</th>
                          <th className="px-5 py-3 font-semibold">Bank Account</th>
                          <th className="px-5 py-3 font-semibold">Status</th>
                          <th className="px-5 py-3 text-right font-semibold">Amount</th>
                          <th className="px-5 py-3 font-semibold">Note</th>
                        </tr>
                      </thead>
                      <tbody>
                        {walletRecentDeposits.map((row) => (
                          <tr key={row.id} className="border-t border-slate-100 hover:bg-slate-50/70">
                            <td className="px-5 py-3">{formatDate(row.deposit_date)}</td>
                            <td className="px-5 py-3">
                              <div className="font-medium text-slate-900">{row.bank_account?.account_name || '-'}</div>
                              <div className="text-xs text-slate-500">{row.bank_account?.bank_name || ''}</div>
                            </td>
                            <td className="px-5 py-3">
                              <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${getDepositBadge(row).className}`}>
                                {getDepositBadge(row).label}
                              </span>
                              {String(row.status || '').toLowerCase() === 'rejected' && row.approval_note ? (
                                <div className="mt-1 max-w-[220px] text-xs text-rose-700">Reason: {row.approval_note}</div>
                              ) : null}
                            </td>
                            <td className="px-5 py-3 text-right font-semibold text-slate-900">{formatLkr(Number(row.amount || 0))}</td>
                            <td className="px-5 py-3 text-slate-600">{row.note || '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="overflow-hidden rounded-xl border border-amber-100 bg-white shadow-md">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-100 bg-amber-50 px-5 py-4">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-900">Recent Cash Handovers</h4>
                    <p className="mt-1 text-xs text-slate-500">Latest handover activity timeline with status and amounts.</p>
                  </div>
                  <div className="rounded-full border border-amber-200 bg-white px-3 py-1 text-xs font-semibold text-amber-700">
                    Total {walletRecentHandovers.length}
                  </div>
                </div>
                {walletRecentHandovers.length === 0 ? (
                  <p className="px-5 py-6 text-sm text-slate-500">No cash handovers yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-sm text-left text-slate-700">
                      <thead className="bg-slate-50/90 text-xs uppercase tracking-wide text-slate-600">
                        <tr>
                          <th className="px-5 py-3 font-semibold">Date</th>
                          <th className="px-5 py-3 font-semibold">Manager</th>
                          <th className="px-5 py-3 font-semibold">Received By</th>
                          <th className="px-5 py-3 font-semibold">Status</th>
                          <th className="px-5 py-3 text-right font-semibold">Amount</th>
                          <th className="px-5 py-3 font-semibold">Note</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pagedRecentHandovers.map((row) => {
                          const badge = getHandoverBadge(row);
                          return (
                            <tr key={row.id} className="border-t border-slate-100 transition hover:bg-amber-50/40">
                              <td className="px-5 py-3">{formatDate(row.handover_date)}</td>
                              <td className="px-5 py-3">
                                <div className="font-medium text-slate-900">
                                  {row.manager_employee
                                    ? `${row.manager_employee.first_name || ''} ${row.manager_employee.last_name || ''}`.trim() || '-'
                                    : '-'}
                                </div>
                                <div className="text-xs text-slate-500">{row.manager_employee?.employee_code || ''}</div>
                              </td>
                              <td className="px-5 py-3 text-slate-600">{row.received_by || '-'}</td>
                              <td className="px-5 py-3">
                                <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${badge.className}`}>
                                  {badge.label}
                                </span>
                              </td>
                              <td className="px-5 py-3 text-right font-semibold text-slate-900">{formatLkr(Number(row.amount || 0))}</td>
                              <td className="px-5 py-3 text-slate-600">{row.note || '-'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
                {walletRecentHandovers.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-white px-5 py-3">
                    <p className="text-xs text-slate-500">
                      Showing {pagedHandoverStart + 1}-{Math.min(pagedHandoverEnd, walletRecentHandovers.length)} of {walletRecentHandovers.length}
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setHandoverPage((prev) => Math.max(1, prev - 1))}
                        disabled={handoverPage <= 1}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        Prev
                      </button>
                      <span className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                        Page {handoverPage} / {totalHandoverPages}
                      </span>
                      <button
                        type="button"
                        onClick={() => setHandoverPage((prev) => Math.min(totalHandoverPages, prev + 1))}
                        disabled={handoverPage >= totalHandoverPages}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
            )}
          </>
        )}
      </div>

      {walletMode === 'employee' && depositModal.open && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/45" onClick={closeDepositModal} />
          <div className="relative w-full max-w-lg rounded-2xl border border-emerald-100 bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-emerald-100 px-6 py-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Deposit to Bank</h3>
                <p className="mt-1 text-sm text-slate-600">Move collected cash from your wallet to a bank account.</p>
              </div>
              <button onClick={closeDepositModal} className="text-slate-500 hover:text-slate-800" disabled={depositModal.saving}>✕</button>
            </div>

            <div className="space-y-4 px-6 py-5">
              <div className="rounded-xl border border-emerald-100 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
                <p className="font-semibold">Cash in Hand: {formatLkr(cashInHand)}</p>
                {pendingApprovalAmount > 0 ? (
                  <p className="mt-1">
                    Waiting for approval: {formatLkr(pendingApprovalAmount)} · You can use: {formatLkr(Math.max(availableCash, 0))}
                  </p>
                ) : null}
                <p className="mt-1">Total Deposited: {formatLkr(totalDeposited)}</p>
                <p className="mt-1 text-xs text-emerald-800">
                  {isAccountantUser
                    ? 'As the accountant, your deposit goes straight into the bank account. No approval is needed.'
                    : 'The bank balance changes only after the accountant approves this deposit.'}
                </p>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">Amount</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={depositModal.amount}
                  onChange={(e) => setDepositModal((prev) => ({ ...prev, amount: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-black focus:outline-none focus:ring-2 focus:ring-emerald-300"
                  placeholder="0.00"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">Bank Account</label>
                <select
                  value={depositModal.bankAccountId}
                  onChange={(e) => setDepositModal((prev) => ({ ...prev, bankAccountId: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-black focus:outline-none focus:ring-2 focus:ring-emerald-300"
                >
                  <option value="">Select bank account</option>
                  {walletBankAccounts.map((account) => (
                    <option key={account.id} value={String(account.id)}>
                      {account.account_name || '-'}
                      {account.bank_name ? ` - ${account.bank_name}` : ''}
                      {account.account_number ? ` (${account.account_number})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">Deposit Date</label>
                <input
                  type="date"
                  value={depositModal.depositDate}
                  onChange={(e) => setDepositModal((prev) => ({ ...prev, depositDate: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-black focus:outline-none focus:ring-2 focus:ring-emerald-300"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">Note</label>
                <textarea
                  rows={3}
                  value={depositModal.note}
                  onChange={(e) => setDepositModal((prev) => ({ ...prev, note: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-black focus:outline-none focus:ring-2 focus:ring-emerald-300"
                  placeholder="Optional note"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-6 py-4">
              <button
                onClick={closeDepositModal}
                disabled={depositModal.saving}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                onClick={submitWalletDeposit}
                disabled={depositModal.saving || walletBankAccounts.length === 0}
                className="rounded-xl bg-emerald-500 px-4 py-2 text-sm font-semibold text-white shadow hover:bg-emerald-600 disabled:opacity-60"
              >
                {depositModal.saving ? 'Posting...' : 'Deposit'}
              </button>
            </div>
          </div>
        </div>
      )}

      {walletMode === 'employee' && handoverModal.open && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/45" onClick={closeHandoverModal} />
          <div className="relative w-full max-w-lg rounded-2xl border border-amber-100 bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-amber-100 px-6 py-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Cash Handover</h3>
                <p className="mt-1 text-sm text-slate-600">Handover collected cash from your wallet to cash/main account.</p>
              </div>
              <button onClick={closeHandoverModal} className="text-slate-500 hover:text-slate-800" disabled={handoverModal.saving}>✕</button>
            </div>

            <div className="space-y-4 px-6 py-5">
              <div className="rounded-xl border border-amber-100 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                <p className="font-semibold">Cash in Hand: {formatLkr(cashInHand)}</p>
                {pendingApprovalAmount > 0 ? (
                  <p className="mt-1">
                    Waiting for approval: {formatLkr(pendingApprovalAmount)} · You can use: {formatLkr(Math.max(availableCash, 0))}
                  </p>
                ) : null}
                <p className="mt-1">Total Handed Over: {formatLkr(totalHandedOver)}</p>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">Amount</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={handoverModal.amount}
                  onChange={(e) => setHandoverModal((prev) => ({ ...prev, amount: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-black focus:outline-none focus:ring-2 focus:ring-amber-300"
                  placeholder="0.00"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">Handover Destination</label>
                <select
                  value={handoverModal.handoverTarget}
                  onChange={(e) => {
                    const value = e.target.value === 'head_office' ? 'head_office' : 'branch';
                    if (value === 'head_office') {
                      const firstOffice = headOfficeOptions[0];
                      const firstOfficeManagers = firstOffice?.managers || [];
                      const firstManager = firstOfficeManagers[0];
                      setHandoverModal((prev) => ({
                        ...prev,
                        handoverTarget: 'head_office',
                        targetBranchId: firstOffice?.branch_id ? String(firstOffice.branch_id) : prev.targetBranchId,
                        managerEmployeeId: firstManager?.employee_id ? String(firstManager.employee_id) : '',
                        receivedBy: firstManager?.name || '',
                      }));
                      return;
                    }

                    const firstBranchManager = walletManagers[0];
                    setHandoverModal((prev) => ({
                      ...prev,
                      handoverTarget: 'branch',
                      managerEmployeeId: firstBranchManager?.employee_id ? String(firstBranchManager.employee_id) : '',
                      receivedBy: firstBranchManager?.name || '',
                    }));
                  }}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-black focus:outline-none focus:ring-2 focus:ring-amber-300"
                >
                  <option value="branch">Branch Office Manager</option>
                  <option value="head_office">Head Office Manager</option>
                </select>
              </div>

              {handoverModal.handoverTarget === 'head_office' && (
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">Head Office</label>
                  <select
                    value={handoverModal.targetBranchId}
                    onChange={(e) => {
                      const nextBranchId = e.target.value;
                      const office = headOfficeOptions.find((row) => String(row.branch_id) === nextBranchId);
                      const officeManagers = office?.managers || [];
                      const firstManager = officeManagers[0];
                      setHandoverModal((prev) => ({
                        ...prev,
                        targetBranchId: nextBranchId,
                        managerEmployeeId: firstManager?.employee_id ? String(firstManager.employee_id) : '',
                        receivedBy: firstManager?.name || '',
                      }));
                    }}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-black focus:outline-none focus:ring-2 focus:ring-amber-300"
                  >
                    <option value="">Select head office</option>
                    {headOfficeOptions.map((office) => (
                      <option key={office.branch_id} value={String(office.branch_id)}>
                        {office.branch_name || `Branch #${office.branch_id}`}
                      </option>
                    ))}
                  </select>
                  {headOfficeOptions.length === 0 && (
                    <p className="mt-2 text-xs text-rose-600">
                      No head office destination is configured yet.
                    </p>
                  )}
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">Receiver (Branch Manager / Accountant)</label>
                <select
                  value={handoverModal.managerEmployeeId}
                  onChange={(e) => {
                    const selectedManager = availableHandoverManagers.find((manager) => String(manager.employee_id) === e.target.value);
                    setHandoverModal((prev) => ({
                      ...prev,
                      managerEmployeeId: e.target.value,
                      receivedBy: selectedManager?.name || prev.receivedBy,
                    }));
                  }}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-black focus:outline-none focus:ring-2 focus:ring-amber-300"
                >
                  <option value="">Select who receives the cash</option>
                  {availableHandoverManagers.map((manager) => (
                    <option key={manager.employee_id} value={String(manager.employee_id)}>
                      {manager.name}
                      {manager.employee_code ? ` (${manager.employee_code})` : ''}
                      {manager.designation ? ` – ${manager.designation}` : ''}
                    </option>
                  ))}
                </select>
                {availableHandoverManagers.length === 0 && (
                  <p className="mt-2 text-xs text-rose-600">
                    {handoverModal.handoverTarget === 'head_office'
                      ? 'No managers found for selected head office.'
                      : 'No branch manager or accountant with a user login found for this branch. Please add one in HRM.'}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">Handover Date</label>
                <input
                  type="date"
                  value={handoverModal.handoverDate}
                  onChange={(e) => setHandoverModal((prev) => ({ ...prev, handoverDate: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-black focus:outline-none focus:ring-2 focus:ring-amber-300"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">Received By</label>
                <input
                  type="text"
                  value={handoverModal.receivedBy}
                  onChange={(e) => setHandoverModal((prev) => ({ ...prev, receivedBy: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-black focus:outline-none focus:ring-2 focus:ring-amber-300"
                  placeholder="Receiver name (optional)"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">Note</label>
                <textarea
                  rows={3}
                  value={handoverModal.note}
                  onChange={(e) => setHandoverModal((prev) => ({ ...prev, note: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-black focus:outline-none focus:ring-2 focus:ring-amber-300"
                  placeholder="Optional note"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-6 py-4">
              <button
                onClick={closeHandoverModal}
                disabled={handoverModal.saving}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                onClick={submitWalletHandover}
                disabled={handoverModal.saving || availableHandoverManagers.length === 0}
                className="rounded-xl bg-amber-500 px-4 py-2 text-sm font-semibold text-white shadow hover:bg-amber-600 disabled:opacity-60"
              >
                {handoverModal.saving ? 'Posting...' : 'Cash Handover'}
              </button>
            </div>
          </div>
        </div>
      )}

      {walletMode === 'employee' && rejectModal.open && (
        <div className="fixed inset-0 z-[94] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/45" onClick={closeRejectModal} />
          <div className="relative w-full max-w-lg rounded-2xl border border-rose-100 bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-rose-100 px-6 py-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  {rejectModal.type === 'deposit' ? 'Reject Bank Deposit' : 'Reject Handover Request'}
                </h3>
                <p className="mt-1 text-sm text-slate-600">Please provide a reason. This reason will be stored in the database.</p>
              </div>
              <button onClick={closeRejectModal} className="text-slate-500 hover:text-slate-800" disabled={rejectModal.saving}>✕</button>
            </div>

            <div className="space-y-4 px-6 py-5">
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">Reason for Rejection</label>
                <textarea
                  rows={4}
                  value={rejectModal.reason}
                  onChange={(e) => setRejectModal((prev) => ({ ...prev, reason: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-black focus:outline-none focus:ring-2 focus:ring-rose-300"
                  placeholder="Type rejection reason"
                  maxLength={500}
                />
                <p className="mt-1 text-[11px] text-slate-500">{rejectModal.reason.length}/500</p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-6 py-4">
              <button
                onClick={closeRejectModal}
                disabled={rejectModal.saving}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                onClick={() => void rejectPendingHandover()}
                disabled={rejectModal.saving}
                className="rounded-xl bg-rose-500 px-4 py-2 text-sm font-semibold text-white shadow hover:bg-rose-600 disabled:opacity-60"
              >
                {rejectModal.saving ? 'Rejecting...' : 'Reject Request'}
              </button>
            </div>
          </div>
        </div>
      )}

      {walletNotice.open && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setWalletNotice({ open: false, title: '', message: '' })} />
          <div className="relative w-full max-w-md rounded-2xl border border-slate-200 bg-white px-6 py-5 shadow-2xl">
            <h3 className="text-lg font-bold text-slate-900">{walletNotice.title}</h3>
            <p className="mt-2 text-sm text-slate-600">{walletNotice.message}</p>
            <div className="mt-5 flex justify-end">
              <button
                onClick={() => setWalletNotice({ open: false, title: '', message: '' })}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700"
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
