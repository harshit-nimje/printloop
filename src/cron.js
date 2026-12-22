// The two crons: every minute fires due To-Do rules and reminders, and "17 * * * *" also runs the hourly sweeps,
// the file sweep, the watchdog and the index check. `sweep` is also run by /api/state (src/routes/state.js).
import { KEEP, DONE_KEEP } from "../pages/core.js";
import { runDueRules, runDueReminders } from "./todo.js";
import { ready, ensureIndexes } from "./schema.js";
import { delFile, sweepFiles } from "./files.js";
import { aud } from "./visibility.js";
import { pushEvent } from "./push.js";
import { hubPing } from "./hub.js";
import { mail } from "./mail.js";
import { keep, sweepJobs } from "./tally.js";

export async function scheduled(ev, env, ctx) {
  // 6.9.0 — this used to be eight deletes in ONE DB.batch (one transaction) behind `.catch(() => 0)`. A single
  // bad statement rolled the whole thing back and said nothing, so a missing table meant sessions, rate-limit
  // rows and old jobs piled up with no warning until D1's limits hit. Each one now runs and fails on its own,
  // and says so. They are unrelated sweeps: there is no reason for them to share a fate.
  const log = (what) => (e) => console.error("cron", what, e && e.message);
  // two crons share this handler: the hourly one sweeps the whole database, the every-minute one
  // only fires due To-Do rules, so sweep/tidy keep running at their old rate
  ctx.waitUntil(runDueRules(env).catch(log("rules")));
  // reminders are pushed from here, not rung by the page: the every-minute cron is the only thing that
  // knows a reminder is due while the phone is in a pocket
  ctx.waitUntil(runDueReminders(env).catch(log("reminders")));
  if (ev.cron && ev.cron !== "17 * * * *") return;
  const now = Date.now();
  const kill = [
    ["otps", "DELETE FROM otps WHERE exp<?", [now]],
    ["sessions", "DELETE FROM sessions WHERE exp<?", [now]],
    ["drops", "DELETE FROM drops WHERE exp<?", [now - 3600000]],
    ["shares", "DELETE FROM shares WHERE exp<?", [now]],
    ["rl", "DELETE FROM rl WHERE ts<?", [now - 86400000]],
    ["handoff", "DELETE FROM handoff WHERE exp<?", [now]],
    // 7.36.0 — the job sweep is not in this list any more. It is the one delete whose rows have to be written down
    // before they go (src/tally.js), so it runs as a function below, after `tidy` and not beside it: two sweeps
    // reading the same row would count it twice.
    // 7.24.1 — a shop row was excluded from every sweep, with no clock: an order the shop never printed sat on the
    // board for ever, and the board is capped at 300, so each abandoned order permanently cost the counter a slot
    // (and inflated the profile read, which has no LIMIT). Fourteen days is longer than any term's queue. It moves
    // to `collected`, which is what "settled, the sweep owns it from here" already means — the row above takes it
    // on the next hourly run, and pay_log keeps the claim.
    ["shopstale", "UPDATE jobs SET shop='collected', status='paid', hasfile=0 WHERE COALESCE(shop,'') IN ('paid','printed','collecting') AND created<?", [now - 14 * 864e5]],
    ["runs", "UPDATE runs SET status='done' WHERE status='open' AND starts<?", [now - 18e5]],
    ["todo", "DELETE FROM todo_items WHERE (done=1 AND updated<?) OR (kind='reminder' AND due<?)", [now - 30 * 864e5, now - 30 * 864e5]],
  ];
  ctx.waitUntil(sweep(env, now, ctx).catch(log("sweep")));
  ctx.waitUntil(sweepFiles(env).catch(log("files")));
  // 6.15.0 — an app nobody is watching still has to be able to say it is down. This is the cheapest form of
  // that: one check an hour, one email, at most once an hour, to whoever set WORKER_ALERT_TO.
  ctx.waitUntil(watchdog(env, now).catch(log("watchdog")));
  ctx.waitUntil(ensureIndexes(env).catch(log("indexes")));
  ctx.waitUntil(ready(env, "seen").then(() => env.DB.prepare("DELETE FROM seen WHERE ts<?").bind(now - 35 * 864e5).run()).catch(log("seen"))); // jobs go at 35 days too
  // 7.25.0 — pay_log is the one table the job sweeps must not touch (a dispute outlives the print it is about),
  // and "must not be swept" had turned into "is never trimmed". A year is longer than any argument over a Rs 200
  // print, and the hourly run is where every other clock lives. Its own waitUntil, like `seen` above, so a failure
  // here cannot take the rest of the sweep with it.
  ctx.waitUntil(Promise.resolve().then(() => env.DB.prepare("DELETE FROM pay_log WHERE ts<?").bind(now - 365 * 864e5).run()).catch(log("paylog")));
  // 7.36.0 — tidy first, then the 35-day job sweep, in that order and in one chain. Both of them delete job rows,
  // and each row has to be written into `tally` exactly once: run side by side they would each read a row the other
  // was about to take, and the class's record would count it twice. The two sweeps between them are the only way a
  // job row leaves this database.
  ctx.waitUntil((async () => {
    await tidy(env, now, ctx).catch(log("tidy"));
    await sweepJobs(env, "created<? AND status!='printed' AND COALESCE(shop,'') NOT IN ('paid','printed','collecting')",
      [now - 35 * 864e5]).catch(log("jobs"));
  })());
  // Promise.resolve().then(...) so a prepare() that throws synchronously is caught too: a missing table throws
  // from prepare, not from run, and that used to escape the whole waitUntil
  ctx.waitUntil(Promise.all(kill.map(([what, sql, args]) =>
    Promise.resolve().then(() => env.DB.prepare(sql).bind(...args).run()).catch(log(what)))));
}

