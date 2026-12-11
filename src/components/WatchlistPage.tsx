import React, { useState, useMemo } from 'react';
import {
  CandlestickChart,
  Search,
  SlidersHorizontal,
  TrendingUp,
  TrendingDown,
  Plus,
  X,
  ExternalLink,
  Lock,
  Zap,
  Activity,
  Check,
  RefreshCw,
  Sliders,
  Sparkles,
} from 'lucide-react';
import {
  SymbolMarket,
  Position,
  PortfolioAccount,
  SymbolEpic,
  SupportedBrokerType,
  SymbolStrategyConfig,
} from '../types/trading';
import { usePriceFlashes } from '../hooks/usePriceFlash';
import {
  ALL_BROKERS,
  getBrokerCurrencySymbol,
  getBrokerDisplayLabel,
  getBrokerShortLabel,
  getCleanTicker,
  getSymbolBroker,
  resolvePortfolioBroker,
} from '../utils/brokerScope';
import { AddInstrumentModal } from './chart/AddInstrumentModal';

interface WatchlistPageProps {
  activeBroker: SupportedBrokerType;
  onChangeActiveBroker: (broker: SupportedBrokerType) => void;
  symbols: Record<string, SymbolMarket>;
  positions: Position[];
  portfolios: PortfolioAccount[];
  selectedEpic: SymbolEpic;
  onSelectEpic: (epic: SymbolEpic) => void;
  onOpenChart: (epic: SymbolEpic) => void;
  onSwitchExecutionMode: (
    epic: SymbolEpic,
    targetAuto: boolean,
    brokerScope?: SupportedBrokerType
  ) => void | Promise<unknown>;
  onUpdateSymbolConfig: (
    epic: SymbolEpic,
    config: Partial<SymbolStrategyConfig>,
    brokerScope?: SupportedBrokerType
  ) => void | Promise<unknown>;
  onRemoveInstrument?: (
    epic: SymbolEpic
  ) => Promise<{ ok: boolean; error?: string; nextSelected?: SymbolEpic }>;
  onRefresh: () => void | Promise<void>;
}

function fmtPrice(val: number, tick: number = 0.01): string {
  if (!Number.isFinite(val)) return '0.00';
  const dec = tick >= 1 ? 1 : tick >= 0.1 ? 1 : tick >= 0.01 ? 2 : tick >= 0.001 ? 3 : 4;
  return val.toFixed(dec);
}

function getDisplayNames(sym: SymbolMarket): { primary: string; secondary: string } {
  const cleanTicker = getCleanTicker(sym);
  const map: Record<string, { primary: string; secondary: string }> = {
    XAUUSD: { primary: 'GOLD', secondary: 'XAUUSD · Gold Spot' },
    US100: { primary: 'US100', secondary: 'NASDAQ 100 · Cash' },
    USOIL: { primary: 'OIL_CRUDE', secondary: 'USOIL · Crude Oil' },
    BTCUSD: { primary: 'BTCUSD', secondary: 'BTC/USD · Bitcoin' },
    ETHUSD: { primary: 'ETHUSD', secondary: 'ETH/USD · Ethereum' },
  };
  if (map[sym.epic]) return map[sym.epic];
  return { primary: cleanTicker, secondary: sym.name || cleanTicker };
}

