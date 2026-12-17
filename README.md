# Smart Campus Placement Management and Interview Scheduling System

A full-stack campus placement management and interview scheduling platform featuring algorithmic conflict detection, BCNF-verified relational persistence, deadlock-free concurrent booking, and role-based web workflows.

---

## 1. Main Objectives

- Streamline campus recruitment across **Administrators, Placement Officers, Recruiters, Interviewers, and Students**.
- Eliminate double-booking of students, interviewers, and rooms using deterministic interval algorithms and transactional row-level locking.
- Provide ranked alternative room and time-slot recommendations whenever scheduling conflicts occur.
- Maintain strict role-based access control, data integrity, and auditability across all placement stages.

---

## 2. Key Features

- **Role-Based Portals & Dashboards:** Dedicated workspaces for `Admin`, `PlacementOfficer`, `Recruiter`, `Interviewer`, and `Student`.
- **Placement Lifecycle Management:** Student registry, company approval workflow, job postings with CGPA/deadline eligibility checks, and application status pipeline (`Applied` → `Shortlisted` → `Interview Scheduled` → `Selected` / `Rejected` / `Withdrawn`).
- **Interview Scheduling Workbench:** Real-time availability checking, overlap geometry classification (`PARTIAL_OVERLAP`, `FULL_CONTAINMENT`, `EXACT_MATCH`), ranked alternative slot suggestions, batch scheduling (`ordered` / `parallel`), rescheduling, cancellation, and evaluation feedback.
- **Analytics & Reporting:** Live KPIs, Chart.js visualizations, conflict detection logs, E1 sweep-line peak concurrency metric, and formula-safe CSV export.
- **Security:** `bcrypt` password hashing, JWT authentication, role-based middleware, HTTP security headers (`CSP`, `X-Frame-Options: DENY`), and login/registration rate limiting.

---

## 3. Four-Engine Architecture

| Engine ID | Subject | Folder | Core Responsibilities |
|---|---|---|---|
| **E1** | DSA Engine | `E1_Scheduling_Engine/` | Half-open intervals `[start, end)`, explicit stable Merge Sort, `IntervalIndex`, overlap classification, sweep-line peak concurrency, alternative slot ranking |
| **E2** | DBMS Engine | `E2_Database_Engine/` | MySQL2 connection pool, BCNF-verified schema (`migrations/001_schema_bcnf.sql`), repositories, validators, ACID transactions |
| **E3** | OS / Concurrent Booking Engine | `E3_Concurrent_Booking_Engine/` | Ordered resource locking (`lockManager.js`), `READ COMMITTED` transactions, E1 re-check under lock, rollback & notifications |
| **E4** | Web Technology Engine | `E4_Web_Application_Engine/` + `frontend/` | Express 5 REST API, JWT auth, RBAC, security middleware, and responsive modular ES-module frontend |

See [ENGINE_ARCHITECTURE.md](ENGINE_ARCHITECTURE.md) for dependency boundaries and booking invariants.

---

## 4. Technology Stack

- **Backend:** Node.js (v24+), Express 5, `mysql2`, `jsonwebtoken`, `bcrypt`, `dotenv`, `cors`
- **Database:** MySQL 8.0+ (InnoDB)
- **Frontend:** Vanilla HTML5, CSS3 (layered dark theme), modular ES6 JavaScript, Chart.js, Lucide Icons

---

## 5. Project Directory Structure

```text
Smart_campus_placement/
├── E1_Scheduling_Engine/           # Engine 1: DSA scheduling & interval algorithms
├── E2_Database_Engine/             # Engine 2: DBMS repositories, pool, transactions & BCNF SQL
├── E3_Concurrent_Booking_Engine/   # Engine 3: OS ordered locking & transactional booking
├── E4_Web_Application_Engine/      # Engine 4: Express REST API, auth, RBAC & middleware
├── frontend/                       # Modular ES-module browser UI
├── docs/                           # BCNF Verification Report & Sprint 2 Evidence Pack
├── scripts/                        # setup-env.js, init-db.js, seed.js, create-admin.js
├── tests/                          # Automated E1–E4 test suites (node --test)
├── server.js                       # Application entry point
├── db.js                           # Database pool export
├── package.json
└── .env.example
```

---

## 6. Database Setup & Environment Configuration

1. Copy `.env.example` to `.env` (or run the interactive setup helper):
   ```bash
   node scripts/setup-env.js
   ```
   Configure `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, and a 32+ character `JWT_SECRET` in `.env`. Never commit `.env`.

2. Initialize the BCNF-verified MySQL schema (11 tables, foreign keys, `CHECK` constraints):
   ```bash
   npm run init-db
   ```

3. Optionally seed initial demo data into an empty database:
   ```bash
   npm run seed
   ```

---

## 7. Installation, Running & Testing

```bash
# Install dependencies
npm install

# Start the web server (http://localhost:3000)
npm start

# Run the complete E1–E4 automated test suite
npm test
```

### Demo Accounts (When Seeded via `npm run seed`)
Default password is configured via `SEED_PASSWORD` in `.env` (defaults to `Campus@123` for local demo seeding only):
- **Admin:** `admin`
- **Placement Officer:** `officer`
- **Recruiter:** `recruiter`
- **Interviewer:** `interviewer`
- **Student:** `02FE24BCS169` (`02fe24bcs169@kletech.ac.in`)

---

## 8. Documentation

- [ENGINE_ARCHITECTURE.md](ENGINE_ARCHITECTURE.md) — Engine boundaries and booking invariants
- [docs/BCNF_VERIFICATION_REPORT.md](docs/BCNF_VERIFICATION_REPORT.md) — Mathematical BCNF verification of all 11 relations
- [docs/SPRINT2_EVIDENCE_AND_READINESS.md](docs/SPRINT2_EVIDENCE_AND_READINESS.md) — Sprint 2 traceability matrix, E1 complexity analysis, and defect/retest log
