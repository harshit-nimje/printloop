// 7.27.0 — the audit's fixes: a private print's shop news stays private, and an edit keeps the page-count flag,
// loses to a classmate who joined first, and gives a new file the job's own lifetime.
import test from "node:test";
import assert from "node:assert/strict";
import { hasSqlite, makeEnv, req, json, PDF } from "./harness.mjs";
import { KEEP } from "../pages/core.js";

const skip = hasSqlite ? false : "run `npm i -D better-sqlite3` to test the backend";

async function load() {
  const { env, db, kv, ctx } = makeEnv();
  Object.assign(env, { DESK_PIN: "4242", SHOP_UPI: "xerox@sfit", SHOP_NAME: "SFIT Xerox" });
  const pings = [];   // every URL the worker sends a hub event to
  env.HUB = { idFromName: n => n, get: name => ({ fetch: async (u, o) => { if (!String(u).includes("/ping")) return new Response("ok");
    // 8.1.6 — one ?many=1 call carries every event of a request, each with its own audience: split it back out
    if (String(u).includes("many=1")) for (const ev of JSON.parse(o.body)) pings.push({ name, url: "https://h/ping" + (ev.u ? "?u=" + ev.u.join(",") : ev.b ? "?b=" + ev.b : ""), body: JSON.stringify(ev) });
    else pings.push({ name, url: String(u), body: o && o.body }); return new Response("ok") } }) };
  const w = await import("../src/worker.js");
  return { default: w.default, env, ctx, db, kv, pings };
}
async function signup(api, email) {
  api.db.prepare("INSERT OR IGNORE INTO users(id,email,created) VALUES(?,?,0)").run(email.split("@")[0] + "-id", email);
  const o = await json(await req(api, api.ctx, "/api/otp", { method: "POST", body: { email } }));
  const v = await json(await req(api, api.ctx, "/api/verify", { method: "POST", body: { email, code: o.dev_code } }));
  await req(api, api.ctx, "/api/profile", { method: "PUT", token: v.token, body: { batch: 1, name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "TE", sec: "A" } });
  return v.token;
}
async function post(api, token, meta, bytes = PDF(), type = "application/pdf") {
  const fd = new FormData();
  fd.append("meta", JSON.stringify({ pages: 4, dueH: 4, copies: 1, note: "", ...meta }));
  fd.append("file", new Blob([bytes], { type }), meta.file);
  return json(await req(api, api.ctx, "/api/jobs", { method: "POST", token, body: fd, raw: true }));
}

test("a private print at the shop: every event about it reaches its owner only, never the class", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "priv@student.sfit.ac.in");
  const { id } = await post(api, a, { file: "secret.pdf", vis: "self" });
  api.pings.length = 0;
  assert.equal((await json(await req(api, api.ctx, "/api/shop/send", { method: "POST", token: a, body: { id } }))).status, 200);
  await req(api, api.ctx, "/api/shop/utr", { method: "POST", token: a, body: { id, utr: "UTR12345" } });
  const d = (await json(await req(api, api.ctx, "/api/desk/login", { method: "POST", body: { pin: "4242" } }))).token;
  await req(api, api.ctx, "/api/desk/mark", { method: "POST", token: d, body: { ids: [id], to: "printed" } });
  await req(api, api.ctx, "/api/shop/collect", { method: "POST", token: a, body: { id } });
  await req(api, api.ctx, "/api/desk/mark", { method: "POST", token: d, body: { ids: [id], to: "collected" } });
  // 8.1.16 — the hand-over deleted the bytes, so the undo is refused and fires no event: five, not six
  const un = await json(await req(api, api.ctx, "/api/desk/undo", { method: "POST", token: d, body: { ids: [id] } }));
  assert.equal(un.changed, 0, "undo put back a print whose file went with the hand-over");
  const cls = api.pings.filter(p => p.name.startsWith("g:") && p.name !== "g:desk");
  assert.ok(cls.length >= 5, "the shop events did not fire: " + cls.length);
  for (const p of cls) assert.match(p.url, /\?u=priv-id$/, `${JSON.parse(p.body).k} went to the whole class: ${p.url}`);
});

