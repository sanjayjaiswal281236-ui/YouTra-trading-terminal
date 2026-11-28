import crypto from 'node:crypto';

export type DhanProductType = 'INTRADAY' | 'CNC' | 'MARGIN';

export type DhanExchangeSegment =
  | 'NSE_EQ'
  | 'BSE_EQ'
  | 'NSE_FNO'
  | 'BSE_FNO'
  | 'MCX_COMM'
  | 'NSE_CURRENCY'
  | 'IDX_I';

export interface DhanCredentials {
  clientId: string;
  apiKey?: string;
  apiSecret?: string;
  accessToken: string;
  productType?: DhanProductType;
}

export interface DhanFundLimit {
  dhanClientId: string;
  availableBalance: number;
  sodLimit: number;
  collateralAmount: number;
  receiveableAmount: number;
  utilizedAmount: number;
  blockedPayoutAmount: number;
  withdrawableBalance: number;
  raw: Record<string, any>;
}

export interface DhanPositionItem {
  positionId: string;
  tradingSymbol: string;
  securityId: string;
  exchangeSegment: DhanExchangeSegment;
  positionType: 'LONG' | 'SHORT' | 'CLOSED';
  productType: string;
  side: 'buy' | 'sell';
  quantity: number;
  netQty: number;
  buyAvg: number;
  sellAvg: number;
  costPrice: number;
  realizedProfit: number;
  unrealizedProfit: number;
  multiplier: number;
  raw: Record<string, any>;
}

export interface DhanOrderItem {
  orderId: string;
  correlationId?: string;
  orderStatus: string;
  transactionType: 'BUY' | 'SELL';
  exchangeSegment: DhanExchangeSegment;
  productType: string;
  orderType: string;
  tradingSymbol: string;
  securityId: string;
  quantity: number;
  remainingQuantity: number;
  filledQty: number;
  price: number;
  triggerPrice: number;
  averageTradedPrice: number;
  createTime: string;
  updateTime: string;
  raw: Record<string, any>;
}

export interface DhanTradingSnapshot {
  clientId: string;
  currency: 'INR';
  balance: number;
  equity: number;
  availableMargin: number;
  usedMargin: number;
  realizedPnl: number;
  unrealizedPnl: number;
  positions: DhanPositionItem[];
  orders: DhanOrderItem[];
  fundLimit: DhanFundLimit;
}

export interface DhanInstrumentInfo {
  tradingSymbol: string;
  displayName: string;
  securityId: string;
  exchangeSegment: DhanExchangeSegment;
  instrument: string; // EQUITY | INDEX | FUTIDX | FUTSTK | OPTIDX | OPTSTK | FUTCOM | OPTFUT
  lotSize: number;
  tickSize: number;
  category: 'Shares' | 'Indices' | 'Commodities' | 'Forex' | 'Other';
  expiryDate?: string;
}

