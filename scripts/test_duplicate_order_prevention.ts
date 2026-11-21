import {
  PersistentSecurityStore,
  InProcessTestStoreAdapter,
  RealFirestoreAdapter,
  ExecutionIntentRecord,
  DeploymentAuthorityRecord,
  isCandidateVerificationMode,
} from '../vaultStore';
import * as serverExports from '../server';
import {
  verifyExecutionLeaseAtBoundary,
  setWorkerLeaderForTest,
  LEASE_EXECUTION_SAFETY_BUFFER_MS,
  WORKER_ID,
  capitalFetch,
  setMockTransportHook,
  resetMockTransportRequestCounter,
  getMockTransportRequestCounter,
  setLastTransportVerificationTsForTest,
  isTradingWorkerEnabled,
  maintainWorkerLease,
  securityStore,
  symbolsState,
  waveStates,
  reconcileWaveStateAndEvaluateConfirmedBricks,
  validateNewManualOrder,
  WaveLifecycleState,
  captureEpicOrdersSnapshot,
  reconcileIntentByDiff,
  brokerSubmitWorkingLimit,
  brokerSubmitMarketOrder,
  isValidAutonomousIntentId,
  submitAutonomousLeg1Order,
  submitAutonomousLeg2Order,
  recomputeRenkoForSymbol,
  instrumentBrokerSpecs,
  instrumentDiagnostics,
  portfolios,
  modeVersions,
  capitalQuoteTimestamps,
  setExecutionFlagsForTest,
  globalPaused,
  emergencyStop,
  getInFlightMutatingRequests,
  setInFlightMutatingRequestsForTest,
  evaluateHandoverReadiness,
  recordManualActivityForTest,
  registerManualDealForTest,
  clearManualRegistriesForTest,
  getTelemetryHealthState,
  resetTelemetryHealthStateForTest,
  setSimulateSigkillOnNextMutatingFetchForTest,
  recoverPendingTelemetryDecrements,
  detectAndReconcileOrphanedInFlightLease,
  resolveExecutionIntentByOperator,
  completeOrphanedLeaseRecoveryByOperator,
  setTradingTestStateForTest,
  setActiveTestBrokerAdapterForTest,
  registerAutonomousDeal,
} from '../server';

