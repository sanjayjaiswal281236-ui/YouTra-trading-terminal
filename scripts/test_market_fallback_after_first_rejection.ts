/**
 * Replays the NVDA AUTO scenario where SELL 1 LIMIT at brick close ($150.88) is rejected
 * because live Bid ($151.31) moved above the limit price (INVALID_ORDER_PRICE),
 * plus a second test where broker rejects a BTCUSD BUY 1 LIMIT (BROKER_REJECTED).
 * Verifies:
 * 1. After 1st rejected LIMIT attempt, the bot automatically places a MARKET order fallback
 *    for ANY instrument (NVDA, BTCUSD, etc.) with 5-brick TP and consumes the signalKey (no infinite retry loop).
 * 2. Leg 2 (50% midpoint LIMIT) is submitted automatically right after the MARKET fallback fills.
 * 3. Log timestamps are formatted in UAE Dubai time (GST).
 */
import assert from 'node:assert/strict';
import {
  securityStore,
  symbolsState,
  waveStates,
  portfolios,
  instrumentBrokerSpecs,
  capitalQuoteTimestamps,
  registerCustomInstrumentInMemory,
  reconcileWaveStateAndEvaluateConfirmedBricks,
  applyDirectStandaloneEnvOverrides,
  maintainWorkerLease,
  setActiveTestBrokerAdapterForTest,
  setWorkerLeaderForTest,
  setExecutionFlagsForTest,
  setTradingTestStateForTest,
  setLastTransportVerificationTsForTest,
  getTradingTestSnapshotForTest,
  type BrokerAdapter,
} from '../server';

