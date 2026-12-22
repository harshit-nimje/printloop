// The December audit: each test here failed before its fix.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hasSqlite, makeEnv, req, json, PDF } from "./harness.mjs";
import { countPages } from "../src/pdf.js";
import { sweep } from "../src/cron.js";
import { sweepJobs } from "../src/tally.js";
import { runDueRules } from "../src/todo.js";

const skip = hasSqlite ? false : "run `npm i -D better-sqlite3` to test the backend";
const src = f => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const load = async () => { const w = await import("../src/worker.js"); const e = makeEnv(); return { default: w.default, ...e } };
async function signIn(api, name) {
  const email = name + "@student.sfit.ac.in";
  api.db.prepare("INSERT OR IGNORE INTO users(id,email,created) VALUES(?,?,0)").run(name, email);
  const o = await json(await req(api, api.ctx, "/api/otp", { method: "POST", body: { email } }));
  const v = await json(await req(api, api.ctx, "/api/verify", { method: "POST", body: { email, code: o.dev_code } }));
  const p = await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: v.token, body: { batch: 1, name, upi: "student@okbank", branch: "COMP", yr: "TE", sec: "A" } }));
  assert.equal(p.status, 200, JSON.stringify(p));
  return v.token;
}
const form = (meta, bytes = PDF()) => {
  const f = new FormData();
  f.append("meta", JSON.stringify(meta));
  if (bytes) f.append("file", new File([bytes], "notes.pdf", { type: "application/pdf" }));
  return f;
};
const post = async (api, token, meta = {}) => json(await req(api, api.ctx, "/api/jobs", { method: "POST", token, raw: true, body: form({ file: "notes.pdf", pages: 1, copies: 1, ...meta }) }));
const act = async (api, token, id, a, body = {}) => json(await req(api, api.ctx, `/api/jobs/${id}/${a}`, { method: "POST", token, body }));
const row = (api, id) => ({ ...api.db.prepare("SELECT * FROM jobs WHERE id=?").get(id) });

test("the hourly sweep clears more rows than D1 takes parameters", { skip }, async () => {
  const { env, db } = makeEnv();
  const ins = db.prepare("INSERT INTO jobs(id,gid,owner,file,pages,copies,status,created) VALUES(?,'g','o','f.pdf',1,1,'paid',0)");
  for (let i = 0; i < 150; i++) ins.run("j" + i);
  assert.equal(await sweepJobs(env, "status='paid'", []), 150);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM jobs").get().n, 0);
});

test("the desk board opens with more than 100 UPI references on it", { skip }, async () => {
  const api = await load(); api.env.DESK_PIN = "a-long-desk-pin";
  const ins = api.db.prepare("INSERT INTO jobs(id,gid,owner,file,pages,copies,status,created,shop,utr) VALUES(?,'g','o','f.pdf',1,1,'open',?,'paid',?)");
  for (let i = 0; i < 120; i++) ins.run("j" + i, Date.now(), "ref" + (i === 1 ? 0 : i));
  const { token } = await json(await req(api, api.ctx, "/api/desk/login", { method: "POST", body: { pin: "a-long-desk-pin" } }));
  const b = await json(await req(api, api.ctx, "/api/desk/board", { token }));
  assert.equal(b.status, 200, JSON.stringify(b).slice(0, 200));
  assert.equal(b.groups.flatMap(g => g.orders).filter(o => o.dup).length, 2, "the shared reference is flagged on both rows");
});

test("a run with more than 100 prints attached still starts", { skip }, async () => {
  const api = await load(), t = await signIn(api, "runner");
  const now = Date.now();
  api.db.prepare("INSERT INTO runs(id,gid,runner,starts,status,created) VALUES('r1','TE-COMP-A','runner',?,'open',?)").run(now + 6e5, now);
  const ins = api.db.prepare("INSERT INTO jobs(id,gid,owner,file,pages,copies,status,created,due,run_id) VALUES(?,'TE-COMP-A','o','f.pdf',1,1,'open',?,?,'r1')");
  for (let i = 0; i < 110; i++) ins.run("j" + i, now, now + 9e6);
  const r = await json(await req(api, api.ctx, "/api/runs/r1/start", { method: "POST", token: t }));
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal(r.done.length, 66, "Rs 3 a print, Rs 200 cap");
});

