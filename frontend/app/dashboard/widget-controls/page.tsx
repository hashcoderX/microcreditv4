'use client';

import axios from 'axios';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, EyeOff, LayoutGrid, Lock, LockOpen, RefreshCw, ShieldCheck } from 'lucide-react';
import { InlineSkeleton } from '@/app/components/PageSkeleton';
import { getApiBaseUrl } from '@/lib/api';
import { useWidgetsFixed } from '@/lib/useWidgetsFixed';
import { findBlockingHiddenWidget, type WidgetPreferenceRow } from '@/lib/widgetRouteAccess';

/*
 * Widget Controls: restore hidden widgets and switch "Fix widgets" mode.
 * Moved out of Company Settings so it stays reachable even when Company Settings
 * (or any of its tabs) is hidden. This page has no widget of its own, so it is never blocked.
 */

const inputClass =
  'w-full rounded-xl border border-cyan-200/80 bg-white px-3.5 py-2.5 text-sm text-black shadow-sm transition focus:border-cyan-400 focus:outline-none focus:ring-2 focus:ring-cyan-200/80 placeholder:text-slate-400 [color-scheme:light]';

type HiddenRow = {
  widget_key: string;
  hidden_route_path: string | null;
  hidden_at: string | null;
};

type ApprovalModal = {
  open: boolean;
  action: 'restore' | 'fix' | 'unfix';
  adminEmail: string;
  adminPassword: string;
  verifying: boolean;
};

const CLOSED_MODAL: ApprovalModal = { open: false, action: 'restore', adminEmail: '', adminPassword: '', verifying: false };

/** "company_settings_widget_tab_sms" -> "Company settings widget tab sms" */
function readableWidgetName(key: string): string {
  const text = key.replace(/[_:.-]+/g, ' ').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : key;
}

function formatHiddenAt(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-GB', { timeZone: 'Asia/Colombo', dateStyle: 'medium', timeStyle: 'short' });
}

