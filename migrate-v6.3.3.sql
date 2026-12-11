-- 6.3.3 — a profile picture, a per-user hidden list, and the two clocks that replaced the admin request flow.
-- SQLite has no ADD COLUMN IF NOT EXISTS, so run this once. A database that already has the columns is fine:
-- the worker reads them behind a try/catch and treats a missing column as "nobody has one".
ALTER TABLE users ADD COLUMN pfp TEXT;
ALTER TABLE users ADD COLUMN pfp_at INTEGER DEFAULT 0;
ALTER TABLE users ADD COLUMN hide TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN name_at INTEGER DEFAULT 0;
ALTER TABLE users ADD COLUMN batch_at INTEGER DEFAULT 0;
