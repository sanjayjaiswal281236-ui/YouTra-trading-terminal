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
} from 'lucide-react';
import { PublicAppUser, SubscriptionSettings } from '../types/users';
import { apiFetch } from '../utils/nativeBridge';
import { formatDubaiDateTime } from '../utils/dubaiTime';
import { usePWAInstall } from '../hooks/usePWAInstall';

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
    <div className="max-w-xl w-full mx-auto px-3.5 sm:px-4 py-4 space-y-4 pb-8">
      {/* Subscription & Live Countdown Card matching screenshot #5 */}
      <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-bold text-slate-900 dark:text-white">
              {user.role === 'admin'
                ? 'Administrator Account'
                : user.status === 'trial'
                ? `${settings.trialDays}-Day Free Trial`
                : user.status === 'active'
                ? `${settings.subscriptionDays}-Day Active Subscription`
                : 'Subscription Renewal Required'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {user.role === 'admin'
                ? 'Unlimited owner access · Admin controls enabled'
                : `Plan fee: $${settings.monthlyFeeUsd} per ${settings.subscriptionDays} days`}
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-xs font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            <Clock className="w-4 h-4 shrink-0" />
            <span>{user.role === 'admin' ? 'Unlimited' : formatCountdown(remainingMs ?? 0)}</span>
          </div>
        </div>

        {user.role !== 'admin' && user.expiresAt && (
          <p className="text-[12.5px] leading-relaxed text-slate-600 dark:text-slate-300">
            Access expires on{' '}
            <strong className="text-slate-900 dark:text-white">
              {formatDubaiDateTime(user.expiresAt)}
            </strong>
            . When the timer reaches zero, the app locks automatically and halts AUTO trading until renewed.
          </p>
        )}

        <div className="pt-3 border-t border-slate-100 dark:border-[#1c2432] text-[12.5px] leading-relaxed text-slate-600 dark:text-slate-300">
          <strong className="text-slate-900 dark:text-white">Monthly Renewal (${settings.monthlyFeeUsd}):</strong>{' '}
          Send your registered Email ID (
          <span className="font-mono text-slate-800 dark:text-slate-200">{user.email}</span>) and payment receipt to{' '}
          <strong className="text-slate-900 dark:text-white">{settings.adminContactEmail}</strong>. Your account unlocks immediately for {settings.subscriptionDays} days once confirmed.
        </div>
      </div>

      {/* Account Details & PIN Card matching screenshot #5 */}
      <form
        onSubmit={handleSaveProfile}
        className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4"
      >
        <h3 className="text-[16px] font-bold text-slate-950 dark:text-white">Account Details &amp; PIN</h3>

        {saveMessage && (
          <div
            className={`rounded-xl px-3.5 py-2.5 text-xs font-medium flex items-center gap-2 border ${
              saveMessage.ok
                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-500/35 text-emerald-800 dark:text-emerald-300'
                : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300'
            }`}
          >
            {saveMessage.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            <span>{saveMessage.text}</span>
          </div>
        )}

        <div className="space-y-3.5">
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
                className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-white dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-[14px] text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                readOnly
                value={user.email}
                className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-slate-100/90 dark:bg-[#0a0f18] border border-slate-200 dark:border-[#1f2937] text-[14px] text-slate-500 dark:text-slate-400 cursor-not-allowed"
              />
            </div>
          </div>

          <div>
            <label className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Mobile Number
            </label>
            <div className="relative">
              <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="tel"
                value={mobile}
                onChange={e => setMobile(e.target.value)}
                placeholder="+971500000000"
                className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-white dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-[14px] text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-[12.5px] font-medium text-slate-700 dark:text-slate-300 mb-1.5">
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
                className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-white dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-[14px] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="w-full h-12 rounded-xl bg-[#0b1222] hover:bg-[#152038] dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
        >
          <Save className="w-4 h-4" />
          <span>{saving ? 'Saving…' : 'Save Profile Changes'}</span>
        </button>
      </form>

      {/* Download / Install Mobile App CTA matching screenshot #5 */}
      <button
        type="button"
        onClick={handleInstallMobileApp}
        className="w-full h-12 rounded-xl bg-[#0b1222] hover:bg-[#152038] dark:bg-[#141d2e] dark:hover:bg-[#1c2840] border border-slate-800/80 text-white text-[14px] font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
      >
        <Download className="w-4 h-4 text-emerald-400" />
        <span>Download / Install YouTra Pro Mobile App</span>
      </button>

      {/* Safety & Sign Out Controls */}
      <div className="grid grid-cols-2 gap-2.5">
        {emergencyStop ? (
          <button
            type="button"
            onClick={onResumeEmergency}
            className="h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ShieldAlert className="w-4 h-4" />
            Resume Trading
          </button>
        ) : (
          <button
            type="button"
            onClick={onPanicStop}
            className="h-11 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/35 dark:hover:bg-rose-950/60 border border-rose-200 dark:border-rose-500/35 text-rose-600 dark:text-rose-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ShieldAlert className="w-4 h-4" />
            Emergency Stop
          </button>
        )}

        <button
          type="button"
          onClick={() => void onSignOut()}
          className="h-11 rounded-xl bg-white hover:bg-slate-50 dark:bg-[#0e131b] dark:hover:bg-[#141b26] border border-slate-200 dark:border-[#243043] text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          Sign Out
        </button>
      </div>
    </div>
  );
};
