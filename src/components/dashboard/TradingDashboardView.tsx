import React, { useState, useMemo } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Search,
  ChevronDown,
  ExternalLink,
  Shield,
  Zap,
  Briefcase,
  ChevronRight,
  Check,
  Maximize2,
} from 'lucide-react';
import {
  SymbolMarket,
  Position,
  PortfolioAccount,
  SymbolEpic,
  SupportedBrokerType,
  ClosedTradeRecord,
  LogEntry,
} from '../../types/trading';
import {
  ALL_BROKERS,
  getBrokerCurrencySymbol,
  getBrokerDisplayLabel,
  getBrokerShortLabel,
  getCleanTicker,
  getSymbolBroker,
  resolvePortfolioBroker,
} from '../../utils/brokerScope';
import { RenkoMonitor } from '../RenkoMonitor';
import { RiskManagementModal } from '../settings/RiskManagementModal';

interface TradingDashboardViewProps {
  portfolios: PortfolioAccount[];
  symbols: Record<string, SymbolMarket>;
  positions: Position[];
  closedTradesHistory?: ClosedTradeRecord[];
  logs?: LogEntry[];
  activeBroker: SupportedBrokerType;
  onChangeActiveBroker: (b: SupportedBrokerType) => void;
  selectedEpic: SymbolEpic;
  onSelectEpic: (epic: SymbolEpic) => void;
  onOpenChartTab: () => void;
  onOpenTradesTab: () => void;
  onOpenSearchModal: () => void;
  onSwitchExecutionMode: (
    epic: SymbolEpic,
    nextAuto: boolean,
    brokerScope?: SupportedBrokerType | 'ALL'
  ) => Promise<any>;
  onUpdateSymbolConfig: (epic: SymbolEpic, cfg: any) => Promise<any>;
  onSaveMaxMarginUsd?: (nextCapUsd: number) => Promise<void>;
  onDeployPackage?: (
    epic: SymbolEpic,
    direction: 'BUY' | 'SELL',
    lot1MarginPct?: number,
    lot2MarginPct?: number,
    initiationMode?: 'MANUAL' | 'CHART'
  ) => Promise<any>;
  onClosePosition: (id: string, portfolioId?: string) => Promise<void>;
  onRefresh: () => Promise<void>;
  globalPaused: boolean;
  emergencyStop: boolean;
  workerEnabled: boolean;
  workerLeaseIsLeader: boolean;
  workerLeaseDenialReason: string | null;
  authStatus?: 'CONNECTED' | 'REFRESHING' | 'EXPIRED' | 'DISCONNECTED';
  onToggleGlobalPause: (paused: boolean) => Promise<void>;
  onResumeEmergency: () => Promise<void>;
  onAuthorizeRevision: () => Promise<any>;
}

function getInstrumentMonogram(epic: string): { label: string; bg: string; text: string } {
  const clean = epic.toUpperCase().replace(/^(EXN|DHAN)[_-]?/, '');
  if (clean.startsWith('XAU') || clean === 'GOLD') {
    return { label: 'Au', bg: 'bg-[#D97706]/20 border border-[#D97706]/40', text: 'text-[#F59E0B]' };
  }
  if (clean.startsWith('XAG') || clean === 'SILVER') {
    return { label: 'Ag', bg: 'bg-slate-500/20 border border-slate-400/40', text: 'text-slate-400 dark:text-slate-300' };
  }
  if (clean.startsWith('BTC')) {
    return { label: '₿', bg: 'bg-[#F59E0B]/20 border border-[#F59E0B]/40', text: 'text-[#FBBF24]' };
  }
  if (clean.startsWith('ETH')) {
    return { label: 'Ξ', bg: 'bg-[#818CF8]/20 border border-[#818CF8]/40', text: 'text-[#6366F1] dark:text-[#A5B4FC]' };
  }
  if (clean.startsWith('SOL')) {
    return { label: 'S', bg: 'bg-[#14F195]/20 border border-[#14F195]/40', text: 'text-[#10B981] dark:text-[#14F195]' };
  }
  if (clean.includes('OIL') || clean === 'WTI' || clean === 'BRENT') {
    return { label: 'O', bg: 'bg-[#E11D48]/20 border border-[#E11D48]/40', text: 'text-[#FB7185]' };
  }
  if (clean.includes('US100') || clean.includes('NAS100') || clean.includes('USTEC')) {
    return { label: 'N', bg: 'bg-[#4F46E5]/20 border border-[#4F46E5]/40', text: 'text-[#6366F1] dark:text-[#818CF8]' };
  }
  if (clean.includes('US30') || clean.includes('DJI')) {
    return { label: 'D', bg: 'bg-[#0284C7]/20 border border-[#0284C7]/40', text: 'text-[#38BDF8]' };
  }
  return {
    label: clean.slice(0, 2),
    bg: 'bg-indigo-500/20 border border-indigo-500/40',
    text: 'text-indigo-500 dark:text-indigo-300',
  };
}

