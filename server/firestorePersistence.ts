import fs from 'node:fs';
import path from 'node:path';
import {
  initializeApp,
  getApps,
  applicationDefault,
  cert,
  App as FirebaseAdminApp,
} from 'firebase-admin/app';
import { getFirestore, Firestore } from 'firebase-admin/firestore';
import type { StoredEncryptedBrokerCreds } from '../vaultStore';

const PRODUCTION_FIRESTORE_DB_ID = 'ai-studio-capitalcomrenkoa-51c13232-27aa-45fd-b7c0-88b3ace1042e';
const USERS_STATE_COLLECTION = 'youtra_users_state';
const USERS_STATE_DOC_ID = 'primary';
const BROKER_ACCOUNTS_COLLECTION = 'youtra_broker_accounts';
const OPERATOR_PREFS_COLLECTION = 'youtra_operator_prefs';
const OPERATOR_PREFS_DOC_ID = 'primary';
const SUBSCRIPTION_PAYMENTS_COLLECTION = 'youtra_subscription_payments';

export type SupportedBrokerType = 'CAPITAL_COM' | 'EXNESS' | 'DHAN';

export interface PersistedOperatorPrefsDoc {
  symbolConfigs: Record<string, any>;
  modeVersions: Record<string, number>;
  protectionSettings?: Record<string, any> | null;
  customInstruments?: Record<string, any>;
  consumedSignalKeys?: Record<string, string | null>;
  completedWaveDir?: Record<string, number | null>;
  modeSwitchAnchorSignalKey?: Record<string, string | null>;
  autoDealRegistry?: Record<string, any>;
  waveStates?: Record<string, any>;
  manualWaveStates?: Record<string, any>;
  manualStrategyDealRegistry?: Record<string, any>;
  updatedAtMs: number;
  updatedAt: string;
  updatedByRevision?: string;
}

export interface PersistedBrokerAccountDoc {
  id: string;
  brokerType: SupportedBrokerType;
  name: string;
  role: 'ADMIN' | 'MEMBER';
  ownerUserId: string | null;
  accountId: string;
  currency: string;
  discoveryBaseUrl?: string;
  accessPoint?: string;
  dhanProductType?: 'INTRADAY' | 'CNC' | 'MARGIN';
  dhanTokenExpiresAt?: string | null;
  copyTradingEnabled: boolean;
  manuallyDisconnected?: boolean;
  lotMultiplier: number;
  symbols: string[];
  encryptedCreds: StoredEncryptedBrokerCreds | null;
  updatedAt: string;
  updatedByRevision: string;
}

export interface PersistenceHealthSnapshot {
  enabled: boolean;
  firestoreConnected: boolean;
  projectId: string | null;
  databaseId: string | null;
  usersHydrated: boolean;
  brokerAccountsHydrated: boolean;
  lastError: string | null;
  lastSyncAt: string | null;
}

let cachedDb: Firestore | null = null;
let initAttempted = false;
let resolvedProjectId: string | null = null;
let resolvedDatabaseId: string | null = null;
let lastFirestoreError: string | null = null;
let lastFirestoreSyncAt: string | null = null;
let usersHydratedFlag = false;
let brokerAccountsHydratedFlag = false;
let firestoreConnectedFlag = false;

function loadFirebaseConfig(): { projectId: string; firestoreDatabaseId: string } | null {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(cfgPath)) return null;
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    const projectId = String(raw?.projectId || '').trim();
    const firestoreDatabaseId = String(raw?.firestoreDatabaseId || '').trim();
    if (!projectId || projectId === 'remixed-project-id') return null;
    return { projectId, firestoreDatabaseId };
  } catch {
    return null;
  }
}

function parseServiceAccountEnv(): Record<string, any> | null {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;
  try {
    const decoded = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    const obj = JSON.parse(decoded);
    if (obj?.project_id && obj?.private_key && obj?.client_email) return obj;
  } catch {
    // ignore malformed env
  }
  return null;
}

function stripUndefinedDeep<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map(item => stripUndefinedDeep(item)).filter(item => item !== undefined) as unknown as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value as Record<string, any>)) {
      if (v === undefined) continue;
      out[k] = stripUndefinedDeep(v);
    }
    return out as T;
  }
  return value;
}

