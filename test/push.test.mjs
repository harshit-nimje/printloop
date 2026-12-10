// Web Push crypto, checked the only way that means anything: seal a message the way the worker does, then
// open it the way a browser would, with the device's own private key.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pushReady, pushTo, pushEvent, seal, vapidHeader } from "../src/push.js";
import { device, open, vapidKeys, unb64u } from "./pushdec.mjs";

const enc = new TextEncoder(), dec = new TextDecoder();

test("a sealed message opens only with that device's private key", async () => {
  const d = await device();
  const msg = { k: "printed", id: "j1", title: "Printed · collect it", body: "notes.pdf is ready · collect it from Aarav" };
  const body = await seal(msg, d.p256dh, d.auth);
  assert.ok(body.length > 100 && body.length < 4096, "one record, well under the 4 KB a push service accepts");
  const got = await open(body, d);
  assert.equal(got.rs, 4096, "record size in the header");
  assert.equal(got.idlen, 65, "key id is the sender's uncompressed public key");
  assert.equal(got.plain[got.plain.length - 1], 2, "last-record delimiter");
  assert.deepEqual(got.json(), msg);
});

test("a message sealed for one device does not open on another", async () => {
  const a = await device(), b = await device();
  const body = await seal({ hello: "world" }, a.p256dh, a.auth);
  await assert.rejects(() => open(body, b));
});

test("the VAPID header is a verifiable ES256 JWT for that endpoint", async () => {
  const { env, kp } = await vapidKeys();
  const h = await vapidHeader(env, "https://fcm.googleapis.com/wp/abc123");
  const m = /^vapid t=([^,]+), k=(.+)$/.exec(h);
  assert.ok(m, "header shape");
  assert.equal(m[2], env.VAPID_PUBLIC, "k is the public key");
  const [hdr, claims, sig] = m[1].split(".");
  assert.deepEqual(JSON.parse(dec.decode(unb64u(hdr))), { typ: "JWT", alg: "ES256" });
  const c = JSON.parse(dec.decode(unb64u(claims)));
  assert.equal(c.aud, "https://fcm.googleapis.com", "audience is the push service origin, not the full endpoint");
  assert.equal(c.sub, "mailto:test@example.com");
  assert.ok(c.exp > Date.now() / 1000 + 3600);
  const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, kp.publicKey, unb64u(sig), enc.encode(hdr + "." + claims));
  assert.ok(ok, "signature verifies against the published key");
});

test("a malformed key is refused instead of sending garbage", async () => {
  const d = await device();
  await assert.rejects(() => seal({ x: 1 }, d.p256dh, "tooshort"), /auth secret/);
  await assert.rejects(() => seal({ x: 1 }, "AAAA", d.auth), /p256dh/);
  const { env } = await vapidKeys();
  await assert.rejects(() => vapidHeader({ ...env, VAPID_PRIVATE: "AAAA" }, "https://fcm.googleapis.com/x"), /VAPID/);
});

test("nothing happens until the VAPID secrets are set", async () => {
  const bare = { DB: { prepare() { throw new Error("must not be called") } } };
  assert.equal(pushReady(bare), false);
  assert.equal(await pushTo(bare, ["u1"], { title: "x" }), 0);
  assert.equal(await pushEvent(bare, { k: "take", id: "j1" }), 0);
});

test("an event nobody should be woken for sends nothing", async () => {
  const { env } = await vapidKeys();
  const seen = [];
  env.DB = { prepare: sql => { seen.push(sql); return { bind: () => ({ first: async () => null, all: async () => ({ results: [] }), run: async () => ({}) }) } } };
  assert.equal(await pushEvent(env, { k: "wants", id: "j1", owner: "u1" }), 0, "a +1 is a toast, not a notification");
  assert.equal(await pushEvent(env, { k: "copies", id: "j1", owner: "u1" }), 0);
  assert.equal(seen.length, 0, "no database work for an event that is not in the list");
});

test("a device whose keys cannot seal counts as a failure, so it stops being retried", async () => {
  const { env } = await vapidKeys();
  const runs = [];
  env.DB = { prepare: sql => ({ bind: (...a) => ({
    all: async () => ({ results: [{ endpoint: "https://push.example/x", p256dh: "AAAA", auth: "AAAA", fails: 0 }] }),
    run: async () => { runs.push(sql); return {} },
  }) }) };
  assert.equal(await pushTo(env, ["u1"], { title: "x" }), 0);
  assert.ok(runs.some(q => /fails=COALESCE\(fails,0\)\+1/.test(q)), "the bad row's failure is counted");
});
