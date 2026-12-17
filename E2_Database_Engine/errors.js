
// Typed errors so E4 can convert them into proper HTTP responses
// (status + code), and a mapper that converts raw MySQL/MariaDB
// errors into application errors.

class AppError extends Error {
    constructor(message, status = 500, code = "ERROR", details = undefined) {
        super(message);
        this.name = this.constructor.name;
        this.status = status;
        this.code = code;
        this.details = details;
    }
}

class ValidationError extends AppError {
    constructor(message, details) {
        super(message, 400, "VALIDATION_ERROR", details);
    }
}

class NotFoundError extends AppError {
    constructor(message = "Record not found") {
        super(message, 404, "NOT_FOUND");
    }
}

class ConflictError extends AppError {
    constructor(message, code = "CONFLICT") {
        super(message, 409, code);
    }
}

// Convert raw MySQL/MariaDB driver errors into AppErrors.
// Existing AppErrors pass through unchanged.
function mapDbError(err) {

    if (err instanceof AppError) {
        return err;
    }

    // Non-database errors pass through unchanged.
    if (!err || typeof err.errno !== "number") {
        return err;
    }

    const msg = err.sqlMessage || "";
    let mapped;

    switch (err.errno) {

        case 1062: { // Duplicate key
            const match = msg.match(/for key '([^']+)'/);

            mapped = new ConflictError(
                `Duplicate value violates unique constraint${match ? ` (${match[1]})` : ""}`,
                "DUPLICATE"
            );
            break;
        }

        case 1452: // Referenced parent record does not exist
            mapped = new ValidationError(
                "A referenced record does not exist"
            );
            break;

        case 1451: // Parent record has dependent records
            mapped = new ConflictError(
                "Cannot delete or change this record because other records depend on it",
                "HAS_DEPENDENTS"
            );
            break;

        case 4025: // MariaDB CHECK constraint violation
        case 3819: // MySQL 8 CHECK constraint violation
            mapped = new ValidationError(
                "A value was rejected by a database rule (CHECK constraint)"
            );
            break;

        case 1406: // Data too long
            mapped = new ValidationError(
                "A value is too long for its column"
            );
            break;

        case 1213: // Genuine database deadlock
            mapped = new ConflictError(
                "The transaction was selected as a deadlock victim. Please retry.",
                "DEADLOCK"
            );
            break;

        case 1205: // Lock wait timeout
            mapped = new ConflictError(
                "The resource is busy because another transaction is taking too long. Please retry.",
                "LOCK_TIMEOUT"
            );
            break;

        default:
            mapped = new AppError(
                "Database error",
                500,
                "DB_ERROR"
            );
    }

    // Preserve the original driver error for server-side debugging.
    mapped.cause = err;

    return mapped;
}

module.exports = {
    AppError,
    ValidationError,
    NotFoundError,
    ConflictError,
    mapDbError
};
