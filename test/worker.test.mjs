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

// email codes only go to addresses already known (a user row or the roster), so seed one first
const known = (api, email) => api.db.prepare("INSERT OR IGNORE INTO users(id,email,created) VALUES(?,?,0)").run(email.split("@")[0] + "-id", email);

// the shop PC reserves a code, the runner's phone adopts it for the run
async function pairDrop(api, token, ids) {
  const { code } = await json(await req(api, api.ctx, "/api/pair", { method: "POST" }));
  const d = await json(await req(api, api.ctx, "/api/drops", { method: "POST", token, body: { ids, pair: code } }));
  assert.equal(d.status, 200, JSON.stringify(d));
  return code;
}

async function signup(api, email, profile) {
  known(api, email);
  const o = await json(await req(api, api.ctx, "/api/otp", { method: "POST", body: { email } }));
  assert.equal(o.status, 200, JSON.stringify(o));
  const v = await json(await req(api, api.ctx, "/api/verify", { method: "POST", body: { email, code: o.dev_code } }));
  assert.equal(v.status, 200, JSON.stringify(v));
  if (profile) {
    const p = await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: v.token, body: { batch: 1, ...profile } })); // batch 1 unless a test says otherwise
    assert.equal(p.status, 200, JSON.stringify(p));
  }
  return v.token;
}

// an edit is a PATCH of the same metadata the create route takes, with the file only when it is being replaced
async function editReq(api, token, id, { name = "notes.pdf", pages = 4, copies = 1, colour = false, two = true, note = "", bytes = null } = {}) {
  const fd = new FormData();
  fd.append("meta", JSON.stringify({ file: name, pages, dueH: 4, colour, two, copies, note }));
  if (bytes) fd.append("file", new Blob([bytes], { type: "application/pdf" }), name);
  return json(await req(api, api.ctx, `/api/jobs/${id}`, { method: "PATCH", token, body: fd, raw: true }));
}

async function postJob(api, token, { name = "notes.pdf", pages = 4, copies = 1, colour = false, two = true, bytes = PDF(), run = "", vis = "" } = {}) {
  const fd = new FormData();
  fd.append("meta", JSON.stringify({ file: name, pages, dueH: 4, colour, two, copies, note: "", run, vis }));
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

test("ice: STUN always comes back, even past the rate limit", { skip }, async () => {
  const api = await load();
  const a = await json(await req(api, api.ctx, "/api/ice"));
  assert.equal(a.status, 200);
  assert.ok(Array.isArray(a.iceServers) && a.iceServers.length >= 3, "several STUN servers, one per provider");
  assert.ok(a.iceServers.every(s => /^stun:/.test(String(s.urls))), "and no TURN without a key");
  assert.equal(a.turn, false);

  // the 301st request in an hour must still get STUN: a 429 here used to read as "no ice servers" in the
  // browser, which killed every cross-network transfer with "add a TURN key"
  api.env.TURN_KEY_ID = "key"; api.env.TURN_KEY_TOKEN = "token";
  const ins = api.db.prepare("INSERT INTO rl(k,ts) VALUES(?,?)");
  for (let i = 0; i < 301; i++) ins.run("ice:0", Date.now());
  const b = await json(await req(api, api.ctx, "/api/ice"));
  assert.equal(b.status, 200, "not a 429");
  assert.ok(b.iceServers.length >= 3, "and still STUN");
  assert.equal(b.limited, true, "the caller can tell TURN was withheld");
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
  known(api, "k@student.sfit.ac.in");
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

  // copies is clamped to 50 before anything else: 1 page one side x 50 copies = Rs 150, which a runner can carry
  const ok = await postJob(api, a, { name: "dsp.pdf", pages: 1, copies: 99, two: false });
  assert.equal(ok.status, 200);
  const s = await json(await req(api, api.ctx, "/api/state", { token: b }));
  const j = s.jobs.find(x => x.id === ok.id);
  assert.equal(j.pages, 1);
  assert.equal(j.copies, 50);          // clamped to maxCopies
  assert.equal(j.status, "open");
  assert.equal(j.hasfile, true);

  // pages is clamped to 500 too, and the result is refused at post time: 500 x Rs 3 is over the cap, so
  // nobody can post a print a runner could not carry
  const huge = await postJob(api, a, { name: "huge.pdf", pages: 9999, copies: 1 });
  assert.equal(huge.status, 400);
  assert.match(huge.error, /200/);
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

  // 8.1.15 — the two `await req(...)` calls used to sit inside the array literal, so the second request only
  // started after the first response had been read: the test proved "a later take is refused", which every
  // check-then-act implementation also does. Both requests have to be in flight at once.
  const [x, y] = await Promise.all([1, 2].map(async () =>
    json(await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: b, body: {} }))));
  assert.equal([x, y].filter(r => r.status === 200).length, 1, "exactly one claim wins");

  // the SQL cap and the app's price must agree, wants and colour included: 108 + 90 = 198 fits, 108 + 95 doesn't
  {
    const api = await load();
    const [o, r, m] = await Promise.all(["o", "r", "m"].map(x => signup(api, x + "@student.sfit.ac.in", { name: x + "xx", upi: x + "x@okbank", branch: "IT", yr: "TE", sec: "B" })));
    const j1 = await postJob(api, o, { pages: 5, colour: true }); // 3 sheets x Rs 12 = 36
    await req(api, api.ctx, `/api/jobs/${j1.id}/wants`, { method: "POST", token: m, body: { n: 2 } }); // 3 copies = 108
    const j2 = await postJob(api, o, { pages: 36 }), j3 = await postJob(api, o, { pages: 37 }); // 90, 95
    assert.equal((await req(api, api.ctx, `/api/jobs/${j1.id}/take`, { method: "POST", token: r, body: {} })).status, 200);
    assert.equal((await req(api, api.ctx, `/api/jobs/${j3.id}/take`, { method: "POST", token: r, body: {} })).status, 409);
    assert.equal((await req(api, api.ctx, `/api/jobs/${j2.id}/take`, { method: "POST", token: r, body: {} })).status, 200);
  }
  // a job above the cap can no longer exist to be taken: 400 pages = 200 sheets x Rs 5 = Rs 1000, refused at post
  const big = await postJob(api, a, { pages: 400, copies: 1 });
  assert.equal(big.status, 400);
  assert.match(big.error, /200/);
  // nor can it grow past the cap later: 10 pages two side = 5 sheets x Rs 5 = Rs 25, and every copy is another Rs 25
  const grow = (await postJob(api, a, { pages: 10 })).id, at = (t, act, n) => req(api, api.ctx, `/api/jobs/${grow}/${act}`, { method: "POST", token: t, body: { n } });
  assert.equal((await at(a, "copies", 8)).status, 200, "Rs 200 still fits");
  assert.equal((await at(a, "copies", 9)).status, 409, "Rs 225 does not");
  assert.equal((await at(b, "wants", 1)).status, 409, "and neither does a classmate's +1 on top");
  assert.equal((await at(a, "copies", 2)).status, 200, "going down is always allowed");
  assert.equal((await req(api, api.ctx, `/api/jobs/${grow}/take`, { method: "POST", token: b, body: {} })).status, 200, "so it can still be taken");
});

test("the worker adds jobs.pp itself, so it can deploy before the SQL is run", { skip }, async () => {
  const { env, db, ctx } = makeEnv();
  db.exec("ALTER TABLE jobs DROP COLUMN pp");
  assert.equal(db.prepare("PRAGMA table_info(jobs)").all().some(c => c.name === "pp"), false, "the column is gone");
  // a fresh module instance: the migrate-once flag is per isolate
  const w = (await import("../src/worker.js?ppmigrate=1")).default;
  const r = await w.fetch(new Request("https://pl.test/api/health", { headers: { origin: "https://printloop.pages.dev" } }), env, ctx);
  assert.equal(r.status, 200);
  assert.equal(db.prepare("PRAGMA table_info(jobs)").all().some(c => c.name === "pp"), true, "the column came back on the first API request");
});

test("a print carries the price it was posted at, and the cap prices off it", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const b = await signup(api, "b@student.sfit.ac.in", { name: "Riya", upi: "riya@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const { id } = await postJob(api, a, { pages: 4 });            // two side, 2 sheets x Rs 5
  assert.equal(api.db.prepare("SELECT pp FROM jobs WHERE id=?").get(id).pp, 10, "the price of one copy is frozen on the row");
  const seen = (await json(await req(api, api.ctx, "/api/state", { token: b }))).jobs.find(x => x.id === id);
  assert.equal(seen.pp, 10, "and it reaches the client, which bills from it");

  // the SQL reads pp first: rewrite it and the runner's cap follows, so a job cannot be priced two ways
  api.db.prepare("UPDATE jobs SET pp=? WHERE id=?").run(250, id);
  const taken = await json(await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: b, body: {} }));
  assert.equal(taken.status, 409, "Rs 250 is over the cap the SQL computed from pp");
  assert.match(taken.error, /Run cap/);
});

test("the cap prices the incoming job with the taker as its runner", { skip }, async () => {
  // 7.24.1 — the two halves of one rule. `cost(j)` is what the taker would owe, and at the moment of the take
  // `j.runner` is still null, so the old code billed them for their own +1 copies: paper they hand the xerox, which
  // the SQL half of the same comparison takes out (CEW in src/lib/price-sql.js). The case that bites is a runner who
  // already carries something, because the cap is what is left of Rs 200, not Rs 200.
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const b = await signup(api, "b@student.sfit.ac.in", { name: "Riya", upi: "riya@okbank", branch: "COMP", yr: "SE", sec: "A" });
  // Riya is already carrying Rs 150 of paper: 50 pages, one side, B&W, 50 sheets x Rs 3
  const first = await postJob(api, a, { pages: 50, copies: 1, two: false });
  assert.equal(api.db.prepare("SELECT pp FROM jobs WHERE id=?").get(first.id).pp, 150);
  assert.equal((await json(await req(api, api.ctx, `/api/jobs/${first.id}/take`, { method: "POST", token: b, body: {} }))).status, 200);
  // a second print is Rs 50 a copy, and Riya asked for one copy of it before she carries it: the job is Rs 100, of
  // which her own Rs 50 is paid at the machine. Rs 50 fits in what is left of the cap; Rs 100 does not.
  const second = await postJob(api, a, { pages: 20, copies: 1, two: true });
  assert.equal(api.db.prepare("SELECT pp FROM jobs WHERE id=?").get(second.id).pp, 50);
  assert.equal((await req(api, api.ctx, `/api/jobs/${second.id}/wants`, { method: "POST", token: b, body: { n: 1 } })).status, 200);
  const t = await json(await req(api, api.ctx, `/api/jobs/${second.id}/take`, { method: "POST", token: b, body: {} }));
  assert.equal(t.status, 200, "Rs 150 + her own Rs 50 copy was read as Rs 250 of fronting: " + JSON.stringify(t));
  // and the cap still refuses what really is over: Rs 150 + a fresh Rs 60 print is Rs 210
  const third = await postJob(api, a, { pages: 20, copies: 1, two: false });
  assert.equal(api.db.prepare("SELECT pp FROM jobs WHERE id=?").get(third.id).pp, 60);
  const over = await json(await req(api, api.ctx, `/api/jobs/${third.id}/take`, { method: "POST", token: b, body: {} }));
  assert.equal(over.status, 409, "Rs 210 of fronting should still be refused");
  assert.match(over.error, /Run cap/);
});

