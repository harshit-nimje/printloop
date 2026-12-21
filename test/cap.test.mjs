// 7.45.0 — what one row puts on the runner's tab, on the real routes.
//
// The Rs 200 cap prices the job being taken and, in the same statement, sums the jobs already taken. It used
// `cost()` for the first and `CE()` for the second, and the two disagree for exactly one shape: a print you carry
// yourself, where `cost()` is 0 (nobody owes anybody) and the paper is not. So ten of your own prints walked past
// a cap that then counted all ten, and the runner fronted Rs 500 of a Rs 200 run.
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
// 40 pages two-side black and white is 20 sheets at Rs 5: Rs 100 of paper
const post = async (api, t, meta = {}) => {
  const fd = new FormData();
  fd.append("meta", JSON.stringify({ file: "n.pdf", pages: 40, dueH: 4, colour: false, two: true, copies: 1, note: "", ...meta }));
  fd.append("file", new Blob([PDF()], { type: "application/pdf" }), "n.pdf");
  const r = await json(await req(api, api.ctx, "/api/jobs", { method: "POST", token: t, body: fd, raw: true }));
  assert.ok(r.id, "the print was not posted: " + JSON.stringify(r));
  return r.id;
};
// 10 × Rs 10 of stationery: a cart, which carries its own total and no bytes at all
const cart = async (api, t, qty = 10) => {
  const fd = new FormData();
  fd.append("meta", JSON.stringify({ kind: "order", dueH: 4, items: [{ id: "sheets", qty }] }));
  const r = await json(await req(api, api.ctx, "/api/jobs", { method: "POST", token: t, body: fd, raw: true }));
  assert.equal(r.amt, qty * 10, "the cart was priced wrong at the post: " + JSON.stringify(r));
  return r.id;
};
const take = async (api, t, id) => json(await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: t, body: {} }));

test("carrying your own prints cannot walk past the Rs 200 a runner may front", { skip }, async () => {
  const api = await load(), a = await signup(api, "a@student.sfit.ac.in");
  const ids = [await post(api, a), await post(api, a), await post(api, a)];
  assert.equal((await take(api, a, ids[0])).status, 200, "the first print was refused");
  assert.equal((await take(api, a, ids[1])).status, 200, "the second print was refused");
  // two of them are Rs 200 already: the third is paper no runner may front
  const third = await take(api, a, ids[2]);
  assert.equal(third.status, 409, "a third self-carried print passed the cap: that run is Rs 300 of paper");
  assert.match(String(third.error), /Rs 200/, "the refusal does not name the cap: " + third.error);
});

test("a cart you carry counts at its cart total, and the cap adds the two shapes up", { skip }, async () => {
  const api = await load(), a = await signup(api, "a@student.sfit.ac.in");
  const print = await post(api, a), order = await cart(api, a), extra = await post(api, a);
  assert.equal((await take(api, a, print)).status, 200, "a Rs 100 print was refused");
  // a cart order is one price for the whole cart — Rs 100 here, not the Rs 3 one sheet of paper costs
  assert.equal((await take(api, a, order)).status, 200, "a Rs 100 cart was refused on top of a Rs 100 print");
  const third = await take(api, a, extra);
  assert.equal(third.status, 409, "a third job passed a cap the first two had already spent");
});

test("the cap still lets a classmate take someone else's print, and prices their +1s out of it", { skip }, async () => {
  const api = await load(), a = await signup(api, "a@student.sfit.ac.in"), b = await signup(api, "b@student.sfit.ac.in");
  const id = await post(api, a);
  // b joins for one more copy, which b settles at the counter: it must not be counted against b's own run, so a
  // Rs 100 print plus b's own copy is Rs 100 of paper for b, not Rs 200
  assert.equal((await json(await req(api, api.ctx, `/api/jobs/${id}/wants`, { method: "POST", token: b, body: { n: 1 } }))).status, 200);
  assert.equal((await take(api, b, id)).status, 200, "a classmate could not take a print they joined");
  const row = api.db.prepare("SELECT runner FROM jobs WHERE id=?").get(id);
  assert.equal(row.runner, "b-id", "the claim did not land on the taker");
});
