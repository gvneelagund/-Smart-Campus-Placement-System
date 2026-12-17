const E2 = require("../E2_Database_Engine");
const { ValidationError, NotFoundError, AppError } = E2.errors;

// Route parameter -> positive integer, or a 400.
const idParam = (req, name = "id") => E2.validators.validateId(req.params[name], name);

// Whitelisted list options from the query string; the repository applies its own column whitelist again.


function listOptions(req, filterNames = []) {
    const q = req.query;
    const filters = {};

    for (const f of filterNames) {
        if (typeof q[f] === "string" && q[f] !== "") {
            filters[f] = q[f];
        }
    }

    // Page must be a positive integer.
    const requestedPage = Number(q.page);
    const page = Number.isSafeInteger(requestedPage) && requestedPage > 0
        ? requestedPage
        : 1;

    // Limit must be between 1 and 100.
    const requestedLimit = Number(q.limit);
    const limit = Number.isSafeInteger(requestedLimit) && requestedLimit > 0
        ? Math.min(requestedLimit, 100)
        : 20;

    return {
        page,
        limit,
        search: typeof q.search === "string" ? q.search.slice(0, 100) : undefined,
        sortBy: typeof q.sortBy === "string" ? q.sortBy : undefined,
        order: q.order,
        filters
    };
}



// Copy only the named keys from the request body (the repositories validate the values).
function pick(body, keys) {
    if (body === null || typeof body !== "object" || Array.isArray(body)) throw new ValidationError("Request data must be an object");
    const out = {};
    for (const k of keys) if (Object.prototype.hasOwnProperty.call(body, k)) out[k] = body[k];
    return out;
}

const forbid = (message = "You do not have permission to do this") => new AppError(message, 403, "FORBIDDEN");

// The profile a login belongs to, for display ("Alice Rao", "Infosys").
async function profileOf(user, conn = E2.pool) {
    if (user.role === "Student" && user.student_id) {
        const s = await E2.students.findById(user.student_id, conn);
        return s ? { name: s.name, department: s.department, semester: s.semester, cgpa: s.cgpa, phone: s.phone } : null;
    }
    if (user.role === "Recruiter" && user.company_id) {
        const c = await E2.companies.findById(user.company_id, conn);
        return c ? { name: c.company_name, status: c.status } : null;
    }
    if (user.role === "Interviewer" && user.interviewer_id) {
        const i = await E2.interviewers.findById(user.interviewer_id, conn);
        return i ? { name: i.name, department: i.department, status: i.status } : null;
    }
    return { name: user.username };
}

// Safe shape of a user for responses (password_hash is never selected by E2 except for login).
async function publicUser(user) {
    return {
        user_id: user.user_id, username: user.username, email: user.email, role: user.role,
        student_id: user.student_id, company_id: user.company_id, interviewer_id: user.interviewer_id,
        profile: await profileOf(user)
    };
}

// Delete a profile row together with its login account in one transaction
// (users.*_id is ON DELETE SET NULL, which would otherwise leave a login with no profile).
async function removeProfile(repo, linkColumn, id) {
    const safeId = E2.validators.validateId(id);
    return E2.withTransaction(async (conn) => {
        await repo.getById(safeId, conn); // 404 if missing
        await conn.execute(`DELETE FROM users WHERE \`${linkColumn}\` = ?`, [safeId]); // linkColumn is a constant chosen by the route
        return repo.remove(safeId, conn);
    });
}

module.exports = { idParam, listOptions, pick, forbid, profileOf, publicUser, removeProfile, NotFoundError, ValidationError, AppError };
