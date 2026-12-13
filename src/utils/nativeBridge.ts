// Native Multi-Device Runtime Bridge (iPhone, iPad, Android APK, macOS DMG / .app)
// Connects installed native applications to the persistent Youtra Multi Portfolio Bot cloud backend
// without storing any broker API secrets in the client binary.

export type NativeDevicePlatform = 'iphone' | 'ipad' | 'android' | 'macbook' | 'web';

export interface NativeRuntimeInfo {
  isStandaloneApp: boolean;
  isCapacitor: boolean;
  isElectronMac: boolean;
  platform: NativeDevicePlatform;
  appId: string;
  appName: string;
  appVersion: string;
  cloudBackendUrl: string;
  deviceId: string;
}

const DEFAULT_CLOUD_BACKEND_URL =
  ((import.meta as any)?.env?.VITE_CLOUD_BACKEND_URL as string | undefined) ||
  'https://youtrabot.dynv6.net';

const STORAGE_BACKEND_URL_KEY = 'capital_renko_cloud_backend_url';
const STORAGE_DEVICE_ID_KEY = 'capital_renko_native_device_id';
const STORAGE_ACCESS_PIN_KEY = 'capital_renko_device_session_token';
const DEFAULT_API_TIMEOUT_MS = 15000;

function safeGetStorage(key: string): string | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch {
    // Ignore storage access errors in restricted WebViews
  }
  return null;
}

function safeSetStorage(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage access errors
  }
}

function safeRemoveStorage(key: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors
  }
}

