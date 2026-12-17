// Application shell: sign-in gate, role-based navigation, router, top bar and notifications.
import { html, mount, icon, $, $$, get, post, session, setUnauthorizedHandler, toast, initials, fmtDate, fmtTime, errorMessage, refreshIcons } from "./core.js";
import { crudPage, destroyCharts, errorBox, badge, empty } from "./ui.js";
import { renderAuth } from "./pages/auth.js";
import * as dash from "./pages/dashboards.js";
import * as ent from "./pages/entities.js";
import { scheduling } from "./pages/scheduling.js";
import { interviews } from "./pages/interviews.js";
import * as apps from "./pages/applications.js";
import * as acct from "./pages/account.js";

const STAFF = ["Admin", "PlacementOfficer"];
const ALL = ["Admin", "PlacementOfficer", "Student", "Recruiter", "Interviewer"];
const when = (...roles) => roles;

const studentCompanies = (el) => crudPage(el, {
    title: "Companies", subtitle: "Companies currently recruiting on campus.", entity: "company", endpoint: "/companies", idKey: "company_id",
    searchPlaceholder: "Search company", canCreate: false, canEdit: false, canDelete: false,
    columns: [{ label: "Company", render: (r) => html`<strong>${r.company_name}</strong><div class="sub">${r.email || ""}</div>` }, { label: "Phone", key: "phone" }, { label: "Address", key: "address" }]
});

// path -> screen. `nav` groups the sidebar; routes without `nav` are reachable but not listed.
const ROUTES = [
    { path: "/dashboard", title: "Dashboard", icon: "layout-dashboard", nav: "Main", roles: ALL,
        render: (el, ctx) => ({ Admin: dash.adminDashboard, PlacementOfficer: dash.adminDashboard, Student: dash.studentDashboard, Recruiter: dash.recruiterDashboard, Interviewer: dash.interviewerDashboard })[ctx.user.role](el, ctx) },
    { path: "/scheduling", title: "Schedule interview", icon: "calendar-plus", nav: "Interviews", roles: STAFF, render: scheduling },
    { path: "/interviews", title: "Interviews", icon: "calendar-check", nav: "Interviews", roles: ALL.filter((r) => r !== "Admin" || true), render: interviews },
    { path: "/applications", title: "Applications", icon: "file-text", nav: "Placement", roles: STAFF, render: (el) => apps.applicationsStaff(el) },
    { path: "/students", title: "Students", icon: "users", nav: "Placement", roles: STAFF, render: (el) => ent.students(el) },
    { path: "/companies", title: "Companies", icon: "building-2", nav: "Placement", roles: STAFF, render: (el, ctx) => ent.companies(el, ctx) },
    { path: "/jobs", title: "Job postings", icon: "briefcase", nav: "Placement", roles: STAFF, render: (el) => ent.jobsAdmin(el) },
    { path: "/interviewers", title: "Interviewers", icon: "user-check", nav: "Resources", roles: STAFF, render: (el) => ent.interviewers(el) },
    { path: "/rooms", title: "Interview rooms", icon: "door-open", nav: "Resources", roles: STAFF, render: (el) => ent.rooms(el) },
    { path: "/reports", title: "Reports", icon: "bar-chart-3", nav: "Insights", roles: STAFF, render: (el) => acct.reports(el) },
    { path: "/users", title: "User accounts", icon: "shield", nav: "Administration", roles: ["Admin"], render: (el, ctx) => ent.users(el, ctx) },

    // Student
    { path: "/jobs", title: "Browse jobs", icon: "briefcase", nav: "Placement", roles: ["Student"], render: (el) => apps.jobBoard(el) },
    { path: "/companies", title: "Companies", icon: "building-2", nav: "Placement", roles: ["Student"], render: (el) => studentCompanies(el) },
    { path: "/applications", title: "My applications", icon: "file-text", nav: "Placement", roles: ["Student"], render: (el) => apps.applicationsStudent(el) },
    { path: "/profile", title: "My profile", icon: "user-round", nav: "Account", roles: ["Student"], render: acct.studentProfile },

    // Recruiter
    { path: "/myjobs", title: "My jobs", icon: "briefcase", nav: "Hiring", roles: ["Recruiter"], render: (el) => ent.jobsRecruiter(el) },
    { path: "/applications", title: "Applicants", icon: "users", nav: "Hiring", roles: ["Recruiter"], render: (el) => apps.applicantsRecruiter(el) },
    { path: "/company", title: "Company profile", icon: "building-2", nav: "Account", roles: ["Recruiter"], render: acct.companyProfile }
];

