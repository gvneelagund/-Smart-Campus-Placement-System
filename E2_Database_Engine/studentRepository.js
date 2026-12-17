const { createRepository } = require("./baseRepository");

// password_hash is deliberately NOT in `columns`, so no read can ever return it.
// Passwords live in the users table; see registrationService.js.
module.exports = createRepository({
    table: "students",
    pk: "student_id",
    fields: {
        name: { type: "string", required: true, max: 100 },
        email: { type: "email", required: true, max: 100 },
        phone: { type: "phone" },
        department: { type: "string", max: 100 },
        semester: { type: "int", min: 1, max: 12 },
        cgpa: { type: "decimal", min: 0, max: 10 }
    },
    columns: ["student_id", "name", "email", "phone", "department", "semester", "cgpa", "created_at"],
    searchFields: ["name", "email", "department"],
    filterFields: ["department", "semester"],
    defaultSort: "name"
});
