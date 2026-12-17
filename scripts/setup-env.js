// Interactive .env setup helper so Windows users never hit copy-paste wrapping or dotfile issues.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const readline = require("readline");
const mysql = require("mysql2/promise");

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (q) => new Promise((res) => rl.question(q, res));

(async () => {
    const host = (await ask("MySQL Host [localhost]: ")).trim() || "localhost";
    const port = (await ask("MySQL Port [3306]: ")).trim() || "3306";
    const user = (await ask("MySQL User [root]: ")).trim() || "root";
    const password = await ask("MySQL Password: ");
    const dbName = (await ask("Database Name [smart_campus_placement]: ")).trim() || "smart_campus_placement";

    // Test connection before writing .env
    const conn = await mysql.createConnection({ host, port: Number(port), user, password });
    await conn.query("SELECT 1");
    await conn.end();

    const jwtSecret = crypto.randomBytes(48).toString("hex");
    const envPath = path.join(__dirname, "..", ".env");
    const lines = [
        `DB_HOST=${host}`,
        `DB_USER=${user}`,
        `DB_PASSWORD=${password}`,
        `DB_NAME=${dbName}`,
        `DB_PORT=${port}`,
        `JWT_SECRET=${jwtSecret}`,
        `JWT_EXPIRES_IN=8h`,
        `PORT=3000`,
        `CORS_ORIGIN=`,
        `SEED_PASSWORD=Campus@123`
    ];
    fs.writeFileSync(envPath, lines.join("\n") + "\n", "utf8");
    console.log("MySQL connection verified and .env saved successfully!");
    rl.close();
})().catch((err) => {
    console.error("Setup failed:", err.message);
    rl.close();
    process.exitCode = 1;
});
