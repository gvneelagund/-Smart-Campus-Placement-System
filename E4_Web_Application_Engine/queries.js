// Read-only queries shaped for the screens (joined names, counts, scoped lists).
// All values are bound parameters; LIMIT/OFFSET are integers produced by clampPage().
const E2 = require("../E2_Database_Engine");
const E1 = require("../E1_Scheduling_Engine");
const pool = E2.pool;
const { validateId } = E2.validators;

const likeOf = (s) => `%${String(s).trim().replace(/[\\%_]/g, "\\$&")}%`;

function clampPage(opts = {}) {
    const page = Math.max(1, parseInt(opts.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(opts.limit, 10) || 20));
    return { page, limit, offset: (page - 1) * limit };
}

// ---------- Jobs ----------
const JOB_SELECT = `
    SELECT j.job_id, j.company_id, c.company_name, j.job_title, j.description, j.eligibility_criteria,
           j.minimum_cgpa, j.application_deadline, j.status,
           (SELECT COUNT(*) FROM applications a WHERE a.job_id = j.job_id) AS applicant_count`;

async function listJobs({ companyId, status, search, openOnly, studentId, ...paging } = {}) {
    const { page, limit, offset } = clampPage(paging);
    const where = [];
    const params = [];
    if (companyId) { where.push("j.company_id = ?"); params.push(validateId(companyId, "company_id")); }
    if (status) { where.push("j.status = ?"); params.push(String(status)); }
    if (openOnly) where.push("j.status = 'Open' AND c.status = 'Active' AND (j.application_deadline IS NULL OR j.application_deadline >= CURDATE())");
    if (search) { where.push("(j.job_title LIKE ? OR c.company_name LIKE ?)"); params.push(likeOf(search), likeOf(search)); }
    const w = where.length ? `WHERE ${where.join(" AND ")}` : "";

    const appliedSql = studentId ? ", EXISTS(SELECT 1 FROM applications x WHERE x.job_id = j.job_id AND x.student_id = ?) AS applied" : "";
    const selectParams = studentId ? [validateId(studentId, "student_id")] : [];
    const [rows] = await pool.execute(
        `${JOB_SELECT}${appliedSql} FROM jobs j JOIN companies c ON c.company_id = j.company_id ${w}
          ORDER BY j.job_id DESC LIMIT ${limit} OFFSET ${offset}`, [...selectParams, ...params]);
    const [[{ total }]] = await pool.execute(`SELECT COUNT(*) AS total FROM jobs j JOIN companies c ON c.company_id = j.company_id ${w}`, params);
    return { data: rows.map((r) => ({ ...r, applied: r.applied === undefined ? undefined : Number(r.applied) === 1 })), page, limit, total: Number(total) };
}

// One job with company name and counts. Students also get `applied`.
async function getJob(jobId, studentId) {
    const id = validateId(jobId, "job_id");
    const appliedSql = studentId ? ", EXISTS(SELECT 1 FROM applications x WHERE x.job_id = j.job_id AND x.student_id = ?) AS applied" : "";
    const [rows] = await pool.execute(
        `${JOB_SELECT}, c.status AS company_status${appliedSql}
           FROM jobs j JOIN companies c ON c.company_id = j.company_id WHERE j.job_id = ?`,
        [...(studentId ? [validateId(studentId, "student_id")] : []), id]);
    if (!rows.length) return null;
    const r = rows[0];
    return { ...r, applied: r.applied === undefined ? undefined : Number(r.applied) === 1 };
}

async function jobCompanyId(jobId) {
    const [rows] = await pool.execute("SELECT company_id FROM jobs WHERE job_id = ?", [validateId(jobId, "job_id")]);
    return rows.length ? rows[0].company_id : null;
}

// ---------- Applications ----------
async function listApplications({ studentId, companyId, jobId, status, search, ...paging } = {}) {
    const { page, limit, offset } = clampPage(paging);
    const where = [];
    const params = [];
    if (studentId) { where.push("a.student_id = ?"); params.push(validateId(studentId, "student_id")); }
    if (companyId) { where.push("j.company_id = ?"); params.push(validateId(companyId, "company_id")); }
    if (jobId) { where.push("a.job_id = ?"); params.push(validateId(jobId, "job_id")); }
    if (status) { where.push("a.status = ?"); params.push(String(status)); }
    if (search) { where.push("(s.name LIKE ? OR j.job_title LIKE ? OR c.company_name LIKE ?)"); params.push(likeOf(search), likeOf(search), likeOf(search)); }
    const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const from = `FROM applications a JOIN students s ON s.student_id = a.student_id
                  JOIN jobs j ON j.job_id = a.job_id JOIN companies c ON c.company_id = j.company_id ${w}`;
    const [rows] = await pool.execute(
        `SELECT a.application_id, a.application_date, a.status, a.resume_path,
                s.student_id, s.name AS student_name, s.email AS student_email, s.department, s.semester, s.cgpa,
                j.job_id, j.job_title, c.company_id, c.company_name
           ${from} ORDER BY a.application_id DESC LIMIT ${limit} OFFSET ${offset}`, params);
    const [[{ total }]] = await pool.execute(`SELECT COUNT(*) AS total ${from}`, params);
    return { data: rows, page, limit, total: Number(total) };
}

