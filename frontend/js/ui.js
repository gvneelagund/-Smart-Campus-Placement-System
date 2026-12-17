// Safe DOM helpers, badges, toasts, modals, and data tables.
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "style" && typeof v === "object") Object.assign(node.style, v);
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "dataset" && typeof v === "object") Object.assign(node.dataset, v);
    else if (k in node && k !== "list" && k !== "form") node[k] = v;
    else node.setAttribute(k, String(v));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function icon(name, size = 18) {
  const span = el("span", { style: { display: "inline-flex", alignItems: "center" } });
  const i = document.createElement("i");
  i.setAttribute("data-lucide", name);
  i.style.width = `${size}px`;
  i.style.height = `${size}px`;
  span.appendChild(i);
  if (window.lucide && window.lucide.createIcons) {
    queueMicrotask(() => window.lucide.createIcons({ nodes: [i] }));
  }
  return span;
}

export function toast(message, type = "info") {
  const root = document.getElementById("toast-root");
  const item = el("div", { class: `toast ${type}` }, el("div", {}, message));
  root.appendChild(item);
  setTimeout(() => item.remove(), 4200);
}

export function badge(text) {
  const map = {
    Active: "green", Available: "green", Open: "green", Confirmed: "green", Selected: "green", Pass: "green", Accepted: "green",
    Scheduled: "blue", Shortlisted: "blue", Applied: "purple", Suggested: "purple",
    Completed: "purple", "Interview Scheduled": "blue",
    "On Hold": "amber", Maintenance: "amber", Pending: "amber", Inactive: "amber",
    Rejected: "red", Cancelled: "red", "No Show": "red", Fail: "red", Closed: "red", Suspended: "red", Unavailable: "red"
  };
  return el("span", { class: `badge ${map[text] || ""}` }, text || "—");
}

export function fmtDateTime(dt) {
  if (!dt) return "—";
  return String(dt).replace("T", " ").slice(0, 16);
}

export function openModal({ title, body, footer }) {
  const root = document.getElementById("modal-root");
  root.innerHTML = "";
  const close = () => { root.innerHTML = ""; };
  const modal = el("div", { class: "modal", onclick: (e) => e.stopPropagation() },
    el("div", { class: "modal-head" },
      el("h3", {}, title),
      el("button", { class: "btn sm", type: "button", onclick: close }, "Close")
    ),
    el("div", { class: "modal-body" }, body),
    footer ? el("div", { class: "modal-foot" }, footer(close)) : null
  );
  const overlay = el("div", { class: "overlay", onclick: close }, modal);
  root.appendChild(overlay);
  return close;
}

export function confirmDialog({ title = "Confirm Action", message, confirmLabel = "Confirm", danger = true, onConfirm }) {
  return openModal({
    title,
    body: el("p", { class: "muted", style: { lineHeight: "1.6" } }, message),
    footer: (close) => [
      el("button", { class: "btn", type: "button", onclick: close }, "Cancel"),
      el("button", {
        class: `btn ${danger ? "danger" : "primary"}`,
        type: "button",
        onclick: async (e) => {
          const btn = e.currentTarget;
          btn.disabled = true;
          try {
            await onConfirm();
            close();
          } catch (err) {
            toast(err.message, "error");
            btn.disabled = false;
          }
        }
      }, confirmLabel)
    ]
  });
}

export function emptyState(title = "No records found", subtitle = "", iconName = "inbox") {
  return el("div", { class: "card empty-state" },
    el("div", { class: "empty-icon" }, icon(iconName, 24)),
    el("div", { style: { color: "var(--text)", fontWeight: "600", marginBottom: "4px" } }, title),
    subtitle ? el("div", { class: "small muted" }, subtitle) : null
  );
}

export function loadingSkeleton(rows = 4) {
  return el("div", { class: "card grid", style: { gap: "12px" } },
    Array.from({ length: rows }, (_, i) =>
      el("div", { class: "skeleton", style: { height: i === 0 ? "26px" : "18px", width: i === 0 ? "45%" : "100%" } })
    )
  );
}

export function renderTable(columns, rows, emptyMsg = "No records found.") {
  if (!rows || !rows.length) {
    return emptyState(emptyMsg, "Records will appear here once available.");
  }
  const thead = el("thead", {}, el("tr", {}, columns.map((c) => el("th", {}, c.label))));
  const tbody = el("tbody", {}, rows.map((row) =>
    el("tr", {}, columns.map((c) =>
      el("td", { class: c.class || "" }, typeof c.render === "function" ? c.render(row) : (row[c.key] ?? "—"))
    ))
  ));
  return el("div", { class: "table-wrap" }, el("table", {}, thead, tbody));
}

export function renderPager({ page = 1, limit = 20, total = 0, onPage }) {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  if (total <= limit && page === 1) return el("div", { class: "pager" }, el("span", {}, `Showing ${total} record(s)`));
  return el("div", { class: "pager" },
    el("span", {}, `Page ${page} of ${totalPages} (${total} total)`),
    el("div", { class: "row" },
      el("button", { class: "btn sm", type: "button", disabled: page <= 1, onclick: () => onPage(page - 1) }, "Previous"),
      el("button", { class: "btn sm", type: "button", disabled: page >= totalPages, onclick: () => onPage(page + 1) }, "Next")
    )
  );
}
