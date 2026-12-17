CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, email TEXT UNIQUE, google_sub TEXT, name TEXT, upi TEXT, branch TEXT, yr TEXT, sec TEXT, gid TEXT, created INTEGER, batch INTEGER, pfp TEXT, pfp_at INTEGER DEFAULT 0, roll TEXT, hide TEXT DEFAULT '', name_at INTEGER DEFAULT 0, batch_at INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS otps(email TEXT, hash TEXT, exp INTEGER, tries INTEGER DEFAULT 0, created INTEGER);
CREATE INDEX IF NOT EXISTS otps_e ON otps(email);
CREATE UNIQUE INDEX IF NOT EXISTS users_g ON users(google_sub);
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, uid TEXT, exp INTEGER);
CREATE TABLE IF NOT EXISTS groups(id TEXT PRIMARY KEY, name TEXT);
CREATE TABLE IF NOT EXISTS roster(email TEXT PRIMARY KEY, gid TEXT, batch INTEGER);
CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, gid TEXT, owner TEXT, file TEXT, pages INTEGER, due INTEGER, colour INTEGER, two INTEGER, copies INTEGER, note TEXT, status TEXT, runner TEXT, sent INTEGER DEFAULT 0, wants TEXT DEFAULT '{}', pays TEXT DEFAULT '{}', pp INTEGER, amt INTEGER, hasfile INTEGER DEFAULT 0, lease INTEGER, run_id TEXT, created INTEGER, batch INTEGER, edited INTEGER, vis TEXT, size TEXT, unverified INTEGER DEFAULT 0, shop TEXT DEFAULT '', utr TEXT);
CREATE INDEX IF NOT EXISTS jobs_g ON jobs(gid, status);
-- 7.0.0 — the shop desk asks for every row that is at the counter, whatever its class: one partial index, so the
-- board does not read the whole table on every poll while the runner flow's own queries stay exactly as they were.
CREATE INDEX IF NOT EXISTS jobs_shop ON jobs(shop) WHERE shop <> '';
-- 6.8.0 — the profile page asks for every job you own or carried, and neither column had an index: it read the
-- whole table on every open. Fine at sixty students, and it only grows.
CREATE INDEX IF NOT EXISTS jobs_owner ON jobs(owner);
CREATE INDEX IF NOT EXISTS jobs_runner ON jobs(runner);
-- 6.10.0 — this was in migrate-v2.5.sql and never reached schema.sql, so a database built from this file alone
-- was missing it and only a hand-run migration ever added it. test/migrations.test.mjs is why it is here now.
CREATE INDEX IF NOT EXISTS jobs_run ON jobs(run_id);
-- 6.9.0 — the payment trail. A payment is a claim the server cannot verify, so it keeps the claim: who said they
-- paid, how much, in what mode, and when. In its own table because `jobs` is swept after 35 days and a dispute
-- outlives the job it is about.
CREATE TABLE IF NOT EXISTS pay_log(id INTEGER PRIMARY KEY AUTOINCREMENT, jid TEXT NOT NULL, uid TEXT, act TEXT NOT NULL, amt INTEGER, mode TEXT, ts INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS pay_log_j ON pay_log(jid, ts);
CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY, gid TEXT, runner TEXT, starts INTEGER, note TEXT, status TEXT DEFAULT 'open', created INTEGER);
CREATE INDEX IF NOT EXISTS runs_g ON runs(gid, status, starts);
CREATE TABLE IF NOT EXISTS drops(code TEXT PRIMARY KEY, uid TEXT, gid TEXT, exp INTEGER, used INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS rl(k TEXT, ts INTEGER);
CREATE INDEX IF NOT EXISTS rl_k ON rl(k, ts);
-- 7.28.0 — the `changes` table is gone: it was the admin-approval flow for a class or batch move, removed in
-- 6.3.3, and nothing has read or written it since. migrate-v2.6.sql keeps the history for any database that ran it;
-- a fresh database simply no longer creates a table for a feature that does not exist. (Not dropped on live ones:
-- those rows are the only record of what was approved before 6.3.3.)
-- To-Do room tables. Idempotent: safe to re-run.
-- Named migrate-todo.sql because migrate-v2.4.sql (roster) and migrate-v2.5.sql (runs) are taken.
CREATE TABLE IF NOT EXISTS todo_items(id TEXT PRIMARY KEY, uid TEXT NOT NULL, kind TEXT NOT NULL, title TEXT, body TEXT, due INTEGER, done INTEGER DEFAULT 0, meta TEXT DEFAULT '{}', created INTEGER, updated INTEGER);
CREATE INDEX IF NOT EXISTS todo_items_u ON todo_items(uid, kind);
CREATE INDEX IF NOT EXISTS todo_items_due ON todo_items(kind, done, due);
CREATE TABLE IF NOT EXISTS todo_files(id TEXT PRIMARY KEY, uid TEXT NOT NULL, name TEXT, mime TEXT, size INTEGER, src TEXT, ref TEXT, created INTEGER);
CREATE INDEX IF NOT EXISTS todo_files_u ON todo_files(uid);
-- Web Push subscriptions (v3.7): one row per device. Additive: an un-migrated database still serves the app,
-- because every push read is wrapped and a missing table only means no notifications.
CREATE TABLE IF NOT EXISTS push_sub(uid TEXT NOT NULL, endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created INTEGER, fails INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS push_sub_u ON push_sub(uid);
-- Device-to-device share codes (v3.8). A separate code space and a separate room from `drops`.
CREATE TABLE IF NOT EXISTS shares(code TEXT PRIMARY KEY, uid TEXT, exp INTEGER, used INTEGER DEFAULT 0, created INTEGER);
CREATE INDEX IF NOT EXISTS shares_uid ON shares(uid, created);
-- 6.16.8 — the OAuth state and the one-time login handoff. In D1, not KV: the callback reads what it wrote
-- seconds earlier, and a KV miss there is a sign-in that fails and cannot be retried. (the worker also creates this itself)
CREATE TABLE IF NOT EXISTS handoff(k TEXT PRIMARY KEY, v TEXT NOT NULL, exp INTEGER);
-- Google Drive grant per account (the worker also creates this itself on first use)
CREATE TABLE IF NOT EXISTS drive_grants(uid TEXT PRIMARY KEY, rt TEXT NOT NULL, created INTEGER);
-- who has seen each print (the worker also creates this itself on first use)
CREATE TABLE IF NOT EXISTS seen(jid TEXT NOT NULL, uid TEXT NOT NULL, ts INTEGER, PRIMARY KEY(jid, uid));
-- 6.19.3 — both hourly sweeps ask `WHERE status=… AND <clock>`, and jobs_g leads on gid, so neither could use it.
-- seen has no index on ts at all: the 35-day cleanup scanned the whole table once an hour.
CREATE INDEX IF NOT EXISTS jobs_status_lease ON jobs(status, lease);
CREATE INDEX IF NOT EXISTS jobs_status_due ON jobs(status, due);
CREATE INDEX IF NOT EXISTS seen_ts ON seen(ts);
CREATE INDEX IF NOT EXISTS sessions_exp ON sessions(exp);
-- 7.36.0 — the record, kept after the print is swept. One row per person per month, written by the hourly sweep at
-- the moment it deletes the job rows it has counted (src/tally.js). `jobs` goes at 35 days, so without this a
-- student's "Your record" fell back towards zero every term while the page still called it a lifetime number.
CREATE TABLE IF NOT EXISTS tally(uid TEXT NOT NULL, ym TEXT NOT NULL, posted INTEGER DEFAULT 0, carried INTEGER DEFAULT 0, pages INTEGER DEFAULT 0, spent INTEGER DEFAULT 0, collected INTEGER DEFAULT 0, PRIMARY KEY(uid, ym));
