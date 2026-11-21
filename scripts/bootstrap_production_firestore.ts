/**
 * YOUtra — Controlled Production Firestore Initialization Script
 *
 * Implements the remediated Controlled Production Firestore Initialization Plan (3A)
 * with mandatory structured pre-bootstrap reconciliation evidence validation:
 * 1. Single atomic Firestore transaction (`db.runTransaction`) with staged rollback on any error.
 * 2. Strict create-only semantics (`transaction.create`) for:
 *    - `terminal_trading_state/primary`
 *    - `terminal_system_control/deployment_authority`
 *    - `terminal_system_control/safety_state`
 *    - `terminal_operator_audit_logs/audit-bootstrap-<timestampMs>`
 * 3. Absolute abort (`ABORT_STATE_EXISTS`) if any target state/control document already exists.
 * 4. Mandatory structured Pre-Bootstrap Reconciliation Evidence (`reconciliationEvidence`) covering
 *    all 5 independent evidence domains (plain `--confirm-reconciled` boolean declarations are rejected):
 *    (a) Capital.com LIVE open positions snapshot (`/api/v1/positions`)
 *    (b) Capital.com LIVE working orders & partial-fill accounting (`/api/v1/workingorders`)
 *    (c) Capital.com broker confirmations & activity history (`/api/v1/confirms` & `/api/v1/history/activity`)
 *    (d) All unresolved Firestore execution intents (`terminal_execution_intents`)
 *    (e) Worker lease, fencing history & in-flight transmissions (`terminal_worker_lease/trading_engine_leader`)
 *    Bootstrap fails closed with zero writes if any required evidence is absent, stale (> 5 minutes),
 *    inconsistent across systems/timestamps/accounts, or carries uncertainty flags.
 *    NOTE: Firestore and Capital.com are NOT atomically reconciled across systems (`atomicCrossSystemClaim`
 *    must explicitly be `false`); bootstrap verifies point-in-time corroborated evidence and cross-checks
 *    Firestore state inside the create-only transaction.
 * 5. No hardcoded fencing epoch: requires explicit `verifiedHistoricalFencingEpoch` (integer >= 1) strictly
 *    greater than both historical lease fencingToken and observed fencing history.
 * 6. No fabricated production revision, image digest, or operator identity: requires explicit
 *    `verifiedProductionRevision`, `verifiedImageDigest` (`sha256:<64-hex>`), and `operatorId`.
 * 7. Zero worker leases created (`terminal_worker_lease` remains unwritten).
 * 8. Zero Capital.com network requests or mutations executed by this script.
 * 9. Zero modification of existing `terminal_vault`, `terminal_sessions`, `terminal_auth_attempts`,
 *    `terminal_execution_intents`, or `terminal_worker_lease`.
 * 10. All five instruments initialized in `WAITING_FOR_SIGNAL` and `MANUAL` (`autoMode: false`),
 *     using the default `ETHUSD` `atrDiv: 5`, `US100` `entryMode: 'first_crossover'`, and `0.5% + 0.5%` margin.
 * 11. Strict separation between local in-memory mock verification (`--test`) and production execution
 *     (`--confirm-production-bootstrap` + `--reconciliation-evidence-file <path>`).
 */

import fs from 'fs';
import { initializeApp, getApps, applicationDefault, cert, App as FirebaseAdminApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { UNRESOLVED_INTENT_STATUSES } from '../vaultStore';

export const DEFAULT_MAX_RECONCILIATION_AGE_MS = 5 * 60 * 1000; // 5 minutes maximum staleness
const MAX_CLOCK_SKEW_MS = 30 * 1000;

/**
 * Documented floating-point conservation tolerance for partial-fill quantities.
 * Capital.com's finest instrument deal-size increment across all 5 supported symbols is 0.0001 lots (BTCUSD).
 * 1e-8 is 10,000x smaller than the finest lot increment while absorbing IEEE-754 binary addition rounding
 * artifacts (e.g. 0.1 + 0.2 = 0.30000000000000004) without silently accepting any missing lot increment
 * or adjusting broker-reported quantities.
 */
export const PARTIAL_FILL_QTY_TOLERANCE = 1e-8;

export interface ReconciledBrokerPositionEvidence {
  dealId: string;
  epic: string;
  direction: 'BUY' | 'SELL';
  size: number;
  origin: 'CAPITAL_DIRECT_MANUAL' | 'YOUTRA_MANUAL' | 'UNKNOWN' | 'AUTO';
  reconciled: boolean;
  blocksAutonomousBootstrap: boolean;
}

export interface ReconciledWorkingOrderEvidence {
  dealId: string;
  epic: string;
  direction: 'BUY' | 'SELL';
  size: number;
  orderType: 'LIMIT' | 'STOP';
  origin: 'CAPITAL_DIRECT_MANUAL' | 'YOUTRA_MANUAL' | 'UNKNOWN' | 'AUTO';
  reconciled: boolean;
  blocksAutonomousBootstrap: boolean;
}

export type PartialFillOrderStatus = 'WORKING' | 'CANCELLED' | 'FULLY_FILLED';

export interface PartialFillReconciliationRecord {
  waveOrOrderRef: string;
  epic: string;
  orderStatus: PartialFillOrderStatus;
  requestedQty: number;
  filledQty: number;
  remainingQty: number;
  /** Required (>= 0, finite) when orderStatus === 'CANCELLED'; must be 0 or omitted when WORKING or FULLY_FILLED. */
  cancelledQty?: number;
  reconciled: boolean;
  brokerConfirmed: boolean;
  quantityUncertaintyFlags?: string[];
}

export interface PreBootstrapReconciliationEvidence {
  schemaVersion: 1;
  /** Must explicitly be false: Firestore and Capital.com are NOT atomically reconciled across systems. */
  atomicCrossSystemClaim: false;
  capitalEnvironment: 'LIVE';
  capitalAccountId: string;
  collectedByOperatorId: string;
  maxStalenessMs?: number;
  uncertaintyFlags: string[];
  capitalPositions: {
    fetchedAtMs: number;
    accountId: string;
    endpoint: '/api/v1/positions';
    httpStatus: number;
    openPositions: ReconciledBrokerPositionEvidence[];
    unreconciledCount: number;
  };
  capitalWorkingOrdersAndPartialFills: {
    fetchedAtMs: number;
    accountId: string;
    endpoint: '/api/v1/workingorders';
    httpStatus: number;
    workingOrders: ReconciledWorkingOrderEvidence[];
    partialFillsReviewed: boolean;
    unresolvedPartialFillsCount: number;
    partialFillRecords: PartialFillReconciliationRecord[];
  };
  capitalConfirmationsAndActivity: {
    fetchedAtMs: number;
    accountId: string;
    confirmsEndpoint: '/api/v1/confirms';
    activityEndpoint: '/api/v1/history/activity';
    activityWindowFromIso: string;
    activityWindowToIso: string;
    checkedDealReferences: string[];
    confirmedEventsCount: number;
    ambiguousOrUnmatchedEventsCount: number;
    missingConfirmationsCount: number;
  };
  firestoreExecutionIntents: {
    checkedAtMs: number;
    databaseId: string;
    queriedStatuses: string[];
    unresolvedIntentIds: string[];
    resolvedHistoricalIntentsCount: number;
  };
  workerLeaseAndFencingHistory: {
    checkedAtMs: number;
    leaseDocPath: 'terminal_worker_lease/trading_engine_leader';
    leaseExists: boolean;
    leaseStatus: 'NONE' | 'released' | 'expired' | 'active';
    highestObservedFencingToken: number;
    inFlightMutatingRequestsCount: number;
    unreconciledActiveTransmissionsCount: number;
    historicalLeaseWorkerIds: string[];
  };
}

export const REQUIRED_EPICS = ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'] as const;
export type RequiredSymbolEpic = (typeof REQUIRED_EPICS)[number];

export interface CanonicalSymbolStrategyConfig {
  atrLen: number;
  atrDiv: number;
  greenBuy: number;
  redExit: number;
  redSell: number;
  greenCover: number;
  stAtrLen: number;
  stFactor: number;
  entryMode: 'first_crossover' | 'while_holds';
  useHighLow: boolean;
  useSupertrend: boolean;
  exitOnSupertrendFlip: boolean;
  autoMode: boolean;
  lot1MarginPct: number;
  lot2MarginPct: number;
  lot1Size: number;
  lot2Size: number;
  preset?: string;
}

export interface CanonicalProductionConfig {
  configSource: string;
  configSourcePath?: string;
  capturedAtIso?: string;
  maxMarginAllocationUsd: number;
  riskPercent: number;
  symbolConfigs: Record<RequiredSymbolEpic, CanonicalSymbolStrategyConfig>;
}

export interface BootstrapProductionParams {
  verifiedProductionRevision: string;
  verifiedImageDigest: string;
  operatorId: string;
  verifiedHistoricalFencingEpoch: number;
  reconciliationEvidence: PreBootstrapReconciliationEvidence;
  canonicalConfig: CanonicalProductionConfig;
  targetDatabaseId?: string;
  nowMs?: number;
}

export interface RecoverMissingStateParams {
  verifiedProductionRevision: string;
  verifiedImageDigest: string;
  operatorId: string;
  verifiedHistoricalFencingEpoch: number;
  reconciliationEvidence: PreBootstrapReconciliationEvidence;
  canonicalConfig?: CanonicalProductionConfig;
  targetDatabaseId?: string;
  nowMs?: number;
}

export interface BootstrapResult {
  ok: boolean;
  reason?: string;
  idempotentNoOp?: boolean;
  missingOrInvalidField?: string;
  tradingStateCreated?: boolean;
  deploymentAuthorityCreated?: boolean;
  safetyStateCreated?: boolean;
  auditLogCreated?: boolean;
  existingDocuments?: string[];
  createdDocuments?: string[];
  details?: Record<string, any>;
}

export const TARGET_COLLECTIONS = {
  TRADING_STATE: 'terminal_trading_state',
  SYSTEM_CONTROL: 'terminal_system_control',
  WORKER_LEASE: 'terminal_worker_lease',
  EXECUTION_INTENTS: 'terminal_execution_intents',
  OPERATOR_AUDIT_LOGS: 'terminal_operator_audit_logs',
  VAULT: 'terminal_vault',
  SESSIONS: 'terminal_sessions',
  AUTH_ATTEMPTS: 'terminal_auth_attempts',
} as const;

export const TARGET_DOC_IDS = {
  TRADING_STATE_PRIMARY: 'primary',
  DEPLOYMENT_AUTHORITY: 'deployment_authority',
  SAFETY_STATE: 'safety_state',
  WORKER_LEASE_LEADER: 'trading_engine_leader',
  VAULT_PRIMARY: 'primary',
} as const;

const SHA256_DIGEST_REGEX = /^sha256:[a-f0-9]{64}$/;

export const INITIAL_SAVED_SYMBOL_CONFIGS = {
  XAUUSD: {
    atrLen: 5,
    atrDiv: 5,
    greenBuy: 2,
    redExit: 1,
    redSell: 2,
    greenCover: 1,
    stAtrLen: 1,
    stFactor: 2.1,
    entryMode: 'while_holds',
    useHighLow: false,
    useSupertrend: true,
    exitOnSupertrendFlip: false,
    autoMode: false,
    lot1MarginPct: 0.5,
    lot2MarginPct: 0.5,
    lot1Size: 0.01,
    lot2Size: 0.01,
    preset: 'scalp',
  },
  US100: {
    atrLen: 5,
    atrDiv: 5,
    greenBuy: 2,
    redExit: 1,
    redSell: 2,
    greenCover: 1,
    stAtrLen: 1,
    stFactor: 2.1,
    entryMode: 'first_crossover',
    useHighLow: false,
    useSupertrend: true,
    exitOnSupertrendFlip: false,
    autoMode: false,
    lot1MarginPct: 0.5,
    lot2MarginPct: 0.5,
    lot1Size: 0,
    lot2Size: 0,
    preset: 'scalp',
  },
  ETHUSD: {
    atrLen: 5,
    atrDiv: 5,
    greenBuy: 2,
    redExit: 1,
    redSell: 2,
    greenCover: 1,
    stAtrLen: 1,
    stFactor: 2.1,
    entryMode: 'while_holds',
    useHighLow: false,
    useSupertrend: true,
    exitOnSupertrendFlip: false,
    autoMode: false,
    lot1MarginPct: 0.5,
    lot2MarginPct: 0.5,
    lot1Size: 0.038,
    lot2Size: 0.038,
    preset: 'custom',
  },
  BTCUSD: {
    atrLen: 5,
    atrDiv: 5,
    greenBuy: 2,
    redExit: 1,
    redSell: 2,
    greenCover: 1,
    stAtrLen: 1,
    stFactor: 2.1,
    entryMode: 'while_holds',
    useHighLow: false,
    useSupertrend: true,
    exitOnSupertrendFlip: false,
    autoMode: false,
    lot1MarginPct: 0.5,
    lot2MarginPct: 0.5,
    lot1Size: 0.001,
    lot2Size: 0.001,
    preset: 'scalp',
  },
  USOIL: {
    atrLen: 5,
    atrDiv: 5,
    greenBuy: 2,
    redExit: 1,
    redSell: 2,
    greenCover: 1,
    stAtrLen: 1,
    stFactor: 2.1,
    entryMode: 'while_holds',
    useHighLow: false,
    useSupertrend: true,
    exitOnSupertrendFlip: false,
    autoMode: false,
    lot1MarginPct: 0.5,
    lot2MarginPct: 0.5,
    lot1Size: 0.9,
    lot2Size: 0.9,
    preset: 'scalp',
  },
} as const;

function buildEmptyWaveState(isoNow: string) {
  return {
    waveId: null,
    state: 'WAITING_FOR_SIGNAL',
    direction: null,
    setupBrickIndex: 0,
    frozenBrickSize: 0,
    leg1SetupPrice: 0,
    leg1OrderId: null,
    leg1PositionId: null,
    leg1ActualEntryPrice: 0,
    leg1TargetTp: 0,
    leg1Status: 'NONE',
    leg1RemainingQty: 0,
    leg2MidpointPrice: 0,
    leg2TargetTp: 0,
    leg2OrderId: null,
    leg2PositionId: null,
    leg2ActualEntryPrice: 0,
    leg2Status: 'NONE',
    leg2RemainingQty: 0,
    reversalExitPrice: 0,
    plannedRiskUsd: 0,
    leg2PlannedQty: 0,
    signalKey: null,
    modeVersionAtCreation: 1,
    updatedAt: isoNow,
  };
}

function validateEvidenceTimestamp(
  tsMs: unknown,
  label: string,
  nowMs: number,
  maxAgeMs: number
): string | null {
  if (typeof tsMs !== 'number' || !Number.isFinite(tsMs) || tsMs <= 0) {
    return `ABORT_MISSING_RECONCILIATION_EVIDENCE: ${label} timestamp is missing or invalid.`;
  }
  if (tsMs > nowMs + MAX_CLOCK_SKEW_MS) {
    return `ABORT_RECONCILIATION_INCONSISTENT: ${label} timestamp (${new Date(tsMs).toISOString()}) is in the future relative to ${new Date(nowMs).toISOString()}.`;
  }
  const ageMs = nowMs - tsMs;
  if (ageMs > maxAgeMs) {
    return `ABORT_STALE_RECONCILIATION_EVIDENCE: ${label} is stale (${Math.round(ageMs / 1000)}s old, maximum allowed ${Math.round(maxAgeMs / 1000)}s).`;
  }
  return null;
}

function isFiniteNonNegativeNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

function isFinitePositiveNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0;
}

function isPositiveInteger(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1;
}

/**
 * Strictly validates canonical production strategy, risk, and allocation configuration.
 * NEVER invents guessed defaults for missing fields — fails closed reporting the exact missing setting.
 */
