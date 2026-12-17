
const pool = require("./pool");

const { validateInput, validateId } = require("./validators");

const {
    NotFoundError,
    ValidationError,
    mapDbError
} = require("./errors");


// Builds a reusable CRUD repository.
//
// Table and column names come from trusted repository configurations.
// User-supplied values are passed through prepared statements.
//
// Every method accepts an optional database connection.
// Passing a transaction connection keeps operations inside that transaction.

function createRepository(config) {

    const {
        table,
        pk,
        fields,
        columns,
        immutable = [],
        searchFields = [],
        filterFields = [],
        defaultSort = pk,
        crossValidate
    } = config;


    // Validate repository configuration.
    if (
        !table ||
        !pk ||
        !fields ||
        !Array.isArray(columns) ||
        columns.length === 0
    ) {
        throw new TypeError("Invalid repository configuration");
    }

    const allowedColumns = new Set([
        pk,
        ...columns,
        ...Object.keys(fields)
    ]);

    for (const name of [
        ...searchFields,
        ...filterFields,
        defaultSort
    ]) {
        if (!allowedColumns.has(name)) {
            throw new TypeError(
                `Invalid repository column configuration: ${name}`
            );
        }
    }

    const quote = (identifier) => `\`${identifier}\``;

    const selectList = columns.map(quote).join(", ");


    // Retrieve a record by primary key.
    async function getById(id, conn = pool) {

        const safeId = validateId(id, pk);

        try {
            const [rows] = await conn.execute(
                `SELECT ${selectList}
                 FROM ${quote(table)}
                 WHERE ${quote(pk)} = ?`,
                [safeId]
            );

            if (rows.length === 0) {
                throw new NotFoundError(
                    `${table} record ${safeId} not found`
                );
            }

            return rows[0];

        } catch (err) {
            throw mapDbError(err);
        }
    }


    // Retrieve a record or return null if it does not exist.
    async function findById(id, conn = pool) {

        try {
            return await getById(id, conn);

        } catch (err) {

            if (err instanceof NotFoundError) {
                return null;
            }

            throw err;
        }
    }


    // Insert a new record.
    async function create(data, conn = pool) {

        const clean = validateInput(
            fields,
            data,
            { partial: false }
        );

        if (crossValidate) {
            crossValidate({ ...clean });
        }

        const cols = Object.keys(clean);

        if (cols.length === 0) {
            throw new ValidationError(
                "No valid fields provided for insertion"
            );
        }

        const sql = `
            INSERT INTO ${quote(table)}
            (${cols.map(quote).join(", ")})
            VALUES (${cols.map(() => "?").join(", ")})
        `;

        try {

            const [result] = await conn.execute(
                sql,
                cols.map((column) => clean[column])
            );

            return await getById(result.insertId, conn);

        } catch (err) {
            throw mapDbError(err);
        }
    }


    // Update an existing record.
    async function update(id, data, conn = pool) {

        const safeId = validateId(id, pk);

        try {

            const existing = await getById(safeId, conn);

            const clean = validateInput(
                fields,
                data,
                { partial: true }
            );

            // Prevent changes to immutable fields.
            for (const key of immutable) {
                delete clean[key];
            }

            const cols = Object.keys(clean);

            if (cols.length === 0) {
                throw new ValidationError(
                    "No valid fields to update"
                );
            }

            if (crossValidate) {
                crossValidate({
                    ...existing,
                    ...clean
                });
            }

            const sql = `
                UPDATE ${quote(table)}
                SET ${cols.map(
                    (column) => `${quote(column)} = ?`
                ).join(", ")}
                WHERE ${quote(pk)} = ?
            `;

            await conn.execute(
                sql,
                [
                    ...cols.map((column) => clean[column]),
                    safeId
                ]
            );

            return await getById(safeId, conn);

        } catch (err) {
            throw mapDbError(err);
        }
    }


    // Delete a record.
    async function remove(id, conn = pool) {

        const safeId = validateId(id, pk);

        try {

            const [result] = await conn.execute(
                `DELETE FROM ${quote(table)}
                 WHERE ${quote(pk)} = ?`,
                [safeId]
            );

            if (result.affectedRows === 0) {
                throw new NotFoundError(
                    `${table} record ${safeId} not found`
                );
            }

            return {
                deleted: true,
                id: safeId
            };

        } catch (err) {
            throw mapDbError(err);
        }
    }


    // List records with pagination, search, filters and sorting.
    //
    // options:
    // page, limit, search, filters, sortBy, order

    async function list(options = {}, conn = pool) {

        if (
            options === null ||
            typeof options !== "object" ||
            Array.isArray(options)
        ) {
            throw new ValidationError(
                "List options must be an object"
            );
        }

        const page = options.page === undefined
            ? 1
            : Number(options.page);

        const limit = options.limit === undefined
            ? 20
            : Number(options.limit);

        if (
            !Number.isSafeInteger(page) ||
            page < 1
        ) {
            throw new ValidationError(
                "Page must be a positive integer"
            );
        }

        if (
            !Number.isSafeInteger(limit) ||
            limit < 1 ||
            limit > 100
        ) {
            throw new ValidationError(
                "Limit must be between 1 and 100"
            );
        }

        const offset = (page - 1) * limit;

        if (!Number.isSafeInteger(offset)) {
            throw new ValidationError(
                "Requested page is too large"
            );
        }

        const sortBy = columns.includes(options.sortBy)
            ? options.sortBy
            : defaultSort;

        const order =
            String(options.order || "asc").toLowerCase() === "desc"
                ? "DESC"
                : "ASC";

        const where = [];
        const params = [];


        // Search across configured columns.
        if (
            options.search !== undefined &&
            options.search !== null &&
            String(options.search).trim() !== "" &&
            searchFields.length > 0
        ) {

            const searchText = String(options.search).trim();

            if (searchText.length > 100) {
                throw new ValidationError(
                    "Search text must not exceed 100 characters"
                );
            }

            const escaped = searchText.replace(/[\\%_]/g, "\\$&");

            const like = `%${escaped}%`;

            where.push(
                `(${searchFields.map(
                    (field) => `${quote(field)} LIKE ?`
                ).join(" OR ")})`
            );

            searchFields.forEach(() => {
                params.push(like);
            });
        }


        // Apply exact-match filters.
        if (
            options.filters !== undefined &&
            (
                options.filters === null ||
                typeof options.filters !== "object" ||
                Array.isArray(options.filters)
            )
        ) {
            throw new ValidationError(
                "Filters must be an object"
            );
        }

        for (const [column, value] of Object.entries(
            options.filters || {}
        )) {

            if (!filterFields.includes(column)) {
                throw new ValidationError(
                    `Filtering by ${column} is not allowed`
                );
            }

            if (value === undefined) {
                continue;
            }

            where.push(`${quote(column)} = ?`);

            params.push(value);
        }


        const whereSql = where.length
            ? `WHERE ${where.join(" AND ")}`
            : "";


        try {

            const [rows] = await conn.execute(
                `SELECT ${selectList}
                 FROM ${quote(table)}
                 ${whereSql}
                 ORDER BY ${quote(sortBy)} ${order}
                 LIMIT ? OFFSET ?`,
                [...params, limit, offset]
            );

            const [[result]] = await conn.execute(
                `SELECT COUNT(*) AS total
                 FROM ${quote(table)}
                 ${whereSql}`,
                params
            );

            return {
                data: rows,
                page,
                limit,
                total: Number(result.total)
            };

        } catch (err) {
            throw mapDbError(err);
        }
    }


    // Count all records.
    async function count(conn = pool) {

        try {

            const [[result]] = await conn.execute(
                `SELECT COUNT(*) AS total
                 FROM ${quote(table)}`
            );

            return Number(result.total);

        } catch (err) {
            throw mapDbError(err);
        }
    }


    return {
        config,
        getById,
        findById,
        create,
        update,
        remove,
        list,
        count
    };
}


module.exports = {
    createRepository
};
