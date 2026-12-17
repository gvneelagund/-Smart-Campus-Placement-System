# Engine Architecture and Responsibility Boundaries

## Academic engine order and source folders

| Academic ID | Subject | Retained source folder | Owns |
|---|---|---|---|
| Engine 1 | DSA | `E1_Scheduling_Engine` | Time interval algorithms, overlap checks, availability analysis, alternative-slot generation and ranking |
| Engine 2 | DBMS | `E2_Database_Engine` | SQL access, repositories, schema validation, transactions and durable data |
| Engine 3 | OS | `E3_Concurrent_Booking_Engine` | Mutual exclusion, lock ordering, concurrent booking safety, commit/rollback orchestration |
| Engine 4 | Web Technology | `E4_Web_Application_Engine` | HTTP endpoints, middleware, authentication, authorization and browser-facing integration |

Folder prefixes match the academic engine order, while the descriptive names are retained: Scheduling, Database, Concurrent Booking and Web Application.

## Dependency direction

- Web Technology may call DBMS repositories, DSA scheduling functions and OS booking operations through their public entry points.
- OS booking operations call DSA to re-check availability while holding the required resource locks, and call DBMS transaction/repository operations to persist state.
- DSA may read schedule/availability data through its availability repository and DBMS layer, but its availability/recommendation operations remain advisory.
- DBMS is the persistence foundation. It should not depend on the Web Technology layer.
- Browser code communicates with the Web Technology API; it must not connect directly to MySQL.

## Booking invariant

A slot is not reserved merely because the DSA engine reports it as available. All create/reschedule operations must pass through the OS booking service, which obtains resource locks, rechecks availability, writes within a database transaction and commits only if the recheck succeeds. Failures must roll back.

## Current source boundaries and integration status

- `E1_Scheduling_Engine` contains the JavaScript scheduling implementation included in the teammate ZIP.
- The original separately maintained Python DSA module is not present in this ZIP. It is therefore not represented as integrated code here. Preserve it as the user's original DSA work and decide on a separately tested integration approach before claiming a cross-language integration.
- `E2_Database_Engine`, `E3_Concurrent_Booking_Engine` and `E4_Web_Application_Engine` retain their current source paths.

## Known follow-up validation

1. Verify the database schema/migration sequence against a clean MySQL database; the current project README refers to Step B and Step C migrations, but those migration files are not present in the supplied ZIP.
2. Run the standalone DSA algorithm suite independently.
3. Run DBMS, OS and Web Technology integration tests only after configuring a disposable test database and applying the complete schema.
4. Confirm every booking write route goes through the OS booking service; avoid direct schedule repository writes for booking/rescheduling.
5. Keep `.env`, local credentials and `node_modules` out of source-control and distributable project archives.
