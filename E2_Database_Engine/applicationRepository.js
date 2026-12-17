
const pool = require("./pool");
const { createRepository } = require("./baseRepository");
const { withTransaction } = require("./transaction");
const { APPLICATION_STATUS } = require("./constants");
const { validateId, validateInput } = require("./validators");
const {
    ValidationError,
    NotFoundError,
    ConflictError
} = require("./errors");

// Reusable CRUD operations for the applications table.
const repo = createRepository({
    table: "applications",
    pk: "application_id",

    fields: {
        student_id: {
            type: "int",
            required: true,
            min: 1
        },
        job_id: {
            type: "int",
            required: true,
            min: 1
        },
        application_date: {
            type: "date",
            required: true
        },
        status: {
            type: "enum",
            values: APPLICATION_STATUS
        },
        resume_path: {
            type: "string",
            max: 255
        }
    },

    columns: [
        "application_id",
        "student_id",
        "job_id",
        "application_date",
        "status",
        "resume_path"
    ],

    // Student and job cannot be changed after application creation.
    immutable: ["student_id", "job_id"],

    filterFields: ["student_id", "job_id", "status"],

    defaultSort: "application_id"
});


// Student applies for a job.
// Checks student, job status, company status, deadline and CGPA.
// Uses a transaction to protect the application process.
repo.apply = async function apply(input = {}) {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
        throw new ValidationError("Application data must be an object");
    }

    const sid = validateId(input.student_id, "student_id");
    const jid = validateId(input.job_id, "job_id");

    // Validate optional resume path.
    const resumeData = validateInput(
        {
            resume_path: {
                type: "string",
                max: 255
            }
        },
        input.resume_path === undefined
            ? {}
            : { resume_path: input.resume_path }
    );

    const resume = resumeData.resume_path ?? null;

    try {
        return await withTransaction(async (conn) => {

            // 1. Lock and verify the student.
            const [[student]] = await conn.execute(
                `SELECT student_id, cgpa
                 FROM students
                 WHERE student_id = ?
                 FOR UPDATE`,
                [sid]
            );

            if (!student) {
                throw new NotFoundError("Student not found");
            }

            // 2. Lock and verify the job and its company.
            const [[job]] = await conn.execute(
                `SELECT
                    j.job_id,
                    j.status,
                    j.minimum_cgpa,
                    j.application_deadline,
                    c.status AS company_status
                 FROM jobs j
                 INNER JOIN companies c
                    ON c.company_id = j.company_id
                 WHERE j.job_id = ?
                 FOR UPDATE`,
                [jid]
            );

            if (!job) {
                throw new NotFoundError("Job not found");
            }

            // 3. Check job and company status.
            if (
                job.status !== "Open" ||
                job.company_status !== "Active"
            ) {
                throw new ValidationError(
                    "This job is not open for applications"
                );
            }

            // 4. Check application deadline.
            if (
                job.application_deadline !== null &&
                String(job.application_deadline).slice(0, 10) <
                    new Date().toISOString().slice(0, 10)
            ) {
                throw new ValidationError(
                    "The application deadline has passed"
                );
            }

            // 5. Check minimum CGPA eligibility.
            if (
                job.minimum_cgpa !== null &&
                (
                    student.cgpa === null ||
                    Number(student.cgpa) < Number(job.minimum_cgpa)
                )
            ) {
                throw new ValidationError(
                    `Minimum CGPA for this job is ${job.minimum_cgpa}`
                );
            }

            // 6. Check for an existing application.
            const [existing] = await conn.execute(
                `SELECT application_id
                 FROM applications
                 WHERE student_id = ? AND job_id = ?`,
                [sid, jid]
            );

            if (existing.length > 0) {
                throw new ConflictError(
                    "You have already applied for this job",
                    "ALREADY_APPLIED"
                );
            }

            // 7. Insert the application.
            const [result] = await conn.execute(
                `INSERT INTO applications
                    (student_id, job_id, application_date, status, resume_path)
                 VALUES (?, ?, CURDATE(), 'Applied', ?)`,
                [sid, jid, resume]
            );

            // 8. Return the newly created application.
            return await repo.getById(result.insertId, conn);
        });

    } catch (err) {
        // The UNIQUE(student_id, job_id) constraint is the final
        // protection against simultaneous duplicate applications.
        if (err.code === "DUPLICATE") {
            throw new ConflictError(
                "You have already applied for this job",
                "ALREADY_APPLIED"
            );
        }

        throw err;
    }
};


// Get all applications submitted by one student.
// Includes job and company information.
repo.listByStudent = async (studentId, conn = pool) => {
    const sid = validateId(studentId, "student_id");

    const [rows] = await conn.execute(
        `SELECT
            a.application_id,
            a.application_date,
            a.status,
            a.resume_path,
            j.job_id,
            j.job_title,
            c.company_id,
            c.company_name
         FROM applications a
         INNER JOIN jobs j
            ON j.job_id = a.job_id
         INNER JOIN companies c
            ON c.company_id = j.company_id
         WHERE a.student_id = ?
         ORDER BY a.application_id DESC`,
        [sid]
    );

    return rows;
};


// Get all applicants for a particular job.
// Recruiters can see relevant student details,
// but no password information is returned.
repo.listByJob = async (jobId, conn = pool) => {
    const jid = validateId(jobId, "job_id");

    const [rows] = await conn.execute(
        `SELECT
            a.application_id,
            a.application_date,
            a.status,
            a.resume_path,
            s.student_id,
            s.name,
            s.email,
            s.department,
            s.semester,
            s.cgpa
         FROM applications a
         INNER JOIN students s
            ON s.student_id = a.student_id
         WHERE a.job_id = ?
         ORDER BY a.application_id ASC`,
        [jid]
    );

    return rows;
};


// Change application status.
// Examples: Shortlisted, Rejected, Selected, Withdrawn.
repo.setStatus = async (id, status, conn = pool) => {
    return repo.update(id, { status }, conn);
};


module.exports = repo;
