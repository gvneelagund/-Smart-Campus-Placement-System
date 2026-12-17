// E1 (DSA) Scheduling and Conflict Detection Engine: the public service.
// It is advisory and read-only. It says "this slot is free / these slots conflict / try these
// instead". It never books anything: two officers can both be told a slot is free, and only
// E3 (OS transactions + row locks) decides who actually gets it.
//
// Every function accepts an optional `conn` (default: E2 pool) so E3 can run the same checks
// inside its own transaction, and an `options` object:
//   settings          overrides for config.js values
//   now               "current time" in ms (naive, see intervals.js); default = server clock; used by tests
//   excludeScheduleId ignore this schedule (rescheduling an existing interview)
//   candidateRoomIds  only suggest these rooms (array of room ids)
//   overlay           tentative bookings not yet in the database (used by evaluateBatch)
//   lockRows          append FOR UPDATE to the availability reads (for E3 inside a transaction)
const E2 = require("../E2_Database_Engine");
const DEFAULTS = require("./config");
const iv = require("./intervals");
const repo = require("./availabilityRepository");

const { ValidationError, NotFoundError } = E2.errors;
const { validateInput } = E2.validators;
const { MIN, DAY } = iv;

const REQUEST_FIELDS = {
    application_id: { type: "int", required: true, min: 1 },
    interviewer_id: { type: "int", required: true, min: 1 },
    room_id: { type: "int", required: true, min: 1 },
    start_time: { type: "datetime", required: true },
    end_time: { type: "datetime", required: true }
};

const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const short = (ms) => iv.formatDateTime(ms).slice(0, 16);

function settingsFrom(options) {
    return { ...DEFAULTS, ...(options.settings || {}) };
}

function newOverlay() {
    return { student: new Map(), interviewer: new Map(), room: new Map() };
}
const overlayList = (overlay, kind, id) => (overlay && overlay[kind].get(id)) || [];

// Throws ValidationError for anything wrong with the request itself (bad format, end before
// start, outside working hours, ...). Conflicts are NOT errors; they come back as data.
function validateRequest(request, cfg, nowMs) {
    const r = validateInput(REQUEST_FIELDS, request);
    const start = iv.parseDateTime(r.start_time);
    const end = iv.parseDateTime(r.end_time);
    const errors = [];

    if (end <= start) errors.push("end_time must be after start_time");
    else {
        const minutes = (end - start) / MIN;
        if (iv.startOfDay(start) !== iv.startOfDay(end - 1)) errors.push("An interview must start and end on the same day");
        if (minutes < cfg.MIN_DURATION_MIN) errors.push(`Interview must be at least ${cfg.MIN_DURATION_MIN} minutes`);
        if (minutes > cfg.MAX_DURATION_MIN) errors.push(`Interview must be at most ${cfg.MAX_DURATION_MIN} minutes`);
        if (cfg.ENFORCE_WORKING_HOURS) {
            const sMin = (start - iv.startOfDay(start)) / MIN;
            const eMin = sMin + minutes;
            if (!cfg.WORKING_DAYS.includes(iv.dayOfWeek(start))) errors.push("Interviews can only be scheduled on working days");
            if (sMin < cfg.WORK_START_MIN || eMin > cfg.WORK_END_MIN) {
                errors.push(`Interviews must fall between ${hhmm(cfg.WORK_START_MIN)} and ${hhmm(cfg.WORK_END_MIN)}`);
            }
        }
        if (!cfg.ALLOW_PAST && start < nowMs) errors.push("Interviews cannot be scheduled in the past");
    }
    if (errors.length) throw new ValidationError(errors.join("; "), errors);
    return { ...r, startMs: start, endMs: end };
}

// Validates the request and loads the rows it refers to. Unknown ids throw NotFoundError.
async function buildContext(request, options, conn) {
    const cfg = settingsFrom(options);
    const nowMs = options.now !== undefined ? options.now : iv.nowNaive();
    const req = validateRequest(request, cfg, nowMs);
    const [application, interviewer, room] = await Promise.all([
        E2.applications.getById(req.application_id, conn),
        E2.interviewers.getById(req.interviewer_id, conn),
        E2.rooms.getById(req.room_id, conn)
    ]);

    const problems = [];
    if (!cfg.SCHEDULABLE_APPLICATION_STATUS.includes(application.status)) {
        problems.push({ type: "application_status", message: `Application is ${application.status} and cannot be scheduled` });
    }
    if (interviewer.status !== "Active") {
        problems.push({ type: "interviewer_inactive", message: `Interviewer ${interviewer.name} is not active` });
    }
    if (room.status !== "Available") {
        problems.push({ type: "room_unavailable", message: `Room ${room.room_name} is ${room.status}` });
    }
    return { cfg, nowMs, req, application, interviewer, room, problems };
}

