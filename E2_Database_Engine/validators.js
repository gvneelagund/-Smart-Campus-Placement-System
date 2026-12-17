
const { ValidationError } = require("./errors");


// Regular expressions.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const PHONE_RE = /^[0-9+\-\s()]{7,15}$/;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const DATETIME_RE =
    /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/;


// Check whether a date actually exists.
function isRealDate(year, month, day) {
    const date = new Date(
        Date.UTC(year, month - 1, day)
    );

    return (
        date.getUTCFullYear() === year &&
        date.getUTCMonth() === month - 1 &&
        date.getUTCDate() === day
    );
}


// Normalize datetime.
//
// Input:
// 2026-12-01T09:30
// 2026-12-01 09:30:00
//
// Output:
// 2026-12-01 09:30:00

function normalizeDateTime(value, name = "datetime") {

    const match = typeof value === "string"
        ? value.trim().match(DATETIME_RE)
        : null;

    if (!match) {
        throw new ValidationError(
            `${name} must look like YYYY-MM-DD HH:MM[:SS]`
        );
    }

    const [
        year,
        month,
        day,
        hour,
        minute,
        second
    ] = [
        match[1],
        match[2],
        match[3],
        match[4],
        match[5],
        match[6] || "00"
    ].map(Number);

    if (
        !isRealDate(year, month, day) ||
        hour > 23 ||
        minute > 59 ||
        second > 59
    ) {
        throw new ValidationError(
            `${name} is not a real date and time`
        );
    }

    const pad = (number) =>
        String(number).padStart(2, "0");

    return (
        `${match[1]}-${pad(month)}-${pad(day)} ` +
        `${pad(hour)}:${pad(minute)}:${pad(second)}`
    );
}


// Validate and normalize a date.
function normalizeDate(value, name = "date") {

    const match = typeof value === "string"
        ? value.trim().match(DATE_RE)
        : null;

    if (
        !match ||
        !isRealDate(
            Number(match[1]),
            Number(match[2]),
            Number(match[3])
        )
    ) {
        throw new ValidationError(
            `${name} must be a real date like YYYY-MM-DD`
        );
    }

    return value.trim();
}


// Validate primary and foreign key IDs.
function validateId(value, label = "id") {

    const number =
        typeof value === "string" && /^\d+$/.test(value)
            ? Number(value)
            : value;

    if (
        !Number.isSafeInteger(number) ||
        number < 1 ||
        number > 2147483647
    ) {
        throw new ValidationError(
            `${label} must be a positive integer`
        );
    }

    return number;
}


// Convert and validate individual field values.
function coerce(name, spec, raw) {

    if (
        raw === null ||
        (typeof raw === "string" && raw.trim() === "")
    ) {
        if (spec.required || spec.type === "enum") {
            throw new Error(`${name} is required`);
        }

        return null;
    }

    switch (spec.type) {

        case "string":
        case "text": {

            if (typeof raw !== "string") {
                throw new Error(`${name} must be text`);
            }

            const value = raw.trim();

            const max =
                spec.max ||
                (spec.type === "text" ? 65535 : 255);

            if (value.length > max) {
                throw new Error(
                    `${name} must be at most ${max} characters`
                );
            }

            return value;
        }


        case "email": {

            if (typeof raw !== "string") {
                throw new Error(`${name} must be text`);
            }

            const value = raw.trim().toLowerCase();

            if (
                value.length > (spec.max || 100) ||
                !EMAIL_RE.test(value)
            ) {
                throw new Error(
                    `${name} must be a valid email address`
                );
            }

            return value;
        }


        case "phone": {

            const value = String(raw).trim();

            if (!PHONE_RE.test(value)) {
                throw new Error(
                    `${name} must be 7-15 characters of digits, spaces, + - ( )`
                );
            }

            return value;
        }


        case "int": {

            const number =
                typeof raw === "string" &&
                /^-?\d+$/.test(raw.trim())
                    ? Number(raw.trim())
                    : raw;

            if (!Number.isSafeInteger(number)) {
                throw new Error(
                    `${name} must be a whole number`
                );
            }

            if (
                spec.min !== undefined &&
                number < spec.min
            ) {
                throw new Error(
                    `${name} must be at least ${spec.min}`
                );
            }

            if (
                spec.max !== undefined &&
                number > spec.max
            ) {
                throw new Error(
                    `${name} must be at most ${spec.max}`
                );
            }

            return number;
        }


        case "decimal": {

            const number =
                typeof raw === "string" && raw.trim() !== ""
                    ? Number(raw)
                    : raw;

            if (
                typeof number !== "number" ||
                !Number.isFinite(number)
            ) {
                throw new Error(
                    `${name} must be a number`
                );
            }

            if (
                spec.min !== undefined &&
                number < spec.min
            ) {
                throw new Error(
                    `${name} must be at least ${spec.min}`
                );
            }

            if (
                spec.max !== undefined &&
                number > spec.max
            ) {
                throw new Error(
                    `${name} must be at most ${spec.max}`
                );
            }

            return Math.round(number * 100) / 100;
        }


        case "date":
            return normalizeDate(raw, name);


        case "datetime":
            return normalizeDateTime(raw, name);


        case "enum": {

            if (
                !Array.isArray(spec.values) ||
                !spec.values.includes(raw)
            ) {
                throw new Error(
                    `${name} must be one of: ${spec.values.join(", ")}`
                );
            }

            return raw;
        }


        default:
            throw new Error(
                `Unknown field type for ${name}`
            );
    }
}


// Validate all input fields.
//
// Fields not declared in the schema are ignored.
// partial=true allows only supplied fields during updates.

function validateInput(
    fields,
    input,
    { partial = false } = {}
) {

    if (
        input === null ||
        typeof input !== "object" ||
        Array.isArray(input)
    ) {
        throw new ValidationError(
            "Request data must be an object"
        );
    }

    const output = {};
    const errors = [];

    for (const [name, spec] of Object.entries(fields)) {

        const present =
            Object.prototype.hasOwnProperty.call(input, name) &&
            input[name] !== undefined;

        if (!present) {

            if (!partial && spec.required) {
                errors.push(`${name} is required`);
            }

            continue;
        }

        try {

            output[name] = coerce(
                name,
                spec,
                input[name]
            );

        } catch (error) {
            errors.push(error.message);
        }
    }

    if (errors.length > 0) {
        throw new ValidationError(
            errors.join("; "),
            errors
        );
    }

    return output;
}


// Validate passwords before bcrypt hashing.
// bcrypt supports a maximum of 72 bytes.

function validatePassword(password) {

    if (typeof password !== "string") {
        throw new ValidationError(
            "password is required"
        );
    }

    if (password.length < 8) {
        throw new ValidationError(
            "password must be at least 8 characters"
        );
    }

    if (Buffer.byteLength(password, "utf8") > 72) {
        throw new ValidationError(
            "password must be at most 72 bytes"
        );
    }

    if (
        !/[A-Za-z]/.test(password) ||
        !/\d/.test(password)
    ) {
        throw new ValidationError(
            "password must contain at least one letter and one digit"
        );
    }

    return password;
}


module.exports = {
    validateInput,
    validateId,
    validatePassword,
    normalizeDateTime,
    normalizeDate
};