export interface DhanCandle {
  timestamp: number; // ms epoch
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface DhanQuoteData {
  securityId: string;
  exchangeSegment: DhanExchangeSegment;
  lastPrice: number;
  bid: number;
  ask: number;
  open: number;
  high: number;
  low: number;
  close: number;
  changePct: number;
  volume: number;
}

export interface DhanOrderResult {
  ok: boolean;
  statusCode: number;
  orderId?: string;
  orderStatus?: string;
  correlationId?: string;
  errorCode?: string;
  error?: string;
  raw?: any;
}

const ALLOWED_DHAN_HOSTS = new Set(['api.dhan.co', 'auth.dhan.co', 'images.dhan.co']);
const DHAN_API_BASE = 'https://api.dhan.co/v2';
const DHAN_AUTH_BASE = 'https://auth.dhan.co';
const DHAN_SCRIP_MASTER_URL = 'https://images.dhan.co/api-data/api-scrip-master.csv';

const SCRIP_MASTER_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
let scripMasterCache: DhanInstrumentInfo[] = [];
let scripMasterFetchedAtMs = 0;
let scripMasterLoadPromise: Promise<DhanInstrumentInfo[]> | null = null;

// Curated instant-load Indian Market scrips (official DhanHQ v2 Security IDs & segments)
export const CURATED_DHAN_INSTRUMENTS: DhanInstrumentInfo[] = [
  // NSE Equities (Top liquid Nifty 50 & active stocks)
  { tradingSymbol: 'RELIANCE', displayName: 'Reliance Industries Ltd', securityId: '2885', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'TCS', displayName: 'Tata Consultancy Services Ltd', securityId: '11536', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'HDFCBANK', displayName: 'HDFC Bank Ltd', securityId: '1333', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'ICICIBANK', displayName: 'ICICI Bank Ltd', securityId: '4963', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'INFY', displayName: 'Infosys Ltd', securityId: '1594', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'SBIN', displayName: 'State Bank of India', securityId: '3045', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'BHARTIARTL', displayName: 'Bharti Airtel Ltd', securityId: '10604', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'ITC', displayName: 'ITC Ltd', securityId: '1660', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'LT', displayName: 'Larsen & Toubro Ltd', securityId: '11483', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'KOTAKBANK', displayName: 'Kotak Mahindra Bank Ltd', securityId: '1922', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'AXISBANK', displayName: 'Axis Bank Ltd', securityId: '5900', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'HINDUNILVR', displayName: 'Hindustan Unilever Ltd', securityId: '1394', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'BAJFINANCE', displayName: 'Bajaj Finance Ltd', securityId: '317', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'MARUTI', displayName: 'Maruti Suzuki India Ltd', securityId: '10999', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'SUNPHARMA', displayName: 'Sun Pharmaceutical Inds', securityId: '3351', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'TATAMOTORS', displayName: 'Tata Motors Ltd', securityId: '3456', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'TATASTEEL', displayName: 'Tata Steel Ltd', securityId: '3499', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'HCLTECH', displayName: 'HCL Technologies Ltd', securityId: '7229', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'WIPRO', displayName: 'Wipro Ltd', securityId: '3787', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'M&M', displayName: 'Mahindra & Mahindra Ltd', securityId: '2031', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'ADANIENT', displayName: 'Adani Enterprises Ltd', securityId: '25', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'ADANIPORTS', displayName: 'Adani Ports & SEZ Ltd', securityId: '15083', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'NTPC', displayName: 'NTPC Ltd', securityId: '11630', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'POWERGRID', displayName: 'Power Grid Corp of India', securityId: '14977', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'TITAN', displayName: 'Titan Company Ltd', securityId: '3506', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'ULTRACEMCO', displayName: 'UltraTech Cement Ltd', securityId: '11532', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'ASIANPAINT', displayName: 'Asian Paints Ltd', securityId: '236', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'ONGC', displayName: 'Oil & Natural Gas Corp', securityId: '2475', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'COALINDIA', displayName: 'Coal India Ltd', securityId: '20374', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'JSWSTEEL', displayName: 'JSW Steel Ltd', securityId: '11723', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'TRENT', displayName: 'Trent Ltd', securityId: '1964', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'BEL', displayName: 'Bharat Electronics Ltd', securityId: '383', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'HAL', displayName: 'Hindustan Aeronautics Ltd', securityId: '2303', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'JIOFIN', displayName: 'Jio Financial Services', securityId: '18143', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'SUZLON', displayName: 'Suzlon Energy Ltd', securityId: '12018', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'IRCTC', displayName: 'IRCTC Ltd', securityId: '13611', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'BANKBARODA', displayName: 'Bank of Baroda', securityId: '4668', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'PNB', displayName: 'Punjab National Bank', securityId: '10666', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'VEDL', displayName: 'Vedanta Ltd', securityId: '3063', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'DLF', displayName: 'DLF Ltd', securityId: '14732', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'INDUSINDBK', displayName: 'IndusInd Bank Ltd', securityId: '5258', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'DRREDDY', displayName: 'Dr Reddys Laboratories', securityId: '881', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'CIPLA', displayName: 'Cipla Ltd', securityId: '694', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'TECHM', displayName: 'Tech Mahindra Ltd', securityId: '13538', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'BAJAJFINSV', displayName: 'Bajaj Finserv Ltd', securityId: '16675', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  { tradingSymbol: 'EICHERMOT', displayName: 'Eicher Motors Ltd', securityId: '910', exchangeSegment: 'NSE_EQ', instrument: 'EQUITY', lotSize: 1, tickSize: 0.05, category: 'Shares' },
  // Indian Benchmark Indices (for live Renko chart tracking)
  { tradingSymbol: 'NIFTY', displayName: 'NIFTY 50 Index (NSE)', securityId: '13', exchangeSegment: 'IDX_I', instrument: 'INDEX', lotSize: 1, tickSize: 0.05, category: 'Indices' },
  { tradingSymbol: 'BANKNIFTY', displayName: 'NIFTY BANK Index (NSE)', securityId: '25', exchangeSegment: 'IDX_I', instrument: 'INDEX', lotSize: 1, tickSize: 0.05, category: 'Indices' },
  { tradingSymbol: 'FINNIFTY', displayName: 'NIFTY FIN SERVICE Index', securityId: '27', exchangeSegment: 'IDX_I', instrument: 'INDEX', lotSize: 1, tickSize: 0.05, category: 'Indices' },
  { tradingSymbol: 'MIDCPNIFTY', displayName: 'NIFTY MIDCAP SELECT Index', securityId: '442', exchangeSegment: 'IDX_I', instrument: 'INDEX', lotSize: 1, tickSize: 0.05, category: 'Indices' },
  { tradingSymbol: 'SENSEX', displayName: 'BSE SENSEX Index', securityId: '51', exchangeSegment: 'IDX_I', instrument: 'INDEX', lotSize: 1, tickSize: 0.05, category: 'Indices' },
];

export function validateDhanClientId(raw: string): string {
  const clean = String(raw || '').trim();
  if (!/^[A-Za-z0-9_-]{4,32}$/.test(clean)) {
    throw new Error('Dhan Client ID must be 4–32 alphanumeric characters (e.g. 1100123456).');
  }
  return clean;
}

export function normalizeDhanProductType(raw?: string | null): DhanProductType {
  const up = String(raw || '').trim().toUpperCase();
  if (up === 'CNC' || up === 'MARGIN' || up === 'INTRADAY') return up;
  return 'INTRADAY';
}

function assertAllowedDhanUrl(urlStr: string): URL {
  const parsed = new URL(urlStr);
  if (parsed.protocol !== 'https:' || !ALLOWED_DHAN_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(`Blocked non-Dhan host: ${parsed.hostname}`);
  }
  return parsed;
}

async function dhanFetchJson(
  urlStr: string,
  options: {
    method: 'GET' | 'POST' | 'PUT' | 'DELETE';
    headers: Record<string, string>;
    body?: any;
    timeoutMs?: number;
  }
): Promise<{ ok: boolean; status: number; data: any; error?: string; errorCode?: string }> {
  assertAllowedDhanUrl(urlStr);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 12_000);

  try {
    const reqInit: RequestInit = {
      method: options.method,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...options.headers,
      },
      redirect: 'error',
      signal: controller.signal,
    };
    if (options.body !== undefined && options.method !== 'GET' && options.method !== 'DELETE') {
      reqInit.body = JSON.stringify(options.body);
    }

    const res = await fetch(urlStr, reqInit);
    const text = await res.text();
    let parsed: any = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = { rawText: text.slice(0, 300) };
    }

    if (!res.ok) {
      const errorCode = String(
        parsed?.errorCode || parsed?.internalErrorCode || parsed?.code || `HTTP_${res.status}`
      );
      const errorMsg = String(
        parsed?.errorMessage ||
          parsed?.internalErrorMessage ||
          parsed?.message ||
          parsed?.remarks ||
          `Dhan API error (HTTP ${res.status})`
      );
      return { ok: false, status: res.status, data: parsed, error: errorMsg, errorCode };
    }

