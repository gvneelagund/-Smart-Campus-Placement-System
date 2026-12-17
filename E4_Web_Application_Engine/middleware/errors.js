const E2 = require("../../E2_Database_Engine");
const { AppError, mapDbError } = E2.errors;

const notFound = (req, res, next) => next(new AppError(`No such API route: ${req.method} ${req.path}`, 404, "NOT_FOUND"));

// One place that turns every failure into { error: { code, message, ... } } with the right HTTP status.
// Database messages and stack traces are never sent to the client.
function errorHandler(err, req, res, next) { // eslint-disable-line no-unused-vars
    if (res.headersSent) return next(err);

    // body-parser errors
    if (err.type === "entity.parse.failed") err = new AppError("Request body is not valid JSON", 400, "INVALID_JSON");
    else if (err.type === "entity.too.large") err = new AppError("Request body is too large", 413, "PAYLOAD_TOO_LARGE");

    err = mapDbError(err);
    if (!(err instanceof AppError)) {
        console.error(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}`, err);
        return res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Something went wrong on the server" } });
    }
    if (err.status >= 500) console.error(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}`, err.cause || err);

    const body = { code: err.code, message: err.message };
    if (err.details && err.code === "VALIDATION_ERROR") body.details = err.details;
    // Booking conflicts carry what the scheduling screen needs to help the officer.
    if (err.code === "BOOKING_CONFLICT") {
        body.conflicts = err.conflicts;
        body.problems = err.problems;
        body.alternatives = err.alternatives;
    }
    res.status(err.status).json({ error: body });
}

module.exports = { notFound, errorHandler };
