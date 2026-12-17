// PrintLoop API: see BACKEND.md for the route table, which is now generated from this file. auth (college Google SSO, email-code fallback), groups, jobs, file storage (KV), realtime + WebRTC signalling (Durable Object)
import { ITEMS, L, T, bill, cost as costOf, KEEP, DONE_KEEP, STUN } from "../pages/core.js";
import { CE, SH, PP } from "./lib/price-sql.js";
import { handleTodo, runDueRules, runDueReminders } from "./todo.js";
import { createJob, editJob, postingBlock, EDIT_WINDOW } from "./jobs.js";
import { pdfPages } from "./pdf.js";
import { looks } from "./sniff.js";
import { ready, ensureIndexes } from "./schema.js";
import { overLimit } from "./limit.js";
import { enc, sha, b64u } from "./crypto.js";
import { sees, aud } from "./visibility.js";
import { pushEvent, pushReady, pushTo } from "./push.js";
import { publicRoutes } from "./routes/public.js";
import { profilePut, profileRest } from "./routes/profile.js";
import { stateRoutes } from "./routes/state.js";
import { fileRoutes } from "./routes/files.js";
import { jobRoutes } from "./routes/jobs.js";
import { deskRoutes } from "./routes/desk.js";
import { shopRoutes } from "./routes/shop.js";

import { putFile, getFile, delFile, fileStore, sweepFiles } from "./files.js";
import { VER } from "../pages/version.js";
import { LEASE_TAKE, LEASE_SEND, OVER, check } from "../pages/rules.js";
/* 6.10.0 — which URL Google is told to return to.
   Google prints the HOST of the redirect URI on "Choose an account to continue to …" whenever the app's brand is
   unverified, and a brand cannot be verified without a domain you own. So the app lived on printloop.pages.dev and
   the sign-in screen said harshitnimje08.workers.dev — the owner's personal Cloudflare account, which is the one
   thing a student is being asked to trust.
   Set OAUTH_REDIRECT to a URL on the site the students actually use and that host is what they see. The file
   behind it (pages/auth/callback.html) is a forwarder: Google's code is passed straight on to this worker, so
   nothing about the exchange changes — only the host on the consent screen. Unset, this is exactly what it was. */
const redirectUri = (env, url) => String(env.OAUTH_REDIRECT || "").trim() || url.origin + "/api/auth/google/callback";

const GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth", GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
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

export class Hub {
  constructor(state) { this.s = state }
  async fetch(req) {
    const u = new URL(req.url);
    if (u.pathname === "/count") return new Response(String(this.s.getWebSockets("d").length)); // sockets in this room, PC included
    // a batch-only print is news for that batch alone: its sockets carry a "b<n>" tag
    // a private print is news for its owner and runner alone: every class socket also carries a "u<id>" tag
    if (u.pathname === "/ping") {
      const m = await req.text(), b = u.searchParams.get("b"), us = u.searchParams.get("u");
      const ws = us != null ? us.split(",").filter(Boolean).flatMap(id => this.s.getWebSockets("u" + id)) : this.s.getWebSockets(b ? "b" + b : undefined);
      for (const w of ws) try { w.send(m) } catch { }
      return new Response("ok");
    }
    if (req.headers.get("Upgrade") !== "websocket") return new Response("ws only", { status: 426 });
    const k = u.searchParams.get("k") === "d" ? "d" : "g";
    if (k === "d" && this.s.getWebSockets("d").length >= 2) return new Response("room full", { status: 409 });
    if (k === "g" && this.s.getWebSockets("g").length >= 500) return new Response("too many", { status: 503 });
    const [c, sv] = Object.values(new WebSocketPair());
    const others = this.s.getWebSockets("d");
    this.s.acceptWebSocket(sv, k === "g" ? ["g", "b" + (u.searchParams.get("b") | 0), "u" + (u.searchParams.get("u") || "")] : [k]);
    if (k === "d" && others.length) { sv.send('{"t":"peer"}'); for (const w of others) try { w.send('{"t":"peer"}') } catch { } }
    return new Response(null, { status: 101, webSocket: c });
  }
  webSocketMessage(ws, m) {
    if (!this.s.getTags(ws).includes("d")) return; // group sockets are server-push only
    for (const w of this.s.getWebSockets("d")) if (w !== ws) try { w.send(m) } catch { }
  }
  webSocketClose(ws) {
    if (!this.s.getTags(ws).includes("d")) return;
    for (const w of this.s.getWebSockets("d")) if (w !== ws) try { w.send('{"t":"left"}') } catch { }
  }
  webSocketError(ws) { try { this.webSocketClose(ws) } catch { } }
}

