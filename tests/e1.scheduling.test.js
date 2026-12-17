// E2 Scheduling Engine tests against the real database.   node --test tests/e2.test.js
// Needs E1 (with the Step B and Step C migrations). Creates tagged rows far in the future
// (June 2099) and deletes them afterwards. Nothing is booked in your real calendar.
const test = require("node:test");
const assert = require("node:assert/strict");
const E1 = require("../E2_Database_Engine");
const E2 = require("../E1_Scheduling_Engine");
const { pool, errors } = E1;
const iv = E2.intervals;

const TAG = `e2t${Date.now().toString(36)}`;
let seq = 0;
const uniq = (s) => `${TAG}_${s}_${++seq}`;
const created = { schedules: [], applications: [], jobs: [], companies: [], students: [], interviewers: [], rooms: [] };

// 2099-06-01 is a Monday. "Now" is set to the month before, so nothing is in the past.
const NOW = Date.UTC(2099, 4, 1);
const OPT = { now: NOW };
const D = { mon: "2099-06-01", tue: "2099-06-02", wed: "2099-06-03", fri: "2099-06-05", sat: "2099-06-06" };
const at = (day, hm) => `${D[day]} ${hm}:00`;

let c, job, S, A, I, R, X; // fixtures

async function newStudent(label) {
    const s = await E1.students.create({ name: `${TAG} ${label}`, email: `${uniq(label)}@test.edu`, cgpa: 8 });
    created.students.push(s.student_id);
    const app = await E1.applications.apply({ student_id: s.student_id, job_id: job.job_id });
    created.applications.push(app.application_id);
    return { student: s, app };
}

async function book(day, from, to, { app, interviewer, room, status } = {}) {
    const s = await E1.schedules.create({
        application_id: (app || A[1]).application_id,
        interviewer_id: (interviewer || I[1]).interviewer_id,
        room_id: (room || R[1]).room_id,
        start_time: at(day, from), end_time: at(day, to), interview_type: "Technical"
    });
    created.schedules.push(s.schedule_id);
    if (status) await E1.schedules.setStatus(s.schedule_id, status);
    return s;
}

const req = (a, i, r, day, from, to) => ({
    application_id: a.application_id, interviewer_id: i.interviewer_id, room_id: r.room_id,
    start_time: at(day, from), end_time: at(day, to)
});
const types = (res) => res.conflicts.map((x) => x.type).sort();

test.before(async () => {
    c = await E1.companies.create({ company_name: `${TAG} Co`, email: `${uniq("co")}@corp.com` });
    created.companies.push(c.company_id);
    job = await E1.jobs.create({ company_id: c.company_id, job_title: `${TAG} Job` });
    created.jobs.push(job.job_id);

    S = {}; A = {};
    for (const n of [1, 2, 3, 4]) { const r = await newStudent(`S${n}`); S[n] = r.student; A[n] = r.app; }
    await E1.applications.setStatus(A[4].application_id, "Rejected");

    I = {}; R = {};
    for (const [n, status] of [[1, "Active"], [2, "Active"], [3, "Inactive"]]) {
        I[n] = await E1.interviewers.create({ name: `${TAG} I${n}`, email: `${uniq("iv")}@corp.com`, status });
        created.interviewers.push(I[n].interviewer_id);
    }
    for (const [n, type, status] of [[1, "Interview", "Available"], [2, "Interview", "Available"], [3, "Lab", "Available"], [4, "Interview", "Maintenance"]]) {
        R[n] = await E1.rooms.create({ room_name: `${TAG} R${n}`, room_type: type, status, capacity: 5 });
        created.rooms.push(R[n].room_id);
    }
    // Base booking X: student S2 with interviewer I1 in room R2, Monday 10:00-11:00.
    X = await book("mon", "10:00", "11:00", { app: A[2], interviewer: I[1], room: R[2] });
});

test.after(async () => {
    const run = async (sql, p = []) => { try { await pool.execute(sql, p); } catch (e) { console.error("cleanup:", e.message); } };
    for (const id of created.schedules) { await run("DELETE FROM alternativeslots WHERE schedule_id = ?", [id]); await run("DELETE FROM schedules WHERE schedule_id = ?", [id]); }
    for (const id of created.applications) await run("DELETE FROM applications WHERE application_id = ?", [id]);
    for (const id of created.jobs) await run("DELETE FROM jobs WHERE job_id = ?", [id]);
    for (const id of created.companies) await run("DELETE FROM companies WHERE company_id = ?", [id]);
    for (const id of created.students) await run("DELETE FROM students WHERE student_id = ?", [id]);
    for (const id of created.interviewers) await run("DELETE FROM interviewers WHERE interviewer_id = ?", [id]);
    for (const id of created.rooms) await run("DELETE FROM rooms WHERE room_id = ?", [id]);
    await pool.end();
});

