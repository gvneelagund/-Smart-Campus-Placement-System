const express = require("express");
const E2 = require("../../E2_Database_Engine");
const { signToken, authenticate } = require("../middleware/auth");
const { pick, publicUser } = require("../helpers");

const { AppError, ValidationError } = E2.errors;

module.exports = ({ loginLimiter, registerLimiter }) => {
    const router = express.Router();

    // Student self-registration. Creates the student profile and the login in one transaction.
    router.post("/register/student", registerLimiter, async (req, res) => {
        const data = pick(req.body, ["name", "email", "phone", "department", "semester", "cgpa", "username"]);
        const { user } = await E2.registration.registerStudent(data, (req.body || {}).password);
        const full = await E2.users.getById(user.user_id);
        res.status(201).json({ token: signToken(full), user: await publicUser(full) });
    });

    // Company self-registration. The company starts Inactive: its jobs stay hidden from students
    // until a placement officer approves it (sets the company to Active).
    router.post("/register/company", registerLimiter, async (req, res) => {
        const company = pick(req.body, ["company_name", "email", "phone", "address"]);
        const { user } = await E2.registration.registerCompany(
            { ...company, status: "Inactive" }, { username: (req.body || {}).username, email: company.email }, (req.body || {}).password);
        const full = await E2.users.getById(user.user_id);
        res.status(201).json({ token: signToken(full), user: await publicUser(full), message: "Registered. A placement officer must approve your company before students can see your jobs." });
    });

    router.post("/login", loginLimiter, async (req, res) => {
        const { identifier, password } = req.body || {};
        if (typeof identifier !== "string" || typeof password !== "string" || !identifier || !password) {
            throw new ValidationError("identifier and password are required");
        }
        const row = await E2.users.findForLogin(identifier);
        const ok = await E2.users.verifyPassword(row, password); // always runs one bcrypt compare
        // One message for unknown user, wrong password and disabled account: nothing to enumerate.
        if (!ok || row.status !== "Active") throw new AppError("Invalid username or password", 401, "INVALID_CREDENTIALS");
        const user = await E2.users.getById(row.user_id);
        res.json({ token: signToken(user), user: await publicUser(user) });
    });

    router.get("/me", authenticate, async (req, res) => {
        res.json({ user: await publicUser(req.user) });
    });

    router.post("/change-password", authenticate, async (req, res) => {
        const { current_password, new_password } = req.body || {};
        const row = await E2.users.findForLogin(req.user.username);
        if (typeof current_password !== "string" || !(await E2.users.verifyPassword(row, current_password))) {
            throw new AppError("Current password is incorrect", 401, "INVALID_CREDENTIALS");
        }
        await E2.users.changePassword(req.user.user_id, new_password);
        res.json({ changed: true });
    });

    return router;
};
