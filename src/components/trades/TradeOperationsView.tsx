import React, { useState, useMemo } from 'react';
import {
  RefreshCw,
  AlertTriangle,
  ChevronDown,
  Check,
} from 'lucide-react';
import {
  Position,
  ExternalManualPosition,
  ClosedTradeRecord,
  LogEntry,
  PortfolioAccount,
  SymbolMarket,
  SupportedBrokerType,
} from '../../types/trading';
import {
  ALL_BROKERS,
  getBrokerCurrencySymbol,
  getBrokerDisplayLabel,
  getBrokerShortLabel,
  getSymbolBroker,
  resolvePortfolioBroker,
} from '../../utils/brokerScope';
import { formatDubaiDateTime, formatDubaiAuditDateTime } from '../../utils/dubaiTime';

interface TradeOperationsViewProps {
  positions: Position[];
  manualExternalPositions?: ExternalManualPosition[];
  closedTradesHistory?: ClosedTradeRecord[];
  logs?: LogEntry[];
  portfolios: PortfolioAccount[];
  symbols: Record<string, SymbolMarket>;
  activeBroker: SupportedBrokerType;
  onChangeActiveBroker: (b: SupportedBrokerType) => void;
  onClosePosition: (id: string, portfolioId?: string) => Promise<void>;
  onCloseAllPositions?: (brokerScope?: SupportedBrokerType) => Promise<void>;
  onRefresh: () => Promise<void>;
}

type OperationTab = 'positions' | 'orders' | 'history' | 'audit';

