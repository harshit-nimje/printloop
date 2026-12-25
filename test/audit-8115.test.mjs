// The 8.1.15 audit: each backend test here failed before its fix.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hasSqlite, makeEnv, req, json, PDF } from "./harness.mjs";
import { device, vapidKeys } from "./pushdec.mjs";

const skip = hasSqlite ? false : "run `npm i -D better-sqlite3` to test the backend";
const src = f => readFileSync(new URL("../" + f, import.meta.url), "utf8");

// every waitUntil the worker schedules is collected, so the push fan-out can be awaited
async function load(extra = {}) {
  const { env, db, kv, ctx } = makeEnv();
  Object.assign(env, extra);
  const w = await import("../src/worker.js");
  const pending = [];
  const api = { default: w.default, env, db, kv, ctx: { waitUntil: p => pending.push(p) } };
  api.settle = async () => { for (let i = 0; i < 4; i++) await Promise.all(pending.splice(0)) };
  return api;
}

async function signIn(api, name, batch = 1) {
  const email = name + "@student.sfit.ac.in";
  api.db.prepare("INSERT OR IGNORE INTO users(id,email,created) VALUES(?,?,0)").run(name, email);
  const o = await json(await req(api, api.ctx, "/api/otp", { method: "POST", body: { email } }));
  const v = await json(await req(api, api.ctx, "/api/verify", { method: "POST", body: { email, code: o.dev_code } }));
  assert.equal(v.status, 200, JSON.stringify(v));
  const p = await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: v.token, body: { batch, name, upi: "student@okbank", branch: "COMP", yr: "TE", sec: "A" } }));
  assert.equal(p.status, 200, JSON.stringify(p));
  return v.token;
}

const post = async (api, token, meta = {}) => {
  const f = new FormData();
  f.append("meta", JSON.stringify({ file: "notes.pdf", pages: 1, copies: 1, ...meta }));
  f.append("file", new File([PDF()], "notes.pdf", { type: "application/pdf" }));
  return json(await req(api, api.ctx, "/api/jobs", { method: "POST", token, raw: true, body: f }));
};

test("a printed print's file is not served to someone outside its party", { skip }, async () => {
  const api = await load();
  const a = await signIn(api, "aarav"), b = await signIn(api, "riya"), c = await signIn(api, "kabir");
  const { id } = await post(api, a);
  assert.equal((await json(await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: b, body: {} }))).status, 200);
  assert.equal((await json(await req(api, api.ctx, `/api/jobs/${id}/printed`, { method: "POST", token: b, body: {} }))).status, 200);
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/file`, { token: a })).status, 200, "the owner still has it");
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/file`, { token: c })).status, 404, "a classmate outside the party was handed a printed print's bytes");
});

test("a print whose bytes are gone (hasfile=0) is not served from the store", { skip }, async () => {
  const api = await load();
  const a = await signIn(api, "aarav");
  const { id } = await post(api, a);
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/file`, { token: a })).status, 200);
  api.db.prepare("UPDATE jobs SET hasfile=0 WHERE id=?").run(id);
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/file`, { token: a })).status, 404, "the file was still served after hasfile said it was gone");
});

test("handing an order over deletes its bytes", { skip }, async () => {
  const api = await load({ DESK_PIN: "4242", SHOP_UPI: "x@okbank" });
  const a = await signIn(api, "aarav");
  const { id } = await post(api, a);
  assert.equal((await json(await req(api, api.ctx, "/api/shop/send", { method: "POST", token: a, body: { id } }))).status, 200);
  const d = await json(await req(api, api.ctx, "/api/desk/login", { method: "POST", body: { pin: "4242" } }));
  const mark = async to => json(await req(api, api.ctx, "/api/desk/mark", { method: "POST", token: d.token, body: { ids: [id], to } }));
  assert.equal((await mark("printed")).status, 200);
  assert.equal((await mark("collected")).status, 200);
  assert.equal(api.db.prepare("SELECT hasfile FROM jobs WHERE id=?").get(id).hasfile, 0);
  assert.equal(await api.kv.get("f:" + id), undefined, "the bytes stayed in the store after the hand-over");
});

test("a batch-only print does not move another batch's leaderboard", { skip }, async () => {
  const api = await load();
  const a = await signIn(api, "aarav", 1), b = await signIn(api, "riya", 2);
  await post(api, a, { batch: 1 });
  const lb = await json(await req(api, api.ctx, "/api/leaderboard", { token: b }));
  const row = (lb.rows || []).find(r => r.id === "aarav");
  assert.ok(row, "the classmate is still on the board: " + JSON.stringify(lb).slice(0, 200));
  assert.equal(row.sent, 0, "a print for batch 1 was counted for a batch-2 classmate");
});

test("ten failed verifies with no code issued do not lock a classmate out", { skip }, async () => {
  const api = await load();
  const email = "aarav@student.sfit.ac.in";
  api.db.prepare("INSERT OR IGNORE INTO users(id,email,created) VALUES('aarav',?,0)").run(email);
  for (let i = 0; i < 12; i++) await req(api, api.ctx, "/api/verify", { method: "POST", body: { email, code: "000000" } });
  const o = await json(await req(api, api.ctx, "/api/otp", { method: "POST", body: { email } }));
  assert.ok(o.dev_code, JSON.stringify(o));
  const v = await json(await req(api, api.ctx, "/api/verify", { method: "POST", body: { email, code: o.dev_code } }));
  assert.equal(v.status, 200, "a classmate locked out by ten anonymous requests: " + JSON.stringify(v));
});

test("a push service outage does not delete a working subscription", { skip }, async () => {
  const api = await load();
  const { env } = await vapidKeys();
  Object.assign(api.env, { VAPID_PRIVATE: env.VAPID_PRIVATE, VAPID_PUBLIC: env.VAPID_PUBLIC });
  const owner = await signIn(api, "aarav"), runner = await signIn(api, "riya");
  const d = await device();
  const endpoint = "https://fcm.googleapis.com/wp/live-device";
  await req(api, api.ctx, "/api/push/sub", { method: "POST", token: owner, body: { endpoint, keys: { p256dh: d.p256dh, auth: d.auth } } });
  api.db.prepare("UPDATE push_sub SET fails=4 WHERE endpoint=?").run(endpoint);
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("busy", { status: 503 });
  try {
    const j = await post(api, owner);
    await req(api, api.ctx, `/api/jobs/${j.id}/take`, { method: "POST", token: runner, body: {} });
    await api.settle();
  } finally { globalThis.fetch = realFetch }
  const row = api.db.prepare("SELECT fails FROM push_sub WHERE endpoint=?").get(endpoint);
  assert.ok(row, "a 503 deleted a live subscription");
  assert.equal(row.fails, 4, "a 503 counted towards DROP_AFTER");
});

test("the reminder toast is gated on the room being on screen, not on a class nothing sets", () => {
  const todo = src("pages/todo.js");
  assert.ok(!/root\.classList\.contains\('open'\)/.test(todo), "the reminder toast is still behind a class nothing adds");
  assert.match(todo, /if \(root\.offsetParent\) toast\('⏰ ' \+ r\.title\)/);
});

test("a transfer that lost a file does not end on a green tick", () => {
  const share = src("pages/share.js");
  assert.match(share, /const short = want && got\.length < want;/);
  assert.ok(!/else if \(m\.t === "done"\) \{ phase = "done"; tone = "ok"; msg = ""; paint\(true\) \}/.test(share), "the done frame still wipes the warning");
});
