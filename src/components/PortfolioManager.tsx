import React, { useState, useMemo } from 'react';
import { PortfolioAccount, SymbolEpic } from '../types/trading';
import {
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Unlink,
  Eye,
  EyeOff,
  Loader2,
  ChevronDown,
  Plus,
  X,
  Building2,
  ArrowLeft,
} from 'lucide-react';
import { apiFetch } from '../utils/nativeBridge';
import { formatDubaiDateTime } from '../utils/dubaiTime';
import { SetupStatusPayload } from './SetupAndStatusWizard';

interface PortfolioManagerProps {
  portfolios: PortfolioAccount[];
  setupStatus?: SetupStatusPayload | null;
  onRefreshStatus?: () => Promise<void> | void;
  onSavePortfolio: (acct: Partial<PortfolioAccount>) => Promise<void>;
  onDeletePortfolio: (id: string) => Promise<void>;
  onRefresh: () => void;
}

type BrokerKey = 'capital' | 'mt5' | 'ibkr' | 'exness' | 'pepperstone';

interface BrokerOption {
  id: BrokerKey;
  label: string;
  liveSupported: boolean;
  tagline: string;
}

const BROKER_OPTIONS: BrokerOption[] = [
  {
    id: 'capital',
    label: 'Capital.com',
    liveSupported: true,
    tagline: 'Isolated per-user connection · AES-256-GCM encrypted vault',
  },
  {
    id: 'mt5',
    label: 'MetaTrader 5 (MT5)',
    liveSupported: false,
    tagline: 'Multi-broker bridge connector · Planned integration',
  },
  {
    id: 'ibkr',
    label: 'Interactive Brokers',
    liveSupported: false,
    tagline: 'Institutional API gateway · Planned integration',
  },
  {
    id: 'exness',
    label: 'Exness',
    liveSupported: false,
    tagline: 'CFD & FX execution adapter · Planned integration',
  },
  {
    id: 'pepperstone',
    label: 'Pepperstone',
    liveSupported: false,
    tagline: 'Razor spread API adapter · Planned integration',
  },
];

interface CapitalSubAccount {
  accountId: string;
  accountName: string;
  accountType: string;
  currency: string;
  balance: number;
  available: number;
  active: boolean;
}

const ALL_EPICS: SymbolEpic[] = ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'];