/* ---- money rules: one source, pages/core.js. A DB row keeps wants as JSON text, so parse it first ---- */
const wantsOf = j => { try { return JSON.parse(j.wants || "{}") } catch { return {} } };
// who owes the runner money on a row: the owner and every +1 classmate, never the runner themselves
const payersOf = j => { const w = wantsOf(j), out = j.owner === j.runner ? [] : [j.owner]; for (const u of Object.keys(w)) if (u !== j.owner && u !== j.runner) out.push(u); return out };
const row = j => ({ ...j, colour: !!j.colour, wants: wantsOf(j) });
const share = (j, u) => bill(row(j), u).total;
const cost = j => costOf(row(j));
// `_done` is when the last payer paid. It travels inside the pays JSON so an existing
// database needs no schema change; it is stripped before anything leaves the server.
const paysOf = r => { try { const p = JSON.parse(r.pays || "{}"), d = +p._done || null; delete p._done; return [p, d] } catch { return [{}, null] } };
// jobs.pp arrived in 5.23. The worker deploys on merge, the SQL is run by hand, and a missing column would fail
// every insert and every take in between — so the worker adds it itself, once per isolate, and remembers.
// `pj(row, meId)` — the second argument is the VIEWER'S USER ID, never the user object. Every call site passes an
// id; passing the object made `runner !== me` always true and `wantsOf(r)[me]` the key "[object Object]", so the
// one field that depends on the viewer (`upi`) was silently null instead of wrong. 7.25.0.
const pj = (r, meId) => { const [pays, done] = paysOf(r); return ({ id: r.id, batch: r.batch || null, owner: r.owner, file: r.file, pages: r.pages, due: r.due, colour: !!r.colour, two: !!r.two, size: r.size || null, copies: r.copies, note: r.note, status: r.status, runner: r.runner, sent: !!r.sent, wants: wantsOf(r), pp: r.pp ?? null, amt: r.amt, hasfile: !!r.hasfile, pays, done, lease: r.lease || null, run: r.run_id || null, created: r.created, edited: r.edited || null, vis: r.vis || null, shop: r.shop || "", unverified: !!r.unverified, upi: r.status === "printed" && r.runner !== meId && (r.owner === meId || wantsOf(r)[meId]) ? r.rupi : null }) };
/* ---- code email: try each free sender in turn, so one provider's daily cap (Brevo 300, Gmail ~500, Mailjet 200) isn't the app's.
   A sender without its secrets is skipped. ---- */
