// E1 Database Engine tests. Run from the Smart folder:   node --test tests/e1.test.js
// Needs the Step B and Step C migrations applied. Creates its own rows (tagged with a unique
// prefix) and deletes them at the end, so your real data is never touched.
const test = require("node:test");
const assert = require("node:assert/strict");
const E1 = require("../E2_Database_Engine");
const { pool, withTransaction, errors, validators } = E1;

const TAG = `e1t${Date.now().toString(36)}`;
const ids = { students: [], companies: [], jobs: [], interviewers: [], rooms: [], applications: [], schedules: [] };
let seq = 0;
const uniq = (s) => `${TAG}_${s}_${++seq}`;

const newStudent = (o = {}) => ({ name: "Test Student", email: `${uniq("stu")}@test.edu`, phone: "9876543210", department: "CSE", semester: 5, cgpa: 8.2, ...o });

test.after(async () => {
    // Delete in foreign-key order. Failures here are reported but do not hide test results.
    const run = async (sql, p = []) => { try { await pool.execute(sql, p); } catch (e) { console.error("cleanup:", e.message); } };
    for (const id of ids.schedules) { await run("DELETE FROM alternativeslots WHERE schedule_id = ?", [id]); await run("DELETE FROM schedules WHERE schedule_id = ?", [id]); }
    for (const id of ids.applications) await run("DELETE FROM applications WHERE application_id = ?", [id]);
    await run("DELETE FROM users WHERE username LIKE ?", [`${TAG}%`]);
    for (const id of ids.jobs) await run("DELETE FROM jobs WHERE job_id = ?", [id]);
    for (const id of ids.companies) await run("DELETE FROM companies WHERE company_id = ?", [id]);
    for (const id of ids.students) await run("DELETE FROM students WHERE student_id = ?", [id]);
    for (const id of ids.interviewers) await run("DELETE FROM interviewers WHERE interviewer_id = ?", [id]);
    for (const id of ids.rooms) await run("DELETE FROM rooms WHERE room_id = ?", [id]);
    await pool.end();
});

// ---------- Schema ----------
test("schema: migrations are applied", async () => {
    const [[a]] = await pool.query("SELECT COUNT(*) n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notifications'");
    assert.equal(Number(a.n), 1, "notifications table missing: run Step B");
    const [[b]] = await pool.query("SELECT COUNT(*) n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME IN ('student_id','company_id','interviewer_id')");
    assert.equal(Number(b.n), 3, "users link columns missing: run Step B");
    const [[c]] = await pool.query("SELECT COUNT(*) n FROM information_schema.CHECK_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE()");
    assert.ok(Number(c.n) >= 7, "CHECK constraints missing: run Step C");
});

// ---------- Validators ----------
test("validators: datetime and id handling", () => {
    assert.equal(validators.normalizeDateTime("2027-03-01T09:30"), "2027-03-01 09:30:00");
    assert.throws(() => validators.normalizeDateTime("2027-02-30 10:00"), errors.ValidationError);
    assert.throws(() => validators.normalizeDateTime("2027-03-01 25:00"), errors.ValidationError);
    assert.throws(() => validators.normalizeDateTime("tomorrow"), errors.ValidationError);
    assert.equal(validators.validateId("12"), 12);
    for (const bad of [0, -1, 1.5, "abc", "1; DROP TABLE users", null, 2147483648]) {
        assert.throws(() => validators.validateId(bad), errors.ValidationError, String(bad));
    }
});

test("validators: password rules", () => {
    assert.throws(() => validators.validatePassword("short1"), errors.ValidationError);
    assert.throws(() => validators.validatePassword("allletters"), errors.ValidationError);
    assert.throws(() => validators.validatePassword("12345678"), errors.ValidationError);
    assert.throws(() => validators.validatePassword("a1".repeat(40)), errors.ValidationError); // > 72 bytes
    assert.equal(validators.validatePassword("goodpass1"), "goodpass1");
});