// ---------- Conflict detection ----------
test("free slot is available", async () => {
    const r = await E2.checkAvailability(req(A[1], I[2], R[1], "mon", "14:00", "15:00"), OPT);
    assert.equal(r.available, true);
    assert.deepEqual(r.conflicts, []);
    assert.equal(r.request.duration_minutes, 60);
    assert.equal(r.request.student_id, S[1].student_id);
});

test("detects interviewer, student and room conflicts separately", async () => {
    // I1 is busy 10:00-11:00 (interviewer conflict only: S1 and R1 are free)
    let r = await E2.checkAvailability(req(A[1], I[1], R[1], "mon", "10:30", "11:30"), OPT);
    assert.deepEqual(types(r), ["interviewer"]);
    assert.equal(r.conflicts[0].schedule_id, X.schedule_id);
    assert.equal(r.available, false);

    // S2 is busy 10:00-11:00 (student conflict only)
    r = await E2.checkAvailability(req(A[2], I[2], R[3], "mon", "10:15", "10:45"), OPT);
    assert.deepEqual(types(r), ["student"]);

    // R2 is busy 10:00-11:00 (room conflict only)
    r = await E2.checkAvailability(req(A[3], I[2], R[2], "mon", "10:00", "11:00"), OPT);
    assert.deepEqual(types(r), ["room"]);

    // everything at once
    r = await E2.checkAvailability(req(A[2], I[1], R[2], "mon", "10:30", "11:30"), OPT);
    assert.deepEqual(types(r), ["interviewer", "room", "student"]);
    assert.ok(r.conflicts.every((x) => /already booked/.test(x.message)));
});

test("back-to-back interviews do not conflict; one minute of overlap does", async () => {
    assert.equal((await E2.checkAvailability(req(A[1], I[1], R[2], "mon", "11:00", "12:00"), OPT)).available, true);
    assert.equal((await E2.checkAvailability(req(A[1], I[1], R[2], "mon", "09:00", "10:00"), OPT)).available, true);
    assert.equal((await E2.checkAvailability(req(A[1], I[1], R[1], "mon", "10:45", "11:45"), OPT)).available, false);
    assert.equal((await E2.checkAvailability(req(A[1], I[1], R[1], "mon", "09:15", "10:15"), OPT)).available, false);
});

test("cancelled, rejected and no-show bookings free the slot", async () => {
    for (const status of ["Cancelled", "Rejected", "No Show"]) {
        const s = await book("wed", "15:00", "16:00", { app: A[3], interviewer: I[2], room: R[1], status });
        const r = await E2.checkAvailability(req(A[3], I[2], R[1], "wed", "15:00", "16:00"), OPT);
        assert.equal(r.available, true, status);
        await E1.schedules.setStatus(s.schedule_id, "Scheduled");
        assert.equal((await E2.checkAvailability(req(A[3], I[2], R[1], "wed", "15:00", "16:00"), OPT)).available, false, `${status} reverted to Scheduled blocks again`);
        await E1.schedules.setStatus(s.schedule_id, "Cancelled");
    }
});

test("excludeScheduleId lets an interview be moved without conflicting with itself", async () => {
    const same = req(A[2], I[1], R[2], "mon", "10:00", "11:00");
    assert.equal((await E2.checkAvailability(same, OPT)).available, false);
    assert.equal((await E2.checkAvailability(same, { ...OPT, excludeScheduleId: X.schedule_id })).available, true);
});

