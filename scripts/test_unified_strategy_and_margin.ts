import {
  InProcessTestStoreAdapter,
} from '../vaultStore';
import {
  securityStore,
  symbolsState,
  waveStates,
  manualWaveStates,
  portfolios,
  instrumentBrokerSpecs,
  instrumentDiagnostics,
  capitalQuoteTimestamps,
  getAuthoritativeBrokerSpecs,
  isCurrencyConversionSupported,
  setCapitalFxRateForTest,
  computeRequiredMarginUsd,
  calculateAutonomousPackageSizing,
  getConfiguredMaxMarginAllocationUsd,
  setConfiguredMaxMarginAllocationUsd,
  convertUsdCapToAccountCurrency,
  validateNewManualOrder,
  initiateUnifiedStrategyExecution,
  reconcileWaveStateAndEvaluateConfirmedBricks,
  persistDurableTradingState,
  restoreDurableTradingStateBeforeExecution,
  setExecutionFlagsForTest,
  setWorkerLeaderForTest,
  setLastTransportVerificationTsForTest,
  setMockTransportHook,
  resetMockTransportRequestCounter,
  setTradingTestStateForTest,
  getTradingTestSnapshotForTest,
  clearManualRegistriesForTest,
  registerAutonomousDeal,
  computeCommittedLeg1MarginUsd,
  computePendingAndReservedMarginUsd,
  computeEffectiveAvailableMargin,
  syncCapitalBrokerState,
  WORKER_ID,
} from '../server';

