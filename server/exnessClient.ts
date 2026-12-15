import crypto, { createHash, createPrivateKey, createPublicKey, sign, KeyObject } from 'node:crypto';

export interface ExnessCredentials {
  accountId: string;
  apiKey: string;
  secretKey: string;
  discoveryBaseUrl: string;
  accessPoint?: string;
}

export interface ExnessAccountDetails {
  accountId: string;
  currency: string;
  leverage: number;
  tradeMode: string;
  accountStatus: string;
  raw: Record<string, any>;
}

export interface ExnessPositionItem {
  positionId: string;
  instrument: string;
  side: 'buy' | 'sell';
  volume: number;
  openPrice: number;
  currentPrice: number;
  profit: number;
  swap: number;
  commission: number;
  stopLoss: number | null;
  takeProfit: number | null;
  openTime: string;
  hasBrokerProfit?: boolean;
  hasBrokerCurrentPrice?: boolean;
}

export interface ExnessPendingOrderItem {
  orderId: string;
  instrument: string;
  type: string;
  side: 'buy' | 'sell';
  volume: number;
  price: number;
  stopLoss: number | null;
  takeProfit: number | null;
  positionId?: string | null;
  createdAt: string;
}

export interface ExnessTradingSnapshot {
  balance: number;
  equity: number;
  freeMargin: number;
  usedMargin: number;
  unrealizedPnl: number;
  currency: string;
  leverage?: number;
  positions: ExnessPositionItem[];
  orders: ExnessPendingOrderItem[];
  raw: Record<string, any>;
}

export interface ExnessInstrumentCondition {
  instrument: string;
  volumeMin: number;
  volumeMax: number;
  volumeStep: number;
  pointDigits: number;
  contractSize: number;
  tradeMode: string;
  raw: Record<string, any>;
}

export interface ExnessCandle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface ExnessOrderResult {
  ok: boolean;
  statusCode: number;
  operationId?: string;
  clientRequestId?: string;
  positionId?: string;
  orderId?: string;
  status?: string;
  errorCode?: string;
  error?: string;
  raw?: any;
}

const ALLOWED_EXNESS_HOST_SUFFIXES = [
  '.exness.com',
  '.exness.io',
  '.exness-api.com',
  '.exness.net',
  '.exness.org',
];

const EMPTY_BODY_SHA256_B64URL = createHash('sha256').update(Buffer.alloc(0)).digest('base64url');

// In-memory caches (zero hot-path overhead, respects Exness discovery & condition rate limits)
const accessPointCache = new Map<string, { accessPoint: string; resolvedAtMs: number }>();
const instrumentsCache = new Map<string, { instruments: string[]; fetchedAtMs: number }>();
const conditionsCache = new Map<string, { condition: ExnessInstrumentCondition; fetchedAtMs: number }>();

const ACCESS_POINT_TTL_MS = 60 * 60 * 1000; // 1 hour
const INSTRUMENTS_TTL_MS = 10 * 60 * 1000; // 10 minutes
const CONDITIONS_TTL_MS = 15 * 60 * 1000; // 15 minutes

// Known stock/index root patterns that Exness Trader API currently does not support
const EXNESS_UNSUPPORTED_INDEX_ROOTS = new Set([
  'US100',
  'USTEC',
  'NAS100',
  'US30',
  'US500',
  'SPX500',
  'DE40',
  'GER40',
  'UK100',
  'JP225',
  'HK50',
  'FR40',
  'AUS200',
]);

// Global GET-only rate-limit cooldown so a Cloudflare HTTP 429 resets cleanly instead of
// extending the ban window. Mutating trade calls (POST/PATCH/DELETE) are NEVER blocked.
let exnessGetRateLimitUntilMs = 0;
let exnessConsecutiveRateLimits = 0;

export function getExnessRateLimitRemainingMs(nowMs = Date.now()): number {
  return Math.max(0, exnessGetRateLimitUntilMs - nowMs);
}

export function isExnessRateLimitError(
  status?: number,
  errorCode?: string,
  errorMessage?: string
): boolean {
  if (status === 429) return true;
  const code = String(errorCode || '').toUpperCase();
  if (code === 'RATE_LIMITED' || code === 'HTTP_429' || code.includes('RATE_LIMIT')) return true;
  const msg = String(errorMessage || '').toLowerCase();
  return (
    msg.includes('rate-limit') ||
    msg.includes('rate limit') ||
    msg.includes('too many requests') ||
    msg.includes('website owner')
  );
}

export function validateExnessAccountId(raw: string): string {
  const cleaned = String(raw || '').trim().replace(/^#/, '');
  if (!/^[1-9][0-9]*$/.test(cleaned)) {
    throw new Error('Exness Account ID must be a positive numeric ID (e.g. 16000769807).');
  }
  try {
    if (BigInt(cleaned) > 18446744073709551615n) {
      throw new Error('Exness Account ID exceeds 64-bit unsigned integer range.');
    }
  } catch {
    throw new Error('Invalid Exness Account ID format.');
  }
  return cleaned;
}

export function validateExnessBaseUrl(raw: string): string {
  let trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error('Gateway host URL from Exness Key Management DNS widget is required.');
  }
  if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Invalid Exness Gateway URL. Copy the HTTPS host from your Exness Key Management DNS widget.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Exness host must use HTTPS.');
  }
  if (parsed.username || parsed.password || (parsed.pathname && parsed.pathname !== '/') || parsed.search || parsed.hash) {
    throw new Error('Exness Gateway host must be a clean HTTPS origin without path, query, or credentials.');
  }
  const hostLower = parsed.hostname.toLowerCase();
  const isAllowed = ALLOWED_EXNESS_HOST_SUFFIXES.some(
    suffix => hostLower === suffix.slice(1) || hostLower.endsWith(suffix)
  );
  if (!isAllowed) {
    throw new Error(
      'Host must be an official Exness API domain (e.g. *.exness.com or *.exness-api.com from your Exness DNS widget).'
    );
  }
  return parsed.origin;
}

export function loadExnessSigningKey(secretKeyText: string): KeyObject {
  const input = String(secretKeyText || '').trim();
  if (!input) {
    throw new Error('Exness Private / Secret Key is required.');
  }

  let key: KeyObject;
  if (input.startsWith('-----BEGIN PRIVATE KEY-----')) {
    key = createPrivateKey(input);
  } else if (/^[0-9a-fA-F]{128}$/.test(input)) {
    // Exness standard 128-hex format: 32-byte Ed25519 seed + 32-byte public key
    const raw = Buffer.from(input, 'hex');
    key = createPrivateKey({
      key: Buffer.concat([
        Buffer.from('302e020100300506032b657004220420', 'hex'),
        raw.subarray(0, 32),
      ]),
      format: 'der',
      type: 'pkcs8',
    });
    const publicJwk = createPublicKey(key).export({ format: 'jwk' });
    if (!Buffer.from(publicJwk.x ?? '', 'base64url').equals(raw.subarray(32))) {
      throw new Error('Exness private key public half does not match its seed. Please copy the full key again.');
    }
  } else if (/^[0-9a-fA-F]{64}$/.test(input)) {
    // 32-byte raw Ed25519 seed hex
    const rawSeed = Buffer.from(input, 'hex');
    key = createPrivateKey({
      key: Buffer.concat([
        Buffer.from('302e020100300506032b657004220420', 'hex'),
        rawSeed,
      ]),
      format: 'der',
      type: 'pkcs8',
    });
  } else {
    throw new Error('Exness Secret Key must be a 128-character hex Ed25519 private key or PKCS#8 PEM.');
  }

  if (key.asymmetricKeyType !== 'ed25519') {
    throw new Error('Expected an Ed25519 private signing key from Exness Key Management.');
  }
  return key;
}

