-- v6.0.1: paper size on a print. NULL means A4, the size everything posted before this was.
-- The worker also adds the column lazily (sizeCol), so an un-migrated database keeps working and a job
-- posted with A3 creates it on the way in. This file is for a database you would rather migrate on purpose.
ALTER TABLE jobs ADD COLUMN size TEXT;