function getPersistenceFirestoreDb(): Firestore | null {
  if (initAttempted) return cachedDb;
  initAttempted = true;

  const cfg = loadFirebaseConfig();
  if (!cfg) {
    lastFirestoreError = 'firebase-applet-config.json missing';
    return null;
  }

  const effectiveDbId = (process.env.CANDIDATE_FIRESTORE_DATABASE_ID || cfg.firestoreDatabaseId || '(default)').trim();
  resolvedProjectId = cfg.projectId;
  resolvedDatabaseId = effectiveDbId;

  // Candidate mode must never access production Firestore
  if (process.env.CANDIDATE_VERIFICATION_MODE === 'true' && effectiveDbId === PRODUCTION_FIRESTORE_DB_ID) {
    lastFirestoreError = 'Candidate verification mode blocked from production Firestore';
    return null;
  }

  try {
    const appName = `youtra_persistence_${cfg.projectId}_${effectiveDbId}`;
    let app: FirebaseAdminApp;
    const existing = getApps().find(a => a.name === appName);
    if (existing) {
      app = existing;
    } else {
      const sa = parseServiceAccountEnv();
      app = initializeApp(
        {
          credential: sa ? cert(sa as any) : applicationDefault(),
          projectId: cfg.projectId,
        },
        appName
      );
    }

    cachedDb = effectiveDbId && effectiveDbId !== '(default)' ? getFirestore(app, effectiveDbId) : getFirestore(app);
    try {
      cachedDb.settings({ ignoreUndefinedProperties: true });
    } catch {
      // Ignore if Firestore settings were already initialized on this instance
    }
    return cachedDb;
  } catch (err: any) {
    lastFirestoreError = err?.message || 'Could not initialize Firestore persistence';
    return null;
  }
}

export function getPersistenceHealth(): PersistenceHealthSnapshot {
  getPersistenceFirestoreDb();
  return {
    enabled: Boolean(cachedDb),
    firestoreConnected: firestoreConnectedFlag,
    projectId: resolvedProjectId,
    databaseId: resolvedDatabaseId,
    usersHydrated: usersHydratedFlag,
    brokerAccountsHydrated: brokerAccountsHydratedFlag,
    lastError: lastFirestoreError,
    lastSyncAt: lastFirestoreSyncAt,
  };
}

/**
 * RAM-first startup hydration for users, subscriptions, and active sessions.
 * Non-blocking 4-second timeout so server startup & live trading are never delayed.
 */
export async function loadUsersStateFromFirestore<T = Record<string, any>>(): Promise<T | null> {
  const db = getPersistenceFirestoreDb();
  if (!db) return null;
  try {
    const snap = await Promise.race([
      db.collection(USERS_STATE_COLLECTION).doc(USERS_STATE_DOC_ID).get(),
      new Promise<null>(resolve => setTimeout(() => resolve(null), 8000)),
    ]);
    if (!snap) {
      lastFirestoreError = 'Users hydration timed out (falling back to local state)';
      return null;
    }
    firestoreConnectedFlag = true;
    usersHydratedFlag = true;
    lastFirestoreError = null;
    lastFirestoreSyncAt = new Date().toISOString();
    if (!snap.exists) return null;
    return (snap.data() || null) as T | null;
  } catch (err: any) {
    lastFirestoreError = err?.message || 'Users Firestore read unavailable';
    return null;
  }
}

let pendingUsersPayload: Record<string, any> | null = null;
let usersFlushTimer: ReturnType<typeof setTimeout> | null = null;

async function flushPendingUsersStateToFirestore(db: Firestore, payload: Record<string, any>): Promise<void> {
  try {
    await db
      .collection(USERS_STATE_COLLECTION)
      .doc(USERS_STATE_DOC_ID)
      .set(
        stripUndefinedDeep({
          ...payload,
          updatedByRevision: process.env.K_REVISION || 'node-server',
        }),
        { merge: true }
      );
    firestoreConnectedFlag = true;
    lastFirestoreError = null;
    lastFirestoreSyncAt = new Date().toISOString();
  } catch (err: any) {
    lastFirestoreError = err?.message || 'Users Firestore background write skipped';
  }
}

/**
 * Async write-behind persistence for users/subscriptions.
 * Coalesces rapid updates (500ms) or flushes immediately when `immediate: true` is passed.
 */
export function scheduleUsersStateFirestoreWrite(
  payload: Record<string, any>,
  options?: { immediate?: boolean }
): void {
  const db = getPersistenceFirestoreDb();
  if (!db) return;
  pendingUsersPayload = payload;
  if (options?.immediate) {
    if (usersFlushTimer) {
      clearTimeout(usersFlushTimer);
      usersFlushTimer = null;
    }
    const toWrite = pendingUsersPayload;
    pendingUsersPayload = null;
    if (toWrite) {
      void flushPendingUsersStateToFirestore(db, toWrite);
    }
    return;
  }
  if (usersFlushTimer) return;
  usersFlushTimer = setTimeout(async () => {
    usersFlushTimer = null;
    const toWrite = pendingUsersPayload;
    pendingUsersPayload = null;
    if (!toWrite) return;
    await flushPendingUsersStateToFirestore(db, toWrite);
  }, 500);
}

