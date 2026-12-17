import { html, mount, icon, $, get, patch, toast, errorMessage, fmtRange, fmtDate, fmtTime } from "../core.js";
import { stat, animateCounts, loader, empty, errorBox, drawChart, badge } from "../ui.js";

const go = (hash) => { location.hash = hash; };

// ---------------- Admin / Placement officer ----------------
export async function adminDashboard(el) {
    mount(el, loader());
    let d;
    try { d = await get("/dashboard/admin"); } catch (err) { return mount(el, errorBox(err)); }
    const c = d.counts;
    const stats = [
        ["users", "Registered students", c.students, ""], ["building-2", "Companies", c.companies, "blue"], ["briefcase", "Job postings", c.jobs, ""],
        ["file-text", "Applications", c.applications, "blue"], ["user-check", "Interviewers", c.interviewers, ""], ["door-open", "Interview rooms", c.rooms, "blue"],
        ["calendar-clock", "Scheduled interviews", c.scheduled_interviews, "green"], ["hourglass", "Pending applications", c.pending_applications, "amber"],
        ["check-check", "Completed interviews", c.completed_interviews, "green"], ["alert-triangle", "Conflicts detected (30 days)", c.detected_conflicts, "red"]
    ];
    mount(el, html`
        <div class="page-head"><div><h2>Placement overview</h2><p>Live figures from the placement database.</p></div></div>
        <div class="grid g-stats">${stats.map(([ic, label, value, tone]) => stat({ icon: ic, label, value, tone }))}</div>
        <div class="glass" style="margin-bottom:18px"><h3>${icon("zap")}Quick actions</h3>
            <div class="actions-grid">
                <button class="btn primary" data-go="/scheduling">${icon("calendar-plus")}Schedule interview</button>
                <button class="btn" data-go="/students">${icon("user-plus")}Manage students</button>
                <button class="btn" data-go="/jobs">${icon("briefcase")}Manage jobs</button>
                <button class="btn" data-go="/applications">${icon("file-text")}Applications</button>
                <button class="btn" data-go="/reports">${icon("bar-chart-3")}Reports</button>
            </div></div>
        <div class="grid g-3" style="margin-bottom:18px">
            <div class="card"><h3>${icon("trophy")}Placement statistics</h3><div class="chart-box"><canvas id="ch-company" aria-label="Applications and selections per company"></canvas></div></div>
            <div class="card"><h3>${icon("pie-chart")}Application status</h3><div class="chart-box"><canvas id="ch-apps" aria-label="Applications by status"></canvas></div></div>
            <div class="card"><h3>${icon("line-chart")}Interview schedule (next 14 days)</h3><div class="chart-box"><canvas id="ch-days" aria-label="Interviews per day"></canvas></div></div>
        </div>
        <div class="grid g-3">
            <div class="card"><h3>${icon("calendar-days")}Upcoming interviews</h3>${d.upcoming_interviews.length ? html`<div class="list">${d.upcoming_interviews.map((u) => html`
                <div class="list-item"><div class="dot blue">${icon("clock")}</div><div class="grow"><strong>${u.student_name}</strong><div class="small muted">${u.company_name} · ${u.interviewer_name} · ${u.room_name}</div><div class="small faint">${fmtRange(u.start_time, u.end_time)}</div></div>${badge(u.status)}</div>`)}</div>` : empty("calendar-x", "No upcoming interviews")}</div>
            <div class="card"><h3>${icon("activity")}Recent activity</h3>${d.recent_activity.length ? html`<div class="list">${d.recent_activity.map((a) => html`
                <div class="list-item"><div class="dot ${a.kind === "interview" ? "green" : ""}">${icon(a.kind === "interview" ? "calendar-check" : "file-plus")}</div><div class="grow">${a.text}<div class="small faint">${fmtDate(a.at)}</div></div></div>`)}</div>` : empty("activity", "No activity yet")}</div>
            <div class="card"><h3>${icon("shield-alert")}Conflict alerts</h3>${d.conflict_alerts.length ? html`<div class="list">${d.conflict_alerts.map((a) => html`
                <div class="list-item"><div class="dot red">${icon("alert-octagon")}</div><div class="grow"><strong>${a.conflict_types.split(",").join(" + ")} conflict</strong><div class="small muted">${a.student_name || "Student"} with ${a.interviewer_name || "interviewer"} · ${a.room_name || "room"}</div><div class="small faint">${fmtRange(a.start_time, a.end_time)}</div></div><span class="tag">${a.source}</span></div>`)}</div>` : empty("shield-check", "No conflicts detected", "Clashes found while scheduling will appear here.")}</div>
        </div>`);
    animateCounts(el);
    el.addEventListener("click", (e) => { const b = e.target.closest("[data-go]"); if (b) go(b.dataset.go); });

    const ch = d.charts;
    drawChart($("#ch-company", el), "bar", ch.placements_by_company.map((x) => x.company), [
        { label: "Applications", data: ch.placements_by_company.map((x) => x.applications), backgroundColor: "#3B82F6" },
        { label: "Selected", data: ch.placements_by_company.map((x) => x.selected), backgroundColor: "#10B981" }]);
    drawChart($("#ch-apps", el), "doughnut", ch.applications_by_status.map((x) => x.status), [{ data: ch.applications_by_status.map((x) => x.count) }]);
    drawChart($("#ch-days", el), "line", ch.interviews_per_day.map((x) => x.day.slice(5)), [{ label: "Interviews", data: ch.interviews_per_day.map((x) => x.count) }]);
}

