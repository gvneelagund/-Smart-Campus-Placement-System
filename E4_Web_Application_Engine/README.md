# Web Technology Engine (academic Engine 4)

Flow: Browser (public/) -> Web Technology REST API -> DBMS repositories -> DSA scheduling/availability -> OS locked booking -> DBMS -> MySQL -> Web Technology -> Browser.

The existing folder name `E4_Web_Application_Engine` is intentionally retained for compatibility.

## Install
    npm install express cors dotenv mysql2 bcrypt jsonwebtoken chart.js lucide

## .env (never commit; never sent to the browser)
    DB_HOST=localhost
    DB_USER=root
    DB_PASSWORD=
    DB_NAME=<your database>
    JWT_SECRET=<random string, 32+ characters>
    PORT=3000

Generate a secret: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`

## Database
Run Step B, C and D migrations once (Step D: `E4_Web_Application_Engine/migrations/step_d_conflict_log.sql`).

## First accounts
    node scripts/create-admin.js admin admin@campus.edu "StrongPass1" Admin
    node scripts/seed.js          # optional demo data, only on an empty DB (password Campus@123)

## Run / test
    node server.js                # http://localhost:3000
    node --test tests/e4.test.js  # 27 tests
    node --test tests/*.test.js   # 89 tests

## Roles
Admin, PlacementOfficer (full placement + scheduling), Recruiter (own company jobs/applicants),
Interviewer (own interviews, outcomes), Student (jobs, applications, own interviews).
Authorization is enforced on the server; hidden buttons are cosmetic.

## API (all under /api; JWT bearer except health/login/register)
GET /health, POST /auth/login, /auth/register/student, /auth/register/recruiter, GET /auth/me, POST /auth/change-password,
/users, /students, /companies, /jobs, /applications, /interviewers, /rooms,
/schedules (+ /check, /recommend, /:id/status, /:id/reschedule, /:id/feedback, /:id/alternatives[/generate|/:alt/accept]),
/dashboard/*, /reports/placements[.csv], /notifications.
