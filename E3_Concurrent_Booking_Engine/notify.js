const E2 = require("../E2_Database_Engine");

// Writes a notification for the student's and the interviewer's login accounts, inside the
// caller's transaction: if the booking rolls back, the notifications roll back with it.
// Profiles without a login account are skipped.
async function notifyParties(conn, schedule, text) {
    const [users] = await conn.execute(
        "SELECT user_id FROM users WHERE status = 'Active' AND (student_id = ? OR interviewer_id = ?)",
        [schedule.student_id, schedule.interviewer_id]
    );
    const message = `${text}: ${schedule.start_time.slice(0, 16)} to ${schedule.end_time.slice(11, 16)}, ${schedule.room_name}`.slice(0, 255);
    for (const u of users) await E2.notifications.create(u.user_id, message, conn);
    return users.length;
}

module.exports = { notifyParties };
