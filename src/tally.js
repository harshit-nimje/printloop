// 7.36.0 — the record outlives the print.
//
// "Your record" on the profile page is computed from `jobs`, and it is read as a lifetime number. But `jobs` is
// swept: 35 days after a print was posted, and 35 days after its last payment. So every number on that page quietly
// fell back towards zero once a term's prints aged out — the one asset this app has that cannot be rebuilt, what the
// class actually did, was being deleted on a schedule while the page still called it lifetime.
//
// The sweeps are the only place a job row disappears, so this is the only place that has to remember one. Before a
// row goes, its contribution is added to `tally`, one row per person per month. The profile then reads tally + the
// rows still live, which is exact rather than approximate: a job is in exactly one of the two halves, because a job
// is only ever written to tally at the moment it is deleted, and it is deleted exactly once.
//
// Money is not decided here. The tally is a count of what happened, never a claim about who owes what — pay_log
// stays the record of a payment, and it is the one table the job sweeps do not touch.
import { T } from "../pages/core.js";
import { paysOf, row } from "./jobs.js";

// the month a print belongs to. UTC, because every other clock on a job row is a UTC millisecond count and a month
// key that moved with the viewer's timezone would split one evening's prints across two rows.
export const YM = ts => new Date(ts || 0).toISOString().slice(0, 7);

// What one job adds to one person's record. These five numbers are exactly the ones src/routes/profile.js sums live,
// so the two halves cannot drift: the same arithmetic, run on a different set of rows.
export function credit(j, uid) {
  const c = { posted: 0, carried: 0, pages: 0, spent: 0, collected: 0 };
  const [pays] = paysOf(j);
  if (j.owner === uid) c.posted = 1;
  if (j.runner === uid) {
    c.carried = 1;
    c.pages = (j.pages || 0) * T(row(j));
    for (const v of Object.values(pays)) c.collected += (v && v.a) || 0;
  }
  if (pays[uid]) c.spent = pays[uid].a || 0;
  return c;
}

// rows -> one row per (person, month). Additive, so two sweeps in the same hour cannot overwrite each other, and a
// person with nothing to add is left out instead of writing a row of zeros.
export function tallies(rows) {
  const m = new Map();
  for (const j of rows) {
    const ym = YM(j.created), uids = new Set([j.owner, j.runner, ...Object.keys(paysOf(j)[0])].filter(Boolean));
    for (const uid of uids) {
      const k = uid + "\u0000" + ym, c = credit(j, uid);
      const t = m.get(k) || { uid, ym, posted: 0, carried: 0, pages: 0, spent: 0, collected: 0 };
      t.posted += c.posted; t.carried += c.carried; t.pages += c.pages; t.spent += c.spent; t.collected += c.collected;
      m.set(k, t);
    }
  }
  return [...m.values()].filter(t => t.posted || t.carried || t.pages || t.spent || t.collected);
}

export const SQL = `INSERT INTO tally(uid,ym,posted,carried,pages,spent,collected) VALUES(?,?,?,?,?,?,?)
  ON CONFLICT(uid,ym) DO UPDATE SET posted=posted+excluded.posted, carried=carried+excluded.carried,
  pages=pages+excluded.pages, spent=spent+excluded.spent, collected=collected+excluded.collected`;

const stmts = (env, rows) => tallies(rows).map(t => env.DB.prepare(SQL).bind(t.uid, t.ym, t.posted, t.carried, t.pages, t.spent, t.collected));

// Rows that are already gone, written down after the fact. Used by the sweep that deletes one row at a time (it has
// a file to drop and a group to tell about each one, so it cannot be one statement). A failure here loses counts,
// which is a low number; writing before the delete would risk counting a row that was not deleted, which is a wrong
// number for ever. Low beats wrong.
export async function keep(env, rows) {
  if (!rows.length) return 0;
  const st = stmts(env, rows);
  if (st.length) await env.DB.batch(st);
  return rows.length;
}

// Every row a bulk sweep is about to delete, written down and deleted in one transaction.
//
// The delete is by id, not by re-running the predicate: a row that aged into the window between the read and the
// write would be deleted without ever being counted by anything, and nothing would ever notice. The LIMIT is the
// batch's own size limit — whatever is left over is picked up by the next hourly run.
export async function sweepJobs(env, where, args, limit = 200) {
  const rows = (await env.DB.prepare(`SELECT * FROM jobs WHERE ${where} LIMIT ${limit}`).bind(...args).all()).results;
  if (!rows.length) return 0;
  const ids = rows.map(r => r.id);
  await env.DB.batch([
    ...stmts(env, rows),
    // one JSON parameter, not one per row: D1 refuses a query with more than 100, and 200 due rows failed every hour
    env.DB.prepare("DELETE FROM jobs WHERE id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(ids)),
  ]);
  return ids.length;
}
