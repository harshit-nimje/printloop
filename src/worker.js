// PrintLoop API: see BACKEND.md for the route table, which is now generated from this file. auth (college Google SSO, email-code fallback), groups, jobs, file storage (KV), realtime + WebRTC signalling (Durable Object)
import { ITEMS, L, T, KEEP, STUN } from "../pages/core.js";
import { handleTodo } from "./todo.js";
import { createJob, editJob, postingBlock, EDIT_WINDOW, actOn, attachRun, preload, pj, paysOf, row, share, cost, wantsOf } from "./jobs.js";
import { looks } from "./sniff.js";
import { ready, ensure } from "./schema.js";
import { overLimit } from "./limit.js";
import { sha } from "./crypto.js";
import { pushEvent, pushReady } from "./push.js";
import { hubPingMany } from "./hub.js";
import { sendCode, GOOGLE_TOKEN } from "./mail.js";
import { scheduled, sweep } from "./cron.js";
import { publicRoutes } from "./routes/public.js";
import { profilePut, profileRest } from "./routes/profile.js";
import { stateRoutes } from "./routes/state.js";
import { fileRoutes } from "./routes/files.js";
import { jobRoutes } from "./routes/jobs.js";
import { deskRoutes } from "./routes/desk.js";
import { shopRoutes } from "./routes/shop.js";
import { putFile, getFile, delFile, fileStore } from "./files.js";
import { VER } from "../pages/version.js";
import { LEASE_SEND } from "../pages/rules.js";
// wrangler binds the Durable Object by its class name on the main module
export { Hub } from "./hub.js";
/* 6.10.0 — which URL Google is told to return to.
   Google prints the HOST of the redirect URI on "Choose an account to continue to …" whenever the app's brand is
   unverified, and a brand cannot be verified without a domain you own. So the app lived on printloop.pages.dev and
   the sign-in screen said harshitnimje08.workers.dev — the owner's personal Cloudflare account, which is the one
   thing a student is being asked to trust.
   Set OAUTH_REDIRECT to a URL on the site the students actually use and that host is what they see. The file
   behind it (pages/auth/callback.html) is a forwarder: Google's code is passed straight on to this worker, so
   nothing about the exchange changes — only the host on the consent screen. Unset, this is exactly what it was. */
const redirectUri = (env, url) => String(env.OAUTH_REDIRECT || "").trim() || url.origin + "/api/auth/google/callback";

const GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_ISS = ["accounts.google.com", "https://accounts.google.com"];
const BRANCHES = ["COMP", "IT", "EXTC", "MECH", "AIDS"], YEARS = ["FE", "SE", "TE", "BE"], DIVS = ["A", "B", "C", "D"]; // edit to match SFIT
const DOMAIN = /^[a-z0-9._-]+@student\.sfit\.ac\.in$/, UPI = /^[\w.\-]{2,}@[\w.]{2,}$/;
const { RB, RB2, RC, RC2, CAP } = L, MAXFILE = 20 * 1024 * 1024;
// a file lives as long as its job can: until KEEP after the due time, plus an hour of slack for the hourly cron
const ttl = (due, now) => Math.ceil((due + KEEP - now) / 1000) + 3600;
const SESSION = 90 * 864e5; // one length for both sign-in doors
// how many times a receiver may open the same share code: one link that drops is not the end of the code,
// and the room still holds two sockets, so only one receiver is ever in it at a time
const SHARE_JOINS = 3;

const meOut = u => ({ id: u.id, email: u.email, name: u.name, upi: u.upi, branch: u.branch, yr: u.yr, sec: u.sec, gid: u.gid, batch: u.batch || null, pfpAt: u.pfp_at || 0, roll: u.roll || "" });
const BATCHES = [1, 2, 3], SELF_GAP = 30 * 864e5; // one name change and one batch change a month, no admin
const batchOf = v => BATCHES.includes(+v) ? +v : null;
// 6.3.3 — the migration that adds pfp / hide / name_at / batch_at is run by hand, so a worker can be live before
// it lands. A write to a column that is not there yet must not 500 the profile page: it falls back to the columns
// that have always existed, and the two new features say so instead of throwing.
const colMiss = e => /no such column/i.test(String((e && e.message) || e));