const SENDERS = [
  ["brevo", env => env.BREVO_API_KEY, (env, to, subject, text) => fetch("https://api.brevo.com/v3/smtp/email", { method: "POST", headers: { "api-key": env.BREVO_API_KEY, "content-type": "application/json" }, body: JSON.stringify({ sender: { email: env.MAIL_FROM, name: "PrintLoop" }, to: [{ email: to }], subject, textContent: text }) })],
  // Gmail API as the account that granted the refresh token (gmail.send scope); the client defaults to the sign-in one
  ["gmail", env => env.GMAIL_REFRESH_TOKEN, async (env, to, subject, text) => {
    const t = await fetch(GOOGLE_TOKEN, { method: "POST", body: new URLSearchParams({ client_id: env.GMAIL_CLIENT_ID || env.GOOGLE_CLIENT_ID, client_secret: env.GMAIL_CLIENT_SECRET || env.GOOGLE_CLIENT_SECRET, refresh_token: env.GMAIL_REFRESH_TOKEN, grant_type: "refresh_token" }) });
    if (!t.ok) return t;
    const raw = b64u(enc.encode(`To: ${to}\r\nSubject: ${subject}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${text}`));
    return fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", { method: "POST", headers: { authorization: "Bearer " + (await t.json()).access_token, "content-type": "application/json" }, body: JSON.stringify({ raw }) });
  }],
  // Mailjet (~200/day free); MAIL_FROM must also be a verified sender there
  ["mailjet", env => env.MJ_KEY && env.MJ_SECRET, (env, to, subject, text) => fetch("https://api.mailjet.com/v3.1/send", { method: "POST", headers: { authorization: "Basic " + btoa(env.MJ_KEY + ":" + env.MJ_SECRET), "content-type": "application/json" }, body: JSON.stringify({ Messages: [{ From: { Email: env.MAIL_FROM, Name: "PrintLoop" }, To: [{ Email: to }], Subject: subject, TextPart: text }] }) })],
];
async function sendCode(env, to, code) {
  const subject = code + " is your PrintLoop code", text = `Your PrintLoop code is ${code}. It expires in 10 minutes. If you didn't ask for it, ignore this email.`;
  for (const [name, ready, send] of SENDERS) {
    if (!ready(env)) continue;
    try { const r = await send(env, to, subject, text); if (r.ok) return true; console.error(name, r.status, await r.text().catch(() => "")) }
    catch (err) { console.error(name, err) }
  }
  return false;
}
/* 6.15.0 — an alert, not a log.
   `wrangler tail` only helps while somebody is watching it, and the failures that matter here are the quiet ones:
   D1 refusing writes, the file store unreachable, or a TURN key that was never set so every cross-network transfer
   fails while the app looks fine. Once an hour the cron asks the same questions /api/health answers and emails
   WORKER_ALERT_TO when one of them is bad. The cooldown lives in KV, so a broken hour is one email, not sixty. */
