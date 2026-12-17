// Allowed values shared by validators, repositories and the SQL CHECK constraints (Step C migration).
// If you change a list here, change the matching CHECK constraint in MySQL too.
module.exports = Object.freeze({
    ROLES: ["Admin", "Student", "Recruiter", "PlacementOfficer", "Interviewer"],
    USER_STATUS: ["Active", "Inactive", "Suspended"],
    ACTIVE_INACTIVE: ["Active", "Inactive"],
    JOB_STATUS: ["Open", "Closed"],
    APPLICATION_STATUS: ["Applied", "Shortlisted", "Rejected", "Interview Scheduled", "Selected", "Withdrawn"],
    ROOM_STATUS: ["Available", "Unavailable", "Maintenance"],
    SCHEDULE_STATUS: ["Scheduled", "Confirmed", "Rejected", "Completed", "Cancelled", "No Show"],
    SCHEDULE_RESULT: ["Pass", "Fail", "On Hold"],
    ALT_STATUS: ["Suggested", "Accepted", "Rejected", "Expired"],
    // Not enforced by SQL; enforced in code only.
    INTERVIEW_TYPES: ["Technical", "HR", "Managerial", "Aptitude", "Group Discussion"],

    // Schedules in these statuses occupy a student, interviewer and room.
    // Cancelled, Rejected and No Show free the slot.
    BLOCKING_SCHEDULE_STATUS: ["Scheduled", "Confirmed", "Completed"]
});