export const WatchlistPage: React.FC<WatchlistPageProps> = ({
  activeBroker,
  onChangeActiveBroker,
  symbols,
  positions,
  portfolios,
  selectedEpic,
  onSelectEpic,
  onOpenChart,
  onSwitchExecutionMode,
  onUpdateSymbolConfig,
  onRemoveInstrument,
  onRefresh,
}) => {
  const priceFlashes = usePriceFlashes(symbols);
  const [searchFilter, setSearchFilter] = useState<string>('');
  const [modeFilter, setModeFilter] = useState<'ALL' | 'AUTO' | 'MANUAL'>('ALL');
  const [biasFilter, setBiasFilter] = useState<'ALL' | 'BULLISH' | 'BEARISH'>('ALL');
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [togglingEpic, setTogglingEpic] = useState<string | null>(null);

  const brokerSymbols = useMemo(() => {
    return Object.values(symbols).filter(s => getSymbolBroker(s) === activeBroker);
  }, [symbols, activeBroker]);

  const filteredSymbols = useMemo(() => {
    return brokerSymbols.filter(s => {
      const q = searchFilter.trim().toLowerCase();
      if (q) {
        const matchesName =
          s.epic.toLowerCase().includes(q) ||
          (s.name && s.name.toLowerCase().includes(q)) ||
          getCleanTicker(s).toLowerCase().includes(q);
        if (!matchesName) return false;
      }

      const isAuto =
        s.config.brokerAutoMode && typeof s.config.brokerAutoMode[activeBroker] === 'boolean'
          ? Boolean(s.config.brokerAutoMode[activeBroker])
          : Boolean(s.config.autoMode);

      if (modeFilter === 'AUTO' && !isAuto) return false;
      if (modeFilter === 'MANUAL' && isAuto) return false;

      if (biasFilter === 'BULLISH' && s.trend !== 1) return false;
      if (biasFilter === 'BEARISH' && s.trend !== -1) return false;

      return true;
    });
  }, [brokerSymbols, searchFilter, modeFilter, biasFilter, activeBroker]);

  const counts = useMemo(() => {
    let autoCount = 0;
    let manualCount = 0;
    let bullishCount = 0;
    let bearishCount = 0;

    for (const s of brokerSymbols) {
      const isAuto =
        s.config.brokerAutoMode && typeof s.config.brokerAutoMode[activeBroker] === 'boolean'
          ? Boolean(s.config.brokerAutoMode[activeBroker])
          : Boolean(s.config.autoMode);
      if (isAuto) autoCount++;
      else manualCount++;

      if (s.trend === 1) bullishCount++;
      else if (s.trend === -1) bearishCount++;
    }

    return { total: brokerSymbols.length, autoCount, manualCount, bullishCount, bearishCount };
  }, [brokerSymbols, activeBroker]);

  const activeBrokerLabel = getBrokerDisplayLabel(activeBroker);
  const activeCurrency = getBrokerCurrencySymbol(activeBroker);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const handleToggleAuto = async (sym: SymbolMarket) => {
    const isCurrentlyAuto =
      sym.config.brokerAutoMode && typeof sym.config.brokerAutoMode[activeBroker] === 'boolean'
        ? Boolean(sym.config.brokerAutoMode[activeBroker])
        : Boolean(sym.config.autoMode);

    setTogglingEpic(sym.epic);
    try {
      await onSwitchExecutionMode(sym.epic, !isCurrentlyAuto, activeBroker);
    } finally {
      setTogglingEpic(null);
    }
  };

  return (
    <div className="space-y-4 max-w-6xl w-full mx-auto pb-16 px-3.5 sm:px-5 pt-2 font-sans">
      {/* Top Banner & Watchlist Control Bar */}
      <div className="bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] rounded-2xl p-4 shadow-xs space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 dark:bg-emerald-500/20 flex items-center justify-center text-emerald-600 dark:text-emerald-400 font-bold shrink-0">
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-extrabold text-slate-900 dark:text-white tracking-tight">
                  Watchlist
                </h1>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-[#1a2333] text-slate-700 dark:text-slate-300 border border-slate-200/80 dark:border-[#2a364a] tabular-nums">
                  {counts.total} Instruments
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Live Renko ATR feeds, Supertrend &amp; Hilega-Milega momentum gates
              </p>
            </div>
          </div>

          {/* Broker Switcher & Action Buttons */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex p-0.5 rounded-xl bg-slate-100 dark:bg-[#121824] border border-slate-200/80 dark:border-[#1f2937]">
              {ALL_BROKERS.map(b => (
                <button
                  key={b}
                  type="button"
                  onClick={() => onChangeActiveBroker(b)}
                  className={`h-7 px-3 rounded-lg text-xs font-bold transition cursor-pointer ${
                    activeBroker === b
                      ? 'bg-white dark:bg-[#1f2937] text-slate-950 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {getBrokerShortLabel(b)}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="h-8 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs transition"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>

            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              className="h-8 w-8 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#121824] dark:hover:bg-[#1a2333] text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-[#1f2937] flex items-center justify-center cursor-pointer transition disabled:opacity-50"
              title="Refresh Watchlist Feeds"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Filter Pills & Live Metric Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1 border-t border-slate-100 dark:border-[#18202f]">
          {/* Search Input */}
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchFilter}
              onChange={e => setSearchFilter(e.target.value)}
              placeholder={`Filter ${activeBrokerLabel} scripts…`}
              className="w-full h-8 pl-8 pr-3 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200/80 dark:border-[#1c2432] text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-emerald-500 transition"
            />
            {searchFilter && (
              <button
                type="button"
                onClick={() => setSearchFilter('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Mode & Bias Filters */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-[#121824] border border-slate-200/80 dark:border-[#1f2937] text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setModeFilter('ALL')}
                className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                  modeFilter === 'ALL'
                    ? 'bg-white dark:bg-[#1f2937] text-slate-950 dark:text-white shadow-2xs'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                All Modes
              </button>
              <button
                type="button"
                onClick={() => setModeFilter('AUTO')}
                className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                  modeFilter === 'AUTO'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                AUTO ({counts.autoCount})
              </button>
              <button
                type="button"
                onClick={() => setModeFilter('MANUAL')}
                className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                  modeFilter === 'MANUAL'
                    ? 'bg-white dark:bg-[#1f2937] text-slate-950 dark:text-white shadow-2xs'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                MANUAL ({counts.manualCount})
              </button>
            </div>

            <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-[#121824] border border-slate-200/80 dark:border-[#1f2937] text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setBiasFilter('ALL')}
                className={`px-2.5 py-1 rounded-md transition cursor-pointer ${
                  biasFilter === 'ALL'
                    ? 'bg-white dark:bg-[#1f2937] text-slate-950 dark:text-white shadow-2xs'
                    : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                All Bias
              </button>
              <button
                type="button"
                onClick={() => setBiasFilter('BULLISH')}
                className={`px-2 py-1 rounded-md transition cursor-pointer ${
                  biasFilter === 'BULLISH'
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'text-emerald-600 dark:text-emerald-400 hover:text-emerald-700'
                }`}
              >
                ▲ Bull ({counts.bullishCount})
              </button>
              <button
                type="button"
                onClick={() => setBiasFilter('BEARISH')}
                className={`px-2 py-1 rounded-md transition cursor-pointer ${
                  biasFilter === 'BEARISH'
                    ? 'bg-rose-600 text-white shadow-2xs'
                    : 'text-rose-600 dark:text-rose-400 hover:text-rose-700'
                }`}
              >
                ▼ Bear ({counts.bearishCount})
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Watchlist Cards Grid */}
      {filteredSymbols.length === 0 ? (
        <div className="bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] rounded-2xl p-8 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center mx-auto text-slate-400">
            <Search className="w-6 h-6" />
          </div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            No instruments found
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
            {searchFilter
              ? `No instruments match "${searchFilter}" in ${activeBrokerLabel}. Try clearing your search.`
              : `Your ${activeBrokerLabel} watchlist has no items in this filter.`}
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchFilter('');
              setModeFilter('ALL');
              setBiasFilter('ALL');
            }}
            className="h-8 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 transition cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {filteredSymbols.map(sym => {
            const names = getDisplayNames(sym);
            const isSelected = selectedEpic === sym.epic;
            const flash = priceFlashes[sym.epic];
            const change24h = Number(sym.change24h || 0);
            const isGreenTrend = sym.trend === 1;

            const isAuto =
              sym.config.brokerAutoMode && typeof sym.config.brokerAutoMode[activeBroker] === 'boolean'
                ? Boolean(sym.config.brokerAutoMode[activeBroker])
                : Boolean(sym.config.autoMode);

            const stEnabled = Boolean(sym.config.useSupertrend);
            const hmEnabled = Boolean(sym.config.useHilegaMilega);
            const stBull = (sym.diagnostics?.supertrendDirection ?? sym.trend) !== -1;

            const spread =
              sym.bid && sym.ask && sym.ask >= sym.bid ? sym.ask - sym.bid : 0;

            const openPosCount = positions.filter(
              p => p.epic === sym.epic && resolvePortfolioBroker(p.brokerType) === activeBroker
            ).length;

            return (
              <div
                key={sym.epic}
                className={`rounded-2xl bg-white dark:bg-[#0e131b] border transition-all p-4 space-y-3 shadow-xs hover:shadow-md ${
                  isSelected
                    ? 'border-emerald-500/80 dark:border-emerald-500/60 ring-2 ring-emerald-500/10'
                    : 'border-slate-200/90 dark:border-[#1f2937]'
                } ${
                  flash === 'up'
                    ? 'animate-flash-up'
                    : flash === 'down'
                    ? 'animate-flash-down'
                    : ''
                }`}
              >
                {/* Header Row: Symbol, Alias, Open Positions Badge, Remove */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
                        {names.primary}
                      </span>
                      {openPosCount > 0 && (
                        <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-400 dark:border-emerald-500/40 tabular-nums">
                          {openPosCount} Open
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-medium text-slate-400 dark:text-slate-500 truncate mt-0.5">
                      {names.secondary}
                    </div>
                  </div>

                  {/* Mode Badge / Toggle */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={togglingEpic === sym.epic}
                      onClick={() => handleToggleAuto(sym)}
                      className={`h-7 px-2.5 rounded-lg text-[10.5px] font-extrabold flex items-center gap-1 cursor-pointer transition ${
                        isAuto
                          ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs'
                          : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-[#243043]'
                      }`}
                      title={isAuto ? 'Click to switch to MANUAL' : 'Click to activate AUTO bot'}
                    >
                      {isAuto ? <Zap className="w-3 h-3 fill-current" /> : <Lock className="w-3 h-3" />}
                      <span>{isAuto ? 'AUTO' : 'MANUAL'}</span>
                    </button>

                    {sym.isCustom && onRemoveInstrument && (
                      <button
                        type="button"
                        onClick={() => onRemoveInstrument(sym.epic)}
                        className="h-7 w-7 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center justify-center transition cursor-pointer"
                        title={`Remove ${names.primary} from Watchlist`}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Price Display Strip */}
                <div className="flex items-baseline justify-between gap-2 pt-1 border-t border-slate-100 dark:border-[#18202f]">
                  <div>
                    <div className="text-xl font-extrabold text-slate-900 dark:text-white tabular-nums tracking-tight">
                      {activeCurrency}
                      {fmtPrice(sym.cmp, sym.tick)}
                    </div>
                    <div className="text-[10px] text-slate-400 dark:text-slate-500 tabular-nums">
                      H: {fmtPrice(sym.high23h, sym.tick)} &nbsp;S:{' '}
                      {fmtPrice(spread, sym.tick)} &nbsp;L: {fmtPrice(sym.low23h, sym.tick)}
                    </div>
                  </div>

                  <div className="text-right">
                    <div
                      className={`text-xs font-extrabold tabular-nums flex items-center justify-end gap-0.5 ${
                        change24h >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {change24h >= 0 ? (
                        <TrendingUp className="w-3 h-3 shrink-0" />
                      ) : (
                        <TrendingDown className="w-3 h-3 shrink-0" />
                      )}
                      <span>
                        {change24h >= 0 ? '+' : ''}
                        {change24h.toFixed(2)}%
                      </span>
                    </div>
                    <div className="text-[10.5px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                      {isGreenTrend ? (
                        <span className="text-emerald-600 dark:text-emerald-400">
                          ▲ {sym.greenRun}G Run
                        </span>
                      ) : (
                        <span className="text-rose-600 dark:text-rose-400">
                          ▼ {sym.redRun}R Run
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Direct Bid / Ask Strip */}
                <div className="grid grid-cols-2 gap-2">
                  <div className="p-2 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200/80 dark:border-[#1a2333] text-left">
                    <span className="text-[9.5px] uppercase font-bold text-slate-400 dark:text-slate-500 block">
                      Sell (Bid)
                    </span>
                    <span className="text-xs font-extrabold text-rose-600 dark:text-rose-400 tabular-nums block mt-0.5">
                      {activeCurrency}
                      {fmtPrice(sym.bid || sym.cmp, sym.tick)}
                    </span>
                  </div>
                  <div className="p-2 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200/80 dark:border-[#1a2333] text-right">
                    <span className="text-[9.5px] uppercase font-bold text-slate-400 dark:text-slate-500 block">
                      Buy (Ask)
                    </span>
                    <span className="text-xs font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums block mt-0.5">
                      {activeCurrency}
                      {fmtPrice(sym.ask || sym.cmp, sym.tick)}
                    </span>
                  </div>
                </div>

                {/* Renko & Strategy Metrics */}
                <div className="p-2.5 rounded-xl bg-slate-50/80 dark:bg-[#090d14]/80 border border-slate-200/60 dark:border-[#1a2333] space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                    <span className="text-slate-400 dark:text-slate-500 font-medium">Renko Brick (23h ATR):</span>
                    <strong className="text-slate-900 dark:text-white tabular-nums">
                      {activeCurrency}
                      {fmtPrice(sym.brickSize, sym.tick)}
                    </strong>
                  </div>

                  <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                    <span className="text-slate-400 dark:text-slate-500 font-medium">Dual Confirmation:</span>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded ${
                          stEnabled
                            ? stBull
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
                              : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400'
                            : 'bg-slate-100 text-slate-500 dark:bg-slate-800'
                        }`}
                      >
                        ST {stEnabled ? (stBull ? 'BULL' : 'BEAR') : 'OFF'}
                      </span>
                      <span
                        className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded ${
                          hmEnabled
                            ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-400'
                            : 'bg-slate-100 text-slate-500 dark:bg-slate-800'
                        }`}
                      >
                        HM {hmEnabled ? 'ACTIVE' : 'OFF'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-slate-600 dark:text-slate-300">
                    <span className="text-slate-400 dark:text-slate-500 font-medium">AUTO Exit:</span>
                    <span className="font-semibold text-slate-700 dark:text-slate-300 text-[10.5px]">
                      3B TP · BE &amp; 2-Stage Trail
                    </span>
                  </div>
                </div>

                {/* Bottom Action Strip: Open in Chart */}
                <div className="pt-1 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectEpic(sym.epic);
                      onOpenChart(sym.epic);
                    }}
                    className="flex-1 h-9 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer shadow-xs"
                  >
                    <CandlestickChart className="w-3.5 h-3.5" />
                    <span>Open in Chart</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add Instrument Modal */}
      {showAddModal && (
        <AddInstrumentModal
          open={showAddModal}
          onClose={() => setShowAddModal(false)}
          activeBroker={activeBroker}
          onChangeActiveBroker={onChangeActiveBroker}
          symbols={symbols}
          positions={positions}
          portfolios={portfolios}
          onSelectEpic={onSelectEpic}
          onInstrumentAdded={(newEpic, addedBroker) => {
            if (addedBroker) onChangeActiveBroker(addedBroker);
            void onRefresh();
            onSelectEpic(newEpic);
          }}
          onInstrumentRemoved={(removedEpic, nextSelected) => {
            void onRefresh();
            if (selectedEpic === removedEpic && nextSelected) {
              onSelectEpic(nextSelected);
            }
          }}
        />
      )}
    </div>
  );
};