function fmtAmount(n: number): string {
  return (Number(n) || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export const PortfolioManager: React.FC<PortfolioManagerProps> = ({
  portfolios,
  setupStatus = null,
  onRefreshStatus,
  onDeletePortfolio,
  onRefresh,
}) => {
  const [selectedBroker, setSelectedBroker] = useState<BrokerKey>('capital');
  const [syncing, setSyncing] = useState(false);
  const [showCredsForm, setShowCredsForm] = useState(false);
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [purging, setPurging] = useState(false);
  const [switchingAccountId, setSwitchingAccountId] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // Sub-accounts discovered from Capital.com connect/switch responses
  const [discoveredAccounts, setDiscoveredAccounts] = useState<CapitalSubAccount[]>([]);
  const [activeSubAccountId, setActiveSubAccountId] = useState<string | null>(null);

  // Update Credentials form state
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [preferredAccountId, setPreferredAccountId] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);
  const [savingCreds, setSavingCreds] = useState(false);

  // Optional Add Additional Multi-Portfolio Member Account modal
  const [showAddMember, setShowAddMember] = useState(false);
  const [memberName, setMemberName] = useState('');
  const [memberIdentifier, setMemberIdentifier] = useState('');
  const [memberPassword, setMemberPassword] = useState('');
  const [memberApiKey, setMemberApiKey] = useState('');
  const [memberAccountId, setMemberAccountId] = useState('');
  const [memberLotMultiplier, setMemberLotMultiplier] = useState(1);
  const [addingMember, setAddingMember] = useState(false);

  const brokerMeta = useMemo(
    () => BROKER_OPTIONS.find(b => b.id === selectedBroker) || BROKER_OPTIONS[0],
    [selectedBroker]
  );

  const primaryPortfolio = useMemo(() => {
    return portfolios.find(p => p.role === 'ADMIN') || portfolios[0] || null;
  }, [portfolios]);

  const isConnected = Boolean(primaryPortfolio?.connected || setupStatus?.brokerConnected);
  const displayCurrency = primaryPortfolio?.currency || 'USD';
  const displayBalance = Number(primaryPortfolio?.balance ?? primaryPortfolio?.equity ?? 0);
  const displayAvail = Number(primaryPortfolio?.availableMargin ?? 0);
  const maskedAccount = primaryPortfolio?.emailHint || primaryPortfolio?.name || 'Not configured';
  const verifiedTimestamp =
    primaryPortfolio?.lastSyncAt ||
    setupStatus?.lastSuccessfulBrokerConnectionAt ||
    primaryPortfolio?.connectedAt ||
    null;

  // Build unified account list for the "Select Capital.com Account" card
  const accountRows = useMemo<CapitalSubAccount[]>(() => {
    if (discoveredAccounts.length > 0) {
      const currentId = activeSubAccountId || primaryPortfolio?.accountId || '';
      return discoveredAccounts.map(acc => ({
        ...acc,
        active: Boolean(currentId ? acc.accountId === currentId : acc.active),
      }));
    }

    if (portfolios.length > 0) {
      return portfolios.map((p, idx) => ({
        accountId: p.accountId || p.id,
        accountName: idx === 0 && p.role === 'ADMIN' ? 'Account' : p.name,
        accountType: 'CFD',
        currency: p.currency || 'USD',
        balance: Number(p.balance ?? p.equity ?? 0),
        available: Number(p.availableMargin ?? 0),
        active: idx === 0 || (Boolean(activeSubAccountId) && p.accountId === activeSubAccountId),
      }));
    }

    return [];
  }, [discoveredAccounts, portfolios, activeSubAccountId, primaryPortfolio]);

  const handleRefreshAll = async () => {
    setSyncing(true);
    setStatusNotice(null);
    try {
      await apiFetch('/api/members/sync-all', { method: 'POST' }).catch(() => {});
      await onRefreshStatus?.();
      onRefresh();
    } finally {
      setSyncing(false);
    }
  };

  const handleUpdateCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCreds(true);
    setStatusNotice(null);
    try {
      const res = await apiFetch('/api/setup/update-broker', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          identifier: identifier.trim(),
          password,
          apiKey: apiKey.trim(),
          accountId: preferredAccountId.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setStatusNotice({
          ok: false,
          text: data.message || 'Capital.com verification failed. Check your email, password, and API key.',
        });
        return;
      }

      if (Array.isArray(data.accounts) && data.accounts.length > 0) {
        const currentId = String(data.currentAccountId || '');
        setActiveSubAccountId(currentId || null);
        setDiscoveredAccounts(
          data.accounts.map((a: any) => ({
            accountId: String(a.accountId || a.id || ''),
            accountName: String(a.accountName || a.name || 'Account'),
            accountType: String(a.accountType || 'CFD'),
            currency: String(a.currency || data.currency || 'USD'),
            balance: Number(a.balance?.balance ?? a.balance ?? a.deposit ?? data.equity ?? 0),
            available: Number(a.balance?.available ?? a.available ?? data.availableMargin ?? 0),
            active: String(a.accountId || a.id || '') === currentId,
          }))
        );
      }

      setPassword('');
      setApiKey('');
      setShowCredsForm(false);
      setStatusNotice({
        ok: true,
        text: data.message || 'Capital.com LIVE credentials verified and updated.',
      });
      await onRefreshStatus?.();
      onRefresh();
    } catch (err: any) {
      setStatusNotice({ ok: false, text: err?.message || 'Unable to connect to server.' });
    } finally {
      setSavingCreds(false);
    }
  };

  const handleDisconnectAndPurge = async () => {
    if (!primaryPortfolio) {
      setConfirmPurge(false);
      return;
    }
    setPurging(true);
    setStatusNotice(null);
    try {
      await onDeletePortfolio(primaryPortfolio.id);
      setDiscoveredAccounts([]);
      setActiveSubAccountId(null);
      setConfirmPurge(false);
      setStatusNotice({
        ok: true,
        text: 'Broker credentials disconnected and purged from bot memory. Open positions on Capital.com were not touched.',
      });
      await onRefreshStatus?.();
      onRefresh();
    } catch (err: any) {
      setStatusNotice({ ok: false, text: err?.message || 'Could not disconnect broker.' });
    } finally {
      setPurging(false);
    }
  };

  const handleSelectAccount = async (accountId: string) => {
    if (!accountId || switchingAccountId) return;
    setSwitchingAccountId(accountId);
    setStatusNotice(null);
    try {
      const res = await apiFetch('/api/setup/select-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ accountId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setStatusNotice({
          ok: false,
          text: data.message || 'Could not switch Capital.com account.',
        });
        return;
      }
      setActiveSubAccountId(String(data.currentAccountId || accountId));
      if (Array.isArray(data.accounts) && data.accounts.length > 0) {
        const currentId = String(data.currentAccountId || accountId);
        setDiscoveredAccounts(
          data.accounts.map((a: any) => ({
            accountId: String(a.accountId || a.id || ''),
            accountName: String(a.accountName || a.name || 'Account'),
            accountType: String(a.accountType || 'CFD'),
            currency: String(a.currency || data.currency || 'USD'),
            balance: Number(a.balance?.balance ?? a.balance ?? a.deposit ?? 0),
            available: Number(a.balance?.available ?? a.available ?? 0),
            active: String(a.accountId || a.id || '') === currentId,
          }))
        );
      }
      setStatusNotice({
        ok: true,
        text: data.message || 'Active Capital.com trading account switched.',
      });
      await onRefreshStatus?.();
      onRefresh();
    } catch (err: any) {
      setStatusNotice({ ok: false, text: err?.message || 'Network error while switching account.' });
    } finally {
      setSwitchingAccountId(null);
    }
  };

  const handleAddMemberAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddingMember(true);
    setStatusNotice(null);
    try {
      const res = await apiFetch('/api/members', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          name: memberName.trim() || 'Member Account',
          role: portfolios.length === 0 ? 'ADMIN' : 'MEMBER',
          identifier: memberIdentifier.trim(),
          password: memberPassword,
          apiKey: memberApiKey.trim(),
          accountId: memberAccountId.trim() || undefined,
          lotMultiplier: memberLotMultiplier,
          copyTradingEnabled: true,
          symbols: ALL_EPICS,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setStatusNotice({
          ok: false,
          text: data.message || 'Failed to connect additional Capital.com account.',
        });
        return;
      }
      setShowAddMember(false);
      setMemberName('');
      setMemberIdentifier('');
      setMemberPassword('');
      setMemberApiKey('');
      setMemberAccountId('');
      setStatusNotice({
        ok: true,
        text: data.message || 'Connected additional Capital.com account.',
      });
      await onRefreshStatus?.();
      onRefresh();
    } catch (err: any) {
      setStatusNotice({ ok: false, text: err?.message || 'Unable to connect account.' });
    } finally {
      setAddingMember(false);
    }
  };

  return (
    <div className="max-w-xl w-full mx-auto px-3.5 sm:px-4 py-5 pb-10 space-y-4">
      {/* Top Page Title + Broker Dropdown + Refresh Button */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[20px] sm:text-[22px] font-bold tracking-tight text-slate-900 dark:text-white leading-tight">
            {brokerMeta.label} Broker
          </h1>
          <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-1">
            {brokerMeta.tagline}
          </p>
        </div>

        <button
          type="button"
          onClick={handleRefreshAll}
          disabled={syncing}
          aria-label="Refresh broker balance and status"
          title="Refresh broker balance and status"
          className="w-10 h-10 shrink-0 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#131a26] dark:hover:bg-[#1a2333] border border-slate-200/80 dark:border-[#243043] flex items-center justify-center text-slate-700 dark:text-slate-200 transition-colors cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin text-emerald-600 dark:text-emerald-400' : ''}`} />
        </button>
      </div>

      {/* Broker Selector Dropdown */}
      <div className="flex items-center justify-between gap-3 rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <label
          htmlFor="broker-select"
          className="flex items-center gap-2 text-[12.5px] font-semibold text-slate-700 dark:text-slate-200 shrink-0"
        >
          <Building2 className="w-4 h-4 text-slate-400 dark:text-slate-500" />
          <span>Broker</span>
        </label>
        <div className="relative flex-1 max-w-[240px]">
          <select
            id="broker-select"
            value={selectedBroker}
            onChange={e => {
              setSelectedBroker(e.target.value as BrokerKey);
              setStatusNotice(null);
              setConfirmPurge(false);
            }}
            className="w-full h-9 pl-3 pr-8 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-[13px] font-semibold text-slate-900 dark:text-white appearance-none focus:outline-none focus:border-emerald-500 cursor-pointer"
          >
            {BROKER_OPTIONS.map(opt => (
              <option key={opt.id} value={opt.id}>
                {opt.liveSupported ? `${opt.label} (LIVE)` : `${opt.label} · Coming Soon`}
              </option>
            ))}
          </select>
          <ChevronDown className="w-4 h-4 text-slate-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
        </div>
      </div>

      {/* Status Notice Banner */}
      {statusNotice && (
        <div
          className={`rounded-xl px-3.5 py-2.5 text-xs font-medium flex items-start justify-between gap-2 border ${
            statusNotice.ok
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-500/35 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300'
          }`}
        >
          <span className="leading-relaxed">{statusNotice.text}</span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            aria-label="Dismiss notice"
            className="opacity-70 hover:opacity-100 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Non-Capital.com Selected Broker Info Card */}
      {selectedBroker !== 'capital' ? (
        <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-[#131a26] border border-slate-200 dark:border-[#243043] flex items-center justify-center shrink-0">
              <Building2 className="w-5 h-5 text-slate-500 dark:text-slate-400" />
            </div>
            <div>
              <div className="text-[14.5px] font-bold text-slate-900 dark:text-white">
                {brokerMeta.label} Integration Coming Soon
              </div>
              <p className="text-[12.5px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                Live autonomous execution is currently active on <strong>Capital.com</strong>. Your existing Capital.com open positions and AUTO/MANUAL status remain active and unaffected.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSelectedBroker('capital')}
            className="h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Switch back to Capital.com (LIVE)
          </button>
        </div>
      ) : (
        <>
          {/* CARD 1: Connection Status, Live Balance & Actions (Matches Screenshot) */}
          <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] p-5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  {isConnected ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
                  )}
                  <span className="text-[14.5px] font-bold text-slate-900 dark:text-white">
                    {isConnected ? 'Connected (LIVE)' : 'Not Connected'}
                  </span>
                </div>
                <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed break-words">
                  Account: {maskedAccount}
                  {' · '}
                  {primaryPortfolio?.name && primaryPortfolio.name !== maskedAccount
                    ? primaryPortfolio.name
                    : 'Account'}
                  {verifiedTimestamp ? ` · Verified ${formatDubaiDateTime(verifiedTimestamp)}` : ''}
                </p>
              </div>

              <div className="text-right shrink-0">
                <div className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                  Balance
                </div>
                <div className="text-[18px] sm:text-[19px] font-bold tabular-nums text-slate-900 dark:text-white leading-tight mt-0.5 whitespace-nowrap">
                  {displayCurrency} {fmtAmount(displayBalance)}
                </div>
                <div className="text-[11.5px] font-medium tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5 whitespace-nowrap">
                  Avail: {fmtAmount(displayAvail)}
                </div>
              </div>
            </div>

            <div className="my-4 border-t border-slate-100 dark:border-[#1c2432]" />

            <div className="flex items-center gap-2.5 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  setShowCredsForm(prev => !prev);
                  setConfirmPurge(false);
                }}
                className="h-10 px-4 rounded-xl bg-white hover:bg-slate-50 dark:bg-[#131a26] dark:hover:bg-[#1a2333] border border-slate-200 dark:border-[#2a364a] text-slate-900 dark:text-white text-[12.5px] font-semibold transition-colors cursor-pointer"
              >
                {showCredsForm ? 'Close Form' : isConnected ? 'Update Credentials' : 'Connect Capital.com'}
              </button>

              {isConnected && (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmPurge(prev => !prev);
                    setShowCredsForm(false);
                  }}
                  className="h-10 px-4 rounded-xl bg-rose-50/75 hover:bg-rose-100/80 dark:bg-rose-950/30 dark:hover:bg-rose-950/50 border border-rose-200 dark:border-rose-500/35 text-rose-600 dark:text-rose-400 text-[12.5px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Unlink className="w-3.5 h-3.5" />
                  <span>Disconnect &amp; Purge</span>
                </button>
              )}
            </div>

            {/* Inline Confirmation for Disconnect & Purge */}
            {confirmPurge && (
              <div className="mt-4 rounded-xl bg-rose-50/70 dark:bg-rose-950/25 border border-rose-200 dark:border-rose-500/35 p-3.5 space-y-3">
                <p className="text-xs text-rose-800 dark:text-rose-200 leading-relaxed">
                  Remove saved Capital.com credentials from YouTra Pro? Your existing open positions and working orders on Capital.com will <strong>not</strong> be closed or modified.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={purging}
                    onClick={handleDisconnectAndPurge}
                    className="h-9 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {purging && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Confirm Disconnect
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmPurge(false)}
                    className="h-9 px-3 rounded-lg bg-white dark:bg-[#131a26] border border-slate-200 dark:border-[#2a364a] text-slate-700 dark:text-slate-300 text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Inline Update / Connect Credentials Form */}
            {(showCredsForm || !isConnected) && (
              <form
                onSubmit={handleUpdateCredentials}
                className="mt-4 pt-4 border-t border-slate-100 dark:border-[#1c2432] space-y-3"
              >
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Capital.com LIVE API Credentials
                </div>

                <div>
                  <label className="block text-[11.5px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Capital.com Login Email
                  </label>
                  <input
                    type="email"
                    required
                    value={identifier}
                    onChange={e => setIdentifier(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11.5px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      API Password
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={e => setPassword(e.target.value)}
                        placeholder="Capital.com password"
                        className="w-full h-10 pl-3 pr-9 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(p => !p)}
                        aria-label="Toggle password visibility"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11.5px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                      API Key
                    </label>
                    <div className="relative">
                      <input
                        type={showApiKey ? 'text' : 'password'}
                        required
                        value={apiKey}
                        onChange={e => setApiKey(e.target.value)}
                        placeholder="Capital.com API key"
                        className="w-full h-10 pl-3 pr-9 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowApiKey(p => !p)}
                        aria-label="Toggle API key visibility"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-[11.5px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                    Preferred Sub-Account ID (optional)
                  </label>
                  <input
                    type="text"
                    value={preferredAccountId}
                    onChange={e => setPreferredAccountId(e.target.value)}
                    placeholder="Auto-detected if left blank"
                    className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={savingCreds}
                    className="h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {savingCreds && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    {savingCreds ? 'Verifying LIVE...' : 'Verify & Save Credentials'}
                  </button>
                  {isConnected && (
                    <button
                      type="button"
                      onClick={() => setShowCredsForm(false)}
                      className="h-10 px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#141b26] text-slate-700 dark:text-slate-300 text-xs font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>
            )}
          </div>

          {/* CARD 2: Select Capital.com Account (Matches Screenshot) */}
          <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="px-5 py-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[14.5px] font-bold text-slate-900 dark:text-white">
                  Select Capital.com Account
                </h2>
                <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Switch the active account used for AUTO, MANUAL, and CHART execution.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddMember(prev => !prev)}
                title="Add another Capital.com account"
                className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-[#243043] bg-slate-50 hover:bg-slate-100 dark:bg-[#131a26] dark:hover:bg-[#1a2333] text-slate-700 dark:text-slate-200 text-[11.5px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>

            {accountRows.length === 0 ? (
              <div className="px-5 py-5 border-t border-slate-100 dark:border-[#1c2432] text-xs text-slate-500 dark:text-slate-400">
                No Capital.com accounts connected yet. Enter your credentials above to link your LIVE account.
              </div>
            ) : (
              <div className="border-t border-slate-100 dark:border-[#1c2432] divide-y divide-slate-100 dark:divide-[#1c2432]">
                {accountRows.map(acc => {
                  const isSwitching = switchingAccountId === acc.accountId;
                  return (
                    <button
                      key={acc.accountId}
                      type="button"
                      disabled={isSwitching}
                      onClick={() => {
                        if (!acc.active) {
                          void handleSelectAccount(acc.accountId);
                        }
                      }}
                      className={`w-full px-5 py-4 flex items-center justify-between gap-3 text-left transition-colors ${
                        acc.active
                          ? 'bg-emerald-50/75 dark:bg-emerald-950/25 cursor-default'
                          : 'hover:bg-slate-50 dark:hover:bg-[#131a26] cursor-pointer'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[14px] font-bold text-slate-900 dark:text-white truncate">
                            {acc.accountName}
                          </span>
                          {acc.active && (
                            <span className="text-[10.5px] font-bold tracking-wide text-emerald-600 dark:text-emerald-400">
                              ACTIVE
                            </span>
                          )}
                          {isSwitching && (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600 dark:text-emerald-400" />
                          )}
                        </div>
                        <div className="text-[11.5px] text-slate-500 dark:text-slate-400 tabular-nums mt-1 truncate">
                          ID: {acc.accountId} · {acc.accountType} · {acc.currency}
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-[14px] font-bold tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                          {acc.currency} {fmtAmount(acc.balance)}
                        </div>
                        <div className="text-[11.5px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5 whitespace-nowrap">
                          Avail {fmtAmount(acc.available)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Collapsible Add Additional Portfolio Form */}
            {showAddMember && (
              <form
                onSubmit={handleAddMemberAccount}
                className="px-5 py-4 border-t border-slate-100 dark:border-[#1c2432] bg-slate-50/60 dark:bg-[#090d14]/70 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900 dark:text-white">
                    Connect Additional Capital.com Account
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAddMember(false)}
                    className="text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    required
                    value={memberName}
                    onChange={e => setMemberName(e.target.value)}
                    placeholder="Account Label (e.g. Portfolio 2)"
                    className="h-9 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                  <input
                    type="email"
                    required
                    value={memberIdentifier}
                    onChange={e => setMemberIdentifier(e.target.value)}
                    placeholder="Capital.com Login Email"
                    className="h-9 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                  <input
                    type="password"
                    required
                    value={memberPassword}
                    onChange={e => setMemberPassword(e.target.value)}
                    placeholder="Capital.com Password"
                    className="h-9 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                  <input
                    type="password"
                    required
                    value={memberApiKey}
                    onChange={e => setMemberApiKey(e.target.value)}
                    placeholder="Capital.com API Key"
                    className="h-9 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                  <input
                    type="text"
                    value={memberAccountId}
                    onChange={e => setMemberAccountId(e.target.value)}
                    placeholder="Sub-Account ID (optional)"
                    className="h-9 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    max="10"
                    value={memberLotMultiplier}
                    onChange={e => setMemberLotMultiplier(Number(e.target.value) || 1)}
                    placeholder="Lot Multiplier (1.0)"
                    className="h-9 px-3 rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={addingMember}
                    className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {addingMember && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Connect Account
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAddMember(false)}
                    className="h-9 px-3 rounded-xl bg-white dark:bg-[#131a26] border border-slate-200 dark:border-[#243043] text-slate-600 dark:text-slate-300 text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        </>
      )}
    </div>
  );
};
