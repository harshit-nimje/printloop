// Share codes: who may mint one, who may join, and the rule that only one receiver gets in.
import test from "node:test";
import assert from "node:assert/strict";
import { hasSqlite, makeEnv, req, json } from "./harness.mjs";

const skip = hasSqlite ? false : "run `npm i -D better-sqlite3` to test the backend";

async function load() {
  const { env, db, kv, ctx } = makeEnv();
  const w = await import("../src/worker.js");
  return { default: w.default, env, db, kv, ctx };
}

const known = (api, email) => api.db.prepare("INSERT OR IGNORE INTO users(id,email,created) VALUES(?,?,0)").run(email.split("@")[0] + "-id", email);

async function signup(api, email, name) {
  known(api, email);
  const o = await json(await req(api, api.ctx, "/api/otp", { method: "POST", body: { email } }));
  const v = await json(await req(api, api.ctx, "/api/verify", { method: "POST", body: { email, code: o.dev_code } }));
  assert.equal(v.status, 200, JSON.stringify(v));
  await req(api, api.ctx, "/api/profile", { method: "PUT", token: v.token, body: { batch: 1, name: name || "Aarav", upi: "a@okbank", branch: "COMP", yr: "SE", sec: "A" } });
  return v.token;
}

const mint = async (api, token) => json(await req(api, api.ctx, "/api/share", { method: "POST", token }));

test("only a signed-in student can mint a share code", { skip }, async () => {
  const api = await load();
  assert.equal((await json(await req(api, api.ctx, "/api/share", { method: "POST" }))).status, 401);
  const t = await signup(api, "a@student.sfit.ac.in");
  const d = await mint(api, t);
  assert.equal(d.status, 200, JSON.stringify(d));
  assert.match(String(d.code), /^\d{6}$/, "six digits, like the shop pairing");
  assert.ok(d.exp > Date.now(), "and it expires in the future");
  assert.equal(api.db.prepare("SELECT COUNT(*) n FROM shares WHERE uid IS NOT NULL").get().n, 1);
});

test("a receiver can check a code without an account, and a wrong one looks expired", { skip }, async () => {
  const api = await load();
  const t = await signup(api, "a@student.sfit.ac.in");
  const { code } = await mint(api, t);
  const ok = await json(await req(api, api.ctx, `/api/share?code=${code}`));
  assert.equal(ok.ok, true);
  assert.equal(ok.peers, 0);
  assert.equal((await json(await req(api, api.ctx, "/api/share?code=000000"))).ok, false, "unknown");
  assert.equal((await json(await req(api, api.ctx, "/api/share?code=abc"))).ok, false, "not even six digits");
});

test("the sender must be the account that minted the code", { skip }, async () => {
  const api = await load();
  const owner = await signup(api, "a@student.sfit.ac.in");
  const other = await signup(api, "b@student.sfit.ac.in", "Riya");
  const { code } = await mint(api, owner);
  const bad = await json(await req(api, api.ctx, `/ws/s?code=${code}&role=s`, { token: other }));
  assert.equal(bad.status, 400, "someone else's code is not a way into the room");
  const good = await req(api, api.ctx, `/ws/s?code=${code}&role=s`, { token: owner });
  assert.equal(good.status, 200, "the owner gets the socket");
});

test("one receiver, and only one", { skip }, async () => {
  const api = await load();
  const t = await signup(api, "a@student.sfit.ac.in");
  const { code } = await mint(api, t);
  assert.equal((await req(api, api.ctx, `/ws/s?code=${code}&role=r`)).status, 200, "a receiver with no account gets in");
  assert.equal(api.db.prepare("SELECT used FROM shares WHERE code=?").get(code).used, 1, "the code is spent");
  const second = await json(await req(api, api.ctx, `/ws/s?code=${code}&role=r`));
  assert.equal(second.status, 400);
  assert.match(second.error, /already/i);
});

test("an expired code is refused, and an unknown role is not a door", { skip }, async () => {
  const api = await load();
  const t = await signup(api, "a@student.sfit.ac.in");
  const { code } = await mint(api, t);
  api.db.prepare("UPDATE shares SET exp=? WHERE code=?").run(Date.now() - 1000, code);
  assert.equal((await json(await req(api, api.ctx, `/ws/s?code=${code}&role=r`))).status, 400);
  const fresh = await mint(api, t);
  assert.equal((await json(await req(api, api.ctx, `/ws/s?code=${fresh.code}&role=x`, { token: t }))).status, 400);
});

test("share codes and shop codes never share a room", { skip }, async () => {
  const api = await load();
  const t = await signup(api, "a@student.sfit.ac.in");
  const { code } = await mint(api, t);
  // a shop code with the same digits must not open the share room, and vice versa: different tables
  api.db.prepare("INSERT OR IGNORE INTO drops(code,uid,gid,exp) VALUES(?,NULL,NULL,?)").run(code, Date.now() + 600000);
  assert.equal((await req(api, api.ctx, `/ws/s?code=${code}&role=r`)).status, 200, "share room answers");
  assert.equal(api.db.prepare("SELECT used FROM drops WHERE code=?").get(code).used, 0, "the shop drop is untouched");
});