export default function WidgetControlsPage() {
  const router = useRouter();
  const apiBase = getApiBaseUrl();
  const { widgetsFixed, toggleWidgetsFixed } = useWidgetsFixed();

  const [rows, setRows] = useState<WidgetPreferenceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [modal, setModal] = useState<ApprovalModal>(CLOSED_MODAL);

  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) {
      router.push('/');
      return;
    }
    let active = true;
    axios
      .get(`${apiBase}/dashboard/widgets`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      })
      .then((response) => {
        if (!active) return;
        setRows(Array.isArray(response.data?.widgets) ? response.data.widgets : []);
      })
      .catch(() => {
        if (active) setNotice({ type: 'error', text: 'Failed to load your widget list.' });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [apiBase, router, reloadKey]);

  const hiddenRows = useMemo<HiddenRow[]>(
    () =>
      rows
        .filter((row) => row?.is_visible === false || row?.is_visible === 0 || row?.is_visible === '0')
        .map((row) => ({
          widget_key: String(row.widget_key || ''),
          hidden_route_path: row.hidden_route_path ? String(row.hidden_route_path) : null,
          hidden_at: (row as { hidden_at?: string | null }).hidden_at ?? null,
        }))
        .filter((row) => row.widget_key !== '')
        .sort((a, b) => String(b.hidden_at || '').localeCompare(String(a.hidden_at || ''))),
    [rows]
  );

  // A hidden widget blocks a page only when it is a link to that page (same rule as the layout).
  const blockedPageFor = (row: HiddenRow): string | null => {
    if (!row.hidden_route_path) return null;
    return findBlockingHiddenWidget(row.hidden_route_path, [{ ...row, is_visible: false }]) ? row.hidden_route_path : null;
  };
  const blockedPageCount = hiddenRows.filter((row) => blockedPageFor(row)).length;

  const openModal = (action: ApprovalModal['action']) => {
    setNotice(null);
    setModal({ open: true, action, adminEmail: '', adminPassword: '', verifying: false });
  };

  const closeModal = () => {
    if (modal.verifying) return;
    setModal(CLOSED_MODAL);
  };

  const submitApproval = async () => {
    const token = localStorage.getItem('token');
    if (!token) {
      setNotice({ type: 'error', text: 'Session is missing. Please login again.' });
      return;
    }
    const adminEmail = modal.adminEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail) || !modal.adminPassword) {
      setNotice({ type: 'error', text: 'Valid admin email and password are required.' });
      return;
    }

    const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' };
    setModal((prev) => ({ ...prev, verifying: true }));
    try {
      if (modal.action === 'restore') {
        // The server checks the admin email + password before it shows the widgets again.
        await axios.delete(`${apiBase}/dashboard/widgets`, {
          headers,
          data: { admin_email: adminEmail, admin_password: modal.adminPassword },
        });
        setModal(CLOSED_MODAL);
        setNotice({ type: 'success', text: 'Hidden widgets restored. All your widgets and pages are shown again.' });
        setReloadKey((key) => key + 1);
        return;
      }

      const response = await axios.post(
        `${apiBase}/dashboard/widgets/authorize-admin`,
        { admin_email: adminEmail, admin_password: modal.adminPassword },
        { headers }
      );
      if (response?.data?.approved !== true) {
        setNotice({
          type: 'error',
          text:
            typeof response?.data?.message === 'string'
              ? response.data.message
              : 'Admin approval failed. Please verify credentials and try again.',
        });
        setModal((prev) => ({ ...prev, verifying: false }));
        return;
      }
      const isFixing = modal.action === 'fix';
      toggleWidgetsFixed();
      setModal(CLOSED_MODAL);
      setNotice({ type: 'success', text: isFixing ? 'Fix widgets mode is ON.' : 'Fix widgets mode is OFF.' });
    } catch (error: unknown) {
      const status = axios.isAxiosError(error) ? error.response?.status : undefined;
      const message = axios.isAxiosError(error) ? error.response?.data?.message : undefined;
      setNotice({
        type: 'error',
        text:
          status === 429
            ? 'Too many tries. Please wait one minute and try again.'
            : typeof message === 'string'
              ? message
              : 'Admin approval failed. Please verify credentials and try again.',
      });
      setModal((prev) => ({ ...prev, verifying: false }));
    }
  };

  const modalText =
    modal.action === 'restore'
      ? 'Enter admin credentials to restore all your hidden widgets.'
      : `Enter admin credentials to turn Fix widgets mode ${modal.action === 'fix' ? 'ON' : 'OFF'}.`;
  const modalButton =
    modal.action === 'restore' ? 'Verify & Restore' : modal.action === 'fix' ? 'Verify & Fix' : 'Verify & Unfix';

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-6">
      <div className="mx-auto max-w-none space-y-6">
        {/* Hero */}
        <div className="overflow-hidden rounded-xl border border-white/70 bg-white shadow-md">
          <div className="bg-slate-700 px-6 py-6 sm:px-8">
            <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex items-start gap-4">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/20 ring-1 ring-white/30">
                  <LayoutGrid className="h-7 w-7 text-white" />
                </div>
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-cyan-100">System</p>
                  <h1 className="mt-0.5 text-2xl font-extrabold text-white sm:text-3xl">Widget Controls</h1>
                  <p className="mt-1 max-w-2xl text-sm text-cyan-50/95">
                    Restore hidden widgets and pages, and lock widgets so nobody can close them.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setLoading(true);
                    setReloadKey((key) => key + 1);
                  }}
                  disabled={loading}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/20 disabled:opacity-60"
                >
                  <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => router.push('/dashboard')}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/20"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Dashboard
                </button>
              </div>
            </div>
          </div>
        </div>

        {notice ? (
          <div
            className={`rounded-2xl border px-4 py-3 text-sm font-medium ${
              notice.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            {notice.text}
          </div>
        ) : null}

        {/* KPI row */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[
            { label: 'Hidden widgets', value: loading ? '…' : String(hiddenRows.length), sub: 'For your login', icon: EyeOff },
            { label: 'Blocked pages', value: loading ? '…' : String(blockedPageCount), sub: 'Closed page-link widgets', icon: Lock },
            {
              label: 'Fix widgets mode',
              value: widgetsFixed ? 'ON' : 'OFF',
              sub: widgetsFixed ? 'Close buttons are hidden' : 'Close buttons are shown',
              icon: widgetsFixed ? Lock : LockOpen,
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.label} className="rounded-2xl border border-white/80 bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{item.label}</p>
                    <p className="mt-1 text-xl font-extrabold tabular-nums text-slate-900">{item.value}</p>
                    <p className="mt-0.5 truncate text-[11px] text-slate-500">{item.sub}</p>
                  </div>
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-600 text-white shadow-sm">
                    <Icon className="h-4 w-4" />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Controls */}
        <div className="rounded-2xl border border-cyan-100 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-slate-900">Dashboard widget controls</p>
              <p className="mt-0.5 text-xs text-slate-600">
                Both actions need an admin email and password.
              </p>
            </div>
            <span
              className={`rounded-full px-3 py-1 text-[11px] font-bold ${
                widgetsFixed ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'
              }`}
            >
              {widgetsFixed ? 'Fixed mode ON' : 'Fixed mode OFF'}
            </span>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-rose-100 bg-rose-50/40 p-4">
              <button
                type="button"
                onClick={() => openModal('restore')}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-bold text-rose-800 hover:bg-rose-100"
              >
                <RefreshCw className="h-4 w-4" />
                Restore hidden widgets
              </button>
              <p className="mt-2 text-xs text-slate-600">
                Shows every widget you closed again, on all pages, and opens the pages they blocked.
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
              <button
                type="button"
                onClick={() => openModal(widgetsFixed ? 'unfix' : 'fix')}
                className={`inline-flex w-full items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-bold ${
                  widgetsFixed
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                {widgetsFixed ? <LockOpen className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                {widgetsFixed ? 'Unfix widgets' : 'Fix widgets'}
              </button>
              <p className="mt-2 text-xs text-slate-600">
                Fix mode hides all close (X) buttons on this computer, so no more widgets can be closed.
              </p>
            </div>
          </div>

          <p className="mt-4 flex items-start gap-2 text-xs text-slate-500">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            To restore another employee&apos;s widgets, an admin opens HRM → Employees and uses &quot;Restore Hidden Widgets&quot;.
          </p>
        </div>

        {/* Hidden widget list */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-100 px-5 py-4">
            <p className="text-sm font-bold text-slate-900">Your hidden widgets</p>
            <p className="mt-0.5 text-xs text-slate-600">
              Widgets you closed. A page in the &quot;Blocks page&quot; column cannot be opened until the widgets are restored.
            </p>
          </div>
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-3 py-12">
              <InlineSkeleton />
              <p className="text-sm font-medium text-slate-600">Loading widgets…</p>
            </div>
          ) : hiddenRows.length === 0 ? (
            <div className="px-5 py-10 text-center text-sm text-slate-500">You have no hidden widgets.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-5 py-2.5">Widget</th>
                    <th className="px-5 py-2.5">Blocks page</th>
                    <th className="px-5 py-2.5">Hidden on</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {hiddenRows.map((row) => {
                    const blockedPage = blockedPageFor(row);
                    return (
                      <tr key={row.widget_key} className="hover:bg-slate-50/60">
                        <td className="px-5 py-2.5">
                          <p className="font-semibold text-slate-900">{readableWidgetName(row.widget_key)}</p>
                          <p className="font-mono text-[11px] text-slate-400">{row.widget_key}</p>
                        </td>
                        <td className="px-5 py-2.5">
                          {blockedPage ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-rose-700">
                              <Lock className="h-3 w-3" />
                              {blockedPage}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">Only hides part of a page</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-5 py-2.5 text-xs text-slate-600">{formatHiddenAt(row.hidden_at)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {modal.open && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/35" onClick={closeModal} />
          <div className="relative w-full max-w-md rounded-2xl border border-slate-200 bg-white px-6 py-5 shadow-md">
            <h3 className="text-lg font-bold text-slate-900">Admin approval required</h3>
            <p className="mt-1 text-sm text-slate-600">{modalText}</p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">Admin Email</label>
                <input
                  type="email"
                  value={modal.adminEmail}
                  onChange={(e) => setModal((prev) => ({ ...prev, adminEmail: e.target.value }))}
                  className={inputClass}
                  placeholder="admin@example.com"
                  autoComplete="off"
                  disabled={modal.verifying}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-600">Admin Password</label>
                <input
                  type="password"
                  value={modal.adminPassword}
                  onChange={(e) => setModal((prev) => ({ ...prev, adminPassword: e.target.value }))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void submitApproval();
                  }}
                  className={inputClass}
                  placeholder="Enter password"
                  autoComplete="new-password"
                  disabled={modal.verifying}
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={closeModal}
                disabled={modal.verifying}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void submitApproval()}
                disabled={modal.verifying}
                className={`rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-60 ${
                  modal.action === 'restore' ? 'bg-rose-600 hover:bg-rose-700' : 'bg-slate-900 hover:bg-slate-700'
                }`}
              >
                {modal.verifying ? 'Verifying...' : modalButton}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
