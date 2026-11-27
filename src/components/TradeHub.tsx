import React, { useState, useMemo, useEffect } from 'react';
import {
  Check,
  RefreshCw,
  SlidersHorizontal,
  Lock,
  TrendingUp,
  TrendingDown,
  X,
  Shield,
  Clock,
} from 'lucide-react';
import {
  SymbolMarket,
  Position,
  ExternalManualPosition,
  PortfolioAccount,
  LogEntry,
  SymbolEpic,
  SymbolStrategyConfig,
  ProtectionSettings,
  ProtectionStatusSnapshot,
} from '../types/trading';
import { PublicAppUser } from '../types/users';
import { formatDubaiDateTime } from '../utils/dubaiTime';

const DUBAI_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

const FALLBACK_PROTECTION_SETTINGS: ProtectionSettings = {
  weekendShieldEnabled: true,
  dubaiStopDay: 6,
  dubaiStopTime: '01:30',
  entryCutoffBeforeStopMin: 45,
  dubaiStartDay: 1,
  dubaiStartTime: '02:25',
  mondayCooldownMin: 25,
  hardSlEnabled: true,
  hardSlBricks: 3.5,
  spreadGuardEnabled: true,
  maxSpreadMultiplier: 3.0,
  leg2TrailingEnabled: true,
  leg2TrailingActivationBricks: 2.0,
  leg2TrailingDistanceBricks: 2.5,
};

function formatCountdownMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (d > 0) return `${d}d ${pad(h)}h ${pad(m)}m`;
  return `${pad(h)}h ${pad(m)}m ${pad(s)}s`;
}

function formatDubaiLiveClock(nowMs: number): string {
  const dubai = new Date(nowMs + 4 * 60 * 60 * 1000);
  const day = DUBAI_DAYS[dubai.getUTCDay()];
  const hh = String(dubai.getUTCHours()).padStart(2, '0');
  const mm = String(dubai.getUTCMinutes()).padStart(2, '0');
  const ss = String(dubai.getUTCSeconds()).padStart(2, '0');
  return `${day} ${hh}:${mm}:${ss} GST`;
}

type TradeSubTab = 'watchlists' | 'positions' | 'orders' | 'history';
type CategoryFilter = 'ALL' | 'AUTO' | 'MANUAL' | 'CHART';

interface TradeHubProps {
  currentUser: PublicAppUser | null;
  symbols: Record<string, SymbolMarket>;
  portfolios: PortfolioAccount[];
  positions: Position[];
  manualExternalPositions: ExternalManualPosition[];
  logs: LogEntry[];
  searchQuery: string;
  onRefresh: () => Promise<void> | void;
  onSelectInstrumentForChart: (epic: SymbolEpic) => void;
  onSwitchExecutionMode: (epic: SymbolEpic, nextMode: 'AUTO' | 'MANUAL') => Promise<{ ok: boolean; error?: string }>;
  onUpdateSymbolConfig: (epic: SymbolEpic, updates: Partial<SymbolStrategyConfig>) => Promise<void> | void;
  onDeployPackage: (
    epic: SymbolEpic,
    direction: 'BUY' | 'SELL',
    lot1MarginPct: number,
    lot2MarginPct: number,
    source?: 'CHART' | 'MANUAL'
  ) => Promise<any>;
  onClosePosition: (id: string) => Promise<void>;
  protectionSettings?: ProtectionSettings;
  protectionStatus?: ProtectionStatusSnapshot | null;
  onSaveProtectionSettings?: (next: Partial<ProtectionSettings>) => Promise<boolean>;
}

function fmtPrice(val: number, tick: number = 0.01): string {
  if (!Number.isFinite(val)) return '0.00';
  const dec = tick >= 1 ? 1 : tick >= 0.1 ? 1 : tick >= 0.01 ? 2 : tick >= 0.001 ? 3 : 4;
  return val.toFixed(dec);
}

function displayShortName(sym: SymbolMarket): { primary: string; secondary: string } {
  const map: Record<string, { primary: string; secondary: string }> = {
    XAUUSD: { primary: 'GOLD', secondary: 'XAUUSD' },
    US100: { primary: 'US100', secondary: 'NASDAQ 100' },
    USOIL: { primary: 'OIL_CRUDE', secondary: 'USOIL' },
    BTCUSD: { primary: 'BTCUSD', secondary: 'BTC/USD' },
    ETHUSD: { primary: 'ETHUSD', secondary: 'ETH/USD' },
  };
  return map[sym.epic] || { primary: sym.epic, secondary: sym.name || sym.shortTag };
}

/** Crisp SVG Mini Renko Brick Sparkline matching screenshot 1 */
const MiniRenkoSparkline: React.FC<{ bricks: SymbolMarket['bricksHistory'] }> = ({ bricks }) => {
  const slice = bricks.slice(-18);
  if (slice.length === 0) {
    return <div className="h-[34px] w-[140px] flex items-center text-[11px] text-slate-400">Syncing bricks…</div>;
  }

  let minP = Infinity;
  let maxP = -Infinity;
  for (const b of slice) {
    const hi = Math.max(b.open, b.close);
    const lo = Math.min(b.open, b.close);
    if (lo < minP) minP = lo;
    if (hi > maxP) maxP = hi;
  }
  const range = Math.max(1e-6, maxP - minP);
  const w = 148;
  const h = 36;
  const padY = 3;
  const usableH = h - padY * 2;
  const slotW = w / Math.max(slice.length, 10);
  const bw = Math.max(4, slotW - 1.5);

  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      className="overflow-visible shrink-0"
      aria-label="Recent Renko bricks"
    >
      {slice.map((b, i) => {
        const topVal = Math.max(b.open, b.close);
        const botVal = Math.min(b.open, b.close);
        const yTop = padY + ((maxP - topVal) / range) * usableH;
        const yBot = padY + ((maxP - botVal) / range) * usableH;
        const bh = Math.max(4.5, yBot - yTop);
        const isBull = b.direction === 1;
        return (
          <rect
            key={`${b.index}-${i}`}
            x={i * slotW}
            y={yTop}
            width={bw}
            height={bh}
            rx={1.2}
            fill={isBull ? '#10b981' : '#f97316'}
            opacity={0.92}
          />
        );
      })}
    </svg>
  );
};

