
const pool = require("./pool");
const { mapDbError } = require("./errors");

const ISOLATION_LEVELS = [
    "READ UNCOMMITTED",
    "READ COMMITTED",
    "REPEATABLE READ",
    "SERIALIZABLE"
];

// Executes one database operation inside a transaction.
//
// Success: COMMIT
// Failure: ROLLBACK
// Deadlock: Retry the complete transaction.
//
// The callback must use only the supplied connection (conn).
// Avoid external side effects inside the callback because it may run again.

async function withTransaction(fn, { retries = 3, isolation } = {}) {

    if (typeof fn !== "function") {
        throw new TypeError("Transaction callback must be a function");
    }

    if (!Number.isInteger(retries) || retries < 0 || retries > 10) {
        throw new TypeError("Retries must be an integer between 0 and 10");
    }

    if (
        isolation !== undefined &&
        !ISOLATION_LEVELS.includes(isolation)
    ) {
        throw new Error(`Unknown isolation level: ${isolation}`);
    }

    for (let attempt = 0; ; attempt++) {

        const conn = await pool.getConnection();

        try {

            // Apply isolation to this transaction only.
            if (isolation) {
                await conn.query(
                    `SET TRANSACTION ISOLATION LEVEL ${isolation}`
                );
            }

            await conn.beginTransaction();

            const result = await fn(conn);

            await conn.commit();

            return result;

        } catch (err) {

            try {
                await conn.rollback();
            } catch (_) {
                // Ignore rollback failure if the connection is unavailable.
            }

            const mapped = mapDbError(err);

            // Retry genuine deadlocks only.
            if (
                err &&
                err.errno === 1213 &&
                attempt < retries
            ) {
                const delay = 50 * (attempt + 1);

                await new Promise(resolve =>
                    setTimeout(resolve, delay)
                );

                continue;
            }

            throw mapped;

        } finally {
            conn.release();
        }
    }
}

module.exports = { withTransaction };
