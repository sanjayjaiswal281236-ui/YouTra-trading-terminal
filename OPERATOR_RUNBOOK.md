# YOUtra Multi-Portfolio Bot — Production Operator Runbook

**Project ID:** `youtra-multi-portfolio-bot` (`294365060456`)  
**Cloud Run Service:** `youtra-multi-portfolio-bot`  
**Region:** `europe-west3`  
**Previously Inspected Revision:** `youtra-multi-portfolio-bot-00001-lf8`  
**Previously Verified Runtime Service Account:** `youtra-bot-runtime@youtra-multi-portfolio-bot.iam.gserviceaccount.com`  
**Historical Image Digest (Baseline Reference Only):** `sha256:2780c68f784401353f1f8d6a24f4519c672b7ed403eddcff3a8e8dc833d3b3d3`  
**Production Firestore Database:** `ai-studio-capitalcomrenkoa-51c13232-27aa-45fd-b7c0-88b3ace1042e`  
**Isolated Candidate Verification Firestore Database:** `youtra-candidate-verify-db`

---

## 0. Mandatory Pre-Production Safety Gate: Isolated Offline & Read-Only Verification

This system connects to **Capital.com LIVE ONLY** (no Demo account or Demo endpoint exists). Before authorizing any container build or LIVE deployment, every new build digest must pass the complete isolated verification suite cleanly:

1. Verify `globalPaused = true`, `emergencyStop = true`, `botRunning = false`, `ENABLE_TRADING_WORKER = false`, and all five instruments (`XAUUSD`, `US100`, `ETHUSD`, `BTCUSD`, `USOIL`) are set to `MANUAL` (`autoMode = false`).
2. Run the deterministic verification suites locally against the build before containerization (using isolated in-memory mocks / test doubles only — never live broker mutations):
   ```bash
   npx tsx scripts/bootstrap_production_firestore.ts --test
   npx tsx scripts/test_final_engineering_completion.ts
   npx tsx scripts/test_execution_lifecycle_remediation.ts
   npx tsx scripts/test_duplicate_order_prevention.ts
   npx tsx scripts/test_safety_remediations.ts
   ```
3. Confirm `100% SUCCESS` across all safety, strategy, reconciliation, handover, recovery, durable-state, and candidate isolation tests and zero unresolved intents.
4. Only run read-only live API checks (`GET /api/bot/verify-live-capabilities`) with `ENABLE_TRADING_WORKER=false` or `globalPaused=true`/`emergencyStop=true`.

---

## 1. Architecture, Historical Cloud Baseline & Isolation Invariants

### Historically Verified Production Identity & Outstanding Operator Requirement
- **Cloud Run Service:** `youtra-multi-portfolio-bot` in region `europe-west3`
- **Runtime Service Account:** `youtra-bot-runtime@youtra-multi-portfolio-bot.iam.gserviceaccount.com` (previously verified to hold `roles/datastore.user` on project `youtra-multi-portfolio-bot` and `roles/secretmanager.secretAccessor` on `TERMINAL_ENCRYPTION_KEY`)
- **Previously Inspected Revision:** `youtra-multi-portfolio-bot-00001-lf8` (`sha256:2780c68f784401353f1f8d6a24f4519c672b7ed403eddcff3a8e8dc833d3b3d3`), which had `TERMINAL_ENCRYPTION_KEY` bound and Firestore collections `terminal_sessions` and `terminal_vault` present, while `OPERATOR_RECOVERY_SECRET` was absent.
- **Outstanding Operator Action Before Enabling Recovery Endpoints in Cloud Run:** The operator must create `OPERATOR_RECOVERY_SECRET` (>= 32 cryptographically random bytes) in Google Secret Manager, grant `roles/secretmanager.secretAccessor` on `OPERATOR_RECOVERY_SECRET` to `youtra-bot-runtime@youtra-multi-portfolio-bot.iam.gserviceaccount.com`, and mount it as a pinned version (`OPERATOR_RECOVERY_SECRET=OPERATOR_RECOVERY_SECRET:1`).

