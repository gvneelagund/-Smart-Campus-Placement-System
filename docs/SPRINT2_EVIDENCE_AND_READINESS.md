# Sprint 2 (Gate 3 / Review 4) Evidence & Engine Readiness Report

Aligned with **Chapter 5 — Sprint 2 Student Handbook** and **Gate 3 Review Rubrics** (`PI 1.3.3`, `12.1.3`, `12.2.1`, `8.1.2`).

---

## 1. Final Engine Numbering & Architecture

| Engine ID | Subject | Folder | Core Responsibility |
|---|---|---|---|
| **E1** | DSA Engine | `E1_Scheduling_Engine/` | Half-open intervals `[start, end)`, explicit stable Merge Sort, `IntervalIndex`, overlap classification, sweep-line peak concurrency, conflict detection, alternative slot ranking |
| **E2** | DBMS Engine | `E2_Database_Engine/` | MySQL2 connection pooling, BCNF-verified schema (`migrations/001_schema_bcnf.sql`), repositories, validators, ACID transactions |
| **E3** | OS / Concurrent Booking Engine | `E3_Concurrent_Booking_Engine/` | Ordered resource locking (`lockManager.js`), `READ COMMITTED` transactions, E1 re-check under lock, rollback on conflict/error, notifications |
| **E4** | Web Technology Engine | `E4_Web_Application_Engine/` + `frontend/` | Express REST API, JWT auth, RBAC, rate limiting, security headers, modular ES-module frontend |

---

## 2. E1 – DSA Engine Technical Defence Summary

- **Time-Interval Representation (`intervals.js`):** Half-open `[start, end)` in UTC-normalized naive milliseconds, preventing DST drift and guaranteeing back-to-back disjointness (`[09:00, 10:00)` and `[10:00, 11:00)` satisfy `S1 < E2 && S2 < E1` = `false`).
- **Explicit Merge Sort (`mergeSort` in `intervals.js`):** Guaranteed $O(n \log n)$ worst-case time, $O(n)$ auxiliary space, **stable** (`<= 0` comparison). Used in `IntervalIndex`, `mergeIntervals`, `sweepLinePeakConcurrency`, and alternative slot ranking in `schedulingService.js`.
- **Interval Overlap & Conflict Classification (`overlaps`, `classifyOverlap`, `intersectionMinutes`):**
  - `O(1)` predicate `a.start < b.end && b.start < a.end`.
  - Classifies geometry as `DISJOINT`, `EXACT_MATCH`, `FULL_CONTAINMENT`, or `PARTIAL_OVERLAP` and computes exact overlap duration in minutes.
- **Interval Indexing (`IntervalIndex`):** Builds in $O(n \log n)$ via `mergeSort` with prefix `maxEnd`; queries in $O(\log n + k)$ via binary search + backward walk bounded by `maxEnd > qStart`.
- **Alternative Slot Recommendation (`recommendWithContext`):**
  1. Computes `freeGaps` for student, interviewer, and each available room in $O(n \log n + n)$.
  2. Intersects free intervals via two-pointer `intersectGaps` in $O(|A| + |B|)$.
  3. Generates 15-minute `gridStarts` and ranks by inconvenience score (`|shift| + ROOM_CHANGE_PENALTY + ROOM_TYPE_PENALTY`) using `mergeSort`.
- **Batch Evaluation (`evaluateBatch`):** Evaluates up to 100 requests first-come-first-served using an in-memory `overlay` map so intra-batch conflicts are caught before E3 booking.
- **Sweep-Line Peak Concurrency (`sweepLinePeakConcurrency`):** Processes $2n$ events (`+1` at `start`, `-1` at `end`, sorting `-1` before `+1` at equal timestamps) in $O(n \log n)$ time and $O(n)$ space, respecting half-open semantics so back-to-back interviews yield peak `1`.
- **Key Edge Cases Covered:** Back-to-back boundary intervals, zero-length/inverted intervals, `< 15 min` duration rejection, weekend/working-hours boundaries, inactive interviewer / unavailable room / non-shortlisted application rejection.

