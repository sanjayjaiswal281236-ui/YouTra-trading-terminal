import { InProcessTestStoreAdapter } from '../vaultStore';
import {
  securityStore,
  symbolsState,
  waveStates,
  manualWaveStates,
  portfolios,
  instrumentBrokerSpecs,
  capitalQuoteTimestamps,
  candleCache,
  recomputeRenkoForSymbol,
  reconcileWaveStateAndEvaluateConfirmedBricks,
  calculateAutonomousPackageSizing,
  computeMarginModeSlTpPrices,
  evaluateSupertrendGate,
  setExecutionFlagsForTest,
  setWorkerLeaderForTest,
  setLastTransportVerificationTsForTest,
  setActiveTestBrokerAdapterForTest,
  setTradingTestStateForTest,
  clearManualRegistriesForTest,
  WORKER_ID,
} from '../server';
import type { Position as ActivePosition } from '../src/types/trading';

function assert(cond: any, msg: string): asserts cond {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

function approxEq(a: number, b: number, tol = 0.05): boolean {
  return Math.abs(a - b) <= tol;
}

async function runTests() {
  console.log('======================================================================');
  console.log('  YOUTRA — MARGIN SUPERTREND SL & DYNAMIC TRAILING VERIFICATION       ');
  console.log('======================================================================');

  const testStoreAdapter = new InProcessTestStoreAdapter();
  securityStore.setAdapterForTesting(testStoreAdapter);
  setExecutionFlagsForTest({
    emergencyStop: false,
    globalPaused: false,
    botRunning: true,
    disableStateFileWrite: true,
    authStatus: 'CONNECTED',
  });

  process.env.ENABLE_TRADING_WORKER = 'true';
  process.env.K_REVISION = 'rev-margin-st-sl-test';

  await testStoreAdapter.setDeploymentAuthority({
    authorizedProductionRevision: 'rev-margin-st-sl-test',
    authorityState: 'ACTIVE',
    activeFencingEpoch: 500,
    updatedAtMs: Date.now(),
    notes: 'Margin Supertrend SL verification test',
  });
  const leaseAcq = await securityStore.acquireOrRenewWorkerLease(
    WORKER_ID,
    60_000,
    'rev-margin-st-sl-test',
    'test-host',
    Date.now()
  );
  setWorkerLeaderForTest(true, Math.max(1, Number(leaseAcq?.fencingToken || 1)), Date.now() + 60_000);
  setLastTransportVerificationTsForTest(Date.now());

  interface AuditEvent {
    type: string;
    epic?: string;
    direction?: string;
    dealId?: string;
    size?: number;
    level?: number;
    stopLoss?: number | null;
    takeProfit?: number | null;
  }
  const audit: AuditEvent[] = [];
  let seq = 9000;

  setActiveTestBrokerAdapterForTest({
    submitWorkingLimitOrder: async params => {
      const dealId = `test-st-wo-${++seq}`;
      audit.push({
        type: 'SUBMIT_WORKING_LIMIT',
        epic: params.epic,
        direction: params.direction,
        dealId,
        size: params.size,
        level: params.level,
        stopLoss: params.sl ?? null,
        takeProfit: params.tp ?? null,
      });
      return { status: 'ACCEPTED', dealId };
    },
    submitMarketOrder: async params => {
      const dealId = `test-st-pos-${++seq}`;
      audit.push({
        type: 'SUBMIT_MARKET',
        epic: params.epic,
        direction: params.direction,
        dealId,
        size: params.size,
        stopLoss: params.sl ?? null,
        takeProfit: params.tp ?? null,
      });
      return { status: 'ACCEPTED', dealId, entryPrice: symbolsState[params.epic].cmp || 3020 };
    },
    updatePositionTakeProfit: async (epic, dealId, profitLevel) => {
      audit.push({ type: 'UPDATE_POSITION_TP', epic, dealId, takeProfit: profitLevel });
      return true;
    },
    updatePositionStopAndTp: async (epic, dealId, stopLevel, profitLevel) => {
      audit.push({
        type: 'UPDATE_POSITION_STOP_AND_TP',
        epic,
        dealId,
        stopLoss: stopLevel,
        takeProfit: profitLevel,
      });
      return true;
    },
    cancelWorkingOrder: async (epic, dealId) => {
      audit.push({ type: 'CANCEL_WORKING_ORDER', epic, dealId });
      return true;
    },
    closePosition: async (epic, dealId) => {
      audit.push({ type: 'CLOSE_POSITION', epic, dealId });
      return true;
    },
    getPositionClosureEvidence: async (epic, dealId) => ({
      reason: 'TAKE_PROFIT',
      details: 'Simulated closure',
      closedPrice: symbolsState[epic]?.cmp || 3020,
    }),
  });

  portfolios[0] = {
    id: 'cap-margin-st-test',
    name: 'Test Live Account',
    identifier: 'test-user',
    password: 'test-password',
    apiKey: 'test-key',
    cst: 'test-cst',
    securityToken: 'test-sec',
    accountId: '888888888',
    currency: 'USD',
    balance: 10000,
    equity: 10000,
    marginUsed: 0,
    availableMargin: 10000,
    dayStartEquity: 10000,
    riskMode: 'percent_capital',
    riskPercent: 1.0,
    maxMarginAllocationUsd: 1000,
    leverage: 20,
    connected: true,
    hedgingMode: true,
    circuitBreaker: false,
    symbols: ['XAUUSD'],
  };

  instrumentBrokerSpecs.XAUUSD = {
    brokerEpic: 'GOLD',
    currency: 'USD',
    lotSize: 1,
    marginFactor: 5,
    marginFactorUnit: 'PERCENTAGE',
    marginFactorPct: 5,
    effectiveLeverage: 20,
    minDealSize: 0.01,
    minSizeIncrement: 0.01,
    maxDealSize: 5000,
    minStopOrProfitDistancePct: 0.001,
    minStopOrProfitDistancePts: 0.1,
    marketStatus: 'TRADEABLE',
    lastQuoteAt: new Date().toISOString(),
    lastSpecsSyncAt: new Date().toISOString(),
  };

  const resetSymbolAndWaves = () => {
    clearManualRegistriesForTest();
    setTradingTestStateForTest({
      positions: [],
      clearAutoDealRegistry: true,
      clearManualStrategyDealRegistry: true,
      consumedSignalKeys: { XAUUSD: null },
      manualConsumedSignalKeys: { XAUUSD: null },
    });
    const sym = symbolsState.XAUUSD;
    sym.brokerSpecs = instrumentBrokerSpecs.XAUUSD;
    sym.dataSource = 'CAPITAL';
    sym.tick = 0.01;
    sym.spread = 0.4;
    sym.cmp = 3020.0;
    sym.bid = 3019.8;
    sym.ask = 3020.2;
    sym.brickSize = 5.0;
    sym.trend = 1;
    sym.greenRun = 2;
    sym.redRun = 0;
    sym.lastClose = 3020.0;
    sym.totalBricks = 100;
    sym.waveCount = 12;
    sym.isQualified = true;
    sym.activeSide = null;
    sym.isFrozenSignal = false;
    sym.config.allocationMode = 'margin';
    sym.config.useSupertrend = true;
    sym.config.stAtrLen = 1;
    sym.config.stFactor = 1.0;
    sym.config.lot1MarginPct = 0.5;
    sym.config.lot2MarginPct = 0.5;
    sym.config.marginSlPct = 1.0;
    sym.config.marginRewardPct = 2.0;
    sym.config.autoMode = true;
    capitalQuoteTimestamps.XAUUSD = Date.now();

    for (const w of [waveStates.XAUUSD, manualWaveStates.XAUUSD]) {
      w.waveId = null;
      w.state = 'WAITING_FOR_SIGNAL';
      w.direction = null;
      w.initiationMode = undefined;
      w.leg1Status = 'NONE';
      w.leg1OrderId = null;
      w.leg1PositionId = null;
      w.leg1ActualEntryPrice = 0;
      w.leg1TargetTp = 0;
      w.leg2Status = 'NONE';
      w.leg2OrderId = null;
      w.leg2PositionId = null;
      w.leg2ActualEntryPrice = 0;
      w.leg2TargetTp = 0;
      w.reversalExitPrice = 0;
    }
    audit.length = 0;
  };

  // =========================================================================
  // TEST 1: Supertrend-Based SL Sizing and Pricing in Margin Mode
  // =========================================================================
  console.log('[Test 1] Supertrend SL Distance Sizing & Pricing in Margin Mode');
  {
    resetSymbolAndWaves();
    const sym = symbolsState.XAUUSD;

    const candles: Array<{ timestamp: number; open: number; high: number; low: number; close: number; confirmed: boolean }> = [];
    let ts = 1700000000;
    for (let i = 0; i < 30; i++) {
      candles.push({ timestamp: (ts += 900), open: 3000 + i * 2, high: 3005 + i * 2, low: 2998 + i * 2, close: 3002 + i * 2, confirmed: true });
    }
    candleCache.XAUUSD = candles;
    await recomputeRenkoForSymbol(sym, candles, 3060);

    const stGate = evaluateSupertrendGate(sym);
    assert(stGate.enabled && stGate.value != null, 'Supertrend gate must be active and have a value');
    const stVal = stGate.value!;

    const sizingSt = calculateAutonomousPackageSizing(sym, 3060.0, 3057.5);
    assert(sizingSt.valid, `Supertrend margin sizing failed: ${sizingSt.reason}`);
    assert(sizingSt.qty1 > 0 && sizingSt.qty2 > 0, 'Supertrend sizing must yield valid quantities');

    const stPrices = computeMarginModeSlTpPrices(sym, 'BUY', 3060.0, 3057.5, sizingSt.qty1, sizingSt.qty2);
    assert(stPrices.valid, `Supertrend SL/TP price calculation failed`);
    assert(approxEq(stPrices.slPrice!, stVal, 0.05), `Expected SL price to be anchored to Supertrend ($${stVal}), got $${stPrices.slPrice}`);
    console.log(`  • Supertrend value: $${stVal} | SL price anchored: $${stPrices.slPrice} | TP price: $${stPrices.tpPrice1}`);
    console.log('  PASS: Test 1\n');
  }

  // =========================================================================
  // TEST 2: Dynamic Supertrend Trailing Update on Position SL
  // =========================================================================
  console.log('[Test 2] Dynamic Supertrend Trailing Updates Broker SL on Closed Renko Bricks');
  {
    resetSymbolAndWaves();
    const sym = symbolsState.XAUUSD;
    const ws = waveStates.XAUUSD;
    ws.waveId = 'wave-st-trail';
    ws.state = 'TWO_LEG_ACTIVE';
    ws.direction = 'BUY';
    ws.leg1Status = 'FILLED';
    ws.leg1PositionId = 'pos-st-l1';
    ws.leg1ActualEntryPrice = 3060.0;
    ws.brokerStopLevel = 3045.0;

    const leg1Pos: ActivePosition = {
      id: 'pos-st-l1',
      dealId: 'pos-st-l1',
      accountName: 'Test Live Account',
      epic: 'XAUUSD',
      direction: 'BUY',
      lotIndex: 0,
      size: 0.1,
      entryPrice: 3060.0,
      currentPrice: 3065.0,
      marginPct: 0.5,
      sl: 3045.0,
      tp: 3100.0,
      orderStatus: 'FILLED',
      lotType: 'EDGE_STOP',
      origin: 'AUTO',
      leg: 'LEG1',
      waveId: 'wave-st-trail',
      openTime: new Date().toISOString(),
      unrealizedPnl: 50,
    };
    setTradingTestStateForTest({ positions: [leg1Pos] });
    audit.length = 0;

    const candles = candleCache.XAUUSD;
    if (candles && candles.length > 0) {
      candles.push({ timestamp: Date.now(), open: 3060, high: 3075, low: 3055, close: 3070, confirmed: true });
    }
    await reconcileWaveStateAndEvaluateConfirmedBricks(sym, true);

    const slUpdate = audit.find(a => a.type === 'UPDATE_POSITION_STOP_AND_TP');
    assert(slUpdate && slUpdate.stopLoss != null, 'Expected broker SL update when Supertrend shifts');
    console.log(`  • Dynamic Supertrend SL trailing successfully updated position SL to $${slUpdate.stopLoss}`);
    console.log('  PASS: Test 2\n');
  }

  console.log('======================================================================');
  console.log('  ALL MARGIN SUPERTREND SL & DYNAMIC TRAILING TESTS PASSED CLEANLY.  ');
  console.log('======================================================================');
  process.exit(0);
}

runTests().catch(err => {
  console.error(err);
  process.exit(1);
});
