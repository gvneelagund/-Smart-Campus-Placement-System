// E4 Web Application Engine tests: the real HTTP API on a real port, against the real database.
//   node --test tests/e4.test.js
// Needs E1-E3, the Step B/C/D migrations, and JWT_SECRET in .env (a temporary one is used if missing).
// Everything it creates carries a unique tag and is deleted at the end.
const crypto = require("crypto");
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) process.env.JWT_SECRET = crypto.randomBytes(48).toString("hex");

const test = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const E1 = require("../E2_Database_Engine");
const { createApp } = require("../E4_Web_Application_Engine/app");
const { pool } = E1;

const TAG = `e4t${Date.now().toString(36)}`;
const PW = "Passw0rd!";
let seq = 0;
const uniq = (s) => `${TAG}_${s}_${++seq}`;

// Working days in 2099, one per test group, so bookings from different tests never collide.
const WD = [];
for (let d = 1; WD.length < 30; d++) {
    const dt = new Date(Date.UTC(2099, 5, d));
    if (dt.getUTCDay() >= 1 && dt.getUTCDay() <= 5) WD.push(dt.toISOString().slice(0, 10));
}
const at = (n, hm) => `${WD[n]} ${hm}:00`;

let server, base, T = {}, F = {};
const leaks = [];

async function api(method, path, { token, body, raw, headers = {} } = {}) {
    const res = await fetch(base + path, {
        method,
        headers: { ...(body !== undefined && !raw ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
        body: body === undefined ? undefined : raw ? body : JSON.stringify(body)
    });
    const text = await res.text();
    if (/password_hash|\$2[aby]\$/.test(text)) leaks.push(`${method} ${path}`);
    let json = null;
    try { json = JSON.parse(text); } catch (_) { /* not JSON */ }
    return { status: res.status, body: json, text, headers: res.headers };
}
const login = async (identifier, password = PW) => (await api("POST", "/api/auth/login", { body: { identifier, password } })).body.token;
const slot = (appId, ivId, roomId, day, from, to, type = "Technical") => ({ application_id: appId, interviewer_id: ivId, room_id: roomId, start_time: at(day, from), end_time: at(day, to), interview_type: type });

test.before(async () => {
    const app = createApp();
    server = app.listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${server.address().port}`;

    // Accounts and data are created through E1 (the unit under test here is the HTTP layer).
    F.admin = await E1.registration.registerStaff({ username: uniq("admin"), email: `${uniq("a")}@t.edu`, role: "Admin" }, PW);
    F.officer = await E1.registration.registerStaff({ username: uniq("officer"), email: `${uniq("o")}@t.edu`, role: "PlacementOfficer" }, PW);
    F.coA = (await E1.registration.registerCompany({ company_name: `${TAG} CoA`, email: `${uniq("ca")}@c.com`, status: "Active" }, { username: uniq("recA") }, PW));
    F.coB = (await E1.registration.registerCompany({ company_name: `${TAG} CoB`, email: `${uniq("cb")}@c.com`, status: "Active" }, { username: uniq("recB") }, PW));
    const mk = async (label, cgpa) => E1.registration.registerStudent({ name: `${TAG} ${label}`, email: `${uniq(label)}@t.edu`, department: "CSE", semester: 6, cgpa, username: uniq(label) }, PW);
    F.alice = await mk("Alice", 8.5); F.bob = await mk("Bob", 6.0); F.cara = await mk("Cara", 9.0);
    F.iv1 = await E1.registration.registerInterviewer({ name: `${TAG} Iv1`, email: `${uniq("i1")}@c.com`, department: "CSE", username: uniq("iv1") }, PW);
    F.iv2 = await E1.registration.registerInterviewer({ name: `${TAG} Iv2`, email: `${uniq("i2")}@c.com`, username: uniq("iv2") }, PW);
    F.rooms = [];
    for (const n of [1, 2, 3]) F.rooms.push(await E1.rooms.create({ room_name: `${TAG} R${n}`, room_type: "Interview" }));
    F.jobA = await E1.jobs.create({ company_id: F.coA.company.company_id, job_title: `${TAG} Backend Dev`, minimum_cgpa: 7 });
    F.jobB = await E1.jobs.create({ company_id: F.coB.company.company_id, job_title: `${TAG} Data Analyst` });
    F.jobClosed = await E1.jobs.create({ company_id: F.coA.company.company_id, job_title: `${TAG} Closed Role`, status: "Closed" });

    T.admin = await login(F.admin.username);
    T.officer = await login(F.officer.username);
    T.recA = await login(F.coA.user.username);
    T.recB = await login(F.coB.user.username);
    T.alice = await login(F.alice.user.username);
    T.bob = await login(F.bob.user.username);
    T.cara = await login(F.cara.user.username);
    T.iv1 = await login(F.iv1.user.username);
    T.iv2 = await login(F.iv2.user.username);
});

test.after(async () => {
    const run = async (sql, p = []) => { try { await pool.execute(sql, p); } catch (e) { console.error("cleanup:", e.message); } };
    const like = `${TAG}%`;
    // Student names may start with something else (the formula-injection test uses =HYPERLINK(...)), so match the tag anywhere.
    const anywhere = `%${TAG}%`;
    await run("DELETE FROM conflict_log WHERE user_id IN (SELECT user_id FROM users WHERE username LIKE ?)", [like]);
    await run("DELETE FROM alternativeslots WHERE schedule_id IN (SELECT sc.schedule_id FROM schedules sc JOIN applications a ON a.application_id = sc.application_id JOIN students s ON s.student_id = a.student_id WHERE s.name LIKE ?)", [anywhere]);
    await run("DELETE FROM schedules WHERE application_id IN (SELECT a.application_id FROM applications a JOIN students s ON s.student_id = a.student_id WHERE s.name LIKE ?)", [anywhere]);
    await run("DELETE FROM applications WHERE student_id IN (SELECT student_id FROM students WHERE name LIKE ?)", [anywhere]);
    await run("DELETE FROM users WHERE username LIKE ?", [like]);
    await run("DELETE FROM jobs WHERE job_title LIKE ?", [like]);
    await run("DELETE FROM companies WHERE company_name LIKE ?", [like]);
    await run("DELETE FROM students WHERE name LIKE ?", [anywhere]);
    await run("DELETE FROM interviewers WHERE name LIKE ?", [like]);
    await run("DELETE FROM rooms WHERE room_name LIKE ?", [like]);
    await new Promise((r) => server.close(r));
    await pool.end();
});

// ================= Platform =================
test("health check, security headers, JSON 404, front end is served", async () => {
    const h = await api("GET", "/api/health");
    assert.equal(h.status, 200);
    assert.equal(h.body.status, "ok");
    assert.match(h.headers.get("content-security-policy"), /script-src 'self'/);
    assert.equal(h.headers.get("x-content-type-options"), "nosniff");
    assert.equal(h.headers.get("x-frame-options"), "DENY");
    assert.equal(h.headers.get("x-powered-by"), null);
    assert.equal(h.headers.get("cache-control"), "no-store");

    assert.equal((await api("GET", "/api/nope")).status, 401, "unknown routes do not reveal themselves to anonymous callers");
    const nf = await api("GET", "/api/nope", { token: T.admin });
    assert.equal(nf.status, 404);
    assert.equal(nf.body.error.code, "NOT_FOUND");

    const page = await fetch(base + "/");
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<title>/);
    assert.equal((await fetch(base + "/vendor/chart.js")).status, 200);
    assert.equal((await fetch(base + "/vendor/lucide.js")).status, 200);
});

test("malformed input is rejected cleanly", async () => {
    const bad = await api("POST", "/api/auth/login", { raw: true, body: "{not json", headers: { "Content-Type": "application/json" } });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error.code, "INVALID_JSON");
    const big = await api("POST", "/api/auth/login", { body: { identifier: "x".repeat(200000), password: "y" } });
    assert.equal(big.status, 413);
    assert.equal((await api("GET", "/api/students/abc", { token: T.admin })).status, 400);
    assert.equal((await api("GET", "/api/students/0", { token: T.admin })).status, 400);
    assert.equal((await api("GET", "/api/students/99999999", { token: T.admin })).status, 404);
    assert.equal((await api("POST", "/api/students", { token: T.admin, body: [] })).status, 400);
    assert.equal((await api("POST", "/api/rooms", { token: T.admin, body: { room_name: "" } })).status, 400);
    const err = (await api("POST", "/api/students", { token: T.admin, body: { name: "x", password: PW } })).body.error;
    assert.equal(err.code, "VALIDATION_ERROR");
    assert.ok(Array.isArray(err.details));
});

// ================= Authentication =================
test("student registration and login", async () => {
    const email = `${uniq("reg")}@t.edu`;
    const body = { name: `${TAG} Reg`, email, department: "ECE", semester: 4, cgpa: 7.5, password: PW };
    const r = await api("POST", "/api/auth/register/student", { body });
    assert.equal(r.status, 201);
    assert.ok(r.body.token);
    assert.equal(r.body.user.role, "Student");
    assert.equal(r.body.user.profile.name, `${TAG} Reg`);

    assert.equal((await api("POST", "/api/auth/register/student", { body })).status, 409, "duplicate email");
    assert.equal((await api("POST", "/api/auth/register/student", { body: { ...body, email: `${uniq("w")}@t.edu`, password: "weak" } })).status, 400);
    assert.equal((await api("POST", "/api/auth/register/student", { body: { ...body, email: `${uniq("w")}@t.edu`, cgpa: 11 } })).status, 400);
    // role cannot be injected through registration
    const sneaky = await api("POST", "/api/auth/register/student", { body: { ...body, email: `${uniq("s")}@t.edu`, role: "Admin", status: "Active", user_id: 1 } });
    assert.equal(sneaky.body.user.role, "Student");

    const l = await api("POST", "/api/auth/login", { body: { identifier: email.toUpperCase(), password: PW } });
    assert.equal(l.status, 200, "login by email, case-insensitive");
    const me = await api("GET", "/api/auth/me", { token: l.body.token });
    assert.equal(me.body.user.email, email);
});

test("login failures reveal nothing", async () => {
    const wrong = await api("POST", "/api/auth/login", { body: { identifier: F.alice.user.username, password: "Wrong1234" } });
    const unknown = await api("POST", "/api/auth/login", { body: { identifier: `${TAG}_nobody`, password: "Wrong1234" } });
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.deepEqual(wrong.body, unknown.body, "same answer for wrong password and unknown user");
    for (const body of [{}, { identifier: "a" }, { identifier: 5, password: 5 }, { identifier: ["a"], password: "b" }, { identifier: {}, password: "b" }]) {
        assert.equal((await api("POST", "/api/auth/login", { body })).status, 400, JSON.stringify(body));
    }
    for (const evil of ["' OR '1'='1", "admin'--", "\" OR \"\"=\"", "x'; DROP TABLE users; --"]) {
        assert.equal((await api("POST", "/api/auth/login", { body: { identifier: evil, password: "' OR '1'='1" } })).status, 401, evil);
    }
    assert.ok((await pool.query("SELECT COUNT(*) n FROM users"))[0][0].n >= 1, "users table still exists");
});

test("tokens: missing, forged, expired, wrong algorithm, revoked account", async () => {
    const good = T.alice;
    assert.equal((await api("GET", "/api/auth/me")).status, 401);
    assert.equal((await api("GET", "/api/auth/me", { headers: { Authorization: "Bearer garbage" } })).status, 401);
    assert.equal((await api("GET", "/api/auth/me", { headers: { Authorization: `Basic ${good}` } })).status, 401);

    const [h, p, s] = good.split(".");
    const flipped = `${h}.${p}.${s.slice(0, -2)}${s.endsWith("A") ? "B" : "A"}B`;
    assert.equal((await api("GET", "/api/auth/me", { token: flipped })).status, 401, "tampered signature");

    const payload = JSON.parse(Buffer.from(p, "base64url"));
    const evilPayload = Buffer.from(JSON.stringify({ ...payload, role: "Admin" })).toString("base64url");
    assert.equal((await api("GET", "/api/auth/me", { token: `${h}.${evilPayload}.${s}` })).status, 401, "payload edited, signature kept");

    const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString("base64url")}.${p}.`;
    assert.equal((await api("GET", "/api/auth/me", { headers: { Authorization: `Bearer ${none}` } })).status, 401, "alg none");

    const foreign = jwt.sign({ sub: F.admin.user_id, role: "Admin" }, "x".repeat(48));
    assert.equal((await api("GET", "/api/auth/me", { token: foreign })).status, 401, "signed with another secret");

    const expired = jwt.sign({ sub: F.admin.user_id, role: "Admin" }, process.env.JWT_SECRET, { expiresIn: -10 });
    assert.equal((await api("GET", "/api/auth/me", { token: expired })).status, 401, "expired");

    // a valid token whose role claim says Admin does not make a student an admin: the database decides
    const lying = jwt.sign({ sub: F.alice.user.user_id, role: "Admin" }, process.env.JWT_SECRET);
    assert.equal((await api("GET", "/api/users", { token: lying })).status, 403);

    // suspended accounts lose access immediately, even with an unexpired token
    const temp = await E1.registration.registerStaff({ username: uniq("temp"), email: `${uniq("t")}@t.edu`, role: "PlacementOfficer" }, PW);
    const tok = await login(temp.username);
    assert.equal((await api("GET", "/api/auth/me", { token: tok })).status, 200);
    assert.equal((await api("PATCH", `/api/users/${temp.user_id}/status`, { token: T.admin, body: { status: "Suspended" } })).status, 200);
    assert.equal((await api("GET", "/api/auth/me", { token: tok })).status, 401, "suspended");
    assert.equal((await api("POST", "/api/auth/login", { body: { identifier: temp.username, password: PW } })).status, 401, "cannot log in while suspended");
    await api("PATCH", `/api/users/${temp.user_id}/status`, { token: T.admin, body: { status: "Active" } });
    assert.equal((await api("GET", "/api/auth/me", { token: tok })).status, 200, "reactivated");
});

test("change password", async () => {
    const u = await E1.registration.registerStaff({ username: uniq("pw"), email: `${uniq("p")}@t.edu`, role: "PlacementOfficer" }, PW);
    const tok = await login(u.username);
    assert.equal((await api("POST", "/api/auth/change-password", { token: tok, body: { current_password: "nope1234", new_password: "NewPassw0rd" } })).status, 401);
    assert.equal((await api("POST", "/api/auth/change-password", { token: tok, body: { current_password: PW, new_password: "short" } })).status, 400);
    assert.equal((await api("POST", "/api/auth/change-password", { token: tok, body: { current_password: PW, new_password: "NewPassw0rd" } })).status, 200);
    assert.equal((await api("POST", "/api/auth/login", { body: { identifier: u.username, password: PW } })).status, 401, "old password stops working");
    assert.equal((await api("POST", "/api/auth/login", { body: { identifier: u.username, password: "NewPassw0rd" } })).status, 200);
});

test("login attempts are rate limited per address and username", async () => {
    const app = createApp({ limits: { loginMax: 3 } });
    const srv = app.listen(0);
    await new Promise((r) => srv.once("listening", r));
    const url = `http://127.0.0.1:${srv.address().port}/api/auth/login`;
    const attempt = (id, pw) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier: id, password: pw }) });
    const target = F.alice.user.username;
    for (let i = 0; i < 3; i++) assert.equal((await attempt(target, "Wrong1234")).status, 401);
    const blocked = await attempt(target, PW); // even the right password is refused while blocked
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get("retry-after")) > 0);
    assert.equal((await attempt(F.bob.user.username, PW)).status, 200, "other usernames are unaffected");
    await new Promise((r) => srv.close(r));
});

