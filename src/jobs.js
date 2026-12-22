// One way to create a print job.
//
// The class feed (POST /api/jobs) and a To-Do automation (src/todo.js) both come through here, so a second
// caller cannot skip a cap the first one enforces. Before this, an automation had no active-jobs cap, no
// hourly limit and no Rs 200 check, and could put forty prints in the feed in one minute.
import { bill, cost as costOf, fronted, isOrder, unit as unitOf, L } from "../pages/core.js";
import { rnd } from "./crypto.js";
import { check, LEASE_TAKE, OVER } from "../pages/rules.js";
import { CE } from "./lib/price-sql.js";
import { putFile, delFile } from "./files.js";
import { ready } from "./schema.js";
import { sees, aud } from "./visibility.js";

const { CAP } = L;

export const MAX_ACTIVE = 10, POSTS_PER_HOUR = 40;

// The two caps that apply to anything a person puts in the feed — a print or a shop order. They live here, and
// are exported, because the header above has already been wrong about this once: the shop-order branch inserted
// straight into jobs and skipped both, so one student could put sixty orders in the feed and ring sixty phones.
export async function postingBlock(env, me, limit) {
  if (limit && await limit("up:" + me.id, POSTS_PER_HOUR, 3600000)) return { error: "Slow down a little.", status: 429, why: "rate" };
  const n = (await env.DB.prepare("SELECT COUNT(*) n FROM jobs WHERE owner=? AND status IN ('open','taken','printed')").bind(me.id).first()).n;
  if (n >= MAX_ACTIVE) return { error: "Too many active jobs", status: 429, why: "active" };
  return null;
}
// returns { id, cost } or { error, status, why } — `why` is a short code the To-Do UI can translate
export async function createJob(env, me, o) {
  // the INSERT below names these, and the cron path (src/todo.js) never passes through /api/ — so the job owns them
  await ready(env, "pp"); await ready(env, "vis"); await ready(env, "size"); await ready(env, "unverified");
  const pages = Math.max(1, o.pages | 0), copies = Math.max(1, o.copies | 0), colour = !!o.colour, two = !!o.two, size = o.size === "A3" ? "A3" : null;

  // 1. a runner may front at most Rs CAP. A print above it can never be taken, so it must never be posted:
  //    the owner would wait with no explanation and the job would be swept three days after its due time.
  const cost = costOf({ owner: me.id, pages, copies, colour, two, size, wants: {} });
  // the price of one copy, frozen now: this is what the job bills at for the rest of its life
  const pp = unitOf({ pages, colour, two, size });
  if (cost > L.CAP) return { error: `That print costs Rs ${cost} and a runner can only front Rs ${L.CAP}. Fewer pages or copies.`, status: 400, why: "cap" };

  // 2. one person cannot flood the feed, and ten active jobs each — the same two caps a shop order takes
  const blocked = await postingBlock(env, me, o.limit);
  if (blocked) return blocked;

  const id = o.id || rnd(6);
  if (o.buf) await putFile(env, id, o.buf, o.ttl, o.type);
  await env.DB.prepare("INSERT INTO jobs(id,gid,owner,file,pages,due,colour,two,copies,note,status,hasfile,created,batch,vis,pp,size,unverified) VALUES(?,?,?,?,?,?,?,?,?,?,'open',?,?,?,?,?,?,?)")
    .bind(id, o.gid, me.id, o.name, pages, o.due, colour ? 1 : 0, o.two ? 1 : 0, copies, String(o.note || "").slice(0, 120), o.buf ? 1 : 0, o.now, o.batch || null, o.vis || null, pp, size, o.unverified ? 1 : 0).run();
  // ping() broadcasts to the group's sockets *and* sends the push; an automation used to do only the first.
  // A private print rings nobody: its whole point is that the class is not disturbed by it.
  if (o.ping && o.vis !== "self") { const ev = { k: "new", id, owner: me.id, actor: me.id }; if (o.batch) ev.b = o.batch; await o.ping(o.gid, ev) }
  return { id, cost };
}

