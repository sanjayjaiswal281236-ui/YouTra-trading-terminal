import {
  InProcessTestStoreAdapter,
} from '../vaultStore';

import {
  securityStore,
  maintainWorkerLease,
  isLeaderWorker,
  leaderFencingToken,
  leaderLeaseExpiresAtMs,
  setWorkerLeaderForTest,
  resetDurableTradingStateHydrationForTest,
  syncAllLiveMarketsForTest,
  setMockTransportHook,
  resetMockTransportRequestCounter,
  getMockTransportRequestCounter,
  setShuttingDownForTest,
} from '../server';

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`ASSERTION FAILED: ${message}`);
}

async function main() {
  const originalAdapter = securityStore.getAdapter();
  const originalWorkerEnabled = process.env.ENABLE_TRADING_WORKER;
  const originalCandidateMode = process.env.CANDIDATE_VERIFICATION_MODE;

  try {
    process.env.ENABLE_TRADING_WORKER = 'true';
    process.env.CANDIDATE_VERIFICATION_MODE = 'false';
    setShuttingDownForTest(false);
    resetDurableTradingStateHydrationForTest(true);
    setMockTransportHook(async () => ({
      ok: true,
      status: 200,
      data: {},
    }));

    console.log('TEST 1: Lease verification failure demotes existing leader');

    const adapter1 = new InProcessTestStoreAdapter();
    adapter1.acquireOrRenewWorkerLease = async () => {
      throw new Error('SIMULATED_LEASE_STORAGE_FAILURE');
    };

    securityStore.setAdapterForTest(adapter1);
    setWorkerLeaderForTest(true, 26026, Date.now() + 15000);

    const leaseResult = await maintainWorkerLease();

    assert(leaseResult === false, 'Lease maintenance must return false');
    assert(isLeaderWorker === false, 'Worker must be demoted');
    assert(leaderFencingToken === 0, 'Fencing token must be cleared');
    assert(leaderLeaseExpiresAtMs === 0, 'Lease expiry must be cleared');

    console.log('PASS: Lease exception clears leadership and fencing state');

    console.log('TEST 2: Market sync makes no broker requests after lease failure');

    const adapter2 = new InProcessTestStoreAdapter();
    adapter2.acquireOrRenewWorkerLease = async () => {
      throw new Error('SIMULATED_MARKET_SYNC_LEASE_FAILURE');
    };

    securityStore.setAdapterForTest(adapter2);
    setWorkerLeaderForTest(true, 27027, Date.now() + 15000);
    resetMockTransportRequestCounter();

    await syncAllLiveMarketsForTest();

    assert(
      getMockTransportRequestCounter() === 0,
      `Expected zero broker transport requests; got ${getMockTransportRequestCounter()}`
    );
    assert(isLeaderWorker === false, 'Market sync failure must clear leadership');
    assert(leaderFencingToken === 0, 'Market sync failure must clear fencing token');

    console.log('PASS: Market sync aborts before broker transport when lease verification fails');
    console.log('\nRESULT: 2/2 focused lease fail-closed regression tests passed');
  } finally {
    securityStore.setAdapterForTest(originalAdapter);
    setWorkerLeaderForTest(false, 0, 0);
    resetDurableTradingStateHydrationForTest(false);
    setMockTransportHook(null);
    setShuttingDownForTest(false);

    if (originalWorkerEnabled === undefined) delete process.env.ENABLE_TRADING_WORKER;
    else process.env.ENABLE_TRADING_WORKER = originalWorkerEnabled;

    if (originalCandidateMode === undefined) delete process.env.CANDIDATE_VERIFICATION_MODE;
    else process.env.CANDIDATE_VERIFICATION_MODE = originalCandidateMode;
  }
}

main().catch(error => {
  console.error('\nFAILED:', error);
  process.exitCode = 1;
});
