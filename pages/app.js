import { startScan } from "./scan.js";
import { createShop } from "./shopflow.js";
import { L, setLimits, API, WSB, clamp, T, cost, billed, bill, payers, unit, sheets, rateOf, due, bucket, ice, kind, isOrder, left, stale, pushState, visible, pl } from "./core.js";
import { h, mount, mountAll, list, fileIco, stepperV, swipeDown, buzz, hvOn, setHv } from "./ui.js";
import { createFeed } from "./feed.js";
import { createWrites } from "./opt.js";
import { VER, vq } from "./version.js";
// 8.1.14 — the release notes, generated from README.md by scripts/changelog.mjs. Static, like core.js: it inherits
// app.js's own URL, so it is precached with the shell and the sheet opens on a dead line.
import { CHANGELOG } from "./changelog.js";
import { createNet, ATTEMPTS } from "./net.js";
import { apply } from "./rules.js";
import { createLedger } from "./ledger.js";
import { recents, remember, forgetAll } from "./recents.js";
if (/[?&]demo/.test(location.search)) await import(vq("./demo.js")); // fake backend, see demo.js

const $ = s => document.querySelector(s);
let pcMod = null, pcNew = 0; // the shop PC layer, once this tab has opened it
const sh = $("#sheet"), pvEl = $("#pv"), feedEl = $("#feed"), runEl = $("#run"), toolsEl = $("#tools"), cartEl = $("#cart"), payEl = $("#pay"), authEl = $("#auth"), runPill = $("#runpill");
const BACK = h("svg", { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round" }, h("path", { d: "M15 5l-7 7 7 7" }));
const EYE = h("svg", { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round" }, h("path", { d: "M1.5 12S5 5.5 12 5.5 22.5 12 22.5 12 19 18.5 12 18.5 1.5 12 1.5 12z" }), h("circle", { cx: 12, cy: 12, r: 3 }));
const DL = h("svg", { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round" }, h("path", { d: "M12 4v11M7 10l5 5 5-5M5 20h14" }));

let staleVer = "";   // set when the worker reports a version this shell does not have
let snapAt = 0;       // when the saved copy was last written (see refresh)
// 8.1.5 — what the header reports. Not the socket's state: the one thing a student wants from that line is whether
// the feed in front of them is current. freshAt is when /api/state last answered, inFlight is a request in the air.
let freshAt = 0, inFlight = 0, fails = 0, ft = 0;
let token = "", me = null, group = null, members = {}, pfps = {}, rolls = {}, jobs = [], cut = false, cfg = null, ws = null, picks = new Set(), draft = null, pf = {}, flash = "", timer = 0, drop = null, pairC = null, scanCtl = null, sending = false, seq = 0, applied = 0, rt = 0, pay = null, online = true, live = false, ctl = null, finishing = false, sd = null, slideRaf = 0, runs = [];
const pend = {}, burstWas = {};   // the value the server last confirmed, per stepper, for the whole burst
// demo.js is imported above, so __demo is already set here: a demo session lives in memory, never in storage
try { token = (window.__demo ? "demo" : localStorage.getItem("pl-token")) || "" } catch (_) { }

const nm = id => members[id] || "Someone";
// 7.20.0 — the roll number, for the one screen that lists people: a name can be anything, a roll finds you
const rl = id => rolls[id] || "";
const col = id => { let x = 0; for (const c of String(id)) x = (x * 31 + c.charCodeAt(0)) % 360; return `hsl(${x} 55% 45%)` };
// 7.29.0 — one avatar, everywhere. `avV` drew initials while `avEl` drew the picture, so a classmate's photo
// appeared in Settings and nowhere else: not on their card in the chat, not in the ledger, not in a sheet. Both are
// the same rule now — the picture if they set one, the initial if they have not.
const avV = (id, c = "") => avEl(id, nm(id), c);
const myRun = () => jobs.filter(j => j.runner === me.id && j.status === "taken");
// a shop order rides the job table (no file, one price) — the server names it exactly this
// a shared code is reusable only while it covers exactly the jobs in the run right now
const codeCovers = J => !!drop && drop.exp > Date.now() && (drop.ids || []).join() === J.map(x => x.id).sort().join();
// 7.26.0 — the card in the chat lives in pages/feed.js now. This is the binding: the app's own name, avatar and eye
// icon, the three values this file reassigns (me, flash, runs), the selection Set, and the shop card dispatcher —
// which is created far below this line, so it is read at paint time rather than captured.
const feed = createFeed({ name: nm, av: avV, eye: EYE, state: { me: () => me, flash: () => flash, runs: () => runs, sel: () => sel }, shop: () => shop });
const chipRowV = (k, arr, cur) => h("div", { class: "opts" }, ...arr.map(v => h("button", { class: "opt" + (cur === v ? " on" : ""), "data-act": "pf", "data-k": k, "data-v": v }, v)));

/* 7.36.0 — the shelf: the last few prints made on this phone, with the settings they were printed at (pages/recents.js).
   Read once at boot and again after every post, because the sheet that shows it is drawn synchronously and a promise
   in the middle of a render is a sheet that flickers. An empty shelf draws nothing at all. */
let again = [];
recents().then(r => { again = r; if (draft && !draft.editId && !draft.file) addSheet() });

// Every request in the app goes through one module now (pages/net.js). These two lines are the binding: the
// token is read at call time, because it changes on sign-in, and a 401 signs this tab out unless the call was
// one of the two sign-in doors, where a 401 is an answer and not an expiry.
const net = createNet({
  api: () => API,
  token: () => token,
  on401: (p) => { if (/otp|verify/.test(p)) return false; logout(); return true },
});
const api = (p, o = {}) => net.json(p, o);
const run = async (f, msg, silent) => { try { return await f() } catch (e) { if (!silent) toast(msg || e.message); return null } };
// the demo has no server to send to: the bar fills on a clock, so the walkthrough shows the same thing
const sendFile = async (body, onp, onwait) => {
  if (!window.__demo) return net.upload("/api/jobs", body, onp, onwait);
  for (const p of [.18, .42, .66, .88]) { onp(p); await new Promise(r => setTimeout(r, 150)) }
  return api("/api/jobs", { method: "POST", body });
};

/* ---------- share diagnostics ----------
   A share target is invisible when it is wrong: Chrome lists nothing and says nothing. ?diag reports what this
   phone can actually see, so the next report is a fact instead of a guess. Nothing here is secret. */
async function diagSheet() {
  const rows = [], add = (k, v) => rows.push(h("div", { class: "mrow" }, h("span", null, k), h("b", null, String(v))));
  const link = document.querySelector('link[rel="manifest"]')?.href || "";
  add("Manifest", link ? link.replace(location.origin, "") : "(no <link rel=manifest>)");
  try {
    if (!link) throw new Error("no manifest link");
    const r = await fetch(link, { cache: "no-store" });
    add("Fetch", r.status);
    add("Content-type", r.headers.get("content-type") || "(none)");
    const m = await r.json().catch(() => null);
    const st = m && m.share_target;
    add("share_target", st ? "present" : "MISSING");
    if (st) {
      add("method", st.method || "GET");
      add("action", st.action || "(none)");
      add("enctype", st.enctype || "(none)");
      add("accept", ((st.params && st.params.files && st.params.files[0] && st.params.files[0].accept) || []).length + " types");
    }
    add("App name", (m && m.name) || "?");
  } catch (_) { add("Manifest", "fetch failed") }
  // Which browser this is decides everything: only a browser that mints a WebAPK can put an app in the share
  // sheet. Chrome does (Google's minting server), Samsung Internet does on Samsung hardware. Brave, Edge and
  // Opera install a browser-badged shortcut instead, and a shortcut never receives a share.
  const ua = navigator.userAgent;
  const brave = !!navigator.brave, edge = /Edg\//.test(ua), samsung = /SamsungBrowser/.test(ua), ff = /Firefox/.test(ua);
  const name = brave ? "Brave" : samsung ? "Samsung Internet" : edge ? "Edge" : ff ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : "another browser";
  const apk = brave || edge || ff;   // these install a shortcut, not a WebAPK
  add("Browser", name + " \u00b7 " + (ua.match(/Chrome\/[\d.]+/) || ["?"])[0]);
  add("Installed", matchMedia("(display-mode: standalone)").matches ? "yes (app)" : "no (browser tab)");
  add("SW control", navigator.serviceWorker?.controller ? "yes" : "no");
  add("Share target", apk
    ? "no \u2014 " + name + " installs a shortcut, and only a WebAPK reaches the share sheet. Install from Chrome."
    : "yes, once installed from Chrome");
  open([
    h("h2", null, "Share diagnostics"),
    h("div", { class: "sub" }, "What this phone can see. If the share sheet has no PrintLoop, screenshot this."),
    h("div", { class: "msec", style: "margin-top:12px" }, h("div", { class: "mlist" }, ...rows)),
  ]);
}

/* ---------- what is waiting on you ----------
   A print that is printed and unpaid, or money to collect, is a thing the other person is waiting on and this
   one has forgotten. Said once per entry into the chat, not per render: a nudge that repeats is a nudge that
   gets ignored. */
let nudgeT = 0;
function nudge() {
  clearTimeout(nudgeT);
  if (!me || !jobs.length) return;
  const owe = jobs.filter(j => j.status === "printed" && (j.owner === me.id || j.wants?.[me.id]) && !j.pays?.[me.id]);
  const coll = jobs.filter(j => j.status === "printed" && j.runner === me.id && payers(j).some(u => !j.pays?.[u]));
  const bits = [];
  if (owe.length) bits.push(`Rs ${owe.reduce((s, j) => s + bill(j, me.id).total, 0)} to pay for ${pl(owe.length, "print")}`);
  if (coll.length) bits.push(`Rs ${coll.reduce((s, j) => s + payers(j).filter(u => !j.pays?.[u]).reduce((t, u) => t + bill(j, u).total, 0), 0)} to collect`);
  if (bits.length) toast(bits.join(" \u00b7 "));
}

/* ---------- optimistic writes ----------
   A tap moves the screen, the request goes out behind it, and a refusal puts the old screen back with the
   reason. Two round trips used to sit in front of every paint — the write, then a full /api/state — and on
   the college wifi the second one was the slow one. Now the paint is first, the write is the only thing in
   front of it, and the refresh that follows is the reconcile. */
const clone = v => (v == null ? v : typeof structuredClone === "function" ? structuredClone(v) : JSON.parse(JSON.stringify(v)));
// everything a refusal may have to put back. profD rides along: a profile save repaints from it.
const snapState = () => ({ jobs: clone(jobs), runs: clone(runs), me: clone(me), group: clone(group), members: clone(members), profD: clone(profD), pinId });
const putState = s => { jobs = s.jobs; runs = s.runs; me = s.me; group = s.group; members = s.members; profD = s.profD; pinId = s.pinId };
const writes = createWrites({ snap: snapState, put: putState, paint: () => sync(), say: t => toast(t), after: () => kick() });
// opt(apply, send, label) — apply is the client's copy of what the server is about to do
let heldAt = 0;
const opt = (apply, send, label) => { heldAt = Date.now(); return writes.write(apply, send, label) };
// a write that never answers must not freeze the live feed for good: the hold lapses after 15 s
const holding = () => writes.busy() && Date.now() - heldAt < 15000;

// The feed moves on the tap and not on the reply. The transition itself is pages/rules.js — the same table the
// worker decides from — so the state painted here is the state the server will accept.
function localAct(id, act) {
  const j = jobs.find(x => x.id === id); if (!j) return false;
  const r = apply(j, act, me.id);
  if (r.error) return false;
  Object.assign(j, r.job);
  return true;
}
let toastT = 0;
function toast(t) {
  const e = $("#toast"); e.textContent = t;
  try { if (e.matches(":popover-open")) e.hidePopover(); e.showPopover() } catch (_) { }
  clearTimeout(toastT); toastT = setTimeout(() => { try { e.hidePopover() } catch (_) { } }, 2800);
}

/* ---------- auth ---------- */
// on the shop PC the sign-in screen sits over a live shop screen: always offer the way back to it
const authShow = v => { authEl.classList.add("on"); mount(authEl, h("div", null, ...v, pcMod ? h("button", { class: "big ghost", "data-act": "shoppc", style: "margin-top:8px" }, "Back to Shop PC") : null)) };
const googleHref = () => API + "/api/auth/google/start?return=" + encodeURIComponent(location.origin + location.pathname);
// a #login= link only counts if this browser started a sign-in: stops a planted link logging you into someone else's account
document.addEventListener("click", e => { if (e.target.closest?.('a[href*="/api/auth/google/start"]')) try { localStorage.setItem("pl-login-at", Date.now()) } catch (_) { } }, true);
const loginStarted = () => { let t = 0; try { t = +localStorage.getItem("pl-login-at"); localStorage.removeItem("pl-login-at") } catch (_) { } return Date.now() - t < 15 * 60e3 };
const AUTH_ERR = { badstate: "That sign-in link expired. Try again.", denied: "Sign-in cancelled.", domain: "Use your @student.sfit.ac.in Google account.", unverified: "Google hasn\u2019t verified that email address.", token: "Google sign-in failed. Try again.", emailtaken: "That college address is already linked to a different Google account. Ask your class admin.", nogoogle: "Google sign-in isn\u2019t set up on this deployment." };
// 6.3.3 — an avatar is a picture if the person set one, and their initial if they have not. The image comes
// from /api/pfp/<id>?v=<stamp>, so a new picture is a new URL and the browser cache does the rest.
const avEl = (id, name, cls = "") => {
  const at = id === me?.id ? (me.pfpAt || 0) : (pfps[id] || 0);
  return h("div", { class: "av " + cls, style: "--c:" + col(id) },
    at ? h("img", { class: "avimg", src: API + "/api/pfp/" + id + "?v=" + at, alt: "", loading: "lazy", decoding: "async" }) : (name || "?")[0]);
};
/* 7.36.0 — the demo, on the front door. A deployment is gated on one college's domain, so a student from anywhere
   else can never sign in, and the whole product is invisible to them. `?demo` runs a full fake class in the browser
   with no server and no account, and `&coach` walks through it — that link is the only surface this app has that is
   not one class wide. It sits under the sign-in rather than beside it, because signing in is what a real student
   came for, and a second big button would compete with the one that works. */
const demoLink = () => h("a", { class: "sub demolink", href: "?demo&coach" },
  "Not from SFIT? Open the demo \u2014 a whole class, no sign-in");
const authStart = (err = "") => authShow([
  h("div", { class: "av", style: "--c:var(--accent);width:56px;height:56px;font-size:24px" }, "P"),
  h("h2", { style: "font-size:28px;font-weight:600" }, "PrintLoop"),
  h("div", { class: "sub" }, "Print pooling for SFIT. Sign in with your college account."),
  h("a", { class: "big", href: googleHref(), style: "margin-top:8px" }, "Continue with college Google"),
  h("button", { class: "big ghost", "data-act": "reemail" }, "Use an email code instead"),
  h("div", { class: "sub" }, "Only @student.sfit.ac.in accounts. No passwords."),
  demoLink(),
  err ? h("div", { class: "warn" }, err) : null,
]);
const authEmail = (err = "") => authShow([
  h("div", { class: "av", style: "--c:var(--accent);width:56px;height:56px;font-size:24px" }, "P"),
  h("h2", { style: "font-size:28px;font-weight:600" }, "PrintLoop"),
  h("div", { class: "sub" }, "Print pooling for SFIT. Use your college email."),
  h("input", { type: "text", id: "em", placeholder: "you@student.sfit.ac.in", inputmode: "email", autocapitalize: "off", autocomplete: "email", "aria-label": "College email" }),
  h("button", { class: "big", "data-act": "otp" }, "Send code"),
  h("div", { class: "sub" }, "We\u2019ll email you a 6-digit code. No passwords."),
  cfg?.auth === "google" ? h("a", { class: "big ghost", href: googleHref() }, "Continue with college Google") : null,
  demoLink(),
  err ? h("div", { class: "warn" }, err) : null,
]);
const authCode = email => authShow([
  h("h2", { style: "font-size:28px;font-weight:600" }, "Check your email"),
  h("div", { class: "sub" }, "Code sent to " + email),
  h("input", { type: "text", id: "oc", inputmode: "numeric", maxlength: "6", placeholder: "000000", "aria-label": "Six-digit code from the email", style: "font-size:28px;height:64px;text-align:center;letter-spacing:8px", autocomplete: "one-time-code" }),
  h("button", { class: "big", "data-act": "verify", "data-email": email }, "Verify"),
  h("div", { class: "two" }, h("button", { class: "big ghost", "data-act": "otp2", "data-email": email }, "Resend code"), h("button", { class: "big ghost", "data-act": "reemail" }, "Change email")),
]);
const authRetry = (msg = "Check your connection. You\u2019re still signed in.") => authShow([
  h("h2", { style: "font-size:28px;font-weight:600" }, "Can\u2019t reach PrintLoop"),
  h("div", { class: "sub" }, msg),
  h("button", { class: "big", "data-act": "retry" }, "Try again"),
]);
const authProfile = () => authShow([
  h("h2", { style: "font-size:28px;font-weight:600" }, "About you"),
  h("div", { class: "sub" }, "This puts you in your class group."),
  h("input", { type: "text", id: "pn", placeholder: "Full name", maxlength: "40", value: pf.name || "" }),
  h("input", { type: "text", id: "pu", placeholder: "UPI ID (name@bank)", "aria-label": "UPI ID", autocapitalize: "off", value: pf.upi || "" }),
  // 7.20.0 — set once, never editable: it is how the class finds you whatever you call yourself
  h("input", { type: "text", id: "pr", placeholder: "Roll number (e.g. 07)", "aria-label": "Roll number", autocapitalize: "characters", maxlength: "20", value: pf.roll || "" }),
  h("div", { class: "lbl" }, "Branch"), chipRowV("branch", cfg.branches, pf.branch),
  h("div", { class: "lbl" }, "Year"), chipRowV("yr", cfg.years, pf.yr),
  h("div", { class: "lbl" }, "Division"), chipRowV("sec", cfg.divs, pf.sec),
  h("button", { class: "big", style: "margin-top:12px", "data-act": "saveprof", disabled: !(pf.branch && pf.yr && pf.sec) }, "Join my group"),
  h("div", { class: "sub" }, "Runner pay-outs go to your UPI ID. Only classmates see your name."),
]);

/* ---------- first paint: the saved copy now, the server's answer in a moment ---------- */
// The last state this device saw, in Cache Storage. It is a snapshot, so it is labelled as one under the header
// and replaced by the first reply from /api/state; a copy older than a day is not shown at all.
const SCACHE = "pl-state", SURL = "/api/state";
// Cache Storage can be slow to open, and in private mode it can fail or hang outright: it must never be able to
// hold the first paint, so every read is raced against a short clock and a miss is just a miss.
const within = (p, ms, fb) => Promise.race([p, new Promise(r => setTimeout(() => r(fb), ms))]);
const stateCache = {
  async get() { try { const c = await caches.open(SCACHE), r = await c.match(SURL); return r ? { d: await r.json(), ts: +r.headers.get("x-pl-ts") || 0 } : null } catch (_) { return null } },
  async put(d) { try { const c = await caches.open(SCACHE); await c.put(SURL, new Response(JSON.stringify(d), { headers: { "content-type": "application/json", "x-pl-ts": String(Date.now()) } })) } catch (_) { } },
  async drop() { try { await caches.delete(SCACHE) } catch (_) { } },
};
// 6.19.4 — the one place a /api/state reply becomes module state. `s` is the request's sequence number, so a reply
// that lost the race is dropped here instead of in a second copy of these seven assignments.
const applyState = (d, s) => {
  if (s != null) { if (s < applied) return false; applied = s }
  clearTimeout(skelT);   // the state beat the skeleton: it never paints, so a fast open shows the app, not grey blocks
  me = d.me; group = d.group; members = d.members; pfps = d.pfps || {}; rolls = d.rolls || {}; jobs = d.jobs; cut = !!d.truncated; runs = d.runs || [];
  authEl.classList.remove("on"); sync(); return true;
};
// The boot screen leaves only when there is something to look at AND the stylesheet has applied, so the app is
// never revealed half-dressed. The timer is the floor: a stylesheet that never fires onload cannot trap anyone.
let cssOk = false, painted = false, bootGone = false, skelT = 0;
function reveal() {
  if (bootGone || !cssOk || !painted) return;
  bootGone = true; window.plBootDone = true;
  try { window.plBootTipStop && window.plBootTipStop() } catch (_) { }
  const b = $("#boot"); if (!b) return;
  b.dataset.done = "1"; setTimeout(() => b.remove(), 150);   // 7.12.0 — the fade is 120ms now, not 260+320
}
// app.css is loaded with media="print" and flipped to all on load, so "has it applied yet" is a question this
// module can answer itself: the inline onload may have fired before this module even ran.
const cssApplied = () => { try { return [...document.styleSheets].some(s => /app\.css/.test(s.href || "") && s.media.mediaText !== "print") } catch (_) { return false } };
window.plCssReady = () => { cssOk = true; reveal() };
cssOk = cssApplied();
try { document.querySelector('link[rel="stylesheet"][href*="app.css"]')?.addEventListener("load", () => { cssOk = true; reveal() }) } catch (_) { }
setTimeout(() => { cssOk = true; reveal() }, 1600);
/* 7.34.0 — and the floor for the other half of the wait. The stylesheet has had one since 6.5.2; the data did not, so
   a request that never answers (a connection that dies mid-load, a module that 404s against a shell cached from an
   older deploy) left the boot screen at 88% for ever. Six seconds is past every honest path; the skeleton is already
   on screen by then, so revealing it is a slow app, not an empty one. */
setTimeout(() => { painted = true; reveal() }, 6000);
// The saved-copy strip: only while a cached feed is on screen and the network has not answered.
function savedChip(on, ts) {
  const el = $("#saved"), t = $("#savedtxt");
  if (!el) return;
  el.hidden = !on; el.classList.toggle("on", !!on);
  if (on && t) { const age = ts ? Date.now() - ts : 0; t.textContent = age > 120000 ? `Saved copy from ${ago(ts)} \u00b7 updating` : "Saved copy \u00b7 updating" }
}
// No saved copy (a first open, or a new phone): the shape of the feed, so the wait has a floor plan.
function skeletonFeed() {
  list(feedEl, Array.from({ length: 5 }, (_, i) => ({ k: "sk" + i, v: h("div", { class: "skcard", "aria-hidden": "true" },
    h("div", { class: "skrow" },
      h("div", { class: "skav skel" }),
      h("div", { style: "flex:1" }, h("div", { class: "skl skel", style: "width:62%" }), h("div", { class: "skl skel", style: "width:36%;margin-top:9px" }))),
    h("div", { class: "skl skel", style: "width:86%" }),
    h("div", { class: "skl skel", style: "width:48%" })) })));
}
function logout() {
  // the one API call that stays off net.js: it is the sign-out, and net.js signs out on a 401 — routing this
  // through it would be circular. Fire and forget: a logout that fails still ends the session on this device.
  // The push address goes first, while the session can still remove it, or this phone keeps ringing for them.
  const auth = { Authorization: "Bearer " + token };
  if (token) (async () => {
    try {
      const sub = await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription();
      if (sub) { await fetch(API + "/api/push/sub", { method: "DELETE", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => { }); await sub.unsubscribe() }
    } catch (_) { }
    fetch(API + "/api/logout", { method: "POST", headers: auth }).catch(() => { });
  })();
  again = []; forgetAll();   // the "print again" shelf holds this student's own files
  try { localStorage.removeItem("pl-token"); Object.keys(localStorage).filter(k => k.startsWith("pl_todo_cache") || k.startsWith("pl_gd")).forEach(k => localStorage.removeItem(k)) } catch (_) { } // a shared phone keeps no one's To-Do, and no one's Drive grant
  ctl?.abort(); clearTimeout(rt); applied = ++seq;   // a refresh still in the air must not repaint the feed we are signing out of
  token = ""; me = null; online = true; live = false; pairC = null; stopScan(); stateCache.drop();   // the saved copy is one person's feed
  if (ws) { ws.onclose = null; ws.close(); ws = null }
  layers.splice(0).forEach(l => l.close()); // drop every open overlay without fighting history
  runEl.classList.remove("on"); payEl.classList.remove("on"); pay = null; close(); toolsReady = false; toolsMod = null; toolsSeed = null; toolsEl.innerHTML = ""; shopMod?.clear(); $("#app").dataset.page = "chat"; markNav("chat");
  if (pvEl.open) pvEl.close();
  cfg?.auth === "google" ? authStart() : authEmail();
}
async function boot() {
  // 7.31.0 — a mode left on from another device is checked against this screen. 7.33.1 — and the sample is taken
  // on every cold open, not only when the Appearance page happens to be opened: the boot animation is the one
  // moment the panel is certainly at its peak, and the answer decides whether a switch exists at all.
  verifyHr().catch(() => { });
  // Both requests start together and the first one on screen wins: the saved copy from last time, or the
  // server's answer. Neither waits for the other, so a slow cache cannot delay a fast network.
  const netP = api("/api/state").then(d => ({ d }), e => ({ e }));
  const cfgP = cfg ? null : api("/api/config").catch(() => null);   // beside the feed, not after it: one round trip less before the first paint
  const savedP = token ? within(stateCache.get(), 1500, null) : Promise.resolve(null);
  const first = await Promise.race([netP, savedP.then(s => ({ s }))]);
  let saved = null;
  if (first.s && first.s.d && first.s.d.me && Date.now() - first.s.ts < 864e5) {
    saved = first.s; applyState(saved.d); savedChip(true, saved.ts);
  }
  painted = true; reveal();
  let r = await netP;
  /* 7.35.2 — A TRANSIENT 500 IS NOT NEWS. A cold open fires /api/state, /api/config and a socket ticket at once, and
     one of them now and then lands on a D1 hiccup and comes back 500 carrying the worker's own two words: "Server
     error". That sentence reached the person as a toast over a working app, and the honest answer to a hiccup is to
     ask again, not to report it. One quiet retry, and only then the saved copy or a plain screen in words. */
  if (r.e && r.e.status >= 500) { await new Promise(x => setTimeout(x, 700)); r = await api("/api/state").then(d => ({ d }), e => ({ e })) }
  if (r.e) {
    if (/profile/i.test(r.e.message)) { pf = {}; authProfile(); return true }
    // the network is gone, but this phone still has the last feed it saw: keep it, label it, and say so
    if (!saved) { const s = await savedP; if (s && s.d && s.d.me && Date.now() - s.ts < 864e5) { saved = s; applyState(s.d) } }
    if (saved) {
      savedChip(true, saved.ts);
      /* 8.1.5 — a 500 used to be announced as "Offline · showing the saved copy", and then boot() returned: no
         socket, no retry, and the strip stayed up even after the feed came back. A phone with a working connection
         was told it was offline while the server was the one having the problem, which is the report this comes
         from. Say which of the two it is, and then do something about it. */
      const off = navigator.onLine === false || !r.e.status;
      toast(off ? "Offline \u00b7 showing the saved copy" : "The server is busy \u00b7 showing the saved copy");
      connect(); kick();
      return true;
    }
    // a 500 that survived the retry is a server that is busy, not a phone that is broken: say that, and never toast
    // the server's own wording (run(boot) would have put "Server error" on screen)
    if (r.e.status >= 500) { authRetry("The server is having a moment. Nothing is lost \u2014 try again."); return true }
    throw r.e;
  }
  // 7.35.2 — the config read is the last nicety of a boot that has already worked: the state is applied and the
  // socket is next. It used to throw out of boot() when it failed, which put the error on screen over a usable app.
  // Without it the limits fall back to core.js's own and push is simply not offered.
  try { cfg = cfg || await cfgP || await api("/api/config") } catch (_) { }
  if (cfg) setLimits(cfg.limits);
  freshAt = Date.now(); fails = 0; applyState(r.d); stateCache.put(r.d); savedChip(false); connect(); askPush(true);
  // a QR from another device: open Share with the code already typed, then drop it from the URL. The key rides
  // in the fragment too, so a scanned link is end to end — a fragment is never sent to the server.
  const sm = /^#share=(\d{6})(?:&k=([\w-]+))?$/.exec(location.hash);
  if (sm) { sharePrefill = sm[1]; sharePrefillKey = sm[2] || ""; try { history.replaceState(null, "", location.pathname + location.search) } catch (_) { } setPage("share") }
  if (/[?&]diag\b/.test(location.search)) diagSheet();   // ?diag: what this phone can see about the share target
  if (await takeShared()) return true;              // a file shared from another app opens the sheet with it
  if (window.__demo && !/[?&]coach\b/.test(location.search)) toast("Demo mode \u00b7 fake data, resets on reload"); return true;
}
// The first-run tour, lazily imported: a phone that has already signed in never downloads it, and it can
// never block sign-in — a failed import just falls through to the auth screen. `look` is the signed-in
// ?onboarding case, which closes back into the app instead of into a sign-in screen; `force` is Profile's
// Retake, which must run even though this device has already finished the tour.
async function tour(look, force) {
  const google = cfg?.auth === "google";
  try {
    const m = await import(vq("./onboarding.js"));
    const opts = {
      google, googleHref: google ? googleHref() : "",
      onDone: look ? () => { } : () => (google ? authStart() : authEmail()),
      onEmail: look ? () => { } : authEmail,
    };
    return force ? m.start(opts) : m.maybe(opts);
  } catch (_) { return false }
}
// The walkthrough: a guiding hand on the real app. Only ever on ?demo&coach, so it runs on fake data held in
// memory and nothing a person taps is saved or sent. It finishes the tour and hands back to sign-in.
async function coach() {
  try {
    const m = await import(vq("./coach.js"));
    m.start({ onDone: () => location.replace(location.pathname) });
  } catch (_) { location.replace(location.pathname) }
}
/* 8.1.11 — the app tour: the same rings and the same hand, on the student's own screens instead of a practice
   class. Two flows only, because they are the two a new student gets wrong — a print that goes round the class,
   and a print that goes to the counter. Every step is read-only or a tab switch: it writes one flag and posts
   nothing, so a tour can never leave a print in the feed to explain what a print is. */
let guiding = 0;
async function guide() {
  if (guiding) return;                       // the row can be tapped twice while the module is still loading
  guiding = 1;
  try {
    // 8.1.11 — the walk rings elements that live on the feed page, and Profile's row is on Profile: starting there
    // skipped every step, because a step whose target is missing is skipped by design. Come home first.
    if ((document.getElementById("app") || {}).dataset?.page !== "chat") await setPage("chat");
    const m = await import(vq("./coach.js"));
    m.appTour({ onDone: () => setPage("chat") });
  } catch (_) { } finally { guiding = 0 }
}
// once, on the first signed-in open after the welcome film. Both flags are localStorage and both are the person's:
// finishing the tour says this phone has seen the tour, never that it has seen the film.
function guideOnce() {
  try {
    if (!localStorage.getItem("pl_ob_done") || localStorage.getItem("pl_tour_done")) return;
  } catch (_) { return }
  guide();
}
async function start() {
  if (!cfg) cfg = await run(() => api("/api/config"), 0, true);
  if (!cfg) {
    // No config, but this phone has a feed saved from last time: show it. Limits fall back to the built-in
    // defaults, and boot() will say it is offline. A retry screen is the worse answer when we have the data.
    const saved = token ? await within(stateCache.get(), 700, null) : null;
    if (saved && saved.d && saved.d.me) return run(boot, 0, true);
    painted = true; reveal(); return token ? authRetry() : authStart("Couldn\u2019t reach the server. Check your connection.");
  }
  setLimits(cfg.limits);
  if (!token) {
    painted = true; reveal();
    // someone who has never seen PrintLoop needs the product before an account: the tour runs in front of
    // the sign-in screen and hands back to it when it is done
    if (await tour()) return;
    return cfg.auth === "google" ? authStart() : authEmail();
  }
  const ok = await run(boot); if (!ok && token) authRetry();
  painted = true; reveal();
  if (/[?&]onboarding\b/.test(location.search)) tour(true);   // signed in: ?onboarding is a look-around
  if (window.__demo && /[?&]coach\b/.test(location.search)) coach();   // the walkthrough: the real app, fake class
  // 8.1.11 — and the app tour, once, after the welcome film has been watched. Not on a demo run and not over the
  // film itself: two walkthroughs at once is one too many.
  if (!window.__demo && !/[?&]onboarding\b/.test(location.search)) guideOnce();
}
// Google sends the browser back with a one-time code in the hash; swap it for a session and wipe the URL
async function finishLogin(h) {
  history.replaceState(null, "", location.pathname + location.search);
  if (!cfg) { cfg = await run(() => api("/api/config"), 0, true); if (cfg) setLimits(cfg.limits) }
  const lc = h.get("login"), er = h.get("autherr");
  if (lc) {
    // shortcut: iOS Home-Screen apps may come back from Google with other storage, so they skip the check; tighten if that is proven safe
    if (!loginStarted() && !(isIOS() && isStandalone())) { authStart("Sign-in expired. Try again."); return true }
    const d = await run(() => api("/api/auth/exchange", { method: "POST", json: { code: lc } }));
    if (!d) { authStart("Sign-in expired. Try again."); return true }
    token = d.token; try { localStorage.setItem("pl-token", token) } catch (_) { }
    me = d.me;
    if (d.needsProfile) { pf = { name: me.name || "", upi: me.upi || "", branch: me.branch, yr: me.yr, sec: me.sec }; authProfile(); return true }
    return false;
  }
  if (er) { const m = AUTH_ERR[er] || "Sign-in failed. Try again."; cfg?.auth === "google" ? authStart(m) : authEmail(m); return true }
  return false;
}

/* ---------- live state: one refresh per burst, newest reply wins ---------- */
async function refresh() {
  if (Object.keys(pend).length || holding()) return kick(); // local edits still waiting to be sent
  const s = ++seq; if (ctl) ctl.abort(); ctl = new AbortController();
  let d = null, err = null;
  inFlight++; metaTick();
  try { d = await api("/api/state", { signal: ctl.signal }) } catch (e) { err = e }
  inFlight--; metaTick();
  if (!d || s < applied) {
    /* 8.1.5 — a refresh that failed used to be dropped in silence: `run(..., true)` swallowed the error, so the feed
       stopped moving and nothing on screen said so, and the next attempt was up to 45 s away. Ask again on a short
       backoff instead: a server having a moment becomes a two-second pause, not a feed frozen until a reload. */
    if (err) { clearTimeout(ft); fails++; ft = setTimeout(refresh, Math.min(30000, 1500 * 2 ** Math.min(fails, 5))) }
    return;
  }
  clearTimeout(ft); fails = 0; freshAt = Date.now();
  applyState(d, s);
  // 8.1.5 — the "Saved copy · updating" strip was cleared by boot() alone, so one failed open labelled a perfectly
  // current feed as a stale copy for the rest of the session. Any server-sourced state ends it.
  savedChip(false);
  // 8.1.4 — the saved copy is written here too, at most once every 30 s. boot() was the only writer, so a phone left
  // open all day kept the snapshot from its last cold open and "Saved copy from 4 h ago" was the literal truth. A
  // snapshot written on every socket burst would be a Cache Storage write per event; one every 30 s is not.
  if (Date.now() - snapAt > 30000) { snapAt = Date.now(); stateCache.put(d) }
  // 6.20.0 — the other half of the deploy guard. A half-finished deploy, or a tab left open across one, is a new
  // worker in front of an old shell; the shell can see that in `ver` and fix itself on the next chance it gets.
  if (d.ver && d.ver !== VER && staleVer !== d.ver) { staleVer = d.ver; toast("New version ready \u00b7 it will update when you come back") }
}
const kick = () => { clearTimeout(rt); rt = setTimeout(refresh, 260) };
// one socket at a time: an "online" event or a retry timer landing while a ticket is in flight used to open a
// second one, and every event then toasted twice
let wsBusy = false;
let wsT = 0, wsSeen = 0;   // the keepalive's interval, and when this socket last proved it was alive
async function connect() {
  if (ws || wsBusy || !token) return;
  wsBusy = true;
  let t = "";
  const who = token;
  try { t = (await api("/api/ws-ticket", { method: "POST" })).ticket || "" } catch (_) { wsBusy = false; live = false; syncHead(); return setTimeout(connect, backoff()) }
  wsBusy = false;
  if (ws) return;
  if (token !== who) return connect();   // signed out, or in as someone else, while the ticket was coming: that ticket is theirs
  ws = new WebSocket(WSB + "/ws/g?t=" + encodeURIComponent(t));
  /* 8.1.4 — a socket that dies without a close frame leaves `live` true and the feed frozen. That happens constantly
     on a phone: a wifi/cellular handover, a carrier NAT that drops the mapping while the screen is off, a laptop that
     slept. Nothing fires onclose, so `live` stays true, the 45 s fallback poll is gated on !live, and the only other
     refresh is the 5-minute reconcile — a feed from minutes ago, with no error to explain it. So ask every 20 s and
     let the answer decide whether `live` is still true (8.1.5 changed the answer from "hang up" to "downgrade"; see
     below). The room answers from its own keepalive (setWebSocketAutoResponse in src/hub.js), so this costs no
     Durable Object wake-ups. */
  ws.onopen = () => {
    wsTries = 0; live = true; syncHead(); wsSeen = Date.now(); clearInterval(wsT);
    wsT = setInterval(() => {
      if (!ws) return clearInterval(wsT);
      const quiet = Date.now() - wsSeen;
      /* 8.1.5 — do NOT hang up on silence. 8.1.4 did, and a room that does not answer the keepalive became a socket
         closed every 45 s: onclose, backoff, reconnect, again. That is what "lots of reconnecting" was. `live` is
         only the flag that lets the 45 s poll run, so downgrade it and leave the socket alone — the feed stays
         current on the poll, and onclose still reconnects a socket that is really gone. Ten minutes of total silence
         earns one fresh socket: a slow retry, never a storm. */
      if (quiet > 45000) {
        if (live) { live = false; syncHead() }
        if (quiet > 600000) { try { ws.close() } catch (_) { } }
        return;
      }
      try { ws.send("pl-ping") } catch (_) { }
    }, 20000);
  };
  ws.onmessage = e => {
    wsSeen = Date.now();
    if (e.data === "pl-pong") return;   // the room's keepalive, not an event: nothing to refresh for
    let ev; try { ev = JSON.parse(e.data) } catch (_) { return }
    kick(); notify(ev);
  };
  ws.onclose = () => { clearInterval(wsT); ws = null; live = false; syncHead(); if (token) setTimeout(connect, backoff()) };
  ws.onerror = () => { };
}
// a phone in a pocket with no signal used to retry every ~2 s all day: back off to 30 s and stay there
let wsTries = 0;
const backoff = () => Math.min(30000, 1200 * 2 ** Math.min(++wsTries, 5)) + Math.random() * 800;
function notify(ev) {
  if (!me || ev.actor === me.id) return;
  const g = ev.k === "gone" && jobs.find(x => x.id === ev.id); if (g?.wants?.[me.id]) return toast(`${nm(g.owner)} withdrew ${g.file}`);
  const a = nm(ev.actor), plus = jobs.find(x => x.id === ev.id)?.wants?.[me.id]; let t = "";
  if (ev.owner === me.id || plus) t = ev.k === "wants" && ev.owner !== me.id ? "" : ({ take: `${a} accepted ${ev.file}`, printing: `${a} is printing ${ev.file}`, printed: `${ev.file} printed \u00b7 collect from ${a}`, cancel: `${a} cancelled \u00b7 ${ev.file} is back in the queue`, expired: `${ev.file} is back in the queue \u00b7 ${a} ran out of time`, wants: `More copies requested for ${ev.file}`,
    // 7.5.0 — the shop's own four events, so the card and the toast move on the socket rather than on the next poll
    "shop-send": "", "shop-paid": "", "shop-printed": `${ev.file} printed \u00b7 collect it at the counter`,
    "shop-dispute": `Payment not received for ${ev.file} \u00b7 send it to the shop again`, "shop-here": "" }[ev.k] || "");
  if (ev.k === "removed" && ev.owner === me.id) t = `Removed: ${ev.file} (3 days overdue)`;
  if (ev.runner === me.id && ev.k === "paid") t = `${a} paid Rs ${ev.amt} ${ev.mode === "cash" ? "in cash" : "by UPI"} \u00b7 ${ev.file}`;
  if (ev.k === "shop-ready" && ev.runner === me.id) t = "Run printed \u00b7 collect all files, then payment";
  if (ev.k === "ditched" && (ev.owner === me.id || plus)) t = `${a} ditched the run \u00b7 ${ev.file} is back in the queue`;
  if (ev.k === "shop-undone" && (ev.owner === me.id || ev.runner === me.id)) t = `Hand-over undone \u00b7 ${ev.file}`;
  if (t) { toast(t); flash = ev.id; sync() }
}

/* ---------- web push: one subscription per device, stored server-side ---------- */
const b64Bytes = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
let pushBusy = 0;
// silent = a returning visit, so never prompt. A prompt only ever follows a tap the student just made,
// because a prompt on page load is the fastest way to get a permanent block.
async function askPush(silent) {
  if (!cfg?.push || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return false;
  // iOS only delivers push to an app on the Home Screen: asking from a Safari tab throws and burns the one
  // prompt the student would have seen, so the profile row explains the install instead
  if (isIOS() && !isStandalone()) return false;
  if (Notification.permission === "denied") return false;
  if (Notification.permission === "default") {
    if (silent || pushBusy) return;
    pushBusy = 1;
    const p = await new Promise(r => { try { Notification.requestPermission().then(r, () => r("denied")) } catch (_) { r("denied") } });
    pushBusy = 0;
    if (p !== "granted") return false;
  }
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64Bytes(cfg.push) });
    await api("/api/push/sub", { method: "POST", json: sub.toJSON() });
    return true;
  } catch (_) { return false } // a refused permission or an offline moment is not worth a toast
}

// iOS in a Safari tab cannot be asked at all, and "installed" is only true when launched from the icon
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia?.("(display-mode: standalone)")?.matches === true || navigator.standalone === true;
const pushNow = () => pushState({
  configured: !!cfg?.push,
  supported: "serviceWorker" in navigator && "PushManager" in window && "Notification" in window,
  ios: isIOS(), standalone: isStandalone(),
  permission: typeof Notification === "undefined" ? "denied" : Notification.permission,
});

/* ---------- feed ---------- */
// Who has had your print on screen. This used to be a line on every card; it is a row in the long-press menu
// now, so a card stays one glance and the count still comes from /api/state.
function seenLine(j) {
  if (j.owner !== me.id || !j.seen || j.status === "paid") return null;
  const n = j.seen.length, others = Object.keys(members).length - 1;
  return !n ? "Not seen yet" : !j.batch && n >= others ? "Seen by everyone"
    : "Seen by " + j.seen.slice(0, 2).map(u => nm(u).split(/[ _]/)[0]).join(", ") + (n > 2 ? ` +${n - 2}` : "");
}
async function seenSheet(id) {
  const d = await run(() => api(`/api/jobs/${id}/seen`)); if (!d) return;
  const row = (u, name, sub) => h("div", { class: "lb", style: "display:flex;align-items:center;gap:12px;padding:10px 0" },
    avEl(u, name, "sm"),
    h("span", { class: "lbnm grow" }, name || "Someone"), sub ? h("small", { class: "sub" }, sub) : null);
  open([
    h("h2", null, "Seen by"),
    h("div", { class: "sub" }, d.seen.length ? `${pl(d.seen.length, "classmate")} so far` : "No one has opened the feed since you posted it"),
    h("div", { style: "margin-top:8px" }, ...d.seen.map(r => row(r.uid, r.name, ago(r.ts)))),
    d.not.length ? h("div", { class: "sub", style: "margin-top:14px" }, "Not seen yet") : null,
    d.not.length ? h("div", null, ...d.not.map(r => row(r.uid, r.name))) : null,
  ]);
}
const ago = ts => { const m = Math.round((Date.now() - ts) / 6e4); return m < 1 ? "just now" : m < 60 ? m + "m ago" : m < 1440 ? Math.round(m / 60) + "h ago" : clock(ts) };

/* ---------- long press: the card menu ----------
   Hold a card and it opens the way a chat message does: what the print is, who has seen it, and the two things
   you can do with a card as a whole (open or save the file, and start selecting). A press that moves is a
   scroll, a press on a button is that button, and a press that ends before 500ms is a tap, so all three cancel. */
let selOn = false; const sel = new Set();
let lp = 0, lpId = null, lpX = 0, lpY = 0;
const lpCancel = () => { clearTimeout(lp); lp = 0; lpId = null };
const lpStart = el => {
  if (!el) return;
  lpId = el.dataset.id;
  clearTimeout(lp);
  lp = setTimeout(() => { const id = lpId; lpCancel(); if (id) { buzz(25); menuSheet(id) } }, 500);
};
feedEl.addEventListener("pointerdown", e => {
  if (e.pointerType === "mouse" && e.button !== 0) return;
  const card = e.target.closest(".line1");
  if (!card || card.classList.contains("up") || e.target.closest("button,a,input,label,summary")) return;
  lpX = e.clientX; lpY = e.clientY; lpStart(card);
}, { passive: true });
feedEl.addEventListener("pointermove", e => {
  if (!lpId) return;
  if (Math.abs(e.clientX - lpX) > 10 || Math.abs(e.clientY - lpY) > 10) lpCancel(); // that is a scroll, not a hold
}, { passive: true });
["pointerup", "pointercancel"].forEach(ev => feedEl.addEventListener(ev, lpCancel, { passive: true }));
document.addEventListener("scroll", lpCancel, { passive: true, capture: true });
feedEl.addEventListener("contextmenu", e => {
  const card = e.target.closest(".line1"); if (!card || card.classList.contains("up")) return;
  e.preventDefault(); menuSheet(card.dataset.id);                       // the desktop way to the same menu
});

// selecting: a tap on a card picks it instead of doing what the card does, so one finger cannot do both
feedEl.addEventListener("click", e => {
  if (!selOn) return;
  const card = e.target.closest(".line1"); if (!card || card.classList.contains("up")) return;
  e.preventDefault(); e.stopPropagation();
  toggleSel(card.dataset.id);
}, true);

function selStart(id) {
  selOn = true; sel.clear();
  if (id) sel.add(id);
  close(); syncFeed(); syncSel(); pushLayer("sel", () => selOff());
}
function selOff() {
  if (!selOn) return;
  selOn = false; sel.clear();
  popLayer("sel"); syncFeed(); syncSel();
}
function toggleSel(id) {
  if (!jobs.some(j => j.id === id)) return;
  sel.has(id) ? sel.delete(id) : sel.add(id);
  if (!sel.size) return selOff();
  syncFeed(); syncSel();
}
// the eligible ones: only an open print can be carried, and a shop order has nothing to print
// 7.4.0 — a print that is at the shop is status 'open' but belongs to the counter; no picker may offer it
const atShop = j => !!j.shop;
const selOpen = () => [...sel].filter(id => { const j = jobs.find(x => x.id === id); return j?.status === "open" && !atShop(j) });
const selFiles = () => [...sel].filter(id => jobs.find(j => j.id === id)?.hasfile);
function syncSel() {
  const bar = $("#selbar"); if (!bar) return;
  bar.hidden = !selOn; if (!selOn) return;
  const n = sel.size, can = selOpen().length, files = selFiles().length;
  bar.querySelector(".seln").textContent = n === 1 ? "1 selected" : n + " selected";
  const run = bar.querySelector('[data-act="selrun"]');
  run.disabled = !can; run.textContent = can && can < n ? `Run (${can})` : "Run";
  const dl = bar.querySelector('[data-act="seldl"]');
  dl.disabled = !files; dl.textContent = files > 1 ? `Save ${files}` : "Save";
}

// the menu itself: the file, then what it asks of the shop, then what it costs, then the actions
const EDIT_WINDOW = 10 * 60000;   // mirrors src/jobs.js: a print can be corrected for ten minutes
const PENCIL = h("svg", { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, h("path", { d: "M4 20h4L20 8l-4-4L4 16z" }), h("path", { d: "M14 6l4 4" }));
// a title, not a file name: 50 characters, and the extension stays so the preview still knows what it is
function renameSheet() {
  if (!draft?.file) return;
  open([
    h("h2", null, "Rename"),
    h("input", { type: "text", id: "rn", maxlength: "50", value: draft.file.replace(/\.[a-z0-9]{1,6}$/i, ""), "aria-label": "File name", autocomplete: "off" }),
    h("div", { class: "sub", style: "margin-top:8px" }, "Up to 50 characters. The file itself is not changed, and the extension is kept."),
    h("button", { class: "big", "data-act": "renamesave", style: "margin-top:16px" }, "Save name"),
  ]);
}
const CHEV = h("svg", { width: 14, height: 14, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2.5, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, h("path", { d: "M9 6l6 6-6 6" }));
function menuSheet(id) {
  const j = jobs.find(x => x.id === id); if (!j) return;
  const mine = j.owner === me.id, seen = j.vis === "self" ? null : seenLine(j), owes = mine ? 0 : bill(j, me.id).total;
  const settled = j.status === "paid" && j.amt != null;   // a paid row carries the total that was actually settled
  const copies = T(j), extras = copies - 1, joined = Object.keys(j.wants || {}).length;
  const joinedTxt = [extras > 0 ? `${extras} yours` : "", joined ? `${joined} classmate${joined === 1 ? "" : "s"}` : ""].filter(Boolean).join(" \u00b7 ");
  const st = isOrder(j) ? "Shop order"
    : j.status === "open" ? "Waiting for a runner"
      : j.status === "taken" ? "With " + nm(j.runner)
        : j.status === "printed" ? "Printed \u00b7 collect from " + nm(j.runner) : "Settled";
  // an edit is offered while it is still possible, and the menu says why when it is not: a button that
  // silently disappears reads as a bug
  const editable = mine && j.status === "open" && Date.now() - (j.created || 0) < EDIT_WINDOW;
  const whyNot = j.status === "open" ? "closed after 10 min" : j.status === "taken" ? "already taken" : "printed";
  const row = (k, v) => h("div", { class: "mrow" }, h("span", null, k), h("b", null, v));
  const sec = (title, ...rows) => h("div", { class: "msec" }, h("div", { class: "msect" }, title), h("div", { class: "mlist" }, ...rows));
  open([
    h("div", { class: "mhead" },
      fileIco(isOrder(j) ? "Shop order" : j.file),
      h("div", { class: "grow" },
        h("div", { class: "fn", title: j.file }, j.file),
        h("div", { class: "sub" }, `${mine ? "You posted this" : nm(j.owner)} \u00b7 ${st}`))),
    isOrder(j) ? null : sec("The print",
      row("Pages", `${j.pages} \u00d7 ${copies} ${copies === 1 ? "copy" : "copies"} = ${j.pages * copies} sides`),
      row("Ink", j.colour ? "Colour" : "B&W"),
      row("Sides", `${j.two ? "Two-sided" : "One side"} \u00b7 ${sheets(j)} sheet${sheets(j) === 1 ? "" : "s"} \u00d7 Rs ${rateOf(j)}`),
      row("Copies", joinedTxt || "none"),
      row("Due", due(j)[0]),
      row("Visible to", j.vis === "self" ? "Only you" : j.batch ? "Batch " + j.batch : "Whole class")),
    sec("Money",
      row(settled ? "Paid" : "Xerox bill", "Rs " + (settled ? j.amt : billed(j))),
      owes > 0 ? row("You pay", "Rs " + owes) : null),
    seen ? h("div", { class: "msec" }, h("div", { class: "mlist" },
      h("button", { class: "mrow tap", "data-act": "seen", "data-id": id }, h("span", null, "Views"), h("b", null, seen), CHEV))) : null,
    mine && !editable && j.status !== "paid" ? h("div", { class: "msec" }, h("div", { class: "mlist" },
      h("div", { class: "mrow" }, h("span", null, "Edit"), h("b", null, whyNot)))) : null,
    j.note ? h("div", { class: "mnote" }, j.note) : null,
    h("div", { class: "mact" },
      editable ? h("button", { class: "big ghost", "data-act": "edit1", "data-id": id }, "Edit print") : null,
      j.hasfile
        ? h("div", { class: "two" },
          h("button", { class: "big ghost", "data-act": "pv", "data-id": id }, "Open file"),
          h("button", { class: "big", "data-act": "sel1", "data-id": id }, "Select"))
        : h("button", { class: "big", "data-act": "sel1", "data-id": id }, "Select"),
      h("div", { class: "two" },
        j.hasfile ? h("button", { class: "big ghost", "data-act": "dl", "data-id": id }, "Save") : null,
        h("button", { class: "big ghost danger", "data-act": "hideask", "data-id": id }, "Delete for me"))),
  ]);
}

/* 6.3.3 — "delete for me": it leaves this window and nothing else. The confirmation says what it will NOT do,
   because the two things people fear here are losing a print they still have to collect and paying for one
   they cannot see any more. */
function hideAsk(id) {
  const j = jobs.find(x => x.id === id); if (!j) return;
  const mine = j.owner === me.id, owed = mine ? 0 : bill(j, me.id).total;
  open([
    h("h2", null, "Delete for me?"),
    h("div", { class: "sub" }, j.file),
    h("div", { class: "sub", style: "margin-top:10px;line-height:1.5" },
      "It leaves your chat window only. Everyone else keeps it, and the print is not cancelled."),
    // 6.6.0 — a debt is not yours to file away: the ledger reads the same state, so hiding a print you owe on
    // would take it out of your own book and out of the reminder. The server refuses it too (POST /api/hide).
    owed > 0 ? h("div", { class: "warn", style: "margin-top:10px" }, `You still owe Rs ${owed} on this. Settle it at the card and it can leave your chat \u2014 until then it stays, so the ledger stays true.`) : null,
    mine ? h("div", { class: "warn", style: "margin-top:10px" }, "This one is yours: it stays in the class chat, and you will not be able to cancel or edit it from here.") : null,
    owed > 0
      ? h("button", { class: "big", style: "margin-top:16px", "data-act": "close" }, "Keep it")
      : h("div", { class: "two", style: "margin-top:16px" },
        h("button", { class: "big danger", "data-act": "hidego", "data-id": id }, "Delete"),
        h("button", { class: "big ghost narrow", "data-act": "close" }, "Keep it")),
  ]);
}

// saving: one file per gesture is all a phone gives you, so a batch is a short queue with a gap between each
async function saveJob(id) {
  const j = jobs.find(x => x.id === id); if (!j) return false;
  const r = await getFile(id);
  if (!r) { toast("File expired. Ask " + nm(j.owner) + " to repost."); return false }
  const blob = await r.blob(), url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = j.file || "print"; a.rel = "noopener";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 8000);
  return true;
}
async function saveSel() {
  const ids = selFiles(); if (!ids.length) return;
  const n = ids.length;
  if (n > 1) toast(`Saving ${n} files \u00b7 your browser may ask for each one`);
  let ok = 0;
  for (const id of ids) { if (await saveJob(id)) ok++; await new Promise(r => setTimeout(r, 400)) }
  if (n > 1) toast(ok === n ? `Saved ${n} files` : `Saved ${ok} of ${n}`);
  if (ok) selOff();
}
function runSel() {
  const ids = selOpen();
  if (!ids.length) return toast("Only open prints can go on a run");
  picks.clear(); ids.forEach(i => picks.add(i)); selOff(); pickSheet();
}
// a classmate's print counts as seen once most of its card has been on screen; reported in small batches
const seenSent = new Set(), seenQ = new Set(); let seenT = 0;
const seenObs = "IntersectionObserver" in window ? new IntersectionObserver(es => {
  if (document.visibilityState !== "visible" || curPage !== "chat") return;
  for (const e of es) { const id = e.target.dataset.jid; if (e.isIntersecting && id && !seenSent.has(id)) { seenSent.add(id); seenQ.add(id) } }
  if (seenQ.size && !seenT) seenT = setTimeout(() => { seenT = 0; const ids = [...seenQ]; seenQ.clear(); api("/api/seen", { method: "POST", json: { ids } }).catch(() => ids.forEach(i => seenSent.delete(i))) }, 1500);
}, { threshold: .6 }) : null;
/* ---------- the block that is in the chat before the server has the file ----------
   Sending used to leave the sheet open on "Uploading…" and the print turned up only after the reply, so the one
   thing the person wanted to see — their print in the class feed — was the last thing to arrive. The block lands
   on the tap: half opacity, a hairline across its top edge that fills with the upload's own bytes. When the
   server has the row the block goes solid and loses the bar in the same frame, because from that moment the
   class can see the print and there is nothing left to wait for. It sits in the feed where the card will be, so
   nothing jumps when the reply lands. Held outside `jobs` on purpose: it is not a print yet, and nothing that
   acts on a print — take, pay, a run, the counts in the header — may see it. */
const ups = new Map();   // tmp id -> { id, pct, done, real, j }
const upText = u => u.done ? "Posted \u00b7 the class can see it"
  : u.wait ? "No connection \u00b7 retrying (" + u.try + " of " + ATTEMPTS + ")\u2026"
    : u.pct >= 1 ? "Saving on the server\u2026"
      : "Uploading " + Math.round(u.pct * 100) + "%";
const upMeta = j => [j.pages === 1 ? "1 page" : j.pages + " pages", j.copies === 1 ? "1 copy" : j.copies + " copies",
  j.colour ? "Colour" : "B&W", j.two ? "2-sided" : "1-sided"].join(" \u00b7 ");
function upCardV(u) {
  const j = u.j, pct = Math.round(u.pct * 100);
  return h("div", { class: "line1 me up" + (u.done ? " updone" : ""), "data-id": u.id, "aria-busy": u.done ? null : "true" },
    h("div", { class: "col" },
      h("div", { class: "card" },
        u.done ? null : h("div", { class: "upbar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100",
          "aria-valuenow": String(pct), "aria-label": "Uploading " + j.file }, h("i", { style: "width:" + pct + "%" })),
        h("div", { class: "file" },
          fileIco(j.file),
          h("div", { class: "grow" },
            h("div", { class: "fn", title: j.file }, j.file),
            h("div", { class: "sub", "data-uptxt": "" }, upText(u)))),
        h("div", { class: "sub" }, upMeta(j)),
        j.note ? h("div", { class: "note" }, j.note) : null)));
}
// a frame of the upload is one attribute on one node: a re-render per progress event would thrash the feed
function upPaint(u) {
  const el = feedEl.querySelector('[data-id="' + u.id + '"]'); if (!el) return;
  const bar = el.querySelector(".upbar"), fill = bar && bar.querySelector("i"), txt = el.querySelector("[data-uptxt]");
  const pct = Math.round(u.pct * 100);
  if (fill) fill.style.width = pct + "%";
  if (bar) bar.setAttribute("aria-valuenow", String(pct));
  if (txt) txt.textContent = upText(u);
}
function upStart(d) {
  const u = { id: "u" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), pct: 0, done: false, wait: 0, try: 0, real: "",
    // the same deadline arithmetic the server does, so the block is in the bucket its card will land in
    j: { file: d.file, pages: d.pages, copies: d.copies, colour: !!d.colour, two: !!d.two, note: d.note || "",
      due: Date.now() + Math.min(72, Math.max(0.5, +d.due || 4)) * 36e5 } };
  u.at = Date.now();
  ups.set(u.id, u); syncFeed();
  // the block is where the print went: bring it into view rather than scrolling the feed to the end
  try { feedEl.querySelector('[data-id="' + u.id + '"]')?.scrollIntoView({ block: "nearest" }) } catch (_) { }
  return u;
}
const upProgress = (u, p) => { u.wait = 0; u.pct = Math.max(0, Math.min(1, p)); upPaint(u) };
// 6.13.0 — the wait between tries is on the block, not in a toast: the file is still there, and a person who can
// see the attempt number knows the app is working rather than stuck. The bar empties, because the next try is
// sending those bytes from zero.
const upWait = (u, n, ms) => { u.try = n; u.wait = ms; u.pct = 0; upPaint(u) };
// 7.6.0 — a reply with no id used to leave the block stuck on "Posted · the class can see it" for ever, because
// nothing could ever match it to a row. A post that cannot be named is a failure, and says so.
function upDone(u, id) { if (!id) return upFail(u); u.pct = 1; u.done = true; u.real = id; u.doneAt = Date.now(); syncFeed() }
function upFail(u) { ups.delete(u.id); syncFeed() }
/* The block is a receipt for an upload, not a row.
   7.7.0 — the reply now carries the row (POST /api/jobs returns `job`), so the block becomes the card on the reply
   and this is one comparison instead of a three-way guess with two timers behind it. The clock stays as the only
   fallback: a server that does not send the row must not leave a card in the feed that cannot be tapped. */
function upSettle() {
  if (!ups.size) return;
  for (const [k, u] of ups) {
    if (!u.done) continue;
    if (jobs.some(j => j.id === u.real) || Date.now() - (u.doneAt || 0) > 10000) ups.delete(k);
  }
}

// 7.7.0 — a row the server has confirmed. The one place a row may be added without a /api/state: it is not a
// prediction, it is the server's own answer to the post.
function absorb(j) {
  if (!j || !j.id) return;
  const i = jobs.findIndex(x => x.id === j.id);
  if (i >= 0) jobs[i] = j; else jobs.push(j);
  syncFeed();
}
const clock = ts => new Date(ts).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
function syncFeed() {
  upSettle();   // a block whose row has arrived is that row, and must not be drawn twice
  const items = []; let last = "";
  // the server already withholds prints that are not ours to see; this is the same rule on the copy we
  // hold, so a saved state from before a print was taken cannot leave a settled print in the feed
  const mine = jobs.filter(j => visible(j, me.id));
  // other people's stale prints fold away like finished ones; your own stay up top so you can act on them
  // three folds, tightening with age: overdue (12h past due), archive (a week old and still open, whoever owns
  // it), completed (paid). Nothing that old should be pushing a live print down the screen.
  const WEEK = 7 * 864e5;
  // Mid-process and gone quiet: past the stale mark (12h after due) or a week old and still open, whoever
  // owns it. Not fresh (the start) and not paid (the end) — all of it folds into one Stale pile, so it can
  // never push a live print down the screen. Your own used to stay up top; it goes in here with the rest.
  const staleNow = j => j.status === "open" && (stale(j) || (j.created || 0) < Date.now() - WEEK);
  const live = mine.filter(j => j.status !== "paid" && !staleNow(j));
  const done = mine.filter(j => j.status === "paid");
  const staleList = mine.filter(staleNow);
  // the prints that are still going up take their place in the same order as the cards they will become
  const rows = live.map(j => ({ due: j.due, j })).concat([...ups.values()].map(u => ({ due: u.j.due, u })));
  for (const r of rows.sort((a, b) => a.due - b.due)) {
    const b = bucket(r.j || r.u.j); if (b !== last) { items.push({ k: "s:" + b, v: h("div", { class: "sep" }, b) }); last = b }
    items.push(r.j ? { k: "j:" + r.j.id, v: feed.card(r.j) } : { k: "u:" + r.u.id, v: upCardV(r.u) });
  }
  // finished jobs fold away, newest first: they still matter, but not enough to push a live print down the screen
  if (done.length) items.push({ k: "s:done", v: h("details", { class: "cmp" },
    h("summary", null, h("span", null, "Completed"), h("em", null, String(done.length))),
    h("div", { class: "cmpl" }, ...done.sort((a, b) => (b.done || 0) - (a.done || 0)).map(j => feed.card(j)))) });
  // everything that is neither fresh nor finished: overdue, abandoned, a week old and still open. One fold,
  // oldest deadline first, so the print most likely to be dead is the one you see first when you open it.
  if (staleList.length) items.push({ k: "s:stale", v: h("details", { class: "cmp" },
    h("summary", null, h("span", null, "Stale"), h("em", null, String(staleList.length))),
    h("div", { class: "cmpl" }, ...staleList.sort((a, b) => a.due - b.due).map(j => feed.card(j)))) });
  if (cut) items.push({ k: "s:cut", v: h("div", { class: "sep" }, "Showing the first 300 prints") });
  if (!items.length) items.push({ k: "s:empty", v: h("div", { class: "empty" }, h("div", null, "No prints queued."), h("div", null, "Add one.")) });
  list(feedEl, items);
  // the walkthrough gates a step on a real outcome, not a tap. This is the only channel it reads: a count
  // of what the app holds and which page is up, never anything about the data itself.
  try {
    window.__plState = {
      jobs: jobs.length,
      open: jobs.filter(j => j.status === "open").length,
      carried: myRun().length,
      paid: jobs.filter(j => j.status === "paid").length,
      runs: runs.filter(r => r.runner === me.id).length,
      page: curPage,
    };
    document.dispatchEvent(new CustomEvent("pl:state", { detail: window.__plState }));
  } catch (_) { }
  syncSel();
  if (seenObs) for (const c of feedEl.querySelectorAll(".line1[data-jid]")) if (!seenSent.has(c.dataset.jid)) seenObs.observe(c);
}
/* 8.1.5 — what that line is allowed to say.
   It used to be `live ? "Live · N classmates" : online ? "Reconnecting…" : "Offline"`, where `live` means the
   WebSocket is open. So every dropped socket — a 1.2 s backoff, a handover, a heartbeat — printed "Reconnecting…",
   and a room that was down for a minute read as an app that was down for a minute. The feed underneath was fine.
   The honest question is not "is the socket open" but "is what I am looking at current", so:
     offline          the browser says there is no network at all
     Updating…        a /api/state is in the air right now
     Live · N …       /api/state answered in the last 90 s, socket or no socket
     Reconnecting…    it has not, and we are retrying
   Only the last one is a complaint, and now it means something. */
function metaText() {
  const n = Object.keys(members).length;
  if (!online) return "Offline";
  if (inFlight) return "Updating\u2026";
  if (freshAt && Date.now() - freshAt < 90000) return `Live \u00b7 ${n} classmates`;
  return "Reconnecting\u2026";
}
// a text swap, not a re-render: syncHead() rebuilds the avatar, and this runs on a timer
function metaTick() {
  if (!me) return;
  const el = $("#meta"); if (!el) return;
  const t = metaText(); if (el.textContent !== t) el.textContent = t;
}
function syncHead() {
  if (!me) return;
  // 7.29.0 — the header circle was always the initial: it set textContent and never asked for a picture, so the one
  // avatar everybody looks at was the one place a photo could not appear. Same markup as every other avatar.
  const hav = $("#hav"); hav.style.setProperty("--c", col(me.id));
  const havAt = me.pfpAt || 0;
  mount(hav, havAt ? h("img", { class: "avimg", src: API + "/api/pfp/" + me.id + "?v=" + havAt, alt: "", decoding: "async" }) : (me.name[0] || "?"));
  $("#gname").textContent = group?.name || "";
  metaTick();
  const n = myRun().length, o = jobs.filter(j => j.status === "open" && j.owner !== me.id).length;
  runPill.className = "rlab" + (n ? " on" : "");
  syncPin();
  const badge = n ? h("span", { class: "badge" }, String(n)) : o ? h("span", { class: "badge" }, String(o)) : null;
  const was = runPill.dataset.n, now = String(n || o || "");
  runPill.dataset.n = now;
  mount(runPill, h("span", { class: "rl" }, "Run", badge));
  if (badge && was !== undefined && was !== now) replay(runPill.querySelector(".badge"), "bump");
}
// restart a one-shot CSS animation on a live node; the class comes off by itself, so the renderer never sees it
function replay(el, cls) {
  if (!el) return;
  el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
  el.addEventListener("animationend", () => el.classList.remove(cls), { once: true });
}
function sync() {
  if (!me) return;
  syncFeed(); syncHead();
  if (runEl.classList.contains("on")) syncRun();
  if (curPage === "ledger") renderLedger();   // money moved while the book was open
  flash = "";
}
// optimistic +/-: UI moves at once, one request goes out 400ms after the last tap
function bump(j, k, d) {
  buzz(15);   // 7.30.0 — every copy stepper in the app comes through here, so this is the whole of the clickyness
  const was = k === "mc" ? j.copies : (j.wants || {})[me.id] || 0;
  if (k === "mc") j.copies = clamp(j.copies + d, 1, L.maxCopies);
  else { const w = j.wants || (j.wants = {}), v = clamp((w[me.id] || 0) + d, 0, L.maxWants); v ? w[me.id] = v : delete w[me.id] }
  syncFeed();
  replay(feedEl.querySelector(`button[data-act="${k}+"][data-id="${j.id}"]`)?.closest(".step")?.querySelector("b"), "tick");
  const key = j.id + k; clearTimeout(pend[key]);
  if (!(key in burstWas)) burstWas[key] = was;   // 6.19.4 — three quick taps used to keep only the last `was`, so a
  pend[key] = setTimeout(async () => {            // refusal restored a number the server never had
    delete pend[key]; const back = burstWas[key]; delete burstWas[key];
    try { await post(j.id, k === "mc" ? "copies" : "wants", { n: k === "mc" ? j.copies : (j.wants[me.id] || 0) }) }
    catch (e) {
      // the stepper goes back to the last number the server took, and says why
      if (k === "mc") j.copies = back;
      else { const w = j.wants || (j.wants = {}); back ? w[me.id] = back : delete w[me.id] }
      syncFeed(); toast(e.message || "Couldn’t save that");
    }
    kick();
  }, 400);
}

/* ---------- history: the back button and the swipe-back gesture close what is open ---------- */
// every overlay that opens pushes one history entry; closing it pops that entry. Without this,
// a back gesture leaves the app entirely, which is the one thing a phone-shaped site must not do.
const layers = [];
let backGuard = 0;
function pushLayer(id, close) {
  if (layers.some(l => l.id === id)) return; // already open, do not stack entries
  layers.push({ id, close });
  try { history.pushState({ pl: layers.length }, "") } catch (_) { }
}
function popLayer(id, fromPop) {
  const i = layers.findIndex(l => l.id === id);
  if (i < 0) return false;
  const l = layers.splice(i, 1)[0];
  if (!fromPop) { backGuard++; try { history.back() } catch (_) { backGuard-- } }
  l.close();
  return true;
}
addEventListener("popstate", () => {
  if (backGuard > 0) { backGuard--; return } // our own history.back(), not the user's
  const l = layers.pop();
  if (l) l.close();
});
/* 7.21.0 — a page inside Settings is a place, not a tab. Appearance and Ledger are reached from Profile, and the
   phone's back gesture used to leave the whole app (pages were never in the history at all). They push one layer
   like any overlay, so back closes them — onto Settings, which is where they came from. */
const SUB_BACK = { appearance: "profile", ledger: "profile" };
const subOpen = () => layers.some(l => l.id === "sub");
const subDrop = () => {
  const i = layers.findIndex(l => l.id === "sub");
  if (i < 0) return;
  layers.splice(i, 1);
  backGuard++; try { history.back() } catch (_) { backGuard-- }   // consume the entry without navigating
};

/* ---------- sheet (native <dialog>: focus trap, Esc, inert page) ---------- */
const stopScan = () => { scanCtl?.stop(); scanCtl = null }; // the camera light must go off with the sheet
function open(v) {
  stopScan(); clearTimeout(closeT); sh.classList.remove("closing");
  const was = sh.open, k = was ? sh.scrollTop : 0, f = was ? document.activeElement?.dataset : null;
  mount(sh, h("div", { class: "sheetin" }, h("div", { class: "grab" }), ...(Array.isArray(v) ? v : [v])));
  sh.setAttribute("aria-label", sh.querySelector("h2")?.textContent || "Dialog");
  if (!was) { sh.tabIndex = -1; sh.showModal(); sh.focus({ preventScroll: true }) } else sh.scrollTop = k;
  pushLayer("sheet", closeSheet); // no-op when already tracked; covers reopening mid-close
  if (f?.act) sh.querySelector(`[data-act="${f.act}"]` + (f.k ? `[data-k="${f.k}"]` : "") + (f.v ? `[data-v="${f.v}"]` : "") + (f.id ? `[data-id="${f.id}"]` : ""))?.focus();
}
let closeT = 0;
function closeSheet() {
  clearInterval(timer);
  if (!sh.open) return;
  sh.classList.add("closing");
  clearTimeout(closeT);
  closeT = setTimeout(() => { sh.classList.remove("closing"); sh.close() }, 160);
}
function close() {
  shopFiles = null;   // 7.35.0 — a closed sheet forgets the Share page's files, so the next Send to PC is a run again
  if (!popLayer("sheet")) closeSheet(); // closed by something else: just make sure it is shut
}
sh.addEventListener("close", () => { stopScan(); clearInterval(timer); sh.classList.remove("closing"); sh.style.transform = sh.style.transition = sh.style.animation = ""; popLayer("sheet"); if (pay && pay.kind !== "classmate") pay = null }); // covers Esc and a backdrop tap; a closed xerox/shop sheet leaves no payment behind
sh.addEventListener("click", e => { if (e.target === sh) close() });
// no close button: the sheet follows a finger on its handle or title and goes if pulled down far enough
let sdrag = null;
sh.addEventListener("pointerdown", e => {
  if (!e.target.closest(".grab, .sheetin > h2")) return;
  sdrag = { y: e.clientY, d: 0 }; try { sh.setPointerCapture(e.pointerId) } catch (_) { } sh.style.transition = "none"; sh.style.animation = "none";
});
sh.addEventListener("pointermove", e => { if (sdrag) { sdrag.d = Math.max(0, e.clientY - sdrag.y); sh.style.transform = `translateY(${sdrag.d}px)` } });
const sdragEnd = () => {
  if (!sdrag) return; const d = sdrag.d; sdrag = null;
  sh.style.transition = "transform .2s var(--ease)";
  if (d > 80) { sh.style.transform = "translateY(100%)"; closeSheet() } else sh.style.transform = "";
};
sh.addEventListener("pointerup", sdragEnd); sh.addEventListener("pointercancel", sdragEnd);
swipeDown(sh, close);

/* Paper size — a two-item dropdown for now (A4 is the default, A3 is the one addition). It hangs off the page
   count in the file row instead of taking a row of its own: the add sheet is already the tallest thing in the
   app, and the size is a property of the file, not a decision on its own. The menu is the app's own, drawn
   over the sheet (a native <select> would hand the list to the OS and break the look). */
function paperV(d) {
  const cur = d.size === "A3" ? "A3" : "A4";
  return h("span", { class: "papers" },
    h("button", { class: "paper", type: "button", "data-act": "paper", "aria-haspopup": "listbox",
      "aria-expanded": String(!!d.paperOpen), "aria-label": "Paper size, " + cur }, cur + " \u25be"),
    d.paperOpen ? h("div", { class: "papermenu", role: "listbox", "aria-label": "Paper size" },
      ...[["A4", "A4 \u00b7 usual"], ["A3", "A3 \u00b7 double the paper"]].map(([v, l]) =>
        h("button", { class: "paperopt" + (v === cur ? " on" : ""), type: "button", role: "option",
          "aria-selected": String(v === cur), "data-act": "paperset", "data-v": v }, l))) : null);
}
/* 8.1.8 — one list, at module scope. It lived twice (addSheet's copy and setDue's copy) and the gesture layer
   hardcoded N = 7 for nine stops: the thumb stopped at index 7, which is 48 h, so the last dot — 72 h, three
   days — was unreachable by drag, by End, and by a tap on the far end of the track. The count is derived now. */
const DUE_STOPS = [0.5, 1, 2, 3, 6, 12, 24, 48, 72];
function addSheet() {
  const d = draft;
  if (!d) return;
  const o = (k, v, l) => h("button", { class: "opt" + (d[k] === v ? " on" : ""), "data-act": "set", "data-k": k, "data-v": v }, l);
  /* 7.21.0 — "Needed by" was three chips (1 hour / Today / Tomorrow) for a value the server takes in hours: a student
     with a 3 pm lab could not say 2 hours, and one with a Monday deadline could not say three days. Eight sticky
     stops on a range: the picker now covers the whole range the server accepts, and it reads in the unit the person
     thinks in — hours while it is close, days once it is not. */
  const dueWord = h => h < 1 ? "30 minutes" : h < 24 ? pl(h, "hour") : pl(Math.round(h / 24), "day");
  const dueIdx = () => { const i = DUE_STOPS.indexOf(+d.due); return i < 0 ? DUE_STOPS.reduce((b, v, k) => Math.abs(v - d.due) < Math.abs(DUE_STOPS[b] - d.due) ? k : b, 0) : i };
  /* 7.22.0 — a filled track, eight divider ticks that grow as the thumb reaches them, and no axis row underneath:
     the readout above already says the number, so the labels were twenty pixels of repetition. */
  /* 7.33.0 — the wallpaper opacity slider's control, with the eight named stops this picker needs. Taken from the
     opacity slider: a puck the finger owns, pointer capture so a drag that leaves the track still moves it, no
     native range fighting the sheet for the gesture, and a thicker line under a finger. Kept from the old due
     picker: the stops are named (1 h ... 3 days), the readout is in the unit the person thinks in, and a tick fills
     as the thumb passes it. */
  const dueSlider = () => {
    const i = dueIdx(), n = DUE_STOPS.length - 1;
    return h("div", { class: "dueslider" },
      h("div", { class: "dueread" }, h("b", { id: "dueout" }, dueWord(DUE_STOPS[i])), h("span", null, "from now")),
      h("div", { class: "sld duesld", id: "duesld", role: "slider", tabindex: "0",
        "aria-label": "Needed by, in hours from now", "aria-valuemin": "0", "aria-valuemax": String(n),
        "aria-valuenow": String(i), "aria-valuetext": dueWord(DUE_STOPS[i]), "data-i": String(i),
        style: `--p:${i / n}` },
        h("div", { class: "sld-line", "aria-hidden": "true" }),
        h("div", { class: "sld-fill", "aria-hidden": "true" }),
        h("div", { class: "sld-ticks", "aria-hidden": "true" },
          ...DUE_STOPS.map((h2, k) => h("i", { class: (k < i ? "past" : "") + (k === i ? " on" : "") }))),
        h("div", { class: "sld-puck", "aria-hidden": "true" })));
  };
  open([
    h("h2", null, d.editId ? "Edit print" : "Add print"),
    // three targets, no label semantics to argue with: the eye previews, the pencil renames, everything else
    // is "change the file" and opens the picker
    h("div", { class: "drop", "data-act": "pick", tabindex: "0", "aria-label": d.file ? "Change file" : "Choose a file" },
      d.file ? fileIco(d.file) : h("div", { class: "ico" }, "+"),
      h("div", { class: "grow" },
        h("div", { class: "fnrow" },
          h("div", { class: "fn" }, d.file || "Choose file"),
          d.file ? h("button", { class: "pen", "data-act": "rename", "aria-label": "Rename " + d.file, title: "Rename" }, PENCIL) : null),
        h("div", { class: "sub" }, !d.file ? `PDF, Word, Excel, slides or image \u00b7 up to ${Math.round(L.maxFile / 1048576)} MB` : d.counting ? "Reading pages\u2026" : [d.pages === 1 ? "1 page" : d.pages + " pages", d.file ? paperV(d) : null])),
      // the eye sits at the far right and is the only part of this box that previews: everywhere else is the
      // label, so a tap still opens the picker to change the file
      d.fileObj ? h("button", { class: "ib", "data-act": "pvdraft", "aria-label": "Preview " + d.file, title: "Preview" }, EYE) : null),
    h("input", { type: "file", id: "fi", accept: ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.rtf,.txt,.md,.csv,image/*", hidden: true }),
    // 7.36.0 — the shelf. Same document, same settings, one tap: the most common print in this app is the one you
    // already made. Only on a new print with nothing picked yet — an edit is about one existing row, and a shelf
    // under a file you have already chosen is a second answer to a question that is answered.
    !d.editId && !d.file && again.length ? [
      h("div", { class: "lbl aglbl" }, "Print again",
        h("button", { class: "againx", "data-act": "againclear", "aria-label": "Forget the prints kept on this phone" }, "Clear")),
      // 8.1.8 — the shelf is one row: the latest print. A list of five pushed "Needed by" off the sheet on a
      // small phone, and the second-newest print is not what anyone means by "print again".
      h("div", { class: "again" }, ...again.slice(0, 1).map((r, i) =>
        h("button", { class: "agchip", "data-act": "again", "data-i": String(i), "aria-label": "Print " + r.name + " again" },
          fileIco(r.name),
          h("span", { class: "agname" }, r.name),
          h("i", null, pl(r.pages, "page") + " \u00b7 " + (r.two ? "2-sided" : "1-sided"))))),
    ] : null,
    // demo only: the walkthrough asks a first-timer to post something, and they have no file on the phone yet
    window.__demo && !d.file ? h("button", { class: "opt", "data-act": "sample", style: "margin-top:10px" }, "Use a practice file") : null,
    h("div", { class: "lbl" }, "Needed by"), dueSlider(d),
    h("div", { class: "lbl" }, "Print"), h("div", { class: "opts" }, o("colour", false, "B&W"), o("colour", true, "Colour"), o("two", true, "2-sided"), o("two", false, "1-sided")),
    // only a PDF can be counted here; anything else is priced on the pages its owner states
    d.file && !/pdf$/i.test(d.file) ? [h("div", { class: "lbl" }, "Pages"), stepperV(d.pages, "dp")] : null,
    h("div", { class: "lbl" }, "Copies"), stepperV(d.copies, "dc"),
    // who sees it sits with the other print choices, above the free-text note: it changes the price the
    // class pays, and a note typed after it reads like a caption for the decision above it
    !d.editId ? [h("div", { class: "lbl" }, "Who sees it"),
      h("div", { class: "opts" },
        h("button", { class: "opt" + (!d.vis && d.batch == null ? " on" : ""), "data-act": "vis", "data-v": "" }, "Whole class"),
        me.batch ? h("button", { class: "opt" + (!d.vis && d.batch === me.batch ? " on" : ""), "data-act": "vis", "data-v": me.batch }, "Batch " + me.batch) : null,
        h("button", { class: "opt" + (d.vis === "self" ? " on" : ""), "data-act": "vis", "data-self": "1" }, "Only me"))] : null,
    h("div", { class: "lbl" }, "Note (optional)"),
    h("input", { type: "text", id: "nt", maxlength: "120", placeholder: "Stapled, pages 3\u20135 only\u2026", "aria-label": "Note", value: d.note }),
    // joining a run happens from the run card; announcing happens from the dock
    h("button", { class: "big", style: "margin-top:16px", "data-act": "send", disabled: !d.file || d.busy || d.counting }, d.busy ? (d.editId ? "Saving\u2026" : "Uploading\u2026") : d.counting ? "Reading pages\u2026" : d.editId ? "Save changes" : d.run ? "Send with " + nm((runs.find(x => x.id === d.run) || {}).runner) : "Send to group"),
  ]);
}
const pad2 = n => String(n).padStart(2, "0");
const dval = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const tval = d => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
// 7.21.0 — the server takes a start between 5 minutes and 24 hours out. Twelve was the old ceiling, which ruled out
// "tomorrow morning, before the lab" — the most common thing a runner actually wants to announce.
const RUN_MIN = 5 * 60000, RUN_MAX = 24 * 36e5;
function runNewSheet() {
  const at = new Date(Date.now() + 30 * 60000), today = dval(new Date()), last = dval(new Date(Date.now() + RUN_MAX));
  open([
    h("h2", null, "Announce a run"),
    h("div", { class: "sub" }, "Classmates attach their prints until you start. Then one tap takes them all \u2014 same Rs " + L.CAP + " cap as any run."),
    h("div", { class: "lbl" }, "You leave at"),
    h("div", { class: "two" },
      h("input", { type: "date", class: "field", id: "rd", value: today, min: today, max: last, "aria-label": "Day you leave" }),
      h("input", { type: "time", class: "field", id: "rt", value: tval(at), step: "60", "aria-label": "Time you leave" })),
    h("div", { class: "sub" }, "Between 5 minutes and 24 hours from now."),
    h("div", { class: "err", id: "rerr", hidden: true }),
    h("div", { class: "lbl" }, "Note (optional)"),
    h("input", { type: "text", id: "rn", maxlength: "80", placeholder: "Main gate \u00b7 back by 5", "aria-label": "Note" }),
    h("button", { class: "big", style: "margin-top:16px", "data-act": "runpost" }, "Announce"),
  ]);
}
/* ---------- profile: a page, opened from the avatar ---------- */
// The one place notifications can always be turned on. Before this, the only non-silent ask happened after
// sending a shop order, so a student who never ordered was never asked at all.
const PUSH_ROW = {
  on: ["On", "Prints, acceptances and payments arrive on this device."],
  ask: ["Off", "Hear when someone accepts your print, when it is printed, and when you are paid."],
  blocked: ["Blocked", "Notifications are blocked for this site. Allow them in your browser\u2019s site settings, then reload."],
  "ios-install": ["Add to Home Screen", "iPhone only delivers notifications to an installed app. Tap Share, then Add to Home Screen, and open PrintLoop from that icon."],
  unsupported: ["Not available", "This browser cannot receive notifications."],
  // 6.7.1 — the row used to be hidden entirely when the server had no push keys, so "notifications do nothing
  // when the app is closed" looked like a bug in the app instead of a setting nobody had turned on. Say it.
  off: ["Not set up", "Notifications are not switched on for this class yet, so nothing arrives while PrintLoop is closed. Reminders still ring while it is open."],
};
/* 6.11.2 — three hops, three answers. "It doesn't work" has meant "no subscription", "the push service refused"
   and "the phone swallowed it" in the same week, and the app could not tell them apart. These two buttons can, and
   they print what each hop said. Neither is on the path of a real reminder. */
function pushCard() {
  const st = pushNow();
  const [label, text] = PUSH_ROW[st];
  // 7.33.0 — a switch, like every other setting on this page. Only two states are the person's to change: on, and
  // the one that asks. Blocked, unsupported, not-installed and not-configured are facts, so the switch is disabled
  // and the row says which fact it is instead of offering a control that cannot move.
  const can = st === "on" || st === "ask";
  return h("div", { class: "pcard" }, h("h3", null, "Notifications"),
    h("div", { class: "prow" }, h("span", null, "Send notifications"),
      h("button", { class: "tgl", role: "switch", "aria-checked": String(st === "on"), "data-act": "pushtgl",
        "aria-label": "Notifications", disabled: !can })),
    h("div", { class: "sub", style: "margin-top:8px;line-height:1.5" }, can ? text : `${label} \u00b7 ${text}`));
}
// 7.33.0 — the way back off. The subscription is dropped at the push service first and then at the server, because a
// server row for an endpoint that no longer exists is a row that fails silently on every send.
async function pushOff() {
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      const ep = sub.endpoint;
      await api("/api/push/sub", { method: "DELETE", json: { endpoint: ep } }).catch(() => { });
      await sub.unsubscribe();
    }
    return true;
  } catch (_) { return false }
}
let profD = null, cf = {}, profWait = 0;
const chipCf = (k, arr, cur) => h("div", { class: "opts" }, ...arr.map(v =>
  h("button", { class: "opt" + (cur === v ? " on" : ""), "data-act": "cf", "data-k": k, "data-v": v }, String(v))));
// 6.3.3 — there is no request sheet any more. The name is yours to change once a month; the batch is set once
// (7.29.0) and the roll number once (7.20.0). The
// server owns the clock and answers 429 with the date it will allow the next one.
const lockUntil = ts => ts && ts > Date.now()
  ? new Date(ts).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "";
// the server's month: batch_at + 30 days. Kept here too, for the one save that has not been answered yet
const SELF_GAP = 30 * 864e5;
// 7.29.0 — the batch is set once (src/routes/profile.js), so there is no clock and no second chance to describe:
// the line either says it is set, or invites the first pick.
const batchLock = () => me.batch ? "Your batch is set once and cannot be changed. Ask your class rep if it is wrong." : "";
const nameLock = () => { const u = lockUntil(profD?.nameAt); return u ? `Your name is yours to change once a month. Next change on ${u}.` : "" };
let dueWas = -1;   // 7.31.0 — the stop the due thumb is on, so a drag ticks once per detent and not once per pixel
const SEEDS = [["#2447F5", "Blue"], ["#B3263E", "Red"], ["#1E7A46", "Green"], ["#6750A4", "Purple"], ["#B35A00", "Orange"], ["#A3367A", "Pink"], ["#00696E", "Teal"]];
const seed = () => { try { return localStorage.getItem("pl-seed") || SEEDS[0][0] } catch (_) { return SEEDS[0][0] } };
// the status bar takes the page colour, so the Material theme reaches the top of the screen
const tint = () => { const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = getComputedStyle(document.body).backgroundColor };
// 7.20.0 — the header's theme button is gone (the moon is a wallet now, and the theme lives on Appearance with the
// rest of the look). This still keeps the *page* honest: the option you are on says so, to a screen reader too.
const themeName = () => {
  const dark = getComputedStyle(document.documentElement).colorScheme === "dark";
  for (const b of document.querySelectorAll('[data-act="themev"]'))
    b.setAttribute("aria-pressed", String((b.dataset.v === "dark") === dark));
};
themeName();
tint(); matchMedia("(prefers-color-scheme: dark)").addEventListener("change", tint);
// ---------- Liquid Glass: an opt-in look, off by default ----------
// Two halves. glass.css is the material (tint, rim, shape) and glass.js is the optics: one SVG displacement
// filter PER glass element, built from that element's own size and radius and applied through
// backdrop-filter, so it refracts the live page behind it. No canvas, no snapshot. Where the browser can't do
// backdrop-filter: url() (anything but Chromium) the surfaces keep tint + rim and nothing throws.
const GLASS_CSS = vq("glass.css");
const glassOn = () => document.documentElement.classList.contains("lg");
let glassEngine = null, glassBusy = false;

function glassEngineUp() {
  if (glassEngine || glassBusy) return Promise.resolve(glassEngine);
  glassBusy = true;
  const take = m => { glassBusy = false; glassEngine = m || null; return glassEngine };
  return import(vq("./glass.js"))
    .then(m => m.enable().then(ok => ok ? m : Promise.reject(0)))
    .catch(() => { document.documentElement.classList.add("lg-fb"); return null })
    .then(take, take);
}
function glassEngineDown() {
  if (glassEngine && glassEngine.disable) { try { glassEngine.disable() } catch (_) { } }
  glassEngine = null; glassBusy = false;
  document.documentElement.classList.remove("lg-fb", "lg-svg");
}
// a page swap, a theme flip or a new print changes what sits behind the glass: one call, debounced by the engine
const glassRefresh = () => { if (glassEngine && glassEngine.refresh) { try { glassEngine.refresh() } catch (_) { } } };

/* ---------- 6.7.0 — Lite, and the switch it cannot share ----------
   The same app, minus everything the browser has to work out over and over to draw it: the blur behind every bar,
   the shadow under every card, the spring in the tab bar, the celebration, the transitions. The screens, the rows
   and the words do not change. It exists for the phone that drops frames on the feed, so it is the opposite of
   Liquid Glass — glass spends the frame budget on purpose, Lite refuses to spend it. That is why only one of them
   is ever on: turning either on turns the other off. */
const liteOn = () => document.documentElement.classList.contains("lite");
const hrOn = () => document.documentElement.classList.contains("hr");
const hvReady = () => { try { return typeof navigator.vibrate === "function" } catch (_) { return false } };
/* 7.31.0 — the mode is a set of cheaper frames, nothing else: no page can ask for a refresh rate, cap one, or hold
   the panel above what the OS chose, and this one does not try. So the only question a cold open has to answer is
   whether the screen can use it at all, and a flag saved on a 120 Hz phone must not keep painting a 60 Hz one in a
   mode its owner never chose there. Two samples, like the Appearance card: the first frames of a cold open are the
   busiest this page ever is, and one busy second must not take the setting away. */
function verifyHr() {
  /* 7.35.0 — this used to switch the mode off when the screen measured under 90 Hz ("nothing should say it is running
     where it cannot run"). That was wrong twice over: the reading is the unreliable part (an adaptive panel idles at
     60), and the mode is worth having on a 60 Hz screen because it makes each frame cheaper. So the boot sample now
     only fills in the sentence under the switch, and the switch is the owner's. */
  return measureHz().then(() => bestHz());
}
function setLite(v) {
  if (v && glassOn()) glassSet(false);   // the expensive one loses the tie
  try { v ? localStorage.setItem("pl-lite", "1") : localStorage.removeItem("pl-lite") } catch (_) { }
  document.documentElement.classList.toggle("lite", !!v);
  const b = document.querySelector("#litecard .tgl"); if (b) b.setAttribute("aria-checked", String(!!v));
  renderAppearance();
}

/* ---------- High refresh rate: measured, not promised ----------
   Nothing in this app caps the frame rate. A 120 Hz phone already animates at 120; what stops the frames arriving
   is the cost of one of them, and the two biggest line items are the 14–16 px backdrop blur on the chrome and on
   every card of a wallpapered feed (recomputed on every frame the content behind it moves) and a repaint scope
   wider than the card that changed. The mode in app.css shrinks the blur, drops it on the cards and contains each
   row. Whether that is worth anything depends on the screen, so the screen is measured rather than guessed: a
   60 Hz panel has no extra frames to give and the switch stays off, with the measured rate written under it. */
let panelHz = 0;
const HZ = [60, 90, 120, 144];
/* 7.33.1 — the reading used to be one sample, taken the first time Appearance opened, and it decided whether the
   switch existed at all. On a 120 Hz phone that is a coin toss, for two reasons that have nothing to do with the
   phone being capable:
     · an adaptive panel (LTPO) drops to 60 Hz when the page is not animating, and a requestAnimationFrame loop is
       throttled to whatever the panel is doing right now — so an idle sample reads 60 on a 120 Hz screen;
     · the first frames of a cold open are the busiest this page ever is, so the same sample can read low there too.
   Three changes: the sample is taken during the boot animation as well as on the page that shows the number, the
   first frames are dropped as warm-up, and the best reading ever seen is kept in localStorage. A phone that has
   been 120 once keeps the switch — the answer stops depending on what the page happened to be doing. */
const hzStore = () => { try { return +localStorage.getItem("pl-hz") || 0 } catch (_) { return 0 } };
const keepHz = hz => { if (hz < 90) return; try { if (hz > hzStore()) localStorage.setItem("pl-hz", String(hz)) } catch (_) { } };
const bestHz = () => Math.max(panelHz, hzStore());
// 7.35.2 — one sample at a time. The Appearance page now measures every time it is entered, and setHr/setLite/theme
// each re-render it: without this guard a single tap could start three rAF loops and read the busiest frames of all.
let hzBusy = null;
function measureHz(again) {
  if (panelHz && !again) return Promise.resolve(panelHz);
  if (hzBusy) return hzBusy;
  const prom = new Promise(res => {
    const t = []; let n = 0;
    const tick = ts => {
      t.push(ts);
      if (++n < 45) { requestAnimationFrame(tick); return }
      // the fastest frames are the ones the panel could actually produce; a busy main thread only ever makes a
      // frame longer, so the low end of the deltas is the honest reading and the average is not. The first six
      // are warm-up: they land while the page is still settling and describe the page, not the panel.
      const d = t.slice(7).map((v, i) => v - t[i + 6]).sort((a, b) => a - b);
      const p = d[Math.max(0, Math.floor(d.length * 0.05))] || d[0] || 16.7;
      const raw = 1000 / p;
      const hz = HZ.reduce((a, b) => Math.abs(b - raw) < Math.abs(a - raw) ? b : a);
      // 6.7.2 — a second sample never lowers the reading: the panel's ceiling is the best either sample saw,
      // and a switch the app now hides must not be lost to one busy second
      panelHz = again ? Math.max(panelHz || 0, hz) : hz;
      keepHz(panelHz);
      hzBusy = null;
      res(panelHz);
    };
    // a page that is not painting never finishes the sample: a background tab, or a browser that throttles rAF to
    // nothing. Give the slot back after 1.5 s so the next visit measures instead of waiting on a loop that never runs.
    setTimeout(() => { if (hzBusy === prom) { hzBusy = null; res(panelHz) } }, 1500);
    requestAnimationFrame(tick);
  });
  hzBusy = prom;
  return prom;
}
/* Browsers do not expose the battery-saver switch, so the closest honest signals are used: Data Saver, and a
   battery at 15% or less while unplugged. Either one pauses the mode and says which one did it. */
/* 7.35.2 — THE PAUSE NO LONGER THROWS THE CHOICE AWAY. 7.31.0 answered those two signals with setHr(false, true),
   and setHr writes the preference: `pl-hr` was deleted, so a phone that touched 14% once on a bus came back to the
   mode switched off for good, and the only trace was a switch sitting at off with a sentence saying why. The saved
   preference belongs to the owner; this gate decides only whether the mode is *running*, and it runs again when the
   condition clears — the battery goes up, the charger goes in, Data Saver goes off. */
let hrWhy = "";
let hrBatt = null;
const hrWant = () => { try { return localStorage.getItem("pl-hr") === "1" } catch (_) { return false } };
function setHr(v, auto) {
  if (!auto) { try { v ? localStorage.setItem("pl-hr", "1") : localStorage.removeItem("pl-hr") } catch (_) { } hrWhy = "" }
  document.documentElement.classList.toggle("hr", !!v);
  const b = document.querySelector("#hrcard .tgl"); if (b) b.setAttribute("aria-checked", String(!!v));
  renderAppearance();
}
// the two conditions that pause it, re-read on every signal rather than latched the moment they are first seen
function hrGate() {
  const c = navigator.connection, b = hrBatt;
  hrWhy = c && c.saveData ? "Data Saver is on" : b && !b.charging && b.level <= .15 ? "the battery is under 15%" : "";
  const on = hrWant() && !hrWhy;
  document.documentElement.classList.toggle("hr", on);
  const sw = document.querySelector("#hrcard .tgl"); if (sw) sw.setAttribute("aria-checked", String(on));
  const n = document.querySelector("#hrhz"); if (n) n.textContent = hrNote();
}
/* 7.35.0 — the card is always drawn now, so the sentence has to carry what the measurement says, including "it could
   not tell": an adaptive panel idles at 60 Hz, so a quiet sample is not a verdict on the hardware. */
const hrNote = () => {
  const hz = bestHz();
  const off = hrWhy ? `It is paused because ${hrWhy}, and it comes back when that is over.` : "It pauses on Data Saver and under 15% battery, and comes back by itself.";
  const honest = "It never asks for a rate and never caps one \u2014 the screen's own rate is what you get, this only makes each frame cheaper to reach it. ";
  if (!hz) return "Measuring this screen. Whichever rate your phone runs at, the mode only makes each frame cheaper to draw. " + off;
  if (hz < 90) return `This screen redraws about ${hz} times a second, so there are no extra frames to reach \u2014 but a cheaper frame is a frame that arrives on time, and that is all this does. ` + off;
  return `This screen redraws about ${hz} times a second. On, each frame costs less to draw, so more of them arrive: the blur behind the bars shrinks, the cards stop blurring the photo behind them, and a row that changes stops repainting the page around it. ` + honest + off;
};
// 6.7.2 — the only screen that gets the switch is one that can actually use it
const hrReady = () => bestHz() >= 90;
// the gate runs here, after hrNote exists: it is called from the battery and Data Saver listeners above, and the first
// call must not land in the temporal dead zone of a const it is about to read
(() => {
  const c = navigator.connection;
  try { if (c && c.addEventListener) c.addEventListener("change", hrGate) } catch (_) { }
  if (navigator.getBattery) navigator.getBattery().then(b => {
    hrBatt = b; hrGate();
    b.addEventListener("levelchange", hrGate); b.addEventListener("chargingchange", hrGate);
  }).catch(() => { });
  hrGate();
})();

function glassSet(v) {
  if (v && liteOn()) setLite(false);   // one switch at a time: glass and lite conflict, so lite stands down
  try { localStorage.setItem("pl-lg", v ? "1" : "0") } catch (_) { }
  if (v && !document.querySelector('link[href^="glass.css"]')) {
    const l = document.createElement("link"); l.rel = "stylesheet"; l.href = GLASS_CSS; document.head.appendChild(l);
  }
  document.documentElement.classList.toggle("lg", !!v);
  const b = document.querySelector("#lgcard .tgl"); if (b) b.setAttribute("aria-checked", String(!!v));
  if (v) glassEngineUp(); else glassEngineDown();
}
// Wallpaper: a photo behind the class chat. The presets ship in pages/wall/ (Pexels photos, free licence, ids kept so
// each can be traced); "own" is the person's photo, shrunk and kept in localStorage, so it never leaves the phone.
const WALLS = [["peaks", "Peaks", 1323550], ["dusk", "Dusk", 12480074], ["leaves", "Leaves", 1546027], ["surf", "Surf", 3301326], ["aurora", "Aurora", 7135116], ["night", "Night", 11026690],
  // 6.3.0 — twenty-five more, all Pexels, free licence, id kept so each one can be traced back to its page
  ["alpenglow", "Alpenglow", 746758], ["timber", "Timberline", 8710594], ["glacier", "Glacier", 9996260],
  ["mirror", "Mirror", 29380791], ["meadow", "Meadow", 38770330], ["valley", "Valley", 33842739],
  ["hush", "Hush", 18784763], ["galaxy", "Galaxy", 1205301], ["cosmos", "Cosmos", 6355916],
  ["drift", "Drift", 16383429], ["orion", "Orion", 17906484], ["starry", "Starry", 39088546],
  ["still", "Still", 4992599], ["ember", "Ember", 5748398], ["calm", "Calm", 16089227],
  ["fjord", "Fjord", 19321105], ["blush", "Blush", 30170018], ["amber", "Amber", 35578659],
  ["iris", "Iris", 7130552], ["teal", "Teal", 7130565], ["dawn", "Dawn", 7130870],
  ["moss", "Moss", 6985271], ["mint", "Mint", 27219628], ["neon", "Neon", 18541705],
  ["glass", "Glass", 27819805]];
// 6.2.4 — the picker is a carousel with categories now, so each preset sits in one. Featured is a pick of three
// that also appear in their own section, which is how every phone's theme store does it.
const WSECT = [
  ["Featured", ["aurora", "hush", "iris", "galaxy", "alpenglow"]],
  ["Nature", ["peaks", "leaves", "surf", "alpenglow", "timber", "glacier", "mirror", "meadow", "valley", "hush"]],
  ["Night", ["dusk", "night", "galaxy", "cosmos", "drift", "orion", "starry"]],
  ["Water", ["still", "ember", "calm", "fjord", "blush", "amber"]],
  ["Abstract", ["iris", "teal", "dawn", "moss", "mint", "neon", "glass"]]
];
const WOWN = "pl-wall-own", WMAX = 6;   // own photos kept on this phone: ~180 kB each, so six fit in localStorage
// 6.3.1 — how much of the photo shows through. 1 = the photo as it is (no veil at all: light mode used to wash
// every wallpaper with a 55% white layer), 0.25 = the minimum, which is as flat as the picker will let you go.
const WALL_A = "pl-wall-a", WALL_AMIN = .25;
const wallA = () => { const v = parseFloat(ls(WALL_A)); return isFinite(v) ? Math.min(1, Math.max(WALL_AMIN, v)) : 1 };
const wallPct = () => Math.round(wallA() * 100);
// where the thumb sits on the line: 0 at the minimum, 1 at 100%
const alphaP = () => Math.max(0, Math.min(1, (wallPct() - WALL_AMIN * 100) / (100 - WALL_AMIN * 100)));
const ls = k => { try { return localStorage.getItem(k) } catch (_) { return null } };

/* Your own photos used to be ONE, at pl-wall-own, with the active wallpaper saved as "own". The key holds a list
   of {id, d} now and the active one is "u:<id>", so several can be kept and any of them deleted. The old shape is
   migrated where it is read, which is also what index.html's first-paint script does. */
function ownList() {
  const raw = ls(WOWN); if (!raw) return [];
  if (raw.startsWith("data:")) return [{ id: "old", d: raw }];
  try { const v = JSON.parse(raw); return Array.isArray(v) ? v.filter(x => x && x.id && x.d) : [] } catch (_) { return [] }
}
function ownSave(list) {
  try { localStorage.setItem(WOWN, JSON.stringify(list)); return true }
  catch (_) { toast("No room left on this phone for another wallpaper"); return false }
}
const wallUrl = v => !v ? "" : v.startsWith("u:") ? ((ownList().find(x => "u:" + x.id === v) || {}).d || "") : "wall/" + v + ".jpg";
function setWall(v) {
  try { v ? localStorage.setItem("pl-wall", v) : localStorage.removeItem("pl-wall") } catch (_) { }
  const r = document.documentElement, u = wallUrl(v);
  r.classList.toggle("wall", !!u); u ? r.style.setProperty("--wall", `url("${u}")`) : r.style.removeProperty("--wall");
  r.style.setProperty("--wall-a", String(wallA()));
  glassRefresh(); renderAppearance();
}
// the slider writes the variable and the readout only: a re-render on every input event would fight the thumb
function setWallAlpha(v) {
  const a = Math.min(1, Math.max(WALL_AMIN, Math.round(+v * 100) / 100));
  document.documentElement.style.setProperty("--wall-a", String(a));
  try { localStorage.setItem(WALL_A, String(a)) } catch (_) { }
  paintAlpha();
}
function paintAlpha() {
  const s = $("#walla"); if (!s) return;
  const pct = wallPct();
  s.style.setProperty("--p", String(alphaP()));
  s.dataset.v = String(pct);
  s.setAttribute("aria-valuenow", String(pct));
  s.setAttribute("aria-valuetext", pct + "%");
  const o = $("#walla-o"); if (o) o.textContent = pct + "%";
}
// the one-time move from one photo to a list, at module load, before Profile can paint
(() => {
  const raw = ls(WOWN);
  if (!raw || !raw.startsWith("data:")) return;
  try { localStorage.setItem(WOWN, JSON.stringify([{ id: "old", d: raw }])) } catch (_) { }
  if (ls("pl-wall") === "own") { try { localStorage.setItem("pl-wall", "u:old") } catch (_) { } }
})();
// a phone photo is 3-12 MB: 1200px on the long side at JPEG .7 is ~180 kB, which six of can live in localStorage
async function shrinkWall(f) {
  const bm = await createImageBitmap(f), k = Math.min(1, 1200 / Math.max(bm.width, bm.height)), c = document.createElement("canvas");
  c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k); c.getContext("2d").drawImage(bm, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", .7);
}
// 6.3.3 — a 256px square is all an avatar needs: ~20 kB, under the server's 60 kB ceiling, and still sharp
// at 2x on a 56px circle
// 7.20.0 — a square crop at 256, then the *lowest* quality that still fits the budget, not a fixed 0.82: a photo of
// a face and a flat logo cost very different bytes at the same setting, and the server refuses anything over 60 kB.
// The size the picture is drawn at is 40 px, so this is already more pixels than any screen here uses.
const PFP_BUDGET = 24 * 1024;   // bytes of data URL, well under the 60 kB the route accepts
async function shrinkPfp(f) {
  // EXIF first: a phone photo is landscape until its orientation is applied, and a face would be cropped sideways
  const bm = await createImageBitmap(f, { imageOrientation: "from-image" }).catch(() => createImageBitmap(f));
  const s = Math.min(bm.width, bm.height), c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  g.imageSmoothingQuality = "high";
  g.drawImage(bm, (bm.width - s) / 2, (bm.height - s) / 2, s, s, 0, 0, 256, 256);
  bm.close?.();
  let out = c.toDataURL("image/jpeg", .82);
  for (const q of [.72, .62, .52, .42]) { if (out.length <= PFP_BUDGET) break; out = c.toDataURL("image/jpeg", q) }
  return out;
}
async function addOwnWall(f) {
  const list = ownList();
  if (list.length >= WMAX) return toast(`Six photos is the limit \u00b7 delete one first`);
  try {
    const d = await shrinkWall(f), id = Date.now().toString(36).slice(-6);
    if (!ownSave([...list, { id, d }])) return;
    setWall("u:" + id); toast("Wallpaper added");
  } catch (err) {
    toast(err && err.name === "QuotaExceededError" ? "That photo is too big to keep here. Try another." : "Couldn\u2019t read that photo. Try a JPG or PNG.");
  }
}
function delOwnWall(id) {
  const list = ownList(), rest = list.filter(x => x.id !== id);
  if (rest.length === list.length) return;
  if (!ownSave(rest)) return;
  if (ls("pl-wall") === "u:" + id) setWall("");   // deleting the one on the wall clears it, rather than leaving a gap
  renderAppearance(); toast("Wallpaper deleted");
}

/* ---------- Appearance: one page for the look ----------
   6.2.4 — Profile had three cards for glass, dark mode and wallpaper. They are one page now, reached from a single
   row in Profile, and the wallpaper half is a carousel per category with your own photos in it. */
const wcard = (v, label, src, on) => h("button", { class: "wcard" + (on ? " on" : ""), "data-act": "wall", "data-v": v, "aria-label": label, "aria-pressed": String(on) },
  // 6.3.0 — an <img>, not a background-image: thirty-odd thumbnails all decode at once otherwise, and
  // loading="lazy" is the only thing a browser will do about that for us
  h("img", { class: "wimg", src, alt: "", loading: "lazy", decoding: "async" }),
  on ? h("span", { class: "wcheck", "aria-hidden": "true" }, "\u2713") : null);
function appearanceV() {
  const cur = ls("pl-wall") || "", own = ownList(), dark = getComputedStyle(document.documentElement).colorScheme === "dark",
    amoled = document.documentElement.classList.contains("amoled"), byId = Object.fromEntries(WALLS.map(([id, n]) => [id, n]));
  const row = (title, kids) => h("div", { class: "wsec" }, h("h3", null, title), h("div", { class: "wrow" }, ...kids));
  return [
    h("header", { class: "top" },
      h("button", { class: "ib", "data-act": "appback", "aria-label": "Back" }, BACK),
      h("div", null, h("h1", null, "Appearance"), h("p", null, "Theme, glass, motion and wallpaper"))),
    h("div", { class: "apbody" },
      h("div", { class: "pcard", id: "lgcard" }, h("h3", null, "Liquid Glass"),
        h("div", { class: "prow" }, h("span", null, "Glass over the page"),
          h("button", { class: "tgl", role: "switch", "aria-checked": String(glassOn()), "data-act": "glass", "aria-label": "Liquid Glass" })),
        h("div", { class: "sub", style: "margin-top:8px;line-height:1.5" },
          "The tab bar, the dock and sheets float as glass over the page. Turn it off for the flat design.")),
      // 7.33.0 — a setting, not a test button: the switch is the thing people look for, and the phone answers the
      // question the button was there for the moment they tap anything (the steppers, the due slider, Add a print).
      h("div", { class: "pcard", id: "hvcard" }, h("h3", null, "Haptics"),
        h("div", { class: "prow" }, h("span", null, "Vibrate on a tap"),
          h("button", { class: "tgl", role: "switch", "aria-checked": String(hvOn() && hvReady()), "data-act": "hv",
            "aria-label": "Haptics", disabled: !hvReady() })),
        h("div", { class: "sub", style: "margin-top:8px;line-height:1.5" }, hvReady()
          ? (hvOn() ? "A tick on the copy steppers, the due slider, Add a print and the shop." : "Off. Nothing in the app will buzz; your phone still does its own.")
          : "This browser has no vibration API, so nothing here can buzz. iPhone has none at all; Android Chrome does.")),
      // 6.7.0 — the two answers to "this phone is struggling", and the fact that they cannot both be on
      h("div", { class: "pcard", id: "litecard" }, h("h3", null, "Lite mode"),
        h("div", { class: "prow" }, h("span", null, "Drop the motion and the effects"),
          h("button", { class: "tgl", role: "switch", "aria-checked": String(liteOn()), "data-act": "lite", "aria-label": "Lite mode" })),
        h("div", { class: "sub", style: "margin-top:8px;line-height:1.5" },
          "The same app without the animation, the blur, the shadows and the physics: for phones lagging currently. Turning it on turns Liquid Glass off, and the other way round.")),
      /* 7.35.0 — THE CARD IS ALWAYS DRAWN. 6.7.2 hid it on a screen that measured under 90 Hz, and 7.33.1 made that
         reading stickier, but the reading itself is the unreliable part: an adaptive panel idles at 60 Hz, so the
         same phone measured 120 one morning and 60 the next and the setting disappeared. Hiding a setting because a
         measurement is unsure is the worst of the three options — the mode only makes each frame cheaper, which is
         worth something on a 60 Hz screen too. So: always offered, and the sentence under it says what was measured
         and what that means. */
      h("div", { class: "pcard", id: "hrcard" }, h("h3", null, "High refresh rate"),
        h("div", { class: "prow" }, h("span", null, "Smooth scrolling"),
          h("button", { class: "tgl", role: "switch", "aria-checked": String(hrOn()), "data-act": "hr", "aria-label": "High refresh rate" })),
        h("div", { class: "sub", id: "hrhz", style: "margin-top:8px;line-height:1.5" }, hrNote())),
      h("div", { class: "pcard" }, h("h3", null, "Theme"),
        h("div", { class: "opts" }, ...[["light", "Light"], ["dark", "Dark"]].map(([v, n]) =>
          h("button", { class: "opt" + ((dark ? "dark" : "light") === v ? " on" : ""), "data-act": "themev", "data-v": v }, n))),
        h("div", { class: "opts", style: "margin-top:8px" }, ...[["", "Dark grey"], ["1", "Pure black"]].map(([v, n]) =>
          h("button", { class: "opt" + (amoled === !!v ? " on" : ""), "data-act": "amoled", "data-v": v, disabled: !dark }, n))),
        h("div", { class: "sub", style: "margin-top:8px" }, dark ? "Pure black saves battery on AMOLED screens." : "The two dark styles apply when the theme is dark.")),
      // 6.3.1 — the colour seeds live here too now: it was the one look-setting still stranded on Profile, and
      // the whole Material palette is derived from it, so it belongs on the page about the look
      h("div", { class: "pcard mdonly" }, h("h3", null, "Colour"),
        h("div", { class: "swatches" }, SEEDS.map(([c, n]) => h("button", { class: "sw", style: "--c:" + c, "data-act": "seed", "data-v": c, "aria-label": n, "aria-pressed": String(seed() === c) }))),
        h("div", { class: "sub", style: "margin-top:10px;line-height:1.5" }, "Every colour in the app is worked out from this one.")),
      // 6.3.0 — the picker shows the thing it is changing: a strip of the class chat on whatever is on the
      // wall right now, so a tap has an answer on the same screen instead of only on the feed
      // 6.3.1 — the strip and the category chips are gone: the tiles already show the photo, and five short rows
      // do not need a jump bar. What the header carries now is the one control the tiles cannot express.
      h("div", { class: "wsec" }, h("div", { class: "whead" }, h("h3", null, "Wallpaper"),
        h("button", { class: "opt" + (cur ? "" : " on"), "data-act": "wall", "data-v": "" }, "None"))),
      cur ? h("div", { class: "pcard walpha" },
        h("div", { class: "prow" }, h("span", null, "Opacity"), h("b", { id: "walla-o" }, wallPct() + "%")),
        // 6.3.2 — not a native range: a line that opens under a finger, shows its divisions, and closes on release
        h("div", { class: "sld", id: "walla", role: "slider", tabindex: "0", "aria-label": "Wallpaper opacity",
          "aria-valuemin": String(WALL_AMIN * 100), "aria-valuemax": "100", "aria-valuenow": String(wallPct()),
          "aria-valuetext": wallPct() + "%", "data-v": String(wallPct()), style: `--p:${alphaP()}` },
          h("div", { class: "sld-line", "aria-hidden": "true" }),
          h("div", { class: "sld-fill", "aria-hidden": "true" }),
          h("div", { class: "sld-ticks", "aria-hidden": "true" }, h("i"), h("i"), h("i"), h("i")),
          h("div", { class: "sld-puck", "aria-hidden": "true" })),
        h("div", { class: "sub", style: "margin-top:2px" }, "100% is the photo on its own. Lower it for a calmer page behind the chat.")) : null,
      ...WSECT.map(([title, ids]) => row(title, ids.map(id => wcard(id, byId[id], "wall/" + id + "-t.jpg", cur === id)))),
      row("Yours", [
        h("label", { class: "wcard wadd", "aria-label": "Add a photo of your own" }, "+", h("input", { type: "file", id: "wfi", accept: "image/*", hidden: true })),
        ...own.map(o => h("div", { class: "wcell" },
          wcard("u:" + o.id, "Your photo", o.d, cur === "u:" + o.id),
          h("button", { class: "wdel", "data-act": "walldel", "data-id": o.id, "aria-label": "Delete this photo" }, "\u00d7")))]),
      h("div", { class: "sub", style: "margin:14px 0 0;line-height:1.5" },
        `Your own photos stay on this phone \u00b7 ${own.length} of ${WMAX} used. Presets from Pexels.`)),
  ];
}
function renderAppearance() {
  const el = $("#pgappearance"); if (!el) return;
  mountAll(el, appearanceV());
  /* 7.35.2 — THE PAGE MEASURES EVERY TIME IT IS ENTERED. 7.35.0 measured once (`if (panelHz) return`) and the card
     then quoted that first reading for the rest of the session, whatever the screen was doing later. The cost is 45
     frames on a page nobody opens twice in a minute, and measureHz() keeps the best reading and refuses to overlap
     samples, so a second entry only ever corrects the number upward. The note is rewritten in place: re-rendering
     the whole page from inside its own measurement is the loop this used to be one early return away from. */
  measureHz(true).then(() => { const n = $("#hrhz"); if (n) n.textContent = hrNote() });
}

/* 6.3.2 — the opacity slider's own gestures. Pointer capture, so a drag that leaves the element still moves
   the thumb (the old native range selected text instead of sliding, because nothing in the app refused a
   selection). Arrow keys, Home and End work when it has focus. */
(() => {
  const MIN = WALL_AMIN * 100, MAX = 100, STEP = 5, PAD = 11;   // PAD = half the puck, so 0% and 100% sit inside
  const clamp = v => Math.max(MIN, Math.min(MAX, Math.round(v / STEP) * STEP));
  let id = null, el = null;
  const at = e => {
    const b = el.getBoundingClientRect();
    const p = (e.clientX - b.left - PAD) / Math.max(1, b.width - PAD * 2);
    setWallAlpha(clamp(MIN + p * (MAX - MIN)) / 100);
  };
  document.addEventListener("pointerdown", e => {
    const s = e.target.closest?.("#walla");
    if (!s || (e.pointerType === "mouse" && e.button !== 0)) return;
    el = s; id = e.pointerId; s.classList.add("drag");
    try { s.setPointerCapture(id) } catch (_) { }
    e.preventDefault(); at(e);
  }, { passive: false });
  document.addEventListener("pointermove", e => { if (id !== null && e.pointerId === id) at(e) }, { passive: true });
  const end = e => {
    if (id === null || (e && e.pointerId !== id)) return;
    try { el?.releasePointerCapture(id) } catch (_) { }
    el?.classList.remove("drag"); el = null; id = null;
  };
  ["pointerup", "pointercancel"].forEach(ev => document.addEventListener(ev, end, { passive: true }));
  document.addEventListener("keydown", e => {
    const s = e.target.closest?.("#walla"); if (!s) return;
    const cur = +s.dataset.v || MAX;
    const n = e.key === "ArrowLeft" || e.key === "ArrowDown" ? cur - STEP
      : e.key === "ArrowRight" || e.key === "ArrowUp" ? cur + STEP
        : e.key === "Home" ? MIN : e.key === "End" ? MAX : null;
    if (n === null) return;
    e.preventDefault(); setWallAlpha(clamp(n) / 100);
  });
})();
/* ---------- Ledger: the khatabook ----------
   The arithmetic and the two views live in pages/ledger.js. What stays here is the page it hangs on, the tab it
   was left on, and the taps: this file owns the shell, not the sum. */
// 8.1.8 — the ledger's two halves of a payment need the network: the runner confirms what landed, the payer
// records a claim. `close` and `refresh` come with it so a confirmation lands on the same screen it was made on.
const led = createLedger({ h, mountAll, av: avV, name: nm, back: BACK, open: v => open(v), close, api, refresh, toast, upi: p => upiUrl(p, UPI_INTENT) });
/* 6.5.2 — the shell can be older than the code. A navigation gets the network for 2.5 s and then the cached
   index.html (sw.js), while app.js and app.css always come from the network — so a slow first load after a deploy
   hands the new code an old page. With no #pgledger in the document, renderLedger() found nothing, returned, and
   setPage had already switched the app to a page that did not exist: a blank screen with the tab bar under it.
   The page is created instead, the same way #pgtodo is, so a stale shell costs a layout and never a screen. */
const ledgerHost = () => {
  let el = $("#pgledger");
  if (!el) {
    el = document.createElement("section"); el.id = "pgledger"; el.className = "page"; el.setAttribute("aria-label", "Ledger");
    $("#app").insertBefore(el, $(".nav"));
  }
  return el;
};
const renderLedger = () => mountAll(ledgerHost(), led.view(jobs, me.id));
const ledPerson = (u, on, claim) => led.person(u, on, jobs, me.id, claim);
function profileV(d) {
  const st = d?.stats;
  if (cf.batch === undefined) cf = { batch: me.batch || null };
  // 6.7.2 — a batch that is already saved has nothing left to save. The server owns the clock (batch_at + 30
  // days) and the app reads it rather than guessing, so the two states are "locked until the next month" and
  // "this is the batch you already have" — and the Save button belongs to neither of them. It comes back when the
  // lock lets go and a different chip is picked, which is the only moment it has a job.
  const bLock = batchLock(), bSame = (cf.batch ?? null) === (me.batch ?? null);
  const body = h("div", { class: "profbody" },
    h("div", { class: "pcard" }, h("div", { class: "pwho" },
      h("button", { class: "avbtn", "data-act": "pfp", "aria-label": "Change your picture", title: "Change your picture" },
        avEl(me.id, me.name), h("span", { class: "avcam", "aria-hidden": "true" }, "+")),
      h("div", null, h("b", null, me.name), h("span", null, me.email)),
      h("input", { type: "file", id: "pfpi", accept: "image/*", hidden: true }))),
    h("div", { class: "pcard" }, h("h3", null, "Your class"),
      h("div", { class: "prow" }, h("span", null, "Group"), h("b", null, group?.name || "Not in one")),
      h("div", { class: "prow" }, h("span", null, "Batch"), h("b", null, me.batch ? "Batch " + me.batch : "Not set")),
      // 7.29.0 — no admin, no request, and no second chance: the server refuses a move outright, so the card
      // offers the pick once and then only says what the batch is
      h("div", { class: "sub", style: "margin:10px 0 8px" },
        bLock || "Pick 1, 2 or 3. A print you post can then go to just that batch instead of the whole class."),
      bLock ? null : chipCf("batch", [1, 2, 3], cf.batch),
      bLock || bSame ? null : h("button", { class: "big", style: "margin-top:10px", "data-act": "savebatch", disabled: !cf.batch }, "Save batch")),
    st ? h("div", { class: "pcard" }, h("h3", null, "Your record"), h("div", { class: "pstats" },
      h("div", { class: "pstat" }, h("b", null, String(st.posted)), h("span", null, "prints posted")),
      h("div", { class: "pstat" }, h("b", null, String(st.carried)), h("span", null, "runs carried")),
      h("div", { class: "pstat" }, h("b", null, String(st.pagesCarried)), h("span", null, "pages carried")),
      h("div", { class: "pstat" }, h("b", null, "Rs " + (st.spent || 0)), h("span", null, "spent")))) : null,
    pushCard(),
    h("div", { class: "pcard" }, h("h3", null, "Name and UPI"),
      h("input", { type: "text", id: "pfn", value: me.name || "", maxlength: "40", "aria-label": "Full name", placeholder: "Full name", disabled: !!nameLock() }),
      h("input", { type: "text", id: "pfu", value: me.upi || "", "aria-label": "UPI ID", autocapitalize: "off", placeholder: "UPI ID (name@bank)" }),
      // 7.20.0 — once it is set the field is closed: the whole point is that it is the one thing about a person
      // that cannot be re-chosen, so it is a value here, not an input
      me.roll
        ? h("div", { class: "prow", style: "padding:10px 0" }, h("span", null, "Roll number"), h("b", { class: "roll" }, "#" + me.roll))
        : h("input", { type: "text", id: "pfr", value: "", "aria-label": "Roll number", autocapitalize: "characters", maxlength: "20", placeholder: "Roll number (e.g. 07)" }),
      me.roll ? h("div", { class: "sub", style: "margin-bottom:8px" }, "Your roll number is set once and cannot be changed.") : null,
      nameLock() ? h("div", { class: "sub", style: "margin-bottom:8px" }, nameLock()) : null,
      h("button", { class: "big", style: "margin-top:2px", "data-act": "saveprofile" }, "Save")),
    // 6.3.1 — the colour seeds moved to Appearance, with the rest of the look
    // 6.2.4 — glass, theme and wallpaper are one page now, reached from this single row
    // 6.5.0 — the khatabook: who owes you and who you owe, one row per person. It sits above Appearance because
    // it is about money, and money is the thing a student opens this app to check
    h("button", { class: "pcard pnav", "data-act": "ledger" },
      h("div", { class: "grow" }, h("h3", null, "Ledger"), h("div", { class: "sub" }, "Who owes you, and who you owe")),
      h("span", { class: "chev", "aria-hidden": "true" }, "\u203a")),
    h("button", { class: "pcard pnav", "data-act": "appearance" },
      h("div", { class: "grow" }, h("h3", null, "Appearance"), h("div", { class: "sub" }, "Light or dark, Liquid Glass, and the wallpaper")),
      h("span", { class: "chev", "aria-hidden": "true" }, "\u203a")),
    // the tour, on demand: it is the only place the whole product is explained in one go
    h("div", { class: "pcard" }, h("h3", null, "The tour"),
      h("div", { class: "prow" }, h("span", null, "Walk through the app"),
        h("button", { class: "act ghost", "data-act": "guide" }, "Start")),
      h("div", { class: "sub", style: "margin-top:8px;line-height:1.5" },
        "Eight steps over the two flows that trip people up: posting a print and carrying a run, then handing it to the counter and collecting it. It rings the real buttons, and nothing is posted."),
      h("div", { class: "prow" }, h("span", null, "The welcome film"),
        h("button", { class: "act ghost", "data-act": "tour" }, "Retake"))),
    h("button", { class: "big ghost", "data-act": "logout" }, "Sign out"),
    // the version the server is actually running, not one written into the page: they used to disagree
    // 6.2.3 — hold this line for half a second: the release notes (8.1.14; it was a joke paywall before that).
    // role/tabindex so the same thing is reachable from a keyboard, which a long-press never is.
    h("div", { class: "pver", id: "pver", role: "button", tabindex: "0",
      "aria-label": `PrintLoop ${cfg?.ver || VER} \u2014 hold, or press Enter, for what\u2019s new` }, "PrintLoop " + (cfg?.ver || VER)));
  return [
    h("header", { class: "top" },
      h("button", { class: "ib", "data-act": "profback", "aria-label": "Back" }, BACK),
      h("div", null, h("h1", null, "Profile"), h("p", null, "Your class, batch and record"))),
    body,
  ];
}
/* ---------- What's new: held from the version line in Profile ----------
   8.1.14 — this used to be PrintLoop Pro, a hidden joke paywall: hold the version number for 600 ms and a
   Rs 99-a-month subscription opened for a badge and some confetti, and said in as many words that it charged
   nothing. The hold is the only door this page has that nobody needs, so it should open the thing people
   actually go looking for at the bottom of a settings screen: what changed, in the words the release was
   written in. The data is pages/changelog.js, generated from README.md and kept honest by
   test/changelog.test.mjs, so the sheet cannot drift from the notes it claims to show. */
// Bold and inline code, in one pass: a markdown library is 40 kB to draw eleven bullets. Code spans are matched
// first, so an example like `**bold**` in a release note is shown as the four characters it is, not made bold.
const inline = s => String(s).split(/(``[^`]+``|`[^`]+`|\*\*[^*]+\*\*)/g).filter(Boolean).map(part =>
  part.startsWith("``") ? h("code", null, part.slice(2, -2).trim())
    : part.startsWith("`") ? h("code", null, part.slice(1, -1))
      : part.startsWith("**") ? h("b", null, part.slice(2, -2))
        : part);
function openChangelog() {
  buzz(25);
  open([
    h("h2", null, "What\u2019s new"),
    h("div", { class: "sub" }, `PrintLoop ${VER} \u00b7 the last ${CHANGELOG.length} release${CHANGELOG.length === 1 ? "" : "s"}`),
    // the installed release is open; the rest are one line each until they are asked for. Six releases of notes is
    // 5,000 px of prose, and a sheet that opens halfway down its own history is not a sheet anybody reads.
    h("div", { class: "pcl" }, ...CHANGELOG.map((r, i) => {
      const blocks = r.blocks.map(b => b.li !== undefined
        ? h("div", { class: "li" }, inline(b.li))
        : h("p", null, inline(b.p)));
      const head = h("b", { class: "ver" }, r.v);
      return i
        ? h("details", { class: "rel old" }, h("summary", null, head), ...blocks)
        : h("section", { class: "rel" }, h("div", { class: "vrow" }, head, h("span", { class: "now" }, "installed")), ...blocks);
    })),
    h("div", { class: "sub center", style: "margin-top:12px;line-height:1.5" },
      "Every release since 1.0 is in CHANGELOG.md on GitHub."),
    h("button", { class: "big ghost", "data-act": "close" }, "Close"),
  ]);
  sh.scrollTop = 0;   // the dialog keeps its scroll across openings; the notes start at the newest release
}
// the hidden door: a 600 ms hold on the version line, cancelled by any travel (a scroll is not a hold). Enter or
// Space when it has focus does the same thing, because a long-press is not reachable from a keyboard.
(() => {
  let t = 0, x = 0, y = 0;
  const cancel = () => { clearTimeout(t); t = 0 };
  document.addEventListener("pointerdown", e => {
    if (!e.target.closest?.("#pver")) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    x = e.clientX; y = e.clientY; cancel();
    t = setTimeout(() => { cancel(); openChangelog() }, 600);
  }, { passive: true });
  document.addEventListener("pointermove", e => { if (t && (Math.abs(e.clientX - x) > 10 || Math.abs(e.clientY - y) > 10)) cancel() }, { passive: true });
  ["pointerup", "pointercancel"].forEach(ev => document.addEventListener(ev, cancel, { passive: true }));
  document.addEventListener("keydown", e => {
    if (!e.target.closest?.("#pver")) return;
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault(); openChangelog();
  });
})();

async function renderProfile() {
  const el = $("#pgprofile"); if (!el) return;
  // 7.20.0 — profileV reads `me` on its first line, so opening this page before the state has landed used to throw
  // inside a click handler and leave the page half-painted. It says so, and draws itself when the state arrives.
  if (!me) {
    mountAll(el, [h("div", { class: "profbody" }, h("div", { class: "pcard" }, h("div", { class: "sub" }, "Loading your profile\u2026")))]);
    clearTimeout(profWait); profWait = setTimeout(renderProfile, 400);
    return;
  }
  mountAll(el, profileV(profD));
  if (profD === null) {
    try { profD = await api("/api/profile") } catch (e) { profD = { error: e.message } }
    mountAll(el, profileV(profD));
  }
}

// who is out when: a pill pinned above the feed (outside the scroller, so it never moves).
// Several open runs cycle on tap, like WhatsApp's pinned messages. Your own run gets Cancel, and Start once it is close.
let pinId = "", armed = { id: "", t: 0 };
const SOON = 15 * 60000;
const eta = ms => {
  const m = Math.round(ms / 60000);
  if (m <= 0) return m > -2 ? "now" : -m + " min ago";
  return m < 60 ? "in " + m + " min" : "in " + Math.floor(m / 60) + "h" + (m % 60 ? " " + (m % 60) + "m" : "");
};
const PINICO = h("svg", { width: 15, height: 15, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2.2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, h("path", { d: "M9 3.5h6l-1.3 5.2 3.3 3.1V14H7v-2.2l3.3-3.1z" }), h("path", { d: "M12 14v6.5" }));
function openRuns() {
  // the server already sends only open runs; the owner keeps theirs pinned a while after the start time so Start/Cancel never vanish
  const t = Date.now();
  return runs.filter(r => r.runner === me.id ? r.starts > t - 18e5 : r.starts > t - 9e5).sort((a, b) => a.starts - b.starts);
}
function syncPin() {
  const wrap = $("#pinwrap"), el = $("#pin"); if (!wrap || !el || !me) return;
  const open = openRuns();
  if (!open.length) { wrap.classList.remove("on"); pinId = ""; return } // content stays while it slides shut
  let i = open.findIndex(r => r.id === pinId); if (i < 0) i = 0;
  const r = open[i]; pinId = r.id;
  const mine = r.runner === me.id, left = r.starts - Date.now(), soon = left <= SOON, arm = armed.id === r.id && Date.now() - armed.t < 3000;
  const files = r.n ? `${r.n} file${r.n === 1 ? "" : "s"}${mine && r.sum ? " \u00b7 Rs " + r.sum : ""}` : "no prints yet";
  const sub = `${clock(r.starts)} \u00b7 ${eta(left)} \u00b7 ${files}`;
  const many = open.length > 1;
  el.className = "pin" + (mine && soon ? " now" : "");
  mountAll(el, [
    h(many ? "button" : "div", { class: "pbody", "data-act": many ? "pincycle" : null, "aria-label": many ? `Run ${i + 1} of ${open.length}, tap for the next` : null },
      many ? h("span", { class: "pseg", "aria-hidden": "true" }, ...open.map((_, k) => h("i", { class: k === i ? "on" : "" }))) : null,
      h("span", { class: "pico" }, PINICO),
      h("span", { class: "ptx" },
        h("span", { class: "pt", title: r.note || null }, mine ? "Your xerox run" : nm(r.runner).split(" ")[0] + " is going to xerox"),
        h("span", { class: "ps" }, sub))),
    mine ? h("button", { class: "pbtn ghost" + (arm ? " arm" : ""), "data-act": "runcancel", "data-id": r.id }, arm ? "Sure?" : "Cancel") : null,
    mine && soon ? h("button", { class: "pbtn go", "data-act": "runstart", "data-id": r.id }, r.n ? "Start \u00b7 " + r.n : "Start") : null,
    mine ? null : h("button", { class: "pbtn go", "data-act": "runjoin", "data-id": r.id }, "Add print"),
  ].filter(Boolean)); // mountAll aligns by index, so a null slot would shift every button after it
  wrap.classList.add("on");
}
async function countPages(f) {
  if (!/pdf$/i.test(f.name)) return 1;
  try { return clamp(await (await import(vq("./tools.js"))).pdfPages(f), 1, L.maxPages) } catch (_) { return 1 }
}
/* 6.13.0 — a file over the cap is no longer a dead end. Between 20 and 40 MB the refusal offers the one thing that
   can fix it here: the compress tool, opened on that file with the engine already running, so the person downloads
   the smaller file and picks it here. Above 40 MB it is not a compression problem, and a Word or Excel file is not
   something these tools can read, so both keep the plain sentence — sending someone into a tool that fails would
   be worse than saying nothing. */
const BIG = 40 * 1024 * 1024;
let bigF = null;   // the file the refusal is about: a File cannot ride on a data- attribute
const canShrink = f => /pdf$/i.test(f.name) || /^image\//.test(f.type || "");
function tooBig(f) {
  const max = Math.round(L.maxFile / 1048576);
  if (f.size <= L.maxFile) return false;
  if (f.size > BIG || !canShrink(f)) { toast("Max " + max + " MB"); return true }
  bigF = f;
  open([
    h("h2", null, "That file is over " + max + " MB"),
    h("div", { class: "sub" }, f.name + " is " + Math.round(f.size / 1048576) + " MB. Compress it first, then pick the smaller file here \u2014 a compressed PDF usually lands under " + max + " MB."),
    h("div", { class: "two", style: "margin-top:16px" },
      h("button", { class: "big ghost", "data-act": "bigback" }, "Cancel"),
      h("button", { class: "big", "data-act": "compress" }, "Compress it")),
  ]);
  return true;
}
// A file shared into the app from Android's share sheet. The service worker parked it in its own cache and sent
// the page to /?shared=<key>; this reads it, starts a print with it, and clears both. Safari has no share target,
// so on iOS this branch simply never runs.
async function takeShared() {
  const m = /[?&]shared=([\w-]+)/.exec(location.search);
  if (!m || !("caches" in window)) return false;
  const key = "/share-item/" + m[1];
  try {
    const c = await caches.open("pl-share"), hit = await c.match(key);
    try { history.replaceState(null, "", location.pathname) } catch (_) { }   // the key is single use
    if (!hit) return false;
    const blob = await hit.blob(), name = decodeURIComponent(hit.headers.get("x-pl-name") || "shared");
    await c.delete(key);
    if (blob.size > L.maxFile) { tooBig(new File([blob], name, { type: blob.type || "application/octet-stream" })); return true }
    draft = null;                                    // a share always starts a new print, never an edit
    await startDraft(new File([blob], name, { type: blob.type || "application/octet-stream" }));
    return true;
  } catch (_) { return false }
}
// the Add sheet is on screen (a page count that lands late must not replace whatever else the person opened since)
const addOpen = () => sh.open && !!sh.querySelector('[data-act="send"]');
async function startDraft(f) {
  draft = { file: f.name, fileObj: f, pages: 1, due: 4, colour: false, two: true, copies: 1, note: "", size: null, busy: false, counting: /pdf$/i.test(f.name), run: draft?.run || "" };
  addSheet();
  const d = draft, n = await countPages(f);
  if (draft === d) { d.pages = n; d.counting = false; if (addOpen()) addSheet() }
}

function pickSheet() {
  // your own prints are here too: if you are already going to the xerox, carrying your own pages costs nobody
  // anything. They are listed first, because they are the ones you know the deadline for.
  const Lst = jobs.filter(j => j.status === "open" && !atShop(j)).sort((a, b) => (a.owner === me.id ? 0 : 1) - (b.owner === me.id ? 0 : 1) || a.due - b.due);
  const have = myRun().reduce((a, j) => a + cost(j), 0), S = Lst.filter(j => picks.has(j.id)), sum = S.reduce((a, j) => a + cost(j), 0) + have;
  open([
    h("h2", null, have ? "Add to your run" : "I\u2019m heading to the xerox"),
    Lst.length ? h("div", null, ...Lst.map(j => h("label", { class: "pick" },
      h("input", { type: "checkbox", "data-act": "pk", "data-id": j.id, checked: picks.has(j.id) }),
      avV(j.owner, "sm"),
      h("div", { class: "grow" }, h("div", { class: "fn" }, j.file), h("div", { class: "sub" }, `${j.owner === me.id ? "Yours" : nm(j.owner)} \u00b7 ${isOrder(j) ? "to buy" : pl(j.pages * T(j), "page")} \u00b7 ${due(j)[0]}${j.unverified ? " \u00b7 count not verified" : ""}`)),
      h("span", null, "Rs " + cost(j)))))
      : h("div", { class: "empty", style: "padding:24px" }, "Nothing to carry right now."),
    h("div", { class: "ln sub", style: "margin-top:12px" }, h("span", null, `${S.length} selected`), h("span", null, `You front Rs ${sum} / ${L.CAP}`)),
    S.some(j => j.unverified) ? h("div", { class: "ln sub", style: "margin-top:8px" }, "A page count the server could not read is the poster\u2019s \u2014 the shop may charge more than the cap.") : null,
    h("button", { class: "big", "data-act": "take", disabled: !(S.length && sum <= L.CAP) }, sum > L.CAP ? "Over Rs " + L.CAP + " cap" : `Take ${S.length} job${S.length === 1 ? "" : "s"}`),
  ]);
}
/* ---------- group leaderboard ---------- */
function openBoard() { boardSheet() }
function boardSheet() {
  const ids = Object.keys(members).sort((x, y) => (x === me.id ? -1 : y === me.id ? 1 : nm(x).localeCompare(nm(y))));
  open([
    h("h2", null, "Group"),
    h("div", { class: "sub" }, `${group?.name || ""} \u00b7 ${ids.length} classmates`),
    h("div", { style: "margin-top:8px" }, ...ids.map(id => h("div", { class: "lb", style: "display:flex;align-items:center;gap:12px;padding:10px 0" },
      // 7.20.0 — the picture, not the initial: it was being stored, served and drawn on your own card, and the one
      // screen where you look at your classmates showed a letter anyway
      avEl(id, nm(id), "sm"),
      h("span", { class: "lbnm" }, nm(id),
        rl(id) ? h("span", { class: "roll", title: "Roll number" }, "#" + rl(id)) : null,
        id === me.id ? h("small", null, " you") : null)))),
  ]);
}

/* ---------- shop order: the bar above the dock posts the cart to the group ---------- */
function orderSheet() {
  const m = shopMod, L = m?.getCart() || [];
  if (!L.length) return toast("Your cart is empty");
  open([
    h("h2", null, "Send to the group?"),
    h("div", { class: "sub" }, "A classmate going to the xerox brings these back. You pay them directly."),
    h("div", { class: "bill", style: "margin-top:12px" },
      ...L.map(i => h("div", { class: "bl" }, h("div", null, i.name, h("small", null, `Rs ${i.price} \u00d7 ${i.qty}`)), h("span", null, "Rs " + i.qty * i.price))),
      h("div", { class: "bl tot" }, h("span", null, "Total"), h("span", null, "Rs " + m.total()))),
    h("button", { class: "big", style: "margin-top:16px", "data-act": "sendorder2" }, "Send to group \u00b7 Rs " + m.total()),
    h("button", { class: "big ghost", style: "margin-top:8px", "data-act": "close" }, "Not now"),
  ]);
}

/* ---------- panels ---------- */
const showRun = () => { runEl.classList.add("on"); pushLayer("run", () => runEl.classList.remove("on")); syncRun() };
const hideRun = () => { slideClear(); if (!popLayer("run")) runEl.classList.remove("on") };
/* bottom-nav pages: chat | shop | tools. Overlays (run, pay, sheet, preview) still sit on top of whichever page is open. */
let toolsReady = false, toolsMod = null, toolsSeed = null, shopMod = null, shopLoading = null, cartReady = false, cartMod = null;
let toolSeed = null;   // { tool, file }: a handoff from the print sheet into a tool, taken once by mount() or seed()
let shareMod = null, shareReady = false, sharePrefill = "", sharePrefillKey = ""; // a scanned QR arrives as #share=123456&k=…
/* 7.35.0 — the Share page's own files, on their way to the shop PC. When this is set the pair sheets send THESE
   instead of the runner's run, which is the whole difference between "send my run" and "send these files". */
let shopFiles = null;
let todoReady = false, todoMod = null;
const PORDER = { chat: 0, shop: 1, tools: 2, share: 3, todo: 4, profile: 5, appearance: 6, ledger: 7 };
let curPage = "chat";
// the page slides in from the side its tab sits on, so you feel which way you moved
function pageSlide(from, to) {
  const a = PORDER[from] ?? 0, b = PORDER[to] ?? 0;
  if (a === b) return;
  const el = to === "chat" ? feedEl : to === "shop" ? $("#pgshop") : to === "tools" ? toolsEl : to === "share" ? $("#pgshare") : to === "todo" ? $("#pgtodo") : to === "profile" ? $("#pgprofile") : to === "appearance" ? $("#pgappearance") : to === "ledger" ? ledgerHost() : null;
  if (!el) return;
  el.classList.remove("in-r", "in-l"); void el.offsetWidth;
  el.classList.add(b > a ? "in-r" : "in-l");
  /* 7.35.1 — the class must not outlive the animation. It was removed only on `animationend`, and when the animation
     never runs (an interrupted page swap fires `animationcancel`, not `animationend`; a browser that skips animations
     entirely fires neither) the page kept the animation's first frame — opacity 0 — and read as blank. A timer and
     the cancel event both clear it; the animation is 260 ms. */
  const clear = () => el.classList.remove("in-r", "in-l");
  el.addEventListener("animationend", clear, { once: true });
  el.addEventListener("animationcancel", clear, { once: true });
  setTimeout(clear, 400);
}
// an old cached index.html has no #pgtodo, and an empty page is worse than no page: make one
const todoHost = () => {
  let el = $("#pgtodo");
  if (!el) { el = document.createElement("section"); el.id = "pgtodo"; el.className = "page"; el.setAttribute("aria-label", "To-Do"); $("#app").insertBefore(el, $(".nav")); }
  return el;
};
const showCart = () => { cartEl.classList.add("on"); pushLayer("cart", () => cartEl.classList.remove("on")) };
const hideCart = () => { if (!popLayer("cart")) cartEl.classList.remove("on") };
/* ---------- the lens: one position, one velocity, one spring ----------
   The pill used to be moved by a CSS transition on `translate` — a fixed curve. A tap mid-flight restarted it
   from wherever it happened to be, and a one-tab hop and a four-tab jump took the same time at the same speed,
   which is why it read as a cut rather than as travel. This is a ball on a spring instead:
     · a new target gives it an instantaneous shove proportional to the distance left, so a near tab is a nudge
       and four tabs is a throw;
     · velocity is never reset, so a second tap mid-flight only changes the target and the pill curves into it
       carrying its momentum;
     · a finger that takes over hands its own velocity to the same ball, so a flick glides and a slow drag just
       settles where it was let go.
   Constants measured, not guessed: 90 px = 512 ms with a 2.1 px settle, 360 px = 583 ms with 8.3 px (2.3%). */
const lens = (() => {
  const bar = $(".navpill"), ind = $(".ind");
  const K = 210, C = 22, SHOVE = 6, MAXV = 2000;   // stiffness, damping, impulse per px of travel, clamp
  let pos = 0, vel = 0, target = 0, raf = 0, last = 0;
  const still = () => liteOn() || matchMedia("(prefers-reduced-motion: reduce)").matches;
  const write = () => bar.style.setProperty("--x", pos.toFixed(2) + "px");
  // .moving lifts the lens over the icons and labels, so its backdrop-filter can bend them (glass.css)
  const moving = on => bar.classList.toggle("moving", on);
  const stop = () => { if (raf) { cancelAnimationFrame(raf); raf = 0 } moving(false) };
  const step = t => {
    const dt = Math.min(0.032, (t - last) / 1000) || 0.016;
    last = t;
    // substeps of at most 16 ms: a dropped frame must not throw the ball past the target and back
    const n = Math.ceil(dt / 0.016), h = dt / n, hi = 4 * ind.offsetWidth;
    for (let k = 0; k < n; k++) {
      const a = K * (target - pos) - C * vel; vel += a * h; pos += vel * h;
      // the bar is a wall: a throw at the first or last tab settles against the end instead of hanging the
      // pill outside the rounded edge, which is what "clipping" looked like
      if (pos < 0) { pos = 0; if (vel < 0) vel = 0 }
      else if (pos > hi) { pos = hi; if (vel > 0) vel = 0 }
    }
    if (Math.abs(target - pos) < 0.4 && Math.abs(vel) < 4) { pos = target; vel = 0; write(); raf = 0; moving(false); return }
    write(); raf = requestAnimationFrame(step);
  };
  const run = () => { moving(true); if (!raf) { last = performance.now(); raf = requestAnimationFrame(step) } };
  return {
    slot: i => i * ind.offsetWidth,
    width: () => ind.offsetWidth,
    at: () => pos,
    // kick=false is the release of a drag: the finger's own velocity is the momentum, a second shove would double it
    to(x, kick = true) {
      target = x;
      if (still()) { pos = x; vel = 0; stop(); write(); return }
      if (kick) { const d = x - pos; vel += Math.max(-MAXV, Math.min(MAXV, d * SHOVE)) }
      run();
    },
    set(x, v) { stop(); pos = x; target = x; vel = v || 0; write() },   // the finger owns it outright
  };
})();
const markNav = p => {
  const nbs = [...document.querySelectorAll(".nb")];
  nbs.forEach(b => b.dataset.p === p ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"));
  const i = nbs.findIndex(b => b.dataset.p === p);
  if (i >= 0) lens.to(lens.slot(i));   // a non-tab page (profile) leaves the lens where it was, hidden by CSS
};
// Touch the tab bar: the lens swells and follows the finger across every tab; lifting drops it on the tab under it.
(() => {
  const bar = $(".navpill"), ind = $(".ind"), nbs = [...bar.querySelectorAll(".nb")];
  let id = null, hot = -1, ate = false, left = 0, x0 = 0, moved = false, grab = 0, vt = 0;
  // snap: a tap throws the lens at the tab's own slot. Only a thumb that actually travels takes it over 1:1, and
  // it does so from wherever the pill is at that instant (grab), so taking over never jumps.
  const at = (e, snap) => {
    const w = ind.offsetWidth, raw = Math.max(0, Math.min(4 * w, e.clientX - left - ind.offsetLeft - w / 2)), i = Math.round(raw / w);
    if (snap) lens.to(i * w);
    else {
      const x = Math.max(0, Math.min(4 * w, e.clientX - left - grab));
      const now = performance.now(), dt = Math.max(8, now - vt);
      lens.set(x, (x - lens.at()) / (dt / 1000));   // px/s, handed to the ball on release
      vt = now;
    }
    if (i !== hot) { nbs[hot]?.classList.remove("hot"); nbs[i].classList.add("hot"); hot = i }
  };
  const end = go => {
    if (id === null) return; id = null;
    const i = hot; nbs[hot]?.classList.remove("hot"); hot = -1; bar.classList.remove("drag");
    // the pill keeps the velocity the finger gave it and only the target changes: a flick glides on, a slow
    // drag settles. No second shove here — that would double the momentum of a flick.
    if (i >= 0) lens.to(lens.slot(i), false);
    moved = false;
    const p = nbs[i]?.dataset.p;
    if (go && p && p !== curPage) setPage(p); else markNav(curPage);   // setPage marks the nav itself; same tab or cancel snaps back
    if (go) ate = true;
  };
  bar.addEventListener("pointerdown", e => {
    if (e.button || id !== null) return;
    id = e.pointerId; try { bar.setPointerCapture(id) } catch (_) { }
    left = bar.getBoundingClientRect().left;   // measured once: a layout read on every move is what made the lens trail the thumb
    // no inline transition here: .ind's own list already springs, so the tap slides. The drag switches it off
    // the moment the thumb travels — a state that rewrites `transition` leaves the release with nothing to fly from.
    x0 = e.clientX; moved = false;
    bar.classList.add("drag"); at(e, true);
  });
  bar.addEventListener("pointermove", e => {
    if (e.pointerId !== id) return;
    if (!moved) {
      if (Math.abs(e.clientX - x0) < 6) return;   // a tap's wobble is not a drag
      moved = true;
      grab = e.clientX - left - ind.offsetLeft - lens.at();   // keep the pill under the finger, mid-flight or not
      vt = performance.now();
    }
    at(e);
  });
  bar.addEventListener("pointerup", e => { if (e.pointerId === id) end(true) });
  bar.addEventListener("pointercancel", e => { if (e.pointerId === id) end(false) });
  // the release already navigated: swallow the click that follows it (keyboard clicks have no pointer and still go through)
  bar.addEventListener("click", e => { if (ate) { ate = false; e.stopPropagation() } }, true);
})();
let pageSeq = 0;   // the newest tap owns the page: a slow module must never land over a newer choice
async function setPage(p) {
  const my = ++pageSeq;
  selOff();                       // a selection belongs to the feed it was made in
  const app = $("#app");
  // the tab marks itself before anything is fetched. It used to wait for the end of this function, so a first
  // visit to Shop or Tools held the lens still for a whole module download and then flew it — that gap is the
  // lag and the bounce people saw when tapping quickly.
  markNav(p);
  // 7.21.0 — entering Appearance or Ledger pushes one history entry (see SUB_BACK); arriving anywhere else drops it
  if (SUB_BACK[p] && !subOpen()) pushLayer("sub", () => setPage(SUB_BACK[p]));
  else if (!SUB_BACK[p] && subOpen()) subDrop();
  // leaving Share hangs up: an open socket and an open data channel to a stranger is not something to leave running
  // a tool left open would keep its history entry after the page changes, so back would close a tool nobody is
  // looking at. Close it the same way the gesture would.
  if (curPage === "tools" && p !== "tools") { try { toolsMod?.back?.() } catch (_) { } }
  if (curPage === "share" && p !== "share") { try { shareMod?.stop?.() } catch (_) { } shareMod = null; shareReady = false; const g = $("#pgshare"); if (g) g.innerHTML = "" }
  if (p === "share" && !shareReady) {
    const m = await run(() => import(vq("./share.js")), "Couldn\u2019t load Share"); if (my !== pageSeq) return; if (!m) return;
    shareMod = m.mount($("#pgshare"), { api, toast, prefill: sharePrefill, prefillKey: sharePrefillKey, onShop: () => { shopFiles = null; shopPickSheet() } }); sharePrefill = ""; sharePrefillKey = ""; shareReady = true;
  }
  if (p === "tools" && !toolsReady) {
    const m = await run(() => import(vq("./tools.js")), "Couldn\u2019t load tools"); if (my !== pageSeq) return; if (!m) return;
    toolsMod = m;
    // mount() hands back a seed() that takes the parked file; the module namespace has no such export, so keeping
    // `m` alone is why "Shrink it" worked exactly once
    const t = m.mount(toolsEl, { onPrint: startDraft, toast, api, preview: previewFile, onBack: () => setPage("chat"), pushLayer, popLayer,
      seed: () => { const s = toolSeed; toolSeed = null; return s } });
    toolsSeed = t && t.seed; toolsReady = true;
  }
  if (p === "profile") renderProfile();
  if (p === "appearance") renderAppearance();
  if (p === "ledger") renderLedger();
  if (p === "todo") {
    if (!todoReady) {
      const m = await run(() => import(vq("./todo.js")), "Couldn\u2019t load To-Do");
      if (my !== pageSeq) return;
      // a stale cached module has no mount(): say so instead of leaving an empty page behind
      if (!m || typeof m.mount !== "function") { toast("Reload the page to load To-Do"); return; }
      m.mount(todoHost()); todoMod = m; todoReady = true;
    }
    todoMod.show(undefined, me?.id || "");
  }
  if (p === "shop" && !shopMod) {
    // a second tap while the module is loading shares the load: it used to return here, and the first tap then
    // saw it was no longer the newest and returned too, so neither one ever opened the page
    const m = await (shopLoading ||= run(() => import(vq("./store.js")), "Couldn\u2019t load shop")); shopLoading = null; if (my !== pageSeq) return; if (!m) return;
    if (!shopMod) {
    m.mount($("#pgshop .pgbody")); shopMod = m;
    const cb = $(".cartb"), bd = $(".cbadge"), bar = $(".cartbar"), bn = $(".cbn"), bt = $(".cbt");
    const paint = () => {
      const n = m.count(); bd.hidden = !n; bd.textContent = n > 99 ? "99+" : n;
      cb.setAttribute("aria-label", n ? `Cart, ${n} item${n === 1 ? "" : "s"}` : "Cart, empty");
      bd.classList.remove("bump"); void bd.offsetWidth; if (n) bd.classList.add("bump");
      // the order bar lives above the dock, and only the shop page shows it
      bar.hidden = !n;
      if (n) { bn.textContent = `${n} item${n === 1 ? "" : "s"}`; bt.textContent = "Rs " + m.total(); }
    };
    m.onChange(paint); paint();
    }
  }
  if (my !== pageSeq) return;   // a newer tap arrived while a module was loading: it owns the page now
  app.dataset.page = p;
  pageSlide(curPage, p); curPage = p;
  glassRefresh();   // the scroller changed: the glass has a new backdrop to refract
  // a page is a place, not an overlay: give it one history entry so the phone's back gesture returns
  // to chat instead of leaving the app (which is the one thing the layers list exists to prevent)
  if (p === "chat") { popLayer("page"); nudgeT = setTimeout(nudge, 450) }   // after the first refresh has landed
  else if (!layers.some(l => l.id === "page")) pushLayer("page", () => setPage("chat"));
}
const showPay = () => { payEl.classList.add("on"); pushLayer("pay", () => { pay = null; payEl.classList.remove("on") }) };
const hidePay = () => { clearTimeout(pay?.t); if (!popLayer("pay")) { pay = null; payEl.classList.remove("on") } };

/* ---------- run page ---------- */
const shopOk = j => !isOrder(j) && j.hasfile && !j.shop;
const SHOPICO = h("svg", { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, h("path", { d: "M4 10v10h16V10M3 9l2-5h14l2 5a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0zM10 20v-5h4v5" }));
// 8.1.1 — the shop icon opens the shop's own bill: every file in the run, one amount, editable, paid on UPI before
// anything is sent. Sending to the counter is prepaid, so there is no "pay at the counter" path left to offer.
function runShop() {
  const ids = myRun().filter(shopOk).map(j => j.id);
  if (!ids.length) return toast("Nothing left to send");
  return shop.startRun(ids);
}
// a run the shop has already printed cannot be withdrawn: the paper exists, so the only way out is to collect it and
// finish. "paid" is the last state where nothing has been printed yet.
const shopLocked = J => J.some(j => j.shop && j.shop !== "paid");
// 8.1.3 — where the whole run stands at the counter. The bar only collapses into one strip when every file is at the
// shop: with a file still in hand there is still something to send to the PC.
const SHOP_RANK = { paid: 1, printed: 2, collecting: 3, collected: 4 };
const shopAt = J => J.length && J.every(j => j.shop) ? Math.min(...J.map(j => SHOP_RANK[j.shop] || 0)) : 0;
const shopLabel = at => at >= 4 ? "Files handed over to you?" : at >= 2 ? "File printed at Xerox" : at ? "Job accepted by Xerox" : "";
// the slide is a finish, and there is nothing to finish while the counter still has the paper
const shopWaiting = J => J.length > 0 && J.every(j => j.shop) && !J.some(j => j.shop === "collected");
const shopText = j => j.shop === "paid" ? "At the shop"
  : j.shop === "printed" ? "Printed \u00b7 collect at the counter"
  : j.shop === "collecting" ? "At the counter \u00b7 hand over the sheets"
  : j.shop === "collected" ? "Collected \u00b7 hand the sheets back, then finish"
  : "";
function runV() {
  const J = myRun(), pg = J.reduce((a, j) => a + (isOrder(j) ? 0 : j.pages * T(j)), 0), sum = J.reduce((a, j) => a + cost(j), 0), xb = J.reduce((a, j) => a + billed(j), 0), live = codeCovers(J), paper = J.some(j => !isOrder(j)), at = shopAt(J), locked = shopWaiting(J);
  return [
    h("header", { class: "top" },
      h("button", { class: "ib", "data-act": "back", "aria-label": "Back" }, BACK),
      h("div", null, h("h1", null, "Active run"), h("p", null, "Owners see live updates")),
      h("span", { class: "sp" }),
      h("button", { class: "act ghost", "data-act": "more" }, "+ Add jobs")),
    h("div", { id: "runbody" },
      // 6.5.0 — the hero answers the two questions a runner actually has: what the machine will ask for, and
      // what comes back to this pocket. The bill is the whole run (every sheet, your own copies included);
      // the number beside it is the money that moves between classmates, which is the bill minus your own.
      h("div", { class: "hero" },
        h("div", null, h("span", null, "Xerox bill"), h("b", null, "Rs " + xb)),
        h("div", { class: "hcol" }, h("span", null, "To collect"), h("b", null, "Rs " + sum))),
      h("div", { class: "sub hcap" }, `${J.length} job${J.length === 1 ? "" : "s"} \u00b7 ${pg ? pl(pg, "page") : "shop only"}`,
        xb > sum ? ` \u00b7 Rs ${xb - sum} of the bill is your own copies, paid at the counter` : ""),
      ...J.map((j, n) => h("div", { class: "stop" },
        h("i", { class: "no" }, String(n + 1)),
        h("div", { class: "job" },
          h("div", { class: "file" }, avV(j.owner, "sm"),
            h("div", { class: "grow" }, h("div", { class: "fn" }, j.file), h("div", { class: "sub" }, nm(j.owner))),
            // a shop order shows what the cart is worth, not what is collectable: carrying your own cart makes
            // cost() zero and the card said "Rs 0" for a Rs 20 order
            h("b", null, isOrder(j) ? "Rs " + billed(j) : `${j.pages * T(j)} pg`)),
          feed.chips(j),
          j.shop ? h("div", { class: "sub" }, shopText(j)) : null,
          payers(j).length
            ? h("div", { class: "sub" }, "Collect \u00b7 " + payers(j).map(u => `${u === me.id ? "You" : nm(u)} Rs ${bill(j, u).total}`).join(" \u00b7 "))
            : h("div", { class: "sub" }, j.owner === me.id ? `Yours \u00b7 Rs ${billed(j)} at the xerox, nothing to collect` : "Nothing to collect"),
          j.note ? h("div", { class: "note" }, j.note) : null,
          j.hasfile
            ? h("button", { class: "act ghost", style: "align-self:flex-start", "data-act": "pv", "data-id": j.id }, "Preview file")
            : isOrder(j) ? null
            : h("div", { class: "warn" }, "File expired. Ask " + nm(j.owner) + " to repost.")))),
      J.length ? null : h("div", { class: "empty", style: "padding:24px" }, "Nothing in your run.")),
    h("div", { class: "bar" },
      // 8.1.1 — three slots, in the order a run is actually worked: send the bytes to the PC, pay the counter, or hand
      // the whole thing to the shop. The shop is the widest because it is the only one that opens a bill.
      h("div", { class: "rbar" + (at ? " sent" : "") + (at >= 4 ? " got" : "") },
        h("button", { class: "big pc", "data-act": live ? "resend" : "share", disabled: !paper || finishing }, live ? "Send again" : "Send to PC"),
        h("button", { class: "big ghost pay", "data-act": "xpay", disabled: !(xb > 0) }, "Pay for Xerox"),
        // once every file is at the counter this stops being a button and becomes the runner's status strip: the same
        // node, grown over the two slots above, so the change is a morph rather than a swap
        h("button", { class: "big shop", "data-act": "runshop", "aria-label": "Send the run to the shop", title: at ? null : "Send the run to the shop \u2014 pay on UPI first", disabled: finishing || !!at || !J.some(shopOk) }, SHOPICO),
        // 8.1.4 — the status lives beside the circle, not inside it: a circle that grows into a pill with an icon in
        // the middle reads as an oval. The strip takes the two slots' space; the circle stays a circle.
        h("div", { class: "stat", role: "status", "aria-live": "polite" }, h("span", { class: "slabel" }, shopLabel(at))),
        h("button", { class: "big ghost deny danger", "data-act": "shophelp", tabindex: at >= 4 ? null : -1, "aria-hidden": at >= 4 ? null : "true" }, "No")),
      finishing
        ? h("div", { class: "slide busy", role: "status", "aria-live": "polite" },
            h("span", { class: "slt" }, "Finishing\u2026"),
            h("div", { class: "sprog" }, h("i")))
        // 6.5.0 — the label is centred on the whole bar, not pushed off it by the knob, and the arrow is one
        // thick chevron instead of the \u2192 glyph (which sat off-centre in its own circle). --p is the drag as a
        // 0..1 number: it moves the knob and it widens the fill, so the bar fills from the left under the finger.
        : h("div", { class: "slide" + (locked ? " lock" : ""), id: "sl", role: "group", "aria-label": "Finish job", "aria-disabled": locked ? "true" : null, style: "--p:0" },
            h("span", { class: "sfill", "aria-hidden": "true" }),
            h("span", { class: "slt" }, locked ? "Waiting for the counter" : "Slide to finish job"),
            h("span", { class: "slt slt-on", "aria-hidden": "true" }, locked ? "Waiting for the counter" : "Slide to finish job"),
            h("button", { class: "knob", id: "kn", "aria-label": "Finish job. Press Enter, or slide" },
              h("svg", { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 3.2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" },
                h("path", { d: "M9 5.5l6.5 6.5L9 18.5" })))),
      h("button", { class: "big ghost", "data-act": "cancelask", disabled: finishing || shopLocked(J), title: shopLocked(J) ? "The shop has printed these. Collect them and finish the run." : null }, "Cancel run")),
  ];
}
// 6.7.2 — one way out of a drag, for every way out of a drag. The knob's inline transform and the bar's --p are
// written straight onto the DOM, so the vdom cannot put them back on its own: the knob has no style prop at all,
// and the bar's --p:0 vnode value is the same string it was before the drag started. A state push that
// re-rendered the run mid-drag, the app going to the background, the OS handing the touch to a system gesture, or
// a second finger landing on the knob each left the bar half filled with the knob off home — a trail that
// outlived the finger. Every one of those paths calls this now.
const slideClear = () => {
  if (slideRaf) { cancelAnimationFrame(slideRaf); slideRaf = 0 }
  const s = sd; sd = null;
  if (!s) return;
  try { s.k.releasePointerCapture(s.pid) } catch (_) { }
  s.k.classList.remove("drag"); s.sl.classList.remove("drag");
  s.k.style.transform = ""; s.sl.style.setProperty("--p", "0");
};
const syncRun = () => {
  slideClear();               // a re-render takes the drag with it, and the bar goes home with it
  mountAll(runEl, runV());
  const k = runEl.querySelector("#kn");
  if (k) { k.style.transform = ""; k.classList.remove("drag") } // a fresh knob starts at home
};

/* ---------- Send to PC: the PC shows the code, this phone scans or types it. The phone never shows one. ---------- */
/* 7.35.0 — the same handshake, entered from the Share page with files of the phone's own instead of a run: pick one or
   several, then the two doors every runner already knows (scan the QR, or type the six digits). */
const SHARE_MAX = 10, SHARE_BYTES = 20 * 1024 * 1024;
function shopPickSheet() {
  const picked = shopFiles || [];
  // 7.35.1 — `multiple: ""` reads as true but ui.js sets boolean attributes with `el[k] = !!v`, and `!!""` is false:
  // the picker was single-file. A boolean attribute here has to be `true`.
  const input = h("input", { type: "file", id: "shopf", multiple: true, accept: "application/pdf,image/*,.doc,.docx,.txt", hidden: true });
  open([
    h("h2", null, "Send to the shop"),
    h("div", { class: "sub" }, picked.length
      ? "These go to the shop PC. Nothing is stored on the server; the bytes go straight across."
      : "Pick the files the counter should print. PDFs and pictures print as they are; a Word file prints its pages as the PC sees them."),
    picked.length ? h("div", { style: "margin-top:12px;display:flex;flex-direction:column;gap:8px" },
      ...picked.map((f, i) => h("div", { class: "lrow", style: "display:flex;align-items:center;gap:10px" },
        h("span", { style: "flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" }, f.j.file),
        h("span", { class: "sub", style: "flex:none" }, [f.j.pages === 1 ? "1 page" : f.j.pages + " pages", (f.buf.byteLength / 1024 / 1024).toFixed(1) + " MB"].join(" \u00b7 "))))) : null,
    picked.length ? h("div", { class: "two", style: "margin-top:16px" },
      h("button", { class: "big", "data-act": "pairscan" }, "Scan the QR"),
      h("button", { class: "big ghost", "data-act": "pairtype" }, "Type the code")) : null,
    h("div", { class: "two", style: "margin-top:12px" },
      h("button", { class: picked.length ? "big ghost" : "big", "data-act": "shoppick" }, picked.length ? "Pick different files" : "Pick files"),
      picked.length ? h("button", { class: "big ghost", "data-act": "close" }, "Cancel") : null),
    input,
  ]);
}
async function shopPick() {
  const inp = $("#shopf"); if (!inp) return;
  inp.value = ""; inp.click();
}
async function shopPicked(files) {
  const list = [...files];
  if (!list.length) return;
  if (list.length > SHARE_MAX) return toast(`Up to ${SHARE_MAX} files at a time`);
  const big = list.find(f => f.size > SHARE_BYTES);
  if (big) return toast(`${big.name} is over ${SHARE_BYTES / 1024 / 1024} MB`);
  shopFiles = [];
  for (const f of list) {
    const buf = await f.arrayBuffer().catch(() => null);
    /* 7.36.1 — THE PAGE COUNT WAS A LITERAL ZERO. The counter screen reads `pages` off the meta the sender puts in
       front of the bytes (pages/shop.js), so every file that arrived from the Share page read "0 pages" there, and
       the page-range field fell back to "all" because it had nothing to offer. The count is the one a print already
       gets: the PDF's own pages through tools.js, and one for everything else. */
    if (buf) shopFiles.push({ j: { file: f.name, pages: await countPages(f), copies: 1, two: false, colour: false, owner: me?.id || "" }, buf });
  }
  if (!shopFiles.length) { shopFiles = null; return toast("Couldn’t read those files") }
  shopPickSheet();
}
// the code is known: adopt the PC's room with no jobs in it, then stream these files down the same pipe a run uses
async function sendShared(code) {
  if (sending) return;
  sending = true;
  try {
    open([h("div", { class: "center" }, h("h2", null, "Preparing files…"), h("div", { class: "sub", id: "st" }, "Linking to the PC"))]);
    let d;
    try { d = await api("/api/drops", { method: "POST", json: { files: true, pair: code } }) }
    catch (e) { pairC = null; return typeSheet(e.message || "Couldn’t reach the PC") }
    if (drop?.ws) { drop.ws.close(); await new Promise(r => setTimeout(r, 300)) }
    pairC = { code: d.code, exp: d.exp };
    drop = { code: d.code, exp: d.exp, ids: [], status: "Joining the PC…" };
    startSender(shopFiles); sendSheet();
  } finally { sending = false }
}

const pairSheet = err => open([
  h("h2", null, "Send to PC"),
  h("div", { class: "sub" }, "Open the site on the shop PC with ", h("b", null, "#shoppc"), " added to the link. It shows a QR and six digits. (The counter's own screen is ", h("b", null, "/desk.html"), ".)"),
  err ? h("div", { class: "warn", style: "margin-top:12px" }, err) : null,
  h("div", { class: "two", style: "margin-top:16px" },
    h("button", { class: "big", "data-act": "pairscan" }, "Scan the QR"),
    h("button", { class: "big ghost", "data-act": "pairtype" }, "Type the code")),
]);
function scanSheet() {
  open([
    h("h2", null, "Scan the QR on the PC"),
    h("div", { class: "scanbox" }, h("video", { id: "scv", playsinline: "", muted: "", autoplay: "" })),
    h("div", { class: "sub center", id: "scs", role: "status", style: "margin-top:8px" }, "Starting the camera\u2026"),
    h("div", { class: "sub center", id: "scd", style: "opacity:.7" }),
    h("div", { class: "two", style: "margin-top:12px" }, h("button", { class: "big ghost", "data-act": "pairtype" }, "Type the code"), h("button", { class: "big ghost", "data-act": "close" }, "Cancel")),
  ]);
  const say = (t, d) => { $("#scs") && ($("#scs").textContent = t); $("#scd") && ($("#scd").textContent = d || "") };
  // the sheet's close listener stops this camera; it was attached at load, before any of the async work below
  scanCtl = startScan($("#scv"), code => { stopScan(); say("Got " + code + " \u00b7 connecting\u2026"); sendTo(code) }, f => { scanCtl = null; say(f.msg, f.state) });
  setTimeout(() => { if ($("#scv")?.srcObject) say("Point the camera at the QR on the PC screen") }, 600);
}
const typeSheet = (err = "") => open([
  h("h2", null, "Type the PC code"),
  h("div", { class: "sub" }, "The six digits under the QR on the shop PC."),
  h("input", { type: "text", id: "pcc", inputmode: "numeric", maxlength: "6", placeholder: "000000", "aria-label": "Six digits shown on the shop PC", autocomplete: "off", style: "font-size:32px;height:72px;text-align:center;letter-spacing:10px;margin-top:12px" }),
  err ? h("div", { class: "warn", style: "margin-top:8px" }, err) : null,
  h("div", { class: "two", style: "margin-top:12px" }, h("button", { class: "big ghost", "data-act": "pairscan" }, "Scan instead"), h("button", { class: "big", "data-act": "pairgo" }, "Connect")),
]);
function sendSheet() {
  open([
    h("div", { class: "center" },
      h("h2", null, "Sending to the shop PC"),
      h("div", { class: "chip due", id: "st", role: "status", style: "display:inline-block;margin-top:4px" }, drop?.status || ""),
      h("div", { class: "sub", style: "margin-top:12px" }, "Keep this screen open until the PC says the files arrived.")),
    h("button", { class: "big ghost", style: "margin-top:16px", "data-act": "close" }, "Done"),
  ]);
}
// everything after the code is known: fetch the files, claim the PC's code, start the transfer. One try at a time.
async function sendTo(code) {
  if (shopFiles) return sendShared(code);   // 7.35.0 — the Share page's files, not a run
  if (sending) return;
  sending = true; // cleared in finally, so a failed first try never leaves the second one dead
  try {
    open([h("div", { class: "center" }, h("h2", null, "Preparing files\u2026"), h("div", { class: "sub", id: "st" }, "Fetching your run"))]);
    const files = [], missing = [];
    await Promise.all(myRun().map(async x => { if (isOrder(x)) return; const r = x.hasfile ? await getFile(x.id) : null, buf = r && await r.arrayBuffer().catch(() => null); buf ? files.push({ j: x, buf }) : missing.push(x.file) })); // parallel: the wait is the slowest file, not the sum
    if (!files.length) { close(); return toast("No files left to send. Ask owners to repost.") }
    let d; try { d = await api("/api/drops", { method: "POST", json: { ids: files.map(f => f.j.id), pair: code } }) }
    catch (e) { pairC = null; return typeSheet(e.message || "Couldn\u2019t reach the PC") }
    if (drop?.ws) { drop.ws.close(); await new Promise(r => setTimeout(r, 300)) } // the old socket must be gone, or the room is full (2 sockets)
    pairC = { code: d.code, exp: d.exp };
    drop = { code: d.code, exp: d.exp, ids: myRun().map(x => x.id).sort(), status: "Joining the PC\u2026" };
    startSender(files); sendSheet();
    if (missing.length) toast("Skipped, file expired: " + missing.join(", "));
  } finally { sending = false }
}
const setSt = t => { if (drop) drop.status = t; const e = $("#st"); if (e) e.textContent = t };

/* ---------- document preview: PDF, images, Word, Excel, CSV, text ---------- */
const pvCache = new Map(); let pvLocal = "", pvSeq = 0;
const pvDoc = n => !!n && /\b(docx|xl|txt)\b/.test(n.className || "");
function pvShell(v) {
  mount(pvEl, h("div", { class: "pv" },
    h("header", { class: "top" },
      h("button", { class: "ib", "data-act": "pvclose", "aria-label": "Close preview" }, BACK),
      h("div", { class: "grow" }, h("h1", null, v.name || "Preview"), h("p", null, v.pages ? `${v.pages} page${v.pages === 1 ? "" : "s"} to print` : "")),
      // a download, not a new tab: the preview never sends you out of the app
      v.url ? h("a", { class: "ib", href: v.url, download: v.name || "file", "aria-label": "Download", title: "Download" }, DL) : null),
    h("div", { class: "pvbody" + (pvDoc(v.node) ? " doc" : ""), id: "pvb" },
      v.loading ? h("div", { class: "spin" }) : null,
      v.error ? h("div", { class: "warn" }, v.error) : null,
      // a failed fetch is often the network, not the file: offer the retry before the download
      v.retry ? h("button", { class: "act ghost", style: "margin-top:12px", "data-act": "pvretry", "data-id": v.retry }, "Try again") : null),
    // the compatibility layer: whatever could not be drawn, the browser itself can still open or save
    v.note ? h("div", { class: "pvnote" }, h("span", null, v.note),
      v.url && !v.node ? h("a", { class: "pvbtn", href: v.url, target: "_blank", rel: "noopener" }, "Open") : null,
      v.url ? h("a", { class: "pvbtn", href: v.url, download: v.name }, "Download") : null) : null));
  if (!pvEl.open) { pvEl.tabIndex = -1; pvEl.showModal(); pvEl.focus({ preventScroll: true }); pushLayer("pv", () => { if (pvEl.open) pvEl.close() }) }
  if (v.node) pvEl.querySelector("#pvb").appendChild(v.node);
}
async function pvPaint(seq, v) {
  if (seq !== pvSeq) return;
  const k = kind(v.name);
  if (k === "img") {
    const node = document.createElement("img");
    node.alt = v.name; node.src = v.url;
    // HEIC, CMYK JPEG and a few phone formats decode on one browser and not another
    node.onerror = () => { if (seq === pvSeq) pvShell({ ...v, node: null, note: "This image can\u2019t be drawn here. Open or save it instead." }) };
    return pvShell({ ...v, node });
  }
  pvShell({ ...v, loading: true });
  let node = null, note = null;
  try {
    const mod = await import(vq("./preview.js")); // PDF, Word and Excel readers live here, and only load when needed
    if (seq !== pvSeq) return;
    node = await mod.render(v);
  } catch (e) { note = e.message || "Couldn\u2019t read this file." }
  if (seq !== pvSeq) return;
  // compatibility layer: pdf.js can fail on a malformed or encrypted file, and the browser's own viewer can
  // still often show it. A frozen frame beats "cannot be shown".
  if (!node && k === "pdf" && v.url) {
    node = h("object", { class: "pvpdf", data: v.url, type: "application/pdf", "aria-label": v.name },
      h("p", { class: "sub", style: "padding:16px" }, "This browser can\u2019t show the PDF inline. Open or save it instead."));
    note = null;
  }
  pvShell({ ...v, node, note: note || (node ? null : "This format can\u2019t be shown in the browser.") });
}
async function previewJob(id) {
  const j = jobs.find(x => x.id === id); if (!j) return;
  const seq = ++pvSeq, hit = pvCache.get(id);
  if (hit) return pvPaint(seq, { name: j.file, pages: j.pages, url: hit.url, blob: hit.blob });
  pvShell({ name: j.file, pages: j.pages, loading: true });
  try {
    const r = await getFile(id);
    if (!r) throw new Error("File expired. Ask " + nm(j.owner) + " to repost.");
    const blob = await r.blob(), url = URL.createObjectURL(blob);
    pvCache.set(id, { url, blob });
    // keep the last three previews; a phone holding ten 20 MB scans will lose the tab
    while (pvCache.size > 3) { const [k, v] = pvCache.entries().next().value; URL.revokeObjectURL(v.url); pvCache.delete(k) }
    await pvPaint(seq, { name: j.file, pages: j.pages, url, blob });
  } catch (e) { if (seq === pvSeq) pvShell({ name: j.file, pages: j.pages, error: e.message || "Couldn\u2019t open the file", retry: id }) }
}
function previewFile(f, pages) {
  const seq = ++pvSeq;
  if (pvLocal) URL.revokeObjectURL(pvLocal);
  pvLocal = URL.createObjectURL(f);
  pvPaint(seq, { name: f.name, pages, url: pvLocal, blob: f });
}
pvEl.addEventListener("click", e => { if (e.target === pvEl) pvEl.close() });
pvEl.addEventListener("close", () => { pvSeq++; popLayer("pv"); if (pvLocal) { URL.revokeObjectURL(pvLocal); pvLocal = "" } });

/* ---------- checkout: bill -> UPI or cash -> receipt. Trust based: PrintLoop never touches the money ---------- */
// 5.31 — one intent, no app grid. `upi://pay` is the standard UPI intent: Android answers it with its own
// "open with" sheet, listing the UPI apps actually installed, and that sheet is where "just once / always"
// belongs. PrintLoop used to draw its own four-button grid and its own once/always toggle, which is a worse
// copy of a system dialog — and a list that goes stale the moment a student installs something else.
// The amount rides on the intent; where the app will not let it be edited, the checkout field below does.
// 7.10.0 — Android: a bare upi:// link in an installed PWA goes straight to whichever app answered first, or the one
// the phone was told to remember. An intent: URL with no package named is resolved by Chrome itself and lists every UPI app.
const UPI_INTENT = /Android/i.test(navigator.userAgent) ? "intent://pay" : "upi://pay";
// The amount is prefilled from the bill and stays editable: the bill is a suggestion when the runner quoted
// something else. `amtx` is the raw field, so a half-typed "1" never becomes the amount sent to the app.
const amtOf = p => { const n = parseFloat(p.amtx); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : p.b.total };
// When the amount was edited, the note says so and repeats the bill, so the receiver's UPI app shows both
// numbers before they accept. Nothing else about the payment changes.
const noteOf = p => amtOf(p) === p.b.total ? p.tn : `${p.tn} \u00b7 Rs ${amtOf(p)} of Rs ${p.b.total}`;
const upiUrl = (p, s) => `${s}?pa=${encodeURIComponent(p.upi)}&pn=${encodeURIComponent(p.who)}&am=${amtOf(p).toFixed(2)}&cu=INR&tn=${encodeURIComponent(noteOf(p))}${s.startsWith("intent") ? "#Intent;scheme=upi;action=android.intent.action.VIEW;end" : ""}`;
// The shop's own UPI id, fixed for the class. The runner fronts the whole run, so paying the xerox should be
// one tap from the run page, not a QR code and a wait for everyone to settle first.
const XEROX_UPI = "Q631060516@ybl";
/* 7.7.0 — one payment slot, not three. `pay` was the classmate flow, `xp` the xerox run and `sp` the shop, each a
   near-copy of the same {who, upi, b, amtx, tn} shape dispatched by a ternary chain. They are one object with a
   `kind`, one amount row, one UPI link, and one place that says which sheet redraws. */
/* The student's side of the counter lives in pages/shopflow.js: the sheet, the payment that survives a trip to a
   UPI app, and the four card states. It is built here, once, with the machinery it needs. */
const shop = createShop({
  h, api, toast, open, close, refresh, pl, T, billed, amtOf, amountRow, upiPay,
  // 8.1.7 — `paint` is the app's own repaint: the shop moves the bar when the server says yes, instead of waiting
  // for a /api/state round trip to tell it something it was just told.
  paint: () => sync(),
  // 8.1.1 — `me` joins the getters: the runner's card is only the runner's, and the shop cannot ask who is looking
  // any other way.
  state: { jobs: () => jobs, sheetOpen: () => sh.open, pay: () => pay, setPay: v => { pay = v }, me: () => me },
});

function openPay(id) {
  const j = jobs.find(x => x.id === id); if (!j) return;
  // never open checkout on a job you carry: there is nobody to pay but the xerox, and that is the run's
  // "Pay the xerox" sheet, where your own copies are on the bill at their full value
  if (j.runner === me.id) return toast(j.owner === me.id ? "Yours \u00b7 you pay the xerox from your run" : "You carried this one \u00b7 your copies are paid at the xerox");
  const b = bill(j, me.id);
  pay = { kind: "classmate", id, step: "pick", mode: "", b, amtx: String(b.total), tn: "PrintLoop", file: j.file, pages: j.pages, who: nm(j.runner), upi: j.upi || "", left: false, busy: false, t: 0 };
  payEl.dataset.step = "pick";
  renderPay(); showPay();
  setTimeout(() => payEl.querySelector(".ib")?.focus(), 60);
}
const payStep = s => { pay.step = s; payEl.dataset.step = s; setTimeout(() => payEl.querySelector(`.bar[data-s="${s}"] .big:not([disabled])`)?.focus(), 60) };
function unlock() { if (pay?.step !== "upi") return; const k = $("#ok"), m = $("#okh"); if (k) k.disabled = false; if (m) m.textContent = "Back from your UPI app? Confirm only if the payment went through." }
// Android picks the app here, in the sheet, because the phone's own chooser cannot be told "always" from a
// link that leaves the page. A remembered app collapses this to one button; Change app opens the list again.
// 5.31 — the amount is a field on the payment, not a link under it. The bill is prefilled and the runner can
// change it before the app opens, which is the only place this app can offer that: a UPI intent carries a fixed
// `am`, so whether the app lets it be edited afterwards is the app's business, not ours.
function amountRow(p) {
  return h("div", { class: "amtrow" },
    h("label", { for: "payamt" }, "You pay"),
    h("input", { id: "payamt", type: "text", inputmode: "decimal", autocomplete: "off", "aria-label": `Amount to pay ${p.who}`, value: p.amtx, oninput: e => { p.amtx = e.target.value; rerenderPay() } }),
    amtOf(p) === p.b.total ? null : h("button", { class: "act", "data-act": "amtreset" }, "Reset"));
}
const activePay = () => pay;
const SHEETS = { classmate: () => renderPay(), xerox: () => xeroxSheet(), shop: () => shop.sheet() };
const rerenderPay = () => (SHEETS[pay?.kind] || SHEETS.classmate)();
// Paying the xerox is the same payment as any other: a bill, an app, and a way out when the bill is wrong.
function xeroxSheet() {
  const J = myRun();
  // 5.29 — the machine's bill, not the collect total. cost() is what classmates owe you, so a run of only
  // your own prints summed to zero and the sheet refused to open: the xerox still wanted its money.
  // billed() is what the xerox charges for the whole run, your own copies included.
  const sum = J.reduce((a, j) => a + billed(j), 0);
  // a zero bill has no payment in it: the button is disabled for this, and the sheet refuses it too
  if (!sum) return toast("Nothing to pay the xerox yet");
  if (pay?.kind !== "xerox" || pay.b.total !== sum)
    pay = { kind: "xerox", who: "Xerox", upi: XEROX_UPI, b: { total: sum }, amtx: String(sum), tn: "PrintLoop xerox run" };
  const T$ = "Rs " + amtOf(pay), bill$ = "Rs " + sum;
  open([
    h("h2", null, "Pay the xerox"),
    h("div", { class: "sub" }, `${bill$} to ${XEROX_UPI} \u00b7 you front the whole run`),
    // every job in the run, itemised: your own print is here too, at its full value, because you pay for it
    // at the counter — it is only the collect side that has nothing on it
    J.length > 1 ? h("div", { class: "bill" },
      h("div", { class: "lbl", style: "margin:0 0 4px" }, "At the machine"),
      ...J.map(j => h("div", { class: "bl" },
        h("span", null, j.file, h("small", null, isOrder(j) ? "shop order" : `${j.pages * T(j)} pages \u00b7 ${pl(T(j), "copy")}`)),
        h("b", null, "Rs " + billed(j)))),
      h("div", { class: "bl tot" }, h("span", null, "To pay"), h("b", null, bill$))) : null,
    amountRow(pay),
    amtOf(pay) === pay.b.total ? null : h("div", { class: "sub" }, `Bill is ${bill$} \u00b7 the UPI note tells the xerox this is an edited amount.`),
    // 6.3.5 — two full-width buttons stacked read as a wall. The action and the way out sit in one row.
    h("div", { class: "two" },
      upiPay(pay, T$, "xupi"),
      h("button", { class: "big ghost narrow", "data-act": "xclose" }, "Done")),
  ]);
}
// The one payment control. It is a plain link to the standard UPI intent, so the phone decides which apps are
// offered and whether the choice sticks — and a student who installs a new app tomorrow gets it without us
// shipping a list. `data-act` still fires first, so the screen moves to "waiting for your app" as it opens.
function upiPay(p, T$, act = "upi") {
  return h("a", { class: "big", "data-act": act, href: upiUrl(p, UPI_INTENT) }, `Pay ${T$} with UPI`);
}
function renderPay() {
  const p = pay, rs = n => "Rs " + n, bill$ = rs(p.b.total), T$ = rs(amtOf(p));
  mountAll(payEl, [
    h("header", { class: "top" },
      h("button", { class: "ib", "data-act": "pclose", "aria-label": "Close" }, BACK),
      h("div", null, h("h1", null, "Checkout"), h("p", null, "Pay " + p.who + " directly"))),
    h("div", { id: "runbody" },
      h("div", { class: "ready" }, h("span", null, "\u2713"), "Printed \u00b7 collect from " + p.who),
      h("div", { class: "center", "data-s": "done", style: "flex-direction:column;align-items:center;gap:4px;padding:16px 0" },
        h("div", { class: "okmark" }, "\u2713"),
        h("h2", { style: "font-size:24px;font-weight:600" }, "Paid " + T$),
        h("div", { class: "sub" }, `to ${p.who} \u00b7 ${p.mode === "cash" ? "cash" : "UPI"}`)),
      h("div", { class: "job" }, h("div", { class: "file" },
        fileIco(p.file),
        h("div", { class: "grow" }, h("div", { class: "fn" }, p.file), h("div", { class: "sub" }, pl(p.pages, "page"))))),
      h("div", { class: "bill" },
        h("div", { class: "lbl", style: "margin:0 0 4px" }, "Bill details"),
        ...p.b.ls.map(l => h("div", { class: "bl" }, h("span", null, l.t, l.d ? h("small", null, l.d) : null), h("b", null, rs(l.a)))),
        h("div", { class: "bl tot" }, h("span", null, "To pay"), h("b", null, bill$))),
      h("div", { class: "sub center", "data-s": "pick" }, `Trust based: you pay ${p.who} directly. PrintLoop never touches the money.`)),
    h("div", { class: "bar", "data-s": "pick" },
      h("div", { class: "cartrow" }, h("span", null, "To pay", h("small", null, ` \u00b7 ${p.b.ls.length} item${p.b.ls.length === 1 ? "" : "s"}`)), h("span", null, T$)),
      amountRow(p),
      amtOf(p) === p.b.total ? null : h("div", { class: "sub" }, `Bill is ${bill$} \u00b7 the UPI note tells ${p.who} this is an edited amount. PrintLoop records the bill.`),
      h("div", { class: "two" },
        p.upi ? upiPay(p, T$) : h("div", { class: "warn grow" }, `${p.who} hasn\u2019t set a UPI ID. Pay cash.`),
        h("button", { class: "big ghost narrow", "data-act": "cash" }, "Cash"))),
    h("div", { class: "bar", "data-s": "upi" },
      h("div", { class: "sub center", id: "okh", role: "status" }, "Finish in your UPI app and enter your UPI PIN there. PrintLoop never sees it."),
      h("div", { class: "two" },
        h("button", { class: "big green", id: "ok", "data-act": "sure", disabled: true }, "Payment done"),
        h("button", { class: "big ghost narrow", "data-act": "again" }, "Back"))),
    h("div", { class: "bar", "data-s": "sure" },
      h("div", { class: "sub center" }, `Confirm only if the money actually left your account for ${p.who}.`),
      h("div", { class: "two" },
        h("button", { class: "big green", "data-act": "confirm" }, `Yes, I paid ${T$}`),
        h("button", { class: "big ghost narrow", "data-act": "again" }, "Not yet"))),
    h("div", { class: "bar", "data-s": "cash" },
      h("div", { class: "sub center" }, `Hand ${T$} to ${p.who}, then confirm.`),
      h("div", { class: "two" },
        h("button", { class: "big green", "data-act": "confirm" }, `Handed over ${T$}`),
        h("button", { class: "big ghost narrow", "data-act": "again" }, "Back"))),
    h("div", { class: "bar", "data-s": "done" }, h("button", { class: "big", "data-act": "pclose" }, "Done")),
  ]);
}

/* 7.12.0 — the transfer used to pay for its own plumbing after the code was typed: fetch the ICE config, allocate a
   TURN relay, then connect. All of it is knowable minutes earlier, so it happens when the app opens and the student
   waits for none of it. The throwaway connection is closed as soon as the relay answers; what it leaves behind is a
   warm credential, a warm network path and a browser that already knows where the relay is. */
let iceWarm = false;
async function warmIce() {
  if (iceWarm || !("RTCPeerConnection" in window)) return;
  iceWarm = true;
  try {
    const servers = await ice();                       // also fills the 5-minute sessionStorage copy
    const pc = new RTCPeerConnection({ iceServers: servers });
    pc.createDataChannel("warm");
    let done = false;
    const stop = () => { if (done) return; done = true; try { pc.close() } catch (_) { } };
    const t = setTimeout(stop, 4000);                  // a relay that has not gathered by now is not coming
    pc.onicecandidate = ev => {
      if (!ev.candidate) { clearTimeout(t); stop(); return }
      if (/typ relay/.test(ev.candidate.candidate || "")) { clearTimeout(t); setTimeout(stop, 900) }
    };
    await pc.setLocalDescription(await pc.createOffer()).catch(() => stop());
  } catch (_) { }
}

/* ---------- WebRTC: runner phone -> shop PC ---------- */
async function startSender(files) {
  const [servers, tk] = await Promise.all([ice(), api("/api/ws-ticket", { method: "POST" }).then(d => d?.ticket || "", () => "")]); let pc, dc = null, once = false;
  const b = Math.random().toString(36).slice(2, 8), acked = new Set(), resent = new Set(), queue = [], me$ = drop;
  const w = new WebSocket(WSB + `/ws/d?code=${drop.code}&role=phone&t=${encodeURIComponent(tk)}`); drop.ws = w;
  const bye = () => { try { pc?.close() } catch (_) { } try { w.close() } catch (_) { } };
  /* 7.12.0 — the peer connection and its offer are built BEFORE the socket is up, so ICE gathering and the TURN
     allocation overlap the socket handshake instead of following it. Candidates that arrive while the socket is
     still connecting are held and flushed on open; the offer is ready to send the instant the PC says hello. */
  const early = [];
  const send = m => { const s = JSON.stringify(m); if (w.readyState === 1) { try { w.send(s) } catch (_) { } } else early.push(s) };
  // one pump sends everything, so a resend can never interleave with a file that is mid-flight
  let pumping = false;
  async function pump() {
    if (pumping) return; pumping = true;
    try {
      while (queue.length && dc?.readyState === "open") {
        const i = queue.shift(), { j, buf } = files[i], CH = Math.min(pc?.sctp?.maxMessageSize || 65536, 262144);
        dc.bufferedAmountLowThreshold = 1 << 20;
        dc.send(JSON.stringify({ t: "meta", b, i, n: files.length, name: j.file, size: buf.byteLength, pages: j.pages, colour: j.colour, two: j.two, copies: T(j), note: j.note, owner: nm(j.owner) }));
        for (let o = 0; o < buf.byteLength; o += CH) { if (dc.bufferedAmount > 4 << 20) await new Promise(r => dc.onbufferedamountlow = r); dc.send(buf.slice(o, o + CH)); if (o % (CH * 32) === 0) setSt(`Sending ${i + 1}/${files.length} \u00b7 ${Math.round(o / buf.byteLength * 100)}%`) }
        dc.send(JSON.stringify({ t: "end", b, i }));
      }
      if (dc?.readyState === "open") { dc.send(JSON.stringify({ t: "done" })); setSt(acked.size >= files.length ? "Sent \u2713 \u00b7 tap Job done after printing" : "Sent \u00b7 waiting for the PC to confirm\u2026") }
    } catch (_) { setSt("Sending stopped \u00b7 send again") } finally { pumping = false } // reset on every exit
  }
  function wire() {
    if (pc) try { pc.close() } catch (_) { }
    pc = new RTCPeerConnection({ iceServers: servers }); dc = pc.createDataChannel("f"); dc.binaryType = "arraybuffer"; // bidirectional: acks and resends come back on it
    pc.onicecandidate = ev => ev.candidate && send({ t: "ice", c: ev.candidate });
    pc.onconnectionstatechange = () => { if (pc.connectionState === "failed" && drop === me$) { setSt("Connection blocked \u00b7 switch to mobile data, then Send to PC again") } };
    dc.onopen = () => { files.forEach((_, i) => queue.push(i)); pump() };
    dc.onmessage = x => {
      let d; try { d = JSON.parse(x.data) } catch { return }
      if (d.b && d.b !== b) return;
      if (d.t === "ack" && d.ok) { acked.add(d.i); if (acked.size >= files.length) { setSt("Sent \u2713 \u00b7 tap Job done after printing"); setTimeout(bye, 1500) } } // the PC has it all: free the room
      else if (d.t === "resend" && !resent.has(d.i) && files[d.i]) { resent.add(d.i); queue.push(d.i); setSt(`PC asked for file ${d.i + 1} again`); pump() } // once per file, never a loop
    };
  }
  w.onerror = () => { if (!once) { once = true; setSt("Couldn\u2019t join the PC \u00b7 check the code on its screen") } };
  w.onopen = () => { setSt("Waiting for the PC\u2026"); early.splice(0).forEach(s2 => { try { w.send(s2) } catch (_) { } }) };
  // built and offered before the socket, flushed on open: the only thing left to wait for is the PC's answer
  wire();
  const offer = await pc.createOffer().catch(() => null);
  if (offer) await pc.setLocalDescription(offer).catch(() => { });
  w.onmessage = async e => {
    const m = JSON.parse(e.data);
    if (m.t === "peer") { setSt("PC found \u00b7 connecting\u2026"); if (pc.localDescription) send({ t: "sdp", d: pc.localDescription }) }
    else if (m.t === "sdp" && pc) await pc.setRemoteDescription(m.d);
    else if (m.t === "ice" && pc) try { await pc.addIceCandidate(m.c) } catch (_) { }
    else if (m.t === "left" && acked.size < files.length) setSt("PC disconnected");
  };
}

/* ---------- actions ---------- */
const post = (id, a, json = {}) => api(`/api/jobs/${id}/${a}`, { method: "POST", json });
const getFile = async id => net.raw("/api/jobs/" + id + "/file");
document.addEventListener("click", async e => {
  const t = e.target.closest("[data-act]"); if (!t) return;
  const a = t.dataset.act, id = t.dataset.id, j = jobs.find(x => x.id === id);
  if (a === "close") return close();
  if (a === "pvclose") return pvEl.close();
  if (a === "pv") return previewJob(id);
  if (a === "pvretry") { pvCache.delete(id); return previewJob(id); }   // a stale blob must not answer the retry
  if (a === "resend") {
    // everything the last attempt left behind goes: the socket, the claimed code, the file list it sent
    if (drop?.ws) { try { drop.ws.close() } catch (_) { } }
    drop = null; pairC = null;
    await refresh();          // a print taken since the last send must be in this one
    sync();
    return pairSheet();
  }
  if (a === "seen") return seenSheet(id);
  if (a === "dl") return saveJob(id);
  if (a === "edit1") {
    const j = jobs.find(x => x.id === id); if (!j) return;
    // the slider opens on the stop nearest the print's own deadline; due0 remembers it, so a deadline nobody moved is not sent
    const hrs = (j.due - Date.now()) / 36e5, due0 = DUE_STOPS.reduce((b, v) => Math.abs(v - hrs) < Math.abs(b - hrs) ? v : b);
    draft = { editId: id, file: j.file, fileObj: null, pages: j.pages, due: due0, due0, colour: !!j.colour, two: !!j.two, size: j.size || null, copies: j.copies, note: j.note || "", busy: false, counting: false, run: "", batch: j.batch ?? null, vis: j.vis ?? null };
    close(); return addSheet();
  }
  if (a === "sel1") return selStart(id);
  if (a === "selx") return selOff();
  if (a === "seldl") return saveSel();
  if (a === "selrun") return runSel();
  if (a === "pick") return $("#fi")?.click();
  if (a === "pvdraft") return draft?.fileObj ? previewFile(draft.fileObj, draft.pages) : null;
  if (a === "rename") return renameSheet();
  if (a === "renamesave") {
    const v = ($("#rn")?.value || "").trim().slice(0, 50);
    if (!v) return toast("Give the file a name");
    // a title without its extension would lose the preview: the reader picks the drawer from the name
    const ext = (String(draft.file).match(/\.[a-z0-9]{1,6}$/i) || [""])[0];
    draft.file = !ext || /\.[a-z0-9]{1,6}$/i.test(v) ? v : (v + ext).slice(0, 60);
    close(); return addSheet();
  }
  if (a === "reload") {
    if (t.dataset.busy) return;   // one tap, one reload: a second tap used to queue a second location.reload()
    t.dataset.busy = "1";
    t.classList.add("spin");
    // check for a new release first (the shell is cache-first now), but never let a dead line hold the tap
    const reg = navigator.serviceWorker?.getRegistration().then(r => r && r.update()).catch(() => { });
    const t0 = Date.now();
    // 7.12.0 — one motion instead of a vanish. The ring turns, the check gets its 2.5 s, a 260 ms floor keeps a fast
    // check from reading as a blink, then the page fades for 130 ms so the reload lands on a fresh paint rather
    // than cutting mid-rotation.
    return void Promise.race([reg, new Promise(r => setTimeout(r, 2500))])
      .then(() => new Promise(r => setTimeout(r, Math.max(0, 260 - (Date.now() - t0)))))
      .finally(() => { document.documentElement.classList.add("pl-refresh"); setTimeout(() => location.reload(), 130) });
  }
  if (a === "theme") {
    const r = document.documentElement;
    r.dataset.theme = getComputedStyle(r).colorScheme === "dark" ? "light" : "dark";
    try { localStorage.setItem("pl-t", r.dataset.theme) } catch (_) { }
    tint(); themeName(); glassRefresh(); return;
  }
  if (a === "wall") return setWall(t.dataset.v);
  if (a === "walldel") return delOwnWall(t.dataset.id);
  // 6.2.4 — Light / Dark are explicit now, not a toggle that flips whatever is showing
  if (a === "themev") {
    const r = document.documentElement, v = t.dataset.v;
    r.dataset.theme = v;
    if (v === "light") r.classList.remove("amoled");
    try { localStorage.setItem("pl-t", v) } catch (_) { }
    tint(); themeName(); glassRefresh(); renderAppearance(); return;
  }
  if (a === "glass") return glassSet(t.getAttribute("aria-checked") !== "true");
  if (a === "lite") return setLite(t.getAttribute("aria-checked") !== "true");
  if (a === "hr") return setHr(t.getAttribute("aria-checked") !== "true");   // 7.35.0 — the card is always offered, so the switch always acts
  if (a === "tour") return tour(true, true);   // forced: this device has already seen it, and asked again
  if (a === "guide") return guide();           // the app tour: the two flows, on the real screens
  if (a === "amoled") { document.documentElement.classList.toggle("amoled", !!t.dataset.v); try { t.dataset.v ? localStorage.setItem("pl-amoled", "1") : localStorage.removeItem("pl-amoled") } catch (_) { } tint(); renderProfile(); renderAppearance(); return }
  if (a === "seed") { document.documentElement.style.setProperty("--seed", t.dataset.v); try { localStorage.setItem("pl-seed", t.dataset.v) } catch (_) { } tint(); renderProfile(); renderAppearance(); return }
  if (a === "otp" || a === "otp2") {
    const em = a === "otp" ? $("#em").value.trim().toLowerCase() : t.dataset.email;
    if (!/^[a-z0-9._-]+@student\.sfit\.ac\.in$/.test(em)) return toast("Use your @student.sfit.ac.in email");
    t.disabled = true;
    const d = await run(() => api("/api/otp", { method: "POST", json: { email: em } }));
    t.disabled = false; if (!d) return;
    if (d.dev_code) toast("Dev code: " + d.dev_code);
    return a === "otp" ? authCode(em) : toast("Code sent again");
  }
  if (a === "reemail") return authEmail();
  if (a === "retry") return start();
  if (a === "verify") {
    const d = await run(() => api("/api/verify", { method: "POST", json: { email: t.dataset.email, code: $("#oc").value.trim() } }));
    if (!d) return;
    token = d.token; try { localStorage.setItem("pl-token", token) } catch (_) { }
    cfg = cfg || await api("/api/config"); setLimits(cfg.limits); me = d.me;
    if (d.needsProfile) { pf = { name: me.name || "", upi: me.upi || "", branch: me.branch, yr: me.yr, sec: me.sec }; return authProfile() }
    return run(boot);
  }
  if (a === "pf") { pf.name = $("#pn").value; pf.upi = $("#pu").value; pf[t.dataset.k] = t.dataset.v; return authProfile() }
  if (a === "saveprof") {
    const d = await run(() => api("/api/profile", { method: "PUT", json: { name: $("#pn").value, upi: $("#pu").value, roll: $("#pr")?.value || "", branch: pf.branch, yr: pf.yr, sec: pf.sec } }));
    return d ? run(boot) : null;
  }
  if (a === "me") return setPage("profile");
  if (a === "appearance") return setPage("appearance");
  if (a === "ledger") return setPage("ledger");
  if (a === "ledback") return void (popLayer("sub") || setPage("profile"));
  if (a === "ledtab") { led.tab = t.dataset.v; return renderLedger() }
  if (a === "ledopen") return ledPerson(t.dataset.id, t.dataset.on === "1", t.dataset.claim === "1");
  if (a === "appback") return void (popLayer("sub") || setPage("profile"));
  if (a === "pushtgl") {
    const was = pushNow() === "on";
    t.disabled = true;
    const ok = was ? await pushOff() : await askPush();
    profD = null; await renderProfile();          // re-read, so the switch shows the state the browser reports
    return toast(ok ? (was ? "Notifications off" : "Notifications on") : (was ? "Couldn\u2019t turn them off" : "Notifications were not allowed"));
  }
  if (a === "board") return openBoard();
  if (a === "logout") return logout();
  if (a === "nav") return setPage(t.dataset.p);
  if (a === "cart") { if (!shopMod) return; if (!cartReady) { cartMod = shopMod.mountCart(cartEl, { onBack: hideCart }); cartReady = true } return showCart() }
  if (a === "sendorder") return orderSheet();
  if (a === "sendorder2") {
    const m = shopMod; if (!m) return;
    if (t.disabled) return;          // a slow network must not post the cart twice
    t.disabled = true;
    const cart = m.getCart(), fd = new FormData();
    fd.append("meta", JSON.stringify({ kind: "order", items: cart.map(i => ({ id: i.id, qty: i.qty })), dueH: 4 }));
    // the row lands in the feed on the tap, in the same shape and at the same price the cart is showing, so
    // nothing jumps when the server's copy arrives with the real id
    const tmp = "tmp" + Date.now(), amt = cart.reduce((s, i) => s + i.price * i.qty, 0);
    close();
    const d = await opt(() => {
      jobs = [{ id: tmp, owner: me.id, file: "Shop order", pages: 1, due: Date.now() + 4 * 36e5, colour: false, two: false, copies: 1, note: "", status: "open", runner: null, sent: false, wants: {}, amt, hasfile: false, pays: {}, done: {}, lease: null, run: null, created: Date.now() }, ...jobs];
    }, () => api("/api/jobs", { method: "POST", body: fd }), "Couldn’t send the order");
    t.disabled = false;
    if (!d) return;                 // the cart is still there, so the tap can be repeated
    jobs = jobs.map(j => j.id === tmp ? { ...j, id: d.id, amt: d.amt } : j);
    m.clear(); sync(); askPush(); return toast(`Sent to the group \u00b7 Rs ${d.amt}`);
  }
  if (a === "sample") {
    const f = new File([new Blob(["%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n"], { type: "application/pdf" })],
      "Practice notes.pdf", { type: "application/pdf" });
    try { await startDraft(f) } catch (_) { toast("Couldn\u2019t open the practice file") }
    return;
  }
  if (a === "hv") {
    const v = !hvOn();
    setHv(v);
    if (v) buzz([20, 60, 40]);   // two beats: turning it on should be felt, and this is also the "does it work" check
    return renderAppearance();
  }
  if (a === "add") { buzz(25); dueWas = -1; draft = { file: "", fileObj: null, pages: 1, due: 4, colour: false, two: true, copies: 1, note: "", busy: false, counting: false, run: "", batch: null, vis: null }; return addSheet() }
  /* 7.36.0 — print it again. The row already holds the file and the settings it went out with, so this fills the
     sheet instead of opening the picker: the person taps once more, on Send, and the only thing left to decide is
     when they need it. */
  if (a === "again") {
    const r = again[+t.dataset.i];
    if (!r) return;
    buzz(15);
    draft = { ...draft, file: r.name, fileObj: new File([r.file], r.name, { type: r.file.type || "" }),
      pages: r.pages, colour: !!r.colour, two: !!r.two, copies: r.copies, size: r.size || null,
      note: r.note || "", counting: false, busy: false };
    return addSheet();
  }
  if (a === "againclear") { again = await forgetAll(); return addSheet() }
  if (a === "run" || a === "more") {
    buzz(15);
    if (a === "run" && myRun().length) return showRun()
    picks.clear(); return pickSheet();
  }
  if (a === "back") return hideRun();
  if (a === "runset") { draft.note = $("#nt").value; draft.run = t.dataset.v; return addSheet() }
  if (a === "runnew") return runNewSheet();
  if (a === "vis") {
    draft.note = $("#nt").value;
    // "only me" is its own axis, not a batch: a private print has no batch and rides no run
    if (t.dataset.self) { draft.vis = "self"; draft.batch = null; draft.run = "" }
    else { draft.vis = null; draft.batch = t.dataset.v === "" ? null : +t.dataset.v }
    return addSheet();
  }
  if (a === "pincycle") {
    const open = openRuns(), i = open.findIndex(r => r.id === pinId);
    if (open.length < 2) return;
    pinId = open[(i + 1) % open.length].id; syncPin();
    const tx = $("#pin .ptx"); if (tx) { tx.classList.remove("swap"); void tx.offsetWidth; tx.classList.add("swap"); tx.addEventListener("animationend", () => tx.classList.remove("swap"), { once: true }) }
    return;
  }
  if (a === "profback") return setPage("chat");
  if (a === "cf") { cf[t.dataset.k] = t.dataset.k === "batch" ? +t.dataset.v : t.dataset.v; return changeSheet() }
  if (a === "pfp") return $("#pfpi")?.click();
  if (a === "hideask") return hideAsk(t.dataset.id);
  if (a === "hidego") {
    const id = t.dataset.id;
    close();
    // optimistic: the row leaves this window now, and the server keeps it out of the next state too
    const d = await opt(() => { jobs = jobs.filter(x => x.id !== id); sync() }, () => api("/api/hide", { method: "POST", json: { id } }), "Couldn’t delete it");
    if (d) toast("Deleted from your chat");
    return;
  }
  if (a === "savebatch") {
    const batch = cf.batch;
    // 6.7.2 — the reply carries the new lock, so the button leaves on the same paint the toast does. profD.batchAt
    // used to be filled only by a GET, so a save left a live Save button on a batch the server would refuse a
    // second change to. The offline path stamps the same 30 days locally, and opt() puts it back on a refusal.
    const d = await opt(() => { me = { ...me, batch }; profD = { ...(profD || {}), batchAt: Date.now() + SELF_GAP }; renderProfile() }, () => api("/api/profile", { method: "PUT", json: { ...me, batch } }), "Couldn’t save the batch");
    if (!d) return;
    me = d.me;
    profD = { ...(profD || {}), batchAt: d.batchAt ?? (Date.now() + SELF_GAP), nameAt: d.nameAt ?? profD?.nameAt ?? 0 };
    toast("Batch saved"); return renderProfile();
  }
  if (a === "saveprofile") {
    const name = $("#pfn").value.trim(), upi = $("#pfu").value.trim(), roll = ($("#pfr")?.value || "").trim();
    const d = await opt(() => { me = { ...me, name, upi, roll: me.roll || roll }; renderProfile() }, () => api("/api/profile", { method: "PUT", json: { ...me, name, upi, roll } }), "Couldn’t save");
    if (!d) return;
    me = d.me; toast("Saved"); return renderProfile();
  }
  if (a === "runpost") {
    const note = ($("#rn")?.value || "").trim();
    const dv = $("#rd")?.value, tv = $("#rt")?.value;
    const starts = dv && tv ? +new Date(dv + "T" + tv + "+05:30") : 0;   // the picker shows IST, so it means IST
    // say it under the picker, in the picker's own words, before the server has to
    const bad = !(starts > Date.now() + RUN_MIN) ? "That is less than 5 minutes away."
      : !(starts < Date.now() + RUN_MAX) ? "That is more than 24 hours away. A run leaves within a day."
        : "";
    const err = $("#rerr");
    if (err) { err.textContent = bad; err.hidden = !bad }
    if (bad) return;
    // the pin shows on the tap under a temporary id and takes the real one from the reply
    const tmp = "tmp" + Date.now();
    close();
    const d = await opt(() => { runs = [...runs, { id: tmp, runner: me.id, starts, note, n: 0, sum: 0 }] }, () => api("/api/runs", { method: "POST", json: { starts, note } }), "Couldn’t announce the run");
    if (!d) return runNewSheet();                       // refused: the picker comes back, not an empty screen
    runs = runs.map(r => r.id === tmp ? { ...r, id: d.id } : r); pinId = d.id; syncPin();
    return toast("Run announced \u00b7 others can join until you start");
  }
  if (a === "runjoin") {
    if (!runs.some(r => r.id === id)) return toast("That run is gone");
    draft = { file: "", fileObj: null, pages: 1, due: 4, colour: false, two: true, copies: 1, note: "", busy: false, counting: false, run: id, batch: null, vis: null };
    return addSheet();
  }
  if (a === "runstart") {
    const mine = jobs.filter(j => j.run === id && j.status === "open").map(j => j.id);
    const d = await opt(() => { runs = runs.map(r => r.id === id ? { ...r, status: "done" } : r); mine.forEach(i => localAct(i, "take")) }, () => api(`/api/runs/${id}/start`, { method: "POST" }), "Couldn’t start the run");
    if (!d) return;
    if (d.failed?.length) await refresh();
    toast(d.failed?.length ? `${d.done.length} taken · ${d.failed.length} skipped` : `Run started · ${d.done.length} file${d.done.length === 1 ? "" : "s"}`);
    if (myRun().length) showRun();
    return;
  }
  if (a === "runcancel") {
    // two taps: the first arms the button for 3 s, the second cancels. One stray tap must not kill an announcement.
    if (!(armed.id === id && Date.now() - armed.t < 3000)) { armed = { id, t: Date.now() }; syncPin(); setTimeout(syncPin, 3050); return }
    armed = { id: "", t: 0 };
    const d = await opt(() => { runs = runs.map(r => r.id === id ? { ...r, status: "done" } : r); jobs.forEach(j => { if (j.run === id) j.run = null }) }, () => api(`/api/runs/${id}/cancel`, { method: "POST" }), "Couldn’t cancel the run");
    return d ? toast("Run cancelled \u00b7 prints stay in the group") : null;
  }
  if (a === "paper") { draft.note = $("#nt").value; draft.paperOpen = !draft.paperOpen; return addSheet() }
  if (a === "paperset") { draft.note = $("#nt").value; draft.size = t.dataset.v === "A3" ? "A3" : null; draft.paperOpen = false; return addSheet() }
  if (a === "set") { draft.note = $("#nt").value; const v = t.dataset.v; draft[t.dataset.k] = t.dataset.k === "due" ? +v : v === "true"; return addSheet() }
  if (/^d[cp][+-]$/.test(a)) { buzz(15); draft.note = $("#nt").value; const k = a[1] === "c" ? "copies" : "pages"; draft[k] = clamp(draft[k] + (a[2] === "+" ? 1 : -1), 1, k === "copies" ? L.maxCopies : L.maxPages); return addSheet() }
  if (a === "send") {
    const ed = draft.editId, mine = draft;
    mine.note = $("#nt").value.trim();
    const fd = new FormData();
    // a run and a batch are not part of an edit: the print already sits where it sits
    fd.append("meta", JSON.stringify({ file: mine.file, pages: mine.pages, ...(ed && mine.due === mine.due0 ? {} : { dueH: mine.due }), colour: mine.colour, two: mine.two, size: mine.size || "", copies: mine.copies, note: mine.note, ...(ed ? {} : { run: mine.vis === "self" ? "" : (mine.run || ""), batch: mine.vis === "self" ? "" : (mine.batch ?? ""), vis: mine.vis || "" }) }));
    if (mine.fileObj) fd.append("file", mine.fileObj);
    // an edit moves the card first and puts it back if the server refuses, like every other tap in the app
    if (ed) {
      mine.busy = true; addSheet();
      const d = await opt(() => {
        const j = jobs.find(x => x.id === ed);
        if (j) { j.file = mine.file; j.pages = mine.pages; j.copies = mine.copies; j.colour = mine.colour; j.two = mine.two; j.note = mine.note; j.edited = Date.now() }
      }, () => api("/api/jobs/" + ed, { method: "PATCH", body: fd }), "Couldn\u2019t save the edit");
      if (!d) { mine.busy = false; return addSheet() }
      pvCache.delete(ed);      // the bytes under this id just changed: the cached blob is the old file
      close(); await refresh(); toast("Print updated");
      return;
    }
    // a new print: the sheet goes and the block lands in the chat on the tap, not on the reply
    const u = upStart(mine);
    draft = null; close();
    try {
      const d = await sendFile(fd, p => upProgress(u, p), (n, ms) => upWait(u, n, ms));
      upDone(u, d.id);
      absorb(d.job);            // the card is the row the reply carried, not a guess about the next state
      // 7.36.0 — keep the file on this phone, so this document can go again in one tap. Best-effort: a phone with no
      // storage still posted the print, and a failure here must not read as a failure of the post.
      if (mine.fileObj) remember({ file: mine.fileObj, name: mine.file, pages: mine.pages, colour: mine.colour, two: mine.two, copies: mine.copies, size: mine.size, note: mine.note })
        .then(r => { if (r.length) again = r });
      await refresh();
      // the first thing they will want to hear about is this print being accepted: ask now, from a tap they made
      if (pushNow() === "ask") askPush();
    } catch (e) {
      upFail(u);
      // the file is still in the sheet: a refusal must not cost the person the upload they just made, and the
      // sheet is where the next try starts — it kept the File, so Send is the retry
      if (draft === null) { draft = mine; mine.busy = false; addSheet() }
      toast((e.message || "Couldn\u2019t post that print") + (e.tries > 1 ? " \u00b7 " + e.tries + " tries" : ""));
    }
    return;
  }
  if (a === "bigback") {
    // the refusal borrowed the sheet: Cancel puts the print back exactly where it was
    bigF = null; close(); if (draft) addSheet();
    return;
  }
  if (a === "compress") {
    // the refusal's way out: the tool for what the file actually is — a PDF is re-saved, a photo is redrawn smaller
    const f = bigF; bigF = null; close();
    if (!f) return;
    toolSeed = { tool: /pdf$/i.test(f.name) ? "squeeze" : "shrink", file: f };
    setPage("tools");
    if (toolsReady && toolsSeed) { toolsSeed(); toolSeed = null }
    return;
  }
  if (a === "take") {
    const ids = [...picks]; close();
    // the queue empties on the tap: those prints are yours now, and come back if the server refuses one
    const d = await opt(() => ids.forEach(i => localAct(i, "take")), () => api("/api/jobs/batch", { method: "POST", json: { act: "take", ids } }), "Couldn’t take");
    if (!d) return;
    if (d.failed?.length) { await refresh(); toast(`${d.failed.length} job${d.failed.length === 1 ? "" : "s"} already gone`) }
    if (myRun().length) showRun();
    return;
  }
  if (a === "take1") {
    const d = await opt(() => localAct(id, "take"), () => api("/api/jobs/batch", { method: "POST", json: { act: "take", ids: [id] } }), "Couldn’t take");
    if (!d) return;
    if (d.failed?.length) { await refresh(); return toast(d.failed[0].error) }
    if (myRun().length) showRun();
    return;
  }
  // 8.1.1 — there is no bare "send all" action any more: the only way into /api/shop/run is the shop's bill, because
  // sending to the counter is prepaid. A button that posted the run without the payment was the cash path by another
  // name, and it is gone.
  if (a === "runshop") return runShop();
  if (a === "toshop") {
    const j = jobs.find(x => x.id === id); if (!j) return;
    let info;
    try { info = await api("/api/shop/info") } catch (e) { return toast(e.message || "Couldn\u2019t reach the shop") }
    if (!info || !info.upi) return toast("No shop UPI is set up yet");
    pay = { kind: "shop", id, who: info.name || "Xerox", upi: info.upi, b: { total: billed(j) }, amtx: String(billed(j)), tn: "PrintLoop " + String(j.file || "").slice(0, 24) };
    return shop.start(id);
  }
  if (a === "shoppay") {
    // the phone is about to leave this page for a UPI app, and Android may kill the tab while it is away. The
    // record is what brings the question back — not a flag in memory, which is exactly what a kill takes.
    shop.remember();
    return;   // the anchor's own href opens the app
  }
  if (a === "shopyes") { if (t.disabled) return; t.disabled = true; await shop.send(id); t.disabled = false; return }
  if (a === "shopno") return shop.notYet();
  if (a === "shophere") return void shop.here(id);
  // 8.1.3 — "No" on "Files handed over to you?": the paper never reached the runner, so the order goes back to "on the
  // counter" — which is where the desk board shows it again — and the counter is told to sort it out.
  if (a === "shophelp") {
    const ids = myRun().filter(j => j.shop === "collected" || j.shop === "collecting").map(j => j.id);
    if (!ids.length) return toast("Nothing to ask the counter about");
    if (t.disabled) return; t.disabled = true;
    const d = await opt(() => ids.forEach(i => { const j = jobs.find(x => x.id === i); if (j) j.shop = "printed" }), () => api("/api/shop/help", { method: "POST", json: { ids } }), "Couldn\u2019t reach the counter");
    t.disabled = false;
    return d ? toast("The counter has been told \u00b7 your files are still there") : null;
  }
  if (a === "share") {
    // a live pairing is only reusable when it already covers the whole run. A job taken after sending was
    // never sent, and finishing the run still marks every taken job printed — so send again instead.
    if (codeCovers(myRun())) return sendSheet();
    if (pairC && pairC.exp - Date.now() > 70000) return sendTo(pairC.code); // same PC, same runner: no second scan
    return pairSheet();
  }
  if (a === "pairscan") return scanSheet();
  if (a === "shoppick") return shopPick();
  if (a === "pairtype") return typeSheet();
  if (a === "pairgo") { const c = ($("#pcc")?.value || "").replace(/\D/g, ""); return /^\d{6}$/.test(c) ? sendTo(c) : typeSheet("Enter the 6 digits shown on the PC") }
  if (a === "cancelask") {
    // the button is disabled once the shop has printed, but a stale render or a keyboard path can still get here
    if (shopLocked(myRun())) return toast("The shop has printed these. Collect them and finish the run.");
    return open([
      h("h2", null, "Cancel this run?"), h("div", { class: "sub" }, "Jobs go back to the group feed. Owners are told."),
      h("div", { class: "two", style: "margin-top:16px" }, h("button", { class: "big ghost", "data-act": "close" }, "Keep run"), h("button", { class: "big", style: "background:var(--urgent);color:#fff", "data-act": "cancel" }, "Cancel run"))]);
  }
  if (a === "cancel") {
    const ids = myRun().map(x => x.id);
    close(); hideRun();
    await opt(() => ids.forEach(i => localAct(i, "release")), () => api("/api/jobs/batch", { method: "POST", json: { act: "release", ids } }), "Couldn’t cancel");
    if (drop?.ws) drop.ws.close(); drop = null;
    return;
  }
  if (a === "pay") return openPay(id);
  if (a === "pclose") return hidePay();
  if (a === "upi") {
    const p = pay; p.mode = "upi"; p.left = false;
    payStep("upi");
    const k = $("#ok"); if (k) k.disabled = true;
    clearTimeout(p.t);
    p.t = setTimeout(() => {
      if (matchMedia("(pointer:coarse)").matches) { const m = $("#okh"); if (m) m.textContent = "No UPI app opened? Tap Back and pay cash." }
      else unlock();
    }, 8000);
    return;
  }
  if (a === "xpay") return xeroxSheet();
  if (a === "xclose") return closeSheet();
  if (a === "xupi") return closeSheet();
  // the amount field acts on whichever payment is on screen
  if (a === "amtreset") { const p = activePay(); if (!p) return; p.amtx = String(p.b.total); return rerenderPay() }
  if (a === "cash") { pay.mode = "cash"; return payStep("cash") }
  if (a === "sure") return payStep("sure");
  if (a === "again") { clearTimeout(pay.t); return payStep("pick") }
  if (a === "confirm") {
    const p = pay; if (!p || p.busy) return; p.busy = true; t.disabled = true;
    // money is the one thing the server decides: the button answers on the tap, the claim waits for the reply
    const was = t.textContent; t.textContent = "Confirming…"; t.setAttribute("aria-busy", "true");
    const d = await run(() => post(p.id, "paid", { mode: p.mode })); p.busy = false;
    t.textContent = was; t.removeAttribute("aria-busy");
    if (!d) {
      await refresh(); const k = jobs.find(x => x.id === p.id);
      if (!k || k.pays?.[me.id]) payEl.querySelector('[data-act="pclose"]')?.click(); else t.disabled = false;
      return;
    }
    if (pay === p) { clearTimeout(p.t); payStep("done"); renderPay() }   // the sheet may have been closed while the request was out
    return refresh();
  }
  if (a === "shoppc") { location.hash = "#shoppc"; return }
  if (a === "renew") { const d = await opt(() => { const j = jobs.find(x => x.id === id); if (j) j.lease = Date.now() + 24 * 36e5 }, () => post(id, "renew"), "Couldn’t renew"); return d ? toast("Renewed · due in 24h") : null }
  if (a === "wd") { const d = await opt(() => { jobs = jobs.filter(x => x.id !== id) }, () => api("/api/jobs/" + id, { method: "DELETE" }), "Couldn’t withdraw"); return d ? toast("Withdrawn") : null }
  if (j && /^m[c][+-]$|^w[c][+-]$/.test(a)) return bump(j, a.slice(0, 2), a[2] === "+" ? 1 : -1);
});
// slide-to-finish (accidental taps can't end a run); Enter/Space on the knob is the keyboard path
async function finishRun() {
  if (finishing) return;
  if (shopWaiting(myRun())) return toast("The counter still has your files");
  const ids = myRun().map(x => x.id);
  if (!ids.length) return;
  finishing = true; syncRun();                       // the bar says "Finishing" on the tap, not on the reply
  // the prints leave the run on the tap: the batch reply only decides which of them really landed
  const p = opt(() => ids.forEach(x => localAct(x, "printed")), () => api("/api/jobs/batch", { method: "POST", json: { act: "printed", ids } }), "Couldn’t finish the job");
  if (!myRun().length) hideRun();
  const d = await p;
  if (drop?.ws) { drop.ws.close(); drop = null }
  finishing = false;
  if (!d) { if (myRun().length) showRun(); sync(); return } // the refusal said why, and put the run back
  sync();
  if (d.failed?.length) toast(`${d.done.length} finished · ${d.failed.length} already gone`);
  else toast("Job done · classmates notified");
}
document.addEventListener("pointerdown", e => {
  const k = e.target.closest?.("#kn"); if (!k || finishing) return;
  if (e.pointerType === "mouse" && e.button !== 0) return;
  const sl = k.closest(".slide"); if (!sl) return;
  slideClear();   // a second finger, or a drag the app never saw end, is not carried into this one
  sd = { x: e.clientX, pid: e.pointerId, k, sl, d: 0, hit: false, w: sl.clientWidth, max: Math.max(0, sl.clientWidth - k.offsetWidth - 8) };
  // the fill starts under the knob, so a drag that starts at home shows no seam between them
  sl.style.setProperty("--p", String(clamp(52 / Math.max(1, sd.w), 0, 1)));
  try { k.setPointerCapture(e.pointerId) } catch (_) { }   // a pointer already up must not throw us out of the drag
  k.classList.add("drag"); sl.classList.add("drag");
});
// one style write per frame, not one per pointer event
// 6.7.2 — the move and the lift belong to the pointer that started the drag, and to no other: a second finger
// used to drive a drag its own pointerdown had replaced
const slideMine = e => !!sd && (e.pointerId === undefined || e.pointerId === sd.pid);
document.addEventListener("pointermove", e => {
  if (!slideMine(e)) return;
  sd.d = clamp(e.clientX - sd.x, 0, sd.max);
  const p = clamp((sd.d + 52) / Math.max(1, sd.w), 0, 1);
  // the bar lands before the finger lifts: a 6 ms tick is the whole of the feedback, and it fires once
  const hit = sd.d >= sd.max * .9;
  if (hit !== sd.hit) { sd.hit = hit; if (hit) buzz(15) }
  if (!slideRaf) slideRaf = requestAnimationFrame(() => {
    slideRaf = 0; if (!sd) return;
    sd.k.style.transform = `translateX(${sd.d}px)`;
    sd.sl.style.setProperty("--p", String(p));
  });
});
const slideEnd = e => {
  if (!slideMine(e)) return;
  const s = sd, d = s.d, max = s.max;
  slideClear();
  if (d >= max * .9) { s.k.style.transform = `translateX(${max}px)`; s.sl.style.setProperty("--p", "1"); finishRun() }
  // short of the end it goes back on its own spring, and the fill drains with it
  else { s.k.style.transform = ""; s.sl.style.setProperty("--p", "0") }
};
document.addEventListener("pointerup", slideEnd);
document.addEventListener("pointercancel", slideEnd);
// the capture can go with no pointerup at all: the knob is replaced under the finger, or the browser hands the
// touch to a system gesture. That is the drag that used to leave the trail, so it is the one that must land here
// (the release inside slideClear() arrives after sd is already null, so it does not bounce back into this).
document.addEventListener("lostpointercapture", e => { if (sd && e.target === sd.k) slideClear() });
document.addEventListener("visibilitychange", () => { if (document.hidden) slideClear() });
window.addEventListener("blur", slideClear);
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && !sh.open && !pvEl.open && pay) payEl.querySelector('[data-act="pclose"]')?.click();
  if (e.target.id === "kn" && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); finishRun() }
  if (["board", "pick"].includes(e.target.dataset?.act) && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); e.target.click() }
});
/* 7.33.0 — the due picker is the opacity slider's control now, so it needs the opacity slider's gestures: pointer
   capture (a drag that leaves the track still moves the puck), arrow keys, Home and End. The stops are discrete, so
   the gesture layer's whole job is to turn a finger position into one of eight indices; everything that changes when
   the index changes lives in setDue, which the keyboard path shares. */
function setDue(i) {
  const n = DUE_STOPS.length - 1;
  i = Math.max(0, Math.min(n, i | 0));
  const h2 = DUE_STOPS[i], box = $("#duesld");
  draft.due = h2;
  if (!box) return;
  box.style.setProperty("--p", String(i / n));
  box.dataset.i = String(i);
  box.setAttribute("aria-valuenow", String(i));
  const out = $("#dueout");
  if (out) {
    out.textContent = h2 < 24 ? pl(h2, "hour") : pl(Math.round(h2 / 24), "day");
    // the number lifts for a moment on every stop: the only motion in the sheet that is not the puck
    out.style.transform = "scale(1.06)"; setTimeout(() => { out.style.transform = "" }, 120);
  }
  box.setAttribute("aria-valuetext", out ? out.textContent : String(h2));
  [...box.querySelectorAll(".sld-ticks i")].forEach((t, k) => { t.classList.toggle("past", k < i); t.classList.toggle("on", k === i) });
  // one tick per stop the puck reaches, not one at the end: eight sticky stops are eight detents
  if (i !== dueWas) { dueWas = i; buzz(15) }
}
(() => {
  const N = DUE_STOPS.length - 1, PAD = 11;   // PAD = half the puck, so the first and last stop sit inside the ends
  let id = null, el = null;
  const at = e => {
    const b = el.getBoundingClientRect();
    const p = (e.clientX - b.left - PAD) / Math.max(1, b.width - PAD * 2);
    setDue(Math.round(Math.max(0, Math.min(1, p)) * N));
  };
  document.addEventListener("pointerdown", e => {
    const s = e.target.closest?.("#duesld");
    if (!s || (e.pointerType === "mouse" && e.button !== 0)) return;
    el = s; id = e.pointerId; s.classList.add("drag");
    try { s.setPointerCapture(id) } catch (_) { }
    e.preventDefault(); at(e);
  }, { passive: false });
  document.addEventListener("pointermove", e => { if (id !== null && e.pointerId === id) at(e) }, { passive: true });
  const end = e => {
    if (id === null || (e && e.pointerId !== id)) return;
    try { el?.releasePointerCapture(id) } catch (_) { }
    el?.classList.remove("drag"); el = null; id = null;
  };
  ["pointerup", "pointercancel"].forEach(ev => document.addEventListener(ev, end, { passive: true }));
  document.addEventListener("keydown", e => {
    const s = e.target.closest?.("#duesld"); if (!s) return;
    const cur = +s.dataset.i || 0;
    const n = e.key === "ArrowLeft" || e.key === "ArrowDown" ? cur - 1
      : e.key === "ArrowRight" || e.key === "ArrowUp" ? cur + 1
        : e.key === "Home" ? 0 : e.key === "End" ? N : null;
    if (n === null) return;
    e.preventDefault(); setDue(n);
  });
})();

document.addEventListener("change", async e => {
  if (e.target.id === "shopf") return shopPicked(e.target.files);   // 7.35.0 — the Share page's picker
  if (e.target.id === "fi" && e.target.files[0]) {
    const f = e.target.files[0];
    if (tooBig(f)) return;
    draft.note = $("#nt")?.value ?? draft.note;
    draft.file = f.name; draft.fileObj = f; draft.pages = 1; draft.counting = /pdf$/i.test(f.name); addSheet();
    const d = draft, n = await countPages(f);
    if (draft === d && d.fileObj === f) { d.pages = n; d.counting = false; if (addOpen()) addSheet() }
  }
  if (e.target.id === "pfpi" && e.target.files[0]) {
    const f = e.target.files[0]; e.target.value = "";
    try {
      const d = await shrinkPfp(f);
      const r = await opt(() => { me = { ...me, pfpAt: Date.now() }; renderProfile() }, () => api("/api/pfp", { method: "POST", json: { pfp: d } }), "Couldn\u2019t save that picture");
      if (!r) return;
      me = { ...me, pfpAt: r.pfpAt || Date.now() }; renderProfile(); syncHead(); toast("Picture saved");
    } catch (_) { toast("Couldn\u2019t read that photo. Try a JPG or PNG.") }
  }
  if (e.target.id === "wfi" && e.target.files[0]) {
    const f = e.target.files[0]; e.target.value = "";
    addOwnWall(f);   // 6.2.4 — a list now, not one photo; the cap and the quota are handled there
  }
  if (e.target.dataset.act === "pk") { const i = e.target.dataset.id; e.target.checked ? picks.add(i) : picks.delete(i); pickSheet() }
});
// confirm unlocks only after the person really left for the UPI app and came back (a PC has no UPI app, so it unlocks after 8s there)
document.addEventListener("visibilitychange", () => {
  if (pay?.step === "upi") { if (document.hidden) pay.left = true; else if (pay.left) unlock() }
  if (!document.hidden && me) { kick(); shop.ask() }
});
/* ---------- shop PC <-> class feed: one tab, both alive, no reload ---------- */
async function toShop(on) {
  if (on && !pcMod) {
    try {
      pcMod = await import(vq("./shop.js"));
      pcMod.shopView({
        preview: (blob, name, pages) => previewFile(new File([blob], name, { type: blob.type }), pages),
        onFile: () => { if ($("#shoppc")?.hidden) { pcNew++; syncPcBtn(); toast(`Shop PC \u00b7 ${pcNew} new file${pcNew === 1 ? "" : "s"}`) } },
      });
    } catch (_) { pcMod = null; toast("Couldn\u2019t load the Shop PC. Check your connection.") }
    // 6.20.10 — a cold open at #shop returns before start(), so nothing else on this path ever set `painted`, and
    // reveal() will not take the boot screen down without it. The shop PC drew correctly behind a fixed, full-screen
    // #boot: the page had loaded and never opened. Whatever happened above, the boot screen comes down here.
    painted = true; reveal();
  }
  pcMod?.showShop(on);
  if (on) { pcNew = 0; syncPcBtn(); return }
  syncPcBtn();
  if (!me) start(); // first visit to the class side on this tab, or redraw sign-in with "Back to Shop PC"
}
const syncPcBtn = () => { const b = $("#pcbtn"); if (!b) return; b.hidden = !pcMod; b.textContent = pcNew ? `Shop PC \u00b7 ${pcNew}` : "Shop PC" };
addEventListener("hashchange", async () => {
  // 7.3.1 — #shop is the counter's desk now (desk.html), not the pairing receiver it used to be. The receiver is
  // still one hash over, at #shoppc: the runner flow hands a file to a shop PC through it, and removing the screen
  // would leave that flow with nothing to pair with. The concept moved; the old path still works.
  if (location.hash === "#shop") return location.replace("desk.html");
  if (location.hash === "#shoppc") return toShop(true);
  if (location.hash === "" && pcMod) return toShop(false);
  // 6.19.4 — this used to reload the whole app on a back gesture that landed on a hash-less entry, throwing away
  // the feed, the open draft and any upload in flight. Nothing needs reloading: the page is already the feed.
  const h = new URLSearchParams(location.hash.slice(1));
  if ((h.has("login") || h.has("autherr")) && !(await finishLogin(h))) start();
});
addEventListener("offline", () => { online = false; syncHead(); toast("You\u2019re offline") });
addEventListener("online", () => { online = true; toast("Back online"); kick(); if (!ws) connect() });
// a stale shell updates itself at the one moment it cannot lose anything: the app is hidden, nothing is typed,
// nothing is uploading and no sheet is open
document.addEventListener("visibilitychange", () => {
  if (document.hidden || !staleVer) return;
  if (Object.keys(pend).length || holding() || sh.open || pay || ups.size) return;
  location.reload();
});
setInterval(() => { if (me && !document.hidden && !sh.open && !pay && !live) refresh() }, 45000);   // the socket carries every change; this is the fallback
setInterval(() => { if (me && !document.hidden && live) refresh() }, 300000);   // and a slow reconciliation, so a dropped event cannot leave a stale feed
setInterval(() => { if (me && !document.hidden) { syncPin(); metaTick() } }, 15000); // the pill's countdown and its Start button follow the clock, not the next refresh
try { if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js", { type: "module", updateViaCache: "none" }).catch(() => { }) } catch (_) { } // private mode can throw here; never take the app down with it
// 8.1.4 — updateViaCache:"none" is the other half of the stuck-shell bug. A module worker's own imports are fetched
// through the HTTP cache by default (updateViaCache:"imports"), and the import that matters is version.js — the file
// that says which cache this release owns. A new sw.js that read an old version.js installed itself under the old
// cache name, precached into it, and left the shell cache-first on the previous build for ever.
// a notification tapped while the app is already open: the worker focuses this window and names the print.
// Nothing listened for that message until now, so the tap did nothing at all.
try { navigator.serviceWorker?.addEventListener("message", e => { const d = e.data || {}; if (d.t === "open" && d.id && jobs.some(j => j.id === d.id)) { setPage("chat"); menuSheet(d.id) } }) } catch (_) { }

(async () => {
  if (location.hash === "#shop") return location.replace("desk.html");
  if (location.hash === "#shoppc") return toShop(true);
  // signed in: draw the shape of the feed before asking the server anything. The saved copy replaces it a
  // moment later and the real answer after that, so the boot screen never covers a round trip.
  if (token) {
    painted = true; reveal();
    // 7.12.0 — the skeleton used to paint on the same frame as the shell, so a fast open flashed five grey cards for
    // one frame and then replaced them with the feed. It is a fallback now: 180 ms of grace, and if the state lands
    // first it never exists. The shell is already on screen, so there is nothing to stare at in the meantime.
    skelT = setTimeout(() => { if (!jobs.length) skeletonFeed() }, 180);
  }
  const h = new URLSearchParams(location.hash.slice(1));
  if ((h.has("login") || h.has("autherr")) && await finishLogin(h)) return;
  // back from connecting Google Drive (todo.js sent this tab there): wipe the hash, say how it went, reopen To-Do
  const dr = h.get("drive");
  if (dr) history.replaceState(null, "", location.pathname + location.search);
  await start();
  warmIce();        // a transfer later should not pay for the ICE config or a TURN allocation it could have had now
  shop.ask();   // a UPI trip that killed the tab: the question is waiting on the other side
  if (glassOn()) glassSet(true);   // the look was on from the last visit: bring its engine up now the feed exists
  if (dr && me) {
    toast(dr === "ok" ? "Google Drive connected. No device will ask again." : dr === "denied" ? "Google Drive wasn\u2019t connected" : dr === "wrongaccount" ? "Use the Google account you sign in to PrintLoop with" : "Couldn\u2019t connect Google Drive. Try again.");
    let tab = ""; try { tab = sessionStorage.getItem("pl-drive-back") || ""; sessionStorage.removeItem("pl-drive-back") } catch (_) { }
    await setPage("todo"); if (tab) todoMod?.show(tab, me.id);
  }
})();
