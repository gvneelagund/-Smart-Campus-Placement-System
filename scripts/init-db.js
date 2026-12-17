// Reproducible database initializer for Engine 2 (DBMS).
// Reads DB_* from .env and executes E2_Database_Engine/migrations/001_schema_bcnf.sql.
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const mysql = require("mysql2/promise");

(async () => {
    const dbName = process.env.DB_NAME || "smart_campus_placement";
    const conn = await mysql.createConnection({
        host: process.env.DB_HOST || "localhost",
        port: Number(process.env.DB_PORT) || 3306,
        user: process.env.DB_USER || "root",
        password: process.env.DB_PASSWORD || "",
        multipleStatements: true
    });

    try {
        const sqlPath = path.join(__dirname, "..", "E2_Database_Engine", "migrations", "001_schema_bcnf.sql");
        let sql = fs.readFileSync(sqlPath, "utf8");
        sql = sql.replace(/smart_campus_placement/g, dbName);
        await conn.query(sql);
        const [tables] = await conn.query(
            "SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME",
            [dbName]
        );
        console.log(`Initialized database '${dbName}' with ${tables.length} tables:`, tables.map((t) => t.TABLE_NAME).join(", "));
    } finally {
        await conn.end();
    }
})().catch((err) => {
    console.error("Database initialization failed:", err.message);
    process.exitCode = 1;
});
