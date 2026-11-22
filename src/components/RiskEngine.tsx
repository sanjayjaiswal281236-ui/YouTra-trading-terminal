import React, { useState } from 'react';
import {
  CORE_EPICS,
  SymbolMarket,
  SymbolEpic,
  PortfolioAccount,
  PortfolioRiskSummary,
  Position,
  ExternalManualPosition,
  SymbolStrategyConfig,
} from '../types/trading';
import { Bell, Plus, X, CheckCircle2 } from 'lucide-react';
import { apiFetch } from '../utils/nativeBridge';

interface RiskEngineProps {
  symbols: Record<string, SymbolMarket>;
  portfolios: PortfolioAccount[];
  positions?: Position[];
  manualExternalPositions?: ExternalManualPosition[];
  portfolioRiskSummary?: PortfolioRiskSummary | null;
  onDeployPackage?: (
    epic: SymbolEpic,
    direction: 'BUY' | 'SELL',
    lot1MarginPct?: number,
    lot2MarginPct?: number,
    initiationMode?: 'MANUAL' | 'CHART'
  ) => Promise<any>;
  onClosePosition?: (id: string) => Promise<void>;
  onSelectInstrumentForChart?: (epic: SymbolEpic) => void;
  onSwitchExecutionMode?: (epic: SymbolEpic, targetAuto: boolean) => Promise<void>;
  onUpdateSymbolConfig?: (epic: SymbolEpic, config: Partial<SymbolStrategyConfig>) => Promise<void>;
  onRefresh?: () => void;
}

const MARKET_ICON_STYLE: Record<string, { label: string; bg: string; text: string }> = {
  BTCUSD: { label: '₿', bg: 'bg-[#f7931a]', text: 'text-white' },
  ETHUSD: { label: 'Ξ', bg: 'bg-[#627eea]', text: 'text-white' },
  XAUUSD: { label: 'Au', bg: 'bg-[#d4af37]', text: 'text-slate-950' },
  US100: { label: '100', bg: 'bg-[#0ea5e9]', text: 'text-white' },
  USOIL: { label: 'OIL', bg: 'bg-[#10b981]', text: 'text-slate-950' },
};

const MARKET_DISPLAY_NAME: Record<string, string> = {
  BTCUSD: 'Bitcoin/USD',
  ETHUSD: 'Ethereum/USD',
  XAUUSD: 'Gold/USD',
  US100: 'US Tech 100',
  USOIL: 'Crude Oil/USD',
};

const fmtPrice = (val: number, tick: number) => {
  if (!Number.isFinite(val)) return '0.00';
  const decimals = tick < 0.01 ? 4 : tick < 0.1 ? 2 : tick < 1 ? 2 : 2;
  return val.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
};

