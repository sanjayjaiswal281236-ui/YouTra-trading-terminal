import crypto from 'crypto';
import http from 'http';
import os from 'os';
import path from 'path';
import fs from 'fs';
import { InProcessTestStoreAdapter } from '../vaultStore';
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
  brokerClosePosition,
  resetManualTransportAuditStatsForTest,
  setExecutionFlagsForTest,
  setSecurityRuntimeFlagsForTest,
  setStateFilePathForTest,
  reloadPersistentStateForTest,
  hydrateSafetyControlState,
  setWorkerLeaderForTest,
  setMockTransportHook,
  resetMockTransportRequestCounter,
  setShuttingDownForTest,
  clearManualRegistriesForTest,
  setActiveTestBrokerAdapterForTest,
  setTradingTestStateForTest,
  getTradingTestSnapshotForTest,
  authorizeAutonomousExecution,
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

async function seedSession(opts: {
  token: string;
  role: 'operator' | 'terminal_user';
  permissions: string[];
  deviceId?: string;
}): Promise<void> {
  const now = Date.now();
  await securityStore.createSession({
    sessionId: `sess_review_${crypto.randomBytes(6).toString('hex')}`,
    tokenHash: sha256Hex(opts.token),
    deviceId: opts.deviceId || 'safety-review-device',
    platform: 'test-harness',
    role: opts.role,
    permissions: opts.permissions,
    createdAtMs: now - 10_000,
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

async function runFinalManualSafetyReviewTests() {
  console.log('======================================================================');
  console.log('   YOUTRA FINAL MANUAL EXECUTION SAFETY REVIEW VERIFICATION           ');
  console.log('======================================================================\n');

  const origEnableWorker = process.env.ENABLE_TRADING_WORKER;
  const origNodeEnv = process.env.NODE_ENV;
  const origEncKey = process.env.TERMINAL_ENCRYPTION_KEY;
  delete process.env.ENABLE_TRADING_WORKER;
  process.env.NODE_ENV = 'test';
  process.env.TERMINAL_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');

  // Fail closed on any accidental external Capital.com / non-loopback network call
  const origGlobalFetch = globalThis.fetch;
  let externalNetworkAttempts = 0;
  const externalUrls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (!urlStr.startsWith('http://127.0.0.1:') && !urlStr.startsWith('http://localhost:')) {
      if (!urlStr.startsWith('http://metadata.google.internal/')) {
        externalNetworkAttempts++;
        externalUrls.push(urlStr);
      }
      throw new Error(`REAL_EXTERNAL_NETWORK_BLOCKED_IN_TEST: ${urlStr}`);
    }
    return origGlobalFetch(input as any, init);
  }) as typeof fetch;

  const tempStateFile = path.join(os.tmpdir(), `youtra_safety_review_${Date.now()}.json`);
  setStateFilePathForTest(tempStateFile);
  setExecutionFlagsForTest({
    disableStateFileWrite: true,
    globalPaused: true,
    emergencyStop: false,
    botRunning: false,
  });

  const adapter = new InProcessTestStoreAdapter();
  securityStore.setAdapterForTest(adapter);

  const operatorToken = 'op-token-safety-review-001';
  const tradeOnlyToken = 'trade-only-token-002';
  const readOnlyToken = 'read-only-token-003';
  await seedSession({
    token: operatorToken,
    role: 'operator',
    permissions: ['terminal_read', 'terminal_trade', 'emergency_release', 'operator_recovery'],
    deviceId: 'op-lead-device',
  });
  await seedSession({
    token: tradeOnlyToken,
    role: 'terminal_user',
    permissions: ['terminal_read', 'terminal_trade'],
    deviceId: 'trader-no-release',
  });
  await seedSession({
    token: readOnlyToken,
    role: 'terminal_user',
    permissions: ['terminal_read'],
    deviceId: 'readonly-viewer',
  });

  const opHeaders = { Authorization: `Bearer ${operatorToken}` };
  const tradeOnlyHeaders = { Authorization: `Bearer ${tradeOnlyToken}` };
  const readOnlyHeaders = { Authorization: `Bearer ${readOnlyToken}` };

  const httpServer = http.createServer(app);
  await new Promise<void>(resolve => httpServer.listen(0, '127.0.0.1', () => resolve()));
  const addr = httpServer.address() as any;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const brokerCalls: Array<{ method: string; endpoint: string; body: any }> = [];
  let seq = 1;
  let mockBrokerPositions: Array<{ dealId: string; epic: string; direction: 'BUY' | 'SELL'; size: number; level: number; stopLevel?: number | null; profitLevel?: number | null }> = [];
  let mockBrokerWorkingOrders: Array<{ dealId: string; epic: string; direction: 'BUY' | 'SELL'; orderSize: number; orderLevel: number; stopLevel?: number | null; profitLevel?: number | null }> = [];

  const installMockBroker = () => {
    brokerCalls.length = 0;
    mockBrokerPositions = [];
    mockBrokerWorkingOrders = [];
    setMockTransportHook(async req => {
      const parsedBody = typeof req.body === 'string' && req.body.trim() ? JSON.parse(req.body) : req.body;
      brokerCalls.push({ method: req.method, endpoint: req.endpoint, body: parsedBody });

      if (req.method === 'POST' && req.endpoint === '/session') {
        return {
          ok: true,
          status: 200,
          data: { currentAccountId: '199818912450303172' },
          headers: { CST: 'live-cst-review', 'X-SECURITY-TOKEN': 'live-sec-review' },
        };
      }
      if (req.method === 'GET' && req.endpoint === '/accounts') {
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
        return {
          ok: true,
          status: 200,
          data: {
            positions: mockBrokerPositions.map(p => ({
              position: {
                dealId: p.dealId,
                direction: p.direction,
                size: p.size,
                level: p.level,
                stopLevel: p.stopLevel ?? null,
                profitLevel: p.profitLevel ?? null,
              },
              market: { epic: p.epic },
            })),
          },
        };
      }
      if (req.method === 'GET' && req.endpoint.startsWith('/workingorders')) {
        return {
          ok: true,
          status: 200,
          data: {
            workingOrders: mockBrokerWorkingOrders.map(w => ({
              workingOrderData: {
                dealId: w.dealId,
                epic: w.epic,
                direction: w.direction,
                orderSize: w.orderSize,
                orderLevel: w.orderLevel,
                stopLevel: w.stopLevel ?? null,
                profitLevel: w.profitLevel ?? null,
              },
              marketData: { epic: w.epic },
            })),
          },
        };
      }
      if (req.method === 'POST' && req.endpoint === '/positions') {
        const ref = `REF-MKT-${seq++}`;
        const dealId = `DEAL-${ref}`;
        mockBrokerPositions.push({
          dealId,
          epic: parsedBody.epic || 'GOLD',
          direction: parsedBody.direction || 'BUY',
          size: Number(parsedBody.size || 0.05),
          level: 2999.5,
          stopLevel: parsedBody.stopLevel ?? null,
          profitLevel: parsedBody.profitLevel ?? null,
        });
        return { ok: true, status: 200, data: { dealReference: ref } };
      }
      if (req.method === 'POST' && req.endpoint === '/workingorders') {
        const ref = `REF-LMT-${seq++}`;
        const dealId = `DEAL-${ref}`;
        mockBrokerWorkingOrders.push({
          dealId,
          epic: parsedBody.epic || 'GOLD',
          direction: parsedBody.direction || 'BUY',
          orderSize: Number(parsedBody.size || 0.05),
          orderLevel: Number(parsedBody.level || 2980),
          stopLevel: parsedBody.stopLevel ?? null,
          profitLevel: parsedBody.profitLevel ?? null,
        });
        return { ok: true, status: 200, data: { dealReference: ref } };
      }
      if (req.method === 'PUT' && req.endpoint.startsWith('/positions/')) {
        const id = req.endpoint.replace('/positions/', '');
        const p = mockBrokerPositions.find(x => x.dealId === id);
        if (p) {
          if (parsedBody?.stopLevel !== undefined) p.stopLevel = parsedBody.stopLevel;
          if (parsedBody?.profitLevel !== undefined) p.profitLevel = parsedBody.profitLevel;
        }
        return { ok: true, status: 200, data: { dealReference: `REF-MOD-${seq++}` } };
      }
      if (req.method === 'PUT' && req.endpoint.startsWith('/workingorders/')) {
        return { ok: true, status: 200, data: { dealReference: `REF-WOMOD-${seq++}` } };
      }
      if (req.method === 'DELETE' && req.endpoint.startsWith('/positions/')) {
        const id = req.endpoint.replace('/positions/', '');
        mockBrokerPositions = mockBrokerPositions.filter(x => x.dealId !== id);
        return { ok: true, status: 200, data: { dealReference: `REF-CLS-${seq++}` } };
      }
      if (req.method === 'DELETE' && req.endpoint.startsWith('/workingorders/')) {
        const id = req.endpoint.replace('/workingorders/', '');
        mockBrokerWorkingOrders = mockBrokerWorkingOrders.filter(x => x.dealId !== id);
        return { ok: true, status: 200, data: { dealReference: `REF-CXL-${seq++}` } };
      }
      if (req.method === 'GET' && req.endpoint.startsWith('/confirms/')) {
        const ref = req.endpoint.replace('/confirms/', '');
        return {
          ok: true,
          status: 200,
          data: {
            dealStatus: 'ACCEPTED',
            dealReference: ref,
            affectedDeals: [{ dealId: `DEAL-${ref}` }],
            level: 2999.5,
          },
        };
      }
      return { ok: true, status: 200, data: {} };
    });
  };

  const resetFixtures = () => {
    setActiveTestBrokerAdapterForTest(null);
    setShuttingDownForTest(false);
    clearManualRegistriesForTest();
    resetManualTransportAuditStatsForTest();
    resetMockTransportRequestCounter();
    setWorkerLeaderForTest(false, 0, 0);
    setTradingTestStateForTest({ positions: [], clearAutoDealRegistry: true });
    setExecutionFlagsForTest({
      disableStateFileWrite: true,
      globalPaused: true,
      emergencyStop: false,
      botRunning: false,
    });
    setSecurityRuntimeFlagsForTest({ forceProductionAuth: false, forceProductionRuntime: false });
    adapter.setSimulatedAuditFailureForTest(false);
    adapter.setSimulatedSafetyStateFailureForTest(false);

    portfolios[0].apiKey = 'live-api-key';
    portfolios[0].identifier = 'live-user@example.com';
    portfolios[0].password = 'live-secret';
    portfolios[0].accountId = '199818912450303172';
    portfolios[0].cst = 'live-cst-review';
    portfolios[0].securityToken = 'live-sec-review';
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
  const total = 13;

  try {
    // 1. Manual market & limit orders while AUTO is disabled
    installMockBroker();
    resetFixtures();
    const mkt = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: opHeaders,
      body: {
        epic: 'XAUUSD',
        direction: 'BUY',
        orderType: 'MARKET',
        size: 0.05,
        stopLoss: 2985.0,
        takeProfit: 3025.0,
        confirmed: true,
        idempotencyKey: 'sr-1-mkt',
      },
    });
    assert(mkt.status === 200 && mkt.data.success === true, '1a: Manual MARKET order succeeds while AUTO disabled');
    const lmt = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: opHeaders,
      body: {
        epic: 'XAUUSD',
        direction: 'BUY',
        orderType: 'LIMIT',
        size: 0.05,
        limitPrice: 2980.0,
        stopLoss: 2965.0,
        takeProfit: 3015.0,
        confirmed: true,
        idempotencyKey: 'sr-1-lmt',
      },
    });
    assert(lmt.status === 200 && lmt.data.success === true, '1b: Manual LIMIT order succeeds while AUTO disabled');
    console.log('  [PASS] 1/13 Manual MARKET and LIMIT orders succeed with AUTO disabled and worker unset.');
    passed++;

    // 2. Chart-based manual order requires confirmed: true
    const chartUnconf = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: opHeaders,
      body: {
        epic: 'XAUUSD',
        direction: 'SELL',
        orderType: 'LIMIT',
        size: 0.05,
        limitPrice: 3020.0,
        stopLoss: 3035.0,
        confirmed: false,
        idempotencyKey: 'sr-2-unconf',
      },
    });
    assert(chartUnconf.status === 400, '2: Unconfirmed chart order rejected HTTP 400');
    console.log('  [PASS] 2/13 Chart-based manual order enforces explicit confirmed: true.');
    passed++;

    // 3 & 4. Emergency Stop blocks all new exposure & allows authenticated risk-reducing close/cancel/SL-tighten (no reversal!)
    const posDealId = mkt.data.order.dealId;
    const woDealId = lmt.data.order.dealId;

    const panicRes = await httpJson(baseUrl, 'POST', '/api/bot/panic-stop', {
      headers: opHeaders,
      body: { confirmed: true, reason: 'Safety review emergency stop drill' },
    });
    assert(panicRes.status === 200 && panicRes.data.emergencyStop === true, '3a: Emergency stop activated');
    assert(panicRes.data.trackedOpenPositions === 2, `3b: Open positions preserved on Emergency Stop (got ${panicRes.data.trackedOpenPositions})`);

    const callsBeforeBlocked = brokerCalls.length;
    const blockedMkt = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: opHeaders,
      body: {
        epic: 'XAUUSD',
        direction: 'BUY',
        orderType: 'MARKET',
        size: 0.05,
        stopLoss: 2985.0,
        confirmed: true,
        idempotencyKey: 'sr-3-blocked-mkt',
      },
    });
    assert(blockedMkt.status === 403, '3c: New manual market blocked under Emergency Stop');
    const blockedLmt = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: opHeaders,
      body: {
        epic: 'XAUUSD',
        direction: 'SELL',
        orderType: 'LIMIT',
        size: 0.05,
        limitPrice: 3020.0,
        stopLoss: 3035.0,
        confirmed: true,
        idempotencyKey: 'sr-3-blocked-lmt',
      },
    });
    assert(blockedLmt.status === 403, '3d: New manual limit blocked under Emergency Stop');
    const blockedPkg = await httpJson(baseUrl, 'POST', '/api/bot/deploy-package', {
      headers: opHeaders,
      body: { epic: 'XAUUSD', direction: 'BUY', confirmed: true, idempotencyKey: 'sr-3-blocked-pkg' },
    });
    assert(blockedPkg.status === 403, '3e: deploy-package blocked under Emergency Stop');
    const blockedWoMod = await httpJson(baseUrl, 'PUT', `/api/bot/manual-order/${woDealId}`, {
      headers: opHeaders,
      body: { limitPrice: 2975.0, stopLoss: 2960.0, takeProfit: 3015.0, confirmed: true, idempotencyKey: 'sr-3-blocked-womod' },
    });
    assert(blockedWoMod.status === 403, '3f: Working order modify blocked under Emergency Stop');
    const blockedWidenSl = await httpJson(baseUrl, 'PUT', `/api/bot/manual-order/${posDealId}`, {
      headers: opHeaders,
      body: { stopLoss: 2975.0, takeProfit: 3025.0, riskReducing: true, confirmed: true, idempotencyKey: 'sr-3-widen-sl' },
    });
    assert(blockedWidenSl.status === 403, '3g: Loosening SL blocked even with riskReducing: true');
    assert(brokerCalls.length === callsBeforeBlocked, '3h: Zero broker HTTP calls made by blocked exposure requests');
    console.log('  [PASS] 3/13 Emergency Stop blocks all new exposure, working-order modifies, and SL widening.');
    passed++;

    // Test 4: Risk-reducing actions allowed during Emergency Stop + cannot reverse/increase exposure
    const tightenSl = await httpJson(baseUrl, 'PUT', `/api/bot/manual-order/${posDealId}`, {
      headers: opHeaders,
      body: { stopLoss: 2992.0, takeProfit: 3025.0, riskReducing: true, confirmed: true, idempotencyKey: 'sr-4-tighten-sl' },
    });
    assert(tightenSl.status === 200 && tightenSl.data.success === true, '4a: SL tightening permitted during Emergency Stop');

    const closeStartCalls = brokerCalls.length;
    const closePosRes = await httpJson(baseUrl, 'DELETE', `/api/bot/positions/${posDealId}`, {
      headers: opHeaders,
      body: { confirmed: true, riskReducing: true, idempotencyKey: 'sr-4-close-pos' },
    });
    assert(closePosRes.status === 200 && closePosRes.data.riskReducing === true, '4b: Closing existing position permitted during Emergency Stop');
    const closeSubCalls = brokerCalls.slice(closeStartCalls);
    assert(
      closeSubCalls.some(c => c.method === 'DELETE' && c.endpoint === `/positions/${posDealId}`) &&
        !closeSubCalls.some(c => c.method === 'POST'),
      '4c: Position close uses DELETE /positions/{dealId} exclusively and NEVER sends POST /positions (no reversal possible)'
    );

    const cancelWoRes = await httpJson(baseUrl, 'DELETE', `/api/bot/positions/${woDealId}`, {
      headers: opHeaders,
      body: { confirmed: true, riskReducing: true, idempotencyKey: 'sr-4-cancel-wo' },
    });
    assert(cancelWoRes.status === 200 && cancelWoRes.data.success === true, '4d: Cancelling working order permitted during Emergency Stop');

    const closeMissing = await httpJson(baseUrl, 'DELETE', '/api/bot/positions/NON_EXISTENT_DEAL', {
      headers: opHeaders,
      body: { confirmed: true, riskReducing: true, idempotencyKey: 'sr-4-missing' },
    });
    assert(closeMissing.status === 404, `4e: Closing non-existent deal returns 404 (got ${closeMissing.status})`);

    // Direct body-injection guard on DELETE /positions
    let delBodyErr = '';
    try {
      await manualCapitalFetch(
        portfolios[0],
        '/positions/DEAL-XYZ',
        { method: 'DELETE', body: JSON.stringify({ direction: 'SELL', size: 5 }) },
        { origin: 'MANUAL', explicitUserConfirmation: true, riskReducingAction: true, intentId: 'sr-4-body-guard' }
      );
    } catch (e: any) {
      delBodyErr = e?.message || String(e);
    }
    assert(delBodyErr.includes('CLOSE_BODY_FORBIDDEN'), '4f: DELETE /positions refuses non-empty request body');

    // Direction mismatch safeguard on brokerClosePosition
    mockBrokerPositions.push({ dealId: 'POS-DIR-CHECK', epic: 'GOLD', direction: 'BUY', size: 0.05, level: 3000 });
    const callsBeforeMismatch = brokerCalls.length;
    const mismatchOk = await brokerClosePosition('XAUUSD', 'POS-DIR-CHECK', 'intent-sr-4-mismatch', {
      origin: 'MANUAL',
      direction: 'SELL',
      explicitUserConfirmation: true,
    });
    assert(
      mismatchOk === false && !brokerCalls.slice(callsBeforeMismatch).some(c => c.method === 'DELETE'),
      '4g: Direction mismatch aborts close before sending DELETE'
    );
    console.log('  [PASS] 4/13 Authenticated risk-reducing close/cancel/SL-tighten work safely during Emergency Stop without reversal risk.');
    passed++;

    // 5. Emergency Stop persistence across restarts + missing/corrupted state fail-safe
    setExecutionFlagsForTest({ disableStateFileWrite: false, emergencyStop: false, globalPaused: true, botRunning: false });
    fs.writeFileSync(
      tempStateFile,
      JSON.stringify({ emergencyStop: true, globalPaused: true, botRunning: false })
    );
    const r1 = reloadPersistentStateForTest();
    assert(r1.emergencyStop === true && r1.safetyPersistenceDegraded === false, '5a: Restart preserves persisted emergencyStop=true');

    // Missing file -> fails safe to true
    fs.unlinkSync(tempStateFile);
    const rMissing = reloadPersistentStateForTest();
    assert(rMissing.emergencyStop === true && rMissing.safetyPersistenceDegraded === true, '5b: Missing state file fails safe to emergencyStop=true');

    // Corrupted JSON -> fails safe to true
    fs.writeFileSync(tempStateFile, '{corrupted json!!!');
    const rCorrupt = reloadPersistentStateForTest();
    assert(rCorrupt.emergencyStop === true && rCorrupt.safetyPersistenceDegraded === true, '5c: Corrupted state file fails safe to emergencyStop=true');

    // Invalid field type -> fails safe to true
    fs.writeFileSync(tempStateFile, JSON.stringify({ emergencyStop: 'false', globalPaused: true }));
    const rInvalid = reloadPersistentStateForTest();
    assert(rInvalid.emergencyStop === true && rInvalid.safetyPersistenceDegraded === true, '5d: Non-boolean emergencyStop fails safe to true');

    // Firestore durable emergencyStop=true overrides local file false on Cloud Run startup hydration
    fs.writeFileSync(tempStateFile, JSON.stringify({ emergencyStop: false, globalPaused: true, botRunning: false }));
    reloadPersistentStateForTest();
    await adapter.saveSafetyControlState({
      emergencyStop: true,
      globalPaused: true,
      updatedAtMs: Date.now(),
      updatedAt: new Date().toISOString(),
      reason: 'Persisted emergency stop test',
    });
    const hyd = await hydrateSafetyControlState();
    assert(hyd.emergencyStop === true && hyd.source === 'firestore', '5e: Durable Firestore emergencyStop=true overrides local false on restart');

    // global-pause & toggle CANNOT clear emergencyStop
    const gpAttempt = await httpJson(baseUrl, 'POST', '/api/bot/global-pause', {
      headers: opHeaders,
      body: { paused: false },
    });
    assert(gpAttempt.status === 403 && gpAttempt.data.code === 'EMERGENCY_STOP_ACTIVE', '5f: global-pause cannot bypass Emergency Stop');
    const toggleAttempt = await httpJson(baseUrl, 'POST', '/api/bot/toggle', {
      headers: opHeaders,
      body: { running: true },
    });
    assert(toggleAttempt.status === 403 && toggleAttempt.data.code === 'EMERGENCY_STOP_ACTIVE', '5g: toggle cannot bypass Emergency Stop');

    // Persisted false is also preserved when explicitly saved false
    fs.writeFileSync(tempStateFile, JSON.stringify({ emergencyStop: false, globalPaused: true, botRunning: false }));
    const rFalse = reloadPersistentStateForTest();
    assert(rFalse.emergencyStop === false && rFalse.safetyPersistenceDegraded === false, '5h: Explicit persisted emergencyStop=false preserved cleanly');
    console.log('  [PASS] 5/13 Emergency Stop persistence across restarts, missing/corrupt fail-safe, and bypass blocks verified.');
    passed++;

    // 6. Emergency Stop release requires authenticated authorized operator, CSRF/origin, confirmed: true, and keeps AUTO disabled
    resetFixtures();
    setExecutionFlagsForTest({ emergencyStop: true, globalPaused: true, botRunning: false });
    setSecurityRuntimeFlagsForTest({ forceProductionAuth: true, forceProductionRuntime: false });

    const relUnauth = await httpJson(baseUrl, 'POST', '/api/bot/resume-emergency', {
      body: { confirmed: true },
    });
    assert(relUnauth.status === 401, `6a: Unauthenticated release rejected 401 (got ${relUnauth.status}: ${JSON.stringify(relUnauth.data)})`);

    const relNoPerm = await httpJson(baseUrl, 'POST', '/api/bot/resume-emergency', {
      headers: tradeOnlyHeaders,
      body: { confirmed: true },
    });
    assert(relNoPerm.status === 403, `6b: Trader without emergency_release permission rejected 403 (got ${relNoPerm.status})`);

    const relCookieNoCsrf = await httpJson(baseUrl, 'POST', '/api/bot/resume-emergency', {
      headers: { Cookie: `cr_session=${operatorToken}`, Origin: baseUrl },
      body: { confirmed: true },
    });
    assert(
      relCookieNoCsrf.status === 403 && relCookieNoCsrf.data.code === 'CSRF_COOKIE_VALIDATION_FAILED',
      `6c: Cookie release without X-Requested-With rejected 403 (got ${relCookieNoCsrf.status}: ${JSON.stringify(relCookieNoCsrf.data)})`
    );

    const relNoConf = await httpJson(baseUrl, 'POST', '/api/bot/resume-emergency', {
      headers: opHeaders,
      body: { confirmed: false },
    });
    assert(relNoConf.status === 400, '6d: Release without confirmed: true rejected 400');

    const relOk = await httpJson(baseUrl, 'POST', '/api/bot/resume-emergency', {
      headers: {
        Cookie: `cr_session=${operatorToken}`,
        Origin: baseUrl,
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: { confirmed: true, reason: 'Verified operator release' },
    });
    assert(relOk.status === 200 && relOk.data.emergencyStop === false, '6e: Authorized operator release succeeded');
    assert(relOk.data.globalPaused === true && relOk.data.running === false, '6f: globalPaused & botRunning remain AUTO-disabled');
    for (const ep of ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'] as const) {
      assert(symbolsState[ep].config.autoMode === false, `6g: ${ep} remains MANUAL after Emergency Stop release`);
    }
    console.log('  [PASS] 6/13 Emergency Stop release strictly enforces operator authorization, CSRF, confirmation, and preserves AUTO=off.');
    passed++;

    // 7. Spoofing client origin/explicitUserConfirmation rejected + server grant required in prod + duplicate/validation guards
    resetFixtures();
    setSecurityRuntimeFlagsForTest({ forceProductionAuth: true, forceProductionRuntime: true });

    const spoofNoAuth = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      body: {
        epic: 'XAUUSD',
        direction: 'BUY',
        orderType: 'MARKET',
        size: 0.05,
        stopLoss: 2985.0,
        origin: 'MANUAL',
        explicitUserConfirmation: true,
        confirmed: true,
        idempotencyKey: 'sr-7-spoof-unauth',
      },
    });
    assert(spoofNoAuth.status === 401, '7a: Client-supplied origin=MANUAL + explicitUserConfirmation=true cannot bypass authentication');

    const spoofReadOnly = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: readOnlyHeaders,
      body: {
        epic: 'XAUUSD',
        direction: 'BUY',
        orderType: 'MARKET',
        size: 0.05,
        stopLoss: 2985.0,
        origin: 'MANUAL',
        explicitUserConfirmation: true,
        confirmed: true,
        idempotencyKey: 'sr-7-spoof-readonly',
      },
    });
    assert(spoofReadOnly.status === 403, '7b: Read-only session rejected from placing manual order');

    const spoofBadOrigin = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: { ...opHeaders, Origin: 'https://evil-attacker.example' },
      body: {
        epic: 'XAUUSD',
        direction: 'BUY',
        orderType: 'MARKET',
        size: 0.05,
        stopLoss: 2985.0,
        confirmed: true,
        idempotencyKey: 'sr-7-spoof-origin',
      },
    });
    assert(spoofBadOrigin.status === 403 && spoofBadOrigin.data.code === 'CSRF_ORIGIN_FORBIDDEN', '7c: Disallowed CSRF Origin rejected');

    let missingGrantErr = '';
    try {
      await manualCapitalFetch(
        portfolios[0],
        '/positions',
        { method: 'POST', body: JSON.stringify({ epic: 'GOLD' }) },
        { origin: 'MANUAL', explicitUserConfirmation: true, intentId: 'sr-7-no-grant' }
      );
    } catch (e: any) {
      missingGrantErr = e?.message || String(e);
    }
    assert(
      missingGrantErr.includes('MANUAL_SERVER_AUTHORIZATION_REQUIRED'),
      `7d: Direct manualCapitalFetch without ServerManualExecutionGrant rejected in production runtime (got: ${missingGrantErr})`
    );

    // Duplicate idempotencyKey test in production mode
    const dupCallsBefore = brokerCalls.length;
    const firstOrder = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: opHeaders,
      body: {
        epic: 'XAUUSD',
        direction: 'BUY',
        orderType: 'MARKET',
        size: 0.05,
        stopLoss: 2985.0,
        confirmed: true,
        idempotencyKey: 'sr-7-dup-key',
      },
    });
    const dupOrder = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: opHeaders,
      body: {
        epic: 'XAUUSD',
        direction: 'BUY',
        orderType: 'MARKET',
        size: 0.05,
        stopLoss: 2985.0,
        confirmed: true,
        idempotencyKey: 'sr-7-dup-key',
      },
    });
    const postMktCount = brokerCalls.slice(dupCallsBefore).filter(c => c.method === 'POST' && c.endpoint === '/positions').length;
    assert(
      firstOrder.status === 200 && dupOrder.status === 200 && dupOrder.data.deduplicated === true && postMktCount === 1,
      `7e: Duplicate submission returns cached response with only 1 broker POST (first=${firstOrder.status}:${JSON.stringify(firstOrder.data)}, dup=${dupOrder.status}:${JSON.stringify(dupOrder.data)}, postMktCount=${postMktCount})`
    );

    // Validation checks
    const badQty = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: opHeaders,
      body: { epic: 'XAUUSD', direction: 'BUY', orderType: 'MARKET', size: 0.001, stopLoss: 2985.0, confirmed: true, idempotencyKey: 'sr-7-bad-qty' },
    });
    assert(badQty.status === 400, '7f: Sub-minimum quantity rejected 400');
    const badSl = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: opHeaders,
      body: { epic: 'XAUUSD', direction: 'BUY', orderType: 'MARKET', size: 0.05, stopLoss: 3005.0, confirmed: true, idempotencyKey: 'sr-7-bad-sl' },
    });
    assert(badSl.status === 400, '7g: Invalid SL side rejected 400');
    const auditLogs = await adapter.listOperatorAuditLogs(20);
    assert(auditLogs.some(a => a.outcome === 'EXECUTED' && a.action === 'MANUAL_MARKET_ORDER'), '7h: Durable server-side audit log persisted');
    console.log('  [PASS] 7/13 Authorization spoofing blocked, ServerManualExecutionGrant enforced, deduplication & validation verified.');
    passed++;

    // 8. Production fail-closed idempotency & audit vs isolated preview fallback
    resetFixtures();
    setSecurityRuntimeFlagsForTest({ forceProductionAuth: true, forceProductionRuntime: true });

    // 8a: Production fails closed when audit log fails to persist
    adapter.setSimulatedAuditFailureForTest(true);
    const prodCallsBeforeAuditFail = brokerCalls.length;
    const prodAuditFailRes = await httpJson(baseUrl, 'POST', '/api/bot/manual-order', {
      headers: opHeaders,
      body: {
        epic: 'XAUUSD',
        direction: 'BUY',
        orderType: 'MARKET',
        size: 0.05,
        stopLoss: 2985.0,
        confirmed: true,
        idempotencyKey: 'sr-8-audit-fail',
      },
    });
    assert(
      prodAuditFailRes.status === 503 && prodAuditFailRes.data.code === 'AUDIT_LOG_PERSISTENCE_FAILED',
      `8a: Production fails closed 503 when audit log cannot persist (got ${prodAuditFailRes.status}: ${JSON.stringify(prodAuditFailRes.data)})`
    );
    assert(brokerCalls.length === prodCallsBeforeAuditFail, '8b: Zero broker calls when production audit fails');
    adapter.setSimulatedAuditFailureForTest(false);

    // 8c: Production fails closed when Firestore claimExecutionIntent returns PERMISSION_DENIED (no RAM fallback!)
    const prodPermDeniedAdapter = new InProcessTestStoreAdapter();
    prodPermDeniedAdapter.claimExecutionIntent = async () => ({
      claimed: false,
      reason: 'FIRESTORE_INTENT_ERROR_FAIL_CLOSED: 7 PERMISSION_DENIED: Missing permissions',
    }) as any;
    securityStore.setAdapterForTest(prodPermDeniedAdapter);
    const prodClaimFail = await manualCapitalExecutionService.claimManualIntent({
      intentId: 'sr-8-prod-perm-denied',
      epic: 'XAUUSD',
      waveId: 'manual',
      leg: 'MANUAL',
      direction: 'BUY',
      intendedPrice: 3000,
      intendedSize: 0.05,
      intendedOrderType: 'MARKET',
    });
    assert(prodClaimFail.claimed === false, `8c: Production refuses RAM idempotency fallback on Firestore PERMISSION_DENIED (got ${JSON.stringify(prodClaimFail)})`);

    // 8d: Production fails closed when saving safety release fails
    securityStore.setAdapterForTest(adapter);
    setExecutionFlagsForTest({ emergencyStop: true, globalPaused: true, botRunning: false });
    adapter.setSimulatedSafetyStateFailureForTest(true);
    const prodRelFail = await httpJson(baseUrl, 'POST', '/api/bot/resume-emergency', {
      headers: opHeaders,
      body: { confirmed: true },
    });
    assert(
      prodRelFail.status === 503 && prodRelFail.data.code === 'SAFETY_STATE_PERSISTENCE_FAILED' && prodRelFail.data.emergencyStop === true,
      `8d: Production resume-emergency fails closed 503 on safety persistence error (got ${prodRelFail.status}: ${JSON.stringify(prodRelFail.data)})`
    );
    adapter.setSimulatedSafetyStateFailureForTest(false);

    // 8e: Isolated Preview cleanly allows RAM fallback on PERMISSION_DENIED
    setSecurityRuntimeFlagsForTest({ forceProductionAuth: false, forceProductionRuntime: false });
    securityStore.setAdapterForTest(prodPermDeniedAdapter);
    const previewClaimOk = await manualCapitalExecutionService.claimManualIntent({
      intentId: 'sr-8-preview-perm-denied',
      epic: 'XAUUSD',
      waveId: 'manual',
      leg: 'MANUAL',
      direction: 'BUY',
      intendedPrice: 3000,
      intendedSize: 0.05,
      intendedOrderType: 'MARKET',
    });
    assert(previewClaimOk.claimed === true, '8e: Isolated preview allows RAM idempotency fallback when Firestore rejects preview');
    securityStore.setAdapterForTest(adapter);
    console.log('  [PASS] 8/13 Production fails closed without RAM fallback; isolated preview fallback stays strictly scoped.');
    passed++;

    // 9. Global resume routes persist before resuming; pause remains risk-reducing on persistence failure
    const seedSafetyRecord = async (paused: boolean) => {
      const seeded = await adapter.saveSafetyControlState({
        emergencyStop: false,
        globalPaused: paused,
        updatedAtMs: Date.now(),
        updatedAt: new Date().toISOString(),
        reason: 'Manual safety route regression baseline',
      });
      assert(seeded.ok, '9: Durable safety baseline seeded in isolated test adapter');
    };
    const assertAllManual = (label: string) => {
      for (const ep of ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'] as const) {
        assert(symbolsState[ep].config.autoMode === false, `${label}: ${ep} remains MANUAL`);
      }
    };

    // 9a: global-pause resume fails closed when durable persistence fails
    resetFixtures();
    setSecurityRuntimeFlagsForTest({ forceProductionAuth: true, forceProductionRuntime: true });
    await seedSafetyRecord(true);
    adapter.setSimulatedSafetyStateFailureForTest(true);
    const gpFailCallsBefore = brokerCalls.length;
    const gpFail = await httpJson(baseUrl, 'POST', '/api/bot/global-pause', {
      headers: opHeaders,
      body: { paused: false },
    });
    assert(
      gpFail.status === 503 && gpFail.data.code === 'SAFETY_STATE_PERSISTENCE_FAILED',
      `9a: global-pause resume fails closed with 503 (got ${gpFail.status}: ${JSON.stringify(gpFail.data)})`
    );
    const gpFailRuntime = getTradingTestSnapshotForTest();
    assert(gpFailRuntime.globalPaused === true && gpFailRuntime.botRunning === false &&
      gpFailRuntime.safetyPersistenceDegraded === true,
      '9a: Failed global-pause resume leaves runtime paused and marks persistence degraded');
    adapter.setSimulatedSafetyStateFailureForTest(false);
    const gpFailDurable = await adapter.getSafetyControlState();
    assert(gpFailDurable.ok && gpFailDurable.exists && gpFailDurable.data?.globalPaused === true,
      '9a: Failed global-pause resume leaves durable pause record unchanged');
    assert(brokerCalls.length === gpFailCallsBefore, '9a: Failed global-pause resume makes no broker calls');
    assertAllManual('9a');

    // 9b: global-pause resume succeeds only after durable state is saved
    resetFixtures();
    setSecurityRuntimeFlagsForTest({ forceProductionAuth: true, forceProductionRuntime: true });
    await seedSafetyRecord(true);
    const gpOkCallsBefore = brokerCalls.length;
    const gpOk = await httpJson(baseUrl, 'POST', '/api/bot/global-pause', {
      headers: opHeaders,
      body: { paused: false },
    });
    assert(gpOk.status === 200 && gpOk.data.globalPaused === false && gpOk.data.running === true,
      `9b: global-pause resume succeeds after durable save (got ${gpOk.status}: ${JSON.stringify(gpOk.data)})`);
    const gpOkRuntime = getTradingTestSnapshotForTest();
    assert(gpOkRuntime.globalPaused === false && gpOkRuntime.botRunning === true &&
      gpOkRuntime.safetyPersistenceDegraded === false,
      '9b: Successful global-pause resume updates runtime flags cleanly');
    const gpOkDurable = await adapter.getSafetyControlState();
    assert(gpOkDurable.ok && gpOkDurable.exists && gpOkDurable.data?.globalPaused === false,
      '9b: Successful global-pause resume is reflected in durable state');
    assert(brokerCalls.length === gpOkCallsBefore, '9b: Resume with all instruments MANUAL makes no broker calls');
    assertAllManual('9b');

    // 9c: bot-toggle resume fails closed when durable persistence fails
    resetFixtures();
    setSecurityRuntimeFlagsForTest({ forceProductionAuth: true, forceProductionRuntime: true });
    await seedSafetyRecord(true);
    adapter.setSimulatedSafetyStateFailureForTest(true);
    const toggleFailCallsBefore = brokerCalls.length;
    const toggleFail = await httpJson(baseUrl, 'POST', '/api/bot/toggle', {
      headers: opHeaders,
      body: { running: true },
    });
    assert(
      toggleFail.status === 503 && toggleFail.data.code === 'SAFETY_STATE_PERSISTENCE_FAILED',
      `9c: bot-toggle resume fails closed with 503 (got ${toggleFail.status}: ${JSON.stringify(toggleFail.data)})`
    );
    const toggleFailRuntime = getTradingTestSnapshotForTest();
    assert(toggleFailRuntime.globalPaused === true && toggleFailRuntime.botRunning === false &&
      toggleFailRuntime.safetyPersistenceDegraded === true,
      '9c: Failed bot-toggle resume leaves runtime paused and marks persistence degraded');
    adapter.setSimulatedSafetyStateFailureForTest(false);
    const toggleFailDurable = await adapter.getSafetyControlState();
    assert(toggleFailDurable.ok && toggleFailDurable.exists && toggleFailDurable.data?.globalPaused === true,
      '9c: Failed bot-toggle resume leaves durable pause record unchanged');
    assert(brokerCalls.length === toggleFailCallsBefore, '9c: Failed bot-toggle resume makes no broker calls');
    assertAllManual('9c');

    // 9d: bot-toggle resume succeeds after durable state is saved
    resetFixtures();
    setSecurityRuntimeFlagsForTest({ forceProductionAuth: true, forceProductionRuntime: true });
    await seedSafetyRecord(true);
    const toggleOkCallsBefore = brokerCalls.length;
    const toggleOk = await httpJson(baseUrl, 'POST', '/api/bot/toggle', {
      headers: opHeaders,
      body: { running: true },
    });
    assert(toggleOk.status === 200 && toggleOk.data.globalPaused === false && toggleOk.data.running === true,
      `9d: bot-toggle resume succeeds after durable save (got ${toggleOk.status}: ${JSON.stringify(toggleOk.data)})`);
    const toggleOkRuntime = getTradingTestSnapshotForTest();
    assert(toggleOkRuntime.globalPaused === false && toggleOkRuntime.botRunning === true &&
      toggleOkRuntime.safetyPersistenceDegraded === false,
      '9d: Successful bot-toggle resume updates runtime flags cleanly');
    const toggleOkDurable = await adapter.getSafetyControlState();
    assert(toggleOkDurable.ok && toggleOkDurable.exists && toggleOkDurable.data?.globalPaused === false,
      '9d: Successful bot-toggle resume is reflected in durable state');
    assert(brokerCalls.length === toggleOkCallsBefore, '9d: Resume with all instruments MANUAL makes no broker calls');
    assertAllManual('9d');

    // 9e: bot-toggle pause takes effect immediately even when durable persistence fails
    resetFixtures();
    setSecurityRuntimeFlagsForTest({ forceProductionAuth: true, forceProductionRuntime: true });
    setExecutionFlagsForTest({ emergencyStop: false, globalPaused: false, botRunning: true });
    await seedSafetyRecord(false);
    adapter.setSimulatedSafetyStateFailureForTest(true);
    const pauseFailCallsBefore = brokerCalls.length;
    const pauseFail = await httpJson(baseUrl, 'POST', '/api/bot/toggle', {
      headers: opHeaders,
      body: { running: false },
    });
    assert(pauseFail.status === 503 &&
      pauseFail.data.code === 'SAFETY_STATE_PERSISTENCE_FAILED' &&
      pauseFail.data.globalPaused === true && pauseFail.data.running === false,
      `9e: bot-toggle pause remains effective and reports persistence failure (got ${pauseFail.status}: ${JSON.stringify(pauseFail.data)})`);
    const pauseFailRuntime = getTradingTestSnapshotForTest();
    assert(pauseFailRuntime.globalPaused === true && pauseFailRuntime.botRunning === false &&
      pauseFailRuntime.safetyPersistenceDegraded === true,
      '9e: Failed pause persistence leaves runtime paused and marks persistence degraded');
    adapter.setSimulatedSafetyStateFailureForTest(false);
    const pauseFailDurable = await adapter.getSafetyControlState();
    assert(pauseFailDurable.ok && pauseFailDurable.exists && pauseFailDurable.data?.globalPaused === false,
      '9e: Simulated failed pause write does not falsely claim durable pause was saved');
    assert(brokerCalls.length === pauseFailCallsBefore, '9e: Pause path makes no broker calls');
    assertAllManual('9e');
    console.log('  [PASS] 9/13 Both resume routes fail closed on persistence errors; successful resumes persist first; pause remains risk-reducing.');
    passed++;

    // 9. Autonomous execution disabled
    resetFixtures();
    assert(isTradingWorkerEnabled() === false, '9a: ENABLE_TRADING_WORKER remains unset');
    assert(tradingWorkerIntervalId === null, '9b: Background worker loop not started');
    assert((await securityStore.getWorkerLeaseRecord()) === null, '9c: Zero worker leases acquired');
    assert(authorizeAutonomousExecution('XAUUSD', 1, 'w1', 'AUTO', 'BUY 1').authorized === false, '9d: Autonomous execution blocked');
    let autoFetchErr = '';
    try {
      await capitalFetch(portfolios[0], '/positions', { method: 'POST', body: '{}' }, { intentId: 'intent-XAUUSD-w1-LEG1' });
    } catch (e: any) {
      autoFetchErr = e?.message || String(e);
    }
    assert(autoFetchErr.includes('TRADING_WORKER_DISABLED'), '9e: Autonomous transport permanently disabled');
    assert(Object.keys(getTradingTestSnapshotForTest().autoDealRegistry).length === 0, '9f: Zero autonomous deals registered');
    console.log('  [PASS] 10/13 Autonomous trading remains completely disabled with zero worker leases.');
    passed++;

    // 10. Read-only transport preserved & zero real broker requests
    let roErr = '';
    try {
      await readOnlyCapitalFetch(portfolios[0], '/positions', { method: 'POST', body: '{}' });
    } catch (e: any) {
      roErr = e?.message || String(e);
    }
    assert(roErr.includes('READ_ONLY_TRANSPORT_BLOCKED'), '10a: readOnlyCapitalFetch continues rejecting mutations');
    assert(externalNetworkAttempts === 0, `10b: Zero external Capital.com network requests (got ${externalNetworkAttempts}: ${externalUrls.join(', ')})`);
    console.log('  [PASS] 11/13 readOnlyCapitalFetch integrity preserved and zero real broker requests executed.');
    passed++;

    // 11. /api/bot/global-pause fail-closed persistence, authorization/CSRF/audit enforcement, and pause preservation
    resetFixtures();
    installMockBroker();
    setExecutionFlagsForTest({ emergencyStop: false, globalPaused: true, botRunning: false, disableStateFileWrite: true });
    setSecurityRuntimeFlagsForTest({ forceProductionAuth: true, forceProductionRuntime: true });
    await adapter.saveSafetyControlState({
      emergencyStop: false,
      globalPaused: true,
      updatedAtMs: Date.now(),
      updatedAt: new Date().toISOString(),
      reason: 'Initial paused baseline',
    });

    // 11a: Unauthenticated, unauthorized role, CSRF origin/cookie, and fail-closed audit enforcement
    const gpUnauth = await httpJson(baseUrl, 'POST', '/api/bot/global-pause', {
      body: { paused: false },
    });
    assert(gpUnauth.status === 401, `11a: Unauthenticated global-pause rejected 401 (got ${gpUnauth.status})`);

    const gpNoPerm = await httpJson(baseUrl, 'POST', '/api/bot/global-pause', {
      headers: readOnlyHeaders,
      body: { paused: false },
    });
    assert(gpNoPerm.status === 403 && gpNoPerm.data.code === 'OPERATOR_AUTHORIZATION_REQUIRED', `11b: Read-only role rejected 403 (got ${gpNoPerm.status})`);

    const gpCookieNoCsrf = await httpJson(baseUrl, 'POST', '/api/bot/global-pause', {
      headers: { Cookie: `cr_session=${operatorToken}`, Origin: baseUrl },
      body: { paused: false },
    });
    assert(gpCookieNoCsrf.status === 403 && gpCookieNoCsrf.data.code === 'CSRF_COOKIE_VALIDATION_FAILED', `11c: Cookie mutation without CSRF header rejected 403 (got ${gpCookieNoCsrf.status})`);

    const gpBadOrigin = await httpJson(baseUrl, 'POST', '/api/bot/global-pause', {
      headers: { ...opHeaders, Origin: 'https://evil-attacker.example' },
      body: { paused: false },
    });
    assert(gpBadOrigin.status === 403 && gpBadOrigin.data.code === 'CSRF_ORIGIN_FORBIDDEN', `11d: Disallowed Origin rejected 403 (got ${gpBadOrigin.status})`);

    adapter.setSimulatedAuditFailureForTest(true);
    const gpAuditFail = await httpJson(baseUrl, 'POST', '/api/bot/global-pause', {
      headers: opHeaders,
      body: { paused: false },
    });
    assert(
      gpAuditFail.status === 503 && gpAuditFail.data.code === 'AUDIT_LOG_PERSISTENCE_FAILED',
      `11e: Production audit failure blocks global-pause with 503 (got ${gpAuditFail.status})`
    );
    assert(getTradingTestSnapshotForTest().globalPaused === true && getTradingTestSnapshotForTest().botRunning === false, '11f: Audit failure leaves execution paused');
    adapter.setSimulatedAuditFailureForTest(false);

    // 11g: Failed Firestore safety persistence returns HTTP 503, keeps globalPaused=true & botRunning=false, and does not reconcile/resume
    const brokerCallsBeforeFail = brokerCalls.length;
    const logIdsBeforeFail = new Set(getTradingTestSnapshotForTest().logs.map((l: any) => l.id));
    symbolsState.XAUUSD.trend = 1;
    symbolsState.XAUUSD.buy1Stop = 12345.67;
    adapter.setSimulatedSafetyStateFailureForTest(true);
    const gpPersistFail = await httpJson(baseUrl, 'POST', '/api/bot/global-pause', {
      headers: opHeaders,
      body: { paused: false },
    });
    adapter.setSimulatedSafetyStateFailureForTest(false);
    const snapAfterFail = getTradingTestSnapshotForTest();
    const durableAfterFail = await adapter.getSafetyControlState();
    const logsAfterFail = snapAfterFail.logs.filter((l: any) => !logIdsBeforeFail.has(l.id));
    assert(
      gpPersistFail.status === 503 &&
        gpPersistFail.data.code === 'SAFETY_STATE_PERSISTENCE_FAILED' &&
        gpPersistFail.data.globalPaused === true &&
        gpPersistFail.data.running === false,
      `11g: Failed persistence must return HTTP 503 SAFETY_STATE_PERSISTENCE_FAILED (got ${gpPersistFail.status}: ${JSON.stringify(gpPersistFail.data)})`
    );
    assert(snapAfterFail.globalPaused === true && snapAfterFail.botRunning === false, '11h: In-memory globalPaused=true & botRunning=false preserved on failure');
    assert(durableAfterFail.ok && durableAfterFail.exists && durableAfterFail.data?.globalPaused === true, '11i: Stored durable safety state remains globalPaused=true');
    assert(symbolsState.XAUUSD.buy1Stop === 12345.67, '11j-sentinel: Resume reconciliation must NOT run when persistence fails');
    assert(!logsAfterFail.some((l: any) => String(l.message || '').includes('[GLOBAL EXECUTION RESUMED]')), '11j: Failed release must NOT log or trigger autonomous execution resume');
    assert(authorizeAutonomousExecution('XAUUSD', 1, 'w-gp-fail', 'AUTO', 'BUY 1').authorized === false, '11k: Autonomous execution remains blocked on failed persistence');
    assert(brokerCalls.length === brokerCallsBeforeFail, '11l: Zero broker evaluations/calls triggered on failed persistence');
    const gpAuditsAfterFail = await adapter.listOperatorAuditLogs(10);
    assert(
      gpAuditsAfterFail.some(a => a.endpoint === '/api/bot/global-pause' && a.outcome === 'FAILED'),
      '11m: Failed global-pause release persisted FAILED operator audit entry'
    );

    // 11n: Successful Firestore persistence permits global-pause release
    const gpPersistOk = await httpJson(baseUrl, 'POST', '/api/bot/global-pause', {
      headers: opHeaders,
      body: { paused: false },
    });
    const snapAfterOk = getTradingTestSnapshotForTest();
    const durableAfterOk = await adapter.getSafetyControlState();
    assert(
      gpPersistOk.status === 200 && gpPersistOk.data.globalPaused === false && gpPersistOk.data.running === true,
      `11n: Successful persistence permits global-pause release (got ${gpPersistOk.status}: ${JSON.stringify(gpPersistOk.data)})`
    );
    assert(snapAfterOk.globalPaused === false && snapAfterOk.botRunning === true, '11o: In-memory flags updated after durable save succeeded');
    assert(durableAfterOk.ok && durableAfterOk.exists && durableAfterOk.data?.globalPaused === false, '11p: Durable safety state recorded globalPaused=false');
    assert(symbolsState.XAUUSD.buy1Stop !== 12345.67, '11p-reconcile: Resume reconciliation runs only after successful persistence');
    for (const ep of ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'] as const) {
      assert(symbolsState[ep].config.autoMode === false, `11q: ${ep} remains MANUAL after global-pause release`);
    }

    // 11r: Pause request (paused: true) still works and preserves per-instrument AUTO/MANUAL settings (and fails safe even if Firestore write fails)
    symbolsState.US100.config.autoMode = true;
    try {
      const gpPauseRes = await httpJson(baseUrl, 'POST', '/api/bot/global-pause', {
        headers: opHeaders,
        body: { paused: true },
      });
      const snapAfterPause = getTradingTestSnapshotForTest();
      const durableAfterPause = await adapter.getSafetyControlState();
      assert(
        gpPauseRes.status === 200 && gpPauseRes.data.globalPaused === true && gpPauseRes.data.running === false,
        `11r: Pause request paused: true succeeded (got ${gpPauseRes.status})`
      );
      assert(snapAfterPause.globalPaused === true && snapAfterPause.botRunning === false, '11s: Execution paused in memory');
      assert(durableAfterPause.ok && durableAfterPause.exists && durableAfterPause.data?.globalPaused === true, '11t: Durable safety state updated to globalPaused=true');
      assert(symbolsState.US100.config.autoMode === true, '11u: Per-instrument AUTO setting preserved across global pause');
      for (const ep of ['XAUUSD', 'ETHUSD', 'BTCUSD', 'USOIL'] as const) {
        assert(symbolsState[ep].config.autoMode === false, `11v: Per-instrument MANUAL setting preserved on ${ep}`);
      }

      // Pause must still succeed immediately in memory even if Firestore safety write fails (and never trigger resume reconciliation)
      setExecutionFlagsForTest({ emergencyStop: false, globalPaused: false, botRunning: true, disableStateFileWrite: true });
      const logIdsBeforeDegradedPause = new Set(getTradingTestSnapshotForTest().logs.map((l: any) => l.id));
      adapter.setSimulatedSafetyStateFailureForTest(true);
      const gpPauseDegraded = await httpJson(baseUrl, 'POST', '/api/bot/global-pause', {
        headers: opHeaders,
        body: { paused: true },
      });
      const logsAfterDegradedPause = getTradingTestSnapshotForTest().logs.filter((l: any) => !logIdsBeforeDegradedPause.has(l.id));
      assert(
        gpPauseDegraded.status === 503 && gpPauseDegraded.data.globalPaused === true && gpPauseDegraded.data.running === false,
        `11w: Pause request paused: true still succeeds even when Firestore save fails (got ${gpPauseDegraded.status})`
      );
      assert(
        getTradingTestSnapshotForTest().globalPaused === true && getTradingTestSnapshotForTest().botRunning === false,
        '11x: Degraded Firestore pause leaves globalPaused=true and botRunning=false'
      );
      assert(
        !logsAfterDegradedPause.some((l: any) => String(l.message || '').includes('[GLOBAL EXECUTION RESUMED]')),
        '11y: Pause never logs or triggers resume reconciliation'
      );
      adapter.setSimulatedSafetyStateFailureForTest(false);
    } finally {
      adapter.setSimulatedSafetyStateFailureForTest(false);
      symbolsState.US100.config.autoMode = false;
      setExecutionFlagsForTest({ emergencyStop: true, globalPaused: true, botRunning: false, disableStateFileWrite: true });
    }
    console.log('  [PASS] 12/13 /api/bot/global-pause fail-closed 503 persistence, auth/CSRF/audit enforcement, and pause preservation verified.');
    passed++;

    // 12. /api/bot/toggle fail-closed persistence, auth/CSRF/audit enforcement, pause preservation, and /api/bot/resume-emergency check
    resetFixtures();
    installMockBroker();
    setExecutionFlagsForTest({ emergencyStop: false, globalPaused: true, botRunning: false, disableStateFileWrite: true });
    setSecurityRuntimeFlagsForTest({ forceProductionAuth: true, forceProductionRuntime: true });
    await adapter.saveSafetyControlState({
      emergencyStop: false,
      globalPaused: true,
      updatedAtMs: Date.now(),
      updatedAt: new Date().toISOString(),
      reason: 'Toggle test baseline',
    });

    // 12a-e: Auth, role permission, CSRF, and strict pre-op audit checks for /api/bot/toggle
    const tgUnauth = await httpJson(baseUrl, 'POST', '/api/bot/toggle', {
      body: { running: true },
    });
    assert(tgUnauth.status === 401, `12a: Unauthenticated /api/bot/toggle rejected 401 (got ${tgUnauth.status})`);

    const tgNoPerm = await httpJson(baseUrl, 'POST', '/api/bot/toggle', {
      headers: readOnlyHeaders,
      body: { running: true },
    });
    assert(tgNoPerm.status === 403 && tgNoPerm.data.code === 'OPERATOR_AUTHORIZATION_REQUIRED', `12b: Read-only role rejected 403 (got ${tgNoPerm.status})`);

    const tgCookieNoCsrf = await httpJson(baseUrl, 'POST', '/api/bot/toggle', {
      headers: { Cookie: `cr_session=${operatorToken}`, Origin: baseUrl },
      body: { running: true },
    });
    assert(tgCookieNoCsrf.status === 403 && tgCookieNoCsrf.data.code === 'CSRF_COOKIE_VALIDATION_FAILED', `12c: Cookie mutation without CSRF header rejected 403 (got ${tgCookieNoCsrf.status})`);

    const tgBadOrigin = await httpJson(baseUrl, 'POST', '/api/bot/toggle', {
      headers: { ...opHeaders, Origin: 'https://evil-attacker.example' },
      body: { running: true },
    });
    assert(tgBadOrigin.status === 403 && tgBadOrigin.data.code === 'CSRF_ORIGIN_FORBIDDEN', `12d: Disallowed Origin rejected 403 (got ${tgBadOrigin.status})`);

    adapter.setSimulatedAuditFailureForTest(true);
    const tgAuditFail = await httpJson(baseUrl, 'POST', '/api/bot/toggle', {
      headers: opHeaders,
      body: { running: true },
    });
    assert(tgAuditFail.status === 503 && tgAuditFail.data.code === 'AUDIT_LOG_PERSISTENCE_FAILED', `12e: Production audit failure blocks /api/bot/toggle with 503 (got ${tgAuditFail.status})`);
    assert(getTradingTestSnapshotForTest().globalPaused === true && getTradingTestSnapshotForTest().botRunning === false, '12f: Audit failure leaves execution paused');
    adapter.setSimulatedAuditFailureForTest(false);

    // 12g-m: Failed Firestore persistence on running:true returns HTTP 503, preserves pause, zero reconciliation, zero broker calls
    const tgBrokerBeforeFail = brokerCalls.length;
    const tgLogIdsBeforeFail = new Set(getTradingTestSnapshotForTest().logs.map((l: any) => l.id));
    symbolsState.XAUUSD.trend = 1;
    symbolsState.XAUUSD.buy1Stop = 54321.99;
    adapter.setSimulatedSafetyStateFailureForTest(true);
    const tgPersistFail = await httpJson(baseUrl, 'POST', '/api/bot/toggle', {
      headers: opHeaders,
      body: { running: true },
    });
    adapter.setSimulatedSafetyStateFailureForTest(false);
    const tgSnapAfterFail = getTradingTestSnapshotForTest();
    const tgDurableAfterFail = await adapter.getSafetyControlState();
    const tgLogsAfterFail = tgSnapAfterFail.logs.filter((l: any) => !tgLogIdsBeforeFail.has(l.id));
    assert(
      tgPersistFail.status === 503 &&
        tgPersistFail.data.code === 'SAFETY_STATE_PERSISTENCE_FAILED' &&
        tgPersistFail.data.globalPaused === true &&
        tgPersistFail.data.running === false,
      `12g: Failed persistence on /api/bot/toggle must return HTTP 503 SAFETY_STATE_PERSISTENCE_FAILED (got ${tgPersistFail.status}: ${JSON.stringify(tgPersistFail.data)})`
    );
    assert(tgSnapAfterFail.globalPaused === true && tgSnapAfterFail.botRunning === false, '12h: In-memory globalPaused=true & botRunning=false preserved on toggle persistence failure');
    assert(tgDurableAfterFail.ok && tgDurableAfterFail.exists && tgDurableAfterFail.data?.globalPaused === true, '12i: Durable safety state remains globalPaused=true');
    assert(symbolsState.XAUUSD.buy1Stop === 54321.99, '12j-sentinel: Toggle persistence failure must NOT run resume reconciliation');
    assert(!tgLogsAfterFail.some((l: any) => String(l.message || '').includes('[GLOBAL EXECUTION RESUMED]')), '12j: Failed toggle release must NOT log resume');
    assert(authorizeAutonomousExecution('XAUUSD', 1, 'w-tg-fail', 'AUTO', 'BUY 1').authorized === false, '12k: Autonomous execution remains blocked on toggle failure');
    assert(brokerCalls.length === tgBrokerBeforeFail, '12l: Zero broker calls triggered on toggle persistence failure');
    const tgAuditsAfterFail = await adapter.listOperatorAuditLogs(10);
    assert(tgAuditsAfterFail.some(a => a.endpoint === '/api/bot/toggle' && a.outcome === 'FAILED'), '12m: Failed toggle release persisted FAILED audit entry');

    // 12n-q: Successful Firestore persistence permits toggle running:true release while preserving AUTO/MANUAL
    const tgPersistOk = await httpJson(baseUrl, 'POST', '/api/bot/toggle', {
      headers: opHeaders,
      body: { running: true },
    });
    const tgSnapAfterOk = getTradingTestSnapshotForTest();
    const tgDurableAfterOk = await adapter.getSafetyControlState();
    assert(
      tgPersistOk.status === 200 && tgPersistOk.data.globalPaused === false && tgPersistOk.data.running === true,
      `12n: Successful persistence permits /api/bot/toggle resume (got ${tgPersistOk.status}: ${JSON.stringify(tgPersistOk.data)})`
    );
    assert(tgSnapAfterOk.globalPaused === false && tgSnapAfterOk.botRunning === true, '12o: In-memory flags updated after durable toggle save succeeded');
    assert(tgDurableAfterOk.ok && tgDurableAfterOk.exists && tgDurableAfterOk.data?.globalPaused === false, '12p: Durable safety state recorded globalPaused=false');
    assert(symbolsState.XAUUSD.buy1Stop !== 54321.99, '12p-reconcile: Reconciliation runs only after successful toggle save');
    for (const ep of ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'] as const) {
      assert(symbolsState[ep].config.autoMode === false, `12q: ${ep} remains MANUAL after toggle release`);
    }

    // 12r-y: Toggle pause (running:false) works even if Firestore persistence fails, preserves AUTO/MANUAL, and never triggers resume reconciliation
    symbolsState.ETHUSD.config.autoMode = true;
    try {
      const tgPauseOk = await httpJson(baseUrl, 'POST', '/api/bot/toggle', {
        headers: opHeaders,
        body: { running: false },
      });
      const tgDurableAfterPause = await adapter.getSafetyControlState();
      assert(tgPauseOk.status === 200 && tgPauseOk.data.globalPaused === true && tgPauseOk.data.running === false, '12r: /api/bot/toggle running:false paused cleanly');
      assert(tgDurableAfterPause.ok && tgDurableAfterPause.exists && tgDurableAfterPause.data?.globalPaused === true, '12s: Durable safety state recorded globalPaused=true');
      assert(symbolsState.ETHUSD.config.autoMode === true, '12t: Per-instrument AUTO setting preserved on toggle pause');
      for (const ep of ['XAUUSD', 'US100', 'BTCUSD', 'USOIL'] as const) {
        assert(symbolsState[ep].config.autoMode === false, `12u: Per-instrument MANUAL setting preserved on ${ep}`);
      }

      setExecutionFlagsForTest({ emergencyStop: false, globalPaused: false, botRunning: true, disableStateFileWrite: true });
      const tgPauseLogIdsBefore = new Set(getTradingTestSnapshotForTest().logs.map((l: any) => l.id));
      adapter.setSimulatedSafetyStateFailureForTest(true);
      const tgPauseDegraded = await httpJson(baseUrl, 'POST', '/api/bot/toggle', {
        headers: opHeaders,
        body: { running: false },
      });
      const tgPauseDegradedLogs = getTradingTestSnapshotForTest().logs.filter((l: any) => !tgPauseLogIdsBefore.has(l.id));
      assert(tgPauseDegraded.status === 503 && tgPauseDegraded.data.globalPaused === true && tgPauseDegraded.data.running === false, '12v: /api/bot/toggle running:false pauses even if Firestore write fails');
      assert(getTradingTestSnapshotForTest().globalPaused === true && getTradingTestSnapshotForTest().botRunning === false, '12w: Degraded toggle pause keeps globalPaused=true and botRunning=false');
      assert(!tgPauseDegradedLogs.some((l: any) => String(l.message || '').includes('[GLOBAL EXECUTION RESUMED]')), '12x: Degraded toggle pause never runs resume reconciliation');
      adapter.setSimulatedSafetyStateFailureForTest(false);
    } finally {
      adapter.setSimulatedSafetyStateFailureForTest(false);
      symbolsState.ETHUSD.config.autoMode = false;
    }

    // 12z: /api/bot/resume-emergency preserves globalPaused=true and keeps all 5 instruments MANUAL
    setExecutionFlagsForTest({ emergencyStop: true, globalPaused: true, botRunning: false, disableStateFileWrite: true });
    await adapter.saveSafetyControlState({
      emergencyStop: true,
      globalPaused: true,
      updatedAtMs: Date.now(),
      updatedAt: new Date().toISOString(),
      reason: 'Emergency release invariant check',
    });
    const reCheck = await httpJson(baseUrl, 'POST', '/api/bot/resume-emergency', {
      headers: opHeaders,
      body: { confirmed: true, reason: 'Verify globalPaused preserved' },
    });
    assert(reCheck.status === 200 && reCheck.data.emergencyStop === false && reCheck.data.globalPaused === true && reCheck.data.running === false, '12z-a: /api/bot/resume-emergency clears emergencyStop while preserving globalPaused=true and botRunning=false');
    for (const ep of ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'] as const) {
      assert(symbolsState[ep].config.autoMode === false, `12z-b: ${ep} remains MANUAL after /api/bot/resume-emergency`);
    }
    setExecutionFlagsForTest({ emergencyStop: true, globalPaused: true, botRunning: false, disableStateFileWrite: true });

    console.log('  [PASS] 13/13 /api/bot/toggle fail-closed 503 persistence, auth/CSRF/audit, pause preservation, and /api/bot/resume-emergency invariants verified.');
    passed++;

    console.log(`\nSUMMARY: ${passed}/${total} FINAL MANUAL SAFETY REVIEW TESTS PASSED`);
  } finally {
    globalThis.fetch = origGlobalFetch;
    setMockTransportHook(null);
    setActiveTestBrokerAdapterForTest(null);
    setSecurityRuntimeFlagsForTest({ forceProductionAuth: false, forceProductionRuntime: false });
    await new Promise<void>(resolve => httpServer.close(() => resolve()));
    if (fs.existsSync(tempStateFile)) fs.unlinkSync(tempStateFile);
    if (origEnableWorker !== undefined) process.env.ENABLE_TRADING_WORKER = origEnableWorker;
    else delete process.env.ENABLE_TRADING_WORKER;
    if (origNodeEnv !== undefined) process.env.NODE_ENV = origNodeEnv;
    else delete process.env.NODE_ENV;
    if (origEncKey !== undefined) process.env.TERMINAL_ENCRYPTION_KEY = origEncKey;
    else delete process.env.TERMINAL_ENCRYPTION_KEY;
  }
}

runFinalManualSafetyReviewTests().catch(err => {
  console.error('SAFETY REVIEW TEST SUITE FAILED:', err);
  process.exit(1);
});