### Firestore Collections, Document Paths & Index Requirements
- **Firestore IAM vs Security Rules:** `firestore.rules` explicitly denies all direct client SDK reads/writes (`allow read, write: if false`) across all 8 root collections:
  1. `terminal_vault/{vaultId}` (`terminal_vault/primary`)
  2. `terminal_sessions/{tokenHash}`
  3. `terminal_auth_attempts/{clientKey}`
  4. `terminal_worker_lease/{leaseId}` (`terminal_worker_lease/trading_engine_leader`)
  5. `terminal_execution_intents/{intentId}`
  6. `terminal_trading_state/{stateId}` (`terminal_trading_state/primary`)
  7. `terminal_system_control/{controlDocId}` (`terminal_system_control/deployment_authority` and `terminal_system_control/safety_state`)
  8. `terminal_operator_audit_logs/{auditId}`
- **Authoritative Durable Trading State (`terminal_trading_state/primary`):** `waveStates`, `autoDealRegistry`, `consumedSignalKeys`, `firstCrossoverWaitSignalKey`, `completedWaveDir`, `completedWaveIds`, `symbolConfigs`, `maxMarginAllocationUsd`, `riskPercent`, `modeVersions`, and `intentLinks` are persisted transactionally to `terminal_trading_state/primary`. Local `/live_station_state.json` is only a local fallback cache; on worker startup, `restoreDurableTradingStateBeforeExecution()` hydrates `terminal_trading_state/primary` fail-closed before any market sync or signal evaluation.
- **Authoritative Durable Safety Control State (`terminal_system_control/safety_state`):** `hydrateSafetyControlState()` reads `terminal_system_control/safety_state` at startup. If the document is missing, corrupted, or unreadable in production, the server fails closed (`emergencyStop = true`, `globalPaused = true`, `botRunning = false`, `safetyPersistenceDegraded = true`, `source = 'fail_safe'`). Even when valid durable safety state is read, startup hydration never automatically sets `botRunning = true`.
- **Firestore Index Requirements (Zero Composite Indexes Required):**
  All runtime and bootstrap queries in `vaultStore.ts` and `scripts/bootstrap_production_firestore.ts` use single-field equality, `in`, or single-field `orderBy` queries, which are automatically satisfied by Firestore's default single-field indexing:
  - `terminal_sessions`: `.where('revoked', '==', false)` (single-field index on `revoked`)
  - `terminal_execution_intents`: `.where('status', 'in', [...UNRESOLVED_INTENT_STATUSES])` (single-field index on `status`)
  - `terminal_execution_intents`: `.orderBy('updatedAtMs', 'desc').limit(limit)` (single-field index on `updatedAtMs`)
  - `terminal_operator_audit_logs`: `.orderBy('timestampMs', 'desc').limit(limit)` (single-field index on `timestampMs`)
  - **Composite Indexes Required:** `0` (`firestore.indexes.json` requires no composite index entries).

### Candidate Isolation & Secret Pinning Invariants
- When `CANDIDATE_VERIFICATION_MODE=true`:
  - `vaultStore.ts` refuses to connect to the production Firestore database (`ai-studio-capitalcomrenkoa-51c13232-27aa-45fd-b7c0-88b3ace1042e`).
  - `vaultStore.ts` fails closed with `CANDIDATE_ISOLATION_VIOLATION_PRODUCTION_SECRET` if `TERMINAL_ENCRYPTION_KEY`, `TERMINAL_ENCRYPTION_KEY_FILE`, or a non-candidate Secret Manager secret is mounted.
  - `vaultStore.ts` rejects `acquireOrRenewWorkerLease` and `claimExecutionIntent` with `CANDIDATE_VERIFICATION_MODE_ISOLATED`.
  - `server.ts` blocks all mutating `capitalFetch` requests (`POST`/`PUT`/`DELETE`) and mutating `/api/admin/recovery/*` endpoints.