const fetchOpts = (options) => ({ excludeScheduleId: options.excludeScheduleId, lockRows: options.lockRows });

// ---------------------------------------------------------------------------
// 1. Availability check and conflict detection
// ---------------------------------------------------------------------------
// Checks student, interviewer and room for the requested interval.
// Time: 3 index queries + O(log n + k) per resource to find the k overlapping bookings.
async function checkAvailability(request, options = {}, conn = E2.pool) {
    const ctx = await buildContext(request, options, conn);
    return checkWithContext(ctx, options, conn);
}

async function checkWithContext(ctx, options, conn) {
    const { req, room, interviewer, application } = ctx;
    const q = { start: req.startMs, end: req.endMs };
    const o = fetchOpts(options);

    const [student, interv, roomBusy] = await Promise.all([
        repo.busyForStudent(application.student_id, q.start, q.end, o, conn),
        repo.busyForInterviewer(interviewer.interviewer_id, q.start, q.end, o, conn),
        repo.busyForRooms([room.room_id], q.start, q.end, o, conn)
    ]);

    const sets = [
        ["student", "Student", [...student, ...overlayList(options.overlay, "student", application.student_id)]],
        ["interviewer", "Interviewer", [...interv, ...overlayList(options.overlay, "interviewer", interviewer.interviewer_id)]],
        ["room", "Room", [...roomBusy.get(room.room_id), ...overlayList(options.overlay, "room", room.room_id)]]
    ];

    const conflicts = [];
    for (const [type, label, list] of sets) {
        for (const hit of new iv.IntervalIndex(list).query(q.start, q.end)) {
            const where = hit.scheduleId ? `schedule #${hit.scheduleId}` : hit.label || "another request in this batch";
            conflicts.push({
                type,
                schedule_id: hit.scheduleId || null,
                overlap_type: iv.classifyOverlap(q, hit),
                overlap_minutes: iv.intersectionMinutes(q, hit),
                start_time: iv.formatDateTime(hit.start),
                end_time: iv.formatDateTime(hit.end),
                message: `${label} is already booked ${short(hit.start)} to ${short(hit.end)} (${where})`
            });
        }
    }

    return {
        available: conflicts.length === 0 && ctx.problems.length === 0,
        request: {
            application_id: req.application_id, interviewer_id: req.interviewer_id, room_id: req.room_id,
            student_id: application.student_id,
            start_time: iv.formatDateTime(req.startMs), end_time: iv.formatDateTime(req.endMs),
            duration_minutes: (req.endMs - req.startMs) / MIN
        },
        conflicts,
        problems: ctx.problems
    };
}

