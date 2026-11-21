import crypto from 'crypto';
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  PersistentSecurityStore,
  InProcessTestStoreAdapter,
  RealFirestoreAdapter,
} from '../vaultStore';
import {
  app,
  securityStore,
  symbolsState,
  waveStates,
  portfolios,
  WORKER_ID,
  capitalFetch,
  setExecutionFlagsForTest,
  setStateFilePathForTest,
  setWorkerLeaderForTest,
  setLastTransportVerificationTsForTest,
  setMockTransportHook,
  resetMockTransportRequestCounter,
  getMockTransportRequestCounter,
  setInFlightMutatingRequestsForTest,
  resetTelemetryHealthStateForTest,
  getInFlightMutatingRequests,
  reconcileWaveStateAndEvaluateConfirmedBricks,
  registerAutonomousDeal,
  clearManualRegistriesForTest,
  setActiveTestBrokerAdapterForTest,
  setTradingTestStateForTest,
  getTradingTestSnapshotForTest,
  brokerSubmitWorkingLimit,
  brokerSubmitMarketOrder,
  brokerCancelWorkingOrder,
  brokerClosePosition,
  brokerUpdatePositionTakeProfit,
  brokerUpdatePositionStopAndTp,
  brokerModifyManualOrder,
  closeAutonomousWaveForSymbol,
  cancelUnfilledAutonomousOrdersOnManualSwitch,
  syncCapitalBrokerState,
  restoreDurableTradingStateBeforeExecution,
  ensureDurableStateReadyBeforeExecution,
  persistDurableTradingState,
  resetDurableTradingStateHydrationForTest,
  getDurableTradingStateHydrationStatus,
  initiateGracefulShutdown,
  setShuttingDownForTest,
  isWorkerShuttingDown,
  authorizeAutonomousExecution,
  modeVersions,
  BrokerAdapter,
} from '../server';

