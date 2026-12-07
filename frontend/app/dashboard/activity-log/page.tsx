'use client';

import axios from 'axios';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, RefreshCw, RotateCcw, Search, ShieldAlert, Trash2, X } from 'lucide-react';
import ModuleTopBar from '@/app/components/ModuleTopBar';
import { InlineSkeleton } from '@/app/components/PageSkeleton';
import { getApiBaseUrl } from '@/lib/api';

type StoredUser = {
  name?: string | null;
  email?: string | null;
  designation?: { name?: string | null } | null;
  roles?: Array<{ name?: string | null }> | null;
};

type ActivityLogRow = {
  id: number;
  occurred_at: string;
  business_date: string;
  actor_user_id: number | null;
  actor_name: string | null;
  actor_email: string | null;
  actor_role: string | null;
  module: string;
  action: string;
  category: string;
  severity: 'critical' | 'normal' | 'info' | string;
  subject_type: string | null;
  subject_id: string | null;
  subject_label: string | null;
  branch_id: number | null;
  description: string;
  reason: string | null;
  amount_impact: string | number | null;
  ip_address: string | null;
  restorable: boolean;
  restore_note: string | null;
  restores_log_id: number | null;
  restored_by: { id: number; actor_name: string | null; occurred_at: string; reason: string | null } | null;
};

type RestoreSummary = {
  available: boolean;
  note?: string;
  tables?: Record<string, number>;
  linked_changes?: number;
  files?: number;
  recalculation?: string | null;
};

type ActivityLogDetail = ActivityLogRow & {
  before: unknown;
  related: Record<string, unknown> | null;
  http_method: string | null;
  route: string | null;
  url: string | null;
  status_code: number | null;
  user_agent: string | null;
  restore: RestoreSummary | null;
};

type RestoreReport = {
  inserted: Record<string, number>;
  undeleted: Record<string, number>;
  already_present: Record<string, number>;
  links_restored: number;
  balances_restored: number;
  skipped_changed: string[];
  files_to_restore: number;
  files_restored?: number;
  recalculation: string | null;
};

type RestoreResult = { ok: boolean; applied: boolean; message: string; report: RestoreReport };

const TABLE_LABELS: Record<string, string> = {
  mf_loan_requests: 'Microfinance loans',
  mf_loan_collections: 'Microfinance payments',
  mf_loan_guarantors: 'Loan guarantors',
  mf_loan_request_documents: 'Loan documents',
  mf_routes: 'Routes',
  mf_centers: 'Centers',
  mf_groups: 'Groups',
  mf_holidays: 'Holidays',
  mf_loan_products: 'Microfinance loan products',
  finances: 'Finance loans',
  finance_collections: 'Finance payments',
  finance_documents: 'Finance documents',
  finance_workflow_events: 'Finance approval history',
  draft_loans: 'Speed Draft loans',
  mortgages: 'Mortgages',
  mortgage_payments: 'Mortgage payments',
  mortgage_schedules: 'Mortgage schedule rows',
  customers: 'Customers',
  customer_documents: 'Customer documents',
  savings_accounts: 'Savings accounts',
  savings_account_transactions: 'Savings transactions',
  accounting_expenses: 'Expenses',
  accounting_refunds: 'Refunds',
  accounting_loan_extra_charges: 'Loan extra charges',
  company_accounts: 'Company accounts',
  companies: 'Branches',
  employees: 'Employees',
  employee_wallets: 'Employee wallets',
  users: 'Login users',
  user_roles: 'User roles',
  user_notifications: 'Notifications',
  attendance: 'Attendance',
  payrolls: 'Payrolls',
  leaves: 'Leaves',
  designations: 'Designations',
  departments: 'Departments',
  roles: 'Roles',
  role_permissions: 'Role permissions',
  permissions: 'Permissions',
};

function tableLabel(table: string): string {
  return TABLE_LABELS[table] || table.replace(/_/g, ' ');
}

function countList(counts: Record<string, number> | undefined): string {
  const entries = Object.entries(counts || {});
  if (entries.length === 0) return '';
  return entries.map(([table, count]) => `${tableLabel(table)} ${count}`).join(', ');
}