// ---------- Students ----------
test("students: create, read, update, list, delete", async () => {
    const s = await E1.students.create(newStudent({ name: `  ${TAG} Alice  `, email: `${uniq("a")}@TEST.edu` }));
    ids.students.push(s.student_id);
    assert.equal(s.name, `${TAG} Alice`, "name is trimmed");
    assert.equal(s.email, s.email.toLowerCase(), "email is lowercased");
    assert.equal(s.password_hash, undefined, "password_hash must never be returned");

    const u = await E1.students.update(s.student_id, { cgpa: "9.05", semester: 6, hacker: "x", student_id: 999999 });
    assert.equal(Number(u.cgpa), 9.05);
    assert.equal(u.semester, 6);
    assert.equal(u.student_id, s.student_id, "unknown fields are ignored");

    const l = await E1.students.list({ search: TAG, limit: 5 });
    assert.ok(l.total >= 1 && l.data.every((r) => r.password_hash === undefined));

    await E1.students.remove(s.student_id);
    await assert.rejects(E1.students.getById(s.student_id), errors.NotFoundError);
    ids.students.pop();
});

test("students: negative and boundary cases", async () => {
    await assert.rejects(E1.students.create({}), errors.ValidationError);
    await assert.rejects(E1.students.create(newStudent({ email: "not-an-email" })), errors.ValidationError);
    await assert.rejects(E1.students.create(newStudent({ cgpa: 10.01 })), errors.ValidationError);
    await assert.rejects(E1.students.create(newStudent({ cgpa: -0.1 })), errors.ValidationError);
    await assert.rejects(E1.students.create(newStudent({ semester: 0 })), errors.ValidationError);
    await assert.rejects(E1.students.create(newStudent({ semester: 13 })), errors.ValidationError);
    await assert.rejects(E1.students.create(newStudent({ name: "x".repeat(101) })), errors.ValidationError);
    // boundaries that must be accepted
    const lo = await E1.students.create(newStudent({ cgpa: 0, semester: 1 }));
    const hi = await E1.students.create(newStudent({ cgpa: 10, semester: 12 }));
    ids.students.push(lo.student_id, hi.student_id);
    assert.equal(Number(hi.cgpa), 10);

    const dup = newStudent();
    const first = await E1.students.create(dup);
    ids.students.push(first.student_id);
    await assert.rejects(E1.students.create(dup), (e) => e instanceof errors.ConflictError && e.code === "DUPLICATE");
    await assert.rejects(E1.students.getById(999999999), errors.NotFoundError);
    await assert.rejects(E1.students.remove(999999999), errors.NotFoundError);
});


test("security: SQL injection strings are stored as plain text, not executed", async () => {
    const evil = `${TAG}'); DROP TABLE students; --`;
    const s = await E1.students.create(newStudent({ name: evil }));
    ids.students.push(s.student_id);
    assert.equal(s.name, evil);

    // Search input is treated as a parameter, not executable SQL.
    const l = await E1.students.list({
        search: "' OR '1'='1",
        sortBy: "name; DROP TABLE students"
    });
    assert.equal(l.total, 0);

    // An unsafe filter column must be rejected.
    await assert.rejects(
        E1.students.list({ filters: { "1=1 --": "x" } }),
        errors.ValidationError
    );

    // Confirm that the students table still exists.
    const [[t]] = await pool.query("SELECT COUNT(*) n FROM students");
    assert.ok(Number(t.n) >= 1, "students table still exists");
});


// ---------- Companies, jobs ----------
test("companies and jobs: CRUD and rules", async () => {
    const c = await E1.companies.create({ company_name: `${TAG} Corp`, email: `${uniq("co")}@corp.com` });
    ids.companies.push(c.company_id);
    assert.equal(c.status, "Active");
    await assert.rejects(E1.companies.create({ company_name: "Dup", email: c.email }), errors.ConflictError);
    await assert.rejects(E1.companies.update(c.company_id, { status: "Banned" }), errors.ValidationError);

    const j = await E1.jobs.create({ company_id: c.company_id, job_title: `${TAG} Engineer`, minimum_cgpa: 7.5, application_deadline: "2099-12-31" });
    ids.jobs.push(j.job_id);
    assert.equal(j.status, "Open");
    await assert.rejects(E1.jobs.create({ company_id: 999999999, job_title: "Orphan" }), errors.ValidationError, "FK: unknown company");
    await assert.rejects(E1.jobs.create({ company_id: c.company_id, job_title: "Bad", minimum_cgpa: 11 }), errors.ValidationError);
    await assert.rejects(E1.jobs.create({ company_id: c.company_id, job_title: "Bad", application_deadline: "2026-02-30" }), errors.ValidationError);

    const moved = await E1.jobs.update(j.job_id, { job_title: `${TAG} Senior Engineer`, company_id: 1 });
    assert.equal(moved.company_id, c.company_id, "company_id is immutable");
    assert.ok((await E1.jobs.listOpen()).some((r) => r.job_id === j.job_id));
    assert.ok((await E1.jobs.listByCompany(c.company_id)).length === 1);

    await assert.rejects(E1.companies.remove(c.company_id), (e) => e.code === "HAS_DEPENDENTS", "cannot delete a company that has jobs");
});

