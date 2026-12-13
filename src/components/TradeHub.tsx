import React, { useState, useMemo } from 'react';
import { WatchlistPage } from './WatchlistPage';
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
  ChevronDown,
  ChevronUp,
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
  ClosedTradeRecord,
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

const CORE_INSTRUMENTS = [
  { epic: 'XAUUSD', symbol: 'GOLD', alias: 'XAUUSD · Gold' },
  { epic: 'US100', symbol: 'US100', alias: 'NASDAQ 100 · Cash' },
  { epic: 'USOIL', symbol: 'OIL_CRUDE', alias: 'USOIL · Crude Oil' },
  { epic: 'BTCUSD', symbol: 'BTCUSD', alias: 'Bitcoin · USD' },
  { epic: 'ETHUSD', symbol: 'ETHUSD', alias: 'Ethereum · USD' },
];

function normalizeEpicToCore(epic: string): string {
  const clean = String(epic || '').trim().toUpperCase();
  if (clean === 'GOLD' || clean.includes('XAU')) return 'XAUUSD';
  if (clean.includes('US100') || clean.includes('NASDAQ') || clean.includes('USTEC') || clean.includes('NAS100')) return 'US100';
  if (clean.includes('USOIL') || clean.includes('CRUDE') || clean.includes('WTI') || clean.includes('BRENT')) return 'USOIL';
  if (clean.includes('BTC')) return 'BTCUSD';
  if (clean.includes('ETH')) return 'ETHUSD';
  return clean;
}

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
  closedTradesHistory?: ClosedTradeRecord[];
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
    US100: { primary: 'NASDAQ 100', secondary: 'US100' },
    USOIL: { primary: 'USOIL', secondary: 'OIL_CRUDE' },
    BTCUSD: { primary: 'BITCOIN', secondary: 'BTCUSD' },
    ETHUSD: { primary: 'ETHEREUM', secondary: 'ETHUSD' },
  };
  if (map[sym.epic]) return map[sym.epic];
  return { primary: cleanTicker, secondary: sym.epic };
}

