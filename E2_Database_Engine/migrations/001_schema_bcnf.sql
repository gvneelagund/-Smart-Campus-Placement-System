-- Smart Campus Placement Management and Interview Scheduling System
-- Engine 2 (DBMS): Complete BCNF-Verified MySQL 8.0+ Schema & Constraints
-- Safe to run repeatedly (CREATE DATABASE IF NOT EXISTS / CREATE TABLE IF NOT EXISTS).

CREATE DATABASE IF NOT EXISTS smart_campus_placement
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE smart_campus_placement;

-- 1. Students
CREATE TABLE IF NOT EXISTS students (
  student_id   INT AUTO_INCREMENT PRIMARY KEY,
  name         VARCHAR(100) NOT NULL,
  email        VARCHAR(100) NOT NULL UNIQUE,
  phone        VARCHAR(20) NULL,
  department   VARCHAR(100) NULL,
  semester     INT NULL,
  cgpa         DECIMAL(4,2) NULL,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_students_semester CHECK (semester IS NULL OR (semester >= 1 AND semester <= 12)),
  CONSTRAINT chk_students_cgpa CHECK (cgpa IS NULL OR (cgpa >= 0 AND cgpa <= 10))
) ENGINE=InnoDB;

-- 2. Companies
CREATE TABLE IF NOT EXISTS companies (
  company_id   INT AUTO_INCREMENT PRIMARY KEY,
  company_name VARCHAR(150) NOT NULL,
  email        VARCHAR(100) NULL UNIQUE,
  phone        VARCHAR(20) NULL,
  address      VARCHAR(255) NULL,
  status       VARCHAR(20) NOT NULL DEFAULT 'Active',
  CONSTRAINT chk_companies_status CHECK (status IN ('Active', 'Inactive'))
) ENGINE=InnoDB;

-- 3. Jobs
CREATE TABLE IF NOT EXISTS jobs (
  job_id               INT AUTO_INCREMENT PRIMARY KEY,
  company_id           INT NOT NULL,
  job_title            VARCHAR(150) NOT NULL,
  description          TEXT NULL,
  eligibility_criteria TEXT NULL,
  minimum_cgpa         DECIMAL(4,2) NULL,
  application_deadline DATE NULL,
  status               VARCHAR(20) NOT NULL DEFAULT 'Open',
  KEY idx_jobs_company (company_id),
  KEY idx_jobs_status_deadline (status, application_deadline),
  CONSTRAINT chk_jobs_cgpa CHECK (minimum_cgpa IS NULL OR (minimum_cgpa >= 0 AND minimum_cgpa <= 10)),
  CONSTRAINT chk_jobs_status CHECK (status IN ('Open', 'Closed')),
  CONSTRAINT fk_jobs_company FOREIGN KEY (company_id) REFERENCES companies(company_id) ON DELETE RESTRICT
) ENGINE=InnoDB;

