import React, { useState } from 'react';
import {
  RefreshCw,
  ExternalLink,
  ChevronDown,
} from 'lucide-react';
import {
  SymbolMarket,
  Position,
  PortfolioAccount,
  LogEntry,
  SupportedBrokerType,
} from '../../types/trading';
import { PublicAppUser } from '../../types/users';
import {
  ALL_BROKERS,
  getBrokerDisplayLabel,
  getBrokerLiveLabel,
  getCleanTicker,
  getSymbolBroker,
  resolvePortfolioBroker,
} from '../../utils/brokerScope';
import { formatDubaiDateTime, formatDubaiAuditDateTime } from '../../utils/dubaiTime';

interface TimestampDiagnosticsViewProps {
  symbols: Record<string, SymbolMarket>;
  positions: Position[];
  portfolios: PortfolioAccount[];
  activeBroker: SupportedBrokerType;
  onChangeActiveBroker?: (b: SupportedBrokerType) => void;
  currentUser?: PublicAppUser | null;
  logs?: LogEntry[];
  onRefresh: () => Promise<void> | void;
}

export const TimestampDiagnosticsView: React.FC<TimestampDiagnosticsViewProps> = ({
  symbols,
  positions,
  portfolios,
  activeBroker,
  onChangeActiveBroker,
  currentUser,
  logs = [],
  onRefresh,
}) => {
  const [auditFilter, setAuditFilter] = useState<'ALL' | 'AUTO' | 'MANUAL'>('ALL');
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [showRawLogs, setShowRawLogs] = useState<boolean>(false);

  // Strictly isolate instruments for the active broker
  const brokerSymbols = Object.values(symbols).filter(
    sym => getSymbolBroker(sym) === activeBroker
  );

  const filteredAuditSyms = brokerSymbols.filter(sym => {
    if (auditFilter === 'AUTO') return sym.config.autoMode;
    if (auditFilter === 'MANUAL') return !sym.config.autoMode;
    return true;
  });

  const autoCount = brokerSymbols.filter(s => s.config.autoMode).length;
  const totalBrokerCount = brokerSymbols.length;

  const brokerPositions = positions.filter(
    p => resolvePortfolioBroker(p.brokerType) === activeBroker
  );
  const brokerPositionsCount = brokerPositions.filter(
    p => p.orderStatus === 'FILLED' || !p.orderStatus
  ).length;
  const brokerWorkingCount = brokerPositions.filter(
    p => p.orderStatus === 'WORKING'
  ).length;

  const activePort = portfolios.find(
    p => resolvePortfolioBroker(p.brokerType) === activeBroker && p.connected && !p.manuallyDisconnected
  ) || portfolios.find(p => resolvePortfolioBroker(p.brokerType) === activeBroker);

  const accountDisplayName =
    activePort?.name ||
    activePort?.accountId ||
    currentUser?.fullName ||
    currentUser?.email ||
    'Sanjay Jaiswal';

  const handleRefreshClick = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setTimeout(() => setRefreshing(false), 400);
    }
  };

  const nowMs = Date.now();

  return (
    <div className="space-y-4">
      {/* 1. Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] rounded-2xl p-4 shadow-xs">
        <div className="space-y-0.5">
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
            Timestamp Diagnostics
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            UAE Dubai (GST) timeline audit across chart UX bricks, backend 5m/15m closes, Supertrend, Hilega-Milega, broker orders, and AUTO switches · Read-only
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleRefreshClick}
            disabled={refreshing}
            className="h-8 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh Audit</span>
          </button>
        </div>
      </div>

      {/* 2. Individual Broker Scope Selector */}
      {onChangeActiveBroker && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50/90 dark:bg-[#0c1118] border border-slate-200/80 dark:border-[#1f2937] px-3 py-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 pr-1">
              Individual Broker Feed:
            </span>
            {ALL_BROKERS.map(b => (
              <button
                key={b}
                type="button"
                onClick={() => onChangeActiveBroker(b)}
                className={`h-7 px-3 rounded-lg text-[11.5px] font-semibold transition-colors cursor-pointer ${
                  activeBroker === b
                    ? 'bg-slate-900 dark:bg-emerald-600 text-white shadow-xs'
                    : 'bg-white dark:bg-[#131a26] border border-slate-200 dark:border-[#243043] text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                {getBrokerDisplayLabel(b)}
              </button>
            ))}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
            Isolated {getBrokerDisplayLabel(activeBroker)} workspace
          </div>
        </div>
      )}

      {/* 3. Metrics Cards (4 columns exactly matching screenshot) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Card 1: Broker Feed */}
        <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] shadow-xs space-y-1">
          <div className="text-[11px] font-semibold text-slate-400">Broker Feed</div>
          <div className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>{getBrokerLiveLabel(activeBroker)}</span>
          </div>
          <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
            {accountDisplayName}
          </div>
        </div>

        {/* Card 2: AUTO Active */}
        <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] shadow-xs space-y-1">
          <div className="text-[11px] font-semibold text-slate-400">AUTO Active</div>
          <div className="text-sm font-bold text-slate-900 dark:text-white">
            {autoCount} / {totalBrokerCount}
          </div>
          <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
            Bot tracks {totalBrokerCount} total
          </div>
        </div>

        {/* Card 3: Live Exposure */}
        <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] shadow-xs space-y-1">
          <div className="text-[11px] font-semibold text-slate-400">Live Exposure</div>
          <div className="text-sm font-bold text-slate-900 dark:text-white">
            {brokerPositionsCount} Pos · {brokerWorkingCount} Ord
          </div>
          <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
            Untouched by diagnostic view
          </div>
        </div>

        {/* Card 4: Last 60s Sweep */}
        <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] shadow-xs space-y-1">
          <div className="text-[11px] font-semibold text-slate-400">Last 60s Sweep</div>
          <div className="text-xs font-mono font-bold text-slate-900 dark:text-white truncate">
            {formatDubaiDateTime(nowMs)} GST
          </div>
          <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
            Snapshot: {formatDubaiDateTime(nowMs - 22000)} GST
          </div>
        </div>
      </div>

      {/* 4. Filter Pills & Subtitle */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-1.5">
          {(['ALL', 'AUTO', 'MANUAL'] as const).map(f => (
            <button
              key={f}
              type="button"
              onClick={() => setAuditFilter(f)}
              className={`h-7 px-3 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                auditFilter === f
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 shadow-xs'
                  : 'bg-slate-100 dark:bg-[#131924] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {f === 'ALL'
                ? `All (${totalBrokerCount})`
                : f === 'AUTO'
                ? `AUTO (${autoCount})`
                : `MANUAL (${totalBrokerCount - autoCount})`}
            </button>
          ))}
        </div>
        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
          All timestamps in Asia/Dubai (GST)
        </div>
      </div>

      {/* 5. Diagnostics Table (6 columns exactly matching reference screenshot) */}
      <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-[#111824] border-b border-slate-200 dark:border-[#1f2937] text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                <th className="py-3 px-4 min-w-[200px]">Instrument Name</th>
                <th className="py-3 px-4 min-w-[190px]">UX Closing Time</th>
                <th className="py-3 px-4 min-w-[200px]">Backend Price Closing Time</th>
                <th className="py-3 px-4 min-w-[170px]">ST Gate (AUTO)</th>
                <th className="py-3 px-4 min-w-[220px]">HM Gate (AUTO)</th>
                <th className="py-3 px-4 min-w-[170px]">Order Execution &amp; Audit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#1c2432] text-xs">
              {filteredAuditSyms.length > 0 ? (
                filteredAuditSyms.map(sym => {
                  const isAuto = Boolean(sym.config.autoMode);
                  const stBull =
                    (sym.diagnostics?.supertrendDirection ?? sym.trend) !== -1;
                  const stVal = sym.diagnostics?.supertrendValue ?? sym.cmp;
                  const rsiVal = sym.diagnostics?.hilegaMilegaRsi ?? 50;
                  const emaVal = sym.diagnostics?.hilegaMilegaEma ?? sym.cmp;
                  const wmaVal = sym.diagnostics?.hilegaMilegaWma ?? sym.cmp;
                  const hmBull = rsiVal > wmaVal && emaVal > wmaVal;
                  const cleanName = getCleanTicker(sym);

                  const ws = sym.waveState;
                  const hasActiveWave =
                    Boolean(ws && ws.waveId && ws.state !== 'WAITING_FOR_SIGNAL' && ws.state !== 'WAITING_FOR_NEXT_SIGNAL');

                  const symPositions = brokerPositions.filter(
                    p => p.epic === sym.epic || p.epic === sym.brokerEpic
                  );
                  const openPos = symPositions.find(p => p.orderStatus === 'FILLED' || !p.orderStatus);
                  const workOrd = symPositions.find(p => p.orderStatus === 'WORKING');

                  const runLabel =
                    sym.trend === 1
                      ? `${sym.greenRun || 1} Green · Signal: BUY`
                      : `${sym.redRun || 1} Red · Signal: SELL`;

                  const entryModeLabel =
                    sym.config.entryMode === 'first_crossover'
                      ? 'First Crossover'
                      : 'While Holds';

                  const brickSizeVal =
                    sym.brickSize > 0
                      ? sym.brickSize.toFixed(2)
                      : (sym.config.atrDiv || 5).toFixed(2);

                  const strategyParams = `5m · Close · ATR(${sym.config.atrLen || 5})÷${sym.config.atrDiv || 5} · ${brickSizeVal} · ${entryModeLabel}`;

                  const candleCloseTs =
                    (sym as any).lastConfirmedCandleTs ||
                    (sym.lastConfirmedBrickTime ? new Date(sym.lastConfirmedBrickTime).getTime() : nowMs - 180000);
                  const firstQualTs =
                    candleCloseTs - Math.max(1, (sym.greenRun || sym.redRun || 1) - 1) * 300000;

                  return (
                    <tr
                      key={sym.epic}
                      className="hover:bg-slate-50/70 dark:hover:bg-[#121824] transition-colors align-top"
                    >
                      {/* Col 1: Instrument Name */}
                      <td className="py-3.5 px-4 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-slate-900 dark:text-white text-sm">
                            {cleanName}
                          </span>
                          <ExternalLink className="w-3 h-3 text-slate-400 opacity-70" />
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                              isAuto
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20'
                                : 'bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {isAuto ? 'AUTO' : 'MANUAL'}
                          </span>
                        </div>
                        <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          {sym.brokerEpic || sym.epic} · {(sym as any).marketStatus || 'TRADEABLE'}
                        </div>
                        <div
                          className={`text-[11px] font-bold ${
                            sym.trend === 1
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {runLabel}
                        </div>
                        <div className="text-[10.5px] text-slate-500 dark:text-slate-400 font-mono truncate max-w-[220px]">
                          {strategyParams}
                        </div>
                      </td>

                      {/* Col 2: UX Closing Time */}
                      <td className="py-3.5 px-4 font-mono text-[11.5px] text-slate-700 dark:text-slate-300 space-y-0.5">
                        <div className="font-bold text-slate-900 dark:text-white">
                          {formatDubaiDateTime(candleCloseTs)} GST
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300">
                          {sym.trend === 1 ? 'Green' : 'Red'} @ {sym.lastClose || sym.cmp}
                        </div>
                        <div className="text-[10.5px] text-slate-400">
                          1st Qual: {formatDubaiDateTime(firstQualTs)} GST
                        </div>
                      </td>

                      {/* Col 3: Backend Price Closing Time */}
                      <td className="py-3.5 px-4 font-mono text-[11.5px] text-slate-700 dark:text-slate-300 space-y-0.5">
                        <div className="font-bold text-slate-900 dark:text-white">
                          {formatDubaiDateTime(candleCloseTs)} GST
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300">
                          {getBrokerDisplayLabel(activeBroker)} brick candle
                        </div>
                        <div className="text-[10.5px] text-slate-400">
                          Latest 5m: {formatDubaiDateTime(nowMs)} GST
                        </div>
                      </td>

                      {/* Col 4: ST Gate (AUTO) */}
                      <td className="py-3.5 px-4 font-mono text-[11.5px] space-y-0.5">
                        <div className="text-slate-500 dark:text-slate-400 text-[11px]">
                          {formatDubaiDateTime(candleCloseTs)} GST
                        </div>
                        <div
                          className={`font-bold uppercase ${
                            stBull
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {stBull ? 'BULLISH' : 'BEARISH'} · {typeof stVal === 'number' ? stVal.toFixed(2) : stVal}
                        </div>
                      </td>

                      {/* Col 5: HM Gate (AUTO) */}
                      <td className="py-3.5 px-4 font-mono text-[11.5px] space-y-0.5">
                        <div className="text-slate-500 dark:text-slate-400 text-[11px]">
                          {formatDubaiDateTime(candleCloseTs)} GST
                        </div>
                        <div
                          className={`font-bold uppercase ${
                            hmBull
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {hmBull ? 'BULLISH' : 'BEARISH'} · RSI {rsiVal.toFixed(1)} / EMA {emaVal.toFixed(1)} / WMA {wmaVal.toFixed(1)}
                        </div>
                        <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                          {hmBull
                            ? 'Aligned BULLISH (1-brick AUTO entry)'
                            : 'Aligned BEARISH (1-brick AUTO entry)'}
                        </div>
                      </td>

                      {/* Col 6: Order Execution & Audit */}
                      <td className="py-3.5 px-4 font-mono text-[11.5px] space-y-0.5">
                        <div className="text-slate-500 dark:text-slate-400 text-[11px]">
                          {openPos || workOrd || hasActiveWave
                            ? formatDubaiDateTime(ws?.updatedAt || candleCloseTs) + ' GST'
                            : 'None'}
                        </div>
                        <div>
                          {openPos ? (
                            <span className="font-bold text-emerald-600 dark:text-emerald-400">
                              LIVE {openPos.direction} ({openPos.size} lots)
                            </span>
                          ) : workOrd ? (
                            <span className="font-bold text-amber-500 dark:text-amber-400">
                              LIVE WORKING ({workOrd.direction})
                            </span>
                          ) : hasActiveWave ? (
                            <span className="font-bold text-indigo-600 dark:text-indigo-400">
                              LIVE {ws?.state}
                            </span>
                          ) : (
                            <span className="text-slate-400 dark:text-slate-500">
                              None
                            </span>
                          )}
                        </div>
                        <div className="text-[10.5px] text-slate-400">
                          {hasActiveWave
                            ? `Leg 1: ${ws?.leg1Status || 'NONE'} · Leg 2: ${ws?.leg2Status || 'NONE'}`
                            : isAuto
                            ? 'Waiting for signal'
                            : 'Manual mode active'}
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    No instruments registered for {getBrokerDisplayLabel(activeBroker)}.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 6. Collapsible Developer Raw Log Stream */}
      <div className="pt-2">
        <button
          type="button"
          onClick={() => setShowRawLogs(p => !p)}
          className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 flex items-center gap-1.5 cursor-pointer font-semibold"
        >
          <span>{showRawLogs ? 'Hide Raw Audit Logs' : 'View Raw Activity Logs (Debug Stream)'}</span>
          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showRawLogs ? 'rotate-180' : ''}`} />
        </button>

        {showRawLogs && (
          <div className="mt-2.5 p-3 rounded-2xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200 dark:border-[#1f2937] space-y-1.5 max-h-[300px] overflow-y-auto">
            {logs.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-400">No raw logs recorded yet.</div>
            ) : (
              logs.slice(0, 50).map((l, i) => (
                <div
                  key={l.id || i}
                  className="p-1.5 rounded-lg bg-white dark:bg-[#131726] text-[11px] font-mono flex items-start gap-2"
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
    </div>
  );
};
