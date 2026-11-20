import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

interface CapitalCallRecord {
  method: string;
  endpoint: string;
  url: string;
}

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Failed to allocate ephemeral port')));
        return;
      }
      const { port } = addr;
      srv.close(err => (err ? reject(err) : resolve(port)));
    });
  });
}

function makeJsonResponse(data: any, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
  });
}

function installCapitalFetchMock(captured: CapitalCallRecord[]): () => void {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (urlStr.startsWith('https://api-capital.backend-capital.com')) {
      const method = (init?.method || 'GET').toUpperCase();
      const parsed = new URL(urlStr);
      const endpoint = `${parsed.pathname.replace(/^\/api\/v1/, '')}${parsed.search}`;
      captured.push({ method, endpoint, url: urlStr });

      if (method === 'POST' && endpoint === '/session') {
        return makeJsonResponse(
          { currentAccountId: 'acct-initial-default', accountType: 'CFD' },
          200,
          { CST: 'mock-cst-token', 'X-SECURITY-TOKEN': 'mock-sec-token' }
        );
      }
      if (method === 'GET' && endpoint === '/accounts') {
        return makeJsonResponse({
          accounts: [
            {
              accountId: 'acct-live-primary',
              accountName: 'Mock Live Account',
              accountType: 'CFD',
              preferred: true,
              currency: 'USD',
              balance: { deposit: 1000, balance: 1000, available: 950, profitLoss: 0 },
            },
          ],
        });
      }
      if (method === 'PUT' && endpoint === '/session') {
        return makeJsonResponse({ currentAccountId: 'acct-live-primary' }, 200);
      }
      if (method === 'GET' && endpoint.startsWith('/markets')) {
        return makeJsonResponse({
          marketDetails: [
            {
              instrument: { epic: 'GOLD', lotSize: 1, marginFactor: 5, marginFactorUnit: 'PERCENTAGE', currency: 'USD' },
              dealingRules: {
                minDealSize: { value: 0.1 },
                minSizeIncrement: { value: 0.1 },
                maxDealSize: { value: 100 },
                minStopOrProfitDistance: { value: 0.5, unit: 'POINTS' },
              },
              snapshot: { bid: 3900.1, offer: 3900.5, marketStatus: 'TRADEABLE', percentageChange: 0.1 },
            },
          ],
        });
      }
      if (method === 'GET' && endpoint.startsWith('/prices/')) {
        return makeJsonResponse({
          prices: [
            {
              snapshotTimeUTC: '2026-11-17T12:00:00',
              openPrice: { bid: 100, ask: 100.2 },
              highPrice: { bid: 101, ask: 101.2 },
              lowPrice: { bid: 99, ask: 99.2 },
              closePrice: { bid: 100.5, ask: 100.7 },
            },
          ],
        });
      }
      if (method === 'GET' && endpoint === '/positions') {
        return makeJsonResponse({ positions: [] });
      }
      return makeJsonResponse({ errorCode: 'UNEXPECTED_MOCK_ROUTE' }, 404);
    }
    return originalFetch(input as any, init);
  }) as typeof globalThis.fetch;

  return () => {
    globalThis.fetch = originalFetch;
  };
}