export function buildExnessSignedHeaders(params: {
  apiKey: string;
  privateKey: KeyObject;
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  pathWithQuery: string;
  bodyText?: string;
  idempotencyKey?: string;
  timestampMs?: number;
}): Record<string, string> {
  const method = params.method.toUpperCase();
  const timestamp = params.timestampMs ?? Date.now();
  const idempotencyKey =
    method === 'GET'
      ? ''
      : (params.idempotencyKey || `ytp-${timestamp}-${crypto.randomBytes(6).toString('hex')}`);

  const bodyBuf = params.bodyText ? Buffer.from(params.bodyText, 'utf8') : null;
  const bodyHash = bodyBuf && bodyBuf.length > 0
    ? createHash('sha256').update(bodyBuf).digest('base64url')
    : EMPTY_BODY_SHA256_B64URL;

  const payload = Buffer.from(
    JSON.stringify({
      api_key: params.apiKey.trim(),
      idempotency_key: idempotencyKey,
      timestamp,
      sign_version: 1,
      method,
      path: params.pathWithQuery,
      body_hash: bodyHash,
    }),
    'utf8'
  );

  const signature = sign(null, payload, params.privateKey).toString('base64url');
  const headers: Record<string, string> = {
    'EXN-API-KEY': params.apiKey.trim(),
    'EXN-IDEMPOTENCY-KEY': idempotencyKey,
    'EXN-TIMESTAMP': String(timestamp),
    'EXN-SIGN-VERSION': '1',
    'EXN-DATA': payload.toString('base64url'),
    'EXN-SIGN': signature,
    Accept: 'application/json',
  };
  if (bodyBuf && bodyBuf.length > 0) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

async function signedExnessFetch<T = any>(params: {
  baseUrl: string;
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  pathWithQuery: string;
  apiKey: string;
  privateKey: KeyObject;
  body?: Record<string, any> | null;
  idempotencyKey?: string;
  timeoutMs?: number;
}): Promise<{ ok: boolean; status: number; data: T | null; error?: string; errorCode?: string }> {
  const safeBase = validateExnessBaseUrl(params.baseUrl);
  const bodyText = params.body ? JSON.stringify(params.body) : undefined;
  const headers = buildExnessSignedHeaders({
    apiKey: params.apiKey,
    privateKey: params.privateKey,
    method: params.method,
    pathWithQuery: params.pathWithQuery,
    bodyText,
    idempotencyKey: params.idempotencyKey,
  });

  // Short-circuit read-only GET polling during active Cloudflare 429 cooldown so the IP window resets cleanly
  if (params.method === 'GET' && Date.now() < exnessGetRateLimitUntilMs) {
    const waitSec = Math.max(1, Math.ceil((exnessGetRateLimitUntilMs - Date.now()) / 1000));
    return {
      ok: false,
      status: 429,
      data: null,
      errorCode: 'RATE_LIMITED',
      error: `Exness API rate-limit cooldown (${waitSec}s remaining).`,
    };
  }

  try {
    const response = await fetch(`${safeBase}${params.pathWithQuery}`, {
      method: params.method,
      headers,
      body: bodyText,
      redirect: 'error',
      signal: AbortSignal.timeout(params.timeoutMs ?? 15000),
    });

    const rawText = await response.text().catch(() => '');
    let parsed: any = null;
    if (rawText) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = null;
      }
    }

    if (!response.ok) {
      const errCode = String(parsed?.error_code || parsed?.code || `HTTP_${response.status}`);
      const errMsg = String(
        parsed?.error_message ||
          parsed?.message ||
          parsed?.detail ||
          (rawText && rawText.length < 220 ? rawText : `Exness API returned HTTP ${response.status}`)
      );
      if (isExnessRateLimitError(response.status, errCode, errMsg)) {
        exnessConsecutiveRateLimits = Math.min(4, exnessConsecutiveRateLimits + 1);
        const retryAfterRaw = Number(response.headers.get('retry-after') || 0);
        const backoffMs =
          Number.isFinite(retryAfterRaw) && retryAfterRaw > 0
            ? Math.min(90_000, Math.max(15_000, retryAfterRaw * 1000))
            : Math.min(60_000, 20_000 + exnessConsecutiveRateLimits * 12_000);
        exnessGetRateLimitUntilMs = Math.max(exnessGetRateLimitUntilMs, Date.now() + backoffMs);
        return {
          ok: false,
          status: 429,
          data: parsed,
          errorCode: 'RATE_LIMITED',
          error: `Exness API rate-limit cooldown (${Math.ceil(backoffMs / 1000)}s).`,
        };
      }
      return {
        ok: false,
        status: response.status,
        data: parsed,
        errorCode: errCode,
        error: errMsg,
      };
    }

    if (params.method === 'GET' && exnessConsecutiveRateLimits > 0) {
      exnessConsecutiveRateLimits = 0;
    }
    return { ok: true, status: response.status, data: parsed as T };
  } catch (err: any) {
    return {
      ok: false,
      status: 503,
      data: null,
      errorCode: 'NETWORK_ERROR',
      error: err?.message || 'Unable to reach Exness API host.',
    };
  }
}

export function clearExnessCachesForAccount(accountId: string): void {
  const id = String(accountId || '').trim();
  if (!id) return;
  accessPointCache.delete(id);
  instrumentsCache.delete(id);
  for (const key of Array.from(conditionsCache.keys())) {
    if (key.startsWith(`${id}:`)) conditionsCache.delete(key);
  }
}

export async function resolveExnessAccessPoint(
  creds: ExnessCredentials,
  forceRefresh = false
): Promise<{ ok: true; accessPoint: string } | { ok: false; status: number; error: string; errorCode?: string }> {
  let accountId: string;
  let gatewayUrl: string;
  let privateKey: KeyObject;
  try {
    accountId = validateExnessAccountId(creds.accountId);
    gatewayUrl = validateExnessBaseUrl(creds.discoveryBaseUrl);
    privateKey = loadExnessSigningKey(creds.secretKey);
  } catch (err: any) {
    return { ok: false, status: 400, error: err?.message || 'Invalid Exness credentials.' };
  }

  const cached = accessPointCache.get(accountId);
  if (!forceRefresh && cached && Date.now() - cached.resolvedAtMs < ACCESS_POINT_TTL_MS) {
    return { ok: true, accessPoint: cached.accessPoint };
  }

  if (!forceRefresh && creds.accessPoint) {
    try {
      const validAp = validateExnessBaseUrl(creds.accessPoint);
      accessPointCache.set(accountId, { accessPoint: validAp, resolvedAtMs: Date.now() });
      return { ok: true, accessPoint: validAp };
    } catch {
      // Fall through to live discovery
    }
  }

  const res = await signedExnessFetch<{ access_point?: string; account_id?: string }>({
    baseUrl: gatewayUrl,
    method: 'GET',
    pathWithQuery: `/v1/trading/access-point?account_id=${accountId}`,
    apiKey: creds.apiKey,
    privateKey,
  });

  if (!res.ok || !res.data?.access_point) {
    return {
      ok: false,
      status: res.status,
      errorCode: res.errorCode,
      error: res.error || 'Failed to discover Exness account Access Point from Gateway host.',
    };
  }

  try {
    const validAp = validateExnessBaseUrl(String(res.data.access_point));
    accessPointCache.set(accountId, { accessPoint: validAp, resolvedAtMs: Date.now() });
    return { ok: true, accessPoint: validAp };
  } catch (err: any) {
    return {
      ok: false,
      status: 502,
      error: err?.message || 'Exness discovery returned an unexpected Access Point URL.',
    };
  }
}

async function callExnessAccessPoint<T = any>(params: {
  creds: ExnessCredentials;
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  pathWithQuery: string;
  body?: Record<string, any> | null;
  idempotencyKey?: string;
}): Promise<{ ok: boolean; status: number; data: T | null; accessPoint?: string; error?: string; errorCode?: string }> {
  let privateKey: KeyObject;
  try {
    privateKey = loadExnessSigningKey(params.creds.secretKey);
  } catch (err: any) {
    return { ok: false, status: 400, data: null, error: err?.message || 'Invalid Exness private key.' };
  }

  let apRes = await resolveExnessAccessPoint(params.creds, false);
  if (!apRes.ok) {
    return { ok: false, status: apRes.status, data: null, error: apRes.error, errorCode: apRes.errorCode };
  }

  let res = await signedExnessFetch<T>({
    baseUrl: apRes.accessPoint,
    method: params.method,
    pathWithQuery: params.pathWithQuery,
    apiKey: params.creds.apiKey,
    privateKey,
    body: params.body,
    idempotencyKey: params.idempotencyKey,
  });

  // If Access Point rotated/moved (404/503), re-discover once for GET requests
  if (!res.ok && params.method === 'GET' && (res.status === 404 || res.status === 503)) {
    apRes = await resolveExnessAccessPoint(params.creds, true);
    if (apRes.ok) {
      res = await signedExnessFetch<T>({
        baseUrl: apRes.accessPoint,
        method: params.method,
        pathWithQuery: params.pathWithQuery,
        apiKey: params.creds.apiKey,
        privateKey,
        body: params.body,
        idempotencyKey: params.idempotencyKey,
      });
    }
  }

  return { ...res, accessPoint: apRes.ok ? apRes.accessPoint : undefined };
}

function num(v: any, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Parses Exness leverage values across all formats returned by Exness APIs:
 * - numeric (e.g., 500, 2000, or Exness Unlimited sentinel 2100000000)
 * - ratio strings (e.g., "1:2000", "1 : 500", "2000:1", "1/2000", "2000x")
 * - unlimited strings (e.g., "unlimited", "1:unlimited", "inf")
 * - objects (e.g., { numerator: 1, denominator: 2000 } or { value: 2000 })
 * Returns capped conservative leverage (max 2000) or `fallback` when absent/unparseable.
 */
export function parseExnessLeverage(v: any, fallback = 0): number {
  if (v == null) return fallback;
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || v <= 0) return fallback;
    return Math.max(1, Math.min(2000, Math.round(v)));
  }
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    if (!s) return fallback;
    if (s.includes('unlimit') || s.includes('inf')) return 2000;
    const ratioMatch = s.match(/(\d+(?:\.\d+)?)\s*[:/]\s*(\d+(?:\.\d+)?)/);
    if (ratioMatch) {
      const a = Number(ratioMatch[1]);
      const b = Number(ratioMatch[2]);
      const lev = Math.max(a, b);
      if (Number.isFinite(lev) && lev > 0) return Math.max(1, Math.min(2000, Math.round(lev)));
    }
    const plain = Number(s.replace(/x$/i, '').replace(/,/g, ''));
    if (Number.isFinite(plain) && plain > 0) {
      return Math.max(1, Math.min(2000, Math.round(plain)));
    }
    return fallback;
  }
  if (typeof v === 'object') {
    const cand =
      v.denominator ??
      v.leverage ??
      v.max_leverage ??
      v.ratio ??
      v.value ??
      v.numerator;
    return parseExnessLeverage(cand, fallback);
  }
  return fallback;
}