test("a runner never pays themselves, and the job still completes", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const b = await signup(api, "b@student.sfit.ac.in", { name: "Riya", upi: "riya@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const { id } = await postJob(api, a, { pages: 4, copies: 1 });

  // Riya asks for a copy, then carries the job: her copy is now hers to pay at the xerox
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/wants`, { method: "POST", token: b, body: { n: 1 } })).status, 200);
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: b, body: {} })).status, 200);
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/printed`, { method: "POST", token: b, body: {} })).status, 200);

  const mine = await json(await req(api, api.ctx, "/api/state", { token: b }));
  assert.equal(mine.jobs.find(j => j.id === id).upi, null, "the runner is never handed their own UPI to pay");

  // an old client still shows her a Received button: it must not record a payment to herself
  assert.equal((await json(await req(api, api.ctx, `/api/jobs/${id}/paid`, { method: "POST", token: b, body: { mode: "upi" } }))).status, 409, "nothing owed while the owner has not paid");

  // the owner pays and the job closes: it never waits on the runner paying herself
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/paid`, { method: "POST", token: a, body: { mode: "upi" } })).status, 200);
  const done = api.db.prepare("SELECT status,amt,pays FROM jobs WHERE id=?").get(id);
  assert.equal(done.status, "paid");
  assert.equal(done.amt, 10, "4 pages two side = 2 sheets x Rs 5, no fee, and no phantom payment from the runner");
  assert.equal(JSON.parse(done.pays).b, undefined, "no money moved from Riya to Riya");

  // a row stranded before this fix (everyone else paid, the runner's self-payment missing) settles instead of charging
  api.db.prepare("UPDATE jobs SET status='printed',amt=NULL WHERE id=?").run(id);
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/paid`, { method: "POST", token: b, body: { mode: "upi" } })).status, 200);
  const fixed = api.db.prepare("SELECT status,amt,pays FROM jobs WHERE id=?").get(id);
  assert.equal(fixed.status, "paid", "the stranded job completes");
  assert.equal(fixed.amt, 10);
  assert.equal(JSON.parse(fixed.pays).b, undefined);
});

