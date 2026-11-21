import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { initializeApp, getApps, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const UNRESOLVED_INTENT_STATUSES = [
  'SUBMISSION_IN_PROGRESS',
  'UNKNOWN_RECONCILIATION_REQUIRED',
  'NO_EVIDENCE_OF_EXECUTION',
  'MANUAL_REVIEW_REQUIRED',
  'BLOCKED_OPERATOR_REVIEW',
];

function getArg(flag: string): string {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < process.argv.length) {
    return String(process.argv[idx + 1] || '').trim();
  }
  const prefix = `${flag}=`;
  const eqArg = process.argv.find(a => a.startsWith(prefix));
  return eqArg ? eqArg.slice(prefix.length).trim() : '';
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

async function main() {
  const revision = getArg('--revision');
  const operator = getArg('--operator') || process.env.USER || 'operator-cli';
  const shouldUnpause = hasFlag('--unpause');
  const shouldClearStaleLease = hasFlag('--clear-stale-lease');
  const diagnoseOnly = hasFlag('--diagnose');

  if (!revision && !diagnoseOnly) {
    console.error(
      'Usage: npx tsx scripts/authorize_revision.ts --revision <CLOUD_RUN_REVISION> [--unpause] [--clear-stale-lease]'
    );
    console.error('   or: npx tsx scripts/authorize_revision.ts --diagnose');
    process.exit(1);
  }

  const configPath = path.resolve(__dirname, '..', 'firebase-applet-config.json');
  const cfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const projectId = process.env.GOOGLE_CLOUD_PROJECT || cfg.projectId;
  const databaseId = process.env.FIRESTORE_DATABASE_ID || cfg.firestoreDatabaseId || '(default)';

  if (!projectId) {
    console.error('Missing projectId in firebase-applet-config.json or GOOGLE_CLOUD_PROJECT.');
    process.exit(1);
  }

  const app = getApps().length
    ? getApps()[0]
    : initializeApp({
        credential: applicationDefault(),
        projectId,
      });

  const db = databaseId && databaseId !== '(default)' ? getFirestore(app, databaseId) : getFirestore(app);
  const authRef = db.collection('terminal_system_control').doc('deployment_authority');
  const safetyRef = db.collection('terminal_system_control').doc('safety_state');
  const leaseRef = db.collection('terminal_worker_leases').doc('primary_trading_worker');
  const tradingStateRef = db.collection('terminal_trading_state').doc('primary_state');
  const nowMs = Date.now();

  if (revision && !diagnoseOnly) {
    const auditRef = db
      .collection('terminal_operator_audit_logs')
      .doc(`rev-auth-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`);

    const result = await db.runTransaction(async tx => {
      const [authSnap, leaseSnap, safetySnap] = await Promise.all([
        tx.get(authRef),
        tx.get(leaseRef),
        tx.get(safetyRef),
      ]);
      const prevAuth = authSnap.exists ? (authSnap.data() as Record<string, any>) : {};
      const prevRevision = String(prevAuth.authorizedProductionRevision || 'none');
      const currentEpoch = Number(prevAuth.activeFencingEpoch || 1);

      const nextAuth = {
        authorizedProductionRevision: revision,
        authorityState: 'ACTIVE',
        activeFencingEpoch: Number.isFinite(currentEpoch) && currentEpoch >= 1 ? currentEpoch : 1,
        updatedAtMs: nowMs,
        reason: `Authorized Cloud Run revision ${revision} (replaced ${prevRevision}) via authorize_revision CLI by ${operator}.`,
      };

      tx.set(authRef, nextAuth, { merge: true });

      let leaseAction = 'unchanged';
      if (leaseSnap.exists) {
        const lease = leaseSnap.data() as Record<string, any>;
        const inFlight = Number(lease.inFlightMutatingRequests || 0);
        const hasUnrecovered =
          Array.isArray(lease.activeTransmissions) &&
          lease.activeTransmissions.some((t: any) => t?.status !== 'RECONCILED' || !t?.operatorCleared);

        if (lease.revision !== revision && inFlight === 0 && !hasUnrecovered) {
          tx.update(leaseRef, {
            status: 'released',
            expiresAtMs: nowMs,
            releasedAtMs: nowMs,
            lastDeniedReason: null,
          });
          leaseAction = 'released_old_idle_lease';
        } else if (shouldClearStaleLease && lease.revision !== revision) {
          const clearedTransmissions = Array.isArray(lease.activeTransmissions)
            ? lease.activeTransmissions.map((t: any) => ({
                ...t,
                status: 'RECONCILED',
                operatorCleared: true,
                clearedAtMs: nowMs,
                clearedBy: operator,
              }))
            : [];
          tx.update(leaseRef, {
            status: 'released',
            expiresAtMs: nowMs,
            releasedAtMs: nowMs,
            inFlightMutatingRequests: 0,
            activeTransmissions: clearedTransmissions,
            lastDeniedReason: null,
          });
          leaseAction = 'operator_cleared_stale_old_revision_lease';
        }
      }

      let pauseAction = 'unchanged';
      if (shouldUnpause) {
        const safety = safetySnap.exists ? (safetySnap.data() as Record<string, any>) : {};
        if (safety.emergencyStop === true) {
          pauseAction = 'skipped_emergency_stop_active';
        } else {
          tx.set(
            safetyRef,
            {
              globalPaused: false,
              updatedAtMs: nowMs,
              updatedBy: operator,
              reason: `Global execution pause cleared via authorize_revision --unpause by ${operator}.`,
            },
            { merge: true }
          );
          pauseAction = 'global_pause_cleared';
        }
      }

      tx.create(auditRef, {
        auditId: auditRef.id,
        endpoint: 'CLI:scripts/authorize_revision.ts',
        action: 'AUTHORIZE_PRODUCTION_REVISION',
        operatorId: operator,
        sessionId: null,
        outcome: 'EXECUTED',
        reason: nextAuth.reason,
        details: {
          previousRevision: prevRevision,
          authorizedProductionRevision: revision,
          authorityState: 'ACTIVE',
          activeFencingEpoch: nextAuth.activeFencingEpoch,
          leaseAction,
          pauseAction,
        },
        timestampMs: nowMs,
        timestampIso: new Date(nowMs).toISOString(),
      });

      return { prevRevision, nextAuth, leaseAction, pauseAction };
    });

    console.log('SUCCESS: Authorized Cloud Run revision in Firestore.');
    console.log(JSON.stringify({ projectId, databaseId, ...result }, null, 2));
  }

  // Always print full live Firestore control-plane diagnostics so any lease/pause/wave blocker is visible immediately
  const [authSnap, leaseSnap, safetySnap, tradingSnap, unresolvedSnap] = await Promise.all([
    authRef.get(),
    leaseRef.get(),
    safetyRef.get(),
    tradingStateRef.get(),
    db.collection('terminal_execution_intents').where('status', 'in', UNRESOLVED_INTENT_STATUSES).get(),
  ]);

  const unresolvedIntents = unresolvedSnap.docs.map(d => {
    const data = d.data() as Record<string, any>;
    return {
      intentId: d.id,
      epic: data.epic,
      leg: data.leg,
      direction: data.direction,
      status: data.status,
      brokerDealId: data.brokerDealId || null,
      workerId: data.workerId || null,
      revision: data.revision || null,
      updatedAt: data.updatedAtMs ? new Date(data.updatedAtMs).toISOString() : null,
      reconciliationNotes: data.reconciliationNotes || null,
    };
  });

  if (shouldClearStaleLease && unresolvedIntents.length > 0) {
    const staleCleared: string[] = [];
    for (const docSnap of unresolvedSnap.docs) {
      const data = docSnap.data() as Record<string, any>;
      const ageMs = nowMs - Number(data.updatedAtMs || data.createdAtMs || 0);
      if (!data.brokerDealId && ageMs > 120_000) {
        await docSnap.ref.update({
          status: 'OPERATOR_CLEARED',
          reconciliationNotes: `Cleared stale unresolved intent (no brokerDealId) by ${operator} via authorize_revision --clear-stale-lease.`,
          updatedAtMs: nowMs,
        });
        staleCleared.push(docSnap.id);
      }
    }
    if (staleCleared.length > 0) {
      console.log('CLEARED STALE UNRESOLVED INTENTS (no brokerDealId, >2m old):', staleCleared);
    }
  }

  const leaseData = leaseSnap.exists ? (leaseSnap.data() as Record<string, any>) : null;
  const tradingData = tradingSnap.exists ? (tradingSnap.data() as Record<string, any>) : null;
  const nonIdleWaves = Object.entries((tradingData?.waveStates as Record<string, any>) || {})
    .filter(([, ws]) => ws && ws.state !== 'WAITING_FOR_SIGNAL' && ws.state !== 'WAITING_FOR_NEXT_SIGNAL')
    .map(([epic, ws]) => ({
      epic,
      state: ws.state,
      direction: ws.direction,
      leg1Status: ws.leg1Status,
      leg1OrderId: ws.leg1OrderId,
      leg1PositionId: ws.leg1PositionId,
      initiationMode: ws.initiationMode,
    }));

  console.log('\n=== FIRESTORE CONTROL-PLANE DIAGNOSTICS ===');
  console.log(
    JSON.stringify(
      {
        deploymentAuthority: authSnap.exists ? authSnap.data() : null,
        safetyState: safetySnap.exists ? safetySnap.data() : null,
        workerLease: leaseData
          ? {
              status: leaseData.status,
              workerId: leaseData.workerId,
              revision: leaseData.revision,
              fencingToken: leaseData.fencingToken,
              expiresInMs: Number(leaseData.expiresAtMs || 0) - nowMs,
              inFlightMutatingRequests: leaseData.inFlightMutatingRequests || 0,
              activeTransmissions: leaseData.activeTransmissions || [],
              lastDeniedRevision: leaseData.lastDeniedRevision || null,
              lastDeniedReason: leaseData.lastDeniedReason || null,
            }
          : null,
        unresolvedIntentsCount: unresolvedIntents.length,
        unresolvedIntents,
        nonIdleWaves,
      },
      null,
      2
    )
  );
}

main().catch(err => {
  console.error('FAILED:', err?.message || err);
  process.exit(1);
});
