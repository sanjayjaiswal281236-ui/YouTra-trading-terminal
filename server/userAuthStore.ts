import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express, { Request, Response, NextFunction, Router } from 'express';
import {
  initializeApp as initializeFirebaseAdminApp,
  getApps as getFirebaseAdminApps,
  App as FirebaseAdminApp,
} from 'firebase-admin/app';
import { getAuth as getFirebaseAdminAuth } from 'firebase-admin/auth';
import {
  loadUsersStateFromFirestore,
  scheduleUsersStateFirestoreWrite,
} from './firestorePersistence';
import {
  loadPaymentStore,
  hydratePaymentStoreFromFirestore,
  validateScreenshotDataUrl,
  createPaymentSubmission,
  getPaymentsForUser,
  getAllPaymentsSummaries,
  getPaymentById,
  getUserPaymentOverviewMap,
  markPaymentReviewed,
  SubscriptionPaymentSummary,
} from './paymentStore';

export type AppUserRole = 'admin' | 'user';
export type StoredUserStatus = 'trial' | 'active' | 'deactivated';
export type EffectiveUserStatus = 'admin' | 'trial' | 'active' | 'expired' | 'deactivated';

export interface AppUserRecord {
  id: string;
  fullName: string;
  email: string;
  mobile: string;
  role: AppUserRole;
  status: StoredUserStatus;
  passwordHash: string | null; // format: scrypt$<saltHex>$<hashHex>
  pinHash: string | null; // format: scrypt$<saltHex>$<hashHex>
  createdAtMs: number;
  lastLoginAtMs: number | null;
  trialEndsAtMs: number | null;
  subscriptionStartedAtMs: number | null;
  expiresAtMs: number | null; // null for admin (lifetime)
  lastPaymentConfirmedAtMs: number | null;
  linkedPortfolioId: string | null;
  brokerName: string | null;
  weekendTimerEnabled?: boolean;
}

export interface UserSessionRecord {
  sessionId: string;
  userId: string;
  tokenHash: string;
  createdAtMs: number;
  expiresAtMs: number;
  lastSeenAtMs: number;
  userAgent: string;
}

export interface BankTransferDetails {
  accountHolderName: string;
  bankName: string;
  accountNumber: string;
  ibanOrRouting: string;
  swiftOrIfsc: string;
  currency: string;
  paymentNote: string;
  updatedAt?: string | null;
}

export interface SubscriptionSettings {
  monthlyFeeUsd: number;
  trialDays: number;
  subscriptionDays: number;
  adminContactEmail: string;
  renewalInstructions: string;
  bankTransfer: BankTransferDetails;
}

export interface PublicAppUser {
  id: string;
  fullName: string;
  email: string;
  mobile: string;
  role: AppUserRole;
  status: EffectiveUserStatus;
  rawStatus: StoredUserStatus;
  hasPin: boolean;
  isLocked: boolean;
  lockReason: 'EXPIRED' | 'DEACTIVATED' | null;
  createdAt: string;
  lastLoginAt: string | null;
  trialEndsAt: string | null;
  subscriptionStartedAt: string | null;
  expiresAt: string | null;
  expiresAtMs: number | null;
  remainingMs: number | null;
  lastPaymentConfirmedAt: string | null;
  linkedPortfolioId: string | null;
  weekendTimerEnabled: boolean;
}

export interface BrokerSnapshotForUser {
  id: string;
  name: string;
  brokerType?: 'CAPITAL_COM' | 'EXNESS' | 'DHAN';
  ownerUserId?: string | null;
  role?: string;
  accountRole?: string;
  connected: boolean;
  balance: number;
  equity: number;
  availableMargin: number;
  unrealizedPnl: number;
  realizedPnl: number;
  totalPnl: number;
  accountName?: string | null;
  currency?: string;
  copyTradingEnabled?: boolean;
}

export interface AdminUserView extends PublicAppUser {
  brokerConnected: boolean;
  brokerLabel: string;
  brokerAccountName: string | null;
  availableBalance: number;
  equity: number;
  pnl: number;
  unrealizedPnl: number;
  realizedPnl: number;
  latestPayment: SubscriptionPaymentSummary | null;
  pendingPaymentsCount: number;
  approvedPaymentsCount: number;
  totalPaymentsCount: number;
  recentPayments: SubscriptionPaymentSummary[];
}

interface PersistedUserStoreState {
  version: number;
  users: AppUserRecord[];
  sessions: UserSessionRecord[];
  settings: SubscriptionSettings;
  updatedAt: string;
}

const USERS_STATE_FILE = path.resolve(process.cwd(), 'youtra_users_state.json');
const USER_SESSION_COOKIE = 'youtra_pro_user_session';
const SESSION_TTL_MS = 365 * 24 * 60 * 60 * 1000; // 365 days sliding (persistent until sign out)
const DAY_MS = 24 * 60 * 60 * 1000;
const PRIMARY_ADMIN_EMAIL = (process.env.YOUTRA_ADMIN_EMAIL || 'sanjayjaiswal281236@gmail.com')
  .trim()
  .toLowerCase();

const DEFAULT_BANK_TRANSFER: BankTransferDetails = {
  accountHolderName: 'Sanjay Jaiswal',
  bankName: '',
  accountNumber: '',
  ibanOrRouting: '',
  swiftOrIfsc: '',
  currency: 'USD',
  paymentNote:
    'Transfer the monthly subscription amount to the predefined bank account above, include your registered email in the transfer reference, and attach your payment receipt screenshot below.',
  updatedAt: null,
};

const DEFAULT_SETTINGS: SubscriptionSettings = {
  monthlyFeeUsd: 49,
  trialDays: 3,
  subscriptionDays: 30,
  adminContactEmail: PRIMARY_ADMIN_EMAIL,
  renewalInstructions:
    'Transfer your monthly subscription via Bank Transfer below and attach your payment screenshot. Your account unlocks immediately for 30 days once confirmed by Admin.',
  bankTransfer: { ...DEFAULT_BANK_TRANSFER },
};

function mergeSettings(raw?: Partial<SubscriptionSettings> | null): SubscriptionSettings {
  const safe = raw && typeof raw === 'object' ? raw : {};
  const bt = safe.bankTransfer && typeof safe.bankTransfer === 'object' ? safe.bankTransfer : {};
  return {
    ...DEFAULT_SETTINGS,
    ...safe,
    monthlyFeeUsd:
      Number(safe.monthlyFeeUsd) > 0 ? Number(safe.monthlyFeeUsd) : DEFAULT_SETTINGS.monthlyFeeUsd,
    trialDays: Number(safe.trialDays) > 0 ? Number(safe.trialDays) : DEFAULT_SETTINGS.trialDays,
    subscriptionDays:
      Number(safe.subscriptionDays) > 0
        ? Number(safe.subscriptionDays)
        : DEFAULT_SETTINGS.subscriptionDays,
    bankTransfer: {
      ...DEFAULT_BANK_TRANSFER,
      ...bt,
    },
  };
}

