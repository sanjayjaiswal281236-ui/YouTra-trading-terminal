import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { applicationDefault, cert } from 'firebase-admin/app';
import type { StoredEncryptedBrokerCreds } from '../vaultStore';

const BROKER_PERSISTENCE_SECRET_ID = 'YOUTRA_BROKER_PERSISTENCE_KEY';
const PRIMARY_SECRET_FALLBACK_ID = 'TERMINAL_ENCRYPTION_KEY';
const KEY_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

export type PrimaryKeyResolverFn = () => Promise<{
  key: Buffer | null;
  status: {
    available: boolean;
    keyVersion: string;
    reason: string | null;
  };
}>;

interface CachedSecretKeyEntry {
  key: Buffer;
  keyVersion: string;
  fetchedAtMs: number;
}

const secretKeyCache = new Map<string, CachedSecretKeyEntry>();
let lastCryptoError: string | null = null;
let lastCryptoSource: string | null = null;

function parseAes256KeyMaterial(raw: string): Buffer | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    const buf = Buffer.from(trimmed, 'hex');
    if (buf.length === 32) return buf;
  }
  if (/^[A-Za-z0-9+/=_-]+$/.test(trimmed)) {
    const norm = trimmed.replace(/-/g, '+').replace(/_/g, '/');
    const buf = Buffer.from(norm, 'base64');
    if (buf.length === 32) return buf;
  }
  const utf8 = Buffer.from(trimmed, 'utf8');
  if (utf8.length === 32) return utf8;
  return null;
}

function parseServiceAccountEnv(): Record<string, any> | null {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;
  try {
    const decoded = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    const parsed = JSON.parse(decoded);
    if (parsed?.project_id && parsed?.private_key && parsed?.client_email) {
      return parsed;
    }
  } catch {
    // Ignore malformed service account env
  }
  return null;
}

async function resolveGcpProjectId(): Promise<string | null> {
  const envPid = (
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.GCLOUD_PROJECT ||
    process.env.FIREBASE_PROJECT_ID ||
    ''
  ).trim();
  if (envPid && envPid !== 'remixed-project-id') return envPid;

  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      const pid = String(parsed?.projectId || '').trim();
      if (pid && pid !== 'remixed-project-id') return pid;
    }
  } catch {
    // Ignore unreadable firebase-applet-config.json
  }

  try {
    const res = await fetch('http://metadata.google.internal/computeMetadata/v1/project/project-id', {
      headers: { 'Metadata-Flavor': 'Google' },
      signal: AbortSignal.timeout(1500),
    });
    if (res.ok) {
      const txt = (await res.text()).trim();
      if (txt) return txt;
    }
  } catch {
    // Not on GCE/Cloud Run metadata environment
  }
  return null;
}

async function resolveGcpAccessToken(): Promise<string | null> {
  const sa = parseServiceAccountEnv();
  if (sa) {
    try {
      const tok = await cert(sa as any).getAccessToken();
      if (tok?.access_token) return tok.access_token;
    } catch {
      // Fall through to ADC / metadata server
    }
  }

  try {
    const tok = await applicationDefault().getAccessToken();
    if (tok?.access_token) return tok.access_token;
  } catch {
    // Fall through to GCE metadata server
  }

  try {
    const res = await fetch(
      'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
      {
        headers: { 'Metadata-Flavor': 'Google' },
        signal: AbortSignal.timeout(2000),
      }
    );
    if (res.ok) {
      const data = (await res.json()) as { access_token?: string };
      if (data?.access_token) return data.access_token;
    }
  } catch {
    // Metadata server unavailable locally
  }
  return null;
}

