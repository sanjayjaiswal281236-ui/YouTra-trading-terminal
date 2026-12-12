export const CORE_EPICS = ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'] as const;
export type CoreSymbolEpic = (typeof CORE_EPICS)[number];
export type SymbolEpic = string;

export type WaveLifecycleState =
  | 'WAITING_FOR_SIGNAL'
  | 'BUY_SETUP_CONFIRMED'
  | 'SELL_SETUP_CONFIRMED'
  | 'BUY1_PENDING'
  | 'SELL1_PENDING'
  | 'BUY1_FILLED'
  | 'SELL1_FILLED'
  | 'BUY2_PENDING'
  | 'SELL2_PENDING'
  | 'TWO_LEG_ACTIVE'
  | 'REVERSAL_CONFIRMED'
  | 'CLOSING_POSITIONS'
  | 'WAVE_COMPLETED'
  | 'WAITING_FOR_NEXT_SIGNAL'
  | 'MANUAL_REVIEW_REQUIRED';

export interface FormingRenkoBrick {
  open: number;
  close: number;
  high: number;
  low: number;
  direction: 1 | -1;
  progressPct: number;
  nextGreenBrickPrice: number;
  nextRedBrickPrice: number;
}

export type ExecutionCategory = 'AUTO' | 'MANUAL' | 'CHART';

export interface InstrumentWaveState {
  waveId: string | null;
  state: WaveLifecycleState;
  direction: 'BUY' | 'SELL' | null;
  setupBrickIndex: number;
  frozenBrickSize: number;
  leg1SetupPrice: number;
  leg1OrderId: string | null;
  leg1PositionId: string | null;
  leg1ActualEntryPrice: number;
  leg1TargetTp: number;
  leg1Status: 'NONE' | 'PENDING' | 'FILLED' | 'TARGET_CLOSED' | 'REVERSAL_CLOSED' | 'STOPPED_OUT' | 'CANCELLED' | 'MANUAL_REVIEW_REQUIRED';
  leg2MidpointPrice: number;
  leg2OrderId: string | null;
  leg2PositionId: string | null;
  leg2ActualEntryPrice: number;
  leg2TargetTp?: number;
  leg2Status: 'NONE' | 'PENDING' | 'FILLED' | 'TARGET_CLOSED' | 'REVERSAL_CLOSED' | 'STOPPED_OUT' | 'CANCELLED' | 'MANUAL_REVIEW_REQUIRED';
  reversalExitPrice: number;
  finalExitPrice: number;
  lastExitReason: string | null;
  plannedRiskUsd?: number;
  leg1PlannedQty?: number;
  leg2PlannedQty?: number;
  useStTrailingSl?: boolean;
  equitySlDistance?: number;
  equityTpDistance?: number;
  leg1StopLoss?: number | null;
  leg2StopLoss?: number | null;
  brokerStopLevel?: number | null;
  brokerStopVerified?: boolean;
  peakFavorableClose?: number;
  leg2BreakevenArmed?: boolean;
  leg2Stage2TrailActive?: boolean;
  earlyHalfCutDone?: boolean;
  rearmWaitNextBrick?: boolean;
  rearmAnchorBrickTs?: number;
  rearmAnchorBrickClose?: number;
  rearmAnchorBrickIdx?: number;
  initiationMode?: 'AUTO' | 'MANUAL' | 'CHART';
  executionCategory?: ExecutionCategory;
  updatedAt: string;
}

export type AccountRole = 'ADMIN' | 'MEMBER';

export interface PortfolioAccount {
  id: string;
  name: string;
  brokerType?: 'CAPITAL_COM' | 'EXNESS' | 'DHAN';
  ownerUserId?: string | null;
  exnessDiscoveryUrl?: string;
  dhanProductType?: 'INTRADAY' | 'CNC' | 'MARGIN';
  dhanTokenExpiresAt?: string | null;
  hasDhanApiKey?: boolean;
  role?: AccountRole;
  accountId?: string;
  emailHint?: string;
  currency: string;
  balance: number;
  equity: number;
  availableMargin: number;
  marginUsed: number;
  dayStartEquity: number;
  realizedPnl?: number;
  unrealizedPnl?: number;
  totalPnl?: number;
  openPositionsCount?: number;
  workingOrdersCount?: number;
  copyTradingEnabled?: boolean;
  lotMultiplier?: number;
  hedgingMode: boolean;
  connected: boolean;
  manuallyDisconnected?: boolean;
  riskMode: 'percent_risk' | 'percent_capital' | 'fixed';
  riskPercent: number;
  maxMarginAllocationUsd?: number;
  leverage: number;
  symbols: SymbolEpic[];
  circuitBreaker: boolean;
  connectedAt?: string | null;
  lastSyncAt?: string | null;
  lastError?: string | null;
}

