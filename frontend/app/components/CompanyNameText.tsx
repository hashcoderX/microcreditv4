'use client';

import axios from 'axios';
import { useEffect, useState } from 'react';
import { getApiBaseUrl } from '@/lib/api';

const FALLBACK_NAME = 'Desk of Finance';
const MAIN_COMPANY_CACHE_KEY = 'dof_main_company_name';

type StoredUser = {
  branch?: { name?: string | null } | null;
  employee?: {
    branch?: { name?: string | null } | null;
    branch_name?: string | null;
  } | null;
};

/**
 * Company name of the logged-in user: their own branch (company) name, otherwise the main
 * company (users without a branch, e.g. Super Admin). Dashboard pages render only in the
 * browser (the layout shows a spinner on the server), so reading localStorage here is safe.
 */
function readInitialCompanyName(): string {
  if (typeof window === 'undefined') return '';
  try {
    const raw = localStorage.getItem('auth_user');
    const user = raw ? (JSON.parse(raw) as StoredUser) : null;
    const fromUser = String(
      user?.branch?.name || user?.employee?.branch?.name || user?.employee?.branch_name || ''
    ).trim();
    if (fromUser) return fromUser;
    return String(localStorage.getItem(MAIN_COMPANY_CACHE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function useCompanyName(): string {
  const [name, setName] = useState<string>(readInitialCompanyName);

  useEffect(() => {
    if (name) return;
    const token = localStorage.getItem('token');
    if (!token) return;

    let cancelled = false;
    axios
      .get(`${getApiBaseUrl()}/companies`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      })
      .then((response) => {
        const list = (Array.isArray(response.data)
          ? response.data
          : Array.isArray(response.data?.data)
            ? response.data.data
            : []) as Array<{ name?: string | null; is_main_branch?: boolean | number | null }>;
        const main = list.find((company) => Boolean(Number(company?.is_main_branch))) || list[0];
        const mainName = String(main?.name || '').trim();
        if (!mainName) return;
        try {
          localStorage.setItem(MAIN_COMPANY_CACHE_KEY, mainName);
        } catch {
          // storage blocked: still show the name
        }
        if (!cancelled) setName(mainName);
      })
      .catch(() => {
        // keep the fallback name
      });

    return () => {
      cancelled = true;
    };
  }, [name]);

  return name || FALLBACK_NAME;
}

/** Drop-in replacement for the old "Desk of Finance" title text. */
export default function CompanyNameText() {
  const name = useCompanyName();
  return (
    <span title={name} suppressHydrationWarning>
      {name}
    </span>
  );
}
