-- Device-to-device share codes (v3.8). Separate from `drops`: a shop pairing is a print handover, a share is
-- two people swapping a file, and they must never share a code space or a Durable Object room.
-- Additive only: nothing that exists today reads this table.
CREATE TABLE IF NOT EXISTS shares(code TEXT PRIMARY KEY, uid TEXT, exp INTEGER, used INTEGER DEFAULT 0, created INTEGER);
CREATE INDEX IF NOT EXISTS shares_uid ON shares(uid, created);