- **Pinned Secret Versions:** Never use `/versions/latest` or `:latest`. Always pin integer secret versions (`TERMINAL_ENCRYPTION_KEY:1`, `OPERATOR_RECOVERY_SECRET:1`).
- **Immutable Image Digest:** Always deploy by immutable `sha256` image digest (`@sha256:...`), never mutable tags.

---

## 2. Controlled Production Firestore Bootstrap & Deployment Sequence

### Step 1: Provision `OPERATOR_RECOVERY_SECRET` in Secret Manager (Operator Action)
If `OPERATOR_RECOVERY_SECRET` does not yet exist in project `youtra-multi-portfolio-bot`:
```bash
gcloud secrets create OPERATOR_RECOVERY_SECRET \
  --project=youtra-multi-portfolio-bot \
  --replication-policy="automatic"

# Bind a high-entropy secret (>= 32 chars) from operator workstation stdin:
openssl rand -hex 32 | tr -d '\n' | gcloud secrets versions add OPERATOR_RECOVERY_SECRET \
  --project=youtra-multi-portfolio-bot \
  --data-file=-

gcloud secrets add-iam-policy-binding OPERATOR_RECOVERY_SECRET \
  --project=youtra-multi-portfolio-bot \
  --member="serviceAccount:youtra-bot-runtime@youtra-multi-portfolio-bot.iam.gserviceaccount.com" \
  --role="roles/secretmanager.secretAccessor"
```

---

### Step 2: Build Container Image & Record Immutable Digest
```bash
gcloud builds submit \
  --project=youtra-multi-portfolio-bot \
  --tag europe-west3-docker.pkg.dev/youtra-multi-portfolio-bot/youtra-repo/youtra-bot:build-$(date +%Y%m%d-%H%M%S)
```

**Verification after Step 2:**
```bash
IMAGE_DIGEST=$(gcloud artifacts docker images describe \
  europe-west3-docker.pkg.dev/youtra-multi-portfolio-bot/youtra-repo/youtra-bot:latest \
  --project=youtra-multi-portfolio-bot \
  --format='value(image_summary.digest)')
echo "Pinned Image Digest: ${IMAGE_DIGEST}"
# Must output sha256:<64-hex-chars>
```

---

### Step 3: Execute Create-Only Production Firestore Bootstrap (First-Time Initialization Only)
Before promoting a new revision on an unbootstrapped database where `terminal_trading_state/primary`, `terminal_system_control/deployment_authority`, and `terminal_system_control/safety_state` do not yet exist:

**Cross-System Consistency Boundary:** Firestore and Capital.com are **not** atomically reconciled across systems. A single Firestore transaction cannot span Capital.com's external broker ledger; therefore, `--confirm-reconciled` boolean declarations are **rejected** by the bootstrap script (`ABORT_MISSING_RECONCILIATION_EVIDENCE`). Instead, bootstrap requires a fresh (`<= 5 minutes` old), mutually consistent, zero-uncertainty **Structured Pre-Bootstrap Reconciliation Evidence Package** (`--reconciliation-evidence-file <path>`) covering all five domains:

1. **Capital.com LIVE Open Positions (`/api/v1/positions`):** Fresh timestamp (`<= 5m`), `httpStatus == 200`, matching LIVE `accountId`, `unreconciledCount == 0`, and zero `UNKNOWN`, `AUTO`, or `blocksAutonomousBootstrap: true` open positions.
2. **Capital.com LIVE Working Orders & Partial Fills (`/api/v1/workingorders`):** Fresh timestamp (`<= 5m`), `httpStatus == 200`, matching LIVE `accountId`, `partialFillsReviewed == true`, `unresolvedPartialFillsCount == 0`, all `partialFillRecords` broker-confirmed and quantity-consistent, and zero `UNKNOWN`, `AUTO`, or blocking working orders.
3. **Broker Confirmations & Activity History (`/api/v1/confirms` & `/api/v1/history/activity`):** Fresh snapshot and window covering up to `now` (`<= 5m`), `ambiguousOrUnmatchedEventsCount == 0`, and `missingConfirmationsCount == 0`.
4. **All Unresolved Firestore Execution Intents (`terminal_execution_intents`):** Fresh query explicitly covering all five unresolved statuses (`SUBMISSION_IN_PROGRESS`, `UNKNOWN_RECONCILIATION_REQUIRED`, `NO_EVIDENCE_OF_EXECUTION`, `MANUAL_REVIEW_REQUIRED`, `BLOCKED_OPERATOR_REVIEW`) against the exact target database ID, reporting `unresolvedIntentIds: []` (also re-verified live inside `db.runTransaction`).
5. **Worker Lease, Fencing History & In-Flight Transmissions (`terminal_worker_lease/trading_engine_leader`):** Fresh check confirming `leaseStatus` is `'NONE' | 'released' | 'expired'` (never `'active'`), `inFlightMutatingRequestsCount == 0`, `unreconciledActiveTransmissionsCount == 0`, and `highestObservedFencingToken < --fencing-epoch` (also cross-checked against live Firestore lease inside `db.runTransaction`).

Additionally, `atomicCrossSystemClaim` must explicitly be `false`, `capitalEnvironment` must be `'LIVE'`, `collectedByOperatorId` must match `--operator`, and `uncertaintyFlags` must be `[]`. Any missing, stale, future-dated, inconsistent, or uncertain evidence aborts with zero Firestore writes.

2. Determine the explicit `FENCING_EPOCH` (integer strictly greater than any historical `fencingToken` and `highestObservedFencingToken`, e.g. `100`).
3. Run the atomic create-only bootstrap script:
```bash
npx tsx scripts/bootstrap_production_firestore.ts \
  --confirm-production-bootstrap \
  --revision "${EXPECTED_PROD_REV}" \
  --image-digest "${IMAGE_DIGEST}" \
  --operator "Sanjay Jaiswal (Live)" \
  --fencing-epoch 100 \
  --reconciliation-evidence-file "/secure-tmp/pre_bootstrap_evidence.json"
```
- Creates `terminal_trading_state/primary`, `terminal_system_control/deployment_authority` (`authorityState: "PAUSED"`), `terminal_system_control/safety_state` (`emergencyStop: true`, `globalPaused: true`), and `terminal_operator_audit_logs/audit-bootstrap-<ts>` in one atomic transaction.
- Aborts with zero writes if any target document already exists, or if any reconciliation evidence domain is absent, stale, inconsistent, or uncertain.

---

### Step 4: Drain Existing Authority & Perform Deterministic 6-Point Handover Verification
Before switching traffic to a new revision when an existing revision is running, transition `terminal_system_control/deployment_authority` to `DRAINING`:
1. **Lease Release or Independent Expiry Verified:** Confirm `terminal_worker_lease/trading_engine_leader.status == "released"` or `expiresAtMs < current_epoch_ms`.
2. **Zero In-Flight Mutating Requests:** Confirm `terminal_worker_lease/trading_engine_leader.inFlightMutatingRequests == 0`.
3. **Zero Unresolved Execution Intents:** Confirm zero documents in `terminal_execution_intents` have status in `SUBMISSION_IN_PROGRESS`, `UNKNOWN_RECONCILIATION_REQUIRED`, `NO_EVIDENCE_OF_EXECUTION`, `MANUAL_REVIEW_REQUIRED`, or `BLOCKED_OPERATOR_REVIEW`.
4. **Capital.com Positions & Working Orders Reconciled:** Verify live `/positions` and `/workingorders` match persisted state.
5. **Old Revision Blocked by Final Execution Fence:** Confirm `deployment_authority.authorityState != "ACTIVE"`.
6. **New Revision Leadership Gate Enforced:** `vaultStore.ts:acquireOrRenewWorkerLease` enforces `inFlightMutatingRequests == 0` and zero unresolved intents.

