-- Only needed if your database was created before v2.6 (schema.sql is otherwise idempotent).
-- Run this BEFORE the v2.6 worker deploys: the worker reads these columns on every feed request.
--   npx wrangler d1 execute printloop --remote --file=migrate-v2.6.sql

-- each student is in batch 1, 2 or 3 (empty until they pick it once); a print can be for one batch only
ALTER TABLE users ADD COLUMN batch INTEGER;
ALTER TABLE jobs ADD COLUMN batch INTEGER;
-- an admin can pin a student's batch here; it wins over what the student picked
ALTER TABLE roster ADD COLUMN batch INTEGER;

-- class/batch change requests: one a month per student, decided by an admin (wrangler.toml ADMINS)
CREATE TABLE IF NOT EXISTS changes(id TEXT PRIMARY KEY, uid TEXT, gid_from TEXT, batch_from INTEGER, gid_to TEXT, batch_to INTEGER, note TEXT, status TEXT, created INTEGER, decided INTEGER, by TEXT);
CREATE INDEX IF NOT EXISTS changes_u ON changes(uid, created);
