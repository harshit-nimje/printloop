-- Edit a print (v5.14). Ten minutes after posting, its owner may correct pages, copies, colour, sides, the note
-- or the file itself — but only while nobody has taken it. `edited` is the timestamp of the last correction, so
-- the card can say (edited) instead of quietly changing under a classmate who already read it.
-- Additive only: the worker adds this column itself on first use, so a deploy needs no manual step.
ALTER TABLE jobs ADD COLUMN edited INTEGER;
