// E3 Concurrent Booking and Synchronization Engine.
//
// Every write that creates or moves an interview goes through here. Each operation is ONE
// transaction at READ COMMITTED:
//   1. lock the rows involved (lockManager.js, fixed order)
//   2. re-check availability with E1 now that nobody else can change those resources
//   3. write (schedule, application status, notifications)
//   4. COMMIT, or ROLLBACK if anything failed, leaving no partial booking behind
//
// Do NOT call E2.schedules.create() directly to book an interview: it skips steps 1 and 2.
const E2 = require("../E2_Database_Engine");
const E1 = require("../E1_Scheduling_Engine");
const { lockSchedule, lockForBooking, lockStudentOf } = require("./lockManager");
const { notifyParties } = require("./notify");
const { BookingConflictError, InvalidTransitionError } = require("./errors");

const { withTransaction, errors, constants } = E2;
const { ValidationError, NotFoundError, AppError } = errors;
const { validateId, validateInput } = E2.validators;
const iv = E1.intervals;

const ISOLATION = "READ COMMITTED";
const BLOCKING = constants.BLOCKING_SCHEDULE_STATUS;

// Which status changes are allowed. Cancelled, Rejected, Completed and No Show are final:
// bringing a freed slot back to life would need a new conflict check, so it must be a new booking.
const TRANSITIONS = {
    Scheduled: ["Confirmed", "Rejected", "Cancelled", "Completed", "No Show"],
    Confirmed: ["Completed", "Cancelled", "No Show"]
};
const FREES_SLOT = ["Rejected", "Cancelled", "No Show"];

const e1Options = (options, extra = {}) => ({ settings: options.settings, now: options.now, ...extra });

// After the transaction has rolled back, attach ranked alternatives to a conflict. Uses the pool
// (the transaction's connection is already released) and never hides the original conflict.
async function withAlternatives(err, options, extra = {}) {
    if (err instanceof BookingConflictError && options.includeAlternatives !== false) {
        try {
            err.alternatives = await E1.recommendAlternatives(err.request, {
                ...e1Options(options, extra), candidateRoomIds: options.candidateRoomIds
            });
        } catch (_) { err.alternatives = []; }
    }
    return err;
}

// Release the application when its last active interview goes away, so it can be scheduled again.
async function releaseApplication(conn, applicationId, exceptScheduleId) {
    const ph = BLOCKING.map(() => "?").join(", ");
    const [[{ n }]] = await conn.execute(
        `SELECT COUNT(*) AS n FROM schedules WHERE application_id = ? AND schedule_id <> ? AND status IN (${ph})`,
        [applicationId, exceptScheduleId, ...BLOCKING]
    );
    if (Number(n) === 0) {
        await conn.execute("UPDATE applications SET status = 'Shortlisted' WHERE application_id = ? AND status = 'Interview Scheduled'", [applicationId]);
    }
}

// ---------------------------------------------------------------------------
// Book one interview
// ---------------------------------------------------------------------------
// request: { application_id, interviewer_id, room_id, start_time, end_time, interview_type? }
// options: { createdBy (user id), settings, now, candidateRoomIds, includeAlternatives, beforeCommit }
// Resolves with the saved schedule (names included). Rejects with:
//   ValidationError / NotFoundError      bad request
//   BookingConflictError (409)           slot taken or resource unusable; carries .conflicts, .problems, .alternatives
// options.beforeCommit(conn, schedule) runs inside the transaction just before COMMIT. It is an
// extension point (and how the tests prove that a failure rolls everything back).
async function bookInterview(request, options = {}) {
    // Reject bad input before taking any lock.
    E1.validateRequest(request, { ...E1.config, ...(options.settings || {}) }, options.now !== undefined ? options.now : iv.nowNaive());
    const createdBy = options.createdBy ? validateId(options.createdBy, "createdBy") : null;
    const interviewType = request.interview_type;

    try {
        return await withTransaction(async (conn) => {
            const studentId = await lockForBooking(conn, {
                applicationId: Number(request.application_id), interviewerId: Number(request.interviewer_id), roomId: Number(request.room_id)
            });

            const check = await E1.checkAvailability(request, e1Options(options), conn);
            if (!check.available) throw new BookingConflictError(check, request);

            const created = await E2.schedules.create({
                application_id: request.application_id, interviewer_id: request.interviewer_id, room_id: request.room_id,
                start_time: request.start_time, end_time: request.end_time,
                interview_type: interviewType, status: "Scheduled", created_by: createdBy
            }, conn);

            await conn.execute(
                "UPDATE applications SET status = 'Interview Scheduled' WHERE application_id = ? AND status IN ('Applied', 'Shortlisted')",
                [created.application_id]
            );

            const schedule = await E2.schedules.getDetailed(created.schedule_id, conn);
            await notifyParties(conn, { ...schedule, student_id: studentId }, "Interview scheduled");
            if (options.beforeCommit) await options.beforeCommit(conn, schedule);
            return schedule;
        }, { isolation: ISOLATION });
    } catch (err) {
        throw await withAlternatives(err, options);
    }
}

