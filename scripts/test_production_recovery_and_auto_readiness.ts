/**
 * YOUtra — Production Recovery, Live Reconciliation, Worker Fencing & AUTO Readiness Test Suite
 *
 * Strictly zero external Capital.com or GCP calls (all broker & Firestore layers are isolated test doubles).
 * Verifies:
 *  1. Atomic, create-only, idempotent production Firestore state recovery:
 *     - Creates ONLY missing docs (`safety_state`, `trading_state/primary`) while preserving existing `deployment_authority=PAUSED`
 *     - Second run is an idempotent no-op with zero overwrites
 *     - Refuses to overwrite existing `deployment_authority=ACTIVE`
 *     - Writes immutable operator audit log
 *  2. Canonical user configuration preservation & strict validation:
 *     - Preserves custom margin allocations (e.g. 5%+5% and 0.5%+0.5%), ETHUSD atrDiv=10, US100 first_crossover,
 *       custom riskPercent & maxMarginAllocationUsd, and per-instrument autoMode verbatim
 *     - Fails closed (`ABORT_MISSING_CANONICAL_SETTING` + exact field path) on ANY missing or invalid setting — never guesses defaults
 *  3. Capital.com LIVE reconciliation via safe mocks:
 *     - Clean LIVE account produces `safeToAuthorize=true` and valid `PreBootstrapReconciliationEvidence`
 *     - DEMO account rejected
 *     - Unknown/unmatched open position flagged `origin=UNKNOWN` & blocks (never guesses manual vs autonomous)
 *     - Unknown/unmatched working order flagged & blocks
 *     - Unmatched API activity blocks
 *     - Unresolved Firestore execution intent blocks and is never auto-cleared
 *     - Expired worker lease with `inFlightMutatingRequests > 0` or unrecovered `activeTransmissions` blocks
 *     - Partial-fill quantity conservation mismatch blocks
 *  4. Worker startup, production missing-doc fail-closed hydration, singleton lease fencing,
 *     per-instrument `autoMode` preservation across restart, and `authorizeAutonomousExecution()` gating.
 *  5. Truthful `/api/setup/status`, `/api/bot/status`, `/api/admin/recovery/live-reconcile`,
 *     and `/api/admin/recovery/recover-state` HTTP behavior.
 */

import http from 'http';
import crypto from 'crypto';
import {
  InProcessTestStoreAdapter,
  type ExecutionIntentRecord,
  type WorkerLeaseRecord,
} from '../vaultStore';
import {
  app,
  securityStore,
  maintainWorkerLease,
  restoreDurableTradingStateBeforeExecution,
  authorizeAutonomousExecution,
  resetDurableTradingStateHydrationForTest,
  setExecutionFlagsForTest,
  setSecurityRuntimeFlagsForTest,
  setRecoveryFirestoreDbForTest,
  setReconciliationBrokerGetForTest,
  getSymbolMarketForTest,
  symbolsState,
  modeVersions,
  waveStates,
  portfolios,
  setWorkerLeaderForTest,
  mockTransportHook,
  setMockTransportHook,
  resetMockTransportRequestCounter,
  getMockTransportRequestCounter,
} from '../server';
import {
  MockFirestoreDb,
  buildValidTestEvidence,
  recoverMissingProductionFirestoreStateAtomic,
  validateCanonicalProductionConfig,
  type CanonicalProductionConfig,
} from './bootstrap_production_firestore';
import {
  collectLiveBrokerAndFirestoreReconciliation,
  type ReadOnlyBrokerGetFn,
} from '../reconciliationService';

