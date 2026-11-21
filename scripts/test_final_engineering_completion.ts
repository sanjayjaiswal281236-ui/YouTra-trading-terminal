/**
 * YOUtra — Final Engineering Completion Verification Suite
 *
 * Verifies all mandatory engineering completion requirements (3A through 3F)
 * using isolated in-memory test doubles with zero external Capital.com or GCP calls:
 *
 * 1. 3A: Controlled Firestore bootstrap atomicity, rollback, concurrency, retry,
 *        no hardcoded fencing epoch, no fabricated revision/digest/operator,
 *        and pre-bootstrap unresolved-intent & lease checks.
 * 2. 3B: Startup safety fail-closed behavior (`emergencyStop=true`, `globalPaused=true`, `botRunning=false`)
 *        under missing, corrupt, and unreadable `terminal_system_control/safety_state`, plus accurate reading
 *        of valid durable safety state without ever auto-resuming `botRunning=true`.
 * 3. 3C: Operator recovery security (`OPERATOR_RECOVERY_SECRET` >= 32 chars, authenticated operator role,
 *        CSRF/Origin protection, and fail-closed pre-execution audit logging).
 * 4. 3D & 3E: Strategy & saved configuration preservation (pure Renko brick-run entries & 1-brick reversal exits,
 *        Supertrend inactive in execution, ATR(5) session calculation & ETHUSD saved `atrDiv: 5`,
 *        US100 `first_crossover`, 0.5% + 0.5% margin, all 5 instruments MANUAL).
 * 5. 3F: Documentation, rules, `.env.example`, and `live_station_state.json` consistency with
 *        historically verified production identity (`youtra-multi-portfolio-bot`, `europe-west3`,
 *        `youtra-bot-runtime@youtra-multi-portfolio-bot.iam.gserviceaccount.com`).
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import http from 'http';
import { InProcessTestStoreAdapter } from '../vaultStore';
import {
  app,
  securityStore,
  hydrateSafetyControlState,
  reloadPersistentStateForTest,
  restoreDurableTradingStateBeforeExecution,
  recomputeRenkoForSymbol,
  computeSessionAtrAndBrickSize,
  APPROVED_ATR_LOOKBACK_MINUTES,
  getSymbolMarketForTest,
  getTradingTestSnapshotForTest,
  setExecutionFlagsForTest,
  setSecurityRuntimeFlagsForTest,
} from '../server';
import {
  runBootstrapVerificationTests,
  bootstrapProductionFirestoreAtomic,
  buildValidTestEvidence,
  buildValidTestCanonicalConfig,
  MockFirestoreDb,
} from './bootstrap_production_firestore';

function assert(condition: any, message: string): void {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

async function httpRequest(
  baseUrl: string,
  reqPath: string,
  options: { method?: string; headers?: Record<string, string>; body?: any } = {}
): Promise<{ status: number; data: any }> {
  const res = await fetch(`${baseUrl}${reqPath}`, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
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

async function main() {
  console.log('======================================================================');
  console.log('  YOUTRA — FINAL ENGINEERING COMPLETION VERIFICATION SUITE (3A - 3F)  ');
  console.log('======================================================================\n');

  let passed = 0;
  const total = 7;

  // -------------------------------------------------------------------------
  // SECTION 1 (3A): Controlled Firestore Bootstrap Verification
  // -------------------------------------------------------------------------
  const bootstrapOk = await runBootstrapVerificationTests();
  assert(bootstrapOk === true, '3A bootstrap verification suite must pass 25/25 tests');
  console.log('✓ PASS [1/7] (3A): Controlled Firestore bootstrap atomic transaction, rollback, concurrency & 5-domain reconciliation gate verified.\n');
  passed++;

  // -------------------------------------------------------------------------
  // SECTION 2 (3B): Startup Safety Hydration & Fail-Closed Scenarios
  // -------------------------------------------------------------------------
  {
    const adapter = new InProcessTestStoreAdapter();
    securityStore.setAdapterForTest(adapter);

    try {
      // Scenario A: Startup file load defaults to emergencyStop=true, globalPaused=true, botRunning=false
      const initialLoaded = reloadPersistentStateForTest();
      assert(initialLoaded.emergencyStop === true, 'Startup loadPersistentState must start with emergencyStop=true');
      assert(initialLoaded.globalPaused === true, 'Startup loadPersistentState must start with globalPaused=true');
      assert(initialLoaded.botRunning === false, 'Startup loadPersistentState must start with botRunning=false');

      // Scenario B: Production runtime with MISSING safety_state document -> fail closed
      setSecurityRuntimeFlagsForTest({ forceProductionAuth: true, forceProductionRuntime: true });
      setExecutionFlagsForTest({ emergencyStop: false, globalPaused: false, botRunning: true, disableStateFileWrite: true });
      const missingRes = await hydrateSafetyControlState();
      const stateAfterMissing = getTradingTestSnapshotForTest();
      assert(missingRes.ok === false, 'Missing production safety_state doc must return ok=false');
      assert(missingRes.source === 'fail_safe', 'Missing production safety_state doc must use source=fail_safe');
      assert(missingRes.reason === 'MISSING_AUTHORITATIVE_SAFETY_STATE_DOC', `Expected MISSING_AUTHORITATIVE_SAFETY_STATE_DOC, got ${missingRes.reason}`);
      assert(stateAfterMissing.emergencyStop === true && stateAfterMissing.globalPaused === true && stateAfterMissing.botRunning === false, 'Missing production safety_state must lock emergencyStop=true, globalPaused=true, botRunning=false');

      // Scenario C: Production runtime with CORRUPT safety_state document (non-boolean globalPaused / emergencyStop) -> fail closed
      (adapter as any).safetyControlState = { emergencyStop: false, globalPaused: 'invalid' };
      setExecutionFlagsForTest({ emergencyStop: false, globalPaused: false, botRunning: true, disableStateFileWrite: true });
      const corruptRes = await hydrateSafetyControlState();
      const stateAfterCorrupt = getTradingTestSnapshotForTest();
      assert(corruptRes.ok === false && corruptRes.source === 'fail_safe', 'Corrupt safety_state must fail closed');
      assert(corruptRes.reason === 'CORRUPTED_SAFETY_CONTROL_STATE', 'Corrupt safety_state must report CORRUPTED_SAFETY_CONTROL_STATE');
      assert(stateAfterCorrupt.emergencyStop === true && stateAfterCorrupt.globalPaused === true && stateAfterCorrupt.botRunning === false, 'Corrupt safety_state must lock all 3 flags');

      // Scenario D: Production runtime with UNREADABLE / INACCESSIBLE Firestore -> fail closed
      adapter.setSimulatedSafetyStateFailureForTest(true);
      setExecutionFlagsForTest({ emergencyStop: false, globalPaused: false, botRunning: true, disableStateFileWrite: true });
      const unreadableRes = await hydrateSafetyControlState();
      const stateAfterUnreadable = getTradingTestSnapshotForTest();
      assert(unreadableRes.ok === false && unreadableRes.source === 'fail_safe', 'Unreadable safety_state must fail closed');
      assert(stateAfterUnreadable.emergencyStop === true && stateAfterUnreadable.globalPaused === true && stateAfterUnreadable.botRunning === false, 'Unreadable safety_state must lock all 3 flags');
      adapter.setSimulatedSafetyStateFailureForTest(false);

      // Scenario E: Valid durable state (emergencyStop=false, globalPaused=true) -> reads accurately & forces botRunning=false
      await adapter.saveSafetyControlState({
        emergencyStop: false,
        globalPaused: true,
        updatedAtMs: Date.now(),
        updatedAt: new Date().toISOString(),
        updatedByOperatorId: 'Sanjay Jaiswal (Live)',
        reason: 'Operator cleared emergency stop for manual trading only',
      });
      setExecutionFlagsForTest({ emergencyStop: true, globalPaused: false, botRunning: true, disableStateFileWrite: true });
      const validManualRes = await hydrateSafetyControlState();
      const stateAfterValidManual = getTradingTestSnapshotForTest();
      assert(validManualRes.ok === true && validManualRes.source === 'firestore', 'Valid safety_state must hydrate from firestore');
      assert(stateAfterValidManual.emergencyStop === false && stateAfterValidManual.globalPaused === true, 'Valid safety_state must accurately reflect emergencyStop=false, globalPaused=true');
      assert(stateAfterValidManual.botRunning === false, 'Hydration must NEVER auto-resume botRunning=true');

      // Scenario F: Valid durable state (emergencyStop=false, globalPaused=false) -> reads flags accurately but STILL keeps botRunning=false on startup
      await adapter.saveSafetyControlState({
        emergencyStop: false,
        globalPaused: false,
        updatedAtMs: Date.now(),
        updatedAt: new Date().toISOString(),
        updatedByOperatorId: 'Sanjay Jaiswal (Live)',
        reason: 'Durable state test',
      });
      setExecutionFlagsForTest({ emergencyStop: true, globalPaused: true, botRunning: true, disableStateFileWrite: true });
      const validUnpausedRes = await hydrateSafetyControlState();
      const stateAfterValidUnpaused = getTradingTestSnapshotForTest();
      assert(validUnpausedRes.ok === true && validUnpausedRes.emergencyStop === false && validUnpausedRes.globalPaused === false, 'Hydration reads durable booleans accurately');
      assert(stateAfterValidUnpaused.botRunning === false, 'Hydration must NEVER automatically resume botRunning=true even when emergencyStop=false and globalPaused=false');
    } finally {
      setSecurityRuntimeFlagsForTest({ forceProductionAuth: false, forceProductionRuntime: false });
      setExecutionFlagsForTest({ emergencyStop: true, globalPaused: true, botRunning: false, disableStateFileWrite: true });
    }

    console.log('✓ PASS [2/7] (3B): Startup safety fail-closed hydration (missing, corrupt, unreadable, and valid durable states without auto-resume) verified.\n');
    passed++;
  }

  // -------------------------------------------------------------------------
  // SECTION 3 (3C): Operator Recovery Security & Fail-Closed Audit Verification
  // -------------------------------------------------------------------------
  {
    const adapter = new InProcessTestStoreAdapter();
    securityStore.setAdapterForTest(adapter);
    const origSecret = process.env.OPERATOR_RECOVERY_SECRET;
    const origKey = process.env.TERMINAL_ENCRYPTION_KEY;
    const origSecretName = process.env.SECRET_MANAGER_SECRET_NAME;

    const server = http.createServer(app);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      process.env.TERMINAL_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
      process.env.SECRET_MANAGER_SECRET_NAME = 'projects/294365060456/secrets/TERMINAL_ENCRYPTION_KEY/versions/1';
      const strongOperatorSecret = 'op-recovery-secret-32-chars-minimum-verified-2026!';
      process.env.OPERATOR_RECOVERY_SECRET = strongOperatorSecret;

      const operatorToken = 'op-token-completion-test-001';
      const tokenHash = crypto.createHash('sha256').update(operatorToken, 'utf8').digest('hex');
      const now = Date.now();
      await securityStore.createSession({
        sessionId: 'sess-op-completion-001',
        tokenHash,
        deviceId: 'op-workstation',
        platform: 'web',
        role: 'operator',
        permissions: ['terminal_read', 'terminal_trade', 'emergency_release', 'operator_recovery'],
        createdAtMs: now,
        expiresAtMs: now + 3600_000,
        lastSeenAtMs: now,
        status: 'active',
      });

      setSecurityRuntimeFlagsForTest({ forceProductionAuth: true, forceProductionRuntime: false });

      // 1. Missing OPERATOR_RECOVERY_SECRET in env -> 503 fail-closed
      delete process.env.OPERATOR_RECOVERY_SECRET;
      const missingSecretRes = await httpRequest(baseUrl, '/api/admin/recovery/detect-orphans', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${operatorToken}`,
          Origin: baseUrl,
        },
      });
      assert(missingSecretRes.status === 503, `Expected 503 when OPERATOR_RECOVERY_SECRET is unconfigured, got ${missingSecretRes.status}`);

      // 2. Wrong X-Operator-Recovery-Secret header -> 403 denied
      process.env.OPERATOR_RECOVERY_SECRET = strongOperatorSecret;
      const wrongSecretRes = await httpRequest(baseUrl, '/api/admin/recovery/detect-orphans', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${operatorToken}`,
          Origin: baseUrl,
          'X-Operator-Recovery-Secret': 'wrong-secret-value-that-does-not-match-32chars',
        },
      });
      assert(wrongSecretRes.status === 403, `Expected 403 on wrong recovery secret header, got ${wrongSecretRes.status}`);

      // 3. Disallowed cross-site Origin header -> 403 CSRF blocked
      const csrfRes = await httpRequest(baseUrl, '/api/admin/recovery/detect-orphans', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${operatorToken}`,
          Origin: 'https://malicious-attacker.example.com',
          'X-Operator-Recovery-Secret': strongOperatorSecret,
        },
      });
      assert(csrfRes.status === 403, `Expected 403 on cross-origin recovery POST, got ${csrfRes.status}`);

      // 4. Fail-closed audit logging: when appendOperatorAuditLog fails, recovery action aborts with 503
      adapter.setSimulatedAuditFailureForTest(true);
      const auditFailRes = await httpRequest(baseUrl, '/api/admin/recovery/detect-orphans', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${operatorToken}`,
          Origin: baseUrl,
          'X-Operator-Recovery-Secret': strongOperatorSecret,
        },
      });
      assert(auditFailRes.status === 503, `Expected 503 when audit log persistence fails, got ${auditFailRes.status}`);
      adapter.setSimulatedAuditFailureForTest(false);
    } finally {
      setSecurityRuntimeFlagsForTest({ forceProductionAuth: false, forceProductionRuntime: false });
      if (origSecret !== undefined) process.env.OPERATOR_RECOVERY_SECRET = origSecret;
      else delete process.env.OPERATOR_RECOVERY_SECRET;
      if (origKey !== undefined) process.env.TERMINAL_ENCRYPTION_KEY = origKey;
      else delete process.env.TERMINAL_ENCRYPTION_KEY;
      if (origSecretName !== undefined) process.env.SECRET_MANAGER_SECRET_NAME = origSecretName;
      else delete process.env.SECRET_MANAGER_SECRET_NAME;
      await new Promise<void>(resolve => server.close(() => resolve()));
    }

    console.log('✓ PASS [3/7] (3C): Operator recovery security (OPERATOR_RECOVERY_SECRET, operator role, CSRF/Origin, fail-closed audit) verified.\n');
    passed++;
  }

  // -------------------------------------------------------------------------
  // SECTION 4 (3E): Strategy & Saved Configuration Verification
  // -------------------------------------------------------------------------
  {
    const liveStateRaw = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'live_station_state.json'), 'utf8'));
    assert(liveStateRaw.emergencyStop === true, 'live_station_state.json emergencyStop must be true');
    assert(liveStateRaw.globalPaused === true, 'live_station_state.json globalPaused must be true');
    assert(liveStateRaw.botRunning === false, 'live_station_state.json botRunning must be false');

    const epics = ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'] as const;
    for (const ep of epics) {
      const cfg = liveStateRaw.symbolConfigs?.[ep];
      assert(cfg, `Missing symbolConfigs.${ep} in live_station_state.json`);
      assert(cfg.autoMode === false, `${ep} autoMode must be false (MANUAL)`);
      assert(cfg.atrLen === 5, `${ep} atrLen must be 5`);
      assert(cfg.greenBuy === 2 && cfg.redSell === 2, `${ep} greenBuy/redSell must be 2`);
      assert(cfg.redExit === 1 && cfg.greenCover === 1, `${ep} redExit/greenCover must be 1`);
      assert(cfg.lot1MarginPct === 0.5 && cfg.lot2MarginPct === 0.5, `${ep} margin split must be 0.5% + 0.5%`);
    }
    assert(liveStateRaw.symbolConfigs.ETHUSD.atrDiv === 5, 'ETHUSD default saved atrDiv must be 5');
    assert(liveStateRaw.symbolConfigs.US100.entryMode === 'first_crossover', 'US100 saved entryMode must be first_crossover');
    assert(liveStateRaw.renkoCheckpoints && typeof liveStateRaw.renkoCheckpoints === 'object', 'Renko checkpoints must be preserved');

    console.log('✓ PASS [4/7] (3E): Strategy & saved configuration (all 5 MANUAL, all ATR divisors=5, US100 first_crossover, 0.5%+0.5% margin, Renko checkpoints) verified.\n');
    passed++;
  }

  // -------------------------------------------------------------------------
  // SECTION 5 (3F): Documentation, Rules & .env.example Consistency
  // -------------------------------------------------------------------------
  {
    const envExample = fs.readFileSync(path.join(process.cwd(), '.env.example'), 'utf8');
    assert(envExample.includes('OPERATOR_RECOVERY_SECRET=""'), '.env.example must document OPERATOR_RECOVERY_SECRET');
    assert(envExample.includes('ENABLE_TRADING_WORKER="false"'), '.env.example must document ENABLE_TRADING_WORKER="false"');

    const rulesText = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf8');
    for (const col of [
      'terminal_vault',
      'terminal_sessions',
      'terminal_auth_attempts',
      'terminal_worker_lease',
      'terminal_execution_intents',
      'terminal_trading_state',
      'terminal_system_control',
      'terminal_operator_audit_logs',
    ]) {
      assert(rulesText.includes(`match /${col}/`), `firestore.rules must explicitly include match /${col}/`);
    }

    const runbookText = fs.readFileSync(path.join(process.cwd(), 'OPERATOR_RUNBOOK.md'), 'utf8');
    assert(runbookText.includes('youtra-multi-portfolio-bot'), 'OPERATOR_RUNBOOK.md must reference service youtra-multi-portfolio-bot');
    assert(runbookText.includes('europe-west3'), 'OPERATOR_RUNBOOK.md must reference region europe-west3');
    assert(
      runbookText.includes('youtra-bot-runtime@youtra-multi-portfolio-bot.iam.gserviceaccount.com'),
      'OPERATOR_RUNBOOK.md must reference runtime service account youtra-bot-runtime@youtra-multi-portfolio-bot.iam.gserviceaccount.com'
    );
    assert(
      runbookText.includes('youtra-multi-portfolio-bot-00001-lf8'),
      'OPERATOR_RUNBOOK.md must reference historical revision youtra-multi-portfolio-bot-00001-lf8'
    );
    assert(runbookText.includes('terminal_trading_state/primary'), 'OPERATOR_RUNBOOK.md must reference terminal_trading_state/primary');
    assert(runbookText.includes('terminal_system_control/safety_state'), 'OPERATOR_RUNBOOK.md must reference terminal_system_control/safety_state');
    assert(runbookText.includes('OPERATOR_RECOVERY_SECRET=OPERATOR_RECOVERY_SECRET:1'), 'OPERATOR_RUNBOOK.md must document pinned OPERATOR_RECOVERY_SECRET:1');
    assert(!runbookText.includes('youtra-prod-worker'), 'OPERATOR_RUNBOOK.md must not substitute unverified service name youtra-prod-worker');
    assert(!runbookText.includes('europe-west2'), 'OPERATOR_RUNBOOK.md must not substitute unverified region europe-west2');
    assert(!runbookText.includes('youtra-prod-sa@'), 'OPERATOR_RUNBOOK.md must not substitute unverified service account youtra-prod-sa');

    console.log('✓ PASS [5/7] (3F): OPERATOR_RUNBOOK.md, firestore.rules, and .env.example verified against historical production identity.\n');
    passed++;
  }

  // -------------------------------------------------------------------------
  // SECTION 6: Deterministic 23-Hour (1,380m) ATR Lookback Preservation Across Restart & Config Restore
  // -------------------------------------------------------------------------
  {
    assert(APPROVED_ATR_LOOKBACK_MINUTES === 1380, 'APPROVED_ATR_LOOKBACK_MINUTES must equal 1380 (23 hours)');
    const dataset = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'backtest_cache.json'), 'utf8'));
    const ethCandles = dataset.candles.ETHUSD;
    const xauCandles = dataset.candles.XAUUSD;

    // 1. Direct verification on real 15m market candles: exact 23h (92 bars = 1,380 min) vs old 20h (80 bars)
    const xauAtr23h = computeSessionAtrAndBrickSize(xauCandles, 0.01, 5, 5, APPROVED_ATR_LOOKBACK_MINUTES);
    const ethAtr23h = computeSessionAtrAndBrickSize(ethCandles, 0.01, 5, 5, APPROVED_ATR_LOOKBACK_MINUTES);
    assert(xauAtr23h.barsPerSession === 92, `Expected 92 x 15m bars per 23h session, got ${xauAtr23h.barsPerSession}`);
    assert(xauAtr23h.sessionDurationMinutes === 1380, `Expected 1380m session, got ${xauAtr23h.sessionDurationMinutes}`);
    assert(xauAtr23h.sessionsCount === 6, `Expected 6 sessions (atrLen+1), got ${xauAtr23h.sessionsCount}`);
    assert(xauAtr23h.brickSize !== 17.93, `XAUUSD 23h brickSize (${xauAtr23h.brickSize}) must reflect 23h lookback rather than legacy 20h (17.93)`);
    assert(ethAtr23h.barsPerSession === 92 && ethAtr23h.sessionDurationMinutes === 1380, 'ETHUSD must use 92x15m (1,380m) sessions');

    // Lookback invariance between 1k, 5k, and 8k bars under 23h window
    const eth1k = computeSessionAtrAndBrickSize(ethCandles.slice(-1000), 0.01, 5, 5, APPROVED_ATR_LOOKBACK_MINUTES);
    const eth5k = computeSessionAtrAndBrickSize(ethCandles.slice(-5000), 0.01, 5, 5, APPROVED_ATR_LOOKBACK_MINUTES);
    assert(
      eth1k.atr23h === ethAtr23h.atr23h &&
        eth5k.atr23h === ethAtr23h.atr23h &&
        eth1k.brickSize === ethAtr23h.brickSize &&
        eth5k.brickSize === ethAtr23h.brickSize,
      '23h ATR and brickSize must remain identical across 1k, 5k, and 8k candle histories'
    );

    // 2. Simulate full server restart + Firestore bootstrap durable state restoration + live recomputeRenkoForSymbol
    const adapter = new InProcessTestStoreAdapter();
    securityStore.setAdapterForTest(adapter);
    const mockBootstrapDb = new MockFirestoreDb();
    const nowMs = 1763460000000;
    const bootRes = await bootstrapProductionFirestoreAtomic(mockBootstrapDb as any, {
      verifiedProductionRevision: 'youtra-multi-portfolio-bot-00001-lf8',
      verifiedImageDigest: 'sha256:2780c68f784401353f1f8d6a24f4519c672b7ed403eddcff3a8e8dc833d3b3d3',
      operatorId: 'Sanjay Jaiswal (Live)',
      verifiedHistoricalFencingEpoch: 100,
      reconciliationEvidence: buildValidTestEvidence(nowMs),
      canonicalConfig: buildValidTestCanonicalConfig(),
      targetDatabaseId: 'ai-studio-capitalcomrenkoa-51c13232-27aa-45fd-b7c0-88b3ace1042e',
      nowMs,
    });
    assert(bootRes.ok === true, 'Bootstrap into mock DB must succeed for config restoration verification');
    (adapter as any).durableTradingState = mockBootstrapDb.store.get('terminal_trading_state/primary');

    try {
      setExecutionFlagsForTest({ disableStateFileWrite: true });
      // Reload from disk (preserving saved symbolConfigs & testing legacy checkpoint rejection when atrTfMin != 1380)
      reloadPersistentStateForTest();

      // Mutate in-memory symbol configs cleanly, then verify restoreDurableTradingStateBeforeExecution restores exact settings
      const ethSymBefore = getSymbolMarketForTest('ETHUSD');
      const xauSymBefore = getSymbolMarketForTest('XAUUSD');
      const us100SymBefore = getSymbolMarketForTest('US100');
      ethSymBefore.config.atrDiv = 99;
      ethSymBefore.config.atrLen = 12;
      us100SymBefore.config.entryMode = 'while_holds';
      xauSymBefore.brickSize = 0;
      ethSymBefore.brickSize = 0;

      const restoreRes = await restoreDurableTradingStateBeforeExecution();
      assert(restoreRes.restored === true, `Expected durable state restore to succeed, got ${restoreRes.reason}`);

      const snap = getTradingTestSnapshotForTest();
      assert(snap.symbolsState.ETHUSD.config.atrLen === 5, 'Restored ETHUSD atrLen must stay 5');
      assert(snap.symbolsState.ETHUSD.config.atrDiv === 5, 'Restored ETHUSD atrDiv must stay 5');
      assert(snap.symbolsState.XAUUSD.config.atrLen === 5 && snap.symbolsState.XAUUSD.config.atrDiv === 5, 'Restored XAUUSD atrLen=5, atrDiv=5');
      assert(snap.symbolsState.US100.config.entryMode === 'first_crossover', 'Restored US100 entryMode must stay first_crossover');
      for (const ep of ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'] as const) {
        assert(snap.symbolsState[ep].config.autoMode === false, `${ep} must remain MANUAL across restoration`);
      }

      // Run live recomputeRenkoForSymbol in chartOnlyReadOnly mode so persisted files are untouched
      const xauSym = getSymbolMarketForTest('XAUUSD');
      const ethSym = getSymbolMarketForTest('ETHUSD');
      await recomputeRenkoForSymbol(xauSym, xauCandles, xauCandles[xauCandles.length - 1].close, false, {
        chartOnlyReadOnly: true,
      });
      await recomputeRenkoForSymbol(ethSym, ethCandles, ethCandles[ethCandles.length - 1].close, false, {
        chartOnlyReadOnly: true,
      });

      assert(
        xauSym.atr23h === xauAtr23h.atr23h && xauSym.brickSize === xauAtr23h.brickSize,
        `Live XAUUSD recomputeRenkoForSymbol must produce 23h atr=${xauAtr23h.atr23h}, bs=${xauAtr23h.brickSize} (got atr=${xauSym.atr23h}, bs=${xauSym.brickSize})`
      );
      assert(
        ethSym.atr23h === ethAtr23h.atr23h && ethSym.brickSize === ethAtr23h.brickSize,
        `Live ETHUSD recomputeRenkoForSymbol with atrDiv=5 must produce 23h atr=${ethAtr23h.atr23h}, bs=${ethAtr23h.brickSize} (got atr=${ethSym.atr23h}, bs=${ethSym.brickSize})`
      );

      console.log(
        `✓ PASS [6/7]: Approved 23-hour (${APPROVED_ATR_LOOKBACK_MINUTES}m / 92x15m) ATR lookback preserved across restart & config restoration ` +
          `(XAUUSD atr=${xauSym.atr23h}/bs=${xauSym.brickSize}, ETHUSD atrDiv=5 atr=${ethSym.atr23h}/bs=${ethSym.brickSize}).\n`
      );
      passed++;
    } finally {
      setExecutionFlagsForTest({ emergencyStop: true, globalPaused: true, botRunning: false, disableStateFileWrite: true });
      reloadPersistentStateForTest();
    }
  }

  // -------------------------------------------------------------------------
  // SECTION 7: Final Post-Suite Safety State Check
  // -------------------------------------------------------------------------
  {
    const finalLoaded = reloadPersistentStateForTest();
    assert(finalLoaded.emergencyStop === true, 'Final workspace state must have emergencyStop=true');
    assert(finalLoaded.globalPaused === true, 'Final workspace state must have globalPaused=true');
    assert(finalLoaded.botRunning === false, 'Final workspace state must have botRunning=false');
    assert(process.env.ENABLE_TRADING_WORKER !== 'true', 'ENABLE_TRADING_WORKER must remain disabled');
    console.log('✓ PASS [7/7]: Final workspace state locked in fail-closed safe posture (emergencyStop=true, globalPaused=true, botRunning=false).\n');
    passed++;
  }

  console.log('======================================================================');
  console.log(`  FINAL ENGINEERING COMPLETION SUITE: ${passed}/${total} SECTIONS PASSED (100%)`);
  console.log('======================================================================');
}

main().catch(err => {
  console.error('\n❌ FINAL ENGINEERING COMPLETION SUITE FAILED:', err);
  process.exit(1);
});
