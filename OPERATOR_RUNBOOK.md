# YOUtra Multi-Portfolio Bot — Production Operator Runbook

**Project ID:** `youtra-multi-portfolio-bot` (`294365060456`)  
**Region:** `europe-west2`  
**Production Firestore Database:** `ai-studio-capitalcomrenkoa-51c13232-27aa-45fd-b7c0-88b3ace1042e`  
**Isolated Candidate Verification Firestore Database:** `youtra-candidate-verify-db`

---

## 0. Mandatory Pre-Production Safety Gate: Isolated Offline & Read-Only Verification

This system connects to **Capital.com LIVE ONLY** (no Demo account or Demo endpoint exists). Before authorizing any container build or LIVE deployment, every new build digest must pass the complete isolated verification suite cleanly:

1. Verify `globalPaused = true`, `emergencyStop = true`, `botRunning = false`, and all five instruments (`XAUUSD`, `US100`, `ETHUSD`, `BTCUSD`, `USOIL`) are set to `MANUAL` (`autoMode = false`).
2. Run the deterministic verification suites locally against the build before containerization (using isolated in-memory mocks / test doubles only — never live broker mutations):
   ```bash
   npx tsx scripts/test_duplicate_order_prevention.ts
   npx tsx scripts/test_safety_remediations.ts
   ```
3. Confirm `100% SUCCESS` across all safety, strategy, reconciliation, handover, recovery, durable-state, and candidate isolation tests and zero unresolved intents.
4. Only run read-only live API checks (`GET /api/bot/verify-live-capabilities`) with `ENABLE_TRADING_WORKER=false` or `globalPaused=true`/`emergencyStop=true`.

---

## 1. Architecture & Isolation Invariants

Because Google Cloud IAM `roles/datastore.user` is database-wide and server-side Admin SDKs bypass Firestore Security Rules, **candidate revisions and production revisions are isolated into two separate Cloud Run services, two separate IAM Service Accounts, two separate Secret Manager secrets, and two separate Firestore databases**:

| Role | Cloud Run Service | Service Account | Encryption Secret | Firestore Database | Trading Flags |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Candidate Verification** | `youtra-candidate-verify` | `youtra-candidate-sa@youtra-multi-portfolio-bot.iam.gserviceaccount.com` | `CANDIDATE_TERMINAL_ENCRYPTION_KEY:1` (**Zero** IAM access to production `TERMINAL_ENCRYPTION_KEY`) | `youtra-candidate-verify-db` (Synthetic test data only; **Zero** access to production DB) | `CANDIDATE_VERIFICATION_MODE=true`, `ENABLE_TRADING_WORKER=false` |
| **Production Execution** | `youtra-prod-worker` | `youtra-prod-sa@youtra-multi-portfolio-bot.iam.gserviceaccount.com` | `TERMINAL_ENCRYPTION_KEY:1` | `ai-studio-capitalcomrenkoa-51c13232-27aa-45fd-b7c0-88b3ace1042e` | `CANDIDATE_VERIFICATION_MODE=false`, `ENABLE_TRADING_WORKER=true` |

### Hard Code-Level Candidate Isolation & Durable State Guards
- **Firestore IAM vs Security Rules Note:** `firestore.rules` explicitly denies all client SDK reads/writes (`allow read, write: if false`), whereas server-side `firebase-admin` bypasses Security Rules and relies on Cloud IAM (`roles/datastore.user`) scoped at the database boundary (`ai-studio-capitalcomrenkoa-51c13232-27aa-45fd-b7c0-88b3ace1042e` vs `youtra-candidate-verify-db`).
- **Authoritative Durable Trading State (`terminal_trading_state/autonomous_engine_state`):** `waveStates`, `autoDealRegistry`, `consumedSignalKeys`, `firstCrossoverWaitSignalKey`, `completedWaveDir`, `modeVersions`, and `intentLinks` are persisted transactionally to Firestore (`terminal_trading_state`). Local `/live_station_state.json` is only a fallback cache; on worker startup, `restoreDurableTradingStateBeforeExecution()` hydrates Firestore state fail-closed before any market sync or signal evaluation. Unreferenced external broker orders are never blindly adopted.
- When `CANDIDATE_VERIFICATION_MODE=true`:
  - `vaultStore.ts` refuses to connect to the production Firestore database (`ai-studio-capitalcomrenkoa-51c13232-27aa-45fd-b7c0-88b3ace1042e`).
  - `vaultStore.ts` fails closed with `CANDIDATE_ISOLATION_VIOLATION_PRODUCTION_SECRET` if `TERMINAL_ENCRYPTION_KEY`, `TERMINAL_ENCRYPTION_KEY_FILE`, or a non-candidate Secret Manager secret is mounted.
  - `vaultStore.ts` rejects `acquireOrRenewWorkerLease` and `claimExecutionIntent` with `CANDIDATE_VERIFICATION_MODE_ISOLATED`.
  - `server.ts` blocks all mutating `capitalFetch` requests (`POST`/`PUT`/`DELETE`) and mutating `/api/admin/recovery/*` endpoints.

