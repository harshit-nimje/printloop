-- Read-only integrity report. Changes nothing. Every row is a count: 0 is healthy.
--   npx wrangler d1 execute printloop --remote --file=audit-integrity.sql
-- The tables have no foreign keys, so these are the rows that point at nothing.
SELECT 'jobs: owner is not a user' AS check_name, COUNT(*) AS n FROM jobs WHERE owner NOT IN (SELECT id FROM users)
UNION ALL SELECT 'jobs: runner is not a user', COUNT(*) FROM jobs WHERE runner IS NOT NULL AND runner NOT IN (SELECT id FROM users)
UNION ALL SELECT 'jobs: class is not a group', COUNT(*) FROM jobs WHERE gid NOT IN (SELECT id FROM groups)
UNION ALL SELECT 'users: class is not a group', COUNT(*) FROM users WHERE gid IS NOT NULL AND gid NOT IN (SELECT id FROM groups)
UNION ALL SELECT 'sessions: user is gone', COUNT(*) FROM sessions WHERE uid NOT IN (SELECT id FROM users)
UNION ALL SELECT 'push: user is gone', COUNT(*) FROM push_sub WHERE uid NOT IN (SELECT id FROM users)
UNION ALL SELECT 'jobs: wants or pays is not JSON', COUNT(*) FROM jobs WHERE NOT json_valid(COALESCE(wants,'{}')) OR NOT json_valid(COALESCE(pays,'{}'))
-- a +1 or payer who is not a user can never pay, so the print can never settle and sits "printed" forever
UNION ALL SELECT 'jobs: +1 copies from someone not a user', COUNT(DISTINCT j.id) FROM jobs j, json_each(COALESCE(j.wants,'{}')) w WHERE json_valid(COALESCE(j.wants,'{}')) AND w.key NOT IN (SELECT id FROM users)
UNION ALL SELECT 'jobs: payment from someone not a user', COUNT(DISTINCT j.id) FROM jobs j, json_each(COALESCE(j.pays,'{}')) p WHERE json_valid(COALESCE(j.pays,'{}')) AND p.key <> '_done' AND p.key NOT IN (SELECT id FROM users)
UNION ALL SELECT 'jobs: printed, unpaid, over 30 days old', COUNT(*) FROM jobs WHERE status='printed' AND created < (strftime('%s','now') - 30*86400) * 1000
UNION ALL SELECT 'jobs: status outside open/taken/printed/paid', COUNT(*) FROM jobs WHERE status NOT IN ('open','taken','printed','paid')
UNION ALL SELECT 'jobs: batch outside 1-3', COUNT(*) FROM jobs WHERE batch IS NOT NULL AND batch NOT IN (1,2,3)
UNION ALL SELECT 'users: batch outside 1-3', COUNT(*) FROM users WHERE batch IS NOT NULL AND batch NOT IN (1,2,3)
UNION ALL SELECT 'jobs: taken without a lease', COUNT(*) FROM jobs WHERE status='taken' AND lease IS NULL
UNION ALL SELECT 'jobs: open with a runner', COUNT(*) FROM jobs WHERE status='open' AND runner IS NOT NULL;
