
const pool = require("./pool");
const { createRepository } = require("./baseRepository");
const { ACTIVE_INACTIVE } = require("./constants");
const { validateId } = require("./validators");

const repo = createRepository({
    table: "interviewers",
    pk: "interviewer_id",

    fields: {
        name: {
            type: "string",
            required: true,
            max: 100
        },
        email: {
            type: "email",
            required: true,
            max: 100
        },
        department: {
            type: "string",
            max: 100
        },
        phone: {
            type: "phone"
        },
        status: {
            type: "enum",
            values: ACTIVE_INACTIVE
        }
    },

    columns: [
        "interviewer_id",
        "name",
        "email",
        "department",
        "phone",
        "status"
    ],

    searchFields: ["name", "email", "department"],

    filterFields: ["status", "department"],

    defaultSort: "name"
});


// Get all active interviewers.
// E2 uses this list when searching for available interviewers.
repo.listActive = async (conn = pool) => {
    const [rows] = await conn.execute(
        `SELECT
            interviewer_id,
            name,
            email,
            department
         FROM interviewers
         WHERE status = 'Active'
         ORDER BY interviewer_id ASC`
    );

    return rows;
};


// Get one interviewer only if their status is Active.
repo.getActiveById = async (id, conn = pool) => {
    const safeId = validateId(id, "interviewer_id");

    const [rows] = await conn.execute(
        `SELECT
            interviewer_id,
            name,
            email,
            department,
            phone,
            status
         FROM interviewers
         WHERE interviewer_id = ?
           AND status = 'Active'
         LIMIT 1`,
        [safeId]
    );

    return rows.length > 0 ? rows[0] : null;
};


module.exports = repo;
