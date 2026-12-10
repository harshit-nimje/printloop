-- v5.23: a print carries the price it was posted at.
-- The worker adds this column itself on its first API request (ensurePp in src/worker.js), so this file is for
-- a database you would rather prepare ahead of the deploy, and for anyone reading what changed. Running it
-- twice fails on "duplicate column name" — that failure is harmless.
ALTER TABLE jobs ADD COLUMN pp INTEGER;
-- Rows from before this column keep pp = NULL and price at today's rates, which is what they would have done
-- anyway; there is no older price list stored anywhere to backfill from.