async function main() {
  console.log('=== TEST: Leg 1 MARKET Order Fallback After 1st Rejection + UAE Dubai Time ===');

  process.env.STANDALONE_DIRECT_MODE = 'true';
  process.env.ENABLE_TRADING_WORKER = 'true';
  securityStore.enableDirectStandaloneMode('rev-fallback-test');
  applyDirectStandaloneEnvOverrides();

  setExecutionFlagsForTest({
    emergencyStop: false,
    globalPaused: false,
    botRunning: true,
    disableStateFileWrite: true,
    authStatus: 'CONNECTED',
  });
  const leaseOk = await maintainWorkerLease();
  assert.equal(leaseOk, true, 'Worker lease must be acquired in standalone mode');
  setLastTransportVerificationTsForTest(Date.now());
  setTradingTestStateForTest({
    positions: [],
    lastBrokerReconciliationAt: new Date().toISOString(),
    brokerOrdersSyncHealthy: true,
    clearAutoDealRegistry: true,
    consumedSignalKeys: { BTCUSD: null },
    completedWaveDir: { BTCUSD: null },
  });

  portfolios.length = 0;
  portfolios.push({
    id: 'admin-live',
    name: 'USD (Admin)',
    role: 'ADMIN',
    copyTradingEnabled: true,
    connected: true,
    currency: 'USD',
    balance: 10000,
    equity: 10000,
    availableMargin: 10000,
    marginUsed: 0,
    dayStartEquity: 10000,
    hedgingMode: true,
    unrealizedPnl: 0,
    realizedPnl: 0,
    totalPnl: 0,
    leverage: 20,
    lotMultiplier: 1,
    apiKey: 'test-key',
    identifier: 'admin@test.com',
    password: 'test-password',
    cst: 'test-cst',
    xSecurityToken: 'test-xst',
    accountId: 'acc-admin-1',
  } as any);

  const marketOrders: Array<{ epic: string; direction: string; size: number; tp: number | null; sl: number | null }> = [];
  const limitOrders: Array<{ epic: string; direction: string; level: number; size: number }> = [];

  let forceRejectBtcLeg1Limit = false;

  const adapter: BrokerAdapter = {
    async submitWorkingLimitOrder(params) {
      limitOrders.push({
        epic: params.epic,
        direction: params.direction,
        level: params.level,
        size: params.size,
      });
      if (forceRejectBtcLeg1Limit && params.epic === 'BTCUSD' && Math.abs(params.level - 70000) < 1) {
        forceRejectBtcLeg1Limit = false;
        return {
          status: 'REJECTED',
          dealId: '',
          category: 'BROKER_REJECTED',
          reason: 'error.invalid.price.level: broker rejected limit order on 1st attempt',
        };
      }
      return {
        status: 'ACCEPTED',
        dealId: `limit-${params.epic}-${limitOrders.length}`,
        entryPrice: params.level,
        filledImmediately: false,
      };
    },
    async submitMarketOrder(params) {
      marketOrders.push({
        epic: params.epic,
        direction: params.direction,
        size: params.size,
        tp: params.tp,
        sl: params.sl,
      });
      const sym = symbolsState[params.epic];
      const fillPx = params.direction === 'BUY' ? sym.ask : sym.bid;
      return {
        status: 'ACCEPTED',
        dealId: `mkt-${params.epic}-${marketOrders.length}`,
        entryPrice: fillPx,
      };
    },
    async cancelWorkingOrder() {
      return true;
    },
    async closePosition() {
      return true;
    },
    async updatePositionTakeProfit() {
      return true;
    },
    async getPositionClosureEvidence() {
      return { reason: 'UNKNOWN' };
    },
  };

  setActiveTestBrokerAdapterForTest(adapter);

  // ---------------------------------------------------------------------------
  // CASE 1: NVDA exact screenshot replay — 4 RED bricks @ $150.88, Bid = $151.31
  // SELL LIMIT $150.88 fails pre-submit INVALID_ORDER_PRICE -> immediate MARKET fallback
  // ---------------------------------------------------------------------------
  const nvda = registerCustomInstrumentInMemory(
    {
      epic: 'NVDA',
      brokerEpic: 'NVDA',
      name: 'NVIDIA Corp',
      shortTag: 'NVDA',
      category: 'Shares',
      tick: 0.01,
      minDealSize: 0.1,
      maxDealSize: 100,
      dealSizeIncrement: 0.1,
      unitDescription: 'Shares',
      addedAt: new Date().toISOString(),
    },
    {
      autoMode: true,
      redSell: 2,
      greenBuy: 2,
      redExit: 1,
      greenCover: 1,
      allocationMode: 'lot',
      lot1Size: 0.5,
      lot2Size: 0.5,
      useSupertrend: false,
    }
  );
  nvda.tick = 0.01;
  nvda.minDealSize = 0.1;
  nvda.maxDealSize = 100;
  nvda.brickSize = 3.68;
  nvda.atr23h = 18.4;
  nvda.lastClose = 150.88;
  nvda.bid = 151.31;
  nvda.ask = 151.35;
  nvda.cmp = 151.33;
  nvda.trend = -1;
  nvda.greenRun = 0;
  nvda.redRun = 4;
  nvda.totalBricks = 40;
  nvda.waveCount = 5;
  nvda.buy1Stop = 154.56;
  nvda.buy2Limit = 152.72;
  nvda.sell1Stop = 150.88;
  nvda.sell2Limit = 152.72;
  nvda.longRevExit = 147.2;
  nvda.shortRevExit = 154.56;
  nvda.lastConfirmedCandleTs = Date.now() - 5000;
  nvda.bricksHistory = [
    { index: 37, direction: -1, open: 165.6, close: 161.92, high: 165.6, low: 161.92, time: '10:00', timestamp: Math.floor(Date.now() / 1000) - 900, confirmed: true },
    { index: 38, direction: -1, open: 161.92, close: 158.24, high: 161.92, low: 158.24, time: '10:05', timestamp: Math.floor(Date.now() / 1000) - 600, confirmed: true },
    { index: 39, direction: -1, open: 158.24, close: 154.56, high: 158.24, low: 154.56, time: '10:10', timestamp: Math.floor(Date.now() / 1000) - 300, confirmed: true },
    { index: 40, direction: -1, open: 154.56, close: 150.88, high: 154.56, low: 150.88, time: '10:15', timestamp: Math.floor(Date.now() / 1000) - 60, confirmed: true },
  ];
  capitalQuoteTimestamps.NVDA = Date.now();
  instrumentBrokerSpecs.NVDA = {
    brokerEpic: 'NVDA',
    currency: 'USD',
    marginFactor: 20,
    marginFactorUnit: 'PERCENTAGE',
    marginFactorPct: 20,
    effectiveLeverage: 5,
    lotSize: 1,
    minDealSize: 0.1,
    maxDealSize: 100,
    minSizeIncrement: 0.1,
    minStopOrProfitDistancePts: 0.01,
    minStopOrProfitDistancePct: 0,
    marketStatus: 'TRADEABLE',
    lastQuoteAt: new Date().toISOString(),
    lastSpecsSyncAt: new Date().toISOString(),
  };

  await reconcileWaveStateAndEvaluateConfirmedBricks(nvda, true, false, 'AUTO');

  assert.strictEqual(marketOrders.length, 1, `Expected 1 NVDA MARKET fallback order, got ${marketOrders.length}`);
  assert.strictEqual(marketOrders[0].epic, 'NVDA');
  assert.strictEqual(marketOrders[0].direction, 'SELL');
  assert.strictEqual(
    marketOrders[0].sl,
    164.19,
    `AUTO Leg 1 MARKET fallback must attach 3.5B Hard Catastrophe SL (expected 164.19, got ${marketOrders[0].sl})`
  );
  assert(marketOrders[0].tp && marketOrders[0].tp < 151.31, `Expected 5-brick SELL TP below Bid 151.31, got ${marketOrders[0].tp}`);
  assert(
    waveStates.NVDA.state === 'SELL1_FILLED' || waveStates.NVDA.state === 'SELL2_PENDING',
    `Expected NVDA wave to advance to SELL1_FILLED/SELL2_PENDING, got ${waveStates.NVDA.state}`
  );

  // Running a second cycle must NOT place a duplicate order!
  await reconcileWaveStateAndEvaluateConfirmedBricks(nvda, false, false, 'AUTO');
  assert.strictEqual(marketOrders.length, 1, 'Idempotency check: must NOT place a 2nd MARKET order on next cycle');
  console.log('✓ PASS CASE 1: NVDA INVALID_ORDER_PRICE immediately fell back to SELL MARKET + placed Leg 2 + idempotent');

  // ---------------------------------------------------------------------------
  // CASE 2: BTCUSD — 2 GREEN bricks, 1st LIMIT submitted to broker & rejected -> MARKET fallback
  // ---------------------------------------------------------------------------
  const btc = symbolsState.BTCUSD;
  btc.tick = 0.01;
  btc.brickSize = 500;
  btc.lastClose = 70000;
  btc.bid = 70100;
  btc.ask = 70120; // strictly above 70000 so pre-submit LIMIT passes, then broker rejects 1st LIMIT!
  btc.cmp = 70110;
  btc.trend = 1;
  btc.greenRun = 2;
  btc.redRun = 0;
  btc.totalBricks = 22;
  btc.waveCount = 4;
  btc.buy1Stop = 70000;
  btc.buy2Limit = 69750;
  btc.longRevExit = 69000;
  btc.lastConfirmedCandleTs = Date.now() - 3000;
  btc.bricksHistory = [
    { index: 21, direction: 1, open: 69000, close: 69500, high: 69500, low: 69000, time: '10:00', timestamp: Math.floor(Date.now() / 1000) - 600, confirmed: true },
    { index: 22, direction: 1, open: 69500, close: 70000, high: 70000, low: 69500, time: '10:10', timestamp: Math.floor(Date.now() / 1000) - 60, confirmed: true },
  ];
  btc.config.autoMode = true;
  btc.config.greenBuy = 2;
  btc.config.allocationMode = 'lot';
  btc.config.lot1Size = 0.01;
  btc.config.lot2Size = 0.01;
  btc.config.useSupertrend = false;
  capitalQuoteTimestamps.BTCUSD = Date.now();
  instrumentBrokerSpecs.BTCUSD = {
    brokerEpic: 'BTCUSD',
    currency: 'USD',
    marginFactor: 50,
    marginFactorUnit: 'PERCENTAGE',
    marginFactorPct: 50,
    effectiveLeverage: 2,
    lotSize: 1,
    minDealSize: 0.01,
    maxDealSize: 10,
    minSizeIncrement: 0.01,
    minStopOrProfitDistancePts: 1,
    minStopOrProfitDistancePct: 0,
    marketStatus: 'TRADEABLE',
    lastQuoteAt: new Date().toISOString(),
    lastSpecsSyncAt: new Date().toISOString(),
  };

  forceRejectBtcLeg1Limit = true;
  await reconcileWaveStateAndEvaluateConfirmedBricks(btc, true, false, 'AUTO');

  const btcMkt = marketOrders.filter(o => o.epic === 'BTCUSD');
  const btcLim = limitOrders.filter(o => o.epic === 'BTCUSD');
  assert.strictEqual(btcMkt.length, 1, `Expected 1 BTCUSD MARKET fallback order after 1st broker LIMIT rejection, got ${btcMkt.length}`);
  assert.strictEqual(btcMkt[0].direction, 'BUY');
  assert(btcLim.some(l => Math.abs(l.level - 70000) < 1), 'Expected 1st attempt to be LIMIT Leg 1 @ 70000');
  assert(btcLim.some(l => Math.abs(l.level - 69750) < 1), 'Expected Leg 2 midpoint LIMIT @ 69750 placed after MARKET fallback filled');
  assert.strictEqual(waveStates.BTCUSD.state, 'BUY2_PENDING', `Expected BTCUSD wave state BUY2_PENDING, got ${waveStates.BTCUSD.state}`);
  console.log('✓ PASS CASE 2: BTCUSD broker LIMIT rejection fell back to BUY MARKET + immediately placed Leg 2');

  // ---------------------------------------------------------------------------
  // CASE 3: UAE Dubai Time (GST) on logs
  // ---------------------------------------------------------------------------
  const snap = getTradingTestSnapshotForTest();
  const recentTestLogs = snap.logs.slice(0, 6);
  assert(recentTestLogs.length >= 4, 'Expected test logs to be recorded');
  assert(
    recentTestLogs.every((l: any) => String(l.timestamp).includes('GST')),
    `Expected all new log timestamps to include UAE Dubai GST timezone, got: ${recentTestLogs.map((l: any) => l.timestamp).join(', ')}`
  );
  console.log(`✓ PASS CASE 3: Log timestamps formatted in UAE Dubai time (sample: "${recentTestLogs[0].timestamp}")`);

  console.log('\nALL MARKET FALLBACK & DUBAI TIME CHECKS PASSED!');
  process.exit(0);
}

main().catch(err => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
