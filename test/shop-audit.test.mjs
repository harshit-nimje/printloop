// 7.6.2 — the shop audit: a paid order survives the sweeps, the counter prints what was paid for (the +1 copies
// included, never more pages than were declared), and the board's stamp notices one order swapped for another.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hasSqlite, makeEnv, req, json, PDF } from "./harness.mjs";
import { KEEP, padFor } from "../pages/core.js";
import { net64 } from "../src/routes/desk.js";

let lib = null;
try { lib = await import("pdf-lib") } catch { lib = null }
const skip = hasSqlite ? false : "run `npm i -D better-sqlite3` to test the backend";

async function load() {
  const { env, db, ctx } = makeEnv();
  Object.assign(env, { DESK_PIN: "4242", SHOP_UPI: "xerox@sfit", SHOP_NAME: "SFIT Xerox" });
  const w = await import("../src/worker.js");
  return { default: w.default, env, ctx, db };
}
async function signup(api, email) {
  api.db.prepare("INSERT OR IGNORE INTO users(id,email,created) VALUES(?,?,0)").run(email.split("@")[0] + "-id", email);
  const o = await json(await req(api, api.ctx, "/api/otp", { method: "POST", body: { email } }));
  const v = await json(await req(api, api.ctx, "/api/verify", { method: "POST", body: { email, code: o.dev_code } }));
  await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: v.token, body: { batch: 1, name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "TE", sec: "A" } }));
  return v.token;
}
async function post(api, token, name = "notes.pdf") {
  const fd = new FormData();
  fd.append("meta", JSON.stringify({ file: name, pages: 1, dueH: 1, copies: 1 }));
  fd.append("file", new Blob([PDF()], { type: "application/pdf" }), name);
  return (await json(await req(api, api.ctx, "/api/jobs", { method: "POST", token, body: fd, raw: true }))).id;
}
const board = async (api) => {
  const d = await json(await req(api, api.ctx, "/api/desk/login", { method: "POST", body: { pin: "4242" } }));
  return json(await req(api, api.ctx, "/api/desk/board", { token: d.token }));
};

test("the hourly sweep keeps a paid shop order past its due time, and settles one nobody ever collected", { skip }, async () => {
  const api = await load(), t = await signup(api, "a@student.sfit.ac.in");
  const paid = await post(api, t, "paid.pdf"), idle = await post(api, t, "idle.pdf");
  assert.equal((await json(await req(api, api.ctx, "/api/shop/send", { method: "POST", token: t, body: { id: paid } }))).status, 200);
  api.db.prepare("UPDATE jobs SET due=?").run(Date.now() - KEEP - 3600e3);
  const waits = [];
  await api.default.scheduled({ cron: "17 * * * *" }, api.env, { waitUntil: p => waits.push(p) });
  await Promise.allSettled(waits);
  assert.ok(api.db.prepare("SELECT 1 FROM jobs WHERE id=?").get(paid), "a paid order was deleted by the sweep");
  assert.equal(api.db.prepare("SELECT 1 FROM jobs WHERE id=?").get(idle), undefined, "an expired open print should still go");
});

test("an order the shop never collected stops eating a board slot after fourteen days", { skip }, async () => {
  // 7.24.1 — a shop row was excluded from both sweeps with no clock, so an abandoned order lived for ever and
  // permanently cost the counter one of its 300 board slots. It is now settled to `collected` at fourteen days,
  // which is the state that already means "the sweep owns it from here": gone at 35 days, pay_log keeps the claim.
  const api = await load(), t = await signup(api, "d@student.sfit.ac.in");
  const stale = await post(api, t, "stale.pdf"), fresh = await post(api, t, "fresh.pdf");
  for (const id of [stale, fresh]) await json(await req(api, api.ctx, "/api/shop/send", { method: "POST", token: t, body: { id } }));
  api.db.prepare("UPDATE jobs SET created=? WHERE id=?").run(Date.now() - 15 * 864e5, stale);
  api.db.prepare("UPDATE jobs SET created=? WHERE id=?").run(Date.now() - 2 * 864e5, fresh);
  const waits = [];
  await api.default.scheduled({ cron: "17 * * * *" }, api.env, { waitUntil: p => waits.push(p) });
  await Promise.allSettled(waits);
  const row = api.db.prepare("SELECT shop,status,hasfile FROM jobs WHERE id=?").get(stale);
  assert.equal(row.shop, "collected", "a fifteen-day-old uncollected order is still holding a board slot");
  assert.equal(row.status, "paid", "a settled shop row carries the status the 35-day sweep reads");
  assert.equal(row.hasfile, 0, "and it stops promising a file it may no longer have");
  assert.equal(api.db.prepare("SELECT shop FROM jobs WHERE id=?").get(fresh).shop, "paid", "a two-day-old order is untouched");
  // the next hourly run after 35 days is what deletes it, exactly as it does for any other settled row
  api.db.prepare("UPDATE jobs SET created=? WHERE id=?").run(Date.now() - 36 * 864e5, stale);
  const more = [];
  await api.default.scheduled({ cron: "17 * * * *" }, api.env, { waitUntil: p => more.push(p) });
  await Promise.allSettled(more);
  assert.equal(api.db.prepare("SELECT 1 FROM jobs WHERE id=?").get(stale), undefined, "a settled shop row is never swept");
});

