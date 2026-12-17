
const pool = require("./pool");
const { ValidationError } = require("./errors");


// Validate dashboard query limits.
function validateLimit(value, name, defaultValue, maxValue) {
    const n = Number(value);

    if (!Number.isInteger(n) || n < 1 || n > maxValue) {
        throw new ValidationError(
            `${name} must be between 1 and ${maxValue}`
        );
    }

    return n;
}


// Dashboard summary counts.
async function dashboardCounts(conn = pool) {
    const [[row]] = await conn.query(`
        SELECT
            (SELECT COUNT(*) FROM students) AS students,
            (SELECT COUNT(*) FROM companies) AS companies,
            (SELECT COUNT(*) FROM jobs) AS jobs,
            (SELECT COUNT(*) FROM applications) AS applications,
            (SELECT COUNT(*) FROM interviewers) AS interviewers,
            (SELECT COUNT(*) FROM rooms) AS rooms,

            (SELECT COUNT(*)
             FROM applications
             WHERE status = 'Applied') AS pending_applications,

            (SELECT COUNT(*)
             FROM schedules
             WHERE status IN ('Scheduled', 'Confirmed'))
                AS scheduled_interviews,

            (SELECT COUNT(*)
             FROM schedules
             WHERE status = 'Completed')
                AS completed_interviews,

            (SELECT COUNT(*)
             FROM applications
             WHERE status = 'Selected')
                AS placed_students
    `);

    const output = {};

    for (const [key, value] of Object.entries(row)) {
        output[key] = Number(value);
    }

    return output;
}


// Application counts grouped by status.
async function applicationsByStatus(conn = pool) {
    const [rows] = await conn.query(`
        SELECT
            status,
            COUNT(*) AS total
        FROM applications
        GROUP BY status
        ORDER BY total DESC
    `);

    return rows.map((row) => ({
        status: row.status,
        count: Number(row.total)
    }));
}


// Interview counts grouped by status.
async function schedulesByStatus(conn = pool) {
    const [rows] = await conn.query(`
        SELECT
            status,
            COUNT(*) AS total
        FROM schedules
        GROUP BY status
        ORDER BY total DESC
    `);

    return rows.map((row) => ({
        status: row.status,
        count: Number(row.total)
    }));
}


// Interviews per day for the next requested number of days.
async function interviewsPerDay(days = 14, conn = pool) {
    const d = validateLimit(days, "days", 14, 90);

    const [rows] = await conn.execute(
        `
        SELECT
            DATE(start_time) AS day,
            COUNT(*) AS total
        FROM schedules
        WHERE start_time >= CURDATE()
          AND start_time < DATE_ADD(CURDATE(), INTERVAL ? DAY)
          AND status IN ('Scheduled', 'Confirmed', 'Completed')
        GROUP BY DATE(start_time)
        ORDER BY day
        `,
        [d]
    );

    return rows.map((row) => ({
        day: String(row.day).slice(0, 10),
        count: Number(row.total)
    }));
}


// Applications and selected candidates grouped by company.
async function placementsByCompany(conn = pool) {
    const [rows] = await conn.query(`
        SELECT
            c.company_name,
            COUNT(a.application_id) AS applications,
            COALESCE(
                SUM(a.status = 'Selected'),
                0
            ) AS selected
        FROM companies c
        LEFT JOIN jobs j
            ON j.company_id = c.company_id
        LEFT JOIN applications a
            ON a.job_id = j.job_id
        GROUP BY c.company_id, c.company_name
        ORDER BY
            selected DESC,
            applications DESC
        LIMIT 10
    `);

    return rows.map((row) => ({
        company: row.company_name,
        applications: Number(row.applications),
        selected: Number(row.selected)
    }));
}


// Upcoming interviews, earliest first.
async function upcomingInterviews(limit = 10, conn = pool) {
    const n = validateLimit(limit, "limit", 10, 50);

    const [rows] = await conn.execute(
        `
        SELECT
            sc.schedule_id,
            sc.start_time,
            sc.end_time,
            sc.status,
            st.name AS student_name,
            iv.name AS interviewer_name,
            r.room_name,
            c.company_name
        FROM schedules sc
        INNER JOIN applications a
            ON a.application_id = sc.application_id
        INNER JOIN students st
            ON st.student_id = a.student_id
        INNER JOIN jobs j
            ON j.job_id = a.job_id
        INNER JOIN companies c
            ON c.company_id = j.company_id
        INNER JOIN interviewers iv
            ON iv.interviewer_id = sc.interviewer_id
        INNER JOIN rooms r
            ON r.room_id = sc.room_id
        WHERE sc.start_time >= NOW()
          AND sc.status IN ('Scheduled', 'Confirmed')
        ORDER BY sc.start_time ASC
        LIMIT ?
        `,
        [n]
    );

    return rows;
}


module.exports = {
    dashboardCounts,
    applicationsByStatus,
    schedulesByStatus,
    interviewsPerDay,
    placementsByCompany,
    upcomingInterviews
};