async function watchdog(env, now) {
  const bad = [];
  try { await env.DB.prepare("SELECT 1 x").first() } catch (e) { bad.push("D1: " + (e && e.message)) }
  try { await env.FILES.get("health") } catch (e) { bad.push("KV: " + (e && e.message)) }
  if (env.R2) { try { await env.R2.list({ limit: 1 }) } catch (e) { bad.push("R2: " + (e && e.message)) } }
  if (!(env.TURN_KEY_ID && env.TURN_KEY_TOKEN)) bad.push("TURN: not configured — a transfer between two networks will fail");
  const to = env.WORKER_ALERT_TO;
  if (!bad.length) { try { await env.FILES.delete("al:last") } catch (_) { } return }   // recovered: re-arm
  console.error("watchdog", bad.join(" | "));
  if (!to) return;                                                                      // logged, nobody to tell
  try { if (await env.FILES.get("al:last")) return } catch (_) { }                       // already told this hour
  try { await env.FILES.put("al:last", String(now), { expirationTtl: 3600 }) } catch (_) { }
  const subject = "PrintLoop: " + bad.length + (bad.length === 1 ? " problem" : " problems");
  const text = "Checked at " + new Date(now).toISOString() + ".\n\n" + bad.map(b => "- " + b).join("\n") +
    "\n\nHealth: " + (env.ALLOW_ORIGIN || "") + "/api/health\nLogs: npx wrangler tail";
  for (const [name, ready, send] of SENDERS) {
    if (!ready(env)) continue;
    try { const r = await send(env, to, subject, text); if (r.ok) return; console.error(name, r.status) } catch (e) { console.error(name, e && e.message) }
  }
}
const meOut = u => ({ id: u.id, email: u.email, name: u.name, upi: u.upi, branch: u.branch, yr: u.yr, sec: u.sec, gid: u.gid, batch: u.batch || null, pfpAt: u.pfp_at || 0, roll: u.roll || "" });
const BATCHES = [1, 2, 3], SELF_GAP = 30 * 864e5; // one name change and one batch change a month, no admin
const batchOf = v => BATCHES.includes(+v) ? +v : null;
const hubPing = (env, gid, ev) => env.HUB.get(env.HUB.idFromName("g:" + gid)).fetch("https://h/ping" + (ev.u ? "?u=" + ev.u.map(encodeURIComponent).join(",") : ev.b ? "?b=" + ev.b : ""), { method: "POST", body: JSON.stringify(ev) });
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
async function handoffTake(env, k) {
  await hoDB(env);
  const r = await env.DB.prepare("SELECT v FROM handoff WHERE k=? AND exp>?").bind(k, Date.now()).first();
  if (!r) return null;
  await env.DB.prepare("DELETE FROM handoff WHERE k=?").bind(k).run();
  return r.v;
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
    try {
      const p = url.pathname, ip = req.headers.get("cf-connecting-ip") || "0", now = Date.now();
      if (p.startsWith("/api/")) await ready(env, "pp");   // 5.23's jobs.pp, added before anything reads it
      const hub = name => env.HUB.get(env.HUB.idFromName(name));
      // a socket only reaches a tab that is open; the push fan-out is what reaches a phone in a pocket.
      // Both hang off this one helper so no call site has to remember to do either.
      const ping = (gid, ev) => { ctx.waitUntil(hubPing(env, gid, ev)); ctx.waitUntil(pushEvent(env, ev)); };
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
        actOn, attachRun, batchOf, colMiss, cost, createJob, editJob, looks, pdfPages,
        paysOf, pj, postingBlock, preload, row, share, wantsOf,
        // bytes, and the two clocks a page runs on
        delFile, fileStore, getFile, iceCache, maySweep, putFile, ready, sweep, ttl,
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
    }
  },
  async scheduled(ev, env, ctx) {
    // 6.9.0 — this used to be eight deletes in ONE DB.batch (one transaction) behind `.catch(() => 0)`. A single
    // bad statement rolled the whole thing back and said nothing, so a missing table meant sessions, rate-limit
    // rows and old jobs piled up with no warning until D1's limits hit. Each one now runs and fails on its own,
    // and says so. They are unrelated sweeps: there is no reason for them to share a fate.
    const log = (what) => (e) => console.error("cron", what, e && e.message);
    // two crons share this handler: the hourly one sweeps the whole database, the every-minute one
    // only fires due To-Do rules, so sweep/tidy keep running at their old rate
    ctx.waitUntil(runDueRules(env).catch(log("rules")));
    // reminders are pushed from here, not rung by the page: the every-minute cron is the only thing that
    // knows a reminder is due while the phone is in a pocket
    ctx.waitUntil(runDueReminders(env).catch(log("reminders")));
    if (ev.cron && ev.cron !== "17 * * * *") return;
    const now = Date.now();
    const kill = [
      ["otps", "DELETE FROM otps WHERE exp<?", [now]],
      ["sessions", "DELETE FROM sessions WHERE exp<?", [now]],
      ["drops", "DELETE FROM drops WHERE exp<?", [now - 3600000]],
      ["shares", "DELETE FROM shares WHERE exp<?", [now]],
      ["rl", "DELETE FROM rl WHERE ts<?", [now - 86400000]],
      ["handoff", "DELETE FROM handoff WHERE exp<?", [now]],
      ["jobs", "DELETE FROM jobs WHERE created<? AND status!='printed' AND COALESCE(shop,'') NOT IN ('paid','printed','collecting')", [now - 35 * 864e5]],
      // 7.24.1 — a shop row was excluded from every sweep, with no clock: an order the shop never printed sat on the
      // board for ever, and the board is capped at 300, so each abandoned order permanently cost the counter a slot
      // (and inflated the profile read, which has no LIMIT). Fourteen days is longer than any term's queue. It moves
      // to `collected`, which is what "settled, the sweep owns it from here" already means — the row above takes it
      // on the next hourly run, and pay_log keeps the claim.
      ["shopstale", "UPDATE jobs SET shop='collected', status='paid', hasfile=0 WHERE COALESCE(shop,'') IN ('paid','printed','collecting') AND created<?", [now - 14 * 864e5]],
      ["runs", "UPDATE runs SET status='done' WHERE status='open' AND starts<?", [now - 18e5]],
      ["todo", "DELETE FROM todo_items WHERE (done=1 AND updated<?) OR (kind='reminder' AND due<?)", [now - 30 * 864e5, now - 30 * 864e5]],
    ];
    ctx.waitUntil(sweep(env, now, ctx).catch(log("sweep")));
    ctx.waitUntil(sweepFiles(env).catch(log("files")));
    // 6.15.0 — an app nobody is watching still has to be able to say it is down. This is the cheapest form of
    // that: one check an hour, one email, at most once an hour, to whoever set WORKER_ALERT_TO.
    ctx.waitUntil(watchdog(env, now).catch(log("watchdog")));
    ctx.waitUntil(ensureIndexes(env).catch(log("indexes")));
    ctx.waitUntil(ready(env, "seen").then(() => env.DB.prepare("DELETE FROM seen WHERE ts<?").bind(now - 35 * 864e5).run()).catch(log("seen"))); // jobs go at 35 days too
    // 7.25.0 — pay_log is the one table the job sweeps must not touch (a dispute outlives the print it is about),
    // and "must not be swept" had turned into "is never trimmed". A year is longer than any argument over a Rs 200
    // print, and the hourly run is where every other clock lives. Its own waitUntil, like `seen` above, so a failure
    // here cannot take the rest of the sweep with it.
    ctx.waitUntil(Promise.resolve().then(() => env.DB.prepare("DELETE FROM pay_log WHERE ts<?").bind(now - 365 * 864e5).run()).catch(log("paylog")));
    ctx.waitUntil(tidy(env, now, ctx).catch(log("tidy")));
    // Promise.resolve().then(...) so a prepare() that throws synchronously is caught too: a missing table throws
    // from prepare, not from run, and that used to escape the whole waitUntil
    ctx.waitUntil(Promise.all(kill.map(([what, sql, args]) =>
      Promise.resolve().then(() => env.DB.prepare(sql).bind(...args).run()).catch(log(what)))));
  }
};

