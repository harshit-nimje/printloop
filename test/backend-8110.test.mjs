// 8.1.10 — the daily scan's three backend findings, each one a row or a screen a student could reach.
//
//   1. an edit body that is not a number wrote NULL into `copies`, and every price on that row was NaN for ever
//   2. /api/config published three limits the worker did not read, so the page clamped at one number and the
//      server at another
//   3. a `wants` column that would not parse was a 500 on the counter's whole board
import test from "node:test";
import assert from "node:assert/strict";
import { hasSqlite, makeEnv, req, json, PDF } from "./harness.mjs";
import { L } from "../pages/core.js";

const skip = hasSqlite ? false : "run `npm i -D better-sqlite3` to test the backend";

async function load() {
  const { env, db, kv, ctx } = makeEnv();
  Object.assign(env, { DESK_PIN: "4242", SHOP_UPI: "xerox@sfit", SHOP_NAME: "SFIT Xerox" });
  env.HUB = { idFromName: n => n, get: () => ({ fetch: async () => new Response("ok") }) };
  const w = await import("../src/worker.js");
  return { default: w.default, env, ctx, db, kv };
}
async function signup(api, email) {
  api.db.prepare("INSERT OR IGNORE INTO users(id,email,created) VALUES(?,?,0)").run(email.split("@")[0] + "-id", email);
  const o = await json(await req(api, api.ctx, "/api/otp", { method: "POST", body: { email } }));
  const v = await json(await req(api, api.ctx, "/api/verify", { method: "POST", body: { email, code: o.dev_code } }));
  await req(api, api.ctx, "/api/profile", { method: "PUT", token: v.token, body: { batch: 1, name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "TE", sec: "A" } });
  return v.token;
}
async function post(api, token, meta, bytes = PDF(), type = "application/pdf") {
  const fd = new FormData();
  fd.append("meta", JSON.stringify({ pages: 4, dueH: 4, copies: 1, note: "", ...meta }));
  fd.append("file", new Blob([bytes], { type }), meta.file);
  return json(await req(api, api.ctx, "/api/jobs", { method: "POST", token, body: fd, raw: true }));
}

test("an edit body that is not a number leaves a number in the row, never NULL", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "nan@student.sfit.ac.in");
  const { id } = await post(api, a, { file: "nan.pdf", pages: 4, copies: 2 });
  // the shapes a stale cached client, a script or a hand-written retry can send. `Math.max(1, "abc")` is NaN,
  // SQLite binds NaN as NULL, and `T()`/`billed()`/`fronted()` on that row are NaN from then on: a cap check
  // that can never fail and a card that reads "Rs NaN".
  for (const copies of ["abc", {}, [], "2e", null]) {
    const r = await json(await req(api, api.ctx, "/api/jobs/" + id, { method: "PATCH", token: a, body: { copies } }));
    assert.equal(r.status, 200, `copies=${JSON.stringify(copies)} was refused: ${JSON.stringify(r)}`);
    const row = api.db.prepare("SELECT copies, typeof(copies) t FROM jobs WHERE id=?").get(id);
    assert.equal(row.t, "integer", `copies=${JSON.stringify(copies)} left a ${row.t} in the row`);
    assert.ok(row.copies >= 1 && row.copies <= L.maxCopies, `copies=${JSON.stringify(copies)} became ${row.copies}`);
  }
  // and the price the class is shown is a number, not NaN
  const st = await json(await req(api, api.ctx, "/api/state", { token: a }));
  assert.doesNotMatch(JSON.stringify(st), /NaN|"copies":null/, "the feed carries a NaN or a null copy count");
});

test("the limits /api/config publishes are the ones the worker enforces", { skip }, async () => {
  const api = await load();
  // one source. These three were literals in this endpoint, in src/routes/jobs.js and in src/jobs.js, so raising
  // maxCopies in core.js moved the shop page's clamp and nothing else: the grid allowed 60 and the server kept 50.
  // Comparing the two defaults would pass on the broken code, because the broken code agreed with itself today —
  // so the number is moved and both answers are asked again.
  const was = { maxCopies: L.maxCopies, maxWants: L.maxWants, maxPages: L.maxPages };
  try {
    Object.assign(L, { maxCopies: 60, maxWants: 7, maxPages: 900 });
    const cfg = await json(await req(api, api.ctx, "/api/config"));
    assert.equal(cfg.limits.maxCopies, 60, "/api/config ships a maxCopies the worker does not use");
    assert.equal(cfg.limits.maxWants, 7, "/api/config ships a maxWants the worker does not use");
    assert.equal(cfg.limits.maxPages, 900, "/api/config ships a maxPages the worker does not use");

    // and the enforcement reads the same number: a print posted above it is stored at it. (Only copies: a page
    // count past L.maxPages is refused by the Rs 200 cap first, so that clamp cannot be reached from the API.)
    const a = await signup(api, "cap@student.sfit.ac.in");
    const { id } = await post(api, a, { file: "cap.pdf", pages: 1, copies: 99 });
    const row = api.db.prepare("SELECT copies FROM jobs WHERE id=?").get(id);
    assert.equal(row.copies, 60, `the worker clamped copies to ${row.copies}, not to L.maxCopies (60)`);
  } finally { Object.assign(L, was) }
});

test("a `wants` column that will not parse does not take the counter's board down", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "corrupt@student.sfit.ac.in");
  const { id } = await post(api, a, { file: "corrupt.pdf", pages: 2 });
  // the column is JSON text, and an older build, a hand-run SQL fix or a half-finished migration can leave it as
  // anything. One row that would not parse used to throw inside the board's loop: a 500 for the whole screen, which
  // is the counter's only view of the day.
  api.db.prepare("UPDATE jobs SET shop='printed', status='taken', runner='runner-id', wants='{not json' WHERE id=?").run(id);
  const d = await json(await req(api, api.ctx, "/api/desk/login", { method: "POST", body: { pin: "4242" } }));
  const b = await json(await req(api, api.ctx, "/api/desk/board", { token: d.token }));
  assert.equal(b.status, 200, "the board answered " + b.status + " on one unparseable row: " + JSON.stringify(b).slice(0, 200));
  const row = (b.classes || b.groups || []).flatMap(g => g.orders || []).find(o => o.id === id);
  // 8.1.15 — this was `if (row) assert…`, so a board that dropped the row entirely passed as green. Losing an
  // order off the counter's only screen is the failure, not the fix.
  assert.ok(row, "the row left the counter's board");
  assert.ok(Number.isFinite(row.amount), "the row is on the board with amount " + row.amount);
  // and the same row does not take the class feed with it: PARTY reads json_each(wants) on every /api/state
  const st = await json(await req(api, api.ctx, "/api/state", { token: a }));
  assert.equal(st.status, 200, "/api/state answered " + st.status + " on one unparseable row");
  assert.ok(Array.isArray(st.jobs), "/api/state lost its feed");
});
