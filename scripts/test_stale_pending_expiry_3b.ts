import { InProcessTestStoreAdapter } from '../vaultStore';
import {
  securityStore,
  symbolsState,
  waveStates,
  portfolios,
  instrumentBrokerSpecs,
  instrumentDiagnostics,
  capitalQuoteTimestamps,
  reconcileWaveStateAndEvaluateConfirmedBricks,
  registerAutonomousDeal,
  setExecutionFlagsForTest,
  setWorkerLeaderForTest,
  setLastTransportVerificationTsForTest,
  setActiveTestBrokerAdapterForTest,
  setTradingTestStateForTest,
  getTradingTestSnapshotForTest,
  clearManualRegistriesForTest,
  WORKER_ID,
} from '../server';
import type { Position as ActivePosition, RenkoBrick } from '../src/types/trading';

function assert(cond: any, msg: string): asserts cond {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

async function runTests() {
  console.log('======================================================================');
  console.log('  YOUTRA — STALE UNFILLED PENDING ORDER (+3B / 3-BRICK EXPIRY) TESTS  ');
  console.log('======================================================================\n');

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
  process.env.K_REVISION = 'rev-stale-pending-3b-test';

  await testStoreAdapter.setDeploymentAuthority({
    authorizedProductionRevision: 'rev-stale-pending-3b-test',
    authorityState: 'ACTIVE',
    activeFencingEpoch: 700,
    updatedAtMs: Date.now(),
    notes: 'Stale pending 3B expiry test',
  });
  const leaseAcq = await securityStore.acquireOrRenewWorkerLease(
    WORKER_ID,
    60_000,
    'rev-stale-pending-3b-test',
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
    level?: number;
  }
  const audit: AuditEvent[] = [];
  let seq = 5000;

  setActiveTestBrokerAdapterForTest({
    submitWorkingLimitOrder: async (params: any) => {
      const dealId = `wo-rearm-${++seq}`;
      audit.push({
        type: 'SUBMIT_WORKING_LIMIT',
        epic: params.epic,
        direction: params.direction,
        dealId,
        level: params.level,
      });
      return { status: 'ACCEPTED', dealId };
    },
    submitMarketOrder: async (params: any) => {
      const dealId = `pos-rearm-${++seq}`;
      audit.push({
        type: 'SUBMIT_MARKET',
        epic: params.epic,
        direction: params.direction,
        dealId,
      });
      return { status: 'ACCEPTED', dealId, entryPrice: symbolsState[params.epic].cmp };
    },
    cancelWorkingOrder: async (epic: any, dealId: any) => {
      audit.push({ type: 'CANCEL_WORKING_ORDER', epic, dealId });
      return true;
    },
    closePosition: async (epic: any, dealId: any) => {
      audit.push({ type: 'CLOSE_POSITION', epic, dealId });
      return true;
    },
    updatePositionTakeProfit: async () => true,
    updatePositionStopAndTp: async () => true,
    updateWorkingOrderStopAndTp: async () => true,
    isBrokerDataAvailable: () => true,
  } as any);

  const makeBricks = (startPrice: number, dirs: Array<1 | -1>, brickSize: number, startTsSec: number, stepSec = 900): RenkoBrick[] => {
    const out: RenkoBrick[] = [];
    let px = startPrice;
    let ts = startTsSec;
    for (let i = 0; i < dirs.length; i++) {
      const dir = dirs[i];
      const open = px;
      const close = Number((open + dir * brickSize).toFixed(4));
      px = close;
      ts += stepSec;
      out.push({
        index: i + 1,
        direction: dir,
        open,
        close,
        high: Math.max(open, close),
        low: Math.min(open, close),
        time: new Date(ts * 1000).toISOString(),
        timestamp: ts,
        confirmed: true,
      });
    }
    return out;
  };

  const resetEnv = () => {
    audit.length = 0;
    clearManualRegistriesForTest();
    portfolios[0] = {
      id: 'cap-stale-3b-test',
      name: 'Test Account',
      identifier: 'test-user',
      password: 'test-password',
      apiKey: 'test-key',
      cst: 'test-cst',
      securityToken: 'test-sec',
      accountId: '888888888',
      currency: 'USD',
      balance: 20000,
      equity: 20000,
      marginUsed: 0,
      availableMargin: 20000,
      dayStartEquity: 20000,
      riskMode: 'percent_capital',
      riskPercent: 1.0,
      maxMarginAllocationUsd: 2000,
      leverage: 200,
      connected: true,
      hedgingMode: true,
      circuitBreaker: false,
      symbols: ['XAUUSD'],
    };
    setTradingTestStateForTest({
      positions: [],
      clearAutoDealRegistry: true,
      clearManualStrategyDealRegistry: true,
      consumedSignalKeys: { XAUUSD: null },
    });
    const sym = symbolsState.XAUUSD;
    sym.tick = 0.01;
    sym.spread = 0.4;
    sym.brickSize = 10;
    sym.trend = 1;
    sym.greenRun = 2;
    sym.redRun = 0;
    sym.waveCount = 1;
    sym.totalBricks = 10;
    sym.lastClose = 3000;
    sym.cmp = 3000;
    sym.bid = 2999.8;
    sym.ask = 3000.2;
    sym.dataSource = 'CAPITAL';
    sym.config.autoMode = true;
    sym.config.allocationMode = 'lot';
    sym.config.lot1Size = 0.1;
    sym.config.lot2Size = 0.1;
    sym.config.greenBuy = 2;
    sym.config.redSell = 2;
    sym.config.redExit = 1;
    sym.config.greenCover = 1;
    sym.config.useSupertrend = false;
    sym.config.useHilegaMilega = false;
    sym.isFrozenSignal = false;
    sym.activeSide = null;
    sym.activeLots = 0;
    sym.bricksHistory = makeBricks(2900, Array(10).fill(1) as Array<1 | -1>, 10, 1700000000);
    sym.lastClose = sym.bricksHistory[sym.bricksHistory.length - 1].close;
    sym.cmp = sym.lastClose;
    sym.lastConfirmedCandleTs = sym.bricksHistory[sym.bricksHistory.length - 1].timestamp - 900;
    sym.lastConfirmedCandleCloseTs = sym.bricksHistory[sym.bricksHistory.length - 1].timestamp;
    capitalQuoteTimestamps.XAUUSD = Date.now();

    instrumentBrokerSpecs.XAUUSD = {
      brokerEpic: 'GOLD',
      currency: 'USD',
      lotSize: 1,
      marginFactor: 0.5,
      marginFactorUnit: 'PERCENTAGE',
      marginFactorPct: 0.5,
      effectiveLeverage: 200,
      minDealSize: 0.01,
      minSizeIncrement: 0.01,
      maxDealSize: 5000,
      minStopOrProfitDistancePct: 0.001,
      minStopOrProfitDistancePts: 0.1,
      marketStatus: 'TRADEABLE',
      lastQuoteAt: new Date().toISOString(),
      lastSpecsSyncAt: new Date().toISOString(),
    };
    sym.brokerSpecs = instrumentBrokerSpecs.XAUUSD;

    const ws = waveStates.XAUUSD;
    ws.waveId = null;
    ws.state = 'WAITING_FOR_SIGNAL';
    ws.direction = null;
    ws.frozenBrickSize = 0;
    ws.leg1SetupPrice = 0;
    ws.leg1OrderId = null;
    ws.leg1PositionId = null;
    ws.leg1ActualEntryPrice = 0;
    ws.leg1TargetTp = 0;
    ws.leg1Status = 'NONE';
    ws.leg2MidpointPrice = 0;
    ws.leg2OrderId = null;
    ws.leg2PositionId = null;
    ws.leg2ActualEntryPrice = 0;
    ws.leg2TargetTp = 0;
    ws.leg2Status = 'NONE';
    ws.entryCandleTs = null;
    ws.entrySignalTs = null;
    ws.lastExitReason = null;
  };

  // =========================================================================
  // TEST 1: Wave Manager +3B Favorable Move + Immediate AUTO_READY Unlock
  // =========================================================================
  console.log('[Test 1] Wave Manager +3B Favorable Excursion -> Cancel & Immediate AUTO_READY');
  {
    resetEnv();
    const sym = symbolsState.XAUUSD;
    const ws = waveStates.XAUUSD;
    const entryTs = sym.bricksHistory[sym.bricksHistory.length - 1].timestamp;

    ws.waveId = 'wave-fav-3b';
    ws.state = 'BUY1_PENDING';
    ws.direction = 'BUY';
    ws.frozenBrickSize = 10;
    ws.leg1SetupPrice = 3000;
    ws.leg1OrderId = 'wo-fav-l1';
    ws.leg1Status = 'PENDING';
    ws.leg1PlannedQty = 0.1;
    ws.leg2PlannedQty = 0.1;
    ws.entrySignalTs = entryTs;
    ws.entryCandleTs = entryTs - 900;

    registerAutonomousDeal({
      dealId: 'wo-fav-l1',
      epic: 'XAUUSD',
      waveId: 'wave-fav-3b',
      leg: 'LEG1',
      direction: 'BUY',
      orderId: 'wo-fav-l1',
      bucket: 'AUTO',
    });

    const pendingWo: ActivePosition = {
      id: 'wo-fav-l1',
      dealId: 'wo-fav-l1',
      accountName: 'Test Account',
      epic: 'XAUUSD',
      direction: 'BUY',
      lotIndex: 0,
      size: 0.1,
      entryPrice: 3000,
      currentPrice: 3031,
      marginPct: 0.5,
      sl: 0,
      tp: 3030,
      orderStatus: 'WORKING',
      lotType: 'PULLBACK_50',
      origin: 'AUTO',
      leg: 'LEG1',
      waveId: 'wave-fav-3b',
      openTime: new Date().toISOString(),
      unrealizedPnl: 0,
    };
    setTradingTestStateForTest({ positions: [pendingWo] });

    // Move price +3.1B favorably (3031 vs 3000 with brickSize=10)
    sym.cmp = 3031;
    sym.lastClose = 3031;
    sym.bid = 3030.8;
    sym.ask = 3031.2;

    await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false, false, 'AUTO');

    assert(
      audit.some(a => a.type === 'CANCEL_WORKING_ORDER' && a.dealId === 'wo-fav-l1'),
      'Expected stale pending Leg 1 order wo-fav-l1 to be cancelled at +3B favorable move'
    );
    const snap = getTradingTestSnapshotForTest();
    assert(
      snap.logs.some(
        (l: any) => l.lifecycleState === 'AUTO_PENDING_EXPIRED_3B' && String(l.message).includes('AUTO_PENDING_EXPIRED_3B')
      ),
      'Expected AUTO_PENDING_EXPIRED_3B audit log entry'
    );
    assert(
      audit.some(a => a.type === 'SUBMIT_WORKING_LIMIT' || a.type === 'SUBMIT_MARKET'),
      'Expected immediate same-sweep AUTO_READY re-evaluation to place a fresh order when still qualified'
    );
    console.log('  PASS: Test 1\n');
  }

  // =========================================================================
  // TEST 2: Wave Manager 3B Adverse Excursion
  // =========================================================================
  console.log('[Test 2] Wave Manager 3B Adverse Excursion -> Cancel & Unlock AUTO_READY');
  {
    resetEnv();
    const sym = symbolsState.XAUUSD;
    const ws = waveStates.XAUUSD;
    const entryTs = sym.bricksHistory[sym.bricksHistory.length - 1].timestamp;
    // Turn autoMode off only after checking? Wait: test with non-qualified bricks so Section 7 stays idle after unlock
    sym.greenRun = 1; // insufficient for fresh re-entry (needs 2)
    sym.redRun = 0;

    ws.waveId = 'wave-adv-3b';
    ws.state = 'BUY1_PENDING';
    ws.direction = 'BUY';
    ws.frozenBrickSize = 10;
    ws.leg1SetupPrice = 3000;
    ws.leg1OrderId = 'wo-adv-l1';
    ws.leg1Status = 'PENDING';
    ws.entrySignalTs = entryTs;

    registerAutonomousDeal({
      dealId: 'wo-adv-l1',
      epic: 'XAUUSD',
      waveId: 'wave-adv-3b',
      leg: 'LEG1',
      direction: 'BUY',
      orderId: 'wo-adv-l1',
      bucket: 'AUTO',
    });

    setTradingTestStateForTest({
      positions: [
        {
          id: 'wo-adv-l1',
          dealId: 'wo-adv-l1',
          accountName: 'Test Account',
          epic: 'XAUUSD',
          direction: 'BUY',
          lotIndex: 0,
          size: 0.1,
          entryPrice: 3000,
          currentPrice: 2970,
          marginPct: 0.5,
          sl: 0,
          tp: 3030,
          orderStatus: 'WORKING',
          lotType: 'PULLBACK_50',
          origin: 'AUTO',
          leg: 'LEG1',
          waveId: 'wave-adv-3b',
          openTime: new Date().toISOString(),
          unrealizedPnl: 0,
        },
      ],
    });

    // Move price 3.0B ADVERSELY (2970 vs BUY @ 3000)
    sym.cmp = 2970;
    sym.lastClose = 2970;

    await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false, false, 'AUTO');

    assert(
      audit.some(a => a.type === 'CANCEL_WORKING_ORDER' && a.dealId === 'wo-adv-l1'),
      'Expected stale pending BUY order wo-adv-l1 to cancel on -3B adverse move'
    );
    assert(ws.waveId === null, 'Expected waveId cleared to null after adverse 3B expiry');
    assert((ws.state as string) === 'WAITING_FOR_NEXT_SIGNAL', `Expected WAITING_FOR_NEXT_SIGNAL (got ${ws.state})`);
    assert(
      instrumentDiagnostics.XAUUSD?.lastBrokerOrderResult === 'AUTO_PENDING_EXPIRED_3B',
      'Expected diagnostic lastBrokerOrderResult=AUTO_PENDING_EXPIRED_3B'
    );
    console.log('  PASS: Test 2\n');
  }

  // =========================================================================
  // TEST 3: >= 3 Confirmed Post-Entry Renko Bricks Formed (Choppy / Sideways)
  // =========================================================================
  console.log('[Test 3] >= 3 Post-Entry Confirmed Bricks Formed (Net Excursion < 3B)');
  {
    resetEnv();
    const sym = symbolsState.XAUUSD;
    const ws = waveStates.XAUUSD;
    sym.greenRun = 1;
    const entryTs = sym.bricksHistory[sym.bricksHistory.length - 1].timestamp;

    // Add 3 post-entry oscillating bricks (+1B, -1B, +1B) so net price is 3010 (+1B < 3B)
    const postBricks = makeBricks(3000, [1, -1, 1], 10, entryTs);
    sym.bricksHistory = [...sym.bricksHistory, ...postBricks];
    sym.lastClose = 3010;
    sym.cmp = 3010;

    ws.waveId = 'wave-bricks-3';
    ws.state = 'BUY1_PENDING';
    ws.direction = 'BUY';
    ws.frozenBrickSize = 10;
    ws.leg1SetupPrice = 3000;
    ws.leg1OrderId = 'wo-bricks-l1';
    ws.leg1Status = 'PENDING';
    ws.entrySignalTs = entryTs;

    registerAutonomousDeal({
      dealId: 'wo-bricks-l1',
      epic: 'XAUUSD',
      waveId: 'wave-bricks-3',
      leg: 'LEG1',
      direction: 'BUY',
      orderId: 'wo-bricks-l1',
      bucket: 'AUTO',
    });

    setTradingTestStateForTest({
      positions: [
        {
          id: 'wo-bricks-l1',
          dealId: 'wo-bricks-l1',
          accountName: 'Test Account',
          epic: 'XAUUSD',
          direction: 'BUY',
          lotIndex: 0,
          size: 0.1,
          entryPrice: 3000,
          currentPrice: 3010,
          marginPct: 0.5,
          sl: 0,
          tp: 3030,
          orderStatus: 'WORKING',
          lotType: 'PULLBACK_50',
          origin: 'AUTO',
          leg: 'LEG1',
          waveId: 'wave-bricks-3',
          openTime: new Date().toISOString(),
          unrealizedPnl: 0,
        },
      ],
    });

    await reconcileWaveStateAndEvaluateConfirmedBricks(sym, true, false, 'AUTO');

    assert(
      audit.some(a => a.type === 'CANCEL_WORKING_ORDER' && a.dealId === 'wo-bricks-l1'),
      'Expected cancellation when >= 3 post-entry confirmed Renko bricks formed even though price excursion was only +1B'
    );
    assert(ws.waveId === null && (ws.state as string) === 'WAITING_FOR_NEXT_SIGNAL', 'Expected wave reset to AUTO_READY');
    console.log('  PASS: Test 3\n');
  }

  // =========================================================================
  // TEST 4: Math.min(wave.brickSize, currentRenko.brickSize) Shrink Guard
  // =========================================================================
  console.log('[Test 4] Brick Size Shrink Uses Math.min(wave.frozenBrickSize, sym.brickSize)');
  {
    resetEnv();
    const sym = symbolsState.XAUUSD;
    const ws = waveStates.XAUUSD;
    sym.greenRun = 1;
    const entryTs = sym.bricksHistory[sym.bricksHistory.length - 1].timestamp;

    // Wave froze larger brickSize=20, but current Renko ATR/timeframe shrank to brickSize=5
    // Price moved +15 (0.75B of frozen 20, but +3.0B of current 5 -> MUST expire!)
    sym.brickSize = 5;
    sym.cmp = 3015;
    sym.lastClose = 3015;

    ws.waveId = 'wave-shrink-bs';
    ws.state = 'BUY1_PENDING';
    ws.direction = 'BUY';
    ws.frozenBrickSize = 20;
    ws.leg1SetupPrice = 3000;
    ws.leg1OrderId = 'wo-shrink-l1';
    ws.leg1Status = 'PENDING';
    ws.entrySignalTs = entryTs;

    registerAutonomousDeal({
      dealId: 'wo-shrink-l1',
      epic: 'XAUUSD',
      waveId: 'wave-shrink-bs',
      leg: 'LEG1',
      direction: 'BUY',
      orderId: 'wo-shrink-l1',
      bucket: 'AUTO',
    });

    setTradingTestStateForTest({
      positions: [
        {
          id: 'wo-shrink-l1',
          dealId: 'wo-shrink-l1',
          accountName: 'Test Account',
          epic: 'XAUUSD',
          direction: 'BUY',
          lotIndex: 0,
          size: 0.1,
          entryPrice: 3000,
          currentPrice: 3015,
          marginPct: 0.5,
          sl: 0,
          tp: 3060,
          orderStatus: 'WORKING',
          lotType: 'PULLBACK_50',
          origin: 'AUTO',
          leg: 'LEG1',
          waveId: 'wave-shrink-bs',
          openTime: new Date().toISOString(),
          unrealizedPnl: 0,
        },
      ],
    });

    await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false, false, 'AUTO');

    assert(
      audit.some(a => a.type === 'CANCEL_WORKING_ORDER' && a.dealId === 'wo-shrink-l1'),
      'Expected Math.min(20, 5)=5 to detect +15/+3B excursion and cancel wo-shrink-l1'
    );
    console.log('  PASS: Test 4\n');
  }

  // =========================================================================
  // TEST 5: Orphaned Pending Leg 2 When Leg 1 Closed Earlier (0 Open Pos)
  // =========================================================================
  console.log('[Test 5] Orphaned Pending Leg 2 After Leg 1 Closed Earlier (No !leg1Filled Blind Spot)');
  {
    resetEnv();
    const sym = symbolsState.XAUUSD;
    const ws = waveStates.XAUUSD;
    sym.greenRun = 1;
    const entryTs = sym.bricksHistory[sym.bricksHistory.length - 1].timestamp;

    ws.waveId = 'wave-orphan-l2';
    ws.state = 'BUY2_PENDING';
    ws.direction = 'BUY';
    ws.frozenBrickSize = 10;
    ws.leg1SetupPrice = 3000;
    ws.leg1ActualEntryPrice = 3000;
    ws.leg1Status = 'TARGET_CLOSED'; // Leg 1 already filled and closed earlier!
    ws.leg1PositionId = null;
    ws.leg2MidpointPrice = 2995;
    ws.leg2OrderId = 'wo-orphan-l2';
    ws.leg2Status = 'PENDING';
    ws.entrySignalTs = entryTs;

    registerAutonomousDeal({
      dealId: 'wo-orphan-l2',
      epic: 'XAUUSD',
      waveId: 'wave-orphan-l2',
      leg: 'LEG2',
      direction: 'BUY',
      orderId: 'wo-orphan-l2',
      bucket: 'AUTO',
    });

    // Zero open positions, only pending Leg 2 working order remains
    setTradingTestStateForTest({
      positions: [
        {
          id: 'wo-orphan-l2',
          dealId: 'wo-orphan-l2',
          accountName: 'Test Account',
          epic: 'XAUUSD',
          direction: 'BUY',
          lotIndex: 1,
          size: 0.1,
          entryPrice: 2995,
          currentPrice: 3030,
          marginPct: 0.5,
          sl: 0,
          tp: 0,
          orderStatus: 'WORKING',
          lotType: 'PULLBACK_50',
          origin: 'AUTO',
          leg: 'LEG2',
          waveId: 'wave-orphan-l2',
          openTime: new Date().toISOString(),
          unrealizedPnl: 0,
        },
      ],
    });

    sym.cmp = 3030;
    sym.lastClose = 3030;

    await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false, false, 'AUTO');

    assert(
      audit.some(a => a.type === 'CANCEL_WORKING_ORDER' && a.dealId === 'wo-orphan-l2'),
      'Expected orphaned pending Leg 2 order wo-orphan-l2 to be cancelled cleanly when 0 open positions exist'
    );
    assert(ws.waveId === null && (ws.state as string) === 'WAITING_FOR_NEXT_SIGNAL', 'Expected wave cleared and AUTO_READY unlocked');
    console.log('  PASS: Test 5\n');
  }

  // =========================================================================
  // TEST 6: Null-Wave / Missing Wave Fallback Handler (Excursion + Post-Entry Bricks + Isolation)
  // =========================================================================
  console.log('[Test 6] Null-Wave Fallback Handler (+3B Excursion, >=3 Bricks, No Premature Cancel)');
  {
    // 6A: < 3B and < 3 bricks -> should NOT expire
    resetEnv();
    const sym = symbolsState.XAUUSD;
    sym.greenRun = 1;
    const entryTs = sym.bricksHistory[sym.bricksHistory.length - 1].timestamp;

    setTradingTestStateForTest({
      positions: [
        {
          id: 'wo-null-fresh',
          dealId: 'wo-null-fresh',
          accountName: 'Test Account',
          epic: 'XAUUSD',
          direction: 'BUY',
          lotIndex: 0,
          size: 0.1,
          entryPrice: 3000,
          currentPrice: 3010,
          marginPct: 0.5,
          sl: 0,
          tp: 3030,
          orderStatus: 'WORKING',
          lotType: 'PULLBACK_50',
          origin: 'AUTO',
          openTime: new Date(entryTs * 1000).toISOString(),
          unrealizedPnl: 0,
        },
      ],
    });
    sym.cmp = 3010; // only +1B
    sym.lastClose = 3010;

    await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false, false, 'AUTO');
    assert(
      !audit.some(a => a.type === 'CANCEL_WORKING_ORDER' && a.dealId === 'wo-null-fresh'),
      'Should NOT cancel null-wave AUTO working order below 3B excursion and below 3 post-entry bricks'
    );

    // 6B: Price moves >= 3B in null-wave fallback -> MUST expire
    sym.cmp = 3031;
    sym.lastClose = 3031;
    await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false, false, 'AUTO');
    assert(
      audit.some(a => a.type === 'CANCEL_WORKING_ORDER' && a.dealId === 'wo-null-fresh'),
      'Expected null-wave fallback handler to cancel AUTO pending order when excursion >= 3B'
    );

    // 6C: >= 3 post-entry confirmed Renko bricks formed in null-wave fallback -> MUST expire; CHART order untouched
    resetEnv();
    const symC = symbolsState.XAUUSD;
    symC.greenRun = 1;
    const entryTsC = symC.bricksHistory[symC.bricksHistory.length - 1].timestamp;
    symC.bricksHistory = [...symC.bricksHistory, ...makeBricks(3000, [-1, 1, -1], 10, entryTsC)];
    symC.cmp = 2990; // only -1B net excursion, but 3 post-entry confirmed bricks formed!
    symC.lastClose = 2990;

    setTradingTestStateForTest({
      positions: [
        {
          id: 'wo-null-bricks',
          dealId: 'wo-null-bricks',
          accountName: 'Test Account',
          epic: 'XAUUSD',
          direction: 'SELL',
          lotIndex: 0,
          size: 0.1,
          entryPrice: 3000,
          currentPrice: 2990,
          marginPct: 0.5,
          sl: 0,
          tp: 2970,
          orderStatus: 'WORKING',
          lotType: 'PULLBACK_50',
          origin: 'AUTO',
          openTime: new Date(entryTsC * 1000).toISOString(),
          unrealizedPnl: 0,
        },
        {
          id: 'wo-chart-isolated',
          dealId: 'wo-chart-isolated',
          accountName: 'Test Account',
          epic: 'XAUUSD',
          direction: 'BUY',
          lotIndex: 0,
          size: 0.2,
          entryPrice: 3000,
          currentPrice: 2990,
          marginPct: 0.5,
          sl: 2950,
          tp: 3050,
          orderStatus: 'WORKING',
          lotType: 'EDGE_STOP',
          origin: 'CHART',
          openTime: new Date(entryTsC * 1000).toISOString(),
          unrealizedPnl: 0,
        },
      ],
    });

    await reconcileWaveStateAndEvaluateConfirmedBricks(symC, true, false, 'AUTO');
    assert(
      audit.some(a => a.type === 'CANCEL_WORKING_ORDER' && a.dealId === 'wo-null-bricks'),
      'Expected null-wave fallback to cancel wo-null-bricks after 3 post-entry Renko bricks'
    );
    assert(
      !audit.some(a => a.type === 'CANCEL_WORKING_ORDER' && a.dealId === 'wo-chart-isolated'),
      'Expected CHART working order wo-chart-isolated to remain completely untouched'
    );
    console.log('  PASS: Test 6\n');
  }

  // =========================================================================
  // TEST 7: Expanded Trade / Execution Intent Lookup Window (>= 200)
  // =========================================================================
  console.log('[Test 7] Expanded Trade History Lookup Window Resolves Beyond 100 Records (>= 200)');
  {
    const freshStoreAdapter = new InProcessTestStoreAdapter();
    securityStore.setAdapterForTesting(freshStoreAdapter);

    // Seed an older pending order intent first, then 160 newer intents (total 161 > old 50/100 limit, < 200 limit)
    await freshStoreAdapter.saveExecutionIntent({
      intentId: 'intent-older-working-001',
      epic: 'XAUUSD',
      waveId: 'wave-older-1',
      leg: 'LEG1',
      direction: 'BUY',
      signalKey: 'BUY-1',
      status: 'CONFIRMED',
      brokerDealId: 'DEAL-OLDER-WORKING-001',
      intendedPrice: 3000,
      intendedSize: 0.1,
      intendedStopLevel: 0,
      intendedProfitLevel: 3030,
      fencingToken: 1,
      workerId: WORKER_ID,
      revision: 'rev-test',
      attemptCount: 1,
      createdAtMs: Date.now() - 10_000,
      updatedAtMs: Date.now() - 10_000,
    });
    for (let i = 0; i < 160; i++) {
      await freshStoreAdapter.saveExecutionIntent({
        intentId: `intent-newer-${i}`,
        epic: 'BTCUSD',
        waveId: `wave-newer-${i}`,
        leg: 'LEG1',
        direction: 'BUY',
        signalKey: `BUY-${i + 2}`,
        status: 'CONFIRMED',
        brokerDealId: `DEAL-NEWER-${i}`,
        intendedPrice: 60000 + i,
        intendedSize: 0.01,
        intendedStopLevel: 0,
        intendedProfitLevel: 60500 + i,
        fencingToken: 1,
        workerId: WORKER_ID,
        revision: 'rev-test',
        attemptCount: 1,
        createdAtMs: Date.now(),
        updatedAtMs: Date.now() + i,
      });
    }

    // Wait a tick on explicit timestamps: saveExecutionIntent overwrites updatedAtMs with Date.now() in InProcessTestStoreAdapter,
    // so ensure older one sorts after newer ones or compare total count returned by default listRecentExecutionIntents()
    const defaultRecords = await securityStore.listRecentExecutionIntents();
    assert(
      defaultRecords.length === 161,
      `Expected default listRecentExecutionIntents() to return >= 161 records (got ${defaultRecords.length})`
    );
    assert(
      defaultRecords.some(r => r.brokerDealId === 'DEAL-OLDER-WORKING-001'),
      'Expected older pending order intent DEAL-OLDER-WORKING-001 to remain resolvable inside 200-record lookup window'
    );
    console.log('  PASS: Test 7\n');
  }

  console.log('======================================================================');
  console.log('  ALL STALE +3B PENDING EXPIRY & 200-RECORD LOOKUP TESTS PASSED!      ');
  console.log('======================================================================');
}

runTests().catch(err => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