interface RateLimitEntry {
  count: number;
  windowStartMs: number;
  lockedUntilMs: number;
}

const loginRateLimit = new Map<string, RateLimitEntry>();

let usersList: AppUserRecord[] = [];
let sessionsList: UserSessionRecord[] = [];
let subscriptionSettings: SubscriptionSettings = { ...DEFAULT_SETTINGS };
let storeLoaded = false;
let remoteStoreHydrated = false;
let googleTokenVerifierApp: FirebaseAdminApp | null = null;

function getFirebaseProjectId(): string | null {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      const pid = String(parsed?.projectId || '').trim();
      if (pid && pid !== 'remixed-project-id') {
        return pid;
      }
    }
  } catch {
    // Fallback to environment variable
  }
  const envPid = String(process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || '').trim();
  return envPid || null;
}

function getGoogleTokenVerifierApp(): FirebaseAdminApp | null {
  if (googleTokenVerifierApp) return googleTokenVerifierApp;
  const projectId = getFirebaseProjectId();
  if (!projectId) return null;
  const appName = 'youtra-google-id-token-verifier';
  const existing = getFirebaseAdminApps().find(a => a.name === appName);
  googleTokenVerifierApp = existing || initializeFirebaseAdminApp({ projectId }, appName);
  return googleTokenVerifierApp;
}

function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function hashSecret(secret: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifySecret(secret: string, storedHash: string | null): boolean {
  if (!secret || !storedHash) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derivedBuf = crypto.scryptSync(secret, salt, 64);
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    if (derivedBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derivedBuf, expectedBuf);
  } catch {
    return false;
  }
}

function timingSafeStringEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function normalizeEmail(raw: unknown): string {
  return String(raw || '').trim().toLowerCase();
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 160;
}

function sanitizeMobile(raw: unknown): string {
  return String(raw || '')
    .trim()
    .replace(/[^\d+\-\s()]/g, '')
    .slice(0, 28);
}

function sanitizeName(raw: unknown): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 80);
}

function isValidPin(pin: string): boolean {
  return /^\d{4,6}$/.test(pin);
}

