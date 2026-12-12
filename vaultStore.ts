import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { initializeApp, getApps, cert, applicationDefault, App as FirebaseAdminApp } from 'firebase-admin/app';
import { getFirestore, Firestore } from 'firebase-admin/firestore';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface StoredEncryptedBrokerCreds {
  iv: string;
  tag: string;
  ciphertext: string;
  keyVersion: string;
}

export interface TerminalVaultData {
  passcodeSalt?: string;
  passcodeHash?: string;
  brokerCreds?: StoredEncryptedBrokerCreds | null;
  preferredAccountId?: string;
  lastSuccessfulBrokerConnectionAt?: string | null;
  setupCompletedAt?: string | null;
  renkoCheckpoints?: Record<string, any>;
  updatedAt?: string;
  updatedByRevision?: string;
}

export interface AuthSessionRecord {
  sessionId: string;
  tokenHash: string;
  deviceId: string;
  platform: string;
  role?: 'operator' | 'terminal_user';
  permissions?: string[];
  createdAtMs: number;
  expiresAtMs: number;
  lastSeenAtMs: number;
  revokedAtMs?: number;
  status: 'active' | 'revoked' | 'expired';
}

export interface AuthAttemptRecord {
  count: number;
  windowStartMs: number;
  lockedUntilMs: number;
  updatedAtMs: number;
}

export interface ActiveTransmissionRecord {
  transmissionId: string;
  intentId: string;
  epic: string;
  method: string;
  endpoint: string;
  workerId: string;
  fencingToken: number;
  revision: string;
  startedAtMs: number;
  status: 'IN_FLIGHT' | 'ORPHANED_RECONCILIATION_REQUIRED' | 'RECONCILED';
  orphanedAtMs?: number;
  reconciledAtMs?: number;
  reconciliationOutcome?: 'CONFIRMED' | 'NO_EVIDENCE_OF_EXECUTION' | 'MANUAL_REVIEW_REQUIRED';
  operatorCleared?: boolean;
}

export interface WorkerLeaseTelemetryUpdateResult {
  ok: boolean;
  persistedInFlightCount: number;
  fencingToken: number;
  workerId: string;
  reason?: string;
}

export interface WorkerLeaseRecord {
  workerId: string;
  fencingToken: number;
  leaseDurationMs: number;
  acquiredAtMs: number;
  renewedAtMs: number;
  expiresAtMs: number;
  releasedAtMs?: number;
  status: 'active' | 'released' | 'expired';
  revision: string;
  hostname: string;
  lastHeartbeatAt: string;
  inFlightMutatingRequests?: number;
  activeTransmissions?: ActiveTransmissionRecord[];
  crashRecoveryStatus?: 'NONE' | 'ORPHANED_IN_FLIGHT_DETECTED' | 'AWAITING_OPERATOR_CLEARANCE' | 'RECOVERED';
  lastTelemetryDecrementError?: string | null;
  lastDeniedRevision?: string;
  lastDeniedReason?: string;
  lastDeniedAtMs?: number;
}

export interface WorkerLeaseAcquisitionResult {
  acquired: boolean;
  isLeader: boolean;
  workerId: string;
  fencingToken: number;
  expiresAtMs: number;
  currentLeader?: string;
  timeRemainingMs?: number;
  reason?: string;
}

export interface WorkerLeaseVerificationResult {
  valid: boolean;
  currentToken: number;
  currentLeader: string;
  expiresAtMs: number;
  reason?: string;
}

export interface BrokerOrderSnapshotItem {
  dealId: string;
  epic: string;
  direction: 'BUY' | 'SELL';
  size: number;
  level?: number;
  stopLevel?: number | null;
  profitLevel?: number | null;
  orderType?: string;
  createdDateUTC?: string;
  kind: 'POSITION' | 'WORKING_ORDER';
}

export interface EpicOrdersSnapshot {
  capturedAtMs: number;
  epic: string;
  items: BrokerOrderSnapshotItem[];
}

export type ExecutionIntentStatus =
  | 'INTENDED'
  | 'SUBMISSION_IN_PROGRESS'
  | 'CONFIRMED'
  | 'REJECTED'
  | 'UNKNOWN_RECONCILIATION_REQUIRED'
  | 'BLOCKED_OPERATOR_REVIEW'
  | 'NO_EVIDENCE_OF_EXECUTION'
  | 'MANUAL_REVIEW_REQUIRED';

export const UNRESOLVED_INTENT_STATUSES: ReadonlyArray<ExecutionIntentStatus> = [
  'SUBMISSION_IN_PROGRESS',
  'UNKNOWN_RECONCILIATION_REQUIRED',
  'NO_EVIDENCE_OF_EXECUTION',
  'MANUAL_REVIEW_REQUIRED',
  'BLOCKED_OPERATOR_REVIEW',
];

export type IntendedOrderType =
  | 'LIMIT'
  | 'MARKET'
  | 'CLOSE'
  | 'CANCEL'
  | 'STOP_MODIFY'
  | 'TP_MODIFY'
  | 'STOP_TP_MODIFY';

