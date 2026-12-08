// Tiny PocketBase REST client (no SDK, no build step).
const KEY = "amnatpos.auth";

export const auth = {
  get token() {
    return this.data?.token || "";
  },
  get user() {
    return this.data?.record || null;
  },
  data: JSON.parse(localStorage.getItem(KEY) || "null"),
  save(d) {
    this.data = d;
    if (d) localStorage.setItem(KEY, JSON.stringify(d));
    else localStorage.removeItem(KEY);
  },
  get isManager() {
    return ["admin", "manager"].includes(this.user?.role);
  },
  get isAdmin() {
    return this.user?.role === "admin";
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