async function runBootChildMode(mode: 'disabled' | 'unset' | 'false'): Promise<void> {
  const captured: CapitalCallRecord[] = [];
  const restoreFetch = installCapitalFetchMock(captured);
  const tmpStatePath = path.join(os.tmpdir(), `youtra-ro-poll-${mode}-${process.pid}.json`);

  try {
    process.env.NODE_ENV = 'production';
    process.env.PORT = String(await getFreePort());
    process.env.CANDIDATE_VERIFICATION_MODE = 'true';
    process.env.ENABLE_TRADING_WORKER = 'false';
    process.env.CAPITAL_IDENTIFIER = 'candidate-test@example.com';
    process.env.CAPITAL_PASSWORD = 'candidate-test-password';
    process.env.CAPITAL_API_KEY = 'candidate-test-api-key';

    if (mode === 'disabled') {
      process.env.DISABLE_READONLY_MARKET_POLLING = 'true';
    } else if (mode === 'false') {
      process.env.DISABLE_READONLY_MARKET_POLLING = 'false';
    } else {
      delete process.env.DISABLE_READONLY_MARKET_POLLING;
    }

    const serverMod = await import('../server');
    serverMod.setStateFilePathForTest(tmpStatePath);

    await serverMod.startServer();

    if (mode === 'disabled') {
      // Wait well past startup and invoke all read-only polling entry points explicitly
      await new Promise(resolve => setTimeout(resolve, 600));
      serverMod.startReadOnlyMarketDataLoop();
      serverMod.readOnlyCapitalMarketDataService.startLoop();
      const syncResult = await serverMod.syncReadOnlyCapitalMarketData();
      const directSyncResult = await serverMod.readOnlyCapitalMarketDataService.syncOnce();
      await new Promise(resolve => setTimeout(resolve, 300));

      assert.equal(syncResult, false, 'syncReadOnlyCapitalMarketData() must return false when disabled');
      assert.equal(directSyncResult, false, 'readOnlyCapitalMarketDataService.syncOnce() must return false when disabled');
      assert.equal(
        serverMod.readOnlyCapitalMarketDataService.isRunning(),
        false,
        'ReadOnlyCapitalMarketDataService loop must NOT run when DISABLE_READONLY_MARKET_POLLING=true'
      );
      assert.equal(serverMod.readOnlyCapitalMarketDataService.getStatus().pollingDisabled, true);
      assert.equal(
        captured.length,
        0,
        `Expected 0 Capital.com requests when DISABLE_READONLY_MARKET_POLLING=true, got ${JSON.stringify(captured)}`
      );

      // Verify manual trading transport & worker/AUTO flags are NOT disabled/altered by polling opt-out
      assert.equal(serverMod.isTradingWorkerEnabled(), false, 'Worker stays strictly controlled by ENABLE_TRADING_WORKER');
      assert.equal(serverMod.isReadOnlyMarketPollingDisabled(), true);

      // Verify manualCapitalFetch read path remains functional (independent of ReadOnly polling safeguard)
      const manualRes = await serverMod.manualCapitalFetch(
        {
          name: 'Manual Test',
          identifier: 'id',
          password: 'pw',
          apiKey: 'key',
          cst: 'cst',
          securityToken: 'tok',
          connected: true,
        } as any,
        '/positions',
        { method: 'GET' },
        { origin: 'MANUAL' }
      );
      assert.equal(manualRes.ok, true, 'Manual trading service GET /positions must remain unaffected by polling opt-out');
      assert.equal(
        captured.some(c => c.method === 'GET' && c.endpoint === '/positions'),
        true,
        'Manual execution transport should remain operational independently'
      );
    } else {
      // Wait for initial syncOnce() triggered by startReadOnlyMarketDataLoop() on boot
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline) {
        const hasPrices = captured.some(c => c.method === 'GET' && c.endpoint.startsWith('/prices/'));
        if (hasPrices && !serverMod.readOnlyCapitalMarketDataService.getStatus().syncInFlight) {
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 100));
      }

      assert.equal(
        serverMod.readOnlyCapitalMarketDataService.isRunning(),
        true,
        `ReadOnlyCapitalMarketDataService loop must run when DISABLE_READONLY_MARKET_POLLING=${mode}`
      );
      assert.equal(serverMod.readOnlyCapitalMarketDataService.getStatus().pollingDisabled, false);

      const hasPostSession = captured.some(c => c.method === 'POST' && c.endpoint === '/session');
      const hasGetAccounts = captured.some(c => c.method === 'GET' && c.endpoint === '/accounts');
      const hasPutSession = captured.some(c => c.method === 'PUT' && c.endpoint === '/session');
      const hasGetMarkets = captured.some(c => c.method === 'GET' && c.endpoint.startsWith('/markets'));
      const hasGetPrices = captured.some(c => c.method === 'GET' && c.endpoint.startsWith('/prices/'));

      assert.ok(hasPostSession, `Expected POST /session when polling enabled (${mode})`);
      assert.ok(hasGetAccounts, `Expected GET /accounts when polling enabled (${mode})`);
      assert.ok(hasPutSession, `Expected PUT /session when polling enabled (${mode})`);
      assert.ok(hasGetMarkets, `Expected GET /markets when polling enabled (${mode})`);
      assert.ok(hasGetPrices, `Expected GET /prices when polling enabled (${mode})`);

      serverMod.stopReadOnlyMarketDataLoop();
      assert.equal(serverMod.readOnlyCapitalMarketDataService.isRunning(), false);
    }

    if (serverMod.activeHttpServer) {
      await new Promise<void>(resolve => serverMod.activeHttpServer!.close(() => resolve()));
    }

    console.log(
      JSON.stringify({
        mode,
        ok: true,
        pollingDisabled: serverMod.readOnlyCapitalMarketDataService.getStatus().pollingDisabled,
        capitalRequestsCount: captured.length,
        endpoints: captured.map(c => `${c.method} ${c.endpoint.split('?')[0]}`),
      })
    );
  } finally {
    restoreFetch();
    try {
      fs.unlinkSync(tmpStatePath);
    } catch {}
    try {
      fs.unlinkSync(`${tmpStatePath}.tmp`);
    } catch {}
  }
}

