-- Web Push subscriptions (prototype 1). One row per device: a student's phone and laptop are two rows,
-- because each has its own endpoint at the browser's push service.
-- Additive only: nothing that exists today reads this table, so an un-migrated deploy keeps working.
CREATE TABLE IF NOT EXISTS push_sub(uid TEXT NOT NULL, endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created INTEGER, fails INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS push_sub_u ON push_sub(uid);