export async function getExnessAccountDetails(
  creds: ExnessCredentials
): Promise<
  | { ok: true; details: ExnessAccountDetails; accessPoint: string }
  | { ok: false; status: number; error: string; errorCode?: string }
> {
  const accountId = validateExnessAccountId(creds.accountId);
  const res = await callExnessAccessPoint<Record<string, any>>({
    creds,
    method: 'GET',
    pathWithQuery: `/v1/configuration/accounts/${accountId}/account`,
  });
  if (!res.ok || !res.data) {
    return {
      ok: false,
      status: res.status,
      errorCode: res.errorCode,
      error: res.error || 'Could not retrieve Exness account details.',
    };
  }
  const d = res.data.account || res.data;
  const parsedLeverage = parseExnessLeverage(
    d.leverage ??
      d.account_leverage ??
      d.leverage_ratio ??
      d.max_leverage ??
      d.leverage_size ??
      res.data?.leverage,
    0
  );
  return {
    ok: true,
    accessPoint: res.accessPoint || creds.accessPoint || '',
    details: {
      accountId,
      currency: String(d.currency || d.account_currency || 'USD').toUpperCase(),
      leverage: parsedLeverage,
      tradeMode: String(d.trade_mode || 'enabled'),
      accountStatus: String(d.account_status || 'active'),
      raw: d,
    },
  };
}

export function parseExnessSide(
  raw: Record<string, any>,
  entryPrice: number,
  stopLoss: number | null,
  takeProfit: number | null
): 'buy' | 'sell' {
  const explicitCandidates = [
    raw.side,
    raw.order_side,
    raw.position_side,
    raw.direction,
    raw.action,
    raw.order_type,
    raw.type,
    raw.cmd,
  ];
  let parsedExplicit: 'buy' | 'sell' | null = null;
  for (const cand of explicitCandidates) {
    if (cand == null) continue;
    if (typeof cand === 'number') {
      // MetaTrader-style numeric order/position types: 0=BUY, 1=SELL, 2=BUY_LIMIT, 3=SELL_LIMIT, 4=BUY_STOP, 5=SELL_STOP
      if (cand === 1 || cand === 3 || cand === 5) {
        parsedExplicit = 'sell';
        break;
      }
      if (cand === 0 || cand === 2 || cand === 4) {
        parsedExplicit = 'buy';
        break;
      }
      continue;
    }
    const s = String(cand).trim().toLowerCase();
    if (!s) continue;
    if (
      s === 'sell' ||
      s === 'short' ||
      s.startsWith('sell_') ||
      s.startsWith('sell ') ||
      s.endsWith('_sell') ||
      s.includes('sell') ||
      s.includes('short')
    ) {
      parsedExplicit = 'sell';
      break;
    }
    if (
      s === 'buy' ||
      s === 'long' ||
      s.startsWith('buy_') ||
      s.startsWith('buy ') ||
      s.endsWith('_buy') ||
      s.includes('buy') ||
      s.includes('long')
    ) {
      parsedExplicit = 'buy';
      break;
    }
  }

  // Geometric TP/SL invariant check:
  // On any broker, a BUY order ALWAYS has TP > entry and SL < entry; a SELL order ALWAYS has TP < entry and SL > entry.
  let geomSide: 'buy' | 'sell' | null = null;
  if (entryPrice > 0) {
    const tpSaysSell = takeProfit != null && takeProfit > 0 && takeProfit < entryPrice;
    const tpSaysBuy = takeProfit != null && takeProfit > 0 && takeProfit > entryPrice;
    const slSaysSell = stopLoss != null && stopLoss > 0 && stopLoss > entryPrice;
    const slSaysBuy = stopLoss != null && stopLoss > 0 && stopLoss < entryPrice;
    if ((tpSaysSell && !slSaysBuy) || (slSaysSell && !tpSaysBuy)) {
      geomSide = 'sell';
    } else if ((tpSaysBuy && !slSaysSell) || (slSaysBuy && !tpSaysSell)) {
      geomSide = 'buy';
    }
  }

  if (parsedExplicit) {
    // If both TP and SL are present and BOTH unanimously contradict the parsed string, trust broker TP/SL geometry
    if (
      geomSide &&
      geomSide !== parsedExplicit &&
      entryPrice > 0 &&
      takeProfit != null &&
      takeProfit > 0 &&
      stopLoss != null &&
      stopLoss > 0
    ) {
      return geomSide;
    }
    return parsedExplicit;
  }

  if (geomSide) return geomSide;
  return 'buy';
}

function parseExnessTimestampIso(raw: Record<string, any>): string {
  const candidates = [
    raw.created_at,
    raw.create_time,
    raw.created_time,
    raw.open_time,
    raw.time_setup,
    raw.setup_time,
    raw.time_created,
    raw.created,
    raw.timestamp,
    raw.time,
  ];
  for (const val of candidates) {
    if (val == null || val === '') continue;
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      const ms = val < 1e12 ? val * 1000 : val;
      const d = new Date(ms);
      if (!Number.isNaN(d.getTime())) return d.toISOString();
    } else if (typeof val === 'string') {
      const trimmed = val.trim();
      if (!trimmed) continue;
      if (/^\d+(\.\d+)?$/.test(trimmed)) {
        const n = Number(trimmed);
        if (Number.isFinite(n) && n > 0) {
          const ms = n < 1e12 ? n * 1000 : n;
          const d = new Date(ms);
          if (!Number.isNaN(d.getTime())) return d.toISOString();
        }
      }
      const parsed = Date.parse(trimmed);
      if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
    }
  }
  return new Date().toISOString();
}

export async function getExnessTradingSnapshot(
  creds: ExnessCredentials
): Promise<
  | { ok: true; snapshot: ExnessTradingSnapshot; accessPoint: string }
  | { ok: false; status: number; error: string; errorCode?: string }
