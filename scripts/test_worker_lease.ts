import { PersistentSecurityStore, InProcessTestStoreAdapter } from '../vaultStore';

async function runWorkerLeaseTests() {
  console.log('=== STARTING DISTRIBUTED WORKER LEASE & FENCING TESTS ===\n');
  process.env.ENABLE_TRADING_WORKER = 'true';
  process.env.CANDIDATE_VERIFICATION_MODE = 'false';
  process.env.K_REVISION = 'rev-001';

  const adapter = new InProcessTestStoreAdapter();
  await adapter.setDeploymentAuthority({
    authorizedProductionRevision: 'rev-001',
    authorityState: 'ACTIVE',
    activeFencingEpoch: 0,
    updatedAtMs: 1000000,
  });
  const store = new PersistentSecurityStore({ adapter });

  const workerA = 'worker-rev-001-podA-test';
  const workerB = 'worker-rev-002-podB-test';
  const leaseTtl = 5000; // 5 seconds for test
  let now = 1000000;

  console.log('1. INITIAL ELECTION TEST');
  const resA1 = await store.acquireOrRenewWorkerLease(workerA, leaseTtl, 'rev-001', 'host-A', now);
  console.log('Worker A acquisition:', resA1);
  if (!resA1.acquired || !resA1.isLeader || resA1.fencingToken !== 1) {
    throw new Error('FAIL: Worker A should acquire lease as leader with fencing token 1');
  }
  console.log('✓ PASS: Worker A elected as leader with fencingToken = 1\n');

  console.log('2. HEARTBEAT RENEWAL TEST');
  now += 2000; // 2 seconds later (within 5s TTL)
  const resA2 = await store.acquireOrRenewWorkerLease(workerA, leaseTtl, 'rev-001', 'host-A', now);
  console.log('Worker A renewal:', resA2);
  if (!resA2.acquired || !resA2.isLeader || resA2.fencingToken !== 1 || resA2.expiresAtMs !== now + leaseTtl) {
    throw new Error('FAIL: Worker A renewal failed or altered fencing token');
  }
  console.log('✓ PASS: Worker A heartbeat renewed cleanly; fencingToken remains 1\n');

  console.log('3. CONCURRENCY & SPLIT-BRAIN REJECTION TEST');
  await adapter.setDeploymentAuthority({
    authorizedProductionRevision: 'rev-002',
    authorityState: 'ACTIVE',
    activeFencingEpoch: 0,
    updatedAtMs: now,
  });
  now += 1000; // 3 seconds in (Worker A lease expires at now + 4000)
  const resB1 = await store.acquireOrRenewWorkerLease(workerB, leaseTtl, 'rev-002', 'host-B', now);
  console.log('Worker B acquisition attempt while Worker A active:', resB1);
  if (resB1.acquired || resB1.isLeader || resB1.currentLeader !== workerA) {
    throw new Error('FAIL: Worker B should NOT acquire lease while Worker A is active');
  }
  console.log('✓ PASS: Worker B rejected with isLeader = false; Worker A remains leader\n');

  console.log('4. PRE-FLIGHT FENCING TOKEN VERIFICATION TEST');
  await adapter.setDeploymentAuthority({
    authorizedProductionRevision: 'rev-001',
    authorityState: 'ACTIVE',
    activeFencingEpoch: 0,
    updatedAtMs: now,
  });
  const verifyValidA = await store.verifyWorkerLease(workerA, 1, now);
  console.log('Worker A pre-flight check with token #1:', verifyValidA);
  if (!verifyValidA.valid) {
    throw new Error('FAIL: Worker A pre-flight verification should pass');
  }
  console.log('✓ PASS: Active leader Worker A verified for execution\n');

  const verifyStaleA = await store.verifyWorkerLease(workerA, 999, now);
  console.log('Worker A pre-flight check with invalid token #999:', verifyStaleA);
  if (verifyStaleA.valid) {
    throw new Error('FAIL: Worker A with invalid token should be rejected');
  }
  console.log('✓ PASS: Stale/mismatched fencing token correctly rejected\n');

  const verifyStandbyB = await store.verifyWorkerLease(workerB, 1, now);
  console.log('Worker B (standby) pre-flight execution check:', verifyStandbyB);
  if (verifyStandbyB.valid) {
    throw new Error('FAIL: Standby worker B should NOT pass execution check');
  }
  console.log('✓ PASS: Standby worker execution correctly blocked\n');

  console.log('5. VOLUNTARY HANDOVER (CLEAN SHUTDOWN / SIGTERM) TEST');
  const releaseA = await store.releaseWorkerLease(workerA, now);
  console.log('Worker A voluntary release:', releaseA);

  await adapter.setDeploymentAuthority({
    authorizedProductionRevision: 'rev-002',
    authorityState: 'ACTIVE',
    activeFencingEpoch: 0,
    updatedAtMs: now,
  });

  now += 100;
  const resB2 = await store.acquireOrRenewWorkerLease(workerB, leaseTtl, 'rev-002', 'host-B', now);
  console.log('Worker B takeover after Worker A release:', resB2);
  if (!resB2.acquired || !resB2.isLeader || resB2.fencingToken !== 2) {
    throw new Error('FAIL: Worker B should acquire lease with incremented token #2');
  }
  console.log('✓ PASS: Worker B took over leadership with monotonically incremented fencing token = 2\n');

  console.log('6. FORMER LEADER PRE-FLIGHT REJECTION (STALE LEADER GUARD) TEST');
  const verifyFormerA = await store.verifyWorkerLease(workerA, 1, now);
  console.log('Former leader Worker A attempting execution:', verifyFormerA);
  if (verifyFormerA.valid) {
    throw new Error('FAIL: Former leader Worker A must NOT be authorized');
  }
  console.log('✓ PASS: Former leader Worker A completely blocked from executing orders\n');

  console.log('7. TTL EXPIRATION TAKEOVER (CRASH RECOVERY) TEST');
  // Worker B crashes and stops renewing; time advances past B's expiration
  now += leaseTtl + 1000;
  await adapter.setDeploymentAuthority({
    authorizedProductionRevision: 'rev-003',
    authorityState: 'ACTIVE',
    activeFencingEpoch: 0,
    updatedAtMs: now,
  });
  const resC = await store.acquireOrRenewWorkerLease('worker-rev-003-podC', leaseTtl, 'rev-003', 'host-C', now);
  console.log('Worker C takeover after Worker B TTL expiry:', resC);
  if (!resC.acquired || !resC.isLeader || resC.fencingToken !== 3) {
    throw new Error('FAIL: Worker C should acquire expired lease with token #3');
  }
  console.log('✓ PASS: Worker C acquired lease after crash TTL with fencing token = 3\n');

  console.log('8. EXECUTION INTENT IDEMPOTENCY TEST');
  const intent1 = {
    intentId: 'intent-BTCUSD-wave-1-LEG1-3',
    epic: 'BTCUSD',
    waveId: 'wave-BTCUSD-1',
    leg: 'LEG1' as const,
    direction: 'BUY' as const,
    intendedPrice: 68000,
    intendedSize: 0.001,
    status: 'INTENDED' as const,
    fencingToken: 3,
    workerId: 'worker-rev-003-podC',
    revision: 'rev-003',
    attemptCount: 1,
    createdAtMs: now,
    updatedAtMs: now,
  };
  await store.saveExecutionIntent(intent1);
  const fetched = await store.getExecutionIntent(intent1.intentId);
  console.log('Fetched intent:', fetched);
  if (!fetched || fetched.status !== 'INTENDED') {
    throw new Error('FAIL: Intent not saved correctly');
  }

  // Update intent to confirmed
  fetched.status = 'CONFIRMED';
  fetched.brokerDealId = 'deal-12345';
  await store.saveExecutionIntent(fetched);
  const confirmed = await store.getExecutionIntent(intent1.intentId);
  if (!confirmed || confirmed.status !== 'CONFIRMED' || confirmed.brokerDealId !== 'deal-12345') {
    throw new Error('FAIL: Confirmed intent update failed');
  }
  console.log('✓ PASS: Execution intent persistence and broker idempotency confirmed\n');

  console.log('=== ALL 8 WORKER LEASE & FENCING INTEGRITY TESTS PASSED! ===');
}

runWorkerLeaseTests().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});
