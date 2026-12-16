// 7.0.0 — the shop side.
//
// PrintLoop used to end at the counter: a runner carried the class's prints there, the shop PC received the bytes
// over a peer-to-peer socket from that runner's phone, and the money moved between classmates afterwards. Every
// step of that depends on one student being free at 11 a.m.
//
// This is the other shape. The student hands the file to the shop instead of to a classmate. The bytes are already
// on the server (that is what posting a print does), so the shop PC needs no runner, no phone and no download: it
// opens its own board, sees the batch, and prints. Money is settled before the paper exists — the student pays the
// shop's own UPI, the desk confirms the credit on the phone in its hand, and only then does the print button work.
//
// State lives in one column, `jobs.shop`, because everything else about an order (pages, copies, sides, colour,
// price, the bytes, the class) is already on the job row. Four values, in order, and every transition is a
// guarded UPDATE, so two desk tabs tapping at once cannot skip a step:
//
//   ''            not a shop order — the runner flow, untouched
//   'q'           queued: submitted, not yet paid
//   'paid'        money is in — this is the only state that may print
//   'printed'     paper is on the counter
//   'collected'   handed over; the row becomes status='paid' and the existing sweep clears it
//
// The desk is not a student, so these routes run before the class gate in src/worker.js and carry their own
// staff token: a PIN login, a random bearer key in KV, twelve hours.
import { CE } from "../lib/price-sql.js";
import { sha, rnd } from "../crypto.js";
import { shopFrom } from "../../pages/rules.js";

const TOK = "d:";                     // KV prefix for a staff key
const LIFE = 12 * 3600;               // seconds a desk stays signed in
const PIN = env => String(env.DESK_PIN || "");
const shopName = env => String(env.SHOP_NAME || "Xerox counter");
const shopUpi = env => String(env.SHOP_UPI || "");
// the /64 an IPv6 address sits in, "::" expanded first (2001:db8::1 and 2001:db8::a:b:c:d are one network); IPv4 as is
export const net64 = ip => {
  if (!ip.includes(":")) return ip;
  const [h, t] = ip.split("::"), a = h ? h.split(":") : [], b = t ? t.split(":") : [];
  const all = t === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b];
  return all.slice(0, 4).map(x => (parseInt(x, 16) || 0).toString(16)).join(":");
};
const ids = b => (Array.isArray(b && b.ids) ? b.ids : []).filter(x => typeof x === "string" && x).slice(0, 60);

// one row shape for the board and for the student's own card: the job, its price, who sent it, where it is
// CE() prices a row by its table name, so this one stays `jobs` — no alias, and every column carries it
const ROW = `jobs.id, jobs.gid, jobs.owner, jobs.file, jobs.pages, jobs.copies, jobs.colour, jobs.two, jobs.size,
  jobs.note, jobs.created, jobs.shop, jobs.utr, ${CE("jobs")} AS amount,
  jobs.copies + COALESCE((SELECT SUM(CAST(value AS INTEGER)) FROM json_each(jobs.wants)),0) AS total,
  u.name AS oname, u.batch AS obatch, u.sec AS osec, g.name AS gname`;

