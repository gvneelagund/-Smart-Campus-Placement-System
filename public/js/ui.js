// Reusable components: badges, stat cards, tables, forms, charts and the generic CRUD page.
import { html, raw, esc, $, $$, icon, mount, refreshIcons, get, post, put, del, qs, toast, modal, confirmDialog, errorMessage, setBusy, debounce, ApiError } from "./core.js";

// ---------- Small pieces ----------
const BADGE = {
    Applied: "blue", Shortlisted: "purple", Rejected: "red", "Interview Scheduled": "amber", Selected: "green", Withdrawn: "",
    Scheduled: "blue", Confirmed: "green", Completed: "purple", Cancelled: "", "No Show": "amber", Suggested: "blue", Accepted: "green", Expired: "",
    Active: "green", Open: "green", Available: "green", Inactive: "", Closed: "red", Unavailable: "red", Maintenance: "amber", Suspended: "red",
    Pass: "green", Fail: "red", "On Hold": "amber"
};
export const badge = (status) => html`<span class="badge ${BADGE[status] ?? ""}">${status ?? "-"}</span>`;
export const chips = (items) => html`<div class="chips">${items.filter(Boolean).map((t) => html`<span class="tag">${t}</span>`)}</div>`;

export const loader = () => html`<div class="loader"><i></i></div>`;
export const empty = (ic, title, text = "") => html`<div class="empty"><div class="ring">${icon(ic)}</div><h4>${title}</h4><p>${text}</p></div>`;
export const errorBox = (err) => html`<div class="card">${empty("alert-circle", "Could not load this page", errorMessage(err))}</div>`;

export function stat({ icon: ic, label, value, tone = "" }) {
    return html`<div class="stat ${tone}"><div class="ic">${icon(ic)}</div><div class="val" data-count="${value}">0</div><div class="lbl">${label}</div></div>`;
}
export function animateCounts(root) {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    $$("[data-count]", root).forEach((el) => {
        const target = Number(el.dataset.count) || 0;
        if (reduce || target === 0) { el.textContent = target.toLocaleString(); return; }
        const t0 = performance.now(), dur = 750;
        const tick = (t) => { const p = Math.min(1, (t - t0) / dur); el.textContent = Math.round(target * (1 - Math.pow(1 - p, 3))).toLocaleString(); if (p < 1) requestAnimationFrame(tick); };
        requestAnimationFrame(tick);
    });
}

// ---------- Table ----------
// columns: [{ label, render(row) -> html`` | text }]. Row buttons carry data-act and data-id; handle them with onAction.
export function table({ columns, rows, actions, idKey }) {
    return html`<div class="table-wrap"><table>
        <thead><tr>${columns.map((c) => html`<th>${c.label}</th>`)}${actions ? html`<th></th>` : ""}</tr></thead>
        <tbody>${rows.map((r) => html`<tr>${columns.map((c) => html`<td>${c.render ? c.render(r) : r[c.key] ?? "-"}</td>`)}
            ${actions ? html`<td class="actions">${actions(r).map((a) => html`<button class="btn sm ${a.cls || ""}" data-act="${a.name}" data-id="${r[idKey]}" title="${a.label}">${a.icon ? icon(a.icon) : ""}${a.text ?? ""}</button>`)}</td>` : ""}</tr>`)}</tbody>
    </table></div>`;
}
export function onAction(root, handler) {
    root.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-act]");
        if (btn && root.contains(btn) && !btn.disabled) handler(btn.dataset.act, btn.dataset.id, btn);
    });
}
export function pager({ page, limit, total }) {
    const pages = Math.max(1, Math.ceil(total / limit));
    const from = total ? (page - 1) * limit + 1 : 0, to = Math.min(total, page * limit);
    return html`<div class="pager"><span>${total ? `${from}-${to} of ${total}` : "No results"}</span>
        <div class="row"><button class="btn sm" data-page="${page - 1}" ${page <= 1 ? "disabled" : ""}>${icon("chevron-left")}Prev</button>
        <span>Page ${page} / ${pages}</span><button class="btn sm" data-page="${page + 1}" ${page >= pages ? "disabled" : ""}>Next${icon("chevron-right")}</button></div></div>`;
}

