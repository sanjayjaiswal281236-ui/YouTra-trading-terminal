import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type {
  SymbolEpic,
  SymbolStrategyConfig,
  InstrumentBrokerSpecs,
} from './src/types/trading';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const BACKTEST_CACHE_FILE = path.join(__dirname, 'backtest_cache.json');
export const INITIAL_EQUITY_USD = 930;

export const AUTHORIZED_EPICS: SymbolEpic[] = ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'];

export interface HistoricalCandle {
  timestamp: number; // UTC epoch seconds
  isoTime: string;
  openBid: number;
  highBid: number;
  lowBid: number;
  closeBid: number;
  openAsk: number;
  highAsk: number;
  lowAsk: number;
  closeAsk: number;
  open: number;
  high: number;
  low: number;
  close: number;
  spread: number;
  confirmed: boolean;
}

export interface BacktestInstrumentSpec {
  epic: SymbolEpic;
  brokerEpic: string;
  name: string;
  currency: string;
  tick: number;
  lotSize: number;
  marginFactor: number;
  marginFactorUnit: string;
  marginFactorPct: number;
  effectiveLeverage: number;
  minDealSize: number;
  minSizeIncrement: number;
  maxDealSize: number;
  minStopOrProfitDistancePct: number;
  minStopOrProfitDistancePts: number;
  marketStatus: string;
  overnightFeeLongPct: number | null;
  overnightFeeShortPct: number | null;
  overnightFeeKnown: boolean;
  overnightFeeNote: string;
  config: SymbolStrategyConfig;
}