// ---------------------------------------------------------------------------
// 2. Alternative slot recommendation and ranking
// ---------------------------------------------------------------------------
// Looks at each working day from the requested day onward. For each day:
//   free(student) ∩ free(interviewer)           -> times the people can meet   (two-pointer intersection)
//   ∩ free(room), for every available room     -> times a room is also free
//   grid starts inside each gap                 -> candidate slots of the requested duration
// Candidates are scored and the best few returned. Score = cost in "minutes of inconvenience":
//   |shift from the requested start| + ROOM_CHANGE_PENALTY if the room differs
//   + ROOM_TYPE_PENALTY if the room type differs. Lower is better; ties go to the earlier slot, then the lower room id.
// Time: O(D · R · (n + c)) to build candidates plus O(C log C) to rank, where D = days searched,
// R = rooms, n = bookings in the window and c = candidate starts per gap, C = total candidates.
async function recommendWithContext(ctx, options, conn) {
    const { cfg, req, room, interviewer, application, nowMs } = ctx;
    if (ctx.problems.some((p) => p.type === "interviewer_inactive" || p.type === "application_status")) return [];

    const durMs = req.endMs - req.startMs;
    const stepMs = cfg.GRID_MIN * MIN;
    const firstDay = iv.startOfDay(req.startMs);
    const o = fetchOpts(options);

    // One window per working day, trimmed so nothing in the past is suggested.
    const windows = [];
    for (let d = 0; d < cfg.SEARCH_DAYS; d++) {
        const day = firstDay + d * DAY;
        if (!cfg.WORKING_DAYS.includes(iv.dayOfWeek(day))) continue;
        let ws = day + cfg.WORK_START_MIN * MIN;
        const we = day + cfg.WORK_END_MIN * MIN;
        if (!cfg.ALLOW_PAST || options.trimToNow) ws = Math.max(ws, Math.ceil(nowMs / stepMs) * stepMs);
        if (ws + durMs <= we) windows.push({ start: ws, end: we, day });
    }
    if (windows.length === 0) return [];

    const from = windows[0].start;
    const to = windows[windows.length - 1].end;
    let rooms = await E2.rooms.listAvailable(conn);
    // Optional: only consider these rooms (the officer's shortlist; also keeps tests independent of other data).
    if (Array.isArray(options.candidateRoomIds)) rooms = rooms.filter((r) => options.candidateRoomIds.includes(r.room_id));
    const roomIds = rooms.map((r) => r.room_id);

    const [studentBusy, interviewerBusy, roomBusy] = await Promise.all([
        repo.busyForStudent(application.student_id, from, to, o, conn),
        repo.busyForInterviewer(interviewer.interviewer_id, from, to, o, conn),
        repo.busyForRooms(roomIds, from, to, o, conn)
    ]);
    const sBusy = [...studentBusy, ...overlayList(options.overlay, "student", application.student_id)];
    const iBusy = [...interviewerBusy, ...overlayList(options.overlay, "interviewer", interviewer.interviewer_id)];

    const candidates = [];
    for (const w of windows) {
        const people = iv.intersectGaps(iv.freeGaps(sBusy, w.start, w.end), iv.freeGaps(iBusy, w.start, w.end));
        if (people.length === 0) continue;
        for (const r of rooms) {
            const rBusy = [...roomBusy.get(r.room_id), ...overlayList(options.overlay, "room", r.room_id)];
            const common = iv.intersectGaps(people, iv.freeGaps(rBusy, w.start, w.end));
            for (const gap of common) {
                for (const t of iv.gridStarts(gap, durMs, stepMs)) {
                    // When rescheduling, never suggest the slot the interview already occupies.
                    if (options.excludeScheduleId && r.room_id === req.room_id && t === req.startMs) continue;
                    const shift = Math.abs(t - req.startMs) / MIN;
                    const sameRoom = r.room_id === req.room_id;
                    const sameType = (r.room_type || null) === (room.room_type || null);
                    candidates.push({
                        score: shift + (sameRoom ? 0 : cfg.ROOM_CHANGE_PENALTY) + (sameRoom || sameType ? 0 : cfg.ROOM_TYPE_PENALTY),
                        startMs: t, room: r, sameRoom, shift,
                        sameDay: w.day === firstDay
                    });
                }
            }
        }
    }

    const ranked = iv.mergeSort(
        candidates,
        (a, b) => a.score - b.score || a.startMs - b.startMs || a.room.room_id - b.room.room_id
    );

    const picked = [];
    const perStart = new Map();
    for (const c of ranked) {
        const n = perStart.get(c.startMs) || 0;
        if (n >= cfg.MAX_PER_START) continue;
        perStart.set(c.startMs, n + 1);
        picked.push(c);
        if (picked.length >= cfg.MAX_SUGGESTIONS) break;
    }

    return picked.map((c, i) => {
        const signed = (c.startMs - req.startMs) / MIN;
        const when = c.shift === 0 ? "same time" : c.sameDay
            ? `${Math.abs(signed)} min ${signed < 0 ? "earlier" : "later"} the same day`
            : `on ${iv.formatDateTime(c.startMs).slice(0, 10)}`;
        return {
            rank: i + 1,
            room_id: c.room.room_id,
            room_name: c.room.room_name,
            start_time: iv.formatDateTime(c.startMs),
            end_time: iv.formatDateTime(c.startMs + durMs),
            same_room: c.sameRoom,
            same_day: c.sameDay,
            shift_minutes: signed,
            score: c.score,
            reason: `${c.sameRoom ? "Same room" : `Different room (${c.room.room_name})`}, ${when}`
        };
    });
}

