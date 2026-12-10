import React, { useState, useMemo } from 'react';
import {
  Check,
  RefreshCw,
  SlidersHorizontal,
  Lock,
  TrendingUp,
  TrendingDown,
  X,
  Copy,
  Activity,
  ExternalLink,
  AlertTriangle,
  Trash2,
} from 'lucide-react';
import {
  SymbolMarket,
  Position,
  ExternalManualPosition,
  PortfolioAccount,
  LogEntry,
  SymbolEpic,
  SupportedBrokerType,
  SymbolStrategyConfig,
} from '../types/trading';
import { PublicAppUser } from '../types/users';
import { formatDubaiDateTime, formatDubaiAuditDateTime } from '../utils/dubaiTime';
import {
  ALL_BROKERS,
  getBrokerCurrencyCode,
  getBrokerCurrencySymbol,
  getBrokerDisplayLabel,
  getBrokerLiveLabel,
  getCleanTicker,
  getSymbolBroker,
  resolvePortfolioBroker,
} from '../utils/brokerScope';

function inferClientContractSize(epic: string): number {
  const rawUpper = String(epic || '').trim().toUpperCase();
  const withoutBrokerPrefix = rawUpper.replace(/^(EXN|DHAN)[_-]?/, '');
  const clean = withoutBrokerPrefix.replace(/[^A-Z0-9]/g, '').replace(/M$/, '');
  if (clean.startsWith('XAU') || clean === 'GOLD') return 100;
  if (clean.startsWith('XAG') || clean === 'SILVER') return 5000;
  if (/^(BTC|ETH|SOL|XRP|LTC|ADA|DOGE|BNB|AVAX|DOT|LINK|BCH)/.test(clean)) return 1;
  if (clean === 'USOIL' || clean === 'UKOIL' || clean === 'WTI' || clean === 'BRENT' || clean === 'OILCRUDE') return 1000;
  if (/^(US100|US30|US50|USTEC|NAS100|SPX500|DE40|UK100|JP225|HK50|FR40)/.test(clean)) return 1;
  if (/^[A-Z]{6}$/.test(clean)) return 100000;
  return 1;
}

function estimatePositionPnlUsd(
  epic: string,
  direction: 'BUY' | 'SELL',
  entryPrice: number,
  markPrice: number,
  size: number,
  contractSize?: number
): number {
  if (
    !Number.isFinite(entryPrice) ||
    !Number.isFinite(markPrice) ||
    !Number.isFinite(size) ||
    entryPrice <= 0 ||
    markPrice <= 0 ||
    size <= 0
  ) {
    return 0;
  }
  const mult =
    contractSize && Number.isFinite(contractSize) && contractSize > 0
      ? contractSize
      : inferClientContractSize(epic);
  const priceDelta = direction === 'BUY' ? markPrice - entryPrice : entryPrice - markPrice;
  let pnl = priceDelta * size * mult;
  const clean = String(epic || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.length === 6 && clean.startsWith('USD') && !clean.endsWith('USD')) {
    pnl = pnl / markPrice;
  }
  return Number.isFinite(pnl) ? Number(pnl.toFixed(2)) : 0;
}

type TradeSubTab = 'watchlists' | 'positions' | 'orders' | 'history' | 'audit';
type CategoryFilter = 'ALL' | 'AUTO' | 'MANUAL' | 'CHART';

function isAutoActiveForScope(
  cfg: SymbolStrategyConfig | undefined,
  scope: SupportedBrokerType
): boolean {
  if (!cfg) return false;
  if (cfg.brokerAutoMode && typeof cfg.brokerAutoMode[scope] === 'boolean') {
    return Boolean(cfg.brokerAutoMode[scope]);
  }
  return Boolean(cfg.autoMode);
}

interface TradeHubProps {
  currentUser: PublicAppUser | null;
  activeBroker: SupportedBrokerType;
  onChangeActiveBroker: (broker: SupportedBrokerType) => void;
  symbols: Record<string, SymbolMarket>;
  portfolios: PortfolioAccount[];
  positions: Position[];
  manualExternalPositions: ExternalManualPosition[];
  logs: LogEntry[];
  searchQuery: string;
  onRefresh: () => Promise<void> | void;
  onSelectInstrumentForChart: (epic: SymbolEpic) => void;
  onSwitchExecutionMode: (
    epic: SymbolEpic,
    nextMode: 'AUTO' | 'MANUAL',
    brokerScope?: SupportedBrokerType
  ) => Promise<{ ok: boolean; error?: string }>;
  onUpdateSymbolConfig: (
    epic: SymbolEpic,
    updates: Partial<SymbolStrategyConfig>,
    brokerScope?: SupportedBrokerType
  ) => Promise<void> | void;
  onDeployPackage: (
    epic: SymbolEpic,
    direction: 'BUY' | 'SELL',
    lot1MarginPct: number,
    lot2MarginPct: number,
    source?: 'CHART' | 'MANUAL'
  ) => Promise<any>;
  onClosePosition: (id: string, portfolioId?: string) => Promise<void>;
  onCloseAllPositions?: () => Promise<{
    ok: boolean;
    closedCount: number;
    failedCount: number;
    resetToManualEpics: string[];
    error?: string;
  }>;
  onRemoveInstrument?: (
    epic: SymbolEpic
  ) => Promise<{ ok: boolean; error?: string; nextSelected?: SymbolEpic }>;
  lastSweepAt?: string | null;
  snapshotAt?: string | null;
}

function fmtPrice(val: number, tick: number = 0.01): string {
  if (!Number.isFinite(val)) return '0.00';
  const dec = tick >= 1 ? 1 : tick >= 0.1 ? 1 : tick >= 0.01 ? 2 : tick >= 0.001 ? 3 : 4;
  return val.toFixed(dec);
}

