require("dotenv").config();

// Settings come from environment variables (.env). Nothing secret is stored in the code.
const secret = process.env.JWT_SECRET || "";
if (secret.length < 32 || /paste_the_generated/i.test(secret)) {
    throw new Error(
        "JWT_SECRET is missing or too weak. Generate one with:\n" +
        '  node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"\n' +
        "and put it in .env as JWT_SECRET=..."
    );
}

module.exports = Object.freeze({
    JWT_SECRET: secret,
    JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || "8h",
    PORT: Number(process.env.PORT) || 3000,
    // Same-origin by default. Set CORS_ORIGIN=http://localhost:5500,http://other.host to allow others.
    CORS_ORIGINS: (process.env.CORS_ORIGIN || "").split(",").map((s) => s.trim()).filter(Boolean),
    LOGIN_MAX_ATTEMPTS: Number(process.env.LOGIN_MAX_ATTEMPTS) || 10,   // per IP + username
    LOGIN_WINDOW_MS: 15 * 60 * 1000,
    REGISTER_MAX: Number(process.env.REGISTER_MAX) || 20,               // per IP per hour
    API_MAX_PER_MINUTE: Number(process.env.API_MAX_PER_MINUTE) || 600   // per IP
});
