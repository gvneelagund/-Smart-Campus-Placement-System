const path = require("path");
const express = require("express");
const cors = require("cors");
const config = require("./config");
const { securityHeaders, createLimiter } = require("./middleware/security");
const { notFound, errorHandler } = require("./middleware/errors");

const PUBLIC_DIR = path.join(__dirname, "..", "frontend");
const MODULES_DIR = path.join(__dirname, "..", "node_modules");

// Builds the Express application without starting it, so tests can run it on any port.
// options.limits overrides the rate limits (tests use small numbers).
function createApp(options = {}) {
    const limits = { loginMax: config.LOGIN_MAX_ATTEMPTS, registerMax: config.REGISTER_MAX, apiMax: config.API_MAX_PER_MINUTE, ...(options.limits || {}) };
    const ip = (req) => req.ip || "unknown";

    const loginLimiter = createLimiter({
        windowMs: config.LOGIN_WINDOW_MS, max: limits.loginMax,
        keyFn: (req) => `${ip(req)}|${String((req.body && req.body.identifier) || "").toLowerCase().slice(0, 100)}`,
        message: "Too many login attempts. Please wait a few minutes and try again."
    });
    const registerLimiter = createLimiter({ windowMs: 60 * 60 * 1000, max: limits.registerMax, keyFn: ip, message: "Too many registrations from this address" });
    const apiLimiter = createLimiter({ windowMs: 60 * 1000, max: limits.apiMax, keyFn: ip });

    const app = express();
    app.disable("x-powered-by");
    app.use(securityHeaders);
    if (config.CORS_ORIGINS.length) app.use(cors({ origin: config.CORS_ORIGINS }));
    app.use(express.json({ limit: "100kb" }));

    // Front end: static files, plus Chart.js and Lucide served from node_modules (no CDN needed).
    app.get("/vendor/chart.js", (req, res) => res.sendFile("chart.js/dist/chart.umd.js", { root: MODULES_DIR }));
    app.get("/vendor/lucide.js", (req, res) => res.sendFile("lucide/dist/umd/lucide.min.js", { root: MODULES_DIR }));
    app.use(express.static(PUBLIC_DIR, { index: "index.html", maxAge: 0 }));

    app.use("/api", apiLimiter, require("./routes")({ loginLimiter, registerLimiter }));
    app.use("/api", notFound);
    app.use(errorHandler);

    app.limiters = { loginLimiter, registerLimiter, apiLimiter };
    return app;
}

module.exports = { createApp };