/* 6.15.0 — an alert, not a log.
   `wrangler tail` only helps while somebody is watching it, and the failures that matter here are the quiet ones:
   D1 refusing writes, the file store unreachable, or a TURN key that was never set so every cross-network transfer
   fails while the app looks fine. Once an hour the cron asks the same questions /api/health answers and emails
   WORKER_ALERT_TO when one of them is bad. The cooldown lives in KV, so a broken hour is one email, not sixty. */
export async function watchdog(env, now) {
  const bad = [];
  try { await env.DB.prepare("SELECT 1 x").first() } catch (e) { bad.push("D1: " + (e && e.message)) }
  try { await env.FILES.get("health") } catch (e) { bad.push("KV: " + (e && e.message)) }
  if (env.R2) { try { await env.R2.list({ limit: 1 }) } catch (e) { bad.push("R2: " + (e && e.message)) } }
  if (!(env.TURN_KEY_ID && env.TURN_KEY_TOKEN)) bad.push("TURN: not configured — a transfer between two networks will fail");
  const to = env.WORKER_ALERT_TO;
  if (!bad.length) { try { await env.FILES.delete("al:last") } catch (_) { } return }   // recovered: re-arm
  console.error("watchdog", bad.join(" | "));
  if (!to) return;                                                                      // logged, nobody to tell
  try { if (await env.FILES.get("al:last")) return } catch (_) { }                       // already told this hour
  try { await env.FILES.put("al:last", String(now), { expirationTtl: 3600 }) } catch (_) { }
  const subject = "PrintLoop: " + bad.length + (bad.length === 1 ? " problem" : " problems");
  const text = "Checked at " + new Date(now).toISOString() + ".\n\n" + bad.map(b => "- " + b).join("\n") +
    "\n\nHealth: " + (env.ALLOW_ORIGIN || "") + "/api/health\nLogs: npx wrangler tail";
  await mail(env, to, subject, text);
}

/* A claim is a loan. Every runner gets 30 minutes to finish; past that the job returns to the group
   instead of sitting locked. Printed jobs are never swept: the money owed has to stay with the runner. */