type ListMeta = { current_page: number; last_page: number; per_page: number; total: number };
type ActorOption = { id: number; name: string | null; email: string | null };

const BUSINESS_TIMEZONE = 'Asia/Colombo';

/** Summary entry written when entries are deleted. The server never deletes it. */
const CLEARED_ACTION = 'activity_log.cleared';

const MODULE_LABELS: Record<string, string> = {
  microfinance: 'Microfinance',
  finance: 'Finance / Leasing',
  mortgage: 'Mortgages',
  customer: 'Customers',
  savings: 'Savings',
  accounting: 'Accounting',
  hr: 'HR',
  access: 'Users & Roles',
  system: 'System',
  other: 'Other',
};

function readStoredUser(): StoredUser | null {
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem('auth_user') : null;
    return raw ? (JSON.parse(raw) as StoredUser) : null;
  } catch {
    return null;
  }
}

/** Same rule as the server (User::isSuperAdmin). The server still checks every request. */
function isSuperAdminUser(user: StoredUser | null): boolean {
  if (!user) return false;
  const email = String(user.email || '').trim().toLowerCase();
  if (email === 'superadmin@softcodelk.com') return true;
  if (String(user.designation?.name || '').toLowerCase().includes('super admin')) return true;
  return (user.roles || []).some((role) => String(role?.name || '').toLowerCase().includes('super admin'));
}

/** Server time is UTC; show it in Sri Lanka time. */
function formatDateTime(value: string): string {
  if (!value) return '-';
  const normalized = /[zZ]|[+-]\d{2}:?\d{2}$/.test(value) ? value : `${value.replace(' ', 'T')}Z`;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: BUSINESS_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(date);
}