test("the board shows the newest 300, and says so when it had to cut", { skip }, async () => {
  // 7.24.1 — the board used to sort oldest first, so the three hundred rows it kept were the three hundred OLDEST:
  // once that many uncollected orders existed, a new paid order was not in the reply at all.
  const api = await load(), t = await signup(api, "e@student.sfit.ac.in");
  const gid = api.db.prepare("SELECT gid FROM users WHERE email=?").get("e@student.sfit.ac.in").gid;
  const ins = api.db.prepare("INSERT INTO jobs(id,gid,owner,file,pages,due,colour,two,copies,note,status,amt,hasfile,created,batch,shop) VALUES(?,?,?,'Shop order',1,?,0,0,1,'old','open',10,0,?,1,'printed')");
  const base = Date.now() - 20 * 864e5;
  for (let i = 0; i < 300; i++) ins.run("old" + i, gid, "zzz-other", base + i, base + i);
  // a real, brand-new order: a print handed to the shop and paid for
  const made = await post(api, t, "new.pdf");
  assert.equal((await json(await req(api, api.ctx, "/api/shop/send", { method: "POST", token: t, body: { id: made } }))).status, 200);
  const b = await board(api);
  const ids = (b.groups || []).flatMap(g => g.orders).map(o => o.id);
  assert.equal(ids.length, 300, "the cap is still 300 rows");
  assert.ok(ids.includes(made), "the newest order was not on the board at all");
  assert.equal(b.truncated, true, "the desk was not told the board was cut");
});

test("the board prints the classmates' +1 copies the owner paid for", { skip }, async () => {
  const api = await load(), t = await signup(api, "b@student.sfit.ac.in");
  const id = await post(api, t);
  api.db.prepare("UPDATE jobs SET wants=? WHERE id=?").run(JSON.stringify({ "x-id": 2 }), id);
  await json(await req(api, api.ctx, "/api/shop/send", { method: "POST", token: t, body: { id } }));
  const o = (await board(api)).groups[0].orders[0];
  assert.equal(o.copies, 3, "1 copy + 2 asked for by a classmate");
});

test("one order swapped for another of the same shape changes the board's stamp", { skip }, async () => {
  const api = await load(), t = await signup(api, "c@student.sfit.ac.in");
  const a = await post(api, t, "a.pdf"), b = await post(api, t, "b.pdf");
  await json(await req(api, api.ctx, "/api/shop/send", { method: "POST", token: t, body: { id: a } }));
  const before = (await board(api)).stamp;
  api.db.prepare("UPDATE jobs SET shop='' WHERE id=?").run(a);
  api.db.prepare("UPDATE jobs SET shop='paid' WHERE id=?").run(b);
  assert.notEqual((await board(api)).stamp, before);
});

test("the desk PIN budget is per IPv6 /64, however the address is written", () => {
  assert.equal(net64("1.2.3.4"), "1.2.3.4");
  assert.equal(net64("2001:db8::1"), net64("2001:0db8:0:0:a:b:c:d"));
  assert.equal(net64("2001:db8:1:2::5"), "2001:db8:1:2");
});

const pdf = async n => { const d = await lib.PDFDocument.create(); for (let i = 0; i < n; i++) d.addPage([595.28, 841.89]); return d.save() };
const order = (pages, extra = {}) => ({ id: "o", file: "o.pdf", pages, copies: 1, two: false, amount: 3, state: "paid", owner: { name: "S" }, ...extra });