test("company registration starts inactive: its jobs stay hidden until approved", async () => {
    const email = `${uniq("newco")}@c.com`;
    const r = await api("POST", "/api/auth/register/company", { body: { company_name: `${TAG} NewCo`, email, password: PW, username: uniq("newrec") } });
    assert.equal(r.status, 201);
    assert.equal(r.body.user.role, "Recruiter");
    const rec = r.body.token;
    const job = await api("POST", "/api/jobs", { token: rec, body: { job_title: `${TAG} Hidden Role` } });
    assert.equal(job.status, 201);
    assert.equal(job.body.company_id, r.body.user.company_id);

    const seen = async () => (await api("GET", `/api/jobs?search=${encodeURIComponent(TAG + " Hidden")}`, { token: T.alice })).body.data.length;
    assert.equal(await seen(), 0, "not visible while the company is inactive");
    assert.equal((await api("PUT", `/api/companies/${r.body.user.company_id}`, { token: rec, body: { status: "Active" } })).status, 403, "recruiter cannot approve themselves");
    assert.equal((await api("PUT", `/api/companies/${r.body.user.company_id}`, { token: T.officer, body: { status: "Active" } })).body.status, "Active");
    assert.equal(await seen(), 1, "visible after approval");
});

// ================= Authorization =================
test("every protected route requires a token", async () => {
    const routes = [["GET", "/api/students"], ["GET", "/api/companies"], ["GET", "/api/jobs"], ["GET", "/api/applications"], ["GET", "/api/interviewers"],
        ["GET", "/api/rooms"], ["GET", "/api/schedules"], ["POST", "/api/schedules"], ["POST", "/api/schedules/check"], ["GET", "/api/users"],
        ["GET", "/api/dashboard/admin"], ["GET", "/api/reports/placements"], ["GET", "/api/notifications"], ["POST", "/api/applications"],
        ["DELETE", "/api/students/1"], ["PUT", "/api/jobs/1"], ["PATCH", "/api/schedules/1/status"]];
    for (const [m, p] of routes) assert.equal((await api(m, p, { body: m === "GET" ? undefined : {} })).status, 401, `${m} ${p}`);
});

