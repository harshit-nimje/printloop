// 7.36.0 — the counter can see what is walking in.
//
// The desk's board only ever read rows with a `shop` state, so the prints a classmate was carrying were invisible to
// the shop until somebody was standing at the window with a phone. Every one of those rows has carried its pages,
// copies, sides, colour, size and due time since it was posted, so the strip costs one query and no new writes.
//
// What must not happen: a shop order counting as "coming in" (it is already there), a print three days out counting
// as today's paper, and the board's stamp not noticing a print that was just posted — the stamp is what decides
// whether the desk repaints at all.
import test from "node:test";
import assert from "node:assert/strict";
import { hasSqlite, makeEnv, req, json, PDF } from "./harness.mjs";

const skip = hasSqlite ? false : "run `npm i -D better-sqlite3` to test the backend";

async function load() {
  const { env, db, ctx } = makeEnv();
  Object.assign(env, { DESK_PIN: "4242", SHOP_UPI: "xerox@sfit", SHOP_NAME: "SFIT Xerox" });
  const w = await import("../src/worker.js");
  return { default: w.default, env, ctx, db };
}
const known = (api, email) => api.db.prepare("INSERT OR IGNORE INTO users(id,email,created) VALUES(?,?,0)").run(email.split("@")[0] + "-id", email);
async function signup(api, email, name = "Aarav") {
  known(api, email);
  const o = await json(await req(api, api.ctx, "/api/otp", { method: "POST", body: { email } }));
  const v = await json(await req(api, api.ctx, "/api/verify", { method: "POST", body: { email, code: o.dev_code } }));
  await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: v.token, body: { batch: 1, name, upi: "aarav@okbank", branch: "COMP", yr: "TE", sec: "A" } }));
  return v.token;
}
async function post(api, token, { name = "notes.pdf", pages = 4, dueH = 2, copies = 1, colour = false, two = true, size = "" } = {}) {
  const fd = new FormData();
  fd.append("meta", JSON.stringify({ file: name, pages, dueH, copies, colour, two, size }));
  fd.append("file", new Blob([PDF()], { type: "application/pdf" }), name);
  return (await json(await req(api, api.ctx, "/api/jobs", { method: "POST", token, body: fd, raw: true }))).id;
}
const board = async api => {
  const d = await json(await req(api, api.ctx, "/api/desk/login", { method: "POST", body: { pin: "4242" } }));
  return json(await req(api, api.ctx, "/api/desk/board", { token: d.token }));
};

test("a print a classmate is carrying shows on the counter's board, in sheets, by machine", { skip }, async () => {
  const api = await load();
  const t = await signup(api, "a@student.sfit.ac.in");
  await post(api, t, { name: "lab.pdf", pages: 10, copies: 2 });              // 10 pages 2-sided = 5 sheets, x2 copies
  await post(api, t, { name: "poster.pdf", pages: 1, colour: true, two: false, size: "A3" });

  const b = await board(api);
  assert.equal(b.status, 200, JSON.stringify(b));
  assert.equal(b.incoming.n, 2, "the counter cannot see two prints that are on their way");
  assert.equal(b.incoming.sheets, 11, "5 sheets x 2 copies, plus the one colour A3 sheet");
  assert.equal(b.incoming.late, 0);

  const bw = b.incoming.printers.find(p => p.printer === "Black & white \u00b7 A4");
  assert.equal(bw.files, 1);
  assert.equal(bw.sheets, 10, "copies are paper the counter has to print");
  const col = b.incoming.printers.find(p => p.printer === "Colour \u00b7 A3");
  assert.equal(col.sheets, 1, "A3 is its own machine, and one page is still one sheet");

  // and it is not an order: the board's own list is untouched
  assert.equal(b.groups.flatMap(g => g.orders).length, 0, "an unposted print leaked into the shop's order list");
});

test("a shop order is not 'coming in' — it is already here", { skip }, async () => {
  const api = await load();
  const t = await signup(api, "b@student.sfit.ac.in");
  const id = await post(api, t, { pages: 4 });
  assert.equal((await req(api, api.ctx, "/api/shop/send", { method: "POST", token: t, body: { id } })).status, 200);
  const b = await board(api);
  assert.equal(b.incoming, null, "a paid shop order was counted as a print on its way");
  assert.equal(b.groups.flatMap(g => g.orders).length, 1, "the order left the board's list");
});

test("a print due in three days is not today's paper, and an overdue one is", { skip }, async () => {
  const api = await load();
  const t = await signup(api, "c@student.sfit.ac.in");
  const far = await post(api, t, { name: "far.pdf", pages: 2, dueH: 72 });
  const late = await post(api, t, { name: "late.pdf", pages: 2, dueH: 2 });
  api.db.prepare("UPDATE jobs SET due=? WHERE id=?").run(Date.now() - 3 * 36e5, late);

  const b = await board(api);
  assert.equal(b.incoming.n, 1, "the strip is a day, not a wishlist");
  assert.equal(b.incoming.late, 1, "an overdue print is the most likely to arrive next");
  assert.ok(api.db.prepare("SELECT 1 FROM jobs WHERE id=?").get(far), "the three-day print is still in the feed");
});

test("the board's stamp changes when a print is posted, so the strip repaints", { skip }, async () => {
  // the stamp is what lets a quiet board repaint nothing. The strip is not an order, so without it in the stamp a
  // print posted to the class would never appear at the counter until some unrelated order moved.
  const api = await load();
  const t = await signup(api, "d@student.sfit.ac.in");
  const first = await board(api);
  await post(api, t, { pages: 2 });
  const second = await board(api);
  assert.notEqual(second.stamp, first.stamp, "a print was posted and the board's stamp did not move");
});

test("nothing about a print's file reaches the counter before it is an order", { skip }, async () => {
  const api = await load();
  const t = await signup(api, "e@student.sfit.ac.in");
  const id = await post(api, t, { name: "private.pdf", pages: 2 });
  const b = await board(api);
  assert.equal(JSON.stringify(b.incoming).includes("private.pdf"), false, "the strip carries file names");
  const d = await json(await req(api, api.ctx, "/api/desk/login", { method: "POST", body: { pin: "4242" } }));
  const f = await req(api, api.ctx, "/api/desk/file?id=" + id, { token: d.token });
  assert.equal(f.status, 404, "the counter could read the bytes of a print that is not its order");
});