export async function sweep(env, now, ctx) {
  /* 8.1.7 — one statement, not a SELECT plus up to fifty UPDATEs.
     This runs from /api/state, which the whole class polls, so the old shape was up to 51 D1 round trips on a GET
     every 20 s per isolate — whether or not a single claim had actually expired. The UPDATE re-checks the same three
     conditions the loop did, so a claim renewed a moment ago is still not released: that compare-and-swap is now the
     row's own WHERE clause, the one place it can be atomic. LIMIT survives as a subquery because SQLite's UPDATE
     takes no LIMIT. The cheap indexed read first, because an UPDATE that matches nothing still takes D1's write lock
     and this is a read path. */
  // It reads the runner too: RETURNING gives the row after the update, where the runner is already NULL.
  const late = (await env.DB.prepare("SELECT id,runner FROM jobs WHERE status='taken' AND COALESCE(shop,'')='' AND lease IS NOT NULL AND lease < ? LIMIT 50").bind(now).all()).results;
  if (!late.length) return 0;
  const had = new Map(late.map(x => [x.id, x.runner]));
  const rs = (await env.DB.prepare(
    `UPDATE jobs SET status='open',runner=NULL,sent=0,lease=NULL
      WHERE id IN (SELECT value FROM json_each(?))
        AND status='taken' AND COALESCE(shop,'')='' AND lease < ?
      RETURNING id,gid,owner,file,batch,vis`).bind(JSON.stringify([...had.keys()]), now).all()).results;
  for (const x of rs) {
    const j = { ...x, runner: had.get(x.id) };
    const ev = { k: "expired", id: j.id, file: j.file, owner: j.owner, runner: j.runner, actor: j.runner, ...aud(j) };
    try { ctx.waitUntil(hubPing(env, j.gid, ev)) } catch { }
    ctx.waitUntil(pushEvent(env, ev));
  }
  return rs.length;
}
// hourly: an open print nobody took or renewed goes KEEP after its due time, and a paid job goes DONE_KEEP
// after its last payment. Printed-but-unpaid jobs are never touched: that money is still owed.
// 7.36.0 — both of these delete rows, so both write what the row meant into `tally` first. `tidy` deletes one row at
// a time (each has a file to drop and a group to be told), so it collects the rows it actually removed and writes
// them down after the loop: a guarded DELETE can match nothing, and counting a row that is still there would be a
// number that never corrects itself.
async function tidy(env, now, ctx) {
  // 6.19.3 — five pages a run instead of one. A quiet week left 400 expired prints in their parties' feeds for four
  // hours, because the sweep cleared 100 an hour and nothing caught up.
  for (let page = 0; page < 5; page++) {
  // a shop order is status 'open' with money taken: it waits at the counter, not on its due time
  // SELECT * rather than six columns: the row is written into `tally` on the way out, which needs owner, runner,
  // pages, copies, wants and pays as well as the four fields the events below carry
  const rs = (await env.DB.prepare("SELECT * FROM jobs WHERE status='open' AND due < ? AND COALESCE(shop,'') IN ('','q') LIMIT 100").bind(now - KEEP).all()).results;
  if (!rs.length) break;
  const gone = [];
  for (const j of rs) {
    const r = await env.DB.prepare("DELETE FROM jobs WHERE id=? AND status='open' AND due < ? AND COALESCE(shop,'') IN ('','q')").bind(j.id, now - KEEP).run(); // not renewed or paid at the shop in the meantime
    if (!r.meta.changes) continue;
    gone.push(j);
    if (j.hasfile) await delFile(env, j.id);
    const ev = { k: "removed", id: j.id, file: j.file, owner: j.owner, actor: "", ...aud(j) };
    try { ctx.waitUntil(hubPing(env, j.gid, ev)) } catch { }
    ctx.waitUntil(pushEvent(env, ev));
  }
  await keep(env, gone).catch(e => console.error("cron", "tally", e && e.message));
  if (rs.length < 100) break;
  }
  // the paid stamp lives inside the pays JSON (_done); a row without one falls back to when it was posted
  // json_valid first: a single hand-edited row used to make json_extract raise for the whole statement, so no paid
  // job was ever deleted again and the table grew without bound. A malformed row is collected, not fatal.
  await sweepJobs(env, "status='paid' AND (json_valid(pays)=0 OR COALESCE(json_extract(pays,'$._done'), created) < ?)", [now - DONE_KEEP]);
}
