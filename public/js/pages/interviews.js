// Interview lists for every role. What each role can do is decided here for display only;
// the server enforces the same rules, so a hidden button is never the only protection.
import { html, mount, icon, $, get, post, patch, qs, toast, modal, confirmDialog, errorMessage, fmtDate, fmtTime, fmtRange, ApiError } from "../core.js";
import { table, onAction, badge, loader, empty, errorBox, formModal, formError } from "../ui.js";

const STAFF = ["Admin", "PlacementOfficer"];
const STATUSES = ["Scheduled", "Confirmed", "Completed", "Cancelled", "Rejected", "No Show"];
const OPEN = ["Scheduled", "Confirmed"];

const row2 = (k, v) => html`<div><div class="small faint">${k}</div><div>${v ?? "-"}</div></div>`;

function detailsBody(s, role) {
    return html`<div class="form-grid">
        ${row2("When", fmtRange(s.start_time, s.end_time))}${row2("Status", badge(s.status))}
        ${row2("Student", html`${s.student_name}<div class="small muted">${s.student_email}</div>`)}${row2("Job", html`${s.job_title}<div class="small muted">${s.company_name}</div>`)}
        ${row2("Interviewer", s.interviewer_name)}${row2("Room", html`${s.room_name}${s.room_location ? html`<div class="small muted">${s.room_location}</div>` : ""}`)}
        ${row2("Type", s.interview_type)}
        ${role !== "Student" ? html`${row2("Result", s.result ? badge(s.result) : "Not recorded")}${row2("Rating", s.rating ? `${s.rating} / 5` : "-")}
            <div class="full">${row2("Feedback", s.feedback || "-")}</div>` : ""}
    </div>`;
}