### Continuous Worker, Graceful Drain & Secret Pinning Requirements
- **Instance CPU & Scaling:** Production revisions must run with `--no-cpu-throttling --min-instances=1 --max-instances=1` so background Renko and reconciliation loops are not throttled between HTTP requests and at most one container instance runs per revision.
- **Graceful Shutdown & Drain (`SIGTERM` / `SIGINT`):** `initiateGracefulShutdown()` immediately stops accepting new mutating requests (`WORKER_SHUTTING_DOWN`), waits for active `inFlightMutatingRequests` to complete, flushes durable trading state, and calls `releaseWorkerLease()`. If requests remain in flight past the drain window, `releaseWorkerLease()` **refuses** to mark the lease `'released'` and records `ORPHANED_IN_FLIGHT_DETECTED` so the next worker cannot acquire leadership until operator recovery completes.
- **Pinned Secret Versions:** Never use `/versions/latest` or `:latest`. `vaultStore.ts` fails closed with `ENCRYPTION_KEY_VERSION_NOT_PINNED` if a secret version is not an explicit integer (e.g. `:1`).
- **Immutable Image Digest:** Always deploy by immutable sha256 image digest (`@sha256:...`), never mutable tags.

---

## 2. Step-by-Step Deployment Sequence

### Step 1: Build Container Image & Record Immutable Digest
```bash
gcloud builds submit --tag europe-west2-docker.pkg.dev/youtra-multi-portfolio-bot/youtra-repo/youtra-bot:build-$(date +%Y%m%d-%H%M%S)
```

**Verification after Step 1:**
```bash
IMAGE_DIGEST=$(gcloud artifacts docker images describe \
  europe-west2-docker.pkg.dev/youtra-multi-portfolio-bot/youtra-repo/youtra-bot:latest \
  --format='value(image_summary.digest)')
echo "Pinned Image Digest: ${IMAGE_DIGEST}"
# Must output sha256:<64-hex-chars>
```

---

### Step 2: Deploy to Isolated Candidate Service (Smoke & UI Verification)
Deploy the digest to the isolated `youtra-candidate-verify` service using `youtra-candidate-sa` (which has zero IAM access to production `TERMINAL_ENCRYPTION_KEY` or the production Firestore database), isolated `CANDIDATE_TERMINAL_ENCRYPTION_KEY:1`, isolated `youtra-candidate-verify-db` containing only synthetic test data, `CANDIDATE_VERIFICATION_MODE=true`, and `ENABLE_TRADING_WORKER=false`:

```bash
CANDIDATE_SUFFIX="cand-$(date +%Y%m%d-%H%M)"

gcloud run deploy youtra-candidate-verify \
  --project=youtra-multi-portfolio-bot \
  --region=europe-west2 \
  --image="europe-west2-docker.pkg.dev/youtra-multi-portfolio-bot/youtra-repo/youtra-bot@${IMAGE_DIGEST}" \
  --service-account="youtra-candidate-sa@youtra-multi-portfolio-bot.iam.gserviceaccount.com" \
  --revision-suffix="${CANDIDATE_SUFFIX}" \
  --no-traffic \
  --min-instances=0 \
  --max-instances=1 \
  --set-env-vars="NODE_ENV=production,CANDIDATE_VERIFICATION_MODE=true,ENABLE_TRADING_WORKER=false,CANDIDATE_FIRESTORE_DATABASE_ID=youtra-candidate-verify-db" \
  --set-secrets="CANDIDATE_TERMINAL_ENCRYPTION_KEY=CANDIDATE_TERMINAL_ENCRYPTION_KEY:1"
```

