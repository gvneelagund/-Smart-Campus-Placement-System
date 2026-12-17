const express = require("express");
const E2 = require("../../E2_Database_Engine");
const Q = require("../queries");
const { authorize, isStaff } = require("../middleware/auth");
const { idParam, forbid, NotFoundError, ValidationError } = require("../helpers");

const router = express.Router();

// Which new statuses each role may set.
//   Student    only withdraw their own application
//   Recruiter  shortlist, reject or select applicants of their own company's jobs
//   Staff      any status
const RECRUITER_STATUSES = ["Shortlisted", "Rejected", "Selected"];

// Applications visible to the caller.
router.get("/", async (req, res) => {
    const q = req.query;
    const filter = { status: q.status, search: typeof q.search === "string" ? q.search.slice(0, 100) : undefined, page: q.page, limit: q.limit };
    if (req.user.role === "Student") filter.studentId = req.user.student_id;
    else if (req.user.role === "Recruiter") { filter.companyId = req.user.company_id; filter.jobId = q.job_id; }
    else if (isStaff(req.user)) { filter.jobId = q.job_id; filter.studentId = q.student_id; filter.companyId = q.company_id; }
    else throw forbid();
    res.json(await Q.listApplications(filter));
});

// A student applies. All rules (open job, deadline, CGPA, no duplicates) are enforced inside E2.apply().
router.post("/", authorize("Student"), async (req, res) => {
    const { job_id, resume_path } = req.body || {};
    const app = await E2.applications.apply({ student_id: req.user.student_id, job_id, resume_path });
    res.status(201).json(app);
});

router.patch("/:id/status", authorize("Admin", "PlacementOfficer", "Recruiter", "Student"), async (req, res) => {
    const id = idParam(req);
    const status = (req.body || {}).status;
    if (typeof status !== "string") throw new ValidationError("status is required");
    const app = await Q.applicationOwner(id);
    if (!app) throw new NotFoundError("Application not found");

    if (req.user.role === "Student") {
        if (app.student_id !== req.user.student_id) throw forbid();
        if (status !== "Withdrawn") throw forbid("Students can only withdraw their own application");
        if (["Selected", "Rejected", "Withdrawn"].includes(app.status)) throw forbid(`A ${app.status} application cannot be withdrawn`);
    } else if (req.user.role === "Recruiter") {
        if (app.company_id !== req.user.company_id) throw forbid();
        if (!RECRUITER_STATUSES.includes(status)) throw forbid(`Recruiters can set: ${RECRUITER_STATUSES.join(", ")}`);
    }
    res.json(await E2.applications.setStatus(id, status));
});

module.exports = router;
