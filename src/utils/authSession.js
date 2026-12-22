export const AUTH_SESSION_KEY = 'toko_sembako_auth_session_v1';
export const REMEMBERED_LOGIN_ID_KEY = 'toko_sembako_remembered_login_id';

export function getStoredAuthSession() {
  if (typeof window === 'undefined') return null;
  try {
    const raw =
      window.localStorage.getItem(AUTH_SESSION_KEY) ||
      window.sessionStorage.getItem(AUTH_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.token && parsed.user) return parsed;
  } catch (_) {}
  return null;
}

export function saveStoredAuthSession({ token, user, remember }) {
  if (typeof window === 'undefined') return;
  try {
    const payload = JSON.stringify({ token, user, savedAt: Date.now() });
    if (remember) {
      window.localStorage.setItem(AUTH_SESSION_KEY, payload);
      window.sessionStorage.removeItem(AUTH_SESSION_KEY);
    } else {
      window.sessionStorage.setItem(AUTH_SESSION_KEY, payload);
      window.localStorage.removeItem(AUTH_SESSION_KEY);
    }
  } catch (_) {}
}

export function clearStoredAuthSession() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(AUTH_SESSION_KEY);
    window.sessionStorage.removeItem(AUTH_SESSION_KEY);
  } catch (_) {}
}

export function installAuthFetchInterceptor() {
  if (typeof window !== 'undefined' && !window.__tokoAuthFetchInstalled) {
    window.__tokoAuthFetchInstalled = true;
    const nativeFetch = window.fetch.bind(window);
    window.fetch = (input, init = {}) => {
      const urlStr = typeof input === 'string' ? input : input?.url || '';
      if (urlStr.startsWith('/api/')) {
        const session = getStoredAuthSession();
        if (session?.token) {
          const headers = new Headers(init.headers || {});
          if (!headers.has('Authorization')) {
            headers.set('Authorization', `Bearer ${session.token}`);
          }
          return nativeFetch(input, { ...init, headers });
        }
      }
      return nativeFetch(input, init);
    };
  }
}

export async function fetchJsonWithRetry(
  url,
  options = {},
  { timeoutMs = 12000, retries = 1 } = {}
) {
  let lastError = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        ...options,
        signal: controller.signal,
      });
      clearTimeout(timer);

      const rawText = await res.text();
      let data = null;
      if (rawText) {
        try {
          data = JSON.parse(rawText);
        } catch (_) {
          data = null;
        }
      }

      // Retry sekali otomatis bila terkena cold-start timeout / gateway 502/503/504
      if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt < retries) {
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }

      return { ok: res.ok, status: res.status, data, headers: res.headers };
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }
    }
  }
  throw lastError || new Error('Gagal terhubung ke server.');
}
