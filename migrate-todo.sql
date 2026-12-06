-- To-Do room tables. Idempotent: safe to re-run.
-- Named migrate-todo.sql because migrate-v2.4.sql (roster) and migrate-v2.5.sql (runs) are taken.
CREATE TABLE IF NOT EXISTS todo_items(id TEXT PRIMARY KEY, uid TEXT NOT NULL, kind TEXT NOT NULL, title TEXT, body TEXT, due INTEGER, done INTEGER DEFAULT 0, meta TEXT DEFAULT '{}', created INTEGER, updated INTEGER);
CREATE INDEX IF NOT EXISTS todo_items_u ON todo_items(uid, kind);
CREATE INDEX IF NOT EXISTS todo_items_due ON todo_items(kind, done, due);
CREATE TABLE IF NOT EXISTS todo_files(id TEXT PRIMARY KEY, uid TEXT NOT NULL, name TEXT, mime TEXT, size INTEGER, src TEXT, ref TEXT, created INTEGER);
CREATE INDEX IF NOT EXISTS todo_files_u ON todo_files(uid);
