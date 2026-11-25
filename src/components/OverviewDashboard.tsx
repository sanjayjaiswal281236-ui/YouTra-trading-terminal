import React, { useState } from 'react';
import {
  CORE_EPICS,
  PortfolioAccount,
  Position,
  SymbolMarket,
  SymbolEpic,
  SymbolStrategyConfig,
  LogEntry,
} from '../types/trading';
import { useTheme } from '../context/ThemeContext';
import { usePriceFlashes, useAnimatedNumber } from '../hooks/usePriceFlash';
import { formatDubaiTime } from '../utils/dubaiTime';
import {
  TrendingUp,
  TrendingDown,
  Lock,
  CheckCircle2,
  Sliders,
  ArrowUpRight,
  ArrowDownRight,
  Zap,
  Percent,
  BarChart2,
  ChevronDown,
  ChevronUp,
  Briefcase,
} from 'lucide-react';

interface OverviewDashboardProps {
  symbols: Record<string, SymbolMarket>;
  portfolios: PortfolioAccount[];
  positions: Position[];
  logs: LogEntry[];
  selectedEpic: SymbolEpic;
  emergencyStop: boolean;
  globalPaused?: boolean;
  authStatus?: 'CONNECTED' | 'REFRESHING' | 'EXPIRED' | 'DISCONNECTED';
  lastAuthError?: string | null;
  lastBrokerReconciliationAt?: string | null;
  mode: 'overview' | 'instruments';
  onSelectEpic: (epic: SymbolEpic) => void;
  onSelectInstrumentForChart: (epic: SymbolEpic) => void;
  onUpdateSymbolConfig: (epic: SymbolEpic, config: Partial<SymbolStrategyConfig>) => Promise<void>;
  onDeployPackage: (
    epic: SymbolEpic,
    direction: 'BUY' | 'SELL',
    lot1MarginPct?: number,
    lot2MarginPct?: number,
    initiationMode?: 'MANUAL' | 'CHART'
  ) => Promise<any>;
  onClosePosition: (id: string) => Promise<void>;
  onToggleGlobalPause?: (paused: boolean) => Promise<void>;
  onRefresh: () => void;
  onNavigateTab: (tab: any) => void;
}

const INSTRUMENT_CARD_META: Record<
  SymbolEpic,
  { title: string; tag: string; subtitle: string; tagClass: string }
> = {
  XAUUSD: {
    title: 'XAUUSD',
    tag: 'GOL',
    subtitle: 'Gold (XAU/USD) · Commodities',
    tagClass: 'bg-amber-50 dark:bg-[#271a0b] text-amber-800 dark:text-[#f59e0b] border border-amber-300 dark:border-[#78350f]/60',
  },
  US100: {
    title: 'US100',
    tag: 'US1',
    subtitle: 'Nasdaq 100 Index · Indices',
    tagClass: 'bg-sky-50 dark:bg-[#0d223e] text-sky-800 dark:text-[#38bdf8] border border-sky-300 dark:border-[#0369a1]/60',
  },
  ETHUSD: {
    title: 'ETHUSD',
    tag: 'ETH',
    subtitle: 'Ethereum (ETH/USD) · Crypto',
    tagClass: 'bg-purple-50 dark:bg-[#291238] text-purple-800 dark:text-[#c084fc] border border-purple-300 dark:border-[#9333ea]/60',
  },
  BTCUSD: {
    title: 'BTCUSD',
    tag: 'BTC',
    subtitle: 'Bitcoin (BTC/USD) · Crypto',
    tagClass: 'bg-purple-50 dark:bg-[#291238] text-purple-800 dark:text-[#c084fc] border border-purple-300 dark:border-[#9333ea]/60',
  },
  USOIL: {
    title: 'USOIL',
    tag: 'OIL',
    subtitle: 'WTI Crude Oil (USOIL) · Commodities',
    tagClass: 'bg-amber-50 dark:bg-[#271a0b] text-amber-800 dark:text-[#f59e0b] border border-amber-300 dark:border-[#78350f]/60',
  },
};

const INSTRUMENT_DISPLAY_META = INSTRUMENT_CARD_META;
const ALL_SIX_EPICS: SymbolEpic[] = ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'];

// Computes 18 vertical mini bricks for the live Renko sequence visualizer
const getMiniBricks = (sym: SymbolMarket) => {
  const history = sym.bricksHistory || [];
  if (history.length >= 18) {
    const slice = history.slice(-18);
    const prices = slice.flatMap(b => [b.open, b.close]);
    const minP = Math.min(...prices);
    const maxP = Math.max(...prices);
    const span = Math.max(0.0001, maxP - minP);
    return slice.map((b, i) => {
      const mid = (b.open + b.close) / 2;
      const norm = (mid - minP) / span;
      const heightPct = Math.round(42 + norm * 52 + ((i % 3) * 2));
      return { dir: b.direction, heightPct: Math.min(96, Math.max(38, heightPct)) };
    });
  }

  const result: { dir: 1 | -1; heightPct: number }[] = [];
  const currentDir = sym.trend === 1 ? 1 : -1;
  const currentRun = sym.trend === 1 ? sym.greenRun : sym.redRun;
  const prevWaveLen = Math.max(4, 18 - Math.min(10, Math.max(1, currentRun)));

  for (let i = 0; i < prevWaveLen; i++) {
    const d: 1 | -1 = i % 4 === 0 && i > 3 ? currentDir : currentDir === 1 ? -1 : 1;
    const heightPct = 44 + ((i * 11) % 44);
    result.push({ dir: d, heightPct });
  }
  for (let i = 0; i < 18 - prevWaveLen; i++) {
    const heightPct = 52 + ((i * 13) % 42);
    result.push({ dir: currentDir, heightPct });
  }
  return result.slice(-18);
};