export function validateCanonicalProductionConfig(
  raw: CanonicalProductionConfig | undefined | null
):
  | { ok: true; config: CanonicalProductionConfig }
  | { ok: false; missingOrInvalidField: string; reason: string } {
  if (!raw || typeof raw !== 'object') {
    return {
      ok: false,
      missingOrInvalidField: 'canonicalConfig',
      reason:
        'ABORT_MISSING_CANONICAL_SETTING: canonicalConfig is required from an authoritative source (hardcoded defaults are prohibited).',
    };
  }
  const source = typeof raw.configSource === 'string' ? raw.configSource.trim() : '';
  if (!source) {
    return {
      ok: false,
      missingOrInvalidField: 'canonicalConfig.configSource',
      reason: 'ABORT_MISSING_CANONICAL_SETTING: canonicalConfig.configSource must identify the authoritative configuration source.',
    };
  }
  if (!isFinitePositiveNumber(raw.maxMarginAllocationUsd)) {
    return {
      ok: false,
      missingOrInvalidField: 'canonicalConfig.maxMarginAllocationUsd',
      reason: `ABORT_MISSING_CANONICAL_SETTING: canonicalConfig.maxMarginAllocationUsd is missing or invalid (${String((raw as any).maxMarginAllocationUsd)}).`,
    };
  }
  if (!isFinitePositiveNumber(raw.riskPercent)) {
    return {
      ok: false,
      missingOrInvalidField: 'canonicalConfig.riskPercent',
      reason: `ABORT_MISSING_CANONICAL_SETTING: canonicalConfig.riskPercent is missing or invalid (${String((raw as any).riskPercent)}).`,
    };
  }
  if (!raw.symbolConfigs || typeof raw.symbolConfigs !== 'object') {
    return {
      ok: false,
      missingOrInvalidField: 'canonicalConfig.symbolConfigs',
      reason: 'ABORT_MISSING_CANONICAL_SETTING: canonicalConfig.symbolConfigs is missing.',
    };
  }

  const normalizedSymbols = {} as Record<RequiredSymbolEpic, CanonicalSymbolStrategyConfig>;
  for (const ep of REQUIRED_EPICS) {
    const cfg = (raw.symbolConfigs as Record<string, any>)[ep];
    if (!cfg || typeof cfg !== 'object') {
      return {
        ok: false,
        missingOrInvalidField: `symbolConfigs.${ep}`,
        reason: `ABORT_MISSING_CANONICAL_SETTING: Missing saved configuration for instrument ${ep}.`,
      };
    }
    const positiveFields: Array<keyof CanonicalSymbolStrategyConfig> = [
      'atrLen',
      'atrDiv',
      'stAtrLen',
      'stFactor',
      'lot1MarginPct',
      'lot2MarginPct',
    ];
    for (const f of positiveFields) {
      if (!isFinitePositiveNumber(cfg[f])) {
        return {
          ok: false,
          missingOrInvalidField: `symbolConfigs.${ep}.${f}`,
          reason: `ABORT_MISSING_CANONICAL_SETTING: symbolConfigs.${ep}.${f} is missing or not a positive finite number (${String(cfg[f])}).`,
        };
      }
    }
    const intFields: Array<keyof CanonicalSymbolStrategyConfig> = ['greenBuy', 'redExit', 'redSell', 'greenCover'];
    for (const f of intFields) {
      if (!isPositiveInteger(cfg[f])) {
        return {
          ok: false,
          missingOrInvalidField: `symbolConfigs.${ep}.${f}`,
          reason: `ABORT_MISSING_CANONICAL_SETTING: symbolConfigs.${ep}.${f} must be a positive integer (${String(cfg[f])}).`,
        };
      }
    }
    if (cfg.entryMode !== 'first_crossover' && cfg.entryMode !== 'while_holds') {
      return {
        ok: false,
        missingOrInvalidField: `symbolConfigs.${ep}.entryMode`,
        reason: `ABORT_MISSING_CANONICAL_SETTING: symbolConfigs.${ep}.entryMode must be 'first_crossover' or 'while_holds' (${String(cfg.entryMode)}).`,
      };
    }
    const boolFields: Array<keyof CanonicalSymbolStrategyConfig> = [
      'useHighLow',
      'useSupertrend',
      'exitOnSupertrendFlip',
      'autoMode',
    ];
    for (const f of boolFields) {
      if (typeof cfg[f] !== 'boolean') {
        return {
          ok: false,
          missingOrInvalidField: `symbolConfigs.${ep}.${f}`,
          reason: `ABORT_MISSING_CANONICAL_SETTING: symbolConfigs.${ep}.${f} must be an explicit boolean (${String(cfg[f])}).`,
        };
      }
    }
    const nonNegFields: Array<keyof CanonicalSymbolStrategyConfig> = ['lot1Size', 'lot2Size'];
    for (const f of nonNegFields) {
      if (!isFiniteNonNegativeNumber(cfg[f])) {
        return {
          ok: false,
          missingOrInvalidField: `symbolConfigs.${ep}.${f}`,
          reason: `ABORT_MISSING_CANONICAL_SETTING: symbolConfigs.${ep}.${f} must be a finite number >= 0 (${String(cfg[f])}).`,
        };
      }
    }
    normalizedSymbols[ep] = {
      atrLen: cfg.atrLen,
      atrDiv: cfg.atrDiv,
      greenBuy: cfg.greenBuy,
      redExit: cfg.redExit,
      redSell: cfg.redSell,
      greenCover: cfg.greenCover,
      stAtrLen: cfg.stAtrLen,
      stFactor: cfg.stFactor,
      entryMode: cfg.entryMode,
      useHighLow: cfg.useHighLow,
      useSupertrend: cfg.useSupertrend,
      exitOnSupertrendFlip: cfg.exitOnSupertrendFlip,
      autoMode: cfg.autoMode,
      lot1MarginPct: cfg.lot1MarginPct,
      lot2MarginPct: cfg.lot2MarginPct,
      lot1Size: cfg.lot1Size,
      lot2Size: cfg.lot2Size,
      ...(typeof cfg.preset === 'string' && cfg.preset.trim() ? { preset: cfg.preset.trim() } : {}),
    };
  }

  return {
    ok: true,
    config: {
      configSource: source,
      configSourcePath: raw.configSourcePath,
      capturedAtIso: raw.capturedAtIso,
      maxMarginAllocationUsd: raw.maxMarginAllocationUsd,
      riskPercent: raw.riskPercent,
      symbolConfigs: normalizedSymbols,
    },
  };
}

/**
 * Loads canonical production configuration from an authoritative saved snapshot file
 * (either direct CanonicalProductionConfig JSON or saved live_station_state.json format)
 * without inventing guessed defaults for any missing setting.
 */
export function loadCanonicalProductionConfigFromFile(filePath: string):
  | { ok: true; config: CanonicalProductionConfig }
  | { ok: false; missingOrInvalidField: string; reason: string } {
  if (!filePath || !fs.existsSync(filePath)) {
    return {
      ok: false,
      missingOrInvalidField: 'canonicalConfigFile',
      reason: `ABORT_MISSING_CANONICAL_SETTING: Canonical configuration file not found at ${filePath || '(empty)'}.`,
    };
  }
  let raw: any;
  try {
    raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err: any) {
    return {
      ok: false,
      missingOrInvalidField: 'canonicalConfigFile',
      reason: `ABORT_MISSING_CANONICAL_SETTING: Failed to parse JSON from ${filePath}: ${err?.message || err}`,
    };
  }
  const primaryPortfolio = Array.isArray(raw?.portfolios) ? raw.portfolios[0] : null;
  const candidate: CanonicalProductionConfig = {
    configSource: typeof raw?.configSource === 'string' && raw.configSource.trim()
      ? raw.configSource.trim()
      : 'CANONICAL_STATE_FILE',
    configSourcePath: filePath,
    capturedAtIso: typeof raw?.capturedAtIso === 'string' ? raw.capturedAtIso : undefined,
    maxMarginAllocationUsd:
      raw?.maxMarginAllocationUsd ?? primaryPortfolio?.maxMarginAllocationUsd,
    riskPercent: raw?.riskPercent ?? primaryPortfolio?.riskPercent,
    symbolConfigs: raw?.symbolConfigs,
  };
  return validateCanonicalProductionConfig(candidate);
}

/**
 * Enforces exact raw-quantity conservation on broker-reported partial-fill records without
 * silently rounding or adjusting quantities:
 * - Active working order ('WORKING' / 'FULLY_FILLED'): filledQty + remainingQty = requestedQty
 * - Cancelled order ('CANCELLED'): filledQty + remainingQty + cancelledQty = requestedQty
 */
export function validatePartialFillQuantityConservation(
  pf: PartialFillReconciliationRecord | undefined | null
): { ok: true } | { ok: false; reason: string } {
  if (!pf || typeof pf !== 'object') {
    return { ok: false, reason: 'ABORT_UNRECONCILED_EXPOSURE: Partial fill record is missing or invalid.' };
  }
  const ref = typeof pf.waveOrOrderRef === 'string' ? pf.waveOrOrderRef.trim() : '';
  const epic = typeof pf.epic === 'string' ? pf.epic.trim() : '';
  if (!ref || !epic) {
    return {
      ok: false,
      reason: 'ABORT_UNRECONCILED_EXPOSURE: Partial fill record requires non-empty waveOrOrderRef and epic.',
    };
  }
  if (pf.quantityUncertaintyFlags !== undefined) {
    if (!Array.isArray(pf.quantityUncertaintyFlags)) {
      return {
        ok: false,
        reason: `ABORT_RECONCILIATION_UNCERTAIN: Partial fill record (${ref}) has invalid quantityUncertaintyFlags.`,
      };
    }
    if (pf.quantityUncertaintyFlags.length > 0) {
      return {
        ok: false,
        reason: `ABORT_RECONCILIATION_UNCERTAIN: Partial fill record (${ref}) carries quantity uncertainty: ${pf.quantityUncertaintyFlags.join('; ')}.`,
      };
    }
  }
  if (pf.reconciled !== true || pf.brokerConfirmed !== true) {
    return {
      ok: false,
      reason: `ABORT_UNRECONCILED_EXPOSURE: Partial fill record (${ref}) has unverified broker quantities (reconciled=${String(pf.reconciled)}, brokerConfirmed=${String(pf.brokerConfirmed)}).`,
    };
  }
  if (pf.orderStatus !== 'WORKING' && pf.orderStatus !== 'CANCELLED' && pf.orderStatus !== 'FULLY_FILLED') {
    return {
      ok: false,
      reason: `ABORT_RECONCILIATION_UNCERTAIN: Partial fill record (${ref}) requires explicit orderStatus ('WORKING' | 'CANCELLED' | 'FULLY_FILLED'), got ${String((pf as any).orderStatus)}.`,
    };
  }
  if (!isFinitePositiveNumber(pf.requestedQty)) {
    return {
      ok: false,
      reason: `ABORT_UNRECONCILED_EXPOSURE: Partial fill record (${ref}) has missing, non-finite, or non-positive requestedQty (${String((pf as any).requestedQty)}).`,
    };
  }
  if (!isFiniteNonNegativeNumber(pf.filledQty)) {
    return {
      ok: false,
      reason: `ABORT_UNRECONCILED_EXPOSURE: Partial fill record (${ref}) has missing, negative, or non-finite filledQty (${String((pf as any).filledQty)}).`,
    };
  }
  if (!isFiniteNonNegativeNumber(pf.remainingQty)) {
    return {
      ok: false,
      reason: `ABORT_UNRECONCILED_EXPOSURE: Partial fill record (${ref}) has missing, negative, or non-finite remainingQty (${String((pf as any).remainingQty)}).`,
    };
  }

  if (pf.orderStatus === 'CANCELLED') {
    if (!isFiniteNonNegativeNumber(pf.cancelledQty)) {
      return {
        ok: false,
        reason: `ABORT_UNRECONCILED_EXPOSURE: Cancelled order (${ref}) requires explicit non-negative finite cancelledQty (got ${String((pf as any).cancelledQty)}).`,
      };
    }
    const accountedQty = pf.filledQty + pf.remainingQty + pf.cancelledQty;
    const diff = accountedQty - pf.requestedQty;
    if (diff < -PARTIAL_FILL_QTY_TOLERANCE) {
      return {
        ok: false,
        reason: `ABORT_UNRECONCILED_EXPOSURE: Cancelled order (${ref}) under-accounted quantities (${pf.filledQty} + ${pf.remainingQty} + ${pf.cancelledQty} = ${accountedQty} < requestedQty ${pf.requestedQty}, diff=${diff}, tol=${PARTIAL_FILL_QTY_TOLERANCE}).`,
      };
    }
    if (diff > PARTIAL_FILL_QTY_TOLERANCE) {
      return {
        ok: false,
        reason: `ABORT_UNRECONCILED_EXPOSURE: Cancelled order (${ref}) over-accounted quantities (${pf.filledQty} + ${pf.remainingQty} + ${pf.cancelledQty} = ${accountedQty} > requestedQty ${pf.requestedQty}, diff=+${diff}, tol=${PARTIAL_FILL_QTY_TOLERANCE}).`,
      };
    }
    return { ok: true };
  }

  // Active order ('WORKING' or 'FULLY_FILLED'): cancelledQty must be absent or 0
  if (pf.cancelledQty !== undefined && (!isFiniteNonNegativeNumber(pf.cancelledQty) || pf.cancelledQty > PARTIAL_FILL_QTY_TOLERANCE)) {
    return {
      ok: false,
      reason: `ABORT_RECONCILIATION_INCONSISTENT: Active ${pf.orderStatus} order (${ref}) cannot have non-zero cancelledQty (${String(pf.cancelledQty)}).`,
    };
  }
  if (pf.orderStatus === 'FULLY_FILLED' && pf.remainingQty > PARTIAL_FILL_QTY_TOLERANCE) {
    return {
      ok: false,
      reason: `ABORT_RECONCILIATION_INCONSISTENT: FULLY_FILLED order (${ref}) cannot have positive remainingQty (${pf.remainingQty}).`,
    };
  }

  const accountedQty = pf.filledQty + pf.remainingQty;
  const diff = accountedQty - pf.requestedQty;
  if (diff < -PARTIAL_FILL_QTY_TOLERANCE) {
    return {
      ok: false,
      reason: `ABORT_UNRECONCILED_EXPOSURE: Active order (${ref}) under-accounted quantities (${pf.filledQty} + ${pf.remainingQty} = ${accountedQty} < requestedQty ${pf.requestedQty}, diff=${diff}, tol=${PARTIAL_FILL_QTY_TOLERANCE}).`,
    };
  }
  if (diff > PARTIAL_FILL_QTY_TOLERANCE) {
    return {
      ok: false,
      reason: `ABORT_UNRECONCILED_EXPOSURE: Active order (${ref}) over-accounted quantities (${pf.filledQty} + ${pf.remainingQty} = ${accountedQty} > requestedQty ${pf.requestedQty}, diff=+${diff}, tol=${PARTIAL_FILL_QTY_TOLERANCE}).`,
    };
  }

  return { ok: true };
}

/**
 * Validates that all 5 mandatory pre-bootstrap reconciliation evidence domains are present,
 * fresh, mutually consistent, free of uncertainty flags, and free of unverified/blocking exposure,
 * without ever claiming atomic cross-system reconciliation between Firestore and Capital.com.
 */
