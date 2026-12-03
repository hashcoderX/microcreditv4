'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import { getApiBaseUrl } from '@/lib/api';

const FALLBACK_LOGO = '/icons/icon-192.png';
// Background video for the login page (file in frontend/public/videos/).
// If the file is missing the page shows the same dark background without video.
const LOGIN_BG_VIDEO = '/videos/12716-241674181_medium.mp4';

const inputClass =
  'block w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder-slate-400 outline-none focus:border-green-600 focus:ring-1 focus:ring-green-600';

export default function Home() {
  const [mounted, setMounted] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  // Message shown inside the card (login error, or "password reset" success).
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotPassword, setForgotPassword] = useState('');
  const [forgotPasswordConfirm, setForgotPasswordConfirm] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotError, setForgotError] = useState('');

  const [businessName, setBusinessName] = useState('');
  const [businessLogoUrl, setBusinessLogoUrl] = useState('');
  const router = useRouter();

  useEffect(() => {
    setMounted(true);

    void (async () => {
      try {
        const response = await axios.get('/media/company/profile');
        const name = String(response.data?.name || '').trim();
        const logoUrl = String(response.data?.logo_url || '').trim();
        if (name) setBusinessName(name);
        if (logoUrl) setBusinessLogoUrl(logoUrl);
      } catch {
        setBusinessName('');
      }
    })();
  }, []);

  if (!mounted) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-neutral-950">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-white/20 border-t-green-500" />
      </div>
    );
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setNotice(null);
    try {
      const response = await axios.post(`${getApiBaseUrl()}/login`, {
        login: email.trim(),
        password: password.trim(),
      });
      localStorage.setItem('token', response.data.token);
      if (response.data?.user) {
        localStorage.setItem('auth_user', JSON.stringify(response.data.user));
      }
      router.push('/dashboard');
    } catch (error: unknown) {
      const responseData = axios.isAxiosError(error) ? error.response?.data : null;
      const backendMessage = responseData && typeof responseData === 'object' ? (responseData as { message?: unknown }).message : null;
      const backendErrors = responseData && typeof responseData === 'object' ? (responseData as { errors?: unknown }).errors : null;

      let firstValidationError = '';
      if (backendErrors && typeof backendErrors === 'object') {
        const errorMap = backendErrors as Record<string, unknown>;
        const firstKey = Object.keys(errorMap)[0];
        const firstValue = firstKey ? errorMap[firstKey] : undefined;
        if (Array.isArray(firstValue) && firstValue[0]) {
          firstValidationError = String(firstValue[0]);
        } else if (firstValue) {
          firstValidationError = String(firstValue);
        }
      }

      setNotice({
        type: 'error',
        text: String(backendMessage || firstValidationError || 'Login failed. Please check your user ID and password.'),
      });
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotError('');

    if (forgotPassword !== forgotPasswordConfirm) {
      setForgotError('New password and confirm password do not match.');
      return;
    }

    setForgotLoading(true);
    try {
      const response = await axios.post(`${getApiBaseUrl()}/forgot-password`, {
        email: forgotEmail.trim().toLowerCase(),
        password: forgotPassword,
        password_confirmation: forgotPasswordConfirm,
      });

      setShowForgotModal(false);
      setForgotEmail('');
      setForgotPassword('');
      setForgotPasswordConfirm('');
      setNotice({ type: 'success', text: String(response?.data?.message || 'Password reset successful. You can sign in now.') });
    } catch (error: unknown) {
      const responseData = axios.isAxiosError(error) ? error.response?.data : null;
      const message =
        (responseData && typeof responseData === 'object' && typeof (responseData as { message?: unknown }).message === 'string'
          ? (responseData as { message: string }).message
          : null) ||
        (responseData && typeof responseData === 'object'
          ? (responseData as { errors?: { email?: string[]; password?: string[] } }).errors?.email?.[0] ||
            (responseData as { errors?: { email?: string[]; password?: string[] } }).errors?.password?.[0]
          : null) ||
        'Failed to reset password.';
      setForgotError(String(message));
    } finally {
      setForgotLoading(false);
    }
  };

  const displayName = businessName || 'Desk of Finance';

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-neutral-950 px-4">
      {/* Background video (muted, looping). Hidden when the user prefers reduced motion or the file is missing. */}
      {!videoFailed ? (
        <video
          className="pointer-events-none absolute inset-0 h-full w-full object-cover motion-reduce:hidden"
          src={LOGIN_BG_VIDEO}
          autoPlay
          muted
          loop
          playsInline
          preload="auto"
          aria-hidden="true"
          onError={() => setVideoFailed(true)}
        />
      ) : null}
      {/* Dark layer so the card and text stay easy to read on top of the video. */}
      <div className="pointer-events-none absolute inset-0 bg-black/55" aria-hidden="true" />

      <main className="relative z-10 flex flex-1 items-center justify-center py-10">
        <div className="w-full max-w-sm">
          <div className="mb-6 flex flex-col items-center text-center">
            <img
              src={businessLogoUrl || FALLBACK_LOGO}
              alt={`${displayName} logo`}
              onError={(event) => {
                const target = event.currentTarget;
                if (target.src.includes(FALLBACK_LOGO)) return;
                target.src = FALLBACK_LOGO;
              }}
              className="h-16 w-auto max-w-[180px] object-contain"
            />
            <p className="mt-3 text-base font-semibold text-white drop-shadow">{displayName}</p>
          </div>

          <div className="rounded-lg border border-white/10 bg-white p-6 shadow-2xl sm:p-8">
            <h1 className="text-xl font-semibold text-slate-900">Sign in</h1>
            <p className="mt-1 text-sm text-slate-500">Enter your user ID or email and password.</p>

            {notice ? (
              <div
                role={notice.type === 'error' ? 'alert' : 'status'}
                className={`mt-5 rounded-md border px-3 py-2 text-sm ${
                  notice.type === 'error'
                    ? 'border-red-200 bg-red-50 text-red-700'
                    : 'border-green-200 bg-green-50 text-green-700'
                }`}
              >
                {notice.text}
              </div>
            ) : null}

            <form className="mt-5 space-y-4" onSubmit={handleLogin}>
              <div>
                <label htmlFor="email" className="mb-1 block text-sm font-medium text-slate-700">
                  User ID or email
                </label>
                <input
                  id="email"
                  name="login"
                  type="text"
                  autoComplete="username"
                  required
                  className={inputClass}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label htmlFor="password" className="block text-sm font-medium text-slate-700">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="text-xs text-slate-500 hover:text-slate-800"
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
                <input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  className={inputClass}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-md bg-green-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-green-800 focus:outline-none focus:ring-2 focus:ring-green-600 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? 'Signing in…' : 'Sign in'}
              </button>
            </form>

            <div className="mt-5 text-center">
              <button
                type="button"
                onClick={() => {
                  setForgotEmail(email.includes('@') ? email.trim().toLowerCase() : '');
                  setForgotError('');
                  setShowForgotModal(true);
                }}
                className="text-sm text-green-700 hover:underline"
              >
                Forgot your password?
              </button>
            </div>
          </div>
        </div>
      </main>

      <footer className="relative z-10 pb-6 text-center text-xs text-white/60">
        © {new Date().getFullYear()} {displayName}
      </footer>

      {showForgotModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-title"
        >
          <div className="w-full max-w-sm rounded-lg border border-slate-200 bg-white p-6 shadow-lg">
            <h2 id="reset-title" className="text-lg font-semibold text-slate-900">Reset password</h2>
            <p className="mt-1 text-sm text-slate-500">Enter your email and choose a new password.</p>

            {forgotError ? (
              <div role="alert" className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {forgotError}
              </div>
            ) : null}

            <form className="mt-4 space-y-3" onSubmit={handleForgotPassword}>
              <div>
                <label htmlFor="forgot-email" className="mb-1 block text-sm font-medium text-slate-700">Email</label>
                <input
                  id="forgot-email"
                  type="email"
                  required
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div>
                <label htmlFor="forgot-password" className="mb-1 block text-sm font-medium text-slate-700">New password</label>
                <input
                  id="forgot-password"
                  type="password"
                  minLength={8}
                  required
                  value={forgotPassword}
                  onChange={(e) => setForgotPassword(e.target.value)}
                  className={inputClass}
                  placeholder="At least 8 characters"
                />
              </div>

              <div>
                <label htmlFor="forgot-password-confirm" className="mb-1 block text-sm font-medium text-slate-700">Confirm new password</label>
                <input
                  id="forgot-password-confirm"
                  type="password"
                  minLength={8}
                  required
                  value={forgotPasswordConfirm}
                  onChange={(e) => setForgotPasswordConfirm(e.target.value)}
                  className={inputClass}
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    if (forgotLoading) return;
                    setShowForgotModal(false);
                  }}
                  className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={forgotLoading}
                  className="rounded-md bg-green-700 px-4 py-2 text-sm font-semibold text-white hover:bg-green-800 disabled:opacity-60"
                >
                  {forgotLoading ? 'Resetting…' : 'Reset password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
