// 6.20.2 — the three ways the front door could be abused without a password: the limiter that billed D1 for
// refused calls, the login code that could be guessed in parallel, and the flag that printed it.
import test from "node:test";
import assert from "node:assert/strict";
import { hasSqlite, makeEnv, req, json } from "./harness.mjs";

const skip = hasSqlite ? false : "run `npm i -D better-sqlite3` to test the backend";
async function load() { const { env, db, kv, ctx } = makeEnv(); const w = await import("../src/worker.js"); return { default: w.default, env, ctx, db, kv }; }
const known = (api, email) => api.db.prepare("INSERT OR IGNORE INTO users(id,email,created) VALUES(?,?,0)").run(email.split("@")[0] + "-id", email);
const E = "a@student.sfit.ac.in";
const otp = (api) => req(api, api.ctx, "/api/otp", { method: "POST", body: { email: E } }).then(json);
const verify = (api, code) => req(api, api.ctx, "/api/verify", { method: "POST", body: { email: E, code } }).then(json);

test("a refused request writes nothing: an unauthenticated endpoint cannot be used to fill the rl table", { skip }, async () => {
  const api = await load();
  const rows = () => api.db.prepare("SELECT COUNT(*) n FROM rl WHERE k LIKE 'err:%'").get().n;
  for (let i = 0; i < 200; i++) await req(api, api.ctx, "/api/err", { method: "POST", body: "boom", raw: true });
  assert.equal(rows(), 30, "200 calls from one address wrote more than its 30-an-hour budget");
});

test("the limiter still lets exactly `max` through and refuses the next", { skip }, async () => {
  const api = await load();
  const { overLimit } = await import("../src/limit.js");
  const got = [];
  for (let i = 0; i < 5; i++) got.push(await overLimit(api.env, "t:x", 3, 60000, 1000 + i));
  assert.deepEqual(got, [false, false, false, true, true]);
  assert.equal(await overLimit(api.env, "t:x", 3, 60000, 1000 + 70000), false, "the window slides: old rows stop counting");
});

test("parallel wrong guesses cannot exceed five tries on one code", { skip }, async () => {
  const api = await load();
  known(api, E);
  const o = await otp(api);
  assert.ok(o.dev_code);
  const wrong = o.dev_code === "000000" ? "111111" : "000000";
  await Promise.all(Array.from({ length: 25 }, () => verify(api, wrong)));
  assert.ok(api.db.prepare("SELECT tries FROM otps WHERE email=?").get(E).tries <= 5, "more than five guesses were spent on one code");
  assert.notEqual((await verify(api, o.dev_code)).status, 200, "the right code still logged in after the guesses were spent");
});

test("parallel code requests cannot mint more than three codes", { skip }, async () => {
  const api = await load();
  known(api, E);
  await Promise.all(Array.from({ length: 12 }, () => otp(api)));
  assert.equal(api.db.prepare("SELECT COUNT(*) n FROM otps WHERE email=?").get(E).n, 3);
});

test("DEV_OTP prints the code on a loopback host and on the test host, and nowhere else", { skip }, async () => {
  const api = await load();
  known(api, E);
  const at = async (host) => json(await api.default.fetch(new Request(`https://${host}/api/otp`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: E }) }), api.env, api.ctx));
  assert.ok((await at("api.test")).dev_code, "the test host reads a code");
  api.db.prepare("DELETE FROM otps").run();
  assert.ok((await at("localhost")).dev_code, "wrangler dev reads a code");
  api.db.prepare("DELETE FROM otps").run();
  const prod = await at("printloop-api.example.workers.dev");
  assert.equal(prod.dev_code, undefined, "DEV_OTP=1 on a deployed host printed the login code");
});