export const TradeOperationsView: React.FC<TradeOperationsViewProps> = ({
  positions,
  manualExternalPositions = [],
  closedTradesHistory = [],
  logs = [],
  symbols,
  activeBroker,
  onChangeActiveBroker,
  onClosePosition,
  onCloseAllPositions,
  onRefresh,
}) => {
  const [activeTab, setActiveTab] = useState<OperationTab>('positions');
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [brokerMenuOpen, setBrokerMenuOpen] = useState<boolean>(false);
  const [showCloseAllConfirm, setShowCloseAllConfirm] = useState<boolean>(false);
  const [closingAll, setClosingAll] = useState<boolean>(false);

  const currencySym = getBrokerCurrencySymbol(activeBroker);

  const brokerPositions = useMemo(
    () =>
      positions.filter(p => {
        if (p.brokerType && resolvePortfolioBroker(p.brokerType) !== activeBroker) return false;
        const sym = symbols[p.epic];
        return sym ? getSymbolBroker(sym) === activeBroker : true;
      }),
    [positions, symbols, activeBroker]
  );

  const brokerExternalPositions = useMemo(
    () =>
      manualExternalPositions.filter(
        p => !p.brokerType || resolvePortfolioBroker(p.brokerType) === activeBroker
      ),
    [manualExternalPositions, activeBroker]
  );

  const filledPositions = useMemo(
    () => brokerPositions.filter(p => p.orderStatus === 'FILLED' || !p.orderStatus),
    [brokerPositions]
  );

  const externalFilled = useMemo(
    () => brokerExternalPositions.filter(p => p.orderStatus === 'FILLED' || !p.orderStatus),
    [brokerExternalPositions]
  );

  const workingOrders = useMemo(
    () => brokerPositions.filter(p => p.orderStatus === 'WORKING'),
    [brokerPositions]
  );

  const brokerHistory = useMemo(
    () =>
      closedTradesHistory.filter(h => {
        const sym = symbols[h.epic];
        return sym ? getSymbolBroker(sym) === activeBroker : true;
      }),
    [closedTradesHistory, symbols, activeBroker]
  );

  const totalLots =
    filledPositions.reduce((acc, p) => acc + (p.size || 0), 0) +
    externalFilled.reduce((acc, p) => acc + (p.size || 0), 0);
  const totalUnrealizedPnl =
    filledPositions.reduce((acc, p) => acc + (p.unrealizedPnl || 0), 0) +
    externalFilled.reduce((acc, p) => acc + (p.unrealizedPnl || 0), 0);

  const totalOpenCount = filledPositions.length + externalFilled.length;

  const handleRefreshClick = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setTimeout(() => setRefreshing(false), 400);
    }
  };

  const handleConfirmCloseAll = async () => {
    if (!onCloseAllPositions || closingAll) return;
    setClosingAll(true);
    try {
      await onCloseAllPositions(activeBroker);
      setShowCloseAllConfirm(false);
    } finally {
      setClosingAll(false);
    }
  };

  return (
    <div className="flex-1 min-w-0 flex flex-col space-y-4 max-w-7xl w-full mx-auto pb-8">
      {/* 1. Header Kicker & Title */}
      <div className="shrink-0 pt-1">
        <div className="text-[10.5px] font-bold tracking-[0.14em] uppercase text-indigo-600 dark:text-[#818CF8] flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-pulse" />
          PORTFOLIO WORKSPACE
        </div>
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Trade operations
          </h1>
          <p className="text-xs text-slate-500 dark:text-[#8B93B2]">
            Review open positions, working orders, history and audit.
          </p>
        </div>
      </div>

      {/* 2. Main Trade Operations Card */}
      <div className="rounded-2xl bg-white dark:bg-[#131726] border border-slate-200/90 dark:border-[#242B42] p-4 sm:p-5 shadow-xs space-y-4">
        {/* Card Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-[#20273F]">
          <div className="flex items-center gap-2">
            <span className="text-sm font-extrabold text-slate-900 dark:text-white">
              Trade operations
            </span>
            <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-[#818CF8]">
              {totalOpenCount}
            </span>
          </div>

          <button
            type="button"
            onClick={handleRefreshClick}
            disabled={refreshing}
            className="text-xs font-semibold text-slate-500 dark:text-[#8B93B2] hover:text-slate-900 dark:hover:text-white flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {/* Subtabs: Positions | Working Orders | History | Audit */}
        <div className="flex items-center gap-3 border-b border-slate-100 dark:border-[#1E253B] pb-2 text-xs overflow-x-auto no-scrollbar whitespace-nowrap">
          <button
            type="button"
            onClick={() => setActiveTab('positions')}
            className={`pb-1 px-1 font-bold transition cursor-pointer border-b-2 shrink-0 ${
              activeTab === 'positions'
                ? 'border-indigo-600 text-indigo-600 dark:border-[#818CF8] dark:text-white'
                : 'border-transparent text-slate-500 dark:text-[#8B93B2] hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Positions ({totalOpenCount})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className={`pb-1 px-1 font-bold transition cursor-pointer border-b-2 shrink-0 ${
              activeTab === 'orders'
                ? 'border-indigo-600 text-indigo-600 dark:border-[#818CF8] dark:text-white'
                : 'border-transparent text-slate-500 dark:text-[#8B93B2] hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Working Orders ({workingOrders.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`pb-1 px-1 font-bold transition cursor-pointer border-b-2 shrink-0 ${
              activeTab === 'history'
                ? 'border-indigo-600 text-indigo-600 dark:border-[#818CF8] dark:text-white'
                : 'border-transparent text-slate-500 dark:text-[#8B93B2] hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            History ({brokerHistory.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('audit')}
            className={`pb-1 px-1 font-bold transition cursor-pointer border-b-2 shrink-0 ${
              activeTab === 'audit'
                ? 'border-indigo-600 text-indigo-600 dark:border-[#818CF8] dark:text-white'
                : 'border-transparent text-slate-500 dark:text-[#8B93B2] hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Audit
          </button>
        </div>

        {/* Filter bar: Broker selector + Close all */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-slate-500 dark:text-[#8B93B2]">Broker:</span>
            <div className="relative">
              <button
                type="button"
                onClick={() => setBrokerMenuOpen(prev => !prev)}
                className="h-7 px-2.5 rounded-lg bg-slate-100 dark:bg-[#1C2237] border border-slate-200 dark:border-[#2C3452] font-semibold text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white flex items-center gap-1.5 cursor-pointer"
              >
                <span>{getBrokerDisplayLabel(activeBroker)}</span>
                <ChevronDown className="w-3.5 h-3.5 opacity-70" />
              </button>
              {brokerMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-20"
                    onClick={() => setBrokerMenuOpen(false)}
                  />
                  <div className="absolute left-0 top-8 z-30 w-36 rounded-xl bg-white dark:bg-[#181E32] border border-slate-200 dark:border-[#2C3452] shadow-xl py-1 text-xs">
                    {ALL_BROKERS.map(b => (
                      <button
                        key={b}
                        type="button"
                        onClick={() => {
                          onChangeActiveBroker(b);
                          setBrokerMenuOpen(false);
                        }}
                        className={`w-full px-3 py-1.5 text-left font-semibold flex items-center justify-between hover:bg-indigo-50 dark:hover:bg-[#232946] cursor-pointer ${
                          activeBroker === b
                            ? 'text-indigo-600 dark:text-[#818CF8]'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <span>{getBrokerShortLabel(b)}</span>
                        {activeBroker === b && <Check className="w-3.5 h-3.5" />}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {totalOpenCount > 0 && onCloseAllPositions && (
              <button
                type="button"
                onClick={() => setShowCloseAllConfirm(true)}
                className="h-7 px-3 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-[#F43F5E] border border-rose-500/30 font-bold transition cursor-pointer"
              >
                Close all ({totalOpenCount})
              </button>
            )}
          </div>
        </div>

        {/* Summary Bar */}
        <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200/80 dark:border-[#1E253B] text-xs">
          <span className="text-slate-600 dark:text-[#8B93B2]">
            Total size{' '}
            <strong className="font-mono text-slate-900 dark:text-white">{totalLots.toFixed(2)} lots</strong>
          </span>
          <span className="text-slate-600 dark:text-[#8B93B2]">
            Unrealized P&L{' '}
            <strong
              className={`font-mono ${
                totalUnrealizedPnl >= 0 ? 'text-emerald-600 dark:text-[#34D399]' : 'text-rose-600 dark:text-[#F43F5E]'
              }`}
            >
              {totalUnrealizedPnl >= 0 ? '+' : '-'}
              {currencySym}
              {Math.abs(totalUnrealizedPnl).toFixed(2)}
            </strong>
          </span>
        </div>

        {/* Tab 1: Positions List */}
        {activeTab === 'positions' && (
          <div className="space-y-2">
            {totalOpenCount === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-[#6B7494] rounded-xl bg-slate-50 dark:bg-[#0D101B]">
                No active filled positions on {getBrokerDisplayLabel(activeBroker)}.
              </div>
            ) : (
              <>
                {filledPositions.map(pos => {
                  const isProfit = (pos.unrealizedPnl || 0) >= 0;
                  return (
                    <div
                      key={pos.id}
                      className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200/80 dark:border-[#1E253B] flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-extrabold text-sm text-slate-900 dark:text-white font-mono">
                            {pos.epic}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              pos.direction === 'BUY'
                                ? 'bg-emerald-500/20 text-emerald-600 dark:text-[#34D399]'
                                : 'bg-rose-500/20 text-rose-600 dark:text-[#F43F5E]'
                            }`}
                          >
                            {pos.direction}
                          </span>
                          <span className="font-mono text-slate-500 dark:text-[#8B93B2]">
                            {pos.size} lots
                          </span>
                          {pos.origin && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-600 dark:text-[#818CF8] text-[10px] font-bold">
                              {pos.origin}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-[#7A83A2]">
                          Entry{' '}
                          <strong className="font-mono text-slate-700 dark:text-slate-300">
                            {pos.entryPrice}
                          </strong>{' '}
                          · Current{' '}
                          <strong className="font-mono text-slate-700 dark:text-slate-300">
                            {pos.currentPrice}
                          </strong>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 sm:gap-4 ml-auto">
                        <div className="text-right">
                          <div
                            className={`font-mono font-extrabold text-sm ${
                              isProfit ? 'text-emerald-600 dark:text-[#34D399]' : 'text-rose-600 dark:text-[#F43F5E]'
                            }`}
                          >
                            {isProfit ? '+' : '-'}
                            {currencySym}
                            {pos.unrealizedPnl != null ? Math.abs(pos.unrealizedPnl).toFixed(2) : '0.00'}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                            {pos.sl ? `SL: ${pos.sl}` : 'No broker SL'} {pos.tp ? `· TP: ${pos.tp}` : ''}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => onClosePosition(pos.id, pos.portfolioId)}
                          className="h-8 px-3 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-[#F43F5E] font-bold text-xs border border-rose-500/30 cursor-pointer transition"
                        >
                          Close
                        </button>
                      </div>
                    </div>
                  );
                })}

                {externalFilled.map(ext => {
                  const isProfit = (ext.unrealizedPnl || 0) >= 0;
                  return (
                    <div
                      key={ext.id}
                      className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-amber-300/60 dark:border-amber-500/30 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-extrabold text-sm text-slate-900 dark:text-white font-mono">
                            {ext.instrumentName || ext.brokerEpic}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              ext.direction === 'BUY'
                                ? 'bg-emerald-500/20 text-emerald-600 dark:text-[#34D399]'
                                : 'bg-rose-500/20 text-rose-600 dark:text-[#F43F5E]'
                            }`}
                          >
                            {ext.direction}
                          </span>
                          <span className="font-mono text-slate-500 dark:text-[#8B93B2]">
                            {ext.size} lots
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-300 text-[10px] font-bold">
                            Direct Broker
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-[#7A83A2]">
                          Entry{' '}
                          <strong className="font-mono text-slate-700 dark:text-slate-300">
                            {ext.entryPrice}
                          </strong>{' '}
                          · Current{' '}
                          <strong className="font-mono text-slate-700 dark:text-slate-300">
                            {ext.currentPrice}
                          </strong>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 sm:gap-4 ml-auto">
                        <div className="text-right">
                          <div
                            className={`font-mono font-extrabold text-sm ${
                              isProfit ? 'text-emerald-600 dark:text-[#34D399]' : 'text-rose-600 dark:text-[#F43F5E]'
                            }`}
                          >
                            {isProfit ? '+' : '-'}
                            {currencySym}
                            {ext.unrealizedPnl != null ? Math.abs(ext.unrealizedPnl).toFixed(2) : '0.00'}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                            {ext.sl ? `SL: ${ext.sl}` : 'No broker SL'} {ext.tp ? `· TP: ${ext.tp}` : ''}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => onClosePosition(ext.dealId || ext.id, ext.portfolioId)}
                          className="h-8 px-3 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-[#F43F5E] font-bold text-xs border border-rose-500/30 cursor-pointer transition"
                        >
                          Close
                        </button>
                      </div>
                    </div>
                  );
                })}
              </>
            )}
          </div>
        )}

        {/* Tab 2: Working Orders */}
        {activeTab === 'orders' && (
          <div className="space-y-2">
            {workingOrders.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-[#6B7494] rounded-xl bg-slate-50 dark:bg-[#0D101B]">
                No pending or working limit orders on {getBrokerDisplayLabel(activeBroker)}.
              </div>
            ) : (
              workingOrders.map(ord => (
                <div
                  key={ord.id}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200/80 dark:border-[#1E253B] flex items-center justify-between text-xs gap-2"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-extrabold text-slate-900 dark:text-white font-mono">
                        {ord.epic}
                      </span>
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-600 dark:text-amber-400">
                        {ord.direction} LIMIT
                      </span>
                      <span className="font-mono text-slate-500 dark:text-slate-400">{ord.size} lots</span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Target limit price:{' '}
                      <strong className="font-mono text-slate-800 dark:text-slate-300">{ord.entryPrice}</strong>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onClosePosition(ord.id, ord.portfolioId)}
                    className="h-7 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer shrink-0"
                  >
                    Cancel
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {/* Tab 3: History */}
        {activeTab === 'history' && (
          <div className="space-y-2">
            {brokerHistory.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-[#6B7494] rounded-xl bg-slate-50 dark:bg-[#0D101B]">
                No trade history recorded yet for {getBrokerDisplayLabel(activeBroker)}.
              </div>
            ) : (
              brokerHistory.slice(0, 30).map(rec => {
                const isWin = (rec.realizedPnl || 0) >= 0;
                return (
                  <div
                    key={rec.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200/80 dark:border-[#1E253B] flex items-center justify-between text-xs gap-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900 dark:text-white">{rec.epic}</span>
                        <span className="text-slate-500 dark:text-slate-400 font-mono">
                          {rec.direction} · {rec.size} lots
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-500 truncate">
                        {rec.closeTime ? formatDubaiDateTime(rec.closeTime) : 'Completed'} ·{' '}
                        {rec.status || rec.notes || 'Closed'}
                      </div>
                    </div>
                    <div
                      className={`font-mono font-bold shrink-0 ${
                        isWin ? 'text-emerald-600 dark:text-[#34D399]' : 'text-rose-600 dark:text-[#F43F5E]'
                      }`}
                    >
                      {isWin ? '+' : '-'}
                      {currencySym}
                      {rec.realizedPnl != null ? Math.abs(rec.realizedPnl).toFixed(2) : '0.00'}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* Tab 4: Audit */}
        {activeTab === 'audit' && (
          <div className="space-y-1.5 max-h-[380px] overflow-y-auto">
            {logs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-[#6B7494] rounded-xl bg-slate-50 dark:bg-[#0D101B]">
                No audit activity logs recorded yet.
              </div>
            ) : (
              logs.slice(0, 50).map((l, i) => (
                <div
                  key={l.id || i}
                  className="p-2 rounded-lg bg-slate-50 dark:bg-[#0D101B] text-[11px] font-mono flex items-start gap-2"
                >
                  <span className="text-slate-500 dark:text-[#6B7494] shrink-0">
                    {l.timestamp ? formatDubaiAuditDateTime(l.timestamp) : ''}
                  </span>
                  <span
                    className={`font-bold shrink-0 ${
                      l.level === 'ERROR'
                        ? 'text-rose-500'
                        : l.level === 'WARN'
                        ? 'text-amber-500 dark:text-amber-400'
                        : l.level === 'SUCCESS'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-indigo-600 dark:text-indigo-400'
                    }`}
                  >
                    [{l.level}]
                  </span>
                  <span className="text-slate-700 dark:text-slate-300 break-all">{l.message}</span>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Confirmation Modal for Close All */}
      {showCloseAllConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-[#131726] border border-rose-300 dark:border-rose-500/40 rounded-2xl max-w-sm w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-2 text-rose-500">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                Liquidate all positions?
              </h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              This will immediately send market exit orders to {getBrokerDisplayLabel(activeBroker)} for all {totalOpenCount} active positions.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCloseAllConfirm(false)}
                className="h-8 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmCloseAll}
                disabled={closingAll}
                className="h-8 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
              >
                {closingAll ? 'Closing...' : 'Confirm Liquidation'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