// where to send the browser back to: only an origin we actually serve
// 6.8.0 — this used to fall back to "*", so an unset ALLOW_ORIGIN accepted any return= URL and the login code
// (#login=lc_…) was handed to whatever site asked for it, where it could be swapped for a session inside its
// 120 seconds. A missing variable is a config slip, and a config slip must not become an account takeover.
const HOME = "https://printloop.pages.dev";
function safeReturn(req, env, url) {
  const allow = (env.ALLOW_ORIGIN || HOME).split(",").map(s => s.trim()).filter(Boolean);
  const want = url.searchParams.get("return") || "";
  try { const u = new URL(want); if (allow.includes(u.origin)) return u.origin + u.pathname } catch { }   // "*" is a CORS setting, never a return URL
  const fallback = allow.find(a => a !== "*") || HOME;
  return fallback.replace(/\/$/, "") + "/";
}
// Drive grants live in D1, not KV: KV caches a missing key for up to a minute, and the app always asks for the
// grant (miss) just before the student goes to Google, so the fresh grant read back as missing and it asked again.
// The table makes itself, so no one has to run a migration; a grant saved in KV by the first version moves over once.
const grantPut = async (env, uid, rt) => { await ready(env, "drive"); await env.DB.prepare("INSERT OR REPLACE INTO drive_grants(uid,rt,created) VALUES(?,?,?)").bind(uid, rt, Date.now()).run() };
const grantDel = async (env, uid) => { await ready(env, "drive"); await env.DB.prepare("DELETE FROM drive_grants WHERE uid=?").bind(uid).run() };
// 6.16.8 — the same lesson, for the two values that gate a login. KV caches a miss for up to a minute, and the
// callback reads the state it wrote seconds earlier in another colo: that is a sign-in that fails and cannot be
// retried, because the read deletes what it found. One row in D1, read once, deleted on read.
let hoTbl = null;
const hoDB = env => hoTbl ??= env.DB.prepare("CREATE TABLE IF NOT EXISTS handoff(k TEXT PRIMARY KEY, v TEXT NOT NULL, exp INTEGER)").run().catch(e => { hoTbl = null; throw e });
const handoffPut = async (env, k, v, sec) => { await hoDB(env); await env.DB.prepare("INSERT OR REPLACE INTO handoff(k,v,exp) VALUES(?,?,?)").bind(k, v, Date.now() + sec * 1000).run() };
// 8.1.6 — one statement: a read then a delete let two requests racing on one login code both read it (two sessions)
async function handoffTake(env, k) {
  await hoDB(env);
  const r = await env.DB.prepare("DELETE FROM handoff WHERE k=? RETURNING v, exp").bind(k).first();
  return r && r.exp > Date.now() ? r.v : null;
}
async function grantGet(env, uid) {
  await ready(env, "drive");
  const row = await env.DB.prepare("SELECT rt FROM drive_grants WHERE uid=?").bind(uid).first();
  if (row) return row.rt;
  const old = await env.FILES.get("dt:" + uid);
  if (old) { await grantPut(env, uid, old); await env.FILES.delete("dt:" + uid) }
  return old;
}
const back = (env, ret, err, lc, drive) => {
  const first = (env.ALLOW_ORIGIN || "").split(",").map(s => s.trim()).find(a => a && a !== "*") || HOME;
  const to = (ret || first.replace(/\/$/, "") + "/").replace(/#.*$/, "");
  const h = lc ? "#login=" + lc : drive ? "#drive=" + drive : err ? "#autherr=" + err : "";
  return new Response(null, { status: 302, headers: { location: to + h, "cache-control": "no-store" } });
};

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const allow = (env.ALLOW_ORIGIN || HOME).split(",").map(s => s.trim()).filter(Boolean);
    const ro = req.headers.get("origin") || "";
    const origin = allow.includes("*") ? "*" : (allow.includes(ro) ? ro : allow[0] || "*");
    const cors = { "access-control-allow-origin": origin, "access-control-allow-headers": "authorization,content-type", "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS", "access-control-max-age": "86400", "vary": "origin" };
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    const J = (o, s = 200, extra = {}) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...cors, ...extra } });
    const pings = new Map();
    try {
      const p = url.pathname, ip = req.headers.get("cf-connecting-ip") || "0", now = Date.now();
      // 8.1.7 — ensure(), not ready(): this runs on every /api/ request from every cold isolate, and a DDL failure
      // here used to 500 whichever request happened to wake the isolate.
      if (p.startsWith("/api/")) await ensure(env, "pp");   // 5.23's jobs.pp, added before anything reads it
      const hub = name => env.HUB.get(env.HUB.idFromName(name));
      // a socket only reaches a tab that is open; the push fan-out is what reaches a phone in a pocket.
      // Both hang off this one helper so no call site has to remember to do either.
      // 8.1.6 — socket events are held until the request ends and go out as one call per class: a desk marking thirty
      // files, or a runner taking a batch, made a Durable Object call per file, and past the free plan's subrequest
      // budget the rest failed in silence, which is a feed that did not move until the next poll.
      const ping = (gid, ev) => { if (!pings.has(gid)) pings.set(gid, []); pings.get(gid).push(ev); ctx.waitUntil(pushEvent(env, ev)); };
      const recent = async (k, win) => (await env.DB.prepare("SELECT COUNT(*) n FROM rl WHERE k=? AND ts>?").bind(k, now - win).first()).n;
      // counts and records in one statement (src/limit.js): atomic, and a refused request writes nothing
      const limit = (k, max, win) => overLimit(env, k, max, win, now);
      const qt = url.searchParams.get("t") || "";
      // a ws ticket may ride in a socket URL (that is what tickets are for); a session token may not,
      // because query strings land in logs, history and referrers
      const tk = (req.headers.get("authorization") || "").replace(/^Bearer /, "") || (qt.startsWith("wt_") && p.startsWith("/ws/") ? qt : "");
      let me = null;
      // a ws ticket is stored as hash("ws:"+ticket), so it opens sockets only and never works as a session
      const wsTk = tk.startsWith("wt_");
      if (tk && (!wsTk || p.startsWith("/ws/"))) me = await env.DB.prepare("SELECT u.* FROM sessions s JOIN users u ON u.id=s.uid WHERE s.hash=? AND s.exp>?").bind(await sha(wsTk ? "ws:" + tk : tk), now).first();
      // 6.17.2 — a ticket is one socket. It rides in a URL, so it lands in logs, and it lives two minutes: reusable,
      // one account could open 500 group sockets and every other student's /ws/g would get a 503. Consumed here,
      // before any socket route runs. (Every socket asks for its own ticket, so a reconnect is unaffected.)
      if (wsTk && me && p.startsWith("/ws/") && !(await env.DB.prepare("DELETE FROM sessions WHERE hash=?").bind(await sha("ws:" + tk)).run()).meta.changes) return J({ error: "Sign in", reconnect: true }, 401);

      // One object holding this file's whole top-level scope, so a route module needs no import from here and
      // there is no cycle to reason about. It is a long list on purpose: moving ninety helpers into their own
      // modules would be a bigger change than the split it enables, and every name in here is already in scope
      // at this point in the request.
      //
      // 7.25.0 — the list had grown 26 keys that no route reads (CE, PP, SH, bill, check, costOf, payersOf, payLog,
      // hubPing, pushEvent, pushTo, handleTodo, runDueReminders, runDueRules, sweepFiles, tidy, watchdog, L, HOME,
      // OVER, LEASE_TAKE, DONE_KEEP, SENDERS, qt, swept, origin): this file calls those itself, and every one of
      // them was a name a route could destructure into `undefined` without a word. They are gone, the four groups
      // below are what a route may actually ask for, and test/wiring.test.mjs now fails CI if the bag and the
      // routes disagree in either direction — a key nobody reads, or a route reading a key that is not here.
      const c = {
        // the request, and the four ways to answer it
        env, req, url, p, ip, now, me, ctx, J, cors, limit, recent, ping, hub, tk, wsTk,
        // the rules: what a print costs, who may act on it, who sees it
        BATCHES, BRANCHES, CAP, DIVS, DOMAIN, EDIT_WINDOW, ITEMS, KEEP, LEASE_SEND, MAXFILE,
        RB, RB2, RC, RC2, SELF_GAP, SESSION, SHARE_JOINS, STUN, T, UPI, VER, YEARS,
        actOn, attachRun, batchOf, colMiss, cost, createJob, editJob, looks,
        paysOf, pj, postingBlock, preload, row, share, wantsOf,
        // bytes, and the two clocks a page runs on
        delFile, ensure, fileStore, getFile, iceCache, maySweep, putFile, ready, sweep, ttl,
        // sign-in: the Google doors, the handoffs and the Drive grant
        GOOGLE_AUTH, GOOGLE_ISS, GOOGLE_TOKEN, back, grantDel, grantGet, grantPut,
        handoffPut, handoffTake, meOut, pushReady, redirectUri, safeReturn, sendCode,
      };
      { const r = await publicRoutes(c); if (r) return r }   // before the gate: /ws/* must answer before we ask who you are
      // 7.0.0 — the shop desk is not a student and has no session: it signs in with its own PIN and carries a
      // staff key, so its routes answer before the class gate. /api/shop/* here are the student's two calls into
      // that flow (hand a print over, quote the UPI reference) and read `me` themselves.
      { const r = await deskRoutes(c); if (r) return r }
      { const r = await shopRoutes(c); if (r) return r }
      if (!me) return J({ error: "Please sign in" }, 401);
      if (p === "/api/todo" || p.startsWith("/api/todo/")) {
        // todo.js builds its own responses: without CORS the browser drops every reply from another origin
        const r = await handleTodo(req, env, me), hd = new Headers(r.headers);
        for (const k in cors) hd.set(k, cors[k]);
        return new Response(r.body, { status: r.status, headers: hd });
      }
      { const r = await profilePut(c); if (r) return r }
      if (!me.gid) return J({ error: "Finish your profile" }, 403);
      const gid = me.gid;   // class and batch are fixed once joined; a change is a request an admin approves
      c.gid = gid;
      // after the class gate: every one of these may assume a signed-in student with a class
      for (const h of [profileRest, stateRoutes, fileRoutes, jobRoutes]) { const r = await h(c); if (r) return r }
      return J({ error: "Not found" }, 404);
    } catch (e) {
      console.error("printloop", req.method, new URL(req.url).pathname, e && e.stack || e);
      return new Response(JSON.stringify({ error: "Server error" }), { status: 500, headers: { "content-type": "application/json", "access-control-allow-origin": origin } });
    } finally {
      for (const [gid, evs] of pings) ctx.waitUntil(hubPingMany(env, gid, evs).catch(e => console.error("hub", e && e.message)));
    }
  },
  scheduled,
};

// one sweep per isolate every 20 seconds: /api/state is polled by the whole class, and a write per poll
// would cost more than the feature is worth
const iceCache = new WeakMap(); // one credential set per isolate for 10 minutes
const swept = new WeakMap();
const maySweep = env => { const gap = env.SWEEP_GAP_MS == null ? 20000 : Number(env.SWEEP_GAP_MS), t = swept.get(env) || 0, n = Date.now(); if (n - t < gap) return false; swept.set(env, n); return true };

