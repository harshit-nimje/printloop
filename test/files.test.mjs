// The seam that decides where a print's bytes live. Two stores, one API — so both are exercised here, with the
// same assertions, because the whole point of src/files.js is that nothing else in the app has to care which is on.
import test from "node:test";
import assert from "node:assert/strict";
import { putFile, getFile, delFile, fileStore, sweepFiles } from "../src/files.js";

const bytes = n => new TextEncoder().encode("x".repeat(n));

function fakeKV() {
  const m = new Map();
  return {
    m,
    async put(k, v, o = {}) { m.set(k, { v, meta: o.metadata, exp: o.expirationTtl ? Date.now() + o.expirationTtl * 1000 : 0 }) },
    async get(k) { const e = m.get(k); return e && (!e.exp || e.exp > Date.now()) ? e.v : null },
    async getWithMetadata(k) { const e = m.get(k); return e && (!e.exp || e.exp > Date.now()) ? { value: e.v, metadata: e.meta } : { value: null, metadata: null } },
    async delete(k) { m.delete(k) },
  };
}

function fakeR2() {
  const m = new Map();
  return {
    m,
    async put(k, v, o = {}) { m.set(k, { v, meta: o.customMetadata || {} }) },
    async get(k) { const e = m.get(k); if (!e) return null; return { customMetadata: e.meta, arrayBuffer: async () => e.v } },
    async delete(k) { m.delete(k) },
    // real R2 returns {} for customMetadata unless `include` asks for it — the fake must be no kinder
    async list({ prefix = "", include = [] } = {}) { return { objects: [...m.entries()].filter(([k]) => k.startsWith(prefix)).map(([k, e]) => ({ key: k, customMetadata: include.includes("customMetadata") ? e.meta : {} })) } },
  };
}

test("the same bytes come back from KV and from R2", async () => {
  for (const [label, env] of [["kv", { FILES: fakeKV() }], ["r2", { FILES: fakeKV(), R2: fakeR2() }]]) {
    assert.equal(fileStore(env), label, `the store was not reported as ${label}`);
    await putFile(env, "abc123", bytes(64), 3600, "application/pdf");
    const got = await getFile(env, "abc123");
    assert.equal(got.value.byteLength, 64, `${label} lost the bytes`);
    assert.equal(got.type, "application/pdf", `${label} lost the content type — a preview would be served as octet-stream`);
    await delFile(env, "abc123");
    assert.equal((await getFile(env, "abc123")).value, null, `${label} kept a deleted file`);
  }
});

test("an R2 object carries its own expiry, and the sweep honours it", async () => {
  const R2 = fakeR2(), env = { FILES: fakeKV(), R2 };
  await putFile(env, "old", bytes(8), 60, "application/pdf");
  await putFile(env, "new", bytes(8), 7200, "application/pdf");
  // age the first one past its expiry, the way an hour would
  R2.m.get("f:old").meta.until = String(Math.floor(Date.now() / 1000) - 10);
  const gone = await sweepFiles(env);
  assert.equal(gone, 1, "the sweep did not drop exactly the expired object");
  assert.equal(R2.m.has("f:old"), false, "an expired object survived the sweep");
  assert.equal(R2.m.has("f:new"), true, "the sweep dropped a live file");
  // and on KV there is nothing to sweep: the store expires it itself
  assert.equal(await sweepFiles({ FILES: fakeKV() }), 0, "the KV path tried to sweep");
});

test("a file posted before the seam existed is still readable", async () => {
  // the KV path is what wrote every file before 6.15.0, and what writes them now when R2 is not bound
  const env = { FILES: fakeKV() };
  await env.FILES.put("f:legacy", bytes(32), { expirationTtl: 600, metadata: { type: "image/png" } });
  const got = await getFile(env, "legacy");
  assert.equal(got.value.byteLength, 32, "a pre-6.15.0 file is unreadable through the seam");
  assert.equal(got.type, "image/png", "a pre-6.15.0 file lost its type");
});