> {
  const accountId = validateExnessAccountId(creds.accountId);
  const res = await callExnessAccessPoint<Record<string, any>>({
    creds,
    method: 'GET',
    pathWithQuery: `/v1/trading/accounts/${accountId}/snapshot`,
  });
  if (!res.ok || !res.data) {
    return {
      ok: false,
      status: res.status,
      errorCode: res.errorCode,
      error: res.error || 'Could not fetch Exness trading snapshot.',
    };
  }

  const root = res.data;
  const acct = root.account_state || root.account || {};
  const rawPositions = Array.isArray(root.positions) ? root.positions : [];
  const rawOrders = Array.isArray(root.orders) ? root.orders : [];

  const positions: ExnessPositionItem[] = rawPositions.map((p: any) => {
    const rawCurrentPrice =
      p.current_price ?? p.price_current ?? p.market_price ?? p.close_price ?? null;
    const rawProfit =
      p.profit ??
      p.floating_profit ??
      p.floating_pnl ??
      p.unrealized_pnl ??
      p.unrealized_profit ??
      p.net_profit ??
      p.profit_usd ??
      p.pnl ??
      p.pl ??
      null;
    const openPrice = num(p.open_price ?? p.price_open ?? p.price, 0);
    const rawSl = p.stop_loss_price ?? p.stop_loss ?? p.sl ?? null;
    const rawTp = p.take_profit_price ?? p.take_profit ?? p.tp ?? null;
    const stopLoss = rawSl != null ? num(rawSl, 0) || null : null;
    const takeProfit = rawTp != null ? num(rawTp, 0) || null : null;
    return {
      positionId: String(p.position_id ?? p.id ?? p.ticket ?? ''),
      instrument: String(p.instrument || p.symbol || ''),
      side: parseExnessSide(p, openPrice, stopLoss, takeProfit),
      volume: num(p.volume, 0),
      openPrice,
      currentPrice: rawCurrentPrice != null ? num(rawCurrentPrice, openPrice) : openPrice,
      profit: rawProfit != null ? num(rawProfit, 0) : 0,
      swap: num(p.swap, 0),
      commission: num(p.commission, 0),
      stopLoss,
      takeProfit,
      openTime: parseExnessTimestampIso(p),
      hasBrokerProfit: rawProfit != null && Number.isFinite(Number(rawProfit)),
      hasBrokerCurrentPrice: rawCurrentPrice != null && Number(rawCurrentPrice) > 0,
    };
  });

  const parsedRawOrders: ExnessPendingOrderItem[] = rawOrders.map((o: any) => {
    const price = num(o.price ?? o.order_price ?? o.open_price, 0);
    const rawSl = o.stop_loss_price ?? o.stop_loss ?? o.sl ?? null;
    const rawTp = o.take_profit_price ?? o.take_profit ?? o.tp ?? null;
    const stopLoss = rawSl != null ? num(rawSl, 0) || null : null;
    const takeProfit = rawTp != null ? num(rawTp, 0) || null : null;
    return {
      orderId: String(o.order_id ?? o.id ?? o.ticket ?? ''),
      instrument: String(o.instrument || o.symbol || ''),
      type: String(o.type || o.order_type || 'limit').toLowerCase(),
      side: parseExnessSide(o, price, stopLoss, takeProfit),
      volume: num(o.volume, 0),
      price,
      stopLoss,
      takeProfit,
      positionId: o.position_id != null && String(o.position_id).trim() ? String(o.position_id).trim() : null,
      createdAt: parseExnessTimestampIso(o),
    };
  });

  // Exness /snapshot returns position-attached SL/TP protection brackets inside raw.orders
  // (type='sltp' / linked position_id / price=0 with stopLoss or takeProfit).
  // Separate them from genuine pending entry orders and merge SL/TP onto their parent open position.
  const orders: ExnessPendingOrderItem[] = [];
  const attachedSlTpOrders: ExnessPendingOrderItem[] = [];
  for (const o of parsedRawOrders) {
    const t = (o.type || '').toLowerCase().trim();
    const isSlTpType =
      t === 'sltp' ||
      t === 'sl_tp' ||
      t === 'sl' ||
      t === 'tp' ||
      t === 'stop_loss' ||
      t === 'take_profit' ||
      t.includes('sltp') ||
      t.includes('stop_loss') ||
      t.includes('take_profit');
    const hasPositionLink = Boolean(o.positionId);
    const hasZeroEntryWithBracket =
      (!Number.isFinite(o.price) || o.price <= 0) &&
      ((o.stopLoss != null && o.stopLoss > 0) || (o.takeProfit != null && o.takeProfit > 0));
    if (isSlTpType || hasPositionLink || hasZeroEntryWithBracket) {
      attachedSlTpOrders.push(o);
    } else {
      orders.push(o);
    }
  }

  for (const bracket of attachedSlTpOrders) {
    const bracketInst = bracket.instrument.toUpperCase();
    const needsSl = bracket.stopLoss != null && bracket.stopLoss > 0;
    const needsTp = bracket.takeProfit != null && bracket.takeProfit > 0;
    const posCanAcceptBracket = (p: ExnessPositionItem): boolean =>
      (needsSl && (!p.stopLoss || p.stopLoss <= 0)) ||
      (needsTp && (!p.takeProfit || p.takeProfit <= 0));
    const bracketMatchesPosGeometry = (p: ExnessPositionItem): boolean => {
      if (p.openPrice <= 0) return true;
      if (p.side === 'buy') {
        const slOk = !needsSl || bracket.stopLoss! < p.openPrice;
        const tpOk = !needsTp || bracket.takeProfit! > p.openPrice;
        return slOk && tpOk;
      }
      const slOk = !needsSl || bracket.stopLoss! > p.openPrice;
      const tpOk = !needsTp || bracket.takeProfit! < p.openPrice;
      return slOk && tpOk;
    };

    // 1. Exact position_id match (authoritative when Exness includes position_id)
    let targetPos = bracket.positionId
      ? positions.find(p => p.positionId === bracket.positionId)
      : undefined;

    // 2. Fallback: exact openTime millisecond + instrument + side + volume match
    if (!targetPos) {
      targetPos = positions.find(
        p =>
          posCanAcceptBracket(p) &&
          p.instrument.toUpperCase() === bracketInst &&
          p.side === bracket.side &&
          Math.abs(p.volume - bracket.volume) <= 1e-6 &&
          p.openTime === bracket.createdAt
      );
    }

    // 2b. Fallback: exact openTime millisecond + instrument + volume + SL/TP geometry (handles opposite closing-side label)
    if (!targetPos) {
      targetPos = positions.find(
        p =>
          posCanAcceptBracket(p) &&
          p.instrument.toUpperCase() === bracketInst &&
          Math.abs(p.volume - bracket.volume) <= 1e-6 &&
          p.openTime === bracket.createdAt &&
          bracketMatchesPosGeometry(p)
      );
    }

    // 3. Fallback: closest openTime (within 15s) on same instrument + side + volume missing that SL/TP
    if (!targetPos) {
      const bracketTs = Date.parse(bracket.createdAt);
      let bestPos: ExnessPositionItem | undefined;
      let bestDiff = 15_000;
      for (const p of positions) {
        if (!posCanAcceptBracket(p)) continue;
        if (p.instrument.toUpperCase() !== bracketInst) continue;
        if (p.side !== bracket.side) continue;
        if (Math.abs(p.volume - bracket.volume) > 1e-6) continue;
        const posTs = Date.parse(p.openTime);
        const diff =
          Number.isFinite(bracketTs) && Number.isFinite(posTs) ? Math.abs(bracketTs - posTs) : Infinity;
        if (diff <= bestDiff) {
          bestDiff = diff;
          bestPos = p;
        }
      }
      targetPos = bestPos;
    }

    if (targetPos) {
      if (needsSl && (!targetPos.stopLoss || targetPos.stopLoss <= 0)) {
        targetPos.stopLoss = bracket.stopLoss;
      }
      if (needsTp && (!targetPos.takeProfit || targetPos.takeProfit <= 0)) {
        targetPos.takeProfit = bracket.takeProfit;
      }
    }
  }

  const balance = num(acct.balance, 0);
  const unrealizedFromPos = positions.reduce((s, p) => s + p.profit + p.swap + p.commission, 0);
  const equity = acct.equity != null ? num(acct.equity, balance + unrealizedFromPos) : balance + unrealizedFromPos;
  const usedMargin = num(acct.used_margin ?? acct.margin, 0);
  const freeMargin =
    acct.free_margin != null ? num(acct.free_margin, Math.max(0, equity - usedMargin)) : Math.max(0, equity - usedMargin);
  const rawAcctProfit =
    acct.profit ?? acct.floating_profit ?? acct.unrealized_pnl ?? acct.unrealized_profit ?? null;
  const unrealizedPnl =
    rawAcctProfit != null
      ? num(rawAcctProfit, unrealizedFromPos)
      : positions.length > 0 && unrealizedFromPos === 0 && acct.equity != null
      ? equity - balance
      : unrealizedFromPos;

  const snapshotLeverage = parseExnessLeverage(
    acct.leverage ?? acct.account_leverage ?? acct.leverage_ratio ?? acct.max_leverage ?? root?.leverage,
    0
  );

  return {
    ok: true,
    accessPoint: res.accessPoint || creds.accessPoint || '',
    snapshot: {
      balance: Number(balance.toFixed(2)),
      equity: Number(equity.toFixed(2)),
      freeMargin: Number(freeMargin.toFixed(2)),
      usedMargin: Number(usedMargin.toFixed(2)),
      unrealizedPnl: Number(unrealizedPnl.toFixed(2)),
      currency: String(acct.currency || 'USD').toUpperCase(),
      leverage: snapshotLeverage > 0 ? snapshotLeverage : undefined,
      positions,
      orders,
      raw: root,
    },
  };
}

export async function getExnessAvailableInstruments(
  creds: ExnessCredentials,
  forceRefresh = false
): Promise<{ ok: true; instruments: string[] } | { ok: false; error: string }> {
  const accountId = validateExnessAccountId(creds.accountId);
  const cached = instrumentsCache.get(accountId);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAtMs < INSTRUMENTS_TTL_MS) {
    return { ok: true, instruments: cached.instruments };
  }

  const res = await callExnessAccessPoint<any>({
    creds,
    method: 'GET',
    pathWithQuery: `/v1/configuration/accounts/${accountId}/instruments`,
  });
  if (!res.ok || !res.data) {
    return { ok: false, error: res.error || 'Failed to load Exness instruments.' };
  }

  const rawList = Array.isArray(res.data)
    ? res.data
    : Array.isArray(res.data.instruments)
      ? res.data.instruments
      : Array.isArray(res.data.items)
        ? res.data.items
        : [];

  const instruments = rawList
    .map((item: any) => (typeof item === 'string' ? item : String(item?.instrument || item?.name || '')))
    .filter((s: string) => s.length > 0);

  instrumentsCache.set(accountId, { instruments, fetchedAtMs: Date.now() });
  return { ok: true, instruments };
}