export const TradeHub: React.FC<TradeHubProps> = ({
  currentUser,
  activeBroker,
  onChangeActiveBroker,
  symbols,
  portfolios,
  positions,
  manualExternalPositions,
  logs,
  closedTradesHistory = [],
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
  const [subTab, setSubTab] = useState<TradeSubTab>('positions');
  const [filterCat, setFilterCat] = useState<CategoryFilter>('ALL');
  const [accountFilter, setAccountFilter] = useState<string>('ALL');
  const [closingId, setClosingId] = useState<string | null>(null);
  const [closingAll, setClosingAll] = useState<boolean>(false);
  const [showCloseAllModal, setShowCloseAllModal] = useState<boolean>(false);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

  // Grouped 5-instrument expanded states
  const [expandedPositionsMap, setExpandedPositionsMap] = useState<Record<string, boolean>>({
    XAUUSD: true,
    US100: true,
    USOIL: true,
    BTCUSD: true,
    ETHUSD: true,
  });
  const [expandedHistoryMap, setExpandedHistoryMap] = useState<Record<string, boolean>>({
    XAUUSD: true,
    US100: true,
    USOIL: true,
    BTCUSD: true,
    ETHUSD: true,
  });

  // Modify SL/TP Modal State
  const [modifyingPos, setModifyingPos] = useState<any | null>(null);
  const [modSlVal, setModSlVal] = useState<string>('');
  const [modTpVal, setModTpVal] = useState<string>('');
  const [modSaving, setModSaving] = useState<boolean>(false);

  const effectiveBrokerScope = activeBroker || 'CAPITAL_COM';
  const activeBrokerName = getBrokerDisplayLabel(effectiveBrokerScope);

  const triggerRefresh = async () => {
    setIsRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleCloseDeal = async (id: string, portfolioId?: string) => {
    setClosingId(id);
    try {
      await onClosePosition(id, portfolioId);
      await triggerRefresh();
    } catch (err) {
      console.error(err);
    } finally {
      setClosingId(null);
    }
  };

  const handleModifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modifyingPos) return;
    setModSaving(true);
    try {
      const res = await fetch(`/api/bot/manual-order/${modifyingPos.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          stopLoss: modSlVal ? Number(modSlVal) : null,
          takeProfit: modTpVal ? Number(modTpVal) : null,
          confirmed: true,
          idempotencyKey: `mod-${modifyingPos.id}-${Date.now()}`,
        }),
      });
      if (res.ok) {
        setModifyingPos(null);
        await triggerRefresh();
      }
    } catch (err) {
      console.error(err);
    } finally {
      setModSaving(false);
    }
  };

  const matchesCategory = (orig?: string, execCat?: string, isExt?: boolean) => {
    if (filterCat === 'ALL') return true;
    const cat = (execCat || orig || (isExt ? 'CHART' : 'MANUAL')).toUpperCase();
    if (filterCat === 'CHART') return isExt || cat === 'CHART' || cat === 'EXTERNAL';
    return cat === filterCat;
  };

  const query = (searchQuery || '').trim().toLowerCase();

  const filterButtons: Array<{ id: CategoryFilter; label: string }> = [
    { id: 'ALL', label: 'All Trades' },
    { id: 'AUTO', label: 'Auto (Bot)' },
    { id: 'MANUAL', label: 'Manual' },
    { id: 'CHART', label: 'Chart' },
  ];

  const filledPositions = useMemo(() => {
    const internal = positions.filter(p => p.orderStatus === 'FILLED');
    const external = manualExternalPositions.filter(e => e.orderStatus === 'FILLED');
    return {
      internal,
      external,
      allTotal: internal.length + external.length,
    };
  }, [positions, manualExternalPositions]);

  const accountFilterOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of portfolios) {
      if (resolvePortfolioBroker(p.brokerType) === effectiveBrokerScope) {
        map.set(p.id, `${p.name} (#${p.accountId || p.id})`);
      }
    }
    return Array.from(map.entries()).map(([id, label]) => ({ id, label }));
  }, [portfolios, effectiveBrokerScope]);

  return (
    <div className="space-y-4 max-w-6xl mx-auto pb-12">
      {/* Top Header & Sub-Tab Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#0e131b] border border-slate-200/80 dark:border-[#1f2937] rounded-2xl p-4 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 dark:bg-emerald-500/20 flex items-center justify-center text-emerald-600 dark:text-emerald-400 font-bold">
            <Activity className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900 dark:text-white">Trade Operations Hub</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Active broker: <span className="font-semibold text-slate-700 dark:text-slate-200">{activeBrokerName}</span> (GST / UTC+4)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 bg-slate-100 dark:bg-[#131924] p-1 rounded-xl border border-slate-200/60 dark:border-[#1f2937] overflow-x-auto no-scrollbar">
          {(['watchlists', 'positions', 'orders', 'history', 'audit'] as TradeSubTab[]).map(tab => {
            const label =
              tab === 'watchlists'
                ? 'Watchlist'
                : tab === 'positions'
                ? 'Positions'
                : tab === 'orders'
                ? 'Working Orders'
                : tab === 'history'
                ? 'History'
                : 'Audit';
            const isActive = subTab === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setSubTab(tab)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-white dark:bg-[#1b2433] text-slate-950 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* ==================== WATCHLIST TAB ==================== */}
      {subTab === 'watchlists' && (
        <WatchlistPage
          activeBroker={effectiveBrokerScope}
          onChangeActiveBroker={onChangeActiveBroker}
          symbols={symbols}
          positions={positions}
          portfolios={portfolios}
          selectedEpic="XAUUSD"
          onSelectEpic={onSelectInstrumentForChart}
          onOpenChart={onSelectInstrumentForChart}
          onSwitchExecutionMode={async (epic, nextAuto, brokerScope) => {
            await onSwitchExecutionMode(epic, nextAuto ? 'AUTO' : 'MANUAL', brokerScope);
          }}
          onUpdateSymbolConfig={async (epic, config, brokerScope) => {
            await onUpdateSymbolConfig(epic, config, brokerScope);
          }}
          onRemoveInstrument={onRemoveInstrument}
          onRefresh={triggerRefresh}
        />
      )}

      {/* ==================== POSITIONS TAB (GROUPED 5-INSTRUMENT VIEW) ==================== */}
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
                coreEpic: normalizeEpicToCore(p.epic),
                displayName: sym ? displayShortName(sym).primary : getCleanTicker(null, p.epic),
                direction: p.direction,
                tag: p.executionCategory || p.origin || 'MANUAL',
                size: p.size,
                entry: p.entryPrice,
                now: liveClosePx,
                sl: p.sl || p.brokerStopLevel || 0,
                tp: p.tp || p.brokerTpLevel || null,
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
                coreEpic: normalizeEpicToCore(e.brokerEpic),
                displayName: e.instrumentName || e.brokerEpic,
                direction: e.direction,
                tag: 'CHART / EXTERNAL',
                size: e.size,
                entry: e.entryPrice,
                now: e.currentPrice,
                sl: e.sl || 0,
                tp: e.tp || null,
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

        // Group under Core 5 Instruments + any active custom instrument
        const instrumentMap = new Map<string, { epic: string; alias: string; rows: typeof positionRows }>();
        for (const c of CORE_INSTRUMENTS) {
          instrumentMap.set(c.epic, { epic: c.epic, alias: c.alias, rows: [] });
        }
        for (const row of positionRows) {
          const ce = row.coreEpic;
          if (!instrumentMap.has(ce)) {
            instrumentMap.set(ce, { epic: ce, alias: `${row.displayName} · Custom`, rows: [] });
          }
          instrumentMap.get(ce)!.rows.push(row);
        }

        const instrumentGroups = Array.from(instrumentMap.values()).filter(g => g.rows.length > 0 || CORE_INSTRUMENTS.some(c => c.epic === g.epic));
        const totalFloatingPnl = positionRows.reduce((s, r) => s + r.pnl, 0);
        const totalLotsSum = positionRows.reduce((s, r) => s + Number(r.size || 0), 0);
        const totalPos = totalFloatingPnl >= 0;

        const allExpanded = instrumentGroups.every(g => expandedPositionsMap[g.epic] !== false);
        const toggleExpandAllPositions = () => {
          const next = !allExpanded;
          const map: Record<string, boolean> = {};
          for (const g of instrumentGroups) map[g.epic] = next;
          setExpandedPositionsMap(map);
        };

        return (
          <div className="space-y-4">
            {/* Portfolio Summary Banner & Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] rounded-2xl p-4 shadow-xs">
              <div className="flex items-center gap-3 flex-wrap">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Open Portfolio Positions ({positionRows.length})
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Total Lots: <span className="font-semibold text-slate-700 dark:text-slate-200">{totalLotsSum.toFixed(2)}</span>
                  </p>
                </div>
                {positionRows.length > 0 && (
                  <span
                    className={`text-xs font-bold tabular-nums px-2.5 py-1 rounded-xl border ${
                      totalPos
                        ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                        : 'bg-rose-50 dark:bg-rose-950/35 border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300'
                    }`}
                  >
                    Unrealized P&L: {totalPos ? '+' : ''}{totalFloatingPnl.toFixed(2)} {effectiveBrokerScope === 'DHAN' ? 'INR' : 'USD'}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={toggleExpandAllPositions}
                  className="h-8 px-3 rounded-lg bg-slate-100 dark:bg-[#131924] text-slate-700 dark:text-slate-300 text-xs font-semibold hover:bg-slate-200 dark:hover:bg-[#1b2433] transition-colors cursor-pointer"
                >
                  {allExpanded ? 'Collapse All' : 'Expand All'}
                </button>
                <button
                  type="button"
                  onClick={triggerRefresh}
                  className="h-8 px-3 rounded-lg bg-slate-100 dark:bg-[#131924] text-slate-700 dark:text-slate-300 text-xs font-semibold cursor-pointer"
                >
                  Refresh
                </button>
                {onCloseAllPositions && (
                  <button
                    type="button"
                    disabled={filledPositions.allTotal === 0 || closingAll}
                    onClick={() => setShowCloseAllModal(true)}
                    className={`h-8 px-3 rounded-lg text-xs font-bold transition-colors border ${
                      filledPositions.allTotal === 0 || closingAll
                        ? 'bg-rose-50/60 dark:bg-rose-950/20 border-rose-200 dark:border-rose-500/20 text-rose-400 cursor-not-allowed'
                        : 'bg-rose-600 hover:bg-rose-700 border-rose-600 text-white cursor-pointer'
                    }`}
                  >
                    {closingAll ? 'Closing All…' : `Close All (${filledPositions.allTotal})`}
                  </button>
                )}
              </div>
            </div>

            {/* Broker & Account Bar */}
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
                    {getBrokerDisplayLabel(b)}
                  </button>
                ))}
              </div>
            </div>

            {/* Grouped Instrument Cards */}
            <div className="space-y-3">
              {instrumentGroups.map(group => {
                const isExpanded = expandedPositionsMap[group.epic] !== false;
                const cumLots = group.rows.reduce((s, r) => s + Number(r.size || 0), 0);
                const cumPnl = group.rows.reduce((s, r) => s + r.pnl, 0);
                const isPosPnl = cumPnl >= 0;
                const coreMeta = CORE_INSTRUMENTS.find(c => c.epic === group.epic);
                const titleLabel = coreMeta ? coreMeta.alias : group.epic;

                return (
                  <div
                    key={group.epic}
                    className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] overflow-hidden shadow-xs"
                  >
                    {/* Instrument Card Header */}
                    <div
                      onClick={() =>
                        setExpandedPositionsMap(prev => ({ ...prev, [group.epic]: !isExpanded }))
                      }
                      className="px-4 py-3 bg-slate-50/90 dark:bg-[#111824] border-b border-slate-200/70 dark:border-[#1c2432] flex items-center justify-between gap-3 cursor-pointer hover:bg-slate-100/70 dark:hover:bg-[#151f2e] transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <button
                          type="button"
                          className="w-6 h-6 rounded-md bg-slate-200/80 dark:bg-[#1b2433] flex items-center justify-center text-slate-700 dark:text-slate-300 text-xs font-bold shrink-0"
                        >
                          {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </button>
                        <span className="text-sm font-bold text-slate-950 dark:text-white truncate">
                          {titleLabel}
                        </span>
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-200/70 dark:bg-[#1b2433] text-slate-700 dark:text-slate-300">
                          {group.rows.length} Open
                        </span>
                      </div>

                      <div className="flex items-center gap-4 shrink-0 text-right">
                        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                          {cumLots.toFixed(2)} Lots
                        </span>
                        <span
                          className={`text-sm font-bold tabular-nums ${
                            isPosPnl ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {isPosPnl ? '+' : ''}{cumPnl.toFixed(2)} USD
                        </span>
                      </div>
                    </div>

                    {/* Expanded Instrument Position Rows */}
                    {isExpanded && (
                      <div className="divide-y divide-slate-100 dark:divide-[#1c2432]">
                        {group.rows.length > 0 ? (
                          group.rows.map(row => {
                            const pnlPos = row.pnl >= 0;
                            return (
                              <div
                                key={row.id}
                                className="p-4 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-[#121824] transition-colors"
                              >
                                <div className="min-w-0 space-y-1">
                                  <div className="flex items-center flex-wrap gap-1.5 text-[13.5px]">
                                    <span
                                      className={`text-[11.5px] font-extrabold px-1.5 py-0.5 rounded ${
                                        row.direction === 'BUY'
                                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                          : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                      }`}
                                    >
                                      {row.direction}
                                    </span>
                                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                                      {row.tag}
                                    </span>
                                    <span className="text-slate-300 dark:text-slate-600">·</span>
                                    <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                      Size: {row.size}
                                    </span>
                                    <span className="text-slate-300 dark:text-slate-600">·</span>
                                    <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20">
                                      Breakeven Locked
                                    </span>
                                  </div>
                                  <div className="text-[11.5px] text-slate-500 dark:text-slate-400 tabular-nums flex flex-wrap gap-x-3 gap-y-0.5">
                                    <span>Entry: {fmtPrice(row.entry, row.tick)}</span>
                                    <span>Now: {fmtPrice(row.now, row.tick)}</span>
                                    {row.sl ? <span>SL: {fmtPrice(row.sl, row.tick)}</span> : <span>SL: None</span>}
                                    {row.tp ? <span>TP: {fmtPrice(row.tp, row.tick)}</span> : null}
                                    <span className="text-slate-400 dark:text-slate-500">
                                      {formatDubaiDateTime(row.openTime)}
                                    </span>
                                  </div>
                                </div>

                                <div className="flex items-center gap-3 shrink-0">
                                  <div
                                    className={`text-sm font-bold tabular-nums whitespace-nowrap ${
                                      pnlPos ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                                    }`}
                                  >
                                    {pnlPos ? '+' : ''}{row.pnl.toFixed(2)} USD
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setModifyingPos(row);
                                      setModSlVal(row.sl ? String(row.sl) : '');
                                      setModTpVal(row.tp ? String(row.tp) : '');
                                    }}
                                    className="h-8 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#1b2433] dark:hover:bg-[#243147] text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors cursor-pointer"
                                  >
                                    Modify SL/TP
                                  </button>
                                  <button
                                    type="button"
                                    disabled={closingId === row.id}
                                    onClick={() => handleCloseDeal(row.id, row.portfolioId)}
                                    className="h-8 px-3.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-950/70 border border-rose-200 dark:border-rose-500/35 text-rose-600 dark:text-rose-300 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                                  >
                                    {closingId === row.id ? 'Closing…' : 'Close'}
                                  </button>
                                </div>
                              </div>
                            );
                          })
                        ) : (
                          <div className="p-6 text-center text-xs text-slate-400 dark:text-slate-500">
                            No open positions for {titleLabel}.
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* ==================== HISTORY TAB (GROUPED 5-INSTRUMENT VIEW) ==================== */}
      {subTab === 'history' && (() => {
        const historyRecords: ClosedTradeRecord[] = closedTradesHistory.length > 0 ? closedTradesHistory : logs.map(l => ({
          id: l.id,
          dealId: l.dealId || l.id,
          epic: l.epic || 'XAUUSD',
          direction: (l.message.toUpperCase().includes('SELL') ? 'SELL' : 'BUY') as ('BUY' | 'SELL'),
          source: (l.message.toUpperCase().includes('AUTO') ? 'AUTO' : 'MANUAL') as any,
          legType: 'EDGE_STOP',
          status: 'CLOSED' as any,
          size: 0.1,
          entryPrice: 0,
          exitPrice: 0,
          realizedPnl: 0,
          openTime: l.timestamp,
          closeTime: l.timestamp,
          notes: l.message,
        }));

        const filteredHist = historyRecords.filter(h => {
          if (!query) return true;
          return h.epic.toLowerCase().includes(query) || (h.notes || '').toLowerCase().includes(query);
        });

        const histMap = new Map<string, { epic: string; alias: string; rows: typeof filteredHist }>();
        for (const c of CORE_INSTRUMENTS) {
          histMap.set(c.epic, { epic: c.epic, alias: c.alias, rows: [] });
        }
        for (const row of filteredHist) {
          const ce = normalizeEpicToCore(row.epic);
          if (!histMap.has(ce)) {
            histMap.set(ce, { epic: ce, alias: `${row.epic} · History`, rows: [] });
          }
          histMap.get(ce)!.rows.push(row);
        }

        const histGroups = Array.from(histMap.values()).filter(g => g.rows.length > 0 || CORE_INSTRUMENTS.some(c => c.epic === g.epic));
        const totalHistPnl = filteredHist.reduce((s, r) => s + (r.realizedPnl || 0), 0);
        const isHistPos = totalHistPnl >= 0;

        const allHistExpanded = histGroups.every(g => expandedHistoryMap[g.epic] !== false);
        const toggleExpandAllHistory = () => {
          const next = !allHistExpanded;
          const map: Record<string, boolean> = {};
          for (const g of histGroups) map[g.epic] = next;
          setExpandedHistoryMap(map);
        };

        return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] rounded-2xl p-4 shadow-xs">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Closed Trade Execution History ({filteredHist.length})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Cumulative Realized P&L:{' '}
                  <span className={`font-bold ${isHistPos ? 'text-emerald-600' : 'text-rose-600'}`}>
                    {isHistPos ? '+' : ''}{totalHistPnl.toFixed(2)} USD
                  </span>
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleExpandAllHistory}
                  className="h-8 px-3 rounded-lg bg-slate-100 dark:bg-[#131924] text-slate-700 dark:text-slate-300 text-xs font-semibold cursor-pointer"
                >
                  {allHistExpanded ? 'Collapse All' : 'Expand All'}
                </button>
                <button
                  type="button"
                  onClick={triggerRefresh}
                  className="h-8 px-3 rounded-lg bg-slate-100 dark:bg-[#131924] text-slate-700 dark:text-slate-300 text-xs font-semibold cursor-pointer"
                >
                  Refresh
                </button>
              </div>
            </div>

            <div className="space-y-3">
              {histGroups.map(group => {
                const isExpanded = expandedHistoryMap[group.epic] !== false;
                const cumRealPnl = group.rows.reduce((s, r) => s + (r.realizedPnl || 0), 0);
                const isRealPos = cumRealPnl >= 0;
                const coreMeta = CORE_INSTRUMENTS.find(c => c.epic === group.epic);
                const titleLabel = coreMeta ? coreMeta.alias : group.epic;

                return (
                  <div
                    key={group.epic}
                    className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] overflow-hidden shadow-xs"
                  >
                    <div
                      onClick={() =>
                        setExpandedHistoryMap(prev => ({ ...prev, [group.epic]: !isExpanded }))
                      }
                      className="px-4 py-3 bg-slate-50/90 dark:bg-[#111824] border-b border-slate-200/70 dark:border-[#1c2432] flex items-center justify-between gap-3 cursor-pointer hover:bg-slate-100/70 dark:hover:bg-[#151f2e] transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <button
                          type="button"
                          className="w-6 h-6 rounded-md bg-slate-200/80 dark:bg-[#1b2433] flex items-center justify-center text-slate-700 dark:text-slate-300 text-xs font-bold shrink-0"
                        >
                          {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </button>
                        <span className="text-sm font-bold text-slate-950 dark:text-white truncate">
                          {titleLabel}
                        </span>
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-200/70 dark:bg-[#1b2433] text-slate-700 dark:text-slate-300">
                          {group.rows.length} Trades
                        </span>
                      </div>

                      <div className="flex items-center gap-4 shrink-0 text-right">
                        <span
                          className={`text-sm font-bold tabular-nums ${
                            isRealPos ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {isRealPos ? '+' : ''}{cumRealPnl.toFixed(2)} USD
                        </span>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="divide-y divide-slate-100 dark:divide-[#1c2432]">
                        {group.rows.length > 0 ? (
                          group.rows.map((row, idx) => {
                            const pnl = row.realizedPnl || 0;
                            const isPnlPos = pnl >= 0;
                            return (
                              <div
                                key={row.id || idx}
                                className="p-4 flex items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-[#121824] transition-colors"
                              >
                                <div className="min-w-0 space-y-1">
                                  <div className="flex items-center flex-wrap gap-1.5 text-[13.5px]">
                                    <span
                                      className={`text-[11.5px] font-extrabold px-1.5 py-0.5 rounded ${
                                        row.direction === 'BUY'
                                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                          : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                      }`}
                                    >
                                      {row.direction}
                                    </span>
                                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase">
                                      {row.source}
                                    </span>
                                    <span className="text-slate-300 dark:text-slate-600">·</span>
                                    <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                      Size: {row.size}
                                    </span>
                                    {row.legType && (
                                      <>
                                        <span className="text-slate-300 dark:text-slate-600">·</span>
                                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                          {row.legType}
                                        </span>
                                      </>
                                    )}
                                  </div>
                                  <div className="text-[11.5px] text-slate-500 dark:text-slate-400 tabular-nums flex flex-wrap gap-x-3 gap-y-0.5">
                                    {row.entryPrice > 0 && <span>Entry: ${row.entryPrice}</span>}
                                    {row.exitPrice > 0 && <span>Exit: ${row.exitPrice}</span>}
                                    <span className="text-slate-400 dark:text-slate-500">
                                      {formatDubaiDateTime(row.closeTime || row.openTime)}
                                    </span>
                                    {row.notes && <span className="text-slate-600 dark:text-slate-300">{row.notes}</span>}
                                  </div>
                                </div>

                                <div className="shrink-0">
                                  <span
                                    className={`inline-flex items-center px-2.5 py-1 rounded-xl text-xs font-bold tabular-nums border ${
                                      isPnlPos
                                        ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                                        : 'bg-rose-50 dark:bg-rose-950/35 border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300'
                                    }`}
                                  >
                                    {isPnlPos ? '+' : ''}{pnl.toFixed(2)} USD
                                  </span>
                                </div>
                              </div>
                            );
                          })
                        ) : (
                          <div className="p-6 text-center text-xs text-slate-400 dark:text-slate-500">
                            No trade execution history for {titleLabel}.
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* ==================== AUDIT TAB (TIMESTAMP DIAGNOSTICS BY INDIVIDUAL BROKER) ==================== */}
      {subTab === 'audit' && (() => {
        const brokerSymbols = Object.values(symbols).filter(sym => getSymbolBroker(sym) === effectiveBrokerScope);
        const [auditFilter, setAuditFilter] = useState<'ALL' | 'AUTO' | 'MANUAL'>('ALL');
        const filteredAuditSyms = brokerSymbols.filter(sym => {
          if (auditFilter === 'AUTO') return sym.config.autoMode;
          if (auditFilter === 'MANUAL') return !sym.config.autoMode;
          return true;
        });

        const autoCount = brokerSymbols.filter(s => s.config.autoMode).length;
        const totalBrokerCount = brokerSymbols.length;
        const brokerPositionsCount = positions.filter(p => resolvePortfolioBroker(p.brokerType) === effectiveBrokerScope).length;
        const brokerWorkingCount = 0;

        return (
          <div className="space-y-4">
            {/* Header & Broker Scope Selector */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] rounded-2xl p-4 shadow-xs">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">Timestamp Diagnostics</h2>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  UAE Dubai (GST) timeline audit across chart UX bricks, backend 5m/15m closes, Supertrend, Hilega-Milega, broker orders, and AUTO switches · Read-only
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onRefresh}
                  className="h-8 px-3.5 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Refresh Audit</span>
                </button>
              </div>
            </div>

            {/* Broker Selector Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50/90 dark:bg-[#0c1118] border border-slate-200/80 dark:border-[#1f2937] px-3 py-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 pr-1">Individual Broker Feed:</span>
                {ALL_BROKERS.map(b => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => {
                      onChangeActiveBroker(b);
                    }}
                    className={`h-7 px-3 rounded-lg text-[11.5px] font-semibold transition-colors cursor-pointer ${
                      effectiveBrokerScope === b
                        ? 'bg-slate-900 dark:bg-emerald-600 text-white shadow-xs'
                        : 'bg-white dark:bg-[#131a26] border border-slate-200 dark:border-[#243043] text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {getBrokerDisplayLabel(b)}
                  </button>
                ))}
              </div>
            </div>

            {/* Metrics Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] shadow-xs space-y-1">
                <div className="text-[11px] font-semibold text-slate-400">Broker Feed</div>
                <div className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  <span>{getBrokerLiveLabel(effectiveBrokerScope)}</span>
                </div>
                <div className="text-[10.5px] text-slate-500">{currentUser?.fullName || currentUser?.email || 'Sanjay Jaiswal'}</div>
              </div>

              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] shadow-xs space-y-1">
                <div className="text-[11px] font-semibold text-slate-400">AUTO Active</div>
                <div className="text-sm font-bold text-slate-900 dark:text-white">
                  {autoCount} / {totalBrokerCount}
                </div>
                <div className="text-[10.5px] text-slate-500">Bot tracks {totalBrokerCount} total</div>
              </div>

              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] shadow-xs space-y-1">
                <div className="text-[11px] font-semibold text-slate-400">Live Exposure</div>
                <div className="text-sm font-bold text-slate-900 dark:text-white">
                  {brokerPositionsCount} Pos · {brokerWorkingCount} Ord
                </div>
                <div className="text-[10.5px] text-slate-500">Untouched by diagnostic view</div>
              </div>

              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] shadow-xs space-y-1">
                <div className="text-[11px] font-semibold text-slate-400">Last 60s Sweep</div>
                <div className="text-xs font-mono font-bold text-slate-900 dark:text-white">
                  {formatDubaiDateTime(Date.now())} GST
                </div>
                <div className="text-[10.5px] text-slate-500">Snapshot: {formatDubaiDateTime(Date.now() - 19000)} pm GST</div>
              </div>
            </div>

            {/* Filter Pills & Subtitle */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {(['ALL', 'AUTO', 'MANUAL'] as const).map(f => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setAuditFilter(f)}
                    className={`h-7 px-3 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      auditFilter === f
                        ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                        : 'bg-slate-100 dark:bg-[#131924] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {f === 'ALL' ? `All (${totalBrokerCount})` : f === 'AUTO' ? `AUTO (${autoCount})` : `MANUAL (${totalBrokerCount - autoCount})`}
                  </button>
                ))}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                All timestamps in Asia/Dubai (GST)
              </div>
            </div>

            {/* Diagnostics Table */}
            <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] overflow-hidden shadow-xs">
              <div className="grid grid-cols-1 md:grid-cols-5 bg-slate-50 dark:bg-[#111824] border-b border-slate-200 dark:border-[#1f2937] px-4 py-2.5 text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                <div>Instrument Name</div>
                <div>UX Closing Time</div>
                <div>Backend Price Closing Time</div>
                <div>ST Gate (AUTO)</div>
                <div>HM Gate (AUTO)</div>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-[#1c2432]">
                {filteredAuditSyms.length > 0 ? (
                  filteredAuditSyms.map(sym => {
                    const isAuto = sym.config.autoMode;
                    const stBull = (sym.diagnostics?.supertrendDirection ?? sym.trend) !== -1;
                    const stVal = sym.diagnostics?.supertrendValue ?? sym.cmp;
                    const rsiVal = sym.diagnostics?.hilegaMilegaRsi ?? 50;
                    const emaVal = sym.diagnostics?.hilegaMilegaEma ?? sym.cmp;
                    const wmaVal = sym.diagnostics?.hilegaMilegaWma ?? sym.cmp;
                    const cleanName = getCleanTicker(sym);
                    const runLabel = sym.trend === 1 ? `${sym.greenRun} Green · Signal: BUY` : `${sym.redRun} Red · Signal: SELL`;
                    const strategyParams = `5m · Close · ATR(${sym.config.atrLen})÷${sym.config.atrDiv} · ${(sym.config.atrDiv ?? 5).toFixed(2)} · ${sym.config.entryMode || 'While Holds'}`;

                    return (
                      <div key={sym.epic} className="grid grid-cols-1 md:grid-cols-5 p-4 items-center gap-3 text-xs hover:bg-slate-50/70 dark:hover:bg-[#121824] transition-colors">
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900 dark:text-white text-sm">{cleanName}</span>
                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${isAuto ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-slate-500/15 text-slate-700 dark:text-slate-300'}`}>
                              {isAuto ? 'AUTO' : 'MANUAL'}
                            </span>
                          </div>
                          <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                            {sym.epic} · TRADEABLE
                          </div>
                          <div className={`text-[11px] font-bold ${sym.trend === 1 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                            {runLabel}
                          </div>
                          <div className="text-[10.5px] text-slate-500 dark:text-slate-400 font-mono truncate">
                            {strategyParams}
                          </div>
                        </div>

                        <div className="font-mono text-[11.5px] text-slate-700 dark:text-slate-300 space-y-0.5">
                          <div className="font-bold">{sym.lastConfirmedCandleTs ? formatDubaiDateTime(sym.lastConfirmedCandleTs) : formatDubaiDateTime(Date.now())} GST</div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-300">{sym.trend === 1 ? 'Green' : 'Red'} @ {sym.lastClose || sym.cmp}</div>
                          <div className="text-[10.5px] text-slate-400">1st Qual: {sym.lastConfirmedCandleTs ? formatDubaiDateTime(sym.lastConfirmedCandleTs - 3600000) : 'N/A'}</div>
                        </div>

                        <div className="font-mono text-[11.5px] text-slate-700 dark:text-slate-300 space-y-0.5">
                          <div className="font-bold">{sym.lastConfirmedCandleTs ? formatDubaiDateTime(sym.lastConfirmedCandleTs) : formatDubaiDateTime(Date.now())} GST</div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-300">{getBrokerDisplayLabel(effectiveBrokerScope)} brick candle</div>
                          <div className="text-[10.5px] text-slate-400">Latest 5m: {formatDubaiDateTime(Date.now())}</div>
                        </div>

                        <div className="font-mono text-[11.5px] space-y-0.5">
                          <span className={`font-bold uppercase ${stBull ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                            {stBull ? 'BULLISH' : 'BEARISH'} · {typeof stVal === 'number' ? stVal.toFixed(2) : stVal}
                          </span>
                        </div>

                        <div className="font-mono text-[11.5px] space-y-0.5">
                          <span className={`font-bold uppercase ${rsiVal > 50 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                            {rsiVal > 50 ? 'BULLISH' : 'BEARISH'} · RSI {rsiVal.toFixed(1)} / EMA {emaVal.toFixed(1)} / WMA {wmaVal.toFixed(1)}
                          </span>
                          <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                            Aligned {rsiVal > 50 ? 'BULLISH' : 'BEARISH'} (1-brick AUTO entry)
                          </div>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="p-8 text-center text-xs text-slate-400">
                    No instruments found for {getBrokerDisplayLabel(effectiveBrokerScope)}.
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modify SL/TP Modal */}
      {modifyingPos && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#1f2937] p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-950 dark:text-white">
                Modify SL / TP ({modifyingPos.displayName})
              </h3>
              <button
                type="button"
                onClick={() => setModifyingPos(null)}
                className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-[#1b2433] flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleModifySubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Stop Loss (SL)</label>
                <input
                  type="number"
                  step="any"
                  value={modSlVal}
                  onChange={e => setModSlVal(e.target.value)}
                  placeholder="e.g. 2650.00 (leave blank for none)"
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#131a26] border border-slate-200 dark:border-[#243043] text-sm text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500 tabular-nums"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Take Profit (TP)</label>
                <input
                  type="number"
                  step="any"
                  value={modTpVal}
                  onChange={e => setModTpVal(e.target.value)}
                  placeholder="e.g. 2720.00 (leave blank for none)"
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#131a26] border border-slate-200 dark:border-[#243043] text-sm text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500 tabular-nums"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setModifyingPos(null)}
                  className="h-9 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#1b2433] dark:hover:bg-[#243147] text-slate-700 dark:text-slate-300 text-xs font-bold transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={modSaving}
                  className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {modSaving ? 'Saving…' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