export const TradingDashboardView: React.FC<TradingDashboardViewProps> = ({
  portfolios,
  symbols,
  positions,
  closedTradesHistory = [],
  logs = [],
  activeBroker,
  onChangeActiveBroker,
  selectedEpic,
  onSelectEpic,
  onOpenChartTab,
  onOpenTradesTab,
  onOpenSearchModal,
  onSwitchExecutionMode,
  onUpdateSymbolConfig,
  onSaveMaxMarginUsd,
  onDeployPackage,
  onClosePosition,
  onRefresh,
  globalPaused,
  emergencyStop,
  workerEnabled,
  workerLeaseIsLeader,
  workerLeaseDenialReason,
  authStatus,
  onToggleGlobalPause,
  onResumeEmergency,
  onAuthorizeRevision,
}) => {
  const [showRiskModal, setShowRiskModal] = useState<boolean>(false);
  const [brokerMenuOpen, setBrokerMenuOpen] = useState<boolean>(false);
  const [deployingSignal, setDeployingSignal] = useState<boolean>(false);
  const [switchingMode, setSwitchingMode] = useState<boolean>(false);
  const [execFeedback, setExecFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const activePortfolios = useMemo(
    () => portfolios.filter(p => resolvePortfolioBroker(p.brokerType) === activeBroker),
    [portfolios, activeBroker]
  );
  const primaryPortfolio =
    activePortfolios.find(p => p.connected && !p.manuallyDisconnected) || activePortfolios[0];
  const isBrokerLive = Boolean(primaryPortfolio?.connected && !primaryPortfolio?.manuallyDisconnected);

  const currencySym = getBrokerCurrencySymbol(activeBroker);
  const totalBalance = activePortfolios.reduce((acc, p) => acc + (p.balance || 0), 0);
  const totalEquity = activePortfolios.reduce((acc, p) => acc + (p.equity || p.balance || 0), 0);
  const totalAvail = activePortfolios.reduce((acc, p) => acc + (p.availableMargin || p.balance || 0), 0);
  const totalUnrealizedPnl = activePortfolios.reduce((acc, p) => acc + (p.unrealizedPnl || 0), 0);

  // Symbols strictly scoped to active broker
  const brokerSymbols = useMemo(
    () => Object.values(symbols).filter(s => getSymbolBroker(s) === activeBroker),
    [symbols, activeBroker]
  );

  const activeSymbol =
    (symbols[selectedEpic] && getSymbolBroker(symbols[selectedEpic]) === activeBroker
      ? symbols[selectedEpic]
      : brokerSymbols[0]) || null;

  // Active open positions for this broker
  const brokerPositions = useMemo(
    () =>
      positions.filter(p => {
        if (p.brokerType && resolvePortfolioBroker(p.brokerType) !== activeBroker) return false;
        const sym = symbols[p.epic];
        return sym ? getSymbolBroker(sym) === activeBroker : true;
      }),
    [positions, symbols, activeBroker]
  );

  const totalLots = brokerPositions.reduce((acc, p) => acc + (p.size || 0), 0);

  // Real equity curve derived from closed trades + live equity
  const equityCurve = useMemo(() => {
    const brokerClosed = closedTradesHistory.filter(h => {
      const sym = symbols[h.epic];
      return sym ? getSymbolBroker(sym) === activeBroker : true;
    });

    const recent = brokerClosed.slice(0, 24).reverse();
    const points: number[] = [];

    if (recent.length > 0) {
      const totalHistPnl = recent.reduce((sum, r) => sum + (Number(r.realizedPnl) || 0), 0);
      let running = totalBalance - totalHistPnl;
      points.push(running);
      for (const r of recent) {
        running += Number(r.realizedPnl) || 0;
        points.push(running);
      }
      if (Math.abs(totalEquity - running) > 0.005 || points.length === 1) {
        points.push(totalEquity);
      }
    } else {
      const base = totalBalance > 0 ? totalBalance : totalEquity;
      points.push(base, base, totalEquity);
    }

    const minVal = Math.min(...points);
    const maxVal = Math.max(...points);
    const span = maxVal - minVal;

    const coords = points.map((val, i) => {
      const x = points.length === 1 ? 340 : (i / (points.length - 1)) * 340;
      const y = span < 0.01 ? 50 : 82 - ((val - minVal) / span) * 64;
      return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
    });

    const linePath = coords.map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x},${pt.y}`).join(' ');
    const areaPath = `${linePath} L 340,100 L 0,100 Z`;
    const endPt = coords[coords.length - 1] || { x: 340, y: 50 };

    return { linePath, areaPath, endPt };
  }, [closedTradesHistory, symbols, activeBroker, totalBalance, totalEquity]);

  // Signal bias calculation
  const signalBias = useMemo(() => {
    if (!activeSymbol) {
      return { label: 'Neutral', color: 'text-amber-500 dark:text-amber-400', bias: 'NEUTRAL' as const, qualified: false };
    }
    if (activeSymbol.trend === 1 && activeSymbol.greenRun >= (activeSymbol.config?.greenBuy || 2)) {
      return { label: 'Bullish', color: 'text-emerald-600 dark:text-[#34D399]', bias: 'BUY' as const, qualified: true };
    }
    if (activeSymbol.trend === -1 && activeSymbol.redRun >= (activeSymbol.config?.redSell || 2)) {
      return { label: 'Bearish', color: 'text-rose-600 dark:text-[#F43F5E]', bias: 'SELL' as const, qualified: true };
    }
    if (activeSymbol.trend === 1) {
      return { label: 'Bullish Bias', color: 'text-emerald-600 dark:text-[#34D399]', bias: 'BUY' as const, qualified: false };
    }
    if (activeSymbol.trend === -1) {
      return { label: 'Bearish Bias', color: 'text-rose-600 dark:text-[#F43F5E]', bias: 'SELL' as const, qualified: false };
    }
    return { label: 'Neutral', color: 'text-amber-500 dark:text-amber-400', bias: 'NEUTRAL' as const, qualified: false };
  }, [activeSymbol]);

  const isAutoMode = Boolean(activeSymbol?.config?.autoMode);

  const handleToggleAutoMode = async (nextAuto: boolean) => {
    if (!activeSymbol || switchingMode || nextAuto === isAutoMode) return;
    setSwitchingMode(true);
    try {
      await onSwitchExecutionMode(activeSymbol.epic, nextAuto, activeBroker);
    } finally {
      setSwitchingMode(false);
    }
  };

  const showToastFeedback = (ok: boolean, msg: string) => {
    setExecFeedback({ ok, msg });
    setTimeout(() => setExecFeedback(null), 4000);
  };

  const executeManualPackage = async (dir: 'BUY' | 'SELL') => {
    if (!activeSymbol || !onDeployPackage || deployingSignal || emergencyStop) return;
    setDeployingSignal(true);
    try {
      const receipt = await onDeployPackage(
        activeSymbol.epic,
        dir,
        activeSymbol.config?.lot1MarginPct,
        activeSymbol.config?.lot2MarginPct,
        'CHART'
      );
      const first = Array.isArray(receipt) ? receipt[0] : null;
      if (first?.lot1?.status === 'REJECTED') {
        showToastFeedback(false, first.lot1.reason || 'Order rejected by broker/risk guard.');
      } else {
        showToastFeedback(true, `${dir} package submitted on ${getCleanTicker(activeSymbol)}.`);
      }
    } catch (err: any) {
      showToastFeedback(false, err?.message || 'Failed to submit order.');
    } finally {
      setDeployingSignal(false);
    }
  };

  const maxCapUsd = primaryPortfolio?.maxMarginAllocationUsd ?? 10000;
  const allocMode = activeSymbol?.config?.allocationMode === 'lot' ? 'lot' : 'margin';
  const lot1MarginPct = activeSymbol?.config?.lot1MarginPct ?? 0.5;
  const lot2MarginPct = activeSymbol?.config?.lot2MarginPct ?? 0.5;
  const lot1Size = activeSymbol?.config?.lot1Size ?? activeSymbol?.minDealSize ?? 0.01;
  const lot2Size = activeSymbol?.config?.lot2Size ?? activeSymbol?.minDealSize ?? 0.01;
  const marginSlPct = activeSymbol?.config?.marginSlPct ?? 1;
  const marginRewardPct = activeSymbol?.config?.marginRewardPct ?? 1;

  return (
    <div className="flex-1 min-w-0 flex flex-col space-y-4 max-w-7xl w-full mx-auto pb-8">
      {/* 1. Header Kicker & Title */}
      <div className="shrink-0 pt-1">
        <div className="text-[10.5px] font-bold tracking-[0.14em] uppercase text-indigo-600 dark:text-[#818CF8] flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-pulse" />
          PORTFOLIO WORKSPACE
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Trading dashboard
            </h1>
            <p className="text-xs text-slate-500 dark:text-[#8B93B2]">
              Monitor your portfolio, market and execution in one place.
            </p>
          </div>
        </div>
      </div>

      {/* 2. Top Account Equity Card with Computed Wave Curve */}
      <div className="rounded-2xl bg-white dark:bg-[#131726] border border-slate-200/90 dark:border-[#242B42] p-4 sm:p-5 shadow-xs relative overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
          {/* Left Stats Section */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-500 dark:text-[#8B93B2] uppercase tracking-wider">
                Account equity
              </span>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setBrokerMenuOpen(prev => !prev)}
                  className="h-7 px-2.5 rounded-lg bg-slate-100 dark:bg-[#1C2237] border border-slate-200 dark:border-[#2C3452] text-xs font-bold text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white flex items-center gap-1.5 cursor-pointer"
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
                    <div className="absolute right-0 top-8 z-30 w-36 rounded-xl bg-white dark:bg-[#181E32] border border-slate-200 dark:border-[#2C3452] shadow-xl py-1 text-xs">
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

            <div>
              <div className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight flex items-baseline gap-2">
                <span>
                  {currencySym}
                  {totalEquity.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
                <span className="text-sm font-semibold text-slate-400 dark:text-[#6B7494]">
                  {activeBroker === 'DHAN' ? 'INR' : 'USD'}
                </span>
              </div>
            </div>

            {/* Mini stat cards */}
            <div className="grid grid-cols-1 xs:grid-cols-3 sm:grid-cols-3 gap-2.5 pt-1">
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200/80 dark:border-[#1E253B] min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#7A83A2] truncate">
                  Available balance
                </div>
                <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white font-mono mt-0.5 truncate">
                  {currencySym}
                  {totalAvail.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200/80 dark:border-[#1E253B] min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#7A83A2] truncate">
                  Unrealized P&L
                </div>
                <div
                  className={`text-xs sm:text-sm font-extrabold font-mono flex items-center gap-1 mt-0.5 truncate ${
                    totalUnrealizedPnl >= 0 ? 'text-emerald-600 dark:text-[#34D399]' : 'text-rose-600 dark:text-[#F43F5E]'
                  }`}
                >
                  {totalUnrealizedPnl >= 0 ? (
                    <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <TrendingDown className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="truncate">
                    {totalUnrealizedPnl >= 0 ? '+' : '-'}
                    {currencySym}
                    {Math.abs(totalUnrealizedPnl).toFixed(2)}
                  </span>
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200/80 dark:border-[#1E253B] min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#7A83A2] truncate">
                  Open positions
                </div>
                <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white font-mono mt-0.5 truncate">
                  {brokerPositions.length} · {totalLots.toFixed(2)} lots
                </div>
              </div>
            </div>
          </div>

          {/* Right SVG Equity Curve */}
          <div className="lg:col-span-5 h-28 sm:h-32 w-full relative flex items-center">
            <svg
              className="w-full h-full overflow-visible"
              viewBox="0 0 340 100"
              preserveAspectRatio="none"
              fill="none"
            >
              <defs>
                <linearGradient id="eqGlow" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#818CF8" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#818CF8" stopOpacity="0.0" />
                </linearGradient>
              </defs>
              <line x1="0" y1="25" x2="340" y2="25" className="stroke-slate-200 dark:stroke-[#252D47]" strokeDasharray="3 3" strokeWidth="0.8" />
              <line x1="0" y1="50" x2="340" y2="50" className="stroke-slate-200 dark:stroke-[#252D47]" strokeDasharray="3 3" strokeWidth="0.8" />
              <line x1="0" y1="75" x2="340" y2="75" className="stroke-slate-200 dark:stroke-[#252D47]" strokeDasharray="3 3" strokeWidth="0.8" />
              <path d={equityCurve.areaPath} fill="url(#eqGlow)" />
              <path
                d={equityCurve.linePath}
                stroke="#818CF8"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle
                cx={equityCurve.endPt.x}
                cy={equityCurve.endPt.y}
                r="3.5"
                fill="#818CF8"
                className="stroke-white dark:stroke-[#131726]"
                strokeWidth="2"
              />
            </svg>
          </div>
        </div>
      </div>

      {/* 3. Market Watch Horizontal Strip (All broker symbols accessible on any screen size) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between px-0.5">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-[#8B93B2]">
            Market watch ({brokerSymbols.length})
          </span>
          <button
            type="button"
            onClick={onOpenSearchModal}
            className="text-xs font-semibold text-indigo-600 dark:text-[#818CF8] hover:underline flex items-center gap-1 cursor-pointer"
          >
            <Search className="w-3.5 h-3.5" />
            <span>Search</span>
          </button>
        </div>

        <div className="grid grid-flow-col auto-cols-[minmax(145px,1fr)] sm:auto-cols-[minmax(160px,1fr)] lg:auto-cols-[minmax(175px,1fr)] gap-2.5 overflow-x-auto no-scrollbar pb-0.5 snap-x">
          {brokerSymbols.map(s => {
            const monogram = getInstrumentMonogram(s.epic);
            const isSelected = activeSymbol?.epic === s.epic;
            const isPositive = (s.change24h || 0) >= 0;
            return (
              <button
                key={s.epic}
                type="button"
                onClick={() => onSelectEpic(s.epic)}
                className={`snap-start p-3 rounded-xl border transition text-left flex flex-col justify-between cursor-pointer ${
                  isSelected
                    ? 'bg-indigo-50/70 dark:bg-[#1E233B] border-indigo-500 dark:border-[#4F46E5] shadow-xs ring-1 ring-indigo-500/30'
                    : 'bg-white dark:bg-[#131726] border-slate-200 dark:border-[#242B42] hover:border-indigo-400/50'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <div
                      className={`w-5 h-5 rounded-md flex items-center justify-center text-[10px] font-bold shrink-0 ${monogram.bg} ${monogram.text}`}
                    >
                      {monogram.label}
                    </div>
                    <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {getCleanTicker(s)}
                    </span>
                  </div>
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      s.config?.autoMode ? 'bg-emerald-400' : 'bg-slate-400/50'
                    }`}
                    title={s.config?.autoMode ? 'AUTO' : 'MANUAL'}
                  />
                </div>
                <div className="flex items-baseline justify-between mt-2 pt-1.5 border-t border-slate-100 dark:border-[#1E253B] gap-2">
                  <span className="text-xs font-extrabold font-mono text-slate-900 dark:text-white truncate">
                    {s.cmp > 0 ? s.cmp.toLocaleString(undefined, { minimumFractionDigits: 2 }) : 'Syncing'}
                  </span>
                  <span
                    className={`text-[10.5px] font-bold font-mono shrink-0 ${
                      isPositive ? 'text-emerald-600 dark:text-[#34D399]' : 'text-rose-600 dark:text-[#F43F5E]'
                    }`}
                  >
                    {isPositive ? '+' : ''}
                    {s.change24h != null ? s.change24h.toFixed(2) : '0.00'}%
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 4. Main 2-Column Responsive Execution & Chart Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Column: Embedded Live Renko Chart (8 cols on desktop) */}
        <div className="lg:col-span-8 flex flex-col min-w-0 space-y-2">
          <div className="flex items-center justify-between px-0.5">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-[#8B93B2]">
              Live Renko Chart · {activeSymbol ? getCleanTicker(activeSymbol) : '—'}
            </span>
            <button
              type="button"
              onClick={onOpenChartTab}
              className="text-xs font-semibold text-indigo-600 dark:text-[#818CF8] hover:underline flex items-center gap-1 cursor-pointer"
            >
              <span>Open Full Chart</span>
              <Maximize2 className="w-3 h-3" />
            </button>
          </div>
          <RenkoMonitor
            symbols={symbols}
            portfolios={portfolios}
            positions={positions}
            logs={logs}
            selectedEpic={selectedEpic}
            activeBroker={activeBroker}
            onChangeActiveBroker={onChangeActiveBroker}
            globalPaused={globalPaused}
            emergencyStop={emergencyStop}
            workerEnabled={workerEnabled}
            workerLeaseIsLeader={workerLeaseIsLeader}
            workerLeaseDenialReason={workerLeaseDenialReason}
            authStatus={authStatus || 'CONNECTED'}
            onToggleGlobalPause={onToggleGlobalPause}
            onResumeEmergency={onResumeEmergency}
            onSwitchExecutionMode={onSwitchExecutionMode as any}
            onAuthorizeRevision={onAuthorizeRevision}
            onSelectEpic={onSelectEpic}
            onRefresh={onRefresh}
            onUpdateSymbolConfig={onUpdateSymbolConfig}
            onDeployPackage={onDeployPackage || (async () => {})}
            onClosePosition={onClosePosition}
            embedded={true}
          />
        </div>

        {/* Right Column: Execution Card & Risk Management (4 cols on desktop) */}
        <div className="lg:col-span-4 space-y-4">
          {/* Execution Card */}
          <div className="rounded-2xl bg-white dark:bg-[#131726] border border-slate-200/90 dark:border-[#242B42] p-4 shadow-xs space-y-3.5">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-[#20273F]">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                <Zap className="w-3.5 h-3.5 text-indigo-600 dark:text-[#818CF8]" />
                <span>Execution</span>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                  isBrokerLive
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/30'
                    : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/30'
                }`}
              >
                {isBrokerLive ? 'Live connected' : 'Broker offline'}
              </span>
            </div>

            {/* Mode Switcher */}
            <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 dark:bg-[#0D101B] border border-slate-200 dark:border-[#242B42]">
              <button
                type="button"
                disabled={switchingMode}
                onClick={() => handleToggleAutoMode(false)}
                className={`h-9 rounded-lg text-xs font-bold transition cursor-pointer disabled:opacity-60 ${
                  !isAutoMode
                    ? 'bg-white dark:bg-[#232946] text-slate-950 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                MANUAL
              </button>
              <button
                type="button"
                disabled={switchingMode}
                onClick={() => handleToggleAutoMode(true)}
                className={`h-9 rounded-lg text-xs font-bold transition cursor-pointer disabled:opacity-60 ${
                  isAutoMode
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                AUTO
              </button>
            </div>

            {/* Position Sizing and Signal Bias */}
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-[#8B93B2]">Position sizing</span>
                <button
                  type="button"
                  onClick={() => setShowRiskModal(true)}
                  className="font-semibold text-slate-800 dark:text-slate-200 hover:text-indigo-600 dark:hover:text-[#818CF8] cursor-pointer flex items-center gap-1"
                >
                  <span>
                    {allocMode === 'lot'
                      ? `Lots (${lot1Size} + ${lot2Size})`
                      : `Margin (${lot1MarginPct}% + ${lot2MarginPct}%)`}
                  </span>
                </button>
              </div>

              <div className="flex items-center justify-between pt-0.5">
                <span className="text-slate-500 dark:text-[#8B93B2]">Signal bias</span>
                <span className={`font-bold ${signalBias.color}`}>{signalBias.label}</span>
              </div>

              <div className="text-[11px] text-slate-500 dark:text-[#6B7494]">
                {signalBias.qualified
                  ? `${signalBias.bias} qualified · ${activeSymbol?.greenRun || activeSymbol?.redRun || 0} confirmed bricks`
                  : `Awaiting ${activeSymbol?.config?.greenBuy || 2} confirmed trend bricks`}
              </div>
            </div>

            {execFeedback && (
              <div
                className={`px-3 py-2 rounded-xl text-[11px] font-semibold border ${
                  execFeedback.ok
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-300'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-300'
                }`}
              >
                {execFeedback.msg}
              </div>
            )}

            {/* Buy / Sell Quick Execution Buttons */}
            {activeSymbol && (
              <div className="grid grid-cols-2 gap-2 pt-0.5">
                <button
                  type="button"
                  disabled={deployingSignal || emergencyStop}
                  onClick={() => void executeManualPackage('SELL')}
                  className="min-h-[44px] rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-600 dark:text-[#F43F5E] p-1.5 flex flex-col items-center justify-center cursor-pointer transition disabled:opacity-50"
                >
                  <span className="text-[11px] font-bold">Sell market</span>
                  <span className="text-xs font-extrabold font-mono">
                    {currencySym}
                    {activeSymbol.bid > 0 ? activeSymbol.bid.toFixed(2) : activeSymbol.cmp.toFixed(2)}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={deployingSignal || emergencyStop}
                  onClick={() => void executeManualPackage('BUY')}
                  className="min-h-[44px] rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-600 dark:text-[#34D399] p-1.5 flex flex-col items-center justify-center cursor-pointer transition disabled:opacity-50"
                >
                  <span className="text-[11px] font-bold">Buy market</span>
                  <span className="text-xs font-extrabold font-mono">
                    {currencySym}
                    {activeSymbol.ask > 0 ? activeSymbol.ask.toFixed(2) : activeSymbol.cmp.toFixed(2)}
                  </span>
                </button>
              </div>
            )}

            {/* Deploy Qualified Signal Button */}
            <button
              type="button"
              disabled={deployingSignal || emergencyStop || signalBias.bias === 'NEUTRAL'}
              onClick={() => {
                if (signalBias.bias === 'BUY' || signalBias.bias === 'SELL') {
                  void executeManualPackage(signalBias.bias);
                }
              }}
              className="w-full h-10 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition shadow-xs cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>
                {deployingSignal
                  ? 'Deploying...'
                  : signalBias.bias === 'NEUTRAL'
                  ? 'No qualified signal yet'
                  : `Deploy ${signalBias.bias} package`}
              </span>
            </button>
          </div>

          {/* Risk Management Card */}
          <div className="rounded-2xl bg-white dark:bg-[#131726] border border-slate-200/90 dark:border-[#242B42] p-4 shadow-xs space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-[#20273F]">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                <Shield className="w-3.5 h-3.5 text-indigo-600 dark:text-[#818CF8]" />
                <span>Risk management</span>
              </div>
              <button
                type="button"
                onClick={() => setShowRiskModal(true)}
                className="text-xs font-semibold text-indigo-600 dark:text-[#818CF8] hover:underline flex items-center gap-0.5 cursor-pointer"
              >
                <span>Edit</span>
                <ExternalLink className="w-3 h-3" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200/80 dark:border-[#1E253B]">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#7A83A2]">
                  {allocMode === 'lot' ? 'Leg 1 / Leg 2' : 'Margin 1 / 2'}
                </div>
                <div className="text-sm font-extrabold text-slate-900 dark:text-white font-mono mt-0.5">
                  {allocMode === 'lot'
                    ? `${lot1Size} / ${lot2Size}`
                    : `${lot1MarginPct}% / ${lot2MarginPct}%`}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200/80 dark:border-[#1E253B]">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#7A83A2]">
                  SL / Reward
                </div>
                <div className="text-sm font-extrabold text-slate-900 dark:text-white font-mono mt-0.5">
                  {marginSlPct}% / {marginRewardPct}%
                </div>
              </div>
            </div>

            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200/80 dark:border-[#1E253B] flex items-center justify-between text-xs">
              <span className="text-slate-500 dark:text-[#7A83A2] font-semibold">Max margin cap</span>
              <span className="font-mono font-bold text-slate-900 dark:text-white">
                ${maxCapUsd.toLocaleString()} USD
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 5. Bottom Open Positions Card */}
      <div className="rounded-2xl bg-white dark:bg-[#131726] border border-slate-200/90 dark:border-[#242B42] p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-[#20273F]">
          <div className="flex items-center gap-2">
            <Briefcase className="w-4 h-4 text-indigo-600 dark:text-[#818CF8]" />
            <span className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white">
              Open positions ({brokerPositions.length})
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenTradesTab}
            className="text-xs font-semibold text-indigo-600 dark:text-[#818CF8] hover:underline flex items-center gap-0.5 cursor-pointer"
          >
            <span>Manage</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-[#8B93B2] px-1">
          <span>
            Total size:{' '}
            <strong className="font-mono text-slate-800 dark:text-slate-200">
              {totalLots.toFixed(2)} lots
            </strong>
          </span>
          <span>
            Unrealized P&L:{' '}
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

        {brokerPositions.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 dark:text-[#6B7494] rounded-xl bg-slate-50 dark:bg-[#0D101B]">
            No open positions on {getBrokerDisplayLabel(activeBroker)}. New trades initiated via AUTO or MANUAL will appear here.
          </div>
        ) : (
          <div className="space-y-2">
            {brokerPositions.map(pos => {
              const isProfit = (pos.unrealizedPnl || 0) >= 0;
              return (
                <div
                  key={pos.id}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200/80 dark:border-[#1E253B] flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-extrabold text-slate-900 dark:text-white font-mono">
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
                  </div>

                  <div className="flex items-center gap-3 sm:gap-4 ml-auto">
                    <div className="text-right">
                      <div className="text-[11px] text-slate-500 dark:text-[#7A83A2]">
                        Entry {pos.entryPrice} · Current {pos.currentPrice}
                      </div>
                      <div
                        className={`font-mono font-extrabold ${
                          isProfit ? 'text-emerald-600 dark:text-[#34D399]' : 'text-rose-600 dark:text-[#F43F5E]'
                        }`}
                      >
                        {isProfit ? '+' : '-'}
                        {currencySym}
                        {pos.unrealizedPnl != null ? Math.abs(pos.unrealizedPnl).toFixed(2) : '0.00'}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onClosePosition(pos.id, pos.portfolioId)}
                      className="min-h-[32px] px-2.5 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-[#F43F5E] font-bold text-[11px] border border-rose-500/30 cursor-pointer transition"
                    >
                      Close
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modals */}
      <RiskManagementModal
        isOpen={showRiskModal}
        onClose={() => setShowRiskModal(false)}
        activeSymbol={activeSymbol}
        onSaveConfig={onUpdateSymbolConfig}
        maxMarginAllocationUsd={maxCapUsd}
        onSaveMaxMarginUsd={onSaveMaxMarginUsd}
      />
    </div>
  );
};