export interface ProtectionSettings {
  weekendShieldEnabled: boolean;
  dubaiStopDay: number; // 0=Sun..6=Sat (default 6 = Saturday 01:30 GST)
  dubaiStopTime: string; // "HH:MM" in UAE Dubai Time (GST, UTC+4)
  entryCutoffBeforeStopMin: number; // minutes before stop to halt new non-crypto AUTO entries
  dubaiStartDay: number; // 0=Sun..6=Sat (default 1 = Monday 02:25 GST)
  dubaiStartTime: string; // "HH:MM" in UAE Dubai Time (GST, UTC+4)
  mondayCooldownMin: number; // cooldown minutes included after Monday market open
  hardSlEnabled: boolean;
  hardSlBricks: number; // default 3.5
  spreadGuardEnabled: boolean;
  maxSpreadMultiplier: number; // default 3.0
  leg2TrailingEnabled: boolean;
  leg2TrailingActivationBricks: number; // default 2.0
  leg2TrailingDistanceBricks: number; // default 2.5
}

export type WeekendShieldPhase = 'ACTIVE' | 'PRE_CLOSE_CUTOFF' | 'WEEKEND_SHIELD' | 'MONDAY_COOLDOWN';

export interface ProtectionStatusSnapshot {
  serverNowMs: number;
  dubaiTimeText: string;
  dubaiDayLabel: string;
  phase: WeekendShieldPhase;
  blockingNewNonCryptoAutoEntries: boolean;
  nextStopAtMs: number;
  nextStopDubaiLabel: string;
  msUntilStop: number;
  nextStartAtMs: number;
  nextStartDubaiLabel: string;
  msUntilStart: number;
  lastWeekendAutoCloseKey: string | null;
  lastWeekendAutoCloseAt: string | null;
  lastWeekendAutoClosedCount: number;
  spreadGuardBlockedEpics: Record<
    string,
    { spread: number; baseline: number; multiplier: number; reason: string }
  >;
}

export interface ConnectedMembersSummary {
  totalAccounts: number;
  connectedCount: number;
  copyActiveCount: number;
  combinedBalance: number;
  combinedEquity: number;
  combinedAvailableMargin: number;
  combinedUnrealizedPnl: number;
  combinedRealizedPnl: number;
  combinedTotalPnl: number;
}

export interface RenkoBrick {
  index: number;
  direction: 1 | -1;
  open: number;
  close: number;
  high: number;
  low: number;
  time: string;
  timestamp: number;
  confirmed?: boolean;
}

export interface SymbolStrategyConfig {
  atrLen: number;
  atrDiv: number;
  useCustomAtr?: boolean;
  customAtrLen?: number;
  customAtrDiv?: number;
  greenBuy: number;
  redExit: number;
  redSell: number;
  greenCover: number;
  stAtrLen: number;
  stFactor: number;
  hmRsiLen?: number;
  hmWmaLen?: number;
  hmEmaLen?: number;
  entryMode: 'while_holds' | 'first_crossover';
  useHighLow: boolean;
  useSupertrend: boolean;
  useHilegaMilega?: boolean;
  exitOnSupertrendFlip: boolean;
  autoMode: boolean;
  brokerAutoMode?: {
    CAPITAL_COM?: boolean;
    EXNESS?: boolean;
    DHAN?: boolean;
  };
  lot1MarginPct: number;
  lot2MarginPct: number;
  lot1Size: number;
  lot2Size: number;
  allocationMode?: 'margin' | 'lot';
  marginSlPct?: number;
  marginRewardPct?: number;
  autoSwitchedAt?: string | null;
  modeChangedBy?: string | null;
}

export type RejectionCategory =
  | 'NONE'
  | 'INSUFFICIENT_MARGIN'
  | 'MARGIN_UTILIZATION_CAP'
  | 'RISK_BUDGET_EXCEEDED'
  | 'OPEN_RISK_CAP_EXCEEDED'
  | 'DAILY_LOSS_HALT'
  | 'UNPROTECTED_MANUAL_EXPOSURE'
  | 'STOP_VALIDATION_FAILED'
  | 'INVALID_ORDER_PRICE'
  | 'EXPIRED_SESSION'
  | 'NETWORK_TIMEOUT'
  | 'BROKER_REJECTED'
  | 'PARTIAL_EXECUTION'
  | 'DUPLICATE_ORDER_RESPONSE'
  | 'UNKNOWN_ORDER_STATUS';

