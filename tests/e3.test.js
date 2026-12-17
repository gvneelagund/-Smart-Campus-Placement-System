// E3 Concurrency Engine tests against the real database.   node --test tests/e3.test.js
// Needs E1 and E2 in place plus the Step B/C migrations. Uses bookings in 2099 and deletes
// everything it creates. Many tests fire requests at the same time to prove no double booking.
const test = require("node:test");
const assert = require("node:assert/strict");
const E1 = require("../E2_Database_Engine");
const E2 = require("../E1_Scheduling_Engine");
const E3 = require("../E3_Concurrent_Booking_Engine");
const { pool, errors } = E1;
const iv = E2.intervals;

const TAG = `e3t${Date.now().toString(36)}`;
let seq = 0;
const uniq = (s) => `${TAG}_${s}_${++seq}`;
const created = { schedules: [], applications: [], jobs: [], companies: [], students: [], interviewers: [], rooms: [] };

const NOW = Date.UTC(2099, 4, 1);
const OPT = { now: NOW };

// Working days (Mon-Fri) starting 2099-06-01. Each test uses its own day so tests never interfere.
const WD = [];
for (let d = 1; WD.length < 40; d++) {
    const dt = new Date(Date.UTC(2099, 5, d));
    if (dt.getUTCDay() >= 1 && dt.getUTCDay() <= 5) WD.push(dt.toISOString().slice(0, 10));
}
const at = (n, hm) => `${WD[n]} ${hm}:00`;

let company, job, I, R, apps, adminUser, studentUser, interviewerUser, multi;

async function newApp(student, jobRow = job) {
    const a = await E1.applications.apply({ student_id: student.student_id, job_id: jobRow.job_id });
    created.applications.push(a.application_id);
    return a;
}
async function newJob(label) {
    const j = await E1.jobs.create({ company_id: company.company_id, job_title: `${TAG} ${label}` });
    created.jobs.push(j.job_id);
    return j;
}
async function newStudent(label) {
    const s = await E1.students.create({ name: `${TAG} ${label}`, email: `${uniq(label)}@test.edu`, cgpa: 8 });
    created.students.push(s.student_id);
    return s;
}

async function freshApp(label) {
    const st = await newStudent(label);
    return { app: await newApp(st), student: st };
}

const rq = (app, i, r, day, from, to) => ({
    application_id: app.application_id, interviewer_id: i.interviewer_id, room_id: r.room_id,
    start_time: at(day, from), end_time: at(day, to), interview_type: "Technical"
});
const book = (request, extra = {}) => E3.bookInterview(request, { ...OPT, createdBy: adminUser.user_id, ...extra });
const track = (s) => { created.schedules.push(s.schedule_id); return s; };
const settle = (promises) => Promise.allSettled(promises);
const booked = (res) => res.filter((r) => r.status === "fulfilled");
const conflicts = (res) => res.filter((r) => r.status === "rejected" && r.reason instanceof E3.BookingConflictError);

async function schedulesOnDay(n) {
    const [rows] = await pool.execute(
        "SELECT schedule_id, application_id, interviewer_id, room_id, start_time, end_time, status FROM schedules WHERE DATE(start_time) = ? AND application_id IN (" +
        created.applications.map(() => "?").join(",") + ")", [WD[n], ...created.applications]);
    return rows;
}

// The core safety property: among active bookings, no interviewer, room or student is used twice at overlapping times.
async function assertNoDoubleBooking() {
    const ids = created.applications;
    const ph = ids.map(() => "?").join(",");
    const blocking = E1.constants.BLOCKING_SCHEDULE_STATUS.map(() => "?").join(",");
    const [rows] = await pool.execute(
        `SELECT a.schedule_id AS a_id, b.schedule_id AS b_id,
                (a.interviewer_id = b.interviewer_id) AS same_interviewer, (a.room_id = b.room_id) AS same_room, (pa.student_id = pb.student_id) AS same_student
           FROM schedules a
           JOIN schedules b ON a.schedule_id < b.schedule_id AND a.start_time < b.end_time AND b.start_time < a.end_time
           JOIN applications pa ON pa.application_id = a.application_id
           JOIN applications pb ON pb.application_id = b.application_id
          WHERE a.application_id IN (${ph}) AND b.application_id IN (${ph})
            AND a.status IN (${blocking}) AND b.status IN (${blocking})
            AND (a.interviewer_id = b.interviewer_id OR a.room_id = b.room_id OR pa.student_id = pb.student_id)`,
        [...ids, ...ids, ...E1.constants.BLOCKING_SCHEDULE_STATUS, ...E1.constants.BLOCKING_SCHEDULE_STATUS]);
    assert.deepEqual(rows, [], "double booking found in the database");
}

