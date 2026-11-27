import React, { useState, useEffect } from 'react';
import {
  Mail,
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
  Download,
  ArrowRight,
  Lock,
} from 'lucide-react';
import { PublicAppUser, SubscriptionSettings } from '../types/users';
import { useTheme } from '../context/ThemeContext';
import { apiFetch, setUserAuthToken } from '../utils/nativeBridge';
import { formatDubaiDateTime } from '../utils/dubaiTime';
import { isGoogleLoginAvailable, signInWithGooglePopup } from '../firebase';
import { NativeAppInstallerModal } from './NativeAppInstallerModal';
import { SubscriptionPaymentGateway } from './SubscriptionPaymentGateway';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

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
  const { isLight, setTheme } = useTheme();
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState<string>('');
  const [fullName, setFullName] = useState<string>('');
  const [mobile, setMobile] = useState<string>('');
  const [pinOrPassword, setPinOrPassword] = useState<string>('');
  const [registerPin, setRegisterPin] = useState<string>('');
  const [registerPassword, setRegisterPassword] = useState<string>('');
  const [showBackupPassword, setShowBackupPassword] = useState<boolean>(false);
  const [showForgotHelp, setShowForgotHelp] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);
  const [googleBusy, setGoogleBusy] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showAppInstaller, setShowAppInstaller] = useState<boolean>(false);
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const googleReady = isGoogleLoginAvailable();
  const normalizedTypedEmail = email.trim().toLowerCase();
  const normalizedAdminEmail = (adminEmail || '').trim().toLowerCase();
  const isAdminEmailDetected =
    Boolean(normalizedAdminEmail) && normalizedTypedEmail === normalizedAdminEmail;
  const trialHours = Math.max(24, (settings.trialDays || 3) * 24);

  useEffect(() => {
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
  }, []);

  const handleInstallMobileApp = async () => {
    if (deferredInstallPrompt) {
      try {
        await deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          setDeferredInstallPrompt(null);
          return;
        }
      } catch {
        // Fall back to installer instructions modal
      }
    }
    setShowAppInstaller(true);
  };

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
        setErrorMsg('Pop-up was blocked by your browser. Please allow pop-ups and try again.');
      } else if (code === 'auth/unauthorized-domain') {
        setErrorMsg(
          `This domain (${window.location.hostname}) is not authorized in Firebase Auth. Add it under Firebase Console → Authentication → Settings → Authorised domains.`
        );
      } else if (code === 'auth/network-request-failed') {
        setErrorMsg('Could not reach Google sign-in servers. Check your internet connection and retry.');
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
        `Could not reach YouTra Pro server after Google sign-in (${err?.message || 'network error'}). Please refresh and try again.`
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
      const isRegister = tab === 'register';
      const endpoint = isRegister ? '/api/users/register' : '/api/users/login';

      const body = isRegister
        ? {
            fullName: fullName.trim() || (isAdminEmailDetected ? 'Admin' : ''),
            email: email.trim(),
            mobile: mobile.trim(),
            pin: registerPin.trim(),
            password: registerPassword.trim() || undefined,
          }
        : {
            email: email.trim(),
            pin: /^\d{4,6}$/.test(pinOrPassword.trim()) ? pinOrPassword.trim() : undefined,
            password: pinOrPassword,
          };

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

  const canSubmit =
    tab === 'login'
      ? email.trim().includes('@') && pinOrPassword.trim().length >= 4
      : email.trim().includes('@') &&
        fullName.trim().length >= 2 &&
        /^\d{4,6}$/.test(registerPin.trim());

  // Locked / Subscription Expired or Deactivated Screen
  if (mode === 'locked' && lockedUser) {
    const isDeactivated = lockedUser.lockReason === 'DEACTIVATED';
    return (
      <div className="min-h-terminal-viewport flex flex-col bg-white dark:bg-[#070a0f] text-slate-900 dark:text-white px-3.5 sm:px-5 py-6">
        <div className="max-w-5xl w-full mx-auto flex items-center justify-between mb-5">
          <div className="flex items-center gap-2.5">
            <img
              src="/pwa-192x192.png?v=3"
              alt="YouTra Pro"
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-800 object-cover"
            />
            <div>
              <div className="text-[15px] font-bold leading-none">YouTra Pro</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Multi Portfolio Bot</div>
            </div>
          </div>
          <div className="inline-flex items-center p-0.5 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0e131b]">
            <button
              type="button"
              onClick={() => setTheme('light')}
              aria-label="Light mode"
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                isLight ? 'bg-white text-amber-500 shadow-2xs' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setTheme('dark')}
              aria-label="Dark mode"
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                !isLight ? 'bg-slate-800 text-emerald-400 shadow-2xs' : 'text-slate-400 hover:text-slate-700'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="max-w-5xl w-full mx-auto space-y-4 my-auto">
          <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 flex items-center justify-center shrink-0">
                  <Clock className="w-5 h-5 text-rose-600 dark:text-rose-400" />
                </div>
                <div>
                  <h1 className="text-[20px] font-bold tracking-tight text-slate-900 dark:text-white leading-tight">
                    {isDeactivated ? 'Account Deactivated' : 'Access Timer Expired'}
                  </h1>
                  <p className="text-[12.5px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {lockedUser.fullName} · {lockedUser.email}
                  </p>
                </div>
              </div>

              <div className="text-right">
                <div className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400">
                  Remaining Access Time
                </div>
                <div className="text-[24px] font-bold tabular-nums tracking-tight text-rose-600 dark:text-rose-400 leading-tight">
                  00d 00h 00m 00s
                </div>
                {lockedUser.expiresAt && !isDeactivated && (
                  <div className="text-[11.5px] text-slate-500 dark:text-slate-400">
                    Expired on {formatDubaiDateTime(lockedUser.expiresAt)}
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-slate-100 dark:border-[#1c2432]">
              <p className="text-[13px] text-slate-600 dark:text-slate-300">
                {isDeactivated
                  ? 'Your YouTra Pro account has been deactivated by the administrator.'
                  : 'Complete your monthly bank transfer below and upload your receipt screenshot. Tap Check Activation once Admin confirms.'}
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onRefreshStatus?.()}
                  className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[13px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  Check Activation
                </button>
                <button
                  type="button"
                  onClick={() => onLogout?.()}
                  className="h-10 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#141b26] dark:hover:bg-[#1c2635] text-slate-800 dark:text-slate-200 text-[13px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  Sign Out
                </button>
              </div>
            </div>
          </div>

          {!isDeactivated && (
            <SubscriptionPaymentGateway
              userEmail={lockedUser.email}
              settings={settings}
              onPaymentSubmitted={() => void onRefreshStatus?.()}
            />
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-terminal-viewport flex flex-col bg-white dark:bg-[#070a0f] text-slate-900 dark:text-white">
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-2">
        {/* ==================== LEFT HERO PANE ==================== */}
        <section className="flex flex-col justify-between px-6 sm:px-10 lg:px-14 py-7 sm:py-10 bg-slate-50/70 dark:bg-[#090d14] lg:border-r border-b lg:border-b-0 border-slate-200/80 dark:border-[#1c2432]">
        {/* Top Row: Brand Mark + Segmented Theme Toggle */}
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#04101f] border border-slate-700/60 overflow-hidden flex items-center justify-center shadow-xs shrink-0">
              <img
                src="/pwa-192x192.png?v=3"
                alt="YouTra Pro"
                referrerPolicy="no-referrer"
                className="w-10 h-10 object-cover"
              />
            </div>
            <div>
              <div className="text-[17px] font-bold tracking-tight text-slate-950 dark:text-white leading-none">
                YouTra Pro
              </div>
              <div className="text-[12px] font-medium text-slate-500 dark:text-slate-400 mt-1 leading-none">
                Multi Portfolio Bot
              </div>
            </div>
          </div>

          <div
            role="group"
            aria-label="Theme mode"
            className="inline-flex items-center p-1 rounded-full border border-slate-200/90 dark:border-[#243043] bg-white dark:bg-[#111722] shadow-2xs"
          >
            <button
              type="button"
              onClick={() => setTheme('light')}
              aria-label="Switch to Light Mode"
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                isLight
                  ? 'bg-amber-50 text-amber-500 border border-amber-200/70'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setTheme('dark')}
              aria-label="Switch to Dark Mode"
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                !isLight
                  ? 'bg-slate-800 text-emerald-400 border border-slate-700'
                  : 'text-slate-400 hover:text-slate-700'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Center Hero Typography + 2x2 Spec Grid */}
        <div className="my-10 lg:my-auto max-w-[470px] space-y-6">
          <h1 className="text-[32px] sm:text-[40px] lg:text-[44px] font-bold tracking-[-0.03em] leading-[1.08] text-slate-950 dark:text-white">
            Autonomous multi-portfolio execution for your broker terminal.
          </h1>

          <p className="text-[14.5px] sm:text-[15.5px] leading-[1.6] text-slate-500 dark:text-slate-400">
            YouTra Pro is a mobile-first Multi Portfolio Bot designed to route automated and manual orders directly to your connected broker terminal. Manage multiple instruments from one workspace with live charting, real-time margin checks, and built-in account protection—check supported connections inside the Broker section after signing in.
          </p>

          <div className="pt-6 border-t border-slate-200/80 dark:border-[#1c2432] grid grid-cols-2 gap-x-8 gap-y-5">
            <div>
              <div className="text-[11.5px] font-medium text-slate-400 dark:text-slate-500">
                Execution Control
              </div>
              <div className="text-[14px] font-bold font-mono tracking-tight text-slate-900 dark:text-white mt-1">
                Autonomous &amp; Manual
              </div>
            </div>

            <div>
              <div className="text-[11.5px] font-medium text-slate-400 dark:text-slate-500">
                New Accounts
              </div>
              <div className="text-[14px] font-bold font-mono tracking-tight text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
                {trialHours}-Hour Free Trial
              </div>
            </div>

            <div>
              <div className="text-[11.5px] font-medium text-slate-400 dark:text-slate-500">
                Portfolio Routing
              </div>
              <div className="text-[14px] font-bold font-mono tracking-tight text-slate-900 dark:text-white mt-1">
                Direct Broker Terminal
              </div>
            </div>

            <div>
              <div className="text-[11.5px] font-medium text-slate-400 dark:text-slate-500">
                Credential Vault
              </div>
              <div className="text-[14px] font-bold font-mono tracking-tight text-slate-900 dark:text-white mt-1">
                AES-256-GCM Encrypted
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Subtle Brand Footer */}
        <div className="text-[12px] font-medium text-slate-400 dark:text-slate-500">
          YouTra Pro · Multi Portfolio Bot
        </div>
      </section>

      {/* ==================== RIGHT AUTH PANE ==================== */}
      <section className="flex flex-col justify-center px-6 sm:px-10 lg:px-14 py-9 sm:py-12 bg-white dark:bg-[#070a0f]">
        <div className="max-w-[400px] w-full mx-auto space-y-5">
          {/* Dark Mobile App Install CTA */}
          <button
            type="button"
            onClick={() => void handleInstallMobileApp()}
            className="w-full h-12 rounded-xl bg-[#0d1526] hover:bg-[#142038] dark:bg-[#131d31] dark:hover:bg-[#1a2742] border border-slate-900/10 dark:border-[#24324c] text-white font-semibold text-[13.5px] flex items-center justify-center gap-2.5 shadow-xs transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Download / Install YouTra Pro Mobile App</span>
          </button>

          {/* Segmented PIN Login | New User Tabs */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-[#0e1420] border border-slate-200/70 dark:border-[#1f2937]">
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setErrorMsg(null);
              }}
              className={`h-10 rounded-lg text-[13px] font-semibold transition-all cursor-pointer ${
                tab === 'login'
                  ? 'bg-white dark:bg-[#172030] text-slate-950 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              PIN Login
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('register');
                setErrorMsg(null);
                setShowForgotHelp(false);
              }}
              className={`h-10 rounded-lg text-[13px] font-semibold transition-all cursor-pointer ${
                tab === 'register'
                  ? 'bg-white dark:bg-[#172030] text-slate-950 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              New User
            </button>
          </div>

          {/* Error Alert */}
          {errorMsg && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-500/35 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{errorMsg}</span>
            </div>
          )}

          {/* Auto-detected Admin Email Indicator */}
          {isAdminEmailDetected && (
            <div className="rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-500/35 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-300 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
              <span className="leading-relaxed">
                {adminClaimRequired && tab === 'login'
                  ? 'Admin email detected. Sign in with Google below, or switch to New User once to set your Admin PIN.'
                  : 'Admin email detected — owner controls will unlock automatically upon sign-in.'}
              </span>
            </div>
          )}

          {/* Auth Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            {tab === 'register' && (
              <div>
                <label className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1.5">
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
                    className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-white dark:bg-[#0d131d] border border-slate-200 dark:border-[#243043] text-[13.5px] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-white dark:bg-[#0d131d] border border-slate-200 dark:border-[#243043] text-[13.5px] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            {tab === 'login' ? (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[12.5px] font-medium text-slate-700 dark:text-slate-300">
                    4–6 Digit PIN
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowForgotHelp(prev => !prev)}
                    className="text-[12px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                  >
                    Forgot PIN?
                  </button>
                </div>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    minLength={4}
                    autoComplete="current-password"
                    value={pinOrPassword}
                    onChange={e => setPinOrPassword(e.target.value)}
                    placeholder="Enter 4–6 digit PIN"
                    className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-white dark:bg-[#0d131d] border border-slate-200 dark:border-[#243043] text-[13.5px] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                {showForgotHelp && (
                  <p className="mt-2 text-[11.5px] leading-relaxed text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-[#0e1420] border border-slate-200/80 dark:border-[#1f2937] rounded-lg px-3 py-2">
                    Tap <strong>Continue with Google</strong> below to sign in instantly using your verified email, or contact{' '}
                    <span className="font-semibold text-slate-700 dark:text-slate-200">{settings.adminContactEmail}</span>{' '}
                    to reset your PIN.
                  </p>
                )}
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    4–6 Digit PIN
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      required
                      inputMode="numeric"
                      pattern="\d{4,6}"
                      maxLength={6}
                      value={registerPin}
                      onChange={e => setRegisterPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="Create 4–6 digit PIN"
                      className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-white dark:bg-[#0d131d] border border-slate-200 dark:border-[#243043] text-[13.5px] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-500 tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Mobile Number <span className="text-slate-400 font-normal">(optional)</span>
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      value={mobile}
                      onChange={e => setMobile(e.target.value)}
                      placeholder="+971 50 000 0000"
                      className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-white dark:bg-[#0d131d] border border-slate-200 dark:border-[#243043] text-[13.5px] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                {showBackupPassword ? (
                  <div>
                    <label className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Backup Password <span className="text-slate-400 font-normal">(optional, min 6 chars)</span>
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="password"
                        minLength={6}
                        value={registerPassword}
                        onChange={e => setRegisterPassword(e.target.value)}
                        placeholder="Optional backup password"
                        className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-white dark:bg-[#0d131d] border border-slate-200 dark:border-[#243043] text-[13.5px] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowBackupPassword(true)}
                    className="text-[11.5px] font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
                  >
                    + Add optional backup password
                  </button>
                )}
              </>
            )}

            <button
              type="submit"
              disabled={busy || googleBusy || !canSubmit}
              className="w-full h-12 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-600/50 text-white font-semibold text-[14px] flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <span>
                {busy
                  ? 'Please wait...'
                  : tab === 'register'
                  ? isAdminEmailDetected
                    ? 'Create Admin Account'
                    : `Create Account (${trialHours}h Trial)`
                  : 'Sign In with PIN'}
              </span>
              {!busy && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>

          {/* Divider + Continue with Google */}
          {googleReady && (
            <div className="space-y-4">
              <div className="relative flex items-center">
                <div className="flex-grow border-t border-slate-200 dark:border-[#1f2937]" />
                <span className="shrink-0 mx-3 text-[12px] font-medium text-slate-400 dark:text-slate-500">
                  or
                </span>
                <div className="flex-grow border-t border-slate-200 dark:border-[#1f2937]" />
              </div>

              <button
                type="button"
                disabled={googleBusy || busy}
                onClick={handleGoogleSignIn}
                className="w-full h-12 rounded-xl bg-white hover:bg-slate-50 dark:bg-[#101622] dark:hover:bg-[#172030] border border-slate-200 dark:border-[#2a364a] text-slate-800 dark:text-white font-semibold text-[14px] flex items-center justify-center gap-2.5 shadow-2xs transition-colors disabled:opacity-60 cursor-pointer"
              >
                <GoogleMark />
                <span>{googleBusy ? 'Connecting to Google...' : 'Continue with Google'}</span>
              </button>
            </div>
          )}

          {/* Quiet Security Footer */}
          <div className="pt-1 flex items-center justify-center gap-1.5 text-[11.5px] text-slate-400 dark:text-slate-500 text-center">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>PIN &amp; Google login · PINs hashed server-side · Broker keys encrypted</span>
          </div>
        </div>
      </section>
      </div>

      {/* Small-Font Risk Disclaimer Footer */}
      <footer className="border-t border-slate-200/80 dark:border-[#1c2432] bg-slate-50/60 dark:bg-[#06090e] px-5 sm:px-10 py-3.5">
        <p className="max-w-6xl mx-auto text-[10.5px] leading-[1.55] text-slate-400 dark:text-slate-500 text-center">
          <strong className="font-semibold text-slate-500 dark:text-slate-400">Risk Disclaimer:</strong>{' '}
          Trading leveraged financial instruments, commodities, indices, currencies, and digital assets involves a high level of risk and may result in the rapid loss of capital. Automated trading software does not guarantee profits, and past performance is not indicative of future results. YouTra Pro is an independent execution software interface that connects to your chosen third-party broker terminal via your own API credentials and is not a broker, financial advisor, or investment manager. You are solely responsible for your account settings, lot sizing, and trading decisions—only trade with capital you can afford to lose.
        </p>
      </footer>

      <NativeAppInstallerModal
        isOpen={showAppInstaller}
        onClose={() => setShowAppInstaller(false)}
        symbols={{}}
        positions={[]}
        portfolios={[]}
      />
    </div>
  );
};
