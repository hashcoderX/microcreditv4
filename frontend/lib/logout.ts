import axios from 'axios';
import { getApiBaseUrl } from '@/lib/api';
import { clearWidgetPreferenceCache } from '@/lib/widgetRouteAccess';

/**
 * Log the user out everywhere: cancel the token on the server, then clear what the browser keeps
 * (token and the cached user details). Always clears the browser, even if the server call fails.
 */
export async function logoutUser(redirect: (path: string) => void): Promise<void> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;

  if (token) {
    try {
      await axios.post(
        `${getApiBaseUrl()}/logout`,
        {},
        { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, timeout: 5000 },
      );
    } catch {
      // Token may already be expired; the browser is still cleared below.
    }
  }

  try {
    localStorage.removeItem('token');
    localStorage.removeItem('auth_user');
    clearWidgetPreferenceCache();
  } catch {
    // Storage blocked: nothing to clear.
  }

  redirect('/');
}