export async function getExnessInstrumentCondition(
  creds: ExnessCredentials,
  instrument: string,
  forceRefresh = false
): Promise<{ ok: true; condition: ExnessInstrumentCondition } | { ok: false; error: string }> {
  const accountId = validateExnessAccountId(creds.accountId);
  const cleanInst = String(instrument || '').trim();
  const cacheKey = `${accountId}:${cleanInst}`;
  const cached = conditionsCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAtMs < CONDITIONS_TTL_MS) {
    return { ok: true, condition: cached.condition };
  }

  const res = await callExnessAccessPoint<Record<string, any>>({
    creds,
    method: 'GET',
    pathWithQuery: `/v1/configuration/accounts/${accountId}/instruments/${encodeURIComponent(cleanInst)}/conditions`,
  });
  if (!res.ok || !res.data) {
    return { ok: false, error: res.error || `Could not fetch Exness conditions for ${cleanInst}.` };
  }

  const d = res.data.conditions || res.data;
  const condition: ExnessInstrumentCondition = {
    instrument: cleanInst,
    volumeMin: num(d.volume_min, 0.01),
    volumeMax: num(d.volume_max, 100),
    volumeStep: num(d.volume_step, 0.01),
    pointDigits: Math.max(0, Math.min(8, Math.floor(num(d.point_digits, 2)))),
    contractSize: num(d.contract_size, 100),
    tradeMode: String(d.trade_mode || 'enabled'),
    raw: d,
  };
  conditionsCache.set(cacheKey, { condition, fetchedAtMs: Date.now() });
  return { ok: true, condition };
}

export async function mapAppEpicToExnessInstrument(
  creds: ExnessCredentials,
  appEpic: string
): Promise<{ supported: true; instrument: string } | { supported: false; reason: string }> {
  const rawInput = String(appEpic || '').trim();
  const clean = rawInput.replace(/^EXN_/i, '').replace(/\s+/g, '').toUpperCase();
  const rootWithoutSuffix = clean
    .replace(/(\.M|_PRO|_I)$/i, '')
    .replace(/[MCRZ]$/i, '');
  let canonicalRoot = clean;
  if (clean === 'GOLD' || rootWithoutSuffix === 'GOLD') canonicalRoot = 'XAUUSD';
  else if (clean === 'SILVER' || rootWithoutSuffix === 'SILVER') canonicalRoot = 'XAGUSD';
  else if (clean === 'BITCOIN' || clean === 'BTC/USD' || rootWithoutSuffix === 'BTCUSD') canonicalRoot = 'BTCUSD';
  else if (clean === 'ETHEREUM' || clean === 'ETH/USD' || rootWithoutSuffix === 'ETHUSD') canonicalRoot = 'ETHUSD';
  else if (/^[A-Z]{6}$/.test(rootWithoutSuffix) || ['XAUUSD', 'XAGUSD', 'BTCUSD', 'ETHUSD', 'SOLUSD', 'USOIL', 'UKOIL', 'WTI', 'BRENT'].includes(rootWithoutSuffix)) {
    canonicalRoot = rootWithoutSuffix;
  }

  if (EXNESS_UNSUPPORTED_INDEX_ROOTS.has(canonicalRoot)) {
    return {
      supported: false,
      reason: `${canonicalRoot} is an index/stock instrument; Exness Trader API currently supports Forex, Metals, Crypto, and Energies only.`,
    };
  }

  const instRes = await getExnessAvailableInstruments(creds);
  const available = instRes.ok && Array.isArray(instRes.instruments) ? instRes.instruments : [];

  if (available.length > 0) {
    // 1. Exact match (case-insensitive) on raw stripped code first, then canonical root
    const exact = available.find(sym => sym.toUpperCase() === clean) || available.find(sym => sym.toUpperCase() === canonicalRoot);
    if (exact) return { supported: true, instrument: exact };

    // 2. Common Exness Standard / Raw / Pro suffixes & formats
    const candidates = [
      clean,
      canonicalRoot,
      `${canonicalRoot}m`,
      `${canonicalRoot}M`,
      `${canonicalRoot}c`,
      `${canonicalRoot}r`,
      `${canonicalRoot}z`,
      `${canonicalRoot}_i`,
      `${canonicalRoot}.m`,
      `${canonicalRoot}_pro`,
      ...(canonicalRoot === 'XAUUSD' ? ['GOLD', 'GOLDm', 'XAUUSDm', 'XAUUSD_i', 'XAUUSD.m'] : []),
      ...(canonicalRoot === 'XAGUSD' ? ['SILVER', 'SILVERm', 'XAGUSDm', 'XAGUSD_i', 'XAGUSD.m'] : []),
      ...(canonicalRoot === 'BTCUSD' ? ['BTC/USD', 'BTCUSDm', 'BTCUSDc', 'BTCUSDr', 'BTCUSDz', 'BTCUSD_i', 'BTCUSD.m'] : []),
      ...(canonicalRoot === 'ETHUSD' ? ['ETH/USD', 'ETHUSDm', 'ETHUSDc', 'ETHUSDr', 'ETHUSDz', 'ETHUSD_i', 'ETHUSD.m'] : []),
      ...(canonicalRoot === 'USOIL' ? ['USOILm', 'XTIUSD', 'XTIUSDm', 'USOIL_i'] : []),
    ];

    for (const cand of candidates) {
      const match = available.find(sym => sym.toUpperCase() === cand.toUpperCase());
      if (match) return { supported: true, instrument: match };
    }

    // 3. Normalized alphanumeric match (ignoring /, -, _, .)
    const cleanNorm = clean.replace(/[^A-Z0-9]/g, '');
    const rootNorm = canonicalRoot.replace(/[^A-Z0-9]/g, '');
    const normMatch = available.find(sym => {
      const symNorm = sym.toUpperCase().replace(/[^A-Z0-9]/g, '');
      return symNorm === cleanNorm || symNorm === rootNorm;
    });
    if (normMatch) return { supported: true, instrument: normMatch };

    // 4. Prefix fallback
    const prefixMatch = available.find(
      sym => sym.toUpperCase().startsWith(canonicalRoot) && sym.length <= canonicalRoot.length + 4
    );
    if (prefixMatch) return { supported: true, instrument: prefixMatch };
  }

  // Fallback: if instrument list was empty/failed or symbol wasn't explicitly found in list,
  // allow standard recognized Forex pairs, Metals (XAUUSD, XAGUSD), Crypto (BTCUSD, ETHUSD), and Energies (USOIL)
  const isRecognizedAsset =
    /^[A-Z]{6}$/.test(canonicalRoot) ||
    ['XAUUSD', 'XAGUSD', 'BTCUSD', 'ETHUSD', 'SOLUSD', 'USOIL', 'UKOIL', 'WTI', 'BRENT'].includes(canonicalRoot);

  if (isRecognizedAsset) {
    const preserved = rawInput.replace(/^EXN_/i, '').replace(/\s+/g, '');
    return { supported: true, instrument: preserved || canonicalRoot };
  }

  return {
    supported: false,
    reason: `Instrument ${clean} is not available on Exness account #${creds.accountId}.`,
  };
}

export function formatExnessVolume(rawSize: number, cond: ExnessInstrumentCondition): string {
  const minV = cond.volumeMin > 0 ? cond.volumeMin : 0.01;
  const maxV = cond.volumeMax >= minV ? cond.volumeMax : 100;
  const step = cond.volumeStep > 0 ? cond.volumeStep : 0.01;
  const clamped = Math.min(maxV, Math.max(minV, Number.isFinite(rawSize) ? rawSize : minV));
  const steps = Math.max(1, Math.round(clamped / step));
  const decimals = Math.max(0, (String(step).split('.')[1] || '').length);
  const finalVol = Math.min(maxV, Math.max(minV, Number((steps * step).toFixed(Math.min(6, decimals)))));
  return finalVol.toFixed(Math.min(6, Math.max(2, decimals)));
}

export function formatExnessPrice(price: number, cond: ExnessInstrumentCondition): string {
  return Number(price).toFixed(cond.pointDigits);
}

async function pollExnessOperationStatus(
  creds: ExnessCredentials,
  operationId: string,
  maxWaitMs = 3500
): Promise<{ status: string; positionId?: string; orderId?: string; errorCode?: string; errorMessage?: string; raw?: any }> {
  const accountId = validateExnessAccountId(creds.accountId);
  const startedAt = Date.now();
  while (Date.now() - startedAt < maxWaitMs) {
    const res = await callExnessAccessPoint<Record<string, any>>({
      creds,
      method: 'GET',
      pathWithQuery: `/v1/trading/accounts/${accountId}/operations/${encodeURIComponent(operationId)}`,
    });
    if (res.ok && res.data) {
      const d = res.data;
      const st = String(d.status || '').toLowerCase();
      if (st === 'confirmed' || st === 'success' || st === 'completed' || st === 'rejected' || st === 'failed') {
        const resolvedPosId =
          d.position_id ??
          d.position?.position_id ??
          d.position?.id ??
          d.result?.position_id ??
          d.result?.position?.position_id ??
          d.data?.position_id;
        const resolvedOrdId =
          d.order_id ??
          d.order?.order_id ??
          d.order?.id ??
          d.result?.order_id ??
          d.result?.order?.order_id ??
          d.data?.order_id ??
          d.ticket;
        return {
          status: st,
          positionId: resolvedPosId != null && String(resolvedPosId).trim() ? String(resolvedPosId) : undefined,
          orderId: resolvedOrdId != null && String(resolvedOrdId).trim() ? String(resolvedOrdId) : undefined,
          errorCode: d.error_code ? String(d.error_code) : undefined,
          errorMessage: d.error_message ? String(d.error_message) : undefined,
          raw: d,
        };
      }
    }
    await new Promise(resolve => setTimeout(resolve, 450));
  }
  return { status: 'accepted' };
}

