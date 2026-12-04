// End-to-end API test: real SQLite under the D1 API, real worker code, no network.
import test from "node:test";
import assert from "node:assert/strict";
import { hasSqlite, makeEnv, req, json, PDF } from "./harness.mjs";

const skip = hasSqlite ? false : "run `npm i -D better-sqlite3` to test the backend";

async function load() {
  const { env, db, kv, ctx } = makeEnv();
  const w = await import("../src/worker.js");
  return { default: w.default, env, ctx, db, kv };
}

async function signup(api, email, profile) {
  const o = await json(await req(api, api.ctx, "/api/otp", { method: "POST", body: { email } }));
  assert.equal(o.status, 200, JSON.stringify(o));
  const v = await json(await req(api, api.ctx, "/api/verify", { method: "POST", body: { email, code: o.dev_code } }));
  assert.equal(v.status, 200, JSON.stringify(v));
  if (profile) {
    const p = await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: v.token, body: profile }));
    assert.equal(p.status, 200, JSON.stringify(p));
  }
  return v.token;
}

async function postJob(api, token, { name = "notes.pdf", pages = 4, copies = 1, colour = false, bytes = PDF() } = {}) {
  const fd = new FormData();
  fd.append("meta", JSON.stringify({ file: name, pages, dueH: 4, colour, two: true, copies, note: "" }));
  fd.append("file", new Blob([bytes], { type: "application/pdf" }), name);
  const r = await req(api, api.ctx, "/api/jobs", { method: "POST", token, body: fd, raw: true });
  return json(r);
}

test("health, config and CORS", { skip }, async () => {
  const api = await load();
  const h = await json(await req(api, api.ctx, "/api/health"));
  assert.equal(h.ok, true);
  assert.equal(h.d1, true);
  const c = await json(await req(api, api.ctx, "/api/config"));
  assert.equal(c.limits.CAP, 200);
  assert.ok(c.ver);
  const pre = await req(api, api.ctx, "/api/config", { method: "OPTIONS" });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("access-control-allow-origin"), "https://printloop.pages.dev");
});

test("signup, profile, and a second classmate in the same group", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "aarav@student.sfit.ac.in", { name: "Aarav Mehta", upi: "aarav@okbank", branch: "EXTC", yr: "TE", sec: "B" });
  const b = await signup(api, "riya@student.sfit.ac.in", { name: "Riya Shah", upi: "riya@okhdfc", branch: "EXTC", yr: "TE", sec: "B" });
  const s = await json(await req(api, api.ctx, "/api/state", { token: b }));
  assert.equal(s.status, 200);
  assert.equal(s.group.name, "TE · EXTC · B");
  assert.equal(Object.keys(s.members).length, 2);
  assert.ok(a && b);
});

test("rejects a wrong college domain and a wrong code", { skip }, async () => {
  const api = await load();
  assert.equal((await json(await req(api, api.ctx, "/api/otp", { method: "POST", body: { email: "x@gmail.com" } }))).status, 400);
  const o = await json(await req(api, api.ctx, "/api/otp", { method: "POST", body: { email: "k@student.sfit.ac.in" } }));
  const bad = await json(await req(api, api.ctx, "/api/verify", { method: "POST", body: { email: "k@student.sfit.ac.in", code: "000000" } }));
  assert.equal(bad.status, 400);
  assert.equal(bad.error, "Wrong code");
  assert.ok(o.dev_code);
});

test("posting: magic-byte check, page clamp, and the group feed", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const b = await signup(api, "b@student.sfit.ac.in", { name: "Riya", upi: "riya@okbank", branch: "COMP", yr: "SE", sec: "A" });

  const evil = await postJob(api, a, { name: "fake.pdf", bytes: new Uint8Array([0x4d, 0x5a, 0x90, 0x00]) });
  assert.equal(evil.status, 415);

  const ok = await postJob(api, a, { name: "dsp.pdf", pages: 9999, copies: 99 });
  assert.equal(ok.status, 200);
  const s = await json(await req(api, api.ctx, "/api/state", { token: b }));
  const j = s.jobs.find(x => x.id === ok.id);
  assert.equal(j.pages, 500);          // clamped to maxPages
  assert.equal(j.copies, 50);          // clamped to maxCopies
  assert.equal(j.status, "open");
  assert.equal(j.hasfile, true);
});

