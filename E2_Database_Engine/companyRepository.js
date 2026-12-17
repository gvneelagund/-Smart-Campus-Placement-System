const { createRepository } = require("./baseRepository");
const { ACTIVE_INACTIVE } = require("./constants");

module.exports = createRepository({
    table: "companies",
    pk: "company_id",
    fields: {
        company_name: { type: "string", required: true, max: 150 },
        email: { type: "email", max: 100 },
        phone: { type: "phone" },
        address: { type: "string", max: 255 },
        status: { type: "enum", values: ACTIVE_INACTIVE }
    },
    columns: ["company_id", "company_name", "email", "phone", "address", "status"],
    searchFields: ["company_name", "email", "address"],
    filterFields: ["status"],
    defaultSort: "company_name"
});
