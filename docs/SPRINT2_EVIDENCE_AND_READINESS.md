# Sprint 2 (Gate 3 / Review 4) Evidence & Engine Readiness Report

## 1. Final Engine Numbering & Architecture

| Engine ID | Subject | Folder | Core Responsibility |
|---|---|---|---|
| **E1** | DSA Engine | `E1_Scheduling_Engine/` | Half-open intervals `[start, end)`, explicit stable Merge Sort, `IntervalIndex`, overlap classification, conflict detection, alternative slot & room ranking |
| **E2** | DBMS Engine | `E2_Database_Engine/` | MySQL2 connection pooling, BCNF-verified schema (`migrations/001_schema_bcnf.sql`), repositories, input validators, transactions |
| **E3** | OS / Concurrent Booking Engine | `E3_Concurrent_Booking_Engine/` | Ordered resource locking (`lockManager.js`), `READ COMMITTED` transactions, E1 re-check under lock, rollback on conflict/error, notifications |
| **E4** | Web Technology Engine | `E4_Web_Application_Engine/` + `frontend/` | Express REST API, JWT auth, RBAC, rate limiting, security headers, and fresh modular ES-module frontend |

---

## 2. E1 – DSA Engine Technical Defence Summary

- **Interval Representation:** Half-open `[start, end)` in UTC-normalized naive milliseconds (`intervals.js`), preventing DST drift and guaranteeing back-to-back disjointness (`[09:00, 10:00)` and `[10:00, 11:00)` satisfy `S1 < E2 && S2 < E1` = `false`).
- **Explicit Merge Sort (`mergeSort` in `intervals.js`):** Guaranteed $O(n \log n)$ worst-case time, $O(n)$ auxiliary space, **stable** (uses `<= 0` comparison). Used in `IntervalIndex`, `mergeIntervals`, and ranking alternative slots in `schedulingService.js`.
- **Overlap Indexing (`IntervalIndex`):** Builds in $O(n \log n)$ via `mergeSort` with prefix `maxEnd` array; queries in $O(\log n + k)$ via binary search + backward scan bounded by `maxEnd > qStart`.
- **Overlap Geometry Classification (`classifyOverlap`, `intersectionMinutes`):** Classifies conflicts as `DISJOINT`, `EXACT_MATCH`, `FULL_CONTAINMENT`, or `PARTIAL_OVERLAP` and computes exact overlap minutes.
- **Alternative Slot & Room Recommendation (`recommendWithContext`):**
  1. Computes `freeGaps` for student, interviewer, and each available room in $O(n \log n + n)$.
  2. Intersects free intervals via two-pointer `intersectGaps` in $O(|A| + |B|)$.
  3. Generates 15-minute grid starts (`gridStarts`) and ranks by inconvenience penalty (`|shift| + ROOM_CHANGE_PENALTY + ROOM_TYPE_PENALTY`) using `mergeSort`.

---

## 3. Observed Test Execution Results (Genuine)

| Suite | Command | Result | Notes |
|---|---|---|---|
| **E1 Node.js DSA Suite** | `node --test tests/e1.algorithms.test.js` | **10 / 10 Passed** | Covers date-time round-trip, overlap truth table, `IntervalIndex` vs brute-force (500 random sets), `mergeIntervals`, `freeGaps`, `intersectGaps`, `gridStarts`, `mergeSort` stability, `classifyOverlap`, `intersectionMinutes` |
| **E1 Python DSA Suite** | `python test_engine1.py` | **27 / 27 Passed** | Original `engine1_dsa.py` suite (`TC-E1-01` through `TC-E1-27`) |
| **Full E1–E4 Node.js Test Suite** | `npm test` (`node --test tests/*.test.js`) | **90 / 90 Passed** | All 5 suites (`e1.algorithms`, `e1.scheduling`, `e2.dbms`, `e3`, `e4`) executed against live MySQL `smart_campus_placement` |

### Defect, Root Cause & Retest Record

- **Defect ID:** `DEF-E2-01` (discovered during initial `npm test` run: `88/90` passed, `2` failed).
- **Failed Tests:** `companies and jobs: CRUD and rules` (`tests/e2.dbms.test.js:130`) and `officer manages companies, interviewers and rooms; dependent rows block deletion` (`tests/e4.test.js:319`).
- **Root Cause:** `fk_jobs_company` in `001_schema_bcnf.sql` was defined with `ON DELETE CASCADE`, allowing company deletion to cascade-delete jobs instead of raising a referential integrity conflict (`409 Conflict`).
- **Correction:** Changed `fk_jobs_company` to `ON DELETE RESTRICT` in `001_schema_bcnf.sql` and altered the live `jobs` table.
- **Retest Result:** Re-ran `npm test` — **90 / 90 Passed (0 Failed)**.

---

## 4. Setup & Run Instructions

1. Navigate to `Smart_campus_placement/Smart_campus_placement/`.
2. Copy `.env.example` to `.env` and set `DB_PASSWORD` (your MySQL `root` password) and a 32+ char `JWT_SECRET`.
3. Initialize the BCNF-verified MySQL schema:
   ```bash
   npm run init-db
   ```
4. Seed demo data (optional, only on an empty DB):
   ```bash
   npm run seed
   ```
5. Run the full test suite:
   ```bash
   npm test
   ```
6. Start the server:
   ```bash
   npm start
   ```
   Open `http://localhost:3000`.
