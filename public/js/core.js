// Core helpers: safe HTML templating, API client, toasts, modals, formatting.

// ---------- Safe HTML ----------
// html`...` escapes every interpolated value, unless it is itself the result of html`...` or raw().
// So user-supplied text (names, feedback, job descriptions) can never become markup.
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const part = (v) => (v instanceof Safe ? v.s : Array.isArray(v) ? v.map(part).join("") : v === null || v === undefined || v === false ? "" : esc(v));
export const html = (strings, ...vals) => new Safe(strings.reduce((out, s, i) => out + s + (i < vals.length ? part(vals[i]) : ""), ""));
export const raw = (s) => new Safe(String(s));

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const icon = (name, cls = "") => html`<i data-lucide="${name}" class="icon ${cls}"></i>`;
export const refreshIcons = () => { if (window.lucide) window.lucide.createIcons(); };
export function mount(el, content) { el.innerHTML = content instanceof Safe ? content.s : String(content); refreshIcons(); }

// ---------- State ----------
const TOKEN_KEY = "scp_token";
export const session = {
    get token() { try { return sessionStorage.getItem(TOKEN_KEY); } catch (_) { return null; } },
    set token(v) { try { v ? sessionStorage.setItem(TOKEN_KEY, v) : sessionStorage.removeItem(TOKEN_KEY); } catch (_) { /* storage blocked */ } },
    user: null
};

// ---------- API ----------
export class ApiError extends Error {
    constructor(status, error) { super(error?.message || "Request failed"); this.status = status; this.code = error?.code; this.details = error?.details; this.data = error; }
}
let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

export async function api(method, path, body) {
    let res;
    try {
        res = await fetch(`/api${path}`, {
            method,
            headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(session.token ? { Authorization: `Bearer ${session.token}` } : {}) },
            body: body === undefined ? undefined : JSON.stringify(body)
        });
    } catch (_) {
        throw new ApiError(0, { code: "NETWORK", message: "Cannot reach the server. Check your connection and try again." });
    }
    const ct = res.headers.get("content-type") || "";
    const data = ct.includes("application/json") ? await res.json() : null;
    if (!res.ok) {
        if (res.status === 401 && session.token && !path.startsWith("/auth/login")) onUnauthorized();
        throw new ApiError(res.status, data?.error);
    }
    return data;
}
export const get = (p) => api("GET", p);
export const post = (p, b = {}) => api("POST", p, b);
export const put = (p, b) => api("PUT", p, b);
export const patch = (p, b) => api("PATCH", p, b);
export const del = (p) => api("DELETE", p);
export const qs = (obj) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(obj)) if (v !== undefined && v !== null && v !== "") p.set(k, v); const s = p.toString(); return s ? `?${s}` : ""; };

export async function download(path, filename) {
    const res = await fetch(`/api${path}`, { headers: { Authorization: `Bearer ${session.token}` } });
    if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => ({}))).error);
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement("a"), { href: url, download: filename });
    document.body.append(a); a.click(); a.remove(); URL.revokeObjectURL(url);
}

// ---------- Toasts ----------
export function toast(message, type = "info", ms = 4200) {
    const el = document.createElement("div");
    el.className = `toast ${type}`;
    const name = { success: "check-circle-2", error: "alert-circle", warning: "alert-triangle", info: "info" }[type] || "info";
    el.innerHTML = `<i data-lucide="${name}" class="icon"></i><div>${esc(message)}</div>`;
    $("#toasts").append(el);
    refreshIcons();
    setTimeout(() => { el.classList.add("leaving"); setTimeout(() => el.remove(), 260); }, ms);
}

// ---------- Modals ----------
// modal({ title, body, footer, wide }) -> { el, close }. `body` and `footer` are html`` values.
export function modal({ title, body, footer, wide = false, onClose }) {
    const overlay = document.createElement("div");
    overlay.className = "overlay";
    overlay.innerHTML = `<div class="modal ${wide ? "wide" : ""}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="modal-head"><h3>${esc(title)}</h3><button class="btn sm icon-only" data-close aria-label="Close"><i data-lucide="x" class="icon"></i></button></div>
        <div class="modal-body">${body instanceof Safe ? body.s : esc(body)}</div>
        ${footer ? `<div class="modal-foot">${footer instanceof Safe ? footer.s : ""}</div>` : ""}</div>`;
    document.body.append(overlay);
    refreshIcons();
    const close = () => { document.removeEventListener("keydown", onKey); overlay.remove(); onClose && onClose(); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    overlay.addEventListener("mousedown", (e) => { if (e.target === overlay) close(); });
    $$("[data-close]", overlay).forEach((b) => b.addEventListener("click", close));
    const first = $("input, select, textarea", overlay); if (first) first.focus();
    return { el: overlay, close };
}

export function confirmDialog(message, { title = "Please confirm", confirmText = "Confirm", danger = false } = {}) {
    return new Promise((resolve) => {
        let settled = false;
        const done = (v) => { if (!settled) { settled = true; resolve(v); } };
        const m = modal({
            title, body: html`<p>${message}</p>`,
            footer: html`<button class="btn" data-no>Cancel</button><button class="btn ${danger ? "danger" : "primary"}" data-yes>${confirmText}</button>`,
            onClose: () => done(false)
        });
        $("[data-no]", m.el).addEventListener("click", () => { done(false); m.close(); });
        $("[data-yes]", m.el).addEventListener("click", () => { done(true); m.close(); });
    });
}

export const errorMessage = (err) => (err instanceof ApiError ? err.message : "Something went wrong");
export function setBusy(btn, busy) { btn.disabled = busy; btn.classList.toggle("spin", busy); }

// ---------- Formatting ----------
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// Server times are wall-clock "YYYY-MM-DD HH:MM:SS"; parse without any time-zone shift.
const parse = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(String(s || "")); return m ? { y: +m[1], mo: +m[2], d: +m[3], h: m[4], mi: m[5] } : null; };
export function fmtDate(s) { const p = parse(s); return p ? `${DAYS[new Date(Date.UTC(p.y, p.mo - 1, p.d)).getUTCDay()]}, ${p.d} ${MONTHS[p.mo - 1]} ${p.y}` : "-"; }
export const fmtTime = (s) => { const p = parse(s); return p && p.h ? `${p.h}:${p.mi}` : ""; };
export const fmtRange = (a, b) => `${fmtDate(a)} · ${fmtTime(a)}-${fmtTime(b)}`;
export const initials = (n) => String(n || "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
export const debounce = (fn, ms = 300) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
export const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
