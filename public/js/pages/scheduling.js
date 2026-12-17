// The scheduling screen: pick application, interviewer, room and time, check availability,
// see exactly what conflicts, pick an alternative, and confirm. Booking always goes through the server,
// which re-checks everything inside a locked transaction, so a stale "available" can never double-book.
import { html, mount, icon, $, $$, get, post, toast, errorMessage, setBusy, fmtRange, fmtDate, fmtTime, todayStr, ApiError } from "../core.js";
import { loader, errorBox, empty, badge, formError } from "../ui.js";

const GROUPS = [["student", "user", "Student conflict"], ["interviewer", "user-check", "Interviewer conflict"], ["room", "door-open", "Room conflict"]];

function nextWorkingDay() {
    const d = new Date(); d.setDate(d.getDate() + 1);
    while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function resultHtml(res) {
    const alts = res.alternatives || [];
    const conflicts = res.conflicts || [], problems = res.problems || [];
    if (res.available) {
        return html`<div class="result ok">${icon("check-circle-2")}<div><h4>This slot is available</h4>
            <p class="muted">The student, the interviewer and the room are all free${res.request ? ` for ${res.request.duration_minutes} minutes` : ""}. Confirm to book it.</p></div></div>`;
    }
    return html`
        <div class="result bad">${icon("alert-octagon")}<div class="grow"><h4>This slot cannot be booked</h4>
            <p class="muted">Nothing has been booked. Fix the conflicts below or pick one of the suggested alternatives.</p>
            ${GROUPS.map(([type, ic, label]) => { const items = conflicts.filter((c) => c.type === type); return items.length ? html`<div class="conflict">${icon(ic)}<div><strong>${label}</strong>${items.map((c) => html`<div class="small muted">${c.message}</div>`)}</div></div>` : ""; })}
            ${problems.map((p) => html`<div class="conflict">${icon("ban")}<div>${p.message}</div></div>`)}
        </div></div>
        ${alts.length ? html`<div class="glass"><h3>${icon("sparkles")}Suggested alternatives</h3><p class="small muted" style="margin:-6px 0 12px">Ranked by how close they are to your request. Each one is free for the student, interviewer and room.</p>
            ${alts.map((a, i) => html`<div class="alt"><div class="rank">${a.rank}</div>
                <div class="grow"><strong>${fmtDate(a.start_time)}</strong> · ${fmtTime(a.start_time)}-${fmtTime(a.end_time)}<div class="small muted">${a.room_name} · ${a.reason}</div></div>
                <button class="btn sm primary" data-alt="${i}">Use this slot</button></div>`)}</div>`
            : problems.some((p) => p.type !== "room_unavailable") ? "" : html`<div class="card">${empty("calendar-x", "No alternative slots found", "Nothing is free in the next 7 working days for this student and interviewer. Try another interviewer.")}</div>`}`;
}

export async function scheduling(el, ctx, params = {}) {
    mount(el, loader());
    let data;
    try { data = await get("/schedules/form-data"); } catch (err) { return mount(el, errorBox(err)); }
    const { applications, interviewers, rooms, interview_types } = data;
    if (!applications.length || !interviewers.length || !rooms.length) {
        return mount(el, html`<div class="page-head"><div><h2>Schedule interview</h2></div></div><div class="card">${empty("clipboard-list", "Not ready to schedule yet",
            [!applications.length && "There are no applications waiting for an interview.", !interviewers.length && "Add an active interviewer.", !rooms.length && "Add an available room."].filter(Boolean).join(" "))}</div>`);
    }
    let lastAlternatives = [];

    mount(el, html`
        <div class="page-head"><div><h2>Schedule interview</h2><p>Every booking is checked for student, interviewer and room conflicts.</p></div></div>
        <div class="grid g-sched">
            <form class="glass" id="sched-form" novalidate>
                <div class="form-grid">
                    <label class="field full">Application *<select class="input" name="application_id" required>${applications.map((a) => html`<option value="${a.application_id}" ${String(a.application_id) === String(params.application) ? raw_selected() : ""}>${a.student_name} · ${a.job_title} @ ${a.company_name} (${a.status})</option>`)}</select></label>
                    <label class="field">Interviewer *<select class="input" name="interviewer_id" required>${interviewers.map((i) => html`<option value="${i.interviewer_id}">${i.name}${i.department ? " · " + i.department : ""}</option>`)}</select></label>
                    <label class="field">Room *<select class="input" name="room_id" required>${rooms.map((r) => html`<option value="${r.room_id}">${r.room_name}${r.location ? " · " + r.location : ""}</option>`)}</select></label>
                    <label class="field full">Date *<input class="input" type="date" name="date" value="${nextWorkingDay()}" min="${todayStr()}" required></label>
                    <label class="field">Start time *<input class="input" type="time" name="start" value="10:00" step="900" required></label>
                    <label class="field">End time *<input class="input" type="time" name="end" value="11:00" step="900" required></label>
                    <label class="field full">Interview type<select class="input" name="interview_type">${interview_types.map((t) => html`<option>${t}</option>`)}</select></label>
                </div>
                <div class="row" style="margin-top:20px">
                    <button class="btn" type="button" id="check-btn">${icon("search-check")}Check availability</button>
                    <button class="btn primary" type="button" id="book-btn">${icon("calendar-check")}Confirm booking</button>
                </div>
                <p class="small faint" style="margin-top:12px">Working hours are 09:00-18:00, Monday to Friday. Interviews last 15 to 180 minutes.</p>
            </form>
            <div id="result">${empty("calendar-search", "Check a time slot", "Fill in the form and choose Check availability. Conflicts and alternative slots appear here.")}</div>
        </div>`);

    const form = $("#sched-form", el), out = $("#result", el), checkBtn = $("#check-btn", el), bookBtn = $("#book-btn", el);
    const payload = () => {
        const v = Object.fromEntries(new FormData(form));
        return { application_id: Number(v.application_id), interviewer_id: Number(v.interviewer_id), room_id: Number(v.room_id),
            start_time: `${v.date} ${v.start}`, end_time: `${v.date} ${v.end}`, interview_type: v.interview_type || undefined };
    };
    const show = (res) => { lastAlternatives = res.alternatives || []; mount(out, resultHtml(res)); };
    const showError = (err) => mount(out, html`<div class="form-error">${errorMessage(err)}</div>`);

    async function check() {
        setBusy(checkBtn, true);
        try { show(await post("/schedules/check", payload())); }
        catch (err) { showError(err); }
        finally { setBusy(checkBtn, false); }
    }
    async function book() {
        setBusy(bookBtn, true);
        try {
            const s = await post("/schedules", payload());
            toast("Interview booked", "success");
            mount(out, html`<div class="result ok">${icon("party-popper")}<div class="grow"><h4>Interview booked</h4>
                <div class="small muted" style="margin:6px 0 12px">${s.student_name} with ${s.interviewer_name}<br>${fmtRange(s.start_time, s.end_time)} · ${s.room_name} · ${badge(s.status)}</div>
                <div class="row"><button class="btn sm primary" id="again">${icon("plus")}Schedule another</button><a class="btn sm" href="#/interviews">${icon("list")}View all interviews</a></div></div></div>`);
            $("#again", out).addEventListener("click", () => scheduling(el, ctx, {}));
        } catch (err) {
            if (err instanceof ApiError && err.code === "BOOKING_CONFLICT") { toast("That slot is not available", "error"); show({ available: false, ...err.data }); }
            else showError(err);
        } finally { setBusy(bookBtn, false); }
    }

    checkBtn.addEventListener("click", check);
    bookBtn.addEventListener("click", book);
    form.addEventListener("submit", (e) => e.preventDefault());
    // Editing the form makes the old result stale, so it is cleared rather than left misleading.
    form.addEventListener("input", () => { if (!out.querySelector(".empty")) mount(out, empty("calendar-search", "Form changed", "Choose Check availability to see the new result.")); });
    out.addEventListener("click", (e) => {
        const b = e.target.closest("[data-alt]");
        if (!b) return;
        const a = lastAlternatives[Number(b.dataset.alt)];
        form.elements.date.value = a.start_time.slice(0, 10);
        form.elements.start.value = a.start_time.slice(11, 16);
        form.elements.end.value = a.end_time.slice(11, 16);
        form.elements.room_id.value = String(a.room_id);
        check();
    });
}

// `selected` attribute for a <option> built inside html``.
function raw_selected() { return html`selected`; }