export interface InstrumentBrokerSpecs {
  brokerEpic: string;
  currency: string;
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
  lastQuoteAt: string | null;
  lastSpecsSyncAt: string | null;
}

export interface ExecutionDiagnostics {
  mode: 'AUTO' | 'MANUAL';
  globalPaused: boolean;
  lastConfirmedBrickTime: string | null;
  lastConfirmedBrickClose: number;
  greenRun: number;
  redRun: number;
  qualificationStatus: 'QUALIFIED_LONG' | 'QUALIFIED_SHORT' | 'WAITING_BRICKS';
  waveState: WaveLifecycleState;
  proposedEntryPrice: number;
  bid: number;
  ask: number;
  quoteFresh: boolean;
  orderValidationResult: 'VALID' | 'INVALID' | 'NOT_EVALUATED';
  orderValidationReason: string | null;
  proposedQtyLeg1: number;
  proposedQtyLeg2: number;
  plannedRiskUsd?: number;
  minLotRiskUsd?: number;
  proposedStopPrice?: number;
  brokerStopValid?: boolean;
  requiredMarginLeg1: number;
  requiredMarginLeg2: number;
  totalRequiredMargin: number;
  availableMargin: number;
  targetMarginBudgetUsd?: number;
  maxMarginAllocationUsd?: number;
  effectiveLeverage: number;
  marginFactorPct: number;
  marginAvailable?: boolean;
  accountCurrency?: string;
  instrumentCurrency?: string;
  fxRateToAccount?: number;
  lastBrokerOrderResult: string | null;
  rejectionCategory: RejectionCategory;
  rejectionReason: string | null;
  authStatus: 'CONNECTED' | 'REFRESHING' | 'EXPIRED' | 'DISCONNECTED';
  lastReconciliationAt: string | null;
  lastExecutionAttemptAt: string | null;
  blockingCondition: string;
  supertrendEnabled?: boolean;
  supertrendValue?: number | null;
  supertrendDirection?: 1 | -1 | null;
  supertrendEntryAllowed?: boolean;
  supertrendExitAllowed?: boolean;
  supertrendGatePassed?: boolean;
  hilegaMilegaEnabled?: boolean;
  hilegaMilegaRsi?: number | null;
  hilegaMilegaWma?: number | null;
  hilegaMilegaEma?: number | null;
  hilegaMilegaDirection?: 1 | -1 | 0 | null;
  hilegaMilegaEntryAllowed?: boolean;
  hilegaMilegaExitAllowed?: boolean;
  hilegaMilegaGatePassed?: boolean;
  hilegaMilegaEvalCloseTs?: number | null;
  hilegaMilegaEvalCloseTime?: string | null;
  autoSwitchedAt?: string | null;
  modeChangedBy?: string | null;
  lastConfirmedBrickCloseTs?: number | null;
  firstQualifiedSignalTs?: number | null;
  firstQualifiedSignalTime?: string | null;
  decidingBrickCloseTs?: number | null;
  decidingBrickCloseTime?: string | null;
  latestConfirmedCandleCloseTs?: number | null;
  latestConfirmedCandleCloseTime?: string | null;
  supertrendEvalCloseTs?: number | null;
  supertrendEvalCloseTime?: string | null;
  lastOrderSentAt?: string | null;
  lastOrderTriggerBrickTime?: string | null;
  stRiskPreviewValid?: boolean;
  stRiskMarginUsd?: number;
  stRiskLeg1Qty?: number;
  stRiskLeg2Qty?: number;
  stRiskTargetSlUsd?: number;
  stRiskTargetRewardUsd?: number;
  stRiskSupertrendValue?: number | null;
  stRiskMarginBudgetUsd?: number;
  stRiskReason?: string | null;
}

export type SupportedBrokerType = 'CAPITAL_COM' | 'EXNESS' | 'DHAN';

