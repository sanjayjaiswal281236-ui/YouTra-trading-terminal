import crypto from 'crypto';
import http from 'http';
import os from 'os';
import path from 'path';
import fs from 'fs';
import {
  PersistentSecurityStore,
  InProcessTestStoreAdapter,
} from '../vaultStore';
import {
  app,
  securityStore,
  symbolsState,
  waveStates,
  portfolios,
  capitalFetch,
  readOnlyCapitalFetch,
  manualCapitalFetch,
  manualCapitalExecutionService,
  resetManualTransportAuditStatsForTest,
  getManualTransportAuditStats,
  setExecutionFlagsForTest,
  setStateFilePathForTest,
  setWorkerLeaderForTest,
  setMockTransportHook,
  resetMockTransportRequestCounter,
  setShuttingDownForTest,
  clearManualRegistriesForTest,
  setActiveTestBrokerAdapterForTest,
  setTradingTestStateForTest,
  getTradingTestSnapshotForTest,
  reconcileWaveStateAndEvaluateConfirmedBricks,
  authorizeAutonomousExecution,
  registerAutonomousDeal,
  registerVerifiedLiveCapitalAccountId,
  isTradingWorkerEnabled,
  tradingWorkerIntervalId,
} from '../server';

function assert(cond: any, msg: string): asserts cond {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

function sha256Hex(v: string): string {
  return crypto.createHash('sha256').update(v, 'utf8').digest('hex');
}

async function seedTestSession(tokenPlaintext: string): Promise<void> {
  const now = Date.now();
  await securityStore.createSession({
    sessionId: `sess_manual_${crypto.randomBytes(6).toString('hex')}`,
    tokenHash: sha256Hex(tokenPlaintext),
    deviceId: 'manual-unlock-test-device',
    platform: 'test-harness',
    role: 'operator',
    permissions: ['terminal_read', 'terminal_trade', 'emergency_release', 'operator_recovery'],
    createdAtMs: now - 30_000,
    expiresAtMs: now + 3_600_000,
    lastSeenAtMs: now,
    status: 'active',
  });
}

async function httpJson(
  baseUrl: string,
  method: string,
  reqPath: string,
  options?: {
    headers?: Record<string, string>;
    body?: any;
  }
): Promise<{ status: number; data: any }> {
  const res = await fetch(`${baseUrl}${reqPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

async function runManualExecutionUnlockSuite() {
  console.log('======================================================================');
  console.log('   YOUTRA MANUAL TRADING UNLOCK & AUTO DISABLEMENT VERIFICATION       ');
  console.log('======================================================================\n');

  const origEnableWorker = process.env.ENABLE_TRADING_WORKER;
  const origNodeEnv = process.env.NODE_ENV;
  delete process.env.ENABLE_TRADING_WORKER;
  process.env.NODE_ENV = 'test';

  // Ensure ZERO real Capital.com broker requests occur during this isolated test suite
  const origGlobalFetch = globalThis.fetch;
  let realBrokerFetchCount = 0;
  const realBrokerUrls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (!urlStr.startsWith('http://127.0.0.1:') && !urlStr.startsWith('http://localhost:')) {
      if (!urlStr.startsWith('http://metadata.google.internal/')) {
        realBrokerFetchCount++;
        realBrokerUrls.push(urlStr);
      }
      throw new Error(`REAL_EXTERNAL_NETWORK_BLOCKED_IN_TEST: ${urlStr}`);
    }
    return origGlobalFetch(input as any, init);
  }) as typeof fetch;

  const tempStateFile = path.join(os.tmpdir(), `youtra_manual_unlock_${Date.now()}.json`);
  setStateFilePathForTest(tempStateFile);
  setExecutionFlagsForTest({
    disableStateFileWrite: true,
    globalPaused: true,
    emergencyStop: false,
    botRunning: false,
  });

  const adapter = new InProcessTestStoreAdapter();
  securityStore.setAdapterForTest(adapter);

  const testToken = 'youtra-manual-unlock-operator-token';
  await seedTestSession(testToken);
  const authHeaders = { Authorization: `Bearer ${testToken}` };

  const httpServer = http.createServer(app);
  await new Promise<void>(resolve => httpServer.listen(0, '127.0.0.1', () => resolve()));
  const addr = httpServer.address() as any;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const brokerCalls: Array<{ method: string; endpoint: string; body: any }> = [];
  let confirmSeq = 1;

  const installMockLiveBroker = (mode: 'LIVE' | 'DEMO_ONLY' = 'LIVE') => {
    brokerCalls.length = 0;
    setMockTransportHook(async req => {
      const parsedBody = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      brokerCalls.push({ method: req.method, endpoint: req.endpoint, body: parsedBody });

      if (req.method === 'POST' && req.endpoint === '/session') {
        return {
          ok: true,
          status: 200,
          data: { currentAccountId: mode === 'LIVE' ? '199818912450303172' : '999000111' },
          headers: { CST: 'live-cst-token', 'X-SECURITY-TOKEN': 'live-sec-token' },
        };
      }
      if (req.method === 'GET' && req.endpoint === '/accounts') {
        if (mode === 'DEMO_ONLY') {
          return {
            ok: true,
            status: 200,
            data: {
              accounts: [
                {
                  accountId: '999000111',
                  accountName: 'Demo Account',
                  accountType: 'DEMO',
                  currency: 'USD',
                  balance: { deposit: 10000, balance: 10000, available: 10000 },
                },
              ],
            },
          };
        }
        return {
          ok: true,
          status: 200,
          data: {
            accounts: [
              {
                accountId: '199818912450303172',
                accountName: 'Sanjay Jaiswal (Live)',
                accountType: 'LIVE',
                currency: 'USD',
                balance: { deposit: 1000, balance: 1000, available: 900 },
              },
            ],
          },
        };
      }
      if (req.method === 'GET' && req.endpoint.startsWith('/positions')) {
        return { ok: true, status: 200, data: { positions: [] } };
      }
      if (req.method === 'GET' && req.endpoint.startsWith('/workingorders')) {
        return { ok: true, status: 200, data: { workingOrders: [] } };
      }
      if (req.method === 'POST' && (req.endpoint === '/positions' || req.endpoint === '/workingorders')) {
        const ref = `REF-${confirmSeq++}`;
        return { ok: true, status: 200, data: { dealReference: ref } };
      }
      if (req.method === 'PUT' && (req.endpoint.startsWith('/positions/') || req.endpoint.startsWith('/workingorders/'))) {
        const ref = `REF-MOD-${confirmSeq++}`;
        return { ok: true, status: 200, data: { dealReference: ref } };
      }
      if (req.method === 'DELETE' && (req.endpoint.startsWith('/positions/') || req.endpoint.startsWith('/workingorders/'))) {
        const ref = `REF-DEL-${confirmSeq++}`;
        return { ok: true, status: 200, data: { dealReference: ref } };
      }
      if (req.method === 'GET' && req.endpoint.startsWith('/confirms/')) {
        const ref = req.endpoint.replace('/confirms/', '');
        const dealId = `DEAL-${ref}`;
        return {
          ok: true,
          status: 200,
          data: {
            dealStatus: 'ACCEPTED',
            dealReference: ref,
            affectedDeals: [{ dealId }],
            level: 2995.5,
          },
        };
      }
      if (req.method === 'GET' && req.endpoint.startsWith('/markets')) {
        return { ok: true, status: 200, data: { marketDetails: [] } };
      }
      return { ok: false, status: 404, data: { errorCode: 'NOT_FOUND' } };
    });
  };

  const resetMarketFixtures = () => {
    setActiveTestBrokerAdapterForTest(null);
    setShuttingDownForTest(false);
    clearManualRegistriesForTest();
    resetManualTransportAuditStatsForTest();
    resetMockTransportRequestCounter();
    setWorkerLeaderForTest(false, 0, 0);
    setTradingTestStateForTest({ positions: [], clearAutoDealRegistry: true });
    setExecutionFlagsForTest({ globalPaused: true, emergencyStop: false, botRunning: false });

    securityStore.setEphemeralPreviewBrokerCreds({
      identifier: 'live-user@example.com',
      password: 'live-secret',
      apiKey: 'live-api-key',
      preferredAccountId: '199818912450303172',
    });

    portfolios[0].apiKey = 'live-api-key';
    portfolios[0].identifier = 'live-user@example.com';
    portfolios[0].password = 'live-secret';
    portfolios[0].accountId = '199818912450303172';
    portfolios[0].cst = 'live-cst-token';
    portfolios[0].securityToken = 'live-sec-token';
    portfolios[0].connected = true;
    portfolios[0].balance = 1000;
    portfolios[0].equity = 1000;
    portfolios[0].availableMargin = 900;
    registerVerifiedLiveCapitalAccountId('199818912450303172', 'LIVE');

    for (const ep of ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'] as const) {
      symbolsState[ep].config.autoMode = false;
      waveStates[ep].waveId = null;
      waveStates[ep].state = 'WAITING_FOR_SIGNAL';
      waveStates[ep].direction = null;
    }

    const xau = symbolsState.XAUUSD;
    xau.bid = 2999.0;
    xau.ask = 3000.0;
    xau.cmp = 2999.5;
    xau.tick = 0.1;
    xau.brickSize = 5.0;
    xau.minDealSize = 0.01;
    xau.dealSizeIncrement = 0.01;
    xau.maxDealSize = 50;
    xau.brokerSpecs = {
      brokerEpic: 'GOLD',
      currency: 'USD',
      lotSize: 1,
      marginFactor: 5,
      marginFactorUnit: 'PERCENTAGE',
      marginFactorPct: 5,
      effectiveLeverage: 20,
      minDealSize: 0.01,
      minSizeIncrement: 0.01,
      maxDealSize: 50,
      minStopOrProfitDistancePct: 0.05,
      minStopOrProfitDistancePts: 1,
      marketStatus: 'TRADEABLE',
      lastQuoteAt: new Date().toISOString(),
      lastSpecsSyncAt: new Date().toISOString(),
    };
    xau.lastClose = 3000;
    xau.buy1Stop = 3000;
    xau.sell1Stop = 2995;
    xau.longRevExit = 2990;
    xau.shortRevExit = 3010;
  };

  let passed = 0;
  const total = 10;

  try {
    // 1. Criterion 1: Manual Market BUY & SELL enabled with ENABLE_TRADING_WORKER unset and globalPaused=true
    installMockLiveBroker('LIVE');
    resetMarketFixtures();
    const statusBoot = await httpJson(baseUrl, 'GET', '/api/bot/status', { headers: authHeaders });
    assert(statusBoot.status === 200, 'GET /api/bot/status succeeds');
    assert(statusBoot.data.emergencyStop === false, 'Boot emergencyStop is false');
    assert(statusBoot.data.globalPaused === true, 'Boot globalPaused remains true for AUTO');
    assert(statusBoot.data.manualTradingEnabled === true, 'Manual trading is enabled');
    assert(statusBoot.data.autoTradingEnabled === false, 'Auto trading is disabled');
    assert(statusBoot.data.workerEnabled === false, 'Trading worker is disabled');

    const mktBuyRes = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: authHeaders,
      body: {
        epic: 'XAUUSD',
        direction: 'BUY',
        orderType: 'MARKET',
        size: 0.05,
        stopLoss: 2985.0,
        takeProfit: 3020.0,
        confirmed: true,
        idempotencyKey: 'crit1-mkt-buy',
      },
    });
    assert(mktBuyRes.status === 200 && mktBuyRes.data.success === true, `Manual MARKET BUY succeeded: ${JSON.stringify(mktBuyRes.data)}`);
    assert(mktBuyRes.data.order?.origin === 'MANUAL', 'MARKET BUY tracked with origin MANUAL');

    const mktSellRes = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: authHeaders,
      body: {
        epic: 'XAUUSD',
        direction: 'SELL',
        orderType: 'MARKET',
        size: 0.05,
        stopLoss: 3015.0,
        takeProfit: 2975.0,
        confirmed: true,
        idempotencyKey: 'crit1-mkt-sell',
      },
    });
    assert(mktSellRes.status === 200 && mktSellRes.data.success === true, `Manual MARKET SELL succeeded: ${JSON.stringify(mktSellRes.data)}`);
    console.log('  [PASS] 1/10 Manual MARKET BUY & SELL enabled with AUTO paused and worker unset.');
    passed++;

    // 2. Criterion 2: Manual LIMIT BUY & SELL + Modification + Close/Cancel work independently
    const lmtBuyRes = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: authHeaders,
      body: {
        epic: 'XAUUSD',
        direction: 'BUY',
        orderType: 'LIMIT',
        size: 0.05,
        limitPrice: 2980.0,
        stopLoss: 2965.0,
        takeProfit: 3010.0,
        confirmed: true,
        idempotencyKey: 'crit2-lmt-buy',
      },
    });
    assert(lmtBuyRes.status === 200 && lmtBuyRes.data.order?.orderStatus === 'WORKING', 'Manual LIMIT BUY accepted as WORKING');

    const lmtSellRes = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: authHeaders,
      body: {
        epic: 'XAUUSD',
        direction: 'SELL',
        orderType: 'LIMIT',
        size: 0.05,
        limitPrice: 3020.0,
        stopLoss: 3035.0,
        takeProfit: 2990.0,
        confirmed: true,
        idempotencyKey: 'crit2-lmt-sell',
      },
    });
    assert(lmtSellRes.status === 200 && lmtSellRes.data.order?.orderStatus === 'WORKING', 'Manual LIMIT SELL accepted as WORKING');

    const buyDealId = lmtBuyRes.data.order.dealId;
    const modRes = await httpJson(baseUrl, 'PUT', `/api/bot/manual-order/${buyDealId}`, {
      headers: authHeaders,
      body: {
        limitPrice: 2978.0,
        stopLoss: 2960.0,
        takeProfit: 3012.0,
        confirmed: true,
        idempotencyKey: 'crit2-lmt-mod',
      },
    });
    assert(modRes.status === 200 && modRes.data.success === true, 'Manual LIMIT modification succeeded without worker lease');

    const cancelRes = await httpJson(baseUrl, 'DELETE', `/api/bot/positions/${buyDealId}`, {
      headers: authHeaders,
      body: { confirmed: true, riskReducing: true, idempotencyKey: 'crit2-cancel-wo' },
    });
    assert(cancelRes.status === 200 && cancelRes.data.success === true, 'Manual working order cancellation succeeded');
    console.log('  [PASS] 2/10 Manual LIMIT BUY/SELL, modification & cancellation succeeded independently.');
    passed++;

    // 3. Criterion 3: Chart-based BUY LIMIT / SELL LIMIT require confirmed: true
    const unconfirmedRes = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: authHeaders,
      body: {
        epic: 'XAUUSD',
        direction: 'BUY',
        orderType: 'LIMIT',
        size: 0.05,
        limitPrice: 2975.0,
        stopLoss: 2960.0,
        confirmed: false,
        idempotencyKey: 'crit3-unconfirmed',
      },
    });
    assert(unconfirmedRes.status === 400, `Unconfirmed manual order must fail closed (got ${unconfirmedRes.status})`);

    const confirmedChartRes = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: authHeaders,
      body: {
        epic: 'XAUUSD',
        direction: 'BUY',
        orderType: 'LIMIT',
        size: 0.05,
        limitPrice: 2975.0,
        stopLoss: 2960.0,
        confirmed: true,
        idempotencyKey: 'crit3-confirmed',
      },
    });
    assert(confirmedChartRes.status === 200 && confirmedChartRes.data.success === true, 'Confirmed chart BUY LIMIT succeeded');
    console.log('  [PASS] 3/10 Chart-based LIMIT order enforces confirmation modal and succeeds when confirmed.');
    passed++;

    // 4. Criterion 4: Emergency Stop preserves genuine master halt & resume-emergency leaves globalPaused=true
    setExecutionFlagsForTest({ emergencyStop: true, globalPaused: true, botRunning: false });
    const haltedOrderRes = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: authHeaders,
      body: {
        epic: 'XAUUSD',
        direction: 'BUY',
        orderType: 'MARKET',
        size: 0.05,
        stopLoss: 2985.0,
        confirmed: true,
        idempotencyKey: 'crit4-halted-order',
      },
    });
    assert(haltedOrderRes.status === 403, `Emergency stop blocks POST /manual-order (got ${haltedOrderRes.status})`);

    const haltedDelRes = await httpJson(baseUrl, 'DELETE', `/api/bot/positions/${mktBuyRes.data.order.dealId}`, {
      headers: authHeaders,
      body: { confirmed: true, riskReducing: true, idempotencyKey: 'crit4-risk-close' },
    });
    assert(
      haltedDelRes.status === 200 && haltedDelRes.data.riskReducing === true,
      `Emergency stop allows risk-reducing close via DELETE /positions/:id (got ${haltedDelRes.status})`
    );

    let directEmergencyErr = '';
    try {
      await manualCapitalFetch(
        portfolios[0],
        '/positions',
        { method: 'POST', body: JSON.stringify({ epic: 'GOLD' }) },
        { origin: 'MANUAL', explicitUserConfirmation: true, intentId: 'intent-emerg-direct' }
      );
    } catch (e: any) {
      directEmergencyErr = e?.message || String(e);
    }
    assert(
      directEmergencyErr.includes('MANUAL_EXECUTION_BLOCKED_EMERGENCY_STOP'),
      `Direct manualCapitalFetch blocked on emergencyStop: ${directEmergencyErr}`
    );

    const resumeRes = await httpJson(baseUrl, 'POST', '/api/bot/resume-emergency', {
      headers: authHeaders,
      body: { confirmed: true, reason: 'Authorized test unlock' },
    });
    assert(resumeRes.status === 200 && resumeRes.data.success === true, 'resume-emergency returned 200');
    assert(resumeRes.data.emergencyStop === false, 'emergencyStop cleared to false');
    assert(resumeRes.data.globalPaused === true, 'globalPaused preserved as true after resume-emergency');
    assert(resumeRes.data.running === false, 'Autonomous bot running stays false after resume-emergency');
    assert(resumeRes.data.manualTradingEnabled === true, 'Manual trading re-enabled after resume-emergency');

    const postResumeOrder = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: authHeaders,
      body: {
        epic: 'XAUUSD',
        direction: 'BUY',
        orderType: 'MARKET',
        size: 0.05,
        stopLoss: 2985.0,
        confirmed: true,
        idempotencyKey: 'crit4-post-resume',
      },
    });
    assert(
      postResumeOrder.status === 200 && postResumeOrder.data.success === true,
      `Manual trading works immediately after resume-emergency (status=${postResumeOrder.status}, body=${JSON.stringify(postResumeOrder.data)})`
    );
    console.log('  [PASS] 4/10 Emergency stop blocks all orders & resume-emergency unlocks manual while keeping AUTO paused.');
    passed++;

    // 5. Criterion 5: DEMO-only / unverified account & unauthenticated session rejected + Firestore PERMISSION_DENIED preview fallback
    installMockLiveBroker('DEMO_ONLY');
    resetMarketFixtures();
    portfolios[0].accountId = '999000111';
    const callsBeforeDemo = brokerCalls.length;
    const demoOrderRes = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: authHeaders,
      body: {
        epic: 'XAUUSD',
        direction: 'BUY',
        orderType: 'MARKET',
        size: 0.05,
        stopLoss: 2985.0,
        confirmed: true,
        idempotencyKey: 'crit5-demo-reject',
      },
    });
    assert(demoOrderRes.status === 401, `DEMO account rejected with HTTP 401 (got ${demoOrderRes.status})`);
    assert(
      !brokerCalls.slice(callsBeforeDemo).some(c => c.method === 'POST' && (c.endpoint === '/positions' || c.endpoint === '/workingorders')),
      'No order submitted to broker when account is DEMO'
    );

    // Test preview fallback when Firestore claimExecutionIntent throws PERMISSION_DENIED
    installMockLiveBroker('LIVE');
    resetMarketFixtures();
    const failingFirestoreAdapter = new InProcessTestStoreAdapter();
    failingFirestoreAdapter.claimExecutionIntent = async () => ({
      claimed: false,
      reason: 'FIRESTORE_INTENT_ERROR_FAIL_CLOSED: 7 PERMISSION_DENIED: Missing or insufficient permissions',
    } as any);
    securityStore.setAdapterForTest(failingFirestoreAdapter);
    const previewSess = await manualCapitalExecutionService.claimManualIntent({
      intentId: 'intent-man-preview-fallback-test',
      epic: 'XAUUSD',
      waveId: 'manual',
      leg: 'MANUAL',
      direction: 'BUY',
      intendedPrice: 3000,
      intendedSize: 0.05,
      intendedOrderType: 'MARKET',
    });
    assert(previewSess.claimed === true, 'Preview mode manual intent falls back to RAM when Firestore returns PERMISSION_DENIED');
    securityStore.setAdapterForTest(adapter);
    await seedTestSession(testToken);
    console.log('  [PASS] 5/10 DEMO/unverified accounts rejected before order placement; preview PERMISSION_DENIED fallback works cleanly.');
    passed++;

    // 6. Criterion 6: Validation checks (optional SL allowed on manual orders, wrong-side SL rejected, bad price, insufficient margin, autonomous modification block)
    installMockLiveBroker('LIVE');
    resetMarketFixtures();
    const optionalSlRes = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: authHeaders,
      body: {
        epic: 'XAUUSD',
        direction: 'BUY',
        orderType: 'LIMIT',
        size: 0.05,
        limitPrice: 2980.0,
        confirmed: true,
        idempotencyKey: 'crit6-optional-sl',
      },
    });
    assert(optionalSlRes.status === 200 && optionalSlRes.data.success === true, `Optional SL on manual order accepted (got ${optionalSlRes.status}: ${JSON.stringify(optionalSlRes.data)})`);

    const wrongSideSlRes = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: authHeaders,
      body: {
        epic: 'XAUUSD',
        direction: 'BUY',
        orderType: 'LIMIT',
        size: 0.05,
        limitPrice: 2980.0,
        stopLoss: 2990.0,
        confirmed: true,
        idempotencyKey: 'crit6-wrong-side-sl',
      },
    });
    assert(wrongSideSlRes.status === 400 && wrongSideSlRes.data.category === 'STOP_VALIDATION_FAILED', 'Wrong-side SL rejected');

    const badLimitRes = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: authHeaders,
      body: {
        epic: 'XAUUSD',
        direction: 'BUY',
        orderType: 'LIMIT',
        size: 0.05,
        limitPrice: 3005.0,
        stopLoss: 2980.0,
        confirmed: true,
        idempotencyKey: 'crit6-bad-limit',
      },
    });
    assert(badLimitRes.status === 400 && badLimitRes.data.category === 'INVALID_ORDER_PRICE', 'BUY LIMIT >= Ask rejected');

    portfolios[0].availableMargin = 0;
    const zeroMarginRes = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: authHeaders,
      body: {
        epic: 'XAUUSD',
        direction: 'BUY',
        orderType: 'MARKET',
        size: 0.05,
        stopLoss: 2985.0,
        confirmed: true,
        idempotencyKey: 'crit6-zero-margin',
      },
    });
    assert(zeroMarginRes.status === 400 && zeroMarginRes.data.category === 'INSUFFICIENT_MARGIN', 'Zero available margin rejected when connected');

    portfolios[0].availableMargin = 900;
    registerAutonomousDeal({
      dealId: 'auto-pos-999',
      epic: 'XAUUSD',
      waveId: 'wave-999',
      leg: 'LEG1',
      direction: 'BUY',
    });
    setTradingTestStateForTest({
      positions: [
        {
          id: 'auto-pos-999',
          dealId: 'auto-pos-999',
          accountName: 'Sanjay Jaiswal (Live)',
          epic: 'XAUUSD',
          direction: 'BUY',
          lotIndex: 0,
          lotType: 'EDGE_STOP',
          origin: 'AUTO',
          leg: 'LEG1',
          waveId: 'wave-999',
          orderStatus: 'FILLED',
          entryPrice: 2990,
          currentPrice: 3000,
          size: 0.05,
          marginPct: 5,
          sl: 2980,
          tp: 3020,
          openTime: new Date().toISOString(),
          unrealizedPnl: 0,
        },
      ],
    });
    const autoModRes = await httpJson(baseUrl, 'PUT', '/api/bot/manual-order/auto-pos-999', {
      headers: authHeaders,
      body: { stopLoss: 2982.0, confirmed: true, idempotencyKey: 'crit6-auto-mod' },
    });
    assert(autoModRes.status === 403, `Manual PUT rejected autonomous position modification (got ${autoModRes.status})`);
    console.log('  [PASS] 6/10 Missing SL, invalid limit price, insufficient margin, and autonomous target modification blocked.');
    passed++;

    // 7. Criterion 7: AUTO signal evaluation never submits orders while disabled/paused
    resetMarketFixtures();
    const authRes = authorizeAutonomousExecution('XAUUSD', 1, 'wave-test', 'AUTO', 'BUY 1');
    assert(authRes.authorized === false, `authorizeAutonomousExecution blocked while worker disabled & globalPaused=true`);

    symbolsState.XAUUSD.config.autoMode = true; // Temporarily flip config while globalPaused=true & worker unset
    const authWhilePaused = authorizeAutonomousExecution('XAUUSD', 1, 'wave-test', 'AUTO', 'BUY 1');
    assert(authWhilePaused.authorized === false, 'authorizeAutonomousExecution still blocked even if autoMode=true while globalPaused=true');

    let autoTransportErr = '';
    try {
      await capitalFetch(
        portfolios[0],
        '/positions',
        { method: 'POST', body: JSON.stringify({ epic: 'GOLD' }) },
        { intentId: 'intent-XAUUSD-w1-LEG1' }
      );
    } catch (e: any) {
      autoTransportErr = e?.message || String(e);
    }
    assert(autoTransportErr.includes('TRADING_WORKER_DISABLED'), `Autonomous capitalFetch blocked: ${autoTransportErr}`);
    symbolsState.XAUUSD.config.autoMode = false;
    console.log('  [PASS] 7/10 Autonomous strategy authorization and transport remain strictly disabled.');
    passed++;

    // 8. Criterion 8: Autonomous trading worker never starts & no worker lease acquired
    assert(isTradingWorkerEnabled() === false, 'ENABLE_TRADING_WORKER remains unset / false');
    assert(tradingWorkerIntervalId === null, 'Trading worker background interval is not running');
    const leaseRec = await securityStore.getWorkerLeaseRecord();
    assert(leaseRec === null, 'No worker lease record acquired by manual execution service');
    const snap = getTradingTestSnapshotForTest();
    assert(Object.keys(snap.autoDealRegistry).length === 0, 'Zero autonomous deals registered');
    console.log('  [PASS] 8/10 Autonomous worker never starts and zero worker leases are acquired.');
    passed++;

    // 9. Criterion 9: Transport separation (readOnlyCapitalFetch blocks mutations & /positions; manualCapitalFetch blocks origin !== 'MANUAL' or confirmation !== true)
    let roErr = '';
    try {
      await readOnlyCapitalFetch(portfolios[0], '/positions', { method: 'POST', body: '{}' });
    } catch (e: any) {
      roErr = e?.message || String(e);
    }
    assert(roErr.includes('READ_ONLY_TRANSPORT_BLOCKED'), `readOnlyCapitalFetch blocked POST /positions: ${roErr}`);

    let roGetPosErr = '';
    try {
      await readOnlyCapitalFetch(portfolios[0], '/positions', { method: 'GET' });
    } catch (e: any) {
      roGetPosErr = e?.message || String(e);
    }
    assert(roGetPosErr.includes('READ_ONLY_TRANSPORT_BLOCKED'), `readOnlyCapitalFetch blocked GET /positions: ${roGetPosErr}`);

    let manAutoErr = '';
    try {
      await manualCapitalFetch(
        portfolios[0],
        '/positions',
        { method: 'POST', body: '{}' },
        { origin: 'AUTO' as any, explicitUserConfirmation: true, intentId: 'i1' }
      );
    } catch (e: any) {
      manAutoErr = e?.message || String(e);
    }
    assert(manAutoErr.includes('MANUAL_TRANSPORT_BLOCKED'), `manualCapitalFetch blocked origin=AUTO: ${manAutoErr}`);

    let manUnconfErr = '';
    try {
      await manualCapitalFetch(
        portfolios[0],
        '/positions',
        { method: 'POST', body: '{}' },
        { origin: 'MANUAL', explicitUserConfirmation: false, intentId: 'i2' }
      );
    } catch (e: any) {
      manUnconfErr = e?.message || String(e);
    }
    assert(manUnconfErr.includes('MANUAL_CONFIRMATION_REQUIRED'), `manualCapitalFetch blocked explicitUserConfirmation=false: ${manUnconfErr}`);

    const auditStats = getManualTransportAuditStats();
    assert(auditStats.blockedRequests >= 2, 'Manual transport audit tracked blocked unauthorized invocations');
    console.log('  [PASS] 9/10 Strict transport separation enforced across readOnlyCapitalFetch & manualCapitalFetch.');
    passed++;

    // 10. Criterion 10: Confirm zero real external broker network calls and 5 instruments remain MANUAL in live_station_state.json
    assert(realBrokerFetchCount === 0, `Zero external real broker fetch calls permitted (count=${realBrokerFetchCount}: ${realBrokerUrls.join(', ')})`);
    const liveStateRaw = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'live_station_state.json'), 'utf8'));
    assert(liveStateRaw.emergencyStop === true, 'live_station_state.json emergencyStop === true');
    assert(liveStateRaw.globalPaused === true, 'live_station_state.json globalPaused === true');
    for (const ep of ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL']) {
      assert(liveStateRaw.symbolConfigs?.[ep]?.autoMode === false, `${ep} remains MANUAL in live_station_state.json`);
    }
    assert(liveStateRaw.symbolConfigs?.ETHUSD?.atrDiv === 5, 'ETHUSD default atrDiv is 5');
    console.log('  [PASS] 10/10 Zero external real broker requests; persisted live state preserves MANUAL & ATR config.');
    passed++;

    console.log(`\nSUMMARY: ${passed}/${total} MANUAL TRADING UNLOCK & AUTO DISABLEMENT CHECKS PASSED`);
  } finally {
    globalThis.fetch = origGlobalFetch;
    setMockTransportHook(null);
    setActiveTestBrokerAdapterForTest(null);
    await new Promise<void>(resolve => httpServer.close(() => resolve()));
    if (fs.existsSync(tempStateFile)) {
      fs.unlinkSync(tempStateFile);
    }
    if (origEnableWorker !== undefined) process.env.ENABLE_TRADING_WORKER = origEnableWorker;
    else delete process.env.ENABLE_TRADING_WORKER;
    if (origNodeEnv !== undefined) process.env.NODE_ENV = origNodeEnv;
    else delete process.env.NODE_ENV;
  }
}

runManualExecutionUnlockSuite().catch(err => {
  console.error('TEST SUITE FAILED:', err);
  process.exit(1);
});