**Verification after Step 2:**
```bash
gcloud run revisions describe "youtra-candidate-verify-${CANDIDATE_SUFFIX}" \
  --project=youtra-multi-portfolio-bot \
  --region=europe-west2 \
  --format="yaml(spec.serviceAccountName,spec.containers[0].env,status.conditions)"
# Verify:
# 1. serviceAccountName == youtra-candidate-sa@youtra-multi-portfolio-bot.iam.gserviceaccount.com
# 2. CANDIDATE_VERIFICATION_MODE == "true" and ENABLE_TRADING_WORKER == "false"
# 3. CANDIDATE_FIRESTORE_DATABASE_ID == "youtra-candidate-verify-db"
# 4. TERMINAL_ENCRYPTION_KEY is NOT mounted; only CANDIDATE_TERMINAL_ENCRYPTION_KEY:1 is mounted
```

---

### Step 3: Drain Current Production Authority & Perform Deterministic Handover Verification
Before creating or promoting a new production revision, transition `terminal_system_control/deployment_authority` to `DRAINING` so the existing production worker stops initiating new order dispatches and releases its lease once `inFlightMutatingRequests == 0`:

```bash
gcloud firestore documents patch \
  "projects/youtra-multi-portfolio-bot/databases/ai-studio-capitalcomrenkoa-51c13232-27aa-45fd-b7c0-88b3ace1042e/documents/terminal_system_control/deployment_authority" \
  --update-mask=authorityState,updatedAtMs
# Set authorityState = "DRAINING"
```

**Deterministic Handover Verification Checklist (Replaces Fixed Sleep):**
Do **not** rely on a fixed sleep timer as proof of worker shutdown. Explicitly verify all 6 handover gates (`evaluateHandoverReadiness`) before proceeding to Step 5:

1. **Lease Release or Independent Expiry Verified:**
   Inspect `terminal_worker_lease/trading_engine_leader` in Firestore and confirm either `status == "released"` or `expiresAtMs < current_epoch_ms`.
2. **Zero In-Flight Mutating Requests on Old Revision:**
   Confirm `terminal_worker_lease/trading_engine_leader.inFlightMutatingRequests == 0` in Firestore and query `/api/bot/status` on the old revision to confirm `workerLease.inFlightMutatingRequests == 0`.
3. **Zero Unresolved Execution Intents:**
   Query `terminal_execution_intents` and confirm zero documents exist in `SUBMISSION_IN_PROGRESS`, `UNKNOWN_RECONCILIATION_REQUIRED`, `NO_EVIDENCE_OF_EXECUTION`, or `MANUAL_REVIEW_REQUIRED`.
4. **Capital.com Positions & Working Orders Reconciled:**
   Verify live `/positions` and `/workingorders` match persisted wave states with zero unattributed or orphaned orders.
5. **Old Revision Blocked by Final Execution Fence:**
   Confirm `terminal_system_control/deployment_authority.authorityState != "ACTIVE"` and `workerLease.isLeader == false` on the old revision so any late `capitalFetch` call is rejected at the final pre-transmission fence.
6. **New Revision Leadership Gate Enforced:**
   Code-level guard in `vaultStore.ts:acquireOrRenewWorkerLease` automatically rejects leadership acquisition with `HANDOVER_BLOCKED_IN_FLIGHT_REQUESTS` or `HANDOVER_BLOCKED_UNRESOLVED_INTENTS` if items 2 or 3 are not satisfied.

---

### Step 4: Deploy Production Revision with `--no-traffic`, Pinned Digest, and Pinned Secret Version
Deploy the verified image digest to `youtra-prod-worker` with `--no-traffic`, `--no-cpu-throttling`, `--min-instances=1`, `--max-instances=1`, and an explicit `--revision-suffix`:

```bash
PROD_SUFFIX="prod-$(date +%Y%m%d-%H%M)"
EXPECTED_PROD_REV="youtra-prod-worker-${PROD_SUFFIX}"

gcloud run deploy youtra-prod-worker \
  --project=youtra-multi-portfolio-bot \
  --region=europe-west2 \
  --image="europe-west2-docker.pkg.dev/youtra-multi-portfolio-bot/youtra-repo/youtra-bot@${IMAGE_DIGEST}" \
  --service-account="youtra-prod-sa@youtra-multi-portfolio-bot.iam.gserviceaccount.com" \
  --revision-suffix="${PROD_SUFFIX}" \
  --no-traffic \
  --no-cpu-throttling \
  --min-instances=1 \
  --max-instances=1 \
  --set-env-vars="NODE_ENV=production,CANDIDATE_VERIFICATION_MODE=false,ENABLE_TRADING_WORKER=true,SECRET_MANAGER_SECRET_NAME=projects/294365060456/secrets/TERMINAL_ENCRYPTION_KEY/versions/1" \
  --set-secrets="TERMINAL_ENCRYPTION_KEY=TERMINAL_ENCRYPTION_KEY:1"
```

> **Note:** Even though `ENABLE_TRADING_WORKER=true` is set on the new revision `youtra-prod-worker-${PROD_SUFFIX}`, it **cannot** acquire the worker lease yet because `deployment_authority.authorizedProductionRevision` still points to the old revision, `authorityState` is `DRAINING`, and `acquireOrRenewWorkerLease` enforces the handover gates (`inFlightMutatingRequests == 0` and zero unresolved intents).

**Verification after Step 4:**
```bash
gcloud run revisions describe "${EXPECTED_PROD_REV}" \
  --project=youtra-multi-portfolio-bot \
  --region=europe-west2 \
  --format="yaml(status.conditions,spec.containerConcurrency,metadata.annotations)"
# Confirm Ready=True, minScale=1, maxScale=1, cpu-throttling=false
```

---

### Step 5: Authorize Exact Production Revision in Firestore Authority Document
Only after all 6 checks in Step 3 are verified, atomically update `terminal_system_control/deployment_authority` to set `authorizedProductionRevision` to `"${EXPECTED_PROD_REV}"`, increment `activeFencingEpoch` (e.g., `+100`), and set `authorityState = "ACTIVE"`:

```json
{
  "authorizedProductionRevision": "youtra-prod-worker-prod-YYYYMMDD-HHMM",
  "authorityState": "ACTIVE",
  "activeFencingEpoch": 500,
  "updatedAtMs": 1763198000000,
  "notes": "Promoted verified digest sha256:... after 6-point handover verification"
}
```

**Verification after Step 5:**
Inspect `terminal_worker_lease/trading_engine_leader` in Firestore and confirm:
- `revision == "${EXPECTED_PROD_REV}"`
- `fencingToken > 500`
- `status == "active"`
- `inFlightMutatingRequests == 0`

---

### Step 6: Migrate HTTP Traffic to the Authorized Production Revision
```bash
gcloud run services update-traffic youtra-prod-worker \
  --project=youtra-multi-portfolio-bot \
  --region=europe-west2 \
  --to-revisions="${EXPECTED_PROD_REV}=100"
```

**Verification after Step 6:**
```bash
gcloud run services describe youtra-prod-worker \
  --project=youtra-multi-portfolio-bot \
  --region=europe-west2 \
  --format="value(status.traffic)"
# Confirm 100% traffic routed to ${EXPECTED_PROD_REV}
```

---

## 3. Emergency Rollback Procedure

Because Cloud Run revisions are immutable, rolling back **never** edits environment variables on an existing revision. Instead:

1. **Block New Dispatches Immediately:**
   Set `terminal_system_control/deployment_authority.authorityState = "DRAINING"` (or `"PAUSED"`).
2. **Execute Deterministic 6-Point Handover Verification (No Fixed Sleep Assumption):**
   Verify in Firestore and `/api/bot/status`:
   - `terminal_worker_lease/trading_engine_leader.status == "released"` (or `expiresAtMs < now`)
   - `terminal_worker_lease/trading_engine_leader.inFlightMutatingRequests == 0`
   - Zero unresolved intents in `terminal_execution_intents` (`SUBMISSION_IN_PROGRESS`, `UNKNOWN_RECONCILIATION_REQUIRED`, `NO_EVIDENCE_OF_EXECUTION`, `MANUAL_REVIEW_REQUIRED`).
   - If any intent is unresolved, **STOP**. Reconcile against the Capital.com web terminal before transferring authority.