test.before(async () => {
    company = await E1.companies.create({ company_name: `${TAG} Co`, email: `${uniq("co")}@corp.com` });
    created.companies.push(company.company_id);
    job = await newJob("Job");

    I = {}; R = {};
    for (const n of [1, 2, 3]) {
        I[n] = await E1.interviewers.create({ name: `${TAG} I${n}`, email: `${uniq("iv")}@corp.com` });
        R[n] = await E1.rooms.create({ room_name: `${TAG} R${n}`, room_type: "Interview" });
        created.interviewers.push(I[n].interviewer_id);
        created.rooms.push(R[n].room_id);
    }

    apps = [];
    const students = [];
    for (let n = 0; n < 24; n++) { const s = await newStudent(`S${n}`); students.push(s); apps.push(await newApp(s)); }
    apps.students = students;

    // One student with 6 applications (6 jobs), for same-student races.
    const m = await newStudent("Multi");
    multi = { student: m, apps: [] };
    for (let n = 0; n < 6; n++) multi.apps.push(await newApp(m, await newJob(`MJ${n}`)));

    adminUser = (await E1.registration.registerStaff({ username: uniq("adm"), email: `${uniq("adm")}@test.edu`, role: "Admin" }, "AdminPass1"));
    studentUser = await E1.users.createWithPassword({ username: uniq("stu"), email: `${uniq("su")}@test.edu`, role: "Student", student_id: students[0].student_id }, "Passw0rdOK");
    interviewerUser = await E1.users.createWithPassword({ username: uniq("ivu"), email: `${uniq("iu")}@test.edu`, role: "Interviewer", interviewer_id: I[1].interviewer_id }, "Passw0rdOK");
});

test.after(async () => {
    const run = async (sql, p = []) => { try { await pool.execute(sql, p); } catch (e) { console.error("cleanup:", e.message); } };
    // Schedules created by the engine are found by application, so nothing is missed.
    const ph = created.applications.map(() => "?").join(",");
    if (created.applications.length) {
        await run(`DELETE FROM alternativeslots WHERE schedule_id IN (SELECT schedule_id FROM schedules WHERE application_id IN (${ph}))`, created.applications);
        await run(`DELETE FROM schedules WHERE application_id IN (${ph})`, created.applications);
    }
    await run("DELETE FROM users WHERE username LIKE ?", [`${TAG}%`]);
    for (const id of created.applications) await run("DELETE FROM applications WHERE application_id = ?", [id]);
    for (const id of created.jobs) await run("DELETE FROM jobs WHERE job_id = ?", [id]);
    for (const id of created.companies) await run("DELETE FROM companies WHERE company_id = ?", [id]);
    for (const id of created.students) await run("DELETE FROM students WHERE student_id = ?", [id]);
    for (const id of created.interviewers) await run("DELETE FROM interviewers WHERE interviewer_id = ?", [id]);
    for (const id of created.rooms) await run("DELETE FROM rooms WHERE room_id = ?", [id]);
    await pool.end();
});

// ---------- Single booking ----------
test("booking saves the schedule, updates the application and notifies the parties", async () => {
    const s = track(await book(rq(apps[0], I[1], R[1], 0, "10:00", "11:00")));
    assert.equal(s.status, "Scheduled");
    assert.equal(s.start_time, at(0, "10:00"));
    assert.equal(s.interviewer_name, I[1].name);
    assert.equal(s.room_name, R[1].room_name);
    assert.equal(s.student_name, apps.students[0].name);
    assert.equal((await E1.schedules.getById(s.schedule_id)).created_by, adminUser.user_id);
    assert.equal((await E1.applications.getById(apps[0].application_id)).status, "Interview Scheduled");

    const forStudent = await E1.notifications.listForUser(studentUser.user_id);
    const forInterviewer = await E1.notifications.listForUser(interviewerUser.user_id);
    assert.equal(forStudent.length, 1);
    assert.equal(forInterviewer.length, 1);
    assert.match(forStudent[0].message, /^Interview scheduled: 2099-06-01 10:00 to 11:00, /);
});

