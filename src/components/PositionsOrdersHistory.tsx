import React, { useState, useEffect } from 'react';
import {
  Position,
  LogEntry,
  SymbolMarket,
  SymbolEpic,
  ExternalManualPosition,
  PortfolioRiskSummary,
} from '../types/trading';
import { useTheme } from '../context/ThemeContext';
import {
  Activity,
  Clock,
  FileText,
  Search,
  Download,
  XCircle,
  ArrowUpRight,
  Lock,
  CheckCircle2,
  AlertTriangle,
  Info,
  Briefcase,
  ShieldCheck,
  ShieldAlert,
} from 'lucide-react';

interface PositionsOrdersHistoryProps {
  mode: 'positions' | 'orders' | 'history';
  positions: Position[];
  manualExternalPositions?: ExternalManualPosition[];
  portfolioRiskSummary?: PortfolioRiskSummary | null;
  logs: LogEntry[];
  symbols: Record<string, SymbolMarket>;
  globalPaused?: boolean;
  authStatus?: 'CONNECTED' | 'REFRESHING' | 'EXPIRED' | 'DISCONNECTED';
  lastAuthError?: string | null;
  lastBrokerReconciliationAt?: string | null;
  onClosePosition: (id: string) => Promise<void>;
  onSelectInstrumentForChart: (epic: SymbolEpic) => void;
}

