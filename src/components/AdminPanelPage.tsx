import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  RefreshCw,
  Clock,
  CheckCircle2,
  Ban,
  Trash2,
  RotateCcw,
  Landmark,
  DollarSign,
  AlertCircle,
  Save,
} from 'lucide-react';
import { AdminUserRow, AdminUsersSummary, SubscriptionSettings } from '../types/users';
import { PortfolioAccount } from '../types/trading';
import { apiFetch } from '../utils/nativeBridge';
import { formatDubaiDateTime } from '../utils/dubaiTime';

interface AdminPanelPageProps {
  portfolios: PortfolioAccount[];
  onRefreshBot: () => Promise<void> | void;
}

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
  const [feeDraft, setFeeDraft] = useState<string>('49');
  const [loading, setLoading] = useState<boolean>(true);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [savingFee, setSavingFee] = useState<boolean>(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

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
        setFeeDraft(String(data.settings.monthlyFeeUsd ?? 49));
      }
    } catch {
      setNotice({ ok: false, text: 'Network error loading admin data.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAdminUsers();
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

  const handleSaveFee = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingFee(true);
    setNotice(null);
    try {
      const res = await apiFetch('/api/admin/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ monthlyFeeUsd: Number(feeDraft) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNotice({ ok: false, text: data.error || 'Could not update subscription fee.' });
        return;
      }
      setSettings(data.settings);
      setNotice({ ok: true, text: `Monthly subscription fee updated to $${data.settings.monthlyFeeUsd}.` });
    } catch {
      setNotice({ ok: false, text: 'Network error saving fee.' });
    } finally {
      setSavingFee(false);
    }
  };

  return (
    <div className="max-w-5xl w-full mx-auto px-3.5 sm:px-4 py-4 space-y-4 pb-8">
      {/* Admin Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-emerald-600/10 dark:bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
            <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div>
            <h1 className="text-[16px] font-bold text-slate-950 dark:text-white leading-tight">
              Admin Control Center
            </h1>
            <p className="text-[11.5px] text-slate-500 dark:text-slate-400">
              Manage user logins, brokers, balances, P&amp;L, and 3-day / 30-day access timers
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            void loadAdminUsers();
            void onRefreshBot();
          }}
          className="h-9 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#1f2937] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {notice && (
        <div
          className={`rounded-xl px-3.5 py-2.5 text-xs font-medium flex items-center gap-2 border ${
            notice.ok
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-500/35 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300'
          }`}
        >
          {notice.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Summary KPI Grid */}
      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] p-3.5">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Total Users</div>
            <div className="text-xl font-bold tabular-nums text-slate-950 dark:text-white mt-0.5">
              {summary.totalUsers}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {summary.onTrial} trial · {summary.activeSubscribers} paid
            </div>
          </div>

          <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] p-3.5">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Expired / Locked</div>
            <div className="text-xl font-bold tabular-nums text-rose-600 dark:text-rose-400 mt-0.5">
              {summary.expiredOrDeactivated}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Awaiting renewal</div>
          </div>

          <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] p-3.5">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Available Balance</div>
            <div className="text-xl font-bold tabular-nums text-slate-950 dark:text-white mt-0.5">
              ${summary.totalBrokerBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Equity ${summary.totalBrokerEquity.toFixed(2)}
            </div>
          </div>

          <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] p-3.5">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Total Live P&amp;L</div>
            <div
              className={`text-xl font-bold tabular-nums mt-0.5 ${
                summary.totalBrokerPnl >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {summary.totalBrokerPnl >= 0 ? '+' : '-'}${Math.abs(summary.totalBrokerPnl).toFixed(2)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">All connected accounts</div>
          </div>
        </div>
      )}

      {/* Monthly Subscription Fee Configuration */}
      <form
        onSubmit={handleSaveFee}
        className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] p-4 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex items-center gap-2.5">
          <DollarSign className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <div>
            <div className="text-[13px] font-bold text-slate-900 dark:text-white">
              Monthly Subscription Fee (30 Days)
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              New signups get {settings?.trialDays ?? 3} days free trial, then {settings?.subscriptionDays ?? 30} days upon payment confirmation
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">$</span>
            <input
              type="number"
              min={0}
              step={1}
              value={feeDraft}
              onChange={e => setFeeDraft(e.target.value)}
              className="w-24 h-9 pl-7 pr-2.5 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-sm font-bold tabular-nums"
            />
          </div>
          <button
            type="submit"
            disabled={savingFee}
            className="h-9 px-3.5 rounded-xl bg-slate-950 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            {savingFee ? 'Saving…' : 'Save Fee'}
          </button>
        </div>
      </form>

      {/* Registered Users & Live Broker Monitoring Cards */}
      <div className="space-y-3">
        <h2 className="text-[14px] font-bold text-slate-900 dark:text-white">
          Registered Users ({users.length})
        </h2>

        {users.map(u => {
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

          return (
            <div
              key={u.id}
              className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] p-4 space-y-3.5"
            >
              {/* User Identity + Live Timer */}
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[14.5px] font-bold text-slate-950 dark:text-white">
                      {u.fullName}
                    </span>
                    <span className="text-slate-300 dark:text-slate-600">·</span>
                    <span className={`text-[11.5px] font-bold ${statusColor}`}>{displayStatus}</span>
                  </div>
                  <div className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5 break-all">
                    {u.email}
                    {u.mobile ? ` · ${u.mobile}` : ''}
                  </div>
                  {u.lastLoginAt && (
                    <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                      Last login: {formatDubaiDateTime(u.lastLoginAt)}
                    </div>
                  )}
                </div>

                {/* Live Countdown Box */}
                <div className="text-right shrink-0">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center justify-end gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    <span>Access Timer</span>
                  </div>
                  <div className={`text-[14px] font-bold tabular-nums mt-0.5 ${statusColor}`}>
                    {formatTimerShort(liveRemMs)}
                  </div>
                  {u.expiresAt && u.role !== 'admin' && (
                    <div className="text-[10.5px] text-slate-400 dark:text-slate-500">
                      Ends {formatDubaiDateTime(u.expiresAt)}
                    </div>
                  )}
                </div>
              </div>

              {/* Broker, Available Balance & P&L Telemetry Row */}
              <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200/70 dark:border-[#1c2432] p-3">
                <div className="min-w-0">
                  <div className="text-[10.5px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                    <Landmark className="w-3 h-3 shrink-0" />
                    <span>Broker</span>
                  </div>
                  <div className="text-[12.5px] font-bold text-slate-900 dark:text-white truncate mt-0.5">
                    {u.brokerLabel}
                  </div>
                  <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                    {u.brokerAccountName || (u.brokerConnected ? 'Connected' : 'Unlinked')}
                  </div>
                </div>

                <div>
                  <div className="text-[10.5px] text-slate-500 dark:text-slate-400">Available Balance</div>
                  <div className="text-[13px] font-bold tabular-nums text-slate-900 dark:text-white mt-0.5">
                    ${u.availableBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                  <div className="text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                    Eq ${u.equity.toFixed(2)}
                  </div>
                </div>

                <div className="text-right">
                  <div className="text-[10.5px] text-slate-500 dark:text-slate-400">Live P&amp;L</div>
                  <div
                    className={`text-[13px] font-bold tabular-nums mt-0.5 ${
                      u.pnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {u.pnl >= 0 ? '+' : '-'}${Math.abs(u.pnl).toFixed(2)}
                  </div>
                  <div className="text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                    Open {u.unrealizedPnl >= 0 ? '+' : '-'}${Math.abs(u.unrealizedPnl).toFixed(2)}
                  </div>
                </div>
              </div>

              {/* Admin Action Controls */}
              {u.role !== 'admin' && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  {/* Link Capital.com Account Dropdown */}
                  <select
                    value={u.linkedPortfolioId || ''}
                    onChange={e => runUserAction(u.id, 'link_broker', { portfolioId: e.target.value || null })}
                    aria-label={`Assign broker account for ${u.fullName}`}
                    className="h-9 px-2.5 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-xs font-medium text-slate-700 dark:text-slate-200"
                  >
                    <option value="">Link Broker Account…</option>
                    {portfolios.map(p => (
                      <option key={p.id} value={p.id}>
                        [{p.brokerType === 'EXNESS' ? 'Exness' : 'Capital.com'}] {p.name} ($
                        {(p.availableMargin || p.balance || 0).toFixed(2)})
                      </option>
                    ))}
                  </select>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busyUserId === u.id}
                      onClick={() => runUserAction(u.id, 'activate_30_days')}
                      className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Confirm Payment (+30 Days)
                    </button>

                    {u.status === 'deactivated' ? (
                      <button
                        type="button"
                        disabled={busyUserId === u.id}
                        onClick={() => runUserAction(u.id, 'activate')}
                        className="h-9 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        Activate
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyUserId === u.id}
                        onClick={() => runUserAction(u.id, 'deactivate')}
                        className="h-9 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-500/35 text-amber-700 dark:text-amber-300 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        Deactivate
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={busyUserId === u.id}
                      onClick={() => runUserAction(u.id, 'reset_trial')}
                      className="h-9 px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#141b26] text-slate-700 dark:text-slate-300 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      title="Reset 3-day free trial"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      3d Trial
                    </button>

                    {confirmDeleteId === u.id ? (
                      <button
                        type="button"
                        disabled={busyUserId === u.id}
                        onClick={() => handleRemoveUser(u.id)}
                        className="h-9 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
                      >
                        Confirm Remove
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyUserId === u.id}
                        onClick={() => setConfirmDeleteId(u.id)}
                        className="h-9 px-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-500/35 text-rose-600 dark:text-rose-300 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        title="Remove user"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