---

### Step 5: Deploy Production Revision on `youtra-multi-portfolio-bot` (`europe-west3`) with Worker Disabled (`ENABLE_TRADING_WORKER=false`)
Deploy the verified image digest to `youtra-multi-portfolio-bot` in `europe-west3` using `youtra-bot-runtime@youtra-multi-portfolio-bot.iam.gserviceaccount.com`, pinned secrets (`TERMINAL_ENCRYPTION_KEY:1` and `OPERATOR_RECOVERY_SECRET:1`), `--no-traffic`, and `ENABLE_TRADING_WORKER=false`:

```bash
PROD_SUFFIX="rev-$(date +%Y%m%d-%H%M)"
EXPECTED_PROD_REV="youtra-multi-portfolio-bot-${PROD_SUFFIX}"

gcloud run deploy youtra-multi-portfolio-bot \
  --project=youtra-multi-portfolio-bot \
  --region=europe-west3 \
  --image="europe-west3-docker.pkg.dev/youtra-multi-portfolio-bot/youtra-repo/youtra-bot@${IMAGE_DIGEST}" \
  --service-account="youtra-bot-runtime@youtra-multi-portfolio-bot.iam.gserviceaccount.com" \
  --revision-suffix="${PROD_SUFFIX}" \
  --no-traffic \
  --no-cpu-throttling \
  --min-instances=1 \
  --max-instances=1 \
  --set-env-vars="NODE_ENV=production,CANDIDATE_VERIFICATION_MODE=false,ENABLE_TRADING_WORKER=false,SECRET_MANAGER_SECRET_NAME=projects/294365060456/secrets/TERMINAL_ENCRYPTION_KEY/versions/1" \
  --set-secrets="TERMINAL_ENCRYPTION_KEY=TERMINAL_ENCRYPTION_KEY:1,OPERATOR_RECOVERY_SECRET=OPERATOR_RECOVERY_SECRET:1"
```

**Verification after Step 5:**
```bash
gcloud run revisions describe "${EXPECTED_PROD_REV}" \
  --project=youtra-multi-portfolio-bot \
  --region=europe-west3 \
  --format="yaml(spec.serviceAccountName,spec.containers[0].image,spec.containers[0].env,status.conditions)"
# Confirm:
# 1. serviceAccountName == youtra-bot-runtime@youtra-multi-portfolio-bot.iam.gserviceaccount.com
# 2. image digest == ${IMAGE_DIGEST}
# 3. ENABLE_TRADING_WORKER == "false"
# 4. TERMINAL_ENCRYPTION_KEY:1 and OPERATOR_RECOVERY_SECRET:1 are mounted
```

---

### Step 6: Migrate HTTP Traffic to the Verified Revision (Remaining in Safe MANUAL / Paused State)
```bash
gcloud run services update-traffic youtra-multi-portfolio-bot \
  --project=youtra-multi-portfolio-bot \
  --region=europe-west3 \
  --to-revisions="${EXPECTED_PROD_REV}=100"
```

---

## 3. Emergency Rollback Procedure

Because Cloud Run revisions are immutable, rolling back **never** edits environment variables on an existing revision. Instead:

1. **Block New Dispatches Immediately:**
   Set `terminal_system_control/deployment_authority.authorityState = "PAUSED"` and `terminal_system_control/safety_state` (`emergencyStop = true`, `globalPaused = true`).
2. **Execute Deterministic 6-Point Handover Verification:**
   Verify in Firestore and `/api/bot/status`:
   - `terminal_worker_lease/trading_engine_leader.status == "released"` (or `expiresAtMs < now`)
   - `terminal_worker_lease/trading_engine_leader.inFlightMutatingRequests == 0`
   - Zero unresolved intents in `terminal_execution_intents`.