export const PositionsOrdersHistory: React.FC<PositionsOrdersHistoryProps> = ({
  mode,
  positions,
  manualExternalPositions = [],
  portfolioRiskSummary = null,
  logs,
  symbols,
  globalPaused = false,
  authStatus = 'CONNECTED',
  lastAuthError = null,
  lastBrokerReconciliationAt = null,
  onClosePosition,
  onSelectInstrumentForChart,
}) => {
  const { cardClass, insetClass, textPrimary, textSecondary, textMuted, borderClass } = useTheme();
  const [subTab, setSubTab] = useState<'ALL' | 'POSITIONS' | 'ORDERS' | 'EVENTS' | 'DIAGNOSTICS'>(
    mode === 'orders' ? 'ORDERS' : mode === 'history' ? 'EVENTS' : 'ALL'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [levelFilter, setLevelFilter] = useState<'ALL' | 'SUCCESS' | 'WARN' | 'ERROR' | 'INFO'>('ALL');
  const [symbolFilter, setSymbolFilter] = useState<string>('ALL');
  const [closingId, setClosingId] = useState<string | null>(null);

  useEffect(() => {
    if (mode === 'orders') setSubTab('ORDERS');
    else if (mode === 'history') setSubTab('EVENTS');
    else setSubTab('ALL');
  }, [mode]);

  const openPositions = positions.filter(
    p => p.orderStatus === 'FILLED' || p.lotType === 'EDGE_STOP' || p.lotType === 'MANUAL_POSITION'
  );
  const pendingOrders = positions.filter(
    p => p.orderStatus === 'WORKING' || p.lotType === 'PULLBACK_50' || p.lotType === 'MANUAL_LIMIT'
  );

  const handleClose = async (id: string) => {
    setClosingId(id);
    try {
      await onClosePosition(id);
    } finally {
      setClosingId(null);
    }
  };

  const handleDownloadCsv = () => {
    const headers = ['Timestamp', 'Lifecycle Stage', 'Level', 'Account', 'Symbol', 'Message'];
    const rows = logs.map(l => [
      `"${l.timestamp}"`,
      `"${classifyLogLifecycleStage(l.message, l.level).label}"`,
      `"${l.level}"`,
      `"${l.account}"`,
      `"${l.epic}"`,
      `"${l.message.replace(/"/g, '""')}"`,
    ]);
    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `capital_renko_trade_activity_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Requirement 5: Clearly distinguish verified broker lifecycle states without fabricating fills from generic ACCEPTED substrings
  function classifyLogLifecycleStage(msg: string, level: string, log?: LogEntry): { label: string; cls: string } {
    const u = msg.toUpperCase();
    if (log?.provenance === 'LEGACY_UNVERIFIED' || u.includes('[LEGACY_UNVERIFIED]')) {
      return { label: 'UNVERIFIED LEGACY LOG (ARCHIVED)', cls: 'bg-slate-500/20 text-slate-400 border-slate-500/40' };
    }
    if (log?.provenance === 'SIMULATED_LOCAL' || u.includes('[SIMULATED_LOCAL]')) {
      return { label: 'SIMULATED PREVIEW ONLY', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40' };
    }
    if (
      log?.lifecycleState === 'UNKNOWN_AWAITING_RECONCILIATION' ||
      log?.lifecycleState === 'UNKNOWN_RECONCILIATION_REQUIRED' ||
      u.includes('UNKNOWN_AWAITING_RECONCILIATION') ||
      u.includes('UNKNOWN_RECONCILIATION_REQUIRED') ||
      u.includes('MANUAL_REVIEW_REQUIRED')
    ) {
      return { label: 'RECONCILIATION REQUIRED', cls: 'bg-amber-500/25 text-amber-300 border-amber-500/50' };
    }
    if (u.includes('REJECTED') || level === 'ERROR') {
      return { label: 'ORDER REJECTED', cls: 'bg-rose-500/20 text-rose-400 border-rose-500/40' };
    }
    if (
      log?.lifecycleState === 'PARTIALLY_FILLED_CONFIRMED' ||
      u.includes('[PARTIALLY_FILLED_CONFIRMED]') ||
      u.includes('[LEG1_PARTIAL_FILL_RECONCILED]')
    ) {
      return { label: 'PARTIALLY FILLED (BROKER CONFIRMED)', cls: 'bg-teal-500/20 text-teal-300 border-teal-500/40' };
    }
    if (
      log?.lifecycleState === 'FILLED_CONFIRMED' ||
      u.includes('[BUY1_FILLED]') ||
      u.includes('[SELL1_FILLED]') ||
      u.includes('[TWO_LEG_ACTIVE]') ||
      u.includes('[MANUAL MARKET FILLED]') ||
      (u.includes('MARKET') && u.includes('ACCEPTED') && log?.provenance === 'LIVE_CAPITAL_API' && log?.brokerConfirmed === true)
    ) {
      return { label: 'ORDER FILLED (CONFIRMED)', cls: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40' };
    }
    if (
      log?.lifecycleState === 'WORKING_CONFIRMED' ||
      u.includes('[BUY1_PENDING]') ||
      u.includes('[SELL1_PENDING]') ||
      u.includes('[BUY2_PENDING]') ||
      u.includes('[SELL2_PENDING]') ||
      (u.includes('LIMIT') && u.includes('ACCEPTED') && log?.provenance === 'LIVE_CAPITAL_API')
    ) {
      return { label: 'WORKING ORDER CONFIRMED', cls: 'bg-cyan-500/20 text-cyan-400 border-cyan-500/40' };
    }
    if (u.includes('ROUTING') || u.includes('SUBMIT')) {
      return { label: 'ORDER SUBMITTED', cls: 'bg-blue-500/20 text-blue-400 border-blue-500/40' };
    }
    if (u.includes('QUALIFIED') || u.includes('SIGNAL')) {
      return { label: 'SIGNAL GENERATED', cls: 'bg-amber-500/20 text-amber-400 border-amber-500/40' };
    }
    if (
      log?.lifecycleState === 'CLOSED_CONFIRMED' ||
      u.includes('[WAVE_COMPLETED]') ||
      u.includes('[MANUAL POSITION CLOSED]') ||
      u.includes('POSITION CLOSED')
    ) {
      return { label: 'POSITION CLOSED', cls: 'bg-purple-500/20 text-purple-400 border-purple-500/40' };
    }
    return { label: 'SYSTEM EVENT', cls: 'bg-slate-500/20 text-slate-400 border-slate-500/30' };
  }

  const filteredLogs = logs.filter(l => {
    if (levelFilter !== 'ALL' && l.level !== levelFilter) return false;
    if (symbolFilter !== 'ALL' && l.epic !== symbolFilter) return false;
    if (
      searchQuery.trim() &&
      !l.message.toLowerCase().includes(searchQuery.toLowerCase()) &&
      !l.epic.toLowerCase().includes(searchQuery.toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {/* SECTION E: CONSOLIDATED TRADE ACTIVITY HEADER & SUB-NAVIGATION */}
      <div className={`rounded-2xl p-5 ${cardClass}`}>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className={`text-base sm:text-lg font-extrabold flex items-center gap-2 ${textPrimary}`}>
              <Briefcase className="w-5 h-5 text-emerald-500" />
              <span>Trade Activity — Executions, Pending Orders &amp; Audit Lifecycle</span>
            </h1>
            <p className={`text-xs mt-1 ${textMuted}`}>
              Authoritative view of confirmed Capital.com market fills, working 50% limit orders, and order lifecycle stages.
            </p>
          </div>

          <div className={`flex flex-wrap items-center gap-1.5 p-1 rounded-xl ${insetClass}`}>
            {[
              { id: 'ALL', label: `All Activity (${openPositions.length + pendingOrders.length + manualExternalPositions.length})` },
              { id: 'POSITIONS', label: `Open Positions (${openPositions.length + manualExternalPositions.length})` },
              { id: 'ORDERS', label: `Pending Orders (${pendingOrders.length})` },
              { id: 'DIAGNOSTICS', label: `Diagnostics (${Object.keys(symbols).length})` },
              { id: 'EVENTS', label: `Execution Log (${logs.length})` },
            ].map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id as any)}
                className={`px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition ${
                  subTab === tab.id
                    ? 'bg-emerald-500 text-slate-950 shadow-sm'
                    : `${textSecondary} hover:${textPrimary}`
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* PORTFOLIO RISK GUARDRAILS SUMMARY BANNER */}
      {portfolioRiskSummary && (
        <div className={`rounded-2xl p-4 space-y-3 ${cardClass}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className={`flex items-center gap-2 text-xs font-bold ${textPrimary}`}>
              {portfolioRiskSummary.unprotectedManualExposure ? (
                <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
              ) : (
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              )}
              <span>
                Portfolio Risk Limits ($15/$50 Wave · 3% Daily Halt · 4% Open Risk · 80% Margin Cap): ALL OFF · Broker Available Margin &amp; Dealing Rules: ACTIVE
              </span>
            </div>
            <span className={`text-[11px] font-mono tabular-nums ${textMuted}`}>
              UTC Day {portfolioRiskSummary.dayStartUtcDate} · Start Eq ${portfolioRiskSummary.adjustedDayStartEquity.toFixed(2)}
            </span>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 font-mono text-xs">
            <div className={`p-2.5 rounded-xl ${insetClass}`}>
              <div className={`text-[10px] ${textMuted}`}>Open Risk (Telemetry Only · Cap OFF)</div>
              <div className="font-bold tabular-nums mt-0.5 text-emerald-700 dark:text-emerald-400">
                ${portfolioRiskSummary.totalOpenRiskUsd.toFixed(2)} ({portfolioRiskSummary.totalOpenRiskPct}%)
              </div>
            </div>
            <div className={`p-2.5 rounded-xl ${insetClass}`}>
              <div className={`text-[10px] ${textMuted}`}>Margin Util (80% Cap OFF · Broker Avail Enforced)</div>
              <div className="font-bold tabular-nums mt-0.5 text-blue-700 dark:text-cyan-400">
                {portfolioRiskSummary.marginUtilizationPct}% (Avail: ${portfolioRiskSummary.effectiveAvailableMarginUsd.toFixed(2)})
              </div>
            </div>
            <div className={`p-2.5 rounded-xl ${insetClass}`}>
              <div className={`text-[10px] ${textMuted}`}>Daily UTC P&amp;L (Telemetry Only · Halt OFF)</div>
              <div className={`font-bold tabular-nums mt-0.5 ${portfolioRiskSummary.dailyPnlUsd >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-300'}`}>
                {portfolioRiskSummary.dailyPnlUsd >= 0 ? '+' : ''}${portfolioRiskSummary.dailyPnlUsd.toFixed(2)} (No Daily Lockout)
              </div>
            </div>
            <div className={`p-2.5 rounded-xl ${insetClass}`}>
              <div className={`text-[10px] ${textMuted}`}>Manual Exposure Guard</div>
              <div className={`font-bold mt-0.5 ${portfolioRiskSummary.unprotectedManualExposure ? 'text-rose-400' : 'text-emerald-400'}`}>
                {portfolioRiskSummary.unprotectedManualExposure
                  ? 'UNPROTECTED_MANUAL_EXPOSURE'
                  : 'PROTECTED / CLEAR'}
              </div>
            </div>
          </div>

          {portfolioRiskSummary.unprotectedManualExposure && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div>
                <strong>New Autonomous Entries Blocked (UNPROTECTED_MANUAL_EXPOSURE):</strong>{' '}
                {portfolioRiskSummary.unprotectedManualPositions.map(p => `${p.instrument} ${p.direction} ${p.size} (${p.reason})`).join('; ')}.{' '}
                Manual broker positions remain completely untouched.
              </div>
            </div>
          )}
        </div>
      )}

      {/* 1. OPEN MARKET POSITIONS TABLE (Lot 1 Filled Deals) */}
      {(subTab === 'ALL' || subTab === 'POSITIONS') && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className={`text-sm font-extrabold flex items-center gap-2 ${textPrimary}`}>
              <Activity className="w-4 h-4 text-emerald-500" />
              <span>Confirmed Open Positions (Lot 1 · ORDER FILLED)</span>
            </h2>
            <span className={`text-xs font-mono ${textMuted}`}>
              Synced live from Capital.com `GET /api/v1/positions`
            </span>
          </div>

          {openPositions.length === 0 ? (
            <div className={`rounded-2xl p-8 text-center space-y-2 ${cardClass}`}>
              <div className={`text-sm font-bold ${textPrimary}`}>No Open Market Positions</div>
              <p className={`text-xs max-w-md mx-auto ${textMuted}`}>
                Positions appear here only after Capital.com confirms an actual market fill.
              </p>
            </div>
          ) : (
            <div className={`rounded-2xl overflow-hidden ${cardClass}`}>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse font-mono text-xs">
                  <thead>
                    <tr className={`border-b ${borderClass} text-[10px] uppercase ${textMuted}`}>
                      <th className="py-3 px-4">Instrument / Origin</th>
                      <th className="py-3 px-4">Execution Status</th>
                      <th className="py-3 px-4 text-right">Filled Qty (% Margin)</th>
                      <th className="py-3 px-4 text-right">Confirmed Price</th>
                      <th className="py-3 px-4 text-right">Live Price</th>
                      <th className="py-3 px-4 text-right">Broker SL</th>
                      <th className="py-3 px-4 text-right">5-Brick TP</th>
                      <th className="py-3 px-4 text-right">Unrealized P&amp;L</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${borderClass}`}>
                    {openPositions.map(pos => {
                      const sym = symbols[pos.epic];
                      const livePx = sym?.cmp || pos.currentPrice;
                      const isUnverifiedOrigin =
                        pos.origin === 'UNKNOWN' ||
                        pos.ownershipCategory === 'UNVERIFIED_OWNERSHIP_RECONCILIATION_REQUIRED';
                      const originLabel = isUnverifiedOrigin
                        ? 'UNVERIFIED OWNERSHIP — RECONCILIATION REQUIRED'
                        : pos.ownershipCategory === 'CAPITAL_DIRECT_CHART' ||
                          pos.ownershipCategory === 'CAPITAL_DIRECT_MANUAL'
                        ? 'BROKER TERMINAL (CHART)'
                        : pos.origin === 'CHART' || pos.executionCategory === 'CHART' || pos.ownershipCategory === 'YOUTRA_CHART'
                        ? 'CHART TRADE'
                        : pos.origin === 'AUTO' || pos.executionCategory === 'AUTO'
                        ? 'AUTO STRATEGY'
                        : 'MANUAL STRATEGY';
                      const stopVerified = Boolean(pos.brokerStopVerified || (pos.brokerStopLevel && pos.brokerStopLevel > 0));
                      return (
                        <tr key={pos.id} className="hover:bg-emerald-500/5 transition-colors">
                          <td className="py-3 px-4 font-bold">
                            <div className="flex items-center gap-2">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-extrabold ${
                                  pos.direction === 'BUY'
                                    ? 'bg-emerald-500/20 text-emerald-500 border border-emerald-500/30'
                                    : 'bg-rose-500/20 text-rose-500 border border-rose-500/30'
                                }`}
                              >
                                {pos.direction}
                              </span>
                              <button
                                type="button"
                                onClick={() => onSelectInstrumentForChart(pos.epic)}
                                className={`hover:underline flex items-center gap-1 ${textPrimary}`}
                              >
                                <span>{pos.epic}</span>
                                <ArrowUpRight className="w-3 h-3 opacity-60" />
                              </button>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${
                                  isUnverifiedOrigin
                                    ? 'bg-rose-500/20 text-rose-300 border-rose-500/45'
                                    : originLabel === 'AUTO STRATEGY'
                                    ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35'
                                    : originLabel === 'MANUAL STRATEGY'
                                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                                    : 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                                }`}
                              >
                                {originLabel}
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-emerald-500/20 text-emerald-400 border border-emerald-500/40">
                              {pos.lifecycleState === 'PARTIALLY_FILLED_CONFIRMED'
                                ? 'PARTIALLY FILLED (CONFIRMED)'
                                : 'ORDER FILLED'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right text-cyan-500 font-bold tabular-nums">
                            {pos.size} Lots ({pos.marginPct ?? 1}%)
                          </td>
                          <td className={`py-3 px-4 text-right font-bold tabular-nums ${textPrimary}`}>
                            ${pos.entryPrice.toLocaleString()}
                          </td>
                          <td className="py-3 px-4 text-right text-amber-500 font-bold tabular-nums">
                            ${livePx.toLocaleString()}
                          </td>
                          <td className="py-3 px-4 text-right font-bold tabular-nums">
                            {pos.sl > 0 ? (
                              <span className={stopVerified ? 'text-rose-400' : 'text-amber-300'}>
                                ${pos.sl.toLocaleString()} {stopVerified ? '(Broker)' : ''}
                              </span>
                            ) : (
                              <span className="text-rose-400">NONE</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right text-emerald-500 font-bold tabular-nums">
                            {pos.tp ? `$${pos.tp.toLocaleString()}` : '—'}
                          </td>
                          <td
                            className={`py-3 px-4 text-right font-extrabold tabular-nums ${
                              pos.unrealizedPnl >= 0 ? 'text-emerald-500' : 'text-rose-500'
                            }`}
                          >
                            {pos.unrealizedPnl >= 0
                              ? `+$${pos.unrealizedPnl.toFixed(2)}`
                              : `-$${Math.abs(pos.unrealizedPnl).toFixed(2)}`}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              disabled={closingId === pos.id}
                              onClick={() => handleClose(pos.id)}
                              className="px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-400 border border-rose-500/30 text-[11px] font-bold transition disabled:opacity-50"
                            >
                              {closingId === pos.id ? 'Closing...' : 'Close Deal'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* EXTERNAL MANUAL POSITIONS (NON-BOT INSTRUMENTS e.g. US30 — STRICTLY UNTOUCHED) */}
          {manualExternalPositions.length > 0 && (
            <div className="space-y-2 pt-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className={`text-xs font-extrabold flex items-center gap-2 ${textPrimary}`}>
                  <Lock className="w-3.5 h-3.5 text-amber-400" />
                  <span>External Manual Broker Positions (Non-Bot Instruments · Protected &amp; Untouched)</span>
                </h3>
                <span className={`text-[11px] font-mono ${textMuted}`}>
                  Counted in portfolio risk &amp; exposure · Never modified or closed by bot
                </span>
              </div>
              <div className={`rounded-2xl overflow-hidden ${cardClass}`}>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse font-mono text-xs">
                    <thead>
                      <tr className={`border-b ${borderClass} text-[10px] uppercase ${textMuted}`}>
                        <th className="py-2.5 px-4">Instrument</th>
                        <th className="py-2.5 px-4">Ownership</th>
                        <th className="py-2.5 px-4 text-right">Size</th>
                        <th className="py-2.5 px-4 text-right">Entry</th>
                        <th className="py-2.5 px-4 text-right">Live Price</th>
                        <th className="py-2.5 px-4 text-right">Broker SL</th>
                        <th className="py-2.5 px-4 text-right">Est. Margin</th>
                        <th className="py-2.5 px-4 text-right">Unrealized P&amp;L</th>
                      </tr>
                    </thead>
                    <tbody className={`divide-y ${borderClass}`}>
                      {manualExternalPositions.map(ext => (
                        <tr key={ext.id} className="hover:bg-amber-500/5">
                          <td className="py-2.5 px-4 font-bold">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-extrabold mr-2 ${
                                ext.direction === 'BUY'
                                  ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                                  : 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                              }`}
                            >
                              {ext.direction}
                            </span>
                            <span className={textPrimary}>{ext.brokerEpic}</span>
                          </td>
                          <td className="py-2.5 px-4">
                            <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-amber-500/15 text-amber-300 border border-amber-500/35">
                              CHART / EXTERNAL · UNTOUCHED
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right tabular-nums text-cyan-400 font-bold">
                            {ext.size}
                          </td>
                          <td className={`py-2.5 px-4 text-right tabular-nums ${textPrimary}`}>
                            ${ext.entryPrice.toLocaleString()}
                          </td>
                          <td className="py-2.5 px-4 text-right tabular-nums text-amber-400">
                            ${ext.currentPrice.toLocaleString()}
                          </td>
                          <td className="py-2.5 px-4 text-right tabular-nums">
                            {ext.sl > 0 ? (
                              <span className="text-emerald-400">${ext.sl.toLocaleString()}</span>
                            ) : (
                              <span className="text-rose-400 font-bold">NONE (UNPROTECTED)</span>
                            )}
                          </td>
                          <td className={`py-2.5 px-4 text-right tabular-nums ${textSecondary}`}>
                            ${ext.estimatedMarginUsd.toFixed(2)} ({ext.marginFactorPct}%)
                          </td>
                          <td
                            className={`py-2.5 px-4 text-right font-extrabold tabular-nums ${
                              ext.unrealizedPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {ext.unrealizedPnl >= 0
                              ? `+$${ext.unrealizedPnl.toFixed(2)}`
                              : `-$${Math.abs(ext.unrealizedPnl).toFixed(2)}`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 2. PENDING WORKING ORDERS TABLE (Lot 2 · 50% Pullback Limits) */}
      {(subTab === 'ALL' || subTab === 'ORDERS') && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className={`text-sm font-extrabold flex items-center gap-2 ${textPrimary}`}>
              <Clock className="w-4 h-4 text-cyan-500" />
              <span>Pending Working Orders (Lot 2 · ORDER ACCEPTED)</span>
            </h2>
            <span className={`text-xs font-mono ${textMuted}`}>
              Synced live from Capital.com `GET /api/v1/workingorders`
            </span>
          </div>

          {pendingOrders.length === 0 ? (
            <div className={`rounded-2xl p-8 text-center space-y-2 ${cardClass}`}>
              <div className={`text-sm font-bold ${textPrimary}`}>No Pending Working Limit Orders</div>
              <p className={`text-xs max-w-md mx-auto ${textMuted}`}>
                Working limit orders appear here when accepted by Capital.com and awaiting a 50% brick pullback fill.
              </p>
            </div>
          ) : (
            <div className={`rounded-2xl overflow-hidden ${cardClass}`}>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse font-mono text-xs">
                  <thead>
                    <tr className={`border-b ${borderClass} text-[10px] uppercase ${textMuted}`}>
                      <th className="py-3 px-4">Instrument</th>
                      <th className="py-3 px-4">Order Status</th>
                      <th className="py-3 px-4 text-right">Order Qty (% Margin)</th>
                      <th className="py-3 px-4 text-right">50% Limit Price</th>
                      <th className="py-3 px-4 text-right">Live Price</th>
                      <th className="py-3 px-4 text-right">Distance</th>
                      <th className="py-3 px-4 text-right">Attached SL</th>
                      <th className="py-3 px-4 text-right">Attached TP</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y ${borderClass}`}>
                    {pendingOrders.map(ord => {
                      const sym = symbols[ord.epic];
                      const livePx = sym?.cmp || ord.currentPrice;
                      const dist = Math.abs(ord.entryPrice - livePx);
                      const ordOriginLabel =
                        ord.ownershipCategory === 'CAPITAL_DIRECT_CHART' ||
                        ord.ownershipCategory === 'CAPITAL_DIRECT_MANUAL'
                          ? 'BROKER TERMINAL (CHART)'
                          : ord.origin === 'CHART' || ord.executionCategory === 'CHART' || ord.ownershipCategory === 'YOUTRA_CHART'
                          ? 'CHART TRADE'
                          : ord.origin === 'AUTO' || ord.executionCategory === 'AUTO'
                          ? 'AUTO STRATEGY'
                          : 'MANUAL STRATEGY';
                      return (
                        <tr key={ord.id} className="hover:bg-cyan-500/5 transition-colors">
                          <td className="py-3 px-4 font-bold">
                            <div className="flex items-center gap-2">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-extrabold ${
                                  ord.direction === 'BUY'
                                    ? 'bg-emerald-500/20 text-emerald-500 border border-emerald-500/30'
                                    : 'bg-rose-500/20 text-rose-500 border border-rose-500/30'
                                }`}
                              >
                                {ord.direction} LIMIT
                              </span>
                              <button
                                type="button"
                                onClick={() => onSelectInstrumentForChart(ord.epic)}
                                className={`hover:underline flex items-center gap-1 ${textPrimary}`}
                              >
                                <span>{ord.epic}</span>
                                <ArrowUpRight className="w-3 h-3 opacity-60" />
                              </button>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${
                                  ordOriginLabel === 'AUTO STRATEGY'
                                    ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35'
                                    : ordOriginLabel === 'MANUAL STRATEGY'
                                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                                    : 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                                }`}
                              >
                                {ordOriginLabel}
                              </span>
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-extrabold bg-cyan-500/20 text-cyan-400 border border-cyan-500/40">
                              <Lock className="w-3 h-3" /> ORDER ACCEPTED
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right text-cyan-500 font-bold tabular-nums">
                            {ord.size} Lots ({ord.marginPct ?? 1}%)
                          </td>
                          <td className={`py-3 px-4 text-right font-extrabold tabular-nums ${textPrimary}`}>
                            ${ord.entryPrice.toLocaleString()}
                          </td>
                          <td className="py-3 px-4 text-right text-amber-500 font-bold tabular-nums">
                            ${livePx.toLocaleString()}
                          </td>
                          <td className={`py-3 px-4 text-right tabular-nums ${textSecondary}`}>
                            ${dist.toFixed(sym?.tick && sym.tick < 0.1 ? 2 : 1)} pts
                          </td>
                          <td className="py-3 px-4 text-right text-rose-500 font-bold tabular-nums">
                            ${ord.sl.toLocaleString()}
                          </td>
                          <td className="py-3 px-4 text-right text-emerald-500 font-bold tabular-nums">
                            {ord.tp ? `$${ord.tp.toLocaleString()}` : '—'}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              disabled={closingId === ord.id}
                              onClick={() => handleClose(ord.id)}
                              className="px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-400 border border-rose-500/30 text-[11px] font-bold transition disabled:opacity-50"
                            >
                              {closingId === ord.id ? 'Cancelling...' : 'Cancel Order'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. EXECUTION LIFECYCLE & AUDIT TRAIL */}
      {(subTab === 'ALL' || subTab === 'EVENTS') && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className={`text-sm font-extrabold flex items-center gap-2 ${textPrimary}`}>
              <FileText className="w-4 h-4 text-emerald-500" />
              <span>Execution Lifecycle &amp; Closed Trade Events</span>
            </h2>

            <div className="flex flex-wrap items-center gap-2">
              <div className={`flex items-center gap-2 px-3 py-1.5 rounded-xl ${insetClass}`}>
                <Search className="w-3.5 h-3.5 opacity-60" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Search deal ID, symbol, stage..."
                  className="bg-transparent text-xs font-mono focus:outline-none w-40 sm:w-52"
                />
              </div>

              <select
                value={symbolFilter}
                onChange={e => setSymbolFilter(e.target.value)}
                className={`px-3 py-1.5 rounded-xl text-xs font-mono font-bold focus:outline-none ${insetClass}`}
              >
                <option value="ALL">All Instruments</option>
                <option value="XAUUSD">GOLD (XAUUSD)</option>
                <option value="US100">US100</option>
                <option value="USOIL">OIL_CRUDE (USOIL)</option>
                <option value="BTCUSD">BTCUSD</option>
                <option value="ETHUSD">ETHUSD</option>
              </select>

              <button
                type="button"
                onClick={handleDownloadCsv}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 transition shadow-sm"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
            </div>
          </div>

          <div className={`rounded-2xl p-4 sm:p-5 space-y-2.5 ${cardClass}`}>
            <div className={`flex flex-wrap items-center gap-1.5 pb-2 border-b ${borderClass}`}>
              {(['ALL', 'SUCCESS', 'WARN', 'ERROR', 'INFO'] as const).map(lvl => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setLevelFilter(lvl)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold transition ${
                    levelFilter === lvl
                      ? 'bg-emerald-500 text-slate-950'
                      : `${insetClass} opacity-80 hover:opacity-100`
                  }`}
                >
                  {lvl}
                </button>
              ))}
              <span className={`ml-auto text-xs font-mono ${textMuted}`}>
                Showing {filteredLogs.length} of {logs.length} events
              </span>
            </div>

            {filteredLogs.length === 0 ? (
              <div className={`p-8 text-center text-xs font-mono ${textMuted}`}>
                No execution events match the selected filter criteria.
              </div>
            ) : (
              <div className="max-h-96 overflow-y-auto space-y-2 pr-1">
                {filteredLogs.map(log => {
                  const stage = classifyLogLifecycleStage(log.message, log.level, log);
                  return (
                    <div
                      key={log.id}
                      className={`p-3 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 font-mono text-xs ${insetClass}`}
                    >
                      <div className="flex items-start sm:items-center gap-2.5">
                        {log.level === 'SUCCESS' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5 sm:mt-0" />
                        ) : log.level === 'WARN' ? (
                          <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5 sm:mt-0" />
                        ) : log.level === 'ERROR' ? (
                          <XCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5 sm:mt-0" />
                        ) : (
                          <Info className="w-4 h-4 text-cyan-500 shrink-0 mt-0.5 sm:mt-0" />
                        )}
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-extrabold border ${stage.cls}`}>
                            {stage.label}
                          </span>
                          <span
                            className={
                              log.level === 'SUCCESS'
                                ? 'text-emerald-500 font-semibold'
                                : log.level === 'WARN'
                                ? 'text-amber-500 font-semibold'
                                : log.level === 'ERROR'
                                ? 'text-rose-500 font-semibold'
                                : textPrimary
                            }
                          >
                            {log.message}
                          </span>
                        </div>
                      </div>
                      <div className={`flex items-center gap-2 text-[11px] shrink-0 ${textMuted}`}>
                        <span>{log.account}</span>
                        <span>·</span>
                        <span className="font-bold text-cyan-500">{log.epic}</span>
                        <span>·</span>
                        <span className="tabular-nums">{log.timestamp}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. PER-INSTRUMENT EXECUTION DIAGNOSTICS */}
      {(subTab === 'ALL' || subTab === 'DIAGNOSTICS') && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className={`text-sm font-extrabold flex items-center gap-2 ${textPrimary}`}>
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              <span>Per-Instrument Execution Diagnostics</span>
            </h2>
            <div className={`flex items-center gap-3 text-xs font-mono ${textMuted}`}>
              <span>
                Global Engine: <strong className={globalPaused ? 'text-amber-400' : 'text-emerald-400'}>{globalPaused ? 'PAUSED' : 'ACTIVE'}</strong>
              </span>
              <span>
                Auth: <strong className={authStatus === 'CONNECTED' ? 'text-emerald-400' : 'text-rose-400'}>{authStatus}</strong>
                {lastAuthError ? ` (${lastAuthError})` : ''}
              </span>
              {lastBrokerReconciliationAt && (
                <span>Reconciled: {new Date(lastBrokerReconciliationAt).toLocaleTimeString()}</span>
              )}
            </div>
          </div>

          <div className={`rounded-2xl overflow-hidden ${cardClass}`}>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse font-mono text-[11px]">
                <thead>
                  <tr className={`border-b ${borderClass} text-[10px] uppercase ${textMuted}`}>
                    <th className="py-2.5 px-3">Instrument / Mode</th>
                    <th className="py-2.5 px-3">Last Brick</th>
                    <th className="py-2.5 px-3">Qual / Wave</th>
                    <th className="py-2.5 px-3">Proposed Entry vs Bid/Ask</th>
                    <th className="py-2.5 px-3">Validation</th>
                    <th className="py-2.5 px-3 text-right">Qty / 2-Leg Margin</th>
                    <th className="py-2.5 px-3">Last Rejection / Blocking Condition</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${borderClass}`}>
                  {Object.keys(symbols)
                    .sort((a, b) => {
                      const order = ['XAUUSD', 'US100', 'USOIL', 'BTCUSD', 'ETHUSD'];
                      const ia = order.indexOf(a);
                      const ib = order.indexOf(b);
                      if (ia !== -1 && ib !== -1) return ia - ib;
                      if (ia !== -1) return -1;
                      if (ib !== -1) return 1;
                      return a.localeCompare(b);
                    })
                    .map(ep => {
                      const sym = symbols[ep];
                      const d = sym?.diagnostics;
                      if (!sym || !d) return null;
                    return (
                      <tr key={ep} className="hover:bg-gray-50 dark:hover:bg-slate-800/30 align-top">
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onSelectInstrumentForChart(ep)}
                              className={`font-extrabold hover:underline ${textPrimary}`}
                            >
                              {ep}
                            </button>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${
                                d.mode === 'AUTO'
                                  ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-500/35'
                                  : 'bg-gray-100 dark:bg-slate-700/40 text-gray-700 dark:text-slate-300 border-gray-300 dark:border-slate-600'
                              }`}
                            >
                              {d.mode}
                            </span>
                          </div>
                          <div className={`text-[10px] mt-0.5 ${textMuted}`}>
                            {d.effectiveLeverage}x ({d.marginFactorPct}%)
                          </div>
                        </td>
                        <td className="py-3 px-3 tabular-nums">
                          <div className={textPrimary}>${d.lastConfirmedBrickClose.toLocaleString()}</div>
                          <div className={`text-[10px] ${textMuted}`}>
                            {d.lastConfirmedBrickTime || '—'} · G{d.greenRun}/R{d.redRun}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <div
                            className={`font-bold ${
                              d.qualificationStatus === 'QUALIFIED_LONG'
                                ? 'text-emerald-400'
                                : d.qualificationStatus === 'QUALIFIED_SHORT'
                                ? 'text-rose-400'
                                : textSecondary
                            }`}
                          >
                            {d.qualificationStatus}
                          </div>
                          <div className={`text-[10px] ${textMuted}`}>{d.waveState}</div>
                        </td>
                        <td className="py-3 px-3 tabular-nums">
                          <div className="text-cyan-400 font-bold">
                            {d.proposedEntryPrice > 0 ? `$${d.proposedEntryPrice.toLocaleString()}` : '—'}
                          </div>
                          <div className={`text-[10px] ${textMuted}`}>
                            {d.bid}/{d.ask} ·{' '}
                            <span className={d.quoteFresh ? 'text-emerald-400' : 'text-rose-400'}>
                              {d.quoteFresh ? 'Fresh' : 'Stale'}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${
                              d.orderValidationResult === 'VALID'
                                ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35'
                                : d.orderValidationResult === 'INVALID'
                                ? 'bg-rose-500/15 text-rose-400 border-rose-500/35'
                                : 'bg-slate-800 text-slate-400 border-slate-700'
                            }`}
                          >
                            {d.orderValidationResult}
                          </span>
                          {d.orderValidationReason && (
                            <div className="text-[10px] text-rose-300 mt-1 max-w-[180px]">{d.orderValidationReason}</div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums">
                          <div className={textPrimary}>
                            {d.proposedQtyLeg1} + {d.proposedQtyLeg2} Lots
                          </div>
                          <div className={`text-[10px] ${d.totalRequiredMargin > d.availableMargin ? 'text-rose-400' : textMuted}`}>
                            Req ${d.totalRequiredMargin.toFixed(2)} / Avail ${d.availableMargin.toFixed(2)}
                          </div>
                          {typeof d.plannedRiskUsd === 'number' && (
                            <div className={`text-[10px] ${d.brokerStopValid === false ? 'text-rose-400' : 'text-cyan-400'}`}>
                              Risk ${d.plannedRiskUsd.toFixed(2)} · Stop {d.proposedStopPrice ? `$${d.proposedStopPrice}` : '—'}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 max-w-[260px]">
                          <div
                            className={`font-semibold ${
                              d.rejectionCategory !== 'NONE'
                                ? 'text-rose-300'
                                : d.globalPaused
                                ? 'text-amber-300'
                                : textPrimary
                            }`}
                          >
                            {d.blockingCondition}
                          </div>
                          {d.lastBrokerOrderResult && (
                            <div className={`text-[10px] mt-0.5 ${textMuted}`}>
                              Last Broker: {d.lastBrokerOrderResult}
                              {d.rejectionCategory !== 'NONE' ? ` [${d.rejectionCategory}]` : ''}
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
        </div>
      )}
    </div>
  );
};