test("you can carry your own print, and nobody pays anybody", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const b = await signup(api, "b@student.sfit.ac.in", { name: "Riya", upi: "riya@okbank", branch: "COMP", yr: "SE", sec: "A" });

  // taking your own print used to be a flat 400: a classmate already going to the xerox can carry their own pages
  const solo = await postJob(api, a, { pages: 6 });
  assert.equal((await req(api, api.ctx, `/api/jobs/${solo.id}/take`, { method: "POST", token: a, body: {} })).status, 200);
  const mine = (await json(await req(api, api.ctx, "/api/state", { token: a }))).jobs.find(j => j.id === solo.id);
  assert.equal(mine.runner, mine.owner, "you are the runner on your own print");
  assert.equal(mine.upi, null, "no UPI to pay yourself with");

  // printing it finishes it on the spot: there is no one to collect from
  assert.equal((await req(api, api.ctx, `/api/jobs/${solo.id}/printed`, { method: "POST", token: a, body: {} })).status, 200);
  const done = api.db.prepare("SELECT status,amt,hasfile FROM jobs WHERE id=?").get(solo.id);
  assert.equal(done.status, "paid", "a self-carried print must not sit in the feed waiting for a payment");
  assert.equal(done.amt, 0, "no money moved");
  assert.equal(done.hasfile, 0, "and the file went with it");

  // with a classmate joined, you collect from them — the job waits for that, and never for you
  const shared = await postJob(api, a, { pages: 4, copies: 1 });
  assert.equal((await req(api, api.ctx, `/api/jobs/${shared.id}/wants`, { method: "POST", token: b, body: { n: 1 } })).status, 200);
  assert.equal((await req(api, api.ctx, `/api/jobs/${shared.id}/take`, { method: "POST", token: a, body: {} })).status, 200);
  assert.equal((await req(api, api.ctx, `/api/jobs/${shared.id}/printed`, { method: "POST", token: a, body: {} })).status, 200);
  assert.equal(api.db.prepare("SELECT status FROM jobs WHERE id=?").get(shared.id).status, "printed", "a classmate still owes");

  const paid = await json(await req(api, api.ctx, `/api/jobs/${shared.id}/paid`, { method: "POST", token: b, body: { mode: "upi" } }));
  assert.equal(paid.status, 200);
  const closed = api.db.prepare("SELECT status,amt,pays FROM jobs WHERE id=?").get(shared.id);
  assert.equal(closed.status, "paid");
  assert.ok(closed.amt > 0, "the classmate's copies are what was collected");
  assert.equal(JSON.parse(closed.pays)[a], undefined, "the owner never pays themselves");

  // and the runner's own share is not in the bill: the owner is not a payer on a job they carry
  const owner = (await json(await req(api, api.ctx, "/api/state", { token: a }))).jobs.find(j => j.id === shared.id);
  assert.equal(owner.pays[a], undefined);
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

  // owner: 2 sheets x Rs 5 = 10. classmate: 1 copy = another 10
  const s1 = await json(await req(api, api.ctx, "/api/state", { token: a }));
  assert.equal(s1.jobs.find(j => j.id === id).upi, "riya@okbank", "runner UPI is revealed only once printed");

  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/paid`, { method: "POST", token: a, body: { mode: "upi" } })).status, 200);
  const mid = await json(await req(api, api.ctx, "/api/state", { token: a }));
  const midJob = mid.jobs.find(j => j.id === id);
  assert.equal(midJob.status, "printed");
  assert.equal(Object.values(midJob.pays)[0].a, 10);

  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/paid`, { method: "POST", token: c, body: { mode: "cash" } })).status, 200);
  const done = await json(await req(api, api.ctx, "/api/state", { token: b }));
  const j = done.jobs.find(x => x.id === id);
  assert.equal(j.status, "paid");
  assert.equal(j.amt, 20, "10 from the owner and 10 from the classmate");
  assert.equal(j.hasfile, false);
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/file`, { token: b })).status, 404, "file is gone once everyone paid");
});

test("ws ticket keeps the session token out of the socket URL", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const t = await json(await req(api, api.ctx, "/api/ws-ticket", { method: "POST", token: a }));
  assert.equal(t.status, 200);
  assert.match(t.ticket, /^wt_/);
  assert.equal(api.kv.size, 0, "tickets live in D1: KV free tier is only 1,000 writes a day");
  assert.equal((await json(await req(api, api.ctx, "/api/ws-ticket", { method: "POST" }))).status, 401);
  // the ticket opens the group socket, but is not a session anywhere else
  assert.equal((await req(api, api.ctx, "/ws/g?t=" + t.ticket)).status, 200);
  assert.equal((await req(api, api.ctx, "/api/state", { token: t.ticket })).status, 401);
  assert.equal((await req(api, api.ctx, "/api/logout", { method: "POST", token: t.ticket })).status, 200);
  // 6.17.2 — a ticket is one socket. Reusing it would let one account fill the group room (500 sockets) and lock
  // the class out of realtime; every reconnect asks for its own, so this costs a well-behaved client nothing.
  assert.equal((await req(api, api.ctx, "/ws/g?t=" + t.ticket)).status, 401, "a ticket opened a second socket");
  assert.equal((await req(api, api.ctx, "/api/state", { token: a })).status, 200, "a spent ticket logged the real session out");
});

test("logout ends the session on the server", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  assert.equal((await req(api, api.ctx, "/api/state", { token: a })).status, 200);
  assert.equal((await req(api, api.ctx, "/api/logout", { method: "POST", token: a })).status, 200);
  assert.equal((await req(api, api.ctx, "/api/state", { token: a })).status, 401);
});

test("PDF page count comes from the file, not from the app", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const pdf = new TextEncoder().encode("%PDF-1.4\n1 0 obj <</Type /Pages /Count 3>>\n" + "2 0 obj <</Type /Page>>\n".repeat(3) + "3 0 obj <</Type/Page /Parent 1 0 R>>\n%%EOF");
  const { id } = await postJob(api, a, { pages: 1, bytes: pdf });
  assert.equal(api.db.prepare("SELECT pages FROM jobs WHERE id=?").get(id).pages, 4, "the app said 1, the file holds 4");
  const { id: id2 } = await postJob(api, a, { pages: 9, bytes: pdf });
  assert.equal(api.db.prepare("SELECT pages FROM jobs WHERE id=?").get(id2).pages, 9, "a higher app count is kept");
  // a text stream that talks about pages is not a page: the scan must not bill for the words
  const talk = new TextEncoder().encode("%PDF-1.4\n1 0 obj<</Type/Page>>endobj\n2 0 obj<</Length 44>>stream\nBT (write /Type /Page to add a page) Tj ET\nendstream endobj\n");
  const { id: id3 } = await postJob(api, a, { pages: 1, bytes: talk });
  assert.equal(api.db.prepare("SELECT pages FROM jobs WHERE id=?").get(id3).pages, 1, "the words in a text stream are not a page");
});

test("an Office file never keeps the type the browser sent", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const fd = new FormData();
  fd.append("meta", JSON.stringify({ file: "x.docx", pages: 1, copies: 1 }));
  fd.append("file", new Blob([new TextEncoder().encode("PK\x03\x04<script>alert(1)</script>")], { type: "text/html" }), "x.docx");
  const { id } = await json(await req(api, api.ctx, "/api/jobs", { method: "POST", token: a, body: fd, raw: true }));
  const r = await req(api, api.ctx, `/api/jobs/${id}/file`, { token: a });
  assert.equal(r.headers.get("content-type"), "application/octet-stream");
});

test("shop code: wrong codes are limited, right codes never are, and only one PC gets in", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const b = await signup(api, "b@student.sfit.ac.in", { name: "Riya", upi: "riya@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const drop = async () => {
    const { id } = await postJob(api, a);
    await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: b, body: {} });
    return pairDrop(api, b, [id]);
  };
  const pc = code => req(api, api.ctx, `/ws/d?code=${code}&role=pc`);
  // a busy shop PC: 5 real codes in a row, all from one IP
  for (let i = 0; i < 5; i++) assert.equal((await pc(await drop())).status, 200, "right code " + (i + 1));
  // the code sits on a public screen: a second "PC" with the same code must not get the room's other seat
  const used = await drop(); await pc(used);
  assert.equal((await json(await pc(used))).error, "Code already used", "a second PC is refused");
  for (let i = 0; i < 11; i++) assert.equal((await pc("000000")).status, 400);
  assert.equal((await pc("000000")).status, 400, "the 12th wrong guess is still answered, and counted");
  assert.equal((await pc("000000")).status, 429, "guessing one code is stopped");
  // the point of counting per code: one mistyped digit must not lock the whole campus out of transfers
  const fresh = await drop();
  assert.equal((await pc(fresh)).status, 200, "a real code from the same campus IP still works");
});

test("a drop code opens only for the runner's phone and the shop PC", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const b = await signup(api, "b@student.sfit.ac.in", { name: "Riya", upi: "riya@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const { id } = await postJob(api, a);
  await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: b, body: {} });
  const c = await pairDrop(api, b, [id]);
  const join = (q, token) => req(api, api.ctx, `/ws/d?code=${c}${q}`, token ? { token } : {});

  // an unknown role, or none at all, used to slip past both checks and join the room
  assert.equal((await join("&role=x")).status, 400);
  assert.equal((await join("")).status, 400);
  // the phone has to be the runner who made the code
  assert.equal((await join("&role=phone", a)).status, 400);
  assert.equal((await join("&role=phone")).status, 400);
  assert.equal(api.db.prepare("SELECT used FROM drops WHERE code=?").get(c).used, 0, "a refused join must not spend the code");
  assert.equal((await join("&role=phone", b)).status, 200);

  // one shop PC, and no second one
  assert.equal((await join("&role=pc")).status, 200);
  assert.equal((await join("&role=pc")).status, 400);
});

test("a whole class behind one campus IP can still sign in", { skip }, async () => {
  const api = await load(), ip = { "cf-connecting-ip": "203.0.113.9" }; // one NAT for everybody, as on campus
  for (let i = 0; i < 30; i++) {
    const email = `s${i}@student.sfit.ac.in`;
    known(api, email);
    const o = await json(await req(api, api.ctx, "/api/otp", { method: "POST", headers: ip, body: { email } }));
    assert.equal(o.status, 200, `student ${i + 1} was blocked: ${o.error}`);
    const v = await json(await req(api, api.ctx, "/api/verify", { method: "POST", headers: ip, body: { email, code: o.dev_code } }));
    assert.equal(v.status, 200, `student ${i + 1} could not verify: ${v.error}`);
  }
});

test("a claim that outlives its lease goes back to the group", { skip }, async () => {
  const api = await load();
  api.env.SWEEP_GAP_MS = 0; // sweep on every read, so the test does not wait 20 seconds
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const b = await signup(api, "b@student.sfit.ac.in", { name: "Riya", upi: "riya@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const c = await signup(api, "c@student.sfit.ac.in", { name: "Kabir", upi: "kabir@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const { id } = await postJob(api, a, { pages: 2 });
  await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: b, body: {} });

  const row = api.db.prepare("SELECT status, runner, lease FROM jobs WHERE id=?").get(id);
  assert.equal(row.status, "taken");
  assert.ok(row.lease > Date.now() + 29 * 60000, "a claim comes with 30 minutes");

  // nothing happens while the clock is still running
  let s = await json(await req(api, api.ctx, "/api/state", { token: a }));
  assert.equal(s.jobs.find(j => j.id === id).status, "taken");

  // the clock runs out
  api.db.prepare("UPDATE jobs SET lease=? WHERE id=?").run(Date.now() - 1000, id);
  s = await json(await req(api, api.ctx, "/api/state", { token: a }));
  const j = s.jobs.find(x => x.id === id);
  assert.equal(j.status, "open", "back in the group, not locked forever");
  assert.equal(j.runner, null);
  assert.equal(j.lease, null);

  // and a classmate can take it again
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: c, body: {} })).status, 200);
});

test("a printed job stays with its runner until it is paid, however long that takes", { skip }, async () => {
  const api = await load();
  api.env.SWEEP_GAP_MS = 0;
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const b = await signup(api, "b@student.sfit.ac.in", { name: "Riya", upi: "riya@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const id = (await postJob(api, a, { pages: 2 })).id;
  await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: b, body: {} });
  await req(api, api.ctx, `/api/jobs/${id}/printed`, { method: "POST", token: b, body: {} });
  assert.equal(api.db.prepare("SELECT lease FROM jobs WHERE id=?").get(id).lease, null, "printed jobs keep no clock");
  // a row from before this change still carries an old lease: the sweep must leave it alone too
  api.db.prepare("UPDATE jobs SET lease=? WHERE id=?").run(Date.now() - 3 * 36e5, id);
  await req(api, api.ctx, "/api/state", { token: a });
  const j = api.db.prepare("SELECT status, runner FROM jobs WHERE id=?").get(id);
  assert.deepEqual({ ...j }, { status: "printed", runner: "b-id" }, "the owner collects hours later and can still pay the runner");
});

test("a shop order is priced by the server, and paid as one amount", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const b = await signup(api, "b@student.sfit.ac.in", { name: "Riya", upi: "riya@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const order = meta => {
    const fd = new FormData();
    fd.append("meta", JSON.stringify({ kind: "order", dueH: 4, ...meta }));
    return req(api, api.ctx, "/api/jobs", { method: "POST", token: a, body: fd, raw: true });
  };

  const r = await json(await order({ items: [{ id: "sheets", qty: 5 }, { id: "cert", qty: 1 }] }));
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal(r.amt, 51, "5 x Rs 10 + 1 x Rs 1, priced on the server");
  const row = api.db.prepare("SELECT file, amt, hasfile FROM jobs WHERE id=?").get(r.id);
  assert.deepEqual({ ...row }, { file: "Shop order", amt: 51, hasfile: 0 }, "no file, one amount");

  // the browser cannot set the price, invent an item, or ask for 999 of something
  const r2 = await json(await order({ amt: 1, items: [{ id: "sheets", qty: 2 }, { id: "nope", qty: 9 }, { id: "cert", qty: 999 }] }));
  assert.equal(r2.amt, 2 * 10 + 50 * 1, "fake id dropped, quantity capped at 50, amount ignored");
  assert.equal((await json(await order({ items: [] }))).status, 400, "an empty cart is refused");
  assert.equal((await json(await order({ items: [{ id: "sheets", qty: 21 }] }))).status, 400, "one order stays under the Rs 200 cap");

  // a runner takes it, the owner pays exactly the cart total
  assert.equal((await req(api, api.ctx, `/api/jobs/${r.id}/take`, { method: "POST", token: b, body: {} })).status, 200);
  await req(api, api.ctx, `/api/jobs/${r.id}/printed`, { method: "POST", token: b, body: {} });
  assert.equal((await json(await req(api, api.ctx, `/api/jobs/${r.id}/paid`, { method: "POST", token: a, body: { mode: "cash" } }))).status, 200);
  const done = api.db.prepare("SELECT status, amt FROM jobs WHERE id=?").get(r.id);
  assert.deepEqual({ ...done }, { status: "paid", amt: 51 }, "recorded as the cart total, not pages x rate");
});

test("a class is set once, and the roster overrules it", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  // hopping to another class is refused
  const hop = await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: a, body: { name: "Aarav", upi: "aarav@okbank", branch: "IT", yr: "BE", sec: "C" } }));
  assert.equal(hop.status, 403);
  assert.match(hop.error, /fixed once you join/);
  // renaming yourself inside the same class still works
  assert.equal((await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: a, body: { name: "Aarav M", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" } }))).status, 200);

  // with a roster row, the roster decides — even for the first join
  api.db.prepare("INSERT INTO roster(email,gid) VALUES('b@student.sfit.ac.in','TE-EXTC-B')").run();
  const b = await signup(api, "b@student.sfit.ac.in", null);
  const wrong = await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: b, body: { name: "Riya", upi: "riya@okbank", branch: "COMP", yr: "SE", sec: "A" } }));
  assert.equal(wrong.status, 403);
  assert.match(wrong.error, /TE-EXTC-B/);
  assert.equal((await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: b, body: { name: "Riya", upi: "riya@okbank", branch: "EXTC", yr: "TE", sec: "B", batch: 2 } }))).status, 200);
});

test("an account linked to Google also opens with an email code, and it is the same account", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  api.db.prepare("UPDATE users SET google_sub='1234567890' WHERE email=?").run("a@student.sfit.ac.in");
  const o = await json(await req(api, api.ctx, "/api/otp", { method: "POST", body: { email: "a@student.sfit.ac.in" } }));
  assert.equal(o.status, 200);
  const v = await json(await req(api, api.ctx, "/api/verify", { method: "POST", body: { email: "a@student.sfit.ac.in", code: o.dev_code } }));
  assert.equal(v.status, 200);
  assert.equal(v.me.name, "Aarav");
  assert.equal(api.db.prepare("SELECT COUNT(*) n FROM users").get().n, 1, "no second account");
  assert.equal(api.db.prepare("SELECT google_sub FROM users").get().google_sub, "1234567890", "the Google link stays");
  assert.equal((await json(await req(api, api.ctx, "/api/state", { token: a }))).status, 200, "the session they already had still works");
});

test("a session token in a query string is ignored, a socket ticket is not", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  assert.equal((await json(await req(api, api.ctx, `/api/state?t=${a}`))).status, 401, "no session token in a URL");
  assert.equal((await json(await req(api, api.ctx, "/api/state", { token: a }))).status, 200, "the header still works");
  const t = await json(await req(api, api.ctx, "/api/ws-ticket", { method: "POST", token: a }));
  assert.equal((await req(api, api.ctx, `/ws/g?t=${t.ticket}`)).status, 200, "the ticket still opens a socket");
  assert.equal((await json(await req(api, api.ctx, `/api/state?t=${t.ticket}`))).status, 401, "and nothing else");
});

test("withdraw removes the job and the file", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const { id } = await postJob(api, a);
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}`, { method: "DELETE", token: a })).status, 200);
  assert.equal(api.kv.get("f:" + id)?.v ?? null, null);
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}`, { method: "DELETE", token: a })).status, 409);
});

test("leaderboard aggregates what state deliberately hides", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const b = await signup(api, "b@student.sfit.ac.in", { name: "Riya", upi: "riya@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const c = await signup(api, "c@student.sfit.ac.in", { name: "Kabir", upi: "kabir@okbank", branch: "COMP", yr: "SE", sec: "A" });
  await signup(api, "d@student.sfit.ac.in", { name: "Sneha", upi: "sneha@okbank", branch: "COMP", yr: "SE", sec: "A" }); // posts nothing

  const j1 = (await postJob(api, a, { name: "big.pdf", pages: 10 })).id;          // 10 pages
  const j2 = (await postJob(api, a, { name: "small.pdf", pages: 2 })).id;         // 2 pages, +2 copies from C
  await req(api, api.ctx, `/api/jobs/${j2}/wants`, { method: "POST", token: c, body: { n: 2 } });

  await req(api, api.ctx, `/api/jobs/${j1}/take`, { method: "POST", token: b, body: {} });
  await req(api, api.ctx, `/api/jobs/${j1}/printed`, { method: "POST", token: b, body: {} });
  await req(api, api.ctx, `/api/jobs/${j1}/paid`, { method: "POST", token: a, body: { mode: "upi" } }); // 5 sheets x Rs 5 = 25
  await req(api, api.ctx, `/api/jobs/${j2}/take`, { method: "POST", token: b, body: {} });
  await req(api, api.ctx, `/api/jobs/${j2}/printed`, { method: "POST", token: b, body: {} });

  const lb = await json(await req(api, api.ctx, "/api/leaderboard", { token: a }));
  assert.equal(lb.status, 200);
  const by = Object.fromEntries(lb.rows.map(r => [r.name, r]));

  // Riya carried both jobs: 10 pages, then 2 pages x 3 copies = 6 -> 16
  assert.equal(by.Riya.carried, 2);
  assert.equal(by.Riya.carriedPages, 16);
  assert.equal(lb.rows[0].name, "Riya", "most carried sorts first");

  // Aarav sent both: 10 + (2 x 3) = 16 pages, and paid Rs 25 on the first
  assert.equal(by.Aarav.sent, 2);
  assert.equal(by.Aarav.sentPages, 16);
  assert.equal(by.Aarav.spent, 25);

  // Kabir joined one job, carried none
  assert.equal(by.Kabir.joined, 1);
  assert.equal(by.Kabir.carriedPages, 0);

  // someone who did nothing still appears, at the bottom, with zeros
  assert.equal(by.Sneha.sent, 0);
  assert.equal(lb.rows[lb.rows.length - 1].name, "Sneha");

  // a paid job is still counted, even though /api/state hides it from everyone else
  const st = await json(await req(api, api.ctx, "/api/state", { token: c }));
  assert.ok(!st.jobs.find(j => j.id === j1), "state hides the paid job from Kabir");
  assert.equal(by.Riya.carried, 2, "but the leaderboard still counts it");
});

test("uploads: text is allowed, a renamed binary is not", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });

  const csv = Buffer.from("Roll,Name,Marks\nEXTC01,Aarav,88\n");
  const good = await postJob(api, a, { name: "class.csv", bytes: new Uint8Array(csv) });
  assert.equal(good.status, 200, JSON.stringify(good));
  const r = await req(api, api.ctx, `/api/jobs/${good.id}/file`, { token: a });
  assert.equal(r.headers.get("content-type"), "text/plain");

  const txt = await postJob(api, a, { name: "notes.txt", bytes: new Uint8Array(Buffer.from("hello there")) });
  assert.equal(txt.status, 200);

  // binary bytes wearing a .txt hat are refused
  const evil = await postJob(api, a, { name: "evil.txt", bytes: new Uint8Array([0x4d, 0x5a, 0x00, 0x01, 0x02]) });
  assert.equal(evil.status, 415);

  // and an unsupported extension is still refused
  const exe = await postJob(api, a, { name: "setup.exe", bytes: new Uint8Array([0x4d, 0x5a, 0x90, 0x00]) });
  assert.equal(exe.status, 415);
});

test("a finished run leaves the feed after 24h, and only then", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const b = await signup(api, "b@student.sfit.ac.in", { name: "Riya", upi: "riya@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const { id } = await postJob(api, a, { name: "done.pdf", pages: 4 });

  await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: b, body: {} });
  await req(api, api.ctx, `/api/jobs/${id}/printed`, { method: "POST", token: b, body: {} });
  const pay = await json(await req(api, api.ctx, `/api/jobs/${id}/paid`, { method: "POST", token: a, body: { mode: "upi" } }));
  assert.equal(pay.status, 200);

  // freshly paid: still in the feed, with a completion time and no _done leaking into pays
  let st = await json(await req(api, api.ctx, "/api/state", { token: a }));
  let j = st.jobs.find(x => x.id === id);
  assert.ok(j, "a job paid a moment ago is still visible");
  assert.equal(j.status, "paid");
  assert.ok(j.done > Date.now() - 60000, "done is stamped");
  assert.equal(j.pays._done, undefined, "the stamp never leaks into pays");

  // the leaderboard must not invent a member called "_done"
  const lb = await json(await req(api, api.ctx, "/api/leaderboard", { token: a }));
  assert.ok(!lb.rows.some(r => r.id === "_done" || r.name === "_done"), JSON.stringify(lb.rows.map(r => r.id)));
  assert.equal(lb.rows.find(r => r.name === "Aarav").spent, 10, "the amount is still right");

  // wind the clock back past the window
  const raw = api.db.prepare("SELECT pays FROM jobs WHERE id=?").get(id).pays;
  const ps = JSON.parse(raw); ps._done = Date.now() - 25 * 36e5;
  api.db.prepare("UPDATE jobs SET pays=? WHERE id=?").run(JSON.stringify(ps), id);

  st = await json(await req(api, api.ctx, "/api/state", { token: a }));
  assert.ok(!st.jobs.find(x => x.id === id), "25h later it is gone from the owner's feed too");

  // the row survives for the leaderboard, which reports on 30 days
  const lb2 = await json(await req(api, api.ctx, "/api/leaderboard", { token: a }));
  assert.equal(lb2.rows.find(r => r.name === "Riya").carried, 1, "history is kept after the feed forgets");
});

/* ---- shop PC pairing: the PC reserves the code, the runner's phone adopts it ---- */
const runner = async api => {
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const b = await signup(api, "b@student.sfit.ac.in", { name: "Riya", upi: "riya@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const { id } = await postJob(api, a);
  await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: b, body: {} });
  return { a, b, id };
};
const reserve = api => req(api, api.ctx, "/api/pair", { method: "POST" });

test("pair: the shop PC reserves a code with no account", { skip }, async () => {
  const api = await load();
  const r = await json(await reserve(api));
  assert.equal(r.status, 200);
  assert.match(r.code, /^\d{6}$/);
  assert.ok(r.exp > Date.now() + 9 * 60000 && r.exp <= Date.now() + 10 * 60000 + 1000, "10 minutes");
  const row = api.db.prepare("SELECT uid,gid FROM drops WHERE code=?").get(r.code);
  assert.deepEqual({ ...row }, { uid: null, gid: null }, "nobody owns it yet");
  // an unowned code is not a phone's to join, and the PC role does work
  assert.equal((await req(api, api.ctx, `/ws/d?code=${r.code}&role=pc`)).status, 200);
});

test("pair: a runner adopts the code once, the same runner again, and a different runner is refused", { skip }, async () => {
  const api = await load();
  const { a, b, id } = await runner(api);
  const { code } = await json(await reserve(api));
  const adopt = (token, pair = code) => req(api, api.ctx, "/api/drops", { method: "POST", token, body: { ids: [id], pair } });
  const first = await json(await adopt(b));
  assert.equal(first.status, 200);
  assert.equal(first.code, code, "the phone adopts the PC's code, it does not mint its own");
  assert.equal(api.db.prepare("SELECT uid FROM drops WHERE code=?").get(code).uid > "", true);
  // the same runner can send again without a second scan
  assert.equal((await adopt(b)).status, 200);
  // a different runner cannot take over a claimed PC
  const c = await signup(api, "c@student.sfit.ac.in", { name: "Kabir", upi: "kabir@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const { id: id2 } = await postJob(api, a);
  await req(api, api.ctx, `/api/jobs/${id2}/take`, { method: "POST", token: c, body: {} });
  const steal = await json(await req(api, api.ctx, "/api/drops", { method: "POST", token: c, body: { ids: [id2], pair: code } }));
  assert.equal(steal.status, 409);
  assert.match(steal.error, /expired|another runner/);
  assert.equal(api.db.prepare("SELECT used FROM drops WHERE code=?").get(code).used, 0);
});

test("pair: unknown, malformed and expired codes are 409, and a failed adopt does not mark jobs sent", { skip }, async () => {
  const api = await load();
  const { b, id } = await runner(api);
  const go = pair => req(api, api.ctx, "/api/drops", { method: "POST", token: b, body: { ids: [id], pair } });
  assert.equal((await go("123456")).status, 409);
  assert.equal((await go("12ab56")).status, 409);
  const { code } = await json(await reserve(api));
  api.db.prepare("UPDATE drops SET exp=? WHERE code=?").run(Date.now() - 1000, code);
  assert.equal((await go(code)).status, 409, "an expired code cannot be adopted");
  assert.equal(api.db.prepare("SELECT sent FROM jobs WHERE id=?").get(id).sent, 0);
  // the phone never makes a code of its own
  assert.equal((await req(api, api.ctx, "/api/drops", { method: "POST", token: b, body: { ids: [id] } })).status, 400);
});

test("pair: the phone joins an adopted room, GET reports the room, and both routes are public and limited", { skip }, async () => {
  const api = await load();
  const { b, id } = await runner(api);
  const { code } = await json(await reserve(api));
  const q = await json(await req(api, api.ctx, `/api/pair?code=${code}`));
  assert.equal(q.status, 200);
  assert.equal(q.peers, 0, "the stub room is empty");
  assert.ok(q.exp > Date.now());
  const none = await json(await req(api, api.ctx, "/api/pair?code=000000"));
  assert.deepEqual([none.peers, none.exp], [0, 0], "an unknown code looks like an empty one");
  await req(api, api.ctx, "/api/drops", { method: "POST", token: b, body: { ids: [id], pair: code } });
  assert.equal((await req(api, api.ctx, `/ws/d?code=${code}&role=phone`, { token: b })).status, 200, "the adopting runner can join");
  // the reserve route is rate limited per IP
  const ip = { "cf-connecting-ip": "198.51.100.7" };
  let last = 200; for (let i = 0; i < 32; i++) last = (await req(api, api.ctx, "/api/pair", { method: "POST", headers: ip })).status;
  assert.equal(last, 429);
});

test("email codes go only to known addresses, and the answer says nothing either way", { skip }, async () => {
  const api = await load();
  const made = await json(await req(api, api.ctx, "/api/otp", { method: "POST", body: { email: "made.up.name@student.sfit.ac.in" } }));
  // 6.9.0 — a 403 here told a stranger which college addresses are registered, so an unknown address now gets
  // the same 200 and simply no email. What protects the senders' quota is the silence, not the status code.
  assert.equal(made.status, 200, "an unknown address is told the same thing as a known one");
  assert.equal(api.db.prepare("SELECT COUNT(*) n FROM otps").get().n, 0, "and no code is stored for it");
  api.db.prepare("INSERT INTO roster(email,gid) VALUES(?,?)").run("new@student.sfit.ac.in", "SE-COMP-A");
  const rostered = await json(await req(api, api.ctx, "/api/otp", { method: "POST", body: { email: "new@student.sfit.ac.in" } }));
  assert.equal(rostered.status, 200, "a student the admin added gets a code before ever signing in");
  assert.equal(api.db.prepare("SELECT COUNT(*) n FROM otps").get().n, 1, "a rostered address really does get one");
});

test("an email-code session lasts 90 days (auth.test checks the Google door)", { skip }, async () => {
  const api = await load();
  assert.ok(await signup(api, "a@student.sfit.ac.in"));
  const exp = api.db.prepare("SELECT exp FROM sessions ORDER BY exp DESC LIMIT 1").get().exp;
  assert.ok(Math.abs(exp - (Date.now() + 90 * 864e5)) < 60000, "90 days");
});

// runs the hourly cron and waits for everything it started
async function cron(api) {
  const ps = [];
  await api.default.scheduled({}, api.env, { waitUntil: p => ps.push(p) });
  await Promise.all(ps);
}

test("a file lives until its job is auto-deleted: 3 days past due", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const { id } = await postJob(api, a); // due in 4h
  const { due } = api.db.prepare("SELECT due FROM jobs WHERE id=?").get(id);
  const exp = api.kv.get("f:" + id).exp;
  assert.ok(exp >= due + 3 * 864e5 && exp <= due + 3 * 864e5 + 2 * 36e5, "the file outlives the job by at most the cron slack");
});

test("renew: owner only, open only, pushes the due time and the file's life forward", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const b = await signup(api, "b@student.sfit.ac.in", { name: "Riya", upi: "riya@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const { id } = await postJob(api, a);
  api.db.prepare("UPDATE jobs SET due=? WHERE id=?").run(Date.now() - 2 * 864e5, id); // two days overdue
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/renew`, { method: "POST", token: b })).status, 409, "not someone else's");
  const r = await json(await req(api, api.ctx, `/api/jobs/${id}/renew`, { method: "POST", token: a }));
  assert.equal(r.status, 200, JSON.stringify(r));
  const row = api.db.prepare("SELECT due, created FROM jobs WHERE id=?").get(id);
  assert.ok(Math.abs(row.due - (Date.now() + 864e5)) < 60000, "due again in 24h");
  assert.ok(Math.abs(row.created - Date.now()) < 60000, "counts as reposted, so the 7-day feed window keeps it");
  assert.ok(api.kv.get("f:" + id).exp >= row.due + 3 * 864e5, "the file now lives until the new delete time");
  // a file from before files lived this long may already be gone: say so instead of renewing an empty job
  api.kv.delete("f:" + id);
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/renew`, { method: "POST", token: a })).status, 410);
  // a job in someone's run can't be renewed
  await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: b, body: {} });
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/renew`, { method: "POST", token: a })).status, 409);
});

