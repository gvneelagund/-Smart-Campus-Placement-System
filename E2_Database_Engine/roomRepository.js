
const pool = require("./pool");
const { createRepository } = require("./baseRepository");
const { ROOM_STATUS } = require("./constants");
const { validateId } = require("./validators");

const repo = createRepository({
    table: "rooms",
    pk: "room_id",

    fields: {
        room_name: {
            type: "string",
            required: true,
            max: 100
        },
        location: {
            type: "string",
            max: 150
        },
        capacity: {
            type: "int",
            min: 1,
            max: 100000
        },
        room_type: {
            type: "string",
            max: 50
        },
        status: {
            type: "enum",
            values: ROOM_STATUS
        }
    },

    columns: [
        "room_id",
        "room_name",
        "location",
        "capacity",
        "room_type",
        "status"
    ],

    searchFields: ["room_name", "location", "room_type"],

    filterFields: ["status", "room_type"],

    defaultSort: "room_name"
});


// Get all rooms whose administrative status is Available.
// E2 uses these rooms as candidates for scheduling.
repo.listAvailable = async (conn = pool) => {
    const [rows] = await conn.execute(
        `SELECT
            room_id,
            room_name,
            location,
            capacity,
            room_type
         FROM rooms
         WHERE status = 'Available'
         ORDER BY room_id ASC`
    );

    return rows;
};


// Get one room only if its administrative status is Available.
repo.getAvailableById = async (id, conn = pool) => {
    const safeId = validateId(id, "room_id");

    const [rows] = await conn.execute(
        `SELECT
            room_id,
            room_name,
            location,
            capacity,
            room_type,
            status
         FROM rooms
         WHERE room_id = ?
           AND status = 'Available'
         LIMIT 1`,
        [safeId]
    );

    return rows.length > 0 ? rows[0] : null;
};


module.exports = repo;
