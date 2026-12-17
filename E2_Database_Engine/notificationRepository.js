
const pool = require("./pool");
const { validateId } = require("./validators");
const {
    ValidationError,
    NotFoundError,
    mapDbError
} = require("./errors");


// Create a notification for a user.
// Example: "Your interview has been rescheduled."
async function create(userId, message, conn = pool) {
    const uid = validateId(userId, "user_id");

    if (typeof message !== "string") {
        throw new ValidationError("Notification message must be text");
    }

    const cleanMessage = message.trim();

    if (!cleanMessage || cleanMessage.length > 255) {
        throw new ValidationError(
            "Notification message must be 1-255 characters"
        );
    }

    try {
        const [result] = await conn.execute(
            `INSERT INTO notifications (user_id, message)
             VALUES (?, ?)`,
            [uid, cleanMessage]
        );

        return {
            notification_id: result.insertId,
            user_id: uid,
            message: cleanMessage,
            is_read: 0
        };

    } catch (err) {
        throw mapDbError(err);
    }
}


// Get notifications belonging to one user.
//
// Options:
// unreadOnly: true or false
// limit: 1 to 200
async function listForUser(
    userId,
    { unreadOnly = false, limit = 50 } = {},
    conn = pool
) {
    const uid = validateId(userId, "user_id");

    if (typeof unreadOnly !== "boolean") {
        throw new ValidationError(
            "unreadOnly must be true or false"
        );
    }

    const parsedLimit = Number(limit);

    if (
        !Number.isInteger(parsedLimit) ||
        parsedLimit < 1 ||
        parsedLimit > 200
    ) {
        throw new ValidationError(
            "Notification limit must be between 1 and 200"
        );
    }

    const where = unreadOnly
        ? "WHERE user_id = ? AND is_read = 0"
        : "WHERE user_id = ?";

    const [rows] = await conn.execute(
        `SELECT
            notification_id,
            user_id,
            message,
            is_read,
            created_at
         FROM notifications
         ${where}
         ORDER BY notification_id DESC
         LIMIT ${parsedLimit}`,
        [uid]
    );

    return rows;
}


// Mark one notification as read.
// A user can only mark their own notification as read.
async function markRead(
    notificationId,
    userId,
    conn = pool
) {
    const nid = validateId(
        notificationId,
        "notification_id"
    );

    const uid = validateId(userId, "user_id");

    const [result] = await conn.execute(
        `UPDATE notifications
         SET is_read = 1
         WHERE notification_id = ?
           AND user_id = ?`,
        [nid, uid]
    );

    if (result.affectedRows === 0) {
        // Check whether it already exists and is already read.
        const [rows] = await conn.execute(
            `SELECT notification_id
             FROM notifications
             WHERE notification_id = ?
               AND user_id = ?`,
            [nid, uid]
        );

        if (rows.length === 0) {
            throw new NotFoundError("Notification not found");
        }
    }

    return {
        read: true,
        notification_id: nid
    };
}


module.exports = {
    create,
    listForUser,
    markRead
};
