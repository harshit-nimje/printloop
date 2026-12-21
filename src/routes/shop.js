// shop.js — the student's side of the shop.
//
// 7.16.0 — these four routes lived in src/routes/desk.js, a module named for the counter and gated by a staff PIN,
// next to the student calls that need a session instead. Two auth models in one scope is how a route ends up
// guarded by the wrong one. They are here now: no staff key is read in this file, and `me` is the only identity.
import { shopName, shopUpi, tellDesk as tell, tellDeskHelp } from "./desk.js";
import { LEASE_TAKE } from "../../pages/rules.js";
import { aud } from "../visibility.js";

export async function shopRoutes(c) {
  const { env, req, p, now, J, limit, me } = c;
  if (!p.startsWith("/api/shop/")) return null;
  // a private print's news is its owner's alone, and a batch print's is its batch's: the same audience every other
  // event on the row has (src/visibility.js), so the class socket never carries a file name it may not see
  const audOf = async id => aud(await env.DB.prepare("SELECT owner,runner,batch,vis FROM jobs WHERE id=?").bind(id).first() || {});
  // the counter's own room, so its screen moves on this without waiting for its next poll
  const tellDesk = () => tell(c);

  // ---- what to pay, and to whom ------------------------------------------------
  // A student's phone needs the shop's UPI string to open the payment app. It is not a secret, it is printed on
  // the counter, and it is cached for a minute so the feed does not ask for it on every card.
  if (p === "/api/shop/info" && req.method === "GET")
    return J({ name: shopName(env), upi: shopUpi(env) }, 200, { "cache-control": "public, max-age=60" });

  // ---- hand this print to the shop ---------------------------------------------
  // 7.4.0 — the student pays first and this is the confirmation, not the claim: the file reaches the counter only
  // after they say the payment went through.
  // 7.4.0 — the student pays first and this is the confirmation, so the order is born 'paid'. The desk used to be
  // the one that said "money in"; that made the counter the bottleneck for its own queue, and it made the student
  // wait at the counter to hand over a file the server already had. Now the desk's only power over a paid order is
  // to dispute it (POST /api/desk/dispute), which puts it back in the student's hands.
  if (p === "/api/shop/send" && req.method === "POST") {
    if (!me) return J({ error: "Please sign in" }, 401);
    if (!me.gid) return J({ error: "Finish your profile" }, 403);
    if (!shopUpi(env)) return J({ error: "No shop is set up on this deployment (SHOP_UPI)." }, 503);
    if (await limit("shop:" + me.id, 30, 600000)) return J({ error: "Too many tries. Wait ten minutes." }, 429);
    const b = await req.json().catch(() => ({})), id = String(b.id || "");
    const j = await env.DB.prepare("SELECT id, owner, runner, file, status, COALESCE(shop,'') shop, gid, pages, copies, created, due, batch, vis FROM jobs WHERE id=? AND gid=?").bind(id, me.gid).first();
    if (!j) return J({ error: "No such print" }, 404);
    if (j.owner !== me.id) return J({ error: "That print is not yours" }, 403);
    // a runner may send their own claimed print straight from the run; it leaves the run as it goes
    if (j.status !== "open" && !(j.status === "taken" && j.runner === me.id)) return J({ error: "Only a live print can go to the shop" }, 409);
    if (j.shop) return J({ error: "Already at the shop", shop: j.shop }, 409);
    // the bytes are already stored; re-stamp the TTL so a print posted yesterday is still there at 9 a.m. tomorrow
    const f = await c.getFile(env, id);
    if (!f || !f.value) return J({ error: "The file is gone — post it again" }, 410);
    // 7.5.0 — only a file close to expiry is re-stamped. The stored TTL runs to the due time plus KEEP, and
    // rewriting the bytes costs a full copy against the 1,000-writes-a-day KV allowance. Measured from `due`, not
    // `created`: a one-hour print sent the same day has three days left, which a shut weekend can still outlast.
    if ((j.due || 0) + c.KEEP - now < 2 * 864e5) await c.putFile(env, id, f.value, 7 * 86400, f.type);
    // 8.1.1 — prepaid only. The counter prints what has been paid for, so the file is released only after the
    // student has paid the shop's UPI and said so; the `cash` path is gone with the student's payment-method
    // setting. A legacy 'q' row is still readable — the desk's "Payment in" releases it.
    const r = await env.DB.prepare("UPDATE jobs SET shop='paid', status='open', runner=NULL, sent=0, lease=?, run_id=NULL WHERE id=? AND owner=? AND (status='open' OR (status='taken' AND runner=?)) AND COALESCE(shop,'')=''").bind(now + LEASE_TAKE, id, me.id, me.id).run();
    if (!r.meta.changes) return J({ error: "It moved. Pull to refresh." }, 409);
    c.ping(me.gid, { k: "shop-send", id, owner: me.id, file: j.file, ...aud(j) });
    tellDesk();
    return J({ ok: true, shop: "paid", upi: shopUpi(env), name: shopName(env) });
  }

  // the runner hands every claimed file over at once; the 30-minute clock (lease) is now the shop's
  // 8.1.1 — and it is prepaid, like a single print: the bill is paid on the shop's UPI in the overlay before this
  // is called, so every file it releases is already paid for. Nothing here can be born 'q'.
  if (p === "/api/shop/run" && req.method === "POST") {
    if (!me?.gid) return J({ error: "Please sign in" }, 401);
    if (!shopUpi(env)) return J({ error: "No shop is set up on this deployment (SHOP_UPI)." }, 503);
    if (await limit("shop:" + me.id, 30, 600000)) return J({ error: "Too many tries. Wait ten minutes." }, 429);
    const rows = (await env.DB.prepare("UPDATE jobs SET shop='paid', lease=? WHERE gid=? AND runner=? AND status='taken' AND hasfile=1 AND COALESCE(shop,'')='' RETURNING id, owner, runner, file, batch, vis").bind(now + LEASE_TAKE, me.gid, me.id).all()).results;
    if (!rows.length) return J({ error: "Nothing to send" }, 409);
    for (const j of rows) c.ping(me.gid, { k: "shop-send", id: j.id, owner: j.owner, file: j.file, actor: me.id, ...aud(j) });
    tellDesk();
    return J({ ok: true, sent: rows.length });
  }

  // ---- student: I am at the counter -------------------------------------------------
  // 7.4.0 — the pile on the counter is silent. This is the one thing that turns a printed order into a queue at the
  // window: the desk sees "at counter" and knows somebody is standing there, and the code is what the two screens
  // already agree on.
  if (p === "/api/shop/collect" && req.method === "POST") {
    if (!me) return J({ error: "Please sign in" }, 401);
    const b = await req.json().catch(() => ({})), id = String(b.id || "");
    // 8.1.1 — a print a runner carried to the counter is theirs to collect: the runner says "I'm here" and the
    // counter hands the paper to them. A print nobody carried is collected by its owner, as it always was.
    const who = "(CASE WHEN runner IS NULL THEN owner=? ELSE runner=? END)";
    const r = await env.DB.prepare(`UPDATE jobs SET shop='collecting' WHERE id=? AND shop='printed' AND ${who}`).bind(id, me.id, me.id).run();
    if (!r.meta.changes) {
      const j = await env.DB.prepare("SELECT shop,owner,runner FROM jobs WHERE id=?").bind(id).first();
      if (j && j.shop === "collecting") return J({ ok: true, shop: "collecting" });
      const theirs = j && (j.runner ? j.runner === me.id : j.owner === me.id);
      return J({ error: j ? (theirs ? "That print is not on the counter yet" : "That print is not yours to collect") : "No such print" }, 409);
    }
    if (me.gid) c.ping(me.gid, { k: "shop-here", id, owner: me.id, ...(await audOf(id)) });
    tellDesk();
    return J({ ok: true, shop: "collecting" });
  }

  // ---- student: "no, the paper never reached me" --------------------------------
  // 8.1.3 — the runner's answer to "Files handed over to you?". The order goes back to the counter, where the desk
  // board shows it again, and the counter is told. Nothing new to store: "printed" already means "on the counter, not
  // in anyone's hands", so the row is its own message.
  // 8.1.6 — only while the run is still the runner's (status 'taken'). After the swipe to finish the row keeps
  // shop='collected', and a tap from a stale screen used to put a finished print back on the counter, which locked
  // the classmates' Pay button and showed the desk an order whose file was already gone.
  if (p === "/api/shop/help" && req.method === "POST") {
    if (!me) return J({ error: "Please sign in" }, 401);
    if (await limit("help:" + me.id, 10, 600000)) return J({ error: "Too many tries. Wait ten minutes." }, 429);
    const b = await req.json().catch(() => ({})), list = (Array.isArray(b.ids) ? b.ids : [b.id]).map(String).filter(Boolean).slice(0, 25);
    if (!list.length) return J({ error: "Which file?" }, 400);
    const r = await env.DB.prepare(`UPDATE jobs SET shop='printed', lease=NULL WHERE id IN (${list.map(() => "?").join(",")}) AND runner=? AND status='taken' AND shop IN ('collected','collecting')`).bind(...list, me.id).run();
    if (!r.meta.changes) return J({ error: "That file is not waiting on you" }, 409);
    // 8.1.7 — one query for the whole list. `await audOf(id)` inside the loop was a D1 round trip per file, one after
    // another, inside the request: twenty-five files was twenty-five waits before this answered at all.
    if (me.gid) {
      const rows = (await env.DB.prepare(`SELECT id,owner,runner,batch,vis FROM jobs WHERE id IN (${list.map(() => "?").join(",")})`).bind(...list).all()).results || [];
      for (const j of rows) c.ping(me.gid, { k: "shop-help", id: j.id, owner: j.owner, actor: me.id, ...aud(j) });
    }
    tellDesk(); tellDeskHelp(c, r.meta.changes);
    return J({ ok: true, changed: r.meta.changes, shop: "printed" });
  }

  // ---- student: "I paid" — the reference the desk checks its own phone against ----
  if (p === "/api/shop/utr" && req.method === "POST") {
    if (!me) return J({ error: "Please sign in" }, 401);
    const b = await req.json().catch(() => ({})), id = String(b.id || ""), utr = String(b.utr || "").trim().slice(0, 32);
    if (!/^[\w-]{4,32}$/.test(utr)) return J({ error: "That does not look like a UPI reference" }, 400);
    // 7.4.0 — the reference is optional now (the student pays first and confirms), but it is still the thing a
    // UPI webhook would match on later, so it is kept for any order the shop has not printed yet
    const r = await env.DB.prepare("UPDATE jobs SET utr=? WHERE id=? AND owner=? AND shop IN ('q','paid')").bind(utr, id, me.id).run();
    if (!r.meta.changes) return J({ error: "That order is not waiting for payment" }, 409);
    if (me.gid) c.ping(me.gid, { k: "shop-utr", id, owner: me.id, ...(await audOf(id)) });
    return J({ ok: true });
  }

  // 7.28.0 — an unmatched path under /api/shop/ is not this module's to answer. Returning null lets worker.js's own
  // 404 (the last line of the route chain) answer every unknown path in the API from one place, and leaves the
  // prefix open for a route added after this module.
  return null;
}