// Who owns an application: used to decide whether a student or recruiter may touch it.
async function applicationOwner(applicationId) {
    const [rows] = await pool.execute(
        `SELECT a.application_id, a.student_id, a.status, a.job_id, j.company_id
           FROM applications a JOIN jobs j ON j.job_id = a.job_id WHERE a.application_id = ?`,
        [validateId(applicationId, "application_id")]);
    return rows[0] || null;
}

// ---------- Scheduling form ----------
async function schedulingFormData() {
    const [applications] = await pool.query(
        `SELECT a.application_id, a.status, s.name AS student_name, s.department, j.job_title, c.company_name
           FROM applications a JOIN students s ON s.student_id = a.student_id
           JOIN jobs j ON j.job_id = a.job_id JOIN companies c ON c.company_id = j.company_id
          WHERE a.status IN ('Applied', 'Shortlisted', 'Interview Scheduled')
          ORDER BY (a.status = 'Shortlisted') DESC, a.application_id DESC LIMIT 500`);
    const interviewers = await E2.interviewers.listActive();
    const rooms = await E2.rooms.listAvailable();
    return { applications, interviewers, rooms, interview_types: E2.constants.INTERVIEW_TYPES };
}

// ---------- Dashboards ----------
async function recentActivity(limit = 8) {
    const n = Math.min(30, Math.max(1, parseInt(limit, 10) || 8));
    const [rows] = await pool.query(
        `(SELECT 'application' AS kind, a.application_id AS ref,
                 CONCAT(s.name, ' applied for ', j.job_title, ' at ', c.company_name) AS text,
                 CAST(a.application_date AS DATETIME) AS at
            FROM applications a JOIN students s ON s.student_id = a.student_id
            JOIN jobs j ON j.job_id = a.job_id JOIN companies c ON c.company_id = j.company_id
           ORDER BY a.application_id DESC LIMIT ${n})
         UNION ALL
         (SELECT 'interview', sc.schedule_id,
                 CONCAT('Interview booked: ', s.name, ' with ', iv.name, ' (', sc.status, ')'),
                 sc.created_at
            FROM schedules sc JOIN applications a ON a.application_id = sc.application_id
            JOIN students s ON s.student_id = a.student_id JOIN interviewers iv ON iv.interviewer_id = sc.interviewer_id
           ORDER BY sc.schedule_id DESC LIMIT ${n})
         ORDER BY at DESC LIMIT ${n}`);
    return rows;
}

const countRows = (rows, key = "status") => rows.map((r) => ({ [key]: r[key], count: Number(r.n) }));

async function studentDashboard(studentId) {
    const sid = validateId(studentId, "student_id");
    const [byStatus] = await pool.execute("SELECT status, COUNT(*) AS n FROM applications WHERE student_id = ? GROUP BY status", [sid]);
    const [[up]] = await pool.execute(
        `SELECT COUNT(*) AS n FROM schedules sc JOIN applications a ON a.application_id = sc.application_id
          WHERE a.student_id = ? AND sc.start_time >= NOW() AND sc.status IN ('Scheduled', 'Confirmed')`, [sid]);
    const [[open]] = await pool.query(
        `SELECT COUNT(*) AS n FROM jobs j JOIN companies c ON c.company_id = j.company_id
          WHERE j.status = 'Open' AND c.status = 'Active' AND (j.application_deadline IS NULL OR j.application_deadline >= CURDATE())`);
    const applications = byStatus.reduce((t, r) => t + Number(r.n), 0);
    return { applications, upcoming_interviews: Number(up.n), open_jobs: Number(open.n), by_status: countRows(byStatus) };
}

async function recruiterDashboard(companyId) {
    const cid = validateId(companyId, "company_id");
    const [[jobs]] = await pool.execute("SELECT COUNT(*) AS total, COALESCE(SUM(status = 'Open'), 0) AS open FROM jobs WHERE company_id = ?", [cid]);
    const [byStatus] = await pool.execute(
        "SELECT a.status, COUNT(*) AS n FROM applications a JOIN jobs j ON j.job_id = a.job_id WHERE j.company_id = ? GROUP BY a.status", [cid]);
    const [[up]] = await pool.execute(
        `SELECT COUNT(*) AS n FROM schedules sc JOIN applications a ON a.application_id = sc.application_id JOIN jobs j ON j.job_id = a.job_id
          WHERE j.company_id = ? AND sc.start_time >= NOW() AND sc.status IN ('Scheduled', 'Confirmed')`, [cid]);
    const [[res]] = await pool.execute(
        `SELECT COUNT(*) AS n FROM schedules sc JOIN applications a ON a.application_id = sc.application_id JOIN jobs j ON j.job_id = a.job_id
          WHERE j.company_id = ? AND sc.status = 'Completed'`, [cid]);
    return {
        jobs: Number(jobs.total), open_jobs: Number(jobs.open),
        applicants: byStatus.reduce((t, r) => t + Number(r.n), 0), upcoming_interviews: Number(up.n), completed_interviews: Number(res.n),
        by_status: countRows(byStatus)
    };
}

