-- Only needed if your database was created before v2.2 (schema.sql is otherwise idempotent).
-- Google sign-in keys accounts on the stable `sub` claim, not on the email address.
ALTER TABLE users ADD COLUMN google_sub TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS users_g ON users(google_sub);
