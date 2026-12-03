'use client';

import { BadgeCheck, FilePlus2, SearchCheck } from 'lucide-react';
import ModuleTopBar from '@/app/components/ModuleTopBar';
import PageSkeleton from '@/app/components/PageSkeleton';
import CompanyNameText from '@/app/components/CompanyNameText';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import { WidgetCloseGate } from '@/lib/useWidgetsFixed';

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

export default function LoanManagementPage() {
    const [token] = useState(() => {
        if (typeof window === 'undefined') {
            return '';
        }

        return localStorage.getItem('token') || '';
    });
    const [authUser, setAuthUser] = useState<AuthUser | null>(null);
    const [actionCenterTotalCount, setActionCenterTotalCount] = useState(0);
    const [hiddenWidgetKeys, setHiddenWidgetKeys] = useState<Set<string>>(new Set());
    const [widgetNotice, setWidgetNotice] = useState<{ open: boolean; title: string; message: string }>({
        open: false,
        title: '',
        message: '',
    });
    const router = useRouter();
    const widgetPrefix = 'mf_loans_widget_';

    const fetchNotificationPreview = async (authToken: string) => {
        try {
            const response = await axios.get('/api/notifications/preview', {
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
                message: 'Failed to hide this widget. Please try again.',
            });
        }
    };

    useEffect(() => {
        if (!token) {
            router.push('/');
        } else {
            queueMicrotask(() => {
                void fetchWidgetPreferences(token);
                void fetchNotificationPreview(token);
                const storedUser = localStorage.getItem('auth_user');
                if (storedUser) {
                    try {
                        setAuthUser(JSON.parse(storedUser));
                    } catch {
                        setAuthUser(null);
                    }
                }
            });
        }
    }, [router, token]);

    const handleLogout = () => {
        localStorage.removeItem('token');
        localStorage.removeItem('auth_user');
        router.push('/');
    };

    const displayName = String(authUser?.name || authUser?.email || 'User').trim();
    const roleName = String(authUser?.designation?.name || authUser?.roles?.[0]?.name || 'Staff').trim();

    const options = [
        {
            key: `${widgetPrefix}request_loan`,
            title: 'Request Loan',
            description: 'Create and submit new loan requests for customers.',
            icon: FilePlus2,
            color: 'bg-emerald-500',
            bgColor: 'bg-emerald-50',
            accent: 'bg-emerald-500',
            tag: 'Origination',
            path: '/dashboard/microfinance/loans/request',
        },
        {
            key: `${widgetPrefix}loan_approvals`,
            title: 'Loan Approvals',
            description: 'Review pending approvals and approve or reject loans.',
            icon: SearchCheck,
            color: 'bg-amber-500',
            bgColor: 'bg-amber-50',
            accent: 'bg-amber-500',
            tag: 'Decision Desk',
            path: '/dashboard/microfinance/loans/approvals',
        },
        {
            key: `${widgetPrefix}released_loans`,
            title: 'View Released Loans',
            description: 'View all disbursed/released loans with status details.',
            icon: BadgeCheck,
            color: 'bg-blue-500',
            bgColor: 'bg-blue-50',
            accent: 'bg-cyan-500',
            tag: 'Portfolio',
            path: '/dashboard/microfinance/loans/released',
        },
    ];
    const visibleOptions = options.filter((option) => !hiddenWidgetKeys.has(option.key));

    if (!token) {
        return (
            <PageSkeleton />
        );
    }

    return (
        <div className="min-h-screen bg-slate-50 px-4 py-8 relative overflow-hidden">
            

            <ModuleTopBar
              title="Loans"
              onBack={() => router.push('/dashboard/microfinance')}
              backLabel="Back to Microfinance"
              actionCenterCount={actionCenterTotalCount}
              displayName={displayName}
              roleName={roleName}
              onLogout={handleLogout}
              inset
            />

            <div className="max-w-none mx-auto space-y-8 relative z-10">
                <div className="bg-white rounded-lg shadow-sm border border-slate-200 p-6 md:p-8">
                    <div className="flex items-start justify-between gap-4 flex-wrap">
                        <div>
                            <span className="inline-flex items-center gap-2 rounded-full border border-cyan-200 bg-cyan-50 px-3 py-1 text-xs font-semibold tracking-wide text-cyan-700 uppercase">
                                Credit Operations Hub
                            </span>
                            <h1 className="text-slate-900 mt-3 text-xl font-semibold">Loan Management</h1>
                            <p className="text-sm md:text-base text-slate-600 mt-2 max-w-2xl">
                                Orchestrate the full loan lifecycle from origination to approval and released portfolio monitoring in one workspace.
                            </p>
                        </div>
                        <button
                            onClick={() => router.push('/dashboard/microfinance')}
                            className="px-4 py-2.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold border border-slate-200 shadow-sm"
                        >
                            Back
                        </button>
                    </div>

                    <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="rounded-lg border border-cyan-100 bg-white p-4">
                            <p className="text-xs text-slate-500 uppercase tracking-wide">Workspaces</p>
                            <p className="text-2xl font-extrabold text-slate-900 mt-1">{visibleOptions.length}</p>
                        </div>
                        <div className="rounded-lg border border-cyan-100 bg-white p-4">
                            <p className="text-xs text-slate-500 uppercase tracking-wide">Status</p>
                            <p className="text-2xl font-extrabold text-emerald-700 mt-1">Ready</p>
                        </div>
                        <div className="rounded-lg border border-cyan-100 bg-white p-4">
                            <p className="text-xs text-slate-500 uppercase tracking-wide">Mode</p>
                            <p className="text-2xl font-extrabold text-slate-900 mt-1">Production</p>
                        </div>
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                    {visibleOptions.map((option, index) => (
                        <button
                            key={option.key}
                            type="button"
                            onClick={() => router.push(option.path)}
                            className="group relative text-left bg-white rounded-lg shadow-sm transition cursor-pointer border border-slate-200 overflow-hidden hover:-translate-y-0.5 hover:scale-[1.01]"
                            style={{ animationDelay: `${index * 70}ms` }}
                        >
                            <div className={`absolute inset-0 r ${option.bgColor} opacity-40 group-hover:opacity-100 transition-opacity duration-500`}></div>
                            

                            <div className="relative p-6">
                                <WidgetCloseGate>
                                    <span
                                        role="button"
                                        tabIndex={0}
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            void hideWidget(option.key);
                                        }}
                                        onKeyDown={(event) => {
                                            if (event.key === 'Enter' || event.key === ' ') {
                                                event.preventDefault();
                                                event.stopPropagation();
                                                void hideWidget(option.key);
                                            }
                                        }}
                                        className="absolute right-3 top-3 z-10 inline-flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-xs text-slate-500 hover:border-red-200 hover:text-red-600"
                                        aria-label={`Hide ${option.title} widget`}
                                    >
                                        ×
                                    </span>
                                </WidgetCloseGate>
                                <div className="flex items-start justify-between mb-4">
                                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-cyan-50 text-cyan-700 transition-colors group-hover:bg-cyan-100">
                                        <option.icon className="h-5 w-5" aria-hidden="true" />
                                    </div>
                                    <span className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1 text-[11px] font-semibold text-slate-700">
                                        <span className={`h-2 w-2 rounded-full ${option.accent}`}></span>
                                        {option.tag}
                                    </span>
                                </div>

                                <h3 className="text-base font-semibold text-slate-900">{option.title}</h3>
                                <p className="mt-2 text-sm text-slate-600 leading-relaxed">{option.description}</p>

                                <div className="mt-5 flex items-center gap-2 text-sm font-semibold text-slate-700 group-hover:text-slate-900">
                                    Open Workspace
                                    <svg className="w-4 h-4 transition-transform duration-300 group-hover:translate-x-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                                    </svg>
                                </div>

                                <div className="absolute bottom-0 left-0 h-1 w-0 bg-cyan-500 group-hover:w-full transition"></div>
                            </div>
                        </button>
                    ))}
                </div>
                {visibleOptions.length === 0 && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
                        All loan workspace widgets are hidden. Use &quot;Restore Hidden Widgets&quot; on dashboard to show them again.
                    </div>
                )}
            </div>
            {widgetNotice.open && (
                <div className="fixed inset-0 z-[95] flex items-center justify-center p-4">
                    <div className="absolute inset-0 bg-black/35" onClick={() => setWidgetNotice({ open: false, title: '', message: '' })} />
                    <div className="relative w-full max-w-sm rounded-lg border border-cyan-100 bg-white p-5 shadow-sm">
                        <h3 className="text-base font-bold text-slate-900">{widgetNotice.title}</h3>
                        <p className="mt-2 text-sm text-slate-600">{widgetNotice.message}</p>
                        <div className="mt-4 flex justify-end">
                            <button
                                type="button"
                                onClick={() => setWidgetNotice({ open: false, title: '', message: '' })}
                                className="rounded-lg bg-cyan-600 px-4 py-2 text-sm font-semibold text-white hover:bg-cyan-700"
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
