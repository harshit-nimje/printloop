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
  seen:       "CREATE TABLE IF NOT EXISTS seen(jid TEXT NOT NULL, uid TEXT NOT NULL, ts INTEGER, PRIMARY KEY(jid, uid))",
  drive:      "CREATE TABLE IF NOT EXISTS drive_grants(uid TEXT PRIMARY KEY, rt TEXT NOT NULL, created INTEGER)",
};
const done = new Map();
export function ready(env, name) {
  const hit = done.get(name);
  if (hit) return hit;
  if (!SELF[name]) return Promise.reject(new Error("no such self-applied column: " + name));
  // Promise.resolve().then, because prepare() itself throws synchronously on a duplicate column in some drivers
  // (the same reason src/worker.js wraps its cron statements) — a sync throw would escape the catch below.
  const p = Promise.resolve().then(() => env.DB.prepare(SELF[name]).run())
    .catch(e => { done.delete(name); if (!/duplicate column/i.test(String((e && e.message) || ""))) throw e })
    .then(() => true);
  done.set(name, p);
  return p;
}
