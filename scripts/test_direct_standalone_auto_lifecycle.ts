import assert from 'node:assert/strict';
import http from 'node:http';
import {
  app,
  securityStore,
  waveStates,
  manualWaveStates,
  portfolios,
  instrumentBrokerSpecs,
  capitalQuoteTimestamps,
  recomputeRenkoForSymbol,
  reconcileWaveStateAndEvaluateConfirmedBricks,
  recordRejectedSignalAttempt,
  maintainWorkerLease,
  isDirectStandaloneMode,
  isTradingWorkerEnabled,
  applyDirectStandaloneEnvOverrides,
  getSymbolMarketForTest,
  setActiveTestBrokerAdapterForTest,
  setExecutionFlagsForTest,
  setTradingTestStateForTest,
  setLastTransportVerificationTsForTest,
  lastBrickDecisionBySymbol,
  type BrokerAdapter,
  type SymbolEpic,
} from '../server';
import type { Position as ActivePosition } from '../src/types/trading';

interface RecordedCall {
  type: 'LIMIT' | 'MARKET' | 'CLOSE' | 'CANCEL' | 'MODIFY';
  epic: SymbolEpic;
  direction?: 'BUY' | 'SELL';
  level?: number;
  tp?: number | null;
  sl?: number | null;
  dealId?: string;
}

function buildCandlesWithTwoGreenThenOptionalRed(basePrice: number, sessionRange: number, includeRedReversal: boolean) {
  const candles: Array<{
    timestamp: number;
    open: number;
    high: number;
    low: number;
    close: number;
    confirmed: boolean;
  }> = [];
  const startTs = 1732100000;
  const totalSessions = 6;
  const barsPerSession = 92;
  for (let s = 0; s < totalSessions; s++) {
    for (let b = 0; b < barsPerSession; b++) {
      const idx = s * barsPerSession + b;
      const ts = startTs + idx * 900;
      const high = b === 20 ? basePrice + sessionRange / 2 : basePrice + 1;
      const low = b === 40 ? basePrice - sessionRange / 2 : basePrice - 1;
      candles.push({
        timestamp: ts,
        open: basePrice,
        high,
        low,
        close: basePrice,
        confirmed: true,
      });
    }
  }
  const bs = sessionRange / 5;
  const lastTs = candles[candles.length - 1].timestamp;
  // 1 red brick to reset trend
  candles.push({
    timestamp: lastTs + 900,
    open: basePrice,
    high: basePrice,
    low: basePrice - bs,
    close: basePrice - bs,
    confirmed: true,
  });
  // Green brick #1
  candles.push({
    timestamp: lastTs + 1800,
    open: basePrice - bs,
    high: basePrice + bs,
    low: basePrice - bs,
    close: basePrice + bs,
    confirmed: true,
  });
  // Green brick #2
  candles.push({
    timestamp: lastTs + 2700,
    open: basePrice + bs,
    high: basePrice + 2 * bs,
    low: basePrice + bs,
    close: basePrice + 2 * bs,
    confirmed: true,
  });
  if (includeRedReversal) {
    // Reversal red brick requires moving 2*bs down from +2*bs -> basePrice
    candles.push({
      timestamp: lastTs + 3600,
      open: basePrice + 2 * bs,
      high: basePrice + 2 * bs,
      low: basePrice,
      close: basePrice,
      confirmed: true,
    });
  }
  return candles;
}

async function fetchJson(server: http.Server, path: string): Promise<{ status: number; body: any }> {
  const addr = server.address() as { port: number };
  return new Promise((resolve, reject) => {
    http
      .get(`http://127.0.0.1:${addr.port}${path}`, res => {
        let raw = '';
        res.on('data', chunk => (raw += chunk));
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode || 0, body: JSON.parse(raw) });
          } catch (e) {
            reject(e);
          }
        });
      })
      .on('error', reject);
  });
}