test("cron: overdue 3 days goes, renewed stays, unpaid printed stays, paid goes with the 35-day sweep", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const b = await signup(api, "b@student.sfit.ac.in", { name: "Riya", upi: "riya@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const day = 864e5, set = (id, sql, ...v) => api.db.prepare(`UPDATE jobs SET ${sql} WHERE id=?`).run(...v, id);
  const has = id => !!api.db.prepare("SELECT 1 FROM jobs WHERE id=?").get(id);

  const old = (await postJob(api, a)).id; set(old, "due=?", Date.now() - 3 * day - 60000);
  const late = (await postJob(api, a)).id; set(late, "due=?", Date.now() - 2 * day);
  const renewed = (await postJob(api, a)).id; set(renewed, "due=?", Date.now() - 4 * day);
  assert.equal((await req(api, api.ctx, `/api/jobs/${renewed}/renew`, { method: "POST", token: a })).status, 200);
  const owed = (await postJob(api, a)).id;
  await req(api, api.ctx, `/api/jobs/${owed}/take`, { method: "POST", token: b, body: {} });
  await req(api, api.ctx, `/api/jobs/${owed}/printed`, { method: "POST", token: b, body: {} });
  set(owed, "due=?,created=?", Date.now() - 10 * day, Date.now() - 40 * day); // past the 35-day row cleanup too
  const paid = (await postJob(api, a)).id, fresh = (await postJob(api, a)).id;
  for (const id of [paid, fresh]) {
    await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: b, body: {} });
    await req(api, api.ctx, `/api/jobs/${id}/printed`, { method: "POST", token: b, body: {} });
    assert.equal((await req(api, api.ctx, `/api/jobs/${id}/paid`, { method: "POST", token: a, body: { mode: "cash" } })).status, 200);
  }
  // 6.17.2 — a settled print keeps its row for 35 days: /api/jobs/:id/paylog authorises through that row, and the
  // trail exists so a dispute outlives the job. A day was shorter than any argument.
  set(paid, "pays=?", JSON.stringify({ ...JSON.parse(api.db.prepare("SELECT pays FROM jobs WHERE id=?").get(paid).pays), _done: Date.now() - 36 * day }));

  await cron(api);
  assert.equal(has(old), false, "3 days overdue and nobody renewed it");
  assert.equal(api.kv.get("f:" + old), undefined, "and its file is gone with it");
  assert.equal(has(late), true, "2 days overdue: still inside the renew window");
  assert.equal(has(renewed), true, "renewed before the cron ran");
  assert.equal(has(owed), true, "printed but unpaid: the runner is still owed");
  assert.equal(has(paid), false, "paid 36 days ago: the row and its pay_log are gone together");
  assert.equal(has(fresh), true, "paid just now: the row stays, because the paylog authorises through it");
  // and the trail is still readable a week later, which is the whole reason pay_log is its own table
  set(fresh, "pays=?", JSON.stringify({ ...JSON.parse(api.db.prepare("SELECT pays FROM jobs WHERE id=?").get(fresh).pays), _done: Date.now() - 7 * day }));
  await cron(api);
  assert.equal(has(fresh), true, "a week-old settlement lost its row, and the paylog with it");
  assert.equal((await req(api, api.ctx, `/api/jobs/${fresh}/paylog`, { token: a })).status, 200, "the owner can no longer read the trail");
});