export const TradeHub: React.FC<TradeHubProps> = ({
  currentUser,
  symbols,
  portfolios,
  positions,
  manualExternalPositions,
  logs,
  searchQuery,
  onRefresh,
  onSelectInstrumentForChart,
  onSwitchExecutionMode,
  onUpdateSymbolConfig,
  onDeployPackage,
  onClosePosition,
  protectionSettings,
  protectionStatus,
  onSaveProtectionSettings,
}) => {
  const [subTab, setSubTab] = useState<TradeSubTab>('watchlists');
  const [filterCat, setFilterCat] = useState<CategoryFilter>('ALL');
  const [refreshing, setRefreshing] = useState(false);
  const [switchingEpic, setSwitchingEpic] = useState<string | null>(null);
  const [deployingEpic, setDeployingEpic] = useState<string | null>(null);
  const [closingId, setClosingId] = useState<string | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [stModalEpic, setStModalEpic] = useState<string | null>(null);
  const [stLenDraft, setStLenDraft] = useState<string>('1');
  const [stFactorDraft, setStFactorDraft] = useState<string>('2.1');
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());
  const [showProtectionModal, setShowProtectionModal] = useState<boolean>(false);
  const [savingProtection, setSavingProtection] = useState<boolean>(false);
  const [protDraft, setProtDraft] = useState<ProtectionSettings>(
    protectionSettings || FALLBACK_PROTECTION_SETTINGS
  );

  useEffect(() => {
    const t = setInterval(() => setNowTickMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const activeProtection = protectionSettings || FALLBACK_PROTECTION_SETTINGS;
  const hardSlBricks = activeProtection.hardSlBricks || 3.5;
  const hardSlEnabled = activeProtection.hardSlEnabled !== false;

  const openProtectionModal = () => {
    setProtDraft({ ...activeProtection });
    setShowProtectionModal(true);
  };

  const handleSaveProtection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveProtectionSettings) {
      setShowProtectionModal(false);
      return;
    }
    setSavingProtection(true);
    try {
      const ok = await onSaveProtectionSettings(protDraft);
      if (ok) {
        setShowProtectionModal(false);
        setFeedbackBanner({ ok: true, text: 'Protection schedule & safety guards saved.' });
      } else {
        setFeedbackBanner({ ok: false, text: 'Could not save protection settings.' });
      }
    } finally {
      setSavingProtection(false);
    }
  };

  const availBalanceUsd = useMemo(() => {
    const connected = portfolios.filter(p => p.connected && !p.manuallyDisconnected);
    const list = connected.length > 0 ? connected : portfolios;
    return list.reduce((sum, p) => sum + Number(p.availableMargin || p.balance || p.equity || 0), 0);
  }, [portfolios]);

  const query = searchQuery.trim().toLowerCase();

  // Separate Filled Open Positions vs Working Limit Orders
  const filledPositions = useMemo(() => {
    const internal = positions.filter(
      p => p.orderStatus === 'FILLED' || p.lotType === 'EDGE_STOP' || p.lotType === 'MANUAL_POSITION'
    );
    const external = manualExternalPositions.filter(e => e.orderStatus === 'FILLED');
    return { internal, external, total: internal.length + external.length };
  }, [positions, manualExternalPositions]);

  const workingOrders = useMemo(() => {
    const internal = positions.filter(
      p => p.orderStatus === 'WORKING' || p.lotType === 'PULLBACK_50' || p.lotType === 'MANUAL_LIMIT'
    );
    const external = manualExternalPositions.filter(e => e.orderStatus === 'WORKING');
    return { internal, external, total: internal.length + external.length };
  }, [positions, manualExternalPositions]);

  const symbolList = useMemo(() => {
    const list = Object.values(symbols);
    if (!query) return list;
    return list.filter(s => {
      const names = displayShortName(s);
      return (
        s.epic.toLowerCase().includes(query) ||
        s.name.toLowerCase().includes(query) ||
        names.primary.toLowerCase().includes(query) ||
        names.secondary.toLowerCase().includes(query)
      );
    });
  }, [symbols, query]);

  // Filter helper for Positions / Orders / History
  const matchesCategory = (origin?: string, execCat?: string, isExt?: boolean): boolean => {
    if (filterCat === 'ALL') return true;
    const cat = (execCat || origin || (isExt ? 'CHART' : 'MANUAL')).toUpperCase();
    if (filterCat === 'CHART') return isExt || cat === 'CHART' || cat === 'EXTERNAL';
    return cat === filterCat;
  };

  const historyRows = useMemo(() => {
    return logs
      .filter(l => {
        const msg = l.message.toUpperCase();
        const isTradeEvent =
          l.brokerConfirmed ||
          Boolean(l.dealId) ||
          Boolean(l.dealReference) ||
          msg.includes('LEG1') ||
          msg.includes('LEG2') ||
          msg.includes('BUY 1') ||
          msg.includes('SELL 1') ||
          msg.includes('BUY 2') ||
          msg.includes('SELL 2') ||
          msg.includes('CLOSED') ||
          msg.includes('LIMIT') ||
          msg.includes('MARKET');
        if (!isTradeEvent) return false;
        if (query && !l.epic.toLowerCase().includes(query) && !l.message.toLowerCase().includes(query)) {
          return false;
        }
        if (filterCat !== 'ALL') {
          if (filterCat === 'AUTO' && !msg.includes('AUTO')) return false;
          if (filterCat === 'MANUAL' && !msg.includes('MANUAL')) return false;
          if (filterCat === 'CHART' && !msg.includes('CHART') && !msg.includes('EXT')) return false;
        }
        return true;
      })
      .slice(0, 80);
  }, [logs, query, filterCat]);

  const primaryPortfolio = portfolios[0];
  const accountDisplayName = currentUser?.fullName || primaryPortfolio?.name || 'Admin Account';
  const hasCapLive = portfolios.some(p => p.brokerType !== 'EXNESS' && p.connected);
  const hasExnLive = portfolios.some(p => p.brokerType === 'EXNESS' && p.connected);
  const brokerStatusText =
    hasCapLive && hasExnLive
      ? 'Capital.com & Exness LIVE'
      : hasExnLive
      ? 'Exness LIVE'
      : hasCapLive
      ? 'Capital.com LIVE'
      : 'No Broker Connected';
  const activeBrokerName =
    hasCapLive && hasExnLive
      ? 'Broker'
      : hasExnLive
      ? 'Exness LIVE'
      : hasCapLive
      ? 'Capital.com'
      : 'Broker';

  const triggerRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setTimeout(() => setRefreshing(false), 350);
    }
  };

  const handleModeSwitch = async (sym: SymbolMarket, nextMode: 'AUTO' | 'MANUAL') => {
    const currentlyAuto = Boolean(sym.config?.autoMode);
    if ((nextMode === 'AUTO' && currentlyAuto) || (nextMode === 'MANUAL' && !currentlyAuto)) return;
    setSwitchingEpic(sym.epic);
    setFeedbackBanner(null);
    try {
      const res = await onSwitchExecutionMode(sym.epic, nextMode);
      if (!res.ok) {
        setFeedbackBanner({ ok: false, text: res.error || `Could not switch ${sym.epic} to ${nextMode}.` });
      }
    } finally {
      setSwitchingEpic(null);
    }
  };

  const handleQuickDeploy = async (sym: SymbolMarket, dir: 'BUY' | 'SELL') => {
    setDeployingEpic(sym.epic);
    setFeedbackBanner(null);
    try {
      const res = await onDeployPackage(
        sym.epic,
        dir,
        sym.config.lot1MarginPct,
        sym.config.lot2MarginPct,
        'MANUAL'
      );
      const first = Array.isArray(res) ? res[0] : null;
      const st = first?.lot1?.lifecycleState || first?.lot1?.status;
      if (st === 'FILLED_CONFIRMED' || st === 'WORKING_CONFIRMED' || st === 'WORKING' || st === 'ACCEPTED') {
        setFeedbackBanner({ ok: true, text: `${sym.epic} ${dir} signal deployed to ${activeBrokerName}.` });
      } else {
        setFeedbackBanner({
          ok: false,
          text: first?.lot1?.reason || `${sym.epic} ${dir} order could not be placed.`,
        });
      }
    } finally {
      setDeployingEpic(null);
    }
  };

  const handleCloseDeal = async (id: string) => {
    setClosingId(id);
    try {
      await onClosePosition(id);
    } finally {
      setClosingId(null);
    }
  };

  const openSupertrendSettings = (sym: SymbolMarket) => {
    setStModalEpic(sym.epic);
    setStLenDraft(String(sym.config.stAtrLen ?? 1));
    setStFactorDraft(String(sym.config.stFactor ?? 2.1));
  };

  const saveSupertrendSettings = async () => {
    if (!stModalEpic) return;
    const len = Math.max(1, Math.min(50, Math.round(Number(stLenDraft) || 1)));
    const factor = Math.max(0.2, Math.min(10, Number(stFactorDraft) || 2.1));
    await onUpdateSymbolConfig(stModalEpic, { stAtrLen: len, stFactor: factor });
    setStModalEpic(null);
  };

  const filterButtons: Array<{ id: CategoryFilter; label: string }> = [
    { id: 'ALL', label: 'All' },
    { id: 'AUTO', label: 'AUTO' },
    { id: 'MANUAL', label: 'MANUAL' },
    { id: 'CHART', label: 'CHART / EXT' },
  ];

  return (
    <div className="w-full min-h-full flex flex-col">
      {/* Horizontal Sub-Tab Bar matching screenshots */}
      <div className="sticky top-0 z-20 bg-white/95 dark:bg-[#090c12]/95 backdrop-blur-md border-b border-slate-200 dark:border-[#1f2937]">
        <div className="max-w-5xl mx-auto grid grid-cols-4 text-[13px] font-medium">
          {(
            [
              { id: 'watchlists', label: 'Watchlists' },
              { id: 'positions', label: `Positions (${filledPositions.total})` },
              { id: 'orders', label: `Orders (${workingOrders.total})` },
              { id: 'history', label: 'History' },
            ] as Array<{ id: TradeSubTab; label: string }>
          ).map(t => {
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`h-[44px] px-1 flex items-center justify-center relative whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'text-slate-950 dark:text-white font-semibold'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <span className="truncate">{t.label}</span>
                {active && (
                  <span className="absolute bottom-0 left-3 right-3 h-[2.5px] rounded-full bg-slate-950 dark:bg-emerald-400" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Content Container */}
      <div className="max-w-5xl w-full mx-auto px-3 sm:px-4 py-3.5 space-y-3.5 pb-6">
        {feedbackBanner && (
          <div
            className={`rounded-xl px-3.5 py-2.5 text-xs font-medium flex items-center justify-between gap-2 border ${
              feedbackBanner.ok
                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-500/35 text-emerald-800 dark:text-emerald-300'
                : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300'
            }`}
          >
            <span>{feedbackBanner.text}</span>
            <button
              type="button"
              onClick={() => setFeedbackBanner(null)}
              className="p-0.5 cursor-pointer"
              aria-label="Dismiss message"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* ==================== WATCHLISTS TAB ==================== */}
        {subTab === 'watchlists' && (
          <>
            {/* Account & Broker Strip */}
            <div className="flex items-center justify-between pb-2 border-b border-slate-200/80 dark:border-[#1f2937]">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[15px] font-bold text-slate-900 dark:text-white truncate">
                  {accountDisplayName}
                </span>
                <span className="text-slate-300 dark:text-slate-600">·</span>
                <span className="text-[12.5px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  {brokerStatusText}
                </span>
              </div>
              <button
                type="button"
                onClick={triggerRefresh}
                aria-label="Refresh quotes"
                className="w-9 h-9 rounded-full flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#141b26] transition-colors cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
              </button>
            </div>

            {/* UAE Dubai Time (GST) Bot Schedule & Protection Timer Bar */}
            {(() => {
              const phase = protectionStatus?.phase || 'ACTIVE';
              const phaseLabel =
                !activeProtection.weekendShieldEnabled
                  ? 'Shield Off'
                  : phase === 'PRE_CLOSE_CUTOFF'
                  ? 'Pre-Close Cutoff'
                  : phase === 'WEEKEND_SHIELD'
                  ? 'Weekend Shield'
                  : phase === 'MONDAY_COOLDOWN'
                  ? 'Monday Cooldown'
                  : 'Active';
              const phaseColor =
                !activeProtection.weekendShieldEnabled
                  ? 'text-slate-500 dark:text-slate-400'
                  : phase === 'ACTIVE'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : phase === 'MONDAY_COOLDOWN'
                  ? 'text-sky-600 dark:text-sky-400'
                  : 'text-amber-600 dark:text-amber-400';

              const stopLabel =
                protectionStatus?.nextStopDubaiLabel ||
                `${DUBAI_DAYS[activeProtection.dubaiStopDay] || 'Sat'} ${activeProtection.dubaiStopTime} GST`;
              const startLabel =
                protectionStatus?.nextStartDubaiLabel ||
                `${DUBAI_DAYS[activeProtection.dubaiStartDay] || 'Mon'} ${activeProtection.dubaiStartTime} GST`;
              const msToStop = protectionStatus?.nextStopAtMs
                ? Math.max(0, protectionStatus.nextStopAtMs - nowTickMs)
                : null;
              const msToStart = protectionStatus?.nextStartAtMs
                ? Math.max(0, protectionStatus.nextStartAtMs - nowTickMs)
                : null;

              return (
                <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] px-3.5 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 min-w-0 text-[11.5px]">
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="font-semibold text-slate-500 dark:text-slate-400">UAE Dubai:</span>
                        <span className="font-bold tabular-nums text-slate-900 dark:text-white">
                          {formatDubaiLiveClock(nowTickMs)}
                        </span>
                        <span className="text-slate-300 dark:text-slate-700">·</span>
                        <span className={`font-bold ${phaseColor}`}>{phaseLabel}</span>
                      </div>

                      {activeProtection.weekendShieldEnabled && (
                        <>
                          <div className="flex items-center gap-1.5 tabular-nums whitespace-nowrap">
                            <span className="text-slate-500 dark:text-slate-400">Bot Stop:</span>
                            <strong className="text-slate-900 dark:text-white">{stopLabel}</strong>
                            {msToStop !== null && (
                              <span className="text-amber-700 dark:text-amber-400 font-semibold">
                                ({formatCountdownMs(msToStop)})
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 tabular-nums whitespace-nowrap">
                            <span className="text-slate-500 dark:text-slate-400">Bot Start:</span>
                            <strong className="text-slate-900 dark:text-white">{startLabel}</strong>
                            {msToStart !== null && (
                              <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                                ({formatCountdownMs(msToStart)})
                              </span>
                            )}
                          </div>
                        </>
                      )}

                      <div className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {hardSlEnabled ? `Hard SL ${hardSlBricks}B` : 'Hard SL Off'} ·{' '}
                        {activeProtection.spreadGuardEnabled
                          ? `Spread ≤ ${activeProtection.maxSpreadMultiplier}×`
                          : 'Spread Guard Off'}{' '}
                        · Crypto 24/7 Exempt
                      </div>
                    </div>

                    {onSaveProtectionSettings && (
                      <button
                        type="button"
                        onClick={openProtectionModal}
                        className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-[#243043] bg-slate-50 hover:bg-slate-100 dark:bg-[#131a26] dark:hover:bg-[#1a2333] text-slate-700 dark:text-slate-200 text-[11.5px] font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                      >
                        <Shield className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>Protection</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* Responsive 1-col mobile / 2-col tablet+ Watchlist Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {symbolList.map(sym => {
                const names = displayShortName(sym);
                const spread = Math.max(sym.tick, (sym.ask || sym.cmp) - (sym.bid || sym.cmp));
                const leverage = Math.round(sym.brokerSpecs?.effectiveLeverage || 100);
                const isAuto = Boolean(sym.config?.autoMode);
                const allocMode = sym.config?.allocationMode === 'margin' ? 'margin' : 'lot';
                const minLot = Math.max(0.0001, sym.brokerSpecs?.minDealSize ?? sym.minDealSize ?? 0.01);
                const stepLot = Math.max(0.0001, sym.brokerSpecs?.minSizeIncrement ?? sym.dealSizeIncrement ?? minLot);
                const lot1 = sym.config?.lot1Size ?? minLot;
                const lot2 = sym.config?.lot2Size ?? minLot;
                const stEnabled = Boolean(sym.config?.useSupertrend);
                const stDir = sym.diagnostics?.supertrendDirection ?? sym.trend;
                const stBull = stDir !== -1;
                const greenRun = sym.greenRun || 0;
                const redRun = sym.redRun || 0;
                const qualifiedBuy = sym.trend === 1 && greenRun >= (sym.config?.greenBuy || 2);
                const qualifiedSell = sym.trend === -1 && redRun >= (sym.config?.redSell || 2);
                const qualifiedDir: 'BUY' | 'SELL' | null = qualifiedBuy ? 'BUY' : qualifiedSell ? 'SELL' : null;
                const pctSign = sym.change24h >= 0 ? '+' : '';
                const deltaApprox = Number(((sym.cmp * sym.change24h) / 100).toFixed(2));
                const deltaSign = deltaApprox >= 0 ? '+' : '';

                const snapLot = (v: number) => {
                  const steps = Math.max(0, Math.round((v - minLot) / stepLot));
                  return Number((minLot + steps * stepLot).toFixed(4));
                };

                return (
                  <div
                    key={sym.epic}
                    className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3.5"
                  >
                    {/* Top Row: Symbol + H/S/L + Sparkline + SELL/BUY Boxes */}
                    <div className="flex items-start justify-between gap-2.5">
                      <button
                        type="button"
                        onClick={() => onSelectInstrumentForChart(sym.epic)}
                        className="flex-1 min-w-0 text-left space-y-1.5 cursor-pointer group"
                      >
                        <div className="flex items-baseline gap-1.5 min-w-0">
                          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 self-center" strokeWidth={2.6} />
                          <span className="text-[15px] font-extrabold tracking-tight text-slate-950 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors truncate">
                            {names.primary}
                          </span>
                          <span className="text-[11.5px] font-medium text-slate-400 dark:text-slate-500 truncate">
                            {names.secondary}
                          </span>
                        </div>
                        <div
                          className={`text-[12px] font-semibold tabular-nums ${
                            sym.change24h >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {deltaSign}
                          {deltaApprox.toFixed(2)} ({pctSign}
                          {sym.change24h.toFixed(2)}%)
                        </div>
                        <div className="pt-1">
                          <MiniRenkoSparkline bricks={sym.bricksHistory || []} />
                        </div>
                      </button>

                      {/* Right Price & Bid/Ask Column */}
                      <div className="shrink-0 flex flex-col items-end gap-1.5">
                        <div className="text-[10.5px] font-medium text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                          H: {fmtPrice(sym.high23h, sym.tick)} &nbsp;S: {fmtPrice(spread, sym.tick)} &nbsp;L: {fmtPrice(sym.low23h, sym.tick)}
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 w-[156px]">
                          <button
                            type="button"
                            onClick={() => onSelectInstrumentForChart(sym.epic)}
                            className="rounded-xl border border-emerald-500/50 dark:border-emerald-500/40 bg-white dark:bg-[#090d14] hover:bg-emerald-50/60 dark:hover:bg-emerald-950/30 px-2 py-1.5 text-center transition-colors cursor-pointer"
                          >
                            <div className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 leading-none">
                              SELL
                            </div>
                            <div className="text-[13px] font-bold tabular-nums text-emerald-700 dark:text-emerald-300 mt-1 leading-none">
                              {fmtPrice(sym.bid || sym.cmp, sym.tick)}
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => onSelectInstrumentForChart(sym.epic)}
                            className="rounded-xl border border-emerald-500/50 dark:border-emerald-500/40 bg-white dark:bg-[#090d14] hover:bg-emerald-50/60 dark:hover:bg-emerald-950/30 px-2 py-1.5 text-center transition-colors cursor-pointer"
                          >
                            <div className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 leading-none">
                              BUY
                            </div>
                            <div className="text-[13px] font-bold tabular-nums text-emerald-700 dark:text-emerald-300 mt-1 leading-none">
                              {fmtPrice(sym.ask || sym.cmp, sym.tick)}
                            </div>
                          </button>
                        </div>
                        <div className="w-full flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                          <span>Unit: {fmtPrice(sym.brickSize, sym.tick)}</span>
                          <span>{leverage}x Real</span>
                        </div>
                      </div>
                    </div>

                    {/* Mode & Sizing Controls */}
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-[#1c2432]">
                      <div className="flex items-center gap-2">
                        <span className="text-[12px] font-medium text-slate-500 dark:text-slate-400">Mode</span>
                        <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-[#090d14] border border-slate-200/80 dark:border-[#1f2937]">
                          <button
                            type="button"
                            disabled={switchingEpic === sym.epic}
                            onClick={() => handleModeSwitch(sym, 'MANUAL')}
                            className={`px-2.5 h-7 rounded-md text-[11.5px] font-bold transition-colors cursor-pointer ${
                              !isAuto
                                ? 'bg-white dark:bg-[#1a2232] text-slate-900 dark:text-white shadow-2xs'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            MANUAL
                          </button>
                          <button
                            type="button"
                            disabled={switchingEpic === sym.epic}
                            onClick={() => handleModeSwitch(sym, 'AUTO')}
                            className={`px-2.5 h-7 rounded-md text-[11.5px] font-bold transition-colors cursor-pointer ${
                              isAuto
                                ? 'bg-emerald-600 text-white shadow-2xs'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            AUTO
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-[12px] font-medium text-slate-500 dark:text-slate-400">Sizing</span>
                        <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-[#090d14] border border-slate-200/80 dark:border-[#1f2937]">
                          <button
                            type="button"
                            onClick={() => onUpdateSymbolConfig(sym.epic, { allocationMode: 'margin' })}
                            className={`px-2.5 h-7 rounded-md text-[11.5px] font-semibold transition-colors cursor-pointer ${
                              allocMode === 'margin'
                                ? 'bg-white dark:bg-[#1a2232] text-slate-900 dark:text-white shadow-2xs'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            Margin
                          </button>
                          <button
                            type="button"
                            onClick={() => onUpdateSymbolConfig(sym.epic, { allocationMode: 'lot' })}
                            className={`px-2.5 h-7 rounded-md text-[11.5px] font-semibold transition-colors cursor-pointer ${
                              allocMode === 'lot'
                                ? 'bg-white dark:bg-[#1a2232] text-slate-900 dark:text-white shadow-2xs'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            Lot Size
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Order Lot 1 & Order Lot 2 Aligned Row */}
                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="h-10 px-3 rounded-xl border border-slate-200 dark:border-[#243043] bg-slate-50/70 dark:bg-[#090d14] flex items-center justify-between gap-2">
                        <span className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {allocMode === 'lot' ? 'Order Lot 1' : 'Margin 1 %'}
                        </span>
                        <input
                          type="number"
                          step={allocMode === 'lot' ? stepLot : 1}
                          min={allocMode === 'lot' ? minLot : 1}
                          value={allocMode === 'lot' ? lot1 : sym.config.lot1MarginPct}
                          onChange={e => {
                            const val = parseFloat(e.target.value);
                            if (!Number.isFinite(val) || val <= 0) return;
                            if (allocMode === 'lot') {
                              onUpdateSymbolConfig(sym.epic, { allocationMode: 'lot', lot1Size: snapLot(val) });
                            } else {
                              onUpdateSymbolConfig(sym.epic, { allocationMode: 'margin', lot1MarginPct: val });
                            }
                          }}
                          className="w-16 text-right bg-transparent text-[13px] font-bold tabular-nums text-slate-900 dark:text-white focus:outline-none"
                        />
                      </label>

                      <label className="h-10 px-3 rounded-xl border border-slate-200 dark:border-[#243043] bg-slate-50/70 dark:bg-[#090d14] flex items-center justify-between gap-2">
                        <span className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {allocMode === 'lot' ? 'Order Lot 2' : 'Margin 2 %'}
                        </span>
                        <input
                          type="number"
                          step={allocMode === 'lot' ? stepLot : 1}
                          min={allocMode === 'lot' ? minLot : 1}
                          value={allocMode === 'lot' ? lot2 : sym.config.lot2MarginPct}
                          onChange={e => {
                            const val = parseFloat(e.target.value);
                            if (!Number.isFinite(val) || val <= 0) return;
                            if (allocMode === 'lot') {
                              onUpdateSymbolConfig(sym.epic, { allocationMode: 'lot', lot2Size: snapLot(val) });
                            } else {
                              onUpdateSymbolConfig(sym.epic, { allocationMode: 'margin', lot2MarginPct: val });
                            }
                          }}
                          className="w-16 text-right bg-transparent text-[13px] font-bold tabular-nums text-slate-900 dark:text-white focus:outline-none"
                        />
                      </label>
                    </div>

                    {/* Live Hard SL Risk Preview + Quick-Size (10%, 20%, 50%) */}
                    {(() => {
                      const lotMult =
                        sym.brokerSpecs?.lotSize && sym.brokerSpecs.lotSize > 0
                          ? sym.brokerSpecs.lotSize
                          : 1;
                      const symAvail =
                        sym.diagnostics?.availableMargin && sym.diagnostics.availableMargin > 0
                          ? sym.diagnostics.availableMargin
                          : availBalanceUsd;
                      const riskPerLotUnitUsd =
                        sym.brickSize > 0 ? sym.brickSize * hardSlBricks * lotMult : 0;
                      const activeTotalLots =
                        allocMode === 'lot'
                          ? lot1 + lot2
                          : (sym.diagnostics?.proposedQtyLeg1 || lot1) +
                            (sym.diagnostics?.proposedQtyLeg2 || lot2);
                      const estRiskUsd = riskPerLotUnitUsd > 0 ? activeTotalLots * riskPerLotUnitUsd : 0;
                      const estRiskPct = symAvail > 0 ? (estRiskUsd / symAvail) * 100 : 0;

                      const applyRiskQuickSize = (targetPct: number) => {
                        if (symAvail <= 0 || riskPerLotUnitUsd <= 0) return;
                        const targetUsd = symAvail * (targetPct / 100);
                        const perLegRaw = targetUsd / (2 * riskPerLotUnitUsd);
                        const steps = Math.max(0, Math.floor((perLegRaw - minLot) / stepLot));
                        const snapped = Number((minLot + steps * stepLot).toFixed(4));
                        onUpdateSymbolConfig(sym.epic, {
                          allocationMode: 'lot',
                          lot1Size: snapped,
                          lot2Size: snapped,
                        });
                      };

                      return (
                        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-50/75 dark:bg-[#090d14] border border-slate-200/70 dark:border-[#1c2432] text-[11px] tabular-nums">
                          <div className="min-w-0 truncate text-slate-600 dark:text-slate-300">
                            <span className="text-slate-400 dark:text-slate-500">
                              Risk @ {hardSlBricks}B SL:{' '}
                            </span>
                            <strong
                              className={
                                estRiskPct > 50
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : estRiskPct > 25
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-slate-900 dark:text-white'
                              }
                            >
                              ${estRiskUsd.toFixed(2)}
                            </strong>
                            {symAvail > 0 && (
                              <span className="text-slate-500 dark:text-slate-400">
                                {' '}
                                ({estRiskPct.toFixed(1)}%)
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {[10, 20, 50].map(pct => (
                              <button
                                key={pct}
                                type="button"
                                disabled={symAvail <= 0 || riskPerLotUnitUsd <= 0}
                                onClick={() => applyRiskQuickSize(pct)}
                                title={`Auto-size Lot 1 & Lot 2 so ${hardSlBricks}B Hard SL risks ~${pct}% of available balance`}
                                className="h-6 px-1.5 rounded-md bg-white hover:bg-emerald-50 dark:bg-[#131a26] dark:hover:bg-emerald-950/40 border border-slate-200 dark:border-[#243043] text-[10.5px] font-bold text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors cursor-pointer disabled:opacity-40"
                              >
                                {pct}%
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })()}

                    {/* Supertrend (AUTO) Row */}
                    <div className="h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200/80 dark:border-[#1f2937] flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="text-[12px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          Supertrend (AUTO)
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={stEnabled}
                          onClick={() => onUpdateSymbolConfig(sym.epic, { useSupertrend: !stEnabled })}
                          className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors cursor-pointer ${
                            stEnabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 mt-0.5 rounded-full bg-white shadow transition-transform ${
                              stEnabled ? 'translate-x-[18px]' : 'translate-x-0.5'
                            }`}
                          />
                        </button>
                        <span
                          className={`text-[11px] font-bold tracking-wide ${
                            stBull ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {stBull ? 'BULLISH' : 'BEARISH'}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => openSupertrendSettings(sym)}
                        className="h-7 px-2 rounded-lg border border-slate-200 dark:border-[#243043] bg-white dark:bg-[#111722] text-[11px] font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 tabular-nums cursor-pointer"
                      >
                        <SlidersHorizontal className="w-3 h-3" />
                        ({sym.config.stAtrLen ?? 1}, {sym.config.stFactor ?? 2.1})
                      </button>
                    </div>

                    {/* Bottom Signal Summary + Deploy / Locked CTA */}
                    <div className="flex items-center justify-between gap-2.5 pt-0.5">
                      <div className="min-w-0 flex-1">
                        <div
                          className={`text-[11.5px] font-semibold flex items-center gap-1 truncate ${
                            sym.trend === 1
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {sym.trend === 1 ? (
                            <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <TrendingDown className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span className="truncate">
                            {sym.trend === 1
                              ? `Bullish bias · ${qualifiedBuy ? 'BUY qualified' : 'Watching'}`
                              : `Bearish bias · ${qualifiedSell ? 'SELL qualified' : 'Watching'}`}
                          </span>
                        </div>
                        <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {isAuto
                            ? `AUTO: Autonomous execution · ${hardSlEnabled ? `Hard SL ${hardSlBricks}x` : 'No Hard SL'}${activeProtection.leg2TrailingEnabled ? ' · Trailing' : ''}`
                            : 'MANUAL: Ready for manual signal or direct chart order'}
                        </div>
                      </div>

                      {isAuto ? (
                        <div className="h-9 px-3 rounded-xl bg-slate-100 dark:bg-[#131924] border border-slate-200 dark:border-[#243043] text-slate-500 dark:text-slate-400 text-[11.5px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
                          <Lock className="w-3.5 h-3.5" />
                          AUTO Active · Manual Locked
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={!qualifiedDir || deployingEpic === sym.epic || Boolean(sym.activeSide)}
                          onClick={() => qualifiedDir && handleQuickDeploy(sym, qualifiedDir)}
                          className={`h-9 px-3.5 rounded-xl text-[11.5px] font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                            qualifiedDir === 'SELL'
                              ? 'bg-rose-600 hover:bg-rose-700 text-white'
                              : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          }`}
                        >
                          {deployingEpic === sym.epic
                            ? 'Placing…'
                            : sym.activeSide
                            ? `${sym.activeSide} Active`
                            : qualifiedDir
                            ? `Deploy Qualified Signal (${qualifiedDir})`
                            : 'Waiting Signal'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* ==================== POSITIONS TAB ==================== */}
        {subTab === 'positions' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[15px] font-bold text-slate-900 dark:text-white">
                Open {activeBrokerName} Positions ({filledPositions.total})
              </h2>
              <div className="flex items-center gap-1.5 flex-wrap">
                {filterButtons.map(b => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setFilterCat(b.id)}
                    className={`h-8 px-3 rounded-lg text-[11.5px] font-semibold transition-colors cursor-pointer ${
                      filterCat === b.id
                        ? 'bg-slate-950 dark:bg-emerald-600 text-white'
                        : 'bg-slate-100 dark:bg-[#131924] text-slate-600 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-[#1b2433]'
                    }`}
                  >
                    {b.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={triggerRefresh}
                  className="h-8 px-3 rounded-lg bg-slate-100 dark:bg-[#131924] text-slate-600 dark:text-slate-300 text-[11.5px] font-semibold cursor-pointer"
                >
                  Refresh
                </button>
              </div>
            </div>

            <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] divide-y divide-slate-100 dark:divide-[#1c2432] overflow-hidden">
              {[
                ...filledPositions.internal
                  .filter(p => matchesCategory(p.origin, p.executionCategory, false))
                  .filter(p => !query || p.epic.toLowerCase().includes(query))
                  .map(p => ({
                    id: p.id,
                    epic: p.epic,
                    displayName: symbols[p.epic] ? displayShortName(symbols[p.epic]).primary : p.epic,
                    direction: p.direction,
                    tag: p.executionCategory || p.origin || 'MANUAL',
                    size: p.size,
                    entry: p.entryPrice,
                    now: symbols[p.epic]?.cmp || p.currentPrice,
                    tp: p.tp,
                    openTime: p.openTime,
                    pnl: p.unrealizedPnl || 0,
                    tick: symbols[p.epic]?.tick || 0.01,
                  })),
                ...filledPositions.external
                  .filter(e => matchesCategory(e.origin, e.executionCategory, true))
                  .filter(e => !query || e.brokerEpic.toLowerCase().includes(query) || e.instrumentName.toLowerCase().includes(query))
                  .map(e => ({
                    id: e.id,
                    epic: e.brokerEpic,
                    displayName: e.instrumentName || e.brokerEpic,
                    direction: e.direction,
                    tag: 'CHART / EXTERNAL',
                    size: e.size,
                    entry: e.entryPrice,
                    now: e.currentPrice,
                    tp: e.tp,
                    openTime: e.openTime,
                    pnl: e.unrealizedPnl || 0,
                    tick: 0.01,
                  })),
              ].map(row => {
                const pnlPos = row.pnl >= 0;
                return (
                  <div
                    key={row.id}
                    className="p-4 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-[#121824] transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center flex-wrap gap-1.5 text-[13.5px]">
                        <span className="font-bold text-slate-950 dark:text-white">{row.displayName}</span>
                        <span
                          className={`text-[11.5px] font-bold ${
                            row.direction === 'BUY'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {row.direction}
                        </span>
                        <span className="text-slate-300 dark:text-slate-600">·</span>
                        <span className="text-[11.5px] font-semibold text-slate-600 dark:text-slate-300">
                          {row.tag}
                        </span>
                        <span className="text-slate-300 dark:text-slate-600">·</span>
                        <span className="text-[12px] text-slate-500 dark:text-slate-400 tabular-nums">
                          Size {row.size}
                        </span>
                      </div>
                      <div className="text-[11.5px] text-slate-500 dark:text-slate-400 tabular-nums flex flex-wrap gap-x-2.5 gap-y-0.5">
                        <span>Entry: {fmtPrice(row.entry, row.tick)}</span>
                        <span>Now: {fmtPrice(row.now, row.tick)}</span>
                        {row.tp ? <span>TP: {fmtPrice(row.tp, row.tick)}</span> : null}
                        <span>{formatDubaiDateTime(row.openTime)}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div
                        className={`text-[14px] font-bold tabular-nums whitespace-nowrap ${
                          pnlPos ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {pnlPos ? '+' : '-'}
                        {Math.abs(row.pnl).toFixed(2)} USD
                      </div>
                      <button
                        type="button"
                        disabled={closingId === row.id}
                        onClick={() => handleCloseDeal(row.id)}
                        className="h-9 px-3.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-950/70 border border-rose-200 dark:border-rose-500/35 text-rose-600 dark:text-rose-300 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                      >
                        {closingId === row.id ? 'Closing…' : 'Close'}
                      </button>
                    </div>
                  </div>
                );
              })}

              {filledPositions.total === 0 && (
                <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  No open {activeBrokerName} positions right now.
                </div>
              )}
            </div>
          </div>
        )}

        {/* ==================== ORDERS TAB ==================== */}
        {subTab === 'orders' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[15px] font-bold text-slate-900 dark:text-white">
                Working LIMIT Orders ({workingOrders.total})
              </h2>
              <div className="flex items-center gap-1.5 flex-wrap">
                {filterButtons.map(b => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setFilterCat(b.id)}
                    className={`h-8 px-3 rounded-lg text-[11.5px] font-semibold transition-colors cursor-pointer ${
                      filterCat === b.id
                        ? 'bg-slate-950 dark:bg-emerald-600 text-white'
                        : 'bg-slate-100 dark:bg-[#131924] text-slate-600 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-[#1b2433]'
                    }`}
                  >
                    {b.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={triggerRefresh}
                  className="h-8 px-3 rounded-lg bg-slate-100 dark:bg-[#131924] text-slate-600 dark:text-slate-300 text-[11.5px] font-semibold cursor-pointer"
                >
                  Refresh
                </button>
              </div>
            </div>

            <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] divide-y divide-slate-100 dark:divide-[#1c2432] overflow-hidden">
              {[
                ...workingOrders.internal
                  .filter(o => matchesCategory(o.origin, o.executionCategory, false))
                  .filter(o => !query || o.epic.toLowerCase().includes(query))
                  .map(o => ({
                    id: o.id,
                    displayName: symbols[o.epic] ? displayShortName(symbols[o.epic]).primary : o.epic,
                    direction: o.direction,
                    tag: o.executionCategory || o.origin || 'AUTO',
                    level: o.entryPrice,
                    size: o.size,
                    tp: o.tp,
                    openTime: o.openTime,
                    tick: symbols[o.epic]?.tick || 0.01,
                  })),
                ...workingOrders.external
                  .filter(e => matchesCategory(e.origin, e.executionCategory, true))
                  .filter(e => !query || e.brokerEpic.toLowerCase().includes(query))
                  .map(e => ({
                    id: e.id,
                    displayName: e.instrumentName || e.brokerEpic,
                    direction: e.direction,
                    tag: 'CHART / EXTERNAL',
                    level: e.entryPrice,
                    size: e.size,
                    tp: e.tp,
                    openTime: e.openTime,
                    tick: 0.01,
                  })),
              ].map(row => (
                <div
                  key={row.id}
                  className="p-4 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-[#121824] transition-colors"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center flex-wrap gap-1.5 text-[13.5px]">
                      <span className="font-bold text-slate-950 dark:text-white">{row.displayName}</span>
                      <span
                        className={`text-[11.5px] font-bold ${
                          row.direction === 'BUY'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {row.direction} LIMIT
                      </span>
                      <span className="text-slate-300 dark:text-slate-600">·</span>
                      <span className="text-[11.5px] font-semibold text-slate-600 dark:text-slate-300">
                        {row.tag}
                      </span>
                    </div>
                    <div className="text-[11.5px] text-slate-500 dark:text-slate-400 tabular-nums flex flex-wrap gap-x-2.5 gap-y-0.5">
                      <span>Level: {fmtPrice(row.level, row.tick)}</span>
                      <span>Size: {row.size}</span>
                      {row.tp ? <span>TP: {fmtPrice(row.tp, row.tick)}</span> : null}
                      <span>{formatDubaiDateTime(row.openTime)}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={closingId === row.id}
                    onClick={() => handleCloseDeal(row.id)}
                    className="h-9 px-3.5 rounded-xl bg-white hover:bg-slate-50 dark:bg-[#121824] dark:hover:bg-[#1a2233] border border-slate-200 dark:border-[#2a364b] text-slate-800 dark:text-slate-200 text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {closingId === row.id ? 'Cancelling…' : 'Cancel Order'}
                  </button>
                </div>
              ))}

              {workingOrders.total === 0 && (
                <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  No working LIMIT orders right now.
                </div>
              )}
            </div>
          </div>
        )}

        {/* ==================== HISTORY TAB ==================== */}
        {subTab === 'history' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[15px] font-bold text-slate-900 dark:text-white">
                Trade Execution History ({historyRows.length})
              </h2>
              <div className="flex items-center gap-1.5 flex-wrap">
                {filterButtons.map(b => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setFilterCat(b.id)}
                    className={`h-8 px-3 rounded-lg text-[11.5px] font-semibold transition-colors cursor-pointer ${
                      filterCat === b.id
                        ? 'bg-slate-950 dark:bg-emerald-600 text-white'
                        : 'bg-slate-100 dark:bg-[#131924] text-slate-600 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-[#1b2433]'
                    }`}
                  >
                    {b.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={triggerRefresh}
                  className="h-8 px-3 rounded-lg bg-slate-100 dark:bg-[#131924] text-slate-600 dark:text-slate-300 text-[11.5px] font-semibold cursor-pointer"
                >
                  Refresh
                </button>
              </div>
            </div>

            <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] divide-y divide-slate-100 dark:divide-[#1c2432] overflow-hidden">
              {historyRows.map(item => {
                const upper = item.message.toUpperCase();
                const isBuy = upper.includes('BUY');
                const isSell = upper.includes('SELL');
                const statusWord =
                  upper.includes('CLOSED') || upper.includes('CANCEL')
                    ? 'CLOSED'
                    : upper.includes('WORKING') || upper.includes('LEG2') || upper.includes('LIMIT')
                    ? 'WORKING'
                    : upper.includes('FILLED') || upper.includes('MARKET') || upper.includes('OPEN')
                    ? 'OPEN'
                    : item.level;
                const symMeta = symbols[item.epic];
                const title = symMeta ? displayShortName(symMeta).primary : item.epic;
                const modeLabel = upper.includes('AUTO')
                  ? 'AUTO'
                  : upper.includes('MANUAL')
                  ? 'MANUAL'
                  : item.account;

                return (
                  <div
                    key={item.id}
                    className="p-4 flex items-start justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-[#121824] transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center flex-wrap gap-1.5 text-[13.5px]">
                        <span className="font-bold text-slate-950 dark:text-white">{title}</span>
                        {(isBuy || isSell) && (
                          <span
                            className={`text-[11.5px] font-bold ${
                              isBuy ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {isBuy ? 'BUY' : 'SELL'}
                          </span>
                        )}
                        <span className="text-slate-300 dark:text-slate-600">·</span>
                        <span className="text-[11.5px] font-semibold text-slate-700 dark:text-slate-300">
                          {modeLabel}
                        </span>
                        {item.lifecycleState && (
                          <>
                            <span className="text-slate-300 dark:text-slate-600">·</span>
                            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                              {item.lifecycleState}
                            </span>
                          </>
                        )}
                      </div>
                      <div className="text-[11.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {item.timestamp}
                      </div>
                      <div className="text-[12px] text-slate-600 dark:text-slate-300 leading-snug break-words">
                        {item.message}
                      </div>
                    </div>

                    <span className="text-[11px] font-bold tracking-wide text-slate-700 dark:text-slate-200 uppercase shrink-0 pt-0.5">
                      {statusWord}
                    </span>
                  </div>
                );
              })}

              {historyRows.length === 0 && (
                <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  No trade execution events recorded yet.
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Supertrend Settings Modal */}
      {stModalEpic && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-xs rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#1f2937] p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Supertrend Settings ({stModalEpic})
              </h3>
              <button
                type="button"
                onClick={() => setStModalEpic(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">ATR Length</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={stLenDraft}
                  onChange={e => setStLenDraft(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-sm font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">Factor</label>
                <input
                  type="number"
                  step={0.1}
                  min={0.2}
                  max={10}
                  value={stFactorDraft}
                  onChange={e => setStFactorDraft(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-sm font-bold tabular-nums"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setStModalEpic(null)}
                className="h-9 px-3.5 rounded-xl bg-slate-100 dark:bg-[#141b26] text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={saveSupertrendSettings}
                className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Protection Schedule & Risk Guards Modal (UAE Dubai Time) */}
      {showProtectionModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveProtection}
            className="w-full max-w-md max-h-[88vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#1f2937] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Market Crash &amp; Weekend Gap Protection
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowProtectionModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 1. Weekend Gap Shield (Non-Crypto Only) */}
            <div className="rounded-xl border border-slate-200 dark:border-[#1f2937] bg-slate-50/70 dark:bg-[#090d14] p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    Weekend Gap Shield (UAE Dubai GST)
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Closes non-crypto AUTO positions before weekend; Crypto stays 24/7
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={protDraft.weekendShieldEnabled}
                  onChange={e =>
                    setProtDraft(prev => ({ ...prev, weekendShieldEnabled: e.target.checked }))
                  }
                  className="w-4 h-4 accent-emerald-600 cursor-pointer"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    Bot Stop Day (GST)
                  </label>
                  <select
                    value={protDraft.dubaiStopDay}
                    onChange={e =>
                      setProtDraft(prev => ({ ...prev, dubaiStopDay: Number(e.target.value) }))
                    }
                    className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs font-semibold"
                  >
                    {DUBAI_DAYS.map((d, idx) => (
                      <option key={d} value={idx}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    Bot Stop Time (GST)
                  </label>
                  <input
                    type="time"
                    value={protDraft.dubaiStopTime}
                    onChange={e =>
                      setProtDraft(prev => ({ ...prev, dubaiStopTime: e.target.value }))
                    }
                    className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    Bot Start Day (GST)
                  </label>
                  <select
                    value={protDraft.dubaiStartDay}
                    onChange={e =>
                      setProtDraft(prev => ({ ...prev, dubaiStartDay: Number(e.target.value) }))
                    }
                    className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs font-semibold"
                  >
                    {DUBAI_DAYS.map((d, idx) => (
                      <option key={d} value={idx}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    Bot Start Time (GST)
                  </label>
                  <input
                    type="time"
                    value={protDraft.dubaiStartTime}
                    onChange={e =>
                      setProtDraft(prev => ({ ...prev, dubaiStartTime: e.target.value }))
                    }
                    className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    No New Entry Before Stop (min)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={360}
                    value={protDraft.entryCutoffBeforeStopMin}
                    onChange={e =>
                      setProtDraft(prev => ({
                        ...prev,
                        entryCutoffBeforeStopMin: Math.max(5, Number(e.target.value) || 45),
                      }))
                    }
                    className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs font-bold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    Monday Cooldown (min)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={180}
                    value={protDraft.mondayCooldownMin}
                    onChange={e =>
                      setProtDraft(prev => ({
                        ...prev,
                        mondayCooldownMin: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs font-bold tabular-nums"
                  />
                </div>
              </div>
            </div>

            {/* 2. Broker-Side Hard Catastrophe Stop-Loss */}
            <div className="rounded-xl border border-slate-200 dark:border-[#1f2937] bg-slate-50/70 dark:bg-[#090d14] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    Hard Catastrophe Stop-Loss (Broker-Side)
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Protects new AUTO Leg 1 &amp; Leg 2 orders against flash crashes
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={protDraft.hardSlEnabled}
                  onChange={e =>
                    setProtDraft(prev => ({ ...prev, hardSlEnabled: e.target.checked }))
                  }
                  className="w-4 h-4 accent-emerald-600 cursor-pointer"
                />
              </div>
              <div className="flex items-center justify-between gap-3">
                <label className="text-[11.5px] text-slate-600 dark:text-slate-300">
                  Distance from Entry (Bricks)
                </label>
                <input
                  type="number"
                  step={0.5}
                  min={1.5}
                  max={10}
                  value={protDraft.hardSlBricks}
                  onChange={e =>
                    setProtDraft(prev => ({
                      ...prev,
                      hardSlBricks: Number(e.target.value) || 3.5,
                    }))
                  }
                  className="w-24 h-9 px-2.5 rounded-lg bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs font-bold text-right tabular-nums"
                />
              </div>
            </div>

            {/* 3. Spread-Spike Guard & Leg 2 Trailing Stop */}
            <div className="rounded-xl border border-slate-200 dark:border-[#1f2937] bg-slate-50/70 dark:bg-[#090d14] p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    Spread-Spike Guard
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Pause new AUTO entries when spread exceeds calm baseline
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={protDraft.spreadGuardEnabled}
                  onChange={e =>
                    setProtDraft(prev => ({ ...prev, spreadGuardEnabled: e.target.checked }))
                  }
                  className="w-4 h-4 accent-emerald-600 cursor-pointer"
                />
              </div>
              <div className="flex items-center justify-between gap-3">
                <label className="text-[11.5px] text-slate-600 dark:text-slate-300">
                  Max Spread Multiplier (× baseline)
                </label>
                <input
                  type="number"
                  step={0.5}
                  min={1.5}
                  max={15}
                  value={protDraft.maxSpreadMultiplier}
                  onChange={e =>
                    setProtDraft(prev => ({
                      ...prev,
                      maxSpreadMultiplier: Number(e.target.value) || 3.0,
                    }))
                  }
                  className="w-24 h-9 px-2.5 rounded-lg bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs font-bold text-right tabular-nums"
                />
              </div>

              <div className="border-t border-slate-200/80 dark:border-[#1f2937] pt-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      Leg 2 Broker-Side Trailing Stop
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Trails runner SL behind confirmed bricks (respects Supertrend)
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={protDraft.leg2TrailingEnabled}
                    onChange={e =>
                      setProtDraft(prev => ({ ...prev, leg2TrailingEnabled: e.target.checked }))
                    }
                    className="w-4 h-4 accent-emerald-600 cursor-pointer"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Activate Profit (Bricks)
                    </label>
                    <input
                      type="number"
                      step={0.5}
                      min={0.5}
                      max={10}
                      value={protDraft.leg2TrailingActivationBricks}
                      onChange={e =>
                        setProtDraft(prev => ({
                          ...prev,
                          leg2TrailingActivationBricks: Number(e.target.value) || 2.0,
                        }))
                      }
                      className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs font-bold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Trail Distance (Bricks)
                    </label>
                    <input
                      type="number"
                      step={0.5}
                      min={1}
                      max={8}
                      value={protDraft.leg2TrailingDistanceBricks}
                      onChange={e =>
                        setProtDraft(prev => ({
                          ...prev,
                          leg2TrailingDistanceBricks: Number(e.target.value) || 2.5,
                        }))
                      }
                      className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs font-bold tabular-nums"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowProtectionModal(false)}
                className="h-9 px-3.5 rounded-xl bg-slate-100 dark:bg-[#141b26] text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingProtection}
                className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {savingProtection ? 'Saving...' : 'Save Protection'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