// ---------- Applications ----------
test("applications: apply rules (open job, CGPA, duplicate, deadline)", async () => {
    const c = await E1.companies.create({ company_name: `${TAG} AppCo`, email: `${uniq("ap")}@corp.com` });
    ids.companies.push(c.company_id);
    const job = await E1.jobs.create({ company_id: c.company_id, job_title: `${TAG} Dev`, minimum_cgpa: 7.0, application_deadline: "2099-01-01" });
    const closed = await E1.jobs.create({ company_id: c.company_id, job_title: `${TAG} Closed`, status: "Closed" });
    const expired = await E1.jobs.create({ company_id: c.company_id, job_title: `${TAG} Expired`, application_deadline: "2000-01-01" });
    ids.jobs.push(job.job_id, closed.job_id, expired.job_id);
    const good = await E1.students.create(newStudent({ cgpa: 7.0 })); // exactly the minimum
    const weak = await E1.students.create(newStudent({ cgpa: 6.99 }));
    const nocgpa = await E1.students.create(newStudent({ cgpa: null }));
    ids.students.push(good.student_id, weak.student_id, nocgpa.student_id);

    const app = await E1.applications.apply({ student_id: good.student_id, job_id: job.job_id });
    ids.applications.push(app.application_id);
    assert.equal(app.status, "Applied");

    await assert.rejects(E1.applications.apply({ student_id: good.student_id, job_id: job.job_id }), (e) => e.code === "ALREADY_APPLIED");
    await assert.rejects(E1.applications.apply({ student_id: weak.student_id, job_id: job.job_id }), errors.ValidationError);
    await assert.rejects(E1.applications.apply({ student_id: nocgpa.student_id, job_id: job.job_id }), errors.ValidationError);
    await assert.rejects(E1.applications.apply({ student_id: good.student_id, job_id: closed.job_id }), errors.ValidationError);
    await assert.rejects(E1.applications.apply({ student_id: good.student_id, job_id: expired.job_id }), errors.ValidationError);
    await assert.rejects(E1.applications.apply({ student_id: 999999999, job_id: job.job_id }), errors.NotFoundError);
    await assert.rejects(E1.applications.apply({ student_id: good.student_id, job_id: 999999999 }), errors.NotFoundError);

    // Two identical simultaneous requests: exactly one must win.
    const racer = await E1.students.create(newStudent({ cgpa: 9 }));
    ids.students.push(racer.student_id);
    const results = await Promise.allSettled([1, 2, 3, 4, 5].map(() => E1.applications.apply({ student_id: racer.student_id, job_id: job.job_id })));
    const won = results.filter((r) => r.status === "fulfilled");
    assert.equal(won.length, 1, "exactly one concurrent application succeeds");
    ids.applications.push(won[0].value.application_id);

    const set = await E1.applications.setStatus(app.application_id, "Shortlisted");
    assert.equal(set.status, "Shortlisted");
    await assert.rejects(E1.applications.setStatus(app.application_id, "Hired"), errors.ValidationError);
    assert.equal((await E1.applications.listByStudent(good.student_id)).length, 1);
    assert.ok((await E1.applications.listByJob(job.job_id)).every((r) => r.password_hash === undefined));
});