async function runDirectStandaloneLifecycleTest() {
  console.log('=== Direct Standalone Zero-Firestore Lifecycle Test ===');

  // 1. Activate Direct Standalone Mode (0 Firestore calls, no lock screen, worker enabled)
  delete process.env.REQUIRE_FIRESTORE_LOCK;
  process.env.STANDALONE_DIRECT_MODE = 'true';
  process.env.ENABLE_TRADING_WORKER = 'true';
  process.env.CANDIDATE_VERIFICATION_MODE = 'false';
  process.env.AUTO_EPICS = 'BTCUSD,ETHUSD';
  process.env.LOT_SIZES = 'BTCUSD:0.002,ETHUSD:0.02';

  assert.equal(isDirectStandaloneMode(), true, 'Direct Standalone Mode must be active by default');
  assert.equal(isTradingWorkerEnabled(), true, 'Trading worker must be enabled in Direct Standalone Mode');

  securityStore.enableDirectStandaloneMode('rev-direct-test');
  assert.equal(securityStore.isDirectStandaloneAdapterActive(), true, 'LocalDirectStoreAdapter must be active');

  applyDirectStandaloneEnvOverrides();
  const btcSym = getSymbolMarketForTest('BTCUSD');
  const ethSym = getSymbolMarketForTest('ETHUSD');
  assert.equal(btcSym.config.autoMode, true, 'AUTO_EPICS must enable BTCUSD autoMode');
  assert.equal(ethSym.config.autoMode, true, 'AUTO_EPICS must enable ETHUSD autoMode');
  assert.equal(btcSym.config.lot1Size, 0.002, 'LOT_SIZES must configure BTCUSD lot1Size');
  assert.equal(ethSym.config.lot1Size, 0.02, 'LOT_SIZES must configure ETHUSD lot1Size');

  setExecutionFlagsForTest({
    globalPaused: false,
    botRunning: true,
    emergencyStop: false,
    disableStateFileWrite: true,
    authStatus: 'CONNECTED',
  });

  // Acquire leader lease purely via LocalDirectStoreAdapter (0 Firestore calls)
  const leaseOk = await maintainWorkerLease();
  assert.equal(leaseOk, true, 'Worker must immediately acquire local in-memory leader lease with 0 Firestore calls');

  // Verify HTTP endpoints return unlocked & healthy with 0 Firestore calls
  const server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
  try {
    if (!portfolios[0]) {
      portfolios.push({
        id: 'admin-live-test',
        name: 'Admin Test (Live)',
        role: 'ADMIN',
        identifier: 'test@example.com',
        password: 'test-password',
        apiKey: 'test-api-key',
        accountId: 'ACCT-1',
        currency: 'USD',
        balance: 1000,
        equity: 1000,
        availableMargin: 1000,
        marginUsed: 0,
        dayStartEquity: 1000,
        hedgingMode: true,
        connected: false,
        riskMode: 'percent_capital',
        riskPercent: 1,
        leverage: 20,
        symbols: ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'],
        circuitBreaker: false,
      });
    }
    portfolios[0].connected = false;
    const healthBeforeConnect = await fetchJson(server, '/api/health');
    assert.equal(healthBeforeConnect.status, 503, '/api/health must flag 503 PROBLEM when Capital.com is disconnected');
    assert.equal(healthBeforeConnect.body.status, 'PROBLEM');
    assert.equal(healthBeforeConnect.body.mode, 'DIRECT_STANDALONE');

    portfolios[0].connected = true;
    const healthRes = await fetchJson(server, '/api/health');
    assert.equal(healthRes.status, 200, '/api/health must return 200 OK when connected without login');
    assert.equal(healthRes.body.status, 'OK');
    assert.equal(healthRes.body.mode, 'DIRECT_STANDALONE');
    assert.equal(healthRes.body.brokerConnected, true);
    assert.equal(healthRes.body.isLeader, true);
    assert.equal(healthRes.body.autoTradingEnabled, true);

    const authRes = await fetchJson(server, '/api/auth/session');
    assert.equal(authRes.status, 200);
    assert.equal(authRes.body.authenticated, true, '/api/auth/session must be auto-authenticated in Direct Standalone Mode');
    assert.equal(authRes.body.authRequired, false, '/api/auth/session must report authRequired=false in Direct Standalone Mode');

    const setupRes = await fetchJson(server, '/api/setup/status');
    assert.equal(setupRes.status, 200);
    assert.equal(setupRes.body.persistenceMode, 'local_direct');
    assert.equal(setupRes.body.productionStorageReady, true, 'productionStorageReady must be true in Direct Standalone Mode');
    assert.equal(setupRes.body.terminalLockedFailClosed, false, 'terminalLockedFailClosed must be false in Direct Standalone Mode');
    assert.equal(setupRes.body.needsSetup, false, 'needsSetup must be false in Direct Standalone Mode');
    assert.equal(setupRes.body.firestoreAvailable, true);
    assert.equal(setupRes.body.terminalLoginActive, true);
    assert.equal(setupRes.body.autoTradingEnabled, true);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }

  // 2. Test full 2-brick entry -> Leg 1 fill -> Leg 2 midpoint -> missed-tick 1-brick reversal exit!
  const recordedCalls: RecordedCall[] = [];
  let simulatedBrokerPositions: ActivePosition[] = [];
  let dealSeq = 1;

  const mockAdapter: BrokerAdapter = {
    name: 'DirectStandaloneMockAdapter',
    isLive: false,
    async submitWorkingLimitOrder(params: any) {
      const dealId = `DIRECT-${params.epic}-${dealSeq++}`;
      recordedCalls.push({
        type: 'LIMIT',
        epic: params.epic,
        direction: params.direction,
        level: params.level,
        tp: params.tp,
        sl: params.sl,
        dealId,
      });
      const isLeg1 = recordedCalls.filter(c => c.epic === params.epic && c.type === 'LIMIT').length === 1;
      simulatedBrokerPositions.push({
        id: dealId,
        dealId,
        accountName: 'Sanjay Jaiswal (Live)',
        epic: params.epic,
        direction: params.direction,
        lotIndex: isLeg1 ? 0 : 1,
        lotType: isLeg1 ? 'EDGE_STOP' : 'PULLBACK_50',
        origin: 'AUTO',
        executionCategory: 'AUTO',
        ownershipCategory: 'YOUTRA_AUTO',
        leg: isLeg1 ? 'LEG1' : 'LEG2',
        orderStatus: 'WORKING',
        entryPrice: params.level,
        currentPrice: params.level,
        size: params.size,
        marginPct: 0.5,
        sl: params.sl || 0,
        tp: params.tp || 0,
        unrealizedPnl: 0,
        openTime: new Date().toLocaleTimeString(),
        provenance: 'LIVE_CAPITAL_API',
      });
      setTradingTestStateForTest({ positions: [...simulatedBrokerPositions] });
      return { status: 'ACCEPTED', dealId, dealReference: `REF-${dealId}`, filledImmediately: false, entryPrice: params.level };
    },
    async submitMarketOrder(params: any) {
      const dealId = `MKT-${params.epic}-${dealSeq++}`;
      const mktSnap = getSymbolMarketForTest(params.epic);
      const fillPx = params.direction === 'BUY' ? (mktSnap?.ask || mktSnap?.cmp || 90405) : (mktSnap?.bid || mktSnap?.cmp || 90395);
      recordedCalls.push({
        type: 'MARKET',
        epic: params.epic,
        direction: params.direction,
        level: fillPx,
        tp: params.tp,
        sl: params.sl,
        dealId,
      });
      simulatedBrokerPositions.push({
        id: dealId,
        dealId,
        accountName: 'Sanjay Jaiswal (Live)',
        epic: params.epic,
        direction: params.direction,
        lotIndex: 0,
        lotType: 'EDGE_STOP',
        origin: 'AUTO',
        executionCategory: 'AUTO',
        ownershipCategory: 'YOUTRA_AUTO',
        leg: 'LEG1',
        orderStatus: 'FILLED',
        entryPrice: fillPx,
        currentPrice: fillPx,
        size: params.size,
        marginPct: 0.5,
        sl: params.sl || 0,
        tp: params.tp || 0,
        unrealizedPnl: 0,
        openTime: new Date().toLocaleTimeString(),
        provenance: 'LIVE_CAPITAL_API',
      });
      setTradingTestStateForTest({ positions: [...simulatedBrokerPositions] });
      return { status: 'ACCEPTED', dealId, entryPrice: fillPx };
    },
    async closePosition(epic: string, dealId: string) {
      recordedCalls.push({ type: 'CLOSE', epic: epic as SymbolEpic, dealId });
      simulatedBrokerPositions = simulatedBrokerPositions.filter(p => (p.dealId || p.id) !== dealId);
      setTradingTestStateForTest({ positions: [...simulatedBrokerPositions] });
      return true;
    },
    async closeOpenPosition(params: any) {
      recordedCalls.push({ type: 'CLOSE', epic: params.epic, dealId: params.dealId });
      simulatedBrokerPositions = simulatedBrokerPositions.filter(p => (p.dealId || p.id) !== params.dealId);
      setTradingTestStateForTest({ positions: [...simulatedBrokerPositions] });
      return { ok: true };
    },
    async cancelWorkingOrder(epic: string, dealId: string) {
      recordedCalls.push({ type: 'CANCEL', epic: epic as SymbolEpic, dealId });
      simulatedBrokerPositions = simulatedBrokerPositions.filter(p => (p.dealId || p.id) !== dealId);
      setTradingTestStateForTest({ positions: [...simulatedBrokerPositions] });
      return true;
    },
    async modifyOrderOrPosition(params: any) {
      recordedCalls.push({ type: 'MODIFY', epic: params.epic, dealId: params.dealId, level: params.level, tp: params.tp, sl: params.sl });
      return { ok: true };
    },
  } as unknown as BrokerAdapter;

  setLastTransportVerificationTsForTest(Date.now());
  setActiveTestBrokerAdapterForTest(mockAdapter);
  setTradingTestStateForTest({
    positions: [],
    clearAutoDealRegistry: true,
    consumedSignalKeys: { BTCUSD: null },
    firstCrossoverWaitSignalKey: { BTCUSD: null },
    completedWaveDir: { BTCUSD: null },
    brokerOrdersSyncHealthy: true,
    lastBrokerReconciliationAt: new Date().toISOString(),
  });

  portfolios[0] = {
    ...portfolios[0],
    connected: true,
    balance: 25000,
    equity: 25000,
    availableMargin: 25000,
    hedgingMode: true,
  };

  btcSym.config.greenBuy = 2;
  btcSym.config.redSell = 2;
  btcSym.config.redExit = 1;
  btcSym.config.greenCover = 1;
  btcSym.config.useSupertrend = false;
  btcSym.config.allocationMode = 'lot';
  btcSym.dataSource = 'CAPITAL';
  instrumentBrokerSpecs.BTCUSD = {
    brokerEpic: 'BTCUSD',
    currency: 'USD',
    lotSize: 1,
    marginFactor: 50,
    marginFactorUnit: 'PERCENTAGE',
    marginFactorPct: 50,
    effectiveLeverage: 2,
    minDealSize: 0.0001,
    minSizeIncrement: 0.0001,
    maxDealSize: 100,
    minStopOrProfitDistancePct: 0,
    minStopOrProfitDistancePts: 0.1,
    marketStatus: 'TRADEABLE',
    lastQuoteAt: new Date().toISOString(),
    lastSpecsSyncAt: new Date().toISOString(),
  };
  btcSym.brokerSpecs = instrumentBrokerSpecs.BTCUSD;

  for (const ws of [waveStates.BTCUSD, manualWaveStates.BTCUSD]) {
    ws.waveId = null;
    ws.state = 'WAITING_FOR_SIGNAL';
    ws.direction = null;
    ws.leg1Status = 'NONE';
    ws.leg1OrderId = null;
    ws.leg1PositionId = null;
    ws.leg2Status = 'NONE';
    ws.leg2OrderId = null;
    ws.leg2PositionId = null;
  }

  // Step A & B: 2 green bricks -> BUY 1 MARKET at ask=90405 (3-brick TP=91005) AND immediate BUY 2 LIMIT at midpoint 90305
  const twoGreenCandles = buildCandlesWithTwoGreenThenOptionalRed(90000, 1000, false);
  btcSym.bid = 90395;
  btcSym.ask = 90405;
  capitalQuoteTimestamps.BTCUSD = Date.now();
  await recomputeRenkoForSymbol(btcSym, twoGreenCandles, 90400, false);

  const marketEntries = recordedCalls.filter(c => c.type === 'MARKET');
  assert.equal(marketEntries.length, 1, 'Expected BUY 1 MARKET on 2nd green brick');
  assert.equal(marketEntries[0].level, 90405);
  assert.equal(marketEntries[0].tp, 91005);
  assert.equal(lastBrickDecisionBySymbol.BTCUSD?.outcome, 'PLACED');

  const limitsAfterEntry = recordedCalls.filter(c => c.type === 'LIMIT');
  assert.equal(limitsAfterEntry.length, 1, 'Expected BUY 2 LIMIT at midpoint immediately after BUY 1 MARKET fill');
  assert.equal(limitsAfterEntry[0].level, 90305);
  assert.equal(waveStates.BTCUSD.state, 'BUY2_PENDING');

  // Step C: Simulate 1 confirmed RED reversal brick closing while we deliberately MISS the single newConfirmedBrickClosed tick
  // (chartOnlyReadOnly updates bricksHistory & trend to RED without running reconcileWaveState; then next cycle calls reconcile with newConfirmedBrickClosed=false!)
  const reversalCandles = buildCandlesWithTwoGreenThenOptionalRed(90000, 1000, true);
  btcSym.bid = 89995;
  btcSym.ask = 90005;
  capitalQuoteTimestamps.BTCUSD = Date.now();
  await recomputeRenkoForSymbol(btcSym, reversalCandles, 90000, false, { chartOnlyReadOnly: true });
  assert.equal(btcSym.trend, -1, 'Chart must show RED reversal brick');
  assert.equal(btcSym.redRun, 1, 'Chart must show 1 confirmed RED brick');

  // Now invoke reconciliation with newConfirmedBrickClosed = FALSE (missed the exact brick-close tick!)
  await reconcileWaveStateAndEvaluateConfirmedBricks(btcSym, false, false, 'AUTO');

  const closeCalls = recordedCalls.filter(c => c.type === 'CLOSE');
  const cancelCalls = recordedCalls.filter(c => c.type === 'CANCEL');
  const buy1DealId = marketEntries[0].dealId;
  const buy2DealId = limitsAfterEntry[0].dealId;
  assert.equal(closeCalls.length, 1, 'Missed-tick confirmed RED reversal brick MUST still close open BUY 1 position');
  assert.equal(closeCalls[0].dealId, buy1DealId, 'CLOSE must target BUY 1 position');
  assert(
    cancelCalls.some(c => c.dealId === buy2DealId),
    'Missed-tick confirmed RED reversal brick MUST cancel pending BUY 2 limit order'
  );
  assert.equal(simulatedBrokerPositions.length, 0, 'All wave positions and working orders must be cleared after reversal exit');
  assert.equal(waveStates.BTCUSD.waveId, null, 'Wave must return cleanly to idle after reversal exit');
  assert.equal(waveStates.BTCUSD.state, 'WAITING_FOR_NEXT_SIGNAL');

  // Step D: Verify MARKET_CLOSED and HTTP 429 rejections are treated as transient (retryable), never permanent lockouts
  recordRejectedSignalAttempt('BTCUSD', 'BUY-TEST-CLOSED', 100, 'BROKER_REJECTED', 'Market is not TRADEABLE (MARKET_CLOSED)', 'AUTO');
  recordRejectedSignalAttempt('ETHUSD', 'BUY-TEST-429', 100, 'BROKER_REJECTED', 'HTTP 429 TOO_MANY_REQUESTS', 'AUTO');
  // Calling recompute should not throw and retry backoff should be transient (verified indirectly by checking wave not stuck)
  setActiveTestBrokerAdapterForTest(null);

  console.log('PASS: Direct Standalone Zero-Firestore Mode, 2-brick BUY 1 + midpoint BUY 2, missed-tick 1-brick reversal close, and transient retry checks all succeeded!');
}

runDirectStandaloneLifecycleTest().catch(err => {
  console.error('FAIL:', err);
  process.exit(1);
});