test("a conflicting booking is refused with conflicts and ranked alternatives, and writes nothing", async () => {
    const before = (await schedulesOnDay(0)).length;
    const notesBefore = (await E1.notifications.listForUser(studentUser.user_id)).length;
    await assert.rejects(
        book(rq(apps[1], I[1], R[2], 0, "10:30", "11:30"), { candidateRoomIds: [R[1].room_id, R[2].room_id, R[3].room_id] }),
        (e) => {
            assert.ok(e instanceof E3.BookingConflictError);
            assert.equal(e.status, 409);
            assert.equal(e.code, "BOOKING_CONFLICT");
            assert.deepEqual(e.conflicts.map((c) => c.type), ["interviewer"]);
            assert.ok(e.alternatives.length > 0, "alternatives attached");
            assert.equal(e.alternatives[0].start_time, at(0, "11:00"));
            return true;
        });
    assert.equal((await schedulesOnDay(0)).length, before);
    assert.equal((await E1.applications.getById(apps[1].application_id)).status, "Applied");
    assert.equal((await E1.notifications.listForUser(studentUser.user_id)).length, notesBefore);
    // back-to-back is fine
    track(await book(rq(apps[1], I[1], R[2], 0, "11:00", "12:00")));
});

test("bad input is rejected before any lock; unknown ids are NotFound", async () => {
    const good = rq(apps[2], I[2], R[2], 1, "10:00", "11:00");
    await assert.rejects(book({ ...good, start_time: "garbage" }), errors.ValidationError);
    await assert.rejects(book({ ...good, end_time: good.start_time }), errors.ValidationError);
    await assert.rejects(book({ ...good, interview_type: "Coffee Chat" }), errors.ValidationError);
    await assert.rejects(book({ ...good, room_id: 999999999 }), errors.NotFoundError);
    await assert.rejects(book({ ...good, application_id: 999999999 }), errors.NotFoundError);
    await assert.rejects(book(null), errors.ValidationError);
    await assert.rejects(E3.bookInterview(good, { ...OPT, createdBy: 999999999 }), errors.ValidationError, "unknown created_by is an FK violation");
    assert.equal((await schedulesOnDay(1)).length, 0);
});

// ---------- Concurrency ----------
test("20 identical requests at once: exactly one booking", { timeout: 60000 }, async () => {
    const same = rq(apps[3], I[2], R[3], 2, "10:00", "11:00");
    const res = await settle(Array.from({ length: 20 }, () => book(same)));
    assert.equal(booked(res).length, 1);
    assert.equal(conflicts(res).length, 19, "every loser is a clean BookingConflictError");
    booked(res).forEach((r) => track(r.value));
    assert.equal((await schedulesOnDay(2)).length, 1);
    await assertNoDoubleBooking();
});

test("same room, different students and interviewers, same time: exactly one wins", { timeout: 60000 }, async () => {
    const res = await settle(Array.from({ length: 12 }, (_, n) => book(rq(apps[4 + n], I[1 + (n % 3)], R[1], 3, "14:00", "15:00"))));
    assert.equal(booked(res).length, 1);
    assert.equal(conflicts(res).length, 11);
    booked(res).forEach((r) => track(r.value));
    await assertNoDoubleBooking();
});

test("same interviewer, different students and rooms, same time: exactly one wins", { timeout: 60000 }, async () => {
    const res = await settle(Array.from({ length: 12 }, (_, n) => book(rq(apps[4 + n], I[1], R[1 + (n % 3)], 4, "14:00", "15:00"))));
    assert.equal(booked(res).length, 1);
    assert.equal(conflicts(res).length, 11);
    booked(res).forEach((r) => track(r.value));
    await assertNoDoubleBooking();
});

test("same student, different interviewers and rooms, same time: exactly one wins", { timeout: 60000 }, async () => {
    const combos = [[1, 1], [2, 2], [3, 3], [1, 2], [2, 3], [3, 1]];
    const res = await settle(multi.apps.map((a, n) => book(rq(a, I[combos[n][0]], R[combos[n][1]], 5, "10:00", "11:00"))));
    assert.equal(booked(res).length, 1);
    assert.equal(conflicts(res).length, 5);
    booked(res).forEach((r) => track(r.value));
    await assertNoDoubleBooking();
});

