-- Clears the class chat: every print (jobs) and every announced run (runs), in all classes.
-- NOT a migration. Run by hand only, and only when everyone agrees: it cannot be undone.
-- It also wipes payment history, the leaderboard and profile numbers, and unpaid prints that are still owed.
-- Uploaded files are left in KV; they expire on their own within a few days.
--   npx wrangler d1 execute printloop --remote --file=clear-chat.sql
-- One class only: add  WHERE gid='TE-EXTC-B'  (that class's group id) to both lines.
DELETE FROM jobs;
DELETE FROM runs;