test("an expired claim still names the runner who lost it", { skip }, async () => {
  const { env, db } = makeEnv(), urls = [], bodies = [];
  env.HUB.get = () => ({ fetch: async (u, o) => { urls.push(String(u)); bodies.push(JSON.parse(o.body)); return new Response("ok") } });
  db.prepare("INSERT INTO jobs(id,gid,owner,runner,file,status,lease,vis,created) VALUES('a','g','own','run','f.pdf','taken',1,'self',0)").run();
  assert.equal(await sweep(env, Date.now(), { waitUntil() { } }), 1);
  assert.equal(bodies[0].runner, "run"); assert.equal(bodies[0].actor, "run");
  assert.match(urls[0], /u=own,run/, "a private print's runner was not told");
});

test("confirming one classmate's payment does not confirm another's", { skip }, async () => {
  const api = await load(), own = await signIn(api, "owner"), mate = await signIn(api, "mate"), run = await signIn(api, "runner");
  const { id } = await post(api, own);
  await act(api, mate, id, "wants", { n: 1 });
  await act(api, run, id, "take"); await act(api, run, id, "printed");
  await act(api, own, id, "paid"); await act(api, mate, id, "paid");
  assert.equal((await act(api, run, id, "received", { u: "__proto__" })).status, 409);
  assert.equal(({}).r, undefined, "a request body reached Object.prototype");
  assert.equal((await act(api, run, id, "received", { u: "owner" })).status, 200);
  const p = JSON.parse(row(api, id).pays);
  assert.ok(p.owner.r); assert.equal(p.mate.r, undefined, "a payment nobody confirmed was settled");
  assert.match(src("pages/ledger.js"), /json: \{ u \}/, "the ledger does not say whose payment landed");
});

test("nobody can add a copy to a cart order: each payer would be billed the whole cart", { skip }, async () => {
  const api = await load(), own = await signIn(api, "owner"), mate = await signIn(api, "mate");
  const o = await json(await req(api, api.ctx, "/api/jobs", { method: "POST", token: own, raw: true, body: form({ kind: "order", items: [{ id: "pen-blue", qty: 2 }] }, null) }));
  assert.equal((await act(api, mate, o.id, "wants", { n: 1 })).status, 409);
  assert.equal((await act(api, own, o.id, "copies", { n: 5 })).status, 409);
});

test("a cart cannot be edited into a print at the cart's price", { skip }, async () => {
  const api = await load(), t = await signIn(api, "owner");
  const o = await json(await req(api, api.ctx, "/api/jobs", { method: "POST", token: t, raw: true, body: form({ kind: "order", items: [{ id: "pen-blue", qty: 1 }] }, null) }));
  assert.equal(o.status, 200, JSON.stringify(o));
  const r = await json(await req(api, api.ctx, "/api/jobs/" + o.id, { method: "PATCH", token: t, raw: true, body: form({ file: "notes.pdf", pages: 60 }) }));
  assert.equal(r.status, 409, JSON.stringify(r)); assert.equal(row(api, o.id).hasfile, 0);
});

test("an edit that was uploading while the print went to the shop does not land", { skip }, async () => {
  const api = await load(), t = await signIn(api, "owner"), { id } = await post(api, t);
  const real = api.env.DB.prepare;
  api.env.DB.prepare = sql => { if (/^UPDATE jobs SET file=/.test(sql)) api.db.prepare("UPDATE jobs SET shop='paid' WHERE id=?").run(id); return real(sql) };
  const r = await json(await req(api, api.ctx, "/api/jobs/" + id, { method: "PATCH", token: t, raw: true, body: form({ pages: 30 }) }));
  assert.equal(r.status, 409); assert.equal(row(api, id).pages, 1, "a paid print grew 29 pages");
});