/**
 * Loads all encrypted multi-broker account documents from Firestore on startup.
 */
export async function loadBrokerAccountsFromFirestore(): Promise<PersistedBrokerAccountDoc[]> {
  const db = getPersistenceFirestoreDb();
  if (!db) return [];
  try {
    const snap = await Promise.race([
      db.collection(BROKER_ACCOUNTS_COLLECTION).get(),
      new Promise<null>(resolve => setTimeout(() => resolve(null), 8000)),
    ]);
    if (!snap) {
      lastFirestoreError = 'Broker accounts hydration timed out';
      return [];
    }
    firestoreConnectedFlag = true;
    brokerAccountsHydratedFlag = true;
    lastFirestoreError = null;
    lastFirestoreSyncAt = new Date().toISOString();
    return snap.docs.map(d => d.data() as PersistedBrokerAccountDoc);
  } catch (err: any) {
    lastFirestoreError = err?.message || 'Broker accounts Firestore read unavailable';
    return [];
  }
}

/**
 * Saves a single encrypted multi-broker account document to Firestore and awaits completion.
 * NEVER stores plaintext credentials (caller passes AES-256-GCM encryptedCreds envelope).
 */
export async function saveBrokerAccountToFirestoreNow(doc: PersistedBrokerAccountDoc): Promise<boolean> {
  const db = getPersistenceFirestoreDb();
  if (!db) return false;
  if (!doc.id || !/^[a-zA-Z0-9_-]{2,80}$/.test(doc.id)) return false;
  try {
    const cleanDoc = stripUndefinedDeep({
      ...doc,
      updatedAt: new Date().toISOString(),
      updatedByRevision: process.env.K_REVISION || 'node-server',
    });
    await db.collection(BROKER_ACCOUNTS_COLLECTION).doc(doc.id).set(cleanDoc, { merge: true });
    firestoreConnectedFlag = true;
    lastFirestoreError = null;
    lastFirestoreSyncAt = new Date().toISOString();
    return true;
  } catch (err: any) {
    lastFirestoreError = err?.message || 'Broker account Firestore write skipped';
    console.warn(`[BrokerPersistence] Failed to save broker account ${doc.id} to Firestore:`, lastFirestoreError);
    return false;
  }
}

export function saveBrokerAccountToFirestoreAsync(doc: PersistedBrokerAccountDoc): void {
  void saveBrokerAccountToFirestoreNow(doc);
}

export function deleteBrokerAccountFromFirestoreAsync(portfolioId: string): void {
  const db = getPersistenceFirestoreDb();
  if (!db) return;
  if (!portfolioId || !/^[a-zA-Z0-9_-]{2,80}$/.test(portfolioId)) return;
  void db
    .collection(BROKER_ACCOUNTS_COLLECTION)
    .doc(portfolioId)
    .delete()
    .then(() => {
      lastFirestoreSyncAt = new Date().toISOString();
    })
    .catch((err: any) => {
      lastFirestoreError = err?.message || 'Broker account Firestore delete skipped';
    });
}

/**
 * Loads authoritative per-symbol AUTO/MANUAL modes, lot sizes, and protection settings from Firestore.
 * Works seamlessly even in STANDALONE_DIRECT_MODE so user preferences always survive redeploys/restarts.
 */
export async function loadOperatorPrefsFromFirestore(): Promise<PersistedOperatorPrefsDoc | null> {
  const db = getPersistenceFirestoreDb();
  if (!db) return null;
  try {
    const snap = await Promise.race([
      db.collection(OPERATOR_PREFS_COLLECTION).doc(OPERATOR_PREFS_DOC_ID).get(),
      new Promise<null>(resolve => setTimeout(() => resolve(null), 8000)),
    ]);
    if (!snap) {
      lastFirestoreError = 'Operator prefs hydration timed out';
      return null;
    }
    firestoreConnectedFlag = true;
    lastFirestoreError = null;
    lastFirestoreSyncAt = new Date().toISOString();
    if (!snap.exists) return null;
    return (snap.data() || null) as PersistedOperatorPrefsDoc | null;
  } catch (err: any) {
    lastFirestoreError = err?.message || 'Operator prefs Firestore read unavailable';
    return null;
  }
}

let pendingOperatorPrefsPayload: PersistedOperatorPrefsDoc | null = null;
let operatorPrefsFlushTimer: ReturnType<typeof setTimeout> | null = null;

