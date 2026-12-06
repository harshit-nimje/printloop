// End-to-end: a real subscription row, a real take, a real encrypted request leaving the worker — with fetch
// stubbed at the edge, so nothing touches a push service.
import test from "node:test";
import assert from "node:assert/strict";
import { hasSqlite, makeEnv, req, json, PDF } from "./harness.mjs";
import { device, open, vapidKeys } from "./pushdec.mjs";

const skip = hasSqlite ? false : "run `npm i -D better-sqlite3` to test the backend";

// every waitUntil the worker schedules is collected instead of dropped, so the push fan-out can be awaited
async function load() {
  const { env, db, kv, ctx } = makeEnv();
  const w = await import("../src/worker.js");
  const pending = [];
  const api = { default: w.default, env, db, kv, ctx: { waitUntil: p => pending.push(p) } };
  api.settle = async () => { for (let i = 0; i < 4; i++) await Promise.all(pending.splice(0)) };
  return api;
}

const known = (api, email) => api.db.prepare("INSERT OR IGNORE INTO users(id,email,created) VALUES(?,?,0)").run(email.split("@")[0] + "-id", email);

async function signup(api, email, profile) {
  known(api, email);
  const o = await json(await req(api, api.ctx, "/api/otp", { method: "POST", body: { email } }));
  const v = await json(await req(api, api.ctx, "/api/verify", { method: "POST", body: { email, code: o.dev_code } }));
  assert.equal(v.status, 200, JSON.stringify(v));
  if (profile) assert.equal((await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: v.token, body: { batch: 1, ...profile } }))).status, 200);
  return v.token;
}

async function postJob(api, token, name = "notes.pdf") {
  const fd = new FormData();
  fd.append("meta", JSON.stringify({ file: name, pages: 4, dueH: 4, colour: false, two: true, copies: 1, note: "", run: "" }));
  fd.append("file", new Blob([PDF()], { type: "application/pdf" }), name);
  return json(await req(api, api.ctx, "/api/jobs", { method: "POST", token, body: fd, raw: true }));
}

const PROFILE = { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" };

test("with no VAPID secrets the feature is invisible and refuses cleanly", { skip }, async () => {
  const api = await load();
  const cfg = await json(await req(api, api.ctx, "/api/config"));
  assert.equal(cfg.push, null, "the client sees no key, so it never asks for permission");
  const t = await signup(api, "a@student.sfit.ac.in", PROFILE);
  const d = await device();
  const r = await json(await req(api, api.ctx, "/api/push/sub", { method: "POST", token: t, body: { endpoint: "https://fcm.googleapis.com/wp/1", keys: { p256dh: d.p256dh, auth: d.auth } } }));
  assert.equal(r.status, 503);
});

test("a device subscribes, replaces its own row, and unsubscribes", { skip }, async () => {
  const api = await load();
  const { env, pub } = await vapidKeys();
  Object.assign(api.env, { VAPID_PRIVATE: env.VAPID_PRIVATE, VAPID_PUBLIC: env.VAPID_PUBLIC, VAPID_SUB: env.VAPID_SUB });
  assert.equal((await json(await req(api, api.ctx, "/api/config"))).push, pub, "the public key is handed to the client");

  const t = await signup(api, "a@student.sfit.ac.in", PROFILE);
  const d = await device();
  const sub = { endpoint: "https://fcm.googleapis.com/wp/1", keys: { p256dh: d.p256dh, auth: d.auth } };
  assert.equal((await json(await req(api, api.ctx, "/api/push/sub", { method: "POST", token: t, body: sub }))).status, 200);
  assert.equal((await json(await req(api, api.ctx, "/api/push/sub", { method: "POST", token: t, body: sub }))).status, 200, "re-subscribing is idempotent");
  assert.equal(api.db.prepare("SELECT COUNT(*) n FROM push_sub").get().n, 1, "same endpoint is one row, not two");

  // a student who keeps losing phones cannot leave an unbounded list behind
  for (let i = 2; i <= 7; i++) await req(api, api.ctx, "/api/push/sub", { method: "POST", token: t, body: { ...sub, endpoint: `https://fcm.googleapis.com/wp/${i}` } });
  assert.equal(api.db.prepare("SELECT COUNT(*) n FROM push_sub").get().n, 5, "newest five devices kept");

  assert.equal((await json(await req(api, api.ctx, "/api/push/sub", { method: "DELETE", token: t, body: sub }))).status, 200);
  assert.equal(api.db.prepare("SELECT COUNT(*) n FROM push_sub WHERE endpoint=?").get(sub.endpoint).n, 0);
});

test("an unauthenticated or junk subscription is refused", { skip }, async () => {
  const api = await load();
  const { env } = await vapidKeys();
  Object.assign(api.env, { VAPID_PRIVATE: env.VAPID_PRIVATE, VAPID_PUBLIC: env.VAPID_PUBLIC });
  const d = await device();
  assert.equal((await json(await req(api, api.ctx, "/api/push/sub", { method: "POST", body: { endpoint: "https://x/y", keys: d } }))).status, 401);
  const t = await signup(api, "a@student.sfit.ac.in", PROFILE);
  for (const body of [{ endpoint: "http://plain.example/x", keys: d }, { endpoint: "https://fcm.googleapis.com/wp/1" }, { keys: d }])
    assert.equal((await json(await req(api, api.ctx, "/api/push/sub", { method: "POST", token: t, body }))).status, 400, JSON.stringify(body));
});

test("when a runner takes a print, the owner's phone is woken with the real message", { skip }, async () => {
  const api = await load();
  const { env, kp } = await vapidKeys();
  Object.assign(api.env, { VAPID_PRIVATE: env.VAPID_PRIVATE, VAPID_PUBLIC: env.VAPID_PUBLIC, VAPID_SUB: env.VAPID_SUB });

  const owner = await signup(api, "a@student.sfit.ac.in", PROFILE);
  const runner = await signup(api, "b@student.sfit.ac.in", { ...PROFILE, name: "Riya", upi: "riya@okbank" });
  const d = await device();
  const endpoint = "https://fcm.googleapis.com/wp/owner-device";
  await req(api, api.ctx, "/api/push/sub", { method: "POST", token: owner, body: { endpoint, keys: { p256dh: d.p256dh, auth: d.auth } } });

  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opts) => { sent.push({ url: String(url), opts }); return new Response(null, { status: 201 }) };
  try {
    const j = await postJob(api, owner);
    sent.length = 0;
    assert.equal((await json(await req(api, api.ctx, `/api/jobs/${j.id}/take`, { method: "POST", token: runner, body: {} }))).status, 200);
    await api.settle();
  } finally { globalThis.fetch = realFetch }

  assert.equal(sent.length, 1, "exactly one request, to the owner's device");
  const { url, opts } = sent[0];
  assert.equal(url, endpoint);
  assert.equal(opts.method, "POST");
  assert.equal(opts.headers["content-encoding"], "aes128gcm");
  assert.match(opts.headers.authorization, /^vapid t=.+, k=.+$/);
  const got = await open(new Uint8Array(opts.body), d);
  assert.equal(got.json().k, "take");
  assert.equal(got.json().title, "Your print was accepted");
  assert.match(got.json().body, /Riya accepted notes\.pdf/);
});

