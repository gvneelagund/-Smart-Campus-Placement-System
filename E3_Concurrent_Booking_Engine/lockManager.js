// Row locks that serialize competing bookings.
//
// Why this works: every booking, reschedule and cancellation takes an exclusive lock on the
// student, interviewer and room rows it involves BEFORE it checks availability. Two requests
// that share any one of those resources therefore run one after the other, and the second one
// re-checks availability after the first has committed, so it sees the first one's booking.
// Requests that share nothing do not block each other.
//
// Deadlock avoidance: locks are always taken in the same global order
//     schedule row -> student -> interviewer -> room
// A cycle of waiting transactions needs two of them to lock the same pair in opposite orders,
// which this order makes impossible. (E2.withTransaction still retries a deadlock victim as a
// safety net.)
//
// All functions must be given the transaction's connection `conn`, never the pool. Taking a
// second connection from the pool while holding locks can starve the pool and hang.
const E2 = require("../E2_Database_Engine");
const { NotFoundError } = E2.errors;

// table and pk are constants chosen below, never user input.
async function lockRow(conn, table, pk, id, label) {
    const [rows] = await conn.execute(`SELECT \`${pk}\` FROM \`${table}\` WHERE \`${pk}\` = ? FOR UPDATE`, [id]);
    if (rows.length === 0) throw new NotFoundError(`${label} ${id} not found`);
}

async function studentIdOfApplication(conn, applicationId) {
    const [rows] = await conn.execute("SELECT student_id FROM applications WHERE application_id = ?", [applicationId]);
    if (rows.length === 0) throw new NotFoundError(`Application ${applicationId} not found`);
    return rows[0].student_id; // immutable, so a plain read is safe
}

// Locks the existing schedule row and returns it (fresh, post-lock data).
async function lockSchedule(conn, scheduleId) {
    const [rows] = await conn.execute("SELECT * FROM schedules WHERE schedule_id = ? FOR UPDATE", [scheduleId]);
    if (rows.length === 0) throw new NotFoundError(`Schedule ${scheduleId} not found`);
    return rows[0];
}

// Locks student, interviewer and room, in that order. Returns the student id.
async function lockForBooking(conn, { applicationId, interviewerId, roomId }) {
    const studentId = await studentIdOfApplication(conn, applicationId);
    await lockRow(conn, "students", "student_id", studentId, "Student");
    await lockRow(conn, "interviewers", "interviewer_id", interviewerId, "Interviewer");
    await lockRow(conn, "rooms", "room_id", roomId, "Room");
    return studentId;
}

// Locks only the student of an application (status changes and cancellations).
async function lockStudentOf(conn, applicationId) {
    const studentId = await studentIdOfApplication(conn, applicationId);
    await lockRow(conn, "students", "student_id", studentId, "Student");
    return studentId;
}

module.exports = { lockSchedule, lockForBooking, lockStudentOf };
