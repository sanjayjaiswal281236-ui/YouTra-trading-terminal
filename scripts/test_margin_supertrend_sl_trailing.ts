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
  populateReadOnlyChartSignalLevelsForSymbol,
  calculateAutonomousPackageSizing,
  computeMarginModeSlTpPrices,
  evaluateSupertrendGate,
  evaluateHilegaMilegaGate,
  initiateUnifiedStrategyExecution,
  inspectBrokerPositionClosureReason,
  inspectBrokerWorkingOrderDisappearance,
  registerAutonomousDeal,
  setExecutionFlagsForTest,
  setWorkerLeaderForTest,
  setLastTransportVerificationTsForTest,
  setActiveTestBrokerAdapterForTest,
  setTradingTestStateForTest,
  clearManualRegistriesForTest,
  WORKER_ID,
} from '../server';
import type { Position as ActivePosition, RenkoBrick } from '../src/types/trading';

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
  console.log('  YOUTRA — RISK-FIRST ST SIZING, TRAILING, DUAL EXIT & BUG TESTS      ');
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
  let marketSlippageDelta = 0;
  let forceWorkingOrderTransientDisappearance = false;

  const installTestAdapter = () => {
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
        const fillPx = (symbolsState[params.epic].cmp || 3020) + marketSlippageDelta;
        audit.push({
          type: 'SUBMIT_MARKET',
          epic: params.epic,
          direction: params.direction,
          dealId,
          size: params.size,
          level: fillPx,
          stopLoss: params.sl ?? null,
          takeProfit: params.tp ?? null,
        });
        return { status: 'ACCEPTED', dealId, entryPrice: fillPx };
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
      updateWorkingOrderStopAndTp: async (epic, dealId, level, stopLevel, profitLevel) => {
        audit.push({
          type: 'UPDATE_WORKING_ORDER_STOP_AND_TP',
          epic,
          dealId,
          level,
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
      getWorkingOrderDisappearanceEvidence: async (_epic, orderDealId) => {
        if (forceWorkingOrderTransientDisappearance) {
          return {
            status: 'TRANSIENT_FETCH_ERROR',
            details: `Simulated HTTP 500 verifying ${orderDealId}`,
          };
        }
        return {
          status: 'CONFIRMED_CANCELLED_OR_EXPIRED',
          details: `Simulated cancellation of ${orderDealId}`,
        };
      },
    });
  };
  installTestAdapter();

  const resetPortfolio = (overrides: Partial<typeof portfolios[0]> = {}) => {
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
      ...overrides,
    };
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
    installTestAdapter();
    resetPortfolio();
    marketSlippageDelta = 0;
    forceWorkingOrderTransientDisappearance = false;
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
    sym.config.useHilegaMilega = false;
    sym.config.stAtrLen = 1;
    sym.config.stFactor = 1.0;
    sym.config.lot1Size = 0.12;
    sym.config.lot2Size = 0.12;
    sym.config.lot1MarginPct = 0.5;
    sym.config.lot2MarginPct = 0.5;
    sym.config.marginSlPct = 1.0;
    sym.config.marginRewardPct = 2.0;
    sym.config.autoMode = true;
    sym.config.greenBuy = 1;
    sym.config.redSell = 1;
    sym.config.redExit = 1;
    sym.config.greenCover = 1;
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
      w.leg1PlannedQty = 0;
      w.leg1TargetTp = 0;
      w.leg2Status = 'NONE';
      w.leg2OrderId = null;
      w.leg2PositionId = null;
      w.leg2ActualEntryPrice = 0;
      w.leg2PlannedQty = 0;
      w.leg2TargetTp = 0;
      w.useStTrailingSl = false;
      w.equitySlDistance = 0;
      w.equityTpDistance = 0;
      w.leg1StopLoss = null;
      w.leg2StopLoss = null;
      w.brokerStopLevel = null;
      w.brokerStopVerified = false;
      w.entryCandleTs = null;
      w.entrySignalTs = null;
      w.reversalExitPrice = 0;
      w.frozenBrickSize = 0;
      w.peakFavorableClose = 0;
      w.leg2BreakevenArmed = false;
      w.leg2Stage2TrailActive = false;
      w.earlyHalfCutDone = false;
    }
    audit.length = 0;
  };

  const buildBullishCandles = async (sym: typeof symbolsState.XAUUSD, basePrice = 3000) => {
    const candles: Array<{ timestamp: number; open: number; high: number; low: number; close: number; confirmed: boolean }> = [];
    let ts = 1700000000;
    for (let i = 0; i < 30; i++) {
      candles.push({
        timestamp: (ts += 900),
        open: basePrice + i * 2,
        high: basePrice + 5 + i * 2,
        low: basePrice - 2 + i * 2,
        close: basePrice + 2 + i * 2,
        confirmed: true,
      });
    }
    candleCache.XAUUSD = candles;
    await recomputeRenkoForSymbol(sym, candles, basePrice + 60);
    return candles;
  };

  // =========================================================================
  // TEST 1: Option 2 Risk-First 50/50 ST Sizing, Cap/95% Scaling & Guards
  // =========================================================================
  console.log('[Test 1] Option 2 Risk-First ST Sizing, Cap/95% Scaling & Mode Isolation');
  {
    resetSymbolAndWaves();
    const sym = symbolsState.XAUUSD;
    sym.config.autoMode = false;
    await buildBullishCandles(sym, 3000);
    sym.config.autoMode = true;

    const stGate = evaluateSupertrendGate(sym);
    assert(stGate.enabled && stGate.value != null && stGate.buyEntryPassed, 'Supertrend gate must be BULLISH');
    const stVal = stGate.value!;

    // Equity = $10,000, SL% = 1.0 -> $100 total risk -> $50 per leg.
    // Set Cap ($) = $5000 so risk budget governs without Cap binding first
    resetPortfolio({ availableMargin: 10000, equity: 10000, maxMarginAllocationUsd: 5000 });
    const entry1 = 3060.0;
    const entry2 = 3057.5;
    const d1 = Math.abs(entry1 - stVal);
    const d2 = Math.abs(entry2 - stVal);
    const expQ1 = Math.max(0.01, Math.floor(50 / d1 / 0.01) * 0.01);
    const expQ2 = Math.max(0.01, Math.floor(50 / d2 / 0.01) * 0.01);

    const sizingAuto = calculateAutonomousPackageSizing(sym, entry1, entry2, null, { mode: 'AUTO' });
    assert(sizingAuto.valid, `Risk-first ST sizing failed: ${sizingAuto.reason}`);
    assert(approxEq(sizingAuto.qty1, expQ1, 1e-4), `Expected qty1=${expQ1}, got ${sizingAuto.qty1}`);
    assert(approxEq(sizingAuto.qty2, expQ2, 1e-4), `Expected qty2=${expQ2}, got ${sizingAuto.qty2}`);
    // Does NOT overwrite lot1Size/lot2Size
    assert(sym.config.lot1Size === 0.12 && sym.config.lot2Size === 0.12, 'Margin sizing must never mutate sym.config.lot1Size/lot2Size');

    const pricesAuto = computeMarginModeSlTpPrices(sym, 'BUY', entry1, entry2, sizingAuto.qty1, sizingAuto.qty2, { mode: 'AUTO' });
    assert(pricesAuto.valid, 'Risk-first ST SL/TP calculation failed');
    assert(approxEq(pricesAuto.slPrice!, stVal, 0.05), `Expected SL=${stVal}, got ${pricesAuto.slPrice}`);
    // Reward% = 2.0 -> $200 equity reward / (qty1 + qty2)
    const expTpDist = 200 / (sizingAuto.qty1 + sizingAuto.qty2);
    assert(approxEq(pricesAuto.tpPrice1!, entry1 + expTpDist, 0.05), `Expected TP1=${entry1 + expTpDist}, got ${pricesAuto.tpPrice1}`);

    // Cap ($) binding: Cap = $500 -> should scale down qty1+qty2 so required margin <= $500
    resetPortfolio({ availableMargin: 10000, equity: 10000, maxMarginAllocationUsd: 500 });
    const cappedSizing = calculateAutonomousPackageSizing(sym, entry1, entry2, null, { mode: 'AUTO' });
    assert(cappedSizing.valid, `Expected Cap=$500 to scale down cleanly, got: ${cappedSizing.reason}`);
    assert(cappedSizing.totalRequiredMargin <= 500 + 0.01, `Scaled margin ${cappedSizing.totalRequiredMargin} exceeded Cap $500`);

    // 95% Available Funds binding: availableMargin = $2.50 -> 95% = $2.375 < min two-leg margin (~$3.06) -> FAIL CLOSED!
    resetPortfolio({ availableMargin: 2.5, equity: 10000, maxMarginAllocationUsd: 500 });
    const failClosedAvail = calculateAutonomousPackageSizing(sym, entry1, entry2, null, { mode: 'AUTO' });
    assert(!failClosedAvail.valid, 'Expected fail-closed when [minLot, minLot] exceeds 95% available funds');

    // Tiny Cap ($2) even with plenty of available funds -> FAIL CLOSED!
    resetPortfolio({ availableMargin: 10000, equity: 10000, maxMarginAllocationUsd: 2.0 });
    const failClosedCap = calculateAutonomousPackageSizing(sym, entry1, entry2, null, { mode: 'AUTO' });
    assert(!failClosedCap.valid, 'Expected fail-closed when [minLot, minLot] exceeds Cap ($)');

    // Isolation check 1: MANUAL + Margin + ST uses Margin % sizing (0.5% + 0.5%), NOT Risk-First
    resetPortfolio({ availableMargin: 10000, equity: 10000, maxMarginAllocationUsd: 5000 });
    const manualSizing = calculateAutonomousPackageSizing(sym, entry1, entry2, null, { mode: 'MANUAL' });
    assert(manualSizing.valid, `MANUAL margin sizing failed: ${manualSizing.reason}`);
    assert(!approxEq(manualSizing.qty1, sizingAuto.qty1, 0.05), 'MANUAL + Margin must remain unchanged Margin-% sizing');

    // Isolation check 2: AUTO + Margin + ST OFF preserves standard Margin % + Equity SL%
    sym.config.useSupertrend = false;
    const stOffSizing = calculateAutonomousPackageSizing(sym, entry1, entry2, null, { mode: 'AUTO' });
    assert(stOffSizing.valid && approxEq(stOffSizing.qty1, manualSizing.qty1, 0.01), 'AUTO + Margin (ST OFF) must remain unchanged Margin-% sizing');
    const stOffPrices = computeMarginModeSlTpPrices(sym, 'BUY', entry1, entry2, stOffSizing.qty1, stOffSizing.qty2, { mode: 'AUTO' });
    assert(stOffPrices.valid && !approxEq(stOffPrices.slPrice!, stVal, 0.5), 'AUTO + Margin (ST OFF) must use Equity SL%, not ST');

    console.log(`  • AUTO ST Risk Qty: L1=${sizingAuto.qty1}, L2=${sizingAuto.qty2} | SL=$${pricesAuto.slPrice} (ST=$${stVal}) | TP1=$${pricesAuto.tpPrice1}`);
    console.log('  PASS: Test 1\n');
  }

  // =========================================================================
  // TEST 2: Dynamic Supertrend SL Trailing (Open L1, Open L2 & Pending L2)
  // =========================================================================
  console.log('[Test 2] Dynamic ST Trailing Across Open L1, Open L2 & Pending L2 (Monotonic)');
  {
    resetSymbolAndWaves();
    const sym = symbolsState.XAUUSD;
    const ws = waveStates.XAUUSD;
    sym.config.autoMode = false;
    const candles = await buildBullishCandles(sym, 3000);
    sym.config.autoMode = true;
    sym.cmp = 3070.0;
    sym.bid = 3069.8;
    sym.ask = 3070.2;

    ws.waveId = 'wave-st-trail';
    ws.state = 'BUY2_PENDING';
    ws.direction = 'BUY';
    ws.useStTrailingSl = true;
    ws.entryCandleTs = candles[candles.length - 1].timestamp - 10;
    ws.leg1Status = 'FILLED';
    ws.leg1PositionId = 'pos-st-l1';
    ws.leg1ActualEntryPrice = 3060.0;
    ws.leg1PlannedQty = 1.0;
    ws.leg1TargetTp = 3150.0;
    ws.leg2Status = 'PENDING';
    ws.leg2OrderId = 'wo-st-l2';
    ws.leg2MidpointPrice = 3062.0; // valid pending entry & > newStSl
    ws.leg2PlannedQty = 1.0;
    ws.leg2TargetTp = 3150.0;
    ws.brokerStopLevel = 3045.0;
    ws.reversalExitPrice = 3045.0;

    const leg1Pos: ActivePosition = {
      id: 'pos-st-l1',
      dealId: 'pos-st-l1',
      accountName: 'Test Live Account',
      epic: 'XAUUSD',
      direction: 'BUY',
      lotIndex: 0,
      size: 1.0,
      entryPrice: 3060.0,
      currentPrice: 3070.0,
      marginPct: 0.5,
      sl: 3045.0,
      tp: 3150.0,
      orderStatus: 'FILLED',
      lotType: 'EDGE_STOP',
      origin: 'AUTO',
      leg: 'LEG1',
      waveId: 'wave-st-trail',
      openTime: new Date().toISOString(),
      unrealizedPnl: 10,
    };
    const leg2Wo: ActivePosition = {
      id: 'wo-st-l2',
      dealId: 'wo-st-l2',
      accountName: 'Test Live Account',
      epic: 'XAUUSD',
      direction: 'BUY',
      lotIndex: 1,
      size: 1.0,
      entryPrice: 3062.0,
      currentPrice: 3070.0,
      marginPct: 0.5,
      sl: 3045.0,
      tp: 3150.0,
      orderStatus: 'WORKING',
      lotType: 'PULLBACK_50',
      origin: 'AUTO',
      leg: 'LEG2',
      waveId: 'wave-st-trail',
      openTime: new Date().toISOString(),
      unrealizedPnl: 0,
    };
    registerAutonomousDeal({ dealId: 'pos-st-l1', epic: 'XAUUSD', waveId: 'wave-st-trail', leg: 'LEG1', direction: 'BUY', bucket: 'AUTO' });
    registerAutonomousDeal({ dealId: 'wo-st-l2', epic: 'XAUUSD', waveId: 'wave-st-trail', leg: 'LEG2', direction: 'BUY', orderId: 'wo-st-l2', bucket: 'AUTO' });
    setTradingTestStateForTest({ positions: [leg1Pos, leg2Wo] });
    audit.length = 0;

    // Push higher confirmed candle so ST shifts upward above 3045
    candles.push({ timestamp: candles[candles.length - 1].timestamp + 900, open: 3062, high: 3075, low: 3058, close: 3070, confirmed: true });
    await recomputeRenkoForSymbol(sym, candles, 3070);
    sym.cmp = 3075.0;
    sym.bid = 3074.8;
    sym.ask = 3075.2;

    await reconcileWaveStateAndEvaluateConfirmedBricks(sym, true);

    const posSlUpdate = audit.find(a => a.type === 'UPDATE_POSITION_STOP_AND_TP' && a.dealId === 'pos-st-l1');
    const woSlUpdate = audit.find(a => a.type === 'UPDATE_WORKING_ORDER_STOP_AND_TP' && a.dealId === 'wo-st-l2');
    assert(posSlUpdate && posSlUpdate.stopLoss != null && posSlUpdate.stopLoss > 3045.0, 'Expected open Leg 1 SL raised favorably');
    assert(woSlUpdate && woSlUpdate.stopLoss != null && approxEq(woSlUpdate.stopLoss, posSlUpdate.stopLoss!, 1e-4), 'Expected pending Leg 2 working order SL raised synchronously');
    assert(approxEq(ws.brokerStopLevel!, posSlUpdate.stopLoss!, 1e-4), 'Expected ws.brokerStopLevel updated to trailed ST value');

    // Attempt backward (lower) SL when pre-set brokerStopLevel is higher -> must NEVER widen SL!
    const tightenedBefore = ws.brokerStopLevel!;
    ws.brokerStopLevel = tightenedBefore + 20; // simulate already tighter SL above current ST
    audit.length = 0;
    await reconcileWaveStateAndEvaluateConfirmedBricks(sym, true);
    assert(!audit.some(a => a.type === 'UPDATE_POSITION_STOP_AND_TP'), 'Dynamic ST trailing must NEVER widen SL unfavorably');

    console.log(`  • Dynamic ST SL trailing updated L1 + pending L2 to $${posSlUpdate.stopLoss} and blocked unfavorable widening`);
    console.log('  PASS: Test 2\n');
  }

  // =========================================================================
  // TEST 3: Slippage SL Anchor, No Lot Config Overwrite, Deferred L2 Tight SL
  // =========================================================================
  // TEST 3: Slippage Fill Anchor, Zero Broker SL in AUTO & Planned Qtys
  // =========================================================================
  console.log('[Test 3] Slippage Fill-Anchored TP/Midpoint, Wave Planned Qtys & Zero Broker SL in AUTO');
  {
    resetSymbolAndWaves();
    const sym = symbolsState.XAUUSD;
    sym.config.autoMode = false;
    const candles = await buildBullishCandles(sym, 3000);
    sym.config.autoMode = true;
    const stVal = evaluateSupertrendGate(sym).value!;
    sym.cmp = 3060.0;
    sym.bid = 3059.8;
    sym.ask = 3060.2;
    sym.buy1Stop = 3060.0;
    sym.buy2Limit = 3057.5;
    sym.longTp = 3150.0;
    sym.longRevExit = stVal;
    resetPortfolio({ availableMargin: 10000, equity: 10000, maxMarginAllocationUsd: 5000 });
    sym.config.lot1Size = 0.07; // distinctive sentinel
    sym.config.lot2Size = 0.09; // distinctive sentinel
    marketSlippageDelta = -1.2; // Simulate negative slippage on MARKET entry (fills at 3058.8)

    const exec = await initiateUnifiedStrategyExecution({
      sym,
      direction: 'BUY',
      initiationMode: 'AUTO',
      signalKey: `test-slip-${Date.now()}`,
    });
    assert(exec.ok, `Execution failed: ${exec.reason}`);

    // lot1Size / lot2Size untouched!
    assert(sym.config.lot1Size === 0.07 && sym.config.lot2Size === 0.09, 'Margin execution must not overwrite config.lot1Size/lot2Size');
    const ws = waveStates.XAUUSD;
    assert((ws.leg1PlannedQty ?? 0) > 0 && (ws.leg2PlannedQty ?? 0) > 0, 'Wave must persist leg1PlannedQty and leg2PlannedQty');
    assert(ws.useStTrailingSl === false, 'AUTO mode must keep useStTrailingSl=false (zero broker SL)');
    assert(ws.brokerStopLevel === null && ws.leg1StopLoss === null && ws.leg2StopLoss === null, 'AUTO mode must keep wave SL fields null');

    const l1SlUpd = audit.find(a => a.type === 'UPDATE_POSITION_STOP_AND_TP' && a.dealId === ws.leg1PositionId);
    const l1InitSubmit = audit.find(a => a.type === 'SUBMIT_MARKET');
    const l2InitSubmit = audit.find(a => a.type === 'SUBMIT_WORKING_LIMIT');
    const l1TpUpd = audit.find(a => a.type === 'UPDATE_POSITION_TP' && a.dealId === ws.leg1PositionId);
    assert(!l1SlUpd, 'AUTO mode must never send UPDATE_POSITION_STOP_AND_TP');
    assert(l1InitSubmit?.stopLoss == null, `AUTO MARKET Leg 1 must send SL=null, got ${l1InitSubmit?.stopLoss}`);
    assert(l2InitSubmit?.stopLoss == null, `AUTO LIMIT Leg 2 must send SL=null, got ${l2InitSubmit?.stopLoss}`);
    assert(approxEq(ws.leg1ActualEntryPrice, 3058.8, 0.01), `Expected Leg 1 fill @ 3058.8, got ${ws.leg1ActualEntryPrice}`);
    assert(l1TpUpd && approxEq(l1TpUpd.takeProfit!, ws.leg1TargetTp, 0.05), 'Slippage must amend Leg 1 broker TP to fill-anchored target');
    assert(approxEq(ws.leg2MidpointPrice, 3058.8 - 0.5 * sym.brickSize, 0.05), `Leg 2 midpoint must anchor to slipped Leg 1 fill (${ws.leg2MidpointPrice})`);
    assert(candles.length > 0, 'Candles must remain populated');

    console.log(`  • Slippage L1 fill=$${ws.leg1ActualEntryPrice}, L2 midpoint=$${ws.leg2MidpointPrice}, TP=$${ws.leg1TargetTp}, Zero Broker SL enforced`);
    console.log('  PASS: Test 3\n');
  }

  // =========================================================================
  // TEST 4: Dual ST+HM Mode Mirrored AND Exit & Early-Loss Half-Cut
  // =========================================================================
  console.log('[Test 4] Dual Indicator Mode (ST + HM) Early-Loss Half-Cut & Mirrored AND Exit');
  {
    // Subtest A: HM flips bearish first while ST remains bullish -> 50% Early-Loss Half-Cut closes L1 only, holds L2 until ST also flips
    resetSymbolAndWaves();
    const sym = symbolsState.XAUUSD;
    sym.config.useSupertrend = true;
    sym.config.useHilegaMilega = true;
    sym.config.stAtrLen = 5;
    sym.config.stFactor = 3.0; // wider band so ST stays bullish during mild dip

    const baseBricks: RenkoBrick[] = [];
    let ts = 1700000000;
    for (let i = 0; i < 35; i++) {
      const open = 3000 + i * 5;
      const close = open + 5;
      baseBricks.push({
        index: i,
        open,
        close,
        high: Math.max(open, close),
        low: Math.min(open, close),
        direction: 1,
        timestamp: (ts += 900),
        time: new Date(ts).toISOString(),
        confirmed: true,
      });
    }
    // Add 3 down bricks for HM flip: RSI drops fast below WMA while close (3160) stays well above wide ST
    for (let k = 0; k < 3; k++) {
      const prevClose = baseBricks[baseBricks.length - 1].close;
      const close = prevClose - 5;
      baseBricks.push({
        index: baseBricks.length,
        open: prevClose,
        close,
        high: Math.max(prevClose, close),
        low: Math.min(prevClose, close),
        direction: -1,
        timestamp: (ts += 900),
        time: new Date(ts).toISOString(),
        confirmed: true,
      });
    }
    sym.bricksHistory = baseBricks;
    sym.lastClose = baseBricks[baseBricks.length - 1].close;
    sym.trend = -1;
    sym.greenRun = 0;
    sym.redRun = 3;
    sym.cmp = sym.lastClose;
    sym.bid = sym.lastClose - 0.2;
    sym.ask = sym.lastClose + 0.2;

    const stA = evaluateSupertrendGate(sym);
    const hmA = evaluateHilegaMilegaGate(sym);
    assert(stA.enabled && !stA.buyExitPassed, `Expected ST to still NOT trigger BUY exit (stVal=${stA.value}, close=${sym.lastClose})`);
    assert(hmA.enabled && hmA.buyExitPassed, `Expected HM to trigger BUY exit (dir=${hmA.direction}, rsi=${hmA.rsi}, wma=${hmA.wma}, ema=${hmA.ema})`);

    const ws = waveStates.XAUUSD;
    ws.waveId = 'wave-dual-hm-first';
    ws.state = 'TWO_LEG_ACTIVE';
    ws.direction = 'BUY';
    ws.leg1Status = 'FILLED';
    ws.leg1PositionId = 'pos-dual-l1';
    ws.leg1PlannedQty = 0.5;
    ws.leg1ActualEntryPrice = 3150;
    ws.leg2Status = 'FILLED';
    ws.leg2PositionId = 'pos-dual-l2';
    ws.leg2PlannedQty = 0.5;
    ws.leg2ActualEntryPrice = 3148;
    ws.entryCandleTs = baseBricks[34].timestamp;
    registerAutonomousDeal({ dealId: 'pos-dual-l1', epic: 'XAUUSD', waveId: 'wave-dual-hm-first', leg: 'LEG1', direction: 'BUY', bucket: 'AUTO' });
    registerAutonomousDeal({ dealId: 'pos-dual-l2', epic: 'XAUUSD', waveId: 'wave-dual-hm-first', leg: 'LEG2', direction: 'BUY', bucket: 'AUTO' });
    setTradingTestStateForTest({
      positions: [
        { id: 'pos-dual-l1', dealId: 'pos-dual-l1', accountName: 'Test Live Account', epic: 'XAUUSD', direction: 'BUY', lotIndex: 0, size: 0.5, entryPrice: 3150, currentPrice: sym.cmp, marginPct: 0.5, sl: 0, tp: 3300, orderStatus: 'FILLED', lotType: 'EDGE_STOP', origin: 'AUTO', leg: 'LEG1', waveId: 'wave-dual-hm-first', openTime: new Date().toISOString(), unrealizedPnl: 0 },
        { id: 'pos-dual-l2', dealId: 'pos-dual-l2', accountName: 'Test Live Account', epic: 'XAUUSD', direction: 'BUY', lotIndex: 1, size: 0.5, entryPrice: 3148, currentPrice: sym.cmp, marginPct: 0.5, sl: 0, tp: 3300, orderStatus: 'FILLED', lotType: 'PULLBACK_50', origin: 'AUTO', leg: 'LEG2', waveId: 'wave-dual-hm-first', openTime: new Date().toISOString(), unrealizedPnl: 0 },
      ],
    });
    audit.length = 0;

    await reconcileWaveStateAndEvaluateConfirmedBricks(sym, true);
    const closedIdsA = audit.filter(a => a.type === 'CLOSE_POSITION').map(a => a.dealId);
    assert(closedIdsA.includes('pos-dual-l1') && !closedIdsA.includes('pos-dual-l2'), 'Dual mode Early-Loss Half-Cut must close L1 only when HM flips while ST holds');
    assert(ws.earlyHalfCutDone === true && ws.waveId === 'wave-dual-hm-first', 'Wave must stay active holding L2 after Early-Loss Half-Cut');

    // Now drop below ST so BOTH ST and HM confirm reversal -> full exit of remaining pos-dual-l2
    for (let k = 0; k < 6; k++) {
      const prevClose = sym.bricksHistory[sym.bricksHistory.length - 1].close;
      const close = prevClose - 5;
      sym.bricksHistory.push({
        index: sym.bricksHistory.length,
        open: prevClose,
        close,
        high: Math.max(prevClose, close),
        low: Math.min(prevClose, close),
        direction: -1,
        timestamp: (ts += 900),
        time: new Date(ts).toISOString(),
        confirmed: true,
      });
    }
    sym.lastClose = sym.bricksHistory[sym.bricksHistory.length - 1].close;
    sym.cmp = sym.lastClose;
    sym.bid = sym.lastClose - 0.2;
    sym.ask = sym.lastClose + 0.2;
    audit.length = 0;
    await reconcileWaveStateAndEvaluateConfirmedBricks(sym, true);
    assert(audit.some(a => a.type === 'CLOSE_POSITION' && a.dealId === 'pos-dual-l2'), 'Remaining L2 must close when BOTH ST and HM confirm exit');
    assert(ws.waveId !== 'wave-dual-hm-first' && (ws.waveId === null || ws.direction === 'SELL'), 'Dual mode Mirrored AND exit must close BUY wave cleanly (and unlock fresh SELL evaluation)');

    // Subtest B: ST flips against SELL while HM stays bearish -> must HOLD until BOTH ST & HM flip bullish
    resetSymbolAndWaves();
    sym.config.useSupertrend = true;
    sym.config.useHilegaMilega = true;
    sym.config.stAtrLen = 1;
    sym.config.stFactor = 0.25; // ultra tight ST

    const bricksB: RenkoBrick[] = [];
    let tsB = 1700050000;
    let pxB = 3200;
    for (let i = 0; i < 20; i++) {
      const open = pxB;
      const close = open + 5;
      pxB = close;
      bricksB.push({
        index: bricksB.length,
        open,
        close,
        high: Math.max(open, close),
        low: Math.min(open, close),
        direction: 1,
        timestamp: (tsB += 900),
        time: new Date(tsB).toISOString(),
        confirmed: true,
      });
    }
    for (let i = 0; i < 14; i++) {
      const open = pxB;
      const close = open - 5;
      pxB = close;
      bricksB.push({
        index: bricksB.length,
        open,
        close,
        high: Math.max(open, close),
        low: Math.min(open, close),
        direction: -1,
        timestamp: (tsB += 900),
        time: new Date(tsB).toISOString(),
        confirmed: true,
      });
    }
    bricksB.push({
      index: bricksB.length,
      open: pxB,
      close: pxB + 5,
      high: Math.max(pxB, pxB + 5),
      low: Math.min(pxB, pxB + 5),
      direction: 1,
      timestamp: (tsB += 900),
      time: new Date(tsB).toISOString(),
      confirmed: true,
    });
    sym.bricksHistory = bricksB;
    sym.lastClose = bricksB[bricksB.length - 1].close;
    sym.trend = 1;
    sym.greenRun = 1;
    sym.redRun = 0;
    sym.cmp = sym.lastClose;
    sym.bid = sym.lastClose - 0.2;
    sym.ask = sym.lastClose + 0.2;

    const stB = evaluateSupertrendGate(sym);
    const hmB = evaluateHilegaMilegaGate(sym);
    assert(stB.enabled && stB.sellExitPassed, `Expected tight ST to trigger SELL exit (stVal=${stB.value}, close=${sym.lastClose})`);
    assert(hmB.enabled && !hmB.sellExitPassed, `Expected HM to remain non-exit for SELL (dir=${hmB.direction}, rsi=${hmB.rsi}, wma=${hmB.wma}, ema=${hmB.ema})`);

    const wsB = waveStates.XAUUSD;
    wsB.waveId = 'wave-dual-st-first';
    wsB.state = 'SELL1_FILLED';
    wsB.direction = 'SELL';
    wsB.leg1Status = 'FILLED';
    wsB.leg1PositionId = 'pos-dual-sell-l1';
    wsB.leg1PlannedQty = 0.5;
    wsB.leg1ActualEntryPrice = 3240;
    wsB.entryCandleTs = bricksB[34].timestamp;
    registerAutonomousDeal({ dealId: 'pos-dual-sell-l1', epic: 'XAUUSD', waveId: 'wave-dual-st-first', leg: 'LEG1', direction: 'SELL', bucket: 'AUTO' });
    setTradingTestStateForTest({
      positions: [
        { id: 'pos-dual-sell-l1', dealId: 'pos-dual-sell-l1', accountName: 'Test Live Account', epic: 'XAUUSD', direction: 'SELL', lotIndex: 0, size: 0.5, entryPrice: 3240, currentPrice: sym.cmp, marginPct: 0.5, sl: 0, tp: 3100, orderStatus: 'FILLED', lotType: 'EDGE_STOP', origin: 'AUTO', leg: 'LEG1', waveId: 'wave-dual-st-first', openTime: new Date().toISOString(), unrealizedPnl: 0 },
      ],
    });
    audit.length = 0;

    await reconcileWaveStateAndEvaluateConfirmedBricks(sym, true);
    assert(!audit.some(a => a.type === 'CLOSE_POSITION' && a.dealId === 'pos-dual-sell-l1'), 'Mirrored AND exit must NOT close SELL wave when only ST flipped and HM still agrees');

    // Push sustained green bricks until HM ALSO flips bullish -> now BOTH ST & HM flip -> full SELL exit!
    for (let i = 0; i < 12; i++) {
      const prevClose = sym.bricksHistory[sym.bricksHistory.length - 1].close;
      const close = prevClose + 5;
      sym.bricksHistory.push({
        index: sym.bricksHistory.length,
        open: prevClose,
        close,
        high: Math.max(prevClose, close),
        low: Math.min(prevClose, close),
        direction: 1,
        timestamp: (tsB += 900),
        time: new Date(tsB).toISOString(),
        confirmed: true,
      });
    }
    sym.lastClose = sym.bricksHistory[sym.bricksHistory.length - 1].close;
    sym.cmp = sym.lastClose;
    sym.bid = sym.lastClose - 0.2;
    sym.ask = sym.lastClose + 0.2;
    await reconcileWaveStateAndEvaluateConfirmedBricks(sym, true);
    assert(audit.some(a => a.type === 'CLOSE_POSITION' && a.dealId === 'pos-dual-sell-l1'), 'Dual mode must exit SELL wave once BOTH ST and HM flip against SELL');

    console.log('  • Dual ST+HM mode triggered Early-Loss Half-Cut on single HM flip and exited full wave only on Mirrored AND (ST + HM) confirmation');
    console.log('  PASS: Test 4\n');
  }

  // =========================================================================
  // TEST 5: Diagnostics Preview Alignment & Transient Error Preservation
  // =========================================================================
  console.log('[Test 5] Diagnostics stRisk Preview & Transient Broker Error Resilience');
  {
    resetSymbolAndWaves();
    const sym = symbolsState.XAUUSD;
    sym.config.autoMode = false;
    await buildBullishCandles(sym, 3000);
    sym.cmp = 3060.0;
    sym.bid = 3059.8;
    sym.ask = 3060.2;

    // Case A: AUTO + Margin + ST -> stRisk* fields populated
    sym.config.autoMode = true;
    sym.config.allocationMode = 'margin';
    sym.config.useSupertrend = true;
    populateReadOnlyChartSignalLevelsForSymbol(sym);
    await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false);
    assert(sym.diagnostics?.stRiskPreviewValid === true, 'Expected stRiskPreviewValid=true in AUTO + Margin + ST');
    assert((sym.diagnostics?.stRiskLeg1Qty ?? 0) > 0 && (sym.diagnostics?.stRiskLeg2Qty ?? 0) > 0, 'Expected stRiskLeg1Qty/Leg2Qty populated');
    assert((sym.diagnostics?.stRiskMarginUsd ?? 0) > 0, 'Expected stRiskMarginUsd populated');
    assert((sym.diagnostics?.stRiskTargetSlUsd ?? 0) > 0 && (sym.diagnostics?.stRiskTargetRewardUsd ?? 0) > 0, 'Expected stRiskTargetSlUsd/RewardUsd populated');

    // Case B: MANUAL + Margin + ST -> stRisk* fields cleared (existing strip untouched)
    sym.config.autoMode = false;
    await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false);
    const manualDiag = sym.diagnostics as typeof sym.diagnostics;
    assert(manualDiag?.stRiskPreviewValid === false && manualDiag?.stRiskMarginUsd === undefined, 'Expected stRisk* fields cleared in MANUAL mode');

    // Case C: Transient disappearance on working order preserves active wave instead of MANUAL_REVIEW_REQUIRED
    sym.config.autoMode = true;
    const ws = waveStates.XAUUSD;
    ws.waveId = 'wave-transient-preserve';
    ws.state = 'BUY1_PENDING';
    ws.direction = 'BUY';
    ws.leg1Status = 'PENDING';
    ws.leg1OrderId = 'wo-transient-1';
    forceWorkingOrderTransientDisappearance = true;
    setTradingTestStateForTest({ positions: [] });
    await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false);
    assert(ws.state === 'BUY1_PENDING' && ws.leg1OrderId === 'wo-transient-1', `Expected transient fetch error to preserve BUY1_PENDING wave, got ${ws.state}`);

    const woInsp = await inspectBrokerWorkingOrderDisappearance(portfolios[0], 'XAUUSD', 'wo-transient-1');
    assert(woInsp.status === 'TRANSIENT_FETCH_ERROR', 'Expected TRANSIENT_FETCH_ERROR status on simulated HTTP failure');

    // Case D: Missing/unavailable broker account during closure inspection preserves STILL_OPEN
    setActiveTestBrokerAdapterForTest(null);
    const posClosureNoAcct = await inspectBrokerPositionClosureReason(undefined, 'XAUUSD', 'pos-missing-acct', null, null);
    assert(posClosureNoAcct.reason === 'STILL_OPEN', 'Expected STILL_OPEN when account unavailable to confirm closure');

    console.log('  • Diagnostics stRisk preview & transient fetch resilience verified');
    console.log('  PASS: Test 5\n');
  }

  console.log('======================================================================');
  console.log('  ALL RISK-FIRST ST SIZING, TRAILING, DUAL EXIT & BUG TESTS PASSED.   ');
  console.log('======================================================================');
  process.exit(0);
}

function rndCheck(v: number): number {
  return Math.round(v * 100) / 100;
}

runTests().catch(err => {
  console.error(err);
  process.exit(1);
});
