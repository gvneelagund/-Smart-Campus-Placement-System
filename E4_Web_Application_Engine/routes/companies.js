const express = require("express");
const E2 = require("../../E2_Database_Engine");
const { authorize, isStaff } = require("../middleware/auth");
const { idParam, listOptions, pick, forbid, removeProfile } = require("../helpers");

const router = express.Router();
const FIELDS = ["company_name", "email", "phone", "address", "status"];

// Students and interviewers only see active companies; staff see all.
router.get("/", async (req, res) => {
    const opts = listOptions(req, ["status"]);
    if (req.user.role === "Recruiter") {
        return res.json({ data: [await E2.companies.getById(req.user.company_id)], page: 1, limit: 1, total: 1 });
    }
    if (!isStaff(req.user)) opts.filters.status = "Active";
    res.json(await E2.companies.list(opts));
});

router.get("/:id", async (req, res) => {
    const company = await E2.companies.getById(idParam(req));
    if (!isStaff(req.user) && company.status !== "Active" && req.user.company_id !== company.company_id) throw forbid();
    res.json(company);
});

router.post("/", authorize("Admin", "PlacementOfficer"), async (req, res) => {
    res.status(201).json(await E2.companies.create(pick(req.body, FIELDS)));
});

// Staff edit anything. A recruiter edits their own company's contact details, but cannot approve it (status).
router.put("/:id", async (req, res) => {
    const id = idParam(req);
    if (isStaff(req.user)) return res.json(await E2.companies.update(id, pick(req.body, FIELDS)));
    if (req.user.role === "Recruiter" && req.user.company_id === id) {
        if (req.body && Object.prototype.hasOwnProperty.call(req.body, "status")) throw forbid("Only the placement office can approve or deactivate a company");
        return res.json(await E2.companies.update(id, pick(req.body, ["company_name", "email", "phone", "address"])));
    }
    throw forbid();
});

router.delete("/:id", authorize("Admin", "PlacementOfficer"), async (req, res) => {
    res.json(await removeProfile(E2.companies, "company_id", idParam(req)));
});

module.exports = router;