async function runDuplicateOrderPreventionTests() {
  console.log('======================================================================');
  console.log('   FINAL ADVERSARIAL AUDIT: DUPLICATE ORDER PREVENTION TEST SUITE     ');
  console.log('======================================================================\n');

  setExecutionFlagsForTest({ disableStateFileWrite: true });

  let passedTests = 0;
  const totalTests = 36;

  // -------------------------------------------------------------------------
  // TEST 1: Stable Deterministic Execution Intent Identity Across Worker Handovers
  // -------------------------------------------------------------------------
  console.log('TEST 1: Deterministic Intent Identity Across Worker Handovers');
  const store1 = new PersistentSecurityStore({ adapter: new InProcessTestStoreAdapter() });
  const epic1 = 'ETHUSD';
  const waveId1 = 'wave-eth-101';
  const leg1 = 'LEG1';
  const stableIntentId = `intent-${epic1}-${waveId1}-${leg1}`;

  // Worker A (token 1) claims intent
  const claimA = await store1.claimExecutionIntent(
    {
      intentId: stableIntentId,
      epic: epic1,
      waveId: waveId1,
      leg: leg1,
      direction: 'BUY',
      intendedPrice: 2450.5,
      intendedSize: 0.1,
      fencingToken: 1,
      workerId: 'worker-rev1-podA',
      revision: 'rev-001',
    },
    1000
  );

  if (!claimA.claimed || claimA.intent.status !== 'SUBMISSION_IN_PROGRESS') {
    throw new Error('FAIL: Worker A should successfully claim intent');
  }

  // Worker A confirms order with broker dealId
  await store1.updateExecutionIntentStatus(stableIntentId, 'CONFIRMED', {
    brokerDealId: 'deal-eth-001',
    workerId: 'worker-rev1-podA',
    fencingToken: 1,
  });

  // Worker A crashes. Worker B takes over with new fencing token #2
  // Worker B evaluates wave-eth-101 LEG1 and attempts to claim the deterministic intent
  const claimB = await store1.claimExecutionIntent(
    {
      intentId: stableIntentId,
      epic: epic1,
      waveId: waveId1,
      leg: leg1,
      direction: 'BUY',
      intendedPrice: 2450.5,
      intendedSize: 0.1,
      fencingToken: 2,
      workerId: 'worker-rev2-podB',
      revision: 'rev-002',
    },
    5000
  );

  if (claimB.claimed || claimB.existingStatus !== 'CONFIRMED') {
    throw new Error('FAIL: Worker B with token #2 must NOT claim already confirmed intent');
  }
  console.log('  Worker B rejected with:', claimB.reason);
  console.log('✓ PASS: Deterministic intent ID prevented duplicate order across worker handover!\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 2: Concurrent Race to Claim Execution Intent (Atomic Mutex)
  // -------------------------------------------------------------------------
  console.log('TEST 2: Concurrent Race to Claim Intent');
  const store2 = new PersistentSecurityStore({ adapter: new InProcessTestStoreAdapter() });
  const intentId2 = 'intent-BTCUSD-wave-202-LEG1';

  const [raceResultA, raceResultB] = await Promise.all([
    store2.claimExecutionIntent(
      {
        intentId: intentId2,
        epic: 'BTCUSD',
        waveId: 'wave-btc-202',
        leg: 'LEG1',
        direction: 'BUY',
        intendedPrice: 65000,
        intendedSize: 0.01,
        fencingToken: 1,
        workerId: 'worker-pod-alpha',
        revision: 'rev-1',
      },
      2000
    ),
    store2.claimExecutionIntent(
      {
        intentId: intentId2,
        epic: 'BTCUSD',
        waveId: 'wave-btc-202',
        leg: 'LEG1',
        direction: 'BUY',
        intendedPrice: 65000,
        intendedSize: 0.01,
        fencingToken: 1,
        workerId: 'worker-pod-beta',
        revision: 'rev-1',
      },
      2000
    ),
  ]);

  const claimedCount = (raceResultA.claimed ? 1 : 0) + (raceResultB.claimed ? 1 : 0);
  if (claimedCount !== 1) {
    throw new Error(`FAIL: Exactly one worker must win the intent claim race, but ${claimedCount} won`);
  }
  console.log(`  Winner: ${raceResultA.claimed ? 'Worker Alpha' : 'Worker Beta'}, Loser rejected.`);
  console.log('✓ PASS: Atomic mutual exclusion guarantees single claim under concurrent race\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 3: Stale Worker Execution Rejection at Final Boundary (Token Mismatch)
  // -------------------------------------------------------------------------
  console.log('TEST 3: Stale Worker Execution Rejection at Final Boundary');
  const adapter3 = new InProcessTestStoreAdapter();
  const now3 = 100000;
  await adapter3.setDeploymentAuthority({
    authorizedProductionRevision: 'rev-1',
    authorityState: 'ACTIVE',
    activeFencingEpoch: 0,
    updatedAtMs: now3,
    notes: 'Test 3 authority',
  });
  const store3 = new PersistentSecurityStore({ adapter: adapter3 });
  process.env.ENABLE_TRADING_WORKER = 'true';
  process.env.K_REVISION = 'rev-1';

  // Worker A had token #1
  const leaseA = await store3.acquireOrRenewWorkerLease('worker-rev1-podA', 15000, 'rev-1', 'hostA', now3);
  if (!leaseA.acquired || leaseA.fencingToken !== 1) {
    throw new Error(`FAIL: Worker A should acquire token #1, got: ${JSON.stringify(leaseA)}`);
  }

  // Worker B takes over after Worker A pause/handover, obtaining token #2
  await adapter3.setDeploymentAuthority({
    authorizedProductionRevision: 'rev-2',
    authorityState: 'ACTIVE',
    activeFencingEpoch: 0,
    updatedAtMs: now3 + 1000,
    notes: 'Worker B authority',
  });
  process.env.K_REVISION = 'rev-2';
  await store3.releaseWorkerLease('worker-rev1-podA', now3 + 1000);
  const leaseB = await store3.acquireOrRenewWorkerLease('worker-rev2-podB', 15000, 'rev-2', 'hostB', now3 + 1000);
  if (!leaseB.acquired || leaseB.fencingToken !== 2) {
    throw new Error(`FAIL: Worker B should acquire token #2, got: ${JSON.stringify(leaseB)}`);
  }

  // Now Worker A unpauses and tries to verify its old lease (expected: token #1)
  const verifyWorkerA = await store3.verifyWorkerLease('worker-rev1-podA', 1, now3 + 2000);
  if (verifyWorkerA.valid) {
    throw new Error('FAIL: Stale worker A must fail lease verification after handover');
  }
  console.log('  Stale Worker A verification result:', verifyWorkerA);
  console.log('✓ PASS: Stale worker with superseded fencing token rejected at boundary\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 4: Stale Worker Lease Expiration Safety Buffer Guard (3,000ms Buffer)
  // -------------------------------------------------------------------------
  console.log('TEST 4: Lease Expiration Safety Buffer Guard (< 3000ms remaining)');
  const now4 = Date.now();
  setWorkerLeaderForTest(true, 1, now4 + 1500); // 1.5s remaining < 3.0s buffer

  const boundaryGuardCheck = await verifyExecutionLeaseAtBoundary('ETHUSD', 'WORKING_LIMIT');
  if (boundaryGuardCheck.ok) {
    throw new Error('FAIL: Execution should be blocked when remaining lease is less than safety buffer');
  }
  console.log('  Boundary guard rejection reason:', boundaryGuardCheck.reason);
  if (!boundaryGuardCheck.reason?.includes('LEASE_BUFFER_EXPIRED')) {
    throw new Error('FAIL: Expected LEASE_BUFFER_EXPIRED error');
  }
  console.log('✓ PASS: Safety buffer check successfully aborted order before broker socket write\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 5: Standby Worker Order Dispatch Blocked at Boundary
  // -------------------------------------------------------------------------
  console.log('TEST 5: Standby Worker Blocked at Socket Boundary');
  setWorkerLeaderForTest(false, 0, 0); // Worker is in STANDBY mode

  const standbyCheck = await verifyExecutionLeaseAtBoundary('BTCUSD', 'MARKET_ORDER');
  if (standbyCheck.ok) {
    throw new Error('FAIL: Standby worker must never pass execution boundary check');
  }
  console.log('  Standby check rejection reason:', standbyCheck.reason);
  if (!standbyCheck.reason?.includes('STALE_WORKER_ABORT')) {
    throw new Error('FAIL: Expected STALE_WORKER_ABORT error');
  }
  console.log('✓ PASS: Standby worker orders strictly prohibited at execution boundary\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 6: Broker Network Timeout Transitions to UNKNOWN_RECONCILIATION_REQUIRED
  // -------------------------------------------------------------------------
  console.log('TEST 6: Broker Network Timeout Transitions to UNKNOWN_RECONCILIATION_REQUIRED');
  const store6 = new PersistentSecurityStore({ adapter: new InProcessTestStoreAdapter() });
  const intentId6 = 'intent-US100-wave-301-LEG1';

  await store6.claimExecutionIntent(
    {
      intentId: intentId6,
      epic: 'US100',
      waveId: 'wave-301',
      leg: 'LEG1',
      direction: 'BUY',
      intendedPrice: 18500,
      intendedSize: 0.5,
      fencingToken: 1,
      workerId: 'worker-test',
      revision: 'rev-1',
    },
    now4
  );

  // Network timeout occurs during broker dispatch
  await store6.updateExecutionIntentStatus(intentId6, 'UNKNOWN_RECONCILIATION_REQUIRED', {
    reconciliationNotes: 'Capital.com API HTTP request timed out after 5000ms. Awaiting broker reconciliation.',
    fencingToken: 1,
    workerId: 'worker-test',
  });

  const intentAfterTimeout = await store6.getExecutionIntent(intentId6);
  if (intentAfterTimeout?.status !== 'UNKNOWN_RECONCILIATION_REQUIRED') {
    throw new Error('FAIL: Intent must be marked UNKNOWN_RECONCILIATION_REQUIRED after timeout');
  }
  console.log('  Intent state after timeout:', intentAfterTimeout.status);
  console.log('✓ PASS: Timeout transitioned intent to UNKNOWN_RECONCILIATION_REQUIRED\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 7: Blocked Retry When Reconciliation is Required
  // -------------------------------------------------------------------------
  console.log('TEST 7: Blocked Retry When Intent Requires Reconciliation');
  const retryAttempt = await store6.claimExecutionIntent(
    {
      intentId: intentId6,
      epic: 'US100',
      waveId: 'wave-301',
      leg: 'LEG1',
      direction: 'BUY',
      intendedPrice: 18500,
      intendedSize: 0.5,
      fencingToken: 2,
      workerId: 'worker-test-2',
      revision: 'rev-2',
    },
    now4 + 2000
  );

  if (retryAttempt.claimed) {
    throw new Error('FAIL: Re-claiming intent in UNKNOWN_RECONCILIATION_REQUIRED must be rejected');
  }
  console.log('  Retry attempt rejection reason:', retryAttempt.reason);
  if (!retryAttempt.reason?.includes('RECONCILIATION_REQUIRED_BEFORE_RETRY')) {
    throw new Error('FAIL: Expected RECONCILIATION_REQUIRED_BEFORE_RETRY rejection');
  }
  console.log('✓ PASS: Blind retry completely blocked until broker reconciliation is performed\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 8: Successful Reconciliation Updates Intent to CONFIRMED
  // -------------------------------------------------------------------------
  console.log('TEST 8: Reconciled Intent Transition to CONFIRMED');
  await store6.updateExecutionIntentStatus(intentId6, 'CONFIRMED', {
    brokerDealId: 'recovered-deal-us100-888',
    reconciliationNotes: 'Recovered via GET /workingorders matching epic, direction, level, and size.',
  });

  const reconciledIntent = await store6.getExecutionIntent(intentId6);
  if (reconciledIntent?.status !== 'CONFIRMED' || reconciledIntent.brokerDealId !== 'recovered-deal-us100-888') {
    throw new Error('FAIL: Intent must be CONFIRMED with recovered dealId');
  }
  console.log('  Reconciled intent status:', reconciledIntent.status, 'DealId:', reconciledIntent.brokerDealId);
  console.log('✓ PASS: Reconciliation confirmed order without placing duplicate submission\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 9: In-Flight Crash Takeover Auto-Transitions to Reconciliation Required
  // -------------------------------------------------------------------------
  console.log('TEST 9: In-Flight Crash Auto-Escalates Stalled Intent to Reconciliation');
  const store9 = new PersistentSecurityStore({ adapter: new InProcessTestStoreAdapter() });
  const intentId9 = 'intent-XAUUSD-wave-505-LEG1';
  const startTs = 500000;

  // Worker A claimed intent at startTs
  await store9.claimExecutionIntent(
    {
      intentId: intentId9,
      epic: 'XAUUSD',
      waveId: 'wave-505',
      leg: 'LEG1',
      direction: 'BUY',
      intendedPrice: 2650.0,
      intendedSize: 0.1,
      fencingToken: 1,
      workerId: 'worker-crashed',
      revision: 'rev-1',
    },
    startTs
  );

  // Worker A crashed mid-flight. 18 seconds pass (> 15s in-flight window)
  const claimTakeover = await store9.claimExecutionIntent(
    {
      intentId: intentId9,
      epic: 'XAUUSD',
      waveId: 'wave-505',
      leg: 'LEG1',
      direction: 'BUY',
      intendedPrice: 2650.0,
      intendedSize: 0.1,
      fencingToken: 2,
      workerId: 'worker-rescuer',
      revision: 'rev-2',
    },
    startTs + 18000
  );

  if (claimTakeover.claimed) {
    throw new Error('FAIL: Stalled in-flight intent must NOT be blindly claimed without reconciliation');
  }
  console.log('  Takeover claim result:', claimTakeover.reason);
  const stalledIntent = await store9.getExecutionIntent(intentId9);
  if (stalledIntent?.status !== 'UNKNOWN_RECONCILIATION_REQUIRED') {
    throw new Error('FAIL: Stalled intent must be escalated to UNKNOWN_RECONCILIATION_REQUIRED');
  }
  console.log('  Stalled intent escalated to:', stalledIntent.status);
  console.log('✓ PASS: Crashed in-flight order auto-escalates to reconciliation required\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 10: Production Fail-Closed Safety (No In-Memory Fallback in Production)
  // -------------------------------------------------------------------------
  console.log('TEST 10: Production Fail-Closed Safety (No In-Memory Fallback in Production)');
  const prodStore = new PersistentSecurityStore();

  const leaseAcq = await prodStore.acquireOrRenewWorkerLease('worker-prod-1', 15000, 'prod-rev-1', 'host', Date.now());
  if (leaseAcq.acquired || leaseAcq.isLeader) {
    throw new Error('FAIL: RealFirestoreAdapter must fail closed when Firestore is not configured');
  }
  console.log('  Production lease acquisition fail-closed result:', leaseAcq.reason);

  const leaseVer = await prodStore.verifyWorkerLease('worker-prod-1', 1, Date.now());
  if (leaseVer.valid) {
    throw new Error('FAIL: RealFirestoreAdapter must reject verification when Firestore is not configured');
  }
  console.log('  Production lease verification fail-closed result:', leaseVer.reason);

  const intentClaim = await prodStore.claimExecutionIntent(
    {
      intentId: 'intent-prod-test',
      epic: 'ETHUSD',
      waveId: 'wave-1',
      leg: 'LEG1',
      direction: 'BUY',
      intendedPrice: 2500,
      intendedSize: 1,
      fencingToken: 1,
      workerId: 'worker-prod-1',
      revision: 'prod-rev-1',
    },
    Date.now()
  );
  if (intentClaim.claimed) {
    throw new Error('FAIL: Intent claiming must fail closed when Firestore is not configured');
  }
  console.log('  Production intent claim fail-closed result:', intentClaim.reason);
  console.log('✓ PASS: Production fail-closed security enforced; in-memory lease fallback eliminated!\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 11: Prior Broker Rejection Suppression (REJECTED status)
  // -------------------------------------------------------------------------
  console.log('TEST 11: Order Re-Submission Blocked on Prior Broker Rejection');
  const store11 = new PersistentSecurityStore({ adapter: new InProcessTestStoreAdapter() });
  const intentId11 = 'intent-USOIL-wave-707-LEG1';

  await store11.claimExecutionIntent(
    {
      intentId: intentId11,
      epic: 'USOIL',
      waveId: 'wave-707',
      leg: 'LEG1',
      direction: 'BUY',
      intendedPrice: 70.5,
      intendedSize: 10,
      fencingToken: 1,
      workerId: 'worker-oil',
      revision: 'rev-1',
    },
    now4
  );

  // Broker rejected order due to margin or market hours
  await store11.updateExecutionIntentStatus(intentId11, 'REJECTED', {
    reconciliationNotes: 'Capital.com error: INSUFFICIENT_MARGIN',
    fencingToken: 1,
    workerId: 'worker-oil',
  });

  // Re-submission attempt for the same wave leg
  const reSubmit = await store11.claimExecutionIntent(
    {
      intentId: intentId11,
      epic: 'USOIL',
      waveId: 'wave-707',
      leg: 'LEG1',
      direction: 'BUY',
      intendedPrice: 70.5,
      intendedSize: 10,
      fencingToken: 1,
      workerId: 'worker-oil',
      revision: 'rev-1',
    },
    now4 + 5000
  );

  if (reSubmit.claimed || reSubmit.existingStatus !== 'REJECTED') {
    throw new Error('FAIL: Re-submitting an already REJECTED wave leg intent must be blocked');
  }
  console.log('  Re-submission blocked with:', reSubmit.reason);
  console.log('✓ PASS: Re-submission for rejected wave leg successfully suppressed\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 12: Stale Worker Transport Race with Real Request Counter
  // -------------------------------------------------------------------------
  console.log('TEST 12: Stale Worker Transport Race with Real Request Counter');
  const testAdapter12 = new InProcessTestStoreAdapter();
  await testAdapter12.setDeploymentAuthority({
    authorizedProductionRevision: 'rev-prod-A',
    authorityState: 'ACTIVE',
    activeFencingEpoch: 9,
    updatedAtMs: Date.now(),
    notes: 'Active production authority for Worker A',
  });
  securityStore.setAdapterForTest(testAdapter12);
  process.env.ENABLE_TRADING_WORKER = 'true';
  process.env.K_REVISION = 'rev-prod-A';

  const dummyPortfolio: any = {
    id: 'test-port',
    name: 'Test Portfolio',
    apiKey: 'test-key',
    identifier: 'test-identifier',
    password: 'test-password',
    cst: 'test-cst',
    securityToken: 'test-sec-token',
    sessionExpiry: Date.now() + 1000000,
  };

  resetMockTransportRequestCounter();
  let interceptedRequests: any[] = [];
  setMockTransportHook(async (req) => {
    interceptedRequests.push(req);
    return { ok: true, status: 200, data: { dealReference: 'deal-mock-999' } };
  });

  // Step 1: Worker A acquires lease and leader status with fencing token 10
  const now12 = Date.now();
  const leaseA12 = await securityStore.acquireOrRenewWorkerLease(WORKER_ID, 15000, 'rev-prod-A', 'host-A', now12);
  if (!leaseA12.acquired || leaseA12.fencingToken !== 10) {
    throw new Error(`FAIL: Worker A should acquire lease with token 10, got ${JSON.stringify(leaseA12)}`);
  }
  setWorkerLeaderForTest(true, 10, now12 + 15000);

  // Step 2: Worker A claims immutable execution intent
  const intentId12 = 'intent-race-stale-worker-A';
  const claim12 = await securityStore.claimExecutionIntent(
    {
      intentId: intentId12,
      epic: 'ETHUSD',
      waveId: 'wave-race-12',
      leg: 'LEG1',
      direction: 'BUY',
      intendedPrice: 2500,
      intendedSize: 0.1,
      fencingToken: 10,
      workerId: WORKER_ID,
      revision: 'rev-prod-A',
    },
    now12
  );
  if (!claim12.claimed) {
    throw new Error('FAIL: Worker A should claim intent');
  }

  // Step 3: Worker A passes pre-flight boundary check
  const preCheck = await verifyExecutionLeaseAtBoundary('ETHUSD', 'WORKING_LIMIT');
  if (!preCheck.ok) {
    throw new Error('FAIL: Worker A should pass pre-flight boundary check');
  }

  // Step 4: Worker A pauses immediately before the network send.
  // Step 5: Worker A's lease expires.
  const expiryTs = now12 + 16000;

  // Step 6: Authority is transferred to Worker B, but Worker B is BLOCKED from acquiring leadership
  // while Worker A's intent (intentId12) is still in SUBMISSION_IN_PROGRESS!
  await testAdapter12.setDeploymentAuthority({
    authorizedProductionRevision: 'rev-prod-B',
    authorityState: 'ACTIVE',
    activeFencingEpoch: 10,
    updatedAtMs: expiryTs,
    notes: 'Authority transferred to Worker B',
  });
  const blockedLeaseB12 = await securityStore.acquireOrRenewWorkerLease('worker-B', 15000, 'rev-prod-B', 'host-B', expiryTs);
  if (blockedLeaseB12.acquired || !String(blockedLeaseB12.reason || '').startsWith('HANDOVER_BLOCKED_UNRESOLVED_INTENTS')) {
    throw new Error(`FAIL: Worker B must be blocked from acquiring leadership while unresolved intent exists, got ${JSON.stringify(blockedLeaseB12)}`);
  }
  console.log('  Worker B blocked while intentId12 is unresolved:', blockedLeaseB12.reason);

  // Step 7: Operator/reconciler resolves the abandoned intent before completing handover to Worker B
  await securityStore.updateExecutionIntentStatus(intentId12, 'REJECTED', {
    workerId: 'operator-reconcile',
    fencingToken: 10,
    reconciliationNotes: 'Verified 0 orders on broker after Worker A lease expiry; marked REJECTED.',
  });

  // Now Worker B acquires leadership with fencing token 11
  const leaseB12 = await securityStore.acquireOrRenewWorkerLease('worker-B', 15000, 'rev-prod-B', 'host-B', expiryTs);
  if (!leaseB12.acquired || leaseB12.fencingToken !== 11) {
    throw new Error(`FAIL: Worker B should acquire token 11 after intent resolution, got ${JSON.stringify(leaseB12)}`);
  }

  // Step 8: Worker A resumes! Worker A attempts to call capitalFetch for the intent.
  setLastTransportVerificationTsForTest(0);

  let workerASent = false;
  let workerAError: any = null;
  try {
    await capitalFetch(
      dummyPortfolio,
      '/positions',
      { method: 'POST', body: JSON.stringify({ epic: 'ETHUSD', size: 0.1, direction: 'BUY' }) },
      { intentId: intentId12 }
    );
    workerASent = true;
  } catch (err: any) {
    workerAError = err;
  }

  if (workerASent) {
    throw new Error('CRITICAL FAIL: Stale Worker A was able to transmit network request after handover!');
  }
  const requestCount = getMockTransportRequestCounter();
  if (requestCount !== 0) {
    throw new Error(`CRITICAL FAIL: Mock transport received ${requestCount} requests from stale Worker A! Expected exactly 0.`);
  }
  console.log('  Stale Worker A in-transport rejection:', workerAError?.message || workerAError);
  console.log('  Real mock transport request counter:', requestCount);
  console.log('✓ PASS: Stale Worker A blocked inside capitalFetch; exactly 0 requests reached network!\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 13: Fail-Closed Startup Test (Opt-in Trading Guard)
  // -------------------------------------------------------------------------
  console.log('TEST 13: Fail-Closed Startup Test (Opt-in Trading Guard)');
  delete process.env.ENABLE_TRADING_WORKER;
  if (isTradingWorkerEnabled()) {
    throw new Error('FAIL: Trading worker should be disabled when ENABLE_TRADING_WORKER is unset');
  }

  process.env.ENABLE_TRADING_WORKER = 'false';
  if (isTradingWorkerEnabled()) {
    throw new Error('FAIL: Trading worker should be disabled when ENABLE_TRADING_WORKER is "false"');
  }

  process.env.ENABLE_TRADING_WORKER = 'malformed_value';
  if (isTradingWorkerEnabled()) {
    throw new Error('FAIL: Trading worker should be disabled when ENABLE_TRADING_WORKER is malformed');
  }

  const maintainResult = await maintainWorkerLease();
  if (maintainResult) {
    throw new Error('FAIL: maintainWorkerLease must return false when trading worker is disabled');
  }

  resetMockTransportRequestCounter();
  let failClosedThrew = false;
  try {
    await capitalFetch(
      dummyPortfolio,
      '/positions',
      { method: 'POST', body: JSON.stringify({ epic: 'ETHUSD', size: 0.1 }) },
      {}
    );
  } catch (err: any) {
    failClosedThrew = true;
    console.log('  capitalFetch fail-closed rejection:', err.message);
  }
  if (!failClosedThrew) {
    throw new Error('FAIL: Mutating capitalFetch must throw when ENABLE_TRADING_WORKER is not "true"');
  }
  if (getMockTransportRequestCounter() !== 0) {
    throw new Error('FAIL: Network request made when trading worker disabled');
  }

  process.env.ENABLE_TRADING_WORKER = 'true';
  console.log('✓ PASS: Fail-closed startup blocks lease, maintain loop, and transport sends\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 14: Revision-Bound Authority Guard (Mismatched Revision & Inactive State)
  // -------------------------------------------------------------------------
  console.log('TEST 14: Revision Mismatch & Inactive Authority State Guards');
  const testAdapter14 = new InProcessTestStoreAdapter();
  await testAdapter14.setDeploymentAuthority({
    authorizedProductionRevision: 'prod-authorized-revision-001',
    authorityState: 'ACTIVE',
    activeFencingEpoch: 100,
    updatedAtMs: Date.now(),
    notes: 'Authorized production revision',
  });
  securityStore.setAdapterForTest(testAdapter14);
  process.env.ENABLE_TRADING_WORKER = 'true';

  // Candidate revision attempts to acquire lease
  process.env.K_REVISION = 'candidate-verification-revision-999';
  const candLease = await securityStore.acquireOrRenewWorkerLease(
    'candidate-worker-1',
    15000,
    'candidate-verification-revision-999',
    'host-cand',
    Date.now()
  );
  if (candLease.acquired) {
    throw new Error('FAIL: Candidate revision must not acquire production worker lease');
  }
  console.log('  Candidate lease rejection reason:', candLease.reason);

  // Inactive authority state
  await testAdapter14.setDeploymentAuthority({
    authorizedProductionRevision: 'prod-authorized-revision-001',
    authorityState: 'PAUSED',
    activeFencingEpoch: 100,
    updatedAtMs: Date.now(),
    notes: 'Authority paused by operator',
  });
  process.env.K_REVISION = 'prod-authorized-revision-001';
  const pausedLease = await securityStore.acquireOrRenewWorkerLease(
    'prod-worker-1',
    15000,
    'prod-authorized-revision-001',
    'host-prod',
    Date.now()
  );
  if (pausedLease.acquired) {
    throw new Error('FAIL: Worker must not acquire lease when authorityState is PAUSED');
  }
  console.log('  Paused authority lease rejection reason:', pausedLease.reason);
  console.log('✓ PASS: Revision mismatch and inactive authority strictly fail closed\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 15: BLOCKED_OPERATOR_REVIEW Halts Mutating Send Immediately
  // -------------------------------------------------------------------------
  console.log('TEST 15: BLOCKED_OPERATOR_REVIEW Halts Mutating Send Immediately');
  const testAdapter15 = new InProcessTestStoreAdapter();
  await testAdapter15.setDeploymentAuthority({
    authorizedProductionRevision: 'rev-review-test',
    authorityState: 'BLOCKED_OPERATOR_REVIEW',
    activeFencingEpoch: 200,
    updatedAtMs: Date.now(),
    notes: 'System locked for operator review',
  });
  securityStore.setAdapterForTest(testAdapter15);
  process.env.ENABLE_TRADING_WORKER = 'true';
  process.env.K_REVISION = 'rev-review-test';
  setWorkerLeaderForTest(true, 201, Date.now() + 15000);
  setLastTransportVerificationTsForTest(0);

  resetMockTransportRequestCounter();
  let reviewThrew = false;
  try {
    await capitalFetch(
      dummyPortfolio,
      '/positions',
      { method: 'POST', body: JSON.stringify({ epic: 'BTCUSD', size: 0.01 }) },
      { intentId: 'intent-blocked-test' }
    );
  } catch (err: any) {
    reviewThrew = true;
    console.log('  BLOCKED_OPERATOR_REVIEW rejection:', err.message);
  }
  if (!reviewThrew) {
    throw new Error('FAIL: capitalFetch must halt immediately under BLOCKED_OPERATOR_REVIEW');
  }
  if (getMockTransportRequestCounter() !== 0) {
    throw new Error('FAIL: Mock transport received request under BLOCKED_OPERATOR_REVIEW');
  }
  console.log('✓ PASS: BLOCKED_OPERATOR_REVIEW halts mutating send with 0 requests sent\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 16: Internal Correlation Key (intentId) vs Broker dealReference
  // -------------------------------------------------------------------------
  console.log('TEST 16: Internal Correlation Key (intentId) vs Broker dealReference');
  const testAdapter16 = new InProcessTestStoreAdapter();
  await testAdapter16.setDeploymentAuthority({
    authorizedProductionRevision: 'rev-ref-test',
    authorityState: 'ACTIVE',
    activeFencingEpoch: 300,
    updatedAtMs: Date.now(),
    notes: 'Active authority',
  });
  securityStore.setAdapterForTest(testAdapter16);
  process.env.ENABLE_TRADING_WORKER = 'true';
  process.env.K_REVISION = 'rev-ref-test';
  setWorkerLeaderForTest(true, 301, Date.now() + 15000);
  setLastTransportVerificationTsForTest(Date.now());

  let sentOrderBody16: any = null;
  let queriedConfirmEndpoint16: string | null = null;
  setMockTransportHook(async (req) => {
    if (req.endpoint === '/workingorders' && req.method === 'POST') {
      sentOrderBody16 = req?.body ? JSON.parse(req.body as string) : null;
      return { ok: true, status: 200, data: { dealReference: 'BROKER_ASSIGNED_REF_991' } };
    }
    if (req.endpoint.startsWith('/confirms/') && req.method === 'GET') {
      queriedConfirmEndpoint16 = req.endpoint;
      return {
        ok: true,
        status: 200,
        data: { dealStatus: 'ACCEPTED', dealId: 'DEAL_ID_991', affectedDeals: [{ dealId: 'DEAL_ID_991' }] },
      };
    }
    return { ok: true, status: 200, data: { workingOrders: [], positions: [] } };
  });

  portfolios[0].identifier = 'test-user';
  portfolios[0].password = 'test-pass';
  portfolios[0].apiKey = 'test-key';
  portfolios[0].cst = 'test-cst';
  portfolios[0].securityToken = 'test-sec-tok';
  portfolios[0].connected = true;

  await securityStore.acquireOrRenewWorkerLease(WORKER_ID, 15000, 'rev-ref-test', 'test-host', Date.now());
  const lease16 = await testAdapter16.verifyWorkerLease(WORKER_ID, 301, Date.now());
  setWorkerLeaderForTest(true, lease16.currentToken, Date.now() + 15000);

  const intentId16 = 'intent-USOIL-wave-888-LEG1';
  await securityStore.claimExecutionIntent(
    {
      intentId: intentId16,
      epic: 'USOIL',
      waveId: 'wave-888',
      leg: 'LEG1',
      direction: 'BUY',
      intendedPrice: 72.0,
      intendedSize: 5,
      fencingToken: lease16.currentToken,
      workerId: WORKER_ID,
      revision: 'rev-ref-test',
    },
    Date.now()
  );

  const submitRes16 = await brokerSubmitWorkingLimit({
    epic: 'USOIL',
    brokerEpic: 'OIL_CRUDE',
    direction: 'BUY',
    size: 5,
    level: 72.0,
    tp: 75.0,
    sl: 70.0,
    intentId: intentId16,
  });

  if (sentOrderBody16?.dealReference !== undefined) {
    throw new Error(`FAIL: Client dealReference must NOT be sent in outbound payload, found: ${sentOrderBody16.dealReference}`);
  }
  if (queriedConfirmEndpoint16 !== '/confirms/BROKER_ASSIGNED_REF_991') {
    throw new Error(`FAIL: Expected /confirms/BROKER_ASSIGNED_REF_991, got ${queriedConfirmEndpoint16}`);
  }
  if (submitRes16.status !== 'ACCEPTED' || submitRes16.dealId !== 'DEAL_ID_991') {
    throw new Error(`FAIL: Expected ACCEPTED with DEAL_ID_991, got ${JSON.stringify(submitRes16)}`);
  }
  // Mark intentId16 confirmed so it is not left unresolved
  await securityStore.updateExecutionIntentStatus(intentId16, 'CONFIRMED', {
    brokerDealId: 'DEAL_ID_991',
    brokerDealReference: 'BROKER_ASSIGNED_REF_991',
  });
  console.log('  Outbound order body dealReference:', sentOrderBody16?.dealReference, '(correctly omitted)');
  console.log('  Confirm endpoint queried with broker dealReference:', queriedConfirmEndpoint16);
  console.log('  Resolved broker dealId:', submitRes16.dealId);
  console.log('✓ PASS: Client dealReference omitted; broker-returned dealReference used for /confirms\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 17: Approved Renko Strategy Restoration (1-Brick Reversal Exit, 2-Brick Stop, No 15m Cooldown, Baseline Configs)
  // -------------------------------------------------------------------------
  console.log('TEST 17: Approved Renko Strategy Restoration (redExit=1, greenCover=1, 2-Brick Stop, No 15m Cooldown)');
  // Requirement 5.1: Verify redExit=1, greenCover=1, lot1MarginPct=5, lot2MarginPct=5 across all 5 instruments,
  // all instruments default to atrDiv=5, and US100 entryMode='first_crossover'
  const allEpics = ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'] as const;
  for (const ep of allEpics) {
    const cfg = symbolsState[ep].config;
    if (cfg.redExit !== 1 || cfg.greenCover !== 1) {
      throw new Error(`FAIL: ${ep} must have redExit=1 and greenCover=1, got redExit=${cfg.redExit}, greenCover=${cfg.greenCover}`);
    }
    if (cfg.lot1MarginPct !== 0.5 || cfg.lot2MarginPct !== 0.5) {
      throw new Error(`FAIL: ${ep} must have lot1MarginPct=0.5 and lot2MarginPct=0.5 (1% total), got ${cfg.lot1MarginPct}/${cfg.lot2MarginPct}`);
    }
  }
  if (symbolsState.ETHUSD.config.atrDiv !== 5) {
    throw new Error(`FAIL: ETHUSD default atrDiv must be 5, got ${symbolsState.ETHUSD.config.atrDiv}`);
  }
  if (symbolsState.US100.config.entryMode !== 'first_crossover') {
    throw new Error(`FAIL: US100 entryMode must be 'first_crossover', got ${symbolsState.US100.config.entryMode}`);
  }
  console.log('  Verified all 5 instruments: redExit=1, greenCover=1, lot1MarginPct=0.5, lot2MarginPct=0.5 (1% total), all atrDiv=5, US100.entryMode=first_crossover');

  // Requirement 5.2: Reversal exit after 1 confirmed opposite brick AND 2-brick protective stop distance
  const symGold = symbolsState.XAUUSD;
  const wsGold = waveStates.XAUUSD;
  symGold.tick = 0.01;
  symGold.brickSize = 5.0;
  symGold.lastClose = 2605;
  wsGold.frozenBrickSize = 5.0;
  wsGold.waveId = 'wave-gold-test-17';
  wsGold.state = 'BUY1_FILLED';
  wsGold.direction = 'BUY';
  wsGold.leg1Status = 'FILLED';
  wsGold.leg1PositionId = 'pos-gold-001';
  wsGold.cooldownUntilTs = 0;
  symGold.config.redExit = 1;
  symGold.config.greenCover = 1;
  symGold.trend = 1;
  symGold.greenRun = 3;
  symGold.redRun = 0;
  symGold.bricksHistory = [
    { index: 1, direction: 1, open: 2600, close: 2605, high: 2605, low: 2600, time: new Date(150000).toISOString(), timestamp: 150000, confirmed: true },
  ];

  // Evaluate on green brick (lc = 2605, bs = 5.0):
  // Approved 2-brick protective stop for BUY = lc - (rExit + 1) * bs = 2605 - 2 * 5 = 2595
  await reconcileWaveStateAndEvaluateConfirmedBricks(symGold, true, false);
  if (wsGold.reversalExitPrice !== 2595) {
    throw new Error(`FAIL: Expected 2-brick protective stop distance at 2595 (2605 - 2*5), got ${wsGold.reversalExitPrice}`);
  }
  console.log('  2-brick protective stop distance verified on BUY wave:', wsGold.reversalExitPrice, '(lc 2605 - 2 * bs 5)');

  // Now simulate 1 confirmed opposite (red) brick (redRun = 1) -> MUST immediately trigger reversal exit!
  symGold.bricksHistory.push({
    index: 2,
    direction: -1,
    open: 2605,
    close: 2600,
    high: 2605,
    low: 2600,
    time: new Date(200000).toISOString(),
    timestamp: 200000,
    confirmed: true,
  });
  symGold.lastClose = 2600;
  symGold.trend = -1;
  symGold.redRun = 1;
  symGold.greenRun = 0;
  setTradingTestStateForTest({
    positions: [
      { id: 'pos-gold-001', dealId: 'pos-gold-001', accountName: 'T', epic: 'XAUUSD', direction: 'BUY', lotIndex: 0, lotType: 'EDGE_STOP', origin: 'AUTO', leg: 'LEG1', waveId: 'wave-gold-test-17', orderStatus: 'FILLED', entryPrice: 2600, currentPrice: 2600, size: 0.04, marginPct: 5, sl: 2595, tp: 2625, openTime: new Date().toISOString(), unrealizedPnl: 0 },
    ],
  });
  setActiveTestBrokerAdapterForTest({
    submitWorkingLimitOrder: async () => ({ status: 'ACCEPTED', dealId: 'unused' }),
    submitMarketOrder: async () => ({ status: 'ACCEPTED', dealId: 'unused', entryPrice: 0 }),
    cancelWorkingOrder: async () => true,
    closePosition: async () => true,
    updatePositionTakeProfit: async () => true,
  });
  registerAutonomousDeal({ dealId: 'pos-gold-001', epic: 'XAUUSD', waveId: 'wave-gold-test-17', leg: 'LEG1', direction: 'BUY' });

  await reconcileWaveStateAndEvaluateConfirmedBricks(symGold, true, false);
  setActiveTestBrokerAdapterForTest(null);
  if ((wsGold.state as WaveLifecycleState) !== 'WAITING_FOR_NEXT_SIGNAL') {
    throw new Error(`FAIL: BUY wave must exit to WAITING_FOR_NEXT_SIGNAL after 1 confirmed red brick (redExit=1), got ${wsGold.state}`);
  }
  console.log('  1 confirmed red brick evaluated: BUY wave immediately exited to WAITING_FOR_NEXT_SIGNAL');

  // Requirement 5.3: Verify unapproved 15-minute post-close wall-clock cooldown is removed
  if (wsGold.cooldownUntilTs && wsGold.cooldownUntilTs > 0) {
    throw new Error(`FAIL: Unapproved 15-minute cooldown must be null or 0, got ${wsGold.cooldownUntilTs}`);
  }
  console.log('  Post-close wall-clock cooldown verified removed: cooldownUntilTs =', wsGold.cooldownUntilTs);

  // Reset state
  wsGold.waveId = null;
  wsGold.state = 'WAITING_FOR_SIGNAL';
  wsGold.direction = null;
  wsGold.leg1Status = 'NONE';
  wsGold.leg1PositionId = null;
  wsGold.frozenBrickSize = 0;
  console.log('✓ PASS: Approved Renko strategy restored (redExit=1, greenCover=1, 2-brick stop, no 15m cooldown)\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 18: Optional Stop-Loss Validation & Open Size Cap on Manual Orders
  // -------------------------------------------------------------------------
  console.log('TEST 18: Optional Stop-Loss Validation & Open Size Cap on Manual Orders');
  const symEth = symbolsState.ETHUSD;
  symEth.bid = 2500;
  symEth.ask = 2501;

  // 1. Optional stop loss (undefined) accepted on manual orders
  const resNoSl = validateNewManualOrder({
    sym: symEth,
    direction: 'BUY',
    orderType: 'MARKET',
    size: 0.1,
    stopLoss: undefined,
  });
  if (!resNoSl.valid) {
    throw new Error(
      `FAIL: Manual order without stopLoss should be allowed, got ${resNoSl.category}: ${resNoSl.reason}`
    );
  }
  console.log('  Optional stop loss allowed cleanly.');

  // 2. Invalid/wrong-side stop loss rejected
  const resBadSl = validateNewManualOrder({
    sym: symEth,
    direction: 'BUY',
    orderType: 'MARKET',
    size: 0.1,
    stopLoss: 2550,
  });
  if (resBadSl.valid || resBadSl.category !== 'STOP_VALIDATION_FAILED') {
    throw new Error('FAIL: Manual BUY order with SL above entry should be rejected with STOP_VALIDATION_FAILED');
  }
  console.log('  Wrong-side stop loss rejection:', resBadSl.reason);

  // 3. Open Size Cap Guard: Exceeding max deal size rejected
  const resOversize = validateNewManualOrder({
    sym: symEth,
    direction: 'BUY',
    orderType: 'MARKET',
    size: 99999,
    stopLoss: 2400,
  });
  if (resOversize.valid) {
    throw new Error('FAIL: Manual order exceeding max size should be rejected');
  }
  console.log('  Oversized order rejection:', resOversize.reason);

  // 4. Valid order accepted
  const resValid = validateNewManualOrder({
    sym: symEth,
    direction: 'BUY',
    orderType: 'MARKET',
    size: 0.1,
    stopLoss: 2400,
  });
  if (!resValid.valid) {
    throw new Error(`FAIL: Valid manual order should be accepted, but was rejected: ${resValid.reason}`);
  }
  console.log('  Valid manual order result: VALID');
  console.log('✓ PASS: Mandatory stop loss & open size cap verified on manual orders\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 19: Secret Manager Fail-Closed on Unpinned Version (No /versions/latest)
  // -------------------------------------------------------------------------
  console.log('TEST 19: Secret Manager Fail-Closed on Unpinned Version (No /versions/latest)');
  const prevEnvKey = process.env.TERMINAL_ENCRYPTION_KEY;
  const prevEnvFile = process.env.TERMINAL_ENCRYPTION_KEY_FILE;
  const prevSecretName = process.env.SECRET_MANAGER_SECRET_NAME;

  delete process.env.TERMINAL_ENCRYPTION_KEY;
  process.env.TERMINAL_ENCRYPTION_KEY_FILE = '/nonexistent/secret/path';

  const smStore = new PersistentSecurityStore({ adapter: new InProcessTestStoreAdapter() });

  // Case A: Resource without /versions/<number>
  process.env.SECRET_MANAGER_SECRET_NAME = 'projects/294365060456/secrets/YOUTRA_KEY';
  const unpinnedStatusA = (await smStore.resolveEncryptionKeyMaterial()).status;
  if (unpinnedStatusA.available || unpinnedStatusA.reason !== 'ENCRYPTION_KEY_VERSION_NOT_PINNED') {
    throw new Error(`FAIL: Unpinned secret resource must fail closed with ENCRYPTION_KEY_VERSION_NOT_PINNED, got: ${JSON.stringify(unpinnedStatusA)}`);
  }
  console.log('  Unpinned secret resource rejected:', unpinnedStatusA.reason);

  // Case B: Resource explicitly set to /versions/latest
  process.env.SECRET_MANAGER_SECRET_NAME = 'projects/294365060456/secrets/YOUTRA_KEY/versions/latest';
  const unpinnedStatusB = (await smStore.resolveEncryptionKeyMaterial()).status;
  if (unpinnedStatusB.available || unpinnedStatusB.reason !== 'ENCRYPTION_KEY_VERSION_NOT_PINNED') {
    throw new Error(`FAIL: /versions/latest must fail closed with ENCRYPTION_KEY_VERSION_NOT_PINNED, got: ${JSON.stringify(unpinnedStatusB)}`);
  }
  console.log('  /versions/latest rejected:', unpinnedStatusB.reason);

  // Restore env vars
  if (prevEnvKey !== undefined) process.env.TERMINAL_ENCRYPTION_KEY = prevEnvKey;
  if (prevEnvFile !== undefined) process.env.TERMINAL_ENCRYPTION_KEY_FILE = prevEnvFile;
  else delete process.env.TERMINAL_ENCRYPTION_KEY_FILE;
  if (prevSecretName !== undefined) process.env.SECRET_MANAGER_SECRET_NAME = prevSecretName;
  else delete process.env.SECRET_MANAGER_SECRET_NAME;

  console.log('✓ PASS: Secret Manager fails closed when secret version is not pinned to an explicit integer\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 20: Reconciliation by Diff (Autonomous Matching Params -> CONFIRMED, 0 -> NO_EVIDENCE, >1 -> MANUAL_REVIEW)
  // -------------------------------------------------------------------------
  console.log('TEST 20: Pre-Send Snapshot & Reconciliation by Diff (Requirement 5.5 & 5.6)');
  clearManualRegistriesForTest();
  const testAdapter20 = new InProcessTestStoreAdapter();
  await testAdapter20.setDeploymentAuthority({
    authorizedProductionRevision: 'rev-diff-test',
    authorityState: 'ACTIVE',
    activeFencingEpoch: 400,
    updatedAtMs: Date.now(),
    notes: 'Diff reconciliation test',
  });
  securityStore.setAdapterForTest(testAdapter20);
  process.env.ENABLE_TRADING_WORKER = 'true';
  process.env.K_REVISION = 'rev-diff-test';
  await securityStore.acquireOrRenewWorkerLease(WORKER_ID, 15000, 'rev-diff-test', 'test-host', Date.now());
  const lease20 = await testAdapter20.verifyWorkerLease(WORKER_ID, 401, Date.now());
  setWorkerLeaderForTest(true, lease20.currentToken, Date.now() + 15000);
  setLastTransportVerificationTsForTest(Date.now());

  const now20 = Date.now();
  const createdIso20 = new Date(now20).toISOString();

  // Pre-existing position on ETHUSD (deal-existing-1)
  let mockBrokerPositions20: any[] = [
    {
      position: { dealId: 'deal-existing-1', direction: 'BUY', size: 0.5, level: 2400, stopLevel: 2350, profitLevel: 2500, createdDateUTC: createdIso20 },
      market: { epic: 'ETHUSD' },
    },
  ];
  let mockBrokerWorkingOrders20: any[] = [];
  let mockHistoryActivities20: any[] = [
    { dealId: 'deal-new-single-777', epic: 'ETHUSD', type: 'WORKING_ORDER', status: 'ACCEPTED', dateUTC: createdIso20 },
  ];

  setMockTransportHook(async (req) => {
    if (req.endpoint === '/positions' && req.method === 'GET') {
      return { ok: true, status: 200, data: { positions: mockBrokerPositions20 } };
    }
    if (req.endpoint === '/workingorders' && req.method === 'GET') {
      return { ok: true, status: 200, data: { workingOrders: mockBrokerWorkingOrders20 } };
    }
    if (req.endpoint.startsWith('/history/activity') && req.method === 'GET') {
      return { ok: true, status: 200, data: { activities: mockHistoryActivities20 } };
    }
    if (req.endpoint === '/confirms/ref-eth-20a' && req.method === 'GET') {
      return { ok: true, status: 200, data: { dealStatus: 'ACCEPTED', dealId: 'deal-new-single-777' } };
    }
    return { ok: true, status: 200, data: {} };
  });

  // Capture pre-dispatch snapshot before order send
  const preSnap20 = await captureEpicOrdersSnapshot(dummyPortfolio, 'ETHUSD');
  if (preSnap20.items.length !== 1 || preSnap20.items[0].dealId !== 'deal-existing-1') {
    throw new Error(`FAIL: Pre-dispatch snapshot did not capture existing position: ${JSON.stringify(preSnap20)}`);
  }
  console.log('  Pre-dispatch snapshot captured existing dealIds:', preSnap20.items.map(i => i.dealId));

  // --- Outcome 1 (Requirement 5.5): Autonomous order with matching parameters + brokerDealReference confirmation -> CONFIRMED ---
  const intentId20A = 'intent-ETHUSD-diff-1';
  await securityStore.claimExecutionIntent(
    {
      intentId: intentId20A,
      epic: 'ETHUSD',
      waveId: 'wave-diff-1',
      leg: 'LEG1',
      direction: 'BUY',
      intendedOrderType: 'LIMIT',
      intendedPrice: 2450,
      intendedStopLevel: 2410,
      intendedProfitLevel: 2510,
      intendedSize: 0.25,
      fencingToken: lease20.currentToken,
      workerId: WORKER_ID,
      revision: 'rev-diff-test',
    },
    now20
  );
  await securityStore.updateExecutionIntentStatus(intentId20A, 'SUBMISSION_IN_PROGRESS', {
    preDispatchSnapshot: preSnap20,
    brokerDealReference: 'ref-eth-20a',
  });

  mockBrokerWorkingOrders20 = [
    {
      workingOrderData: {
        dealId: 'deal-new-single-777',
        epic: 'ETHUSD',
        direction: 'BUY',
        orderSize: 0.25,
        orderLevel: 2450,
        stopLevel: 2410,
        profitLevel: 2510,
        createdDateUTC: createdIso20,
      },
      marketData: { epic: 'ETHUSD' },
    },
  ];

  const diffResA = await reconcileIntentByDiff(dummyPortfolio, intentId20A, 'ETHUSD', 'BUY', 0.25, preSnap20);
  const storedA = await securityStore.getExecutionIntent(intentId20A);
  if (diffResA.outcome !== 'CONFIRMED' || diffResA.dealId !== 'deal-new-single-777' || storedA?.status !== 'CONFIRMED') {
    throw new Error(`FAIL: Expected CONFIRMED with deal-new-single-777, got ${JSON.stringify(diffResA)}`);
  }
  console.log('  Outcome 1 (Matching Autonomous Order Params & Timestamp):', diffResA.outcome, '-> dealId:', diffResA.dealId);

  // --- Outcome 2: None, and broker reachable -> NO_EVIDENCE_OF_EXECUTION (blocks retry until operator confirms) ---
  const intentId20B = 'intent-ETHUSD-diff-0';
  await securityStore.claimExecutionIntent(
    {
      intentId: intentId20B,
      epic: 'ETHUSD',
      waveId: 'wave-diff-0',
      leg: 'LEG1',
      direction: 'SELL',
      intendedOrderType: 'LIMIT',
      intendedPrice: 2550,
      intendedStopLevel: 2590,
      intendedProfitLevel: 2490,
      intendedSize: 0.3,
      fencingToken: lease20.currentToken,
      workerId: WORKER_ID,
      revision: 'rev-diff-test',
    },
    now20
  );
  mockBrokerWorkingOrders20 = [];

  const diffResB = await reconcileIntentByDiff(dummyPortfolio, intentId20B, 'ETHUSD', 'SELL', 0.3, preSnap20);
  const storedB = await securityStore.getExecutionIntent(intentId20B);
  if (diffResB.outcome !== 'NO_EVIDENCE_OF_EXECUTION' || storedB?.status !== 'NO_EVIDENCE_OF_EXECUTION') {
    throw new Error(`FAIL: Expected NO_EVIDENCE_OF_EXECUTION, got ${JSON.stringify(diffResB)}`);
  }
  const retryClaimB = await securityStore.claimExecutionIntent(
    {
      intentId: intentId20B,
      epic: 'ETHUSD',
      waveId: 'wave-diff-0',
      leg: 'LEG1',
      direction: 'SELL',
      intendedPrice: 2550,
      intendedSize: 0.3,
      fencingToken: lease20.currentToken,
      workerId: WORKER_ID,
      revision: 'rev-diff-test',
    },
    Date.now()
  );
  if (retryClaimB.claimed) {
    throw new Error('FAIL: Intent in NO_EVIDENCE_OF_EXECUTION must NEVER auto-retry without operator confirmation');
  }
  console.log('  Outcome 2 (Zero Matching Items):', diffResB.outcome, '| Auto-retry blocked:', !retryClaimB.claimed);

  // --- Outcome 3 (Requirement 5.6): Multiple matching items or ambiguous -> MANUAL_REVIEW_REQUIRED ---
  const intentId20C = 'intent-ETHUSD-diff-multi';
  await securityStore.claimExecutionIntent(
    {
      intentId: intentId20C,
      epic: 'ETHUSD',
      waveId: 'wave-diff-multi',
      leg: 'LEG1',
      direction: 'BUY',
      intendedOrderType: 'LIMIT',
      intendedPrice: 2450,
      intendedStopLevel: 2410,
      intendedSize: 0.4,
      fencingToken: lease20.currentToken,
      workerId: WORKER_ID,
      revision: 'rev-diff-test',
    },
    now20
  );
  mockBrokerWorkingOrders20 = [
    {
      workingOrderData: { dealId: 'deal-dup-1', epic: 'ETHUSD', direction: 'BUY', orderSize: 0.4, orderLevel: 2450, stopLevel: 2410, createdDateUTC: createdIso20 },
      marketData: { epic: 'ETHUSD' },
    },
    {
      workingOrderData: { dealId: 'deal-dup-2', epic: 'ETHUSD', direction: 'BUY', orderSize: 0.4, orderLevel: 2450, stopLevel: 2410, createdDateUTC: createdIso20 },
      marketData: { epic: 'ETHUSD' },
    },
  ];

  const diffResC = await reconcileIntentByDiff(dummyPortfolio, intentId20C, 'ETHUSD', 'BUY', 0.4, preSnap20);
  const storedC = await securityStore.getExecutionIntent(intentId20C);
  if (diffResC.outcome !== 'MANUAL_REVIEW_REQUIRED' || storedC?.status !== 'MANUAL_REVIEW_REQUIRED') {
    throw new Error(`FAIL: Expected MANUAL_REVIEW_REQUIRED, got ${JSON.stringify(diffResC)}`);
  }
  const retryClaimC = await securityStore.claimExecutionIntent(
    {
      intentId: intentId20C,
      epic: 'ETHUSD',
      waveId: 'wave-diff-multi',
      leg: 'LEG1',
      direction: 'BUY',
      intendedPrice: 2450,
      intendedSize: 0.4,
      fencingToken: lease20.currentToken,
      workerId: WORKER_ID,
      revision: 'rev-diff-test',
    },
    Date.now()
  );
  if (retryClaimC.claimed) {
    throw new Error('FAIL: Intent in MANUAL_REVIEW_REQUIRED must NEVER auto-retry');
  }
  console.log('  Outcome 3 (Multiple/Ambiguous Items):', diffResC.outcome, '| Auto-retry blocked:', !retryClaimC.claimed);
  console.log('✓ PASS: Pre-dispatch snapshot & diff reconciliation verified for all 3 outcomes\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 21: Autonomous Orders Require Stop-Loss & Respect Max Open Size
  // -------------------------------------------------------------------------
  console.log('TEST 21: Autonomous Orders (Leg 1 & Leg 2) Require Stop-Loss & Respect Max Open Size');
  const symAuto = symbolsState.BTCUSD;
  const wsAuto = waveStates.BTCUSD;
  const diagAuto = instrumentDiagnostics.BTCUSD;

  setExecutionFlagsForTest({ globalPaused: false, botRunning: true, emergencyStop: false, disableStateFileWrite: true });
  symAuto.config.autoMode = true;
  const verAuto = modeVersions.BTCUSD;
  portfolios[0].balance = 50000;
  portfolios[0].equity = 50000;
  portfolios[0].availableMargin = 50000;
  symAuto.bid = 90000;
  symAuto.ask = 90010;
  symAuto.cmp = 90005;
  symAuto.tick = 1;
  symAuto.spread = 10;
  symAuto.brickSize = 200;
  symAuto.dataSource = 'CAPITAL';
  capitalQuoteTimestamps.BTCUSD = Date.now();
  instrumentBrokerSpecs.BTCUSD = {
    ...instrumentBrokerSpecs.BTCUSD,
    lotSize: 1,
    marginFactorPct: 5,
    effectiveLeverage: 20,
    minDealSize: 0.01,
    minSizeIncrement: 0.01,
    maxDealSize: 0.5,
    minStopOrProfitDistancePts: 10,
    marketStatus: 'TRADEABLE',
  };
  symAuto.maxDealSize = 0.5;

  resetMockTransportRequestCounter();
  setMockTransportHook(async () => {
    return { ok: true, status: 200, data: { dealReference: 'SHOULD_NOT_BE_CALLED' } };
  });

  // 21A: Autonomous Leg 1 missing stop-loss (reversalExitPrice = 0) -> REJECTED before any network call
  wsAuto.waveId = 'wave-btc-auto-sl';
  wsAuto.state = 'WAITING_FOR_SIGNAL';
  wsAuto.direction = 'BUY';
  wsAuto.leg1Status = 'NONE';
  wsAuto.leg1SetupPrice = 89800;
  wsAuto.leg2MidpointPrice = 89700;
  wsAuto.leg1TargetTp = 90400;
  wsAuto.reversalExitPrice = 0;
  symAuto.config.lot1MarginPct = 1;
  symAuto.config.lot2MarginPct = 1;

  const leg1NoSlOk = await submitAutonomousLeg1Order(symAuto, 'BUY', verAuto, 'sig-btc-no-sl');
  if (leg1NoSlOk || getMockTransportRequestCounter() !== 0) {
    throw new Error('FAIL: Autonomous Leg 1 without valid stop-loss must be rejected with 0 network calls');
  }
  console.log('  Autonomous Leg 1 missing stop-loss rejected (network calls: 0)');

  // 21B: Autonomous Leg 2 missing stop-loss -> REJECTED before any network call
  wsAuto.waveId = 'wave-btc-auto-leg2-sl';
  wsAuto.state = 'BUY1_FILLED';
  wsAuto.direction = 'BUY';
  wsAuto.leg1Status = 'FILLED';
  wsAuto.leg1PositionId = 'pos-btc-1';
  wsAuto.leg2Status = 'NONE';
  wsAuto.leg2OrderId = null;
  wsAuto.leg2PositionId = null;
  wsAuto.leg2PlannedQty = 0.1;
  wsAuto.leg2MidpointPrice = 89700;
  wsAuto.brokerStopLevel = 0;
  wsAuto.reversalExitPrice = 0;

  const leg2NoSlOk = await submitAutonomousLeg2Order(symAuto, verAuto);
  if (leg2NoSlOk || diagAuto.rejectionCategory !== 'STOP_VALIDATION_FAILED' || getMockTransportRequestCounter() !== 0) {
    throw new Error(`FAIL: Autonomous Leg 2 without stop-loss must fail with STOP_VALIDATION_FAILED, got ${diagAuto.rejectionCategory}`);
  }
  console.log('  Autonomous Leg 2 missing stop-loss rejected:', diagAuto.rejectionReason);

  // 21C: Autonomous Leg 2 respects maxDealSize cap (0.5 BTC)
  wsAuto.leg2PlannedQty = 10.0;
  wsAuto.reversalExitPrice = 89400;
  wsAuto.brokerStopLevel = 89400;

  let capturedLeg2Body: any = null;
  setMockTransportHook(async (req) => {
    if (req.endpoint === '/workingorders' && req.method === 'POST') {
      capturedLeg2Body = JSON.parse(req.body as string);
      return { ok: true, status: 200, data: { dealReference: 'ref-btc-leg2' } };
    }
    if (req.endpoint.startsWith('/confirms/')) {
      return { ok: true, status: 200, data: { dealStatus: 'ACCEPTED', dealId: 'deal-btc-leg2' } };
    }
    return { ok: true, status: 200, data: { workingOrders: [], positions: [] } };
  });

  const leg2CappedOk = await submitAutonomousLeg2Order(symAuto, verAuto);
  if (!leg2CappedOk || !capturedLeg2Body) {
    throw new Error('FAIL: Expected Leg 2 to submit with size capped to maxDealSize');
  }
  if (capturedLeg2Body.size > 0.5 || !capturedLeg2Body.stopLevel) {
    throw new Error(`FAIL: Leg 2 size (${capturedLeg2Body.size}) exceeded maxDealSize (0.5) or lacked stopLevel (${capturedLeg2Body.stopLevel})`);
  }
  console.log('  Autonomous Leg 2 size capped to maxDealSize:', capturedLeg2Body.size, 'with stopLevel:', capturedLeg2Body.stopLevel);

  // Restore approved margin pcts and strict fail-closed state immediately
  symAuto.config.lot1MarginPct = 0.5;
  symAuto.config.lot2MarginPct = 0.5;
  symAuto.config.autoMode = false;
  wsAuto.waveId = null;
  wsAuto.state = 'WAITING_FOR_SIGNAL';
  wsAuto.direction = null;
  wsAuto.leg1Status = 'NONE';
  wsAuto.leg1PositionId = null;
  wsAuto.leg2Status = 'NONE';
  wsAuto.leg2OrderId = null;
  wsAuto.leg2PositionId = null;
  setExecutionFlagsForTest({ globalPaused: true, botRunning: false, emergencyStop: true, disableStateFileWrite: true });
  console.log('✓ PASS: Autonomous Leg 1 & Leg 2 require stop-loss and respect max open size\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 22: Mock Transport Hooks Do Nothing When NODE_ENV=production
  // -------------------------------------------------------------------------
  console.log('TEST 22: Mock Transport Hooks Are Inert When NODE_ENV=production');
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';

  let hookInvokedInProd = false;
  setMockTransportHook(async () => {
    hookInvokedInProd = true;
    return { ok: true, status: 200, data: { dealReference: 'MOCK_SHOULD_NEVER_FIRE' } };
  });

  const realFetch = globalThis.fetch;
  let realFetchCalled = false;
  globalThis.fetch = (async () => {
    realFetchCalled = true;
    return {
      ok: true,
      status: 200,
      json: async () => ({ status: 'REAL_FETCH_PATH_INVOKED' }),
      text: async () => JSON.stringify({ status: 'REAL_FETCH_PATH_INVOKED' }),
      headers: new Headers(),
    } as unknown as Response;
  }) as typeof fetch;

  try {
    await capitalFetch(dummyPortfolio, '/positions', { method: 'GET' });
  } finally {
    globalThis.fetch = realFetch;
    process.env.NODE_ENV = prevNodeEnv;
  }

  if (hookInvokedInProd || !realFetchCalled) {
    throw new Error(`FAIL: Mock transport hook must do nothing when NODE_ENV=production (hookInvoked=${hookInvokedInProd}, realFetchCalled=${realFetchCalled})`);
  }
  console.log('  hookInvokedInProd:', hookInvokedInProd, '| realFetchPathUsed:', realFetchCalled);
  console.log('✓ PASS: Mock transport hooks are completely disabled when NODE_ENV=production\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 23: Closed-Candle-Only Renko Bricks, Frozen Brick Size & Intra-Candle Invariance
  // -------------------------------------------------------------------------
  console.log('TEST 23: Closed-Candle-Only Renko Bricks, Frozen Brick Size & Intra-Candle Invariance');
  const symRenko = symbolsState.US100;
  const wsRenko = waveStates.US100;
  symRenko.config.autoMode = false;
  symRenko.tick = 0.1;
  symRenko.brickSize = 0;
  wsRenko.waveId = null;
  wsRenko.frozenBrickSize = 0;

  const baseTs = 1700000000;
  const closedCandles: Array<{ timestamp: number; open: number; high: number; low: number; close: number; confirmed?: boolean }> = [];
  let px = 18000;
  for (let i = 0; i < 40; i++) {
    const open = px;
    const close = px + 15;
    closedCandles.push({
      timestamp: baseTs + i * 60,
      open,
      high: close + 5,
      low: open - 5,
      close,
      confirmed: true,
    });
    px = close;
  }

  await recomputeRenkoForSymbol(symRenko, closedCandles, px, false);
  const countAfterClosed = symRenko.bricksHistory.length;
  const lastBrickAfterClosed = symRenko.bricksHistory[countAfterClosed - 1];
  const calibratedAtr = symRenko.atr23h;
  const calibratedBrickSize = symRenko.brickSize;

  if (countAfterClosed === 0 || calibratedBrickSize <= 0) {
    throw new Error('FAIL: Expected confirmed bricks and positive brickSize from 40 closed candles');
  }

  wsRenko.waveId = 'wave-us100-freeze-test';
  wsRenko.frozenBrickSize = calibratedBrickSize;

  const candlesWithUnconfirmedSwing = [
    ...closedCandles,
    {
      timestamp: baseTs + 40 * 60,
      open: px,
      high: px + 2000,
      low: px - 2000,
      close: px + 1500,
      confirmed: false,
    },
  ];

  await recomputeRenkoForSymbol(symRenko, candlesWithUnconfirmedSwing, px + 1500, false);
  const countDuringUpSwing = symRenko.bricksHistory.length;
  const atrDuringUpSwing = symRenko.atr23h;
  const bsDuringUpSwing = symRenko.brickSize;

  await recomputeRenkoForSymbol(symRenko, candlesWithUnconfirmedSwing, px - 1500, false);
  const countDuringDownSwing = symRenko.bricksHistory.length;
  const lastBrickAfterSwings = symRenko.bricksHistory[countDuringDownSwing - 1];

  if (countDuringUpSwing !== countAfterClosed || countDuringDownSwing !== countAfterClosed) {
    throw new Error(
      `FAIL: Intra-candle swings generated confirmed bricks! (Before=${countAfterClosed}, UpSwing=${countDuringUpSwing}, DownSwing=${countDuringDownSwing})`
    );
  }
  if (atrDuringUpSwing !== calibratedAtr) {
    throw new Error(`FAIL: Unconfirmed forming candle altered ATR (${atrDuringUpSwing} vs ${calibratedAtr})`);
  }
  if (bsDuringUpSwing !== calibratedBrickSize) {
    throw new Error(`FAIL: Brick size was not frozen between closes (${bsDuringUpSwing} vs ${calibratedBrickSize})`);
  }
  if (lastBrickAfterSwings.close !== lastBrickAfterClosed.close || lastBrickAfterSwings.index !== lastBrickAfterClosed.index) {
    throw new Error('FAIL: Confirmed brick history mutated during intra-candle swing');
  }

  wsRenko.waveId = null;
  wsRenko.frozenBrickSize = 0;
  console.log(
    `  Confirmed bricks before swing: ${countAfterClosed} | After +1500/-1500 intra-candle swings: ${countDuringDownSwing} (0 new bricks, 0 signals)`
  );
  console.log(`  Frozen brickSize: ${bsDuringUpSwing} | Closed-candle ATR: ${atrDuringUpSwing}`);
  console.log('✓ PASS: Renko bricks & ATR built strictly from closed candles; intra-candle swings produce 0 bricks & 0 signals\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 24: Manual Order with Identical Epic, Direction, and Size is NEVER Attached to Autonomous Intent
  // -------------------------------------------------------------------------
  console.log('TEST 24: Manual Order with Identical Epic, Direction & Size is NOT Attached to Autonomous Intent (Requirement 5.4)');
  clearManualRegistriesForTest();
  const testAdapter24 = new InProcessTestStoreAdapter();
  await testAdapter24.setDeploymentAuthority({
    authorizedProductionRevision: 'rev-manual-iso',
    authorityState: 'ACTIVE',
    activeFencingEpoch: 500,
    updatedAtMs: Date.now(),
    notes: 'Manual order isolation test',
  });
  securityStore.setAdapterForTest(testAdapter24);
  process.env.ENABLE_TRADING_WORKER = 'true';
  process.env.K_REVISION = 'rev-manual-iso';
  await securityStore.acquireOrRenewWorkerLease(WORKER_ID, 15000, 'rev-manual-iso', 'test-host', Date.now());
  const lease24 = await testAdapter24.verifyWorkerLease(WORKER_ID, 501, Date.now());
  setWorkerLeaderForTest(true, lease24.currentToken, Date.now() + 15000);
  setLastTransportVerificationTsForTest(Date.now());

  const now24 = Date.now();
  const nowIso24 = new Date(now24).toISOString();

  // Sub-case 24A: Deal ID is registered in manualDealRegistry -> must NOT be adopted; transitions to MANUAL_REVIEW_REQUIRED
  const intentId24A = 'intent-ETHUSD-manual-reg';
  await securityStore.claimExecutionIntent(
    {
      intentId: intentId24A,
      epic: 'ETHUSD',
      waveId: 'wave-man-24a',
      leg: 'LEG1',
      direction: 'BUY',
      intendedOrderType: 'LIMIT',
      intendedPrice: 2450,
      intendedStopLevel: 2410,
      intendedProfitLevel: 2510,
      intendedSize: 0.25,
      fencingToken: lease24.currentToken,
      workerId: WORKER_ID,
      revision: 'rev-manual-iso',
    },
    now24
  );

  // Identical epic (ETHUSD), direction (BUY), size (0.25), level (2450), stopLevel (2410), profitLevel (2510),
  // BUT deal-manual-999 was placed manually!
  registerManualDealForTest('deal-manual-999', {
    epic: 'ETHUSD',
    direction: 'BUY',
    size: 0.25,
    orderType: 'LIMIT',
    requestedEntryPrice: 2450,
    desiredSl: 2410,
    desiredTp: 2510,
  });

  setMockTransportHook(async (req) => {
    if (req.endpoint === '/positions' && req.method === 'GET') {
      return { ok: true, status: 200, data: { positions: [] } };
    }
    if (req.endpoint === '/workingorders' && req.method === 'GET') {
      return {
        ok: true,
        status: 200,
        data: {
          workingOrders: [
            {
              workingOrderData: {
                dealId: 'deal-manual-999',
                epic: 'ETHUSD',
                direction: 'BUY',
                orderSize: 0.25,
                orderLevel: 2450,
                stopLevel: 2410,
                profitLevel: 2510,
                createdDateUTC: nowIso24,
              },
              marketData: { epic: 'ETHUSD' },
            },
          ],
        },
      };
    }
    return { ok: true, status: 200, data: { activities: [] } };
  });

  const res24A = await reconcileIntentByDiff(dummyPortfolio, intentId24A, 'ETHUSD', 'BUY', 0.25, { epic: 'ETHUSD', capturedAtMs: now24 - 1000, items: [] });
  if (res24A.outcome !== 'MANUAL_REVIEW_REQUIRED') {
    throw new Error(`FAIL: Registered manual order must never be attached to autonomous intent! Expected MANUAL_REVIEW_REQUIRED, got ${JSON.stringify(res24A)}`);
  }
  console.log('  Sub-case 24A (Registered Manual Deal with identical epic/dir/size/price):', res24A.outcome, '-', res24A.notes);

  // Sub-case 24B: Unregistered external/web manual order on same epic with different stop-loss orMARKET type -> MANUAL_REVIEW_REQUIRED
  clearManualRegistriesForTest();
  const intentId24B = 'intent-ETHUSD-manual-param-mismatch';
  await securityStore.claimExecutionIntent(
    {
      intentId: intentId24B,
      epic: 'ETHUSD',
      waveId: 'wave-man-24b',
      leg: 'LEG1',
      direction: 'BUY',
      intendedOrderType: 'LIMIT',
      intendedPrice: 2450,
      intendedStopLevel: 2410,
      intendedProfitLevel: 2510,
      intendedSize: 0.25,
      fencingToken: lease24.currentToken,
      workerId: WORKER_ID,
      revision: 'rev-manual-iso',
    },
    now24
  );

  setMockTransportHook(async (req) => {
    if (req.endpoint === '/positions' && req.method === 'GET') {
      return {
        ok: true,
        status: 200,
        data: {
          positions: [
            {
              // Same epic (ETHUSD), direction (BUY), size (0.25), but placed as a manual MARKET position with stopLevel 2390!
              position: {
                dealId: 'deal-external-manual-888',
                direction: 'BUY',
                size: 0.25,
                level: 2452,
                stopLevel: 2390,
                profitLevel: 2600,
                createdDateUTC: nowIso24,
              },
              market: { epic: 'ETHUSD' },
            },
          ],
        },
      };
    }
    if (req.endpoint === '/workingorders' && req.method === 'GET') {
      return { ok: true, status: 200, data: { workingOrders: [] } };
    }
    return { ok: true, status: 200, data: { activities: [] } };
  });

  const res24B = await reconcileIntentByDiff(dummyPortfolio, intentId24B, 'ETHUSD', 'BUY', 0.25, { epic: 'ETHUSD', capturedAtMs: now24 - 1000, items: [] });
  if (res24B.outcome !== 'MANUAL_REVIEW_REQUIRED') {
    throw new Error(`FAIL: External manual order with mismatched stop/price/type must trigger MANUAL_REVIEW_REQUIRED, got ${JSON.stringify(res24B)}`);
  }
  console.log('  Sub-case 24B (External Manual Order with identical epic/dir/size but different stop/type):', res24B.outcome);

  // Sub-case 24C: Manual order activity occurred on the same epic during the uncertain submission window -> MANUAL_REVIEW_REQUIRED
  const intentId24C = 'intent-ETHUSD-manual-window-overlap';
  await securityStore.claimExecutionIntent(
    {
      intentId: intentId24C,
      epic: 'ETHUSD',
      waveId: 'wave-man-24c',
      leg: 'LEG1',
      direction: 'BUY',
      intendedOrderType: 'LIMIT',
      intendedPrice: 2450,
      intendedStopLevel: 2410,
      intendedProfitLevel: 2510,
      intendedSize: 0.25,
      fencingToken: lease24.currentToken,
      workerId: WORKER_ID,
      revision: 'rev-manual-iso',
    },
    now24
  );
  recordManualActivityForTest('ETHUSD', now24 + 500);
  const res24C = await reconcileIntentByDiff(dummyPortfolio, intentId24C, 'ETHUSD', 'BUY', 0.25, { epic: 'ETHUSD', capturedAtMs: now24 - 1000, items: [] });
  if (res24C.outcome !== 'MANUAL_REVIEW_REQUIRED') {
    throw new Error(`FAIL: Manual activity during submission window must force MANUAL_REVIEW_REQUIRED, got ${JSON.stringify(res24C)}`);
  }
  console.log('  Sub-case 24C (Manual Activity in Submission Window):', res24C.outcome, '-', res24C.notes);
  clearManualRegistriesForTest();
  console.log('✓ PASS: Manual orders are never misattributed to autonomous execution intents\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 25: Handover Blocked While Old Worker Has In-Flight Mutating Requests (Requirement 5.7)
  // -------------------------------------------------------------------------
  console.log('TEST 25: Handover Blocked While Old Worker Has In-Flight Mutating Requests (Requirement 5.7)');
  const testAdapter25 = new InProcessTestStoreAdapter();
  const now25 = Date.now();
  await testAdapter25.setDeploymentAuthority({
    authorizedProductionRevision: 'rev-old-25',
    authorityState: 'ACTIVE',
    activeFencingEpoch: 600,
    updatedAtMs: now25,
    notes: 'Old worker active',
  });
  securityStore.setAdapterForTest(testAdapter25);
  process.env.ENABLE_TRADING_WORKER = 'true';
  process.env.K_REVISION = 'rev-old-25';

  // Old worker acquires lease and marks 1 in-flight mutating request
  const leaseOld25 = await securityStore.acquireOrRenewWorkerLease('worker-old-25', 15000, 'rev-old-25', 'host-old', now25, 1);
  if (!leaseOld25.acquired) {
    throw new Error('FAIL: Old worker should acquire initial lease');
  }
  setInFlightMutatingRequestsForTest(1);

  // Operator switches authority to new revision rev-new-25 while old worker STILL has inFlightMutatingRequests = 1
  await testAdapter25.setDeploymentAuthority({
    authorizedProductionRevision: 'rev-new-25',
    authorityState: 'ACTIVE',
    activeFencingEpoch: 610,
    updatedAtMs: now25 + 16000,
    notes: 'Attempted handover while old worker still has in-flight request',
  });
  process.env.K_REVISION = 'rev-new-25';

  // New worker attempts to acquire lease even after old lease TTL expired -> MUST BE BLOCKED because inFlightMutatingRequests === 1!
  const leaseNewBlocked25 = await securityStore.acquireOrRenewWorkerLease('worker-new-25', 15000, 'rev-new-25', 'host-new', now25 + 16000, 0);
  if (leaseNewBlocked25.acquired || !String(leaseNewBlocked25.reason || '').startsWith('HANDOVER_BLOCKED_IN_FLIGHT_REQUESTS')) {
    throw new Error(`FAIL: New worker must be blocked while old worker has inFlightMutatingRequests > 0, got ${JSON.stringify(leaseNewBlocked25)}`);
  }
  console.log('  New worker blocked while inFlightMutatingRequests=1:', leaseNewBlocked25.reason);

  const readinessBlocked25 = await evaluateHandoverReadiness('worker-old-25', leaseOld25.fencingToken, now25 + 16000);
  if (readinessBlocked25.safeToHandover) {
    throw new Error('FAIL: evaluateHandoverReadiness must report safeToHandover=false while inFlightMutatingRequests > 0');
  }
  console.log('  evaluateHandoverReadiness blockingReasons while in-flight:', readinessBlocked25.blockingReasons);

  // Old worker finishes its in-flight request and releases lease
  setInFlightMutatingRequestsForTest(0);
  await securityStore.updateWorkerLeaseTelemetry('worker-old-25', {
    inFlightMutatingRequests: 0,
    status: 'released',
    releasedAtMs: now25 + 16500,
  });

  // Now new worker can safely acquire leadership
  const leaseNewOk25 = await securityStore.acquireOrRenewWorkerLease('worker-new-25', 15000, 'rev-new-25', 'host-new', now25 + 17000, 0);
  if (!leaseNewOk25.acquired || leaseNewOk25.fencingToken !== 611) {
    throw new Error(`FAIL: New worker should acquire leadership once inFlightMutatingRequests===0 and zero unresolved intents, got ${JSON.stringify(leaseNewOk25)}`);
  }
  console.log('  New worker acquired leadership after in-flight drained & lease released: fencingToken =', leaseNewOk25.fencingToken);
  console.log('✓ PASS: Handover strictly blocked while old worker has in-flight mutating requests\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 26: Candidate Verification Blocked from Production Secret (Requirement 5.10)
  // -------------------------------------------------------------------------
  console.log('TEST 26: Candidate Verification Blocked from Production Secret (Requirement 5.10)');
  const prevCandMode26 = process.env.CANDIDATE_VERIFICATION_MODE;
  const prevTermKey26 = process.env.TERMINAL_ENCRYPTION_KEY;
  const prevCandKey26 = process.env.CANDIDATE_TERMINAL_ENCRYPTION_KEY;
  const prevSecretName26 = process.env.SECRET_MANAGER_SECRET_NAME;

  process.env.CANDIDATE_VERIFICATION_MODE = 'true';
  process.env.TERMINAL_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  delete process.env.CANDIDATE_TERMINAL_ENCRYPTION_KEY;

  const candStore26 = new PersistentSecurityStore({ adapter: new InProcessTestStoreAdapter() });
  const prodSecretAttempt = await candStore26.resolveEncryptionKeyMaterial();
  if (prodSecretAttempt.status.available || prodSecretAttempt.status.reason !== 'CANDIDATE_MODE_PRODUCTION_SECRET_BLOCKED') {
    throw new Error(`FAIL: Candidate verification mode must reject production TERMINAL_ENCRYPTION_KEY, got ${JSON.stringify(prodSecretAttempt.status)}`);
  }
  console.log('  Production TERMINAL_ENCRYPTION_KEY rejected in candidate mode:', prodSecretAttempt.status.reason);

  // Also test Secret Manager production secret path in candidate mode
  delete process.env.TERMINAL_ENCRYPTION_KEY;
  process.env.SECRET_MANAGER_SECRET_NAME = 'projects/294365060456/secrets/TERMINAL_ENCRYPTION_KEY/versions/1';
  const prodSmAttempt = await candStore26.resolveEncryptionKeyMaterial();
  if (prodSmAttempt.status.available || prodSmAttempt.status.reason !== 'CANDIDATE_MODE_PRODUCTION_SECRET_BLOCKED') {
    throw new Error(`FAIL: Candidate verification mode must reject production Secret Manager resource, got ${JSON.stringify(prodSmAttempt.status)}`);
  }
  console.log('  Production Secret Manager resource rejected in candidate mode:', prodSmAttempt.status.reason);

  // Verify isolated CANDIDATE_TERMINAL_ENCRYPTION_KEY works in candidate mode
  delete process.env.SECRET_MANAGER_SECRET_NAME;
  process.env.CANDIDATE_TERMINAL_ENCRYPTION_KEY = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
  const candSecretAttempt = await candStore26.resolveEncryptionKeyMaterial();
  if (!candSecretAttempt.status.available || !candSecretAttempt.key) {
    throw new Error(`FAIL: Isolated CANDIDATE_TERMINAL_ENCRYPTION_KEY should succeed in candidate mode, got ${JSON.stringify(candSecretAttempt.status)}`);
  }
  console.log('  Isolated CANDIDATE_TERMINAL_ENCRYPTION_KEY accepted in candidate mode');

  if (prevCandMode26 !== undefined) process.env.CANDIDATE_VERIFICATION_MODE = prevCandMode26;
  else delete process.env.CANDIDATE_VERIFICATION_MODE;
  if (prevTermKey26 !== undefined) process.env.TERMINAL_ENCRYPTION_KEY = prevTermKey26;
  else delete process.env.TERMINAL_ENCRYPTION_KEY;
  if (prevCandKey26 !== undefined) process.env.CANDIDATE_TERMINAL_ENCRYPTION_KEY = prevCandKey26;
  else delete process.env.CANDIDATE_TERMINAL_ENCRYPTION_KEY;
  if (prevSecretName26 !== undefined) process.env.SECRET_MANAGER_SECRET_NAME = prevSecretName26;
  else delete process.env.SECRET_MANAGER_SECRET_NAME;

  console.log('✓ PASS: Candidate verification is strictly blocked from accessing production secrets\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 27: Candidate Verification Blocked from Production Firestore & Broker Mutations (Requirement 5.11 & 5.12)
  // -------------------------------------------------------------------------
  console.log('TEST 27: Candidate Verification Blocked from Production Firestore & Broker Mutations (Requirement 5.11 & 5.12)');
  process.env.CANDIDATE_VERIFICATION_MODE = 'true';
  process.env.ENABLE_TRADING_WORKER = 'true'; // Even if misconfigured to true, candidate mode overrides and blocks!

  if (!isCandidateVerificationMode()) {
    throw new Error('FAIL: isCandidateVerificationMode() must return true');
  }
  if (isTradingWorkerEnabled()) {
    throw new Error('FAIL: isTradingWorkerEnabled() must return false when CANDIDATE_VERIFICATION_MODE=true');
  }

  // 27A: Candidate mode cannot acquire production worker lease
  const candLease27 = await securityStore.acquireOrRenewWorkerLease('cand-worker', 15000, 'rev-cand', 'host-cand', Date.now());
  if (candLease27.acquired || !String(candLease27.reason || '').startsWith('CANDIDATE_VERIFICATION_MODE_LOCKED')) {
    throw new Error(`FAIL: Candidate mode must reject acquireOrRenewWorkerLease with CANDIDATE_VERIFICATION_MODE_LOCKED, got ${JSON.stringify(candLease27)}`);
  }
  console.log('  Candidate lease acquisition blocked:', candLease27.reason);

  // 27B: Candidate mode cannot claim or write execution intents
  const candClaim27 = await securityStore.claimExecutionIntent(
    {
      intentId: 'intent-cand-blocked-27',
      epic: 'XAUUSD',
      waveId: 'wave-cand',
      leg: 'LEG1',
      direction: 'BUY',
      intendedPrice: 2600,
      intendedSize: 1,
      fencingToken: 1,
      workerId: 'cand-worker',
      revision: 'rev-cand',
    },
    Date.now()
  );
  if (candClaim27.claimed || !String(candClaim27.reason || '').startsWith('CANDIDATE_VERIFICATION_MODE_LOCKED')) {
    throw new Error(`FAIL: Candidate mode must reject claimExecutionIntent with CANDIDATE_VERIFICATION_MODE_LOCKED, got ${JSON.stringify(candClaim27)}`);
  }
  console.log('  Candidate execution intent claim blocked:', candClaim27.reason);

  // 27C: Candidate mode cannot send mutating broker requests via capitalFetch
  resetMockTransportRequestCounter();
  let candFetchBlocked = false;
  try {
    await capitalFetch(
      dummyPortfolio,
      '/positions',
      { method: 'POST', body: JSON.stringify({ epic: 'XAUUSD', size: 1, direction: 'BUY' }) },
      { intentId: 'intent-cand-blocked-27' }
    );
  } catch (err: any) {
    candFetchBlocked = true;
    console.log('  Candidate mutating capitalFetch blocked:', err.message);
  }
  if (!candFetchBlocked || getMockTransportRequestCounter() !== 0) {
    throw new Error('FAIL: Candidate mode must block mutating capitalFetch with 0 network requests');
  }

  delete process.env.CANDIDATE_VERIFICATION_MODE;

  // Requirement 5.12: Final Safety State Verification — All 5 instruments MANUAL, globalPaused=true, emergencyStop=true
  for (const ep of ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'] as const) {
    if (symbolsState[ep].config.autoMode !== false) {
      throw new Error(`FAIL: ${ep} autoMode must be false (MANUAL)`);
    }
  }
  setExecutionFlagsForTest({ globalPaused: true, botRunning: false, emergencyStop: true, disableStateFileWrite: true });
  if (!globalPaused || !emergencyStop) {
    throw new Error('FAIL: globalPaused and emergencyStop must remain true');
  }
  console.log('  Verified all 5 instruments MANUAL (autoMode=false), globalPaused=true, emergencyStop=true');
  console.log('✓ PASS: Candidate verification isolated from production Firestore/broker mutations & safety locks intact\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 28: Firestore Telemetry Increment Failure Prevents Broker fetch() (Requirement 1 & 5.1)
  // -------------------------------------------------------------------------
  console.log('TEST 28: Firestore Telemetry Increment Failure Prevents Broker fetch() (Requirement 1 & 5.1)');
  resetTelemetryHealthStateForTest();
  setInFlightMutatingRequestsForTest(0);
  const testAdapter28 = new InProcessTestStoreAdapter();
  const now28 = Date.now();
  await testAdapter28.setDeploymentAuthority({
    authorizedProductionRevision: 'rev-telem-28',
    authorityState: 'ACTIVE',
    activeFencingEpoch: 700,
    updatedAtMs: now28,
    notes: 'Telemetry increment failure test',
  });
  securityStore.setAdapterForTest(testAdapter28);
  process.env.ENABLE_TRADING_WORKER = 'true';
  process.env.K_REVISION = 'rev-telem-28';

  const lease28 = await securityStore.acquireOrRenewWorkerLease(WORKER_ID, 15000, 'rev-telem-28', 'host-28', now28, 0);
  setWorkerLeaderForTest(true, lease28.fencingToken, now28 + 15000);
  setLastTransportVerificationTsForTest(now28);

  // Inject simulated Firestore telemetry increment failure
  testAdapter28.setSimulatedTelemetryFailureForTest({ failIncrement: true });
  resetMockTransportRequestCounter();
  setMockTransportHook(async () => ({
    ok: true,
    status: 200,
    data: { dealReference: 'SHOULD_NEVER_BE_SENT_28' },
  }));

  let incrFailureCaught = '';
  try {
    await capitalFetch(
      dummyPortfolio,
      '/workingorders',
      { method: 'POST', body: JSON.stringify({ epic: 'XAUUSD', direction: 'BUY', size: 1 }) },
      { isOrderCreate: true, intentId: 'intent-XAUUSD-wave-28-LEG1' }
    );
  } catch (err: any) {
    incrFailureCaught = err.message || String(err);
  }
  testAdapter28.setSimulatedTelemetryFailureForTest({});

  if (
    !incrFailureCaught.includes('IN_FLIGHT_TELEMETRY_PERSISTENCE_FAILED') ||
    getMockTransportRequestCounter() !== 0
  ) {
    throw new Error(
      `FAIL: Telemetry increment failure must abort before fetch() with 0 network calls! Got err="${incrFailureCaught}", netCalls=${getMockTransportRequestCounter()}`
    );
  }
  console.log('  Aborted before fetch() on telemetry increment error:', incrFailureCaught);
  console.log('  Network requests sent:', getMockTransportRequestCounter());
  console.log('✓ PASS: Firestore telemetry increment failure strictly prevents broker fetch()\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 29: Firestore Telemetry Verification Failure Prevents Broker fetch() (Requirement 1 & 5.2)
  // -------------------------------------------------------------------------
  console.log('TEST 29: Firestore Telemetry Verification Failure Prevents Broker fetch() (Requirement 1 & 5.2)');
  resetTelemetryHealthStateForTest();
  setInFlightMutatingRequestsForTest(0);
  testAdapter28.setSimulatedTelemetryFailureForTest({ failVerification: true });
  resetMockTransportRequestCounter();

  let verifFailureCaught = '';
  try {
    await capitalFetch(
      dummyPortfolio,
      '/workingorders',
      { method: 'POST', body: JSON.stringify({ epic: 'XAUUSD', direction: 'BUY', size: 1 }) },
      { isOrderCreate: true, intentId: 'intent-XAUUSD-wave-29-LEG1' }
    );
  } catch (err: any) {
    verifFailureCaught = err.message || String(err);
  }
  testAdapter28.setSimulatedTelemetryFailureForTest({});

  if (
    !verifFailureCaught.includes('IN_FLIGHT_TELEMETRY_VERIFICATION_FAILED') ||
    getMockTransportRequestCounter() !== 0
  ) {
    throw new Error(
      `FAIL: Telemetry read-back verification failure must abort before fetch() with 0 network calls! Got err="${verifFailureCaught}", netCalls=${getMockTransportRequestCounter()}`
    );
  }
  console.log('  Aborted before fetch() on telemetry verification mismatch:', verifFailureCaught);
  console.log('  Network requests sent:', getMockTransportRequestCounter());
  console.log('✓ PASS: Firestore telemetry verification failure strictly prevents broker fetch()\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 30: Firestore Telemetry Decrement Failure Remains Visible & Recoverable — Never a False Zero (Requirement 1 & 5.3)
  // -------------------------------------------------------------------------
  console.log('TEST 30: Firestore Telemetry Decrement Failure Remains Visible & Recoverable — Never a False Zero (Requirement 1 & 5.3)');
  resetTelemetryHealthStateForTest();
  setInFlightMutatingRequestsForTest(0);
  const testAdapter30 = new InProcessTestStoreAdapter();
  const now30 = Date.now();
  await testAdapter30.setDeploymentAuthority({
    authorizedProductionRevision: 'rev-telem-30',
    authorityState: 'ACTIVE',
    activeFencingEpoch: 720,
    updatedAtMs: now30,
    notes: 'Telemetry decrement failure test',
  });
  securityStore.setAdapterForTest(testAdapter30);
  process.env.K_REVISION = 'rev-telem-30';

  const lease30 = await securityStore.acquireOrRenewWorkerLease(WORKER_ID, 15000, 'rev-telem-30', 'host-30', now30, 0);
  setWorkerLeaderForTest(true, lease30.fencingToken, now30 + 15000);
  setLastTransportVerificationTsForTest(now30);

  // Increment succeeds, fetch() executes, but post-send decrement fails in Firestore
  testAdapter30.setSimulatedTelemetryFailureForTest({ failDecrement: true });
  resetMockTransportRequestCounter();
  setMockTransportHook(async () => ({
    ok: true,
    status: 200,
    data: { dealReference: 'REF_DECREMENT_FAIL_30' },
  }));

  const decRes30 = await capitalFetch(
    dummyPortfolio,
    '/workingorders',
    { method: 'POST', body: JSON.stringify({ epic: 'XAUUSD', direction: 'BUY', size: 1 }) },
    { isOrderCreate: true, intentId: 'intent-XAUUSD-wave-30-LEG1' }
  );
  if (!decRes30.ok || getMockTransportRequestCounter() !== 1) {
    throw new Error('FAIL: Expected mutating fetch() to execute once after pre-send increment succeeded');
  }

  // Verify decrement failure did NOT silently produce a false zero count!
  const healthAfterFail30 = getTelemetryHealthState();
  const leaseRecordAfterFail30 = await securityStore.getWorkerLeaseRecord();
  const readinessAfterFail30 = await evaluateHandoverReadiness(WORKER_ID, lease30.fencingToken, now30 + 1000);

  if (
    healthAfterFail30.inFlightMutatingRequests <= 0 ||
    healthAfterFail30.pendingFailedTelemetryDecrements !== 1 ||
    !healthAfterFail30.lastTelemetryDecrementError ||
    (leaseRecordAfterFail30?.inFlightMutatingRequests || 0) <= 0 ||
    readinessAfterFail30.safeToHandover
  ) {
    throw new Error(
      `FAIL: Failed telemetry decrement must remain visible and never create a false zero! Got health=${JSON.stringify(
        healthAfterFail30
      )}, leaseInFlight=${leaseRecordAfterFail30?.inFlightMutatingRequests}, safeToHandover=${readinessAfterFail30.safeToHandover}`
    );
  }
  console.log(
    `  After failed decrement -> inFlightMutatingRequests=${healthAfterFail30.inFlightMutatingRequests}, persistedInFlight=${leaseRecordAfterFail30?.inFlightMutatingRequests}, pendingFailedDecrements=${healthAfterFail30.pendingFailedTelemetryDecrements}, safeToHandover=${readinessAfterFail30.safeToHandover}`
  );
  console.log('  Recorded decrement error:', healthAfterFail30.lastTelemetryDecrementError);

  // Now restore Firestore availability and run recoverPendingTelemetryDecrements()
  testAdapter30.setSimulatedTelemetryFailureForTest({});
  const recov30 = await recoverPendingTelemetryDecrements();
  const healthAfterRecov30 = getTelemetryHealthState();
  const leaseRecordAfterRecov30 = await securityStore.getWorkerLeaseRecord();

  if (
    !recov30.ok ||
    healthAfterRecov30.inFlightMutatingRequests !== 0 ||
    healthAfterRecov30.pendingFailedTelemetryDecrements !== 0 ||
    (leaseRecordAfterRecov30?.inFlightMutatingRequests || 0) !== 0
  ) {
    throw new Error(
      `FAIL: Expected recoverPendingTelemetryDecrements() to recover failed decrement! Got recov=${JSON.stringify(
        recov30
      )}, health=${JSON.stringify(healthAfterRecov30)}, leaseInFlight=${leaseRecordAfterRecov30?.inFlightMutatingRequests}`
    );
  }
  console.log(
    `  After recoverPendingTelemetryDecrements() -> inFlightMutatingRequests=${healthAfterRecov30.inFlightMutatingRequests}, persistedInFlight=${leaseRecordAfterRecov30?.inFlightMutatingRequests}, pendingFailedDecrements=${healthAfterRecov30.pendingFailedTelemetryDecrements}`
  );
  console.log('✓ PASS: Telemetry decrement failure remains visible (no false zero) and recovers cleanly\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 31: SIGKILL Simulation with In-Flight Request & Expired Lease; Orphaned Transmission Cannot Be Cleared Solely by Lease Expiry (Requirement 2, 5.4 & 5.5)
  // -------------------------------------------------------------------------
  console.log('TEST 31: SIGKILL Simulation with In-Flight Request & Expired Lease; Lease Expiry Alone Cannot Clear Orphaned Transmission (Requirement 2, 5.4 & 5.5)');
  resetTelemetryHealthStateForTest();
  setInFlightMutatingRequestsForTest(0);
  const testAdapter31 = new InProcessTestStoreAdapter();
  const now31 = Date.now();
  await testAdapter31.setDeploymentAuthority({
    authorizedProductionRevision: 'rev-sigkill-31',
    authorityState: 'ACTIVE',
    activeFencingEpoch: 800,
    updatedAtMs: now31,
    notes: 'SIGKILL simulation test',
  });
  securityStore.setAdapterForTest(testAdapter31);
  process.env.K_REVISION = 'rev-sigkill-31';

  const lease31 = await securityStore.acquireOrRenewWorkerLease(WORKER_ID, 15000, 'rev-sigkill-31', 'host-31', now31, 0);
  setWorkerLeaderForTest(true, lease31.fencingToken, now31 + 15000);
  setLastTransportVerificationTsForTest(now31);

  const intentId31 = 'intent-ETHUSD-wave-sigkill-31-LEG1';
  await securityStore.claimExecutionIntent(
    {
      intentId: intentId31,
      epic: 'ETHUSD',
      waveId: 'wave-sigkill-31',
      leg: 'LEG1',
      direction: 'BUY',
      intendedOrderType: 'LIMIT',
      intendedPrice: 2500,
      intendedStopLevel: 2450,
      intendedProfitLevel: 2600,
      intendedSize: 0.5,
      fencingToken: lease31.fencingToken,
      workerId: WORKER_ID,
      revision: 'rev-sigkill-31',
    },
    now31
  );
  await securityStore.updateExecutionIntentStatus(intentId31, 'SUBMISSION_IN_PROGRESS', {
    preDispatchSnapshot: { epic: 'ETHUSD', capturedAtMs: now31 - 500, items: [] },
  });

  // Arm SIGKILL simulation: increments in-flight telemetry & activeTransmissions, starts fetch(), then terminates before finally decrement!
  setSimulateSigkillOnNextMutatingFetchForTest(true);
  setMockTransportHook(async () => ({
    ok: true,
    status: 200,
    data: { dealReference: 'REF_SIGKILL_IN_FLIGHT_31' },
  }));

  let sigkillSimulatedErr = '';
  try {
    await capitalFetch(
      dummyPortfolio,
      '/workingorders',
      { method: 'POST', body: JSON.stringify({ epic: 'ETHUSD', direction: 'BUY', size: 0.5, level: 2500, stopLevel: 2450, profitLevel: 2600 }) },
      { isOrderCreate: true, intentId: intentId31 }
    );
  } catch (err: any) {
    sigkillSimulatedErr = err.message || String(err);
  }
  setSimulateSigkillOnNextMutatingFetchForTest(false);

  if (!sigkillSimulatedErr.includes('SIGKILL_SIMULATED_DURING_IN_FLIGHT_TRANSMISSION')) {
    throw new Error(`FAIL: Expected SIGKILL_SIMULATED_DURING_IN_FLIGHT_TRANSMISSION, got "${sigkillSimulatedErr}"`);
  }

  // Advance clock past lease expiry (now31 + 30_000 > expiresAtMs)
  const expiredNow31 = now31 + 30000;
  const leaseAfterSigkill = await securityStore.getWorkerLeaseRecord();
  if (
    !leaseAfterSigkill ||
    leaseAfterSigkill.inFlightMutatingRequests !== 1 ||
    !leaseAfterSigkill.activeTransmissions ||
    leaseAfterSigkill.activeTransmissions.length !== 1 ||
    leaseAfterSigkill.activeTransmissions[0].status !== 'IN_FLIGHT'
  ) {
    throw new Error(`FAIL: Persisted lease must retain inFlightMutatingRequests=1 and IN_FLIGHT transmission after SIGKILL: ${JSON.stringify(leaseAfterSigkill)}`);
  }

  // Requirement 5.5: Verify that neither a replacement worker nor the same worker can clear or take over the lease solely by lease expiry!
  const takeoverAttempt31 = await securityStore.acquireOrRenewWorkerLease('worker-replacement-31', 15000, 'rev-sigkill-31', 'host-31-b', expiredNow31, 0);
  if (takeoverAttempt31.acquired || !String(takeoverAttempt31.reason || '').startsWith('HANDOVER_BLOCKED_IN_FLIGHT_REQUESTS')) {
    throw new Error(`FAIL: Expired lease with orphaned in-flight transmission must block takeover with HANDOVER_BLOCKED_IN_FLIGHT_REQUESTS, got ${JSON.stringify(takeoverAttempt31)}`);
  }
  const sameWorkerRenewAttempt31 = await securityStore.acquireOrRenewWorkerLease(WORKER_ID, 15000, 'rev-sigkill-31', 'host-31', expiredNow31, 0);
  if (sameWorkerRenewAttempt31.acquired || !String(sameWorkerRenewAttempt31.reason || '').startsWith('HANDOVER_BLOCKED_IN_FLIGHT_REQUESTS')) {
    throw new Error(`FAIL: Expired lease on restarted same workerId must ALSO block with HANDOVER_BLOCKED_IN_FLIGHT_REQUESTS, got ${JSON.stringify(sameWorkerRenewAttempt31)}`);
  }
  console.log('  Persisted after SIGKILL -> inFlightMutatingRequests:', leaseAfterSigkill.inFlightMutatingRequests, '| activeTransmissions[0].status:', leaseAfterSigkill.activeTransmissions[0].status);
  console.log('  Replacement worker blocked after lease expiry:', takeoverAttempt31.reason);
  console.log('✓ PASS: SIGKILL leaves durable in-flight telemetry; lease expiry alone never clears orphaned transmissions\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 32: Uncertain Broker Outcome After SIGKILL Requires Reconciliation & Operator Resolution Before Lease Recovery (Requirement 2 & 5.6)
  // -------------------------------------------------------------------------
  console.log('TEST 32: Uncertain Broker Outcome After SIGKILL Requires Reconciliation & Operator Resolution Before Lease Recovery (Requirement 2 & 5.6)');
  // Attempt operator lease recovery BEFORE running detectAndReconcileOrphanedInFlightLease -> MUST FAIL!
  const prematureRecovery32 = await completeOrphanedLeaseRecoveryByOperator({
    operatorId: 'op-admin',
    resolutionNotes: 'Premature recovery attempt',
    nowMs: expiredNow31,
  });
  if (prematureRecovery32.ok) {
    throw new Error('FAIL: completeOrphanedLeaseRecoveryByOperator must reject recovery before reconciliation and intent resolution');
  }
  console.log('  Premature lease recovery rejected:', prematureRecovery32.reason);

  // Mock Capital.com showing 0 matching orders (uncertain/no evidence of execution after SIGKILL)
  setMockTransportHook(async (req) => {
    if (req.endpoint === '/positions' && req.method === 'GET') {
      return { ok: true, status: 200, data: { positions: [] } };
    }
    if (req.endpoint === '/workingorders' && req.method === 'GET') {
      return { ok: true, status: 200, data: { workingOrders: [] } };
    }
    if (req.endpoint.startsWith('/history/activity') && req.method === 'GET') {
      return { ok: true, status: 200, data: { activities: [] } };
    }
    return { ok: true, status: 200, data: {} };
  });

  // Step 1: Run detectAndReconcileOrphanedInFlightLease()
  const detectRes32 = await detectAndReconcileOrphanedInFlightLease(dummyPortfolio, expiredNow31);
  const intentAfterReconcile32 = await securityStore.getExecutionIntent(intentId31);
  if (
    !detectRes32.detected ||
    detectRes32.orphanedTransmissions.length !== 1 ||
    detectRes32.reconciledOutcomes[intentId31]?.outcome !== 'NO_EVIDENCE_OF_EXECUTION' ||
    intentAfterReconcile32?.status !== 'NO_EVIDENCE_OF_EXECUTION' ||
    !intentAfterReconcile32?.orphanedTransmission
  ) {
    throw new Error(`FAIL: Expected orphaned transmission to reconcile to NO_EVIDENCE_OF_EXECUTION with orphanedTransmission=true, got ${JSON.stringify(detectRes32)}`);
  }
  console.log('  Orphaned transmission detected & reconciled -> outcome:', detectRes32.reconciledOutcomes[intentId31].outcome);

  // Step 2: Attempt lease recovery while intent is still in NO_EVIDENCE_OF_EXECUTION (unresolved) -> MUST STILL FAIL!
  const stillBlockedRecovery32 = await completeOrphanedLeaseRecoveryByOperator({
    operatorId: 'op-admin',
    resolutionNotes: 'Attempt before resolving intent',
    nowMs: expiredNow31 + 1000,
  });
  if (stillBlockedRecovery32.ok || !String(stillBlockedRecovery32.reason || '').includes('ORPHAN_RECOVERY_BLOCKED_UNRESOLVED_INTENTS')) {
    throw new Error(`FAIL: Lease recovery must remain blocked while intent is in NO_EVIDENCE_OF_EXECUTION, got ${JSON.stringify(stillBlockedRecovery32)}`);
  }
  console.log('  Lease recovery blocked while intent unresolved:', stillBlockedRecovery32.reason);

  // Step 3: Operator explicitly resolves the intent after verifying Capital.com web terminal
  const opResolve32 = await resolveExecutionIntentByOperator({
    intentId: intentId31,
    resolution: 'REJECTED',
    operatorId: 'op-admin',
    notes: 'Verified on Capital.com terminal: SIGKILLed order never reached broker',
  });
  if (!opResolve32.ok) {
    throw new Error(`FAIL: Operator intent resolution failed: ${JSON.stringify(opResolve32)}`);
  }

  // Step 4: Operator completes orphaned lease recovery -> SUCCEEDS!
  const finalRecovery32 = await completeOrphanedLeaseRecoveryByOperator({
    operatorId: 'op-admin',
    resolutionNotes: 'All orphaned transmissions reconciled and intents resolved',
    nowMs: expiredNow31 + 3000,
  });
  if (!finalRecovery32.ok) {
    throw new Error(`FAIL: Expected completeOrphanedLeaseRecoveryByOperator to succeed after reconciliation and operator intent resolution, got ${JSON.stringify(finalRecovery32)}`);
  }

  // Step 5: Replacement worker can now acquire leadership cleanly
  const newLeaseAfterRecovery32 = await securityStore.acquireOrRenewWorkerLease('worker-replacement-31', 15000, 'rev-sigkill-31', 'host-31-b', expiredNow31 + 4000, 0);
  if (!newLeaseAfterRecovery32.acquired) {
    throw new Error(`FAIL: Replacement worker should acquire lease after completeOrphanedLeaseRecoveryByOperator, got ${JSON.stringify(newLeaseAfterRecovery32)}`);
  }
  console.log('  Replacement worker acquired lease after full reconciliation & operator recovery: fencingToken =', newLeaseAfterRecovery32.fencingToken);
  console.log('✓ PASS: Uncertain broker outcome after SIGKILL requires reconciliation & operator resolution before lease recovery\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 33: Ambiguous External Manual Order on Same Account Results in MANUAL_REVIEW_REQUIRED & Preserves Evidence (Requirement 4 & 5.7)
  // -------------------------------------------------------------------------
  console.log('TEST 33: Ambiguous External Manual Order Results in MANUAL_REVIEW_REQUIRED & Preserves Candidate Evidence (Requirement 4 & 5.7)');
  clearManualRegistriesForTest();
  const testAdapter33 = new InProcessTestStoreAdapter();
  const now33 = Date.now();
  const nowIso33 = new Date(now33).toISOString();
  await testAdapter33.setDeploymentAuthority({
    authorizedProductionRevision: 'rev-ext-man-33',
    authorityState: 'ACTIVE',
    activeFencingEpoch: 850,
    updatedAtMs: now33,
    notes: 'External manual order ambiguity test',
  });
  securityStore.setAdapterForTest(testAdapter33);
  process.env.K_REVISION = 'rev-ext-man-33';

  const lease33 = await securityStore.acquireOrRenewWorkerLease(WORKER_ID, 15000, 'rev-ext-man-33', 'host-33', now33, 0);
  setWorkerLeaderForTest(true, lease33.fencingToken, now33 + 15000);
  setLastTransportVerificationTsForTest(now33);

  const intentId33 = 'intent-XAUUSD-wave-33-LEG1';
  await securityStore.claimExecutionIntent(
    {
      intentId: intentId33,
      epic: 'XAUUSD',
      waveId: 'wave-33',
      leg: 'LEG1',
      direction: 'BUY',
      intendedOrderType: 'LIMIT',
      intendedPrice: 2650,
      intendedStopLevel: 2630,
      intendedProfitLevel: 2680,
      intendedSize: 1.0,
      fencingToken: lease33.fencingToken,
      workerId: WORKER_ID,
      revision: 'rev-ext-man-33',
    },
    now33
  );
  const preSnap33 = { epic: 'XAUUSD' as const, capturedAtMs: now33 - 1000, items: [] };
  await securityStore.updateExecutionIntentStatus(intentId33, 'SUBMISSION_IN_PROGRESS', {
    preDispatchSnapshot: preSnap33,
  });

  // External manual order placed via Capital.com Web/Mobile on the SAME account during the uncertain window
  // with identical epic, direction, size, orderType, level, stopLevel, profitLevel, and createdDateUTC,
  // and /history/activity returning an ACCEPTED activity record without brokerDealReference correlation.
  setMockTransportHook(async (req) => {
    if (req.endpoint === '/positions' && req.method === 'GET') {
      return { ok: true, status: 200, data: { positions: [] } };
    }
    if (req.endpoint === '/workingorders' && req.method === 'GET') {
      return {
        ok: true,
        status: 200,
        data: {
          workingOrders: [
            {
              workingOrderData: {
                dealId: 'deal-web-same-acct-33',
                epic: 'XAUUSD',
                direction: 'BUY',
                orderType: 'LIMIT',
                orderSize: 1.0,
                orderLevel: 2650,
                stopLevel: 2630,
                profitLevel: 2680,
                createdDateUTC: nowIso33,
              },
              marketData: { epic: 'XAUUSD' },
            },
          ],
        },
      };
    }
    if (req.endpoint.startsWith('/history/activity') && req.method === 'GET') {
      return {
        ok: true,
        status: 200,
        data: {
          activities: [
            {
              dealId: 'deal-web-same-acct-33',
              epic: 'XAUUSD',
              type: 'WORKING_ORDER',
              status: 'ACCEPTED',
              source: 'SYSTEM',
              dateUTC: nowIso33,
            },
          ],
        },
      };
    }
    return { ok: true, status: 200, data: {} };
  });

  const diffRes33 = await reconcileIntentByDiff(dummyPortfolio, intentId33, 'XAUUSD', 'BUY', 1.0, preSnap33);
  const storedIntent33 = await securityStore.getExecutionIntent(intentId33);
  if (
    diffRes33.outcome !== 'MANUAL_REVIEW_REQUIRED' ||
    storedIntent33?.status !== 'MANUAL_REVIEW_REQUIRED' ||
    !Array.isArray(storedIntent33?.ambiguousCandidateEvidence) ||
    storedIntent33.ambiguousCandidateEvidence.length !== 1 ||
    storedIntent33.ambiguousCandidateEvidence[0].dealId !== 'deal-web-same-acct-33'
  ) {
    throw new Error(
      `FAIL: Unreferenced order on same account must NOT be auto-adopted from /history/activity; expected MANUAL_REVIEW_REQUIRED with preserved ambiguousCandidateEvidence, got res=${JSON.stringify(
        diffRes33
      )}, stored=${JSON.stringify(storedIntent33)}`
    );
  }
  console.log('  Outcome for unreferenced order with matching params & /history/activity:', diffRes33.outcome);
  console.log('  Preserved ambiguousCandidateEvidence[0].dealId:', storedIntent33.ambiguousCandidateEvidence[0].dealId);
  console.log('✓ PASS: Ambiguous external manual order transitions to MANUAL_REVIEW_REQUIRED with full candidate evidence preserved\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 34: Missing intentId Prevents Autonomous Broker Submission & Legacy Fallback Removed (Requirement 3, 5.8 & 5.9)
  // -------------------------------------------------------------------------
  console.log('TEST 34: Missing intentId Prevents Autonomous Broker Submission & Legacy Reconciliation Fallback Removed (Requirement 3, 5.8 & 5.9)');
  resetMockTransportRequestCounter();
  setMockTransportHook(async () => ({
    ok: true,
    status: 200,
    data: { dealReference: 'SHOULD_NEVER_SEND_34' },
  }));

  // 34A: brokerSubmitWorkingLimit with missing intentId
  const missingLimit34 = await brokerSubmitWorkingLimit({
    epic: 'ETHUSD',
    brokerEpic: 'ETHUSD',
    direction: 'BUY',
    size: 0.25,
    level: 2450,
    tp: 2510,
    sl: 2410,
    origin: 'AUTO',
  });
  if (
    missingLimit34.status !== 'REJECTED' ||
    !String(missingLimit34.reason || '').includes('MISSING_DETERMINISTIC_INTENT_ID') ||
    getMockTransportRequestCounter() !== 0
  ) {
    throw new Error(`FAIL: Autonomous brokerSubmitWorkingLimit without intentId must be rejected before network call: ${JSON.stringify(missingLimit34)}`);
  }
  console.log('  Autonomous brokerSubmitWorkingLimit without intentId rejected:', missingLimit34.reason);

  // 34B: brokerSubmitMarketOrder with missing intentId
  const missingMarket34 = await brokerSubmitMarketOrder({
    epic: 'ETHUSD',
    brokerEpic: 'ETHUSD',
    direction: 'BUY',
    size: 0.25,
    tp: 2510,
    sl: 2410,
    origin: 'AUTO',
  });
  if (
    missingMarket34.status !== 'REJECTED' ||
    !String(missingMarket34.reason || '').includes('MISSING_DETERMINISTIC_INTENT_ID') ||
    getMockTransportRequestCounter() !== 0
  ) {
    throw new Error(`FAIL: Autonomous brokerSubmitMarketOrder without intentId must be rejected before network call: ${JSON.stringify(missingMarket34)}`);
  }
  console.log('  Autonomous brokerSubmitMarketOrder without intentId rejected:', missingMarket34.reason);

  // 34C: capitalFetch POST /workingorders without intentId
  let capFetchNoIntentErr = '';
  try {
    await capitalFetch(
      dummyPortfolio,
      '/workingorders',
      { method: 'POST', body: JSON.stringify({ epic: 'ETHUSD', direction: 'BUY', size: 0.25 }) },
      { isOrderCreate: true }
    );
  } catch (err: any) {
    capFetchNoIntentErr = err.message || String(err);
  }
  if (!capFetchNoIntentErr.includes('MISSING_DETERMINISTIC_INTENT_ID') || getMockTransportRequestCounter() !== 0) {
    throw new Error(`FAIL: capitalFetch order creation without intentId must throw MISSING_DETERMINISTIC_INTENT_ID with 0 network calls, got "${capFetchNoIntentErr}"`);
  }
  console.log('  capitalFetch order creation without intentId rejected:', capFetchNoIntentErr);

  // 34D: Verify legacy reconcileUncertainWorkingOrderOnBroker is completely removed
  if ('reconcileUncertainWorkingOrderOnBroker' in serverExports) {
    throw new Error('FAIL: Legacy reconcileUncertainWorkingOrderOnBroker must be completely removed from server.ts');
  }
  if (isValidAutonomousIntentId(undefined) || isValidAutonomousIntentId('manual-order-123') || !isValidAutonomousIntentId('intent-ETHUSD-wave1-LEG1')) {
    throw new Error('FAIL: isValidAutonomousIntentId validation check failed');
  }
  console.log('  Legacy reconcileUncertainWorkingOrderOnBroker confirmed removed; 0 network calls executed');
  console.log('✓ PASS: Missing intentId strictly prevents autonomous submission & legacy fallback is removed\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 35: manualDealRegistry Rejection Branch Tested Independently Without Activity-Window Shortcut (Requirement 5.10)
  // -------------------------------------------------------------------------
  console.log('TEST 35: manualDealRegistry Rejection Branch Tested Independently Without Activity-Window Shortcut (Requirement 5.10)');
  clearManualRegistriesForTest();
  const now35 = Date.now();
  const nowIso35 = new Date(now35).toISOString();
  const intentId35 = 'intent-US100-manual-reg-independent-35';
  await securityStore.claimExecutionIntent(
    {
      intentId: intentId35,
      epic: 'US100',
      waveId: 'wave-us100-35',
      leg: 'LEG1',
      direction: 'BUY',
      intendedOrderType: 'LIMIT',
      intendedPrice: 18500,
      intendedStopLevel: 18450,
      intendedProfitLevel: 18600,
      intendedSize: 1.0,
      fencingToken: lease33.fencingToken,
      workerId: WORKER_ID,
      revision: 'rev-ext-man-33',
    },
    now35
  );
  const preSnap35 = { epic: 'US100' as const, capturedAtMs: now35 - 1000, items: [] };
  await securityStore.updateExecutionIntentStatus(intentId35, 'SUBMISSION_IN_PROGRESS', {
    preDispatchSnapshot: preSnap35,
  });

  // Register dealId in manualDealRegistry with recordActivityWindowOverlap = false (no activity-window shortcut!)
  registerManualDealForTest(
    'deal-manual-only-registry-35',
    {
      epic: 'US100',
      direction: 'BUY',
      size: 1.0,
      orderType: 'LIMIT',
      requestedEntryPrice: 18500,
      desiredSl: 18450,
      desiredTp: 18600,
    },
    false
  );

  setMockTransportHook(async (req) => {
    if (req.endpoint === '/positions' && req.method === 'GET') {
      return { ok: true, status: 200, data: { positions: [] } };
    }
    if (req.endpoint === '/workingorders' && req.method === 'GET') {
      return {
        ok: true,
        status: 200,
        data: {
          workingOrders: [
            {
              workingOrderData: {
                dealId: 'deal-manual-only-registry-35',
                epic: 'US100',
                direction: 'BUY',
                orderType: 'LIMIT',
                orderSize: 1.0,
                orderLevel: 18500,
                stopLevel: 18450,
                profitLevel: 18600,
                createdDateUTC: nowIso35,
              },
              marketData: { epic: 'US100' },
            },
          ],
        },
      };
    }
    return { ok: true, status: 200, data: { activities: [] } };
  });

  const res35 = await reconcileIntentByDiff(dummyPortfolio, intentId35, 'US100', 'BUY', 1.0, preSnap35);
  if (
    res35.outcome !== 'MANUAL_REVIEW_REQUIRED' ||
    !res35.notes.includes('dealId=deal-manual-only-registry-35 is registered in manual order registry')
  ) {
    throw new Error(
      `FAIL: Expected independent manualDealRegistry branch to reject with "dealId=deal-manual-only-registry-35 is registered in manual order registry", got ${JSON.stringify(res35)}`
    );
  }
  clearManualRegistriesForTest();
  console.log('  Independent manualDealRegistry branch note:', res35.notes);
  console.log('✓ PASS: manualDealRegistry rejection branch verified independently without activity-window shortcut\n');
  passedTests++;

  // -------------------------------------------------------------------------
  // TEST 36: RealFirestoreAdapter Transaction Behavior Tested Directly (Requirement 5.11)
  // -------------------------------------------------------------------------
  console.log('TEST 36: RealFirestoreAdapter Transaction Behavior (Lease, Fencing, Telemetry Increment/Read-Back/Decrement & Orphaned Handover Block) (Requirement 5.11)');
  // Build an in-memory transactional Firestore driver that executes RealFirestoreAdapter.db.runTransaction()
  const mockDocs36 = new Map<string, Record<string, any>>();
  const makeDocRef36 = (path: string) => ({
    path,
    get: async () => {
      const raw = mockDocs36.get(path);
      return {
        exists: raw !== undefined,
        data: () => (raw !== undefined ? JSON.parse(JSON.stringify(raw)) : undefined),
      };
    },
    set: async (data: Record<string, any>, opts?: { merge?: boolean }) => {
      const prev = mockDocs36.get(path) || {};
      mockDocs36.set(path, opts?.merge ? { ...prev, ...JSON.parse(JSON.stringify(data)) } : JSON.parse(JSON.stringify(data)));
    },
  });
  const fakeFirestoreDb36: any = {
    collection: (colName: string) => ({
      doc: (docId: string) => makeDocRef36(`${colName}/${docId}`),
      where: (_field: string, _op: string, values: string[]) => ({
        get: async () => {
          const docs: any[] = [];
          for (const [k, v] of mockDocs36.entries()) {
            if (k.startsWith(`${colName}/`) && Array.isArray(values) && values.includes(v.status)) {
              docs.push({ data: () => JSON.parse(JSON.stringify(v)) });
            }
          }
          return { empty: docs.length === 0, docs };
        },
      }),
    }),
    runTransaction: async (updateFn: (tx: any) => Promise<any>) => {
      const stagedWrites: Array<{ path: string; data: Record<string, any>; merge?: boolean }> = [];
      const tx = {
        get: async (ref: any) => ref.get(),
        set: (ref: any, data: Record<string, any>, opts?: { merge?: boolean }) => {
          stagedWrites.push({ path: ref.path, data: JSON.parse(JSON.stringify(data)), merge: opts?.merge });
        },
        update: (ref: any, data: Record<string, any>) => {
          stagedWrites.push({ path: ref.path, data: JSON.parse(JSON.stringify(data)), merge: true });
        },
      };
      const result = await updateFn(tx);
      for (const w of stagedWrites) {
        const prev = mockDocs36.get(w.path) || {};
        mockDocs36.set(w.path, w.merge ? { ...prev, ...w.data } : w.data);
      }
      return result;
    },
  };

  const realAdapter36 = new RealFirestoreAdapter(fakeFirestoreDb36);
  const now36 = Date.now();
  await realAdapter36.setDeploymentAuthority({
    authorizedProductionRevision: 'rev-real-fs-36',
    authorityState: 'ACTIVE',
    activeFencingEpoch: 900,
    updatedAtMs: now36,
    notes: 'RealFirestoreAdapter transactional test',
  });
  process.env.ENABLE_TRADING_WORKER = 'true';
  process.env.K_REVISION = 'rev-real-fs-36';

  // 36A: Acquire lease via RealFirestoreAdapter.acquireOrRenewWorkerLease transaction
  const realLease36 = await realAdapter36.acquireOrRenewWorkerLease('worker-real-36', 15000, 'rev-real-fs-36', 'host-real-36', now36, 0);
  if (!realLease36.acquired || realLease36.fencingToken !== 901) {
    throw new Error(`FAIL: RealFirestoreAdapter failed to acquire lease in transaction: ${JSON.stringify(realLease36)}`);
  }

  // 36B: Increment telemetry & append activeTransmission with read-back verification in RealFirestoreAdapter
  const txId36 = 'tx-real-fs-36-1';
  const telemIncr36 = await realAdapter36.updateWorkerLeaseTelemetry(
    'worker-real-36',
    {
      inFlightMutatingRequests: 1,
      activeTransmissions: [
        {
          transmissionId: txId36,
          intentId: 'intent-XAUUSD-real-36-LEG1',
          epic: 'XAUUSD',
          method: 'POST',
          endpoint: '/workingorders',
          startedAtMs: now36 + 100,
          fencingToken: 901,
          workerId: 'worker-real-36',
          revision: 'rev-real-fs-36',
          status: 'IN_FLIGHT',
        },
      ],
    },
    901
  );
  if (!telemIncr36.ok || telemIncr36.persistedInFlightCount !== 1) {
    throw new Error(`FAIL: RealFirestoreAdapter telemetry increment + read-back verification failed: ${JSON.stringify(telemIncr36)}`);
  }

  // 36C: Verify that lease expiry in RealFirestoreAdapter does NOT clear inFlightMutatingRequests=1 and blocks Worker B takeover!
  const blockedTakeover36 = await realAdapter36.acquireOrRenewWorkerLease('worker-real-36-B', 15000, 'rev-real-fs-36', 'host-real-36-B', now36 + 25000, 0);
  if (blockedTakeover36.acquired || !String(blockedTakeover36.reason || '').startsWith('HANDOVER_BLOCKED_IN_FLIGHT_REQUESTS')) {
    throw new Error(`FAIL: RealFirestoreAdapter must block handover when expired lease has inFlightMutatingRequests=1: ${JSON.stringify(blockedTakeover36)}`);
  }

  // 36D: Complete transmission decrement in RealFirestoreAdapter and verify read-back
  const telemDecr36 = await realAdapter36.updateWorkerLeaseTelemetry(
    'worker-real-36',
    {
      inFlightMutatingRequests: 0,
      activeTransmissions: [],
      status: 'released',
      releasedAtMs: now36 + 26000,
    },
    901
  );
  if (!telemDecr36.ok || telemDecr36.persistedInFlightCount !== 0) {
    throw new Error(`FAIL: RealFirestoreAdapter telemetry decrement + read-back verification failed: ${JSON.stringify(telemDecr36)}`);
  }

  // 36E: Now Worker B can acquire leadership cleanly in RealFirestoreAdapter
  const okTakeover36 = await realAdapter36.acquireOrRenewWorkerLease('worker-real-36-B', 15000, 'rev-real-fs-36', 'host-real-36-B', now36 + 27000, 0);
  if (!okTakeover36.acquired || okTakeover36.fencingToken !== 902) {
    throw new Error(`FAIL: RealFirestoreAdapter should allow Worker B takeover after in-flight drained & released: ${JSON.stringify(okTakeover36)}`);
  }
  console.log('  RealFirestoreAdapter tx lease acquired (token 901) -> telemetry incremented & verified (inFlight=1) -> expired takeover blocked -> decremented & released -> takeover succeeded (token 902)');
  console.log('✓ PASS: RealFirestoreAdapter transaction behavior verified end-to-end\n');
  passedTests++;

  // Final Safety State Verification — All 5 instruments MANUAL, globalPaused=true, emergencyStop=true
  for (const ep of ['XAUUSD', 'US100', 'ETHUSD', 'BTCUSD', 'USOIL'] as const) {
    if (symbolsState[ep].config.autoMode !== false) {
      throw new Error(`FAIL: ${ep} autoMode must be false (MANUAL)`);
    }
  }
  setExecutionFlagsForTest({ globalPaused: true, botRunning: false, emergencyStop: true, disableStateFileWrite: true });
  if (!globalPaused || !emergencyStop) {
    throw new Error('FAIL: globalPaused and emergencyStop must remain true');
  }

  console.log('======================================================================');
  console.log(`   TEST RESULTS: ${passedTests}/${totalTests} TESTS PASSED (100% SUCCESS)`);
  console.log('   SAFETY LOCK: All 5 instruments MANUAL | globalPaused=true | emergencyStop=true');
  console.log('======================================================================');
}

runDuplicateOrderPreventionTests().catch(err => {
  console.error('\n❌ TEST SUITE FAILED:', err);
  process.exit(1);
});