function persistStore(skipFirestoreWrite = false, immediateFirestore = false): void {
  const now = Date.now();
  // Prune expired sessions on save
  sessionsList = sessionsList.filter(s => s.expiresAtMs > now);
  const payload: PersistedUserStoreState = {
    version: 1,
    users: usersList,
    sessions: sessionsList,
    settings: subscriptionSettings,
    updatedAt: new Date().toISOString(),
  };
  try {
    const tmpFile = `${USERS_STATE_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpFile, USERS_STATE_FILE);
  } catch (err) {
    console.error('[UserAuthStore] Failed to persist user state to local file:', err);
  }
  if (!skipFirestoreWrite) {
    scheduleUsersStateFirestoreWrite(
      payload as unknown as Record<string, any>,
      immediateFirestore ? { immediate: true } : undefined
    );
  }
}

function ensureAdminSeeded(allowFirestoreWrite = true): void {
  const existingAdmin = usersList.find(u => u.email === PRIMARY_ADMIN_EMAIL);
  if (!existingAdmin) {
    usersList.unshift({
      id: 'usr-admin-primary',
      fullName: 'Sanjay Jaiswal',
      email: PRIMARY_ADMIN_EMAIL,
      mobile: '',
      role: 'admin',
      status: 'active',
      passwordHash: null,
      pinHash: null,
      createdAtMs: Date.now(),
      lastLoginAtMs: null,
      trialEndsAtMs: null,
      subscriptionStartedAtMs: null,
      expiresAtMs: null,
      lastPaymentConfirmedAtMs: null,
      linkedPortfolioId: null,
      brokerName: 'Capital.com LIVE',
    });
    persistStore(!allowFirestoreWrite);
  } else if (existingAdmin.role !== 'admin') {
    existingAdmin.role = 'admin';
    existingAdmin.status = 'active';
    existingAdmin.expiresAtMs = null;
    persistStore(!allowFirestoreWrite);
  }
}

export function loadUserAuthStore(): void {
  if (storeLoaded) return;
  storeLoaded = true;
  try {
    if (fs.existsSync(USERS_STATE_FILE)) {
      const raw = fs.readFileSync(USERS_STATE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedUserStoreState>;
      if (Array.isArray(parsed.users)) {
        usersList = parsed.users;
      }
      if (Array.isArray(parsed.sessions)) {
        const now = Date.now();
        sessionsList = parsed.sessions.filter(s => s && typeof s.expiresAtMs === 'number' && s.expiresAtMs > now);
      }
      if (parsed.settings && typeof parsed.settings === 'object') {
        subscriptionSettings = mergeSettings(parsed.settings);
      }
    }
  } catch (err) {
    console.warn('[UserAuthStore] Could not read existing youtra_users_state.json, initializing fresh:', err);
  }
  loadPaymentStore();
  // Never overwrite remote Firestore users/sessions before startup hydration finishes
  ensureAdminSeeded(remoteStoreHydrated);
}

export async function hydrateUserAuthStoreFromFirestore(): Promise<{ hydrated: boolean; userCount: number }> {
  loadUserAuthStore();
  const remote = await loadUsersStateFromFirestore<Partial<PersistedUserStoreState>>();
  remoteStoreHydrated = true;
  if (!remote) {
    ensureAdminSeeded(true);
    return { hydrated: false, userCount: usersList.length };
  }

  const now = Date.now();
  if (Array.isArray(remote.users) && remote.users.length > 0) {
    // Merge remote users with any local records (preferring remote as authoritative across container deploys)
    const byEmail = new Map<string, AppUserRecord>();
    for (const u of usersList) {
      if (u?.email) byEmail.set(u.email.toLowerCase(), u);
    }
    for (const ru of remote.users) {
      if (!ru?.email) continue;
      const key = ru.email.toLowerCase();
      const local = byEmail.get(key);
      if (!local) {
        byEmail.set(key, ru);
      } else {
        // Keep whichever record has the newer login or configured passwordHash
        const localTs = Math.max(local.lastLoginAtMs || 0, local.createdAtMs || 0);
        const remoteTs = Math.max(ru.lastLoginAtMs || 0, ru.createdAtMs || 0);
        const preferred = remoteTs >= localTs || (!local.passwordHash && ru.passwordHash) ? ru : local;
        byEmail.set(key, {
          ...preferred,
          passwordHash: preferred.passwordHash || local.passwordHash || ru.passwordHash || null,
          pinHash: preferred.pinHash || local.pinHash || ru.pinHash || null,
        });
      }
    }
    usersList = Array.from(byEmail.values());
  }

  if (Array.isArray(remote.sessions) && remote.sessions.length > 0) {
    const byHash = new Map<string, UserSessionRecord>();
    for (const s of [...sessionsList, ...remote.sessions]) {
      if (s && s.tokenHash && typeof s.expiresAtMs === 'number' && s.expiresAtMs > now) {
        byHash.set(s.tokenHash, s);
      }
    }
    sessionsList = Array.from(byHash.values());
  }

  if (remote.settings && typeof remote.settings === 'object') {
    subscriptionSettings = mergeSettings(remote.settings);
  }

  ensureAdminSeeded(true);
  persistStore(true);
  await hydratePaymentStoreFromFirestore().catch(() => {});
  console.log(`[UserAuthStore] Hydrated ${usersList.length} user(s) & ${sessionsList.length} active session(s) from Firestore.`);
  return { hydrated: true, userCount: usersList.length };
}

export function linkUserToBrokerPortfolio(userId: string, portfolioId: string | null, brokerName: string | null): void {
  loadUserAuthStore();
  const user = usersList.find(u => u.id === userId);
  if (!user) return;
  user.linkedPortfolioId = portfolioId;
  user.brokerName = brokerName;
  persistStore();
}

export function unlinkBrokerPortfolioFromUsers(portfolioId: string): void {
  loadUserAuthStore();
  let changed = false;
  for (const user of usersList) {
    if (user.linkedPortfolioId === portfolioId) {
      user.linkedPortfolioId = null;
      user.brokerName = null;
      changed = true;
    }
  }
  if (changed) persistStore();
}

export function computeEffectiveStatus(user: AppUserRecord, now = Date.now()): {
  status: EffectiveUserStatus;
  isLocked: boolean;
  lockReason: 'EXPIRED' | 'DEACTIVATED' | null;
  remainingMs: number | null;
} {
  if (user.role === 'admin') {
    return { status: 'admin', isLocked: false, lockReason: null, remainingMs: null };
  }
  if (user.status === 'deactivated') {
    return { status: 'deactivated', isLocked: true, lockReason: 'DEACTIVATED', remainingMs: 0 };
  }
  const exp = user.expiresAtMs ?? 0;
  const remaining = Math.max(0, exp - now);
  if (remaining <= 0) {
    return { status: 'expired', isLocked: true, lockReason: 'EXPIRED', remainingMs: 0 };
  }
  return {
    status: user.status === 'active' ? 'active' : 'trial',
    isLocked: false,
    lockReason: null,
    remainingMs: remaining,
  };
}

export function toPublicAppUser(user: AppUserRecord, now = Date.now()): PublicAppUser {
  const eff = computeEffectiveStatus(user, now);
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    mobile: user.mobile,
    role: user.role,
    status: eff.status,
    rawStatus: user.status,
    hasPin: Boolean(user.pinHash),
    isLocked: eff.isLocked,
    lockReason: eff.lockReason,
    createdAt: new Date(user.createdAtMs).toISOString(),
    lastLoginAt: user.lastLoginAtMs ? new Date(user.lastLoginAtMs).toISOString() : null,
    trialEndsAt: user.trialEndsAtMs ? new Date(user.trialEndsAtMs).toISOString() : null,
    subscriptionStartedAt: user.subscriptionStartedAtMs ? new Date(user.subscriptionStartedAtMs).toISOString() : null,
    expiresAt: user.expiresAtMs ? new Date(user.expiresAtMs).toISOString() : null,
    expiresAtMs: user.expiresAtMs,
    remainingMs: eff.remainingMs,
    lastPaymentConfirmedAt: user.lastPaymentConfirmedAtMs ? new Date(user.lastPaymentConfirmedAtMs).toISOString() : null,
    linkedPortfolioId: user.linkedPortfolioId,
    weekendTimerEnabled: user.weekendTimerEnabled !== false,
  };
}

function getEnvAdminPassword(): string {
  return (process.env.YOUTRA_ADMIN_PASSWORD || '').trim();
}

function isAdminClaimRequired(): boolean {
  loadUserAuthStore();
  if (getEnvAdminPassword().length >= 6) return false;
  const admin = usersList.find(u => u.email === PRIMARY_ADMIN_EMAIL);
  return !admin || (!admin.passwordHash && !admin.pinHash);
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie || '';
  const map: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) {
      try {
        map[k] = decodeURIComponent(v);
      } catch {
        map[k] = v;
      }
    }
  }
  return map;
}

function extractUserToken(req: Request): string | null {
  const explicitHeader = String(req.headers['x-user-auth-token'] || '').trim();
  if (explicitHeader) return explicitHeader;

  const authHeader = String(req.headers.authorization || '').trim();
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const tok = authHeader.slice(7).trim();
    if (tok.startsWith('ytp_usr_')) return tok;
  }

  const cookies = parseCookies(req);
  if (cookies[USER_SESSION_COOKIE]) {
    return cookies[USER_SESSION_COOKIE];
  }
  return null;
}

function isRequestHttps(req: Request): boolean {
  const xfProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return req.secure || xfProto.includes('https');
}

function setUserSessionCookie(res: Response, req: Request, token: string): void {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  const secure = isRequestHttps(req);
  const parts = [
    `${USER_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${maxAgeSec}`,
    'HttpOnly',
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function clearUserSessionCookie(res: Response, req: Request): void {
  const secure = isRequestHttps(req);
  const parts = [
    `${USER_SESSION_COOKIE}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function createUserSession(user: AppUserRecord, req: Request): { token: string; session: UserSessionRecord } {
  const now = Date.now();
  const token = `ytp_usr_${crypto.randomBytes(32).toString('base64url')}`;
  const session: UserSessionRecord = {
    sessionId: `usess_${crypto.randomBytes(8).toString('hex')}`,
    userId: user.id,
    tokenHash: sha256Hex(token),
    createdAtMs: now,
    expiresAtMs: now + SESSION_TTL_MS,
    lastSeenAtMs: now,
    userAgent: String(req.headers['user-agent'] || '').slice(0, 140),
  };
  sessionsList.push(session);
  // Cap sessions per user to latest 50 so web, mobile, and desktop clients never evict one another
  const userSessions = sessionsList.filter(s => s.userId === user.id);
  if (userSessions.length > 50) {
    const oldestIds = new Set(
      userSessions
        .sort((a, b) => a.lastSeenAtMs - b.lastSeenAtMs)
        .slice(0, userSessions.length - 50)
        .map(s => s.sessionId)
    );
    sessionsList = sessionsList.filter(s => !oldestIds.has(s.sessionId));
  }
  user.lastLoginAtMs = now;
  persistStore(false, true);
  return { token, session };
}

export function resolveRequestAppUser(req: Request): PublicAppUser | null {
  loadUserAuthStore();
  const token = extractUserToken(req);
  if (!token) return null;
  const hash = sha256Hex(token);
  const now = Date.now();
  const session = sessionsList.find(s => s.tokenHash === hash && s.expiresAtMs > now);
  if (!session) return null;
  const user = usersList.find(u => u.id === session.userId);
  if (!user) return null;
  const shouldExtend =
    now - session.lastSeenAtMs > 15 * 60_000 || session.expiresAtMs - now < SESSION_TTL_MS * 0.8;
  session.lastSeenAtMs = now;
  if (shouldExtend) {
    session.expiresAtMs = now + SESSION_TTL_MS;
    persistStore();
  }
  return toPublicAppUser(user, now);
}

function checkRateLimit(req: Request): { blocked: boolean; retryAfterSec: number } {
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown')
    .split(',')[0]
    .trim();
  const key = sha256Hex(ip);
  const now = Date.now();
  const entry = loginRateLimit.get(key);
  if (!entry) return { blocked: false, retryAfterSec: 0 };
  if (entry.lockedUntilMs > now) {
    return { blocked: true, retryAfterSec: Math.ceil((entry.lockedUntilMs - now) / 1000) };
  }
  if (now - entry.windowStartMs > 5 * 60 * 1000) {
    loginRateLimit.delete(key);
  }
  return { blocked: false, retryAfterSec: 0 };
}

function recordFailedLogin(req: Request): void {
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown')
    .split(',')[0]
    .trim();
  const key = sha256Hex(ip);
  const now = Date.now();
  const prev = loginRateLimit.get(key);
  if (!prev || now - prev.windowStartMs > 5 * 60 * 1000) {
    loginRateLimit.set(key, { count: 1, windowStartMs: now, lockedUntilMs: 0 });
    return;
  }
  prev.count += 1;
  if (prev.count >= 8) {
    prev.lockedUntilMs = now + 5 * 60 * 1000;
  }
}

function clearRateLimit(req: Request): void {
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown')
    .split(',')[0]
    .trim();
  loginRateLimit.delete(sha256Hex(ip));
}

function verifyMutationCsrf(req: Request): boolean {
  // Enforce custom header OR same-host / configured app Origin on cookie-authenticated mutations
  const xrw = String(req.headers['x-requested-with'] || '').trim();
  if (xrw.length > 0) return true;
  const hasBearer = Boolean(req.headers['x-user-auth-token'] || String(req.headers.authorization || '').startsWith('Bearer '));
  if (hasBearer) return true;
  const origin = String(req.headers.origin || '').trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').trim().toLowerCase();
  if (origin) {
    try {
      const parsedOrigin = new URL(origin);
      if (host && parsedOrigin.host.toLowerCase() === host) {
        return true;
      }
      for (const envUrl of [
        process.env.APP_URL,
        process.env.CLOUD_BACKEND_URL,
        process.env.VITE_CLOUD_BACKEND_URL,
        'https://youtra-multi-portfolio-bot-294365060456.europe-west3.run.app',
      ]) {
        if (!envUrl) continue;
        try {
          if (new URL(envUrl).origin === parsedOrigin.origin) {
            return true;
          }
        } catch {
          // ignore malformed env URL
        }
      }
    } catch {
      return false;
    }
  }
  return false;
}

export function createUserAuthRouter(deps: {
  getPortfolios: () => BrokerSnapshotForUser[];
  onDeactivateLinkedPortfolio?: (portfolioId: string) => void;
}): Router {
  loadUserAuthStore();
  const router = express.Router();

  // Current authenticated user session + subscription settings
  router.get('/users/me', (req: Request, res: Response) => {
    loadUserAuthStore();
    const user = resolveRequestAppUser(req);
    if (user) {
      const token = extractUserToken(req);
      if (token) {
        setUserSessionCookie(res, req, token);
      }
    }
    return res.json({
      authenticated: Boolean(user),
      user,
      adminEmail: PRIMARY_ADMIN_EMAIL,
      adminClaimRequired: isAdminClaimRequired(),
      settings: subscriptionSettings,
      serverNowMs: Date.now(),
    });
  });

  // One-time Admin password claim (only works when no admin password is set yet and no env password is configured)
  router.post('/users/claim-admin', (req: Request, res: Response) => {
    loadUserAuthStore();
    if (!isAdminClaimRequired()) {
      return res.status(403).json({
        error: 'Admin account is already configured. Please sign in with your password.',
        code: 'ADMIN_ALREADY_CLAIMED',
      });
    }
    const email = normalizeEmail(req.body?.email || PRIMARY_ADMIN_EMAIL);
    const fullName = sanitizeName(req.body?.fullName || 'Sanjay Jaiswal') || 'Sanjay Jaiswal';
    const mobile = sanitizeMobile(req.body?.mobile || '');
    const password = String(req.body?.password || '').trim();
    const pin = String(req.body?.pin || '').trim();

    if (email !== PRIMARY_ADMIN_EMAIL) {
      return res.status(403).json({
        error: `Admin setup is reserved for ${PRIMARY_ADMIN_EMAIL}.`,
        code: 'INVALID_ADMIN_EMAIL',
      });
    }
    if (password.length < 6 || password.length > 128) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    }
    if (pin && !isValidPin(pin)) {
      return res.status(400).json({ error: 'Quick Login PIN must be 4 to 6 digits.' });
    }

    const admin = usersList.find(u => u.email === PRIMARY_ADMIN_EMAIL)!;
    admin.fullName = fullName;
    admin.mobile = mobile;
    admin.passwordHash = hashSecret(password);
    admin.pinHash = pin ? hashSecret(pin) : admin.pinHash;
    admin.role = 'admin';
    admin.status = 'active';
    admin.expiresAtMs = null;

    const { token } = createUserSession(admin, req);
    setUserSessionCookie(res, req, token);

    return res.json({
      success: true,
      token,
      user: toPublicAppUser(admin),
      settings: subscriptionSettings,
    });
  });

  // New user registration (automatic 3-day free trial; auto-detects primary Admin email on first-time setup)
  router.post('/users/register', (req: Request, res: Response) => {
    loadUserAuthStore();
    const rl = checkRateLimit(req);
    if (rl.blocked) {
      return res.status(429).json({ error: `Too many attempts. Try again in ${rl.retryAfterSec}s.` });
    }

    const fullName = sanitizeName(req.body?.fullName);
    const email = normalizeEmail(req.body?.email);
    const mobile = sanitizeMobile(req.body?.mobile);
    const password = String(req.body?.password || '').trim();
    const pin = String(req.body?.pin || '').trim();

    if (!fullName || fullName.length < 2) {
      return res.status(400).json({ error: 'Please enter your full name.' });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (!password && !pin) {
      return res.status(400).json({ error: 'Please set a 4 to 6 digit PIN (or password).' });
    }
    if (password && (password.length < 6 || password.length > 128)) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    }
    if (pin && !isValidPin(pin)) {
      return res.status(400).json({ error: 'Quick Login PIN must be 4 to 6 digits.' });
    }

    const isPrimaryAdmin = email === PRIMARY_ADMIN_EMAIL;
    const existing = usersList.find(u => u.email === email);

    // Seamless first-run Admin bootstrap when the primary admin sets their PIN/password from New User tab
    if (existing && isPrimaryAdmin && isAdminClaimRequired()) {
      existing.fullName = fullName || existing.fullName;
      if (mobile) existing.mobile = mobile;
      existing.passwordHash = password ? hashSecret(password) : existing.passwordHash;
      existing.pinHash = pin ? hashSecret(pin) : existing.pinHash;
      existing.role = 'admin';
      existing.status = 'active';
      existing.expiresAtMs = null;

      const { token } = createUserSession(existing, req);
      setUserSessionCookie(res, req, token);
      clearRateLimit(req);

      return res.status(200).json({
        success: true,
        token,
        user: toPublicAppUser(existing),
        settings: subscriptionSettings,
      });
    }

    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
    }

    const now = Date.now();
    const trialEndsAtMs = isPrimaryAdmin ? null : now + subscriptionSettings.trialDays * DAY_MS;
    const newUser: AppUserRecord = {
      id: isPrimaryAdmin ? 'usr-admin-primary' : `usr-${crypto.randomBytes(6).toString('hex')}`,
      fullName,
      email,
      mobile,
      role: isPrimaryAdmin ? 'admin' : 'user',
      status: isPrimaryAdmin ? 'active' : 'trial',
      passwordHash: password ? hashSecret(password) : null,
      pinHash: pin ? hashSecret(pin) : null,
      createdAtMs: now,
      lastLoginAtMs: now,
      trialEndsAtMs,
      subscriptionStartedAtMs: null,
      expiresAtMs: trialEndsAtMs,
      lastPaymentConfirmedAtMs: null,
      linkedPortfolioId: null,
      brokerName: null,
    };

    if (isPrimaryAdmin) {
      usersList.unshift(newUser);
    } else {
      usersList.push(newUser);
    }
    const { token } = createUserSession(newUser, req);
    setUserSessionCookie(res, req, token);
    clearRateLimit(req);

    return res.status(201).json({
      success: true,
      token,
      user: toPublicAppUser(newUser, now),
      settings: subscriptionSettings,
    });
  });

  // User / Admin login (Email + Password OR Email + Quick 4-6 Digit PIN)
  router.post('/users/login', (req: Request, res: Response) => {
    loadUserAuthStore();
    const rl = checkRateLimit(req);
    if (rl.blocked) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      return res.status(429).json({ error: `Too many failed login attempts. Try again in ${rl.retryAfterSec}s.` });
    }

    const email = normalizeEmail(req.body?.email);
    const password = String(req.body?.password || '').trim();
    const pin = String(req.body?.pin || '').trim();

    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (!password && !pin) {
      return res.status(400).json({ error: 'Enter your password or Quick Login PIN.' });
    }

    const user = usersList.find(u => u.email === email);
    if (!user) {
      recordFailedLogin(req);
      return res.status(401).json({ error: 'Invalid email or credentials.' });
    }

    // Auto-enforce Admin role for the primary Admin email
    if (user.email === PRIMARY_ADMIN_EMAIL) {
      user.role = 'admin';
      user.status = 'active';
      user.expiresAtMs = null;
    }

    // Check env override for primary admin password first (never overrides PIN unless password submitted)
    const envAdminPwd = getEnvAdminPassword();
    let verified = false;
    if (password) {
      if (user.role === 'admin' && envAdminPwd.length >= 6 && timingSafeStringEquals(password, envAdminPwd)) {
        verified = true;
      } else if (verifySecret(password, user.passwordHash)) {
        verified = true;
      } else if (isValidPin(password) && verifySecret(password, user.pinHash)) {
        // Allow entering PIN in password box seamlessly
        verified = true;
      }
    } else if (pin) {
      if (verifySecret(pin, user.pinHash)) {
        verified = true;
      } else if (verifySecret(pin, user.passwordHash)) {
        // Allow entering password in PIN box seamlessly
        verified = true;
      } else if (user.role === 'admin' && envAdminPwd.length >= 6 && timingSafeStringEquals(pin, envAdminPwd)) {
        verified = true;
      }
    }

    if (!verified) {
      recordFailedLogin(req);
      return res.status(401).json({ error: 'Incorrect email, password, or PIN.' });
    }

    clearRateLimit(req);
    const { token } = createUserSession(user, req);
    setUserSessionCookie(res, req, token);

    return res.json({
      success: true,
      token,
      user: toPublicAppUser(user),
      settings: subscriptionSettings,
    });
  });

  // Google Sign-In via verified Firebase ID token (zero IAM required: uses public JWT cert verification)
  router.post('/users/google-login', async (req: Request, res: Response) => {
    loadUserAuthStore();
    const rl = checkRateLimit(req);
    if (rl.blocked) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      return res.status(429).json({ error: `Too many sign-in attempts. Try again in ${rl.retryAfterSec}s.` });
    }

    const idToken = String(req.body?.idToken || '').trim();
    if (!idToken || idToken.length < 40 || idToken.length > 10000) {
      return res.status(400).json({ error: 'Missing or invalid Google sign-in token.' });
    }

    const adminApp = getGoogleTokenVerifierApp();
    if (!adminApp) {
      return res.status(503).json({ error: 'Google Sign-In is not configured on the server.' });
    }

    let decoded: { email?: string; email_verified?: boolean; name?: string; uid?: string };
    try {
      decoded = await getFirebaseAdminAuth(adminApp).verifyIdToken(idToken);
    } catch {
      recordFailedLogin(req);
      return res.status(401).json({ error: 'Google sign-in verification failed. Please try again.' });
    }

    const email = normalizeEmail(decoded.email);
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Your Google account did not return a valid email address.' });
    }
    if (decoded.email_verified !== true) {
      return res.status(403).json({ error: 'Please verify your Google account email before signing in.' });
    }

    clearRateLimit(req);
    const now = Date.now();
    const isPrimaryAdmin = email === PRIMARY_ADMIN_EMAIL;
    const displayName = sanitizeName(decoded.name) || email.split('@')[0] || 'YouTra Trader';

    let user = usersList.find(u => u.email === email);
    let isNewUser = false;

    if (!user) {
      isNewUser = true;
      const trialEndsAtMs = isPrimaryAdmin ? null : now + subscriptionSettings.trialDays * DAY_MS;
      user = {
        id: isPrimaryAdmin ? 'usr-admin-primary' : `usr-${crypto.randomBytes(6).toString('hex')}`,
        fullName: displayName,
        email,
        mobile: '',
        role: isPrimaryAdmin ? 'admin' : 'user',
        status: isPrimaryAdmin ? 'active' : 'trial',
        passwordHash: null,
        pinHash: null,
        createdAtMs: now,
        lastLoginAtMs: now,
        trialEndsAtMs,
        subscriptionStartedAtMs: null,
        expiresAtMs: trialEndsAtMs,
        lastPaymentConfirmedAtMs: null,
        linkedPortfolioId: null,
        brokerName: isPrimaryAdmin ? 'Capital.com LIVE' : null,
      };
      if (isPrimaryAdmin) {
        usersList.unshift(user);
      } else {
        usersList.push(user);
      }
    } else {
      if (isPrimaryAdmin) {
        user.role = 'admin';
        user.status = 'active';
        user.expiresAtMs = null;
      }
      if (!user.fullName && displayName) {
        user.fullName = displayName;
      }
    }

    const { token } = createUserSession(user, req);
    setUserSessionCookie(res, req, token);

    return res.status(isNewUser ? 201 : 200).json({
      success: true,
      isNewUser,
      token,
      user: toPublicAppUser(user, now),
      settings: subscriptionSettings,
    });
  });

  // Logout
  router.post('/users/logout', (req: Request, res: Response) => {
    loadUserAuthStore();
    const token = extractUserToken(req);
    if (token) {
      const hash = sha256Hex(token);
      sessionsList = sessionsList.filter(s => s.tokenHash !== hash);
      persistStore(false, true);
    }
    clearUserSessionCookie(res, req);
    return res.json({ success: true });
  });

  // Update own profile details & optional 4-6 digit Quick Login PIN
  router.patch('/users/profile', (req: Request, res: Response) => {
    loadUserAuthStore();
    if (!verifyMutationCsrf(req)) {
      return res.status(403).json({ error: 'Forbidden request origin.' });
    }
    const pubUser = resolveRequestAppUser(req);
    if (!pubUser) {
      return res.status(401).json({ code: 'USER_AUTH_REQUIRED', error: 'Sign in required.' });
    }
    const user = usersList.find(u => u.id === pubUser.id);
    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }

    if (req.body?.fullName !== undefined) {
      const cleanName = sanitizeName(req.body.fullName);
      if (cleanName.length < 2) {
        return res.status(400).json({ error: 'Full name must be at least 2 characters.' });
      }
      user.fullName = cleanName;
    }
    if (req.body?.mobile !== undefined) {
      user.mobile = sanitizeMobile(req.body.mobile);
    }
    if (req.body?.pin !== undefined && String(req.body.pin).trim() !== '') {
      const cleanPin = String(req.body.pin).trim();
      if (!isValidPin(cleanPin)) {
        return res.status(400).json({ error: 'Quick Login PIN must be 4 to 6 digits.' });
      }
      user.pinHash = hashSecret(cleanPin);
    }
    if (req.body?.newPassword !== undefined && String(req.body.newPassword).trim() !== '') {
      const newPwd = String(req.body.newPassword).trim();
      if (newPwd.length < 6 || newPwd.length > 128) {
        return res.status(400).json({ error: 'New password must be at least 6 characters.' });
      }
      user.passwordHash = hashSecret(newPwd);
    }

    if (typeof req.body?.weekendTimerEnabled === 'boolean') {
      user.weekendTimerEnabled = req.body.weekendTimerEnabled;
    }

    persistStore();
    return res.json({
      success: true,
      user: toPublicAppUser(user),
    });
  });

  // Admin middleware
  const requireAdmin = (req: Request, res: Response, next: NextFunction): void => {
    loadUserAuthStore();
    if (req.method !== 'GET' && !verifyMutationCsrf(req)) {
      res.status(403).json({ error: 'Forbidden request origin.' });
      return;
    }
    const pubUser = resolveRequestAppUser(req);
    if (!pubUser) {
      res.status(401).json({ code: 'USER_AUTH_REQUIRED', error: 'Admin sign-in required.' });
      return;
    }
    if (pubUser.role !== 'admin') {
      res.status(403).json({ error: 'Admin privileges required.' });
      return;
    }
    next();
  };

  // Admin: List all users enriched with live broker status, balance, P&L & payment receipts
  router.get('/admin/users', requireAdmin, (_req: Request, res: Response) => {
    const portfolios = deps.getPortfolios();
    const now = Date.now();
    const paymentOverview = getUserPaymentOverviewMap();

    const rows: AdminUserView[] = usersList.map(u => {
      const pub = toPublicAppUser(u, now);
      let matched: BrokerSnapshotForUser | undefined;
      if (u.linkedPortfolioId) {
        matched = portfolios.find(p => p.id === u.linkedPortfolioId);
      }
      if (!matched && u.role === 'admin') {
        matched = portfolios.find(p => p.role === 'ADMIN' || p.accountRole === 'ADMIN') || portfolios[0];
      }
      if (!matched) {
        const lowerEmail = u.email.toLowerCase();
        const lowerName = u.fullName.toLowerCase();
        matched = portfolios.find(
          p =>
            p.name.toLowerCase().includes(lowerName) ||
            (p.accountName && p.accountName.toLowerCase().includes(lowerName)) ||
            p.name.toLowerCase().includes(lowerEmail)
        );
      }

      const connected = Boolean(matched?.connected);
      const matchedBrokerLabel = matched
        ? matched.brokerType === 'EXNESS'
          ? 'Exness LIVE'
          : matched.brokerType === 'DHAN'
          ? 'Dhan LIVE'
          : 'Capital.com LIVE'
        : u.brokerName || 'Not Connected';
      const payInfo = paymentOverview.get(u.id);
      return {
        ...pub,
        brokerConnected: connected,
        brokerLabel: matchedBrokerLabel,
        brokerAccountName: matched?.name || matched?.accountName || null,
        availableBalance: Number((matched?.availableMargin ?? matched?.balance ?? 0).toFixed(2)),
        equity: Number((matched?.equity ?? 0).toFixed(2)),
        pnl: Number((matched?.totalPnl ?? matched?.unrealizedPnl ?? 0).toFixed(2)),
        unrealizedPnl: Number((matched?.unrealizedPnl ?? 0).toFixed(2)),
        realizedPnl: Number((matched?.realizedPnl ?? 0).toFixed(2)),
        latestPayment: payInfo?.latestPayment ?? null,
        pendingPaymentsCount: payInfo?.pendingPaymentsCount ?? 0,
        approvedPaymentsCount: payInfo?.approvedPaymentsCount ?? 0,
        totalPaymentsCount: payInfo?.totalPaymentsCount ?? 0,
        recentPayments: payInfo?.recentPayments ?? [],
      };
    });

    const summary = {
      totalUsers: rows.length,
      activeSubscribers: rows.filter(r => r.status === 'active').length,
      onTrial: rows.filter(r => r.status === 'trial').length,
      expiredOrDeactivated: rows.filter(r => r.status === 'expired' || r.status === 'deactivated').length,
      pendingPaymentsCount: rows.reduce((s, r) => s + r.pendingPaymentsCount, 0),
      totalBrokerBalance: Number(portfolios.reduce((s, p) => s + (p.availableMargin || p.balance || 0), 0).toFixed(2)),
      totalBrokerEquity: Number(portfolios.reduce((s, p) => s + (p.equity || 0), 0).toFixed(2)),
      totalBrokerPnl: Number(portfolios.reduce((s, p) => s + (p.totalPnl ?? p.unrealizedPnl ?? 0), 0).toFixed(2)),
    };

    return res.json({
      users: rows,
      portfolios,
      summary,
      settings: subscriptionSettings,
      serverNowMs: now,
    });
  });

  // Admin: Activate 30-day subscription, Activate/Deactivate, Reset 3-day trial, or Link Broker
  router.patch('/admin/users/:id', requireAdmin, (req: Request, res: Response) => {
    const targetId = String(req.params.id || '').trim();
    const user = usersList.find(u => u.id === targetId);
    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const action = String(req.body?.action || '').trim();
    const now = Date.now();

    if (action === 'activate_30_days') {
      if (user.role === 'admin') {
        return res.status(400).json({ error: 'Admin already has unlimited lifetime access.' });
      }
      const baseMs = user.status === 'active' && user.expiresAtMs && user.expiresAtMs > now ? user.expiresAtMs : now;
      user.status = 'active';
      user.subscriptionStartedAtMs = now;
      user.lastPaymentConfirmedAtMs = now;
      user.expiresAtMs = baseMs + subscriptionSettings.subscriptionDays * DAY_MS;
      persistStore(false, true);
      return res.json({ success: true, user: toPublicAppUser(user, now) });
    }

    if (action === 'activate') {
      if (user.role === 'admin') {
        return res.json({ success: true, user: toPublicAppUser(user, now) });
      }
      user.status = 'active';
      if (!user.expiresAtMs || user.expiresAtMs <= now) {
        user.subscriptionStartedAtMs = now;
        user.expiresAtMs = now + subscriptionSettings.subscriptionDays * DAY_MS;
      }
      persistStore(false, true);
      return res.json({ success: true, user: toPublicAppUser(user, now) });
    }

    if (action === 'deactivate') {
      if (user.role === 'admin') {
        return res.status(400).json({ error: 'Cannot deactivate the primary Admin account.' });
      }
      user.status = 'deactivated';
      if (user.linkedPortfolioId && deps.onDeactivateLinkedPortfolio) {
        deps.onDeactivateLinkedPortfolio(user.linkedPortfolioId);
      }
      persistStore(false, true);
      return res.json({ success: true, user: toPublicAppUser(user, now) });
    }

    if (action === 'reset_trial') {
      if (user.role === 'admin') {
        return res.status(400).json({ error: 'Admin already has unlimited lifetime access.' });
      }
      const trialEnd = now + subscriptionSettings.trialDays * DAY_MS;
      user.status = 'trial';
      user.trialEndsAtMs = trialEnd;
      user.expiresAtMs = trialEnd;
      persistStore(false, true);
      return res.json({ success: true, user: toPublicAppUser(user, now) });
    }

    if (action === 'link_broker') {
      const portfolioId = req.body?.portfolioId ? String(req.body.portfolioId).trim() : null;
      const targetPort = portfolioId ? deps.getPortfolios().find(p => p.id === portfolioId) : null;
      user.linkedPortfolioId = portfolioId || null;
      user.brokerName = targetPort
        ? targetPort.brokerType === 'EXNESS'
          ? 'Exness LIVE'
          : targetPort.brokerType === 'DHAN'
          ? 'Dhan LIVE'
          : 'Capital.com LIVE'
        : portfolioId
          ? 'Capital.com LIVE'
          : null;
      persistStore(false, true);
      return res.json({ success: true, user: toPublicAppUser(user, now) });
    }

    return res.status(400).json({ error: `Unknown admin action: ${action}` });
  });

  // Admin: Remove user permanently
  router.delete('/admin/users/:id', requireAdmin, (req: Request, res: Response) => {
    const targetId = String(req.params.id || '').trim();
    const user = usersList.find(u => u.id === targetId);
    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }
    if (user.role === 'admin') {
      return res.status(400).json({ error: 'Cannot remove the primary Admin account.' });
    }
    usersList = usersList.filter(u => u.id !== targetId);
    sessionsList = sessionsList.filter(s => s.userId !== targetId);
    persistStore(false, true);
    return res.json({ success: true, removedId: targetId });
  });

  // Admin: Update monthly subscription fee, renewal instructions & predefined bank transfer account
  router.patch('/admin/settings', requireAdmin, (req: Request, res: Response) => {
    if (req.body?.monthlyFeeUsd !== undefined) {
      const fee = Number(req.body.monthlyFeeUsd);
      if (!Number.isFinite(fee) || fee < 0 || fee > 100000) {
        return res.status(400).json({ error: 'Invalid monthly subscription fee.' });
      }
      subscriptionSettings.monthlyFeeUsd = Number(fee.toFixed(2));
    }
    if (req.body?.adminContactEmail !== undefined) {
      const email = normalizeEmail(req.body.adminContactEmail);
      if (isValidEmail(email)) {
        subscriptionSettings.adminContactEmail = email;
      }
    }
    if (req.body?.renewalInstructions !== undefined) {
      const text = String(req.body.renewalInstructions || '').trim().slice(0, 400);
      if (text) subscriptionSettings.renewalInstructions = text;
    }
    if (req.body?.bankTransfer && typeof req.body.bankTransfer === 'object') {
      const bt = req.body.bankTransfer as Partial<BankTransferDetails>;
      const cleanStr = (v: unknown, maxLen: number) =>
        String(v ?? '')
          .trim()
          .replace(/[\r\n]+/g, ' ')
          .slice(0, maxLen);
      const nextCurrency = cleanStr(bt.currency ?? subscriptionSettings.bankTransfer.currency, 8)
        .toUpperCase()
        .replace(/[^A-Z]/g, '');

      subscriptionSettings.bankTransfer = {
        accountHolderName:
          bt.accountHolderName !== undefined
            ? cleanStr(bt.accountHolderName, 100)
            : subscriptionSettings.bankTransfer.accountHolderName,
        bankName:
          bt.bankName !== undefined
            ? cleanStr(bt.bankName, 100)
            : subscriptionSettings.bankTransfer.bankName,
        accountNumber:
          bt.accountNumber !== undefined
            ? cleanStr(bt.accountNumber, 64)
            : subscriptionSettings.bankTransfer.accountNumber,
        ibanOrRouting:
          bt.ibanOrRouting !== undefined
            ? cleanStr(bt.ibanOrRouting, 64)
            : subscriptionSettings.bankTransfer.ibanOrRouting,
        swiftOrIfsc:
          bt.swiftOrIfsc !== undefined
            ? cleanStr(bt.swiftOrIfsc, 40)
            : subscriptionSettings.bankTransfer.swiftOrIfsc,
        currency: nextCurrency.length >= 3 ? nextCurrency : subscriptionSettings.bankTransfer.currency || 'USD',
        paymentNote:
          bt.paymentNote !== undefined
            ? String(bt.paymentNote || '').trim().slice(0, 320)
            : subscriptionSettings.bankTransfer.paymentNote,
        updatedAt: new Date().toISOString(),
      };
    }
    persistStore();
    return res.json({ success: true, settings: subscriptionSettings });
  });

  // =========================================================================
  // SUBSCRIBER MONTHLY BANK TRANSFER PAYMENT GATEWAY ROUTES
  // =========================================================================

  // Authenticated Subscriber: Fetch predefined bank account details + own payment history
  router.get('/payments/my', (req: Request, res: Response) => {
    loadUserAuthStore();
    const authUser = resolveRequestAppUser(req);
    if (!authUser) {
      return res.status(401).json({ code: 'USER_AUTH_REQUIRED', error: 'Sign in required.' });
    }
    const myPayments = getPaymentsForUser(authUser.id);
    return res.json({
      bankTransfer: subscriptionSettings.bankTransfer,
      settings: subscriptionSettings,
      payments: myPayments,
    });
  });

  // Authenticated Subscriber: Submit monthly bank transfer receipt screenshot
  router.post('/payments/submit', (req: Request, res: Response) => {
    loadUserAuthStore();
    if (!verifyMutationCsrf(req)) {
      return res.status(403).json({ error: 'Forbidden request origin.' });
    }
    const authUser = resolveRequestAppUser(req);
    if (!authUser) {
      return res.status(401).json({ code: 'USER_AUTH_REQUIRED', error: 'Sign in required.' });
    }
    if (authUser.rawStatus === 'deactivated') {
      return res.status(403).json({ error: 'This account is deactivated. Contact Admin for assistance.' });
    }

    const screenshotCheck = validateScreenshotDataUrl(req.body?.screenshotDataUrl);
    if (screenshotCheck.ok === false) {
      return res.status(400).json({ error: screenshotCheck.error });
    }

    const rawAmount =
      req.body?.amount !== undefined && req.body?.amount !== ''
        ? Number(req.body.amount)
        : subscriptionSettings.monthlyFeeUsd;
    if (!Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount > 100000) {
      return res.status(400).json({ error: 'Please enter a valid payment amount.' });
    }

    const rawCurrency = String(req.body?.currency || subscriptionSettings.bankTransfer.currency || 'USD')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z]/g, '')
      .slice(0, 6);
    const currency = rawCurrency.length >= 3 ? rawCurrency : 'USD';

    const transactionRef = String(req.body?.transactionRef || '')
      .trim()
      .replace(/[\r\n]+/g, ' ')
      .slice(0, 80);
    const note = String(req.body?.note || '')
      .trim()
      .slice(0, 240);

    const created = createPaymentSubmission({
      userId: authUser.id,
      userEmail: authUser.email,
      userFullName: authUser.fullName,
      amount: rawAmount,
      currency,
      transactionRef,
      note,
      screenshotDataUrl: screenshotCheck.value,
      planDays: subscriptionSettings.subscriptionDays || 30,
    });

    if (created.ok === false) {
      return res.status(created.statusCode || 400).json({ error: created.error });
    }

    return res.status(201).json({
      success: true,
      payment: created.payment,
    });
  });

  // Admin: List all payment summaries
  router.get('/admin/payments', requireAdmin, (_req: Request, res: Response) => {
    const payments = getAllPaymentsSummaries();
    return res.json({
      payments,
      counts: {
        total: payments.length,
        pending: payments.filter(p => p.status === 'PENDING').length,
        approved: payments.filter(p => p.status === 'APPROVED').length,
        rejected: payments.filter(p => p.status === 'REJECTED').length,
      },
    });
  });

  // Admin: Fetch single full payment proof (including validated image screenshot)
  router.get('/admin/payments/:id', requireAdmin, (req: Request, res: Response) => {
    const paymentId = String(req.params.id || '').trim();
    const record = getPaymentById(paymentId);
    if (!record) {
      return res.status(404).json({ error: 'Payment record not found.' });
    }
    return res.json({ payment: record });
  });

  // Admin: Approve (+30 days automatic timer extension) or Reject subscriber payment proof
  router.post('/admin/payments/:id/review', requireAdmin, (req: Request, res: Response) => {
    const adminUser = resolveRequestAppUser(req)!;
    const paymentId = String(req.params.id || '').trim();
    const action = String(req.body?.action || '').trim().toLowerCase();
    if (action !== 'approve' && action !== 'reject') {
      return res.status(400).json({ error: 'Review action must be approve or reject.' });
    }

    const existing = getPaymentById(paymentId);
    if (!existing) {
      return res.status(404).json({ error: 'Payment record not found.' });
    }

    const reviewNote = req.body?.reviewNote
      ? String(req.body.reviewNote).trim().slice(0, 240)
      : null;

    const requestedDays = Number(req.body?.planDays);
    const planDays =
      Number.isFinite(requestedDays) && requestedDays >= 1 && requestedDays <= 365
        ? Math.round(requestedDays)
        : existing.planDays || subscriptionSettings.subscriptionDays || 30;

    let updatedPublicUser: PublicAppUser | null = null;
    if (action === 'approve') {
      const targetUser = usersList.find(u => u.id === existing.userId);
      if (targetUser && targetUser.role !== 'admin') {
        const now = Date.now();
        // Only extend subscription if this payment wasn't already approved previously
        if (existing.status !== 'APPROVED') {
          const baseMs =
            targetUser.status === 'active' && targetUser.expiresAtMs && targetUser.expiresAtMs > now
              ? targetUser.expiresAtMs
              : now;
          targetUser.status = 'active';
          targetUser.subscriptionStartedAtMs = targetUser.subscriptionStartedAtMs || now;
          targetUser.lastPaymentConfirmedAtMs = now;
          targetUser.expiresAtMs = baseMs + planDays * DAY_MS;
          persistStore();
        }
        updatedPublicUser = toPublicAppUser(targetUser, now);
      }
    }

    const updatedPayment = markPaymentReviewed({
      paymentId,
      status: action === 'approve' ? 'APPROVED' : 'REJECTED',
      reviewedBy: adminUser.email,
      reviewNote,
      planDays,
    });

    return res.json({
      success: true,
      payment: updatedPayment,
      user: updatedPublicUser,
    });
  });

  return router;
}
