const jwt = require("jsonwebtoken");
const config = require("../config");
const E2 = require("../../E2_Database_Engine");

const { AppError } = E2.errors;

const STAFF = ["Admin", "PlacementOfficer"];

function signToken(user) {
    // Only the id and role go into the token. Profile links are always read from the database.
    return jwt.sign({ sub: user.user_id, role: user.role }, config.JWT_SECRET, { algorithm: "HS256", expiresIn: config.JWT_EXPIRES_IN });
}

// Requires "Authorization: Bearer <token>". The account is reloaded from the database on every
// request, so a suspended user or a changed role takes effect immediately, not when the token expires.
async function authenticate(req, res, next) {
    const m = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(req.headers.authorization || "");
    if (!m) throw new AppError("Authentication required", 401, "UNAUTHENTICATED");
    let payload;
    try {
        payload = jwt.verify(m[1], config.JWT_SECRET, { algorithms: ["HS256"] }); // alg "none" and other algorithms are rejected
    } catch (_) {
        throw new AppError("Invalid or expired token", 401, "INVALID_TOKEN");
    }
    const user = await E2.users.findById(payload.sub);
    if (!user || user.status !== "Active") throw new AppError("Invalid or expired token", 401, "INVALID_TOKEN");
    req.user = user;
    next();
}

// authorize("Admin", "PlacementOfficer") lets only those roles through.
const authorize = (...roles) => (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) throw new AppError("You do not have permission to do this", 403, "FORBIDDEN");
    next();
};

const isStaff = (user) => STAFF.includes(user.role);

module.exports = { signToken, authenticate, authorize, isStaff, STAFF };
