// 6.8.0 — the eleven findings from the audit that needed no product decision. Each test fails on 6.7.4.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hasSqlite, makeEnv, req, json, PDF } from "./harness.mjs";

// 6.20.1 — the routes live in src/routes/*.js now, so a test that asserts on the shape of a route reads the
// whole server, not one file: where a route sits is a refactor, what it does is the contract.
const srv = () => ["worker", "jobs", "cron", "mail", "hub", "routes/public", "routes/profile", "routes/state", "routes/files", "routes/jobs"]
  .map(f => readFileSync(new URL("../src/" + f + ".js", import.meta.url), "utf8")).join("\n");

const skip = hasSqlite ? false : "run `npm i -D better-sqlite3` to test the backend";
const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
async function load(opts) {
  const { env, db, kv, ctx } = makeEnv(opts);
  const w = await import("../src/worker.js");
  return { default: w.default, env, ctx, db, kv };
}
const known = (api, email) => api.db.prepare("INSERT OR IGNORE INTO users(id,email,created) VALUES(?,?,0)").run(email.split("@")[0] + "-id", email);
async function signup(api, email) {
  known(api, email);
  const o = await json(await req(api, api.ctx, "/api/otp", { method: "POST", body: { email } }));
  const v = await json(await req(api, api.ctx, "/api/verify", { method: "POST", body: { email, code: o.dev_code } }));
  assert.equal(v.status, 200, JSON.stringify(v));
  return v.token;
}
const profile = async (api, token, p) => json(await req(api, api.ctx, "/api/profile", { method: "PUT", token, body: p }));
const me = { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" };
async function postJob(api, token, { name = "notes.pdf", pages = 4 } = {}) {
  const fd = new FormData();
  fd.append("meta", JSON.stringify({ file: name, pages, dueH: 4, colour: false, two: true, copies: 1, note: "", run: "" }));
  fd.append("file", new Blob([PDF()], { type: "application/pdf" }), name);
  return json(await req(api, api.ctx, "/api/jobs", { method: "POST", token, body: fd, raw: true }));
}
const order = (api, token, qty = 1) => {
  const fd = new FormData();
  fd.append("meta", JSON.stringify({ kind: "order", dueH: 4, items: [{ id: "sheets", qty }] }));
  return req(api, api.ctx, "/api/jobs", { method: "POST", token, body: fd, raw: true }).then(json);
};
const state = async (api, token) => json(await req(api, api.ctx, "/api/state", { token }));

test("a shop order takes the same posting caps a print takes", { skip }, async () => {
  const api = await load();
  const t = await signup(api, "a@student.sfit.ac.in");
  assert.equal((await profile(api, t, me)).status, 200);
  // MAX_ACTIVE is 10 and an order is an active job, so the eleventh is refused. Before this, sixty went through.
  for (let i = 0; i < 10; i++) assert.equal((await order(api, t)).status, 200, `order ${i + 1} was refused`);
  const over = await order(api, t);
  assert.equal(over.status, 429, JSON.stringify(over));
  assert.match(over.error, /active/i);
  assert.equal(api.db.prepare("SELECT COUNT(*) n FROM jobs WHERE owner='a-id'").get().n, 10, "an order slipped past the cap");
});

test("a printed print that is still owed stays in the feed past seven days", { skip }, async () => {
  const api = await load();
  const t = await signup(api, "a@student.sfit.ac.in");
  assert.equal((await profile(api, t, me)).status, 200);
  const old = Date.now() - 8 * 864e5;
  // printed, unpaid, and posted eight days ago: the runner is still owed this money
  api.db.prepare("INSERT INTO jobs(id,gid,owner,file,pages,due,colour,two,copies,note,status,hasfile,created,batch) VALUES('debt01','SE-COMP-A','a-id','old.pdf',4,?,0,1,1,'','printed',1,?,NULL)").run(old, old);
  const s = await state(api, t);
  assert.equal(s.status, 200, JSON.stringify(s));
  assert.ok(s.jobs.some((j) => j.id === "debt01"), "an unpaid debt fell out of the feed after a week");
  // and once it is paid and a day has passed, it goes
  api.db.prepare("UPDATE jobs SET status='paid', pays=? WHERE id='debt01'").run(JSON.stringify({ "a-id": { a: 20 }, _done: Date.now() - 2 * 864e5 }));
  const s2 = await state(api, t);
  assert.ok(!s2.jobs.some((j) => j.id === "debt01"), "a paid job from two days ago is still in the feed");
});

test("the 300-row cap cuts finished work, not the newest print", { skip }, async () => {
  const api = await load();
  const t = await signup(api, "a@student.sfit.ac.in");
  assert.equal((await profile(api, t, me)).status, 200);
  const old = Date.now() - 5 * 864e5;
  const ins = api.db.prepare("INSERT INTO jobs(id,gid,owner,file,pages,due,colour,two,copies,note,status,hasfile,created,batch,pays) VALUES(?,'SE-COMP-A','a-id','x.pdf',1,?,0,1,1,'','paid',1,?,NULL,?)");
  // 300 finished jobs, all paid more than a day ago, all sorted ahead of the fresh print by due date
  api.db.transaction(() => { for (let i = 0; i < 300; i++) ins.run("old" + String(i).padStart(4, "0"), old - i * 1000, old, JSON.stringify({ "a-id": { a: 5 }, _done: old })) })();
  api.db.prepare("INSERT INTO jobs(id,gid,owner,file,pages,due,colour,two,copies,note,status,hasfile,created,batch) VALUES('fresh01','SE-COMP-A','a-id','new.pdf',2,?,0,1,1,'','open',1,?,NULL)").run(Date.now() + 36e5, Date.now());
  const s = await state(api, t);
  assert.equal(s.status, 200, JSON.stringify(s));
  assert.ok(s.jobs.some((j) => j.id === "fresh01"), "a month of finished jobs pushed the new print out of the feed");
  assert.ok(s.jobs.length <= 300, "the cap is not a cap");
});

test("an edit is refused once a classmate has joined the print", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in");
  assert.equal((await profile(api, a, me)).status, 200);
  const made = await postJob(api, a);
  assert.equal(made.status, 200, JSON.stringify(made));
  // a classmate takes a +1 on the one-page print at Rs 5 a copy
  api.db.prepare("UPDATE jobs SET wants=? WHERE id=?").run(JSON.stringify({ "b-id": 1 }), made.id);
  const ed = await json(await req(api, api.ctx, "/api/jobs/" + made.id, { method: "PATCH", token: a, body: { pages: 20 } }));
  assert.equal(ed.status, 409, JSON.stringify(ed));
  assert.match(ed.error, /joined/i);
  const row = api.db.prepare("SELECT pages,pp FROM jobs WHERE id=?").get(made.id);
  assert.equal(row.pages, 4, "the print was repriced under the classmate");
});