export interface SymbolMarket {
  epic: SymbolEpic;
  brokerEpic?: string;
  ownerBroker?: SupportedBrokerType;
  isCustom?: boolean;
  shortTag: string;
  name: string;
  category: 'Commodities' | 'Indices' | 'Crypto' | 'Forex' | 'Shares' | 'Other';
  bid: number;
  ask: number;
  cmp: number;
  change24h: number;
  tick: number;
  atr23h: number;
  brickSize: number;
  high23h: number;
  low23h: number;
  prevDayHigh?: number;
  prevDayLow?: number;
  rolling23hBarsCount?: number;
  rolling23hWindowStart?: number;
  rolling23hWindowEnd?: number;
  lastClose: number;
  trend: 1 | -1;
  greenRun: number;
  redRun: number;
  totalBricks: number;
  waveCount: number;
  bricksHistory: RenkoBrick[];
  formingBrick?: FormingRenkoBrick;
  waveState?: InstrumentWaveState;
  manualWaveState?: InstrumentWaveState;
  modeVersion?: number;
  lastConfirmedBrickTime?: string;
  finalExitPrice?: number;
  // Qualified 2-Lot Levels
  buy1Stop: number;
  buy2Limit: number;
  longTp: number;
  longRevExit: number;
  sell1Stop: number;
  sell2Limit: number;
  shortTp: number;
  shortRevExit: number;
  // Active state & Frozen Signal Lock
  activeSide: 'BUY' | 'SELL' | null;
  activeLots: number;
  activeMarginPct: number;
  isFrozenSignal?: boolean;
  isQualified?: boolean;
  waitingForReversalAfterTp?: boolean;
  statusBanner: string;
  minDealSize: number;
  dealSizeIncrement: number;
  maxDealSize: number;
  unitDescription: string;
  brokerSpecs?: InstrumentBrokerSpecs;
  diagnostics?: ExecutionDiagnostics;
  dataSource?: 'CAPITAL' | 'EXNESS' | 'DHAN' | 'YAHOO' | 'CACHED_SEED' | 'NONE';
  dataSourceLabel?: string;
  dhanSecurityId?: string;
  dhanExchangeSegment?: string;
  dhanInstrumentType?: string;
  lastConfirmedCandleTs?: number;
  lastConfirmedCandleCloseTs?: number;
  lastConfirmedCandleCloseTime?: string;
  config: SymbolStrategyConfig;
}

export interface Position {
  id: string;
  dealId?: string;
  portfolioId?: string;
  accountId?: string;
  brokerType?: 'CAPITAL_COM' | 'EXNESS' | 'DHAN';
  accountName: string;
  epic: SymbolEpic;
  direction: 'BUY' | 'SELL';
  lotIndex: 0 | 1;
  lotType: 'EDGE_STOP' | 'PULLBACK_50' | 'MANUAL_POSITION' | 'MANUAL_LIMIT';
  origin?: 'AUTO' | 'MANUAL' | 'CHART' | 'UNKNOWN';
  executionCategory?: ExecutionCategory;
  ownershipCategory?:
    | 'YOUTRA_AUTO'
    | 'YOUTRA_MANUAL'
    | 'YOUTRA_CHART'
    | 'CAPITAL_DIRECT_CHART'
    | 'CAPITAL_DIRECT_MANUAL'
    | 'UNVERIFIED_OWNERSHIP_RECONCILIATION_REQUIRED';
  provenance?: 'LIVE_CAPITAL_API' | 'SIMULATED_LOCAL' | 'LEGACY_UNVERIFIED';
  lifecycleState?: string;
  intendedSize?: number;
  filledSize?: number;
  remainingWorkingSize?: number;
  leg?: 'LEG1' | 'LEG2' | 'MANUAL';
  waveId?: string | null;
  orderStatus?: 'FILLED' | 'WORKING';
  entryPrice: number;
  currentPrice: number;
  size: number;
  marginPct: number;
  sl: number;
  tp: number | null;
  brokerStopLevel?: number | null;
  brokerStopVerified?: boolean;
  brokerTpLevel?: number | null;
  brokerTpVerified?: boolean;
  protectionStatus?: 'PROTECTED' | 'PARTIAL_OR_CONTINGENT' | 'UNPROTECTED' | 'ALERT_UNPROTECTED';
  protectionAlert?: string | null;
  openTime: string;
  unrealizedPnl: number;
}

export interface ExternalManualPosition {
  id: string;
  dealId: string;
  portfolioId?: string;
  accountId?: string;
  accountName?: string;
  brokerType?: 'CAPITAL_COM' | 'EXNESS' | 'DHAN';
  brokerEpic: string;
  instrumentName: string;
  direction: 'BUY' | 'SELL';
  orderStatus: 'FILLED' | 'WORKING';
  entryPrice: number;
  currentPrice: number;
  size: number;
  sl: number;
  tp: number | null;
  lotSize: number;
  marginFactorPct: number;
  estimatedMarginUsd: number;
  unrealizedPnl: number;
  quantifiableRiskUsd: number | null;
  openTime: string;
  origin: 'CHART' | 'MANUAL';
  executionCategory?: 'CHART';
  ownershipCategory?: 'CAPITAL_DIRECT_CHART' | 'CAPITAL_DIRECT_MANUAL';
  externalInstrument: true;
}

