// PrintLoop API: see BACKEND.md for the route table, which is now generated from this file. auth (college Google SSO, email-code fallback), groups, jobs, file storage (KV), realtime + WebRTC signalling (Durable Object)
import { ITEMS, L, T, bill, cost as costOf, KEEP, DONE_KEEP, STUN } from "../pages/core.js";
import { CE, SH, PP } from "./lib/price-sql.js";
import { handleTodo, runDueRules, runDueReminders } from "./todo.js";
import { createJob, editJob, postingBlock, EDIT_WINDOW } from "./jobs.js";
import { pdfPages } from "./pdf.js";
import { looks } from "./sniff.js";
import { ready, ensureIndexes } from "./schema.js";
import { pushEvent, pushReady, pushTo } from "./push.js";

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
const enc = new TextEncoder();
const sha = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)))].map(b => b.toString(16).padStart(2, "0")).join("");
const rnd = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, "0")).join("");
const num = () => String(100000 + crypto.getRandomValues(new Uint32Array(1))[0] % 900000);
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = s => { const b = atob(String(s).replace(/-/g, "+").replace(/_/g, "/")); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new TextDecoder().decode(u) };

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
const pj = (r, me) => { const [pays, done] = paysOf(r); return ({ id: r.id, batch: r.batch || null, owner: r.owner, file: r.file, pages: r.pages, due: r.due, colour: !!r.colour, two: !!r.two, size: r.size || null, copies: r.copies, note: r.note, status: r.status, runner: r.runner, sent: !!r.sent, wants: wantsOf(r), pp: r.pp ?? null, amt: r.amt, hasfile: !!r.hasfile, pays, done, lease: r.lease || null, run: r.run_id || null, created: r.created, edited: r.edited || null, vis: r.vis || null, unverified: !!r.unverified, upi: r.status === "printed" && r.runner !== me && (r.owner === me || wantsOf(r)[me]) ? r.rupi : null }) };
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
const meOut = u => ({ id: u.id, email: u.email, name: u.name, upi: u.upi, branch: u.branch, yr: u.yr, sec: u.sec, gid: u.gid, batch: u.batch || null, pfpAt: u.pfp_at || 0 });
const BATCHES = [1, 2, 3], SELF_GAP = 30 * 864e5; // one name change and one batch change a month, no admin
const batchOf = v => BATCHES.includes(+v) ? +v : null;
// Who sees a print. A private one (vis='self') is only ever its owner's or its runner's — nobody else's feed,
// preview, download or "seen" list ever mentions it. A batch print is its batch's, plus owner and runner. The
// rest is the whole class. Both forms live here because every read goes through one of them.
const sees = (j, me) => j.vis === "self"
  ? j.owner === me.id || j.runner === me.id
  : (!j.batch || j.batch === me.batch || j.owner === me.id || j.runner === me.id);
