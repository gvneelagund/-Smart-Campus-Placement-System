const express = require("express");
const E2 = require("../../E2_Database_Engine");
const Q = require("../queries");
const { authorize } = require("../middleware/auth");

const router = express.Router();

// Every number comes from MySQL at request time; nothing here is hardcoded.
router.get("/admin", authorize("Admin", "PlacementOfficer"), async (req, res) => {
    const [counts, applicationsByStatus, schedulesByStatus, interviewsPerDay, placementsByCompany, upcoming, activity, conflictsRecent, conflictCount] =
        await Promise.all([
            E2.stats.dashboardCounts(), E2.stats.applicationsByStatus(), E2.stats.schedulesByStatus(),
            E2.stats.interviewsPerDay(14), E2.stats.placementsByCompany(), E2.stats.upcomingInterviews(8),
            Q.recentActivity(8), E2.conflictLog.recent(6), E2.conflictLog.countSince(30)
        ]);
    res.json({
        counts: { ...counts, detected_conflicts: conflictCount },
        charts: { applications_by_status: applicationsByStatus, schedules_by_status: schedulesByStatus, interviews_per_day: interviewsPerDay, placements_by_company: placementsByCompany },
        upcoming_interviews: upcoming, recent_activity: activity, conflict_alerts: conflictsRecent
    });
});

router.get("/student", authorize("Student"), async (req, res) => {
    res.json(await Q.studentDashboard(req.user.student_id));
});

router.get("/recruiter", authorize("Recruiter"), async (req, res) => {
    res.json(await Q.recruiterDashboard(req.user.company_id));
});

router.get("/interviewer", authorize("Interviewer"), async (req, res) => {
    const interviewer = await E2.interviewers.getById(req.user.interviewer_id);
    res.json({ ...(await Q.interviewerDashboard(req.user.interviewer_id)), availability: interviewer.status });
});

module.exports = router;