// ---------------- Student ----------------
export async function studentDashboard(el, ctx) {
    mount(el, loader());
    let d, up;
    try { [d, up] = await Promise.all([get("/dashboard/student"), get("/schedules?from=" + encodeURIComponent(new Date().toISOString().slice(0, 10) + " 00:00"))]); } catch (err) { return mount(el, errorBox(err)); }
    const upcoming = up.data.filter((s) => ["Scheduled", "Confirmed"].includes(s.status)).slice(0, 5);
    mount(el, html`
        <div class="page-head"><div><h2>Welcome, ${ctx.user.profile?.name || ctx.user.username}</h2><p>Track your applications and interviews.</p></div><button class="btn primary" data-go="/jobs">${icon("search")}Browse jobs</button></div>
        <div class="grid g-stats">${stat({ icon: "file-text", label: "My applications", value: d.applications })}${stat({ icon: "calendar-clock", label: "Upcoming interviews", value: d.upcoming_interviews, tone: "green" })}${stat({ icon: "briefcase", label: "Open jobs", value: d.open_jobs, tone: "blue" })}</div>
        <div class="grid g-2">
            <div class="card"><h3>${icon("pie-chart")}My application status</h3>${d.by_status.length ? html`<div class="chart-box short"><canvas id="ch-my"></canvas></div>` : empty("file-plus", "No applications yet", "Browse open jobs and apply.")}</div>
            <div class="card"><h3>${icon("calendar-days")}Upcoming interviews</h3>${upcoming.length ? html`<div class="list">${upcoming.map((s) => html`<div class="list-item"><div class="dot blue">${icon("calendar-clock")}</div><div class="grow"><strong>${s.company_name}</strong> · ${s.job_title}<div class="small muted">${fmtRange(s.start_time, s.end_time)}</div><div class="small faint">${s.room_name}${s.room_location ? " · " + s.room_location : ""} · ${s.interviewer_name}</div></div>${badge(s.status)}</div>`)}</div>` : empty("calendar-x", "No interviews scheduled")}</div>
        </div>`);
    animateCounts(el);
    el.addEventListener("click", (e) => { const b = e.target.closest("[data-go]"); if (b) go(b.dataset.go); });
    if (d.by_status.length) drawChart($("#ch-my", el), "doughnut", d.by_status.map((x) => x.status), [{ data: d.by_status.map((x) => x.count) }]);
}