// ---------- Users, registration ----------
test("users: registration, login lookup, password hashing", async () => {
    const email = `${uniq("reg")}@test.edu`;
    const { student, user } = await E1.registration.registerStudent(
        { name: `${TAG} Reg`, email, department: "ECE", semester: 3, cgpa: 8, username: uniq("reguser") }, "Passw0rdOK");
    ids.students.push(student.student_id);
    assert.equal(user.role, "Student");
    assert.equal(user.student_id, student.student_id);
    assert.equal(user.password_hash, undefined);

    const row = await E1.users.findForLogin(user.username);
    assert.ok(row.password_hash.startsWith("$2"), "stored as a bcrypt hash");
    assert.notEqual(row.password_hash, "Passw0rdOK");
    assert.equal(await E1.users.verifyPassword(row, "Passw0rdOK"), true);
    assert.equal(await E1.users.verifyPassword(row, "wrongpass1"), false);
    assert.equal(await E1.users.verifyPassword(null, "anything1"), false, "unknown user");
    assert.equal(await E1.users.findForLogin("nobody-" + TAG), null);

    await E1.users.changePassword(user.user_id, "NewPassw0rd");
    assert.equal(await E1.users.verifyPassword(await E1.users.findForLogin(email), "NewPassw0rd"), true, "login by email works");
});

test("registration is atomic: failed login insert rolls the profile back", async () => {
    const taken = uniq("taken");
    const first = await E1.registration.registerStudent({ name: `${TAG} One`, email: `${uniq("o")}@test.edu`, username: taken }, "Passw0rdOK");
    ids.students.push(first.student.student_id);

    const email2 = `${uniq("t")}@test.edu`;
    await assert.rejects(
        E1.registration.registerStudent({ name: `${TAG} Two`, email: email2, username: taken }, "Passw0rdOK"),
        errors.ConflictError);
    const [rows] = await pool.execute("SELECT student_id FROM students WHERE email = ?", [email2]);
    assert.equal(rows.length, 0, "student row was rolled back");

    await assert.rejects(E1.registration.registerStudent({ name: "Weak", email: `${uniq("w")}@test.edu` }, "weak"), errors.ValidationError);
});

test("users: role and profile-link rules", async () => {
    await assert.rejects(E1.users.createWithPassword({ username: uniq("x"), email: `${uniq("x")}@t.edu`, role: "Student" }, "Passw0rdOK"), errors.ValidationError, "Student without student_id");
    await assert.rejects(E1.users.createWithPassword({ username: uniq("x"), email: `${uniq("x")}@t.edu`, role: "Wizard" }, "Passw0rdOK"), errors.ValidationError);
    await assert.rejects(E1.users.createWithPassword({ username: uniq("x"), email: `${uniq("x")}@t.edu`, role: "Admin", student_id: 1 }, "Passw0rdOK"), errors.ValidationError, "Admin must not have a link");
    const admin = await E1.registration.registerStaff({ username: uniq("admin"), email: `${uniq("ad")}@test.edu`, role: "Admin" }, "AdminPass1");
    assert.equal(admin.role, "Admin");
    await assert.rejects(E1.registration.registerStaff({ username: uniq("s"), email: `${uniq("s")}@t.edu`, role: "Student" }, "AdminPass1"), errors.ValidationError);
});

// ---------- Interviewers, rooms ----------
test("interviewers and rooms: CRUD and filters", async () => {
    const iv = await E1.interviewers.create({ name: `${TAG} Iv`, email: `${uniq("iv")}@corp.com`, department: "HR" });
    const off = await E1.interviewers.create({ name: `${TAG} Off`, email: `${uniq("off")}@corp.com`, status: "Inactive" });
    ids.interviewers.push(iv.interviewer_id, off.interviewer_id);
    const active = await E1.interviewers.listActive();
    assert.ok(active.some((r) => r.interviewer_id === iv.interviewer_id));
    assert.ok(!active.some((r) => r.interviewer_id === off.interviewer_id));

    const r1 = await E1.rooms.create({ room_name: `${TAG} Room A`, capacity: 10, room_type: "Interview" });
    const r2 = await E1.rooms.create({ room_name: `${TAG} Room B`, capacity: 1, status: "Maintenance" });
    ids.rooms.push(r1.room_id, r2.room_id);
    await assert.rejects(E1.rooms.create({ room_name: "Zero", capacity: 0 }), errors.ValidationError);
    await assert.rejects(E1.rooms.create({ room_name: "Bad", status: "Broken" }), errors.ValidationError);
    const avail = await E1.rooms.listAvailable();
    assert.ok(avail.some((r) => r.room_id === r1.room_id) && !avail.some((r) => r.room_id === r2.room_id));
});

