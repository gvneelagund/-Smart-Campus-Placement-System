const { ConflictError } = require("../E2_Database_Engine").errors;

// Thrown when a booking cannot be made because the slot is taken or a resource is unusable.
// E4 turns it into HTTP 409 and shows `conflicts`, `problems` and `alternatives` to the officer.
class BookingConflictError extends ConflictError {
    constructor(check, request) {
        const first = (check.conflicts[0] || check.problems[0] || {}).message;
        super(`Booking not possible${first ? `: ${first}` : ""}`, "BOOKING_CONFLICT");
        this.conflicts = check.conflicts;
        this.problems = check.problems;
        this.alternatives = []; // filled in by the booking service after the transaction has rolled back
        this.request = request;
        this.details = { conflicts: this.conflicts, problems: this.problems };
    }
}

// Thrown when a status change is not allowed from the current status (for example Cancelled -> Confirmed),
// including when another request changed the status first.
class InvalidTransitionError extends ConflictError {
    constructor(message) { super(message, "INVALID_TRANSITION"); }
}

module.exports = { BookingConflictError, InvalidTransitionError };