// ---------- Request validation ----------
test("request validation: boundaries and bad input", async () => {
    const base = req(A[1], I[2], R[1], "mon", "09:00", "09:15");
    const bad = (patch, re) => assert.rejects(E2.checkAvailability({ ...base, ...patch }, OPT), (e) => e instanceof errors.ValidationError && re.test(e.message), JSON.stringify(patch));

    assert.equal((await E2.checkAvailability(base, OPT)).available, true, "09:00-09:15 is the earliest 15-minute slot");
    assert.equal((await E2.checkAvailability({ ...base, start_time: at("mon", "17:45"), end_time: at("mon", "18:00") }, OPT)).available, true, "ends exactly at closing time");
    assert.equal((await E2.checkAvailability({ ...base, start_time: at("mon", "10:00"), end_time: at("mon", "13:00") }, OPT)).available, true, "exactly 180 minutes");

    await bad({ start_time: at("mon", "10:00"), end_time: at("mon", "10:00") }, /after start/);
    await bad({ start_time: at("mon", "11:00"), end_time: at("mon", "10:00") }, /after start/);
    await bad({ start_time: at("mon", "10:00"), end_time: at("mon", "10:10") }, /at least 15/);
    await bad({ start_time: at("mon", "10:00"), end_time: at("mon", "13:01") }, /at most 180/);
    await bad({ start_time: at("mon", "08:45"), end_time: at("mon", "09:15") }, /between 09:00 and 18:00/);
    await bad({ start_time: at("mon", "17:50"), end_time: at("mon", "18:05") }, /between 09:00 and 18:00/);
    await bad({ start_time: at("sat", "10:00"), end_time: at("sat", "11:00") }, /working days/);
    await bad({ start_time: at("mon", "23:00"), end_time: at("tue", "01:00") }, /same day/);
    await bad({ start_time: "not a date" }, /YYYY-MM-DD/);
    await bad({ start_time: "2099-06-01 10:00'; DROP TABLE schedules; --" }, /YYYY-MM-DD/);
    await bad({ interviewer_id: "abc" }, /whole number/);
    await assert.rejects(E2.checkAvailability({}, OPT), errors.ValidationError);
    await assert.rejects(E2.checkAvailability(null, OPT), errors.ValidationError);

    await assert.rejects(E2.checkAvailability(base, { now: Date.UTC(2099, 5, 1, 9, 30) }), (e) => /past/.test(e.message), "start before now");
    assert.equal((await E2.checkAvailability(base, { now: Date.UTC(2099, 5, 1, 9, 30), settings: { ALLOW_PAST: true } })).available, true);
    assert.equal((await E2.checkAvailability({ ...base, start_time: at("mon", "07:00"), end_time: at("mon", "08:00") }, { ...OPT, settings: { ENFORCE_WORKING_HOURS: false } })).available, true);

    await assert.rejects(E2.checkAvailability({ ...base, room_id: 999999999 }, OPT), errors.NotFoundError);
    await assert.rejects(E2.checkAvailability({ ...base, interviewer_id: 999999999 }, OPT), errors.NotFoundError);
    await assert.rejects(E2.checkAvailability({ ...base, application_id: 999999999 }, OPT), errors.NotFoundError);
});

test("unusable resources are reported as problems", async () => {
    let r = await E2.checkAvailability(req(A[1], I[2], R[4], "mon", "14:00", "15:00"), OPT);
    assert.equal(r.available, false);
    assert.equal(r.problems[0].type, "room_unavailable");

    r = await E2.checkAvailability(req(A[1], I[3], R[1], "mon", "14:00", "15:00"), OPT);
    assert.equal(r.problems[0].type, "interviewer_inactive");

    r = await E2.checkAvailability(req(A[4], I[2], R[1], "mon", "14:00", "15:00"), OPT);
    assert.equal(r.problems[0].type, "application_status");
});

// ---------- Alternative recommendation ----------
const ROOMS = () => [R[1].room_id, R[2].room_id, R[3].room_id];

async function assertSuggestionsAreValid(request, alts, extra = {}) {
    const dur = (iv.parseDateTime(request.end_time) - iv.parseDateTime(request.start_time)) / 60000;
    const seen = new Map();
    for (const a of alts) {
        const res = await E2.checkAvailability({ ...request, room_id: a.room_id, start_time: a.start_time, end_time: a.end_time }, { ...OPT, ...extra });
        assert.equal(res.available, true, `suggestion ${a.start_time} room ${a.room_id} must be conflict-free`);
        assert.equal((iv.parseDateTime(a.end_time) - iv.parseDateTime(a.start_time)) / 60000, dur, "same duration");
        assert.equal(iv.parseDateTime(a.start_time) % (15 * 60000), 0, "on the 15-minute grid");
        seen.set(a.start_time, (seen.get(a.start_time) || 0) + 1);
    }
    for (const [t, n] of seen) assert.ok(n <= 2, `at most 2 suggestions for ${t}`);
    for (let i = 1; i < alts.length; i++) assert.ok(alts[i].score >= alts[i - 1].score, "ranked best first");
    assert.deepEqual(alts.map((a) => a.rank), alts.map((_, i) => i + 1));
}