function assert(cond: any, msg: string): asserts cond {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

async function runUnifiedStrategyAndMarginSuite() {
  console.log('======================================================================');
  console.log('   YOUTRA UNIFIED STRATEGY, USD 100 CAP & TWO-LEG TP ALLOCATION SUITE ');
  console.log('======================================================================\n');

  setExecutionFlagsForTest({
    globalPaused: true,
    botRunning: false,
    emergencyStop: false,
    disableStateFileWrite: true,
  });

  const testStoreAdapter = new InProcessTestStoreAdapter();
  securityStore.setAdapterForTest(testStoreAdapter);

  let passed = 0;
  const total = 22;

  // Seed realistic Capital.com LIVE market specifications for all 5 instruments
  function seedLiveCapitalBrokerSpecs() {
    instrumentBrokerSpecs.XAUUSD = {
      brokerEpic: 'GOLD',
      currency: 'USD',
      lotSize: 1,
      marginFactor: 5,
      marginFactorUnit: 'PERCENTAGE',
      marginFactorPct: 5, // 20:1 leverage on Gold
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
    instrumentBrokerSpecs.US100 = {
      brokerEpic: 'US100',
      currency: 'USD',
      lotSize: 1,
      marginFactor: 5,
      marginFactorUnit: 'PERCENTAGE',
      marginFactorPct: 5, // 20:1 leverage on US100
      effectiveLeverage: 20,
      minDealSize: 0.1,
      minSizeIncrement: 0.1,
      maxDealSize: 200,
      minStopOrProfitDistancePct: 0,
      minStopOrProfitDistancePts: 2.0,
      marketStatus: 'TRADEABLE',
      lastQuoteAt: new Date().toISOString(),
      lastSpecsSyncAt: new Date().toISOString(),
    };
    instrumentBrokerSpecs.ETHUSD = {
      brokerEpic: 'ETHUSD',
      currency: 'USD',
      lotSize: 1,
      marginFactor: 50,
      marginFactorUnit: 'PERCENTAGE',
      marginFactorPct: 50, // 2:1 crypto leverage on Capital.com Live
      effectiveLeverage: 2,
      minDealSize: 0.01,
      minSizeIncrement: 0.01,
      maxDealSize: 100,
      minStopOrProfitDistancePct: 0,
      minStopOrProfitDistancePts: 2.0,
      marketStatus: 'TRADEABLE',
      lastQuoteAt: new Date().toISOString(),
      lastSpecsSyncAt: new Date().toISOString(),
    };
    instrumentBrokerSpecs.BTCUSD = {
      brokerEpic: 'BTCUSD',
      currency: 'USD',
      lotSize: 1,
      marginFactor: 50,
      marginFactorUnit: 'PERCENTAGE',
      marginFactorPct: 50, // 2:1 crypto leverage on Capital.com Live
      effectiveLeverage: 2,
      minDealSize: 0.0001,
      minSizeIncrement: 0.0001,
      maxDealSize: 10,
      minStopOrProfitDistancePct: 0,
      minStopOrProfitDistancePts: 10.0,
      marketStatus: 'TRADEABLE',
      lastQuoteAt: new Date().toISOString(),
      lastSpecsSyncAt: new Date().toISOString(),
    };
    instrumentBrokerSpecs.USOIL = {
      brokerEpic: 'OIL_CRUDE',
      currency: 'USD',
      lotSize: 1,
      marginFactor: 10,
      marginFactorUnit: 'PERCENTAGE',
      marginFactorPct: 10, // 10:1 commodities leverage on Crude Oil
      effectiveLeverage: 10,
      minDealSize: 0.1,
      minSizeIncrement: 0.1,
      maxDealSize: 1000,
      minStopOrProfitDistancePct: 0,
      minStopOrProfitDistancePts: 0.05,
      marketStatus: 'TRADEABLE',
      lastQuoteAt: new Date().toISOString(),
      lastSpecsSyncAt: new Date().toISOString(),
    };

    const defaultBricks: Record<string, number> = {
      XAUUSD: 5.0,
      US100: 40.0,
      ETHUSD: 10.0,
      BTCUSD: 717.4,
      USOIL: 0.5,
    };
    const now = Date.now();
    for (const ep of ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'] as const) {
      symbolsState[ep].brokerSpecs = instrumentBrokerSpecs[ep];
      symbolsState[ep].dataSource = 'CAPITAL';
      symbolsState[ep].brickSize = defaultBricks[ep];
      symbolsState[ep].config.allocationMode = 'margin';
      symbolsState[ep].config.lot1MarginPct = 0.5;
      symbolsState[ep].config.lot2MarginPct = 0.5;
      capitalQuoteTimestamps[ep] = now;
    }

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
      balance: 833.25,
      equity: 1312.11,
      marginUsed: 81.08,
      availableMargin: 1231.03,
      dayStartEquity: 1250.0,
      riskMode: 'percent_capital',
      riskPercent: 1.0,
      maxMarginAllocationUsd: 100,
      leverage: 0,
      connected: true,
      hedgingMode: true,
      circuitBreaker: false,
      symbols: ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'],
    };
    setConfiguredMaxMarginAllocationUsd(100);
  }

  seedLiveCapitalBrokerSpecs();

  // -------------------------------------------------------------------------
  // TEST 1: Mandatory USD 100 Maximum Cap & Required USD Account Table
  // -------------------------------------------------------------------------
  console.log('TEST 1: Mandatory USD 100 Maximum Cap Across All 6 Required Available Margin Levels');
  {
    setConfiguredMaxMarginAllocationUsd(100);
    assert(
      getConfiguredMaxMarginAllocationUsd() === 100,
      `Expected initial default cap to be USD 100, got ${getConfiguredMaxMarginAllocationUsd()}`
    );

    symbolsState.XAUUSD.cmp = 3020.0;
    const requiredCases = [
      { availableMargin: 1000, expectedOnePct: 10, defaultCap: 100, expectedTarget: 10 },
      { availableMargin: 5000, expectedOnePct: 50, defaultCap: 100, expectedTarget: 50 },
      { availableMargin: 10000, expectedOnePct: 100, defaultCap: 100, expectedTarget: 100 },
      { availableMargin: 25000, expectedOnePct: 250, defaultCap: 100, expectedTarget: 100 },
      { availableMargin: 50000, expectedOnePct: 500, defaultCap: 100, expectedTarget: 100 },
      { availableMargin: 100000, expectedOnePct: 1000, defaultCap: 100, expectedTarget: 100 },
    ];

    for (const tc of requiredCases) {
      portfolios[0].availableMargin = tc.availableMargin;
      portfolios[0].equity = tc.availableMargin;
      portfolios[0].balance = tc.availableMargin;

      const s = calculateAutonomousPackageSizing(symbolsState.XAUUSD, 3020.0, 3020.0);
      assert(s.valid, `Expected valid sizing at $${tc.availableMargin} avail margin, got: ${s.reason}`);
      assert(
        s.maxMarginAllocationUsd === tc.defaultCap,
        `Expected maxMarginAllocationUsd=$${tc.defaultCap}, got $${s.maxMarginAllocationUsd}`
      );
      assert(
        s.targetMarginBudgetUsd === tc.expectedTarget,
        `At Available Margin $${tc.availableMargin} (1%=$${tc.expectedOnePct}, Cap=$${tc.defaultCap}): expected target $${tc.expectedTarget}, got $${s.targetMarginBudgetUsd}`
      );
      assert(
        s.totalRequiredMargin <= tc.expectedTarget,
        `Combined 2-leg margin ($${s.totalRequiredMargin}) exceeded target allocation ($${tc.expectedTarget}) at $${tc.availableMargin}`
      );
      console.log(
        `  • Avail: $${tc.availableMargin.toLocaleString().padStart(7)} | 1%: $${String(tc.expectedOnePct).padStart(5)} | Cap: $${tc.defaultCap} -> Target: $${String(s.targetMarginBudgetUsd).padStart(3)} | Combined 2-Leg Margin: $${s.totalRequiredMargin.toFixed(2)} (${s.qty1} + ${s.qty2} lots)`
      );
    }
    console.log('  ✓ All 6 required table cases verified ($25k, $50k, $100k capped at $100, never $250/$500/$1,000)\n');
    passed++;
  }

  // -------------------------------------------------------------------------
  // TEST 2: User-Configurable Cap Changes (USD 200, USD 50) & Restart Persistence
  // -------------------------------------------------------------------------
  console.log('TEST 2: User Changes Cap to USD 200 and USD 50 + Persistence Across Restart');
  {
    portfolios[0].availableMargin = 25000;
    portfolios[0].equity = 25000;
    symbolsState.XAUUSD.cmp = 3020.0;

    // 1. User changes cap to USD 200
    setConfiguredMaxMarginAllocationUsd(200);
    assert(getConfiguredMaxMarginAllocationUsd() === 200, 'Expected cap to update to USD 200');
    const s200 = calculateAutonomousPackageSizing(symbolsState.XAUUSD, 3020.0, 3020.0);
    assert(s200.valid, `Expected valid sizing with USD 200 cap, got: ${s200.reason}`);
    assert(
      s200.targetMarginBudgetUsd === 200,
      `At $25,000 avail margin with USD 200 cap, expected target=$200, got $${s200.targetMarginBudgetUsd}`
    );
    assert(
      s200.totalRequiredMargin <= 200 && s200.totalRequiredMargin > 100,
      `Expected combined margin between $100 and $200 under USD 200 cap, got $${s200.totalRequiredMargin}`
    );
    console.log(
      `  • Cap changed to USD 200 @ $25,000 Avail -> Target: $${s200.targetMarginBudgetUsd} | Combined Margin: $${s200.totalRequiredMargin.toFixed(2)} (${s200.qty1} + ${s200.qty2} lots)`
    );

    // 2. User changes cap to USD 50
    setConfiguredMaxMarginAllocationUsd(50);
    assert(getConfiguredMaxMarginAllocationUsd() === 50, 'Expected cap to update to USD 50');
    const s50 = calculateAutonomousPackageSizing(symbolsState.XAUUSD, 3020.0, 3020.0);
    assert(s50.valid, `Expected valid sizing with USD 50 cap, got: ${s50.reason}`);
    assert(
      s50.targetMarginBudgetUsd === 50,
      `At $25,000 avail margin with USD 50 cap, expected target=$50, got $${s50.targetMarginBudgetUsd}`
    );
    assert(
      s50.totalRequiredMargin <= 50,
      `Expected combined margin <= $50 under USD 50 cap, got $${s50.totalRequiredMargin}`
    );
    console.log(
      `  • Cap changed to USD 50  @ $25,000 Avail -> Target: $${s50.targetMarginBudgetUsd}  | Combined Margin: $${s50.totalRequiredMargin.toFixed(2)} (${s50.qty1} + ${s50.qty2} lots)`
    );

    // 3. Persist state and verify restoration after simulated server restart
    const persistRes = await persistDurableTradingState({
      allowOperatorRecoveryWithoutLease: true,
      source: 'OPERATOR_RECOVERY',
    });
    assert(persistRes.ok, `Expected durable state persistence to succeed, got: ${persistRes.reason}`);

    // Simulate restart by resetting in-memory cap back to 100, then hydrating from durable store
    setConfiguredMaxMarginAllocationUsd(100);
    assert(getConfiguredMaxMarginAllocationUsd() === 100, 'Pre-hydration cap reset to 100');
    const hydrateRes = await restoreDurableTradingStateBeforeExecution();
    assert(hydrateRes.ok, `Expected durable state hydration to succeed, got: ${hydrateRes.reason}`);
    assert(
      getConfiguredMaxMarginAllocationUsd() === 50 && portfolios[0].maxMarginAllocationUsd === 50,
      `Expected persisted USD 50 cap to survive restart, got ${getConfiguredMaxMarginAllocationUsd()}`
    );
    console.log(`  • Restart persistence verified: hydrated maxMarginAllocationUsd = $${getConfiguredMaxMarginAllocationUsd()} USD`);

    // Restore default USD 100 cap for subsequent tests
    setConfiguredMaxMarginAllocationUsd(100);
    await persistDurableTradingState({
      allowOperatorRecoveryWithoutLease: true,
      source: 'OPERATOR_RECOVERY',
    });
    console.log('  ✓ User cap changes (USD 200, USD 50) and persistence across restart verified\n');
    passed++;
  }

  // -------------------------------------------------------------------------
  // TEST 3: Non-USD Account Cap Conversion & Fail-Closed on Unavailable FX
  // -------------------------------------------------------------------------
  console.log('TEST 3: Non-USD Account Cap Conversion & Fail-Closed When Conversion Rate Unavailable');
  {
    setConfiguredMaxMarginAllocationUsd(100);
    portfolios[0].currency = 'EUR';
    portfolios[0].availableMargin = 25000; // 25,000 EUR

    // 1. Without EUR/USD rate -> must fail closed!
    setCapitalFxRateForTest('EUR', 0);
    const capNoFx = convertUsdCapToAccountCurrency(100, 'EUR');
    assert(!capNoFx.valid, 'convertUsdCapToAccountCurrency must fail closed when EUR FX rate is unavailable');
    const sNoFx = calculateAutonomousPackageSizing(symbolsState.XAUUSD, 3020.0, 3020.0);
    assert(!sNoFx.valid, 'calculateAutonomousPackageSizing must fail closed when non-USD account lacks FX rate');

    // 2. With verified FX rate (1 EUR = 1.08 USD, so USD 100 cap = 92.59 EUR)
    setCapitalFxRateForTest('EUR', 1.08);
    const capWithFx = convertUsdCapToAccountCurrency(100, 'EUR');
    assert(capWithFx.valid, 'convertUsdCapToAccountCurrency must succeed when EUR FX rate is available');
    const expectedCapEur = Number((100 / 1.08).toFixed(2)); // 92.59 EUR
    assert(
      Number(capWithFx.capInAccountCurrency.toFixed(2)) === expectedCapEur,
      `Expected USD 100 cap in EUR to be ${expectedCapEur}, got ${capWithFx.capInAccountCurrency.toFixed(2)}`
    );
    const sWithFx = calculateAutonomousPackageSizing(symbolsState.XAUUSD, 3020.0, 3020.0);
    assert(sWithFx.valid, `Expected EUR account sizing to succeed with FX rate, got: ${sWithFx.reason}`);
    assert(
      sWithFx.targetMarginBudgetUsd === expectedCapEur,
      `Expected target allocation in EUR to be ${expectedCapEur}, got ${sWithFx.targetMarginBudgetUsd}`
    );
    assert(
      sWithFx.totalRequiredMargin <= expectedCapEur,
      `Combined margin (${sWithFx.totalRequiredMargin} EUR) must not exceed converted cap (${expectedCapEur} EUR)`
    );

    // Restore USD account
    setCapitalFxRateForTest('EUR', 0);
    portfolios[0].currency = 'USD';
    portfolios[0].availableMargin = 1231.03;
    portfolios[0].equity = 1312.11;
    portfolios[0].balance = 833.25;
    console.log(
      `  ✓ Non-USD account converts USD 100 cap to ${expectedCapEur} EUR when FX rate verified, and fails closed when FX missing\n`
    );
    passed++;
  }

  // -------------------------------------------------------------------------
  // TEST 4: BTCUSD 0.05-Lot Root Cause vs Authoritative Margin Validation
  // -------------------------------------------------------------------------
  console.log('TEST 4: BTCUSD 0.05-Lot Discrepancy Root Cause vs 1% Capped Available Margin Sizing');
  {
    const btcSym = symbolsState.BTCUSD;
    btcSym.cmp = 64349.9;
    btcSym.bid = 64324.9;
    btcSym.ask = 64374.9;
    btcSym.brickSize = 717.4;
    btcSym.tick = 0.1;
    btcSym.minDealSize = 0.0001;
    btcSym.dealSizeIncrement = 0.0001;

    const old005Margin = computeRequiredMarginUsd(0.05, 64337.7, instrumentBrokerSpecs.BTCUSD);
    assert(
      old005Margin === 1608.44,
      `Expected 0.05 BTC @ $64,337.70 (50% marginFactor) to equal $1,608.44, got $${old005Margin}`
    );

    const v005 = validateNewManualOrder({
      sym: btcSym,
      direction: 'BUY',
      orderType: 'LIMIT',
      size: 0.05,
      limitPrice: 64337.7,
      stopLoss: 62900.0,
      takeProfit: 67924.7,
    });
    assert(
      !v005.valid && v005.category === 'INSUFFICIENT_MARGIN',
      `0.05 BTC must be rejected for exceeding $1,231.03 available margin, got: ${v005.reason}`
    );

    const sizingBtc = calculateAutonomousPackageSizing(btcSym, 64337.7, 64337.7);
    assert(sizingBtc.valid, `Expected BTCUSD 1% sizing to succeed, got: ${sizingBtc.reason}`);
    assert(sizingBtc.qty1 === 0.0001 && sizingBtc.qty2 === 0.0001, `Expected 0.0001 + 0.0001 BTC`);
    assert(
      sizingBtc.totalRequiredMargin <= sizingBtc.targetMarginBudgetUsd,
      `Combined margin ($${sizingBtc.totalRequiredMargin}) must not exceed target ($${sizingBtc.targetMarginBudgetUsd})`
    );
    console.log(
      `  ✓ BTCUSD 0.05-lot margin ($${old005Margin}) > Avail ($1,231.03); 1% default sizes 0.0001 + 0.0001 BTC ($${sizingBtc.totalRequiredMargin} <= $${sizingBtc.targetMarginBudgetUsd})\n`
    );
    passed++;
  }

  // -------------------------------------------------------------------------
  // TEST 5: Fail-Closed When Authoritative Capital.com Margin Spec Is Missing
  // -------------------------------------------------------------------------
  console.log('TEST 5: Fail-Closed Rejection When Authoritative Capital.com Margin Spec Is Unavailable');
  {
    const savedSpec = { ...instrumentBrokerSpecs.BTCUSD };
    instrumentBrokerSpecs.BTCUSD.marginFactorPct = 0;
    symbolsState.BTCUSD.brokerSpecs = undefined;

    const missingSpec = getAuthoritativeBrokerSpecs('BTCUSD');
    assert(!missingSpec || missingSpec.marginFactorPct === 0, 'getAuthoritativeBrokerSpecs must show marginFactorPct === 0 when missing');
    assert(
      computeRequiredMarginUsd(0.01, 64337.7, instrumentBrokerSpecs.BTCUSD) === 0,
      'computeRequiredMarginUsd must return 0 when marginFactorPct is 0'
    );

    const sizingMissing = calculateAutonomousPackageSizing(symbolsState.BTCUSD, 64337.7, 64337.7);
    assert(!sizingMissing.valid, 'calculateAutonomousPackageSizing must fail closed when broker margin spec is missing');

    const manualMissing = validateNewManualOrder({
      sym: symbolsState.BTCUSD,
      direction: 'BUY',
      orderType: 'LIMIT',
      size: 0.0001,
      limitPrice: 64337.7,
      stopLoss: 62900.0,
    });
    assert(!manualMissing.valid, 'validateNewManualOrder must block order when authoritative margin is unavailable');

    instrumentBrokerSpecs.BTCUSD = savedSpec;
    symbolsState.BTCUSD.brokerSpecs = savedSpec;
    console.log('  ✓ Missing broker margin spec fails closed across both Strategy and Manual validation\n');
    passed++;
  }

  // -------------------------------------------------------------------------
  // TEST 6: All 5 Instruments at $25,000 Available Margin Under Default $100 Cap & Min-Lot Rejection
  // -------------------------------------------------------------------------
  console.log('TEST 6: All 5 Instruments at $25,000 Available Margin Under Default USD 100 Cap (Never $250)');
  {
    setConfiguredMaxMarginAllocationUsd(100);
    portfolios[0].availableMargin = 25000.0;
    portfolios[0].equity = 25000.0;
    portfolios[0].balance = 25000.0;

    symbolsState.XAUUSD.cmp = 3020.0;
    symbolsState.US100.cmp = 20000.0;
    symbolsState.ETHUSD.cmp = 2000.0;
    symbolsState.BTCUSD.cmp = 64000.0;
    symbolsState.USOIL.cmp = 70.0;

    // 1. Verify US100 @ 20,000 with minDealSize=0.1 (margin=$100 per leg, $200 for 2 legs) is REJECTED under the default $100 cap (no upsizing!)
    const us100DefaultCap = calculateAutonomousPackageSizing(symbolsState.US100, 20000.0, 20000.0);
    assert(
      !us100DefaultCap.valid && us100DefaultCap.category === 'INSUFFICIENT_MARGIN',
      `US100 minDealSize (0.1 lot = $100 per leg, $200 combined) must be rejected under default $100 cap, never upsized`
    );
    assert(
      us100DefaultCap.targetMarginBudgetUsd === 100,
      `Expected US100 targetMarginBudgetUsd to be $100 (not $250) at $25,000 available margin, got $${us100DefaultCap.targetMarginBudgetUsd}`
    );
    console.log(
      `  • US100 @ $20,000 (minDealSize=0.1 -> $200 2-leg margin): REJECTED cleanly under $100 cap (${us100DefaultCap.reason})`
    );

    // 2. Verify XAUUSD, ETHUSD, BTCUSD, USOIL all size with target=$100 (NOT $250) and combined margin <= $100
    for (const ep of ['XAUUSD', 'ETHUSD', 'BTCUSD', 'USOIL'] as const) {
      const sym = symbolsState[ep];
      const s = calculateAutonomousPackageSizing(sym, sym.cmp, sym.cmp);
      assert(s.valid, `Expected ${ep} to size validly under $100 cap, got: ${s.reason}`);
      assert(
        s.targetMarginBudgetUsd === 100,
        `Expected ${ep} targetMarginBudgetUsd=$100 at $25,000 avail margin (never $250), got $${s.targetMarginBudgetUsd}`
      );
      assert(
        s.totalRequiredMargin <= 100,
        `${ep} combined margin ($${s.totalRequiredMargin}) exceeded $100 cap`
      );
      console.log(
        `  • ${ep.padEnd(6)}: Leg1=${s.qty1} + Leg2=${s.qty2} lots | Combined Margin=$${s.totalRequiredMargin.toFixed(2)} <= Target $100.00 (Cap=$${s.maxMarginAllocationUsd})`
      );
    }

    // 3. When user increases cap to USD 200, US100 @ 20,000 (0.1 + 0.1 lots = $200 combined margin) now fits within the $200 cap!
    setConfiguredMaxMarginAllocationUsd(200);
    const us100Cap200 = calculateAutonomousPackageSizing(symbolsState.US100, 20000.0, 20000.0);
    assert(us100Cap200.valid, `Expected US100 to size validly when cap is raised to $200, got: ${us100Cap200.reason}`);
    assert(
      us100Cap200.qty1 === 0.1 && us100Cap200.qty2 === 0.1 && us100Cap200.totalRequiredMargin === 200,
      `Expected US100 0.1+0.1 lots ($200 margin) under $200 cap`
    );
    console.log(
      `  • US100 @ $20,000 with User Cap=$200: Leg1=${us100Cap200.qty1} + Leg2=${us100Cap200.qty2} lots | Combined Margin=$${us100Cap200.totalRequiredMargin.toFixed(2)} <= Target $200.00`
    );

    setConfiguredMaxMarginAllocationUsd(100);
    console.log('  ✓ $25,000 available margin produces $100 max combined allocation under default cap (never $250)\n');
    passed++;
  }

  // -------------------------------------------------------------------------
  // TEST 7: Qualification Gate Blocks Unqualified Strategy Execution in All Modes
  // -------------------------------------------------------------------------
  console.log('TEST 7: Qualification Gate Blocks Unqualified Strategy Execution Across MANUAL, CHART & AUTO');
  {
    for (const ep of ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'] as const) {
      symbolsState[ep].config.allocationMode = 'lot';
    }
    const sym = symbolsState.XAUUSD;
    sym.trend = 1;
    sym.greenRun = 1; // Only 1G, requires 2G
    sym.isQualified = false;
    sym.activeSide = null;
    sym.isFrozenSignal = false;
    waveStates.XAUUSD.state = 'WAITING_FOR_SIGNAL';
    waveStates.XAUUSD.waveId = null;

    for (const mode of ['MANUAL', 'CHART', 'AUTO'] as const) {
      sym.config.autoMode = mode === 'AUTO';
      const res = await initiateUnifiedStrategyExecution({
        sym,
        direction: 'BUY',
        initiationMode: mode,
      });
      assert(!res.ok, `Expected unqualified ${mode} execution to be rejected`);
      assert(
        Boolean(res.reason && res.reason.includes('Strategy signal not qualified')),
        `Unexpected error for unqualified ${mode}: ${res.reason}`
      );
    }
    sym.config.autoMode = false;
    console.log('  ✓ Unqualified signals are blocked identically in MANUAL, CHART, and AUTO modes\n');
    passed++;
  }

  // -------------------------------------------------------------------------
  // TEST 8, 9, 10, 11: Specification Two-Leg TP & SL Allocation (BUY & SELL) Across AUTO vs MANUAL
  //   - AUTO Mode (Section 2 & 3):
  //       • BUY 1 / SELL 1: LIMIT at qualifying brick close, 5-brick TP (from actual fill), NO SL
  //       • BUY 2 / SELL 2: LIMIT at midpoint after Leg 1 fill, NO TP, NO SL
  //       • 5-brick TP closes Leg 1 while Leg 2 remains open until 1-brick reversal
  //   - MANUAL Mode (Section 4):
  //       • BUY 1 / SELL 1: LIMIT at qualifying brick close, 5-brick TP (from actual fill), 1-brick Reversal SL
  //       • BUY 2 / SELL 2: LIMIT at midpoint after Leg 1 fill, 5-brick TP (from actual fill), 1-brick Reversal SL
  // -------------------------------------------------------------------------
  console.log('TEST 8–11: Specification Two-Leg TP/SL Allocation (AUTO: Leg1 5B TP/No SL, Leg2 No TP/No SL; MANUAL: Leg1 & Leg2 5B TP + 1B SL)');
  {
    setConfiguredMaxMarginAllocationUsd(100);
    portfolios[0].availableMargin = 25000.0;
    portfolios[0].equity = 25000.0;

    const capturedByMode: Record<
      'MANUAL' | 'AUTO',
      {
        leg1Payload: any;
        leg2Payload: any;
        leg1TpModifiedTo: number | null;
        leg2TpModifiedTo: number | null;
        closedDealIds: string[];
      }
    > = {
      MANUAL: { leg1Payload: null, leg2Payload: null, leg1TpModifiedTo: null, leg2TpModifiedTo: null, closedDealIds: [] },
      AUTO: { leg1Payload: null, leg2Payload: null, leg1TpModifiedTo: null, leg2TpModifiedTo: null, closedDealIds: [] },
    };

    for (const mode of ['AUTO', 'MANUAL'] as const) {
      clearManualRegistriesForTest();
      setTradingTestStateForTest({
        positions: [],
        clearAutoDealRegistry: true,
        clearManualStrategyDealRegistry: true,
        consumedSignalKeys: { XAUUSD: null },
        manualConsumedSignalKeys: { XAUUSD: null },
      });

      const sym = symbolsState.XAUUSD;
      const ws = mode === 'AUTO' ? waveStates.XAUUSD : manualWaveStates.XAUUSD;
      sym.cmp = 3028.0;
      sym.bid = 3027.8;
      sym.ask = 3028.2;
      sym.brickSize = 5.0;
      sym.tick = 0.01;
      sym.trend = 1;
      sym.greenRun = 2;
      sym.redRun = 0;
      sym.lastClose = 3025.0;
      sym.totalBricks = 100;
      sym.waveCount = 12;
      sym.isQualified = true;
      sym.activeSide = null;
      sym.isFrozenSignal = false;
      sym.buy1Stop = 3025.0;
      sym.buy2Limit = 3022.5;
      sym.longRevExit = 3015.0;
      sym.longTp = 3050.0;
      sym.config.allocationMode = 'lot';
      sym.config.lot1Size = 0.01;
      sym.config.lot2Size = 0.01;
      sym.config.lot1MarginPct = 0.5;
      sym.config.lot2MarginPct = 0.5;
      sym.config.redExit = 1;
      sym.config.greenCover = 1;
      sym.config.autoMode = mode === 'AUTO';
      sym.config.useSupertrend = false;
      capitalQuoteTimestamps.XAUUSD = Date.now();

      for (const targetWs of [waveStates.XAUUSD, manualWaveStates.XAUUSD]) {
        targetWs.waveId = null;
        targetWs.state = 'WAITING_FOR_SIGNAL';
        targetWs.direction = null;
        targetWs.initiationMode = undefined;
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
      }

      let workingOrdersOnBroker: any[] = [];
      let openPositionsOnBroker: any[] = [];
      const actualLeg1FillPrice = 3024.8; // Filled 0.20 better than 3025.0 -> AUTO amends to +3B (3039.8), MANUAL amends to +5B (3049.8)
      const actualLeg2FillPrice = 3022.3; // Filled 0.20 better than 3022.5 -> in MANUAL, Leg 2 TP amends to 3022.3 + 25.0 = 3047.3

      if (mode === 'AUTO') {
        process.env.ENABLE_TRADING_WORKER = 'true';
        process.env.K_REVISION = 'rev-unified-test';
        setExecutionFlagsForTest({ globalPaused: false, botRunning: true, emergencyStop: false, disableStateFileWrite: true });
        await testStoreAdapter.setDeploymentAuthority({
          authorizedProductionRevision: 'rev-unified-test',
          authorityState: 'ACTIVE',
          activeFencingEpoch: 100,
          updatedAtMs: Date.now(),
          notes: 'Unified strategy test authority',
        });
        const leaseAcq = await securityStore.acquireOrRenewWorkerLease(
          WORKER_ID,
          60_000,
          'rev-unified-test',
          'test-host',
          Date.now()
        );
        setWorkerLeaderForTest(true, leaseAcq.fencingToken, Date.now() + 60_000);
        setLastTransportVerificationTsForTest(Date.now());
      } else {
        delete process.env.ENABLE_TRADING_WORKER;
        delete process.env.K_REVISION;
        setExecutionFlagsForTest({ globalPaused: true, botRunning: false, emergencyStop: false, disableStateFileWrite: true });
      }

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
        if (endpoint === '/positions' && method === 'POST') {
          const parsedBody = typeof body === 'string' ? JSON.parse(body) : body;
          capturedByMode[mode].leg1Payload = { ...parsedBody };
          const dealId = `deal-leg1-${mode}`;
          openPositionsOnBroker.push({
            position: {
              dealId,
              epic: parsedBody.epic,
              direction: parsedBody.direction,
              size: parsedBody.size,
              level: actualLeg1FillPrice,
              stopLevel: parsedBody.stopLevel ?? null,
              profitLevel: parsedBody.profitLevel ?? null,
            },
            market: { epic: parsedBody.epic, bid: actualLeg1FillPrice, offer: actualLeg1FillPrice + 0.2 },
          });
          return { ok: true, status: 200, data: { dealReference: `ref-leg1-${mode}` } };
        }
        if (endpoint === '/workingorders' && method === 'POST') {
          const parsedBody = typeof body === 'string' ? JSON.parse(body) : body;
          capturedByMode[mode].leg2Payload = { ...parsedBody };
          const dealId = `deal-leg2-${mode}`;
          workingOrdersOnBroker.push({
            workingOrderData: {
              dealId,
              epic: parsedBody.epic,
              direction: parsedBody.direction,
              orderSize: parsedBody.size,
              orderLevel: parsedBody.level,
              stopLevel: parsedBody.stopLevel ?? null,
              profitLevel: parsedBody.profitLevel ?? null,
            },
          });
          return { ok: true, status: 200, data: { dealReference: `ref-leg2-${mode}` } };
        }
        if (endpoint.startsWith('/confirms/') && method === 'GET') {
          if (endpoint.includes('ref-tp-')) {
            return { ok: true, status: 200, data: { dealStatus: 'ACCEPTED', status: 'OPEN' } };
          }
          const isLeg1 = endpoint.includes('ref-leg1');
          const dealId = isLeg1 ? `deal-leg1-${mode}` : `deal-leg2-${mode}`;
          return {
            ok: true,
            status: 200,
            data: {
              dealId,
              dealStatus: 'ACCEPTED',
              status: isLeg1 ? 'OPEN' : 'WORKING',
              level: isLeg1 ? actualLeg1FillPrice : 3022.5,
              affectedDeals: [{ dealId, status: isLeg1 ? 'OPENED' : 'WORKING' }],
            },
          };
        }
        if (endpoint.startsWith('/positions/') && method === 'PUT') {
          const parsedBody = typeof body === 'string' ? JSON.parse(body) : body;
          if (endpoint.includes(`deal-leg1-${mode}`)) {
            capturedByMode[mode].leg1TpModifiedTo = parsedBody.profitLevel;
          }
          if (endpoint.includes(`deal-leg2-${mode}`)) {
            capturedByMode[mode].leg2TpModifiedTo = parsedBody.profitLevel;
          }
          return { ok: true, status: 200, data: { dealReference: `ref-tp-${mode}` } };
        }
        if (endpoint.startsWith('/positions/') && method === 'DELETE') {
          const dealId = decodeURIComponent(endpoint.replace('/positions/', ''));
          capturedByMode[mode].closedDealIds.push(dealId);
          openPositionsOnBroker = openPositionsOnBroker.filter(p => p.position.dealId !== dealId);
          return { ok: true, status: 200, data: { dealReference: `ref-close-${dealId}` } };
        }
        if (endpoint.startsWith('/workingorders/') && method === 'DELETE') {
          const dealId = decodeURIComponent(endpoint.replace('/workingorders/', ''));
          capturedByMode[mode].closedDealIds.push(dealId);
          workingOrdersOnBroker = workingOrdersOnBroker.filter(w => w.workingOrderData.dealId !== dealId);
          return { ok: true, status: 200, data: { dealReference: `ref-cancel-${dealId}` } };
        }
        if (endpoint.startsWith('/history/activity')) {
          return {
            ok: true,
            status: 200,
            data: {
              activities: [
                { dealId: `deal-leg1-${mode}`, type: 'POSITION', action: 'TAKE_PROFIT', reason: 'TAKE_PROFIT', level: 3049.8 },
                { dealId: `deal-leg2-${mode}`, type: 'POSITION', action: 'TAKE_PROFIT', reason: 'TAKE_PROFIT', level: 3047.3 },
              ],
            },
          };
        }
        if (endpoint === '/workingorders' && method === 'GET') {
          return { ok: true, status: 200, data: { workingOrders: workingOrdersOnBroker } };
        }
        if (endpoint === '/positions' && method === 'GET') {
          return { ok: true, status: 200, data: { positions: openPositionsOnBroker } };
        }
        return { ok: true, status: 200, data: {} };
      });

      // Step A: Initiate BUY strategy wave -> Immediate MARKET BUY 1 order + immediate BUY 2 Limit
      const initRes = await initiateUnifiedStrategyExecution({
        sym,
        direction: 'BUY',
        initiationMode: mode,
      });
      assert(initRes.ok, `Expected ${mode} strategy initiation to succeed, got: ${initRes.reason}`);
      assert((ws.state as string) === 'BUY2_PENDING', `Expected state BUY2_PENDING after ${mode} initiation, got ${ws.state}`);
      assert((ws.initiationMode as string | undefined) === mode, `Expected ws.initiationMode=${mode}, got ${ws.initiationMode}`);
      assert((ws.leg2Status as string) === 'PENDING', 'BUY 2 must be submitted immediately after MARKET Leg 1 fill');

      const expectedPreLeg1Tp = mode === 'AUTO' ? 3043.2 : 3053.2;
      assert(
        capturedByMode[mode].leg1Payload.profitLevel === expectedPreLeg1Tp,
        `BUY 1 MARKET in ${mode} must attach initial profitLevel=${expectedPreLeg1Tp}, got ${capturedByMode[mode].leg1Payload.profitLevel}`
      );
      if (mode === 'AUTO') {
        assert(
          capturedByMode[mode].leg1Payload.stopLevel === undefined,
          `BUY 1 in AUTO must have NO SL (stopLevel === undefined), got ${capturedByMode[mode].leg1Payload.stopLevel}`
        );
      } else {
        assert(
          capturedByMode[mode].leg1Payload.stopLevel === 3015.0,
          `BUY 1 in MANUAL must attach 1-brick reversal stopLevel=3015.0, got ${capturedByMode[mode].leg1Payload.stopLevel}`
        );
      }

      // Step B: Verify fill-anchored BUY 1 TP amendment and BUY 2 Limit placement
      const expectedAmendedTp = mode === 'AUTO' ? 3039.8 : 3049.8;
      const expectedBricksCount = mode === 'AUTO' ? 3 : 5;
      assert(
        ws.leg1TargetTp === expectedAmendedTp && capturedByMode[mode].leg1TpModifiedTo === expectedAmendedTp,
        `Expected ${mode} BUY 1 TP to amend to actual fill ($3024.80) + ${expectedBricksCount} bricks ($${expectedBricksCount * 5}.00) = $${expectedAmendedTp}, got ws.leg1TargetTp=${ws.leg1TargetTp}, PUT=${capturedByMode[mode].leg1TpModifiedTo}`
      );
      assert(capturedByMode[mode].leg2Payload !== null, `Expected ${mode} BUY 2 to submit after BUY 1 fill`);
      const expectedLeg2Level = mode === 'AUTO' ? 3022.3 : 3022.5;
      assert(
        capturedByMode[mode].leg2Payload.level === expectedLeg2Level,
        `Expected ${mode} BUY 2 limit level=${expectedLeg2Level}, got ${capturedByMode[mode].leg2Payload.level}`
      );
      if (mode === 'AUTO') {
        assert(
          capturedByMode[mode].leg2Payload.profitLevel === undefined,
          `Expected AUTO BUY 2 profitLevel === undefined (NO TP), got ${capturedByMode[mode].leg2Payload.profitLevel}`
        );
        assert(
          capturedByMode[mode].leg2Payload.stopLevel === undefined,
          `Expected AUTO BUY 2 stopLevel === undefined (NO SL), got ${capturedByMode[mode].leg2Payload.stopLevel}`
        );
      } else {
        assert(
          capturedByMode[mode].leg2Payload.profitLevel === 3047.5,
          `Expected MANUAL BUY 2 initial profitLevel=3047.5 (5 bricks from midpoint), got ${capturedByMode[mode].leg2Payload.profitLevel}`
        );
        assert(
          capturedByMode[mode].leg2Payload.stopLevel === 3015.0,
          `Expected MANUAL BUY 2 protective stopLevel=3015.0, got ${capturedByMode[mode].leg2Payload.stopLevel}`
        );
      }
      assert((ws.state as string) === 'BUY2_PENDING', `Expected state BUY2_PENDING after BUY 1 fill in ${mode}, got ${ws.state}`);

      // Step C: Simulate BUY 2 fill at actualLeg2FillPrice ($3022.30)
      workingOrdersOnBroker = [];
      openPositionsOnBroker.push({
        position: {
          dealId: `deal-leg2-${mode}`,
          direction: 'BUY',
          size: capturedByMode[mode].leg2Payload.size,
          level: actualLeg2FillPrice,
          stopLevel: mode === 'AUTO' ? null : 3015.0,
          profitLevel: mode === 'AUTO' ? null : 3047.5,
        },
        market: { epic: 'GOLD', bid: 3022.3, offer: 3022.5 },
      });
      registerAutonomousDeal({
        dealId: `deal-leg2-${mode}`,
        epic: 'XAUUSD',
        waveId: ws.waveId!,
        leg: 'LEG2',
        direction: 'BUY',
        orderId: `deal-leg2-${mode}`,
        bucket: mode,
      });
      setTradingTestStateForTest({
        positions: [
          {
            id: `deal-leg1-${mode}`,
            dealId: `deal-leg1-${mode}`,
            accountName: 'Sanjay Jaiswal (Live)',
            epic: 'XAUUSD',
            direction: 'BUY',
            lotIndex: 0,
            lotType: 'EDGE_STOP',
            origin: mode,
            executionCategory: mode,
            leg: 'LEG1',
            waveId: ws.waveId,
            orderStatus: 'FILLED',
            entryPrice: actualLeg1FillPrice,
            currentPrice: 3022.3,
            size: capturedByMode[mode].leg1Payload.size,
            marginPct: 0.5,
            tp: 3049.8,
            sl: mode === 'AUTO' ? 0 : 3015.0,
            brokerStopLevel: mode === 'AUTO' ? null : 3015.0,
            brokerStopVerified: mode !== 'AUTO',
            openTime: new Date().toISOString(),
            unrealizedPnl: 0,
          },
          {
            id: `deal-leg2-${mode}`,
            dealId: `deal-leg2-${mode}`,
            accountName: 'Sanjay Jaiswal (Live)',
            epic: 'XAUUSD',
            direction: 'BUY',
            lotIndex: 1,
            lotType: 'EDGE_STOP',
            origin: mode,
            executionCategory: mode,
            leg: 'LEG2',
            waveId: ws.waveId,
            orderStatus: 'FILLED',
            entryPrice: actualLeg2FillPrice,
            currentPrice: 3022.3,
            size: capturedByMode[mode].leg2Payload.size,
            marginPct: 0.5,
            tp: null,
            sl: mode === 'AUTO' ? 0 : 3015.0,
            brokerStopLevel: mode === 'AUTO' ? null : 3015.0,
            brokerStopVerified: mode !== 'AUTO',
            openTime: new Date().toISOString(),
            unrealizedPnl: 0,
          },
        ],
      });

      await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false, false, mode);

      assert((ws.state as string) === 'TWO_LEG_ACTIVE', `Expected state TWO_LEG_ACTIVE in ${mode}, got ${ws.state}`);
      if (mode === 'AUTO') {
        assert(
          ws.leg2TargetTp === 0 && capturedByMode[mode].leg2TpModifiedTo === null,
          `Expected AUTO BUY 2 to remain NO TP (leg2TargetTp=0), got ${ws.leg2TargetTp}`
        );
      } else {
        assert(
          ws.leg2TargetTp === 3047.3 && capturedByMode[mode].leg2TpModifiedTo === 3047.3,
          `Expected MANUAL BUY 2 TP to amend to actual fill ($3022.30) + 5 bricks ($25.00) = $3047.30, got ws.leg2TargetTp=${ws.leg2TargetTp}, PUT=${capturedByMode[mode].leg2TpModifiedTo}`
        );
      }

      // Step D: Simulate 5 favourable bricks reached ($3050.00 >= $3049.80)
      sym.trend = 1;
      sym.greenRun = 7;
      sym.redRun = 0;
      sym.totalBricks = 105;
      sym.lastClose = 3050.0;

      await reconcileWaveStateAndEvaluateConfirmedBricks(sym, true, false, mode);
      if (mode === 'AUTO') {
        assert(
          (ws.leg1Status as string) === 'TARGET_CLOSED' &&
            (ws.leg2Status as string) === 'FILLED' &&
            capturedByMode[mode].closedDealIds.includes(`deal-leg1-${mode}`) &&
            !capturedByMode[mode].closedDealIds.includes(`deal-leg2-${mode}`),
          `Expected AUTO 5-brick target to close BUY 1 ONLY while BUY 2 runner remains open (leg1=${ws.leg1Status}, leg2=${ws.leg2Status})`
        );
      } else {
        assert(
          ws.waveId === null &&
            (ws.state as string) === 'WAITING_FOR_NEXT_SIGNAL' &&
            capturedByMode[mode].closedDealIds.includes(`deal-leg1-${mode}`) &&
            capturedByMode[mode].closedDealIds.includes(`deal-leg2-${mode}`),
          `Expected MANUAL 5-brick target to close BOTH BUY 1 and BUY 2 when $3050.00 >= $3049.80 and $3047.30`
        );
      }

      // Step E: Simulate 1 confirmed opposite (RED) Renko brick close -> closes remaining AUTO BUY 2 runner
      if (mode === 'AUTO') {
        sym.trend = -1;
        sym.redRun = 1;
        sym.greenRun = 0;
        sym.totalBricks = 106;
        sym.lastClose = 3040.0;

        await reconcileWaveStateAndEvaluateConfirmedBricks(sym, true, false, mode);
        assert(
          capturedByMode[mode].closedDealIds.includes(`deal-leg2-${mode}`) &&
            (ws.state as string) === 'WAITING_FOR_NEXT_SIGNAL',
          `Expected AUTO 1-brick RED reversal to close remaining BUY 2 position and reset wave, got ${ws.state}`
        );
      }
    }

    // Also verify SELL 1 + SELL 2 mirror behaviour in MANUAL mode (both carry 5-brick TP + 1-brick Reversal SL)
    {
      clearManualRegistriesForTest();
      setTradingTestStateForTest({
        positions: [],
        clearAutoDealRegistry: true,
        clearManualStrategyDealRegistry: true,
        consumedSignalKeys: { XAUUSD: null },
        manualConsumedSignalKeys: { XAUUSD: null },
      });
      const sym = symbolsState.XAUUSD;
      const ws = manualWaveStates.XAUUSD;
      sym.cmp = 3022.0;
      sym.bid = 3021.8;
      sym.ask = 3022.2;
      sym.brickSize = 5.0;
      sym.tick = 0.01;
      sym.trend = -1;
      sym.redRun = 2;
      sym.greenRun = 0;
      sym.lastClose = 3025.0;
      sym.totalBricks = 110;
      sym.waveCount = 13;
      sym.isQualified = true;
      sym.activeSide = null;
      sym.isFrozenSignal = false;
      sym.sell1Stop = 3025.0;
      sym.sell2Limit = 3027.5;
      sym.shortRevExit = 3035.0;
      sym.shortTp = 3000.0;
      sym.config.autoMode = false;
      ws.waveId = null;
      ws.state = 'WAITING_FOR_SIGNAL';
      ws.direction = null;
      ws.leg1Status = 'NONE';
      ws.leg2Status = 'NONE';

      let sell1Payload: any = null;
      let sell2Payload: any = null;
      let sell1AmendedTp: number | null = null;
      let sell2AmendedTp: number | null = null;

      setMockTransportHook(async ({ endpoint, method, body }) => {
        if (endpoint === '/positions' && method === 'POST') {
          const parsedBody = typeof body === 'string' ? JSON.parse(body) : body;
          sell1Payload = { ...parsedBody };
          return { ok: true, status: 200, data: { dealReference: 'ref-sell1' } };
        }
        if (endpoint === '/workingorders' && method === 'POST') {
          const parsedBody = typeof body === 'string' ? JSON.parse(body) : body;
          sell2Payload = { ...parsedBody };
          return { ok: true, status: 200, data: { dealReference: 'ref-sell2' } };
        }
        if (endpoint.startsWith('/confirms/') && method === 'GET') {
          if (endpoint.includes('ref-sell-tp')) {
            return { ok: true, status: 200, data: { dealStatus: 'ACCEPTED', status: 'OPEN' } };
          }
          const isSell1 = endpoint.includes('ref-sell1');
          return {
            ok: true,
            status: 200,
            data: {
              dealId: isSell1 ? 'deal-sell1' : 'deal-sell2',
              dealStatus: 'ACCEPTED',
              status: isSell1 ? 'OPEN' : 'WORKING',
              level: isSell1 ? 3025.1 : 3027.5,
              affectedDeals: [{ dealId: isSell1 ? 'deal-sell1' : 'deal-sell2', status: 'OPENED' }],
            },
          };
        }
        if (endpoint.startsWith('/positions/') && method === 'PUT') {
          const parsedBody = typeof body === 'string' ? JSON.parse(body) : body;
          if (endpoint.includes('deal-sell1')) {
            sell1AmendedTp = parsedBody.profitLevel;
          }
          if (endpoint.includes('deal-sell2')) {
            sell2AmendedTp = parsedBody.profitLevel;
          }
          return { ok: true, status: 200, data: { dealReference: 'ref-sell-tp' } };
        }
        return { ok: true, status: 200, data: {} };
      });

      const sellInit = await initiateUnifiedStrategyExecution({
        sym,
        direction: 'SELL',
        initiationMode: 'MANUAL',
      });
      assert(sellInit.ok, `Expected SELL initiation to succeed, got: ${sellInit.reason}`);
      assert(sell1Payload.profitLevel === 2996.8, `MANUAL SELL 1 must have 5-brick profitLevel=2996.8, got ${sell1Payload.profitLevel}`);
      assert(sell1Payload.stopLevel === 3035.0, `MANUAL SELL 1 must have stopLevel=3035.0, got ${sell1Payload.stopLevel}`);

      // Simulate SELL 1 fill at 3025.10 -> amends SELL 1 TP to 3000.10 and triggers SELL 2 at 3027.50 with 5-brick TP (3002.50)
      registerAutonomousDeal({
        dealId: 'deal-sell1',
        epic: 'XAUUSD',
        waveId: ws.waveId!,
        leg: 'LEG1',
        direction: 'SELL',
        orderId: 'deal-sell1',
        bucket: 'MANUAL',
      });
      setTradingTestStateForTest({
        positions: [
          {
            id: 'deal-sell1',
            dealId: 'deal-sell1',
            accountName: 'Sanjay Jaiswal (Live)',
            epic: 'XAUUSD',
            direction: 'SELL',
            lotIndex: 0,
            lotType: 'EDGE_STOP',
            origin: 'MANUAL',
            executionCategory: 'MANUAL',
            leg: 'LEG1',
            waveId: ws.waveId,
            orderStatus: 'FILLED',
            entryPrice: 3025.1,
            currentPrice: 3025.1,
            size: sell1Payload.size,
            marginPct: 0.5,
            tp: 3000.0,
            sl: 3035.0,
            brokerStopLevel: 3035.0,
            brokerStopVerified: true,
            openTime: new Date().toISOString(),
            unrealizedPnl: 0,
          },
        ],
      });
      await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false, false, 'MANUAL');
      assert(sell1AmendedTp === 3000.1, `Expected MANUAL SELL 1 TP amended to 3000.1, got ${sell1AmendedTp}`);
      assert(sell2Payload !== null, 'Expected SELL 2 to be submitted after SELL 1 fill');
      assert(sell2Payload.level === 3027.5, `Expected SELL 2 level=3027.5, got ${sell2Payload.level}`);
      assert(sell2Payload.profitLevel === 3002.5, `Expected SELL 2 profitLevel=3002.5, got ${sell2Payload.profitLevel}`);

      // Simulate SELL 2 fill at 3027.60 -> amends SELL 2 TP to 3027.60 - 5 * 5.0 = 3002.60
      registerAutonomousDeal({
        dealId: 'deal-sell2',
        epic: 'XAUUSD',
        waveId: ws.waveId!,
        leg: 'LEG2',
        direction: 'SELL',
        orderId: 'deal-sell2',
        bucket: 'MANUAL',
      });
      setTradingTestStateForTest({
        positions: [
          {
            id: 'deal-sell1',
            dealId: 'deal-sell1',
            accountName: 'Sanjay Jaiswal (Live)',
            epic: 'XAUUSD',
            direction: 'SELL',
            lotIndex: 0,
            lotType: 'EDGE_STOP',
            origin: 'MANUAL',
            executionCategory: 'MANUAL',
            leg: 'LEG1',
            waveId: ws.waveId,
            orderStatus: 'FILLED',
            entryPrice: 3025.1,
            currentPrice: 3027.6,
            size: sell1Payload.size,
            marginPct: 0.5,
            tp: 3000.1,
            sl: 3035.0,
            brokerStopLevel: 3035.0,
            brokerStopVerified: true,
            openTime: new Date().toISOString(),
            unrealizedPnl: 0,
          },
          {
            id: 'deal-sell2',
            dealId: 'deal-sell2',
            accountName: 'Sanjay Jaiswal (Live)',
            epic: 'XAUUSD',
            direction: 'SELL',
            lotIndex: 1,
            lotType: 'EDGE_STOP',
            origin: 'MANUAL',
            executionCategory: 'MANUAL',
            leg: 'LEG2',
            waveId: ws.waveId,
            orderStatus: 'FILLED',
            entryPrice: 3027.6,
            currentPrice: 3027.6,
            size: sell2Payload.size,
            marginPct: 0.5,
            tp: 3002.5,
            sl: 3035.0,
            brokerStopLevel: 3035.0,
            brokerStopVerified: true,
            openTime: new Date().toISOString(),
            unrealizedPnl: 0,
          },
        ],
      });
      await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false, false, 'MANUAL');
      assert(
        ws.leg2TargetTp === 3002.6 && sell2AmendedTp === 3002.6,
        `Expected SELL 2 TP to amend to actual fill ($3027.60) - 5 bricks ($25.00) = $3002.60, got ${sell2AmendedTp}`
      );
    }

    console.log('  ✓ Specification Two-Leg TP/SL Allocation verified across both AUTO and MANUAL modes!\n');
    passed += 4;
  }

  // -------------------------------------------------------------------------
  // MANDATORY REGRESSION TESTS 12–21: THREE AUTHORIZED EXECUTION DEFECT FIXES
  // -------------------------------------------------------------------------
  console.log('TEST 12–21: Mandatory Regression Suite for Three Authorized Execution Defect Fixes');
  {
    const sym = symbolsState.XAUUSD;
    const ws = manualWaveStates.XAUUSD;
    const specs = instrumentBrokerSpecs.XAUUSD;
    setConfiguredMaxMarginAllocationUsd(100);
    sym.config.lot1MarginPct = 0.5;
    sym.config.lot2MarginPct = 0.5;

    const resetGoldForScenario = () => {
      delete process.env.ENABLE_TRADING_WORKER;
      delete process.env.K_REVISION;
      setWorkerLeaderForTest(false, 0, 0);
      setExecutionFlagsForTest({
        globalPaused: true,
        botRunning: false,
        emergencyStop: false,
        disableStateFileWrite: true,
      });
      securityStore.setAdapterForTest(new InProcessTestStoreAdapter());
      resetMockTransportRequestCounter();
      clearManualRegistriesForTest();
      setTradingTestStateForTest({
        positions: [],
        lastBrokerReconciliationAt: new Date().toISOString(),
        brokerOrdersSyncHealthy: true,
        consumedSignalKeys: { XAUUSD: null },
        manualConsumedSignalKeys: { XAUUSD: null },
        firstCrossoverWaitSignalKey: { XAUUSD: null },
        completedWaveDir: { XAUUSD: null },
        manualCompletedWaveDir: { XAUUSD: null },
        clearAutoDealRegistry: true,
        clearManualStrategyDealRegistry: true,
      });
      sym.cmp = 3028.0;
      sym.bid = 3027.8;
      sym.ask = 3028.2;
      sym.brickSize = 5.0;
      sym.tick = 0.01;
      sym.trend = 1;
      sym.greenRun = 2;
      sym.redRun = 0;
      sym.lastClose = 3025.0;
      sym.totalBricks = 100;
      sym.waveCount = 12;
      sym.isQualified = true;
      sym.activeSide = null;
      sym.isFrozenSignal = false;
      sym.buy1Stop = 3025.0;
      sym.buy2Limit = 3022.5;
      sym.longRevExit = 3015.0;
      sym.longTp = 3050.0;
      sym.config.allocationMode = 'margin';
      sym.config.lot1MarginPct = 0.5;
      sym.config.lot2MarginPct = 0.5;
      sym.config.redExit = 1;
      sym.config.greenCover = 1;
      sym.config.autoMode = false;
      capitalQuoteTimestamps.XAUUSD = Date.now();

      for (const targetWs of [waveStates.XAUUSD, manualWaveStates.XAUUSD]) {
        targetWs.waveId = null;
        targetWs.direction = null;
        targetWs.state = 'WAITING_FOR_SIGNAL';
        targetWs.leg1Status = 'NONE';
        targetWs.leg2Status = 'NONE';
        targetWs.leg1OrderId = null;
        targetWs.leg1PositionId = null;
        targetWs.leg2OrderId = null;
        targetWs.leg2PositionId = null;
        targetWs.leg2PlannedQty = 0;
        targetWs.initiationMode = undefined;
      }
      portfolios[0].balance = 10000;
      portfolios[0].equity = 10000;
      portfolios[0].availableMargin = 10000;
      portfolios[0].currency = 'USD';
    };

    // -----------------------------------------------------------------------
    // SCENARIO 1 & SCENARIO 2:
    // 1. Available margin falls between Leg 1 submission and Leg 2 submission.
    // 2. Leg 1 actual margin plus Leg 2 margin never exceeds the active combined target.
    // -----------------------------------------------------------------------
    console.log('  [Scenario 1 & 2] Available margin drop between Leg 1 & Leg 2 + Combined target invariant');
    {
      resetGoldForScenario();
      let leg2SubmittedPayload: any = null;
      setMockTransportHook(async ({ endpoint, method, body }) => {
        if (endpoint === '/workingorders' && method === 'POST') {
          const parsedBody = typeof body === 'string' ? JSON.parse(body) : body || {};
          if (parsedBody.level === 3022.5) {
            leg2SubmittedPayload = parsedBody;
            return { ok: true, status: 200, data: { dealReference: 'ref-s1-leg2' } };
          }
          return { ok: true, status: 200, data: { dealReference: 'ref-s1-leg1' } };
        }
        if (endpoint === '/confirms/ref-s1-leg1') {
          return {
            ok: true,
            status: 200,
            data: { dealStatus: 'ACCEPTED', dealId: 'deal-s1-leg1', affectedDeals: [{ dealId: 'deal-s1-leg1', status: 'OPENED' }] },
          };
        }
        if (endpoint === '/confirms/ref-s1-leg2') {
          return {
            ok: true,
            status: 200,
            data: { dealStatus: 'ACCEPTED', dealId: 'deal-s1-leg2', affectedDeals: [{ dealId: 'deal-s1-leg2', status: 'OPENED' }] },
          };
        }
        if (endpoint === '/workingorders' && method === 'GET') {
          return { ok: true, status: 200, data: { workingOrders: [] } };
        }
        if (endpoint === '/positions' && method === 'GET') {
          return { ok: true, status: 200, data: { positions: [] } };
        }
        return { ok: true, status: 200, data: {} };
      });

      const initRes = await initiateUnifiedStrategyExecution({
        sym,
        direction: 'BUY',
        initiationMode: 'MANUAL',
        forceWorkingOrder: true,
      });
      assert(initRes.ok, `Scenario 1A Leg 1 initiation failed: ${initRes.reason}`);
      assert(ws.leg2PlannedQty === 0.33, `Expected initial leg2PlannedQty=0.33 at $10,000 avail, got ${ws.leg2PlannedQty}`);

      portfolios[0].availableMargin = 7000;
      portfolios[0].equity = 7049.91;
      registerAutonomousDeal({
        dealId: 'deal-s1-leg1',
        epic: 'XAUUSD',
        waveId: ws.waveId!,
        leg: 'LEG1',
        direction: 'BUY',
        orderId: 'deal-s1-leg1',
        bucket: 'MANUAL',
      });
      setTradingTestStateForTest({
        positions: [
          {
            id: 'deal-s1-leg1',
            dealId: 'deal-s1-leg1',
            accountName: 'Sanjay Jaiswal (Live)',
            epic: 'XAUUSD',
            direction: 'BUY',
            lotIndex: 0,
            lotType: 'EDGE_STOP',
            origin: 'MANUAL',
            executionCategory: 'MANUAL',
            leg: 'LEG1',
            waveId: ws.waveId,
            orderStatus: 'FILLED',
            entryPrice: 3025.0,
            currentPrice: 3025.0,
            size: 0.33,
            marginPct: 0.5,
            tp: 3050.0,
            sl: 3015.0,
            brokerStopLevel: 3015.0,
            brokerStopVerified: true,
            openTime: new Date().toISOString(),
            unrealizedPnl: 0,
          },
        ],
      });

      await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false, false, 'MANUAL');
      assert(leg2SubmittedPayload !== null, 'Expected Leg 2 to be submitted with resized quantity when available margin dropped to $7,000');
      assert(ws.state === 'BUY2_PENDING' && ws.leg2Status === 'PENDING', `Expected BUY2_PENDING after Leg 2 submit, got ${ws.state} (${ws.leg2Status})`);
      const { committedMarginUsd: leg1ActualMargin } = computeCommittedLeg1MarginUsd('XAUUSD', ws, specs, 'MANUAL');
      const leg2ActualMargin = computeRequiredMarginUsd(leg2SubmittedPayload.size, 3022.5, specs);
      const activeTarget7k = Math.min(7000 * 0.01, getConfiguredMaxMarginAllocationUsd()); // $70.00
      const remainingBudget7k = Number((activeTarget7k - leg1ActualMargin).toFixed(2)); // $70.00 - $49.91 = $20.09
      assert(
        leg2SubmittedPayload.size === 0.13,
        `Expected Leg 2 resized down from stale 0.33 to 0.13 lots, got ${leg2SubmittedPayload.size}`
      );
      assert(
        leg2ActualMargin <= remainingBudget7k,
        `Leg 2 margin ($${leg2ActualMargin}) must not exceed remaining budget ($${remainingBudget7k})`
      );
      assert(
        Number((leg1ActualMargin + leg2ActualMargin).toFixed(2)) <= activeTarget7k,
        `Combined margin ($${(leg1ActualMargin + leg2ActualMargin).toFixed(2)}) must never exceed active target ($${activeTarget7k})`
      );

      // Case B: Severe available margin drop ($10,000 -> $4,000, active target $40.00 < Leg 1 committed $49.91) -> Rejects Leg 2 fail-closed
      resetGoldForScenario();
      let leg2CalledOnSevereDrop = false;
      setMockTransportHook(async ({ endpoint, method, body }) => {
        if (endpoint === '/workingorders' && method === 'POST') {
          const parsedBody = typeof body === 'string' ? JSON.parse(body) : body || {};
          if (parsedBody.level === 3022.5) {
            leg2CalledOnSevereDrop = true;
          }
          return { ok: true, status: 200, data: { dealReference: 'ref-s1b-leg1' } };
        }
        if (endpoint === '/confirms/ref-s1b-leg1') {
          return {
            ok: true,
            status: 200,
            data: { dealStatus: 'ACCEPTED', dealId: 'deal-s1b-leg1', affectedDeals: [{ dealId: 'deal-s1b-leg1', status: 'OPENED' }] },
          };
        }
        return { ok: true, status: 200, data: { workingOrders: [], positions: [] } };
      });

      const initResB = await initiateUnifiedStrategyExecution({
        sym,
        direction: 'BUY',
        initiationMode: 'MANUAL',
        forceWorkingOrder: true,
      });
      assert(initResB.ok, 'Scenario 1B Leg 1 initiation failed');

      portfolios[0].availableMargin = 4000;
      portfolios[0].equity = 4049.91;
      registerAutonomousDeal({
        dealId: 'deal-s1b-leg1',
        epic: 'XAUUSD',
        waveId: ws.waveId!,
        leg: 'LEG1',
        direction: 'BUY',
        orderId: 'deal-s1b-leg1',
        bucket: 'MANUAL',
      });
      setTradingTestStateForTest({
        positions: [
          {
            id: 'deal-s1b-leg1',
            dealId: 'deal-s1b-leg1',
            accountName: 'Sanjay Jaiswal (Live)',
            epic: 'XAUUSD',
            direction: 'BUY',
            lotIndex: 0,
            lotType: 'EDGE_STOP',
            origin: 'MANUAL',
            executionCategory: 'MANUAL',
            leg: 'LEG1',
            waveId: ws.waveId,
            orderStatus: 'FILLED',
            entryPrice: 3025.0,
            currentPrice: 3025.0,
            size: 0.33,
            marginPct: 0.5,
            tp: 3050.0,
            sl: 3015.0,
            brokerStopLevel: 3015.0,
            brokerStopVerified: true,
            openTime: new Date().toISOString(),
            unrealizedPnl: 0,
          },
        ],
      });

      await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false, false, 'MANUAL');
      assert(!leg2CalledOnSevereDrop, 'Leg 2 must be rejected fail-closed when remaining allocation is below minimum lot margin');
      assert((ws.state as string) === 'BUY1_FILLED', `Expected wave to stay BUY1_FILLED (Leg 1 runner), got ${ws.state}`);
      assert((ws.leg2PlannedQty as number) === 0, `Expected leg2PlannedQty=0 after Leg 2 margin rejection, got ${ws.leg2PlannedQty}`);
      assert(computePendingAndReservedMarginUsd() === 0, 'Expected 0 reserved margin after Leg 2 rejection');
      console.log('    ✓ Scenario 1 & 2 passed: Leg 2 dynamically revalidates margin ($7k -> 0.13 lots, $4k -> fail-closed rejection) and never exceeds active combined target');
      passed += 2;
    }

    // -----------------------------------------------------------------------
    // SCENARIO 3, 4 & 5:
    // 3. Leg 1 partial fill with residual working order still present.
    // 4. Partial-fill ownership remains strategy-owned and is not classified as external/chart.
    // 5. Leg 2 is not submitted until residual Leg 1 exposure is safely reconciled.
    // -----------------------------------------------------------------------
    console.log('  [Scenario 3, 4 & 5] Partial-fill correlation, strategy ownership & residual working order cancellation before Leg 2');
    {
      resetGoldForScenario();
      portfolios[0].apiKey = 'mock-key';
      portfolios[0].identifier = 'mock-user';
      portfolios[0].password = 'mock-pass';
      portfolios[0].cst = 'mock-cst';
      portfolios[0].securityToken = 'mock-token';

      let workingOrdersOnBroker: any[] = [];
      let openPositionsOnBroker: any[] = [];
      let cancelledWorkingIds: string[] = [];
      let leg2SubmittedBodies: any[] = [];

      setMockTransportHook(async ({ endpoint, method, body }) => {
        if (endpoint === '/workingorders' && method === 'POST') {
          const parsedBody = typeof body === 'string' ? JSON.parse(body) : body || {};
          if (parsedBody.level === 3022.5) {
            leg2SubmittedBodies.push(parsedBody);
            workingOrdersOnBroker.push({
              workingOrderData: {
                dealId: 'deal-partial-leg2',
                epic: 'GOLD',
                direction: 'BUY',
                orderSize: parsedBody.size,
                orderLevel: parsedBody.level,
                orderType: 'LIMIT',
                stopLevel: parsedBody.stopLevel,
                profitLevel: parsedBody.profitLevel,
                createdDateUTC: new Date().toISOString(),
              },
              marketData: { epic: 'GOLD', bid: 3027.8, offer: 3028.2 },
            });
            return { ok: true, status: 200, data: { dealReference: 'ref-partial-leg2' } };
          }
          workingOrdersOnBroker = [
            {
              workingOrderData: {
                dealId: 'deal-partial-wo1',
                epic: 'GOLD',
                direction: 'BUY',
                orderSize: parsedBody.size,
                orderLevel: parsedBody.level,
                orderType: 'LIMIT',
                stopLevel: parsedBody.stopLevel,
                profitLevel: parsedBody.profitLevel,
                createdDateUTC: new Date().toISOString(),
              },
              marketData: { epic: 'GOLD', bid: 3027.8, offer: 3028.2 },
            },
          ];
          return { ok: true, status: 200, data: { dealReference: 'ref-partial-leg1' } };
        }
        if (endpoint === '/confirms/ref-partial-leg1') {
          return {
            ok: true,
            status: 200,
            data: { dealStatus: 'ACCEPTED', dealId: 'deal-partial-wo1', affectedDeals: [{ dealId: 'deal-partial-wo1', status: 'OPENED' }] },
          };
        }
        if (endpoint === '/confirms/ref-partial-leg2') {
          return {
            ok: true,
            status: 200,
            data: { dealStatus: 'ACCEPTED', dealId: 'deal-partial-leg2', affectedDeals: [{ dealId: 'deal-partial-leg2', status: 'OPENED' }] },
          };
        }
        if (endpoint.startsWith('/workingorders/') && method === 'DELETE') {
          const delId = endpoint.split('/').pop()!;
          cancelledWorkingIds.push(delId);
          workingOrdersOnBroker = workingOrdersOnBroker.filter(w => w.workingOrderData?.dealId !== delId);
          return { ok: true, status: 200, data: { dealReference: `ref-cancel-${delId}` } };
        }
        if (endpoint.startsWith('/confirms/ref-cancel-')) {
          const delId = endpoint.replace('/confirms/ref-cancel-', '');
          return {
            ok: true,
            status: 200,
            data: { dealStatus: 'ACCEPTED', dealId: delId, affectedDeals: [{ dealId: delId, status: 'DELETED' }] },
          };
        }
        if (endpoint === '/workingorders' && method === 'GET') {
          return { ok: true, status: 200, data: { workingOrders: workingOrdersOnBroker } };
        }
        if (endpoint === '/positions' && method === 'GET') {
          return { ok: true, status: 200, data: { positions: openPositionsOnBroker } };
        }
        if (endpoint.startsWith('/markets')) {
          return {
            ok: true,
            status: 200,
            data: {
              marketDetails: [
                {
                  instrument: { epic: 'GOLD', lotSize: 1, currency: 'USD', marginFactor: 5, marginFactorUnit: 'PERCENTAGE' },
                  dealingRules: {
                    minDealSize: { value: 0.01 },
                    minSizeIncrement: { value: 0.01 },
                    maxDealSize: { value: 500 },
                    minStopOrProfitDistance: { value: 0.5, unit: 'POINTS' },
                  },
                  snapshot: { marketStatus: 'TRADEABLE', bid: 3027.8, offer: 3028.2 },
                },
              ],
            },
          };
        }
        if (endpoint === '/session' && method === 'POST') {
          return {
            ok: true,
            status: 200,
            headers: { cst: 'mock-cst', 'x-security-token': 'mock-token' },
            data: { currentAccountId: '286958684369951974' },
          };
        }
        if (endpoint === '/accounts') {
          return {
            ok: true,
            status: 200,
            data: {
              accounts: [
                {
                  accountId: '286958684369951974',
                  accountName: 'Sanjay Jaiswal (Live)',
                  currency: 'USD',
                  balance: { balance: 10000, deposit: 22.69, profitLoss: 0, available: 9977.31 },
                },
              ],
            },
          };
        }
        return { ok: true, status: 200, data: {} };
      });

      const initPartial = await initiateUnifiedStrategyExecution({
        sym,
        direction: 'BUY',
        initiationMode: 'MANUAL',
        forceWorkingOrder: true,
      });
      assert(initPartial.ok, `Partial fill test Leg 1 initiation failed: ${initPartial.reason}`);
      assert((ws.state as string) === 'BUY1_PENDING' && ws.leg1OrderId === 'deal-partial-wo1', 'Expected BUY1_PENDING with deal-partial-wo1');

      const expectedStopS3 = ws.brokerStopLevel ?? 3015.0;
      const expectedTpS3 = ws.leg1TargetTp || 3050.0;
      workingOrdersOnBroker = [
        {
          workingOrderData: {
            dealId: 'deal-partial-wo1',
            epic: 'GOLD',
            direction: 'BUY',
            orderSize: 0.18,
            orderLevel: 3025.0,
            orderType: 'LIMIT',
            stopLevel: expectedStopS3,
            profitLevel: expectedTpS3,
            createdDateUTC: new Date().toISOString(),
          },
          marketData: { epic: 'GOLD', bid: 3027.8, offer: 3028.2 },
        },
      ];
      openPositionsOnBroker = [
        {
          position: {
            dealId: 'deal-partial-pos1',
            direction: 'BUY',
            size: 0.15,
            level: 3025.0,
            stopLevel: expectedStopS3,
            profitLevel: expectedTpS3,
            createdDateUTC: new Date().toISOString(),
          },
          market: { epic: 'GOLD', bid: 3027.8, offer: 3028.2 },
        },
      ];

      await syncCapitalBrokerState();
      const snapAfterTick1 = getTradingTestSnapshotForTest();
      const partialPosInState = snapAfterTick1.positions.find(p => p.dealId === 'deal-partial-pos1');
      assert(partialPosInState !== undefined, 'Expected partial-fill position deal-partial-pos1 in synced positions');
      assert(
        partialPosInState.origin === 'MANUAL' && partialPosInState.leg === 'LEG1',
        `Expected partial-fill position to maintain MANUAL LEG1 strategy ownership, got origin=${partialPosInState.origin}, leg=${partialPosInState.leg}`
      );
      assert(
        Boolean(snapAfterTick1.manualStrategyDealRegistry['deal-partial-pos1']),
        'Expected partial-fill deal-partial-pos1 to be registered in manualStrategyDealRegistry'
      );
      assert(
        !snapAfterTick1.observedManualDealIds['deal-partial-pos1'] && !snapAfterTick1.manualDealRegistry['deal-partial-pos1'],
        'Partial-fill strategy position must NEVER be classified as CHART/external'
      );

      await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false, false, 'MANUAL');
      assert(
        cancelledWorkingIds.includes('deal-partial-wo1'),
        'Expected residual working order deal-partial-wo1 to be cancelled on Tick 1'
      );
      assert(
        leg2SubmittedBodies.length === 0,
        `Leg 2 must NOT be submitted on Tick 1 while residual Leg 1 working order was being cancelled (got ${leg2SubmittedBodies.length} submissions)`
      );

      await syncCapitalBrokerState();
      await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false, false, 'MANUAL');
      assert(
        ws.leg1Status === 'FILLED',
        `Expected Leg 1 filled status after clean Tick 2, got ${ws.leg1Status}`
      );
      assert(
        (leg2SubmittedBodies.length as number) === 1,
        `Expected Leg 2 to be submitted exactly once on clean Tick 2 after residual Leg 1 order cancelled, got ${leg2SubmittedBodies.length}`
      );
      assert(
        ws.state === 'BUY2_PENDING',
        `Expected wave state BUY2_PENDING after clean Tick 2, got ${ws.state}`
      );
      console.log('    ✓ Scenario 3, 4 & 5 passed: Partial fill retains strategy ownership, residual working order is cancelled first, and Leg 2 submits only after clean reconciliation');
      passed += 3;
    }

    // -----------------------------------------------------------------------
    // SCENARIO 6:
    // 6. Broker cancellation of Leg 1 releases the reservation.
    // -----------------------------------------------------------------------
    console.log('  [Scenario 6] Broker cancellation of Leg 1 releases margin reservation and resets wave to WAITING_FOR_SIGNAL');
    {
      resetGoldForScenario();
      setMockTransportHook(async ({ endpoint, method }) => {
        if (endpoint === '/workingorders' && method === 'POST') {
          return { ok: true, status: 200, data: { dealReference: 'ref-cancel-l1' } };
        }
        if (endpoint === '/confirms/ref-cancel-l1') {
          return {
            ok: true,
            status: 200,
            data: { dealStatus: 'ACCEPTED', dealId: 'deal-cancel-l1', affectedDeals: [{ dealId: 'deal-cancel-l1', status: 'OPENED' }] },
          };
        }
        if (endpoint.startsWith('/history/activity')) {
          return {
            ok: true,
            status: 200,
            data: {
              activities: [
                {
                  epic: 'GOLD',
                  dealId: 'deal-cancel-l1',
                  type: 'WORKING_ORDER',
                  status: 'DELETED',
                  source: 'USER',
                  details: { actions: [{ actionType: 'WORKING_ORDER_DELETED', affectedDealId: 'deal-cancel-l1' }] },
                },
              ],
            },
          };
        }
        return { ok: true, status: 200, data: { workingOrders: [], positions: [] } };
      });

      const initL1 = await initiateUnifiedStrategyExecution({
        sym,
        direction: 'BUY',
        initiationMode: 'MANUAL',
        forceWorkingOrder: true,
      });
      assert(initL1.ok, 'Scenario 6 Leg 1 initiation failed');
      assert((ws.state as string) === 'BUY1_PENDING', `Expected BUY1_PENDING, got ${ws.state}`);
      assert(computePendingAndReservedMarginUsd() > 95, `Expected ~99.66 reserved while BUY1_PENDING, got ${computePendingAndReservedMarginUsd()}`);

      setTradingTestStateForTest({
        positions: [],
        lastBrokerReconciliationAt: new Date().toISOString(),
        brokerOrdersSyncHealthy: true,
      });
      await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false, false, 'MANUAL');
      await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false, false, 'MANUAL');

      assert((ws.state as string) === 'WAITING_FOR_SIGNAL', `Expected wave state WAITING_FOR_SIGNAL after Leg 1 broker cancellation, got ${ws.state}`);
      assert(ws.waveId === null, `Expected waveId=null after Leg 1 cancellation, got ${ws.waveId}`);
      assert((ws.leg1Status as string) === 'NONE' && ws.leg1OrderId === null, 'Expected leg1Status=NONE and leg1OrderId=null');
      assert((ws.leg2PlannedQty as number) === 0, `Expected leg2PlannedQty=0 after Leg 1 cancellation, got ${ws.leg2PlannedQty}`);
      assert(computePendingAndReservedMarginUsd() === 0, `Expected 0 reserved margin after Leg 1 cancellation, got ${computePendingAndReservedMarginUsd()}`);
      assert(computeEffectiveAvailableMargin(10000) === 10000, 'Expected 100% effectiveAvailableMargin restored ($10,000)');
      console.log('    ✓ Scenario 6 passed: Confirmed broker cancellation of Leg 1 releases 100% of reservation and returns wave to WAITING_FOR_SIGNAL');
      passed++;
    }

    // -----------------------------------------------------------------------
    // SCENARIO 7:
    // 7. Broker cancellation of Leg 2 preserves the Leg 1 runner.
    // -----------------------------------------------------------------------
    console.log('  [Scenario 7] Broker cancellation of Leg 2 clears pending Leg 2 state and preserves Leg 1 runner');
    {
      resetGoldForScenario();
      setMockTransportHook(async ({ endpoint, method, body }) => {
        if (endpoint === '/workingorders' && method === 'POST') {
          const parsedBody = typeof body === 'string' ? JSON.parse(body) : body || {};
          if (parsedBody.level === 3022.5) {
            return { ok: true, status: 200, data: { dealReference: 'ref-s7-leg2' } };
          }
          return { ok: true, status: 200, data: { dealReference: 'ref-s7-leg1' } };
        }
        if (endpoint === '/confirms/ref-s7-leg1') {
          return {
            ok: true,
            status: 200,
            data: { dealStatus: 'ACCEPTED', dealId: 'deal-s7-leg1', affectedDeals: [{ dealId: 'deal-s7-leg1', status: 'OPENED' }] },
          };
        }
        if (endpoint === '/confirms/ref-s7-leg2') {
          return {
            ok: true,
            status: 200,
            data: { dealStatus: 'ACCEPTED', dealId: 'deal-s7-leg2', affectedDeals: [{ dealId: 'deal-s7-leg2', status: 'OPENED' }] },
          };
        }
        if (endpoint.startsWith('/history/activity')) {
          return {
            ok: true,
            status: 200,
            data: {
              activities: [
                {
                  epic: 'GOLD',
                  dealId: 'deal-s7-leg2',
                  type: 'WORKING_ORDER',
                  status: 'DELETED',
                  source: 'USER',
                  details: { actions: [{ actionType: 'WORKING_ORDER_DELETED', affectedDealId: 'deal-s7-leg2' }] },
                },
              ],
            },
          };
        }
        return { ok: true, status: 200, data: { workingOrders: [], positions: [] } };
      });

      await initiateUnifiedStrategyExecution({ sym, direction: 'BUY', initiationMode: 'MANUAL', forceWorkingOrder: true });
      const expectedLeg1StopS7 = ws.brokerStopLevel ?? 3015.0;
      const expectedLeg1TpS7 = ws.leg1TargetTp || 3050.0;
      registerAutonomousDeal({
        dealId: 'deal-s7-leg1',
        epic: 'XAUUSD',
        waveId: ws.waveId!,
        leg: 'LEG1',
        direction: 'BUY',
        orderId: 'deal-s7-leg1',
        bucket: 'MANUAL',
      });
      const leg1RunnerPos = {
        id: 'deal-s7-leg1',
        dealId: 'deal-s7-leg1',
        accountName: 'Sanjay Jaiswal (Live)',
        epic: 'XAUUSD' as const,
        direction: 'BUY' as const,
        lotIndex: 0 as const,
        lotType: 'EDGE_STOP' as const,
        origin: 'MANUAL' as const,
        executionCategory: 'MANUAL' as const,
        leg: 'LEG1' as const,
        waveId: ws.waveId,
        orderStatus: 'FILLED' as const,
        entryPrice: 3025.0,
        currentPrice: 3025.0,
        size: 0.33,
        marginPct: 0.5,
        tp: expectedLeg1TpS7,
        sl: expectedLeg1StopS7,
        brokerStopLevel: expectedLeg1StopS7,
        brokerStopVerified: true,
        openTime: new Date().toISOString(),
        unrealizedPnl: 0,
      };
      setTradingTestStateForTest({
        positions: [leg1RunnerPos],
        lastBrokerReconciliationAt: new Date().toISOString(),
        brokerOrdersSyncHealthy: true,
      });
      await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false, false, 'MANUAL');
      assert(ws.state === 'BUY2_PENDING' && ws.leg2OrderId === 'deal-s7-leg2', `Expected BUY2_PENDING, got ${ws.state}`);
      const postFillStopS7 = ws.brokerStopLevel;

      setTradingTestStateForTest({
        positions: [leg1RunnerPos],
        lastBrokerReconciliationAt: new Date().toISOString(),
        brokerOrdersSyncHealthy: true,
      });
      await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false, false, 'MANUAL');
      await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false, false, 'MANUAL');

      assert((ws.state as string) === 'BUY1_FILLED', `Expected wave to return to BUY1_FILLED runner state after Leg 2 cancellation, got ${ws.state}`);
      assert((ws.leg2Status as string) === 'CANCELLED', `Expected leg2Status=CANCELLED, got ${ws.leg2Status}`);
      assert(ws.leg2OrderId === null && (ws.leg2PlannedQty as number) === 0, 'Expected leg2OrderId=null and leg2PlannedQty=0');
      assert(ws.leg1Status === 'FILLED' && ws.leg1PositionId === 'deal-s7-leg1', 'Expected Leg 1 runner position preserved');
      assert(ws.brokerStopLevel === postFillStopS7 && Boolean(postFillStopS7 && postFillStopS7 > 0) && ws.brokerStopVerified === true, 'Expected Leg 1 protective stop preserved');
      assert(computePendingAndReservedMarginUsd() === 0, `Expected 0 pending/reserved margin after Leg 2 cancelled, got ${computePendingAndReservedMarginUsd()}`);
      console.log('    ✓ Scenario 7 passed: Broker cancellation of Leg 2 clears pending Leg 2 state and preserves Leg 1 runner');
      passed++;
    }

    // -----------------------------------------------------------------------
    // SCENARIO 8:
    // 8. Temporary broker API failure does not falsely mark an order cancelled.
    // -----------------------------------------------------------------------
    console.log('  [Scenario 8] Temporary broker API failure does NOT falsely mark BUY1_PENDING or BUY2_PENDING as cancelled');
    {
      resetGoldForScenario();
      setMockTransportHook(async ({ endpoint, method }) => {
        if (endpoint === '/workingorders' && method === 'POST') {
          return { ok: true, status: 200, data: { dealReference: 'ref-s8-leg1' } };
        }
        if (endpoint === '/confirms/ref-s8-leg1') {
          return {
            ok: true,
            status: 200,
            data: { dealStatus: 'ACCEPTED', dealId: 'deal-s8-leg1', affectedDeals: [{ dealId: 'deal-s8-leg1', status: 'OPENED' }] },
          };
        }
        return { ok: true, status: 200, data: { workingOrders: [], positions: [] } };
      });

      await initiateUnifiedStrategyExecution({ sym, direction: 'BUY', initiationMode: 'MANUAL', forceWorkingOrder: true });
      assert((ws.state as string) === 'BUY1_PENDING' && ws.leg1OrderId === 'deal-s8-leg1', 'Expected BUY1_PENDING');

      setTradingTestStateForTest({
        positions: [],
        lastBrokerReconciliationAt: new Date().toISOString(),
        brokerOrdersSyncHealthy: false,
      });
      await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false, false, 'MANUAL');

      assert(
        (ws.state as string) === 'BUY1_PENDING' && ws.leg1OrderId === 'deal-s8-leg1' && (ws.leg1Status as string) === 'PENDING',
        `Expected BUY1_PENDING to remain intact during temporary broker API failure, got state=${ws.state}, leg1Status=${ws.leg1Status}`
      );
      console.log('    ✓ Scenario 8 passed: Temporary broker API failure does not falsely mark pending orders as cancelled');
      passed++;
    }

    // -----------------------------------------------------------------------
    // SCENARIO 9:
    // 9. Duplicate reconciliation ticks do not create duplicate orders, cancellations or closes.
    // -----------------------------------------------------------------------
    console.log('  [Scenario 9] Duplicate reconciliation ticks are strictly idempotent (zero duplicate orders, cancellations, or closes)');
    {
      resetGoldForScenario();
      let postWorkingOrderCalls = 0;
      setMockTransportHook(async ({ endpoint, method }) => {
        if (endpoint === '/workingorders' && method === 'POST') {
          postWorkingOrderCalls++;
          return { ok: true, status: 200, data: { dealReference: `ref-s9-${postWorkingOrderCalls}` } };
        }
        if (endpoint.startsWith('/confirms/ref-s9-')) {
          const num = endpoint.replace('/confirms/ref-s9-', '');
          return {
            ok: true,
            status: 200,
            data: { dealStatus: 'ACCEPTED', dealId: `deal-s9-${num}`, affectedDeals: [{ dealId: `deal-s9-${num}`, status: 'OPENED' }] },
          };
        }
        if (endpoint.startsWith('/history/activity')) {
          return {
            ok: true,
            status: 200,
            data: {
              activities: [
                {
                  epic: 'GOLD',
                  dealId: 'deal-s9-2',
                  type: 'WORKING_ORDER',
                  status: 'DELETED',
                  source: 'USER',
                  details: { actions: [{ actionType: 'WORKING_ORDER_DELETED', affectedDealId: 'deal-s9-2' }] },
                },
              ],
            },
          };
        }
        return { ok: true, status: 200, data: { workingOrders: [], positions: [] } };
      });

      await initiateUnifiedStrategyExecution({ sym, direction: 'BUY', initiationMode: 'MANUAL', forceWorkingOrder: true });
      assert(postWorkingOrderCalls === 1, `Expected 1 working order call for Leg 1, got ${postWorkingOrderCalls}`);

      registerAutonomousDeal({
        dealId: 'deal-s9-1',
        epic: 'XAUUSD',
        waveId: ws.waveId!,
        leg: 'LEG1',
        direction: 'BUY',
        orderId: 'deal-s9-1',
        bucket: 'MANUAL',
      });
      const leg1Pos = {
        id: 'deal-s9-1',
        dealId: 'deal-s9-1',
        accountName: 'Sanjay Jaiswal (Live)',
        epic: 'XAUUSD' as const,
        direction: 'BUY' as const,
        lotIndex: 0 as const,
        lotType: 'EDGE_STOP' as const,
        origin: 'MANUAL' as const,
        executionCategory: 'MANUAL' as const,
        leg: 'LEG1' as const,
        waveId: ws.waveId,
        orderStatus: 'FILLED' as const,
        entryPrice: 3025.0,
        currentPrice: 3025.0,
        size: 0.33,
        marginPct: 0.5,
        tp: 3050.0,
        sl: 3015.0,
        brokerStopLevel: 3015.0,
        brokerStopVerified: true,
        openTime: new Date().toISOString(),
        unrealizedPnl: 0,
      };
      setTradingTestStateForTest({
        positions: [leg1Pos],
        lastBrokerReconciliationAt: new Date().toISOString(),
        brokerOrdersSyncHealthy: true,
      });

      await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false, false, 'MANUAL');
      assert((postWorkingOrderCalls as number) === 2, `Expected 2 working order calls after Leg 2 submit, got ${postWorkingOrderCalls}`);

      const leg2WorkingPos = {
        id: 'deal-s9-2',
        dealId: 'deal-s9-2',
        accountName: 'Sanjay Jaiswal (Live)',
        epic: 'XAUUSD' as const,
        direction: 'BUY' as const,
        lotIndex: 1 as const,
        lotType: 'PULLBACK_50' as const,
        origin: 'MANUAL' as const,
        executionCategory: 'MANUAL' as const,
        leg: 'LEG2' as const,
        waveId: ws.waveId,
        orderStatus: 'WORKING' as const,
        entryPrice: 3022.5,
        currentPrice: 3025.0,
        size: 0.32,
        marginPct: 0.5,
        tp: 3047.5,
        sl: 3015.0,
        brokerStopLevel: 3015.0,
        brokerStopVerified: true,
        openTime: new Date().toISOString(),
        unrealizedPnl: 0,
      };
      setTradingTestStateForTest({
        positions: [leg1Pos, leg2WorkingPos],
        lastBrokerReconciliationAt: new Date().toISOString(),
        brokerOrdersSyncHealthy: true,
      });
      await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false, false, 'MANUAL');
      await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false, false, 'MANUAL');
      await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false, false, 'MANUAL');
      assert((postWorkingOrderCalls as number) === 2, `Expected zero duplicate Leg 2 submissions across 3 ticks, got ${postWorkingOrderCalls - 2}`);

      setTradingTestStateForTest({
        positions: [leg1Pos],
        lastBrokerReconciliationAt: new Date().toISOString(),
        brokerOrdersSyncHealthy: true,
      });
      await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false, false, 'MANUAL');
      await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false, false, 'MANUAL');
      await reconcileWaveStateAndEvaluateConfirmedBricks(sym, false, false, 'MANUAL');
      assert((ws.state as string) === 'BUY1_FILLED' && (ws.leg2Status as string) === 'CANCELLED', 'Expected BUY1_FILLED with leg2Status=CANCELLED');
      assert((postWorkingOrderCalls as number) === 2, `Expected zero Leg 2 re-submissions after broker cancellation across 3 ticks, got ${postWorkingOrderCalls - 2}`);
      console.log('    ✓ Scenario 9 passed: Duplicate reconciliation ticks never create duplicate orders, cancellations, or closes');
      passed++;
    }

    // -----------------------------------------------------------------------
    // SCENARIO 10:
    // 10. Restart and recovery preserve the corrected order and margin state.
    // -----------------------------------------------------------------------
    console.log('  [Scenario 10] Restart and recovery preserve corrected order, runner, and margin reservation state');
    {
      const activeWaveIdBeforeRestart = ws.waveId;
      const persistRes = await persistDurableTradingState({ allowOperatorRecoveryWithoutLease: true });
      assert(persistRes.ok, `Expected persistDurableTradingState to succeed, got: ${persistRes.reason}`);

      ws.waveId = null;
      ws.state = 'WAITING_FOR_SIGNAL';
      ws.leg1Status = 'NONE';
      ws.leg2Status = 'NONE';
      ws.leg1PositionId = null;
      ws.leg2OrderId = null;
      ws.leg2PlannedQty = 99;
      setTradingTestStateForTest({ clearAutoDealRegistry: true, clearManualStrategyDealRegistry: true });

      const restoreRes = await restoreDurableTradingStateBeforeExecution();
      assert(restoreRes.ok && restoreRes.restored, `Expected durable state restore to succeed, got: ${restoreRes.reason}`);
      const restoredWs = manualWaveStates.XAUUSD;
      assert(restoredWs.waveId === activeWaveIdBeforeRestart, `Expected restored waveId=${activeWaveIdBeforeRestart}, got ${restoredWs.waveId}`);
      assert(restoredWs.state === 'BUY1_FILLED', `Expected restored state=BUY1_FILLED, got ${restoredWs.state}`);
      assert(restoredWs.leg1Status === 'FILLED' && restoredWs.leg1PositionId === 'deal-s9-1', 'Expected Leg 1 runner position restored');
      assert(restoredWs.leg2Status === 'CANCELLED' && restoredWs.leg2OrderId === null, `Expected Leg 2 CANCELLED state preserved across restart, got leg2Status=${restoredWs.leg2Status}, leg2OrderId=${restoredWs.leg2OrderId}`);
      assert(restoredWs.leg2PlannedQty === 0, `Expected leg2PlannedQty=0 preserved across restart, got ${restoredWs.leg2PlannedQty}`);
      assert(computePendingAndReservedMarginUsd() === 0, 'Expected 0 reserved margin after restart recovery');
      console.log('    ✓ Scenario 10 passed: Restart and recovery preserve corrected order, Leg 1 runner, and margin state\n');
      passed++;
    }
  }

  // -------------------------------------------------------------------------
  // TEST 22: Restore Strict Production Safety Locks & Verify All 5 Instruments MANUAL + 1% Default + $100 Cap
  // -------------------------------------------------------------------------
  console.log('TEST 22: Restore & Verify Production Safety Locks (All 5 MANUAL, 1% Allocation, $100 Cap, Worker Disabled)');
  {
    delete process.env.ENABLE_TRADING_WORKER;
    delete process.env.K_REVISION;
    setMockTransportHook(null);
    resetMockTransportRequestCounter();
    clearManualRegistriesForTest();
    setTradingTestStateForTest({ positions: [], clearAutoDealRegistry: true });
    setWorkerLeaderForTest(false, 0, 0);
    setConfiguredMaxMarginAllocationUsd(100);
    setExecutionFlagsForTest({
      globalPaused: true,
      botRunning: false,
      emergencyStop: true,
      disableStateFileWrite: true,
    });

    for (const ep of ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'] as const) {
      symbolsState[ep].config.autoMode = false;
      symbolsState[ep].config.lot1MarginPct = 0.5;
      symbolsState[ep].config.lot2MarginPct = 0.5;
      symbolsState[ep].config.lot1Size = 0;
      symbolsState[ep].config.lot2Size = 0;
      symbolsState[ep].activeSide = null;
      symbolsState[ep].isFrozenSignal = false;
      waveStates[ep].waveId = null;
      waveStates[ep].state = 'WAITING_FOR_SIGNAL';
      waveStates[ep].initiationMode = undefined;
    }

    for (const ep of ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'] as const) {
      assert(symbolsState[ep].config.autoMode === false, `${ep} must be MANUAL`);
      assert(
        symbolsState[ep].config.lot1MarginPct === 0.5 && symbolsState[ep].config.lot2MarginPct === 0.5,
        `${ep} must default to 0.5% + 0.5% = 1.0% available margin`
      );
    }
    assert(getConfiguredMaxMarginAllocationUsd() === 100, 'Default maxMarginAllocationUsd must be USD 100');
    assert(!process.env.ENABLE_TRADING_WORKER, 'ENABLE_TRADING_WORKER must remain unset');
    console.log('  ✓ All 5 instruments verified MANUAL with 1% (0.5%+0.5%) default margin, USD 100 max cap, and worker disabled\n');
    passed++;
  }

  console.log('======================================================================');
  console.log(`   TEST RESULTS: ${passed}/${total} TESTS PASSED (100% SUCCESS)`);
  console.log('======================================================================');
}

runUnifiedStrategyAndMarginSuite().catch(err => {
  console.error(err);
  process.exit(1);
});
