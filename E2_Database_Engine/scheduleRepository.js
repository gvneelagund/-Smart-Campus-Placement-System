
const pool = require("./pool");
const { createRepository } = require("./baseRepository");
const {
    SCHEDULE_STATUS,
    SCHEDULE_RESULT,
    INTERVIEW_TYPES
} = require("./constants");
const { validateId, validateInput } = require("./validators");
const {
    ValidationError,
    NotFoundError
} = require("./errors");

// E1 manages schedule data.
// E2 detects scheduling conflicts.
// E3 performs safe booking with transactions and locks.
//
// Do not use the generic create() directly from a booking route.
// E3 must call it after checking and locking availability.

const repo = createRepository({
    table: "schedules",
    pk: "schedule_id",

    fields: {
        application_id: {
            type: "int",
            required: true,
            min: 1
        },
        interviewer_id: {
            type: "int",
            required: true,
            min: 1
        },
        room_id: {
            type: "int",
            required: true,
            min: 1
        },
        start_time: {
            type: "datetime",
            required: true
        },
        end_time: {
            type: "datetime",
            required: true
        },
        interview_type: {
            type: "enum",
            values: INTERVIEW_TYPES
        },
        status: {
            type: "enum",
            values: SCHEDULE_STATUS
        },
        created_by: {
            type: "int",
            min: 1
        },
        result: {
            type: "enum",
            values: SCHEDULE_RESULT
        },
        rating: {
            type: "int",
            min: 1,
            max: 5
        },
        feedback: {
            type: "text",
            max: 5000
        }
    },

    columns: [
        "schedule_id",
        "application_id",
        "interviewer_id",
        "room_id",
        "start_time",
        "end_time",
        "interview_type",
        "status",
        "created_by",
        "created_at",
        "result",
        "rating",
        "feedback"
    ],

    // These fields cannot be changed after schedule creation.
    immutable: [
        "application_id",
        "created_by",
        "created_at"
    ],

    filterFields: [
        "interviewer_id",
        "room_id",
        "status",
        "application_id"
    ],

    defaultSort: "start_time",

    // Validate that the end time is after the start time.
    crossValidate(record) {
        if (
            record.start_time &&
            record.end_time &&
            !(record.end_time > record.start_time)
        ) {
            throw new ValidationError(
                "end_time must be after start_time"
            );
        }
    }
});


// Common JOIN query for detailed schedule information.
const JOINED = `
    SELECT
        sc.schedule_id,
        sc.application_id,
        sc.interviewer_id,
        sc.room_id,
        sc.start_time,
        sc.end_time,
        sc.interview_type,
        sc.status,
        sc.result,
        sc.rating,
        sc.feedback,

        st.student_id,
        st.name AS student_name,
        st.email AS student_email,

        j.job_id,
        j.job_title,

        c.company_id,
        c.company_name,

        iv.name AS interviewer_name,

        r.room_name,
        r.location AS room_location

    FROM schedules sc

    INNER JOIN applications a
        ON a.application_id = sc.application_id

    INNER JOIN students st
        ON st.student_id = a.student_id

    INNER JOIN jobs j
        ON j.job_id = a.job_id

    INNER JOIN companies c
        ON c.company_id = j.company_id

    INNER JOIN interviewers iv
        ON iv.interviewer_id = sc.interviewer_id

    INNER JOIN rooms r
        ON r.room_id = sc.room_id
`;


// Get detailed schedules with optional filters.
//
// Supported filters:
// studentId, interviewerId, companyId,
// status, from, to
//
// from = inclusive start-time boundary
// to   = exclusive start-time boundary

