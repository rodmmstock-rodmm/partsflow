// Development uses the same-origin Vite proxy. Production on Vercel always
// talks directly to the Render backend so stale Vercel env vars cannot route
// requests back to /api and trigger a static-host 405. Packaged Local Edition
// builds can still override VITE_API_BASE_URL=/api.
const PRODUCTION_API_BASE = "https://partsflow-backend.onrender.com/api";
const ENV_API_BASE = (import.meta.env.VITE_API_BASE_URL || "").trim();
const IS_VERCEL_HOST = typeof window !== "undefined" && window.location.hostname.endsWith(".vercel.app");
const API_BASE = import.meta.env.DEV
  ? "/api"
  : (IS_VERCEL_HOST ? PRODUCTION_API_BASE : (ENV_API_BASE || PRODUCTION_API_BASE));

const TOKEN_KEY = "partsflow_auth_token";

export function isMobileClient() {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }
  const userAgent = navigator.userAgent || "";
  const mobileUserAgent =
    navigator.userAgentData?.mobile === true ||
    /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent) ||
    (/Macintosh/i.test(userAgent) && navigator.maxTouchPoints > 1);
  const mobileViewport =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(max-width: 767px)").matches;
  return mobileUserAgent || mobileViewport;
}

// -----------------------------------------------------------------------------
// Lightweight client-side API cache
// -----------------------------------------------------------------------------
const apiCache = new Map();
const inFlightGets = new Map();

const DEFAULT_GET_TTL = 60 * 1000;

function normalizePath(path) {
  return String(path || "");
}

function getCacheTtl(path) {
  const p = normalizePath(path).toLowerCase();
  if (p.includes("/options/")) return 10 * 60 * 1000;
  if (
    p.includes("/suppliers") ||
    p.includes("/vendor") ||
    p.includes("/machines") ||
    p.includes("/employees") ||
    p.includes("/roles") ||
    p.includes("/role")
  ) return 5 * 60 * 1000;

  if (p.includes("/history") || p.includes("/orders") || p.includes("/order")) {
    return 30 * 1000;
  }
  return DEFAULT_GET_TTL;
}

function canCacheGet(path) {
  const p = normalizePath(path).toLowerCase();
  if (p.includes("/auth/") || p.includes("/oauth/")) return false;
  return true;
}

function readCache(path) {
  const entry = apiCache.get(path);
  if (!entry) return undefined;
  if (Date.now() >= entry.expiresAt) {
    apiCache.delete(path);
    return undefined;
  }
  return entry.data;
}

function writeCache(path, data) {
  apiCache.set(path, { data, expiresAt: Date.now() + getCacheTtl(path) });
}

export function invalidateApiCache(prefixes = null) {
  if (!prefixes) {
    apiCache.clear();
    return;
  }
  const list = Array.isArray(prefixes) ? prefixes : [prefixes];
  for (const key of apiCache.keys()) {
    if (list.some((prefix) => key.startsWith(prefix))) apiCache.delete(key);
  }
}

// Lets other layers (e.g. the shared /options/ master-data provider) react to
// a successful write without api.js having to know about them.
const writeListeners = new Set();

export function onApiWrite(listener) {
  writeListeners.add(listener);
  return () => writeListeners.delete(listener);
}

function announceWrite(path, method, body) {
  for (const listener of [...writeListeners]) {
    try {
      listener({ path: normalizePath(path), method, body });
    } catch {
      // A misbehaving listener must never break the save that triggered it.
    }
  }
}

export function clearApiCache() {
  apiCache.clear();
  inFlightGets.clear();
}

