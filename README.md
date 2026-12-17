# Smart Campus Placement Management and Interview Scheduling System

A web application for managing campus placement activities, applications, interview schedules, conflict detection, and alternative-slot recommendations.

## Academic engine mapping

The project has four academic contributions. Folder prefixes now follow the academic engine order; descriptive folder names such as `Scheduling_Engine` are retained.

| Academic engine | Subject / responsibility | Folder name | Main implementation |
|---|---|---|---|
| Engine 1 | **DSA — Scheduling and Conflict Detection** | `E1_Scheduling_Engine/` | Interval operations, overlap detection, availability analysis, alternative-slot generation and ranking |
| Engine 2 | **DBMS — Database Management** | `E2_Database_Engine/` | MySQL connection pool, repositories, validation, transactions and persistence |
| Engine 3 | **OS — Synchronization and Concurrency** | `E3_Concurrent_Booking_Engine/` | Resource locking, transactional booking, concurrent request coordination and rollback |
| Engine 4 | **Web Technology — Application and API** | `E4_Web_Application_Engine/` | Express REST API, middleware, authentication, routes and browser interface integration |

**Naming rule:** folder prefixes match the academic engine order: `E1_` is DSA, `E2_` is DBMS, `E3_` is OS and `E4_` is Web Technology.

## End-to-end workflow

1. The Web Technology layer receives a placement officer's interview request.
2. The DBMS layer supplies the relevant application, student, interviewer, room and schedule data.
3. The DSA Scheduling Engine checks availability and identifies conflicts; if needed, it recommends alternative slots. Recommendations are advisory and are not booked automatically.
4. The OS layer coordinates competing booking attempts by locking the required resources and rechecking availability inside a transaction.
5. The DBMS layer persists the confirmed booking and related state changes.
6. The Web Technology layer returns the result to the browser.

Only the OS booking path should create or move interview bookings. A read-only availability check from the DSA Scheduling Engine is not a reservation guarantee by itself.

## Project structure

```text
Smart_campus_placement/
├── E2_Database_Engine/             # DBMS (academic Engine 2)
├── E1_Scheduling_Engine/           # DSA (academic Engine 1; user's contribution)
├── E3_Concurrent_Booking_Engine/   # OS (academic Engine 3)
├── E4_Web_Application_Engine/      # Web Technology (academic Engine 4)
├── public/                         # Browser UI
├── scripts/                        # Admin and demo-data scripts
├── tests/                           # Automated tests
├── server.js
├── package.json
└── .env.example
```

## Setup

Requirements: Node.js (current LTS recommended) and MySQL/MariaDB.

```bash
npm install
```

Create a local `.env` file using `.env.example` as a template, then configure the database and strong JWT secret. Never commit `.env` or share its values.

```bash
node server.js
```

The application defaults to `http://localhost:3000`.

## Tests

Run the standalone DSA algorithm tests:

```bash
node --test tests/e1.algorithms.test.js
```

Run the full suite after configuring a test database and applying all required schema migrations:

```bash
npm test
```

The DBMS, OS and Web Technology integration tests require a working database and the schema expected by the test suite. A successful standalone algorithm test run must not be presented as proof that the full application has passed integration testing.

## Important implementation boundary

The current ZIP contains the JavaScript scheduling implementation in `E1_Scheduling_Engine`. The separately maintained original Python DSA module is not included in this ZIP. This documentation preserves the DSA ownership/mapping but does not claim that the Python module has been integrated into this Node.js application. Reconciliation or a language-boundary adapter should be handled as a separate, tested integration step rather than silently replacing either implementation.
