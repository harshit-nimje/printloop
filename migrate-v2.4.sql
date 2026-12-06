-- Only needed if your database was created before v2.4 (schema.sql is otherwise idempotent).
-- The roster is who belongs to which class. `gid` on a user is set from it, and a student can no
-- longer pick a class at sign-up and change it later.
CREATE TABLE IF NOT EXISTS roster(email TEXT PRIMARY KEY, gid TEXT);

-- seed it with everybody already in a class, so nobody is locked out by this migration
INSERT OR IGNORE INTO roster(email, gid) SELECT email, gid FROM users WHERE gid IS NOT NULL AND email IS NOT NULL;
