import React, { useState, useEffect } from 'react';
import { Download, Play, RefreshCw, ShieldCheck, AlertTriangle } from 'lucide-react';
import type { SymbolEpic } from '../types/trading';
import { apiFetch, downloadProtectedApiFile } from '../utils/nativeBridge';
import { formatDubaiDateTime } from '../utils/dubaiTime';

interface CollectionSymbolSummary {
  epic: SymbolEpic;
  brokerEpic: string;
  candleCount: number;
  startIso: string | null;
  endIso: string | null;
  durationDays: number;
  avgSpread: number;
  minSpread: number;
  maxSpread: number;
  medianSpread: number;
  gapCountOver30Min: number;
  pagesFetched: number;
  paginationNote: string;
}

interface PerformanceMetrics {
  label: string;
  totalSignalsQualified: number;
  rawQualifiedBarEvents?: number;
  uniqueTrendSetups?: number;
  nonOverlappingEligibleSignals?: number;
  totalWavesExecuted: number;
  wins: number;
  losses: number;
  breakeven: number;
  winRatePct: number;
  grossProfitUsd: number;
  grossLossUsd: number;
  totalSpreadSlippageUsd: number;
  totalFinancingUsd: number;
  netProfitUsd: number;
  profitFactor: number | null;
  avgWinUsd: number;
  avgLossUsd: number;
  expectancyPerWaveUsd: number;
  maxConsecutiveLosses: number;
  maxConsecutiveWins: number;
  maxDrawdownUsd: number;
  maxDrawdownPct: number;
  returnPct: number;
  endingEquityUsd: number;
  maxSimultaneousOpenRiskUsd: number;
  maxSimultaneousOpenRiskPct: number;
  peakMarginUsedUsd: number;
  peakMarginUtilizationPct: number;
  rejectedLimitPriceCount: number;
  blockedMarginCount: number;
  blockedMarginUtilizationCapCount?: number;
  blockedMinLotCount: number;
  blockedDailyLossCount: number;
  blockedOpenRiskCapCount: number;
  forcedCloseoutCount?: number;
  unfilledLeg1Count: number;
  unfilledLeg2Count: number;
  buyWaves: { count: number; wins: number; netPnlUsd: number };
  sellWaves: { count: number; wins: number; netPnlUsd: number };
  legBreakdown: Record<
    'BUY1' | 'BUY2' | 'SELL1' | 'SELL2',
    { filledCount: number; wins: number; losses: number; winRatePct: number; netPnlUsd: number }
  >;
}

interface ScenarioRunSummary {
  modelId: string;
  riskBudgetUsd: number;
  scenarioId: string;
  scenarioLabel: string;
  executionMode: 'STRICT_LIMIT_ENGINE' | 'SIGNAL_BASELINE';
  costRegime: 'BASE' | 'STRESS_2X';
  exitMode: 'RENKO_CLOSE_SOFTWARE' | 'BROKER_HARD_STOP';
  dailyLossLimitPct: number | null;
  openRiskCapPct: number | null;
  maxMarginUtilizationPct?: number | null;
  portfolio: PerformanceMetrics;
  byInstrument: Record<SymbolEpic, PerformanceMetrics>;
}

interface RiskModelReportBlock {
  modelId: string;
  label: string;
  riskBudgetUsd: number;
  riskPctOf930: number;
  strictBase: ScenarioRunSummary;
  baselineBase: ScenarioRunSummary;
  baselineStress: ScenarioRunSummary;
  protectiveScenarios: ScenarioRunSummary[];
}

interface RiskSizingFeasibilityRow {
  modelId: string;
  riskBudgetUsd: number;
  epic: SymbolEpic;
  brokerEpic: string;
  referencePrice: number;
  typicalBrickSize: number;
  combinedRiskPerUnit: number;
  snappedQtyPerLeg: number;
  minDealSize: number;
  minLot2LegRiskUsd: number;
  actualPlannedRiskUsd: number;
  fitsMinLotWithinBudget: boolean;
  effectiveLeverage: number;
  marginFactorPct: number;
  requiredMargin2LegUsd: number;
  marginPctOf930: number;
  fits930Margin: boolean;
  overallFeasible: boolean;
  note: string;
}

