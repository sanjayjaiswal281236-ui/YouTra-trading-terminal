import React, { useState, useMemo } from 'react';
import {
  Users,
  UserPlus,
  RefreshCw,
  Trash2,
  Crown,
  Search,
  CheckCircle2,
  AlertCircle,
  Loader2,
  X,
  ShieldCheck,
  TrendingUp,
  TrendingDown,
} from 'lucide-react';
import { PortfolioAccount, SymbolEpic, AccountRole } from '../types/trading';
import { useTheme } from '../context/ThemeContext';
import { apiFetch } from '../utils/nativeBridge';

interface ConnectedMembersPageProps {
  portfolios: PortfolioAccount[];
  onRefresh: () => Promise<void> | void;
}

type MemberFilter = 'all' | 'connected' | 'copy_active' | 'offline';

const ALL_EPICS: SymbolEpic[] = ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'];

function formatUsd(val: number): string {
  const num = Number(val) || 0;
  return `$${num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatSignedUsd(val: number): string {
  const num = Number(val) || 0;
  const sign = num >= 0 ? '+' : '-';
  return `${sign}$${Math.abs(num).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export const ConnectedMembersPage: React.FC<ConnectedMembersPageProps> = ({
  portfolios,
  onRefresh,
}) => {
  const {
    isLight,
    isMobileLayout,
    cardClass,
    insetClass,
    textPrimary,
    textSecondary,
    textMuted,
    borderClass,
  } = useTheme();

  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<MemberFilter>('all');
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Add Member modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [formName, setFormName] = useState('');
  const [formRole, setFormRole] = useState<AccountRole>('MEMBER');
  const [formIdentifier, setFormIdentifier] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [formApiKey, setFormApiKey] = useState('');
  const [formAccountId, setFormAccountId] = useState('');
  const [formMultiplier, setFormMultiplier] = useState<number>(1);
  const [formCopyEnabled, setFormCopyEnabled] = useState<boolean>(true);
  const [formSymbols, setFormSymbols] = useState<SymbolEpic[]>([...ALL_EPICS]);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const summary = useMemo(() => {
    const combinedBalance = portfolios.reduce((s, m) => s + (Number(m.balance) || 0), 0);
    const combinedEquity = portfolios.reduce((s, m) => s + (Number(m.equity) || 0), 0);
    const combinedUnrealized = portfolios.reduce((s, m) => s + (Number(m.unrealizedPnl) || 0), 0);
    const combinedTotalPnl = portfolios.reduce(
      (s, m) => s + (typeof m.totalPnl === 'number' ? m.totalPnl : (Number(m.equity) || 0) - (Number(m.balance) || 0)),
      0
    );
    return {
      totalAccounts: portfolios.length,
      connectedCount: portfolios.filter(m => m.connected).length,
      copyActiveCount: portfolios.filter(m => m.connected && m.copyTradingEnabled !== false).length,
      combinedBalance,
      combinedEquity,
      combinedUnrealized,
      combinedTotalPnl,
    };
  }, [portfolios]);

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return portfolios.filter(m => {
      if (filter === 'connected' && !m.connected) return false;
      if (filter === 'copy_active' && !(m.connected && m.copyTradingEnabled !== false)) return false;
      if (filter === 'offline' && m.connected) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        (m.accountId || '').toLowerCase().includes(q) ||
        (m.emailHint || '').toLowerCase().includes(q) ||
        (m.role || '').toLowerCase().includes(q)
      );
    });
  }, [portfolios, searchQuery, filter]);

  const openAddModal = () => {
    setFormName('');
    setFormRole(portfolios.length === 0 ? 'ADMIN' : 'MEMBER');
    setFormIdentifier('');
    setFormPassword('');
    setFormApiKey('');
    setFormAccountId('');
    setFormMultiplier(1);
    setFormCopyEnabled(true);
    setFormSymbols([...ALL_EPICS]);
    setModalError(null);
    setShowAddModal(true);
  };

  const handleSyncAll = async () => {
    setSyncingAll(true);
    setBanner(null);
    try {
      const res = await apiFetch('/api/members/sync-all', { method: 'POST' });
      if (res.ok) {
        setBanner({ type: 'success', text: 'Refreshed live Capital.com balances and P&L for all connected accounts.' });
      } else {
        setBanner({ type: 'error', text: 'Some accounts could not sync. Check their connection status below.' });
      }
      await onRefresh();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Unable to reach server.' });
    } finally {
      setSyncingAll(false);
    }
  };

  const handleSyncOne = async (member: PortfolioAccount) => {
    setSyncingId(member.id);
    setBanner(null);
    try {
      const res = await apiFetch(`/api/members/${encodeURIComponent(member.id)}/sync`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setBanner({ type: 'success', text: `Synced ${member.name} live balance & P&L.` });
      } else {
        setBanner({ type: 'error', text: data.message || `Could not sync ${member.name}.` });
      }
      await onRefresh();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Sync failed.' });
    } finally {
      setSyncingId(null);
    }
  };

  const handleToggleCopy = async (member: PortfolioAccount) => {
    setUpdatingId(member.id);
    setBanner(null);
    try {
      const nextVal = member.copyTradingEnabled === false;
      const res = await apiFetch(`/api/members/${encodeURIComponent(member.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ copyTradingEnabled: nextVal }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setBanner({ type: 'error', text: data.message || 'Could not update copy setting.' });
      }
      await onRefresh();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Network error updating copy setting.' });
    } finally {
      setUpdatingId(null);
    }
  };

  const handleUpdateMultiplier = async (member: PortfolioAccount, lotMultiplier: number) => {
    setUpdatingId(member.id);
    setBanner(null);
    try {
      const res = await apiFetch(`/api/members/${encodeURIComponent(member.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lotMultiplier }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setBanner({ type: 'error', text: data.message || 'Could not update lot multiplier.' });
      }
      await onRefresh();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Network error updating multiplier.' });
    } finally {
      setUpdatingId(null);
    }
  };

  const handlePromoteAdmin = async (member: PortfolioAccount) => {
    setUpdatingId(member.id);
    setBanner(null);
    try {
      const res = await apiFetch(`/api/members/${encodeURIComponent(member.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'ADMIN' }),
      });
      if (res.ok) {
        setBanner({ type: 'success', text: `${member.name} is now the primary Admin account.` });
      }
      await onRefresh();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Could not change Admin account.' });
    } finally {
      setUpdatingId(null);
    }
  };

  const handleConfirmRemove = async (member: PortfolioAccount) => {
    setRemovingId(member.id);
    setBanner(null);
    try {
      const res = await apiFetch(`/api/members/${encodeURIComponent(member.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setBanner({
          type: 'success',
          text: data.message || `Removed ${member.name}. Existing positions on Capital.com were not touched.`,
        });
      } else {
        setBanner({ type: 'error', text: data.message || 'Could not remove account.' });
      }
      setConfirmRemoveId(null);
      await onRefresh();
    } catch (err: any) {
      setBanner({ type: 'error', text: err?.message || 'Network error removing account.' });
    } finally {
      setRemovingId(null);
    }
  };

  const handleAddMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setModalError(null);
    try {
      const res = await apiFetch('/api/members', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          name: formName.trim(),
          role: formRole,
          identifier: formIdentifier.trim(),
          password: formPassword,
          apiKey: formApiKey.trim(),
          accountId: formAccountId.trim() || undefined,
          lotMultiplier: formMultiplier,
          copyTradingEnabled: formCopyEnabled,
          symbols: formSymbols,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setModalError(data.message || 'Capital.com login failed. Check email, password, and API key.');
        return;
      }
      setShowAddModal(false);
      setBanner({ type: 'success', text: data.message || `${formName.trim()} connected successfully.` });
      await onRefresh();
    } catch (err: any) {
      setModalError(err?.message || 'Unable to connect to server.');
    } finally {
      setSubmitting(false);
    }
  };

  const toggleFormSymbol = (sym: SymbolEpic) => {
    setFormSymbols(prev => (prev.includes(sym) ? prev.filter(s => s !== sym) : [...prev, sym]));
  };

  const useCardView = isMobileLayout;

  return (
    <div className="space-y-5 pb-4">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-emerald-500 shrink-0" />
            <h1 className={`text-lg sm:text-xl font-bold tracking-tight ${textPrimary}`}>
              Connected Members
            </h1>
          </div>
          <p className={`text-xs mt-1 ${textMuted}`}>
            Admin dashboard for all connected Capital.com LIVE accounts. Strategy orders mirror simultaneously to every active member.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleSyncAll}
            disabled={syncingAll || portfolios.length === 0}
            className={`min-h-[40px] px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition cursor-pointer disabled:opacity-50 ${
              isLight
                ? 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'
                : 'bg-[#0b0d11] border-[#1f242d] text-gray-200 hover:bg-white/[0.06]'
            }`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
            <span>Sync All</span>
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="min-h-[40px] px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>{portfolios.length === 0 ? 'Connect Admin Account' : 'Add Member'}</span>
          </button>
        </div>
      </div>

      {/* Status Banner */}
      {banner && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            banner.type === 'success'
              ? isLight
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : isLight
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            aria-label="Dismiss notification"
            className="opacity-70 hover:opacity-100 p-1"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
        <div className={`rounded-xl p-4 ${cardClass}`}>
          <div className={`text-[11px] font-medium ${textMuted}`}>Connected Accounts</div>
          <div className={`text-xl font-bold mt-1 ${textPrimary}`}>
            {summary.connectedCount} <span className={`text-xs font-normal ${textMuted}`}>/ {summary.totalAccounts}</span>
          </div>
          <div className={`text-[11px] mt-1 ${textMuted}`}>
            {summary.copyActiveCount} receiving live orders
          </div>
        </div>

        <div className={`rounded-xl p-4 ${cardClass}`}>
          <div className={`text-[11px] font-medium ${textMuted}`}>Combined Balance</div>
          <div className={`text-xl font-bold mt-1 ${textPrimary}`}>
            {formatUsd(summary.combinedBalance)}
          </div>
          <div className={`text-[11px] mt-1 ${textMuted}`}>Cash deposit total</div>
        </div>

        <div className={`rounded-xl p-4 ${cardClass}`}>
          <div className={`text-[11px] font-medium ${textMuted}`}>Combined Equity</div>
          <div className={`text-xl font-bold mt-1 ${textPrimary}`}>
            {formatUsd(summary.combinedEquity)}
          </div>
          <div className={`text-[11px] mt-1 ${textMuted}`}>Live account value</div>
        </div>

        <div className={`rounded-xl p-4 ${cardClass}`}>
          <div className={`text-[11px] font-medium ${textMuted}`}>Combined Profit &amp; Loss</div>
          <div
            className={`text-xl font-bold mt-1 flex items-center gap-1.5 ${
              summary.combinedTotalPnl >= 0
                ? isLight
                  ? 'text-emerald-700'
                  : 'text-emerald-400'
                : isLight
                ? 'text-rose-700'
                : 'text-rose-400'
            }`}
          >
            {summary.combinedTotalPnl >= 0 ? (
              <TrendingUp className="w-4 h-4 shrink-0" />
            ) : (
              <TrendingDown className="w-4 h-4 shrink-0" />
            )}
            <span>{formatSignedUsd(summary.combinedTotalPnl)}</span>
          </div>
          <div className={`text-[11px] mt-1 ${textMuted}`}>
            Open P&amp;L: {formatSignedUsd(summary.combinedUnrealized)}
          </div>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      {portfolios.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className={`inline-flex p-1 rounded-lg border self-start ${insetClass}`}>
            {(
              [
                { id: 'all', label: `All (${portfolios.length})` },
                { id: 'connected', label: `Connected (${summary.connectedCount})` },
                { id: 'copy_active', label: `Copy Active (${summary.copyActiveCount})` },
                { id: 'offline', label: `Offline (${portfolios.length - summary.connectedCount})` },
              ] as const
            ).map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition cursor-pointer ${
                  filter === tab.id
                    ? isLight
                      ? 'bg-white text-gray-900 shadow-xs'
                      : 'bg-[#1a1f29] text-white'
                    : textMuted
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 ${textMuted}`} />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search member name or ID..."
              className={`w-full pl-9 pr-3 h-9 rounded-lg border text-xs focus:outline-none focus:border-emerald-500 ${
                isLight
                  ? 'bg-white border-gray-200 text-gray-900'
                  : 'bg-[#0b0d11] border-[#1f242d] text-white'
              }`}
            />
          </div>
        </div>
      )}

      {/* Empty State */}
      {portfolios.length === 0 ? (
        <div className={`rounded-xl p-10 text-center space-y-3 border-dashed ${cardClass}`}>
          <Users className="w-9 h-9 text-emerald-500 mx-auto" />
          <h2 className={`text-base font-bold ${textPrimary}`}>Start Fresh — No Broker Accounts Connected</h2>
          <p className={`text-xs max-w-md mx-auto leading-relaxed ${textMuted}`}>
            Connect your own Capital.com LIVE account first as <strong>Admin</strong>, then add as many member accounts as you want. Every AUTO or MANUAL order will execute simultaneously across all enabled accounts.
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={openAddModal}
              className="min-h-[44px] px-5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-2 transition cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              <span>Connect Admin Capital.com Account</span>
            </button>
          </div>
        </div>
      ) : filteredMembers.length === 0 ? (
        <div className={`rounded-xl p-8 text-center text-xs ${cardClass} ${textMuted}`}>
          No member accounts match your current search or filter.
        </div>
      ) : (
        <>
          {/* Desktop Table View (hidden in Mobile Mode or < lg) */}
          {!useCardView && (
            <div className={`hidden lg:block rounded-xl overflow-hidden ${cardClass}`}>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs tabular-nums">
                  <thead>
                    <tr className={`border-b ${borderClass} ${isLight ? 'bg-gray-50 text-gray-600' : 'bg-[#08090c] text-gray-400'}`}>
                      <th className="py-3 px-4 font-semibold">Member &amp; Role</th>
                      <th className="py-3 px-3 font-semibold">Status</th>
                      <th className="py-3 px-3 font-semibold text-right">Balance</th>
                      <th className="py-3 px-3 font-semibold text-right">Equity</th>
                      <th className="py-3 px-3 font-semibold text-right">Open P&amp;L</th>
                      <th className="py-3 px-3 font-semibold text-right">Total P&amp;L</th>
                      <th className="py-3 px-3 font-semibold text-center">Positions</th>
                      <th className="py-3 px-3 font-semibold text-center">Lot Scale</th>
                      <th className="py-3 px-3 font-semibold text-center">Copy Orders</th>
                      <th className="py-3 px-4 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${isLight ? 'divide-gray-100' : 'divide-[#171b24]'}`}>
                    {filteredMembers.map((member, idx) => {
                      const isAdmin = member.role === 'ADMIN' || idx === 0;
                      const upl = Number(member.unrealizedPnl || 0);
                      const totalPnl =
                        typeof member.totalPnl === 'number'
                          ? member.totalPnl
                          : Number(((member.equity || 0) - (member.balance || 0)).toFixed(2));
                      const copyOn = member.copyTradingEnabled !== false;
                      const isConfirming = confirmRemoveId === member.id;

                      return (
                        <tr
                          key={member.id}
                          className={`transition-colors ${
                            isLight ? 'hover:bg-gray-50/70' : 'hover:bg-white/[0.02]'
                          }`}
                        >
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-2">
                              <span className={`font-bold ${textPrimary}`}>{member.name}</span>
                              {isAdmin ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-amber-600 dark:text-amber-400">
                                  <Crown className="w-3 h-3" /> Admin
                                </span>
                              ) : (
                                <span className={`text-[10px] font-semibold uppercase tracking-wide ${textMuted}`}>
                                  Member
                                </span>
                              )}
                            </div>
                            <div className={`text-[11px] font-mono mt-0.5 ${textMuted}`}>
                              {member.emailHint || 'Server session'}
                              {member.accountId ? ` · #${member.accountId}` : ''}
                            </div>
                            {member.lastError && (
                              <div className="text-[10px] text-rose-500 mt-0.5 truncate max-w-[260px]" title={member.lastError}>
                                {member.lastError}
                              </div>
                            )}
                          </td>

                          <td className="py-3.5 px-3">
                            <span
                              className={`inline-flex items-center gap-1.5 font-semibold ${
                                member.connected
                                  ? isLight
                                    ? 'text-emerald-700'
                                    : 'text-emerald-400'
                                  : isLight
                                  ? 'text-rose-700'
                                  : 'text-rose-400'
                              }`}
                            >
                              <span
                                className={`w-2 h-2 rounded-full ${
                                  member.connected ? 'bg-emerald-500' : 'bg-rose-500'
                                }`}
                              />
                              {member.connected ? 'Live' : 'Offline'}
                            </span>
                          </td>

                          <td className={`py-3.5 px-3 text-right font-semibold ${textPrimary}`}>
                            {formatUsd(member.balance)}
                          </td>
                          <td className={`py-3.5 px-3 text-right font-semibold ${textPrimary}`}>
                            {formatUsd(member.equity)}
                          </td>
                          <td
                            className={`py-3.5 px-3 text-right font-semibold ${
                              upl >= 0
                                ? isLight
                                  ? 'text-emerald-700'
                                  : 'text-emerald-400'
                                : isLight
                                ? 'text-rose-700'
                                : 'text-rose-400'
                            }`}
                          >
                            {formatSignedUsd(upl)}
                          </td>
                          <td
                            className={`py-3.5 px-3 text-right font-bold ${
                              totalPnl >= 0
                                ? isLight
                                  ? 'text-emerald-700'
                                  : 'text-emerald-400'
                                : isLight
                                ? 'text-rose-700'
                                : 'text-rose-400'
                            }`}
                          >
                            {formatSignedUsd(totalPnl)}
                          </td>

                          <td className={`py-3.5 px-3 text-center ${textSecondary}`}>
                            <span className="font-semibold">{member.openPositionsCount ?? 0}</span>
                            <span className={`text-[10px] ml-1 ${textMuted}`}>
                              / {member.workingOrdersCount ?? 0} wkg
                            </span>
                          </td>

                          <td className="py-3.5 px-3 text-center">
                            {isAdmin ? (
                              <span className={`font-mono ${textMuted}`}>1.0x (Master)</span>
                            ) : (
                              <select
                                aria-label={`Lot multiplier for ${member.name}`}
                                value={member.lotMultiplier || 1}
                                disabled={updatingId === member.id}
                                onChange={e => handleUpdateMultiplier(member, Number(e.target.value))}
                                className={`px-2 py-1 rounded border font-mono text-xs ${
                                  isLight
                                    ? 'bg-white border-gray-200 text-gray-800'
                                    : 'bg-[#08090c] border-[#2a3140] text-gray-200'
                                }`}
                              >
                                <option value={0.25}>0.25x</option>
                                <option value={0.5}>0.5x</option>
                                <option value={1}>1.0x</option>
                                <option value={1.5}>1.5x</option>
                                <option value={2}>2.0x</option>
                                <option value={3}>3.0x</option>
                              </select>
                            )}
                          </td>

                          <td className="py-3.5 px-3 text-center">
                            {isAdmin ? (
                              <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                                Master
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={updatingId === member.id}
                                onClick={() => handleToggleCopy(member)}
                                className={`px-2.5 py-1 rounded-md text-[11px] font-bold border transition cursor-pointer ${
                                  copyOn
                                    ? isLight
                                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                      : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                                    : isLight
                                    ? 'bg-gray-100 border-gray-200 text-gray-500'
                                    : 'bg-[#12161f] border-[#2a3140] text-gray-400'
                                }`}
                              >
                                {copyOn ? 'ON' : 'PAUSED'}
                              </button>
                            )}
                          </td>

                          <td className="py-3.5 px-4 text-right">
                            {isConfirming ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={removingId === member.id}
                                  onClick={() => handleConfirmRemove(member)}
                                  className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer"
                                >
                                  {removingId === member.id ? 'Removing...' : 'Confirm'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmRemoveId(null)}
                                  className={`px-2 py-1 rounded text-[11px] cursor-pointer ${
                                    isLight ? 'bg-gray-100 text-gray-700' : 'bg-[#161b24] text-gray-300'
                                  }`}
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  title="Sync live balance & P&L"
                                  disabled={syncingId === member.id}
                                  onClick={() => handleSyncOne(member)}
                                  className={`p-1.5 rounded-md border transition cursor-pointer ${
                                    isLight
                                      ? 'border-gray-200 text-gray-600 hover:bg-gray-100'
                                      : 'border-[#1f242d] text-gray-400 hover:bg-white/10 hover:text-white'
                                  }`}
                                >
                                  <RefreshCw className={`w-3.5 h-3.5 ${syncingId === member.id ? 'animate-spin' : ''}`} />
                                </button>
                                {!isAdmin && (
                                  <button
                                    type="button"
                                    title="Make Admin account"
                                    disabled={updatingId === member.id}
                                    onClick={() => handlePromoteAdmin(member)}
                                    className={`p-1.5 rounded-md border transition cursor-pointer ${
                                      isLight
                                        ? 'border-gray-200 text-amber-600 hover:bg-amber-50'
                                        : 'border-[#1f242d] text-amber-400 hover:bg-amber-500/10'
                                    }`}
                                  >
                                    <Crown className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  title="Remove account from YouTra"
                                  onClick={() => setConfirmRemoveId(member.id)}
                                  className={`p-1.5 rounded-md border transition cursor-pointer ${
                                    isLight
                                      ? 'border-gray-200 text-gray-500 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200'
                                      : 'border-[#1f242d] text-gray-400 hover:bg-rose-500/15 hover:text-rose-400 hover:border-rose-500/30'
                                  }`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Mobile / Compact Card List (always shown when isMobileLayout or < lg) */}
          <div className={useCardView ? 'space-y-3' : 'lg:hidden space-y-3'}>
            {filteredMembers.map((member, idx) => {
              const isAdmin = member.role === 'ADMIN' || idx === 0;
              const upl = Number(member.unrealizedPnl || 0);
              const totalPnl =
                typeof member.totalPnl === 'number'
                  ? member.totalPnl
                  : Number(((member.equity || 0) - (member.balance || 0)).toFixed(2));
              const copyOn = member.copyTradingEnabled !== false;
              const isConfirming = confirmRemoveId === member.id;

              return (
                <div key={member.id} className={`rounded-xl p-4 space-y-3 tabular-nums ${cardClass}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`text-sm font-bold truncate ${textPrimary}`}>{member.name}</span>
                        {isAdmin ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-amber-600 dark:text-amber-400">
                            <Crown className="w-3 h-3" /> Admin
                          </span>
                        ) : (
                          <span className={`text-[10px] font-semibold uppercase ${textMuted}`}>Member</span>
                        )}
                      </div>
                      <div className={`text-[11px] font-mono mt-0.5 truncate ${textMuted}`}>
                        {member.emailHint || 'Server session'}
                        {member.accountId ? ` · #${member.accountId}` : ''}
                      </div>
                    </div>

                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-semibold shrink-0 ${
                        member.connected
                          ? isLight
                            ? 'text-emerald-700'
                            : 'text-emerald-400'
                          : isLight
                          ? 'text-rose-700'
                          : 'text-rose-400'
                      }`}
                    >
                      <span className={`w-2 h-2 rounded-full ${member.connected ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                      {member.connected ? 'Live' : 'Offline'}
                    </span>
                  </div>

                  {/* Balance / Equity / Total P&L */}
                  <div className={`grid grid-cols-3 gap-2 p-3 rounded-lg ${insetClass}`}>
                    <div>
                      <div className={`text-[10px] ${textMuted}`}>Balance</div>
                      <div className={`text-xs font-bold mt-0.5 ${textPrimary}`}>{formatUsd(member.balance)}</div>
                    </div>
                    <div>
                      <div className={`text-[10px] ${textMuted}`}>Equity</div>
                      <div className={`text-xs font-bold mt-0.5 ${textPrimary}`}>{formatUsd(member.equity)}</div>
                    </div>
                    <div>
                      <div className={`text-[10px] ${textMuted}`}>Total P&amp;L</div>
                      <div
                        className={`text-xs font-bold mt-0.5 ${
                          totalPnl >= 0
                            ? isLight
                              ? 'text-emerald-700'
                              : 'text-emerald-400'
                            : isLight
                            ? 'text-rose-700'
                            : 'text-rose-400'
                        }`}
                      >
                        {formatSignedUsd(totalPnl)}
                      </div>
                    </div>
                  </div>

                  <div className={`flex items-center justify-between text-[11px] ${textMuted}`}>
                    <span>
                      Open P&amp;L:{' '}
                      <strong className={upl >= 0 ? 'text-emerald-500' : 'text-rose-500'}>
                        {formatSignedUsd(upl)}
                      </strong>
                    </span>
                    <span>
                      {member.openPositionsCount ?? 0} open · {member.workingOrdersCount ?? 0} working
                    </span>
                  </div>

                  {member.lastError && (
                    <div className="text-[11px] text-rose-500 leading-snug">{member.lastError}</div>
                  )}

                  {/* Touch-friendly Action Bar */}
                  <div className={`pt-2.5 border-t flex items-center justify-between gap-2 flex-wrap ${borderClass}`}>
                    <div className="flex items-center gap-2">
                      {!isAdmin ? (
                        <>
                          <button
                            type="button"
                            disabled={updatingId === member.id}
                            onClick={() => handleToggleCopy(member)}
                            className={`min-h-[38px] px-3 rounded-lg text-xs font-bold border transition cursor-pointer ${
                              copyOn
                                ? isLight
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                  : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                                : isLight
                                ? 'bg-gray-100 border-gray-200 text-gray-600'
                                : 'bg-[#12161f] border-[#2a3140] text-gray-400'
                            }`}
                          >
                            Copy: {copyOn ? 'ON' : 'OFF'}
                          </button>
                          <select
                            aria-label={`Lot scale for ${member.name}`}
                            value={member.lotMultiplier || 1}
                            disabled={updatingId === member.id}
                            onChange={e => handleUpdateMultiplier(member, Number(e.target.value))}
                            className={`min-h-[38px] px-2.5 rounded-lg border font-mono text-xs ${
                              isLight
                                ? 'bg-white border-gray-200 text-gray-800'
                                : 'bg-[#08090c] border-[#2a3140] text-gray-200'
                            }`}
                          >
                            <option value={0.25}>0.25x</option>
                            <option value={0.5}>0.5x</option>
                            <option value={1}>1.0x</option>
                            <option value={1.5}>1.5x</option>
                            <option value={2}>2.0x</option>
                            <option value={3}>3.0x</option>
                          </select>
                        </>
                      ) : (
                        <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                          Master Execution Account
                        </span>
                      )}
                    </div>

                    {isConfirming ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={removingId === member.id}
                          onClick={() => handleConfirmRemove(member)}
                          className="min-h-[38px] px-3 rounded-lg bg-rose-600 text-white text-xs font-bold cursor-pointer"
                        >
                          {removingId === member.id ? 'Removing...' : 'Confirm Remove'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveId(null)}
                          className={`min-h-[38px] px-3 rounded-lg text-xs cursor-pointer ${
                            isLight ? 'bg-gray-100 text-gray-700' : 'bg-[#161b24] text-gray-300'
                          }`}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={syncingId === member.id}
                          onClick={() => handleSyncOne(member)}
                          className={`min-h-[38px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                            isLight
                              ? 'border-gray-200 text-gray-700 hover:bg-gray-50'
                              : 'border-[#1f242d] text-gray-300 hover:bg-white/10'
                          }`}
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${syncingId === member.id ? 'animate-spin' : ''}`} />
                          <span>Sync</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveId(member.id)}
                          aria-label={`Remove ${member.name}`}
                          className={`min-h-[38px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                            isLight
                              ? 'border-rose-200 text-rose-700 hover:bg-rose-50'
                              : 'border-rose-500/30 text-rose-400 hover:bg-rose-500/15'
                          }`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Add Member Capital.com Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className={`rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-5 sm:p-6 shadow-2xl space-y-4 ${cardClass}`}>
            <div className={`flex items-center justify-between pb-3 border-b ${borderClass}`}>
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-emerald-500" />
                <h2 className={`text-sm font-bold ${textPrimary}`}>
                  {portfolios.length === 0 ? 'Connect Admin Capital.com Account' : 'Add Member Capital.com Account'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                aria-label="Close modal"
                className={`p-1.5 rounded-lg ${textMuted} hover:opacity-100`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddMemberSubmit} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={`block mb-1 font-medium ${textSecondary}`}>Member / Account Name</label>
                  <input
                    type="text"
                    required
                    value={formName}
                    onChange={e => setFormName(e.target.value)}
                    placeholder={portfolios.length === 0 ? 'e.g. Sanjay (Admin)' : 'e.g. Rahul Live'}
                    className={`w-full h-10 px-3 rounded-lg border focus:outline-none focus:border-emerald-500 ${
                      isLight ? 'bg-gray-50 border-gray-300 text-gray-900' : 'bg-[#050608] border-[#2a3140] text-white'
                    }`}
                  />
                </div>
                <div>
                  <label className={`block mb-1 font-medium ${textSecondary}`}>Role</label>
                  <select
                    value={formRole}
                    onChange={e => setFormRole(e.target.value as AccountRole)}
                    className={`w-full h-10 px-3 rounded-lg border focus:outline-none focus:border-emerald-500 ${
                      isLight ? 'bg-gray-50 border-gray-300 text-gray-900' : 'bg-[#050608] border-[#2a3140] text-white'
                    }`}
                  >
                    <option value="ADMIN">Admin (Master Strategy Account)</option>
                    <option value="MEMBER">Member (Mirrors Admin Orders)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className={`block mb-1 font-medium ${textSecondary}`}>Capital.com Email / Login ID</label>
                <input
                  type="email"
                  required
                  autoComplete="off"
                  value={formIdentifier}
                  onChange={e => setFormIdentifier(e.target.value)}
                  placeholder="member@example.com"
                  className={`w-full h-10 px-3 rounded-lg border font-mono focus:outline-none focus:border-emerald-500 ${
                    isLight ? 'bg-gray-50 border-gray-300 text-gray-900' : 'bg-[#050608] border-[#2a3140] text-white'
                  }`}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={`block mb-1 font-medium ${textSecondary}`}>Capital.com API Password</label>
                  <input
                    type="password"
                    required
                    autoComplete="new-password"
                    value={formPassword}
                    onChange={e => setFormPassword(e.target.value)}
                    placeholder="API custom password"
                    className={`w-full h-10 px-3 rounded-lg border font-mono focus:outline-none focus:border-emerald-500 ${
                      isLight ? 'bg-gray-50 border-gray-300 text-gray-900' : 'bg-[#050608] border-[#2a3140] text-white'
                    }`}
                  />
                </div>
                <div>
                  <label className={`block mb-1 font-medium ${textSecondary}`}>Capital.com API Key</label>
                  <input
                    type="password"
                    required
                    autoComplete="off"
                    value={formApiKey}
                    onChange={e => setFormApiKey(e.target.value)}
                    placeholder="Paste API key"
                    className={`w-full h-10 px-3 rounded-lg border font-mono focus:outline-none focus:border-emerald-500 ${
                      isLight ? 'bg-gray-50 border-gray-300 text-gray-900' : 'bg-[#050608] border-[#2a3140] text-white'
                    }`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={`block mb-1 font-medium ${textSecondary}`}>Lot Size Multiplier</label>
                  <select
                    value={formMultiplier}
                    onChange={e => setFormMultiplier(Number(e.target.value))}
                    className={`w-full h-10 px-3 rounded-lg border font-mono focus:outline-none focus:border-emerald-500 ${
                      isLight ? 'bg-gray-50 border-gray-300 text-gray-900' : 'bg-[#050608] border-[#2a3140] text-white'
                    }`}
                  >
                    <option value={0.25}>0.25x (Quarter size)</option>
                    <option value={0.5}>0.5x (Half size)</option>
                    <option value={1}>1.0x (Same as Admin)</option>
                    <option value={1.5}>1.5x</option>
                    <option value={2}>2.0x (Double size)</option>
                  </select>
                </div>
                <div>
                  <label className={`block mb-1 font-medium ${textSecondary}`}>Sub-Account ID (Optional)</label>
                  <input
                    type="text"
                    value={formAccountId}
                    onChange={e => setFormAccountId(e.target.value)}
                    placeholder="Auto-detect LIVE account"
                    className={`w-full h-10 px-3 rounded-lg border font-mono focus:outline-none focus:border-emerald-500 ${
                      isLight ? 'bg-gray-50 border-gray-300 text-gray-900' : 'bg-[#050608] border-[#2a3140] text-white'
                    }`}
                  />
                </div>
              </div>

              <div>
                <label className={`block mb-1.5 font-medium ${textSecondary}`}>Instruments Receiving Orders</label>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_EPICS.map(sym => {
                    const active = formSymbols.includes(sym);
                    return (
                      <button
                        key={sym}
                        type="button"
                        onClick={() => toggleFormSymbol(sym)}
                        className={`px-2.5 py-1.5 rounded-lg font-mono text-xs font-bold border transition cursor-pointer ${
                          active
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/50'
                            : isLight
                            ? 'bg-gray-100 text-gray-500 border-gray-200'
                            : 'bg-[#12161f] text-gray-500 border-[#1f242d]'
                        }`}
                      >
                        {sym}
                      </button>
                    );
                  })}
                </div>
              </div>

              {formRole === 'MEMBER' && (
                <label className={`flex items-center justify-between p-3 rounded-lg cursor-pointer ${insetClass}`}>
                  <div>
                    <div className={`font-semibold ${textPrimary}`}>Receive Simultaneous Orders Immediately</div>
                    <div className={`text-[11px] ${textMuted}`}>Mirror every Admin AUTO &amp; MANUAL entry/exit</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={formCopyEnabled}
                    onChange={e => setFormCopyEnabled(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600"
                  />
                </label>
              )}

              <div className={`p-3 rounded-lg text-[11px] flex items-start gap-2 ${insetClass} ${textMuted}`}>
                <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                <span>
                  Credentials are verified directly with Capital.com LIVE on the server and never sent back to your browser.
                </span>
              </div>

              {modalError && (
                <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-500 text-xs">
                  {modalError}
                </div>
              )}

              <div className={`flex justify-end gap-2.5 pt-3 border-t ${borderClass}`}>
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className={`min-h-[40px] px-4 rounded-lg text-xs font-medium cursor-pointer ${
                    isLight ? 'bg-gray-100 text-gray-700 hover:bg-gray-200' : 'bg-[#161b24] text-gray-300 hover:bg-[#1e2430]'
                  }`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[40px] px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
                  <span>{submitting ? 'Verifying with Capital.com...' : 'Verify & Connect LIVE'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