3. **Shift HTTP Traffic Back to Previous Known-Good Revision (`PREV_PROD_REV`, e.g. `youtra-multi-portfolio-bot-00001-lf8`):**
   ```bash
   gcloud run services update-traffic youtra-multi-portfolio-bot \
     --project=youtra-multi-portfolio-bot \
     --region=europe-west3 \
     --to-revisions="${PREV_PROD_REV}=100"
   ```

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
2. `OPERATOR_RECOVERY_SECRET` (>= 32 chars, mounted from Secret Manager `OPERATOR_RECOVERY_SECRET:1`) matched timing-safely via the `X-Operator-Recovery-Secret` header (`503` fail-closed if unconfigured; `403` if mismatched).
3. Same-origin / allowlisted `Origin` validation on mutating requests (and mandatory allowlisted `Origin`/`Referer` whenever authenticated via session cookie).
4. Fail-closed pre-execution operator audit logging to `terminal_operator_audit_logs` before mutating recovery actions execute.

#### Step 0: Inspect Recovery & Lease Status
`GET /api/admin/recovery/status`
- Returns `workerLease`, `unresolvedIntents`, `recentIntents`, `operatorAuditLogs`, `deploymentAuthority`, and `durableStateHydration`.

#### Step 1: Detect Orphaned Lease & Trigger Automated Broker Reconciliation
`POST /api/admin/recovery/detect-orphans` (invokes `detectAndReconcileOrphanedInFlightLease()`):
- Identifies every `ActiveTransmissionRecord` on the expired lease where `inFlightMutatingRequests > 0` or `status != "RECONCILED"` / `!operatorCleared`.
- Transitions each orphaned transmission to `ORPHANED_RECONCILIATION_REQUIRED` and sets `crashRecoveryStatus = "ORPHANED_RECONCILIATION_REQUIRED"` on `terminal_worker_lease/trading_engine_leader`.
- Transitions each associated `ExecutionIntentRecord` to `UNKNOWN_RECONCILIATION_REQUIRED` (`orphanedTransmission = true`).
- Executes `reconcileIntentByDiff()` against Capital.com (`GET /positions`, `GET /workingorders`, `GET /confirms/{dealReference}`, `GET /history/activity`).

#### Step 2: Inspect Reconciliation & Position Disappearance Outcome
Check the resulting `ExecutionIntentRecord` status in `terminal_execution_intents/{intentId}` and active wave states in `terminal_trading_state/primary`:
- **`CONFIRMED`**: The intent had a recorded `brokerDealReference` that resolved via `/confirms/{dealReference}` to a single matching order.
- **`NO_EVIDENCE_OF_EXECUTION`**: Capital.com was reachable and returned zero matching positions or working orders after the pre-dispatch snapshot. **Operator confirmation is still required** before resolving the intent or resetting the wave.
- **`MANUAL_REVIEW_REQUIRED`**: Multiple candidates existed, parameters diverged, or a leg disappeared without corroborated broker confirmation.

#### Step 3: Explicitly Resolve Every Unresolved Execution Intent (Idempotent)
For each intent in `UNKNOWN_RECONCILIATION_REQUIRED`, `NO_EVIDENCE_OF_EXECUTION`, or `MANUAL_REVIEW_REQUIRED`, call:
`POST /api/admin/recovery/intents/:intentId/resolve`
Body:
```json
{
  "operatorId": "Sanjay Jaiswal (Live)",
  "resolution": "CONFIRMED | REJECTED",
  "brokerDealId": "required when resolution == CONFIRMED for LIMIT/MARKET intents",
  "notes": "Verified against Capital.com web terminal and /history/activity"
}
```

#### Step 4: Complete Orphaned Lease Recovery (Idempotent)
Only after **all** orphaned transmissions have been reconciled (`status == "RECONCILED"`) and **zero** unresolved execution intents remain in `terminal_execution_intents`, call:
`POST /api/admin/recovery/lease/complete`
Body:
```json
{
  "operatorId": "Sanjay Jaiswal (Live)",
  "resolutionNotes": "All orphaned transmissions reconciled and intents resolved"
}
```