export interface ExecutionIntentRecord {
  intentId: string;
  epic: string;
  waveId: string;
  leg: 'LEG1' | 'LEG2' | 'MANUAL';
  direction: 'BUY' | 'SELL';
  intendedPrice: number;
  intendedSize: number;
  intendedStopLevel?: number | null;
  intendedProfitLevel?: number | null;
  intendedOrderType?: IntendedOrderType;
  status: ExecutionIntentStatus;
  fencingToken: number;
  workerId: string;
  revision: string;
  attemptCount: number;
  brokerDealId?: string | null;
  brokerDealReference?: string | null;
  preDispatchSnapshot?: EpicOrdersSnapshot | null;
  activeTransmissionId?: string | null;
  transmissionAttemptStartedAtMs?: number | null;
  orphanedTransmission?: boolean;
  ambiguousCandidateEvidence?: BrokerOrderSnapshotItem[] | null;
  reconciliationStatus?: 'CONFIRMED' | 'NO_EVIDENCE_OF_EXECUTION' | 'MANUAL_REVIEW_REQUIRED' | null;
  reconciliationNotes?: string | null;
  signalKey?: string | null;
  frozenBrickSize?: number | null;
  reversalExitPrice?: number | null;
  leg1TargetTp?: number | null;
  leg2TargetTp?: number | null;
  leg2MidpointPrice?: number | null;
  plannedRiskUsd?: number | null;
  leg1PlannedQty?: number | null;
  leg2PlannedQty?: number | null;
  useStTrailingSl?: boolean | null;
  leg1StopLoss?: number | null;
  leg2StopLoss?: number | null;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ClaimExecutionIntentParams {
  intentId: string;
  epic: string;
  waveId: string;
  leg: 'LEG1' | 'LEG2' | 'MANUAL';
  direction: 'BUY' | 'SELL';
  intendedPrice: number;
  intendedSize: number;
  intendedStopLevel?: number | null;
  intendedProfitLevel?: number | null;
  intendedOrderType?: IntendedOrderType;
  signalKey?: string | null;
  frozenBrickSize?: number | null;
  reversalExitPrice?: number | null;
  leg1TargetTp?: number | null;
  leg2TargetTp?: number | null;
  leg2MidpointPrice?: number | null;
  plannedRiskUsd?: number | null;
  leg1PlannedQty?: number | null;
  leg2PlannedQty?: number | null;
  useStTrailingSl?: boolean | null;
  leg1StopLoss?: number | null;
  leg2StopLoss?: number | null;
  fencingToken: number;
  workerId: string;
  revision: string;
}

export interface DurableAutoDealEntry {
  origin: 'AUTO' | 'MANUAL';
  leg: 'LEG1' | 'LEG2';
  waveId: string | null;
  createdAt: string;
  intentId?: string | null;
}

export interface DurableIntentLinkRecord {
  intentId: string;
  epic: string;
  waveId: string;
  leg: 'LEG1' | 'LEG2' | 'MANUAL';
  orderType: IntendedOrderType;
  status: ExecutionIntentStatus;
  brokerDealId?: string | null;
  brokerDealReference?: string | null;
  updatedAtMs: number;
}

export interface CustomInstrumentMetadata {
  epic: string;
  brokerEpic: string;
  ownerBroker?: 'CAPITAL_COM' | 'EXNESS' | 'DHAN';
  name: string;
  shortTag: string;
  category: 'Commodities' | 'Indices' | 'Crypto' | 'Forex' | 'Shares' | 'Other';
  tick: number;
  minDealSize: number;
  dealSizeIncrement: number;
  maxDealSize: number;
  unitDescription: string;
  addedAt: string;
  addedBy?: string;
  dhanSecurityId?: string;
  dhanExchangeSegment?: string;
  dhanInstrumentType?: string;
}

export interface DurableTradingStateRecord {
  version: number;
  waveStates: Record<string, any>;
  manualWaveStates?: Record<string, any>;
  autoDealRegistry: Record<string, DurableAutoDealEntry>;
  manualStrategyDealRegistry?: Record<string, DurableAutoDealEntry>;
  consumedSignalKeys: Record<string, string>;
  firstCrossoverWaitSignalKey: Record<string, string>;
  completedWaveDir: Record<string, 'BUY' | 'SELL' | null>;
  completedWaveIds?: Record<string, number>;
  symbolConfigs?: Record<string, any>;
  customInstruments?: Record<string, CustomInstrumentMetadata>;
  maxMarginAllocationUsd?: number;
  riskPercent?: number;
  modeVersions: Record<string, number>;
  intentLinks?: Record<string, DurableIntentLinkRecord>;
  reconciliationMetadata?: {
    lastReconciledAt: string | null;
    workerId: string;
    fencingToken: number;
    source: 'WORKER' | 'OPERATOR_RECOVERY';
  };
  workerId: string;
  fencingToken: number;
  revision: string;
  updatedAtMs: number;
  updatedAt: string;
}

export interface OperatorAuditLogRecord {
  auditId: string;
  endpoint: string;
  action: string;
  operatorId: string;
  sessionId?: string | null;
  outcome: 'AUTHORIZED' | 'EXECUTED' | 'IDEMPOTENT_REPLAY' | 'DENIED_UNAUTHORIZED' | 'DENIED_VALIDATION' | 'FAILED';
  reason?: string | null;
  details?: Record<string, any> | null;
  timestampMs: number;
  timestampIso: string;
}

export interface ClaimExecutionIntentResult {
  claimed: boolean;
  intent: ExecutionIntentRecord;
  reason?: string;
  existingStatus?: ExecutionIntentStatus;
}

export interface EncryptionKeyStatus {
  available: boolean;
  source: 'secret_manager_env' | 'secret_manager_file' | 'secret_manager_api' | 'missing';
  reason: string | null;
  keyVersion: string;
  keyFormat: 'hex_256bit' | 'base64_256bit' | 'utf8_sha256_256bit' | 'none';
}

export interface CloudRuntimeIdentity {
  isCloudRun: boolean;
  cloudRunProjectId: string | null;
  cloudRunProjectNumber: string | null;
  runtimeServiceAccount: string | null;
  serviceName: string | null;
  revision: string | null;
}

export interface FirestoreHealthStatus {
  available: boolean;
  projectId: string | null;
  databaseId: string | null;
  credentialMode: 'service_account_json' | 'application_default_iam' | 'unconfigured';
  errorCode: string | null;
  errorMessage: string | null;
  checkedAt: string;
}

export type DeploymentAuthorityState = 'ACTIVE' | 'BLOCKED_OPERATOR_REVIEW' | 'DRAINING' | 'INACTIVE' | 'PAUSED';

export interface DeploymentAuthorityRecord {
  authorizedProductionRevision: string;
  authorityState: DeploymentAuthorityState;
  activeFencingEpoch: number;
  updatedAtMs: number;
  reason?: string;
  notes?: string;
}

export interface SafetyControlStateRecord {
  emergencyStop: boolean;
  globalPaused: boolean;
  updatedAtMs: number;
  updatedAt: string;
  updatedByOperatorId?: string | null;
  updatedBySessionId?: string | null;
  reason?: string | null;
}

export interface BackingStoreAdapter {
  kind: 'firestore' | 'injected_test_store';
  getHealth(): Promise<FirestoreHealthStatus>;
  getVaultDoc(): Promise<{ ok: true; exists: boolean; data: TerminalVaultData } | { ok: false; errorCode: string; message: string }>;
  mergeVaultDoc(patch: Partial<TerminalVaultData>): Promise<void>;
  getSessionDoc(tokenHash: string): Promise<AuthSessionRecord | null>;
  setSessionDoc(tokenHash: string, record: AuthSessionRecord): Promise<void>;
  updateSessionDoc(tokenHash: string, patch: Partial<AuthSessionRecord>): Promise<void>;
  listActiveSessionDocs(nowMs: number): Promise<AuthSessionRecord[]>;
  getAttemptDoc(clientIpHash: string): Promise<AuthAttemptRecord | null>;
  setAttemptDoc(clientIpHash: string, record: AuthAttemptRecord): Promise<void>;
  deleteAttemptDoc(clientIpHash: string): Promise<void>;
  getDeploymentAuthority(): Promise<DeploymentAuthorityRecord | null>;
  setDeploymentAuthority(doc: DeploymentAuthorityRecord | null): Promise<void>;
  getWorkerLeaseRecord(): Promise<WorkerLeaseRecord | null>;
  updateWorkerLeaseTelemetry(
    workerId: string,
    patch: Partial<WorkerLeaseRecord>,
    expectedFencingToken?: number
  ): Promise<WorkerLeaseTelemetryUpdateResult>;
  acquireOrRenewWorkerLease(
    workerId: string,
    leaseDurationMs: number,
    revision: string,
    hostname: string,
    nowMs: number,
    inFlightMutatingRequests?: number
  ): Promise<WorkerLeaseAcquisitionResult>;
  releaseWorkerLease(workerId: string, nowMs: number): Promise<boolean>;
  verifyWorkerLease(
    workerId: string,
    expectedFencingToken: number,
    nowMs: number
  ): Promise<WorkerLeaseVerificationResult>;
  getExecutionIntent(intentId: string): Promise<ExecutionIntentRecord | null>;
  listUnresolvedExecutionIntents(): Promise<ExecutionIntentRecord[]>;
  listRecentExecutionIntents(limit?: number): Promise<ExecutionIntentRecord[]>;
  saveExecutionIntent(intent: ExecutionIntentRecord): Promise<void>;
  claimExecutionIntent(params: ClaimExecutionIntentParams, nowMs: number): Promise<ClaimExecutionIntentResult>;
  updateExecutionIntentStatus(
    intentId: string,
    status: ExecutionIntentStatus,
    metadata?: Partial<ExecutionIntentRecord>
  ): Promise<void>;
  getDurableTradingState(): Promise<
    { ok: true; exists: boolean; data: DurableTradingStateRecord | null } | { ok: false; errorCode: string; message: string }
  >;
  saveDurableTradingState(
    state: DurableTradingStateRecord,
    options?: {
      fencingToken?: number;
      workerId?: string;
      allowOperatorRecoveryWithoutLease?: boolean;
    }
  ): Promise<{ ok: true; record: DurableTradingStateRecord } | { ok: false; reason: string }>;
  patchOperatorSymbolConfigs(params: {
    symbolConfigs: Record<string, any>;
    modeVersions?: Record<string, number>;
  }): Promise<{ ok: true } | { ok: false; reason: string }>;
  appendOperatorAuditLog(entry: OperatorAuditLogRecord): Promise<void>;
  getOperatorAuditLogById(auditId: string): Promise<OperatorAuditLogRecord | null>;
  listOperatorAuditLogs(limit?: number): Promise<OperatorAuditLogRecord[]>;
  listAllOperatorAuditLogs(): Promise<OperatorAuditLogRecord[]>;
  getSafetyControlState(): Promise<
    { ok: true; exists: boolean; data: SafetyControlStateRecord | null } | { ok: false; errorCode: string; message: string }
  >;
  saveSafetyControlState(
    state: SafetyControlStateRecord
  ): Promise<{ ok: true; record: SafetyControlStateRecord } | { ok: false; reason: string }>;
  resolveExecutionIntentTransactionally(params: {
    intentId: string;
    resolution: 'CONFIRMED' | 'REJECTED';
    brokerDealId?: string | null;
    operatorId: string;
    notes: string;
    nowMs: number;
  }): Promise<{
    ok: boolean;
    statusCode: number;
    idempotentReplay?: boolean;
    reason?: string;
    intent?: ExecutionIntentRecord | null;
  }>;
  completeOrphanedLeaseRecoveryTransactionally(params: {
    operatorId: string;
    resolutionNotes: string;
    nowMs: number;
  }): Promise<{
    ok: boolean;
    statusCode: number;
    idempotentReplay?: boolean;
    reason?: string;
    leaseRecord?: WorkerLeaseRecord | null;
  }>;
}

const VAULT_COLLECTION = 'terminal_vault';
const VAULT_DOC_ID = 'primary';
const SESSIONS_COLLECTION = 'terminal_sessions';
const ATTEMPTS_COLLECTION = 'terminal_auth_attempts';
const LEASE_COLLECTION = 'terminal_worker_lease';
const LEASE_DOC_ID = 'trading_engine_leader';
const INTENTS_COLLECTION = 'terminal_execution_intents';
const SYSTEM_CONTROL_COLLECTION = 'terminal_system_control';
const DEPLOYMENT_AUTHORITY_DOC_ID = 'deployment_authority';
const TRADING_STATE_COLLECTION = 'terminal_trading_state';
const TRADING_STATE_DOC_ID = 'primary';
const OPERATOR_AUDIT_COLLECTION = 'terminal_operator_audit_logs';
export const PRODUCTION_FIRESTORE_DB_ID = 'ai-studio-capitalcomrenkoa-51c13232-27aa-45fd-b7c0-88b3ace1042e';

export function isCandidateVerificationMode(): boolean {
  return process.env.CANDIDATE_VERIFICATION_MODE === 'true';
}

function loadFirebaseAppletConfig(): { projectId: string; firestoreDatabaseId: string } | null {
  try {
    const cfgPath = path.join(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(cfgPath)) return null;
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
    if (raw?.projectId && raw?.firestoreDatabaseId) {
      return {
        projectId: String(raw.projectId),
        firestoreDatabaseId: String(raw.firestoreDatabaseId),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function parseServiceAccountFromEnv(): { obj: Record<string, any> } | null {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;
  try {
    const decoded = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    const obj = JSON.parse(decoded);
    if (obj && obj.project_id && obj.private_key && obj.client_email) {
      return { obj };
    }
  } catch {
    // Invalid JSON ignored safely
  }
  return null;
}

function classifyFirestoreError(err: any): { code: string; message: string } {
  const rawMsg = String(err?.message || err?.details || err || 'Firestore unavailable');
  const codeNum = err?.code;
  if (codeNum === 7 || /PERMISSION_DENIED|Missing or insufficient permissions/i.test(rawMsg)) {
    return {
      code: 'PERMISSION_DENIED',
      message:
        'Cloud Run service account lacks Firestore IAM permissions (Cloud Datastore User) on the Firebase project.',
    };
  }
  if (codeNum === 16 || /UNAUTHENTICATED|Could not load the default credentials/i.test(rawMsg)) {
    return {
      code: 'UNAUTHENTICATED',
      message: 'Server IAM credentials for Firestore are missing or unauthenticated.',
    };
  }
  if (codeNum === 5 || /NOT_FOUND/i.test(rawMsg)) {
    return {
      code: 'DATABASE_NOT_FOUND',
      message: 'Configured Firestore database was not found.',
    };
  }
  if (codeNum === 8 || /RESOURCE_EXHAUSTED|Quota exceeded/i.test(rawMsg)) {
    return {
      code: 'QUOTA_EXCEEDED',
      message: 'Firestore daily usage quota exceeded.',
    };
  }
  return {
    code: 'FIRESTORE_UNAVAILABLE',
    message: 'Unable to reach persistent Firestore storage right now.',
  };
}

export class RealFirestoreAdapter implements BackingStoreAdapter {
  public readonly kind = 'firestore' as const;
  private db: Firestore | null = null;
  private projectId: string | null = null;
  private databaseId: string | null = null;
  private credentialMode: FirestoreHealthStatus['credentialMode'] = 'unconfigured';
  private initError: { code: string; message: string } | null = null;

  constructor(injectedDbForTest?: Firestore) {
    if (injectedDbForTest) {
      this.db = injectedDbForTest;
      this.projectId = 'test-project';
      this.databaseId = process.env.CANDIDATE_FIRESTORE_DATABASE_ID || 'test-firestore-db';
      this.credentialMode = 'application_default_iam';
      return;
    }
    this.init();
  }

  private init(): void {
    const cfg = loadFirebaseAppletConfig();
    if (!cfg) {
      this.initError = {
        code: 'FIREBASE_CONFIG_MISSING',
        message: 'firebase-applet-config.json is missing or invalid.',
      };
      return;
    }

    const effectiveDbId = (process.env.CANDIDATE_FIRESTORE_DATABASE_ID || cfg.firestoreDatabaseId).trim();
    this.projectId = cfg.projectId;
    this.databaseId = effectiveDbId;

    // Candidate Isolation Guard: Candidate verification mode must NEVER access production Firestore database
    if (process.env.CANDIDATE_VERIFICATION_MODE === 'true' && effectiveDbId === PRODUCTION_FIRESTORE_DB_ID) {
      this.initError = {
        code: 'CANDIDATE_MODE_PRODUCTION_FIRESTORE_BLOCKED',
        message: `Candidate verification mode is forbidden from connecting to production Firestore database (${PRODUCTION_FIRESTORE_DB_ID}).`,
      };
      this.db = null;
      return;
    }

    try {
      let app: FirebaseAdminApp;
      const appName = `vault_${cfg.projectId}_${effectiveDbId}`;
      const existing = getApps().find(a => a.name === appName);
      if (existing) {
        app = existing;
      } else {
        const sa = parseServiceAccountFromEnv();
        if (sa) {
          this.credentialMode = 'service_account_json';
          app = initializeApp(
            {
              credential: cert(sa.obj as any),
              projectId: cfg.projectId,
            },
            appName
          );
        } else {
          this.credentialMode = 'application_default_iam';
          app = initializeApp(
            {
              credential: applicationDefault(),
              projectId: cfg.projectId,
            },
            appName
          );
        }
      }
      if (this.credentialMode === 'unconfigured') {
        this.credentialMode = parseServiceAccountFromEnv() ? 'service_account_json' : 'application_default_iam';
      }
      this.db = getFirestore(app, effectiveDbId);
      try {
        this.db.settings({ ignoreUndefinedProperties: true });
      } catch {
        // Ignore if settings already frozen on this Firestore instance
      }
    } catch (err: any) {
      this.initError = classifyFirestoreError(err);
      this.db = null;
    }
  }

  private requireDb(): Firestore {
    if (process.env.CANDIDATE_VERIFICATION_MODE === 'true' && this.databaseId === PRODUCTION_FIRESTORE_DB_ID) {
      const err: any = new Error(
        `CANDIDATE_MODE_PRODUCTION_FIRESTORE_BLOCKED: Refusing access to production Firestore (${PRODUCTION_FIRESTORE_DB_ID}) in candidate mode.`
      );
      err.code = 'CANDIDATE_MODE_PRODUCTION_FIRESTORE_BLOCKED';
      throw err;
    }
    if (!this.db) {
      const err: any = new Error(this.initError?.message || 'Firestore unavailable');
      err.code = this.initError?.code || 'FIRESTORE_UNAVAILABLE';
      throw err;
    }
    return this.db;
  }

  public getRawFirestoreDb(): Firestore | null {
    if (process.env.CANDIDATE_VERIFICATION_MODE === 'true' && this.databaseId === PRODUCTION_FIRESTORE_DB_ID) {
      return null;
    }
    return this.db;
  }

  async getHealth(): Promise<FirestoreHealthStatus> {
    const checkedAt = new Date().toISOString();
    if (process.env.CANDIDATE_VERIFICATION_MODE === 'true' && this.databaseId === PRODUCTION_FIRESTORE_DB_ID) {
      return {
        available: false,
        projectId: this.projectId,
        databaseId: this.databaseId,
        credentialMode: this.credentialMode,
        errorCode: 'CANDIDATE_MODE_PRODUCTION_FIRESTORE_BLOCKED',
        errorMessage: `Candidate verification mode is forbidden from accessing production Firestore (${PRODUCTION_FIRESTORE_DB_ID}).`,
        checkedAt,
      };
    }
    if (!this.db) {
      return {
        available: false,
        projectId: this.projectId,
        databaseId: this.databaseId,
        credentialMode: this.credentialMode,
        errorCode: this.initError?.code || 'FIRESTORE_UNAVAILABLE',
        errorMessage: this.initError?.message || 'Firestore could not be initialized.',
        checkedAt,
      };
    }
    try {
      await Promise.race([
        this.db.collection(VAULT_COLLECTION).doc(VAULT_DOC_ID).get(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Firestore probe timeout')), 8000)),
      ]);
      return {
        available: true,
        projectId: this.projectId,
        databaseId: this.databaseId,
        credentialMode: this.credentialMode,
        errorCode: null,
        errorMessage: null,
        checkedAt,
      };
    } catch (err: any) {
      const classified = classifyFirestoreError(err);
      return {
        available: false,
        projectId: this.projectId,
        databaseId: this.databaseId,
        credentialMode: this.credentialMode,
        errorCode: classified.code,
        errorMessage: classified.message,
        checkedAt,
      };
    }
  }

  async getVaultDoc(): Promise<
    { ok: true; exists: boolean; data: TerminalVaultData } | { ok: false; errorCode: string; message: string }
  > {
    if (process.env.CANDIDATE_VERIFICATION_MODE === 'true' && this.databaseId === PRODUCTION_FIRESTORE_DB_ID) {
      return {
        ok: false,
        errorCode: 'CANDIDATE_MODE_PRODUCTION_FIRESTORE_BLOCKED',
        message: 'Candidate verification mode is forbidden from reading production Firestore vault.',
      };
    }
    try {
      const db = this.requireDb();
      const snap = await db.collection(VAULT_COLLECTION).doc(VAULT_DOC_ID).get();
      if (!snap.exists) {
        return { ok: true, exists: false, data: {} };
      }
      const data = (snap.data() || {}) as TerminalVaultData;
      return { ok: true, exists: true, data };
    } catch (err: any) {
      const classified = classifyFirestoreError(err);
      return { ok: false, errorCode: classified.code, message: classified.message };
    }
  }

  async mergeVaultDoc(patch: Partial<TerminalVaultData>): Promise<void> {
    const db = this.requireDb();
    await db
      .collection(VAULT_COLLECTION)
      .doc(VAULT_DOC_ID)
      .set(
        {
          ...patch,
          updatedAt: new Date().toISOString(),
          updatedByRevision: process.env.K_REVISION || 'node-server',
        },
        { merge: true }
      );
  }

  async getSessionDoc(tokenHash: string): Promise<AuthSessionRecord | null> {
    const db = this.requireDb();
    const snap = await db.collection(SESSIONS_COLLECTION).doc(tokenHash).get();
    if (!snap.exists) return null;
    return snap.data() as AuthSessionRecord;
  }

  async setSessionDoc(tokenHash: string, record: AuthSessionRecord): Promise<void> {
    const db = this.requireDb();
    await db.collection(SESSIONS_COLLECTION).doc(tokenHash).set(record);
  }

  async updateSessionDoc(tokenHash: string, patch: Partial<AuthSessionRecord>): Promise<void> {
    const db = this.requireDb();
    await db.collection(SESSIONS_COLLECTION).doc(tokenHash).set(patch, { merge: true });
  }

  async listActiveSessionDocs(nowMs: number): Promise<AuthSessionRecord[]> {
    const db = this.requireDb();
    const snap = await db.collection(SESSIONS_COLLECTION).where('status', '==', 'active').get();
    const out: AuthSessionRecord[] = [];
    for (const d of snap.docs) {
      const rec = d.data() as AuthSessionRecord;
      if (rec.expiresAtMs > nowMs && !rec.revokedAtMs) {
        out.push(rec);
      }
    }
    return out;
  }

  async getAttemptDoc(clientIpHash: string): Promise<AuthAttemptRecord | null> {
    const db = this.requireDb();
    const snap = await db.collection(ATTEMPTS_COLLECTION).doc(clientIpHash).get();
    if (!snap.exists) return null;
    return snap.data() as AuthAttemptRecord;
  }

  async setAttemptDoc(clientIpHash: string, record: AuthAttemptRecord): Promise<void> {
    const db = this.requireDb();
    await db.collection(ATTEMPTS_COLLECTION).doc(clientIpHash).set(record);
  }

  async deleteAttemptDoc(clientIpHash: string): Promise<void> {
    const db = this.requireDb();
    await db.collection(ATTEMPTS_COLLECTION).doc(clientIpHash).delete();
  }

  async getDeploymentAuthority(): Promise<DeploymentAuthorityRecord | null> {
    if (!this.db) return null;
    try {
      const snap = await this.db.collection(SYSTEM_CONTROL_COLLECTION).doc(DEPLOYMENT_AUTHORITY_DOC_ID).get();
      if (!snap.exists) return null;
      return snap.data() as DeploymentAuthorityRecord;
    } catch {
      return null;
    }
  }

  async setDeploymentAuthority(doc: DeploymentAuthorityRecord | null): Promise<void> {
    const db = this.requireDb();
    if (!doc) {
      await db.collection(SYSTEM_CONTROL_COLLECTION).doc(DEPLOYMENT_AUTHORITY_DOC_ID).delete();
    } else {
      await db.collection(SYSTEM_CONTROL_COLLECTION).doc(DEPLOYMENT_AUTHORITY_DOC_ID).set(doc, { merge: true });
    }
  }

  async getWorkerLeaseRecord(): Promise<WorkerLeaseRecord | null> {
    if (!this.db) {
      throw new Error('WORKER_LEASE_READ_FAILED_CLOSED: Firestore is not configured.');
    }
    try {
      const snap = await this.db.collection(LEASE_COLLECTION).doc(LEASE_DOC_ID).get();
      if (!snap.exists) return null;
      return snap.data() as WorkerLeaseRecord;
    } catch (err) {
      console.error('[WorkerLease] Firestore read failed; refusing to assume no lease.', err);
      throw new Error('WORKER_LEASE_READ_FAILED_CLOSED: Lease state is unavailable.');
    }
  }

  async updateWorkerLeaseTelemetry(
    workerId: string,
    patch: Partial<WorkerLeaseRecord>,
    expectedFencingToken?: number
  ): Promise<WorkerLeaseTelemetryUpdateResult> {
    if (!this.db) {
      return {
        ok: false,
        persistedInFlightCount: -1,
        fencingToken: 0,
        workerId,
        reason: `FIRESTORE_UNCONFIGURED_FAIL_CLOSED (${this.initError?.message || 'Database unavailable'})`,
      };
    }
    try {
      const leaseRef = this.db.collection(LEASE_COLLECTION).doc(LEASE_DOC_ID);
      const txRes = await this.db.runTransaction(async transaction => {
        const snap = await transaction.get(leaseRef);
        if (!snap.exists) {
          return {
            ok: false,
            persistedInFlightCount: -1,
            fencingToken: 0,
            workerId,
            reason: 'LEASE_DOC_MISSING',
          };
        }
        const data = snap.data() as WorkerLeaseRecord;
        if (data.workerId !== workerId) {
          return {
            ok: false,
            persistedInFlightCount: data.inFlightMutatingRequests ?? 0,
            fencingToken: data.fencingToken ?? 0,
            workerId: data.workerId,
            reason: `LEASE_OWNER_MISMATCH (Active: ${data.workerId}, Caller: ${workerId})`,
          };
        }
        if (expectedFencingToken !== undefined && data.fencingToken !== expectedFencingToken) {
          return {
            ok: false,
            persistedInFlightCount: data.inFlightMutatingRequests ?? 0,
            fencingToken: data.fencingToken ?? 0,
            workerId: data.workerId,
            reason: `LEASE_FENCING_TOKEN_MISMATCH (Expected: #${expectedFencingToken}, Actual: #${data.fencingToken})`,
          };
        }
        const isExplicitRecoveryOrRelease =
          patch.status === 'released' ||
          patch.status === 'expired' ||
          patch.crashRecoveryStatus === 'ORPHANED_IN_FLIGHT_DETECTED' ||
          patch.crashRecoveryStatus === 'AWAITING_OPERATOR_CLEARANCE' ||
          patch.crashRecoveryStatus === 'RECOVERED';
        if (data.status !== 'active' && !isExplicitRecoveryOrRelease) {
          return {
            ok: false,
            persistedInFlightCount: data.inFlightMutatingRequests ?? 0,
            fencingToken: data.fencingToken ?? 0,
            workerId: data.workerId,
            reason: `LEASE_NOT_ACTIVE (Status: ${data.status})`,
          };
        }
        transaction.update(leaseRef, { ...patch });
        return {
          ok: true,
          persistedInFlightCount: patch.inFlightMutatingRequests ?? data.inFlightMutatingRequests ?? 0,
          fencingToken: data.fencingToken ?? 0,
          workerId: data.workerId,
        };
      });

      if (!txRes.ok) {
        return txRes;
      }

      // Read-back confirmation to ensure telemetry update persisted accurately
      const verifySnap = await leaseRef.get();
      if (!verifySnap.exists) {
        return {
          ok: false,
          persistedInFlightCount: -1,
          fencingToken: 0,
          workerId,
          reason: 'TELEMETRY_VERIFICATION_FAILED_DOC_MISSING',
        };
      }
      const verifiedData = verifySnap.data() as WorkerLeaseRecord;
      if (verifiedData.workerId !== workerId) {
        return {
          ok: false,
          persistedInFlightCount: verifiedData.inFlightMutatingRequests ?? -1,
          fencingToken: verifiedData.fencingToken ?? 0,
          workerId: verifiedData.workerId,
          reason: `TELEMETRY_VERIFICATION_OWNER_CHANGED (Expected: ${workerId}, Actual: ${verifiedData.workerId})`,
        };
      }
      if (expectedFencingToken !== undefined && verifiedData.fencingToken !== expectedFencingToken) {
        return {
          ok: false,
          persistedInFlightCount: verifiedData.inFlightMutatingRequests ?? -1,
          fencingToken: verifiedData.fencingToken ?? 0,
          workerId: verifiedData.workerId,
          reason: `TELEMETRY_VERIFICATION_TOKEN_CHANGED (Expected: #${expectedFencingToken}, Actual: #${verifiedData.fencingToken})`,
        };
      }
      if (
        patch.inFlightMutatingRequests !== undefined &&
        verifiedData.inFlightMutatingRequests !== patch.inFlightMutatingRequests
      ) {
        return {
          ok: false,
          persistedInFlightCount: verifiedData.inFlightMutatingRequests ?? -1,
          fencingToken: verifiedData.fencingToken ?? 0,
          workerId: verifiedData.workerId,
          reason: `TELEMETRY_VERIFICATION_COUNT_MISMATCH (Expected: ${patch.inFlightMutatingRequests}, Actual: ${verifiedData.inFlightMutatingRequests})`,
        };
      }

      return {
        ok: true,
        persistedInFlightCount: verifiedData.inFlightMutatingRequests ?? 0,
        fencingToken: verifiedData.fencingToken ?? 0,
        workerId: verifiedData.workerId,
      };
    } catch (err: any) {
      const classified = classifyFirestoreError(err);
      return {
        ok: false,
        persistedInFlightCount: -1,
        fencingToken: 0,
        workerId,
        reason: `TELEMETRY_PERSISTENCE_FAILED (${classified.code}: ${classified.message})`,
      };
    }
  }

  async acquireOrRenewWorkerLease(
    workerId: string,
    leaseDurationMs: number,
    revision: string,
    hostname: string,
    nowMs: number,
    inFlightMutatingRequests: number = 0
  ): Promise<WorkerLeaseAcquisitionResult> {
    if (process.env.CANDIDATE_VERIFICATION_MODE === 'true') {
      return {
        acquired: false,
        isLeader: false,
        workerId,
        fencingToken: 0,
        expiresAtMs: 0,
        reason: 'CANDIDATE_VERIFICATION_MODE_LOCKED (Candidate revisions are permanently barred from acquiring production leases)',
      };
    }
    if (!this.db) {
      return {
        acquired: false,
        isLeader: false,
        workerId,
        fencingToken: 0,
        expiresAtMs: 0,
        reason: `FIRESTORE_UNCONFIGURED_FAIL_CLOSED (${this.initError?.message || 'Database unavailable'})`,
      };
    }
    // Fail-closed requirement 1: Opt-in trading engine check
    if (process.env.ENABLE_TRADING_WORKER !== 'true') {
      return {
        acquired: false,
        isLeader: false,
        workerId,
        fencingToken: 0,
        expiresAtMs: 0,
        reason: 'TRADING_WORKER_DISABLED (ENABLE_TRADING_WORKER is not "true")',
      };
    }
    try {
      const leaseRef = this.db.collection(LEASE_COLLECTION).doc(LEASE_DOC_ID);
      const authRef = this.db.collection(SYSTEM_CONTROL_COLLECTION).doc(DEPLOYMENT_AUTHORITY_DOC_ID);

      const res = await this.db.runTransaction(async transaction => {
        // Enforce deployment authority document check inside transaction
        const authSnap = await transaction.get(authRef);
        if (!authSnap.exists) {
          return {
            acquired: false,
            isLeader: false,
            workerId,
            fencingToken: 0,
            expiresAtMs: 0,
            reason: 'DEPLOYMENT_AUTHORITY_MISSING_FAIL_CLOSED (terminal_system_control/deployment_authority missing)',
          };
        }
        const authData = authSnap.data() as DeploymentAuthorityRecord;
        const currentKRevision = revision || process.env.K_REVISION || 'local';
        const snap = await transaction.get(leaseRef);

        if (authData.authorityState !== 'ACTIVE') {
          const denyReason = `DEPLOYMENT_AUTHORITY_NOT_ACTIVE (${authData.authorityState})`;
          if (snap.exists) {
            const existingLease = snap.data() as WorkerLeaseRecord;
            const persistedInFlight = existingLease.inFlightMutatingRequests || 0;
            const existingHasUnrecovered =
              Array.isArray(existingLease.activeTransmissions) &&
              existingLease.activeTransmissions.some(t => t.status !== 'RECONCILED' || !t.operatorCleared);
            const releasePatch: Record<string, any> = {
              lastDeniedRevision: currentKRevision,
              lastDeniedReason: denyReason,
              lastDeniedAtMs: nowMs,
            };
            if (
              existingLease.workerId === workerId &&
              existingLease.status === 'active' &&
              inFlightMutatingRequests === 0 &&
              persistedInFlight === 0 &&
              !existingHasUnrecovered
            ) {
              releasePatch.status = 'released';
              releasePatch.expiresAtMs = nowMs;
              releasePatch.releasedAtMs = nowMs;
              releasePatch.inFlightMutatingRequests = 0;
            }
            transaction.update(leaseRef, releasePatch);
          }
          return {
            acquired: false,
            isLeader: false,
            workerId,
            fencingToken: 0,
            expiresAtMs: 0,
            reason: denyReason,
          };
        }

        if (currentKRevision !== authData.authorizedProductionRevision) {
          const denyReason = `REVISION_NOT_AUTHORIZED (Current: ${currentKRevision}, Authorized: ${authData.authorizedProductionRevision})`;
          if (snap.exists) {
            const existingForDeny = snap.data() as WorkerLeaseRecord;
            if (
              existingForDeny.lastDeniedRevision !== currentKRevision ||
              existingForDeny.lastDeniedReason !== denyReason
            ) {
              transaction.update(leaseRef, {
                lastDeniedRevision: currentKRevision,
                lastDeniedReason: denyReason,
                lastDeniedAtMs: nowMs,
              });
            }
          }
          return {
            acquired: false,
            isLeader: false,
            workerId,
            fencingToken: 0,
            expiresAtMs: 0,
            reason: denyReason,
          };
        }

        const minEpochToken = authData.activeFencingEpoch || 0;

        const existingLeaseData = snap.exists ? (snap.data() as WorkerLeaseRecord) : null;
        const hasUnrecoveredTransmissions = Boolean(
          existingLeaseData &&
            Array.isArray(existingLeaseData.activeTransmissions) &&
            existingLeaseData.activeTransmissions.some(t => t.status !== 'RECONCILED' || !t.operatorCleared)
        );

        // Check if this is an unexpired heartbeat renewal by the same active leader
        const isRenewalBySameWorker = Boolean(
          existingLeaseData &&
            existingLeaseData.workerId === workerId &&
            existingLeaseData.status === 'active' &&
            nowMs < existingLeaseData.expiresAtMs &&
            !hasUnrecoveredTransmissions
        );

        if (!isRenewalBySameWorker) {
          // If another active worker on the SAME authorized revision still holds an unexpired lease, report ACTIVE_LEADER_EXISTS.
          // If the existing lease belongs to a superseded old revision (no longer authorizedProductionRevision),
          // allow immediate handover below once Handover Gate 1 (zero in-flight) and Gate 2 (zero unresolved intents) pass.
          const isSupersededRevisionLease = Boolean(
            existingLeaseData &&
              existingLeaseData.revision &&
              currentKRevision &&
              existingLeaseData.revision !== currentKRevision &&
              currentKRevision === authData.authorizedProductionRevision
          );
          if (
            existingLeaseData &&
            existingLeaseData.status === 'active' &&
            nowMs < existingLeaseData.expiresAtMs &&
            !isSupersededRevisionLease
          ) {
            const currentToken = typeof existingLeaseData.fencingToken === 'number' ? existingLeaseData.fencingToken : 0;
            return {
              acquired: false,
              isLeader: false,
              workerId,
              fencingToken: currentToken,
              expiresAtMs: existingLeaseData.expiresAtMs,
              currentLeader: existingLeaseData.workerId,
              timeRemainingMs: Math.max(0, existingLeaseData.expiresAtMs - nowMs),
              reason: `ACTIVE_LEADER_EXISTS (${existingLeaseData.workerId})`,
            };
          }

          // Handover Gate 1: Predecessor must have zero in-flight mutating requests and zero unrecovered orphaned transmissions.
          // NEVER reset inFlightMutatingRequests merely because the lease expired!
          if (existingLeaseData && ((existingLeaseData.inFlightMutatingRequests || 0) > 0 || hasUnrecoveredTransmissions)) {
            const currentToken = typeof existingLeaseData.fencingToken === 'number' ? existingLeaseData.fencingToken : 0;
            return {
              acquired: false,
              isLeader: false,
              workerId,
              fencingToken: currentToken,
              expiresAtMs: existingLeaseData.expiresAtMs,
              currentLeader: existingLeaseData.workerId,
              reason: `HANDOVER_BLOCKED_IN_FLIGHT_REQUESTS: Predecessor ${existingLeaseData.workerId} still reports ${existingLeaseData.inFlightMutatingRequests || 0} in-flight mutating requests (activeTransmissions=${(existingLeaseData.activeTransmissions || []).length})`,
            };
          }

          // Handover Gate 2: Verify zero unresolved execution intents before allowing new leader election
          const intentsQuery = this.db!.collection(INTENTS_COLLECTION).where('status', 'in', [...UNRESOLVED_INTENT_STATUSES]);
          const unresolvedSnap = await transaction.get(intentsQuery);
          if (!unresolvedSnap.empty) {
            const ids = unresolvedSnap.docs.map(d => `${d.id}(${(d.data() as ExecutionIntentRecord).status})`).join(', ');
            return {
              acquired: false,
              isLeader: false,
              workerId,
              fencingToken: 0,
              expiresAtMs: 0,
              reason: `HANDOVER_BLOCKED_UNRESOLVED_INTENTS: Cannot transfer leadership while unresolved intents exist: ${ids}`,
            };
          }
        }

        if (!snap.exists) {
          const initialToken = Math.max(1, minEpochToken + 1);
          const newRecord: WorkerLeaseRecord = {
            workerId,
            fencingToken: initialToken,
            leaseDurationMs,
            acquiredAtMs: nowMs,
            renewedAtMs: nowMs,
            expiresAtMs: nowMs + leaseDurationMs,
            status: 'active',
            revision,
            hostname,
            lastHeartbeatAt: new Date(nowMs).toISOString(),
            inFlightMutatingRequests,
          };
          transaction.set(leaseRef, newRecord);
          return {
            acquired: true,
            isLeader: true,
            workerId,
            fencingToken: initialToken,
            expiresAtMs: newRecord.expiresAtMs,
            reason: 'INITIAL_ELECTION',
          };
        }

        const data = existingLeaseData!;
        const currentToken = typeof data.fencingToken === 'number' ? data.fencingToken : 0;

        // Case 1: Already the active, unexpired leader -> renew
        if (isRenewalBySameWorker) {
          const newExpiresAtMs = nowMs + leaseDurationMs;
          transaction.update(leaseRef, {
            renewedAtMs: nowMs,
            expiresAtMs: newExpiresAtMs,
            lastHeartbeatAt: new Date(nowMs).toISOString(),
            hostname,
            revision,
            inFlightMutatingRequests,
          });
          return {
            acquired: true,
            isLeader: true,
            workerId,
            fencingToken: currentToken,
            expiresAtMs: newExpiresAtMs,
            reason: 'HEARTBEAT_RENEWED',
          };
        }

        // Case 3: Other worker's lease expired or was explicitly released -> Take over with incremented token
        const nextToken = Math.max(currentToken, minEpochToken) + 1;
        const takenRecord: WorkerLeaseRecord = {
          workerId,
          fencingToken: nextToken,
          leaseDurationMs,
          acquiredAtMs: nowMs,
          renewedAtMs: nowMs,
          expiresAtMs: nowMs + leaseDurationMs,
          status: 'active',
          revision,
          hostname,
          lastHeartbeatAt: new Date(nowMs).toISOString(),
          inFlightMutatingRequests,
          lastDeniedRevision: data.lastDeniedRevision,
          lastDeniedReason: data.lastDeniedReason,
          lastDeniedAtMs: data.lastDeniedAtMs,
        };
        transaction.set(leaseRef, takenRecord);
        return {
          acquired: true,
          isLeader: true,
          workerId,
          fencingToken: nextToken,
          expiresAtMs: takenRecord.expiresAtMs,
          reason: data.status === 'released' ? 'PREDECESSOR_RELEASED' : 'PREDECESSOR_EXPIRED',
        };
      });
      return res;
    } catch (err: any) {
      const classified = classifyFirestoreError(err);
      return {
        acquired: false,
        isLeader: false,
        workerId,
        fencingToken: 0,
        expiresAtMs: 0,
        reason: `FIRESTORE_LEASE_ERROR_FAIL_CLOSED (${classified.code}: ${classified.message})`,
      };
    }
  }

  async releaseWorkerLease(workerId: string, nowMs: number): Promise<boolean> {
    if (!this.db) return false;
    try {
      const leaseRef = this.db.collection(LEASE_COLLECTION).doc(LEASE_DOC_ID);
      const released = await this.db.runTransaction(async transaction => {
        const snap = await transaction.get(leaseRef);
        if (!snap.exists) return true;
        const data = snap.data() as WorkerLeaseRecord;
        if (data.workerId !== workerId || data.status !== 'active') {
          return false;
        }
        const inFlight = data.inFlightMutatingRequests || 0;
        const hasUnrecovered =
          Array.isArray(data.activeTransmissions) &&
          data.activeTransmissions.some(t => !t.operatorCleared && t.status !== 'RECONCILED');
        if (inFlight > 0 || hasUnrecovered) {
          // YTA-04: NEVER zero inFlightMutatingRequests or mark lease 'released' while mutating transmissions remain!
          transaction.update(leaseRef, {
            crashRecoveryStatus: 'ORPHANED_IN_FLIGHT_DETECTED',
            lastHeartbeatAt: new Date(nowMs).toISOString(),
          });
          return false;
        }
        transaction.update(leaseRef, {
          status: 'released',
          expiresAtMs: nowMs,
          releasedAtMs: nowMs,
          inFlightMutatingRequests: 0,
          lastHeartbeatAt: new Date(nowMs).toISOString(),
        });
        return true;
      });
      return released;
    } catch {
      return false;
    }
  }

  async verifyWorkerLease(
    workerId: string,
    expectedFencingToken: number,
    nowMs: number
  ): Promise<WorkerLeaseVerificationResult> {
    if (process.env.CANDIDATE_VERIFICATION_MODE === 'true') {
      return {
        valid: false,
        currentToken: 0,
        currentLeader: 'none',
        expiresAtMs: 0,
        reason: 'CANDIDATE_VERIFICATION_MODE_LOCKED',
      };
    }
    if (!this.db) {
      return {
        valid: false,
        currentToken: 0,
        currentLeader: 'none',
        expiresAtMs: 0,
        reason: `FIRESTORE_UNCONFIGURED_FAIL_CLOSED (${this.initError?.message || 'Database unavailable'})`,
      };
    }
    if (process.env.ENABLE_TRADING_WORKER !== 'true') {
      return {
        valid: false,
        currentToken: 0,
        currentLeader: 'none',
        expiresAtMs: 0,
        reason: 'TRADING_WORKER_DISABLED (ENABLE_TRADING_WORKER is not "true")',
      };
    }
    try {
      const [authSnap, leaseSnap] = await Promise.all([
        this.db.collection(SYSTEM_CONTROL_COLLECTION).doc(DEPLOYMENT_AUTHORITY_DOC_ID).get(),
        this.db.collection(LEASE_COLLECTION).doc(LEASE_DOC_ID).get(),
      ]);

      if (!authSnap.exists) {
        return { valid: false, currentToken: 0, currentLeader: 'none', expiresAtMs: 0, reason: 'DEPLOYMENT_AUTHORITY_MISSING_FAIL_CLOSED' };
      }
      const authData = authSnap.data() as DeploymentAuthorityRecord;
      if (authData.authorityState !== 'ACTIVE') {
        return { valid: false, currentToken: 0, currentLeader: 'none', expiresAtMs: 0, reason: `DEPLOYMENT_AUTHORITY_NOT_ACTIVE (${authData.authorityState})` };
      }

      if (!leaseSnap.exists) {
        return { valid: false, currentToken: 0, currentLeader: 'none', expiresAtMs: 0, reason: 'LEASE_DOC_MISSING' };
      }
      const data = leaseSnap.data() as WorkerLeaseRecord;
      const currentKRevision = process.env.K_REVISION || 'local';
      if (authData.authorizedProductionRevision && currentKRevision !== authData.authorizedProductionRevision) {
        return { valid: false, currentToken: data.fencingToken || 0, currentLeader: data.workerId, expiresAtMs: data.expiresAtMs, reason: `REVISION_NOT_AUTHORIZED (Current: ${currentKRevision}, Authorized: ${authData.authorizedProductionRevision})` };
      }

      const valid =
        data.workerId === workerId &&
        data.status === 'active' &&
        data.fencingToken === expectedFencingToken &&
        nowMs < data.expiresAtMs;
      return {
        valid,
        currentToken: data.fencingToken || 0,
        currentLeader: data.workerId,
        expiresAtMs: data.expiresAtMs,
        reason: valid
          ? undefined
          : `FENCING_MISMATCH (Expected: ${workerId}#${expectedFencingToken}, Active: ${data.workerId}#${data.fencingToken}, Status: ${data.status}, Expired: ${nowMs >= data.expiresAtMs})`,
      };
    } catch (err: any) {
      const classified = classifyFirestoreError(err);
      return {
        valid: false,
        currentToken: 0,
        currentLeader: 'unknown',
        expiresAtMs: 0,
        reason: `FIRESTORE_VERIFY_ERROR_FAIL_CLOSED (${classified.code}: ${classified.message})`,
      };
    }
  }

  async getExecutionIntent(intentId: string): Promise<ExecutionIntentRecord | null> {
    if (!this.db) return null;
    try {
      const snap = await this.db.collection(INTENTS_COLLECTION).doc(intentId).get();
      if (!snap.exists) return null;
      return snap.data() as ExecutionIntentRecord;
    } catch {
      return null;
    }
  }

  async listUnresolvedExecutionIntents(): Promise<ExecutionIntentRecord[]> {
    if (!this.db) {
      throw new Error('EXECUTION_INTENTS_READ_FAILED_CLOSED: Firestore is not configured.');
    }
    try {
      const snap = await this.db.collection(INTENTS_COLLECTION).where('status', 'in', [...UNRESOLVED_INTENT_STATUSES]).get();
      return snap.docs.map(d => d.data() as ExecutionIntentRecord);
    } catch (err) {
      console.error('[ExecutionIntents] Unresolved-intent read failed.', err);
      throw new Error('EXECUTION_INTENTS_READ_FAILED_CLOSED: Unresolved intents are unavailable.');
    }
  }

  async listRecentExecutionIntents(limit: number = 200): Promise<ExecutionIntentRecord[]> {
    if (!this.db) {
      throw new Error('RECENT_INTENTS_READ_FAILED_CLOSED: Firestore is not configured.');
    }
    try {
      const snap = await this.db
        .collection(INTENTS_COLLECTION)
        .orderBy('updatedAtMs', 'desc')
        .limit(limit)
        .get();
      return snap.docs.map(d => d.data() as ExecutionIntentRecord);
    } catch (err) {
      console.error('[ExecutionIntents] Recent-intent read failed.', err);
      throw new Error('RECENT_INTENTS_READ_FAILED_CLOSED: Historical intents are unavailable.');
    }
  }

  async saveExecutionIntent(intent: ExecutionIntentRecord): Promise<void> {
    if (!this.db) {
      throw new Error('FIRESTORE_UNCONFIGURED_FAIL_CLOSED: Cannot save intent without persistent storage.');
    }
    await this.db.collection(INTENTS_COLLECTION).doc(intent.intentId).set(intent, { merge: true });
  }

  async claimExecutionIntent(
    params: ClaimExecutionIntentParams,
    nowMs: number
  ): Promise<ClaimExecutionIntentResult> {
    if (process.env.CANDIDATE_VERIFICATION_MODE === 'true') {
      return {
        claimed: false,
        intent: null as any,
        reason: 'CANDIDATE_VERIFICATION_MODE_LOCKED: Candidate revisions cannot claim or mutate execution intents.',
      };
    }
    if (!this.db) {
      return {
        claimed: false,
        intent: null as any,
        reason: 'FIRESTORE_UNCONFIGURED_FAIL_CLOSED: Persistent Firestore storage unavailable.',
      };
    }
    try {
      const authRef = this.db.collection(SYSTEM_CONTROL_COLLECTION).doc(DEPLOYMENT_AUTHORITY_DOC_ID);
      const intentRef = this.db.collection(INTENTS_COLLECTION).doc(params.intentId);
      const res = await this.db.runTransaction(async transaction => {
        // Intent claims require the same active deployment authority as worker leases.
        // Validate authority inside the transaction before reading or mutating an intent.
        const isManualOperatorIntent = params.workerId === 'manual-execution-service';
        const authSnap = await transaction.get(authRef);
        if (!authSnap.exists) {
          if (!isManualOperatorIntent) {
            return {
              claimed: false,
              intent: null as any,
              reason: 'DEPLOYMENT_AUTHORITY_MISSING_FAIL_CLOSED (terminal_system_control/deployment_authority missing)',
            };
          }
        } else {
          const authData = authSnap.data() as DeploymentAuthorityRecord;
          const currentKRevision = params.revision || process.env.K_REVISION || 'local';

          if (authData.authorityState === 'BLOCKED_OPERATOR_REVIEW') {
            return {
              claimed: false,
              intent: null as any,
              reason: `DEPLOYMENT_AUTHORITY_NOT_ACTIVE (${authData.authorityState})`,
            };
          }

          if (!isManualOperatorIntent) {
            if (authData.authorityState !== 'ACTIVE') {
              return {
                claimed: false,
                intent: null as any,
                reason: `DEPLOYMENT_AUTHORITY_NOT_ACTIVE (${authData.authorityState})`,
              };
            }

            if (currentKRevision !== authData.authorizedProductionRevision) {
              return {
                claimed: false,
                intent: null as any,
                reason: `REVISION_NOT_AUTHORIZED (Current: ${currentKRevision}, Authorized: ${authData.authorizedProductionRevision})`,
              };
            }

            const minEpochToken = authData.activeFencingEpoch || 0;
            if (params.fencingToken < minEpochToken) {
              return {
                claimed: false,
                intent: null as any,
                reason: `FENCING_EPOCH_REJECTED (Provided: ${params.fencingToken}, Minimum: ${minEpochToken})`,
              };
            }
          }
        }

        const snap = await transaction.get(intentRef);
        if (!snap.exists) {
          const newRec: ExecutionIntentRecord = {
            intentId: params.intentId,
            epic: params.epic,
            waveId: params.waveId,
            leg: params.leg,
            direction: params.direction,
            intendedPrice: params.intendedPrice,
            intendedSize: params.intendedSize,
            intendedStopLevel: params.intendedStopLevel ?? null,
            intendedProfitLevel: params.intendedProfitLevel ?? null,
            intendedOrderType: params.intendedOrderType ?? 'LIMIT',
            signalKey: params.signalKey ?? null,
            frozenBrickSize: params.frozenBrickSize ?? null,
            reversalExitPrice: params.reversalExitPrice ?? null,
            leg1TargetTp: params.leg1TargetTp ?? null,
            leg2TargetTp: params.leg2TargetTp ?? null,
            leg2MidpointPrice: params.leg2MidpointPrice ?? null,
            plannedRiskUsd: params.plannedRiskUsd ?? null,
            leg2PlannedQty: params.leg2PlannedQty ?? null,
            status: 'SUBMISSION_IN_PROGRESS',
            fencingToken: params.fencingToken,
            workerId: params.workerId,
            revision: params.revision,
            attemptCount: 1,
            brokerDealId: null,
            reconciliationNotes: null,
            createdAtMs: nowMs,
            updatedAtMs: nowMs,
          };
          transaction.set(intentRef, newRec);
          return { claimed: true, intent: newRec };
        }

        const existing = snap.data() as ExecutionIntentRecord;

        // Hard duplicate block: Already confirmed on broker
        if (existing.status === 'CONFIRMED') {
          return {
            claimed: false,
            intent: existing,
            reason: `INTENT_ALREADY_CONFIRMED (Broker dealId: ${existing.brokerDealId || 'recorded'})`,
            existingStatus: 'CONFIRMED' as const,
          };
        }

        // Retry block: Pending broker reconciliation after timeout/crash
        if (existing.status === 'UNKNOWN_RECONCILIATION_REQUIRED') {
          return {
            claimed: false,
            intent: existing,
            reason: 'RECONCILIATION_REQUIRED_BEFORE_RETRY: Broker order status uncertain from timeout/crash. Reconcile working orders/positions first.',
            existingStatus: 'UNKNOWN_RECONCILIATION_REQUIRED' as const,
          };
        }

        if (existing.status === 'NO_EVIDENCE_OF_EXECUTION') {
          return {
            claimed: false,
            intent: existing,
            reason: 'NO_EVIDENCE_OF_EXECUTION: Prior order showed no evidence of execution on broker. Operator confirmation required before retry.',
            existingStatus: 'NO_EVIDENCE_OF_EXECUTION' as const,
          };
        }

        if (existing.status === 'MANUAL_REVIEW_REQUIRED' || existing.status === 'BLOCKED_OPERATOR_REVIEW') {
          return {
            claimed: false,
            intent: existing,
            reason: 'MANUAL_REVIEW_REQUIRED: Broker state ambiguous or review required. Operator review required before retry.',
            existingStatus: existing.status,
          };
        }

        // Hard block: Prior broker rejection for this wave leg
        if (existing.status === 'REJECTED') {
          return {
            claimed: false,
            intent: existing,
            reason: 'INTENT_PREVIOUSLY_REJECTED: Order was rejected by broker. Re-submission for the same wave leg is disallowed.',
            existingStatus: 'REJECTED' as const,
          };
        }

        // Concurrency guard: Another worker or attempt is in-flight
        if (existing.status === 'SUBMISSION_IN_PROGRESS') {
          if (existing.workerId !== params.workerId && existing.fencingToken >= params.fencingToken) {
            return {
              claimed: false,
              intent: existing,
              reason: `SUBMISSION_IN_PROGRESS_ACTIVE_PEER: Worker ${existing.workerId}#${existing.fencingToken} is currently dispatching this order.`,
              existingStatus: 'SUBMISSION_IN_PROGRESS' as const,
            };
          }
          const elapsed = nowMs - (existing.updatedAtMs || existing.createdAtMs);
          if (elapsed < 15_000) {
            return {
              claimed: false,
              intent: existing,
              reason: `SUBMISSION_IN_PROGRESS_LOCKOUT: Prior dispatch attempt is in-flight (${elapsed}ms ago). Awaiting broker outcome.`,
              existingStatus: 'SUBMISSION_IN_PROGRESS' as const,
            };
          }
          // Prior worker stalled in SUBMISSION_IN_PROGRESS. Require broker reconciliation!
          transaction.update(intentRef, {
            status: 'UNKNOWN_RECONCILIATION_REQUIRED',
            reconciliationNotes: `Prior submission by ${existing.workerId}#${existing.fencingToken} stalled for ${elapsed}ms. Reconciliation required before retry.`,
            updatedAtMs: nowMs,
          });
          const stalledRecord: ExecutionIntentRecord = {
            ...existing,
            status: 'UNKNOWN_RECONCILIATION_REQUIRED',
            reconciliationNotes: `Stalled submission (${elapsed}ms) requiring reconciliation.`,
          };
          return {
            claimed: false,
            intent: stalledRecord,
            reason: 'PREVIOUS_SUBMISSION_STALLED_RECONCILIATION_TRIGGERED',
            existingStatus: 'UNKNOWN_RECONCILIATION_REQUIRED' as const,
          };
        }

        // Status is INTENDED -> transition to SUBMISSION_IN_PROGRESS
        const updated: ExecutionIntentRecord = {
          ...existing,
          status: 'SUBMISSION_IN_PROGRESS',
          fencingToken: params.fencingToken,
          workerId: params.workerId,
          revision: params.revision,
          attemptCount: (existing.attemptCount || 0) + 1,
          updatedAtMs: nowMs,
        };
        transaction.update(intentRef, {
          status: 'SUBMISSION_IN_PROGRESS',
          fencingToken: params.fencingToken,
          workerId: params.workerId,
          revision: params.revision,
          attemptCount: updated.attemptCount,
          updatedAtMs: nowMs,
        });
        return { claimed: true, intent: updated };
      });
      return res;
    } catch (err: any) {
      const classified = classifyFirestoreError(err);
      return {
        claimed: false,
        intent: null as any,
        reason: `FIRESTORE_INTENT_ERROR_FAIL_CLOSED (${classified.code}: ${classified.message})`,
      };
    }
  }

  async updateExecutionIntentStatus(
    intentId: string,
    status: ExecutionIntentStatus,
    metadata?: Partial<ExecutionIntentRecord>
  ): Promise<void> {
    if (!this.db) {
      throw new Error('FIRESTORE_UNCONFIGURED_FAIL_CLOSED: Cannot update execution intent without Firestore.');
    }
    const updatePayload: Record<string, any> = {
      status,
      updatedAtMs: Date.now(),
      ...metadata,
    };
    await this.db.collection(INTENTS_COLLECTION).doc(intentId).set(updatePayload, { merge: true });
  }

  async getDurableTradingState(): Promise<
    { ok: true; exists: boolean; data: DurableTradingStateRecord | null } | { ok: false; errorCode: string; message: string }
  > {
    if (isCandidateVerificationMode() && this.databaseId === PRODUCTION_FIRESTORE_DB_ID) {
      return {
        ok: false,
        errorCode: 'CANDIDATE_MODE_PRODUCTION_FIRESTORE_BLOCKED',
        message: 'Candidate verification mode is forbidden from reading production durable trading state.',
      };
    }
    if (this.initError) {
      return { ok: false, errorCode: this.initError.code, message: this.initError.message };
    }
    if (!this.db) {
      return { ok: false, errorCode: 'FIRESTORE_UNAVAILABLE', message: 'Persistent Firestore storage is not initialized.' };
    }
    try {
      const snap = await this.db.collection(TRADING_STATE_COLLECTION).doc(TRADING_STATE_DOC_ID).get();
      if (!snap.exists) {
        return { ok: true, exists: false, data: null };
      }
      return { ok: true, exists: true, data: snap.data() as DurableTradingStateRecord };
    } catch (err: any) {
      const classified = classifyFirestoreError(err);
      return { ok: false, errorCode: classified.code, message: classified.message };
    }
  }

  async saveDurableTradingState(
    state: DurableTradingStateRecord,
    options: {
      fencingToken?: number;
      workerId?: string;
      allowOperatorRecoveryWithoutLease?: boolean;
    } = {}
  ): Promise<{ ok: true; record: DurableTradingStateRecord } | { ok: false; reason: string }> {
    if (isCandidateVerificationMode()) {
      return {
        ok: false,
        reason: 'CANDIDATE_VERIFICATION_MODE_LOCKED: Candidate revisions cannot mutate durable trading state.',
      };
    }
    if (!this.db) {
      return { ok: false, reason: 'FIRESTORE_UNCONFIGURED_FAIL_CLOSED: Persistent Firestore storage unavailable.' };
    }
    const nowMs = Date.now();
    const callerToken = typeof options.fencingToken === 'number' ? options.fencingToken : state.fencingToken;
    const callerWorkerId = options.workerId || state.workerId;
    try {
      const stateRef = this.db.collection(TRADING_STATE_COLLECTION).doc(TRADING_STATE_DOC_ID);
      const leaseRef = this.db.collection(LEASE_COLLECTION).doc(LEASE_DOC_ID);
      const authRef = this.db.collection(SYSTEM_CONTROL_COLLECTION).doc(DEPLOYMENT_AUTHORITY_DOC_ID);

      return await this.db.runTransaction(async transaction => {
        const [authSnap, leaseSnap, stateSnap] = await Promise.all([
          transaction.get(authRef),
          transaction.get(leaseRef),
          transaction.get(stateRef),
        ]);

        const authData = authSnap.exists ? (authSnap.data() as DeploymentAuthorityRecord) : null;
        const leaseData = leaseSnap.exists ? (leaseSnap.data() as WorkerLeaseRecord) : null;
        const existingState = stateSnap.exists ? (stateSnap.data() as DurableTradingStateRecord) : null;

        if (!options.allowOperatorRecoveryWithoutLease) {
          if (!authData) {
            return { ok: false, reason: 'DEPLOYMENT_AUTHORITY_MISSING_FAIL_CLOSED' };
          }
          if (authData.authorityState !== 'ACTIVE') {
            return { ok: false, reason: `DEPLOYMENT_AUTHORITY_NOT_ACTIVE (${authData.authorityState})` };
          }
          const currentRev = state.revision || process.env.K_REVISION || 'local';
          if (authData.authorizedProductionRevision && currentRev !== authData.authorizedProductionRevision) {
            return {
              ok: false,
              reason: `REVISION_NOT_AUTHORIZED (Current: ${currentRev}, Authorized: ${authData.authorizedProductionRevision})`,
            };
          }
          if (
            !leaseData ||
            leaseData.status !== 'active' ||
            nowMs >= leaseData.expiresAtMs ||
            leaseData.workerId !== callerWorkerId ||
            leaseData.fencingToken !== callerToken
          ) {
            return {
              ok: false,
              reason: `FENCING_MISMATCH_DURABLE_STATE (Expected: ${callerWorkerId}#${callerToken}, Active: ${leaseData?.workerId || 'none'}#${leaseData?.fencingToken || 0})`,
            };
          }
        } else if (
          leaseData &&
          leaseData.status === 'active' &&
          nowMs < leaseData.expiresAtMs &&
          leaseData.fencingToken > callerToken
        ) {
          return {
            ok: false,
            reason: `ACTIVE_HIGHER_FENCING_LEADER (${leaseData.workerId}#${leaseData.fencingToken} > #${callerToken})`,
          };
        }

        if (
          existingState &&
          typeof existingState.fencingToken === 'number' &&
          existingState.fencingToken > callerToken &&
          !options.allowOperatorRecoveryWithoutLease
        ) {
          return {
            ok: false,
            reason: `STALE_DURABLE_STATE_FENCING_TOKEN (Stored: #${existingState.fencingToken}, Caller: #${callerToken})`,
          };
        }

        const nextVersion = existingState ? (existingState.version || 0) + 1 : 1;
        const nextToken = options.allowOperatorRecoveryWithoutLease
          ? Math.max(callerToken, existingState?.fencingToken || 0)
          : callerToken;
        const savedRecord: DurableTradingStateRecord = {
          ...state,
          version: nextVersion,
          fencingToken: nextToken,
          workerId: callerWorkerId,
          updatedAtMs: nowMs,
          updatedAt: new Date(nowMs).toISOString(),
        };
        transaction.set(stateRef, savedRecord);
        return { ok: true, record: savedRecord };
      });
    } catch (err: any) {
      const classified = classifyFirestoreError(err);
      return { ok: false, reason: `FIRESTORE_TRADING_STATE_ERROR (${classified.code}: ${classified.message})` };
    }
  }

  async patchOperatorSymbolConfigs(params: {
    symbolConfigs: Record<string, any>;
    modeVersions?: Record<string, number>;
  }): Promise<{ ok: true } | { ok: false; reason: string }> {
    if (isCandidateVerificationMode()) {
      return {
        ok: false,
        reason: 'CANDIDATE_VERIFICATION_MODE_LOCKED: Candidate revisions cannot mutate durable trading state.',
      };
    }
    if (!this.db) {
      return { ok: false, reason: 'FIRESTORE_UNCONFIGURED_FAIL_CLOSED: Persistent Firestore storage unavailable.' };
    }
    const nowMs = Date.now();
    try {
      const stateRef = this.db.collection(TRADING_STATE_COLLECTION).doc(TRADING_STATE_DOC_ID);
      return await this.db.runTransaction(async transaction => {
        const snap = await transaction.get(stateRef);
        if (!snap.exists) {
          return { ok: false, reason: 'DURABLE_TRADING_STATE_DOC_MISSING' };
        }
        const existing = snap.data() as DurableTradingStateRecord;
        const mergedSymbolConfigs: Record<string, any> = {
          ...(existing.symbolConfigs && typeof existing.symbolConfigs === 'object' ? existing.symbolConfigs : {}),
        };
        for (const [ep, cfg] of Object.entries(params.symbolConfigs || {})) {
          if (cfg && typeof cfg === 'object') {
            mergedSymbolConfigs[ep] = {
              ...(mergedSymbolConfigs[ep] && typeof mergedSymbolConfigs[ep] === 'object' ? mergedSymbolConfigs[ep] : {}),
              ...cfg,
            };
          }
        }
        const mergedModeVersions: Record<string, number> = {
          ...(existing.modeVersions && typeof existing.modeVersions === 'object' ? existing.modeVersions : {}),
        };
        for (const [ep, ver] of Object.entries(params.modeVersions || {})) {
          if (typeof ver === 'number' && Number.isFinite(ver)) {
            mergedModeVersions[ep] = Math.max(Number(mergedModeVersions[ep] || 1), ver);
          }
        }
        transaction.set(
          stateRef,
          {
            symbolConfigs: mergedSymbolConfigs,
            modeVersions: mergedModeVersions,
            updatedAtMs: nowMs,
            updatedAt: new Date(nowMs).toISOString(),
          },
          { merge: true }
        );
        return { ok: true };
      });
    } catch (err: any) {
      const classified = classifyFirestoreError(err);
      return { ok: false, reason: `FIRESTORE_CONFIG_PATCH_ERROR (${classified.code}: ${classified.message})` };
    }
  }

  async appendOperatorAuditLog(entry: OperatorAuditLogRecord): Promise<void> {
    if (!this.db) {
      throw new Error('FIRESTORE_UNCONFIGURED_FAIL_CLOSED: Cannot persist operator audit log without Firestore.');
    }
    await this.db.collection(OPERATOR_AUDIT_COLLECTION).doc(entry.auditId).create(entry);
  }

  async getOperatorAuditLogById(auditId: string): Promise<OperatorAuditLogRecord | null> {
    if (!this.db) {
      throw new Error('OPERATOR_AUDIT_READ_FAILED_CLOSED: Firestore is not configured.');
    }
    try {
      const snap = await this.db.collection(OPERATOR_AUDIT_COLLECTION).doc(auditId).get();
      return snap.exists ? snap.data() as OperatorAuditLogRecord : null;
    } catch (err) {
      console.error('[OperatorAudit] Direct audit-record lookup failed closed.', err);
      throw new Error('OPERATOR_AUDIT_READ_FAILED_CLOSED: Audit record lookup is unavailable.');
    }
  }

  async listOperatorAuditLogs(limit: number = 100): Promise<OperatorAuditLogRecord[]> {
    if (!this.db) {
      throw new Error('OPERATOR_AUDIT_READ_FAILED_CLOSED: Firestore is not configured.');
    }

    try {
      const snap = await this.db
        .collection(OPERATOR_AUDIT_COLLECTION)
        .orderBy('timestampMs', 'desc')
        .limit(limit)
        .get();

      return snap.docs.map(d => d.data() as OperatorAuditLogRecord);
    } catch (err) {
      console.error(
        '[OperatorAudit] Firestore audit-log read failed; refusing to treat unavailable evidence as empty.',
        err,
      );
      throw new Error('OPERATOR_AUDIT_READ_FAILED_CLOSED: Firestore audit history is unavailable.');
    }
  }

  async listAllOperatorAuditLogs(): Promise<OperatorAuditLogRecord[]> {
    if (!this.db) {
      throw new Error('OPERATOR_AUDIT_READ_FAILED_CLOSED: Firestore is not configured.');
    }

    try {
      const records: OperatorAuditLogRecord[] = [];
      let query: any = this.db
        .collection(OPERATOR_AUDIT_COLLECTION)
        .orderBy('timestampMs', 'desc')
        .limit(500);

      while (true) {
        const snap = await query.get();
        if (!snap || !Array.isArray(snap.docs)) {
          throw new Error('Invalid Firestore audit page response.');
        }

        for (const doc of snap.docs) {
          records.push(doc.data() as OperatorAuditLogRecord);
        }

        if (snap.docs.length < 500) break;
        const lastDocument = snap.docs[snap.docs.length - 1];
        if (!lastDocument) throw new Error('Missing Firestore audit pagination cursor.');
        query = this.db
          .collection(OPERATOR_AUDIT_COLLECTION)
          .orderBy('timestampMs', 'desc')
          .startAfter(lastDocument)
          .limit(500);
      }

      return records;
    } catch (err) {
      console.error(
        '[OperatorAudit] Complete Firestore audit-history read failed; refusing partial evidence.',
        err,
      );
      throw new Error('OPERATOR_AUDIT_READ_FAILED_CLOSED: Complete Firestore audit history is unavailable.');
    }
  }

  async getSafetyControlState(): Promise<
    { ok: true; exists: boolean; data: SafetyControlStateRecord | null } | { ok: false; errorCode: string; message: string }
  > {
    if (isCandidateVerificationMode() && this.databaseId === PRODUCTION_FIRESTORE_DB_ID) {
      return {
        ok: false,
        errorCode: 'CANDIDATE_MODE_PRODUCTION_FIRESTORE_BLOCKED',
        message: 'Candidate verification mode cannot read production safety state.',
      };
    }
    if (this.initError) {
      return { ok: false, errorCode: this.initError.code, message: this.initError.message };
    }
    if (!this.db) {
      return { ok: false, errorCode: 'FIRESTORE_UNAVAILABLE', message: 'Persistent Firestore storage is not initialized.' };
    }
    try {
      const snap = await this.db.collection(SYSTEM_CONTROL_COLLECTION).doc('safety_state').get();
      if (!snap.exists) {
        return { ok: true, exists: false, data: null };
      }
      return { ok: true, exists: true, data: snap.data() as SafetyControlStateRecord };
    } catch (err: any) {
      const classified = classifyFirestoreError(err);
      return { ok: false, errorCode: classified.code, message: classified.message };
    }
  }

  async saveSafetyControlState(
    state: SafetyControlStateRecord
  ): Promise<{ ok: true; record: SafetyControlStateRecord } | { ok: false; reason: string }> {
    if (isCandidateVerificationMode()) {
      return {
        ok: false,
        reason: 'CANDIDATE_VERIFICATION_MODE_LOCKED: Candidate revisions cannot mutate durable safety state.',
      };
    }
    if (!this.db) {
      return { ok: false, reason: 'FIRESTORE_UNCONFIGURED_FAIL_CLOSED: Persistent Firestore storage unavailable.' };
    }
    try {
      const ref = this.db.collection(SYSTEM_CONTROL_COLLECTION).doc('safety_state');
      const record: SafetyControlStateRecord = {
        ...state,
        updatedAtMs: state.updatedAtMs || Date.now(),
        updatedAt: state.updatedAt || new Date().toISOString(),
      };
      await ref.set(record, { merge: false });
      return { ok: true, record };
    } catch (err: any) {
      const classified = classifyFirestoreError(err);
      return { ok: false, reason: `FIRESTORE_SAFETY_STATE_ERROR (${classified.code}: ${classified.message})` };
    }
  }

  async resolveExecutionIntentTransactionally(params: {
    intentId: string;
    resolution: 'CONFIRMED' | 'REJECTED';
    brokerDealId?: string | null;
    operatorId: string;
    notes: string;
    nowMs: number;
  }): Promise<{
    ok: boolean;
    statusCode: number;
    idempotentReplay?: boolean;
    reason?: string;
    intent?: ExecutionIntentRecord | null;
  }> {
    if (!params.operatorId || !params.operatorId.trim() || !params.notes || !params.notes.trim()) {
      return { ok: false, statusCode: 400, reason: 'OPERATOR_ID_AND_NOTES_REQUIRED' };
    }
    if (!this.db) {
      return {
        ok: false,
        statusCode: 503,
        reason: 'FIRESTORE_UNCONFIGURED_FAIL_CLOSED: Cannot resolve execution intent without Firestore.',
      };
    }
    try {
      const intentRef = this.db.collection(INTENTS_COLLECTION).doc(params.intentId);
      return await this.db.runTransaction(async transaction => {
        const snap = await transaction.get(intentRef);
        if (!snap.exists) {
          return { ok: false, statusCode: 404, reason: `INTENT_NOT_FOUND (${params.intentId})` };
        }
        const existing = snap.data() as ExecutionIntentRecord;
        const resolvedDealId = params.brokerDealId !== undefined ? params.brokerDealId : existing.brokerDealId ?? null;

        if (existing.status === params.resolution) {
          if (
            params.resolution === 'CONFIRMED' &&
            params.brokerDealId &&
            existing.brokerDealId &&
            params.brokerDealId !== existing.brokerDealId
          ) {
            return {
              ok: false,
              statusCode: 409,
              reason: `INTENT_ALREADY_RESOLVED_WITH_CONFLICTING_DEAL_ID: existing=${existing.brokerDealId}, requested=${params.brokerDealId}`,
              intent: existing,
            };
          }
          return { ok: true, statusCode: 200, idempotentReplay: true, intent: existing };
        }

        if (existing.status === 'CONFIRMED' || existing.status === 'REJECTED') {
          return {
            ok: false,
            statusCode: 409,
            reason: `INTENT_ALREADY_RESOLVED_WITH_DIFFERENT_DECISION: existing=${existing.status}, requested=${params.resolution}`,
            intent: existing,
          };
        }

        const isCreateOrderIntent =
          !existing.intendedOrderType ||
          existing.intendedOrderType === 'LIMIT' ||
          existing.intendedOrderType === 'MARKET';
        if (params.resolution === 'CONFIRMED' && isCreateOrderIntent && (!resolvedDealId || !String(resolvedDealId).trim())) {
          return {
            ok: false,
            statusCode: 400,
            reason: 'BROKER_DEAL_ID_REQUIRED_TO_CONFIRM_ORDER_INTENT',
          };
        }

        const updated: ExecutionIntentRecord = {
          ...existing,
          status: params.resolution,
          brokerDealId: resolvedDealId,
          reconciliationStatus: params.resolution === 'CONFIRMED' ? 'CONFIRMED' : existing.reconciliationStatus ?? null,
          reconciliationNotes: `[OPERATOR_RESOLVED by ${params.operatorId}] ${params.notes}`,
          updatedAtMs: params.nowMs,
        };
        transaction.set(intentRef, updated, { merge: true });
        return { ok: true, statusCode: 200, idempotentReplay: false, intent: updated };
      });
    } catch (err: any) {
      const classified = classifyFirestoreError(err);
      return {
        ok: false,
        statusCode: 503,
        reason: `FIRESTORE_RESOLVE_INTENT_ERROR (${classified.code}: ${classified.message})`,
      };
    }
  }

  async completeOrphanedLeaseRecoveryTransactionally(params: {
    operatorId: string;
    resolutionNotes: string;
    nowMs: number;
  }): Promise<{
    ok: boolean;
    statusCode: number;
    idempotentReplay?: boolean;
    reason?: string;
    leaseRecord?: WorkerLeaseRecord | null;
  }> {
    const nowMs = params.nowMs;
    if (!params.operatorId || !params.operatorId.trim() || !params.resolutionNotes || !params.resolutionNotes.trim()) {
      return {
        ok: false,
        statusCode: 400,
        reason: 'OPERATOR_RECOVERY_INVALID_PARAMS: operatorId and resolutionNotes are required.',
      };
    }
    if (!this.db) {
      return {
        ok: false,
        statusCode: 503,
        reason: 'FIRESTORE_UNCONFIGURED_FAIL_CLOSED: Cannot complete lease recovery without Firestore.',
      };
    }
    try {
      const leaseRef = this.db.collection(LEASE_COLLECTION).doc(LEASE_DOC_ID);
      const intentsQuery = this.db.collection(INTENTS_COLLECTION).where('status', 'in', [...UNRESOLVED_INTENT_STATUSES]);
      return await this.db.runTransaction(async transaction => {
        const [leaseSnap, unresolvedSnap] = await Promise.all([
          transaction.get(leaseRef),
          transaction.get(intentsQuery),
        ]);
        if (!leaseSnap.exists) {
          return { ok: false, statusCode: 404, reason: 'LEASE_DOC_MISSING' };
        }
        const leaseRecord = leaseSnap.data() as WorkerLeaseRecord;
        const remainingUnresolved = unresolvedSnap.docs.map(d => d.data() as ExecutionIntentRecord);

        if (
          leaseRecord.crashRecoveryStatus === 'RECOVERED' &&
          (leaseRecord.inFlightMutatingRequests || 0) === 0 &&
          remainingUnresolved.length === 0
        ) {
          return { ok: true, statusCode: 200, idempotentReplay: true, leaseRecord };
        }

        if (nowMs < leaseRecord.expiresAtMs && leaseRecord.status === 'active') {
          return {
            ok: false,
            statusCode: 409,
            reason: `ORPHAN_RECOVERY_BLOCKED_LEASE_NOT_EXPIRED: Lease for ${leaseRecord.workerId} is still active until ${new Date(leaseRecord.expiresAtMs).toISOString()}.`,
          };
        }

        const transmissions = Array.isArray(leaseRecord.activeTransmissions) ? leaseRecord.activeTransmissions : [];
        if (transmissions.length === 0 && (leaseRecord.inFlightMutatingRequests || 0) > 0) {
          return {
            ok: false,
            statusCode: 409,
            reason:
              'ORPHAN_RECOVERY_BLOCKED_UNRECONCILED_TRANSMISSIONS: Expired lease has nonzero inFlightMutatingRequests but detectAndReconcileOrphanedInFlightLease() has not been run.',
          };
        }

        const unreconciledTx = transmissions.filter(t => !t.reconciledAtMs || !t.reconciliationOutcome);
        if (unreconciledTx.length > 0) {
          return {
            ok: false,
            statusCode: 409,
            reason: `ORPHAN_RECOVERY_BLOCKED_UNRECONCILED_TRANSMISSIONS: ${unreconciledTx.map(t => t.transmissionId).join(', ')} have not been reconciled against Capital.com.`,
          };
        }

        if (remainingUnresolved.length > 0) {
          return {
            ok: false,
            statusCode: 409,
            reason: `ORPHAN_RECOVERY_BLOCKED_UNRESOLVED_INTENTS: Cannot recover lease while unresolved intents exist: ${remainingUnresolved.map(i => `${i.intentId}(${i.status})`).join(', ')}`,
          };
        }

        const clearedTransmissions: ActiveTransmissionRecord[] = transmissions.map(t => ({
          ...t,
          status: 'RECONCILED',
          operatorCleared: true,
        }));

        const updatedLease: WorkerLeaseRecord = {
          ...leaseRecord,
          status: 'released',
          inFlightMutatingRequests: 0,
          activeTransmissions: clearedTransmissions,
          crashRecoveryStatus: 'RECOVERED',
          releasedAtMs: nowMs,
          lastTelemetryDecrementError: null,
        };
        transaction.update(leaseRef, {
          status: 'released',
          inFlightMutatingRequests: 0,
          activeTransmissions: clearedTransmissions,
          crashRecoveryStatus: 'RECOVERED',
          releasedAtMs: nowMs,
          lastTelemetryDecrementError: null,
        });
        return { ok: true, statusCode: 200, idempotentReplay: false, leaseRecord: updatedLease };
      });
    } catch (err: any) {
      const classified = classifyFirestoreError(err);
      return {
        ok: false,
        statusCode: 503,
        reason: `FIRESTORE_LEASE_RECOVERY_ERROR (${classified.code}: ${classified.message})`,
      };
    }
  }
}

/**
 * High-fidelity in-memory BackingStoreAdapter strictly for unit tests & adversarial simulation.
 * Never used in production.
 */
export class InProcessTestStoreAdapter implements BackingStoreAdapter {
  public readonly kind = 'injected_test_store' as const;
  private vaultData: TerminalVaultData = {};
  private sessions: Map<string, AuthSessionRecord> = new Map();
  private attempts: Map<string, AuthAttemptRecord> = new Map();
  private activeLease: WorkerLeaseRecord | null = null;
  private intents: Map<string, ExecutionIntentRecord> = new Map();
  private deploymentAuthority: DeploymentAuthorityRecord | null = null;
  private durableTradingState: DurableTradingStateRecord | null = null;
  private safetyControlState: SafetyControlStateRecord | null = null;
  private simulatedSafetyStateFailure: boolean = false;
  private operatorAuditLogs: OperatorAuditLogRecord[] = [];
  private simulatedAuditFailure: boolean = false;
  private txChain: Promise<void> = Promise.resolve();

  setSimulatedAuditFailureForTest(fail: boolean): void {
    this.simulatedAuditFailure = fail;
  }

  setSimulatedSafetyStateFailureForTest(fail: boolean): void {
    this.simulatedSafetyStateFailure = fail;
  }

  private runSerializedTx<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.txChain.then(fn, fn);
    this.txChain = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  async getHealth(): Promise<FirestoreHealthStatus> {
    const targetDb = process.env.CANDIDATE_FIRESTORE_DATABASE_ID || 'test-db';
    if (process.env.CANDIDATE_VERIFICATION_MODE === 'true' && targetDb === PRODUCTION_FIRESTORE_DB_ID) {
      return {
        available: false,
        projectId: 'test-project',
        databaseId: targetDb,
        credentialMode: 'application_default_iam',
        errorCode: 'CANDIDATE_MODE_PRODUCTION_FIRESTORE_BLOCKED',
        errorMessage: `Candidate verification mode is forbidden from accessing production Firestore (${PRODUCTION_FIRESTORE_DB_ID}).`,
        checkedAt: new Date().toISOString(),
      };
    }
    return {
      available: true,
      projectId: 'test-project',
      databaseId: targetDb,
      credentialMode: 'application_default_iam',
      errorCode: null,
      errorMessage: null,
      checkedAt: new Date().toISOString(),
    };
  }

  async getVaultDoc(): Promise<
    { ok: true; exists: boolean; data: TerminalVaultData } | { ok: false; errorCode: string; message: string }
  > {
    const targetDb = process.env.CANDIDATE_FIRESTORE_DATABASE_ID || 'test-db';
    if (process.env.CANDIDATE_VERIFICATION_MODE === 'true' && targetDb === PRODUCTION_FIRESTORE_DB_ID) {
      return {
        ok: false,
        errorCode: 'CANDIDATE_MODE_PRODUCTION_FIRESTORE_BLOCKED',
        message: 'Candidate verification mode is forbidden from reading production Firestore vault.',
      };
    }
    return { ok: true, exists: Object.keys(this.vaultData).length > 0, data: { ...this.vaultData } };
  }

  async mergeVaultDoc(patch: Partial<TerminalVaultData>): Promise<void> {
    const targetDb = process.env.CANDIDATE_FIRESTORE_DATABASE_ID || 'test-db';
    if (process.env.CANDIDATE_VERIFICATION_MODE === 'true' && targetDb === PRODUCTION_FIRESTORE_DB_ID) {
      throw new Error('CANDIDATE_MODE_PRODUCTION_FIRESTORE_BLOCKED: Cannot write to production Firestore in candidate mode.');
    }
    this.vaultData = { ...this.vaultData, ...patch, updatedAt: new Date().toISOString() };
  }

  async getSessionDoc(tokenHash: string): Promise<AuthSessionRecord | null> {
    const s = this.sessions.get(tokenHash);
    return s ? { ...s } : null;
  }

  async setSessionDoc(tokenHash: string, record: AuthSessionRecord): Promise<void> {
    this.sessions.set(tokenHash, { ...record });
  }

  async updateSessionDoc(tokenHash: string, patch: Partial<AuthSessionRecord>): Promise<void> {
    const s = this.sessions.get(tokenHash);
    if (s) {
      this.sessions.set(tokenHash, { ...s, ...patch });
    }
  }

  async listActiveSessionDocs(nowMs: number): Promise<AuthSessionRecord[]> {
    const out: AuthSessionRecord[] = [];
    for (const s of this.sessions.values()) {
      if (s.status === 'active' && s.expiresAtMs > nowMs && !s.revokedAtMs) {
        out.push({ ...s });
      }
    }
    return out;
  }

  async getAttemptDoc(clientIpHash: string): Promise<AuthAttemptRecord | null> {
    const a = this.attempts.get(clientIpHash);
    return a ? { ...a } : null;
  }

  async setAttemptDoc(clientIpHash: string, record: AuthAttemptRecord): Promise<void> {
    this.attempts.set(clientIpHash, { ...record });
  }

  async deleteAttemptDoc(clientIpHash: string): Promise<void> {
    this.attempts.delete(clientIpHash);
  }

  async getDeploymentAuthority(): Promise<DeploymentAuthorityRecord | null> {
    return this.deploymentAuthority ? { ...this.deploymentAuthority } : null;
  }

  async setDeploymentAuthority(doc: DeploymentAuthorityRecord | null): Promise<void> {
    this.deploymentAuthority = doc ? { ...doc } : null;
  }

  private simulatedTelemetryFailure: {
    failIncrement?: boolean;
    failVerification?: boolean;
    failDecrement?: boolean;
    reason?: string;
  } | null = null;

  setSimulatedTelemetryFailureForTest(
    opts: {
      failIncrement?: boolean;
      failVerification?: boolean;
      failDecrement?: boolean;
      reason?: string;
    } | null
  ): void {
    this.simulatedTelemetryFailure = opts;
  }

  async getWorkerLeaseRecord(): Promise<WorkerLeaseRecord | null> {
    if (!this.activeLease) return null;
    return {
      ...this.activeLease,
      activeTransmissions: this.activeLease.activeTransmissions
        ? this.activeLease.activeTransmissions.map(t => ({ ...t }))
        : undefined,
    };
  }

  async updateWorkerLeaseTelemetry(
    workerId: string,
    patch: Partial<WorkerLeaseRecord>,
    expectedFencingToken?: number
  ): Promise<WorkerLeaseTelemetryUpdateResult> {
    if (!this.activeLease) {
      return {
        ok: false,
        persistedInFlightCount: -1,
        fencingToken: 0,
        workerId,
        reason: 'LEASE_DOC_MISSING',
      };
    }
    if (this.activeLease.workerId !== workerId) {
      return {
        ok: false,
        persistedInFlightCount: this.activeLease.inFlightMutatingRequests ?? 0,
        fencingToken: this.activeLease.fencingToken ?? 0,
        workerId: this.activeLease.workerId,
        reason: `LEASE_OWNER_MISMATCH (Active: ${this.activeLease.workerId}, Caller: ${workerId})`,
      };
    }
    if (expectedFencingToken !== undefined && this.activeLease.fencingToken !== expectedFencingToken) {
      return {
        ok: false,
        persistedInFlightCount: this.activeLease.inFlightMutatingRequests ?? 0,
        fencingToken: this.activeLease.fencingToken ?? 0,
        workerId: this.activeLease.workerId,
        reason: `LEASE_FENCING_TOKEN_MISMATCH (Expected: #${expectedFencingToken}, Actual: #${this.activeLease.fencingToken})`,
      };
    }

    const currentCount = this.activeLease.inFlightMutatingRequests ?? 0;
    const isIncrement =
      typeof patch.inFlightMutatingRequests === 'number' && patch.inFlightMutatingRequests > currentCount;
    const isDecrement =
      typeof patch.inFlightMutatingRequests === 'number' && patch.inFlightMutatingRequests < currentCount;

    if (isIncrement && this.simulatedTelemetryFailure?.failIncrement) {
      return {
        ok: false,
        persistedInFlightCount: currentCount,
        fencingToken: this.activeLease.fencingToken,
        workerId,
        reason: this.simulatedTelemetryFailure.reason || 'SIMULATED_FIRESTORE_TELEMETRY_INCREMENT_ERROR',
      };
    }

    if (isDecrement && this.simulatedTelemetryFailure?.failDecrement) {
      return {
        ok: false,
        persistedInFlightCount: currentCount,
        fencingToken: this.activeLease.fencingToken,
        workerId,
        reason: this.simulatedTelemetryFailure.reason || 'SIMULATED_FIRESTORE_TELEMETRY_DECREMENT_ERROR',
      };
    }

    const isExplicitRecoveryOrRelease =
      patch.status === 'released' ||
      patch.status === 'expired' ||
      patch.crashRecoveryStatus === 'ORPHANED_IN_FLIGHT_DETECTED' ||
      patch.crashRecoveryStatus === 'AWAITING_OPERATOR_CLEARANCE' ||
      patch.crashRecoveryStatus === 'RECOVERED';

    if (this.activeLease.status !== 'active' && !isExplicitRecoveryOrRelease) {
      return {
        ok: false,
        persistedInFlightCount: currentCount,
        fencingToken: this.activeLease.fencingToken,
        workerId,
        reason: `LEASE_NOT_ACTIVE (Status: ${this.activeLease.status})`,
      };
    }

    this.activeLease = {
      ...this.activeLease,
      ...patch,
      activeTransmissions: patch.activeTransmissions
        ? patch.activeTransmissions.map(t => ({ ...t }))
        : this.activeLease.activeTransmissions,
    };

    if (this.simulatedTelemetryFailure?.failVerification) {
      // Simulate read-back verification mismatch by reverting inFlightMutatingRequests in backing store
      this.activeLease.inFlightMutatingRequests = currentCount;
      return {
        ok: false,
        persistedInFlightCount: currentCount,
        fencingToken: this.activeLease.fencingToken,
        workerId,
        reason:
          this.simulatedTelemetryFailure.reason ||
          `TELEMETRY_VERIFICATION_COUNT_MISMATCH (Expected: ${patch.inFlightMutatingRequests}, Actual: ${currentCount})`,
      };
    }

    return {
      ok: true,
      persistedInFlightCount: this.activeLease.inFlightMutatingRequests ?? 0,
      fencingToken: this.activeLease.fencingToken,
      workerId: this.activeLease.workerId,
    };
  }

  async acquireOrRenewWorkerLease(
    workerId: string,
    leaseDurationMs: number,
    revision: string,
    hostname: string,
    nowMs: number,
    inFlightMutatingRequests: number = 0
  ): Promise<WorkerLeaseAcquisitionResult> {
    if (process.env.CANDIDATE_VERIFICATION_MODE === 'true') {
      return {
        acquired: false,
        isLeader: false,
        workerId,
        fencingToken: 0,
        expiresAtMs: 0,
        reason: 'CANDIDATE_VERIFICATION_MODE_LOCKED (Candidate revisions are permanently barred from acquiring production leases)',
      };
    }
    if (process.env.ENABLE_TRADING_WORKER !== 'true' && !(this as any).isDirectStandalone) {
      return {
        acquired: false,
        isLeader: false,
        workerId,
        fencingToken: 0,
        expiresAtMs: 0,
        reason: 'TRADING_WORKER_DISABLED (ENABLE_TRADING_WORKER is not "true")',
      };
    }

    if (!this.deploymentAuthority) {
      return {
        acquired: false,
        isLeader: false,
        workerId,
        fencingToken: 0,
        expiresAtMs: 0,
        reason: 'DEPLOYMENT_AUTHORITY_MISSING_FAIL_CLOSED (terminal_system_control/deployment_authority missing)',
      };
    }

    const currentKRevision = revision || process.env.K_REVISION || 'local';

    if (this.deploymentAuthority.authorityState !== 'ACTIVE') {
      const denyReason = `DEPLOYMENT_AUTHORITY_NOT_ACTIVE (${this.deploymentAuthority.authorityState})`;
      if (this.activeLease) {
        const persistedInFlight = this.activeLease.inFlightMutatingRequests || 0;
        const existingHasUnrecovered =
          Array.isArray(this.activeLease.activeTransmissions) &&
          this.activeLease.activeTransmissions.some(t => t.status !== 'RECONCILED' || !t.operatorCleared);
        this.activeLease.lastDeniedRevision = currentKRevision;
        this.activeLease.lastDeniedReason = denyReason;
        this.activeLease.lastDeniedAtMs = nowMs;
        if (
          this.activeLease.workerId === workerId &&
          this.activeLease.status === 'active' &&
          inFlightMutatingRequests === 0 &&
          persistedInFlight === 0 &&
          !existingHasUnrecovered
        ) {
          this.activeLease.status = 'released';
          this.activeLease.expiresAtMs = nowMs;
          this.activeLease.releasedAtMs = nowMs;
          this.activeLease.inFlightMutatingRequests = 0;
        }
      }
      return {
        acquired: false,
        isLeader: false,
        workerId,
        fencingToken: 0,
        expiresAtMs: 0,
        reason: denyReason,
      };
    }

    if (this.deploymentAuthority.authorizedProductionRevision && currentKRevision !== this.deploymentAuthority.authorizedProductionRevision) {
      const denyReason = `REVISION_NOT_AUTHORIZED (Current: ${currentKRevision}, Authorized: ${this.deploymentAuthority.authorizedProductionRevision})`;
      if (this.activeLease) {
        this.activeLease.lastDeniedRevision = currentKRevision;
        this.activeLease.lastDeniedReason = denyReason;
        this.activeLease.lastDeniedAtMs = nowMs;
      }
      return {
        acquired: false,
        isLeader: false,
        workerId,
        fencingToken: 0,
        expiresAtMs: 0,
        reason: denyReason,
      };
    }

    const minEpochToken = this.deploymentAuthority.activeFencingEpoch || 0;
    const hasUnrecoveredTransmissions = Boolean(
      this.activeLease &&
        Array.isArray(this.activeLease.activeTransmissions) &&
        this.activeLease.activeTransmissions.some(t => t.status !== 'RECONCILED' || !t.operatorCleared)
    );
    const isRenewalBySameWorker = Boolean(
      this.activeLease &&
        this.activeLease.workerId === workerId &&
        this.activeLease.status === 'active' &&
        nowMs < this.activeLease.expiresAtMs &&
        !hasUnrecoveredTransmissions
    );

    if (!isRenewalBySameWorker) {
      if (this.activeLease && this.activeLease.status === 'active' && nowMs < this.activeLease.expiresAtMs) {
        const currentToken = this.activeLease.fencingToken;
        return {
          acquired: false,
          isLeader: false,
          workerId,
          fencingToken: currentToken,
          expiresAtMs: this.activeLease.expiresAtMs,
          currentLeader: this.activeLease.workerId,
          timeRemainingMs: Math.max(0, this.activeLease.expiresAtMs - nowMs),
          reason: `ACTIVE_LEADER_EXISTS_TEST (${this.activeLease.workerId})`,
        };
      }

      if (this.activeLease && ((this.activeLease.inFlightMutatingRequests || 0) > 0 || hasUnrecoveredTransmissions)) {
        const currentToken = this.activeLease.fencingToken;
        return {
          acquired: false,
          isLeader: false,
          workerId,
          fencingToken: currentToken,
          expiresAtMs: this.activeLease.expiresAtMs,
          currentLeader: this.activeLease.workerId,
          reason: `HANDOVER_BLOCKED_IN_FLIGHT_REQUESTS: Predecessor ${this.activeLease.workerId} still reports ${this.activeLease.inFlightMutatingRequests || 0} in-flight mutating requests (activeTransmissions=${(this.activeLease.activeTransmissions || []).length})`,
        };
      }

      const unresolved = await this.listUnresolvedExecutionIntents();
      if (unresolved.length > 0) {
        const ids = unresolved.map(i => `${i.intentId}(${i.status})`).join(', ');
        return {
          acquired: false,
          isLeader: false,
          workerId,
          fencingToken: 0,
          expiresAtMs: 0,
          reason: `HANDOVER_BLOCKED_UNRESOLVED_INTENTS: Cannot transfer leadership while unresolved intents exist: ${ids}`,
        };
      }
    }

    if (!this.activeLease) {
      const initialToken = Math.max(1, minEpochToken + 1);
      this.activeLease = {
        workerId,
        fencingToken: initialToken,
        leaseDurationMs,
        acquiredAtMs: nowMs,
        renewedAtMs: nowMs,
        expiresAtMs: nowMs + leaseDurationMs,
        status: 'active',
        revision,
        hostname,
        lastHeartbeatAt: new Date(nowMs).toISOString(),
        inFlightMutatingRequests,
      };
      return {
        acquired: true,
        isLeader: true,
        workerId,
        fencingToken: initialToken,
        expiresAtMs: this.activeLease.expiresAtMs,
        reason: 'INITIAL_ELECTION_TEST',
      };
    }

    const currentToken = this.activeLease.fencingToken;
    if (isRenewalBySameWorker) {
      this.activeLease.renewedAtMs = nowMs;
      this.activeLease.expiresAtMs = nowMs + leaseDurationMs;
      this.activeLease.lastHeartbeatAt = new Date(nowMs).toISOString();
      this.activeLease.inFlightMutatingRequests = inFlightMutatingRequests;
      return {
        acquired: true,
        isLeader: true,
        workerId,
        fencingToken: currentToken,
        expiresAtMs: this.activeLease.expiresAtMs,
        reason: 'HEARTBEAT_RENEWED_TEST',
      };
    }

    const prevStatus = this.activeLease.status;
    const nextToken = Math.max(currentToken, minEpochToken) + 1;
    this.activeLease = {
      workerId,
      fencingToken: nextToken,
      leaseDurationMs,
      acquiredAtMs: nowMs,
      renewedAtMs: nowMs,
      expiresAtMs: nowMs + leaseDurationMs,
      status: 'active',
      revision,
      hostname,
      lastHeartbeatAt: new Date(nowMs).toISOString(),
      inFlightMutatingRequests,
      lastDeniedRevision: this.activeLease.lastDeniedRevision,
      lastDeniedReason: this.activeLease.lastDeniedReason,
      lastDeniedAtMs: this.activeLease.lastDeniedAtMs,
    };
    return {
      acquired: true,
      isLeader: true,
      workerId,
      fencingToken: nextToken,
      expiresAtMs: this.activeLease.expiresAtMs,
      reason: prevStatus === 'released' ? 'PREDECESSOR_RELEASED_TEST' : 'PREDECESSOR_EXPIRED_TEST',
    };
  }

  async releaseWorkerLease(workerId: string, nowMs: number): Promise<boolean> {
    if (!this.activeLease) return true;
    if (this.activeLease.workerId !== workerId || this.activeLease.status !== 'active') {
      return false;
    }
    const inFlight = this.activeLease.inFlightMutatingRequests || 0;
    const hasUnrecovered =
      Array.isArray(this.activeLease.activeTransmissions) &&
      this.activeLease.activeTransmissions.some(t => !t.operatorCleared && t.status !== 'RECONCILED');
    if (inFlight > 0 || hasUnrecovered) {
      // YTA-04: NEVER zero inFlightMutatingRequests or mark lease 'released' while mutating transmissions remain!
      this.activeLease.crashRecoveryStatus = 'ORPHANED_IN_FLIGHT_DETECTED';
      this.activeLease.lastHeartbeatAt = new Date(nowMs).toISOString();
      return false;
    }
    this.activeLease.status = 'released';
    this.activeLease.expiresAtMs = nowMs;
    this.activeLease.releasedAtMs = nowMs;
    this.activeLease.inFlightMutatingRequests = 0;
    return true;
  }

  async verifyWorkerLease(
    workerId: string,
    expectedFencingToken: number,
    nowMs: number
  ): Promise<WorkerLeaseVerificationResult> {
    if (process.env.CANDIDATE_VERIFICATION_MODE === 'true') {
      return { valid: false, currentToken: 0, currentLeader: 'none', expiresAtMs: 0, reason: 'CANDIDATE_VERIFICATION_MODE_LOCKED' };
    }
    if (process.env.ENABLE_TRADING_WORKER !== 'true' && !(this as any).isDirectStandalone) {
      return { valid: false, currentToken: 0, currentLeader: 'none', expiresAtMs: 0, reason: 'TRADING_WORKER_DISABLED (ENABLE_TRADING_WORKER is not "true")' };
    }
    if (!this.deploymentAuthority) {
      return { valid: false, currentToken: 0, currentLeader: 'none', expiresAtMs: 0, reason: 'DEPLOYMENT_AUTHORITY_MISSING_FAIL_CLOSED' };
    }
    if (this.deploymentAuthority.authorityState !== 'ACTIVE') {
      return { valid: false, currentToken: 0, currentLeader: 'none', expiresAtMs: 0, reason: `DEPLOYMENT_AUTHORITY_NOT_ACTIVE (${this.deploymentAuthority.authorityState})` };
    }
    if (!this.activeLease) {
      return { valid: false, currentToken: 0, currentLeader: 'none', expiresAtMs: 0, reason: 'NO_ACTIVE_LEASE' };
    }
    const currentKRevision = process.env.K_REVISION || this.activeLease.revision || 'local';
    if (this.deploymentAuthority.authorizedProductionRevision && currentKRevision !== this.deploymentAuthority.authorizedProductionRevision) {
      this.activeLease.lastDeniedRevision = currentKRevision;
      this.activeLease.lastDeniedReason = `REVISION_NOT_AUTHORIZED (Current: ${currentKRevision}, Authorized: ${this.deploymentAuthority.authorizedProductionRevision})`;
      this.activeLease.lastDeniedAtMs = nowMs;
      return { valid: false, currentToken: this.activeLease.fencingToken, currentLeader: this.activeLease.workerId, expiresAtMs: this.activeLease.expiresAtMs, reason: this.activeLease.lastDeniedReason };
    }
    const valid =
      this.activeLease.workerId === workerId &&
      this.activeLease.status === 'active' &&
      this.activeLease.fencingToken === expectedFencingToken &&
      nowMs < this.activeLease.expiresAtMs;
    return {
      valid,
      currentToken: this.activeLease.fencingToken,
      currentLeader: this.activeLease.workerId,
      expiresAtMs: this.activeLease.expiresAtMs,
      reason: valid
        ? undefined
        : `FENCING_MISMATCH_TEST (Expected: ${workerId}#${expectedFencingToken}, Active: ${this.activeLease.workerId}#${this.activeLease.fencingToken}, Status: ${this.activeLease.status}, Expired: ${nowMs >= this.activeLease.expiresAtMs})`,
    };
  }

  async getExecutionIntent(intentId: string): Promise<ExecutionIntentRecord | null> {
    const intent = this.intents.get(intentId);
    return intent ? { ...intent } : null;
  }

  async listUnresolvedExecutionIntents(): Promise<ExecutionIntentRecord[]> {
    const out: ExecutionIntentRecord[] = [];
    for (const rec of this.intents.values()) {
      if (UNRESOLVED_INTENT_STATUSES.includes(rec.status)) {
        out.push({ ...rec });
      }
    }
    return out;
  }

  async listRecentExecutionIntents(limit: number = 200): Promise<ExecutionIntentRecord[]> {
    return Array.from(this.intents.values())
      .map(r => ({ ...r }))
      .sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0))
      .slice(0, limit);
  }

  async saveExecutionIntent(intent: ExecutionIntentRecord): Promise<void> {
    this.intents.set(intent.intentId, { ...intent, updatedAtMs: Date.now() });
  }

  async claimExecutionIntent(
    params: ClaimExecutionIntentParams,
    nowMs: number
  ): Promise<ClaimExecutionIntentResult> {
    if (process.env.CANDIDATE_VERIFICATION_MODE === 'true') {
      return {
        claimed: false,
        intent: null as any,
        reason: 'CANDIDATE_VERIFICATION_MODE_LOCKED: Candidate revisions cannot claim or mutate execution intents.',
      };
    }
    const existing = this.intents.get(params.intentId);
    if (!existing) {
      const newRec: ExecutionIntentRecord = {
        intentId: params.intentId,
        epic: params.epic,
        waveId: params.waveId,
        leg: params.leg,
        direction: params.direction,
        intendedPrice: params.intendedPrice,
        intendedSize: params.intendedSize,
        intendedStopLevel: params.intendedStopLevel ?? null,
        intendedProfitLevel: params.intendedProfitLevel ?? null,
        intendedOrderType: params.intendedOrderType ?? 'LIMIT',
        signalKey: params.signalKey ?? null,
        frozenBrickSize: params.frozenBrickSize ?? null,
        reversalExitPrice: params.reversalExitPrice ?? null,
        leg1TargetTp: params.leg1TargetTp ?? null,
        leg2TargetTp: params.leg2TargetTp ?? null,
        leg2MidpointPrice: params.leg2MidpointPrice ?? null,
        plannedRiskUsd: params.plannedRiskUsd ?? null,
        leg2PlannedQty: params.leg2PlannedQty ?? null,
        status: 'SUBMISSION_IN_PROGRESS',
        fencingToken: params.fencingToken,
        workerId: params.workerId,
        revision: params.revision,
        attemptCount: 1,
        brokerDealId: null,
        reconciliationNotes: null,
        createdAtMs: nowMs,
        updatedAtMs: nowMs,
      };
      this.intents.set(params.intentId, newRec);
      return { claimed: true, intent: { ...newRec } };
    }

    if (existing.status === 'CONFIRMED') {
      return {
        claimed: false,
        intent: { ...existing },
        reason: `INTENT_ALREADY_CONFIRMED (Broker dealId: ${existing.brokerDealId || 'recorded'})`,
        existingStatus: 'CONFIRMED',
      };
    }

    if (existing.status === 'UNKNOWN_RECONCILIATION_REQUIRED') {
      return {
        claimed: false,
        intent: { ...existing },
        reason: 'RECONCILIATION_REQUIRED_BEFORE_RETRY: Broker order status uncertain from timeout/crash. Reconcile working orders/positions first.',
        existingStatus: 'UNKNOWN_RECONCILIATION_REQUIRED',
      };
    }

    if (existing.status === 'NO_EVIDENCE_OF_EXECUTION') {
      return {
        claimed: false,
        intent: { ...existing },
        reason: 'NO_EVIDENCE_OF_EXECUTION: Prior order showed no evidence of execution on broker. Operator confirmation required before retry.',
        existingStatus: 'NO_EVIDENCE_OF_EXECUTION',
      };
    }

    if (existing.status === 'MANUAL_REVIEW_REQUIRED' || existing.status === 'BLOCKED_OPERATOR_REVIEW') {
      return {
        claimed: false,
        intent: { ...existing },
        reason: 'MANUAL_REVIEW_REQUIRED: Broker state ambiguous or review required. Operator review required before retry.',
        existingStatus: existing.status,
      };
    }

    if (existing.status === 'REJECTED') {
      return {
        claimed: false,
        intent: { ...existing },
        reason: 'INTENT_PREVIOUSLY_REJECTED: Order was rejected by broker. Re-submission for the same wave leg is disallowed.',
        existingStatus: 'REJECTED',
      };
    }

    if (existing.status === 'SUBMISSION_IN_PROGRESS') {
      if (existing.workerId !== params.workerId && existing.fencingToken >= params.fencingToken) {
        return {
          claimed: false,
          intent: { ...existing },
          reason: `SUBMISSION_IN_PROGRESS_ACTIVE_PEER: Worker ${existing.workerId}#${existing.fencingToken} is currently dispatching this order.`,
          existingStatus: 'SUBMISSION_IN_PROGRESS',
        };
      }
      const elapsed = nowMs - (existing.updatedAtMs || existing.createdAtMs);
      if (elapsed < 15_000) {
        return {
          claimed: false,
          intent: { ...existing },
          reason: `SUBMISSION_IN_PROGRESS_LOCKOUT: Prior dispatch attempt is in-flight (${elapsed}ms ago). Awaiting broker outcome.`,
          existingStatus: 'SUBMISSION_IN_PROGRESS',
        };
      }
      existing.status = 'UNKNOWN_RECONCILIATION_REQUIRED';
      existing.reconciliationNotes = `Prior submission by ${existing.workerId}#${existing.fencingToken} stalled for ${elapsed}ms. Reconciliation required before retry.`;
      existing.updatedAtMs = nowMs;
      this.intents.set(params.intentId, existing);
      return {
        claimed: false,
        intent: { ...existing },
        reason: 'PREVIOUS_SUBMISSION_STALLED_RECONCILIATION_TRIGGERED',
        existingStatus: 'UNKNOWN_RECONCILIATION_REQUIRED',
      };
    }

    const updated: ExecutionIntentRecord = {
      ...existing,
      status: 'SUBMISSION_IN_PROGRESS',
      fencingToken: params.fencingToken,
      workerId: params.workerId,
      revision: params.revision,
      attemptCount: (existing.attemptCount || 0) + 1,
      updatedAtMs: nowMs,
    };
    this.intents.set(params.intentId, updated);
    return { claimed: true, intent: { ...updated } };
  }

  async updateExecutionIntentStatus(
    intentId: string,
    status: ExecutionIntentStatus,
    metadata?: Partial<ExecutionIntentRecord>
  ): Promise<void> {
    const existing = this.intents.get(intentId);
    if (existing) {
      this.intents.set(intentId, {
        ...existing,
        status,
        ...metadata,
        updatedAtMs: Date.now(),
      });
    }
  }

  async getDurableTradingState(): Promise<
    { ok: true; exists: boolean; data: DurableTradingStateRecord | null } | { ok: false; errorCode: string; message: string }
  > {
    const targetDb = process.env.CANDIDATE_FIRESTORE_DATABASE_ID || 'test-db';
    if (process.env.CANDIDATE_VERIFICATION_MODE === 'true' && targetDb === PRODUCTION_FIRESTORE_DB_ID) {
      return {
        ok: false,
        errorCode: 'CANDIDATE_MODE_PRODUCTION_FIRESTORE_BLOCKED',
        message: 'Candidate verification mode is forbidden from reading production durable trading state.',
      };
    }
    if (!this.durableTradingState) {
      return { ok: true, exists: false, data: null };
    }
    return { ok: true, exists: true, data: JSON.parse(JSON.stringify(this.durableTradingState)) };
  }

  async saveDurableTradingState(
    state: DurableTradingStateRecord,
    options: {
      fencingToken?: number;
      workerId?: string;
      allowOperatorRecoveryWithoutLease?: boolean;
    } = {}
  ): Promise<{ ok: true; record: DurableTradingStateRecord } | { ok: false; reason: string }> {
    if (isCandidateVerificationMode()) {
      return {
        ok: false,
        reason: 'CANDIDATE_VERIFICATION_MODE_LOCKED: Candidate revisions cannot mutate durable trading state.',
      };
    }
    const nowMs = Date.now();
    const callerToken = typeof options.fencingToken === 'number' ? options.fencingToken : state.fencingToken;
    const callerWorkerId = options.workerId || state.workerId;
    if (!options.allowOperatorRecoveryWithoutLease) {
      if (!this.deploymentAuthority) {
        return { ok: false, reason: 'DEPLOYMENT_AUTHORITY_MISSING_FAIL_CLOSED' };
      }
      if (this.deploymentAuthority.authorityState !== 'ACTIVE') {
        return { ok: false, reason: `DEPLOYMENT_AUTHORITY_NOT_ACTIVE (${this.deploymentAuthority.authorityState})` };
      }
      const currentRev = state.revision || process.env.K_REVISION || 'local';
      if (
        this.deploymentAuthority.authorizedProductionRevision &&
        currentRev !== this.deploymentAuthority.authorizedProductionRevision
      ) {
        return {
          ok: false,
          reason: `REVISION_NOT_AUTHORIZED (Current: ${currentRev}, Authorized: ${this.deploymentAuthority.authorizedProductionRevision})`,
        };
      }
      if (
        !this.activeLease ||
        this.activeLease.status !== 'active' ||
        nowMs >= this.activeLease.expiresAtMs ||
        this.activeLease.workerId !== callerWorkerId ||
        this.activeLease.fencingToken !== callerToken
      ) {
        return {
          ok: false,
          reason: `FENCING_MISMATCH_DURABLE_STATE (Expected: ${callerWorkerId}#${callerToken}, Active: ${this.activeLease?.workerId || 'none'}#${this.activeLease?.fencingToken || 0})`,
        };
      }
    } else if (
      this.activeLease &&
      this.activeLease.status === 'active' &&
      nowMs < this.activeLease.expiresAtMs &&
      this.activeLease.fencingToken > callerToken
    ) {
      return {
        ok: false,
        reason: `ACTIVE_HIGHER_FENCING_LEADER (${this.activeLease.workerId}#${this.activeLease.fencingToken} > #${callerToken})`,
      };
    }
    if (
      this.durableTradingState &&
      typeof this.durableTradingState.fencingToken === 'number' &&
      this.durableTradingState.fencingToken > callerToken &&
      !options.allowOperatorRecoveryWithoutLease
    ) {
      return {
        ok: false,
        reason: `STALE_DURABLE_STATE_FENCING_TOKEN (Stored: #${this.durableTradingState.fencingToken}, Caller: #${callerToken})`,
      };
    }
    const nextVersion = this.durableTradingState ? (this.durableTradingState.version || 0) + 1 : 1;
    const nextToken = options.allowOperatorRecoveryWithoutLease
      ? Math.max(callerToken, this.durableTradingState?.fencingToken || 0)
      : callerToken;
    const saved: DurableTradingStateRecord = {
      ...JSON.parse(JSON.stringify(state)),
      version: nextVersion,
      fencingToken: nextToken,
      workerId: callerWorkerId,
      updatedAtMs: nowMs,
      updatedAt: new Date(nowMs).toISOString(),
    };
    this.durableTradingState = saved;
    return { ok: true, record: JSON.parse(JSON.stringify(saved)) };
  }

  async patchOperatorSymbolConfigs(params: {
    symbolConfigs: Record<string, any>;
    modeVersions?: Record<string, number>;
  }): Promise<{ ok: true } | { ok: false; reason: string }> {
    if (isCandidateVerificationMode()) {
      return {
        ok: false,
        reason: 'CANDIDATE_VERIFICATION_MODE_LOCKED: Candidate revisions cannot mutate durable trading state.',
      };
    }
    if (!this.durableTradingState) {
      return { ok: false, reason: 'DURABLE_TRADING_STATE_DOC_MISSING' };
    }
    const nowMs = Date.now();
    const mergedSymbolConfigs: Record<string, any> = {
      ...(this.durableTradingState.symbolConfigs || {}),
    };
    for (const [ep, cfg] of Object.entries(params.symbolConfigs || {})) {
      if (cfg && typeof cfg === 'object') {
        mergedSymbolConfigs[ep] = {
          ...(mergedSymbolConfigs[ep] || {}),
          ...JSON.parse(JSON.stringify(cfg)),
        };
      }
    }
    const mergedModeVersions: Record<string, number> = {
      ...(this.durableTradingState.modeVersions || {}),
    };
    for (const [ep, ver] of Object.entries(params.modeVersions || {})) {
      if (typeof ver === 'number' && Number.isFinite(ver)) {
        mergedModeVersions[ep] = Math.max(Number(mergedModeVersions[ep] || 1), ver);
      }
    }
    this.durableTradingState = {
      ...this.durableTradingState,
      symbolConfigs: mergedSymbolConfigs,
      modeVersions: mergedModeVersions,
      updatedAtMs: nowMs,
      updatedAt: new Date(nowMs).toISOString(),
    };
    return { ok: true };
  }

  async appendOperatorAuditLog(entry: OperatorAuditLogRecord): Promise<void> {
    if (this.simulatedAuditFailure) {
      throw new Error('SIMULATED_AUDIT_LOG_PERSISTENCE_FAILURE');
    }
    if (this.operatorAuditLogs.some(record => record.auditId === entry.auditId)) {
      const error: any = new Error('ALREADY_EXISTS: Operator audit record already exists.');
      error.code = 6;
      throw error;
    }
    this.operatorAuditLogs.unshift({ ...entry });
  }

  async getOperatorAuditLogById(auditId: string): Promise<OperatorAuditLogRecord | null> {
    const record = this.operatorAuditLogs.find(item => item.auditId === auditId);
    return record ? JSON.parse(JSON.stringify(record)) : null;
  }

  async listOperatorAuditLogs(limit: number = 100): Promise<OperatorAuditLogRecord[]> {
    return this.operatorAuditLogs.slice(0, limit).map(r => ({ ...r }));
  }

  async listAllOperatorAuditLogs(): Promise<OperatorAuditLogRecord[]> {
    return this.operatorAuditLogs.map(r => ({ ...r }));
  }

  async getSafetyControlState(): Promise<
    { ok: true; exists: boolean; data: SafetyControlStateRecord | null } | { ok: false; errorCode: string; message: string }
  > {
    if (this.simulatedSafetyStateFailure) {
      return {
        ok: false,
        errorCode: 'SIMULATED_SAFETY_STATE_READ_FAILURE',
        message: 'Simulated durable safety control read failure',
      };
    }
    if (!this.safetyControlState) {
      return { ok: true, exists: false, data: null };
    }
    return { ok: true, exists: true, data: { ...this.safetyControlState } };
  }

  async saveSafetyControlState(
    state: SafetyControlStateRecord
  ): Promise<{ ok: true; record: SafetyControlStateRecord } | { ok: false; reason: string }> {
    if (this.simulatedSafetyStateFailure) {
      return { ok: false, reason: 'SIMULATED_SAFETY_STATE_WRITE_FAILURE' };
    }
    const saved: SafetyControlStateRecord = {
      ...state,
      updatedAtMs: state.updatedAtMs || Date.now(),
      updatedAt: state.updatedAt || new Date().toISOString(),
    };
    this.safetyControlState = saved;
    return { ok: true, record: { ...saved } };
  }

  async resolveExecutionIntentTransactionally(params: {
    intentId: string;
    resolution: 'CONFIRMED' | 'REJECTED';
    brokerDealId?: string | null;
    operatorId: string;
    notes: string;
    nowMs: number;
  }): Promise<{
    ok: boolean;
    statusCode: number;
    idempotentReplay?: boolean;
    reason?: string;
    intent?: ExecutionIntentRecord | null;
  }> {
    return this.runSerializedTx(async () => {
      if (!params.operatorId || !params.operatorId.trim() || !params.notes || !params.notes.trim()) {
        return { ok: false, statusCode: 400, reason: 'OPERATOR_ID_AND_NOTES_REQUIRED' };
      }
      const existing = this.intents.get(params.intentId);
      if (!existing) {
        return { ok: false, statusCode: 404, reason: `INTENT_NOT_FOUND (${params.intentId})` };
      }
      const resolvedDealId = params.brokerDealId !== undefined ? params.brokerDealId : existing.brokerDealId ?? null;

      if (existing.status === params.resolution) {
        if (
          params.resolution === 'CONFIRMED' &&
          params.brokerDealId &&
          existing.brokerDealId &&
          params.brokerDealId !== existing.brokerDealId
        ) {
          return {
            ok: false,
            statusCode: 409,
            reason: `INTENT_ALREADY_RESOLVED_WITH_CONFLICTING_DEAL_ID: existing=${existing.brokerDealId}, requested=${params.brokerDealId}`,
            intent: { ...existing },
          };
        }
        return { ok: true, statusCode: 200, idempotentReplay: true, intent: { ...existing } };
      }

      if (existing.status === 'CONFIRMED' || existing.status === 'REJECTED') {
        return {
          ok: false,
          statusCode: 409,
          reason: `INTENT_ALREADY_RESOLVED_WITH_DIFFERENT_DECISION: existing=${existing.status}, requested=${params.resolution}`,
          intent: { ...existing },
        };
      }

      const isCreateOrderIntent =
        !existing.intendedOrderType ||
        existing.intendedOrderType === 'LIMIT' ||
        existing.intendedOrderType === 'MARKET';
      if (params.resolution === 'CONFIRMED' && isCreateOrderIntent && (!resolvedDealId || !String(resolvedDealId).trim())) {
        return {
          ok: false,
          statusCode: 400,
          reason: 'BROKER_DEAL_ID_REQUIRED_TO_CONFIRM_ORDER_INTENT',
        };
      }

      const updated: ExecutionIntentRecord = {
        ...existing,
        status: params.resolution,
        brokerDealId: resolvedDealId,
        reconciliationStatus: params.resolution === 'CONFIRMED' ? 'CONFIRMED' : existing.reconciliationStatus ?? null,
        reconciliationNotes: `[OPERATOR_RESOLVED by ${params.operatorId}] ${params.notes}`,
        updatedAtMs: params.nowMs,
      };
      this.intents.set(params.intentId, updated);
      return { ok: true, statusCode: 200, idempotentReplay: false, intent: { ...updated } };
    });
  }

  async completeOrphanedLeaseRecoveryTransactionally(params: {
    operatorId: string;
    resolutionNotes: string;
    nowMs: number;
  }): Promise<{
    ok: boolean;
    statusCode: number;
    idempotentReplay?: boolean;
    reason?: string;
    leaseRecord?: WorkerLeaseRecord | null;
  }> {
    return this.runSerializedTx(async () => {
      const nowMs = params.nowMs;
      if (!params.operatorId || !params.operatorId.trim() || !params.resolutionNotes || !params.resolutionNotes.trim()) {
        return {
          ok: false,
          statusCode: 400,
          reason: 'OPERATOR_RECOVERY_INVALID_PARAMS: operatorId and resolutionNotes are required.',
        };
      }
      if (!this.activeLease) {
        return { ok: false, statusCode: 404, reason: 'LEASE_DOC_MISSING' };
      }
      const leaseRecord = this.activeLease;
      const remainingUnresolved = await this.listUnresolvedExecutionIntents();
      if (
        leaseRecord.crashRecoveryStatus === 'RECOVERED' &&
        (leaseRecord.inFlightMutatingRequests || 0) === 0 &&
        remainingUnresolved.length === 0
      ) {
        return { ok: true, statusCode: 200, idempotentReplay: true, leaseRecord: { ...leaseRecord } };
      }

      if (nowMs < leaseRecord.expiresAtMs && leaseRecord.status === 'active') {
        return {
          ok: false,
          statusCode: 409,
          reason: `ORPHAN_RECOVERY_BLOCKED_LEASE_NOT_EXPIRED: Lease for ${leaseRecord.workerId} is still active until ${new Date(leaseRecord.expiresAtMs).toISOString()}.`,
        };
      }

      const transmissions = Array.isArray(leaseRecord.activeTransmissions) ? leaseRecord.activeTransmissions : [];
      if (transmissions.length === 0 && (leaseRecord.inFlightMutatingRequests || 0) > 0) {
        return {
          ok: false,
          statusCode: 409,
          reason:
            'ORPHAN_RECOVERY_BLOCKED_UNRECONCILED_TRANSMISSIONS: Expired lease has nonzero inFlightMutatingRequests but detectAndReconcileOrphanedInFlightLease() has not been run.',
        };
      }

      const unreconciledTx = transmissions.filter(t => !t.reconciledAtMs || !t.reconciliationOutcome);
      if (unreconciledTx.length > 0) {
        return {
          ok: false,
          statusCode: 409,
          reason: `ORPHAN_RECOVERY_BLOCKED_UNRECONCILED_TRANSMISSIONS: ${unreconciledTx.map(t => t.transmissionId).join(', ')} have not been reconciled against Capital.com.`,
        };
      }

      if (remainingUnresolved.length > 0) {
        return {
          ok: false,
          statusCode: 409,
          reason: `ORPHAN_RECOVERY_BLOCKED_UNRESOLVED_INTENTS: Cannot recover lease while unresolved intents exist: ${remainingUnresolved.map(i => `${i.intentId}(${i.status})`).join(', ')}`,
        };
      }

      const clearedTransmissions: ActiveTransmissionRecord[] = transmissions.map(t => ({
        ...t,
        status: 'RECONCILED',
        operatorCleared: true,
      }));
      this.activeLease = {
        ...leaseRecord,
        status: 'released',
        inFlightMutatingRequests: 0,
        activeTransmissions: clearedTransmissions,
        crashRecoveryStatus: 'RECOVERED',
        releasedAtMs: nowMs,
        lastTelemetryDecrementError: null,
      };
      return { ok: true, statusCode: 200, idempotentReplay: false, leaseRecord: { ...this.activeLease } };
    });
  }
}

/**
 * Zero-Firestore, always-on local in-process store for single-instance Cloud Run deployments
 * (--min-instances=1 --max-instances=1). Eliminates all Firestore quota exhaustion, distributed
 * lease denials, and fail-closed lock screens while preserving atomic duplicate-order intent tracking.
 */
export class LocalDirectStoreAdapter extends InProcessTestStoreAdapter {
  public readonly isDirectStandalone = true;
  private directLeaseRecord: WorkerLeaseRecord | null = null;

  constructor(_revision?: string) {
    super();
    void this.setDeploymentAuthority({
      authorizedProductionRevision: '',
      authorityState: 'ACTIVE',
      activeFencingEpoch: 1,
      updatedAtMs: Date.now(),
      reason: 'Direct standalone single-instance mode (zero Firestore dependency)',
    });
    void this.saveSafetyControlState({
      emergencyStop: false,
      globalPaused: false,
      updatedAtMs: Date.now(),
      updatedAt: new Date().toISOString(),
      reason: 'Direct standalone startup',
    });
  }

  async getWorkerLeaseRecord(): Promise<WorkerLeaseRecord | null> {
    if (this.directLeaseRecord) {
      return { ...this.directLeaseRecord };
    }
    return super.getWorkerLeaseRecord();
  }

  async acquireOrRenewWorkerLease(
    workerId: string,
    leaseDurationMs: number,
    revision: string,
    hostname: string,
    nowMs: number,
    inFlightMutatingRequests: number = 0
  ): Promise<WorkerLeaseAcquisitionResult> {
    if (process.env.CANDIDATE_VERIFICATION_MODE === 'true') {
      return {
        acquired: false,
        isLeader: false,
        workerId,
        fencingToken: 0,
        expiresAtMs: 0,
        reason: 'CANDIDATE_VERIFICATION_MODE_LOCKED',
      };
    }
    const token =
      this.directLeaseRecord && this.directLeaseRecord.workerId === workerId
        ? this.directLeaseRecord.fencingToken
        : (this.directLeaseRecord?.fencingToken || 0) + 1;
    this.directLeaseRecord = {
      workerId,
      fencingToken: token,
      leaseDurationMs,
      acquiredAtMs: this.directLeaseRecord?.acquiredAtMs || nowMs,
      renewedAtMs: nowMs,
      expiresAtMs: nowMs + leaseDurationMs,
      status: 'active',
      revision,
      hostname,
      lastHeartbeatAt: new Date(nowMs).toISOString(),
      inFlightMutatingRequests,
      activeTransmissions: this.directLeaseRecord?.activeTransmissions || [],
    };
    return {
      acquired: true,
      isLeader: true,
      workerId,
      fencingToken: token,
      expiresAtMs: this.directLeaseRecord.expiresAtMs,
      reason: 'DIRECT_STANDALONE_LOCAL_LEADER',
    };
  }

  async verifyWorkerLease(
    workerId: string,
    expectedFencingToken: number,
    nowMs: number
  ): Promise<WorkerLeaseVerificationResult> {
    if (process.env.CANDIDATE_VERIFICATION_MODE === 'true') {
      return {
        valid: false,
        currentToken: 0,
        currentLeader: 'none',
        expiresAtMs: 0,
        reason: 'CANDIDATE_VERIFICATION_MODE_LOCKED',
      };
    }
    if (!this.directLeaseRecord) {
      return {
        valid: false,
        currentToken: 0,
        currentLeader: 'none',
        expiresAtMs: 0,
        reason: 'NO_ACTIVE_LEASE',
      };
    }
    const valid =
      this.directLeaseRecord.workerId === workerId &&
      this.directLeaseRecord.status === 'active' &&
      this.directLeaseRecord.fencingToken === expectedFencingToken &&
      nowMs < this.directLeaseRecord.expiresAtMs;
    return {
      valid,
      currentToken: this.directLeaseRecord.fencingToken,
      currentLeader: this.directLeaseRecord.workerId,
      expiresAtMs: this.directLeaseRecord.expiresAtMs,
      reason: valid ? undefined : 'DIRECT_LEASE_EXPIRED',
    };
  }

  async updateWorkerLeaseTelemetry(
    workerId: string,
    patch: Partial<WorkerLeaseRecord>,
    expectedFencingToken?: number
  ): Promise<WorkerLeaseTelemetryUpdateResult> {
    if (!this.directLeaseRecord || this.directLeaseRecord.workerId !== workerId) {
      return {
        ok: false,
        persistedInFlightCount: this.directLeaseRecord?.inFlightMutatingRequests || 0,
        fencingToken: this.directLeaseRecord?.fencingToken || 0,
        workerId: this.directLeaseRecord?.workerId || '',
        reason: 'NO_ACTIVE_DIRECT_LEASE',
      };
    }
    if (expectedFencingToken !== undefined && this.directLeaseRecord.fencingToken !== expectedFencingToken) {
      return {
        ok: false,
        persistedInFlightCount: this.directLeaseRecord.inFlightMutatingRequests || 0,
        fencingToken: this.directLeaseRecord.fencingToken,
        workerId: this.directLeaseRecord.workerId,
        reason: 'FENCING_MISMATCH',
      };
    }
    this.directLeaseRecord = {
      ...this.directLeaseRecord,
      ...patch,
      renewedAtMs: patch.renewedAtMs ?? Date.now(),
    };
    return {
      ok: true,
      persistedInFlightCount: this.directLeaseRecord.inFlightMutatingRequests || 0,
      fencingToken: this.directLeaseRecord.fencingToken,
      workerId: this.directLeaseRecord.workerId,
    };
  }

  private directDurableTradingState: DurableTradingStateRecord | null = null;

  async getDurableTradingState(): Promise<
    { ok: true; exists: boolean; data: DurableTradingStateRecord | null } | { ok: false; errorCode: string; message: string }
  > {
    if (!this.directDurableTradingState) {
      return { ok: true, exists: false, data: null };
    }
    return { ok: true, exists: true, data: JSON.parse(JSON.stringify(this.directDurableTradingState)) };
  }

  async saveDurableTradingState(
    state: DurableTradingStateRecord,
    options: {
      fencingToken?: number;
      workerId?: string;
      allowOperatorRecoveryWithoutLease?: boolean;
    } = {}
  ): Promise<{ ok: true; record: DurableTradingStateRecord } | { ok: false; reason: string }> {
    if (isCandidateVerificationMode()) {
      return {
        ok: false,
        reason: 'CANDIDATE_VERIFICATION_MODE_LOCKED: Candidate revisions cannot mutate durable trading state.',
      };
    }
    const nowMs = Date.now();
    const nextVersion = this.directDurableTradingState ? (this.directDurableTradingState.version || 0) + 1 : 1;
    const saved: DurableTradingStateRecord = {
      ...JSON.parse(JSON.stringify(state)),
      version: nextVersion,
      fencingToken: typeof options.fencingToken === 'number' ? options.fencingToken : state.fencingToken,
      workerId: options.workerId || state.workerId,
      updatedAtMs: nowMs,
      updatedAt: new Date(nowMs).toISOString(),
    };
    this.directDurableTradingState = saved;
    return { ok: true, record: JSON.parse(JSON.stringify(saved)) };
  }

  async getHealth(): Promise<FirestoreHealthStatus> {
    return {
      available: true,
      projectId: 'local-direct',
      databaseId: 'local-direct-memory',
      credentialMode: 'application_default_iam',
      errorCode: null,
      errorMessage: null,
      checkedAt: new Date().toISOString(),
    };
  }
}

export interface PersistentSecurityStoreOptions {
  adapter?: BackingStoreAdapter;
  encryptionKeyOverride?: string | null;
}

export class PersistentSecurityStore {
  private readonly adapter: BackingStoreAdapter;
  private readonly encryptionKeyOverride?: string | null;
  private readonly ephemeralPreviewRamKey: Buffer = crypto.randomBytes(32);
  private ephemeralPreviewBrokerSession: {
    envelope: StoredEncryptedBrokerCreds;
    preferredAccountId?: string;
    createdAtMs: number;
    expiresAtMs: number;
  } | null = null;
  private cachedSecretManagerKey: {
    value: string;
    source: EncryptionKeyStatus['source'];
    fetchedAt: number;
  } | null = null;
  private cachedHealth: { status: FirestoreHealthStatus; fetchedAt: number } | null = null;
  private healthProbeInFlight: Promise<FirestoreHealthStatus> | null = null;
  private cachedRuntimeIdentity: { identity: CloudRuntimeIdentity; fetchedAt: number } | null = null;
  private cachedVaultDoc: {
    result: { ok: true; exists: boolean; data: TerminalVaultData };
    fetchedAt: number;
  } | null = null;
  private vaultReadInFlight: Promise<
    { ok: true; exists: boolean; data: TerminalVaultData } | { ok: false; errorCode: string; message: string }
  > | null = null;
  private cachedSessions: Map<string, { session: AuthSessionRecord; fetchedAt: number }> = new Map();
  private cachedRecentIntents: {
    limit: number;
    records: ExecutionIntentRecord[];
    fetchedAt: number;
  } | null = null;
  private recentIntentsInFlight: Promise<ExecutionIntentRecord[]> | null = null;
  private quotaExceededBackoffUntilMs: number = 0;
  private cachedEffectiveBrokerCreds: {
    identifier: string;
    password: string;
    apiKey: string;
    preferredAccountId?: string;
  } | null = null;
  private cachedDurableTradingState: {
    ok: true;
    exists: boolean;
    data: DurableTradingStateRecord | null;
  } | null = null;
  private cachedSafetyControlState: {
    ok: true;
    exists: boolean;
    data: SafetyControlStateRecord | null;
  } | null = null;
  private lastKnownActiveLease: {
    workerId: string;
    fencingToken: number;
    expiresAtMs: number;
  } | null = null;

  constructor(options: PersistentSecurityStoreOptions = {}) {
    this.adapter = options.adapter || new RealFirestoreAdapter();
    this.encryptionKeyOverride = options.encryptionKeyOverride;
  }

  setAdapterForTest(adapter: BackingStoreAdapter): void {
    (this as any).adapter = adapter;
    this.cachedHealth = null;
    this.healthProbeInFlight = null;
    this.cachedVaultDoc = null;
    this.vaultReadInFlight = null;
    this.cachedSessions.clear();
    this.cachedRecentIntents = null;
    this.recentIntentsInFlight = null;
    this.quotaExceededBackoffUntilMs = 0;
    this.cachedEffectiveBrokerCreds = null;
    this.cachedDurableTradingState = null;
    this.cachedSafetyControlState = null;
    this.lastKnownActiveLease = null;
  }

  getAdapter(): BackingStoreAdapter {
    return this.adapter;
  }

  isDirectStandaloneAdapterActive(): boolean {
    return Boolean((this.adapter as any)?.isDirectStandalone);
  }

  enableDirectStandaloneMode(revision?: string): void {
    if (this.isDirectStandaloneAdapterActive()) return;
    const directAdapter = new LocalDirectStoreAdapter(revision);
    (this as any).adapter = directAdapter;
    this.cachedHealth = null;
    this.healthProbeInFlight = null;
    this.cachedVaultDoc = null;
    this.vaultReadInFlight = null;
    this.cachedRecentIntents = null;
    this.recentIntentsInFlight = null;
    this.quotaExceededBackoffUntilMs = 0;
  }

  /**
   * Permanently removes legacy Capital.com credentials from server RAM and Firestore terminal_vault/primary
   * so disconnected or unconfigured Capital.com accounts are never resurrected on boot or sync.
   */
  async purgeLegacyBrokerCredsAsync(): Promise<void> {
    this.cachedEffectiveBrokerCreds = null;
    this.cachedVaultDoc = null;
    this.clearEphemeralPreviewBrokerCreds();
    try {
      const legacyAdapter = new RealFirestoreAdapter();
      const timeoutPromise = new Promise<void>(resolve => setTimeout(resolve, 4000));
      const purgePromise = (async () => {
        const cur = await legacyAdapter.getVaultDoc();
        if (cur.ok && cur.exists && (cur.data.brokerCreds || cur.data.preferredAccountId)) {
          await legacyAdapter.mergeVaultDoc({
            brokerCreds: null,
            preferredAccountId: '',
            lastSuccessfulBrokerConnectionAt: null,
            updatedAt: new Date().toISOString(),
          });
          console.log('[VaultStore] Purged legacy Capital.com credentials from Firestore terminal_vault/primary.');
        }
      })();
      await Promise.race([purgePromise, timeoutPromise]);
    } catch {
      // Best-effort non-blocking cleanup
    }
  }

  /**
   * Non-blocking one-shot best-effort read of symbol configs from legacy Firestore durable state.
   * Does NOT resurrect legacy Capital.com broker credentials into server RAM.
   */
  async tryOneShotBootstrapFromFirestoreVault(): Promise<{
    creds?: { identifier: string; password: string; apiKey: string; preferredAccountId?: string };
    symbolConfigs?: Record<string, any>;
  } | null> {
    try {
      const legacyAdapter = new RealFirestoreAdapter();
      const timeoutPromise = new Promise<null>(resolve => setTimeout(() => resolve(null), 4000));
      const bootstrapPromise = (async () => {
        const result: {
          creds?: { identifier: string; password: string; apiKey: string; preferredAccountId?: string };
          symbolConfigs?: Record<string, any>;
        } = {};

        const stateRes = await legacyAdapter.getDurableTradingState();
        if (stateRes.ok && stateRes.exists && stateRes.data?.symbolConfigs) {
          result.symbolConfigs = stateRes.data.symbolConfigs;
        }

        return result.symbolConfigs ? result : null;
      })();

      return await Promise.race([bootstrapPromise, timeoutPromise]);
    } catch {
      return null;
    }
  }

  getFirestoreDb(): Firestore | null {
    if (this.adapter instanceof RealFirestoreAdapter) {
      return this.adapter.getRawFirestoreDb();
    }
    return null;
  }

  private parseAes256KeyMaterial(rawValue: string):
    | { ok: true; key: Buffer; keyFormat: 'hex_256bit' | 'base64_256bit' | 'utf8_sha256_256bit' }
    | { ok: false; reason: 'ENCRYPTION_KEY_MISSING' | 'ENCRYPTION_KEY_INVALID_FORMAT' } {
    const trimmed = (rawValue || '').trim();
    if (!trimmed) {
      return { ok: false, reason: 'ENCRYPTION_KEY_MISSING' };
    }
    // Canonical 256-bit (32-byte) hexadecimal key (e.g. `openssl rand -hex 32`)
    if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
      const buf = Buffer.from(trimmed, 'hex');
      if (buf.length === 32) {
        return { ok: true, key: buf, keyFormat: 'hex_256bit' };
      }
    }
    // Canonical 256-bit (32-byte) Base64 key (e.g. `openssl rand -base64 32`)
    if (/^[A-Za-z0-9+/]{43}=$/.test(trimmed) || /^[A-Za-z0-9+/_-]{43,44}={0,2}$/.test(trimmed)) {
      try {
        const normalized = trimmed.replace(/-/g, '+').replace(/_/g, '/');
        const buf = Buffer.from(normalized, 'base64');
        if (buf.length === 32) {
          return { ok: true, key: buf, keyFormat: 'base64_256bit' };
        }
      } catch {
        // Fall through
      }
    }
    // Reject short arbitrary passphrases (< 32 chars); accept >= 32-char random cryptographic strings
    if (trimmed.length >= 32) {
      return {
        ok: true,
        key: crypto.createHash('sha256').update(trimmed, 'utf8').digest(),
        keyFormat: 'utf8_sha256_256bit',
      };
    }
    return { ok: false, reason: 'ENCRYPTION_KEY_INVALID_FORMAT' };
  }

  async getCloudRuntimeIdentity(): Promise<CloudRuntimeIdentity> {
    if (this.cachedRuntimeIdentity && Date.now() - this.cachedRuntimeIdentity.fetchedAt < 5 * 60 * 1000) {
      return this.cachedRuntimeIdentity.identity;
    }
    const isCloudRun = Boolean(process.env.K_SERVICE || process.env.K_REVISION);
    let cloudRunProjectId: string | null = process.env.GOOGLE_CLOUD_PROJECT || null;
    let cloudRunProjectNumber: string | null = null;
    let runtimeServiceAccount: string | null = null;

    if (isCloudRun || process.env.KUBERNETES_SERVICE_HOST === undefined) {
      const fetchMeta = async (metaPath: string): Promise<string | null> => {
        try {
          const r = await fetch(`http://metadata.google.internal/computeMetadata/v1/${metaPath}`, {
            headers: { 'Metadata-Flavor': 'Google' },
            signal: AbortSignal.timeout(1500),
          });
          if (!r.ok) return null;
          const t = (await r.text()).trim();
          return t || null;
        } catch {
          return null;
        }
      };
      const [pid, pnum, sa] = await Promise.all([
        fetchMeta('project/project-id'),
        fetchMeta('project/numeric-project-id'),
        fetchMeta('instance/service-accounts/default/email'),
      ]);
      if (pid) cloudRunProjectId = pid;
      if (pnum) cloudRunProjectNumber = pnum;
      if (sa) runtimeServiceAccount = sa;
    }

    const identity: CloudRuntimeIdentity = {
      isCloudRun,
      cloudRunProjectId,
      cloudRunProjectNumber,
      runtimeServiceAccount,
      serviceName: process.env.K_SERVICE || null,
      revision: process.env.K_REVISION || null,
    };
    this.cachedRuntimeIdentity = { identity, fetchedAt: Date.now() };
    return identity;
  }

  /**
   * Resolves the AES-256-GCM encryption key strictly from Google Secret Manager
   * (Cloud Run secret env injection, mounted secret volume, or Secret Manager REST API).
   * Expects a 256-bit (32-byte) cryptographic key (64-char hex or 32-byte Base64).
   * NEVER reads a key from Firestore and NEVER silently generates a replacement key.
   * When CANDIDATE_VERIFICATION_MODE === "true", strictly blocks access to production TERMINAL_ENCRYPTION_KEY.
   */
  async resolveEncryptionKeyMaterial(): Promise<{ key: Buffer | null; status: EncryptionKeyStatus }> {
    const isCandidateMode = process.env.CANDIDATE_VERIFICATION_MODE === 'true';

    if (isCandidateMode) {
      const prodEnvKey = (process.env.TERMINAL_ENCRYPTION_KEY || '').trim();
      const secretRes = (process.env.SECRET_MANAGER_SECRET_NAME || '').trim();
      const referencesProdSecret =
        Boolean(prodEnvKey) || /(?:^|\/)TERMINAL_ENCRYPTION_KEY(?:\/|:|$)/.test(secretRes);
      if (referencesProdSecret) {
        return {
          key: null,
          status: {
            available: false,
            source: 'missing',
            reason: 'CANDIDATE_MODE_PRODUCTION_SECRET_BLOCKED',
            keyVersion: 'blocked',
            keyFormat: 'none',
          },
        };
      }
      const candKey = (process.env.CANDIDATE_TERMINAL_ENCRYPTION_KEY || '').trim();
      if (candKey) {
        const parsedCand = this.parseAes256KeyMaterial(candKey);
        if (parsedCand.ok) {
          return {
            key: parsedCand.key,
            status: {
              available: true,
              source: 'secret_manager_env',
              reason: null,
              keyVersion: process.env.CANDIDATE_TERMINAL_ENCRYPTION_KEY_VERSION || 'candidate-sm-env-v1',
              keyFormat: parsedCand.keyFormat,
            },
          };
        }
      }
    }

    if (this.encryptionKeyOverride !== undefined) {
      const parsed = this.parseAes256KeyMaterial(this.encryptionKeyOverride || '');
      if (parsed.ok) {
        return {
          key: parsed.key,
          status: {
            available: true,
            source: 'secret_manager_env',
            reason: null,
            keyVersion: 'sm-env-v1',
            keyFormat: parsed.keyFormat,
          },
        };
      }
      return {
        key: null,
        status: {
          available: false,
          source: 'missing',
          reason: parsed.reason,
          keyVersion: 'none',
          keyFormat: 'none',
        },
      };
    }

    let failureReason: string | null = null;

    // 1. Recommended Cloud Run Secret Manager injection (--set-secrets=TERMINAL_ENCRYPTION_KEY=...)
    // Supports VAULT_MASTER_KEY alias ONLY after verifying identical cryptographic key material.
    const envKey = (process.env.TERMINAL_ENCRYPTION_KEY || '').trim();
    const aliasKey = (process.env.VAULT_MASTER_KEY || '').trim();
    if (envKey && aliasKey) {
      const parsedEnv = this.parseAes256KeyMaterial(envKey);
      const parsedAlias = this.parseAes256KeyMaterial(aliasKey);
      if (!parsedEnv.ok || !parsedAlias.ok || !parsedEnv.key.equals(parsedAlias.key)) {
        return {
          key: null,
          status: {
            available: false,
            source: 'missing',
            reason: 'ENCRYPTION_KEY_ALIAS_MISMATCH',
            keyVersion: 'mismatch',
            keyFormat: 'none',
          },
        };
      }
    }
    if (envKey) {
      const parsedEnv = this.parseAes256KeyMaterial(envKey);
      if (parsedEnv.ok) {
        return {
          key: parsedEnv.key,
          status: {
            available: true,
            source: 'secret_manager_env',
            reason: null,
            keyVersion: process.env.TERMINAL_ENCRYPTION_KEY_VERSION || 'sm-env-v1',
            keyFormat: parsedEnv.keyFormat,
          },
        };
      }
      failureReason = parsedEnv.reason;
    } else if (aliasKey) {
      const parsedAlias = this.parseAes256KeyMaterial(aliasKey);
      if (parsedAlias.ok) {
        // Verify against existing Firestore encrypted credentials before permitting alias usage
        try {
          const vRes = await this.adapter.getVaultDoc();
          if (vRes.ok && vRes.exists && vRes.data.brokerCreds) {
            const enc = vRes.data.brokerCreds;
            const decipher = crypto.createDecipheriv('aes-256-gcm', parsedAlias.key, Buffer.from(enc.iv, 'base64'));
            decipher.setAuthTag(Buffer.from(enc.tag, 'base64'));
            Buffer.concat([decipher.update(Buffer.from(enc.ciphertext, 'base64')), decipher.final()]);
            return {
              key: parsedAlias.key,
              status: {
                available: true,
                source: 'secret_manager_env',
                reason: null,
                keyVersion: process.env.TERMINAL_ENCRYPTION_KEY_VERSION || enc.keyVersion || 'sm-env-v1',
                keyFormat: parsedAlias.keyFormat,
              },
            };
          }
          failureReason = 'VAULT_MASTER_KEY_UNVERIFIED_AGAINST_TERMINAL_ENCRYPTION_KEY';
        } catch {
          failureReason = 'VAULT_MASTER_KEY_MISMATCH_WITH_TERMINAL_ENCRYPTION_KEY';
        }
      } else {
        failureReason = parsedAlias.reason;
      }
    }

    // 2. Mounted Cloud Run Secret Manager volume (/secrets/terminal-encryption-key or custom path)
    const secretFilePath = (process.env.TERMINAL_ENCRYPTION_KEY_FILE || '/secrets/terminal-encryption-key').trim();
    try {
      if (secretFilePath && fs.existsSync(secretFilePath)) {
        const fileVal = fs.readFileSync(secretFilePath, 'utf-8').trim();
        const parsedFile = this.parseAes256KeyMaterial(fileVal);
        if (parsedFile.ok) {
          return {
            key: parsedFile.key,
            status: {
              available: true,
              source: 'secret_manager_file',
              reason: null,
              keyVersion: process.env.TERMINAL_ENCRYPTION_KEY_VERSION || 'sm-file-v1',
              keyFormat: parsedFile.keyFormat,
            },
          };
        }
        failureReason = parsedFile.reason;
      }
    } catch {
      // Ignore unreadable mount path and continue
    }

    // 3. Direct Google Secret Manager API lookup when SECRET_MANAGER_SECRET_NAME is configured
    const secretResource = (process.env.SECRET_MANAGER_SECRET_NAME || '').trim();
    if (secretResource) {
      // Must have an explicit numeric version: e.g. /versions/\d+ or :\d+
      // Fail closed with ENCRYPTION_KEY_VERSION_NOT_PINNED if missing or unpinned
      const versionMatch = secretResource.match(/(?:\/versions\/|:)(\d+)$/);
      if (!versionMatch) {
        return {
          key: null,
          status: {
            available: false,
            source: 'missing',
            reason: 'ENCRYPTION_KEY_VERSION_NOT_PINNED',
            keyVersion: 'unpinned',
            keyFormat: 'none',
          },
        };
      }
      const pinnedVersion = versionMatch[1];
      const normName = secretResource.includes(':')
        ? secretResource.replace(/:(\d+)$/, '/versions/$1')
        : secretResource;

      if (this.cachedSecretManagerKey && Date.now() - this.cachedSecretManagerKey.fetchedAt < 5 * 60 * 1000) {
        const parsedCached = this.parseAes256KeyMaterial(this.cachedSecretManagerKey.value);
        if (parsedCached.ok) {
          return {
            key: parsedCached.key,
            status: {
              available: true,
              source: 'secret_manager_api',
              reason: null,
              keyVersion: `sm-api-v${pinnedVersion}`,
              keyFormat: parsedCached.keyFormat,
            },
          };
        }
      }
      try {
        const tokenRes = await fetch(
          'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
          {
            headers: { 'Metadata-Flavor': 'Google' },
            signal: AbortSignal.timeout(2000),
          }
        );
        if (tokenRes.ok) {
          const tokenJson = (await tokenRes.json()) as { access_token?: string };
          if (tokenJson.access_token) {
            const smRes = await fetch(`https://secretmanager.googleapis.com/v1/${normName}:access`, {
              headers: { Authorization: `Bearer ${tokenJson.access_token}` },
              signal: AbortSignal.timeout(3000),
            });
            if (smRes.ok) {
              const smJson = (await smRes.json()) as { payload?: { data?: string } };
              const decoded = smJson?.payload?.data
                ? Buffer.from(smJson.payload.data, 'base64').toString('utf8').trim()
                : '';
              const parsedApi = this.parseAes256KeyMaterial(decoded);
              if (parsedApi.ok) {
                this.cachedSecretManagerKey = {
                  value: decoded,
                  source: 'secret_manager_api',
                  fetchedAt: Date.now(),
                };
                return {
                  key: parsedApi.key,
                  status: {
                    available: true,
                    source: 'secret_manager_api',
                    reason: null,
                    keyVersion: `sm-api-v${pinnedVersion}`,
                    keyFormat: parsedApi.keyFormat,
                  },
                };
              }
              failureReason = parsedApi.reason;
            } else if (smRes.status === 403) {
              const errText = await smRes.text().catch(() => '');
              failureReason = /disabled|not been used/i.test(errText)
                ? 'SECRET_MANAGER_API_DISABLED'
                : 'SECRET_MANAGER_ACCESS_DENIED';
            } else if (smRes.status === 404) {
              failureReason = 'SECRET_MANAGER_NOT_FOUND';
            }
          }
        }
      } catch {
        // Fail closed below
      }
    }

    return {
      key: null,
      status: {
        available: false,
        source: 'missing',
        reason: failureReason || 'ENCRYPTION_KEY_MISSING',
        keyVersion: 'none',
        keyFormat: 'none',
      },
    };
  }

  async getFirestoreHealth(forceProbe: boolean = false): Promise<FirestoreHealthStatus> {
    const targetAdapter = this.adapter;
    const now = Date.now();
    if (forceProbe) {
      this.quotaExceededBackoffUntilMs = 0;
    }
    if (!forceProbe && this.cachedHealth) {
      const ttlMs =
        targetAdapter.kind === 'firestore'
          ? this.cachedHealth.status.available
            ? 30 * 60_000 // 30-minute cache when healthy to preserve Firestore daily free-tier quota
            : this.cachedHealth.status.errorCode === 'QUOTA_EXCEEDED'
            ? 5 * 60_000 // 5-minute backoff on daily quota exhaustion so page loads/polls do not hammer Firestore
            : 15_000 // 15-second retry for transient connectivity/IAM issues
          : 15_000;
      if (now - this.cachedHealth.fetchedAt < ttlMs) {
        return this.cachedHealth.status;
      }
    }
    if (!forceProbe && targetAdapter.kind === 'firestore' && now < this.quotaExceededBackoffUntilMs && this.cachedHealth) {
      return this.cachedHealth.status;
    }
    if (this.healthProbeInFlight) {
      return this.healthProbeInFlight;
    }
    const probePromise = (async () => {
      const status = await targetAdapter.getHealth();
      if (this.adapter === targetAdapter) {
        this.cachedHealth = { status, fetchedAt: Date.now() };
        if (targetAdapter.kind === 'firestore') {
          if (status.available) {
            this.quotaExceededBackoffUntilMs = 0;
          } else if (status.errorCode === 'QUOTA_EXCEEDED') {
            this.quotaExceededBackoffUntilMs = Date.now() + 5 * 60_000;
          }
        }
      }
      return status;
    })().finally(() => {
      if (this.healthProbeInFlight === probePromise) {
        this.healthProbeInFlight = null;
      }
    });
    this.healthProbeInFlight = probePromise;
    return probePromise;
  }

  async isProductionStorageReady(forceProbe: boolean = false): Promise<{
    ready: boolean;
    firestore: FirestoreHealthStatus;
    encryptionKey: EncryptionKeyStatus;
  }> {
    const [firestore, { status: encryptionKey }] = await Promise.all([
      this.getFirestoreHealth(forceProbe),
      this.resolveEncryptionKeyMaterial(),
    ]);
    return {
      ready: firestore.available && encryptionKey.available,
      firestore,
      encryptionKey,
    };
  }

  async readVault(): Promise<
    { ok: true; exists: boolean; data: TerminalVaultData } | { ok: false; errorCode: string; message: string }
  > {
    const targetAdapter = this.adapter;
    const now = Date.now();
    if (
      targetAdapter.kind === 'firestore' &&
      this.cachedVaultDoc &&
      now - this.cachedVaultDoc.fetchedAt < 30 * 60_000
    ) {
      return this.cachedVaultDoc.result;
    }
    if (targetAdapter.kind === 'firestore' && now < this.quotaExceededBackoffUntilMs) {
      if (this.cachedVaultDoc) {
        return this.cachedVaultDoc.result;
      }
      return {
        ok: false,
        errorCode: 'QUOTA_EXCEEDED',
        message: 'Firestore daily usage quota exceeded (backing off retries).',
      };
    }
    if (this.vaultReadInFlight && targetAdapter.kind === 'firestore') {
      return this.vaultReadInFlight;
    }
    const readPromise = (async () => {
      const res = await targetAdapter.getVaultDoc();
      if (targetAdapter.kind === 'firestore' && this.adapter === targetAdapter) {
        if (res.ok) {
          this.cachedVaultDoc = { result: res, fetchedAt: Date.now() };
          this.quotaExceededBackoffUntilMs = 0;
          if (this.cachedHealth?.status.available) {
            this.cachedHealth.fetchedAt = Date.now();
          }
        } else if (res.errorCode === 'QUOTA_EXCEEDED') {
          this.quotaExceededBackoffUntilMs = Date.now() + 5 * 60_000;
          if (this.cachedVaultDoc) {
            return this.cachedVaultDoc.result;
          }
        }
      }
      return res;
    })().finally(() => {
      if (this.vaultReadInFlight === readPromise) {
        this.vaultReadInFlight = null;
      }
    });
    if (targetAdapter.kind === 'firestore') {
      this.vaultReadInFlight = readPromise;
    }
    return readPromise;
  }

  async writeVaultPatch(patch: Partial<TerminalVaultData>): Promise<void> {
    await this.adapter.mergeVaultDoc(patch);
    this.cachedVaultDoc = null;
    if (this.adapter.kind === 'firestore' && this.cachedHealth?.status.available) {
      this.cachedHealth.fetchedAt = Date.now();
    } else {
      this.cachedHealth = null;
    }
  }

  async encryptBrokerCreds(creds: {
    identifier: string;
    password: string;
    apiKey: string;
  }): Promise<{ ok: true; envelope: StoredEncryptedBrokerCreds } | { ok: false; errorCode: string; message: string }> {
    const { key, status } = await this.resolveEncryptionKeyMaterial();
    if (!key || !status.available) {
      return {
        ok: false,
        errorCode: status.reason || 'ENCRYPTION_KEY_MISSING',
        message:
          'Google Secret Manager encryption key (TERMINAL_ENCRYPTION_KEY) is not configured. Fail-closed: refusing to store or encrypt credentials without a persistent encryption key.',
      };
    }
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const plaintext = JSON.stringify({
      identifier: creds.identifier.trim(),
      password: creds.password,
      apiKey: creds.apiKey.trim(),
    });
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
      ok: true,
      envelope: {
        iv: iv.toString('base64'),
        tag: tag.toString('base64'),
        ciphertext: encrypted.toString('base64'),
        keyVersion: status.keyVersion,
      },
    };
  }

  async decryptBrokerCreds(
    enc?: StoredEncryptedBrokerCreds | null
  ): Promise<
    | { ok: true; creds: { identifier: string; password: string; apiKey: string } }
    | { ok: false; errorCode: string; message: string }
  > {
    if (!enc || !enc.iv || !enc.tag || !enc.ciphertext) {
      return { ok: false, errorCode: 'NOT_CONFIGURED', message: 'No encrypted broker credentials stored.' };
    }
    const { key, status } = await this.resolveEncryptionKeyMaterial();
    if (!key || !status.available) {
      return {
        ok: false,
        errorCode: status.reason || 'ENCRYPTION_KEY_MISSING',
        message:
          'Encryption key from Google Secret Manager is missing. Existing encrypted credentials remain preserved and locked.',
      };
    }
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(enc.iv, 'base64'));
      decipher.setAuthTag(Buffer.from(enc.tag, 'base64'));
      const decrypted = Buffer.concat([
        decipher.update(Buffer.from(enc.ciphertext, 'base64')),
        decipher.final(),
      ]).toString('utf8');
      const parsed = JSON.parse(decrypted);
      if (parsed && parsed.identifier && parsed.password && parsed.apiKey) {
        return {
          ok: true,
          creds: {
            identifier: String(parsed.identifier).trim(),
            password: String(parsed.password),
            apiKey: String(parsed.apiKey).trim(),
          },
        };
      }
      return {
        ok: false,
        errorCode: 'DECRYPTION_FAILED',
        message: 'Stored credential payload failed structural verification.',
      };
    } catch {
      return {
        ok: false,
        errorCode: 'DECRYPTION_FAILED',
        message:
          'Unable to decrypt stored Capital.com credentials with the active encryption key. Check Secret Manager key version.',
      };
    }
  }

