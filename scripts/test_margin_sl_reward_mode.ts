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
  initiateUnifiedStrategyExecution,
  calculateAutonomousPackageSizing,
  computeMarginModeSlTpPrices,
  applySymbolConfigUpdate,
  persistDurableTradingState,
  restoreDurableTradingStateBeforeExecution,
  setConfiguredMaxMarginAllocationUsd,
  setExecutionFlagsForTest,
  setWorkerLeaderForTest,
  setLastTransportVerificationTsForTest,
  setActiveTestBrokerAdapterForTest,
  setTradingTestStateForTest,
  clearManualRegistriesForTest,
  registerAutonomousDeal,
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
  console.log('  YOUTRA — MARGIN SL % & REWARD % MODE VERIFICATION SUITE             ');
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
  process.env.K_REVISION = 'rev-margin-sl-reward-test';

  await testStoreAdapter.setDeploymentAuthority({
    authorizedProductionRevision: 'rev-margin-sl-reward-test',
    authorityState: 'ACTIVE',
    activeFencingEpoch: 400,
    updatedAtMs: Date.now(),
    notes: 'Margin SL/Reward verification test',
  });
  const leaseAcq = await securityStore.acquireOrRenewWorkerLease(
    WORKER_ID,
    60_000,
    'rev-margin-sl-reward-test',
    'test-host',
    Date.now()
  );
  setWorkerLeaderForTest(true, Math.max(1, Number(leaseAcq?.fencingToken || 1)), Date.now() + 60_000);
  setLastTransportVerificationTsForTest(Date.now());

  interface AuditEvent {
    type: string;
    epic: string;
    direction?: string;
    dealId: string;
    size?: number;
    level?: number;
    stopLoss?: number | null;
    takeProfit?: number | null;
  }
  const audit: AuditEvent[] = [];
  let seq = 8000;

  let nextClosureEvidenceReason: 'TAKE_PROFIT' | 'STOP_LOSS' | 'MANUAL_OR_EXTERNAL' = 'TAKE_PROFIT';
  const closureReasonByDeal: Record<string, 'TAKE_PROFIT' | 'STOP_LOSS' | 'MANUAL_OR_EXTERNAL'> = {};

  setActiveTestBrokerAdapterForTest({
    submitWorkingLimitOrder: async params => {
      const dealId = `test-wo-${++seq}`;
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
      const dealId = `test-pos-${++seq}`;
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
      reason: closureReasonByDeal[dealId] || nextClosureEvidenceReason,
      details: `Simulated broker closure (${closureReasonByDeal[dealId] || nextClosureEvidenceReason}) for ${dealId}`,
      closedPrice: symbolsState[epic]?.cmp || 3020,
    }),
  });

  portfolios[0] = {
    id: 'cap-margin-sl-test',
    name: 'Test Live Account',
    identifier: 'test-user',
    password: 'test-password',
    apiKey: 'test-key',
    cst: 'test-cst',
    securityToken: 'test-sec',
    accountId: '777777777',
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
    symbols: ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'],
  };
  setConfiguredMaxMarginAllocationUsd(1000);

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

  const resetSymbolAndWaves = (allocMode: 'lot' | 'margin') => {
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
    sym.buy1Stop = 3020.0;
    sym.buy2Limit = 3017.5;
    sym.longRevExit = 3010.0;
    sym.longTp = 3035.0;
    sym.config.allocationMode = allocMode;
    sym.config.lot1Size = 0.05;
    sym.config.lot2Size = 0.05;
    sym.config.lot1MarginPct = 0.5;
    sym.config.lot2MarginPct = 0.5;
    sym.config.marginSlPct = 1.0;
    sym.config.marginRewardPct = 1.0;
    sym.config.redExit = 1;
    sym.config.greenCover = 1;
    sym.config.autoMode = true;
    sym.config.useSupertrend = false;
    sym.config.useHilegaMilega = false;
    sym.config.entryMode = 'while_holds';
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
      w.leg1SetupPrice = 0;
      w.leg2Status = 'NONE';
      w.leg2OrderId = null;
      w.leg2PositionId = null;
      w.leg2ActualEntryPrice = 0;
      w.leg2PlannedQty = 0;
      w.leg2MidpointPrice = 0;
      w.leg2TargetTp = 0;
      w.reversalExitPrice = 0;
    }
    audit.length = 0;
  };

  // =========================================================================
  // TEST 1: Lot Mode Regression (AUTO remains +3B TP, NO SL, Leg2 Runner)
  // =========================================================================
  console.log('[Test 1] Lot Mode Regression — AUTO +3B TP, No Broker SL, Leg 2 Runner Unchanged');
  {
    resetSymbolAndWaves('lot');
    const sym = symbolsState.XAUUSD;
    const sizingLot = calculateAutonomousPackageSizing(sym, 3020.0, 3017.5);
    assert(sizingLot.valid, `Lot sizing should succeed: ${sizingLot.reason}`);
    assert(sizingLot.qty1 === 0.05 && sizingLot.qty2 === 0.05, 'Lot sizing must honor lot1Size/lot2Size');

    const initLot = await initiateUnifiedStrategyExecution({
      sym,
      direction: 'BUY',
      initiationMode: 'AUTO',
    });
    assert(initLot.ok, `Lot initiation failed: ${initLot.reason}`);
    const wo = audit.find(a => a.type === 'SUBMIT_WORKING_LIMIT');
    assert(wo, 'Expected Leg 1 LIMIT order in Lot mode');
    assert(wo.size === 0.05, `Expected Leg 1 size 0.05 in Lot mode, got ${wo.size}`);
    assert(wo.takeProfit === 3035.0, `Expected +3B TP 3035.0 in AUTO Lot mode, got ${wo.takeProfit}`);
    assert(wo.stopLoss === null, `Expected NO broker SL in AUTO Lot mode, got ${wo.stopLoss}`);
    console.log('  PASS: Test 1\n');
  }

  // =========================================================================
  // TEST 2: Margin Mode Math & Sizing (1% Margin + Asymmetric SL % / Reward %)
  // =========================================================================
  console.log('[Test 2] Margin Mode Sizing & Equity-Percentage SL / Reward Calculation');
  {
    resetSymbolAndWaves('margin');
    const sym = symbolsState.XAUUSD;
    // $10,000 Equity/Avail: 0.5% + 0.5% = $100 margin budget -> 0.33 + 0.33 = 0.66 lots @ $3020
    const s = calculateAutonomousPackageSizing(sym, 3020.0, 3017.5);
    assert(s.valid, `Margin sizing should succeed: ${s.reason}`);
    assert(s.qty1 === 0.33 && s.qty2 === 0.33, `Expected 0.33 + 0.33 lots, got ${s.qty1} + ${s.qty2}`);
    assert(approxEq(s.plannedRiskUsd, 100.0, 0.01), `Expected 1% SL plannedRiskUsd=$100, got $${s.plannedRiskUsd}`);

    // Test 1% SL ($100) and 1% Reward ($100) for BUY across 0.66 total qty
    const resBuyEq = computeMarginModeSlTpPrices(sym, 'BUY', 3020.0, 3017.5, 0.33, 0.33);
    assert(resBuyEq.valid && resBuyEq.slPrice !== null && resBuyEq.tpPrice1 !== null, 'Expected BUY SL/TP math valid');
    assert(approxEq(resBuyEq.targetSlUsd, 100.0, 0.01), `Expected targetSlUsd=100, got ${resBuyEq.targetSlUsd}`);
    assert(approxEq(resBuyEq.targetRewardUsd, 100.0, 0.01), `Expected targetRewardUsd=100, got ${resBuyEq.targetRewardUsd}`);
    // Combined P&L at slPrice and tpPrice1 around entry1=3020 should equal ~$100
    const buySlLoss = (3020.0 - resBuyEq.slPrice!) * 0.66;
    const buyTpGain = (resBuyEq.tpPrice1! - 3020.0) * 0.66;
    assert(approxEq(buySlLoss, 100.0, 0.25), `Expected combined BUY SL loss ~$100, got $${buySlLoss.toFixed(2)}`);
    assert(approxEq(buyTpGain, 100.0, 0.25), `Expected combined BUY TP gain ~$100, got $${buyTpGain.toFixed(2)}`);

    // Asymmetric custom SL % = 0.8 ($80) and Reward % = 2.0 ($200) for SELL
    sym.config.marginSlPct = 0.8;
    sym.config.marginRewardPct = 2.0;
    const resSellAsym = computeMarginModeSlTpPrices(sym, 'SELL', 3020.0, 3022.5, 0.33, 0.33);
    assert(
      resSellAsym.valid &&
        resSellAsym.slPrice !== null &&
        resSellAsym.tpPrice1 !== null &&
        resSellAsym.slPrice2 !== null &&
        resSellAsym.tpPrice2 !== null,
      'Expected SELL asymmetric SL/TP math valid'
    );
    const sellSlLoss = (resSellAsym.slPrice! - 3020.0) * 0.66;
    const sellTpGain = (3020.0 - resSellAsym.tpPrice1!) * 0.66;
    assert(approxEq(sellSlLoss, 80.0, 0.25), `Expected SELL 0.8% SL loss ~$80, got $${sellSlLoss.toFixed(2)}`);
    assert(approxEq(sellTpGain, 200.0, 0.25), `Expected SELL 2.0% TP gain ~$200, got $${sellTpGain.toFixed(2)}`);
    assert(resSellAsym.slPrice2! > 3022.5 && resSellAsym.tpPrice2! < 3022.5, 'SELL Leg 2 SL must be above entry2 and TP below entry2');
    console.log('  PASS: Test 2\n');
  }

  // =========================================================================
  // TEST 3: Full 2-Leg Margin AUTO Execution + Fill Re-Anchoring + Immediate Re-Entry after TP & SL
  // =========================================================================
  console.log('[Test 3] 2-Leg Margin AUTO Lifecycle, Re-Anchoring on Fill & Immediate Re-Entry after TP and SL');
  {
    resetSymbolAndWaves('margin');
    const sym = symbolsState.XAUUSD;
    sym.config.marginSlPct = 1.0;
    sym.config.marginRewardPct = 2.0; // 1:2 RR -> SL=$100, TP=$200 on $10k equity

    // Build real candles so recomputeRenkoForSymbol -> reconcileWaveStateAndEvaluateConfirmedBricks drives AUTO organically
    const candles: Array<{ timestamp: number; open: number; high: number; low: number; close: number; confirmed: boolean }> = [];
    let ts = 1700000000;
    for (let i = 0; i < 48; i++) {
      candles.push({ timestamp: (ts += 900), open: 3000, high: 3025, low: 3000, close: 3000, confirmed: true });
    }
    candles.push({ timestamp: (ts += 900), open: 3000, high: 3025, low: 3000, close: 3005, confirmed: true });
    candleCache.XAUUSD = candles;
    sym.config.autoMode = false;
    await recomputeRenkoForSymbol(sym, candles, 3005);
    const bSize = sym.brickSize;
    assert(bSize > 0, 'Expected computed brickSize > 0');

    // Feed 2 confirmed green bricks cleanly with AUTO active
    sym.config.autoMode = true;
    const c1 = Math.round((3005 + bSize * 2 + 0.5) * 100) / 100;
    candles.push({ timestamp: (ts += 900), open: 3005, high: c1 + 1, low: 3004, close: c1, confirmed: true });
    sym.cmp = c1;
    sym.bid = Number((sym.cmp - 0.2).toFixed(2));
    sym.ask = Number((sym.cmp + 0.2).toFixed(2));
    capitalQuoteTimestamps.XAUUSD = Date.now();
    await recomputeRenkoForSymbol(sym, candles, sym.cmp);
    assert(sym.trend === 1 && sym.greenRun >= 2, `Expected 2+ green bricks, got trend=${sym.trend} greenRun=${sym.greenRun}`);

    // Wave should already be initiated into BUY1_PENDING by recomputeRenkoForSymbol!
    const ws = waveStates.XAUUSD;
    assert(ws.state === 'BUY1_PENDING', `Expected BUY1_PENDING, got ${ws.state}`);
    const leg1Submit = audit.find(a => a.type === 'SUBMIT_WORKING_LIMIT');
    assert(leg1Submit, 'Expected Leg 1 LIMIT submission');
    assert(leg1Submit.stopLoss != null && leg1Submit.stopLoss < leg1Submit.level!, `Leg 1 must attach margin SL below entry, got SL=${leg1Submit.stopLoss}`);
    assert(leg1Submit.takeProfit != null && leg1Submit.takeProfit > leg1Submit.level!, `Leg 1 must attach margin TP above entry, got TP=${leg1Submit.takeProfit}`);
    const expectedSl = ws.reversalExitPrice;
    const expectedTp = ws.leg1TargetTp;
    assert(approxEq(leg1Submit.stopLoss!, expectedSl, 0.05), 'Leg 1 SL must match wave reversalExitPrice');
    assert(approxEq(leg1Submit.takeProfit!, expectedTp, 0.05), 'Leg 1 TP must match wave leg1TargetTp');

    // Sweep 2: Simulate Leg 1 fill at slight price improvement (-$2 below limit) -> re-anchors SL/TP and submits Leg 2 with SL/TP
    const leg1FillPx = Number((leg1Submit.level! - 2.0).toFixed(2));
    const leg1PosId = 'pos-margin-leg1';
    registerAutonomousDeal({
      dealId: leg1PosId,
      epic: 'XAUUSD',
      waveId: ws.waveId!,
      leg: 'LEG1',
      direction: 'BUY',
      orderId: leg1Submit.dealId,
      bucket: 'AUTO',
    });
    const leg1Pos: ActivePosition = {
      id: leg1PosId,
      dealId: leg1PosId,
      accountName: 'Test Live Account',
      epic: 'XAUUSD',
      direction: 'BUY',
      lotIndex: 0,
      size: leg1Submit.size!,
      entryPrice: leg1FillPx,
      currentPrice: sym.cmp,
      marginPct: 0.5,
      sl: leg1Submit.stopLoss || 0,
      tp: leg1Submit.takeProfit ?? null,
      orderStatus: 'FILLED',
      lotType: 'EDGE_STOP',
      origin: 'AUTO',
      leg: 'LEG1',
      waveId: ws.waveId,
      openTime: new Date().toISOString(),
      unrealizedPnl: 0,
    };
    setTradingTestStateForTest({ positions: [leg1Pos] });
    audit.length = 0;

    await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false);
    assert((ws.state as string) === 'BUY2_PENDING', `Expected BUY2_PENDING after Leg 1 fill, got ${ws.state}`);
    const leg1Update = audit.find(a => a.type === 'UPDATE_POSITION_STOP_AND_TP' && a.dealId === leg1PosId);
    assert(leg1Update, 'Expected Leg 1 SL/TP to be re-anchored around actual fill price');
    assert(leg1Update.stopLoss != null && leg1Update.takeProfit != null, 'Re-anchored SL & TP must both be non-null');

    const leg2Submit = audit.find(a => a.type === 'SUBMIT_WORKING_LIMIT');
    assert(leg2Submit, 'Expected Leg 2 LIMIT order after Leg 1 fill');
    assert(leg2Submit.stopLoss != null && leg2Submit.stopLoss < leg2Submit.level!, 'Leg 2 must attach margin SL below Leg 2 entry');
    assert(leg2Submit.takeProfit != null && leg2Submit.takeProfit > leg2Submit.level!, 'Leg 2 must attach margin TP above Leg 2 entry');

    // Sweep 3: Simulate Leg 2 fill -> updatePositionStopAndTp keeps both SL & TP (never sets TP to null)
    const leg2PosId = 'pos-margin-leg2';
    registerAutonomousDeal({
      dealId: leg2PosId,
      epic: 'XAUUSD',
      waveId: ws.waveId!,
      leg: 'LEG2',
      direction: 'BUY',
      orderId: leg2Submit.dealId,
      bucket: 'AUTO',
    });
    const leg2Pos: ActivePosition = {
      id: leg2PosId,
      dealId: leg2PosId,
      accountName: 'Test Live Account',
      epic: 'XAUUSD',
      direction: 'BUY',
      lotIndex: 1,
      size: leg2Submit.size!,
      entryPrice: leg2Submit.level!,
      currentPrice: sym.cmp,
      marginPct: 0.5,
      sl: leg2Submit.stopLoss || 0,
      tp: leg2Submit.takeProfit ?? null,
      orderStatus: 'FILLED',
      lotType: 'PULLBACK_50',
      origin: 'AUTO',
      leg: 'LEG2',
      waveId: ws.waveId,
      openTime: new Date().toISOString(),
      unrealizedPnl: 0,
    };
    setTradingTestStateForTest({ positions: [leg1Pos, leg2Pos] });
    audit.length = 0;

    await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false);
    assert((ws.state as string) === 'TWO_LEG_ACTIVE', `Expected TWO_LEG_ACTIVE after Leg 2 fill, got ${ws.state}`);
    const leg2Update = audit.find(a => a.type === 'UPDATE_POSITION_STOP_AND_TP' && a.dealId === leg2PosId);
    assert(leg2Update && leg2Update.takeProfit !== null && leg2Update.stopLoss !== null, 'Leg 2 fill update must keep BOTH non-null SL and TP in margin mode');

    // Sweep 4: Simulate both legs hitting Margin TP (positions vanish while price >= TP) -> wave clears AND AUTO re-enters immediately on the very same sweep!
    nextClosureEvidenceReason = 'TAKE_PROFIT';
    closureReasonByDeal[leg1PosId] = 'TAKE_PROFIT';
    closureReasonByDeal[leg2PosId] = 'TAKE_PROFIT';
    sym.cmp = Number((ws.leg1TargetTp + 2.0).toFixed(2));
    sym.bid = Number((sym.cmp - 0.2).toFixed(2));
    sym.ask = Number((sym.cmp + 0.2).toFixed(2));
    setTradingTestStateForTest({ positions: [] });
    audit.length = 0;

    await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false);
    const reEntryOrder = audit.find(a => a.type === 'SUBMIT_WORKING_LIMIT' || a.type === 'SUBMIT_MARKET');
    assert(reEntryOrder, 'Expected immediate AUTO re-entry on the same sweep after Margin TP completion');
    assert(ws.state === 'BUY1_PENDING' || ws.state === 'BUY1_FILLED', `Expected fresh wave after immediate re-entry, got ${ws.state}`);

    // Sweep 5: Simulate Leg 1 filling and then hitting Margin SL (positions vanish while price <= SL) -> wave clears cleanly & ready/re-enters without changing autoMode!
    const reentryOrderId = ws.leg1OrderId!;
    const slPosId = 'pos-margin-sl-hit';
    registerAutonomousDeal({
      dealId: slPosId,
      epic: 'XAUUSD',
      waveId: ws.waveId!,
      leg: 'LEG1',
      direction: 'BUY',
      orderId: reentryOrderId,
      bucket: 'AUTO',
    });
    setTradingTestStateForTest({
      positions: [
        {
          id: slPosId,
          dealId: slPosId,
          accountName: 'Test Live Account',
          epic: 'XAUUSD',
          direction: 'BUY',
          lotIndex: 0,
          size: reEntryOrder.size || 0.33,
          entryPrice: sym.cmp,
          currentPrice: sym.cmp,
          marginPct: 0.5,
          sl: ws.reversalExitPrice || 0,
          tp: ws.leg1TargetTp,
          orderStatus: 'FILLED',
          lotType: 'EDGE_STOP',
          origin: 'AUTO',
          leg: 'LEG1',
          waveId: ws.waveId,
          openTime: new Date().toISOString(),
          unrealizedPnl: 0,
        },
      ],
    });
    await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false);
    assert((ws.state as string) === 'BUY2_PENDING', 'Expected BUY2_PENDING on second wave before SL test');

    // Now simulate broker SL closing Leg 1 and broker/cleanup cancelling Leg 2 -> all positions & working orders gone at SL price
    nextClosureEvidenceReason = 'STOP_LOSS';
    closureReasonByDeal[slPosId] = 'STOP_LOSS';
    const slHitPrice = Number((ws.reversalExitPrice - 1.0).toFixed(2));
    sym.cmp = slHitPrice;
    sym.bid = Number((slHitPrice - 0.2).toFixed(2));
    sym.ask = Number((slHitPrice + 0.2).toFixed(2));
    setTradingTestStateForTest({ positions: [] });
    audit.length = 0;

    const waveIdBeforeSl = ws.waveId;
    await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false);
    assert(sym.config.autoMode === true, 'Broker SL closure must keep autoMode === true (never switch to MANUAL)');
    const postSlState = ws.state as string;
    assert(
      ws.waveId !== waveIdBeforeSl &&
        (postSlState === 'WAITING_FOR_NEXT_SIGNAL' ||
          postSlState === 'BUY1_PENDING' ||
          postSlState === 'BUY1_FILLED' ||
          postSlState === 'BUY2_PENDING'),
      `Expected previous wave cleared & unlocked/re-entered after SL closure, got state=${postSlState} waveId=${ws.waveId}`
    );
    console.log('  PASS: Test 3\n');
  }

  // =========================================================================
  // TEST 4: Config Updates Never Affect Live Positions/Mode & Persist Durably
  // =========================================================================
  console.log('[Test 4] Margin SL/Reward Edits Preserve Open Positions & AUTO Mode + Persist Durably');
  {
    resetSymbolAndWaves('lot');
    const sym = symbolsState.XAUUSD;
    sym.config.autoMode = true;
    const ws = waveStates.XAUUSD;
    ws.waveId = 'wave-live-untouched';
    ws.state = 'BUY2_PENDING';
    ws.direction = 'BUY';
    ws.initiationMode = 'AUTO';
    ws.leg1Status = 'FILLED';
    ws.leg1PositionId = 'pos-live-untouched';
    ws.leg2Status = 'PENDING';
    ws.leg2OrderId = 'wo-live-untouched';
    registerAutonomousDeal({
      dealId: 'pos-live-untouched',
      epic: 'XAUUSD',
      waveId: 'wave-live-untouched',
      leg: 'LEG1',
      direction: 'BUY',
      bucket: 'AUTO',
    });
    setTradingTestStateForTest({
      positions: [
        {
          id: 'pos-live-untouched',
          dealId: 'pos-live-untouched',
          accountName: 'Test Live Account',
          epic: 'XAUUSD',
          direction: 'BUY',
          lotIndex: 0,
          size: 0.05,
          entryPrice: 3020.0,
          currentPrice: 3022.0,
          marginPct: 0.5,
          sl: 0,
          tp: 3035.0,
          orderStatus: 'FILLED',
          lotType: 'EDGE_STOP',
          origin: 'AUTO',
          leg: 'LEG1',
          waveId: 'wave-live-untouched',
          openTime: new Date().toISOString(),
          unrealizedPnl: 15,
        },
        {
          id: 'wo-live-untouched',
          dealId: 'wo-live-untouched',
          accountName: 'Test Live Account',
          epic: 'XAUUSD',
          direction: 'BUY',
          lotIndex: 1,
          size: 0.05,
          entryPrice: 3017.5,
          currentPrice: 3022.0,
          marginPct: 0.5,
          sl: 0,
          tp: null,
          orderStatus: 'WORKING',
          lotType: 'EDGE_STOP',
          origin: 'AUTO',
          leg: 'LEG2',
          waveId: 'wave-live-untouched',
          openTime: new Date().toISOString(),
          unrealizedPnl: 0,
        },
      ],
    });
    audit.length = 0;

    // Operator switches to Margin mode and sets SL=1.5%, Reward=2.5% mid-run
    const upd = await applySymbolConfigUpdate(
      'XAUUSD',
      {
        allocationMode: 'margin',
        lot1MarginPct: 0.6,
        lot2MarginPct: 0.4,
        marginSlPct: 1.5,
        marginRewardPct: 2.5,
      },
      'UI_OPERATOR'
    );
    assert(!('error' in upd), `Config update failed: ${'error' in upd ? upd.error : ''}`);
    assert(sym.config.autoMode === true, 'Config edit must NEVER switch AUTO to MANUAL');
    assert(ws.state === 'BUY2_PENDING', 'Config edit must NEVER alter live wave state');
    assert(
      !audit.some(a => a.type === 'CLOSE_POSITION' || a.type === 'CANCEL_WORKING_ORDER' || a.type === 'UPDATE_POSITION_STOP_AND_TP'),
      'Switching to margin mode or changing SL/Reward % must NEVER modify or close live open positions/orders'
    );

    // Verify durable persistence + restart hydration
    const persistRes = await persistDurableTradingState({
      allowOperatorRecoveryWithoutLease: true,
      source: 'OPERATOR_RECOVERY',
    });
    assert(persistRes.ok, `Persist failed: ${persistRes.reason}`);

    // Scramble in-memory values before simulating restart hydration
    sym.config.allocationMode = 'lot';
    sym.config.marginSlPct = 9.9;
    sym.config.marginRewardPct = 9.9;
    sym.config.lot1MarginPct = 5.0;

    const hyd = await restoreDurableTradingStateBeforeExecution();
    assert(hyd.ok, `Hydration failed: ${hyd.reason}`);
    assert((sym.config.allocationMode as string) === 'margin', `Expected allocationMode='margin' hydrated, got ${sym.config.allocationMode}`);
    assert(sym.config.marginSlPct === 1.5, `Expected marginSlPct=1.5 hydrated, got ${sym.config.marginSlPct}`);
    assert(sym.config.marginRewardPct === 2.5, `Expected marginRewardPct=2.5 hydrated, got ${sym.config.marginRewardPct}`);
    assert(sym.config.lot1MarginPct === 0.6 && sym.config.lot2MarginPct === 0.4, 'Expected lot1MarginPct/lot2MarginPct hydrated');
    console.log('  PASS: Test 4\n');
  }

  console.log('======================================================================');
  console.log('  ALL 4 MARGIN SL % & REWARD % VERIFICATION TESTS PASSED CLEANLY.');
  console.log('======================================================================');
  process.exit(0);
}

runTests().catch(err => {
  console.error(err);
  process.exit(1);
});