test("role permission matrix", async () => {
    const forbidden = {
        alice: [["GET", "/api/students"], ["GET", "/api/users"], ["GET", "/api/rooms"], ["GET", "/api/interviewers"], ["POST", "/api/schedules"], ["POST", "/api/schedules/check"],
            ["GET", "/api/schedules/form-data"], ["GET", "/api/dashboard/admin"], ["GET", "/api/dashboard/recruiter"], ["GET", "/api/dashboard/interviewer"], ["GET", "/api/reports/placements"],
            ["POST", "/api/jobs"], ["POST", "/api/companies"], ["POST", "/api/students"], ["DELETE", "/api/students/1"], ["PUT", "/api/students/1"]],
        recA: [["GET", "/api/students"], ["GET", "/api/users"], ["GET", "/api/rooms"], ["GET", "/api/interviewers"], ["POST", "/api/schedules"], ["POST", "/api/applications"],
            ["GET", "/api/dashboard/admin"], ["GET", "/api/dashboard/student"], ["GET", "/api/reports/placements"], ["POST", "/api/companies"], ["DELETE", "/api/companies/1"], ["PATCH", "/api/interviewers/me/availability"]],
        iv1: [["GET", "/api/students"], ["GET", "/api/users"], ["GET", "/api/rooms"], ["GET", "/api/interviewers"], ["POST", "/api/schedules"], ["POST", "/api/jobs"], ["POST", "/api/applications"],
            ["GET", "/api/dashboard/admin"], ["GET", "/api/dashboard/recruiter"], ["GET", "/api/reports/placements.csv"], ["POST", "/api/schedules/batch"]],
        officer: [["GET", "/api/users"], ["POST", "/api/users"], ["PATCH", "/api/users/1/status"], ["POST", "/api/applications"], ["GET", "/api/dashboard/student"], ["PATCH", "/api/interviewers/me/availability"]]
    };
    for (const [who, list] of Object.entries(forbidden)) {
        for (const [m, p] of list) {
            const r = await api(m, p, { token: T[who], body: m === "GET" ? undefined : {} });
            assert.equal(r.status, 403, `${who} ${m} ${p} should be forbidden, got ${r.status}`);
        }
    }
    const allowed = { admin: ["/api/users", "/api/students", "/api/rooms", "/api/dashboard/admin", "/api/reports/placements"], officer: ["/api/students", "/api/rooms", "/api/interviewers", "/api/dashboard/admin", "/api/schedules/form-data"] };
    for (const [who, list] of Object.entries(allowed)) for (const p of list) assert.equal((await api("GET", p, { token: T[who] })).status, 200, `${who} ${p}`);
});