export async function openExnessPosition(
  creds: ExnessCredentials,
  params: {
    instrument: string;
    side: 'buy' | 'sell';
    volume: number;
    stopLossPrice?: number | null;
    takeProfitPrice?: number | null;
    idempotencyKey?: string;
  }
): Promise<ExnessOrderResult> {
  const accountId = validateExnessAccountId(creds.accountId);
  const condRes = await getExnessInstrumentCondition(creds, params.instrument);
  const cond: ExnessInstrumentCondition = condRes.ok
    ? condRes.condition
    : { instrument: params.instrument, volumeMin: 0.01, volumeMax: 100, volumeStep: 0.01, pointDigits: 2, contractSize: 100, tradeMode: 'enabled', raw: {} };

  const preSnap = await getExnessTradingSnapshot(creds).catch(() => null);
  const prePosIds = new Set<string>(
    preSnap && preSnap.ok ? preSnap.snapshot.positions.map(p => p.positionId) : []
  );

  const body: Record<string, any> = {
    instrument: params.instrument,
    side: params.side,
    volume: formatExnessVolume(params.volume, cond),
  };
  if (params.stopLossPrice && params.stopLossPrice > 0) {
    body.stop_loss_price = formatExnessPrice(params.stopLossPrice, cond);
  }
  if (params.takeProfitPrice && params.takeProfitPrice > 0) {
    body.take_profit_price = formatExnessPrice(params.takeProfitPrice, cond);
  }

  const idem = params.idempotencyKey || `ytp-open-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const res = await callExnessAccessPoint<Record<string, any>>({
    creds,
    method: 'POST',
    pathWithQuery: `/v1/trading/accounts/${accountId}/positions`,
    body,
    idempotencyKey: idem,
  });

  if (!res.ok) {
    return {
      ok: false,
      statusCode: res.status,
      errorCode: res.errorCode,
      error: res.error || 'Exness market order failed.',
      raw: res.data,
    };
  }

  const operationId = res.data?.operation_id ? String(res.data.operation_id) : undefined;
  let finalPosId: string | undefined = res.data?.position_id ? String(res.data.position_id) : undefined;
  let finalStatus = String(res.data?.status || 'accepted');
  if (operationId) {
    const polled = await pollExnessOperationStatus(creds, operationId);
    finalStatus = polled.status;
    if (polled.positionId) finalPosId = polled.positionId;
    if (polled.status === 'rejected' || polled.status === 'failed') {
      return {
        ok: false,
        statusCode: 422,
        operationId,
        clientRequestId: idem,
        status: polled.status,
        errorCode: polled.errorCode,
        error: polled.errorMessage || polled.errorCode || 'Exness order rejected.',
        raw: polled.raw,
      };
    }
  }

  if (!finalPosId) {
    const targetInst = params.instrument.toUpperCase();
    const targetVol = Number(body.volume);
    const retryDelays = [250, 550, 950];
    for (const delayMs of retryDelays) {
      await new Promise(resolve => setTimeout(resolve, delayMs));
      const postSnap = await getExnessTradingSnapshot(creds).catch(() => null);
      if (postSnap && postSnap.ok) {
        const newMatch = postSnap.snapshot.positions.find(
          p =>
            !prePosIds.has(p.positionId) &&
            p.instrument.toUpperCase() === targetInst &&
            p.side === params.side &&
            Math.abs(p.volume - targetVol) <= Math.max(cond.volumeStep * 0.5, 1e-6)
        );
        if (newMatch?.positionId) {
          finalPosId = newMatch.positionId;
          break;
        }
      }
    }
  }

  return {
    ok: true,
    statusCode: res.status,
    operationId,
    clientRequestId: idem,
    positionId: finalPosId || operationId,
    status: finalStatus,
    raw: res.data,
  };
}

export async function placeExnessPendingOrder(
  creds: ExnessCredentials,
  params: {
    instrument: string;
    type: 'limit' | 'stop' | 'sltp';
    side: 'buy' | 'sell';
    volume: number;
    price: number;
    stopLossPrice?: number | null;
    takeProfitPrice?: number | null;
    positionId?: string;
    idempotencyKey?: string;
  }
): Promise<ExnessOrderResult> {
  const accountId = validateExnessAccountId(creds.accountId);
  const condRes = await getExnessInstrumentCondition(creds, params.instrument);
  const cond: ExnessInstrumentCondition = condRes.ok
    ? condRes.condition
    : { instrument: params.instrument, volumeMin: 0.01, volumeMax: 100, volumeStep: 0.01, pointDigits: 2, contractSize: 100, tradeMode: 'enabled', raw: {} };

  const preSnap = await getExnessTradingSnapshot(creds).catch(() => null);
  const preOrderIds = new Set<string>(
    preSnap && preSnap.ok ? preSnap.snapshot.orders.map(o => o.orderId) : []
  );

  const body: Record<string, any> = {
    type: params.type,
    instrument: params.instrument,
    side: params.side,
    volume: formatExnessVolume(params.volume, cond),
    price: formatExnessPrice(params.price, cond),
  };
  if (params.stopLossPrice && params.stopLossPrice > 0) {
    body.stop_loss_price = formatExnessPrice(params.stopLossPrice, cond);
  }
  if (params.takeProfitPrice && params.takeProfitPrice > 0) {
    body.take_profit_price = formatExnessPrice(params.takeProfitPrice, cond);
  }
  if (params.positionId) {
    body.position_id = params.positionId;
  }

  const idem = params.idempotencyKey || `ytp-ord-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const res = await callExnessAccessPoint<Record<string, any>>({
    creds,
    method: 'POST',
    pathWithQuery: `/v1/trading/accounts/${accountId}/orders`,
    body,
    idempotencyKey: idem,
  });

  if (!res.ok) {
    return {
      ok: false,
      statusCode: res.status,
      errorCode: res.errorCode,
      error: res.error || 'Exness pending order failed.',
      raw: res.data,
    };
  }

  const operationId = res.data?.operation_id ? String(res.data.operation_id) : undefined;
  let finalOrderId: string | undefined = res.data?.order_id ? String(res.data.order_id) : undefined;
  let finalStatus = String(res.data?.status || 'accepted');
  if (operationId) {
    const polled = await pollExnessOperationStatus(creds, operationId);
    finalStatus = polled.status;
    if (polled.orderId) finalOrderId = polled.orderId;
    if (polled.status === 'rejected' || polled.status === 'failed') {
      return {
        ok: false,
        statusCode: 422,
        operationId,
        clientRequestId: idem,
        status: polled.status,
        errorCode: polled.errorCode,
        error: polled.errorMessage || polled.errorCode || 'Exness pending order rejected.',
        raw: polled.raw,
      };
    }
  }

  // Always resolve the authoritative Exness broker order_id from live snapshot if operation status did not return it
  if (!finalOrderId) {
    const targetInst = params.instrument.toUpperCase();
    const targetPrice = Number(body.price);
    const targetVol = Number(body.volume);
    const priceTol = Math.max(10 ** -cond.pointDigits * 5, Math.abs(targetPrice) * 0.0005);
    const retryDelays = [250, 550, 950];
    for (const delayMs of retryDelays) {
      await new Promise(resolve => setTimeout(resolve, delayMs));
      const postSnap = await getExnessTradingSnapshot(creds).catch(() => null);
      if (postSnap && postSnap.ok) {
        const newMatch = postSnap.snapshot.orders.find(
          o =>
            !preOrderIds.has(o.orderId) &&
            o.instrument.toUpperCase() === targetInst &&
            o.side === params.side &&
            Math.abs(o.price - targetPrice) <= priceTol &&
            Math.abs(o.volume - targetVol) <= Math.max(cond.volumeStep * 0.5, 1e-6)
        );
        if (newMatch?.orderId) {
          finalOrderId = newMatch.orderId;
          break;
        }
      }
    }
  }

  return {
    ok: true,
    statusCode: res.status,
    operationId,
    clientRequestId: idem,
    orderId: finalOrderId || operationId,
    status: finalStatus,
    raw: res.data,
  };
}

