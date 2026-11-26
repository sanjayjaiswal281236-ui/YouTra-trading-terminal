import React, { useState, useEffect } from 'react';
import {
  Mail,
  Lock,
  User,
  Phone,
  KeyRound,
  ShieldCheck,
  Clock,
  Sun,
  Moon,
  LogOut,
  RefreshCw,
  AlertCircle,
} from 'lucide-react';
import { PublicAppUser, SubscriptionSettings } from '../types/users';
import { useTheme } from '../context/ThemeContext';
import { apiFetch, setUserAuthToken } from '../utils/nativeBridge';
import { formatDubaiDateTime } from '../utils/dubaiTime';
import { isGoogleLoginAvailable, signInWithGooglePopup } from '../firebase';

interface UserAuthScreenProps {
  mode: 'auth' | 'locked';
  adminEmail: string;
  adminClaimRequired: boolean;
  lockedUser?: PublicAppUser | null;
  settings: SubscriptionSettings;
  onAuthSuccess: (user: PublicAppUser, settings: SubscriptionSettings) => void;
  onRefreshStatus?: () => Promise<void>;
  onLogout?: () => Promise<void>;
}

const GoogleMark: React.FC<{ className?: string }> = ({ className = 'w-[18px] h-[18px]' }) => (
  <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.29A7.22 7.22 0 0 1 4.9 12c0-.79.14-1.56.38-2.29V6.61H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4-3.1z"
    />
    <path
      fill="#EA4335"
      d="M12 4.77c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.61l4 3.1C6.23 6.88 8.88 4.77 12 4.77z"
    />
  </svg>
);