test("admin can manage staff accounts but not lock themselves out", async () => {
    const mk = await api("POST", "/api/users", { token: T.admin, body: { username: uniq("newstaff"), email: `${uniq("ns")}@t.edu`, role: "PlacementOfficer", password: PW } });
    assert.equal(mk.status, 201);
    assert.equal((await api("POST", "/api/users", { token: T.admin, body: { username: uniq("bad"), email: `${uniq("b")}@t.edu`, role: "Student", password: PW } })).status, 400, "students need a profile, so not through this endpoint");
    assert.equal((await api("POST", "/api/users", { token: T.admin, body: { username: uniq("bad"), email: `${uniq("b")}@t.edu`, role: "Wizard", password: PW } })).status, 400);
    assert.equal((await api("PATCH", `/api/users/${F.admin.user_id}/status`, { token: T.admin, body: { status: "Inactive" } })).status, 403);
    assert.equal((await api("PATCH", `/api/users/${mk.body.user_id}/status`, { token: T.admin, body: { status: "Bogus" } })).status, 400);
    const list = await api("GET", "/api/users?role=PlacementOfficer", { token: T.admin });
    assert.ok(list.body.data.every((u) => u.role === "PlacementOfficer" && u.password_hash === undefined));
});

// ================= Placement office CRUD =================
test("officer manages students, with a login created and removed together", async () => {
    const email = `${uniq("crud")}@t.edu`;
    const c = await api("POST", "/api/students", { token: T.officer, body: { name: `${TAG} Crud`, email, department: "ME", semester: 3, cgpa: 7.2, password: PW, username: uniq("crud") } });
    assert.equal(c.status, 201);
    assert.equal(c.body.password_hash, undefined);
    const id = c.body.student_id;
    assert.equal((await api("POST", "/api/auth/login", { body: { identifier: email, password: PW } })).status, 200, "the new student can log in");

    assert.equal((await api("PUT", `/api/students/${id}`, { token: T.officer, body: { cgpa: 8.1 } })).body.cgpa, "8.10");
    assert.equal((await api("PUT", `/api/students/${id}`, { token: T.officer, body: { cgpa: 12 } })).status, 400);
    assert.equal((await api("PUT", `/api/students/${id}`, { token: T.officer, body: { email: F.alice.student.email } })).status, 409, "duplicate email");
    assert.equal((await api("PUT", `/api/students/${id}`, { token: T.officer, body: { hacker: 1 } })).status, 400, "no valid fields");

    const l = await api("GET", `/api/students?search=${encodeURIComponent(TAG + " Crud")}`, { token: T.officer });
    assert.equal(l.body.total, 1);
    assert.equal((await api("GET", `/api/students?limit=100000&page=-4`, { token: T.officer })).body.limit, 100, "limit is clamped");
    assert.equal((await api("GET", `/api/students?search=${encodeURIComponent("' OR 1=1 --")}&sortBy=${encodeURIComponent("name; DROP TABLE students")}`, { token: T.officer })).status, 200);

    assert.equal((await api("DELETE", `/api/students/${id}`, { token: T.officer })).status, 200);
    assert.equal((await api("POST", "/api/auth/login", { body: { identifier: email, password: PW } })).status, 401, "login removed with the student");
    assert.equal((await api("GET", `/api/students/${id}`, { token: T.officer })).status, 404);
});

test("officer manages companies, interviewers and rooms; dependent rows block deletion", async () => {
    const co = await api("POST", "/api/companies", { token: T.officer, body: { company_name: `${TAG} Crud Co`, email: `${uniq("cc")}@c.com`, status: "Active" } });
    assert.equal(co.status, 201);
    const job = await api("POST", "/api/jobs", { token: T.officer, body: { company_id: co.body.company_id, job_title: `${TAG} Crud Job` } });
    assert.equal(job.status, 201);
    assert.equal((await api("DELETE", `/api/companies/${co.body.company_id}`, { token: T.officer })).status, 409, "company with jobs");
    assert.equal((await api("DELETE", `/api/jobs/${job.body.job_id}`, { token: T.officer })).status, 200);
    assert.equal((await api("DELETE", `/api/companies/${co.body.company_id}`, { token: T.officer })).status, 200);

    const iv = await api("POST", "/api/interviewers", { token: T.officer, body: { name: `${TAG} NewIv`, email: `${uniq("ni")}@c.com`, password: PW, username: uniq("niv") } });
    assert.equal(iv.status, 201);
    assert.equal((await api("POST", "/api/auth/login", { body: { identifier: iv.body.username, password: PW } })).status, 200);
    assert.equal((await api("DELETE", `/api/interviewers/${iv.body.interviewer_id}`, { token: T.officer })).status, 200);

    const room = await api("POST", "/api/rooms", { token: T.officer, body: { room_name: `${TAG} NewRoom`, capacity: 4 } });
    assert.equal(room.status, 201);
    assert.equal((await api("PUT", `/api/rooms/${room.body.room_id}`, { token: T.officer, body: { status: "Maintenance" } })).body.status, "Maintenance");
    assert.equal((await api("PUT", `/api/rooms/${room.body.room_id}`, { token: T.officer, body: { capacity: 0 } })).status, 400);
    assert.equal((await api("DELETE", `/api/rooms/${room.body.room_id}`, { token: T.officer })).status, 200);
});

