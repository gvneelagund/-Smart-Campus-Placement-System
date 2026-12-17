const { AppError } = require("../../E2_Database_Engine").errors;

// Security headers. The CSP only allows scripts from this server, which blocks injected inline
// scripts even if an escaping mistake ever slipped into the frontend.
function securityHeaders(req, res, next) {
    res.setHeader("Content-Security-Policy",
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
        "connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    if (req.path.startsWith("/api/")) res.setHeader("Cache-Control", "no-store");
    next();
}

// Small in-memory limiter: at most `max` hits per key per window.
// Fine for one Node process (a campus deployment); use a shared store if you ever run several.
function createLimiter({ windowMs, max, keyFn, message = "Too many requests, please try again later" }) {
    const hits = new Map(); // key -> { count, resetAt }
    const timer = setInterval(() => {
        const now = Date.now();
        for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
    }, Math.min(windowMs, 60000));
    timer.unref();

    const middleware = (req, res, next) => {
        const key = keyFn(req);
        const now = Date.now();
        let entry = hits.get(key);
        if (!entry || entry.resetAt <= now) { entry = { count: 0, resetAt: now + windowMs }; hits.set(key, entry); }
        entry.count += 1;
        if (entry.count > max) {
            res.setHeader("Retry-After", Math.ceil((entry.resetAt - now) / 1000));
            return next(new AppError(message, 429, "RATE_LIMITED"));
        }
        next();
    };
    middleware.reset = () => hits.clear();
    return middleware;
}

module.exports = { securityHeaders, createLimiter };
