const express = require("express");
const E2 = require("../../E2_Database_Engine");
const { authorize } = require("../middleware/auth");
const { idParam, listOptions, pick, forbid } = require("../helpers");

const router = express.Router();
router.use(authorize("Admin"));

router.get("/", async (req, res) => {
    res.json(await E2.users.list(listOptions(req, ["role", "status"])));
});

// Admin creates staff accounts (Admin or PlacementOfficer). Students, recruiters and interviewers
// are created through their own endpoints because each needs a profile row.
router.post("/", async (req, res) => {
    const data = pick(req.body, ["username", "email", "role"]);
    const user = await E2.registration.registerStaff(data, (req.body || {}).password);
    res.status(201).json(user);
});

// Activate, deactivate or suspend an account. You cannot lock yourself out.
router.patch("/:id/status", async (req, res) => {
    const id = idParam(req);
    if (id === req.user.user_id) throw forbid("You cannot change your own account status");
    res.json(await E2.users.update(id, pick(req.body, ["status"])));
});

module.exports = router;
