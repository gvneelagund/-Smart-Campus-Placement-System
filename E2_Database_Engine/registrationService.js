
const students = require("./studentRepository");
const companies = require("./companyRepository");
const interviewers = require("./interviewerRepository");
const users = require("./userRepository");

const { withTransaction } = require("./transaction");

const {
    validatePassword,
    validateInput,
    validateId
} = require("./validators");

const { ValidationError } = require("./errors");


// Get a username.
// If one is not provided, use the account email.
function pickUsername(data, fallbackEmail) {
    const input = validateInput(
        {
            username: {
                type: "string",
                max: 100
            }
        },
        data
    );

    const username = input.username || fallbackEmail;

    if (!username) {
        throw new ValidationError(
            "A username or valid fallback email is required"
        );
    }

    return username;
}


// Register a student login account using only email and password.
async function registerStudentAccount(email, password) {
    validatePassword(password);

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

    return users.createPendingStudentAccount(
        clean.email,
        password
    );
}


// Complete the profile of an existing Student account.
// The email is always taken from the registered account.
async function completeStudentProfile(userId, profileData) {
    const safeUserId = validateId(userId, "user_id");

    if (
        !profileData ||
        typeof profileData !== "object" ||
        Array.isArray(profileData)
    ) {
        throw new ValidationError(
            "Student profile details must be an object"
        );
    }

    return withTransaction(async (conn) => {

        // Lock the account while completing its profile.
        const [rows] = await conn.execute(
            `SELECT
                user_id,
                email,
                role,
                status,
                student_id
             FROM users
             WHERE user_id = ?
             FOR UPDATE`,
            [safeUserId]
        );

        const account = rows[0];

        if (!account) {
            throw new ValidationError(
                "Student account not found"
            );
        }

        if (account.role !== "Student") {
            throw new ValidationError(
                "Only Student accounts can complete a student profile"
            );
        }

        if (account.status !== "Active") {
            throw new ValidationError(
                "Your account is not active"
            );
        }

        if (account.student_id !== null) {
            throw new ValidationError(
                "Your student profile is already completed"
            );
        }

        // Ignore any email supplied by the profile form.
        // Always use the registered account email.
        const student = await students.create(
            {
                name: profileData.name,
                email: account.email,
                phone: profileData.phone,
                department: profileData.department,
                semester: profileData.semester,
                cgpa: profileData.cgpa
            },
            conn
        );

        // Attach the new student profile to the login account.
        const updatedUser = await users.attachStudentProfile(
            account.user_id,
            student.student_id,
            conn
        );

        return {
            student,
            user: updatedUser
        };
    });
}


// Existing student registration method retained for compatibility.
async function registerStudent(data, password) {
    validatePassword(password);

    return withTransaction(async (conn) => {

        const student = await students.create(data, conn);

        const user = await users.createWithPassword(
            {
                username: pickUsername(data, student.email),
                email: student.email,
                role: "Student",
                student_id: student.student_id
            },
            password,
            conn
        );

        return {
            student,
            user
        };
    });
}


// Register a company profile and recruiter login atomically.
async function registerCompany(companyData, userData, password) {
    validatePassword(password);

    if (
        userData !== undefined &&
        userData !== null &&
        (typeof userData !== "object" || Array.isArray(userData))
    ) {
        throw new ValidationError(
            "Recruiter account details must be an object"
        );
    }

    return withTransaction(async (conn) => {

        const company = await companies.create(companyData, conn);

        const accountData = userData || {};
        const accountEmail = accountData.email || company.email;

        const user = await users.createWithPassword(
            {
                username: pickUsername(accountData, accountEmail),
                email: accountEmail,
                role: "Recruiter",
                company_id: company.company_id
            },
            password,
            conn
        );

        return {
            company,
            user
        };
    });
}


// Register an interviewer profile and login atomically.
async function registerInterviewer(data, password) {
    validatePassword(password);

    return withTransaction(async (conn) => {

        const interviewer = await interviewers.create(data, conn);

        const user = await users.createWithPassword(
            {
                username: pickUsername(data, interviewer.email),
                email: interviewer.email,
                role: "Interviewer",
                interviewer_id: interviewer.interviewer_id
            },
            password,
            conn
        );

        return {
            interviewer,
            user
        };
    });
}


// Register Admin or Placement Officer.
async function registerStaff({ username, email, role }, password) {

    if (!["Admin", "PlacementOfficer"].includes(role)) {
        throw new ValidationError(
            "Only Admin or PlacementOfficer accounts can be registered using registerStaff"
        );
    }

    validatePassword(password);

    return users.createWithPassword(
        {
            username,
            email,
            role
        },
        password
    );
}


module.exports = {
    registerStudentAccount,
    completeStudentProfile,
    registerStudent,
    registerCompany,
    registerInterviewer,
    registerStaff
};
