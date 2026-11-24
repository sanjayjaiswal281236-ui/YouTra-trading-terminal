import React, { useState } from 'react';
import { PortfolioAccount, SymbolEpic, AccountRole } from '../types/trading';
import {
  Layers,
  Plus,
  Trash2,
  CheckCircle,
  XCircle,
  AlertTriangle,
  ShieldCheck,
  Loader2,
  Radio,
  Crown,
  RefreshCw,
  X,
} from 'lucide-react';
import { apiFetch } from '../utils/nativeBridge';
import { ConnectionStatusDashboard, SetupStatusPayload } from './SetupAndStatusWizard';

interface PortfolioManagerProps {
  portfolios: PortfolioAccount[];
  setupStatus?: SetupStatusPayload | null;
  onRefreshStatus?: () => Promise<void> | void;
  onSavePortfolio: (acct: Partial<PortfolioAccount>) => Promise<void>;
  onDeletePortfolio: (id: string) => Promise<void>;
  onRefresh: () => void;
}

const ALL_EPICS: SymbolEpic[] = ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'];

function formatUsd(n: number): string {
  return `$${(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatSignedUsd(n: number): string {
  const v = Number(n) || 0;
  return `${v >= 0 ? '+' : '-'}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export const PortfolioManager: React.FC<PortfolioManagerProps> = ({
  portfolios,
  setupStatus = null,
  onRefreshStatus,
  onDeletePortfolio,
  onRefresh,
}) => {
  const [showAddModal, setShowAddModal] = useState(false);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // Add Capital.com LIVE account form
  const [name, setName] = useState('');
  const [role, setRole] = useState<AccountRole>('ADMIN');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [accountId, setAccountId] = useState('');
  const [lotMultiplier, setLotMultiplier] = useState(1);
  const [copyTradingEnabled, setCopyTradingEnabled] = useState(true);
  const [symbols, setSymbols] = useState<SymbolEpic[]>([...ALL_EPICS]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const openAddAccountModal = () => {
    setName('');
    setRole(portfolios.length === 0 ? 'ADMIN' : 'MEMBER');
    setIdentifier('');
    setPassword('');
    setApiKey('');
    setAccountId('');
    setLotMultiplier(1);
    setCopyTradingEnabled(true);
    setSymbols([...ALL_EPICS]);
    setFormError(null);
    setShowAddModal(true);
  };

  const toggleSymbol = (sym: SymbolEpic) => {
    setSymbols(prev => (prev.includes(sym) ? prev.filter(s => s !== sym) : [...prev, sym]));
  };

  const handleConnectAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    try {
      const res = await apiFetch('/api/members', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          role,
          identifier: identifier.trim(),
          password,
          apiKey: apiKey.trim(),
          accountId: accountId.trim() || undefined,
          lotMultiplier,
          copyTradingEnabled,
          symbols,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setFormError(data.message || 'Capital.com authentication failed. Please check your login details.');
        return;
      }
      setShowAddModal(false);
      setStatusNotice({ ok: true, text: data.message || `${name.trim()} connected to Capital.com LIVE.` });
      await onRefreshStatus?.();
      onRefresh();
    } catch (err: any) {
      setFormError(err?.message || 'Unable to connect to server.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSyncAccount = async (acct: PortfolioAccount) => {
    setSyncingId(acct.id);
    setStatusNotice(null);
    try {
      const res = await apiFetch(`/api/members/${encodeURIComponent(acct.id)}/sync`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      setStatusNotice({
        ok: Boolean(res.ok && data.success),
        text: data.message || (res.ok ? `Synced ${acct.name}.` : `Failed to sync ${acct.name}.`),
      });
      await onRefreshStatus?.();
      onRefresh();
    } catch (err: any) {
      setStatusNotice({ ok: false, text: err?.message || 'Sync error.' });
    } finally {
      setSyncingId(null);
    }
  };

  const handleConfirmDelete = async (acct: PortfolioAccount) => {
    setRemovingId(acct.id);
    setStatusNotice(null);
    try {
      await onDeletePortfolio(acct.id);
      setConfirmRemoveId(null);
      setStatusNotice({
        ok: true,
        text: `Removed ${acct.name} from YouTra. Existing open positions on Capital.com were not touched.`,
      });
      await onRefreshStatus?.();
      onRefresh();
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <div className="space-y-5 pb-4">
      <ConnectionStatusDashboard
        setupStatus={setupStatus}
        onRefreshStatus={onRefreshStatus || onRefresh}
        onAccountUpdated={() => {
          onRefreshStatus?.();
          onRefresh();
        }}
      />

      {/* Multi-Account Execution Hub Header */}
      <div className="bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-xl p-5 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <Layers className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-base font-bold text-gray-900 dark:text-white">
                LIVE Capital.com Multi-Account Execution Hub
              </h2>
            </div>
            <p className="text-xs text-gray-500 dark:text-slate-400 mt-1 max-w-3xl">
              Connect multiple Capital.com LIVE accounts at the same time. Your Admin account leads execution and all enabled Member accounts receive AUTO and MANUAL orders simultaneously.
            </p>
          </div>
          <button
            type="button"
            onClick={openAddAccountModal}
            className="min-h-[42px] flex items-center justify-center gap-2 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{portfolios.length === 0 ? 'Connect Capital.com Account' : 'Add Another Account'}</span>
          </button>
        </div>
      </div>

      {statusNotice && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            statusNotice.ok
              ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 text-rose-800 dark:text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {statusNotice.ok ? <CheckCircle className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
            <span>{statusNotice.text}</span>
          </div>
          <button type="button" onClick={() => setStatusNotice(null)} className="p-1 opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Hedging Mode Notice */}
      <div className="bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-xl p-4 flex items-start gap-3">
        <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="text-xs text-gray-700 dark:text-slate-300 space-y-0.5">
          <div className="font-bold text-amber-800 dark:text-amber-300">Capital.com Hedging Mode Required</div>
          <p className="text-gray-600 dark:text-slate-400">
            Keep <strong>Hedging Mode = ON</strong> on every connected Capital.com account (<em>Settings → Trading Preferences → Hedging Mode</em>) so Leg 1 and Leg 2 execute as independent positions.
          </p>
        </div>
      </div>

      {/* Connected Accounts Grid */}
      {portfolios.length === 0 ? (
        <div className="bg-white dark:bg-[#0b0d11] border border-dashed border-gray-300 dark:border-[#1f242d] rounded-xl p-10 text-center space-y-3">
          <Radio className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mx-auto" />
          <div className="text-sm font-bold text-gray-900 dark:text-white">
            Fresh Start — No Capital.com Accounts Connected
          </div>
          <p className="text-xs text-gray-500 dark:text-slate-400 max-w-md mx-auto">
            Old placeholder data has been cleared. Click <strong>Connect Capital.com Account</strong> above to log in your Admin account and add member accounts.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {portfolios.map((acct, idx) => {
            const isAdmin = acct.role === 'ADMIN' || idx === 0;
            const totalPnl =
              typeof acct.totalPnl === 'number'
                ? acct.totalPnl
                : Number(((acct.equity || 0) - (acct.balance || 0)).toFixed(2));
            const isConfirming = confirmRemoveId === acct.id;

            return (
              <div
                key={acct.id}
                className="bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-xl p-5 space-y-4 shadow-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-bold text-gray-900 dark:text-white truncate">{acct.name}</h3>
                      {isAdmin ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-amber-600 dark:text-amber-400">
                          <Crown className="w-3 h-3" /> Admin
                        </span>
                      ) : (
                        <span className="text-[10px] font-semibold uppercase text-gray-500 dark:text-slate-400">
                          Member · {acct.lotMultiplier || 1}x
                        </span>
                      )}
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                          acct.connected ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${acct.connected ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                        {acct.connected ? 'Live' : 'Offline'}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-gray-500 dark:text-slate-400 mt-0.5 truncate">
                      {acct.emailHint || 'Server-managed session'}
                      {acct.accountId ? ` · #${acct.accountId}` : ''}
                    </div>
                  </div>

                  {isConfirming ? (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={removingId === acct.id}
                        onClick={() => handleConfirmDelete(acct)}
                        className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer"
                      >
                        {removingId === acct.id ? 'Removing...' : 'Confirm'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRemoveId(null)}
                        className="px-2.5 py-1.5 rounded-lg bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-300 text-[11px] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={syncingId === acct.id}
                        onClick={() => handleSyncAccount(acct)}
                        className="px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-[#2a3140] text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-white/5 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                        title="Refresh live balance & P&L"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${syncingId === acct.id ? 'animate-spin' : ''}`} />
                        <span>Sync</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRemoveId(acct.id)}
                        className="p-1.5 rounded-lg border border-gray-200 dark:border-[#2a3140] hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 dark:hover:bg-rose-950/50 dark:hover:text-rose-400 text-gray-500 dark:text-slate-400 transition cursor-pointer"
                        title="Remove Account"
                        aria-label={`Remove ${acct.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-lg bg-gray-50 dark:bg-[#050608] border border-gray-200 dark:border-[#1f242d] font-mono tabular-nums">
                  <div>
                    <div className="text-[10px] text-gray-500 dark:text-slate-400">Balance</div>
                    <div className="text-xs font-bold text-gray-900 dark:text-white mt-0.5">{formatUsd(acct.balance)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-gray-500 dark:text-slate-400">Equity</div>
                    <div className="text-xs font-bold text-gray-900 dark:text-white mt-0.5">{formatUsd(acct.equity)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-gray-500 dark:text-slate-400">Available</div>
                    <div className="text-xs font-bold text-cyan-700 dark:text-cyan-400 mt-0.5">{formatUsd(acct.availableMargin)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-gray-500 dark:text-slate-400">Total P&amp;L</div>
                    <div
                      className={`text-xs font-bold mt-0.5 ${
                        totalPnl >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {formatSignedUsd(totalPnl)}
                    </div>
                  </div>
                </div>

                <div className="space-y-2 text-xs font-mono">
                  <div className="flex justify-between items-center text-gray-600 dark:text-slate-400">
                    <span>Hedging &amp; Copy Orders:</span>
                    <span className="flex items-center gap-2 font-bold">
                      <span className="text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                        <ShieldCheck className="w-3.5 h-3.5" /> {acct.hedgingMode ? 'HEDGING ON' : 'CHECK PREFS'}
                      </span>
                      <span className="text-gray-400">·</span>
                      <span className={acct.copyTradingEnabled !== false ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-400'}>
                        {isAdmin ? 'MASTER' : acct.copyTradingEnabled !== false ? 'COPY ON' : 'COPY PAUSED'}
                      </span>
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-gray-600 dark:text-slate-400 gap-2">
                    <span>Active Scripts:</span>
                    <div className="flex flex-wrap gap-1 justify-end">
                      {acct.symbols.map(s => (
                        <span
                          key={s}
                          className="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-[#12161f] text-gray-700 dark:text-slate-300 border border-gray-200 dark:border-[#2a3140] text-[10px] font-bold"
                        >
                          {s}
                        </span>
                      ))}
                    </div>
                  </div>
                  {acct.lastError && (
                    <div className="text-[11px] text-rose-500 font-sans pt-1">{acct.lastError}</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add Multi-Account Capital.com Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-gray-200 dark:border-[#1f242d] pb-3">
              <h3 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <Plus className="w-4 h-4 text-emerald-500" />
                <span>{portfolios.length === 0 ? 'Connect Admin Capital.com Account' : 'Add Capital.com LIVE Account'}</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                aria-label="Close modal"
                className="text-gray-500 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConnectAccount} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-gray-600 dark:text-slate-400 mb-1">Account / Member Name</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={e => setName(e.target.value)}
                    placeholder={portfolios.length === 0 ? 'e.g. Sanjay (Admin)' : 'e.g. Member 2 Live'}
                    className="w-full h-10 bg-gray-50 dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] rounded-lg px-3 text-gray-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-gray-600 dark:text-slate-400 mb-1">Account Role</label>
                  <select
                    value={role}
                    onChange={e => setRole(e.target.value as AccountRole)}
                    className="w-full h-10 bg-gray-50 dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] rounded-lg px-3 text-gray-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                  >
                    <option value="ADMIN">Admin (Master Account)</option>
                    <option value="MEMBER">Member (Mirrors Admin)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-gray-600 dark:text-slate-400 mb-1">Capital.com Email / Login ID</label>
                <input
                  type="email"
                  required
                  autoComplete="off"
                  value={identifier}
                  onChange={e => setIdentifier(e.target.value)}
                  placeholder="your.email@example.com"
                  className="w-full h-10 bg-gray-50 dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] rounded-lg px-3 text-gray-900 dark:text-white font-mono focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-gray-600 dark:text-slate-400 mb-1">Capital.com API Password</label>
                  <input
                    type="password"
                    required
                    autoComplete="new-password"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    placeholder="API custom password"
                    className="w-full h-10 bg-gray-50 dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] rounded-lg px-3 text-gray-900 dark:text-white font-mono focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-gray-600 dark:text-slate-400 mb-1">Capital.com API Key</label>
                  <input
                    type="password"
                    required
                    autoComplete="off"
                    value={apiKey}
                    onChange={e => setApiKey(e.target.value)}
                    placeholder="Paste API key"
                    className="w-full h-10 bg-gray-50 dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] rounded-lg px-3 text-gray-900 dark:text-white font-mono focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-gray-600 dark:text-slate-400 mb-1">Lot Size Multiplier</label>
                  <select
                    value={lotMultiplier}
                    onChange={e => setLotMultiplier(Number(e.target.value))}
                    className="w-full h-10 bg-gray-50 dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] rounded-lg px-3 text-gray-900 dark:text-white font-mono focus:border-emerald-500 focus:outline-none"
                  >
                    <option value={0.25}>0.25x</option>
                    <option value={0.5}>0.5x</option>
                    <option value={1}>1.0x (Match Admin)</option>
                    <option value={1.5}>1.5x</option>
                    <option value={2}>2.0x</option>
                  </select>
                </div>
                <div>
                  <label className="block text-gray-600 dark:text-slate-400 mb-1">Sub-Account ID (Optional)</label>
                  <input
                    type="text"
                    value={accountId}
                    onChange={e => setAccountId(e.target.value)}
                    placeholder="Auto-detect LIVE account"
                    className="w-full h-10 bg-gray-50 dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] rounded-lg px-3 text-gray-900 dark:text-white font-mono focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-gray-600 dark:text-slate-400 mb-1.5">Enabled Live Instruments</label>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_EPICS.map(sym => {
                    const active = symbols.includes(sym);
                    return (
                      <button
                        key={sym}
                        type="button"
                        onClick={() => toggleSymbol(sym)}
                        className={`px-2.5 py-1.5 rounded-lg font-mono text-xs font-bold border transition cursor-pointer ${
                          active
                            ? 'bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/50'
                            : 'bg-gray-100 dark:bg-[#12161f] text-gray-500 dark:text-slate-500 border-gray-200 dark:border-[#1f242d]'
                        }`}
                      >
                        {sym}
                      </button>
                    );
                  })}
                </div>
              </div>

              {role === 'MEMBER' && (
                <label className="flex items-center justify-between p-3 rounded-lg bg-gray-50 dark:bg-[#050608] border border-gray-200 dark:border-[#1f242d] cursor-pointer">
                  <span className="text-gray-700 dark:text-slate-300 font-medium">
                    Receive Simultaneous Strategy Orders
                  </span>
                  <input
                    type="checkbox"
                    checked={copyTradingEnabled}
                    onChange={e => setCopyTradingEnabled(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600"
                  />
                </label>
              )}

              <div className="p-3 rounded-lg bg-gray-50 dark:bg-[#050608] border border-gray-200 dark:border-[#1f242d] text-[11px] text-gray-600 dark:text-slate-300">
                Credentials stay strictly on the server to open your live Capital.com session and are never returned to the browser.
              </div>

              {formError && (
                <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs">
                  {formError}
                </div>
              )}

              <div className="flex justify-end gap-2.5 pt-2 border-t border-gray-200 dark:border-[#1f242d]">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="min-h-[40px] px-4 rounded-lg bg-gray-100 hover:bg-gray-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-700 dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[40px] px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                  <span>{submitting ? 'Connecting...' : 'Verify & Connect LIVE'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
