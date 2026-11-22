import { InProcessTestStoreAdapter } from '../vaultStore';
import {
  securityStore,
  symbolsState,
  waveStates,
  manualWaveStates,
  portfolios,
  instrumentBrokerSpecs,
  capitalQuoteTimestamps,
  initiateUnifiedStrategyExecution,
  reconcileWaveStateAndEvaluateConfirmedBricks,
  evaluateSupertrendGate,
  getManualRiskAndUnprotectedState,
  setExecutionFlagsForTest,
  setWorkerLeaderForTest,
  setLastTransportVerificationTsForTest,
  setMockTransportHook,
  setTradingTestStateForTest,
  clearManualRegistriesForTest,
  registerAutonomousDeal,
  WORKER_ID,
} from '../server';
import type { Position as ActivePosition, RenkoBrick } from '../src/types/trading';

function assert(cond: any, msg: string): asserts cond {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

function approxEq(a: number, b: number, eps = 1e-4): boolean {
  return Math.abs(a - b) <= eps;
}

function createMockBricks(
  bricks: Array<{ open: number; close: number; dir: 1 | -1; confirmed?: boolean }>
): RenkoBrick[] {
  const baseTime = Date.now() - bricks.length * 60_000;
  return bricks.map((b, i) => ({
    index: i,
    direction: b.dir,
    open: b.open,
    close: b.close,
    high: Math.max(b.open, b.close),
    low: Math.min(b.open, b.close),
    time: new Date(baseTime + i * 60_000).toISOString(),
    timestamp: baseTime + i * 60_000,
    confirmed: b.confirmed !== undefined ? b.confirmed : true,
  }));
}

async function runSuite() {
  console.log('======================================================================');
  console.log('  YOUTRA — AUTO / MANUAL / CHART STRATEGY SPECIFICATION VERIFICATION  ');
  console.log('======================================================================');

  const testStoreAdapter = new InProcessTestStoreAdapter();
  securityStore.setAdapterForTesting(testStoreAdapter);
  setExecutionFlagsForTest({ emergencyStop: false, disableStateFileWrite: true });

  const savedEnv = {
    ENABLE_TRADING_WORKER: process.env.ENABLE_TRADING_WORKER,
    K_REVISION: process.env.K_REVISION,
  };
  const sym = symbolsState.XAUUSD;
  const origAutoMode = sym.config.autoMode;
  const origUseSt = sym.config.useSupertrend;
  const origStAtrLen = sym.config.stAtrLen;
  const origStFactor = sym.config.stFactor;
  const origBricks = [...sym.bricksHistory];
  const origBrickSize = sym.brickSize;

  try {
    // Prepare authoritative Capital.com portfolio & XAUUSD broker specs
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
      maxDealSize: 500,
      minStopOrProfitDistancePct: 0,
      minStopOrProfitDistancePts: 0.5,
      marketStatus: 'TRADEABLE',
      lastQuoteAt: new Date().toISOString(),
      lastSpecsSyncAt: new Date().toISOString(),
    };
    sym.brokerSpecs = instrumentBrokerSpecs.XAUUSD;
    sym.dataSource = 'CAPITAL';
    sym.config.lot1MarginPct = 0.5;
    sym.config.lot2MarginPct = 0.5;
    capitalQuoteTimestamps.XAUUSD = Date.now();

    portfolios[0] = {
      id: 'cap-live-1',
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

    const resetXauWaveStates = () => {
      for (const targetWs of [waveStates.XAUUSD, manualWaveStates.XAUUSD]) {
        targetWs.waveId = null;
        targetWs.state = 'WAITING_FOR_SIGNAL';
        targetWs.direction = null;
        targetWs.initiationMode = undefined;
        targetWs.executionCategory = targetWs === waveStates.XAUUSD ? 'AUTO' : 'MANUAL';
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
        targetWs.leg2PlannedQty = 0;
      }
    };

    const enableAutoWorkerLease = async () => {
      process.env.ENABLE_TRADING_WORKER = 'true';
      process.env.K_REVISION = 'rev-spec-test';
      setExecutionFlagsForTest({
        globalPaused: false,
        botRunning: true,
        emergencyStop: false,
        disableStateFileWrite: true,
      });
      await testStoreAdapter.setDeploymentAuthority({
        authorizedProductionRevision: 'rev-spec-test',
        authorityState: 'ACTIVE',
        activeFencingEpoch: 200,
        updatedAtMs: Date.now(),
        notes: 'Strategy specification verification',
      });
      const leaseAcq = await securityStore.acquireOrRenewWorkerLease(
        WORKER_ID,
        60_000,
        'rev-spec-test',
        'test-host',
        Date.now()
      );
      setWorkerLeaderForTest(true, leaseAcq.fencingToken, Date.now() + 60_000);
      setLastTransportVerificationTsForTest(Date.now());
    };

    // =========================================================================
    // SECTION 1: Trading Mode Separation & Execution Rules (AUTO / MANUAL / CHART)
    // =========================================================================
    console.log('\n[SECTION 1] Trading Mode Separation & Execution Rules (AUTO / MANUAL / CHART)');

    // 1A: CHART & Broker-Terminal Independence
    // Any trade initiated from the chart or directly on Capital.com terminal is classified as CHART
    // and must NEVER block AUTO or MANUAL strategy execution (even if it has no SL or no TP).
    clearManualRegistriesForTest();
    resetXauWaveStates();
    const chartDirectOrder: ActivePosition = {
      id: 'POS-CHART-UI-1',
      dealId: 'DEAL-CHART-UI-1',
      accountName: 'Sanjay Jaiswal (Live)',
      epic: 'XAUUSD',
      direction: 'BUY',
      lotIndex: 0,
      lotType: 'EDGE_STOP',
      origin: 'CHART',
      executionCategory: 'CHART',
      ownershipCategory: 'YOUTRA_CHART',
      leg: 'MANUAL',
      orderStatus: 'FILLED',
      entryPrice: 3000,
      currentPrice: 3010,
      size: 0.05,
      marginPct: 0.5,
      sl: 0,
      tp: 0,
      openTime: new Date().toISOString(),
      unrealizedPnl: 0.5,
      provenance: 'LIVE_CAPITAL_API',
    };
    const brokerTerminalOrder: ActivePosition = {
      id: 'POS-BROKER-TERM-2',
      dealId: 'DEAL-BROKER-TERM-2',
      accountName: 'Sanjay Jaiswal (Live)',
      epic: 'XAUUSD',
      direction: 'SELL',
      lotIndex: 0,
      lotType: 'EDGE_STOP',
      origin: 'CHART',
      executionCategory: 'CHART',
      ownershipCategory: 'CAPITAL_DIRECT_CHART',
      leg: 'MANUAL',
      orderStatus: 'FILLED',
      entryPrice: 3020,
      currentPrice: 3010,
      size: 0.05,
      marginPct: 0.5,
      sl: 0,
      tp: 0,
      openTime: new Date().toISOString(),
      unrealizedPnl: 0.5,
      provenance: 'LIVE_CAPITAL_API',
    };
    setTradingTestStateForTest({
      positions: [chartDirectOrder, brokerTerminalOrder],
      lastBrokerReconciliationAt: new Date().toISOString(),
      brokerOrdersSyncHealthy: true,
      clearAutoDealRegistry: true,
      clearManualStrategyDealRegistry: true,
    });
    const riskState = getManualRiskAndUnprotectedState();
    assert(
      riskState.unprotectedManualExposure === false,
      'CHART and external broker terminal orders must NEVER trigger unprotectedManualExposure'
    );
    console.log('  ✓ 1A: Chart UI trades (YOUTRA_CHART) & Broker Terminal trades (CAPITAL_DIRECT_CHART) never block AUTO or MANUAL');

    // 1B: Mutual exclusion between AUTO and MANUAL strategy orders
    sym.cmp = 3025.0;
    sym.bid = 3024.8;
    sym.ask = 3025.2;
    sym.brickSize = 5.0;
    sym.tick = 0.01;
    sym.trend = 1;
    sym.greenRun = 2;
    sym.redRun = 0;
    sym.lastClose = 3025.0;
    sym.totalBricks = 100;
    sym.waveCount = 10;
    sym.isQualified = true;
    sym.config.greenBuy = 2;
    sym.config.redSell = 2;
    sym.config.redExit = 1;
    sym.config.greenCover = 1;
    sym.config.useSupertrend = false;
    capitalQuoteTimestamps.XAUUSD = Date.now();

    // When AUTO mode is active, MANUAL strategy orders must be blocked
    sym.config.autoMode = true;
    const manWhileAuto = await initiateUnifiedStrategyExecution({
      sym,
      direction: 'BUY',
      initiationMode: 'MANUAL',
    });
    assert(
      !manWhileAuto.ok && manWhileAuto.reason?.includes('AUTO_MODE_ACTIVE'),
      `Expected MANUAL strategy order to be rejected while AUTO mode is active, got: ${JSON.stringify(manWhileAuto)}`
    );

    // When MANUAL mode is active, AUTO strategy orders must be blocked
    sym.config.autoMode = false;
    const autoWhileMan = await initiateUnifiedStrategyExecution({
      sym,
      direction: 'BUY',
      initiationMode: 'AUTO',
    });
    assert(
      !autoWhileMan.ok && autoWhileMan.reason?.includes('MANUAL mode'),
      `Expected AUTO strategy order to be rejected while MANUAL mode is active, got: ${JSON.stringify(autoWhileMan)}`
    );
    console.log('  ✓ 1B: Mutual exclusion enforced (AUTO blocks MANUAL strategy; MANUAL blocks AUTO strategy)');

    // =========================================================================
    // SECTION 2: AUTO Trading Strategy – Without Supertrend
    // =========================================================================
    console.log('\n[SECTION 2] AUTO Trading Strategy – Without Supertrend');

    await enableAutoWorkerLease();
    for (const direction of ['BUY', 'SELL'] as const) {
      clearManualRegistriesForTest();
      resetXauWaveStates();
      setTradingTestStateForTest({
        positions: [chartDirectOrder, brokerTerminalOrder],
        lastBrokerReconciliationAt: new Date().toISOString(),
        brokerOrdersSyncHealthy: true,
        clearAutoDealRegistry: true,
        clearManualStrategyDealRegistry: true,
        consumedSignalKeys: { XAUUSD: null },
        completedWaveDir: { XAUUSD: null },
      });

      sym.config.autoMode = true;
      sym.config.useSupertrend = false;
      sym.brickSize = 5.0;
      sym.tick = 0.01;
      sym.lastClose = 3025.0;
      sym.cmp = direction === 'BUY' ? 3028.0 : 3022.0;
      sym.bid = sym.cmp - 0.2;
      sym.ask = sym.cmp + 0.2;
      sym.trend = direction === 'BUY' ? 1 : -1;
      sym.greenRun = direction === 'BUY' ? 2 : 0;
      sym.redRun = direction === 'SELL' ? 2 : 0;
      sym.totalBricks = direction === 'BUY' ? 110 : 120;
      sym.waveCount = direction === 'BUY' ? 15 : 16;
      sym.isQualified = true;
      capitalQuoteTimestamps.XAUUSD = Date.now();

      let leg1Payload: any = null;
      let leg2Payload: any = null;
      const closedDealIds: string[] = [];
      const cancelledOrderIds: string[] = [];
      let workingOrdersOnBroker: any[] = [];
      // Keep CHART and external broker positions on broker to prove AUTO never touches them!
      let openPositionsOnBroker: any[] = [
        {
          position: {
            dealId: chartDirectOrder.dealId,
            epic: 'XAUUSD',
            direction: 'BUY',
            size: 0.05,
            level: 3000,
          },
          market: { epic: 'GOLD', bid: sym.bid, offer: sym.ask },
        },
      ];

      const expectedLeg1Level = 3025.0;
      const expectedLeg2Level = direction === 'BUY' ? 3022.5 : 3027.5; // Midpoint of qualifying brick
      const expectedLeg1Tp = direction === 'BUY' ? 3050.0 : 3000.0; // 5 bricks (5 * 5.0 = 25.0)

      setMockTransportHook(async ({ endpoint, method, body }) => {
        if (endpoint === '/session' && method === 'POST') {
          return {
            ok: true,
            status: 200,
            headers: { cst: 'test-cst', 'x-security-token': 'test-token' },
            data: { currentAccountId: '286958684369951974' },
          };
        }
        if (endpoint === '/accounts' && method === 'GET') {
          return {
            ok: true,
            status: 200,
            data: {
              accounts: [
                {
                  accountId: '286958684369951974',
                  accountName: 'Sanjay Jaiswal (Live)',
                  currency: 'USD',
                  balance: { balance: 25000, deposit: 25000, available: 25000 },
                },
              ],
            },
          };
        }
        if (endpoint === '/workingorders' && method === 'POST') {
          const parsed = typeof body === 'string' ? JSON.parse(body) : body;
          if (!leg1Payload) {
            leg1Payload = { ...parsed };
            workingOrdersOnBroker.push({
              workingOrderData: {
                dealId: `deal-auto-${direction}-leg1`,
                epic: parsed.epic,
                direction: parsed.direction,
                orderSize: parsed.size,
                orderLevel: parsed.level,
                stopLevel: parsed.stopLevel ?? null,
                profitLevel: parsed.profitLevel ?? null,
              },
            });
            return { ok: true, status: 200, data: { dealReference: `ref-auto-${direction}-leg1` } };
          } else {
            leg2Payload = { ...parsed };
            workingOrdersOnBroker.push({
              workingOrderData: {
                dealId: `deal-auto-${direction}-leg2`,
                epic: parsed.epic,
                direction: parsed.direction,
                orderSize: parsed.size,
                orderLevel: parsed.level,
                stopLevel: parsed.stopLevel ?? null,
                profitLevel: parsed.profitLevel ?? null,
              },
            });
            return { ok: true, status: 200, data: { dealReference: `ref-auto-${direction}-leg2` } };
          }
        }
        if (endpoint.startsWith('/confirms/') && method === 'GET') {
          const isLeg1 = endpoint.includes('leg1');
          return {
            ok: true,
            status: 200,
            data: {
              dealId: isLeg1 ? `deal-auto-${direction}-leg1` : `deal-auto-${direction}-leg2`,
              dealStatus: 'ACCEPTED',
              status: 'WORKING',
              level: isLeg1 ? expectedLeg1Level : expectedLeg2Level,
            },
          };
        }
        if (endpoint.startsWith('/positions/') && method === 'PUT') {
          return { ok: true, status: 200, data: { dealReference: 'ref-amend' } };
        }
        if (endpoint.startsWith('/positions/') && method === 'DELETE') {
          const did = decodeURIComponent(endpoint.replace('/positions/', ''));
          closedDealIds.push(did);
          openPositionsOnBroker = openPositionsOnBroker.filter(p => p.position.dealId !== did);
          return { ok: true, status: 200, data: { dealReference: `ref-close-${did}` } };
        }
        if (endpoint.startsWith('/workingorders/') && method === 'DELETE') {
          const did = decodeURIComponent(endpoint.replace('/workingorders/', ''));
          cancelledOrderIds.push(did);
          workingOrdersOnBroker = workingOrdersOnBroker.filter(w => w.workingOrderData.dealId !== did);
          return { ok: true, status: 200, data: { dealReference: `ref-cancel-${did}` } };
        }
        if (endpoint === '/workingorders' && method === 'GET') {
          return { ok: true, status: 200, data: { workingOrders: workingOrdersOnBroker } };
        }
        if (endpoint === '/positions' && method === 'GET') {
          return { ok: true, status: 200, data: { positions: openPositionsOnBroker } };
        }
        return { ok: true, status: 200, data: {} };
      });

      const initRes = await initiateUnifiedStrategyExecution({
        sym,
        direction,
        initiationMode: 'AUTO',
      });
      assert(initRes.ok, `AUTO ${direction} without Supertrend failed to initiate: ${initRes.reason}`);
      assert(leg1Payload !== null, `AUTO ${direction} Leg 1 payload must be submitted`);
      assert(leg1Payload.type === 'LIMIT', `AUTO ${direction} 1 must be a LIMIT order`);
      assert(approxEq(leg1Payload.level, expectedLeg1Level), `AUTO ${direction} 1 level must be ${expectedLeg1Level}`);
      assert(approxEq(leg1Payload.profitLevel, expectedLeg1Tp), `AUTO ${direction} 1 TP must be 5 bricks (${expectedLeg1Tp})`);
      assert(
        leg1Payload.stopLevel === undefined || leg1Payload.stopLevel === null,
        `AUTO ${direction} 1 must have NO Stop Loss (got ${leg1Payload.stopLevel})`
      );

      // Simulate Leg 1 fill -> submits Leg 2 at midpoint with NO TP and NO SL
      workingOrdersOnBroker = [];
      openPositionsOnBroker.push({
        position: {
          dealId: `deal-auto-${direction}-leg1`,
          epic: 'XAUUSD',
          direction,
          size: leg1Payload.size,
          level: expectedLeg1Level,
          profitLevel: expectedLeg1Tp,
        },
        market: { epic: 'GOLD', bid: sym.bid, offer: sym.ask },
      });
      registerAutonomousDeal({
        dealId: `deal-auto-${direction}-leg1`,
        epic: 'XAUUSD',
        waveId: waveStates.XAUUSD.waveId!,
        leg: 'LEG1',
        direction,
        orderId: `deal-auto-${direction}-leg1`,
        bucket: 'AUTO',
      });
      setTradingTestStateForTest({
        positions: [
          chartDirectOrder,
          brokerTerminalOrder,
          {
            id: `deal-auto-${direction}-leg1`,
            dealId: `deal-auto-${direction}-leg1`,
            accountName: 'Sanjay Jaiswal (Live)',
            epic: 'XAUUSD',
            direction,
            lotIndex: 0,
            lotType: 'EDGE_STOP',
            origin: 'AUTO',
            executionCategory: 'AUTO',
            ownershipCategory: 'YOUTRA_AUTO',
            leg: 'LEG1',
            waveId: waveStates.XAUUSD.waveId,
            orderStatus: 'FILLED',
            entryPrice: expectedLeg1Level,
            currentPrice: expectedLeg1Level,
            size: leg1Payload.size,
            marginPct: 0.5,
            tp: expectedLeg1Tp,
            sl: 0,
            brokerStopLevel: null,
            brokerStopVerified: false,
            openTime: new Date().toISOString(),
            unrealizedPnl: 0,
          },
        ],
      });
      await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false, false, 'AUTO');

      assert(leg2Payload !== null, `AUTO ${direction} 2 must submit after Leg 1 fill`);
      assert(leg2Payload.type === 'LIMIT', `AUTO ${direction} 2 must be a LIMIT order`);
      assert(approxEq(leg2Payload.level, expectedLeg2Level), `AUTO ${direction} 2 level must be midpoint ${expectedLeg2Level}`);
      assert(
        leg2Payload.profitLevel === undefined || leg2Payload.profitLevel === null,
        `AUTO ${direction} 2 must have NO Take Profit (got ${leg2Payload.profitLevel})`
      );
      assert(
        leg2Payload.stopLevel === undefined || leg2Payload.stopLevel === null,
        `AUTO ${direction} 2 must have NO Stop Loss (got ${leg2Payload.stopLevel})`
      );

      // Simulate 1 completed reversal Renko candle -> closes AUTO Leg 1 and cancels pending AUTO Leg 2, leaves CHART untouched
      sym.trend = direction === 'BUY' ? -1 : 1;
      sym.redRun = direction === 'BUY' ? 1 : 0;
      sym.greenRun = direction === 'SELL' ? 1 : 0;
      sym.lastClose = direction === 'BUY' ? 3015.0 : 3035.0;
      sym.totalBricks += 1;

      await reconcileWaveStateAndEvaluateConfirmedBricks(sym, true, false, 'AUTO');
      assert(
        closedDealIds.includes(`deal-auto-${direction}-leg1`),
        `1 completed reversal brick must close AUTO ${direction} 1 position`
      );
      assert(
        cancelledOrderIds.includes(`deal-auto-${direction}-leg2`),
        `1 completed reversal brick must cancel pending AUTO ${direction} 2 order`
      );
      assert(
        !closedDealIds.includes(chartDirectOrder.dealId!),
        `AUTO ${direction} reversal exit must NEVER close CHART trades`
      );
      console.log(
        `  ✓ 2-${direction}: ${direction} 1 LIMIT @ ${expectedLeg1Level} (5B TP=${expectedLeg1Tp}, No SL) | ${direction} 2 LIMIT @ ${expectedLeg2Level} (No TP, No SL) | 1-brick reversal exited AUTO & left CHART untouched`
      );
    }

    // =========================================================================
    // SECTION 3: AUTO Trading Strategy – With Supertrend Enabled (ATR=1, Factor=2.1)
    // =========================================================================
    console.log('\n[SECTION 3] AUTO Trading Strategy – With Supertrend Enabled (ATR=1, Factor=2.1)');
    sym.config.autoMode = true;
    sym.config.useSupertrend = true;
    sym.config.stAtrLen = 1;
    sym.config.stFactor = 2.1;

    // 3A: Fail-closed when Supertrend is unavailable (< 2 confirmed bricks)
    sym.bricksHistory = createMockBricks([{ open: 2990, close: 3000, dir: 1, confirmed: true }]);
    const stUnavailable = evaluateSupertrendGate(sym);
    assert(stUnavailable.value === null, 'Supertrend value must be null when < 2 bricks exist');
    assert(
      !stUnavailable.buyEntryPassed &&
        !stUnavailable.sellEntryPassed &&
        !stUnavailable.buyExitPassed &&
        !stUnavailable.sellExitPassed,
      'Supertrend gate must fail closed when value is null'
    );
    console.log('  ✓ 3A: Supertrend gate fails closed when Supertrend value is null/unavailable');

    // 3B: AUTO BUY with Supertrend enabled:
    // Entry requires 2 consecutive green bricks AND close > Supertrend
    // Exit requires 1 completed red brick AND close < Supertrend
    sym.brickSize = 10.0;
    sym.bricksHistory = createMockBricks([
      { open: 2960, close: 2970, dir: 1 },
      { open: 2970, close: 2980, dir: 1 },
      { open: 2980, close: 2990, dir: 1 },
      { open: 2990, close: 3000, dir: 1 },
    ]);
    sym.lastClose = 3000;
    sym.trend = 1;
    sym.greenRun = 4;
    sym.redRun = 0;
    const stBuyEntryGate = evaluateSupertrendGate(sym);
    assert(
      stBuyEntryGate.value !== null && sym.lastClose > stBuyEntryGate.value && stBuyEntryGate.buyEntryPassed,
      `Expected green close 3000 > Supertrend ${stBuyEntryGate.value}`
    );

    // 1 red brick closing at 2980 (still ABOVE Supertrend lowerBand 2974) -> buyExitPassed must be FALSE!
    sym.bricksHistory = createMockBricks([
      { open: 2960, close: 2970, dir: 1 },
      { open: 2970, close: 2980, dir: 1 },
      { open: 2980, close: 2990, dir: 1 },
      { open: 2990, close: 3000, dir: 1 },
      { open: 2990, close: 2980, dir: -1 },
    ]);
    sym.lastClose = 2980;
    sym.trend = -1;
    sym.greenRun = 0;
    sym.redRun = 1;
    const stBuyHoldGate = evaluateSupertrendGate(sym);
    assert(
      stBuyHoldGate.buyExitPassed === false,
      `1 reversal red candle closing at 2980 > Supertrend (${stBuyHoldGate.value}) must NOT trigger BUY exit`
    );

    // Subsequent red brick closing at 2960 (BELOW Supertrend) -> buyExitPassed must be TRUE!
    sym.bricksHistory = createMockBricks([
      { open: 2960, close: 2970, dir: 1 },
      { open: 2970, close: 2980, dir: 1 },
      { open: 2980, close: 2990, dir: 1 },
      { open: 2990, close: 3000, dir: 1 },
      { open: 2990, close: 2980, dir: -1 },
      { open: 2980, close: 2970, dir: -1 },
      { open: 2970, close: 2960, dir: -1 },
    ]);
    sym.lastClose = 2960;
    sym.trend = -1;
    sym.greenRun = 0;
    sym.redRun = 3;
    const stBuyExitGate = evaluateSupertrendGate(sym);
    assert(
      stBuyExitGate.buyExitPassed === true,
      `Reversal red candle closing at 2960 < Supertrend (${stBuyExitGate.value}) MUST trigger BUY exit`
    );
    console.log(
      `  ✓ 3B: AUTO BUY with Supertrend entry (3000 > ST ${stBuyEntryGate.value}), hold on red above ST (2980 > ST ${stBuyHoldGate.value}), exit on red below ST (2960 < ST ${stBuyExitGate.value}) verified`
    );

    // 3C: AUTO SELL with Supertrend enabled (Exact Mirror):
    // Entry requires 2 consecutive red bricks AND close < Supertrend
    // Exit requires 1 completed green brick AND close > Supertrend
    assert(
      stBuyExitGate.sellEntryPassed === true,
      `Red candle closing at 2960 < Supertrend (${stBuyExitGate.value}) MUST qualify SELL entry`
    );
    // 1 green brick closing at 2980 (still BELOW Supertrend upperBand 2986) -> sellExitPassed must be FALSE!
    sym.bricksHistory = createMockBricks([
      { open: 2990, close: 2980, dir: -1 },
      { open: 2980, close: 2970, dir: -1 },
      { open: 2970, close: 2960, dir: -1 },
      { open: 2970, close: 2980, dir: 1 },
    ]);
    sym.lastClose = 2980;
    sym.trend = 1;
    sym.greenRun = 1;
    sym.redRun = 0;
    const stSellHoldGate = evaluateSupertrendGate(sym);
    assert(
      stSellHoldGate.sellExitPassed === false,
      `1 reversal green candle closing at 2980 < Supertrend (${stSellHoldGate.value}) must NOT trigger SELL exit`
    );
    // Green brick closing at 2990 (ABOVE Supertrend) -> sellExitPassed must be TRUE!
    sym.bricksHistory = createMockBricks([
      { open: 2990, close: 2980, dir: -1 },
      { open: 2980, close: 2970, dir: -1 },
      { open: 2970, close: 2960, dir: -1 },
      { open: 2970, close: 2980, dir: 1 },
      { open: 2980, close: 2990, dir: 1 },
    ]);
    sym.lastClose = 2990;
    sym.trend = 1;
    sym.greenRun = 2;
    sym.redRun = 0;
    const stSellExitGate = evaluateSupertrendGate(sym);
    assert(
      stSellExitGate.sellExitPassed === true,
      `Reversal green candle closing at 2990 > Supertrend (${stSellExitGate.value}) MUST trigger SELL exit`
    );
    console.log(
      `  ✓ 3C: AUTO SELL with Supertrend entry (2960 < ST ${stBuyExitGate.value}), hold on green below ST (2980 < ST ${stSellHoldGate.value}), exit on green above ST (2990 > ST ${stSellExitGate.value}) verified`
    );

    // =========================================================================
    // SECTION 4: MANUAL Trading Strategy – Without Supertrend
    // =========================================================================
    console.log('\n[SECTION 4] MANUAL Trading Strategy – Without Supertrend (Both Legs 5B TP + 1B Reversal SL)');
    delete process.env.ENABLE_TRADING_WORKER;
    delete process.env.K_REVISION;
    setExecutionFlagsForTest({
      globalPaused: true,
      botRunning: false,
      emergencyStop: false,
      disableStateFileWrite: true,
    });

    for (const direction of ['BUY', 'SELL'] as const) {
      clearManualRegistriesForTest();
      resetXauWaveStates();
      setTradingTestStateForTest({
        positions: [chartDirectOrder, brokerTerminalOrder],
        lastBrokerReconciliationAt: new Date().toISOString(),
        brokerOrdersSyncHealthy: true,
        clearAutoDealRegistry: true,
        clearManualStrategyDealRegistry: true,
        manualConsumedSignalKeys: { XAUUSD: null },
        manualCompletedWaveDir: { XAUUSD: null },
      });

      // Keep useSupertrend = true in config to prove MANUAL strategy ALWAYS operates without Supertrend!
      sym.config.autoMode = false;
      sym.config.useSupertrend = true;
      sym.brickSize = 5.0;
      sym.tick = 0.01;
      sym.lastClose = 3025.0;
      sym.cmp = direction === 'BUY' ? 3028.0 : 3022.0;
      sym.bid = sym.cmp - 0.2;
      sym.ask = sym.cmp + 0.2;
      sym.trend = direction === 'BUY' ? 1 : -1;
      sym.greenRun = direction === 'BUY' ? 2 : 0;
      sym.redRun = direction === 'SELL' ? 2 : 0;
      sym.totalBricks = direction === 'BUY' ? 210 : 220;
      sym.waveCount = direction === 'BUY' ? 25 : 26;
      sym.isQualified = true;
      capitalQuoteTimestamps.XAUUSD = Date.now();

      let leg1Payload: any = null;
      let leg2Payload: any = null;
      const closedDealIds: string[] = [];
      const cancelledOrderIds: string[] = [];
      let workingOrdersOnBroker: any[] = [];
      let openPositionsOnBroker: any[] = [
        {
          position: {
            dealId: chartDirectOrder.dealId,
            epic: 'XAUUSD',
            direction: 'BUY',
            size: 0.05,
            level: 3000,
          },
          market: { epic: 'GOLD', bid: sym.bid, offer: sym.ask },
        },
      ];

      const expectedLeg1Level = 3025.0;
      const expectedLeg2Level = direction === 'BUY' ? 3022.5 : 3027.5;
      const expectedLeg1Tp = direction === 'BUY' ? 3050.0 : 3000.0; // 5 bricks from Leg 1
      const expectedLeg2Tp = direction === 'BUY' ? 3047.5 : 3002.5; // 5 bricks from Leg 2 midpoint
      const expectedReversalSl = direction === 'BUY' ? 3015.0 : 3035.0; // 1 reversal brick (lc ∓ 2*bs)

      setMockTransportHook(async ({ endpoint, method, body }) => {
        if (endpoint === '/session' && method === 'POST') {
          return {
            ok: true,
            status: 200,
            headers: { cst: 'test-cst', 'x-security-token': 'test-token' },
            data: { currentAccountId: '286958684369951974' },
          };
        }
        if (endpoint === '/accounts' && method === 'GET') {
          return {
            ok: true,
            status: 200,
            data: {
              accounts: [
                {
                  accountId: '286958684369951974',
                  accountName: 'Sanjay Jaiswal (Live)',
                  currency: 'USD',
                  balance: { balance: 25000, deposit: 25000, available: 25000 },
                },
              ],
            },
          };
        }
        if (endpoint === '/workingorders' && method === 'POST') {
          const parsed = typeof body === 'string' ? JSON.parse(body) : body;
          if (!leg1Payload) {
            leg1Payload = { ...parsed };
            workingOrdersOnBroker.push({
              workingOrderData: {
                dealId: `deal-man-${direction}-leg1`,
                epic: parsed.epic,
                direction: parsed.direction,
                orderSize: parsed.size,
                orderLevel: parsed.level,
                stopLevel: parsed.stopLevel ?? null,
                profitLevel: parsed.profitLevel ?? null,
              },
            });
            return { ok: true, status: 200, data: { dealReference: `ref-man-${direction}-leg1` } };
          } else {
            leg2Payload = { ...parsed };
            workingOrdersOnBroker.push({
              workingOrderData: {
                dealId: `deal-man-${direction}-leg2`,
                epic: parsed.epic,
                direction: parsed.direction,
                orderSize: parsed.size,
                orderLevel: parsed.level,
                stopLevel: parsed.stopLevel ?? null,
                profitLevel: parsed.profitLevel ?? null,
              },
            });
            return { ok: true, status: 200, data: { dealReference: `ref-man-${direction}-leg2` } };
          }
        }
        if (endpoint.startsWith('/confirms/') && method === 'GET') {
          const isLeg1 = endpoint.includes('leg1');
          return {
            ok: true,
            status: 200,
            data: {
              dealId: isLeg1 ? `deal-man-${direction}-leg1` : `deal-man-${direction}-leg2`,
              dealStatus: 'ACCEPTED',
              status: 'WORKING',
              level: isLeg1 ? expectedLeg1Level : expectedLeg2Level,
            },
          };
        }
        if (endpoint.startsWith('/positions/') && method === 'PUT') {
          return { ok: true, status: 200, data: { dealReference: 'ref-amend' } };
        }
        if (endpoint.startsWith('/positions/') && method === 'DELETE') {
          const did = decodeURIComponent(endpoint.replace('/positions/', ''));
          closedDealIds.push(did);
          openPositionsOnBroker = openPositionsOnBroker.filter(p => p.position.dealId !== did);
          return { ok: true, status: 200, data: { dealReference: `ref-close-${did}` } };
        }
        if (endpoint.startsWith('/workingorders/') && method === 'DELETE') {
          const did = decodeURIComponent(endpoint.replace('/workingorders/', ''));
          cancelledOrderIds.push(did);
          workingOrdersOnBroker = workingOrdersOnBroker.filter(w => w.workingOrderData.dealId !== did);
          return { ok: true, status: 200, data: { dealReference: `ref-cancel-${did}` } };
        }
        if (endpoint === '/workingorders' && method === 'GET') {
          return { ok: true, status: 200, data: { workingOrders: workingOrdersOnBroker } };
        }
        if (endpoint === '/positions' && method === 'GET') {
          return { ok: true, status: 200, data: { positions: openPositionsOnBroker } };
        }
        return { ok: true, status: 200, data: {} };
      });

      const initRes = await initiateUnifiedStrategyExecution({
        sym,
        direction,
        initiationMode: 'MANUAL',
      });
      assert(initRes.ok, `MANUAL ${direction} failed to initiate: ${initRes.reason}`);
      assert(leg1Payload !== null, `MANUAL ${direction} 1 payload must be submitted`);
      assert(leg1Payload.type === 'LIMIT', `MANUAL ${direction} 1 must be a LIMIT order`);
      assert(approxEq(leg1Payload.level, expectedLeg1Level), `MANUAL ${direction} 1 level must be ${expectedLeg1Level}`);
      assert(approxEq(leg1Payload.profitLevel, expectedLeg1Tp), `MANUAL ${direction} 1 TP must be 5 bricks (${expectedLeg1Tp})`);
      assert(approxEq(leg1Payload.stopLevel, expectedReversalSl), `MANUAL ${direction} 1 SL must be 1 reversal brick (${expectedReversalSl})`);

      // Simulate Leg 1 fill -> submits Leg 2 at midpoint with BOTH 5-brick TP and 1-brick reversal SL
      workingOrdersOnBroker = [];
      openPositionsOnBroker.push({
        position: {
          dealId: `deal-man-${direction}-leg1`,
          epic: 'XAUUSD',
          direction,
          size: leg1Payload.size,
          level: expectedLeg1Level,
          stopLevel: expectedReversalSl,
          profitLevel: expectedLeg1Tp,
        },
        market: { epic: 'GOLD', bid: sym.bid, offer: sym.ask },
      });
      registerAutonomousDeal({
        dealId: `deal-man-${direction}-leg1`,
        epic: 'XAUUSD',
        waveId: manualWaveStates.XAUUSD.waveId!,
        leg: 'LEG1',
        direction,
        orderId: `deal-man-${direction}-leg1`,
        bucket: 'MANUAL',
      });
      setTradingTestStateForTest({
        positions: [
          chartDirectOrder,
          brokerTerminalOrder,
          {
            id: `deal-man-${direction}-leg1`,
            dealId: `deal-man-${direction}-leg1`,
            accountName: 'Sanjay Jaiswal (Live)',
            epic: 'XAUUSD',
            direction,
            lotIndex: 0,
            lotType: 'EDGE_STOP',
            origin: 'MANUAL',
            executionCategory: 'MANUAL',
            ownershipCategory: 'YOUTRA_MANUAL',
            leg: 'LEG1',
            waveId: manualWaveStates.XAUUSD.waveId,
            orderStatus: 'FILLED',
            entryPrice: expectedLeg1Level,
            currentPrice: expectedLeg1Level,
            size: leg1Payload.size,
            marginPct: 0.5,
            tp: expectedLeg1Tp,
            sl: expectedReversalSl,
            brokerStopLevel: expectedReversalSl,
            brokerStopVerified: true,
            openTime: new Date().toISOString(),
            unrealizedPnl: 0,
          },
        ],
      });
      await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false, false, 'MANUAL');

      assert(leg2Payload !== null, `MANUAL ${direction} 2 must submit after Leg 1 fill`);
      assert(leg2Payload.type === 'LIMIT', `MANUAL ${direction} 2 must be a LIMIT order`);
      assert(approxEq(leg2Payload.level, expectedLeg2Level), `MANUAL ${direction} 2 level must be midpoint ${expectedLeg2Level}`);
      assert(approxEq(leg2Payload.profitLevel, expectedLeg2Tp), `MANUAL ${direction} 2 TP must be 5 bricks (${expectedLeg2Tp})`);
      assert(approxEq(leg2Payload.stopLevel, expectedReversalSl), `MANUAL ${direction} 2 SL must be 1 reversal brick (${expectedReversalSl})`);

      // Simulate 1 completed reversal Renko candle -> closes MANUAL Leg 1 and cancels pending MANUAL Leg 2, leaves CHART untouched
      sym.trend = direction === 'BUY' ? -1 : 1;
      sym.redRun = direction === 'BUY' ? 1 : 0;
      sym.greenRun = direction === 'SELL' ? 1 : 0;
      sym.lastClose = expectedReversalSl;
      sym.totalBricks += 1;

      await reconcileWaveStateAndEvaluateConfirmedBricks(sym, true, false, 'MANUAL');
      assert(
        closedDealIds.includes(`deal-man-${direction}-leg1`),
        `1 completed reversal brick must close MANUAL ${direction} 1 position`
      );
      assert(
        cancelledOrderIds.includes(`deal-man-${direction}-leg2`),
        `1 completed reversal brick must cancel pending MANUAL ${direction} 2 order`
      );
      assert(
        !closedDealIds.includes(chartDirectOrder.dealId!),
        `MANUAL ${direction} reversal exit must NEVER close CHART trades`
      );
      console.log(
        `  ✓ 4-${direction}: ${direction} 1 LIMIT @ ${expectedLeg1Level} (5B TP=${expectedLeg1Tp}, 1B SL=${expectedReversalSl}) | ${direction} 2 LIMIT @ ${expectedLeg2Level} (5B TP=${expectedLeg2Tp}, 1B SL=${expectedReversalSl}) | 1-brick reversal exited MANUAL & left CHART untouched`
      );
    }

    console.log('\n======================================================================');
    console.log('  ALL AUTO / MANUAL / CHART STRATEGY SPECIFICATION TESTS PASSED!      ');
    console.log('======================================================================');
  } finally {
    setMockTransportHook(null);
    sym.config.autoMode = origAutoMode;
    sym.config.useSupertrend = origUseSt;
    sym.config.stAtrLen = origStAtrLen;
    sym.config.stFactor = origStFactor;
    sym.bricksHistory = origBricks;
    sym.brickSize = origBrickSize;
    if (savedEnv.ENABLE_TRADING_WORKER !== undefined) {
      process.env.ENABLE_TRADING_WORKER = savedEnv.ENABLE_TRADING_WORKER;
    } else {
      delete process.env.ENABLE_TRADING_WORKER;
    }
    if (savedEnv.K_REVISION !== undefined) {
      process.env.K_REVISION = savedEnv.K_REVISION;
    } else {
      delete process.env.K_REVISION;
    }
    setExecutionFlagsForTest({
      globalPaused: true,
      botRunning: false,
      emergencyStop: false,
      disableStateFileWrite: false,
    });
  }
}

runSuite().catch((err) => {
  console.error('STRATEGY SPECIFICATION VERIFICATION FAILED:', err);
  process.exit(1);
});