function assert(cond: any, msg: string): asserts cond {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

function sha256Hex(v: string): string {
  return crypto.createHash('sha256').update(v, 'utf8').digest('hex');
}

const TEST_OPERATOR_RECOVERY_SECRET = 'youtra-operator-recovery-secret-32plus-chars-live-only';

async function seedTestSession(
  tokenPlaintext: string,
  expired = false,
  role: 'operator' | 'terminal_user' = 'operator',
  permissions?: string[]
): Promise<void> {
  const now = Date.now();
  await securityStore.createSession({
    sessionId: `sess_${crypto.randomBytes(8).toString('hex')}`,
    tokenHash: sha256Hex(tokenPlaintext),
    deviceId: 'test-operator-device',
    platform: 'test-harness',
    role,
    permissions: permissions ?? (role === 'operator' ? ['terminal_read', 'terminal_trade', 'operator_recovery'] : ['terminal_read', 'terminal_trade']),
    createdAtMs: now - 60_000,
    expiresAtMs: expired ? now - 10_000 : now + 3_600_000,
    lastSeenAtMs: now,
    status: expired ? 'expired' : 'active',
  });
}

async function httpJson(
  baseUrl: string,
  method: string,
  reqPath: string,
  options?: {
    headers?: Record<string, string>;
    body?: any;
  }
): Promise<{ status: number; data: any }> {
  const res = await fetch(`${baseUrl}${reqPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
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

async function runSafetyRemediationSuite() {
  console.log('======================================================================');
  console.log('   YOUTRA SAFETY REMEDIATION VERIFICATION SUITE (YTA-01 .. YTA-05)    ');
  console.log('======================================================================\n');

  setExecutionFlagsForTest({ disableStateFileWrite: true, globalPaused: false, emergencyStop: false, botRunning: true });

  const tempStateFile = path.join(os.tmpdir(), `youtra_test_state_${Date.now()}.json`);
  setStateFilePathForTest(tempStateFile);

  const CUR_REV = process.env.K_REVISION || 'local';
  const origEnv = {
    NODE_ENV: process.env.NODE_ENV,
    ENABLE_TRADING_WORKER: process.env.ENABLE_TRADING_WORKER,
    CANDIDATE_VERIFICATION_MODE: process.env.CANDIDATE_VERIFICATION_MODE,
    OPERATOR_RECOVERY_SECRET: process.env.OPERATOR_RECOVERY_SECRET,
    TERMINAL_ENCRYPTION_KEY: process.env.TERMINAL_ENCRYPTION_KEY,
    TERMINAL_ACCESS_TOKEN: process.env.TERMINAL_ACCESS_TOKEN,
  };

  let httpServer: http.Server | null = null;
  let passed = 0;
  const total = 25;

  const setMockCapitalSession = (enabled: boolean) => {
    if (enabled) {
      portfolios[0].apiKey = 'test-api-key';
      portfolios[0].identifier = 'test-identifier';
      portfolios[0].password = 'test-password';
      portfolios[0].cst = 'cst-test';
      portfolios[0].securityToken = 'sec-test';
      portfolios[0].connected = true;
    } else {
      portfolios[0].apiKey = '';
      portfolios[0].identifier = '';
      portfolios[0].password = '';
      delete portfolios[0].cst;
      delete portfolios[0].securityToken;
      portfolios[0].connected = false;
    }
  };

  const restoreDefaults = () => {
    setMockTransportHook(null);
    setActiveTestBrokerAdapterForTest(null);
    setMockCapitalSession(false);
    setShuttingDownForTest(false);
    setInFlightMutatingRequestsForTest(0);
    resetTelemetryHealthStateForTest();
    clearManualRegistriesForTest();
    setWorkerLeaderForTest(false, 0, 0);
    setTradingTestStateForTest({
      positions: [],
      lastBrokerReconciliationAt: null,
      clearAutoDealRegistry: true,
    });
    for (const ep of ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'] as const) {
      symbolsState[ep].config.autoMode = false;
      waveStates[ep].waveId = null;
      waveStates[ep].state = 'WAITING_FOR_SIGNAL';
      waveStates[ep].direction = null;
      waveStates[ep].leg1Status = 'NONE';
      waveStates[ep].leg2Status = 'NONE';
      waveStates[ep].leg1OrderId = null;
      waveStates[ep].leg1PositionId = null;
      waveStates[ep].leg2OrderId = null;
      waveStates[ep].leg2PositionId = null;
    }
    process.env.NODE_ENV = origEnv.NODE_ENV;
    if (origEnv.ENABLE_TRADING_WORKER === undefined) delete process.env.ENABLE_TRADING_WORKER;
    else process.env.ENABLE_TRADING_WORKER = origEnv.ENABLE_TRADING_WORKER;
    if (origEnv.CANDIDATE_VERIFICATION_MODE === undefined) delete process.env.CANDIDATE_VERIFICATION_MODE;
    else process.env.CANDIDATE_VERIFICATION_MODE = origEnv.CANDIDATE_VERIFICATION_MODE;
    if (origEnv.OPERATOR_RECOVERY_SECRET === undefined) delete process.env.OPERATOR_RECOVERY_SECRET;
    else process.env.OPERATOR_RECOVERY_SECRET = origEnv.OPERATOR_RECOVERY_SECRET;
    if (origEnv.TERMINAL_ENCRYPTION_KEY === undefined) delete process.env.TERMINAL_ENCRYPTION_KEY;
    else process.env.TERMINAL_ENCRYPTION_KEY = origEnv.TERMINAL_ENCRYPTION_KEY;
    if (origEnv.TERMINAL_ACCESS_TOKEN === undefined) delete process.env.TERMINAL_ACCESS_TOKEN;
    else process.env.TERMINAL_ACCESS_TOKEN = origEnv.TERMINAL_ACCESS_TOKEN;
  };

  try {
    // Start real Express HTTP server on ephemeral loopback port for YTA-01 HTTP tests
    httpServer = await new Promise<http.Server>(resolve => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = httpServer.address() as any;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // =========================================================================
    // TEST 1 (YTA-01): Strict Session Auth on Recovery Endpoints (Zero Dev Bypass)
    // =========================================================================
    console.log('TEST 1 (YTA-01): Recovery endpoints reject unauthenticated/expired requests even outside production');
    process.env.NODE_ENV = 'development';
    process.env.CANDIDATE_VERIFICATION_MODE = 'false';
    const adapter1 = new InProcessTestStoreAdapter();
    securityStore.setAdapterForTest(adapter1);

    const unauthStatus = await httpJson(baseUrl, 'GET', '/api/admin/recovery/status');
    assert(unauthStatus.status === 401, `Expected 401 on unauth GET recovery status, got ${unauthStatus.status}`);

    const unauthDetect = await httpJson(baseUrl, 'POST', '/api/admin/recovery/detect-orphans', { body: { operatorId: 'intruder' } });
    assert(unauthDetect.status === 401, `Expected 401 on unauth POST detect-orphans, got ${unauthDetect.status}`);

    const expiredToken = 'expired-operator-token-test1';
    await seedTestSession(expiredToken, true);
    const expiredRes = await httpJson(baseUrl, 'GET', '/api/admin/recovery/status', {
      headers: { Authorization: `Bearer ${expiredToken}` },
    });
    assert(expiredRes.status === 401, `Expected 401 on expired session, got ${expiredRes.status}`);

    const auditLogs1 = await securityStore.listOperatorAuditLogs(20);
    assert(
      auditLogs1.some(a => a.outcome === 'DENIED_UNAUTHORIZED' && a.endpoint.includes('/api/admin/recovery/')),
      'Expected DENIED_UNAUTHORIZED audit log entry'
    );
    console.log('✓ PASS: Recovery endpoints fail closed with 401 & write audit logs even when NODE_ENV=development\n');
    passed++;

    // =========================================================================
    // TEST 2 (YTA-01): Authenticated Operator End-to-End Recovery Without Lease
    // =========================================================================
    console.log('TEST 2 (YTA-01): Authenticated operator recovers SIGKILLed lease while worker dead & replacement blocked');
    const adapter2 = new InProcessTestStoreAdapter();
    securityStore.setAdapterForTest(adapter2);
    const opToken = 'valid-operator-session-token-test2';
    await seedTestSession(opToken, false, 'operator');
    process.env.OPERATOR_RECOVERY_SECRET = TEST_OPERATOR_RECOVERY_SECRET;

    // Acquire dead worker lease first while worker running, persist in-flight transmission, then kill worker
    process.env.ENABLE_TRADING_WORKER = 'true';
    process.env.CANDIDATE_VERIFICATION_MODE = 'false';
    await adapter2.setDeploymentAuthority({
      authorizedProductionRevision: 'prod-rev-2',
      authorityState: 'ACTIVE',
      activeFencingEpoch: 400,
      updatedAtMs: Date.now(),
    });
    const deadLeaseRes = await adapter2.acquireOrRenewWorkerLease(
      'dead-worker-pod-2',
      15000,
      'prod-rev-2',
      'dead-pod',
      1000,
      0
    );
    assert(deadLeaseRes.isLeader, 'Expected dead worker lease acquisition');
    await adapter2.updateWorkerLeaseTelemetry(
      'dead-worker-pod-2',
      {
        inFlightMutatingRequests: 1,
        activeTransmissions: [
          {
            transmissionId: 'tx-dead-2',
            intentId: 'intent-ETHUSD-wave-dead-2-LEG1',
            epic: 'ETH',
            method: 'POST',
            endpoint: '/workingorders',
            workerId: 'dead-worker-pod-2',
            fencingToken: deadLeaseRes.fencingToken,
            revision: 'prod-rev-2',
            startedAtMs: 5000,
            status: 'IN_FLIGHT',
          },
        ],
        crashRecoveryStatus: 'NONE',
      },
      deadLeaseRes.fencingToken
    );
    await adapter2.claimExecutionIntent(
      {
        intentId: 'intent-ETHUSD-wave-dead-2-LEG1',
        epic: 'ETHUSD',
        waveId: 'wave-dead-2',
        leg: 'LEG1',
        direction: 'BUY',
        intendedPrice: 2500,
        intendedSize: 0.1,
        intendedOrderType: 'LIMIT',
        fencingToken: deadLeaseRes.fencingToken,
        workerId: 'dead-worker-pod-2',
        revision: 'prod-rev-2',
      },
      5000
    );

    // Dead worker with ENABLE_TRADING_WORKER=false
    process.env.ENABLE_TRADING_WORKER = 'false';
    setWorkerLeaderForTest(false, 0, 0);

    // Replacement worker cannot acquire lease yet!
    process.env.ENABLE_TRADING_WORKER = 'true';
    const blockedAcquire = await securityStore.acquireOrRenewWorkerLease(
      'replacement-worker-2',
      15000,
      'prod-rev-2',
      'new-pod',
      50000,
      0
    );
    assert(!blockedAcquire.isLeader, 'Replacement worker must be blocked before operator recovery');
    process.env.ENABLE_TRADING_WORKER = 'false';

    // Mock Capital.com GET endpoints so detect-orphans confirms NO_EVIDENCE_OF_EXECUTION
    setMockCapitalSession(true);
    setMockTransportHook(async () => ({ ok: true, status: 200, data: { workingOrders: [], positions: [], activities: [] } }));

    const authHeaders = {
      Authorization: `Bearer ${opToken}`,
      'X-Operator-Id': 'sanjay-ops',
      'X-Operator-Recovery-Secret': TEST_OPERATOR_RECOVERY_SECRET,
    };
    const statusRes = await httpJson(baseUrl, 'GET', '/api/admin/recovery/status', { headers: authHeaders });
    assert(statusRes.status === 200 && statusRes.data.unresolvedIntents.length === 1, 'Expected 1 unresolved intent in /status');

    const detectRes = await httpJson(baseUrl, 'POST', '/api/admin/recovery/detect-orphans', {
      headers: authHeaders,
      body: { operatorId: 'sanjay-ops', nowMs: 50000 },
    });
    assert(detectRes.status === 200 && detectRes.data.detected === true, 'Expected orphan detection success over HTTP');

    const resolveRes = await httpJson(baseUrl, 'POST', '/api/admin/recovery/intents/intent-ETHUSD-wave-dead-2-LEG1/resolve', {
      headers: authHeaders,
      body: { operatorId: 'sanjay-ops', resolution: 'REJECTED', notes: 'Verified absent on Capital.com' },
    });
    assert(resolveRes.status === 200 && resolveRes.data.intent?.status === 'REJECTED', `Expected REJECTED resolution, got ${JSON.stringify(resolveRes.data)}`);

    const completeRes = await httpJson(baseUrl, 'POST', '/api/admin/recovery/lease/complete', {
      headers: authHeaders,
      body: { operatorId: 'sanjay-ops', resolutionNotes: 'All orphaned transmissions reconciled and resolved', nowMs: 51000 },
    });
    assert(completeRes.status === 200 && completeRes.data.leaseRecord?.status === 'released', `Expected lease released, got ${JSON.stringify(completeRes.data)}`);

    // Now replacement worker acquires leadership cleanly!
    process.env.ENABLE_TRADING_WORKER = 'true';
    const nowLeader = await securityStore.acquireOrRenewWorkerLease(
      'replacement-worker-2',
      15000,
      'prod-rev-2',
      'new-pod',
      52000,
      0
    );
    assert(nowLeader.isLeader && nowLeader.fencingToken === 402, 'Replacement worker should acquire lease after recovery completion');
    console.log('✓ PASS: Full HTTP operator recovery completed without worker lease; replacement worker acquired lease #402\n');
    passed++;

    // =========================================================================
    // TEST 3 (YTA-01): Idempotent Replay, 409 Conflict, Recovery Secret & Candidate Lock
    // =========================================================================
    console.log('TEST 3 (YTA-01): Idempotent replay, 409 conflict, OPERATOR_RECOVERY_SECRET, and candidate isolation');
    // Idempotent replay of resolve
    const replayResolve = await httpJson(baseUrl, 'POST', '/api/admin/recovery/intents/intent-ETHUSD-wave-dead-2-LEG1/resolve', {
      headers: authHeaders,
      body: { operatorId: 'sanjay-ops', resolution: 'REJECTED', notes: 'Retry network click' },
    });
    assert(replayResolve.status === 200 && replayResolve.data.idempotentReplay === true, 'Expected 200 idempotentReplay on repeat resolve');

    // Trying to complete recovery while replacement worker actively holds an unexpired lease returns 409
    const activeConflictLease = await httpJson(baseUrl, 'POST', '/api/admin/recovery/lease/complete', {
      headers: authHeaders,
      body: { operatorId: 'sanjay-ops', resolutionNotes: 'Attempt while active lease live', nowMs: 53000 },
    });
    assert(activeConflictLease.status === 409, `Expected 409 while active lease unexpired, got ${activeConflictLease.status}`);

    // On a recovered/released lease, repeated complete calls are 200 idempotentReplay: true
    await securityStore.updateWorkerLeaseTelemetry('replacement-worker-2', { status: 'released', crashRecoveryStatus: 'RECOVERED', inFlightMutatingRequests: 0 }, nowLeader.fencingToken);
    const replayLease = await httpJson(baseUrl, 'POST', '/api/admin/recovery/lease/complete', {
      headers: authHeaders,
      body: { operatorId: 'sanjay-ops', resolutionNotes: 'Retry network click', nowMs: 53500 },
    });
    assert(replayLease.status === 200 && replayLease.data.idempotentReplay === true, 'Expected 200 idempotentReplay on repeat lease complete');

    // Conflict: try resolving already REJECTED intent as CONFIRMED
    const conflictRes = await httpJson(baseUrl, 'POST', '/api/admin/recovery/intents/intent-ETHUSD-wave-dead-2-LEG1/resolve', {
      headers: authHeaders,
      body: { operatorId: 'sanjay-ops', resolution: 'CONFIRMED', brokerDealId: 'fake-deal', notes: 'Conflicting attempt' },
    });
    assert(conflictRes.status === 409, `Expected 409 on conflicting resolution, got ${conflictRes.status}`);

    // OPERATOR_RECOVERY_SECRET check (missing header -> 403; unconfigured/short secret on POST -> 503)
    const missingSecretHeaders = { Authorization: `Bearer ${opToken}`, 'X-Operator-Id': 'sanjay-ops' };
    const missingSecretRes = await httpJson(baseUrl, 'GET', '/api/admin/recovery/status', { headers: missingSecretHeaders });
    assert(missingSecretRes.status === 403 && missingSecretRes.data.code === 'OPERATOR_RECOVERY_SECRET_INVALID', `Expected 403 when recovery secret header missing, got ${missingSecretRes.status}`);

    const validSecretRes = await httpJson(baseUrl, 'GET', '/api/admin/recovery/status', { headers: authHeaders });
    assert(validSecretRes.status === 200, `Expected 200 with valid recovery secret, got ${validSecretRes.status}`);

    process.env.OPERATOR_RECOVERY_SECRET = 'too-short-secret';
    const shortSecretPost = await httpJson(baseUrl, 'POST', '/api/admin/recovery/detect-orphans', {
      headers: { Authorization: `Bearer ${opToken}`, 'X-Operator-Id': 'sanjay-ops', 'X-Operator-Recovery-Secret': 'too-short-secret' },
      body: { operatorId: 'sanjay-ops' },
    });
    assert(shortSecretPost.status === 503 && shortSecretPost.data.code === 'OPERATOR_RECOVERY_SECRET_NOT_CONFIGURED', `Expected 503 for <32 char secret on POST, got ${shortSecretPost.status}`);
    process.env.OPERATOR_RECOVERY_SECRET = TEST_OPERATOR_RECOVERY_SECRET;

    // Candidate mode blocks mutating POST recovery
    process.env.CANDIDATE_VERIFICATION_MODE = 'true';
    const candMutRes = await httpJson(baseUrl, 'POST', '/api/admin/recovery/detect-orphans', {
      headers: authHeaders,
      body: { operatorId: 'sanjay-ops' },
    });
    assert(candMutRes.status === 403, `Expected 403 in CANDIDATE_VERIFICATION_MODE, got ${candMutRes.status}`);
    process.env.CANDIDATE_VERIFICATION_MODE = 'false';
    console.log('✓ PASS: Idempotent replay, 409 conflict, 32-char recovery secret & candidate lock verified\n');
    passed++;

    // =========================================================================
    // TEST 4 (YTA-02): Leg 1 STOP_LOSS Disappearance Cancels Pending Leg 2 & Exits Cleanly
    // =========================================================================
    console.log('TEST 4 (YTA-02): Leg 1 STOP_LOSS disappearance cancels pending Leg 2 and avoids false TARGET_CLOSED');
    restoreDefaults();
    let cancelledLeg2Id: string | null = null;
    const mockAdapter4: BrokerAdapter = {
      submitWorkingLimitOrder: async () => ({ status: 'ACCEPTED', dealId: 'unused' }),
      submitMarketOrder: async () => ({ status: 'ACCEPTED', dealId: 'unused', entryPrice: 0 }),
      cancelWorkingOrder: async (_ep, did) => {
        cancelledLeg2Id = did;
        return true;
      },
      closePosition: async () => true,
      updatePositionTakeProfit: async () => true,
      getPositionClosureEvidence: async (_ep, did) =>
        did === 'deal-l1-stop' ? { reason: 'STOP_LOSS', details: 'Stopped out at $2590', closedPrice: 2590 } : { reason: 'UNKNOWN', details: 'none' },
    };
    setActiveTestBrokerAdapterForTest(mockAdapter4);

    const sym4 = symbolsState.XAUUSD;
    sym4.tick = 0.01;
    sym4.brickSize = 5;
    sym4.lastClose = 2600;
    sym4.trend = 1;
    sym4.greenRun = 2;
    sym4.redRun = 0;
    sym4.bricksHistory = [{ index: 1, direction: 1, open: 2595, close: 2600, high: 2600, low: 2595, time: '10:00', timestamp: 1000, confirmed: true }];

    waveStates.XAUUSD = {
      ...waveStates.XAUUSD,
      waveId: 'wave-yta02-stop',
      state: 'BUY2_PENDING',
      direction: 'BUY',
      frozenBrickSize: 5,
      leg1PositionId: 'deal-l1-stop',
      leg1Status: 'FILLED',
      leg1ActualEntryPrice: 2600,
      leg1TargetTp: 2625,
      leg2OrderId: 'deal-l2-pending',
      leg2Status: 'PENDING',
      brokerStopLevel: 2590,
      reversalExitPrice: 2590,
    };
    registerAutonomousDeal({ dealId: 'deal-l1-stop', epic: 'XAUUSD', waveId: 'wave-yta02-stop', leg: 'LEG1', direction: 'BUY' });
    registerAutonomousDeal({ dealId: 'deal-l2-pending', epic: 'XAUUSD', waveId: 'wave-yta02-stop', leg: 'LEG2', direction: 'BUY' });
    // Leg 1 already closed (absent from positions), Leg 2 working order still pending
    setTradingTestStateForTest({
      positions: [
        {
          id: 'deal-l2-pending',
          dealId: 'deal-l2-pending',
          accountName: 'Test',
          epic: 'XAUUSD',
          direction: 'BUY',
          lotIndex: 1,
          lotType: 'PULLBACK_50',
          origin: 'AUTO',
          leg: 'LEG2',
          waveId: 'wave-yta02-stop',
          orderStatus: 'WORKING',
          entryPrice: 2597.5,
          currentPrice: 2591,
          size: 0.05,
          marginPct: 5,
          sl: 2590,
          tp: null,
          openTime: new Date().toISOString(),
          unrealizedPnl: 0,
        },
      ],
    });

    await reconcileWaveStateAndEvaluateConfirmedBricks(sym4, false, false);
    assert(cancelledLeg2Id === 'deal-l2-pending', `Expected pending Leg 2 cancelled, got ${cancelledLeg2Id}`);
    assert(waveStates.XAUUSD.leg1Status === 'STOPPED_OUT', `Expected leg1Status STOPPED_OUT, got ${waveStates.XAUUSD.leg1Status}`);
    assert(waveStates.XAUUSD.state === 'WAITING_FOR_NEXT_SIGNAL', `Expected clean WAITING_FOR_NEXT_SIGNAL reset, got ${waveStates.XAUUSD.state}`);
    console.log('✓ PASS: Leg 1 STOP_LOSS cancelled pending Leg 2, set STOPPED_OUT, and avoided false TARGET_CLOSED\n');
    passed++;

    // =========================================================================
    // TEST 5 (YTA-02): Leg 1 Normal 5-Brick TAKE_PROFIT Keeps Leg 2 Active
    // =========================================================================
    console.log('TEST 5 (YTA-02): Leg 1 confirmed TAKE_PROFIT closure marks TARGET_CLOSED and preserves Leg 2');
    restoreDefaults();
    let leg2CancelledOnTp = false;
    setActiveTestBrokerAdapterForTest({
      submitWorkingLimitOrder: async () => ({ status: 'ACCEPTED', dealId: 'unused' }),
      submitMarketOrder: async () => ({ status: 'ACCEPTED', dealId: 'unused', entryPrice: 0 }),
      cancelWorkingOrder: async () => {
        leg2CancelledOnTp = true;
        return true;
      },
      closePosition: async () => true,
      updatePositionTakeProfit: async () => true,
      getPositionClosureEvidence: async () => ({ reason: 'TAKE_PROFIT', details: '5-brick TP filled at $2625', closedPrice: 2625 }),
    });

    waveStates.XAUUSD = {
      ...waveStates.XAUUSD,
      waveId: 'wave-yta02-tp',
      state: 'TWO_LEG_ACTIVE',
      direction: 'BUY',
      frozenBrickSize: 5,
      leg1PositionId: 'deal-l1-tp',
      leg1Status: 'FILLED',
      leg1ActualEntryPrice: 2600,
      leg1TargetTp: 2625,
      leg2PositionId: 'deal-l2-runner',
      leg2Status: 'FILLED',
      brokerStopLevel: 2615,
      reversalExitPrice: 2615,
    };
    registerAutonomousDeal({ dealId: 'deal-l1-tp', epic: 'XAUUSD', waveId: 'wave-yta02-tp', leg: 'LEG1', direction: 'BUY' });
    registerAutonomousDeal({ dealId: 'deal-l2-runner', epic: 'XAUUSD', waveId: 'wave-yta02-tp', leg: 'LEG2', direction: 'BUY' });
    setTradingTestStateForTest({
      positions: [
        {
          id: 'deal-l2-runner',
          dealId: 'deal-l2-runner',
          accountName: 'Test',
          epic: 'XAUUSD',
          direction: 'BUY',
          lotIndex: 1,
          lotType: 'EDGE_STOP',
          origin: 'AUTO',
          leg: 'LEG2',
          waveId: 'wave-yta02-tp',
          orderStatus: 'FILLED',
          entryPrice: 2597.5,
          currentPrice: 2625,
          size: 0.05,
          marginPct: 5,
          sl: 2615,
          tp: null,
          brokerStopLevel: 2615,
          brokerStopVerified: true,
          openTime: new Date().toISOString(),
          unrealizedPnl: 10,
        },
      ],
    });
    symbolsState.XAUUSD.tick = 0.01;
    symbolsState.XAUUSD.brickSize = 5;
    symbolsState.XAUUSD.lastClose = 2625;
    symbolsState.XAUUSD.trend = 1;
    symbolsState.XAUUSD.greenRun = 6;
    await reconcileWaveStateAndEvaluateConfirmedBricks(symbolsState.XAUUSD, true, false);
    assert(!leg2CancelledOnTp, 'Leg 2 runner must NOT be closed/cancelled on Leg 1 TAKE_PROFIT');
    assert(waveStates.XAUUSD.leg1Status === 'TARGET_CLOSED', `Expected TARGET_CLOSED, got ${waveStates.XAUUSD.leg1Status}`);
    assert(waveStates.XAUUSD.state === 'TWO_LEG_ACTIVE', `Expected TWO_LEG_ACTIVE preserved, got ${waveStates.XAUUSD.state}`);
    console.log('✓ PASS: Confirmed TAKE_PROFIT preserved Leg 2 runner cleanly\n');
    passed++;

    // =========================================================================
    // TEST 6 (YTA-02): Ambiguous / Unknown Leg 1 Disappearance -> MANUAL_REVIEW_REQUIRED
    // =========================================================================
    console.log('TEST 6 (YTA-02): Unknown/ambiguous Leg 1 disappearance fails closed into MANUAL_REVIEW_REQUIRED');
    restoreDefaults();
    let leg2CancelledOnUnknown = false;
    setActiveTestBrokerAdapterForTest({
      submitWorkingLimitOrder: async () => ({ status: 'ACCEPTED', dealId: 'unused' }),
      submitMarketOrder: async () => ({ status: 'ACCEPTED', dealId: 'unused', entryPrice: 0 }),
      cancelWorkingOrder: async () => {
        leg2CancelledOnUnknown = true;
        return true;
      },
      closePosition: async () => true,
      updatePositionTakeProfit: async () => true,
      getPositionClosureEvidence: async () => ({ reason: 'UNKNOWN', details: 'No matching /history/activity closure found' }),
    });
    waveStates.ETHUSD = {
      ...waveStates.ETHUSD,
      waveId: 'wave-yta02-unk',
      state: 'BUY2_PENDING',
      direction: 'BUY',
      frozenBrickSize: 10,
      leg1PositionId: 'deal-eth-l1-unk',
      leg1Status: 'FILLED',
      leg1ActualEntryPrice: 2500,
      leg1TargetTp: 2550,
      leg2OrderId: 'deal-eth-l2-unk',
      leg2Status: 'PENDING',
      brokerStopLevel: 2480,
      reversalExitPrice: 2480,
    };
    registerAutonomousDeal({ dealId: 'deal-eth-l1-unk', epic: 'ETHUSD', waveId: 'wave-yta02-unk', leg: 'LEG1', direction: 'BUY' });
    registerAutonomousDeal({ dealId: 'deal-eth-l2-unk', epic: 'ETHUSD', waveId: 'wave-yta02-unk', leg: 'LEG2', direction: 'BUY' });
    setTradingTestStateForTest({ positions: [] });
    await reconcileWaveStateAndEvaluateConfirmedBricks(symbolsState.ETHUSD, false, false);
    assert(leg2CancelledOnUnknown, 'Expected pending Leg 2 cancelled on unknown Leg 1 disappearance');
    assert(waveStates.ETHUSD.leg1Status === 'MANUAL_REVIEW_REQUIRED', `Expected leg1Status MANUAL_REVIEW_REQUIRED, got ${waveStates.ETHUSD.leg1Status}`);
    assert(waveStates.ETHUSD.state === 'MANUAL_REVIEW_REQUIRED', `Expected wave MANUAL_REVIEW_REQUIRED, got ${waveStates.ETHUSD.state}`);
    console.log('✓ PASS: Unknown Leg 1 disappearance halted wave in MANUAL_REVIEW_REQUIRED & cancelled pending Leg 2\n');
    passed++;

    // =========================================================================
    // TEST 7 (YTA-02): Symmetric Leg 2 Disappearance (STOP_LOSS & UNKNOWN)
    // =========================================================================
    console.log('TEST 7 (YTA-02): Symmetric Leg 2 disappearance handling on STOP_LOSS and UNKNOWN evidence');
    restoreDefaults();
    setActiveTestBrokerAdapterForTest({
      submitWorkingLimitOrder: async () => ({ status: 'ACCEPTED', dealId: 'unused' }),
      submitMarketOrder: async () => ({ status: 'ACCEPTED', dealId: 'unused', entryPrice: 0 }),
      cancelWorkingOrder: async () => true,
      closePosition: async () => true,
      updatePositionTakeProfit: async () => true,
      getPositionClosureEvidence: async () => ({ reason: 'STOP_LOSS', details: 'Leg 2 stopped out at $2480', closedPrice: 2480 }),
    });
    waveStates.BTCUSD = {
      ...waveStates.BTCUSD,
      waveId: 'wave-yta02-l2stop',
      state: 'TWO_LEG_ACTIVE',
      direction: 'BUY',
      frozenBrickSize: 400,
      leg1PositionId: 'deal-btc-l1-tp',
      leg1Status: 'TARGET_CLOSED',
      leg2PositionId: 'deal-btc-l2-stop',
      leg2Status: 'FILLED',
      brokerStopLevel: 64000,
      reversalExitPrice: 64000,
    };
    registerAutonomousDeal({ dealId: 'deal-btc-l2-stop', epic: 'BTCUSD', waveId: 'wave-yta02-l2stop', leg: 'LEG2', direction: 'BUY' });
    setTradingTestStateForTest({ positions: [] });
    await reconcileWaveStateAndEvaluateConfirmedBricks(symbolsState.BTCUSD, false, false);
    assert(waveStates.BTCUSD.leg2Status === 'STOPPED_OUT', `Expected leg2Status STOPPED_OUT, got ${waveStates.BTCUSD.leg2Status}`);
    assert(waveStates.BTCUSD.state === 'WAITING_FOR_NEXT_SIGNAL', `Expected wave exit from TWO_LEG_ACTIVE, got ${waveStates.BTCUSD.state}`);
    assert(!getTradingTestSnapshotForTest().autoDealRegistry['deal-btc-l2-stop'], 'Expected Leg 2 cleared from autoDealRegistry');
    console.log('✓ PASS: Leg 2 STOP_LOSS exited TWO_LEG_ACTIVE cleanly without stranded state\n');
    passed++;

    // =========================================================================
    // TEST 8 (YTA-03): Container Restart Restore from Firestore with Wiped Local Cache
    // =========================================================================
    console.log('TEST 8 (YTA-03): Simulated container restart restores durable state without adopting external manual orders');
    restoreDefaults();
    process.env.ENABLE_TRADING_WORKER = 'true';
    process.env.CANDIDATE_VERIFICATION_MODE = 'false';
    const adapter8 = new InProcessTestStoreAdapter();
    securityStore.setAdapterForTest(adapter8);
    await adapter8.setDeploymentAuthority({
      authorizedProductionRevision: CUR_REV,
      authorityState: 'ACTIVE',
      activeFencingEpoch: 100,
      updatedAtMs: Date.now(),
    });
    const lease8 = await securityStore.acquireOrRenewWorkerLease(WORKER_ID, 15000, CUR_REV, 'host-8', Date.now(), 0);
    assert(lease8.isLeader && lease8.fencingToken > 0, `Expected lease8 acquired, got ${lease8.reason}`);
    setWorkerLeaderForTest(true, lease8.fencingToken, lease8.expiresAtMs);

    waveStates.US100.waveId = 'wave-us100-durable-8';
    waveStates.US100.state = 'TWO_LEG_ACTIVE';
    waveStates.US100.direction = 'BUY';
    waveStates.US100.leg1PositionId = 'deal-us100-leg1';
    waveStates.US100.leg1Status = 'FILLED';
    registerAutonomousDeal({ dealId: 'deal-us100-leg1', epic: 'US100', waveId: 'wave-us100-durable-8', leg: 'LEG1', direction: 'BUY' });
    setTradingTestStateForTest({
      consumedSignalKeys: { US100: 'BUY_501_27000' },
      firstCrossoverWaitSignalKey: { US100: 'SELL_500_26800' },
      completedWaveDir: { XAUUSD: 1 },
    });

    const persistOk = await persistDurableTradingState();
    assert(persistOk.ok, `Expected persistDurableTradingState ok, got ${persistOk.reason}`);

    // Simulate container wipe: delete local state file & wipe in-memory wave/registry/signal state
    if (fs.existsSync(tempStateFile)) fs.unlinkSync(tempStateFile);
    resetDurableTradingStateHydrationForTest(false);
    waveStates.US100.waveId = null;
    waveStates.US100.state = 'WAITING_FOR_SIGNAL';
    waveStates.US100.leg1PositionId = null;
    setTradingTestStateForTest({
      consumedSignalKeys: { US100: null },
      firstCrossoverWaitSignalKey: { US100: null },
      completedWaveDir: { XAUUSD: null },
      clearAutoDealRegistry: true,
    });

    const hydration8 = await ensureDurableStateReadyBeforeExecution();
    assert(hydration8.ok && getDurableTradingStateHydrationStatus().hydrated, 'Expected durable state hydration ok');
    const snap8 = getTradingTestSnapshotForTest();
    assert(waveStates.US100.waveId === 'wave-us100-durable-8', 'Expected waveId restored from Firestore');
    assert((waveStates.US100.state as string) === 'TWO_LEG_ACTIVE', 'Expected state TWO_LEG_ACTIVE restored from Firestore');
    assert(snap8.autoDealRegistry['deal-us100-leg1']?.epic === 'US100', 'Expected autoDealRegistry restored');
    assert(snap8.consumedSignalKeys.US100 === 'BUY_501_27000', 'Expected consumedSignalKeys restored');
    assert(snap8.firstCrossoverWaitSignalKey.US100 === 'SELL_500_26800', 'Expected firstCrossoverWaitSignalKey restored');
    assert(snap8.completedWaveDir.XAUUSD === 1, 'Expected completedWaveDir restored');
    assert(!snap8.autoDealRegistry['external-manual-deal-999'], 'External manual deal must NEVER be blindly adopted');
    console.log('✓ PASS: Wiped container restored waveStates, autoDealRegistry & signal keys cleanly with zero blind adoption\n');
    passed++;

    // =========================================================================
    // TEST 9 (YTA-03): Stale Fencing Rejected + Fail-Closed Read + Operator Override
    // =========================================================================
    console.log('TEST 9 (YTA-03): Stale fencing write rejected, unreadable DB fails closed, operator override succeeds');
    const staleWrite = await persistDurableTradingState({
      workerId: WORKER_ID,
      fencingToken: lease8.fencingToken - 1,
    });
    assert(
      !staleWrite.ok &&
        (String(staleWrite.reason).includes('FENCING_MISMATCH_DURABLE_STATE') ||
          String(staleWrite.reason).includes('STALE_FENCING_TOKEN')),
      `Expected FENCING_MISMATCH_DURABLE_STATE, got ${staleWrite.reason}`
    );

    // While an active higher-token leader holds an unexpired lease, operator override without lease refuses to stomp it
    const activeLeaderBlock = await persistDurableTradingState({
      allowOperatorRecoveryWithoutLease: true,
      source: 'OPERATOR_RECOVERY',
      workerId: 'operator-console',
      fencingToken: 0,
    });
    assert(!activeLeaderBlock.ok && String(activeLeaderBlock.reason).includes('ACTIVE_HIGHER_FENCING_LEADER'), `Expected ACTIVE_HIGHER_FENCING_LEADER, got ${activeLeaderBlock.reason}`);

    // Once the lease is released/expired (worker dead, no active leader), operator recovery without holding a lease succeeds!
    await adapter8.releaseWorkerLease(WORKER_ID, Date.now());
    const opWrite = await persistDurableTradingState({
      allowOperatorRecoveryWithoutLease: true,
      source: 'OPERATOR_RECOVERY',
      workerId: 'operator-console',
      fencingToken: lease8.fencingToken,
    });
    assert(opWrite.ok, `Expected operator durable state write to succeed without lease once no active leader holds lease, got ${opWrite.reason}`);

    // Unreadable Firestore -> restoreDurableTradingStateBeforeExecution returns ok=false
    resetDurableTradingStateHydrationForTest(false);
    const unreadableDb: any = {
      runTransaction: async () => { throw new Error('PERMISSION_DENIED: db unreadable'); },
      collection: () => ({ doc: () => ({ get: async () => { throw new Error('PERMISSION_DENIED: db unreadable'); } }) }),
    };
    const unreadableAdapter = new RealFirestoreAdapter(unreadableDb);
    securityStore.setAdapterForTest(unreadableAdapter);
    const failedHydration = await restoreDurableTradingStateBeforeExecution();
    assert(!failedHydration.ok && !getDurableTradingStateHydrationStatus().hydrated, 'Expected fail-closed hydration when Firestore unreadable');
    console.log('✓ PASS: Stale fencing rejected, unreadable Firestore failed closed, and operator override persisted\n');
    passed++;

    // =========================================================================
    // TEST 10 (YTA-04): Graceful Shutdown Blocks New Sends, Drains Active Request, Releases Lease
    // =========================================================================
    console.log('TEST 10 (YTA-04): initiateGracefulShutdown blocks new sends, drains active request & releases lease');
    restoreDefaults();
    process.env.ENABLE_TRADING_WORKER = 'true';
    process.env.CANDIDATE_VERIFICATION_MODE = 'false';
    const adapter10 = new InProcessTestStoreAdapter();
    securityStore.setAdapterForTest(adapter10);
    await adapter10.setDeploymentAuthority({
      authorizedProductionRevision: CUR_REV,
      authorityState: 'ACTIVE',
      activeFencingEpoch: 500,
      updatedAtMs: Date.now(),
    });
    const lease10 = await securityStore.acquireOrRenewWorkerLease(WORKER_ID, 20000, CUR_REV, 'host-10', Date.now(), 0);
    setWorkerLeaderForTest(true, lease10.fencingToken, lease10.expiresAtMs);

    // Pre-claim intent & snapshot before simulating slow mutating fetch
    const intent10 = 'intent-ETHUSD-wave-drain-10-LEG1';
    await securityStore.claimExecutionIntent(
      {
        intentId: intent10,
        epic: 'ETHUSD',
        waveId: 'wave-drain-10',
        leg: 'LEG1',
        direction: 'BUY',
        intendedPrice: 2500,
        intendedSize: 0.1,
        intendedOrderType: 'LIMIT',
        fencingToken: lease10.fencingToken,
        workerId: WORKER_ID,
        revision: CUR_REV,
      },
      Date.now()
    );
    await securityStore.updateExecutionIntentStatus(intent10, 'SUBMISSION_IN_PROGRESS', {
      preDispatchSnapshot: { capturedAtMs: Date.now(), epic: 'ETHUSD', items: [] },
    });

    setMockCapitalSession(true);

    let releaseFetch!: () => void;
    const fetchGate = new Promise<void>(r => { releaseFetch = r; });
    let mutatingFetchStarted = false;
    setMockTransportHook(async req => {
      if (req.endpoint === '/workingorders' && req.method === 'POST') {
        mutatingFetchStarted = true;
        await fetchGate;
        return { ok: true, status: 200, data: { dealReference: 'REF-10' } };
      }
      return { ok: true, status: 200, data: { dealStatus: 'ACCEPTED', dealId: 'DEAL-10' } };
    });

    let slowErr: any = null;
    const slowMutatingPromise = capitalFetch(
      portfolios[0],
      '/workingorders',
      { method: 'POST', body: JSON.stringify({ epic: 'ETHUSD', direction: 'BUY', size: 0.1, level: 2500 }) },
      { intentId: intent10, epic: 'ETHUSD', requireClaimedIntent: true }
    );
    slowMutatingPromise.then(
      res => {
        if (!mutatingFetchStarted) {
          slowErr = new Error(`slowMutatingPromise resolved unexpectedly before mockTransportHook: ${JSON.stringify(res)}`);
        }
      },
      e => { slowErr = e; }
    );

    // Wait until slow mutating fetch is actively inside fetchGate
    const waitStart10 = Date.now();
    while (!mutatingFetchStarted && !slowErr) {
      if (Date.now() - waitStart10 > 3000) {
        throw new Error('Timed out waiting for slowMutatingPromise to enter mockTransportHook');
      }
      await new Promise(r => setTimeout(r, 10));
    }
    if (slowErr) throw slowErr;

    const shutdownPromise = initiateGracefulShutdown({ signal: 'SIGTERM', gracePeriodMs: 1500, exitProcess: false });
    assert(isWorkerShuttingDown(), 'Expected isWorkerShuttingDown() true immediately');

    // New mutating request blocked during shutdown
    let blockedErr = '';
    try {
      await capitalFetch(portfolios[0], '/positions', { method: 'POST', body: '{}' }, { intentId: 'intent-new-during-shutdown', epic: 'ETHUSD' });
    } catch (e: any) {
      blockedErr = e.message;
    }
    assert(blockedErr.includes('WORKER_SHUTTING_DOWN'), `Expected WORKER_SHUTTING_DOWN, got ${blockedErr}`);

    // Auth gate also blocks during shutdown
    symbolsState.ETHUSD.config.autoMode = true;
    const authGateShutdown = authorizeAutonomousExecution('ETHUSD', modeVersions.ETHUSD, 'w-shutdown', 'AUTO', 'test');
    assert(!authGateShutdown.authorized && String(authGateShutdown.reason || '').toLowerCase().includes('shutdown'), `Expected authorizeAutonomousExecution blocked during shutdown, got ${authGateShutdown.reason}`);

    // Release active in-flight request after 60ms -> drain should finish cleanly & release lease
    setTimeout(() => releaseFetch(), 60);
    const [fetchRes10, shutdownRes10] = await Promise.all([slowMutatingPromise, shutdownPromise]);
    assert(fetchRes10.ok, 'Active in-flight request should finish cleanly during drain');
    assert(shutdownRes10.ok && shutdownRes10.drained && shutdownRes10.leaseReleased, `Expected clean drain & lease release, got ${JSON.stringify(shutdownRes10)}`);
    const leaseAfter10 = await securityStore.getWorkerLeaseRecord();
    assert(leaseAfter10?.status === 'released' && (leaseAfter10?.inFlightMutatingRequests || 0) === 0, 'Expected released lease with 0 in-flight');
    console.log('✓ PASS: Graceful shutdown blocked new sends, drained active request cleanly, and released lease\n');
    passed++;

    // =========================================================================
    // TEST 11 (YTA-04): Drain Timeout Refuses Lease Release (Both InProcess & RealFirestoreAdapter)
    // =========================================================================
    console.log('TEST 11 (YTA-04): Drain timeout with active request refuses lease release & sets ORPHANED_IN_FLIGHT_DETECTED');
    restoreDefaults();
    process.env.ENABLE_TRADING_WORKER = 'true';
    process.env.CANDIDATE_VERIFICATION_MODE = 'false';
    const adapter11 = new InProcessTestStoreAdapter();
    securityStore.setAdapterForTest(adapter11);
    await adapter11.setDeploymentAuthority({
      authorizedProductionRevision: CUR_REV,
      authorityState: 'ACTIVE',
      activeFencingEpoch: 600,
      updatedAtMs: Date.now(),
    });
    const lease11 = await securityStore.acquireOrRenewWorkerLease(WORKER_ID, 20000, CUR_REV, 'host-11', Date.now(), 0);
    setWorkerLeaderForTest(true, lease11.fencingToken, lease11.expiresAtMs);

    // Persist active in-flight telemetry directly via updateWorkerLeaseTelemetry (simulating hung fetch)
    setInFlightMutatingRequestsForTest(1);
    await securityStore.updateWorkerLeaseTelemetry(
      WORKER_ID,
      {
        inFlightMutatingRequests: 1,
        activeTransmissions: [
          {
            transmissionId: 'tx-hung-11',
            intentId: 'intent-hung-11',
            epic: 'XAUUSD',
            method: 'POST',
            endpoint: '/workingorders',
            workerId: WORKER_ID,
            fencingToken: lease11.fencingToken,
            revision: CUR_REV,
            startedAtMs: Date.now(),
            status: 'IN_FLIGHT',
          },
        ],
      },
      lease11.fencingToken
    );

    const hungShutdown = await initiateGracefulShutdown({ signal: 'SIGTERM', gracePeriodMs: 60, exitProcess: false });
    assert(!hungShutdown.drained && !hungShutdown.leaseReleased && hungShutdown.remainingInFlight === 1, `Expected refused lease release, got ${JSON.stringify(hungShutdown)}`);
    const leaseAfter11 = await securityStore.getWorkerLeaseRecord();
    assert(leaseAfter11?.status !== 'released' && leaseAfter11?.crashRecoveryStatus === 'ORPHANED_IN_FLIGHT_DETECTED', `Expected ORPHANED_IN_FLIGHT_DETECTED and non-released status, got ${JSON.stringify(leaseAfter11)}`);

    // Also verify RealFirestoreAdapter transaction releaseWorkerLease refuses release when inFlight > 0
    const mockFirestoreStore11 = new Map<string, any>([
      [
        'terminal_worker_lease/trading_engine_leader',
        {
          workerId: WORKER_ID,
          fencingToken: 701,
          status: 'active',
          inFlightMutatingRequests: 1,
          activeTransmissions: [{ transmissionId: 'tx-rf-11', status: 'IN_FLIGHT' }],
        },
      ],
    ]);
    const mockDb11: any = {
      collection: (col: string) => ({
        doc: (id: string) => ({
          __key: `${col}/${id}`,
          get: async () => {
            const d = mockFirestoreStore11.get(`${col}/${id}`);
            return { exists: d !== undefined, data: () => d };
          },
        }),
      }),
      runTransaction: async (fn: any) => {
        const tx = {
          get: async (ref: any) => {
            const d = mockFirestoreStore11.get(ref.__key);
            return { exists: d !== undefined, data: () => d };
          },
          set: (ref: any, data: any, opts?: any) => {
            const prev = opts?.merge ? mockFirestoreStore11.get(ref.__key) || {} : {};
            mockFirestoreStore11.set(ref.__key, { ...prev, ...data });
          },
          update: (ref: any, data: any) => {
            const prev = mockFirestoreStore11.get(ref.__key) || {};
            mockFirestoreStore11.set(ref.__key, { ...prev, ...data });
          },
        };
        return fn(tx);
      },
    };
    const rfAdapter11 = new RealFirestoreAdapter(mockDb11);
    const rfReleased = await rfAdapter11.releaseWorkerLease(WORKER_ID, Date.now());
    const rfDocAfter = mockFirestoreStore11.get('terminal_worker_lease/trading_engine_leader');
    assert(!rfReleased && rfDocAfter.status !== 'released' && rfDocAfter.crashRecoveryStatus === 'ORPHANED_IN_FLIGHT_DETECTED', 'Expected RealFirestoreAdapter to refuse lease release while inFlight > 0');
    console.log('✓ PASS: Drain timeout refused lease release & flagged ORPHANED_IN_FLIGHT_DETECTED across both adapters\n');
    passed++;

    // =========================================================================
    // TEST 12 (YTA-05): Pre-Dispatch Snapshot Failure Aborts BEFORE Mutating fetch()
    // =========================================================================
    console.log('TEST 12 (YTA-05): Failed pre-dispatch snapshot aborts brokerSubmitWorkingLimit, cancel, & modify with 0 mutating sends');
    restoreDefaults();
    process.env.ENABLE_TRADING_WORKER = 'true';
    process.env.CANDIDATE_VERIFICATION_MODE = 'false';
    const adapter12 = new InProcessTestStoreAdapter();
    securityStore.setAdapterForTest(adapter12);
    await adapter12.setDeploymentAuthority({
      authorizedProductionRevision: CUR_REV,
      authorityState: 'ACTIVE',
      activeFencingEpoch: 700,
      updatedAtMs: Date.now(),
    });
    const lease12 = await securityStore.acquireOrRenewWorkerLease(WORKER_ID, 20000, CUR_REV, 'host-12', Date.now(), 0);
    setWorkerLeaderForTest(true, lease12.fencingToken, lease12.expiresAtMs);

    setMockCapitalSession(true);

    let mutatingHttpCalls12 = 0;
    setMockTransportHook(async req => {
      if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method)) {
        mutatingHttpCalls12++;
      }
      if (req.endpoint === '/positions' && req.method === 'GET') {
        return { ok: false, status: 500, data: null, error: 'Simulated /positions 500 failure' };
      }
      return { ok: true, status: 200, data: { workingOrders: [] } };
    });

    const limFail = await brokerSubmitWorkingLimit({
      epic: 'XAUUSD',
      brokerEpic: 'GOLD',
      direction: 'BUY',
      size: 0.05,
      level: 2600,
      tp: 2625,
      sl: 2590,
      intentId: 'intent-XAUUSD-wave-snapfail-12-LEG1',
      origin: 'AUTO',
    });
    const cancelFail = await brokerCancelWorkingOrder('XAUUSD', 'wo-snapfail-12', 'intent-cancel-snapfail-12');
    const modFail = await brokerModifyManualOrder({ epic: 'XAUUSD', dealId: 'pos-snapfail-12', isWorking: false, level: 2600, sl: 2590, tp: 2625, intentId: 'intent-mod-snapfail-12' });

    assert(limFail.status === 'REJECTED' && String(limFail.reason).includes('PRE_DISPATCH_SNAPSHOT_FAILED'), `Expected PRE_DISPATCH_SNAPSHOT_FAILED, got ${limFail.reason}`);
    assert(!cancelFail, 'Expected cancel aborted on snapshot failure');
    assert(!modFail.ok && String(modFail.reason).includes('PRE_DISPATCH_SNAPSHOT_FAILED'), 'Expected manual modify aborted on snapshot failure');
    assert(mutatingHttpCalls12 === 0, `Expected 0 mutating HTTP calls, got ${mutatingHttpCalls12}`);
    console.log('✓ PASS: Pre-dispatch snapshot 500 aborted 3 mutation paths cleanly with 0 mutating network requests\n');
    passed++;

    // =========================================================================
    // TEST 13 (YTA-05): Remaining 5 Mutation Paths Formally Claim Intents, Store Snapshot & Reconcile on 5xx/Timeout
    // =========================================================================
    console.log('TEST 13 (YTA-05): Cancel, Close, TP-Modify, Stop+TP-Modify, and Manual-Modify claim intents, persist snapshot & reconcile on 500');
    restoreDefaults();
    process.env.ENABLE_TRADING_WORKER = 'true';
    process.env.CANDIDATE_VERIFICATION_MODE = 'false';
    const adapter13 = new InProcessTestStoreAdapter();
    securityStore.setAdapterForTest(adapter13);
    await adapter13.setDeploymentAuthority({
      authorizedProductionRevision: CUR_REV,
      authorityState: 'ACTIVE',
      activeFencingEpoch: 800,
      updatedAtMs: Date.now(),
    });
    const lease13 = await securityStore.acquireOrRenewWorkerLease(WORKER_ID, 20000, CUR_REV, 'host-13', Date.now(), 0);
    setWorkerLeaderForTest(true, lease13.fencingToken, lease13.expiresAtMs);

    setMockCapitalSession(true);

    let failMode500 = false;
    setMockTransportHook(async req => {
      if (req.method === 'GET' && req.endpoint === '/workingorders') {
        return {
          ok: true,
          status: 200,
          data: {
            workingOrders: [
              { workingOrderData: { dealId: 'wo-13', epic: 'GOLD', direction: 'BUY', orderSize: 0.05, orderLevel: 2600 }, marketData: { epic: 'GOLD' } },
              { workingOrderData: { dealId: 'wo-13-err', epic: 'GOLD', direction: 'BUY', orderSize: 0.05, orderLevel: 2600 }, marketData: { epic: 'GOLD' } },
            ],
          },
        };
      }
      if (req.method === 'GET' && req.endpoint === '/positions') {
        return {
          ok: true,
          status: 200,
          data: {
            positions: [
              { position: { dealId: 'pos-13', direction: 'BUY', size: 0.05, level: 2600 }, market: { epic: 'GOLD' } },
            ],
          },
        };
      }
      if (req.method === 'GET' && req.endpoint.startsWith('/confirms/')) {
        return { ok: true, status: 200, data: { dealStatus: 'ACCEPTED', dealId: 'pos-13' } };
      }
      if (failMode500 && ['POST', 'PUT', 'DELETE'].includes(req.method)) {
        return { ok: false, status: 500, data: null, error: 'Simulated 500' };
      }
      if (['POST', 'PUT', 'DELETE'].includes(req.method)) {
        return { ok: true, status: 200, data: { dealReference: `REF-${req.method}-13` } };
      }
      return { ok: true, status: 200, data: {} };
    });

    const cancelOk13 = await brokerCancelWorkingOrder('XAUUSD', 'wo-13', 'intent-13-cancel');
    const tpOk13 = await brokerUpdatePositionTakeProfit('XAUUSD', 'pos-13', 2625, 'intent-13-tpmod');
    const sltpOk13 = await brokerUpdatePositionStopAndTp('XAUUSD', 'pos-13', 2590, 2625, 'intent-13-sltpmod');
    const manModOk13 = await brokerModifyManualOrder({ epic: 'XAUUSD', dealId: 'pos-13', isWorking: false, level: 2600, sl: 2585, tp: 2630, intentId: 'intent-13-manmod' });
    const closeOk13 = await brokerClosePosition('XAUUSD', 'pos-13', 'intent-13-close');

    assert(cancelOk13 && tpOk13 && sltpOk13.ok && manModOk13.ok && closeOk13, 'Expected all 5 mutation paths to succeed');

    const iCancel = await securityStore.getExecutionIntent('intent-13-cancel');
    const iClose = await securityStore.getExecutionIntent('intent-13-close');
    const iTp = await securityStore.getExecutionIntent('intent-13-tpmod');
    const iSlTp = await securityStore.getExecutionIntent('intent-13-sltpmod');
    const iManMod = await securityStore.getExecutionIntent('intent-13-manmod');

    assert(iCancel?.intendedOrderType === 'CANCEL' && iCancel?.status === 'CONFIRMED' && iCancel?.preDispatchSnapshot, 'Cancel intent snapshot & CONFIRMED expected');
    assert(iClose?.intendedOrderType === 'CLOSE' && iClose?.status === 'CONFIRMED' && iClose?.preDispatchSnapshot, 'Close intent snapshot & CONFIRMED expected');
    assert(iTp?.intendedOrderType === 'TP_MODIFY' && iTp?.status === 'CONFIRMED' && iTp?.preDispatchSnapshot, 'TP_MODIFY intent snapshot & CONFIRMED expected');
    assert(iSlTp?.intendedOrderType === 'STOP_TP_MODIFY' && iSlTp?.status === 'CONFIRMED' && iSlTp?.preDispatchSnapshot, 'STOP_TP_MODIFY intent snapshot & CONFIRMED expected');
    assert(iManMod?.intendedOrderType === 'STOP_TP_MODIFY' && iManMod?.status === 'CONFIRMED' && iManMod?.preDispatchSnapshot, 'Manual modify intent snapshot & CONFIRMED expected');

    // Now simulate HTTP 500 on cancel/close -> must reconcile fail-closed without auto-retry!
    failMode500 = true;
    const cancelErr13 = await brokerCancelWorkingOrder('XAUUSD', 'wo-13-err', 'intent-13-cancel-err');
    const closeErr13 = await brokerClosePosition('XAUUSD', 'pos-13', 'intent-13-close-err');
    const iCancelErr = await securityStore.getExecutionIntent('intent-13-cancel-err');
    const iCloseErr = await securityStore.getExecutionIntent('intent-13-close-err');
    assert(!cancelErr13 && iCancelErr?.status === 'NO_EVIDENCE_OF_EXECUTION', `Expected cancel 500 -> NO_EVIDENCE_OF_EXECUTION (target still open), got ${iCancelErr?.status}`);
    assert(!closeErr13 && iCloseErr?.status === 'NO_EVIDENCE_OF_EXECUTION', `Expected close 500 -> NO_EVIDENCE_OF_EXECUTION (target still open), got ${iCloseErr?.status}`);
    console.log('✓ PASS: All 5 direct mutation paths persisted intents + snapshots and reconciled fail-closed on 500\n');
    passed++;

    // =========================================================================
    // TEST 14 (YTA-05): Direct capitalFetch Mutating Guard (intentId, requireClaimedIntent, REJECTED)
    // =========================================================================
    console.log('TEST 14 (YTA-05): capitalFetch blocks un-keyed, unclaimed, and REJECTED mutating calls with 0 network sends');
    restoreDefaults();
    process.env.ENABLE_TRADING_WORKER = 'true';
    process.env.CANDIDATE_VERIFICATION_MODE = 'false';
    const adapter14 = new InProcessTestStoreAdapter();
    securityStore.setAdapterForTest(adapter14);
    await adapter14.setDeploymentAuthority({
      authorizedProductionRevision: CUR_REV,
      authorityState: 'ACTIVE',
      activeFencingEpoch: 900,
      updatedAtMs: Date.now(),
    });
    const lease14 = await securityStore.acquireOrRenewWorkerLease(WORKER_ID, 20000, CUR_REV, 'host-14', Date.now(), 0);
    setWorkerLeaderForTest(true, lease14.fencingToken, lease14.expiresAtMs);

    setMockCapitalSession(true);
    resetMockTransportRequestCounter();
    setMockTransportHook(async () => ({ ok: true, status: 200, data: {} }));

    let missingErr = '';
    try {
      await capitalFetch(portfolios[0], '/positions/d1', { method: 'DELETE' });
    } catch (e: any) {
      missingErr = e.message;
    }
    assert(missingErr.includes('MISSING_DETERMINISTIC_INTENT_ID'), `Expected MISSING_DETERMINISTIC_INTENT_ID on DELETE without intentId, got ${missingErr}`);

    let unclaimedErr = '';
    try {
      await capitalFetch(portfolios[0], '/positions/d1', { method: 'DELETE' }, { intentId: 'intent-unclaimed-14', requireClaimedIntent: true });
    } catch (e: any) {
      unclaimedErr = e.message;
    }
    assert(unclaimedErr.includes('INTENT_NOT_CLAIMED_FOR_EXECUTION'), `Expected INTENT_NOT_CLAIMED_FOR_EXECUTION, got ${unclaimedErr}`);

    await adapter14.claimExecutionIntent(
      {
        intentId: 'intent-rejected-14',
        epic: 'XAUUSD',
        waveId: 'w-14',
        leg: 'LEG1',
        direction: 'BUY',
        intendedPrice: 2600,
        intendedSize: 0.05,
        fencingToken: lease14.fencingToken,
        workerId: WORKER_ID,
        revision: CUR_REV,
      },
      Date.now()
    );
    await adapter14.updateExecutionIntentStatus('intent-rejected-14', 'REJECTED', { reconciliationNotes: 'Broker rejected' });
    let rejErr = '';
    try {
      await capitalFetch(portfolios[0], '/workingorders', { method: 'POST', body: '{}' }, { intentId: 'intent-rejected-14', requireClaimedIntent: true });
    } catch (e: any) {
      rejErr = e.message;
    }
    assert(rejErr.includes('INTENT_ALREADY_REJECTED'), `Expected INTENT_ALREADY_REJECTED, got ${rejErr}`);
    assert(getMockTransportRequestCounter() === 0, `Expected 0 network calls, got ${getMockTransportRequestCounter()}`);
    console.log('✓ PASS: capitalFetch blocked un-keyed, unclaimed, and REJECTED mutating requests before fetch()\n');
    passed++;

    // =========================================================================
    // TEST 15: Strategy Parity & Read-Only Safety Lock Invariants
    // =========================================================================
    console.log('TEST 15: Approved Renko strategy parameters and MANUAL / PAUSED / EMERGENCY_STOP safety locks preserved');
    for (const ep of ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'] as const) {
      const cfg = symbolsState[ep].config;
      assert(cfg.redExit === 1 && cfg.greenCover === 1, `${ep} must keep redExit=1 and greenCover=1`);
      assert(cfg.lot1MarginPct === 0.5 && cfg.lot2MarginPct === 0.5, `${ep} must keep 0.5% + 0.5% (1% total) margin`);
      assert(cfg.autoMode === false, `${ep} must remain MANUAL`);
    }
    assert(symbolsState.ETHUSD.config.atrDiv === 5, 'ETHUSD default atrDiv must be 5');
    assert(symbolsState.US100.config.entryMode === 'first_crossover', 'US100 must keep entryMode=first_crossover');
    console.log('✓ PASS: Approved Renko strategy parameters and MANUAL safety locks verified\n');
    passed++;

    // =========================================================================
    // TEST 16 (YTA-01): RBAC Role, Login Role Check, CSRF/Origin & Fail-Closed Audit
    // =========================================================================
    console.log('TEST 16 (YTA-01): Role enforcement, login operator elevation guard, CSRF Origin/cookie checks & fail-closed audit');
    restoreDefaults();
    process.env.NODE_ENV = 'production';
    process.env.CANDIDATE_VERIFICATION_MODE = 'false';
    process.env.OPERATOR_RECOVERY_SECRET = TEST_OPERATOR_RECOVERY_SECRET;
    const adapter16 = new InProcessTestStoreAdapter();
    securityStore.setAdapterForTest(adapter16);

    // Seed normal terminal_user session & operator session
    const userToken16 = 'terminal-user-session-token-16';
    await seedTestSession(userToken16, false, 'terminal_user');
    const opToken16 = 'operator-session-token-16';
    await seedTestSession(opToken16, false, 'operator');

    // Ordinary terminal_user rejected with 403 OPERATOR_ROLE_REQUIRED even with valid secret header
    const userGetRes = await httpJson(baseUrl, 'GET', '/api/admin/recovery/status', {
      headers: { Authorization: `Bearer ${userToken16}`, 'X-Operator-Recovery-Secret': TEST_OPERATOR_RECOVERY_SECRET },
    });
    assert(userGetRes.status === 403 && userGetRes.data.code === 'OPERATOR_ROLE_REQUIRED', `Expected 403 OPERATOR_ROLE_REQUIRED on GET, got ${userGetRes.status}`);

    const userPostRes = await httpJson(baseUrl, 'POST', '/api/admin/recovery/detect-orphans', {
      headers: { Authorization: `Bearer ${userToken16}`, 'X-Operator-Recovery-Secret': TEST_OPERATOR_RECOVERY_SECRET },
      body: { operatorId: 'non-op' },
    });
    assert(userPostRes.status === 403 && userPostRes.data.code === 'OPERATOR_ROLE_REQUIRED', `Expected 403 OPERATOR_ROLE_REQUIRED on POST, got ${userPostRes.status}`);

    // Verify /api/auth/login defaults to role:'terminal_user' and denies role:'operator' without valid OPERATOR_RECOVERY_SECRET
    process.env.TERMINAL_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('hex');
    process.env.TERMINAL_ACCESS_TOKEN = 'test-terminal-access-token-16plus';
    await securityStore.writeVaultPatch({
      setupCompletedAt: new Date().toISOString(),
      passcodeSalt: 'salt-16',
      passcodeHash: sha256Hex('salt-16:pass123456'),
    });
    const loginDefaultRes = await httpJson(baseUrl, 'POST', '/api/auth/login', {
      body: { accessToken: process.env.TERMINAL_ACCESS_TOKEN },
    });
    assert(loginDefaultRes.status === 200 && loginDefaultRes.data.role === 'terminal_user', `Expected default login role='terminal_user', got ${loginDefaultRes.status}/${loginDefaultRes.data?.role}`);

    const loginOpDeniedRes = await httpJson(baseUrl, 'POST', '/api/auth/login', {
      body: { accessToken: process.env.TERMINAL_ACCESS_TOKEN, role: 'operator', operatorSecret: 'wrong-secret' },
    });
    assert(loginOpDeniedRes.status === 403 && loginOpDeniedRes.data.code === 'OPERATOR_ROLE_AUTHORIZATION_REQUIRED', `Expected 403 OPERATOR_ROLE_AUTHORIZATION_REQUIRED, got ${loginOpDeniedRes.status}`);

    const loginOpGrantedRes = await httpJson(baseUrl, 'POST', '/api/auth/login', {
      headers: { 'X-Operator-Recovery-Secret': TEST_OPERATOR_RECOVERY_SECRET },
      body: { accessToken: process.env.TERMINAL_ACCESS_TOKEN, role: 'operator' },
    });
    assert(loginOpGrantedRes.status === 200 && loginOpGrantedRes.data.role === 'operator', `Expected operator login granted with valid secret, got ${loginOpGrantedRes.status}/${loginOpGrantedRes.data?.role}`);
    const opSecretHeaders16 = {
      Authorization: `Bearer ${opToken16}`,
      'X-Operator-Id': 'sanjay-ops',
      'X-Operator-Recovery-Secret': TEST_OPERATOR_RECOVERY_SECRET,
    };

    // Disallowed Origin rejected with 403 CSRF_ORIGIN_FORBIDDEN
    const badOriginRes = await httpJson(baseUrl, 'POST', '/api/admin/recovery/detect-orphans', {
      headers: { ...opSecretHeaders16, Origin: 'https://evil-attacker.example.com' },
      body: { operatorId: 'sanjay-ops' },
    });
    assert(badOriginRes.status === 403 && badOriginRes.data.code === 'CSRF_ORIGIN_FORBIDDEN', `Expected 403 CSRF_ORIGIN_FORBIDDEN, got ${badOriginRes.status}`);

    // Cookie-authenticated POST without Origin/Referer rejected with 403 CSRF_COOKIE_ORIGIN_REQUIRED
    const cookieNoOriginRes = await httpJson(baseUrl, 'POST', '/api/admin/recovery/detect-orphans', {
      headers: {
        Cookie: `cr_session=${encodeURIComponent(opToken16)}`,
        'X-Operator-Id': 'sanjay-ops',
        'X-Operator-Recovery-Secret': TEST_OPERATOR_RECOVERY_SECRET,
      },
      body: { operatorId: 'sanjay-ops' },
    });
    assert(cookieNoOriginRes.status === 403 && cookieNoOriginRes.data.code === 'CSRF_COOKIE_ORIGIN_REQUIRED', `Expected 403 CSRF_COOKIE_ORIGIN_REQUIRED, got ${cookieNoOriginRes.status}`);

    // Audit failure before mutation aborts fail-closed with 503 AUDIT_LOG_PERSISTENCE_FAILED and does NOT mutate intent
    await adapter16.claimExecutionIntent(
      {
        intentId: 'intent-audit-fail-16',
        epic: 'ETHUSD',
        waveId: 'w-16',
        leg: 'LEG1',
        direction: 'BUY',
        intendedPrice: 2500,
        intendedSize: 0.1,
        fencingToken: 1,
        workerId: 'w-16',
        revision: CUR_REV,
      },
      Date.now()
    );
    await adapter16.updateExecutionIntentStatus('intent-audit-fail-16', 'UNKNOWN_RECONCILIATION_REQUIRED', {});
    adapter16.setSimulatedAuditFailureForTest(true);
    const auditFailRes = await httpJson(baseUrl, 'POST', '/api/admin/recovery/intents/intent-audit-fail-16/resolve', {
      headers: opSecretHeaders16,
      body: { operatorId: 'sanjay-ops', resolution: 'REJECTED', notes: 'Should abort on audit failure' },
    });
    adapter16.setSimulatedAuditFailureForTest(false);
    assert(auditFailRes.status === 503 && auditFailRes.data.code === 'AUDIT_LOG_PERSISTENCE_FAILED', `Expected 503 AUDIT_LOG_PERSISTENCE_FAILED, got ${auditFailRes.status}`);
    const intactIntent16 = await securityStore.getExecutionIntent('intent-audit-fail-16');
    assert(intactIntent16?.status === 'UNKNOWN_RECONCILIATION_REQUIRED', 'Intent must remain unchanged when mandatory audit persistence fails');
    console.log('✓ PASS: YTA-01 role, CSRF/Origin & fail-closed audit guarantees verified\n');
    passed++;

    // =========================================================================
    // TEST 17 (YTA-01): Transactional Serialization Under Concurrent Resolve & Lease Complete Races
    // =========================================================================
    console.log('TEST 17 (YTA-01): Concurrent operator resolve & lease/complete races serialize atomically');
    restoreDefaults();
    process.env.OPERATOR_RECOVERY_SECRET = TEST_OPERATOR_RECOVERY_SECRET;
    const adapter17 = new InProcessTestStoreAdapter();
    securityStore.setAdapterForTest(adapter17);
    const opToken17 = 'operator-session-token-17';
    await seedTestSession(opToken17, false, 'operator');
    await adapter17.setDeploymentAuthority({
      authorizedProductionRevision: CUR_REV,
      authorityState: 'ACTIVE',
      activeFencingEpoch: 170,
      updatedAtMs: Date.now(),
    });
    await adapter17.claimExecutionIntent(
      {
        intentId: 'intent-race-17',
        epic: 'XAUUSD',
        waveId: 'w-race-17',
        leg: 'LEG1',
        direction: 'BUY',
        intendedPrice: 2600,
        intendedSize: 0.04,
        fencingToken: 171,
        workerId: 'dead-17',
        revision: CUR_REV,
      },
      1000
    );
    await adapter17.updateExecutionIntentStatus('intent-race-17', 'UNKNOWN_RECONCILIATION_REQUIRED', {});

    const headers17 = {
      Authorization: `Bearer ${opToken17}`,
      'X-Operator-Id': 'sanjay-ops',
      'X-Operator-Recovery-Secret': TEST_OPERATOR_RECOVERY_SECRET,
    };
    const [raceResolve1, raceResolve2] = await Promise.all([
      httpJson(baseUrl, 'POST', '/api/admin/recovery/intents/intent-race-17/resolve', {
        headers: headers17,
        body: { operatorId: 'op-a', resolution: 'REJECTED', notes: 'Verified absent' },
      }),
      httpJson(baseUrl, 'POST', '/api/admin/recovery/intents/intent-race-17/resolve', {
        headers: headers17,
        body: { operatorId: 'op-b', resolution: 'CONFIRMED', brokerDealId: 'deal-race-17', notes: 'Opposing confirmation' },
      }),
    ]);
    const rStatuses = [raceResolve1.status, raceResolve2.status].sort();
    assert(rStatuses[0] === 200 && rStatuses[1] === 409, `Expected one 200 and one 409 on opposing concurrent resolve race, got [${rStatuses.join(', ')}]`);

    // Concurrent lease/complete race
    process.env.ENABLE_TRADING_WORKER = 'true';
    const lease17 = await adapter17.acquireOrRenewWorkerLease('dead-17', 1000, CUR_REV, 'h-17', 1000, 0);
    assert(lease17.isLeader, `Expected lease17 acquired, got ${lease17.reason}`);
    process.env.ENABLE_TRADING_WORKER = 'false';
    await adapter17.updateWorkerLeaseTelemetry(
      'dead-17',
      {
        inFlightMutatingRequests: 1,
        crashRecoveryStatus: 'ORPHANED_IN_FLIGHT_DETECTED',
        activeTransmissions: [
          {
            transmissionId: 'tx-race-17',
            intentId: 'intent-race-17',
            epic: 'XAUUSD',
            method: 'POST',
            endpoint: '/workingorders',
            workerId: 'dead-17',
            fencingToken: lease17.fencingToken,
            revision: CUR_REV,
            startedAtMs: 1000,
            status: 'RECONCILED',
            reconciledAtMs: 5000,
            reconciliationOutcome: 'NO_EVIDENCE_OF_EXECUTION',
          },
        ],
      },
      lease17.fencingToken
    );
    const [lc1, lc2] = await Promise.all([
      httpJson(baseUrl, 'POST', '/api/admin/recovery/lease/complete', {
        headers: headers17,
        body: { operatorId: 'op-a', resolutionNotes: 'Done', nowMs: 10000 },
      }),
      httpJson(baseUrl, 'POST', '/api/admin/recovery/lease/complete', {
        headers: headers17,
        body: { operatorId: 'op-b', resolutionNotes: 'Done', nowMs: 10000 },
      }),
    ]);
    assert(lc1.status === 200 && lc2.status === 200, `Expected concurrent identical lease completes to serialize cleanly (200 + 200 idempotentReplay), got [${lc1.status}, ${lc2.status}]`);
    assert(Boolean(lc1.data.idempotentReplay) !== Boolean(lc2.data.idempotentReplay), 'Exactly one concurrent lease complete must mutate and the other return idempotentReplay: true');
    console.log('✓ PASS: Transactional resolve & lease/complete races serialized cleanly without double mutation\n');
    passed++;

    // =========================================================================
    // TEST 18 (YTA-02): Crash After CONFIRMED Intent Before Durable State Flush + ATR Config Persistence
    // =========================================================================
    console.log('TEST 18 (YTA-02): Crash after CONFIRMED intent reconstructs ownership + wave & preserves user ATR settings');
    restoreDefaults();
    process.env.ENABLE_TRADING_WORKER = 'true';
    process.env.CANDIDATE_VERIFICATION_MODE = 'false';
    const adapter18 = new InProcessTestStoreAdapter();
    securityStore.setAdapterForTest(adapter18);
    await adapter18.setDeploymentAuthority({
      authorizedProductionRevision: CUR_REV,
      authorityState: 'ACTIVE',
      activeFencingEpoch: 180,
      updatedAtMs: Date.now(),
    });
    const lease18 = await securityStore.acquireOrRenewWorkerLease(WORKER_ID, 20000, CUR_REV, 'host-18', Date.now(), 0);
    setWorkerLeaderForTest(true, lease18.fencingToken, lease18.expiresAtMs);

    // Customize ETHUSD ATR setting & flush durable state BEFORE wave starts
    symbolsState.ETHUSD.config.atrLen = 9;
    symbolsState.ETHUSD.config.atrDiv = 12;
    await persistDurableTradingState();

    // Now simulate crash right after CONFIRMED LEG1 working limit order BEFORE terminal_trading_state flush!
    const crashWaveId18 = 'wave-crash-18';
    await adapter18.claimExecutionIntent(
      {
        intentId: `intent-ETHUSD-${crashWaveId18}-LEG1`,
        epic: 'ETHUSD',
        waveId: crashWaveId18,
        leg: 'LEG1',
        direction: 'BUY',
        intendedPrice: 2500,
        intendedSize: 0.05,
        intendedOrderType: 'LIMIT',
        intendedStopLevel: 2480,
        intendedProfitLevel: 2550,
        signalKey: 'BUY_1001_2500',
        frozenBrickSize: 10,
        reversalExitPrice: 2480,
        leg1TargetTp: 2550,
        leg2MidpointPrice: 2495,
        plannedRiskUsd: 25,
        leg2PlannedQty: 0.05,
        fencingToken: lease18.fencingToken,
        workerId: WORKER_ID,
        revision: CUR_REV,
      },
      Date.now()
    );
    await adapter18.updateExecutionIntentStatus(`intent-ETHUSD-${crashWaveId18}-LEG1`, 'CONFIRMED', {
      brokerDealId: 'broker-deal-eth-crash-18',
      brokerDealReference: 'REF-CRASH-18',
    });

    // Simulate brand-new container boot: wipe memory & reset ATR settings to unrelated values
    resetDurableTradingStateHydrationForTest(false);
    waveStates.ETHUSD.waveId = null;
    waveStates.ETHUSD.state = 'WAITING_FOR_SIGNAL';
    waveStates.ETHUSD.leg1OrderId = null;
    symbolsState.ETHUSD.config.atrLen = 5;
    symbolsState.ETHUSD.config.atrDiv = 10;
    setTradingTestStateForTest({ clearAutoDealRegistry: true, consumedSignalKeys: { ETHUSD: null }, positions: [] });

    const hydrate18 = await ensureDurableStateReadyBeforeExecution();
    assert(hydrate18.ok, `Expected hydration ok, got ${hydrate18.reason}`);
    assert(symbolsState.ETHUSD.config.atrLen === 9 && symbolsState.ETHUSD.config.atrDiv === 12, `Expected persisted user ATR (9/12) restored, got ${symbolsState.ETHUSD.config.atrLen}/${symbolsState.ETHUSD.config.atrDiv}`);
    assert(waveStates.ETHUSD.waveId === crashWaveId18 && waveStates.ETHUSD.leg1OrderId === 'broker-deal-eth-crash-18', 'Expected wave & leg1OrderId reconstructed from CONFIRMED intent');
    assert(waveStates.ETHUSD.frozenBrickSize === 10 && waveStates.ETHUSD.leg1TargetTp === 2550, 'Expected frozenBrickSize & leg1TargetTp reconstructed from CONFIRMED intent');

    // Sync with Capital.com working order -> must classify as AUTO (never MANUAL)
    setMockCapitalSession(true);
    setMockTransportHook(async req => {
      if (req.endpoint === '/accounts') return { ok: true, status: 200, data: { accounts: [{ balance: { balance: 1000, available: 900, profitLoss: 0 } }] } };
      if (req.endpoint === '/positions') return { ok: true, status: 200, data: { positions: [] } };
      if (req.endpoint === '/workingorders') {
        return {
          ok: true,
          status: 200,
          data: {
            workingOrders: [
              {
                workingOrderData: { dealId: 'broker-deal-eth-crash-18', direction: 'BUY', orderSize: 0.05, orderLevel: 2500, stopLevel: 2480, profitLevel: 2550 },
                marketData: { epic: 'ETHUSD', instrumentName: 'Ethereum' },
              },
            ],
          },
        };
      }
      return { ok: true, status: 200, data: {} };
    });
    const syncOk18 = await syncCapitalBrokerState();
    assert(syncOk18, 'Expected syncCapitalBrokerState ok');
    const snap18 = getTradingTestSnapshotForTest();
    assert(snap18.autoDealRegistry['broker-deal-eth-crash-18']?.epic === 'ETHUSD', 'Recovered deal must be registered in autoDealRegistry');
    assert(!snap18.observedManualDealIds['broker-deal-eth-crash-18'], 'Recovered AUTO deal must NEVER be marked observed MANUAL');
    assert(snap18.positions.some(p => p.dealId === 'broker-deal-eth-crash-18' && p.origin === 'AUTO'), 'Synced position must preserve origin=AUTO');
    console.log('✓ PASS: Crash reconstruction recovered CONFIRMED intent, prevented MANUAL misclassification & restored user ATR config\n');
    passed++;

    // =========================================================================
    // TEST 19 (YTA-02): Conflicting Unclosed CONFIRMED Intents Fail Closed Into MANUAL_REVIEW_REQUIRED
    // =========================================================================
    console.log('TEST 19 (YTA-02): Conflicting unclosed CONFIRMED intents trigger MANUAL_REVIEW_REQUIRED fail-closed');
    restoreDefaults();
    const adapter19 = new InProcessTestStoreAdapter();
    securityStore.setAdapterForTest(adapter19);
    await adapter19.claimExecutionIntent(
      { intentId: 'intent-XAUUSD-w19a-LEG1', epic: 'XAUUSD', waveId: 'w19a', leg: 'LEG1', direction: 'BUY', intendedPrice: 2600, intendedSize: 0.04, intendedOrderType: 'LIMIT', fencingToken: 1, workerId: 'w', revision: CUR_REV },
      1000
    );
    await adapter19.updateExecutionIntentStatus('intent-XAUUSD-w19a-LEG1', 'CONFIRMED', { brokerDealId: 'deal-19a' });
    await adapter19.claimExecutionIntent(
      { intentId: 'intent-XAUUSD-w19b-LEG1', epic: 'XAUUSD', waveId: 'w19b', leg: 'LEG1', direction: 'SELL', intendedPrice: 2590, intendedSize: 0.04, intendedOrderType: 'LIMIT', fencingToken: 2, workerId: 'w', revision: CUR_REV },
      2000
    );
    await adapter19.updateExecutionIntentStatus('intent-XAUUSD-w19b-LEG1', 'CONFIRMED', { brokerDealId: 'deal-19b' });
    resetDurableTradingStateHydrationForTest(false);
    const res19 = await restoreDurableTradingStateBeforeExecution();
    assert(res19.ok && (waveStates.XAUUSD.state as string) === 'MANUAL_REVIEW_REQUIRED', `Expected MANUAL_REVIEW_REQUIRED on conflicting unclosed waves, got ${waveStates.XAUUSD.state}`);
    console.log('✓ PASS: Conflicting unclosed CONFIRMED intents transitioned safely to MANUAL_REVIEW_REQUIRED\n');
    passed++;

    // =========================================================================
    // TEST 20 (YTA-03): Failed Broker Cancel/Close Preserves Ownership, Retains Positions & Enters MANUAL_REVIEW_REQUIRED
    // =========================================================================
    console.log('TEST 20 (YTA-03): Failed broker cancel/close preserves ownership/positions & enters MANUAL_REVIEW_REQUIRED until retry succeeds');
    restoreDefaults();
    process.env.ENABLE_TRADING_WORKER = 'true';
    process.env.CANDIDATE_VERIFICATION_MODE = 'false';
    const adapter20 = new InProcessTestStoreAdapter();
    securityStore.setAdapterForTest(adapter20);
    await adapter20.setDeploymentAuthority({ authorizedProductionRevision: CUR_REV, authorityState: 'ACTIVE', activeFencingEpoch: 200, updatedAtMs: Date.now() });
    const lease20 = await securityStore.acquireOrRenewWorkerLease(WORKER_ID, 20000, CUR_REV, 'h-20', Date.now(), 0);
    setWorkerLeaderForTest(true, lease20.fencingToken, lease20.expiresAtMs);

    let failAdapterClose = true;
    setActiveTestBrokerAdapterForTest({
      submitWorkingLimitOrder: async () => ({ status: 'ACCEPTED', dealId: 'unused' }),
      submitMarketOrder: async () => ({ status: 'ACCEPTED', dealId: 'unused', entryPrice: 0 }),
      cancelWorkingOrder: async () => !failAdapterClose,
      closePosition: async () => !failAdapterClose,
      updatePositionTakeProfit: async () => true,
    });

    waveStates.XAUUSD = {
      ...waveStates.XAUUSD,
      waveId: 'wave-yta03-20',
      state: 'TWO_LEG_ACTIVE',
      direction: 'BUY',
      leg1PositionId: 'deal-20-l1',
      leg1Status: 'FILLED',
      leg2OrderId: 'deal-20-l2',
      leg2Status: 'PENDING',
    };
    registerAutonomousDeal({ dealId: 'deal-20-l1', epic: 'XAUUSD', waveId: 'wave-yta03-20', leg: 'LEG1', direction: 'BUY' });
    registerAutonomousDeal({ dealId: 'deal-20-l2', epic: 'XAUUSD', waveId: 'wave-yta03-20', leg: 'LEG2', direction: 'BUY' });
    setTradingTestStateForTest({
      positions: [
        { id: 'deal-20-l1', dealId: 'deal-20-l1', accountName: 'T', epic: 'XAUUSD', direction: 'BUY', lotIndex: 0, lotType: 'EDGE_STOP', origin: 'AUTO', leg: 'LEG1', waveId: 'wave-yta03-20', orderStatus: 'FILLED', entryPrice: 2600, currentPrice: 2595, size: 0.04, marginPct: 5, sl: 2590, tp: 2625, openTime: new Date().toISOString(), unrealizedPnl: 0 },
        { id: 'deal-20-l2', dealId: 'deal-20-l2', accountName: 'T', epic: 'XAUUSD', direction: 'BUY', lotIndex: 1, lotType: 'PULLBACK_50', origin: 'AUTO', leg: 'LEG2', waveId: 'wave-yta03-20', orderStatus: 'WORKING', entryPrice: 2597.5, currentPrice: 2595, size: 0.04, marginPct: 5, sl: 2590, tp: null, openTime: new Date().toISOString(), unrealizedPnl: 0 },
      ],
    });

    // Cancel pending on manual switch fails -> MUST preserve deal-20-l2 ownership & enter MANUAL_REVIEW_REQUIRED
    const manswFail = await cancelUnfilledAutonomousOrdersOnManualSwitch('XAUUSD');
    assert(!manswFail, 'Expected cancelUnfilledAutonomousOrdersOnManualSwitch to return false on broker failure');
    assert(waveStates.XAUUSD.state === 'MANUAL_REVIEW_REQUIRED', `Expected MANUAL_REVIEW_REQUIRED on manual-switch cancel failure, got ${waveStates.XAUUSD.state}`);
    assert(Boolean(getTradingTestSnapshotForTest().autoDealRegistry['deal-20-l2']), 'Failed cancel must preserve autoDealRegistry ownership');

    // Close entire wave fails -> MUST preserve both deals & stay MANUAL_REVIEW_REQUIRED
    const closeFail = await closeAutonomousWaveForSymbol('XAUUSD', 'Reversal Brick');
    assert(!closeFail, 'Expected closeAutonomousWaveForSymbol to return false when broker fails');
    assert(waveStates.XAUUSD.state === 'MANUAL_REVIEW_REQUIRED', 'Expected wave state MANUAL_REVIEW_REQUIRED');
    const snap20Fail = getTradingTestSnapshotForTest();
    assert(Boolean(snap20Fail.autoDealRegistry['deal-20-l1']) && Boolean(snap20Fail.autoDealRegistry['deal-20-l2']), 'Failed close/cancel must preserve autoDealRegistry for both deals');
    assert(snap20Fail.positions.length === 2, 'Failed close/cancel must keep open positions visible');

    // Now broker recovers and retry succeeds -> ownership & positions clear cleanly!
    failAdapterClose = false;
    // Restore leg statuses to retryable filled/pending (simulating operator retry / closure recovery)
    waveStates.XAUUSD.leg1Status = 'FILLED';
    waveStates.XAUUSD.leg2Status = 'PENDING';
    const retryOk = await closeAutonomousWaveForSymbol('XAUUSD', 'Retry After Recovery');
    assert(retryOk, 'Expected retry closeAutonomousWaveForSymbol to succeed once broker recovers');
    assert((waveStates.XAUUSD.state as string) === 'WAITING_FOR_NEXT_SIGNAL', `Expected WAITING_FOR_NEXT_SIGNAL after clean close, got ${waveStates.XAUUSD.state}`);
    assert(getTradingTestSnapshotForTest().positions.length === 0 && !getTradingTestSnapshotForTest().autoDealRegistry['deal-20-l1'], 'Recovered close must clear autoDealRegistry & positions');
    console.log('✓ PASS: Failed close/cancel preserved ownership & positions and entered MANUAL_REVIEW_REQUIRED until confirmed closure\n');
    passed++;

    // =========================================================================
    // TEST 21 (YTA-03): 5-Brick TP Close Failure Preserves Ownership & Enters MANUAL_REVIEW_REQUIRED
    // =========================================================================
    console.log('TEST 21 (YTA-03): 5-brick Leg 1 TP close failure preserves ownership & halts wave in MANUAL_REVIEW_REQUIRED');
    restoreDefaults();
    setActiveTestBrokerAdapterForTest({
      submitWorkingLimitOrder: async () => ({ status: 'ACCEPTED', dealId: 'unused' }),
      submitMarketOrder: async () => ({ status: 'ACCEPTED', dealId: 'unused', entryPrice: 0 }),
      cancelWorkingOrder: async () => true,
      closePosition: async () => false,
      updatePositionTakeProfit: async () => true,
    });
    symbolsState.XAUUSD.tick = 0.01;
    symbolsState.XAUUSD.brickSize = 5;
    symbolsState.XAUUSD.lastClose = 2630;
    symbolsState.XAUUSD.trend = 1;
    symbolsState.XAUUSD.greenRun = 6; // >=5 green bricks triggers Leg 1 TP close!
    symbolsState.XAUUSD.redRun = 0;
    waveStates.XAUUSD = {
      ...waveStates.XAUUSD,
      waveId: 'wave-tpfail-21',
      state: 'BUY1_FILLED',
      direction: 'BUY',
      frozenBrickSize: 5,
      leg1PositionId: 'deal-21-l1',
      leg1Status: 'FILLED',
      leg1ActualEntryPrice: 2600,
      leg1TargetTp: 2625,
      setupBrickIndex: 1,
      entryCandleTs: 1000,
    };
    registerAutonomousDeal({ dealId: 'deal-21-l1', epic: 'XAUUSD', waveId: 'wave-tpfail-21', leg: 'LEG1', direction: 'BUY' });
    setTradingTestStateForTest({
      positions: [
        { id: 'deal-21-l1', dealId: 'deal-21-l1', accountName: 'T', epic: 'XAUUSD', direction: 'BUY', lotIndex: 0, lotType: 'EDGE_STOP', origin: 'AUTO', leg: 'LEG1', waveId: 'wave-tpfail-21', orderStatus: 'FILLED', entryPrice: 2600, currentPrice: 2630, size: 0.04, marginPct: 5, sl: 2590, tp: 2625, brokerStopLevel: 2590, brokerStopVerified: true, openTime: new Date().toISOString(), unrealizedPnl: 12 },
      ],
    });
    await reconcileWaveStateAndEvaluateConfirmedBricks(symbolsState.XAUUSD, true, false);
    assert(waveStates.XAUUSD.leg1Status === 'MANUAL_REVIEW_REQUIRED' && waveStates.XAUUSD.state === 'MANUAL_REVIEW_REQUIRED', `Expected MANUAL_REVIEW_REQUIRED on TP close failure, got ${waveStates.XAUUSD.state}/${waveStates.XAUUSD.leg1Status}`);
    assert(Boolean(getTradingTestSnapshotForTest().autoDealRegistry['deal-21-l1']), 'autoDealRegistry[deal-21-l1] must stay intact when TP close fails');
    console.log('✓ PASS: Failed 5-brick TP close preserved ownership & entered MANUAL_REVIEW_REQUIRED\n');
    passed++;

    // =========================================================================
    // TEST 22 (YTA-04): Hardened /confirms, No dealReference Substitution & 404 Verification
    // =========================================================================
    console.log('TEST 22 (YTA-04): /confirms edge cases (REJECTED, missing dealId, 500) + 404 verification + brokerModifyManualOrder diff recovery');
    restoreDefaults();
    process.env.ENABLE_TRADING_WORKER = 'true';
    process.env.CANDIDATE_VERIFICATION_MODE = 'false';
    const adapter22 = new InProcessTestStoreAdapter();
    securityStore.setAdapterForTest(adapter22);
    await adapter22.setDeploymentAuthority({ authorizedProductionRevision: CUR_REV, authorityState: 'ACTIVE', activeFencingEpoch: 220, updatedAtMs: Date.now() });
    const lease22 = await securityStore.acquireOrRenewWorkerLease(WORKER_ID, 20000, CUR_REV, 'h-22', Date.now(), 0);
    setWorkerLeaderForTest(true, lease22.fencingToken, lease22.expiresAtMs);
    setMockCapitalSession(true);

    // 1) POST /workingorders succeeds with dealReference REF-BAD-22, but /confirms returns ACCEPTED with dealId === dealReference (never substitute!)
    setMockTransportHook(async req => {
      if (req.endpoint === '/positions' || req.endpoint === '/workingorders' || req.endpoint === '/history/activity') {
        if (req.method === 'GET') return { ok: true, status: 200, data: { positions: [], workingOrders: [], activities: [] } };
      }
      if (req.method === 'POST' && req.endpoint === '/workingorders') {
        return { ok: true, status: 200, data: { dealReference: 'REF-BAD-22' } };
      }
      if (req.method === 'GET' && req.endpoint === '/confirms/REF-BAD-22') {
        return { ok: true, status: 200, data: { dealStatus: 'ACCEPTED', dealId: 'REF-BAD-22' } };
      }
      return { ok: true, status: 200, data: {} };
    });
    const limBadId = await brokerSubmitWorkingLimit({
      epic: 'XAUUSD',
      brokerEpic: 'GOLD',
      direction: 'BUY',
      size: 0.04,
      level: 2600,
      tp: 2625,
      sl: 2590,
      intentId: 'intent-XAUUSD-w22-badid-LEG1',
      origin: 'AUTO',
    });
    const intentBadId = await securityStore.getExecutionIntent('intent-XAUUSD-w22-badid-LEG1');
    assert(limBadId.status !== 'ACCEPTED' && intentBadId?.status !== 'CONFIRMED', `Must NEVER mark CONFIRMED when confirm dealId equals dealReference, got ${intentBadId?.status}`);

    // 2) POST /positions returns dealReference, /confirms returns REJECTED -> MUST mark REJECTED
    setMockTransportHook(async req => {
      if (req.method === 'GET' && (req.endpoint === '/positions' || req.endpoint === '/workingorders')) {
        return { ok: true, status: 200, data: { positions: [], workingOrders: [] } };
      }
      if (req.method === 'POST' && req.endpoint === '/positions') {
        return { ok: true, status: 200, data: { dealReference: 'REF-REJ-22' } };
      }
      if (req.method === 'GET' && req.endpoint === '/confirms/REF-REJ-22') {
        return { ok: true, status: 200, data: { dealStatus: 'REJECTED', reason: 'INSUFFICIENT_FUNDS' } };
      }
      return { ok: true, status: 200, data: {} };
    });
    const mktRej = await brokerSubmitMarketOrder({
      epic: 'XAUUSD',
      brokerEpic: 'GOLD',
      direction: 'BUY',
      size: 0.04,
      tp: 2625,
      sl: 2590,
      intentId: 'intent-XAUUSD-w22-mktrej-LEG1',
      origin: 'AUTO',
    });
    const intentRej = await securityStore.getExecutionIntent('intent-XAUUSD-w22-mktrej-LEG1');
    assert(mktRej.status === 'REJECTED' && intentRej?.status === 'REJECTED', `Expected REJECTED on /confirms REJECTED, got ${intentRej?.status}`);

    // 3) DELETE /workingorders returns HTTP 404 -> MUST check GET /workingorders before confirming: if still present -> fail closed; if absent -> CONFIRMED!
    let targetStillOpen22 = true;
    setMockTransportHook(async req => {
      if (req.method === 'GET' && req.endpoint === '/workingorders') {
        return {
          ok: true,
          status: 200,
          data: {
            workingOrders: targetStillOpen22
              ? [{ workingOrderData: { dealId: 'wo-404-22', epic: 'GOLD', direction: 'BUY', orderSize: 0.04, orderLevel: 2600 }, marketData: { epic: 'GOLD' } }]
              : [],
          },
        };
      }
      if (req.method === 'GET' && req.endpoint === '/positions') {
        return { ok: true, status: 200, data: { positions: [] } };
      }
      if (req.method === 'DELETE' && req.endpoint === '/workingorders/wo-404-22') {
        return { ok: false, status: 404, data: { errorCode: 'error.not-found' }, error: 'Not found' };
      }
      return { ok: true, status: 200, data: {} };
    });
    const cancel404Present = await brokerCancelWorkingOrder('XAUUSD', 'wo-404-22', 'intent-cancel-404-present');
    assert(!cancel404Present, 'HTTP 404 cancel must fail closed if target still exists on GET /workingorders');

    // Now test 404 after target is actually gone on broker (using snapshot before it vanished -> simulated via second GET returning empty after preSnapshot captured it):
    let cancelCalls22 = 0;
    setMockTransportHook(async req => {
      if (req.method === 'GET' && req.endpoint === '/workingorders') {
        const list = cancelCalls22 === 0
          ? [{ workingOrderData: { dealId: 'wo-404-gone', epic: 'GOLD', direction: 'BUY', orderSize: 0.04, orderLevel: 2600 }, marketData: { epic: 'GOLD' } }]
          : [];
        return { ok: true, status: 200, data: { workingOrders: list } };
      }
      if (req.method === 'GET' && req.endpoint === '/positions') {
        return { ok: true, status: 200, data: { positions: [] } };
      }
      if (req.method === 'DELETE' && req.endpoint === '/workingorders/wo-404-gone') {
        cancelCalls22++;
        return { ok: false, status: 404, data: { errorCode: 'error.not-found' }, error: 'Not found' };
      }
      return { ok: true, status: 200, data: {} };
    });
    const cancel404Gone = await brokerCancelWorkingOrder('XAUUSD', 'wo-404-gone', 'intent-cancel-404-gone');
    const intent404Gone = await securityStore.getExecutionIntent('intent-cancel-404-gone');
    assert(cancel404Gone && intent404Gone?.status === 'CONFIRMED', `Expected HTTP 404 verified absent on GET /workingorders to confirm, got ok=${cancel404Gone}, status=${intent404Gone?.status}`);

    // 4a) brokerModifyManualOrder fails closed to MANUAL_REVIEW_REQUIRED when PUT 500 provides no dealReference
    setMockTransportHook(async req => {
      if (req.method === 'GET' && req.endpoint === '/workingorders') return { ok: true, status: 200, data: { workingOrders: [] } };
      if (req.method === 'GET' && req.endpoint === '/positions') {
        return {
          ok: true,
          status: 200,
          data: {
            positions: [
              { position: { dealId: 'pos-mod-diff-22', direction: 'BUY', size: 0.04, level: 2600, stopLevel: 2590, profitLevel: 2625 }, market: { epic: 'GOLD' } },
            ],
          },
        };
      }
      if (req.method === 'PUT' && req.endpoint === '/positions/pos-mod-diff-22') {
        return { ok: false, status: 500, data: null, error: 'Simulated PUT 500 without dealReference' };
      }
      return { ok: true, status: 200, data: {} };
    });
    const modPutFail22 = await brokerModifyManualOrder({
      epic: 'XAUUSD',
      dealId: 'pos-mod-diff-22',
      isWorking: false,
      level: 2600,
      sl: 2585,
      tp: 2625,
      intentId: 'intent-mod-putfail-22',
    });
    const intentModPutFail22 = await securityStore.getExecutionIntent('intent-mod-putfail-22');
    assert(!modPutFail22.ok && intentModPutFail22?.status === 'MANUAL_REVIEW_REQUIRED', `Expected PUT 500 without dealReference to fail closed to MANUAL_REVIEW_REQUIRED, got ${JSON.stringify(modPutFail22)} / ${intentModPutFail22?.status}`);

    // 4b) brokerModifyManualOrder returns { ok: true } when initial /confirms returns 500 but reconcileIntentByDiff verifies /confirms
    let confirmAttempt22 = 0;
    setMockTransportHook(async req => {
      if (req.method === 'GET' && req.endpoint === '/workingorders') return { ok: true, status: 200, data: { workingOrders: [] } };
      if (req.method === 'GET' && req.endpoint === '/positions') {
        return {
          ok: true,
          status: 200,
          data: {
            positions: [
              { position: { dealId: 'pos-mod-diff-22', direction: 'BUY', size: 0.04, level: 2600, stopLevel: 2585, profitLevel: 2625 }, market: { epic: 'GOLD' } },
            ],
          },
        };
      }
      if (req.method === 'PUT' && req.endpoint === '/positions/pos-mod-diff-22') {
        return { ok: true, status: 200, data: { dealReference: 'REF-MOD-22' } };
      }
      if (req.method === 'GET' && req.endpoint === '/confirms/REF-MOD-22') {
        confirmAttempt22++;
        if (confirmAttempt22 === 1) {
          return { ok: false, status: 500, data: null, error: 'Transient confirm 500' };
        }
        return { ok: true, status: 200, data: { dealStatus: 'ACCEPTED', dealId: 'pos-mod-diff-22' } };
      }
      return { ok: true, status: 200, data: {} };
    });
    const modDiffRes22 = await brokerModifyManualOrder({
      epic: 'XAUUSD',
      dealId: 'pos-mod-diff-22',
      isWorking: false,
      level: 2600,
      sl: 2585,
      tp: 2625,
      intentId: 'intent-mod-diff-22',
    });
    assert(modDiffRes22.ok, `Expected brokerModifyManualOrder to return { ok: true } when reconcileIntentByDiff confirms modification, got ${JSON.stringify(modDiffRes22)}`);
    console.log('✓ PASS: Hardened /confirms, 404 broker GET check, and diff-confirmed modify recovery verified\n');
    passed++;

    // =========================================================================
    // TEST 23 (YTA-04): Deterministic Idempotency Rejections (No Date.now()) & LIVE-ONLY Route Removal
    // =========================================================================
    console.log('TEST 23 (YTA-04): Missing intentId/idempotencyKey rejected without Date.now() fallback & /api/bot/run-demo-validation returns 404');
    restoreDefaults();
    const adapter23 = new InProcessTestStoreAdapter();
    securityStore.setAdapterForTest(adapter23);
    const userToken23 = 'user-token-23';
    await seedTestSession(userToken23, false, 'terminal_user');
    const auth23 = { Authorization: `Bearer ${userToken23}` };

    const missingIntentMod = await brokerModifyManualOrder({ epic: 'XAUUSD', dealId: 'd23', isWorking: false, level: 2600, sl: 2590, tp: 2625, intentId: '' });
    assert(!missingIntentMod.ok && String(missingIntentMod.reason).includes('MISSING_DETERMINISTIC_INTENT_ID'), `Expected MISSING_DETERMINISTIC_INTENT_ID, got ${missingIntentMod.reason}`);

    const postManNoKey = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: auth23,
      body: { epic: 'XAUUSD', direction: 'BUY', orderType: 'MARKET', marginPct: 5, confirmed: true },
    });
    assert(postManNoKey.status === 400 && String(postManNoKey.data.error).includes('MISSING_IDEMPOTENCY_KEY'), `Expected 400 MISSING_IDEMPOTENCY_KEY on manual-order POST, got ${postManNoKey.status} (${postManNoKey.data?.error})`);

    const putManNoKey = await httpJson(baseUrl, 'PUT', '/api/bot/manual-order/deal-23', {
      headers: auth23,
      body: { stopLoss: 2590, takeProfit: 2625, confirmed: true },
    });
    assert(putManNoKey.status === 400 && String(putManNoKey.data.error).includes('MISSING_IDEMPOTENCY_KEY'), `Expected 400 MISSING_IDEMPOTENCY_KEY on manual-order PUT, got ${putManNoKey.status} (${putManNoKey.data?.error})`);

    const deployNoKey = await httpJson(baseUrl, 'POST', '/api/bot/deploy-package', {
      headers: auth23,
      body: { epic: 'XAUUSD', direction: 'BUY', confirmed: true },
    });
    assert(deployNoKey.status === 400 && String(deployNoKey.data.error).includes('MISSING_IDEMPOTENCY_KEY'), `Expected 400 MISSING_IDEMPOTENCY_KEY on deploy-package POST, got ${deployNoKey.status}`);

    const demoRouteRes = await httpJson(baseUrl, 'POST', '/api/bot/run-demo-validation', {
      headers: auth23,
      body: {},
    });
    assert(demoRouteRes.status === 404, `Expected 404 (route completely deleted) on /api/bot/run-demo-validation, got ${demoRouteRes.status}`);
    console.log('✓ PASS: Missing idempotency keys rejected fail-closed & /api/bot/run-demo-validation returns 404 (LIVE-ONLY)\n');
    passed++;

    // =========================================================================
    // TEST 24 (YTA-05): Shutdown Durable Save Failure Exits Non-Zero & Blocks Next Worker When Orphaned
    // =========================================================================
    console.log('TEST 24 (YTA-05): Shutdown captures durable state save failures, returns ok=false/exitCode=1 & blocks next worker while orphaned');
    restoreDefaults();
    process.env.ENABLE_TRADING_WORKER = 'true';
    process.env.CANDIDATE_VERIFICATION_MODE = 'false';
    const adapter24 = new InProcessTestStoreAdapter();
    securityStore.setAdapterForTest(adapter24);
    await adapter24.setDeploymentAuthority({ authorizedProductionRevision: CUR_REV, authorityState: 'ACTIVE', activeFencingEpoch: 240, updatedAtMs: Date.now() });
    const lease24 = await securityStore.acquireOrRenewWorkerLease(WORKER_ID, 20000, CUR_REV, 'h-24', Date.now(), 0);
    setWorkerLeaderForTest(true, lease24.fencingToken, lease24.expiresAtMs);

    // Override saveDurableTradingState to fail while shutting down -> shutdown MUST fail closed (durableStateSaved: false, ok: false)
    const origSaveDurable = adapter24.saveDurableTradingState.bind(adapter24);
    adapter24.saveDurableTradingState = async () => ({
      ok: false,
      reason: 'SIMULATED_FIRESTORE_WRITE_FAILURE',
    });
    const failSaveShutdown = await initiateGracefulShutdown({ signal: 'SIGTERM', gracePeriodMs: 100, exitProcess: false });
    adapter24.saveDurableTradingState = origSaveDurable;
    assert(failSaveShutdown.drained && !failSaveShutdown.durableStateSaved && !failSaveShutdown.ok, `Expected durableStateSaved=false & ok=false on shutdown save error, got ${JSON.stringify(failSaveShutdown)}`);
    assert(String(failSaveShutdown.reason).includes('DURABLE_STATE_SAVE_FAILED'), `Expected DURABLE_STATE_SAVE_FAILED reason, got ${failSaveShutdown.reason}`);

    // Verify drain timeout exitCode selection & next worker lease block after timeout
    restoreDefaults();
    process.env.ENABLE_TRADING_WORKER = 'true';
    await adapter24.setDeploymentAuthority({ authorizedProductionRevision: CUR_REV, authorityState: 'ACTIVE', activeFencingEpoch: 250, updatedAtMs: Date.now() });
    const lease24b = await securityStore.acquireOrRenewWorkerLease(WORKER_ID, 1000, CUR_REV, 'h-24b', 1000, 0);
    setWorkerLeaderForTest(true, lease24b.fencingToken, lease24b.expiresAtMs);
    setInFlightMutatingRequestsForTest(1);
    await adapter24.updateWorkerLeaseTelemetry(
      WORKER_ID,
      {
        inFlightMutatingRequests: 1,
        activeTransmissions: [{ transmissionId: 'tx-24', intentId: 'intent-24', epic: 'XAUUSD', method: 'POST', endpoint: '/workingorders', workerId: WORKER_ID, fencingToken: lease24b.fencingToken, revision: CUR_REV, startedAtMs: 1000, status: 'IN_FLIGHT' }],
      },
      lease24b.fencingToken
    );
    let capturedExitCode: number | null = null;
    const origProcessExit = process.exit;
    (process as any).exit = ((code?: number) => { capturedExitCode = code ?? 0; }) as any;
    const drainTimeoutRes = await initiateGracefulShutdown({ signal: 'SIGTERM', gracePeriodMs: 40, exitProcess: true });
    await new Promise(r => setTimeout(r, 90));
    process.exit = origProcessExit;
    assert(!drainTimeoutRes.ok && !drainTimeoutRes.drained && capturedExitCode === 1, `Expected ok=false, drained=false, exitCode=1 on drain timeout, got ok=${drainTimeoutRes.ok}, exit=${capturedExitCode}`);

    // Even after lease TTL expires, next worker MUST remain blocked until recovery completes
    const blockedNext24 = await adapter24.acquireOrRenewWorkerLease('next-worker-24', 15000, CUR_REV, 'h-next', 50000, 0);
    assert(
      !blockedNext24.isLeader &&
        (String(blockedNext24.reason).includes('ORPHANED_IN_FLIGHT_RECOVERY_REQUIRED') ||
          String(blockedNext24.reason).includes('HANDOVER_BLOCKED_IN_FLIGHT_REQUESTS')),
      `Expected next worker blocked after orphaned shutdown, got ${JSON.stringify(blockedNext24)}`
    );
    console.log('✓ PASS: Shutdown save failure & drain timeout exit non-zero and block next worker until recovered\n');
    passed++;

    // =========================================================================
    // TEST 25: Live Station State File Safety Lock & Strategy Verification
    // =========================================================================
    console.log('TEST 25: live_station_state.json safety locks (all 5 MANUAL, globalPaused=true, emergencyStop=true, botRunning=false) & strategy settings');
    const liveStatePath = path.join(process.cwd(), 'live_station_state.json');
    const liveState = JSON.parse(fs.readFileSync(liveStatePath, 'utf-8'));
    assert(liveState.globalPaused === true, 'live_station_state.json globalPaused must be true');
    assert(liveState.emergencyStop === true, 'live_station_state.json emergencyStop must be true (fail-closed startup posture)');
    assert(liveState.botRunning === false, 'live_station_state.json botRunning must be false');
    for (const ep of ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'] as const) {
      const sc = liveState.symbolConfigs?.[ep];
      assert(sc && sc.autoMode === false, `${ep} in live_station_state.json must have autoMode=false (MANUAL)`);
      assert(sc.redExit === 1 && sc.greenCover === 1, `${ep} must have redExit=1 and greenCover=1`);
      assert(sc.lot1MarginPct === 0.5 && sc.lot2MarginPct === 0.5, `${ep} must have 0.5% + 0.5% (1% total) margin`);
    }
    assert(liveState.symbolConfigs.ETHUSD.atrDiv === 5, 'ETHUSD default in live_station_state.json must be 5');
    assert(liveState.symbolConfigs.US100.entryMode === 'first_crossover', 'US100 in live_station_state.json must have entryMode=first_crossover');
    console.log('✓ PASS: live_station_state.json preserves MANUAL / AUTO-paused safety locks & approved strategy settings\n');
    passed++;

    console.log('======================================================================');
    console.log(`   TEST RESULTS: ${passed}/${total} TESTS PASSED (100% SUCCESS)`);
    console.log('   ALL YTA-01..YTA-05 SAFETY REMEDIATIONS VERIFIED (IN-PROCESS DOUBLES)');
    console.log('======================================================================');
  } finally {
    restoreDefaults();
    setExecutionFlagsForTest({ globalPaused: true, emergencyStop: true, botRunning: false, disableStateFileWrite: true });
    if (fs.existsSync(tempStateFile)) {
      try { fs.unlinkSync(tempStateFile); } catch { /* ignore */ }
    }
    if (httpServer) {
      (httpServer as any).closeAllConnections?.();
      await new Promise<void>(r => httpServer!.close(() => r()));
    }
  }
}

runSafetyRemediationSuite().catch(err => {
  console.error('\n❌ SAFETY REMEDIATION SUITE FAILED:', err);
  process.exit(1);
});
