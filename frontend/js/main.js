import { api, getToken, setToken } from "./api.js";
import { el, icon, toast, badge, fmtDateTime, openModal } from "./ui.js";
import { renderAuth } from "./views/auth.js";
import { renderDashboard } from "./views/dashboard.js";
import { renderScheduler, renderSchedulesList } from "./views/scheduler.js";
import {
  renderStudents, renderCompanies, renderJobs, renderApplications,
  renderInterviewers, renderRooms, renderReports, renderUsers
} from "./views/entities.js";

const NAV_BY_ROLE = {
  Admin: [
    { group: "Overview", items: [{ id: "dashboard", label: "Dashboard", icon: "layout-dashboard" }] },
    { group: "Scheduling (E1 + E3)", items: [
      { id: "scheduler", label: "Interview Scheduler", icon: "calendar-plus" },
      { id: "schedules", label: "All Schedules", icon: "calendar-days" }
    ] },
    { group: "Placement Data (E2)", items: [
      { id: "students", label: "Students", icon: "graduation-cap" },
      { id: "companies", label: "Companies", icon: "building-2" },
      { id: "jobs", label: "Job Postings", icon: "briefcase" },
      { id: "applications", label: "Applications", icon: "file-text" },
      { id: "interviewers", label: "Interviewers", icon: "user-check" },
      { id: "rooms", label: "Rooms", icon: "door-open" }
    ] },
    { group: "Governance", items: [
      { id: "reports", label: "Reports", icon: "bar-chart-2" },
      { id: "users", label: "User Accounts", icon: "shield" }
    ] }
  ],
  PlacementOfficer: [
    { group: "Overview", items: [{ id: "dashboard", label: "Dashboard", icon: "layout-dashboard" }] },
    { group: "Scheduling (E1 + E3)", items: [
      { id: "scheduler", label: "Interview Scheduler", icon: "calendar-plus" },
      { id: "schedules", label: "All Schedules", icon: "calendar-days" }
    ] },
    { group: "Placement Data (E2)", items: [
      { id: "students", label: "Students", icon: "graduation-cap" },
      { id: "companies", label: "Companies", icon: "building-2" },
      { id: "jobs", label: "Job Postings", icon: "briefcase" },
      { id: "applications", label: "Applications", icon: "file-text" },
      { id: "interviewers", label: "Interviewers", icon: "user-check" },
      { id: "rooms", label: "Rooms", icon: "door-open" }
    ] },
    { group: "Analytics", items: [{ id: "reports", label: "Reports", icon: "bar-chart-2" }] }
  ],
  Student: [
    { group: "Student Hub", items: [
      { id: "dashboard", label: "Dashboard", icon: "layout-dashboard" },
      { id: "jobs", label: "Open Drives", icon: "briefcase" },
      { id: "applications", label: "My Applications", icon: "file-text" },
      { id: "schedules", label: "My Interviews", icon: "calendar-days" }
    ] }
  ],
  Recruiter: [
    { group: "Recruiter Hub", items: [
      { id: "dashboard", label: "Dashboard", icon: "layout-dashboard" },
      { id: "jobs", label: "My Jobs", icon: "briefcase" },
      { id: "applications", label: "Applicants", icon: "file-text" },
      { id: "schedules", label: "Interviews", icon: "calendar-days" }
    ] }
  ],
  Interviewer: [
    { group: "Interviewer Hub", items: [
      { id: "dashboard", label: "Dashboard", icon: "layout-dashboard" },
      { id: "schedules", label: "Interview Queue", icon: "calendar-days" }
    ] }
  ]
};

const root = document.getElementById("root");
let currentUser = null;
let activePage = "dashboard";

async function boot() {
  window.addEventListener("cp:unauthorized", () => {
    currentUser = null;
    renderAuth(root, onAuthenticated);
  });

  const token = getToken();
  if (token) {
    try {
      const me = await api.get("/auth/me");
      onAuthenticated(me.user);
      return;
    } catch {
      setToken("");
    }
  }
  renderAuth(root, onAuthenticated);
}

function onAuthenticated(user) {
  currentUser = user;
  activePage = (location.hash || "#dashboard").slice(1) || "dashboard";
  renderShell();
}