export interface PortfolioRiskSummary {
  plannedWaveRiskUsd: number | null;
  emergencyLossCeilingUsd: number | null;
  maxOpenRiskPct: number | null;
  dailyLossLimitPct: number | null;
  maxMarginUtilizationPct: number | null;
  dayStartUtcDate: string;
  dayStartEquity: number;
  netExternalTransfersToday: number;
  adjustedDayStartEquity: number;
  currentEquity: number;
  dailyPnlUsd: number;
  dailyLossPct: number;
  dailyLossHalted: boolean;
  dailyLossHaltReason: string | null;
  currentUsedMarginUsd: number;
  reservedPendingAndLeg2MarginUsd: number;
  effectiveAvailableMarginUsd: number;
  marginUtilizationPct: number;
  autonomousOpenRiskUsd: number;
  manualQuantifiableRiskUsd: number;
  totalOpenRiskUsd: number;
  totalOpenRiskPct: number;
  unprotectedManualExposure: boolean;
  unprotectedManualPositions: Array<{
    dealId: string;
    instrument: string;
    direction: string;
    size: number;
    entryPrice: number;
    reason: string;
  }>;
  nonGuaranteedStopNote: string;
}

export interface ManualOrderRequest {
  epic: SymbolEpic;
  direction: 'BUY' | 'SELL';
  orderType: 'MARKET' | 'LIMIT';
  size: number;
  limitPrice?: number;
  stopLoss?: number | null;
  takeProfit?: number | null;
  confirmed: boolean;
  simulateOnly?: boolean;
  idempotencyKey?: string;
}

export interface StagedChartTicket {
  epic: SymbolEpic;
  direction: 'BUY' | 'SELL';
  orderType: 'MARKET' | 'LIMIT';
  size: number;
  entryPrice: number;
  sl: number | null;
  tp: number | null;
  updatedAt: string;
}

export interface LogEntry {
  id: string;
  timestamp: string;
  level: 'INFO' | 'WARN' | 'ERROR' | 'SUCCESS';
  account: string;
  epic: string;
  message: string;
  provenance?: 'LIVE_CAPITAL_API' | 'SIMULATED_LOCAL' | 'LEGACY_UNVERIFIED';
  brokerConfirmed?: boolean;
  dealReference?: string;
  dealId?: string;
  lifecycleState?: string;
}

export interface RiskCalculationResult {
  equity: number;
  availableMargin: number;
  leverage: number;
  marginFactorPct?: number;
  lotSize?: number;
  riskPercent: number;
  riskCash: number;
  slDistance: number;
  combinedRiskPerUnit?: number;
  minLot2LegRiskUsd?: number;
  epic: SymbolEpic;
  minDealSize: number;
  dealSizeIncrement: number;
  lot1: number;
  lot2: number;
  totalContracts: number;
  fundsRequired: number;
  maxLoss: number;
  marginUtilizationAfterPct?: number;
  openRiskAfterPct?: number;
  dailyLossHalted?: boolean;
  unprotectedManualExposure?: boolean;
  marginValid?: boolean;
  marginAvailable?: boolean;
  accountCurrency?: string;
  instrumentCurrency?: string;
  fxRateToAccount?: number;
  targetMarginBudgetUsd?: number;
  maxMarginAllocationUsd?: number;
  reason?: string;
}

export interface ClosedTradeRecord {
  id: string;
  dealId: string;
  epic: SymbolEpic;
  direction: 'BUY' | 'SELL';
  source: 'AUTO' | 'MANUAL' | 'CHART' | 'BROKER';
  legType?: 'EDGE_STOP' | 'PULLBACK_50' | 'LEG1' | 'LEG2' | 'MANUAL';
  status: 'CLOSED' | 'TAKE_PROFIT' | 'STOP_LOSS' | 'MANUAL_CLOSED' | 'REVERSAL_CLOSED' | 'CANCELLED' | 'AUTO_PENDING_EXPIRED_3B';
  size: number;
  entryPrice: number;
  exitPrice: number;
  realizedPnl: number;
  marginUsd?: number;
  leverage?: number;
  openTime: string;
  closeTime: string;
  notes?: string;
}