function formatMoney(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '-';
  const num = Number(value);
  if (!Number.isFinite(num)) return '-';
  return num.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function moduleLabel(module: string): string {
  return MODULE_LABELS[module] || module;
}

function formatCellValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '-';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

/** Plain counts / totals from "related" (a restore entry keeps its summary there – not shown in this list). */
function relatedCounts(related: Record<string, unknown> | null | undefined): Array<[string, string | number]> {
  return Object.entries(related || {}).filter(
    (entry): entry is [string, string | number] => typeof entry[1] === 'number' || typeof entry[1] === 'string',
  );
}

type RestoreUiState = { busy: boolean; error: string; check: RestoreResult | null; done: RestoreResult | null; reason: string };

function RestoreReportView({ result }: { result: RestoreResult }) {
  const report = result.report;
  const inserted = countList(report.inserted);
  const undeleted = countList(report.undeleted);
  const lines: string[] = [];
  if (inserted) lines.push(`Put back: ${inserted}`);
  if (undeleted) lines.push(`Un-deleted: ${undeleted}`);
  if (report.links_restored > 0) lines.push(`Links / values put back on ${report.links_restored} record(s)`);
  if (report.balances_restored > 0) lines.push(`Balances put back on ${report.balances_restored} record(s)`);
  if (report.recalculation) lines.push(report.recalculation);
  if (report.files_to_restore > 0) lines.push(`Files to copy back: ${report.files_to_restore}`);
  if (typeof report.files_restored === 'number' && report.files_restored > 0) lines.push(`Files copied back: ${report.files_restored}`);

  return (
    <div className={`rounded-md border p-3 ${result.applied ? 'border-emerald-200 bg-emerald-50' : 'border-sky-200 bg-sky-50'}`}>
      <p className={`font-medium ${result.applied ? 'text-emerald-800' : 'text-sky-800'}`}>
        {result.applied ? 'Restored successfully.' : 'Check passed – this is what the restore will do (nothing saved yet):'}
      </p>
      <ul className="mt-2 list-disc space-y-0.5 pl-5 text-slate-700">
        {lines.length > 0 ? lines.map((line) => <li key={line}>{line}</li>) : <li>Nothing to change.</li>}
      </ul>
      {report.skipped_changed.length > 0 ? (
        <div className="mt-2 rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800">
          <p className="font-semibold">Changed after the delete – left as it is now:</p>
          <ul className="mt-1 list-disc pl-4">
            {report.skipped_changed.slice(0, 10).map((line) => <li key={line}>{line}</li>)}
            {report.skipped_changed.length > 10 ? <li>… and {report.skipped_changed.length - 10} more</li> : null}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function RestorePanel({
  entry,
  state,
  onReasonChange,
  onCheck,
  onApply,
}: {
  entry: ActivityLogDetail;
  state: RestoreUiState;
  onReasonChange: (reason: string) => void;
  onCheck: () => void;
  onApply: () => void;
}) {
  if (entry.category === 'restore') {
    return (
      <div className="rounded-md border border-sky-200 bg-sky-50 p-3 text-sky-800">
        This entry is a restore. It undid activity log entry #{entry.restores_log_id}.
      </div>
    );
  }

  return (
    <div className="rounded-md border border-slate-200 p-3">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Restore</h3>

      {state.done ? <div className="mt-2"><RestoreReportView result={state.done} /></div> : null}

      {entry.restored_by ? (
        <p className="mt-2 text-slate-700">
          Restored on {formatDateTime(entry.restored_by.occurred_at)} by {entry.restored_by.actor_name || 'Unknown'}
          {entry.restored_by.reason ? ` – reason: ${entry.restored_by.reason}` : ''} (entry #{entry.restored_by.id}).
        </p>
      ) : !entry.restorable ? (
        <p className="mt-2 text-slate-600">Cannot be restored: {entry.restore_note || 'no copy was saved for this delete.'}</p>
      ) : (
        <div className="mt-2 space-y-3">
          {entry.restore?.available ? (
            <p className="text-slate-600">
              Saved copy: {countList(entry.restore.tables) || 'the record'}
              {entry.restore.linked_changes ? `, ${entry.restore.linked_changes} linked value(s)` : ''}
              {entry.restore.files ? `, ${entry.restore.files} file(s)` : ''}. Restore puts it back exactly as it was before
              the delete and recalculates balances the same way the system does.
            </p>
          ) : (
            <p className="text-rose-700">{entry.restore?.note || 'The saved copy cannot be read.'}</p>
          )}

          {state.check ? <RestoreReportView result={state.check} /> : null}

          {state.check ? (
            <label className="block text-xs font-medium text-slate-600">
              Reason for restore (required)
              <textarea
                value={state.reason}
                onChange={(e) => onReasonChange(e.target.value)}
                rows={2}
                maxLength={500}
                className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900 focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-200"
                placeholder="Why is this record being restored?"
              />
            </label>
          ) : null}

          {state.error ? <p className="text-rose-700">{state.error}</p> : null}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onCheck}
              disabled={state.busy || !entry.restore?.available}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              {state.busy && !state.check ? 'Checking…' : state.check ? 'Check again' : 'Check restore'}
            </button>
            {state.check ? (
              <button
                type="button"
                onClick={onApply}
                disabled={state.busy || state.reason.trim() === ''}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                {state.busy ? 'Restoring…' : 'Restore now'}
              </button>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}

function SeverityBadge({ severity }: { severity: string }) {
  const critical = severity === 'critical';
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
        critical ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200' : 'bg-slate-100 text-slate-600 ring-1 ring-slate-200'
      }`}
    >
      {critical ? 'Critical' : 'Normal'}
    </span>
  );
}

export default function ActivityLogPage() {
  const router = useRouter();
  const apiBaseUrl = getApiBaseUrl();
  const [user] = useState<StoredUser | null>(readStoredUser);
  const canView = useMemo(() => isSuperAdminUser(user), [user]);

  const [rows, setRows] = useState<ActivityLogRow[]>([]);
  const [meta, setMeta] = useState<ListMeta>({ current_page: 1, last_page: 1, per_page: 25, total: 0 });
  const [modules, setModules] = useState<string[]>([]);
  const [actors, setActors] = useState<ActorOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [moduleFilter, setModuleFilter] = useState('');
  const [severity, setSeverity] = useState('');
  const [actorId, setActorId] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  // Delete entries: checkbox selection + confirm dialog.
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [deleteDialog, setDeleteDialog] = useState<{
    open: boolean;
    mode: 'selected' | 'all';
    confirmText: string;
    reason: string;
    busy: boolean;
    error: string;
  }>({ open: false, mode: 'selected', confirmText: '', reason: '', busy: false, error: '' });
  const [deleteMessage, setDeleteMessage] = useState('');

  const [detail, setDetail] = useState<{ open: boolean; loading: boolean; error: string; row: ActivityLogDetail | null }>({
    open: false,
    loading: false,
    error: '',
    row: null,
  });

  const authHeaders = useCallback(() => {
    const token = localStorage.getItem('token');
    return { Authorization: `Bearer ${token}`, Accept: 'application/json' };
  }, []);

  const handleLogout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('auth_user');
    router.push('/');
  };

  const loadRows = useCallback(async () => {
    if (!canView) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const params: Record<string, string | number> = { page, per_page: 25 };
      if (from) params.from = from;
      if (to) params.to = to;
      if (moduleFilter) params.module = moduleFilter;
      if (severity) params.severity = severity;
      if (actorId) params.actor_user_id = actorId;
      if (search) params.search = search;

      const response = await axios.get(`${apiBaseUrl}/activity-logs`, { headers: authHeaders(), params });
      setRows(Array.isArray(response.data?.data) ? response.data.data : []);
      if (response.data?.meta) setMeta(response.data.meta);
      setModules(Array.isArray(response.data?.filters?.modules) ? response.data.filters.modules : []);
      setActors(Array.isArray(response.data?.filters?.actors) ? response.data.filters.actors : []);
    } catch (err) {
      if (axios.isAxiosError(err) && err.response?.status === 401) {
        handleLogout();
        return;
      }
      const message = axios.isAxiosError(err) ? String(err.response?.data?.message || '') : '';
      setError(message || 'Could not load the activity log. Please try again.');
      setRows([]);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiBaseUrl, authHeaders, canView, from, to, moduleFilter, severity, actorId, search, page]);

  useEffect(() => {
    if (!localStorage.getItem('token')) {
      router.push('/');
      return;
    }
    void loadRows();
  }, [loadRows, router]);

  // A new page / filter shows other rows: start with nothing selected.
  useEffect(() => {
    setSelectedIds(new Set());
  }, [from, to, moduleFilter, severity, actorId, search, page]);

  const selectableRows = useMemo(() => rows.filter((row) => row.action !== CLEARED_ACTION), [rows]);

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectPage = () => {
    setSelectedIds((prev) => {
      const allSelected = selectableRows.length > 0 && selectableRows.every((row) => prev.has(row.id));
      const next = new Set(prev);
      for (const row of selectableRows) {
        if (allSelected) next.delete(row.id);
        else next.add(row.id);
      }
      return next;
    });
  };

  const openDeleteDialog = (mode: 'selected' | 'all') => {
    setDeleteMessage('');
    setDeleteDialog({ open: true, mode, confirmText: '', reason: '', busy: false, error: '' });
  };

  const closeDeleteDialog = () => setDeleteDialog((prev) => ({ ...prev, open: false }));

  const confirmDelete = async () => {
    if (deleteDialog.confirmText.trim().toUpperCase() !== 'DELETE') {
      setDeleteDialog((prev) => ({ ...prev, error: 'Type DELETE to confirm.' }));
      return;
    }
    setDeleteDialog((prev) => ({ ...prev, busy: true, error: '' }));
    try {
      const body =
        deleteDialog.mode === 'all'
          ? { all: true, reason: deleteDialog.reason.trim() || undefined }
          : { ids: Array.from(selectedIds), reason: deleteDialog.reason.trim() || undefined };
      const response = await axios.post(`${apiBaseUrl}/activity-logs/clear`, body, { headers: authHeaders() });
      setDeleteDialog((prev) => ({ ...prev, open: false, busy: false }));
      setSelectedIds(new Set());
      setDeleteMessage(String(response.data?.message || 'Deleted.'));
      if (page !== 1) setPage(1);
      else void loadRows();
    } catch (err) {
      const message = axios.isAxiosError(err) ? String(err.response?.data?.message || '') : '';
      setDeleteDialog((prev) => ({ ...prev, busy: false, error: message || 'Delete failed. Please try again.' }));
    }
  };

  const [restoreState, setRestoreState] = useState<{
    busy: boolean;
    error: string;
    check: RestoreResult | null;
    done: RestoreResult | null;
    reason: string;
  }>({ busy: false, error: '', check: null, done: null, reason: '' });

  const resetRestoreState = () => setRestoreState({ busy: false, error: '', check: null, done: null, reason: '' });

  /** autoCheck: opened from the row's Restore button – run "Check restore" straight away. */
  const openDetail = async (id: number, autoCheck = false) => {
    resetRestoreState();
    setDetail({ open: true, loading: true, error: '', row: null });
    try {
      const response = await axios.get(`${apiBaseUrl}/activity-logs/${id}`, { headers: authHeaders() });
      const entry: ActivityLogDetail | null = response.data?.data || null;
      setDetail({ open: true, loading: false, error: '', row: entry });
      if (autoCheck && entry?.restorable && !entry.restored_by && entry.restore?.available) {
        void runRestore(false, entry.id);
      }
    } catch {
      setDetail({ open: true, loading: false, error: 'Could not load this entry.', row: null });
    }
  };

  const closeDetail = () => {
    resetRestoreState();
    setDetail({ open: false, loading: false, error: '', row: null });
  };

  /** apply = false: check only (the server runs the restore and rolls it back). */
  const runRestore = async (apply: boolean, entryId?: number) => {
    const id = entryId ?? detail.row?.id;
    if (!id) return;
    const entry = { id };
    if (apply && restoreState.reason.trim() === '') {
      setRestoreState((prev) => ({ ...prev, error: 'Please enter the reason for this restore.' }));
      return;
    }

    setRestoreState((prev) => ({ ...prev, busy: true, error: '' }));
    try {
      const response = await axios.post<RestoreResult>(
        `${apiBaseUrl}/activity-logs/${entry.id}/restore`,
        apply ? { apply: true, reason: restoreState.reason.trim() } : { apply: false },
        { headers: authHeaders() },
      );
      if (apply) {
        setRestoreState((prev) => ({ ...prev, busy: false, done: response.data, check: null }));
        await openDetailKeepResult(entry.id, response.data);
        void loadRows();
      } else {
        setRestoreState((prev) => ({ ...prev, busy: false, check: response.data }));
      }
    } catch (err) {
      const message = axios.isAxiosError(err) ? String(err.response?.data?.message || '') : '';
      setRestoreState((prev) => ({ ...prev, busy: false, error: message || 'Restore failed. Please try again.' }));
    }
  };

  /** Reload the entry after a restore, but keep the result message on screen. */
  const openDetailKeepResult = async (id: number, result: RestoreResult) => {
    try {
      const response = await axios.get(`${apiBaseUrl}/activity-logs/${id}`, { headers: authHeaders() });
      setDetail({ open: true, loading: false, error: '', row: response.data?.data || null });
    } finally {
      setRestoreState({ busy: false, error: '', check: null, done: result, reason: '' });
    }
  };

  const applySearch = (event: React.FormEvent) => {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  };

  const clearFilters = () => {
    setFrom('');
    setTo('');
    setModuleFilter('');
    setSeverity('');
    setActorId('');
    setSearchInput('');
    setSearch('');
    setPage(1);
  };

  const beforeEntries = useMemo(() => {
    const before = detail.row?.before;
    if (!before || typeof before !== 'object' || Array.isArray(before)) return [];
    return Object.entries(before as Record<string, unknown>);
  }, [detail.row]);

  const displayName = String(user?.name || user?.email || 'User').trim();
  const roleName = String(user?.designation?.name || user?.roles?.[0]?.name || 'Staff').trim();

  if (!canView) {
    return (
      <div className="min-h-screen bg-slate-50 p-4 sm:p-6">
        <ModuleTopBar title="Activity Log" inset displayName={displayName} roleName={roleName} onLogout={handleLogout} />
        <div className="mx-auto mt-10 max-w-md rounded-lg border border-slate-200 bg-white p-6 text-center">
          <ShieldAlert className="mx-auto h-8 w-8 text-slate-400" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-slate-900">Super Admin only</h2>
          <p className="mt-1 text-sm text-slate-600">The activity log can only be viewed by a Super Admin.</p>
        </div>
      </div>
    );
  }

  const inputClass =
    'h-9 rounded-md border border-slate-300 bg-white px-2.5 text-sm text-slate-900 focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-200';

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-6">
      <div className="space-y-4">
        <ModuleTopBar
          title="Activity Log"
          inset
          displayName={displayName}
          roleName={roleName}
          onLogout={handleLogout}
          actions={
            <button
              type="button"
              onClick={() => void loadRows()}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 px-3 text-sm text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Refresh
            </button>
          }
        />

        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-sm text-slate-600">
            Every delete in the system is recorded here: who did it, when, what was deleted and why. Entries cannot be changed or
            removed. Times are Sri Lanka time.
          </p>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
              From
              <input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} className={inputClass} />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
              To
              <input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} className={inputClass} />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
              Module
              <select value={moduleFilter} onChange={(e) => { setModuleFilter(e.target.value); setPage(1); }} className={inputClass}>
                <option value="">All modules</option>
                {modules.map((m) => (
                  <option key={m} value={m}>{moduleLabel(m)}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
              User
              <select value={actorId} onChange={(e) => { setActorId(e.target.value); setPage(1); }} className={inputClass}>
                <option value="">All users</option>
                {actors.map((a) => (
                  <option key={a.id} value={String(a.id)}>{a.name || a.email || `User #${a.id}`}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
              Level
              <select value={severity} onChange={(e) => { setSeverity(e.target.value); setPage(1); }} className={inputClass}>
                <option value="">All</option>
                <option value="critical">Critical (money / loans / customers / system)</option>
                <option value="normal">Normal</option>
              </select>
            </label>
            <form onSubmit={applySearch} className="flex flex-col gap-1 text-xs font-medium text-slate-600">
              Search
              <div className="flex gap-2">
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Loan code, receipt, reason…"
                  className={`${inputClass} min-w-0 flex-1`}
                />
                <button type="submit" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-slate-900 text-white hover:bg-slate-800" aria-label="Search">
                  <Search className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </form>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>{meta.total.toLocaleString()} entr{meta.total === 1 ? 'y' : 'ies'}</span>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={clearFilters} className="font-medium text-slate-600 hover:text-slate-900">
                Clear filters
              </button>
              <button
                type="button"
                disabled={selectedIds.size === 0}
                onClick={() => openDeleteDialog('selected')}
                className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-white px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Delete selected{selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}
              </button>
              <button
                type="button"
                disabled={meta.total === 0}
                onClick={() => openDeleteDialog('all')}
                className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Clear all
              </button>
            </div>
          </div>
        </div>

        {deleteMessage ? (
          <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">
            <span>{deleteMessage}</span>
            <button type="button" onClick={() => setDeleteMessage('')} className="rounded p-0.5 hover:bg-emerald-100" aria-label="Close message">
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}

        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          {loading ? (
            <div className="p-4"><InlineSkeleton lines={8} /></div>
          ) : error ? (
            <div className="p-6 text-center">
              <p className="text-sm text-rose-700">{error}</p>
              <button type="button" onClick={() => void loadRows()} className="mt-3 rounded-md border border-slate-200 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
                Try again
              </button>
            </div>
          ) : rows.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">No deletes recorded for these filters.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="w-10 px-4 py-3">
                      <input
                        type="checkbox"
                        aria-label="Select all entries on this page"
                        checked={selectableRows.length > 0 && selectableRows.every((row) => selectedIds.has(row.id))}
                        disabled={selectableRows.length === 0}
                        onChange={toggleSelectPage}
                        className="h-4 w-4 rounded border-slate-300"
                      />
                    </th>
                    <th className="px-4 py-3">Date &amp; time</th>
                    <th className="px-4 py-3">User</th>
                    <th className="px-4 py-3">Module</th>
                    <th className="px-4 py-3">Description</th>
                    <th className="px-4 py-3">Reason</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3 text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((row) => (
                    <tr key={row.id} className={`align-top hover:bg-slate-50 ${selectedIds.has(row.id) ? 'bg-rose-50/40' : ''}`}>
                      <td className="px-4 py-3">
                        {row.action === CLEARED_ACTION ? (
                          <span className="text-[10px] text-slate-400" title="The record of a clear is always kept">Kept</span>
                        ) : (
                          <input
                            type="checkbox"
                            aria-label={`Select entry ${row.id}`}
                            checked={selectedIds.has(row.id)}
                            onChange={() => toggleSelect(row.id)}
                            className="h-4 w-4 rounded border-slate-300"
                          />
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-700">{formatDateTime(row.occurred_at)}</td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{row.actor_name || 'Unknown user'}</div>
                        <div className="text-xs text-slate-500">{row.actor_role || row.actor_email || '-'}</div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <div className="text-slate-700">{moduleLabel(row.module)}</div>
                        <div className="mt-1"><SeverityBadge severity={row.severity} /></div>
                      </td>
                      <td className="max-w-xl px-4 py-3 text-slate-800">
                        {row.category === 'restore' ? (
                          <span className="mr-1.5 inline-flex rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700 ring-1 ring-sky-200">Restore</span>
                        ) : null}
                        {row.restored_by ? (
                          <span className="mr-1.5 inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">Restored</span>
                        ) : null}
                        {row.description}
                      </td>
                      <td className="max-w-xs px-4 py-3 text-slate-600">
                        {row.reason ? row.reason : <span className="text-slate-400">Not given</span>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-800">{formatMoney(row.amount_impact)}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => void openDetail(row.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            View
                          </button>
                          {row.category !== 'restore' && row.restorable && !row.restored_by ? (
                            <button
                              type="button"
                              onClick={() => void openDetail(row.id, true)}
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                              title="Check and restore this deleted record"
                            >
                              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                              Restore
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {!loading && !error && meta.last_page > 1 ? (
            <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-sm">
              <span className="text-slate-500">Page {meta.current_page} of {meta.last_page}</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={meta.current_page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded-md border border-slate-200 px-3 py-1.5 text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={meta.current_page >= meta.last_page}
                  onClick={() => setPage((p) => p + 1)}
                  className="rounded-md border border-slate-200 px-3 py-1.5 text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {deleteDialog.open ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label="Delete activity log entries">
          <div className="w-full max-w-md rounded-lg bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
              <h2 className="text-base font-semibold text-slate-900">
                {deleteDialog.mode === 'all' ? 'Clear the whole activity log' : `Delete ${selectedIds.size} selected entr${selectedIds.size === 1 ? 'y' : 'ies'}`}
              </h2>
              <button type="button" onClick={closeDeleteDialog} className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900" aria-label="Close">
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className="space-y-3 px-5 py-4 text-sm">
              <div className="rounded-md border border-rose-200 bg-rose-50 p-3 text-rose-800">
                <p className="font-semibold">This cannot be undone.</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  <li>
                    {deleteDialog.mode === 'all'
                      ? 'Every entry in the activity log is deleted (all pages, all filters).'
                      : 'The selected entries are deleted from the activity log.'}
                  </li>
                  <li>Their saved copies are removed too, so those deletes can no longer be restored.</li>
                  <li>One entry is kept that shows who cleared how many entries and when.</li>
                </ul>
              </div>
              <label className="block text-xs font-medium text-slate-600">
                Reason (optional)
                <input
                  type="text"
                  value={deleteDialog.reason}
                  maxLength={500}
                  onChange={(e) => setDeleteDialog((prev) => ({ ...prev, reason: e.target.value }))}
                  className="mt-1 h-9 w-full rounded-md border border-slate-300 px-2.5 text-sm text-slate-900 focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-200"
                />
              </label>
              <label className="block text-xs font-medium text-slate-600">
                Type <span className="font-bold text-slate-900">DELETE</span> to confirm
                <input
                  type="text"
                  value={deleteDialog.confirmText}
                  onChange={(e) => setDeleteDialog((prev) => ({ ...prev, confirmText: e.target.value, error: '' }))}
                  className="mt-1 h-9 w-full rounded-md border border-slate-300 px-2.5 text-sm text-slate-900 focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-200"
                  autoComplete="off"
                />
              </label>
              {deleteDialog.error ? <p className="text-rose-700">{deleteDialog.error}</p> : null}
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
              <button type="button" onClick={closeDeleteDialog} className="rounded-md border border-slate-200 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void confirmDelete()}
                disabled={deleteDialog.busy || deleteDialog.confirmText.trim().toUpperCase() !== 'DELETE'}
                className="inline-flex items-center gap-1.5 rounded-md bg-rose-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-40"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                {deleteDialog.busy ? 'Deleting…' : deleteDialog.mode === 'all' ? 'Clear all' : 'Delete selected'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {detail.open ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label="Activity log entry">
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
              <h2 className="text-base font-semibold text-slate-900">Activity log entry {detail.row ? `#${detail.row.id}` : ''}</h2>
              <button type="button" onClick={closeDetail} className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900" aria-label="Close">
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <div className="overflow-y-auto px-5 py-4">
              {detail.loading ? (
                <InlineSkeleton lines={6} />
              ) : detail.error || !detail.row ? (
                <p className="text-sm text-rose-700">{detail.error || 'Entry not found.'}</p>
              ) : (
                <div className="space-y-5 text-sm">
                  <p className="rounded-md bg-slate-50 p-3 text-slate-800">{detail.row.description}</p>

                  <dl className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
                    {[
                      ['Date & time (Sri Lanka)', formatDateTime(detail.row.occurred_at)],
                      ['Business date', detail.row.business_date],
                      ['User', `${detail.row.actor_name || 'Unknown'}${detail.row.actor_email ? ` (${detail.row.actor_email})` : ''}`],
                      ['Role', detail.row.actor_role || '-'],
                      ['Module', moduleLabel(detail.row.module)],
                      ['Action', detail.row.action],
                      ['Record', `${detail.row.subject_type || '-'}${detail.row.subject_id ? ` #${detail.row.subject_id}` : ''}`],
                      ['Amount', formatMoney(detail.row.amount_impact)],
                      ['Reason', detail.row.reason || 'Not given'],
                      ['IP address', detail.row.ip_address || '-'],
                    ].map(([label, value]) => (
                      <div key={label} className="flex flex-col">
                        <dt className="text-xs font-medium text-slate-500">{label}</dt>
                        <dd className="break-words text-slate-900">{value}</dd>
                      </div>
                    ))}
                  </dl>

                  <RestorePanel
                    entry={detail.row}
                    state={restoreState}
                    onReasonChange={(reason) => setRestoreState((prev) => ({ ...prev, reason, error: '' }))}
                    onCheck={() => void runRestore(false)}
                    onApply={() => void runRestore(true)}
                  />

                  {relatedCounts(detail.row.related).length > 0 ? (
                    <div>
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Linked records at that time</h3>
                      <ul className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-2">
                        {relatedCounts(detail.row.related).map(([name, value]) => (
                          <li key={name} className="flex justify-between rounded border border-slate-200 px-3 py-1.5">
                            <span className="text-slate-600">{name}</span>
                            <span className="tabular-nums font-medium text-slate-900">
                              {name.endsWith('total') ? formatMoney(value) : String(value)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Record before it was deleted</h3>
                    {beforeEntries.length === 0 ? (
                      <p className="mt-2 text-slate-500">No copy of the record was saved.</p>
                    ) : (
                      <div className="mt-2 overflow-hidden rounded border border-slate-200">
                        <table className="min-w-full text-xs">
                          <tbody className="divide-y divide-slate-100">
                            {beforeEntries.map(([key, value]) => (
                              <tr key={key}>
                                <td className="w-1/3 bg-slate-50 px-3 py-1.5 font-medium text-slate-600">{key}</td>
                                <td className="break-all px-3 py-1.5 text-slate-900">{formatCellValue(value)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
