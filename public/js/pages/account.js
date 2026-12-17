// Profile pages, change password, notifications and the placement report.
import { html, mount, icon, $, get, put, post, toast, modal, errorMessage, setBusy, download, fmtDate, initials, session } from "../core.js";
import { stat, animateCounts, loader, errorBox, empty, drawChart, badge, table, formModal, formError } from "../ui.js";

const field = (k, v) => html`<div><div class="small faint">${k}</div><div>${v ?? "-"}</div></div>`;

export const PASSWORD_FIELDS = [
    { name: "current_password", label: "Current password", type: "password", required: true, full: true },
    { name: "new_password", label: "New password", type: "password", required: true, full: true, help: "8+ characters with a letter and a digit" }
];
export const changePassword = () => formModal({
    title: "Change password", fields: PASSWORD_FIELDS, submitText: "Update password",
    onSubmit: async (v) => { await post("/auth/change-password", v); toast("Password updated", "success"); }
});

// Student profile. CGPA, department and semester are set by the placement office.
export async function studentProfile(el, ctx) {
    mount(el, loader());
    let s;
    try { s = await get("/students/me"); } catch (err) { return mount(el, errorBox(err)); }
    mount(el, html`<div class="page-head"><div><h2>My profile</h2><p>Your details as the placement office sees them.</p></div>
        <div class="row"><button class="btn" id="edit">${icon("pencil")}Edit contact details</button><button class="btn" id="pw">${icon("key-round")}Change password</button></div></div>
        <div class="glass"><div class="row" style="margin-bottom:22px"><div class="avatar" style="width:56px;height:56px;font-size:20px">${initials(s.name)}</div><div><h3 style="margin:0">${s.name}</h3><div class="muted">${s.email}</div></div></div>
            <div class="form-grid">${field("Department", s.department)}${field("Semester", s.semester)}${field("CGPA", s.cgpa)}${field("Phone", s.phone)}${field("Member since", fmtDate(s.created_at))}</div>
            <p class="small faint" style="margin-top:18px">Department, semester and CGPA are maintained by the placement office. Ask them to correct these.</p></div>`);
    $("#pw", el).addEventListener("click", changePassword);
    $("#edit", el).addEventListener("click", () => formModal({
        title: "Edit contact details", values: s, keepEmpty: true,
        fields: [{ name: "name", label: "Full name", required: true, full: true }, { name: "phone", label: "Phone", type: "tel", full: true }],
        onSubmit: async (v) => { await put("/students/me", v); toast("Profile updated", "success"); studentProfile(el, ctx); }
    }));
}

// Recruiter's company profile.
export async function companyProfile(el, ctx) {
    mount(el, loader());
    let c;
    try { c = await get(`/companies/${ctx.user.company_id}`); } catch (err) { return mount(el, errorBox(err)); }
    mount(el, html`<div class="page-head"><div><h2>Company profile</h2><p>How your company appears to students and the placement office.</p></div>
        <div class="row"><button class="btn" id="edit">${icon("pencil")}Edit details</button><button class="btn" id="pw">${icon("key-round")}Change password</button></div></div>
        <div class="glass"><div class="row" style="margin-bottom:22px"><div class="avatar" style="width:56px;height:56px;font-size:20px">${initials(c.company_name)}</div><div><h3 style="margin:0">${c.company_name}</h3><div>${badge(c.status)}</div></div></div>
            <div class="form-grid">${field("Email", c.email)}${field("Phone", c.phone)}${field("Address", c.address)}</div>
            ${c.status === "Inactive" ? html`<p class="small faint" style="margin-top:18px">Awaiting approval by the placement office. Your jobs become visible to students once approved.</p>` : ""}</div>`);
    $("#pw", el).addEventListener("click", changePassword);
    $("#edit", el).addEventListener("click", () => formModal({
        title: "Edit company details", values: c, keepEmpty: true,
        fields: [{ name: "company_name", label: "Company name", required: true, full: true }, { name: "email", label: "Email", type: "email", full: true }, { name: "phone", label: "Phone", type: "tel" }, { name: "address", label: "Address" }],
        onSubmit: async (v) => { await put(`/companies/${c.company_id}`, v); toast("Company updated", "success"); companyProfile(el, ctx); }
    }));
}