// A print can be corrected for ten minutes after it is posted, by its owner, and only while nobody has taken
// it: a runner standing at the xerox with a claim on a file that changes under them is worse than a typo. The
// caps are createJob's, because an edit is a new price — and this is where a second caller would skip them.
export const EDIT_WINDOW = 10 * 60000;

// returns { id, cost } or { error, status, why }
export async function editJob(env, me, o) {
  await ready(env, "pp"); await ready(env, "vis"); await ready(env, "size"); await ready(env, "unverified");
  const j = await env.DB.prepare("SELECT * FROM jobs WHERE id=? AND gid=?").bind(o.id, o.gid).first();
  if (!j) return { error: "Not found", status: 404 };
  if (j.owner !== me.id) return { error: "Only the owner can edit a print", status: 403, why: "owner" };
  if (j.status !== "open") return { error: "Someone already took this print. Ask them to release it first.", status: 409, why: "taken" };
  // a cart keeps the price it was posted at (amt): editing a file into it would put any print out at the cart's price
  if (j.amt && isOrder(j)) return { error: "A shop order cannot be edited. Withdraw it and send it again.", status: 409, why: "order" };
  if (o.now - (j.created || 0) > EDIT_WINDOW) return { error: "A print can only be edited in the first 10 minutes.", status: 409, why: "window" };
  // 6.8.0 — a classmate who joined this print agreed to a price. Editing the pages afterwards repriced their +1
  // with no say in it: a one-page print at Rs 5 became a twenty-page print at Rs 50, still carrying their name.
  // An edit with riders is a new print, so it is withdrawn and posted again.
  let riders = {};
  try { riders = JSON.parse(j.wants || "{}") || {} } catch (_) { }
  if (Object.keys(riders).length) return { error: "Others joined this print. Withdraw it and post again.", status: 409, why: "joined" };

  // 6.19.3 — merge, do not default. A partial edit (a retry, an older cached module, a script) used to turn a
  // five-copy colour two-side print into one copy black-and-white one-side, because every missing field fell to 0.
  // 8.1.10 — and a field that is neither a number nor missing used to fall to NaN: `Math.min(50, Math.max(1, "abc"))`
  // is NaN, SQLite binds NaN as NULL, and from then on `T()`/`billed()`/`fronted()` on that row are NaN — a cap check
  // that can never fail (NaN > 200 is false) and a card that reads "Rs NaN". The post route has always coerced with
  // `| 0`; this one now does too, so the row keeps a number whatever the body holds.
  const pages = Math.min(L.maxPages, Math.max(1, (o.pages ?? j.pages) | 0)), copies = Math.min(L.maxCopies, Math.max(1, (o.copies ?? j.copies) | 0));
  const colour = o.colour == null ? !!j.colour : !!o.colour, two = o.two == null ? !!j.two : !!o.two;
  const size = o.size == null ? (j.size === "A3" ? "A3" : null) : (o.size === "A3" ? "A3" : null);
  // what a runner would have to front for it now; there is nobody riding along, so it is the owner's own copies
  const cost = costOf({ owner: j.owner, pages, copies, colour, two, size, wants: riders });
  // an edit is a new print at today's prices, so the frozen price moves with it
  const pp = unitOf({ pages, colour, two, size });
  if (cost > L.CAP) return { error: `That print costs Rs ${cost} and a runner can only front Rs ${L.CAP}. Fewer pages or copies.`, status: 400, why: "cap" };

  // 7.27.0 — the riders check above is a read; the write carries it. A classmate who tapped +1 between the two used
  // to be repriced anyway, which is the exact thing the check exists to stop. And the bytes go in only once the row
  // is ours: a new file written first landed under a runner who took the print in that same gap.
  const ok = await env.DB.prepare("UPDATE jobs SET file=?,pages=?,colour=?,two=?,copies=?,note=?,due=?,hasfile=?,edited=?,pp=?,size=?,unverified=? WHERE id=? AND status='open' AND COALESCE(shop,'')='' AND COALESCE(wants,'{}')=?")
    .bind(o.name || j.file, pages, colour ? 1 : 0, two ? 1 : 0, copies, o.note == null ? j.note : String(o.note).slice(0, 120), o.due ?? j.due, o.buf ? 1 : j.hasfile, o.now, pp, size, o.unverified == null ? (j.unverified ? 1 : 0) : (o.unverified ? 1 : 0), j.id, j.wants || "{}").run();
  if (!ok.meta.changes) return { error: "That print changed while you were editing. Refresh and try again.", status: 409, why: "changed" };
  // a new file replaces the old one in place: same key, so every reader (preview, the shop PC) gets the new bytes
  if (o.buf) await putFile(env, j.id, o.buf, o.ttl, o.type);
  // a private print rings nobody, on an edit exactly as on a post: that is the whole promise of vis=self
  if (o.ping && j.vis !== "self") await o.ping(o.gid, { k: "edit", id: j.id, owner: j.owner, actor: me.id, file: o.name || j.file, b: j.batch || null });
  return { id: j.id, cost };
}