// ---------- Forms ----------
// field: { name, label, type: text|email|tel|number|date|time|password|textarea|select, options, required, step, min, max, full, placeholder }
function fieldHtml(f, value) {
    const v = value ?? "";
    const common = html`name="${f.name}" ${f.required ? raw("required") : ""} ${f.placeholder ? raw(`placeholder="${esc(f.placeholder)}"`) : ""}`;
    let control;
    if (f.type === "textarea") control = html`<textarea class="input" ${common} maxlength="${f.max || 5000}">${v}</textarea>`;
    else if (f.type === "select") {
        control = html`<select class="input" ${common}>${f.required ? "" : html`<option value="">-</option>`}
            ${(f.options || []).map((o) => { const val = typeof o === "object" ? o.value : o, lab = typeof o === "object" ? o.label : o; return html`<option value="${val}" ${String(val) === String(v) ? raw("selected") : ""}>${lab}</option>`; })}</select>`;
    } else {
        control = html`<input class="input" type="${f.type || "text"}" ${common} value="${v}" ${f.step ? raw(`step="${esc(f.step)}"`) : ""} ${f.min !== undefined ? raw(`min="${esc(f.min)}"`) : ""} ${f.max !== undefined ? raw(`max="${esc(f.max)}"`) : ""} autocomplete="off">`;
    }
    return html`<label class="field ${f.full || f.type === "textarea" ? "full" : ""}">${f.label}${f.required ? " *" : ""}${control}${f.help ? html`<span class="faint small">${f.help}</span>` : ""}</label>`;
}
export const formHtml = (fields, values = {}) => html`<div class="form-grid">${fields.map((f) => fieldHtml(f, values[f.name]))}</div>`;
export function readForm(form, fields, { keepEmpty = false } = {}) {
    const out = {};
    for (const f of fields) {
        const el = form.elements[f.name];
        if (!el) continue;
        const v = el.value.trim ? el.value.trim() : el.value;
        if (v === "" && !keepEmpty) continue;
        out[f.name] = v;
    }
    return out;
}
export const formError = (err) => html`<div class="form-error">${errorMessage(err)}${err instanceof ApiError && Array.isArray(err.details) && err.details.length > 1 ? html`<ul>${err.details.map((d) => html`<li>${d}</li>`)}</ul>` : ""}</div>`;

// Opens a modal containing a form. onSubmit(values) must return a promise; errors are shown inside the modal.
export async function formModal({ title, fields, values = {}, submitText = "Save", wide, onSubmit, keepEmpty = false }) {
    const resolved = await Promise.all(fields.map(async (f) => (typeof f.options === "function" ? { ...f, options: await f.options() } : f)));
    const m = modal({
        title, wide,
        body: html`<form id="modal-form" novalidate><div id="form-msg"></div>${formHtml(resolved, values)}</form>`,
        footer: html`<button class="btn" data-close>Cancel</button><button class="btn primary" id="modal-save">${submitText}</button>`
    });
    const form = $("#modal-form", m.el), save = $("#modal-save", m.el);
    const submit = async () => {
        setBusy(save, true);
        mount($("#form-msg", m.el), "");
        try { await onSubmit(readForm(form, resolved, { keepEmpty })); m.close(); }
        catch (err) { mount($("#form-msg", m.el), formError(err)); setBusy(save, false); }
    };
    save.addEventListener("click", submit);
    form.addEventListener("submit", (e) => { e.preventDefault(); submit(); });
    return m;
}

// ---------- Charts ----------
const PALETTE = ["#8B5CF6", "#3B82F6", "#10B981", "#F59E0B", "#EF4444", "#ec4899", "#14b8a6", "#6366f1"];
let live = [];
export const destroyCharts = () => { live.forEach((c) => c.destroy()); live = []; };
export function drawChart(canvas, type, labels, datasets, extra = {}) {
    if (!window.Chart || !canvas) return;
    const C = window.Chart;
    C.defaults.color = "#a1a1aa"; C.defaults.borderColor = "rgba(255,255,255,.07)"; C.defaults.font.family = getComputedStyle(document.body).fontFamily;
    const round = type === "doughnut" || type === "pie";
    const chart = new C(canvas, {
        type, data: { labels, datasets: datasets.map((d, i) => ({ borderWidth: round ? 0 : 2, borderRadius: type === "bar" ? 6 : 0, tension: .35, fill: type === "line", backgroundColor: round ? PALETTE : type === "line" ? "rgba(139,92,246,.18)" : PALETTE[i % PALETTE.length], borderColor: PALETTE[i % PALETTE.length], pointBackgroundColor: PALETTE[i % PALETTE.length], ...d })) },
        options: {
            responsive: true, maintainAspectRatio: false, animation: { duration: 700 }, cutout: round ? "68%" : undefined,
            plugins: { legend: { display: round || datasets.length > 1, position: round ? "bottom" : "top", labels: { boxWidth: 10, usePointStyle: true } } },
            scales: round ? {} : { x: { grid: { display: false } }, y: { beginAtZero: true, ticks: { precision: 0 } } }, ...extra
        }
    });
    live.push(chart);
    return chart;
}