export async function interviews(el, ctx) {
    const role = ctx.user.role, staff = STAFF.includes(role);
    const state = { status: "", from: "" };
    let rows = [];

    mount(el, html`
        <div class="page-head"><div><h2>${role === "Student" ? "My interviews" : role === "Interviewer" ? "My interviews" : "Interview schedules"}</h2>
            <p>${staff ? "Confirm, reschedule or cancel interviews and review suggested alternatives." : role === "Interviewer" ? "Confirm interviews, record outcomes and mark no-shows." : role === "Recruiter" ? "Interviews and results for your company's applicants." : "Your scheduled interviews."}</p></div>
            ${staff ? html`<a class="btn primary" href="#/scheduling">${icon("calendar-plus")}Schedule interview</a>` : ""}</div>
        <div class="toolbar">
            <select class="input" style="width:auto" id="f-status" aria-label="Status"><option value="">Status: all</option>${STATUSES.map((s) => html`<option>${s}</option>`)}</select>
            <label class="row small muted">From <input class="input" style="width:auto" type="date" id="f-from"></label>
        </div>
        <div id="iv-body">${loader()}</div>`);
    const body = $("#iv-body", el);

    const columns = [
        { label: "When", render: (r) => html`<strong class="nowrap">${fmtDate(r.start_time)}</strong><div class="sub">${fmtTime(r.start_time)}-${fmtTime(r.end_time)}</div>` },
        ...(role !== "Student" ? [{ label: "Student", render: (r) => html`<strong>${r.student_name}</strong><div class="sub">${r.student_email}</div>` }] : []),
        { label: "Job", render: (r) => html`${r.job_title}<div class="sub">${r.company_name}</div>` },
        ...(role !== "Interviewer" ? [{ label: "Interviewer", key: "interviewer_name" }] : []),
        { label: "Room", render: (r) => html`${r.room_name}<div class="sub">${r.room_location || ""}</div>` },
        { label: "Status", render: (r) => badge(r.status) },
        ...(role !== "Student" ? [{ label: "Result", render: (r) => (r.result ? badge(r.result) : "-") }] : [])
    ];

    const actions = (r) => {
        const a = [{ name: "details", label: "Details", icon: "eye" }];
        if (staff) {
            if (r.status === "Scheduled") a.push({ name: "confirm", label: "Confirm", icon: "check", cls: "success" }, { name: "reject", label: "Reject", icon: "x", cls: "danger" });
            if (OPEN.includes(r.status)) a.push({ name: "reschedule", label: "Reschedule", icon: "calendar-clock" }, { name: "alternatives", label: "Alternative slots", icon: "sparkles" }, { name: "cancel", label: "Cancel", icon: "ban", cls: "danger" });
        } else if (role === "Interviewer") {
            if (r.status === "Scheduled") a.push({ name: "confirm", label: "Confirm", icon: "check", cls: "success" });
            if (OPEN.includes(r.status)) a.push({ name: "feedback", label: "Record outcome", icon: "clipboard-check", cls: "primary", text: " Outcome" }, { name: "noshow", label: "No show", icon: "user-x" });
        }
        return a;
    };

    async function load() {
        mount(body, loader());
        try {
            const res = await get(`/schedules${qs({ status: state.status, from: state.from ? `${state.from} 00:00` : "" })}`);
            rows = res.data;
            mount(body, rows.length ? table({ columns, rows, idKey: "schedule_id", actions })
                : html`<div class="card">${empty("calendar-x", "No interviews found", state.status || state.from ? "Try clearing the filters." : "Interviews will appear here once they are scheduled.")}</div>`);
        } catch (err) { mount(body, errorBox(err)); }
    }

    async function setStatus(id, status, message, danger) {
        if (message && !(await confirmDialog(message, { confirmText: status === "No Show" ? "Mark no-show" : status, danger }))) return;
        try { await patch(`/schedules/${id}/status`, { status }); toast(`Interview ${status.toLowerCase()}`, "success"); load(); }
        catch (err) { toast(errorMessage(err), "error"); }
    }

    onAction(body, async (act, id) => {
        const s = rows.find((r) => String(r.schedule_id) === id);
        if (!s) return;
        const who = html`<strong>${s.student_name}</strong> on ${fmtRange(s.start_time, s.end_time)}`;
        if (act === "details") modal({ title: "Interview details", body: detailsBody(s, role), wide: true });
        else if (act === "confirm") setStatus(id, "Confirmed");
        else if (act === "reject") setStatus(id, "Rejected", html`Reject the interview for ${who}? The slot is freed.`, true);
        else if (act === "cancel") setStatus(id, "Cancelled", html`Cancel the interview for ${who}? The slot is freed and the student is notified.`, true);
        else if (act === "noshow") setStatus(id, "No Show", html`Mark ${who} as a no-show?`, true);
        else if (act === "reschedule") reschedule(s);
        else if (act === "alternatives") alternatives(s);
        else if (act === "feedback") formModal({
            title: `Interview outcome: ${s.student_name}`, submitText: "Save outcome",
            fields: [
                { name: "result", label: "Result", type: "select", required: true, options: ["Pass", "Fail", "On Hold"] },
                { name: "rating", label: "Rating (1-5)", type: "number", min: 1, max: 5 },
                { name: "feedback", label: "Feedback", type: "textarea", help: "Visible to the placement office and the company, not to the student." }
            ],
            onSubmit: async (v) => { await post(`/schedules/${id}/feedback`, v); toast("Outcome saved. Interview completed.", "success"); load(); }
        });
    });

    async function reschedule(s) {
        const rooms = (await get("/schedules/form-data")).rooms;
        await formModal({
            title: `Reschedule: ${s.student_name}`, submitText: "Reschedule",
            values: { date: s.start_time.slice(0, 10), start: s.start_time.slice(11, 16), end: s.end_time.slice(11, 16), room_id: s.room_id },
            fields: [
                { name: "date", label: "Date", type: "date", required: true, full: true },
                { name: "start", label: "Start time", type: "time", required: true, step: "900" }, { name: "end", label: "End time", type: "time", required: true, step: "900" },
                { name: "room_id", label: "Room", type: "select", required: true, options: rooms.map((r) => ({ value: r.room_id, label: r.room_name })) }
            ],
            onSubmit: async (v) => {
                try {
                    await patch(`/schedules/${s.schedule_id}/reschedule`, { start_time: `${v.date} ${v.start}`, end_time: `${v.date} ${v.end}`, room_id: Number(v.room_id) });
                } catch (err) {
                    if (err instanceof ApiError && err.code === "BOOKING_CONFLICT" && err.data.alternatives?.length) {
                        const a = err.data.alternatives[0];
                        err.message = `${err.message}. Closest free slot: ${fmtDate(a.start_time)} ${fmtTime(a.start_time)}-${fmtTime(a.end_time)} in ${a.room_name} (use Alternative slots).`;
                    }
                    throw err;
                }
                toast("Interview rescheduled and the student notified", "success"); load();
            }
        });
    }

    async function alternatives(s) {
        const m = modal({ title: `Alternative slots: ${s.student_name}`, wide: true, body: html`<div id="alt-body">${loader()}</div>`,
            footer: html`<button class="btn" data-close>Close</button><button class="btn primary" id="gen">${icon("sparkles")}Find new suggestions</button>` });
        const box = $("#alt-body", m.el);
        const draw = (list) => mount(box, list.length ? html`${list.map((a) => html`<div class="alt"><div class="grow"><strong>${fmtDate(a.suggested_start_time || a.start_time)}</strong> · ${fmtTime(a.suggested_start_time || a.start_time)}-${fmtTime(a.suggested_end_time || a.end_time)}
                <div class="small muted">${a.room_name || "Room " + a.suggested_room_id} ${a.reason ? "· " + a.reason : ""}</div></div>${badge(a.recommendation_status || "Suggested")}
                ${(a.recommendation_status || "Suggested") === "Suggested" ? html`<button class="btn sm primary" data-accept="${a.alternative_id}">Move interview here</button>` : ""}</div>`)}`
            : empty("sparkles", "No saved suggestions", "Choose Find new suggestions to search the next 7 working days."));
        const loadSaved = async () => { try { draw((await get(`/schedules/${s.schedule_id}/alternatives`)).data); } catch (err) { mount(box, errorBox(err)); } };
        await loadSaved();
        $("#gen", m.el).addEventListener("click", async (e) => {
            e.currentTarget.disabled = true;
            try { draw((await post(`/schedules/${s.schedule_id}/alternatives/generate`)).data); } catch (err) { toast(errorMessage(err), "error"); }
            e.currentTarget.disabled = false;
        });
        box.addEventListener("click", async (e) => {
            const b = e.target.closest("[data-accept]");
            if (!b) return;
            b.disabled = true;
            try { await post(`/schedules/${s.schedule_id}/alternatives/${b.dataset.accept}/accept`); toast("Interview moved and the student notified", "success"); m.close(); load(); }
            catch (err) { toast(errorMessage(err), "error"); b.disabled = false; }
        });
    }

    $("#f-status", el).addEventListener("change", (e) => { state.status = e.target.value; load(); });
    $("#f-from", el).addEventListener("change", (e) => { state.from = e.target.value; load(); });
    await load();
}
