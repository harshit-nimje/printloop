// The 8.1.16 audit: the undo that put back a print whose bytes were gone, and three smaller lies.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hasSqlite, makeEnv, req, json, PDF } from "./harness.mjs";

const skip = hasSqlite ? false : "run `npm i -D better-sqlite3` to test the backend";
const src = f => readFileSync(new URL("../" + f, import.meta.url), "utf8");

async function load(extra = {}) {
  const { env, db, kv } = makeEnv();
  Object.assign(env, extra);
  const w = await import("../src/worker.js");
  return { default: w.default, env, db, kv, ctx: { waitUntil() { } } };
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

const deskIn = async api => (await json(await req(api, api.ctx, "/api/desk/login", { method: "POST", body: { pin: "4242" } }))).token;
const mark = (api, token, ids, to) => req(api, api.ctx, "/api/desk/mark", { method: "POST", token, body: { ids, to } });
const undo = (api, token, ids) => req(api, api.ctx, "/api/desk/undo", { method: "POST", token, body: { ids } });

test("a hand-over whose bytes are deleted cannot be undone back onto the counter", { skip }, async () => {
  const api = await load({ DESK_PIN: "4242", SHOP_UPI: "x@okbank" });
  const a = await signIn(api, "aarav");
  const { id } = await post(api, a);
  assert.equal((await json(await req(api, api.ctx, "/api/shop/send", { method: "POST", token: a, body: { id } }))).status, 200);
  const d = await deskIn(api);
  await mark(api, d, [id], "printed");
  await mark(api, d, [id], "collected");
  assert.equal(await api.kv.get("f:" + id), undefined, "the bytes should be gone at the hand-over");
  const u = await json(await undo(api, d, [id]));
  assert.equal(u.changed, 0, "undo put back a print whose file was already deleted");
  const row = api.db.prepare("SELECT shop,status,hasfile FROM jobs WHERE id=?").get(id);
  assert.equal(row.shop, "collected");
  assert.equal(row.hasfile, 0, "the row claims a file that is not in the store");
});

test("a runner-carried print at the counter can still be undone: its bytes are still there", { skip }, async () => {
  const api = await load({ DESK_PIN: "4242", SHOP_UPI: "x@okbank" });
  const a = await signIn(api, "aarav"), r = await signIn(api, "riya");
  const { id } = await post(api, a);
  assert.equal((await json(await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: r, body: {} }))).status, 200);
  assert.equal((await json(await req(api, api.ctx, "/api/shop/run", { method: "POST", token: r, body: {} }))).status, 200);
  const d = await deskIn(api);
  await mark(api, d, [id], "printed");
  await mark(api, d, [id], "collected");
  assert.ok(await api.kv.get("f:" + id), "the runner's file is not deleted at the counter hand-over");
  const u = await json(await undo(api, d, [id]));
  assert.equal(u.changed, 1, "a runner's mis-tapped hand-over could not be undone");
  const row = api.db.prepare("SELECT shop,status,hasfile FROM jobs WHERE id=?").get(id);
  assert.equal(row.shop, "printed");
  assert.equal(row.status, "taken");
  assert.equal(row.hasfile, 1);
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/file`, { token: a })).status, 200, "the restored print has no file to read");
});

test("the file route only answers a GET", { skip }, async () => {
  const api = await load();
  const a = await signIn(api, "aarav");
  const { id } = await post(api, a);
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/file`, { token: a })).status, 200);
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/file`, { method: "POST", token: a })).status, 404, "a POST to the file route was answered with the file");
});

test("/api/hide answers with the list it actually stored", { skip }, async () => {
  const api = await load();
  const a = await signIn(api, "aarav");
  let last = null;
  for (let i = 0; i < 401; i++) last = await json(await req(api, api.ctx, "/api/hide", { method: "POST", token: a, body: { id: "h" + i } }));
  const stored = api.db.prepare("SELECT hide FROM users WHERE id='aarav'").get().hide.split(",");
  assert.equal(stored.length, 400);
  assert.deepEqual(last.hide, stored, "the reply listed an id the row no longer hides");
});

test("the ledger's person sheet does not shadow the T it calls", () => {
  const ledger = src("pages/ledger.js");
  const start = ledger.indexOf("function person(");
  const body = ledger.slice(start, ledger.indexOf("async function receive("));
  assert.ok(start > 0 && body.length, "person() not found in pages/ledger.js");
  assert.ok(!/const\s+T\s*=/.test(body), "person() shadows the imported T(), and its page-count fallback calls the local one");
});