export function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'server-node';
  let existing = safeGetStorage(STORAGE_DEVICE_ID_KEY);
  if (!existing) {
    existing = `dev-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
    safeSetStorage(STORAGE_DEVICE_ID_KEY, existing);
  }
  return existing;
}

export function isCapacitorRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as any;
  if (typeof w.Capacitor?.isNativePlatform === 'function' && w.Capacitor.isNativePlatform()) {
    return true;
  }
  const capPlatform = typeof w.Capacitor?.getPlatform === 'function' ? w.Capacitor.getPlatform() : w.Capacitor?.platform;
  if (capPlatform === 'ios' || capPlatform === 'android') {
    return true;
  }
  const proto = window.location?.protocol || '';
  const host = window.location?.hostname || '';
  const port = window.location?.port || '';
  if (proto === 'capacitor:' || proto === 'ionic:') {
    return true;
  }
  // Capacitor 6 Android WebView default origin: https://localhost (with empty port)
  if ((proto === 'https:' || proto === 'http:') && host === 'localhost' && port === '') {
    return true;
  }
  return false;
}

export function isElectronOrMacNativeRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as any;
  const proto = window.location?.protocol || '';
  const nav = w.navigator || (typeof navigator !== 'undefined' ? navigator : undefined);
  const ua = nav?.userAgent || '';
  return Boolean(
    w.electronAPI?.isDesktopApp ||
      w.__CAPITAL_RENKO_NATIVE_SHELL__ === 'macbook' ||
      proto === 'file:' ||
      proto === 'app:' ||
      ua.includes('CapitalRenkoMacApp') ||
      ua.includes('Electron')
  );
}

export function detectNativePlatform(): NativeDevicePlatform {
  if (typeof window === 'undefined') return 'web';
  const w = window as any;
  const nav = w.navigator || (typeof navigator !== 'undefined' ? navigator : undefined);
  const ua = nav?.userAgent || '';
  const platformStr = nav?.platform || '';
  const maxTouch = nav?.maxTouchPoints || 0;

  if (isElectronOrMacNativeRuntime()) {
    return 'macbook';
  }

  const capPlatform = typeof w.Capacitor?.getPlatform === 'function' ? w.Capacitor.getPlatform() : w.Capacitor?.platform;
  if (capPlatform === 'android' || /Android/i.test(ua)) {
    return 'android';
  }

  const isIPad = /iPad/i.test(ua) || (platformStr === 'MacIntel' && maxTouch > 1);
  if (isIPad) return 'ipad';

  if (capPlatform === 'ios' || /iPhone|iPod/i.test(ua) || window.location?.protocol === 'capacitor:') {
    return 'iphone';
  }

  if (/Macintosh|Mac OS X/i.test(ua) && maxTouch <= 1) {
    return 'macbook';
  }

  return 'web';
}

export function isNativeStandaloneWindow(): boolean {
  if (typeof window === 'undefined') return false;
  const isCap = isCapacitorRuntime();
  const isElec = isElectronOrMacNativeRuntime();
  const isStandaloneDisplay = Boolean(
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
      window.matchMedia?.('(display-mode: fullscreen)')?.matches ||
      (typeof navigator !== 'undefined' && (navigator as any).standalone === true)
  );
  return isCap || isElec || isStandaloneDisplay;
}

export function getCloudBackendUrl(): string {
  if (typeof window === 'undefined') return DEFAULT_CLOUD_BACKEND_URL;
  const saved = safeGetStorage(STORAGE_BACKEND_URL_KEY);
  if (saved && saved.startsWith('http')) {
    if (saved.includes('youtra-multi-portfolio-bot-294365060456.europe-west3.run.app')) {
      safeRemoveStorage(STORAGE_BACKEND_URL_KEY);
    } else {
      return saved.replace(/\/+$/, '');
    }
  }
  const proto = window.location?.protocol || '';
  const host = window.location?.hostname || '';
  if ((proto === 'http:' || proto === 'https:') && host !== 'localhost' && host !== '127.0.0.1' && host !== '') {
    return (window.location.origin || DEFAULT_CLOUD_BACKEND_URL).replace(/\/+$/, '');
  }
  return DEFAULT_CLOUD_BACKEND_URL.replace(/\/+$/, '');
}

export function setCloudBackendUrl(url: string): void {
  if (typeof window === 'undefined') return;
  const cleaned = url.trim().replace(/\/+$/, '');
  if (cleaned) {
    safeSetStorage(STORAGE_BACKEND_URL_KEY, cleaned);
  } else {
    safeRemoveStorage(STORAGE_BACKEND_URL_KEY);
  }
}

export function getRuntimeInfo(): NativeRuntimeInfo {
  return {
    isStandaloneApp: isNativeStandaloneWindow(),
    isCapacitor: isCapacitorRuntime(),
    isElectronMac: isElectronOrMacNativeRuntime(),
    platform: detectNativePlatform(),
    appId: 'com.sanjay.capitalrenkobot',
    appName: 'Youtra Multi Portfolio Bot',
    appVersion: '1.0.0',
    cloudBackendUrl: getCloudBackendUrl(),
    deviceId: getOrCreateDeviceId(),
  };
}

export interface ApiUnauthorizedInfo {
  status: number;
  path: string;
  code?: string;
}

let fetchInterceptorInstalled = false;
let savedOriginalFetch: typeof fetch | null = null;
let inMemoryUserAuthToken: string | null = null;
const unauthorizedListeners = new Set<(info: ApiUnauthorizedInfo) => void>();

export function getUserAuthToken(): string | null {
  return inMemoryUserAuthToken;
}

export function setUserAuthToken(token: string | null): void {
  inMemoryUserAuthToken = token && token.trim() ? token.trim() : null;
}

export function getDeviceSessionToken(): string | null {
  return safeGetStorage(STORAGE_ACCESS_PIN_KEY);
}

export function setDeviceSessionToken(token: string | null): void {
  if (token && token.trim()) {
    safeSetStorage(STORAGE_ACCESS_PIN_KEY, token.trim());
  } else {
    safeRemoveStorage(STORAGE_ACCESS_PIN_KEY);
  }
}

export function onApiUnauthorized(listener: (info: ApiUnauthorizedInfo) => void): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

function notifyUnauthorized(info: ApiUnauthorizedInfo): void {
  const isTerminalDeviceSessionError =
    info.code === 'AUTH_REQUIRED' ||
    info.code === 'SESSION_EXPIRED' ||
    info.code === 'SESSION_REVOKED' ||
    info.code === 'INVALID_SESSION';
  if (isTerminalDeviceSessionError && !info.path.startsWith('/api/users/')) {
    setDeviceSessionToken(null);
  }
  for (const listener of unauthorizedListeners) {
    try {
      listener(info);
    } catch {
      // Ignore listener errors
    }
  }
}

/**
 * Resets interceptor state for isolated unit testing only.
 */
export function __resetNativeApiBridgeForTest(): void {
  fetchInterceptorInstalled = false;
  savedOriginalFetch = null;
}

function resolveApiPath(urlStr: string): string | null {
  const originPrefix = typeof window !== 'undefined' ? window.location?.origin || '' : '';
  if (urlStr.startsWith('/api/') || urlStr.startsWith('api/')) {
    return urlStr.startsWith('/') ? urlStr : `/${urlStr}`;
  }
  if (originPrefix && urlStr.startsWith(`${originPrefix}/api/`)) {
    return urlStr.slice(originPrefix.length);
  }
  return null;
}

async function executeApiFetch(
  baseFetch: typeof fetch,
  input: RequestInfo | URL,
  init?: RequestInit,
  timeoutMs: number = DEFAULT_API_TIMEOUT_MS
): Promise<Response> {
  const isRequestObj = typeof Request !== 'undefined' && input instanceof Request;
  const urlStr =
    typeof input === 'string'
      ? input
      : input instanceof URL
      ? input.toString()
      : isRequestObj
      ? input.url
      : String(input);

  const relativeApiPath = resolveApiPath(urlStr);
  if (!relativeApiPath) {
    return baseFetch(input, init);
  }

  const host = typeof window !== 'undefined' ? window.location?.hostname || '' : '';
  const isNativeShell = isCapacitorRuntime() || isElectronOrMacNativeRuntime() || host === '';

  // In normal web browsers (including Cloud Run and AI Studio preview), ALWAYS stay same-origin for /api/*
  // so a stale saved localStorage backend URL from native app setup can never cause CORS / "Failed to fetch" errors.
  const targetUrl = isNativeShell ? `${getCloudBackendUrl()}${relativeApiPath}` : relativeApiPath;

  const mergedHeaders = new Headers(isRequestObj ? input.headers : undefined);
  if (init?.headers) {
    const initHeaders = new Headers(init.headers);
    initHeaders.forEach((value, key) => {
      mergedHeaders.set(key, value);
    });
  }

  mergedHeaders.set('X-App-Bundle-Id', 'com.sanjay.capitalrenkobot');
  mergedHeaders.set('X-Client-Platform', detectNativePlatform());
  mergedHeaders.set('X-Client-Device-Id', getOrCreateDeviceId());
  if (!mergedHeaders.has('X-Requested-With')) {
    mergedHeaders.set('X-Requested-With', 'XMLHttpRequest');
  }

  const userToken = getUserAuthToken();
  if (userToken) {
    if (!mergedHeaders.has('X-User-Auth-Token')) {
      mergedHeaders.set('X-User-Auth-Token', userToken);
    }
    if (!mergedHeaders.has('Authorization')) {
      mergedHeaders.set('Authorization', `Bearer ${userToken}`);
    }
  }

  const sessionToken = getDeviceSessionToken();
  if (sessionToken) {
    if (!mergedHeaders.has('X-Device-Session-Token')) {
      mergedHeaders.set('X-Device-Session-Token', sessionToken);
    }
    if (!mergedHeaders.has('Authorization')) {
      mergedHeaders.set('Authorization', `Bearer ${sessionToken}`);
    }
  }

  const finalInit: RequestInit = {
    ...(isRequestObj
      ? {
          method: input.method,
          mode: input.mode,
          cache: input.cache,
          redirect: input.redirect,
          referrer: input.referrer,
          integrity: input.integrity,
        }
      : {}),
    ...init,
    credentials: init?.credentials ?? (isRequestObj ? input.credentials : 'include'),
    headers: mergedHeaders,
  };

  if (isRequestObj && finalInit.body === undefined && input.method !== 'GET' && input.method !== 'HEAD') {
    try {
      finalInit.body = await input.clone().arrayBuffer();
    } catch {
      // Body already consumed or empty
    }
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const callerSignal = init?.signal || (isRequestObj ? input.signal : undefined);
  let timeoutId: ReturnType<typeof setTimeout> | null = null;

  if (controller) {
    if (callerSignal) {
      if (callerSignal.aborted) {
        controller.abort(callerSignal.reason);
      } else {
        callerSignal.addEventListener('abort', () => controller.abort(callerSignal.reason), { once: true });
      }
    }
    if (timeoutMs > 0) {
      timeoutId = setTimeout(() => {
        controller.abort(new Error(`API request timed out after ${timeoutMs}ms: ${relativeApiPath}`));
      }, timeoutMs);
    }
    finalInit.signal = controller.signal;
  }

  try {
    const response = await baseFetch(targetUrl, finalInit);
    const isAuthLoginOrSession =
      relativeApiPath.startsWith('/api/auth/login') ||
      relativeApiPath.startsWith('/api/auth/session') ||
      relativeApiPath.startsWith('/api/users/login') ||
      relativeApiPath.startsWith('/api/users/register') ||
      relativeApiPath.startsWith('/api/users/google-login') ||
      relativeApiPath.startsWith('/api/users/claim-admin');
    if (response.status === 401 && !isAuthLoginOrSession) {
      let code: string | undefined;
      try {
        const data = await response.clone().json();
        if (typeof data?.code === 'string') {
          code = data.code;
        }
      } catch {
        // Non-JSON 401 response
      }
      const isBrokerEndpoint =
        relativeApiPath.startsWith('/api/brokers/') ||
        relativeApiPath.startsWith('/api/members') ||
        relativeApiPath.startsWith('/api/setup/');
      if (!isBrokerEndpoint || code === 'USER_AUTH_REQUIRED') {
        notifyUnauthorized({ status: response.status, path: relativeApiPath, code });
      }
    }
    return response;
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
  }
}

/**
 * Authenticated API fetch helper used across all components and native WebViews.
 * Never mutates window.fetch and sends one canonical request with auth headers/cookies + timeout.
 */
export async function apiFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
  timeoutMs: number = DEFAULT_API_TIMEOUT_MS
): Promise<Response> {
  const baseFetch =
    savedOriginalFetch ||
    (typeof window !== 'undefined' && typeof window.fetch === 'function'
      ? window.fetch.bind(window)
      : fetch);
  return executeApiFetch(baseFetch, input, init, timeoutMs);
}

/**
 * Downloads a protected backend asset (/api/export/*, /api/native-packages/*)
 * using authenticated headers/cookies and triggers a local file save.
 */
export async function downloadProtectedApiFile(apiPath: string, fallbackFilename: string): Promise<void> {
  const res = await apiFetch(apiPath, { method: 'GET' }, 60000);
  if (!res.ok) {
    let msg = `Download failed (HTTP ${res.status})`;
    try {
      const errData = await res.json();
      if (errData?.error) msg = errData.error;
    } catch {
      // Ignore parse error
    }
    throw new Error(msg);
  }
  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = fallbackFilename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } finally {
    setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
  }
}

/**
 * Safely installs a transparent fetch wrapper when running inside a native
 * iPhone IPA, iPad IPA, Android APK, or MacBook DMG (.app) or when a custom
 * backend URL is configured.
 *
 * - Handles `Window.prototype.fetch` getter-only properties via `Object.defineProperty`.
 * - Detects Capacitor iOS (`capacitor://localhost`), Capacitor Android (`https://localhost` / `Capacitor.getPlatform() === 'android'`), and macOS Electron/WKWebView.
 * - Preserves `Request` method, headers, and body when `fetch(new Request(...))` is called without `init`.
 * - Enforces an `AbortController` request timeout (`15000ms`) and safe error handling.
 * - Prevents duplicate interception or duplicate network requests.
 */
export function installNativeApiBridge(timeoutMs: number = DEFAULT_API_TIMEOUT_MS): void {
  if (typeof window === 'undefined') return;
  if (fetchInterceptorInstalled || Boolean((window.fetch as any)?.__capitalRenkoWrapped__)) {
    fetchInterceptorInstalled = true;
    return;
  }

  const isNativeShell = isCapacitorRuntime() || isElectronOrMacNativeRuntime();

  // In ordinary web browsers, leave native window.fetch completely untouched
  if (!isNativeShell) {
    fetchInterceptorInstalled = true;
    return;
  }

  if (typeof window.fetch !== 'function') return;
  const originalFetch = window.fetch.bind(window);
  savedOriginalFetch = originalFetch;

  const wrappedFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    return executeApiFetch(originalFetch, input, init, timeoutMs);
  };

  Object.defineProperty(wrappedFetch, '__capitalRenkoWrapped__', {
    value: true,
    enumerable: false,
    configurable: true,
  });

  try {
    // Use Object.defineProperty on the window instance first so a getter-only property
    // inherited from Window.prototype is cleanly shadowed without invoking the prototype setter
    Object.defineProperty(window, 'fetch', {
      value: wrappedFetch,
      configurable: true,
      writable: true,
    });
    fetchInterceptorInstalled = true;
  } catch {
    try {
      const ownDesc = Object.getOwnPropertyDescriptor(window, 'fetch');
      if (ownDesc && ownDesc.writable) {
        window.fetch = wrappedFetch;
        fetchInterceptorInstalled = true;
      }
    } catch {
      // Non-configurable, non-writable window.fetch in locked sandbox; leave untouched
      fetchInterceptorInstalled = true;
    }
  }
}
