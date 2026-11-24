import assert from 'node:assert/strict';
import http from 'node:http';
import { InProcessTestStoreAdapter } from '../vaultStore';
import {
  app,
  securityStore,
  waveStates,
  manualWaveStates,
  portfolios,
  instrumentBrokerSpecs,
  capitalQuoteTimestamps,
  recomputeRenkoForSymbol,
  computeSessionAtrAndBrickSize,
  APPROVED_ATR_LOOKBACK_MINUTES,
  getSymbolMarketForTest,
  getTradingTestSnapshotForTest,
  setActiveTestBrokerAdapterForTest,
  setExecutionFlagsForTest,
  setTradingTestStateForTest,
  setWorkerLeaderForTest,
  setLastTransportVerificationTsForTest,
  WORKER_ID,
  lastBrickDecisionBySymbol,
  type BrokerAdapter,
  type SymbolEpic,
} from '../server';
import type { Position as ActivePosition } from '../src/types/trading';

interface RecordedOrderCall {
  type: 'LIMIT' | 'MARKET' | 'CLOSE' | 'CANCEL' | 'MODIFY';
  epic: SymbolEpic;
  brokerEpic: string;
  direction?: 'BUY' | 'SELL';
  size?: number;
  level?: number;
  tp?: number | null;
  sl?: number | null;
  dealId?: string;
}