test("a +1 or a copies change racing the shop does not land on a paid order", { skip }, async () => {
  const api = await load(), own = await signIn(api, "owner"), mate = await signIn(api, "mate"), { id } = await post(api, own);
  const real = api.env.DB.prepare;
  api.env.DB.prepare = sql => { if (/^UPDATE jobs SET (copies|wants)=/.test(sql)) api.db.prepare("UPDATE jobs SET shop='paid' WHERE id=?").run(id); return real(sql) };
  assert.equal((await act(api, own, id, "copies", { n: 5 })).status, 409);
  api.db.prepare("UPDATE jobs SET shop='' WHERE id=?").run(id);
  assert.equal((await act(api, mate, id, "wants", { n: 1 })).status, 409);
  assert.equal(row(api, id).copies, 1); assert.equal(row(api, id).wants, "{}");
});

test("a later deadline takes the stored file with it", { skip }, async () => {
  const api = await load(), t = await signIn(api, "owner"), { id } = await post(api, t, { dueH: 0.5 });
  const r = await json(await req(api, api.ctx, "/api/jobs/" + id, { method: "PATCH", token: t, body: { dueH: 72 } }));
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.ok(api.kv.get("f:" + id).exp > row(api, id).due + 3 * 864e5, "the file expires before the print does");
});

test("a PDF whose pages the server cannot see is not called verified", () => {
  assert.equal(countPages(PDF().buffer, "application/pdf"), null);
});

test("a spent guess budget also stops the right guess", { skip }, async () => {
  const api = await load(), t = await signIn(api, "owner"), h = { "cf-connecting-ip": "9.9.9.9" }, now = Date.now();
  const share = await json(await req(api, api.ctx, "/api/share", { method: "POST", token: t }));
  const pair = await json(await req(api, api.ctx, "/api/pair", { method: "POST" }));
  const ins = api.db.prepare("INSERT INTO rl(k,ts) VALUES(?,?)");
  for (let i = 0; i < 120; i++) ins.run("shq:9.9.9.9", now);
  for (let i = 0; i < 60; i++) ins.run("wsdi:9.9.9.9", now);
  assert.equal((await req(api, api.ctx, "/api/share?code=" + share.code, { headers: h })).status, 429);
  assert.equal((await req(api, api.ctx, `/ws/d?code=${pair.code}&role=pc`, { headers: h })).status, 429);
});

test("asking for codes does not reveal which addresses are registered", { skip }, async () => {
  const api = await load();
  api.db.prepare("INSERT INTO users(id,email,created) VALUES('k','known@student.sfit.ac.in',0)").run();
  const ask = async e => { const s = []; for (let i = 0; i < 4; i++) s.push((await req(api, api.ctx, "/api/otp", { method: "POST", body: { email: e } })).status); return s };
  assert.deepEqual(await ask("nobody@student.sfit.ac.in"), await ask("known@student.sfit.ac.in"));
});

test("a push endpoint must be a public host name", { skip }, async () => {
  const api = await load(), t = await signIn(api, "owner");
  api.env.VAPID_PUBLIC = "x"; api.env.VAPID_PRIVATE = "y";
  const sub = async endpoint => (await req(api, api.ctx, "/api/push/sub", { method: "POST", token: t, body: { endpoint, keys: { p256dh: "a", auth: "b" } } })).status;
  for (const bad of ["https://127.0.0.1/x", "https://localhost/x", "https://[::1]/x", "https://a@10.0.0.1/x"]) assert.equal(await sub(bad), 400, bad);
  assert.equal(await sub("https://fcm.googleapis.com/fcm/send/abc"), 200);
});

