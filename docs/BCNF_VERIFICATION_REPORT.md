# Boyce–Codd Normal Form (BCNF) Verification Report

**Engine:** E2 – DBMS Engine (`E2_Database_Engine`)  
**Schema File:** `E2_Database_Engine/migrations/001_schema_bcnf.sql`  
**RDBMS:** MySQL 8.0+ (InnoDB)  

## Verification Criterion

A relation $R$ is in **Boyce–Codd Normal Form (BCNF)** if and only if for every non-trivial functional dependency $X \to Y$ holding on $R$ (where $Y \not\subseteq X$), $X$ is a **superkey** of $R$.

---

## Relation-by-Relation Mathematical Verification

### 1. `students`
- **Attributes:** `{student_id, name, email, phone, department, semester, cgpa, created_at}`
- **Candidate Keys:** `{student_id}`, `{email}` (`UNIQUE`)
- **Non-trivial FDs:**
  - `student_id -> name, email, phone, department, semester, cgpa, created_at` (LHS is a superkey)
  - `email -> student_id, name, phone, department, semester, cgpa, created_at` (LHS is a superkey)
- **BCNF Status:** **Satisfied (No violations)**

### 2. `companies`
- **Attributes:** `{company_id, company_name, email, phone, address, status}`
- **Candidate Keys:** `{company_id}` (and `{email}` where `email IS NOT NULL`, enforced by `UNIQUE`)
- **Non-trivial FDs:**
  - `company_id -> company_name, email, phone, address, status` (LHS is a superkey)
  - `email -> company_id, company_name, phone, address, status` (LHS is a superkey on non-null emails)
- **BCNF Status:** **Satisfied (No violations)**

### 3. `jobs`
- **Attributes:** `{job_id, company_id, job_title, description, eligibility_criteria, minimum_cgpa, application_deadline, status}`
- **Candidate Keys:** `{job_id}`
- **Non-trivial FDs:**
  - `job_id -> company_id, job_title, description, eligibility_criteria, minimum_cgpa, application_deadline, status` (LHS is a superkey)
  - No FDs hold from `company_id` or `job_title` to other attributes (a company can post multiple jobs with different titles, cutoffs, or deadlines).
- **BCNF Status:** **Satisfied (No violations)**

### 4. `applications`
- **Attributes:** `{application_id, student_id, job_id, application_date, status, resume_path}`
- **Candidate Keys:** `{application_id}`, `{student_id, job_id}` (`UNIQUE KEY uq_app_student_job`)
- **Non-trivial FDs:**
  - `application_id -> student_id, job_id, application_date, status, resume_path` (LHS is a superkey)
  - `{student_id, job_id} -> application_id, application_date, status, resume_path` (LHS is a superkey)
- **BCNF Status:** **Satisfied (No violations)**

### 5. `interviewers`
- **Attributes:** `{interviewer_id, name, email, department, phone, status}`
- **Candidate Keys:** `{interviewer_id}`, `{email}` (`UNIQUE`)
- **Non-trivial FDs:**
  - `interviewer_id -> name, email, department, phone, status` (LHS is a superkey)
  - `email -> interviewer_id, name, department, phone, status` (LHS is a superkey)
- **BCNF Status:** **Satisfied (No violations)**

### 6. `rooms`
- **Attributes:** `{room_id, room_name, location, capacity, room_type, status}`
- **Candidate Keys:** `{room_id}`, `{room_name}` (`UNIQUE`)
- **Non-trivial FDs:**
  - `room_id -> room_name, location, capacity, room_type, status` (LHS is a superkey)
  - `room_name -> room_id, location, capacity, room_type, status` (LHS is a superkey)
- **BCNF Status:** **Satisfied (No violations)**

### 7. `users`
- **Attributes:** `{user_id, username, email, password_hash, role, status, student_id, company_id, interviewer_id, created_at}`
- **Candidate Keys:** `{user_id}`, `{username}`, `{email}` (and on the respective non-null subsets: `{student_id}`, `{company_id}`, `{interviewer_id}`, each `UNIQUE`)
- **Non-trivial FDs:**
  - `user_id -> all attributes` (superkey)
  - `username -> all attributes` (superkey)
  - `email -> all attributes` (superkey)
  - `student_id -> role` (when non-null, `role = 'Student'`; `{student_id}` is `UNIQUE`, hence a superkey for that subset). Same for `company_id` and `interviewer_id`.
- **BCNF Status:** **Satisfied (No violations)**. Disjoint role-profile specialization is enforced by `userRepository.js` (`validateRoleLinks`) and `UNIQUE` foreign keys.

### 8. `schedules`
- **Attributes:** `{schedule_id, application_id, interviewer_id, room_id, start_time, end_time, interview_type, status, created_by, created_at, result, rating, feedback}`
- **Candidate Keys:** `{schedule_id}`
- **Non-trivial FDs:**
  - `schedule_id -> all attributes` (superkey)
  - Note: `{application_id, start_time}` is not a key across all rows because cancelled/rejected/no-show schedules remain in history.
- **BCNF Status:** **Satisfied (No violations)**

### 9. `alternativeslots`
- **Attributes:** `{alternative_id, schedule_id, suggested_room_id, suggested_start_time, suggested_end_time, recommendation_status, created_at}`
- **Candidate Keys:** `{alternative_id}`
- **Non-trivial FDs:**
  - `alternative_id -> schedule_id, suggested_room_id, suggested_start_time, suggested_end_time, recommendation_status, created_at` (superkey)
- **BCNF Status:** **Satisfied (No violations)**

### 10. `notifications`
- **Attributes:** `{notification_id, user_id, message, is_read, created_at}`
- **Candidate Keys:** `{notification_id}`
- **Non-trivial FDs:**
  - `notification_id -> user_id, message, is_read, created_at` (superkey)
- **BCNF Status:** **Satisfied (No violations)**

### 11. `conflict_log`
- **Attributes:** `{conflict_id, created_at, source, user_id, application_id, interviewer_id, room_id, start_time, end_time, conflict_types}`
- **Candidate Keys:** `{conflict_id}`
- **Non-trivial FDs:**
  - `conflict_id -> all attributes` (superkey)
- **BCNF Status:** **Satisfied (No FD violations)**. Note: `conflict_types` stores a diagnostic summary string (e.g., `"student,room"`) for append-only audit logging; no non-superkey FD exists, and it is intentionally decoupled from FKs (`step_d_conflict_log.sql`) so audit history survives entity deletions.

---

## Conclusion

All **11 relations** in `E2_Database_Engine/migrations/001_schema_bcnf.sql` satisfy **Boyce–Codd Normal Form (BCNF)**. No unnecessary decomposition was performed, preserving referential integrity and full compatibility with `E1_Scheduling_Engine`, `E2_Database_Engine`, `E3_Concurrent_Booking_Engine`, and `E4_Web_Application_Engine`.