// ================= Student =================
test("student: browse, apply, track, withdraw; sees only what they should", async () => {
    const jobs = await api("GET", `/api/jobs?search=${encodeURIComponent(TAG)}`, { token: T.alice });
    const titles = jobs.body.data.map((j) => j.job_title);
    assert.ok(titles.includes(`${TAG} Backend Dev`) && titles.includes(`${TAG} Data Analyst`));
    assert.ok(!titles.includes(`${TAG} Closed Role`), "closed jobs are hidden");
    assert.equal(jobs.body.data[0].applied, false);
    assert.equal((await api("GET", `/api/jobs/${F.jobClosed.job_id}`, { token: T.alice })).status, 404);
    assert.equal((await api("GET", `/api/jobs/${F.jobA.job_id}`, { token: T.alice })).status, 200);

    const ap = await api("POST", "/api/applications", { token: T.alice, body: { job_id: F.jobA.job_id } });
    assert.equal(ap.status, 201);
    assert.equal(ap.body.student_id, F.alice.student.student_id, "student id comes from the login, not the request");
    const dup = await api("POST", "/api/applications", { token: T.alice, body: { job_id: F.jobA.job_id } });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.error.code, "ALREADY_APPLIED");
    assert.equal((await api("POST", "/api/applications", { token: T.bob, body: { job_id: F.jobA.job_id } })).status, 400, "Bob's CGPA 6.0 is below the minimum 7");
    assert.equal((await api("POST", "/api/applications", { token: T.alice, body: { job_id: F.jobClosed.job_id } })).status, 400);
    assert.equal((await api("POST", "/api/applications", { token: T.alice, body: { job_id: 999999999 } })).status, 404);
    // pretending to be another student is ignored
    const spoof = await api("POST", "/api/applications", { token: T.cara, body: { job_id: F.jobB.job_id, student_id: F.alice.student.student_id } });
    assert.equal(spoof.body.student_id, F.cara.student.student_id);

    const mine = await api("GET", "/api/applications", { token: T.alice });
    assert.equal(mine.body.total, 1);
    assert.equal(mine.body.data[0].company_name, `${TAG} CoA`);
    assert.equal((await api("GET", "/api/jobs?search=" + encodeURIComponent(TAG + " Backend"), { token: T.alice })).body.data[0].applied, true);

    // another student's application is off limits
    assert.equal((await api("PATCH", `/api/applications/${ap.body.application_id}/status`, { token: T.cara, body: { status: "Withdrawn" } })).status, 403);
    assert.equal((await api("PATCH", `/api/applications/${ap.body.application_id}/status`, { token: T.alice, body: { status: "Selected" } })).status, 403, "students cannot select themselves");
    assert.equal((await api("PATCH", `/api/applications/${ap.body.application_id}/status`, { token: T.alice, body: { status: "Withdrawn" } })).body.status, "Withdrawn");
    assert.equal((await api("PATCH", `/api/applications/${ap.body.application_id}/status`, { token: T.alice, body: { status: "Withdrawn" } })).status, 403, "already withdrawn");

    // profile: contact details only
    const prof = await api("PUT", "/api/students/me", { token: T.alice, body: { name: `${TAG} Alice R`, phone: "9999999999", cgpa: 10, department: "HACK" } });
    assert.equal(prof.status, 200);
    assert.equal(prof.body.name, `${TAG} Alice R`);
    assert.equal(prof.body.cgpa, "8.50", "CGPA cannot be self-edited");
    assert.equal(prof.body.department, "CSE");
    assert.equal((await api("GET", `/api/students/${F.cara.student.student_id}`, { token: T.alice })).status, 403, "cannot read another student");
    assert.equal((await api("GET", `/api/students/${F.alice.student.student_id}`, { token: T.alice })).status, 200);
});

// ================= Recruiter =================
test("recruiter: scoped to their own company", async () => {
    const mine = await api("POST", "/api/jobs", { token: T.recA, body: { job_title: `${TAG} Rec Job`, company_id: F.coB.company.company_id, description: "x" } });
    assert.equal(mine.status, 201);
    assert.equal(mine.body.company_id, F.coA.company.company_id, "company comes from the login, not the body");

    const list = await api("GET", "/api/jobs", { token: T.recA });
    assert.ok(list.body.data.every((j) => j.company_id === F.coA.company.company_id));
    assert.equal((await api("PUT", `/api/jobs/${F.jobB.job_id}`, { token: T.recA, body: { job_title: "hijack" } })).status, 403);
    assert.equal((await api("DELETE", `/api/jobs/${F.jobB.job_id}`, { token: T.recA })).status, 403);
    assert.equal((await api("GET", `/api/jobs/${F.jobB.job_id}`, { token: T.recA })).status, 403);
    assert.equal((await api("PUT", `/api/jobs/${mine.body.job_id}`, { token: T.recA, body: { minimum_cgpa: 7.5, application_deadline: "2099-12-31" } })).status, 200);
    assert.equal((await api("PUT", `/api/jobs/${mine.body.job_id}`, { token: T.recA, body: { minimum_cgpa: 99 } })).status, 400);
    assert.equal((await api("PUT", `/api/jobs/${mine.body.job_id}`, { token: T.recA, body: { company_id: F.coB.company.company_id } })).status, 400, "cannot move a job to another company");

    // applicants: Cara applied to jobB (company B) earlier
    const ap = await api("POST", "/api/applications", { token: T.alice, body: { job_id: mine.body.job_id } });
    assert.equal(ap.status, 201);
    const apps = await api("GET", "/api/applications", { token: T.recA });
    assert.ok(apps.body.data.every((a) => a.company_id === F.coA.company.company_id));
    assert.equal((await api("GET", `/api/jobs/${mine.body.job_id}/applicants`, { token: T.recA })).body.total, 1);
    assert.equal((await api("GET", `/api/jobs/${F.jobB.job_id}/applicants`, { token: T.recA })).status, 403);
    assert.equal((await api("GET", `/api/jobs/${F.jobB.job_id}/applicants`, { token: T.recB })).status, 200);

    const id = ap.body.application_id;
    assert.equal((await api("PATCH", `/api/applications/${id}/status`, { token: T.recA, body: { status: "Shortlisted" } })).body.status, "Shortlisted");
    assert.equal((await api("PATCH", `/api/applications/${id}/status`, { token: T.recA, body: { status: "Applied" } })).status, 403, "recruiters cannot reset a status");
    assert.equal((await api("PATCH", `/api/applications/${id}/status`, { token: T.recB, body: { status: "Rejected" } })).status, 403, "another company's recruiter");
    assert.equal((await api("PATCH", `/api/applications/${id}/status`, { token: T.recA, body: { status: "Bogus" } })).status, 403);
    const comps = await api("GET", "/api/companies", { token: T.recA });
    assert.equal(comps.body.total, 1);
    assert.equal((await api("PUT", `/api/companies/${F.coA.company.company_id}`, { token: T.recA, body: { phone: "9876543210" } })).status, 200);
    assert.equal((await api("PUT", `/api/companies/${F.coB.company.company_id}`, { token: T.recA, body: { phone: "9876543210" } })).status, 403);
});