function openChangePasswordModal() {
  const curIn = el("input", { class: "input", type: "password", required: true });
  const newIn = el("input", { class: "input", type: "password", required: true, placeholder: "8+ chars, letter + digit" });
  const confIn = el("input", { class: "input", type: "password", required: true });
  openModal({
    title: "Change Password",
    body: el("div", { class: "grid", style: { gap: "12px" } },
      el("label", { class: "field" }, "Current Password", curIn),
      el("label", { class: "field" }, "New Password", newIn),
      el("label", { class: "field" }, "Confirm New Password", confIn)
    ),
    footer: (close) => [
      el("button", { class: "btn", type: "button", onclick: close }, "Cancel"),
      el("button", {
        class: "btn primary",
        type: "button",
        onclick: async () => {
          if (newIn.value !== confIn.value) return toast("New passwords do not match", "error");
          try {
            await api.post("/auth/change-password", { current_password: curIn.value, new_password: newIn.value });
            toast("Password updated successfully", "success");
            close();
          } catch (err) { toast(err.message, "error"); }
        }
      }, "Update Password")
    ]
  });
}

function renderShell() {
  const groups = NAV_BY_ROLE[currentUser.role] || NAV_BY_ROLE.Student;
  const allIds = groups.flatMap((g) => g.items.map((i) => i.id));
  if (!allIds.includes(activePage)) activePage = allIds[0];

  const shell = el("div", { class: "shell" });
  const pageBody = el("main", { class: "page-body" });
  const topSub = el("span", { class: "topbar-sub" }, "CampusPlace");
  const topTitle = el("h1", { class: "topbar-title" }, "Dashboard");
  const initials = String(currentUser.username || "U").slice(0, 2).toUpperCase();

  // Notifications dropdown
  const bellCount = el("span", { class: "bell-count hidden" }, "0");
  const noteList = el("div", { style: { maxHeight: "340px", overflow: "auto" } });
  const noteDrop = el("div", { class: "dropdown hidden" },
    el("div", { style: { padding: "12px 14px", borderBottom: "1px solid var(--border)", display: "flex", justifyContent: "space-between", alignItems: "center" } },
      el("strong", { class: "small" }, "Notifications"),
      el("button", {
        class: "btn sm",
        onclick: async () => { await api.post("/notifications/read-all", {}); loadNotifications(); }
      }, "Mark all read")
    ),
    noteList
  );

  // User profile dropdown in topbar
  const userDrop = el("div", { class: "dropdown sm hidden" },
    el("div", { style: { padding: "12px 14px", borderBottom: "1px solid var(--border)" } },
      el("div", { style: { fontWeight: "600", fontSize: "13.5px" } }, currentUser.username),
      el("div", { class: "small muted" }, currentUser.role)
    ),
    el("button", {
      class: "menu-item",
      type: "button",
      onclick: () => { userDrop.classList.add("hidden"); openChangePasswordModal(); }
    }, icon("key-round", 15), "Change Password"),
    el("button", {
      class: "menu-item danger",
      type: "button",
      onclick: () => { setToken(""); currentUser = null; renderAuth(root, onAuthenticated); }
    }, icon("log-out", 15), "Sign Out")
  );

  async function loadNotifications() {
    try {
      const res = await api.get("/notifications");
      const items = res.data || [];
      const unread = items.filter((n) => !n.is_read).length;
      bellCount.textContent = String(unread);
      bellCount.classList.toggle("hidden", unread === 0);
      noteList.innerHTML = "";
      if (!items.length) {
        noteList.appendChild(el("div", { class: "muted small", style: { padding: "16px" } }, "No notifications."));
        return;
      }
      for (const n of items) {
        noteList.appendChild(el("div", {
          style: {
            padding: "10px 14px",
            borderBottom: "1px solid var(--border)",
            background: n.is_read ? "transparent" : "rgba(124,58,237,0.08)",
            cursor: "pointer"
          },
          onclick: async () => {
            if (!n.is_read) { await api.post(`/notifications/${n.notification_id}/read`, {}); loadNotifications(); }
          }
        },
        el("div", { class: "small" }, n.message),
        el("div", { class: "faint", style: { fontSize: "11px", marginTop: "2px" } }, fmtDateTime(n.created_at))
        ));
      }
    } catch { /* ignore */ }
  }

  const bellBtn = el("button", {
    class: "btn sm",
    type: "button",
    "aria-label": "Notifications",
    onclick: (e) => { e.stopPropagation(); userDrop.classList.add("hidden"); noteDrop.classList.toggle("hidden"); }
  }, icon("bell", 16), bellCount);

  const userBtn = el("button", {
    class: "user-trigger",
    type: "button",
    onclick: (e) => { e.stopPropagation(); noteDrop.classList.add("hidden"); userDrop.classList.toggle("hidden"); }
  },
    el("span", { class: "avatar", style: { width: "26px", height: "26px", fontSize: "11px" } }, initials),
    el("span", { class: "user-label" }, currentUser.username),
    icon("chevron-down", 14)
  );

  document.addEventListener("click", () => {
    noteDrop.classList.add("hidden");
    userDrop.classList.add("hidden");
  });

  // Sidebar
  const navLinks = new Map();
  const sidebar = el("aside", { class: "sidebar" },
    el("div", { class: "brand" },
      el("div", { class: "brand-badge" }, icon("calendar-check", 18)),
      el("div", { class: "brand-title" }, "CampusPlace", el("span", {}, "Placement & Scheduling"))
    ),
    el("nav", { class: "nav-list" }, groups.map((g) => [
      el("div", { class: "nav-group" }, g.group),
      ...g.items.map((item) => {
        const btn = el("button", {
          class: `nav-link ${item.id === activePage ? "active" : ""}`,
          type: "button",
          onclick: () => navigate(item.id)
        }, icon(item.icon, 16), el("span", {}, item.label));
        navLinks.set(item.id, btn);
        return btn;
      })
    ])),
    el("div", { class: "side-user" },
      el("div", { class: "avatar" }, initials),
      el("div", { class: "side-user-meta", style: { minWidth: 0 } },
        el("div", { style: { fontWeight: "600", fontSize: "13px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, currentUser.username),
        el("div", { class: "faint", style: { fontSize: "11px" } }, currentUser.role)
      )
    )
  );

  const mobileBackdrop = el("div", {
    class: "mobile-backdrop",
    onclick: () => shell.classList.remove("mobile-open")
  });

  const topbar = el("header", { class: "topbar" },
    el("button", {
      class: "btn sm mobile-menu-btn",
      type: "button",
      "aria-label": "Open navigation menu",
      onclick: () => shell.classList.toggle("mobile-open")
    }, icon("menu", 16)),
    el("button", {
      class: "btn sm desktop-collapse-btn",
      type: "button",
      "aria-label": "Collapse sidebar",
      onclick: () => shell.classList.toggle("collapsed")
    }, icon("panel-left", 16)),
    el("div", { class: "topbar-crumb" }, topSub, topTitle),
    el("div", { class: "spacer" }),
    el("div", { class: "bell-wrap" }, bellBtn, noteDrop),
    el("div", { class: "user-wrap" }, userBtn, userDrop)
  );

  shell.append(mobileBackdrop, sidebar, el("div", { class: "main-col" }, topbar, pageBody));
  root.innerHTML = "";
  root.appendChild(shell);

  async function navigate(pageId) {
    activePage = pageId;
    location.hash = `#${pageId}`;
    shell.classList.remove("mobile-open");
    for (const [id, btn] of navLinks.entries()) btn.classList.toggle("active", id === pageId);

    const activeGroup = groups.find((g) => g.items.some((i) => i.id === pageId));
    const activeItem = activeGroup?.items.find((i) => i.id === pageId);
    topSub.textContent = activeGroup ? activeGroup.group : "CampusPlace";
    topTitle.textContent = activeItem ? activeItem.label : "CampusPlace";

    try {
      if (pageId === "dashboard") await renderDashboard(pageBody, currentUser, navigate);
      else if (pageId === "scheduler") await renderScheduler(pageBody);
      else if (pageId === "schedules") await renderSchedulesList(pageBody, currentUser);
      else if (pageId === "students") await renderStudents(pageBody);
      else if (pageId === "companies") await renderCompanies(pageBody);
      else if (pageId === "jobs") await renderJobs(pageBody, currentUser);
      else if (pageId === "applications") await renderApplications(pageBody, currentUser);
      else if (pageId === "interviewers") await renderInterviewers(pageBody);
      else if (pageId === "rooms") await renderRooms(pageBody);
      else if (pageId === "reports") await renderReports(pageBody);
      else if (pageId === "users") await renderUsers(pageBody, currentUser);
    } catch (err) {
      toast(err.message, "error");
      pageBody.innerHTML = "";
      pageBody.appendChild(el("div", { class: "alert-box bad" }, `Error loading view: ${err.message}`));
    }
  }

  loadNotifications();
  navigate(activePage);
}

boot();
