const express = require("express");
const E2 = require("../../E2_Database_Engine");
const Q = require("../queries");
const { authorize, isStaff } = require("../middleware/auth");
const { idParam, pick, forbid, NotFoundError } = require("../helpers");

const router = express.Router();
const FIELDS = ["job_title", "description", "eligibility_criteria", "minimum_cgpa", "application_deadline", "status"];

// What each role sees:
//   Student    only open jobs of active companies that are still before their deadline
//   Recruiter  only their own company's jobs
//   Staff      everything, with filters
router.get("/", async (req, res) => {
    const q = req.query;
    const filter = { search: typeof q.search === "string" ? q.search.slice(0, 100) : undefined, page: q.page, limit: q.limit };
    if (req.user.role === "Student") {
        Object.assign(filter, { openOnly: true, studentId: req.user.student_id });
    } else if (req.user.role === "Recruiter") {
        Object.assign(filter, { companyId: req.user.company_id, status: q.status });
    } else if (isStaff(req.user)) {
        Object.assign(filter, { companyId: q.company_id, status: q.status });
    } else {
        throw forbid();
    }
    res.json(await Q.listJobs(filter));
});

// Ownership check shared by update and delete: a recruiter may only touch their own company's jobs.
async function requireJobAccess(req, jobId) {
    const companyId = await Q.jobCompanyId(jobId);
    if (companyId === null) throw new NotFoundError("Job not found");
    if (isStaff(req.user)) return companyId;
    if (req.user.role === "Recruiter" && req.user.company_id === companyId) return companyId;
    throw forbid();
}

router.get("/:id", async (req, res) => {
    const id = idParam(req);
    const job = await Q.getJob(id, req.user.role === "Student" ? req.user.student_id : undefined);
    if (!job) throw new NotFoundError("Job not found");
    if (req.user.role === "Student") {
        const open = job.status === "Open" && job.company_status === "Active" && (!job.application_deadline || job.application_deadline >= new Date().toISOString().slice(0, 10));
        if (!open) throw new NotFoundError("Job not found"); // closed jobs are invisible to students
    } else if (!isStaff(req.user) && !(req.user.role === "Recruiter" && req.user.company_id === job.company_id)) {
        throw forbid();
    }
    delete job.company_status;
    res.json(job);
});

router.post("/", authorize("Admin", "PlacementOfficer", "Recruiter"), async (req, res) => {
    const data = pick(req.body, FIELDS);
    // A recruiter's company is taken from their login, never from the request body.
    data.company_id = req.user.role === "Recruiter" ? req.user.company_id : (req.body || {}).company_id;
    res.status(201).json(await E2.jobs.create(data));
});

router.put("/:id", authorize("Admin", "PlacementOfficer", "Recruiter"), async (req, res) => {
    const id = idParam(req);
    await requireJobAccess(req, id);
    res.json(await E2.jobs.update(id, pick(req.body, FIELDS)));
});

router.delete("/:id", authorize("Admin", "PlacementOfficer", "Recruiter"), async (req, res) => {
    const id = idParam(req);
    await requireJobAccess(req, id);
    res.json(await E2.jobs.remove(id)); // refused with 409 while applications exist
});

// Applicants of one job (recruiter: own jobs only).
router.get("/:id/applicants", authorize("Admin", "PlacementOfficer", "Recruiter"), async (req, res) => {
    const id = idParam(req);
    await requireJobAccess(req, id);
    res.json(await Q.listApplications({ jobId: id, status: req.query.status, page: req.query.page, limit: req.query.limit }));
});

module.exports = router;