    return { ok: true, status: res.status, data: parsed };
  } catch (err: any) {
    const isAbort = err?.name === 'AbortError';
    return {
      ok: false,
      status: 0,
      data: null,
      error: isAbort ? 'Dhan API request timed out.' : err?.message || 'Network error reaching DhanHQ API.',
      errorCode: isAbort ? 'DHAN_TIMEOUT' : 'DHAN_NETWORK_ERROR',
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Step 1 of Dhan API Key + Secret OAuth Consent Flow:
 * Generates consentAppId and returns the official Dhan login URL for 2FA authorization.
 */
export async function generateDhanConsent(params: {
  clientId: string;
  apiKey: string;
  apiSecret: string;
}): Promise<
  | { ok: true; consentAppId: string; loginUrl: string; consentAppStatus: string }
  | { ok: false; status: number; error: string; errorCode?: string }
> {
  const clientId = validateDhanClientId(params.clientId);
  const apiKey = String(params.apiKey || '').trim();
  const apiSecret = String(params.apiSecret || '').trim();
  if (!apiKey || !apiSecret) {
    return { ok: false, status: 400, error: 'Dhan API Key and API Secret are required.' };
  }

  const url = `${DHAN_AUTH_BASE}/app/generate-consent?client_id=${encodeURIComponent(clientId)}`;
  const res = await dhanFetchJson(url, {
    method: 'POST',
    headers: {
      app_id: apiKey,
      app_secret: apiSecret,
    },
  });

  if (!res.ok) {
    return {
      ok: false,
      status: res.status || 400,
      error: res.error || 'Could not generate Dhan login consent. Verify your Client ID, API Key, and API Secret.',
      errorCode: res.errorCode,
    };
  }

  const consentAppId = String(res.data?.consentAppId || '').trim();
  if (!consentAppId) {
    return {
      ok: false,
      status: 502,
      error: 'Dhan did not return a consentAppId. Verify your API Key and Client ID.',
    };
  }

  const loginUrl = `${DHAN_AUTH_BASE}/login/consentApp-login?consentAppId=${encodeURIComponent(consentAppId)}`;
  return {
    ok: true,
    consentAppId,
    loginUrl,
    consentAppStatus: String(res.data?.consentAppStatus || 'GENERATED'),
  };
}

/**
 * Extracts tokenId whether user pastes raw tokenId or full redirect callback URL (?tokenId=...).
 */
export function extractDhanTokenId(rawInput: string): string {
  const clean = String(rawInput || '').trim();
  if (!clean) return '';
  if (clean.includes('tokenId=')) {
    try {
      const parsed = new URL(clean);
      const t = parsed.searchParams.get('tokenId');
      if (t) return t.trim();
    } catch {
      const match = clean.match(/[?&]tokenId=([^&\s#]+)/i);
      if (match?.[1]) return decodeURIComponent(match[1]).trim();
    }
  }
  return clean;
}

/**
 * Step 3 of Dhan API Key + Secret OAuth Consent Flow:
 * Consumes tokenId returned by Dhan browser login to obtain live 24h JWT accessToken.
 */
export async function consumeDhanConsent(params: {
  apiKey: string;
  apiSecret: string;
  tokenId: string;
}): Promise<
  | {
      ok: true;
      accessToken: string;
      dhanClientId: string;
      dhanClientName: string;
      expiryTime: string | null;
    }
  | { ok: false; status: number; error: string; errorCode?: string }
> {
  const apiKey = String(params.apiKey || '').trim();
  const apiSecret = String(params.apiSecret || '').trim();
  const tokenId = extractDhanTokenId(params.tokenId);
  if (!apiKey || !apiSecret || !tokenId) {
    return { ok: false, status: 400, error: 'Dhan API Key, API Secret, and tokenId are required.' };
  }

  const url = `${DHAN_AUTH_BASE}/app/consumeApp-consent?tokenId=${encodeURIComponent(tokenId)}`;
  const res = await dhanFetchJson(url, {
    method: 'GET',
    headers: {
      app_id: apiKey,
      app_secret: apiSecret,
    },
  });

  if (!res.ok) {
    return {
      ok: false,
      status: res.status || 400,
      error: res.error || 'Could not consume Dhan consent tokenId. Generate a fresh login link and retry.',
      errorCode: res.errorCode,
    };
  }

  const accessToken = String(res.data?.accessToken || '').trim();
  if (!accessToken) {
    return { ok: false, status: 502, error: 'Dhan did not return an accessToken.' };
  }

  return {
    ok: true,
    accessToken,
    dhanClientId: String(res.data?.dhanClientId || '').trim(),
    dhanClientName: String(res.data?.dhanClientName || '').trim(),
    expiryTime: res.data?.expiryTime ? String(res.data.expiryTime) : null,
  };
}

/**
 * Renews an active DhanHQ v2 Access Token for another 24 hours without re-entering 2FA.
 */
export async function renewDhanAccessToken(
  creds: DhanCredentials
): Promise<
  | { ok: true; accessToken: string; expiryTime: string | null }
  | { ok: false; status: number; error: string; errorCode?: string }
> {
  const res = await dhanFetchJson(`${DHAN_API_BASE}/RenewToken`, {
    method: 'POST',
    headers: {
      'access-token': creds.accessToken,
      dhanClientId: creds.clientId,
    },
  });

  if (!res.ok) {
    return {
      ok: false,
      status: res.status || 400,
      error: res.error || 'Could not renew Dhan access token. If expired, generate a new Dhan login link.',
      errorCode: res.errorCode,
    };
  }

  const accessToken = String(res.data?.accessToken || res.data?.token || '').trim();
  if (!accessToken) {
    return { ok: false, status: 502, error: 'Dhan RenewToken did not return a refreshed token.' };
  }
  return {
    ok: true,
    accessToken,
    expiryTime: res.data?.expiryTime ? String(res.data.expiryTime) : null,
  };
}

export async function getDhanFundLimit(
  creds: DhanCredentials
): Promise<{ ok: true; fundLimit: DhanFundLimit } | { ok: false; status: number; error: string; errorCode?: string }> {
  const res = await dhanFetchJson(`${DHAN_API_BASE}/fundlimit`, {
    method: 'GET',
    headers: {
      'access-token': creds.accessToken,
      'client-id': creds.clientId,
    },
  });
  if (!res.ok || !res.data) {
    return {
      ok: false,
      status: res.status || 401,
      error: res.error || 'Failed to authenticate with DhanHQ API v2.',
      errorCode: res.errorCode,
    };
  }

  const d = res.data;
  // Note: DhanHQ API v2 officially spells this field "availabelBalance" (and may also return "availableBalance")
  const availableBalance = Number(d.availabelBalance ?? d.availableBalance ?? 0) || 0;
  const sodLimit = Number(d.sodLimit ?? availableBalance) || 0;
  const collateralAmount = Number(d.collateralAmount ?? 0) || 0;
  const receiveableAmount = Number(d.receiveableAmount ?? 0) || 0;
  const utilizedAmount = Number(d.utilizedAmount ?? d.utilisedAmount ?? 0) || 0;
  const blockedPayoutAmount = Number(d.blockedPayoutAmount ?? 0) || 0;
  const withdrawableBalance = Number(d.withdrawableBalance ?? availableBalance) || 0;

  return {
    ok: true,
    fundLimit: {
      dhanClientId: String(d.dhanClientId || creds.clientId),
      availableBalance,
      sodLimit,
      collateralAmount,
      receiveableAmount,
      utilizedAmount,
      blockedPayoutAmount,
      withdrawableBalance,
      raw: d,
    },
  };
}

export async function getDhanPositions(
  creds: DhanCredentials
): Promise<{ ok: true; positions: DhanPositionItem[] } | { ok: false; status: number; error: string; errorCode?: string }> {
  const res = await dhanFetchJson(`${DHAN_API_BASE}/positions`, {
    method: 'GET',
    headers: {
      'access-token': creds.accessToken,
      'client-id': creds.clientId,
    },
  });
  if (!res.ok) {
    return {
      ok: false,
      status: res.status || 502,
      error: res.error || 'Could not fetch Dhan positions.',
      errorCode: res.errorCode,
    };
  }
  const rawList = Array.isArray(res.data) ? res.data : [];
  const positions: DhanPositionItem[] = [];
  for (const p of rawList) {
    const netQty = Number(p?.netQty ?? 0) || 0;
    const posType = String(p?.positionType || '').toUpperCase();
    if (netQty === 0 || posType === 'CLOSED') continue;
    const secId = String(p?.securityId || '').trim();
    const seg = (String(p?.exchangeSegment || 'NSE_EQ').trim().toUpperCase() as DhanExchangeSegment) || 'NSE_EQ';
    const prod = String(p?.productType || 'INTRADAY').trim().toUpperCase();
    const side: 'buy' | 'sell' = netQty > 0 ? 'buy' : 'sell';
    const buyAvg = Number(p?.buyAvg ?? 0) || 0;
    const sellAvg = Number(p?.sellAvg ?? 0) || 0;
    const costPrice = Number(p?.costPrice ?? (side === 'buy' ? buyAvg : sellAvg)) || 0;
    positions.push({
      positionId: `dhan-pos-${seg}-${secId}-${prod}`,
      tradingSymbol: String(p?.tradingSymbol || secId).trim(),
      securityId: secId,
      exchangeSegment: seg,
      positionType: netQty > 0 ? 'LONG' : 'SHORT',
      productType: prod,
      side,
      quantity: Math.abs(netQty),
      netQty,
      buyAvg,
      sellAvg,
      costPrice,
      realizedProfit: Number(p?.realizedProfit ?? 0) || 0,
      unrealizedProfit: Number(p?.unrealizedProfit ?? 0) || 0,
      multiplier: Number(p?.multiplier ?? 1) || 1,
      raw: p,
    });
  }
  return { ok: true, positions };
}

export async function getDhanOrders(
  creds: DhanCredentials
): Promise<{ ok: true; orders: DhanOrderItem[] } | { ok: false; status: number; error: string; errorCode?: string }> {
  const res = await dhanFetchJson(`${DHAN_API_BASE}/orders`, {
    method: 'GET',
    headers: {
      'access-token': creds.accessToken,
      'client-id': creds.clientId,
    },
  });
  if (!res.ok) {
    return {
      ok: false,
      status: res.status || 502,
      error: res.error || 'Could not fetch Dhan orders.',
      errorCode: res.errorCode,
    };
  }
  const rawList = Array.isArray(res.data) ? res.data : [];
  const orders: DhanOrderItem[] = [];
  for (const o of rawList) {
    const status = String(o?.orderStatus || '').toUpperCase();
    if (!['PENDING', 'TRANSIT', 'PART_TRADED', 'MODIFIED'].includes(status)) continue;
    const orderId = String(o?.orderId || '').trim();
    if (!orderId) continue;
    orders.push({
      orderId,
      correlationId: o?.correlationId ? String(o.correlationId) : undefined,
      orderStatus: status,
      transactionType: String(o?.transactionType || 'BUY').toUpperCase() === 'SELL' ? 'SELL' : 'BUY',
      exchangeSegment: (String(o?.exchangeSegment || 'NSE_EQ').trim().toUpperCase() as DhanExchangeSegment) || 'NSE_EQ',
      productType: String(o?.productType || 'INTRADAY').trim().toUpperCase(),
      orderType: String(o?.orderType || 'LIMIT').trim().toUpperCase(),
      tradingSymbol: String(o?.tradingSymbol || o?.securityId || '').trim(),
      securityId: String(o?.securityId || '').trim(),
      quantity: Number(o?.quantity ?? 0) || 0,
      remainingQuantity: Number(o?.remainingQuantity ?? o?.quantity ?? 0) || 0,
      filledQty: Number(o?.filledQty ?? 0) || 0,
      price: Number(o?.price ?? 0) || 0,
      triggerPrice: Number(o?.triggerPrice ?? 0) || 0,
      averageTradedPrice: Number(o?.averageTradedPrice ?? 0) || 0,
      createTime: String(o?.createTime || new Date().toISOString()),
      updateTime: String(o?.updateTime || o?.createTime || new Date().toISOString()),
      raw: o,
    });
  }
  return { ok: true, orders };
}

export async function verifyAndSyncDhanAccount(
  creds: DhanCredentials
): Promise<
  | { ok: true; snapshot: DhanTradingSnapshot; instrumentsCount: number }
  | { ok: false; status: number; error: string; errorCode?: string }
> {
  const fundRes = await getDhanFundLimit(creds);
  if (!fundRes.ok) {
    return fundRes;
  }

  const [posRes, ordRes] = await Promise.all([
    getDhanPositions(creds),
    getDhanOrders(creds),
  ]);

  const positions = posRes.ok ? posRes.positions : [];
  const orders = ordRes.ok ? ordRes.orders : [];
  const f = fundRes.fundLimit;
  const realizedPnl = Number(positions.reduce((s, p) => s + (p.realizedProfit || 0), 0).toFixed(2));
  const unrealizedPnl = Number(positions.reduce((s, p) => s + (p.unrealizedProfit || 0), 0).toFixed(2));
  const balance = Number((f.sodLimit || f.availableBalance + f.utilizedAmount).toFixed(2));
  const equity = Number((f.availableBalance + f.utilizedAmount + unrealizedPnl).toFixed(2));

  const catalogCount = scripMasterCache.length > 0 ? scripMasterCache.length : CURATED_DHAN_INSTRUMENTS.length;

  return {
    ok: true,
    instrumentsCount: catalogCount,
    snapshot: {
      clientId: f.dhanClientId || creds.clientId,
      currency: 'INR',
      balance,
      equity,
      availableMargin: Number(f.availableBalance.toFixed(2)),
      usedMargin: Number(f.utilizedAmount.toFixed(2)),
      realizedPnl,
      unrealizedPnl,
      positions,
      orders,
      fundLimit: f,
    },
  };
}

export function snapDhanOrderQuantity(requestedSize: number, lotSize = 1): number {
  const step = Math.max(1, Math.round(Number(lotSize) || 1));
  const raw = Math.max(step, Math.round(Number(requestedSize) || step));
  const lots = Math.max(1, Math.round(raw / step));
  return lots * step;
}

export async function placeDhanOrder(
  creds: DhanCredentials,
  params: {
    securityId: string;
    exchangeSegment: DhanExchangeSegment;
    transactionType: 'BUY' | 'SELL';
    orderType: 'MARKET' | 'LIMIT';
    quantity: number;
    lotSize?: number;
    price?: number;
    triggerPrice?: number;
    productType?: DhanProductType;
    correlationId?: string;
  }
): Promise<DhanOrderResult> {
  if (params.exchangeSegment === 'IDX_I') {
    return {
      ok: false,
      statusCode: 400,
      errorCode: 'INDEX_NOT_DIRECTLY_TRADEABLE',
      error: 'Spot indices (IDX_I) are read-only for charts. Add the NSE_FNO Futures/Options contract to place live Dhan orders.',
    };
  }

  const qty = snapDhanOrderQuantity(params.quantity, params.lotSize || 1);
  const prod = normalizeDhanProductType(params.productType || creds.productType);
  const correlationId = (params.correlationId || `yt-${crypto.randomBytes(6).toString('hex')}`).slice(0, 25);

  const payload: Record<string, any> = {
    dhanClientId: creds.clientId,
    correlationId,
    transactionType: params.transactionType,
    exchangeSegment: params.exchangeSegment,
    productType: prod,
    orderType: params.orderType,
    validity: 'DAY',
    securityId: String(params.securityId).trim(),
    quantity: qty,
    disclosedQuantity: 0,
    price: params.orderType === 'LIMIT' ? Number(params.price || 0) : 0,
    triggerPrice: Number(params.triggerPrice || 0),
    afterMarketOrder: false,
    amoTime: 'OPEN',
    boProfitValue: 0,
    boStopLossValue: 0,
  };

  const res = await dhanFetchJson(`${DHAN_API_BASE}/orders`, {
    method: 'POST',
    headers: {
      'access-token': creds.accessToken,
      'client-id': creds.clientId,
    },
    body: payload,
  });

  if (!res.ok) {
    return {
      ok: false,
      statusCode: res.status || 422,
      correlationId,
      errorCode: res.errorCode,
      error: res.error || 'Dhan order rejected.',
      raw: res.data,
    };
  }

  return {
    ok: true,
    statusCode: res.status,
    orderId: String(res.data?.orderId || '').trim(),
    orderStatus: String(res.data?.orderStatus || 'TRANSIT'),
    correlationId,
    raw: res.data,
  };
}

export async function cancelDhanOrder(
  creds: DhanCredentials,
  orderId: string
): Promise<DhanOrderResult> {
  const cleanId = String(orderId || '').trim();
  if (!cleanId) {
    return { ok: false, statusCode: 400, error: 'Missing Dhan orderId.' };
  }
  const res = await dhanFetchJson(`${DHAN_API_BASE}/orders/${encodeURIComponent(cleanId)}`, {
    method: 'DELETE',
    headers: {
      'access-token': creds.accessToken,
      'client-id': creds.clientId,
    },
  });
  if (!res.ok) {
    return {
      ok: false,
      statusCode: res.status || 422,
      orderId: cleanId,
      errorCode: res.errorCode,
      error: res.error || 'Could not cancel Dhan order.',
      raw: res.data,
    };
  }
  return {
    ok: true,
    statusCode: res.status,
    orderId: String(res.data?.orderId || cleanId),
    orderStatus: String(res.data?.orderStatus || 'CANCELLED'),
    raw: res.data,
  };
}

export async function closeDhanPosition(
  creds: DhanCredentials,
  params: {
    securityId: string;
    exchangeSegment: DhanExchangeSegment;
    productType?: string;
    openSide: 'buy' | 'sell';
    quantity: number;
    lotSize?: number;
  }
): Promise<DhanOrderResult> {
  const oppositeSide: 'BUY' | 'SELL' = params.openSide === 'buy' ? 'SELL' : 'BUY';
  return placeDhanOrder(creds, {
    securityId: params.securityId,
    exchangeSegment: params.exchangeSegment,
    transactionType: oppositeSide,
    orderType: 'MARKET',
    quantity: Math.abs(params.quantity),
    lotSize: params.lotSize || 1,
    productType: normalizeDhanProductType(params.productType || creds.productType),
  });
}

function formatDhanDateTimeIst(date: Date): string {
  // Format as YYYY-MM-DD HH:mm:ss in IST (UTC+5:30)
  const istMs = date.getTime() + 5.5 * 60 * 60 * 1000;
  const d = new Date(istMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

export async function getDhanQuotes(
  creds: DhanCredentials,
  items: Array<{ securityId: string; exchangeSegment: DhanExchangeSegment }>
): Promise<{ ok: true; quotes: Record<string, DhanQuoteData> } | { ok: false; status: number; error: string }> {
  if (items.length === 0) return { ok: true, quotes: {} };

  const body: Record<string, number[]> = {};
  for (const item of items) {
    const numId = Number(item.securityId);
    if (!Number.isFinite(numId) || numId <= 0) continue;
    body[item.exchangeSegment] = body[item.exchangeSegment] || [];
    if (!body[item.exchangeSegment].includes(numId)) {
      body[item.exchangeSegment].push(numId);
    }
  }
  if (Object.keys(body).length === 0) return { ok: true, quotes: {} };

  let res = await dhanFetchJson(`${DHAN_API_BASE}/marketfeed/quote`, {
    method: 'POST',
    headers: {
      'access-token': creds.accessToken,
      'client-id': creds.clientId,
    },
    body,
    timeoutMs: 8000,
  });

  // Fallback to /marketfeed/ltp if quote depth endpoint returns non-200
  if (!res.ok) {
    res = await dhanFetchJson(`${DHAN_API_BASE}/marketfeed/ltp`, {
      method: 'POST',
      headers: {
        'access-token': creds.accessToken,
        'client-id': creds.clientId,
      },
      body,
      timeoutMs: 8000,
    });
  }

  if (!res.ok || !res.data?.data) {
    return {
      ok: false,
      status: res.status || 502,
      error: res.error || 'Could not fetch Dhan live market quotes.',
    };
  }

  const quotes: Record<string, DhanQuoteData> = {};
  const dataBySeg = res.data.data || {};
  for (const segKey of Object.keys(dataBySeg)) {
    const segObj = dataBySeg[segKey] || {};
    for (const secId of Object.keys(segObj)) {
      const q = segObj[secId] || {};
      const lastPrice = Number(q.last_price ?? q.LTP ?? 0) || 0;
      const ohlc = q.ohlc || {};
      const prevClose = Number(ohlc.close ?? lastPrice) || lastPrice;
      const bestBid = Number(q.depth?.buy?.[0]?.price ?? lastPrice) || lastPrice;
      const bestAsk = Number(q.depth?.sell?.[0]?.price ?? lastPrice) || lastPrice;
      const changePct =
        prevClose > 0 && lastPrice > 0 ? Number((((lastPrice - prevClose) / prevClose) * 100).toFixed(2)) : 0;

      quotes[`${segKey}:${secId}`] = {
        securityId: secId,
        exchangeSegment: segKey as DhanExchangeSegment,
        lastPrice,
        bid: bestBid > 0 ? bestBid : lastPrice,
        ask: bestAsk > 0 ? bestAsk : lastPrice,
        open: Number(ohlc.open ?? lastPrice) || lastPrice,
        high: Number(ohlc.high ?? lastPrice) || lastPrice,
        low: Number(ohlc.low ?? lastPrice) || lastPrice,
        close: prevClose,
        changePct,
        volume: Number(q.volume ?? 0) || 0,
      };
    }
  }

  return { ok: true, quotes };
}

export async function getDhanIntradayCandles(
  creds: DhanCredentials,
  params: {
    securityId: string;
    exchangeSegment: DhanExchangeSegment;
    instrument: string;
    interval?: '1' | '5' | '15' | '25' | '60';
    daysBack?: number;
    fromDateMs?: number;
    toDateMs?: number;
  }
): Promise<{ ok: true; candles: DhanCandle[] } | { ok: false; status: number; error: string }> {
  const toMs = params.toDateMs && Number.isFinite(params.toDateMs) ? params.toDateMs : Date.now();
  const days = Math.max(2, Math.min(30, params.daysBack ?? 10));
  const fromMs =
    params.fromDateMs && Number.isFinite(params.fromDateMs)
      ? Math.max(toMs - 30 * 24 * 60 * 60 * 1000, params.fromDateMs)
      : toMs - days * 24 * 60 * 60 * 1000;
  const now = new Date(toMs);
  const from = new Date(fromMs);

  const payload = {
    securityId: String(params.securityId).trim(),
    exchangeSegment: params.exchangeSegment,
    instrument: params.instrument || (params.exchangeSegment === 'IDX_I' ? 'INDEX' : 'EQUITY'),
    interval: params.interval || '15',
    oi: false,
    fromDate: formatDhanDateTimeIst(from),
    toDate: formatDhanDateTimeIst(now),
  };

  const res = await dhanFetchJson(`${DHAN_API_BASE}/charts/intraday`, {
    method: 'POST',
    headers: {
      'access-token': creds.accessToken,
      'client-id': creds.clientId,
    },
    body: payload,
    timeoutMs: 12_000,
  });

  if (!res.ok || !res.data || !Array.isArray(res.data.timestamp)) {
    return {
      ok: false,
      status: res.status || 502,
      error: res.error || 'Could not load Dhan intraday chart data.',
    };
  }

  const tsArr: number[] = res.data.timestamp || [];
  const openArr: number[] = res.data.open || [];
  const highArr: number[] = res.data.high || [];
  const lowArr: number[] = res.data.low || [];
  const closeArr: number[] = res.data.close || [];
  const volArr: number[] = res.data.volume || [];

  const candles: DhanCandle[] = [];
  for (let i = 0; i < tsArr.length; i++) {
    const rawTs = Number(tsArr[i]);
    const o = Number(openArr[i]);
    const h = Number(highArr[i]);
    const l = Number(lowArr[i]);
    const c = Number(closeArr[i]);
    if (!Number.isFinite(rawTs) || !Number.isFinite(c) || c <= 0) continue;
    const msTs = rawTs > 1e12 ? rawTs : rawTs * 1000;
    candles.push({
      timestamp: msTs,
      open: Number.isFinite(o) && o > 0 ? o : c,
      high: Number.isFinite(h) && h > 0 ? h : c,
      low: Number.isFinite(l) && l > 0 ? l : c,
      close: c,
      volume: Number(volArr[i]) || 0,
    });
  }

  candles.sort((a, b) => a.timestamp - b.timestamp);
  return { ok: true, candles };
}

function mapCsvExchangeToDhanSegment(exchId: string, segmentCode: string): DhanExchangeSegment | null {
  const ex = exchId.trim().toUpperCase();
  const seg = segmentCode.trim().toUpperCase();
  if (seg === 'I') return 'IDX_I';
  if (ex === 'NSE' && seg === 'E') return 'NSE_EQ';
  if (ex === 'BSE' && seg === 'E') return 'BSE_EQ';
  if (ex === 'NSE' && seg === 'D') return 'NSE_FNO';
  if (ex === 'BSE' && seg === 'D') return 'BSE_FNO';
  if (ex === 'MCX' && seg === 'M') return 'MCX_COMM';
  if (ex === 'NSE' && seg === 'C') return 'NSE_CURRENCY';
  return null;
}

function mapDhanSegmentCategory(seg: DhanExchangeSegment, instrument: string): DhanInstrumentInfo['category'] {
  if (seg === 'IDX_I' || instrument === 'INDEX' || instrument === 'FUTIDX' || instrument === 'OPTIDX') return 'Indices';
  if (seg === 'MCX_COMM' || instrument === 'FUTCOM' || instrument === 'OPTFUT') return 'Commodities';
  if (seg === 'NSE_CURRENCY') return 'Forex';
  return 'Shares';
}

/**
 * Lazy-loads and caches Dhan's official compact scrip master CSV so searching ANY
 * NSE Equity, BSE Equity, NSE F&O, or MCX Commodity works out of the box.
 */
async function loadDhanScripMasterCatalog(): Promise<DhanInstrumentInfo[]> {
  const now = Date.now();
  if (scripMasterCache.length > 0 && now - scripMasterFetchedAtMs < SCRIP_MASTER_TTL_MS) {
    return scripMasterCache;
  }
  if (scripMasterLoadPromise) return scripMasterLoadPromise;

  scripMasterLoadPromise = (async () => {
    try {
      assertAllowedDhanUrl(DHAN_SCRIP_MASTER_URL);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 14_000);
      const res = await fetch(DHAN_SCRIP_MASTER_URL, {
        method: 'GET',
        redirect: 'error',
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));

      if (!res.ok) return CURATED_DHAN_INSTRUMENTS;
      const csvText = await res.text();
      const lines = csvText.split(/\r?\n/);
      if (lines.length < 2) return CURATED_DHAN_INSTRUMENTS;

      const header = lines[0].split(',').map(h => h.trim().toUpperCase());
      const idxExch = header.indexOf('SEM_EXM_EXCH_ID');
      const idxSeg = header.indexOf('SEM_SEGMENT');
      const idxSecId = header.indexOf('SEM_SMST_SECURITY_ID');
      const idxInst = header.indexOf('SEM_INSTRUMENT_NAME');
      const idxSymbol = header.indexOf('SEM_TRADING_SYMBOL');
      const idxCustomName = header.indexOf('SEM_CUSTOM_SYMBOL');
      const idxFullName = header.indexOf('SM_SYMBOL_NAME');
      const idxLot = header.indexOf('SEM_LOT_UNITS');
      const idxTick = header.indexOf('SEM_TICK_SIZE');
      const idxExpiry = header.indexOf('SEM_EXPIRY_DATE');

      if (idxExch < 0 || idxSeg < 0 || idxSecId < 0 || idxSymbol < 0) {
        return CURATED_DHAN_INSTRUMENTS;
      }

      const parsed: DhanInstrumentInfo[] = [...CURATED_DHAN_INSTRUMENTS];
      const seenKey = new Set<string>(parsed.map(p => `${p.exchangeSegment}:${p.securityId}`));

      for (let i = 1; i < lines.length; i++) {
        const line = lines[i];
        if (!line) continue;
        const cols = line.split(',');
        const exchId = cols[idxExch] || '';
        const segCode = cols[idxSeg] || '';
        const segment = mapCsvExchangeToDhanSegment(exchId, segCode);
        if (!segment) continue;

        const inst = String(cols[idxInst] || '').trim().toUpperCase();
        // Keep NSE_EQ/BSE_EQ equities, IDX_I indices, NSE_FNO/MCX_COMM futures & options
        if (
          segment === 'NSE_EQ' &&
          inst !== 'EQUITY'
        ) {
          continue;
        }
        if (segment === 'BSE_EQ' && inst !== 'EQUITY') continue;
        // Skip deeply illiquid BSE_EQ if huge, keep all NSE_EQ, IDX_I, MCX_COMM futures, NSE_FNO futures
        const secId = String(cols[idxSecId] || '').trim();
        const rawSym = String(cols[idxSymbol] || '').trim().toUpperCase();
        if (!secId || !rawSym) continue;
        const key = `${segment}:${secId}`;
        if (seenKey.has(key)) continue;
        seenKey.add(key);

        const displayName = String(
          (idxCustomName >= 0 ? cols[idxCustomName] : '') ||
            (idxFullName >= 0 ? cols[idxFullName] : '') ||
            rawSym
        ).trim();
        const lotSize = Math.max(1, Math.round(Number(idxLot >= 0 ? cols[idxLot] : 1) || 1));
        const rawTick = Number(idxTick >= 0 ? cols[idxTick] : 0.05);
        const tickSize = Number.isFinite(rawTick) && rawTick > 0 ? (rawTick >= 1 ? rawTick / 100 : rawTick) : 0.05;

        parsed.push({
          tradingSymbol: rawSym.replace(/-EQ$/, ''),
          displayName: displayName || rawSym,
          securityId: secId,
          exchangeSegment: segment,
          instrument: inst || (segment === 'IDX_I' ? 'INDEX' : 'EQUITY'),
          lotSize,
          tickSize,
          category: mapDhanSegmentCategory(segment, inst),
          expiryDate: idxExpiry >= 0 && cols[idxExpiry] ? String(cols[idxExpiry]).trim() : undefined,
        });
      }

      scripMasterCache = parsed;
      scripMasterFetchedAtMs = Date.now();
      return scripMasterCache;
    } catch {
      return CURATED_DHAN_INSTRUMENTS;
    } finally {
      scripMasterLoadPromise = null;
    }
  })();

  return scripMasterLoadPromise;
}

export async function searchDhanInstruments(query: string, limit = 25): Promise<DhanInstrumentInfo[]> {
  const q = String(query || '').trim().toUpperCase();
  if (!q) return CURATED_DHAN_INSTRUMENTS.slice(0, limit);

  // Trigger background refresh of full scrip master if empty, but immediately check curated + loaded cache
  const catalog = scripMasterCache.length > 0 ? scripMasterCache : await loadDhanScripMasterCatalog();

  const exact: DhanInstrumentInfo[] = [];
  const startsWith: DhanInstrumentInfo[] = [];
  const contains: DhanInstrumentInfo[] = [];

  for (const item of catalog) {
    const symUp = item.tradingSymbol.toUpperCase();
    const nameUp = item.displayName.toUpperCase();
    if (symUp === q || item.securityId === q) {
      exact.push(item);
    } else if (symUp.startsWith(q)) {
      startsWith.push(item);
    } else if (symUp.includes(q) || nameUp.includes(q)) {
      contains.push(item);
    }
  }

  // Prefer NSE_EQ and NSE_FNO/MCX_COMM futures over deep options noise
  const rankSegment = (it: DhanInstrumentInfo) => {
    if (it.exchangeSegment === 'NSE_EQ') return 1;
    if (it.exchangeSegment === 'IDX_I') return 2;
    if (it.exchangeSegment === 'NSE_FNO' && it.instrument.startsWith('FUT')) return 3;
    if (it.exchangeSegment === 'MCX_COMM' && it.instrument.startsWith('FUT')) return 4;
    if (it.exchangeSegment === 'NSE_FNO') return 5;
    if (it.exchangeSegment === 'MCX_COMM') return 6;
    return 7;
  };

  startsWith.sort((a, b) => rankSegment(a) - rankSegment(b) || a.tradingSymbol.length - b.tradingSymbol.length);
  contains.sort((a, b) => rankSegment(a) - rankSegment(b) || a.tradingSymbol.length - b.tradingSymbol.length);

  return [...exact, ...startsWith, ...contains].slice(0, limit);
}

export async function resolveDhanInstrument(
  symbolOrKey: string,
  preferredSegment?: DhanExchangeSegment,
  preferredSecurityId?: string
): Promise<DhanInstrumentInfo | null> {
  const clean = String(symbolOrKey || '').trim().toUpperCase().replace(/^DHAN:/, '');
  const catalog = scripMasterCache.length > 0 ? scripMasterCache : await loadDhanScripMasterCatalog();

  if (preferredSecurityId && preferredSegment) {
    const byId = catalog.find(
      c => c.securityId === String(preferredSecurityId).trim() && c.exchangeSegment === preferredSegment
    );
    if (byId) return byId;
  }

  // Exact match on tradingSymbol + preferred segment
  if (preferredSegment) {
    const bySeg = catalog.find(c => c.tradingSymbol.toUpperCase() === clean && c.exchangeSegment === preferredSegment);
    if (bySeg) return bySeg;
  }

  // Exact match preferring NSE_EQ -> IDX_I -> NSE_FNO -> MCX_COMM
  const matches = catalog.filter(c => c.tradingSymbol.toUpperCase() === clean);
  if (matches.length > 0) {
    return (
      matches.find(m => m.exchangeSegment === 'NSE_EQ') ||
      matches.find(m => m.exchangeSegment === 'IDX_I') ||
      matches.find(m => m.exchangeSegment === 'NSE_FNO') ||
      matches.find(m => m.exchangeSegment === 'MCX_COMM') ||
      matches[0]
    );
  }

  return null;
}

export function clearDhanCachesForAccount(_clientId: string): void {
  // Stateless per-account HTTP calls; scrip master is shared across accounts
}
