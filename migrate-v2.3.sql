-- Only needed if your database was created before v2.3 (schema.sql is otherwise idempotent).
-- `lease` is when the runner's claim on a job runs out; the worker reopens the job after that.
ALTER TABLE jobs ADD COLUMN lease INTEGER;

-- jobs already claimed when you deploy get one 30-minute window, not an instant sweep
UPDATE jobs SET lease = (strftime('%s','now') * 1000) + 1800000 WHERE status IN ('taken','printed') AND lease IS NULL;