function displayShortName(sym: SymbolMarket): { primary: string; secondary: string } {
  const cleanTicker = getCleanTicker(sym);
  const map: Record<string, { primary: string; secondary: string }> = {
    XAUUSD: { primary: 'GOLD', secondary: 'XAUUSD' },
    US100: { primary: 'US100', secondary: 'NASDAQ 100' },
    USOIL: { primary: 'OIL_CRUDE', secondary: 'USOIL' },
    BTCUSD: { primary: 'BTCUSD', secondary: 'BTC/USD' },
    ETHUSD: { primary: 'ETHUSD', secondary: 'ETH/USD' },
  };
  if (getSymbolBroker(sym) === 'CAPITAL_COM' && map[sym.epic]) {
    return map[sym.epic];
  }
  return { primary: cleanTicker, secondary: sym.name || sym.shortTag || cleanTicker };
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
  activeBroker,
  onChangeActiveBroker,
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
  onCloseAllPositions,
  onRemoveInstrument,
  lastSweepAt,
  snapshotAt,
}) => {
  const [subTab, setSubTab] = useState<TradeSubTab>('watchlists');
  const [filterCat, setFilterCat] = useState<CategoryFilter>('ALL');
  const [accountFilter, setAccountFilter] = useState<string>('ALL');
  const [refreshing, setRefreshing] = useState(false);
  const [switchingEpic, setSwitchingEpic] = useState<string | null>(null);
  const [deployingEpic, setDeployingEpic] = useState<string | null>(null);
  const [closingId, setClosingId] = useState<string | null>(null);
  const [closingAll, setClosingAll] = useState(false);
  const [showCloseAllModal, setShowCloseAllModal] = useState(false);
  const [removeTargetSym, setRemoveTargetSym] = useState<SymbolMarket | null>(null);
  const [removingEpic, setRemovingEpic] = useState<string | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [stModalEpic, setStModalEpic] = useState<string | null>(null);
  const [stLenDraft, setStLenDraft] = useState<string>('1');
  const [stFactorDraft, setStFactorDraft] = useState<string>('2.1');
  const [hmModalEpic, setHmModalEpic] = useState<string | null>(null);
  const [hmRsiDraft, setHmRsiDraft] = useState<string>('9');
  const [hmWmaDraft, setHmWmaDraft] = useState<string>('21');
  const [hmEmaDraft, setHmEmaDraft] = useState<string>('3');
  const [atrModalEpic, setAtrModalEpic] = useState<string | null>(null);
  const [atrLenDraft, setAtrLenDraft] = useState<string>('5');
  const [atrDivDraft, setAtrDivDraft] = useState<string>('5');
  const [copiedCronUrl, setCopiedCronUrl] = useState(false);
  const [auditScopeFilter, setAuditScopeFilter] = useState<'ALL' | 'AUTO' | 'MANUAL'>('ALL');

  const riskRefBricks = 2;

  const effectiveBrokerScope: SupportedBrokerType = activeBroker;

  const hasCapLive = portfolios.some(
    p => p.brokerType !== 'EXNESS' && p.brokerType !== 'DHAN' && p.connected
  );
  const hasExnLive = portfolios.some(p => p.brokerType === 'EXNESS' && p.connected);
  const hasDhanLive = portfolios.some(p => p.brokerType === 'DHAN' && p.connected);

  const isBrokerLive = (b: SupportedBrokerType): boolean =>
    b === 'DHAN' ? hasDhanLive : b === 'EXNESS' ? hasExnLive : hasCapLive;

  const brokerScriptCounts = useMemo(() => {
    const counts: Record<SupportedBrokerType, number> = { CAPITAL_COM: 0, EXNESS: 0, DHAN: 0 };
    for (const sym of Object.values(symbols)) {
      counts[getSymbolBroker(sym)] += 1;
    }
    return counts;
  }, [symbols]);

  // Available balance & equity strictly for the selected broker workspace (prevents mixing USD and INR)
  const availBalanceBroker = useMemo(() => {
    const brokerPortfolios = portfolios.filter(
      p => resolvePortfolioBroker(p.brokerType) === effectiveBrokerScope
    );
    const connected = brokerPortfolios.filter(p => p.connected && !p.manuallyDisconnected);
    const list = connected.length > 0 ? connected : brokerPortfolios;
    return list.reduce((sum, p) => sum + Number(p.availableMargin || p.balance || p.equity || 0), 0);
  }, [portfolios, effectiveBrokerScope]);

  const equityBroker = useMemo(() => {
    const brokerPortfolios = portfolios.filter(
      p => resolvePortfolioBroker(p.brokerType) === effectiveBrokerScope
    );
    const connected = brokerPortfolios.filter(p => p.connected && !p.manuallyDisconnected);
    const list = connected.length > 0 ? connected : brokerPortfolios;
    return list.reduce((sum, p) => sum + Number(p.equity || p.balance || p.availableMargin || 0), 0);
  }, [portfolios, effectiveBrokerScope]);

  const query = searchQuery.trim().toLowerCase();

  // Separate Filled Open Positions vs Working Limit Orders (full set + active broker counts)
  const filledPositions = useMemo(() => {
    const internal = positions.filter(
      p =>
        p.orderStatus === 'FILLED' ||
        (p.orderStatus !== 'WORKING' && (p.lotType === 'EDGE_STOP' || p.lotType === 'MANUAL_POSITION'))
    );
    const external = manualExternalPositions.filter(e => e.orderStatus === 'FILLED');
    const brokerTotal =
      internal.filter(p => resolvePortfolioBroker(p.brokerType) === effectiveBrokerScope).length +
      external.filter(e => resolvePortfolioBroker(e.brokerType) === effectiveBrokerScope).length;
    return { internal, external, total: brokerTotal, allTotal: internal.length + external.length };
  }, [positions, manualExternalPositions, effectiveBrokerScope]);

  const filledPositionsByBroker = useMemo(() => {
    const counts: Record<SupportedBrokerType, number> = { CAPITAL_COM: 0, EXNESS: 0, DHAN: 0 };
    for (const p of filledPositions.internal) {
      counts[resolvePortfolioBroker(p.brokerType)] += 1;
    }
    for (const e of filledPositions.external) {
      counts[resolvePortfolioBroker(e.brokerType)] += 1;
    }
    return counts;
  }, [filledPositions]);

  const workingOrders = useMemo(() => {
    const internal = positions.filter(
      p =>
        p.orderStatus === 'WORKING' ||
        (p.orderStatus !== 'FILLED' && (p.lotType === 'PULLBACK_50' || p.lotType === 'MANUAL_LIMIT'))
    );
    const external = manualExternalPositions.filter(e => e.orderStatus === 'WORKING');
    const brokerTotal =
      internal.filter(p => resolvePortfolioBroker(p.brokerType) === effectiveBrokerScope).length +
      external.filter(e => resolvePortfolioBroker(e.brokerType) === effectiveBrokerScope).length;
    return { internal, external, total: brokerTotal, allTotal: internal.length + external.length };
  }, [positions, manualExternalPositions, effectiveBrokerScope]);

  // Strict Option A: Watchlist shows ONLY instruments owned by the active broker
  const symbolList = useMemo(() => {
    const list = Object.values(symbols).filter(s => getSymbolBroker(s) === effectiveBrokerScope);
    if (!query) return list;
    return list.filter(s => {
      const names = displayShortName(s);
      const clean = getCleanTicker(s).toLowerCase();
      return (
        s.epic.toLowerCase().includes(query) ||
        clean.includes(query) ||
        s.name.toLowerCase().includes(query) ||
        names.primary.toLowerCase().includes(query) ||
        names.secondary.toLowerCase().includes(query)
      );
    });
  }, [symbols, query, effectiveBrokerScope]);

  const accountFilterOptions = useMemo(() => {
    const map = new Map<string, { id: string; label: string; brokerType: SupportedBrokerType }>();
    for (const p of portfolios) {
      const bType = resolvePortfolioBroker(p.brokerType);
      if (bType !== effectiveBrokerScope) continue;
      const acctSuffix = p.accountId ? ` (#${p.accountId})` : '';
      map.set(p.id, {
        id: p.id,
        label: `${getBrokerDisplayLabel(bType)} · ${p.name}${acctSuffix}`,
        brokerType: bType,
      });
    }
    return Array.from(map.values());
  }, [portfolios, effectiveBrokerScope]);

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
        // Scope execution history to active broker
        const sym = symbols[l.epic];
        if (sym) {
          if (getSymbolBroker(sym) !== effectiveBrokerScope) return false;
        } else {
          const acctUpper = (l.account || '').toUpperCase();
          const isDhanLog = acctUpper.includes('DHAN') || msg.includes('DHAN');
          const isExnLog = acctUpper.includes('EXNESS') || msg.includes('EXNESS');
          const logBroker: SupportedBrokerType = isDhanLog ? 'DHAN' : isExnLog ? 'EXNESS' : 'CAPITAL_COM';
          if (logBroker !== effectiveBrokerScope) return false;
        }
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
  }, [logs, query, filterCat, symbols, effectiveBrokerScope]);

  const activeBrokerPortfolios = portfolios.filter(
    p => resolvePortfolioBroker(p.brokerType) === effectiveBrokerScope
  );
  const primaryBrokerPortfolio =
    activeBrokerPortfolios.find(p => p.connected && !p.manuallyDisconnected) ||
    activeBrokerPortfolios[0];
  const accountDisplayName =
    primaryBrokerPortfolio?.name || currentUser?.fullName || `${getBrokerDisplayLabel(effectiveBrokerScope)} Workspace`;
  const activeBrokerConnected = isBrokerLive(effectiveBrokerScope);
  const brokerStatusText = activeBrokerConnected
    ? getBrokerLiveLabel(effectiveBrokerScope)
    : `${getBrokerDisplayLabel(effectiveBrokerScope)} Offline`;
  const activeBrokerName = getBrokerLiveLabel(effectiveBrokerScope);

  const triggerRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setTimeout(() => setRefreshing(false), 350);
    }
  };

  const handleModeSwitch = async (sym: SymbolMarket, nextMode: 'AUTO' | 'MANUAL') => {
    const symBroker = getSymbolBroker(sym);
    const currentlyAuto = isAutoActiveForScope(sym.config, symBroker);
    if ((nextMode === 'AUTO' && currentlyAuto) || (nextMode === 'MANUAL' && !currentlyAuto)) return;
    setSwitchingEpic(sym.epic);
    setFeedbackBanner(null);
    try {
      const res = await onSwitchExecutionMode(sym.epic, nextMode, symBroker);
      if (!res.ok) {
        setFeedbackBanner({
          ok: false,
          text: res.error || `Could not switch ${getCleanTicker(sym)} to ${nextMode}.`,
        });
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

  const handleCloseDeal = async (id: string, portfolioId?: string) => {
    setClosingId(id);
    try {
      await onClosePosition(id, portfolioId);
    } finally {
      setClosingId(null);
    }
  };

  const handleConfirmCloseAll = async () => {
    if (!onCloseAllPositions || closingAll) return;
    setClosingAll(true);
    setFeedbackBanner(null);
    try {
      const res = await onCloseAllPositions();
      setShowCloseAllModal(false);
      if (res.ok) {
        const manualSuffix =
          res.resetToManualEpics.length > 0
            ? ` Reset to MANUAL: ${res.resetToManualEpics.join(', ')}.`
            : '';
        setFeedbackBanner({
          ok: true,
          text:
            res.closedCount > 0
              ? `Closed ${res.closedCount} position${res.closedCount === 1 ? '' : 's'} across all brokers.${manualSuffix}`
              : 'No open positions remained across connected brokers.',
        });
      } else {
        const partialNote =
          res.closedCount > 0 ? `Closed ${res.closedCount}, failed ${res.failedCount}. ` : '';
        setFeedbackBanner({
          ok: false,
          text: `${partialNote}${res.error || 'Could not close all positions.'}`,
        });
      }
    } finally {
      setClosingAll(false);
    }
  };

  const handleConfirmRemoveInstrument = async () => {
    if (!onRemoveInstrument || !removeTargetSym || removingEpic) return;
    const target = removeTargetSym;
    setRemovingEpic(target.epic);
    setFeedbackBanner(null);
    try {
      const res = await onRemoveInstrument(target.epic);
      setRemoveTargetSym(null);
      if (res.ok) {
        setFeedbackBanner({
          ok: true,
          text: `Removed ${getCleanTicker(target)} from ${getBrokerDisplayLabel(getSymbolBroker(target))} Watchlist & Chart.`,
        });
      } else {
        setFeedbackBanner({
          ok: false,
          text: res.error || `Could not remove ${getCleanTicker(target)}.`,
        });
      }
    } finally {
      setRemovingEpic(null);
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

  const openHmSettings = (sym: SymbolMarket) => {
    setHmModalEpic(sym.epic);
    setHmRsiDraft(String(sym.config.hmRsiLen ?? 9));
    setHmWmaDraft(String(sym.config.hmWmaLen ?? 21));
    setHmEmaDraft(String(sym.config.hmEmaLen ?? 3));
  };

  const saveHmSettings = async () => {
    if (!hmModalEpic) return;
    const rsiLen = Math.max(2, Math.min(50, Math.round(Number(hmRsiDraft) || 9)));
    const wmaLen = Math.max(2, Math.min(100, Math.round(Number(hmWmaDraft) || 21)));
    const emaLen = Math.max(1, Math.min(50, Math.round(Number(hmEmaDraft) || 3)));
    await onUpdateSymbolConfig(hmModalEpic, {
      hmRsiLen: rsiLen,
      hmWmaLen: wmaLen,
      hmEmaLen: emaLen,
    });
    setHmModalEpic(null);
  };

  const openAtrSettings = (sym: SymbolMarket) => {
    const customLen = sym.config.customAtrLen ?? sym.config.atrLen ?? 5;
    const customDiv = sym.config.customAtrDiv ?? sym.config.atrDiv ?? 5;
    setAtrModalEpic(sym.epic);
    setAtrLenDraft(String(customLen));
    setAtrDivDraft(String(customDiv));
  };

  const toggleCustomAtr = async (sym: SymbolMarket) => {
    const isCustomOn = Boolean(
      sym.config?.useCustomAtr ?? (sym.config?.atrLen !== 5 || sym.config?.atrDiv !== 5)
    );
    if (isCustomOn) {
      await onUpdateSymbolConfig(sym.epic, {
        useCustomAtr: false,
        atrLen: 5,
        atrDiv: 5,
      });
      return;
    }
    const savedLen = sym.config?.customAtrLen ?? 5;
    const savedDiv = sym.config?.customAtrDiv ?? 5;
    if (savedLen === 5 && savedDiv === 5) {
      openAtrSettings(sym);
      return;
    }
    await onUpdateSymbolConfig(sym.epic, {
      useCustomAtr: true,
      atrLen: savedLen,
      atrDiv: savedDiv,
      customAtrLen: savedLen,
      customAtrDiv: savedDiv,
    });
  };

  const saveAtrSettings = async () => {
    if (!atrModalEpic) return;
    const atrLen = Math.max(1, Math.min(50, Math.round(Number(atrLenDraft) || 5)));
    const atrDiv = Math.max(0.5, Math.min(50, Number(Number(atrDivDraft || 5).toFixed(2))));
    const isCustom = atrLen !== 5 || atrDiv !== 5;
    await onUpdateSymbolConfig(atrModalEpic, {
      useCustomAtr: isCustom,
      atrLen: isCustom ? atrLen : 5,
      atrDiv: isCustom ? atrDiv : 5,
      customAtrLen: atrLen,
      customAtrDiv: atrDiv,
    });
    setAtrModalEpic(null);
  };

  const resetAtrSettingsToStd = async () => {
    if (!atrModalEpic) return;
    await onUpdateSymbolConfig(atrModalEpic, {
      useCustomAtr: false,
      atrLen: 5,
      atrDiv: 5,
      customAtrLen: 5,
      customAtrDiv: 5,
    });
    setAtrModalEpic(null);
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
        <div className="max-w-5xl w-full mx-auto px-2.5 sm:px-5 grid grid-cols-5 text-[12px] sm:text-[13px] font-medium">
          {(
            [
              { id: 'watchlists', label: 'Watchlists' },
              { id: 'positions', label: `Positions (${filledPositions.total})` },
              { id: 'orders', label: `Orders (${workingOrders.total})` },
              { id: 'history', label: 'History' },
              { id: 'audit', label: 'Audit' },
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
                  <span className="absolute bottom-0 left-2 sm:left-3 right-2 sm:right-3 h-[2.5px] rounded-full bg-slate-950 dark:bg-emerald-400" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Content Container */}
      <div className="max-w-5xl w-full mx-auto px-3.5 sm:px-5 py-4 space-y-3.5 pb-8">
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
            {/* Account & Broker Workspace Strip (Strict Option A Per-Broker Isolation) */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-200/80 dark:border-[#1f2937]">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[15px] font-bold text-slate-900 dark:text-white truncate">
                    {accountDisplayName}
                  </span>
                  <span className="text-slate-300 dark:text-slate-600 shrink-0">·</span>
                  <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        activeBrokerConnected ? 'bg-emerald-500' : 'bg-slate-400'
                      }`}
                    />
                    {brokerStatusText}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={triggerRefresh}
                  aria-label="Refresh quotes"
                  className="sm:hidden w-9 h-9 rounded-full flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#141b26] transition-colors cursor-pointer shrink-0"
                >
                  <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
                </button>
              </div>
              <div className="flex items-center gap-2 min-w-0 max-w-full">
                <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-[#131924] border border-slate-200/80 dark:border-[#1f2937] overflow-x-auto no-scrollbar max-w-full">
                  {ALL_BROKERS.map(b => {
                    const active = effectiveBrokerScope === b;
                    const live = isBrokerLive(b);
                    return (
                      <button
                        key={b}
                        type="button"
                        onClick={() => {
                          onChangeActiveBroker(b);
                          setAccountFilter('ALL');
                        }}
                        className={`h-8 sm:h-7 px-2.5 rounded-md text-[11.5px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          active
                            ? 'bg-white dark:bg-[#1e293b] text-slate-950 dark:text-white shadow-2xs'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            live ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                          }`}
                        />
                        <span>{getBrokerDisplayLabel(b)}</span>
                        <span className="text-[10.5px] tabular-nums opacity-65">
                          ({brokerScriptCounts[b]})
                        </span>
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={triggerRefresh}
                  aria-label="Refresh quotes"
                  className="hidden sm:flex w-9 h-9 rounded-full items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#141b26] transition-colors cursor-pointer shrink-0"
                >
                  <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {symbolList.length === 0 && (
              <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] p-8 text-center space-y-2">
                <div className="text-[14px] font-bold text-slate-900 dark:text-white">
                  {query
                    ? `No ${getBrokerDisplayLabel(effectiveBrokerScope)} scripts match "${searchQuery.trim()}"`
                    : `No ${getBrokerDisplayLabel(effectiveBrokerScope)} scripts in Watchlist yet`}
                </div>
                <p className="text-[12px] text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
                  {effectiveBrokerScope === 'DHAN'
                    ? 'Search NSE, BSE, or MCX scripts in the top search bar (e.g. RELIANCE, TCS, HDFCBANK, NIFTY) to add them strictly to your Dhan India Watchlist & Chart with live INR lot rules.'
                    : effectiveBrokerScope === 'EXNESS'
                    ? 'Search Exness live scripts in the top search bar (e.g. XAUUSD, BTCUSD, EURUSD, US30) to add them strictly to your Exness Watchlist & Chart with live Exness lot sizing.'
                    : 'Search Capital.com live scripts in the top search bar to add them to your Capital.com Watchlist & Chart.'}
                </p>
              </div>
            )}

            {/* Responsive 1-col mobile / 2-col tablet+ Watchlist Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {symbolList.map(sym => {
                const names = displayShortName(sym);
                const spread = Math.max(sym.tick, (sym.ask || sym.cmp) - (sym.bid || sym.cmp));
                const leverage = Math.round(sym.brokerSpecs?.effectiveLeverage || 100);
                const symBroker = getSymbolBroker(sym);
                const currencySym = getBrokerCurrencySymbol(symBroker);
                const isAuto = isAutoActiveForScope(sym.config, symBroker);
                const allocMode = sym.config?.allocationMode === 'margin' ? 'margin' : 'lot';
                const minLot = Math.max(0.0001, sym.brokerSpecs?.minDealSize ?? sym.minDealSize ?? 0.01);
                const stepLot = Math.max(0.0001, sym.brokerSpecs?.minSizeIncrement ?? sym.dealSizeIncrement ?? minLot);
                const lot1 = sym.config?.lot1Size ?? minLot;
                const lot2 = sym.config?.lot2Size ?? minLot;
                const stEnabled = Boolean(sym.config?.useSupertrend);
                const stDir = sym.diagnostics?.supertrendDirection ?? sym.trend;
                const stBull = stDir !== -1;
                const hmEnabled = Boolean(sym.config?.useHilegaMilega);
                const hmDir = sym.diagnostics?.hilegaMilegaDirection ?? null;
                const hmBadgeLabel = hmDir === 1 ? 'BULLISH' : hmDir === -1 ? 'BEARISH' : 'NEUTRAL';
                const hmBadgeTone =
                  hmDir === 1
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : hmDir === -1
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-slate-500 dark:text-slate-400';
                const greenRun = sym.greenRun || 0;
                const redRun = sym.redRun || 0;
                const reqGreen = isAuto && hmEnabled ? 1 : (sym.config?.greenBuy || 2);
                const reqRed = isAuto && hmEnabled ? 1 : (sym.config?.redSell || 2);
                const qualifiedBuy = sym.trend === 1 && greenRun >= reqGreen;
                const qualifiedSell = sym.trend === -1 && redRun >= reqRed;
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
                    {/* Band 1: Full Symbol Header + 24h Delta + Safe Remove */}
                    <div className="w-full flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectInstrumentForChart(sym.epic)}
                        className="flex-1 min-w-0 flex items-baseline gap-1.5 flex-wrap text-left cursor-pointer group"
                      >
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 self-center" strokeWidth={2.6} />
                        <span className="text-[15.5px] font-extrabold tracking-tight text-slate-950 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
                          {names.primary}
                        </span>
                        <span className="text-[11.5px] font-medium text-slate-400 dark:text-slate-500 whitespace-nowrap">
                          {names.secondary}
                        </span>
                      </button>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onSelectInstrumentForChart(sym.epic)}
                          className={`text-[12px] font-semibold tabular-nums whitespace-nowrap pt-0.5 cursor-pointer ${
                            sym.change24h >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {deltaSign}
                          {deltaApprox.toFixed(2)} ({pctSign}
                          {sym.change24h.toFixed(2)}%)
                        </button>
                        {onRemoveInstrument && sym.isCustom && (
                          <button
                            type="button"
                            onClick={() => setRemoveTargetSym(sym)}
                            title={`Remove ${names.primary} from Watchlist & Chart`}
                            aria-label={`Remove ${names.primary}`}
                            className="w-6 h-6 rounded-md flex items-center justify-center text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Band 2: Sparkline & Unit Specs + H/S/L & SELL/BUY Boxes */}
                    <div className="flex items-end justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => onSelectInstrumentForChart(sym.epic)}
                        className="flex-1 min-w-0 flex flex-col justify-between gap-2 text-left cursor-pointer"
                      >
                        <MiniRenkoSparkline bricks={sym.bricksHistory || []} />
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
                          <span>
                            Unit: <strong className="font-semibold text-slate-700 dark:text-slate-200">{fmtPrice(sym.brickSize, sym.tick)}</strong>
                          </span>
                          <span className="text-slate-300 dark:text-slate-600">·</span>
                          <span>
                            Min {minLot} · {leverage}x
                          </span>
                        </div>
                      </button>

                      {/* Right Price & Bid/Ask Column */}
                      <div className="shrink-0 flex flex-col items-end gap-1.5">
                        <div className="text-[10.5px] font-medium text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                          H: {fmtPrice(sym.high23h, sym.tick)} &nbsp;S: {fmtPrice(spread, sym.tick)} &nbsp;L: {fmtPrice(sym.low23h, sym.tick)}
                        </div>
                        <div className="grid grid-cols-2 gap-1.5 w-[154px] sm:w-[164px]">
                          <button
                            type="button"
                            onClick={() => onSelectInstrumentForChart(sym.epic)}
                            className="rounded-xl border border-emerald-500/50 dark:border-emerald-500/40 bg-white dark:bg-[#090d14] hover:bg-emerald-50/60 dark:hover:bg-emerald-950/30 px-2 py-2 text-center transition-colors cursor-pointer"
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
                            className="rounded-xl border border-emerald-500/50 dark:border-emerald-500/40 bg-white dark:bg-[#090d14] hover:bg-emerald-50/60 dark:hover:bg-emerald-950/30 px-2 py-2 text-center transition-colors cursor-pointer"
                          >
                            <div className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 leading-none">
                              BUY
                            </div>
                            <div className="text-[13px] font-bold tabular-nums text-emerald-700 dark:text-emerald-300 mt-1 leading-none">
                              {fmtPrice(sym.ask || sym.cmp, sym.tick)}
                            </div>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Mode & Sizing Controls */}
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-[#1c2432]">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[12px] font-medium text-slate-500 dark:text-slate-400">
                          Mode
                        </span>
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
                          step={allocMode === 'lot' ? stepLot : 0.1}
                          min={allocMode === 'lot' ? minLot : 0.1}
                          max={allocMode === 'lot' ? undefined : 100}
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
                          className="w-20 text-right bg-transparent text-[13px] font-bold tabular-nums text-slate-900 dark:text-white focus:outline-none"
                        />
                      </label>

                      <label className="h-10 px-3 rounded-xl border border-slate-200 dark:border-[#243043] bg-slate-50/70 dark:bg-[#090d14] flex items-center justify-between gap-2">
                        <span className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {allocMode === 'lot' ? 'Order Lot 2' : 'Margin 2 %'}
                        </span>
                        <input
                          type="number"
                          step={allocMode === 'lot' ? stepLot : 0.1}
                          min={allocMode === 'lot' ? minLot : 0.1}
                          max={allocMode === 'lot' ? undefined : 100}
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
                          className="w-20 text-right bg-transparent text-[13px] font-bold tabular-nums text-slate-900 dark:text-white focus:outline-none"
                        />
                      </label>
                    </div>

                    {/* SL % (Risk) & Reward % (TP) Row when allocationMode === 'margin' */}
                    {allocMode === 'margin' && (
                      <div className="grid grid-cols-2 gap-2.5">
                        <label
                          className="h-10 px-3 rounded-xl border border-slate-200 dark:border-[#243043] bg-slate-50/70 dark:bg-[#090d14] flex items-center justify-between gap-2"
                          title="Stop Loss % risk of account equity"
                        >
                          <span className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            SL % (Risk)
                          </span>
                          <input
                            type="number"
                            step={0.1}
                            min={0.1}
                            max={50}
                            value={sym.config.marginSlPct ?? 1.0}
                            onChange={e => {
                              const val = parseFloat(e.target.value);
                              if (!Number.isFinite(val) || val <= 0) return;
                              onUpdateSymbolConfig(sym.epic, { marginSlPct: val });
                            }}
                            className="w-20 text-right bg-transparent text-[13px] font-bold tabular-nums text-slate-900 dark:text-white focus:outline-none"
                          />
                        </label>

                        <label
                          className="h-10 px-3 rounded-xl border border-slate-200 dark:border-[#243043] bg-slate-50/70 dark:bg-[#090d14] flex items-center justify-between gap-2"
                          title="Take Profit reward % target of account equity"
                        >
                          <span className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            Reward % (TP)
                          </span>
                          <input
                            type="number"
                            step={0.1}
                            min={0.1}
                            max={100}
                            value={sym.config.marginRewardPct ?? 1.0}
                            onChange={e => {
                              const val = parseFloat(e.target.value);
                              if (!Number.isFinite(val) || val <= 0) return;
                              onUpdateSymbolConfig(sym.epic, { marginRewardPct: val });
                            }}
                            className="w-20 text-right bg-transparent text-[13px] font-bold tabular-nums text-slate-900 dark:text-white focus:outline-none"
                          />
                        </label>
                      </div>
                    )}

                    {/* Live Risk / Reward Preview */}
                    {(() => {
                      const lotMult =
                        sym.brokerSpecs?.lotSize && sym.brokerSpecs.lotSize > 0
                          ? sym.brokerSpecs.lotSize
                          : 1;
                      const symAvail =
                        sym.diagnostics?.availableMargin && sym.diagnostics.availableMargin > 0
                          ? sym.diagnostics.availableMargin
                          : availBalanceBroker;
                      const symEquity = equityBroker > 0 ? equityBroker : symAvail;

                      if (allocMode === 'margin') {
                        const slPct = sym.config?.marginSlPct ?? 1.0;
                        const rewardPct = sym.config?.marginRewardPct ?? 1.0;
                        const totalMarginPct =
                          (sym.config?.lot1MarginPct ?? 0.5) + (sym.config?.lot2MarginPct ?? 0.5);
                        const slUsd = symEquity > 0 ? (symEquity * slPct) / 100 : 0;
                        const tpUsd = symEquity > 0 ? (symEquity * rewardPct) / 100 : 0;
                        const useSt = Boolean(sym.config?.useSupertrend);
                        const diag = sym.diagnostics;
                        if (isAuto && useSt) {
                          const stValNum = diag?.stRiskSupertrendValue ?? diag?.supertrendValue ?? null;
                          const stValStr =
                            stValNum != null && Number.isFinite(stValNum) && stValNum > 0
                              ? fmtPrice(stValNum, sym.tick)
                              : '—';
                          if (diag?.stRiskPreviewValid) {
                            const marginUsedPreview = Number(diag.stRiskMarginUsd ?? 0);
                            const l1QtyPreview = Number(diag.stRiskLeg1Qty ?? 0);
                            const l2QtyPreview = Number(diag.stRiskLeg2Qty ?? 0);
                            const slRiskUsdPreview = Number(diag.stRiskTargetSlUsd ?? slUsd);
                            const tpRewardUsdPreview = Number(diag.stRiskTargetRewardUsd ?? tpUsd);
                            return (
                              <div className="flex flex-col gap-0.5 px-2.5 py-1.5 rounded-xl bg-slate-50/75 dark:bg-[#090d14] border border-slate-200/70 dark:border-[#1c2432] text-[11px] tabular-nums">
                                <div className="flex items-center justify-between gap-2 min-w-0 truncate text-slate-600 dark:text-slate-300">
                                  <span className="truncate font-semibold text-slate-700 dark:text-slate-200">
                                    ST Risk · {currencySym}{marginUsedPreview.toFixed(2)} · L1 {l1QtyPreview} + L2 {l2QtyPreview}
                                  </span>
                                </div>
                                <div className="min-w-0 truncate text-slate-600 dark:text-slate-300">
                                  <span className="text-slate-400 dark:text-slate-500">SL: </span>
                                  <strong className="text-rose-600 dark:text-rose-400">
                                    {currencySym}{slRiskUsdPreview.toFixed(2)} (ST {stValStr})
                                  </strong>
                                  <span className="text-slate-400 dark:text-slate-500"> · TP: </span>
                                  <strong className="text-emerald-600 dark:text-emerald-400">
                                    {currencySym}{tpRewardUsdPreview.toFixed(2)}
                                  </strong>
                                  <span className="text-slate-400 dark:text-slate-500"> ({rewardPct.toFixed(1)}%)</span>
                                </div>
                              </div>
                            );
                          }
                          return (
                            <div className="flex flex-col gap-0.5 px-2.5 py-1.5 rounded-xl bg-slate-50/75 dark:bg-[#090d14] border border-slate-200/70 dark:border-[#1c2432] text-[11px] tabular-nums">
                              <div className="min-w-0 truncate text-amber-600 dark:text-amber-400 font-semibold">
                                ST Risk · {diag?.stRiskReason || 'Awaiting ST / Cap budget'}
                              </div>
                              <div className="min-w-0 truncate text-slate-600 dark:text-slate-300">
                                <span className="text-slate-400 dark:text-slate-500">SL: </span>
                                <strong className="text-rose-600 dark:text-rose-400">
                                  {currencySym}{slUsd.toFixed(2)} ({slPct.toFixed(1)}%{stValStr !== '—' ? ` · ST ${stValStr}` : ''})
                                </strong>
                                <span className="text-slate-400 dark:text-slate-500"> · TP: </span>
                                <strong className="text-emerald-600 dark:text-emerald-400">
                                  {currencySym}{tpUsd.toFixed(2)}
                                </strong>
                                <span className="text-slate-400 dark:text-slate-500"> ({rewardPct.toFixed(1)}%)</span>
                              </div>
                            </div>
                          );
                        }
                        return (
                          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-50/75 dark:bg-[#090d14] border border-slate-200/70 dark:border-[#1c2432] text-[11px] tabular-nums">
                            <div className="min-w-0 truncate text-slate-600 dark:text-slate-300">
                              <span className="text-slate-400 dark:text-slate-500">SL: </span>
                              <strong className="text-rose-600 dark:text-rose-400">
                                {useSt ? 'Supertrend SL' : `${currencySym}${slUsd.toFixed(2)} (${slPct.toFixed(1)}%)`}
                              </strong>
                              <span className="text-slate-400 dark:text-slate-500"> · TP: </span>
                              <strong className="text-emerald-600 dark:text-emerald-400">
                                {currencySym}{tpUsd.toFixed(2)}
                              </strong>
                              <span className="text-slate-400 dark:text-slate-500"> ({rewardPct.toFixed(1)}%)</span>
                            </div>
                            <span className="shrink-0 font-semibold text-slate-500 dark:text-slate-400">
                              Margin: {totalMarginPct.toFixed(1)}%
                            </span>
                          </div>
                        );
                      }

                      const riskPerLotUnitUsd =
                        sym.brickSize > 0 ? sym.brickSize * riskRefBricks * lotMult : 0;
                      const activeTotalLots = lot1 + lot2;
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
                              Risk @ {riskRefBricks}B Rev:{' '}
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
                              {currencySym}
                              {estRiskUsd.toFixed(2)}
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
                                title={`Auto-size Lot 1 & Lot 2 so ${riskRefBricks}-brick reversal risks ~${pct}% of available balance`}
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

                    {/* Hilega-Milega (AUTO) Row */}
                    <div className="h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200/80 dark:border-[#1f2937] flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="text-[12px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                          title="Hilega-Milega (AUTO): 1-brick entry when RSI & EMA cross above/below WMA; 1-brick reversal exit when HM flips. Combines with Supertrend when both are ON."
                        >
                          Hilega-Milega (AUTO)
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={hmEnabled}
                          onClick={() => onUpdateSymbolConfig(sym.epic, { useHilegaMilega: !hmEnabled })}
                          className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors cursor-pointer ${
                            hmEnabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 mt-0.5 rounded-full bg-white shadow transition-transform ${
                              hmEnabled ? 'translate-x-[18px]' : 'translate-x-0.5'
                            }`}
                          />
                        </button>
                        <span className={`text-[11px] font-bold tracking-wide ${hmBadgeTone}`}>
                          {hmBadgeLabel}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => openHmSettings(sym)}
                        className="h-7 px-2 rounded-lg border border-slate-200 dark:border-[#243043] bg-white dark:bg-[#111722] text-[11px] font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 tabular-nums cursor-pointer"
                      >
                        <SlidersHorizontal className="w-3 h-3" />
                        ({sym.config.hmRsiLen ?? 9}, {sym.config.hmWmaLen ?? 21}, {sym.config.hmEmaLen ?? 3})
                      </button>
                    </div>

                    {/* Renko ATR (AUTO) Row */}
                    {(() => {
                      const effAtrLen = sym.config?.atrLen ?? 5;
                      const effAtrDiv = sym.config?.atrDiv ?? 5;
                      const customAtrEnabled = Boolean(
                        sym.config?.useCustomAtr ?? (effAtrLen !== 5 || effAtrDiv !== 5)
                      );
                      return (
                        <div className="h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200/80 dark:border-[#1f2937] flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="text-[12px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                              title="Renko ATR (AUTO): Default brick size is ATR 5 (23h) ÷ 5. Toggle ON or click settings to set a custom 23h ATR Length & Divisor for this instrument."
                            >
                              Renko ATR (AUTO)
                            </span>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={customAtrEnabled}
                              onClick={() => toggleCustomAtr(sym)}
                              className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors cursor-pointer ${
                                customAtrEnabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                              }`}
                            >
                              <span
                                className={`inline-block h-4 w-4 mt-0.5 rounded-full bg-white shadow transition-transform ${
                                  customAtrEnabled ? 'translate-x-[18px]' : 'translate-x-0.5'
                                }`}
                              />
                            </button>
                            <span
                              className={`text-[11px] font-bold tracking-wide tabular-nums whitespace-nowrap ${
                                customAtrEnabled
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {customAtrEnabled ? `CUSTOM ${effAtrLen}÷${effAtrDiv}` : 'STD 5÷5'}
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() => openAtrSettings(sym)}
                            className="h-7 px-2 rounded-lg border border-slate-200 dark:border-[#243043] bg-white dark:bg-[#111722] text-[11px] font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 tabular-nums cursor-pointer"
                          >
                            <SlidersHorizontal className="w-3 h-3" />
                            ({effAtrLen}, {effAtrDiv})
                          </button>
                        </div>
                      );
                    })()}

                    {/* Bottom Signal Summary + Deploy / Locked CTA */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div
                          className={`text-[12px] font-semibold flex items-center gap-1.5 leading-snug ${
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
                          <span>
                            {sym.trend === 1
                              ? `Bullish bias · ${qualifiedBuy ? 'BUY qualified' : 'Watching'}`
                              : `Bearish bias · ${qualifiedSell ? 'SELL qualified' : 'Watching'}`}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                          {isAuto
                            ? 'AUTO: Autonomous execution · 3B TP · BE & 2-Stage Trail'
                            : 'MANUAL: Ready for manual signal or direct chart order'}
                        </div>
                      </div>

                      {isAuto ? (
                        <div className="h-10 sm:h-9 px-3 rounded-xl bg-slate-100 dark:bg-[#131924] border border-slate-200 dark:border-[#243043] text-slate-500 dark:text-slate-400 text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 w-full sm:w-auto">
                          <Lock className="w-3.5 h-3.5" />
                          AUTO Active · Manual Locked
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={!qualifiedDir || deployingEpic === sym.epic || Boolean(sym.activeSide)}
                          onClick={() => qualifiedDir && handleQuickDeploy(sym, qualifiedDir)}
                          className={`h-10 sm:h-9 px-3.5 rounded-xl text-[11.5px] font-bold whitespace-nowrap shrink-0 w-full sm:w-auto transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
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
        {subTab === 'positions' && (() => {
          const allPositionRows = [
            ...filledPositions.internal
              .filter(p => matchesCategory(p.origin, p.executionCategory, false))
              .filter(p => !query || p.epic.toLowerCase().includes(query) || (p.accountName || '').toLowerCase().includes(query))
              .map(p => {
                const sym = symbols[p.epic];
                const liveClosePx =
                  p.direction === 'BUY'
                    ? sym?.bid && sym.bid > 0
                      ? sym.bid
                      : sym?.cmp || p.currentPrice
                    : sym?.ask && sym.ask > 0
                    ? sym.ask
                    : sym?.cmp || p.currentPrice;
                const brokerPnl = Number(p.unrealizedPnl);
                const resolvedPnl =
                  Number.isFinite(brokerPnl) && brokerPnl !== 0
                    ? brokerPnl
                    : estimatePositionPnlUsd(
                        p.epic,
                        p.direction,
                        p.entryPrice,
                        liveClosePx,
                        p.size,
                        sym?.brokerSpecs?.lotSize
                      );
                const bType = resolvePortfolioBroker(p.brokerType);
                const pKey = p.portfolioId || `${bType}:${p.accountId || p.accountName || 'primary'}`;
                return {
                  id: p.id,
                  portfolioId: p.portfolioId,
                  accountId: p.accountId,
                  accountName: p.accountName || `${getBrokerDisplayLabel(bType)} Account`,
                  brokerType: bType,
                  groupKey: pKey,
                  epic: p.epic,
                  displayName: sym ? displayShortName(sym).primary : getCleanTicker(null, p.epic),
                  direction: p.direction,
                  tag: p.executionCategory || p.origin || 'MANUAL',
                  size: p.size,
                  entry: p.entryPrice,
                  now: liveClosePx,
                  tp: p.tp,
                  openTime: p.openTime,
                  pnl: resolvedPnl,
                  tick: sym?.tick || 0.01,
                };
              }),
            ...filledPositions.external
              .filter(e => matchesCategory(e.origin, e.executionCategory, true))
              .filter(e => !query || e.brokerEpic.toLowerCase().includes(query) || e.instrumentName.toLowerCase().includes(query))
              .map(e => {
                const brokerPnl = Number(e.unrealizedPnl);
                const resolvedPnl =
                  Number.isFinite(brokerPnl) && brokerPnl !== 0
                    ? brokerPnl
                    : estimatePositionPnlUsd(
                        e.brokerEpic,
                        e.direction,
                        e.entryPrice,
                        e.currentPrice,
                        e.size
                      );
                const bType = resolvePortfolioBroker(e.brokerType);
                const pKey = e.portfolioId || `${bType}:${e.accountId || e.accountName || 'primary'}`;
                return {
                  id: e.id,
                  portfolioId: e.portfolioId,
                  accountId: e.accountId,
                  accountName: e.accountName || `${getBrokerDisplayLabel(bType)} Account`,
                  brokerType: bType,
                  groupKey: pKey,
                  epic: e.brokerEpic,
                  displayName: e.instrumentName || e.brokerEpic,
                  direction: e.direction,
                  tag: 'CHART / EXTERNAL',
                  size: e.size,
                  entry: e.entryPrice,
                  now: e.currentPrice,
                  tp: e.tp,
                  openTime: e.openTime,
                  pnl: resolvedPnl,
                  tick: 0.01,
                };
              }),
          ];

          const positionRows = allPositionRows.filter(row => {
            if (row.brokerType !== effectiveBrokerScope) return false;
            if (accountFilter !== 'ALL' && row.portfolioId !== accountFilter && row.groupKey !== accountFilter) return false;
            return true;
          });

          // Group positions account-wise (Capital.com, Exness, and Dhan accounts)
          const groupedPositions = Array.from(
            positionRows.reduce((map, row) => {
              const existing = map.get(row.groupKey);
              if (existing) {
                existing.rows.push(row);
                existing.totalPnl += row.pnl;
              } else {
                map.set(row.groupKey, {
                  groupKey: row.groupKey,
                  brokerType: row.brokerType,
                  accountName: row.accountName,
                  accountId: row.accountId,
                  rows: [row],
                  totalPnl: row.pnl,
                });
              }
              return map;
            }, new Map<string, {
              groupKey: string;
              brokerType: 'CAPITAL_COM' | 'EXNESS' | 'DHAN';
              accountName: string;
              accountId?: string;
              rows: typeof positionRows;
              totalPnl: number;
            }>()).values()
          );

          const totalFloatingPnl = positionRows.reduce((s, r) => s + r.pnl, 0);
          const totalPos = totalFloatingPnl >= 0;

          return (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="text-[15px] font-bold text-slate-900 dark:text-white">
                  Open Positions ({positionRows.length})
                </h2>
                {positionRows.length > 0 && (
                  <span
                    className={`text-[12.5px] font-bold tabular-nums px-2 py-0.5 rounded-lg border ${
                      totalPos
                        ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                        : 'bg-rose-50 dark:bg-rose-950/35 border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    {totalPos ? '+' : '-'}
                    {Math.abs(totalFloatingPnl).toFixed(2)}{' '}
                    {effectiveBrokerScope === 'DHAN' ||
                    (positionRows.length > 0 && positionRows.every(r => r.brokerType === 'DHAN'))
                      ? 'INR'
                      : 'USD'}
                  </span>
                )}
              </div>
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
                {onCloseAllPositions && (
                  <button
                    type="button"
                    disabled={filledPositions.allTotal === 0 || closingAll}
                    onClick={() => setShowCloseAllModal(true)}
                    title="Close all open positions across Capital.com, Exness, and Dhan India and reset closed instruments to MANUAL"
                    className={`h-8 px-3 rounded-lg text-[11.5px] font-bold transition-colors border ${
                      filledPositions.allTotal === 0 || closingAll
                        ? 'bg-rose-50/60 dark:bg-rose-950/20 border-rose-200/70 dark:border-rose-500/20 text-rose-400 dark:text-rose-400/50 cursor-not-allowed'
                        : 'bg-rose-600 hover:bg-rose-700 border-rose-600 text-white shadow-xs cursor-pointer'
                    }`}
                  >
                    {closingAll ? 'Closing All…' : `Close All (${filledPositions.allTotal})`}
                  </button>
                )}
              </div>
            </div>

            {/* Broker & Account-Wise Segregation Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50/90 dark:bg-[#0c1118] border border-slate-200/80 dark:border-[#1f2937] px-3 py-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 pr-1">Broker:</span>
                {ALL_BROKERS.map(b => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => {
                      onChangeActiveBroker(b);
                      setAccountFilter('ALL');
                    }}
                    className={`h-7 px-2.5 rounded-lg text-[11.5px] font-semibold transition-colors cursor-pointer ${
                      effectiveBrokerScope === b
                        ? 'bg-slate-900 dark:bg-emerald-600 text-white'
                        : 'bg-white dark:bg-[#131a26] border border-slate-200 dark:border-[#243043] text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {getBrokerDisplayLabel(b)} ({allPositionRows.filter(r => r.brokerType === b).length})
                  </button>
                ))}
              </div>

              {accountFilterOptions.length > 1 && (
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Account:</span>
                  <select
                    value={accountFilter}
                    onChange={e => setAccountFilter(e.target.value)}
                    className="h-7 px-2.5 rounded-lg bg-white dark:bg-[#131a26] border border-slate-200 dark:border-[#243043] text-[11.5px] font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-emerald-500 cursor-pointer"
                  >
                    <option value="ALL">All Accounts ({accountFilterOptions.length})</option>
                    {accountFilterOptions.map(opt => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {groupedPositions.length > 0 ? (
              <div className="space-y-3">
                {groupedPositions.map(group => {
                  const gPos = group.totalPnl >= 0;
                  return (
                    <div
                      key={group.groupKey}
                      className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] overflow-hidden"
                    >
                      {/* Account-Wise Section Header */}
                      <div className="px-4 py-2.5 bg-slate-50/90 dark:bg-[#111824] border-b border-slate-200/70 dark:border-[#1c2432] flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`text-[10.5px] font-extrabold tracking-wide px-1.5 py-0.5 rounded ${
                              group.brokerType === 'DHAN'
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : group.brokerType === 'EXNESS'
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                            }`}
                          >
                            {group.brokerType === 'DHAN'
                              ? 'DHAN INDIA'
                              : group.brokerType === 'EXNESS'
                              ? 'EXNESS'
                              : 'CAPITAL.COM'}
                          </span>
                          <span className="text-[12.5px] font-bold text-slate-900 dark:text-white truncate">
                            {group.accountName}
                          </span>
                          {group.accountId && (
                            <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                              #{group.accountId}
                            </span>
                          )}
                          <span className="text-[11px] text-slate-400 dark:text-slate-500">
                            · {group.rows.length} open
                          </span>
                        </div>
                        <span
                          className={`text-[12.5px] font-bold tabular-nums whitespace-nowrap ${
                            gPos ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {gPos ? '+' : '-'}
                          {Math.abs(group.totalPnl).toFixed(2)} {getBrokerCurrencyCode(group.brokerType)}
                        </span>
                      </div>

                      <div className="divide-y divide-slate-100 dark:divide-[#1c2432]">
                        {group.rows.map(row => {
                          const pnlPos = row.pnl >= 0;
                          return (
                            <div
                              key={`${group.groupKey}-${row.id}`}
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
                                  {Math.abs(row.pnl).toFixed(2)} {getBrokerCurrencyCode(row.brokerType)}
                                </div>
                                <button
                                  type="button"
                                  disabled={closingId === row.id}
                                  onClick={() => handleCloseDeal(row.id, row.portfolioId)}
                                  className="h-9 px-3.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-950/70 border border-rose-200 dark:border-rose-500/35 text-rose-600 dark:text-rose-300 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  {closingId === row.id ? 'Closing…' : 'Close'}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                No open{' '}
                {effectiveBrokerScope === 'DHAN'
                  ? 'Dhan'
                  : effectiveBrokerScope === 'EXNESS'
                  ? 'Exness'
                  : effectiveBrokerScope === 'CAPITAL_COM'
                  ? 'Capital.com'
                  : activeBrokerName}{' '}
                positions right now.
              </div>
            )}
          </div>
          );
        })()}

        {/* ==================== ORDERS TAB ==================== */}
        {subTab === 'orders' && (() => {
          const allOrderRows = [
            ...workingOrders.internal
              .filter(o => matchesCategory(o.origin, o.executionCategory, false))
              .filter(o => !query || o.epic.toLowerCase().includes(query) || (o.accountName || '').toLowerCase().includes(query))
              .map(o => {
                const bType = resolvePortfolioBroker(o.brokerType);
                const pKey = o.portfolioId || `${bType}:${o.accountId || o.accountName || 'primary'}`;
                return {
                  id: o.id,
                  portfolioId: o.portfolioId,
                  accountId: o.accountId,
                  accountName: o.accountName || `${getBrokerDisplayLabel(bType)} Account`,
                  brokerType: bType,
                  groupKey: pKey,
                  displayName: symbols[o.epic] ? displayShortName(symbols[o.epic]).primary : getCleanTicker(null, o.epic),
                  direction: o.direction,
                  tag: o.executionCategory || o.origin || 'AUTO',
                  level: o.entryPrice,
                  size: o.size,
                  tp: o.tp,
                  openTime: o.openTime,
                  tick: symbols[o.epic]?.tick || 0.01,
                };
              }),
            ...workingOrders.external
              .filter(e => matchesCategory(e.origin, e.executionCategory, true))
              .filter(e => !query || e.brokerEpic.toLowerCase().includes(query))
              .map(e => {
                const bType = resolvePortfolioBroker(e.brokerType);
                const pKey = e.portfolioId || `${bType}:${e.accountId || e.accountName || 'primary'}`;
                return {
                  id: e.id,
                  portfolioId: e.portfolioId,
                  accountId: e.accountId,
                  accountName: e.accountName || `${getBrokerDisplayLabel(bType)} Account`,
                  brokerType: bType,
                  groupKey: pKey,
                  displayName: e.instrumentName || e.brokerEpic,
                  direction: e.direction,
                  tag: 'CHART / EXTERNAL',
                  level: e.entryPrice,
                  size: e.size,
                  tp: e.tp,
                  openTime: e.openTime,
                  tick: 0.01,
                };
              }),
          ];

          const orderRows = allOrderRows.filter(row => {
            if (row.brokerType !== effectiveBrokerScope) return false;
            if (accountFilter !== 'ALL' && row.portfolioId !== accountFilter && row.groupKey !== accountFilter) return false;
            return true;
          });

          const groupedOrders = Array.from(
            orderRows.reduce((map, row) => {
              const existing = map.get(row.groupKey);
              if (existing) {
                existing.rows.push(row);
              } else {
                map.set(row.groupKey, {
                  groupKey: row.groupKey,
                  brokerType: row.brokerType,
                  accountName: row.accountName,
                  accountId: row.accountId,
                  rows: [row],
                });
              }
              return map;
            }, new Map<string, {
              groupKey: string;
              brokerType: 'CAPITAL_COM' | 'EXNESS' | 'DHAN';
              accountName: string;
              accountId?: string;
              rows: typeof orderRows;
            }>()).values()
          );

          return (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[15px] font-bold text-slate-900 dark:text-white">
                Working LIMIT Orders ({orderRows.length})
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

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50/90 dark:bg-[#0c1118] border border-slate-200/80 dark:border-[#1f2937] px-3 py-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 pr-1">Broker:</span>
                {ALL_BROKERS.map(b => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => {
                      onChangeActiveBroker(b);
                      setAccountFilter('ALL');
                    }}
                    className={`h-7 px-2.5 rounded-lg text-[11.5px] font-semibold transition-colors cursor-pointer ${
                      effectiveBrokerScope === b
                        ? 'bg-slate-900 dark:bg-emerald-600 text-white'
                        : 'bg-white dark:bg-[#131a26] border border-slate-200 dark:border-[#243043] text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {getBrokerDisplayLabel(b)} ({allOrderRows.filter(r => r.brokerType === b).length})
                  </button>
                ))}
              </div>

              {accountFilterOptions.length > 1 && (
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Account:</span>
                  <select
                    value={accountFilter}
                    onChange={e => setAccountFilter(e.target.value)}
                    className="h-7 px-2.5 rounded-lg bg-white dark:bg-[#131a26] border border-slate-200 dark:border-[#243043] text-[11.5px] font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-emerald-500 cursor-pointer"
                  >
                    <option value="ALL">All Accounts ({accountFilterOptions.length})</option>
                    {accountFilterOptions.map(opt => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {groupedOrders.length > 0 ? (
              <div className="space-y-3">
                {groupedOrders.map(group => (
                  <div
                    key={group.groupKey}
                    className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] overflow-hidden"
                  >
                    <div className="px-4 py-2.5 bg-slate-50/90 dark:bg-[#111824] border-b border-slate-200/70 dark:border-[#1c2432] flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-[10.5px] font-extrabold tracking-wide px-1.5 py-0.5 rounded ${
                          group.brokerType === 'DHAN'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : group.brokerType === 'EXNESS'
                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            : 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                        }`}
                      >
                        {group.brokerType === 'DHAN'
                          ? 'DHAN INDIA'
                          : group.brokerType === 'EXNESS'
                          ? 'EXNESS'
                          : 'CAPITAL.COM'}
                      </span>
                      <span className="text-[12.5px] font-bold text-slate-900 dark:text-white truncate">
                        {group.accountName}
                      </span>
                      {group.accountId && (
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          #{group.accountId}
                        </span>
                      )}
                      <span className="text-[11px] text-slate-400 dark:text-slate-500">
                        · {group.rows.length} working
                      </span>
                    </div>

                    <div className="divide-y divide-slate-100 dark:divide-[#1c2432]">
                      {group.rows.map(row => (
                        <div
                          key={`${group.groupKey}-${row.id}`}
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
                            onClick={() => handleCloseDeal(row.id, row.portfolioId)}
                            className="h-9 px-3.5 rounded-xl bg-white hover:bg-slate-50 dark:bg-[#121824] dark:hover:bg-[#1a2233] border border-slate-200 dark:border-[#2a364b] text-slate-800 dark:text-slate-200 text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-50"
                          >
                            {closingId === row.id ? 'Cancelling…' : 'Cancel Order'}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                No working LIMIT orders right now.
              </div>
            )}
          </div>
          );
        })()}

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

        {/* ==================== READ-ONLY TIMESTAMP DIAGNOSTICS (AUDIT) TAB ==================== */}
        {subTab === 'audit' && (() => {
          const cronSweepUrl =
            typeof window !== 'undefined' ? `${window.location.origin}/api/cron/sweep` : '/api/cron/sweep';

          const totalTrackedInstruments = Object.keys(symbols).length;
          const brokerAllSymbols = Object.values(symbols).filter(
            s => getSymbolBroker(s) === effectiveBrokerScope
          );
          const brokerAutoCount = brokerAllSymbols.filter(s =>
            isAutoActiveForScope(s.config, effectiveBrokerScope)
          ).length;
          const brokerManualCount = Math.max(0, brokerAllSymbols.length - brokerAutoCount);

          const brokerPortfolios = portfolios.filter(
            p => resolvePortfolioBroker(p.brokerType) === effectiveBrokerScope
          );
          const connectedBrokerPortfolio =
            brokerPortfolios.find(p => p.connected && !p.manuallyDisconnected) || null;
          const primaryBrokerPortfolio = connectedBrokerPortfolio || brokerPortfolios[0] || null;
          const brokerEnvLabel = String(primaryBrokerPortfolio?.name || '')
            .toLowerCase()
            .includes('demo')
            ? 'Demo'
            : 'Live';
          const brokerCurrencyCode =
            primaryBrokerPortfolio?.currency || getBrokerCurrencyCode(effectiveBrokerScope);
          const brokerLabel = getBrokerDisplayLabel(effectiveBrokerScope);

          // Preferred natural display order for Capital.com default instruments; alphabetical for others
          const capitalOrder = ['XAUUSD', 'US100', 'USOIL', 'BTCUSD', 'ETHUSD'];
          const allAuditSymbols = brokerAllSymbols
            .filter(s => {
              const isAuto = isAutoActiveForScope(s.config, effectiveBrokerScope);
              if (auditScopeFilter === 'AUTO' && !isAuto) return false;
              if (auditScopeFilter === 'MANUAL' && isAuto) return false;
              if (!query) return true;
              const names = displayShortName(s);
              const clean = getCleanTicker(s).toLowerCase();
              return (
                s.epic.toLowerCase().includes(query) ||
                clean.includes(query) ||
                s.name.toLowerCase().includes(query) ||
                names.primary.toLowerCase().includes(query) ||
                names.secondary.toLowerCase().includes(query)
              );
            })
            .sort((a, b) => {
              if (effectiveBrokerScope === 'CAPITAL_COM') {
                const idxA = capitalOrder.indexOf(a.epic);
                const idxB = capitalOrder.indexOf(b.epic);
                if (idxA !== -1 && idxB !== -1) return idxA - idxB;
                if (idxA !== -1) return -1;
                if (idxB !== -1) return 1;
              }
              const autoA = isAutoActiveForScope(a.config, effectiveBrokerScope) ? 0 : 1;
              const autoB = isAutoActiveForScope(b.config, effectiveBrokerScope) ? 0 : 1;
              if (autoA !== autoB) return autoA - autoB;
              return a.epic.localeCompare(b.epic);
            });

          const handleCopyCronUrl = async () => {
            try {
              if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(cronSweepUrl);
                setCopiedCronUrl(true);
                setTimeout(() => setCopiedCronUrl(false), 2000);
              }
            } catch {
              // ignore clipboard permission issues
            }
          };

          const effectiveSweepDisplay = formatDubaiAuditDateTime(lastSweepAt || snapshotAt, '—');
          const effectiveSnapshotDisplay = formatDubaiAuditDateTime(
            snapshotAt || new Date().toISOString(),
            '—'
          );

          return (
            <div className="space-y-4">
              {/* Top Header Row */}
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <Activity className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <h2 className="text-[19px] font-bold tracking-tight text-slate-950 dark:text-white">
                      Timestamp Diagnostics
                    </h2>
                  </div>
                  <p className="text-[12px] text-slate-500 dark:text-slate-400">
                    UAE Dubai (GST) timeline audit across chart UX bricks, backend 15m closes, Supertrend, broker orders, and AUTO switches · Read-only
                  </p>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  {/* Broker Workspace Switcher (same format per broker) */}
                  <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-[#131924] border border-slate-200/80 dark:border-[#1f2937]">
                    {ALL_BROKERS.map(b => {
                      const active = effectiveBrokerScope === b;
                      const live = isBrokerLive(b);
                      return (
                        <button
                          key={b}
                          type="button"
                          onClick={() => {
                            onChangeActiveBroker(b);
                            setAccountFilter('ALL');
                          }}
                          className={`h-8 px-2.5 rounded-md text-[11.5px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                            active
                              ? 'bg-white dark:bg-[#1e293b] text-slate-950 dark:text-white shadow-2xs'
                              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              live ? 'bg-emerald-500' : 'bg-slate-400/70'
                            }`}
                          />
                          <span>{getBrokerDisplayLabel(b)}</span>
                          <span className="text-[10.5px] opacity-70 tabular-nums">
                            ({brokerScriptCounts[b]})
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={triggerRefresh}
                    className="h-9 px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200/80 dark:bg-[#131924] dark:hover:bg-[#1b2433] border border-slate-200/80 dark:border-[#1f2937] text-slate-700 dark:text-slate-200 text-[12px] font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                    <span>Refresh Audit</span>
                  </button>
                </div>
              </div>

              {/* 4 Summary Metric Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] px-4 py-3.5 space-y-1">
                  <div className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400">
                    Broker Feed
                  </div>
                  <div className="flex items-baseline gap-2">
                    {connectedBrokerPortfolio ? (
                      <>
                        <span className="font-mono text-[15px] font-bold tracking-tight text-emerald-600 dark:text-emerald-400">
                          LIVE
                        </span>
                        <span className="text-[14px] font-semibold text-emerald-600 dark:text-emerald-400">
                          {brokerEnvLabel}
                        </span>
                      </>
                    ) : (
                      <span className="font-mono text-[15px] font-bold tracking-tight text-amber-600 dark:text-amber-400">
                        OFFLINE
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {brokerCurrencyCode} · {brokerLabel}
                  </div>
                </div>

                <div className="rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] px-4 py-3.5 space-y-1">
                  <div className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400">
                    AUTO Active
                  </div>
                  <div className="font-mono text-[16px] font-bold tabular-nums text-slate-950 dark:text-white">
                    {brokerAutoCount} / {brokerAllSymbols.length}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    Bot tracks {totalTrackedInstruments} total
                  </div>
                </div>

                <div className="rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] px-4 py-3.5 space-y-1">
                  <div className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400">
                    Live Exposure
                  </div>
                  <div className="font-mono text-[15px] font-bold tabular-nums text-slate-950 dark:text-white">
                    {filledPositions.total} Pos · {workingOrders.total} Ord
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Untouched by diagnostic view
                  </div>
                </div>

                <div className="rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] px-4 py-3.5 space-y-1">
                  <div className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400">
                    Last 60s Sweep
                  </div>
                  <div className="font-mono text-[12.5px] font-bold tabular-nums text-slate-950 dark:text-white truncate">
                    {effectiveSweepDisplay}
                  </div>
                  <div className="font-mono text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
                    Snapshot: {effectiveSnapshotDisplay}
                  </div>
                </div>
              </div>

              {/* Filter Tabs + Timezone Indicator Row */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-[#131924] border border-slate-200/80 dark:border-[#1f2937]">
                  {(
                    [
                      { id: 'ALL' as const, label: `All (${brokerAllSymbols.length})` },
                      { id: 'AUTO' as const, label: `AUTO (${brokerAutoCount})` },
                      { id: 'MANUAL' as const, label: `MANUAL (${brokerManualCount})` },
                    ]
                  ).map(opt => {
                    const active = auditScopeFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setAuditScopeFilter(opt.id)}
                        className={`h-8 px-3.5 rounded-lg text-[12px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer tabular-nums ${
                          active
                            ? 'bg-white dark:bg-[#1e293b] text-slate-950 dark:text-white shadow-2xs'
                            : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                <div className="font-mono text-[11.5px] text-slate-500 dark:text-slate-400">
                  All timestamps in Asia/Dubai (GST)
                </div>
              </div>

              {/* 7-Column Read-Only Timestamp Diagnostics Table */}
              <div className="rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] overflow-hidden">
                {allAuditSymbols.length > 0 ? (
                  <div className="overflow-x-auto">
                    <table className="min-w-[1240px] w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-[#1f2937] bg-slate-50/80 dark:bg-[#121824] text-[11.5px] font-semibold text-slate-600 dark:text-slate-300">
                          <th className="py-3 px-4 whitespace-nowrap">Instrument Name</th>
                          <th className="py-3 px-4 whitespace-nowrap">UX Closing Time</th>
                          <th className="py-3 px-4 whitespace-nowrap">Backend Price Closing Time</th>
                          <th className="py-3 px-4 whitespace-nowrap">ST Closing Time (If Enabled)</th>
                          <th className="py-3 px-4 whitespace-nowrap">Order Sent to Broker Time</th>
                          <th className="py-3 px-4 whitespace-nowrap">User Switched to AUTO Time</th>
                          <th className="py-3 px-4 whitespace-nowrap">Guard Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-[#1c2432] text-[12px]">
                        {allAuditSymbols.map(sym => {
                          const symBroker = getSymbolBroker(sym);
                          const symBrokerLabel = getBrokerDisplayLabel(symBroker);
                          const names = displayShortName(sym);
                          const diag = sym.diagnostics;
                          const isAuto = isAutoActiveForScope(sym.config, symBroker);
                          const autoSwitchedAt = diag?.autoSwitchedAt || sym.config?.autoSwitchedAt || null;

                          const buyThresh = sym.config?.greenBuy ?? 2;
                          const sellThresh = sym.config?.redSell ?? 2;
                          const signalLabel =
                            sym.greenRun >= buyThresh ? 'BUY' : sym.redRun >= sellThresh ? 'SELL' : 'WAIT';
                          const isGreen = sym.trend === 1;
                          const runCount = isGreen ? sym.greenRun : sym.redRun;
                          const colorWord = isGreen ? 'Green' : 'Red';

                          const rawMarketStatus = String(sym.brokerSpecs?.marketStatus || '').toUpperCase();
                          const marketStatusLabel =
                            rawMarketStatus && rawMarketStatus !== 'UNKNOWN'
                              ? rawMarketStatus
                              : sym.dataSource === 'CAPITAL' || sym.dataSource === 'EXNESS' || sym.dataSource === 'DHAN'
                              ? 'TRADEABLE'
                              : 'CLOSED';
                          const isMarketClosed =
                            marketStatusLabel === 'CLOSED' ||
                            marketStatusLabel === 'SUSPENDED' ||
                            marketStatusLabel === 'OFFLINE' ||
                            marketStatusLabel === 'EDITS_ONLY';

                          // UX brick close timestamp (prefer Unix seconds so full DD Mon YYYY, hh:mm:ss am/pm GST renders)
                          const confirmedBricks = Array.isArray(sym.bricksHistory)
                            ? sym.bricksHistory.filter(b => b.confirmed !== false)
                            : [];
                          const latestConfirmedBrick =
                            confirmedBricks.length > 0 ? confirmedBricks[confirmedBricks.length - 1] : null;
                          const uxBrickTs =
                            diag?.lastConfirmedBrickCloseTs ?? latestConfirmedBrick?.timestamp ?? null;
                          const uxBrickCloseDisplay = uxBrickTs
                            ? formatDubaiAuditDateTime(uxBrickTs)
                            : diag?.lastConfirmedBrickTime || sym.lastConfirmedBrickTime || '—';
                          const uxBrickPrice = fmtPrice(
                            diag?.lastConfirmedBrickClose || sym.lastClose || 0,
                            sym.tick
                          );
                          const firstQualTs = diag?.firstQualifiedSignalTs ?? null;
                          const firstQualDisplay = firstQualTs
                            ? formatDubaiAuditDateTime(firstQualTs)
                            : diag?.firstQualifiedSignalTime || null;

                          // Backend price closing time
                          const backendBrickTs = uxBrickTs ?? diag?.decidingBrickCloseTs ?? null;
                          const backendBrickDisplay = backendBrickTs
                            ? formatDubaiAuditDateTime(backendBrickTs)
                            : diag?.decidingBrickCloseTime || '—';
                          const backendSourceLabel =
                            sym.dataSource === 'YAHOO'
                              ? 'Yahoo fallback candle'
                              : `${symBrokerLabel} brick candle`;
                          const latest15mTs =
                            diag?.latestConfirmedCandleCloseTs ?? sym.lastConfirmedCandleCloseTs ?? null;
                          const latest15mDisplay = latest15mTs
                            ? formatDubaiAuditDateTime(latest15mTs)
                            : diag?.latestConfirmedCandleCloseTime || sym.lastConfirmedCandleCloseTime || null;

                          // Supertrend & Hilega-Milega gate column
                          const stEnabled = Boolean(sym.config?.useSupertrend);
                          const hmEnabled = Boolean(sym.config?.useHilegaMilega);
                          const stEvalTs =
                            diag?.supertrendEvalCloseTs ?? firstQualTs ?? uxBrickTs ?? null;
                          const stEvalDisplay = stEvalTs
                            ? formatDubaiAuditDateTime(stEvalTs)
                            : diag?.supertrendEvalCloseTime || '—';
                          const stDirLabel =
                            diag?.supertrendDirection === 1
                              ? 'BULLISH'
                              : diag?.supertrendDirection === -1
                              ? 'BEARISH'
                              : isGreen
                              ? 'BULLISH'
                              : 'BEARISH';
                          const stValDisplay =
                            diag?.supertrendValue != null && Number.isFinite(diag.supertrendValue)
                              ? fmtPrice(diag.supertrendValue, sym.tick)
                              : '—';
                          const hmDirLabel =
                            diag?.hilegaMilegaDirection === 1
                              ? 'BULLISH'
                              : diag?.hilegaMilegaDirection === -1
                              ? 'BEARISH'
                              : 'NEUTRAL';

                          // Broker positions & working orders strictly for this instrument & broker
                          const matchingInternal = positions.filter(
                            p => p.epic === sym.epic && resolvePortfolioBroker(p.brokerType) === symBroker
                          );
                          const matchingExternal = manualExternalPositions.filter(
                            e =>
                              resolvePortfolioBroker(e.brokerType) === symBroker &&
                              (e.brokerEpic === sym.epic || (sym.brokerEpic && e.brokerEpic === sym.brokerEpic))
                          );
                          const openInternal = matchingInternal.filter(
                            p =>
                              p.orderStatus === 'FILLED' ||
                              (p.orderStatus !== 'WORKING' &&
                                (p.lotType === 'EDGE_STOP' || p.lotType === 'MANUAL_POSITION'))
                          );
                          const workInternal = matchingInternal.filter(
                            p =>
                              p.orderStatus === 'WORKING' ||
                              (p.orderStatus !== 'FILLED' &&
                                (p.lotType === 'PULLBACK_50' || p.lotType === 'MANUAL_LIMIT'))
                          );
                          const openExternal = matchingExternal.filter(e => e.orderStatus === 'FILLED');
                          const workExternal = matchingExternal.filter(e => e.orderStatus === 'WORKING');

                          const totalOpen = openInternal.length + openExternal.length;
                          const totalWorking = workInternal.length + workExternal.length;

                          // Extract trigger brick full GST timestamp from wave setupBrickIndex or diag
                          const extractTriggerBrickDisplay = (): string | null => {
                            const setupIdx = sym.waveState?.setupBrickIndex;
                            if (typeof setupIdx === 'number' && setupIdx > 0) {
                              const setupBrick = confirmedBricks.find(b => b.index === setupIdx);
                              if (setupBrick?.timestamp) {
                                return formatDubaiAuditDateTime(setupBrick.timestamp);
                              }
                            }
                            if (diag?.lastOrderTriggerBrickTime) {
                              const parsed = formatDubaiAuditDateTime(diag.lastOrderTriggerBrickTime, '');
                              return parsed || diag.lastOrderTriggerBrickTime;
                            }
                            return null;
                          };
                          const triggerBrickDisplay = extractTriggerBrickDisplay();

                          // Order Sent to Broker column content (matches screenshot + pasted table)
                          let orderTimeDisplay = '—';
                          let orderSummaryLine = 'No order sent yet';
                          let orderSubLine: string | null = null;

                          if (workInternal.length > 0 || workExternal.length > 0) {
                            const ord = workInternal[0] || workExternal[0];
                            orderTimeDisplay = formatDubaiAuditDateTime(
                              diag?.lastOrderSentAt || ord.openTime,
                              '—'
                            );
                            const originPrefix =
                              'origin' in ord && ord.origin ? ord.origin : isAuto ? 'AUTO' : 'MANUAL';
                            const legPart =
                              'leg' in ord && ord.leg && ord.leg !== 'MANUAL' ? ` ${ord.leg}` : '';
                            orderSummaryLine = `${originPrefix} ${ord.direction}${legPart} LIMIT (WORKING)`;
                            if (triggerBrickDisplay) {
                              orderSubLine = `From brick: ${triggerBrickDisplay}`;
                            }
                          } else if (openInternal.length > 0 || openExternal.length > 0) {
                            const pos = openInternal[0] || openExternal[0];
                            orderTimeDisplay = formatDubaiAuditDateTime(
                              pos.openTime || diag?.lastOrderSentAt,
                              '—'
                            );
                            const cleanSize = Number.isFinite(pos.size)
                              ? Number(pos.size.toFixed(4)).toString()
                              : String(pos.size);
                            const cleanEntry = fmtPrice(pos.entryPrice, sym.tick).replace(/\.00$/, '');
                            orderSummaryLine = `LIVE POS ${pos.direction} ${cleanSize} @ ${cleanEntry}`;
                          } else if (diag?.lastOrderSentAt) {
                            orderTimeDisplay = formatDubaiAuditDateTime(diag.lastOrderSentAt, '—');
                            orderSummaryLine = diag.lastBrokerOrderResult || 'Last order sent';
                            if (triggerBrickDisplay) {
                              orderSubLine = `From brick: ${triggerBrickDisplay}`;
                            }
                          }

                          // Guard Status column (concise bold title + plain-English detail)
                          let guardTitle = 'Ready (AUTO)';
                          let guardTone = 'text-emerald-600 dark:text-emerald-400';
                          let guardDetail =
                            diag?.blockingCondition || 'All strategy & broker guards passed.';

                          if (isMarketClosed) {
                            guardTitle = 'Market Closed';
                            guardTone = 'text-amber-600 dark:text-amber-400';
                            guardDetail =
                              'Broker market session is currently closed for this instrument.';
                          } else if (totalOpen > 0) {
                            guardTitle = `Open Position (${totalOpen})`;
                            guardTone = 'text-emerald-600 dark:text-emerald-400';
                            guardDetail = `Live position active on ${symBrokerLabel} · New AUTO entries blocked until closed.`;
                          } else if (totalWorking > 0) {
                            guardTitle = `Working Order (${totalWorking})`;
                            guardTone = 'text-sky-600 dark:text-sky-400';
                            guardDetail = `Pending working order active on ${symBrokerLabel} · New AUTO entries blocked.`;
                          } else if (!isAuto) {
                            guardTitle = 'MANUAL Mode';
                            guardTone = 'text-slate-600 dark:text-slate-300';
                            guardDetail = 'Automatic execution disabled for this instrument.';
                          } else if (!connectedBrokerPortfolio) {
                            guardTitle = 'Broker Offline';
                            guardTone = 'text-rose-600 dark:text-rose-400';
                            guardDetail = `${symBrokerLabel} session is currently disconnected.`;
                          } else if (
                            diag?.blockingCondition?.includes('HILEGA_MILEGA') ||
                            (hmEnabled && diag && diag.hilegaMilegaGatePassed === false)
                          ) {
                            guardTitle = 'Hilega-Milega Gate';
                            guardTone = 'text-amber-600 dark:text-amber-400';
                            guardDetail = diag?.blockingCondition || 'Blocked by Hilega-Milega filter.';
                          } else if (
                            diag?.blockingCondition?.includes('SUPERTREND') ||
                            (stEnabled && diag && diag.supertrendGatePassed === false)
                          ) {
                            guardTitle = 'Supertrend Gate';
                            guardTone = 'text-amber-600 dark:text-amber-400';
                            guardDetail = diag?.blockingCondition || 'Blocked by Supertrend filter.';
                          } else if (
                            diag?.blockingCondition?.includes('Mode-switch anchor') ||
                            diag?.blockingCondition?.includes('first_crossover')
                          ) {
                            guardTitle = 'Awaiting Next Signal';
                            guardTone = 'text-amber-600 dark:text-amber-400';
                            guardDetail = diag.blockingCondition;
                          } else if (diag?.blockingCondition?.includes('already consumed')) {
                            guardTitle = 'Signal Consumed';
                            guardTone = 'text-slate-600 dark:text-slate-300';
                            guardDetail = diag.blockingCondition;
                          } else if (diag?.blockingCondition?.includes('Waiting for Brick')) {
                            guardTitle = 'Waiting Bricks';
                            guardTone = 'text-slate-600 dark:text-slate-300';
                            guardDetail = diag.blockingCondition;
                          } else if (
                            diag?.blockingCondition &&
                            diag.blockingCondition !== 'Ready for autonomous execution'
                          ) {
                            guardTitle = 'Guard Active';
                            guardTone = 'text-amber-600 dark:text-amber-400';
                            guardDetail = diag.blockingCondition;
                          }

                          return (
                            <tr
                              key={sym.epic}
                              className="align-top hover:bg-slate-50/70 dark:hover:bg-[#121824] transition-colors"
                            >
                              {/* 1. Instrument Name */}
                              <td className="py-3.5 px-4 space-y-0.5 min-w-[165px]">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-bold text-[13px] text-slate-950 dark:text-white tracking-tight">
                                    {names.primary}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => onSelectInstrumentForChart(sym.epic)}
                                    title={`Open ${names.primary} chart`}
                                    aria-label={`Open ${names.primary} chart`}
                                    className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
                                  >
                                    <ExternalLink className="w-3 h-3" />
                                  </button>
                                  <span
                                    className={`text-[10.5px] font-bold tracking-wide ${
                                      isAuto
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : 'text-slate-500 dark:text-slate-400'
                                    }`}
                                  >
                                    {isAuto ? 'AUTO' : 'MANUAL'}
                                  </span>
                                </div>
                                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                  {names.secondary} · {marketStatusLabel}
                                </div>
                                <div
                                  className={`text-[11px] font-semibold ${
                                    signalLabel === 'BUY'
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : signalLabel === 'SELL'
                                      ? 'text-orange-600 dark:text-orange-400'
                                      : 'text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  {runCount} {colorWord} · Signal: {signalLabel}
                                </div>
                              </td>

                              {/* 2. UX Closing Time */}
                              <td className="py-3.5 px-4 space-y-0.5 font-mono tabular-nums min-w-[205px]">
                                <div className="text-[12px] font-semibold text-slate-950 dark:text-slate-100 whitespace-nowrap">
                                  {uxBrickCloseDisplay}
                                </div>
                                <div className="text-[11px] text-slate-600 dark:text-slate-300">
                                  {colorWord} @ {uxBrickPrice}
                                </div>
                                {firstQualDisplay && (
                                  <div className="text-[10.5px] text-slate-400 dark:text-slate-500 whitespace-nowrap">
                                    1st Qual: {firstQualDisplay}
                                  </div>
                                )}
                              </td>

                              {/* 3. Backend Price Closing Time */}
                              <td className="py-3.5 px-4 space-y-0.5 font-mono tabular-nums min-w-[205px]">
                                <div className="text-[12px] font-semibold text-slate-950 dark:text-slate-100 whitespace-nowrap">
                                  {backendBrickDisplay}
                                </div>
                                <div className="text-[11px] text-slate-600 dark:text-slate-300">
                                  {backendSourceLabel}
                                </div>
                                {latest15mDisplay && (
                                  <div className="text-[10.5px] text-slate-400 dark:text-slate-500 whitespace-nowrap">
                                    Latest 15m: {latest15mDisplay}
                                  </div>
                                )}
                              </td>

                              {/* 4. ST / HM Gate Column */}
                              <td className="py-3.5 px-4 space-y-0.5 font-mono tabular-nums min-w-[195px]">
                                {stEnabled ? (
                                  <>
                                    <div className="text-[12px] font-semibold text-slate-950 dark:text-slate-100 whitespace-nowrap">
                                      {stEvalDisplay}
                                    </div>
                                    <div className="text-[11px] text-slate-600 dark:text-slate-300">
                                      ST: {stDirLabel} · {stValDisplay}
                                    </div>
                                  </>
                                ) : (
                                  <div className="text-[11px] text-slate-400 dark:text-slate-500">
                                    ST({sym.config?.stAtrLen ?? 1}, {sym.config?.stFactor ?? 2.1}): OFF
                                  </div>
                                )}
                                {hmEnabled ? (
                                  <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                                    HM: {hmDirLabel}
                                    {diag?.hilegaMilegaRsi != null && diag?.hilegaMilegaWma != null
                                      ? ` (${diag.hilegaMilegaRsi}/${diag.hilegaMilegaWma})`
                                      : ''}
                                  </div>
                                ) : (
                                  <div className="text-[11px] text-slate-400 dark:text-slate-500">
                                    HM({sym.config?.hmRsiLen ?? 9}, {sym.config?.hmWmaLen ?? 21}, {sym.config?.hmEmaLen ?? 3}): OFF
                                  </div>
                                )}
                              </td>

                              {/* 5. Order Sent to Broker Time */}
                              <td className="py-3.5 px-4 space-y-0.5 font-mono tabular-nums min-w-[215px]">
                                <div className="text-[12px] font-semibold text-slate-950 dark:text-slate-100 whitespace-nowrap">
                                  {orderTimeDisplay}
                                </div>
                                <div className="text-[11px] text-slate-600 dark:text-slate-300">
                                  {orderSummaryLine}
                                </div>
                                {orderSubLine && (
                                  <div className="text-[10.5px] text-slate-400 dark:text-slate-500 whitespace-nowrap">
                                    {orderSubLine}
                                  </div>
                                )}
                              </td>

                              {/* 6. User Switched to AUTO Time */}
                              <td className="py-3.5 px-4 space-y-0.5 font-mono tabular-nums min-w-[195px]">
                                <div className="text-[12px] font-semibold text-slate-950 dark:text-slate-100 whitespace-nowrap">
                                  {autoSwitchedAt ? formatDubaiAuditDateTime(autoSwitchedAt) : '—'}
                                </div>
                                <div
                                  className={`text-[11px] ${
                                    isAuto
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-slate-500 dark:text-slate-400'
                                  }`}
                                >
                                  {isAuto ? 'Currently AUTO' : 'Currently MANUAL'}
                                </div>
                              </td>

                              {/* 7. Guard Status */}
                              <td className="py-3.5 px-4 space-y-0.5 min-w-[220px] max-w-[260px]">
                                <div className={`text-[12px] font-semibold ${guardTone}`}>
                                  {guardTitle}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                                  {guardDetail}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    No {brokerLabel} instruments match the selected audit filter.
                  </div>
                )}
              </div>

              {/* Bottom Footer Card: 24×7 Boundary Sweep Endpoint (15m Close Sync) */}
              <div className="rounded-xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="text-[13px] font-bold text-slate-950 dark:text-white">
                    24×7 Boundary Sweep Endpoint (15m Close Sync)
                  </div>
                  <div className="text-[11.5px] text-slate-500 dark:text-slate-400">
                    Point Cloud Scheduler or cron-job.org every 1 minute to keep Cloud Run awake across :00 / :15 / :30 / :45 candle closes.
                  </div>
                  <div className="font-mono text-[12px] font-medium text-slate-800 dark:text-slate-200 break-all select-all pt-0.5">
                    {cronSweepUrl}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopyCronUrl}
                  className="h-9 px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200/80 dark:bg-[#162032] dark:hover:bg-[#1d2a40] border border-slate-200/80 dark:border-[#243043] text-slate-700 dark:text-slate-200 text-[12px] font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors cursor-pointer self-start sm:self-center"
                >
                  {copiedCronUrl ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedCronUrl ? 'Copied' : 'Copy URL'}</span>
                </button>
              </div>
            </div>
          );
        })()}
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
      {hmModalEpic && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-xs rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#1f2937] p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Hilega-Milega Settings ({hmModalEpic})
              </h3>
              <button
                type="button"
                onClick={() => setHmModalEpic(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  RSI Len
                </label>
                <input
                  type="number"
                  min={2}
                  max={50}
                  value={hmRsiDraft}
                  onChange={e => setHmRsiDraft(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-sm font-bold tabular-nums text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  WMA Len
                </label>
                <input
                  type="number"
                  min={2}
                  max={100}
                  value={hmWmaDraft}
                  onChange={e => setHmWmaDraft(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-sm font-bold tabular-nums text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  EMA Len
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={hmEmaDraft}
                  onChange={e => setHmEmaDraft(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-sm font-bold tabular-nums text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setHmModalEpic(null)}
                className="h-9 px-3.5 rounded-xl bg-slate-100 dark:bg-[#141b26] text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={saveHmSettings}
                className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
      {atrModalEpic && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-xs rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#1f2937] p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Renko ATR Settings ({atrModalEpic})
              </h3>
              <button
                type="button"
                onClick={() => setAtrModalEpic(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  ATR Length (23h)
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  step={1}
                  value={atrLenDraft}
                  onChange={e => setAtrLenDraft(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-sm font-bold tabular-nums text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  ATR Divisor
                </label>
                <input
                  type="number"
                  min={0.5}
                  max={50}
                  step={0.5}
                  value={atrDivDraft}
                  onChange={e => setAtrDivDraft(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-sm font-bold tabular-nums text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              Default is <span className="font-semibold text-slate-700 dark:text-slate-200">ATR 5 (23h) ÷ 5</span>. Changing this updates live Renko brick size for <span className="font-semibold text-slate-700 dark:text-slate-200">{atrModalEpic}</span> (open trades keep their frozen TP/SL).
            </p>
            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={resetAtrSettingsToStd}
                className="h-9 px-3 rounded-xl border border-slate-200 dark:border-[#243043] text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#141b26] cursor-pointer"
              >
                Reset 5÷5
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAtrModalEpic(null)}
                  className="h-9 px-3.5 rounded-xl bg-slate-100 dark:bg-[#141b26] text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={saveAtrSettings}
                  className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  Save
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Close All Positions Across All Brokers Confirmation Modal */}
      {showCloseAllModal && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#1f2937] p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-100 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-500/35 flex items-center justify-center text-rose-600 dark:text-rose-400 shrink-0">
                  <AlertTriangle className="w-4.5 h-4.5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-950 dark:text-white">
                    Close All Open Positions ({filledPositions.allTotal})
                  </h3>
                  <p className="text-[11.5px] text-slate-500 dark:text-slate-400">
                    All connected brokers · Market close
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={closingAll}
                onClick={() => setShowCloseAllModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {ALL_BROKERS.map(b => (
                <div
                  key={b}
                  className="rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200/80 dark:border-[#1f2937] px-3 py-2 text-center"
                >
                  <div className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                    {getBrokerDisplayLabel(b)}
                  </div>
                  <div className="text-sm font-bold tabular-nums text-slate-950 dark:text-white mt-0.5">
                    {filledPositionsByBroker[b]}
                  </div>
                </div>
              ))}
            </div>

            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              This will immediately close every open position across{' '}
              <span className="font-semibold text-slate-900 dark:text-white">
                Capital.com, Exness, and Dhan India
              </span>{' '}
              at current market prices. Every closed instrument will automatically reset to{' '}
              <span className="font-semibold text-slate-900 dark:text-white">MANUAL</span> mode so
              you can decide when to switch back to AUTO.
            </p>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={closingAll}
                onClick={() => setShowCloseAllModal(false)}
                className="h-9 px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200/80 dark:bg-[#141b26] dark:hover:bg-[#1c2536] text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={closingAll || filledPositions.allTotal === 0}
                onClick={handleConfirmCloseAll}
                className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                {closingAll ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Closing All…</span>
                  </>
                ) : (
                  <span>Confirm Close All ({filledPositions.allTotal})</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Remove Instrument Confirmation Modal */}
      {removeTargetSym && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#1f2937] p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-100 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-500/35 flex items-center justify-center text-rose-600 dark:text-rose-400 shrink-0">
                  <Trash2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-950 dark:text-white">
                    Remove {getCleanTicker(removeTargetSym)}?
                  </h3>
                  <p className="text-[11.5px] text-slate-500 dark:text-slate-400">
                    {getBrokerDisplayLabel(getSymbolBroker(removeTargetSym))} Watchlist &amp; Chart
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={Boolean(removingEpic)}
                onClick={() => setRemoveTargetSym(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              This removes <span className="font-semibold text-slate-900 dark:text-white">{getCleanTicker(removeTargetSym)}</span> from your Watchlist and Chart. Removal is safely blocked if the instrument is in AUTO mode or has any open position or working order—no positions or credentials will be touched.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={Boolean(removingEpic)}
                onClick={() => setRemoveTargetSym(null)}
                className="h-9 px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200/80 dark:bg-[#141b26] dark:hover:bg-[#1c2536] text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(removingEpic)}
                onClick={handleConfirmRemoveInstrument}
                className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {removingEpic ? 'Removing…' : 'Remove'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
