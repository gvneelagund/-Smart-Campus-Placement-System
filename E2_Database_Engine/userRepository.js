
const bcrypt = require("bcrypt");
const pool = require("./pool");
const { createRepository } = require("./baseRepository");
const { ROLES, USER_STATUS } = require("./constants");

const {
    validateInput,
    validatePassword,
    validateId
} = require("./validators");

const {
    ValidationError,
    NotFoundError,
    ConflictError,
    mapDbError
} = require("./errors");

const BCRYPT_ROUNDS = 10;


// Profile link required for each role.
const LINK_FOR_ROLE = Object.freeze({
    Student: "student_id",
    Recruiter: "company_id",
    Interviewer: "interviewer_id"
});

const PROFILE_COLUMNS = [
    "student_id",
    "company_id",
    "interviewer_id"
];


// Validate role and profile relationships.
// Pending Student accounts are allowed only through the
// dedicated createPendingStudentAccount() method.
function validateRoleLinks(record, allowPendingStudent = false) {
    const requiredLink = LINK_FOR_ROLE[record.role];

    for (const column of PROFILE_COLUMNS) {

        if (column === requiredLink) {

            if (
                record.role === "Student" &&
                allowPendingStudent &&
                (record[column] === undefined || record[column] === null)
            ) {
                continue;
            }

            if (!record[column]) {
                throw new ValidationError(
                    `${column} is required for role ${record.role}`
                );
            }

        } else if (
            record[column] !== undefined &&
            record[column] !== null
        ) {
            throw new ValidationError(
                `${column} is not allowed for role ${record.role}`
            );
        }
    }
}


// Repository configuration.
const repo = createRepository({
    table: "users",
    pk: "user_id",

    fields: {
        username: {
            type: "string",
            required: true,
            max: 100
        },

        email: {
            type: "email",
            required: true,
            max: 100
        },

        role: {
            type: "enum",
            values: ROLES,
            required: true
        },

        status: {
            type: "enum",
            values: USER_STATUS
        },

        student_id: {
            type: "int",
            min: 1
        },

        company_id: {
            type: "int",
            min: 1
        },

        interviewer_id: {
            type: "int",
            min: 1
        }
    },

    columns: [
        "user_id",
        "username",
        "email",
        "role",
        "status",
        "student_id",
        "company_id",
        "interviewer_id",
        "created_at"
    ],

    // Profile links cannot be changed through generic update.
    immutable: [
        "student_id",
        "company_id",
        "interviewer_id"
    ],

    searchFields: ["username", "email"],

    filterFields: ["role", "status"],

    defaultSort: "username",

    crossValidate: validateRoleLinks
});


// Prevent account creation without password hashing.
repo.create = async () => {
    throw new ValidationError(
        "Use createWithPassword() to create a user account"
    );
};


// Create a user account with a securely hashed password.
// By default, all role/profile links are strictly validated.
repo.createWithPassword = async (
    data,
    password,
    conn = pool,
    options = {}
) => {
    validatePassword(password);

    const clean = validateInput(repo.config.fields, data);

    validateRoleLinks(
        clean,
        options.allowPendingStudent === true
    );

    const hash = await bcrypt.hash(
        password,
        BCRYPT_ROUNDS
    );

    const cols = [...Object.keys(clean), "password_hash"];

    const values = [
        ...Object.values(clean),
        hash
    ];

    try {
        const [result] = await conn.execute(
            `INSERT INTO users
                (${cols.map(c => `\`${c}\``).join(", ")})
             VALUES (${cols.map(() => "?").join(", ")})`,
            values
        );

        // getById never returns password_hash.
        return await repo.getById(result.insertId, conn);

    } catch (err) {
        throw mapDbError(err);
    }
};


// Create a pending Student login account.
// A student profile will be attached after profile completion.
repo.createPendingStudentAccount = async (
    email,
    password,
    conn = pool
) => {
    const clean = validateInput(
        {
            email: {
                type: "email",
                required: true,
                max: 100
            }
        },
        { email }
    );

    return repo.createWithPassword(
        {
            username: clean.email,
            email: clean.email,
            role: "Student"
        },
        password,
        conn,
        {
            allowPendingStudent: true
        }
    );
};


// Attach a completed student profile to a pending Student account.
repo.attachStudentProfile = async (
    userId,
    studentId,
    conn = pool
) => {
    const safeUserId = validateId(userId, "user_id");
    const safeStudentId = validateId(studentId, "student_id");

    const [rows] = await conn.execute(
        `SELECT user_id, role, student_id
         FROM users
         WHERE user_id = ?
         FOR UPDATE`,
        [safeUserId]
    );

    const user = rows[0];

    if (!user) {
        throw new NotFoundError("User account not found");
    }

    if (user.role !== "Student") {
        throw new ValidationError(
            "Only Student accounts can receive a student profile"
        );
    }

    if (user.student_id !== null) {
        throw new ConflictError(
            "Student profile has already been completed"
        );
    }

    const [result] = await conn.execute(
        `UPDATE users
         SET student_id = ?
         WHERE user_id = ?
           AND role = 'Student'
           AND student_id IS NULL`,
        [safeStudentId, safeUserId]
    );

    if (result.affectedRows !== 1) {
        throw new ConflictError(
            "Student profile could not be attached. Please try again."
        );
    }

    return repo.getById(safeUserId, conn);
};


// Find a user for login.
// WARNING: This method returns password_hash.
// Never send its result directly to the frontend.
repo.findForLogin = async (
    usernameOrEmail,
    conn = pool
) => {
    if (
        typeof usernameOrEmail !== "string" ||
        !usernameOrEmail.trim()
    ) {
        return null;
    }

    const value = usernameOrEmail.trim();

    const [rows] = await conn.execute(
        `SELECT
            user_id,
            username,
            email,
            role,
            status,
            student_id,
            company_id,
            interviewer_id,
            password_hash
         FROM users
         WHERE username = ? OR email = ?
         LIMIT 1`,
        [value, value.toLowerCase()]
    );

    return rows[0] || null;
};


// Dummy hash helps avoid a quick return for unknown usernames.
const DUMMY_HASH = bcrypt.hashSync(
    "dummy-password-1",
    BCRYPT_ROUNDS
);


// Verify a password.
// Login code must separately check whether the account is Active.
repo.verifyPassword = async (userRow, password) => {
    const storedHash = userRow
        ? userRow.password_hash
        : DUMMY_HASH;

    const ok = await bcrypt.compare(
        typeof password === "string" ? password : "",
        storedHash
    );

    return Boolean(userRow) && ok;
};


// Change an existing user's password.
repo.changePassword = async (
    userId,
    newPassword,
    conn = pool
) => {
    validatePassword(newPassword);

    const safeId = validateId(userId, "user_id");

    const hash = await bcrypt.hash(
        newPassword,
        BCRYPT_ROUNDS
    );

    const [result] = await conn.execute(
        `UPDATE users
         SET password_hash = ?
         WHERE user_id = ?`,
        [hash, safeId]
    );

    if (result.affectedRows === 0) {
        throw new NotFoundError("User not found");
    }

    return { changed: true };
};


module.exports = repo;