/* ---- money rules: one source, pages/core.js. A DB row keeps wants as JSON text, so parse it first ---- */
export const wantsOf = j => { try { return JSON.parse(j.wants || "{}") } catch { return {} } };
// who owes the runner money on a row: the owner and every +1 classmate, never the runner themselves
export const payersOf = j => { const w = wantsOf(j), out = j.owner === j.runner ? [] : [j.owner]; for (const u of Object.keys(w)) if (u !== j.owner && u !== j.runner) out.push(u); return out };
export const row = j => ({ ...j, colour: !!j.colour, wants: wantsOf(j) });
export const share = (j, u) => bill(row(j), u).total;
export const cost = j => costOf(row(j));
// `_done` is when the last payer paid. It travels inside the pays JSON so an existing
// database needs no schema change; it is stripped before anything leaves the server.
export const paysOf = r => { try { const p = JSON.parse(r.pays || "{}"), d = +p._done || null; delete p._done; return [p, d] } catch { return [{}, null] } };
// the raw map, `_done` and all: the pay/take routes rewrite it, so they need the timestamp back in. Same guard as
// paysOf, because the row is JSON text written by an older build, a hand-run SQL fix or a half-finished migration,
// and one row that will not parse used to be a 500 on the pay button for the whole print.
const psOf = raw => { try { const p = JSON.parse(raw || "{}"); return p && typeof p === "object" ? p : {} } catch { return {} } };
// jobs.pp arrived in 5.23. The worker deploys on merge, the SQL is run by hand, and a missing column would fail
// every insert and every take in between — so the worker adds it itself, once per isolate, and remembers.
// `pj(row, meId)` — the second argument is the VIEWER'S USER ID, never the user object. Every call site passes an
// id; passing the object made `runner !== me` always true and `wantsOf(r)[me]` the key "[object Object]", so the
// one field that depends on the viewer (`upi`) was silently null instead of wrong. 7.25.0.
export const pj = (r, meId) => { const [pays, done] = paysOf(r); return ({ id: r.id, batch: r.batch || null, owner: r.owner, file: r.file, pages: r.pages, due: r.due, colour: !!r.colour, two: !!r.two, size: r.size || null, copies: r.copies, note: r.note, status: r.status, runner: r.runner, sent: !!r.sent, wants: wantsOf(r), pp: r.pp ?? null, amt: r.amt, hasfile: !!r.hasfile, pays, done, lease: r.lease || null, run: r.run_id || null, created: r.created, edited: r.edited || null, vis: r.vis || null, shop: r.shop || "", unverified: !!r.unverified, upi: r.status === "printed" && r.runner !== meId && (r.owner === meId || wantsOf(r)[meId]) ? r.rupi : null }) };

// tag a freshly posted print with the run it was posted into; a run that already started is ignored,
// so the print simply goes to the group as usual instead of failing
export async function attachRun(env, gid, id, m, now, batch) {
  const runId = String(m.run || "");
  if (!runId) return;
  try {
    const r = await env.DB.prepare("SELECT r.id, u.batch FROM runs r JOIN users u ON u.id=r.runner WHERE r.id=? AND r.gid=? AND r.status='open' AND r.starts>?").bind(runId, gid, now).first();
    if (r && (!batch || r.batch === batch)) await env.DB.prepare("UPDATE jobs SET run_id=? WHERE id=?").bind(runId, id).run();
  } catch (e) { console.error("run join", e && e.message) }
}