test("a classmate can preview the file before accepting the job", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const b = await signup(api, "b@student.sfit.ac.in", { name: "Riya", upi: "riya@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const { id } = await postJob(api, a);
  const r = await req(api, api.ctx, `/api/jobs/${id}/file`, { token: b });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "application/pdf");
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  assert.equal((await r.arrayBuffer()).byteLength, PDF().byteLength);

  // somebody outside the group still gets nothing
  const c = await signup(api, "c@student.sfit.ac.in", { name: "Kabir", upi: "kabir@okbank", branch: "IT", yr: "BE", sec: "C" });
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/file`, { token: c })).status, 404);
});

test("take is atomic: no double-claim, and the Rs 200 cap holds", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const b = await signup(api, "b@student.sfit.ac.in", { name: "Riya", upi: "riya@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const { id } = await postJob(api, a, { pages: 10 });

  const [x, y] = await Promise.all([
    json(await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: b, body: {} })),
    json(await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: b, body: {} })),
  ]);
  assert.equal([x, y].filter(r => r.status === 200).length, 1, "exactly one claim wins");

  // a run that would cross the cap is refused
  const c = await signup(api, "c@student.sfit.ac.in", { name: "Kabir", upi: "kabir@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const big = await postJob(api, a, { pages: 400, copies: 1 }); // 400*2 + 3 = 803
  const t = await json(await req(api, api.ctx, `/api/jobs/${big.id}/take`, { method: "POST", token: c, body: {} }));
  assert.equal(t.status, 409);
  assert.match(t.error, /cap/i);
});

test("batch take / release / printed is one round trip", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const b = await signup(api, "b@student.sfit.ac.in", { name: "Riya", upi: "riya@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const ids = [];
  for (let i = 0; i < 3; i++) ids.push((await postJob(api, a, { name: `p${i}.pdf`, pages: 2 })).id);

  const take = await json(await req(api, api.ctx, "/api/jobs/batch", { method: "POST", token: b, body: { act: "take", ids } }));
  assert.deepEqual(take.done.sort(), ids.slice().sort());
  assert.equal(take.failed.length, 0);

  const again = await json(await req(api, api.ctx, "/api/jobs/batch", { method: "POST", token: b, body: { act: "take", ids } }));
  assert.equal(again.failed.length, 3);

  const rel = await json(await req(api, api.ctx, "/api/jobs/batch", { method: "POST", token: b, body: { act: "release", ids } }));
  assert.equal(rel.done.length, 3);
  const s = await json(await req(api, api.ctx, "/api/state", { token: a }));
  assert.ok(ids.every(id => s.jobs.find(j => j.id === id).status === "open"));
});

test("wants: two classmates tapping + at once both land", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const b = await signup(api, "b@student.sfit.ac.in", { name: "Riya", upi: "riya@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const c = await signup(api, "c@student.sfit.ac.in", { name: "Kabir", upi: "kabir@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const { id } = await postJob(api, a, { pages: 2 });

  await Promise.all([
    req(api, api.ctx, `/api/jobs/${id}/wants`, { method: "POST", token: b, body: { n: 1 } }),
    req(api, api.ctx, `/api/jobs/${id}/wants`, { method: "POST", token: c, body: { n: 2 } }),
  ]);
  const s = await json(await req(api, api.ctx, "/api/state", { token: a }));
  const j = s.jobs.find(x => x.id === id);
  assert.equal(Object.keys(j.wants).length, 2, JSON.stringify(j.wants));
  assert.equal(Object.values(j.wants).reduce((x, y) => x + y, 0), 3);

  const own = await json(await req(api, api.ctx, `/api/jobs/${id}/wants`, { method: "POST", token: a, body: { n: 1 } }));
  assert.equal(own.status, 409);
});

test("full money flow: printed -> paid -> file deleted -> job closed", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const b = await signup(api, "b@student.sfit.ac.in", { name: "Riya", upi: "riya@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const c = await signup(api, "c@student.sfit.ac.in", { name: "Kabir", upi: "kabir@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const { id } = await postJob(api, a, { pages: 4, copies: 1 });

  await req(api, api.ctx, `/api/jobs/${id}/wants`, { method: "POST", token: c, body: { n: 1 } });
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: b, body: {} })).status, 200);
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/printed`, { method: "POST", token: b, body: {} })).status, 200);

  // owner: 4 pages x Rs2 + Rs3 fee = 11. classmate: 1 x 4 x Rs2 = 8
  const s1 = await json(await req(api, api.ctx, "/api/state", { token: a }));
  assert.equal(s1.jobs.find(j => j.id === id).upi, "riya@okbank", "runner UPI is revealed only once printed");

  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/paid`, { method: "POST", token: a, body: { mode: "upi" } })).status, 200);
  const mid = await json(await req(api, api.ctx, "/api/state", { token: a }));
  const midJob = mid.jobs.find(j => j.id === id);
  assert.equal(midJob.status, "printed");
  assert.equal(Object.values(midJob.pays)[0].a, 11);

  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/paid`, { method: "POST", token: c, body: { mode: "cash" } })).status, 200);
  const done = await json(await req(api, api.ctx, "/api/state", { token: b }));
  const j = done.jobs.find(x => x.id === id);
  assert.equal(j.status, "paid");
  assert.equal(j.amt, 19);
  assert.equal(j.hasfile, false);
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/file`, { token: b })).status, 404, "file is gone once everyone paid");
});

test("ws ticket keeps the session token out of the socket URL", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const t = await json(await req(api, api.ctx, "/api/ws-ticket", { method: "POST", token: a }));
  assert.equal(t.status, 200);
  assert.match(t.ticket, /^wt_/);
  const uid = api.db.prepare("SELECT id FROM users").get().id;
  assert.equal(api.kv.get("wt:" + t.ticket)?.v, uid);
  assert.equal((await json(await req(api, api.ctx, "/api/ws-ticket", { method: "POST" }))).status, 401);
});

test("withdraw removes the job and the file", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const { id } = await postJob(api, a);
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}`, { method: "DELETE", token: a })).status, 200);
  assert.equal(api.kv.get("f:" + id)?.v ?? null, null);
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}`, { method: "DELETE", token: a })).status, 409);
});

test("ai route is wired and fails loudly without a key", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const r = await json(await req(api, api.ctx, "/api/ai", { method: "POST", token: a, body: { text: "helo wrld", instruction: "Fix grammar" } }));
  assert.equal(r.status, 503);
  assert.match(r.error, /AI/);
});
