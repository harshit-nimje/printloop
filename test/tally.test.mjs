// 7.36.0 — the record outlives the print.
//
// "Your record" on the profile page is read as a lifetime number, and it was summed live from `jobs` — a table the
// hourly sweep deletes at 35 days. So the number quietly went to zero once a term's prints aged out, and the only
// asset this app has that cannot be rebuilt went with it. These tests are that failure, end to end: a print carried,
// printed and paid, the sweep run, and the record read back afterwards.
import test from "node:test";
import assert from "node:assert/strict";
import { hasSqlite, makeEnv, req, json, PDF } from "./harness.mjs";

const skip = hasSqlite ? false : "run `npm i -D better-sqlite3` to test the backend";

async function load() {
  const { env, db, ctx } = makeEnv();
  const w = await import("../src/worker.js");
  return { default: w.default, env, ctx, db };
}
const known = (api, email) => api.db.prepare("INSERT OR IGNORE INTO users(id,email,created) VALUES(?,?,0)").run(email.split("@")[0] + "-id", email);
async function signup(api, email, name) {
  known(api, email);
  const o = await json(await req(api, api.ctx, "/api/otp", { method: "POST", body: { email } }));
  const v = await json(await req(api, api.ctx, "/api/verify", { method: "POST", body: { email, code: o.dev_code } }));
  const p = await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: v.token, body: { batch: 1, name, upi: name.toLowerCase() + "@okbank", branch: "COMP", yr: "TE", sec: "A" } }));
  assert.equal(p.status, 200, JSON.stringify(p));
  return v.token;
}
async function post(api, token, pages = 4) {
  const fd = new FormData();
  fd.append("meta", JSON.stringify({ file: "notes.pdf", pages, dueH: 2, copies: 1, two: true }));
  fd.append("file", new Blob([PDF()], { type: "application/pdf" }), "notes.pdf");
  return (await json(await req(api, api.ctx, "/api/jobs", { method: "POST", token, body: fd, raw: true }))).id;
}
const cron = async api => {
  const waits = [];
  await api.default.scheduled({ cron: "17 * * * *" }, api.env, { waitUntil: p => waits.push(p) });
  await Promise.allSettled(waits);
};
const record = async (api, token) => (await json(await req(api, api.ctx, "/api/profile", { token }))).stats;
// the two clocks the sweeps run on: the row's age, and when the last payer paid (it lives inside the pays JSON)
const age = (api, id, days = 40) => {
  const t = Date.now() - days * 864e5;
  api.db.prepare("UPDATE jobs SET created=? WHERE id=?").run(t, id);
  const ps = JSON.parse(api.db.prepare("SELECT pays FROM jobs WHERE id=?").get(id).pays || "{}");
  if (ps._done) { ps._done = t; api.db.prepare("UPDATE jobs SET pays=? WHERE id=?").run(JSON.stringify(ps), id) }
};

test("a carried, printed and paid print still counts after the sweep has deleted it", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", "Aarav");   // the owner
  const b = await signup(api, "b@student.sfit.ac.in", "Riya");    // the runner
  const id = await post(api, a, 4);
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: b, body: {} })).status, 200);
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/printed`, { method: "POST", token: b, body: {} })).status, 200);
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/paid`, { method: "POST", token: a, body: { mode: "upi" } })).status, 200);

  const carried = await record(api, b), spent = await record(api, a);
  assert.equal(carried.carried, 1, "the runner's record before the sweep");
  assert.equal(carried.pagesCarried, 4, "4 pages, one copy, is what she carried");
  assert.equal(carried.collected, 10, "2 sheets at Rs 5, collected for the owner");
  assert.equal(spent.spent, 10, "the owner's record before the sweep");

  age(api, id);
  await cron(api);
  assert.equal(api.db.prepare("SELECT 1 FROM jobs WHERE id=?").get(id), undefined, "the sweep should have taken the row");

  assert.deepEqual(await record(api, b), carried, "the runner's record shrank when the sweep took the print");
  assert.deepEqual(await record(api, a), spent, "the owner's record shrank when the sweep took the print");
});