test("requests that share resources but do not overlap are all accepted (no false rejection, no deadlock)", { timeout: 60000 }, async () => {
    // 9 back-to-back half-hour slots, same interviewer and same room, 9 different students.
    const slots = ["09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "12:00", "12:30", "13:00"];
    const ends = ["09:30", "10:00", "10:30", "11:00", "11:30", "12:00", "12:30", "13:00", "13:30"];
    const res = await settle(slots.map((s, n) => book(rq(apps[10 + n], I[1], R[1], 6, s, ends[n]))));
    assert.equal(booked(res).length, 9, JSON.stringify(res.filter((r) => r.status === "rejected").map((r) => r.reason.message)));
    booked(res).forEach((r) => track(r.value));
    // three fully independent requests
    const res2 = await settle([0, 1, 2].map((n) => book(rq(apps[19 + n], I[1 + n], R[1 + n], 7, "10:00", "11:00"))));
    assert.equal(booked(res2).length, 3);
    booked(res2).forEach((r) => track(r.value));
    await assertNoDoubleBooking();
});

test("stress: 60 random overlapping requests at once keep the database consistent", { timeout: 120000 }, async () => {
    let seed = 987654321;
    const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
    const pool12 = [...apps.slice(0, 12)];
    const requests = Array.from({ length: 60 }, () => {
        const startMin = 9 * 60 + rnd(8) * 15;                 // 09:00 .. 10:45
        const dur = [30, 45, 60][rnd(3)];
        const f = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
        return rq(pool12[rnd(12)], I[1 + rnd(3)], R[1 + rnd(3)], 8, f(startMin), f(startMin + dur));
    });

    const res = await settle(requests.map((r) => book(r)));
    const unexpected = res.filter((r) => r.status === "rejected" && !(r.reason instanceof E3.BookingConflictError));
    assert.deepEqual(unexpected.map((r) => r.reason.message), [], "every failure is a clean conflict (no deadlock, timeout or crash)");

    const winners = booked(res).map((r) => track(r.value));
    assert.ok(winners.length >= 3, "some requests succeed");
    assert.equal((await schedulesOnDay(8)).length, winners.length, "rows in the database == successful bookings");
    await assertNoDoubleBooking();

    // No false rejections: every rejected request really overlaps a winner on its student, interviewer or room.
    const win = winners.map((w) => ({ s: iv.parseDateTime(w.start_time), e: iv.parseDateTime(w.end_time), i: w.interviewer_id, r: w.room_id, st: w.student_id }));
    const studentOf = new Map(pool12.map((a) => [a.application_id, a.student_id]));
    res.forEach((r, n) => {
        if (r.status !== "rejected") return;
        const q = requests[n], s = iv.parseDateTime(q.start_time), e = iv.parseDateTime(q.end_time);
        const hit = win.some((w) => w.s < e && s < w.e && (w.i === q.interviewer_id || w.r === q.room_id || w.st === studentOf.get(q.application_id)));
        assert.ok(hit, `request ${n} was rejected without a real conflict`);
    });
});

test("40 parallel requests with a pool of 10 connections finish (no pool starvation)", { timeout: 60000 }, async () => {
    const out = await E3.bookMany(Array.from({ length: 40 }, (_, n) => rq(apps[n % 12], I[1], R[1], 9, "10:00", "11:00")), { ...OPT, createdBy: adminUser.user_id });
    assert.equal(out.summary.total, 40);
    assert.equal(out.summary.booked, 1);
    assert.equal(out.summary.conflicts, 39);
    out.results.filter((r) => r.status === "booked").forEach((r) => track(r.schedule));
});

// ---------- Rollback ----------
test("a failure right before COMMIT rolls back the schedule, the status change and the notifications", async () => {
    const { app } = await freshApp("Rollback");
    const notesBefore = (await E1.notifications.listForUser(interviewerUser.user_id)).length;
    await assert.rejects(book(rq(app, I[1], R[1], 10, "10:00", "11:00"), {
        beforeCommit: async (conn, schedule) => {
            const [[inside]] = await conn.query("SELECT COUNT(*) n FROM schedules WHERE schedule_id = ?", [schedule.schedule_id]);
            assert.equal(Number(inside.n), 1, "the row exists inside the transaction");
            throw new Error("simulated crash before commit");
        }
    }), /simulated crash/);
    assert.equal((await schedulesOnDay(10)).length, 0, "no schedule row left behind");
    assert.equal((await E1.applications.getById(app.application_id)).status, "Applied", "application status unchanged");
    assert.equal((await E1.notifications.listForUser(interviewerUser.user_id)).length, notesBefore, "no notification left behind");
    // and the slot is still bookable afterwards
    track(await book(rq(app, I[1], R[1], 10, "10:00", "11:00")));
});

// ---------- Reschedule ----------
test("reschedule: moves the interview, keeps duration, expires old suggestions, notifies", async () => {
    const s = track(await book(rq(apps[13], I[1], R[1], 11, "10:00", "10:45")));
    await E1.alternativeSlots.replaceSuggestions(s.schedule_id, [{ suggested_room_id: R[2].room_id, suggested_start_time: at(11, "12:00"), suggested_end_time: at(11, "12:45") }]);
    await E3.confirmInterview(s.schedule_id);

    const moved = await E3.rescheduleInterview(s.schedule_id, { start_time: at(11, "15:00") }, OPT);
    assert.equal(moved.start_time, at(11, "15:00"));
    assert.equal(moved.end_time, at(11, "15:45"), "duration kept");
    assert.equal(moved.status, "Scheduled", "needs confirming again");
    assert.equal((await E1.alternativeSlots.listBySchedule(s.schedule_id))[0].recommendation_status, "Expired");

    const other = await E3.rescheduleInterview(s.schedule_id, { room_id: R[3].room_id, interviewer_id: I[2].interviewer_id }, OPT);
    assert.equal(other.room_id, R[3].room_id);
    assert.equal(other.interviewer_id, I[2].interviewer_id);

    await assert.rejects(E3.rescheduleInterview(s.schedule_id, {}, OPT), errors.ValidationError);
    await assert.rejects(E3.rescheduleInterview(s.schedule_id, { start_time: at(11, "08:00") }, OPT), errors.ValidationError, "outside working hours");
    await assert.rejects(E3.rescheduleInterview(999999999, { room_id: 1 }, OPT), errors.NotFoundError);
});

test("reschedule into a taken slot is refused with alternatives and leaves the interview untouched", async () => {
    const a = track(await book(rq(apps[14], I[1], R[1], 12, "10:00", "11:00")));
    track(await book(rq(apps[15], I[1], R[2], 12, "14:00", "15:00")));
    const err = await E3.rescheduleInterview(a.schedule_id, { start_time: at(12, "14:30"), end_time: at(12, "15:30") },
        { ...OPT, candidateRoomIds: [R[1].room_id, R[2].room_id, R[3].room_id] }).then(() => null, (e) => e);
    assert.ok(err instanceof E3.BookingConflictError);
    assert.ok(err.alternatives.length > 0);
    for (const alt of err.alternatives) {
        const check = await E2.checkAvailability({ application_id: apps[14].application_id, interviewer_id: I[1].interviewer_id, room_id: alt.room_id, start_time: alt.start_time, end_time: alt.end_time }, { ...OPT, excludeScheduleId: a.schedule_id });
        assert.equal(check.available, true, `${alt.start_time} is really free`);
    }
    const after = await E1.schedules.getById(a.schedule_id);
    assert.equal(after.start_time, at(12, "10:00"));
    // rescheduling within its own old window must not conflict with itself
    const nudged = await E3.rescheduleInterview(a.schedule_id, { start_time: at(12, "10:30") }, OPT);
    assert.equal(nudged.start_time, at(12, "10:30"));
});

test("two reschedules into the same slot at once: exactly one wins", { timeout: 60000 }, async () => {
    const a = track(await book(rq(apps[16], I[1], R[1], 13, "09:00", "10:00")));
    const b = track(await book(rq(apps[17], I[1], R[2], 13, "11:00", "12:00")));
    const res = await settle([
        E3.rescheduleInterview(a.schedule_id, { start_time: at(13, "14:00") }, OPT),
        E3.rescheduleInterview(b.schedule_id, { start_time: at(13, "14:00") }, OPT)
    ]);
    assert.equal(booked(res).length, 1);
    assert.equal(conflicts(res).length, 1);
    await assertNoDoubleBooking();
});

// ---------- Status changes ----------
test("status transitions follow the allowed table", async () => {
    const s = track(await book(rq(apps[18], I[2], R[1], 14, "10:00", "11:00")));
    await assert.rejects(E3.changeStatus(s.schedule_id, "Bogus"), errors.ValidationError);
    await assert.rejects(E3.changeStatus(999999999, "Confirmed"), errors.NotFoundError);
    assert.equal((await E3.confirmInterview(s.schedule_id)).status, "Confirmed");
    await assert.rejects(E3.confirmInterview(s.schedule_id), E3.InvalidTransitionError, "already confirmed");
    await assert.rejects(E3.rejectInterview(s.schedule_id), E3.InvalidTransitionError, "cannot reject after confirming");
    assert.equal((await E3.cancelInterview(s.schedule_id)).status, "Cancelled");
    await assert.rejects(E3.confirmInterview(s.schedule_id), E3.InvalidTransitionError, "cancelled is final");
    await assert.rejects(E3.rescheduleInterview(s.schedule_id, { start_time: at(14, "12:00") }, OPT), E3.InvalidTransitionError);
});

test("10 simultaneous confirmations: one transition, nine clean refusals", { timeout: 60000 }, async () => {
    const s = track(await book(rq(apps[19], I[3], R[3], 15, "10:00", "11:00")));
    const res = await settle(Array.from({ length: 10 }, () => E3.confirmInterview(s.schedule_id)));
    assert.equal(booked(res).length, 1);
    assert.equal(res.filter((r) => r.status === "rejected" && r.reason instanceof E3.InvalidTransitionError).length, 9);
});

test("cancelling frees the slot and the application; the slot can be booked again", async () => {
    const { app } = await freshApp("Cancel");
    const s = track(await book(rq(app, I[2], R[2], 16, "10:00", "11:00")));
    assert.equal((await E1.applications.getById(app.application_id)).status, "Interview Scheduled");
    await E3.cancelInterview(s.schedule_id);
    assert.equal((await E1.applications.getById(app.application_id)).status, "Shortlisted", "application is schedulable again");

    const again = track(await book(rq(apps[21], I[2], R[2], 16, "10:00", "11:00")));
    assert.equal(again.status, "Scheduled");
    await assertNoDoubleBooking();
});

test("cancelling one of two interviews keeps the application 'Interview Scheduled'", async () => {
    const { app } = await freshApp("TwoRounds");
    const first = track(await book(rq(app, I[3], R[3], 16, "09:00", "10:00")));
    track(await book(rq(app, I[3], R[3], 16, "11:00", "12:00")));
    await E3.cancelInterview(first.schedule_id);
    assert.equal((await E1.applications.getById(app.application_id)).status, "Interview Scheduled");
});

test("cancel racing with a new booking for the same slot never double-books", { timeout: 60000 }, async () => {
    for (let round = 0; round < 5; round++) {
        const day = 17 + round;
        const old = track(await book(rq(apps[22], I[1], R[1], day, "10:00", "11:00")));
        const [c, b] = await settle([E3.cancelInterview(old.schedule_id), book(rq(apps[23], I[1], R[1], day, "10:00", "11:00"))]);
        assert.equal(c.status, "fulfilled");
        assert.ok(b.status === "fulfilled" || b.reason instanceof E3.BookingConflictError, "the new booking succeeds or is a clean conflict");
        if (b.status === "fulfilled") track(b.value);
        await assertNoDoubleBooking();
    }
});

test("completing an interview stores the outcome", async () => {
    const s = track(await book(rq(apps[0], I[3], R[3], 22, "10:00", "11:00")));
    await assert.rejects(E3.completeInterview(s.schedule_id, { result: "Pass", rating: 6 }), errors.ValidationError);
    await assert.rejects(E3.completeInterview(s.schedule_id, { result: "Maybe" }), errors.ValidationError);
    const done = await E3.completeInterview(s.schedule_id, { result: "Pass", rating: 5, feedback: "Strong" });
    assert.equal(done.status, "Completed");
    assert.equal(done.result, "Pass");
    assert.equal(done.rating, 5);
    await assert.rejects(E3.cancelInterview(s.schedule_id), E3.InvalidTransitionError, "completed is final");
});

// ---------- Batches ----------
test("bookMany ordered mode: earlier requests win; each outcome is reported", async () => {
    const out = await E3.bookMany([
        rq(apps[1], I[3], R[3], 23, "10:00", "11:00"),
        rq(apps[2], I[3], R[2], 23, "10:30", "11:30"),                       // interviewer conflict with #1
        rq(apps[3], I[2], R[2], 23, "13:00", "14:00"),
        { ...rq(apps[3], I[2], R[2], 23, "15:00", "16:00"), start_time: "garbage" }
    ], { ...OPT, createdBy: adminUser.user_id, mode: "ordered" });
    assert.deepEqual(out.results.map((r) => r.status), ["booked", "conflict", "booked", "invalid"]);
    assert.deepEqual(out.summary, { total: 4, booked: 2, conflicts: 1, invalid: 1, errors: 0 });
    assert.equal(out.results[1].error.code, "BOOKING_CONFLICT");
    out.results.filter((r) => r.status === "booked").forEach((r) => track(r.schedule));
    await assert.rejects(E3.bookMany([], OPT), errors.ValidationError);
    await assert.rejects(E3.bookMany("x", OPT), errors.ValidationError);
    await assertNoDoubleBooking();
});