// Placement report with CSV download and print.
export async function reports(el) {
    mount(el, loader());
    let r;
    try { r = await get("/reports/placements"); } catch (err) { return mount(el, errorBox(err)); }
    const t = r.totals;
    mount(el, html`
        <div class="page-head"><div><h2>Placement reports</h2><p>Outcomes by company and department.</p></div>
            <div class="row no-print"><button class="btn" id="print">${icon("printer")}Print</button><button class="btn primary" id="csv">${icon("download")}Download CSV</button></div></div>
        <div class="grid g-stats">${stat({ icon: "users", label: "Students", value: t.students })}${stat({ icon: "award", label: "Placed students", value: t.placed, tone: "green" })}
            ${stat({ icon: "percent", label: "Placement rate (%)", value: t.placement_rate, tone: "blue" })}${stat({ icon: "file-text", label: "Applications", value: t.applications })}${stat({ icon: "check-check", label: "Interviews completed", value: t.interviews_completed, tone: "amber" })}</div>
        <div class="grid g-2" style="margin-bottom:18px">
            <div class="card"><h3>${icon("building-2")}By company</h3>${r.by_company.length ? html`<div class="chart-box"><canvas id="rc"></canvas></div>` : empty("building-2", "No companies yet")}</div>
            <div class="card"><h3>${icon("graduation-cap")}By department</h3>${r.by_department.length ? html`<div class="chart-box"><canvas id="rd"></canvas></div>` : empty("graduation-cap", "No students yet")}</div></div>
        <div class="card" style="margin-bottom:18px"><h3>${icon("table")}Company breakdown</h3>${table({ idKey: "company_name", rows: r.by_company, columns: [
            { label: "Company", key: "company_name" }, { label: "Jobs", key: "jobs" }, { label: "Applications", key: "applications" }, { label: "Shortlisted", key: "shortlisted" }, { label: "Selected", key: "selected" }] })}</div>
        <div class="card"><h3>${icon("award")}Selected students</h3>${r.selections.length ? table({ idKey: "email", rows: r.selections, columns: [
            { label: "Student", render: (s) => html`<strong>${s.student_name}</strong><div class="sub">${s.email}</div>` }, { label: "Department", key: "department" }, { label: "CGPA", render: (s) => s.cgpa ?? "-" },
            { label: "Company", key: "company_name" }, { label: "Job", key: "job_title" }] }) : empty("award", "No selections yet", "Selected students appear here once recruiters finalise offers.")}</div>`);
    animateCounts(el);
    if (r.by_company.length) drawChart($("#rc", el), "bar", r.by_company.slice(0, 10).map((c) => c.company_name), [
        { label: "Applications", data: r.by_company.slice(0, 10).map((c) => c.applications), backgroundColor: "#3B82F6" }, { label: "Selected", data: r.by_company.slice(0, 10).map((c) => c.selected), backgroundColor: "#10B981" }]);
    if (r.by_department.length) drawChart($("#rd", el), "bar", r.by_department.map((d) => d.department), [
        { label: "Students", data: r.by_department.map((d) => d.students), backgroundColor: "#8B5CF6" }, { label: "Placed", data: r.by_department.map((d) => d.placed), backgroundColor: "#10B981" }]);
    $("#print", el).addEventListener("click", () => window.print());
    $("#csv", el).addEventListener("click", async (e) => {
        setBusy(e.currentTarget, true);
        try { await download("/reports/placements.csv", "placement-report.csv"); } catch (err) { toast(errorMessage(err), "error"); }
        setBusy(e.currentTarget, false);
    });
}

// ---------- Notifications dropdown (used by the top bar) ----------
export async function loadNotifications() {
    return get("/notifications?limit=20");
}
export const markAllRead = () => post("/notifications/read-all");