// tag a freshly posted print with the run it was posted into; a run that already started is ignored,
// so the print simply goes to the group as usual instead of failing
async function attachRun(env, gid, id, m, now, batch) {
  const runId = String(m.run || "");
  if (!runId) return;
  try {
    const r = await env.DB.prepare("SELECT r.id, u.batch FROM runs r JOIN users u ON u.id=r.runner WHERE r.id=? AND r.gid=? AND r.status='open' AND r.starts>?").bind(runId, gid, now).first();
    if (r && (!batch || r.batch === batch)) await env.DB.prepare("UPDATE jobs SET run_id=? WHERE id=?").bind(runId, id).run();
  } catch (e) { console.error("run join", e && e.message) }
}

/* 6.9.0 — a payment is a claim, not a fact: the money moves in someone's UPI app and this server only hears
   that a payer tapped a button. There is no gate on that and there should not be one — a runner standing at the
   xerox is not going to approve six payments before the file unlocks. What was missing was a record: who said
   they paid, how much, in what mode, and when. That is what makes a disagreement resolvable afterwards instead
   of one person's word against another's. Written on every payment and on every settle; never deleted by the
   sweeps, which is why it lives in its own table rather than inside the job row that tidy eventually removes. */
async function payLog(env, jid, uid, act, amt, mode, ts) {
  try { await env.DB.prepare("INSERT INTO pay_log(jid,uid,act,amt,mode,ts) VALUES(?,?,?,?,?,?)").bind(jid, uid, act, amt | 0, mode || null, ts).run() }
  catch (e) { console.error("pay_log", e && e.message) } // an un-migrated database must not fail a payment
}