test("a class needs a roster row, and an unseeded roster stays open", { skip }, async () => {
  // no roster at all: the deployment is not set up, and locking a live class out is the worse failure
  const open = await load();
  const t1 = await signup(open, "a@student.sfit.ac.in");
  assert.equal((await profile(open, t1, me)).status, 200, "an empty roster blocked the first pick");
  // a seeded roster that does not name this student: no class for them
  const api = await load();
  api.db.prepare("INSERT INTO roster(email,gid,batch) VALUES('someone@student.sfit.ac.in','SE-IT-B',1)").run();
  const t2 = await signup(api, "a@student.sfit.ac.in");
  const refused = await profile(api, t2, { ...me, branch: "MECH", sec: "D" });
  assert.equal(refused.status, 403, JSON.stringify(refused));
  assert.match(refused.error, /roster/i);
  assert.equal(api.db.prepare("SELECT gid FROM users WHERE id='a-id'").get().gid, null, "a stranger joined a class");
  // and a student the roster does name gets exactly their class
  api.db.prepare("INSERT INTO roster(email,gid,batch) VALUES('a@student.sfit.ac.in','SE-COMP-A',2)").run();
  assert.equal((await profile(api, t2, { ...me, batch: 2 })).status, 200);
});

test("the sign-in start route cannot be used to burn the KV quota", { skip }, async () => {
  const api = await load({ google: true });
  let last = 0;
  for (let i = 0; i < 31; i++) last = (await req(api, api.ctx, "/api/auth/google/start")).status;
  assert.equal(last, 429, "the public route still writes a KV key per hit with no limit");
});

test("a missing ALLOW_ORIGIN sends the login code home, not to whoever asked", { skip }, async () => {
  const api = await load({ google: true });
  delete api.env.ALLOW_ORIGIN;
  const r = await req(api, api.ctx, "/api/auth/google/start?return=" + encodeURIComponent("https://evil.example/steal"));
  assert.equal(r.status, 302);
  const state = new URL(r.headers.get("location")).searchParams.get("state");
  const kept = JSON.parse(api.db.prepare("SELECT v FROM handoff WHERE k=?").get("gs:" + state).v);
  assert.ok(!String(kept.ret).includes("evil.example"), `the login code was parked for ${kept.ret}`);
  assert.match(String(kept.ret), /printloop\.pages\.dev/, "a missing variable no longer falls back to our own origin");
});