test("a device that is gone (410) is dropped instead of retried forever", { skip }, async () => {
  const api = await load();
  const { env } = await vapidKeys();
  Object.assign(api.env, { VAPID_PRIVATE: env.VAPID_PRIVATE, VAPID_PUBLIC: env.VAPID_PUBLIC });
  const owner = await signup(api, "a@student.sfit.ac.in", PROFILE);
  const runner = await signup(api, "b@student.sfit.ac.in", { ...PROFILE, name: "Riya" });
  const d = await device();
  await req(api, api.ctx, "/api/push/sub", { method: "POST", token: owner, body: { endpoint: "https://fcm.googleapis.com/wp/dead", keys: { p256dh: d.p256dh, auth: d.auth } } });

  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("gone", { status: 410 });
  try {
    const j = await postJob(api, owner);
    await req(api, api.ctx, `/api/jobs/${j.id}/take`, { method: "POST", token: runner, body: {} });
    await api.settle();
  } finally { globalThis.fetch = realFetch }
  assert.equal(api.db.prepare("SELECT COUNT(*) n FROM push_sub").get().n, 0, "the dead endpoint is forgotten");
});

test("the runner who did it is never notified about their own action", { skip }, async () => {
  const api = await load();
  const { env } = await vapidKeys();
  Object.assign(api.env, { VAPID_PRIVATE: env.VAPID_PRIVATE, VAPID_PUBLIC: env.VAPID_PUBLIC });
  const owner = await signup(api, "a@student.sfit.ac.in", PROFILE);
  const runner = await signup(api, "b@student.sfit.ac.in", { ...PROFILE, name: "Riya" });
  const d = await device();
  await req(api, api.ctx, "/api/push/sub", { method: "POST", token: runner, body: { endpoint: "https://fcm.googleapis.com/wp/runner", keys: { p256dh: d.p256dh, auth: d.auth } } });

  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => { sent.push(String(url)); return new Response(null, { status: 201 }) };
  try {
    const j = await postJob(api, owner);
    await req(api, api.ctx, `/api/jobs/${j.id}/take`, { method: "POST", token: runner, body: {} });
    await api.settle();
  } finally { globalThis.fetch = realFetch }
  assert.deepEqual(sent, [], "only the owner has a subscription, and it is not the runner's");
});
