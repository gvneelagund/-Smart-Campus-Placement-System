const express = require("express");
const E2 = require("../../E2_Database_Engine");
const { authorize, isStaff } = require("../middleware/auth");
const { idParam, listOptions, pick, forbid, removeProfile } = require("../helpers");

const router = express.Router();
const FIELDS = ["name", "email", "phone", "department", "semester", "cgpa"];

// A student edits only their own contact details. CGPA, department and semester are
// maintained by the placement office so eligibility cannot be self-edited.
router.get("/me", authorize("Student"), async (req, res) => {
    res.json(await E2.students.getById(req.user.student_id));
});
router.put("/me", authorize("Student"), async (req, res) => {
    res.json(await E2.students.update(req.user.student_id, pick(req.body, ["name", "phone"])));
});

router.get("/", authorize("Admin", "PlacementOfficer"), async (req, res) => {
    res.json(await E2.students.list(listOptions(req, ["department", "semester"])));
});

router.get("/:id", async (req, res) => {
    const id = idParam(req);
    if (!isStaff(req.user) && !(req.user.role === "Student" && req.user.student_id === id)) throw forbid();
    res.json(await E2.students.getById(id));
});

// Creating a student also creates their login (password required).
router.post("/", authorize("Admin", "PlacementOfficer"), async (req, res) => {
    const data = pick(req.body, [...FIELDS, "username"]);
    const { student, user } = await E2.registration.registerStudent(data, (req.body || {}).password);
    res.status(201).json({ ...student, username: user.username });
});

router.put("/:id", authorize("Admin", "PlacementOfficer"), async (req, res) => {
    res.json(await E2.students.update(idParam(req), pick(req.body, FIELDS)));
});

router.delete("/:id", authorize("Admin", "PlacementOfficer"), async (req, res) => {
    res.json(await removeProfile(E2.students, "student_id", idParam(req)));
});

module.exports = router;
