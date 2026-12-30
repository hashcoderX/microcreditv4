'use client';

import axios from 'axios';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { getApiBaseUrl } from '@/lib/api';
import DashboardSidebar from '@/app/components/DashboardSidebar';
import SaaraChatWidget from '@/app/components/saara/SaaraChatWidget';
import {
  findBlockingHiddenWidget,
  readWidgetPreferenceCache,
  saveWidgetPreferenceCache,
  type WidgetPreferenceRow,
} from '@/lib/widgetRouteAccess';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const apiBaseUrl = getApiBaseUrl();
  const [checkingRouteAccess, setCheckingRouteAccess] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const checkRouteAccess = async () => {
      if (!pathname || !pathname.startsWith('/dashboard')) {
        if (!cancelled) setCheckingRouteAccess(false);
        return;
      }

      if (pathname === '/dashboard') {
        if (!cancelled) setCheckingRouteAccess(false);
        return;
      }

      const token = localStorage.getItem('token');
      if (!token) {
        if (!cancelled) setCheckingRouteAccess(false);
        return;
      }

      try {
        const response = await axios.get(`${apiBaseUrl}/dashboard/widgets`, {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
          },
        });

        const rows: WidgetPreferenceRow[] = Array.isArray(response.data?.widgets) ? response.data.widgets : [];
        saveWidgetPreferenceCache(token, rows);

        // A closed widget blocks its page, even when the URL is typed by hand.
        if (findBlockingHiddenWidget(pathname, rows)) {
          if (!cancelled) {
            setCheckingRouteAccess(false);
            router.replace('/dashboard?blocked=hidden-widget');
          }
          return;
        }
      } catch (error) {
        if (axios.isAxiosError(error) && (error.response?.status === 401 || error.response?.status === 403)) {
          localStorage.removeItem('token');
          localStorage.removeItem('auth_user');
          if (!cancelled) {
            setCheckingRouteAccess(false);
            router.replace('/');
          }
          return;
        }

        // Server not reachable: use the last widget list from this tab, so a closed widget
        // still blocks its page. With no saved list the page opens (work is not stopped).
        const cachedRows = readWidgetPreferenceCache(token);
        if (cachedRows && findBlockingHiddenWidget(pathname, cachedRows)) {
          if (!cancelled) {
            setCheckingRouteAccess(false);
            router.replace('/dashboard?blocked=hidden-widget');
          }
          return;
        }
      }

      if (!cancelled) {
        setCheckingRouteAccess(false);
      }
    };

    void checkRouteAccess();

    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl, pathname, router]);

  if (checkingRouteAccess) {
    return (
      // Neutral skeleton while the page access check runs (no coloured spinner).
      <div className="min-h-screen bg-slate-50" aria-busy="true" aria-label="Loading">
        <div className="h-14 border-b border-slate-200 bg-white" />
        <div className="space-y-4 px-4 py-6 sm:px-6 lg:px-8">
          <div className="h-5 w-48 animate-pulse rounded bg-slate-200" />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-28 animate-pulse rounded-lg border border-slate-200 bg-white" />
            ))}
          </div>
          <div className="h-64 animate-pulse rounded-lg border border-slate-200 bg-white" />
        </div>
      </div>
    );
  }

  return (
    <>
      <DashboardSidebar>{children}</DashboardSidebar>
      {/* Floating Saara AI chat button, above everything on every dashboard page. */}
      <SaaraChatWidget />
    </>
  );
}