// Printed and settled prints are only sent to the people they concern — owner, runner, and whoever asked
// for a copy. A paid print used to be withheld this way; a printed one was not, so the whole class kept a
// dead print on screen that none of them could act on.
const PARTY = "(j.status NOT IN ('printed','paid') OR j.owner=? OR j.runner=? OR EXISTS(SELECT 1 FROM json_each(COALESCE(j.wants,'{}')) WHERE json_each.key=?))";
const SEES = "((j.vis='self' AND (j.owner=? OR j.runner=?)) OR (COALESCE(j.vis,'')<>'self' AND (j.batch IS NULL OR j.batch=? OR j.owner=? OR j.runner=?)))";
const seesParams = me => [me.id, me.id, me.batch || 0, me.id, me.id];
// 6.8.0 — three different lifetimes, and the cap has to cut the right ones. An open print is stale after a week;
// a printed one stays until it is paid, because the money is still owed (it used to fall out of the feed at seven
// days and the runner simply lost it); a paid one leaves a day later. All of that is in the WHERE now, so the
// 300-row LIMIT counts live prints instead of a month of finished ones — a busy week used to push new prints out
// of the feed entirely.
const LIVE = "j.status IN ('open','taken') AND j.created>?";
// who has had a print on their screen: one row per classmate per print. The table makes itself, so nobody runs a migration.
// `edited` arrived after the table shipped. Same lazy ensure as the seen table: a deploy must not need a manual
// migration step on a database that already has rows, and a second run has to be harmless.
// `vis` arrived after the table shipped, the same lazy way `edited` did
// who a socket event reaches: a private print its owner and runner, a batch print its batch, the rest the class
const aud = (j, ...also) => j.vis === "self" ? { u: [...new Set([j.owner, j.runner, ...also].filter(Boolean))] } : { b: j.batch || null };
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
      // write first, then count: two requests at the same moment can't both slip under the limit
      const limit = async (k, max, win) => { await env.DB.prepare("INSERT INTO rl(k,ts) VALUES(?,?)").bind(k, now).run(); return await recent(k, win) > max };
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

      if (p === "/api/config") return J({ ver: VER, auth: env.GOOGLE_CLIENT_ID ? "google" : "otp", google: env.GOOGLE_DRIVE_CLIENT_ID || env.GOOGLE_CLIENT_ID || null, branches: BRANCHES, years: YEARS, divs: DIVS, batches: BATCHES, push: pushReady(env) ? env.VAPID_PUBLIC : null, turn: !!(env.TURN_KEY_ID && env.TURN_KEY_TOKEN), limits: { RB, RB2, RC, RC2, CAP, maxCopies: 50, maxWants: 20, maxPages: 500, maxFile: MAXFILE } });
      // 6.3.3 — before the auth gate on purpose: an <img> cannot send a token
      if (p.startsWith("/api/pfp/") && req.method === "GET") {
        // an <img> cannot send the token, so this one is open: it is a 256px avatar, and the id is random
        const id = p.slice(9);
        const u = await env.DB.prepare("SELECT pfp FROM users WHERE id=?").bind(id).first().catch(() => null);
        const m = u && u.pfp && /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(u.pfp);
        if (!m) return new Response("", { status: 404 });
        const bin = Uint8Array.from(atob(m[2]), c => c.charCodeAt(0));
        return new Response(bin, { headers: { "Content-Type": "image/" + m[1], "Cache-Control": "public, max-age=604800" } });
      }
      // 6.13.0 — the page's own crashes. A phone has no console anyone reads, so pages/err.js beacons the message
      // here and it lands in Workers Logs under "client-error" (filter the log on that word). No session on purpose:
      // a page that died during sign-in still has to be able to say so. Nothing is stored — the row is the log line,
      // and the same 30-an-hour per-IP limiter /api/pair uses keeps a render loop from becoming a D1 bill.
      if (p === "/api/err" && req.method === "POST") {
        if (await limit("err:" + ip, 30, 3600000)) return J({ ok: true });
        const m = (await req.text()).slice(0, 600);
        if (m) console.error("client-error", m);
        return J({ ok: true });
      }
      if (p === "/api/health") {
        const out = { ok: true, ver: VER, time: now };
        try { await env.DB.prepare("SELECT 1 x").first(); out.d1 = true } catch { out.d1 = false; out.ok = false }
        try { await env.FILES.get("health"); out.kv = true } catch { out.kv = false; out.ok = false }
        out.files = fileStore(env);
        if (env.R2) { try { await env.R2.list({ limit: 1 }); out.r2 = true } catch { out.r2 = false; out.ok = false } }
        // TURN is the one dependency whose absence is silent: without it a transfer between two networks just
        // fails. Health says so out loud instead.
        out.turn = !!(env.TURN_KEY_ID && env.TURN_KEY_TOKEN);
        out.alert = !!env.WORKER_ALERT_TO;
        try { out.do = !!(await hub("health").fetch("https://h/ping", { method: "POST", body: "{}" })).ok } catch { out.do = false }
        return J(out, out.ok ? 200 : 503);
      }
      if (p === "/api/ice") {
        // STUN is free and is always returned, even past the limit. Only minting a TURN credential costs
        // money, so only that part is rate limited — and a limited request gets STUN back, never a 429.
        // (A 429 here used to reach the browser as an empty iceServers list, which silently killed STUN and
        // made every cross-network transfer fail with "add a TURN key".)
        const stun = STUN; // one list, in pages/core.js, so the page and the worker cannot disagree
        if (!(env.TURN_KEY_ID && env.TURN_KEY_TOKEN)) return J({ iceServers: stun, turn: false });
        // 6.9.0 — 300 an hour from one address is a bandwidth bill waiting to happen, and each credential lived
        // an hour. A transfer needs one or two; ten an hour is generous, and the credential now dies in ten
        // minutes. The shop PC has no account and cannot be asked to sign in, so this stays open — it is the
        // limit and the lifetime that bound the exposure.
        if (await limit("ice:" + ip, 10, 3600000)) return J({ iceServers: stun, turn: false, limited: true });
        let iceServers = stun;
        const cached = iceCache.get(env);
        if (cached && cached.until > now) iceServers = cached.iceServers;
        else try {
          const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, { method: "POST", headers: { authorization: "Bearer " + env.TURN_KEY_TOKEN, "content-type": "application/json" }, body: JSON.stringify({ ttl: 600 }) });
          if (r.ok) { iceServers = (await r.json()).iceServers || stun; iceCache.set(env, { iceServers, until: now + 240000 }) } // the cache must outlive nothing: 4 min against a 10 min credential
        } catch { }
        // a TURN answer that came back without its stun entries still gets them: the relay is the bonus, not the base
        const has = Array.isArray(iceServers) && iceServers.some(s => String(s.urls).includes("stun:"));
        const turn = iceServers.some(s => /^turns?:/.test(String(s.urls)));
        return J({ iceServers: has ? iceServers : [...stun, ...(Array.isArray(iceServers) ? iceServers : [])], turn });
      }
      /* ---- sign in with the college Google account: no mail, no code to type ---- */
      if (p === "/api/auth/google/start") {
        if (!env.GOOGLE_CLIENT_ID) return J({ error: "Google sign-in isn't set up on this deployment." }, 503);
        // 6.8.0 — this route wrote one KV key per hit with no login and no limit, and KV free is about 1,000
        // writes a day: one loop from anywhere took the whole app's uploads and logins down until midnight.
        if (await limit("gs:" + ip, 30, 3600000)) return J({ error: "Too many tries" }, 429);
        const ret = safeReturn(req, env, url), state = rnd(16), verifier = rnd(32);
        const challenge = b64u(await crypto.subtle.digest("SHA-256", enc.encode(verifier)));
        await handoffPut(env, "gs:" + state, JSON.stringify({ ret, v: verifier }), 600);
        const q = new URLSearchParams({
          client_id: env.GOOGLE_CLIENT_ID, redirect_uri: redirectUri(env, url),
          response_type: "code", scope: "openid email profile", state, code_challenge: challenge,
          code_challenge_method: "S256", prompt: "select_account", access_type: "online",
        });
        return new Response(null, { status: 302, headers: { location: GOOGLE_AUTH + "?" + q, "cache-control": "no-store" } });
      }
      if (p === "/api/auth/google/callback") {
        const state = url.searchParams.get("state") || "", raw = await handoffTake(env, "gs:" + state); // single use
        if (!raw) return back(env, "", "badstate");
        const { ret, v, drive } = JSON.parse(raw);
        if (url.searchParams.get("error")) return drive ? back(env, ret, "", "", "denied") : back(env, ret, "denied");
        const code = url.searchParams.get("code") || "";
        if (!code || !env.GOOGLE_CLIENT_SECRET) return drive ? back(env, ret, "", "", "failed") : back(env, ret, "nogoogle");
        const tr = await fetch(GOOGLE_TOKEN, {
          method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: redirectUri(env, url), grant_type: "authorization_code", code_verifier: v }),
        });
        if (!tr.ok) { console.error("google token", tr.status, await tr.text().catch(() => "")); return drive ? back(env, ret, "", "", "failed") : back(env, ret, "token") }
        const tj = await tr.json().catch(() => ({}));
        // the Drive trip (started by /api/drive/connect for a signed-in student): keep the refresh token, so every
        // device of this account gets Drive access from /api/drive/token without Google asking again
        if (drive) {
          // only the student's own Google account may be linked: a connect link made by one session and opened by a
          // classmate would otherwise file the classmate's Drive under the wrong PrintLoop account
          let c = {}; try { c = JSON.parse(unb64u(tj.id_token.split(".")[1])) } catch { }
          const owner = await env.DB.prepare("SELECT email FROM users WHERE id=?").bind(drive).first();
          if (!owner || !GOOGLE_ISS.includes(c.iss) || c.aud !== env.GOOGLE_CLIENT_ID || String(c.email || "").toLowerCase() !== String(owner.email || "").toLowerCase()) return back(env, ret, "", "", "wrongaccount");
          if (!tj.refresh_token) return back(env, ret, "", "", "failed");
          await grantPut(env, drive, tj.refresh_token);
          return back(env, ret, "", "", "ok");
        }
        let claims;
        try { claims = JSON.parse(unb64u(tj.id_token.split(".")[1])) } catch { return back(env, ret, "token") }
        // the id_token came straight from Google over TLS, so the claims are the trust anchor (OIDC Core 3.1.3.7)
        const email = String(claims.email || "").toLowerCase();
        if (!GOOGLE_ISS.includes(claims.iss) || claims.aud !== env.GOOGLE_CLIENT_ID) return back(env, ret, "token");
        if (!(claims.exp * 1000 > now)) return back(env, ret, "token");
        if (claims.email_verified !== true && claims.email_verified !== "true") return back(env, ret, "unverified");
        if (!DOMAIN.test(email)) return back(env, ret, "domain");
        if (env.REQUIRE_HD === "1" && claims.hd !== email.split("@")[1]) return back(env, ret, "domain");
        const sub = String(claims.sub || "");
        let u = sub ? await env.DB.prepare("SELECT * FROM users WHERE google_sub=?").bind(sub).first() : null;
        if (!u) {
          // link by email only if the row has no Google account yet; a recycled address must not inherit someone's account
          u = await env.DB.prepare("SELECT * FROM users WHERE email=? AND google_sub IS NULL").bind(email).first();
          if (u) await env.DB.prepare("UPDATE users SET google_sub=? WHERE id=?").bind(sub || null, u.id).run();
          else {
            // the address already belongs to a different Google account: say so instead of looping on "try again"
            if (await env.DB.prepare("SELECT id FROM users WHERE email=?").bind(email).first()) return back(env, ret, "emailtaken");
            await env.DB.prepare("INSERT OR IGNORE INTO users(id,email,google_sub,name,created) VALUES(?,?,?,?,?)").bind(rnd(8), email, sub || null, String(claims.name || "").slice(0, 40), now).run();
            u = await env.DB.prepare("SELECT * FROM users WHERE email=? AND google_sub IS ?").bind(email, sub || null).first();
          }
        }
        if (!u) return back(env, ret, "token");
        const lc = "lc_" + rnd(24);
        await handoffPut(env, "lc:" + lc, u.id, 120); // one-time handoff: never put a session token in a URL
        return back(env, ret, "", lc);
      }
      /* ---- Google Drive for To-Do files: one grant per account, kept here, so no device and no action asks again ---- */
      if (p === "/api/drive/connect" && req.method === "POST") {
        if (!me) return J({ error: "Sign in first" }, 401);
        if (await limit("dc:" + me.id, 20, 3600000)) return J({ error: "Too many tries" }, 429); // one KV key per hit
        if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return J({ error: "Google Drive isn't set up on this deployment." }, 503);
        const ret = safeReturn(req, env, url), state = rnd(16), verifier = rnd(32);
        const challenge = b64u(await crypto.subtle.digest("SHA-256", enc.encode(verifier)));
        await handoffPut(env, "gs:" + state, JSON.stringify({ ret, v: verifier, drive: me.id }), 600);
        const q = new URLSearchParams({
          client_id: env.GOOGLE_CLIENT_ID, redirect_uri: redirectUri(env, url),
          response_type: "code", scope: "openid email https://www.googleapis.com/auth/drive.file", state, code_challenge: challenge,
          code_challenge_method: "S256", access_type: "offline", prompt: "consent", login_hint: me.email || "",
        });
        return J({ url: GOOGLE_AUTH + "?" + q });
      }
      if (p === "/api/drive/token" && req.method === "POST") {
        if (!me) return J({ error: "Sign in first" }, 401);
        const rt = await grantGet(env, me.id);
        if (!rt) return J({ error: "nodrive" }, 404);
        if (await limit("dt:" + me.id, 60, 3600000)) return J({ error: "Too many Drive requests. Try again in a bit." }, 429);
        const r = await fetch(GOOGLE_TOKEN, {
          method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, refresh_token: rt, grant_type: "refresh_token" }),
        }).catch(() => null);
        const j = r ? await r.json().catch(() => ({})) : {};
        // access removed in the Google account, or the grant went unused for months: forget it, the app asks once more
        if (j.error === "invalid_grant") { await grantDel(env, me.id); return J({ error: "nodrive" }, 404) }
        if (!r?.ok || !j.access_token) return J({ error: "Google Drive didn't answer. Try again." }, 502);
        return J({ token: j.access_token, exp: now + (j.expires_in || 3600) * 1000 });
      }
      if (p === "/api/auth/exchange" && req.method === "POST") {
        const code = String((await req.json().catch(() => ({}))).code || "");
        if (!/^lc_[0-9a-f]{48}$/.test(code)) return J({ error: "Sign-in expired. Try again." }, 400);
        const uid = await handoffTake(env, "lc:" + code);
        if (!uid) return J({ error: "Sign-in expired. Try again." }, 400);
        const u = await env.DB.prepare("SELECT * FROM users WHERE id=?").bind(uid).first();
        if (!u) return J({ error: "Sign-in expired. Try again." }, 400);
        const t = rnd(32);
        await env.DB.prepare("INSERT INTO sessions(hash,uid,exp) VALUES(?,?,?)").bind(await sha(t), u.id, now + SESSION).run();
        return J({ token: t, me: meOut(u), needsProfile: !u.name || !u.gid, needsBatch: !u.batch });
      }
      if (p === "/api/otp" && req.method === "POST") {
        const e = String((await req.json().catch(() => ({}))).email || "").trim().toLowerCase();
        if (!DOMAIN.test(e)) return J({ error: "Use your @student.sfit.ac.in email" }, 400);
        // a whole class arrives behind one campus NAT, so the tight limit is per address and the IP
        // budget only exists to stop a single machine walking through the domain
        if (await limit("otp:" + ip, 300, 3600000)) return J({ error: "Too many codes from this network. Try later." }, 429, { "retry-after": "600" });
        // only addresses we already know get an email: made-up names on the college domain would
        // otherwise burn the senders' daily quota and the Gmail sender's reputation
        // a Google-linked account can use a code too: the code proves the inbox, and that is one account, two doors
        let known = await env.DB.prepare("SELECT 1 x FROM users WHERE email=?").bind(e).first();
        if (!known) try { known = await env.DB.prepare("SELECT 1 x FROM roster WHERE email=?").bind(e).first() } catch { } // database older than v2.4
        // 6.9.0 — a 403 here told a stranger which college addresses are registered. The answer is the same
        // either way now; an unknown address simply gets no email, which is also what protects the senders'
        // daily quota and the Gmail sender's reputation.
        if (!known) return J({ ok: true });
        const c = await env.DB.prepare("SELECT COUNT(*) n FROM otps WHERE email=? AND created>?").bind(e, now - 600000).first();
        if (c.n >= 3) return J({ error: "Too many codes. Try again in 10 minutes." }, 429);
        const code = num();
        await env.DB.prepare("INSERT INTO otps(email,hash,exp,created) VALUES(?,?,?,?)").bind(e, await sha(code + ":" + e), now + 600000, now).run();
        if (env.DEV_OTP === "1") return J({ ok: true, dev_code: code });
        if (!await sendCode(env, e, code)) return J({ error: "Couldn't send the email. Try again." }, 502);
        return J({ ok: true });
      }
      if (p === "/api/verify" && req.method === "POST") {
        const b = await req.json().catch(() => ({})), e = String(b.email || "").trim().toLowerCase();
        // no per-email limit: anyone could lock a classmate out with wrong codes. Guessing is already capped:
        // 5 tries a code, 3 codes per 10 minutes
        if (await limit("vfip:" + ip, 600, 600000)) return J({ error: "Too many tries from this network. Wait a few minutes." }, 429);
        // 6.9.0 — 15 guesses per ten minutes per address, forever, is a slow brute force. Ten wrong codes in an
        // hour locks that address for an hour. It is per address and not per IP so one classmate cannot lock out
        // a whole class, and it costs an attacker a whole hour per ten guesses instead of ten minutes.
        if (await recent("vfe:" + e, 3600000) >= 10) return J({ error: "Too many wrong codes. Try again in an hour." }, 429);
        const o = await env.DB.prepare("SELECT rowid r,* FROM otps WHERE email=? AND exp>? ORDER BY created DESC LIMIT 1").bind(e, now).first();
        // every way an attempt can fail counts towards the lockout, not only the wrong-hash one: the per-code
        // 5-try cap used to stop the counter at five, so ten failures in an hour never arrived
        const no = async (msg) => { await limit("vfe:" + e, 10, 3600000); return J({ error: msg }, 400) };
        if (!o || o.tries >= 5) return no("Code expired. Ask for a new one.");
        if (o.hash !== await sha(String(b.code || "") + ":" + e)) { await env.DB.prepare("UPDATE otps SET tries=tries+1 WHERE rowid=?").bind(o.r).run(); return no("Wrong code") }
        await env.DB.prepare("DELETE FROM otps WHERE email=?").bind(e).run();
        await env.DB.prepare("INSERT OR IGNORE INTO users(id,email,created) VALUES(?,?,?)").bind(rnd(8), e, now).run();
        const u = await env.DB.prepare("SELECT * FROM users WHERE email=?").bind(e).first();
        const t = rnd(32);
        await env.DB.prepare("INSERT INTO sessions(hash,uid,exp) VALUES(?,?,?)").bind(await sha(t), u.id, now + SESSION).run();
        return J({ token: t, me: meOut(u), needsProfile: !u.name || !u.gid, needsBatch: !u.batch });
      }
      // short-lived ticket: keeps the 90-day session token out of WebSocket URLs and CF logs
      if (p === "/api/ws-ticket" && req.method === "POST") {
        if (!me) return J({ error: "Please sign in" }, 401);
        if (await limit("wt:" + me.id, 60, 600000)) return J({ error: "Too many connections. Try again." }, 429);
        const ticket = "wt_" + rnd(16), exp = now + 120000;
        await env.DB.prepare("INSERT INTO sessions(hash,uid,exp) VALUES(?,?,?)").bind(await sha("ws:" + ticket), me.id, exp).run(); // D1, not KV: KV free tier is 1,000 writes/day
        return J({ ticket, exp });
      }

      // Web Push: the browser's subscription is the only address that survives a closed tab. One row per
      // device, so a phone and a laptop each get their own copy. Dormant until the VAPID secrets are set.
      if (p === "/api/push/sub" && req.method === "POST") {
        if (!me) return J({ error: "Please sign in" }, 401);
        if (!pushReady(env)) return J({ error: "Notifications are not set up" }, 503);
        const b = await req.json().catch(() => ({})), k = b.keys || {}, endpoint = String(b.endpoint || "");
        if (!/^https:\/\//.test(endpoint) || endpoint.length > 800 || !k.p256dh || !k.auth) return J({ error: "Bad subscription" }, 400);
        if (await limit("ps:" + me.id, 40, 3600000)) return J({ error: "Too many devices. Try again later." }, 429);
        // an un-migrated database must answer, not 500: the secrets are set but migrate-v3.7.sql has not run
        try { await env.DB.prepare("INSERT OR REPLACE INTO push_sub(uid,endpoint,p256dh,auth,created,fails) VALUES(?,?,?,?,?,0)").bind(me.id, endpoint, String(k.p256dh), String(k.auth), now).run() }
        catch (e) { console.error("push sub", e && e.message); return J({ error: "Notifications are not set up" }, 503) }
        // newest five devices per student: re-subscribing on the same browser replaces its row, so a stale one
        // only piles up when a device is lost without unsubscribing
        await env.DB.prepare("DELETE FROM push_sub WHERE uid=? AND endpoint NOT IN (SELECT endpoint FROM push_sub WHERE uid=? ORDER BY created DESC LIMIT 5)").bind(me.id, me.id).run();
        return J({ ok: true });
      }
      if (p === "/api/push/sub" && req.method === "DELETE") {
        if (!me) return J({ error: "Please sign in" }, 401);
        const b = await req.json().catch(() => ({}));
        await env.DB.prepare("DELETE FROM push_sub WHERE uid=? AND endpoint=?").bind(me.id, String(b.endpoint || "")).run();
        return J({ ok: true });
      }

      // The shop PC has no account, so both pair routes sit above the sign-in wall. POST reserves a code for the
      // PC to show; the runner's phone adopts it later through /api/drops {pair}. GET only says how many sockets
      // are in the room (PC included), so the PC can tell "no phone yet" from "phone joined, link not up".
      if (p === "/api/pair" && req.method === "POST") {
        if (await limit("pair:" + ip, 30, 3600000)) return J({ error: "Too many codes from this network. Try again later." }, 429, { "retry-after": "600" });
        // 6.19.4 — the expired-code cleanup lives in the hourly cron. Doing it here too made every unauthenticated
        // call scan a table with no index on exp, for rows the cron was already going to take.
        for (let i = 0; i < 8; i++) {
          const c = num(), exp = now + 600000;
          if ((await env.DB.prepare("INSERT OR IGNORE INTO drops(code,uid,gid,exp) VALUES(?,NULL,NULL,?)").bind(c, exp).run()).meta.changes) return J({ code: c, exp });
        }
        return J({ error: "Try again" }, 503);
      }
      if (p === "/api/pair" && req.method === "GET") {
        const code = url.searchParams.get("code") || "";
        const d = /^\d{6}$/.test(code) ? await env.DB.prepare("SELECT exp FROM drops WHERE code=? AND exp>?").bind(code, now).first() : null;
        // only a miss is counted. The shop PC polls this every four seconds while it is open; charging each
        // poll a D1 write is what put a whole day's write budget on one idle tab. A hit means a real pair.
        if (!d) {
          if (await limit("pairq:" + ip, 3000, 3600000)) return J({ error: "Too many requests." }, 429);
          return J({ peers: 0, exp: 0 }); // unknown and expired look the same: no way to probe which codes exist
        }
        let peers = 0; try { peers = +(await (await hub("d:" + code).fetch("https://h/count")).text()) || 0 } catch { }
        return J({ peers, exp: d.exp });
      }
      if (p === "/ws/d") {
        const code = url.searchParams.get("code") || "", role = url.searchParams.get("role");
        // wrong guesses are counted against the code that was typed, not against the IP: a whole college
        // shares one NAT, so an IP budget here locks every runner out over one mistyped digit
        if (await recent("wsd:" + code, 300000) >= 12 || await recent("wsdi:" + ip, 300000) >= 60) return J({ error: "Too many tries. Wait 5 minutes." }, 429);
        const d = await env.DB.prepare("SELECT * FROM drops WHERE code=? AND exp>?").bind(code, now).first();
        // exactly two roles, and both are checked here: the runner's phone (signed in, owns the drop) and
        // the shop PC (no account). The PC's code is on a public screen, so it is not a secret: only the
        // first PC socket gets in, and a PC that reconnects reserves a fresh code (shop.js roll()).
        const bad = !d || (role !== "phone" && role !== "pc") || (role === "phone" && (!me || me.id !== d.uid)) || (role === "pc" && d.used >= 1);
        if (bad) { await limit("wsd:" + code, 12, 300000); await limit("wsdi:" + ip, 60, 300000); return J({ error: d?.used >= 1 ? "Code already used" : "Invalid or expired code" }, 400) }
        if (role === "pc" && !(await env.DB.prepare("UPDATE drops SET used=1 WHERE code=? AND used<1").bind(code).run()).meta.changes) return J({ error: "Code already used" }, 400);
        return hub("d:" + code).fetch(new Request("https://h/ws?k=d", req));
      }
      if (p === "/ws/g") { if (!me?.gid) return J({ error: "Sign in" }, 401); return hub("g:" + me.gid).fetch(new Request("https://h/ws?k=g&b=" + (me.batch || 0) + "&u=" + encodeURIComponent(me.id), req)) }

      /* ---- Share: two devices, one code, bytes peer to peer ----
         Deliberately not the shop drops above. A different table, a different room ("s:" not "d:"), and no
         print semantics: the code introduces two devices and then gets out of the way. The receiver needs no
         account, because the code is shown by the sender to a person standing next to them. */
      if (p === "/api/share" && req.method === "POST") {
        if (!me) return J({ error: "Please sign in" }, 401);
        if (await limit("sh:" + me.id, 30, 3600000)) return J({ error: "Too many codes. Try again later." }, 429);
        await env.DB.prepare("DELETE FROM shares WHERE exp<=?").bind(now).run();
        for (let i = 0; i < 8; i++) {
          const c = num(), exp = now + 900000; // 15 minutes: a share is a handshake, not a mailbox
          try {
            if ((await env.DB.prepare("INSERT OR IGNORE INTO shares(code,uid,exp,used,created) VALUES(?,?,?,0,?)").bind(c, me.id, exp, now).run()).meta.changes) return J({ code: c, exp });
          } catch (e) { console.error("share", e && e.message); return J({ error: "Sharing is not set up on this deployment" }, 503) }
        }
        return J({ error: "Try again" }, 503);
      }
      if (p === "/api/share" && req.method === "GET") {
        const c0 = url.searchParams.get("code") || "";
        const d = /^\d{6}$/.test(c0) ? await env.DB.prepare("SELECT code FROM shares WHERE code=? AND exp>? AND used<?").bind(c0, now, SHARE_JOINS).first() : null;
        // a miss is a guess, and guessing is what the budget is for; a hit is somebody joining a room
        if (!d && await limit("shq:" + ip, 120, 3600000)) return J({ error: "Too many tries. Wait a few minutes." }, 429);
        // one bit back: live or not. No expiry, no peer count, no hint about which codes exist beyond that,
        // and an unknown code answers exactly like a spent one.
        return J({ ok: !!d });
      }
      if (p === "/ws/s") {
        const c1 = url.searchParams.get("code") || "", role = url.searchParams.get("role");
        if (await recent("wss:" + c1, 300000) >= 12 || await recent("wssi:" + ip, 300000) >= 60) return J({ error: "Too many tries. Wait 5 minutes." }, 429);
        const d = /^\d{6}$/.test(c1) ? await env.DB.prepare("SELECT * FROM shares WHERE code=? AND exp>?").bind(c1, now).first() : null;
        // the sender must be the account that asked for the code; the receiver is whoever gets there first
        const bad = !d || (role !== "s" && role !== "r") || (role === "s" && (!me || me.id !== d.uid)) || (role === "r" && d.used >= SHARE_JOINS);
        if (bad) { await limit("wss:" + c1, 12, 300000); await limit("wssi:" + ip, 60, 300000); return J({ error: d && d.used >= SHARE_JOINS ? "That code has been used up" : "Invalid or expired code" }, 400) }
        // a receiver who joins and then loses the link must be able to try again while the code lives; the
        // room itself still holds exactly two sockets, so only one receiver can be in it at a time
        if (role === "r" && !(await env.DB.prepare("UPDATE shares SET used=used+1 WHERE code=? AND used<?").bind(c1, SHARE_JOINS).run()).meta.changes) return J({ error: "That code has been used up" }, 400);
        return hub("s:" + c1).fetch(new Request("https://h/ws?k=d", req));
      }

      if (p === "/api/logout" && req.method === "POST") { if (tk && !wsTk) await env.DB.prepare("DELETE FROM sessions WHERE hash=?").bind(await sha(tk)).run(); return J({ ok: true }) }
      if (!me) return J({ error: "Please sign in" }, 401);
      if (p === "/api/todo" || p.startsWith("/api/todo/")) {
        // todo.js builds its own responses: without CORS the browser drops every reply from another origin
        const r = await handleTodo(req, env, me), hd = new Headers(r.headers);
        for (const k in cors) hd.set(k, cors[k]);
        return new Response(r.body, { status: r.status, headers: hd });
      }
      if (p === "/api/profile" && req.method === "PUT") {
        const b = await req.json().catch(() => ({})), name = String(b.name || "").trim(), upi = String(b.upi || "").trim();
        if (name.length < 2 || name.length > 40) return J({ error: "Enter your name" }, 400);
        if (!UPI.test(upi)) return J({ error: "That doesn't look like a UPI ID" }, 400);
        if (!BRANCHES.includes(b.branch) || !YEARS.includes(b.yr) || !DIVS.includes(b.sec)) return J({ error: "Pick branch, year and division" }, 400);
        const gid = `${b.yr}-${b.branch}-${b.sec}`;
        // 6.8.0 — membership is not a dropdown, and the comment here has claimed that while the code allowed it:
        // a college email proved you were a student, not that you were in this class, so any SFIT account could
        // read another class's feed and download its files. The roster decides. The one exception is a deployment
        // whose roster has never been seeded — locking a whole live class out would be the worse failure, so that
        // case stays open and says so in the log. Saving the class you already have is always allowed.
        let enrolled = null, seeded = false;
        try {
          enrolled = await env.DB.prepare("SELECT gid,batch FROM roster WHERE email=?").bind(me.email).first();
          seeded = ((await env.DB.prepare("SELECT COUNT(*) n FROM roster").first()).n || 0) > 0;
        } catch (e) { if (!/no such (column|table)/i.test(String(e && e.message || ""))) throw e; } // only "not migrated" is allowed to stay open
        if (enrolled && enrolled.gid !== gid) return J({ error: `You are enrolled in ${enrolled.gid}. Request a change from your profile.` }, 403);
        if (!enrolled && seeded && me.gid !== gid) return J({ error: "You are not on this class's roster yet. Ask your class rep to add you." }, 403);
        if (!enrolled && !seeded) console.warn("roster is empty: class selection is open to any college account");
        if (!enrolled && me.gid && me.gid !== gid) return J({ error: "Your class is fixed once you join. Request a change from your profile." }, 403);
        // batch: the roster's if it names one, else picked once. A move to a new class (promotion) clears it.
        const moved = !!me.gid && me.gid !== gid, want = b.batch == null || b.batch === "" ? null : batchOf(b.batch);
        if (b.batch != null && b.batch !== "" && !want) return J({ error: "Batch is 1, 2 or 3" }, 400);
        let batch = moved ? null : me.batch || null;
        if (enrolled?.batch) { if (want && want !== enrolled.batch) return J({ error: `You are in batch ${enrolled.batch}. Ask an admin to fix the roster.` }, 403); batch = enrolled.batch }
        else if (batch && want && want !== batch) batch = want;   // 6.3.3 — a move you make yourself, once a month
        else batch = batch || want;
        // 6.3.3 — no admin, no request: your name and your batch are yours to change, one of each a month.
        // Only a value that actually changed counts against the month, so saving your UPI does not burn it.
        // the FIRST time you tell us your name or your batch is not a change: a typo at sign-up must not cost
        // you the month, so only a move away from a value that was already there is counted and stamped
        const hadName = !!(me.name || "").trim(), hadBatch = me.batch != null;
        const wantName = name !== (me.name || ""), wantBatch = !moved && want !== null && want !== (me.batch || null);
        if (wantName && hadName && now - (me.name_at || 0) < SELF_GAP) return J({ error: "You can change your name once a month", nameAt: me.name_at + SELF_GAP }, 429);
        if (wantBatch && hadBatch && now - (me.batch_at || 0) < SELF_GAP) return J({ error: "You can change your batch once a month", batchAt: me.batch_at + SELF_GAP }, 429);
        // no batch yet is allowed (needsBatch tells the app to ask): a server that demanded one would lock out
        // every sign-up until the frontend that asks for it ships
        await env.DB.prepare("INSERT OR IGNORE INTO groups(id,name) VALUES(?,?)").bind(gid, `${b.yr} · ${b.branch} · ${b.sec}`).run();
        try {
          await env.DB.prepare("UPDATE users SET name=?,upi=?,branch=?,yr=?,sec=?,gid=?,batch=?,name_at=?,batch_at=? WHERE id=?")
            .bind(name, upi, b.branch, b.yr, b.sec, gid, batch,
              wantName && hadName ? now : (me.name_at || 0), wantBatch && hadBatch ? now : (me.batch_at || 0), me.id).run();
        } catch (e) {
          if (!colMiss(e)) throw e;   // the migration has not run: save, and the clock starts once it has
          await env.DB.prepare("UPDATE users SET name=?,upi=?,branch=?,yr=?,sec=?,gid=?,batch=? WHERE id=?")
            .bind(name, upi, b.branch, b.yr, b.sec, gid, batch, me.id).run();
        }
        const u = await env.DB.prepare("SELECT * FROM users WHERE id=?").bind(me.id).first();
        // 6.7.2 — the two clocks ride along with the save. The app hides the batch Save button once the batch is
        // saved, and it cannot do that from a reply that only carries `me`: the lock lives in batch_at, and a PUT
        // that did not report it left the button on screen until the next GET. Same shape as the GET's.
        return J({ me: meOut(u), needsBatch: !u.batch, nameAt: (u.name_at || 0) + SELF_GAP, batchAt: (u.batch_at || 0) + SELF_GAP });
      }
      if (!me.gid) return J({ error: "Finish your profile" }, 403);
      const gid = me.gid;

      /* ---- class and batch are fixed; a change is a request an admin approves, at most one a month ---- */
      if (p === "/api/profile" && req.method === "GET") {
        const js = (await env.DB.prepare("SELECT owner,runner,pages,copies,wants,pays,status FROM jobs WHERE owner=? OR runner=?").bind(me.id, me.id).all()).results;
        const st = { posted: 0, carried: 0, pagesCarried: 0, spent: 0, collected: 0 };
        for (const j of js) {
          const [ps] = paysOf(j);
          if (j.owner === me.id) st.posted++;
          if (j.runner === me.id) { st.carried++; st.pagesCarried += j.pages * T(row(j)); for (const v of Object.values(ps)) st.collected += (v && v.a) || 0 }
          if (ps[me.id]) st.spent += ps[me.id].a || 0;
        }
        return J({ me: meOut(me), since: me.created, stats: st, nameAt: (me.name_at || 0) + SELF_GAP, batchAt: (me.batch_at || 0) + SELF_GAP, hide: (me.hide || "").split(",").filter(Boolean) });
      }
      /* ---- 6.3.3 — the picture, and the prints you have thrown out of your own window ---- */
      if (p === "/api/pfp" && req.method === "POST") {
        const b = await req.json().catch(() => ({}));
        const d = b.pfp == null ? "" : String(b.pfp);
        if (d && !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(d)) return J({ error: "That is not an image" }, 400);
        if (d.length > 60000) return J({ error: "That picture is too big" }, 413);
        try { await env.DB.prepare("UPDATE users SET pfp=?,pfp_at=? WHERE id=?").bind(d || null, d ? now : 0, me.id).run() }
        catch (e) { if (!colMiss(e)) throw e; return J({ error: "Pictures are not set up yet \u2014 the database migration has not run" }, 503) }
        return J({ pfpAt: d ? now : 0 });
      }
      if (p === "/api/hide" && req.method === "POST") {
        const b = await req.json().catch(() => ({}));
        const id = String(b.id || ""); if (!id) return J({ error: "Which print?" }, 400);
        // 6.6.0 — a debt is not yours to file away. "Delete for me" is a filter on one window, and the ledger
        // reads that same state: hiding a printed print you still owe money on would take it out of your own
        // book and out of the reminder that asks for it. The price and who owes it are the server's to say, so
        // the refusal is here as well as in the sheet — a client that skips the sheet gets the same answer.
        if (b.on !== false) {
          const j = await env.DB.prepare("SELECT * FROM jobs WHERE id=? AND gid=?").bind(id, gid).first();
          if (j && j.status === "printed" && j.runner !== me.id) {
            const [paid] = paysOf(j), payer = j.owner === me.id || !!wantsOf(j)[me.id];
            if (payer && !paid[me.id] && share(j, me.id) > 0)
              return J({ error: "You still owe on this one. Settle it at the card and it can leave your chat." }, 409);
          }
        }
        const cur = new Set((me.hide || "").split(",").filter(Boolean));
        if (b.on === false) cur.delete(id); else cur.add(id);
        const next = [...cur].slice(-400).join(",");   // a window, not a ledger: the oldest fall off
        try { await env.DB.prepare("UPDATE users SET hide=? WHERE id=?").bind(next, me.id).run() }
        catch (e) { if (!colMiss(e)) throw e; return J({ error: "Not set up yet \u2014 the database migration has not run" }, 503) }
        return J({ hide: [...cur] });
      }
      // 6.3.3 — the request flow is gone: a batch or a name change is applied here and now, once a month, and
      // nobody approves it. The changes table stays for the history it already holds; nothing writes to it.
      if (p === "/api/state") {
        // claims that outlived their lease go back to the group before anyone reads the feed
        if (maySweep(env)) try { await sweep(env, now, ctx) } catch (e) { console.error("sweep", e && e.message) }
        const g = await env.DB.prepare("SELECT * FROM groups WHERE id=?").bind(gid).first();
        await ready(env, "vis");   // before any query that reads j.vis
        const ms = await env.DB.prepare("SELECT id,name FROM users WHERE gid=?").bind(gid).all();
        // 6.3.3 — who has a picture, and which version of it: the image itself is /api/pfp/:id, so the state
        // stays a few hundred bytes instead of a megabyte of base64 avatars
        let pfps = {};
        try { for (const r of (await env.DB.prepare("SELECT id,pfp_at FROM users WHERE gid=? AND pfp_at>0").bind(gid).all()).results) pfps[r.id] = r.pfp_at } catch (_) { }
        const hidden = new Set((me.hide || "").split(",").filter(Boolean));
        const js = await env.DB.prepare(`SELECT j.*,u.upi rupi FROM jobs j LEFT JOIN users u ON u.id=j.runner WHERE j.gid=? AND ((${LIVE}) OR j.status='printed' OR (j.status='paid' AND COALESCE(json_extract(j.pays,'$._done'),j.created)>?)) AND ${PARTY} AND ${SEES} ORDER BY j.due LIMIT 301`).bind(gid, now - 7 * 864e5, now - 864e5, me.id, me.id, me.id, ...seesParams(me)).all();
        // 6.20.0 — what the feed actually costs, in the log Workers already keeps. `rows_read` is the number the free
        // tier counts, and this route is the one that spends it; a day of these lines is the whole billing story.
        if (js.meta && js.meta.rows_read) console.log("state rows", js.meta.rows_read, "jobs", js.results.length, "gid", gid);
        // one row over the cap says the feed was cut, without a second COUNT: a silent cut looks like prints never posted
        const truncated = js.results.length > 300;
        // a finished run is only worth showing for a day; the row stays for the leaderboard
        const live = js.results.slice(0, 300).map(r => pj(r, me.id)).filter(j => !hidden.has(j.id));   // 6.3.3 — "delete for me" is a filter on your own window, not a delete
        // your own prints carry who has seen them, oldest first; nobody else's do
        try {
          await ready(env, "seen"); const sn = {};
          for (const r of (await env.DB.prepare("SELECT s.jid,s.uid FROM seen s JOIN jobs j ON j.id=s.jid WHERE j.gid=? AND j.owner=? AND j.created>? ORDER BY s.ts").bind(gid, me.id, now - 7 * 864e5).all()).results) (sn[r.jid] ||= []).push(r.uid);
          for (const j of live) if (j.owner === me.id) j.seen = sn[j.id] || [];
        } catch (e) { console.error("seen", e && e.message) }
        // announced runs: anyone can attach a print until the runner taps Start
        let runs = [];
        try {
          const rs = (await env.DB.prepare("SELECT * FROM runs WHERE gid=? AND status='open' AND starts>? ORDER BY starts LIMIT 20").bind(gid, now - 18e5).all()).results;
          const att = rs.length ? (await env.DB.prepare("SELECT * FROM jobs WHERE gid=? AND run_id IS NOT NULL AND status='open'").bind(gid).all()).results : [];
          runs = rs.map(r => { const mine = att.filter(j => j.run_id === r.id); return { id: r.id, runner: r.runner, starts: r.starts, note: r.note || "", n: mine.length, sum: mine.reduce((t, j) => t + cost(j), 0) } });
        } catch (e) { console.error("runs", e && e.message) } // database older than v2.5
        return J({ ver: VER, me: meOut(me), needsBatch: !me.batch, group: g, members: Object.fromEntries(ms.results.map(m => [m.id, m.name])), pfps, jobs: live, runs, truncated });
      }
      // one row per classmate, over the last 30 days. Aggregated here because /api/state deliberately
      // hides other people's finished jobs — a leaderboard built from it would be wrong.
      if (p === "/api/leaderboard") {
        const since = now - 30 * 864e5;
        // a private print is left out here too: the leaderboard is the class's view, and vis=self promises the class
        // never learns the print exists — not the file, not the amount, not even the count
        // 6.19.4 — bounded. Thirty days of a busy class is a few hundred rows; a term of them, parsed in JS on
        // every open, is not. The tail is old enough that it cannot change a ranking anybody reads.
        const js = (await env.DB.prepare("SELECT owner,runner,pages,copies,wants,pays,status FROM jobs WHERE gid=? AND created>? AND COALESCE(vis,'')<>'self' ORDER BY created DESC LIMIT 2000").bind(gid, since).all()).results;
        const ms = (await env.DB.prepare("SELECT id,name FROM users WHERE gid=?").bind(gid).all()).results;
        const st = new Map(ms.map(m => [m.id, { id: m.id, name: m.name || "Someone", sent: 0, sentPages: 0, carried: 0, carriedPages: 0, joined: 0, spent: 0, active: 0 }]));
        const get = id => { if (!st.has(id)) st.set(id, { id, name: "Someone", sent: 0, sentPages: 0, carried: 0, carriedPages: 0, joined: 0, spent: 0, active: 0 }); return st.get(id) };
        for (const j of js) {
          const w = wantsOf(j), pg = j.pages * T(row(j));
          const o = get(j.owner); o.sent++; o.sentPages += pg; if (j.status === "open") o.active++;
          if (j.runner) { const r = get(j.runner); r.carried++; r.carriedPages += pg }
          for (const u of Object.keys(w)) get(u).joined++;
          const [ps] = paysOf(j); // never let the _done stamp turn into a phantom member
          for (const [u, v] of Object.entries(ps)) get(u).spent += (v && v.a) || 0;
        }
        const rows = [...st.values()].sort((a, b) => b.carriedPages - a.carriedPages || b.sentPages - a.sentPages || String(a.name).localeCompare(String(b.name)));
        return J({ since, rows });
      }
      if (p === "/api/jobs" && req.method === "POST") {
        // 6.8.0 — formData() reads the whole body into memory first, so the size check below only ever saw a file
        // the Worker had already loaded. A 100 MB post was a 1102 before it was a 400.
        if (+(req.headers.get("content-length") || 0) > MAXFILE + 65536) return J({ error: "Pick a file under 20 MB" }, 413);
        const f = await req.formData(), file = f.get("file");
        const m = (() => { try { return JSON.parse(f.get("meta") || "{}") || {} } catch { return null } })();
        if (!m || typeof m !== "object") return J({ error: "Bad request" }, 400);
        const id = rnd(6), due = now + Math.min(72, Math.max(1, +m.dueH || 4)) * 36e5;
        // for the whole class (no batch) or for your own batch only
        const batch = m.batch == null || m.batch === "" ? null : batchOf(m.batch);
        if (m.batch != null && m.batch !== "" && (!batch || batch !== me.batch)) return J({ error: me.batch ? "You can post to your own batch or the whole class" : "Pick your batch in your profile first" }, 400);
        // a shop order: no file to print, and one price for the whole cart, worked out here from the same
        // list the page renders — the browser never sends an amount
        if (m.kind === "order") {
          const picked = (Array.isArray(m.items) ? m.items : []).slice(0, 20)
            .map(i => ({ it: ITEMS.find(x => x.id === String(i.id)), qty: Math.min(50, Math.max(0, i.qty | 0)) }))
            .filter(i => i.it && i.qty > 0);
          if (!picked.length) return J({ error: "Your cart is empty" }, 400);
          const amt = picked.reduce((s, i) => s + i.it.price * i.qty, 0);
          if (amt > CAP) return J({ error: `A single order stays under Rs ${CAP}` }, 400);
          const note = picked.map(i => `${i.qty}\u00d7 ${i.it.name}`).join(", ").slice(0, 120);
          // 6.8.0 — an order is a post: it lands in the same feed and rings the same phones, so it takes the same
          // hourly and active-job caps. It used to go straight into jobs and skip both.
          const blocked = await postingBlock(env, me, limit);
          if (blocked) return J({ error: blocked.error }, blocked.status);
          await env.DB.prepare("INSERT INTO jobs(id,gid,owner,file,pages,due,colour,two,copies,note,status,amt,hasfile,created,batch) VALUES(?,?,?,'Shop order',1,?,0,0,1,?,'open',?,0,?,?)").bind(id, gid, me.id, due, note, amt, now, batch).run();
          await attachRun(env, gid, id, m, now, batch);
          ping(gid, { k: "new", id, owner: me.id, actor: me.id, b: batch });
          return J({ id, amt });
        }
        if (!file || typeof file === "string") return J({ error: "Pick a file" }, 400);
        if (file.size > MAXFILE) return J({ error: "Pick a file under 20 MB" }, 400);
        if (!file.size) return J({ error: "That file is empty" }, 400);
        const buf = await file.arrayBuffer(), name = String(m.file || file.name).slice(0, 120), type = looks(buf, name);
        if (!type) return J({ error: "That file type isn't supported. Use a PDF, Office file, text file or image." }, 415);
        // never price below what the file holds. shortcut: only PDFs up to 8 MB (free plan has 10 ms CPU), and pages
        // inside compressed object streams aren't seen; above that we keep the app's count. Upgrade: count in the app and sign it.
        const counted = type === "application/pdf" && buf.byteLength <= 8 << 20;
        const real = counted ? pdfPages(new Uint8Array(buf)) : 0;
        const pages = Math.min(500, Math.max(1, m.pages | 0, real)), copies = Math.min(50, Math.max(1, m.copies | 0));
        // every cap a print has — the Rs 200 one, the hourly one, ten active — lives in createJob, so the
        // To-Do automations get exactly the same rules instead of none
        // only me: the print is real, it is priced, and nobody else ever sees it — not the feed, not a
        // preview, not a notification. It also cannot ride a shared run: a runner who cannot see it cannot
        // carry it, so a private print is carried by its own owner or not at all.
        const vis = m.vis === "self" ? "self" : null;
        if (vis) await ready(env, "vis");
        const size = m.size === "A3" ? "A3" : null;
        if (size) await ready(env, "size");
        const made = await createJob(env, me, {
          id, gid, name, pages, copies, colour: !!m.colour, two: !!m.two, size, due, vis,
          note: String(m.note || ""), batch: vis ? null : batch, type, buf, ttl: ttl(due, now), now, limit, ping,
          unverified: !counted,   // the page count is the poster's, and the cap is priced on it
        });
        if (made.error) return J({ error: made.error }, made.status);
        if (!vis) await attachRun(env, gid, id, m, now, batch);
        return J({ id });
      }
      // edit a print: metadata, or a new file, inside the first ten minutes and only while nobody has it
      const ed = p.match(/^\/api\/jobs\/(\w+)$/);
      if (ed && req.method === "PATCH") {
        if (await limit("ed:" + me.id, 20, 3600000)) return J({ error: "Slow down a little." }, 429);
        if (+(req.headers.get("content-length") || 0) > MAXFILE + 65536) return J({ error: "Pick a file under 20 MB" }, 413);
        // 6.8.0 — the ownership check lived inside editJob, which runs after the old file has been read out of KV
        // and parsed for a page count. Any student could make the Worker do that for any job id they liked; the
        // same three answers, given before the work instead of after it.
        const own = await env.DB.prepare("SELECT owner,status,created FROM jobs WHERE id=? AND gid=?").bind(ed[1], gid).first();
        if (!own) return J({ error: "Not found" }, 404);
        if (own.owner !== me.id) return J({ error: "Only the owner can edit a print" }, 403);
        if (own.status !== "open") return J({ error: "Someone already took this print. Ask them to release it first." }, 409);
        if (now - (own.created || 0) > EDIT_WINDOW) return J({ error: "A print can only be edited in the first 10 minutes." }, 409);
        const multipart = /multipart\/form-data/i.test(req.headers.get("content-type") || "");
        const f = multipart ? await req.formData() : null;
        const meta = f ? (() => { try { return JSON.parse(f.get("meta") || "{}") || {} } catch { return null } })() : await req.json().catch(() => ({}));
        if (!meta || typeof meta !== "object") return J({ error: "Bad request" }, 400);
        const file = f ? f.get("file") : null;
        let buf = null, type = null, name = String(meta.file || "").slice(0, 120);
        if (file && typeof file !== "string") {
          if (file.size > MAXFILE) return J({ error: "Pick a file under 20 MB" }, 400);
          if (!file.size) return J({ error: "That file is empty" }, 400);
          buf = await file.arrayBuffer(); name = String(meta.file || file.name).slice(0, 120);
          type = looks(buf, name);
          if (!type) return J({ error: "That file type isn't supported. Use a PDF, Office file, text file or image." }, 415);
        }
        // the same floor the post route has: an edit must not price a PDF below the pages it holds, the new file's
        // or, when only the numbers change, the one already stored
        let real = 0;
        if (buf) real = type === "application/pdf" && buf.byteLength <= 8 << 20 ? pdfPages(new Uint8Array(buf)) : 0;
        else {
          const old = await getFile(env, ed[1]);
          if (old.value && old.type === "application/pdf" && old.value.byteLength <= 8 << 20) real = pdfPages(new Uint8Array(old.value));
        }
        // 6.19.3 — only a deadline the body actually names moves. A full form sends `dueH` every time, and rebasing
        // it on `now` pushed a one-hour print out to a full hour from the edit, nine minutes at a time.
        const due = meta.dueH == null ? null : now + Math.min(72, Math.max(1, +meta.dueH || 4)) * 36e5;
        // both rules at once: the size column must exist for an A3 edit, and an edit may not price a PDF below
        // the pages it actually holds (a 40-page file edited down to 1 used to undercharge the runner)
        await ready(env, "edited"); await ready(env, "size");
        const r = await editJob(env, me, { id: ed[1], gid, pages: meta.pages == null ? null : Math.max(1, meta.pages | 0, real), copies: meta.copies, colour: meta.colour, two: meta.two, size: meta.size === "A3" ? "A3" : null, note: meta.note, name, due, buf, type, ttl: ttl(due ?? now + 4 * 36e5, now), now, ping });
        if (r.error) return J({ error: r.error }, r.status);
        return J({ id: r.id, cost: r.cost });
      }
      if (p === "/api/drops" && req.method === "POST") {
        if (await limit("drops:" + me.id, 30, 600000)) return J({ error: "Too many tries. Wait ten minutes." }, 429);
        const body = await req.json().catch(() => ({})), pair = body.pair ?? null, ids = (body.ids || []).slice(0, 25);
        if (!ids.length) return J({ error: "No jobs in your run" }, 400);
        const rs = (await env.DB.prepare(`SELECT id,owner,runner,file,batch,vis FROM jobs WHERE gid=? AND runner=? AND status='taken' AND id IN (${ids.map(() => "?").join(",")})`).bind(gid, me.id, ...ids).all()).results;
        if (!rs.length) return J({ error: "No jobs in your run" }, 400);
        await env.DB.prepare("DELETE FROM drops WHERE exp<=?").bind(now).run();
        // the phone only ever adopts the code the shop PC shows; it never makes one of its own
        if (pair == null) return J({ error: "Scan the QR on the shop PC first" }, 400);
        let code = null, exp = now + 300000;
        {
          // adopt the code the shop PC is showing. One statement: it is free (uid NULL) or already this runner's
          // (a second send to the same PC), and still alive. Anything else is somebody else's, or dead.
          exp = now + 600000;
          // 6.19.4 — and not across classes: `gid IS NULL` is a fresh PC code, `gid=?` is this runner's own earlier
          // send. A code already adopted by another class is somebody else's room, whatever the six digits say.
          if (!/^\d{6}$/.test(String(pair)) || !(await env.DB.prepare("UPDATE drops SET uid=?,gid=?,exp=? WHERE code=? AND (uid IS NULL OR uid=?) AND (gid IS NULL OR gid=?) AND exp>?").bind(me.id, gid, exp, String(pair), me.id, gid, now).run()).meta.changes)
            return J({ error: "That PC code expired or belongs to another runner. Look at the PC screen for the current code." }, 409);
          code = String(pair);
        }
        // the claim is a 30-minute loan, but the file is at the shop PC now: refresh it from this moment, or a
        // slow xerox queue sweeps the job back into the feed while it is already printed
        const lease = now + LEASE_SEND;
        for (const r of rs) {
          // the claim is a 30-minute loan and this loop is not atomic: if it lapsed and sweep() reopened the job,
          // stamping `sent` and a fresh lease on an open row leaves a countdown nobody owns
          const up = await env.DB.prepare("UPDATE jobs SET sent=1, lease=? WHERE id=? AND runner=? AND status='taken'").bind(lease, r.id, me.id).run();
          if (up.meta.changes) ping(gid, { k: "printing", id: r.id, owner: r.owner, file: r.file, actor: me.id, ...aud(r) });
        }
        return J({ code, exp });
      }
      // file bytes: owner, runner, or any classmate (so the file can be previewed before it is accepted)
      let m;
      if ((m = p.match(/^\/api\/jobs\/(\w+)\/file$/))) {
        const j = await env.DB.prepare("SELECT * FROM jobs WHERE id=? AND gid=?").bind(m[1], gid).first();
        if (!j || !sees(j, me)) return J({ error: "Not found" }, 404);
        const f = await getFile(env, j.id), value = f.value;
        if (!value) return J({ error: "File expired" }, 404);
        return new Response(value, { headers: { "content-type": f.type || "application/octet-stream", "content-length": String(value.byteLength), "content-disposition": "inline", "x-content-type-options": "nosniff", "cache-control": "private, max-age=120", ...cors } });
      }
      // renew a stale print: due again in 24 h, and the file saved again so it lives until the new delete time
      if ((m = p.match(/^\/api\/jobs\/(\w+)\/renew$/)) && req.method === "POST") {
        if (await limit("rn:" + me.id, 20, 3600000)) return J({ error: "Slow down a little." }, 429); // each renew is a KV write
        const j = await env.DB.prepare("SELECT id,owner,file,hasfile,batch,vis FROM jobs WHERE id=? AND gid=? AND owner=? AND status='open'").bind(m[1], gid, me.id).first();
        if (!j) return J({ error: "Only your own open prints can be renewed" }, 409);
        const f = j.hasfile ? await getFile(env, j.id) : null;
        if (f && !f.value) return J({ error: "The file has already expired. Post it again." }, 410); // posted before files lived this long
        const due = now + 24 * 36e5;
        if (f) await putFile(env, j.id, f.value, ttl(due, now), f.type);
        // `created` is reset on purpose: it is the feed's recency clock (LIVE = created > now-7d), so a renewed
        // print has to count as alive again. It is also the edit window's clock, so a renew does buy ten more
        // minutes of editing — bounded by the rule in editJob that refuses an edit once anyone has joined, so it
        // can only ever be reopened against your own print, with nobody to reprice.
        await env.DB.prepare("UPDATE jobs SET created=?,due=? WHERE id=? AND status='open'").bind(now, due, j.id).run();
        ping(gid, { k: "renew", id: j.id, file: j.file, owner: me.id, actor: me.id, ...aud(j) });
        return J({ ok: true, due, created: now });
      }
      if ((m = p.match(/^\/api\/jobs\/(\w+)$/)) && req.method === "DELETE") {
        const was = await env.DB.prepare("SELECT owner,batch,vis FROM jobs WHERE id=? AND gid=?").bind(m[1], gid).first();
        const r = await env.DB.prepare("DELETE FROM jobs WHERE id=? AND gid=? AND owner=? AND status='open'").bind(m[1], gid, me.id).run();
        if (!r.meta.changes) return J({ error: "Can't withdraw now" }, 409);
        await delFile(env, m[1]); ping(gid, { k: "gone", id: m[1], actor: me.id, ...aud(was || {}) }); return J({ ok: true });
      }
      // one call for a whole run: taking 6 jobs or finishing them is a single round trip, not six
      // the app reports the classmates' prints that were on screen; only prints this student can see are recorded
      if (p === "/api/seen" && req.method === "POST") {
        const ids = [...new Set(((await req.json().catch(() => ({}))).ids || []).slice(0, 100).map(String))].filter(x => /^\w+$/.test(x));
        if (!ids.length || await limit("seen:" + me.id, 300, 3600000)) return J({ ok: true }); // a lost "seen" is harmless
        await ready(env, "seen"); await ready(env, "vis");
        await env.DB.prepare(`INSERT OR IGNORE INTO seen(jid,uid,ts) SELECT j.id,?,? FROM jobs j WHERE j.id IN (SELECT value FROM json_each(?)) AND j.gid=? AND j.owner!=? AND ${SEES}`)
          .bind(me.id, now, JSON.stringify(ids), gid, me.id, ...seesParams(me)).run();
        return J({ ok: true });
      }
      // only the print's owner gets the list: who saw it and when, and who it reaches that has not yet
      if ((m = p.match(/^\/api\/jobs\/(\w+)\/seen$/)) && req.method === "GET") {
        const j = await env.DB.prepare("SELECT owner,batch FROM jobs WHERE id=? AND gid=?").bind(m[1], gid).first();
        if (!j || j.owner !== me.id) return J({ error: "Not found" }, 404);
        await ready(env, "seen");
        const seen = (await env.DB.prepare("SELECT s.uid,s.ts,u.name FROM seen s JOIN users u ON u.id=s.uid WHERE s.jid=? ORDER BY s.ts DESC").bind(m[1]).all()).results;
        const not = (await env.DB.prepare("SELECT id uid,name FROM users WHERE gid=? AND id!=? AND (? IS NULL OR batch=?) AND id NOT IN (SELECT uid FROM seen WHERE jid=?) ORDER BY name").bind(gid, me.id, j.batch, j.batch, m[1]).all()).results;
        return J({ seen, not });
      }
      if (p === "/api/jobs/batch" && req.method === "POST") {
        const b = await req.json().catch(() => ({})), act = String(b.act || ""), ids = [...new Set((b.ids || []).slice(0, 25).map(String))];
        if (!["take", "release", "printed"].includes(act)) return J({ error: "Unknown action" }, 400);
        if (!ids.length) return J({ error: "Nothing selected" }, 400);
        const done = [], failed = [], rows = await preload(env, gid, ids);
        for (const id of ids) {
          const r = await actOn(env, gid, me, id, act, {}, rows.get(id));
          if (r.error) failed.push({ id, error: r.error });
          else { done.push(id); if (r.ev) ping(gid, r.ev) }
        }
        return J({ done, failed });
      }
      // a run is an announcement, not a new job state: joining only tags the print, and Start is the
      // same `take` the batch route already runs — same Rs 200 cap, same lease clock, no new state machine
      if (p === "/api/runs" && req.method === "POST") {
        if (await limit("run:" + me.id, 8, 3600000)) return J({ error: "Slow down a little." }, 429);
        const b = await req.json().catch(() => ({}));
        const starts = Math.round(+b.starts || 0), note = String(b.note || "").slice(0, 80);
        if (!(starts > now + 3e5 && starts < now + 12 * 36e5)) return J({ error: "Pick a time between 5 minutes and 12 hours from now" }, 400);
        await env.DB.prepare("UPDATE runs SET status='done' WHERE runner=? AND gid=? AND status='open'").bind(me.id, gid).run();
        const rid = rnd(6);
        await env.DB.prepare("INSERT INTO runs(id,gid,runner,starts,note,status,created) VALUES(?,?,?,?,?,'open',?)").bind(rid, gid, me.id, starts, note, now).run();
        ping(gid, { k: "runnew", id: rid, runner: me.id, actor: me.id });
        return J({ id: rid, starts });
      }
      if ((m = p.match(/^\/api\/runs\/(\w+)\/(start|cancel)$/)) && req.method === "POST") {
        const r = await env.DB.prepare("SELECT * FROM runs WHERE id=? AND gid=?").bind(m[1], gid).first();
        if (!r) return J({ error: "That run is gone" }, 404);
        if (r.runner !== me.id) return J({ error: "Only the runner can do that" }, 403);
        if (r.status !== "open") return J({ error: "That run is already done" }, 409);
        if (m[2] === "cancel") {
          await env.DB.prepare("UPDATE runs SET status='done' WHERE id=?").bind(r.id).run();
          await env.DB.prepare("UPDATE jobs SET run_id=NULL WHERE run_id=? AND status='open'").bind(r.id).run();
          ping(gid, { k: "runcancel", id: r.id, runner: me.id, actor: me.id });
          return J({ ok: true });
        }
        const ids = (await env.DB.prepare("SELECT id FROM jobs WHERE run_id=? AND gid=? AND status='open'").bind(r.id, gid).all()).results.map(x => x.id);
        const done = [], failed = [], rows = await preload(env, gid, ids);
        for (const id of ids) {
          const x = await actOn(env, gid, me, id, "take", {}, rows.get(id));
          if (x.error) failed.push({ id, error: x.error }); else { done.push(id); if (x.ev) ping(gid, x.ev) }
        }
        await env.DB.prepare("UPDATE runs SET status='done' WHERE id=?").bind(r.id).run();
        ping(gid, { k: "runstart", id: r.id, runner: me.id, actor: me.id });
        return J({ done, failed });
      }
      // GET /api/jobs/:id/paylog — who said they paid, how much, and when. Owner and runner only: it is their
      // disagreement, not the class's.
      if ((m = p.match(/^\/api\/jobs\/(\w+)\/paylog$/)) && req.method === "GET") {
        const j = await env.DB.prepare("SELECT owner,runner FROM jobs WHERE id=? AND gid=?").bind(m[1], gid).first();
        if (!j) return J({ error: "Not found" }, 404);
        if (me.id !== j.owner && me.id !== j.runner) return J({ error: "Not found" }, 404);
        let rows = [];
        try { rows = (await env.DB.prepare("SELECT uid,act,amt,mode,ts FROM pay_log WHERE jid=? ORDER BY ts").bind(m[1]).all()).results || [] } catch { }
        return J({ log: rows });
      }
      if ((m = p.match(/^\/api\/jobs\/(\w+)\/(take|release|printed|paid|copies|wants)$/)) && req.method === "POST") {
        const [, id, act] = m, b = await req.json().catch(() => ({}));
        const r = await actOn(env, gid, me, id, act, b);
        if (r.error) return J({ error: r.error }, r.code || 400);
        if (r.ev) ping(gid, r.ev);
        return J({ ok: true });
      }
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
      ["jobs", "DELETE FROM jobs WHERE created<? AND status!='printed'", [now - 35 * 864e5]],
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
  const ev = { k: act, id, file: j.file, owner: j.owner, runner: j.runner, actor: me.id, ...aud(j, me.id) };
  let r;
  if (act === "take") {
    // your own print is takeable: a classmate who runs to the xerox may as well carry their own pages, and
    // nothing is owed either way. The cap still counts the paper.
    // cap + claim in one statement: two runners can't both slip under Rs 200
    await ready(env, "size");   // the cap SQL prices an A3 sheet, and this is the query that reads it
    r = await env.DB.prepare(`UPDATE jobs SET status='taken',runner=?,lease=? WHERE id=? AND gid=? AND status='open' AND copies=? AND COALESCE(wants,'{}')=? AND ? <= ${CAP} - (SELECT COALESCE(SUM(COALESCE(t.amt, ${CE("t")})),0) FROM jobs t WHERE t.runner=? AND t.status='taken')`)
      .bind(me.id, Date.now() + LEASE_TAKE, id, gid, j.copies, j.wants || "{}", cost(j), me.id).run();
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
  const rs = (await env.DB.prepare("SELECT id,gid,owner,file,hasfile,batch,vis FROM jobs WHERE status='open' AND due < ? LIMIT 100").bind(now - KEEP).all()).results;
  if (!rs.length) break;
  for (const j of rs) {
    const r = await env.DB.prepare("DELETE FROM jobs WHERE id=? AND status='open' AND due < ?").bind(j.id, now - KEEP).run(); // not renewed in the meantime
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
  return rs.length;
}
// one sweep per isolate every 20 seconds: /api/state is polled by the whole class, and a write per poll
// would cost more than the feature is worth
const iceCache = new WeakMap(); // one credential set per isolate for 10 minutes
const swept = new WeakMap();
const maySweep = env => { const gap = env.SWEEP_GAP_MS == null ? 20000 : Number(env.SWEEP_GAP_MS), t = swept.get(env) || 0, n = Date.now(); if (n - t < gap) return false; swept.set(env, n); return true };

// the price of one row as SQL: one file, and test/price.test.mjs proves it equals core.js