async function recommendAlternatives(request, options = {}, conn = E2.pool) {
    const ctx = await buildContext(request, options, conn);
    return recommendWithContext(ctx, options, conn);
}

// ---------------------------------------------------------------------------
// 3. Check + recommend in one call (what the scheduling screen uses)
// ---------------------------------------------------------------------------
async function evaluateRequest(request, options = {}, conn = E2.pool) {
    const ctx = await buildContext(request, options, conn);
    const result = await checkWithContext(ctx, options, conn);
    result.alternatives = result.available || options.includeAlternatives === false
        ? [] : await recommendWithContext(ctx, options, conn);
    return result;
}

// ---------------------------------------------------------------------------
// 4. Multiple requests at once
// ---------------------------------------------------------------------------
// Requests are handled first-come-first-served in the order given. Each accepted request is
// added to an in-memory overlay, so later requests are checked against the database AND the
// earlier requests of the same batch (two requests for the same interviewer at the same time
// cannot both be accepted). Nothing is written to the database.
// Time: m requests, each O(log n + k) per resource plus the overlay scan O(m) -> O(m^2) worst case,
// which is fine for officer-sized batches (dozens), plus alternatives only for the rejected ones.
async function evaluateBatch(requests, options = {}, conn = E2.pool) {
    if (!Array.isArray(requests) || requests.length === 0) throw new ValidationError("requests must be a non-empty array");
    if (requests.length > 100) throw new ValidationError("A batch can contain at most 100 requests");

    const overlay = options.overlay || newOverlay();
    const results = [];
    for (let i = 0; i < requests.length; i++) {
        try {
            const ctx = await buildContext(requests[i], options, conn);
            const res = await checkWithContext(ctx, { ...options, overlay }, conn);
            if (res.available) {
                const iv0 = { start: ctx.req.startMs, end: ctx.req.endMs, scheduleId: null, label: `request #${i + 1} in this batch` };
                for (const [kind, id] of [["student", ctx.application.student_id], ["interviewer", ctx.interviewer.interviewer_id], ["room", ctx.room.room_id]]) {
                    if (!overlay[kind].has(id)) overlay[kind].set(id, []);
                    overlay[kind].get(id).push(iv0);
                }
                res.alternatives = [];
            } else {
                res.alternatives = options.includeAlternatives === false ? [] : await recommendWithContext(ctx, { ...options, overlay }, conn);
            }
            results.push({ index: i, status: res.available ? "accepted" : "conflict", ...res });
        } catch (err) {
            if (err instanceof ValidationError || err instanceof NotFoundError) {
                results.push({ index: i, status: "invalid", available: false, error: err.message, conflicts: [], problems: [], alternatives: [] });
            } else throw err;
        }
    }
    return {
        results,
        summary: {
            total: results.length,
            accepted: results.filter((r) => r.status === "accepted").length,
            conflicts: results.filter((r) => r.status === "conflict").length,
            invalid: results.filter((r) => r.status === "invalid").length
        }
    };
}

// ---------------------------------------------------------------------------
// 5. Reschedule support: suggest and STORE alternatives for an existing schedule
// ---------------------------------------------------------------------------
// The schedule is excluded from its own conflict check. Suggestions are saved with E2
// (alternativeslots) so the officer can see them later, replacing older "Suggested" rows.
async function recommendForSchedule(scheduleId, options = {}, conn = E2.pool) {
    const s = await E2.schedules.getById(scheduleId, conn);
    const request = {
        application_id: s.application_id, interviewer_id: s.interviewer_id, room_id: s.room_id,
        start_time: s.start_time, end_time: s.end_time
    };
    const opts = {
        ...options, excludeScheduleId: s.schedule_id, trimToNow: true,
        settings: { ...(options.settings || {}), ALLOW_PAST: true, ENFORCE_WORKING_HOURS: false }
    };
    const ctx = await buildContext(request, opts, conn);
    const slots = await recommendWithContext(ctx, opts, conn);
    const saved = await E2.alternativeSlots.replaceSuggestions(s.schedule_id, slots.map((x) => ({
        suggested_room_id: x.room_id, suggested_start_time: x.start_time, suggested_end_time: x.end_time
    })));
    return slots.map((x, i) => ({ ...x, alternative_id: saved[i].alternative_id }));
}

module.exports = {
    checkAvailability, recommendAlternatives, evaluateRequest, evaluateBatch, recommendForSchedule,
    validateRequest, newOverlay
};