test("an oversized body is refused before it is read", { skip }, async () => {
  const api = await load();
  const t = await signup(api, "a@student.sfit.ac.in");
  assert.equal((await profile(api, t, me)).status, 200);
  const big = await json(await req(api, api.ctx, "/api/jobs", { method: "POST", token: t, raw: true, body: "x", headers: { "content-length": String(40 << 20), "content-type": "multipart/form-data; boundary=x" } }));
  assert.equal(big.status, 413, JSON.stringify(big));
  assert.match(big.error, /20 MB/);
});

test("bad JSON is a 400, not a 500", { skip }, async () => {
  const api = await load();
  const t = await signup(api, "a@student.sfit.ac.in");
  const bad = async (path, method = "POST", token) => (await req(api, api.ctx, path, { method, token, raw: true, body: "{not json", headers: { "content-type": "application/json" } })).status;
  assert.equal(await bad("/api/otp"), 400, "a malformed OTP body is still a 500");
  assert.equal(await bad("/api/verify"), 400, "a malformed verify body is still a 500");
  assert.equal(await bad("/api/profile", "PUT", t), 400, "a malformed profile body is still a 500");
});

test("an edit checks who owns the print before it reads the file", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in");
  const b = await signup(api, "b@student.sfit.ac.in");
  assert.equal((await profile(api, a, me)).status, 200);
  assert.equal((await profile(api, b, { ...me, name: "Riya", upi: "riya@okbank" })).status, 200);
  const made = await postJob(api, a);
  // b is not the owner: refused, and refused before the old file is fetched and parsed
  const ed = await json(await req(api, api.ctx, "/api/jobs/" + made.id, { method: "PATCH", token: b, body: { pages: 8 } }));
  assert.equal(ed.status, 403, JSON.stringify(ed));
  // and the check is above the KV read, not below it
  const src = srv();
  const route = src.slice(src.indexOf('const ed = p.match'), src.indexOf('const ed = p.match') + 2000);
  const check = route.indexOf("SELECT owner,status,created,due,COALESCE(shop,'') shop FROM jobs"), bodyAt = route.indexOf("formData()");
  assert.ok(check >= 0, "there is no ownership check ahead of the read");
  assert.ok(bodyAt >= 0, "the route no longer reads a body");
  assert.ok(check < bodyAt, "the file is still read before the owner is checked");
});

test("the profile page has an index to read", { skip }, () => {
  const schema = read("schema.sql");
  assert.match(schema, /CREATE INDEX IF NOT EXISTS jobs_owner ON jobs\(owner\)/, "no index on jobs.owner");
  assert.match(schema, /CREATE INDEX IF NOT EXISTS jobs_runner ON jobs\(runner\)/, "no index on jobs.runner");
  assert.match(read("migrate-v6.8.0.sql"), /jobs_owner/, "the indexes were never migrated to a live database");
});

test('a wildcard ALLOW_ORIGIN does not also hand the login code to any origin', { skip }, async () => {
  const api = await load({ google: true });
  api.env.ALLOW_ORIGIN = '*';
  const r = await req(api, api.ctx, '/api/auth/google/start?return=' + encodeURIComponent('https://evil.example/steal'));
  assert.equal(r.status, 302);
  const state = new URL(r.headers.get('location')).searchParams.get('state');
  const kept = JSON.parse(api.db.prepare('SELECT v FROM handoff WHERE k=?').get('gs:' + state).v);
  assert.ok(!String(kept.ret).includes('evil.example'), `a wildcard CORS setting parked the login code for ${kept.ret}`);
});

test('a roster read that fails for any reason other than "not migrated" refuses the join', { skip }, async () => {
  const api = await load();
  const token = await signup(api, 'noclass@student.sfit.ac.in');
  const prepare = api.env.DB.prepare;
  api.env.DB.prepare = (sql) => /FROM roster/.test(sql)
    ? { bind: () => ({ first: async () => { throw new Error('D1_ERROR: request timed out') }, all: async () => { throw new Error('D1_ERROR: request timed out') } }) }
    : prepare.call(api.env.DB, sql);
  const p = await req(api, api.ctx, '/api/profile', { method: 'PUT', token, body: { name: 'No Class', upi: 'nc@okbank', branch: 'EXTC', yr: 'TE', sec: 'B', batch: 2 } });
  assert.notEqual(p.status, 200, 'a failed roster read let a new account pick a class');
  assert.equal(api.db.prepare('SELECT gid FROM users WHERE email=?').get('noclass@student.sfit.ac.in').gid, null, 'the join was written anyway');
});