export function validatePreBootstrapReconciliationEvidence(
  evidence: PreBootstrapReconciliationEvidence | undefined | null,
  params: { operatorId: string; verifiedHistoricalFencingEpoch: number; targetDatabaseId?: string; nowMs: number }
): { ok: true; effectiveMaxAgeMs: number } | { ok: false; reason: string } {
  if (!evidence || typeof evidence !== 'object') {
    return {
      ok: false,
      reason:
        'ABORT_MISSING_RECONCILIATION_EVIDENCE: Structured pre-bootstrap reconciliation evidence covering all 5 required Capital.com LIVE and Firestore domains is required (boolean declarations are rejected).',
    };
  }
  if (evidence.schemaVersion !== 1) {
    return {
      ok: false,
      reason: `ABORT_INVALID_RECONCILIATION_EVIDENCE: schemaVersion must be 1 (received ${String((evidence as any).schemaVersion)}).`,
    };
  }
  if ((evidence as any).atomicCrossSystemClaim !== false) {
    return {
      ok: false,
      reason:
        'ABORT_INVALID_RECONCILIATION_CLAIM: atomicCrossSystemClaim must explicitly be false — Firestore and Capital.com are NOT atomically reconciled across systems.',
    };
  }
  if (evidence.capitalEnvironment !== 'LIVE') {
    return {
      ok: false,
      reason: `ABORT_RECONCILIATION_INCONSISTENT: capitalEnvironment must strictly equal "LIVE" (received ${String((evidence as any).capitalEnvironment)}).`,
    };
  }
  const accountId = typeof evidence.capitalAccountId === 'string' ? evidence.capitalAccountId.trim() : '';
  if (!accountId) {
    return {
      ok: false,
      reason: 'ABORT_MISSING_RECONCILIATION_EVIDENCE: capitalAccountId is required.',
    };
  }
  const collectedBy = typeof evidence.collectedByOperatorId === 'string' ? evidence.collectedByOperatorId.trim() : '';
  if (!collectedBy || collectedBy !== params.operatorId) {
    return {
      ok: false,
      reason: `ABORT_RECONCILIATION_INCONSISTENT: collectedByOperatorId (${collectedBy || 'empty'}) must match executing operatorId (${params.operatorId}).`,
    };
  }

  let effectiveMaxAgeMs = DEFAULT_MAX_RECONCILIATION_AGE_MS;
  if (evidence.maxStalenessMs !== undefined) {
    if (
      typeof evidence.maxStalenessMs !== 'number' ||
      !Number.isFinite(evidence.maxStalenessMs) ||
      evidence.maxStalenessMs <= 0 ||
      evidence.maxStalenessMs > DEFAULT_MAX_RECONCILIATION_AGE_MS
    ) {
      return {
        ok: false,
        reason: `ABORT_INVALID_RECONCILIATION_EVIDENCE: maxStalenessMs must be > 0 and <= ${DEFAULT_MAX_RECONCILIATION_AGE_MS}ms (5 minutes).`,
      };
    }
    effectiveMaxAgeMs = evidence.maxStalenessMs;
  }

  if (!Array.isArray(evidence.uncertaintyFlags)) {
    return {
      ok: false,
      reason: 'ABORT_MISSING_RECONCILIATION_EVIDENCE: uncertaintyFlags must be an explicit array.',
    };
  }
  if (evidence.uncertaintyFlags.length > 0) {
    return {
      ok: false,
      reason: `ABORT_RECONCILIATION_UNCERTAIN: Reconciliation evidence contains unresolved uncertainty flags: ${evidence.uncertaintyFlags.join('; ')}.`,
    };
  }

  // Domain 1: Capital.com LIVE open positions
  const posEv = evidence.capitalPositions;
  if (!posEv || typeof posEv !== 'object') {
    return { ok: false, reason: 'ABORT_MISSING_RECONCILIATION_EVIDENCE: Missing capitalPositions evidence.' };
  }
  const posTsErr = validateEvidenceTimestamp(posEv.fetchedAtMs, 'capitalPositions.fetchedAtMs', params.nowMs, effectiveMaxAgeMs);
  if (posTsErr) return { ok: false, reason: posTsErr };
  if (posEv.accountId !== accountId || posEv.endpoint !== '/api/v1/positions' || posEv.httpStatus !== 200) {
    return {
      ok: false,
      reason: 'ABORT_RECONCILIATION_INCONSISTENT: capitalPositions accountId/endpoint/httpStatus failed verification.',
    };
  }
  if (!Array.isArray(posEv.openPositions) || posEv.unreconciledCount !== 0) {
    return {
      ok: false,
      reason: `ABORT_UNRECONCILED_EXPOSURE: capitalPositions has invalid array or unreconciledCount=${String(posEv.unreconciledCount)}.`,
    };
  }
  for (const p of posEv.openPositions) {
    if (
      !p ||
      !p.dealId ||
      !p.epic ||
      !isFinitePositiveNumber(p.size) ||
      p.reconciled !== true ||
      p.blocksAutonomousBootstrap === true ||
      p.origin === 'UNKNOWN' ||
      p.origin === 'AUTO'
    ) {
      return {
        ok: false,
        reason: `ABORT_UNRECONCILED_EXPOSURE: Open Capital.com LIVE position (${p?.dealId || 'unknown'} / ${p?.epic || '?'}) has origin=${p?.origin}, size=${String((p as any)?.size)}, reconciled=${p?.reconciled}, blocksAutonomousBootstrap=${p?.blocksAutonomousBootstrap}.`,
      };
    }
  }

  // Domain 2: Capital.com LIVE working orders & partial fills
  const woEv = evidence.capitalWorkingOrdersAndPartialFills;
  if (!woEv || typeof woEv !== 'object') {
    return { ok: false, reason: 'ABORT_MISSING_RECONCILIATION_EVIDENCE: Missing capitalWorkingOrdersAndPartialFills evidence.' };
  }
  const woTsErr = validateEvidenceTimestamp(
    woEv.fetchedAtMs,
    'capitalWorkingOrdersAndPartialFills.fetchedAtMs',
    params.nowMs,
    effectiveMaxAgeMs
  );
  if (woTsErr) return { ok: false, reason: woTsErr };
  if (woEv.accountId !== accountId || woEv.endpoint !== '/api/v1/workingorders' || woEv.httpStatus !== 200) {
    return {
      ok: false,
      reason: 'ABORT_RECONCILIATION_INCONSISTENT: capitalWorkingOrdersAndPartialFills accountId/endpoint/httpStatus failed verification.',
    };
  }
  if (woEv.partialFillsReviewed !== true || woEv.unresolvedPartialFillsCount !== 0 || !Array.isArray(woEv.workingOrders) || !Array.isArray(woEv.partialFillRecords)) {
    return {
      ok: false,
      reason: `ABORT_UNRECONCILED_EXPOSURE: Working orders or partial fills remain unreviewed/unresolved (partialFillsReviewed=${String(woEv.partialFillsReviewed)}, unresolvedPartialFillsCount=${String(woEv.unresolvedPartialFillsCount)}).`,
    };
  }
  for (const wo of woEv.workingOrders) {
    if (
      !wo ||
      !wo.dealId ||
      !wo.epic ||
      !isFinitePositiveNumber(wo.size) ||
      wo.reconciled !== true ||
      wo.blocksAutonomousBootstrap === true ||
      wo.origin === 'UNKNOWN' ||
      wo.origin === 'AUTO'
    ) {
      return {
        ok: false,
        reason: `ABORT_UNRECONCILED_EXPOSURE: Working order (${wo?.dealId || 'unknown'}) is unreconciled, has invalid size=${String((wo as any)?.size)}, or has blocking/unknown origin (${wo?.origin}).`,
      };
    }
  }
  for (const pf of woEv.partialFillRecords) {
    const qtyCheck = validatePartialFillQuantityConservation(pf);
    if (qtyCheck.ok === false) {
      return { ok: false, reason: qtyCheck.reason };
    }
  }

  // Domain 3: Broker confirmations & activity history
  const actEv = evidence.capitalConfirmationsAndActivity;
  if (!actEv || typeof actEv !== 'object') {
    return { ok: false, reason: 'ABORT_MISSING_RECONCILIATION_EVIDENCE: Missing capitalConfirmationsAndActivity evidence.' };
  }
  const actTsErr = validateEvidenceTimestamp(
    actEv.fetchedAtMs,
    'capitalConfirmationsAndActivity.fetchedAtMs',
    params.nowMs,
    effectiveMaxAgeMs
  );
  if (actTsErr) return { ok: false, reason: actTsErr };
  const fromMs = Date.parse(actEv.activityWindowFromIso || '');
  const toMs = Date.parse(actEv.activityWindowToIso || '');
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || fromMs >= toMs) {
    return {
      ok: false,
      reason: 'ABORT_RECONCILIATION_INCONSISTENT: capitalConfirmationsAndActivity requires valid activityWindowFromIso < activityWindowToIso.',
    };
  }
  const windowToErr = validateEvidenceTimestamp(
    toMs,
    'capitalConfirmationsAndActivity.activityWindowToIso',
    params.nowMs,
    effectiveMaxAgeMs
  );
  if (windowToErr) return { ok: false, reason: windowToErr };
  if (
    actEv.accountId !== accountId ||
    actEv.confirmsEndpoint !== '/api/v1/confirms' ||
    actEv.activityEndpoint !== '/api/v1/history/activity' ||
    !Array.isArray(actEv.checkedDealReferences) ||
    typeof actEv.confirmedEventsCount !== 'number' ||
    actEv.confirmedEventsCount < 0
  ) {
    return {
      ok: false,
      reason: 'ABORT_RECONCILIATION_INCONSISTENT: capitalConfirmationsAndActivity metadata failed verification.',
    };
  }
  if (actEv.ambiguousOrUnmatchedEventsCount !== 0 || actEv.missingConfirmationsCount !== 0) {
    return {
      ok: false,
      reason: `ABORT_RECONCILIATION_UNCERTAIN: Broker confirmations/activity contains unmatched/missing events (ambiguousOrUnmatched=${actEv.ambiguousOrUnmatchedEventsCount}, missingConfirmations=${actEv.missingConfirmationsCount}).`,
    };
  }

  // Domain 4: All unresolved Firestore execution intents
  const intEv = evidence.firestoreExecutionIntents;
  if (!intEv || typeof intEv !== 'object') {
    return { ok: false, reason: 'ABORT_MISSING_RECONCILIATION_EVIDENCE: Missing firestoreExecutionIntents evidence.' };
  }
  const intTsErr = validateEvidenceTimestamp(
    intEv.checkedAtMs,
    'firestoreExecutionIntents.checkedAtMs',
    params.nowMs,
    effectiveMaxAgeMs
  );
  if (intTsErr) return { ok: false, reason: intTsErr };
  const dbId = typeof intEv.databaseId === 'string' ? intEv.databaseId.trim() : '';
  if (!dbId || (params.targetDatabaseId && dbId !== params.targetDatabaseId)) {
    return {
      ok: false,
      reason: `ABORT_RECONCILIATION_INCONSISTENT: firestoreExecutionIntents.databaseId (${dbId || 'empty'}) does not match target database (${params.targetDatabaseId || 'required'}).`,
    };
  }
  if (!Array.isArray(intEv.queriedStatuses)) {
    return { ok: false, reason: 'ABORT_MISSING_RECONCILIATION_EVIDENCE: firestoreExecutionIntents.queriedStatuses must list queried unresolved statuses.' };
  }
  const missingStatuses = UNRESOLVED_INTENT_STATUSES.filter(s => !intEv.queriedStatuses.includes(s));
  if (missingStatuses.length > 0) {
    return {
      ok: false,
      reason: `ABORT_RECONCILIATION_INCONSISTENT: firestoreExecutionIntents query omitted unresolved status(es): ${missingStatuses.join(', ')}.`,
    };
  }
  if (!Array.isArray(intEv.unresolvedIntentIds) || intEv.unresolvedIntentIds.length > 0) {
    return {
      ok: false,
      reason: `ABORT_UNRESOLVED_INTENTS: Reconciliation evidence lists unresolved execution intent(s): ${(intEv.unresolvedIntentIds || []).join(', ')}.`,
    };
  }

  // Domain 5: Worker lease, fencing history & in-flight transmissions
  const leaseEv = evidence.workerLeaseAndFencingHistory;
  if (!leaseEv || typeof leaseEv !== 'object') {
    return { ok: false, reason: 'ABORT_MISSING_RECONCILIATION_EVIDENCE: Missing workerLeaseAndFencingHistory evidence.' };
  }
  const leaseTsErr = validateEvidenceTimestamp(
    leaseEv.checkedAtMs,
    'workerLeaseAndFencingHistory.checkedAtMs',
    params.nowMs,
    effectiveMaxAgeMs
  );
  if (leaseTsErr) return { ok: false, reason: leaseTsErr };
  if (leaseEv.leaseDocPath !== 'terminal_worker_lease/trading_engine_leader') {
    return {
      ok: false,
      reason: 'ABORT_RECONCILIATION_INCONSISTENT: workerLeaseAndFencingHistory.leaseDocPath must be terminal_worker_lease/trading_engine_leader.',
    };
  }
  if (
    (leaseEv.leaseExists === false && leaseEv.leaseStatus !== 'NONE') ||
    (leaseEv.leaseExists === true && leaseEv.leaseStatus !== 'released' && leaseEv.leaseStatus !== 'expired')
  ) {
    return {
      ok: false,
      reason: `ABORT_ACTIVE_OR_ORPHANED_LEASE: Worker lease evidence reports leaseExists=${leaseEv.leaseExists}, leaseStatus=${leaseEv.leaseStatus}.`,
    };
  }
  if (leaseEv.inFlightMutatingRequestsCount !== 0 || leaseEv.unreconciledActiveTransmissionsCount !== 0) {
    return {
      ok: false,
      reason: `ABORT_ACTIVE_OR_ORPHANED_LEASE: Worker lease evidence reports inFlight=${leaseEv.inFlightMutatingRequestsCount}, unreconciledTransmissions=${leaseEv.unreconciledActiveTransmissionsCount}.`,
    };
  }
  if (
    typeof leaseEv.highestObservedFencingToken !== 'number' ||
    !Number.isInteger(leaseEv.highestObservedFencingToken) ||
    leaseEv.highestObservedFencingToken < 0 ||
    leaseEv.highestObservedFencingToken >= params.verifiedHistoricalFencingEpoch
  ) {
    return {
      ok: false,
      reason: `ABORT_FENCING_EPOCH_TOO_LOW: verifiedHistoricalFencingEpoch (${params.verifiedHistoricalFencingEpoch}) must be strictly greater than highestObservedFencingToken (${String(leaseEv.highestObservedFencingToken)}).`,
    };
  }

  return { ok: true, effectiveMaxAgeMs };
}

/**
 * Executes the atomic create-only bootstrap transaction.
 * Compatible with real Firestore or an injected atomic mock transaction for testing.
 */
