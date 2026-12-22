import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  apiAuthMe,
  apiLogin,
  apiPost,
  clearAuthToken,
  getAuthToken,
  setAuthToken,
} from "./api";

const AuthContext = createContext(null);
// Render Free instances may need close to a minute to wake after an idle period.
 // Keep the existing session token and retry the initial session check for a
 // bounded window instead of showing a connection error after only 3.7 seconds.
const AUTH_CHECK_RETRY_DELAYS_MS = [0, 1200, 2500, 4000, 7000, 10000, 15000, 20000];
const AUTH_CHECK_MAX_DURATION_MS = 75000;
const AUTH_CHECK_REQUEST_TIMEOUT_MS = 10000;

function wait(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function requestAuthWithTimeout(timeoutMs) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  return apiAuthMe({ signal: controller.signal }).finally(() => {
    window.clearTimeout(timer);
  });
}

export function AuthProvider({ children }) {
  const [employee, setEmployee] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authCheckFailed, setAuthCheckFailed] = useState(false);

  async function refresh() {
    const data = await apiAuthMe();
    if (data.token) {
      setAuthToken(data.token, data.remember_mobile === true);
    }
    setEmployee(data.employee);
    setAuthCheckFailed(false);
    return data.employee;
  }

  // A temporary network/Render error must not destroy a still-valid local
  // token. Only an explicit 401 is treated as an expired/invalid session.
  async function verifySession() {
    setAuthCheckFailed(false);

    if (!getAuthToken()) {
      setEmployee(null);
      return false;
    }

    const deadline = Date.now() + AUTH_CHECK_MAX_DURATION_MS;

    for (let attempt = 0; attempt < AUTH_CHECK_RETRY_DELAYS_MS.length; attempt += 1) {
      const delay = AUTH_CHECK_RETRY_DELAYS_MS[attempt];
      const remainingBeforeWait = deadline - Date.now();
      if (remainingBeforeWait <= 0) break;
      if (delay) {
        if (remainingBeforeWait <= delay) break;
        await wait(delay);
      }

      const remaining = deadline - Date.now();
      if (remaining <= 0) break;

      try {
        const data = await requestAuthWithTimeout(
          Math.min(AUTH_CHECK_REQUEST_TIMEOUT_MS, remaining)
        );
        if (!data?.employee) {
          // A malformed/incomplete success response is not proof that the
          // session is invalid. Retry it like any other transient failure.
          throw new Error("Server returned an incomplete session response");
        }
        if (data.token) {
          setAuthToken(data.token, data.remember_mobile === true);
        }
        setEmployee(data.employee);
        setAuthCheckFailed(false);
        return true;
      } catch (error) {
        if (error?.status === 401) {
          clearAuthToken();
          setEmployee(null);
          return false;
        }
        // Retry transient failures. Keep the token if the backend is still
        // unavailable so a later retry/reload can restore the same session.
      }
    }

    setAuthCheckFailed(true);
    return false;
  }

  useEffect(() => {
    if (!getAuthToken()) {
      setEmployee(null);
      setLoading(false);
      return undefined;
    }

    verifySession().finally(() => {
      setLoading(false);
    });
    return undefined;
  }, []);

  async function retryAuth() {
    setLoading(true);
    try {
      return await verifySession();
    } finally {
      setLoading(false);
    }
  }

  async function login(code) {
    const data = await apiLogin(code);

    if (!data.token) {
      throw new Error(
        "Server ไม่ได้ส่ง Authentication Token กลับมา"
      );
    }

    setAuthToken(data.token, data.remember_mobile === true);
    setEmployee(data.employee);
    setAuthCheckFailed(false);

    return data.employee;
  }

  async function logout() {
    // Remove the local session immediately; the server-side logout is best effort.
    const request = apiPost("/auth/logout/").catch(() => {});
    clearAuthToken();
    setEmployee(null);
    setAuthCheckFailed(false);
    await request;
  }

  const value = useMemo(
    () => ({
      employee,
      loading,
      authenticated: !!employee,
      authCheckFailed,
      retryAuth,
      login,
      logout,
      refresh,
      can: (key) => !!employee?.permissions?.[key],
    }),
    [employee, loading, authCheckFailed]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