interface PortfolioBacktestReport {
  generatedAt: string;
  initialEquityUsd: number;
  safetyAssertions: {
    brokerOrdersPlaced: number;
    brokerOrdersModified: number;
    brokerPositionsClosed: number;
    liveSettingsModified: boolean;
    singleAccountOnly: boolean;
    instrumentsPreserved: SymbolEpic[];
  };
  collectionSummary: Record<SymbolEpic, CollectionSymbolSummary>;
  ambiguitiesAndLimitations: string[];
  riskSizingFeasibility: RiskSizingFeasibilityRow[];
  models: RiskModelReportBlock[];
  bestModelRecommendation: {
    recommendedModelId: string;
    recommendedRiskUsd: number;
    recommendedDailyLossLimitPct: number;
    recommendedOpenRiskCapPct: number;
    rationale: string[];
    warnings: string[];
  };
  exportData: {
    candlesCount: number;
    bricksCount: number;
    signalsCount: number;
    ordersCount: number;
    wavesCount: number;
    riskSizingCount: number;
    equityPointsCount: number;
  };
}

const CSV_DATASETS: Array<{ key: string; label: string }> = [
  { key: 'candles', label: '15m Candles (Bid/Ask/Spread)' },
  { key: 'renko_bricks', label: 'Reconstructed Renko Bricks' },
  { key: 'signals', label: 'Qualified Signals' },
  { key: 'orders_fills', label: 'Simulated Orders & Fills' },
  { key: 'waves', label: 'Completed Waves' },
  { key: 'risk_sizing', label: 'Risk & Sizing Matrix' },
  { key: 'equity_curves', label: 'Portfolio Equity Curves' },
];