export async function bootstrapProductionFirestoreAtomic(
  db: {
    collection: (name: string) => {
      doc: (id: string) => any;
      where?: (field: string, op: string, value: any) => any;
    };
    runTransaction: <T>(updateFunction: (transaction: any) => Promise<T>) => Promise<T>;
  },
  params: BootstrapProductionParams
): Promise<BootstrapResult> {
  const revision = typeof params?.verifiedProductionRevision === 'string' ? params.verifiedProductionRevision.trim() : '';
  const digest = typeof params?.verifiedImageDigest === 'string' ? params.verifiedImageDigest.trim() : '';
  const operator = typeof params?.operatorId === 'string' ? params.operatorId.trim() : '';
  const epoch = params?.verifiedHistoricalFencingEpoch;
  const nowMs = typeof params?.nowMs === 'number' && Number.isFinite(params.nowMs) ? params.nowMs : Date.now();

  if (!revision || revision.includes('placeholder') || revision.includes('unknown')) {
    return {
      ok: false,
      reason: 'INVALID_ARGUMENT: verifiedProductionRevision must be an explicit, non-empty Cloud Run revision name.',
    };
  }
  if (!digest || !SHA256_DIGEST_REGEX.test(digest)) {
    return {
      ok: false,
      reason: 'INVALID_ARGUMENT: verifiedImageDigest must be an immutable sha256:<64-lowercase-hex> image digest.',
    };
  }
  if (!operator) {
    return {
      ok: false,
      reason: 'INVALID_ARGUMENT: operatorId must be a non-empty authenticated operator identifier.',
    };
  }
  if (typeof epoch !== 'number' || !Number.isInteger(epoch) || epoch < 1) {
    return {
      ok: false,
      reason: 'INVALID_ARGUMENT: verifiedHistoricalFencingEpoch must be an explicit integer >= 1.',
    };
  }

  // Canonical production settings are mandatory. Reject missing or invalid
  // configuration before evidence processing or any Firestore transaction.
  const configCheck = validateCanonicalProductionConfig(params?.canonicalConfig);
  if (configCheck.ok === false) {
    return {
      ok: false,
      missingOrInvalidField: configCheck.missingOrInvalidField,
      reason: configCheck.reason,
    };
  }
  const validatedConfig = configCheck.config;

  // Pre-transaction strict validation of all 5 mandatory reconciliation evidence domains
  const evidenceCheck = validatePreBootstrapReconciliationEvidence(params?.reconciliationEvidence, {
    operatorId: operator,
    verifiedHistoricalFencingEpoch: epoch,
    targetDatabaseId: params?.targetDatabaseId,
    nowMs,
  });
  if (evidenceCheck.ok === false) {
    return {
      ok: false,
      reason: evidenceCheck.reason,
    };
  }

  const evidence = params.reconciliationEvidence;
  const stateRef = db.collection(TARGET_COLLECTIONS.TRADING_STATE).doc(TARGET_DOC_IDS.TRADING_STATE_PRIMARY);
  const authRef = db.collection(TARGET_COLLECTIONS.SYSTEM_CONTROL).doc(TARGET_DOC_IDS.DEPLOYMENT_AUTHORITY);
  const safetyRef = db.collection(TARGET_COLLECTIONS.SYSTEM_CONTROL).doc(TARGET_DOC_IDS.SAFETY_STATE);
  const leaseRef = db.collection(TARGET_COLLECTIONS.WORKER_LEASE).doc(TARGET_DOC_IDS.WORKER_LEASE_LEADER);
  const intentsCol = db.collection(TARGET_COLLECTIONS.EXECUTION_INTENTS);

  try {
    return await db.runTransaction(async transaction => {
      const isoNow = new Date(nowMs).toISOString();
      const auditDocId = `audit-bootstrap-${nowMs}`;
      const auditRef = db.collection(TARGET_COLLECTIONS.OPERATOR_AUDIT_LOGS).doc(auditDocId);

      const [stateSnap, authSnap, safetySnap, leaseSnap, auditSnap] = await Promise.all([
        transaction.get(stateRef),
        transaction.get(authRef),
        transaction.get(safetyRef),
        transaction.get(leaseRef),
        transaction.get(auditRef),
      ]);

      // 1. ABSOLUTE ABORT: If any target bootstrap document already exists, fail closed with 0 writes.
      if (stateSnap.exists || authSnap.exists || safetySnap.exists || auditSnap.exists) {
        return {
          ok: false,
          reason: `ABORT_STATE_EXISTS: Target bootstrap document(s) already exist (trading_state=${stateSnap.exists}, deployment_authority=${authSnap.exists}, safety_state=${safetySnap.exists}, audit_doc=${auditSnap.exists}). Bootstrap aborted with zero writes.`,
        };
      }

      // 2. Cross-check worker lease snapshot against both fail-closed safety rules AND submitted evidence.
      if (leaseSnap.exists) {
        const leaseData = leaseSnap.data() || {};
        const leaseStatus = String(leaseData.status || '');
        const leaseExpiresAtMs = Number(leaseData.expiresAtMs || 0);
        const inFlight = Number(leaseData.inFlightMutatingRequests || 0);
        const activeTx = Array.isArray(leaseData.activeTransmissions) ? leaseData.activeTransmissions : [];
        const hasUnreconciledTx = activeTx.some((t: any) => t && (t.status !== 'RECONCILED' || !t.operatorCleared));
        const historicalToken = Number(leaseData.fencingToken || 0);

        if (!evidence.workerLeaseAndFencingHistory.leaseExists) {
          return {
            ok: false,
            reason:
              'ABORT_RECONCILIATION_INCONSISTENT: Evidence claimed workerLease.leaseExists=false, but Firestore terminal_worker_lease/trading_engine_leader exists.',
          };
        }
        if (historicalToken > evidence.workerLeaseAndFencingHistory.highestObservedFencingToken) {
          return {
            ok: false,
            reason: `ABORT_RECONCILIATION_INCONSISTENT: Firestore lease fencingToken (${historicalToken}) exceeds evidence.highestObservedFencingToken (${evidence.workerLeaseAndFencingHistory.highestObservedFencingToken}).`,
          };
        }
        if ((leaseStatus === 'active' && leaseExpiresAtMs > nowMs) || inFlight > 0 || hasUnreconciledTx) {
          return {
            ok: false,
            reason: `ABORT_ACTIVE_OR_ORPHANED_LEASE: Existing worker lease (${leaseData.workerId || 'unknown'}) has status=${leaseStatus}, inFlightMutatingRequests=${inFlight}, unreconciledTx=${hasUnreconciledTx}. Bootstrap aborted.`,
          };
        }
        if (historicalToken >= epoch) {
          return {
            ok: false,
            reason: `ABORT_FENCING_EPOCH_TOO_LOW: verifiedHistoricalFencingEpoch (${epoch}) must be strictly greater than existing historical lease fencingToken (${historicalToken}).`,
          };
        }
      } else if (evidence.workerLeaseAndFencingHistory.leaseExists) {
        return {
          ok: false,
          reason:
            'ABORT_RECONCILIATION_INCONSISTENT: Evidence claimed workerLease.leaseExists=true, but Firestore terminal_worker_lease/trading_engine_leader does not exist.',
        };
      }

      // 3. Verify zero unresolved execution intents exist in terminal_execution_intents.
      let intentsSnap: { docs: Array<{ id: string; data: () => any }> } = { docs: [] };
      if (typeof intentsCol.where === 'function') {
        const q = intentsCol.where('status', 'in', [...UNRESOLVED_INTENT_STATUSES]);
        intentsSnap = await transaction.get(q);
      } else if (typeof transaction.getCollection === 'function') {
        intentsSnap = await transaction.getCollection(TARGET_COLLECTIONS.EXECUTION_INTENTS);
      }

      const unresolvedIds: string[] = [];
      for (const doc of intentsSnap.docs || []) {
        const d = doc.data() || {};
        if (UNRESOLVED_INTENT_STATUSES.includes(d.status)) {
          unresolvedIds.push(doc.id || d.intentId || 'unknown');
        }
      }
      if (unresolvedIds.length > 0) {
        return {
          ok: false,
          reason: `ABORT_UNRESOLVED_INTENTS: Found ${unresolvedIds.length} unresolved execution intent(s) (${unresolvedIds.join(', ')}). Reconcile before bootstrap.`,
        };
      }

      const resolvedSymbolConfigs = JSON.parse(JSON.stringify(validatedConfig.symbolConfigs));
      const resolvedMaxMarginAllocationUsd = validatedConfig.maxMarginAllocationUsd;
      const resolvedRiskPercent = validatedConfig.riskPercent;
      const resolvedConfigSource = validatedConfig.configSource;

      const initialTradingState = {
        version: 1,
        waveStates: {
          XAUUSD: buildEmptyWaveState(isoNow),
          US100: buildEmptyWaveState(isoNow),
          ETHUSD: buildEmptyWaveState(isoNow),
          BTCUSD: buildEmptyWaveState(isoNow),
          USOIL: buildEmptyWaveState(isoNow),
        },
        autoDealRegistry: {},
        consumedSignalKeys: {},
        firstCrossoverWaitSignalKey: {},
        completedWaveDir: {
          XAUUSD: null,
          US100: null,
          ETHUSD: null,
          BTCUSD: null,
          USOIL: null,
        },
        completedWaveIds: {
          XAUUSD: 0,
          US100: 0,
          ETHUSD: 0,
          BTCUSD: 0,
          USOIL: 0,
        },
        symbolConfigs: resolvedSymbolConfigs,
        maxMarginAllocationUsd: resolvedMaxMarginAllocationUsd,
        riskPercent: resolvedRiskPercent,
        modeVersions: {
          XAUUSD: 1,
          US100: 1,
          ETHUSD: 1,
          BTCUSD: 1,
          USOIL: 1,
        },
        intentLinks: {},
        reconciliationMetadata: {
          lastReconciledAt: isoNow,
          workerId: 'bootstrap-admin',
          fencingToken: 0,
          source: 'OPERATOR_RECOVERY' as const,
        },
        workerId: 'bootstrap-admin',
        fencingToken: 0,
        revision,
        updatedAtMs: nowMs,
        updatedAt: isoNow,
      };

      const initialDeploymentAuthority = {
        authorizedProductionRevision: revision,
        authorityState: 'PAUSED' as const,
        activeFencingEpoch: epoch,
        updatedAtMs: nowMs,
        reason: `Initial atomic create-only bootstrap by ${operator} in PAUSED state.`,
        notes: `Immutable image digest: ${digest}`,
      };

      const initialSafetyState = {
        emergencyStop: true,
        globalPaused: true,
        updatedAtMs: nowMs,
        updatedAt: isoNow,
        updatedByOperatorId: operator,
        updatedBySessionId: 'bootstrap-cli',
        reason: `Initial fail-closed production safety state created during atomic bootstrap for revision ${revision}.`,
      };

      const initialAuditLog = {
        auditId: auditDocId,
        endpoint: 'CLI:scripts/bootstrap_production_firestore.ts',
        action: 'BOOTSTRAP_PRODUCTION_FIRESTORE',
        operatorId: operator,
        sessionId: null,
        outcome: 'EXECUTED' as const,
        reason: 'Atomic create-only initialization of primary trading state, PAUSED deployment authority, and fail-closed safety state after structured 5-domain evidence verification.',
        details: {
          authorizedProductionRevision: revision,
          verifiedImageDigest: digest,
          authorityState: 'PAUSED',
          activeFencingEpoch: epoch,
          emergencyStop: true,
          globalPaused: true,
          configSource: resolvedConfigSource,
          maxMarginAllocationUsd: resolvedMaxMarginAllocationUsd,
          riskPercent: resolvedRiskPercent,
          atomicCrossSystemReconciliationClaimed: false,
          evidenceSummary: {
            capitalEnvironment: evidence.capitalEnvironment,
            capitalAccountId: evidence.capitalAccountId,
            positionsFetchedAtIso: new Date(evidence.capitalPositions.fetchedAtMs).toISOString(),
            openPositionsCount: evidence.capitalPositions.openPositions.length,
            workingOrdersFetchedAtIso: new Date(evidence.capitalWorkingOrdersAndPartialFills.fetchedAtMs).toISOString(),
            workingOrdersCount: evidence.capitalWorkingOrdersAndPartialFills.workingOrders.length,
            partialFillRecordsChecked: evidence.capitalWorkingOrdersAndPartialFills.partialFillRecords.length,
            activityFetchedAtIso: new Date(evidence.capitalConfirmationsAndActivity.fetchedAtMs).toISOString(),
            checkedDealReferencesCount: evidence.capitalConfirmationsAndActivity.checkedDealReferences.length,
            intentsCheckedAtIso: new Date(evidence.firestoreExecutionIntents.checkedAtMs).toISOString(),
            intentsDatabaseId: evidence.firestoreExecutionIntents.databaseId,
            workerLeaseCheckedAtIso: new Date(evidence.workerLeaseAndFencingHistory.checkedAtMs).toISOString(),
            highestObservedFencingToken: evidence.workerLeaseAndFencingHistory.highestObservedFencingToken,
          },
        },
        timestampMs: nowMs,
        timestampIso: isoNow,
      };

      // 4. Stage strict create-only writes inside the single atomic transaction.
      transaction.create(stateRef, initialTradingState);
      transaction.create(authRef, initialDeploymentAuthority);
      transaction.create(safetyRef, initialSafetyState);
      transaction.create(auditRef, initialAuditLog);

      return {
        ok: true,
        tradingStateCreated: true,
        deploymentAuthorityCreated: true,
        safetyStateCreated: true,
        auditLogCreated: true,
        details: {
          tradingStateDoc: `${TARGET_COLLECTIONS.TRADING_STATE}/${TARGET_DOC_IDS.TRADING_STATE_PRIMARY}`,
          deploymentAuthorityDoc: `${TARGET_COLLECTIONS.SYSTEM_CONTROL}/${TARGET_DOC_IDS.DEPLOYMENT_AUTHORITY}`,
          safetyStateDoc: `${TARGET_COLLECTIONS.SYSTEM_CONTROL}/${TARGET_DOC_IDS.SAFETY_STATE}`,
          auditLogDoc: `${TARGET_COLLECTIONS.OPERATOR_AUDIT_LOGS}/${auditDocId}`,
          authorizedRevision: revision,
          authorityState: 'PAUSED',
          activeFencingEpoch: epoch,
          emergencyStop: true,
          globalPaused: true,
          configSource: resolvedConfigSource,
          atomicCrossSystemReconciliationClaimed: false,
          imageDigest: digest,
          operator,
          createdAt: isoNow,
        },
      };
    });
  } catch (err: any) {
    return {
      ok: false,
      reason: `TRANSACTION_ABORTED: ${err?.message || String(err)}`,
    };
  }
}

/**
 * Safe, idempotent, create-only recovery for partially missing production Firestore state documents.
 *
 * Guarantees:
 * 1. NEVER overwrites any existing Firestore document (strict `transaction.create` ONLY for missing docs).
 * 2. NEVER uses INITIAL_SAVED_SYMBOL_CONFIGS or hardcoded riskPercent/maxMarginAllocationUsd defaults —
 *    requires a fully validated `canonicalConfig` whenever `terminal_trading_state/primary` is missing.
 * 3. Preserves all 5 instruments' saved configuration, risk, and margin allocation values verbatim.
 * 4. Keeps `deployment_authority` PAUSED (aborts if an existing `deployment_authority` is not PAUSED).
 * 5. Creates missing `safety_state` with `emergencyStop: true` and `globalPaused: true`.
 * 6. Cross-checks worker lease, fencing epoch, and zero unresolved intents inside the same atomic transaction.
 * 7. Records a complete immutable audit trail entry for every recovery execution (including idempotent no-op).
 */
