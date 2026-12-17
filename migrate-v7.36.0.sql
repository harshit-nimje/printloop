-- 7.36.0 — the record outlives the print.
--
-- "Your record" on the profile page was summed live from `jobs`, and read as a lifetime number. `jobs` is swept at
-- 35 days (and again 35 days after the last payment), so the number quietly reset every term. The hourly sweep now
-- writes what a row meant into this table on the way out (src/tally.js), and the page reads tally + live rows.
--
-- Additive and idempotent: an un-migrated database still serves the app, because the profile read is wrapped and a
-- missing table only means the record keeps behaving as it did before.
CREATE TABLE IF NOT EXISTS tally(uid TEXT NOT NULL, ym TEXT NOT NULL, posted INTEGER DEFAULT 0, carried INTEGER DEFAULT 0, pages INTEGER DEFAULT 0, spent INTEGER DEFAULT 0, collected INTEGER DEFAULT 0, PRIMARY KEY(uid, ym));