async function interviewerDashboard(interviewerId) {
    const iid = validateId(interviewerId, "interviewer_id");
    const [[row]] = await pool.execute(
        `SELECT COALESCE(SUM(start_time >= NOW() AND status IN ('Scheduled', 'Confirmed')), 0) AS upcoming,
                COALESCE(SUM(DATE(start_time) = CURDATE() AND status IN ('Scheduled', 'Confirmed')), 0) AS today,
                COALESCE(SUM(status = 'Completed'), 0) AS completed,
                COALESCE(SUM(start_time >= NOW() AND status = 'Scheduled'), 0) AS awaiting_confirmation
           FROM schedules WHERE interviewer_id = ?`, [iid]);
    return { upcoming: Number(row.upcoming), today: Number(row.today), completed: Number(row.completed), awaiting_confirmation: Number(row.awaiting_confirmation) };
}

// ---------- Reports ----------
async function placementReport() {
    const [[totals]] = await pool.query(
        `SELECT (SELECT COUNT(*) FROM students) AS students,
                (SELECT COUNT(DISTINCT student_id) FROM applications WHERE status = 'Selected') AS placed,
                (SELECT COUNT(*) FROM applications) AS applications,
                (SELECT COUNT(*) FROM schedules WHERE status = 'Completed') AS interviews_completed`);
    const [byCompany] = await pool.query(
        `SELECT c.company_name, COUNT(DISTINCT j.job_id) AS jobs, COUNT(a.application_id) AS applications,
                COALESCE(SUM(a.status = 'Shortlisted'), 0) AS shortlisted, COALESCE(SUM(a.status = 'Selected'), 0) AS selected
           FROM companies c LEFT JOIN jobs j ON j.company_id = c.company_id LEFT JOIN applications a ON a.job_id = j.job_id
          GROUP BY c.company_id, c.company_name ORDER BY selected DESC, applications DESC`);
    const [byDepartment] = await pool.query(
        `SELECT COALESCE(s.department, 'Unassigned') AS department, COUNT(*) AS students,
                COUNT(DISTINCT CASE WHEN a.status = 'Selected' THEN s.student_id END) AS placed
           FROM students s LEFT JOIN applications a ON a.student_id = s.student_id
          GROUP BY COALESCE(s.department, 'Unassigned') ORDER BY students DESC`);
    const [selections] = await pool.query(
        `SELECT s.name AS student_name, s.email, s.department, s.cgpa, c.company_name, j.job_title
           FROM applications a JOIN students s ON s.student_id = a.student_id
           JOIN jobs j ON j.job_id = a.job_id JOIN companies c ON c.company_id = j.company_id
          WHERE a.status = 'Selected' ORDER BY c.company_name, s.name`);
    const [activeScheds] = await pool.query(
        "SELECT start_time, end_time FROM schedules WHERE status IN ('Scheduled', 'Confirmed', 'Completed')"
    );
    const peakConcurrent = E1.intervals.sweepLinePeakConcurrency(
        activeScheds.map((s) => ({
            start: E1.intervals.parseDateTime(String(s.start_time)),
            end: E1.intervals.parseDateTime(String(s.end_time))
        }))
    );
    const n = (v) => Number(v);
    const students = n(totals.students), placed = n(totals.placed);
    return {
        totals: { students, placed, placement_rate: students ? Math.round((placed / students) * 1000) / 10 : 0, applications: n(totals.applications), interviews_completed: n(totals.interviews_completed), peak_concurrent_interviews: peakConcurrent },
        by_company: byCompany.map((r) => ({ ...r, jobs: n(r.jobs), applications: n(r.applications), shortlisted: n(r.shortlisted), selected: n(r.selected) })),
        by_department: byDepartment.map((r) => ({ ...r, students: n(r.students), placed: n(r.placed), rate: n(r.students) ? Math.round((n(r.placed) / n(r.students)) * 1000) / 10 : 0 })),
        selections
    };
}

module.exports = {
    clampPage, listJobs, getJob, jobCompanyId, listApplications, applicationOwner, schedulingFormData,
    recentActivity, studentDashboard, recruiterDashboard, interviewerDashboard, placementReport
};