// one job action, used by both the single route and the batch route
// one read for a whole run: taking 25 prints used to be 25 SELECTs, 25 ensures and 25 UPDATEs, serialised
async function preload(env, gid, ids) {
  if (!ids.length) return new Map();
  const rows = (await env.DB.prepare(`SELECT * FROM jobs WHERE gid=? AND id IN (${ids.map(() => "?").join(",")})`).bind(gid, ...ids).all()).results || [];
  return new Map(rows.map(r => [r.id, r]));
}
async function actOn(env, gid, me, id, act, b, pre) {
  // `pre` is the row a batch already read. Everything below still re-checks with a WHERE, so a stale copy can only
  // lose a race, never win one.
  const j = pre || await env.DB.prepare("SELECT * FROM jobs WHERE id=? AND gid=?").bind(id, gid).first();
  if (!j) return { error: "Not found", code: 404 };
  if (!sees(j, me)) return { error: "Not found", code: 404 }; // a batch-only print is invisible to the other batches
  // who may act, and on which status — pages/rules.js, the same table the client paints from
  const no = check(j, act, me.id);
  if (no) return no;
  // a print at the shop is the shop's: its price was fixed when the student paid, and every runner-flow act (+copies,
  // +1 from a classmate, release, printed, paid) would move the amount or the status under the counter's feet
  if (j.shop) return { error: "That print is at the shop", code: 409 };
  const ev = { k: act, id, file: j.file, owner: j.owner, runner: j.runner, actor: me.id, ...aud(j, me.id) };
  let r;
  if (act === "take") {
    // your own print is takeable: a classmate who runs to the xerox may as well carry their own pages, and
    // nothing is owed either way. The cap still counts the paper.
    // cap + claim in one statement: two runners can't both slip under Rs 200
    await ready(env, "size");   // the cap SQL prices an A3 sheet, and this is the query that reads it
    r = await env.DB.prepare(`UPDATE jobs SET status='taken',runner=?,lease=? WHERE id=? AND gid=? AND status='open' AND COALESCE(shop,'')='' AND copies=? AND COALESCE(wants,'{}')=? AND ? <= ${CAP} - (SELECT COALESCE(SUM(COALESCE(t.amt, ${CE("t")})),0) FROM jobs t WHERE t.runner=? AND t.status='taken')`)
      // 7.24.1 — the row is priced as the taker's: at this moment `j.runner` is still null, so `cost(j)` billed the
      // taker for their own +1 copies — paper they hand the xerox, which the SQL side of this same comparison takes
      // out (CEW). Two halves of one rule disagreeing by exactly those copies. Price it with the taker as runner.
      .bind(me.id, Date.now() + LEASE_TAKE, id, gid, j.copies, j.wants || "{}", cost({ ...j, runner: me.id }), me.id).run();
    if (!r.meta.changes) {
      const now2 = await env.DB.prepare("SELECT status FROM jobs WHERE id=?").bind(id).first();
      return { error: now2?.status === "open" ? `Run cap is Rs ${CAP}` : "Someone already took it", code: 409 };
    }
    ev.runner = me.id;
  } else if (act === "release") {
    r = await env.DB.prepare("UPDATE jobs SET status='open',runner=NULL,sent=0,lease=NULL WHERE id=? AND runner=? AND status='taken'").bind(id, me.id).run(); ev.k = "cancel";
  } else if (act === "printed") {
    // printed jobs keep no clock: the owner may collect hours later, and reopening would lose the money owed
    r = await env.DB.prepare("UPDATE jobs SET status='printed',lease=NULL WHERE id=? AND runner=? AND status='taken'").bind(id, me.id).run();
    // carrying your own print finishes it: there is no one to collect from, so it must not sit in the feed
    // waiting for a payment that can never happen. If classmates joined, it stays printed and they pay you.
    if (r.meta.changes && !payersOf(j).length) {
      const ps = JSON.parse(j.pays || "{}"); ps._done = Date.now();
      const done = await env.DB.prepare("UPDATE jobs SET pays=?,status='paid',amt=?,hasfile=0 WHERE id=? AND status='printed'").bind(JSON.stringify(ps), cost(j), id).run();
      // 6.19.4 — every other settlement writes a pay_log row; this one did not, so the one print a runner carries
      // for themselves left no record of what it cost
      if (done.meta.changes) { await delFile(env, id); await payLog(env, id, me.id, "settled", cost(j), "self", ps._done) }
    }
  } else if (act === "paid") { // owner or a +1 classmate pays their own share; the amount is computed here, never taken from the client
    const ws = wantsOf(j), raw = j.pays || "{}", ps = JSON.parse(raw);
    // the runner is never a payer on a job they carry. An old client, or a tab opened before this fix, can
    // still send this: settle the job (everyone else has paid) instead of charging them for their own copies.
    if (me.id === j.runner) { // covers the runner carrying their own print too
      const owed = payersOf(j);
      if (!owed.every(u => ps[u])) return { error: "Nothing to pay on this one", code: 409 };
      const total = owed.reduce((s, u) => s + ((ps[u] && ps[u].a) || 0), 0);
      ps._done = Date.now();
      r = await env.DB.prepare("UPDATE jobs SET pays=?,status='paid',amt=?,hasfile=0 WHERE id=? AND status='printed' AND COALESCE(pays,'{}')=?").bind(JSON.stringify(ps), total, id, raw).run();
      if (!r.meta.changes) return { error: "Someone else paid at the same time. Refresh.", code: 409 };
      await delFile(env, id);
      await payLog(env, id, me.id, "settled", total, "runner", ps._done);
      return { ev: { ...ev, k: "paid", amt: 0, mode: "none" }, settled: true };
    }
    if (!(me.id === j.owner || ws[me.id]) || ps[me.id]) return { error: "Nothing to pay on this one", code: 409 };
    // `t` is the payer's own timestamp: the job row is swept eventually, and "when" is the first thing anyone
    // asks in a disagreement
    ps[me.id] = { a: share(j, me.id), m: b.mode === "cash" ? "cash" : "upi", t: Date.now() };
    const owed = payersOf(j), all = owed.every(u => ps[u]);
    const total = owed.reduce((s, u) => s + ((ps[u] && ps[u].a) || 0), 0); // only real payers, before _done joins the map
    if (all) ps._done = Date.now();
    r = await env.DB.prepare("UPDATE jobs SET pays=?,status=?,amt=?,hasfile=? WHERE id=? AND status='printed' AND COALESCE(pays,'{}')=?").bind(JSON.stringify(ps), all ? "paid" : "printed", all ? total : null, all ? 0 : j.hasfile, id, raw).run();
    if (r.meta.changes) {
      await payLog(env, id, me.id, "paid", ps[me.id].a, ps[me.id].m, ps[me.id].t);
      if (all) { await delFile(env, id); await payLog(env, id, "", "settled", total, "all", Date.now()) }
      ev.amt = ps[me.id].a; ev.mode = ps[me.id].m;
    } else return { error: "Someone else paid at the same time. Refresh.", code: 409 };
  } else if (act === "copies") {
    const n = Math.min(50, Math.max(1, b.n | 0));
    // the cap is checked at posting too, but more copies or +1s later can push a print past what any runner may front
    if (n > j.copies && cost({ ...j, copies: n }) > CAP) return { error: OVER, code: 409 };
    r = await env.DB.prepare("UPDATE jobs SET copies=? WHERE id=? AND owner=? AND status='open'").bind(n, id, me.id).run();
  } else { // wants: compare-and-swap so two classmates tapping + at the same moment both land
    for (let i = 0; i < 4; i++) {
      const cur = await env.DB.prepare("SELECT wants,copies FROM jobs WHERE id=?").bind(id).first();
      if (!cur) return { error: "Not found", code: 404 };
      const raw = cur.wants || "{}", w = JSON.parse(raw), v = Math.min(20, Math.max(0, b.n | 0)), had = w[me.id] || 0;
      if (v) w[me.id] = v; else delete w[me.id];
      if (v > had && cost({ ...j, copies: cur.copies, wants: JSON.stringify(w) }) > CAP) return { error: OVER, code: 409 };
      r = await env.DB.prepare("UPDATE jobs SET wants=? WHERE id=? AND status='open' AND COALESCE(wants,'{}')=?").bind(JSON.stringify(w), id, raw).run();
      if (r.meta.changes) { ev.k = "wants"; break }
      if (i === 3) return { error: "Busy, try again", code: 409 };
    }
  }
  if (!r || !r.meta.changes) return { error: "That job changed. Refresh.", code: 409 };
  return { ev };
}