/* 6.9.0 — a payment is a claim, not a fact: the money moves in someone's UPI app and this server only hears
   that a payer tapped a button. There is no gate on that and there should not be one — a runner standing at the
   xerox is not going to approve six payments before the file unlocks. What was missing was a record: who said
   they paid, how much, in what mode, and when. That is what makes a disagreement resolvable afterwards instead
   of one person's word against another's. Written on every payment and on every settle; never deleted by the
   sweeps, which is why it lives in its own table rather than inside the job row that tidy eventually removes. */
async function payLog(env, jid, uid, act, amt, mode, ts) {
  try { await env.DB.prepare("INSERT INTO pay_log(jid,uid,act,amt,mode,ts) VALUES(?,?,?,?,?,?)").bind(jid, uid, act, amt | 0, mode || null, ts).run() }
  catch (e) { console.error("pay_log", e && e.message) } // an un-migrated database must not fail a payment
}

// one job action, used by both the single route and the batch route
// one read for a whole run: taking 25 prints used to be 25 SELECTs, 25 ensures and 25 UPDATEs, serialised
export async function preload(env, gid, ids) {
  if (!ids.length) return new Map();
  const rows = (await env.DB.prepare("SELECT * FROM jobs WHERE gid=? AND id IN (SELECT value FROM json_each(?))").bind(gid, JSON.stringify(ids)).all()).results || [];
  return new Map(rows.map(r => [r.id, r]));
}
export async function actOn(env, gid, me, id, act, b, pre) {
  // `pre` is the row a batch already read. Everything below still re-checks with a WHERE, so a stale copy can only
  // lose a race, never win one.
  const j = pre || await env.DB.prepare("SELECT * FROM jobs WHERE id=? AND gid=?").bind(id, gid).first();
  if (!j) return { error: "Not found", code: 404 };
  if (!sees(j, me)) return { error: "Not found", code: 404 }; // a batch-only print is invisible to the other batches
  // who may act, and on which status — pages/rules.js, the same table the client paints from
  const no = check(j, act, me.id);
  if (no) return no;
  // a print at the shop is the shop's: its price was fixed when the student paid, and most runner-flow acts (+copies,
  // +1 from a classmate, release, printed, paid) would move the amount or the status under the counter's feet.
  // 8.1.1 — two exceptions, and they are the whole of a run at the counter:
  //   shop='paid'      the runner may still ditch it — the shop has not made paper yet, so nothing is lost.
  //   shop='collected' the paper is in the runner's hands; their swipe to finish is the act that settles it. The
  //                    desk's hand-over deliberately leaves the row 'taken' so this is the only thing left to do.
  const at = j.shop || "";
  const handed = at === "collected";
  const ditch = act === "release" && at === "paid" && j.runner === me.id;
  const open = !at || ditch || act === "received" || (handed && (act === "printed" || act === "paid"));
  if (!open) return { error: at === "paid" ? "That print is at the shop" : "The shop has printed this. Collect it and finish the run.", code: 409 };
  // a cart is one price for the whole thing: a +1 or a second copy would bill each person the full cart
  if ((act === "wants" || act === "copies") && j.amt && isOrder(j)) return { error: "A shop order is bought whole", code: 409 };
  const ev = { k: act, id, file: j.file, owner: j.owner, runner: j.runner, actor: me.id, ...aud(j, me.id) };
  let r;
  if (act === "take") {
    // your own print is takeable: a classmate who runs to the xerox may as well carry their own pages, and
    // nothing is owed either way. The cap still counts the paper.
    // cap + claim in one statement: two runners can't both slip under Rs 200
    await ready(env, "size");   // the cap SQL prices an A3 sheet, and this is the query that reads it
    r = await env.DB.prepare(`UPDATE jobs SET status='taken',runner=?,lease=? WHERE id=? AND gid=? AND status='open' AND COALESCE(shop,'')='' AND copies=? AND COALESCE(wants,'{}')=? AND ? <= ${CAP} - (SELECT COALESCE(SUM(${CE("t")}),0) FROM jobs t WHERE t.runner=? AND t.status='taken')`)
      // 7.24.1 — the row is priced as the taker's: at this moment `j.runner` is still null, so `cost(j)` billed the
      // taker for their own +1 copies — paper they hand the xerox, which the SQL side of this same comparison takes
      // out (CEW). Two halves of one rule disagreeing by exactly those copies.
      // 7.45.0 — and it is `fronted()`, not `cost()`: the cap is paper at the counter, `cost()` is the money that
      // moves between classmates and is 0 when you carry your own print, so ten of your own prints walked past the
      // Rs 200 here while the sum beside it counted all ten. `CE()` prices `amt` itself now, so the COALESCE that
      // used to sit around it here is gone: one rule, both halves.
      .bind(me.id, Date.now() + LEASE_TAKE, id, gid, j.copies, j.wants || "{}", fronted(row(j), me.id), me.id).run();
    if (!r.meta.changes) {
      const now2 = await env.DB.prepare("SELECT status FROM jobs WHERE id=?").bind(id).first();
      return { error: now2?.status === "open" ? `Run cap is Rs ${CAP}` : "Someone already took it", code: 409 };
    }
    ev.runner = me.id;
  } else if (act === "release") {
    r = await env.DB.prepare("UPDATE jobs SET status='open',runner=NULL,sent=0,lease=NULL,shop='' WHERE id=? AND runner=? AND status='taken' AND COALESCE(shop,'')=?").bind(id, me.id, at).run(); ev.k = ditch ? "ditched" : "cancel";
    // 8.1.6 — a run is prepaid (8.1.1), so a ditched file is money the shop holds for paper it never made. The row
    // goes back to the feed and leaves the board, so pay_log is the only place that still says it was paid for.
    if (ditch && r.meta.changes) await payLog(env, id, me.id, "ditched", fronted(row(j), me.id), "shop", Date.now());
  } else if (act === "printed") {
    // printed jobs keep no clock: the owner may collect hours later, and reopening would lose the money owed
    r = await env.DB.prepare("UPDATE jobs SET status='printed',lease=NULL WHERE id=? AND runner=? AND status='taken' AND COALESCE(shop,'')=?").bind(id, me.id, at).run();
    // carrying your own print finishes it: there is no one to collect from, so it must not sit in the feed
    // waiting for a payment that can never happen. If classmates joined, it stays printed and they pay you.
    if (r.meta.changes && !payersOf(j).length) {
      const ps = psOf(j.pays); ps._done = Date.now();
      const done = await env.DB.prepare("UPDATE jobs SET pays=?,status='paid',amt=?,hasfile=0 WHERE id=? AND status='printed'").bind(JSON.stringify(ps), cost(j), id).run();
      // 6.19.4 — every other settlement writes a pay_log row; this one did not, so the one print a runner carries
      // for themselves left no record of what it cost
      if (done.meta.changes) { await delFile(env, id); await payLog(env, id, me.id, "settled", cost(j), "self", ps._done) }
    }
  } else if (act === "paid") { // owner or a +1 classmate pays their own share; the amount is computed here, never taken from the client
    const ws = wantsOf(j), raw = j.pays || "{}", ps = psOf(raw);
    // the runner is never a payer on a job they carry. An old client, or a tab opened before this fix, can
    // still send this: settle the job (everyone else has paid) instead of charging them for their own copies.
    if (me.id === j.runner) { // covers the runner carrying their own print too
      const owed = payersOf(j);
      if (!owed.every(u => ps[u])) return { error: "Nothing to pay on this one", code: 409 };
      const total = owed.reduce((s, u) => s + ((ps[u] && ps[u].a) || 0), 0);
      ps._done = Date.now();
      r = await env.DB.prepare("UPDATE jobs SET pays=?,status='paid',amt=?,hasfile=0 WHERE id=? AND status='printed' AND COALESCE(pays,'{}')=?").bind(JSON.stringify(ps), total, id, raw).run();
      if (!r.meta.changes) return { error: "Someone else paid at the same time. Refresh.", code: 409 };
      await delFile(env, id);
      await payLog(env, id, me.id, "settled", total, "runner", ps._done);
      return { ev: { ...ev, k: "paid", amt: 0, mode: "none" }, settled: true };
    }
    if (!(me.id === j.owner || ws[me.id]) || ps[me.id]) return { error: "Nothing to pay on this one", code: 409 };
    // `t` is the payer's own timestamp: the job row is swept eventually, and "when" is the first thing anyone
    // asks in a disagreement
    ps[me.id] = { a: share(j, me.id), m: b.mode === "cash" ? "cash" : "upi", t: Date.now() };
    const owed = payersOf(j), all = owed.every(u => ps[u]);
    const total = owed.reduce((s, u) => s + ((ps[u] && ps[u].a) || 0), 0); // only real payers, before _done joins the map
    if (all) ps._done = Date.now();
    r = await env.DB.prepare("UPDATE jobs SET pays=?,status=?,amt=?,hasfile=? WHERE id=? AND status='printed' AND COALESCE(pays,'{}')=?").bind(JSON.stringify(ps), all ? "paid" : "printed", all ? total : null, all ? 0 : j.hasfile, id, raw).run();
    if (r.meta.changes) {
      await payLog(env, id, me.id, "paid", ps[me.id].a, ps[me.id].m, ps[me.id].t);
      if (all) { await delFile(env, id); await payLog(env, id, "", "settled", total, "all", Date.now()) }
      ev.amt = ps[me.id].a; ev.mode = ps[me.id].m;
    } else return { error: "Someone else paid at the same time. Refresh.", code: 409 };
  } else if (act === "received") {
    /* 8.1.8 — the payer's word is a claim; this is the other half of it. The runner says the money arrived, and only
       then does the row leave the ledger. `r` is stamped on each payer's own claim, so a row where two people paid
       and one transfer has landed can be half-confirmed, which is the truth rather than a rounding. */
    const ps = psOf(j.pays);
    let n = 0;
    // `u` names whose money landed; an older client sends none and confirms every claim on the row, as it always did
    for (const u of Object.keys(ps)) if (u !== "_done" && (b.u == null || u === b.u) && ps[u] && !ps[u].r) { ps[u].r = Date.now(); n++ }
    if (!n) return { error: "Nothing to confirm on this one", code: 409 };
    r = await env.DB.prepare("UPDATE jobs SET pays=? WHERE id=? AND runner=? AND COALESCE(pays,'{}')=?").bind(JSON.stringify(ps), id, me.id, j.pays || "{}").run();
    ev.k = "received";
  } else if (act === "copies") {
    const n = Math.min(L.maxCopies, Math.max(1, b.n | 0));
    // the cap is checked at posting too, but more copies or +1s later can push a print past what any runner may front
    if (n > j.copies && cost({ ...j, copies: n }) > CAP) return { error: OVER, code: 409 };
    r = await env.DB.prepare("UPDATE jobs SET copies=? WHERE id=? AND owner=? AND status='open' AND COALESCE(shop,'')=''").bind(n, id, me.id).run();
  } else { // wants: compare-and-swap so two classmates tapping + at the same moment both land
    for (let i = 0; i < 4; i++) {
      const cur = await env.DB.prepare("SELECT wants,copies FROM jobs WHERE id=?").bind(id).first();
      if (!cur) return { error: "Not found", code: 404 };
      const raw = cur.wants || "{}", w = wantsOf(cur), v = Math.min(L.maxWants, Math.max(0, b.n | 0)), had = w[me.id] || 0;
      if (v) w[me.id] = v; else delete w[me.id];
      if (v > had && cost({ ...j, copies: cur.copies, wants: JSON.stringify(w) }) > CAP) return { error: OVER, code: 409 };
      r = await env.DB.prepare("UPDATE jobs SET wants=? WHERE id=? AND status='open' AND COALESCE(shop,'')='' AND COALESCE(wants,'{}')=?").bind(JSON.stringify(w), id, raw).run();
      if (r.meta.changes) { ev.k = "wants"; break }
      if (i === 3) return { error: "Busy, try again", code: 409 };
    }
  }
  if (!r || !r.meta.changes) return { error: "That job changed. Refresh.", code: 409 };
  return { ev };
}
