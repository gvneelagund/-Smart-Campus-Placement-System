
require("dotenv").config();

const mysql = require("mysql2/promise");

const pool = mysql.createPool({

    // MySQL server configuration.
    host: process.env.DB_HOST || "localhost",
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD || "",
    database: process.env.DB_NAME || "smart_campus_placement",
    port: Number(process.env.DB_PORT) || 3306,

    // Connection pool configuration.
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,

    // Keep DATETIME values as strings.
    // Important for accurate interview time comparisons.
    dateStrings: true
});


// Handle unexpected pool-level errors.
pool.on("error", (err) => {
    console.error("MySQL pool error:", err.message);
});

module.exports = pool;
