const express = require("express");
const E2 = require("../../E2_Database_Engine");
const E1 = require("../../E1_Scheduling_Engine");
const E3 = require("../../E3_Concurrent_Booking_Engine");
const Q = require("../queries");
const { authorize, isStaff } = require("../middleware/auth");
const { idParam, pick, forbid, NotFoundError, ValidationError } = require("../helpers");

const router = express.Router();
const staffOnly = authorize("Admin", "PlacementOfficer");
const REQUEST_FIELDS = ["application_id", "interviewer_id", "room_id", "start_time", "end_time", "interview_type"];

// Flow for every scheduling action:  browser -> this route (E4) -> E1 checks -> E3 books in one
// locked transaction -> E2 stores. The route only does authorization and translation.

// Students must not see an interviewer's private evaluation.
function shapeFor(user, s) {
    if (user.role === "Student") { const { feedback, rating, result, ...rest } = s; return rest; } // eslint-disable-line no-unused-vars
    return s;
}

function canSee(user, s) {
    if (isStaff(user)) return true;
    if (user.role === "Student") return s.student_id === user.student_id;
    if (user.role === "Interviewer") return s.interviewer_id === user.interviewer_id;
    if (user.role === "Recruiter") return s.company_id === user.company_id;
    return false;
}

async function loadVisible(req) {
    const s = await E2.schedules.getDetailed(idParam(req));
    if (!canSee(req.user, s)) throw forbid();
    return s;
}

const conflictTypes = (items) => [...new Set((items || []).map((c) => c.type))];
async function logConflict(req, source, request, conflicts, problems = []) {
    const types = conflictTypes(conflicts);
    problems.forEach((p) => types.push(p.type));
    if (!types.length || !request || !request.application_id) return;
    await E2.conflictLog.record({ source, userId: req.user.user_id, request, conflictTypes: types });
}

// ---- Lists ----
router.get("/", async (req, res) => {
    const q = req.query;
    const filter = { status: q.status, from: q.from, to: q.to };
    if (req.user.role === "Student") filter.studentId = req.user.student_id;
    else if (req.user.role === "Interviewer") filter.interviewerId = req.user.interviewer_id;
    else if (req.user.role === "Recruiter") filter.companyId = req.user.company_id;
    else if (isStaff(req.user)) { filter.studentId = q.student_id; filter.interviewerId = q.interviewer_id; filter.companyId = q.company_id; }
    else throw forbid();
    const rows = await E2.schedules.listDetailed(filter);
    res.json({ data: rows.map((r) => shapeFor(req.user, r)), total: rows.length });
});

// Lists the officer needs to fill the scheduling form.
router.get("/form-data", staffOnly, async (req, res) => res.json(await Q.schedulingFormData()));

router.get("/:id", async (req, res) => res.json(shapeFor(req.user, await loadVisible(req))));

// ---- Check availability (read-only) ----
router.post("/check", staffOnly, async (req, res) => {
    const request = pick(req.body, REQUEST_FIELDS);
    const result = await E1.evaluateRequest(request);
    if (!result.available) await logConflict(req, "check", result.request, result.conflicts, result.problems);
    res.json(result);
});

// ---- Book (the only way an interview is created) ----
router.post("/", staffOnly, async (req, res) => {
    const request = pick(req.body, REQUEST_FIELDS);
    try {
        const schedule = await E3.bookInterview(request, { createdBy: req.user.user_id });
        res.status(201).json(schedule);
    } catch (err) {
        if (err instanceof E3.BookingConflictError) await logConflict(req, "booking", err.request, err.conflicts, err.problems);
        throw err;
    }
});

router.post("/batch", staffOnly, async (req, res) => {
    const { requests, mode } = req.body || {};
    if (!Array.isArray(requests)) throw new ValidationError("requests must be an array");
    const clean = requests.map((r) => pick(r, REQUEST_FIELDS));
    const out = await E3.bookMany(clean, { createdBy: req.user.user_id, mode: mode === "ordered" ? "ordered" : "parallel" });
    for (const r of out.results) {
        if (r.status === "conflict") await logConflict(req, "booking", clean[r.index], r.error.conflicts, r.error.problems);
    }
    res.json(out);
});

// ---- Reschedule and status changes ----
router.patch("/:id/reschedule", staffOnly, async (req, res) => {
    const id = idParam(req);
    try {
        res.json(await E3.rescheduleInterview(id, pick(req.body, ["start_time", "end_time", "room_id", "interviewer_id"]), { createdBy: req.user.user_id }));
    } catch (err) {
        if (err instanceof E3.BookingConflictError) await logConflict(req, "booking", err.request, err.conflicts, err.problems);
        throw err;
    }
});

router.patch("/:id/status", async (req, res) => {
    const id = idParam(req);
    const status = (req.body || {}).status;
    if (typeof status !== "string") throw new ValidationError("status is required");
    if (!isStaff(req.user)) {
        if (req.user.role !== "Interviewer") throw forbid();
        const s = await E2.schedules.getDetailed(id);
        if (s.interviewer_id !== req.user.interviewer_id) throw forbid();
        if (!["Confirmed", "No Show"].includes(status)) throw forbid("Interviewers can confirm or mark a no-show; use feedback to complete an interview");
    }
    res.json(await E3.changeStatus(id, status));
});

// The assigned interviewer (or staff) records the outcome; this completes the interview.
router.post("/:id/feedback", async (req, res) => {
    const id = idParam(req);
    if (!isStaff(req.user)) {
        if (req.user.role !== "Interviewer") throw forbid();
        const s = await E2.schedules.getDetailed(id);
        if (s.interviewer_id !== req.user.interviewer_id) throw forbid();
    }
    res.json(await E3.completeInterview(id, pick(req.body, ["result", "rating", "feedback"])));
});

// ---- Alternative slots ----
router.get("/:id/alternatives", staffOnly, async (req, res) => {
    const id = idParam(req);
    await E2.schedules.getById(id);
    res.json({ data: await E2.alternativeSlots.listBySchedule(id) });
});

router.post("/:id/alternatives/generate", staffOnly, async (req, res) => {
    res.json({ data: await E1.recommendForSchedule(idParam(req)) });
});

// Accepting a suggestion moves the interview there (through E3, so it is conflict-checked again).
router.post("/:id/alternatives/:altId/accept", staffOnly, async (req, res) => {
    const id = idParam(req);
    const alt = await E2.alternativeSlots.getById(idParam(req, "altId"));
    if (alt.schedule_id !== id) throw new NotFoundError("Alternative slot not found for this interview");
    if (alt.recommendation_status !== "Suggested") throw new ValidationError(`This suggestion is ${alt.recommendation_status}`);
    const moved = await E3.rescheduleInterview(id, {
        start_time: alt.suggested_start_time, end_time: alt.suggested_end_time, room_id: alt.suggested_room_id
    }, { createdBy: req.user.user_id });
    await E2.alternativeSlots.update(alt.alternative_id, { recommendation_status: "Accepted" });
    res.json(moved);
});

module.exports = router;