/* A claim is a loan. Every runner gets 30 minutes to finish; past that the job returns to the group
   instead of sitting locked. Printed jobs are never swept: the money owed has to stay with the runner. */
async function sweep(env, now, ctx) {
  const rs = (await env.DB.prepare("SELECT id,gid,owner,runner,file,batch,vis FROM jobs WHERE status='taken' AND lease IS NOT NULL AND lease < ? LIMIT 50").bind(now).all()).results;
  for (const j of rs) {
    const r = await env.DB.prepare("UPDATE jobs SET status='open',runner=NULL,sent=0,lease=NULL WHERE id=? AND status='taken' AND lease<?").bind(j.id, now).run();
    if (!r.meta.changes) continue;
    const ev = { k: "expired", id: j.id, file: j.file, owner: j.owner, runner: j.runner, actor: j.runner, ...aud(j) };
    try { ctx.waitUntil(hubPing(env, j.gid, ev)) } catch { }
    ctx.waitUntil(pushEvent(env, ev));
  }
  return rs.length;
}
// hourly: an open print nobody took or renewed goes KEEP after its due time, and a paid job goes DONE_KEEP
// after its last payment. Printed-but-unpaid jobs are never touched: that money is still owed.
async function tidy(env, now, ctx) {
  // 6.19.3 — five pages a run instead of one. A quiet week left 400 expired prints in their parties' feeds for four
  // hours, because the sweep cleared 100 an hour and nothing caught up.
  for (let page = 0; page < 5; page++) {
  // a shop order is status 'open' with money taken: it waits at the counter, not on its due time
  const rs = (await env.DB.prepare("SELECT id,gid,owner,file,hasfile,batch,vis FROM jobs WHERE status='open' AND due < ? AND COALESCE(shop,'') IN ('','q') LIMIT 100").bind(now - KEEP).all()).results;
  if (!rs.length) break;
  for (const j of rs) {
    const r = await env.DB.prepare("DELETE FROM jobs WHERE id=? AND status='open' AND due < ? AND COALESCE(shop,'') IN ('','q')").bind(j.id, now - KEEP).run(); // not renewed or paid at the shop in the meantime
    if (!r.meta.changes) continue;
    if (j.hasfile) await delFile(env, j.id);
    const ev = { k: "removed", id: j.id, file: j.file, owner: j.owner, actor: "", ...aud(j) };
    try { ctx.waitUntil(hubPing(env, j.gid, ev)) } catch { }
    ctx.waitUntil(pushEvent(env, ev));
  }
  if (rs.length < 100) break;
  }
  // the paid stamp lives inside the pays JSON (_done); a row without one falls back to when it was posted
  // json_valid first: a single hand-edited row used to make json_extract raise for the whole statement, so no paid
  // job was ever deleted again and the table grew without bound. A malformed row is collected, not fatal.
  await env.DB.prepare("DELETE FROM jobs WHERE status='paid' AND (json_valid(pays)=0 OR COALESCE(json_extract(pays,'$._done'), created) < ?)").bind(now - DONE_KEEP).run();
}
// one sweep per isolate every 20 seconds: /api/state is polled by the whole class, and a write per poll
// would cost more than the feature is worth
const iceCache = new WeakMap(); // one credential set per isolate for 10 minutes
const swept = new WeakMap();
const maySweep = env => { const gap = env.SWEEP_GAP_MS == null ? 20000 : Number(env.SWEEP_GAP_MS), t = swept.get(env) || 0, n = Date.now(); if (n - t < gap) return false; swept.set(env, n); return true };

// the price of one row as SQL: one file, and test/price.test.mjs proves it equals core.js