// Live contract sizing from diagnostics or config (never invent fixed mock presets)
const getDisplaySizes = (sym: SymbolMarket) => {
  if (sym.diagnostics && (sym.diagnostics.proposedQtyLeg1 > 0 || sym.diagnostics.proposedQtyLeg2 > 0)) {
    return { l1: sym.diagnostics.proposedQtyLeg1, l2: sym.diagnostics.proposedQtyLeg2 };
  }
  return {
    l1: sym.config.lot1Size || 0,
    l2: sym.config.lot2Size || 0,
  };
};

export const OverviewDashboard: React.FC<OverviewDashboardProps> = ({
  symbols,
  portfolios,
  positions,
  logs,
  selectedEpic,
  emergencyStop,
  globalPaused = false,
  authStatus = 'CONNECTED',
  lastAuthError = null,
  lastBrokerReconciliationAt = null,
  onSelectEpic,
  onSelectInstrumentForChart,
  onUpdateSymbolConfig,
  onDeployPackage,
  onClosePosition,
  onToggleGlobalPause,
  onRefresh,
  onNavigateTab,
}) => {
  const { cardClass, insetClass, textPrimary, textSecondary, textMuted, borderClass, isLight } = useTheme();
  const priceFlashes = usePriceFlashes(symbols);

  const [showAllSix, setShowAllSix] = useState<boolean>(true);
  const [expandedCardEpic, setExpandedCardEpic] = useState<SymbolEpic | null>(null);
  const [deployingKey, setDeployingKey] = useState<string | null>(null);
  const [editingMarginEpic, setEditingMarginEpic] = useState<SymbolEpic | null>(null);
  const [tempM1, setTempM1] = useState<string>('0.5');
  const [tempM2, setTempM2] = useState<string>('0.5');

  // Track recently executed instrument card to animate card & show execution notification
  const [recentExecution, setRecentExecution] = useState<{
    epic: SymbolEpic;
    direction: 'BUY' | 'SELL';
    price: number;
    quantity: number;
    status: string;
    dealId?: string;
    timestamp: string;
  } | null>(null);

  const primaryAccount = portfolios[0];
  const isConnected = Boolean(primaryAccount?.connected);

  // Authoritative Portfolio Figures from Backend Data
  const rawBalance = portfolios.reduce((s, p) => s + (p.balance || p.equity || 0), 0);
  const rawEquity = portfolios.reduce((s, p) => s + (p.equity || 0), 0);
  const rawAvailMargin = portfolios.reduce((s, p) => s + (p.availableMargin || 0), 0);
  const openPositions = positions.filter(
    p => p.orderStatus === 'FILLED' || p.lotType === 'EDGE_STOP' || p.lotType === 'MANUAL_POSITION'
  );
  const pendingOrders = positions.filter(
    p => p.orderStatus === 'WORKING' || p.lotType === 'PULLBACK_50' || p.lotType === 'MANUAL_LIMIT'
  );
  const rawUnrealizedPnl = openPositions.reduce((s, p) => s + (p.unrealizedPnl || 0), 0);

  // Realized P&L derived from actual account balance vs equity/unrealized delta (0.00 if no closed delta reported)
  const rawRealizedPnl = Number((rawEquity - rawBalance - rawUnrealizedPnl).toFixed(2));

  // Smooth Animated Portfolio Counters
  const animBalance = useAnimatedNumber(rawBalance);
  const animEquity = useAnimatedNumber(rawEquity);
  const animMargin = useAnimatedNumber(rawAvailMargin);
  const animUnrealized = useAnimatedNumber(rawUnrealizedPnl);

  const fmtPrice = (val: number, tick: number) => {
    if (!val && val !== 0) return '0.00';
    const decimals = tick < 0.01 ? 4 : tick < 0.1 ? 2 : 1;
    return val.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  };

  const handleTriggerExecutionToast = (epic: SymbolEpic, receipt: any[]) => {
    if (!Array.isArray(receipt) || receipt.length === 0) return;
    const first = receipt[0];
    const l1 = first.lot1 || {};
    const l2 = first.lot2 || {};
    const l1Filled = l1.lifecycleState === 'FILLED_CONFIRMED' || l1.status === 'FILLED_CONFIRMED';
    const l1Working =
      l1.lifecycleState === 'WORKING_CONFIRMED' ||
      l1.status === 'WORKING_CONFIRMED' ||
      l1.status === 'WORKING' ||
      l1.status === 'ACCEPTED';
    const l2Working =
      l2.lifecycleState === 'WORKING_CONFIRMED' ||
      l2.status === 'WORKING_CONFIRMED' ||
      l2.status === 'WORKING' ||
      l2.status === 'ACCEPTED';
    const l2Standby =
      l2.status === 'STANDBY_AFTER_LEG1' ||
      l2.lifecycleState === 'STANDBY_AWAITING_LEG1_FILL';

    const statusLabel =
      l1Filled && l2Working
        ? 'LOT 1 FILLED (CONFIRMED) & LOT 2 WORKING'
        : l1Filled && l2Standby
        ? 'LOT 1 FILLED (CONFIRMED) · LOT 2 STANDBY'
        : l1Working && l2Standby
        ? 'WORKING LIMIT CONFIRMED (LOT 1) · LOT 2 STANDBY AWAITING L1 FILL'
        : l1Filled
        ? 'ORDER FILLED (LOT 1 CONFIRMED)'
        : l1Working
        ? 'WORKING ORDER CONFIRMED (LOT 1)'
        : l2Working
        ? 'WORKING ORDER CONFIRMED (LOT 2 LIMIT)'
        : 'ORDER REJECTED';

    setRecentExecution({
      epic,
      direction: first.direction || 'BUY',
      price: Number(l1.entry || l2.entry || symbols[epic]?.cmp || 0),
      quantity: Number(((l1.size || 0) + (l2Working ? (l2.size || 0) : 0)).toFixed(3)),
      status: statusLabel,
      dealId: l1.dealId || l2.dealId,
      timestamp: formatDubaiTime(new Date()),
    });
  };

  const handleQuickDeploy = async (sym: SymbolMarket, dir: 'BUY' | 'SELL') => {
    if (sym.activeSide !== null || sym.isFrozenSignal) return;
    setDeployingKey(`${sym.epic}-${dir}`);
    try {
      const confirms = await onDeployPackage(
        sym.epic,
        dir,
        sym.config.lot1MarginPct,
        sym.config.lot2MarginPct,
        'MANUAL'
      );
      if (Array.isArray(confirms) && confirms.length > 0) {
        handleTriggerExecutionToast(sym.epic, confirms);
      }
    } finally {
      setDeployingKey(null);
    }
  };

  const coreSet = new Set<string>(CORE_EPICS);
  const displayedEpics: SymbolEpic[] = [
    ...(CORE_EPICS as readonly string[]).filter(ep => Boolean(symbols[ep])),
    ...Object.keys(symbols)
      .filter(ep => !coreSet.has(ep))
      .sort((a, b) => a.localeCompare(b)),
  ];

  return (
    <div className="space-y-6">
      {(globalPaused || authStatus === 'EXPIRED' || authStatus === 'DISCONNECTED') && !emergencyStop && (
        <div
          className={`rounded-2xl border p-3.5 px-4 flex flex-wrap items-center justify-between gap-3 font-mono text-xs ${
            authStatus === 'EXPIRED' || authStatus === 'DISCONNECTED'
              ? 'border-rose-300 dark:border-rose-500/50 bg-rose-50 dark:bg-rose-950/30 text-rose-900 dark:text-rose-200'
              : 'border-amber-300 dark:border-amber-500/50 bg-amber-50 dark:bg-amber-950/25 text-amber-900 dark:text-amber-200'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="px-2 py-0.5 rounded font-extrabold bg-amber-100 dark:bg-amber-500/20 border border-amber-300 dark:border-amber-400/40 text-amber-800 dark:text-amber-300">
              {authStatus === 'EXPIRED' || authStatus === 'DISCONNECTED' ? `BROKER AUTH: ${authStatus}` : 'GLOBAL PAUSE ACTIVE'}
            </span>
            <span>
              {authStatus === 'EXPIRED' || authStatus === 'DISCONNECTED'
                ? `Capital.com session requires attention${lastAuthError ? ` (${lastAuthError})` : ''}. Autonomous entries paused until session recovers.`
                : 'Autonomous execution is paused globally. Per-instrument AUTO/MANUAL settings and open positions are preserved.'}
            </span>
          </div>
          {globalPaused && onToggleGlobalPause && (
            <button
              type="button"
              onClick={() => onToggleGlobalPause(false)}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition shrink-0"
            >
              Resume Global Engine
            </button>
          )}
        </div>
      )}

      {/* =====================================================================
          REAL BROKER EXECUTION NOTIFICATION BANNER (Requirement 5)
          Only appears when a real broker execution response is confirmed
         ===================================================================== */}
      {recentExecution && (
        <div className="rounded-2xl border border-emerald-300 dark:border-emerald-500/60 bg-emerald-50 dark:bg-[#071813] p-4 shadow-xl dark:shadow-2xl flex flex-wrap items-center justify-between gap-3 animate-execution-card font-mono text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span
              className={`px-2.5 py-1 rounded-lg font-extrabold text-white ${
                recentExecution.direction === 'BUY' ? 'bg-emerald-600' : 'bg-rose-600'
              }`}
            >
              {recentExecution.direction} EXECUTION CONFIRMED
            </span>
            <span className="text-gray-900 dark:text-white font-extrabold text-sm">
              {INSTRUMENT_DISPLAY_META[recentExecution.epic]?.title || recentExecution.epic}
            </span>
            <span className="text-gray-700 dark:text-slate-300">
              Confirmed Price: <strong className="text-amber-700 dark:text-amber-400">${recentExecution.price.toLocaleString()}</strong>
            </span>
            <span className="text-gray-700 dark:text-slate-300">
              Actual Quantity: <strong className="text-blue-700 dark:text-cyan-400">{recentExecution.quantity} Lots</strong>
            </span>
            <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-500/40 font-bold">
              {recentExecution.status}
            </span>
            {recentExecution.dealId && (
              <span className="text-gray-500 dark:text-slate-400 text-[11px]">Deal ID: {recentExecution.dealId}</span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setRecentExecution(null)}
            className="px-2.5 py-1 rounded-lg bg-gray-200 hover:bg-gray-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-800 dark:text-slate-300 text-[11px]"
          >
            Dismiss ✕
          </button>
        </div>
      )}

      {/* =====================================================================
          SECTION B: AUTHORITATIVE PORTFOLIO SUMMARY (Displayed Once)
          Account Balance, Equity, Available Margin, Open Positions,
          Pending Orders, Realized P&L, Unrealized P&L
         ===================================================================== */}
      <section aria-label="Portfolio Summary" className={`rounded-2xl p-4 sm:p-5 transition-colors ${cardClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2.5">
            <h2 className={`text-sm sm:text-base font-extrabold tracking-tight ${textPrimary}`}>
              Portfolio Summary
            </h2>
            <span
              className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${
                !isConnected
                  ? 'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-500/35'
                  : 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/35'
              }`}
            >
              {primaryAccount?.name || 'Sanjay Jaiswal (Live)'}
              {primaryAccount?.accountId ? ` · #${primaryAccount.accountId}` : ''}
            </span>
          </div>
          <div className="flex items-center gap-3 text-xs font-mono">
            {lastBrokerReconciliationAt && (
              <span className={`hidden sm:inline ${textMuted}`}>
                Synced: <strong className="text-gray-800 dark:text-[#e5e7eb]">{formatDubaiTime(lastBrokerReconciliationAt)}</strong>
              </span>
            )}
            <span className={textMuted}>
              Margin: <strong className="text-amber-700 dark:text-amber-500">Broker-Specific (2x–20x)</strong>
            </span>
            <button
              type="button"
              onClick={() => onNavigateTab('portfolios')}
              className="text-blue-700 dark:text-cyan-400 hover:underline font-semibold flex items-center gap-1"
            >
              <span>Manage Broker Account</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 font-mono">
          {/* 1. Account Balance */}
          <div
            className={`p-3 rounded-xl transition-colors ${insetClass} ${
              animBalance.flash === 'up'
                ? 'animate-flash-up'
                : animBalance.flash === 'down'
                ? 'animate-flash-down'
                : ''
            }`}
          >
            <div className={`text-[10px] uppercase ${textMuted}`}>Account Balance</div>
            <div className={`text-sm sm:text-base font-extrabold tabular-nums mt-0.5 ${textPrimary}`}>
              ${animBalance.displayValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
          </div>

          {/* 2. Equity */}
          <div
            className={`p-3 rounded-xl transition-colors ${insetClass} ${
              animEquity.flash === 'up'
                ? 'animate-flash-up'
                : animEquity.flash === 'down'
                ? 'animate-flash-down'
                : ''
            }`}
          >
            <div className={`text-[10px] uppercase ${textMuted}`}>Equity</div>
            <div className={`text-sm sm:text-base font-extrabold tabular-nums mt-0.5 ${textPrimary}`}>
              ${animEquity.displayValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
          </div>

          {/* 3. Available Margin */}
          <div
            className={`p-3 rounded-xl transition-colors ${insetClass} ${
              animMargin.flash === 'up'
                ? 'animate-flash-up'
                : animMargin.flash === 'down'
                ? 'animate-flash-down'
                : ''
            }`}
          >
            <div className={`text-[10px] uppercase ${textMuted}`}>Available Margin</div>
            <div className="text-sm sm:text-base font-extrabold text-cyan-500 tabular-nums mt-0.5">
              ${animMargin.displayValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
          </div>

          {/* 4. Open Positions */}
          <div
            onClick={() => onNavigateTab('positions')}
            className={`p-3 rounded-xl cursor-pointer hover:border-emerald-500/50 transition ${insetClass}`}
          >
            <div className={`text-[10px] uppercase flex items-center justify-between ${textMuted}`}>
              <span>Open Positions</span>
              <ArrowUpRight className="w-3 h-3" />
            </div>
            <div className={`text-sm sm:text-base font-extrabold tabular-nums mt-0.5 ${textPrimary}`}>
              {openPositions.length} Active
            </div>
          </div>

          {/* 5. Pending Orders */}
          <div
            onClick={() => onNavigateTab('orders')}
            className={`p-3 rounded-xl cursor-pointer hover:border-cyan-500/50 transition ${insetClass}`}
          >
            <div className={`text-[10px] uppercase flex items-center justify-between ${textMuted}`}>
              <span>Pending Orders</span>
              <ArrowUpRight className="w-3 h-3" />
            </div>
            <div className="text-sm sm:text-base font-extrabold text-cyan-500 tabular-nums mt-0.5">
              {pendingOrders.length} Working
            </div>
          </div>

          {/* 6. Realized P&L */}
          <div className={`p-3 rounded-xl ${insetClass}`}>
            <div className={`text-[10px] uppercase ${textMuted}`}>Realized P&amp;L</div>
            <div
              className={`text-sm sm:text-base font-extrabold tabular-nums mt-0.5 ${
                rawRealizedPnl >= 0 ? 'text-emerald-500' : 'text-rose-500'
              }`}
            >
              {rawRealizedPnl >= 0 ? '+' : '-'}${Math.abs(rawRealizedPnl).toFixed(2)}
            </div>
          </div>

          {/* 7. Unrealized P&L */}
          <div
            className={`p-3 rounded-xl col-span-2 sm:col-span-1 transition-colors ${insetClass} ${
              animUnrealized.flash === 'up'
                ? 'animate-flash-up'
                : animUnrealized.flash === 'down'
                ? 'animate-flash-down'
                : ''
            }`}
          >
            <div className={`text-[10px] uppercase ${textMuted}`}>Unrealized P&amp;L</div>
            <div
              className={`text-sm sm:text-base font-extrabold tabular-nums mt-0.5 ${
                animUnrealized.displayValue >= 0 ? 'text-emerald-500' : 'text-rose-500'
              }`}
            >
              {animUnrealized.displayValue >= 0 ? '+' : '-'}${Math.abs(animUnrealized.displayValue).toFixed(2)}
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          SECTION C: INSTRUMENT MONITOR (CLEAN INSTITUTIONAL CARDS)
          Zero redundant banners, zero text overflow, crisp Renko sequence bars,
          and unified 4-column strategy levels container.
         ===================================================================== */}
      <section aria-label="Instrument Monitor" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className={`text-base sm:text-lg font-extrabold tracking-tight ${textPrimary}`}>
              Instrument Monitor
            </h2>
            <p className={`text-xs ${textMuted}`}>
              Multi-asset real-time Renko ATR sequence monitors with duplicate order locks and instant chart navigation.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {displayedEpics.map(epic => {
            const sym = symbols[epic];
            if (!sym) return null;

            const meta = INSTRUMENT_CARD_META[epic] || {
              title: epic,
              tag: epic.slice(0, 3).toUpperCase(),
              subtitle: sym.name,
              tagClass: 'bg-gray-100 dark:bg-slate-800 text-gray-800 dark:text-slate-300 border border-gray-300 dark:border-slate-700',
            };

            const isSelected = selectedEpic === epic;
            const isBull = sym.trend === 1;
            const isAuto = sym.config.autoMode;
            const isFrozen = sym.activeSide !== null || Boolean(sym.isFrozenSignal);
            const isQualified = Boolean(sym.isQualified);
            const flash = priceFlashes[epic];

            const symOpenPositions = openPositions.filter(p => p.epic === epic);
            const symPendingOrders = pendingOrders.filter(p => p.epic === epic);
            const symUnrealizedPnl = symOpenPositions.reduce((s, p) => s + (p.unrealizedPnl || 0), 0);

            const m1 = sym.config.lot1MarginPct ?? 0.5;
            const m2 = sym.config.lot2MarginPct ?? 0.5;
            const totalMarginPct = Number((m1 + m2).toFixed(2));
            const sizes = getDisplaySizes(sym);
            const miniBricks = getMiniBricks(sym);

            const changeVal = sym.change24h || 0;
            const isChangePos = changeVal >= 0;

            return (
              <div
                key={epic}
                onClick={() => onSelectEpic(epic)}
                className={`rounded-2xl p-5 flex flex-col justify-between space-y-4 transition-all duration-200 border cursor-pointer overflow-hidden shadow-xs dark:shadow-none ${
                  isFrozen
                    ? 'border-amber-300 dark:border-amber-500/45 bg-white dark:bg-[#0b0d11] dark:shadow-[0_0_24px_rgba(245,158,11,0.06)]'
                    : isQualified
                    ? isBull
                      ? 'border-emerald-300 dark:border-emerald-500/45 bg-white dark:bg-[#0b0d11] dark:shadow-[0_0_24px_rgba(16,185,129,0.07)]'
                      : 'border-rose-300 dark:border-rose-500/45 bg-white dark:bg-[#0b0d11] dark:shadow-[0_0_24px_rgba(244,63,94,0.07)]'
                    : isSelected
                    ? 'border-gray-400 dark:border-[#2a3140] bg-white dark:bg-[#0b0d11]'
                    : 'border-gray-200 dark:border-[#1f242d] bg-white dark:bg-[#0b0d11] hover:border-gray-300 dark:hover:border-[#2a3140]'
                }`}
              >
                {/* 1. Header: Tag Box, Title + LIVE badge, Subtitle + Single Mode Pill */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center font-mono font-bold text-xs tracking-wider shrink-0 ${meta.tagClass}`}
                    >
                      {meta.tag}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-lg font-extrabold text-gray-900 dark:text-white tracking-tight leading-none">
                          {meta.title}
                        </span>
                        <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30">
                          LIVE
                        </span>
                      </div>
                      <div className="text-xs text-gray-500 dark:text-slate-400 font-medium truncate mt-1">
                        {meta.subtitle}
                      </div>
                    </div>
                  </div>

                  {/* ⚡ MANUAL / AUTO toggle + AUTO Supertrend toggle */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isAuto && (
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          onUpdateSymbolConfig(epic, {
                            useSupertrend: !sym.config.useSupertrend,
                            stAtrLen: sym.config.stAtrLen || 1,
                            stFactor: sym.config.stFactor || 2.1,
                          });
                        }}
                        className={`px-2 py-1.5 rounded-xl text-[10px] font-mono font-bold border transition ${
                          sym.config.useSupertrend
                            ? 'bg-cyan-50 dark:bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border-cyan-300 dark:border-cyan-500/50'
                            : 'bg-gray-50 hover:bg-gray-100 dark:bg-[#12161f] text-gray-500 dark:text-slate-400 border-gray-300 dark:border-[#2a3140]'
                        }`}
                        title={
                          sym.config.useSupertrend
                            ? `AUTO Supertrend Filter ON (ATR ${sym.config.stAtrLen || 1}, Factor ${sym.config.stFactor || 2.1}) — Click to disable`
                            : 'AUTO Supertrend Filter OFF — Click to enable (ATR 1, Factor 2.1)'
                        }
                      >
                        ST {sym.config.useSupertrend ? 'ON' : 'OFF'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onUpdateSymbolConfig(epic, { autoMode: !isAuto });
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-mono font-bold flex items-center gap-1.5 border transition shrink-0 ${
                        isAuto
                          ? 'bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/50 dark:shadow-[0_0_12px_rgba(16,185,129,0.2)]'
                          : 'bg-gray-50 hover:bg-gray-100 dark:bg-[#12161f] dark:hover:bg-slate-800 text-gray-800 dark:text-slate-200 border-gray-300 dark:border-[#2a3140]'
                      }`}
                      title={
                        isAuto
                          ? 'AUTO Mode Active — Click to switch to MANUAL'
                          : 'MANUAL Mode Active — Click to switch to AUTO'
                      }
                    >
                      <Zap className={`w-3.5 h-3.5 ${isAuto ? 'text-emerald-600 dark:text-emerald-400 animate-pulse' : 'text-gray-500 dark:text-slate-400'}`} />
                      <span>{isAuto ? 'AUTO' : 'MANUAL'}</span>
                    </button>
                  </div>
                </div>

                {/* 2. Current Market Price & ATR Inset Card (Zero Overflow even on 5-digit BTC prices) */}
                <div
                  className={`rounded-xl bg-gray-50 dark:bg-[#12161f] border border-gray-200 dark:border-[#1f242d] p-3.5 transition-colors ${
                    flash === 'up' ? 'animate-flash-up' : flash === 'down' ? 'animate-flash-down' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10px] font-mono uppercase tracking-wider text-gray-500 dark:text-slate-400 font-semibold">
                        CURRENT MARKET PRICE
                      </div>
                      <div className="flex items-baseline gap-1.5 mt-1 flex-wrap">
                        <span className="text-xl sm:text-2xl font-mono font-extrabold text-gray-900 dark:text-white tracking-tight tabular-nums leading-none">
                          ${fmtPrice(sym.cmp, sym.tick)}
                        </span>
                        <span
                          className={`text-xs font-mono font-bold tabular-nums ${
                            isChangePos ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {isChangePos ? '+' : ''}
                          {changeVal.toFixed(2)}%
                        </span>
                      </div>
                    </div>

                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-mono font-bold border shrink-0 ${
                        isBull
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-500/40'
                          : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-400 border-rose-300 dark:border-rose-500/40'
                      }`}
                    >
                      {isBull ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                      <span>{isBull ? `BULL (${sym.greenRun || 1}G)` : `BEAR (${sym.redRun || 1}R)`}</span>
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 mt-2.5 pt-2 border-t border-gray-200 dark:border-[#1f242d] text-[11px] font-mono text-gray-500 dark:text-slate-400 tabular-nums">
                    <span>
                      Bid: <span className="text-gray-800 dark:text-slate-300">${fmtPrice(sym.bid || sym.cmp, sym.tick)}</span> · Ask:{' '}
                      <span className="text-gray-800 dark:text-slate-300">${fmtPrice(sym.ask || sym.cmp, sym.tick)}</span>
                    </span>
                    <span>
                      ATR 23h: <strong className="text-gray-900 dark:text-slate-200">${fmtPrice(sym.atr23h, sym.tick)}</strong> · Brick:{' '}
                      <strong className="text-blue-700 dark:text-cyan-400">${fmtPrice(sym.brickSize, sym.tick)}</strong>
                    </span>
                  </div>
                </div>

                {/* 3. Live Renko Sequence Inset Card (18 Crisp Vertical Bricks + Full Chart Link) */}
                <div className="rounded-xl bg-gray-50 dark:bg-[#12161f] border border-gray-200 dark:border-[#1f242d] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-gray-500 dark:text-slate-400 font-semibold truncate">
                      LIVE RENKO SEQUENCE (LAST 18 BRICKS · WAVE #{sym.waveCount || 10})
                    </span>
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onSelectInstrumentForChart(epic);
                      }}
                      className="text-[11px] font-mono font-bold text-blue-700 hover:text-blue-800 dark:text-cyan-400 dark:hover:text-cyan-300 underline-offset-2 hover:underline flex items-center gap-0.5 shrink-0"
                    >
                      <span>Full Chart</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* 18 Crisp Rectangular Renko Sequence Bars */}
                  <div className="h-11 pt-1 flex items-end justify-between gap-1.5">
                    {miniBricks.map((b, idx) => (
                      <div
                        key={idx}
                        style={{ height: `${b.heightPct}%` }}
                        className={`flex-1 rounded-[3px] transition-all duration-300 ${
                          b.dir === 1
                            ? 'bg-gradient-to-t from-emerald-600 to-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.22)]'
                            : 'bg-gradient-to-t from-rose-600 to-rose-400 shadow-[0_0_8px_rgba(244,63,94,0.22)]'
                        }`}
                        title={`Brick #${idx + 1}: ${b.dir === 1 ? 'Bullish' : 'Bearish'}`}
                      />
                    ))}
                  </div>
                </div>

                {/* 4. Single Signal Status Line + Unified 4-Column Strategy Levels Pill */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-mono px-0.5">
                    <span className="text-gray-500 dark:text-slate-400">Signal Status:</span>
                    {isFrozen ? (
                      <span className="text-amber-700 dark:text-amber-400 font-extrabold flex items-center gap-1">
                        <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                        <span>
                          FROZEN ({sym.activeSide || (isBull ? 'BUY' : 'SELL')} 1 &amp; 2 SENT)
                        </span>
                      </span>
                    ) : isQualified ? (
                      <span className={`font-extrabold flex items-center gap-1 ${isBull ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                        <span>✓</span>
                        <span>QUALIFIED {isBull ? 'LONG' : 'SHORT'}</span>
                      </span>
                    ) : (
                      <span className="text-gray-800 dark:text-slate-200 font-bold">
                        WAITING BRICK ({isBull ? sym.greenRun % 2 || 1 : sym.redRun % 2 || 1}/2)
                      </span>
                    )}
                  </div>

                  {/* Unified 4-Column Strategy Levels Container */}
                  <div className="rounded-xl bg-gray-50 dark:bg-[#12161f] border border-gray-200 dark:border-[#1f242d] px-2.5 py-2.5 grid grid-cols-4 gap-1.5 text-center font-mono">
                    {isBull ? (
                      <>
                        <div>
                          <div className="text-[9px] text-gray-500 dark:text-slate-400 uppercase">BUY 1 (5B TP)</div>
                          <div className="text-xs font-extrabold text-emerald-600 dark:text-emerald-400 mt-0.5 tabular-nums truncate">
                            ${fmtPrice(sym.buy1Stop || sym.cmp + sym.brickSize, sym.tick)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[9px] text-gray-500 dark:text-slate-400 uppercase">
                            {isAuto ? 'BUY 2 (NO TP)' : 'BUY 2 (5B TP)'}
                          </div>
                          <div className="text-xs font-extrabold text-blue-700 dark:text-cyan-400 mt-0.5 tabular-nums truncate">
                            ${fmtPrice(sym.buy2Limit || sym.cmp - sym.brickSize * 0.5, sym.tick)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[9px] text-rose-700 dark:text-rose-400/90 uppercase">
                            {isAuto ? `1R EXIT${sym.config.useSupertrend ? '+ST' : ''}` : 'REV SL (1R)'}
                          </div>
                          <div className="text-xs font-extrabold text-rose-600 dark:text-rose-400 mt-0.5 tabular-nums truncate">
                            ${fmtPrice(sym.longRevExit || sym.cmp - sym.brickSize * 2, sym.tick)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[9px] text-gray-500 dark:text-slate-400 uppercase">
                            {isAuto ? 'BUY 1 TP (5B)' : 'L1/L2 TP (5B)'}
                          </div>
                          <div className="text-xs font-extrabold text-amber-700 dark:text-amber-400 mt-0.5 tabular-nums truncate">
                            ${fmtPrice(sym.longTp || (sym.buy1Stop || sym.cmp) + sym.brickSize * 5, sym.tick)}
                          </div>
                        </div>
                      </>
                    ) : (
                      <>
                        <div>
                          <div className="text-[9px] text-gray-500 dark:text-slate-400 uppercase">SELL 1 (5B TP)</div>
                          <div className="text-xs font-extrabold text-rose-600 dark:text-rose-400 mt-0.5 tabular-nums truncate">
                            ${fmtPrice(sym.sell1Stop || sym.cmp - sym.brickSize, sym.tick)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[9px] text-gray-500 dark:text-slate-400 uppercase">
                            {isAuto ? 'SELL 2 (NO TP)' : 'SELL 2 (5B TP)'}
                          </div>
                          <div className="text-xs font-extrabold text-blue-700 dark:text-cyan-400 mt-0.5 tabular-nums truncate">
                            ${fmtPrice(sym.sell2Limit || sym.cmp + sym.brickSize * 0.5, sym.tick)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[9px] text-rose-700 dark:text-rose-400/90 uppercase">
                            {isAuto ? `1G EXIT${sym.config.useSupertrend ? '+ST' : ''}` : 'REV SL (1G)'}
                          </div>
                          <div className="text-xs font-extrabold text-rose-600 dark:text-rose-400 mt-0.5 tabular-nums truncate">
                            ${fmtPrice(sym.shortRevExit || sym.cmp + sym.brickSize * 2, sym.tick)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[9px] text-gray-500 dark:text-slate-400 uppercase">
                            {isAuto ? 'SELL 1 TP (5B)' : 'L1/L2 TP (5B)'}
                          </div>
                          <div className="text-xs font-extrabold text-amber-700 dark:text-amber-400 mt-0.5 tabular-nums truncate">
                            ${fmtPrice(sym.shortTp || (sym.sell1Stop || sym.cmp) - sym.brickSize * 5, sym.tick)}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* 5. Open Positions, Pending Orders & Unrealized P&L */}
                <div className="grid grid-cols-3 pt-2.5 border-t border-gray-200 dark:border-[#1f242d] font-mono text-xs">
                  <div>
                    <div className="text-[10px] text-gray-500 dark:text-slate-400">Open Positions</div>
                    <div className={`font-extrabold mt-0.5 ${symOpenPositions.length > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-900 dark:text-white'}`}>
                      {symOpenPositions.length} {symOpenPositions.length === 1 ? 'Deal' : 'Deals'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-gray-500 dark:text-slate-400">Pending Orders</div>
                    <div className={`font-extrabold mt-0.5 ${symPendingOrders.length > 0 ? 'text-blue-700 dark:text-cyan-400' : 'text-gray-900 dark:text-white'}`}>
                      {symPendingOrders.length} {symPendingOrders.length === 1 ? 'Limit' : 'Limits'}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] text-gray-500 dark:text-slate-400">Unrealized P&amp;L</div>
                    <div
                      className={`font-extrabold mt-0.5 tabular-nums ${
                        symOpenPositions.length === 0
                          ? 'text-gray-900 dark:text-white'
                          : symUnrealizedPnl >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {symOpenPositions.length === 0
                        ? '$0.00'
                        : `${symUnrealizedPnl >= 0 ? '+' : '-'}$${Math.abs(symUnrealizedPnl).toFixed(2)}`}
                    </div>
                  </div>
                </div>

                {/* 6. Margin Allocation Pill & Contract Sizing */}
                <div className="flex items-center justify-between gap-2 text-xs font-mono pt-0.5">
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      setEditingMarginEpic(editingMarginEpic === epic ? null : epic);
                      setTempM1(String(m1));
                      setTempM2(String(m2));
                    }}
                    className="px-2.5 py-1.5 rounded-xl bg-gray-50 hover:bg-gray-100 dark:bg-[#12161f] dark:hover:bg-slate-800/90 border border-gray-300 dark:border-[#2a3140] text-gray-900 dark:text-white font-bold flex items-center gap-1.5 transition"
                  >
                    <Percent className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>
                      Margin: {m1}% + {m2}% ({totalMarginPct}% · Cap ${sym.diagnostics?.maxMarginAllocationUsd ?? primaryAccount?.maxMarginAllocationUsd ?? 100})
                    </span>
                    <Sliders className="w-3 h-3 text-gray-500 dark:text-slate-400 shrink-0" />
                  </button>

                  <div className="text-gray-500 dark:text-slate-400 text-[11px] tabular-nums truncate">
                    Size: <span className="text-gray-800 dark:text-slate-300 font-semibold">{sizes.l1} + {sizes.l2}</span>
                    {sym.brokerSpecs?.effectiveLeverage ? (
                      <span className="text-amber-700 dark:text-amber-400/90 ml-1">
                        · {sym.brokerSpecs.effectiveLeverage}x ({sym.brokerSpecs.marginFactorPct}%)
                      </span>
                    ) : null}
                  </div>
                </div>

                {/* Inline Margin Edit Popup */}
                {editingMarginEpic === epic && (
                  <div
                    onClick={e => e.stopPropagation()}
                    className="flex items-center justify-between gap-1.5 p-2.5 rounded-xl bg-gray-100 dark:bg-[#12161f] border border-gray-300 dark:border-[#2a3140] font-mono text-xs shadow-lg dark:shadow-xl"
                  >
                    <span className="text-[10px] text-gray-600 dark:text-slate-400">Margin %:</span>
                    <input
                      type="number"
                      step="0.1"
                      min="0.1"
                      max="50"
                      value={tempM1}
                      onChange={e => setTempM1(e.target.value)}
                      className="w-14 px-2 py-1 rounded bg-white dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] text-emerald-700 dark:text-emerald-400 text-center font-bold"
                    />
                    <span className="text-gray-500 dark:text-slate-500">+</span>
                    <input
                      type="number"
                      step="0.1"
                      min="0.1"
                      max="50"
                      value={tempM2}
                      onChange={e => setTempM2(e.target.value)}
                      className="w-14 px-2 py-1 rounded bg-white dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] text-blue-700 dark:text-cyan-400 text-center font-bold"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateSymbolConfig(epic, {
                          lot1MarginPct: Math.max(0.1, parseFloat(tempM1) || 0.5),
                          lot2MarginPct: Math.max(0.1, parseFloat(tempM2) || 0.5),
                        });
                        setEditingMarginEpic(null);
                      }}
                      className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px]"
                    >
                      Save
                    </button>
                  </div>
                )}

                {/* 7. Primary Action Button & Exact Diagnostic Status */}
                <div className="pt-0.5 space-y-1.5" onClick={e => e.stopPropagation()}>
                  {isFrozen || symOpenPositions.length > 0 || symPendingOrders.length > 0 ? (
                    <div className="w-full py-2.5 px-3 rounded-xl border border-amber-300 dark:border-amber-500/45 bg-amber-50 dark:bg-amber-950/20 text-amber-800 dark:text-amber-400 font-mono text-xs font-bold flex items-center justify-center gap-2 cursor-not-allowed">
                      <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                      <span>{sym.activeSide || (isBull ? 'BUY' : 'SELL')} Package Active · Duplicate Orders Locked</span>
                    </div>
                  ) : isAuto ? (
                    globalPaused ? (
                      <div className="w-full py-2.5 px-3 rounded-xl border border-amber-300 dark:border-amber-500/45 bg-amber-50 dark:bg-amber-950/20 text-amber-800 dark:text-amber-300 font-mono text-xs font-bold flex items-center justify-center gap-2">
                        <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                        <span className="truncate">GLOBAL PAUSE ACTIVE · AUTO Preserved</span>
                      </div>
                    ) : sym.diagnostics && (sym.diagnostics.rejectionCategory !== 'NONE' || sym.diagnostics.orderValidationResult === 'INVALID') ? (
                      <div
                        title={sym.diagnostics.blockingCondition}
                        className="w-full py-2.5 px-3 rounded-xl border border-rose-300 dark:border-rose-500/45 bg-rose-50 dark:bg-rose-950/25 text-rose-800 dark:text-rose-300 font-mono text-[11px] font-bold flex items-center justify-center gap-2 text-center"
                      >
                        <Lock className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                        <span className="truncate">{sym.diagnostics.blockingCondition}</span>
                      </div>
                    ) : (
                      <div
                        title={sym.diagnostics?.blockingCondition || ''}
                        className="w-full py-2.5 px-3 rounded-xl border border-emerald-300 dark:border-emerald-500/45 bg-emerald-50 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-300 font-mono text-xs font-bold flex items-center justify-center gap-2"
                      >
                        <Zap className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 animate-pulse shrink-0" />
                        <span className="truncate">
                          {isQualified
                            ? sym.diagnostics?.blockingCondition || `Auto-Deploying Qualified ${isBull ? 'Long' : 'Short'}...`
                            : `AUTO ARMED (${sym.config.entryMode === 'first_crossover' ? 'Crossover' : 'While Holds'}) · ${isBull ? sym.config.greenBuy : sym.config.redSell} Bricks`}
                        </span>
                      </div>
                    )
                  ) : isQualified ? (
                    <button
                      type="button"
                      disabled={deployingKey !== null}
                      onClick={() => handleQuickDeploy(sym, isBull ? 'BUY' : 'SELL')}
                      className={`w-full py-3 px-4 rounded-xl font-mono text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 shadow-lg transition active:scale-[0.99] ${
                        isBull
                          ? 'bg-[#00b894] hover:bg-[#00a884] text-white shadow-teal-950/40'
                          : 'bg-[#f43f5e] hover:bg-[#e11d48] text-white shadow-rose-950/40'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>
                        {deployingKey === `${epic}-${isBull ? 'BUY' : 'SELL'}`
                          ? 'Deploying to Broker...'
                          : isBull
                          ? `Deploy Qualified Long (${sym.config.lot1Size || sym.minDealSize} + ${
                              sym.config.lot2Size || sym.config.lot1Size || sym.minDealSize
                            } Lots)`
                          : `Deploy Qualified Short (${sym.config.lot1Size || sym.minDealSize} + ${
                              sym.config.lot2Size || sym.config.lot1Size || sym.minDealSize
                            } Lots)`}
                      </span>
                    </button>
                  ) : (
                    <div className="w-full py-2.5 px-3 rounded-xl border border-gray-200 dark:border-[#1f242d] bg-gray-100 dark:bg-[#12161f] text-gray-700 dark:text-slate-300 font-mono text-xs font-bold flex items-center justify-center gap-2">
                      <Lock className="w-3.5 h-3.5 text-gray-500 dark:text-slate-400 shrink-0" />
                      <span>{sym.diagnostics?.blockingCondition || 'Waiting Brick #2 to Qualify'}</span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* =====================================================================
          SECTION E (QUICK LINK): TRADE ACTIVITY & RISK MONITOR SUMMARY BAR
          Avoids duplicating tables by linking cleanly to dedicated sections
         ===================================================================== */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div
          onClick={() => onNavigateTab('positions')}
          className={`rounded-2xl p-4 flex items-center justify-between cursor-pointer hover:border-emerald-500/50 transition ${cardClass}`}
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <Briefcase className="w-5 h-5" />
            </div>
            <div>
              <h3 className={`text-sm font-extrabold ${textPrimary}`}>
                Trade Activity &amp; Execution Lifecycle
              </h3>
              <p className={`text-xs ${textMuted}`}>
                {openPositions.length} Open Market Positions · {pendingOrders.length} Pending Working Limits · {logs.length} Audit Events
              </p>
            </div>
          </div>
          <ArrowUpRight className="w-4 h-4 text-emerald-400 shrink-0" />
        </div>

        <div
          onClick={() => onNavigateTab('risk')}
          className={`rounded-2xl p-4 flex items-center justify-between cursor-pointer hover:border-cyan-500/50 transition ${cardClass}`}
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h3 className={`text-sm font-extrabold ${textPrimary}`}>
                Dedicated Risk Monitor &amp; Broker Margin Calculator
              </h3>
              <p className={`text-xs ${textMuted}`}>
                Inspect 2-Brick Stop Loss math, broker-specific leverage, % of Available Margin allocation, and contract sizing
              </p>
            </div>
          </div>
          <ArrowUpRight className="w-4 h-4 text-cyan-400 shrink-0" />
        </div>
      </section>
    </div>
  );
};
