export type StoredAuthUser = {
  email?: string | null;
  designation?: { name?: string | null } | null;
  roles?: Array<{ name?: string | null }> | null;
};

export function readStoredAuthUser(): StoredAuthUser | null {
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem('auth_user') : null;
    return raw ? (JSON.parse(raw) as StoredAuthUser) : null;
  } catch {
    return null;
  }
}

/** Same rule as the server (User::isSuperAdmin). Only hides screens: the server still checks every request. */
export function isSuperAdminUser(user: StoredAuthUser | null): boolean {
  if (!user) return false;
  const email = String(user.email || '').trim().toLowerCase();
  if (email === 'superadmin@softcodelk.com') return true;
  if (String(user.designation?.name || '').toLowerCase().includes('super admin')) return true;
  return (user.roles || []).some((role) => String(role?.name || '').toLowerCase().includes('super admin'));
}
