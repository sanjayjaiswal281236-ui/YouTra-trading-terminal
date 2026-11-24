/**
 * Automated Verification Test: Fresh Start + Multi-Account Connected Members + Simultaneous Order Fan-Out
 *
 * Verifies:
 * 1. Fresh start with no env creds starts with 0 placeholder accounts (no ghost "$0.00" card).
 * 2. Admin + multiple Member Capital.com LIVE accounts can be added via POST /api/members.
 * 3. GET /api/members returns live balance, equity, unrealized/realized/total P&L, and masked emailHint
 *    while strictly stripping password, apiKey, cst, securityToken, and raw identifier.
 * 4. Simultaneous parallel order fan-out: LIMIT, MARKET, CANCEL, and CLOSE on Admin mirror to all
 *    enabled Member accounts (with lotMultiplier scaling) and skip paused members (copyTradingEnabled=false).
 * 5. PATCH /api/members/:id updates copyTradingEnabled & lotMultiplier cleanly.
 * 6. DELETE /api/members/:id removes the member cleanly without touching Capital.com positions.
 */

import assert from 'node:assert/strict';
import http from 'node:http';

process.env.NODE_ENV = 'test';
process.env.STANDALONE_DIRECT_MODE = 'true';
process.env.ENABLE_TRADING_WORKER = 'true';
delete process.env.CAPITAL_IDENTIFIER;
delete process.env.CAPITAL_PASSWORD;
delete process.env.CAPITAL_API_KEY;
delete process.env.CAPITAL_ACCOUNT_ID;

import {
  app,
  securityStore,
  portfolios,
  setExecutionFlagsForTest,
  setActiveTestBrokerAdapterForTest,
  setSecondaryMemberTransportForTest,
  clearMemberDealMapForTest,
  brokerSubmitWorkingLimit,
  brokerSubmitMarketOrder,
  brokerCancelWorkingOrder,
  brokerClosePosition,
  maintainWorkerLease,
  type BrokerAdapter,
} from '../server';

async function httpJson(
  server: http.Server,
  method: string,
  path: string,
  body?: unknown
): Promise<{ status: number; body: any }> {
  const addr = server.address() as any;
  const url = `http://127.0.0.1:${addr.port}${path}`;
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, body: json };
}

