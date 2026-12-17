const express = require("express");
const E2 = require("../../E2_Database_Engine");
const { authorize } = require("../middleware/auth");
const { idParam, listOptions, pick, removeProfile } = require("../helpers");

const router = express.Router();
const FIELDS = ["name", "email", "department", "phone", "status"];

// An interviewer manages their own availability: Active means they can be booked, Inactive means they cannot.
router.patch("/me/availability", authorize("Interviewer"), async (req, res) => {
    res.json(await E2.interviewers.update(req.user.interviewer_id, pick(req.body, ["status"])));
});

router.get("/", authorize("Admin", "PlacementOfficer"), async (req, res) => {
    res.json(await E2.interviewers.list(listOptions(req, ["status", "department"])));
});

router.get("/:id", authorize("Admin", "PlacementOfficer"), async (req, res) => {
    res.json(await E2.interviewers.getById(idParam(req)));
});

// Creating an interviewer also creates their login (password required).
router.post("/", authorize("Admin", "PlacementOfficer"), async (req, res) => {
    const data = pick(req.body, [...FIELDS, "username"]);
    const { interviewer, user } = await E2.registration.registerInterviewer(data, (req.body || {}).password);
    res.status(201).json({ ...interviewer, username: user.username });
});

router.put("/:id", authorize("Admin", "PlacementOfficer"), async (req, res) => {
    res.json(await E2.interviewers.update(idParam(req), pick(req.body, FIELDS)));
});

router.delete("/:id", authorize("Admin", "PlacementOfficer"), async (req, res) => {
    res.json(await removeProfile(E2.interviewers, "interviewer_id", idParam(req)));
});

module.exports = router;