export function getAuthToken() {
  try {
    const token = sessionStorage.getItem(TOKEN_KEY);
    if (token) return token;
  } catch {
    // Try persistent mobile storage below.
  }
  try {
    return localStorage.getItem(TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

export function setAuthToken(token, persistent = isMobileClient()) {
  if (!token) {
    try {
      sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      // Ignore storage errors.
    }
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      // Ignore storage errors.
    }
    return;
  }

  if (persistent) {
    let stored = false;
    try {
      localStorage.setItem(TOKEN_KEY, token);
      stored = true;
    } catch {
      // Fall back to session storage when persistent storage is unavailable.
    }
    if (stored) {
      try {
        sessionStorage.removeItem(TOKEN_KEY);
      } catch {
        // Ignore storage errors.
      }
      return;
    }
  }

  try {
    sessionStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Ignore storage errors.
  }
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export function clearAuthToken() {
  setAuthToken("");
  clearApiCache();
}

async function parseJsonResponse(response) {
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    const error = new Error(data?.detail || data?.error || `HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Login deliberately uses a CORS-safelisted form content type instead of JSON.
// This avoids an unnecessary OPTIONS preflight on iOS/Safari. Render Free deploys
// can briefly return network errors or gateway responses while the service restarts,
// so retry only transient connection/gateway failures. Credential errors are returned
// immediately and are never retried.
async function waitForBackendReady(deadline) {
  // The root URL intentionally returns Django's normal 404 response. It wakes
  // Render without calling /health/, which performs database checks.
  const backendOrigin = new URL(API_BASE, window.location.origin).origin;
  const retryDelays = [2000, 4000, 7000, 10000, 15000, 20000];
  const wakeDeadline = deadline - 15000;
  let lastError = null;

  for (let attempt = 0; attempt <= retryDelays.length; attempt += 1) {
    const remaining = wakeDeadline - Date.now();
    if (remaining <= 0) break;

    const controller = new AbortController();
    const timeoutId = setTimeout(
      () => controller.abort(),
      Math.min(25000, remaining)
    );

    try {
      const response = await fetch(`${backendOrigin}/`, {
        method: "GET",
        cache: "no-store",
        credentials: "omit",
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });

      // A 404 is expected at Django's root URL and confirms the app is awake.
      // HTTP 429 is a rate-limit response, not proof that the backend is ready.
      if (response.status !== 429 && response.status < 500) return;
      lastError = new Error(`Backend ตอบกลับ HTTP ${response.status}`);

      if (response.status === 429) {
        const retryAfter = Number(response.headers.get("Retry-After"));
        const retryDelay = Number.isFinite(retryAfter) && retryAfter > 0
          ? Math.min(retryAfter * 1000, 20000)
          : retryDelays[attempt];
        if (attempt === retryDelays.length) break;
        const delay = Math.min(retryDelay, Math.max(0, wakeDeadline - Date.now()));
        if (delay > 0) await wait(delay);
        continue;
      }
    } catch (error) {
      lastError = error;
    } finally {
      clearTimeout(timeoutId);
    }

    if (attempt === retryDelays.length) break;
    const delay = Math.min(retryDelays[attempt], Math.max(0, wakeDeadline - Date.now()));
    if (delay > 0) await wait(delay);
  }

  const error = new Error(
    "Backend ยังไม่พร้อมใช้งานหลังจากรอปลุกระบบแล้ว กรุณารอสักครู่แล้วลองเข้าสู่ระบบอีกครั้ง"
  );
  error.cause = lastError;
  throw error;
}

// Login uses a single POST after a read-only wake probe. Retrying an ambiguous
// POST can create duplicate sessions if the server processed the first request
// but its response was lost, so only the idempotent wake probe is retried.
export async function apiLogin(employeeCode) {
  const body = new URLSearchParams();
  body.set("employee_code", String(employeeCode || "").trim());
  body.set("remember_mobile", isMobileClient() ? "1" : "0");

  const overallDeadline = Date.now() + 90000;

  if (!import.meta.env.DEV) {
    await waitForBackendReady(overallDeadline);
  }

  const remaining = overallDeadline - Date.now();
  if (remaining <= 0) {
    throw new Error("Backend ใช้เวลาเริ่มทำงานนานเกินไป กรุณาลองเข้าสู่ระบบอีกครั้ง");
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), Math.min(15000, remaining));
  let response;

  try {
    response = await fetch(`${API_BASE}/auth/login/`, {
      method: "POST",
      body,
      cache: "no-store",
      credentials: "omit",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        Accept: "application/json",
      },
    });
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new Error("Backend พร้อมแล้ว แต่คำขอเข้าสู่ระบบใช้เวลานานเกินไป กรุณาลองอีกครั้ง");
    }
    throw new Error("เชื่อมต่อ Backend ไม่สำเร็จ กรุณาตรวจสอบเครือข่ายแล้วลองอีกครั้ง");
  } finally {
    clearTimeout(timeoutId);
  }

  return parseJsonResponse(response);
}

async function apiRequest(path, options = {}) {
  const token = getAuthToken();
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  // Never let the browser/CDN reuse an old operational API response. PartsFlow
  // already owns its short-lived in-memory GET cache above, so HTTP caching here
  // only creates a second stale-data layer after production imports/deploys.
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    cache: "no-store",
    headers,
  });

  return parseJsonResponse(response);
}

export async function apiAuthMe(options = {}) {
  const query = isMobileClient() ? "?remember_mobile=1" : "";
  return apiRequest("/auth/me/" + query, options);
}

export async function apiGet(path, options = {}) {
  const useCache = options.cache !== false && canCacheGet(path);
  if (useCache && !options.forceRefresh) {
    const cached = readCache(path);
    if (cached !== undefined) return cached;
    if (inFlightGets.has(path)) return inFlightGets.get(path);
  }

  const requestPromise = apiRequest(path)
    .then((data) => {
      if (useCache) writeCache(path, data);
      return data;
    })
    .finally(() => {
      inFlightGets.delete(path);
    });

  if (useCache) inFlightGets.set(path, requestPromise);
  return requestPromise;
}

async function mutationRequest(path, method, body) {
  const data = await apiRequest(path, {
    method,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  invalidateApiCache();
  announceWrite(path, method, body);
  return data;
}

export const apiPost = (path, body = {}) => mutationRequest(path, "POST", body);
export const apiPut = (path, body = {}) => mutationRequest(path, "PUT", body);
export const apiPatch = (path, body = {}) => mutationRequest(path, "PATCH", body);
export const apiDelete = (path) => mutationRequest(path, "DELETE");

export async function apiUpload(path, formData) {
  const token = getAuthToken();
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  const response = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    body: formData,
    headers,
    cache: "no-store",
  });

  const data = await parseJsonResponse(response);
  invalidateApiCache();
  return data;
}

export async function apiDownload(path, fallbackName = "download", options = {}) {
  const token = getAuthToken();
  const headers = { ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.body && !headers["Content-Type"]) headers["Content-Type"] = "application/json";
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    cache: "no-store",
  });
  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const data = await response.json();
      detail = data?.detail || data?.error || detail;
    } catch {
      // Keep the HTTP status when the server did not return JSON.
    }
    throw new Error(detail);
  }
  const disposition = response.headers.get("content-disposition") || "";
  const match = disposition.match(/filename="?([^";]+)"?/i);
  const filename = match?.[1] || fallbackName;
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
