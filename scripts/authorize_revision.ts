import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { initializeApp, getApps, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getArg(flag: string): string {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < process.argv.length) {
    return String(process.argv[idx + 1] || '').trim();
  }
  const prefix = `${flag}=`;
  const eqArg = process.argv.find(a => a.startsWith(prefix));
  return eqArg ? eqArg.slice(prefix.length).trim() : '';
}

async function main() {
  const revision = getArg('--revision');
  const operator = getArg('--operator') || process.env.USER || 'operator-cli';
  if (!revision) {
    console.error('Usage: npx tsx scripts/authorize_revision.ts --revision <CLOUD_RUN_REVISION>');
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
  const leaseRef = db.collection('terminal_worker_leases').doc('primary_trading_worker');
  const auditRef = db
    .collection('terminal_operator_audit_logs')
    .doc(`rev-auth-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`);

  const nowMs = Date.now();
  const result = await db.runTransaction(async tx => {
    const [authSnap, leaseSnap] = await Promise.all([tx.get(authRef), tx.get(leaseRef)]);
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

    // Cleanly release any idle lease held by an older revision so the new revision acquires leadership immediately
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
      },
      timestampMs: nowMs,
      timestampIso: new Date(nowMs).toISOString(),
    });

    return { prevRevision, nextAuth };
  });

  console.log('SUCCESS: Authorized Cloud Run revision in Firestore.');
  console.log(JSON.stringify({ projectId, databaseId, ...result }, null, 2));
}

main().catch(err => {
  console.error('FAILED to authorize revision:', err?.message || err);
  process.exit(1);
});
