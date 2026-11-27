import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ShieldCheck,
  RefreshCw,
  Clock,
  CheckCircle2,
  Ban,
  Trash2,
  RotateCcw,
  Landmark,
  AlertCircle,
  Save,
  Receipt,
  Eye,
  X,
  XCircle,
  ChevronDown,
  ChevronUp,
  Loader2,
} from 'lucide-react';
import {
  AdminUserRow,
  AdminUsersSummary,
  BankTransferDetails,
  SubscriptionPaymentRecord,
  SubscriptionPaymentSummary,
  SubscriptionSettings,
} from '../types/users';
import { PortfolioAccount } from '../types/trading';
import { apiFetch } from '../utils/nativeBridge';
import { formatDubaiDateTime } from '../utils/dubaiTime';

interface AdminPanelPageProps {
  portfolios: PortfolioAccount[];
  onRefreshBot: () => Promise<void> | void;
}

type SubscriberFilter = 'ALL' | 'PENDING_PAYMENT' | 'ACTIVE' | 'TRIAL' | 'EXPIRED';

function formatTimerShort(ms: number | null): string {
  if (ms === null) return 'Lifetime';
  if (ms <= 0) return '00d 00h 00m 00s';
  const totalSec = Math.floor(ms / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(d).padStart(2, '0')}d ${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
}

export const AdminPanelPage: React.FC<AdminPanelPageProps> = ({ portfolios, onRefreshBot }) => {
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [summary, setSummary] = useState<AdminUsersSummary | null>(null);
  const [settings, setSettings] = useState<SubscriptionSettings | null>(null);

  // Plan & Predefined Bank Transfer Account Form State
  const [feeDraft, setFeeDraft] = useState<string>('49');
  const [bankOpen, setBankOpen] = useState<boolean>(false);
  const [bankHolder, setBankHolder] = useState<string>('Sanjay Jaiswal');
  const [bankName, setBankName] = useState<string>('');
  const [bankAccountNumber, setBankAccountNumber] = useState<string>('');
  const [bankIban, setBankIban] = useState<string>('');
  const [bankSwift, setBankSwift] = useState<string>('');
  const [bankCurrency, setBankCurrency] = useState<string>('USD');
  const [bankNote, setBankNote] = useState<string>('');
  const [savingSettings, setSavingSettings] = useState<boolean>(false);

  const [filterMode, setFilterMode] = useState<SubscriberFilter>('ALL');
  const [expandedPaymentsUserId, setExpandedPaymentsUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [busyPaymentId, setBusyPaymentId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Payment Proof Lightbox Modal State
  const [inspectModalOpen, setInspectModalOpen] = useState<boolean>(false);
  const [loadingProof, setLoadingProof] = useState<boolean>(false);
  const [inspectedPayment, setInspectedPayment] = useState<SubscriptionPaymentRecord | null>(null);
  const [reviewNoteDraft, setReviewNoteDraft] = useState<string>('');

  const hydrateBankFormFromSettings = (s: SubscriptionSettings) => {
    setFeeDraft(String(s.monthlyFeeUsd ?? 49));
    const bt: Partial<BankTransferDetails> = s.bankTransfer || {};
    setBankHolder(bt.accountHolderName || 'Sanjay Jaiswal');
    setBankName(bt.bankName || '');
    setBankAccountNumber(bt.accountNumber || '');
    setBankIban(bt.ibanOrRouting || '');
    setBankSwift(bt.swiftOrIfsc || '');
    setBankCurrency(bt.currency || 'USD');
    setBankNote(bt.paymentNote || '');
  };

  const loadAdminUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/admin/users', { headers: { Accept: 'application/json' } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ ok: false, text: data.error || 'Could not load admin users.' });
        return;
      }
      setUsers(data.users || []);
      setSummary(data.summary || null);
      if (data.settings) {
        setSettings(data.settings);
        hydrateBankFormFromSettings(data.settings);
      }
    } catch {
      setNotice({ ok: false, text: 'Network error loading admin data.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAdminUsers();
  }, [loadAdminUsers]);

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const runUserAction = async (
    userId: string,
    action: 'activate_30_days' | 'activate' | 'deactivate' | 'reset_trial' | 'link_broker',
    extra?: Record<string, unknown>
  ) => {
    setBusyUserId(userId);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ action, ...extra }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ ok: false, text: data.error || 'Action failed.' });
        return;
      }
      const actionMsg: Record<string, string> = {
        activate_30_days: 'Payment confirmed — 30-day subscription timer activated.',
        activate: 'User account activated.',
        deactivate: 'User account deactivated.',
        reset_trial: '3-day trial timer reset.',
        link_broker: 'Broker account link updated.',
      };
      setNotice({ ok: true, text: actionMsg[action] || 'Updated.' });
      await loadAdminUsers();
      await onRefreshBot();
    } catch {
      setNotice({ ok: false, text: 'Network error applying action.' });
    } finally {
      setBusyUserId(null);
    }
  };

  const handleRemoveUser = async (userId: string) => {
    setBusyUserId(userId);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: 'DELETE',
        headers: { Accept: 'application/json' },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ ok: false, text: data.error || 'Could not remove user.' });
        return;
      }
      setConfirmDeleteId(null);
      setNotice({ ok: true, text: 'User removed permanently.' });
      await loadAdminUsers();
    } catch {
      setNotice({ ok: false, text: 'Network error removing user.' });
    } finally {
      setBusyUserId(null);
    }
  };

  const handleSaveBankAndFee = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setNotice(null);
    try {
      const res = await apiFetch('/api/admin/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          monthlyFeeUsd: Number(feeDraft),
          bankTransfer: {
            accountHolderName: bankHolder.trim(),
            bankName: bankName.trim(),
            accountNumber: bankAccountNumber.trim(),
            ibanOrRouting: bankIban.trim(),
            swiftOrIfsc: bankSwift.trim(),
            currency: bankCurrency.trim().toUpperCase() || 'USD',
            paymentNote: bankNote.trim(),
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ ok: false, text: data.error || 'Could not save subscription & bank details.' });
        return;
      }
      if (data.settings) {
        setSettings(data.settings);
        hydrateBankFormFromSettings(data.settings);
      }
      setNotice({
        ok: true,
        text: 'Monthly subscription fee and predefined bank transfer details saved for all subscribers.',
      });
    } catch {
      setNotice({ ok: false, text: 'Network error saving bank details.' });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleOpenReceipt = async (paymentSummary: SubscriptionPaymentSummary) => {
    setInspectModalOpen(true);
    setLoadingProof(true);
    setInspectedPayment(null);
    setReviewNoteDraft(paymentSummary.reviewNote || '');
    try {
      const res = await apiFetch(`/api/admin/payments/${encodeURIComponent(paymentSummary.id)}`, {
        headers: { Accept: 'application/json' },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.payment) {
        setNotice({ ok: false, text: data.error || 'Could not load payment receipt screenshot.' });
        setInspectModalOpen(false);
        return;
      }
      setInspectedPayment(data.payment);
      setReviewNoteDraft(data.payment.reviewNote || '');
    } catch {
      setNotice({ ok: false, text: 'Network error loading payment screenshot.' });
      setInspectModalOpen(false);
    } finally {
      setLoadingProof(false);
    }
  };

  const handleReviewPayment = async (
    paymentId: string,
    action: 'approve' | 'reject',
    reviewNote?: string
  ) => {
    setBusyPaymentId(paymentId);
    setNotice(null);
    try {
      const res = await apiFetch(`/api/admin/payments/${encodeURIComponent(paymentId)}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          action,
          reviewNote: reviewNote?.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ ok: false, text: data.error || `Could not ${action} payment.` });
        return;
      }
      setNotice({
        ok: true,
        text:
          action === 'approve'
            ? 'Payment approved — subscriber timer extended by 30 days automatically.'
            : 'Payment receipt marked as rejected.',
      });
      if (inspectedPayment?.id === paymentId && data.payment) {
        setInspectedPayment(data.payment);
      }
      await loadAdminUsers();
    } catch {
      setNotice({ ok: false, text: 'Network error reviewing payment.' });
    } finally {
      setBusyPaymentId(null);
    }
  };

  const filteredUsers = useMemo(() => {
    return users.filter(u => {
      if (filterMode === 'ALL') return true;
      if (filterMode === 'PENDING_PAYMENT') return (u.pendingPaymentsCount || 0) > 0;
      const liveRemMs =
        u.role === 'admin'
          ? null
          : u.status === 'deactivated'
          ? 0
          : u.expiresAtMs
          ? Math.max(0, u.expiresAtMs - nowMs)
          : 0;
      const isExpiredNow = u.role !== 'admin' && u.status !== 'deactivated' && (liveRemMs ?? 0) <= 0;
      if (filterMode === 'ACTIVE') return u.role === 'admin' || (u.status === 'active' && !isExpiredNow);
      if (filterMode === 'TRIAL') return u.status === 'trial' && !isExpiredNow;
      if (filterMode === 'EXPIRED') return u.status === 'deactivated' || isExpiredNow;
      return true;
    });
  }, [users, filterMode, nowMs]);

  const configuredBankSummary = settings?.bankTransfer?.bankName
    ? `${settings.bankTransfer.bankName}${settings.bankTransfer.accountNumber ? ` · ${settings.bankTransfer.accountNumber}` : ''}`
    : 'Not configured yet — click Configure Bank Account';

  return (
    <div className="max-w-5xl w-full mx-auto px-3.5 sm:px-5 py-5 pb-10 space-y-4">
      {/* Unified Page Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200/80 dark:border-emerald-500/30 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="min-w-0">
            <h1 className="text-[20px] font-bold tracking-tight text-slate-900 dark:text-white leading-tight">
              Admin Control Center
            </h1>
            <p className="text-[12.5px] text-slate-500 dark:text-slate-400 mt-0.5">
              Manage subscribers, monthly bank transfer receipts, brokers, balances, and access timers
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            void loadAdminUsers();
            void onRefreshBot();
          }}
          className="h-9 px-3 rounded-xl bg-white hover:bg-slate-50 dark:bg-[#0e131b] dark:hover:bg-[#141b26] border border-slate-200 dark:border-[#1f2937] text-[12.5px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-emerald-600' : ''}`} />
          Refresh
        </button>
      </div>

      {notice && (
        <div
          className={`rounded-xl px-3.5 py-2.5 text-[12.5px] font-medium flex items-center justify-between gap-2 border ${
            notice.ok
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-500/35 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {notice.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            <span>{notice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="opacity-70 hover:opacity-100 cursor-pointer"
            aria-label="Dismiss notice"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Summary KPI Grid */}
      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="text-[12px] font-medium text-slate-500 dark:text-slate-400">Subscribers</div>
            <div className="text-[22px] font-bold tabular-nums text-slate-900 dark:text-white mt-0.5 leading-tight">
              {summary.totalUsers}
            </div>
            <div className="text-[11.5px] text-slate-500 dark:text-slate-400 mt-1">
              {summary.activeSubscribers} paid · {summary.onTrial} trial · {summary.expiredOrDeactivated} locked
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              setFilterMode(prev => (prev === 'PENDING_PAYMENT' ? 'ALL' : 'PENDING_PAYMENT'))
            }
            className={`text-left rounded-2xl border p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors cursor-pointer ${
              filterMode === 'PENDING_PAYMENT'
                ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-300 dark:border-amber-500/40'
                : 'bg-white dark:bg-[#0e131b] border-slate-200/90 dark:border-[#1f2937] hover:border-amber-300'
            }`}
          >
            <div className="text-[12px] font-medium text-slate-500 dark:text-slate-400 flex items-center justify-between">
              <span>Pending Receipts</span>
              <Receipt className="w-3.5 h-3.5 text-amber-500" />
            </div>
            <div
              className={`text-[22px] font-bold tabular-nums mt-0.5 leading-tight ${
                (summary.pendingPaymentsCount || 0) > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-900 dark:text-white'
              }`}
            >
              {summary.pendingPaymentsCount || 0}
            </div>
            <div className="text-[11.5px] text-slate-500 dark:text-slate-400 mt-1">
              {(summary.pendingPaymentsCount || 0) > 0
                ? 'Click to filter awaiting review'
                : 'All receipts reviewed'}
            </div>
          </button>

          <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="text-[12px] font-medium text-slate-500 dark:text-slate-400">Available Balance</div>
            <div className="text-[22px] font-bold tabular-nums text-slate-900 dark:text-white mt-0.5 leading-tight">
              ${summary.totalBrokerBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <div className="text-[11.5px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
              Equity ${summary.totalBrokerEquity.toFixed(2)}
            </div>
          </div>

          <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="text-[12px] font-medium text-slate-500 dark:text-slate-400">Total Live P&amp;L</div>
            <div
              className={`text-[22px] font-bold tabular-nums mt-0.5 leading-tight ${
                summary.totalBrokerPnl >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {summary.totalBrokerPnl >= 0 ? '+' : '-'}${Math.abs(summary.totalBrokerPnl).toFixed(2)}
            </div>
            <div className="text-[11.5px] text-slate-500 dark:text-slate-400 mt-1">
              All connected accounts
            </div>
          </div>
        </div>
      )}

      {/* Predefined Bank Transfer Account & Monthly Fee Settings */}
      <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
        <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-[#141b26] border border-slate-200/80 dark:border-[#243043] flex items-center justify-center shrink-0">
              <Landmark className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-[15px] font-bold tracking-tight text-slate-900 dark:text-white">
                Predefined Bank Transfer Account &amp; Monthly Fee
              </h2>
              <p className="text-[12px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {bankCurrency || 'USD'} {Number(settings?.monthlyFeeUsd ?? feeDraft ?? 49).toFixed(2)} / {settings?.subscriptionDays ?? 30}d · {configuredBankSummary}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setBankOpen(v => !v)}
            className="h-9 px-3.5 rounded-xl bg-slate-950 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <span>{bankOpen ? 'Hide Settings' : 'Configure Bank Account'}</span>
            {bankOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>

        {bankOpen && (
          <form
            onSubmit={handleSaveBankAndFee}
            className="px-5 pb-5 pt-4 border-t border-slate-100 dark:border-[#1c2432] bg-slate-50/50 dark:bg-[#090d14]/60 space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-[12px] font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Account Holder Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={bankHolder}
                  onChange={e => setBankHolder(e.target.value)}
                  placeholder="e.g. Sanjay Jaiswal"
                  className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-[12px] font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Bank Name
                </label>
                <input
                  type="text"
                  maxLength={100}
                  value={bankName}
                  onChange={e => setBankName(e.target.value)}
                  placeholder="e.g. Emirates NBD / HDFC Bank"
                  className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-[12px] font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  Account Number
                </label>
                <input
                  type="text"
                  maxLength={64}
                  value={bankAccountNumber}
                  onChange={e => setBankAccountNumber(e.target.value)}
                  placeholder="e.g. 1012345678901"
                  className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-[13px] tabular-nums text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-[12px] font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  IBAN / Routing Number
                </label>
                <input
                  type="text"
                  maxLength={64}
                  value={bankIban}
                  onChange={e => setBankIban(e.target.value)}
                  placeholder="e.g. AE07 0260 0010 1234 5678 901"
                  className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-[13px] tabular-nums text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-[12px] font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                  SWIFT / IFSC Code
                </label>
                <input
                  type="text"
                  maxLength={40}
                  value={bankSwift}
                  onChange={e => setBankSwift(e.target.value)}
                  placeholder="e.g. EBILAEAD / HDFC0000123"
                  className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-[13px] tabular-nums text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[12px] font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                    Monthly Fee
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    required
                    value={feeDraft}
                    onChange={e => setFeeDraft(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-[13px] font-bold tabular-nums text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                    Currency
                  </label>
                  <input
                    type="text"
                    maxLength={6}
                    value={bankCurrency}
                    onChange={e => setBankCurrency(e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6))}
                    placeholder="USD"
                    className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-[13px] font-bold text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-[12px] font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Subscriber Payment Instructions
              </label>
              <input
                type="text"
                maxLength={320}
                value={bankNote}
                onChange={e => setBankNote(e.target.value)}
                placeholder="Instructions displayed below your bank details on subscriber profile"
                className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingSettings}
                className="h-10 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[13px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{savingSettings ? 'Saving…' : 'Save Bank Account & Fee'}</span>
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Filter Bar & Subscribers Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
        <h2 className="text-[15px] font-bold tracking-tight text-slate-900 dark:text-white">
          Subscribers &amp; Payments ({filteredUsers.length})
        </h2>

        <div className="inline-flex flex-wrap p-0.5 rounded-xl bg-slate-100 dark:bg-[#131924] border border-slate-200/80 dark:border-[#1f2937]">
          {(
            [
              { id: 'ALL', label: `All (${users.length})` },
              {
                id: 'PENDING_PAYMENT',
                label: `Pending Receipts (${summary?.pendingPaymentsCount ?? 0})`,
              },
              { id: 'ACTIVE', label: 'Active' },
              { id: 'TRIAL', label: 'Trial' },
              { id: 'EXPIRED', label: 'Expired' },
            ] as Array<{ id: SubscriberFilter; label: string }>
          ).map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterMode(tab.id)}
              className={`h-8 px-2.5 rounded-lg text-[12px] font-semibold transition-colors cursor-pointer ${
                filterMode === tab.id
                  ? 'bg-white dark:bg-[#0e131b] text-slate-900 dark:text-white shadow-2xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Registered Users & Per-Subscriber Payment Proof Cards */}
      <div className="space-y-3">
        {filteredUsers.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] p-8 text-center text-[13px] text-slate-500 dark:text-slate-400">
            No subscribers match this filter right now.
          </div>
        ) : (
          filteredUsers.map(u => {
            const liveRemMs =
              u.role === 'admin'
                ? null
                : u.status === 'deactivated'
                ? 0
                : u.expiresAtMs
                ? Math.max(0, u.expiresAtMs - nowMs)
                : 0;
            const isExpiredNow = u.role !== 'admin' && u.status !== 'deactivated' && (liveRemMs ?? 0) <= 0;
            const displayStatus =
              u.role === 'admin'
                ? 'ADMIN'
                : u.status === 'deactivated'
                ? 'DEACTIVATED'
                : isExpiredNow
                ? 'EXPIRED'
                : u.status === 'active'
                ? 'ACTIVE (30D)'
                : '3-DAY TRIAL';
            const statusColor =
              displayStatus === 'ADMIN' || displayStatus === 'ACTIVE (30D)'
                ? 'text-emerald-600 dark:text-emerald-400'
                : displayStatus === '3-DAY TRIAL'
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-rose-600 dark:text-rose-400';

            const latestPay = u.latestPayment;
            const hasPendingPay = latestPay?.status === 'PENDING';
            const isHistoryOpen = expandedPaymentsUserId === u.id;

            return (
              <div
                key={u.id}
                className={`rounded-2xl bg-white dark:bg-[#0e131b] border p-4 sm:p-5 space-y-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${
                  hasPendingPay
                    ? 'border-amber-300/90 dark:border-amber-500/40'
                    : 'border-slate-200/90 dark:border-[#1f2937]'
                }`}
              >
                {/* Row 1: User Identity + Live Timer */}
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[15px] font-bold text-slate-900 dark:text-white">
                        {u.fullName}
                      </span>
                      <span className="text-slate-300 dark:text-slate-600">·</span>
                      <span className={`text-[12px] font-bold ${statusColor}`}>{displayStatus}</span>
                    </div>
                    <div className="text-[12.5px] text-slate-500 dark:text-slate-400 mt-0.5 break-all">
                      {u.email}
                      {u.mobile ? ` · ${u.mobile}` : ''}
                    </div>
                    {u.lastLoginAt && (
                      <div className="text-[11.5px] text-slate-400 dark:text-slate-500 mt-0.5">
                        Last login: {formatDubaiDateTime(u.lastLoginAt)}
                      </div>
                    )}
                  </div>

                  {/* Live Countdown Box */}
                  <div className="text-right shrink-0">
                    <div className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400 flex items-center justify-end gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      <span>Access Timer</span>
                    </div>
                    <div className={`text-[15px] font-bold tabular-nums mt-0.5 ${statusColor}`}>
                      {formatTimerShort(liveRemMs)}
                    </div>
                    {u.expiresAt && u.role !== 'admin' && (
                      <div className="text-[11px] text-slate-400 dark:text-slate-500">
                        Ends {formatDubaiDateTime(u.expiresAt)}
                      </div>
                    )}
                  </div>
                </div>

                {/* Row 2: Payment Proof Status Directly In Front of Each Subscriber */}
                {u.role !== 'admin' && (
                  <div
                    className={`rounded-xl border p-3.5 space-y-2.5 ${
                      hasPendingPay
                        ? 'bg-amber-50/60 dark:bg-amber-950/20 border-amber-200 dark:border-amber-500/35'
                        : 'bg-slate-50/80 dark:bg-[#090d14] border-slate-200/80 dark:border-[#1c2432]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <Receipt
                          className={`w-4 h-4 shrink-0 mt-0.5 ${
                            hasPendingPay
                              ? 'text-amber-600 dark:text-amber-400'
                              : latestPay?.status === 'APPROVED'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-400'
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[12.5px] font-bold text-slate-900 dark:text-white">
                              Monthly Bank Transfer Payment
                            </span>
                            <span className="text-slate-300 dark:text-slate-600">·</span>
                            {latestPay ? (
                              <span
                                className={`text-[12px] font-bold ${
                                  latestPay.status === 'APPROVED'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : latestPay.status === 'REJECTED'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {latestPay.status === 'APPROVED'
                                  ? 'Approved'
                                  : latestPay.status === 'REJECTED'
                                  ? 'Rejected'
                                  : 'Pending Review'}
                              </span>
                            ) : (
                              <span className="text-[12px] font-medium text-slate-500 dark:text-slate-400">
                                No receipt uploaded yet
                              </span>
                            )}
                          </div>

                          {latestPay && (
                            <div className="text-[12px] text-slate-600 dark:text-slate-300 mt-0.5 tabular-nums">
                              <strong>
                                {latestPay.currency} {latestPay.amount.toFixed(2)}
                              </strong>{' '}
                              · Submitted {formatDubaiDateTime(latestPay.submittedAt)}
                              {latestPay.transactionRef ? ` · Ref: ${latestPay.transactionRef}` : ''}
                            </div>
                          )}
                          {latestPay?.note && (
                            <div className="text-[11.5px] text-slate-500 dark:text-slate-400 mt-0.5">
                              Subscriber note: {latestPay.note}
                            </div>
                          )}
                        </div>
                      </div>

                      {latestPay && (
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleOpenReceipt(latestPay)}
                            className="h-8 px-3 rounded-lg bg-white hover:bg-slate-100 dark:bg-[#0e131b] dark:hover:bg-[#161f2e] border border-slate-200 dark:border-[#243043] text-[12px] font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span>View Screenshot</span>
                          </button>

                          {latestPay.status === 'PENDING' && (
                            <>
                              <button
                                type="button"
                                disabled={busyPaymentId === latestPay.id}
                                onClick={() => void handleReviewPayment(latestPay.id, 'approve')}
                                className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Approve (+30d)</span>
                              </button>
                              <button
                                type="button"
                                disabled={busyPaymentId === latestPay.id}
                                onClick={() => void handleReviewPayment(latestPay.id, 'reject')}
                                className="h-8 px-2.5 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-500/35 text-rose-600 dark:text-rose-300 text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                                <span>Reject</span>
                              </button>
                            </>
                          )}

                          {(u.totalPaymentsCount || 0) > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedPaymentsUserId(isHistoryOpen ? null : u.id)
                              }
                              className="h-8 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#141b26] text-slate-600 dark:text-slate-300 text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <span>History ({u.totalPaymentsCount})</span>
                              {isHistoryOpen ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Expandable Payment History for this Subscriber */}
                    {isHistoryOpen && u.recentPayments && u.recentPayments.length > 1 && (
                      <div className="pt-2 border-t border-slate-200/70 dark:border-[#1f2937] divide-y divide-slate-200/60 dark:divide-[#1f2937]">
                        {u.recentPayments.map(p => (
                          <div
                            key={p.id}
                            className="py-2 flex flex-wrap items-center justify-between gap-2 text-[12px]"
                          >
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold tabular-nums text-slate-900 dark:text-white">
                                {p.currency} {p.amount.toFixed(2)}
                              </span>
                              <span
                                className={`font-semibold ${
                                  p.status === 'APPROVED'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : p.status === 'REJECTED'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {p.status}
                              </span>
                              <span className="text-slate-500 dark:text-slate-400">
                                {formatDubaiDateTime(p.submittedAt)}
                                {p.transactionRef ? ` · Ref: ${p.transactionRef}` : ''}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleOpenReceipt(p)}
                              className="text-[11.5px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                            >
                              Inspect Receipt
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Row 3: Broker, Available Balance & P&L Telemetry Row */}
                <div className="grid grid-cols-3 gap-2.5 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200/70 dark:border-[#1c2432] p-3">
                  <div className="min-w-0">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      <Landmark className="w-3 h-3 shrink-0" />
                      <span>Broker</span>
                    </div>
                    <div className="text-[13px] font-bold text-slate-900 dark:text-white truncate mt-0.5">
                      {u.brokerLabel}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {u.brokerAccountName || (u.brokerConnected ? 'Connected' : 'Unlinked')}
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Available Balance</div>
                    <div className="text-[13.5px] font-bold tabular-nums text-slate-900 dark:text-white mt-0.5">
                      ${u.availableBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      Eq ${u.equity.toFixed(2)}
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Live P&amp;L</div>
                    <div
                      className={`text-[13.5px] font-bold tabular-nums mt-0.5 ${
                        u.pnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {u.pnl >= 0 ? '+' : '-'}${Math.abs(u.pnl).toFixed(2)}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      Open {u.unrealizedPnl >= 0 ? '+' : '-'}${Math.abs(u.unrealizedPnl).toFixed(2)}
                    </div>
                  </div>
                </div>

                {/* Row 4: Admin Action Controls */}
                {u.role !== 'admin' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <select
                      value={u.linkedPortfolioId || ''}
                      onChange={e => runUserAction(u.id, 'link_broker', { portfolioId: e.target.value || null })}
                      aria-label={`Assign broker account for ${u.fullName}`}
                      className="h-9 px-2.5 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-[12px] font-medium text-slate-700 dark:text-slate-200"
                    >
                      <option value="">Link Broker Account…</option>
                      {portfolios.map(p => (
                        <option key={p.id} value={p.id}>
                          [{p.brokerType === 'EXNESS' ? 'Exness' : p.brokerType === 'DHAN' ? 'Dhan' : 'Capital.com'}] {p.name} (
                          {p.currency === 'INR' || p.brokerType === 'DHAN' ? '₹' : '$'}
                          {(p.availableMargin || p.balance || 0).toFixed(2)})
                        </option>
                      ))}
                    </select>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busyUserId === u.id}
                        onClick={() => runUserAction(u.id, 'activate_30_days')}
                        className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Manual +30 Days</span>
                      </button>

                      {u.status === 'deactivated' ? (
                        <button
                          type="button"
                          disabled={busyUserId === u.id}
                          onClick={() => runUserAction(u.id, 'activate')}
                          className="h-9 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 text-white text-[12px] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Activate
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyUserId === u.id}
                          onClick={() => runUserAction(u.id, 'deactivate')}
                          className="h-9 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-500/35 text-amber-700 dark:text-amber-300 text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          <span>Deactivate</span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={busyUserId === u.id}
                        onClick={() => runUserAction(u.id, 'reset_trial')}
                        className="h-9 px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#141b26] text-slate-700 dark:text-slate-300 text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        title="Reset 3-day free trial"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>3d Trial</span>
                      </button>

                      {confirmDeleteId === u.id ? (
                        <button
                          type="button"
                          disabled={busyUserId === u.id}
                          onClick={() => handleRemoveUser(u.id)}
                          className="h-9 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[12px] font-semibold cursor-pointer"
                        >
                          Confirm Remove
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyUserId === u.id}
                          onClick={() => setConfirmDeleteId(u.id)}
                          className="h-9 px-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-500/35 text-rose-600 dark:text-rose-300 text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          title="Remove user"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Payment Screenshot Inspection & Verification Modal */}
      {inspectModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs"
          onClick={() => setInspectModalOpen(false)}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#1f2937] p-5 shadow-2xl space-y-4"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-[16px] font-bold text-slate-900 dark:text-white">
                  Subscriber Payment Receipt
                </h3>
                {inspectedPayment && (
                  <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {inspectedPayment.userFullName} ({inspectedPayment.userEmail}) ·{' '}
                    <strong className="text-slate-800 dark:text-slate-200 tabular-nums">
                      {inspectedPayment.currency} {inspectedPayment.amount.toFixed(2)}
                    </strong>
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setInspectModalOpen(false)}
                aria-label="Close receipt modal"
                className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-[#141b26] flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {loadingProof ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2 text-[13px] text-slate-500 dark:text-slate-400">
                <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />
                <span>Loading attached payment screenshot…</span>
              </div>
            ) : inspectedPayment ? (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200/80 dark:border-[#1f2937] p-3 text-[12px]">
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Status</div>
                    <div
                      className={`font-bold mt-0.5 ${
                        inspectedPayment.status === 'APPROVED'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : inspectedPayment.status === 'REJECTED'
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {inspectedPayment.status}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400">Reference / UTR</div>
                    <div className="font-semibold text-slate-900 dark:text-white mt-0.5 truncate">
                      {inspectedPayment.transactionRef || '—'}
                    </div>
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <div className="text-slate-500 dark:text-slate-400">Submitted</div>
                    <div className="font-semibold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                      {formatDubaiDateTime(inspectedPayment.submittedAt)}
                    </div>
                  </div>
                </div>

                {inspectedPayment.note && (
                  <div className="text-[12.5px] text-slate-600 dark:text-slate-300">
                    <strong className="text-slate-900 dark:text-white">Subscriber note:</strong>{' '}
                    {inspectedPayment.note}
                  </div>
                )}

                <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-[#243043] bg-slate-100 dark:bg-[#090d14] flex items-center justify-center max-h-[52vh]">
                  <img
                    src={inspectedPayment.screenshotDataUrl}
                    alt={`Payment receipt from ${inspectedPayment.userFullName}`}
                    className="max-w-full max-h-[52vh] object-contain"
                  />
                </div>

                <div>
                  <label className="block text-[12px] font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                    Admin Review Note (optional, shown to subscriber)
                  </label>
                  <input
                    type="text"
                    maxLength={240}
                    value={reviewNoteDraft}
                    onChange={e => setReviewNoteDraft(e.target.value)}
                    placeholder="e.g. Verified in bank statement — 30 days activated"
                    className="w-full h-10 px-3 rounded-xl bg-white dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-[#1c2432]">
                  <button
                    type="button"
                    disabled={busyPaymentId === inspectedPayment.id}
                    onClick={() =>
                      void handleReviewPayment(inspectedPayment.id, 'reject', reviewNoteDraft)
                    }
                    className="h-10 px-4 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-500/35 text-rose-600 dark:text-rose-300 text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>Reject Receipt</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyPaymentId === inspectedPayment.id}
                    onClick={() =>
                      void handleReviewPayment(inspectedPayment.id, 'approve', reviewNoteDraft)
                    }
                    className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {inspectedPayment.status === 'APPROVED'
                        ? 'Already Approved'
                        : 'Approve & Extend +30 Days'}
                    </span>
                  </button>
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
};
