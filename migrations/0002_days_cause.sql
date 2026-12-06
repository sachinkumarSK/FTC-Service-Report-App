-- Cause found, time on site, and work spread over several days in ONE report.
--   days: later days of the same job, JSON [{ date, service_person, assistants: [..], time_in, time_out, work_done }]
--         (day 1 is the report's own date, team and work). The report stays "pending" until it is completed.
ALTER TABLE reports ADD COLUMN cause TEXT NOT NULL DEFAULT '';
ALTER TABLE reports ADD COLUMN time_in TEXT NOT NULL DEFAULT '';
ALTER TABLE reports ADD COLUMN time_out TEXT NOT NULL DEFAULT '';
ALTER TABLE reports ADD COLUMN days TEXT NOT NULL DEFAULT '[]';
ALTER TABLE reports ADD COLUMN last_date TEXT NOT NULL DEFAULT '';      -- the latest day worked on it
ALTER TABLE reports ADD COLUMN completed_date TEXT NOT NULL DEFAULT ''; -- the day it was completed
UPDATE reports SET last_date = service_date;
UPDATE reports SET completed_date = service_date WHERE status = 'done';
CREATE INDEX IF NOT EXISTS idx_reports_last_date ON reports(last_date);