test("a PDF holding more pages than were paid for is held back", { skip: lib ? false : "npm i -D pdf-lib" }, async () => {
  const { mergeBatch } = await import("../pages/desk-pdf.js");
  const r = await mergeBatch(lib, { name: "X", group: { name: "g" }, orders: [order(1)], getBytes: async () => pdf(40) });
  assert.equal(r.merged, 0);
  assert.match(r.failed[0].error, /40 pages, paid for 1/);
});

test("two-sided copies of an odd file each start on a fresh sheet", { skip: lib ? false : "npm i -D pdf-lib" }, async () => {
  const { mergeBatch } = await import("../pages/desk-pdf.js");
  const r = await mergeBatch(lib, { name: "X", group: { name: "g" }, orders: [order(3, { two: true, copies: 2 })], getBytes: async () => pdf(3) });
  const out = await lib.PDFDocument.load(r.bytes);
  assert.equal(out.getPageCount(), 2 * (3 + padFor(3, true)));
});

test("the desk page wires its row Print button, pins pdf-lib, and never stays busy", async () => {
  const src = (await import("node:fs")).readFileSync(new URL("../pages/desk.js", import.meta.url), "utf8");
  const sel = /closest\("([^"]+)"\)/.exec(src)[1];
  for (const a of [...src.matchAll(/t\.dataset\.(\w+)/g)].map(m => m[1]).filter(a => a !== "id")) {   // data-id is a payload, not a trigger
    const attr = "data-" + a.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
    assert.ok(sel.includes("[" + attr + "]"), attr + " is handled but the click never reaches it");
  }
  assert.match(src, /s\.integrity = "sha384-/);
  assert.equal((src.match(/finally \{ busy = ""; render\(\) \}/g) || []).length, 2);
  // one visibilitychange listener for the page's life, not one more per sign-in
  assert.equal((src.match(/addEventListener\("visibilitychange"/g) || []).length, 1);
  assert.ok(src.indexOf('addEventListener("visibilitychange"') > src.indexOf("\nfunction start()") + 200, "listener sits outside start()");
  assert.match(src, /inp\.oninput = \(\) => \{ go\.disabled/);   // the PIN button must be enable-able
  // a batch prints what its button counted: the tab and the search filter both apply
  assert.match(/async function printBatch[\s\S]*?\.filter\(([^\n]+)/.exec(src)[1], /inTab\(o\) && matches\(o\)/);
  assert.match(src, /if \(my !== loadSeq\) return;/);              // an older reply never paints over a newer one
  assert.match(src, /if \(typing\) \{ searchEl\.focus\(\)/);    // a repaint keeps the filter's focus
  const html = (await import("node:fs")).readFileSync(new URL("../pages/desk.html", import.meta.url), "utf8");
  assert.doesNotMatch(html, /id="app" aria-live/, "the whole board must not be re-announced on every repaint");
});

test("a staged PDF is page-counted only up to 8 MB, like a normal upload, and priced unverified past it", async () => {
  const src = (await import("node:fs")).readFileSync(new URL("../src/todo.js", import.meta.url), "utf8");
  assert.match(src, /countPages\(bytes, type\)/);
  assert.match(readFileSync(new URL("../src/pdf.js", import.meta.url), "utf8"), /type === "application\/pdf" && buf\.byteLength <= 8 << 20/);
  assert.match(src, /unverified: !counted/);
});

test("the shop's printed and not-received events reach the owner's phone, not only an open tab", async () => {
  const { pushEvent } = await import("../src/push.js");
  const { vapidKeys } = await import("./pushdec.mjs");
  const { env } = await vapidKeys();
  const asked = [];
  env.DB = { prepare: sql => ({ bind: (...a) => ({
    first: async () => ({ owner: "u1", wants: "{}", runner: null }),
    all: async () => { if (/push_sub/.test(sql)) asked.push(a); return { results: [] } },
    run: async () => ({}),
  }) }) };
  for (const k of ["shop-printed", "shop-dispute"]) await pushEvent(env, { k, id: "j1", owner: "u1", file: "notes.pdf" });
  assert.deepEqual(asked, [['["u1"]'], ['["u1"]']]);
});

test("a batch fetches its files four at a time, and still merges in the list's order", { skip: lib ? false : "npm i -D pdf-lib" }, async () => {
  // 7.28.0 — twenty-five files were twenty-five round trips before the printer started. The bytes are now fetched
  // with a small concurrency cap; the merge stays serial, in the order the desk listed them, because the stack's
  // order is what the counter reads out loud.
  const { mergeBatch } = await import("../pages/desk-pdf.js");
  let inFlight = 0, peak = 0, calls = 0;
  const ids = Array.from({ length: 10 }, (_, i) => "id" + i);
  const orders = ids.map((id, i) => order(1, { id, file: id + ".pdf" }));
  const r = await mergeBatch(lib, {
    name: "X", group: { name: "g" }, orders,
    getBytes: async id => {
      calls++; inFlight++; peak = Math.max(peak, inFlight);
      await new Promise(res => setTimeout(res, 5));
      inFlight--;
      return pdf(1);
    },
  });
  assert.equal(r.merged, 10, JSON.stringify(r.failed));
  assert.equal(calls, 10, "a file was fetched twice");
  assert.ok(peak > 1, "the files were fetched one after another");
  assert.ok(peak <= 4, `the fetch ran ${peak} at a time; the cap is 4`);
  const out = await lib.PDFDocument.load(r.bytes);
  assert.equal(out.getPageCount(), 10, "the merged stack lost a page");
});

test("a file that cannot be fetched is skipped, and the rest of the batch still prints", { skip: lib ? false : "npm i -D pdf-lib" }, async () => {
  const { mergeBatch } = await import("../pages/desk-pdf.js");
  const r = await mergeBatch(lib, {
    name: "X", group: { name: "g" },
    orders: [order(1, { id: "a", file: "a.pdf" }), order(1, { id: "b", file: "b.pdf" }), order(1, { id: "c", file: "c.pdf" })],
    getBytes: async id => { if (id === "b") throw new Error("410 gone"); return pdf(1) },
  });
  assert.equal(r.merged, 2);
  assert.deepEqual(r.failed.map(f => f.id), ["b"]);
  assert.match(r.failed[0].error, /410 gone/);
});

test("the desk asks before marking anything printed", async () => {
  // the browser cannot tell a cancelled print dialog from a finished one, so only a "Yes" moves the row
  const src = (await import("node:fs")).readFileSync(new URL("../pages/desk.js", import.meta.url), "utf8");
  assert.equal((src.match(/confirmPrinted\(/g) || []).length, 3, "both print paths must ask");
  assert.equal((src.match(/mark\(\w+, "printed"/g) || []).length, 1, "something marks printed without asking");
});

test("a print already at the counter can still go back to the queue", { skip }, async () => {
  // 7.34.0 — the desk's row menu offers "Not printed · back to the queue" for printed AND collecting rows, but
  // SHOP.collecting only allowed "collected": from the window the tap matched no row, changed nothing, and the
  // order stayed exactly where it was. The shopkeeper's way out of a jam at hand-over now exists.
  const api = await load(), t = await signup(api, "a@student.sfit.ac.in");
  const id = await post(api, t, "at-window.pdf");
  assert.equal((await json(await req(api, api.ctx, "/api/shop/send", { method: "POST", token: t, body: { id } }))).status, 200);
  const desk = await board(api);
  assert.equal(desk.status, 200);
  const key = await json(await req(api, api.ctx, "/api/desk/login", { method: "POST", body: { pin: "4242" } }));
  const mark = async to => json(await req(api, api.ctx, "/api/desk/mark", { method: "POST", token: key.token, body: { ids: [id], to } }));
  assert.equal((await mark("printed")).changed, 1);
  // the student says they are at the counter
  assert.equal((await json(await req(api, api.ctx, "/api/shop/collect", { method: "POST", token: t, body: { id } }))).status, 200);
  assert.equal(api.db.prepare("SELECT shop FROM jobs WHERE id=?").get(id).shop, "collecting");
  const back = await mark("paid");
  assert.equal(back.changed, 1, "the requeue matched nothing from the window");
  assert.equal(api.db.prepare("SELECT shop FROM jobs WHERE id=?").get(id).shop, "paid");
});

test("a runner's own claimed print goes straight to the shop, and the send is always prepaid", { skip }, async () => {
  const api = await load(), t = await signup(api, "a@student.sfit.ac.in");
  const id = await post(api, t, "run.pdf");
  await req(api, api.ctx, "/api/jobs/" + id + "/take", { method: "POST", token: t });
  // 8.1.1 — `cash` is gone with the student's payment-method setting: the counter prints what has been paid for, so
  // a body that still asks for cash gets the same prepaid order, never an unpaid 'q' row.
  const r = await json(await req(api, api.ctx, "/api/shop/send", { method: "POST", token: t, body: { id, cash: true } }));
  assert.equal(r.status, 200);
  assert.equal(r.shop, "paid", "a send was born unpaid");
});
