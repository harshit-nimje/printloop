// The columns and tables the worker adds to a live database itself.
//
// The worker deploys on merge and the SQL is run by hand, so there is always a window where the code is newer
// than the table. Each of these used to get its own `let x = null; x ??= ALTER …` in worker.js, with its own
// opinion about which errors to swallow — six copies of one idea, and a seventh written by hand each time.
// This is the one place. A duplicate-column error is success (another isolate got there first, or the migration
// ran); anything else is a real failure and must surface, because a swallowed one means the next INSERT 500s.
const SELF = {
  pp:         "ALTER TABLE jobs ADD COLUMN pp INTEGER",
  vis:        "ALTER TABLE jobs ADD COLUMN vis TEXT",
  size:       "ALTER TABLE jobs ADD COLUMN size TEXT",
  edited:     "ALTER TABLE jobs ADD COLUMN edited INTEGER",
  unverified: "ALTER TABLE jobs ADD COLUMN unverified INTEGER DEFAULT 0",
  // 7.0.0 — the shop desk. The board and the student's card both read `shop`, so the column is added by the worker
  // itself rather than waiting for a hand-run migration: a deploy that ships the desk without it would 500 every
  // request that touches a job.
  shop:       "ALTER TABLE jobs ADD COLUMN shop TEXT DEFAULT ''",
  utr:        "ALTER TABLE jobs ADD COLUMN utr TEXT",
  idx_shop:   "CREATE INDEX IF NOT EXISTS jobs_shop ON jobs(shop) WHERE shop <> ''",
  // 7.20.0 — the roll number. A name is a person's own business; the roll number is how the class finds them.
  roll:       "ALTER TABLE users ADD COLUMN roll TEXT",
  seen:       "CREATE TABLE IF NOT EXISTS seen(jid TEXT NOT NULL, uid TEXT NOT NULL, ts INTEGER, PRIMARY KEY(jid, uid))",
  drive:      "CREATE TABLE IF NOT EXISTS drive_grants(uid TEXT PRIMARY KEY, rt TEXT NOT NULL, created INTEGER)",
  // 6.19.3 — the sweeps ask `WHERE status=… AND <clock>` and jobs_g leads on gid, so neither could use it; `seen`
  // had no index on ts at all, so its 35-day cleanup scanned the whole table once an hour. Idempotent, so the
  // worker adds them itself rather than making a hand-run migration the difference between fast and slow.
  idx_lease:      "CREATE INDEX IF NOT EXISTS jobs_status_lease ON jobs(status, lease)",
  idx_due:        "CREATE INDEX IF NOT EXISTS jobs_status_due ON jobs(status, due)",
  idx_seen_ts:    "CREATE INDEX IF NOT EXISTS seen_ts ON seen(ts)",
  idx_sessions_exp: "CREATE INDEX IF NOT EXISTS sessions_exp ON sessions(exp)",
};
// per database: one isolate serves one D1, but a test process opens many
const memo = new WeakMap();
/* 8.1.7 — `ensure` is the version for the request path; `ready` stays the version a WRITE waits on.
   8.1.6 stopped a duplicate column from re-sending the ALTER on every request, which was the common case. What is
   left is the uncommon one: the first request to wake a cold isolate is the one that sends the ALTER, and if D1
   answers that with anything but "duplicate column" — a lock, a lost connection, two isolates racing — `ready()`
   re-throws and the request 500s. A pre-warm is not allowed to fail a request: if the column really is missing, the
   query behind it says so in its own words, which is a better error than this one. So: log, carry on. */
export function ensure(env, ...names) {
  return Promise.all(names.map(n => ready(env, n).catch(e => { console.error("ready", n, e && e.message); return false })));
}
export function ready(env, name) {
  let done = memo.get(env.DB);
  if (!done) memo.set(env.DB, done = new Map());
  const hit = done.get(name);
  if (hit) return hit;
  if (!SELF[name]) return Promise.reject(new Error("no such self-applied column: " + name));
  // Promise.resolve().then, because prepare() itself throws synchronously on a duplicate column in some drivers
  // (the same reason src/worker.js wraps its cron statements) — a sync throw would escape the catch below.
  const p = Promise.resolve().then(() => env.DB.prepare(SELF[name]).run())
    // 8.1.6 — only a real failure forgets the promise. A duplicate column is the steady state on a migrated database,
    // and forgetting it too sent the same ALTER TABLE to D1 on every request: ~200 ms on every /api/ call.
    .catch(e => { if (!/duplicate column/i.test(String((e && e.message) || ""))) { done.delete(name); throw e } })
    .then(() => true);
  done.set(name, p);
  return p;
}

// The indexes the hourly cron needs. Called from scheduled(), not per request: they exist for the sweeps, and the
// one point lookup they also help (the session hash) is already served by the primary key.
export async function ensureIndexes(env) {
  await ready(env, "seen");   // seen_ts has to have a table to sit on
  for (const n of ["idx_lease", "idx_due", "idx_seen_ts", "idx_sessions_exp"]) await ready(env, n);
}