test("alternatives for an interviewer conflict: nearest same-room slot ranks first", async () => {
    const request = req(A[1], I[1], R[1], "mon", "10:30", "11:30");
    const r = await E2.evaluateRequest(request, { ...OPT, candidateRoomIds: ROOMS() });
    assert.equal(r.available, false);
    assert.ok(r.alternatives.length > 0 && r.alternatives.length <= 5);
    const best = r.alternatives[0];
    assert.equal(best.start_time, at("mon", "11:00"));
    assert.equal(best.room_id, R[1].room_id);
    assert.equal(best.score, 30);
    assert.equal(best.same_room, true);
    assert.match(best.reason, /Same room, 30 min earlier the same day|Same room, 30 min later the same day/);
    await assertSuggestionsAreValid(request, r.alternatives);
});

test("alternatives for a room conflict: same time in another room ranks first", async () => {
    const request = req(A[3], I[2], R[2], "mon", "10:00", "11:00");
    const r = await E2.evaluateRequest(request, { ...OPT, candidateRoomIds: ROOMS() });
    assert.equal(r.available, false);
    const best = r.alternatives[0];
    assert.equal(best.start_time, at("mon", "10:00"));
    assert.equal(best.room_id, R[1].room_id, "same room type beats a Lab");
    assert.equal(best.score, 45);
    assert.equal(best.same_room, false);
    assert.ok(r.alternatives.every((a) => a.room_id !== R[2].room_id || a.start_time !== request.start_time));
    await assertSuggestionsAreValid(request, r.alternatives);
});

test("alternatives never suggest unusable rooms or past times", async () => {
    const maint = await E2.evaluateRequest(req(A[1], I[2], R[4], "mon", "14:00", "15:00"), { ...OPT, candidateRoomIds: [...ROOMS(), R[4].room_id] });
    assert.ok(maint.alternatives.length > 0);
    assert.ok(maint.alternatives.every((a) => a.room_id !== R[4].room_id), "Maintenance room is never suggested");
    assert.equal(maint.alternatives[0].start_time, at("mon", "14:00"), "same time, different room");

    const late = { now: Date.UTC(2099, 5, 1, 10, 20) };
    const r = await E2.evaluateRequest(req(A[1], I[1], R[1], "mon", "10:30", "11:30"), { ...late, candidateRoomIds: ROOMS() });
    assert.ok(r.alternatives.length > 0);
    for (const a of r.alternatives) assert.ok(a.start_time >= at("mon", "10:30"), `${a.start_time} is not in the past`);
});

test("alternatives skip weekends and a fully booked day", async () => {
    // I1 is busy Friday 16:30-18:00, so a Friday 17:00 request conflicts.
    await book("fri", "16:30", "18:00", { app: A[2], interviewer: I[1], room: R[2] });
    const r = await E2.evaluateRequest(req(A[1], I[1], R[1], "fri", "17:00", "18:00"), { ...OPT, candidateRoomIds: ROOMS() });
    assert.equal(r.available, false);
    assert.ok(r.alternatives.length > 0);
    for (const a of r.alternatives) {
        const dow = iv.dayOfWeek(iv.parseDateTime(a.start_time));
        assert.ok(dow >= 1 && dow <= 5, `${a.start_time} is a working day`);
    }
    assert.ok(r.alternatives[0].start_time < at("fri", "16:30") || r.alternatives[0].start_time > at("fri", "18:00"));

    // I2 is busy all of Tuesday: with a 1-day search window there is nothing to suggest...
    await book("tue", "09:00", "18:00", { app: A[3], interviewer: I[2], room: R[3] });
    const tue = req(A[1], I[2], R[1], "tue", "10:00", "11:00");
    const none = await E2.evaluateRequest(tue, { ...OPT, candidateRoomIds: ROOMS(), settings: { SEARCH_DAYS: 1 } });
    assert.equal(none.available, false);
    assert.deepEqual(none.alternatives, []);
    // ...and with the default window the suggestions move to other days.
    const wide = await E2.evaluateRequest(tue, { ...OPT, candidateRoomIds: ROOMS() });
    assert.ok(wide.alternatives.length > 0);
    assert.ok(wide.alternatives.every((a) => !a.start_time.startsWith(D.tue)));
    await assertSuggestionsAreValid(tue, wide.alternatives);
});

test("no alternatives when the interviewer is inactive or the application is rejected", async () => {
    const a = await E2.evaluateRequest(req(A[1], I[3], R[1], "mon", "14:00", "15:00"), { ...OPT, candidateRoomIds: ROOMS() });
    assert.deepEqual(a.alternatives, []);
    const b = await E2.evaluateRequest(req(A[4], I[2], R[1], "mon", "14:00", "15:00"), { ...OPT, candidateRoomIds: ROOMS() });
    assert.deepEqual(b.alternatives, []);
});