---

## 3. Requirements → Code → Test Traceability Matrix

| Requirement / Capability | Engine & Implementation File | Test File & Case | Observed Result |
|---|---|---|---|
| Explicit stable Merge Sort & Interval algorithms | `E1_Scheduling_Engine/intervals.js` (`mergeSort`, `IntervalIndex`, `overlaps`, `classifyOverlap`, `sweepLinePeakConcurrency`) | `tests/e1.algorithms.test.js` (11 tests) + `test_engine1.py` (`TC-E1-01`–`27`) | **11/11 Passed** (Node), **27/27 Passed** (Python) |
| Conflict detection & alternative slot ranking | `E1_Scheduling_Engine/schedulingService.js` | `tests/e1.scheduling.test.js` (16 tests) | **16/16 Passed** |
| BCNF schema, constraints, CRUD & transactions | `E2_Database_Engine/migrations/001_schema_bcnf.sql`, `E2_Database_Engine/*` | `tests/e2.dbms.test.js` (16 tests) | **16/16 Passed** |
| Concurrent booking, locking, rollback & rescheduling | `E3_Concurrent_Booking_Engine/bookingService.js`, `lockManager.js` | `tests/e3.test.js` (21 tests: 20-way & 60-way race stress) | **21/21 Passed** |
| REST API, JWT auth, RBAC, security, reports & dashboards | `E4_Web_Application_Engine/*`, `frontend/*` | `tests/e4.test.js` (28 tests, incl. 10-way HTTP race & `awaiting_confirmation` regression) | **28/28 Passed** |
| Frontend UI & mobile/desktop responsiveness (`375px`, `768px`, `1280px`) | `frontend/js/*`, `frontend/css/styles.css` | Headless Chrome CDP verification scripts (not in `npm test`) | **Passed** (`0` JS/HTTP errors, `0` overflow) |

*Note on Missing Automated Coverage:* `npm test` covers all backend/engine APIs and algorithms (`92/92` tests); browser UI interactions are verified via headless Chrome CDP checks rather than a Playwright suite inside `package.json`.

---

## 4. Defect, Correction & Retest Register

| Defect ID | Observed Problem | Root Cause & Correction | Retest Result |
|---|---|---|---|
| **DEF-E2-01** | `companies and jobs: CRUD and rules` (`e2.dbms.test.js`) and `dependent rows block deletion` (`e4.test.js`) failed (`200` instead of `409`). | `fk_jobs_company` in `001_schema_bcnf.sql` used `ON DELETE CASCADE` instead of `ON DELETE RESTRICT`. Updated schema & live table to `ON DELETE RESTRICT`. | **Pass** (`npm test` passed after fix) |
| **DEF-E4-01** | `awaiting_confirmation` on Interviewer Dashboard counted past `Scheduled` interviews. | `E4_Web_Application_Engine/queries.js:162` used `SUM(status = 'Scheduled')` without `start_time >= NOW()`. Added `start_time >= NOW() AND status = 'Scheduled'` + regression test in `tests/e4.test.js`. | **Pass** (`28/28` in `e4.test.js`) |
| **DEF-FE-01** | Sidebar navigation and 7 entity tables did not render initially; 409 conflict details showed `[object Object]`. | Fixed `children.flat(Infinity)` in `ui.js`, `container.append(...)` in `entities.js`, `PUT` vs `PATCH` methods, and `data.error` unwrapping in `api.js`. | **Pass** (Headless Chrome audit `0` errors) |

---

## 5. Observed Test Execution Summary

| Suite | Command | Result |
|---|---|---|
| Full E1–E4 Node.js Suite | `npm test` (`node --test tests/*.test.js`) | **92 / 92 Passed (0 Failed)** |
| Python E1 DSA Suite | `python test_engine1.py` | **27 / 27 Passed (0 Failed)** |