export interface CollectionSymbolSummary {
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

export interface HistoricalDataset {
  collectedAt: string;
  source: 'CAPITAL_COM_SPOT_CFD_API';
  accountEquityReferenceUsd: number;
  specs: Record<SymbolEpic, BacktestInstrumentSpec>;
  candles: Record<SymbolEpic, HistoricalCandle[]>;
  summaries: Record<SymbolEpic, CollectionSymbolSummary>;
  rawWarnings: string[];
}

export interface ReconstructedBrick {
  epic: SymbolEpic;
  brickIndex: number;
  timestamp: number;
  isoTime: string;
  direction: 1 | -1;
  open: number;
  close: number;
  high: number;
  low: number;
  atr23h: number;
  brickSize: number;
  greenRun: number;
  redRun: number;
  waveCount: number;
}

export interface QualificationEvent {
  id: string;
  epic: SymbolEpic;
  timestamp: number;
  isoTime: string;
  direction: 'BUY' | 'SELL';
  entryMode: 'while_holds' | 'first_crossover';
  brickIndex: number;
  atr23h: number;
  brickSize: number;
  closeMid: number;
  bid: number;
  ask: number;
  spread: number;
  leg1SetupPrice: number;
  leg2MidpointPrice: number;
  leg1TargetTp: number;
  reversalExitPrice: number;
  strictLimitValid: boolean;
  strictLimitReason: string | null;
}

export interface SimulatedOrderRecord {
  orderId: string;
  modelId: string;
  scenarioId: string;
  waveId: string;
  epic: SymbolEpic;
  leg: 'LEG1' | 'LEG2';
  direction: 'BUY' | 'SELL';
  orderType: 'LIMIT' | 'STOP_OR_MARKET_BASELINE';
  status: 'FILLED' | 'REJECTED' | 'CANCELLED_UNFILLED' | 'BLOCKED';
  createdTs: number;
  createdIso: string;
  filledTs: number | null;
  filledIso: string | null;
  requestedPrice: number;
  fillPrice: number | null;
  size: number;
  requiredMarginUsd: number;
  spreadCostUsd: number;
  slippageCostUsd: number;
  reason: string;
}

export interface SimulatedWaveRecord {
  waveId: string;
  modelId: string;
  scenarioId: string;
  epic: SymbolEpic;
  direction: 'BUY' | 'SELL';
  setupTs: number;
  setupIso: string;
  exitTs: number;
  exitIso: string;
  durationHours: number;
  frozenBrickSize: number;
  plannedRiskUsd: number;
  leg1Qty: number;
  leg2Qty: number;
  leg1EntryRequested: number;
  leg1FillPrice: number | null;
  leg1Tp: number;
  leg1ExitPrice: number | null;
  leg1ExitReason: string;
  leg1PnlNet: number;
  leg2EntryRequested: number;
  leg2FillPrice: number | null;
  leg2ExitPrice: number | null;
  leg2ExitReason: string;
  leg2PnlNet: number;
  grossPnlUsd: number;
  spreadAndSlippageCostUsd: number;
  financingCostUsd: number;
  netPnlUsd: number;
  marginUsedPeakUsd: number;
  exitReason: string;
}

export interface EquityCurvePoint {
  modelId: string;
  scenarioId: string;
  timestamp: number;
  isoTime: string;
  equity: number;
  balance: number;
  unrealizedPnl: number;
  drawdownUsd: number;
  drawdownPct: number;
  openRiskUsd: number;
  openRiskPct: number;
  marginUsedUsd: number;
  marginUtilizationPct: number;
  activeWaves: number;
}

export interface LegAggregateStats {
  filledCount: number;
  wins: number;
  losses: number;
  winRatePct: number;
  netPnlUsd: number;
}

export interface PerformanceMetrics {
  label: string;
  totalSignalsQualified: number;
  rawQualifiedBarEvents: number;
  uniqueTrendSetups: number;
  nonOverlappingEligibleSignals: number;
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
  blockedMarginUtilizationCapCount: number;
  blockedMinLotCount: number;
  blockedDailyLossCount: number;
  blockedOpenRiskCapCount: number;
  forcedCloseoutCount: number;
  unfilledLeg1Count: number;
  unfilledLeg2Count: number;
  buyWaves: { count: number; wins: number; netPnlUsd: number };
  sellWaves: { count: number; wins: number; netPnlUsd: number };
  legBreakdown: {
    BUY1: LegAggregateStats;
    BUY2: LegAggregateStats;
    SELL1: LegAggregateStats;
    SELL2: LegAggregateStats;
  };
}

export interface RiskSizingFeasibilityRow {
  modelId: string;
  riskBudgetUsd: number;
  epic: SymbolEpic;
  brokerEpic: string;
  referencePrice: number;
  typicalBrickSize: number;
  minBrickSize: number;
  maxBrickSize: number;
  slDistanceLeg1: number;
  slDistanceLeg2: number;
  combinedRiskPerUnit: number;
  rawQtyPerLeg: number;
  snappedQtyPerLeg: number;
  minDealSize: number;
  minSizeIncrement: number;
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

export interface ScenarioRunSummary {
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

export interface RiskModelReportBlock {
  modelId: string;
  label: string;
  riskBudgetUsd: number;
  riskPctOf930: number;
  strictBase: ScenarioRunSummary;
  baselineBase: ScenarioRunSummary;
  baselineStress: ScenarioRunSummary;
  protectiveScenarios: ScenarioRunSummary[];
}

export interface PortfolioBacktestReport {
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
  specs: Record<SymbolEpic, BacktestInstrumentSpec>;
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
  // Stored artifacts for CSV exports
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

export interface BacktestArtifacts {
  dataset: HistoricalDataset;
  bricksBySymbol: Record<SymbolEpic, ReconstructedBrick[]>;
  signalsBySymbol: Record<SymbolEpic, QualificationEvent[]>;
  orders: SimulatedOrderRecord[];
  waves: SimulatedWaveRecord[];
  equityCurves: EquityCurvePoint[];
  report: PortfolioBacktestReport;
}

export type ReadOnlyCapitalFetchFn = (endpoint: string) => Promise<{
  ok: boolean;
  status: number;
  data: any;
  error?: string;
}>;

export interface LiveSeedSpec {
  epic: SymbolEpic;
  brokerEpic: string;
  name: string;
  tick: number;
  config: SymbolStrategyConfig;
  brokerSpecs?: InstrumentBrokerSpecs;
}

function rnd(val: number, tick: number): number {
  if (tick <= 0) return val;
  const decimals = tick < 0.01 ? 4 : tick < 0.1 ? 2 : 1;
  return Number((Math.round(val / tick) * tick).toFixed(decimals));
}

function snapQtyToStep(rawQty: number, step: number): number {
  if (step <= 0) return rawQty;
  const steps = Math.floor(rawQty / step + 1e-9);
  return Math.round(steps * step * 10000) / 10000;
}

function computeRequiredMarginUsd(qty: number, price: number, marginFactorPct: number, lotSize: number): number {
  if (qty <= 0 || price <= 0 || marginFactorPct <= 0 || lotSize <= 0) return 0;
  return Number((qty * price * lotSize * (marginFactorPct / 100)).toFixed(2));
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function formatCapitalTimestamp(epochSec: number): string {
  const iso = new Date(epochSec * 1000).toISOString();
  return iso.slice(0, 19); // YYYY-MM-DDTHH:MM:SS (Capital.com API rejects milliseconds & Z)
}

function parseCapitalPrices(rawPrices: any[], tick: number): HistoricalCandle[] {
  const out: HistoricalCandle[] = [];
  for (const p of rawPrices) {
    if (!p?.openPrice || !p?.highPrice || !p?.lowPrice || !p?.closePrice) continue;
    const tStr = String(p.snapshotTimeUTC || p.snapshotTime || '');
    if (!tStr) continue;
    const normalized = tStr.endsWith('Z') ? tStr : `${tStr}Z`;
    const ms = new Date(normalized).getTime();
    if (!Number.isFinite(ms)) continue;
    const timestamp = Math.floor(ms / 1000);

    const openBid = Number(p.openPrice.bid);
    const highBid = Number(p.highPrice.bid);
    const lowBid = Number(p.lowPrice.bid);
    const closeBid = Number(p.closePrice.bid);
    const openAsk = Number(p.openPrice.ask);
    const highAsk = Number(p.highPrice.ask);
    const lowAsk = Number(p.lowPrice.ask);
    const closeAsk = Number(p.closePrice.ask);

    if (
      !Number.isFinite(openBid) ||
      !Number.isFinite(closeBid) ||
      !Number.isFinite(openAsk) ||
      !Number.isFinite(closeAsk) ||
      openBid <= 0 ||
      closeAsk <= 0
    ) {
      continue;
    }

    const open = rnd((openBid + openAsk) / 2, tick);
    const high = rnd((highBid + highAsk) / 2, tick);
    const low = rnd((lowBid + lowAsk) / 2, tick);
    const close = rnd((closeBid + closeAsk) / 2, tick);
    const spread = Math.max(tick, rnd(closeAsk - closeBid, tick));

    out.push({
      timestamp,
      isoTime: new Date(timestamp * 1000).toISOString(),
      openBid,
      highBid,
      lowBid,
      closeBid,
      openAsk,
      highAsk,
      lowAsk,
      closeAsk,
      open,
      high,
      low,
      close,
      spread,
      confirmed: true,
    });
  }
  return out;
}

/**
 * STRICTLY READ-ONLY Historical Spot CFD Data Collector via Capital.com REST API.
 * Never places, modifies, cancels, or closes any order or position.
 */
export async function collectHistoricalDataset(
  readOnlyCapitalFetch: ReadOnlyCapitalFetchFn,
  liveSeeds: Record<SymbolEpic, LiveSeedSpec>,
  options: { maxPagesPerSymbol?: number; useCacheIfRecentHours?: number } = {}
): Promise<HistoricalDataset> {
  const maxPages = options.maxPagesPerSymbol ?? 6; // Up to 6,000 bars (~62 days for 24x7 crypto, ~80+ days for tradfi)
  const cacheMaxAgeMs = (options.useCacheIfRecentHours ?? 4) * 3600 * 1000;

  if (cacheMaxAgeMs > 0 && fs.existsSync(BACKTEST_CACHE_FILE)) {
    try {
      const cached = JSON.parse(fs.readFileSync(BACKTEST_CACHE_FILE, 'utf-8')) as HistoricalDataset;
      const ageMs = Date.now() - new Date(cached.collectedAt).getTime();
      const hasAll = AUTHORIZED_EPICS.every(ep => Array.isArray(cached.candles?.[ep]) && cached.candles[ep].length > 100);
      if (Number.isFinite(ageMs) && ageMs < cacheMaxAgeMs && hasAll) {
        return cached;
      }
    } catch {
      // Cache corrupt/stale; collect fresh read-only dataset
    }
  }

  const rawWarnings: string[] = [];
  const specs = {} as Record<SymbolEpic, BacktestInstrumentSpec>;
  const candles = {} as Record<SymbolEpic, HistoricalCandle[]>;
  const summaries = {} as Record<SymbolEpic, CollectionSymbolSummary>;

  // 1. Query batch /markets plus per-symbol /markets/{brokerEpic} to inspect overnight fees & exact dealing rules
  const mktBatch = await readOnlyCapitalFetch('/markets?epics=GOLD,US100,OIL_CRUDE,BTCUSD,ETHUSD');
  const batchByBrokerEpic: Record<string, any> = {};
  if (mktBatch.ok && Array.isArray(mktBatch.data?.marketDetails)) {
    for (const m of mktBatch.data.marketDetails) {
      if (m?.instrument?.epic) {
        batchByBrokerEpic[m.instrument.epic] = m;
      }
    }
  } else {
    rawWarnings.push(`Batch /markets query returned HTTP ${mktBatch.status}: ${mktBatch.error || 'unknown error'}`);
  }

  for (const epic of AUTHORIZED_EPICS) {
    const seed = liveSeeds[epic];
    const bEpic = seed.brokerEpic;
    await sleep(160);
    const singleMkt = await readOnlyCapitalFetch(`/markets/${bEpic}`);
    const detail = singleMkt.ok && singleMkt.data?.instrument ? singleMkt.data : batchByBrokerEpic[bEpic];
    const inst = detail?.instrument || {};
    const rules = detail?.dealingRules || {};
    const snap = detail?.snapshot || {};

    const marginFactor = Number(inst.marginFactor ?? seed.brokerSpecs?.marginFactor ?? 0);
    const marginFactorUnit = String(inst.marginFactorUnit ?? seed.brokerSpecs?.marginFactorUnit ?? 'PERCENTAGE');
    const marginFactorPct =
      marginFactor > 0
        ? marginFactorUnit === 'PERCENTAGE'
          ? marginFactor
          : marginFactor * 100
        : seed.brokerSpecs?.marginFactorPct || 0;
    const effectiveLeverage = marginFactorPct > 0 ? Number((100 / marginFactorPct).toFixed(2)) : 0;

    const minDistRule = rules.minStopOrProfitDistance;
    const minStopOrProfitDistancePct =
      minDistRule?.unit === 'PERCENTAGE'
        ? Number(minDistRule.value || 0)
        : seed.brokerSpecs?.minStopOrProfitDistancePct || 0;
    const minStopOrProfitDistancePts =
      minDistRule?.unit !== 'PERCENTAGE'
        ? Number(minDistRule?.value || 0)
        : seed.brokerSpecs?.minStopOrProfitDistancePts || 0;

    // Inspect Capital.com overnight funding fields if exposed
    const rawLongFee =
      inst.overnightFee?.longRate ??
      inst.overnightFee?.long ??
      inst.longOvernightFee ??
      rules.overnightFee?.longRate ??
      null;
    const rawShortFee =
      inst.overnightFee?.shortRate ??
      inst.overnightFee?.short ??
      inst.shortOvernightFee ??
      rules.overnightFee?.shortRate ??
      null;
    const feeKnown = rawLongFee !== null || rawShortFee !== null;

    specs[epic] = {
      epic,
      brokerEpic: bEpic,
      name: String(inst.name || seed.name),
      currency: String(inst.currency || seed.brokerSpecs?.currency || 'USD'),
      tick: seed.tick,
      lotSize: Number(inst.lotSize || seed.brokerSpecs?.lotSize || 1),
      marginFactor,
      marginFactorUnit,
      marginFactorPct,
      effectiveLeverage,
      minDealSize: Number(rules.minDealSize?.value ?? seed.brokerSpecs?.minDealSize ?? 0.01),
      minSizeIncrement: Number(rules.minSizeIncrement?.value ?? seed.brokerSpecs?.minSizeIncrement ?? 0.01),
      maxDealSize: Number(rules.maxDealSize?.value ?? seed.brokerSpecs?.maxDealSize ?? 10000),
      minStopOrProfitDistancePct,
      minStopOrProfitDistancePts,
      marketStatus: String(snap.marketStatus || seed.brokerSpecs?.marketStatus || 'UNKNOWN'),
      overnightFeeLongPct: rawLongFee !== null ? Number(rawLongFee) : null,
      overnightFeeShortPct: rawShortFee !== null ? Number(rawShortFee) : null,
      overnightFeeKnown: feeKnown,
      overnightFeeNote: feeKnown
        ? `Capital.com API overnight rates: Long=${rawLongFee}, Short=${rawShortFee}`
        : 'Capital.com REST /markets endpoint does not expose historical daily overnight swap/financing schedules for this instrument; financing is reported separately as 0 / unavailable rather than estimated.',
      config: { ...seed.config },
    };

    // 2. Paginate backwards on GET /prices/{brokerEpic}?resolution=MINUTE_15&max=1000
    const candleMap = new Map<number, HistoricalCandle>();
    let pagesFetched = 0;
    let cursorToSec: number | null = null;
    let paginationNote = 'Completed';

    for (let page = 0; page < maxPages; page++) {
      await sleep(180);
      const query =
        cursorToSec === null
          ? `/prices/${bEpic}?resolution=MINUTE_15&max=1000`
          : `/prices/${bEpic}?resolution=MINUTE_15&max=1000&to=${encodeURIComponent(formatCapitalTimestamp(cursorToSec))}`;
      const pr = await readOnlyCapitalFetch(query);

      if (!pr.ok || !Array.isArray(pr.data?.prices)) {
        if (page === 0) {
          paginationNote = `Initial /prices failed (HTTP ${pr.status}: ${pr.error || 'no prices'})`;
          rawWarnings.push(`${epic} (${bEpic}): ${paginationNote}`);
        } else {
          paginationNote = `Stopped at page ${page + 1}: Capital.com history boundary or HTTP ${pr.status} (${pr.error || 'empty'})`;
        }
        break;
      }

      const rawPrices = pr.data.prices;
      if (rawPrices.length === 0) {
        paginationNote = `Reached oldest available Capital.com candle at page ${page}`;
        break;
      }

      let parsed = parseCapitalPrices(rawPrices, seed.tick);
      // On the latest page (page 0), exclude the very last forming 15m candle strictly
      if (page === 0 && parsed.length > 1) {
        parsed = parsed.slice(0, -1);
      }

      if (parsed.length === 0) {
        paginationNote = `No valid OHLC bid/ask bars parsed on page ${page + 1}`;
        break;
      }

      let addedThisPage = 0;
      let earliestSec = Number.MAX_SAFE_INTEGER;
      for (const bar of parsed) {
        if (bar.timestamp < earliestSec) earliestSec = bar.timestamp;
        if (!candleMap.has(bar.timestamp)) {
          candleMap.set(bar.timestamp, bar);
          addedThisPage += 1;
        }
      }

      pagesFetched += 1;
      if (addedThisPage === 0 || !Number.isFinite(earliestSec) || earliestSec === Number.MAX_SAFE_INTEGER) {
        paginationNote = `No earlier candles beyond ${new Date(earliestSec * 1000).toISOString()}`;
        break;
      }

      // Move cursor 1 second prior to earliest timestamp received
      cursorToSec = earliestSec - 1;
      if (rawPrices.length < 100) {
        paginationNote = `Reached end of Capital.com available 15m archive (${candleMap.size} bars)`;
        break;
      }
    }

    const sortedCandles = Array.from(candleMap.values()).sort((a, b) => a.timestamp - b.timestamp);
    candles[epic] = sortedCandles;

    const spreads = sortedCandles.map(c => c.spread).sort((a, b) => a - b);
    let gapCountOver30Min = 0;
    for (let i = 1; i < sortedCandles.length; i++) {
      if (sortedCandles[i].timestamp - sortedCandles[i - 1].timestamp > 1800) {
        gapCountOver30Min += 1;
      }
    }

    const startIso = sortedCandles.length > 0 ? sortedCandles[0].isoTime : null;
    const endIso = sortedCandles.length > 0 ? sortedCandles[sortedCandles.length - 1].isoTime : null;
    const durationDays =
      sortedCandles.length > 1
        ? Number(((sortedCandles[sortedCandles.length - 1].timestamp - sortedCandles[0].timestamp) / 86400).toFixed(2))
        : 0;

    summaries[epic] = {
      epic,
      brokerEpic: bEpic,
      candleCount: sortedCandles.length,
      startIso,
      endIso,
      durationDays,
      avgSpread: spreads.length ? Number((spreads.reduce((s, v) => s + v, 0) / spreads.length).toFixed(4)) : 0,
      minSpread: spreads.length ? spreads[0] : 0,
      maxSpread: spreads.length ? spreads[spreads.length - 1] : 0,
      medianSpread: spreads.length ? spreads[Math.floor(spreads.length / 2)] : 0,
      gapCountOver30Min,
      pagesFetched,
      paginationNote,
    };
  }

  const dataset: HistoricalDataset = {
    collectedAt: new Date().toISOString(),
    source: 'CAPITAL_COM_SPOT_CFD_API',
    accountEquityReferenceUsd: INITIAL_EQUITY_USD,
    specs,
    candles,
    summaries,
    rawWarnings,
  };

  try {
    fs.writeFileSync(BACKTEST_CACHE_FILE, JSON.stringify(dataset, null, 2), 'utf-8');
  } catch {
    // Non-fatal if cache write fails
  }

  return dataset;
}

/**
 * Exact rolling 23h (1,380-minute / 92 x 15m bars) session ATR & Brick Size matching server.ts without look-ahead bias.
 * Uses trailing (atrLen + 1) * 92 finalized candles available up to index `barIdx`.
 */
function computeRollingAtrAndBrickSize(
  candles: HistoricalCandle[],
  barIdx: number,
  tick: number,
  atrLen: number,
  atrDiv: number
): { atr23h: number; brickSize: number } {
  const safeLen = Math.max(1, atrLen);
  const barsPer23h = 92; // 1,380 min / 15m cadence = 92 bars per 23-hour session
  const maxWindowBars = Math.max(barsPer23h * 2, (safeLen + 1) * barsPer23h);
  const windowStart = Math.max(0, barIdx - (maxWindowBars - 1));
  const windowSlice = candles.slice(windowStart, barIdx + 1);
  if (windowSlice.length === 0) return { atr23h: 0, brickSize: tick * 5 };

  const hasFull23hSession = windowSlice.length >= barsPer23h;
  const barsPerSession = hasFull23hSession
    ? barsPer23h
    : Math.max(8, Math.floor(windowSlice.length / Math.max(2, safeLen + 1)));
  const startOffset = hasFull23hSession ? windowSlice.length % barsPerSession : 0;
  const sessionBars: Array<{ open: number; high: number; low: number; close: number }> = [];
  for (let i = startOffset; i < windowSlice.length; i += barsPerSession) {
    const slice = windowSlice.slice(i, i + barsPerSession);
    if (!slice.length) continue;
    sessionBars.push({
      open: slice[0].open,
      high: Math.max(...slice.map(x => x.high)),
      low: Math.min(...slice.map(x => x.low)),
      close: slice[slice.length - 1].close,
    });
  }

  let atr = 0;
  let prevClose: number | null = null;
  const trs: number[] = [];

  for (const b of sessionBars) {
    const tr =
      prevClose === null
        ? b.high - b.low
        : Math.max(b.high - b.low, Math.abs(b.high - prevClose), Math.abs(b.low - prevClose));
    prevClose = b.close;
    trs.push(tr);
    if (trs.length <= safeLen) {
      atr = trs.reduce((a, v) => a + v, 0) / trs.length;
    } else {
      atr = (atr * (safeLen - 1) + tr) / safeLen;
    }
  }

  if (atr <= 0) {
    atr = Math.abs(windowSlice[windowSlice.length - 1].close * 0.018);
  }

  const atr23h = rnd(atr, tick);
  const rawBs = atr23h / Math.max(0.5, atrDiv);
  const brickSize = Math.max(tick * 5, rnd(rawBs, tick));
  return { atr23h, brickSize };
}

function validateLimitOrderHistorical(
  spec: BacktestInstrumentSpec,
  candle: HistoricalCandle,
  direction: 'BUY' | 'SELL',
  level: number,
  tp: number | null
): { valid: boolean; reason: string | null } {
  const orderLevel = rnd(level, spec.tick);
  const minDist = Math.max(
    spec.tick,
    spec.minStopOrProfitDistancePts || 0,
    spec.minStopOrProfitDistancePct ? orderLevel * (spec.minStopOrProfitDistancePct / 100) : 0
  );

  if (direction === 'BUY') {
    if (orderLevel >= candle.closeAsk || candle.closeAsk - orderLevel < minDist) {
      return {
        valid: false,
        reason: `BUY LIMIT ${orderLevel} >= Ask ${candle.closeAsk} - minDist ${rnd(minDist, spec.tick)}`,
      };
    }
    if (tp !== null && (tp <= orderLevel || tp - orderLevel < minDist)) {
      return {
        valid: false,
        reason: `BUY TP ${tp} within minDist ${rnd(minDist, spec.tick)} of entry ${orderLevel}`,
      };
    }
  } else {
    if (orderLevel <= candle.closeBid || orderLevel - candle.closeBid < minDist) {
      return {
        valid: false,
        reason: `SELL LIMIT ${orderLevel} <= Bid ${candle.closeBid} + minDist ${rnd(minDist, spec.tick)}`,
      };
    }
    if (tp !== null && (tp >= orderLevel || orderLevel - tp < minDist)) {
      return {
        valid: false,
        reason: `SELL TP ${tp} within minDist ${rnd(minDist, spec.tick)} of entry ${orderLevel}`,
      };
    }
  }

  return { valid: true, reason: null };
}

interface RenkoWalkState {
  lc: number;
  trend: 0 | 1 | -1;
  greenRun: number;
  redRun: number;
  totalBricks: number;
  waveCount: number;
  activeBrickSize: number;
  atr23h: number;
  prevTrend: 0 | 1 | -1;
  prevGreenRun: number;
  prevRedRun: number;
}

/**
 * Walk-forward Renko + Qualification reconstruction across all 5 instruments with ZERO look-ahead bias.
 * Returns the bar-by-bar confirmed brick timeline & qualification events for CSV export and portfolio replay.
 */
function reconstructWalkForwardRenko(dataset: HistoricalDataset): {
  bricksBySymbol: Record<SymbolEpic, ReconstructedBrick[]>;
  signalsBySymbol: Record<SymbolEpic, QualificationEvent[]>;
  barSnapshotsBySymbol: Record<
    SymbolEpic,
    Array<{
      candle: HistoricalCandle;
      atr23h: number;
      brickSize: number;
      lc: number;
      trend: 0 | 1 | -1;
      greenRun: number;
      redRun: number;
      totalBricks: number;
      newBrickClosed: boolean;
      qualification: QualificationEvent | null;
    }>
  >;
} {
  const bricksBySymbol = {} as Record<SymbolEpic, ReconstructedBrick[]>;
  const signalsBySymbol = {} as Record<SymbolEpic, QualificationEvent[]>;
  const barSnapshotsBySymbol = {} as Record<SymbolEpic, any[]>;

  const WARMUP_BARS = 96; // 24 hours of 15m bars before allowing first signals/trades

  for (const epic of AUTHORIZED_EPICS) {
    const candles = dataset.candles[epic] || [];
    const spec = dataset.specs[epic];
    const bricks: ReconstructedBrick[] = [];
    const signals: QualificationEvent[] = [];
    const snapshots: any[] = [];

    if (candles.length === 0) {
      bricksBySymbol[epic] = [];
      signalsBySymbol[epic] = [];
      barSnapshotsBySymbol[epic] = [];
      continue;
    }

    const initAtr = computeRollingAtrAndBrickSize(
      candles,
      Math.min(candles.length - 1, WARMUP_BARS),
      spec.tick,
      spec.config.atrLen,
      spec.config.atrDiv
    );

    const state: RenkoWalkState = {
      lc: rnd(candles[0].close, spec.tick),
      trend: 0,
      greenRun: 0,
      redRun: 0,
      totalBricks: 0,
      waveCount: 1,
      activeBrickSize: initAtr.brickSize,
      atr23h: initAtr.atr23h,
      prevTrend: 0,
      prevGreenRun: 0,
      prevRedRun: 0,
    };

    for (let i = 0; i < candles.length; i++) {
      const c = candles[i];
      if (i >= WARMUP_BARS) {
        const rolling = computeRollingAtrAndBrickSize(candles, i, spec.tick, spec.config.atrLen, spec.config.atrDiv);
        state.atr23h = rolling.atr23h;
        // Update non-frozen brickSize only dynamically; active waves freeze bs inside the simulator!
        state.activeBrickSize = rolling.brickSize;
      }

      const bs = state.activeBrickSize;
      const up = c.close - state.lc;
      const dn = state.lc - c.close;
      const eps = 1e-9;
      const cnt = (x: number) => Math.floor(x / bs + eps);

      let dir: 0 | 1 | -1 = 0;
      let n = 0;
      let startLv = state.lc;

      if (state.trend === 0) {
        if (up >= bs - eps && up >= dn) {
          dir = 1;
          n = cnt(up);
          startLv = state.lc;
        } else if (dn >= bs - eps) {
          dir = -1;
          n = cnt(dn);
          startLv = state.lc;
        }
      } else if (state.trend === 1) {
        if (up >= bs - eps) {
          dir = 1;
          n = cnt(up);
          startLv = state.lc;
        } else if (dn >= 2 * bs - eps) {
          dir = -1;
          n = cnt(dn) - 1;
          startLv = state.lc - bs;
        }
      } else {
        if (dn >= bs - eps) {
          dir = -1;
          n = cnt(dn);
          startLv = state.lc;
        } else if (up >= 2 * bs - eps) {
          dir = 1;
          n = cnt(up) - 1;
          startLv = state.lc + bs;
        }
      }

      state.prevTrend = state.trend;
      state.prevGreenRun = state.greenRun;
      state.prevRedRun = state.redRun;

      let newBrickClosed = false;
      if (n > 0 && dir !== 0) {
        newBrickClosed = true;
        if (state.trend !== 0 && dir !== state.trend) {
          state.waveCount += 1;
        }
        for (let k = 0; k < n; k++) {
          const bOpen = rnd(startLv + dir * k * bs, spec.tick);
          const bClose = rnd(startLv + dir * (k + 1) * bs, spec.tick);
          state.totalBricks += 1;
          const b: ReconstructedBrick = {
            epic,
            brickIndex: state.totalBricks,
            timestamp: c.timestamp,
            isoTime: c.isoTime,
            direction: dir,
            open: bOpen,
            close: bClose,
            high: Math.max(bOpen, bClose),
            low: Math.min(bOpen, bClose),
            atr23h: state.atr23h,
            brickSize: bs,
            greenRun: dir === 1 ? state.greenRun + k + 1 : 0,
            redRun: dir === -1 ? state.redRun + k + 1 : 0,
            waveCount: state.waveCount,
          };
          bricks.push(b);
        }
        state.lc = rnd(startLv + dir * n * bs, spec.tick);
        state.trend = dir;
        if (dir === 1) {
          state.greenRun += n;
          state.redRun = 0;
        } else {
          state.redRun += n;
          state.greenRun = 0;
        }
      }

      let qualification: QualificationEvent | null = null;
      if (i >= WARMUP_BARS && newBrickClosed) {
        const gBuy = spec.config.greenBuy;
        const rSell = spec.config.redSell;
        const rExit = spec.config.redExit;
        const gCover = spec.config.greenCover;

        const isFreshCross =
          state.trend === 1
            ? state.prevTrend !== 1 || state.prevGreenRun < gBuy
            : state.prevTrend !== -1 || state.prevRedRun < rSell;

        const qualifiedLong = state.trend === 1 && state.greenRun >= gBuy;
        const qualifiedShort = state.trend === -1 && state.redRun >= rSell;

        if ((qualifiedLong || qualifiedShort) && (spec.config.entryMode === 'while_holds' || isFreshCross)) {
          const direction: 'BUY' | 'SELL' = qualifiedLong ? 'BUY' : 'SELL';
          const leg1SetupPrice = state.lc;
          const leg2MidpointPrice =
            direction === 'BUY' ? rnd(leg1SetupPrice - 0.5 * bs, spec.tick) : rnd(leg1SetupPrice + 0.5 * bs, spec.tick);
          const leg1TargetTp =
            direction === 'BUY' ? rnd(leg1SetupPrice + 5 * bs, spec.tick) : rnd(leg1SetupPrice - 5 * bs, spec.tick);
          const reversalExitPrice =
            direction === 'BUY'
              ? rnd(state.lc - (rExit + 1) * bs, spec.tick)
              : rnd(state.lc + (gCover + 1) * bs, spec.tick);
          const check = validateLimitOrderHistorical(spec, c, direction, leg1SetupPrice, leg1TargetTp);

          qualification = {
            id: `SIG-${epic}-${state.totalBricks}-${c.timestamp}`,
            epic,
            timestamp: c.timestamp,
            isoTime: c.isoTime,
            direction,
            entryMode: spec.config.entryMode,
            brickIndex: state.totalBricks,
            atr23h: state.atr23h,
            brickSize: bs,
            closeMid: c.close,
            bid: c.closeBid,
            ask: c.closeAsk,
            spread: c.spread,
            leg1SetupPrice,
            leg2MidpointPrice,
            leg1TargetTp,
            reversalExitPrice,
            strictLimitValid: check.valid,
            strictLimitReason: check.reason,
          };
          signals.push(qualification);
        }
      }

      snapshots.push({
        candle: c,
        atr23h: state.atr23h,
        brickSize: bs,
        lc: state.lc,
        trend: state.trend,
        greenRun: state.greenRun,
        redRun: state.redRun,
        totalBricks: state.totalBricks,
        newBrickClosed,
        qualification,
      });
    }

    bricksBySymbol[epic] = bricks;
    signalsBySymbol[epic] = signals;
    barSnapshotsBySymbol[epic] = snapshots;
  }

  return { bricksBySymbol, signalsBySymbol, barSnapshotsBySymbol };
}

interface SimScenarioParams {
  modelId: string;
  riskBudgetUsd: number;
  scenarioId: string;
  scenarioLabel: string;
  executionMode: 'STRICT_LIMIT_ENGINE' | 'SIGNAL_BASELINE';
  costRegime: 'BASE' | 'STRESS_2X';
  exitMode: 'RENKO_CLOSE_SOFTWARE' | 'BROKER_HARD_STOP';
  dailyLossLimitPct: number | null;
  openRiskCapPct: number | null;
  maxMarginUtilizationPct: number | null;
  gapSlippageFactor?: number;
  collectDetails?: boolean;
}

interface ActiveSimWave {
  waveId: string;
  epic: SymbolEpic;
  direction: 'BUY' | 'SELL';
  setupTs: number;
  setupIso: string;
  frozenBrickSize: number;
  plannedRiskUsd: number;
  signalKey: string;
  // Leg 1
  leg1Qty: number;
  leg1SetupPrice: number;
  leg1Status: 'WORKING' | 'FILLED' | 'TARGET_CLOSED' | 'REVERSAL_CLOSED' | 'STOPPED_OUT' | 'CANCELLED';
  leg1WorkingCreatedBarTs: number;
  leg1FillPrice: number | null;
  leg1FillTs: number | null;
  leg1Tp: number;
  leg1HardStop: number;
  leg1ExitPrice: number | null;
  leg1ExitReason: string;
  leg1SpreadSlipUsd: number;
  leg1GrossPnl: number;
  // Leg 2 (submitted ONLY on bar AFTER Leg 1 fill confirmation!)
  leg2Qty: number;
  leg2MidpointPrice: number;
  leg2Status: 'NONE' | 'WORKING' | 'FILLED' | 'REVERSAL_CLOSED' | 'STOPPED_OUT' | 'CANCELLED';
  leg2WorkingCreatedBarTs: number;
  leg2FillPrice: number | null;
  leg2FillTs: number | null;
  leg2HardStop: number;
  leg2ExitPrice: number | null;
  leg2ExitReason: string;
  leg2SpreadSlipUsd: number;
  leg2GrossPnl: number;
  financingCostUsd: number;
  marginUsedPeakUsd: number;
}

function emptyMetrics(label: string, startingEquity: number): PerformanceMetrics {
  const emptyLeg = (): LegAggregateStats => ({ filledCount: 0, wins: 0, losses: 0, winRatePct: 0, netPnlUsd: 0 });
  return {
    label,
    totalSignalsQualified: 0,
    rawQualifiedBarEvents: 0,
    uniqueTrendSetups: 0,
    nonOverlappingEligibleSignals: 0,
    totalWavesExecuted: 0,
    wins: 0,
    losses: 0,
    breakeven: 0,
    winRatePct: 0,
    grossProfitUsd: 0,
    grossLossUsd: 0,
    totalSpreadSlippageUsd: 0,
    totalFinancingUsd: 0,
    netProfitUsd: 0,
    profitFactor: null,
    avgWinUsd: 0,
    avgLossUsd: 0,
    expectancyPerWaveUsd: 0,
    maxConsecutiveLosses: 0,
    maxConsecutiveWins: 0,
    maxDrawdownUsd: 0,
    maxDrawdownPct: 0,
    returnPct: 0,
    endingEquityUsd: startingEquity,
    maxSimultaneousOpenRiskUsd: 0,
    maxSimultaneousOpenRiskPct: 0,
    peakMarginUsedUsd: 0,
    peakMarginUtilizationPct: 0,
    rejectedLimitPriceCount: 0,
    blockedMarginCount: 0,
    blockedMarginUtilizationCapCount: 0,
    blockedMinLotCount: 0,
    blockedDailyLossCount: 0,
    blockedOpenRiskCapCount: 0,
    forcedCloseoutCount: 0,
    unfilledLeg1Count: 0,
    unfilledLeg2Count: 0,
    buyWaves: { count: 0, wins: 0, netPnlUsd: 0 },
    sellWaves: { count: 0, wins: 0, netPnlUsd: 0 },
    legBreakdown: {
      BUY1: emptyLeg(),
      BUY2: emptyLeg(),
      SELL1: emptyLeg(),
      SELL2: emptyLeg(),
    },
  };
}

/**
 * Shared-Capital 5-Instrument Portfolio Simulator (Starting Equity: $930).
 * Processes all 5 instruments chronologically on one shared balance/equity/margin timeline.
 */
function runPortfolioScenario(
  dataset: HistoricalDataset,
  barSnapshotsBySymbol: Record<SymbolEpic, any[]>,
  params: SimScenarioParams
): {
  summary: ScenarioRunSummary;
  orders: SimulatedOrderRecord[];
  waves: SimulatedWaveRecord[];
  equityCurve: EquityCurvePoint[];
} {
  const orders: SimulatedOrderRecord[] = [];
  const waves: SimulatedWaveRecord[] = [];
  const equityCurve: EquityCurvePoint[] = [];

  const slippageMult = params.costRegime === 'STRESS_2X' ? 2.0 : 1.0;
  const extraSpreadMult = params.costRegime === 'STRESS_2X' ? 2.0 : 1.0; // Stress doubles effective bid/ask spread penalty

  // Index snapshots per epic by timestamp & build sorted union of all 15m timestamps
  const snapByEpicTs = {} as Record<SymbolEpic, Map<number, any>>;
  const allTimestampsSet = new Set<number>();
  for (const ep of AUTHORIZED_EPICS) {
    const m = new Map<number, any>();
    for (const snap of barSnapshotsBySymbol[ep] || []) {
      m.set(snap.candle.timestamp, snap);
      allTimestampsSet.add(snap.candle.timestamp);
    }
    snapByEpicTs[ep] = m;
  }
  const timeline = Array.from(allTimestampsSet).sort((a, b) => a - b);

  // Portfolio accounting state
  let cashBalance = INITIAL_EQUITY_USD;
  let equity = INITIAL_EQUITY_USD;
  let peakEquity = INITIAL_EQUITY_USD;
  let maxDrawdownUsd = 0;
  let maxDrawdownPct = 0;
  let maxSimultaneousOpenRiskUsd = 0;
  let maxSimultaneousOpenRiskPct = 0;
  let peakMarginUsedUsd = 0;
  let peakMarginUtilizationPct = 0;

  let currentUtcDay = '';
  let dayStartEquity = INITIAL_EQUITY_USD;
  let dailyHalted = false;

  const activeWaveByEpic: Record<SymbolEpic, ActiveSimWave | null> = {
    XAUUSD: null,
    US100: null,
    ETHUSD: null,
    BTCUSD: null,
    USOIL: null,
  };
  const consumedSignalByEpic: Record<SymbolEpic, string | null> = {
    XAUUSD: null,
    US100: null,
    ETHUSD: null,
    BTCUSD: null,
    USOIL: null,
  };
  const lastCandleByEpic: Record<SymbolEpic, HistoricalCandle | null> = {
    XAUUSD: null,
    US100: null,
    ETHUSD: null,
    BTCUSD: null,
    USOIL: null,
  };

  // Counters
  const uniqueSetupKeysByEpic = {} as Record<SymbolEpic, Set<string>>;
  const countersByEpic = {} as Record<
    SymbolEpic,
    {
      rawQualified: number;
      qualified: number;
      rejectedLimit: number;
      blockedMargin: number;
      blockedMarginCap: number;
      blockedMinLot: number;
      blockedDaily: number;
      blockedOpenRisk: number;
      forcedCloseout: number;
      unfilledLeg1: number;
      unfilledLeg2: number;
    }
  >;
  for (const ep of AUTHORIZED_EPICS) {
    uniqueSetupKeysByEpic[ep] = new Set<string>();
    countersByEpic[ep] = {
      rawQualified: 0,
      qualified: 0,
      rejectedLimit: 0,
      blockedMargin: 0,
      blockedMarginCap: 0,
      blockedMinLot: 0,
      blockedDaily: 0,
      blockedOpenRisk: 0,
      forcedCloseout: 0,
      unfilledLeg1: 0,
      unfilledLeg2: 0,
    };
  }

  let waveSeq = 0;
  let orderSeq = 0;

  const computeHalfSpreadExtra = (c: HistoricalCandle, spec: BacktestInstrumentSpec): number => {
    // Base spreads already exist in c.closeAsk - c.closeBid; stress adds 1x extra spread + slippage + gap multiplier
    const gapMult = params.gapSlippageFactor ?? 1.0;
    const baseHalfSpread = Math.max(spec.tick, c.spread / 2);
    const stressExtraHalfSpread = baseHalfSpread * (extraSpreadMult - 1);
    const slippage = Math.max(spec.tick, c.spread * 0.25) * slippageMult * gapMult;
    return stressExtraHalfSpread + slippage;
  };

  // Reserve Leg 1 + Leg 2 margin together from wave start (whenever Leg 1 is WORKING or FILLED and Leg 2 has not exited/cancelled)
  const computeMarginUsed = (): number => {
    let total = 0;
    for (const ep of AUTHORIZED_EPICS) {
      const w = activeWaveByEpic[ep];
      if (!w) continue;
      const spec = dataset.specs[ep];
      if (w.leg1Status === 'FILLED' && w.leg1FillPrice) {
        total += computeRequiredMarginUsd(w.leg1Qty, w.leg1FillPrice, spec.marginFactorPct, spec.lotSize);
      } else if (w.leg1Status === 'WORKING') {
        total += computeRequiredMarginUsd(w.leg1Qty, w.leg1SetupPrice, spec.marginFactorPct, spec.lotSize);
      }
      if (w.leg2Status === 'FILLED' && w.leg2FillPrice) {
        total += computeRequiredMarginUsd(w.leg2Qty, w.leg2FillPrice, spec.marginFactorPct, spec.lotSize);
      } else if (
        w.leg2Status === 'WORKING' ||
        (w.leg2Status === 'NONE' && (w.leg1Status === 'WORKING' || w.leg1Status === 'FILLED'))
      ) {
        total += computeRequiredMarginUsd(w.leg2Qty, w.leg2MidpointPrice, spec.marginFactorPct, spec.lotSize);
      }
    }
    return Number(total.toFixed(2));
  };

  const computeCurrentOpenRisk = (): number => {
    let total = 0;
    for (const ep of AUTHORIZED_EPICS) {
      const w = activeWaveByEpic[ep];
      if (!w) continue;
      if (
        w.leg1Status === 'FILLED' ||
        w.leg1Status === 'WORKING' ||
        w.leg2Status === 'FILLED' ||
        w.leg2Status === 'WORKING'
      ) {
        total += w.plannedRiskUsd;
      }
    }
    return Number(total.toFixed(2));
  };

  const finalizeWave = (ep: SymbolEpic, w: ActiveSimWave, exitTs: number, exitIso: string, reason: string) => {
    const leg1Net = Number((w.leg1GrossPnl - w.leg1SpreadSlipUsd).toFixed(4));
    const leg2Net = Number((w.leg2GrossPnl - w.leg2SpreadSlipUsd).toFixed(4));
    const grossTotal = Number((w.leg1GrossPnl + w.leg2GrossPnl).toFixed(4));
    const costTotal = Number((w.leg1SpreadSlipUsd + w.leg2SpreadSlipUsd).toFixed(4));
    const finTotal = Number((w.financingCostUsd || 0).toFixed(4));
    const netTotal = Number((grossTotal - costTotal - finTotal).toFixed(4));

    // Only waves where at least Leg 1 filled count as executed trades in realized PnL
    if (w.leg1FillPrice !== null) {
      cashBalance = Number((cashBalance + netTotal).toFixed(4));
      waves.push({
        waveId: w.waveId,
        modelId: params.modelId,
        scenarioId: params.scenarioId,
        epic: ep,
        direction: w.direction,
        setupTs: w.setupTs,
        setupIso: w.setupIso,
        exitTs,
        exitIso,
        durationHours: Number(((exitTs - w.setupTs) / 3600).toFixed(2)),
        frozenBrickSize: w.frozenBrickSize,
        plannedRiskUsd: w.plannedRiskUsd,
        leg1Qty: w.leg1Qty,
        leg2Qty: w.leg2Qty,
        leg1EntryRequested: w.leg1SetupPrice,
        leg1FillPrice: w.leg1FillPrice,
        leg1Tp: w.leg1Tp,
        leg1ExitPrice: w.leg1ExitPrice,
        leg1ExitReason: w.leg1ExitReason,
        leg1PnlNet: Number(leg1Net.toFixed(2)),
        leg2EntryRequested: w.leg2MidpointPrice,
        leg2FillPrice: w.leg2FillPrice,
        leg2ExitPrice: w.leg2ExitPrice,
        leg2ExitReason: w.leg2ExitReason,
        leg2PnlNet: Number(leg2Net.toFixed(2)),
        grossPnlUsd: Number(grossTotal.toFixed(2)),
        spreadAndSlippageCostUsd: Number(costTotal.toFixed(2)),
        financingCostUsd: Number(finTotal.toFixed(2)),
        netPnlUsd: Number(netTotal.toFixed(2)),
        marginUsedPeakUsd: Number(w.marginUsedPeakUsd.toFixed(2)),
        exitReason: reason,
      });
    } else {
      countersByEpic[ep].unfilledLeg1 += 1;
    }

    if (w.leg1FillPrice !== null && w.leg2FillPrice === null) {
      countersByEpic[ep].unfilledLeg2 += 1;
    }

    activeWaveByEpic[ep] = null;
  };

  for (let tIdx = 0; tIdx < timeline.length; tIdx++) {
    const ts = timeline[tIdx];
    const iso = new Date(ts * 1000).toISOString();
    const utcDay = iso.slice(0, 10);
    if (utcDay !== currentUtcDay) {
      if (currentUtcDay !== '') {
        // Apply daily Capital.com overnight financing swap (% of open notional) across UTC rollover
        for (const ep of AUTHORIZED_EPICS) {
          const w = activeWaveByEpic[ep];
          const lastC = lastCandleByEpic[ep];
          if (!w || !lastC) continue;
          const spec = dataset.specs[ep];
          const feePct = w.direction === 'BUY' ? spec.overnightFeeLongPct : spec.overnightFeeShortPct;
          if (feePct === null || !Number.isFinite(feePct)) continue;
          let openNotional = 0;
          if (w.leg1Status === 'FILLED') openNotional += w.leg1Qty * lastC.close * spec.lotSize;
          if (w.leg2Status === 'FILLED') openNotional += w.leg2Qty * lastC.close * spec.lotSize;
          if (openNotional > 0) {
            // Positive feePct = credit received -> negative cost; Negative feePct = charge paid -> positive cost
            w.financingCostUsd += Number((-openNotional * (feePct / 100)).toFixed(4));
          }
        }
      }
      currentUtcDay = utcDay;
      dayStartEquity = equity;
      dailyHalted = false;
    }

    // 1. Intrabar fills, broker TP / hard protective stop, and confirmed-bar close reversal per instrument
    for (const ep of AUTHORIZED_EPICS) {
      const snap = snapByEpicTs[ep].get(ts);
      if (!snap) continue;
      const c: HistoricalCandle = snap.candle;
      const spec = dataset.specs[ep];
      lastCandleByEpic[ep] = c;

      // Clear consumed signal lock whenever an opposite confirmed brick closes (even if wave already ended)
      if (consumedSignalByEpic[ep]) {
        const sigDir = consumedSignalByEpic[ep]!.startsWith('BUY') ? 1 : -1;
        if (snap.trend !== 0 && snap.trend !== sigDir) {
          consumedSignalByEpic[ep] = null;
        }
      }

      const w = activeWaveByEpic[ep];
      if (!w) continue;

      const extraCostPerUnit = computeHalfSpreadExtra(c, spec);

      // Determine conservative intrabar order:
      // For bullish candle (close >= open), path open -> low -> high -> close;
      // For bearish candle (close < open), path open -> high -> low -> close.
      const isBullCandle = c.close >= c.open;

      // Step A: Working Leg 1 fill check (only on bars strictly AFTER setup bar)
      if (w.leg1Status === 'WORKING' && ts > w.leg1WorkingCreatedBarTs) {
        let filled = false;
        let fillPx = w.leg1SetupPrice;
        if (w.direction === 'BUY') {
          if (c.openAsk <= w.leg1SetupPrice) {
            filled = true;
            fillPx = c.openAsk;
          } else if (c.lowAsk <= w.leg1SetupPrice) {
            filled = true;
            fillPx = w.leg1SetupPrice;
          }
        } else {
          if (c.openBid >= w.leg1SetupPrice) {
            filled = true;
            fillPx = c.openBid;
          } else if (c.highBid >= w.leg1SetupPrice) {
            filled = true;
            fillPx = w.leg1SetupPrice;
          }
        }

        if (filled) {
          w.leg1Status = 'FILLED';
          w.leg1FillPrice = rnd(fillPx, spec.tick);
          w.leg1FillTs = ts;
          // Anchor 5-brick TP to actual fill price (Audit Requirement 4)
          w.leg1Tp =
            w.direction === 'BUY'
              ? rnd(w.leg1FillPrice + 5 * w.frozenBrickSize, spec.tick)
              : rnd(w.leg1FillPrice - 5 * w.frozenBrickSize, spec.tick);
          w.leg1HardStop =
            w.direction === 'BUY'
              ? rnd(w.leg1FillPrice - 2 * w.frozenBrickSize, spec.tick)
              : rnd(w.leg1FillPrice + 2 * w.frozenBrickSize, spec.tick);
          w.leg1SpreadSlipUsd += Number((w.leg1Qty * extraCostPerUnit * spec.lotSize).toFixed(4));

          if (params.collectDetails) {
            orderSeq += 1;
            orders.push({
              orderId: `ORD-${params.modelId}-${orderSeq}`,
              modelId: params.modelId,
              scenarioId: params.scenarioId,
              waveId: w.waveId,
              epic: ep,
              leg: 'LEG1',
              direction: w.direction,
              orderType: params.executionMode === 'STRICT_LIMIT_ENGINE' ? 'LIMIT' : 'STOP_OR_MARKET_BASELINE',
              status: 'FILLED',
              createdTs: w.leg1WorkingCreatedBarTs,
              createdIso: w.setupIso,
              filledTs: ts,
              filledIso: c.isoTime,
              requestedPrice: w.leg1SetupPrice,
              fillPrice: w.leg1FillPrice,
              size: w.leg1Qty,
              requiredMarginUsd: computeRequiredMarginUsd(w.leg1Qty, w.leg1FillPrice, spec.marginFactorPct, spec.lotSize),
              spreadCostUsd: Number((w.leg1Qty * (c.spread / 2) * spec.lotSize).toFixed(4)),
              slippageCostUsd: Number((w.leg1Qty * extraCostPerUnit * spec.lotSize).toFixed(4)),
              reason: 'Leg 1 Limit Filled',
            });
          }

          // Sequential Leg 2 submission AFTER Leg 1 fill confirmation:
          // Note: Leg 2 working order becomes eligible on NEXT bar (`ts > leg1FillTs`) to respect execution latency!
          w.leg2Status = 'WORKING';
          w.leg2WorkingCreatedBarTs = ts;
          w.leg2HardStop =
            w.direction === 'BUY'
              ? rnd(w.leg2MidpointPrice - 1.5 * w.frozenBrickSize, spec.tick)
              : rnd(w.leg2MidpointPrice + 1.5 * w.frozenBrickSize, spec.tick);
        }
      }

      // Step B: Working Leg 2 fill check (only on bars strictly AFTER Leg 1 fill bar!)
      if (w.leg2Status === 'WORKING' && ts > w.leg2WorkingCreatedBarTs) {
        let filled2 = false;
        let fillPx2 = w.leg2MidpointPrice;
        if (w.direction === 'BUY') {
          if (c.openAsk <= w.leg2MidpointPrice) {
            filled2 = true;
            fillPx2 = c.openAsk;
          } else if (c.lowAsk <= w.leg2MidpointPrice) {
            filled2 = true;
            fillPx2 = w.leg2MidpointPrice;
          }
        } else {
          if (c.openBid >= w.leg2MidpointPrice) {
            filled2 = true;
            fillPx2 = c.openBid;
          } else if (c.highBid >= w.leg2MidpointPrice) {
            filled2 = true;
            fillPx2 = w.leg2MidpointPrice;
          }
        }

        if (filled2) {
          w.leg2Status = 'FILLED';
          w.leg2FillPrice = rnd(fillPx2, spec.tick);
          w.leg2FillTs = ts;
          w.leg2SpreadSlipUsd += Number((w.leg2Qty * extraCostPerUnit * spec.lotSize).toFixed(4));

          if (params.collectDetails) {
            orderSeq += 1;
            orders.push({
              orderId: `ORD-${params.modelId}-${orderSeq}`,
              modelId: params.modelId,
              scenarioId: params.scenarioId,
              waveId: w.waveId,
              epic: ep,
              leg: 'LEG2',
              direction: w.direction,
              orderType: 'LIMIT',
              status: 'FILLED',
              createdTs: w.leg2WorkingCreatedBarTs,
              createdIso: new Date(w.leg2WorkingCreatedBarTs * 1000).toISOString(),
              filledTs: ts,
              filledIso: c.isoTime,
              requestedPrice: w.leg2MidpointPrice,
              fillPrice: w.leg2FillPrice,
              size: w.leg2Qty,
              requiredMarginUsd: computeRequiredMarginUsd(w.leg2Qty, w.leg2FillPrice, spec.marginFactorPct, spec.lotSize),
              spreadCostUsd: Number((w.leg2Qty * (c.spread / 2) * spec.lotSize).toFixed(4)),
              slippageCostUsd: Number((w.leg2Qty * extraCostPerUnit * spec.lotSize).toFixed(4)),
              reason: 'Leg 2 Midpoint Limit Filled (No TP)',
            });
          }
        }
      }

      // Step C: Hard Broker Stop Loss check (ONLY when exitMode === 'BROKER_HARD_STOP')
      // Checked BEFORE TP on ambiguous same-bar touches to avoid optimistic bias!
      if (params.exitMode === 'BROKER_HARD_STOP') {
        if (w.leg1Status === 'FILLED' && w.leg1FillPrice !== null && w.leg1FillTs !== ts) {
          const hitStop1 =
            w.direction === 'BUY' ? c.lowBid <= w.leg1HardStop : c.highAsk >= w.leg1HardStop;
          if (hitStop1) {
            const exitPx =
              w.direction === 'BUY'
                ? rnd(Math.min(c.openBid, w.leg1HardStop) - extraCostPerUnit, spec.tick)
                : rnd(Math.max(c.openAsk, w.leg1HardStop) + extraCostPerUnit, spec.tick);
            w.leg1Status = 'STOPPED_OUT';
            w.leg1ExitPrice = exitPx;
            w.leg1ExitReason = 'Broker Hard Stop (2xBrick)';
            w.leg1GrossPnl =
              (w.direction === 'BUY' ? exitPx - w.leg1FillPrice : w.leg1FillPrice - exitPx) *
              w.leg1Qty *
              spec.lotSize;
          }
        }
        if (w.leg2Status === 'FILLED' && w.leg2FillPrice !== null && w.leg2FillTs !== ts) {
          const hitStop2 =
            w.direction === 'BUY' ? c.lowBid <= w.leg2HardStop : c.highAsk >= w.leg2HardStop;
          if (hitStop2) {
            const exitPx2 =
              w.direction === 'BUY'
                ? rnd(Math.min(c.openBid, w.leg2HardStop) - extraCostPerUnit, spec.tick)
                : rnd(Math.max(c.openAsk, w.leg2HardStop) + extraCostPerUnit, spec.tick);
            w.leg2Status = 'STOPPED_OUT';
            w.leg2ExitPrice = exitPx2;
            w.leg2ExitReason = 'Broker Hard Stop (1.5xBrick)';
            w.leg2GrossPnl =
              (w.direction === 'BUY' ? exitPx2 - w.leg2FillPrice : w.leg2FillPrice - exitPx2) *
              w.leg2Qty *
              spec.lotSize;
          }
        }
      }

      // Step D: Leg 1 5-Brick Broker Take Profit check (never applied on same bar if candle is adverse first unless bull/bear path allows)
      if (w.leg1Status === 'FILLED' && w.leg1FillPrice !== null) {
        const canHitTpSameBar =
          w.leg1FillTs !== ts || (w.direction === 'BUY' ? isBullCandle : !isBullCandle);
        const hitTp =
          canHitTpSameBar &&
          (w.direction === 'BUY' ? c.highBid >= w.leg1Tp : c.lowAsk <= w.leg1Tp);
        if (hitTp) {
          w.leg1Status = 'TARGET_CLOSED';
          w.leg1ExitPrice = w.leg1Tp;
          w.leg1ExitReason = '5-Brick Target TP';
          w.leg1GrossPnl =
            (w.direction === 'BUY' ? w.leg1Tp - w.leg1FillPrice : w.leg1FillPrice - w.leg1Tp) *
            w.leg1Qty *
            spec.lotSize;
        }
      }

      // If BOTH legs are terminal in BROKER_HARD_STOP mode, close wave cleanly
      if (
        params.exitMode === 'BROKER_HARD_STOP' &&
        (w.leg1Status === 'STOPPED_OUT' || w.leg1Status === 'TARGET_CLOSED') &&
        (w.leg2Status === 'STOPPED_OUT' || w.leg2Status === 'NONE' || w.leg2Status === 'WORKING')
      ) {
        if (w.leg1Status === 'STOPPED_OUT' && w.leg2Status === 'WORKING') {
          w.leg2Status = 'CANCELLED';
          w.leg2ExitReason = 'Cancelled after Leg 1 Hard Stop';
          finalizeWave(ep, w, ts, c.isoTime, 'Broker Hard Protective Stop');
          continue;
        }
        if (w.leg2Status === 'STOPPED_OUT' || (w.leg1Status === 'STOPPED_OUT' && w.leg2Status === 'NONE')) {
          finalizeWave(ep, w, ts, c.isoTime, 'Broker Hard Protective Stop');
          continue;
        }
      }

      // Step E: Confirmed 15m Bar-Close Renko Reversal Exit (1 Confirmed Opposite Brick!)
      if (snap.newBrickClosed) {
        const revConfirmed =
          w.direction === 'BUY'
            ? snap.trend === -1 && snap.redRun >= spec.config.redExit
            : snap.trend === 1 && snap.greenRun >= spec.config.greenCover;

        if (revConfirmed) {
          // Close any open filled legs at confirmed 15m close Bid/Ask + slippage; cancel any working legs
          const revExitPx =
            w.direction === 'BUY'
              ? rnd(c.closeBid - extraCostPerUnit, spec.tick)
              : rnd(c.closeAsk + extraCostPerUnit, spec.tick);

          if (w.leg1Status === 'WORKING') {
            w.leg1Status = 'CANCELLED';
            w.leg1ExitReason = 'Cancelled Unfilled on Reversal';
          } else if (w.leg1Status === 'FILLED' && w.leg1FillPrice !== null) {
            w.leg1Status = 'REVERSAL_CLOSED';
            w.leg1ExitPrice = revExitPx;
            w.leg1ExitReason = 'Confirmed 1-Brick Reversal';
            w.leg1GrossPnl =
              (w.direction === 'BUY' ? revExitPx - w.leg1FillPrice : w.leg1FillPrice - revExitPx) *
              w.leg1Qty *
              spec.lotSize;
          }

          if (w.leg2Status === 'WORKING') {
            w.leg2Status = 'CANCELLED';
            w.leg2ExitReason = 'Cancelled Unfilled on Reversal';
          } else if (w.leg2Status === 'FILLED' && w.leg2FillPrice !== null) {
            w.leg2Status = 'REVERSAL_CLOSED';
            w.leg2ExitPrice = revExitPx;
            w.leg2ExitReason = 'Confirmed 1-Brick Reversal';
            w.leg2GrossPnl =
              (w.direction === 'BUY' ? revExitPx - w.leg2FillPrice : w.leg2FillPrice - revExitPx) *
              w.leg2Qty *
              spec.lotSize;
          }

          finalizeWave(
            ep,
            w,
            ts,
            c.isoTime,
            `Confirmed ${w.direction === 'BUY' ? 'RED' : 'GREEN'} Reversal (${c.isoTime})`
          );
          continue;
        }
      }

      const waveMargin =
        (w.leg1Status === 'FILLED' && w.leg1FillPrice
          ? computeRequiredMarginUsd(w.leg1Qty, w.leg1FillPrice, spec.marginFactorPct, spec.lotSize)
          : w.leg1Status === 'WORKING'
          ? computeRequiredMarginUsd(w.leg1Qty, w.leg1SetupPrice, spec.marginFactorPct, spec.lotSize)
          : 0) +
        (w.leg2Status === 'FILLED' && w.leg2FillPrice
          ? computeRequiredMarginUsd(w.leg2Qty, w.leg2FillPrice, spec.marginFactorPct, spec.lotSize)
          : w.leg2Status === 'WORKING' ||
            (w.leg2Status === 'NONE' && (w.leg1Status === 'WORKING' || w.leg1Status === 'FILLED'))
          ? computeRequiredMarginUsd(w.leg2Qty, w.leg2MidpointPrice, spec.marginFactorPct, spec.lotSize)
          : 0);
      if (waveMargin > w.marginUsedPeakUsd) {
        w.marginUsedPeakUsd = waveMargin;
      }
    }

    // 2. Mark-to-market equity, broker 50% maintenance margin closeout & daily drawdown evaluation BEFORE evaluating new entries
    const computePortfolioUnrealizedPnl = (): number => {
      let mtm = 0;
      for (const ep of AUTHORIZED_EPICS) {
        const w = activeWaveByEpic[ep];
        const c = lastCandleByEpic[ep];
        if (!w || !c) continue;
        const spec = dataset.specs[ep];
        if (w.leg1Status === 'FILLED' && w.leg1FillPrice !== null) {
          const mkt = w.direction === 'BUY' ? c.closeBid : c.closeAsk;
          mtm +=
            (w.direction === 'BUY' ? mkt - w.leg1FillPrice : w.leg1FillPrice - mkt) * w.leg1Qty * spec.lotSize;
        }
        if (w.leg2Status === 'FILLED' && w.leg2FillPrice !== null) {
          const mkt = w.direction === 'BUY' ? c.closeBid : c.closeAsk;
          mtm +=
            (w.direction === 'BUY' ? mkt - w.leg2FillPrice : w.leg2FillPrice - mkt) * w.leg2Qty * spec.lotSize;
        }
      }
      return mtm;
    };

    let unrealizedPnl = computePortfolioUnrealizedPnl();
    equity = Number((cashBalance + unrealizedPnl).toFixed(2));

    // Broker 50% margin closeout check (only against actually filled position margin)
    let filledMarginNow = 0;
    for (const ep of AUTHORIZED_EPICS) {
      const w = activeWaveByEpic[ep];
      if (!w) continue;
      const spec = dataset.specs[ep];
      if (w.leg1Status === 'FILLED' && w.leg1FillPrice) {
        filledMarginNow += computeRequiredMarginUsd(w.leg1Qty, w.leg1FillPrice, spec.marginFactorPct, spec.lotSize);
      }
      if (w.leg2Status === 'FILLED' && w.leg2FillPrice) {
        filledMarginNow += computeRequiredMarginUsd(w.leg2Qty, w.leg2FillPrice, spec.marginFactorPct, spec.lotSize);
      }
    }
    if (filledMarginNow > 0 && equity <= 0.5 * filledMarginNow) {
      for (const ep of AUTHORIZED_EPICS) {
        const w = activeWaveByEpic[ep];
        const c = lastCandleByEpic[ep];
        if (!w || !c) continue;
        const spec = dataset.specs[ep];
        const extraCost = computeHalfSpreadExtra(c, spec);
        const exitPx =
          w.direction === 'BUY' ? rnd(c.closeBid - extraCost, spec.tick) : rnd(c.closeAsk + extraCost, spec.tick);
        if (w.leg1Status === 'WORKING') {
          w.leg1Status = 'CANCELLED';
          w.leg1ExitReason = 'Cancelled on 50% Margin Closeout';
        } else if (w.leg1Status === 'FILLED' && w.leg1FillPrice !== null) {
          w.leg1Status = 'STOPPED_OUT';
          w.leg1ExitPrice = exitPx;
          w.leg1ExitReason = 'Broker 50% Margin Closeout';
          w.leg1GrossPnl =
            (w.direction === 'BUY' ? exitPx - w.leg1FillPrice : w.leg1FillPrice - exitPx) * w.leg1Qty * spec.lotSize;
        }
        if (w.leg2Status === 'WORKING') {
          w.leg2Status = 'CANCELLED';
          w.leg2ExitReason = 'Cancelled on 50% Margin Closeout';
        } else if (w.leg2Status === 'FILLED' && w.leg2FillPrice !== null) {
          w.leg2Status = 'STOPPED_OUT';
          w.leg2ExitPrice = exitPx;
          w.leg2ExitReason = 'Broker 50% Margin Closeout';
          w.leg2GrossPnl =
            (w.direction === 'BUY' ? exitPx - w.leg2FillPrice : w.leg2FillPrice - exitPx) * w.leg2Qty * spec.lotSize;
        }
        countersByEpic[ep].forcedCloseout += 1;
        finalizeWave(ep, w, ts, iso, 'Broker 50% Margin Closeout');
      }
      unrealizedPnl = computePortfolioUnrealizedPnl();
      equity = Number((cashBalance + unrealizedPnl).toFixed(2));
    }

    if (equity > peakEquity) peakEquity = equity;
    const ddUsd = Math.max(0, Number((peakEquity - equity).toFixed(2)));
    const ddPct = peakEquity > 0 ? Number(((ddUsd / peakEquity) * 100).toFixed(2)) : 0;
    if (ddUsd > maxDrawdownUsd) maxDrawdownUsd = ddUsd;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;

    if (params.dailyLossLimitPct !== null && dayStartEquity > 0) {
      const dailyLossPct = ((dayStartEquity - equity) / dayStartEquity) * 100;
      if (dailyLossPct >= params.dailyLossLimitPct) {
        dailyHalted = true;
      }
    }

    // 3. Evaluate new qualified entry signals at bar `ts` close (across instruments)
    for (const ep of AUTHORIZED_EPICS) {
      const snap = snapByEpicTs[ep].get(ts);
      if (!snap || !snap.qualification) continue;

      const sig: QualificationEvent = snap.qualification;
      const sigKey = `${sig.direction}-${sig.brickIndex - (sig.direction === 'BUY' ? snap.greenRun : snap.redRun) + 1}`;
      countersByEpic[ep].rawQualified += 1;
      uniqueSetupKeysByEpic[ep].add(sigKey);

      if (activeWaveByEpic[ep] !== null) continue;
      if (consumedSignalByEpic[ep] === sigKey) continue;

      countersByEpic[ep].qualified += 1;
      const spec = dataset.specs[ep];

      // Strict engine LIMIT price check
      if (params.executionMode === 'STRICT_LIMIT_ENGINE' && !sig.strictLimitValid) {
        countersByEpic[ep].rejectedLimit += 1;
        if (params.collectDetails) {
          orderSeq += 1;
          orders.push({
            orderId: `ORD-${params.modelId}-${orderSeq}`,
            modelId: params.modelId,
            scenarioId: params.scenarioId,
            waveId: `REJ-${sig.id}`,
            epic: ep,
            leg: 'LEG1',
            direction: sig.direction,
            orderType: 'LIMIT',
            status: 'REJECTED',
            createdTs: ts,
            createdIso: sig.isoTime,
            filledTs: null,
            filledIso: null,
            requestedPrice: sig.leg1SetupPrice,
            fillPrice: null,
            size: 0,
            requiredMarginUsd: 0,
            spreadCostUsd: 0,
            slippageCostUsd: 0,
            reason: sig.strictLimitReason || 'INVALID_ORDER_PRICE',
          });
        }
        continue;
      }

      // Daily Loss Limit check
      if (dailyHalted) {
        countersByEpic[ep].blockedDaily += 1;
        continue;
      }

      // Calculate 2-leg wave sizing from fixed riskBudgetUsd (`Model A=$10, B=$15, C=$20, D=$50`)
      // Planned risk on Leg 1 = 2 * bs + spread; Leg 2 = 1.5 * bs + spread => 3.5 * bs + 2*spread per equal lot pair
      const bs = sig.brickSize;
      const riskPerLotPair = (3.5 * bs + 2 * sig.spread) * spec.lotSize;
      const rawQty = riskPerLotPair > 0 ? params.riskBudgetUsd / riskPerLotPair : 0;
      const qty = snapQtyToStep(rawQty, spec.minSizeIncrement);
      const minLotRiskUsd = spec.minDealSize * riskPerLotPair;

      if (qty < spec.minDealSize || minLotRiskUsd > params.riskBudgetUsd) {
        countersByEpic[ep].blockedMinLot += 1;
        if (params.collectDetails) {
          orderSeq += 1;
          orders.push({
            orderId: `ORD-${params.modelId}-${orderSeq}`,
            modelId: params.modelId,
            scenarioId: params.scenarioId,
            waveId: `BLK-MINLOT-${sig.id}`,
            epic: ep,
            leg: 'LEG1',
            direction: sig.direction,
            orderType: 'LIMIT',
            status: 'BLOCKED',
            createdTs: ts,
            createdIso: sig.isoTime,
            filledTs: null,
            filledIso: null,
            requestedPrice: sig.leg1SetupPrice,
            fillPrice: null,
            size: spec.minDealSize,
            requiredMarginUsd: 0,
            spreadCostUsd: 0,
            slippageCostUsd: 0,
            reason: `Min lot (${spec.minDealSize}) 2-leg risk $${minLotRiskUsd.toFixed(2)} exceeds $${params.riskBudgetUsd} budget`,
          });
        }
        continue;
      }

      const cappedQty = Math.min(qty, spec.maxDealSize);
      const plannedRiskUsd = Number((cappedQty * riskPerLotPair).toFixed(2));

      // Determine exact entry mode & price BEFORE open-risk and margin checks so immediate baseline fills
      // reserve margin on actual broker fill price (c.closeAsk / c.closeBid) matching live execution.
      const c: HistoricalCandle = snap.candle;
      const immediateBaselineFill =
        params.executionMode === 'SIGNAL_BASELINE' &&
        ((sig.direction === 'BUY' && c.closeAsk <= sig.leg1SetupPrice) ||
          (sig.direction === 'SELL' && c.closeBid >= sig.leg1SetupPrice) ||
          (sig.direction === 'BUY' && c.closeBid > sig.leg1SetupPrice && c.closeAsk - sig.leg1SetupPrice < bs * 0.9) ||
          (sig.direction === 'SELL' && c.closeAsk < sig.leg1SetupPrice && sig.leg1SetupPrice - c.closeBid < bs * 0.9));
      const effectiveLeg1EntryPrice = immediateBaselineFill
        ? sig.direction === 'BUY'
          ? rnd(c.closeAsk, spec.tick)
          : rnd(c.closeBid, spec.tick)
        : sig.leg1SetupPrice;

      // Open Risk Cap check (2%, 3%, 4%) — strict threshold matching live engine
      const curOpenRisk = computeCurrentOpenRisk();
      if (params.openRiskCapPct !== null && equity > 0) {
        const capUsd = equity * (params.openRiskCapPct / 100);
        const projectedOpenRiskTotal = Number((curOpenRisk + plannedRiskUsd).toFixed(2));
        const projectedOpenRiskPct = Number(((projectedOpenRiskTotal / equity) * 100).toFixed(2));
        if (projectedOpenRiskTotal > capUsd || projectedOpenRiskPct > params.openRiskCapPct) {
          countersByEpic[ep].blockedOpenRisk += 1;
          continue;
        }
      }

      // Real Capital.com Margin Check (combined 2-leg margin + strict 80% utilization cap on dynamic equity)
      const reqMargin1 = computeRequiredMarginUsd(cappedQty, effectiveLeg1EntryPrice, spec.marginFactorPct, spec.lotSize);
      const reqMargin2 = computeRequiredMarginUsd(cappedQty, sig.leg2MidpointPrice, spec.marginFactorPct, spec.lotSize);
      const totalReqMargin = Number((reqMargin1 + reqMargin2).toFixed(2));
      const currentlyUsedMargin = computeMarginUsed();
      const freeMargin = Math.max(0, Number((equity - currentlyUsedMargin).toFixed(2)));
      const projectedMarginTotal = Number((currentlyUsedMargin + totalReqMargin).toFixed(2));
      const projectedMarginUtilPct = equity > 0 ? Number(((projectedMarginTotal / equity) * 100).toFixed(2)) : 0;
      const capUtilizationLimit =
        params.maxMarginUtilizationPct !== null ? equity * (params.maxMarginUtilizationPct / 100) : equity;
      const exceedsMarginCap =
        params.maxMarginUtilizationPct !== null &&
        (projectedMarginTotal > capUtilizationLimit || projectedMarginUtilPct > params.maxMarginUtilizationPct);

      if (equity <= 0 || totalReqMargin > freeMargin || exceedsMarginCap) {
        if (exceedsMarginCap && totalReqMargin <= freeMargin) {
          countersByEpic[ep].blockedMarginCap += 1;
        } else {
          countersByEpic[ep].blockedMargin += 1;
        }
        if (params.collectDetails) {
          orderSeq += 1;
          orders.push({
            orderId: `ORD-${params.modelId}-${orderSeq}`,
            modelId: params.modelId,
            scenarioId: params.scenarioId,
            waveId: `${exceedsMarginCap ? 'BLK-MCAP' : 'BLK-MARGIN'}-${sig.id}`,
            epic: ep,
            leg: 'LEG1',
            direction: sig.direction,
            orderType: 'LIMIT',
            status: 'BLOCKED',
            createdTs: ts,
            createdIso: sig.isoTime,
            filledTs: null,
            filledIso: null,
            requestedPrice: effectiveLeg1EntryPrice,
            fillPrice: null,
            size: cappedQty,
            requiredMarginUsd: totalReqMargin,
            spreadCostUsd: 0,
            slippageCostUsd: 0,
            reason: exceedsMarginCap
              ? `2-leg projected margin $${projectedMarginTotal.toFixed(2)} (${projectedMarginUtilPct}%) exceeds ${params.maxMarginUtilizationPct}% cap ($${capUtilizationLimit.toFixed(2)})`
              : `2-leg req margin $${totalReqMargin.toFixed(2)} exceeds free margin $${freeMargin.toFixed(2)}`,
          });
        }
        continue;
      }

      // Open Wave!
      waveSeq += 1;
      const waveId = `W-${params.modelId}-${ep}-${waveSeq}`;
      consumedSignalByEpic[ep] = sigKey;

      const extraCostPerUnit = computeHalfSpreadExtra(c, spec);

      if (immediateBaselineFill) {
        const entryFillPx = effectiveLeg1EntryPrice;
        const tpFromActual =
          sig.direction === 'BUY'
            ? rnd(entryFillPx + 5 * bs, spec.tick)
            : rnd(entryFillPx - 5 * bs, spec.tick);
        const hardStop1 =
          sig.direction === 'BUY'
            ? rnd(entryFillPx - 2 * bs, spec.tick)
            : rnd(entryFillPx + 2 * bs, spec.tick);
        const hardStop2 =
          sig.direction === 'BUY'
            ? rnd(sig.leg2MidpointPrice - 1.5 * bs, spec.tick)
            : rnd(sig.leg2MidpointPrice + 1.5 * bs, spec.tick);

        activeWaveByEpic[ep] = {
          waveId,
          epic: ep,
          direction: sig.direction,
          setupTs: ts,
          setupIso: c.isoTime,
          frozenBrickSize: bs,
          plannedRiskUsd,
          signalKey: sigKey,
          leg1Qty: cappedQty,
          leg1SetupPrice: sig.leg1SetupPrice,
          leg1Status: 'FILLED',
          leg1WorkingCreatedBarTs: ts,
          leg1FillPrice: entryFillPx,
          leg1FillTs: ts,
          leg1Tp: tpFromActual,
          leg1HardStop: hardStop1,
          leg1ExitPrice: null,
          leg1ExitReason: '',
          leg1SpreadSlipUsd: Number((cappedQty * extraCostPerUnit * spec.lotSize).toFixed(4)),
          leg1GrossPnl: 0,
          leg2Qty: cappedQty,
          leg2MidpointPrice: sig.leg2MidpointPrice,
          leg2Status: 'WORKING',
          leg2WorkingCreatedBarTs: ts,
          leg2FillPrice: null,
          leg2FillTs: null,
          leg2HardStop: hardStop2,
          leg2ExitPrice: null,
          leg2ExitReason: '',
          leg2SpreadSlipUsd: 0,
          leg2GrossPnl: 0,
          financingCostUsd: 0,
          marginUsedPeakUsd: reqMargin1 + reqMargin2,
        };

        if (params.collectDetails) {
          orderSeq += 1;
          orders.push({
            orderId: `ORD-${params.modelId}-${orderSeq}`,
            modelId: params.modelId,
            scenarioId: params.scenarioId,
            waveId,
            epic: ep,
            leg: 'LEG1',
            direction: sig.direction,
            orderType: 'STOP_OR_MARKET_BASELINE',
            status: 'FILLED',
            createdTs: ts,
            createdIso: c.isoTime,
            filledTs: ts,
            filledIso: c.isoTime,
            requestedPrice: sig.leg1SetupPrice,
            fillPrice: entryFillPx,
            size: cappedQty,
            requiredMarginUsd: reqMargin1,
            spreadCostUsd: Number((cappedQty * (c.spread / 2) * spec.lotSize).toFixed(4)),
            slippageCostUsd: Number((cappedQty * extraCostPerUnit * spec.lotSize).toFixed(4)),
            reason: 'Baseline Leg 1 Entered at Brick Close Confirmation',
          });
        }
      } else {
        activeWaveByEpic[ep] = {
          waveId,
          epic: ep,
          direction: sig.direction,
          setupTs: ts,
          setupIso: c.isoTime,
          frozenBrickSize: bs,
          plannedRiskUsd,
          signalKey: sigKey,
          leg1Qty: cappedQty,
          leg1SetupPrice: sig.leg1SetupPrice,
          leg1Status: 'WORKING',
          leg1WorkingCreatedBarTs: ts,
          leg1FillPrice: null,
          leg1FillTs: null,
          leg1Tp: sig.leg1TargetTp,
          leg1HardStop:
            sig.direction === 'BUY'
              ? rnd(sig.leg1SetupPrice - 2 * bs, spec.tick)
              : rnd(sig.leg1SetupPrice + 2 * bs, spec.tick),
          leg1ExitPrice: null,
          leg1ExitReason: '',
          leg1SpreadSlipUsd: 0,
          leg1GrossPnl: 0,
          leg2Qty: cappedQty,
          leg2MidpointPrice: sig.leg2MidpointPrice,
          leg2Status: 'NONE',
          leg2WorkingCreatedBarTs: ts,
          leg2FillPrice: null,
          leg2FillTs: null,
          leg2HardStop:
            sig.direction === 'BUY'
              ? rnd(sig.leg2MidpointPrice - 1.5 * bs, spec.tick)
              : rnd(sig.leg2MidpointPrice + 1.5 * bs, spec.tick),
          leg2ExitPrice: null,
          leg2ExitReason: '',
          leg2SpreadSlipUsd: 0,
          leg2GrossPnl: 0,
          financingCostUsd: 0,
          marginUsedPeakUsd: reqMargin1 + reqMargin2,
        };
      }
    }

    // Track peak simultaneous open risk & margin utilization
    const openRiskNow = computeCurrentOpenRisk();
    const openRiskPctNow = equity > 0 ? Number(((openRiskNow / equity) * 100).toFixed(2)) : 0;
    const marginUsedNow = computeMarginUsed();
    const marginUtilPctNow = equity > 0 ? Number(((marginUsedNow / equity) * 100).toFixed(2)) : 0;

    if (openRiskNow > maxSimultaneousOpenRiskUsd) maxSimultaneousOpenRiskUsd = openRiskNow;
    if (openRiskPctNow > maxSimultaneousOpenRiskPct) maxSimultaneousOpenRiskPct = openRiskPctNow;
    if (marginUsedNow > peakMarginUsedUsd) peakMarginUsedUsd = marginUsedNow;
    if (marginUtilPctNow > peakMarginUtilizationPct) peakMarginUtilizationPct = marginUtilPctNow;

    if (params.collectDetails && (tIdx % 4 === 0 || tIdx === timeline.length - 1)) {
      const activeCount = AUTHORIZED_EPICS.filter(ep => activeWaveByEpic[ep] !== null).length;
      equityCurve.push({
        modelId: params.modelId,
        scenarioId: params.scenarioId,
        timestamp: ts,
        isoTime: iso,
        equity,
        balance: Number(cashBalance.toFixed(2)),
        unrealizedPnl: Number(unrealizedPnl.toFixed(2)),
        drawdownUsd: ddUsd,
        drawdownPct: ddPct,
        openRiskUsd: openRiskNow,
        openRiskPct: openRiskPctNow,
        marginUsedUsd: marginUsedNow,
        marginUtilizationPct: marginUtilPctNow,
        activeWaves: activeCount,
      });
    }
  }

  // Close any open waves at end of historical sample (marked "END_OF_DATASET_MTM")
  const finalTs = timeline.length > 0 ? timeline[timeline.length - 1] : Math.floor(Date.now() / 1000);
  const finalIso = new Date(finalTs * 1000).toISOString();
  for (const ep of AUTHORIZED_EPICS) {
    const w = activeWaveByEpic[ep];
    const c = lastCandleByEpic[ep];
    if (!w || !c) continue;
    const spec = dataset.specs[ep];
    const exitPx = w.direction === 'BUY' ? c.closeBid : c.closeAsk;
    if (w.leg1Status === 'FILLED' && w.leg1FillPrice !== null) {
      w.leg1ExitPrice = exitPx;
      w.leg1ExitReason = 'End of Backtest Window MTM';
      w.leg1GrossPnl =
        (w.direction === 'BUY' ? exitPx - w.leg1FillPrice : w.leg1FillPrice - exitPx) * w.leg1Qty * spec.lotSize;
    }
    if (w.leg2Status === 'FILLED' && w.leg2FillPrice !== null) {
      w.leg2ExitPrice = exitPx;
      w.leg2ExitReason = 'End of Backtest Window MTM';
      w.leg2GrossPnl =
        (w.direction === 'BUY' ? exitPx - w.leg2FillPrice : w.leg2FillPrice - exitPx) * w.leg2Qty * spec.lotSize;
    }
    finalizeWave(ep, w, finalTs, finalIso, 'End of Backtest Window MTM');
  }

  // Aggregate metrics (Portfolio + Per-Instrument)
  const computeStatsForWaves = (
    label: string,
    subset: SimulatedWaveRecord[],
    epicsIncluded: SymbolEpic[],
    usePortfolioEquityCurve: boolean
  ): PerformanceMetrics => {
    const m = emptyMetrics(label, INITIAL_EQUITY_USD);
    m.totalWavesExecuted = subset.length;

    let curConsecLoss = 0;
    let curConsecWin = 0;
    let sumWins = 0;
    let sumLosses = 0;

    let standaloneEq = INITIAL_EQUITY_USD;
    let standalonePeak = INITIAL_EQUITY_USD;
    let standaloneMaxDdUsd = 0;
    let standaloneMaxDdPct = 0;

    for (const ep of epicsIncluded) {
      const cnt = countersByEpic[ep];
      m.totalSignalsQualified += cnt.qualified;
      m.rawQualifiedBarEvents += cnt.rawQualified;
      m.uniqueTrendSetups += uniqueSetupKeysByEpic[ep].size;
      m.nonOverlappingEligibleSignals += cnt.qualified;
      m.rejectedLimitPriceCount += cnt.rejectedLimit;
      m.blockedMarginCount += cnt.blockedMargin;
      m.blockedMarginUtilizationCapCount += cnt.blockedMarginCap;
      m.blockedMinLotCount += cnt.blockedMinLot;
      m.blockedDailyLossCount += cnt.blockedDaily;
      m.blockedOpenRiskCapCount += cnt.blockedOpenRisk;
      m.forcedCloseoutCount += cnt.forcedCloseout;
      m.unfilledLeg1Count += cnt.unfilledLeg1;
      m.unfilledLeg2Count += cnt.unfilledLeg2;
    }

    const sortedWaves = [...subset].sort((a, b) => a.exitTs - b.exitTs);
    for (const w of sortedWaves) {
      m.totalSpreadSlippageUsd += w.spreadAndSlippageCostUsd;
      m.totalFinancingUsd += w.financingCostUsd;
      m.netProfitUsd += w.netPnlUsd;

      if (w.netPnlUsd > 0.005) {
        m.wins += 1;
        m.grossProfitUsd += w.netPnlUsd;
        sumWins += w.netPnlUsd;
        curConsecWin += 1;
        curConsecLoss = 0;
        if (curConsecWin > m.maxConsecutiveWins) m.maxConsecutiveWins = curConsecWin;
      } else if (w.netPnlUsd < -0.005) {
        m.losses += 1;
        m.grossLossUsd += Math.abs(w.netPnlUsd);
        sumLosses += Math.abs(w.netPnlUsd);
        curConsecLoss += 1;
        curConsecWin = 0;
        if (curConsecLoss > m.maxConsecutiveLosses) m.maxConsecutiveLosses = curConsecLoss;
      } else {
        m.breakeven += 1;
      }

      if (w.direction === 'BUY') {
        m.buyWaves.count += 1;
        if (w.netPnlUsd > 0) m.buyWaves.wins += 1;
        m.buyWaves.netPnlUsd += w.netPnlUsd;
      } else {
        m.sellWaves.count += 1;
        if (w.netPnlUsd > 0) m.sellWaves.wins += 1;
        m.sellWaves.netPnlUsd += w.netPnlUsd;
      }

      // Leg breakdown
      if (w.leg1FillPrice !== null) {
        const k1 = w.direction === 'BUY' ? 'BUY1' : 'SELL1';
        m.legBreakdown[k1].filledCount += 1;
        if (w.leg1PnlNet > 0) m.legBreakdown[k1].wins += 1;
        else if (w.leg1PnlNet < 0) m.legBreakdown[k1].losses += 1;
        m.legBreakdown[k1].netPnlUsd += w.leg1PnlNet;
      }
      if (w.leg2FillPrice !== null) {
        const k2 = w.direction === 'BUY' ? 'BUY2' : 'SELL2';
        m.legBreakdown[k2].filledCount += 1;
        if (w.leg2PnlNet > 0) m.legBreakdown[k2].wins += 1;
        else if (w.leg2PnlNet < 0) m.legBreakdown[k2].losses += 1;
        m.legBreakdown[k2].netPnlUsd += w.leg2PnlNet;
      }

      standaloneEq += w.netPnlUsd;
      if (standaloneEq > standalonePeak) standalonePeak = standaloneEq;
      const sDd = standalonePeak - standaloneEq;
      const sDdPct = standalonePeak > 0 ? (sDd / standalonePeak) * 100 : 0;
      if (sDd > standaloneMaxDdUsd) standaloneMaxDdUsd = sDd;
      if (sDdPct > standaloneMaxDdPct) standaloneMaxDdPct = sDdPct;
    }

    for (const k of ['BUY1', 'BUY2', 'SELL1', 'SELL2'] as const) {
      const l = m.legBreakdown[k];
      l.winRatePct = l.filledCount > 0 ? Number(((l.wins / l.filledCount) * 100).toFixed(1)) : 0;
      l.netPnlUsd = Number(l.netPnlUsd.toFixed(2));
    }

    m.winRatePct = m.totalWavesExecuted > 0 ? Number(((m.wins / m.totalWavesExecuted) * 100).toFixed(1)) : 0;
    m.grossProfitUsd = Number(m.grossProfitUsd.toFixed(2));
    m.grossLossUsd = Number(m.grossLossUsd.toFixed(2));
    m.totalSpreadSlippageUsd = Number(m.totalSpreadSlippageUsd.toFixed(2));
    m.totalFinancingUsd = Number(m.totalFinancingUsd.toFixed(2));
    m.netProfitUsd = Number(m.netProfitUsd.toFixed(2));
    m.profitFactor = m.grossLossUsd > 0 ? Number((m.grossProfitUsd / m.grossLossUsd).toFixed(2)) : null;
    m.avgWinUsd = m.wins > 0 ? Number((sumWins / m.wins).toFixed(2)) : 0;
    m.avgLossUsd = m.losses > 0 ? Number((sumLosses / m.losses).toFixed(2)) : 0;
    m.expectancyPerWaveUsd =
      m.totalWavesExecuted > 0 ? Number((m.netProfitUsd / m.totalWavesExecuted).toFixed(2)) : 0;
    m.buyWaves.netPnlUsd = Number(m.buyWaves.netPnlUsd.toFixed(2));
    m.sellWaves.netPnlUsd = Number(m.sellWaves.netPnlUsd.toFixed(2));

    if (usePortfolioEquityCurve) {
      m.maxDrawdownUsd = Number(maxDrawdownUsd.toFixed(2));
      m.maxDrawdownPct = Number(maxDrawdownPct.toFixed(2));
      m.endingEquityUsd = Number(cashBalance.toFixed(2));
      m.returnPct = Number((((cashBalance - INITIAL_EQUITY_USD) / INITIAL_EQUITY_USD) * 100).toFixed(2));
      m.maxSimultaneousOpenRiskUsd = Number(maxSimultaneousOpenRiskUsd.toFixed(2));
      m.maxSimultaneousOpenRiskPct = Number(maxSimultaneousOpenRiskPct.toFixed(2));
      m.peakMarginUsedUsd = Number(peakMarginUsedUsd.toFixed(2));
      m.peakMarginUtilizationPct = Number(peakMarginUtilizationPct.toFixed(2));
    } else {
      m.maxDrawdownUsd = Number(standaloneMaxDdUsd.toFixed(2));
      m.maxDrawdownPct = Number(standaloneMaxDdPct.toFixed(2));
      m.endingEquityUsd = Number((INITIAL_EQUITY_USD + m.netProfitUsd).toFixed(2));
      m.returnPct = Number(((m.netProfitUsd / INITIAL_EQUITY_USD) * 100).toFixed(2));
      const peakM = subset.reduce((mx, w) => Math.max(mx, w.marginUsedPeakUsd), 0);
      m.peakMarginUsedUsd = Number(peakM.toFixed(2));
      m.peakMarginUtilizationPct = Number(((peakM / INITIAL_EQUITY_USD) * 100).toFixed(2));
      m.maxSimultaneousOpenRiskUsd = subset.reduce((mx, w) => Math.max(mx, w.plannedRiskUsd), 0);
      m.maxSimultaneousOpenRiskPct = Number(((m.maxSimultaneousOpenRiskUsd / INITIAL_EQUITY_USD) * 100).toFixed(2));
    }
    return m;
  };

  const portfolio = computeStatsForWaves(`${params.scenarioLabel} (Portfolio)`, waves, AUTHORIZED_EPICS, true);
  const byInstrument = {} as Record<SymbolEpic, PerformanceMetrics>;
  for (const ep of AUTHORIZED_EPICS) {
    byInstrument[ep] = computeStatsForWaves(
      `${ep} — ${params.scenarioLabel}`,
      waves.filter(w => w.epic === ep),
      [ep],
      false
    );
  }

  return {
    summary: {
      modelId: params.modelId,
      riskBudgetUsd: params.riskBudgetUsd,
      scenarioId: params.scenarioId,
      scenarioLabel: params.scenarioLabel,
      executionMode: params.executionMode,
      costRegime: params.costRegime,
      exitMode: params.exitMode,
      dailyLossLimitPct: params.dailyLossLimitPct,
      openRiskCapPct: params.openRiskCapPct,
      maxMarginUtilizationPct: params.maxMarginUtilizationPct,
      portfolio,
      byInstrument,
    },
    orders,
    waves,
    equityCurve,
  };
}

function buildRiskSizingFeasibilityTable(
  dataset: HistoricalDataset,
  bricksBySymbol: Record<SymbolEpic, ReconstructedBrick[]>
): RiskSizingFeasibilityRow[] {
  const models = [
    { id: 'MODEL_A', budget: 10 },
    { id: 'MODEL_B', budget: 15 },
    { id: 'MODEL_C', budget: 20 },
    { id: 'MODEL_D', budget: 50 },
  ];
  const rows: RiskSizingFeasibilityRow[] = [];

  for (const m of models) {
    for (const ep of AUTHORIZED_EPICS) {
      const spec = dataset.specs[ep];
      const candles = dataset.candles[ep] || [];
      const bricks = bricksBySymbol[ep] || [];
      const latestCandle = candles[candles.length - 1];
      const refPrice = latestCandle ? latestCandle.close : 0;
      const brickSizes = bricks.map(b => b.brickSize).filter(v => v > 0).sort((a, b) => a - b);
      const typicalBs = brickSizes.length > 0 ? brickSizes[Math.floor(brickSizes.length / 2)] : spec.tick * 10;
      const minBs = brickSizes.length > 0 ? brickSizes[0] : typicalBs;
      const maxBs = brickSizes.length > 0 ? brickSizes[brickSizes.length - 1] : typicalBs;
      const avgSpread = dataset.summaries[ep]?.avgSpread || 0;

      const sl1 = Number((2 * typicalBs + avgSpread).toFixed(4));
      const sl2 = Number((1.5 * typicalBs + avgSpread).toFixed(4));
      const combinedPerUnit = Number(((sl1 + sl2) * spec.lotSize).toFixed(4));

      const rawQty = combinedPerUnit > 0 ? m.budget / combinedPerUnit : 0;
      const snappedQty = snapQtyToStep(rawQty, spec.minSizeIncrement);
      const minLot2LegRisk = Number((spec.minDealSize * combinedPerUnit).toFixed(2));
      const actualPlannedRisk = Number((Math.max(0, snappedQty) * combinedPerUnit).toFixed(2));
      const fitsMinLot = snappedQty >= spec.minDealSize && minLot2LegRisk <= m.budget;

      const effectiveQty = fitsMinLot ? snappedQty : spec.minDealSize;
      const reqMargin =
        effectiveQty > 0 && refPrice > 0
          ? Number(
              (
                computeRequiredMarginUsd(effectiveQty, refPrice, spec.marginFactorPct, spec.lotSize) +
                computeRequiredMarginUsd(effectiveQty, refPrice - 0.5 * typicalBs, spec.marginFactorPct, spec.lotSize)
              ).toFixed(2)
            )
          : 0;
      const marginPct930 = Number(((reqMargin / INITIAL_EQUITY_USD) * 100).toFixed(1));
      const fits930Margin = reqMargin > 0 && reqMargin <= INITIAL_EQUITY_USD;
      const overallFeasible = fitsMinLot && fits930Margin;

      let note = 'Feasible within $930 equity & broker min lot';
      if (!fitsMinLot) {
        note = `Min deal (${spec.minDealSize}) 2-leg risk ($${minLot2LegRisk.toFixed(2)}) exceeds $${m.budget} budget`;
      } else if (!fits930Margin) {
        note = `Requires $${reqMargin.toFixed(2)} margin (${marginPct930}% of $930 @ ${spec.effectiveLeverage}x) — exceeds $930 equity`;
      } else if (marginPct930 > 50) {
        note = `Margin-heavy (${marginPct930}% of $930 equity for 1 wave — blocks concurrent instruments)`;
      }

      rows.push({
        modelId: m.id,
        riskBudgetUsd: m.budget,
        epic: ep,
        brokerEpic: spec.brokerEpic,
        referencePrice: refPrice,
        typicalBrickSize: Number(typicalBs.toFixed(4)),
        minBrickSize: Number(minBs.toFixed(4)),
        maxBrickSize: Number(maxBs.toFixed(4)),
        slDistanceLeg1: sl1,
        slDistanceLeg2: sl2,
        combinedRiskPerUnit: combinedPerUnit,
        rawQtyPerLeg: Number(rawQty.toFixed(5)),
        snappedQtyPerLeg: snappedQty,
        minDealSize: spec.minDealSize,
        minSizeIncrement: spec.minSizeIncrement,
        minLot2LegRiskUsd: minLot2LegRisk,
        actualPlannedRiskUsd: fitsMinLot ? actualPlannedRisk : 0,
        fitsMinLotWithinBudget: fitsMinLot,
        effectiveLeverage: spec.effectiveLeverage,
        marginFactorPct: spec.marginFactorPct,
        requiredMargin2LegUsd: reqMargin,
        marginPctOf930: marginPct930,
        fits930Margin,
        overallFeasible,
        note,
      });
    }
  }
  return rows;
}

/**
 * Full Portfolio Risk Backtest across Models A ($10), B ($15), C ($20), D ($50)
 * + Protective Daily Loss / Open-Risk Cap / Broker Hard-Stop / Stress Regimes.
 */
export function runCompletePortfolioBacktest(dataset: HistoricalDataset): BacktestArtifacts {
  const { bricksBySymbol, signalsBySymbol, barSnapshotsBySymbol } = reconstructWalkForwardRenko(dataset);
  const riskSizingFeasibility = buildRiskSizingFeasibilityTable(dataset, bricksBySymbol);

  const modelDefs = [
    { id: 'MODEL_A', label: 'Model A ($10 Max Wave Risk)', budget: 10 },
    { id: 'MODEL_B', label: 'Model B ($15 Max Wave Risk)', budget: 15 },
    { id: 'MODEL_C', label: 'Model C ($20 Max Wave Risk)', budget: 20 },
    { id: 'MODEL_D', label: 'Model D ($50 Max Wave Risk)', budget: 50 },
  ];

  const allOrders: SimulatedOrderRecord[] = [];
  const allWaves: SimulatedWaveRecord[] = [];
  const allEquityCurves: EquityCurvePoint[] = [];
  const models: RiskModelReportBlock[] = [];

  for (const md of modelDefs) {
    // 1. Strict Live-Engine LIMIT Mode (Base cost, software reversal exit)
    const strictBaseRun = runPortfolioScenario(dataset, barSnapshotsBySymbol, {
      modelId: md.id,
      riskBudgetUsd: md.budget,
      scenarioId: `${md.id}_STRICT_BASE`,
      scenarioLabel: 'Strict Current Engine (LIMIT Validated)',
      executionMode: 'STRICT_LIMIT_ENGINE',
      costRegime: 'BASE',
      exitMode: 'RENKO_CLOSE_SOFTWARE',
      dailyLossLimitPct: null,
      openRiskCapPct: null,
      maxMarginUtilizationPct: null,
      collectDetails: true,
    });

    // 2. Signal-Baseline Mode (Enters qualified signals even when close==lc triggers strict LIMIT < Ask-minDist edge rejection)
    const baselineBaseRun = runPortfolioScenario(dataset, barSnapshotsBySymbol, {
      modelId: md.id,
      riskBudgetUsd: md.budget,
      scenarioId: `${md.id}_BASELINE_BASE`,
      scenarioLabel: 'Signal Baseline (Pullback/Confirmation Fill, Base Costs)',
      executionMode: 'SIGNAL_BASELINE',
      costRegime: 'BASE',
      exitMode: 'RENKO_CLOSE_SOFTWARE',
      dailyLossLimitPct: null,
      openRiskCapPct: null,
      maxMarginUtilizationPct: null,
      collectDetails: true,
    });

    // 3. Stress Cost Sensitivity (2x Spread + 2x Slippage)
    const baselineStressRun = runPortfolioScenario(dataset, barSnapshotsBySymbol, {
      modelId: md.id,
      riskBudgetUsd: md.budget,
      scenarioId: `${md.id}_BASELINE_STRESS`,
      scenarioLabel: 'Signal Baseline (2x Spread & Slippage Stress)',
      executionMode: 'SIGNAL_BASELINE',
      costRegime: 'STRESS_2X',
      exitMode: 'RENKO_CLOSE_SOFTWARE',
      dailyLossLimitPct: null,
      openRiskCapPct: null,
      maxMarginUtilizationPct: null,
      collectDetails: false,
    });

    // 4. Protective Scenarios (Daily Loss 2%/3%, Open Risk Caps 2%/3%/4%, 80% Margin Cap, Broker Hard Stop & Adverse Gap Stress)
    const protectiveConfigs: Array<{
      id: string;
      label: string;
      exitMode: 'RENKO_CLOSE_SOFTWARE' | 'BROKER_HARD_STOP';
      dailyLossLimitPct: number | null;
      openRiskCapPct: number | null;
      maxMarginUtilizationPct: number | null;
      costRegime?: 'BASE' | 'STRESS_2X';
      gapSlippageFactor?: number;
      collectDetails?: boolean;
    }> = [
      { id: 'DAILY_2', label: 'Daily Loss Limit 2% + 80% Margin Cap', exitMode: 'RENKO_CLOSE_SOFTWARE', dailyLossLimitPct: 2, openRiskCapPct: null, maxMarginUtilizationPct: 80 },
      { id: 'DAILY_3', label: 'Daily Loss Limit 3% + 80% Margin Cap', exitMode: 'RENKO_CLOSE_SOFTWARE', dailyLossLimitPct: 3, openRiskCapPct: null, maxMarginUtilizationPct: 80 },
      { id: 'OPEN_RISK_2', label: 'Open Risk Cap 2% + 80% Margin Cap', exitMode: 'RENKO_CLOSE_SOFTWARE', dailyLossLimitPct: null, openRiskCapPct: 2, maxMarginUtilizationPct: 80 },
      { id: 'OPEN_RISK_3', label: 'Open Risk Cap 3% + 80% Margin Cap', exitMode: 'RENKO_CLOSE_SOFTWARE', dailyLossLimitPct: null, openRiskCapPct: 3, maxMarginUtilizationPct: 80 },
      { id: 'OPEN_RISK_4', label: 'Open Risk Cap 4% + 80% Margin Cap', exitMode: 'RENKO_CLOSE_SOFTWARE', dailyLossLimitPct: null, openRiskCapPct: 4, maxMarginUtilizationPct: 80 },
      {
        id: 'HARD_STOP_DAILY3_OPEN4',
        label: 'Hard Broker Stop + Daily 3% + Open Cap 4% + Margin Cap 80%',
        exitMode: 'BROKER_HARD_STOP',
        dailyLossLimitPct: 3,
        openRiskCapPct: 4,
        maxMarginUtilizationPct: 80,
        collectDetails: true,
      },
      {
        id: 'ADVERSE_GAP_STRESS',
        label: 'Adverse Gap/Disconnect Stress (Hard Stop + Daily 3% + Open 4% + Margin 80% + 2x Spread/1.5x Gap)',
        exitMode: 'BROKER_HARD_STOP',
        dailyLossLimitPct: 3,
        openRiskCapPct: 4,
        maxMarginUtilizationPct: 80,
        costRegime: 'STRESS_2X',
        gapSlippageFactor: 1.5,
        collectDetails: true,
      },
    ];

    const protectiveScenarios: ScenarioRunSummary[] = [];
    for (const pc of protectiveConfigs) {
      const pRun = runPortfolioScenario(dataset, barSnapshotsBySymbol, {
        modelId: md.id,
        riskBudgetUsd: md.budget,
        scenarioId: `${md.id}_${pc.id}`,
        scenarioLabel: pc.label,
        executionMode: 'SIGNAL_BASELINE',
        costRegime: pc.costRegime ?? 'BASE',
        exitMode: pc.exitMode,
        dailyLossLimitPct: pc.dailyLossLimitPct,
        openRiskCapPct: pc.openRiskCapPct,
        maxMarginUtilizationPct: pc.maxMarginUtilizationPct,
        gapSlippageFactor: pc.gapSlippageFactor,
        collectDetails: Boolean(pc.collectDetails),
      });
      protectiveScenarios.push(pRun.summary);
      if (pc.collectDetails) {
        allOrders.push(...pRun.orders);
        allWaves.push(...pRun.waves);
        allEquityCurves.push(...pRun.equityCurve);
      }
    }

    allOrders.push(...strictBaseRun.orders, ...baselineBaseRun.orders);
    allWaves.push(...strictBaseRun.waves, ...baselineBaseRun.waves);
    allEquityCurves.push(...strictBaseRun.equityCurve, ...baselineBaseRun.equityCurve);

    models.push({
      modelId: md.id,
      label: md.label,
      riskBudgetUsd: md.budget,
      riskPctOf930: Number(((md.budget / INITIAL_EQUITY_USD) * 100).toFixed(2)),
      strictBase: strictBaseRun.summary,
      baselineBase: baselineBaseRun.summary,
      baselineStress: baselineStressRun.summary,
      protectiveScenarios,
    });
  }

  // Pick Best Risk Model with STRICT eligibility gates:
  // 1) Protected overlay (HARD_STOP_DAILY3_OPEN4) peakMarginUtilizationPct MUST be <= 80.00%. Any model > 80% is STRICTLY DISQUALIFIED.
  // 2) Must have totalWavesExecuted > 0 and netProfitUsd > 0 in the protected scenario.
  // If no model meets all strict acceptance criteria simultaneously, report NONE_ELIGIBLE rather than recommending a breaching model.
  const anyModelProfitableInProtectedOrBaseline = models.some(m => {
    const prot = m.protectiveScenarios.find(s => s.scenarioId.endsWith('_HARD_STOP_DAILY3_OPEN4'))?.portfolio;
    return (prot && prot.netProfitUsd > 0) || m.baselineBase.portfolio.netProfitUsd > 0 || m.strictBase.portfolio.netProfitUsd > 0;
  });

  const disqualifiedReasons: string[] = [];
  const eligibleCandidates: Array<{ model: RiskModelReportBlock; score: number }> = [];

  for (const m of models) {
    const prot =
      m.protectiveScenarios.find(s => s.scenarioId.endsWith('_HARD_STOP_DAILY3_OPEN4'))?.portfolio ||
      m.baselineBase.portfolio;
    const gap = m.protectiveScenarios.find(s => s.scenarioId.endsWith('_ADVERSE_GAP_STRESS'))?.portfolio;
    const feasibleCount = riskSizingFeasibility.filter(r => r.modelId === m.modelId && r.overallFeasible).length;

    if (prot.peakMarginUtilizationPct > 80) {
      disqualifiedReasons.push(
        `${m.modelId} DISQUALIFIED: Protected peak margin utilization ${prot.peakMarginUtilizationPct}% exceeds strict 80.00% maximum cap (return ${prot.returnPct}%, net $${prot.netProfitUsd.toFixed(2)}, DD ${prot.maxDrawdownPct}%).`
      );
      continue;
    }
    if (prot.totalWavesExecuted === 0) {
      disqualifiedReasons.push(`${m.modelId} DISQUALIFIED: Zero waves executed under protected constraints.`);
      continue;
    }
    if (prot.netProfitUsd <= 0) {
      disqualifiedReasons.push(
        `${m.modelId} INELIGIBLE: Protected return ${prot.returnPct}% ($${prot.netProfitUsd.toFixed(2)}) is non-positive (peak margin ${prot.peakMarginUtilizationPct}%).`
      );
      continue;
    }

    const ddPenalty = prot.maxDrawdownPct * 2.5 + (prot.maxDrawdownPct >= 15 ? 100 : 0);
    const positiveGapBonus = gap && gap.netProfitUsd > 0 ? 50 : 0;
    const calmarProtected = prot.maxDrawdownPct > 0 ? prot.returnPct / prot.maxDrawdownPct : prot.returnPct;
    const score = calmarProtected * 25 + prot.returnPct * 2.0 + feasibleCount * 20 + positiveGapBonus - ddPenalty;
    eligibleCandidates.push({ model: m, score });
  }

  eligibleCandidates.sort((a, b) => b.score - a.score);
  const best = eligibleCandidates.length > 0 ? eligibleCandidates[0].model : null;

  const recWarnings: string[] = [...disqualifiedReasons];
  if (!anyModelProfitableInProtectedOrBaseline) {
    recWarnings.push(
      'ALL_MODELS_NEGATIVE: No risk model achieved positive net profit in strict, baseline, or protected scenarios on this sample.'
    );
  }

  let bestModelRecommendation: PortfolioBacktestReport['bestModelRecommendation'];
  if (best) {
    const bestProtected =
      best.protectiveScenarios.find((s: ScenarioRunSummary) => s.scenarioId.endsWith('_HARD_STOP_DAILY3_OPEN4'))?.portfolio ||
      best.baselineBase.portfolio;
    const bestFeasibleList = riskSizingFeasibility.filter(r => r.modelId === best.modelId);
    const infeasibleSymbols = bestFeasibleList.filter(r => !r.overallFeasible).map(r => `${r.epic} (${r.note})`);
    if (best.strictBase.portfolio.netProfitUsd < 0) {
      recWarnings.push(
        `Strict Current Engine (no pullback/confirmation allowance) returned $${best.strictBase.portfolio.netProfitUsd.toFixed(2)} vs Protected Overlay $${bestProtected.netProfitUsd.toFixed(2)}; execution timing remains critical.`
      );
    }
    if (infeasibleSymbols.length > 0) {
      recWarnings.push(...infeasibleSymbols);
    } else {
      recWarnings.push(
        'All 5 Capital.com instruments fit minimum deal size & $930 margin constraints, though simultaneous BTCUSD + ETHUSD (50% margin) caps concurrent multi-asset capacity under the 80% utilization guardrail.'
      );
    }
    bestModelRecommendation = {
      recommendedModelId: best.modelId,
      recommendedRiskUsd: best.riskBudgetUsd,
      recommendedDailyLossLimitPct: 3,
      recommendedOpenRiskCapPct: 4,
      rationale: [
        `${best.label} meets strict <= 80.00% peak margin utilization (${bestProtected.peakMarginUtilizationPct}%) and positive protected-overlay survival on $${INITIAL_EQUITY_USD} (${best.riskPctOf930}% planned 2-leg risk per wave): Protected Hard-Stop + 3% Daily + 4% Open Cap + 80% Margin Cap produced ${bestProtected.returnPct}% return ($${bestProtected.netProfitUsd.toFixed(2)}), ${bestProtected.maxDrawdownPct}% max DD.`,
        `Risk-sizing feasibility across all 5 Capital.com instruments: ${bestFeasibleList.filter(r => r.overallFeasible).length}/5 instruments fit both minDealSize and $930 margin constraints without silent lot upsizing.`,
        `Unprotected Baseline produced ${best.baselineBase.portfolio.returnPct}% ($${best.baselineBase.portfolio.netProfitUsd.toFixed(2)}, ${best.baselineBase.portfolio.maxDrawdownPct}% max DD); Strict LIMIT Engine returned ${best.strictBase.portfolio.returnPct}% ($${best.strictBase.portfolio.netProfitUsd.toFixed(2)}).`,
        `Under 2x spread & slippage stress, unprotected Baseline produced ${best.baselineStress.portfolio.returnPct}% ($${best.baselineStress.portfolio.netProfitUsd.toFixed(2)}).`,
      ],
      warnings: recWarnings,
    };
  } else {
    const modelB = models.find(m => m.modelId === 'MODEL_B') || models[0];
    const protB =
      modelB.protectiveScenarios.find(s => s.scenarioId.endsWith('_HARD_STOP_DAILY3_OPEN4'))?.portfolio ||
      modelB.baselineBase.portfolio;
    recWarnings.push(
      'NO_ELIGIBLE_MODEL: No candidate satisfied BOTH strict <= 80.00% peak margin utilization (including post-entry MTM equity drift) AND positive net profit under HARD_STOP_DAILY3_OPEN4.'
    );
    bestModelRecommendation = {
      recommendedModelId: 'NONE_ELIGIBLE',
      recommendedRiskUsd: 0,
      recommendedDailyLossLimitPct: 3,
      recommendedOpenRiskCapPct: 4,
      rationale: [
        `NO MODEL ELIGIBLE under strict <= 80.00% peak margin utilization + positive protected return criteria.`,
        `Model B ($15 planned 2-leg risk) achieved ${protB.returnPct}% ($${protB.netProfitUsd.toFixed(2)}, ${protB.maxDrawdownPct}% max DD) under HARD_STOP_DAILY3_OPEN4, but reached ${protB.peakMarginUtilizationPct}% peak margin utilization due to post-entry MTM equity drift on high-margin instruments and is therefore NOT recommended.`,
        ...disqualifiedReasons,
      ],
      warnings: recWarnings,
    };
  }

  const totalCandles = AUTHORIZED_EPICS.reduce((s, ep) => s + (dataset.candles[ep]?.length || 0), 0);
  const totalBricks = AUTHORIZED_EPICS.reduce((s, ep) => s + (bricksBySymbol[ep]?.length || 0), 0);
  const totalSignals = AUTHORIZED_EPICS.reduce((s, ep) => s + (signalsBySymbol[ep]?.length || 0), 0);

  const ambiguitiesAndLimitations: string[] = [
    '1. Strictly Validated LIMIT Entry vs Qualified Signal Timing: Live engine submits Leg 1 as a LIMIT order at lc (last confirmed Renko close). When a 15m candle closes right on/near lc, Ask/Bid spread or Capital.com minStopOrProfitDistance causes validateLimitOrderForBroker() to reject Leg 1 (reported under STRICT_LIMIT_ENGINE). Both Strict Current-Engine AND Signal-Baseline pullback/confirmation sensitivity are reported separately.',
    '2. Signal Counter Taxonomy: `rawQualifiedBarEvents` counts every 15m closed-bar event meeting qualification conditions; `uniqueTrendSetups` counts distinct trend-run setups; `nonOverlappingEligibleSignals` (`totalSignalsQualified`) counts signals eligible while no wave or consumed lock is active.',
    '3. Broker Protective Stop & Non-Guaranteed Slippage: Live engine attaches sl = reversalExitPrice to both Leg 1 and Leg 2. Capital.com standard stops are NOT guaranteed against weekend/news gaps or extreme illiquidity; ADVERSE_GAP_STRESS quantifies 2x spread + 1.5x gap slippage impact.',
    '4. Leg 1 5-Brick Take-Profit Semantics: Simulated as a broker-side profitLevel attached after actual Leg 1 fill confirmation (matching PUT /positions/{dealId}), which executes intrabar on price touch without waiting for 15m candle closure. Leg 2 carries NO take-profit (tp: null).',
    '5. Commissions & Overnight Financing: Capital.com Spot CFDs have $0 explicit ticket commission (cost is embedded in Bid/Ask spread). Daily overnight financing uses Capital.com REST /markets/{epic} live longRate/shortRate (% of open notional per UTC day rollover), assuming constant swap schedules over the historical sample.',
    '6. 50% Crypto Margin & 80% Portfolio Margin Cap on $930 Equity: BTCUSD and ETHUSD require 50% margin (2x leverage) on Capital.com; reserving both Leg 1 and Leg 2 margin at wave open with an 80% entry utilization cap prevents over-leveraged entries, though post-entry MTM equity dips can push open margin utilization slightly above entry percentage.',
  ];

  const report: PortfolioBacktestReport = {
    generatedAt: new Date().toISOString(),
    initialEquityUsd: INITIAL_EQUITY_USD,
    safetyAssertions: {
      brokerOrdersPlaced: 0,
      brokerOrdersModified: 0,
      brokerPositionsClosed: 0,
      liveSettingsModified: false,
      singleAccountOnly: true,
      instrumentsPreserved: [...AUTHORIZED_EPICS],
    },
    collectionSummary: dataset.summaries,
    specs: dataset.specs,
    ambiguitiesAndLimitations,
    riskSizingFeasibility,
    models,
    bestModelRecommendation,
    exportData: {
      candlesCount: totalCandles,
      bricksCount: totalBricks,
      signalsCount: totalSignals,
      ordersCount: allOrders.length,
      wavesCount: allWaves.length,
      riskSizingCount: riskSizingFeasibility.length,
      equityPointsCount: allEquityCurves.length,
    },
  };

  return {
    dataset,
    bricksBySymbol,
    signalsBySymbol,
    orders: allOrders,
    waves: allWaves,
    equityCurves: allEquityCurves,
    report,
  };
}

function csvEscape(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = String(v);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function toCsv(headers: string[], rows: Array<Array<unknown>>): string {
  const lines = [headers.join(',')];
  for (const r of rows) {
    lines.push(r.map(csvEscape).join(','));
  }
  return lines.join('\n');
}

export type BacktestExportDatasetName =
  | 'candles'
  | 'renko_bricks'
  | 'signals'
  | 'orders_fills'
  | 'waves'
  | 'risk_sizing'
  | 'equity_curves';

export function generateBacktestCsv(artifacts: BacktestArtifacts, datasetName: BacktestExportDatasetName): string {
  switch (datasetName) {
    case 'candles': {
      const headers = [
        'epic',
        'broker_epic',
        'timestamp_utc',
        'iso_time',
        'open_bid',
        'high_bid',
        'low_bid',
        'close_bid',
        'open_ask',
        'high_ask',
        'low_ask',
        'close_ask',
        'open_mid',
        'high_mid',
        'low_mid',
        'close_mid',
        'spread',
      ];
      const rows: Array<Array<unknown>> = [];
      for (const ep of AUTHORIZED_EPICS) {
        const bEpic = artifacts.dataset.specs[ep]?.brokerEpic || ep;
        for (const c of artifacts.dataset.candles[ep] || []) {
          rows.push([
            ep,
            bEpic,
            c.timestamp,
            c.isoTime,
            c.openBid,
            c.highBid,
            c.lowBid,
            c.closeBid,
            c.openAsk,
            c.highAsk,
            c.lowAsk,
            c.closeAsk,
            c.open,
            c.high,
            c.low,
            c.close,
            c.spread,
          ]);
        }
      }
      return toCsv(headers, rows);
    }

    case 'renko_bricks': {
      const headers = [
        'epic',
        'brick_index',
        'timestamp_utc',
        'iso_time',
        'direction',
        'open',
        'close',
        'high',
        'low',
        'atr_23h',
        'brick_size',
        'green_run',
        'red_run',
        'wave_count',
      ];
      const rows: Array<Array<unknown>> = [];
      for (const ep of AUTHORIZED_EPICS) {
        for (const b of artifacts.bricksBySymbol[ep] || []) {
          rows.push([
            b.epic,
            b.brickIndex,
            b.timestamp,
            b.isoTime,
            b.direction === 1 ? 'GREEN' : 'RED',
            b.open,
            b.close,
            b.high,
            b.low,
            b.atr23h,
            b.brickSize,
            b.greenRun,
            b.redRun,
            b.waveCount,
          ]);
        }
      }
      return toCsv(headers, rows);
    }

    case 'signals': {
      const headers = [
        'signal_id',
        'epic',
        'timestamp_utc',
        'iso_time',
        'direction',
        'entry_mode',
        'brick_index',
        'atr_23h',
        'brick_size',
        'close_mid',
        'bid',
        'ask',
        'spread',
        'leg1_setup_price',
        'leg2_midpoint_price',
        'leg1_target_tp',
        'reversal_exit_price',
        'strict_limit_valid',
        'strict_limit_reason',
      ];
      const rows: Array<Array<unknown>> = [];
      for (const ep of AUTHORIZED_EPICS) {
        for (const s of artifacts.signalsBySymbol[ep] || []) {
          rows.push([
            s.id,
            s.epic,
            s.timestamp,
            s.isoTime,
            s.direction,
            s.entryMode,
            s.brickIndex,
            s.atr23h,
            s.brickSize,
            s.closeMid,
            s.bid,
            s.ask,
            s.spread,
            s.leg1SetupPrice,
            s.leg2MidpointPrice,
            s.leg1TargetTp,
            s.reversalExitPrice,
            s.strictLimitValid,
            s.strictLimitReason || '',
          ]);
        }
      }
      return toCsv(headers, rows);
    }

    case 'orders_fills': {
      const headers = [
        'order_id',
        'model_id',
        'scenario_id',
        'wave_id',
        'epic',
        'leg',
        'direction',
        'order_type',
        'status',
        'created_iso',
        'filled_iso',
        'requested_price',
        'fill_price',
        'size',
        'required_margin_usd',
        'spread_cost_usd',
        'slippage_cost_usd',
        'reason',
      ];
      const rows = artifacts.orders.map(o => [
        o.orderId,
        o.modelId,
        o.scenarioId,
        o.waveId,
        o.epic,
        o.leg,
        o.direction,
        o.orderType,
        o.status,
        o.createdIso,
        o.filledIso || '',
        o.requestedPrice,
        o.fillPrice ?? '',
        o.size,
        o.requiredMarginUsd,
        o.spreadCostUsd,
        o.slippageCostUsd,
        o.reason,
      ]);
      return toCsv(headers, rows);
    }

    case 'waves': {
      const headers = [
        'wave_id',
        'model_id',
        'scenario_id',
        'epic',
        'direction',
        'setup_iso',
        'exit_iso',
        'duration_hours',
        'frozen_brick_size',
        'planned_risk_usd',
        'leg1_qty',
        'leg2_qty',
        'leg1_entry_req',
        'leg1_fill_price',
        'leg1_tp',
        'leg1_exit_price',
        'leg1_exit_reason',
        'leg1_pnl_net_usd',
        'leg2_entry_req',
        'leg2_fill_price',
        'leg2_exit_price',
        'leg2_exit_reason',
        'leg2_pnl_net_usd',
        'gross_pnl_usd',
        'spread_slippage_cost_usd',
        'financing_cost_usd',
        'net_pnl_usd',
        'margin_used_peak_usd',
        'exit_reason',
      ];
      const rows = artifacts.waves.map(w => [
        w.waveId,
        w.modelId,
        w.scenarioId,
        w.epic,
        w.direction,
        w.setupIso,
        w.exitIso,
        w.durationHours,
        w.frozenBrickSize,
        w.plannedRiskUsd,
        w.leg1Qty,
        w.leg2Qty,
        w.leg1EntryRequested,
        w.leg1FillPrice ?? '',
        w.leg1Tp,
        w.leg1ExitPrice ?? '',
        w.leg1ExitReason,
        w.leg1PnlNet,
        w.leg2EntryRequested,
        w.leg2FillPrice ?? '',
        w.leg2ExitPrice ?? '',
        w.leg2ExitReason,
        w.leg2PnlNet,
        w.grossPnlUsd,
        w.spreadAndSlippageCostUsd,
        w.financingCostUsd,
        w.netPnlUsd,
        w.marginUsedPeakUsd,
        w.exitReason,
      ]);
      return toCsv(headers, rows);
    }

    case 'risk_sizing': {
      const headers = [
        'model_id',
        'risk_budget_usd',
        'epic',
        'broker_epic',
        'reference_price',
        'typical_brick_size',
        'min_brick_size',
        'max_brick_size',
        'sl_dist_leg1',
        'sl_dist_leg2',
        'combined_risk_per_unit',
        'raw_qty_per_leg',
        'snapped_qty_per_leg',
        'min_deal_size',
        'min_size_increment',
        'min_lot_2leg_risk_usd',
        'actual_planned_risk_usd',
        'fits_min_lot_within_budget',
        'effective_leverage',
        'margin_factor_pct',
        'required_margin_2leg_usd',
        'margin_pct_of_930',
        'fits_930_margin',
        'overall_feasible',
        'note',
      ];
      const rows = artifacts.report.riskSizingFeasibility.map(r => [
        r.modelId,
        r.riskBudgetUsd,
        r.epic,
        r.brokerEpic,
        r.referencePrice,
        r.typicalBrickSize,
        r.minBrickSize,
        r.maxBrickSize,
        r.slDistanceLeg1,
        r.slDistanceLeg2,
        r.combinedRiskPerUnit,
        r.rawQtyPerLeg,
        r.snappedQtyPerLeg,
        r.minDealSize,
        r.minSizeIncrement,
        r.minLot2LegRiskUsd,
        r.actualPlannedRiskUsd,
        r.fitsMinLotWithinBudget,
        r.effectiveLeverage,
        r.marginFactorPct,
        r.requiredMargin2LegUsd,
        r.marginPctOf930,
        r.fits930Margin,
        r.overallFeasible,
        r.note,
      ]);
      return toCsv(headers, rows);
    }

    case 'equity_curves': {
      const headers = [
        'model_id',
        'scenario_id',
        'timestamp_utc',
        'iso_time',
        'equity_usd',
        'balance_usd',
        'unrealized_pnl_usd',
        'drawdown_usd',
        'drawdown_pct',
        'open_risk_usd',
        'open_risk_pct',
        'margin_used_usd',
        'margin_utilization_pct',
        'active_waves',
      ];
      const rows = artifacts.equityCurves.map(p => [
        p.modelId,
        p.scenarioId,
        p.timestamp,
        p.isoTime,
        p.equity,
        p.balance,
        p.unrealizedPnl,
        p.drawdownUsd,
        p.drawdownPct,
        p.openRiskUsd,
        p.openRiskPct,
        p.marginUsedUsd,
        p.marginUtilizationPct,
        p.activeWaves,
      ]);
      return toCsv(headers, rows);
    }
  }
}