// ---------------------------------------------------------------------------
// Book many interviews
// ---------------------------------------------------------------------------
// mode "parallel" (default): all requests run at the same time, each in its own transaction;
//     which of two competing requests wins is up to the database's lock queue.
// mode "ordered": one after the other in the given order, so earlier requests win.
// Never rejects for a single failed request; each result says what happened.
async function bookMany(requests, options = {}) {
    if (!Array.isArray(requests) || requests.length === 0) throw new ValidationError("requests must be a non-empty array");
    if (requests.length > 100) throw new ValidationError("A batch can contain at most 100 requests");

    const outcome = (i) => (r) => ({ index: i, status: "booked", schedule: r });
    const failure = (i) => (err) => {
        if (err instanceof BookingConflictError) {
            return { index: i, status: "conflict", error: { code: err.code, message: err.message, conflicts: err.conflicts, problems: err.problems, alternatives: err.alternatives } };
        }
        if (err instanceof AppError && err.status < 500) return { index: i, status: "invalid", error: { code: err.code, message: err.message } };
        return { index: i, status: "error", error: { code: err.code || "ERROR", message: "Internal error" } };
    };

    let results;
    if (options.mode === "ordered") {
        results = [];
        for (let i = 0; i < requests.length; i++) results.push(await bookInterview(requests[i], options).then(outcome(i), failure(i)));
    } else {
        results = await Promise.all(requests.map((r, i) => bookInterview(r, options).then(outcome(i), failure(i))));
    }
    const count = (s) => results.filter((r) => r.status === s).length;
    return { results, summary: { total: results.length, booked: count("booked"), conflicts: count("conflict"), invalid: count("invalid"), errors: count("error") } };
}

