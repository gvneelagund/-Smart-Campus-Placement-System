
const pool = require("./pool");
const { createRepository } = require("./baseRepository");
const { JOB_STATUS } = require("./constants");
const { validateId } = require("./validators");
const { ValidationError } = require("./errors");

// Reusable CRUD operations for the jobs table.
const repo = createRepository({
    table: "jobs",
    pk: "job_id",

    fields: {
        company_id: {
            type: "int",
            required: true,
            min: 1
        },
        job_title: {
            type: "string",
            required: true,
            max: 150
        },
        description: {
            type: "text"
        },
        eligibility_criteria: {
            type: "text"
        },
        minimum_cgpa: {
            type: "decimal",
            min: 0,
            max: 10
        },
        application_deadline: {
            type: "date"
        },
        status: {
            type: "enum",
            values: JOB_STATUS
        }
    },

    columns: [
        "job_id",
        "company_id",
        "job_title",
        "description",
        "eligibility_criteria",
        "minimum_cgpa",
        "application_deadline",
        "status"
    ],

    // A job cannot be transferred to another company after creation.
    immutable: ["company_id"],

    searchFields: ["job_title", "description"],

    filterFields: ["company_id", "status"],

    defaultSort: "job_id"
});


// Return open jobs belonging to active companies.
// Jobs with expired application deadlines are excluded.
repo.listOpen = async (conn = pool) => {
    const [rows] = await conn.execute(
        `SELECT
            j.job_id,
            j.job_title,
            j.description,
            j.eligibility_criteria,
            j.minimum_cgpa,
            j.application_deadline,
            j.status,
            c.company_id,
            c.company_name
         FROM jobs j
         INNER JOIN companies c
            ON c.company_id = j.company_id
         WHERE j.status = 'Open'
           AND c.status = 'Active'
           AND (
                j.application_deadline IS NULL
                OR j.application_deadline >= CURDATE()
           )
         ORDER BY
            j.application_deadline IS NULL,
            j.application_deadline ASC,
            j.job_id ASC`
    );

    return rows;
};


// Return all jobs belonging to a particular company.
repo.listByCompany = async (companyId, conn = pool) => {
    const safeCompanyId = validateId(companyId, "company_id");

    const [rows] = await conn.execute(
        `SELECT
            job_id,
            company_id,
            job_title,
            description,
            eligibility_criteria,
            minimum_cgpa,
            application_deadline,
            status
         FROM jobs
         WHERE company_id = ?
         ORDER BY job_id DESC`,
        [safeCompanyId]
    );

    return rows;
};


// Check whether a job exists and belongs to an active company.
repo.isOpenForApplications = async (jobId, conn = pool) => {
    const safeJobId = validateId(jobId, "job_id");

    const [rows] = await conn.execute(
        `SELECT j.job_id
         FROM jobs j
         INNER JOIN companies c
            ON c.company_id = j.company_id
         WHERE j.job_id = ?
           AND j.status = 'Open'
           AND c.status = 'Active'
           AND (
                j.application_deadline IS NULL
                OR j.application_deadline >= CURDATE()
           )
         LIMIT 1`,
        [safeJobId]
    );

    return rows.length > 0;
};


module.exports = repo;
