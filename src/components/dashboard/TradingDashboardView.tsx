import React, { useState, useMemo } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Search,
  ChevronDown,
  Shield,
  SlidersHorizontal,
  Check,
  Maximize2,
  AlertTriangle,
  X,
} from 'lucide-react';
import {
  SymbolMarket,
  Position,
  PortfolioAccount,
  SymbolEpic,
  SupportedBrokerType,
  ClosedTradeRecord,
  SymbolStrategyConfig,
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
import { RiskManagementModal } from '../settings/RiskManagementModal';
import { StrategySettingsModal } from '../settings/StrategySettingsModal';

interface TradingDashboardViewProps {
  portfolios: PortfolioAccount[];
  symbols: Record<string, SymbolMarket>;
  positions: Position[];
  closedTradesHistory?: ClosedTradeRecord[];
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
  onUpdateSymbolConfig: (epic: SymbolEpic, cfg: Partial<SymbolStrategyConfig>) => Promise<any>;
  onSaveMaxMarginUsd?: (nextCapUsd: number) => Promise<void>;
}

function getInstrumentMonogram(epic: string): { label: string; bg: string; text: string } {
  const clean = epic.toUpperCase().replace(/^(EXN|DHAN)[_-]?/, '');
  if (clean.startsWith('XAU') || clean === 'GOLD') {
    return { label: 'Au', bg: 'bg-amber-500/15 border border-amber-500/35', text: 'text-amber-600 dark:text-amber-400' };
  }
  if (clean.startsWith('XAG') || clean === 'SILVER') {
    return { label: 'Ag', bg: 'bg-slate-500/15 border border-slate-400/35', text: 'text-slate-600 dark:text-slate-300' };
  }
  if (clean.startsWith('BTC')) {
    return { label: '₿', bg: 'bg-amber-500/15 border border-amber-500/35', text: 'text-amber-600 dark:text-amber-400' };
  }
  if (clean.startsWith('ETH')) {
    return { label: 'Ξ', bg: 'bg-indigo-500/15 border border-indigo-500/35', text: 'text-indigo-600 dark:text-indigo-300' };
  }
  if (clean.startsWith('SOL')) {
    return { label: 'S', bg: 'bg-emerald-500/15 border border-emerald-500/35', text: 'text-emerald-600 dark:text-emerald-400' };
  }
  if (clean.includes('OIL') || clean === 'WTI' || clean === 'BRENT') {
    return { label: 'O', bg: 'bg-rose-500/15 border border-rose-500/35', text: 'text-rose-600 dark:text-rose-400' };
  }
  if (clean.includes('US100') || clean.includes('NAS100') || clean.includes('USTEC')) {
    return { label: 'N', bg: 'bg-indigo-500/15 border border-indigo-500/35', text: 'text-indigo-600 dark:text-indigo-400' };
  }
  if (clean.includes('US30') || clean.includes('DJI')) {
    return { label: 'D', bg: 'bg-sky-500/15 border border-sky-500/35', text: 'text-sky-600 dark:text-sky-400' };
  }
  return {
    label: clean.slice(0, 2) || 'MK',
    bg: 'bg-indigo-500/15 border border-indigo-500/35',
    text: 'text-indigo-600 dark:text-indigo-300',
  };
}

function fmtSymPrice(val: number, tick: number): string {
  if (!Number.isFinite(val) || val === 0) return '0.00';
  const decimals = tick >= 1 ? 0 : tick < 0.01 ? 4 : tick < 0.1 ? 2 : 1;
  return val.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export const TradingDashboardView: React.FC<TradingDashboardViewProps> = ({
  portfolios,
  symbols,
  positions,
  closedTradesHistory = [],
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
}) => {
  const [brokerMenuOpen, setBrokerMenuOpen] = useState<boolean>(false);
  const [riskModalEpic, setRiskModalEpic] = useState<SymbolEpic | null>(null);
  const [strategyModalEpic, setStrategyModalEpic] = useState<SymbolEpic | null>(null);
  const [autoConfirmEpic, setAutoConfirmEpic] = useState<SymbolEpic | null>(null);
  const [switchingEpic, setSwitchingEpic] = useState<SymbolEpic | null>(null);

  const activePortfolios = useMemo(
    () => portfolios.filter(p => resolvePortfolioBroker(p.brokerType) === activeBroker),
    [portfolios, activeBroker]
  );
  const primaryPortfolio =
    activePortfolios.find(p => p.connected && !p.manuallyDisconnected) || activePortfolios[0];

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

  const positionsByEpic = useMemo(() => {
    const map: Record<string, Position[]> = {};
    for (const p of brokerPositions) {
      if (!map[p.epic]) map[p.epic] = [];
      map[p.epic].push(p);
    }
    return map;
  }, [brokerPositions]);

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

  const maxCapUsd = primaryPortfolio?.maxMarginAllocationUsd ?? 10000;
  const riskModalSymbol = riskModalEpic ? symbols[riskModalEpic] || null : null;
  const strategyModalSymbol = strategyModalEpic ? symbols[strategyModalEpic] || null : null;
  const autoConfirmSymbol = autoConfirmEpic ? symbols[autoConfirmEpic] || null : null;

  const isSymbolAuto = (sym: SymbolMarket): boolean => {
    const brokerScoped = sym.config?.brokerAutoMode?.[activeBroker];
    return typeof brokerScoped === 'boolean' ? brokerScoped : Boolean(sym.config?.autoMode);
  };

  const handleToggleSymbolMode = async (sym: SymbolMarket, nextAuto: boolean) => {
    const currentlyAuto = isSymbolAuto(sym);
    if (switchingEpic || nextAuto === currentlyAuto) return;
    if (nextAuto) {
      setAutoConfirmEpic(sym.epic);
      return;
    }
    setSwitchingEpic(sym.epic);
    try {
      await onSwitchExecutionMode(sym.epic, false, activeBroker);
    } finally {
      setSwitchingEpic(null);
    }
  };

  const handleConfirmEnableAuto = async () => {
    if (!autoConfirmSymbol || switchingEpic) return;
    const targetEpic = autoConfirmSymbol.epic;
    setSwitchingEpic(targetEpic);
    try {
      await onSwitchExecutionMode(targetEpic, true, activeBroker);
      setAutoConfirmEpic(null);
    } finally {
      setSwitchingEpic(null);
    }
  };

  return (
    <div className="flex-1 min-w-0 flex flex-col space-y-5 max-w-7xl w-full mx-auto pb-8">
      {/* 1. Workspace Header */}
      <div className="shrink-0 pt-1">
        <div className="text-[10.5px] font-bold tracking-[0.14em] uppercase text-indigo-600 dark:text-[#818CF8]">
          PORTFOLIO WORKSPACE
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-2 mt-0.5">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Trading dashboard
            </h1>
            <p className="text-xs text-slate-500 dark:text-[#8B93B2]">
              Portfolio equity and individual control panels for each active instrument.
            </p>
          </div>
        </div>
      </div>

      {/* 2. Account Equity Summary Card */}
      <div className="rounded-2xl bg-white dark:bg-[#131726] border border-slate-200 dark:border-[#242B42] p-4 sm:p-5 relative overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
          {/* Left Stats */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-500 dark:text-[#8B93B2] uppercase tracking-wider">
                Account equity
              </span>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setBrokerMenuOpen(prev => !prev)}
                  className="h-7 px-2.5 rounded-lg bg-slate-100 dark:bg-[#1C2237] border border-slate-200 dark:border-[#2C3452] text-xs font-bold text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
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
                    <div className="absolute right-0 top-8 z-30 w-40 rounded-xl bg-white dark:bg-[#181E32] border border-slate-200 dark:border-[#2C3452] shadow-xl py-1 text-xs">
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

            <div className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight flex items-baseline gap-2 tabular-nums">
              <span>
                {currencySym}
                {totalEquity.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
              <span className="text-sm font-semibold text-slate-400 dark:text-[#6B7494]">
                {activeBroker === 'DHAN' ? 'INR' : 'USD'}
              </span>
            </div>

            <div className="grid grid-cols-1 xs:grid-cols-3 sm:grid-cols-3 gap-2.5 pt-1">
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200/80 dark:border-[#1E253B] min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#7A83A2] truncate">
                  Available balance
                </div>
                <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white font-mono tabular-nums mt-0.5 truncate">
                  {currencySym}
                  {totalAvail.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200/80 dark:border-[#1E253B] min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#7A83A2] truncate">
                  Unrealized P&amp;L
                </div>
                <div
                  className={`text-xs sm:text-sm font-extrabold font-mono tabular-nums flex items-center gap-1 mt-0.5 truncate ${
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

              <button
                type="button"
                onClick={onOpenTradesTab}
                title="View Open Positions & Trade Operations"
                className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200/80 dark:border-[#1E253B] hover:border-indigo-400/60 dark:hover:border-indigo-500/50 text-left min-w-0 transition cursor-pointer"
              >
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-[#7A83A2] truncate">
                  Open positions
                </div>
                <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white font-mono tabular-nums mt-0.5 truncate">
                  {brokerPositions.length} · {totalLots.toFixed(2)} lots
                </div>
              </button>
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
                strokeWidth="1.5"
              />
            </svg>
          </div>
        </div>
      </div>

      {/* 3. Per-Instrument Panels Section */}
      <div className="space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
              Instruments · {brokerSymbols.length}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-[#7E88A8]">
              {getBrokerDisplayLabel(activeBroker)} · Toggle MANUAL / AUTO, adjust Risk or Strategy, or jump straight to Chart.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenSearchModal}
              className="h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Add Instrument</span>
            </button>
          </div>
        </div>

        {brokerSymbols.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-[#131726] border border-slate-200 dark:border-[#242B42] p-8 text-center">
            <div className="text-sm font-bold text-slate-800 dark:text-slate-200">
              No instruments added for {getBrokerDisplayLabel(activeBroker)}
            </div>
            <p className="text-xs text-slate-500 dark:text-[#7E88A8] mt-1">
              Search and add a symbol to start live quote tracking, Renko detection, and automated or manual trading.
            </p>
            <button
              type="button"
              onClick={onOpenSearchModal}
              className="mt-4 h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Search &amp; Add Instrument</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {brokerSymbols.map(sym => {
              const mono = getInstrumentMonogram(sym.epic);
              const ticker = getCleanTicker(sym);
              const pricePrefix = getSymbolBroker(sym) === 'DHAN' ? '₹' : '$';
              const isSelected = sym.epic === selectedEpic;
              const isAuto = isSymbolAuto(sym);
              const isSwitchingThis = switchingEpic === sym.epic;
              const symPos = positionsByEpic[sym.epic] || [];
              const allocMode = sym.config?.allocationMode === 'lot' ? 'lot' : 'margin';
              const isPositive = (sym.change24h || 0) >= 0;

              const trendLabel =
                sym.bricksHistory.length === 0
                  ? 'Syncing bricks'
                  : sym.trend === 1
                  ? `Bullish · ${sym.greenRun}G`
                  : `Bearish · ${sym.redRun}R`;

              const filters = [
                sym.config?.useSupertrend ? 'ST' : null,
                sym.config?.useHilegaMilega ? 'HM' : null,
                sym.activeSide ? `${sym.activeSide} Active` : null,
              ]
                .filter(Boolean)
                .join(' · ');

              return (
                <div
                  key={sym.epic}
                  className={`rounded-2xl bg-white dark:bg-[#131726] border p-4 flex flex-col justify-between gap-3.5 transition-colors ${
                    isSelected
                      ? 'border-indigo-500/70 dark:border-[#6366F1]/70'
                      : 'border-slate-200 dark:border-[#242B42] hover:border-slate-300 dark:hover:border-[#343F61]'
                  }`}
                >
                  {/* Panel Header: Identity + MANUAL / AUTO Toggle */}
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-extrabold shrink-0 ${mono.bg} ${mono.text}`}
                      >
                        {mono.label}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                            {ticker}
                          </span>
                          {symPos.length > 0 && (
                            <button
                              type="button"
                              onClick={onOpenTradesTab}
                              className="text-[11px] font-bold text-indigo-600 dark:text-[#818CF8] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              · {symPos.length} open
                            </button>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-[#7E88A8] truncate">
                          {sym.name}
                        </div>
                      </div>
                    </div>

                    <div className="inline-flex rounded-lg bg-slate-100 dark:bg-[#0D101B] p-0.5 border border-slate-200 dark:border-[#242B42] shrink-0">
                      <button
                        type="button"
                        disabled={isSwitchingThis}
                        onClick={() => handleToggleSymbolMode(sym, false)}
                        className={`px-2 py-1 rounded-md text-[10.5px] font-bold whitespace-nowrap transition cursor-pointer ${
                          !isAuto
                            ? 'bg-white dark:bg-[#1E253B] text-slate-900 dark:text-white shadow-2xs'
                            : 'text-slate-500 dark:text-[#7E88A8] hover:text-slate-800 dark:hover:text-slate-200'
                        }`}
                      >
                        MANUAL
                      </button>
                      <button
                        type="button"
                        disabled={isSwitchingThis}
                        onClick={() => handleToggleSymbolMode(sym, true)}
                        className={`px-2 py-1 rounded-md text-[10.5px] font-bold whitespace-nowrap transition cursor-pointer ${
                          isAuto
                            ? 'bg-emerald-600 text-white'
                            : 'text-slate-500 dark:text-[#7E88A8] hover:text-slate-800 dark:hover:text-slate-200'
                        }`}
                      >
                        AUTO
                      </button>
                    </div>
                  </div>

                  {/* Live Price & Renko State */}
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white truncate">
                        {sym.cmp > 0 ? `${pricePrefix}${fmtSymPrice(sym.cmp, sym.tick)}` : '—'}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-[#7E88A8] truncate mt-0.5">
                        {sym.bid > 0 && sym.ask > 0
                          ? `Bid ${fmtSymPrice(sym.bid, sym.tick)} · Ask ${fmtSymPrice(sym.ask, sym.tick)}`
                          : sym.dataSourceLabel || 'Waiting for broker feed'}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div
                        className={`text-xs font-bold tabular-nums ${
                          isPositive ? 'text-emerald-600 dark:text-[#34D399]' : 'text-rose-600 dark:text-[#F43F5E]'
                        }`}
                      >
                        {isPositive ? '+' : ''}
                        {(sym.change24h || 0).toFixed(2)}%
                      </div>
                      <div
                        className={`text-[11px] font-semibold mt-0.5 whitespace-nowrap ${
                          sym.bricksHistory.length === 0
                            ? 'text-slate-500 dark:text-[#7E88A8]'
                            : sym.trend === 1
                            ? 'text-emerald-600 dark:text-[#34D399]'
                            : 'text-rose-600 dark:text-[#F43F5E]'
                        }`}
                      >
                        {trendLabel}
                      </div>
                    </div>
                  </div>

                  {/* Hairline Strategy & Sizing Summary */}
                  <div className="border-t border-b border-slate-100 dark:border-[#1E253B] py-2.5 space-y-1.5 text-[11px]">
                    <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                      <div className="flex items-center justify-between gap-1.5 min-w-0">
                        <span className="text-slate-500 dark:text-[#7E88A8] shrink-0">Brick</span>
                        <span className="font-mono tabular-nums font-bold text-slate-800 dark:text-slate-200 truncate">
                          {sym.brickSize > 0 ? `${pricePrefix}${fmtSymPrice(sym.brickSize, sym.tick)}` : '—'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-1.5 min-w-0">
                        <span className="text-slate-500 dark:text-[#7E88A8] shrink-0">ATR (23h)</span>
                        <span className="font-mono tabular-nums font-bold text-slate-800 dark:text-slate-200 truncate">
                          {sym.atr23h > 0 ? `${pricePrefix}${fmtSymPrice(sym.atr23h, sym.tick)}` : '—'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-1.5 min-w-0">
                        <span className="text-slate-500 dark:text-[#7E88A8] shrink-0">Sizing</span>
                        <span className="font-mono tabular-nums font-bold text-slate-800 dark:text-slate-200 truncate">
                          {allocMode === 'lot'
                            ? `${sym.config?.lot1Size ?? sym.minDealSize}+${sym.config?.lot2Size ?? sym.minDealSize}L`
                            : `${sym.config?.lot1MarginPct ?? 0.5}%+${sym.config?.lot2MarginPct ?? 0.5}%`}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-1.5 min-w-0">
                        <span className="text-slate-500 dark:text-[#7E88A8] shrink-0">
                          {allocMode === 'margin' ? 'SL / TP' : 'Exit'}
                        </span>
                        <span className="font-mono tabular-nums font-bold text-slate-800 dark:text-slate-200 truncate">
                          {allocMode === 'margin'
                            ? `${sym.config?.marginSlPct ?? 1}% / ${sym.config?.marginRewardPct ?? 1}%`
                            : `+3B L1 · ${sym.config?.redExit ?? 1}R/${sym.config?.greenCover ?? 1}G`}
                        </span>
                      </div>
                    </div>

                    <div className="text-[10.5px] text-slate-500 dark:text-[#7E88A8] truncate">
                      ATR({sym.config?.atrLen ?? 5})/{sym.config?.atrDiv ?? 5} · {sym.config?.greenBuy ?? 2}G/{sym.config?.redSell ?? 2}R
                      {filters ? ` · ${filters}` : ''}
                    </div>
                  </div>

                  {/* Single-Line Panel Actions */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setRiskModalEpic(sym.epic)}
                        className="h-8 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#1C2237] dark:hover:bg-[#242C46] border border-slate-200 dark:border-[#2C3452] text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Shield className="w-3.5 h-3.5 text-indigo-500 dark:text-[#818CF8]" />
                        <span>Risk</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setStrategyModalEpic(sym.epic)}
                        className="h-8 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#1C2237] dark:hover:bg-[#242C46] border border-slate-200 dark:border-[#2C3452] text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-500 dark:text-[#818CF8]" />
                        <span>Strategy</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        onSelectEpic(sym.epic);
                        onOpenChartTab();
                      }}
                      className="h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition"
                    >
                      <Maximize2 className="w-3 h-3" />
                      <span>Open Chart</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Per-Instrument Risk Management Modal */}
      <RiskManagementModal
        isOpen={Boolean(riskModalSymbol)}
        onClose={() => setRiskModalEpic(null)}
        activeSymbol={riskModalSymbol}
        onSaveConfig={async (epic, cfg) => {
          await onUpdateSymbolConfig(epic as SymbolEpic, cfg);
        }}
        maxMarginAllocationUsd={maxCapUsd}
        onSaveMaxMarginUsd={onSaveMaxMarginUsd}
      />

      {/* Per-Instrument Strategy Settings Modal */}
      <StrategySettingsModal
        isOpen={Boolean(strategyModalSymbol)}
        onClose={() => setStrategyModalEpic(null)}
        activeSymbol={strategyModalSymbol}
        onSaveConfig={async (epic, cfg) => {
          await onUpdateSymbolConfig(epic as SymbolEpic, cfg);
        }}
      />

      {/* Confirm Enabling AUTO Mode */}
      {autoConfirmSymbol && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#131726] border border-slate-200 dark:border-[#2A314A] rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-[#232942] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-600 dark:text-amber-400">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Enable AUTO Execution · {getCleanTicker(autoConfirmSymbol)}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-[#8B93B2]">
                    {getBrokerDisplayLabel(activeBroker)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAutoConfirmEpic(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-600 dark:text-slate-300">
              <p>
                Enabling <strong>AUTO</strong> allows the bot to open and manage live YOUtra 2-leg positions for{' '}
                <strong>{autoConfirmSymbol.name}</strong> using its saved strategy and risk parameters:
              </p>
              <div className="rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200 dark:border-[#1E253B] p-3 space-y-1 font-mono text-[11px]">
                <div>
                  Sizing:{' '}
                  {autoConfirmSymbol.config?.allocationMode === 'lot'
                    ? `${autoConfirmSymbol.config?.lot1Size ?? autoConfirmSymbol.minDealSize} + ${autoConfirmSymbol.config?.lot2Size ?? autoConfirmSymbol.minDealSize} lots`
                    : `${autoConfirmSymbol.config?.lot1MarginPct ?? 0.5}% + ${autoConfirmSymbol.config?.lot2MarginPct ?? 0.5}% Margin`}
                </div>
                <div>
                  {autoConfirmSymbol.config?.allocationMode === 'margin'
                    ? `Equity Guard: SL ${autoConfirmSymbol.config?.marginSlPct ?? 1}% / TP ${autoConfirmSymbol.config?.marginRewardPct ?? 1}%`
                    : `Exit: +3B L1 TP · L2 BE/Trail · ${autoConfirmSymbol.config?.redExit ?? 1}R/${autoConfirmSymbol.config?.greenCover ?? 1}G Rev`}
                </div>
                <div>
                  Entry: {autoConfirmSymbol.config?.greenBuy ?? 2}G / {autoConfirmSymbol.config?.redSell ?? 2}R · ATR(
                  {autoConfirmSymbol.config?.atrLen ?? 5})/{autoConfirmSymbol.config?.atrDiv ?? 5}
                </div>
              </div>
            </div>
            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-[#232942] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setAutoConfirmEpic(null)}
                className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-[#2C3452] text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white whitespace-nowrap cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(switchingEpic)}
                onClick={handleConfirmEnableAuto}
                className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold whitespace-nowrap cursor-pointer"
              >
                {switchingEpic ? 'Enabling...' : 'Confirm AUTO'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