export async function recoverMissingProductionFirestoreStateAtomic(
  db: {
    collection: (name: string) => {
      doc: (id: string) => any;
      where?: (field: string, op: string, value: any) => any;
    };
    runTransaction: <T>(updateFunction: (transaction: any) => Promise<T>) => Promise<T>;
  },
  params: RecoverMissingStateParams
): Promise<BootstrapResult> {
  const revision = typeof params?.verifiedProductionRevision === 'string' ? params.verifiedProductionRevision.trim() : '';
  const digest = typeof params?.verifiedImageDigest === 'string' ? params.verifiedImageDigest.trim() : '';
  const operator = typeof params?.operatorId === 'string' ? params.operatorId.trim() : '';
  const epoch = params?.verifiedHistoricalFencingEpoch;
  const nowMs = typeof params?.nowMs === 'number' && Number.isFinite(params.nowMs) ? params.nowMs : Date.now();

  if (!revision || revision.includes('placeholder') || revision.includes('unknown')) {
    return {
      ok: false,
      reason: 'INVALID_ARGUMENT: verifiedProductionRevision must be an explicit, non-empty Cloud Run revision name.',
    };
  }
  if (!digest || !SHA256_DIGEST_REGEX.test(digest)) {
    return {
      ok: false,
      reason: 'INVALID_ARGUMENT: verifiedImageDigest must be an immutable sha256:<64-lowercase-hex> image digest.',
    };
  }
  if (!operator) {
    return {
      ok: false,
      reason: 'INVALID_ARGUMENT: operatorId must be a non-empty authenticated operator identifier.',
    };
  }
  if (typeof epoch !== 'number' || !Number.isInteger(epoch) || epoch < 1) {
    return {
      ok: false,
      reason: 'INVALID_ARGUMENT: verifiedHistoricalFencingEpoch must be an explicit integer >= 1.',
    };
  }

  const evidenceCheck = validatePreBootstrapReconciliationEvidence(params?.reconciliationEvidence, {
    operatorId: operator,
    verifiedHistoricalFencingEpoch: epoch,
    targetDatabaseId: params?.targetDatabaseId,
    nowMs,
  });
  if (evidenceCheck.ok === false) {
    return { ok: false, reason: evidenceCheck.reason };
  }

  // If canonicalConfig was supplied, validate it immediately before entering the transaction
  let validatedConfig: CanonicalProductionConfig | null = null;
  if (params.canonicalConfig !== undefined) {
    const cfgCheck = validateCanonicalProductionConfig(params.canonicalConfig);
    if (cfgCheck.ok === false) {
      return {
        ok: false,
        missingOrInvalidField: cfgCheck.missingOrInvalidField,
        reason: cfgCheck.reason,
      };
    }
    validatedConfig = cfgCheck.config;
  }

  const evidence = params.reconciliationEvidence;
  const stateRef = db.collection(TARGET_COLLECTIONS.TRADING_STATE).doc(TARGET_DOC_IDS.TRADING_STATE_PRIMARY);
  const authRef = db.collection(TARGET_COLLECTIONS.SYSTEM_CONTROL).doc(TARGET_DOC_IDS.DEPLOYMENT_AUTHORITY);
  const safetyRef = db.collection(TARGET_COLLECTIONS.SYSTEM_CONTROL).doc(TARGET_DOC_IDS.SAFETY_STATE);
  const leaseRef = db.collection(TARGET_COLLECTIONS.WORKER_LEASE).doc(TARGET_DOC_IDS.WORKER_LEASE_LEADER);
  const intentsCol = db.collection(TARGET_COLLECTIONS.EXECUTION_INTENTS);

  try {
    return await db.runTransaction(async transaction => {
      const isoNow = new Date(nowMs).toISOString();
      const auditDocId = `audit-recovery-${nowMs}`;
      const auditRef = db.collection(TARGET_COLLECTIONS.OPERATOR_AUDIT_LOGS).doc(auditDocId);

      const [stateSnap, authSnap, safetySnap, leaseSnap, auditSnap] = await Promise.all([
        transaction.get(stateRef),
        transaction.get(authRef),
        transaction.get(safetyRef),
        transaction.get(leaseRef),
        transaction.get(auditRef),
      ]);

      // 1. Existing deployment_authority must already be PAUSED during recovery (never mutate an ACTIVE deployment)
      if (authSnap.exists) {
        const existingAuth = authSnap.data() || {};
        if (existingAuth.authorityState !== 'PAUSED') {
          return {
            ok: false,
            reason: `ABORT_DEPLOYMENT_AUTHORITY_NOT_PAUSED: Existing terminal_system_control/deployment_authority has authorityState=${String(existingAuth.authorityState)}. Pause deployment authority before running recovery.`,
          };
        }
      }

      // 2. If terminal_trading_state/primary is missing, canonicalConfig is strictly mandatory (zero guessed defaults)
      if (!stateSnap.exists && !validatedConfig) {
        return {
          ok: false,
          missingOrInvalidField: 'canonicalConfig',
          reason:
            'ABORT_MISSING_CANONICAL_SETTING: terminal_trading_state/primary is missing and no validated canonicalConfig was provided. Refusing to invent default symbolConfigs/riskPercent/maxMarginAllocationUsd.',
        };
      }

      // 3. Cross-check worker lease & fencing history
      if (leaseSnap.exists) {
        const leaseData = leaseSnap.data() || {};
        const leaseStatus = String(leaseData.status || '');
        const leaseExpiresAtMs = Number(leaseData.expiresAtMs || 0);
        const inFlight = Number(leaseData.inFlightMutatingRequests || 0);
        const activeTx = Array.isArray(leaseData.activeTransmissions) ? leaseData.activeTransmissions : [];
        const hasUnreconciledTx = activeTx.some((t: any) => t && (t.status !== 'RECONCILED' || !t.operatorCleared));
        const historicalToken = Number(leaseData.fencingToken || 0);

        if (!evidence.workerLeaseAndFencingHistory.leaseExists) {
          return {
            ok: false,
            reason:
              'ABORT_RECONCILIATION_INCONSISTENT: Evidence claimed workerLease.leaseExists=false, but Firestore terminal_worker_lease/trading_engine_leader exists.',
          };
        }
        if (historicalToken > evidence.workerLeaseAndFencingHistory.highestObservedFencingToken) {
          return {
            ok: false,
            reason: `ABORT_RECONCILIATION_INCONSISTENT: Firestore lease fencingToken (${historicalToken}) exceeds evidence.highestObservedFencingToken (${evidence.workerLeaseAndFencingHistory.highestObservedFencingToken}).`,
          };
        }
        if ((leaseStatus === 'active' && leaseExpiresAtMs > nowMs) || inFlight > 0 || hasUnreconciledTx) {
          return {
            ok: false,
            reason: `ABORT_ACTIVE_OR_ORPHANED_LEASE: Existing worker lease (${leaseData.workerId || 'unknown'}) has status=${leaseStatus}, inFlightMutatingRequests=${inFlight}, unreconciledTx=${hasUnreconciledTx}. Recovery aborted.`,
          };
        }
        if (historicalToken >= epoch) {
          return {
            ok: false,
            reason: `ABORT_FENCING_EPOCH_TOO_LOW: verifiedHistoricalFencingEpoch (${epoch}) must be strictly greater than existing historical lease fencingToken (${historicalToken}).`,
          };
        }
      } else if (evidence.workerLeaseAndFencingHistory.leaseExists) {
        return {
          ok: false,
          reason:
            'ABORT_RECONCILIATION_INCONSISTENT: Evidence claimed workerLease.leaseExists=true, but Firestore terminal_worker_lease/trading_engine_leader does not exist.',
        };
      }

      // 4. Verify zero unresolved execution intents exist in Firestore
      let intentsSnap: { docs: Array<{ id: string; data: () => any }> } = { docs: [] };
      if (typeof intentsCol.where === 'function') {
        const q = intentsCol.where('status', 'in', [...UNRESOLVED_INTENT_STATUSES]);
        intentsSnap = await transaction.get(q);
      } else if (typeof transaction.getCollection === 'function') {
        intentsSnap = await transaction.getCollection(TARGET_COLLECTIONS.EXECUTION_INTENTS);
      }

      const unresolvedIds: string[] = [];
      for (const doc of intentsSnap.docs || []) {
        const d = doc.data() || {};
        if (UNRESOLVED_INTENT_STATUSES.includes(d.status)) {
          unresolvedIds.push(doc.id || d.intentId || 'unknown');
        }
      }
      if (unresolvedIds.length > 0) {
        return {
          ok: false,
          reason: `ABORT_UNRESOLVED_INTENTS: Found ${unresolvedIds.length} unresolved execution intent(s) (${unresolvedIds.join(', ')}). Reconcile before state recovery.`,
        };
      }

      const existingDocuments: string[] = [];
      const createdDocuments: string[] = [];
      let tradingStateCreated = false;
      let deploymentAuthorityCreated = false;
      let safetyStateCreated = false;

      if (stateSnap.exists) {
        existingDocuments.push(`${TARGET_COLLECTIONS.TRADING_STATE}/${TARGET_DOC_IDS.TRADING_STATE_PRIMARY}`);
      } else {
        const cfg = validatedConfig!;
        const initialTradingState = {
          version: 1,
          waveStates: {
            XAUUSD: buildEmptyWaveState(isoNow),
            US100: buildEmptyWaveState(isoNow),
            ETHUSD: buildEmptyWaveState(isoNow),
            BTCUSD: buildEmptyWaveState(isoNow),
            USOIL: buildEmptyWaveState(isoNow),
          },
          autoDealRegistry: {},
          consumedSignalKeys: {},
          firstCrossoverWaitSignalKey: {},
          completedWaveDir: {
            XAUUSD: null,
            US100: null,
            ETHUSD: null,
            BTCUSD: null,
            USOIL: null,
          },
          completedWaveIds: {
            XAUUSD: 0,
            US100: 0,
            ETHUSD: 0,
            BTCUSD: 0,
            USOIL: 0,
          },
          symbolConfigs: JSON.parse(JSON.stringify(cfg.symbolConfigs)),
          maxMarginAllocationUsd: cfg.maxMarginAllocationUsd,
          riskPercent: cfg.riskPercent,
          modeVersions: {
            XAUUSD: 1,
            US100: 1,
            ETHUSD: 1,
            BTCUSD: 1,
            USOIL: 1,
          },
          intentLinks: {},
          reconciliationMetadata: {
            lastReconciledAt: isoNow,
            workerId: 'operator-recovery',
            fencingToken: 0,
            source: 'OPERATOR_RECOVERY' as const,
          },
          workerId: 'operator-recovery',
          fencingToken: 0,
          revision,
          updatedAtMs: nowMs,
          updatedAt: isoNow,
        };
        transaction.create(stateRef, initialTradingState);
        tradingStateCreated = true;
        createdDocuments.push(`${TARGET_COLLECTIONS.TRADING_STATE}/${TARGET_DOC_IDS.TRADING_STATE_PRIMARY}`);
      }

      if (authSnap.exists) {
        existingDocuments.push(`${TARGET_COLLECTIONS.SYSTEM_CONTROL}/${TARGET_DOC_IDS.DEPLOYMENT_AUTHORITY}`);
      } else {
        transaction.create(authRef, {
          authorizedProductionRevision: revision,
          authorityState: 'PAUSED' as const,
          activeFencingEpoch: epoch,
          updatedAtMs: nowMs,
          reason: `Idempotent create-only recovery by ${operator} in PAUSED state.`,
          notes: `Immutable image digest: ${digest}`,
        });
        deploymentAuthorityCreated = true;
        createdDocuments.push(`${TARGET_COLLECTIONS.SYSTEM_CONTROL}/${TARGET_DOC_IDS.DEPLOYMENT_AUTHORITY}`);
      }

      if (safetySnap.exists) {
        existingDocuments.push(`${TARGET_COLLECTIONS.SYSTEM_CONTROL}/${TARGET_DOC_IDS.SAFETY_STATE}`);
      } else {
        transaction.create(safetyRef, {
          emergencyStop: true,
          globalPaused: true,
          updatedAtMs: nowMs,
          updatedAt: isoNow,
          updatedByOperatorId: operator,
          updatedBySessionId: 'recovery-cli',
          reason: `Fail-closed production safety state created during idempotent recovery for revision ${revision}.`,
        });
        safetyStateCreated = true;
        createdDocuments.push(`${TARGET_COLLECTIONS.SYSTEM_CONTROL}/${TARGET_DOC_IDS.SAFETY_STATE}`);
      }

      const idempotentNoOp = createdDocuments.length === 0;
      let auditLogCreated = false;
      if (!auditSnap.exists) {
        transaction.create(auditRef, {
          auditId: auditDocId,
          endpoint: 'CLI:scripts/bootstrap_production_firestore.ts#recover',
          action: 'RECOVER_PRODUCTION_FIRESTORE_STATE',
          operatorId: operator,
          sessionId: null,
          outcome: idempotentNoOp ? 'IDEMPOTENT_REPLAY' : 'EXECUTED',
          reason: idempotentNoOp
            ? 'Idempotent recovery verification: all target production state documents already exist (zero overwrites).'
            : `Create-only atomic recovery created missing document(s): ${createdDocuments.join(', ')} while preserving existing document(s): ${existingDocuments.join(', ') || 'none'}.`,
          details: {
            authorizedProductionRevision: revision,
            verifiedImageDigest: digest,
            authorityState: 'PAUSED',
            activeFencingEpoch: epoch,
            emergencyStop: true,
            globalPaused: true,
            idempotentNoOp,
            createdDocuments,
            existingDocuments,
            configSource: validatedConfig?.configSource || null,
            maxMarginAllocationUsd: validatedConfig?.maxMarginAllocationUsd ?? null,
            riskPercent: validatedConfig?.riskPercent ?? null,
            atomicCrossSystemReconciliationClaimed: false,
          },
          timestampMs: nowMs,
          timestampIso: isoNow,
        });
        auditLogCreated = true;
      }

      return {
        ok: true,
        idempotentNoOp,
        tradingStateCreated,
        deploymentAuthorityCreated,
        safetyStateCreated,
        auditLogCreated,
        existingDocuments,
        createdDocuments,
        details: {
          auditLogDoc: `${TARGET_COLLECTIONS.OPERATOR_AUDIT_LOGS}/${auditDocId}`,
          authorizedRevision: revision,
          authorityState: 'PAUSED',
          activeFencingEpoch: epoch,
          configSource: validatedConfig?.configSource || null,
          createdAt: isoNow,
        },
      };
    });
  } catch (err: any) {
    return {
      ok: false,
      reason: `TRANSACTION_ABORTED: ${err?.message || String(err)}`,
    };
  }
}

// ============================================================================
// SELF-CONTAINED IN-MEMORY ATOMIC TRANSACTION MOCK SUITE FOR VERIFICATION
// ============================================================================

export class MockFirestoreTransaction {
  private stagedCreates = new Map<string, any>();
  private stagedSets = new Map<string, any>();
  private readSnapshots = new Map<string, string | undefined>();
  private readCalledAfterWrite = false;
  private hasStagedWrite = false;

  constructor(
    private backingStore: Map<string, any>,
    private injectFailureOnCreatePath?: string | null,
    private onBeforeCreateHook?: ((path: string) => void) | null
  ) {}

  async get(refOrQuery: { path?: string; kind?: string; colName?: string; field?: string; op?: string; value?: any }) {
    if (this.hasStagedWrite) {
      this.readCalledAfterWrite = true;
      throw new Error('INVALID_TRANSACTION_ORDER: Firestore transactions require all reads to execute before any writes.');
    }

    if (refOrQuery.kind === 'query' && refOrQuery.colName) {
      const prefix = `${refOrQuery.colName}/`;
      const matchingDocs: Array<{ id: string; path: string; data: () => any }> = [];
      for (const [k, v] of this.backingStore.entries()) {
        if (k.startsWith(prefix)) {
          this.readSnapshots.set(k, JSON.stringify(v));
          const cloned = JSON.parse(JSON.stringify(v));
          if (refOrQuery.op === 'in' && Array.isArray(refOrQuery.value) && refOrQuery.field) {
            if (refOrQuery.value.includes(cloned[refOrQuery.field])) {
              matchingDocs.push({
                id: k.slice(prefix.length),
                path: k,
                data: () => JSON.parse(JSON.stringify(v)),
              });
            }
          } else {
            matchingDocs.push({
              id: k.slice(prefix.length),
              path: k,
              data: () => JSON.parse(JSON.stringify(v)),
            });
          }
        }
      }
      return {
        empty: matchingDocs.length === 0,
        size: matchingDocs.length,
        docs: matchingDocs,
      };
    }

    const docPath = String(refOrQuery.path || '');
    const raw = this.backingStore.get(docPath);
    this.readSnapshots.set(docPath, raw !== undefined ? JSON.stringify(raw) : undefined);
    return {
      exists: raw !== undefined,
      id: docPath.split('/').pop() || '',
      data: () => (raw !== undefined ? JSON.parse(JSON.stringify(raw)) : undefined),
    };
  }

  create(ref: { path: string }, data: any) {
    this.hasStagedWrite = true;
    if (this.onBeforeCreateHook) {
      this.onBeforeCreateHook(ref.path);
    }
    if (this.injectFailureOnCreatePath && ref.path === this.injectFailureOnCreatePath) {
      throw new Error(`SIMULATED_CREATE_FAILURE on ${ref.path}`);
    }
    if (this.stagedCreates.has(ref.path) || this.stagedSets.has(ref.path)) {
      throw new Error(`DUPLICATE_STAGED_WRITE_IN_TRANSACTION: ${ref.path}`);
    }
    this.stagedCreates.set(ref.path, JSON.parse(JSON.stringify(data)));
  }

  set(ref: { path: string }, data: any) {
    this.hasStagedWrite = true;
    this.stagedSets.set(ref.path, JSON.parse(JSON.stringify(data)));
  }