const ctx = { user: null };
const routesFor = (role) => ROUTES.filter((r) => r.roles.includes(role));
const findRoute = (path, role) => routesFor(role).find((r) => r.path === path);

function parseHash() {
    const raw = location.hash.slice(1) || "/dashboard";
    const [path, query = ""] = raw.split("?");
    return { path, params: Object.fromEntries(new URLSearchParams(query)) };
}

// ---------- Shell ----------
const root = $("#root");
let notifTimer = null;
const store = (k, v) => { try { v === undefined ? null : localStorage.setItem(k, v); return localStorage.getItem(k); } catch (_) { return null; } };

function renderShell(user) {
    const groups = {};
    for (const r of routesFor(user.role).filter((r) => r.nav)) (groups[r.nav] ||= []).push(r);
    const name = user.profile?.name || user.username;
    mount(root, html`
        <div class="app ${store("scp_collapsed") === "1" ? "collapsed" : ""}" id="app">
            <aside class="sidebar" aria-label="Main navigation">
                <div class="brand"><div class="brand-mark">${icon("graduation-cap")}</div><div class="brand-name">Smart Campus<small>PLACEMENT SUITE</small></div></div>
                <nav class="nav">${Object.entries(groups).map(([label, items]) => html`<div class="nav-label">${label}</div>${items.map((r) => html`<a href="#${r.path}" data-path="${r.path}">${icon(r.icon)}<span>${r.title}</span></a>`)}`)}</nav>
                <div class="side-foot"><button class="btn collapse-btn" id="collapse" style="width:100%" title="Collapse sidebar">${icon("panel-left-close")}<span>Collapse</span></button></div>
            </aside>
            <div class="main">
                <header class="topbar">
                    <button class="btn icon-only menu-btn" id="menu" aria-label="Open menu">${icon("menu")}</button>
                    <h1 id="page-title">Dashboard</h1><div class="spacer"></div>
                    <div class="bell" style="position:relative"><button class="btn icon-only" id="bell" aria-label="Notifications">${icon("bell")}<span class="count hidden" id="bell-count">0</span></button><div class="dropdown hidden" id="notes"></div></div>
                    <div style="position:relative"><button class="user-chip" id="user-chip" aria-label="Account menu"><span class="avatar">${initials(name)}</span><span class="uname"><strong>${name}</strong> <span class="faint small">· ${user.role === "PlacementOfficer" ? "Placement Officer" : user.role}</span></span>${icon("chevron-down")}</button>
                        <div class="dropdown hidden" id="user-menu" style="width:230px"><div class="note"><strong>${name}</strong><div class="small muted">${user.email}</div></div>
                            <div class="note"><button class="btn sm" id="menu-pw" style="width:100%">${icon("key-round")}Change password</button></div>
                            <div class="note"><button class="btn sm danger" id="menu-out" style="width:100%">${icon("log-out")}Sign out</button></div></div></div>
                </header>
                <main class="content" id="view" tabindex="-1"></main>
            </div>
        </div>`);

    const app = $("#app");
    $("#collapse").addEventListener("click", () => { app.classList.toggle("collapsed"); store("scp_collapsed", app.classList.contains("collapsed") ? "1" : "0"); });
    $("#menu").addEventListener("click", () => { app.classList.toggle("open"); if (app.classList.contains("open")) { const s = document.createElement("div"); s.className = "scrim"; s.addEventListener("click", () => { app.classList.remove("open"); s.remove(); }); app.append(s); } else $$(".scrim").forEach((x) => x.remove()); });
    $$(".nav a").forEach((a) => a.addEventListener("click", () => { app.classList.remove("open"); $$(".scrim").forEach((x) => x.remove()); }));

    // dropdowns close on outside click or Escape
    const menus = ["notes", "user-menu"].map((id) => $(`#${id}`));
    const closeAll = () => menus.forEach((m) => m.classList.add("hidden"));
    document.addEventListener("click", (e) => { if (!e.target.closest("#bell, #notes, #user-chip, #user-menu")) closeAll(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeAll(); });
    $("#user-chip").addEventListener("click", () => { const o = $("#user-menu").classList.contains("hidden"); closeAll(); $("#user-menu").classList.toggle("hidden", !o); });
    $("#bell").addEventListener("click", async () => { const o = $("#notes").classList.contains("hidden"); closeAll(); if (o) { $("#notes").classList.remove("hidden"); await drawNotifications(); } });
    $("#menu-out").addEventListener("click", () => signOut());
    $("#menu-pw").addEventListener("click", () => { closeAll(); acct.changePassword(); });

    pollNotifications();
    clearInterval(notifTimer);
    notifTimer = setInterval(pollNotifications, 60000);
}

async function pollNotifications() {
    try {
        const { unread } = await get("/notifications?unread=1&limit=1");
        const c = $("#bell-count");
        if (c) { c.textContent = unread > 99 ? "99+" : unread; c.classList.toggle("hidden", unread === 0); }
    } catch (_) { /* the bell is a convenience; stay quiet */ }
}

async function drawNotifications() {
    const box = $("#notes");
    mount(box, html`<header>Notifications<button class="btn sm" id="read-all">Mark all read</button></header><div class="body"><div class="loader"><i></i></div></div>`);
    try {
        const { data } = await acct.loadNotifications();
        mount(box, html`<header>Notifications<button class="btn sm" id="read-all">${icon("check-check")}Mark all read</button></header><div class="body">${data.length ? data.map((n) => html`<div class="note ${n.is_read ? "" : "unread"}">${n.message}<time>${fmtDate(n.created_at)} ${fmtTime(n.created_at)}</time></div>`) : empty("bell-off", "No notifications")}</div>`);
        $("#read-all", box).addEventListener("click", async () => { await acct.markAllRead(); pollNotifications(); drawNotifications(); });
    } catch (err) { mount(box, html`<div class="body">${errorBox(err)}</div>`); }
}

// ---------- Router ----------
async function route() {
    if (!ctx.user) return;
    destroyCharts();
    const { path, params } = parseHash();
    const r = findRoute(path, ctx.user.role);
    if (!r) { location.hash = "#/dashboard"; return; }
    $$(".nav a").forEach((a) => a.classList.toggle("active", a.dataset.path === path));
    $("#page-title").textContent = r.title;
    document.title = `${r.title} · Smart Campus Placement`;
    const view = $("#view");
    view.style.animation = "none"; void view.offsetWidth; view.style.animation = "";
    try { await r.render(view, ctx, params); }
    catch (err) { console.error(err); mount(view, errorBox(err)); }
    refreshIcons();
}

function showApp(user) {
    ctx.user = user;
    renderShell(user);
    window.removeEventListener("hashchange", route);
    window.addEventListener("hashchange", route);
    route();
}

function signOut(message) {
    session.token = null; ctx.user = null;
    clearInterval(notifTimer); destroyCharts();
    window.removeEventListener("hashchange", route);
    location.hash = "";
    renderAuth(root, showApp);
    if (message) toast(message, "warning");
}

setUnauthorizedHandler(() => { if (ctx.user) signOut("Your session has ended. Please sign in again."); });

(async function start() {
    if (session.token) {
        try { showApp((await get("/auth/me")).user); return; } catch (_) { session.token = null; }
    }
    renderAuth(root, showApp);
})();