// ================= Scheduling =================
test("scheduling: check, book, refuse a double booking with alternatives, log the conflict", { timeout: 60000 }, async () => {
    const [r1, r2] = F.rooms;
    const ap1 = (await api("POST", "/api/applications", { token: T.cara, body: { job_id: F.jobA.job_id } })).body;
    const ap2 = (await api("POST", "/api/applications", { token: T.alice, body: { job_id: F.jobB.job_id } })).body;
    F.ap1 = ap1; F.ap2 = ap2;

    const form = await api("GET", "/api/schedules/form-data", { token: T.officer });
    assert.ok(form.body.applications.some((a) => a.application_id === ap1.application_id));
    assert.ok(form.body.interviewers.some((i) => i.interviewer_id === F.iv1.interviewer.interviewer_id));
    assert.ok(form.body.rooms.some((r) => r.room_id === r1.room_id));

    const req1 = slot(ap1.application_id, F.iv1.interviewer.interviewer_id, r1.room_id, 0, "10:00", "11:00");
    const free = await api("POST", "/api/schedules/check", { token: T.officer, body: req1 });
    assert.equal(free.status, 200);
    assert.equal(free.body.available, true);

    const booked = await api("POST", "/api/schedules", { token: T.officer, body: req1 });
    assert.equal(booked.status, 201);
    assert.equal(booked.body.status, "Scheduled");
    assert.equal(booked.body.created_by, undefined, "detailed shape");
    F.sch1 = booked.body;

    // a different student wants the same interviewer at an overlapping time
    const clash = slot(ap2.application_id, F.iv1.interviewer.interviewer_id, F.rooms[2].room_id, 0, "10:30", "11:30");
    const check = await api("POST", "/api/schedules/check", { token: T.officer, body: clash });
    assert.equal(check.body.available, false);
    assert.deepEqual(check.body.conflicts.map((c) => c.type), ["interviewer"]);
    assert.ok(check.body.alternatives.length > 0);

    const before = Number((await pool.query("SELECT COUNT(*) n FROM conflict_log"))[0][0].n);
    const refused = await api("POST", "/api/schedules", { token: T.officer, body: clash });
    assert.equal(refused.status, 409);
    assert.equal(refused.body.error.code, "BOOKING_CONFLICT");
    assert.deepEqual(refused.body.error.conflicts.map((c) => c.type), ["interviewer"]);
    assert.ok(refused.body.error.alternatives.length > 0);
    assert.ok(refused.body.error.alternatives.every((a) => a.start_time && a.room_name && a.reason));
    const after = Number((await pool.query("SELECT COUNT(*) n FROM conflict_log"))[0][0].n);
    assert.ok(after >= before + 1, "the refused booking was logged");

    // student and room conflicts are reported by type
    const all = await api("POST", "/api/schedules/check", { token: T.officer, body: slot(ap1.application_id, F.iv1.interviewer.interviewer_id, r1.room_id, 0, "10:15", "10:45") });
    assert.deepEqual(all.body.conflicts.map((c) => c.type).sort(), ["interviewer", "room", "student"]);
    // back to back is fine
    assert.equal((await api("POST", "/api/schedules/check", { token: T.officer, body: slot(ap2.application_id, F.iv1.interviewer.interviewer_id, r1.room_id, 0, "11:00", "12:00") })).body.available, true);

    // validation
    assert.equal((await api("POST", "/api/schedules", { token: T.officer, body: { ...req1, start_time: "nope" } })).status, 400);
    assert.equal((await api("POST", "/api/schedules", { token: T.officer, body: { ...req1, end_time: req1.start_time } })).status, 400);
    assert.equal((await api("POST", "/api/schedules", { token: T.officer, body: { ...req1, room_id: 999999999 } })).status, 404);
    assert.equal((await api("POST", "/api/schedules", { token: T.officer, body: { ...req1, start_time: at(0, "07:00"), end_time: at(0, "08:00") } })).status, 400, "outside working hours");
    assert.equal((await api("POST", "/api/schedules", { token: T.officer, body: { ...req1, created_by: 1 } })).status, 409, "extra fields ignored, then the real conflict is reported");
});

test("scheduling: each role sees only its own interviews, and students never see feedback", async () => {
    const s = F.sch1;
    const stuView = await api("GET", "/api/schedules", { token: T.cara });
    assert.equal(stuView.body.total, 1);
    assert.equal((await api("GET", "/api/schedules", { token: T.bob })).body.total, 0, "another student sees nothing");
    assert.equal((await api("GET", `/api/schedules/${s.schedule_id}`, { token: T.bob })).status, 403);
    assert.equal((await api("GET", `/api/schedules/${s.schedule_id}`, { token: T.cara })).status, 200);

    assert.equal((await api("GET", "/api/schedules", { token: T.iv1 })).body.total, 1);
    assert.equal((await api("GET", "/api/schedules", { token: T.iv2 })).body.total, 0);
    assert.equal((await api("GET", `/api/schedules/${s.schedule_id}`, { token: T.iv2 })).status, 403);

    assert.equal((await api("GET", "/api/schedules", { token: T.recA })).body.total, 1, "company A interviews its applicant");
    assert.equal((await api("GET", "/api/schedules", { token: T.recB })).body.total, 0);
    assert.equal((await api("GET", `/api/schedules/${s.schedule_id}`, { token: T.recB })).status, 403);
    assert.ok((await api("GET", "/api/schedules", { token: T.officer })).body.total >= 1);
});

test("scheduling: confirm, reschedule, feedback and permissions", async () => {
    const s = F.sch1;
    // interviewer permissions
    assert.equal((await api("PATCH", `/api/schedules/${s.schedule_id}/status`, { token: T.iv2, body: { status: "Confirmed" } })).status, 403, "not their interview");
    assert.equal((await api("PATCH", `/api/schedules/${s.schedule_id}/status`, { token: T.iv1, body: { status: "Cancelled" } })).status, 403, "interviewers cannot cancel");
    assert.equal((await api("PATCH", `/api/schedules/${s.schedule_id}/status`, { token: T.cara, body: { status: "Confirmed" } })).status, 403);
    assert.equal((await api("PATCH", `/api/schedules/${s.schedule_id}/status`, { token: T.recA, body: { status: "Confirmed" } })).status, 403);

    const conf = await api("PATCH", `/api/schedules/${s.schedule_id}/status`, { token: T.officer, body: { status: "Confirmed" } });
    assert.equal(conf.body.status, "Confirmed");
    assert.equal((await api("PATCH", `/api/schedules/${s.schedule_id}/status`, { token: T.officer, body: { status: "Confirmed" } })).status, 409, "already confirmed");
    assert.equal((await api("PATCH", `/api/schedules/${s.schedule_id}/status`, { token: T.officer, body: { status: "Bogus" } })).status, 400);

    // reschedule
    const moved = await api("PATCH", `/api/schedules/${s.schedule_id}/reschedule`, { token: T.officer, body: { start_time: at(0, "14:00") } });
    assert.equal(moved.status, 200);
    assert.equal(moved.body.start_time, at(0, "14:00"));
    assert.equal(moved.body.end_time, at(0, "15:00"));
    assert.equal(moved.body.status, "Scheduled");
    assert.equal((await api("PATCH", `/api/schedules/${s.schedule_id}/reschedule`, { token: T.cara, body: { start_time: at(0, "15:00") } })).status, 403);
    assert.equal((await api("PATCH", `/api/schedules/${s.schedule_id}/reschedule`, { token: T.officer, body: {} })).status, 400);

    // feedback
    assert.equal((await api("POST", `/api/schedules/${s.schedule_id}/feedback`, { token: T.iv2, body: { result: "Pass" } })).status, 403);
    assert.equal((await api("POST", `/api/schedules/${s.schedule_id}/feedback`, { token: T.cara, body: { result: "Pass" } })).status, 403);
    assert.equal((await api("POST", `/api/schedules/${s.schedule_id}/feedback`, { token: T.iv1, body: { result: "Pass", rating: 9 } })).status, 400);
    const fb = await api("POST", `/api/schedules/${s.schedule_id}/feedback`, { token: T.iv1, body: { result: "Pass", rating: 5, feedback: "Excellent problem solving" } });
    assert.equal(fb.status, 200);
    assert.equal(fb.body.status, "Completed");
    assert.equal(fb.body.rating, 5);

    const student = await api("GET", `/api/schedules/${s.schedule_id}`, { token: T.cara });
    assert.equal(student.body.status, "Completed");
    assert.equal(student.body.feedback, undefined, "student cannot see the evaluation");
    assert.equal(student.body.rating, undefined);
    assert.equal(student.body.result, undefined);
    assert.ok(!student.text.includes("Excellent problem solving"));
    const recruiter = await api("GET", `/api/schedules/${s.schedule_id}`, { token: T.recA });
    assert.equal(recruiter.body.result, "Pass", "recruiter sees the result");
    assert.equal((await api("PATCH", `/api/schedules/${s.schedule_id}/status`, { token: T.officer, body: { status: "Cancelled" } })).status, 409, "completed is final");
});