export async function closeExnessPosition(
  creds: ExnessCredentials,
  params: { positionId: string; volume?: number; idempotencyKey?: string }
): Promise<ExnessOrderResult> {
  const accountId = validateExnessAccountId(creds.accountId);
  const posId = encodeURIComponent(String(params.positionId || '').trim());
  const qs = params.volume && params.volume > 0 ? `?volume=${encodeURIComponent(String(params.volume))}` : '';
  const idem = params.idempotencyKey || `ytp-close-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

  const res = await callExnessAccessPoint<Record<string, any>>({
    creds,
    method: 'DELETE',
    pathWithQuery: `/v1/trading/accounts/${accountId}/positions/${posId}${qs}`,
    idempotencyKey: idem,
  });

  if (!res.ok) {
    return {
      ok: false,
      statusCode: res.status,
      errorCode: res.errorCode,
      error: res.error || 'Exness close position failed.',
      raw: res.data,
    };
  }

  return {
    ok: true,
    statusCode: res.status,
    operationId: res.data?.operation_id ? String(res.data.operation_id) : undefined,
    clientRequestId: idem,
    status: String(res.data?.status || 'accepted'),
    raw: res.data,
  };
}

export async function cancelExnessOrder(
  creds: ExnessCredentials,
  params: { orderId: string; idempotencyKey?: string }
): Promise<ExnessOrderResult> {
  const accountId = validateExnessAccountId(creds.accountId);
  const ordId = encodeURIComponent(String(params.orderId || '').trim());
  const idem = params.idempotencyKey || `ytp-cancel-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

  const res = await callExnessAccessPoint<Record<string, any>>({
    creds,
    method: 'DELETE',
    pathWithQuery: `/v1/trading/accounts/${accountId}/orders/${ordId}`,
    idempotencyKey: idem,
  });

  if (!res.ok) {
    return {
      ok: false,
      statusCode: res.status,
      errorCode: res.errorCode,
      error: res.error || 'Exness cancel order failed.',
      raw: res.data,
    };
  }

  return {
    ok: true,
    statusCode: res.status,
    operationId: res.data?.operation_id ? String(res.data.operation_id) : undefined,
    clientRequestId: idem,
    status: String(res.data?.status || 'accepted'),
    raw: res.data,
  };
}