// ---------- Schedules, alternative slots ----------
test("schedules and alternative slots: data rules", async () => {
    const c = await E1.companies.create({ company_name: `${TAG} SchedCo`, email: `${uniq("sc")}@corp.com` });
    ids.companies.push(c.company_id);
    const job = await E1.jobs.create({ company_id: c.company_id, job_title: `${TAG} Role` });
    ids.jobs.push(job.job_id);
    const st = await E1.students.create(newStudent());
    ids.students.push(st.student_id);
    const app = await E1.applications.apply({ student_id: st.student_id, job_id: job.job_id });
    ids.applications.push(app.application_id);
    const iv = await E1.interviewers.create({ name: `${TAG} Iv2`, email: `${uniq("iv")}@corp.com` });
    const room = await E1.rooms.create({ room_name: `${TAG} R1` });
    const room2 = await E1.rooms.create({ room_name: `${TAG} R2` });
    ids.interviewers.push(iv.interviewer_id);
    ids.rooms.push(room.room_id, room2.room_id);

    const base = { application_id: app.application_id, interviewer_id: iv.interviewer_id, room_id: room.room_id, interview_type: "Technical" };
    await assert.rejects(E1.schedules.create({ ...base, start_time: "2099-05-01 10:00", end_time: "2099-05-01 10:00" }), errors.ValidationError, "zero length");
    await assert.rejects(E1.schedules.create({ ...base, start_time: "2099-05-01 11:00", end_time: "2099-05-01 10:00" }), errors.ValidationError, "end before start");
    await assert.rejects(E1.schedules.create({ ...base, start_time: "2099-05-01 10:00", end_time: "2099-05-01 11:00", interview_type: "Coffee Chat" }), errors.ValidationError);
    await assert.rejects(E1.schedules.create({ ...base, room_id: 999999999, start_time: "2099-05-01 10:00", end_time: "2099-05-01 11:00" }), errors.ValidationError, "FK: unknown room");

    const s = await E1.schedules.create({ ...base, start_time: "2099-05-01T10:00", end_time: "2099-05-01 10:45" });
    ids.schedules.push(s.schedule_id);
    assert.equal(s.status, "Scheduled");
    assert.equal(s.start_time, "2099-05-01 10:00:00");

    const d = await E1.schedules.getDetailed(s.schedule_id);
    assert.equal(d.student_name, st.name);
    assert.equal(d.company_name, c.company_name);
    assert.equal((await E1.schedules.listDetailed({ studentId: st.student_id })).length, 1);
    assert.equal((await E1.schedules.listDetailed({ interviewerId: iv.interviewer_id, status: "Confirmed" })).length, 0);
    await assert.rejects(E1.schedules.listDetailed({ status: "Bogus" }), errors.ValidationError);

    assert.equal((await E1.schedules.setStatus(s.schedule_id, "Confirmed")).status, "Confirmed");
    await assert.rejects(E1.schedules.setStatus(s.schedule_id, "Maybe"), errors.ValidationError);
    await assert.rejects(E1.schedules.update(s.schedule_id, { start_time: "2099-05-01 12:00" }), errors.ValidationError, "moving start past the stored end is rejected");

    // alternative slots
    const slots = [
        { suggested_room_id: room2.room_id, suggested_start_time: "2099-05-01 11:00", suggested_end_time: "2099-05-01 11:45" },
        { suggested_room_id: room.room_id, suggested_start_time: "2099-05-01 14:00", suggested_end_time: "2099-05-01 14:45" }
    ];
    assert.equal((await E1.alternativeSlots.replaceSuggestions(s.schedule_id, slots)).length, 2);
    assert.equal((await E1.alternativeSlots.replaceSuggestions(s.schedule_id, slots.slice(0, 1))).length, 1, "old suggestions replaced");
    assert.equal((await E1.alternativeSlots.listBySchedule(s.schedule_id)).length, 1);
    await assert.rejects(
        E1.alternativeSlots.replaceSuggestions(s.schedule_id, [slots[0], { ...slots[1], suggested_end_time: "2099-05-01 13:00" }]),
        errors.ValidationError);
    assert.equal((await E1.alternativeSlots.listBySchedule(s.schedule_id)).length, 1, "failed replace rolled back, previous suggestion kept");

    const done = await E1.schedules.submitFeedback(s.schedule_id, { result: "Pass", rating: 5, feedback: "Strong" });
    assert.equal(done.status, "Completed");
    await assert.rejects(E1.schedules.submitFeedback(s.schedule_id, { result: "Pass", rating: 6 }), errors.ValidationError);
    await assert.rejects(E1.schedules.submitFeedback(s.schedule_id, { result: "Maybe" }), errors.ValidationError);

    // notifications
    const admin = await E1.registration.registerStaff({ username: uniq("nadmin"), email: `${uniq("n")}@test.edu`, role: "Admin" }, "AdminPass1");
    const n = await E1.notifications.create(admin.user_id, "Interview confirmed");
    assert.equal((await E1.notifications.listForUser(admin.user_id, { unreadOnly: true })).length, 1);
    await E1.notifications.markRead(n.notification_id, admin.user_id);
    assert.equal((await E1.notifications.listForUser(admin.user_id, { unreadOnly: true })).length, 0);
    await assert.rejects(E1.notifications.markRead(n.notification_id, 999999999), errors.NotFoundError);
    await assert.rejects(E1.notifications.create(admin.user_id, ""), errors.ValidationError);
});

