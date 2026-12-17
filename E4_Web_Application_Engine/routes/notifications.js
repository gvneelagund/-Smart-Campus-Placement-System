const express = require("express");
const E2 = require("../../E2_Database_Engine");
const { idParam } = require("../helpers");

const router = express.Router();

// Every user sees and marks only their own notifications.
router.get("/", async (req, res) => {
    const unreadOnly = req.query.unread === "1";
    const items = await E2.notifications.listForUser(req.user.user_id, { unreadOnly, limit: req.query.limit });
    const [[{ n }]] = await E2.pool.execute("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0", [req.user.user_id]);
    res.json({ unread: Number(n), data: items });
});

router.post("/read-all", async (req, res) => {
    const [r] = await E2.pool.execute("UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0", [req.user.user_id]);
    res.json({ marked: r.affectedRows });
});

router.post("/:id/read", async (req, res) => {
    res.json(await E2.notifications.markRead(idParam(req), req.user.user_id));
});

module.exports = router;