test("bad bodies are a 400, and a hide id is an id", { skip }, async () => {
  const api = await load(), t = await signIn(api, "owner");
  assert.equal((await req(api, api.ctx, "/api/jobs", { method: "POST", token: t, body: { a: 1 } })).status, 400);
  assert.equal((await req(api, api.ctx, "/api/jobs", { method: "POST", token: t, raw: true, body: form({ kind: "order", items: [null] }, null) })).status, 400);
  assert.equal((await req(api, api.ctx, "/api/hide", { method: "POST", token: t, body: { id: "x".repeat(5000) } })).status, 400);
});

test("one automation that throws does not stop the ones behind it", { skip }, async () => {
  const { env, db } = makeEnv();
  db.prepare("INSERT INTO users(id,email,created) VALUES('u','u@student.sfit.ac.in',0)").run();
  const ins = db.prepare("INSERT INTO todo_items(id,uid,kind,due,done,meta) VALUES(?,'u','rule',?,0,?)");
  ins.run("bad-rule", 1, "{not json"); ins.run("good-rule", 2, JSON.stringify({ on: 0, state: "wait" }));
  await runDueRules(env);
  assert.equal(db.prepare("SELECT done FROM todo_items WHERE id='good-rule'").get().done, 1);
});

test("undo leaves a finished self-carried print alone: its file is already deleted", { skip }, async () => {
  const api = await load(); api.env.DESK_PIN = "a-long-desk-pin";
  api.db.prepare("INSERT INTO jobs(id,gid,owner,runner,file,pages,copies,status,created,shop,pays,hasfile) VALUES('done1','g','o','o','f.pdf',1,1,'paid',0,'collected','{\"_done\":5}',0)").run();
  const { token } = await json(await req(api, api.ctx, "/api/desk/login", { method: "POST", body: { pin: "a-long-desk-pin" } }));
  const r = await json(await req(api, api.ctx, "/api/desk/undo", { method: "POST", token, body: { ids: ["done1"] } }));
  assert.equal(r.changed, 0); assert.equal(row(api, "done1").status, "paid");
});

// the service worker, run for real with a fake cache
async function worker() {
  const on = {}, puts = [], cache = { match: async () => undefined, add: async () => { }, put: async (k, r) => { puts.push([k, await r.text()]) } };
  const code = src("pages/sw.js").replace(/^import .*$/gm, "");
  const self = { addEventListener: (k, f) => { on[k] = f }, registration: { scope: "https://app.test/" } };
  const net = { n: 0 };
  new Function("self", "caches", "fetch", "location", "V", "CORE", "REST", code)(self,
    { open: async () => { await new Promise(r => setTimeout(r, 5)); return cache }, match: async () => undefined },
    async () => { net.n++; return new Response("fresh") }, { origin: "https://app.test" }, "v", [], []);
  const go = async (url, mode) => {
    let res = null; const waits = [];
    on.fetch({ request: { url, method: "GET", mode }, respondWith: p => { res = p }, waitUntil: p => waits.push(p) });
    if (res) await (await res).text();   // the browser reads the body as soon as it has it
    await Promise.all(waits);
    return !!res;
  };
  return { go, puts };
}
test("the service worker saves the page it just served", async () => {
  const { go, puts } = await worker();
  await go("https://app.test/", "navigate"); await go("https://app.test/icon.png", "no-cors");
  assert.deepEqual(puts.map(p => p[1]), ["fresh", "fresh"]);
});
test("a same-origin API (self-host) never goes through the service worker's cache", async () => {
  const { go, puts } = await worker();
  assert.equal(await go("https://app.test/api/state", "cors"), false);
  assert.equal(puts.length, 0);
});

test("logout clears this student's files and push address off the phone", () => {
  const app = src("pages/app.js"), fn = app.slice(app.indexOf("function logout()"), app.indexOf("async function boot()"));
  assert.match(fn, /forgetAll\(\)/); assert.match(fn, /\/api\/push\/sub/);
});
test("an edit only moves the deadline when the person moved it", () => {
  const app = src("pages/app.js");
  assert.match(app, /ed && mine\.due === mine\.due0 \? \{\} : \{ dueH: mine\.due \}/);
  assert.doesNotMatch(app, /hrs <= 12 \? 4 : 24/);
});