const fmtSignedToday = (val: number, tick: number) => {
  const decimals = tick < 0.01 ? 4 : 2;
  const absStr = Math.abs(val).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${val >= 0 ? '+' : '-'}${absStr}`;
};

const renderMiniSparkline = (sym: SymbolMarket, isPos: boolean) => {
  const bricks = sym.bricksHistory?.slice(-18) || [];
  const strokeColor = isPos ? '#3b82f6' : '#f43f5e';
  if (bricks.length < 2) {
    return (
      <svg width="56" height="22" viewBox="0 0 56 22" className="overflow-visible shrink-0">
        <polyline
          fill="none"
          stroke={strokeColor}
          strokeWidth="1.4"
          points="2,16 12,13 20,17 30,9 40,11 48,6 54,8"
        />
      </svg>
    );
  }
  const closes = bricks.map(b => b.close);
  const minP = Math.min(...closes);
  const maxP = Math.max(...closes);
  const span = Math.max(0.0001, maxP - minP);
  const pts = closes
    .map((c, idx) => {
      const x = Number(((idx / (closes.length - 1)) * 52 + 2).toFixed(1));
      const y = Number((19 - ((c - minP) / span) * 15).toFixed(1));
      return `${x},${y}`;
    })
    .join(' ');
  return (
    <svg width="56" height="22" viewBox="0 0 56 22" className="overflow-visible shrink-0">
      <polyline fill="none" stroke={strokeColor} strokeWidth="1.4" points={pts} />
    </svg>
  );
};

// Computes authoritative Capital.com required margin & default size without fabricating leverage
const computeAuthoritativeOrderSizing = (
  sym: SymbolMarket,
  portfolios: PortfolioAccount[]
): {
  lot1Size: number;
  lot2Size: number;
  requiredMarginPerUnitUsd: number;
  marginFactorPct: number;
  effectiveLeverage: number;
  specsValid: boolean;
} => {
  const specs = sym.brokerSpecs;
  const marginFactorPct = specs?.marginFactorPct && specs.marginFactorPct > 0 ? specs.marginFactorPct : 0;
  const effectiveLeverage = specs?.effectiveLeverage && specs.effectiveLeverage > 0 ? specs.effectiveLeverage : 0;
  const lotSize = specs?.lotSize && specs.lotSize > 0 ? specs.lotSize : 0;
  const minLot = specs?.minDealSize || sym.minDealSize || 0.01;
  const step = specs?.minSizeIncrement || sym.dealSizeIncrement || minLot;
  const refPx = sym.ask || sym.cmp || 0;

  if (!specs || marginFactorPct <= 0 || lotSize <= 0 || refPx <= 0) {
    return {
      lot1Size: sym.diagnostics?.proposedQtyLeg1 || sym.config.lot1Size || minLot,
      lot2Size: sym.diagnostics?.proposedQtyLeg2 || sym.config.lot2Size || minLot,
      requiredMarginPerUnitUsd: 0,
      marginFactorPct: 0,
      effectiveLeverage: 0,
      specsValid: false,
    };
  }

  const requiredMarginPerUnitUsd = refPx * lotSize * (marginFactorPct / 100);
  if (sym.diagnostics && sym.diagnostics.proposedQtyLeg1 > 0) {
    return {
      lot1Size: sym.diagnostics.proposedQtyLeg1,
      lot2Size: sym.diagnostics.proposedQtyLeg2 || sym.diagnostics.proposedQtyLeg1,
      requiredMarginPerUnitUsd,
      marginFactorPct,
      effectiveLeverage,
      specsValid: true,
    };
  }

  const avail = portfolios[0]?.availableMargin ?? 0;
  const maxCapUsd = sym.diagnostics?.maxMarginAllocationUsd ?? portfolios[0]?.maxMarginAllocationUsd ?? 100;
  const m1Pct = sym.config.lot1MarginPct > 0 ? sym.config.lot1MarginPct : 0.5;
  const m2Pct = sym.config.lot2MarginPct > 0 ? sym.config.lot2MarginPct : 0.5;
  const totalPct = m1Pct + m2Pct;
  const combinedBudget = Math.min(avail * (totalPct / 100), maxCapUsd);
  const leg1Budget = totalPct > 0 ? combinedBudget * (m1Pct / totalPct) : combinedBudget * 0.5;
  const leg2Budget = totalPct > 0 ? combinedBudget * (m2Pct / totalPct) : combinedBudget * 0.5;
  const decimals = step < 0.001 ? 4 : step < 0.01 ? 3 : step < 0.1 ? 2 : step < 1 ? 1 : 0;

  const snapQty = (budget: number) => {
    const raw = budget / requiredMarginPerUnitUsd;
    const snapped = Number((Math.floor((raw + 1e-9) / step) * step).toFixed(decimals));
    return snapped >= minLot ? snapped : minLot;
  };

  return {
    lot1Size: avail > 0 ? snapQty(leg1Budget) : minLot,
    lot2Size: avail > 0 ? snapQty(leg2Budget) : minLot,
    requiredMarginPerUnitUsd,
    marginFactorPct,
    effectiveLeverage,
    specsValid: true,
  };
};

export const RiskEngine: React.FC<RiskEngineProps> = ({
  symbols,
  portfolios,
  positions = [],
  manualExternalPositions = [],
  onClosePosition,
  onSelectInstrumentForChart,
  onSwitchExecutionMode,
  onRefresh,
}) => {
  const [filterMode, setFilterMode] = useState<'ALL' | 'RUNNING'>('ALL');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmAutoEpic, setConfirmAutoEpic] = useState<SymbolEpic | null>(null);
  const [editModalTarget, setEditModalTarget] = useState<{
    id: string;
    epic: SymbolEpic;
    direction: 'BUY' | 'SELL';
    size: number;
    entryPrice: number;
    sl: number;
    tp: number | null;
    orderStatus?: 'FILLED' | 'WORKING';
  } | null>(null);
  const [editSlInput, setEditSlInput] = useState<string>('');
  const [editTpInput, setEditTpInput] = useState<string>('');

  const coreSet = new Set<string>(CORE_EPICS);
  const allEpics: SymbolEpic[] = [
    ...(CORE_EPICS as readonly string[]).filter(ep => Boolean(symbols[ep])),
    ...Object.keys(symbols)
      .filter(ep => !coreSet.has(ep))
      .sort((a, b) => a.localeCompare(b)),
  ];

  const visibleEpics = allEpics.filter(epic => {
    if (filterMode === 'ALL') return true;
    const sym = symbols[epic];
    if (!sym) return false;
    const hasPos =
      positions.some(p => p.epic === epic) ||
      manualExternalPositions.some(m => m.instrumentName === epic || m.brokerEpic === sym.brokerEpic || m.brokerEpic === epic);
    return sym.config.autoMode || hasPos || sym.activeSide !== null;
  });

  const handleQuickMarketOrder = async (sym: SymbolMarket, direction: 'BUY' | 'SELL') => {
    const key = `${sym.epic}-${direction}`;
    setBusyKey(key);
    setStatusNotice(null);
    try {
      const sizing = computeAuthoritativeOrderSizing(sym, portfolios);
      if (!sizing.specsValid) {
        setStatusNotice({
          ok: false,
          text: `${sym.epic}: Capital.com margin specification (marginFactor / lotSize) not yet synced. Cannot fabricate leverage.`,
        });
        return;
      }
      const size = sizing.lot1Size;
      const res = await apiFetch('/api/bot/manual-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          epic: sym.epic,
          direction,
          orderType: 'MARKET',
          size,
          confirmed: true,
          idempotencyKey: `portfolio-mkt-${sym.epic}-${direction}-${Date.now()}`,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success !== false) {
        const reqMargin = (size * sizing.requiredMarginPerUnitUsd).toFixed(2);
        setStatusNotice({
          ok: true,
          text: `${sym.epic} ${direction} ${size} executed at Market (Capital.com Margin: $${reqMargin} @ ${sizing.marginFactorPct}% / ${sizing.effectiveLeverage}x).`,
        });
        if (onRefresh) onRefresh();
      } else {
        setStatusNotice({
          ok: false,
          text: data.error || data.reason || `Failed to place ${direction} order on ${sym.epic}.`,
        });
      }
    } catch (err: any) {
      setStatusNotice({
        ok: false,
        text: err?.message || `Order submission failed for ${sym.epic}.`,
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSavePositionLevels = async () => {
    if (!editModalTarget) return;
    setBusyKey(`edit-${editModalTarget.id}`);
    try {
      const slNum = parseFloat(editSlInput);
      const tpNum = parseFloat(editTpInput);
      const res = await apiFetch(`/api/bot/positions/${encodeURIComponent(editModalTarget.id)}/levels`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          stopLoss: Number.isFinite(slNum) && slNum > 0 ? slNum : null,
          takeProfit: Number.isFinite(tpNum) && tpNum > 0 ? tpNum : null,
          confirmed: true,
          idempotencyKey: `portfolio-edit-${editModalTarget.id}-${Date.now()}`,
        }),
      });
      if (res.ok) {
        setStatusNotice({
          ok: true,
          text: `Updated protection levels for ${editModalTarget.epic} (${editModalTarget.direction} ${editModalTarget.size}).`,
        });
        setEditModalTarget(null);
        if (onRefresh) onRefresh();
      } else {
        const data = await res.json().catch(() => ({}));
        setStatusNotice({
          ok: false,
          text: data.error || 'Could not update position levels.',
        });
      }
    } finally {
      setBusyKey(null);
    }
  };

  const runningScriptsCount = allEpics.filter(ep => symbols[ep]?.config.autoMode).length;
  const openDealsCount = positions.length + manualExternalPositions.length;

  return (
    <div className="space-y-3 select-none">
      {/* Top Status / Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#14161a] border border-[#23272f] text-xs font-mono text-slate-300">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-white font-extrabold text-sm tracking-tight">Portfolio</span>
          <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-bold text-[11px]">
            Running Scripts: {runningScriptsCount} AUTO / {allEpics.length - runningScriptsCount} MANUAL
          </span>
          <span className="px-2 py-0.5 rounded bg-blue-500/15 text-blue-300 border border-blue-500/30 font-bold text-[11px]">
            Active Orders &amp; Positions: {openDealsCount}
          </span>
          <span className="text-[11px] text-slate-400">
            Margin Requirement: <strong className="text-amber-300">Live Capital.com /markets Authoritative (No Assumed Leverage)</strong>
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setFilterMode('ALL')}
            className={`px-2.5 py-1 rounded text-[11px] font-bold transition cursor-pointer ${
              filterMode === 'ALL'
                ? 'bg-[#2a2f3a] text-white border border-slate-600'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            All Markets ({allEpics.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('RUNNING')}
            className={`px-2.5 py-1 rounded text-[11px] font-bold transition cursor-pointer ${
              filterMode === 'RUNNING'
                ? 'bg-[#2a2f3a] text-white border border-slate-600'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Running Scripts &amp; Positions
          </button>
        </div>
      </div>

      {statusNotice && (
        <div
          className={`px-3.5 py-2 rounded-xl border text-xs font-mono flex items-center justify-between gap-2 ${
            statusNotice.ok
              ? 'bg-emerald-950/60 border-emerald-500/50 text-emerald-200'
              : 'bg-rose-950/60 border-rose-500/50 text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusNotice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="text-slate-400 hover:text-white px-1.5"
          >
            ✕
          </button>
        </div>
      )}

      {/* Exact Capital.com Portfolio Watchlist & Running Script Sub-Row Table (Matches image_b928e018.png) */}
      <div className="rounded-xl bg-[#16171a] border border-[#262930] overflow-x-auto shadow-2xl">
        <table className="w-full border-collapse text-left font-sans text-xs text-slate-200 min-w-[920px]">
          <thead>
            <tr className="border-b border-[#262930] text-[11px] font-medium text-[#8e929c] bg-[#1a1c20]">
              <th className="py-2.5 pl-4 pr-3 font-medium w-[24%]">Market</th>
              <th className="py-2.5 px-3 font-medium text-right w-[10%]">Today</th>
              <th className="py-2.5 px-3 font-medium w-[14%]">Change %</th>
              <th className="py-2.5 px-3 font-medium text-center w-[17%]">Sell</th>
              <th className="py-2.5 px-3 font-medium text-center w-[17%]">Buy</th>
              <th className="py-2.5 pl-3 pr-4 font-medium w-[18%]">
                <div className="flex items-center justify-between pr-12">
                  <span>Low</span>
                  <span>High</span>
                </div>
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-[#22252b]">
            {visibleEpics.map(epic => {
              const sym = symbols[epic];
              if (!sym) return null;

              const iconMeta = MARKET_ICON_STYLE[epic] || {
                label: epic.slice(0, 2),
                bg: 'bg-indigo-600',
                text: 'text-white',
              };
              const marketTitle = MARKET_DISPLAY_NAME[epic] || sym.name || epic;
              const bid = sym.bid || sym.cmp;
              const ask = sym.ask || sym.cmp;
              const cmp = sym.cmp || bid;
              const changePct = sym.change24h || 0;
              const isPosChange = changePct >= 0;
              const todayPts =
                Math.abs(changePct) > 0 && cmp > 0
                  ? (cmp * changePct) / 100
                  : sym.bricksHistory && sym.bricksHistory.length > 1
                  ? cmp - sym.bricksHistory[0].open
                  : 0;

              const low23 = sym.low23h > 0 ? sym.low23h : cmp * 0.985;
              const high23 = sym.high23h > 0 ? sym.high23h : cmp * 1.015;
              const rangeSpan = Math.max(0.0001, high23 - low23);
              const markerPct = Math.min(98, Math.max(2, ((cmp - low23) / rangeSpan) * 100));

              const sizing = computeAuthoritativeOrderSizing(sym, portfolios);
              const symPositions = positions.filter(p => p.epic === epic);
              const symExternal = manualExternalPositions.filter(
                m => m.instrumentName === epic || m.brokerEpic === sym.brokerEpic || m.brokerEpic === epic
              );

              return (
                <React.Fragment key={epic}>
                  {/* Main Instrument Market Row */}
                  <tr
                    onClick={() => onSelectInstrumentForChart && onSelectInstrumentForChart(epic)}
                    className="bg-[#1b2230]/75 hover:bg-[#212b3d] transition-colors cursor-pointer group"
                  >
                    {/* Market Icon & Title */}
                    <td className="py-2.5 pl-4 pr-3">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-extrabold shrink-0 shadow ${iconMeta.bg} ${iconMeta.text}`}
                        >
                          {iconMeta.label}
                        </span>
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-bold text-white text-[13px] truncate">
                            {marketTitle}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-extrabold border ${
                              sym.config.autoMode
                                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                                : 'bg-[#2b241d] text-[#d4a373] border-[#b07d56]/40'
                            }`}
                          >
                            {sym.config.autoMode ? 'AUTO' : 'MANUAL'}
                          </span>
                          {sizing.specsValid && (
                            <span
                              className="text-[10px] font-mono text-slate-400 hidden xl:inline"
                              title={`Authoritative Capital.com Margin Factor: ${sizing.marginFactorPct}% (${sizing.effectiveLeverage}x)`}
                            >
                              {sizing.marginFactorPct}% ({sizing.effectiveLeverage}x)
                            </span>
                          )}
                        </div>
                      </div>
                    </td>

                    {/* Today Points Change */}
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      <span className={todayPts >= 0 ? 'text-[#3b82f6] font-semibold' : 'text-rose-400 font-semibold'}>
                        {fmtSignedToday(todayPts, sym.tick)}
                      </span>
                    </td>

                    {/* Change % + Mini Sparkline */}
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2.5 font-mono tabular-nums">
                        <span className={isPosChange ? 'text-[#3b82f6] font-semibold' : 'text-rose-400 font-semibold'}>
                          {isPosChange ? '↑' : '↓'} {Math.abs(changePct).toFixed(2)}%
                        </span>
                        {renderMiniSparkline(sym, isPosChange)}
                      </div>
                    </td>

                    {/* Sell Price Pill + Sell Button */}
                    <td className="py-2.5 px-3" onClick={e => e.stopPropagation()}>
                      <div className="flex items-center justify-center gap-2">
                        <span className="px-2 py-1 rounded bg-[#4c232e] text-white font-mono font-bold text-xs tabular-nums min-w-[76px] text-center">
                          {fmtPrice(bid, sym.tick)}
                        </span>
                        <button
                          type="button"
                          disabled={busyKey === `${epic}-SELL`}
                          onClick={() => void handleQuickMarketOrder(sym, 'SELL')}
                          title={
                            sizing.specsValid
                              ? `Sell ${sizing.lot1Size} ${epic} @ Market (Capital.com Margin: $${(
                                  sizing.lot1Size * sizing.requiredMarginPerUnitUsd
                                ).toFixed(2)} @ ${sizing.marginFactorPct}%)`
                              : 'Waiting for Capital.com margin spec sync'
                          }
                          className="px-6 py-1 rounded border border-[#c68b59] text-[#e6ccb2] hover:bg-[#c68b59]/20 font-medium text-xs transition cursor-pointer disabled:opacity-40"
                        >
                          {busyKey === `${epic}-SELL` ? '...' : 'Sell'}
                        </button>
                      </div>
                    </td>

                    {/* Buy Price Pill + Buy Button */}
                    <td className="py-2.5 px-3" onClick={e => e.stopPropagation()}>
                      <div className="flex items-center justify-center gap-2">
                        <span className="px-2 py-1 rounded bg-[#4c232e] text-white font-mono font-bold text-xs tabular-nums min-w-[76px] text-center">
                          {fmtPrice(ask, sym.tick)}
                        </span>
                        <button
                          type="button"
                          disabled={busyKey === `${epic}-BUY`}
                          onClick={() => void handleQuickMarketOrder(sym, 'BUY')}
                          title={
                            sizing.specsValid
                              ? `Buy ${sizing.lot1Size} ${epic} @ Market (Capital.com Margin: $${(
                                  sizing.lot1Size * sizing.requiredMarginPerUnitUsd
                                ).toFixed(2)} @ ${sizing.marginFactorPct}%)`
                              : 'Waiting for Capital.com margin spec sync'
                          }
                          className="px-6 py-1 rounded border border-[#c68b59] text-[#e6ccb2] hover:bg-[#c68b59]/20 font-medium text-xs transition cursor-pointer disabled:opacity-40"
                        >
                          {busyKey === `${epic}-BUY` ? '...' : 'Buy'}
                        </button>
                      </div>
                    </td>

                    {/* Low / High Range Slider + Action Icons */}
                    <td className="py-2.5 pl-3 pr-4" onClick={e => e.stopPropagation()}>
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex-1 min-w-[130px]">
                          {/* Horizontal Range Track with Triangle Marker */}
                          <div className="relative h-2 flex items-center">
                            <div className="w-full h-[2px] bg-[#363b47] rounded-full" />
                            <span
                              style={{ left: `${markerPct}%` }}
                              className="absolute -top-1 -translate-x-1/2 text-[8px] text-[#d4a373] leading-none"
                            >
                              ▼
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[11px] font-mono font-semibold text-white tabular-nums mt-0.5">
                            <span>{fmtPrice(low23, sym.tick)}</span>
                            <span>{fmtPrice(high23, sym.tick)}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 text-[#d4a373] shrink-0">
                          <button
                            type="button"
                            onClick={() => onSelectInstrumentForChart && onSelectInstrumentForChart(epic)}
                            title={`Open ${epic} Trading Chart & Order Ticket`}
                            className="w-5 h-5 rounded-full border border-[#c68b59]/70 flex items-center justify-center hover:bg-[#c68b59]/20 transition cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (!sym.config.autoMode) {
                                setConfirmAutoEpic(epic);
                              } else if (onSwitchExecutionMode) {
                                void onSwitchExecutionMode(epic, false);
                              }
                            }}
                            title={
                              sym.config.autoMode
                                ? `AUTO Script Active on ${epic} — Click to switch to MANUAL`
                                : `Click to activate AUTO Script on ${epic}`
                            }
                            className={`w-5 h-5 rounded flex items-center justify-center transition cursor-pointer ${
                              sym.config.autoMode
                                ? 'text-emerald-400 hover:bg-emerald-500/20'
                                : 'text-[#d4a373] hover:bg-[#c68b59]/20'
                            }`}
                          >
                            <Bell className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </td>
                  </tr>

                  {/* Indented Sub-Rows for Active Positions / Working Orders (Exact image_b928e018.png format) */}
                  {symPositions.map(pos => {
                    const signedQty = `${pos.direction === 'BUY' ? '+' : '-'}${pos.size}`;
                    const pnlVal = pos.unrealizedPnl || 0;
                    const isPnlPos = pnlVal >= 0;
                    const reqMarginUsd = sizing.specsValid
                      ? Number((pos.size * sizing.requiredMarginPerUnitUsd).toFixed(2))
                      : 0;

                    return (
                      <tr
                        key={pos.id}
                        className="bg-[#18191d] hover:bg-[#1e2026] transition-colors text-xs font-mono"
                      >
                        <td colSpan={6} className="py-2 pl-9 pr-4">
                          <div className="flex items-center justify-between gap-4">
                            <div className="flex flex-wrap items-center gap-6">
                              {/* Signed Size Badge (+0.01 / -0.01) */}
                              <span
                                className={`px-2 py-0.5 rounded font-extrabold text-[11px] tabular-nums ${
                                  pos.direction === 'BUY'
                                    ? 'bg-[#3b82f6] text-white'
                                    : 'bg-rose-600 text-white'
                                }`}
                              >
                                {signedQty}
                              </span>

                              {/* Entry Price */}
                              <div className="flex items-center gap-2">
                                <span className="text-[#8e929c] font-sans">Entry</span>
                                <strong className="text-white tabular-nums">
                                  {fmtPrice(pos.entryPrice, sym.tick)}
                                </strong>
                              </div>

                              {/* Unrealized P&L */}
                              <div className="flex items-center gap-2">
                                <span className="text-[#8e929c] font-sans">P&amp;L</span>
                                <strong
                                  className={`tabular-nums ${
                                    pos.orderStatus === 'WORKING'
                                      ? 'text-amber-300'
                                      : isPnlPos
                                      ? 'text-[#3b82f6]'
                                      : 'text-rose-400'
                                  }`}
                                >
                                  {pos.orderStatus === 'WORKING'
                                    ? 'WORKING LIMIT'
                                    : `${isPnlPos ? '+' : '-'}$${Math.abs(pnlVal).toFixed(2)}`}
                                </strong>
                              </div>

                              {/* Execution Category & Capital.com Authoritative Margin */}
                              <div className="hidden md:flex items-center gap-3 text-[11px] text-[#8e929c]">
                                <span>
                                  Mode:{' '}
                                  <strong className="text-slate-300">
                                    {pos.executionCategory || pos.origin || 'AUTO'}
                                  </strong>
                                </span>
                                {sizing.specsValid && (
                                  <span>
                                    Margin:{' '}
                                    <strong className="text-slate-300">
                                      ${reqMarginUsd.toFixed(2)} ({sizing.marginFactorPct}%)
                                    </strong>
                                  </span>
                                )}
                                {pos.sl > 0 && (
                                  <span>
                                    SL: <strong className="text-rose-400">{fmtPrice(pos.sl, sym.tick)}</strong>
                                  </span>
                                )}
                                {pos.tp && pos.tp > 0 && (
                                  <span>
                                    TP: <strong className="text-emerald-400">{fmtPrice(pos.tp, sym.tick)}</strong>
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Right-Aligned Edit & Close (X) Buttons matching image_b928e018.png */}
                            <div className="flex items-center gap-2.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditModalTarget({
                                    id: pos.id,
                                    epic: pos.epic,
                                    direction: pos.direction,
                                    size: pos.size,
                                    entryPrice: pos.entryPrice,
                                    sl: pos.sl,
                                    tp: pos.tp,
                                    orderStatus: pos.orderStatus,
                                  });
                                  setEditSlInput(pos.sl > 0 ? String(pos.sl) : '');
                                  setEditTpInput(pos.tp && pos.tp > 0 ? String(pos.tp) : '');
                                }}
                                className="px-3.5 py-1 rounded bg-[#352a21] hover:bg-[#46372b] text-[#d4a373] font-sans font-semibold text-xs transition cursor-pointer"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => onClosePosition && void onClosePosition(pos.id)}
                                title={
                                  pos.orderStatus === 'WORKING'
                                    ? 'Cancel Working Order'
                                    : 'Close Position'
                                }
                                className="w-5 h-5 rounded-full bg-[#3a3d45] hover:bg-rose-600 text-[#18191d] hover:text-white flex items-center justify-center transition cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5 stroke-[2.5]" />
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    );
                  })}

                  {/* External Broker / Chart Positions Sub-Rows */}
                  {symExternal.map(ext => {
                    const signedQty = `${ext.direction === 'BUY' ? '+' : '-'}${ext.size}`;
                    const pnlVal = ext.unrealizedPnl || 0;
                    const isPnlPos = pnlVal >= 0;
                    return (
                      <tr
                        key={ext.dealId}
                        className="bg-[#18191d] hover:bg-[#1e2026] transition-colors text-xs font-mono"
                      >
                        <td colSpan={6} className="py-2 pl-9 pr-4">
                          <div className="flex items-center justify-between gap-4">
                            <div className="flex flex-wrap items-center gap-6">
                              <span
                                className={`px-2 py-0.5 rounded font-extrabold text-[11px] tabular-nums ${
                                  ext.direction === 'BUY'
                                    ? 'bg-[#3b82f6] text-white'
                                    : 'bg-rose-600 text-white'
                                }`}
                              >
                                {signedQty}
                              </span>
                              <div className="flex items-center gap-2">
                                <span className="text-[#8e929c] font-sans">Entry</span>
                                <strong className="text-white tabular-nums">
                                  {fmtPrice(ext.entryPrice, sym.tick)}
                                </strong>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="text-[#8e929c] font-sans">P&amp;L</span>
                                <strong
                                  className={`tabular-nums ${
                                    isPnlPos ? 'text-[#3b82f6]' : 'text-rose-400'
                                  }`}
                                >
                                  {isPnlPos ? '+' : '-'}${Math.abs(pnlVal).toFixed(2)}
                                </strong>
                              </div>
                              <span className="text-[11px] text-[#8e929c]">
                                Mode: <strong className="text-slate-300">CHART / BROKER</strong>
                              </span>
                            </div>

                            <div className="flex items-center gap-2.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => onSelectInstrumentForChart && onSelectInstrumentForChart(epic)}
                                className="px-3.5 py-1 rounded bg-[#352a21] hover:bg-[#46372b] text-[#d4a373] font-sans font-semibold text-xs transition cursor-pointer"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => onClosePosition && void onClosePosition(ext.dealId)}
                                title="Close Position"
                                className="w-5 h-5 rounded-full bg-[#3a3d45] hover:bg-rose-600 text-[#18191d] hover:text-white flex items-center justify-center transition cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5 stroke-[2.5]" />
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    );
                  })}

                  {/* Running Strategy Script Sub-Row (Shown when no open deal yet so presently running scripts are always visible in the exact sub-row format) */}
                  {symPositions.length === 0 && symExternal.length === 0 && (
                    <tr className="bg-[#18191d]/90 hover:bg-[#1e2026] transition-colors text-xs font-mono">
                      <td colSpan={6} className="py-2 pl-9 pr-4">
                        <div className="flex items-center justify-between gap-4">
                          <div className="flex flex-wrap items-center gap-6">
                            <span
                              className={`px-2 py-0.5 rounded font-extrabold text-[11px] tabular-nums ${
                                sym.trend === 1
                                  ? 'bg-[#3b82f6] text-white'
                                  : 'bg-rose-600 text-white'
                              }`}
                            >
                              {sym.trend === 1 ? `+${sizing.lot1Size}` : `-${sizing.lot1Size}`}
                            </span>

                            <div className="flex items-center gap-2">
                              <span className="text-[#8e929c] font-sans">Entry</span>
                              <strong className="text-white tabular-nums">
                                {fmtPrice(sym.trend === 1 ? sym.buy1Stop || ask : sym.sell1Stop || bid, sym.tick)}
                              </strong>
                            </div>

                            <div className="flex items-center gap-2">
                              <span className="text-[#8e929c] font-sans">P&amp;L</span>
                              <strong className="text-[#3b82f6] tabular-nums">+$0.00</strong>
                            </div>

                            <div className="hidden md:flex items-center gap-3 text-[11px] text-[#8e929c]">
                              <span>
                                Script:{' '}
                                <strong className={sym.config.autoMode ? 'text-emerald-400' : 'text-[#d4a373]'}>
                                  {sym.config.autoMode
                                    ? `AUTO RUNNING (${sym.config.useSupertrend ? 'Renko + ST' : '2-Brick Renko'})`
                                    : 'MANUAL STANDBY'}
                                </strong>
                              </span>
                              <span>
                                State:{' '}
                                <strong className="text-slate-300">
                                  {sym.isQualified
                                    ? `QUALIFIED (${sym.trend === 1 ? '2G LONG' : '2R SHORT'})`
                                    : `WAITING (${sym.trend === 1 ? `${sym.greenRun || 1}G/2` : `${sym.redRun || 1}R/2`})`}
                                </strong>
                              </span>
                              {sizing.specsValid && (
                                <span>
                                  Capital.com Req Margin (2-Lot):{' '}
                                  <strong className="text-slate-300">
                                    ${((sizing.lot1Size + sizing.lot2Size) * sizing.requiredMarginPerUnitUsd).toFixed(2)} ({sizing.marginFactorPct}%)
                                  </strong>
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => onSelectInstrumentForChart && onSelectInstrumentForChart(epic)}
                              className="px-3.5 py-1 rounded bg-[#352a21] hover:bg-[#46372b] text-[#d4a373] font-sans font-semibold text-xs transition cursor-pointer"
                            >
                              Edit
                            </button>
                            {sym.config.autoMode && (
                              <button
                                type="button"
                                onClick={() => onSwitchExecutionMode && void onSwitchExecutionMode(epic, false)}
                                title={`Stop AUTO script on ${epic} (Switch to MANUAL)`}
                                className="w-5 h-5 rounded-full bg-[#3a3d45] hover:bg-rose-600 text-[#18191d] hover:text-white flex items-center justify-center transition cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5 stroke-[2.5]" />
                              </button>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Clean AUTO Mode Confirmation Modal */}
      {confirmAutoEpic && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
          <div className="bg-[#16181d] border border-emerald-500/50 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4 font-mono text-xs text-slate-200">
            <div className="flex items-center justify-between border-b border-[#262930] pb-2.5">
              <span className="text-sm font-extrabold text-white">
                Activate AUTO Mode ({confirmAutoEpic})
              </span>
              <button
                type="button"
                onClick={() => setConfirmAutoEpic(null)}
                className="text-slate-400 hover:text-white"
              >
                ✕
              </button>
            </div>
            <p className="text-slate-300 leading-relaxed">
              Auto mode will be activated for <strong className="text-emerald-400">{confirmAutoEpic}</strong>. Please confirm to enable autonomous Renko strategy execution.
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#262930]">
              <button
                type="button"
                onClick={() => setConfirmAutoEpic(null)}
                className="px-3.5 py-1.5 rounded-lg bg-[#262930] hover:bg-[#323640] text-slate-300 font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = confirmAutoEpic;
                  setConfirmAutoEpic(null);
                  if (onSwitchExecutionMode) {
                    await onSwitchExecutionMode(target, true);
                  }
                  setStatusNotice({
                    ok: true,
                    text: `AUTO mode is activated for ${target}.`,
                  });
                }}
                className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold shadow cursor-pointer"
              >
                Confirm AUTO Mode
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Position Stop Loss / Take Profit Modal */}
      {editModalTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
          <div className="bg-[#16181d] border border-[#352a21] rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4 font-mono text-xs text-slate-200">
            <div className="flex items-center justify-between border-b border-[#262930] pb-2.5">
              <span className="text-sm font-extrabold text-white">
                Edit {editModalTarget.epic} ({editModalTarget.direction} {editModalTarget.size})
              </span>
              <button
                type="button"
                onClick={() => setEditModalTarget(null)}
                className="text-slate-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-rose-300 mb-1">Stop Loss Price</label>
                <input
                  type="number"
                  step={symbols[editModalTarget.epic]?.tick || 0.01}
                  value={editSlInput}
                  onChange={e => setEditSlInput(e.target.value)}
                  placeholder="None"
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#0d0f13] border border-rose-500/50 text-white font-bold"
                />
              </div>
              <div>
                <label className="block text-[11px] text-emerald-300 mb-1">Take Profit Price</label>
                <input
                  type="number"
                  step={symbols[editModalTarget.epic]?.tick || 0.01}
                  value={editTpInput}
                  onChange={e => setEditTpInput(e.target.value)}
                  placeholder="None"
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#0d0f13] border border-emerald-500/50 text-white font-bold"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[#262930]">
              <button
                type="button"
                onClick={() => {
                  const ep = editModalTarget.epic;
                  setEditModalTarget(null);
                  if (onSelectInstrumentForChart) onSelectInstrumentForChart(ep);
                }}
                className="text-[#d4a373] hover:underline font-bold cursor-pointer"
              >
                Open on Chart →
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditModalTarget(null)}
                  className="px-3 py-1.5 rounded-lg bg-[#262930] hover:bg-[#323640] text-slate-300 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busyKey === `edit-${editModalTarget.id}`}
                  onClick={() => void handleSavePositionLevels()}
                  className="px-4 py-1.5 rounded-lg bg-[#c68b59] hover:bg-[#d4a373] text-slate-950 font-extrabold cursor-pointer"
                >
                  Save Levels
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
