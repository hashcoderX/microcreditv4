'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import {
  Eye,
  EyeOff,
  History,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  LogOut,
  ShieldCheck,
  TriangleAlert,
  UserCheck,
} from 'lucide-react';
import { getApiBaseUrl } from '@/lib/api';

const FALLBACK_LOGO = '/icons/icon-192.png';
// Background video for the login page (file in frontend/public/videos/).
// If the file is missing, or the user prefers reduced motion, the page shows the dark gradient instead.
const LOGIN_BG_VIDEO = '/videos/login-background.mp4';

const inputClass =
  'block w-full rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-green-600 focus:ring-2 focus:ring-green-600/30';

// Only list protections the system really has (see backend AuthController, routes and ActivityLogger).
const PROTECTIONS = [
  {
    icon: KeyRound,
    title: 'Protected passwords',
    text: 'Passwords are stored only in a one-way scrambled (hashed) form. No one can read them, not even an administrator.',
  },
  {
    icon: LockKeyhole,
    title: 'Limited sign-in attempts',
    text: 'Too many wrong sign-ins in a short time are blocked, to stop password guessing.',
  },
  {
    icon: UserCheck,
    title: 'Role-based access',
    text: 'Each staff member sees only the branches and features their role allows.',
  },
  {
    icon: History,
    title: 'Recorded actions',
    text: 'Deletions and important money changes are recorded in an activity log.',
  },
  {
    icon: LogOut,
    title: 'Secure sign-out',
    text: 'Signing out ends your session on the server, so it cannot be used again.',
  },
];