test("scheduling: alternatives can be generated and accepted; interviewer no-show", async () => {
    const [r1, r2] = F.rooms;
    const ap = (await api("POST", "/api/applications", { token: T.bob, body: { job_id: F.jobB.job_id } })).body;
    const b = await api("POST", "/api/schedules", { token: T.officer, body: slot(ap.application_id, F.iv2.interviewer.interviewer_id, r2.room_id, 1, "10:00", "11:00") });
    assert.equal(b.status, 201);
    const id = b.body.schedule_id;

    assert.equal((await api("GET", `/api/schedules/${id}/alternatives`, { token: T.officer })).body.data.length, 0);
    assert.equal((await api("GET", `/api/schedules/${id}/alternatives`, { token: T.bob })).status, 403);
    const gen = await api("POST", `/api/schedules/${id}/alternatives/generate`, { token: T.officer });
    assert.equal(gen.status, 200);
    assert.ok(gen.body.data.length > 0);
    const stored = await api("GET", `/api/schedules/${id}/alternatives`, { token: T.officer });
    assert.equal(stored.body.data.length, gen.body.data.length);

    const pick = stored.body.data[0];
    const acc = await api("POST", `/api/schedules/${id}/alternatives/${pick.alternative_id}/accept`, { token: T.officer });
    assert.equal(acc.status, 200);
    assert.equal(acc.body.start_time, pick.suggested_start_time);
    assert.equal(acc.body.room_id, pick.suggested_room_id);
    const again = await api("POST", `/api/schedules/${id}/alternatives/${pick.alternative_id}/accept`, { token: T.officer });
    assert.equal(again.status, 400, "a used suggestion cannot be accepted twice");
    assert.equal((await api("POST", `/api/schedules/${id}/alternatives/999999999/accept`, { token: T.officer })).status, 404);

    assert.equal((await api("PATCH", `/api/schedules/${id}/status`, { token: T.iv2, body: { status: "No Show" } })).body.status, "No Show");
});

test("scheduling: batch booking reports each outcome", async () => {
    const [r1, r2, r3] = F.rooms;
    const mkApp = async (label) => {
        const st = await E1.registration.registerStudent({ name: `${TAG} ${label}`, email: `${uniq(label)}@t.edu`, cgpa: 8, username: uniq(label) }, PW);
        const jobs = await E1.jobs.create({ company_id: F.coB.company.company_id, job_title: `${TAG} Batch ${label}` });
        return E1.applications.apply({ student_id: st.student.student_id, job_id: jobs.job_id });
    };
    const [a, b, c] = [await mkApp("B1"), await mkApp("B2"), await mkApp("B3")];
    const iv = F.iv1.interviewer.interviewer_id;
    const out = await api("POST", "/api/schedules/batch", { token: T.officer, body: { mode: "ordered", requests: [
        slot(a.application_id, iv, r1.room_id, 2, "10:00", "11:00"),
        slot(b.application_id, iv, r2.room_id, 2, "10:30", "11:30"),
        slot(c.application_id, iv, r3.room_id, 2, "13:00", "14:00"),
        { application_id: "x" }
    ] } });
    assert.equal(out.status, 200);
    assert.deepEqual(out.body.results.map((r) => r.status), ["booked", "conflict", "booked", "invalid"]);
    assert.deepEqual(out.body.summary, { total: 4, booked: 2, conflicts: 1, invalid: 1, errors: 0 });
    assert.equal((await api("POST", "/api/schedules/batch", { token: T.officer, body: { requests: "nope" } })).status, 400);
    assert.equal((await api("POST", "/api/schedules/batch", { token: T.alice, body: { requests: [] } })).status, 403);
});

test("10 simultaneous booking requests over HTTP: exactly one succeeds", { timeout: 60000 }, async () => {
    const mkApp = async (label) => {
        const st = await E1.registration.registerStudent({ name: `${TAG} ${label}`, email: `${uniq(label)}@t.edu`, cgpa: 8, username: uniq(label) }, PW);
        const job = await E1.jobs.create({ company_id: F.coB.company.company_id, job_title: `${TAG} Race ${label}` });
        return E1.applications.apply({ student_id: st.student.student_id, job_id: job.job_id });
    };
    const apps = [];
    for (let i = 0; i < 10; i++) apps.push(await mkApp(`Race${i}`));
    const iv = F.iv2.interviewer.interviewer_id;
    const results = await Promise.all(apps.map((a, i) =>
        api("POST", "/api/schedules", { token: i % 2 ? T.admin : T.officer, body: slot(a.application_id, iv, F.rooms[i % 3].room_id, 3, "10:00", "11:00") })));
    assert.equal(results.filter((r) => r.status === 201).length, 1);
    assert.equal(results.filter((r) => r.status === 409).length, 9);
    assert.ok(results.filter((r) => r.status === 409).every((r) => r.body.error.code === "BOOKING_CONFLICT" && r.body.error.alternatives.length > 0));
    const [[{ n }]] = await pool.query("SELECT COUNT(*) n FROM schedules WHERE interviewer_id = ? AND DATE(start_time) = ?", [iv, WD[3]]);
    assert.equal(Number(n), 1);
});