// ---------- Transactions ----------
test("transactions: COMMIT on success, ROLLBACK on error", async () => {
    const email1 = `${uniq("tx")}@test.edu`;
    const email2 = `${uniq("tx")}@test.edu`;

    const kept = await withTransaction(async (conn) => E1.students.create(newStudent({ email: email1 }), conn));
    ids.students.push(kept.student_id);
    assert.ok(await E1.students.findById(kept.student_id), "committed row is visible");

    await assert.rejects(withTransaction(async (conn) => {
        await E1.students.create(newStudent({ email: email2 }), conn);
        throw new Error("boom");
    }), /Database error|boom/);
    const [rows] = await pool.execute("SELECT student_id FROM students WHERE email = ?", [email2]);
    assert.equal(rows.length, 0, "rolled-back row is gone");

    // second statement fails -> first statement undone
    const email3 = `${uniq("tx")}@test.edu`;
    await assert.rejects(withTransaction(async (conn) => {
        await E1.students.create(newStudent({ email: email3 }), conn);
        await E1.students.create(newStudent({ email: email1 }), conn); // duplicate of `kept`
    }), errors.ConflictError);
    const [rows3] = await pool.execute("SELECT student_id FROM students WHERE email = ?", [email3]);
    assert.equal(rows3.length, 0);
});

test("transactions: connections are returned to the pool (no leak)", async () => {
    for (let i = 0; i < 25; i++) {
        await assert.rejects(withTransaction(async () => { throw new errors.ValidationError("x"); }), errors.ValidationError);
    }
    const [[r]] = await pool.query("SELECT 1 AS ok");
    assert.equal(r.ok, 1, "pool still serves queries after 25 failed transactions (limit is 10)");
});

// ---------- Stats ----------
test("stats: dashboard queries run and return numbers", async () => {
    const c = await E1.stats.dashboardCounts();
    for (const k of ["students", "companies", "jobs", "applications", "interviewers", "rooms", "pending_applications", "scheduled_interviews", "completed_interviews", "placed_students"]) {
        assert.equal(typeof c[k], "number", k);
    }
    assert.ok(c.students >= 1);
    assert.ok(Array.isArray(await E1.stats.applicationsByStatus()));
    assert.ok(Array.isArray(await E1.stats.schedulesByStatus()));
    assert.ok(Array.isArray(await E1.stats.interviewsPerDay(7)));
    assert.ok(Array.isArray(await E1.stats.placementsByCompany()));
    assert.ok(Array.isArray(await E1.stats.upcomingInterviews(5)));
});
