-- 6.8.0 — two indexes for the profile page. It filters jobs by owner OR runner and had neither indexed, so every
-- open scanned the table. Nothing to backfill: CREATE INDEX builds from what is already there.
CREATE INDEX IF NOT EXISTS jobs_owner ON jobs(owner);
CREATE INDEX IF NOT EXISTS jobs_runner ON jobs(runner);