// ================= Dashboards, notifications, reports =================
test("admin dashboard numbers come from the database", async () => {
    const d = await api("GET", "/api/dashboard/admin", { token: T.officer });
    assert.equal(d.status, 200);
    const direct = async (sql) => Number((await pool.query(sql))[0][0].n);
    assert.equal(d.body.counts.students, await direct("SELECT COUNT(*) n FROM students"));
    assert.equal(d.body.counts.companies, await direct("SELECT COUNT(*) n FROM companies"));
    assert.equal(d.body.counts.jobs, await direct("SELECT COUNT(*) n FROM jobs"));
    assert.equal(d.body.counts.applications, await direct("SELECT COUNT(*) n FROM applications"));
    assert.equal(d.body.counts.interviewers, await direct("SELECT COUNT(*) n FROM interviewers"));
    assert.equal(d.body.counts.rooms, await direct("SELECT COUNT(*) n FROM rooms"));
    assert.equal(d.body.counts.completed_interviews, await direct("SELECT COUNT(*) n FROM schedules WHERE status = 'Completed'"));
    assert.ok(d.body.counts.detected_conflicts >= 1);
    for (const k of ["applications_by_status", "schedules_by_status", "interviews_per_day", "placements_by_company"]) assert.ok(Array.isArray(d.body.charts[k]), k);
    assert.ok(Array.isArray(d.body.upcoming_interviews) && Array.isArray(d.body.recent_activity) && Array.isArray(d.body.conflict_alerts));
    assert.ok(d.body.conflict_alerts.length >= 1);
    assert.ok(d.body.recent_activity.length >= 1);
});

test("role dashboards", async () => {
    const s = await api("GET", "/api/dashboard/student", { token: T.cara });
    assert.equal(s.status, 200);
    assert.ok(s.body.applications >= 1 && typeof s.body.open_jobs === "number");
    const r = await api("GET", "/api/dashboard/recruiter", { token: T.recA });
    assert.ok(r.body.jobs >= 2 && r.body.applicants >= 1);
    const i = await api("GET", "/api/dashboard/interviewer", { token: T.iv1 });
    assert.ok(i.body.completed >= 1);
    assert.equal(i.body.availability, "Active");
});

test("interviewer availability: an inactive interviewer cannot be booked", async () => {
    const ap = (await api("POST", "/api/applications", { token: T.alice, body: { job_id: F.jobClosed.job_id } }));
    assert.equal(ap.status, 400);
    const off = await api("PATCH", "/api/interviewers/me/availability", { token: T.iv2, body: { status: "Inactive" } });
    assert.equal(off.body.status, "Inactive");
    assert.equal((await api("GET", "/api/schedules/form-data", { token: T.officer })).body.interviewers.some((x) => x.interviewer_id === F.iv2.interviewer.interviewer_id), false);
    const check = await api("POST", "/api/schedules/check", { token: T.officer, body: slot(F.ap2.application_id, F.iv2.interviewer.interviewer_id, F.rooms[0].room_id, 4, "10:00", "11:00") });
    assert.equal(check.body.available, false);
    assert.equal(check.body.problems[0].type, "interviewer_inactive");
    assert.equal((await api("PATCH", "/api/interviewers/me/availability", { token: T.iv2, body: { status: "Retired" } })).status, 400);
    await api("PATCH", "/api/interviewers/me/availability", { token: T.iv2, body: { status: "Active" } });
});

test("notifications: booking notifies the student, each user sees only their own", async () => {
    const n = await api("GET", "/api/notifications", { token: T.cara });
    assert.ok(n.body.unread >= 1);
    assert.ok(n.body.data.some((x) => /^Interview scheduled/.test(x.message)));
    const first = n.body.data[0];
    assert.equal((await api("POST", `/api/notifications/${first.notification_id}/read`, { token: T.bob })).status, 404, "cannot mark someone else's");
    assert.equal((await api("POST", `/api/notifications/${first.notification_id}/read`, { token: T.cara })).status, 200);
    const all = await api("POST", "/api/notifications/read-all", { token: T.cara });
    assert.equal(all.status, 200);
    assert.equal((await api("GET", "/api/notifications", { token: T.cara })).body.unread, 0);
    assert.ok(!JSON.stringify((await api("GET", "/api/notifications", { token: T.bob })).body).includes(first.message), "Bob does not see Cara's messages");
});

test("reports: JSON and CSV, with spreadsheet formula injection neutralised", async () => {
    // a student whose name is a spreadsheet formula, selected for a job
    const evil = await E1.registration.registerStudent({ name: `=HYPERLINK("http://evil","${TAG}")`, email: `${uniq("evil")}@t.edu`, department: "CSE", cgpa: 8, username: uniq("evil") }, PW);
    const job = await E1.jobs.create({ company_id: F.coB.company.company_id, job_title: `${TAG} CSV Role` });
    const app = await E1.applications.apply({ student_id: evil.student.student_id, job_id: job.job_id });
    await E1.applications.setStatus(app.application_id, "Selected");

    const j = await api("GET", "/api/reports/placements", { token: T.officer });
    assert.equal(j.status, 200);
    assert.ok(j.body.totals.placed >= 1);
    assert.ok(j.body.totals.placement_rate > 0);
    assert.ok(j.body.by_company.some((c) => c.company_name === `${TAG} CoB` && c.selected >= 1));
    assert.ok(j.body.by_department.some((d) => d.department === "CSE"));

    const csv = await api("GET", "/api/reports/placements.csv", { token: T.officer });
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get("content-type"), /text\/csv/);
    assert.match(csv.headers.get("content-disposition"), /attachment/);
    assert.ok(csv.text.includes("Selected students"));
    assert.ok(!/(^|,)=HYPERLINK/m.test(csv.text), "no cell may start with =");
    assert.ok(csv.text.includes(`'=HYPERLINK`), "the formula is prefixed with a quote");
});

test("interviewer dashboard: awaiting_confirmation excludes past Scheduled and Confirmed interviews", async () => {
    const before = (await api("GET", "/api/dashboard/interviewer", { token: T.iv2 })).body;
    const past = await E1.schedules.create({
        application_id: F.ap2.application_id,
        interviewer_id: F.iv2.interviewer.interviewer_id,
        room_id: F.rooms[1].room_id,
        start_time: "2020-01-10 09:00:00",
        end_time: "2020-01-10 10:00:00",
        status: "Scheduled"
    });
    const futSched = await E1.schedules.create({
        application_id: F.ap2.application_id,
        interviewer_id: F.iv2.interviewer.interviewer_id,
        room_id: F.rooms[1].room_id,
        start_time: at(10, "10:00"),
        end_time: at(10, "11:00"),
        status: "Scheduled"
    });
    const futConf = await E1.schedules.create({
        application_id: F.ap2.application_id,
        interviewer_id: F.iv2.interviewer.interviewer_id,
        room_id: F.rooms[2].room_id,
        start_time: at(11, "10:00"),
        end_time: at(11, "11:00"),
        status: "Confirmed"
    });
    const d = await api("GET", "/api/dashboard/interviewer", { token: T.iv2 });
    assert.equal(d.status, 200);
    assert.equal(d.body.awaiting_confirmation, before.awaiting_confirmation + 1, "only future Scheduled counted");
    assert.equal(d.body.upcoming, before.upcoming + 2, "future Scheduled + Confirmed counted in upcoming");
    await pool.execute("DELETE FROM schedules WHERE schedule_id IN (?, ?, ?)", [past.schedule_id, futSched.schedule_id, futConf.schedule_id]);
});

// ================= Final safety net =================
test("no response ever contained a password hash", () => {
    assert.deepEqual(leaks, []);
});