// ---------- Multiple requests ----------
test("batch: first-come-first-served, conflicts inside the batch are caught", async () => {
    const before = (await pool.query("SELECT COUNT(*) n FROM schedules"))[0][0].n;
    const out = await E2.evaluateBatch([
        req(A[1], I[2], R[1], "wed", "10:00", "11:00"),   // accepted
        req(A[3], I[2], R[2], "wed", "10:30", "11:30"),   // same interviewer overlapping #1
        req(A[1], I[1], R[3], "wed", "10:30", "11:00"),   // same student overlapping #1
        req(A[3], I[1], R[1], "wed", "10:15", "10:45"),   // same room overlapping #1
        req(A[3], I[1], R[3], "wed", "13:00", "14:00"),   // accepted
        { ...req(A[3], I[1], R[3], "wed", "13:00", "14:00"), start_time: "garbage" } // invalid
    ], { ...OPT, candidateRoomIds: ROOMS() });

    assert.deepEqual(out.results.map((r) => r.status), ["accepted", "conflict", "conflict", "conflict", "accepted", "invalid"]);
    assert.deepEqual(out.summary, { total: 6, accepted: 2, conflicts: 3, invalid: 1 });
    assert.deepEqual(types(out.results[1]), ["interviewer"]);
    assert.match(out.results[1].conflicts[0].message, /request #1 in this batch/);
    assert.deepEqual(types(out.results[2]), ["student"]);
    assert.deepEqual(types(out.results[3]), ["room"]);
    assert.ok(out.results[5].error);

    // alternatives for a batch conflict also avoid the earlier accepted request
    const hold = { start: iv.parseDateTime(at("wed", "10:00")), end: iv.parseDateTime(at("wed", "11:00")) };
    assert.ok(out.results[1].alternatives.length > 0);
    for (const a of out.results[1].alternatives) {
        assert.equal(iv.overlaps(hold, { start: iv.parseDateTime(a.start_time), end: iv.parseDateTime(a.end_time) }), false, `${a.start_time} overlaps the accepted request`);
    }
    const after = (await pool.query("SELECT COUNT(*) n FROM schedules"))[0][0].n;
    assert.equal(after, before, "the engine wrote nothing to the database");

    await assert.rejects(E2.evaluateBatch([], OPT), errors.ValidationError);
    await assert.rejects(E2.evaluateBatch("nope", OPT), errors.ValidationError);
});

test("batch: identical requests, only the first is accepted", async () => {
    const same = req(A[1], I[2], R[1], "wed", "16:00", "17:00");
    const out = await E2.evaluateBatch([same, same, same], { ...OPT, includeAlternatives: false });
    assert.deepEqual(out.results.map((r) => r.status), ["accepted", "conflict", "conflict"]);
});

// ---------- Reschedule support ----------
test("recommendForSchedule stores ranked suggestions through E1 and replaces older ones", async () => {
    const opts = { ...OPT, candidateRoomIds: ROOMS() };
    const first = await E2.recommendForSchedule(X.schedule_id, opts);
    assert.ok(first.length > 0);
    assert.ok(first.every((a) => !(a.room_id === X.room_id && a.start_time === X.start_time)), "never suggests the slot it already has");
    const stored = await E1.alternativeSlots.listBySchedule(X.schedule_id);
    assert.equal(stored.length, first.length);
    assert.deepEqual(stored.map((s) => s.alternative_id), first.map((s) => s.alternative_id));
    assert.deepEqual(stored.map((s) => s.suggested_start_time), first.map((s) => s.start_time));
    assert.ok(stored.every((s) => s.recommendation_status === "Suggested"));

    const second = await E2.recommendForSchedule(X.schedule_id, opts);
    assert.equal((await E1.alternativeSlots.listBySchedule(X.schedule_id)).length, second.length, "old suggestions replaced, not piled up");
    await assert.rejects(E2.recommendForSchedule(999999999, opts), errors.NotFoundError);
});

// ---------- Hook for E3 ----------
test("checks can run inside a transaction with row locking", async () => {
    const r = await E1.withTransaction((conn) =>
        E2.checkAvailability(req(A[1], I[2], R[1], "mon", "14:00", "15:00"), { ...OPT, lockRows: true }, conn));
    assert.equal(r.available, true);
});