  commitToBackingStore(): void {
    if (this.readCalledAfterWrite) {
      throw new Error('TRANSACTION_COMMIT_REJECTED: Read after write detected.');
    }
    for (const [docPath, snapJson] of this.readSnapshots.entries()) {
      const currentVal = this.backingStore.get(docPath);
      const currentJson = currentVal !== undefined ? JSON.stringify(currentVal) : undefined;
      if (currentJson !== snapJson) {
        const err: any = new Error(`ABORTED_CONCURRENT_MODIFICATION: Document ${docPath} changed during transaction.`);
        err.code = 'ABORTED';
        throw err;
      }
    }
    for (const docPath of this.stagedCreates.keys()) {
      if (this.backingStore.has(docPath)) {
        const err: any = new Error(`ALREADY_EXISTS: Document ${docPath} already exists at commit boundary.`);
        err.code = 'ALREADY_EXISTS';
        throw err;
      }
    }
    for (const [docPath, val] of this.stagedCreates.entries()) {
      this.backingStore.set(docPath, val);
    }
    for (const [docPath, val] of this.stagedSets.entries()) {
      this.backingStore.set(docPath, val);
    }
  }
}

export class MockFirestoreDb {
  public store = new Map<string, any>();
  public injectFailureOnCreatePath: string | null = null;
  public onBeforeCreateHook: ((path: string) => void) | null = null;
  public transientAbortRemainingCount = 0;
  public transactionAttemptCount = 0;

  collection(colName: string) {
    return {
      doc: (docId: string) => ({
        path: `${colName}/${docId}`,
      }),
      where: (field: string, op: string, value: any) => ({
        kind: 'query',
        colName,
        field,
        op,
        value,
      }),
    };
  }

  async runTransaction<T>(fn: (tx: MockFirestoreTransaction) => Promise<T>, maxAttempts = 5): Promise<T> {
    let lastErr: any;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      this.transactionAttemptCount++;
      const tx = new MockFirestoreTransaction(
        this.store,
        this.injectFailureOnCreatePath,
        this.onBeforeCreateHook
      );
      try {
        const result = await fn(tx);
        if (this.transientAbortRemainingCount > 0) {
          this.transientAbortRemainingCount--;
          const abortErr: any = new Error('TRANSIENT_FIRESTORE_CONTENTION_ABORT');
          abortErr.code = 'ABORTED';
          throw abortErr;
        }
        tx.commitToBackingStore();
        return result;
      } catch (err: any) {
        lastErr = err;
        if (err?.code === 'ABORTED' && attempt < maxAttempts) {
          continue;
        }
        throw err;
      }
    }
    throw lastErr;
  }
}

export function buildValidTestEvidence(
  nowMs = 1763460000000,
  overrides: Partial<PreBootstrapReconciliationEvidence> = {}
): PreBootstrapReconciliationEvidence {
  const base: PreBootstrapReconciliationEvidence = {
    schemaVersion: 1,
    atomicCrossSystemClaim: false,
    capitalEnvironment: 'LIVE',
    capitalAccountId: 'LIVE-ACCT-101',
    collectedByOperatorId: 'Sanjay Jaiswal (Live)',
    maxStalenessMs: DEFAULT_MAX_RECONCILIATION_AGE_MS,
    uncertaintyFlags: [],
    capitalPositions: {
      fetchedAtMs: nowMs - 10_000,
      accountId: 'LIVE-ACCT-101',
      endpoint: '/api/v1/positions',
      httpStatus: 200,
      openPositions: [],
      unreconciledCount: 0,
    },
    capitalWorkingOrdersAndPartialFills: {
      fetchedAtMs: nowMs - 10_000,
      accountId: 'LIVE-ACCT-101',
      endpoint: '/api/v1/workingorders',
      httpStatus: 200,
      workingOrders: [],
      partialFillsReviewed: true,
      unresolvedPartialFillsCount: 0,
      partialFillRecords: [],
    },
    capitalConfirmationsAndActivity: {
      fetchedAtMs: nowMs - 10_000,
      accountId: 'LIVE-ACCT-101',
      confirmsEndpoint: '/api/v1/confirms',
      activityEndpoint: '/api/v1/history/activity',
      activityWindowFromIso: new Date(nowMs - 24 * 3600_000).toISOString(),
      activityWindowToIso: new Date(nowMs - 10_000).toISOString(),
      checkedDealReferences: ['REF-VERIFIED-001'],
      confirmedEventsCount: 1,
      ambiguousOrUnmatchedEventsCount: 0,
      missingConfirmationsCount: 0,
    },
    firestoreExecutionIntents: {
      checkedAtMs: nowMs - 8_000,
      databaseId: 'ai-studio-capitalcomrenkoa-51c13232-27aa-45fd-b7c0-88b3ace1042e',
      queriedStatuses: [...UNRESOLVED_INTENT_STATUSES],
      unresolvedIntentIds: [],
      resolvedHistoricalIntentsCount: 0,
    },
    workerLeaseAndFencingHistory: {
      checkedAtMs: nowMs - 8_000,
      leaseDocPath: 'terminal_worker_lease/trading_engine_leader',
      leaseExists: false,
      leaseStatus: 'NONE',
      highestObservedFencingToken: 0,
      inFlightMutatingRequestsCount: 0,
      unreconciledActiveTransmissionsCount: 0,
      historicalLeaseWorkerIds: [],
    },
  };
  return { ...base, ...overrides };
}

export function buildValidTestCanonicalConfig(): CanonicalProductionConfig {
  // Test fixture only. These values are deliberately distinct from production.
  // Never use this fixture to initialize or recover production Firestore.
  const symbolConfigs = JSON.parse(
    JSON.stringify(INITIAL_SAVED_SYMBOL_CONFIGS)
  ) as Record<RequiredSymbolEpic, CanonicalSymbolStrategyConfig>;

  // Match the captured production strategy's ETHUSD ATR divisor.
  symbolConfigs.ETHUSD.atrDiv = 5;

  return {
    configSource: 'TEST_FIXTURE_ONLY',
    maxMarginAllocationUsd: 321.45,
    riskPercent: 1.25,
    symbolConfigs,
  };
}

