import crypto from 'crypto';
import http from 'http';
import os from 'os';
import path from 'path';
import fs from 'fs';
import { InProcessTestStoreAdapter } from '../vaultStore';
import {
  app,
  securityStore,
  symbolsState,
  waveStates,
  portfolios,
  setExecutionFlagsForTest,
  setSecurityRuntimeFlagsForTest,
  setStateFilePathForTest,
  reloadPersistentStateForTest,
  setMockTransportHook,
  resetMockTransportRequestCounter,
  resetManualTransportAuditStatsForTest,
  setShuttingDownForTest,
  setWorkerLeaderForTest,
  clearManualRegistriesForTest,
  setActiveTestBrokerAdapterForTest,
  setTradingTestStateForTest,
  getTradingTestSnapshotForTest,
  registerAutonomousDeal,
  registerVerifiedLiveCapitalAccountId,
  getManualRiskAndUnprotectedState,
  recordRejectedSignalAttempt,
  lastRejectedSignalAttempt,
  inspectBrokerWorkingOrderDisappearance,
  reconcileWaveStateAndEvaluateConfirmedBricks,
  syncCapitalBrokerState,
  isLegacyOrSimulatedExecutionLogEntry,
  isTradingWorkerEnabled,
} from '../server';

function assert(cond: any, msg: string): asserts cond {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

function sha256Hex(v: string): string {
  return crypto.createHash('sha256').update(v, 'utf8').digest('hex');
}

async function seedOperatorSession(token: string): Promise<void> {
  const now = Date.now();
  await securityStore.createSession({
    sessionId: `sess_remediation_${crypto.randomBytes(6).toString('hex')}`,
    tokenHash: sha256Hex(token),
    deviceId: 'remediation-test-device',
    platform: 'test-harness',
    role: 'operator',
    permissions: ['terminal_read', 'terminal_trade', 'emergency_release', 'operator_recovery'],
    createdAtMs: now - 5_000,
    expiresAtMs: now + 3_600_000,
    lastSeenAtMs: now,
    status: 'active',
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

async function runRemediationSuite() {
  console.log('================================================================================');
  console.log(' YOUTRA EXECUTION LIFECYCLE & RECONCILIATION REMEDIATION SUITE (R1 - R12)       ');
  console.log('================================================================================\n');

  const prodStateFile = path.resolve(process.cwd(), 'live_station_state.json');
  const prodStateBefore = fs.readFileSync(prodStateFile, 'utf8');
  const prodStateHashBefore = sha256Hex(prodStateBefore);

  // Temporary isolated state file for R1-R12
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'youtra-remediation-test-'));
  const tempStateFile = path.join(tempDir, 'temp_station_state.json');
  fs.writeFileSync(tempStateFile, prodStateBefore, 'utf8');

  // Strict test environment isolation
  delete process.env.ENABLE_TRADING_WORKER;
  delete process.env.CAPITAL_IDENTIFIER;
  delete process.env.CAPITAL_PASSWORD;
  delete process.env.CAPITAL_API_KEY;
  process.env.NODE_ENV = 'test';
  process.env.TERMINAL_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');

  const inMemoryStore = new InProcessTestStoreAdapter();
  securityStore.setAdapterForTest(inMemoryStore);

  // Fail closed on any external network access
  const origGlobalFetch = globalThis.fetch;
  let blockedExternalRequests = 0;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (!urlStr.startsWith('http://127.0.0.1:') && !urlStr.startsWith('http://localhost:')) {
      if (!urlStr.startsWith('http://metadata.google.internal/')) {
        blockedExternalRequests++;
      }
      throw new Error(`EXTERNAL_NETWORK_BLOCKED_IN_ISOLATED_TEST: ${urlStr}`);
    }
    return origGlobalFetch(input, init);
  }) as typeof fetch;

  setStateFilePathForTest(tempStateFile);

  const resetFixtures = () => {
    setActiveTestBrokerAdapterForTest(null);
    setShuttingDownForTest(false);
    clearManualRegistriesForTest();
    resetManualTransportAuditStatsForTest();
    resetMockTransportRequestCounter();
    setWorkerLeaderForTest(false, 0, 0);
    setTradingTestStateForTest({ positions: [], clearAutoDealRegistry: true });
    setExecutionFlagsForTest({
      disableStateFileWrite: true,
      globalPaused: true,
      emergencyStop: false,
      botRunning: false,
    });
    setSecurityRuntimeFlagsForTest({ forceProductionAuth: false, forceProductionRuntime: false });
    inMemoryStore.setSimulatedAuditFailureForTest(false);
    inMemoryStore.setSimulatedSafetyStateFailureForTest(false);

    portfolios[0].apiKey = 'live-api-key';
    portfolios[0].identifier = 'live-user@example.com';
    portfolios[0].password = 'live-secret';
    portfolios[0].accountId = '199818912450303172';
    portfolios[0].cst = 'live-cst-review';
    portfolios[0].securityToken = 'live-sec-review';
    portfolios[0].connected = true;
    portfolios[0].balance = 2500;
    portfolios[0].equity = 2500;
    portfolios[0].availableMargin = 2000;
    registerVerifiedLiveCapitalAccountId('199818912450303172', 'LIVE');

    for (const ep of ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'] as const) {
      symbolsState[ep].config.autoMode = false;
      waveStates[ep].waveId = null;
      waveStates[ep].state = 'WAITING_FOR_SIGNAL';
      waveStates[ep].direction = null;
    }
    const xau = symbolsState.XAUUSD;
    xau.bid = 2999.0;
    xau.ask = 3000.0;
    xau.cmp = 2999.5;
    xau.tick = 0.1;
    xau.brickSize = 5.0;
    xau.minDealSize = 0.01;
    xau.dealSizeIncrement = 0.01;
    xau.maxDealSize = 50;
    xau.brokerSpecs = {
      brokerEpic: 'GOLD',
      currency: 'USD',
      lotSize: 1,
      marginFactor: 5,
      marginFactorUnit: 'PERCENTAGE',
      marginFactorPct: 5,
      effectiveLeverage: 20,
      minDealSize: 0.01,
      minSizeIncrement: 0.01,
      maxDealSize: 50,
      minStopOrProfitDistancePct: 0.05,
      minStopOrProfitDistancePts: 1,
      marketStatus: 'TRADEABLE',
      lastQuoteAt: new Date().toISOString(),
      lastSpecsSyncAt: new Date().toISOString(),
    };
    xau.lastClose = 3000;
    xau.buy1Stop = 3000;
    xau.sell1Stop = 2995;
    xau.longRevExit = 2990;
    xau.shortRevExit = 3010;
  };

  const server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const opToken = `op_token_${crypto.randomBytes(12).toString('hex')}`;
  await seedOperatorSession(opToken);
  const authHeaders = {
    Authorization: `Bearer ${opToken}`,
    'x-operator-id': 'op-sanjay-test',
  };

  try {
    // =========================================================================
    // R1: Simulation isolation (provenance: 'SIMULATED_LOCAL')
    // =========================================================================
    console.log('[R1] Testing simulation isolation (simulateOnly: true)...');
    resetFixtures();
    let brokerCallsInR1 = 0;
    setMockTransportHook(async () => {
      brokerCallsInR1++;
      return { ok: true, status: 200, data: {} };
    });

    const simMarketRes = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: authHeaders,
      body: {
        epic: 'XAUUSD',
        direction: 'BUY',
        orderType: 'MARKET',
        size: 0.05,
        stopLoss: 2985.0,
        takeProfit: 3025.0,
        confirmed: true,
        simulateOnly: true,
        idempotencyKey: 'r1-sim-mkt',
      },
    });
    assert(
      simMarketRes.status === 200 && simMarketRes.data.success === true,
      `R1: Simulated MARKET order returns 200 (got ${simMarketRes.status}: ${JSON.stringify(simMarketRes.data)})`
    );
    assert(simMarketRes.data.simulated === true, 'R1: Response explicitly marks simulated: true');
    assert(simMarketRes.data.provenance === 'SIMULATED_LOCAL', 'R1: Response provenance is SIMULATED_LOCAL');
    assert(simMarketRes.data.order?.provenance === 'SIMULATED_LOCAL', 'R1: Order object has provenance SIMULATED_LOCAL');
    assert(brokerCallsInR1 === 0, 'R1: Zero broker calls made during simulateOnly preview');

    const snapAfterSim = getTradingTestSnapshotForTest();
    assert(snapAfterSim.positions.length === 0, 'R1: Simulated order never enters live positions registry');
    assert(Object.keys(snapAfterSim.manualDealRegistry).length === 0, 'R1: Simulated order never enters manualDealRegistry');
    assert(
      !snapAfterSim.logs.some(l => l.provenance === 'SIMULATED_LOCAL'),
      'R1: Simulated order never pollutes live execution logs'
    );

    const checkSimLog = isLegacyOrSimulatedExecutionLogEntry({
      id: 'log-sim-1',
      provenance: 'SIMULATED_LOCAL',
      message: 'Preview execution check',
    });
    assert(
      checkSimLog.quarantine === true && checkSimLog.provenance === 'SIMULATED_LOCAL',
      'R1: Explicit SIMULATED_LOCAL provenance is quarantined by log classifier'
    );
    console.log('  PASS: R1 verified.\n');

    // =========================================================================
    // R2: Unverified legacy log quarantine & provenance migration
    // =========================================================================
    console.log('[R2] Testing legacy log quarantine and LEGACY_UNVERIFIED registry provenance migration...');
    const syntheticLegacyState = JSON.parse(prodStateBefore);
    syntheticLegacyState.manualDealRegistry = {
      'legacy-manual-no-ref': {
        epic: 'XAUUSD',
        brokerEpic: 'GOLD',
        direction: 'BUY',
        orderType: 'LIMIT',
        size: 0.25,
        createdAt: '2026-11-16T07:00:00.000Z',
        // No provenance or brokerDealReference -> must become LEGACY_UNVERIFIED
      },
      'verified-manual-with-ref': {
        epic: 'ETHUSD',
        brokerEpic: 'ETHUSD',
        direction: 'BUY',
        orderType: 'MARKET',
        size: 0.5,
        provenance: 'LIVE_CAPITAL_API',
        brokerDealReference: 'ref-live-eth-001',
        createdAt: '2026-11-16T08:00:00.000Z',
      },
    };
    syntheticLegacyState.autoDealRegistry = {
      'legacy-auto-heuristic': {
        epic: 'XAUUSD',
        waveId: 'wave-old-1',
        leg: 'LEG1',
        direction: 'BUY',
        createdAt: '2026-11-16T07:08:00.000Z',
        // Missing provenance: 'LIVE_CAPITAL_API' and dealReference -> must become LEGACY_UNVERIFIED
      },
    };
    syntheticLegacyState.observedManualDealIds = {
      '00000000-735c-a954-02c5-e63e000154c4': {
        brokerEpic: 'GOLD',
        firstSeenAt: '2026-04-12T20:14:21.747Z',
        // Must migrate to LEGACY_UNVERIFIED, never LIVE_CAPITAL_API
      },
    };
    syntheticLegacyState.logs = [
      {
        id: 'log-1794553686055-5hkb',
        timestamp: '07:08:06',
        level: 'SUCCESS',
        category: 'Trade',
        symbol: 'XAUUSD',
        message:
          '[AUTO] LIVE BROKER CONFIRMED & FROZEN BUY XAUUSD (GOLD) | Lot 1: 0.23 lots @ $3898.99 [ACCEPTED] | Lot 2: 0.23 lots @ $3891.92 [ACCEPTED]',
      },
      {
        id: 'log-verified-live-1',
        timestamp: '11:00:00',
        level: 'SUCCESS',
        category: 'Trade',
        symbol: 'ETHUSD',
        provenance: 'LIVE_CAPITAL_API',
        brokerConfirmed: true,
        dealReference: 'ref-live-eth-001',
        dealId: 'verified-manual-with-ref',
        message: '[MANUAL MARKET FILLED] BUY 0.5 ETHUSD @ $3100.00 (Deal ID: verified-manual-with-ref)',
      },
    ];
    fs.writeFileSync(tempStateFile, JSON.stringify(syntheticLegacyState, null, 2), 'utf8');
    reloadPersistentStateForTest();

    const snapR2 = getTradingTestSnapshotForTest();
    assert(
      snapR2.manualDealRegistry['legacy-manual-no-ref']?.provenance === 'LEGACY_UNVERIFIED',
      'R2: Legacy manualDealRegistry entry without verified receipt migrated to LEGACY_UNVERIFIED'
    );
    assert(
      snapR2.manualDealRegistry['verified-manual-with-ref']?.provenance === 'LIVE_CAPITAL_API',
      'R2: Verified manualDealRegistry entry with LIVE_CAPITAL_API + brokerDealReference preserved'
    );
    assert(
      snapR2.autoDealRegistry['legacy-auto-heuristic']?.provenance === 'LEGACY_UNVERIFIED',
      'R2: Legacy autoDealRegistry entry without dealReference migrated to LEGACY_UNVERIFIED'
    );
    assert(
      snapR2.observedManualDealIds['00000000-735c-a954-02c5-e63e000154c4']?.provenance === 'LEGACY_UNVERIFIED',
      'R2: observedManualDealIds entry migrated to LEGACY_UNVERIFIED (never silently promoted to LIVE_CAPITAL_API)'
    );
    assert(
      !snapR2.logs.some(l => l.id === 'log-1794553686055-5hkb'),
      'R2: Unverified 07:08 XAUUSD AUTO log quarantined out of active logs'
    );
    assert(
      snapR2.legacyUnverifiedLogsArchive.some(l => l.id === 'log-1794553686055-5hkb'),
      'R2: Unverified 07:08 XAUUSD AUTO log preserved in legacyUnverifiedLogsArchive'
    );
    assert(
      snapR2.logs.some(l => l.id === 'log-verified-live-1'),
      'R2: Verified LIVE_CAPITAL_API log retained in active logs'
    );
    console.log('  PASS: R2 verified.\n');

    // =========================================================================
    // R3: Broker reject handling (dealStatus: 'REJECTED')
    // =========================================================================
    console.log('[R3] Testing broker reject handling (dealStatus: REJECTED)...');
    resetFixtures();
    setMockTransportHook(async req => {
      if (req.method === 'POST' && req.endpoint === '/workingorders') {
        return { ok: true, status: 200, data: { dealReference: 'ref-reject-001' } };
      }
      if (req.method === 'GET' && req.endpoint === '/confirms/ref-reject-001') {
        return {
          ok: true,
          status: 200,
          data: {
            dealReference: 'ref-reject-001',
            dealStatus: 'REJECTED',
            rejectReason: 'INSUFFICIENT_FUNDS',
            status: 'DELETED',
          },
        };
      }
      if (req.endpoint.startsWith('/positions') || req.endpoint.startsWith('/workingorders')) {
        return { ok: true, status: 200, data: { positions: [], workingOrders: [] } };
      }
      return { ok: true, status: 200, data: {} };
    });

    const rejectOrderRes = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: authHeaders,
      body: {
        epic: 'XAUUSD',
        direction: 'BUY',
        orderType: 'LIMIT',
        size: 0.05,
        limitPrice: 2980.0,
        stopLoss: 2965.0,
        takeProfit: 3015.0,
        confirmed: true,
        idempotencyKey: 'r3-reject-lmt',
      },
    });
    assert(rejectOrderRes.status === 400 && rejectOrderRes.data.success === false, 'R3: Broker REJECTED confirmation returns HTTP 400 with success: false');
    const snapR3 = getTradingTestSnapshotForTest();
    assert(snapR3.positions.length === 0, 'R3: Rejected order never creates open or working position state');
    assert(Object.keys(snapR3.manualDealRegistry).length === 0, 'R3: Rejected order never enters manualDealRegistry');
    console.log('  PASS: R3 verified.\n');

    // =========================================================================
    // R4: Ambiguous submission / timeout handling (no automatic duplicate retry)
    // =========================================================================
    console.log('[R4] Testing ambiguous submission & timeout handling (NETWORK_TIMEOUT / UNKNOWN_ORDER_STATUS)...');
    recordRejectedSignalAttempt(
      'XAUUSD',
      'XAUUSD:BUY:1050',
      1050,
      'NETWORK_TIMEOUT',
      'Broker confirmation timed out; reconciliation required'
    );
    const timeoutAttempt = lastRejectedSignalAttempt.XAUUSD;
    assert(timeoutAttempt !== null, 'R4: RejectedSignalAttempt recorded for NETWORK_TIMEOUT');
    assert(
      timeoutAttempt.permanent === true,
      'R4: NETWORK_TIMEOUT is marked permanent=true so autonomous worker never auto-retries duplicate order'
    );
    assert(
      timeoutAttempt.nextRetryTs === Number.MAX_SAFE_INTEGER,
      'R4: nextRetryTs is MAX_SAFE_INTEGER for NETWORK_TIMEOUT'
    );

    recordRejectedSignalAttempt(
      'US100',
      'US100:SELL:2040',
      2040,
      'UNKNOWN_ORDER_STATUS',
      'Confirm endpoint returned 404 and order not yet visible in /workingorders'
    );
    const unknownAttempt = lastRejectedSignalAttempt.US100;
    assert(unknownAttempt !== null && unknownAttempt.permanent === true, 'R4: UNKNOWN_ORDER_STATUS is marked permanent=true');
    console.log('  PASS: R4 verified.\n');

    // =========================================================================
    // R5: Working order lifecycle & Capital.com documented activity schema
    // =========================================================================
    console.log('[R5] Testing working order lifecycle & Capital.com activity verification...');
    resetFixtures();
    setMockTransportHook(async req => {
      if (req.endpoint.startsWith('/history/activity')) {
        return {
          ok: true,
          status: 200,
          data: {
            activities: [
              {
                epic: 'GOLD',
                dealId: 'wo-gold-501',
                type: 'WORKING_ORDER',
                status: 'DELETED',
                source: 'USER',
                date: '2026-11-18T06:00:00.000',
                description: 'Working order deleted by user',
              },
            ],
          },
        };
      }
      return { ok: true, status: 200, data: {} };
    });

    const verifiedCancel = await inspectBrokerWorkingOrderDisappearance(portfolios[0], 'XAUUSD', 'wo-gold-501');
    assert(
      verifiedCancel.status === 'CONFIRMED_CANCELLED_OR_EXPIRED' &&
        verifiedCancel.details.includes('WORKING_ORDER_DELETED'),
      `R5: Documented Capital.com activity (type=WORKING_ORDER, status=DELETED) verifies cancellation (got ${JSON.stringify(verifiedCancel)})`
    );

    // Now test when /history/activity has no matching record -> must NOT assume cancelled
    setMockTransportHook(async req => {
      if (req.endpoint.startsWith('/history/activity')) {
        return { ok: true, status: 200, data: { activities: [] } };
      }
      return { ok: true, status: 200, data: {} };
    });
    const unverifiedCancel = await inspectBrokerWorkingOrderDisappearance(portfolios[0], 'XAUUSD', 'wo-gold-missing');
    assert(
      unverifiedCancel.status === 'UNVERIFIED_DISAPPEARANCE',
      `R5: Missing activity record returns status=UNVERIFIED_DISAPPEARANCE (got ${JSON.stringify(unverifiedCancel)})`
    );
    console.log('  PASS: R5 verified.\n');

    // =========================================================================
    // R6: Partial fill quantity conservation (Q_intended === Q_filled + Q_remaining)
    // =========================================================================
    console.log('[R6] Testing partial fill quantity conservation...');
    resetFixtures();
    setTradingTestStateForTest({
      positions: [
        {
          id: 'pos-partial-leg1',
          dealId: 'pos-partial-leg1',
          accountName: 'Sanjay Jaiswal (Live)',
          epic: 'XAUUSD',
          lotIndex: 1,
          lotType: 'EDGE_STOP',
          orderStatus: 'FILLED',
          direction: 'BUY',
          size: 0.1, // Q_filled = 0.10 while Q_intended = 0.23 and Q_remaining = 0 (mismatch!)
          intendedSize: 0.23,
          filledSize: 0.1,
          remainingWorkingSize: 0,
          entryPrice: 3898.99,
          currentPrice: 3901.0,
          marginPct: 0.5,
          sl: 3880.0,
          tp: 3930.0,
          unrealizedPnl: 2.01,
          openTime: new Date().toISOString(),
          origin: 'AUTO',
          ownershipCategory: 'YOUTRA_AUTO',
          provenance: 'LIVE_CAPITAL_API',
          waveId: 'wave-r6-partial',
          leg: 'LEG1',
        },
      ],
      lastBrokerReconciliationAt: new Date().toISOString(),
      brokerOrdersSyncHealthy: true,
      clearAutoDealRegistry: true,
    });
    registerAutonomousDeal({
      dealId: 'pos-partial-leg1',
      epic: 'XAUUSD',
      waveId: 'wave-r6-partial',
      leg: 'LEG1',
      direction: 'BUY',
      dealReference: 'ref-r6-leg1',
      orderId: 'ord-r6-leg1',
      provenance: 'LIVE_CAPITAL_API',
    });

    waveStates.XAUUSD = {
      ...waveStates.XAUUSD,
      waveId: 'wave-r6-partial',
      direction: 'BUY',
      state: 'BUY1_PENDING',
      setupBrickIndex: 1010,
      frozenBrickSize: 14.14,
      leg1SetupPrice: 3898.99,
      leg1OrderId: 'ord-r6-leg1',
      leg1PositionId: null,
      leg1ActualEntryPrice: 0,
      leg1TargetTp: 3927.27,
      leg1Status: 'PENDING',
      leg2MidpointPrice: 3891.92,
      leg2OrderId: null,
      leg2PositionId: null,
      leg2ActualEntryPrice: 0,
      leg2TargetTp: 3927.27,
      leg2Status: 'NONE',
      leg2PlannedQty: 0.23,
      reversalExitPrice: 3870.71,
      plannedRiskUsd: 12.5,
      updatedAt: new Date().toISOString(),
    };

    await reconcileWaveStateAndEvaluateConfirmedBricks(symbolsState.XAUUSD, false);
    assert(
      waveStates.XAUUSD.state === 'MANUAL_REVIEW_REQUIRED',
      `R6: Quantity conservation mismatch (0.10 filled + 0 remaining != 0.23 intended) halts wave in MANUAL_REVIEW_REQUIRED (got ${waveStates.XAUUSD.state})`
    );
    assert(
      waveStates.XAUUSD.leg2OrderId === null && waveStates.XAUUSD.leg2Status === 'NONE',
      'R6: Leg 2 is never submitted when Leg 1 violates quantity conservation'
    );
    console.log('  PASS: R6 verified.\n');

    // =========================================================================
    // R7: Independent two-leg confirmation (Leg 2 gets orderId only after Leg 1 FILLED + Leg 2 submitted)
    // =========================================================================
    console.log('[R7] Testing independent two-leg confirmation (Leg 1 WORKING -> Leg 2 NONE without orderId)...');
    resetFixtures();
    setTradingTestStateForTest({
      positions: [
        {
          id: 'ord-r7-leg1-working',
          dealId: 'ord-r7-leg1-working',
          accountName: 'Sanjay Jaiswal (Live)',
          epic: 'XAUUSD',
          lotIndex: 1,
          lotType: 'EDGE_STOP',
          orderStatus: 'WORKING',
          direction: 'BUY',
          size: 0.23,
          intendedSize: 0.23,
          filledSize: 0,
          remainingWorkingSize: 0.23,
          entryPrice: 3898.99,
          currentPrice: 3899.5,
          marginPct: 0.5,
          sl: 3870.71,
          tp: 3927.27,
          unrealizedPnl: 0,
          openTime: new Date().toISOString(),
          origin: 'AUTO',
          ownershipCategory: 'YOUTRA_AUTO',
          provenance: 'LIVE_CAPITAL_API',
          waveId: 'wave-r7-twoleg',
          leg: 'LEG1',
        },
      ],
      lastBrokerReconciliationAt: new Date().toISOString(),
      brokerOrdersSyncHealthy: true,
      clearAutoDealRegistry: true,
    });
    registerAutonomousDeal({
      dealId: 'ord-r7-leg1-working',
      epic: 'XAUUSD',
      waveId: 'wave-r7-twoleg',
      leg: 'LEG1',
      direction: 'BUY',
      dealReference: 'ref-r7-leg1',
      orderId: 'ord-r7-leg1-working',
      provenance: 'LIVE_CAPITAL_API',
    });

    waveStates.XAUUSD = {
      ...waveStates.XAUUSD,
      waveId: 'wave-r7-twoleg',
      direction: 'BUY',
      state: 'BUY1_PENDING',
      setupBrickIndex: 1020,
      frozenBrickSize: 14.14,
      leg1SetupPrice: 3898.99,
      leg1OrderId: 'ord-r7-leg1-working',
      leg1PositionId: null,
      leg1ActualEntryPrice: 0,
      leg1TargetTp: 3927.27,
      leg1Status: 'PENDING',
      leg2MidpointPrice: 3891.92,
      leg2OrderId: null,
      leg2PositionId: null,
      leg2ActualEntryPrice: 0,
      leg2TargetTp: 3927.27,
      leg2Status: 'NONE',
      leg2PlannedQty: 0.23,
      reversalExitPrice: 3870.71,
      plannedRiskUsd: 12.5,
      updatedAt: new Date().toISOString(),
    };

    await reconcileWaveStateAndEvaluateConfirmedBricks(symbolsState.XAUUSD, false);
    assert(waveStates.XAUUSD.state === 'BUY1_PENDING', 'R7: Wave remains BUY1_PENDING while Leg 1 is WORKING');
    assert(waveStates.XAUUSD.leg1Status === 'PENDING', 'R7: Leg 1 status remains PENDING');
    assert(waveStates.XAUUSD.leg2OrderId === null, 'R7: Leg 2 has NO order ID while Leg 1 is still WORKING');
    assert(waveStates.XAUUSD.leg2Status === 'NONE', 'R7: Leg 2 status remains NONE (standby) until Leg 1 fills');
    console.log('  PASS: R7 verified.\n');

    // =========================================================================
    // R8: Manual and unknown position protection (no heuristic adoption)
    // =========================================================================
    console.log('[R8] Testing manual and UNKNOWN position protection against heuristic wave adoption...');
    resetFixtures();
    setTradingTestStateForTest({
      positions: [
        {
          id: 'pos-unrecognized-gold-1',
          dealId: 'pos-unrecognized-gold-1',
          accountName: 'Sanjay Jaiswal (Live)',
          epic: 'XAUUSD',
          lotIndex: 0,
          lotType: 'MANUAL_POSITION',
          orderStatus: 'FILLED',
          direction: 'BUY',
          size: 0.23, // Exact same epic, direction, and size as active wave!
          entryPrice: 3898.99,
          currentPrice: 3902.0,
          marginPct: 0.5,
          sl: 3870.71,
          tp: 3927.27,
          unrealizedPnl: 0.69,
          openTime: new Date().toISOString(),
          origin: 'UNKNOWN',
          ownershipCategory: 'UNVERIFIED_OWNERSHIP_RECONCILIATION_REQUIRED',
          provenance: 'LIVE_CAPITAL_API',
          leg: 'MANUAL',
          waveId: null,
        },
      ],
      lastBrokerReconciliationAt: new Date().toISOString(),
      brokerOrdersSyncHealthy: true,
      clearAutoDealRegistry: true,
    });

    waveStates.XAUUSD = {
      ...waveStates.XAUUSD,
      waveId: 'wave-r8-no-adopt',
      direction: 'BUY',
      state: 'BUY1_PENDING',
      leg1OrderId: 'ord-r8-missing',
      leg1PositionId: null,
      leg1Status: 'PENDING',
      leg2OrderId: null,
      leg2PositionId: null,
      leg2Status: 'NONE',
      leg2PlannedQty: 0.23,
    };

    setMockTransportHook(async req => {
      if (req.endpoint.startsWith('/history/activity')) {
        return { ok: true, status: 200, data: { activities: [] } };
      }
      return { ok: true, status: 200, data: {} };
    });

    await reconcileWaveStateAndEvaluateConfirmedBricks(symbolsState.XAUUSD, false);
    const snapR8 = getTradingTestSnapshotForTest();
    assert(
      waveStates.XAUUSD.leg1PositionId === null,
      'R8: Unrecognized position is NEVER adopted by active autonomous wave even when epic, direction, and size match'
    );
    assert(
      !snapR8.autoDealRegistry['pos-unrecognized-gold-1'],
      'R8: Unrecognized position is NEVER added to autoDealRegistry'
    );
    const unknownPosAfter = snapR8.positions.find(p => p.dealId === 'pos-unrecognized-gold-1');
    assert(
      unknownPosAfter?.origin === 'UNKNOWN' &&
        unknownPosAfter?.ownershipCategory === 'UNVERIFIED_OWNERSHIP_RECONCILIATION_REQUIRED',
      'R8: Unrecognized position retains origin=UNKNOWN and ownershipCategory=UNVERIFIED_OWNERSHIP_RECONCILIATION_REQUIRED'
    );

    const riskCheckR8 = getManualRiskAndUnprotectedState();
    assert(
      riskCheckR8.unprotectedManualExposure === true &&
        riskCheckR8.unprotectedManualPositions.some(u => u.dealId === 'pos-unrecognized-gold-1'),
      'R8: Unrecognized position blocks autonomous exposure via getManualRiskAndUnprotectedState'
    );
    console.log('  PASS: R8 verified.\n');

    // =========================================================================
    // R9: Strategy configuration preservation across restart
    // =========================================================================
    console.log('[R9] Testing exact preservation of all 5 instrument strategy configurations across restart...');
    const r9CustomState = JSON.parse(prodStateBefore);
    // Isolated fixture: simulate a deliberate user-selected ETHUSD divisor of 10.
    // Production live_station_state.json remains unchanged at the default value of 5.
    r9CustomState.symbolConfigs.ETHUSD.atrDiv = 10;
    if (r9CustomState.renkoCheckpoints?.ETHUSD?.CAPITAL) {
      r9CustomState.renkoCheckpoints.ETHUSD.CAPITAL.atrDiv = 10;
    }
    fs.writeFileSync(tempStateFile, JSON.stringify(r9CustomState), 'utf8');
    reloadPersistentStateForTest();

    assert(symbolsState.ETHUSD.config.atrDiv === 10, `R9: deliberately selected ETHUSD atrDiv === 10 survives restart (got ${symbolsState.ETHUSD.config.atrDiv})`);
    assert(symbolsState.XAUUSD.config.atrDiv === 5, 'R9: XAUUSD atrDiv === 5 preserved');
    assert(symbolsState.US100.config.atrDiv === 5, 'R9: US100 atrDiv === 5 preserved');
    assert(symbolsState.BTCUSD.config.atrDiv === 5, 'R9: BTCUSD atrDiv === 5 preserved');
    assert(symbolsState.USOIL.config.atrDiv === 5, 'R9: USOIL atrDiv === 5 preserved');
    assert(
      symbolsState.US100.config.entryMode === 'first_crossover',
      `R9: US100 entryMode === 'first_crossover' preserved (got ${symbolsState.US100.config.entryMode})`
    );
    assert(symbolsState.XAUUSD.config.entryMode === 'while_holds', 'R9: XAUUSD entryMode === while_holds preserved');
    assert(symbolsState.ETHUSD.config.entryMode === 'while_holds', 'R9: ETHUSD entryMode === while_holds preserved');
    for (const ep of ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'] as const) {
      assert(symbolsState[ep].config.autoMode === false, `R9: ${ep} autoMode === false (MANUAL) preserved`);
      assert(symbolsState[ep].config.stFactor === 2.1, `R9: ${ep} stFactor === 2.1 preserved`);
      assert(symbolsState[ep].config.greenBuy === 2 && symbolsState[ep].config.redSell === 2, `R9: ${ep} 2-brick entry rule preserved`);
      assert(symbolsState[ep].config.redExit === 1 && symbolsState[ep].config.greenCover === 1, `R9: ${ep} 1-brick exit rule preserved`);
    }
    console.log('  PASS: R9 verified.\n');

    // =========================================================================
    // R10: Complete manual chart trading lifecycle using mocks
    // =========================================================================
    console.log('[R10] Testing complete manual chart trading lifecycle (MARKET, LIMIT, modify, SL/TP, cancel, close)...');
    resetFixtures();
    let seq = 100;
    let mockBrokerPositions: Array<{
      dealId: string;
      epic: string;
      direction: 'BUY' | 'SELL';
      size: number;
      level: number;
      stopLevel?: number | null;
      profitLevel?: number | null;
    }> = [];
    let mockBrokerWorkingOrders: Array<{
      dealId: string;
      epic: string;
      direction: 'BUY' | 'SELL';
      orderSize: number;
      orderLevel: number;
      stopLevel?: number | null;
      profitLevel?: number | null;
    }> = [];

    setMockTransportHook(async req => {
      const parsedBody = typeof req.body === 'string' && req.body.trim() ? JSON.parse(req.body) : req.body;
      if (req.method === 'POST' && req.endpoint === '/session') {
        return {
          ok: true,
          status: 200,
          data: { currentAccountId: '199818912450303172' },
          headers: { CST: 'live-cst-review', 'X-SECURITY-TOKEN': 'live-sec-review' },
        };
      }
      if (req.method === 'GET' && req.endpoint === '/accounts') {
        return {
          ok: true,
          status: 200,
          data: {
            accounts: [
              {
                accountId: '199818912450303172',
                accountName: 'Sanjay Jaiswal (Live)',
                accountType: 'LIVE',
                currency: 'USD',
                balance: { deposit: 2500, balance: 2500, available: 2000 },
              },
            ],
          },
        };
      }
      if (req.method === 'GET' && req.endpoint.startsWith('/positions')) {
        return {
          ok: true,
          status: 200,
          data: {
            positions: mockBrokerPositions.map(p => ({
              position: {
                dealId: p.dealId,
                direction: p.direction,
                size: p.size,
                level: p.level,
                stopLevel: p.stopLevel ?? null,
                profitLevel: p.profitLevel ?? null,
              },
              market: { epic: p.epic },
            })),
          },
        };
      }
      if (req.method === 'GET' && req.endpoint.startsWith('/workingorders')) {
        return {
          ok: true,
          status: 200,
          data: {
            workingOrders: mockBrokerWorkingOrders.map(w => ({
              workingOrderData: {
                dealId: w.dealId,
                epic: w.epic,
                direction: w.direction,
                orderSize: w.orderSize,
                orderLevel: w.orderLevel,
                stopLevel: w.stopLevel ?? null,
                profitLevel: w.profitLevel ?? null,
              },
              marketData: { epic: w.epic },
            })),
          },
        };
      }
      if (req.method === 'POST' && req.endpoint === '/positions') {
        const ref = `REF-MKT-${seq++}`;
        const dealId = `DEAL-${ref}`;
        mockBrokerPositions.push({
          dealId,
          epic: parsedBody.epic || 'GOLD',
          direction: parsedBody.direction || 'BUY',
          size: Number(parsedBody.size || 0.05),
          level: 2999.5,
          stopLevel: parsedBody.stopLevel ?? null,
          profitLevel: parsedBody.profitLevel ?? null,
        });
        return { ok: true, status: 200, data: { dealReference: ref } };
      }
      if (req.method === 'POST' && req.endpoint === '/workingorders') {
        const ref = `REF-LMT-${seq++}`;
        const dealId = `DEAL-${ref}`;
        mockBrokerWorkingOrders.push({
          dealId,
          epic: parsedBody.epic || 'GOLD',
          direction: parsedBody.direction || 'BUY',
          orderSize: Number(parsedBody.size || 0.05),
          orderLevel: Number(parsedBody.level || 2980),
          stopLevel: parsedBody.stopLevel ?? null,
          profitLevel: parsedBody.profitLevel ?? null,
        });
        return { ok: true, status: 200, data: { dealReference: ref } };
      }
      if (req.method === 'PUT' && req.endpoint.startsWith('/positions/')) {
        const id = req.endpoint.replace('/positions/', '');
        const p = mockBrokerPositions.find(x => x.dealId === id);
        if (p) {
          if (parsedBody?.stopLevel !== undefined) p.stopLevel = parsedBody.stopLevel;
          if (parsedBody?.profitLevel !== undefined) p.profitLevel = parsedBody.profitLevel;
        }
        return { ok: true, status: 200, data: { dealReference: `REF-MOD-${seq++}` } };
      }
      if (req.method === 'PUT' && req.endpoint.startsWith('/workingorders/')) {
        const id = req.endpoint.replace('/workingorders/', '');
        const w = mockBrokerWorkingOrders.find(x => x.dealId === id);
        if (w) {
          if (parsedBody?.level !== undefined) w.orderLevel = parsedBody.level;
          if (parsedBody?.stopLevel !== undefined) w.stopLevel = parsedBody.stopLevel;
          if (parsedBody?.profitLevel !== undefined) w.profitLevel = parsedBody.profitLevel;
        }
        return { ok: true, status: 200, data: { dealReference: `REF-WOMOD-${seq++}` } };
      }
      if (req.method === 'DELETE' && req.endpoint.startsWith('/positions/')) {
        const id = req.endpoint.replace('/positions/', '');
        mockBrokerPositions = mockBrokerPositions.filter(x => x.dealId !== id);
        return { ok: true, status: 200, data: { dealReference: `REF-CLS-${seq++}` } };
      }
      if (req.method === 'DELETE' && req.endpoint.startsWith('/workingorders/')) {
        const id = req.endpoint.replace('/workingorders/', '');
        mockBrokerWorkingOrders = mockBrokerWorkingOrders.filter(x => x.dealId !== id);
        return { ok: true, status: 200, data: { dealReference: `REF-CXL-${seq++}` } };
      }
      if (req.method === 'GET' && req.endpoint.startsWith('/confirms/')) {
        const ref = req.endpoint.replace('/confirms/', '');
        return {
          ok: true,
          status: 200,
          data: {
            dealStatus: 'ACCEPTED',
            dealReference: ref,
            affectedDeals: [{ dealId: `DEAL-${ref}` }],
            level: 2999.5,
          },
        };
      }
      return { ok: true, status: 200, data: {} };
    });

    // 1. Submit manual MARKET order
    const mktRes = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: authHeaders,
      body: {
        epic: 'XAUUSD',
        direction: 'BUY',
        orderType: 'MARKET',
        size: 0.05,
        stopLoss: 2985.0,
        takeProfit: 3025.0,
        confirmed: true,
        idempotencyKey: 'r10-mkt-1',
      },
    });
    assert(mktRes.status === 200 && mktRes.data.success === true, 'R10: Manual MARKET order confirmed');
    const mktDealId = mktRes.data.order?.dealId;
    assert(Boolean(mktDealId), 'R10: Manual MARKET order returned dealId');

    // 2. Submit manual LIMIT order
    const lmtRes = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: authHeaders,
      body: {
        epic: 'XAUUSD',
        direction: 'BUY',
        orderType: 'LIMIT',
        size: 0.05,
        limitPrice: 2980.0,
        stopLoss: 2965.0,
        takeProfit: 3015.0,
        confirmed: true,
        idempotencyKey: 'r10-lmt-1',
      },
    });
    assert(lmtRes.status === 200 && lmtRes.data.success === true, 'R10: Manual LIMIT order confirmed');
    const lmtDealId = lmtRes.data.order?.dealId;
    assert(Boolean(lmtDealId), 'R10: Manual LIMIT order returned dealId');

    const snapR10Open = getTradingTestSnapshotForTest();
    const mktPos = snapR10Open.positions.find(p => p.dealId === mktDealId);
    const lmtPos = snapR10Open.positions.find(p => p.dealId === lmtDealId);
    assert(
      mktPos?.origin === 'MANUAL' &&
        mktPos?.ownershipCategory === 'YOUTRA_MANUAL' &&
        mktPos?.provenance === 'LIVE_CAPITAL_API',
      'R10: Manual MARKET position has YOUTRA_MANUAL ownership and LIVE_CAPITAL_API provenance'
    );
    assert(
      lmtPos?.origin === 'MANUAL' &&
        lmtPos?.ownershipCategory === 'YOUTRA_MANUAL' &&
        lmtPos?.provenance === 'LIVE_CAPITAL_API',
      'R10: Manual LIMIT order has YOUTRA_MANUAL ownership and LIVE_CAPITAL_API provenance'
    );

    // 3. Modify working LIMIT entry price and SL/TP
    const modLmtRes = await httpJson(baseUrl, 'PUT', `/api/bot/manual-order/${lmtDealId}`, {
      headers: authHeaders,
      body: { limitPrice: 2978.5, stopLoss: 2963.5, takeProfit: 3018.0, confirmed: true, idempotencyKey: 'r10-mod-lmt' },
    });
    assert(
      modLmtRes.status === 200 && modLmtRes.data.success === true,
      `R10: Manual working LIMIT modification succeeded (got ${modLmtRes.status}: ${JSON.stringify(modLmtRes.data)})`
    );

    // 4. Modify open MARKET position SL/TP independently
    const modPosRes = await httpJson(baseUrl, 'PUT', `/api/bot/manual-order/${mktDealId}`, {
      headers: authHeaders,
      body: { stopLoss: 2986.0, takeProfit: 3028.0, confirmed: true, idempotencyKey: 'r10-mod-pos' },
    });
    assert(
      modPosRes.status === 200 && modPosRes.data.success === true,
      `R10: Manual open position SL/TP modification succeeded (got ${modPosRes.status}: ${JSON.stringify(modPosRes.data)})`
    );

    // 5. Cancel working LIMIT order
    const cancelRes = await httpJson(baseUrl, 'DELETE', `/api/bot/positions/${lmtDealId}`, {
      headers: authHeaders,
      body: { confirmed: true, riskReducing: true, idempotencyKey: 'r10-cancel-lmt' },
    });
    assert(cancelRes.status === 200 && cancelRes.data.success === true, 'R10: Manual working LIMIT order cancellation succeeded');

    // 6. Close open MARKET position
    const closeRes = await httpJson(baseUrl, 'DELETE', `/api/bot/positions/${mktDealId}`, {
      headers: authHeaders,
      body: { confirmed: true, riskReducing: true, idempotencyKey: 'r10-close-mkt' },
    });
    assert(closeRes.status === 200 && closeRes.data.success === true, 'R10: Manual open position closure succeeded');
    console.log('  PASS: R10 verified.\n');

    // =========================================================================
    // R11: Structural test-environment isolation verification
    // =========================================================================
    console.log('[R11] Verifying structural test-environment isolation...');
    assert(isTradingWorkerEnabled() === false, 'R11: Autonomous trading worker is disabled');
    assert(
      (securityStore as any).adapter instanceof InProcessTestStoreAdapter,
      'R11: SecurityStore uses InProcessTestStoreAdapter (isolated from production Firestore)'
    );
    assert(!process.env.CAPITAL_API_KEY && !process.env.CAPITAL_PASSWORD, 'R11: Production broker credentials absent in test runner');

    let externalFetchRejected = false;
    try {
      await fetch('https://api-capital.backend-capital.com/api/v1/session');
    } catch (e: any) {
      if (String(e?.message || '').includes('EXTERNAL_NETWORK_BLOCKED_IN_ISOLATED_TEST')) {
        externalFetchRejected = true;
      }
    }
    assert(externalFetchRejected === true, 'R11: Direct external Capital.com fetch is structurally blocked');

    const prodStateAfterNow = fs.readFileSync(prodStateFile, 'utf8');
    assert(
      sha256Hex(prodStateAfterNow) === prodStateHashBefore,
      'R11: Production live_station_state.json is byte-for-byte untouched by test execution'
    );
    console.log('  PASS: R11 verified.\n');

    // =========================================================================
    // R12: Broker sync outage preservation (positions & working orders preserved)
    // =========================================================================
    console.log('[R12] Testing broker sync outage preservation (/positions or /workingorders failure)...');
    resetFixtures();
    setTradingTestStateForTest({
      positions: [
        {
          id: 'pos-preserve-1',
          dealId: 'pos-preserve-1',
          accountName: 'Sanjay Jaiswal (Live)',
          epic: 'XAUUSD',
          lotIndex: 0,
          lotType: 'MANUAL_POSITION',
          orderStatus: 'FILLED',
          direction: 'BUY',
          size: 0.15,
          entryPrice: 2999.5,
          currentPrice: 3005.0,
          marginPct: 0.5,
          sl: 2980.0,
          tp: 3040.0,
          unrealizedPnl: 0.82,
          openTime: new Date().toISOString(),
          origin: 'MANUAL',
          ownershipCategory: 'YOUTRA_MANUAL',
          provenance: 'LIVE_CAPITAL_API',
          leg: 'MANUAL',
          waveId: null,
        },
      ],
      brokerOrdersSyncHealthy: true,
    });

    setMockTransportHook(async req => {
      if (req.endpoint === '/accounts') {
        return {
          ok: true,
          status: 200,
          data: {
            accounts: [
              {
                accountId: '199818912450303172',
                accountType: 'LIVE',
                currency: 'USD',
                balance: { balance: 2500, deposit: 2500, profitLoss: 0, available: 2000 },
              },
            ],
          },
        };
      }
      if (req.endpoint.startsWith('/positions') || req.endpoint.startsWith('/workingorders')) {
        // Simulate HTTP 503 broker outage on /positions and /workingorders
        return { ok: false, status: 503, data: { errorCode: 'error.service.unavailable' } };
      }
      return { ok: true, status: 200, data: {} };
    });

    await syncCapitalBrokerState();
    const snapR12 = getTradingTestSnapshotForTest();
    assert(
      snapR12.lastBrokerOrdersSyncHealthy === false,
      'R12: Broker sync outage marks lastBrokerOrdersSyncHealthy = false'
    );
    assert(
      snapR12.positions.length === 1 && snapR12.positions[0].dealId === 'pos-preserve-1',
      'R12: Existing positions are preserved in memory during broker /positions outage (never wiped)'
    );
    console.log('  PASS: R12 verified.\n');

    console.log('================================================================================');
    console.log(' ALL 12 REGRESSION TEST SUITES (R1 - R12) PASSED WITH ZERO EXTERNAL CALLS       ');
    console.log('================================================================================');
  } finally {
    globalThis.fetch = origGlobalFetch;
    setMockTransportHook(null);
    setStateFilePathForTest(prodStateFile);
    reloadPersistentStateForTest();
    server.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

runRemediationSuite().catch(err => {
  console.error('\n[FATAL TEST FAILURE]', err);
  process.exit(1);
});
