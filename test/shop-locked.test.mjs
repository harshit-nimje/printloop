// A paid shop order is a contract: the amount, the file and the row are fixed once the student has paid.
import test from "node:test";
import assert from "node:assert/strict";
import { hasSqlite, makeEnv, req, json, PDF } from "./harness.mjs";

const skip = hasSqlite ? false : "run `npm i -D better-sqlite3` to test the backend";
async function load() { const { env, db, kv, ctx } = makeEnv(); env.DESK_PIN = "4242"; env.SHOP_UPI = "xerox@sfit"; const w = await import("../src/worker.js"); return { default: w.default, env, ctx, db, kv } }
async function signup(api, email) {
  api.db.prepare("INSERT OR IGNORE INTO users(id,email,created) VALUES(?,?,0)").run(email.split("@")[0] + "-id", email);
  const o = await json(await req(api, api.ctx, "/api/otp", { method: "POST", body: { email } }));
  const v = await json(await req(api, api.ctx, "/api/verify", { method: "POST", body: { email, code: o.dev_code } }));
  await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: v.token, body: { batch: 1, name: "User " + email[0], upi: "aarav@okbank", branch: "COMP", yr: "TE", sec: "A" } }));
  return v.token;
}
const post = async (api, t) => { const fd = new FormData(); fd.append("meta", JSON.stringify({ file: "n.pdf", pages: 4, dueH: 4, colour: false, two: true, copies: 1, note: "" })); fd.append("file", new Blob([PDF()], { type: "application/pdf" }), "n.pdf"); return (await json(await req(api, api.ctx, "/api/jobs", { method: "POST", token: t, body: fd, raw: true }))).id };
const send = async (api, t, id) => json(await req(api, api.ctx, "/api/shop/send", { method: "POST", token: t, body: { id } }));
async function setup() {
  const api = await load(), a = await signup(api, "a@student.sfit.ac.in"), b = await signup(api, "b@student.sfit.ac.in");
  const id = await post(api, a); assert.equal((await send(api, a, id)).status, 200);
  const dk = (await json(await req(api, api.ctx, "/api/desk/login", { method: "POST", body: { pin: "4242" } }))).token;
  const board = async () => (await json(await req(api, api.ctx, "/api/desk/board", { token: dk }))).groups.flatMap(g => g.orders);
  return { api, a, b, id, dk, board };
}

test("the owner cannot change a paid order's size or price", { skip }, async () => {
  const { api, a, id, board } = await setup(), before = (await board())[0];
  const fd = new FormData(); fd.append("meta", JSON.stringify({ file: "n.pdf", pages: 4, dueH: 4, colour: false, two: true, copies: 3, note: "" }));
  const r = await json(await req(api, api.ctx, `/api/jobs/${id}`, { method: "PATCH", token: a, body: fd, raw: true }));
  const after = (await board())[0];
  assert.equal(r.status, 409); assert.equal(after.amount, before.amount, "amount moved after payment");
});
test("the owner cannot withdraw or renew a paid order", { skip }, async () => {
  const { api, a, id, board } = await setup();
  const d = await json(await req(api, api.ctx, `/api/jobs/${id}`, { method: "DELETE", token: a }));
  assert.equal(d.status, 409, "a paid order was deleted");
  assert.equal((await board()).length, 1);
});
test("a paid order cannot be renewed either: it buys nothing, and each renew is a KV write", { skip }, async () => {
  const { api, a, id } = await setup();
  const r = await json(await req(api, api.ctx, `/api/jobs/${id}/renew`, { method: "POST", token: a }));
  assert.equal(r.status, 409, "a paid order was renewed");
});

test("a classmate cannot add copies to someone's paid shop order", { skip }, async () => {
  const { api, b, id, board } = await setup(), before = (await board())[0];
  await json(await req(api, api.ctx, `/api/jobs/${id}/wants`, { method: "POST", token: b, body: { n: 5 } }));
  assert.equal((await board())[0].amount, before.amount, "amount changed by a classmate's +copies");
});

test("the board flags a UPI reference used on two orders", { skip }, async () => {
  const { api, a, id, board } = await setup(), id2 = await post(api, a);
  assert.equal((await send(api, a, id2)).status, 200);
  for (const i of [id, id2]) assert.equal((await json(await req(api, api.ctx, "/api/shop/utr", { method: "POST", token: a, body: { id: i, utr: "413299887766" } }))).status, 200);
  const rows = await board(); assert.equal(rows.length, 2); assert.ok(rows.every(o => o.dup));
});