export async function deskRoutes(c) {
  const { env, req, p, now, J, limit, me, ip } = c;
  const isDesk = p.startsWith("/api/desk/") || p === "/ws/desk", isShop = p.startsWith("/api/shop/");
  if (!isDesk && !isShop) return null;
  // the column may not exist yet on a live database: the worker adds it before anything reads it
  await c.ready(env, "shop");

  // ---- who is at this keyboard -------------------------------------------------
  const bearer = (req.headers.get("authorization") || "").replace(/^Bearer /, "");
  // every desk tab sees every change; c.ping() would also fire a web push, and a push to a student about their own
  // order is what the group event is for — this one is only for the other screens behind the counter
  const tellDesk = () => c.ctx.waitUntil(c.hub("g:desk").fetch("https://h/ping", { method: "POST", body: JSON.stringify({ k: "desk" }) }).catch(() => 0));
  const staff = async () => {
    if (!/^dk_[a-f0-9]{32,}$/.test(bearer)) return false;
    return !!(await env.FILES.get(TOK + bearer));
  };

  // ---- public: what to pay, and to whom ---------------------------------------
  // A student's phone needs the shop's UPI string to open the payment app. It is not a secret, it is printed on
  // the counter, and it is cached for a minute so the feed does not ask for it on every card.
  if (isShop && p === "/api/shop/info" && req.method === "GET")
    return J({ name: shopName(env), upi: shopUpi(env) }, 200, { "cache-control": "public, max-age=60" });

  // ---- desk: sign in ----------------------------------------------------------
  if (p === "/api/desk/login" && req.method === "POST") {
    if (!PIN(env)) return J({ error: "The desk is not set up: no DESK_PIN on this deployment." }, 503);
    // an IPv6 client owns a whole /64, so the budget is per /64: one address each would be no budget at all
    const who = net64(ip);
    if (await limit("desk:" + who, 10, 600000)) return J({ error: "Too many tries. Wait ten minutes." }, 429);
    const b = await req.json().catch(() => ({}));
    // constant-ish work either way: a wrong PIN costs the same as a right one
    const got = await sha(String(b.pin || "")), want = await sha(PIN(env));
    if (got !== want) return J({ error: "Wrong PIN" }, 401);
    const key = "dk_" + rnd(24);
    await env.FILES.put(TOK + key, "1", { expirationTtl: LIFE });
    return J({ token: key, name: shopName(env), upi: shopUpi(env), exp: now + LIFE * 1000 });
  }

  if (p === "/api/desk/out" && req.method === "POST") {
    if (bearer.startsWith("dk_")) await env.FILES.delete(TOK + bearer);
    return J({ ok: true });
  }

  // ---- desk: live, without a poll every five seconds ---------------------------
  // 7.5.0 — the board used to be a 5-second poll: 17,280 requests a day from one idle counter screen, a sixth of the
  // Workers free tier spent on a screen nobody was looking at. The desk gets the same socket the class feed has, in
  // a room of its own ("desk" is not a group id), and polling drops to a 30-second reconciliation.
  // a browser cannot put a header on a WebSocket, and the twelve-hour key must not ride in a URL (URLs land in
  // logs): the socket carries a one-use ticket that lives two minutes, the same shape as the class feed's wt_
  if (p === "/api/desk/ticket" && req.method === "POST") {
    if (!(await staff())) return J({ error: "Sign in at the desk" }, 401);
    const t = "dw_" + rnd(16);
    await c.handoffPut(env, "dw:" + t, "1", 120);
    return J({ ticket: t });
  }
  if (p === "/ws/desk") {
    const t = new URL(req.url).searchParams.get("t") || "";
    if (!(/^dw_[a-f0-9]{32}$/.test(t) && await c.handoffTake(env, "dw:" + t))) return J({ error: "Sign in at the desk" }, 401);
    if (req.headers.get("Upgrade") !== "websocket") return J({ error: "ws only" }, 426);
    return c.hub("g:desk").fetch(new Request("https://h/ws?k=g&b=0&u=desk", req));
  }

  // ---- desk: the board --------------------------------------------------------
  if (p === "/api/desk/board" && req.method === "GET") {
    if (!(await staff())) return J({ error: "Sign in at the desk" }, 401);
    const rs = (await env.DB.prepare(
      `SELECT ${ROW} FROM jobs LEFT JOIN users u ON u.id=jobs.owner LEFT JOIN groups g ON g.id=jobs.gid
        WHERE COALESCE(jobs.shop,'') NOT IN ('','collected') ORDER BY jobs.gid, jobs.created LIMIT 300`).all()).results;
    // grouped the way the shop thinks: one class, one batch, one stack of paper
    const by = new Map();
    for (const o of rs) {
      const k = o.gid || "?";
      if (!by.has(k)) by.set(k, { gid: k, name: o.gname || "Class", batch: o.obatch, orders: [] });
      by.get(k).orders.push({
        // the owner paid for the classmates' +1 copies too (CE prices them), so the counter prints them too
        id: o.id, file: o.file, pages: o.pages, copies: o.total, colour: !!o.colour, two: !!o.two,
        size: o.size || "A4", amount: o.amount, state: o.shop, at: o.created, note: o.note || "",
        utr: o.utr || "", owner: { name: o.oname || "Student", batch: o.obatch, sec: o.osec },
      });
    }
    const all = [...by.values()].flatMap(g => g.orders);
    // payment is the student's word until a webhook exists, so show the desk what it can check by eye: the same UPI
    // reference on more than one order (one payment cannot have bought two prints) is flagged on both rows
    const refs = [...new Set(all.map(o => o.utr).filter(Boolean))];
    if (refs.length) {
      const n = new Map((await env.DB.prepare(`SELECT utr, COUNT(*) n FROM jobs WHERE COALESCE(shop,'')<>'' AND utr IN (${refs.map(() => "?").join(",")}) GROUP BY utr`).bind(...refs).all()).results.map(r => [r.utr, r.n]));
      for (const o of all) o.dup = !!o.utr && n.get(o.utr) > 1;
    }
    // 7.5.0 — a short stamp of "what is on the board": a poll that finds the same one repaints nothing, which is
    // most polls on a quiet morning
    // the duplicate-reference flag is in the stamp too: it is the one thing on the board that can change without a
    // row changing, and the desk should not have to wait for the next order to see it
    // a hash of every row, not its length: one order swapped for another of the same size used to keep the stamp
    const stamp = await sha(all.map(o => o.id + o.state + o.amount + o.copies + (o.dup ? "!" : "")).join("|"));
    return J({
      name: shopName(env), upi: shopUpi(env), now, stamp,
      stats: {
        queued: all.filter(o => o.state === "q").length,
        paid: all.filter(o => o.state === "paid").length,
        printed: all.filter(o => o.state === "printed" || o.state === "collecting").length,
        here: all.filter(o => o.state === "collecting").length,
        sheets: all.filter(o => o.state !== "q").reduce((s, o) => s + (o.two ? Math.ceil(o.pages / 2) : o.pages) * o.copies, 0),
        money: all.filter(o => o.state !== "q").reduce((s, o) => s + o.amount, 0),
      },
      groups: [...by.values()],
    });
  }

  // ---- desk: the bytes --------------------------------------------------------
  // Same store the class previews from (src/files.js), served under the staff key so the shop PC never needs a
  // student's session, and never a peer-to-peer socket to somebody's phone.
  if (p === "/api/desk/file" && req.method === "GET") {
    if (!(await staff())) return J({ error: "Sign in at the desk" }, 401);
    // 7.15.2 — this route streams up to 20 MB per call and had no limit at all, behind a staff key that lives in
    // localStorage for twelve hours. A leaked key (a shared counter PC, a synced browser) could pull the whole
    // class's paperwork. 240 a minute is four times a sixty-file batch.
    if (await limit("df:" + ip, 240, 60000)) return J({ error: "Too many file reads. Wait a minute." }, 429);
    const id = new URL(req.url).searchParams.get("id") || "";
    if (!/^[\w-]{4,64}$/.test(id)) return J({ error: "Bad id" }, 400);
    const row = await env.DB.prepare("SELECT file FROM jobs WHERE id=? AND COALESCE(shop,'')<>''").bind(id).first();
    if (!row) return J({ error: "Not a shop order" }, 404);
    const f = await c.getFile(env, id);
    if (!f || !f.value) return J({ error: "The file is gone — ask the student to send it again" }, 410);
    return new Response(f.value, {
      headers: {
        "content-type": f.type || "application/pdf",
        "content-disposition": `inline; filename="${String(row.file || id).replace(/[^\w.\-]/g, "_")}"`,
        "cache-control": "no-store",
        // 7.3.3 — every other reply on this route goes through J(), which carries CORS. This one did not, and a
        // cross-origin fetch of a PDF with no `access-control-allow-origin` is not a 4xx the caller can read: the
        // browser refuses the body outright and the desk saw "NetworkError when attempting to fetch resource".
        ...c.cors,
      },
    });
  }

  // ---- desk: the money did not arrive ------------------------------------------
  // 7.4.0 — the replacement for "Money in". The student says they paid; if the shop cannot see the credit, this
  // hands the file straight back to them (shop='' puts the card back in the feed with Shop on it again) and tells
  // them why. Not offered once the paper exists: at that point the honest exit is handed over, or a refund.
  if (p === "/api/desk/dispute" && req.method === "POST") {
    if (!(await staff())) return J({ error: "Sign in at the desk" }, 401);
    const b = await req.json().catch(() => ({})), list = ids(b);
    if (!list.length) return J({ error: "No orders picked" }, 400);
    const q = list.map(() => "?").join(",");
    const from = shopFrom("dispute");
    const r = await env.DB.prepare(`UPDATE jobs SET shop='', utr=NULL WHERE id IN (${q}) AND shop IN (${from.map(() => "?").join(",")})`)
      .bind(...list, ...from).run();
    if (r.meta.changes) {
      const rows = (await env.DB.prepare(`SELECT id, gid, owner, file FROM jobs WHERE id IN (${q})`).bind(...list).all()).results;
      for (const j of rows) c.ping(j.gid, { k: "shop-dispute", id: j.id, owner: j.owner, file: j.file });
      tellDesk();
    }
    return J({ ok: true, changed: r.meta.changes });
  }

  // ---- desk: move an order along ----------------------------------------------
  if (p === "/api/desk/mark" && req.method === "POST") {
    if (!(await staff())) return J({ error: "Sign in at the desk" }, 401);
    const b = await req.json().catch(() => ({})), list = ids(b), to = String(b.to || "");
    if (!list.length) return J({ error: "No orders picked" }, 400);
    const q = list.map(() => "?").join(",");
    // 7.7.0 — the four transitions are one table in pages/rules.js. This used to be an if/else chain whose every arm
    // restated "which states may become this one" inside a WHERE clause; the rule now comes from the same declaration
    // the card reads, and the WHERE only carries it out.
    const SETS = {
      paid: "shop='paid'",
      printed: "shop='printed'",
      collected: `shop='collected', status='paid', hasfile=0, amt=${CE("jobs")}`,
      cancel: "shop=''",
    };
    const EV = { paid: "shop-paid", printed: "shop-printed", collected: "shop-collected", cancel: "shop-cancel" };
    if (!SETS[to]) return J({ error: "Unknown step" }, 400);
    const from = shopFrom(to);
    if (!from.length) return J({ error: "That step is not in the table" }, 400);
    const ev = EV[to];
    const r = await env.DB.prepare(`UPDATE jobs SET ${SETS[to]} WHERE id IN (${q}) AND shop IN (${from.map(() => "?").join(",")})`)
      .bind(...list, ...from).run();
    if (ev && r.meta.changes) {
      const rows = (await env.DB.prepare(`SELECT id, gid, owner, file FROM jobs WHERE id IN (${q})`).bind(...list).all()).results;
      for (const j of rows) c.ping(j.gid, { k: ev, id: j.id, owner: j.owner, file: j.file });
      tellDesk();
    }
    return J({ ok: true, changed: r.meta.changes, to });
  }

  // ---- student: hand this print to the shop ------------------------------------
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
    const j = await env.DB.prepare("SELECT id, owner, file, status, COALESCE(shop,'') shop, gid, pages, copies, created, due FROM jobs WHERE id=? AND gid=?").bind(id, me.gid).first();
    if (!j) return J({ error: "No such print" }, 404);
    if (j.owner !== me.id) return J({ error: "That print is not yours" }, 403);
    if (j.status !== "open") return J({ error: "Only a live print can go to the shop" }, 409);
    if (j.shop) return J({ error: "Already at the shop", shop: j.shop }, 409);
    // the bytes are already stored; re-stamp the TTL so a print posted yesterday is still there at 9 a.m. tomorrow
    const f = await c.getFile(env, id);
    if (!f || !f.value) return J({ error: "The file is gone — post it again" }, 410);
    // 7.5.0 — only a file close to expiry is re-stamped. The stored TTL runs to the due time plus KEEP, and
    // rewriting the bytes costs a full copy against the 1,000-writes-a-day KV allowance. Measured from `due`, not
    // `created`: a one-hour print sent the same day has three days left, which a shut weekend can still outlast.
    if ((j.due || 0) + c.KEEP - now < 2 * 864e5) await c.putFile(env, id, f.value, 7 * 86400, f.type);
    const r = await env.DB.prepare("UPDATE jobs SET shop='paid' WHERE id=? AND owner=? AND status='open' AND COALESCE(shop,'')=''").bind(id, me.id).run();
    if (!r.meta.changes) return J({ error: "It moved. Pull to refresh." }, 409);
    c.ping(me.gid, { k: "shop-send", id, owner: me.id, file: j.file });
    tellDesk();
    return J({ ok: true, shop: "paid", upi: shopUpi(env), name: shopName(env) });
  }

  // ---- student: I am at the counter -------------------------------------------------
  // 7.4.0 — the pile on the counter is silent. This is the one thing that turns a printed order into a queue at the
  // window: the desk sees "at counter" and knows somebody is standing there, and the code is what the two screens
  // already agree on.
  if (p === "/api/shop/collect" && req.method === "POST") {
    if (!me) return J({ error: "Please sign in" }, 401);
    const b = await req.json().catch(() => ({})), id = String(b.id || "");
    const r = await env.DB.prepare("UPDATE jobs SET shop='collecting' WHERE id=? AND owner=? AND shop='printed'").bind(id, me.id).run();
    if (!r.meta.changes) {
      const j = await env.DB.prepare("SELECT shop FROM jobs WHERE id=? AND owner=?").bind(id, me.id).first();
      if (j && j.shop === "collecting") return J({ ok: true, shop: "collecting" });
      return J({ error: j ? "That print is not on the counter yet" : "No such print" }, 409);
    }
    if (me.gid) c.ping(me.gid, { k: "shop-here", id, owner: me.id });
    tellDesk();
    return J({ ok: true, shop: "collecting" });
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
    if (me.gid) c.ping(me.gid, { k: "shop-utr", id, owner: me.id });
    return J({ ok: true });
  }

  return J({ error: "Not found" }, 404);
}