export async function runBootstrapVerificationTests(): Promise<boolean> {
  console.log('======================================================================');
  console.log('  RUNNING CONTROLLED FIRESTORE INITIALIZATION VERIFICATION TESTS      ');
  console.log('======================================================================\n');

  let passed = 0;
  const total = 27;
  const validDigest = 'sha256:2780c68f784401353f1f8d6a24f4519c672b7ed403eddcff3a8e8dc833d3b3d3';
  const validRevision = 'youtra-multi-portfolio-bot-00001-lf8';
  const targetDbId = 'ai-studio-capitalcomrenkoa-51c13232-27aa-45fd-b7c0-88b3ace1042e';
  const baseNow = 1763460000000;

  // TEST 1: Successful atomic initialization with valid 5-domain evidence, preserving vault & sessions
  {
    const mockDb = new MockFirestoreDb();
    mockDb.store.set('terminal_vault/primary', { brokerCreds: { ciphertext: 'enc-v1' } });
    mockDb.store.set('terminal_sessions/sess-123', { role: 'operator' });

    const res = await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: buildValidTestEvidence(baseNow),
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });

    const stateDoc = mockDb.store.get('terminal_trading_state/primary');
    const authDoc = mockDb.store.get('terminal_system_control/deployment_authority');
    const safetyDoc = mockDb.store.get('terminal_system_control/safety_state');
    const auditDoc = mockDb.store.get(`terminal_operator_audit_logs/audit-bootstrap-${baseNow}`);
    const leaseDoc = mockDb.store.get('terminal_worker_lease/trading_engine_leader');
    const vaultDoc = mockDb.store.get('terminal_vault/primary');

    if (
      res.ok &&
      stateDoc &&
      authDoc &&
      safetyDoc &&
      auditDoc &&
      auditDoc.details?.atomicCrossSystemReconciliationClaimed === false &&
      authDoc.authorityState === 'PAUSED' &&
      authDoc.authorizedProductionRevision === validRevision &&
      authDoc.activeFencingEpoch === 100 &&
      authDoc.notes?.includes(validDigest) &&
      safetyDoc.emergencyStop === true &&
      safetyDoc.globalPaused === true &&
      stateDoc.symbolConfigs.ETHUSD.atrDiv === 5 &&
      stateDoc.symbolConfigs.US100.entryMode === 'first_crossover' &&
      leaseDoc === undefined &&
      vaultDoc?.brokerCreds?.ciphertext === 'enc-v1'
    ) {
      console.log(`  [PASS] 1/${total} Clean atomic create-only bootstrap with 5-domain evidence verified`);
      passed++;
    } else {
      console.error(`  [FAIL] 1/${total} Clean atomic creation failed:`, res);
    }
  }

  // TEST 2: Strict abort if terminal_trading_state/primary already exists (0 writes)
  {
    const mockDb = new MockFirestoreDb();
    mockDb.store.set('terminal_trading_state/primary', { version: 1, existing: true });

    const res = await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: buildValidTestEvidence(baseNow),
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });

    const authDoc = mockDb.store.get('terminal_system_control/deployment_authority');
    const safetyDoc = mockDb.store.get('terminal_system_control/safety_state');
    if (!res.ok && res.reason?.includes('ABORT_STATE_EXISTS') && authDoc === undefined && safetyDoc === undefined) {
      console.log(`  [PASS] 2/${total} Pre-existing trading_state triggers fail-closed abort (0 writes)`);
      passed++;
    } else {
      console.error(`  [FAIL] 2/${total} Abort guard on existing trading_state failed:`, res);
    }
  }

  // TEST 3: Strict abort if deployment_authority or safety_state already exists (0 writes)
  {
    const mockDb = new MockFirestoreDb();
    mockDb.store.set('terminal_system_control/safety_state', { emergencyStop: true, globalPaused: true });

    const res = await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: buildValidTestEvidence(baseNow),
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });

    const stateDoc = mockDb.store.get('terminal_trading_state/primary');
    const authDoc = mockDb.store.get('terminal_system_control/deployment_authority');
    if (!res.ok && res.reason?.includes('ABORT_STATE_EXISTS') && stateDoc === undefined && authDoc === undefined) {
      console.log(`  [PASS] 3/${total} Pre-existing safety_state triggers fail-closed abort (0 writes)`);
      passed++;
    } else {
      console.error(`  [FAIL] 3/${total} Abort guard on existing safety_state failed:`, res);
    }
  }

  // TEST 4: Atomic rollback on mid-transaction failure
  {
    const mockDb = new MockFirestoreDb();
    mockDb.injectFailureOnCreatePath = 'terminal_system_control/safety_state';

    const res = await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: buildValidTestEvidence(baseNow),
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });

    if (!res.ok && res.reason?.includes('TRANSACTION_ABORTED') && mockDb.store.size === 0) {
      console.log(`  [PASS] 4/${total} Mid-transaction failure rolls back all earlier staged creates`);
      passed++;
    } else {
      console.error(`  [FAIL] 4/${total} Mid-transaction rollback failed:`, res);
    }
  }

  // TEST 5: Optimistic concurrency retry + concurrent create race abort
  {
    const mockDbRetry = new MockFirestoreDb();
    mockDbRetry.transientAbortRemainingCount = 2;
    const resRetry = await bootstrapProductionFirestoreAtomic(mockDbRetry as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: buildValidTestEvidence(baseNow),
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });

    const mockDbRace = new MockFirestoreDb();
    mockDbRace.onBeforeCreateHook = (docPath: string) => {
      if (docPath === 'terminal_trading_state/primary' && !mockDbRace.store.has('terminal_trading_state/primary')) {
        mockDbRace.store.set('terminal_trading_state/primary', { version: 99, concurrentWinner: true });
      }
    };
    const resRace = await bootstrapProductionFirestoreAtomic(mockDbRace as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: buildValidTestEvidence(baseNow),
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });

    if (
      resRetry.ok &&
      mockDbRetry.transactionAttemptCount === 3 &&
      !resRace.ok &&
      resRace.reason?.includes('ABORT_STATE_EXISTS') &&
      mockDbRace.store.get('terminal_trading_state/primary')?.version === 99
    ) {
      console.log(`  [PASS] 5/${total} Transient contention retries cleanly and concurrent create race aborts`);
      passed++;
    } else {
      console.error(`  [FAIL] 5/${total} Concurrency/retry verification failed:`, { resRetry, resRace });
    }
  }

  // TEST 6: Abort if unresolved execution intent exists in live terminal_execution_intents
  {
    const mockDb = new MockFirestoreDb();
    mockDb.store.set('terminal_execution_intents/intent-XAUUSD-w1-LEG1', {
      intentId: 'intent-XAUUSD-w1-LEG1',
      status: 'UNKNOWN_RECONCILIATION_REQUIRED',
    });

    const res = await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: buildValidTestEvidence(baseNow),
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });

    if (!res.ok && res.reason?.includes('ABORT_UNRESOLVED_INTENTS') && !mockDb.store.has('terminal_trading_state/primary')) {
      console.log(`  [PASS] 6/${total} Live unresolved execution intent in terminal_execution_intents blocks bootstrap`);
      passed++;
    } else {
      console.error(`  [FAIL] 6/${total} Unresolved execution intent check failed:`, res);
    }
  }

  // TEST 7: Abort if live worker lease is active, has in-flight requests, or historical fencingToken >= epoch
  {
    const mockDbInFlight = new MockFirestoreDb();
    mockDbInFlight.store.set('terminal_worker_lease/trading_engine_leader', {
      workerId: 'worker-old',
      status: 'expired',
      expiresAtMs: 1000,
      inFlightMutatingRequests: 1,
      fencingToken: 10,
    });

    const evInFlight = buildValidTestEvidence(baseNow, {
      workerLeaseAndFencingHistory: {
        checkedAtMs: baseNow - 5_000,
        leaseDocPath: 'terminal_worker_lease/trading_engine_leader',
        leaseExists: true,
        leaseStatus: 'expired',
        highestObservedFencingToken: 10,
        inFlightMutatingRequestsCount: 0,
        unreconciledActiveTransmissionsCount: 0,
        historicalLeaseWorkerIds: ['worker-old'],
      },
    });
    const resInFlight = await bootstrapProductionFirestoreAtomic(mockDbInFlight as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: evInFlight,
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });

    const mockDbEpoch = new MockFirestoreDb();
    mockDbEpoch.store.set('terminal_worker_lease/trading_engine_leader', {
      workerId: 'worker-old',
      status: 'released',
      expiresAtMs: 1000,
      inFlightMutatingRequests: 0,
      fencingToken: 250,
    });

    const evEpoch = buildValidTestEvidence(baseNow, {
      workerLeaseAndFencingHistory: {
        checkedAtMs: baseNow - 5_000,
        leaseDocPath: 'terminal_worker_lease/trading_engine_leader',
        leaseExists: true,
        leaseStatus: 'released',
        highestObservedFencingToken: 249, // Inconsistent with live Firestore 250!
        inFlightMutatingRequestsCount: 0,
        unreconciledActiveTransmissionsCount: 0,
        historicalLeaseWorkerIds: ['worker-old'],
      },
    });
    const resEpoch = await bootstrapProductionFirestoreAtomic(mockDbEpoch as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 250,
      reconciliationEvidence: evEpoch,
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });

    if (
      !resInFlight.ok &&
      resInFlight.reason?.includes('ABORT_ACTIVE_OR_ORPHANED_LEASE') &&
      !resEpoch.ok &&
      resEpoch.reason?.includes('ABORT_RECONCILIATION_INCONSISTENT')
    ) {
      console.log(`  [PASS] 7/${total} Live lease in-flight / inconsistent fencing history strictly aborts bootstrap`);
      passed++;
    } else {
      console.error(`  [FAIL] 7/${total} Lease / fencing validation failed:`, { resInFlight, resEpoch });
    }
  }

  // TEST 8: Reject missing reconciliationEvidence object
  {
    const mockDb = new MockFirestoreDb();
    const res = await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: undefined as any,
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });
    if (!res.ok && res.reason?.includes('ABORT_MISSING_RECONCILIATION_EVIDENCE') && mockDb.store.size === 0) {
      console.log(`  [PASS] 8/${total} Missing structured reconciliation evidence strictly aborts before transaction`);
      passed++;
    } else {
      console.error(`  [FAIL] 8/${total} Missing evidence guard failed:`, res);
    }
  }

  // TEST 9: Reject input validation defects (revision, sha256 digest, operator, fencing epoch)
  {
    const mockDb = new MockFirestoreDb();
    const ev = buildValidTestEvidence(baseNow);
    const r1 = await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: '',
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: ev,
      canonicalConfig: buildValidTestCanonicalConfig(),
      nowMs: baseNow,
    });
    const r2 = await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: 'sha256:not-64-hex',
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: ev,
      canonicalConfig: buildValidTestCanonicalConfig(),
      nowMs: baseNow,
    });
    const r3 = await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: '',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: ev,
      canonicalConfig: buildValidTestCanonicalConfig(),
      nowMs: baseNow,
    });
    const r4 = await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 0,
      reconciliationEvidence: ev,
      canonicalConfig: buildValidTestCanonicalConfig(),
      nowMs: baseNow,
    });
    if (!r1.ok && !r2.ok && !r3.ok && !r4.ok && mockDb.store.size === 0) {
      console.log(`  [PASS] 9/${total} Strict input validation rejects malformed revision, digest, operator, or epoch`);
      passed++;
    } else {
      console.error(`  [FAIL] 9/${total} Input validation failed:`, { r1, r2, r3, r4 });
    }
  }

  // TEST 10: All 5 instruments initialized to MANUAL & WAITING_FOR_SIGNAL with ETHUSD atrDiv=5 and US100 first_crossover
  {
    const mockDb = new MockFirestoreDb();
    await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: buildValidTestEvidence(baseNow),
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });

    const state = mockDb.store.get('terminal_trading_state/primary');
    const validEpics = ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'];
    const allWaiting = validEpics.every(ep => state.waveStates[ep]?.state === 'WAITING_FOR_SIGNAL');
    const allManual = validEpics.every(ep => state.symbolConfigs[ep]?.autoMode === false);
    const ethAtr5 = state.symbolConfigs.ETHUSD?.atrDiv === 5 && state.symbolConfigs.ETHUSD?.atrLen === 5;
    const us100Mode = state.symbolConfigs.US100?.entryMode === 'first_crossover';
    const emptyAutoDeals = Object.keys(state.autoDealRegistry).length === 0;

    if (allWaiting && allManual && ethAtr5 && us100Mode && emptyAutoDeals && state.riskPercent === 1.25 && state.maxMarginAllocationUsd === 321.45) {
      console.log(`  [PASS] 10/${total} All 5 instruments initialized to MANUAL & WAITING_FOR_SIGNAL with saved parameters preserved`);
      passed++;
    } else {
      console.error(`  [FAIL] 10/${total} Instrument state/config verification failed`);
    }
  }

  // TEST 11: Idempotent retry after successful bootstrap aborts cleanly without overwriting
  {
    const mockDb = new MockFirestoreDb();
    const first = await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: buildValidTestEvidence(baseNow),
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });
    const second = await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: 'youtra-multi-portfolio-bot-00099-new',
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 999,
      reconciliationEvidence: buildValidTestEvidence(baseNow + 99_000),
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow + 99_000,
    });

    const authDoc = mockDb.store.get('terminal_system_control/deployment_authority');
    if (
      first.ok &&
      !second.ok &&
      second.reason?.includes('ABORT_STATE_EXISTS') &&
      authDoc.authorizedProductionRevision === validRevision &&
      authDoc.activeFencingEpoch === 100
    ) {
      console.log(`  [PASS] 11/${total} Second bootstrap invocation aborts cleanly without overwriting initial documents`);
      passed++;
    } else {
      console.error(`  [FAIL] 11/${total} Idempotent retry protection failed:`, { first, second });
    }
  }

  // TEST 12: Reject stale reconciliation evidence (> 5 minutes old) and future-dated timestamps
  {
    const mockDb = new MockFirestoreDb();
    const staleEv = buildValidTestEvidence(baseNow);
    staleEv.capitalPositions.fetchedAtMs = baseNow - 6 * 60 * 1000; // 6 minutes old
    const rStale = await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: staleEv,
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });

    const futureEv = buildValidTestEvidence(baseNow);
    futureEv.firestoreExecutionIntents.checkedAtMs = baseNow + 120_000; // +2 min in future
    const rFuture = await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: futureEv,
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });

    if (
      !rStale.ok &&
      rStale.reason?.includes('ABORT_STALE_RECONCILIATION_EVIDENCE') &&
      !rFuture.ok &&
      rFuture.reason?.includes('ABORT_RECONCILIATION_INCONSISTENT') &&
      mockDb.store.size === 0
    ) {
      console.log(`  [PASS] 12/${total} Stale (>5m) or future-dated reconciliation evidence aborts bootstrap`);
      passed++;
    } else {
      console.error(`  [FAIL] 12/${total} Staleness/future timestamp guard failed:`, { rStale, rFuture });
    }
  }

  // TEST 13: Reject uncertainty flags or false claim of atomic cross-system reconciliation
  {
    const mockDb = new MockFirestoreDb();
    const uncertainEv = buildValidTestEvidence(baseNow, {
      uncertaintyFlags: ['CAPITAL_ACTIVITY_WINDOW_INCOMPLETE'],
    });
    const rUncertain = await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: uncertainEv,
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });

    const atomicClaimEv = buildValidTestEvidence(baseNow) as any;
    atomicClaimEv.atomicCrossSystemClaim = true;
    const rAtomic = await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: atomicClaimEv,
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });

    if (
      !rUncertain.ok &&
      rUncertain.reason?.includes('ABORT_RECONCILIATION_UNCERTAIN') &&
      !rAtomic.ok &&
      rAtomic.reason?.includes('ABORT_INVALID_RECONCILIATION_CLAIM') &&
      mockDb.store.size === 0
    ) {
      console.log(`  [PASS] 13/${total} Uncertainty flags and invalid atomic-cross-system claim abort bootstrap`);
      passed++;
    } else {
      console.error(`  [FAIL] 13/${total} Uncertainty/atomic-claim guard failed:`, { rUncertain, rAtomic });
    }
  }

  // TEST 14: Reject unverified/UNKNOWN open broker position or unresolved partial fill
  {
    const mockDb = new MockFirestoreDb();
    const unknownPosEv = buildValidTestEvidence(baseNow);
    unknownPosEv.capitalPositions.openPositions = [
      {
        dealId: 'DIAAAAUNKNOWN01',
        epic: 'XAUUSD',
        direction: 'BUY',
        size: 0.01,
        origin: 'UNKNOWN',
        reconciled: false,
        blocksAutonomousBootstrap: true,
      },
    ];
    const rUnknownPos = await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: unknownPosEv,
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });

    const partialFillEv = buildValidTestEvidence(baseNow);
    partialFillEv.capitalWorkingOrdersAndPartialFills.unresolvedPartialFillsCount = 1;
    const rPartial = await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: partialFillEv,
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });

    if (
      !rUnknownPos.ok &&
      rUnknownPos.reason?.includes('ABORT_UNRECONCILED_EXPOSURE') &&
      !rPartial.ok &&
      rPartial.reason?.includes('ABORT_UNRECONCILED_EXPOSURE') &&
      mockDb.store.size === 0
    ) {
      console.log(`  [PASS] 14/${total} Unverified open position and unresolved partial fill strictly abort bootstrap`);
      passed++;
    } else {
      console.error(`  [FAIL] 14/${total} Position/partial-fill guard failed:`, { rUnknownPos, rPartial });
    }
  }

  // TEST 15: Reject ambiguous activity/confirmations or missing confirmation evidence
  {
    const mockDb = new MockFirestoreDb();
    const ambigActEv = buildValidTestEvidence(baseNow);
    ambigActEv.capitalConfirmationsAndActivity.ambiguousOrUnmatchedEventsCount = 1;
    const rAmbig = await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: ambigActEv,
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });

    if (!rAmbig.ok && rAmbig.reason?.includes('ABORT_RECONCILIATION_UNCERTAIN') && mockDb.store.size === 0) {
      console.log(`  [PASS] 15/${total} Ambiguous/unmatched broker activity & confirms evidence aborts bootstrap`);
      passed++;
    } else {
      console.error(`  [FAIL] 15/${total} Activity/confirms guard failed:`, rAmbig);
    }
  }

  // TEST 16: Reject cross-system inconsistencies (accountId mismatch, databaseId mismatch, or incomplete intent status query)
  {
    const mockDb = new MockFirestoreDb();
    const mismatchAcctEv = buildValidTestEvidence(baseNow);
    mismatchAcctEv.capitalPositions.accountId = 'DIFFERENT-ACCT-999';
    const rAcct = await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: mismatchAcctEv,
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });

    const badQueryEv = buildValidTestEvidence(baseNow);
    badQueryEv.firestoreExecutionIntents.queriedStatuses = ['SUBMISSION_IN_PROGRESS']; // missing other 4 statuses!
    const rQuery = await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: badQueryEv,
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });

    if (
      !rAcct.ok &&
      rAcct.reason?.includes('ABORT_RECONCILIATION_INCONSISTENT') &&
      !rQuery.ok &&
      rQuery.reason?.includes('ABORT_RECONCILIATION_INCONSISTENT') &&
      mockDb.store.size === 0
    ) {
      console.log(`  [PASS] 16/${total} Account mismatch and incomplete unresolved-intent query abort bootstrap`);
      passed++;
    } else {
      console.error(`  [FAIL] 16/${total} Cross-domain consistency guard failed:`, { rAcct, rQuery });
    }
  }

  // TEST 17: Succeed cleanly when reconciled Capital.com manual position exists (CAPITAL_DIRECT_MANUAL, reconciled=true)
  {
    const mockDb = new MockFirestoreDb();
    const manualPosEv = buildValidTestEvidence(baseNow);
    manualPosEv.capitalPositions.openPositions = [
      {
        dealId: 'DIAAAA_DIRECT_MANUAL_01',
        epic: 'XAUUSD',
        direction: 'BUY',
        size: 0.01,
        origin: 'CAPITAL_DIRECT_MANUAL',
        reconciled: true,
        blocksAutonomousBootstrap: false,
      },
    ];
    const res = await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: manualPosEv,
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });

    if (res.ok && mockDb.store.get('terminal_operator_audit_logs/audit-bootstrap-1763460000000')?.details?.evidenceSummary?.openPositionsCount === 1) {
      console.log(`  [PASS] 17/${total} Bootstrap proceeds cleanly when verified non-blocking CAPITAL_DIRECT_MANUAL position is reconciled`);
      passed++;
    } else {
      console.error(`  [FAIL] 17/${total} Verified manual position bootstrap test failed:`, res);
    }
  }

  // TEST 18: Partial-fill conservation — correct FULLY_FILLED order passes
  {
    const mockDb = new MockFirestoreDb();
    const ev = buildValidTestEvidence(baseNow);
    ev.capitalWorkingOrdersAndPartialFills.partialFillRecords = [
      {
        waveOrOrderRef: 'WAVE-XAU-100-FULLY-FILLED',
        epic: 'XAUUSD',
        orderStatus: 'FULLY_FILLED',
        requestedQty: 0.05,
        filledQty: 0.05,
        remainingQty: 0,
        reconciled: true,
        brokerConfirmed: true,
      },
    ];
    const res = await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: ev,
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });
    if (res.ok) {
      console.log(`  [PASS] 18/${total} Partial-fill conservation passes on valid FULLY_FILLED order (filled=0.05 + rem=0 = req=0.05)`);
      passed++;
    } else {
      console.error(`  [FAIL] 18/${total} Valid FULLY_FILLED partial-fill check failed:`, res);
    }
  }

  // TEST 19: Partial-fill conservation — correct partially filled WORKING order passes
  {
    const mockDb = new MockFirestoreDb();
    const ev = buildValidTestEvidence(baseNow);
    ev.capitalWorkingOrdersAndPartialFills.partialFillRecords = [
      {
        waveOrOrderRef: 'WAVE-ETH-101-PARTIAL-WORK',
        epic: 'ETHUSD',
        orderStatus: 'WORKING',
        requestedQty: 0.05,
        filledQty: 0.02,
        remainingQty: 0.03,
        reconciled: true,
        brokerConfirmed: true,
      },
    ];
    const res = await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: ev,
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });
    if (res.ok) {
      console.log(`  [PASS] 19/${total} Partial-fill conservation passes on valid WORKING order (filled=0.02 + rem=0.03 = req=0.05)`);
      passed++;
    } else {
      console.error(`  [FAIL] 19/${total} Valid WORKING partial-fill check failed:`, res);
    }
  }

  // TEST 20: Partial-fill conservation — correct partially filled CANCELLED order passes
  {
    const mockDb = new MockFirestoreDb();
    const ev = buildValidTestEvidence(baseNow);
    ev.capitalWorkingOrdersAndPartialFills.partialFillRecords = [
      {
        waveOrOrderRef: 'WAVE-BTC-102-PARTIAL-CXL',
        epic: 'BTCUSD',
        orderStatus: 'CANCELLED',
        requestedQty: 0.001,
        filledQty: 0.0004,
        remainingQty: 0,
        cancelledQty: 0.0006,
        reconciled: true,
        brokerConfirmed: true,
      },
    ];
    const res = await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: ev,
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });
    if (res.ok) {
      console.log(`  [PASS] 20/${total} Partial-fill conservation passes on valid CANCELLED order (filled=0.0004 + rem=0 + cxl=0.0006 = req=0.001)`);
      passed++;
    } else {
      console.error(`  [FAIL] 20/${total} Valid CANCELLED partial-fill check failed:`, res);
    }
  }

  // TEST 21: Partial-fill conservation — under-accounted WORKING and CANCELLED orders fail
  {
    const mockDb1 = new MockFirestoreDb();
    const evWorkUnder = buildValidTestEvidence(baseNow);
    evWorkUnder.capitalWorkingOrdersAndPartialFills.partialFillRecords = [
      {
        waveOrOrderRef: 'WAVE-UNDER-WORK',
        epic: 'XAUUSD',
        orderStatus: 'WORKING',
        requestedQty: 0.05,
        filledQty: 0.02,
        remainingQty: 0.02, // sums to 0.04 < 0.05 (0.01 missing!)
        reconciled: true,
        brokerConfirmed: true,
      },
    ];
    const rWorkUnder = await bootstrapProductionFirestoreAtomic(mockDb1 as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: evWorkUnder,
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });

    const mockDb2 = new MockFirestoreDb();
    const evCxlUnder = buildValidTestEvidence(baseNow);
    evCxlUnder.capitalWorkingOrdersAndPartialFills.partialFillRecords = [
      {
        waveOrOrderRef: 'WAVE-UNDER-CXL',
        epic: 'BTCUSD',
        orderStatus: 'CANCELLED',
        requestedQty: 0.001,
        filledQty: 0.0004,
        remainingQty: 0,
        cancelledQty: 0.0005, // sums to 0.0009 < 0.001
        reconciled: true,
        brokerConfirmed: true,
      },
    ];
    const rCxlUnder = await bootstrapProductionFirestoreAtomic(mockDb2 as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: evCxlUnder,
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });

    if (
      !rWorkUnder.ok &&
      rWorkUnder.reason?.includes('under-accounted') &&
      !rCxlUnder.ok &&
      rCxlUnder.reason?.includes('under-accounted') &&
      mockDb1.store.size === 0 &&
      mockDb2.store.size === 0
    ) {
      console.log(`  [PASS] 21/${total} Under-accounted WORKING and CANCELLED partial fills strictly fail with zero writes`);
      passed++;
    } else {
      console.error(`  [FAIL] 21/${total} Under-accounted quantity rejection failed:`, { rWorkUnder, rCxlUnder });
    }
  }

  // TEST 22: Partial-fill conservation — over-accounted WORKING and CANCELLED orders fail
  {
    const mockDb1 = new MockFirestoreDb();
    const evWorkOver = buildValidTestEvidence(baseNow);
    evWorkOver.capitalWorkingOrdersAndPartialFills.partialFillRecords = [
      {
        waveOrOrderRef: 'WAVE-OVER-WORK',
        epic: 'XAUUSD',
        orderStatus: 'WORKING',
        requestedQty: 0.05,
        filledQty: 0.03,
        remainingQty: 0.03, // sums to 0.06 > 0.05
        reconciled: true,
        brokerConfirmed: true,
      },
    ];
    const rWorkOver = await bootstrapProductionFirestoreAtomic(mockDb1 as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: evWorkOver,
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });

    const mockDb2 = new MockFirestoreDb();
    const evCxlOver = buildValidTestEvidence(baseNow);
    evCxlOver.capitalWorkingOrdersAndPartialFills.partialFillRecords = [
      {
        waveOrOrderRef: 'WAVE-OVER-CXL',
        epic: 'BTCUSD',
        orderStatus: 'CANCELLED',
        requestedQty: 0.001,
        filledQty: 0.0005,
        remainingQty: 0.0002,
        cancelledQty: 0.0005, // sums to 0.0012 > 0.001
        reconciled: true,
        brokerConfirmed: true,
      },
    ];
    const rCxlOver = await bootstrapProductionFirestoreAtomic(mockDb2 as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: evCxlOver,
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });

    if (
      !rWorkOver.ok &&
      rWorkOver.reason?.includes('over-accounted') &&
      !rCxlOver.ok &&
      rCxlOver.reason?.includes('over-accounted') &&
      mockDb1.store.size === 0 &&
      mockDb2.store.size === 0
    ) {
      console.log(`  [PASS] 22/${total} Over-accounted WORKING and CANCELLED partial fills strictly fail with zero writes`);
      passed++;
    } else {
      console.error(`  [FAIL] 22/${total} Over-accounted quantity rejection failed:`, { rWorkOver, rCxlOver });
    }
  }

  // TEST 23: Partial-fill conservation — negative, missing/NaN, <=0 requestedQty, missing cancelledQty, unverified, and uncertain quantities fail
  {
    const mockDb = new MockFirestoreDb();
    const badCases: PartialFillReconciliationRecord[] = [
      {
        waveOrOrderRef: 'BAD-NEG-FILLED',
        epic: 'XAUUSD',
        orderStatus: 'WORKING',
        requestedQty: 0.05,
        filledQty: -0.01,
        remainingQty: 0.06,
        reconciled: true,
        brokerConfirmed: true,
      },
      {
        waveOrOrderRef: 'BAD-NEG-REM',
        epic: 'XAUUSD',
        orderStatus: 'WORKING',
        requestedQty: 0.05,
        filledQty: 0.06,
        remainingQty: -0.01,
        reconciled: true,
        brokerConfirmed: true,
      },
      {
        waveOrOrderRef: 'BAD-MISSING-REQ',
        epic: 'XAUUSD',
        orderStatus: 'WORKING',
        requestedQty: undefined as any,
        filledQty: 0.02,
        remainingQty: 0.03,
        reconciled: true,
        brokerConfirmed: true,
      },
      {
        waveOrOrderRef: 'BAD-ZERO-REQ',
        epic: 'XAUUSD',
        orderStatus: 'WORKING',
        requestedQty: 0,
        filledQty: 0,
        remainingQty: 0,
        reconciled: true,
        brokerConfirmed: true,
      },
      {
        waveOrOrderRef: 'BAD-NAN-FILLED',
        epic: 'XAUUSD',
        orderStatus: 'WORKING',
        requestedQty: 0.05,
        filledQty: Number.NaN,
        remainingQty: 0.05,
        reconciled: true,
        brokerConfirmed: true,
      },
      {
        waveOrOrderRef: 'BAD-CXL-MISSING-QTY',
        epic: 'BTCUSD',
        orderStatus: 'CANCELLED',
        requestedQty: 0.001,
        filledQty: 0.0004,
        remainingQty: 0,
        reconciled: true,
        brokerConfirmed: true,
      },
      {
        waveOrOrderRef: 'BAD-UNCERTAIN',
        epic: 'ETHUSD',
        orderStatus: 'WORKING',
        requestedQty: 0.05,
        filledQty: 0.02,
        remainingQty: 0.03,
        reconciled: true,
        brokerConfirmed: true,
        quantityUncertaintyFlags: ['BROKER_FILL_HISTORY_GAP'],
      },
      {
        waveOrOrderRef: 'BAD-UNCONFIRMED',
        epic: 'ETHUSD',
        orderStatus: 'WORKING',
        requestedQty: 0.05,
        filledQty: 0.02,
        remainingQty: 0.03,
        reconciled: true,
        brokerConfirmed: false,
      },
    ];

    let allRejected = true;
    for (const bad of badCases) {
      const ev = buildValidTestEvidence(baseNow);
      ev.capitalWorkingOrdersAndPartialFills.partialFillRecords = [bad];
      const res = await bootstrapProductionFirestoreAtomic(mockDb as any, {
        verifiedProductionRevision: validRevision,
        verifiedImageDigest: validDigest,
        operatorId: 'Sanjay Jaiswal (Live)',
        verifiedHistoricalFencingEpoch: 100,
        reconciliationEvidence: ev,
        canonicalConfig: buildValidTestCanonicalConfig(),
        targetDatabaseId: targetDbId,
        nowMs: baseNow,
      });
      if (res.ok) {
        allRejected = false;
        console.error(`    Unexpected pass for ${bad.waveOrOrderRef}`);
      }
    }

    if (allRejected && mockDb.store.size === 0) {
      console.log(`  [PASS] 23/${total} Negative, missing, NaN, <=0 requestedQty, missing cancelledQty, unconfirmed, and uncertain records all fail`);
      passed++;
    } else {
      console.error(`  [FAIL] 23/${total} Invalid/negative/uncertain quantity checks failed`);
    }
  }

  // TEST 24: Partial-fill conservation — IEEE-754 floating-point precision within documented 1e-8 tolerance passes
  {
    const mockDb = new MockFirestoreDb();
    const ev = buildValidTestEvidence(baseNow);
    // 0.1 + 0.2 in IEEE-754 is 0.30000000000000004 (diff = 5.55e-17 <= PARTIAL_FILL_QTY_TOLERANCE = 1e-8)
    // Plus 0.0001 + 0.0002 = 0.00030000000000000003 (BTCUSD 4-decimal increments)
    ev.capitalWorkingOrdersAndPartialFills.partialFillRecords = [
      {
        waveOrOrderRef: 'WAVE-FP-IEEE754-USOIL',
        epic: 'USOIL',
        orderStatus: 'WORKING',
        requestedQty: 0.3,
        filledQty: 0.1,
        remainingQty: 0.2,
        reconciled: true,
        brokerConfirmed: true,
      },
      {
        waveOrOrderRef: 'WAVE-FP-IEEE754-BTCUSD',
        epic: 'BTCUSD',
        orderStatus: 'CANCELLED',
        requestedQty: 0.0003,
        filledQty: 0.0001,
        remainingQty: 0.0001,
        cancelledQty: 0.0001,
        reconciled: true,
        brokerConfirmed: true,
      },
    ];
    const res = await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: ev,
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });
    if (res.ok) {
      console.log(`  [PASS] 24/${total} IEEE-754 binary floating-point rounding within tolerance (<= ${PARTIAL_FILL_QTY_TOLERANCE}) passes cleanly`);
      passed++;
    } else {
      console.error(`  [FAIL] 24/${total} Floating-point tolerance pass test failed:`, res);
    }
  }

  // TEST 25: Partial-fill conservation — values outside documented 1e-8 tolerance strictly fail (no silent rounding)
  {
    const mockDb1 = new MockFirestoreDb();
    const evOutsideUnder = buildValidTestEvidence(baseNow);
    evOutsideUnder.capitalWorkingOrdersAndPartialFills.partialFillRecords = [
      {
        waveOrOrderRef: 'WAVE-OUTSIDE-TOL-UNDER',
        epic: 'BTCUSD',
        orderStatus: 'WORKING',
        requestedQty: 0.001,
        filledQty: 0.0005,
        remainingQty: 0.0005 - 5e-8, // 5e-8 short > 1e-8 tolerance
        reconciled: true,
        brokerConfirmed: true,
      },
    ];
    const rUnder = await bootstrapProductionFirestoreAtomic(mockDb1 as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: evOutsideUnder,
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });

    const mockDb2 = new MockFirestoreDb();
    const evOutsideOver = buildValidTestEvidence(baseNow);
    evOutsideOver.capitalWorkingOrdersAndPartialFills.partialFillRecords = [
      {
        waveOrOrderRef: 'WAVE-OUTSIDE-TOL-OVER',
        epic: 'BTCUSD',
        orderStatus: 'CANCELLED',
        requestedQty: 0.001,
        filledQty: 0.0004,
        remainingQty: 0,
        cancelledQty: 0.0006 + 5e-8, // 5e-8 excess > 1e-8 tolerance
        reconciled: true,
        brokerConfirmed: true,
      },
    ];
    const rOver = await bootstrapProductionFirestoreAtomic(mockDb2 as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: evOutsideOver,
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });

    if (
      !rUnder.ok &&
      rUnder.reason?.includes('under-accounted') &&
      !rOver.ok &&
      rOver.reason?.includes('over-accounted') &&
      mockDb1.store.size === 0 &&
      mockDb2.store.size === 0
    ) {
      console.log(`  [PASS] 25/${total} Quantity discrepancies outside tolerance (> ${PARTIAL_FILL_QTY_TOLERANCE}) strictly fail without silent rounding`);
      passed++;
    } else {
      console.error(`  [FAIL] 25/${total} Outside-tolerance rejection failed:`, { rUnder, rOver });
    }
  }

  // TEST 26: Missing canonical config must abort before any Firestore transaction.
  {
    const mockDb = new MockFirestoreDb();
    const res = await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: buildValidTestEvidence(baseNow),
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    } as any);

    if (
      !res.ok &&
      res.reason?.includes('ABORT_MISSING_CANONICAL_SETTING') &&
      mockDb.transactionAttemptCount === 0 &&
      mockDb.store.size === 0
    ) {
      console.log(`  [PASS] 26/${total} Missing canonical config aborts before transaction (zero writes)`);
      passed++;
    } else {
      console.error(`  [FAIL] 26/${total} Missing canonical config was not rejected safely:`, res);
    }
  }

  // TEST 27: Invalid canonical config must abort before any Firestore transaction.
  {
    const mockDb = new MockFirestoreDb();
    const invalidConfig = buildValidTestCanonicalConfig();
    delete (invalidConfig.symbolConfigs as any).ETHUSD;

    const res = await bootstrapProductionFirestoreAtomic(mockDb as any, {
      verifiedProductionRevision: validRevision,
      verifiedImageDigest: validDigest,
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: buildValidTestEvidence(baseNow),
      canonicalConfig: invalidConfig,
      targetDatabaseId: targetDbId,
      nowMs: baseNow,
    });

    if (
      !res.ok &&
      res.reason?.includes('Missing saved configuration for instrument ETHUSD') &&
      mockDb.transactionAttemptCount === 0 &&
      mockDb.store.size === 0
    ) {
      console.log(`  [PASS] 27/${total} Invalid canonical config aborts before transaction (zero writes)`);
      passed++;
    } else {
      console.error(`  [FAIL] 27/${total} Invalid canonical config was not rejected safely:`, res);
    }
  }

  console.log(`\nSUMMARY: ${passed}/${total} CONTROLLED INITIALIZATION TESTS PASSED\n`);

