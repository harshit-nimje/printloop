-- Only needed if your database was created before v2.5 (schema.sql is otherwise idempotent).
-- A run is an announcement: classmates attach prints to it, and Start takes them all with the
-- same Rs 200 cap and lease the batch route already uses. No new job status.
CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY, gid TEXT, runner TEXT, starts INTEGER, note TEXT, status TEXT DEFAULT 'open', created INTEGER);
CREATE INDEX IF NOT EXISTS runs_g ON runs(gid, status, starts);

-- which announced run a print was posted into; NULL for a normal post
ALTER TABLE jobs ADD COLUMN run_id TEXT;
CREATE INDEX IF NOT EXISTS jobs_run ON jobs(run_id);
