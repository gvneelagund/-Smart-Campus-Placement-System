// Tunable scheduling rules. Any value can be overridden per call with { settings: { ... } }.
module.exports = Object.freeze({
    WORK_START_MIN: 9 * 60,          // interviews may start no earlier than 09:00
    WORK_END_MIN: 18 * 60,           // ... and must end by 18:00
    WORKING_DAYS: [1, 2, 3, 4, 5],   // Mon-Fri (0 = Sunday)
    MIN_DURATION_MIN: 15,
    MAX_DURATION_MIN: 180,
    GRID_MIN: 15,                    // suggested slots start on :00 :15 :30 :45
    SEARCH_DAYS: 7,                  // how many calendar days ahead alternatives are searched
    MAX_SUGGESTIONS: 5,
    MAX_PER_START: 2,                // at most this many suggestions for the same start time (keeps the list varied)
    ROOM_CHANGE_PENALTY: 45,         // a different room costs like moving the interview 45 minutes
    ROOM_TYPE_PENALTY: 10,           // extra cost when the new room is a different type than the requested one
    ENFORCE_WORKING_HOURS: true,
    ALLOW_PAST: false,
    // An application in any other status (Rejected, Withdrawn, Selected) cannot be scheduled.
    SCHEDULABLE_APPLICATION_STATUS: ["Applied", "Shortlisted", "Interview Scheduled"]
});