async function flushOperatorPrefsPayload(db: Firestore, toWrite: PersistedOperatorPrefsDoc): Promise<boolean> {
  try {
    await db
      .collection(OPERATOR_PREFS_COLLECTION)
      .doc(OPERATOR_PREFS_DOC_ID)
      .set(
        stripUndefinedDeep({
          symbolConfigs: toWrite.symbolConfigs || {},
          modeVersions: toWrite.modeVersions || {},
          protectionSettings: toWrite.protectionSettings || null,
          customInstruments: toWrite.customInstruments || {},
          ...(toWrite.consumedSignalKeys ? { consumedSignalKeys: toWrite.consumedSignalKeys } : {}),
          ...(toWrite.completedWaveDir ? { completedWaveDir: toWrite.completedWaveDir } : {}),
          ...(toWrite.modeSwitchAnchorSignalKey ? { modeSwitchAnchorSignalKey: toWrite.modeSwitchAnchorSignalKey } : {}),
          ...(toWrite.autoDealRegistry ? { autoDealRegistry: toWrite.autoDealRegistry } : {}),
          ...(toWrite.waveStates ? { waveStates: toWrite.waveStates } : {}),
          ...(toWrite.manualWaveStates ? { manualWaveStates: toWrite.manualWaveStates } : {}),
          ...(toWrite.manualStrategyDealRegistry ? { manualStrategyDealRegistry: toWrite.manualStrategyDealRegistry } : {}),
          updatedAtMs: toWrite.updatedAtMs || Date.now(),
          updatedAt: new Date().toISOString(),
          updatedByRevision: process.env.K_REVISION || 'node-server',
        })
      );
    firestoreConnectedFlag = true;
    lastFirestoreError = null;
    lastFirestoreSyncAt = new Date().toISOString();
    return true;
  } catch (err: any) {
    lastFirestoreError = err?.message || 'Operator prefs Firestore write skipped';
    return false;
  }
}

/**
 * Coalesced async write-behind persistence for operator symbol configs (AUTO/MANUAL, lot sizes),
 * custom instruments, and protection settings. Flushes immediately when `options.immediate` is true.
 */
export function saveOperatorPrefsToFirestoreAsync(
  payload: PersistedOperatorPrefsDoc,
  options?: { immediate?: boolean }
): Promise<boolean> | void {
  const db = getPersistenceFirestoreDb();
  if (!db) return options?.immediate ? Promise.resolve(false) : undefined;
  pendingOperatorPrefsPayload = payload;
  if (options?.immediate) {
    if (operatorPrefsFlushTimer) {
      clearTimeout(operatorPrefsFlushTimer);
      operatorPrefsFlushTimer = null;
    }
    const toWrite = pendingOperatorPrefsPayload;
    pendingOperatorPrefsPayload = null;
    return toWrite ? flushOperatorPrefsPayload(db, toWrite) : Promise.resolve(false);
  }
  if (operatorPrefsFlushTimer) return;
  operatorPrefsFlushTimer = setTimeout(async () => {
    operatorPrefsFlushTimer = null;
    const toWrite = pendingOperatorPrefsPayload;
    pendingOperatorPrefsPayload = null;
    if (!toWrite) return;
    await flushOperatorPrefsPayload(db, toWrite);
  }, 300);
}

/**
 * Loads all subscriber bank-transfer payment receipts from Firestore on startup.
 */
export async function loadSubscriptionPaymentsFromFirestore<T = Record<string, any>>(): Promise<T[]> {
  const db = getPersistenceFirestoreDb();
  if (!db) return [];
  try {
    const snap = await Promise.race([
      db.collection(SUBSCRIPTION_PAYMENTS_COLLECTION).get(),
      new Promise<null>(resolve => setTimeout(() => resolve(null), 8000)),
    ]);
    if (!snap) {
      lastFirestoreError = 'Subscription payments hydration timed out';
      return [];
    }
    firestoreConnectedFlag = true;
    lastFirestoreError = null;
    lastFirestoreSyncAt = new Date().toISOString();
    return snap.docs.map(d => d.data() as T);
  } catch (err: any) {
    lastFirestoreError = err?.message || 'Subscription payments Firestore read unavailable';
    return [];
  }
}

/**
 * Async write-behind save for a single subscriber payment receipt document.
 */
export function saveSubscriptionPaymentToFirestoreAsync(doc: Record<string, any>): void {
  const db = getPersistenceFirestoreDb();
  if (!db) return;
  const id = String(doc?.id || '').trim();
  if (!id || !/^[a-zA-Z0-9_-]{3,80}$/.test(id)) return;
  void db
    .collection(SUBSCRIPTION_PAYMENTS_COLLECTION)
    .doc(id)
    .set(
      stripUndefinedDeep({
        ...doc,
        updatedByRevision: process.env.K_REVISION || 'node-server',
      }),
      { merge: true }
    )
    .then(() => {
      firestoreConnectedFlag = true;
      lastFirestoreError = null;
      lastFirestoreSyncAt = new Date().toISOString();
    })
    .catch((err: any) => {
      lastFirestoreError = err?.message || 'Subscription payment Firestore write skipped';
    });
}


