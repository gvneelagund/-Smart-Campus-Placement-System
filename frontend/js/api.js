// Clean REST client for Engine 4 (/api/*). Never connects directly to MySQL.
const TOKEN_KEY = "cp_jwt_token";

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || "";
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  constructor(status, message, data = {}) {
    super(message);
    this.status = status;
    this.code = data.code || "API_ERROR";
    this.details = data.details || null;
    this.conflicts = data.conflicts || [];
    this.problems = data.problems || [];
    this.alternatives = data.alternatives || [];
  }
}

export async function request(method, path, body = null) {
  const headers = {};
  const token = getToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;
  if (body !== null) headers["Content-Type"] = "application/json";

  const res = await fetch(`/api${path}`, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined
  });

  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { message: text };
  }

  if (!res.ok) {
    if (res.status === 401 && !path.startsWith("/auth/login")) {
      setToken("");
      window.dispatchEvent(new CustomEvent("cp:unauthorized"));
    }
    const errObj = (data && typeof data.error === "object" && data.error !== null) ? data.error : data;
    const msg = errObj.message || (typeof data.error === "string" ? data.error : "") || `HTTP ${res.status}`;
    throw new ApiError(res.status, msg, errObj);
  }
  return data;
}

export const api = {
  get: (p) => request("GET", p),
  post: (p, b) => request("POST", p, b),
  put: (p, b) => request("PUT", p, b),
  patch: (p, b) => request("PATCH", p, b),
  del: (p) => request("DELETE", p),
  async downloadCsv(path, filename) {
    const res = await fetch(`/api${path}`, {
      headers: { Authorization: `Bearer ${getToken()}` }
    });
    if (!res.ok) throw new Error("Failed to download CSV");
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }
};
