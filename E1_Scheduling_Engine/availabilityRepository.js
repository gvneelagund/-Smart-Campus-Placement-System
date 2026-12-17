// Read-only database access for E1 (DSA): "which time ranges are already taken?".
// Only schedules whose status blocks the slot count (Scheduled, Confirmed, Completed);
// Cancelled, Rejected and No Show free it. All values are bound parameters.
//
// Every function takes `conn` (default: the E2 pool). E3 passes its transaction connection and
// lockRows:true, which appends FOR UPDATE so the rows it reads stay locked until COMMIT/ROLLBACK.
const E2 = require("../E2_Database_Engine");
const { formatDateTime, parseDateTime } = require("./intervals");

const STATUSES = E2.constants.BLOCKING_SCHEDULE_STATUS;
const statusPlaceholders = STATUSES.map(() => "?").join(", ");

const toInterval = (r) => ({
    start: parseDateTime(r.start_time),
    end: parseDateTime(r.end_time),
    scheduleId: r.schedule_id
});

async function fetchBusy(whereSql, whereParams, fromMs, toMs, { excludeScheduleId, lockRows } = {}, conn = E2.pool) {
    const params = [...STATUSES, ...whereParams, formatDateTime(toMs), formatDateTime(fromMs)];
    let sql = `SELECT sc.schedule_id, sc.room_id, sc.start_time, sc.end_time
                 FROM schedules sc JOIN applications a ON a.application_id = sc.application_id
                WHERE sc.status IN (${statusPlaceholders}) AND ${whereSql}
                  AND sc.start_time < ? AND sc.end_time > ?`;
    if (excludeScheduleId) { sql += " AND sc.schedule_id <> ?"; params.push(excludeScheduleId); }
    sql += " ORDER BY sc.start_time" + (lockRows ? " FOR UPDATE" : "");
    const [rows] = await conn.execute(sql, params);
    return rows;
}

async function busyForStudent(studentId, fromMs, toMs, opts, conn) {
    return (await fetchBusy("a.student_id = ?", [studentId], fromMs, toMs, opts, conn)).map(toInterval);
}

async function busyForInterviewer(interviewerId, fromMs, toMs, opts, conn) {
    return (await fetchBusy("sc.interviewer_id = ?", [interviewerId], fromMs, toMs, opts, conn)).map(toInterval);
}

// Returns Map(roomId -> intervals) for every id asked for (empty list when the room is free).
async function busyForRooms(roomIds, fromMs, toMs, opts, conn) {
    const map = new Map(roomIds.map((id) => [id, []]));
    if (roomIds.length === 0) return map;
    const ph = roomIds.map(() => "?").join(", ");
    const rows = await fetchBusy(`sc.room_id IN (${ph})`, roomIds, fromMs, toMs, opts, conn);
    for (const r of rows) map.get(r.room_id).push(toInterval(r));
    return map;
}

module.exports = { busyForStudent, busyForInterviewer, busyForRooms };
