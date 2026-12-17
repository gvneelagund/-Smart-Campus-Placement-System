
const pool = require("./pool");
const { createRepository } = require("./baseRepository");
const { withTransaction } = require("./transaction");
const { ALT_STATUS } = require("./constants");
const { validateId, validateInput } = require("./validators");
const {
    ValidationError,
    NotFoundError
} = require("./errors");

// E1 stores and retrieves alternative slots.
// E2 generates and ranks the recommendations.
// E3 handles safe booking when a recommendation is accepted.

const repo = createRepository({
    table: "alternativeslots",
    pk: "alternative_id",

    fields: {
        schedule_id: {
            type: "int",
            required: true,
            min: 1
        },
        suggested_room_id: {
            type: "int",
            required: true,
            min: 1
        },
        suggested_start_time: {
            type: "datetime",
            required: true
        },
        suggested_end_time: {
            type: "datetime",
            required: true
        },
        recommendation_status: {
            type: "enum",
            values: ALT_STATUS
        }
    },

    columns: [
        "alternative_id",
        "schedule_id",
        "suggested_room_id",
        "suggested_start_time",
        "suggested_end_time",
        "recommendation_status",
        "created_at"
    ],

    immutable: ["schedule_id"],

    filterFields: [
        "schedule_id",
        "recommendation_status"
    ],

    defaultSort: "suggested_start_time",

    crossValidate(record) {
        if (
            record.suggested_start_time &&
            record.suggested_end_time &&
            !(record.suggested_end_time > record.suggested_start_time)
        ) {
            throw new ValidationError(
                "suggested_end_time must be after suggested_start_time"
            );
        }
    }
});


// Get all alternative slots belonging to a schedule.

// Get all alternative slots belonging to a schedule.
// Return them in the order in which they were inserted (ranked recommendation order).
repo.listBySchedule = async (scheduleId, conn = pool) => {
    const sid = validateId(scheduleId, "schedule_id");

    const [rows] = await conn.execute(
        `SELECT
            alt.alternative_id,
            alt.schedule_id,
            alt.suggested_room_id,
            r.room_name,
            r.location AS room_location,
            alt.suggested_start_time,
            alt.suggested_end_time,
            alt.recommendation_status,
            alt.created_at
         FROM alternativeslots alt
         INNER JOIN rooms r
            ON r.room_id = alt.suggested_room_id
         WHERE alt.schedule_id = ?
         ORDER BY alt.alternative_id ASC`,
        [sid]
    );

    return rows;
};



// Replace all recommendations that are still Suggested.
// Existing Accepted or Rejected recommendations are preserved.
// All inserts and deletes happen in one transaction.
//
// Example:
// [
//   {
//     suggested_room_id: 2,
//     suggested_start_time: "2026-12-01 10:00",
//     suggested_end_time: "2026-12-01 11:00"
//   }
// ]

repo.replaceSuggestions = async (scheduleId, slots) => {
    const sid = validateId(scheduleId, "schedule_id");

    if (!Array.isArray(slots)) {
        throw new ValidationError(
            "Alternative slots must be provided as an array"
        );
    }

    // Prevent unnecessarily large recommendation batches.
    if (slots.length > 100) {
        throw new ValidationError(
            "A maximum of 100 alternative slots can be saved at once"
        );
    }

    // Validate all slots before opening the transaction.
    const validatedSlots = slots.map((slot, index) => {
        try {
            const clean = validateInput(
                {
                    suggested_room_id: {
                        type: "int",
                        required: true,
                        min: 1
                    },
                    suggested_start_time: {
                        type: "datetime",
                        required: true
                    },
                    suggested_end_time: {
                        type: "datetime",
                        required: true
                    }
                },
                slot
            );

            if (
                clean.suggested_end_time <=
                clean.suggested_start_time
            ) {
                throw new ValidationError(
                    "Suggested end time must be after start time"
                );
            }

            return clean;

        } catch (err) {
            throw new ValidationError(
                `Invalid alternative slot at position ${index + 1}: ${err.message}`
            );
        }
    });

    return withTransaction(async (conn) => {

        // Verify that the original schedule exists.
        const [scheduleRows] = await conn.execute(
            `SELECT schedule_id
             FROM schedules
             WHERE schedule_id = ?
             FOR UPDATE`,
            [sid]
        );

        if (scheduleRows.length === 0) {
            throw new NotFoundError("Schedule not found");
        }

        // Delete only recommendations that have not been accepted or rejected.
        await conn.execute(
            `DELETE FROM alternativeslots
             WHERE schedule_id = ?
               AND recommendation_status = 'Suggested'`,
            [sid]
        );

        const saved = [];

        // Insert the new recommendations in their supplied order.
        for (const slot of validatedSlots) {
            const record = await repo.create(
                {
                    ...slot,
                    schedule_id: sid,
                    recommendation_status: "Suggested"
                },
                conn
            );

            saved.push(record);
        }

        return saved;
    });
};


// Update recommendation status.
// Examples: Accepted, Rejected, Expired.
repo.setStatus = async (id, status, conn = pool) => {
    return repo.update(
        id,
        { recommendation_status: status },
        conn
    );
};


module.exports = repo;