repo.listDetailed = async (filter = {}, conn = pool) => {
    if (
        filter === null ||
        typeof filter !== "object" ||
        Array.isArray(filter)
    ) {
        throw new ValidationError(
            "Schedule filters must be an object"
        );
    }

    const where = [];
    const params = [];

    // Filter by student.
    if (
        filter.studentId !== undefined &&
        filter.studentId !== null &&
        filter.studentId !== ""
    ) {
        where.push("st.student_id = ?");
        params.push(
            validateId(filter.studentId, "studentId")
        );
    }

    // Filter by interviewer.
    if (
        filter.interviewerId !== undefined &&
        filter.interviewerId !== null &&
        filter.interviewerId !== ""
    ) {
        where.push("sc.interviewer_id = ?");
        params.push(
            validateId(filter.interviewerId, "interviewerId")
        );
    }

    // Filter by company.
    if (
        filter.companyId !== undefined &&
        filter.companyId !== null &&
        filter.companyId !== ""
    ) {
        where.push("c.company_id = ?");
        params.push(
            validateId(filter.companyId, "companyId")
        );
    }

    // Filter by schedule status.
    if (
        filter.status !== undefined &&
        filter.status !== null &&
        filter.status !== ""
    ) {
        if (!SCHEDULE_STATUS.includes(filter.status)) {
            throw new ValidationError(
                "Unknown schedule status filter"
            );
        }

        where.push("sc.status = ?");
        params.push(filter.status);
    }

    // Filter schedules starting on or after this datetime.
    if (
        filter.from !== undefined &&
        filter.from !== null &&
        filter.from !== ""
    ) {
        const from = validateInput(
            { value: { type: "datetime" } },
            { value: filter.from }
        ).value;

        where.push("sc.start_time >= ?");
        params.push(from);
    }

    // Filter schedules starting before this datetime.
    if (
        filter.to !== undefined &&
        filter.to !== null &&
        filter.to !== ""
    ) {
        const to = validateInput(
            { value: { type: "datetime" } },
            { value: filter.to }
        ).value;

        where.push("sc.start_time < ?");
        params.push(to);
    }

    // Reject an invalid date range.
    if (
        filter.from &&
        filter.to &&
        params.length >= 2
    ) {
        const fromValue = validateInput(
            { value: { type: "datetime" } },
            { value: filter.from }
        ).value;

        const toValue = validateInput(
            { value: { type: "datetime" } },
            { value: filter.to }
        ).value;

        if (toValue <= fromValue) {
            throw new ValidationError(
                "The 'to' datetime must be after the 'from' datetime"
            );
        }
    }

    const whereSql = where.length
        ? `WHERE ${where.join(" AND ")}`
        : "";

    const [rows] = await conn.execute(
        `${JOINED}
         ${whereSql}
         ORDER BY sc.start_time ASC
         LIMIT 500`,
        params
    );

    return rows;
};


// Get one schedule with complete related details.
repo.getDetailed = async (id, conn = pool) => {
    const safeId = validateId(id, "schedule_id");

    const [rows] = await conn.execute(
        `${JOINED}
         WHERE sc.schedule_id = ?`,
        [safeId]
    );

    if (rows.length === 0) {
        throw new NotFoundError("Schedule not found");
    }

    return rows[0];
};


// Change schedule status.
// Examples: Confirmed, Rejected, Cancelled, Completed, No Show.
repo.setStatus = async (id, status, conn = pool) => {
    return repo.update(id, { status }, conn);
};


// Save interview result and feedback.
// The schedule is marked Completed in the same update.
repo.submitFeedback = async (
    id,
    input = {},
    conn = pool
) => {
    if (
        input === null ||
        typeof input !== "object" ||
        Array.isArray(input)
    ) {
        throw new ValidationError(
            "Feedback data must be an object"
        );
    }

    const clean = validateInput(
        {
            result: {
                type: "enum",
                values: SCHEDULE_RESULT,
                required: true
            },
            rating: {
                type: "int",
                min: 1,
                max: 5
            },
            feedback: {
                type: "text",
                max: 5000
            }
        },
        input
    );

    // A feedback submission must include an interview result.
    return repo.update(
        id,
        {
            ...clean,
            status: "Completed"
        },
        conn
    );
};


module.exports = repo;