test("a run collects prints, and Start takes them all under the usual cap", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const b = await signup(api, "b@student.sfit.ac.in", { name: "Riya", upi: "riya@okbank", branch: "COMP", yr: "SE", sec: "A" });

  const r = await json(await req(api, api.ctx, "/api/runs", { method: "POST", token: b, body: { starts: Date.now() + 30 * 60000, note: "Main gate" } }));
  assert.equal(r.status, 200, JSON.stringify(r));

  // a print posted into the run carries the tag, and the feed counts it
  const j = await postJob(api, a, { run: r.id });
  const st = await json(await req(api, api.ctx, "/api/state", { token: a }));
  assert.equal(st.runs.length, 1);
  assert.equal(st.runs[0].n, 1);
  assert.ok(st.runs[0].sum > 0, "the card shows what the run is carrying");
  assert.equal(st.jobs.find(x => x.id === j.id).run, r.id);

  // a run that already started cannot be joined: the print posts alone
  await req(api, api.ctx, `/api/runs/${r.id}/start`, { method: "POST", token: b });
  const late = await postJob(api, a, { name: "late.pdf", run: r.id });
  const st2 = await json(await req(api, api.ctx, "/api/state", { token: a }));
  assert.equal(st2.jobs.find(x => x.id === late.id).run, null, "a started run takes no new prints");

  // only the runner may start it, and starting twice is refused
  const again = await req(api, api.ctx, `/api/runs/${r.id}/start`, { method: "POST", token: a });
  assert.equal(again.status, 403, "not the runner");
  const twice = await req(api, api.ctx, `/api/runs/${r.id}/start`, { method: "POST", token: b });
  assert.equal(twice.status, 409, "already done");

  // Start is the same take as the batch route: the job is now b's, with a lease
  const sb = await json(await req(api, api.ctx, "/api/state", { token: b }));
  const row = api.db.prepare("SELECT status, runner, lease FROM jobs WHERE id=?").get(j.id);
  assert.equal(row.status, "taken");
  assert.equal(row.runner, sb.me.id);
  assert.ok(row.lease > Date.now());
});

/* ---------- batches ---------- */
const prof = (name, batch, extra = {}) => ({ name, upi: name.split(" ")[0].toLowerCase() + "@okbank", branch: "COMP", yr: "SE", sec: "A", batch, ...extra });
async function postFor(api, token, batch) {
  const fd = new FormData();
  fd.append("meta", JSON.stringify({ file: "lab.pdf", pages: 2, dueH: 4, copies: 1, batch }));
  fd.append("file", new Blob([PDF()], { type: "application/pdf" }), "lab.pdf");
  return json(await req(api, api.ctx, "/api/jobs", { method: "POST", token, body: fd, raw: true }));
}

test("a batch-only print is invisible to the other batches everywhere, not just in the feed", { skip }, async () => {
  const api = await load();
  const one = await signup(api, "a@student.sfit.ac.in", prof("Aarav", 1));
  const three = await signup(api, "c@student.sfit.ac.in", prof("Kabir", 3));
  const three2 = await signup(api, "d@student.sfit.ac.in", prof("Sneha", 3));
  const ids = s => s.jobs.map(j => j.id);

  assert.equal((await postFor(api, one, 3)).status, 400, "you can't post to someone else's batch");
  const { id } = await postFor(api, three, 3);
  const all = (await postFor(api, three, null)).id;

  const s1 = await json(await req(api, api.ctx, "/api/state", { token: one }));
  assert.ok(!ids(s1).includes(id), "batch 1 does not see a batch-3 print");
  assert.ok(ids(s1).includes(all), "but does see a whole-class one");
  assert.ok(ids(await json(await req(api, api.ctx, "/api/state", { token: three2 }))).includes(id), "batch 3 does");
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/file`, { token: one })).status, 404, "no preview by id");
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: one, body: {} })).status, 404, "no take by id");
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/wants`, { method: "POST", token: one, body: { n: 1 } })).status, 404, "no +1 by id");
  const batch = await json(await req(api, api.ctx, "/api/jobs/batch", { method: "POST", token: one, body: { act: "take", ids: [id] } }));
  assert.deepEqual(batch.done, [], "nor through the batch route");
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: three2, body: {} })).status, 200, "a batch-mate can take it");
});

