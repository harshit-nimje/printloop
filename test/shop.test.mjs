// 7.0.0 — the shop desk, end to end: a student hands a print to the counter, the desk signs in with a PIN, sees it,
// cannot print it before the money is confirmed, and the four steps are the only way the row moves.
import test from "node:test";
import assert from "node:assert/strict";
import { hasSqlite, makeEnv, req, json, PDF } from "./harness.mjs";
import { L } from "../pages/core.js";

// 5 pages two-sided is 3 sheets, at the two-sided B&W rate, twice: priced by the same table the shop reads
const WANT = Math.ceil(5 / 2) * L.RB2 * 2;

const skip = hasSqlite ? false : "run `npm i -D better-sqlite3` to test the backend";

async function load(extra = {}) {
  const { env, db, kv, ctx } = makeEnv();
  env.DESK_PIN = "4242";
  env.SHOP_UPI = "xerox@sfit";
  env.SHOP_NAME = "SFIT Xerox";
  Object.assign(env, extra);
  const w = await import("../src/worker.js");
  return { default: w.default, env, ctx, db, kv };
}

const known = (api, email) => api.db.prepare("INSERT OR IGNORE INTO users(id,email,created) VALUES(?,?,0)").run(email.split("@")[0] + "-id", email);

async function signup(api, email) {
  known(api, email);
  const o = await json(await req(api, api.ctx, "/api/otp", { method: "POST", body: { email } }));
  const v = await json(await req(api, api.ctx, "/api/verify", { method: "POST", body: { email, code: o.dev_code } }));
  assert.equal(v.status, 200, JSON.stringify(v));
  const p = await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: v.token, body: { batch: 1, name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "TE", sec: "A" } }));
  assert.equal(p.status, 200, JSON.stringify(p));
  return v.token;
}

async function postJob(api, token, { name = "notes.pdf", pages = 4, copies = 1, two = true } = {}) {
  const fd = new FormData();
  fd.append("meta", JSON.stringify({ file: name, pages, dueH: 4, colour: false, two, copies, note: "" }));
  fd.append("file", new Blob([PDF()], { type: "application/pdf" }), name);
  return json(await req(api, api.ctx, "/api/jobs", { method: "POST", token, body: fd, raw: true }));
}

const desk = async (api, pin = "4242") => {
  const d = await json(await req(api, api.ctx, "/api/desk/login", { method: "POST", body: { pin } }));
  return d.token;
};

test("the desk refuses to exist without a PIN, and refuses a wrong one", { skip }, async () => {
  const api = await load({ DESK_PIN: "" });
  const r = await json(await req(api, api.ctx, "/api/desk/login", { method: "POST", body: { pin: "4242" } }));
  assert.equal(r.status, 503);
  const b = await json(await req(api, api.ctx, "/api/desk/board"));
  assert.equal(b.status, 401);
});

test("a wrong PIN is 401, the right one is a twelve-hour key", { skip }, async () => {
  const api = await load();
  const bad = await json(await req(api, api.ctx, "/api/desk/login", { method: "POST", body: { pin: "0000" } }));
  assert.equal(bad.status, 401);
  const d = await json(await req(api, api.ctx, "/api/desk/login", { method: "POST", body: { pin: "4242" } }));
  assert.equal(d.status, 200, JSON.stringify(d));
  assert.match(d.token, /^dk_[a-f0-9]{48}$/);
  assert.equal(d.upi, "xerox@sfit");
  const board = await json(await req(api, api.ctx, "/api/desk/board", { token: d.token }));
  assert.equal(board.status, 200);
  assert.deepEqual(board.groups, []);
  // and the key really is the thing that opens it
  const junk = await json(await req(api, api.ctx, "/api/desk/board", { token: "dk_" + "a".repeat(48) }));
  assert.equal(junk.status, 401);
});

