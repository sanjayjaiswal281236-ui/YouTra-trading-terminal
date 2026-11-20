import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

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

async function waitForServerReady(baseUrl: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError = 'not ready';
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/setup/status`);
      if (res.ok) {
        return;
      }
      lastError = `HTTP ${res.status}`;
    } catch (err: any) {
      lastError = err?.message || String(err);
    }
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error(`Production server failed to become ready within ${timeoutMs}ms: ${lastError}`);
}

function parseDockerignore(ignoreFilePath: string): { excluded: Set<string>; excludedSuffixes: string[] } {
  const lines = fs.readFileSync(ignoreFilePath, 'utf8').split(/\r?\n/);
  const excluded = new Set<string>();
  const excludedSuffixes: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('!')) continue;
    if (line.startsWith('*.')) {
      excludedSuffixes.push(line.slice(1));
      continue;
    }
    if (line.endsWith('.*')) {
      excludedSuffixes.push(`__prefix__${line.slice(0, -1)}`);
      continue;
    }
    excluded.add(line);
  }
  return { excluded, excludedSuffixes };
}

function isDockerIgnored(relPosix: string, rules: { excluded: Set<string>; excludedSuffixes: string[] }): boolean {
  if (relPosix === '.env.example') return false;
  if (rules.excluded.has(relPosix)) return true;
  const parts = relPosix.split('/');
  if (parts.some(p => rules.excluded.has(p))) return true;
  const base = parts[parts.length - 1];
  for (const rule of rules.excludedSuffixes) {
    if (rule.startsWith('__prefix__')) {
      if (base.startsWith(rule.slice('__prefix__'.length))) return true;
    } else if (base.endsWith(rule)) {
      return true;
    }
  }
  return false;
}

function copyFilteredDockerContext(
  srcRoot: string,
  destRoot: string,
  rules: { excluded: Set<string>; excludedSuffixes: string[] },
  rel = ''
): void {
  const currentDir = rel ? path.join(srcRoot, rel) : srcRoot;
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const relPosix = rel ? `${rel}/${entry.name}` : entry.name;
    if (isDockerIgnored(relPosix, rules)) continue;

    const srcPath = path.join(srcRoot, relPosix);
    const destPath = path.join(destRoot, relPosix);
    if (entry.isDirectory()) {
      fs.mkdirSync(destPath, { recursive: true });
      copyFilteredDockerContext(srcRoot, destRoot, rules, relPosix);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

async function runProductionFrontendSmokeTest(): Promise<void> {
  const cwd = process.cwd();
  const distDir = path.join(cwd, 'dist');
  const distIndexPath = path.join(distDir, 'index.html');
  const distAssetsDir = path.join(distDir, 'assets');

  assert.ok(fs.existsSync(distIndexPath), 'dist/index.html missing — run "npm run build" before smoke test');
  assert.ok(fs.existsSync(distAssetsDir), 'dist/assets directory missing — run "npm run build" before smoke test');

  const compiledAssets = fs.readdirSync(distAssetsDir);
  const compiledJsAsset = compiledAssets.find(name => name.endsWith('.js'));
  const compiledCssAsset = compiledAssets.find(name => name.endsWith('.css'));
  assert.ok(compiledJsAsset, 'Expected at least one compiled .js bundle in dist/assets');
  assert.ok(compiledCssAsset, 'Expected at least one compiled .css bundle in dist/assets');

  const expectedIndexHtml = fs.readFileSync(distIndexPath, 'utf8');
  const expectedJsContent = fs.readFileSync(path.join(distAssetsDir, compiledJsAsset), 'utf8');
  const expectedCssContent = fs.readFileSync(path.join(distAssetsDir, compiledCssAsset), 'utf8');
  assert.ok(expectedJsContent.length > 0, 'Compiled JS bundle must not be empty');
  assert.ok(expectedCssContent.length > 0, 'Compiled CSS bundle must not be empty');

  const stateFilePath = path.join(cwd, 'live_station_state.json');
  const hadStateFile = fs.existsSync(stateFilePath);
  const originalStateBytes = hadStateFile ? fs.readFileSync(stateFilePath) : null;

  // Create clean .dockerignore-filtered isolated stage root WITHOUT live_station_state.json, backtest_cache.json, or local secrets
  const stageRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'youtra-clean-container-sim-'));
  const fetchAuditLogPath = path.join(stageRoot, '__outbound_capital_audit.log');
  const preloadGuardPath = path.join(stageRoot, '__capital_network_guard.mjs');

  let stdout = '';
  let stderr = '';
  let child: ReturnType<typeof spawn> | null = null;

  try {
    const dockerignoreRules = parseDockerignore(path.join(cwd, '.dockerignore'));
    copyFilteredDockerContext(cwd, stageRoot, dockerignoreRules);

    // Verify excluded sensitive/state files are ABSENT from isolated container-like root
    const mustBeExcluded = [
      'live_station_state.json',
      'live_station_state.json.tmp',
      'backtest_cache.json',
      '.env',
      '.server_auth_secret',
      '.terminal_vault.json',
      '.git',
      '.github',
      '.aistudio',
      'ios',
      'android',
      'macos-electron',
      'public/youtra-latest-source.tar.gz',
      'public/assets/aistudio',
    ];
    for (const rel of mustBeExcluded) {
      assert.equal(fs.existsSync(path.join(stageRoot, rel)), false, `Excluded path must NOT exist in staged container context: ${rel}`);
    }

    // Verify required runtime assets ARE present in staged context
    const mustBeIncluded = [
      'package.json',
      'package-lock.json',
      'server.ts',
      'vaultStore.ts',
      'backtester.ts',
      'tsconfig.json',
      'vite.config.ts',
      'index.html',
      'firebase-applet-config.json',
      'public/app-icon.jpg',
      'public/manifest.json',
      'capital_renko_bot.py',
      'config.yaml',
      'requirements.txt',
      'native-downloads/Capital-Renko-Android-APK-Package.zip',
      'native-downloads/Capital-Renko-Complete-MultiDevice-Suite.zip',
      'native-downloads/Capital-Renko-MacBook-Native-App-and-DMG.zip',
      'native-downloads/Capital-Renko-iPadOS-Landscape-IPA-Package.zip',
      'native-downloads/Capital-Renko-iPhone-iOS-IPA-Package.zip',
    ];
    for (const rel of mustBeIncluded) {
      assert.equal(fs.existsSync(path.join(stageRoot, rel)), true, `Required runtime asset missing from staged context: ${rel}`);
    }

    // Link node_modules and place freshly compiled dist/ inside isolated stage root
    fs.symlinkSync(path.join(cwd, 'node_modules'), path.join(stageRoot, 'node_modules'));
    fs.cpSync(distDir, path.join(stageRoot, 'dist'), { recursive: true });

    // Preload guard that audits & fails closed on any outbound Capital.com request from the isolated container simulation
    fs.writeFileSync(
      preloadGuardPath,
      [
        `import fs from 'node:fs';`,
        `const logPath = ${JSON.stringify(fetchAuditLogPath)};`,
        `const origFetch = globalThis.fetch;`,
        `globalThis.fetch = async (input, init) => {`,
        `  const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;`,
        `  if (u.includes('api-capital.backend-capital.com')) {`,
        `    fs.appendFileSync(logPath, JSON.stringify({ url: u, method: init?.method || 'GET' }) + '\\n');`,
        `    throw new Error('BLOCKED_CAPITAL_NETWORK_CALL_IN_ISOLATED_SMOKE: ' + u);`,
        `  }`,
        `  return origFetch(input, init);`,
        `};`,
      ].join('\n')
    );

    const port = await getFreePort();
    const baseUrl = `http://127.0.0.1:${port}`;
    const tsxBin = path.join(cwd, 'node_modules', '.bin', 'tsx');
    assert.ok(fs.existsSync(tsxBin), 'Local tsx binary missing in node_modules/.bin/tsx');

    child = spawn(tsxBin, ['--import', preloadGuardPath, 'server.ts'], {
      cwd: stageRoot,
      env: {
        ...process.env,
        APP_URL: '',
        K_SERVICE: '',
        K_REVISION: '',
        NODE_ENV: 'production',
        PORT: String(port),
        CANDIDATE_VERIFICATION_MODE: 'true',
        ENABLE_TRADING_WORKER: 'false',
        DISABLE_READONLY_MARKET_POLLING: 'true',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    child.stdout?.on('data', chunk => {
      stdout += chunk.toString();
    });
    child.stderr?.on('data', chunk => {
      stderr += chunk.toString();
    });

    await waitForServerReady(baseUrl, 25000);
    // Allow background ticks briefly to prove zero Capital.com network attempts occur after startup
    await new Promise(resolve => setTimeout(resolve, 400));

    // 1. GET / returns HTTP 200 with compiled index.html
    const rootRes = await fetch(`${baseUrl}/`);
    assert.equal(rootRes.status, 200, 'GET / should return HTTP 200');
    const rootContentType = rootRes.headers.get('content-type') || '';
    assert.ok(rootContentType.includes('text/html'), `GET / should return text/html, got ${rootContentType}`);
    const rootCacheControl = rootRes.headers.get('cache-control') || '';
    assert.ok(rootCacheControl.includes('no-cache'), `GET / should set no-cache header, got ${rootCacheControl}`);
    const rootBody = await rootRes.text();
    assert.equal(rootBody, expectedIndexHtml, 'GET / body must match compiled dist/index.html');
    assert.ok(rootBody.includes(compiledJsAsset), `GET / HTML should reference compiled asset ${compiledJsAsset}`);

    // 2. Real compiled JS & CSS assets return HTTP 200; missing /assets/* return 404 (never HTML)
    const jsRes = await fetch(`${baseUrl}/assets/${compiledJsAsset}`);
    assert.equal(jsRes.status, 200, `GET /assets/${compiledJsAsset} should return HTTP 200`);
    const jsContentType = jsRes.headers.get('content-type') || '';
    assert.ok(
      jsContentType.includes('javascript'),
      `Compiled JS asset should return JavaScript MIME type, got ${jsContentType}`
    );
    assert.equal(await jsRes.text(), expectedJsContent, 'Served JS asset must match compiled dist/assets bundle');

    const cssRes = await fetch(`${baseUrl}/assets/${compiledCssAsset}`);
    assert.equal(cssRes.status, 200, `GET /assets/${compiledCssAsset} should return HTTP 200`);
    const cssContentType = cssRes.headers.get('content-type') || '';
    assert.ok(cssContentType.includes('text/css'), `Compiled CSS asset should return text/css, got ${cssContentType}`);
    assert.equal(await cssRes.text(), expectedCssContent, 'Served CSS asset must match compiled dist/assets bundle');

    const missingAssetRes = await fetch(`${baseUrl}/assets/nonexistent-bundle-verification.js`);
    assert.equal(missingAssetRes.status, 404, 'Missing /assets/* file should return HTTP 404, not SPA fallback HTML');

    // 3. Frontend SPA routes return application HTML
    for (const spaRoute of ['/terminal', '/settings/risk']) {
      const spaRes = await fetch(`${baseUrl}${spaRoute}`);
      assert.equal(spaRes.status, 200, `GET ${spaRoute} should return HTTP 200`);
      const spaContentType = spaRes.headers.get('content-type') || '';
      assert.ok(spaContentType.includes('text/html'), `GET ${spaRoute} should return text/html, got ${spaContentType}`);
      const spaCacheControl = spaRes.headers.get('cache-control') || '';
      assert.ok(spaCacheControl.includes('no-cache'), `GET ${spaRoute} should set no-cache header`);
      assert.equal(await spaRes.text(), expectedIndexHtml, `GET ${spaRoute} should return dist/index.html`);
    }

    // 4. Existing API routes retain JSON behavior and are never swallowed by SPA fallback
    const setupStatusRes = await fetch(`${baseUrl}/api/setup/status`);
    assert.equal(setupStatusRes.status, 200, 'GET /api/setup/status should return HTTP 200');
    const setupContentType = setupStatusRes.headers.get('content-type') || '';
    assert.ok(
      setupContentType.includes('application/json'),
      `GET /api/setup/status should return application/json, got ${setupContentType}`
    );
    const setupJson = (await setupStatusRes.json()) as Record<string, any>;
    assert.equal(setupJson.workerEnabled, false, 'workerEnabled must remain false');
    assert.equal(setupJson.autoTradingEnabled, false, 'autoTradingEnabled must remain false');

    const authSessionRes = await fetch(`${baseUrl}/api/auth/session`);
    assert.equal(authSessionRes.status, 200, 'GET /api/auth/session should return HTTP 200');
    const authJson = (await authSessionRes.json()) as Record<string, any>;
    assert.equal(authJson.authRequired, true, 'Production mode must require auth on /api/auth/session');
    assert.equal(authJson.failClosed, true, 'Candidate mode must fail closed on /api/auth/session');

    const unknownApiRes = await fetch(`${baseUrl}/api/nonexistent-smoke-check`);
    assert.ok(unknownApiRes.status >= 400, `Unknown API route must return >=400 error, got ${unknownApiRes.status}`);
    const unknownApiContentType = unknownApiRes.headers.get('content-type') || '';
    assert.ok(
      unknownApiContentType.includes('application/json'),
      `API route must return JSON error instead of HTML SPA fallback, got ${unknownApiContentType}`
    );

    // 5. Verify startup logs confirm fail-closed startup without state file, zero worker lease, and polling disabled
    assert.ok(
      stdout.includes('Mode: READ_ONLY_FAIL_CLOSED'),
      `Expected READ_ONLY_FAIL_CLOSED startup mode in logs.\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`
    );
    assert.ok(
      stdout.includes('DISABLE_READONLY_MARKET_POLLING="true"'),
      `Expected DISABLE_READONLY_MARKET_POLLING="true" startup log.\nSTDOUT:\n${stdout}`
    );
    assert.ok(
      !stdout.includes('TRADING_WORKER_ACTIVE'),
      'Trading worker must NEVER activate during isolated production smoke test'
    );
    assert.equal(
      fs.existsSync(fetchAuditLogPath),
      false,
      'Zero Capital.com outbound network calls permitted during isolated smoke startup'
    );

    console.log('=== ISOLATED CLEAN-CONTEXT PRODUCTION SMOKE TEST RESULTS ===');
    console.log('PASS 0: .dockerignore-filtered staging root verified (0 excluded secrets/state files; all required runtime assets present)');
    console.log(`PASS 1: GET / -> HTTP ${rootRes.status} (${rootContentType}, no-cache)`);
    console.log(`PASS 2: GET /assets/${compiledJsAsset} -> HTTP ${jsRes.status}; GET /assets/${compiledCssAsset} -> HTTP ${cssRes.status}; missing asset -> HTTP 404`);
    console.log('PASS 3: SPA routes (/terminal, /settings/risk) -> HTTP 200 (dist/index.html)');
    console.log(
      `PASS 4: API routes -> /api/setup/status HTTP ${setupStatusRes.status} JSON, /api/auth/session HTTP ${authSessionRes.status} JSON, /api/nonexistent-smoke-check HTTP ${unknownApiRes.status} JSON`
    );
    console.log('PASS 5: Fail-closed startup without live_station_state.json, zero worker/lease, zero Capital.com network calls');
  } finally {
    if (child && child.exitCode === null) {
      child.kill('SIGTERM');
      await new Promise<void>(resolve => {
        const timer = setTimeout(() => {
          if (child && child.exitCode === null) {
            child.kill('SIGKILL');
          }
          resolve();
        }, 4000);
        child?.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }

    fs.rmSync(stageRoot, { recursive: true, force: true });

    if (hadStateFile && originalStateBytes) {
      fs.writeFileSync(stateFilePath, originalStateBytes);
    } else if (!hadStateFile && fs.existsSync(stateFilePath)) {
      fs.unlinkSync(stateFilePath);
    }
  }
}

runProductionFrontendSmokeTest().catch(err => {
  console.error('PRODUCTION FRONTEND SMOKE TEST FAILED:', err);
  process.exit(1);
});
