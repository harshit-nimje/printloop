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
import { CE, WANTS } from "../lib/price-sql.js";
import { sha, rnd } from "../crypto.js";
import { sheets, fronted } from "../../pages/core.js";
// 8.1.10 — `wants` is JSON text written by an older build or a hand-run SQL fix as often as by this one, and
// `JSON.parse` on it was a 500 for the whole board: one bad row and the counter's screen went blank. src/jobs.js
// already has the guarded read; the desk uses that one instead of its own.
import { wantsOf } from "../jobs.js";
import { shopFrom, printerOf, LEASE_TAKE } from "../../pages/rules.js";
import { aud } from "../visibility.js";

const TOK = "d:";                     // KV prefix for a staff key
const LIFE = 12 * 3600;               // seconds a desk stays signed in
const PIN = env => String(env.DESK_PIN || "");
export const shopName = env => String(env.SHOP_NAME || "Xerox counter");
export const shopUpi = env => String(env.SHOP_UPI || "");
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
  jobs.note, jobs.created, jobs.runner, jobs.wants, jobs.pp, jobs.lease, jobs.amt, ru.name AS rname, jobs.shop, jobs.utr, ${CE("jobs")} AS amount,
  jobs.copies + COALESCE((SELECT SUM(CAST(value AS INTEGER)) FROM json_each(${WANTS("jobs")})),0) AS total,
  u.name AS oname, u.batch AS obatch, u.sec AS osec, g.name AS gname`;

// every desk tab sees every change; c.ping() would also fire a web push, and a push to a student about their own
// order is what the group event is for — this one is only for the other screens behind the counter
export const tellDesk = c => c.ctx.waitUntil(c.hub("g:desk").fetch("https://h/ping", { method: "POST", body: JSON.stringify({ k: "desk" }) }).catch(() => 0));
// 8.1.3 — a runner answered "no, the paper never reached me": the board repaints (the order is back on the counter) and
// the screen says why, in words, because a row that reappears on its own is not an explanation.
export const tellDeskHelp = (c, n) => c.ctx.waitUntil(c.hub("g:desk").fetch("https://h/ping", { method: "POST", body: JSON.stringify({ k: "shop-help", n: n || 1 }) }).catch(() => 0));

export async function deskRoutes(c) {
  const { env, req, p, now, J, limit, ip, delFile } = c;
  if (!(p.startsWith("/api/desk/") || p === "/ws/desk")) return null;
  // the column may not exist yet on a live database: the worker adds it before anything reads it
  await c.ready(env, "shop");

  // ---- who is at this keyboard -------------------------------------------------
  const bearer = (req.headers.get("authorization") || "").replace(/^Bearer /, "");
  // after a desk step moved rows: tell each print's own audience (src/visibility.js), then the other desk screens
  // `moved` is what the UPDATE returned, not what the desk asked for: a row that did not move is not news
  const announce = async (moved, k) => {
    const list = moved.map(x => x.id);
    const rows = (await env.DB.prepare(`SELECT id, gid, owner, runner, file, batch, vis, COALESCE(shop,'') shop FROM jobs WHERE id IN (${list.map(() => "?").join(",")})`).bind(...list).all()).results;
    const runs = new Map();   // runner -> one row, for the single "collect your run" notice
    for (const j of rows) {
      // 8.1.1 — every file of a run is announced. The batch used to be silent for every row but the runner's own, so
      // the class and the owners of the other four files never heard that their paper existed.
      const ev = k === "shop-collected" && j.runner ? "printed" : k;
      c.ping(j.gid, { k: ev, id: j.id, owner: j.owner, runner: j.runner, actor: ev === "printed" ? j.runner : "", file: j.file, ...aud(j) });
      if (k === "shop-printed" && j.runner && !runs.has(j.runner)) runs.set(j.runner, { gid: j.gid, id: j.id, owner: j.owner, file: j.file });
    }
    // the runner hears once, and only when the last file of the run is printed
    // 8.1.7 — one query for every runner in the batch; this asked D1 once per runner, in a loop, inside the request.
    const still = runs.size
      ? new Set((await env.DB.prepare(`SELECT DISTINCT runner FROM jobs WHERE runner IN (${[...runs.keys()].map(() => "?").join(",")}) AND shop='paid'`).bind(...runs.keys()).all()).results.map(x => x.runner))
      : new Set();
    for (const [runner, r] of runs) {
      if (still.has(runner)) continue;
      c.ping(r.gid, { k: "shop-ready", id: r.id, owner: r.owner, runner, actor: "", file: r.file });
    }
    tellDesk(c);
  };
  const staff = async () => {
    if (!/^dk_[a-f0-9]{32,}$/.test(bearer)) return false;
    return !!(await env.FILES.get(TOK + bearer));
  };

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
      `SELECT ${ROW} FROM jobs LEFT JOIN users u ON u.id=jobs.owner LEFT JOIN groups g ON g.id=jobs.gid LEFT JOIN users ru ON ru.id=jobs.runner
        WHERE COALESCE(jobs.shop,'') NOT IN ('','collected') ORDER BY jobs.created DESC LIMIT 300`).all()).results;
    // grouped the way the shop thinks: one class, one batch, one stack of paper
    const by = new Map();
    for (const o of rs) {
      const k = o.gid || "?";
      if (!by.has(k)) by.set(k, { gid: k, name: o.gname || "Class", batch: o.obatch, orders: [] });
      by.get(k).orders.push({
        // the owner paid for the classmates' +1 copies too (CE prices them), so the counter prints them too
        id: o.id, file: o.file, pages: o.pages, copies: o.total, colour: !!o.colour, two: !!o.two,
        size: o.size || "A4", runner: o.runner ? o.rname || "Runner" : "", by: o.lease,
        // a runner pays the shop for the paper, not the between-classmates figure
        amount: o.runner ? fronted({ ...o, colour: !!o.colour, two: !!o.two, wants: wantsOf(o) }, o.runner) : o.amount, state: o.shop, at: o.created, note: o.note || "",
        utr: o.utr || "", owner: { name: o.oname || "Student", batch: o.obatch, sec: o.osec },
      });
    }
    const all = [...by.values()].flatMap(g => g.orders);
    // payment is the student's word until a webhook exists, so show the desk what it can check by eye: the same UPI
    // reference on more than one order (one payment cannot have bought two prints) is flagged on both rows
    const refs = [...new Set(all.map(o => o.utr).filter(Boolean))];
    if (refs.length) {
      const n = new Map((await env.DB.prepare(`SELECT utr, COUNT(*) n FROM jobs WHERE COALESCE(shop,'')<>'' AND utr IN (SELECT value FROM json_each(?)) GROUP BY utr`).bind(JSON.stringify(refs)).all()).results.map(r => [r.utr, r.n]));
      for (const o of all) o.dup = !!o.utr && n.get(o.utr) > 1;
    }
    // 7.36.0 — what is walking in with a runner. The board only ever showed shop orders, so the counter could not
    // see the class's prints at all until a student was already at the window with a phone in their hand. Every one
    // of those rows has carried pages, copies, sides, colour, size and a due time since the second it was posted,
    // and this screen already polls: counting them costs one query. No file names and no bytes go back — only how
    // much paper, on which machine, and by when, so the long jobs can start before the runner arrives.
    const soon = now + 24 * 36e5, back = now - 24 * 36e5;
    const inc = (await env.DB.prepare(`SELECT pages, copies, two, colour, size, due FROM jobs
        WHERE COALESCE(shop,'')='' AND status IN ('open','taken') AND hasfile=1 AND due BETWEEN ? AND ?
        ORDER BY due LIMIT 200`).bind(back, soon).all()).results;
    // 7.36.3 — this map was called `ip`, in a file that already destructured `ip` (the caller's address) at the top.
    // It worked only because every read sits after the declaration, and the next edit inside this block that reads the
    // real `ip` would have hit the temporal dead zone. It is a map of printers.
    const perPrinter = new Map();
    for (const r of inc) {
      const k = printerOf(r), s = sheets(r) * (r.copies || 1);
      const e = perPrinter.get(k) || { printer: k, files: 0, sheets: 0 };
      e.files++; e.sheets += s; perPrinter.set(k, e);
    }
    const incoming = inc.length ? {
      n: inc.length,
      sheets: [...perPrinter.values()].reduce((s, p) => s + p.sheets, 0),
      late: inc.filter(r => r.due < now).length,
      next: inc[0].due,
      printers: [...perPrinter.values()].sort((a, b) => b.sheets - a.sheets || a.printer.localeCompare(b.printer)),
    } : null;
    // 7.5.0 — a short stamp of "what is on the board": a poll that finds the same one repaints nothing, which is
    // most polls on a quiet morning
    // the duplicate-reference flag is in the stamp too: it is the one thing on the board that can change without a
    // row changing, and the desk should not have to wait for the next order to see it
    // a hash of every row, not its length: one order swapped for another of the same size used to keep the stamp
    // 7.36.0 — and the incoming counts, or a print posted to the class would never reach the strip
    const stamp = await sha(all.map(o => o.id + o.state + o.amount + o.copies + (o.dup ? "!" : "")).join("|")
      + "|" + (incoming ? incoming.n + ":" + incoming.sheets + ":" + incoming.late + ":" + incoming.next + ":" +
        incoming.printers.map(p => p.printer + p.files + p.sheets).join(",") : ""));
    return J({
      name: shopName(env), upi: shopUpi(env), now, stamp,
      // 7.24.1 — the cap is a cut-off now, not a filter. Newest first means the row that falls off the end is the
      // oldest order on the board, and the desk is told when that happened instead of quietly showing less.
      truncated: rs.length >= 300,
      incoming,
      stats: {
        queued: all.filter(o => o.state === "q").length,
        paid: all.filter(o => o.state === "paid").length,
        printed: all.filter(o => o.state === "printed" || o.state === "collecting").length,
        here: all.filter(o => o.state === "collecting").length,
        sheets: all.filter(o => o.state !== "q").reduce((s, o) => s + (o.two ? Math.ceil(o.pages / 2) : o.pages) * o.copies, 0),
        money: all.filter(o => o.state !== "q" && !o.runner).reduce((s, o) => s + o.amount, 0),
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
        "cache-control": "no-store", "x-content-type-options": "nosniff",
        // 7.3.3 — every other reply on this route goes through J(), which carries CORS. This one did not, and a
        // cross-origin fetch of a PDF with no `access-control-allow-origin` is not a 4xx the caller can read: the
        // browser refuses the body outright and the desk saw "NetworkError when attempting to fetch resource".
        ...c.cors,
      },
    });
  }

  // ---- desk: undo a hand-over ---------------------------------------------------
  // 7.16.0 — "Handed over" is one tap and it settles the order: status='paid', the amount written, the file hidden.
  // A tap on the wrong row used to be unrecoverable. This is the way back, and it is deliberately not a row in the
  // SHOP table: that table is the forward lifecycle, and an undo is not a state the order passes through — it is a
  // correction, with its own fields to put back.
  if (p === "/api/desk/undo" && req.method === "POST") {
    if (!(await staff())) return J({ error: "Sign in at the desk" }, 401);
    const b = await req.json().catch(() => ({})), list = ids(b);
    if (!list.length) return J({ error: "No orders picked" }, 400);
    const q = list.map(() => "?").join(",");
    // 8.1.16 — a print nobody carried is settled at the window, and 8.1.15 deletes its bytes at the hand-over: there
    // is nothing left to put back. The undo used to set hasfile=1 on such a row anyway, so the desk said "Back on
    // the counter" for a print whose file was gone and could never be printed again. Only a runner's row — whose
    // bytes go on the runner's own swipe, not here — still has a file to hand back. A runner's own print is settled
    // by their swipe and its file is deleted then, so that one is out too.
    const moved = (await env.DB.prepare(`UPDATE jobs SET shop='printed', status=CASE WHEN runner IS NULL THEN 'open' ELSE 'taken' END, pays=CASE WHEN runner IS NULL THEN pays ELSE NULL END, amt=NULL, hasfile=1
      WHERE id IN (${q}) AND shop='collected' AND runner IS NOT NULL AND status<>'paid' AND COALESCE(pays,'{}') IN ('','{}') RETURNING id`).bind(...list).all()).results;
    if (moved.length) await announce(moved, "shop-undone");
    return J({ ok: true, changed: moved.length });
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
    const moved = (await env.DB.prepare(`UPDATE jobs SET shop='', utr=NULL, lease=CASE WHEN runner IS NULL THEN NULL ELSE ? END WHERE id IN (${q}) AND shop IN (${from.map(() => "?").join(",")}) RETURNING id`)
      .bind(now + LEASE_TAKE, ...list, ...from).all()).results;
    if (moved.length) await announce(moved, "shop-dispute");
    return J({ ok: true, changed: moved.length });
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
      // 7.16.0 — back to the queue: paid, but not printed. From 'q' this is the legacy "money in"; from 'printed' it
      // is the cancelled batch, and the amount is recomputed rather than kept, because nothing was settled.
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
    const move = (set, who) => env.DB.prepare(`UPDATE jobs SET ${set} WHERE id IN (${q}) AND shop IN (${from.map(() => "?").join(",")})${who} RETURNING id`).bind(...list, ...from);
    let moved;
    if (to === "collected") {
      // 8.1.1 — a runner's file is not settled here. The paper is in the runner's hands, not the class's yet: the
      // row stays 'taken' at shop='collected' and the runner's swipe to finish is what turns it into 'printed' (so
      // classmates can pay) or settles it (their own print, nobody to collect from). A print nobody carried is still
      // settled at the window, as it always was.
      const res = await env.DB.batch([
        move(SETS.collected, " AND runner IS NULL"),
        move("shop='collected', lease=NULL", " AND runner IS NOT NULL"),
      ]);
      moved = res.flatMap(x => x.results);
      // 8.1.15 — the row said hasfile=0 but the object stayed in the store, so the print could still be pulled by
      // id after it had been handed over. The bytes go with the hand-over.
      if (moved.length) {
        const settled = (await env.DB.prepare(`SELECT id FROM jobs WHERE id IN (${q}) AND status='paid'`).bind(...list).all()).results;
        for (const x of settled) await delFile(env, x.id);
      }
    } else moved = (await move(SETS[to], "").all()).results;
    if (ev && moved.length) await announce(moved, ev);
    return J({ ok: true, changed: moved.length, to });
  }


}