// 8.1.6 — a request's events reach the room as one ?many=1 call; each event still names its own audience
const expand = (u, b) => u.includes("many=1") ? JSON.parse(b).map(ev => [u.replace(/\?many=1$/, ev.u ? "?u=" + ev.u.join(",") : ev.b ? "?b=" + ev.b : ""), JSON.stringify(ev)]) : [[u, b]];

test("live updates for a batch-only print go to that batch's sockets only", { skip }, async () => {
  const api = await load(), calls = [];
  api.env.HUB = { idFromName: n => n, get: n => ({ fetch: async (u, o) => { for (const [x] of expand(String(u.url || u), o?.body || "")) calls.push(x); return new Response("ok") } }) };
  const three = await signup(api, "c@student.sfit.ac.in", prof("Kabir", 3));
  await postFor(api, three, 3); await postFor(api, three, null);
  const pings = calls.filter(u => u.includes("/ping"));
  assert.ok(pings.some(u => u.endsWith("/ping?b=3")), "the batch print pings batch 3");
  assert.ok(pings.some(u => u.endsWith("/ping")), "the class print pings everyone");

  // and the Durable Object honours it: only sockets tagged b3 hear a ?b=3 ping
  const { Hub } = await import("../src/worker.js");
  const got = [], sock = tag => ({ tag, send: m => got.push(tag) });
  const socks = [sock("b1"), sock("b3"), sock("b0")];
  const hub = new Hub({ getWebSockets: t => t ? socks.filter(s => s.tag === t) : socks });
  await hub.fetch(new Request("https://h/ping?b=3", { method: "POST", body: "{}" }));
  assert.deepEqual(got, ["b3"]);
  got.length = 0; await hub.fetch(new Request("https://h/ping", { method: "POST", body: "{}" }));
  assert.equal(got.length, 3);
});

test("batch: the first pick is free, and after that it cannot move", { skip }, async () => {
  // 7.29.0 — the batch is set once. It decides which prints land in a feed, so a later move re-files other people's
  // prints under a different batch: a card that says "batch 2" half of batch 2 can no longer see. It used to be
  // one move a month; now it is the class rep's job, like the roll number.
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", prof("Aarav", 2));
  let r = await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: a, body: prof("Aarav", 3) }));
  assert.equal(r.status, 409, "a batch that is set moved on its own: " + JSON.stringify(r));
  assert.match(r.error, /cannot be changed/); assert.equal(r.batch, 2, "and the refusal says which batch it is");
  assert.equal(api.db.prepare("SELECT batch FROM users WHERE email='a@student.sfit.ac.in'").get().batch, 2, "the row moved anyway");
  // a save that does not touch the batch is fine, and so is a rename: the lock is on the batch, not on the profile
  r = await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: a, body: prof("Aarav", 2) }));
  assert.equal(r.status, 200, JSON.stringify(r));
  r = await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: a, body: prof("Aarav Mehta", 2) }));
  assert.equal(r.status, 200, "renaming without changing the batch is fine");
  assert.equal(r.me.name, "Aarav Mehta"); assert.equal(r.me.batch, 2);
  // a promotion moves the class and clears the batch, which is the one thing that may set it again
  api.db.prepare("UPDATE users SET batch=NULL WHERE email='a@student.sfit.ac.in'").run();
  assert.equal((await json(await req(api, api.ctx, "/api/state", { token: a }))).needsBatch, true);
  r = await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: a, body: prof("Aarav Mehta", 1) }));
  assert.equal(r.status, 200, "a student with no batch cannot pick one: " + JSON.stringify(r));
  assert.equal(r.me.batch, 1);

  // an account from before batches: it works without one, and picks once
  api.db.prepare("UPDATE users SET batch=NULL WHERE email='a@student.sfit.ac.in'").run();
  assert.equal((await json(await req(api, api.ctx, "/api/state", { token: a }))).needsBatch, true);
  assert.equal((await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: a, body: prof("Aarav Mehta", undefined) }))).status, 200, "saving UPI never forces a batch");
  assert.equal((await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: a, body: prof("Aarav Mehta", 1) }))).me.batch, 1);

  // the roster can pin a batch: it wins over the student's pick
  api.db.prepare("INSERT INTO roster(email,gid,batch) VALUES('b@student.sfit.ac.in','SE-COMP-A',3)").run();
  const b = await signup(api, "b@student.sfit.ac.in", null);
  assert.equal((await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: b, body: prof("Riya", 1) }))).status, 403);
  assert.equal((await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: b, body: prof("Riya", undefined) }))).me.batch, 3);

  // promotion: the admin moves you to the next year's class in the roster; your batch clears and you pick again
  api.db.prepare("INSERT INTO roster(email,gid) VALUES('a@student.sfit.ac.in','TE-COMP-A')").run();
  r = await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: a, body: prof("Aarav Mehta", undefined, { yr: "TE" }) }));
  assert.equal(r.status, 200, JSON.stringify(r)); assert.equal(r.me.gid, "TE-COMP-A"); assert.equal(r.me.batch, null); assert.equal(r.needsBatch, true);
  assert.equal((await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: a, body: prof("Aarav Mehta", 2, { yr: "TE" }) }))).me.batch, 2);
});

test("no admin in the middle: the request flow is gone, the clocks are the rule", { skip }, async () => {
  const api = await load();
  api.env.ADMINS = "boss@student.sfit.ac.in";
  const a = await signup(api, "a@student.sfit.ac.in", prof("Aarav", 1));
  const boss = await signup(api, "boss@student.sfit.ac.in", prof("Boss", 1));

  // 6.3.3 — both endpoints that existed to route a change through an admin are gone
  assert.equal((await req(api, api.ctx, "/api/profile/change", { method: "POST", token: a, body: { branch: "COMP", yr: "SE", sec: "B", batch: 2 } })).status, 404);
  assert.equal((await req(api, api.ctx, "/api/admin/changes", { token: boss })).status, 404);

  // the name is yours once a month, and the reply says when the next one is
  const first = await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: a, body: prof("Aarav M", 1) }));
  assert.equal(first.status, 200, JSON.stringify(first)); assert.equal(first.me.name, "Aarav M");
  const again = await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: a, body: prof("Aarav Mehta", 1) }));
  assert.equal(again.status, 429, "one name a month"); assert.ok(again.nameAt > Date.now() + 29 * 864e5);
  const p = await json(await req(api, api.ctx, "/api/profile", { token: a }));
  assert.ok(p.nameAt > Date.now() + 29 * 864e5, "the profile says when the name opens again");
  assert.equal(p.change, undefined, "nothing is pending, because nothing is asked");
});

test("a worker deployed before the migration still saves a profile", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", prof("Aarav", 1));
  // the five columns 6.3.3 added, taken away again: this is the database the worker meets on the first deploy
  for (const c of ["pfp", "pfp_at", "hide", "name_at", "batch_at"]) api.db.prepare(`ALTER TABLE users DROP COLUMN ${c}`).run();
  const r = await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: a, body: prof("Aarav Mehta", 1) }));
  assert.equal(r.status, 200, "a profile save must not 500 because the migration has not run: " + JSON.stringify(r));
  assert.equal(r.me.name, "Aarav Mehta"); assert.equal(r.me.batch, 1);
  // the state still builds, with no picture map and nothing hidden
  const st = await json(await req(api, api.ctx, "/api/state", { token: a }));
  assert.equal(st.status, 200); assert.deepEqual(st.pfps, {});
  // and the two new writes say what is wrong instead of throwing
  const pic = await json(await req(api, api.ctx, "/api/pfp", { method: "POST", token: a, body: { pfp: "data:image/jpeg;base64,AAAA" } }));
  assert.equal(pic.status, 503); assert.match(pic.error, /migration/);
  const hid = await json(await req(api, api.ctx, "/api/hide", { method: "POST", token: a, body: { id: "nope" } }));
  assert.equal(hid.status, 503);
});

test("a picture you can change whenever, and a print you can throw out of your own window", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", prof("Aarav", 1));
  const b = await signup(api, "b@student.sfit.ac.in", prof("Riya", 1));

  // 6.3.3 — the picture is a data URL, capped, and served back as bytes so an <img> can use it
  const px = "data:image/jpeg;base64," + Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString("base64");
  let r = await json(await req(api, api.ctx, "/api/pfp", { method: "POST", token: a, body: { pfp: "not an image" } }));
  assert.equal(r.status, 400, "only an image");
  r = await json(await req(api, api.ctx, "/api/pfp", { method: "POST", token: a, body: { pfp: "data:image/jpeg;base64," + "A".repeat(70000) } }));
  assert.equal(r.status, 413, "a picture that big is not an avatar");
  r = await json(await req(api, api.ctx, "/api/pfp", { method: "POST", token: a, body: { pfp: px } }));
  assert.equal(r.status, 200, JSON.stringify(r)); assert.ok(r.pfpAt > 0);

  const me = (await json(await req(api, api.ctx, "/api/state", { token: b })));
  assert.ok(me.pfps[Object.keys(me.pfps)[0]] > 0, "the class sees who has one, and which version");
  const img = await req(api, api.ctx, `/api/pfp/${(await json(await req(api, api.ctx, "/api/state", { token: a }))).me.id}`);
  assert.equal(img.status, 200, "the image is served without a token, because an <img> cannot send one");
  assert.equal(img.headers.get("content-type"), "image/jpeg");
  assert.equal(new Uint8Array(await img.arrayBuffer()).length, 4);
  // changing it again is allowed any time: there is no month on a picture
  r = await json(await req(api, api.ctx, "/api/pfp", { method: "POST", token: a, body: { pfp: px } }));
  assert.equal(r.status, 200);
  // and it can be taken down
  r = await json(await req(api, api.ctx, "/api/pfp", { method: "POST", token: a, body: { pfp: null } }));
  assert.equal(r.pfpAt, 0);
  assert.equal((await req(api, api.ctx, `/api/pfp/${(await json(await req(api, api.ctx, "/api/state", { token: a }))).me.id}`)).status, 404);

  // "delete for me": the row leaves MY state and nobody else's
  const { id } = await postJob(api, a, { pages: 2 });
  assert.ok((await json(await req(api, api.ctx, "/api/state", { token: b }))).jobs.some(j => j.id === id), "Riya still has it");
  assert.equal((await json(await req(api, api.ctx, "/api/hide", { method: "POST", token: b, body: { id } }))).status, 200);
  assert.equal((await json(await req(api, api.ctx, "/api/state", { token: b }))).jobs.some(j => j.id === id), false, "gone from Riya's window");
  assert.ok((await json(await req(api, api.ctx, "/api/state", { token: a }))).jobs.some(j => j.id === id), "and still in Aarav's");
  // undo, so a mis-tap is not permanent
  await req(api, api.ctx, "/api/hide", { method: "POST", token: b, body: { id, on: false } });
  assert.ok((await json(await req(api, api.ctx, "/api/state", { token: b }))).jobs.some(j => j.id === id), "un-hiding brings it back");
});