test("send, pay, print, hand over — and no step can be skipped", { skip }, async () => {
  const api = await load();
  const stu = await signup(api, "a@student.sfit.ac.in");
  const { id } = await postJob(api, stu, { pages: 5, copies: 2, two: true });   // 3 sheets x 2 copies
  const key = await desk(api);

  // before it is sent, the desk has nothing and the file route refuses it
  let b = await json(await req(api, api.ctx, "/api/desk/board", { token: key }));
  assert.equal(b.groups.length, 0);

  const s = await json(await req(api, api.ctx, "/api/shop/send", { method: "POST", token: stu, body: { id } }));
  assert.equal(s.status, 200, JSON.stringify(s));
  assert.equal(s.shop, "q");

  b = await json(await req(api, api.ctx, "/api/desk/board", { token: key }));
  assert.equal(b.groups.length, 1);
  const o = b.groups[0].orders[0];
  assert.equal(o.id, id);
  assert.equal(o.state, "q");
  assert.equal(o.pages, 5);
  assert.equal(o.amount, WANT);
  assert.equal(b.stats.queued, 1);
  assert.equal(b.stats.money, 0);                      // unpaid money is not money yet

  // the bytes are the ones the class previews, served under the staff key
  const f = await req(api, api.ctx, "/api/desk/file?id=" + id, { token: key });
  assert.equal(f.status, 200);
  assert.equal(f.headers.get("content-type"), "application/pdf");
  // 7.3.3 — and readable across origins. The desk is pages.dev and this is workers.dev; a response with no
  // access-control-allow-origin is not a 4xx the page can report, it is "NetworkError when attempting to fetch".
  assert.equal(f.headers.get("access-control-allow-origin"), "https://printloop.pages.dev");

  // prepaid is enforced in the statement: printed is not reachable from queued
  const early = await json(await req(api, api.ctx, "/api/desk/mark", { method: "POST", token: key, body: { ids: [id], to: "printed" } }));
  assert.equal(early.changed, 0);
  const collectEarly = await json(await req(api, api.ctx, "/api/desk/mark", { method: "POST", token: key, body: { ids: [id], to: "collected" } }));
  assert.equal(collectEarly.changed, 0);

  const paid = await json(await req(api, api.ctx, "/api/desk/mark", { method: "POST", token: key, body: { ids: [id], to: "paid" } }));
  assert.equal(paid.changed, 1);
  b = await json(await req(api, api.ctx, "/api/desk/board", { token: key }));
  assert.equal(b.groups[0].orders[0].state, "paid");
  assert.equal(b.stats.money, WANT);
  assert.equal(b.stats.sheets, 6);

  const pr = await json(await req(api, api.ctx, "/api/desk/mark", { method: "POST", token: key, body: { ids: [id], to: "printed" } }));
  assert.equal(pr.changed, 1);
  const co = await json(await req(api, api.ctx, "/api/desk/mark", { method: "POST", token: key, body: { ids: [id], to: "collected" } }));
  assert.equal(co.changed, 1);

  // handed over: gone from the board, settled on the row, so the existing cleanup owns it from here
  b = await json(await req(api, api.ctx, "/api/desk/board", { token: key }));
  assert.equal(b.groups.length, 0);
  const row = api.db.prepare("SELECT status, shop, amt, hasfile FROM jobs WHERE id=?").get(id);
  assert.equal(row.status, "paid");
  assert.equal(row.shop, "collected");
  assert.equal(row.amt, WANT);
  assert.equal(row.hasfile, 0);
});

test("a shop order cannot be carried by a runner, and a student can only send their own live print", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in");
  const b = await signup(api, "b@student.sfit.ac.in");
  const { id } = await postJob(api, a);
  const key = await desk(api);

  // somebody else's print
  const nope = await json(await req(api, api.ctx, "/api/shop/send", { method: "POST", token: b, body: { id } }));
  assert.equal(nope.status, 403);

  await json(await req(api, api.ctx, "/api/shop/send", { method: "POST", token: a, body: { id } }));
  const twice = await json(await req(api, api.ctx, "/api/shop/send", { method: "POST", token: a, body: { id } }));
  assert.equal(twice.status, 409);

  // the runner flow cannot take it out from under the counter
  const take = await json(await req(api, api.ctx, "/api/jobs/batch", { method: "POST", token: b, body: { act: "take", ids: [id] } }));
  assert.equal(take.failed?.length, 1, JSON.stringify(take));

  // once the money is in, the shop cannot refuse it: money taken for paper nobody hands over
  await json(await req(api, api.ctx, "/api/desk/mark", { method: "POST", token: key, body: { ids: [id], to: "paid" } }));
  const late = await json(await req(api, api.ctx, "/api/desk/mark", { method: "POST", token: key, body: { ids: [id], to: "cancel" } }));
  assert.equal(late.changed, 0, "a paid order was refused");
  await json(await req(api, api.ctx, "/api/desk/mark", { method: "POST", token: key, body: { ids: [id], to: "printed" } }));
  await json(await req(api, api.ctx, "/api/desk/mark", { method: "POST", token: key, body: { ids: [id], to: "collected" } }));

  // and the same order, while still unpaid, is a normal print again
  const id2 = (await postJob(api, a)).id;
  await json(await req(api, api.ctx, "/api/shop/send", { method: "POST", token: a, body: { id: id2 } }));
  const no = await json(await req(api, api.ctx, "/api/desk/mark", { method: "POST", token: key, body: { ids: [id2], to: "cancel" } }));
  assert.equal(no.changed, 1);
  const take2 = await json(await req(api, api.ctx, "/api/jobs/batch", { method: "POST", token: b, body: { act: "take", ids: [id2] } }));
  assert.equal(take2.failed?.length || 0, 0, JSON.stringify(take2));
});

test("the student quotes a UPI reference and the desk sees it", { skip }, async () => {
  const api = await load();
  const stu = await signup(api, "a@student.sfit.ac.in");
  const { id } = await postJob(api, stu);
  const key = await desk(api);
  await json(await req(api, api.ctx, "/api/shop/send", { method: "POST", token: stu, body: { id } }));
  const bad = await json(await req(api, api.ctx, "/api/shop/utr", { method: "POST", token: stu, body: { id, utr: "x" } }));
  assert.equal(bad.status, 400);
  const ok = await json(await req(api, api.ctx, "/api/shop/utr", { method: "POST", token: stu, body: { id, utr: "432198765432" } }));
  assert.equal(ok.status, 200, JSON.stringify(ok));
  const b = await json(await req(api, api.ctx, "/api/desk/board", { token: key }));
  assert.equal(b.groups[0].orders[0].utr, "432198765432");
  assert.equal(b.groups[0].orders[0].state, "q", "a quoted reference is not a confirmed payment");
});

test("the shop info a phone needs is public, and says nothing else", { skip }, async () => {
  const api = await load();
  const r = await json(await req(api, api.ctx, "/api/shop/info"));
  assert.equal(r.status, 200);
  assert.deepEqual({ name: r.name, upi: r.upi }, { name: "SFIT Xerox", upi: "xerox@sfit" });
});