  async encryptJsonPayload(
    payload: Record<string, unknown>
  ): Promise<{ ok: true; envelope: StoredEncryptedBrokerCreds } | { ok: false; errorCode: string; message: string }> {
    const { key, status } = await this.resolveEncryptionKeyMaterial();
    if (!key || !status.available) {
      return {
        ok: false,
        errorCode: status.reason || 'ENCRYPTION_KEY_MISSING',
        message: 'Encryption key (TERMINAL_ENCRYPTION_KEY) is not configured; skipping encrypted Firestore credential write.',
      };
    }
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const plaintext = JSON.stringify(payload);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
      ok: true,
      envelope: {
        iv: iv.toString('base64'),
        tag: tag.toString('base64'),
        ciphertext: encrypted.toString('base64'),
        keyVersion: status.keyVersion,
      },
    };
  }

  async decryptJsonPayload<T = Record<string, unknown>>(
    enc?: StoredEncryptedBrokerCreds | null
  ): Promise<{ ok: true; payload: T } | { ok: false; errorCode: string; message: string }> {
    if (!enc || !enc.iv || !enc.tag || !enc.ciphertext) {
      return { ok: false, errorCode: 'NOT_CONFIGURED', message: 'No encrypted payload stored.' };
    }
    const { key, status } = await this.resolveEncryptionKeyMaterial();
    if (!key || !status.available) {
      return {
        ok: false,
        errorCode: status.reason || 'ENCRYPTION_KEY_MISSING',
        message: 'Encryption key is unavailable; unable to decrypt stored broker payload.',
      };
    }
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(enc.iv, 'base64'));
      decipher.setAuthTag(Buffer.from(enc.tag, 'base64'));
      const decrypted = Buffer.concat([
        decipher.update(Buffer.from(enc.ciphertext, 'base64')),
        decipher.final(),
      ]).toString('utf8');
      return { ok: true, payload: JSON.parse(decrypted) as T };
    } catch {
      return {
        ok: false,
        errorCode: 'DECRYPTION_FAILED',
        message: 'Unable to decrypt stored broker payload with active encryption key.',
      };
    }
  }

  hashUserPasscode(passcode: string): { salt: string; hash: string } {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
    return { salt, hash: derived };
  }

  async verifyUserPasscode(candidate: string): Promise<{ ok: boolean; reason?: string }> {
    if (!candidate) return { ok: false, reason: 'EMPTY_PASSCODE' };
    const vaultRes = await this.readVault();
    if (!vaultRes.ok) {
      return { ok: false, reason: vaultRes.errorCode };
    }
    const vault = vaultRes.data;
    if (!vault.passcodeSalt || !vault.passcodeHash) {
      return { ok: false, reason: 'PASSCODE_NOT_CONFIGURED' };
    }
    try {
      const derived = crypto.scryptSync(candidate, vault.passcodeSalt, 64);
      const stored = Buffer.from(vault.passcodeHash, 'hex');
      if (derived.length !== stored.length) return { ok: false, reason: 'INVALID_CREDENTIALS' };
      const match = crypto.timingSafeEqual(derived, stored);
      return match ? { ok: true } : { ok: false, reason: 'INVALID_CREDENTIALS' };
    } catch {
      return { ok: false, reason: 'INVALID_CREDENTIALS' };
    }
  }

  /**
   * Stores temporary preview credentials strictly in server RAM encrypted with an ephemeral per-boot AES-256-GCM key.
   * Never persists to disk, Firestore, browser storage, or logs. Automatically discarded on expiry or process restart.
   */
  setEphemeralPreviewBrokerCreds(
    creds: {
      identifier: string;
      password: string;
      apiKey: string;
      preferredAccountId?: string;
    },
    ttlMs: number = 60 * 60 * 1000
  ): { expiresAtMs: number } {
    const now = Date.now();
    const expiresAtMs = now + Math.max(60_000, ttlMs);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.ephemeralPreviewRamKey, iv);
    const plaintext = JSON.stringify({
      identifier: creds.identifier.trim(),
      password: creds.password,
      apiKey: creds.apiKey.trim(),
    });
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    this.ephemeralPreviewBrokerSession = {
      envelope: {
        iv: iv.toString('base64'),
        tag: tag.toString('base64'),
        ciphertext: encrypted.toString('base64'),
        keyVersion: 'ephemeral-ram-v1',
      },
      preferredAccountId: creds.preferredAccountId ? creds.preferredAccountId.trim() : undefined,
      createdAtMs: now,
      expiresAtMs,
    };
    return { expiresAtMs };
  }

  clearEphemeralPreviewBrokerCreds(): void {
    this.ephemeralPreviewBrokerSession = null;
  }

  getEphemeralPreviewBrokerCreds():
    | {
        ok: true;
        creds: { identifier: string; password: string; apiKey: string; preferredAccountId?: string };
        createdAtMs: number;
        expiresAtMs: number;
      }
    | { ok: false } {
    if (!this.ephemeralPreviewBrokerSession) {
      return { ok: false };
    }
    const now = Date.now();
    if (now >= this.ephemeralPreviewBrokerSession.expiresAtMs) {
      this.ephemeralPreviewBrokerSession = null;
      return { ok: false };
    }
    try {
      const { envelope, preferredAccountId, createdAtMs, expiresAtMs } = this.ephemeralPreviewBrokerSession;
      const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        this.ephemeralPreviewRamKey,
        Buffer.from(envelope.iv, 'base64')
      );
      decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
      const decrypted = Buffer.concat([
        decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
        decipher.final(),
      ]).toString('utf8');
      const parsed = JSON.parse(decrypted);
      if (parsed && parsed.identifier && parsed.password && parsed.apiKey) {
        return {
          ok: true,
          creds: {
            identifier: String(parsed.identifier).trim(),
            password: String(parsed.password),
            apiKey: String(parsed.apiKey).trim(),
            preferredAccountId,
          },
          createdAtMs,
          expiresAtMs,
        };
      }
      this.ephemeralPreviewBrokerSession = null;
      return { ok: false };
    } catch {
      this.ephemeralPreviewBrokerSession = null;
      return { ok: false };
    }
  }

  async getEffectiveBrokerCreds(): Promise<{
    identifier: string;
    password: string;
    apiKey: string;
    preferredAccountId?: string;
    expiresAtMs?: number;
    source:
      | 'environment'
      | 'firestore_encrypted_vault'
      | 'ephemeral_preview_memory'
      | 'not_configured'
      | 'locked_unavailable';
    errorCode?: string;
    errorMessage?: string;
  }> {
    const envId = (process.env.CAPITAL_IDENTIFIER || '').trim();
    const envPw = process.env.CAPITAL_PASSWORD || '';
    const envKey = (process.env.CAPITAL_API_KEY || '').trim();
    if (envId && envPw && envKey) {
      return { identifier: envId, password: envPw, apiKey: envKey, source: 'environment' };
    }

    const vaultRes = await this.readVault();
    if (!vaultRes.ok) {
      if (vaultRes.errorCode === 'QUOTA_EXCEEDED' && this.cachedEffectiveBrokerCreds) {
        return {
          ...this.cachedEffectiveBrokerCreds,
          source: 'firestore_encrypted_vault',
        };
      }
      const ephem = this.getEphemeralPreviewBrokerCreds();
      if (ephem.ok) {
        return {
          ...ephem.creds,
          expiresAtMs: ephem.expiresAtMs,
          source: 'ephemeral_preview_memory',
          errorCode: vaultRes.errorCode,
          errorMessage: vaultRes.message,
        };
      }
      return {
        identifier: '',
        password: '',
        apiKey: '',
        source: 'locked_unavailable',
        errorCode: vaultRes.errorCode,
        errorMessage: vaultRes.message,
      };
    }

    if (!vaultRes.data.brokerCreds) {
      this.cachedEffectiveBrokerCreds = null;
      const ephem = this.getEphemeralPreviewBrokerCreds();
      if (ephem.ok) {
        return {
          ...ephem.creds,
          expiresAtMs: ephem.expiresAtMs,
          source: 'ephemeral_preview_memory',
        };
      }
      return { identifier: '', password: '', apiKey: '', source: 'not_configured' };
    }

    const dec = await this.decryptBrokerCreds(vaultRes.data.brokerCreds);
    if (!dec.ok) {
      const ephem = this.getEphemeralPreviewBrokerCreds();
      if (ephem.ok) {
        return {
          ...ephem.creds,
          expiresAtMs: ephem.expiresAtMs,
          source: 'ephemeral_preview_memory',
          errorCode: dec.errorCode,
          errorMessage: dec.message,
        };
      }
      return {
        identifier: '',
        password: '',
        apiKey: '',
        source: 'locked_unavailable',
        errorCode: dec.errorCode,
        errorMessage: dec.message,
      };
    }
    this.cachedEffectiveBrokerCreds = {
      ...dec.creds,
      preferredAccountId: vaultRes.data.preferredAccountId,
    };
    return {
      ...dec.creds,
      preferredAccountId: vaultRes.data.preferredAccountId,
      source: 'firestore_encrypted_vault',
    };
  }

  async isInitialSetupCompleted(): Promise<{ completed: boolean; storageAvailable: boolean; errorCode?: string }> {
    const readiness = await this.isProductionStorageReady(false);
    if (!readiness.firestore.available) {
      // Fail closed: do NOT allow unauthenticated /api/setup/complete when Firestore is unreachable!
      return {
        completed: true,
        storageAvailable: false,
        errorCode: readiness.firestore.errorCode || 'FIRESTORE_UNAVAILABLE',
      };
    }
    const vaultRes = await this.readVault();
    if (!vaultRes.ok) {
      return { completed: true, storageAvailable: false, errorCode: vaultRes.errorCode };
    }
    const hasPasscode = Boolean(vaultRes.data.passcodeSalt && vaultRes.data.passcodeHash);
    const envPassToken = Boolean((process.env.TERMINAL_ACCESS_TOKEN || '').trim());
    const envCreds =
      Boolean((process.env.CAPITAL_IDENTIFIER || '').trim()) &&
      Boolean(process.env.CAPITAL_PASSWORD || '') &&
      Boolean((process.env.CAPITAL_API_KEY || '').trim());
    return {
      completed: hasPasscode || (envPassToken && envCreds),
      storageAvailable: true,
    };
  }

  // ---- Shared Multi-Instance Session & Revocation Operations ----

  async createSession(record: AuthSessionRecord): Promise<void> {
    await this.adapter.setSessionDoc(record.tokenHash, record);
    if (this.adapter.kind === 'firestore') {
      this.cachedSessions.set(record.tokenHash, { session: record, fetchedAt: Date.now() });
    }
  }

  async validateSession(
    tokenHash: string
  ): Promise<
    | { valid: true; session: AuthSessionRecord }
    | { valid: false; reason: 'INVALID_SESSION' | 'SESSION_REVOKED' | 'SESSION_EXPIRED' | 'STORE_UNAVAILABLE' }
  > {
    const now = Date.now();
    const isFirestore = this.adapter.kind === 'firestore';
    if (isFirestore) {
      const cached = this.cachedSessions.get(tokenHash);
      if (cached && now - cached.fetchedAt < 30 * 60_000) {
        const rec = cached.session;
        if (rec.status === 'revoked' || rec.revokedAtMs) {
          this.cachedSessions.delete(tokenHash);
          return { valid: false, reason: 'SESSION_REVOKED' };
        }
        if (rec.status === 'expired' || now >= rec.expiresAtMs) {
          this.cachedSessions.delete(tokenHash);
          await this.adapter.updateSessionDoc(tokenHash, { status: 'expired' }).catch(() => {});
          return { valid: false, reason: 'SESSION_EXPIRED' };
        }
        return { valid: true, session: rec };
      }
    }

    try {
      const rec = await this.adapter.getSessionDoc(tokenHash);
      if (!rec) {
        this.cachedSessions.delete(tokenHash);
        return { valid: false, reason: 'INVALID_SESSION' };
      }
      if (rec.status === 'revoked' || rec.revokedAtMs) {
        this.cachedSessions.delete(tokenHash);
        return { valid: false, reason: 'SESSION_REVOKED' };
      }
      if (rec.status === 'expired' || now >= rec.expiresAtMs) {
        this.cachedSessions.delete(tokenHash);
        if (rec.status !== 'expired') {
          await this.adapter.updateSessionDoc(tokenHash, { status: 'expired' }).catch(() => {});
        }
        return { valid: false, reason: 'SESSION_EXPIRED' };
      }
      const lastSeenIntervalMs = isFirestore ? 30 * 60_000 : 60_000;
      if (now - rec.lastSeenAtMs > lastSeenIntervalMs) {
        rec.lastSeenAtMs = now;
        await this.adapter.updateSessionDoc(tokenHash, { lastSeenAtMs: now }).catch(() => {});
      }
      if (isFirestore) {
        this.cachedSessions.set(tokenHash, { session: rec, fetchedAt: now });
        if (this.cachedSessions.size > 100) {
          const oldestKey = this.cachedSessions.keys().next().value;
          if (oldestKey) this.cachedSessions.delete(oldestKey);
        }
      }
      return { valid: true, session: rec };
    } catch {
      return { valid: false, reason: 'STORE_UNAVAILABLE' };
    }
  }

  async revokeSessionByTokenHash(tokenHash: string): Promise<boolean> {
    this.cachedSessions.delete(tokenHash);
    const now = Date.now();
    const existing = await this.adapter.getSessionDoc(tokenHash);
    if (!existing) {
      await this.adapter.setSessionDoc(tokenHash, {
        sessionId: `rev_${crypto.randomBytes(6).toString('hex')}`,
        tokenHash,
        deviceId: 'unknown',
        platform: 'unknown',
        createdAtMs: now,
        expiresAtMs: now,
        lastSeenAtMs: now,
        revokedAtMs: now,
        status: 'revoked',
      });
      return false;
    }
    await this.adapter.updateSessionDoc(tokenHash, {
      status: 'revoked',
      revokedAtMs: now,
    });
    return true;
  }

  async revokeSessions({
    targetSessionId,
    revokeAll,
  }: {
    targetSessionId?: string;
    revokeAll?: boolean;
  }): Promise<number> {
    const now = Date.now();
    const active = await this.adapter.listActiveSessionDocs(now);
    let count = 0;
    for (const s of active) {
      if (revokeAll || (targetSessionId && s.sessionId === targetSessionId)) {
        this.cachedSessions.delete(s.tokenHash);
        await this.adapter.updateSessionDoc(s.tokenHash, {
          status: 'revoked',
          revokedAtMs: now,
        });
        count += 1;
      }
    }
    if (revokeAll) {
      this.cachedSessions.clear();
    }
    return count;
  }

  async listActiveSessions(): Promise<AuthSessionRecord[]> {
    return this.adapter.listActiveSessionDocs(Date.now());
  }

  // ---- Shared Multi-Instance Brute-Force Attempt Tracking ----

  async getAttempt(clientIpHash: string): Promise<AuthAttemptRecord | null> {
    try {
      return await this.adapter.getAttemptDoc(clientIpHash);
    } catch {
      return null;
    }
  }

  async setAttempt(clientIpHash: string, record: AuthAttemptRecord): Promise<void> {
    await this.adapter.setAttemptDoc(clientIpHash, record).catch(() => {});
  }

  async clearAttempt(clientIpHash: string): Promise<void> {
    await this.adapter.deleteAttemptDoc(clientIpHash).catch(() => {});
  }

  // ---- Distributed Worker Singleton Lease & Fencing Tokens ----

  async getDeploymentAuthority(): Promise<DeploymentAuthorityRecord | null> {
    return this.adapter.getDeploymentAuthority();
  }

  async setDeploymentAuthority(doc: DeploymentAuthorityRecord | null): Promise<void> {
    return this.adapter.setDeploymentAuthority(doc);
  }

  async getWorkerLeaseRecord(): Promise<WorkerLeaseRecord | null> {
    return this.adapter.getWorkerLeaseRecord();
  }

  async updateWorkerLeaseTelemetry(
    workerId: string,
    fields: Partial<WorkerLeaseRecord>,
    expectedFencingToken?: number
  ): Promise<WorkerLeaseTelemetryUpdateResult> {
    return this.adapter.updateWorkerLeaseTelemetry(workerId, fields, expectedFencingToken);
  }

  async acquireOrRenewWorkerLease(
    workerId: string,
    leaseDurationMs: number = 15_000,
    revision: string = process.env.K_REVISION || 'local',
    hostname: string = os.hostname(),
    nowMs: number = Date.now(),
    inFlightMutatingRequests: number = 0
  ): Promise<WorkerLeaseAcquisitionResult> {
    const res = await this.adapter.acquireOrRenewWorkerLease(
      workerId,
      leaseDurationMs,
      revision,
      hostname,
      nowMs,
      inFlightMutatingRequests
    );
    if (this.adapter.kind === 'firestore') {
      if (res.isLeader) {
        this.quotaExceededBackoffUntilMs = 0;
        this.lastKnownActiveLease = {
          workerId,
          fencingToken: res.fencingToken,
          expiresAtMs: res.expiresAtMs,
        };
        if (this.cachedHealth?.status.available) {
          this.cachedHealth.fetchedAt = Date.now();
        }
      } else if (res.reason && res.reason.includes('QUOTA_EXCEEDED')) {
        this.quotaExceededBackoffUntilMs = Date.now() + 5 * 60_000;
        if (this.lastKnownActiveLease && this.lastKnownActiveLease.workerId === workerId) {
          this.lastKnownActiveLease.expiresAtMs = nowMs + leaseDurationMs;
          return {
            acquired: true,
            isLeader: true,
            workerId,
            fencingToken: this.lastKnownActiveLease.fencingToken,
            expiresAtMs: this.lastKnownActiveLease.expiresAtMs,
            reason: 'HEARTBEAT_RENEWED_QUOTA_FALLBACK',
          };
        }
      } else {
        this.lastKnownActiveLease = null;
      }
    }
    return res;
  }

  async releaseWorkerLease(workerId: string, nowMs: number = Date.now()): Promise<boolean> {
    if (this.lastKnownActiveLease?.workerId === workerId) {
      this.lastKnownActiveLease = null;
    }
    return this.adapter.releaseWorkerLease(workerId, nowMs);
  }

  async verifyWorkerLease(
    workerId: string,
    expectedFencingToken: number,
    nowMs: number = Date.now()
  ): Promise<WorkerLeaseVerificationResult> {
    const res = await this.adapter.verifyWorkerLease(workerId, expectedFencingToken, nowMs);
    if (
      !res.valid &&
      this.adapter.kind === 'firestore' &&
      res.reason &&
      res.reason.includes('QUOTA_EXCEEDED') &&
      this.lastKnownActiveLease &&
      this.lastKnownActiveLease.workerId === workerId &&
      this.lastKnownActiveLease.fencingToken === expectedFencingToken &&
      nowMs < this.lastKnownActiveLease.expiresAtMs
    ) {
      return {
        valid: true,
        currentToken: this.lastKnownActiveLease.fencingToken,
        currentLeader: workerId,
        expiresAtMs: this.lastKnownActiveLease.expiresAtMs,
      };
    }
    return res;
  }

  async getExecutionIntent(intentId: string): Promise<ExecutionIntentRecord | null> {
    return this.adapter.getExecutionIntent(intentId);
  }

  async listUnresolvedExecutionIntents(): Promise<ExecutionIntentRecord[]> {
    return this.adapter.listUnresolvedExecutionIntents();
  }

  invalidateRecentIntentsCache(): void {
    this.cachedRecentIntents = null;
  }

  async listRecentExecutionIntents(
    limit: number = 200,
    options?: { bypassCache?: boolean; maxAgeMs?: number }
  ): Promise<ExecutionIntentRecord[]> {
    const targetAdapter = this.adapter;
    const isFirestore = targetAdapter.kind === 'firestore';
    const maxAgeMs = options?.maxAgeMs ?? 10 * 60_000;
    if (
      isFirestore &&
      !options?.bypassCache &&
      this.cachedRecentIntents &&
      this.cachedRecentIntents.limit >= limit &&
      Date.now() - this.cachedRecentIntents.fetchedAt < maxAgeMs
    ) {
      return this.cachedRecentIntents.records.slice(0, limit);
    }
    if (isFirestore && !options?.bypassCache && this.recentIntentsInFlight) {
      const records = await this.recentIntentsInFlight;
      return records.slice(0, limit);
    }
    const fetchPromise = (async () => {
      const records = await targetAdapter.listRecentExecutionIntents(limit);
      if (isFirestore && this.adapter === targetAdapter) {
        this.cachedRecentIntents = { limit, records, fetchedAt: Date.now() };
      }
      return records;
    })().finally(() => {
      if (this.recentIntentsInFlight === fetchPromise) {
        this.recentIntentsInFlight = null;
      }
    });
    if (isFirestore && !options?.bypassCache) {
      this.recentIntentsInFlight = fetchPromise;
    }
    return fetchPromise;
  }

  async saveExecutionIntent(intent: ExecutionIntentRecord): Promise<void> {
    this.cachedRecentIntents = null;
    return this.adapter.saveExecutionIntent(intent);
  }

  async claimExecutionIntent(
    params: ClaimExecutionIntentParams,
    nowMs: number = Date.now()
  ): Promise<ClaimExecutionIntentResult> {
    this.cachedRecentIntents = null;
    return this.adapter.claimExecutionIntent(params, nowMs);
  }

  async updateExecutionIntentStatus(
    intentId: string,
    status: ExecutionIntentStatus,
    metadata?: Partial<ExecutionIntentRecord>
  ): Promise<void> {
    this.cachedRecentIntents = null;
    return this.adapter.updateExecutionIntentStatus(intentId, status, metadata);
  }

  async getDurableTradingState(): Promise<
    { ok: true; exists: boolean; data: DurableTradingStateRecord | null } | { ok: false; errorCode: string; message: string }
  > {
    if (this.adapter.kind === 'firestore' && Date.now() < this.quotaExceededBackoffUntilMs) {
      if (this.cachedDurableTradingState) {
        return this.cachedDurableTradingState;
      }
      return {
        ok: false,
        errorCode: 'QUOTA_EXCEEDED',
        message: 'Firestore daily usage quota exceeded (backing off retries).',
      };
    }
    const res = await this.adapter.getDurableTradingState();
    if (this.adapter.kind === 'firestore') {
      if (res.ok) {
        this.cachedDurableTradingState = res;
        this.quotaExceededBackoffUntilMs = 0;
        if (this.cachedHealth?.status.available) {
          this.cachedHealth.fetchedAt = Date.now();
        }
      } else if (res.errorCode === 'QUOTA_EXCEEDED') {
        this.quotaExceededBackoffUntilMs = Date.now() + 5 * 60_000;
        if (this.cachedDurableTradingState) {
          return this.cachedDurableTradingState;
        }
      }
    }
    return res;
  }

  async saveDurableTradingState(
    state: DurableTradingStateRecord,
    options?: {
      fencingToken?: number;
      workerId?: string;
      allowOperatorRecoveryWithoutLease?: boolean;
    }
  ): Promise<{ ok: true; record: DurableTradingStateRecord } | { ok: false; reason: string }> {
    const res = await this.adapter.saveDurableTradingState(state, options);
    if (res.ok && this.adapter.kind === 'firestore') {
      this.cachedDurableTradingState = { ok: true, exists: true, data: res.record };
      if (this.cachedHealth?.status.available) {
        this.cachedHealth.fetchedAt = Date.now();
      }
    }
    return res;
  }

  async patchOperatorSymbolConfigs(params: {
    symbolConfigs: Record<string, any>;
    modeVersions?: Record<string, number>;
  }): Promise<{ ok: true } | { ok: false; reason: string }> {
    const res = await this.adapter.patchOperatorSymbolConfigs(params);
    if (res.ok && this.adapter.kind === 'firestore' && this.cachedHealth?.status.available) {
      this.cachedHealth.fetchedAt = Date.now();
    }
    return res;
  }

  async appendOperatorAuditLog(entry: OperatorAuditLogRecord): Promise<void> {
    return this.adapter.appendOperatorAuditLog(entry);
  }

  async getOperatorAuditLogById(auditId: string): Promise<OperatorAuditLogRecord | null> {
    return this.adapter.getOperatorAuditLogById(auditId);
  }

  async listOperatorAuditLogs(limit: number = 100): Promise<OperatorAuditLogRecord[]> {
    return this.adapter.listOperatorAuditLogs(limit);
  }

  async listAllOperatorAuditLogs(): Promise<OperatorAuditLogRecord[]> {
    return this.adapter.listAllOperatorAuditLogs();
  }

  async getSafetyControlState(): Promise<
    { ok: true; exists: boolean; data: SafetyControlStateRecord | null } | { ok: false; errorCode: string; message: string }
  > {
    if (this.adapter.kind === 'firestore' && Date.now() < this.quotaExceededBackoffUntilMs) {
      if (this.cachedSafetyControlState) {
        return this.cachedSafetyControlState;
      }
      return {
        ok: false,
        errorCode: 'QUOTA_EXCEEDED',
        message: 'Firestore daily usage quota exceeded (backing off retries).',
      };
    }
    const res = await this.adapter.getSafetyControlState();
    if (this.adapter.kind === 'firestore') {
      if (res.ok) {
        this.cachedSafetyControlState = res;
        this.quotaExceededBackoffUntilMs = 0;
        if (this.cachedHealth?.status.available) {
          this.cachedHealth.fetchedAt = Date.now();
        }
      } else if (res.errorCode === 'QUOTA_EXCEEDED') {
        this.quotaExceededBackoffUntilMs = Date.now() + 5 * 60_000;
        if (this.cachedSafetyControlState) {
          return this.cachedSafetyControlState;
        }
      }
    }
    return res;
  }

  async saveSafetyControlState(
    state: SafetyControlStateRecord
  ): Promise<{ ok: true; record: SafetyControlStateRecord } | { ok: false; reason: string }> {
    const res = await this.adapter.saveSafetyControlState(state);
    if (res.ok && this.adapter.kind === 'firestore') {
      this.cachedSafetyControlState = { ok: true, exists: true, data: res.record };
      if (this.cachedHealth?.status.available) {
        this.cachedHealth.fetchedAt = Date.now();
      }
    }
    return res;
  }

  async resolveExecutionIntentTransactionally(params: {
    intentId: string;
    resolution: 'CONFIRMED' | 'REJECTED';
    brokerDealId?: string | null;
    operatorId: string;
    notes: string;
    nowMs?: number;
  }): Promise<{
    ok: boolean;
    statusCode: number;
    idempotentReplay?: boolean;
    reason?: string;
    intent?: ExecutionIntentRecord | null;
  }> {
    this.cachedRecentIntents = null;
    return this.adapter.resolveExecutionIntentTransactionally({
      ...params,
      nowMs: params.nowMs ?? Date.now(),
    });
  }

  async completeOrphanedLeaseRecoveryTransactionally(params: {
    operatorId: string;
    resolutionNotes: string;
    nowMs?: number;
  }): Promise<{
    ok: boolean;
    statusCode: number;
    idempotentReplay?: boolean;
    reason?: string;
    leaseRecord?: WorkerLeaseRecord | null;
  }> {
    return this.adapter.completeOrphanedLeaseRecoveryTransactionally({
      ...params,
      nowMs: params.nowMs ?? Date.now(),
    });
  }

  setAdapterForTesting(testAdapter: BackingStoreAdapter): void {
    (this as any).adapter = testAdapter;
  }
}


