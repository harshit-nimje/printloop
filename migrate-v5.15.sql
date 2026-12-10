-- Private prints (v5.15). vis='self' is a print only its owner (or the runner carrying it) can see: not in
-- another student's feed, preview, download or seen list, and it rings no notification. The point is printing
-- something for yourself on a run without telling the class about it.
-- Additive only: the worker adds this column itself on first use, so a deploy needs no manual step.
ALTER TABLE jobs ADD COLUMN vis TEXT;
