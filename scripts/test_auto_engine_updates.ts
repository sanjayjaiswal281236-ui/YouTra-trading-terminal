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
  closeAutonomousWaveForSymbol,
  reconcileObservedOpenPositionsForPortfolio,
  isActiveBotStrategyTrade,
  applySymbolConfigUpdate,
  setExecutionFlagsForTest,
  setWorkerLeaderForTest,
  setLastTransportVerificationTsForTest,
  setActiveTestBrokerAdapterForTest,
  setTradingTestStateForTest,
  getTradingTestSnapshotForTest,
  registerManualDealForTest,
  markDealAsObservedManualForTest,
  clearManualRegistriesForTest,
  WORKER_ID,
} from '../server';
import type { Position as ActivePosition } from '../src/types/trading';

function assert(cond: any, msg: string): asserts cond {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

async function runTests() {
  console.log('======================================================================');
  console.log('  YOUTRA — AUTO TRADING ENGINE UPDATES VERIFICATION (REQ 1-4)         ');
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
  process.env.K_REVISION = 'rev-auto-updates-test';

  await testStoreAdapter.setDeploymentAuthority({
    authorizedProductionRevision: 'rev-auto-updates-test',
    authorityState: 'ACTIVE',
    activeFencingEpoch: 300,
    updatedAtMs: Date.now(),
    notes: 'AUTO engine updates test',
  });
  const leaseAcq = await securityStore.acquireOrRenewWorkerLease(
    WORKER_ID,
    60_000,
    'rev-auto-updates-test',
    'test-host',
    Date.now()
  );
  setWorkerLeaderForTest(true, Math.max(1, Number(leaseAcq?.fencingToken || 1)), Date.now() + 60_000);
  setLastTransportVerificationTsForTest(Date.now());

  const audit: Array<{ type: string; epic: string; direction?: string; dealId: string; level?: number }> = [];
  let seq = 5000;

  setActiveTestBrokerAdapterForTest({
    submitWorkingLimitOrder: async params => {
      const dealId = `test-wo-${++seq}`;
      audit.push({
        type: 'SUBMIT_WORKING_LIMIT',
        epic: params.epic,
        direction: params.direction,
        dealId,
        level: params.level,
      });
      return { status: 'ACCEPTED', dealId };
    },
    submitMarketOrder: async params => {
      const dealId = `test-pos-${++seq}`;
      audit.push({
        type: 'SUBMIT_MARKET',
        epic: params.epic,
        direction: params.direction,
        dealId,
      });
      return { status: 'ACCEPTED', dealId, entryPrice: symbolsState[params.epic].cmp || 3900 };
    },
    updatePositionTakeProfit: async (epic, dealId) => {
      audit.push({ type: 'UPDATE_POSITION_TP', epic, dealId });
      return true;
    },
    updatePositionStopAndTp: async (epic, dealId) => {
      audit.push({ type: 'UPDATE_POSITION_STOP_AND_TP', epic, dealId });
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
  });

  portfolios[0] = {
    id: 'cap-test-auto-engine',
    name: 'Test Live Account',
    identifier: 'test-user',
    password: 'test-password',
    apiKey: 'test-key',
    cst: 'test-cst',
    securityToken: 'test-sec',
    accountId: '999999999',
    currency: 'USD',
    balance: 25000,
    equity: 25000,
    marginUsed: 0,
    availableMargin: 25000,
    dayStartEquity: 25000,
    riskMode: 'percent_capital',
    riskPercent: 1.0,
    maxMarginAllocationUsd: 1000,
    leverage: 20,
    connected: true,
    hedgingMode: true,
    circuitBreaker: false,
    symbols: ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'],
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
    minStopOrProfitDistancePts: 0,
    marketStatus: 'TRADEABLE',
    lastQuoteAt: new Date().toISOString(),
    lastSpecsSyncAt: new Date().toISOString(),
  };

  const sym = symbolsState.XAUUSD;
  sym.brokerSpecs = instrumentBrokerSpecs.XAUUSD;
  sym.spread = 0.4;
  sym.brickSize = 0;
  sym.dataSource = 'NONE';
  sym.config.atrLen = 5;
  sym.config.atrDiv = 5;
  sym.config.useCustomAtr = false;
  sym.config.greenBuy = 2;
  sym.config.redSell = 2;
  sym.config.redExit = 1;
  sym.config.greenCover = 1;
  sym.config.lot1MarginPct = 1;
  sym.config.lot2MarginPct = 1;
  sym.config.entryMode = 'while_holds';
  capitalQuoteTimestamps.XAUUSD = Date.now();

  const candles: Array<{ timestamp: number; open: number; high: number; low: number; close: number; confirmed: boolean }> = [];
  let ts = 1700000000;
  for (let i = 0; i < 48; i++) {
    candles.push({ timestamp: (ts += 900), open: 3900, high: 3950, low: 3900, close: 3900, confirmed: true });
  }
  candles.push({ timestamp: (ts += 900), open: 3900, high: 3950, low: 3900, close: 3910, confirmed: true });

  const resetWave = () => {
    const ws = waveStates.XAUUSD;
    ws.waveId = null;
    ws.state = 'WAITING_FOR_SIGNAL';
    ws.direction = null;
    ws.initiationMode = undefined;
    ws.leg1Status = 'NONE';
    ws.leg1OrderId = null;
    ws.leg1PositionId = null;
    ws.leg1ActualEntryPrice = 0;
    ws.leg1TargetTp = 0;
    ws.leg2Status = 'NONE';
    ws.leg2OrderId = null;
    ws.leg2PositionId = null;
    ws.leg2ActualEntryPrice = 0;
    ws.leg2TargetTp = 0;
    ws.rearmWaitNextBrick = false;
    ws.rearmAnchorBrickTs = 0;
    ws.rearmAnchorBrickClose = 0;
    ws.rearmAnchorBrickIdx = 0;
    setTradingTestStateForTest({
      positions: [],
      consumedSignalKeys: { XAUUSD: null },
      completedWaveDir: { XAUUSD: null },
      firstCrossoverWaitSignalKey: { XAUUSD: null },
      clearAutoDealRegistry: true,
    });
    clearManualRegistriesForTest();
  };

  try {
    // -------------------------------------------------------------------------
    // TEST 1: Chart & Broker-terminal isolation
    // -------------------------------------------------------------------------
    console.log('\n[Test 1] Isolating Chart & External Broker-Terminal Trades');
    resetWave();
    sym.config.autoMode = true;
    sym.config.useSupertrend = false;
    sym.config.useHilegaMilega = false;

    const chartBuyPos: ActivePosition = {
      id: 'chart-pos-1',
      dealId: 'chart-pos-1',
      accountName: 'Test Live Account',
      epic: 'XAUUSD',
      direction: 'BUY',
      lotIndex: 0,
      lotType: 'MANUAL_POSITION',
      origin: 'CHART',
      executionCategory: 'CHART',
      ownershipCategory: 'YOUTRA_CHART',
      leg: 'MANUAL',
      waveId: null,
      orderStatus: 'FILLED',
      entryPrice: 3905,
      currentPrice: 3920,
      size: 0.05,
      marginPct: 1,
      sl: 0,
      tp: null,
      openTime: new Date().toISOString(),
      unrealizedPnl: 0.75,
    };
    const brokerExtSellWork: ActivePosition = {
      id: 'ext-broker-wo-1',
      dealId: 'ext-broker-wo-1',
      accountName: 'Test Live Account',
      epic: 'XAUUSD',
      direction: 'SELL',
      lotIndex: 1,
      lotType: 'MANUAL_LIMIT',
      origin: 'MANUAL',
      ownershipCategory: 'CAPITAL_DIRECT_MANUAL',
      leg: 'MANUAL',
      waveId: null,
      orderStatus: 'WORKING',
      entryPrice: 3990,
      currentPrice: 3920,
      size: 0.05,
      marginPct: 1,
      sl: 0,
      tp: null,
      openTime: new Date().toISOString(),
      unrealizedPnl: 0,
    };
    registerManualDealForTest('chart-pos-1', { epic: 'XAUUSD', direction: 'BUY', orderType: 'MARKET' });
    markDealAsObservedManualForTest('ext-broker-wo-1', 'GOLD');
    setTradingTestStateForTest({ positions: [chartBuyPos, brokerExtSellWork] });

    assert(!isActiveBotStrategyTrade(chartBuyPos, 'XAUUSD'), 'Chart trade must not count as bot strategy trade');
    assert(!isActiveBotStrategyTrade(brokerExtSellWork, 'XAUUSD'), 'External broker trade must not count as bot strategy trade');

    candles.push({ timestamp: (ts += 900), open: 3910, high: 3950, low: 3900, close: 3922, confirmed: true });
    await recomputeRenkoForSymbol(sym, candles, 3922);
    assert(waveStates.XAUUSD.state === 'BUY1_PENDING' && Boolean(waveStates.XAUUSD.leg1OrderId), 'AUTO must enter despite open Chart + Broker-terminal trades');

    const autoLeg1Id = waveStates.XAUUSD.leg1OrderId!;
    const pfId = 'iso-test-pf';
    reconcileObservedOpenPositionsForPortfolio(pfId, 'CAPITAL_COM', [
      { dealId: 'chart-pos-1', epic: 'XAUUSD', direction: 'BUY', isAutoOrigin: false },
      { dealId: autoLeg1Id, epic: 'XAUUSD', direction: 'BUY', isAutoOrigin: true },
    ]);
    reconcileObservedOpenPositionsForPortfolio(pfId, 'CAPITAL_COM', [
      { dealId: autoLeg1Id, epic: 'XAUUSD', direction: 'BUY', isAutoOrigin: true },
    ]);
    assert(sym.config.autoMode === true, 'Closing Chart trade must NEVER switch AUTO to MANUAL');

    reconcileObservedOpenPositionsForPortfolio(pfId, 'CAPITAL_COM', []);
    assert((sym.config.autoMode as boolean) === false, 'Force-closing AUTO-origin trade MUST switch AUTO to MANUAL');

    sym.config.autoMode = true;
    await closeAutonomousWaveForSymbol('XAUUSD', 'Cleanup Test 1', 'AUTO');
    const snapAfterClose = getTradingTestSnapshotForTest();
    assert(
      snapAfterClose.positions.some(p => p.id === 'chart-pos-1') &&
        snapAfterClose.positions.some(p => p.id === 'ext-broker-wo-1'),
      'Closing AUTO wave must NEVER modify/close Chart or external Broker-terminal trades'
    );
    console.log('  PASS: Test 1');

    // -------------------------------------------------------------------------
    // TEST 2: Same-cycle re-entry (Supertrend + Hilega-Milega ON)
    // -------------------------------------------------------------------------
    console.log('\n[Test 2] Same-Cycle Re-Entry With Supertrend + Hilega-Milega Both ON');
    resetWave();
    sym.config.autoMode = false;
    sym.config.useSupertrend = true;
    sym.config.stAtrLen = 1;
    sym.config.stFactor = 2.1;
    sym.config.useHilegaMilega = true;
    sym.config.hmRsiLen = 9;
    sym.config.hmWmaLen = 21;
    sym.config.hmEmaLen = 3;

    // Build a clean candle history keeping session range = $50 (brickSize=$10) with >=60 bricks ending in bullish ST + HM
    const t2Candles: Array<{ timestamp: number; open: number; high: number; low: number; close: number; confirmed: boolean }> = [];
    let t2Ts = 1700000000;
    for (let i = 0; i < 48; i++) {
      t2Candles.push({ timestamp: (t2Ts += 900), open: 3900, high: 3950, low: 3900, close: 3900, confirmed: true });
    }
    // Oscillate inside [3902, 3948] to build ~50 bricks while keeping ATR = 50 -> brickSize = 10
    for (let i = 0; i < 16; i++) {
      const c = i % 2 === 0 ? 3948 : 3902;
      t2Candles.push({ timestamp: (t2Ts += 900), open: 3925, high: 3950, low: 3900, close: c, confirmed: true });
    }
    // End with consecutive drop to 3902 then 4-brick climb inside [3900, 3950] so RSI/EMA surge above WMA and ST turns bullish
    t2Candles.push({ timestamp: (t2Ts += 900), open: 3920, high: 3950, low: 3900, close: 3902, confirmed: true });
    t2Candles.push({ timestamp: (t2Ts += 900), open: 3902, high: 3950, low: 3900, close: 3930, confirmed: true });
    t2Candles.push({ timestamp: (t2Ts += 900), open: 3930, high: 3950, low: 3900, close: 3948, confirmed: true });

    sym.brickSize = 0;
    await recomputeRenkoForSymbol(sym, t2Candles, 3948);
    sym.config.autoMode = true;
    await recomputeRenkoForSymbol(sym, t2Candles, 3948, true);
    const w1 = waveStates.XAUUSD.waveId;
    assert(waveStates.XAUUSD.state === 'BUY1_PENDING' && Boolean(w1), 'Wave 1 BUY must open when ST+HM+Renko align');

    await closeAutonomousWaveForSymbol('XAUUSD', 'Test 2 Wave 1 finished in BUY cycle', 'AUTO');
    await recomputeRenkoForSymbol(sym, t2Candles, 3948);
    const w2 = waveStates.XAUUSD.waveId;
    assert(
      waveStates.XAUUSD.state === 'BUY1_PENDING' && waveStates.XAUUSD.direction === 'BUY' && Boolean(w2) && w2 !== w1,
      `Wave 2 BUY must re-enter immediately in the SAME BUY cycle without waiting for opposite reversal (w1=${w1}, w2=${w2})`
    );
    await closeAutonomousWaveForSymbol('XAUUSD', 'Cleanup Test 2', 'AUTO');
    // Restore base candles state for Test 3
    sym.brickSize = 0;
    await recomputeRenkoForSymbol(sym, candles, sym.lastClose || 3922);
    console.log('  PASS: Test 2');

    // -------------------------------------------------------------------------
    // TEST 3: Leg 1 +3B TP hit while Leg 2 unfilled -> immediate same-sweep re-entry
    // -------------------------------------------------------------------------
    console.log('\n[Test 3] Leg 1 +3B TP With Unfilled Leg 2 -> Cancel Leg 2 + Same-Sweep Re-Entry');
    resetWave();
    audit.length = 0;
    sym.config.autoMode = true;
    sym.config.useSupertrend = false;
    sym.config.useHilegaMilega = false;

    const entryClose = sym.lastClose + 22;
    candles.push({ timestamp: (ts += 900), open: sym.lastClose, high: entryClose + 20, low: sym.lastClose, close: entryClose, confirmed: true });
    await recomputeRenkoForSymbol(sym, candles, entryClose + 2);
    const l1Id = waveStates.XAUUSD.leg1OrderId!;
    const l1WaveId = waveStates.XAUUSD.waveId;
    assert(waveStates.XAUUSD.state === 'BUY1_PENDING' && Boolean(l1Id), 'Leg 1 pending expected');

    // Fill Leg 1 -> Leg 2 pending
    const snap1 = getTradingTestSnapshotForTest();
    const l1Pos = snap1.positions.find(p => p.id === l1Id);
    assert(Boolean(l1Pos), 'Leg 1 position object must exist');
    l1Pos!.orderStatus = 'FILLED';
    l1Pos!.lotType = 'EDGE_STOP';
    l1Pos!.entryPrice = waveStates.XAUUSD.leg1SetupPrice;
    await recomputeRenkoForSymbol(sym, candles, entryClose + 2);
    const l2Id = waveStates.XAUUSD.leg2OrderId!;
    assert(
      (waveStates.XAUUSD.state as string) === 'BUY2_PENDING' &&
        (waveStates.XAUUSD.leg2Status as string) === 'PENDING' &&
        Boolean(l2Id),
      'Leg 2 must be PENDING'
    );

    // Push +3B TP confirmed candle -> must close Leg 1, cancel pending Leg 2, and submit NEW Leg 1 in the SAME sweep!
    const callsBefore = audit.length;
    const tpClose = (waveStates.XAUUSD.leg1TargetTp || sym.lastClose + 30) + 2;
    candles.push({ timestamp: (ts += 900), open: sym.lastClose, high: tpClose + 20, low: sym.lastClose, close: tpClose, confirmed: true });
    await recomputeRenkoForSymbol(sym, candles, tpClose + 2);

    const sweepAudit = audit.slice(callsBefore);
    assert(
      sweepAudit.some(c => c.type === 'CLOSE_POSITION' && c.dealId === l1Id),
      'Same sweep must close Leg 1 at +3B TP'
    );
    assert(
      sweepAudit.some(c => c.type === 'CANCEL_WORKING_ORDER' && c.dealId === l2Id),
      'Same sweep must cancel unfilled pending Leg 2'
    );
    assert(
      sweepAudit.some(c => c.type === 'SUBMIT_WORKING_LIMIT' && c.direction === 'BUY'),
      'Same sweep must immediately open next BUY 1 wave'
    );
    assert(
      waveStates.XAUUSD.state === 'BUY1_PENDING' && Boolean(waveStates.XAUUSD.waveId) && waveStates.XAUUSD.waveId !== l1WaveId,
      'Wave state must reflect newly opened same-sweep wave'
    );
    await closeAutonomousWaveForSymbol('XAUUSD', 'Cleanup Test 3', 'AUTO');
    console.log('  PASS: Test 3');

    // -------------------------------------------------------------------------
    // TEST 4: MANUAL -> AUTO & Mid-Run ATR/ST/HM Config Edits
    // -------------------------------------------------------------------------
    console.log('\n[Test 4] Immediate Evaluation On MANUAL -> AUTO Toggle & Mid-Run ATR/ST/HM Edits');
    resetWave();
    sym.config.autoMode = false;
    candleCache.XAUUSD = [...candles];
    await recomputeRenkoForSymbol(sym, candleCache.XAUUSD, tpClose + 2);
    setTradingTestStateForTest({ positions: [chartBuyPos] });

    await applySymbolConfigUpdate('XAUUSD', { autoMode: true }, 'test-req4-a');
    assert(waveStates.XAUUSD.state === 'BUY1_PENDING' && Boolean(waveStates.XAUUSD.waveId), 'MANUAL -> AUTO must evaluate immediately & enter when idle (ignoring Chart trade)');
    const activeWaveBeforeEdit = waveStates.XAUUSD.waveId;
    const activeFrozenBsBeforeEdit = waveStates.XAUUSD.frozenBrickSize;

    await applySymbolConfigUpdate('XAUUSD', { atrLen: 4, atrDiv: 4, useCustomAtr: true, stFactor: 1.9 }, 'test-req4-b');
    assert(
      waveStates.XAUUSD.waveId === activeWaveBeforeEdit && waveStates.XAUUSD.frozenBrickSize === activeFrozenBsBeforeEdit,
      'Updating ATR/ST/HM while an AUTO wave is open must leave active trade untouched'
    );

    await closeAutonomousWaveForSymbol('XAUUSD', 'Test 4 finish wave', 'AUTO');
    setTradingTestStateForTest({
      positions: [chartBuyPos],
      consumedSignalKeys: { XAUUSD: 'BUY@999' },
    });
    await applySymbolConfigUpdate('XAUUSD', { atrLen: 5, atrDiv: 5, useCustomAtr: false }, 'test-req4-c');
    assert(
      waveStates.XAUUSD.state === 'BUY1_PENDING' && Boolean(waveStates.XAUUSD.waveId),
      'Mid-run ATR/ST/HM edit when idle (ignoring Chart trade) must immediately evaluate latest candle and enter'
    );
    await closeAutonomousWaveForSymbol('XAUUSD', 'Cleanup Test 4', 'AUTO');
    console.log('  PASS: Test 4');

    console.log('\nALL 4 AUTO ENGINE UPDATE TESTS PASSED CLEANLY.');
  } finally {
    setActiveTestBrokerAdapterForTest(null);
  }
}

runTests().catch(err => {
  console.error(err);
  process.exit(1);
});
