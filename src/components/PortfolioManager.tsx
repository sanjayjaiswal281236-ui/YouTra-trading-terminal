import React, { useState } from 'react';
import { PortfolioAccount, SymbolEpic } from '../types/trading';
import {
  Layers,
  Plus,
  Trash2,
  CheckCircle,
  XCircle,
  AlertTriangle,
  Key,
  ShieldCheck,
  Loader2,
  Radio,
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

export const PortfolioManager: React.FC<PortfolioManagerProps> = ({
  portfolios,
  setupStatus = null,
  onRefreshStatus,
  onSavePortfolio,
  onDeletePortfolio,
  onRefresh,
}) => {
  const [showModal, setShowModal] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Partial<PortfolioAccount>>({
    name: 'Live-Capital-Portfolio-1',
    accountId: '',
    currency: 'USD',
    balance: 0,
    equity: 0,
    availableMargin: 0,
    riskMode: 'percent_capital',
    riskPercent: 1.0,
    maxMarginAllocationUsd: 100,
    leverage: 0,
    symbols: [...ALL_EPICS],
  });

  const [testingAuth, setTestingAuth] = useState(false);
  const [discoveredSubAccounts, setDiscoveredSubAccounts] = useState<any[]>([]);
  const [authResult, setAuthResult] = useState<{
    success: boolean;
    message: string;
    hedgingMode?: boolean;
    equity?: number;
    availableMargin?: number;
    currency?: string;
  } | null>(null);

  const handleTestLiveConnection = async () => {
    setTestingAuth(true);
    setAuthResult(null);

    try {
      const res = await apiFetch('/api/capital/test-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          accountId: editingAccount.accountId,
        }),
      });
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        setAuthResult({
          success: false,
          message: 'Server responded with non-JSON format. Please verify connection and retry.',
        });
        return;
      }
      const data = await res.json();
      if (res.ok && data.success) {
        const subAccts = data.accounts || [];
        setDiscoveredSubAccounts(subAccts);
        const firstAcct = subAccts[0] || {};
        const balObj = firstAcct.balance || {};
        const eq = Number(firstAcct.equity ?? balObj.balance ?? 0);
        const avail = Number(balObj.available ?? eq);

        setAuthResult({
          success: true,
          message: data.message || 'Connected to LIVE Capital.com API via server-side credentials!',
          hedgingMode: data.hedgingMode,
          currency: firstAcct.currency || 'USD',
          equity: eq,
          availableMargin: avail,
        });

        setEditingAccount(prev => ({
          ...prev,
          accountId: firstAcct.accountId || data.currentAccountId || prev.accountId,
          currency: firstAcct.currency || 'USD',
          balance: Number(balObj.balance ?? eq),
          equity: eq,
          availableMargin: avail,
          hedgingMode: data.hedgingMode,
          connected: true,
        }));
      } else {
        setAuthResult({
          success: false,
          message: data.message || 'Server-side Capital.com session verification failed.',
        });
      }
    } catch (err: any) {
      setAuthResult({
        success: false,
        message: err.message || 'Network error connecting to Live Capital.com proxy',
      });
    } finally {
      setTestingAuth(false);
    }
  };

  const toggleSymbol = (sym: SymbolEpic) => {
    const current = editingAccount.symbols || [];
    const updated = current.includes(sym) ? current.filter(s => s !== sym) : [...current, sym];
    setEditingAccount({ ...editingAccount, symbols: updated });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAccount.name) return;
    await onSavePortfolio(editingAccount);
    setShowModal(false);
    setAuthResult(null);
  };

  return (
    <div className="space-y-6">
      <ConnectionStatusDashboard
        setupStatus={setupStatus}
        onRefreshStatus={onRefreshStatus || onRefresh}
        onAccountUpdated={() => {
          onRefreshStatus?.();
          onRefresh();
        }}
      />

      {/* Top Banner: Live Capital.com Only */}
      <div className="bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-2xl p-6 shadow-sm dark:shadow-xl">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <Layers className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-base font-bold text-gray-900 dark:text-white">
                LIVE Capital.com Multi-Portfolio Execution Hub
              </h2>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30">
                api-capital.backend-capital.com
              </span>
            </div>
            <p className="text-xs text-gray-500 dark:text-slate-400 mt-1.5 max-w-3xl">
              Connect your Capital.com trading account.
              Authenticates directly with <code className="text-emerald-700 dark:text-emerald-300">api-capital.backend-capital.com/api/v1</code>,
              fetches real-time equity &amp; margin, and scales two-leg orders dynamically.
            </p>
          </div>
          <button
            onClick={() => {
              setEditingAccount({
                name: `Live-Portfolio-${portfolios.length + 1}`,
                accountId: '',
                currency: 'USD',
                balance: 0,
                equity: 0,
                availableMargin: 0,
                riskMode: 'percent_capital',
                riskPercent: 1.0,
                maxMarginAllocationUsd: 100,
                leverage: 0,
                symbols: [...ALL_EPICS],
              });
              setAuthResult(null);
              setDiscoveredSubAccounts([]);
              setShowModal(true);
            }}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-white text-xs font-bold transition shrink-0 shadow-sm dark:shadow-lg dark:shadow-emerald-950/50"
          >
            <Plus className="w-4 h-4" /> Configure Live Portfolio
          </button>
        </div>
      </div>

      {/* Hedging Mode Notice */}
      <div className="bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-2xl p-4 flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="text-xs text-gray-700 dark:text-slate-300 space-y-1">
          <div className="font-bold text-amber-800 dark:text-amber-300">Live Capital.com Hedging Mode Verification:</div>
          <p className="text-gray-600 dark:text-slate-400">
            Ensure <strong>Hedging Mode = ON</strong> in your Live Capital.com account settings (<em>Settings → Trading Preferences → Hedging Mode</em>)
            so Lot 1 (Breakout Stop) and Lot 2 (50% Pullback Limit) execute as two independent positions with individual TP/SL guards.
          </p>
        </div>
      </div>

      {/* Connected Live Portfolios Grid */}
      {portfolios.length === 0 ? (
        <div className="bg-white dark:bg-[#0b0d11] border border-dashed border-gray-300 dark:border-[#1f242d] rounded-2xl p-10 text-center space-y-3">
          <Radio className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mx-auto" />
          <div className="text-sm font-bold text-gray-900 dark:text-white">No Live Capital.com Portfolios Connected Yet</div>
          <p className="text-xs text-gray-500 dark:text-slate-400 max-w-md mx-auto">
            Connect your Capital.com account above or click <strong>Configure Live Portfolio</strong> to sync your equity across XAUUSD, US100, ETHUSD, BTCUSD, and USOIL.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {portfolios.map(acct => (
            <div
              key={acct.id}
              className="bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-2xl p-5 hover:border-emerald-400 dark:hover:border-emerald-500/40 transition shadow-sm dark:shadow-xl"
            >
              <div className="flex items-start justify-between mb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-extrabold text-gray-900 dark:text-white">{acct.name}</h3>
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30">
                      LIVE ACCOUNT
                    </span>
                  </div>
                  <div className="text-xs font-mono text-gray-500 dark:text-slate-400 mt-0.5">
                    Server-Managed Broker Session {acct.accountId ? `· ID: ${acct.accountId}` : ''}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      setEditingAccount(acct);
                      setAuthResult(null);
                      setDiscoveredSubAccounts([]);
                      setShowModal(true);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-600/20 dark:hover:bg-emerald-600/30 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-500/40 text-xs font-mono font-bold flex items-center gap-1.5 transition"
                  >
                    <Key className="w-3.5 h-3.5" />
                    <span>Edit / Test Balance</span>
                  </button>
                  <button
                    onClick={() => onDeletePortfolio(acct.id)}
                    className="p-1.5 rounded-lg bg-gray-100 hover:bg-rose-50 hover:text-rose-600 dark:bg-slate-800 dark:hover:bg-rose-950 dark:hover:text-rose-400 text-gray-500 dark:text-slate-400 transition"
                    title="Remove Live Portfolio"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 p-3.5 rounded-xl bg-gray-50 dark:bg-[#050608] border border-gray-200 dark:border-[#1f242d] mb-4 font-mono">
                <div>
                  <div className="text-[10px] text-gray-500 dark:text-slate-400">Live Equity</div>
                  <div className="text-sm font-bold text-gray-900 dark:text-white tabular-nums">
                    ${acct.equity.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-gray-500 dark:text-slate-400">Available Margin</div>
                  <div className="text-sm font-bold text-blue-700 dark:text-cyan-400 tabular-nums">
                    ${acct.availableMargin.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-gray-500 dark:text-slate-400">Allocation % / Max Cap</div>
                  <div className="text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {acct.riskPercent}% · Max ${(acct.maxMarginAllocationUsd ?? 100).toLocaleString('en-US', { minimumFractionDigits: 0 })}
                  </div>
                </div>
              </div>

              <div className="space-y-2 text-xs font-mono">
                <div className="flex justify-between items-center text-gray-600 dark:text-slate-400">
                  <span>Hedging Mode:</span>
                  <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-bold">
                    <ShieldCheck className="w-3.5 h-3.5" /> {acct.hedgingMode ? 'ACTIVE' : 'CHECK PREFS'}
                  </span>
                </div>
                <div className="flex justify-between items-center text-gray-600 dark:text-slate-400">
                  <span>Active Live Scripts:</span>
                  <div className="flex flex-wrap gap-1 justify-end">
                    {acct.symbols.map(s => (
                      <span
                        key={s}
                        className="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-[#12161f] text-blue-700 dark:text-cyan-300 border border-gray-200 dark:border-[#2a3140] text-[10px] font-bold"
                      >
                        {s}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Connect Live Account Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 dark:bg-black/80 backdrop-blur-sm">
          <div className="bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-gray-200 dark:border-[#1f242d] pb-3">
              <h3 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <Key className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                Connect LIVE Capital.com Account
              </h3>
              <button onClick={() => setShowModal(false)} className="text-gray-500 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white text-xs">
                ✕
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-gray-600 dark:text-slate-400 mb-1">Portfolio Label</label>
                  <input
                    type="text"
                    value={editingAccount.name}
                    onChange={e => setEditingAccount({ ...editingAccount, name: e.target.value })}
                    required
                    className="w-full bg-gray-50 dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] rounded-lg px-3 py-2 text-gray-900 dark:text-white font-mono focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-gray-600 dark:text-slate-400 mb-1">Live Sub-Account ID (Optional)</label>
                  {discoveredSubAccounts.length > 0 ? (
                    <select
                      value={editingAccount.accountId}
                      onChange={e => {
                        const chosen = discoveredSubAccounts.find(a => a.accountId === e.target.value);
                        setEditingAccount({
                          ...editingAccount,
                          accountId: e.target.value,
                          equity: chosen?.equity || chosen?.balance?.balance || editingAccount.equity,
                          availableMargin: chosen?.balance?.available || editingAccount.availableMargin,
                        });
                      }}
                      className="w-full bg-gray-50 dark:bg-[#050608] border border-emerald-400 dark:border-emerald-500/50 rounded-lg px-3 py-2 text-emerald-700 dark:text-emerald-300 font-mono"
                    >
                      {discoveredSubAccounts.map(a => (
                        <option key={a.accountId} value={a.accountId}>
                          {a.accountName} ({a.currency} ${a.balance?.balance})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={editingAccount.accountId}
                      onChange={e => setEditingAccount({ ...editingAccount, accountId: e.target.value })}
                      placeholder="Auto-detected on test"
                      className="w-full bg-gray-50 dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] rounded-lg px-3 py-2 text-gray-900 dark:text-white font-mono focus:border-emerald-500 focus:outline-none"
                    />
                  )}
                </div>
              </div>

              <div className="p-3 rounded-lg bg-gray-50 dark:bg-[#050608] border border-gray-200 dark:border-[#1f242d] text-[11px] text-gray-600 dark:text-slate-300">
                Your Capital.com login email, password, and API key are encrypted and kept strictly on the server — they are never transmitted back to or stored in your browser.
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-gray-600 dark:text-slate-400 mb-1">Margin Allocation (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    max="25.0"
                    value={editingAccount.riskPercent}
                    onChange={e => setEditingAccount({ ...editingAccount, riskPercent: parseFloat(e.target.value) || 1.0 })}
                    className="w-full bg-gray-50 dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] rounded-lg px-3 py-2 text-emerald-700 dark:text-emerald-400 font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-gray-600 dark:text-slate-400 mb-1">Max Margin Cap (USD)</label>
                  <input
                    type="number"
                    step="10"
                    min="1"
                    max="100000"
                    value={editingAccount.maxMarginAllocationUsd ?? 100}
                    onChange={e =>
                      setEditingAccount({
                        ...editingAccount,
                        maxMarginAllocationUsd: Math.max(1, parseFloat(e.target.value) || 100),
                      })
                    }
                    className="w-full bg-gray-50 dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] rounded-lg px-3 py-2 text-blue-700 dark:text-cyan-400 font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-gray-600 dark:text-slate-400 mb-1">Display Leverage</label>
                  <select
                    value={editingAccount.leverage}
                    onChange={e => setEditingAccount({ ...editingAccount, leverage: Number(e.target.value) })}
                    className="w-full bg-gray-50 dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] rounded-lg px-3 py-2 text-amber-700 dark:text-amber-400 font-mono font-bold"
                  >
                    <option value={2}>2x (Crypto 50%)</option>
                    <option value={10}>10x (Crude 10%)</option>
                    <option value={20}>20x (Gold / US100 5%)</option>
                    <option value={30}>30x</option>
                  </select>
                </div>
              </div>

              {/* Select Monitored Live Instruments */}
              <div>
                <label className="block text-gray-600 dark:text-slate-400 mb-1.5">Enabled Live Instruments</label>
                <div className="flex flex-wrap gap-2">
                  {Array.from(
                    new Set<SymbolEpic>([
                      ...ALL_EPICS,
                      ...(portfolios[0]?.symbols || []),
                      ...(editingAccount.symbols || []),
                    ])
                  ).map(sym => {
                    const active = editingAccount.symbols?.includes(sym);
                    return (
                      <button
                        key={sym}
                        type="button"
                        onClick={() => toggleSymbol(sym)}
                        className={`px-2.5 py-1 rounded-lg font-mono text-xs font-bold border transition ${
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

              {/* Live Authentication Verification Box */}
              <div className="p-3.5 rounded-xl bg-gray-50 dark:bg-[#050608] border border-gray-200 dark:border-[#1f242d]">
                <div className="flex items-center justify-between">
                  <span className="text-gray-700 dark:text-slate-300 font-medium">Authenticate with Live Capital.com:</span>
                  <button
                    type="button"
                    onClick={handleTestLiveConnection}
                    disabled={testingAuth}
                    className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1.5 transition disabled:opacity-50"
                  >
                    {testingAuth ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                    Verify Live Session
                  </button>
                </div>

                {authResult && (
                  <div
                    className={`mt-3 p-2.5 rounded-lg text-[11px] font-mono flex items-start gap-2 ${
                      authResult.success
                        ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30'
                        : 'bg-rose-50 dark:bg-rose-500/10 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30'
                    }`}
                  >
                    {authResult.success ? (
                      <CheckCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <div>{authResult.message}</div>
                      {authResult.success && (
                        <div className="text-[10px] text-gray-600 dark:text-slate-300 mt-1">
                          Live Equity: <strong>${authResult.equity} {authResult.currency}</strong> | Available Margin: <strong>${authResult.availableMargin}</strong> | Hedging: <strong>{authResult.hedgingMode ? 'ON' : 'OFF'}</strong>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-3 pt-2 border-t border-gray-200 dark:border-[#1f242d]">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-3.5 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-700 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
                >
                  Save Live Portfolio
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
