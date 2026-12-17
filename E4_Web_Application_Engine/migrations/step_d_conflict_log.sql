-- Step D: history of detected scheduling conflicts (feeds the dashboard's conflict count and alerts).
-- No foreign keys to applications/interviewers/rooms on purpose: the log must survive deletions.
USE smart_campus_placement;

CREATE TABLE IF NOT EXISTS conflict_log (
  conflict_id    INT(11) NOT NULL AUTO_INCREMENT PRIMARY KEY,
  created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  source         VARCHAR(20) NOT NULL,
  user_id        INT(11) NULL,
  application_id INT(11) NOT NULL,
  interviewer_id INT(11) NOT NULL,
  room_id        INT(11) NOT NULL,
  start_time     DATETIME NOT NULL,
  end_time       DATETIME NOT NULL,
  conflict_types VARCHAR(100) NOT NULL,
  KEY idx_conflict_created (created_at),
  CONSTRAINT chk_conflict_source CHECK (source IN ('check','booking')),
  CONSTRAINT fk_conflict_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE SET NULL
) ENGINE=InnoDB;
