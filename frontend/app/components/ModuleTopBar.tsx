'use client';

import type { ReactNode } from 'react';
import { Bell, ChevronLeft } from 'lucide-react';
import { useRouter } from 'next/navigation';
import CompanyNameText from '@/app/components/CompanyNameText';

type ModuleTopBarProps = {
  /** Page name shown under the company name. */
  title: string;
  /** Back button action. Leave empty to hide the back button. */
  onBack?: () => void;
  backLabel?: string;
  /** Action Center count. Leave undefined to hide the Action Center button. */
  actionCenterCount?: number;
  displayName?: string;
  roleName?: string;
  onLogout?: () => void;
  /** Extra buttons on the right. */
  actions?: ReactNode;
  /** true when the bar sits inside a padded page (draws a card instead of a full-width bar). */
  inset?: boolean;
};

/** Plain top bar shared by Finance, Microfinance and Mortgage pages (same look as the dashboard). */
export default function ModuleTopBar({
  title,
  onBack,
  backLabel = 'Back',
  actionCenterCount,
  displayName,
  roleName,
  onLogout,
  actions,
  inset = false,
}: ModuleTopBarProps) {
  const router = useRouter();

  return (
    <nav className={inset ? 'rounded-lg border border-slate-200 bg-white' : 'border-b border-slate-200 bg-white'}>
      <div className={inset ? 'px-4' : 'w-full px-4 sm:px-6 lg:px-8'}>
        <div className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            {onBack ? (
              <button
                type="button"
                onClick={onBack}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-200 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
                aria-label={backLabel}
                title={backLabel}
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
            <div className="min-w-0">
              <p className="truncate text-[11px] font-medium text-slate-500">
                <CompanyNameText />
              </p>
              <h1 className="truncate text-base font-semibold leading-tight text-slate-900 sm:text-lg">{title}</h1>
            </div>
          </div>

          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
            {actions}
            {displayName ? (
              <div className="hidden text-right leading-tight sm:block">
                <p className="max-w-[220px] truncate text-xs font-semibold text-slate-900">{displayName}</p>
                {roleName ? <p className="truncate text-[11px] text-slate-500">{roleName}</p> : null}
              </div>
            ) : null}
            {actionCenterCount !== undefined ? (
              <button
                type="button"
                onClick={() => router.push('/dashboard/action-center')}
                className="flex w-full items-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 sm:w-auto"
              >
                <Bell className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                Action Center
                <span
                  className={`inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full px-1.5 text-[11px] font-semibold ${
                    actionCenterCount > 0 ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {actionCenterCount}
                </span>
              </button>
            ) : null}
            {onLogout ? (
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex w-full items-center justify-center rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700 sm:w-auto"
              >
                Logout
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </nav>
  );
}