// ---------- Generic CRUD page ----------
// cfg: { title, subtitle, endpoint, idKey, columns, fields, createFields, filters, searchPlaceholder, entity,
//        canCreate, canEdit, canDelete, rowActions, addLabel, emptyText, limit }
// rowActions: [{ name, label, icon, cls, show(row), run(row, reload) }]
export async function crudPage(el, cfg) {
    const state = { page: 1, search: "", filters: {} };
    const limit = cfg.limit || 15;
    const canEdit = cfg.canEdit !== false, canDelete = cfg.canDelete !== false, canCreate = cfg.canCreate !== false;
    const filterDefs = await Promise.all((cfg.filters || []).map(async (f) => (typeof f.options === "function" ? { ...f, options: await f.options() } : f)));

    mount(el, html`
        <div class="page-head"><div><h2>${cfg.title}</h2><p>${cfg.subtitle || ""}</p></div>
            ${canCreate ? html`<button class="btn primary" id="add-btn">${icon("plus")}${cfg.addLabel || `Add ${cfg.entity || "item"}`}</button>` : ""}</div>
        <div class="toolbar">
            <div class="search">${icon("search")}<input class="input" id="search" type="search" placeholder="${cfg.searchPlaceholder || "Search..."}" aria-label="Search"></div>
            ${filterDefs.map((f) => html`<select class="input" style="width:auto" data-filter="${f.name}" aria-label="${f.label}"><option value="">${f.label}: all</option>${f.options.map((o) => html`<option value="${typeof o === "object" ? o.value : o}">${typeof o === "object" ? o.label : o}</option>`)}</select>`)}
        </div>
        <div id="crud-body">${loader()}</div>`);
    const body = $("#crud-body", el);

    async function load() {
        try {
            const res = await get(`${cfg.endpoint}${qs({ page: state.page, limit, search: state.search, ...state.filters })}`);
            const actions = (row) => [
                ...(cfg.rowActions || []).filter((a) => !a.show || a.show(row)).map((a) => ({ name: a.name, label: a.label, icon: a.icon, cls: a.cls, text: a.text })),
                ...(canEdit ? [{ name: "edit", label: "Edit", icon: "pencil" }] : []),
                ...(canDelete ? [{ name: "delete", label: "Delete", icon: "trash-2", cls: "danger" }] : [])
            ];
            mount(body, res.data.length
                ? html`${table({ columns: cfg.columns, rows: res.data, idKey: cfg.idKey, actions: canEdit || canDelete || cfg.rowActions ? actions : null })}${pager({ page: res.page, limit: res.limit, total: res.total })}`
                : html`<div class="card">${empty("inbox", cfg.emptyText || "Nothing here yet", state.search ? "Try a different search." : "Add the first one to get started.")}</div>`);
            body.dataset.rows = JSON.stringify(res.data.map((r) => r[cfg.idKey]));
            body._rows = res.data;
        } catch (err) { mount(body, errorBox(err)); }
    }

    onAction(el, async (act, id) => {
        const row = (body._rows || []).find((r) => String(r[cfg.idKey]) === id);
        if (!row) return;
        if (act === "edit") {
            await formModal({ title: `Edit ${cfg.entity || "item"}`, fields: cfg.fields, values: row, keepEmpty: true,
                onSubmit: async (v) => { await put(`${cfg.endpoint}/${id}`, v); toast(`${cfg.entity || "Item"} updated`, "success"); load(); } });
        } else if (act === "delete") {
            if (await confirmDialog(html`Delete this ${cfg.entity || "item"}? This cannot be undone.`, { title: "Delete", confirmText: "Delete", danger: true })) {
                try { await del(`${cfg.endpoint}/${id}`); toast(`${cfg.entity || "Item"} deleted`, "success"); load(); } catch (err) { toast(errorMessage(err), "error"); }
            }
        } else {
            const a = (cfg.rowActions || []).find((x) => x.name === act);
            if (a) { try { await a.run(row, load); } catch (err) { toast(errorMessage(err), "error"); } }
        }
    });
    el.addEventListener("click", (e) => { const b = e.target.closest("[data-page]"); if (b && !b.disabled) { state.page = Number(b.dataset.page); load(); } });
    $("#search", el).addEventListener("input", debounce((e) => { state.search = e.target.value.trim(); state.page = 1; load(); }));
    $$("[data-filter]", el).forEach((s) => s.addEventListener("change", () => { state.filters[s.dataset.filter] = s.value; state.page = 1; load(); }));
    const add = $("#add-btn", el);
    if (add) add.addEventListener("click", () => formModal({
        title: cfg.addLabel || `Add ${cfg.entity || "item"}`, fields: [...cfg.fields, ...(cfg.createFields || [])],
        onSubmit: async (v) => { await post(cfg.endpoint, v); toast(`${cfg.entity || "Item"} created`, "success"); load(); }
    }));
    await load();
    return { reload: load };
}
