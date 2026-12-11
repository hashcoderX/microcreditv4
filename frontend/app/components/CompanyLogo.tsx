'use client';

import axios from 'axios';
import { useEffect, useState } from 'react';
import { getApiBaseUrl, resolveStorageAssetUrl } from '@/lib/api';

const LOGO_CACHE_KEY = 'dof_company_logo_url';
const LOGO_UPDATED_EVENT = 'dof-company-logo-updated';

type StoredUser = {
  branch_id?: number | string | null;
  branch?: { id?: number | string | null } | null;
  employee?: {
    branch_id?: number | string | null;
    branch?: { id?: number | string | null } | null;
  } | null;
};

type CompanyRow = {
  id?: number | string | null;
  is_main_branch?: boolean | number | null;
  logo_url?: string | null;
  logo_path?: string | null;
};

function readCachedLogo(): string {
  if (typeof window === 'undefined') return '';
  try {
    return String(localStorage.getItem(LOGO_CACHE_KEY) || '').trim();
  } catch {
    return '';
  }
}

function userBranchId(): number | null {
  try {
    const raw = localStorage.getItem('auth_user');
    const user = raw ? (JSON.parse(raw) as StoredUser) : null;
    const id = Number(user?.branch?.id || user?.branch_id || user?.employee?.branch?.id || user?.employee?.branch_id || 0);
    return id > 0 ? id : null;
  } catch {
    return null;
  }
}

function logoOf(company?: CompanyRow | null): string {
  const path = String(company?.logo_path || '').trim();
  const id = Number(company?.id || 0);
  // The /media route works on Windows setups where public/storage is not a symlink.
  // The stored file name changes on every upload, so it doubles as a cache key.
  if (path && id > 0) return `/media/companies/${id}/logo?v=${encodeURIComponent(path.split('/').pop() || path)}`;
  return resolveStorageAssetUrl(String(company?.logo_url || '').trim());
}

// One request per page load, shared by every logo on the page.
let pendingLookup: Promise<string> | null = null;

function lookupLogo(): Promise<string> {
  if (pendingLookup) return pendingLookup;
  const token = localStorage.getItem('token');
  if (!token) return Promise.resolve(readCachedLogo());

  pendingLookup = axios
    .get(`${getApiBaseUrl()}/companies`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    })
    .then((response) => {
      const list = (Array.isArray(response.data)
        ? response.data
        : Array.isArray(response.data?.data)
          ? response.data.data
          : []) as CompanyRow[];
      const branchId = userBranchId();
      const own = branchId ? list.find((company) => Number(company?.id) === branchId) : undefined;
      const main = list.find((company) => Boolean(Number(company?.is_main_branch))) || list[0];
      // The user's own branch logo first, otherwise the main company logo.
      const url = logoOf(own) || logoOf(main);
      try {
        if (url) localStorage.setItem(LOGO_CACHE_KEY, url);
        else localStorage.removeItem(LOGO_CACHE_KEY);
      } catch {
        // storage blocked: still show the logo
      }
      return url;
    })
    .catch(() => readCachedLogo());

  return pendingLookup;
}

/** Call after a company logo is uploaded so open pages show the new logo. */
export function refreshCompanyLogo(): void {
  pendingLookup = null;
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(LOGO_UPDATED_EVENT));
}

export function useCompanyLogo(): string {
  const [url, setUrl] = useState<string>(readCachedLogo);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      lookupLogo().then((value) => {
        if (!cancelled) setUrl(value);
      });
    };
    load();
    window.addEventListener(LOGO_UPDATED_EVENT, load);
    return () => {
      cancelled = true;
      window.removeEventListener(LOGO_UPDATED_EVENT, load);
    };
  }, []);

  return url;
}

type CompanyLogoProps = {
  /** Size and shape of the box, e.g. "h-8 w-8 rounded-md". */
  className?: string;
  /** Background of the "DOF" badge shown when there is no logo. */
  fallbackClassName?: string;
  /** Text size of the "DOF" badge. */
  textClassName?: string;
};

/** Company logo, or the old "DOF" badge when no logo is uploaded (or it fails to load). */
export default function CompanyLogo({
  className = 'h-8 w-8 rounded-md',
  fallbackClassName = 'bg-cyan-700',
  textClassName = 'text-xs',
}: CompanyLogoProps) {
  const url = useCompanyLogo();
  const [failedUrl, setFailedUrl] = useState('');

  if (url && failedUrl !== url) {
    return (
      <span className={`flex shrink-0 items-center justify-center overflow-hidden border border-slate-200 bg-white ${className}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt="Company logo" className="h-full w-full object-contain" onError={() => setFailedUrl(url)} />
      </span>
    );
  }

  return (
    <span className={`flex shrink-0 items-center justify-center font-bold text-white ${fallbackClassName} ${className} ${textClassName}`}>
      DOF
    </span>
  );
}
