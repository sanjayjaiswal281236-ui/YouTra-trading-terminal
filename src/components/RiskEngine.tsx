import React, { useState, useEffect } from 'react';
import {
  RiskCalculationResult,
  SymbolMarket,
  SymbolEpic,
  PortfolioAccount,
  PortfolioRiskSummary,
} from '../types/trading';
import {
  Zap,
  Calculator,
  ShieldAlert,
  CheckCircle2,
  Sliders,
  Plus,
  RefreshCw,
  HelpCircle,
  Layers,
} from 'lucide-react';
import { PortfolioRiskBacktest } from './PortfolioRiskBacktest';
import { apiFetch } from '../utils/nativeBridge';

interface RiskEngineProps {
  symbols: Record<string, SymbolMarket>;
  portfolios: PortfolioAccount[];
  portfolioRiskSummary?: PortfolioRiskSummary | null;
  onDeployPackage?: (epic: SymbolEpic, direction: 'BUY' | 'SELL', lot1MarginPct?: number, lot2MarginPct?: number) => Promise<void>;
}

export const RiskEngine: React.FC<RiskEngineProps> = ({ symbols, portfolios, portfolioRiskSummary = null, onDeployPackage }) => {
  const [subView, setSubView] = useState<'calculator' | 'backtest'>('calculator');
  const [epic, setEpic] = useState<SymbolEpic>('BTCUSD');
  const activeSym = symbols[epic] || symbols['BTCUSD'] || Object.values(symbols)[0];
  const brokerLev = activeSym?.brokerSpecs?.effectiveLeverage || 0;
  const brokerMarginPct = activeSym?.brokerSpecs?.marginFactorPct || (brokerLev > 0 ? Number((100 / brokerLev).toFixed(2)) : 0);

  const [leverage, setLeverage] = useState<number>(brokerLev > 0 ? brokerLev : 0);
  const [orderTab, setOrderTab] = useState<'Limit' | 'Market' | 'Maker Only'>('Market');
  const [selectedPctPreset, setSelectedPctPreset] = useState<number>(1);
  const [customMarginPct, setCustomMarginPct] = useState<string>('1');
  const [showBracketTpSl, setShowBracketTpSl] = useState<boolean>(true);

  const liveAcctEquity = portfolios.length > 0 && portfolios[0].equity > 0 ? portfolios[0].equity : 0;
  const liveAcctAvail = portfolios.length > 0 && portfolios[0].availableMargin >= 0 ? portfolios[0].availableMargin : 0;
  const liveMaxCapUsd = portfolios.length > 0 && (portfolios[0].maxMarginAllocationUsd ?? 0) > 0 ? portfolios[0].maxMarginAllocationUsd! : 100;

  const [equity, setEquity] = useState<number>(liveAcctEquity);
  const [availableMargin, setAvailableMargin] = useState<number>(liveAcctAvail);
  const [manualOverrideFunds, setManualOverrideFunds] = useState<boolean>(false);
  const [riskPercent, setRiskPercent] = useState<number>(1.0);
  const [maxMarginAllocationUsd, setMaxMarginAllocationUsd] = useState<number>(liveMaxCapUsd);
  const [savingCap, setSavingCap] = useState<boolean>(false);
  const [sizingMode, setSizingMode] = useState<'approved_2leg_risk' | 'percent_risk' | 'percent_capital'>('percent_capital');

  useEffect(() => {
    if (brokerLev > 0) {
      setLeverage(brokerLev);
    }
  }, [epic, brokerLev]);

  useEffect(() => {
    if (!manualOverrideFunds && portfolios.length > 0) {
      setEquity(portfolios[0].equity || 0);
      setAvailableMargin(portfolios[0].availableMargin ?? portfolios[0].equity ?? 0);
      if ((portfolios[0].maxMarginAllocationUsd ?? 0) > 0) {
        setMaxMarginAllocationUsd(portfolios[0].maxMarginAllocationUsd!);
      }
    }
  }, [portfolios, manualOverrideFunds]);

  const livePrice = activeSym?.cmp || 0;
  const brickSize = activeSym?.brickSize || 0;
  const slDistance = Number((brickSize * 2).toFixed(2));

  const [calcResult, setCalcResult] = useState<RiskCalculationResult | null>(null);
  const [deploying, setDeploying] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    const totalMarginPct = Math.max(0.1, parseFloat(customMarginPct) || selectedPctPreset);
    const compute = async () => {
      try {
        const res = await apiFetch('/api/bot/calculate-lot', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            equity,
            availableMargin,
            leverage,
            riskPercent,
            entryPrice: livePrice,
            stopLossPrice: livePrice - slDistance,
            epic,
            mode: sizingMode,
            capitalPercent: totalMarginPct,
            maxMarginAllocationUsd,
          }),
        });
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const data = await res.json();
          if (active) {
            setCalcResult(data);
          }
        }
      } catch (err) {
        console.warn('Error calculating lot size:', err);
      }
    };
    compute();
    return () => {
      active = false;
    };
  }, [equity, availableMargin, leverage, riskPercent, livePrice, slDistance, epic, sizingMode, selectedPctPreset, customMarginPct, maxMarginAllocationUsd]);

  const handleSaveGlobalSizingSettings = async (nextCapUsd: number, nextPct?: number) => {
    setSavingCap(true);
    try {
      await apiFetch('/api/bot/sizing-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          maxMarginAllocationUsd: nextCapUsd,
          riskPercent: nextPct ?? (parseFloat(customMarginPct) || 1.0),
        }),
      });
    } finally {
      setSavingCap(false);
    }
  };

  const handlePercentageClick = (pct: number) => {
    setSelectedPctPreset(pct);
    setCustomMarginPct(String(pct));
    if (sizingMode === 'percent_risk') {
      const map: Record<number, number> = { 10: 0.25, 25: 0.5, 50: 1.0, 75: 1.75, 100: 2.5 };
      setRiskPercent(map[pct] || 1.0);
    }
  };

  const handleDirectExecute = async (direction: 'BUY' | 'SELL') => {
    if (!onDeployPackage) return;
    setDeploying(true);
    try {
      const totalPct = Math.max(0.1, parseFloat(customMarginPct) || selectedPctPreset);
      const halfPct = Number((totalPct / 2).toFixed(2));
      await onDeployPackage(epic, direction, halfPct, halfPct);
    } finally {
      setDeploying(false);
    }
  };

  const effectiveLevDisplay = calcResult?.leverage || brokerLev || leverage;
  const effectiveMarginPctDisplay =
    calcResult?.marginFactorPct || brokerMarginPct || (effectiveLevDisplay > 0 ? Number((100 / effectiveLevDisplay).toFixed(2)) : 0);

  return (
    <div className="space-y-6">
      {/* Top Banner + Sub-View Selector */}
      <div className="bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-2xl p-6 shadow-sm dark:shadow-xl flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <Zap className="w-5 h-5 text-amber-600 dark:text-amber-400" />
            Broker-Authoritative Margin, Leverage ({effectiveLevDisplay}x · {effectiveMarginPctDisplay}%) &amp; Portfolio Risk Backtester
          </h2>
          <p className="text-xs text-gray-500 dark:text-slate-400 mt-1 max-w-3xl">
            Uses live Capital.com <code className="text-blue-700 dark:text-cyan-300">/markets</code> marginFactor &amp; dealingRules per instrument,
            combined two-leg margin reservation, and isolated USD 930 historical risk model backtesting.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-gray-100 dark:bg-[#050608] border border-gray-200 dark:border-[#1f242d] rounded-lg shrink-0">
          <button
            type="button"
            onClick={() => setSubView('calculator')}
            className={`px-3.5 py-2 rounded-md text-xs font-semibold whitespace-nowrap transition-colors ${
              subView === 'calculator'
                ? 'bg-white dark:bg-[#1a1f29] text-gray-900 dark:text-white shadow-sm'
                : 'text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-slate-200'
            }`}
          >
            Live Margin &amp; Sizing
          </button>
          <button
            type="button"
            onClick={() => setSubView('backtest')}
            className={`px-3.5 py-2 rounded-md text-xs font-semibold whitespace-nowrap transition-colors ${
              subView === 'backtest'
                ? 'bg-white dark:bg-[#1a1f29] text-gray-900 dark:text-white shadow-sm'
                : 'text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-slate-200'
            }`}
          >
            Risk Backtest ($930)
          </button>
        </div>
      </div>

      {portfolioRiskSummary && (
        <div className="bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-2xl p-4 space-y-2.5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-gray-900 dark:text-white">
              Portfolio Risk Restrictions ($15/$50 Wave, 3% Daily Halt, 4% Open Risk, 80% Margin Cap): <span className="text-gray-500 dark:text-slate-400">ALL OFF (Removed)</span> · Broker Available Margin &amp; Dealing Rules: <span className="text-emerald-600 dark:text-emerald-400">ACTIVE</span>
            </span>
            <span className="font-mono text-gray-600 dark:text-slate-400">
              Open Risk Telemetry: <strong className="text-emerald-700 dark:text-emerald-400">${portfolioRiskSummary.totalOpenRiskUsd.toFixed(2)} ({portfolioRiskSummary.totalOpenRiskPct}% · Uncapped)</strong>
              {' · '}
              Margin Util Telemetry: <strong className="text-blue-700 dark:text-cyan-400">{portfolioRiskSummary.marginUtilizationPct}% (Broker Avail: ${portfolioRiskSummary.effectiveAvailableMarginUsd.toFixed(2)})</strong>
              {' · '}
              Daily UTC Telemetry: <strong className="text-gray-900 dark:text-slate-200">{portfolioRiskSummary.dailyPnlUsd >= 0 ? '+' : ''}${portfolioRiskSummary.dailyPnlUsd.toFixed(2)} (No Daily Halt)</strong>
            </span>
          </div>
          {portfolioRiskSummary.unprotectedManualExposure && (
            <div className="text-xs text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 rounded-lg px-3 py-2">
              <strong>UNPROTECTED_MANUAL_EXPOSURE:</strong>{' '}
              {portfolioRiskSummary.unprotectedManualPositions.map(m => `${m.instrument} (${m.direction} ${m.size})`).join(', ')}{' '}
              has no broker stopLevel. New autonomous entries remain blocked while manual positions stay untouched.
            </div>
          )}
          <div className="text-[11px] text-gray-500 dark:text-slate-400">
            {portfolioRiskSummary.nonGuaranteedStopNote}
          </div>
        </div>
      )}

      {subView === 'backtest' ? (
        <PortfolioRiskBacktest />
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* LEFT COLUMN (5 cols): ORDER & LOT TICKET */}
        <div className="lg:col-span-5 bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-2xl p-5 space-y-5 shadow-sm dark:shadow-2xl">
          {/* Instrument & Broker Leverage Top Row */}
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-gray-50 dark:bg-[#12161f] border border-gray-200 dark:border-[#2a3140] rounded-xl px-3.5 py-2.5 flex items-center justify-between">
              <span className="text-xs text-gray-500 dark:text-slate-400 font-medium">Instrument</span>
              <select
                value={epic}
                onChange={e => setEpic(e.target.value as SymbolEpic)}
                className="bg-transparent text-gray-900 dark:text-white font-mono font-extrabold text-sm focus:outline-none cursor-pointer"
              >
                <option value="XAUUSD" className="bg-white dark:bg-slate-900 text-gray-900 dark:text-white">XAUUSD</option>
                <option value="US100" className="bg-white dark:bg-slate-900 text-gray-900 dark:text-white">US100</option>
                <option value="ETHUSD" className="bg-white dark:bg-slate-900 text-gray-900 dark:text-white">ETHUSD</option>
                <option value="BTCUSD" className="bg-white dark:bg-slate-900 text-gray-900 dark:text-white">BTCUSD</option>
                <option value="USOIL" className="bg-white dark:bg-slate-900 text-gray-900 dark:text-white">USOIL</option>
              </select>
            </div>

            <div className="bg-gray-50 dark:bg-[#12161f] border border-gray-200 dark:border-[#2a3140] rounded-xl px-3.5 py-2.5 flex items-center justify-between">
              <span className="text-xs text-gray-500 dark:text-slate-400 font-medium">Broker Tier</span>
              <span className="text-amber-700 dark:text-amber-400 font-mono font-extrabold text-sm tabular-nums">
                {effectiveLevDisplay > 0 ? `${effectiveLevDisplay}x (${effectiveMarginPctDisplay}%)` : 'Syncing...'}
              </span>
            </div>
          </div>

          {/* Order Type Tabs: Limit | Market | Maker Only */}
          <div className="flex items-center gap-6 border-b border-gray-200 dark:border-[#1f242d] pb-2 text-xs font-semibold">
            {(['Limit', 'Market', 'Maker Only'] as const).map(tab => {
              const active = orderTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setOrderTab(tab)}
                  className={`pb-2 -mb-2.5 flex items-center gap-1 transition ${
                    active
                      ? 'text-gray-900 dark:text-white font-bold border-b-2 border-amber-500'
                      : 'text-gray-500 dark:text-slate-400 hover:text-gray-900 dark:hover:text-slate-200'
                  }`}
                >
                  <span>{tab}</span>
                  {tab === 'Maker Only' && <HelpCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />}
                </button>
              );
            })}
          </div>

          {/* Enter Percentage of Available Margin Input Box + Percentage Allocation Bar (1% | 2% | 5% | 10% | 25%) */}
          <div className="space-y-1">
            <div className="bg-gray-50 dark:bg-[#12161f] border border-gray-200 dark:border-[#2a3140] rounded-t-xl px-4 py-3 flex items-center justify-between gap-2">
              <input
                type="number"
                step="0.1"
                min="0.1"
                max="100"
                value={customMarginPct}
                onChange={e => setCustomMarginPct(e.target.value)}
                placeholder="Enter % of Available Margin"
                className="bg-transparent text-gray-900 dark:text-white font-mono text-base font-bold w-full focus:outline-none"
              />
              <span className="shrink-0 flex items-center gap-1 text-blue-700 dark:text-cyan-300 font-mono font-bold text-xs px-2.5 py-1 rounded bg-blue-50 dark:bg-cyan-500/15 border border-blue-200 dark:border-cyan-500/40">
                % Avail. Margin
              </span>
            </div>

            {/* 1% | 2% | 5% | 10% | 25% Quick Percentage Bar */}
            <div className="grid grid-cols-5 bg-gray-100 dark:bg-[#080a0f] border-x border-b border-gray-200 dark:border-[#1f242d] rounded-b-xl overflow-hidden">
              {[1, 2, 5, 10, 25].map(pct => {
                const isSelected = Number(customMarginPct) === pct;
                return (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => handlePercentageClick(pct)}
                    className={`py-2 text-xs font-mono font-bold transition ${
                      isSelected
                        ? 'bg-amber-100 dark:bg-amber-500/25 text-amber-800 dark:text-amber-300 border-b-2 border-amber-500 dark:border-amber-400'
                        : 'text-gray-600 dark:text-slate-300 hover:bg-gray-200/70 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    {pct}%
                  </button>
                );
              })}
            </div>

            {/* Allocation Breakdown Caption */}
            <div className="flex items-center justify-between text-xs font-mono text-gray-500 dark:text-slate-400 pt-1 px-1">
              <span>2-Lot Split: {(Number(customMarginPct || 10) / 2).toFixed(1)}% + {(Number(customMarginPct || 10) / 2).toFixed(1)}% Margin</span>
              <span>Est. Contracts: {calcResult ? `${calcResult.lot1} + ${calcResult.lot2}` : '—'}</span>
            </div>
          </div>

          {/* Bracket Order (+ Add TP/SL) */}
          <div className="pt-1 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-gray-700 dark:text-slate-300 border-b border-dashed border-gray-300 dark:border-slate-600 pb-0.5">
                Bracket Order (2-Lot Renko Guard)
              </span>
              <button
                type="button"
                onClick={() => setShowBracketTpSl(!showBracketTpSl)}
                className="px-3.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 dark:bg-[#1a2235] dark:hover:bg-slate-800 border border-amber-200 dark:border-slate-700 text-amber-700 dark:text-amber-400 font-mono text-xs font-bold flex items-center gap-1.5 transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{showBracketTpSl ? 'Active TP/SL' : 'Add TP/SL'}</span>
              </button>
            </div>

            {showBracketTpSl && activeSym && (
              <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-gray-50 dark:bg-[#050608] border border-gray-200 dark:border-[#1f242d] font-mono text-xs">
                <div>
                  <span className="text-[10px] text-gray-500 dark:text-slate-400 block">Auto Stop Loss (1-Rev Exit)</span>
                  <span className="text-rose-600 dark:text-rose-400 font-bold">
                    ${activeSym.trend === 1 ? activeSym.longRevExit : activeSym.shortRevExit}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-gray-500 dark:text-slate-400 block">Auto Take Profit (5 Bricks)</span>
                  <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                    ${activeSym.trend === 1 ? activeSym.longTp : activeSym.shortTp}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Funds Required & Available Margin */}
          <div className="space-y-2.5 pt-2 border-t border-gray-200 dark:border-[#1f242d] text-xs font-mono">
            <div className="flex items-center justify-between">
              <span className="text-gray-500 dark:text-slate-400 border-b border-dashed border-gray-300 dark:border-slate-600 pb-0.5 flex items-center gap-1.5">
                <span>Funds req.</span>
                <RefreshCw className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              </span>
              <span className="text-gray-900 dark:text-white font-extrabold text-sm tabular-nums">
                ~{calcResult ? calcResult.fundsRequired.toLocaleString('en-US', { minimumFractionDigits: 2 }) : '0.00'} USD
              </span>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-gray-500 dark:text-slate-400">Available Margin</span>
              <span className="text-gray-900 dark:text-white font-extrabold text-sm tabular-nums">
                {availableMargin.toLocaleString('en-US', { minimumFractionDigits: 2 })} USD
              </span>
            </div>
          </div>

          {/* Direct 2-Lot Live Execution Buttons (MANUAL Mode Only — Mutually Exclusive with AUTO) */}
          <div className="space-y-2 pt-2">
            {activeSym?.config.autoMode && (
              <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-500/40 text-[11px] font-mono text-amber-800 dark:text-amber-300">
                AUTO mode is active on <strong>{epic}</strong>. Switch {epic} to MANUAL mode to deploy manual 2-lot strategy packages (CHART trading remains active at all times).
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={deploying || Boolean(activeSym?.config.autoMode)}
                onClick={() => handleDirectExecute('BUY')}
                className="py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 disabled:opacity-45 disabled:cursor-not-allowed text-white font-mono text-xs font-extrabold shadow-sm dark:shadow-lg dark:shadow-emerald-950/50 transition"
              >
                BUY / LONG 2-LOT
              </button>
              <button
                type="button"
                disabled={deploying || Boolean(activeSym?.config.autoMode)}
                onClick={() => handleDirectExecute('SELL')}
                className="py-3 px-4 rounded-xl bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-500 hover:to-pink-500 disabled:opacity-45 disabled:cursor-not-allowed text-white font-mono text-xs font-extrabold shadow-sm dark:shadow-lg dark:shadow-rose-950/50 transition"
              >
                SELL / SHORT 2-LOT
              </button>
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN (7 cols): DYNAMIC LOT SIZING & CAPITAL RESOLUTION */}
        <div className="lg:col-span-7 bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-2xl p-6 space-y-5 shadow-sm dark:shadow-xl">
          <div className="flex items-center justify-between border-b border-gray-200 dark:border-[#1f242d] pb-3">
            <h3 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <Calculator className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
              Live Percentage-of-Capital Lot Sizing Breakdown ({epic})
            </h3>
            <span className="text-xs font-mono text-amber-700 dark:text-amber-400 font-bold">
              Live CMP: ${livePrice.toLocaleString()}
            </span>
          </div>

          {/* Sizing Model Toggle & Inputs */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs text-gray-500 dark:text-slate-400 mb-1">Sizing Mode</label>
              <select
                value={sizingMode}
                onChange={e => setSizingMode(e.target.value as 'approved_2leg_risk' | 'percent_risk' | 'percent_capital')}
                className="w-full bg-gray-50 dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] rounded-lg px-3 py-2 text-gray-900 dark:text-white font-mono text-xs font-bold"
              >
                <option value="percent_capital">MIN(1% Free Margin, Cap)</option>
                <option value="percent_risk">% Equity Risk</option>
                <option value="approved_2leg_risk">2-Leg Margin Allocation</option>
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs text-gray-500 dark:text-slate-400">Available Margin (USD)</label>
                {manualOverrideFunds && (
                  <button
                    type="button"
                    onClick={() => setManualOverrideFunds(false)}
                    className="text-[10px] font-mono text-blue-600 dark:text-cyan-400 hover:underline"
                  >
                    Reset Live
                  </button>
                )}
              </div>
              <input
                type="number"
                step="500"
                value={availableMargin}
                onChange={e => {
                  const val = parseFloat(e.target.value) || 0;
                  setManualOverrideFunds(true);
                  setEquity(val);
                  setAvailableMargin(val);
                }}
                className="w-full bg-gray-50 dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] rounded-lg px-3 py-2 text-gray-900 dark:text-white font-mono text-xs font-bold"
              />
            </div>

            <div>
              <label className="block text-xs text-gray-500 dark:text-slate-400 mb-1">Max Margin Cap (USD)</label>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  step="10"
                  min="1"
                  max="100000"
                  value={maxMarginAllocationUsd}
                  onChange={e => setMaxMarginAllocationUsd(Math.max(1, parseFloat(e.target.value) || 100))}
                  className="w-full bg-gray-50 dark:bg-[#050608] border border-blue-300 dark:border-cyan-500/50 rounded-lg px-2.5 py-2 text-blue-700 dark:text-cyan-400 font-mono text-xs font-bold"
                />
                <button
                  type="button"
                  disabled={savingCap}
                  onClick={() => handleSaveGlobalSizingSettings(maxMarginAllocationUsd)}
                  className="px-2.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-mono text-[11px] font-bold shrink-0"
                >
                  {savingCap ? '...' : 'Save'}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs text-gray-500 dark:text-slate-400 mb-1">Target Margin Allocation</label>
              <div className="w-full bg-emerald-50 dark:bg-[#050608] border border-emerald-300 dark:border-emerald-500/40 rounded-lg px-3 py-2 text-emerald-700 dark:text-emerald-400 font-mono text-xs font-extrabold">
                ${(calcResult?.targetMarginBudgetUsd ?? Math.min(availableMargin * ((parseFloat(customMarginPct) || 1) / 100), maxMarginAllocationUsd)).toFixed(2)} USD
              </div>
            </div>
          </div>

          {calcResult && (
            <div className="space-y-4">
              {/* Mathematical Resolution Card */}
              <div className="p-4 rounded-xl bg-gray-50 dark:bg-[#050608] border border-gray-200 dark:border-[#1f242d] font-mono text-xs space-y-2">
                <div className="text-[11px] text-gray-500 dark:text-slate-400 uppercase tracking-wider font-bold">
                  Real-Time 2-Lot Risk Resolution
                </div>
                <div className="flex justify-between text-gray-700 dark:text-slate-300">
                  <span>1. Live Instrument Price &amp; 23h Brick Size:</span>
                  <span className="text-gray-900 dark:text-white font-bold">
                    ${livePrice.toLocaleString()} (Brick: ${brickSize})
                  </span>
                </div>
                <div className="flex justify-between text-gray-700 dark:text-slate-300">
                  <span>2. Stop Loss Distance (2 Renko Bricks):</span>
                  <span className="text-blue-700 dark:text-cyan-400 font-bold">${calcResult.slDistance} pts</span>
                </div>
                <div className="flex justify-between text-gray-700 dark:text-slate-300">
                  <span>3. Combined 2-Leg Risk Budget (Min Lot ${calcResult.minLot2LegRiskUsd?.toFixed(2) ?? '—'}):</span>
                  <span className="text-emerald-700 dark:text-emerald-400 font-bold">${calcResult.riskCash.toFixed(2)} USD</span>
                </div>
                <div className="flex justify-between text-gray-700 dark:text-slate-300">
                  <span>4. Snapped Broker Increment ({calcResult.dealSizeIncrement}) &amp; Caps:</span>
                  <span className="text-amber-700 dark:text-amber-400 font-bold">
                    {calcResult.lot1} + {calcResult.lot2} = {calcResult.totalContracts} Lots (Util {calcResult.marginUtilizationAfterPct ?? '—'}% · OpenRisk {calcResult.openRiskAfterPct ?? '—'}%)
                  </span>
                </div>
              </div>

              {/* 3 Result Metric Boxes */}
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-emerald-50/60 dark:bg-[#050608] p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-500/30 text-center">
                  <div className="text-[10px] text-gray-500 dark:text-slate-400 uppercase font-mono">Lot 1 (Edge Stop)</div>
                  <div className="text-lg font-mono font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
                    {calcResult.lot1}
                  </div>
                  <div className="text-[10px] text-gray-500 dark:text-slate-500 font-mono">50% Allocation</div>
                </div>

                <div className="bg-blue-50/60 dark:bg-[#050608] p-3.5 rounded-xl border border-blue-200 dark:border-cyan-500/30 text-center">
                  <div className="text-[10px] text-gray-500 dark:text-slate-400 uppercase font-mono">Lot 2 (50% Limit)</div>
                  <div className="text-lg font-mono font-extrabold text-blue-700 dark:text-cyan-400 tabular-nums mt-0.5">
                    {calcResult.lot2}
                  </div>
                  <div className="text-[10px] text-gray-500 dark:text-slate-500 font-mono">50% Allocation</div>
                </div>

                <div className="bg-rose-50/60 dark:bg-[#050608] p-3.5 rounded-xl border border-rose-200 dark:border-rose-500/30 text-center">
                  <div className="text-[10px] text-gray-500 dark:text-slate-400 uppercase font-mono">Protected Max Risk</div>
                  <div className="text-lg font-mono font-extrabold text-rose-700 dark:text-rose-400 tabular-nums mt-0.5">
                    -${calcResult.maxLoss.toFixed(2)}
                  </div>
                  <div className="text-[10px] text-gray-500 dark:text-slate-500 font-mono">
                    {((calcResult.maxLoss / Math.max(1, equity)) * 100).toFixed(2)}% Equity
                  </div>
                </div>
              </div>

              {calcResult.marginValid === false ? (
                <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/40 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2.5">
                  <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                  <span>
                    Margin Check Blocked: {calcResult.reason || `Required margin ($${calcResult.fundsRequired} at ${effectiveLevDisplay}x / ${effectiveMarginPctDisplay}%) exceeds available ($${availableMargin.toLocaleString()}) or minimum size.`}{' '}
                    Combined 2-Leg Margin: <strong>${calcResult.fundsRequired.toFixed(2)}</strong> vs Available <strong>${availableMargin.toLocaleString('en-US', { minimumFractionDigits: 2 })}</strong>.
                  </span>
                </div>
              ) : (
                <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>
                    Live Margin Check Passed: Combined 2-leg required margin (${calcResult.fundsRequired.toFixed(2)} at {effectiveLevDisplay}x / {effectiveMarginPctDisplay}%) is covered by available margin (${availableMargin.toLocaleString('en-US', { minimumFractionDigits: 2 })}).
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      )}
    </div>
  );
};