export default function Home() {
  const [mounted, setMounted] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [loading, setLoading] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  // Login error shown inside the card.
  const [error, setError] = useState('');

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
    setError('');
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
    } catch (err: unknown) {
      const status = axios.isAxiosError(err) ? err.response?.status : undefined;
      if (status === 429) {
        setError('Too many sign-in attempts. Please wait one minute and try again.');
        return;
      }

      const responseData = axios.isAxiosError(err) ? err.response?.data : null;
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

      setError(String(backendMessage || firstValidationError || 'Sign-in failed. Please check your user ID and password.'));
    } finally {
      setLoading(false);
    }
  };

  const checkCapsLock = (event: React.KeyboardEvent<HTMLInputElement>) => {
    setCapsLockOn(event.getModifierState('CapsLock'));
  };

  const displayName = businessName || 'Desk of Finance';
  const year = new Date().getFullYear();

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-neutral-950 px-4">
      {/* Dark gradient: always behind the video, and shown alone if the video cannot play. */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950" aria-hidden="true" />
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
      {/* Dark layer so the text stays easy to read on top of the video. */}
      <div className="pointer-events-none absolute inset-0 bg-black/55" aria-hidden="true" />

      <main className="relative z-10 flex flex-1 items-center justify-center py-10">
        <div className="dash-fade-in grid w-full max-w-5xl overflow-hidden rounded-xl border border-white/10 shadow-2xl lg:grid-cols-[1.05fr_1fr]">
          {/* Data protection panel (left on large screens, below the form on phones). */}
          <section
            aria-labelledby="protection-title"
            className="order-2 bg-slate-950/80 p-6 text-white backdrop-blur-sm sm:p-8 lg:order-1 lg:p-10"
          >
            <div className="hidden items-center gap-3 lg:flex">
              <img
                src={businessLogoUrl || FALLBACK_LOGO}
                alt={`${displayName} logo`}
                onError={(event) => {
                  const target = event.currentTarget;
                  if (target.src.includes(FALLBACK_LOGO)) return;
                  target.src = FALLBACK_LOGO;
                }}
                className="h-12 w-auto max-w-[140px] rounded bg-white/95 object-contain p-1"
              />
              <p className="text-base font-semibold leading-tight">{displayName}</p>
            </div>

            <div className="flex items-center gap-2 lg:mt-10">
              <ShieldCheck className="h-5 w-5 text-green-400" aria-hidden="true" />
              <h2 id="protection-title" className="text-lg font-semibold">
                How we protect your data
              </h2>
            </div>
            <p className="mt-2 text-sm text-white/70">
              This system holds customer and payment records. These protections keep that information safe.
            </p>

            <ul className="mt-6 space-y-4">
              {PROTECTIONS.map(({ icon: Icon, title, text }, index) => (
                <li key={title} className="login-rise flex gap-3" style={{ animationDelay: `${0.15 + index * 0.08}s` }}>
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-green-500/15 text-green-400">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold">{title}</p>
                    <p className="text-sm text-white/70">{text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          {/* Sign-in form */}
          <section aria-labelledby="signin-title" className="order-1 bg-white p-6 sm:p-8 lg:order-2 lg:p-10">
            <div className="mb-6 flex items-center gap-3 lg:hidden">
              <img
                src={businessLogoUrl || FALLBACK_LOGO}
                alt={`${displayName} logo`}
                onError={(event) => {
                  const target = event.currentTarget;
                  if (target.src.includes(FALLBACK_LOGO)) return;
                  target.src = FALLBACK_LOGO;
                }}
                className="h-11 w-auto max-w-[120px] object-contain"
              />
              <p className="text-base font-semibold leading-tight text-slate-900">{displayName}</p>
            </div>

            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-green-700">
              <LockKeyhole className="h-4 w-4" aria-hidden="true" />
              Secure staff sign-in
            </div>
            <h1 id="signin-title" className="mt-2 text-2xl font-semibold text-slate-900">
              Sign in to your account
            </h1>
            <p className="mt-1 text-sm text-slate-500">Enter your user ID or email and password.</p>

            {error ? (
              <div
                id="signin-error"
                role="alert"
                className="mt-5 flex gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
              >
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            ) : null}

            <form className="mt-6 space-y-4" onSubmit={handleLogin}>
              <div>
                <label htmlFor="email" className="mb-1 block text-sm font-medium text-slate-700">
                  User ID or email
                </label>
                <input
                  id="email"
                  name="login"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  autoFocus
                  required
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? 'signin-error' : undefined}
                  className={inputClass}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>

              <div>
                <label htmlFor="password" className="mb-1 block text-sm font-medium text-slate-700">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    aria-invalid={error ? true : undefined}
                    aria-describedby={capsLockOn ? 'caps-lock-warning' : error ? 'signin-error' : undefined}
                    className={`${inputClass} pr-11`}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onKeyUp={checkCapsLock}
                    onKeyDown={checkCapsLock}
                    onBlur={() => setCapsLockOn(false)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-md text-slate-500 hover:text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-600"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                  </button>
                </div>
                {capsLockOn ? (
                  <p id="caps-lock-warning" className="mt-1.5 flex items-center gap-1 text-xs font-medium text-amber-700">
                    <TriangleAlert className="h-3.5 w-3.5" aria-hidden="true" />
                    Caps Lock is on.
                  </p>
                ) : null}
              </div>

              <button
                type="submit"
                disabled={loading}
                className="flex w-full items-center justify-center gap-2 rounded-md bg-green-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-green-800 focus:outline-none focus:ring-2 focus:ring-green-600 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Signing in…
                  </>
                ) : (
                  'Sign in'
                )}
              </button>
            </form>

            <p className="mt-5 text-sm text-slate-500">
              Forgot your password? Please ask your system administrator to reset it.
            </p>

            <div className="mt-6 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-relaxed text-amber-900">
              <p className="font-semibold">Authorised staff only</p>
              <p className="mt-0.5">
                Customer information is confidential. Do not share your password with anyone. Our staff will never ask
                for it. Always sign out when you finish, especially on a shared computer.
              </p>
            </div>
          </section>
        </div>
      </main>

      <footer className="relative z-10 pb-6 text-center text-xs text-white/60">
        © {year} {displayName}. All rights reserved.
      </footer>
    </div>
  );
}