export async function modifyExnessPositionSlTp(
  creds: ExnessCredentials,
  params: {
    positionId: string;
    instrument: string;
    stopLossPrice?: number | null;
    takeProfitPrice?: number | null;
    idempotencyKey?: string;
  }
): Promise<ExnessOrderResult> {
  const accountId = validateExnessAccountId(creds.accountId);
  const posId = encodeURIComponent(String(params.positionId || '').trim());
  const condRes = await getExnessInstrumentCondition(creds, params.instrument);
  const cond: ExnessInstrumentCondition = condRes.ok
    ? condRes.condition
    : { instrument: params.instrument, volumeMin: 0.01, volumeMax: 100, volumeStep: 0.01, pointDigits: 2, contractSize: 100, tradeMode: 'enabled', raw: {} };

  const body: Record<string, any> = {};
  if (params.stopLossPrice !== undefined) {
    body.stop_loss_price =
      params.stopLossPrice && params.stopLossPrice > 0 ? formatExnessPrice(params.stopLossPrice, cond) : null;
  }
  if (params.takeProfitPrice !== undefined) {
    body.take_profit_price =
      params.takeProfitPrice && params.takeProfitPrice > 0 ? formatExnessPrice(params.takeProfitPrice, cond) : null;
  }

  const idem = params.idempotencyKey || `ytp-mod-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const res = await callExnessAccessPoint<Record<string, any>>({
    creds,
    method: 'PATCH',
    pathWithQuery: `/v1/trading/accounts/${accountId}/positions/${posId}`,
    body,
    idempotencyKey: idem,
  });

  if (!res.ok) {
    return {
      ok: false,
      statusCode: res.status,
      errorCode: res.errorCode,
      error: res.error || 'Exness modify position SL/TP failed.',
      raw: res.data,
    };
  }

  return {
    ok: true,
    statusCode: res.status,
    operationId: res.data?.operation_id ? String(res.data.operation_id) : undefined,
    clientRequestId: idem,
    positionId: String(params.positionId),
    status: String(res.data?.status || 'accepted'),
    raw: res.data,
  };
}

let preferredExnessTimeframeStyle: 'upper' | 'lower' = 'upper';

function normalizeExnessTimeframe(tfRaw: string, style: 'upper' | 'lower'): { tf: string; minutes: number } {
  const up = String(tfRaw || 'M15').trim().toUpperCase();
  const table: Record<string, { upper: string; lower: string; minutes: number }> = {
    M1: { upper: 'M1', lower: '1m', minutes: 1 },
    '1M': { upper: 'M1', lower: '1m', minutes: 1 },
    M5: { upper: 'M5', lower: '5m', minutes: 5 },
    '5M': { upper: 'M5', lower: '5m', minutes: 5 },
    M15: { upper: 'M15', lower: '15m', minutes: 15 },
    '15M': { upper: 'M15', lower: '15m', minutes: 15 },
    M30: { upper: 'M30', lower: '30m', minutes: 30 },
    '30M': { upper: 'M30', lower: '30m', minutes: 30 },
    H1: { upper: 'H1', lower: '1h', minutes: 60 },
    '1H': { upper: 'H1', lower: '1h', minutes: 60 },
    H4: { upper: 'H4', lower: '4h', minutes: 240 },
    '4H': { upper: 'H4', lower: '4h', minutes: 240 },
    D1: { upper: 'D1', lower: '1d', minutes: 1440 },
    '1D': { upper: 'D1', lower: '1d', minutes: 1440 },
  };
  const entry = table[up] || { upper: up, lower: up.toLowerCase(), minutes: 15 };
  return { tf: style === 'upper' ? entry.upper : entry.lower, minutes: entry.minutes };
}

export async function getExnessCandles(
  creds: ExnessCredentials,
  params: { instrument: string; timeframe?: string; fromIso?: string; count?: number; priceType?: 'bid' | 'ask' }
): Promise<{ ok: true; candles: ExnessCandle[] } | { ok: false; status?: number; error: string }> {
  const accountId = validateExnessAccountId(creds.accountId);
  const requestedCount = Math.max(1, Math.min(2000, params.count || 120));
  const priceType = params.priceType || 'bid';

  const firstStyle = preferredExnessTimeframeStyle;
  const altStyle: 'upper' | 'lower' = firstStyle === 'upper' ? 'lower' : 'upper';
  const primarySpec = normalizeExnessTimeframe(params.timeframe || 'M15', firstStyle);
  const nowMs = Date.now();
  const barMs = primarySpec.minutes * 60 * 1000;
  const isCrypto247 = /^(BTC|ETH|SOL|XRP|LTC|ADA|DOGE|BNB|AVAX|DOT|LINK|BCH)/i.test(
    String(params.instrument || '').trim()
  );

  const toCleanUtcIso = (msOrIso: number | string): string => {
    if (typeof msOrIso === 'string') {
      const parsed = Date.parse(msOrIso);
      if (Number.isFinite(parsed)) {
        return new Date(parsed).toISOString().replace(/\.\d{3}Z$/, 'Z');
      }
      return msOrIso.replace(/\.\d{3}Z$/, 'Z');
    }
    return new Date(msOrIso).toISOString().replace(/\.\d{3}Z$/, 'Z');
  };

  const fetchBatch = async (fromCursorIso: string, batchCount: number) => {
    const cleanFrom = toCleanUtcIso(fromCursorIso);
    const cappedCount = Math.max(1, Math.min(200, Math.round(batchCount)));
    const fetchWithTf = async (tf: string, includePriceType = true, overrideCount = cappedCount) => {
      const query =
        `instrument=${encodeURIComponent(params.instrument)}&timeframe=${encodeURIComponent(tf)}&from=${encodeURIComponent(cleanFrom)}&count=${overrideCount}` +
        (includePriceType ? `&price_type=${priceType}` : '');
      return callExnessAccessPoint<any>({
        creds,
        method: 'GET',
        pathWithQuery: `/v1/market-data/accounts/${accountId}/candles?${query}`,
      });
    };

    let res = await fetchWithTf(primarySpec.tf, true, cappedCount);
    if (!res.ok && (res.status === 400 || res.status === 422)) {
      const altSpec = normalizeExnessTimeframe(params.timeframe || 'M15', altStyle);
      if (altSpec.tf !== primarySpec.tf) {
        const retry = await fetchWithTf(altSpec.tf, true, cappedCount);
        if (retry.ok) {
          preferredExnessTimeframeStyle = altStyle;
          res = retry;
        }
      }
      if (!res.ok && (res.status === 400 || res.status === 422)) {
        const noPriceTypeRetry = await fetchWithTf(primarySpec.tf, false, Math.min(120, cappedCount));
        if (noPriceTypeRetry.ok) {
          res = noPriceTypeRetry;
        }
      }
    }
    return res;
  };

  const parseRawList = (rawData: any): ExnessCandle[] => {
    const list = Array.isArray(rawData?.candles)
      ? rawData.candles
      : Array.isArray(rawData?.data)
        ? rawData.data
        : Array.isArray(rawData?.bars)
          ? rawData.bars
          : Array.isArray(rawData?.items)
            ? rawData.items
            : Array.isArray(rawData?.rates)
              ? rawData.rates
              : Array.isArray(rawData)
                ? rawData
                : [];
    return list
      .map((c: any) => {
        if (!c || typeof c !== 'object') return { timestamp: 0, open: 0, high: 0, low: 0, close: 0, volume: 0 };
        const rawTs = c.time ?? c.timestamp ?? c.open_time ?? c.start_time ?? c.datetime ?? c.t;
        let ts = 0;
        if (typeof rawTs === 'number') {
          ts = rawTs < 1e12 ? rawTs * 1000 : rawTs;
        } else if (typeof rawTs === 'string' && /^\d+(\.\d+)?$/.test(rawTs.trim())) {
          const parsedNum = Number(rawTs.trim());
          ts = parsedNum < 1e12 ? parsedNum * 1000 : parsedNum;
        } else {
          const rawStr = String(rawTs || '').trim();
          const normalizedIso = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(rawStr)
            ? `${rawStr.replace(' ', 'T')}Z`
            : rawStr;
          ts = Date.parse(normalizedIso);
        }
        const o = num(c.open ?? c.o, 0);
        const h = num(c.high ?? c.h, o);
        const l = num(c.low ?? c.l, o);
        const cl = num(c.close ?? c.c, o);
        return {
          timestamp: Number.isFinite(ts) ? ts : 0,
          open: o,
          high: h,
          low: l,
          close: cl,
          volume: num(c.volume ?? c.v ?? c.tick_volume, 0),
        };
      })
      .filter((c: ExnessCandle) => c.timestamp > 0 && c.close > 0)
      .sort((a: ExnessCandle, b: ExnessCandle) => a.timestamp - b.timestamp);
  };

  const byTs = new Map<number, ExnessCandle>();
  const targetLiveEdgeMs = nowMs - Math.max(barMs * 2, 120_000);
  const sleepMs = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

  const ingestCandles = (list: ExnessCandle[]) => {
    let minTs = Number.MAX_SAFE_INTEGER;
    let maxTs = 0;
    let added = 0;
    for (const c of list) {
      if (c.timestamp < minTs) minTs = c.timestamp;
      if (c.timestamp > maxTs) maxTs = c.timestamp;
      const prev = byTs.get(c.timestamp);
      if (!prev) {
        byTs.set(c.timestamp, c);
        added += 1;
      } else if (c.timestamp >= nowMs - barMs * 2) {
        // Keep freshest OHLC for the live/most-recent bar
        byTs.set(c.timestamp, c);
      }
    }
    return { minTs, maxTs, added };
  };

  if (params.fromIso) {
    // Explicit forward cursor requested by caller
    let cursorIso = toCleanUtcIso(params.fromIso);
    const maxBatches = requestedCount > 500 ? 5 : requestedCount > 60 ? 3 : 2;
    for (let batch = 0; batch < maxBatches; batch++) {
      if (batch > 0) await sleepMs(180);
      const batchCount = requestedCount <= 60 ? Math.min(200, Math.max(requestedCount, 60)) : 200;
      const res = await fetchBatch(cursorIso, batchCount);
      if (!res.ok || !res.data) {
        if (batch === 0) {
          return { ok: false, error: res.error || 'Could not load Exness candles.' };
        }
        break;
      }
      const batchCandles = parseRawList(res.data);
      if (batchCandles.length === 0) break;
      const { maxTs, added } = ingestCandles(batchCandles);
      if (byTs.size >= requestedCount || maxTs >= targetLiveEdgeMs || added === 0 || maxTs <= 0) {
        break;
      }
      cursorIso = toCleanUtcIso(maxTs + 1000);
    }
  } else if (requestedCount <= 32) {
    // Incremental poll: single compact window anchored right up to `nowMs` (zero gap, 1 request)
    const pollBars = Math.max(requestedCount + 8, 24);
    const lookbackMs =
      primarySpec.minutes <= 1
        ? Math.max(20 * 60_000, pollBars * barMs * 3)
        : Math.ceil(pollBars * barMs * (isCrypto247 ? 1.15 : 1.5));
    const pollFromMs = nowMs - lookbackMs;
    const res = await fetchBatch(toCleanUtcIso(pollFromMs), Math.min(200, pollBars * 2));
    if (!res.ok || !res.data) {
      return { ok: false, status: res.status, error: res.error || 'Could not load Exness candles.' };
    }
    let batchCandles = parseRawList(res.data);
    // Weekend / daily rollover closure fallback for metals/FX/indices when recent window has 0 bars
    if (batchCandles.length === 0 && !isCrypto247) {
      const weekendFromMs = nowMs - 76 * 3600 * 1000;
      const fallbackRes = await fetchBatch(toCleanUtcIso(weekendFromMs), 200);
      if (fallbackRes.ok && fallbackRes.data) {
        batchCandles = parseRawList(fallbackRes.data);
      }
    }
    const { maxTs } = ingestCandles(batchCandles);
    // If Exness capped the page short of the live edge, chase forward in 1-2 short hops
    let forwardMaxTs = maxTs;
    for (let hop = 0; hop < 2 && forwardMaxTs > 0 && forwardMaxTs < targetLiveEdgeMs; hop++) {
      await sleepMs(140);
      const hopRes = await fetchBatch(toCleanUtcIso(forwardMaxTs + 1000), 120);
      if (!hopRes.ok || !hopRes.data) break;
      const hopCandles = parseRawList(hopRes.data);
      if (hopCandles.length === 0) break;
      const hopStats = ingestCandles(hopCandles);
      if (hopStats.added === 0 || hopStats.maxTs <= forwardMaxTs) break;
      forwardMaxTs = hopStats.maxTs;
    }
  } else {
    // Full / backfill load: fetch most recent window first and walk backward in bounded contiguous chunks
    const chunkBars = 180; // 180 x 15m = 45 hours — safely under Exness 200-bar cap & rate-limit budget
    const overlapBars = 2;
    const chunkSpanMs = chunkBars * barMs;
    const maxBackwardSteps = Math.max(1, Math.min(isCrypto247 ? 4 : 5, Math.ceil(requestedCount / 140)));
    let windowEndMs = nowMs;

    for (let step = 0; step < maxBackwardSteps; step++) {
      if (step > 0) await sleepMs(240);
      const windowStartMs = windowEndMs - chunkSpanMs;
      const res = await fetchBatch(toCleanUtcIso(windowStartMs), 200);
      if (!res.ok || !res.data) {
        if (step === 0) {
          return { ok: false, error: res.error || 'Could not load Exness candles.' };
        }
        // Preserve already-fetched contiguous recent candles instead of failing or creating gaps
        break;
      }

      const batchCandles = parseRawList(res.data);
      const { minTs, maxTs, added } = ingestCandles(batchCandles);

      // On step 0, chase up to the live edge if Exness capped the single response short of `nowMs`
      if (step === 0 && maxTs > 0 && maxTs < targetLiveEdgeMs) {
        let forwardMaxTs = maxTs;
        for (let hop = 0; hop < 2 && forwardMaxTs > 0 && forwardMaxTs < targetLiveEdgeMs; hop++) {
          await sleepMs(160);
          const hopRes = await fetchBatch(toCleanUtcIso(forwardMaxTs + 1000), 200);
          if (!hopRes.ok || !hopRes.data) break;
          const hopCandles = parseRawList(hopRes.data);
          if (hopCandles.length === 0) break;
          const hopStats = ingestCandles(hopCandles);
          if (hopStats.added === 0 || hopStats.maxTs <= forwardMaxTs) break;
          forwardMaxTs = hopStats.maxTs;
        }
      }

      if (byTs.size >= requestedCount) {
        break;
      }

      if (batchCandles.length > 0 && minTs < Number.MAX_SAFE_INTEGER && minTs < windowEndMs) {
        const nextEnd = minTs + overlapBars * barMs;
        windowEndMs = nextEnd < windowEndMs - barMs ? nextEnd : windowStartMs + overlapBars * barMs;
      } else {
        windowEndMs = windowStartMs + overlapBars * barMs;
      }

      if (step >= 2 && added === 0 && isCrypto247) {
        break;
      }
    }
  }

  const candles = Array.from(byTs.values())
    .sort((a, b) => a.timestamp - b.timestamp)
    .slice(-requestedCount);

  return { ok: true, candles };
}

export async function verifyAndSyncExnessAccount(creds: ExnessCredentials): Promise<
  | {
      ok: true;
      accessPoint: string;
      details: ExnessAccountDetails;
      snapshot: ExnessTradingSnapshot;
      instrumentsCount: number;
    }
  | { ok: false; status: number; error: string; errorCode?: string }
> {
  const detailsRes = await getExnessAccountDetails(creds);
  if (!detailsRes.ok) {
    return detailsRes;
  }

  const credsWithAp: ExnessCredentials = {
    ...creds,
    accessPoint: detailsRes.accessPoint,
  };

  const snapRes = await getExnessTradingSnapshot(credsWithAp);
  if (!snapRes.ok) {
    // If trade_mode is trading_disabled, snapshot may be unavailable while account details succeeded
    return {
      ok: true,
      accessPoint: detailsRes.accessPoint,
      details: detailsRes.details,
      snapshot: {
        balance: 0,
        equity: 0,
        freeMargin: 0,
        usedMargin: 0,
        unrealizedPnl: 0,
        currency: detailsRes.details.currency,
        positions: [],
        orders: [],
        raw: {},
      },
      instrumentsCount: 0,
    };
  }

  const instRes = await getExnessAvailableInstruments(credsWithAp, true);
  return {
    ok: true,
    accessPoint: detailsRes.accessPoint,
    details: detailsRes.details,
    snapshot: {
      ...snapRes.snapshot,
      currency: snapRes.snapshot.currency || detailsRes.details.currency,
    },
    instrumentsCount: instRes.ok ? instRes.instruments.length : 0,
  };
}
