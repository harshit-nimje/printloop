// Test harness: a real SQLite behind the D1 API, plus KV and Durable Object stubs.
// Node 20 has no built-in SQLite, so this needs `npm i -D better-sqlite3`. Skips cleanly if absent.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
let DB = null;
// better-sqlite3 needs Node 20; newer Node has node:sqlite built in with the same prepare/run/get/all shape
// ENGINE says which one ran, so a quiet fallback is visible: test/engine.test.mjs fails CI if it is not better-sqlite3.
export let ENGINE = "none";
try { const M = (await import("better-sqlite3")).default; new M(":memory:"); DB = M; ENGINE = "better-sqlite3" } catch { try { DB = (await import("node:sqlite")).DatabaseSync; ENGINE = "node:sqlite" } catch { } }
export const hasSqlite = !!DB;
// node:sqlite has no .transaction(); give it the better-sqlite3 shape so a test written against either one runs on both
const withTransaction = db => db.transaction ? db : Object.assign(db, {
  transaction: fn => (...a) => { db.exec("BEGIN"); try { const r = fn(...a); db.exec("COMMIT"); return r } catch (e) { db.exec("ROLLBACK"); throw e } },
});

const bind = a => a.map(v => v === undefined ? null : (typeof v === "boolean" ? (v ? 1 : 0) : v));

export function makeEnv({ devOtp = "1", google = false } = {}) {
  const db = withTransaction(new DB(":memory:"));
  db.exec(readFileSync(join(here, "..", "schema.sql"), "utf8"));
  const stmt = sql => {
    if (/;\s*\S/.test(sql.trim())) throw new Error("D1 takes one statement per prepare: " + sql.slice(0, 60));
    const s = { args: [] };
    s.bind = (...a) => { s.args = a.length === 1 && Array.isArray(a[0]) ? a[0] : a; if (s.args.length > 100) throw new Error("D1_ERROR: too many SQL variables"); return s };   // D1 stops at 100 per query; SQLite does not
    s.first = async () => db.prepare(sql).get(...bind(s.args)) ?? null;
    s.all = async () => ({ results: db.prepare(sql).all(...bind(s.args)), success: true });
    s.run = async () => { const r = db.prepare(sql).run(...bind(s.args)); return { success: true, meta: { changes: r.changes, last_row_id: r.lastInsertRowid } } };
    s._sql = sql;
    return s;
  };
  const kv = new Map();
  const env = {
    ALLOW_ORIGIN: "https://printloop.pages.dev",
    DEV_OTP: devOtp,
    DEV_OTP_HOST: "api.test",   // the one host the harness is allowed to read a login code on
    DB: { prepare: stmt, batch: async list => Promise.all(list.map(x => /^\s*(SELECT|WITH)|\bRETURNING\b/i.test(x._sql) ? x.all() : x.run())) },   // D1 answers a SELECT or a RETURNING in a batch with its rows
    FILES: {
      async put(k, v, o = {}) { kv.set(k, { v, meta: o.metadata, exp: o.expirationTtl ? Date.now() + o.expirationTtl * 1000 : 0 }) },
      async get(k) { const e = kv.get(k); return e && (!e.exp || e.exp > Date.now()) ? e.v : null },
      async getWithMetadata(k) { const e = kv.get(k); return e && (!e.exp || e.exp > Date.now()) ? { value: e.v, metadata: e.meta } : { value: null, metadata: null } },
      async delete(k) { kv.delete(k) },
    },
    HUB: { idFromName: n => n, get: () => ({ fetch: async () => new Response("ok") }) },
  };
  if (google) { env.GOOGLE_CLIENT_ID = "test-client.apps.googleusercontent.com"; env.GOOGLE_CLIENT_SECRET = "test-secret" }
  return { env, db, kv, ctx: { waitUntil() { } } };
}

export const req = (api, _ctx, path, { method = "GET", token, body, headers = {}, raw } = {}) => {
  const h = { ...headers };
  if (token) h.authorization = "Bearer " + token;
  let b = body;
  if (body && !raw) { h["content-type"] = "application/json"; b = JSON.stringify(body) }
  return api.default.fetch(new Request("https://api.test" + path, { method, body: b, headers: h }), api.env, api.ctx);
};
export const json = async r => ({ status: r.status, ...(await r.json().catch(() => ({}))) });

export const PDF = () => new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0x00, 0x00, 0x00, 0x00]);
