-- 7.0.0 — the shop desk. One column carries an order's whole state (see src/routes/desk.js):
--   '' not a shop order · 'q' queued, unpaid · 'paid' money in · 'printed' on the counter · 'collected' handed over
-- `utr` is the UPI reference the student quotes, so the desk can match it against the credit on its own phone.
ALTER TABLE jobs ADD COLUMN shop TEXT DEFAULT '';
ALTER TABLE jobs ADD COLUMN utr TEXT;
CREATE INDEX IF NOT EXISTS jobs_shop ON jobs(shop) WHERE shop <> '';