test("profile: your own numbers", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", prof("Aarav", 1));
  const b = await signup(api, "b@student.sfit.ac.in", prof("Riya", 1));
  const { id } = await postJob(api, a, { pages: 5 });
  await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: b, body: {} });
  await req(api, api.ctx, `/api/jobs/${id}/printed`, { method: "POST", token: b, body: {} });
  await req(api, api.ctx, `/api/jobs/${id}/paid`, { method: "POST", token: a, body: { mode: "cash" } });
  const pa = await json(await req(api, api.ctx, "/api/profile", { token: a })), pb = await json(await req(api, api.ctx, "/api/profile", { token: b }));
  assert.equal(pa.stats.posted, 1); assert.equal(pa.stats.spent, 3 * 5, "5 pages two side = 3 sheets x Rs 5");
  assert.equal(pb.stats.carried, 1); assert.equal(pb.stats.pagesCarried, 5); assert.equal(pb.stats.collected, 15);
  assert.equal(pa.change, undefined, "no request flow, so nothing is pending");
  // 6.3.3 — the reply carries the two clocks instead of a request window; never changed means long past
  assert.ok(pa.nameAt <= Date.now() + 1000); assert.ok(pa.batchAt <= Date.now() + 1000);
});

test("a sign-up without a batch still works, and is asked for one", { skip }, async () => {
  const api = await load();
  known(api, "n@student.sfit.ac.in");
  const o = await json(await req(api, api.ctx, "/api/otp", { method: "POST", body: { email: "n@student.sfit.ac.in" } }));
  const v = await json(await req(api, api.ctx, "/api/verify", { method: "POST", body: { email: "n@student.sfit.ac.in", code: o.dev_code } }));
  assert.equal(v.needsBatch, true);
  const p = await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: v.token, body: { name: "Neha", upi: "neha@okbank", branch: "COMP", yr: "SE", sec: "A" } }));
  assert.equal(p.status, 200, "an old frontend that doesn't send batch can still sign people up");
  assert.equal(p.needsBatch, true);
});

test("To-Do through the worker: CORS on every reply, and each room is private", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "aarav@student.sfit.ac.in", { name: "Aarav Mehta", upi: "aarav@okbank", branch: "EXTC", yr: "TE", sec: "B" });
  const b = await signup(api, "riya@student.sfit.ac.in", { name: "Riya Shah", upi: "riya@okhdfc", branch: "EXTC", yr: "TE", sec: "B" });
  const put = await req(api, api.ctx, "/api/todo/items", { method: "POST", token: a, body: { id: "task0001aa", kind: "task", title: "Lab journal" } });
  assert.equal(put.status, 200);
  assert.equal(put.headers.get("access-control-allow-origin"), "https://printloop.pages.dev");
  const ra = await json(await req(api, api.ctx, "/api/todo", { token: a }));
  assert.deepEqual(ra.items.map(i => i.title), ["Lab journal"]);
  const rb = await json(await req(api, api.ctx, "/api/todo", { token: b }));
  assert.equal(rb.items.length, 0);
  // B can neither overwrite nor delete A's task by guessing its id
  assert.equal((await req(api, api.ctx, "/api/todo/items", { method: "POST", token: b, body: { id: "task0001aa", kind: "task", title: "mine now" } })).status, 409);
  await req(api, api.ctx, "/api/todo/items/task0001aa", { method: "DELETE", token: b });
  assert.equal((await json(await req(api, api.ctx, "/api/todo", { token: a }))).items[0].title, "Lab journal");
  assert.equal((await req(api, api.ctx, "/api/todo")).status, 401);
});

test("cron: finished To-Do items and old reminders go after 30 days, open tasks stay", { skip }, async () => {
  const api = await load(), old = Date.now() - 31 * 864e5;
  const add = (id, kind, done, due, updated) => api.db.prepare("INSERT INTO todo_items(id,uid,kind,title,due,done,updated) VALUES(?,?,?,?,?,?,?)").run(id, "u", kind, id, due, done, updated);
  add("olddone", "task", 1, null, old); add("newdone", "task", 1, null, Date.now()); add("oldopen", "task", 0, old, old); add("oldrem", "reminder", 0, old, old);
  await api.default.scheduled({ cron: "17 * * * *" }, api.env, { waitUntil: p => p });
  await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(api.db.prepare("SELECT id FROM todo_items ORDER BY id").all().map(r => r.id), ["newdone", "oldopen"]);
});