async function accessOrProvisionSecretManagerKey(
  secretId: string,
  allowCreate: boolean
): Promise<{ key: Buffer | null; keyVersion: string; reason: string | null }> {
  if (process.env.CANDIDATE_VERIFICATION_MODE === 'true') {
    return { key: null, keyVersion: 'blocked', reason: 'CANDIDATE_MODE_BLOCKED' };
  }

  const cached = secretKeyCache.get(secretId);
  if (cached && Date.now() - cached.fetchedAtMs < KEY_CACHE_TTL_MS) {
    return { key: cached.key, keyVersion: cached.keyVersion, reason: null };
  }

  const projectId = await resolveGcpProjectId();
  if (!projectId) {
    return { key: null, keyVersion: 'none', reason: 'GCP_PROJECT_ID_UNAVAILABLE' };
  }

  const accessToken = await resolveGcpAccessToken();
  if (!accessToken) {
    return { key: null, keyVersion: 'none', reason: 'GCP_ACCESS_TOKEN_UNAVAILABLE' };
  }

  const baseUrl = `https://secretmanager.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/secrets`;
  const accessUrl = `${baseUrl}/${encodeURIComponent(secretId)}/versions/latest:access`;

  try {
    const res = await fetch(accessUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(3500),
    });

    if (res.ok) {
      const data = (await res.json()) as { name?: string; payload?: { data?: string } };
      const raw = data?.payload?.data ? Buffer.from(data.payload.data, 'base64').toString('utf8').trim() : '';
      const key = parseAes256KeyMaterial(raw);
      if (!key) {
        return { key: null, keyVersion: 'invalid', reason: `INVALID_SECRET_FORMAT_${secretId}` };
      }
      const keyVersion = `sm:${secretId}:latest`;
      secretKeyCache.set(secretId, { key, keyVersion, fetchedAtMs: Date.now() });
      return { key, keyVersion, reason: null };
    }

    if (res.status === 404 && allowCreate) {
      const createRes = await fetch(`${baseUrl}?secretId=${encodeURIComponent(secretId)}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ replication: { automatic: {} } }),
        signal: AbortSignal.timeout(3500),
      });

      if (!createRes.ok && createRes.status !== 409) {
        return {
          key: null,
          keyVersion: 'none',
          reason: `SECRET_CREATE_HTTP_${createRes.status}`,
        };
      }

      const generatedHexKey = crypto.randomBytes(32).toString('hex');
      const addVerRes = await fetch(`${baseUrl}/${encodeURIComponent(secretId)}:addVersion`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          payload: { data: Buffer.from(generatedHexKey, 'utf8').toString('base64') },
        }),
        signal: AbortSignal.timeout(3500),
      });

      if (!addVerRes.ok) {
        return {
          key: null,
          keyVersion: 'none',
          reason: `SECRET_ADD_VERSION_HTTP_${addVerRes.status}`,
        };
      }

      const key = Buffer.from(generatedHexKey, 'hex');
      const keyVersion = `sm:${secretId}:latest`;
      secretKeyCache.set(secretId, { key, keyVersion, fetchedAtMs: Date.now() });
      return { key, keyVersion, reason: null };
    }

    return {
      key: null,
      keyVersion: 'none',
      reason: `SECRET_ACCESS_HTTP_${res.status}_${secretId}`,
    };
  } catch (err: any) {
    return {
      key: null,
      keyVersion: 'none',
      reason: err?.message || `SECRET_MANAGER_ERROR_${secretId}`,
    };
  }
}

async function collectAvailableKeyCandidates(
  resolvePrimaryKey?: PrimaryKeyResolverFn,
  preferSecretManagerFirst = false
): Promise<{
  candidates: Array<{ key: Buffer; keyVersion: string; source: string }>;
  lastError: string | null;
}> {
  const candidates: Array<{ key: Buffer; keyVersion: string; source: string }> = [];
  let errMsg: string | null = null;

  const tryPrimary = async () => {
    if (!resolvePrimaryKey) return;
    try {
      const primary = await resolvePrimaryKey();
      if (primary?.key && primary.status?.available) {
        candidates.push({
          key: primary.key,
          keyVersion: `primary:${primary.status.keyVersion || 'sm-env-v1'}`,
          source: 'primary_terminal_encryption_key',
        });
      } else if (primary?.status?.reason) {
        errMsg = primary.status.reason;
      }
    } catch (err: any) {
      errMsg = err?.message || 'PRIMARY_KEY_RESOLVE_ERROR';
    }
  };

  const trySecretManager = async (allowCreate: boolean) => {
    if (process.env.CANDIDATE_VERIFICATION_MODE === 'true') return;
    const primarySm = await accessOrProvisionSecretManagerKey(PRIMARY_SECRET_FALLBACK_ID, false);
    if (primarySm.key) {
      candidates.push({
        key: primarySm.key,
        keyVersion: primarySm.keyVersion,
        source: `secret_manager:${PRIMARY_SECRET_FALLBACK_ID}`,
      });
    }
    const dedicatedSm = await accessOrProvisionSecretManagerKey(BROKER_PERSISTENCE_SECRET_ID, allowCreate);
    if (dedicatedSm.key) {
      candidates.push({
        key: dedicatedSm.key,
        keyVersion: dedicatedSm.keyVersion,
        source: `secret_manager:${BROKER_PERSISTENCE_SECRET_ID}`,
      });
    } else if (dedicatedSm.reason && candidates.length === 0) {
      errMsg = dedicatedSm.reason;
    }
  };

  if (preferSecretManagerFirst) {
    await trySecretManager(false);
    await tryPrimary();
  } else {
    await tryPrimary();
    if (candidates.length === 0) {
      await trySecretManager(true);
    }
  }

  return { candidates, lastError: errMsg };
}

export async function encryptBrokerAccountSecretPayload(
  payload: Record<string, unknown>,
  resolvePrimaryKey?: PrimaryKeyResolverFn
): Promise<
  | { ok: true; envelope: StoredEncryptedBrokerCreds }
  | { ok: false; errorCode: string; message: string }
> {
  const { candidates, lastError } = await collectAvailableKeyCandidates(resolvePrimaryKey, false);
  const chosen = candidates[0];
  if (!chosen) {
    lastCryptoError = lastError || 'ENCRYPTION_KEY_MISSING';
    lastCryptoSource = 'unavailable';
    console.warn(`[BrokerCredsCrypto] Unable to resolve encryption key for Firestore broker persistence: ${lastCryptoError}`);
    return {
      ok: false,
      errorCode: lastCryptoError,
      message: `No persistent encryption key available (${lastCryptoError}).`,
    };
  }

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', chosen.key, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  lastCryptoError = null;
  lastCryptoSource = chosen.source;
  return {
    ok: true,
    envelope: {
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      ciphertext: encrypted.toString('base64'),
      keyVersion: chosen.keyVersion,
    },
  };
}

export async function decryptBrokerAccountSecretPayload<T = Record<string, unknown>>(
  enc?: StoredEncryptedBrokerCreds | null,
  resolvePrimaryKey?: PrimaryKeyResolverFn
): Promise<
  | { ok: true; payload: T }
  | { ok: false; errorCode: string; message: string }
> {
  if (!enc || !enc.iv || !enc.tag || !enc.ciphertext) {
    return { ok: false, errorCode: 'NOT_CONFIGURED', message: 'No encrypted broker payload stored.' };
  }

  const preferSm = String(enc.keyVersion || '').startsWith('sm:');
  let { candidates, lastError } = await collectAvailableKeyCandidates(resolvePrimaryKey, preferSm);

  // If decrypting with primary failed to include Secret Manager candidates, fetch Secret Manager keys too
  if (candidates.length === 1 && process.env.CANDIDATE_VERIFICATION_MODE !== 'true') {
    const alt = await collectAvailableKeyCandidates(undefined, true);
    for (const c of alt.candidates) {
      if (!candidates.some(existing => existing.key.equals(c.key))) {
        candidates.push(c);
      }
    }
  }

  if (candidates.length === 0) {
    lastCryptoError = lastError || 'ENCRYPTION_KEY_MISSING';
    return {
      ok: false,
      errorCode: lastCryptoError,
      message: `Encryption key unavailable (${lastCryptoError}).`,
    };
  }

  const ivBuf = Buffer.from(enc.iv, 'base64');
  const tagBuf = Buffer.from(enc.tag, 'base64');
  const cipherBuf = Buffer.from(enc.ciphertext, 'base64');

  for (const candidate of candidates) {
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', candidate.key, ivBuf);
      decipher.setAuthTag(tagBuf);
      const plaintext = Buffer.concat([decipher.update(cipherBuf), decipher.final()]).toString('utf8');
      const parsed = JSON.parse(plaintext);
      if (parsed && typeof parsed === 'object') {
        lastCryptoError = null;
        lastCryptoSource = candidate.source;
        return { ok: true, payload: parsed as T };
      }
    } catch {
      // Try next key candidate
    }
  }

  lastCryptoError = 'DECRYPTION_FAILED';
  return {
    ok: false,
    errorCode: 'DECRYPTION_FAILED',
    message: 'Unable to decrypt stored broker credentials with available key versions.',
  };
}

export function getBrokerCredsCryptoHealth(): {
  source: string | null;
  lastError: string | null;
  cachedSecretIds: string[];
} {
  return {
    source: lastCryptoSource,
    lastError: lastCryptoError,
    cachedSecretIds: Array.from(secretKeyCache.keys()),
  };
}
