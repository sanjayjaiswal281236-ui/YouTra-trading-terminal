import React, { useState, useEffect } from 'react';
import {
  User,
  Mail,
  Phone,
  KeyRound,
  Save,
  Download,
  LogOut,
  ShieldAlert,
  Clock,
  CheckCircle2,
  AlertCircle,
  Sun,
  Moon,
} from 'lucide-react';
import { PublicAppUser, SubscriptionSettings } from '../types/users';
import { apiFetch } from '../utils/nativeBridge';
import { formatDubaiDateTime } from '../utils/dubaiTime';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useTheme } from '../context/ThemeContext';
import { SubscriptionPaymentGateway } from './SubscriptionPaymentGateway';

interface UserProfilePageProps {
  user: PublicAppUser;
  settings: SubscriptionSettings;
  emergencyStop: boolean;
  onUserUpdated: (updated: PublicAppUser) => void;
  onPanicStop: () => void;
  onResumeEmergency: () => void;
  onOpenNativeApps: () => void;
  onSignOut: () => Promise<void>;
}

function formatCountdown(ms: number): string {
  const safe = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return `${String(days).padStart(2, '0')}d ${String(hours).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

function formatMemberSince(iso: string | null | undefined): string {
  if (!iso) return 'Active member';
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return 'Active member';
    return `Member since ${dt.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })}`;
  } catch {
    return 'Active member';
  }
}

export const UserProfilePage: React.FC<UserProfilePageProps> = ({
  user,
  settings,
  emergencyStop,
  onUserUpdated,
  onPanicStop,
  onResumeEmergency,
  onOpenNativeApps,
  onSignOut,
}) => {
  const { isLight, setTheme } = useTheme();
  const [fullName, setFullName] = useState(user.fullName);
  const [mobile, setMobile] = useState(user.mobile || '');
  const [pin, setPin] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const { isInstallable, install } = usePWAInstall();

  useEffect(() => {
    setFullName(user.fullName);
    setMobile(user.mobile || '');
  }, [user.fullName, user.mobile]);

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const remainingMs =
    user.role === 'admin'
      ? null
      : user.expiresAtMs
      ? Math.max(0, user.expiresAtMs - nowMs)
      : 0;

  const statusText =
    user.role === 'admin'
      ? 'Administrator'
      : user.status === 'active'
      ? 'Active Monthly'
      : user.status === 'trial'
      ? `${settings.trialDays}-Day Free Trial`
      : user.status === 'deactivated'
      ? 'Deactivated'
      : 'Renewal Required';

  const statusTextColor =
    user.role === 'admin' || user.status === 'active'
      ? 'text-emerald-600 dark:text-emerald-400'
      : user.status === 'trial'
      ? 'text-amber-600 dark:text-amber-400'
      : 'text-rose-600 dark:text-rose-400';

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveMessage(null);
    try {
      const res = await apiFetch('/api/users/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          fullName,
          mobile,
          ...(pin.trim() ? { pin: pin.trim() } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSaveMessage({ ok: false, text: data.error || 'Could not save profile changes.' });
        return;
      }
      if (data.user) {
        onUserUpdated(data.user);
      }
      setPin('');
      setSaveMessage({ ok: true, text: 'Profile updated successfully.' });
    } catch {
      setSaveMessage({ ok: false, text: 'Network error while saving profile.' });
    } finally {
      setSaving(false);
    }
  };

  const handleInstallMobileApp = async () => {
    if (isInstallable) {
      await install();
    } else {
      onOpenNativeApps();
    }
  };

  return (
    <div className="max-w-5xl w-full mx-auto px-3.5 sm:px-5 py-5 pb-10 space-y-4">
      {/* Page Header matching unified aesthetic */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[20px] font-bold tracking-tight text-slate-900 dark:text-white leading-tight">
            {user.role === 'admin' ? 'Administrator Profile' : 'Subscriber Profile'}
          </h1>
          <p className="text-[12.5px] text-slate-500 dark:text-slate-400 mt-0.5">
            {formatMemberSince(user.createdAt)}
          </p>
        </div>
        <span className={`text-[13px] font-bold whitespace-nowrap pt-1 ${statusTextColor}`}>
          {statusText}
        </span>
      </div>

      {/* App Appearance Card */}
      <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] px-5 py-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] flex items-center justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-bold tracking-tight text-slate-900 dark:text-white">
            App Appearance
          </h2>
          <p className="text-[12.5px] text-slate-500 dark:text-slate-400 mt-0.5">
            Switch between Light and Dark theme
          </p>
        </div>

        <div
          role="group"
          aria-label="Theme mode"
          className="inline-flex items-center p-1 rounded-full border border-slate-200/90 dark:border-[#243043] bg-slate-50 dark:bg-[#131924] shrink-0"
        >
          <button
            type="button"
            onClick={() => setTheme('light')}
            aria-label="Light theme"
            className={`w-8 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              isLight
                ? 'bg-white text-amber-500 border border-slate-200/80 shadow-2xs'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sun className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setTheme('dark')}
            aria-label="Dark theme"
            className={`w-8 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
              !isLight
                ? 'bg-slate-800 text-emerald-400 border border-slate-700 shadow-2xs'
                : 'text-slate-400 hover:text-slate-700'
            }`}
          >
            <Moon className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Subscription Countdown Card (Always Active at Top) */}
      <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-[13px] font-medium text-slate-500 dark:text-slate-400">
            <Clock className="w-4 h-4 shrink-0" />
            <span>Subscription Countdown</span>
          </div>
          <span className={`text-[13px] font-bold ${statusTextColor}`}>
            {statusText}
          </span>
        </div>

        <div className="text-[28px] sm:text-[32px] font-bold tracking-tight tabular-nums text-slate-950 dark:text-white leading-none">
          {user.role === 'admin' ? 'Unlimited Access' : formatCountdown(remainingMs ?? 0)}
        </div>

        {user.role === 'admin' ? (
          <p className="text-[13px] leading-relaxed text-slate-600 dark:text-slate-300">
            Administrator owner account with lifetime terminal access, multi-broker routing, and subscriber payment verification controls.
          </p>
        ) : (
          <p className="text-[13px] leading-relaxed text-slate-600 dark:text-slate-300">
            {user.expiresAt ? (
              <>
                Access expires on{' '}
                <strong className="text-slate-900 dark:text-white tabular-nums">
                  {formatDubaiDateTime(user.expiresAt)}
                </strong>
                .{' '}
              </>
            ) : null}
            When the timer reaches zero, the app locks automatically and halts AUTO trading until renewed.
          </p>
        )}

        <div className="pt-3 border-t border-slate-100 dark:border-[#1c2432] text-[12.5px] leading-relaxed text-slate-600 dark:text-slate-300">
          <strong className="text-slate-900 dark:text-white">
            Monthly Renewal ({settings.bankTransfer?.currency || 'USD'} {Number(settings.monthlyFeeUsd || 49).toFixed(2)}):
          </strong>{' '}
          Transfer to the predefined bank account below and attach your payment receipt screenshot. Your account unlocks immediately for{' '}
          {settings.subscriptionDays || 30} days once Admin verifies.
        </div>
      </div>

      {/* Bank Transfer Payment Gateway directly below Countdown Timer */}
      <SubscriptionPaymentGateway userEmail={user.email} settings={settings} />

      {/* Account Details & PIN Card */}
      <form
        onSubmit={handleSaveProfile}
        className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4"
      >
        <h3 className="text-[15px] font-bold tracking-tight text-slate-900 dark:text-white">
          Account Details &amp; PIN
        </h3>

        {saveMessage && (
          <div
            className={`rounded-xl px-3.5 py-2.5 text-[12.5px] font-medium flex items-center gap-2 border ${
              saveMessage.ok
                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-500/35 text-emerald-800 dark:text-emerald-300'
                : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300'
            }`}
          >
            {saveMessage.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            <span>{saveMessage.text}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          <div>
            <label className="block text-[12.5px] font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Full Name
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                value={fullName}
                onChange={e => setFullName(e.target.value)}
                className="w-full h-10 pl-10 pr-3.5 rounded-xl bg-white dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-[12.5px] font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                readOnly
                value={user.email}
                className="w-full h-10 pl-10 pr-3.5 rounded-xl bg-slate-100/90 dark:bg-[#0a0f18] border border-slate-200 dark:border-[#1f2937] text-[13px] text-slate-500 dark:text-slate-400 cursor-not-allowed"
              />
            </div>
          </div>

          <div>
            <label className="block text-[12.5px] font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Mobile Number
            </label>
            <div className="relative">
              <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="tel"
                value={mobile}
                onChange={e => setMobile(e.target.value)}
                placeholder="+971500000000"
                className="w-full h-10 pl-10 pr-3.5 rounded-xl bg-white dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-[12.5px] font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Update / Set 4–6 Digit Quick Login PIN (optional)
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={pin}
                onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="Leave blank to keep existing PIN"
                className="w-full h-10 pl-10 pr-3.5 rounded-xl bg-white dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-[13px] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="w-full sm:w-auto sm:min-w-[220px] h-11 px-5 rounded-xl bg-slate-950 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
        >
          <Save className="w-4 h-4" />
          <span>{saving ? 'Saving…' : 'Save Profile Changes'}</span>
        </button>
      </form>

      {/* Mobile App + Safety & Sign Out Controls */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={handleInstallMobileApp}
          className="h-11 px-4 rounded-xl bg-slate-950 hover:bg-slate-800 dark:bg-[#141d2e] dark:hover:bg-[#1c2840] border border-slate-800/80 text-white text-[13px] font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <Download className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="truncate">Install Mobile App</span>
        </button>

        {emergencyStop ? (
          <button
            type="button"
            onClick={onResumeEmergency}
            className="h-11 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>Resume Trading</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onPanicStop}
            className="h-11 px-4 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/35 dark:hover:bg-rose-950/60 border border-rose-200 dark:border-rose-500/35 text-rose-600 dark:text-rose-300 text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>Emergency Stop</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => void onSignOut()}
          className="h-11 px-4 rounded-xl bg-white hover:bg-slate-50 dark:bg-[#0e131b] dark:hover:bg-[#141b26] border border-slate-200 dark:border-[#243043] text-slate-700 dark:text-slate-200 text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );
};