test("the sweep is idempotent: a second hourly run does not count the same print twice", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "c@student.sfit.ac.in", "Kabir");
  const b = await signup(api, "d@student.sfit.ac.in", "Sneha");
  const id = await post(api, a, 2);
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: b, body: {} })).status, 200);
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/printed`, { method: "POST", token: b, body: {} })).status, 200);
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/paid`, { method: "POST", token: a, body: { mode: "cash" } })).status, 200);

  age(api, id);
  await cron(api);
  const once = await record(api, b);
  await cron(api);
  assert.deepEqual(await record(api, b), once, "the second run counted the same print again");
  assert.equal(api.db.prepare("SELECT COUNT(*) n FROM tally").get().n, 2, "one row per person per month, not per sweep");
});

test("a print nobody ever took still counts as posted after tidy deletes it", { skip }, async () => {
  // this is the other delete: an open print whose due time passed KEEP goes from `tidy`, one row at a time. It never
  // became a print anybody carried, but it was posted, and the profile has always counted it while it existed.
  const api = await load();
  const a = await signup(api, "e@student.sfit.ac.in", "Meera");
  await post(api, a, 3);
  const before = await record(api, a);
  assert.equal(before.posted, 1);

  api.db.prepare("UPDATE jobs SET due=? WHERE owner=?").run(Date.now() - 10 * 864e5, "e-id");
  await cron(api);
  assert.equal(api.db.prepare("SELECT COUNT(*) n FROM jobs").get().n, 0, "tidy should have taken the expired print");
  assert.deepEqual(await record(api, a), before, "the record lost a print that was posted and never taken");
});

test("a database without the tally table behaves exactly as it did before", { skip }, async () => {
  // the worker deploys before the migration runs, so a missing table has to be the old behaviour and not a 500
  const api = await load();
  const a = await signup(api, "f@student.sfit.ac.in", "Ishaan");
  await post(api, a, 2);
  api.db.exec("DROP TABLE tally");
  const r = await req(api, api.ctx, "/api/profile", { token: a });
  assert.equal(r.status, 200, "a missing tally table broke the profile read");
  assert.equal((await json(r)).stats.posted, 1);
});

test("a print you joined as a +1 counts in your record before the sweep, not only after it", { skip }, async () => {
  // 7.36.3 — the live half of the record read rows where you were the owner or the runner. A classmate who asked
  // for one extra copy is neither: their payment sat in the row, unread, until the row was swept and src/tally.js
  // credited it — so "spent" read Rs 0 for five weeks and then jumped. Both halves must answer the same before and
  // after the row is gone, or the number is a window with a lag, which is the thing 7.36.0 set out to remove.
  const api = await load();
  const a = await signup(api, "f@student.sfit.ac.in", "Aarav");   // the owner
  const b = await signup(api, "g@student.sfit.ac.in", "Riya");    // the runner
  const c = await signup(api, "h@student.sfit.ac.in", "Kabir");   // the +1
  const id = await post(api, a, 4);
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/wants`, { method: "POST", token: c, body: { n: 1 } })).status, 200);
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: b, body: {} })).status, 200);
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/printed`, { method: "POST", token: b, body: {} })).status, 200);
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/paid`, { method: "POST", token: c, body: { mode: "upi" } })).status, 200);

  const live = await record(api, c);
  assert.equal(live.spent, 10, "the +1 paid Rs 10 and their own record does not show it");
  assert.equal(live.carried, 0, "joining a print is not carrying it");
  assert.equal(live.posted, 0, "and it is not posting it");

  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/paid`, { method: "POST", token: a, body: { mode: "upi" } })).status, 200);
  age(api, id);
  await cron(api);
  assert.equal(api.db.prepare("SELECT 1 FROM jobs WHERE id=?").get(id), undefined, "the sweep should have taken the row");
  assert.deepEqual(await record(api, c), live, "the +1's record moved when the sweep took the print");
});