// ---------------- Recruiter ----------------
export async function recruiterDashboard(el, ctx) {
    mount(el, loader());
    let d;
    try { d = await get("/dashboard/recruiter"); } catch (err) { return mount(el, errorBox(err)); }
    const pending = ctx.user.profile?.status === "Inactive";
    mount(el, html`
        <div class="page-head"><div><h2>${ctx.user.profile?.name || "Company"} dashboard</h2><p>Your jobs, applicants and interviews.</p></div><button class="btn primary" data-go="/myjobs">${icon("plus")}Post a job</button></div>
        ${pending ? html`<div class="form-error" style="background:rgba(245,158,11,.1);border-color:rgba(245,158,11,.4);color:#fbbf24">${icon("clock")} Your company is awaiting approval by the placement office. Students will see your jobs once it is approved.</div>` : ""}
        <div class="grid g-stats">${stat({ icon: "briefcase", label: "Jobs posted", value: d.jobs })}${stat({ icon: "door-open", label: "Open jobs", value: d.open_jobs, tone: "green" })}${stat({ icon: "users", label: "Applicants", value: d.applicants, tone: "blue" })}${stat({ icon: "calendar-clock", label: "Upcoming interviews", value: d.upcoming_interviews, tone: "amber" })}${stat({ icon: "check-check", label: "Interviews completed", value: d.completed_interviews, tone: "green" })}</div>
        <div class="card"><h3>${icon("pie-chart")}Applicants by status</h3>${d.by_status.length ? html`<div class="chart-box"><canvas id="ch-rec"></canvas></div>` : empty("users", "No applicants yet")}</div>`);
    animateCounts(el);
    el.addEventListener("click", (e) => { const b = e.target.closest("[data-go]"); if (b) go(b.dataset.go); });
    if (d.by_status.length) drawChart($("#ch-rec", el), "bar", d.by_status.map((x) => x.status), [{ label: "Applicants", data: d.by_status.map((x) => x.count) }]);
}

// ---------------- Interviewer ----------------
export async function interviewerDashboard(el, ctx) {
    mount(el, loader());
    let d, list;
    try { [d, list] = await Promise.all([get("/dashboard/interviewer"), get("/schedules")]); } catch (err) { return mount(el, errorBox(err)); }
    const next = list.data.filter((s) => ["Scheduled", "Confirmed"].includes(s.status)).slice(0, 5);
    const active = d.availability === "Active";
    mount(el, html`
        <div class="page-head"><div><h2>Hello, ${ctx.user.profile?.name || ctx.user.username}</h2><p>Your interview schedule at a glance.</p></div>
            <button class="btn ${active ? "success" : "danger"}" id="avail">${icon(active ? "toggle-right" : "toggle-left")}${active ? "Available for bookings" : "Not available"}</button></div>
        <div class="grid g-stats">${stat({ icon: "calendar-clock", label: "Upcoming", value: d.upcoming, tone: "blue" })}${stat({ icon: "sun", label: "Today", value: d.today, tone: "amber" })}${stat({ icon: "hourglass", label: "Awaiting confirmation", value: d.awaiting_confirmation })}${stat({ icon: "check-check", label: "Completed", value: d.completed, tone: "green" })}</div>
        <div class="card"><h3>${icon("calendar-days")}Next interviews</h3>${next.length ? html`<div class="list">${next.map((s) => html`<div class="list-item"><div class="dot blue">${icon("user")}</div><div class="grow"><strong>${s.student_name}</strong> · ${s.company_name} · ${s.job_title}<div class="small muted">${fmtRange(s.start_time, s.end_time)} · ${s.room_name}</div></div>${badge(s.status)}</div>`)}</div>` : empty("calendar-x", "Nothing scheduled")}
            <div style="margin-top:14px"><button class="btn" data-go="/interviews">${icon("list")}Open all my interviews</button></div></div>`);
    animateCounts(el);
    el.addEventListener("click", (e) => { const b = e.target.closest("[data-go]"); if (b) go(b.dataset.go); });
    $("#avail", el).addEventListener("click", async () => {
        try { await patch("/interviewers/me/availability", { status: active ? "Inactive" : "Active" }); toast(active ? "You will not receive new bookings" : "You are available for bookings", "success"); interviewerDashboard(el, ctx); }
        catch (err) { toast(errorMessage(err), "error"); }
    });
}