function buildTwoGreenBricksCandles(basePrice: number, sessionRange: number) {
  // Build 6 x 23h sessions (6 * 92 = 552 finalized 15m candles) so ATR(23h) = sessionRange and brickSize = sessionRange / 5
  const candles: Array<{
    timestamp: number;
    open: number;
    high: number;
    low: number;
    close: number;
    confirmed: boolean;
  }> = [];
  const startTs = 1732000000;
  const totalSessions = 6;
  const barsPerSession = 92;
  for (let s = 0; s < totalSessions; s++) {
    for (let b = 0; b < barsPerSession; b++) {
      const idx = s * barsPerSession + b;
      const ts = startTs + idx * 900;
      const isPeakBar = b === 20;
      const isTroughBar = b === 40;
      const high = isPeakBar ? basePrice + sessionRange / 2 : basePrice + 1;
      const low = isTroughBar ? basePrice - sessionRange / 2 : basePrice - 1;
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
  // First form 1 red brick (-1 * bs), then 2 consecutive green bricks (+1 * bs, +2 * bs from basePrice)
  candles.push({
    timestamp: lastTs + 900,
    open: basePrice,
    high: basePrice,
    low: basePrice - bs,
    close: basePrice - bs,
    confirmed: true,
  });
  // Green brick #1 (reversal from -1*bs to +1*bs requires +2*bs)
  candles.push({
    timestamp: lastTs + 1800,
    open: basePrice - bs,
    high: basePrice + bs,
    low: basePrice - bs,
    close: basePrice + bs,
    confirmed: true,
  });
  // Green brick #2 (+1*bs to +2*bs)
  candles.push({
    timestamp: lastTs + 2700,
    open: basePrice + bs,
    high: basePrice + 2 * bs,
    low: basePrice + bs,
    close: basePrice + 2 * bs,
    confirmed: true,
  });
  return candles;
}

async function fetchJson(server: http.Server, path: string): Promise<any> {
  const addr = server.address() as { port: number };
  return new Promise((resolve, reject) => {
    http
      .get(`http://127.0.0.1:${addr.port}${path}`, res => {
        let raw = '';
        res.on('data', chunk => (raw += chunk));
        res.on('end', () => {
          try {
            resolve(JSON.parse(raw));
          } catch (e) {
            reject(e);
          }
        });
      })
      .on('error', reject);
  });
}

async function runReplayTest() {
  console.log('=== Replay Test: BTCUSD & ETHUSD 2 Green Bricks -> BUY 1 @ Close & BUY 2 @ Midpoint ===');

  const testStoreAdapter = new InProcessTestStoreAdapter();
  securityStore.setAdapterForTesting(testStoreAdapter);

  const recordedCalls: RecordedOrderCall[] = [];
  let simulatedBrokerPositions: ActivePosition[] = [];
  let dealCounter = 1;

  const mockAdapter: BrokerAdapter = {
    name: 'TestReplayCapitalAdapter',
    isLive: false,
    async submitWorkingLimitOrder(params: any) {
      const dealId = `DEAL-${params.epic}-${dealCounter++}`;
      recordedCalls.push({
        type: 'LIMIT',
        epic: params.epic,
        brokerEpic: params.brokerEpic,
        direction: params.direction,
        size: params.size,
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
      return {
        status: 'ACCEPTED',
        dealId,
        dealReference: `REF-${dealId}`,
        filledImmediately: false,
        entryPrice: params.level,
      };
    },
    async submitMarketOrder(params: any) {
      const dealId = `MKT-${params.epic}-${dealCounter++}`;
      recordedCalls.push({
        type: 'MARKET',
        epic: params.epic,
        brokerEpic: params.brokerEpic,
        direction: params.direction,
        size: params.size,
        dealId,
      });
      return { status: 'ACCEPTED', dealId, entryPrice: 0 };
    },
    async closeOpenPosition(params: any) {
      recordedCalls.push({
        type: 'CLOSE',
        epic: params.epic,
        brokerEpic: params.epic,
        dealId: params.dealId,
      });
      return { ok: true };
    },
    async cancelWorkingOrder(epic: string, dealId: string) {
      recordedCalls.push({
        type: 'CANCEL',
        epic: epic as SymbolEpic,
        brokerEpic: epic,
        dealId,
      });
      return true;
    },
    async modifyOrderOrPosition(params: any) {
      recordedCalls.push({
        type: 'MODIFY',
        epic: params.epic,
        brokerEpic: params.epic,
        dealId: params.dealId,
        level: params.level,
        tp: params.tp,
        sl: params.sl,
      });
      return { ok: true };
    },
  } as unknown as BrokerAdapter;

  process.env.ENABLE_TRADING_WORKER = 'true';
  process.env.K_REVISION = 'rev-replay-test';
  await testStoreAdapter.setDeploymentAuthority({
    authorizedProductionRevision: 'rev-replay-test',
    authorityState: 'ACTIVE',
    activeFencingEpoch: 100,
    updatedAtMs: Date.now(),
    notes: 'Two green bricks auto replay test',
  });
  const leaseAcq = await securityStore.acquireOrRenewWorkerLease(
    WORKER_ID,
    120_000,
    'rev-replay-test',
    'test-host',
    Date.now()
  );
  setWorkerLeaderForTest(true, leaseAcq.fencingToken, Date.now() + 120_000);
  setLastTransportVerificationTsForTest(Date.now());
  setActiveTestBrokerAdapterForTest(mockAdapter);
  setExecutionFlagsForTest({
    globalPaused: false,
    botRunning: true,
    emergencyStop: false,
    disableStateFileWrite: true,
    authStatus: 'CONNECTED',
  });
  setTradingTestStateForTest({
    positions: [],
    clearAutoDealRegistry: true,
    consumedSignalKeys: { BTCUSD: null, ETHUSD: null },
    firstCrossoverWaitSignalKey: { BTCUSD: null, ETHUSD: null },
    completedWaveDir: { BTCUSD: null, ETHUSD: null },
    brokerOrdersSyncHealthy: true,
    lastBrokerReconciliationAt: new Date().toISOString(),
  });

  portfolios[0] = {
    id: 'live-sanjay-1',
    name: 'Sanjay Jaiswal (Live)',
    identifier: 'test-live-user',
    password: 'test-live-password',
    apiKey: 'test-live-key',
    cst: 'test-cst',
    securityToken: 'test-sec-token',
    accountId: '286958684369951974',
    currency: 'USD',
    balance: 25000,
    equity: 25000,
    marginUsed: 0,
    availableMargin: 25000,
    dayStartEquity: 25000,
    riskMode: 'percent_capital',
    riskPercent: 1.0,
    maxMarginAllocationUsd: 100,
    leverage: 0,
    connected: true,
    hedgingMode: true,
    circuitBreaker: false,
    symbols: ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'],
  };

  for (const epic of ['BTCUSD', 'ETHUSD'] as SymbolEpic[]) {
    const sym = getSymbolMarketForTest(epic);
    sym.config.autoMode = true;
    sym.config.greenBuy = 2;
    sym.config.redSell = 2;
    sym.config.redExit = 1;
    sym.config.greenCover = 1;
    sym.config.useSupertrend = false;
    sym.config.entryMode = 'first_crossover';
    sym.config.allocationMode = 'lot';
    sym.config.lot1Size = epic === 'BTCUSD' ? 0.001 : 0.01;
    sym.config.lot2Size = epic === 'BTCUSD' ? 0.001 : 0.01;
    sym.dataSource = 'CAPITAL';

    instrumentBrokerSpecs[epic] = {
      brokerEpic: epic,
      currency: 'USD',
      lotSize: 1,
      marginFactor: 50,
      marginFactorUnit: 'PERCENTAGE',
      marginFactorPct: 50,
      effectiveLeverage: 2,
      minDealSize: epic === 'BTCUSD' ? 0.0001 : 0.001,
      minSizeIncrement: epic === 'BTCUSD' ? 0.0001 : 0.001,
      maxDealSize: 100,
      minStopOrProfitDistancePct: 0,
      minStopOrProfitDistancePts: 0.1,
      marketStatus: 'TRADEABLE',
      lastQuoteAt: new Date().toISOString(),
      lastSpecsSyncAt: new Date().toISOString(),
    };
    sym.brokerSpecs = instrumentBrokerSpecs[epic];
    capitalQuoteTimestamps[epic] = Date.now();

    for (const targetWs of [waveStates[epic], manualWaveStates[epic]]) {
      targetWs.waveId = null;
      targetWs.state = 'WAITING_FOR_SIGNAL';
      targetWs.direction = null;
      targetWs.initiationMode = undefined;
      targetWs.executionCategory = targetWs === waveStates[epic] ? 'AUTO' : 'MANUAL';
      targetWs.leg1Status = 'NONE';
      targetWs.leg1OrderId = null;
      targetWs.leg1PositionId = null;
      targetWs.leg1ActualEntryPrice = 0;
      targetWs.leg1TargetTp = 0;
      targetWs.leg2Status = 'NONE';
      targetWs.leg2OrderId = null;
      targetWs.leg2PositionId = null;
      targetWs.leg2ActualEntryPrice = 0;
      targetWs.leg2TargetTp = 0;
      targetWs.plannedRiskUsd = 0;
    }
  }

  // 1. Build deterministic 2-green-brick series for BTCUSD ($90,000 base, ATR23h=1000, brickSize=200)
  //    and ETHUSD ($3,000 base, ATR23h=100, brickSize=20)
  const btcCandles = buildTwoGreenBricksCandles(90000, 1000);
  const ethCandles = buildTwoGreenBricksCandles(3000, 100);

  const btcSym = getSymbolMarketForTest('BTCUSD');
  const ethSym = getSymbolMarketForTest('ETHUSD');

  // Verify chart (chartOnlyReadOnly: true) and auto worker compute identical brickSize = ATR(23h) / 5
  const btcAtr = computeSessionAtrAndBrickSize(
    btcCandles,
    btcSym.tick,
    btcSym.config.atrLen,
    btcSym.config.atrDiv,
    APPROVED_ATR_LOOKBACK_MINUTES
  );
  const ethAtr = computeSessionAtrAndBrickSize(
    ethCandles,
    ethSym.tick,
    ethSym.config.atrLen,
    ethSym.config.atrDiv,
    APPROVED_ATR_LOOKBACK_MINUTES
  );
  assert.equal(btcAtr.brickSize, 200, 'Expected BTCUSD brickSize = 1000 / 5 = 200');
  assert.equal(ethAtr.brickSize, 20, 'Expected ETHUSD brickSize = 100 / 5 = 20');

  // Set live bid/ask at the 2nd green brick close so BUY 1 limit order at brick close is valid
  btcSym.bid = 90395;
  btcSym.ask = 90405;
  ethSym.bid = 3039.5;
  ethSym.ask = 3040.5;
  capitalQuoteTimestamps.BTCUSD = Date.now();
  capitalQuoteTimestamps.ETHUSD = Date.now();

  await recomputeRenkoForSymbol(btcSym, btcCandles, 90400, false, { chartOnlyReadOnly: true });
  const chartBtcBrickSize = btcSym.brickSize;
  const chartBtcLastClose = btcSym.lastClose;
  const chartBtcGreenRun = btcSym.greenRun;

  // Simulate missed initial tick (e.g. globalPaused was true when brick #2 first closed)
  setExecutionFlagsForTest({ globalPaused: true });
  await recomputeRenkoForSymbol(btcSym, btcCandles, 90400, false);
  await recomputeRenkoForSymbol(ethSym, ethCandles, 3040, false);

  assert.equal(recordedCalls.length, 0, 'No orders should be placed while globalPaused=true');
  assert.equal(lastBrickDecisionBySymbol.BTCUSD?.outcome, 'SKIPPED');
  assert.equal(lastBrickDecisionBySymbol.BTCUSD?.reason, 'GLOBAL_PAUSED');

  // 2. Next cycle: unpause without any new brick closing (newConfirmedBrickClosed === false).
  //    Verify the auto worker re-checks the latest closed brick and places BUY 1 at brick close!
  setExecutionFlagsForTest({ globalPaused: false });
  btcSym.bid = 90395;
  btcSym.ask = 90405;
  ethSym.bid = 3039.5;
  ethSym.ask = 3040.5;
  capitalQuoteTimestamps.BTCUSD = Date.now();
  capitalQuoteTimestamps.ETHUSD = Date.now();

  await recomputeRenkoForSymbol(btcSym, btcCandles, 90400, false);
  await recomputeRenkoForSymbol(ethSym, ethCandles, 3040, false);

  assert.equal(btcSym.brickSize, chartBtcBrickSize, 'Auto worker and chart must use identical brickSize');
  assert.equal(btcSym.lastClose, chartBtcLastClose, 'Auto worker and chart must use identical brick close');
  assert.equal(btcSym.greenRun, chartBtcGreenRun, 'Auto worker and chart must see 2 green bricks');
  assert.equal(btcSym.greenRun, 2, 'BTCUSD must have 2 consecutive green bricks');
  assert.equal(ethSym.greenRun, 2, 'ETHUSD must have 2 consecutive green bricks');

  const btcBuy1Calls = recordedCalls.filter(c => c.epic === 'BTCUSD' && c.type === 'LIMIT');
  const ethBuy1Calls = recordedCalls.filter(c => c.epic === 'ETHUSD' && c.type === 'LIMIT');
  assert.equal(btcBuy1Calls.length, 1, 'Expected exactly 1 BUY 1 limit order for BTCUSD');
  assert.equal(ethBuy1Calls.length, 1, 'Expected exactly 1 BUY 1 limit order for ETHUSD');

  // Verify BUY 1 is placed at the 2nd green brick close with 5-brick TP and No SL
  assert.equal(btcBuy1Calls[0].direction, 'BUY');
  assert.equal(btcBuy1Calls[0].level, 90400, 'BTCUSD BUY 1 must be placed at 2nd green brick close (90400)');
  assert.equal(btcBuy1Calls[0].tp, 90400 + 5 * 200, 'BTCUSD BUY 1 must have 5-brick TP (91400)');
  assert.equal(btcBuy1Calls[0].sl, null, 'BTCUSD BUY 1 in AUTO mode must have No SL (null)');

  assert.equal(ethBuy1Calls[0].direction, 'BUY');
  assert.equal(ethBuy1Calls[0].level, 3040, 'ETHUSD BUY 1 must be placed at 2nd green brick close (3040)');
  assert.equal(ethBuy1Calls[0].tp, 3040 + 5 * 20, 'ETHUSD BUY 1 must have 5-brick TP (3140)');
  assert.equal(ethBuy1Calls[0].sl, null, 'ETHUSD BUY 1 in AUTO mode must have No SL (null)');

  // Verify structured decision log & state
  assert.equal(lastBrickDecisionBySymbol.BTCUSD?.outcome, 'PLACED');
  assert.equal(lastBrickDecisionBySymbol.ETHUSD?.outcome, 'PLACED');

  const snapAfterBuy1 = getTradingTestSnapshotForTest();
  const decisionLogs = snapAfterBuy1.logs.filter(l => l.message.includes('[BRICK_DECISION]'));
  assert(
    decisionLogs.some(l => l.message.includes('symbol=BTCUSD outcome=PLACED')),
    'Expected structured [BRICK_DECISION] log with outcome=PLACED for BTCUSD'
  );
  assert(
    decisionLogs.some(l => l.message.includes('symbol=ETHUSD outcome=PLACED')),
    'Expected structured [BRICK_DECISION] log with outcome=PLACED for ETHUSD'
  );

  // 3. Simulate BUY 1 fill on Capital.com -> verify BUY 2 limit order is placed at brick midpoint!
  simulatedBrokerPositions = simulatedBrokerPositions.map(p => ({
    ...p,
    orderStatus: 'FILLED',
  }));
  setTradingTestStateForTest({ positions: [...simulatedBrokerPositions] });

  btcSym.bid = 90380;
  btcSym.ask = 90390;
  ethSym.bid = 3038;
  ethSym.ask = 3039;
  capitalQuoteTimestamps.BTCUSD = Date.now();
  capitalQuoteTimestamps.ETHUSD = Date.now();

  await recomputeRenkoForSymbol(btcSym, btcCandles, 90385, false);
  await recomputeRenkoForSymbol(ethSym, ethCandles, 3038.5, false);

  const btcAllLimits = recordedCalls.filter(c => c.epic === 'BTCUSD' && c.type === 'LIMIT');
  const ethAllLimits = recordedCalls.filter(c => c.epic === 'ETHUSD' && c.type === 'LIMIT');
  assert.equal(btcAllLimits.length, 2, 'Expected BUY 1 and BUY 2 limit orders for BTCUSD');
  assert.equal(ethAllLimits.length, 2, 'Expected BUY 1 and BUY 2 limit orders for ETHUSD');

  // Verify BUY 2 is placed at the brick midpoint (brickClose - 0.5 * brickSize) with No TP and No SL
  assert.equal(btcAllLimits[1].direction, 'BUY');
  assert.equal(btcAllLimits[1].level, 90400 - 0.5 * 200, 'BTCUSD BUY 2 must be placed at brick midpoint (90300)');
  assert.equal(btcAllLimits[1].tp, null, 'BTCUSD BUY 2 must have No TP (null)');
  assert.equal(btcAllLimits[1].sl, null, 'BTCUSD BUY 2 must have No SL (null)');

  assert.equal(ethAllLimits[1].direction, 'BUY');
  assert.equal(ethAllLimits[1].level, 3040 - 0.5 * 20, 'ETHUSD BUY 2 must be placed at brick midpoint (3030)');
  assert.equal(ethAllLimits[1].tp, null, 'ETHUSD BUY 2 must have No TP (null)');
  assert.equal(ethAllLimits[1].sl, null, 'ETHUSD BUY 2 must have No SL (null)');

  // 4. Verify strict idempotency on subsequent cycles (never places duplicate orders for the same brick)
  await recomputeRenkoForSymbol(btcSym, btcCandles, 90385, false);
  await recomputeRenkoForSymbol(ethSym, ethCandles, 3038.5, false);
  assert.equal(
    recordedCalls.filter(c => c.epic === 'BTCUSD' && c.type === 'LIMIT').length,
    2,
    'BTCUSD must remain strictly idempotent (no duplicate orders on subsequent cycles)'
  );
  assert.equal(
    recordedCalls.filter(c => c.epic === 'ETHUSD' && c.type === 'LIMIT').length,
    2,
    'ETHUSD must remain strictly idempotent (no duplicate orders on subsequent cycles)'
  );

  // 4b. Verify that even if the wave returns to idle on the same green run AND brickSize nudges slightly,
  //     the bot does NOT treat the same green run as a new brick and never places a duplicate BUY 1.
  const savedBtcWave = { ...waveStates.BTCUSD };
  waveStates.BTCUSD.waveId = null;
  waveStates.BTCUSD.state = 'WAITING_FOR_NEXT_SIGNAL';
  waveStates.BTCUSD.frozenBrickSize = 0;
  setTradingTestStateForTest({
    positions: simulatedBrokerPositions.filter(p => p.epic !== 'BTCUSD'),
  });
  const nudgedBtcCandles = buildTwoGreenBricksCandles(90000, 1005); // brickSize nudges from 200 -> 201
  await recomputeRenkoForSymbol(btcSym, nudgedBtcCandles, 90402, false);
  assert.equal(
    recordedCalls.filter(c => c.epic === 'BTCUSD' && c.type === 'LIMIT').length,
    2,
    'Slight brickSize nudge on the same green run must NOT trigger a duplicate BUY 1 order'
  );
  assert.equal(
    lastBrickDecisionBySymbol.BTCUSD?.outcome,
    'SKIPPED',
    'Slight brickSize nudge on an already-consumed green run must report SKIPPED'
  );
  // Restore BTCUSD wave and original candles for /api/setup/status assertions
  Object.assign(waveStates.BTCUSD, savedBtcWave);
  setTradingTestStateForTest({ positions: [...simulatedBrokerPositions] });
  await recomputeRenkoForSymbol(btcSym, btcCandles, 90385, false);

  // 5. Verify /api/setup/status exposes lastBrickDecisions for BTCUSD and ETHUSD
  const server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
  try {
    const statusJson = await fetchJson(server, '/api/setup/status');
    assert(statusJson.lastBrickDecisions, 'Expected lastBrickDecisions in /api/setup/status');
    assert.equal(statusJson.lastBrickDecisions.BTCUSD?.symbol, 'BTCUSD');
    assert.equal(statusJson.lastBrickDecisions.BTCUSD?.brickSize, 200);
    assert.equal(statusJson.lastBrickDecisions.BTCUSD?.brickClose, 90400);
    assert.equal(statusJson.lastBrickDecisions.ETHUSD?.symbol, 'ETHUSD');
    assert.equal(statusJson.lastBrickDecisions.ETHUSD?.brickSize, 20);
    assert.equal(statusJson.lastBrickDecisions.ETHUSD?.brickClose, 3040);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    setActiveTestBrokerAdapterForTest(null);
  }

  console.log('PASS: BTCUSD & ETHUSD 2-green-brick AUTO replay test (BUY 1 @ close, BUY 2 @ midpoint, idempotency, /api/setup/status).');
}

runReplayTest().catch(err => {
  console.error('FAIL:', err);
  process.exit(1);
});