export const UserAuthScreen: React.FC<UserAuthScreenProps> = ({
  mode,
  adminEmail,
  adminClaimRequired,
  lockedUser,
  settings,
  onAuthSuccess,
  onRefreshStatus,
  onLogout,
}) => {
  const { isLight, toggleTheme } = useTheme();
  const [tab, setTab] = useState<'login' | 'register' | 'claim'>(
    adminClaimRequired ? 'claim' : 'login'
  );
  const [email, setEmail] = useState<string>(adminClaimRequired ? adminEmail : '');
  const [fullName, setFullName] = useState<string>(adminClaimRequired ? 'Sanjay Jaiswal' : '');
  const [mobile, setMobile] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [pin, setPin] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);
  const [googleBusy, setGoogleBusy] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const googleReady = isGoogleLoginAvailable();

  useEffect(() => {
    if (adminClaimRequired && tab === 'claim' && !email) {
      setEmail(adminEmail);
    }
  }, [adminClaimRequired, adminEmail, tab, email]);

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setGoogleBusy(true);
    let idToken = '';
    try {
      const popupResult = await signInWithGooglePopup();
      idToken = popupResult.idToken;
    } catch (err: any) {
      const code = String(err?.code || '');
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setErrorMsg('Google sign-in popup was closed. Tap Continue with Google to try again.');
      } else if (code === 'auth/popup-blocked') {
        setErrorMsg('Pop-up was blocked by your browser. Please allow pop-ups for YouTra Pro and try again.');
      } else if (code === 'auth/unauthorized-domain') {
        setErrorMsg(
          `This domain (${window.location.hostname}) is not authorized in Firebase Auth. Add it under Firebase Console → Authentication → Settings → Authorised domains.`
        );
      } else if (code === 'auth/network-request-failed') {
        setErrorMsg('Could not reach Google sign-in servers. Check your internet connection or disable any ad/tracker blocker and retry.');
      } else if (code === 'auth/operation-not-allowed') {
        setErrorMsg('Google Sign-In is disabled in Firebase Console. Enable Google under Authentication → Sign-in method.');
      } else {
        setErrorMsg(err?.message || 'Unable to start Google sign-in popup. Please try again.');
      }
      setGoogleBusy(false);
      return;
    }

    try {
      const postToken = () =>
        apiFetch(
          '/api/users/google-login',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ idToken }),
          },
          20000
        );

      let res: Response;
      try {
        res = await postToken();
      } catch {
        // Retry once after brief delay in case connection dropped while switching back from Google popup
        await new Promise(r => setTimeout(r, 400));
        res = await postToken();
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || `Server verification failed (HTTP ${res.status}). Please try again.`);
        return;
      }
      if (data.token) {
        setUserAuthToken(data.token);
      }
      if (data.user) {
        onAuthSuccess(data.user, data.settings || settings);
      }
    } catch (err: any) {
      setErrorMsg(
        `Could not reach YouTra Pro server after Google sign-in (${err?.message || 'network error'}). Please refresh the page and try again.`
      );
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setBusy(true);
    try {
      const endpoint =
        tab === 'claim'
          ? '/api/users/claim-admin'
          : tab === 'register'
          ? '/api/users/register'
          : '/api/users/login';

      const body =
        tab === 'claim'
          ? { email, fullName, mobile, password, pin }
          : tab === 'register'
          ? { fullName, email, mobile, password, pin }
          : { email, password };

      const res = await apiFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || 'Authentication failed. Please check your details.');
        return;
      }
      if (data.token) {
        setUserAuthToken(data.token);
      }
      if (data.user) {
        onAuthSuccess(data.user, data.settings || settings);
      }
    } catch {
      setErrorMsg('Network error. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  // Locked / Subscription Expired or Deactivated Screen
  if (mode === 'locked' && lockedUser) {
    const isDeactivated = lockedUser.lockReason === 'DEACTIVATED';
    return (
      <div className="min-h-terminal-viewport flex flex-col bg-slate-50 dark:bg-[#070a0f] text-slate-900 dark:text-white px-4 py-6">
        <div className="max-w-md w-full mx-auto flex items-center justify-between mb-6">
          <div className="flex items-center gap-2.5">
            <img
              src="/pwa-192x192.png?v=3"
              alt="YouTra Pro"
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-800 object-cover"
            />
            <div>
              <div className="text-[16px] font-bold leading-none">YouTra Pro</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Multi Portfolio Bot</div>
            </div>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle theme"
            className="w-10 h-10 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0e131b] flex items-center justify-center cursor-pointer"
          >
            {isLight ? <Moon className="w-4 h-4 text-slate-700" /> : <Sun className="w-4 h-4 text-amber-400" />}
          </button>
        </div>

        <div className="max-w-md w-full mx-auto rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#1f2937] p-6 shadow-xs space-y-5 my-auto">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 flex items-center justify-center shrink-0">
              <Clock className="w-6 h-6 text-rose-600 dark:text-rose-400" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight">
                {isDeactivated ? 'Account Deactivated' : 'Access Timer Expired'}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {lockedUser.fullName} · {lockedUser.email}
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#1f2937] p-4 text-center space-y-1">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Remaining Access Time</div>
            <div className="text-2xl font-bold tabular-nums tracking-tight text-rose-600 dark:text-rose-400">
              00d 00h 00m 00s
            </div>
            {lockedUser.expiresAt && !isDeactivated && (
              <div className="text-[11.5px] text-slate-500 dark:text-slate-400">
                Expired on {formatDubaiDateTime(lockedUser.expiresAt)}
              </div>
            )}
          </div>

          <div className="space-y-2.5 text-[13px] leading-relaxed text-slate-600 dark:text-slate-300">
            <p>
              {isDeactivated
                ? 'Your YouTra Pro account has been deactivated by the administrator.'
                : `Your ${settings.trialDays}-day free trial or ${settings.subscriptionDays}-day subscription period has ended.`}
            </p>
            <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-500/30 p-3.5 space-y-1.5">
              <div className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                Monthly Subscription: ${settings.monthlyFeeUsd} / {settings.subscriptionDays} Days
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-300">
                Send your registered Email ID (<strong>{lockedUser.email}</strong>) and payment receipt to{' '}
                <strong className="text-slate-900 dark:text-white">{settings.adminContactEmail}</strong>. Your account unlocks immediately for {settings.subscriptionDays} days once Admin confirms.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => onRefreshStatus?.()}
              className="h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Check Activation
            </button>
            <button
              type="button"
              onClick={() => onLogout?.()}
              className="h-11 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#141b26] dark:hover:bg-[#1c2635] text-slate-800 dark:text-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-terminal-viewport flex flex-col bg-slate-50 dark:bg-[#070a0f] text-slate-900 dark:text-white px-4 py-6">
      <div className="max-w-md w-full mx-auto flex items-center justify-between mb-6">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-[#04101f] border border-slate-700/60 overflow-hidden flex items-center justify-center shadow-xs">
            <img
              src="/pwa-192x192.png?v=3"
              alt="YouTra Pro"
              referrerPolicy="no-referrer"
              className="w-10 h-10 object-cover"
            />
          </div>
          <div>
            <div className="text-[16px] font-bold leading-none">YouTra Pro</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Multi Portfolio Bot</div>
          </div>
        </div>
        <button
          type="button"
          onClick={toggleTheme}
          aria-label="Toggle theme"
          className="w-10 h-10 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0e131b] flex items-center justify-center cursor-pointer"
        >
          {isLight ? <Moon className="w-4 h-4 text-slate-700" /> : <Sun className="w-4 h-4 text-amber-400" />}
        </button>
      </div>

      <div className="max-w-md w-full mx-auto rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#1f2937] p-5 sm:p-6 shadow-xs my-auto space-y-5">
        <div>
          <h1 className="text-xl font-bold tracking-tight">
            {tab === 'claim'
              ? 'Admin First-Time Setup'
              : tab === 'register'
              ? 'Start 3-Day Free Trial'
              : 'Sign In to YouTra Pro'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {tab === 'claim'
              ? 'Sign in with Google or set your Admin password once to unlock owner controls.'
              : tab === 'register'
              ? `Continue with Google or email to receive ${settings.trialDays} days free trial, then $${settings.monthlyFeeUsd} / ${settings.subscriptionDays} days.`
              : 'Continue with Google, or enter your registered email and password / 4–6 digit PIN.'}
          </p>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#090d14] border border-slate-200/80 dark:border-[#1f2937]">
          <button
            type="button"
            onClick={() => {
              setTab(adminClaimRequired ? 'claim' : 'login');
              setErrorMsg(null);
            }}
            className={`h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              tab === 'login' || tab === 'claim'
                ? 'bg-white dark:bg-[#161e2c] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {adminClaimRequired ? 'Admin Setup' : 'Sign In'}
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('register');
              setErrorMsg(null);
              if (email === adminEmail) setEmail('');
              if (fullName === 'Sanjay Jaiswal') setFullName('');
            }}
            className={`h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
              tab === 'register'
                ? 'bg-white dark:bg-[#161e2c] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            New User (3-Day Trial)
          </button>
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-500/35 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Primary 1-Tap Google Sign-In */}
        {googleReady && (
          <div className="space-y-3">
            <button
              type="button"
              disabled={googleBusy || busy}
              onClick={handleGoogleSignIn}
              className="w-full h-12 rounded-xl bg-white hover:bg-slate-50 dark:bg-[#131a26] dark:hover:bg-[#1a2333] border border-slate-300 dark:border-[#2a364a] text-slate-800 dark:text-white font-semibold text-[14px] flex items-center justify-center gap-2.5 shadow-2xs transition-colors disabled:opacity-60 cursor-pointer"
            >
              <GoogleMark />
              <span>
                {googleBusy
                  ? 'Connecting to Google...'
                  : tab === 'register'
                  ? `Continue with Google (${settings.trialDays}-Day Trial)`
                  : 'Continue with Google'}
              </span>
            </button>

            <div className="relative flex items-center py-0.5">
              <div className="flex-grow border-t border-slate-200 dark:border-[#1f2937]" />
              <span className="shrink-0 mx-3 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                or use email &amp; password
              </span>
              <div className="flex-grow border-t border-slate-200 dark:border-[#1f2937]" />
            </div>
          </div>
        )}

        {adminClaimRequired && tab === 'login' && (
          <button
            type="button"
            onClick={() => {
              setTab('claim');
              setEmail(adminEmail);
            }}
            className="w-full py-2 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300 text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4 shrink-0" />
            Owner? Complete first-time Admin password setup
          </button>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {(tab === 'register' || tab === 'claim') && (
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Full Name
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={e => setFullName(e.target.value)}
                  placeholder="Enter your full name"
                  className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-[13.5px] focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                readOnly={tab === 'claim'}
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="you@example.com"
                className={`w-full h-11 pl-10 pr-3.5 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-[13.5px] focus:outline-none focus:border-emerald-500 ${
                  tab === 'claim' ? 'opacity-80 cursor-not-allowed' : ''
                }`}
              />
            </div>
          </div>

          {(tab === 'register' || tab === 'claim') && (
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Mobile Number
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  value={mobile}
                  onChange={e => setMobile(e.target.value)}
                  placeholder="+971 50 000 0000"
                  className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-[13.5px] focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              {tab === 'login' ? 'Password or Quick Login PIN' : 'Password (min 6 characters)'}
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                minLength={tab === 'login' ? 4 : 6}
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder={tab === 'login' ? 'Enter password or 4–6 digit PIN' : 'Create a strong password'}
                className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-[13.5px] focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          {(tab === 'register' || tab === 'claim') && (
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                4–6 Digit Quick Login PIN (optional)
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  inputMode="numeric"
                  pattern="\d{4,6}"
                  maxLength={6}
                  value={pin}
                  onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Optional 4–6 digit PIN"
                  className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-[13.5px] focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={busy || googleBusy}
            className="w-full h-12 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white font-semibold text-[14px] transition-colors disabled:opacity-60 cursor-pointer"
          >
            {busy
              ? 'Please wait...'
              : tab === 'claim'
              ? 'Save Admin Password & Sign In'
              : tab === 'register'
              ? `Create Account & Start ${settings.trialDays}-Day Trial`
              : 'Sign In'}
          </button>

          {tab === 'claim' && (
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setErrorMsg(null);
              }}
              className="w-full text-center text-xs text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 pt-1 cursor-pointer"
            >
              Already have a member account? Sign in instead
            </button>
          )}
        </form>

        <div className="pt-3 border-t border-slate-100 dark:border-[#1c2432] text-[11.5px] text-slate-500 dark:text-slate-400 flex items-center justify-between">
          <span>Trial: {settings.trialDays} days free</span>
          <span>Monthly Plan: ${settings.monthlyFeeUsd} / {settings.subscriptionDays}d</span>
        </div>
      </div>
    </div>
  );
};