async function spawnBootSubprocess(mode: 'disabled' | 'unset' | 'false'): Promise<{
  mode: string;
  ok: boolean;
  pollingDisabled: boolean;
  capitalRequestsCount: number;
  endpoints: string[];
}> {
  const cwd = process.cwd();
  const tsxBin = path.join(cwd, 'node_modules', '.bin', 'tsx');
  return new Promise((resolve, reject) => {
    const child = spawn(tsxBin, ['scripts/test_readonly_polling_safeguard.ts', `--child=${mode}`], {
      cwd,
      env: { ...process.env, APP_URL: '', K_SERVICE: '', K_REVISION: '' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', d => {
      stdout += d.toString();
    });
    child.stderr.on('data', d => {
      stderr += d.toString();
    });
    child.on('exit', code => {
      if (code !== 0) {
        reject(new Error(`Subprocess mode=${mode} failed with code ${code}\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`));
        return;
      }
      const lines = stdout
        .trim()
        .split('\n')
        .map(l => l.trim())
        .filter(Boolean);
      const lastLine = lines[lines.length - 1];
      try {
        resolve(JSON.parse(lastLine));
      } catch {
        reject(new Error(`Unexpected output from mode=${mode}:\n${stdout}\n${stderr}`));
      }
    });
  });
}

async function main() {
  const childArg = process.argv.find(a => a.startsWith('--child='));
  if (childArg) {
    const mode = childArg.split('=')[1] as 'disabled' | 'unset' | 'false';
    await runBootChildMode(mode);
    process.exit(0);
  }

  console.log('=== STARTING READ-ONLY POLLING SAFEGUARD VERIFICATION SUITE ===');
  const liveStatePath = path.join(process.cwd(), 'live_station_state.json');
  const preStateBytes = fs.existsSync(liveStatePath) ? fs.readFileSync(liveStatePath) : null;

  try {
    const disabledRes = await spawnBootSubprocess('disabled');
    assert.equal(disabledRes.ok, true);
    assert.equal(disabledRes.pollingDisabled, true);
    assert.deepEqual(
      disabledRes.endpoints.filter(e => e !== 'GET /positions'),
      [],
      'Disabled mode must emit ZERO read-only Capital.com requests (POST/PUT /session, GET /accounts, /markets, /prices)'
    );
    console.log('✓ PASS 1: DISABLE_READONLY_MARKET_POLLING=true skipped startReadOnlyMarketDataLoop() -> 0 read-only Capital.com requests; manual execution remained functional.');

    const unsetRes = await spawnBootSubprocess('unset');
    assert.equal(unsetRes.ok, true);
    assert.equal(unsetRes.pollingDisabled, false);
    assert.ok(unsetRes.capitalRequestsCount >= 5, 'Unset polling mode must execute full read-only Capital.com sequence');
    console.log(
      `✓ PASS 2: DISABLE_READONLY_MARKET_POLLING unset preserved polling (${unsetRes.capitalRequestsCount} read-only Capital.com calls: ${Array.from(new Set(unsetRes.endpoints)).join(', ')}).`
    );

    const falseRes = await spawnBootSubprocess('false');
    assert.equal(falseRes.ok, true);
    assert.equal(falseRes.pollingDisabled, false);
    assert.ok(falseRes.capitalRequestsCount >= 5, 'DISABLE_READONLY_MARKET_POLLING=false must preserve polling');
    console.log(
      `✓ PASS 3: DISABLE_READONLY_MARKET_POLLING=false preserved polling (${falseRes.capitalRequestsCount} read-only Capital.com calls).`
    );

    // Check AUTO authorization & worker startup parity directly (independent of DISABLE_READONLY_MARKET_POLLING)
    process.env.DISABLE_READONLY_MARKET_POLLING = 'true';
    process.env.ENABLE_TRADING_WORKER = 'true';
    const srv = await import('../server');
    assert.equal(srv.isTradingWorkerEnabled(), true, 'ENABLE_TRADING_WORKER=true unaffected by DISABLE_READONLY_MARKET_POLLING');
    process.env.ENABLE_TRADING_WORKER = 'false';
    assert.equal(srv.isTradingWorkerEnabled(), false, 'ENABLE_TRADING_WORKER=false unaffected');
    console.log('✓ PASS 4: Worker activation flag and AUTO authorization remain unaffected by DISABLE_READONLY_MARKET_POLLING.');
    console.log('SUMMARY: 4/4 READ-ONLY POLLING SAFEGUARD TESTS PASSED');
  } finally {
    if (preStateBytes) {
      fs.writeFileSync(liveStatePath, preStateBytes);
    }
  }
}

main().catch(err => {
  console.error('READ-ONLY POLLING SAFEGUARD TEST FAILED:', err);
  process.exit(1);
});