return passed === total;
}

function getCliArgValue(flag: string): string {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  return '';
}

async function runProductionBootstrapCli(): Promise<void> {
  const isRecoverMode = process.argv.includes('--confirm-production-recovery');
  const isBootstrapMode = process.argv.includes('--confirm-production-bootstrap');
  if (!isRecoverMode && !isBootstrapMode) {
    console.error(
      'ERROR: Refusing to connect to production Firestore without --confirm-production-recovery or --confirm-production-bootstrap (use --test for isolated mock verification).'
    );
    process.exit(1);
  }
  if (process.argv.includes('--confirm-reconciled')) {
    console.error(
      'ABORT_MISSING_RECONCILIATION_EVIDENCE: Bare --confirm-reconciled operator declarations are prohibited. Supply --reconciliation-evidence-file <path> containing verified 5-domain evidence.'
    );
    process.exit(1);
  }
  const revision = getCliArgValue('--revision');
  const imageDigest = getCliArgValue('--image-digest');
  const operatorId = getCliArgValue('--operator');
  const epochStr = getCliArgValue('--fencing-epoch');
  const evidenceFilePath = getCliArgValue('--reconciliation-evidence-file');
  const canonicalConfigFilePath = getCliArgValue('--canonical-config-file');
  const databaseId =
    getCliArgValue('--database-id') ||
    process.env.FIRESTORE_DATABASE_ID ||
    'ai-studio-capitalcomrenkoa-51c13232-27aa-45fd-b7c0-88b3ace1042e';

  if (!canonicalConfigFilePath) {
    console.error(
      'ABORT_MISSING_CANONICAL_SETTING: --canonical-config-file <path> is mandatory for production recovery/bootstrap (hardcoded INITIAL_SAVED_SYMBOL_CONFIGS / riskPercent / maxMarginAllocationUsd are prohibited).'
    );
    process.exit(1);
  }
  const loadedCfg = loadCanonicalProductionConfigFromFile(canonicalConfigFilePath);
  if (loadedCfg.ok === false) {
    console.error(loadedCfg.reason);
    process.exit(1);
  }

  if (!evidenceFilePath || !fs.existsSync(evidenceFilePath)) {
    console.error(
      `ABORT_MISSING_RECONCILIATION_EVIDENCE: --reconciliation-evidence-file must point to a readable JSON file containing all 5 required evidence domains.`
    );
    process.exit(1);
  }

  let parsedEvidence: PreBootstrapReconciliationEvidence;
  try {
    parsedEvidence = JSON.parse(fs.readFileSync(evidenceFilePath, 'utf8'));
  } catch (err: any) {
    console.error(`ABORT_INVALID_RECONCILIATION_EVIDENCE: Failed to parse JSON from ${evidenceFilePath}: ${err?.message || err}`);
    process.exit(1);
  }

  const epoch = Number(epochStr);
  let app: FirebaseAdminApp;
  if (getApps().length > 0) {
    app = getApps()[0]!;
  } else if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    app = initializeApp({
      credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON)),
    });
  } else {
    app = initializeApp({
      credential: applicationDefault(),
    });
  }

  const db = getFirestore(app, databaseId);
  const res = isRecoverMode
    ? await recoverMissingProductionFirestoreStateAtomic(db as any, {
        verifiedProductionRevision: revision,
        verifiedImageDigest: imageDigest,
        operatorId,
        verifiedHistoricalFencingEpoch: epoch,
        reconciliationEvidence: parsedEvidence,
        canonicalConfig: loadedCfg.config,
        targetDatabaseId: databaseId,
      })
    : await bootstrapProductionFirestoreAtomic(db as any, {
        verifiedProductionRevision: revision,
        verifiedImageDigest: imageDigest,
        operatorId,
        verifiedHistoricalFencingEpoch: epoch,
        reconciliationEvidence: parsedEvidence,
        canonicalConfig: loadedCfg.config,
        targetDatabaseId: databaseId,
      });

  if (!res.ok) {
    console.error(isRecoverMode ? 'PRODUCTION RECOVERY FAILED:' : 'BOOTSTRAP FAILED:', res.reason);
    process.exit(1);
  }
  console.log(isRecoverMode ? 'PRODUCTION RECOVERY SUCCEEDED:' : 'BOOTSTRAP SUCCEEDED:', JSON.stringify(res, null, 2));
}

// CLI execution handler
if (process.argv.includes('--test')) {
  runBootstrapVerificationTests().then(ok => {
    process.exit(ok ? 0 : 1);
  });
} else if (
  process.argv.includes('--confirm-production-bootstrap') ||
  process.argv.includes('--confirm-production-recovery')
) {
  runProductionBootstrapCli().catch(err => {
    console.error('UNHANDLED BOOTSTRAP/RECOVERY ERROR:', err);
    process.exit(1);
  });
}
