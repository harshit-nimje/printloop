-- 6.9.0 — the payment trail (finding 8): who said they paid, how much, in what mode, when. Nothing to backfill;
-- the trail starts now. Safe to re-run.
CREATE TABLE IF NOT EXISTS pay_log(id INTEGER PRIMARY KEY AUTOINCREMENT, jid TEXT NOT NULL, uid TEXT, act TEXT NOT NULL, amt INTEGER, mode TEXT, ts INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS pay_log_j ON pay_log(jid, ts);