test("an edit keeps 'count not verified' on a file the server cannot read", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "unv2@student.sfit.ac.in");
  const doc = new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...new TextEncoder().encode("a .docx body the worker cannot count")]);
  const { id } = await post(api, a, { file: "essay.docx", pages: 1 }, doc, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  const flag = () => api.db.prepare("SELECT unverified FROM jobs WHERE id=?").get(id).unverified;
  assert.equal(flag(), 1);
  const ed = await json(await req(api, api.ctx, "/api/jobs/" + id, { method: "PATCH", token: a, body: { note: "typo fixed" } }));
  assert.equal(ed.status, 200, JSON.stringify(ed));
  assert.equal(flag(), 1, "fixing the note cleared the flag");
  // a new PDF the server can count clears it
  const fd = new FormData();
  fd.append("meta", JSON.stringify({ file: "essay.pdf" }));
  fd.append("file", new Blob(["%PDF-1.4\n/Type /Page\n%\0"], { type: "application/pdf" }), "essay.pdf");
  assert.equal((await json(await req(api, api.ctx, "/api/jobs/" + id, { method: "PATCH", token: a, body: fd, raw: true }))).status, 200);
  assert.equal(flag(), 0, "a counted PDF stayed unverified");
});

test("an edit loses to a classmate who joined after it read the row, and the old file stays", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "race@student.sfit.ac.in");
  const { id } = await post(api, a, { file: "race.pdf", pages: 2 });
  const prep = api.env.DB.prepare;
  api.env.DB.prepare = sql => {
    // the +1 lands between editJob's read and its write
    if (/^UPDATE jobs SET file=/.test(sql)) api.db.prepare("UPDATE jobs SET wants='{\"b-id\":1}' WHERE id=?").run(id);
    return prep(sql);
  };
  const fd = new FormData();
  fd.append("meta", JSON.stringify({ file: "new.pdf", pages: 40 }));
  fd.append("file", new Blob([PDF()], { type: "application/pdf" }), "new.pdf");
  const ed = await json(await req(api, api.ctx, "/api/jobs/" + id, { method: "PATCH", token: a, body: fd, raw: true }));
  api.env.DB.prepare = prep;
  assert.equal(ed.status, 409, JSON.stringify(ed));
  assert.equal(api.db.prepare("SELECT pages FROM jobs WHERE id=?").get(id).pages, 2, "the joiner was repriced");
});

test("a new file on an edit lives as long as the job does", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "ttl@student.sfit.ac.in");
  const { id } = await post(api, a, { file: "long.pdf", dueH: 72 });
  const fd = new FormData();
  fd.append("meta", JSON.stringify({ file: "long2.pdf" }));   // no dueH: the deadline does not move
  fd.append("file", new Blob([PDF()], { type: "application/pdf" }), "long2.pdf");
  assert.equal((await json(await req(api, api.ctx, "/api/jobs/" + id, { method: "PATCH", token: a, body: fd, raw: true }))).status, 200);
  const due = api.db.prepare("SELECT due FROM jobs WHERE id=?").get(id).due;
  assert.ok(api.kv.get("f:" + id).exp >= due + KEEP, "the new file expires while the job is still in the feed");
});

// 8.1.6 — a new file with no `pages` in the body is floored at the pages it holds, like a post. It used to keep the
// old count and be marked verified, so a 40-page PDF went out at a 1-page price.
test("an edit with a new file and no page count is priced on the new file", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "floor@student.sfit.ac.in");
  const { id } = await post(api, a, { file: "one.pdf", pages: 1 });
  const big = new TextEncoder().encode("%PDF-1.4\n" + "<< /Type /Page >>\n".repeat(40));
  const fd = new FormData();
  fd.append("meta", JSON.stringify({ file: "forty.pdf" }));
  fd.append("file", new Blob([big], { type: "application/pdf" }), "forty.pdf");
  const r = await json(await req(api, api.ctx, "/api/jobs/" + id, { method: "PATCH", token: a, body: fd, raw: true }));
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal(api.db.prepare("SELECT pages FROM jobs WHERE id=?").get(id).pages, 40, "the new file kept the old page count");
});