3. **Transfer Authority Back to Previous Known-Good Revision (`PREV_PROD_REV`):**
   Update `terminal_system_control/deployment_authority`:
   - `authorizedProductionRevision = "${PREV_PROD_REV}"`
   - `activeFencingEpoch = <current + 100>`
   - `authorityState = "ACTIVE"`
4. **Shift HTTP Traffic Back to `PREV_PROD_REV`:**
   ```bash
   gcloud run services update-traffic youtra-prod-worker \
     --project=youtra-multi-portfolio-bot \
     --region=europe-west2 \
     --to-revisions="${PREV_PROD_REV}=100"
   ```
5. **Verification after Rollback:**
   Confirm `terminal_worker_lease/trading_engine_leader.revision == "${PREV_PROD_REV}"` and `fencingToken` reflects the incremented epoch.

---

## 4. SIGKILL / OOM Crash Recovery Procedure for Orphaned In-Flight Transmissions

If a worker instance is abruptly terminated by `SIGKILL`, container OOM, or host eviction while a mutating broker request (`POST`/`PUT`/`DELETE` in `capitalFetch()`) is in flight:

### Invariants Enforced by Code
1. **Fail-Closed Pre-Send Persistence:** Before `fetch()` is invoked, `capitalFetch()` atomically increments `inFlightMutatingRequests` and appends an `ActiveTransmissionRecord` (`status: "IN_FLIGHT"`) in `terminal_worker_lease/trading_engine_leader`, and verifies the persisted state via read-back.
2. **Lease Expiry Never Clears In-Flight State:** When the crashed worker's lease TTL (`expiresAtMs`) expires, `acquireOrRenewWorkerLease()` **refuses** to transfer leadership or reset `inFlightMutatingRequests` (`HANDOVER_BLOCKED_IN_FLIGHT_REQUESTS`). Lease expiry is never treated as proof that Capital.com did not receive or execute the request.
3. **No Auto-Clear of Unresolved Intents:** Any associated `ExecutionIntentRecord` remains in `SUBMISSION_IN_PROGRESS` / `UNKNOWN_RECONCILIATION_REQUIRED` / `MANUAL_REVIEW_REQUIRED` and cannot be claimed or retried automatically.

### Step-by-Step Operator Recovery Sequence (Authenticated `/api/admin/recovery/*` Endpoints)

Operator recovery endpoints require:
1. An authenticated session (`Authorization: Bearer <sessionToken>` or `cr_session` cookie — dev-preview bypasses are permanently disabled on `/api/admin/recovery/*`) that explicitly carries `role: "operator"` or `permissions: ["operator_recovery"]` (issued only when login/setup explicitly requests `role: "operator"` and presents the configured `OPERATOR_RECOVERY_SECRET`).
2. For all mutating recovery requests (and GET recovery requests when configured): `OPERATOR_RECOVERY_SECRET` (>= 32 chars) MUST be configured in environment/Secret Manager and matched timing-safely via the `X-Operator-Recovery-Secret` header (`503` fail-closed if unconfigured; `403` if mismatched).
3. Same-origin / allowlisted `Origin` validation on mutating requests (and mandatory allowlisted `Origin`/`Referer` whenever authenticated via session cookie).
4. Fail-closed pre-execution operator audit logging to `terminal_operator_audit_logs` before mutating recovery actions execute.

Recovery endpoints **never** require acquiring the production worker lease and remain executable while `ENABLE_TRADING_WORKER` is dead or locked by orphaned in-flight requests. Mutating `/resolve` and `/lease/complete` execute inside Firestore transactions (`runTransaction`).

#### Step 0: Inspect Recovery & Lease Status
`GET /api/admin/recovery/status`
- Returns `workerLease`, `unresolvedIntents`, `recentIntents`, `operatorAuditLogs`, `deploymentAuthority`, and `durableStateHydration`.

