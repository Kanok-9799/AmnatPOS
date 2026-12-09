// Tiny PocketBase REST client (no SDK, no build step).
const KEY = "amnatpos.auth";
export const SESSION_MS = 4 * 3600 * 1000; // stay logged in until LOG OFF, at most 4 hours

export const auth = {
  get token() {
    return this.data?.token || "";
  },
  get user() {
    return this.data?.record || null;
  },
  data: JSON.parse(localStorage.getItem(KEY) || "null"),
  // log in time: kept across token refreshes, so the 4-hour limit counts from the real log in
  save(d) {
    if (d && !d.loginAt) d.loginAt = (this.data?.record?.id === d.record?.id && this.data?.loginAt) || Date.now();
    this.data = d;
    if (d) localStorage.setItem(KEY, JSON.stringify(d));
    else localStorage.removeItem(KEY);
  },
  get isManager() {
    return ["admin", "manager"].includes(this.user?.role);
  },
  get msLeft() {
    return this.data ? SESSION_MS - (Date.now() - (this.data.loginAt || 0)) : 0;
  },
  get isAdmin() {
    return this.user?.role === "admin";
  },
  // Access Level right (Data > Officer > Access Level). Admins have every right. The server fills every
  // user's map; a session from before that falls back to the old rule (managers yes, staff no).
  can(key) {
    if (this.isAdmin) return true;
    const p = this.user?.perms;
    if (p && typeof p === "object" && Object.keys(p).length) return p[key] === true;
    return this.isManager;
  },
};

export class ApiError extends Error {
  constructor(status, message, data) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export async function api(path, { method = "GET", body, query } = {}) {
  let url = "/api" + path;
  if (query) {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== "") q.set(k, v);
    const s = q.toString();
    if (s) url += (url.includes("?") ? "&" : "?") + s;
  }
  const headers = {};
  if (auth.token) headers.Authorization = auth.token;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    if (res.status === 401 && auth.token) {
      auth.save(null);
      location.hash = "#/login";
    }
    let msg = data?.message || "เกิดข้อผิดพลาด";
    const fieldErrs = data?.data && Object.entries(data.data).map(([k, v]) => `${k}: ${v.message}`);
    if (fieldErrs?.length) msg += " (" + fieldErrs.join(", ") + ")";
    throw new ApiError(res.status, msg, data);
  }
  return data;
}

// collection helpers
export const col = (name) => ({
  list: (query = {}) => api(`/collections/${name}/records`, { query: { perPage: 50, ...query } }),
  all: async (query = {}) => {
    const out = [];
    for (let page = 1; ; page++) {
      const r = await api(`/collections/${name}/records`, { query: { perPage: 500, skipTotal: 1, ...query, page } });
      out.push(...r.items);
      if (r.items.length < 500) return out;
    }
  },
  get: (id, query) => api(`/collections/${name}/records/${id}`, { query }),
  first: async (filter, query = {}) => (await api(`/collections/${name}/records`, { query: { perPage: 1, skipTotal: 1, filter, ...query } })).items[0] || null,
  create: (body) => api(`/collections/${name}/records`, { method: "POST", body }),
  update: (id, body) => api(`/collections/${name}/records/${id}`, { method: "PATCH", body }),
  remove: (id) => api(`/collections/${name}/records/${id}`, { method: "DELETE" }),
});

// escape a value for a PocketBase filter string
export const q = (v) => '"' + String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';

export async function login(identity, password) {
  auth.save(null); // a fresh log in starts a new 4-hour session
  const d = await api("/collections/users/auth-with-password", { method: "POST", body: { identity, password } });
  auth.save(d);
  return d;
}

export async function refreshAuth() {
  if (!auth.token) return null;
  try {
    const d = await api("/collections/users/auth-refresh", { method: "POST" });
    auth.save(d);
    return d;
  } catch {
    return null;
  }
}

// ---------- Sign in with Google (OAuth2 redirect flow, no SDK) ----------
const OAUTH_KEY = "amnatpos.oauth";
export const oauthRedirectURL = () => location.origin + "/";

export async function googleProvider() {
  try {
    const m = await api("/collections/users/auth-methods");
    return (m.oauth2?.enabled && m.oauth2.providers.find((p) => p.name === "google")) || null;
  } catch {
    return null;
  }
}

export function startGoogleLogin(provider) {
  sessionStorage.setItem(OAUTH_KEY, JSON.stringify({ state: provider.state, codeVerifier: provider.codeVerifier, hash: location.hash }));
  location.href = provider.authURL + encodeURIComponent(oauthRedirectURL());
}

// Call on page load. Returns true when a Google redirect was handled.
export async function finishGoogleLogin() {
  const params = new URLSearchParams(location.search);
  if (!params.has("state") || !(params.has("code") || params.has("error"))) return false;
  const saved = JSON.parse(sessionStorage.getItem(OAUTH_KEY) || "null");
  sessionStorage.removeItem(OAUTH_KEY);
  // back to the page Google was started from, but never to the login page itself
  const back = saved?.hash && !saved.hash.startsWith("#/login") ? saved.hash : "#/sell";
  history.replaceState(null, "", "/" + back);
  if (params.has("error")) throw new Error("ยกเลิกการเข้าสู่ระบบด้วย Google");
  if (!saved || saved.state !== params.get("state")) throw new Error("การเข้าสู่ระบบด้วย Google ไม่ถูกต้อง ลองใหม่อีกครั้ง");
  try {
    const d = await api("/collections/users/auth-with-oauth2", {
      method: "POST",
      body: { provider: "google", code: params.get("code"), codeVerifier: saved.codeVerifier, redirectURL: oauthRedirectURL() },
    });
    auth.save(d);
    return true;
  } catch (err) {
    // 403 from the server says why (waiting for approval, or switched off)
    if (err.status === 403 && err.message) throw new Error(err.message);
    if (err.status === 400) throw new Error("เข้าสู่ระบบด้วย Google ไม่สำเร็จ ลองใหม่อีกครั้ง");
    throw err;
  }
}
