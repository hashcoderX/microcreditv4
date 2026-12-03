'use client';

import PageSkeleton from '@/app/components/PageSkeleton';
import CompanyNameText from '@/app/components/CompanyNameText';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import { getApiBaseUrl } from '@/lib/api';
import { WidgetCloseGate } from '@/lib/useWidgetsFixed';
import {
  Banknote,
  Bell,
  ChevronLeft,
  ChevronRight,
  HandCoins,
  House,
  Landmark,
  ReceiptText,
  type LucideIcon,
} from 'lucide-react';

type CreditModule = {
  key: string;
  name: string;
  description: string;
  icon: LucideIcon;
  path: string;
  hidden?: boolean;
};

type AuthRole = {
  id?: number;
  name?: string;
};

type AuthUser = {
  id?: number;
  name?: string;
  email?: string;
  designation?: { id?: number; name?: string } | null;
  roles?: AuthRole[];
};

export default function CreditDashboardPage() {
  const [token, setToken] = useState('');
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [loadingWidgets, setLoadingWidgets] = useState(true);
  const [actionCenterTotalCount, setActionCenterTotalCount] = useState(0);
  const [hiddenWidgetKeys, setHiddenWidgetKeys] = useState<Set<string>>(new Set());
  const [widgetNotice, setWidgetNotice] = useState<{ open: boolean; title: string; message: string }>({
    open: false,
    title: '',
    message: '',
  });
  const router = useRouter();
  const apiBase = getApiBaseUrl();
  const officeCollectionWidgetKey = 'credit_widget_office_collection_center';

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
    } else {
      setToken(storedToken);
      void fetchWidgetPreferences(storedToken);
      void fetchNotificationPreview(storedToken);

      const storedUser = localStorage.getItem('auth_user');
      if (storedUser) {
        try {
          setAuthUser(JSON.parse(storedUser));
        } catch {
          setAuthUser(null);
        }
      }
    }
  }, [router]);

  const fetchNotificationPreview = async (authToken: string) => {
    try {
      const response = await axios.get(`${apiBase}/notifications/preview`, {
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
    router.push('/');
  };

  const displayName = String(authUser?.name || authUser?.email || 'User').trim();
  const roleName = String(authUser?.designation?.name || authUser?.roles?.[0]?.name || 'Staff').trim();

  const fetchWidgetPreferences = async (authToken: string) => {
    setLoadingWidgets(true);
    try {
      const response = await axios.get(`${apiBase}/dashboard/widgets`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const rows = Array.isArray(response.data?.widgets) ? response.data.widgets : [];
      const nextHidden = new Set<string>();
      for (const row of rows) {
        const key = String(row?.widget_key || '').trim();
        if (!key.startsWith('credit_widget_')) continue;
        if (row?.is_visible === false) {
          nextHidden.add(key);
        }
      }
      setHiddenWidgetKeys(nextHidden);
    } catch {
      setHiddenWidgetKeys(new Set());
    } finally {
      setLoadingWidgets(false);
    }
  };

  const saveWidgetPreference = async (widgetKey: string, isVisible: boolean) => {
    if (!token) return false;
    try {
      await axios.patch(
        `${apiBase}/dashboard/widgets`,
        { widget_key: widgetKey, is_visible: isVisible },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      return true;
    } catch {
      return false;
    }
  };

  const hideWidget = async (widgetKey: string) => {
    const previous = new Set(hiddenWidgetKeys);
    const next = new Set(hiddenWidgetKeys);
    next.add(widgetKey);
    setHiddenWidgetKeys(next);

    const ok = await saveWidgetPreference(widgetKey, false);
    if (!ok) {
      setHiddenWidgetKeys(previous);
      setWidgetNotice({
        open: true,
        title: 'Widget Update Failed',
        message: 'Failed to hide this card. Please try again.',
      });
    }
  };

  const modules: CreditModule[] = [
    {
      key: 'credit_widget_loan_management',
      name: 'Loan Management',
      description: 'Older loan records.',
      icon: ReceiptText,
      path: '/dashboard/loan',
      hidden: true,
    },
    {
      key: 'credit_widget_finance_management',
      name: 'Finance Management',
      description: 'Vehicle leasing and speed draft.',
      icon: Banknote,
      path: '/dashboard/finance',
    },
    {
      key: 'credit_widget_microfinance',
      name: 'Loan And Microfinance',
      description: 'Daily, weekly and monthly loans.',
      icon: Landmark,
      path: '/dashboard/microfinance',
    },
    {
      key: 'credit_widget_mortgage_management',
      name: 'Mortgage Management',
      description: 'Property-backed loans.',
      icon: House,
      path: '/dashboard/mortgages',
    },
  ];

  const visibleModules = modules.filter((module) => !module.hidden && !hiddenWidgetKeys.has(module.key));
  const showOfficeCollectionCard = !hiddenWidgetKeys.has(officeCollectionWidgetKey);

  if (!token || loadingWidgets) {
    return (
      <PageSkeleton />
    );
  }

  const closeButtonClass =
    'absolute right-3 top-3 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600';

  return (
    <div className="min-h-screen bg-slate-50">
      <nav className="border-b border-slate-200 bg-white">
        <div className="w-full px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => router.push('/dashboard')}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-200 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
                aria-label="Back to dashboard"
                title="Back to dashboard"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <div className="min-w-0">
                <p className="truncate text-[11px] font-medium text-slate-500">
                  <CompanyNameText />
                </p>
                <h1 className="truncate text-base font-semibold leading-tight text-slate-900 sm:text-lg">Credit</h1>
              </div>
            </div>

            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
              <div className="hidden text-right leading-tight sm:block">
                <p className="max-w-[220px] truncate text-xs font-semibold text-slate-900">{displayName}</p>
                <p className="truncate text-[11px] text-slate-500">{roleName}</p>
              </div>
              <button
                type="button"
                onClick={() => router.push('/dashboard/action-center')}
                className="flex w-full items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 sm:w-auto"
              >
                <Bell className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                Action Center
                <span
                  className={`inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full px-1.5 text-[11px] font-semibold ${
                    actionCenterTotalCount > 0 ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {actionCenterTotalCount}
                </span>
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

      <main className="w-full px-4 py-6 sm:px-6 lg:px-8">
        {showOfficeCollectionCard && (
          <section className="mb-8">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Office operations</h2>
            <div
              className="dash-fade-in group relative flex cursor-pointer flex-col gap-4 rounded-lg border border-slate-200 bg-white p-5 pr-12 transition-colors hover:border-cyan-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600 sm:flex-row sm:items-center sm:justify-between"
              onClick={() => router.push('/dashboard/office-collections')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  router.push('/dashboard/office-collections');
                }
              }}
              role="button"
              tabIndex={0}
            >
              <WidgetCloseGate>
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    void hideWidget(officeCollectionWidgetKey);
                  }}
                  className={closeButtonClass}
                  aria-label="Hide Office Collection Center widget"
                >
                  ×
                </button>
              </WidgetCloseGate>
              <div className="flex items-start gap-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-cyan-50 text-cyan-700 transition-colors group-hover:bg-cyan-100">
                  <HandCoins className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Collection Center</h3>
                  <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-500">
                    Collect installments for finance, microfinance and mortgages at the branch office desk.
                  </p>
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center justify-center gap-1 rounded-md bg-cyan-700 px-3 py-2 text-sm font-medium text-white transition-colors group-hover:bg-cyan-800">
                Open
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
          </section>
        )}

        <section>
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Credit products</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {visibleModules.map((module, index) => {
              const Icon = module.icon;
              return (
                <div
                  key={module.key}
                  role="button"
                  tabIndex={0}
                  onClick={() => router.push(module.path)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      router.push(module.path);
                    }
                  }}
                  style={{ animationDelay: `${index * 40}ms` }}
                  className="dash-fade-in dash-card-bg group relative cursor-pointer rounded-lg border border-slate-200 p-5 transition duration-200 hover:-translate-y-0.5 hover:border-cyan-300 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600 motion-reduce:hover:translate-y-0"
                >
                  <WidgetCloseGate>
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        void hideWidget(module.key);
                      }}
                      className={closeButtonClass}
                      aria-label={`Hide ${module.name} widget`}
                    >
                      ×
                    </button>
                  </WidgetCloseGate>
                  <div className="flex h-10 w-10 items-center justify-center rounded-md bg-cyan-50 text-cyan-700 transition-colors group-hover:bg-cyan-100">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h3 className="mt-4 text-sm font-semibold text-slate-900">{module.name}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">{module.description}</p>
                  <span className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-cyan-700 opacity-0 transition-opacity group-hover:opacity-100">
                    Open
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                </div>
              );
            })}
            {visibleModules.length === 0 && (
              <div className="col-span-full rounded-lg border border-amber-200 bg-amber-50 p-5 text-center">
                <p className="text-sm font-semibold text-amber-900">All credit cards are hidden.</p>
                <p className="mt-1 text-xs text-amber-700">Use dashboard restore with admin approval to show them again.</p>
              </div>
            )}
          </div>
        </section>
      </main>

      {widgetNotice.open && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/35"
            onClick={() => setWidgetNotice({ open: false, title: '', message: '' })}
          />
          <div className="relative w-full max-w-sm rounded-lg border border-slate-200 bg-white p-5 shadow-xl">
            <h3 className="text-base font-semibold text-slate-900">{widgetNotice.title}</h3>
            <p className="mt-2 text-sm text-slate-600">{widgetNotice.message}</p>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setWidgetNotice({ open: false, title: '', message: '' })}
                className="rounded-md bg-cyan-700 px-4 py-2 text-sm font-medium text-white hover:bg-cyan-800"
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