export const PortfolioRiskBacktest: React.FC = () => {
  const [report, setReport] = useState<PortfolioBacktestReport | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [running, setRunning] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedModelId, setSelectedModelId] = useState<string>('MODEL_B');
  const [viewRegime, setViewRegime] = useState<'baselineBase' | 'strictBase' | 'baselineStress'>('baselineBase');
  const [selectedProtectiveId, setSelectedProtectiveId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const loadExisting = async () => {
      setLoading(true);
      try {
        const res = await apiFetch('/api/backtest/report', { headers: { Accept: 'application/json' } });
        if (res.ok) {
          const data = await res.json();
          if (active && data.ready && data.report) {
            setReport(data.report);
            setSelectedModelId(data.report.bestModelRecommendation?.recommendedModelId || 'MODEL_A');
          }
        }
      } catch {
        // Silent initial check
      } finally {
        if (active) setLoading(false);
      }
    };
    loadExisting();
    return () => {
      active = false;
    };
  }, []);

  const handleRunBacktest = async (forceRefresh: boolean) => {
    setRunning(true);
    setError(null);
    try {
      const res = await apiFetch('/api/backtest/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ forceRefresh, maxPagesPerSymbol: 6 }),
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.report) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setReport(data.report);
      setSelectedModelId(data.report.bestModelRecommendation?.recommendedModelId || 'MODEL_A');
    } catch (err: any) {
      setError(err?.message || 'Failed to run read-only historical backtest');
    } finally {
      setRunning(false);
    }
  };

  const activeModelBlock =
    report?.models.find(m => m.modelId === selectedModelId) || report?.models[0] || null;
  const activeScenario = activeModelBlock ? activeModelBlock[viewRegime] : null;
  const activeProtectiveScenario =
    activeModelBlock && selectedProtectiveId
      ? activeModelBlock.protectiveScenarios.find(ps => ps.scenarioId === selectedProtectiveId) || null
      : null;
  const breakdownScenario = activeProtectiveScenario || activeScenario;

  return (
    <div className="space-y-6">
      {/* Control & Safety Header */}
      <div className="bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 shadow-xs dark:shadow-none">
        <div className="space-y-1">
          <h3 className="text-base font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>Isolated Historical Backtest &amp; Risk Model Comparison (USD 930)</span>
          </h3>
          <p className="text-xs text-gray-500 dark:text-slate-400 max-w-3xl">
            Read-only Capital.com Spot CFD collection across GOLD, US100, OIL_CRUDE, BTCUSD, and ETHUSD.
            Zero live orders placed, modified, or closed · Live AUTO/MANUAL switches preserved.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={running}
            onClick={() => handleRunBacktest(false)}
            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-2 whitespace-nowrap transition-colors"
          >
            {running ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            <span>{running ? 'Collecting & Simulating...' : report ? 'Re-Run Simulation' : 'Run Read-Only Backtest'}</span>
          </button>

          {report && (
            <button
              type="button"
              disabled={running}
              onClick={() => handleRunBacktest(true)}
              className="px-4 py-2 rounded-lg bg-gray-100 hover:bg-gray-200 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-50 border border-gray-300 dark:border-slate-700 text-gray-800 dark:text-slate-200 text-xs font-medium flex items-center gap-2 whitespace-nowrap transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${running ? 'animate-spin' : ''}`} />
              <span>Refresh Capital.com History</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-500/40 text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && !report && (
        <div className="bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-xl p-8 text-center text-xs text-gray-500 dark:text-slate-400">
          Checking cached backtest report...
        </div>
      )}

      {!loading && !report && !running && (
        <div className="bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-xl p-8 text-center space-y-3">
          <p className="text-sm font-medium text-gray-800 dark:text-slate-200">
            No historical simulation loaded yet.
          </p>
          <p className="text-xs text-gray-500 dark:text-slate-400 max-w-xl mx-auto">
            Click &ldquo;Run Read-Only Backtest&rdquo; to collect historical 15-minute Bid/Ask OHLC candles from your connected Capital.com feed and evaluate Risk Models A ($10), B ($15), C ($20), and D ($50) on USD 930 starting equity.
          </p>
        </div>
      )}

      {report && (
        <>
          {/* Recommendation Banner */}
          <div className="bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-xl p-5 space-y-3 shadow-xs dark:shadow-none">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 dark:border-[#1f242d] pb-3">
              <div>
                <div className="text-xs text-gray-500 dark:text-slate-400">
                  Best Risk Model for USD {report.initialEquityUsd} Survival
                </div>
                <div className="text-lg font-bold text-gray-900 dark:text-white mt-0.5">
                  {report.bestModelRecommendation.recommendedModelId === 'NONE_ELIGIBLE'
                    ? 'NO ELIGIBLE MODEL — Strict <= 80.00% Peak Margin Cap Not Satisfied'
                    : `${report.bestModelRecommendation.recommendedModelId.replace('_', ' ')} · Max $${report.bestModelRecommendation.recommendedRiskUsd} Planned Wave Risk · Daily Limit ${report.bestModelRecommendation.recommendedDailyLossLimitPct}% · Open Cap ${report.bestModelRecommendation.recommendedOpenRiskCapPct}%`}
                </div>
              </div>
              <div className="text-xs font-mono text-gray-500 dark:text-[#a1a8b3] tabular-nums">
                Generated {formatDubaiDateTime(report.generatedAt)}
              </div>
            </div>
            <ul className="space-y-1.5 text-xs text-gray-700 dark:text-slate-300 list-disc list-inside">
              {report.bestModelRecommendation.rationale.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
            {report.bestModelRecommendation.warnings?.length > 0 && (
              <div className="pt-2 border-t border-gray-200 dark:border-[#1f242d] space-y-1">
                {report.bestModelRecommendation.warnings.map((w, idx) => (
                  <div key={idx} className="text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* CSV Downloads */}
          <div className="bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-xl p-5 space-y-3 shadow-xs dark:shadow-none">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-gray-900 dark:text-white">Downloadable Audit &amp; Simulation CSV Exports</h4>
              <span className="text-xs font-mono text-gray-500 dark:text-slate-400 tabular-nums">
                {report.exportData.candlesCount.toLocaleString()} candles · {report.exportData.bricksCount.toLocaleString()} bricks · {report.exportData.signalsCount.toLocaleString()} signals · {report.exportData.wavesCount.toLocaleString()} waves
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {CSV_DATASETS.map(ds => (
                <button
                  key={ds.key}
                  type="button"
                  onClick={() => {
                    void downloadProtectedApiFile(`/api/backtest/export/${ds.key}`, `capital_renko_${ds.key}.csv`).catch(
                      err => setError(err?.message || 'CSV export download failed')
                    );
                  }}
                  className="px-3.5 py-2 rounded-lg bg-gray-50 hover:bg-gray-100 dark:bg-[#12161f] dark:hover:bg-slate-800 border border-gray-300 dark:border-[#2a3140] text-xs font-medium text-gray-800 dark:text-slate-200 flex items-center gap-2 whitespace-nowrap transition-colors"
                >
                  <Download className="w-3.5 h-3.5 text-blue-700 dark:text-cyan-400" />
                  <span>{ds.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Model A / B / C / D Side-by-Side Table */}
          <div className="bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-xl p-5 space-y-4 shadow-xs dark:shadow-none">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <h4 className="text-sm font-semibold text-gray-900 dark:text-white">
                Combined 5-Instrument Portfolio Comparison (Starting Equity: $930.00)
              </h4>
              <div className="flex items-center gap-1 p-1 bg-gray-100 dark:bg-[#050608] border border-gray-200 dark:border-[#1f242d] rounded-lg">
                {(
                  [
                    { id: 'baselineBase', label: 'Signal Baseline (Base)' },
                    { id: 'strictBase', label: 'Strict Current LIMIT' },
                    { id: 'baselineStress', label: '2x Spread/Slippage Stress' },
                  ] as const
                ).map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setViewRegime(tab.id);
                      setSelectedProtectiveId(null);
                    }}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                      viewRegime === tab.id
                        ? 'bg-white dark:bg-slate-800 text-gray-900 dark:text-white shadow-xs dark:shadow-none'
                        : 'text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-gray-200 dark:border-[#1f242d] text-gray-500 dark:text-slate-400">
                    <th className="py-2.5 pr-4 font-medium">Risk Model</th>
                    <th className="py-2.5 px-3 text-right font-medium">Waves</th>
                    <th className="py-2.5 px-3 text-right font-medium">Win Rate</th>
                    <th className="py-2.5 px-3 text-right font-medium">Net Profit</th>
                    <th className="py-2.5 px-3 text-right font-medium">Return %</th>
                    <th className="py-2.5 px-3 text-right font-medium">Profit Factor</th>
                    <th className="py-2.5 px-3 text-right font-medium">Max DD</th>
                    <th className="py-2.5 px-3 text-right font-medium">Max Loss Streak</th>
                    <th className="py-2.5 px-3 text-right font-medium">Peak Open Risk</th>
                    <th className="py-2.5 px-3 text-right font-medium">Peak Margin</th>
                    <th className="py-2.5 pl-3 text-right font-medium">Blocked (Margin / Lot / Price)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 dark:divide-[#1f242d] font-mono tabular-nums">
                  {report.models.map(m => {
                    const p = m[viewRegime].portfolio;
                    const selected = m.modelId === selectedModelId;
                    return (
                      <tr
                        key={m.modelId}
                        onClick={() => {
                          setSelectedModelId(m.modelId);
                          setSelectedProtectiveId(null);
                        }}
                        className={`cursor-pointer transition-colors ${
                          selected ? 'bg-blue-50 dark:bg-slate-800/50' : 'hover:bg-gray-50 dark:hover:bg-slate-900/60'
                        }`}
                      >
                        <td className="py-3 pr-4 font-sans font-semibold text-gray-900 dark:text-white">
                          {m.label}
                        </td>
                        <td className="py-3 px-3 text-right text-gray-800 dark:text-slate-200">{p.totalWavesExecuted}</td>
                        <td className="py-3 px-3 text-right text-gray-800 dark:text-slate-200">{p.winRatePct}%</td>
                        <td className={`py-3 px-3 text-right font-semibold ${p.netProfitUsd >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          {p.netProfitUsd >= 0 ? '+' : ''}${p.netProfitUsd.toFixed(2)}
                        </td>
                        <td className={`py-3 px-3 text-right ${p.returnPct >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          {p.returnPct >= 0 ? '+' : ''}{p.returnPct}%
                        </td>
                        <td className="py-3 px-3 text-right text-gray-800 dark:text-slate-200">
                          {p.profitFactor !== null ? p.profitFactor.toFixed(2) : '—'}
                        </td>
                        <td className="py-3 px-3 text-right text-rose-700 dark:text-rose-300">
                          -${p.maxDrawdownUsd.toFixed(2)} ({p.maxDrawdownPct}%)
                        </td>
                        <td className="py-3 px-3 text-right text-gray-800 dark:text-slate-200">{p.maxConsecutiveLosses}</td>
                        <td className="py-3 px-3 text-right text-gray-800 dark:text-slate-200">
                          ${p.maxSimultaneousOpenRiskUsd.toFixed(0)} ({p.maxSimultaneousOpenRiskPct}%)
                        </td>
                        <td className="py-3 px-3 text-right text-amber-700 dark:text-amber-300">
                          ${p.peakMarginUsedUsd.toFixed(0)} ({p.peakMarginUtilizationPct}%)
                        </td>
                        <td className="py-3 pl-3 text-right text-gray-500 dark:text-slate-400">
                          {p.blockedMarginCount} / {p.blockedMinLotCount} / {p.rejectedLimitPriceCount}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Selected Model Per-Instrument + Protective Risk Scenarios */}
          {activeModelBlock && breakdownScenario && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Per Instrument Breakdown */}
              <div className="bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-xl p-5 space-y-3 shadow-xs dark:shadow-none">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-gray-900 dark:text-white">
                    Per-Instrument Breakdown ({activeModelBlock.modelId.replace('_', ' ')})
                  </h4>
                  <span className="text-[11px] font-mono text-blue-700 dark:text-cyan-300">
                    {breakdownScenario.scenarioLabel}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="border-b border-gray-200 dark:border-[#1f242d] text-gray-500 dark:text-slate-400">
                        <th className="py-2 pr-3 font-medium">Instrument</th>
                        <th className="py-2 px-2 text-right font-medium">Eligible / Raw Bars</th>
                        <th className="py-2 px-2 text-right font-medium">Waves</th>
                        <th className="py-2 px-2 text-right font-medium">Win %</th>
                        <th className="py-2 px-2 text-right font-medium">Net PnL</th>
                        <th className="py-2 pl-2 text-right font-medium">Max DD</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 dark:divide-[#1f242d] font-mono tabular-nums">
                      {(['XAUUSD', 'US100', 'USOIL', 'BTCUSD', 'ETHUSD'] as SymbolEpic[]).map(ep => {
                        const row = breakdownScenario.byInstrument[ep];
                        const rawEvents = row.rawQualifiedBarEvents ?? row.totalSignalsQualified;
                        return (
                          <tr key={ep}>
                            <td className="py-2.5 pr-3 font-sans font-medium text-gray-900 dark:text-white">{ep}</td>
                            <td className="py-2.5 px-2 text-right text-gray-500 dark:text-slate-400">
                              {row.totalSignalsQualified} / {rawEvents}
                            </td>
                            <td className="py-2.5 px-2 text-right text-gray-800 dark:text-slate-200">{row.totalWavesExecuted}</td>
                            <td className="py-2.5 px-2 text-right text-gray-800 dark:text-slate-200">{row.winRatePct}%</td>
                            <td className={`py-2.5 px-2 text-right font-semibold ${row.netProfitUsd >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                              {row.netProfitUsd >= 0 ? '+' : ''}${row.netProfitUsd.toFixed(2)}
                            </td>
                            <td className="py-2.5 pl-2 text-right text-rose-700 dark:text-rose-300">
                              {row.maxDrawdownPct}%
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Protective Risk Scenarios */}
              <div className="bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-xl p-5 space-y-3 shadow-xs dark:shadow-none">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-gray-900 dark:text-white">
                    Protective Guardrails ({activeModelBlock.modelId.replace('_', ' ')})
                  </h4>
                  <span className="text-[11px] text-gray-500 dark:text-slate-400">
                    Click any row to inspect 5-instrument breakdown
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="border-b border-gray-200 dark:border-[#1f242d] text-gray-500 dark:text-slate-400">
                        <th className="py-2 pr-3 font-medium">Scenario</th>
                        <th className="py-2 px-2 text-right font-medium">Waves</th>
                        <th className="py-2 px-2 text-right font-medium">Net PnL</th>
                        <th className="py-2 px-2 text-right font-medium">Max DD</th>
                        <th className="py-2 px-2 text-right font-medium">Peak Margin</th>
                        <th className="py-2 pl-2 text-right font-medium">Blocked</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 dark:divide-[#1f242d] font-mono tabular-nums">
                      {activeModelBlock.protectiveScenarios.map(ps => {
                        const isSel = selectedProtectiveId === ps.scenarioId;
                        const totalBlocked =
                          ps.portfolio.blockedDailyLossCount +
                          ps.portfolio.blockedOpenRiskCapCount +
                          (ps.portfolio.blockedMarginUtilizationCapCount ?? 0);
                        return (
                          <tr
                            key={ps.scenarioId}
                            onClick={() =>
                              setSelectedProtectiveId(isSel ? null : ps.scenarioId)
                            }
                            className={`cursor-pointer transition-colors ${
                              isSel ? 'bg-blue-50 dark:bg-slate-800/60' : 'hover:bg-gray-50 dark:hover:bg-slate-900/60'
                            }`}
                          >
                            <td className="py-2.5 pr-3 font-sans text-gray-800 dark:text-slate-200">{ps.scenarioLabel}</td>
                            <td className="py-2.5 px-2 text-right text-gray-800 dark:text-slate-200">{ps.portfolio.totalWavesExecuted}</td>
                            <td className={`py-2.5 px-2 text-right font-semibold ${ps.portfolio.netProfitUsd >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                              {ps.portfolio.netProfitUsd >= 0 ? '+' : ''}${ps.portfolio.netProfitUsd.toFixed(2)}
                            </td>
                            <td className="py-2.5 px-2 text-right text-rose-700 dark:text-rose-300">
                              {ps.portfolio.maxDrawdownPct}%
                            </td>
                            <td className="py-2.5 px-2 text-right text-amber-700 dark:text-amber-300">
                              {ps.portfolio.peakMarginUtilizationPct}%
                            </td>
                            <td className="py-2.5 pl-2 text-right text-gray-500 dark:text-slate-400">
                              {totalBlocked}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Historical Collection Coverage & Ambiguities */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-xl p-5 space-y-3 shadow-xs dark:shadow-none">
              <h4 className="text-sm font-semibold text-gray-900 dark:text-white">Capital.com Historical 15m Data Coverage</h4>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="border-b border-gray-200 dark:border-[#1f242d] text-gray-500 dark:text-slate-400">
                      <th className="py-2 pr-3 font-medium">Symbol</th>
                      <th className="py-2 px-2 text-right font-medium">Candles</th>
                      <th className="py-2 px-2 text-right font-medium">Days</th>
                      <th className="py-2 px-2 text-right font-medium">Avg Spread</th>
                      <th className="py-2 pl-2 font-medium">Range (UTC)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 dark:divide-[#1f242d] font-mono tabular-nums">
                    {(['XAUUSD', 'US100', 'USOIL', 'BTCUSD', 'ETHUSD'] as SymbolEpic[]).map(ep => {
                      const s = report.collectionSummary[ep];
                      return (
                        <tr key={ep}>
                          <td className="py-2 pr-3 font-sans font-medium text-gray-900 dark:text-white">{ep} ({s.brokerEpic})</td>
                          <td className="py-2 px-2 text-right text-gray-800 dark:text-slate-200">{s.candleCount.toLocaleString()}</td>
                          <td className="py-2 px-2 text-right text-gray-800 dark:text-slate-200">{s.durationDays}d</td>
                          <td className="py-2 px-2 text-right text-blue-700 dark:text-cyan-300">{s.avgSpread}</td>
                          <td className="py-2 pl-2 text-gray-500 dark:text-slate-400">
                            {s.startIso ? s.startIso.slice(0, 10) : '—'} to {s.endIso ? s.endIso.slice(0, 10) : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-xl p-5 space-y-3 shadow-xs dark:shadow-none">
              <h4 className="text-sm font-semibold text-gray-900 dark:text-white">Strategy Ambiguities &amp; Modeling Limitations</h4>
              <ul className="space-y-2 text-xs text-gray-700 dark:text-slate-300 leading-relaxed">
                {report.ambiguitiesAndLimitations.map((note, idx) => (
                  <li key={idx}>{note}</li>
                ))}
              </ul>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
