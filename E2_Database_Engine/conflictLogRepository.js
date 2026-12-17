const pool = require("./pool");

// History of scheduling conflicts that were detected (needs the Step D migration).
// Logging must never break the request that triggered it, so record() swallows its own errors.
async function record({ source, userId = null, request, conflictTypes }, conn = pool) {
    try {
        await conn.execute(
            `INSERT INTO conflict_log (source, user_id, application_id, interviewer_id, room_id, start_time, end_time, conflict_types)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [source, userId, request.application_id, request.interviewer_id, request.room_id,
                request.start_time, request.end_time, conflictTypes.join(",").slice(0, 100)]
        );
    } catch (err) {
        console.error("conflict_log insert failed:", err.message);
    }
}

async function countSince(days = 30, conn = pool) {
    const d = Math.min(3650, Math.max(1, parseInt(days, 10) || 30));
    const [[row]] = await conn.execute("SELECT COUNT(*) AS n FROM conflict_log WHERE created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)", [d]);
    return Number(row.n);
}

// Latest conflicts with readable names, for the dashboard's alert panel.
async function recent(limit = 8, conn = pool) {
    const n = Math.min(50, Math.max(1, parseInt(limit, 10) || 8));
    const [rows] = await conn.query(
        `SELECT cl.conflict_id, cl.created_at, cl.source, cl.conflict_types, cl.start_time, cl.end_time,
                st.name AS student_name, iv.name AS interviewer_name, r.room_name
           FROM conflict_log cl
           LEFT JOIN applications a ON a.application_id = cl.application_id
           LEFT JOIN students st ON st.student_id = a.student_id
           LEFT JOIN interviewers iv ON iv.interviewer_id = cl.interviewer_id
           LEFT JOIN rooms r ON r.room_id = cl.room_id
          ORDER BY cl.conflict_id DESC LIMIT ${n}`
    );
    return rows;
}

module.exports = { record, countSince, recent };