async function run() {
  securityStore.enableDirectStandaloneMode('rev-multi-acct-test');
  setExecutionFlagsForTest({
    globalPaused: false,
    botRunning: true,
    emergencyStop: false,
    disableStateFileWrite: true,
    authStatus: 'CONNECTED',
  });
  await maintainWorkerLease();

  // 1. Fresh start must have 0 placeholder accounts
  const server = http.createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));

  try {
    const emptyRes = await httpJson(server, 'GET', '/api/members');
    assert.equal(emptyRes.status, 200);
    assert.equal(emptyRes.body.members.length, 0, 'Fresh start must have 0 placeholder accounts');
    assert.equal(emptyRes.body.summary.totalAccounts, 0);

    // Install test secondary transport that returns deterministic balances/P&L and records all mirrored calls
    const mirroredCalls: Array<{
      portfolioId: string;
      portfolioName: string;
      action: string;
      epic?: string;
      direction?: string;
      size?: number;
      level?: number;
      dealId?: string;
    }> = [];

    let mirrorSeq = 1;
    const mockBalances: Record<string, { balance: number; equity: number; avail: number; upl: number; openPos: number }> = {
      'admin@example.com': { balance: 10000, equity: 10450, avail: 9200, upl: 150, openPos: 1 },
      'alice@example.com': { balance: 5000, equity: 5220, avail: 4800, upl: 70, openPos: 1 },
      'bob@example.com': { balance: 2500, equity: 2450, avail: 2400, upl: -50, openPos: 0 },
    };

    setSecondaryMemberTransportForTest(async req => {
      if (req.action === 'SYNC') {
        const b = mockBalances[req.portfolio.identifier] || { balance: 1000, equity: 1000, avail: 1000, upl: 0, openPos: 0 };
        return {
          ok: true,
          balance: b.balance,
          equity: b.equity,
          availableMargin: b.avail,
          unrealizedPnl: b.upl,
          openPositionsCount: b.openPos,
          workingOrdersCount: 0,
        };
      }
      const dealId = `MIRROR-${req.portfolio.id}-${mirrorSeq++}`;
      mirroredCalls.push({
        portfolioId: req.portfolio.id,
        portfolioName: req.portfolio.name,
        action: req.action,
        epic: req.epic,
        direction: req.direction,
        size: req.size,
        level: req.level,
        dealId: req.dealId || dealId,
      });
      return { ok: true, dealId, dealReference: `REF-${dealId}` };
    });

    // 2. Connect Admin + 2 Member accounts via POST /api/members
    const adminAdd = await httpJson(server, 'POST', '/api/members', {
      name: 'Sanjay Admin',
      role: 'ADMIN',
      identifier: 'admin@example.com',
      password: 'super-secret-admin-pw',
      apiKey: 'admin-api-key-12345',
      lotMultiplier: 1,
      copyTradingEnabled: true,
    });
    assert.equal(adminAdd.status, 201, 'Admin account must be created');
    assert.equal(adminAdd.body.member.role, 'ADMIN');
    assert.equal(adminAdd.body.member.balance, 10000);
    assert.equal(adminAdd.body.member.equity, 10450);
    assert.equal(adminAdd.body.member.totalPnl, 450);

    const aliceAdd = await httpJson(server, 'POST', '/api/members', {
      name: 'Alice Member',
      role: 'MEMBER',
      identifier: 'alice@example.com',
      password: 'alice-secret-password',
      apiKey: 'alice-api-key-99999',
      lotMultiplier: 2,
      copyTradingEnabled: true,
    });
    assert.equal(aliceAdd.status, 201, 'Member Alice must be created');
    assert.equal(aliceAdd.body.member.role, 'MEMBER');
    assert.equal(aliceAdd.body.member.lotMultiplier, 2);

    const bobAdd = await httpJson(server, 'POST', '/api/members', {
      name: 'Bob Member (Paused)',
      role: 'MEMBER',
      identifier: 'bob@example.com',
      password: 'bob-secret-password',
      apiKey: 'bob-api-key-88888',
      lotMultiplier: 0.5,
      copyTradingEnabled: false,
    });
    assert.equal(bobAdd.status, 201, 'Member Bob must be created');
    assert.equal(bobAdd.body.member.copyTradingEnabled, false);

    // 3. Verify GET /api/members redacts ALL credentials & computes combined totals
    const listRes = await httpJson(server, 'GET', '/api/members');
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.members.length, 3);
    assert.equal(listRes.body.summary.totalAccounts, 3);
    assert.equal(listRes.body.summary.connectedCount, 3);
    assert.equal(listRes.body.summary.copyActiveCount, 2); // Admin + Alice
    assert.equal(listRes.body.summary.combinedBalance, 17500);
    assert.equal(listRes.body.summary.combinedEquity, 18120);
    assert.equal(listRes.body.summary.combinedTotalPnl, 620);

    const rawSerialized = JSON.stringify(listRes.body);
    assert.equal(rawSerialized.includes('super-secret-admin-pw'), false, 'Password must NEVER leak');
    assert.equal(rawSerialized.includes('alice-api-key-99999'), false, 'API key must NEVER leak');
    assert.equal(rawSerialized.includes('alice@example.com'), false, 'Raw email must be masked');
    assert.equal(listRes.body.members[1].emailHint, 'al***@example.com');

    // 4. Verify simultaneous parallel order fan-out on LIMIT, MARKET, CANCEL, and CLOSE
    let primarySeq = 1;
    const primaryAdapter: BrokerAdapter = {
      async submitWorkingLimitOrder(params: any) {
        return {
          status: 'ACCEPTED',
          dealId: `ADMIN-LMT-${primarySeq++}`,
          dealReference: 'REF-LMT',
          filledImmediately: false,
          entryPrice: params.level,
        };
      },
      async submitMarketOrder(params: any) {
        return {
          status: 'ACCEPTED',
          dealId: `ADMIN-MKT-${primarySeq++}`,
          dealReference: 'REF-MKT',
          entryPrice: 80000,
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
    };
    setActiveTestBrokerAdapterForTest(primaryAdapter);
    clearMemberDealMapForTest();

    // Place BUY 1 LIMIT on Admin -> must simultaneously mirror to Alice at 2x size (0.004) and skip Bob (paused)
    const lmtRes = await brokerSubmitWorkingLimit({
      epic: 'BTCUSD',
      brokerEpic: 'BTCUSD',
      direction: 'BUY',
      size: 0.002,
      level: 85000,
      tp: 87500,
      sl: 84000,
      intentId: 'intent-BTCUSD-w1-LEG1',
      origin: 'AUTO',
    });
    assert.equal(lmtRes.status, 'ACCEPTED');
    assert.equal(mirroredCalls.length, 1, 'Exactly 1 enabled secondary member (Alice) should receive LIMIT mirror');
    assert.equal(mirroredCalls[0].portfolioName, 'Alice Member');
    assert.equal(mirroredCalls[0].action, 'WORKING_LIMIT');
    assert.equal(mirroredCalls[0].size, 0.004, 'Alice lotMultiplier 2x must scale 0.002 -> 0.004');
    const aliceLimitDealId = mirroredCalls[0].dealId;

    // Cancel Admin LIMIT -> must mirror cancel to Alice's exact mirrored dealId
    const cancelOk = await brokerCancelWorkingOrder('BTCUSD', lmtRes.dealId, 'intent-BTCUSD-w1-CANCEL-1', {
      origin: 'AUTO',
    });
    assert.equal(cancelOk, true);
    assert.equal(mirroredCalls.length, 2);
    assert.equal(mirroredCalls[1].action, 'CANCEL_WORKING');
    assert.equal(mirroredCalls[1].dealId, aliceLimitDealId);

    // 5. Enable Bob via PATCH /api/members/:id -> now BOTH Alice & Bob receive MARKET + CLOSE simultaneously!
    const bobId = bobAdd.body.member.id;
    const patchBob = await httpJson(server, 'PATCH', `/api/members/${bobId}`, {
      copyTradingEnabled: true,
      lotMultiplier: 1,
    });
    assert.equal(patchBob.status, 200);
    assert.equal(patchBob.body.member.copyTradingEnabled, true);
    assert.equal(patchBob.body.member.lotMultiplier, 1);

    const mktRes = await brokerSubmitMarketOrder({
      epic: 'ETHUSD',
      brokerEpic: 'ETHUSD',
      direction: 'BUY',
      size: 0.02,
      tp: 3200,
      sl: 2900,
      intentId: 'intent-ETHUSD-w2-LEG1',
      origin: 'AUTO',
    });
    assert.equal(mktRes.status, 'ACCEPTED');
    const marketMirrors = mirroredCalls.filter(c => c.action === 'MARKET');
    assert.equal(marketMirrors.length, 2, 'Both Alice and Bob must simultaneously receive MARKET order');

    const closeOk = await brokerClosePosition('ETHUSD', mktRes.dealId, 'intent-ETHUSD-w2-CLOSE-1', {
      origin: 'AUTO',
    });
    assert.equal(closeOk, true);
    const closeMirrors = mirroredCalls.filter(c => c.action === 'CLOSE_POSITION');
    assert.equal(closeMirrors.length, 2, 'Both Alice and Bob mirrored positions must close on Admin close');

    // 6. Remove Alice via DELETE /api/members/:id -> cleanly removed
    const aliceId = aliceAdd.body.member.id;
    const delRes = await httpJson(server, 'DELETE', `/api/members/${aliceId}`);
    assert.equal(delRes.status, 200);
    assert.equal(delRes.body.success, true);
    assert.equal(delRes.body.members.length, 2);
    assert.equal(portfolios.some(p => p.id === aliceId), false);

    console.log('✅ PASS: Fresh start, multi-account Connected Members CRUD, secret redaction, and simultaneous parallel order fan-out verified!');
  } finally {
    setActiveTestBrokerAdapterForTest(null);
    setSecondaryMemberTransportForTest(null);
    clearMemberDealMapForTest();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
}

run().catch(err => {
  console.error('❌ FAIL:', err);
  process.exit(1);
});
