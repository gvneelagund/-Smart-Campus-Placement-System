# DSA Engine — Scheduling and Conflict Detection

Academic subject: Data Structures and Algorithms (DSA). Existing implementation folder: `E1_Scheduling_Engine` (kept unchanged).

Advisory and read-only: it tells you whether a slot is free, which bookings conflict, and what to
try instead. It never books anything. E3 does the actual booking safely under concurrency.

## Files
| File | Purpose |
|---|---|
| `intervals.js` | Pure algorithms (no database): overlap rule, interval index, merge, free gaps, intersection, grid starts |
| `availabilityRepository.js` | Read-only SQL: busy time ranges per student, interviewer and room (parameterized) |
| `schedulingService.js` | The public functions listed below |
| `config.js` | Working hours, durations, grid, ranking weights |
| `index.js` | Entry point: `require("./E1_Scheduling_Engine")` |

## Public functions
| Function | What it does |
|---|---|
| `checkAvailability(request, options, conn)` | Detects student, interviewer and room conflicts for one requested slot |
| `recommendAlternatives(request, options, conn)` | Ranked alternative slots (other times, days and rooms) |
| `evaluateRequest(request, options, conn)` | Check plus alternatives in one call (the scheduling screen) |
| `evaluateBatch(requests, options, conn)` | Many requests at once, first-come-first-served, conflicts inside the batch caught |
| `recommendForSchedule(scheduleId, options, conn)` | Suggest and store alternatives for an existing interview (reschedule) |

A request is `{ application_id, interviewer_id, room_id, start_time, end_time }`.
Conflicts come back as data; an invalid request (bad format, past, outside working hours,
wrong duration) throws a `ValidationError`.

## Algorithms and time complexity
Let n = bookings in the search window, k = bookings that overlap, D = days searched,
R = rooms, c = candidate starts per free gap, C = total candidates, m = requests in a batch.

| Step | Algorithm | Time |
|---|---|---|
| Conflict rule | Half-open intervals: conflict iff `S1 < E2 AND S2 < E1` | O(1) |
| Find overlapping bookings | Sort by start, binary search for the last booking starting before the query ends, then walk backward using prefix maximum end values | O(n log n) build; O(log n + k) in the disjoint-interval case, O(n + k) worst case for heavily overlapping intervals |
| Free time of a resource | Merge busy intervals, one sweep for gaps | O(n log n) |
| Time when student AND interviewer AND room are free | Two-pointer intersection of sorted gap lists | O(a + b) per pair |
| Candidate slots | Grid starts (15 min) inside each common gap | O(gap / 15 min) |
| Ranking | Score = minutes away from the request + 45 if another room + 10 if another room type; sort | O(C log C) |
| Whole recommendation | | O(D · R · (n + c) + C log C) |
| Batch | Overlay of accepted requests checked per request | O(m²) worst case |

## Discrete mathematics used
- Intervals as half-open sets `[s, e)`; overlap is non-empty intersection, which is equivalent to `S1 < E2 AND S2 < E1`.
- Free time is the set complement of the union of busy intervals; "everyone free" is set intersection.
- Greedy first-come-first-served for batches: the result depends on the order given.

## Limits (by design)
- Two officers can both be told a slot is free. Only E3's locked transaction decides who gets it.
- Alternatives keep the same interviewer; they change time, day and room.
- Times are wall-clock (no time zones), matching MySQL DATETIME.