-- 4. Applications
CREATE TABLE IF NOT EXISTS applications (
  application_id   INT AUTO_INCREMENT PRIMARY KEY,
  student_id       INT NOT NULL,
  job_id           INT NOT NULL,
  application_date DATE NOT NULL,
  status           VARCHAR(30) NOT NULL DEFAULT 'Applied',
  resume_path      VARCHAR(255) NULL,
  UNIQUE KEY uq_app_student_job (student_id, job_id),
  KEY idx_app_job_status (job_id, status),
  CONSTRAINT chk_applications_status CHECK (status IN ('Applied', 'Shortlisted', 'Rejected', 'Interview Scheduled', 'Selected', 'Withdrawn')),
  CONSTRAINT fk_app_student FOREIGN KEY (student_id) REFERENCES students(student_id) ON DELETE CASCADE,
  CONSTRAINT fk_app_job FOREIGN KEY (job_id) REFERENCES jobs(job_id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 5. Interviewers
CREATE TABLE IF NOT EXISTS interviewers (
  interviewer_id INT AUTO_INCREMENT PRIMARY KEY,
  name           VARCHAR(100) NOT NULL,
  email          VARCHAR(100) NOT NULL UNIQUE,
  department     VARCHAR(100) NULL,
  phone          VARCHAR(20) NULL,
  status         VARCHAR(20) NOT NULL DEFAULT 'Active',
  CONSTRAINT chk_interviewers_status CHECK (status IN ('Active', 'Inactive'))
) ENGINE=InnoDB;

-- 6. Rooms
CREATE TABLE IF NOT EXISTS rooms (
  room_id   INT AUTO_INCREMENT PRIMARY KEY,
  room_name VARCHAR(100) NOT NULL UNIQUE,
  location  VARCHAR(150) NULL,
  capacity  INT NULL,
  room_type VARCHAR(50) NULL,
  status    VARCHAR(20) NOT NULL DEFAULT 'Available',
  CONSTRAINT chk_rooms_capacity CHECK (capacity IS NULL OR capacity >= 1),
  CONSTRAINT chk_rooms_status CHECK (status IN ('Available', 'Unavailable', 'Maintenance'))
) ENGINE=InnoDB;

-- 7. Users
CREATE TABLE IF NOT EXISTS users (
  user_id        INT AUTO_INCREMENT PRIMARY KEY,
  username       VARCHAR(100) NOT NULL UNIQUE,
  email          VARCHAR(100) NOT NULL UNIQUE,
  password_hash  VARCHAR(255) NOT NULL,
  role           VARCHAR(30) NOT NULL,
  status         VARCHAR(20) NOT NULL DEFAULT 'Active',
  student_id     INT NULL UNIQUE,
  company_id     INT NULL UNIQUE,
  interviewer_id INT NULL UNIQUE,
  created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_users_role CHECK (role IN ('Admin', 'Student', 'Recruiter', 'PlacementOfficer', 'Interviewer')),
  CONSTRAINT chk_users_status CHECK (status IN ('Active', 'Inactive', 'Suspended')),
  CONSTRAINT fk_users_student FOREIGN KEY (student_id) REFERENCES students(student_id) ON DELETE CASCADE,
  CONSTRAINT fk_users_company FOREIGN KEY (company_id) REFERENCES companies(company_id) ON DELETE CASCADE,
  CONSTRAINT fk_users_interviewer FOREIGN KEY (interviewer_id) REFERENCES interviewers(interviewer_id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 8. Schedules
CREATE TABLE IF NOT EXISTS schedules (
  schedule_id    INT AUTO_INCREMENT PRIMARY KEY,
  application_id INT NOT NULL,
  interviewer_id INT NOT NULL,
  room_id        INT NOT NULL,
  start_time     DATETIME NOT NULL,
  end_time       DATETIME NOT NULL,
  interview_type VARCHAR(30) NOT NULL DEFAULT 'Technical',
  status         VARCHAR(20) NOT NULL DEFAULT 'Scheduled',
  created_by     INT NULL,
  created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  result         VARCHAR(20) NULL,
  rating         INT NULL,
  feedback       TEXT NULL,
  KEY idx_sched_interviewer_time (interviewer_id, start_time, end_time),
  KEY idx_sched_room_time (room_id, start_time, end_time),
  KEY idx_sched_app_status (application_id, status),
  CONSTRAINT chk_schedules_time CHECK (end_time > start_time),
  CONSTRAINT chk_schedules_status CHECK (status IN ('Scheduled', 'Confirmed', 'Rejected', 'Completed', 'Cancelled', 'No Show')),
  CONSTRAINT chk_schedules_result CHECK (result IS NULL OR result IN ('Pass', 'Fail', 'On Hold')),
  CONSTRAINT chk_schedules_rating CHECK (rating IS NULL OR (rating >= 1 AND rating <= 5)),
  CONSTRAINT fk_sched_application FOREIGN KEY (application_id) REFERENCES applications(application_id) ON DELETE CASCADE,
  CONSTRAINT fk_sched_interviewer FOREIGN KEY (interviewer_id) REFERENCES interviewers(interviewer_id) ON DELETE RESTRICT,
  CONSTRAINT fk_sched_room FOREIGN KEY (room_id) REFERENCES rooms(room_id) ON DELETE RESTRICT,
  CONSTRAINT fk_sched_created_by FOREIGN KEY (created_by) REFERENCES users(user_id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- 9. Alternative Slots
CREATE TABLE IF NOT EXISTS alternativeslots (
  alternative_id        INT AUTO_INCREMENT PRIMARY KEY,
  schedule_id           INT NOT NULL,
  suggested_room_id     INT NOT NULL,
  suggested_start_time  DATETIME NOT NULL,
  suggested_end_time    DATETIME NOT NULL,
  recommendation_status VARCHAR(20) NOT NULL DEFAULT 'Suggested',
  created_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_alt_schedule (schedule_id, recommendation_status),
  CONSTRAINT chk_alt_time CHECK (suggested_end_time > suggested_start_time),
  CONSTRAINT chk_alt_status CHECK (recommendation_status IN ('Suggested', 'Accepted', 'Rejected', 'Expired')),
  CONSTRAINT fk_alt_schedule FOREIGN KEY (schedule_id) REFERENCES schedules(schedule_id) ON DELETE CASCADE,
  CONSTRAINT fk_alt_room FOREIGN KEY (suggested_room_id) REFERENCES rooms(room_id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 10. Notifications
CREATE TABLE IF NOT EXISTS notifications (
  notification_id INT AUTO_INCREMENT PRIMARY KEY,
  user_id         INT NOT NULL,
  message         VARCHAR(255) NOT NULL,
  is_read         TINYINT(1) NOT NULL DEFAULT 0,
  created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_notif_user_read (user_id, is_read, created_at),
  CONSTRAINT fk_notif_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 11. Conflict Log
CREATE TABLE IF NOT EXISTS conflict_log (
  conflict_id    INT AUTO_INCREMENT PRIMARY KEY,
  created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  source         VARCHAR(20) NOT NULL,
  user_id        INT NULL,
  application_id INT NOT NULL,
  interviewer_id INT NOT NULL,
  room_id        INT NOT NULL,
  start_time     DATETIME NOT NULL,
  end_time       DATETIME NOT NULL,
  conflict_types VARCHAR(100) NOT NULL,
  KEY idx_conflict_created (created_at),
  CONSTRAINT chk_conflict_source CHECK (source IN ('check', 'booking')),
  CONSTRAINT fk_conflict_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE SET NULL
) ENGINE=InnoDB;