// ---------------------------------------------------------------------------
// Reschedule
// ---------------------------------------------------------------------------
// changes: any of { start_time, end_time, room_id, interviewer_id }. If only start_time is given the
// duration is kept. The interview goes back to "Scheduled" (needs confirming again) and old
// "Suggested" alternatives are marked Expired.
async function rescheduleInterview(scheduleId, changes, options = {}) {
    const sid = validateId(scheduleId, "schedule_id");
    const c = validateInput({
        interviewer_id: { type: "int", min: 1 }, room_id: { type: "int", min: 1 },
        start_time: { type: "datetime" }, end_time: { type: "datetime" }
    }, changes || {}, { partial: true });
    if (Object.keys(c).length === 0) throw new ValidationError("Nothing to change");

    try {
        return await withTransaction(async (conn) => {
            const cur = await lockSchedule(conn, sid);
            if (!["Scheduled", "Confirmed"].includes(cur.status)) {
                throw new InvalidTransitionError(`A ${cur.status} interview cannot be rescheduled`);
            }
            const keptMs = iv.parseDateTime(cur.end_time) - iv.parseDateTime(cur.start_time);
            const start = c.start_time || cur.start_time;
            const end = c.end_time || (c.start_time ? iv.formatDateTime(iv.parseDateTime(c.start_time) + keptMs) : cur.end_time);
            const request = {
                application_id: cur.application_id,
                interviewer_id: c.interviewer_id || cur.interviewer_id,
                room_id: c.room_id || cur.room_id,
                start_time: start, end_time: end
            };
            E1.validateRequest(request, { ...E1.config, ...(options.settings || {}) }, options.now !== undefined ? options.now : iv.nowNaive());

            const studentId = await lockForBooking(conn, { applicationId: cur.application_id, interviewerId: request.interviewer_id, roomId: request.room_id });
            const check = await E1.checkAvailability(request, e1Options(options, { excludeScheduleId: sid }), conn);
            if (!check.available) {
                const err = new BookingConflictError(check, request);
                err.excludeScheduleId = sid;
                throw err;
            }

            await E2.schedules.update(sid, {
                interviewer_id: request.interviewer_id, room_id: request.room_id,
                start_time: request.start_time, end_time: request.end_time, status: "Scheduled"
            }, conn);
            await conn.execute("UPDATE alternativeslots SET recommendation_status = 'Expired' WHERE schedule_id = ? AND recommendation_status = 'Suggested'", [sid]);

            const schedule = await E2.schedules.getDetailed(sid, conn);
            await notifyParties(conn, { ...schedule, student_id: studentId }, "Interview rescheduled");
            if (options.beforeCommit) await options.beforeCommit(conn, schedule);
            return schedule;
        }, { isolation: ISOLATION });
    } catch (err) {
        throw await withAlternatives(err, options, { excludeScheduleId: err && err.excludeScheduleId });
    }
}

// ---------------------------------------------------------------------------
// Status changes: confirm, reject, cancel, complete, no-show
// ---------------------------------------------------------------------------
// The schedule row is locked first, so when several requests change the same interview at once
// exactly one of them performs the transition and the rest get InvalidTransitionError (409).
async function changeStatus(scheduleId, newStatus, options = {}, extra = {}) {
    const sid = validateId(scheduleId, "schedule_id");
    if (!constants.SCHEDULE_STATUS.includes(newStatus)) throw new ValidationError(`Unknown status: ${newStatus}`);

    return withTransaction(async (conn) => {
        const cur = await lockSchedule(conn, sid);
        if (!(TRANSITIONS[cur.status] || []).includes(newStatus)) {
            throw new InvalidTransitionError(`Cannot change an interview from ${cur.status} to ${newStatus}`);
        }
        const studentId = await lockStudentOf(conn, cur.application_id);
        await E2.schedules.update(sid, { ...extra, status: newStatus }, conn);
        if (FREES_SLOT.includes(newStatus)) await releaseApplication(conn, cur.application_id, sid);

        const schedule = await E2.schedules.getDetailed(sid, conn);
        const text = { Confirmed: "Interview confirmed", Rejected: "Interview rejected", Cancelled: "Interview cancelled" }[newStatus];
        if (text) await notifyParties(conn, { ...schedule, student_id: studentId }, text);
        if (options.beforeCommit) await options.beforeCommit(conn, schedule);
        return schedule;
    }, { isolation: ISOLATION });
}

const confirmInterview = (id, options) => changeStatus(id, "Confirmed", options);
const rejectInterview = (id, options) => changeStatus(id, "Rejected", options);
const cancelInterview = (id, options) => changeStatus(id, "Cancelled", options);
const markNoShow = (id, options) => changeStatus(id, "No Show", options);

// Interviewer submits the outcome: { result: Pass|Fail|On Hold, rating?: 1-5, feedback? }.
async function completeInterview(scheduleId, outcome, options = {}) {
    const extra = validateInput({
        result: { type: "enum", values: constants.SCHEDULE_RESULT, required: true },
        rating: { type: "int", min: 1, max: 5 },
        feedback: { type: "text", max: 5000 }
    }, outcome || {});
    return changeStatus(scheduleId, "Completed", options, extra);
}

module.exports = {
    bookInterview, bookMany, rescheduleInterview, changeStatus,
    confirmInterview, rejectInterview, cancelInterview, markNoShow, completeInterview,
    TRANSITIONS
};