test("seen: a classmate's screen marks the print, only the owner gets the list, a stranger's report records nothing", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "sa@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "EXTC", yr: "TE", sec: "B" });
  const b = await signup(api, "sb@student.sfit.ac.in", { name: "Riya", upi: "riya@okhdfc", branch: "EXTC", yr: "TE", sec: "B" });
  const c = await signup(api, "sc@student.sfit.ac.in", { name: "Kabir", upi: "kabir@okaxis", branch: "COMP", yr: "SE", sec: "A" }); // another class
  const j = await postJob(api, a);
  assert.equal(j.status, 200, JSON.stringify(j));
  const id = j.job?.id || j.id;
  const mine = async () => (await json(await req(api, api.ctx, "/api/state", { token: a }))).jobs.find(x => x.id === id);
  assert.deepEqual((await mine()).seen, []);
  // the owner's own screen and a student of another class do not count
  for (const t of [a, c]) await req(api, api.ctx, "/api/seen", { method: "POST", token: t, body: { ids: [id] } });
  assert.deepEqual((await mine()).seen, []);
  await req(api, api.ctx, "/api/seen", { method: "POST", token: b, body: { ids: [id, id, "nope"] } });
  await req(api, api.ctx, "/api/seen", { method: "POST", token: b, body: { ids: [id] } }); // twice is still once
  assert.equal((await mine()).seen.length, 1);
  const l = await json(await req(api, api.ctx, `/api/jobs/${id}/seen`, { token: a }));
  assert.deepEqual(l.seen.map(r => r.name), ["Riya"]);
  assert.deepEqual(l.not, []);
  // nobody else learns who looked, and a classmate's state carries no list
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/seen`, { token: b })).status, 404);
  assert.equal((await json(await req(api, api.ctx, "/api/state", { token: b }))).jobs.find(x => x.id === id).seen, undefined);
});

test("a print can be edited for ten minutes, and only by its owner", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const b = await signup(api, "b@student.sfit.ac.in", { name: "Riya", upi: "riya@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const { id } = await postJob(api, a, { pages: 4 });

  // a classmate cannot rewrite someone else's print
  const steal = await editReq(api, b, id, { pages: 9 });
  assert.equal(steal.status, 403, JSON.stringify(steal));

  // the owner can, and the reply prices it: 6 pages two side = 3 sheets x Rs 5 = 15, times two copies
  const r = await editReq(api, a, id, { pages: 6, copies: 2 });
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal(r.cost, 30);
  const st = await json(await req(api, api.ctx, "/api/state", { token: a }));
  const j = st.jobs.find(x => x.id === id);
  assert.equal(j.pages, 6);
  assert.equal(j.copies, 2);
  assert.ok(j.edited > Date.now() - 60000, "the row carries the time it was corrected");
});

test("an edit is refused once a runner has it, and after the ten minutes", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const b = await signup(api, "b@student.sfit.ac.in", { name: "Riya", upi: "riya@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const { id } = await postJob(api, a, { pages: 4 });

  // a runner standing at the xerox must not have the file change under them
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: b, body: {} })).status, 200);
  const taken = await editReq(api, a, id, { pages: 6 });
  assert.equal(taken.status, 409, JSON.stringify(taken));
  assert.match(taken.error, /already took/);

  // and the window is the server's clock, not the phone's
  const { id: id2 } = await postJob(api, a, { pages: 4 });
  api.db.prepare("UPDATE jobs SET created=? WHERE id=?").run(Date.now() - 11 * 60000, id2);
  const late = await editReq(api, a, id2, { pages: 6 });
  assert.equal(late.status, 409, JSON.stringify(late));
  assert.match(late.error, /10 minutes/);

  // an edit is a new price, so it cannot be used to walk a print past what a runner may front: 82 pages two
  // side = 41 sheets x Rs 5 = Rs 205
  const { id: id3 } = await postJob(api, a, { pages: 4 });
  const over = await editReq(api, a, id3, { pages: 82 });
  assert.equal(over.status, 400, JSON.stringify(over));
  assert.match(over.error, /200/);
});

test("an edit can replace the file itself, in place", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const { id } = await postJob(api, a, { name: "old.pdf", pages: 1 });
  const before = Buffer.from(await (await req(api, api.ctx, `/api/jobs/${id}/file`, { token: a })).arrayBuffer()).toString();

  const next = new TextEncoder().encode("%PDF-1.4\nsecond version\n%%EOF");
  const r = await editReq(api, a, id, { name: "new.pdf", pages: 2, bytes: next });
  assert.equal(r.status, 200, JSON.stringify(r));

  const after = Buffer.from(await (await req(api, api.ctx, `/api/jobs/${id}/file`, { token: a })).arrayBuffer()).toString();
  assert.notEqual(after, before, "the bytes behind the same key changed");
  assert.equal(after, Buffer.from(next).toString());
  const st = await json(await req(api, api.ctx, "/api/state", { token: a }));
  const j = st.jobs.find(x => x.id === id);
  assert.equal(j.file, "new.pdf");
  assert.equal(j.hasfile, true, "a replacement keeps the print printable");
});

test("a private print is only ever its owner's", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const b = await signup(api, "b@student.sfit.ac.in", { name: "Riya", upi: "riya@okbank", branch: "COMP", yr: "SE", sec: "A" });

  const made = await postJob(api, a, { name: "mine.pdf", pages: 4, vis: "self" });
  assert.equal(made.status, 200, JSON.stringify(made));
  assert.ok(made.id, "the create route answers with an id");

  // the owner sees it, and the row says why nobody else will
  const sa = await json(await req(api, api.ctx, "/api/state", { token: a }));
  assert.equal(sa.jobs.find(j => j.id === made.id).vis, "self");

  // nobody else does: not the feed, not the file, not the claim
  const sb = await json(await req(api, api.ctx, "/api/state", { token: b }));
  assert.ok(!sb.jobs.find(j => j.id === made.id), "a private print is not in another student's feed");
  assert.equal((await req(api, api.ctx, `/api/jobs/${made.id}/file`, { token: b })).status, 404, "nor is its file");
  assert.equal((await req(api, api.ctx, `/api/jobs/${made.id}/take`, { method: "POST", token: b, body: {} })).status, 404, "nor can it be claimed");
  assert.equal((await json(await req(api, api.ctx, `/api/jobs/${made.id}/seen`, { token: b }))).status, 404, "nor its seen list");

  // and it works normally for its owner: carry it, print it, it settles itself because nobody owes anybody
  assert.equal((await req(api, api.ctx, `/api/jobs/${made.id}/take`, { method: "POST", token: a, body: {} })).status, 200);
  assert.equal((await req(api, api.ctx, `/api/jobs/${made.id}/printed`, { method: "POST", token: a, body: {} })).status, 200);
  const row = api.db.prepare("SELECT status,amt FROM jobs WHERE id=?").get(made.id);
  assert.equal(row.status, "paid");
  assert.equal(row.amt, 0, "nothing changes hands on your own print");
});

test("a private print rides no run and takes no batch", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const { id: rid } = await json(await req(api, api.ctx, "/api/runs", { method: "POST", token: a, body: { starts: Date.now() + 30 * 60000, note: "" } }));
  assert.ok(rid, "the run was announced");

  // a runner who cannot see a print cannot carry it, so a private one never joins a shared run
  const { id } = await postJob(api, a, { name: "solo.pdf", vis: "self", run: rid });
  const row = api.db.prepare("SELECT run_id,batch,vis FROM jobs WHERE id=?").get(id);
  assert.equal(row.vis, "self");
  assert.equal(row.run_id, null, "it did not join the run");
  assert.equal(row.batch, null, "and it has no batch: private is its own axis");

  // the run's own totals do not count it, because it is not in the run
  const st = await json(await req(api, api.ctx, "/api/state", { token: a }));
  assert.equal(st.runs.find(r => r.id === rid).n, 0);
});

test("the preflight allows every method the app actually uses", { skip }, async () => {
  // PATCH was missing from this list for a whole release: the browser refused the edit before it left the
  // phone, fetch rejected, and the sheet said "No connection" on a perfectly good network.
  const api = await load();
  const r = await req(api, api.ctx, "/api/jobs/abc", { method: "OPTIONS" });
  assert.equal(r.status, 204);
  const allow = r.headers.get("access-control-allow-methods") || "";
  for (const m of ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) assert.ok(allow.includes(m), `${m} is missing from the preflight`);
  assert.match(r.headers.get("access-control-allow-headers") || "", /authorization/i);
});

test("a private print is not counted in the leaderboard either", { skip }, async () => {
  // vis=self promises the class never learns the print exists. A count is still a leak, so the leaderboard
  // leaves it out — that is the difference between "hidden" and "hidden except the tally".
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  await postJob(api, a, { name: "public.pdf", pages: 4 });
  await postJob(api, a, { name: "private.pdf", pages: 4, vis: "self" });
  const lb = await json(await req(api, api.ctx, "/api/leaderboard", { token: a }));
  const me = lb.rows.find(r => r.name === "Aarav");
  assert.equal(me.sent, 1, "only the public print is counted");
  assert.equal(me.sentPages, 4);
});

// a PDF with n real page objects, enough for pdfPages() to count
const pdfOf = n => new TextEncoder().encode("%PDF-1.4\n" + Array.from({ length: n }, (_, i) => `${i + 3} 0 obj << /Type /Page >> endobj\n`).join(""));

test("an edit cannot price a PDF below the pages it holds", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", prof("Aarav", 1));
  const { id } = await postJob(api, a, { pages: 12, bytes: pdfOf(12) });
  // only the numbers change: the stored file still holds 12 pages
  let r = await editReq(api, a, id, { pages: 1 });
  assert.equal(r.status, 200, JSON.stringify(r));
  let st = await json(await req(api, api.ctx, "/api/state", { token: a }));
  assert.equal(st.jobs.find(x => x.id === id).pages, 12);
  // a new file is counted the same way
  r = await editReq(api, a, id, { pages: 1, bytes: pdfOf(20) });
  assert.equal(r.status, 200, JSON.stringify(r));
  st = await json(await req(api, api.ctx, "/api/state", { token: a }));
  assert.equal(st.jobs.find(x => x.id === id).pages, 20);
});

test("live news of a private print reaches only its owner's and runner's sockets", { skip }, async () => {
  const api = await load(), calls = [];
  api.env.HUB = { idFromName: n => n, get: n => ({ fetch: async (u, o) => { calls.push(...expand(String(u.url || u), o?.body || "")); return new Response("ok") } }) };
  const a = await signup(api, "a@student.sfit.ac.in", prof("Aarav", 1));
  const { id } = await postJob(api, a, { name: "secret.pdf", vis: "self" });
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: a, body: {} })).status, 200);
  const hits = calls.filter(([u, b]) => u.includes("/ping") && b.includes("secret.pdf"));
  assert.ok(hits.length, "the take is announced");
  for (const [u] of hits) assert.match(u, /\/ping\?u=/, "and only to named users: " + u);

  const { Hub } = await import("../src/worker.js");
  const got = [], sock = tag => ({ tag, send: () => got.push(tag) });
  const socks = [sock("ua"), sock("ub"), sock("b1")];
  const hub = new Hub({ getWebSockets: t => t ? socks.filter(s => s.tag === t) : socks });
  await hub.fetch(new Request("https://h/ping?u=a", { method: "POST", body: "{}" }));
  assert.deepEqual(got, ["ua"]);
});

// A printed print is between the people it concerns. The class chat used to keep every printed print on
// every phone long after nobody but the owner, the runner and the people who asked for a copy could act
// on it. The state route withholds it from everyone else.
test("a printed print leaves the feed of everyone who is not part of it", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "owner@student.sfit.ac.in", prof("Owner", 1));
  const b = await signup(api, "runner@student.sfit.ac.in", prof("Runner", 1));
  const c = await signup(api, "receiver@student.sfit.ac.in", prof("Receiver", 1));
  const d = await signup(api, "stranger@student.sfit.ac.in", prof("Stranger", 1));
  const id = (await postJob(api, a)).id;
  assert.ok(id, "no job was created");

  const ids = async tok => (await json(await req(api, api.ctx, "/api/state", { token: tok }))).jobs.map(j => j.id);

  // while it is open, it is in the class chat for everyone
  for (const tok of [a, b, c, d]) assert.ok((await ids(tok)).includes(id), "an open print is missing from the class chat");

  // the receiver asks for a copy and the runner takes it — still everyone's business
  api.db.prepare("UPDATE jobs SET wants=? WHERE id=?").run(JSON.stringify({ "receiver-id": 1 }), id);
  api.db.prepare("UPDATE jobs SET runner=?, status='taken' WHERE id=?").run("runner-id", id);
  for (const tok of [a, b, c, d]) assert.ok((await ids(tok)).includes(id), "a taken print left the class chat");

  // printed: only the three people it concerns keep it
  api.db.prepare("UPDATE jobs SET status='printed' WHERE id=?").run(id);
  for (const [who, tok] of [["owner", a], ["runner", b], ["receiver", c]]) {
    assert.ok((await ids(tok)).includes(id), `the printed print left the ${who}'s feed`);
  }
  assert.ok(!(await ids(d)).includes(id), "a printed print is still in a stranger's feed");
});

test("the hourly sweep trims pay_log at a year, and keeps a fresh claim", { skip }, async () => {
  // 7.25.0 — pay_log is the one table the job sweeps must not touch, and "must not be swept" had become "is never
  // trimmed". A year is longer than any argument over a Rs 200 print.
  const api = await load(), a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const { id } = await postJob(api, a, { pages: 4 });
  const ins = api.db.prepare("INSERT INTO pay_log(jid,uid,act,amt,mode,ts) VALUES(?,?,?,?,?,?)");
  ins.run(id, "a-id", "paid", 10, "upi", Date.now() - 400 * 864e5);   // over a year
  ins.run(id, "a-id", "paid", 10, "upi", Date.now() - 30 * 864e5);     // a month old
  const waits = [];
  await api.default.scheduled({ cron: "17 * * * *" }, api.env, { waitUntil: p => waits.push(p) });
  await Promise.allSettled(waits);
  const ts = api.db.prepare("SELECT ts FROM pay_log WHERE jid=? ORDER BY ts").all(id).map(r => r.ts);
  assert.equal(ts.length, 1, "a year-old payment claim should be trimmed, and a month-old one kept");
  assert.ok(Date.now() - ts[0] < 60 * 864e5, "the row that survived is the wrong one");
});

test("the profile record is bounded, and stays a lifetime number", { skip }, async () => {
  // 7.25.0 — /api/profile read every row you had ever owned or carried, with no LIMIT. It is bounded now (2000,
  // the same bound /api/leaderboard uses) rather than windowed: the card says "Your record", and a window would
  // silently change what that number means.
  const api = await load(), a = await signup(api, "a@student.sfit.ac.in", { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" });
  const ins = api.db.prepare("INSERT INTO jobs(id,gid,owner,file,pages,due,colour,two,copies,note,status,hasfile,created,batch) VALUES(?,?,?,'n.pdf',1,?,0,0,1,'','paid',0,?,1)");
  const gid = api.db.prepare("SELECT gid FROM users WHERE email=?").get("a@student.sfit.ac.in").gid;
  for (let i = 0; i < 2005; i++) ins.run("p" + i, gid, "a-id", Date.now(), Date.now() - i);
  const p = await json(await req(api, api.ctx, "/api/profile", { token: a }));
  assert.equal(p.status, 200);
  assert.equal(p.stats.posted, 2000, "the read is bounded at 2000 rows");
});
