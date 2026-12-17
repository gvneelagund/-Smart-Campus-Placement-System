const express = require("express");
const E2 = require("../../E2_Database_Engine");
const { authenticate } = require("../middleware/auth");

// Builds the /api router. Public: health, login, registration. Everything else needs a valid token,
// and each router applies its own role rules.
module.exports = (ctx) => {
    const api = express.Router();

    api.get("/health", async (req, res) => {
        const [[row]] = await E2.pool.query("SELECT DATABASE() AS db, VERSION() AS version");
        res.json({ status: "ok", database: row.db });
    });

    api.use("/auth", require("./auth")(ctx));

    api.use(authenticate);
    api.use("/users", require("./users"));
    api.use("/students", require("./students"));
    api.use("/companies", require("./companies"));
    api.use("/jobs", require("./jobs"));
    api.use("/applications", require("./applications"));
    api.use("/interviewers", require("./interviewers"));
    api.use("/rooms", require("./rooms"));
    api.use("/schedules", require("./schedules"));
    api.use("/dashboard", require("./dashboard"));
    api.use("/reports", require("./reports"));
    api.use("/notifications", require("./notifications"));
    return api;
};
