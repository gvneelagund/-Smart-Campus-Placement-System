# OS Engine — Concurrent Booking and Synchronization

Academic subject: Operating Systems (OS). Existing implementation folder: `E3_Concurrent_Booking_Engine` (kept unchanged).

Every operation that creates or moves an interview goes through this engine. Each one is a single
database transaction at READ COMMITTED: lock, re-check availability (E2), write, COMMIT; any
failure means ROLLBACK and nothing is left behind.

## Files
| File | Purpose |
|---|---|
| `bookingService.js` | `bookInterview`, `bookMany`, `rescheduleInterview`, `changeStatus` (+ `confirmInterview`, `rejectInterview`, `cancelInterview`, `markNoShow`, `completeInterview`) |
| `lockManager.js` | Row locks in a fixed order |
| `notify.js` | Notifications written inside the same transaction |
| `errors.js` | `BookingConflictError` (409, carries conflicts and alternatives), `InvalidTransitionError` (409) |
| `index.js` | Entry point: `require("./E3_Concurrent_Booking_Engine")` |

## How a booking stays safe
1. Validate the request (no lock held yet).
2. `BEGIN` at READ COMMITTED.
3. `SELECT ... FOR UPDATE` on the **student, interviewer and room** rows, always in that order.
   Requests sharing any of them queue up; requests sharing none run in parallel.
4. Re-run E2's availability check. Because the locks are held, nobody can book those resources
   between the check and the insert, and READ COMMITTED means the check sees everything committed
   while this request waited.
5. Insert the schedule, mark the application "Interview Scheduled", notify the student and interviewer.
6. `COMMIT`. A conflict or any error means `ROLLBACK`; alternatives are then computed outside the transaction.

## Why there is no deadlock
Locks are always taken as `schedule row -> student -> interviewer -> room`. A deadlock needs two
transactions waiting on each other in opposite orders; a fixed order rules that out. E1's
`withTransaction` still retries a deadlock victim (up to 3 times) as a safety net. In testing
MariaDB reported 0 deadlocks.

## Rules worth knowing
- Use only the `conn` you are given inside a transaction. Taking another pool connection while holding locks can starve the pool.
- Never call `E1.schedules.create()` or `update()` directly to book or move an interview: it skips the locks and the check.
- Status changes: `Scheduled -> Confirmed | Rejected | Cancelled | Completed | No Show`, `Confirmed -> Completed | Cancelled | No Show`. All other states are final; a freed slot is booked again as a new booking.
- Cancelling the last active interview of an application returns it to "Shortlisted".
- Rescheduling resets the interview to "Scheduled" (needs confirming again) and expires old suggestions.
- `bookMany` default mode runs requests simultaneously (the database's lock queue decides winners); `mode: "ordered"` runs them in order so earlier requests win.

## Limits
- The guarantee holds for all bookings made through this engine on one MySQL/MariaDB database. It cannot stop someone editing `schedules` by hand in phpMyAdmin.
- A request that waits longer than `innodb_lock_wait_timeout` (50 s by default) fails and is retried as a deadlock-type error.