#### Step 1: Detect Orphaned Lease & Trigger Automated Broker Reconciliation
`POST /api/admin/recovery/detect-orphans` (invokes `detectAndReconcileOrphanedInFlightLease()`):
- Identifies every `ActiveTransmissionRecord` on the expired lease where `inFlightMutatingRequests > 0` or `status != "RECONCILED"` / `!operatorCleared`.
- Transitions each orphaned transmission to `ORPHANED_RECONCILIATION_REQUIRED` and sets `crashRecoveryStatus = "ORPHANED_RECONCILIATION_REQUIRED"` on the lease document.
- Transitions each associated `ExecutionIntentRecord` to `UNKNOWN_RECONCILIATION_REQUIRED` (`orphanedTransmission = true`).
- Executes `reconcileIntentByDiff()` against Capital.com (`GET /positions`, `GET /workingorders`, `GET /confirms/{dealReference}`, `GET /history/activity`).

If local/persisted telemetry decrement retries are pending, optionally invoke:
`POST /api/admin/recovery/telemetry/recover`

#### Step 2: Inspect Reconciliation & Position Stop-Out / Disappearance Outcome (`YTA-02`)
Check the resulting `ExecutionIntentRecord` status in `terminal_execution_intents/{intentId}` and active wave states:
- **`CONFIRMED`**: The intent had a recorded `brokerDealReference` that resolved via `/confirms/{dealReference}` to a single matching order. Verify `brokerDealId` matches the active wave leg state.
- **`NO_EVIDENCE_OF_EXECUTION`**: Capital.com was reachable and returned zero matching positions or working orders after the pre-dispatch snapshot. **Operator confirmation is still required** before resolving the intent or resetting the wave.
- **`MANUAL_REVIEW_REQUIRED` (Intent or Wave State)**:
  - For intents: multiple candidates existed, parameters diverged, or an order appeared without an unambiguous `brokerDealReference` confirmation link (inspect `ambiguousCandidateEvidence`).
  - For active waves (`YTA-02`): if Leg 1 or Leg 2 disappears from Capital.com without confirmed `TAKE_PROFIT` (Leg 1 5-brick TP) or `STOP_LOSS` evidence (for example, `UNKNOWN` / `MANUAL_OR_EXTERNAL` / ambiguous closure), the wave cancels any unfilled pending Leg 2, enters `MANUAL_REVIEW_REQUIRED`, and halts new entries on that epic until resolved by the operator. Confirmed `STOP_LOSS` exits mark `STOPPED_OUT` (never `TARGET_CLOSED`) and cleanly close the wave.

#### Step 3: Explicitly Resolve Every Unresolved Execution Intent (Idempotent)
For each intent in `UNKNOWN_RECONCILIATION_REQUIRED`, `NO_EVIDENCE_OF_EXECUTION`, or `MANUAL_REVIEW_REQUIRED`, call:
`POST /api/admin/recovery/intents/:intentId/resolve`
Body:
```json
{
  "operatorId": "operator-name",
  "resolution": "CONFIRMED | REJECTED",
  "brokerDealId": "required when resolution == CONFIRMED for LIMIT/MARKET intents",
  "notes": "Verified against Capital.com web terminal and /history/activity"
}
```
- Use `resolution = "CONFIRMED"` (with the verified `brokerDealId`) if the order is confirmed live on Capital.com and belongs to the autonomous wave leg.
- Use `resolution = "REJECTED"` if the operator verified on Capital.com that the order was not executed (or was manually closed/cancelled) and the intent must be permanently closed without automatic retry.
- Repeated identical calls return HTTP `200` with `idempotentReplay: true`; conflicting decisions or conflicting `brokerDealId` return HTTP `409`.

#### Step 4: Complete Orphaned Lease Recovery (Idempotent)
Only after **all** orphaned transmissions have been reconciled (`status == "RECONCILED"`) and **zero** unresolved execution intents remain in `terminal_execution_intents`, call:
`POST /api/admin/recovery/lease/complete`
Body:
```json
{
  "operatorId": "operator-name",
  "resolutionNotes": "All orphaned transmissions reconciled and intents resolved"
}
```
- Verifies `crashRecoveryStatus`, reconciled `activeTransmissions`, and `listUnresolvedExecutionIntents().length === 0`.
- Clears `inFlightMutatingRequests = 0`, marks `activeTransmissions` as `RECONCILED` + `operatorCleared: true`, sets `crashRecoveryStatus = "RECOVERED"`, and transitions the lease status to `"released"`.
- A new or restarted authorized production worker can now safely acquire leadership via `acquireOrRenewWorkerLease()`.