function assert(condition: any, message: string): void {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

function buildCanonicalUserConfig(overrides?: Partial<CanonicalProductionConfig>): CanonicalProductionConfig {
  return {
    configSource: 'operator_verified_export',
    maxMarginAllocationUsd: 250,
    riskPercent: 2.5,
    symbolConfigs: {
      XAUUSD: {
        atrLen: 5,
        atrDiv: 5,
        greenBuy: 3,
        redSell: 3,
        redExit: 1,
        greenCover: 1,
        entryMode: 'while_holds',
        lot1Size: 0.01,
        lot2Size: 0.01,
        lot1MarginPct: 5,
        lot2MarginPct: 5,
        useSupertrend: false,
        stAtrLen: 10,
        stFactor: 3,
        exitOnSupertrendFlip: false,
        useHighLow: false,
        autoMode: true,
        preset: 'CUSTOM_LIVE',
      },
      US100: {
        atrLen: 5,
        atrDiv: 5,
        greenBuy: 3,
        redSell: 3,
        redExit: 1,
        greenCover: 1,
        entryMode: 'first_crossover',
        lot1Size: 0.01,
        lot2Size: 0.01,
        lot1MarginPct: 0.5,
        lot2MarginPct: 0.5,
        useSupertrend: false,
        stAtrLen: 10,
        stFactor: 3,
        exitOnSupertrendFlip: false,
        useHighLow: false,
        autoMode: false,
        preset: 'DEFAULT',
      },
      ETHUSD: {
        atrLen: 5,
        atrDiv: 10,
        greenBuy: 3,
        redSell: 3,
        redExit: 1,
        greenCover: 1,
        entryMode: 'while_holds',
        lot1Size: 0.01,
        lot2Size: 0.01,
        lot1MarginPct: 5,
        lot2MarginPct: 5,
        useSupertrend: false,
        stAtrLen: 10,
        stFactor: 3,
        exitOnSupertrendFlip: false,
        useHighLow: false,
        autoMode: false,
        preset: 'DEFAULT',
      },
      BTCUSD: {
        atrLen: 5,
        atrDiv: 5,
        greenBuy: 3,
        redSell: 3,
        redExit: 1,
        greenCover: 1,
        entryMode: 'while_holds',
        lot1Size: 0.01,
        lot2Size: 0.01,
        lot1MarginPct: 0.5,
        lot2MarginPct: 0.5,
        useSupertrend: false,
        stAtrLen: 10,
        stFactor: 3,
        exitOnSupertrendFlip: false,
        useHighLow: false,
        autoMode: false,
        preset: 'DEFAULT',
      },
      USOIL: {
        atrLen: 5,
        atrDiv: 5,
        greenBuy: 3,
        redSell: 3,
        redExit: 1,
        greenCover: 1,
        entryMode: 'while_holds',
        lot1Size: 0.01,
        lot2Size: 0.01,
        lot1MarginPct: 0.5,
        lot2MarginPct: 0.5,
        useSupertrend: false,
        stAtrLen: 10,
        stFactor: 3,
        exitOnSupertrendFlip: false,
        useHighLow: false,
        autoMode: false,
        preset: 'DEFAULT',
      },
    },
    ...(overrides || {}),
  };
}

async function httpRequest(
  baseUrl: string,
  reqPath: string,
  options: { method?: string; headers?: Record<string, string>; body?: any } = {}
): Promise<{ status: number; data: any }> {
  const res = await fetch(`${baseUrl}${reqPath}`, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

async function main() {
  console.log('==============================================================================');
  console.log('  YOUTRA — PRODUCTION RECOVERY, LIVE RECONCILIATION & AUTO READINESS SUITE   ');
  console.log('==============================================================================\n');

  let passed = 0;
  const total = 6;
  const nowMs = Date.now();
  const REV = 'youtra-multi-portfolio-bot-00020-kg6';
  const DIGEST = 'sha256:804d3860b4864ba953153c3da92efe02c6ca11ff7338df46195bf67995c132b7';
  const ACCOUNT_ID = '199818912450303172';

  // ---------------------------------------------------------------------------
  // TEST 1: Firestore Recovery Idempotency & Existing Document Preservation
  // ---------------------------------------------------------------------------
  {
    const db = new MockFirestoreDb();
    const existingAuthority = {
      authorityState: 'PAUSED',
      activeRevision: REV,
      activeImageDigest: DIGEST,
      minimumFencingEpoch: 42,
      updatedBy: 'earlier-operator',
      updatedAtMs: nowMs - 60_000,
    };
    db.store.set('terminal_system_control/deployment_authority', existingAuthority);

    const canonical = buildCanonicalUserConfig();
    const evidence = buildValidTestEvidence(nowMs, {
      capitalAccountId: ACCOUNT_ID,
      collectedByOperatorId: 'operator-sanjay',
    });
    evidence.capitalPositions.accountId = ACCOUNT_ID;
    evidence.capitalWorkingOrdersAndPartialFills.accountId = ACCOUNT_ID;
    evidence.capitalConfirmationsAndActivity.accountId = ACCOUNT_ID;
    evidence.workerLeaseAndFencingHistory.highestObservedFencingToken = 41;

    const firstRes = await recoverMissingProductionFirestoreStateAtomic(db as any, {
      operatorId: 'operator-sanjay',
      verifiedProductionRevision: REV,
      verifiedImageDigest: DIGEST,
      verifiedHistoricalFencingEpoch: 42,
      reconciliationEvidence: evidence,
      canonicalConfig: canonical,
      nowMs,
    });

    assert(firstRes.ok === true, `Expected first recovery ok=true, got: ${firstRes.reason}`);
    assert(firstRes.idempotentNoOp === false, 'First recovery must create missing docs');
    assert(
      firstRes.tradingStateCreated === true &&
        firstRes.safetyStateCreated === true &&
        firstRes.deploymentAuthorityCreated === false,
      `Expected only missing docs created, got: ${JSON.stringify(firstRes)}`
    );
    assert(
      (firstRes.existingDocuments || []).includes('terminal_system_control/deployment_authority'),
      'Existing deployment_authority must be preserved, never overwritten'
    );

    const authDocAfter = db.store.get('terminal_system_control/deployment_authority');
    assert(authDocAfter?.updatedBy === 'earlier-operator', 'Existing deployment_authority must not be modified');
    assert(authDocAfter?.authorityState === 'PAUSED', 'deployment_authority must remain PAUSED');

    const safetyDoc = db.store.get('terminal_system_control/safety_state');
    assert(safetyDoc?.emergencyStop === true, 'Recovered safety_state must keep emergencyStop=true');
    assert(safetyDoc?.globalPaused === true, 'Recovered safety_state must keep globalPaused=true');
    assert(safetyDoc?.updatedByOperatorId === 'operator-sanjay', 'Recovered safety_state must record operator');

    const tradingDoc = db.store.get('terminal_trading_state/primary');
    assert(tradingDoc?.maxMarginAllocationUsd === 250, 'Recovered trading_state must preserve maxMarginAllocationUsd=250');
    assert(tradingDoc?.riskPercent === 2.5, 'Recovered trading_state must preserve riskPercent=2.5');
    assert(tradingDoc?.symbolConfigs?.ETHUSD?.atrDiv === 10, 'ETHUSD atrDiv=10 must be preserved');
    assert(tradingDoc?.symbolConfigs?.US100?.entryMode === 'first_crossover', 'US100 entryMode must be preserved');
    assert(tradingDoc?.symbolConfigs?.XAUUSD?.lot1MarginPct === 5, 'XAUUSD 5% margin must be preserved');
    assert(tradingDoc?.symbolConfigs?.XAUUSD?.lot2MarginPct === 5, 'XAUUSD 5% lot2 margin must be preserved');
    assert(tradingDoc?.symbolConfigs?.XAUUSD?.autoMode === true, 'XAUUSD autoMode=true must be preserved');
    assert(tradingDoc?.symbolConfigs?.US100?.autoMode === false, 'US100 autoMode=false must be preserved');

    assert(firstRes.auditLogCreated === true, 'Recovery must write an immutable audit log record');
    const auditEntries = Array.from(db.store.entries()).filter(([k]) =>
      k.startsWith('terminal_operator_audit_logs/audit-recovery-')
    );
    assert(auditEntries.length === 1, `Expected 1 audit recovery log, found ${auditEntries.length}`);

    // Second run must be strictly idempotent (no-op, zero overwrites)
    const secondRes = await recoverMissingProductionFirestoreStateAtomic(db as any, {
      operatorId: 'operator-sanjay',
      verifiedProductionRevision: REV,
      verifiedImageDigest: DIGEST,
      verifiedHistoricalFencingEpoch: 42,
      reconciliationEvidence: evidence,
      canonicalConfig: canonical,
      nowMs: nowMs + 1000,
    });
    assert(
      secondRes.ok === true && secondRes.idempotentNoOp === true,
      `Second recovery must be idempotentNoOp, got: ${JSON.stringify(secondRes)}`
    );
    assert((secondRes.createdDocuments || []).length === 0, 'Idempotent replay must create zero docs');

    // Refuses to run when existing deployment_authority is ACTIVE
    const activeDb = new MockFirestoreDb();
    activeDb.store.set('terminal_system_control/deployment_authority', {
      authorityState: 'ACTIVE',
      activeRevision: REV,
      minimumFencingEpoch: 42,
    });
    const activeRes = await recoverMissingProductionFirestoreStateAtomic(activeDb as any, {
      operatorId: 'operator-sanjay',
      verifiedProductionRevision: REV,
      verifiedImageDigest: DIGEST,
      verifiedHistoricalFencingEpoch: 42,
      reconciliationEvidence: evidence,
      canonicalConfig: canonical,
      nowMs,
    });
    assert(activeRes.ok === false, 'Recovery must abort if deployment_authority is ACTIVE');
    assert(!activeDb.store.has('terminal_trading_state/primary'), 'Aborted recovery must write zero docs');

    // Additional recovery regression: preserve the operator-confirmed ETHUSD ATR divisor of 5.
    const atrFiveDb = new MockFirestoreDb();
    const atrFiveConfig = buildCanonicalUserConfig();
    atrFiveConfig.symbolConfigs.ETHUSD.atrDiv = 5;
    for (const cfg of Object.values(atrFiveConfig.symbolConfigs)) {
      cfg.autoMode = false;
      cfg.useSupertrend = true;
    }

    const atrFiveEvidence = buildValidTestEvidence(nowMs, {
      capitalAccountId: ACCOUNT_ID,
      collectedByOperatorId: 'operator-sanjay',
    });
    atrFiveEvidence.capitalPositions.accountId = ACCOUNT_ID;
    atrFiveEvidence.capitalWorkingOrdersAndPartialFills.accountId = ACCOUNT_ID;
    atrFiveEvidence.capitalConfirmationsAndActivity.accountId = ACCOUNT_ID;

    const atrFiveRes = await recoverMissingProductionFirestoreStateAtomic(atrFiveDb as any, {
      operatorId: 'operator-sanjay',
      verifiedProductionRevision: REV,
      verifiedImageDigest: DIGEST,
      verifiedHistoricalFencingEpoch: 42,
      reconciliationEvidence: atrFiveEvidence,
      canonicalConfig: atrFiveConfig,
      nowMs,
    });

    const atrFiveState = atrFiveDb.store.get('terminal_trading_state/primary');
    const atrFiveSafety = atrFiveDb.store.get('terminal_system_control/safety_state');
    assert(atrFiveRes.ok === true, `ETHUSD atrDiv=5 recovery failed: ${atrFiveRes.reason}`);
    assert(atrFiveState?.symbolConfigs?.ETHUSD?.atrDiv === 5, 'Recovery must preserve ETHUSD atrDiv=5');
    assert(
      Object.values(atrFiveState?.symbolConfigs || {}).length === 5 &&
        Object.values(atrFiveState.symbolConfigs).every((cfg: any) => cfg.autoMode === false),
      'All five recovered instruments must remain MANUAL'
    );
    assert(
      Object.values(atrFiveState.symbolConfigs).every((cfg: any) => cfg.useSupertrend === true),
      'Recovery must preserve the enabled optional Supertrend setting'
    );
    assert(
      atrFiveSafety?.emergencyStop === true && atrFiveSafety?.globalPaused === true,
      'Recovery must retain emergency stop and global pause'
    );

    console.log('✓ PASS [1/6]: Firestore recovery create-only atomicity, idempotency, safety lock & audit trail verified.');
    passed++;
  }

  // ---------------------------------------------------------------------------
  // TEST 2: Canonical Config Preservation & Missing-Field Fail-Closed Rejection
  // ---------------------------------------------------------------------------
  {
    const baseCfg = buildCanonicalUserConfig();
    assert(validateCanonicalProductionConfig(baseCfg).ok === true, 'Valid canonical config must pass');

    // Missing ETHUSD lot1MarginPct must fail closed with exact field path
    const missingMargin: any = JSON.parse(JSON.stringify(baseCfg));
    delete missingMargin.symbolConfigs.ETHUSD.lot1MarginPct;
    const v1 = validateCanonicalProductionConfig(missingMargin);
    assert(!v1.ok, 'Missing ETHUSD lot1MarginPct must fail validation');
    if (!v1.ok) {
      assert(v1.missingOrInvalidField === 'symbolConfigs.ETHUSD.lot1MarginPct', `Expected exact path, got ${v1.missingOrInvalidField}`);
    }

    // Missing riskPercent must fail closed
    const missingRisk: any = JSON.parse(JSON.stringify(baseCfg));
    delete missingRisk.riskPercent;
    const v2 = validateCanonicalProductionConfig(missingRisk);
    assert(
      !v2.ok && v2.missingOrInvalidField === 'canonicalConfig.riskPercent',
      `Expected canonicalConfig.riskPercent error, got ${!v2.ok ? v2.missingOrInvalidField : 'ok'}`
    );

    // Invalid atrLen (<= 0) must fail closed
    const invalidAtrLen: any = JSON.parse(JSON.stringify(baseCfg));
    invalidAtrLen.symbolConfigs.XAUUSD.atrLen = 0;
    const v3 = validateCanonicalProductionConfig(invalidAtrLen);
    assert(
      !v3.ok && v3.missingOrInvalidField === 'symbolConfigs.XAUUSD.atrLen',
      `Expected atrLen error, got ${!v3.ok ? v3.missingOrInvalidField : 'ok'}`
    );

    // Missing required instrument (USOIL) must fail closed
    const missingInstrument: any = JSON.parse(JSON.stringify(baseCfg));
    delete missingInstrument.symbolConfigs.USOIL;
    const v4 = validateCanonicalProductionConfig(missingInstrument);
    assert(
      !v4.ok && v4.missingOrInvalidField === 'symbolConfigs.USOIL',
      `Expected symbolConfigs.USOIL error, got ${!v4.ok ? v4.missingOrInvalidField : 'ok'}`
    );

    // Missing canonicalConfig during recovery when trading_state/primary is missing must abort with ABORT_MISSING_CANONICAL_SETTING
    const emptyDb = new MockFirestoreDb();
    const evidence = buildValidTestEvidence(nowMs, {
      capitalAccountId: ACCOUNT_ID,
      collectedByOperatorId: 'operator-sanjay',
    });
    evidence.capitalPositions.accountId = ACCOUNT_ID;
    evidence.capitalWorkingOrdersAndPartialFills.accountId = ACCOUNT_ID;
    evidence.capitalConfirmationsAndActivity.accountId = ACCOUNT_ID;
    const abortNoCfg = await recoverMissingProductionFirestoreStateAtomic(emptyDb as any, {
      operatorId: 'operator-sanjay',
      verifiedProductionRevision: REV,
      verifiedImageDigest: DIGEST,
      verifiedHistoricalFencingEpoch: 41,
      reconciliationEvidence: evidence,
      canonicalConfig: missingMargin,
      nowMs,
    });
    assert(abortNoCfg.ok === false, 'Recovery with incomplete canonical config must abort');
    assert(
      String(abortNoCfg.reason || '').includes('ABORT_MISSING_CANONICAL_SETTING') &&
        abortNoCfg.missingOrInvalidField === 'symbolConfigs.ETHUSD.lot1MarginPct',
      `Expected ABORT_MISSING_CANONICAL_SETTING on ETHUSD.lot1MarginPct, got ${abortNoCfg.reason}`
    );
    assert(!emptyDb.store.has('terminal_trading_state/primary'), 'Zero docs written when canonical config invalid');

    console.log('✓ PASS [2/6]: Canonical config strict validation & fail-closed missing-field rejection verified.');
    passed++;
  }

  // ---------------------------------------------------------------------------
  // TEST 3: Capital.com LIVE Reconciliation (Safe Mocks — Zero Real Orders)
  // ---------------------------------------------------------------------------
  {
    const cleanBrokerGet: ReadOnlyBrokerGetFn = async (endpoint: string) => {
      if (endpoint === '/accounts') {
        return {
          ok: true,
          status: 200,
          data: {
            accounts: [
              {
                accountId: ACCOUNT_ID,
                accountName: 'Sanjay Jaiswal (Live)',
                accountType: 'CFD',
                currency: 'USD',
                preferred: true,
                balance: { balance: 1500, deposit: 1500, profitLoss: 0, available: 1500 },
              },
            ],
          },
        };
      }
      if (endpoint === '/positions') return { ok: true, status: 200, data: { positions: [] } };
      if (endpoint === '/workingorders') return { ok: true, status: 200, data: { workingOrders: [] } };
      if (endpoint.startsWith('/history/activity')) return { ok: true, status: 200, data: { activities: [] } };
      return { ok: false, status: 404, data: null, error: 'NOT_FOUND' };
    };

    const releasedLease: WorkerLeaseRecord = {
      workerId: 'old-worker-1',
      fencingToken: 12,
      leaseDurationMs: 15_000,
      expiresAtMs: nowMs - 30_000,
      acquiredAtMs: nowMs - 60_000,
      renewedAtMs: nowMs - 45_000,
      releasedAtMs: nowMs - 30_000,
      lastHeartbeatAt: new Date(nowMs - 45_000).toISOString(),
      status: 'released',
      revision: REV,
      hostname: 'rev-1',
      inFlightMutatingRequests: 0,
      activeTransmissions: [],
    };

    // 3a. Clean LIVE account -> safeToAuthorize=true
    const cleanReport = await collectLiveBrokerAndFirestoreReconciliation({
      operatorId: 'operator-sanjay',
      expectedAccountId: ACCOUNT_ID,
      firestoreDatabaseId: 'ai-studio-capitalcomrenkoa-51c13232-27aa-45fd-b7c0-88b3ace1042e',
      brokerGet: cleanBrokerGet,
      getWorkerLeaseRecord: async () => releasedLease,
      listUnresolvedExecutionIntents: async () => [],
      listRecentExecutionIntents: async () => [],
      listAllOperatorAuditLogs: async () => [],
      nowMs,
    });
    assert(cleanReport.ok === true && cleanReport.safeToAuthorize === true, `Expected clean LIVE report safeToAuthorize=true, blockers=${JSON.stringify(cleanReport.blockers)}`);
    assert(cleanReport.accountEnvironment === 'LIVE', 'Account environment must be LIVE');
    assert(cleanReport.recommendedNextFencingEpoch === 13, `Expected next fencing epoch 13, got ${cleanReport.recommendedNextFencingEpoch}`);
    assert(cleanReport.evidence !== null, 'Clean report must include validated PreBootstrapReconciliationEvidence');

    // 3b. DEMO account rejected
    const demoBrokerGet: ReadOnlyBrokerGetFn = async ep => {
      if (ep === '/accounts') {
        return {
          ok: true,
          status: 200,
          data: { accounts: [{ accountId: ACCOUNT_ID, accountName: 'Demo Account', accountType: 'DEMO', currency: 'USD', preferred: true }] },
        };
      }
      return cleanBrokerGet(ep);
    };
    const demoReport = await collectLiveBrokerAndFirestoreReconciliation({
      operatorId: 'operator-sanjay',
      expectedAccountId: ACCOUNT_ID,
      firestoreDatabaseId: 'test-db',
      brokerGet: demoBrokerGet,
      getWorkerLeaseRecord: async () => releasedLease,
      listUnresolvedExecutionIntents: async () => [],
      listRecentExecutionIntents: async () => [],
      listAllOperatorAuditLogs: async () => [],
      nowMs,
    });
    assert(demoReport.safeToAuthorize === false && demoReport.accountEnvironment === 'DEMO', 'DEMO account must be rejected');

    // 3c. Unknown open position -> flagged UNKNOWN & blocks (never guesses manual vs auto)
    const unknownPosBrokerGet: ReadOnlyBrokerGetFn = async ep => {
      if (ep === '/positions') {
        return {
          ok: true,
          status: 200,
          data: {
            positions: [
              {
                position: { dealId: 'DEAL-UNKNOWN-999', direction: 'BUY', size: 0.02, level: 2650.5 },
                market: { epic: 'GOLD' },
              },
            ],
          },
        };
      }
      return cleanBrokerGet(ep);
    };
    const unknownPosReport = await collectLiveBrokerAndFirestoreReconciliation({
      operatorId: 'operator-sanjay',
      expectedAccountId: ACCOUNT_ID,
      firestoreDatabaseId: 'test-db',
      brokerGet: unknownPosBrokerGet,
      getWorkerLeaseRecord: async () => releasedLease,
      listUnresolvedExecutionIntents: async () => [],
      listRecentExecutionIntents: async () => [],
      listAllOperatorAuditLogs: async () => [],
      nowMs,
    });
    assert(unknownPosReport.safeToAuthorize === false, 'Unknown position must block authorization');
    assert(unknownPosReport.summary.unreconciledPositionsCount === 1, 'Must report 1 unreconciled position');
    assert(
      unknownPosReport.ambiguityItems.some(a => a.domain === 'POSITION' && a.refId === 'DEAL-UNKNOWN-999'),
      'Must emit explicit POSITION ambiguity item'
    );

    // 3d. Unresolved Firestore intent -> blocks and is never auto-cleared
    const unresolvedIntent: ExecutionIntentRecord = {
      intentId: 'intent-stuck-1',
      epic: 'XAUUSD',
      direction: 'BUY',
      leg: 'LEG1',
      waveId: 'w-stuck',
      signalKey: 'sig-1',
      intendedOrderType: 'LIMIT',
      intendedPrice: 2655,
      intendedSize: 0.01,
      status: 'UNKNOWN_RECONCILIATION_REQUIRED',
      brokerDealReference: 'REF-STUCK-1',
      workerId: 'old-worker-1',
      fencingToken: 12,
      revision: REV,
      attemptCount: 1,
      createdAtMs: nowMs - 20_000,
      updatedAtMs: nowMs - 20_000,
    };
    const unresolvedIntentsStore = [unresolvedIntent];
    const unresolvedBrokerGet: ReadOnlyBrokerGetFn = async ep => {
      if (ep === '/confirms/REF-STUCK-1') {
        return { ok: true, status: 200, data: { dealStatus: 'OPEN', dealId: 'DEAL-STUCK-1' } };
      }
      return cleanBrokerGet(ep);
    };
    const unresolvedReport = await collectLiveBrokerAndFirestoreReconciliation({
      operatorId: 'operator-sanjay',
      expectedAccountId: ACCOUNT_ID,
      firestoreDatabaseId: 'test-db',
      brokerGet: unresolvedBrokerGet,
      getWorkerLeaseRecord: async () => releasedLease,
      listUnresolvedExecutionIntents: async () => unresolvedIntentsStore,
      listRecentExecutionIntents: async () => unresolvedIntentsStore,
      listAllOperatorAuditLogs: async () => [],
      nowMs,
    });
    assert(unresolvedReport.safeToAuthorize === false, 'Unresolved intent must block authorization');
    assert(unresolvedReport.summary.unresolvedIntentsCount === 1, 'Must report 1 unresolved intent');
    assert(
      unresolvedIntentsStore[0].status === 'UNKNOWN_RECONCILIATION_REQUIRED',
      'Reconciliation must NEVER auto-clear unresolved intents'
    );

    // 3e. Expired lease with inFlightMutatingRequests > 0 -> blocks (lease expiry is NEVER proof of non-execution)
    const crashedLease: WorkerLeaseRecord = {
      ...releasedLease,
      status: 'active',
      releasedAtMs: undefined,
      expiresAtMs: nowMs - 120_000,
      inFlightMutatingRequests: 1,
      activeTransmissions: [
        {
          transmissionId: 'tx-orphan-1',
          intentId: 'intent-orphan-1',
          epic: 'XAUUSD',
          method: 'POST',
          endpoint: '/workingorders',
          startedAtMs: nowMs - 125_000,
          status: 'IN_FLIGHT',
          workerId: 'old-worker-1',
          fencingToken: 12,
          revision: REV,
        },
      ],
    };
    const crashedLeaseReport = await collectLiveBrokerAndFirestoreReconciliation({
      operatorId: 'operator-sanjay',
      expectedAccountId: ACCOUNT_ID,
      firestoreDatabaseId: 'test-db',
      brokerGet: cleanBrokerGet,
      getWorkerLeaseRecord: async () => crashedLease,
      listUnresolvedExecutionIntents: async () => [],
      listRecentExecutionIntents: async () => [],
      listAllOperatorAuditLogs: async () => [],
      nowMs,
    });
    assert(crashedLeaseReport.safeToAuthorize === false, 'Expired lease with in-flight/active transmissions must block');
    assert(
      crashedLeaseReport.blockers.some(b => b.includes('ORPHANED_IN_FLIGHT_TRANSMISSIONS')),
      `Expected ORPHANED_IN_FLIGHT_TRANSMISSIONS blocker, got ${JSON.stringify(crashedLeaseReport.blockers)}`
    );

    // 3f. Partial-fill quantity conservation mismatch blocks
    const badPartialFillBrokerGet: ReadOnlyBrokerGetFn = async ep => {
      if (ep === '/workingorders') {
        return {
          ok: true,
          status: 200,
          data: {
            workingOrders: [
              {
                workingOrderData: {
                  dealId: 'WO-PARTIAL-1',
                  direction: 'BUY',
                  orderSize: 0.03,
                  filledSize: 0.02,
                  requestedSize: 0.10,
                  orderLevel: 2660,
                  type: 'STOP',
                },
                marketData: { epic: 'GOLD' },
              },
            ],
          },
        };
      }
      return cleanBrokerGet(ep);
    };
    const badPartialReport = await collectLiveBrokerAndFirestoreReconciliation({
      operatorId: 'operator-sanjay',
      expectedAccountId: ACCOUNT_ID,
      firestoreDatabaseId: 'test-db',
      brokerGet: badPartialFillBrokerGet,
      getWorkerLeaseRecord: async () => releasedLease,
      listUnresolvedExecutionIntents: async () => [],
      listRecentExecutionIntents: async () => [],
      listAllOperatorAuditLogs: async () => [],
      knownRegistries: { autoDealIds: new Set(['WO-PARTIAL-1']) },
      nowMs,
    });
    assert(badPartialReport.safeToAuthorize === false, 'Partial-fill quantity mismatch must block authorization');
    assert(badPartialReport.summary.unresolvedPartialFillsCount === 1, 'Must flag 1 unresolved partial fill');

    // 3g. Ownership collision must never mark an otherwise balanced partial fill reconciled.
    const collisionBrokerGet: ReadOnlyBrokerGetFn = async ep => {
      if (ep === '/workingorders') {
        return {
          ok: true,
          status: 200,
          data: {
            workingOrders: [{
              workingOrderData: {
                dealId: 'WO-COLLISION-PARTIAL',
                direction: 'BUY',
                orderSize: 0.01,
                filledSize: 0.02,
                requestedSize: 0.03,
                orderLevel: 2660,
                type: 'STOP',
              },
              marketData: { epic: 'GOLD' },
            }],
          },
        };
      }
      return cleanBrokerGet(ep);
    };
    const collisionPartialReport = await collectLiveBrokerAndFirestoreReconciliation({
      operatorId: 'operator-sanjay',
      expectedAccountId: ACCOUNT_ID,
      firestoreDatabaseId: 'test-db',
      brokerGet: collisionBrokerGet,
      getWorkerLeaseRecord: async () => releasedLease,
      listUnresolvedExecutionIntents: async () => [],
      listRecentExecutionIntents: async () => [],
      listAllOperatorAuditLogs: async () => [],
      knownRegistries: {
        autoDealIds: new Set(['WO-COLLISION-PARTIAL']),
        youtraManualDealIds: new Set(['WO-COLLISION-PARTIAL']),
      },
      nowMs,
    });
    assert(collisionPartialReport.safeToAuthorize === false, 'AUTO/manual ownership collision must block authorization');
    assert(
      collisionPartialReport.summary.unresolvedPartialFillsCount === 1,
      'Balanced partial fill with conflicting ownership must remain unreconciled',
    );
    assert(
      collisionPartialReport.blockers.some(b => b.includes('OWNERSHIP_COLLISION_WORKING_ORDER')),
      'Expected working-order ownership collision blocker',
    );

    // 3h. Invalid broker direction and order type must fail closed, not default to BUY/LIMIT.
    const malformedBrokerGet: ReadOnlyBrokerGetFn = async ep => {
      if (ep === '/positions') {
        return {
          ok: true,
          status: 200,
          data: {
            positions: [{
              position: { dealId: 'POS-BAD-DIRECTION', direction: 'SIDEWAYS', size: 0.01 },
              market: { epic: 'GOLD' },
            }],
          },
        };
      }
      if (ep === '/workingorders') {
        return {
          ok: true,
          status: 200,
          data: {
            workingOrders: [{
              workingOrderData: {
                dealId: 'WO-BAD-TYPE',
                direction: 'BUY',
                orderSize: 0.01,
                type: 'MARKET',
              },
              marketData: { epic: 'GOLD' },
            }],
          },
        };
      }
      return cleanBrokerGet(ep);
    };
    const malformedReport = await collectLiveBrokerAndFirestoreReconciliation({
      operatorId: 'operator-sanjay',
      expectedAccountId: ACCOUNT_ID,
      firestoreDatabaseId: 'test-db',
      brokerGet: malformedBrokerGet,
      getWorkerLeaseRecord: async () => releasedLease,
      listUnresolvedExecutionIntents: async () => [],
      listRecentExecutionIntents: async () => [],
      listAllOperatorAuditLogs: async () => [],
      nowMs,
    });
    assert(malformedReport.safeToAuthorize === false, 'Malformed broker direction/order type must block authorization');
    assert(malformedReport.summary.unreconciledPositionsCount === 1, 'Invalid position direction must be counted as unreconciled');
    assert(malformedReport.summary.unreconciledWorkingOrdersCount === 1, 'Invalid working-order type must be counted as unreconciled');
    assert(
      malformedReport.blockers.some(b => b.includes('explicit BUY/SELL direction')),
      'Expected explicit invalid position direction blocker',
    );
    assert(
      malformedReport.blockers.some(b => b.includes('LIMIT/STOP order type')),
      'Expected explicit invalid working-order type blocker',
    );

    // 3i. Recent CONFIRMED intents must have their references checked, and
    // activity ACCEPTED events must never inflate the broker-confirmation count.
    const recentConfirmedIntent: ExecutionIntentRecord = {
      ...unresolvedIntent,
      intentId: 'intent-recent-confirmed',
      status: 'CONFIRMED',
      brokerDealReference: 'REF-RECENT-1',
      brokerDealId: 'DEAL-RECENT-1',
    };
    const confirmationCalls: string[] = [];
    const recentConfirmationBrokerGet: ReadOnlyBrokerGetFn = async ep => {
      if (ep.startsWith('/confirms/')) {
        confirmationCalls.push(ep);
        return { ok: true, status: 200, data: { dealStatus: 'ACCEPTED', dealId: 'DEAL-RECENT-1' } };
      }
      if (ep.startsWith('/history/activity')) {
        return {
          ok: true,
          status: 200,
          data: { activities: [{ dealId: 'DEAL-ACTIVITY-ONLY', type: 'POSITION', source: 'API', status: 'ACCEPTED' }] },
        };
      }
      return cleanBrokerGet(ep);
    };
    const recentConfirmationReport = await collectLiveBrokerAndFirestoreReconciliation({
      operatorId: 'operator-sanjay',
      expectedAccountId: ACCOUNT_ID,
      firestoreDatabaseId: 'test-db',
      brokerGet: recentConfirmationBrokerGet,
      getWorkerLeaseRecord: async () => releasedLease,
      listUnresolvedExecutionIntents: async () => [],
      listRecentExecutionIntents: async () => [recentConfirmedIntent],
      listAllOperatorAuditLogs: async () => [],
      nowMs,
    });
    assert(confirmationCalls.includes('/confirms/REF-RECENT-1'), 'Recent confirmed intent reference must be checked');
    assert(
      (recentConfirmationReport.evidence as any)?.capitalConfirmationsAndActivity?.confirmedEventsCount === 1,
      'Only the validated /confirms response may increment confirmedEventsCount; activity ACCEPTED must not count',
    );

    // 3j. HTTP 200 with malformed confirmation data must fail closed.
    const malformedConfirmationBrokerGet: ReadOnlyBrokerGetFn = async ep => {
      if (ep === '/confirms/REF-RECENT-1') {
        return { ok: true, status: 200, data: { dealId: 'DEAL-RECENT-1' } };
      }
      return cleanBrokerGet(ep);
    };
    const malformedConfirmationReport = await collectLiveBrokerAndFirestoreReconciliation({
      operatorId: 'operator-sanjay',
      expectedAccountId: ACCOUNT_ID,
      firestoreDatabaseId: 'test-db',
      brokerGet: malformedConfirmationBrokerGet,
      getWorkerLeaseRecord: async () => releasedLease,
      listUnresolvedExecutionIntents: async () => [],
      listRecentExecutionIntents: async () => [recentConfirmedIntent],
      listAllOperatorAuditLogs: async () => [],
      nowMs,
    });
    assert(malformedConfirmationReport.safeToAuthorize === false, 'Malformed HTTP 200 confirmation must block authorization');
    assert(
      malformedConfirmationReport.blockers.some(b => b.includes('INVALID_BROKER_CONFIRMATION')),
      'Malformed confirmation must emit INVALID_BROKER_CONFIRMATION blocker',
    );

    // 3k. A valid-looking confirmation with a dealId different from the
    // persisted intent dealId must also fail closed.
    const mismatchedConfirmationBrokerGet: ReadOnlyBrokerGetFn = async ep => {
      if (ep === '/confirms/REF-RECENT-1') {
        return { ok: true, status: 200, data: { dealStatus: 'OPEN', dealId: 'DEAL-WRONG-1' } };
      }
      return cleanBrokerGet(ep);
    };
    const mismatchedConfirmationReport = await collectLiveBrokerAndFirestoreReconciliation({
      operatorId: 'operator-sanjay',
      expectedAccountId: ACCOUNT_ID,
      firestoreDatabaseId: 'test-db',
      brokerGet: mismatchedConfirmationBrokerGet,
      getWorkerLeaseRecord: async () => releasedLease,
      listUnresolvedExecutionIntents: async () => [],
      listRecentExecutionIntents: async () => [recentConfirmedIntent],
      listAllOperatorAuditLogs: async () => [],
      nowMs,
    });
    assert(mismatchedConfirmationReport.safeToAuthorize === false, 'Mismatched broker dealId must block authorization');
    assert(
      mismatchedConfirmationReport.blockers.some(b => b.includes('does not match persisted dealId')),
      'Mismatched confirmation must identify the persisted dealId mismatch',
    );

    console.log('✓ PASS [3/6]: Capital.com LIVE read-only reconciliation (clean, DEMO reject, unknown pos, unresolved intent, orphaned lease, partial-fill conservation, ownership collision, malformed broker fields) verified.');
    passed++;
  }

  // ---------------------------------------------------------------------------
  // TEST 4: Worker Missing-Doc Fail-Closed, Singleton Lease, AutoMode Preservation & Authorization Gate
  // ---------------------------------------------------------------------------
  {
    const prevWorkerEnv = process.env.ENABLE_TRADING_WORKER;
    const adapter = new InProcessTestStoreAdapter();
    securityStore.setAdapterForTest(adapter);
    if (portfolios.length === 0) {
      portfolios.push({
        id: 'cap-recovery-test',
        name: 'Test Live Account',
        brokerType: 'CAPITAL_COM',
        identifier: 'test-operator',
        password: 'test-password',
        apiKey: 'test-api-key',
        accountId: ACCOUNT_ID,
        currency: 'USD',
        balance: 10000,
        equity: 10000,
        marginUsed: 0,
        availableMargin: 10000,
        dayStartEquity: 10000,
        riskMode: 'percent_capital',
        riskPercent: 1.0,
        maxMarginAllocationUsd: 100,
        leverage: 20,
        connected: false,
        hedgingMode: true,
        circuitBreaker: false,
        symbols: ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'],
      });
    }

    try {
      process.env.ENABLE_TRADING_WORKER = 'true';
      setSecurityRuntimeFlagsForTest({ forceProductionAuth: false, forceProductionRuntime: true });
      setExecutionFlagsForTest({ emergencyStop: false, globalPaused: true, botRunning: false, disableStateFileWrite: true });
      resetDurableTradingStateHydrationForTest(false);

      // 4a. Missing terminal_trading_state/primary in production runtime MUST fail closed
      const missingStateRes = await restoreDurableTradingStateBeforeExecution();
      assert(missingStateRes.ok === false, 'Missing terminal_trading_state/primary in production must fail closed');
      assert(
        String(missingStateRes.reason || '').includes('MISSING_AUTHORITATIVE_TRADING_STATE_DOC'),
        `Expected MISSING_AUTHORITATIVE_TRADING_STATE_DOC, got ${missingStateRes.reason}`
      );

      // 4b. Worker MUST NOT acquire singleton lease while unhydrated in production
      const leaseBlocked = await maintainWorkerLease();
      assert(leaseBlocked === false, 'maintainWorkerLease must fail closed while durable state is unhydrated in production');

      // 4c. Seed valid recovered trading state with XAUUSD=AUTO, others=MANUAL, ETHUSD atrDiv=10, 5%+5% margin
      const canonical = buildCanonicalUserConfig();
      const saveStateRes = await securityStore.saveDurableTradingState(
        {
          version: 1,
          maxMarginAllocationUsd: canonical.maxMarginAllocationUsd,
          riskPercent: canonical.riskPercent,
          symbolConfigs: canonical.symbolConfigs,
          waveStates: {
            XAUUSD: {},
            US100: {},
            ETHUSD: {},
            BTCUSD: {},
            USOIL: {},
          },
          completedWaveDir: {
            XAUUSD: null,
            US100: null,
            ETHUSD: null,
            BTCUSD: null,
            USOIL: null,
          },
          completedWaveIds: {},
          consumedSignalKeys: {},
          firstCrossoverWaitSignalKey: {},
          modeVersions: { XAUUSD: 2, US100: 1, ETHUSD: 1, BTCUSD: 1, USOIL: 1 },
          autoDealRegistry: {},
          intentLinks: {},
          reconciliationMetadata: {
            lastReconciledAt: new Date(nowMs).toISOString(),
            workerId: 'recovery',
            fencingToken: 1,
            source: 'OPERATOR_RECOVERY',
          },
          workerId: 'recovery',
          fencingToken: 1,
          revision: REV,
          updatedAtMs: nowMs,
          updatedAt: new Date(nowMs).toISOString(),
        },
        { workerId: 'recovery', fencingToken: 1, allowOperatorRecoveryWithoutLease: true }
      );
      assert(saveStateRes.ok === true, 'Seeding durable trading state must succeed');

      // 4d. Restore while emergencyStop=false -> preserves XAUUSD autoMode=true and others=false + custom settings
      symbolsState.XAUUSD.config.autoMode = false;
      symbolsState.ETHUSD.config.atrDiv = 5;
      const hydratedRes = await restoreDurableTradingStateBeforeExecution();
      assert(hydratedRes.ok === true && hydratedRes.restored === true, `Expected hydration ok=true, got ${hydratedRes.reason}`);
      assert(getSymbolMarketForTest('XAUUSD').config.autoMode === true, 'XAUUSD autoMode=true must be preserved across restart');
      assert(getSymbolMarketForTest('US100').config.autoMode === false, 'US100 autoMode=false must be preserved');
      assert(getSymbolMarketForTest('ETHUSD').config.atrDiv === 10, 'ETHUSD atrDiv=10 must be preserved');
      assert(getSymbolMarketForTest('US100').config.entryMode === 'first_crossover', 'US100 first_crossover must be preserved');
      assert(getSymbolMarketForTest('XAUUSD').config.lot1MarginPct === 5, 'XAUUSD 5% lot1 margin must be preserved');
      assert(portfolios[0].maxMarginAllocationUsd === 250, 'Portfolio maxMarginAllocationUsd=250 must be preserved');
      assert(portfolios[0].riskPercent === 2.5, 'Portfolio riskPercent=2.5 must be preserved');

      // 4e. Restore while emergencyStop=true -> forces autoMode=false across all instruments
      setExecutionFlagsForTest({ emergencyStop: true, globalPaused: true, botRunning: false, disableStateFileWrite: true });
      const hydratedEmg = await restoreDurableTradingStateBeforeExecution();
      assert(hydratedEmg.ok === true, 'Hydration under emergencyStop must succeed');
      assert(getSymbolMarketForTest('XAUUSD').config.autoMode === false, 'emergencyStop=true must force autoMode=false');

      // Re-restore with emergencyStop=false for authorization tests
      setExecutionFlagsForTest({ emergencyStop: false, globalPaused: true, botRunning: false, disableStateFileWrite: true });
      await restoreDurableTradingStateBeforeExecution();

      // 4f. Without ACTIVE deployment_authority, worker MUST NOT acquire singleton lease
      const leaseWithoutAuth = await maintainWorkerLease();
      assert(leaseWithoutAuth === false, 'Worker must not acquire lease without ACTIVE deployment_authority');

      // Authorize revision in deployment_authority -> worker acquires singleton lease
      await adapter.setDeploymentAuthority({
        authorizedProductionRevision: process.env.K_REVISION || 'local',
        authorityState: 'ACTIVE',
        activeFencingEpoch: 1,
        updatedAtMs: Date.now(),
        reason: 'Controlled operator activation for test',
      });
      const leaseOk = await maintainWorkerLease();
      assert(leaseOk === true, 'Worker must acquire singleton lease once hydrated, enabled, and deployment_authority=ACTIVE');

      waveStates.XAUUSD.waveId = 'wave-xau-1';
      waveStates.US100.waveId = 'wave-us100-1';
      setExecutionFlagsForTest({
        emergencyStop: false,
        globalPaused: true,
        botRunning: false,
        authStatus: 'CONNECTED',
        disableStateFileWrite: true,
      });

      // Global pause blocks AUTO
      const authPaused = authorizeAutonomousExecution('XAUUSD', modeVersions.XAUUSD, 'wave-xau-1', 'AUTO', 'BUY 1');
      assert(authPaused.authorized === false, 'Global pause must block autonomous execution');

      // Unpause: AUTO allowed for XAUUSD, blocked for MANUAL US100
      setExecutionFlagsForTest({
        emergencyStop: false,
        globalPaused: false,
        botRunning: true,
        authStatus: 'CONNECTED',
        disableStateFileWrite: true,
      });
      const authXau = authorizeAutonomousExecution('XAUUSD', modeVersions.XAUUSD, 'wave-xau-1', 'AUTO', 'BUY 1');
      assert(authXau.authorized === true, `Expected XAUUSD AUTO authorized with active worker+lease+hydration, got: ${authXau.reason}`);

      const authUs100 = authorizeAutonomousExecution('US100', modeVersions.US100, 'wave-us100-1', 'AUTO', 'BUY 1');
      assert(authUs100.authorized === false, 'MANUAL instrument US100 must remain blocked even when XAUUSD is AUTO');

      // Worker disabled blocks AUTO
      process.env.ENABLE_TRADING_WORKER = 'false';
      const authWorkerOff = authorizeAutonomousExecution('XAUUSD', modeVersions.XAUUSD, 'wave-xau-1', 'AUTO', 'BUY 1');
      assert(authWorkerOff.authorized === false, 'ENABLE_TRADING_WORKER=false must block autonomous execution');

      // Unhydrated state blocks AUTO
      process.env.ENABLE_TRADING_WORKER = 'true';
      resetDurableTradingStateHydrationForTest(false);
      const authUnhydrated = authorizeAutonomousExecution('XAUUSD', modeVersions.XAUUSD, 'wave-xau-1', 'AUTO', 'BUY 1');
      assert(authUnhydrated.authorized === false, 'Unhydrated durable state must block autonomous execution');

      // Zero fencing token blocks AUTO
      resetDurableTradingStateHydrationForTest(true);
      setWorkerLeaderForTest(true, 0, Date.now() + 30_000);
      const authZeroToken = authorizeAutonomousExecution('XAUUSD', modeVersions.XAUUSD, 'wave-xau-1', 'AUTO', 'BUY 1');
      assert(authZeroToken.authorized === false, 'Zero fencing token must block autonomous execution');
    } finally {
      if (prevWorkerEnv === undefined) delete process.env.ENABLE_TRADING_WORKER;
      else process.env.ENABLE_TRADING_WORKER = prevWorkerEnv;
      setSecurityRuntimeFlagsForTest({ forceProductionAuth: false, forceProductionRuntime: false });
      setExecutionFlagsForTest({ emergencyStop: true, globalPaused: true, botRunning: false, disableStateFileWrite: true });
      setWorkerLeaderForTest(false, 0, 0);
    }

    console.log('✓ PASS [4/6]: Production missing-doc fail-closed, singleton lease fencing, autoMode preservation & AUTO authorization gate verified.');
    passed++;
  }

  // ---------------------------------------------------------------------------
  // TEST 5: /api/setup/status & /api/bot/status Backend Truth Verification
  // ---------------------------------------------------------------------------
  {
    const prevWorkerEnv = process.env.ENABLE_TRADING_WORKER;
    const adapter = new InProcessTestStoreAdapter();
    securityStore.setAdapterForTest(adapter);

    const server = http.createServer(app);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as any;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      process.env.ENABLE_TRADING_WORKER = 'false';
      setSecurityRuntimeFlagsForTest({ forceProductionAuth: false, forceProductionRuntime: false });
      setExecutionFlagsForTest({ emergencyStop: false, globalPaused: true, botRunning: false, disableStateFileWrite: true });
      setWorkerLeaderForTest(false, 0, 0);
      resetDurableTradingStateHydrationForTest(true);

      const statusOff = await httpRequest(baseUrl, '/api/setup/status');
      assert(statusOff.status === 200, `/api/setup/status returned ${statusOff.status}`);
      assert(statusOff.data.workerEnabled === false, 'workerEnabled must be false');
      assert(
        statusOff.data.backendEngineRunning === false,
        `backendEngineRunning must be false when workerEnabled=false (got ${statusOff.data.backendEngineRunning})`
      );
      assert(statusOff.data.autoTradingEnabled === false, 'autoTradingEnabled must be false when workerEnabled=false');

      process.env.ENABLE_TRADING_WORKER = 'true';
      setWorkerLeaderForTest(true, 7, Date.now() + 30_000);
      const statusOnPaused = await httpRequest(baseUrl, '/api/setup/status');
      assert(statusOnPaused.data.backendEngineRunning === true, 'backendEngineRunning must be true when worker enabled & leader');
      assert(statusOnPaused.data.autoTradingEnabled === false, 'autoTradingEnabled must still be false while globalPaused=true');

      setExecutionFlagsForTest({ emergencyStop: false, globalPaused: false, botRunning: true, disableStateFileWrite: true });
      const statusAutoActive = await httpRequest(baseUrl, '/api/setup/status');
      assert(statusAutoActive.data.autoTradingEnabled === true, 'autoTradingEnabled must be true when worker+lease+hydrated+unpaused');
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
      if (prevWorkerEnv === undefined) delete process.env.ENABLE_TRADING_WORKER;
      else process.env.ENABLE_TRADING_WORKER = prevWorkerEnv;
      setExecutionFlagsForTest({ emergencyStop: true, globalPaused: true, botRunning: false, disableStateFileWrite: true });
      setWorkerLeaderForTest(false, 0, 0);
    }

    console.log('✓ PASS [5/6]: /api/setup/status truthful backendEngineRunning & autoTradingEnabled reporting verified.');
    passed++;
  }

  // ---------------------------------------------------------------------------
  // TEST 6: Authenticated Operator Recovery Endpoints (/api/admin/recovery/live-reconcile & /recover-state)
  // ---------------------------------------------------------------------------
  {
    const prevSecret = process.env.OPERATOR_RECOVERY_SECRET;
    const prevAllowed = process.env.ALLOWED_ORIGINS;
    const prevCandidateMode = process.env.CANDIDATE_VERIFICATION_MODE;
    const prevCandidateKey = process.env.CANDIDATE_TERMINAL_ENCRYPTION_KEY;
    const prevProductionKey = process.env.TERMINAL_ENCRYPTION_KEY;
    const prevSecretManagerName = process.env.SECRET_MANAGER_SECRET_NAME;

    // Isolated test-only encryption key. Never use production credentials here.
    process.env.CANDIDATE_VERIFICATION_MODE = 'true';
    process.env.CANDIDATE_TERMINAL_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
    delete process.env.TERMINAL_ENCRYPTION_KEY;
    delete process.env.SECRET_MANAGER_SECRET_NAME;

    const secret = crypto.randomBytes(24).toString('hex');
    process.env.OPERATOR_RECOVERY_SECRET = secret;
    process.env.ALLOWED_ORIGINS = 'https://youtrabot.dynv6.net';

    const previousAdapter = securityStore.getAdapter();
    const adapter = new InProcessTestStoreAdapter();
    securityStore.setAdapterForTest(adapter);
    const mockDb = new MockFirestoreDb();
    mockDb.store.set('terminal_system_control/deployment_authority', {
      authorityState: 'PAUSED',
      activeRevision: REV,
      activeImageDigest: DIGEST,
      minimumFencingEpoch: 13,
      updatedBy: 'existing-operator',
      updatedAtMs: nowMs - 60_000,
    });
    setRecoveryFirestoreDbForTest(mockDb);
    setReconciliationBrokerGetForTest(async ep => {
      if (ep === '/accounts') {
        return {
          ok: true,
          status: 200,
          data: { accounts: [{ accountId: ACCOUNT_ID, accountName: 'Sanjay Jaiswal (Live)', accountType: 'CFD', currency: 'USD', preferred: true }] },
        };
      }
      if (ep === '/positions') return { ok: true, status: 200, data: { positions: [] } };
      if (ep === '/workingorders') return { ok: true, status: 200, data: { workingOrders: [] } };
      if (ep.startsWith('/history/activity')) return { ok: true, status: 200, data: { activities: [] } };
      return { ok: false, status: 404, data: null };
    });

    const token = crypto.randomBytes(24).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    await securityStore.createSession({
      sessionId: 'sess-op-1',
      tokenHash,
      deviceId: 'operator-sanjay',
      platform: 'web',
      status: 'active',
      role: 'operator',
      createdAtMs: nowMs,
      expiresAtMs: nowMs + 3600_000,
      lastSeenAtMs: nowMs,
    });

    const server = http.createServer(app);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as any;
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    process.env.ALLOWED_ORIGINS = baseUrl;

    try {
      // Exercise the CSRF guard independently of the candidate-mode route lock.
      // The foreign Origin must be rejected before any recovery action can run.
      const previousCandidateModeForCsrf = process.env.CANDIDATE_VERIFICATION_MODE;
      let csrfRes: { status: number; data: any };
      try {
        process.env.CANDIDATE_VERIFICATION_MODE = 'false';
        csrfRes = await httpRequest(baseUrl, '/api/admin/recovery/live-reconcile', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'x-operator-recovery-secret': secret,
            'x-operator-id': 'operator-sanjay',
            Origin: 'https://evil.example.com',
          },
          body: { operatorId: 'operator-sanjay', expectedAccountId: ACCOUNT_ID },
        });
      } finally {
        if (previousCandidateModeForCsrf === undefined) {
          delete process.env.CANDIDATE_VERIFICATION_MODE;
        } else {
          process.env.CANDIDATE_VERIFICATION_MODE = previousCandidateModeForCsrf;
        }
      }
      assert(csrfRes.status === 403 && csrfRes.data?.code === 'CSRF_ORIGIN_FORBIDDEN', `Expected 403 CSRF_ORIGIN_FORBIDDEN, got status=${csrfRes.status}, body=${JSON.stringify(csrfRes.data)}`);

      const headers = {
        Authorization: `Bearer ${token}`,
        'x-operator-recovery-secret': secret,
        'x-operator-id': 'operator-sanjay',
        Origin: baseUrl,
      };

      // Direct-manual attestation tests use only an in-memory store and
      // a strict mock transport. No real Capital.com request is permitted.
      const previousPortfolio = { ...portfolios[0] };
      const previousMockTransportHook = mockTransportHook;
      const previousWorkerEnvForAttestation = process.env.ENABLE_TRADING_WORKER;
      const previousCandidateModeForAttestation = process.env.CANDIDATE_VERIFICATION_MODE;
      const attestationDealIds = [
        '00000000-7548-8a33-02c5-e63e000154c4',
        '00000000-7548-69a7-02c5-e63e000154c4',
        '00000000-7547-2ab2-02c5-e63e000154c4',
        '00000000-7548-9afd-02c5-e63e000154c4',
        '00000000-7548-bca0-02c5-e63e000154c4',
      ];
      const attestationRequests: Array<{ endpoint: string; method: string }> = [];

      try {
        Object.assign(portfolios[0], {
          identifier: 'mock-operator',
          password: 'mock-password',
          apiKey: 'mock-api-key',
          accountId: ACCOUNT_ID,
          cst: 'mock-cst',
          securityToken: 'mock-security-token',
          connected: true,
        });
        setExecutionFlagsForTest({ authStatus: 'DISCONNECTED' });

        setMockTransportHook(async req => {
          attestationRequests.push({
            endpoint: req.endpoint.split('?')[0],
            method: req.method.toUpperCase(),
          });

          if (req.method.toUpperCase() !== 'GET') {
            throw new Error(`TEST BLOCKED NON-GET BROKER REQUEST: ${req.method} ${req.endpoint}`);
          }

          const endpoint = req.endpoint.split('?')[0];

          if (endpoint === '/accounts') {
            return {
              ok: true,
              status: 200,
              data: {
                accounts: [{
                  accountId: ACCOUNT_ID,
                  accountName: 'YOUtra Test LIVE Account',
                  accountType: 'CFD',
                  currency: 'USD',
                  preferred: true,
                }],
              },
            };
          }

          if (endpoint === '/positions') {
            return {
              ok: true,
              status: 200,
              data: {
                positions: [
                  { position: { dealId: attestationDealIds[0], direction: 'BUY', size: 0.01 }, market: { epic: 'XAUUSD' } },
                  { position: { dealId: attestationDealIds[1], direction: 'SELL', size: 0.1 }, market: { epic: 'US100' } },
                  { position: { dealId: attestationDealIds[2], direction: 'BUY', size: 0.01 }, market: { epic: 'ETHUSD' } },
                  { position: { dealId: attestationDealIds[3], direction: 'SELL', size: 0.01 }, market: { epic: 'BTCUSD' } },
                ],
              },
            };
          }

          if (endpoint === '/workingorders') {
            return {
              ok: true,
              status: 200,
              data: {
                workingOrders: [{
                  workingOrderData: {
                    dealId: attestationDealIds[4],
                    direction: 'BUY',
                    orderType: 'LIMIT',
                    orderSize: 0.1,
                  },
                  marketData: { epic: 'USOIL' },
                }],
              },
            };
          }

          throw new Error(`TEST BLOCKED UNEXPECTED BROKER ENDPOINT: ${req.method} ${req.endpoint}`);
        });

        // Isolate route validation from the candidate-mode route lock.
        // This is a local test server with an in-memory store and strict GET-only
        // mock transport; the real trading worker remains disabled.
        process.env.CANDIDATE_VERIFICATION_MODE = 'false';
        process.env.ENABLE_TRADING_WORKER = 'false';

        // Missing account identity must fail before any broker request.
        resetMockTransportRequestCounter();
        const missingAccountRes = await httpRequest(
          baseUrl,
          '/api/admin/recovery/attest-direct-manual',
          {
            method: 'POST',
            headers,
            body: {
              operatorId: 'operator-sanjay',
              confirmDirectManual: true,
              dealIds: attestationDealIds,
            },
          }
        );

        assert(
          missingAccountRes.status === 409 &&
          missingAccountRes.data?.errorCode === 'ATTESTATION_NOT_COMPLETED',
          `Missing expectedAccountId must fail closed; got ${missingAccountRes.status}: ${JSON.stringify(missingAccountRes.data)}`
        );
        assert(
          getMockTransportRequestCounter() === 0,
          'Missing expectedAccountId must be rejected before any broker request.'
        );

        // Valid five-item LIVE attestation.
        resetMockTransportRequestCounter();
        const attestationBody = {
          operatorId: 'operator-sanjay',
          expectedAccountId: ACCOUNT_ID,
          confirmDirectManual: true,
          dealIds: attestationDealIds,
        };

        const firstAttestation = await httpRequest(
          baseUrl,
          '/api/admin/recovery/attest-direct-manual',
          { method: 'POST', headers, body: attestationBody }
        );

        assert(
          firstAttestation.status === 200 && firstAttestation.data?.ok === true,
          `Expected successful direct-manual attestation, got ${firstAttestation.status}: ${JSON.stringify(firstAttestation.data)}`
        );
        assert(firstAttestation.data.attestedCount === 5, 'Exactly five items must be attested.');
        assert(firstAttestation.data.newlyWrittenAttestationCount === 5, 'First run must write exactly five new audit records.');
        assert(firstAttestation.data.accountId === ACCOUNT_ID, 'Attestation must report the explicitly verified account.');
        assert(firstAttestation.data.accountEnvironment === 'LIVE', 'Attestation must identify the account as LIVE.');
        assert(firstAttestation.data.brokerActionsPerformed === 0, 'Attestation must perform zero broker mutations.');
        assert(firstAttestation.data.auditPersistence === 'STRICT', 'Attestation must use strict audit persistence.');

        assert(attestationRequests.length >= 3, 'Expected fresh account, positions, and working-orders GET snapshots.');
        assert(
          attestationRequests.every(r =>
            r.method === 'GET' &&
            ['/accounts', '/positions', '/workingorders'].includes(r.endpoint)
          ),
          `Only approved GET endpoints are permitted: ${JSON.stringify(attestationRequests)}`
        );

        const auditAfterFirstRun = await securityStore.listAllOperatorAuditLogs();
        const successfulAttestations = auditAfterFirstRun.filter(record =>
          record.action === 'CAPITAL_DIRECT_MANUAL_ATTESTATION' &&
          attestationDealIds.includes(String(record.details?.dealId || ''))
        );

        assert(successfulAttestations.length === 5, `Expected exactly five durable attestation records, got ${successfulAttestations.length}.`);

        for (const dealId of attestationDealIds) {
          const record = successfulAttestations.find(r => String(r.details?.dealId || '') === dealId);
          assert(Boolean(record), `Missing durable audit record for ${dealId}.`);

          const expectedAuditId = `manual-attestation-${crypto
            .createHash('sha256')
            .update(`${ACCOUNT_ID}:${dealId}`)
            .digest('hex')}`;

          assert(record!.auditId === expectedAuditId, `Audit ID is not deterministic for ${dealId}.`);
          assert(record!.outcome === 'EXECUTED', `Audit outcome must be EXECUTED for ${dealId}.`);
          assert(record!.details?.operatorAttestation === true, `Operator attestation flag missing for ${dealId}.`);
          assert(record!.details?.source === 'DIRECT_CAPITAL_TERMINAL', `Direct-terminal source missing for ${dealId}.`);
        }

        // Same operator retry: verify broker snapshots again, but write no duplicates.
        const secondAttestation = await httpRequest(
          baseUrl,
          '/api/admin/recovery/attest-direct-manual',
          { method: 'POST', headers, body: attestationBody }
        );

        assert(
          secondAttestation.status === 200 && secondAttestation.data?.ok === true,
          `Idempotent retry failed: ${secondAttestation.status}: ${JSON.stringify(secondAttestation.data)}`
        );
        assert(secondAttestation.data.attestedCount === 5, 'Retry must recognize all five previously attested items.');
        assert(secondAttestation.data.newlyWrittenAttestationCount === 0, 'Retry must write zero duplicate audit records.');
        assert(secondAttestation.data.brokerActionsPerformed === 0, 'Retry must perform zero broker mutations.');

        const auditAfterRetry = await securityStore.listAllOperatorAuditLogs();
        const finalSuccessfulAttestations = auditAfterRetry.filter(record =>
          record.action === 'CAPITAL_DIRECT_MANUAL_ATTESTATION' &&
          attestationDealIds.includes(String(record.details?.dealId || ''))
        );
        assert(finalSuccessfulAttestations.length === 5, 'Retry must leave exactly five successful attestation records.');

        assert(
          attestationRequests.every(r =>
            r.method === 'GET' &&
            ['/accounts', '/positions', '/workingorders'].includes(r.endpoint)
          ),
          'A non-GET or unexpected endpoint was attempted during attestation tests.'
        );

        console.log('✓ PASS: Direct-manual attestation rejects missing account ID before broker calls.');
        console.log('✓ PASS: Five LIVE items produce five deterministic immutable audit records.');
        console.log('✓ PASS: Same-operator retry is idempotent and creates zero duplicate records.');
        console.log('✓ PASS: Mock broker transport observed GET-only approved endpoints.');
      } finally {
        Object.assign(portfolios[0], previousPortfolio);
        setMockTransportHook(previousMockTransportHook);
        setExecutionFlagsForTest({ authStatus: 'DISCONNECTED' });
        if (previousWorkerEnvForAttestation === undefined) delete process.env.ENABLE_TRADING_WORKER;
        else process.env.ENABLE_TRADING_WORKER = previousWorkerEnvForAttestation;
        if (previousCandidateModeForAttestation === undefined) delete process.env.CANDIDATE_VERIFICATION_MODE;
        else process.env.CANDIDATE_VERIFICATION_MODE = previousCandidateModeForAttestation;
      }

      // Exercise the complete recovery flow only against the in-memory test
      // database and mocked read-only broker transport.
      const previousCandidateModeForRecovery = process.env.CANDIDATE_VERIFICATION_MODE;
      const previousProductionKeyForRecovery = process.env.TERMINAL_ENCRYPTION_KEY;
      const previousWorkerModeForRecovery = process.env.ENABLE_TRADING_WORKER;

      try {
        process.env.CANDIDATE_VERIFICATION_MODE = 'false';
        process.env.ENABLE_TRADING_WORKER = 'false';

        // Reuse only the random test key created by this test; never a production key.
        const isolatedTestKey = process.env.CANDIDATE_TERMINAL_ENCRYPTION_KEY;
        if (!isolatedTestKey) {
          throw new Error('Isolated candidate test encryption key is missing.');
        }
        process.env.TERMINAL_ENCRYPTION_KEY = isolatedTestKey;

        const recRes = await httpRequest(baseUrl, '/api/admin/recovery/live-reconcile', {
          method: 'POST',
          headers,
          body: { operatorId: 'operator-sanjay', expectedAccountId: ACCOUNT_ID },
        });
        assert(recRes.status === 200, `Expected 200 from /live-reconcile, got ${recRes.status}: ${JSON.stringify(recRes.data)}`);
        assert(recRes.data.safeToAuthorize === true && recRes.data.evidence, 'Expected safeToAuthorize=true with evidence');

        const stateRes = await httpRequest(baseUrl, '/api/admin/recovery/recover-state', {
          method: 'POST',
          headers,
          body: {
            operatorId: 'operator-sanjay',
            confirmed: true,
            verifiedProductionRevision: REV,
            verifiedImageDigest: DIGEST,
            verifiedHistoricalFencingEpoch: 12,
            canonicalConfig: buildCanonicalUserConfig(),
            reconciliationEvidence: recRes.data.evidence,
          },
        });
        assert(stateRes.status === 200 && stateRes.data.ok === true, `Expected 200 ok from /recover-state, got ${stateRes.status}: ${JSON.stringify(stateRes.data)}`);
        assert(stateRes.data.tradingStateCreated === true, 'Must create trading_state/primary');
        assert(stateRes.data.safetyStateCreated === true, 'Must create safety_state');
        assert(stateRes.data.deploymentAuthorityCreated === false, 'Must preserve existing deployment_authority');
      } finally {
        if (previousCandidateModeForRecovery === undefined) delete process.env.CANDIDATE_VERIFICATION_MODE;
        else process.env.CANDIDATE_VERIFICATION_MODE = previousCandidateModeForRecovery;

        if (previousProductionKeyForRecovery === undefined) delete process.env.TERMINAL_ENCRYPTION_KEY;
        else process.env.TERMINAL_ENCRYPTION_KEY = previousProductionKeyForRecovery;

        if (previousWorkerModeForRecovery === undefined) delete process.env.ENABLE_TRADING_WORKER;
        else process.env.ENABLE_TRADING_WORKER = previousWorkerModeForRecovery;
      }
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
      securityStore.setAdapterForTest(previousAdapter);
      setRecoveryFirestoreDbForTest(null);
      setReconciliationBrokerGetForTest(null);
      if (prevSecret === undefined) delete process.env.OPERATOR_RECOVERY_SECRET;
      else process.env.OPERATOR_RECOVERY_SECRET = prevSecret;
      if (prevAllowed === undefined) delete process.env.ALLOWED_ORIGINS;
      else process.env.ALLOWED_ORIGINS = prevAllowed;

      if (prevCandidateMode === undefined) delete process.env.CANDIDATE_VERIFICATION_MODE;
      else process.env.CANDIDATE_VERIFICATION_MODE = prevCandidateMode;
      if (prevCandidateKey === undefined) delete process.env.CANDIDATE_TERMINAL_ENCRYPTION_KEY;
      else process.env.CANDIDATE_TERMINAL_ENCRYPTION_KEY = prevCandidateKey;
      if (prevProductionKey === undefined) delete process.env.TERMINAL_ENCRYPTION_KEY;
      else process.env.TERMINAL_ENCRYPTION_KEY = prevProductionKey;
      if (prevSecretManagerName === undefined) delete process.env.SECRET_MANAGER_SECRET_NAME;
      else process.env.SECRET_MANAGER_SECRET_NAME = prevSecretManagerName;
    }

    console.log('✓ PASS [6/6]: Authenticated /api/admin/recovery/live-reconcile & /api/admin/recovery/recover-state end-to-end verified.');
    passed++;
  }

  console.log(`\n==============================================================================`);
  console.log(`  ALL ${passed}/${total} PRODUCTION RECOVERY & AUTO READINESS TESTS PASSED`);
  console.log(`==============================================================================`);
  process.exit(0);
}

main().catch(err => {
  console.error('\nTEST SUITE FAILED:', err);
  process.exit(1);
});
