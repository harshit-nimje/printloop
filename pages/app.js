import { L, setLimits, API, WSB, clamp, T, cost, bill, payers, unit, due, bucket, ice, kind, left } from "./core.js";
import { h, mount, mountAll, list, fileIco } from "./ui.js";
if (/[?&]demo/.test(location.search)) await import("./demo.js"); // fake backend, see demo.js

const $ = s => document.querySelector(s);
const sh = $("#sheet"), pvEl = $("#pv"), feedEl = $("#feed"), runEl = $("#run"), toolsEl = $("#tools"), cartEl = $("#cart"), payEl = $("#pay"), authEl = $("#auth"), runPill = $("#runpill");
const BACK = h("svg", { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round" }, h("path", { d: "M15 5l-7 7 7 7" }));
const EYE = h("svg", { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round" }, h("path", { d: "M1.5 12S5 5.5 12 5.5 22.5 12 22.5 12 19 18.5 12 18.5 1.5 12 1.5 12z" }), h("circle", { cx: 12, cy: 12, r: 3 }));
const OPEN = h("svg", { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round" }, h("path", { d: "M14 4h6v6M20 4l-9 9M9 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-4" }));

let token = "", me = null, group = null, members = {}, jobs = [], cfg = null, ws = null, picks = new Set(), draft = null, pf = {}, flash = "", timer = 0, drop = null, seq = 0, applied = 0, rt = 0, pay = null, online = true, ctl = null, finishing = false, sd = null, slideRaf = 0, board = null, boardAt = 0, boardOpen = new Set(), boardSeq = 0;
const pend = {};
try { token = localStorage.getItem("pl-token") || "" } catch (_) { }

const nm = id => members[id] || "Someone";
const col = id => { let x = 0; for (const c of String(id)) x = (x * 31 + c.charCodeAt(0)) % 360; return `hsl(${x} 55% 45%)` };
const avV = (id, c = "") => h("span", { class: "av " + c, style: `--c:${col(id)}` }, nm(id)[0] || "?");
const myRun = () => jobs.filter(j => j.runner === me.id && j.status === "taken");
// a shop order rides the job table (no file, one price) — the server names it exactly this
const isOrder = j => j.file === "Shop order";
// a shared code is reusable only while it covers exactly the jobs in the run right now
const codeCovers = J => !!drop && drop.exp > Date.now() && (drop.ids || []).join() === J.map(x => x.id).sort().join();
const stepperV = (v, k, id = "") => h("span", { class: "step" },
  h("button", { "data-act": k + "-", "data-id": id, "aria-label": "One less" }, "\u2212"),
  h("b", null, String(v)),
  h("button", { "data-act": k + "+", "data-id": id, "aria-label": "One more" }, "+"));
const chipRowV = (k, arr, cur) => h("div", { class: "opts" }, ...arr.map(v => h("button", { class: "opt" + (cur === v ? " on" : ""), "data-act": "pf", "data-k": k, "data-v": v }, v)));

async function api(p, o = {}) {
  const hd = {}; if (token) hd.Authorization = "Bearer " + token;
  if (o.json) { hd["content-type"] = "application/json"; o.body = JSON.stringify(o.json) }
  let r; try { r = await fetch(API + p, { ...o, headers: hd }) } catch (_) { throw new Error("No connection") }
  let d = {}; try { d = await r.json() } catch (_) { }
  if (r.status === 401 && token && !/otp|verify/.test(p)) { logout(); throw new Error("Signed out") }
  if (!r.ok) throw new Error(d.error || "Something went wrong"); return d;
}
const run = async (f, msg, silent) => { try { return await f() } catch (e) { if (!silent) toast(msg || e.message); return null } };
let toastT = 0;
function toast(t) {
  const e = $("#toast"); e.textContent = t;
  try { if (e.matches(":popover-open")) e.hidePopover(); e.showPopover() } catch (_) { }
  clearTimeout(toastT); toastT = setTimeout(() => { try { e.hidePopover() } catch (_) { } }, 2800);
}

/* ---------- auth ---------- */
const authShow = v => { authEl.classList.add("on"); mount(authEl, h("div", null, ...v)) };
const googleHref = () => API + "/api/auth/google/start?return=" + encodeURIComponent(location.origin + location.pathname);
const AUTH_ERR = { badstate: "That sign-in link expired. Try again.", denied: "Sign-in cancelled.", domain: "Use your @student.sfit.ac.in Google account.", unverified: "Google hasn\u2019t verified that email address.", token: "Google sign-in failed. Try again.", emailtaken: "That college address is already linked to a different Google account. Ask your class admin.", nogoogle: "Google sign-in isn\u2019t set up on this deployment." };
const authStart = (err = "") => authShow([
  h("div", { class: "av", style: "--c:var(--accent);width:56px;height:56px;font-size:24px" }, "P"),
  h("h2", { style: "font-size:28px;font-weight:600" }, "PrintLoop"),
  h("div", { class: "sub" }, "Print pooling for SFIT. Sign in with your college account."),
  h("a", { class: "big", href: googleHref(), "data-act": "gosignin", style: "margin-top:8px" }, "Continue with college Google"),
  h("button", { class: "big ghost", "data-act": "reemail" }, "Use an email code instead"),
  h("div", { class: "sub" }, "Only @student.sfit.ac.in accounts. No passwords."),
  err ? h("div", { class: "warn" }, err) : null,
]);
const authEmail = (err = "") => authShow([
  h("div", { class: "av", style: "--c:var(--accent);width:56px;height:56px;font-size:24px" }, "P"),
  h("h2", { style: "font-size:28px;font-weight:600" }, "PrintLoop"),
  h("div", { class: "sub" }, "Print pooling for SFIT. Use your college email."),
  h("input", { type: "text", id: "em", placeholder: "you@student.sfit.ac.in", inputmode: "email", autocapitalize: "off", autocomplete: "email" }),
  h("button", { class: "big", "data-act": "otp" }, "Send code"),
  h("div", { class: "sub" }, "We\u2019ll email you a 6-digit code. No passwords."),
  cfg?.auth === "google" ? h("a", { class: "big ghost", href: googleHref() }, "Continue with college Google") : null,
  err ? h("div", { class: "warn" }, err) : null,
]);
const authCode = email => authShow([
  h("h2", { style: "font-size:28px;font-weight:600" }, "Check your email"),
  h("div", { class: "sub" }, "Code sent to " + email),
  h("input", { type: "text", id: "oc", inputmode: "numeric", maxlength: "6", placeholder: "000000", style: "font-size:28px;height:64px;text-align:center;letter-spacing:8px", autocomplete: "one-time-code" }),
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
  h("input", { type: "text", id: "pu", placeholder: "UPI ID (name@bank)", autocapitalize: "off", value: pf.upi || "" }),
  h("div", { class: "lbl" }, "Branch"), chipRowV("branch", cfg.branches, pf.branch),
  h("div", { class: "lbl" }, "Year"), chipRowV("yr", cfg.years, pf.yr),
  h("div", { class: "lbl" }, "Division"), chipRowV("sec", cfg.divs, pf.sec),
  h("button", { class: "big", style: "margin-top:12px", "data-act": "saveprof", disabled: !(pf.branch && pf.yr && pf.sec) }, "Join my group"),
  h("div", { class: "sub" }, "Runner pay-outs go to your UPI ID. Only classmates see your name."),
]);

function logout() {
  if (token) fetch(API + "/api/logout", { method: "POST", headers: { Authorization: "Bearer " + token } }).catch(() => { }); // end the session on the server too
  try { localStorage.removeItem("pl-token") } catch (_) { }
  token = ""; me = null; online = true;
  if (ws) { ws.onclose = null; ws.close(); ws = null }
  layers.splice(0).forEach(l => l.close()); // drop every open overlay without fighting history
  runEl.classList.remove("on"); payEl.classList.remove("on"); pay = null; close(); toolsReady = false; toolsEl.innerHTML = ""; shopMod?.clear(); $("#app").dataset.page = "chat"; markNav("chat");
  if (pvEl.open) pvEl.close();
  cfg?.auth === "google" ? authStart() : authEmail();
}
async function boot() {
  cfg = cfg || await api("/api/config"); setLimits(cfg.limits); let d;
  try { d = await api("/api/state") } catch (e) { if (/profile/i.test(e.message)) { pf = {}; authProfile(); return true } throw e }
  me = d.me; group = d.group; members = d.members; jobs = d.jobs;
  authEl.classList.remove("on"); sync(); connect(); if (window.__demo) toast("Demo mode \u00b7 fake data, resets on reload"); return true;
}
async function start() {
  if (!cfg) cfg = await run(() => api("/api/config"), 0, true);
  if (!cfg) return token ? authRetry() : authStart("Couldn\u2019t reach the server. Check your connection.");
  setLimits(cfg.limits);
  if (!token) return cfg.auth === "google" ? authStart() : authEmail();
  const ok = await run(boot); if (!ok && token) authRetry();
}
// Google sends the browser back with a one-time code in the hash; swap it for a session and wipe the URL
async function finishLogin(h) {
  history.replaceState(null, "", location.pathname + location.search);
  if (!cfg) { cfg = await run(() => api("/api/config"), 0, true); if (cfg) setLimits(cfg.limits) }
  const lc = h.get("login"), er = h.get("autherr");
  if (lc) {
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
  if (Object.keys(pend).length) return kick(); // local edits still waiting to be sent
  const s = ++seq; if (ctl) ctl.abort(); ctl = new AbortController();
  const d = await run(() => api("/api/state", { signal: ctl.signal }), 0, true);
  if (!d || s < applied) return;
  applied = s; me = d.me; group = d.group; members = d.members; jobs = d.jobs; sync();
}
const kick = () => { clearTimeout(rt); rt = setTimeout(refresh, 260) };
async function connect() {
  if (ws || !token) return;
  let t = "";
  try { t = (await api("/api/ws-ticket", { method: "POST" })).ticket || "" } catch (_) { online = false; syncHead(); return setTimeout(connect, backoff()) }
  ws = new WebSocket(WSB + "/ws/g?t=" + encodeURIComponent(t));
  ws.onopen = () => { wsTries = 0; online = true; syncHead() };
  ws.onmessage = e => { let ev; try { ev = JSON.parse(e.data) } catch (_) { return } kick(); notify(ev) };
  ws.onclose = () => { ws = null; online = false; syncHead(); if (token) setTimeout(connect, backoff()) };
  ws.onerror = () => { };
}
// a phone in a pocket with no signal used to retry every ~2 s all day: back off to 30 s and stay there
let wsTries = 0;
const backoff = () => Math.min(30000, 1200 * 2 ** Math.min(++wsTries, 5)) + Math.random() * 800;
function notify(ev) {
  if (!me || ev.actor === me.id) return;
  const g = ev.k === "gone" && jobs.find(x => x.id === ev.id); if (g?.wants?.[me.id]) return toast(`${nm(g.owner)} withdrew ${g.file}`);
  const a = nm(ev.actor), plus = jobs.find(x => x.id === ev.id)?.wants?.[me.id]; let t = "";
  if (ev.owner === me.id || plus) t = ev.k === "wants" && ev.owner !== me.id ? "" : ({ take: `${a} accepted ${ev.file}`, printing: `${a} is printing ${ev.file}`, printed: `${ev.file} printed \u00b7 collect from ${a}`, cancel: `${a} cancelled \u00b7 ${ev.file} is back in the queue`, expired: `${ev.file} is back in the queue \u00b7 ${a} ran out of time`, wants: `More copies requested for ${ev.file}` }[ev.k] || "");
  if (ev.runner === me.id && ev.k === "paid") t = `${a} paid Rs ${ev.amt} ${ev.mode === "cash" ? "in cash" : "by UPI"} \u00b7 ${ev.file}`;
  if (t) { toast(t); flash = ev.id; sync() }
}

/* ---------- feed ---------- */
function tlV(j) {
  const i = { open: 0, taken: 1, printed: 2, paid: 3 }[j.status] ?? 0;
  const l = ["Waiting for a runner", j.sent ? ["Printing \u00b7 ", h("b", null, nm(j.runner))] : ["Accepted by ", h("b", null, nm(j.runner))], ["Printed \u00b7 collect from ", h("b", null, nm(j.runner))], `Paid \u00b7 Rs ${cost(j)}`][i];
  return h("div", { class: "tl" },
    h("div", { class: "status" }, ...(Array.isArray(l) ? l : [l])),
    h("div", { class: "bars" + (i === 3 ? " paid" : "") }, ...[0, 1, 2, 3].map(n => h("i", { class: n <= i ? "on" : "" }))));
}
function actionV(j) {
  const mine = j.owner === me.id, id = j.id;
  if (isOrder(j) && j.status !== "printed") {
    // you buy the whole cart or nothing: no +1 copies, no page stepper. A printed order falls through
    // to the shared printed block, because that is where the pay button lives.
    if (j.status === "open") return mine
      ? [h("span", { class: "status" }, "Waiting for a classmate"), h("button", { class: "act ghost", "data-act": "wd", "data-id": id }, "Withdraw")]
      : [h("span", { class: "status" }, "Rs " + cost(j) + " to buy · pick it up in your run")];
    if (j.status === "taken") return j.runner === me.id
      ? [h("span", { class: "status" }, "In your run"), h("button", { class: "act ghost", "data-act": "run" }, "Open run")]
      : [h("span", { class: "status" }, "Being brought by " + nm(j.runner))];
  }
  if (j.status === "open") {
    if (mine) return [h("span", { class: "status" }, "Copies"), stepperV(j.copies, "mc", id), h("button", { class: "act ghost", "data-act": "wd", "data-id": id }, "Withdraw")];
    const w = j.wants?.[me.id];
    if (w) return [h("span", { class: "status" }, "Your copies \u00b7 ", h("b", null, "Rs " + bill(j, me.id).total)), stepperV(w, "wc", id)];
    return [h("span", { class: "status" }, "Need a copy too?"), h("button", { class: "act", "data-act": "wc+", "data-id": id }, "+ 1 copy \u00b7 Rs " + unit(j))];
  }
  if (j.status === "taken") return j.runner === me.id
    ? [h("span", { class: "status" }, "In your run"), h("button", { class: "act ghost", "data-act": "run" }, "Open run")]
    : [h("span", { class: "status" }, `${T(j)} copies \u00b7 ${j.pages * T(j)} pages`)];
  if (j.status === "printed") {
    const p = j.pays?.[me.id];
    if (mine || j.wants?.[me.id]) return p
      ? [h("span", { class: "status" }, `You paid Rs ${p.a} \u00b7 ${p.m === "cash" ? "cash" : "UPI"} \u2713`)]
      : [h("span", { class: "status" }, "Collect from ", h("b", null, nm(j.runner))), h("button", { class: "act green", "data-act": "pay", "data-id": id }, "\u2713 Received")];
    return j.runner === me.id
      ? [h("span", { class: "status" }, `Collected Rs ${Object.values(j.pays || {}).reduce((s, x) => s + x.a, 0)} of ${cost(j)}`)]
      : [h("span", { class: "status" }, "Waiting for " + nm(j.owner))];
  }
  return [h("span", { class: "status" }, isOrder(j) ? "Rs " + cost(j) : `${j.pages * T(j)} pages`)];
}
const plusV = j => { const e = Object.entries(j.wants || {}); return e.length ? h("div", { class: "sub" }, "+1 copies \u00b7 " + e.map(([u, n]) => `${u === me.id ? "You" : nm(u)} \u00d7${n}`).join(", ")) : null };
const clearsIn = d => { const left = d + 864e5 - Date.now(); return "Clears in " + Math.max(1, Math.round(left / 36e5)) + "h" };
// a claim has a clock, and showing it is what makes it real: "24m left" on the runner's own card
const leaseChip = j => { const m = left(j); return m == null || j.status !== "taken" ? null : h("span", { class: "chip " + (m <= 5 ? "urgent" : "") }, m <= 0 ? "expiring" : m + "m left"); };
function chipsV(j) {
  const [dt, dc] = due(j);
  const head = j.status === "paid" && j.done ? h("span", { class: "chip done" }, clearsIn(j.done)) : h("span", { class: "chip " + dc }, dt);
  if (isOrder(j)) return h("div", { class: "chips" }, head, h("span", { class: "chip" }, "Shop \u00b7 Rs " + cost(j)), leaseChip(j));
  // only state stays a pill: deadline, the runner's clock, how long until it clears. Specs are one muted line.
  return h("div", { class: "chips" },
    head,
    leaseChip(j),
    h("span", { class: "spec" }, `${j.colour ? "Colour" : "B&W"} \u00b7 ${j.two ? "2-sided" : "1-sided"} \u00b7 ${T(j)}\u00d7 copy`));
}
function cardV(j) {
  const mine = j.owner === me.id;
  return h("div", { class: "line1" + (mine ? " me" : "") },
    mine ? null : avV(j.owner, "sm"),
    h("div", { class: "col" },
      mine ? null : h("div", { class: "who" }, nm(j.owner)),
      h("div", { class: "card" + (flash === j.id ? " flash" : "") },
        h("div", { class: "file" },
          fileIco(isOrder(j) ? "Shop order" : j.file),
          h("div", { class: "grow" }, h("div", { class: "fn", title: j.file }, j.file), h("div", { class: "sub" }, isOrder(j) ? "Rs " + cost(j) + (j.status === "paid" ? " \u00b7 paid" : " \u00b7 to buy") : j.pages + " pages")),
          j.hasfile ? h("button", { class: "ib", "data-act": "pv", "data-id": j.id, "aria-label": "Preview " + j.file, title: "Preview" }, EYE) : null),
        chipsV(j), plusV(j),
        j.note ? h("div", { class: "note" }, j.note) : null,
        tlV(j),
        h("div", { class: "row" }, ...actionV(j)))));
}
function syncFeed() {
  const items = []; let last = "";
  const live = jobs.filter(j => j.status !== "paid"), done = jobs.filter(j => j.status === "paid");
  for (const j of live.slice().sort((a, b) => a.due - b.due)) {
    const b = bucket(j); if (b !== last) { items.push({ k: "s:" + b, v: h("div", { class: "sep" }, b) }); last = b }
    items.push({ k: "j:" + j.id, v: cardV(j) });
  }
  // finished jobs fold away, newest first: they still matter, but not enough to push a live print down the screen
  if (done.length) items.push({ k: "s:done", v: h("details", { class: "cmp" },
    h("summary", null, h("span", null, "Completed"), h("em", null, String(done.length))),
    h("div", { class: "cmpl" }, ...done.sort((a, b) => (b.done || 0) - (a.done || 0)).map(j => cardV(j)))) });
  if (!items.length) items.push({ k: "s:empty", v: h("div", { class: "empty" }, h("div", null, "No prints queued."), h("div", null, "Add one.")) });
  list(feedEl, items);
}
function syncHead() {
  if (!me) return;
  const hav = $("#hav"); hav.style.setProperty("--c", col(me.id)); hav.textContent = me.name[0] || "?";
  $("#gname").textContent = group?.name || "";
  $("#meta").textContent = online ? `Live \u00b7 ${Object.keys(members).length} classmates` : "Reconnecting\u2026";
  $(".live").style.background = online ? "var(--done)" : "var(--muted)";
  const n = myRun().length, o = jobs.filter(j => j.status === "open" && j.owner !== me.id).length;
  runPill.className = "pill" + (n ? " on" : "");
  mount(runPill, n ? h("span", null, `Run \u00b7 ${n}`) : h("span", null, "Run", o ? h("span", { class: "badge" }, String(o)) : null));
}
function sync() {
  if (!me) return;
  syncFeed(); syncHead();
  if (runEl.classList.contains("on")) syncRun();
  flash = "";
}
// optimistic +/-: UI moves at once, one request goes out 400ms after the last tap
function bump(j, k, d) {
  if (k === "mc") j.copies = clamp(j.copies + d, 1, L.maxCopies);
  else { const w = j.wants || (j.wants = {}), v = clamp((w[me.id] || 0) + d, 0, L.maxWants); v ? w[me.id] = v : delete w[me.id] }
  syncFeed();
  const key = j.id + k; clearTimeout(pend[key]);
  pend[key] = setTimeout(async () => {
    delete pend[key];
    await run(() => post(j.id, k === "mc" ? "copies" : "wants", { n: k === "mc" ? j.copies : (j.wants[me.id] || 0) }));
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

/* ---------- sheet (native <dialog>: focus trap, Esc, inert page) ---------- */
function open(v) {
  clearTimeout(closeT); sh.classList.remove("closing");
  const was = sh.open, k = was ? sh.scrollTop : 0, f = was ? document.activeElement?.dataset : null;
  mount(sh, h("div", null, h("div", { class: "grab" }), ...(Array.isArray(v) ? v : [v])));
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
  if (!popLayer("sheet")) closeSheet(); // closed by something else: just make sure it is shut
}
sh.addEventListener("close", () => { clearInterval(timer); sh.classList.remove("closing"); popLayer("sheet") }); // covers Esc and a backdrop tap
sh.addEventListener("click", e => { if (e.target === sh) close() });

function addSheet() {
  const d = draft;
  if (!d) return;
  const o = (k, v, l) => h("button", { class: "opt" + (d[k] === v ? " on" : ""), "data-act": "set", "data-k": k, "data-v": v }, l);
  open([
    h("h2", null, "Add print"),
    h("label", { class: "drop" },
      d.file ? fileIco(d.file) : h("div", { class: "ico" }, "+"),
      h("div", { class: "grow" }, h("div", { class: "fn" }, d.file || "Choose file"),
        h("div", { class: "sub" }, !d.file ? `PDF, Word, Excel, slides or image \u00b7 up to ${Math.round(L.maxFile / 1048576)} MB` : d.counting ? "Reading pages\u2026" : d.pages === 1 ? "1 page" : d.pages + " pages")),
      h("input", { type: "file", id: "fi", accept: ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.rtf,.txt,.md,.csv,image/*", hidden: true })),
    d.fileObj ? h("button", { class: "act ghost", style: "align-self:flex-start", "data-act": "pvdraft" }, "Preview file") : null,
    h("div", { class: "lbl" }, "Needed by"), h("div", { class: "opts" }, o("due", 1, "1 hour"), o("due", 4, "Today"), o("due", 24, "Tomorrow")),
    h("div", { class: "lbl" }, "Print"), h("div", { class: "opts" }, o("colour", false, "B&W"), o("colour", true, "Colour"), o("two", true, "2-sided"), o("two", false, "1-sided")),
    // only a PDF can be counted here; anything else is priced on the pages its owner states
    d.file && !/pdf$/i.test(d.file) ? [h("div", { class: "lbl" }, "Pages"), stepperV(d.pages, "dp")] : null,
    h("div", { class: "lbl" }, "Copies"), stepperV(d.copies, "dc"),
    h("div", { class: "lbl" }, "Note (optional)"),
    h("input", { type: "text", id: "nt", maxlength: "120", placeholder: "Stapled, pages 3\u20135 only\u2026", value: d.note }),
    h("button", { class: "big", style: "margin-top:16px", "data-act": "send", disabled: !d.file || d.busy || d.counting }, d.busy ? "Uploading\u2026" : d.counting ? "Reading pages\u2026" : "Send to group"),
  ]);
}
async function countPages(f) {
  if (!/pdf$/i.test(f.name)) return 1;
  try { return clamp(await (await import("./pdf.js")).pdfPages(f), 1, L.maxPages) } catch (_) { return 1 }
}
async function startDraft(f) {
  draft = { file: f.name, fileObj: f, pages: 1, due: 4, colour: false, two: true, copies: 1, note: "", busy: false, counting: /pdf$/i.test(f.name) };
  addSheet();
  const d = draft, n = await countPages(f);
  if (draft === d) { d.pages = n; d.counting = false; if (sh.open) addSheet() }
}

function pickSheet() {
  const Lst = jobs.filter(j => j.status === "open" && j.owner !== me.id).sort((a, b) => a.due - b.due);
  const have = myRun().reduce((a, j) => a + cost(j), 0), S = Lst.filter(j => picks.has(j.id)), sum = S.reduce((a, j) => a + cost(j), 0) + have;
  open([
    h("h2", null, have ? "Add to your run" : "I\u2019m heading to the xerox"),
    Lst.length ? h("div", null, ...Lst.map(j => h("label", { class: "pick" },
      h("input", { type: "checkbox", "data-act": "pk", "data-id": j.id, checked: picks.has(j.id) }),
      avV(j.owner, "sm"),
      h("div", { class: "grow" }, h("div", { class: "fn" }, j.file), h("div", { class: "sub" }, `${nm(j.owner)} \u00b7 ${isOrder(j) ? "to buy" : j.pages * T(j) + " pages"} \u00b7 ${due(j)[0]}`)),
      h("span", null, "Rs " + cost(j)))))
      : h("div", { class: "empty", style: "padding:24px" }, "Nothing to carry right now."),
    h("div", { class: "ln sub", style: "margin-top:12px" }, h("span", null, `${S.length} selected`), h("span", null, `You front Rs ${sum} / ${L.CAP}`)),
    h("button", { class: "big", "data-act": "take", disabled: !(S.length && sum <= L.CAP) }, sum > L.CAP ? "Over Rs " + L.CAP + " cap" : `Take ${S.length} job${S.length === 1 ? "" : "s"}`),
  ]);
}
/* ---------- group leaderboard ---------- */
const lbLine = (k, v) => h("div", null, h("span", null, k), h("b", null, v));
const pl = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
function openBoard() { boardSheet() }
function boardSheet() {
  const ids = Object.keys(members).sort((x, y) => (x === me.id ? -1 : y === me.id ? 1 : nm(x).localeCompare(nm(y))));
  open([
    h("h2", null, "Group"),
    h("div", { class: "sub" }, `${group?.name || ""} \u00b7 ${ids.length} classmates`),
    h("div", { style: "margin-top:8px" }, ...ids.map(id => h("div", { class: "lb", style: "display:flex;align-items:center;gap:12px;padding:10px 0" },
      h("span", { class: "av sm", style: `--c:${col(id)}` }, (nm(id) || "?")[0]),
      h("span", { class: "lbnm" }, nm(id), id === me.id ? h("small", null, " you") : null)))),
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

const meSheet = () => open([
  h("h2", null, me.name), h("div", { class: "sub" }, `${me.email} \u00b7 ${group?.name || ""}`),
  h("div", { class: "lbl" }, "UPI ID (owners pay you here)"),
  h("input", { type: "text", id: "mu", value: me.upi || "", autocapitalize: "off" }),
  h("button", { class: "big", style: "margin-top:16px", "data-act": "saveupi" }, "Save"),
  h("button", { class: "big ghost", style: "margin-top:8px", "data-act": "logout" }, "Sign out"),
  h("a", { class: "sub", style: "display:block;text-align:center;margin-top:16px", href: "#shop" }, "Open shop PC view"),
  h("div", { class: "sub", style: "text-align:center;margin-top:8px;opacity:.7" }, "PrintLoop v" + (cfg?.ver || "")),
]);

/* ---------- panels ---------- */
const showRun = () => { runEl.classList.add("on"); pushLayer("run", () => runEl.classList.remove("on")); syncRun() };
const hideRun = () => { if (!popLayer("run")) runEl.classList.remove("on") };
/* bottom-nav pages: chat | shop | tools. Overlays (run, pay, sheet, preview) still sit on top of whichever page is open. */
let toolsReady = false, shopMod = null, shopLoading = false, cartReady = false;
const showCart = () => { cartEl.classList.add("on"); pushLayer("cart", () => cartEl.classList.remove("on")) };
const hideCart = () => { if (!popLayer("cart")) cartEl.classList.remove("on") };
const markNav = p => document.querySelectorAll(".nb").forEach(b => b.dataset.p === p ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"));
async function setPage(p) {
  const app = $("#app");
  if (p === "tools" && !toolsReady) {
    const m = await run(() => import("./tools.js"), "Couldn\u2019t load tools"); if (!m) return;
    m.mount(toolsEl, { onPrint: startDraft, toast, api, preview: previewFile, onBack: () => setPage("chat") }); toolsReady = true;
  }
  if (p === "shop" && !shopMod) {
    if (shopLoading) return; // a second tap while the module is still loading
    shopLoading = true;
    const m = await run(() => import("./store.js"), "Couldn\u2019t load shop"); shopLoading = false; if (!m) return;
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
  app.dataset.page = p;
  markNav(p);
  // a page is a place, not an overlay: give it one history entry so the phone's back gesture returns
  // to chat instead of leaving the app (which is the one thing the layers list exists to prevent)
  if (p === "chat") popLayer("page");
  else if (!layers.some(l => l.id === "page")) pushLayer("page", () => setPage("chat"));
}
const showPay = () => { payEl.classList.add("on"); pushLayer("pay", () => { pay = null; payEl.classList.remove("on") }) };
const hidePay = () => { clearTimeout(pay?.t); if (!popLayer("pay")) { pay = null; payEl.classList.remove("on") } };

/* ---------- run page ---------- */
function runV() {
  const J = myRun(), pg = J.reduce((a, j) => a + (isOrder(j) ? 0 : j.pages * T(j)), 0), sum = J.reduce((a, j) => a + cost(j), 0), live = codeCovers(J), paper = J.some(j => !isOrder(j));
  return [
    h("header", { class: "top" },
      h("button", { class: "ib", "data-act": "back", "aria-label": "Back" }, BACK),
      h("div", null, h("h1", null, "Active run"), h("p", null, "Owners see live updates")),
      h("span", { class: "sp" }),
      h("button", { class: "act ghost", "data-act": "more" }, "+ Add jobs")),
    h("div", { id: "runbody" },
      h("div", { class: "hero" },
        h("div", null, h("span", null, "To collect"), h("b", null, "Rs " + sum)),
        h("div", null, h("b", null, `${J.length} job${J.length === 1 ? "" : "s"}`), h("span", null, pg + " pages"))),
      ...J.map((j, n) => h("div", { class: "stop" },
        h("i", { class: "no" }, String(n + 1)),
        h("div", { class: "job" },
          h("div", { class: "file" }, avV(j.owner, "sm"),
            h("div", { class: "grow" }, h("div", { class: "fn" }, j.file), h("div", { class: "sub" }, nm(j.owner))),
            h("b", null, isOrder(j) ? "Rs " + cost(j) : `${j.pages * T(j)} pg`)),
          chipsV(j),
          h("div", { class: "sub" }, "Collect \u00b7 " + payers(j).map(u => `${u === me.id ? "You" : nm(u)} Rs ${bill(j, u).total}`).join(" \u00b7 ")),
          j.note ? h("div", { class: "note" }, j.note) : null,
          j.hasfile
            ? h("button", { class: "act ghost", style: "align-self:flex-start", "data-act": "pv", "data-id": j.id }, "Preview file")
            : isOrder(j) ? null
            : h("div", { class: "warn" }, "File expired. Ask " + nm(j.owner) + " to repost.")))),
      J.length ? null : h("div", { class: "empty", style: "padding:24px" }, "Nothing in your run.")),
    h("div", { class: "bar" },
      h("button", { class: "big", "data-act": "share", disabled: !paper || finishing }, live ? "Show sending progress" : "Send to PC"),
      finishing
        ? h("div", { class: "slide busy", role: "status", "aria-live": "polite" },
            h("span", { class: "slt" }, "Finishing\u2026"),
            h("div", { class: "sprog" }, h("i")))
        : h("div", { class: "slide", role: "group", "aria-label": "Finish job" },
            h("span", { class: "slt" }, "Slide to finish job"),
            h("button", { class: "knob", id: "kn", "aria-label": "Finish job. Press Enter, or slide" }, "\u2192")),
      h("button", { class: "big ghost", "data-act": "cancelask", disabled: finishing }, "Cancel run")),
  ];
}
const syncRun = () => {
  sd = null; // a re-render invalidates any drag in flight
  mountAll(runEl, runV());
  const k = runEl.querySelector("#kn");
  if (k) { k.style.transform = ""; k.classList.remove("drag") } // the vnode has no style prop, so patch() leaves an inline transform alone
};

/* ---------- Send to PC: the PC always shows the code; the phone scans it or types it, never shows one ---------- */
let pairCode = "", sending = false, scan = null;
const pairSheet = (err = "") => open([
  h("h2", null, "Send to the shop PC"),
  h("div", { class: "sub" }, "Open the site on the shop PC with ", h("b", null, "#shop"), " at the end of the link. It shows a QR and six digits."),
  err ? h("div", { class: "warn", style: "margin-top:12px" }, err) : null,
  h("div", { class: "two", style: "margin-top:16px" },
    h("button", { class: "big", "data-act": "scan" }, "Scan the QR"),
    h("button", { class: "big ghost", "data-act": "typecode" }, "Type the code")),
]);
const typeSheet = () => {
  open([
    h("h2", null, "Type the code on the shop PC"),
    h("input", { type: "text", id: "pcode", inputmode: "numeric", maxlength: "6", autocomplete: "off", placeholder: "000000", "aria-label": "Six-digit code from the PC", style: "font-size:32px;height:72px;text-align:center;letter-spacing:10px" }),
    h("button", { class: "big", style: "margin-top:12px", "data-act": "paircode" }, "Connect"),
    h("button", { class: "big ghost", style: "margin-top:8px", "data-act": "scan" }, "Scan the QR instead"),
  ]);
  $("#pcode")?.focus();
};
function statusSheet() {
  open([
    h("div", { class: "center" },
      h("h2", null, "Sending to the shop PC"),
      h("div", { class: "chip due", id: "st", style: "display:inline-block;margin-top:4px" }, drop.status),
      h("div", { class: "sub", style: "margin-top:12px" }, "Keep this screen open until the PC shows the files.")),
    h("button", { class: "big ghost", style: "margin-top:16px", "data-act": "close" }, "Done"),
  ]);
}
const stopScan = () => { if (!scan) return; scan.dead = true; clearTimeout(scan.t); scan.stream?.getTracks().forEach(t => t.stop()); scan = null };
sh.addEventListener("close", stopScan); // attached once, before any camera is asked for: Esc or a backdrop tap always frees the camera
// what the browser really reports, so "it says blocked" can be told apart from "it never asked"
async function camState(err) {
  let perm = "?";
  try { perm = (await navigator.permissions.query({ name: "camera" })).state } catch (_) { }
  const api = !!navigator.mediaDevices?.getUserMedia;
  const line = `https:${isSecureContext ? "yes" : "no"} · camera API:${api ? "yes" : "no"} · permission:${perm}` + (err?.name ? ` · ${err.name}` : "");
  const why = !isSecureContext ? "This page isn’t on https, so the browser won’t offer the camera."
    : !api ? "This browser hides the camera (WhatsApp, Instagram and some in-app browsers do). Open the link in Chrome or Safari."
    : err?.name === "NotAllowedError" || perm === "denied" ? "The camera is blocked for this site. Tap the padlock next to the address → Camera → Allow, then Try again."
    : err?.name === "NotFoundError" || err?.name === "OverconstrainedError" ? "No camera found on this phone."
    : err?.name === "NotReadableError" ? "Another app is using the camera. Close it, then Try again."
    : `The camera didn’t start${err?.message ? ": " + err.message : ""}.`;
  return { why, line };
}
async function scanSheet() {
  stopScan();
  const me_ = scan = { dead: false, stream: null, t: 0 };
  open([
    h("h2", null, "Scan the QR on the shop PC"),
    h("div", { class: "scanbox", id: "scanbox" }),
    h("div", { class: "sub center", id: "scanst", role: "status", style: "margin-top:12px" }, "Asking for the camera…"),
    h("button", { class: "big ghost", style: "margin-top:12px", "data-act": "typecode" }, "Type the code instead"),
  ]);
  const st = t => { const e = $("#scanst"); if (e) e.textContent = t };
  // ask first, explain afterwards: a guard before this call means the browser never prompts at all
  let stream = null, err = null;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } } }) }
  catch (e1) { try { stream = await navigator.mediaDevices.getUserMedia({ video: true }) } catch (e2) { err = e2 } } // some Android builds reject the first shape
  if (me_.dead) { stream?.getTracks().forEach(t => t.stop()); return }
  if (!stream) {
    const { why, line } = await camState(err);
    if (me_.dead) return;
    stopScan();
    return open([
      h("h2", null, "Camera didn’t start"),
      h("div", { class: "warn" }, why),
      h("div", { class: "sub center", style: "margin-top:8px;font-family:ui-monospace,monospace" }, line),
      h("div", { class: "two", style: "margin-top:16px" },
        h("button", { class: "big", "data-act": "scan" }, "Try again"),
        h("button", { class: "big ghost", "data-act": "typecode" }, "Type the code")),
    ]);
  }
  me_.stream = stream;
  const v = document.createElement("video"); v.muted = true; v.playsInline = true; v.setAttribute("playsinline", ""); v.srcObject = stream;
  $("#scanbox")?.replaceChildren(v); // filled after mount, so ui.js never patches over it
  try { await v.play() } catch (_) { }
  // BarcodeDetector where it exists (Android Chrome), the vendored jsQR elsewhere (iOS Safari has none)
  let detect = null;
  try { if ("BarcodeDetector" in window && (await BarcodeDetector.getSupportedFormats()).includes("qr_code")) { const d = new BarcodeDetector({ formats: ["qr_code"] }); detect = async () => (await d.detect(v))[0]?.rawValue } } catch (_) { }
  if (!detect) {
    st("Loading the scanner…");
    try { await import("./vendor/jsqr-1.4.0.js") } catch (_) { }
    const jsQR = self.jsQR;
    if (!jsQR) { stopScan(); return pairSheet("The scanner didn’t load. Type the code instead.") }
    const c = document.createElement("canvas"), x = c.getContext("2d", { willReadFrequently: true });
    detect = async () => {
      if (!v.videoWidth) return null;
      const k = Math.min(1, 640 / v.videoWidth); c.width = v.videoWidth * k | 0; c.height = v.videoHeight * k | 0;
      x.drawImage(v, 0, 0, c.width, c.height);
      return jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: "dontInvert" })?.data;
    };
  }
  if (me_.dead) return;
  st("Point the camera at the QR on the PC");
  const tick = async () => {
    if (me_.dead) return;
    let raw = null; try { raw = await detect() } catch (_) { }
    const m = String(raw || "").match(/\b(\d{6})\b/);
    if (m && !me_.dead) { stopScan(); navigator.vibrate?.(40); return sendTo(m[1]) }
    me_.t = setTimeout(tick, 200);
  };
  tick();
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
      v.url ? h("a", { class: "ib", href: v.url, target: "_blank", rel: "noopener", "aria-label": "Open in a new tab", title: "Open in a new tab" }, OPEN) : null),
    h("div", { class: "pvbody" + (pvDoc(v.node) ? " doc" : ""), id: "pvb" },
      v.loading ? h("div", { class: "spin" }) : null,
      v.error ? h("div", { class: "warn" }, v.error) : null),
    v.note ? h("div", { class: "pvnote" }, h("span", null, v.note), v.url ? h("a", { class: "pvbtn", href: v.url, download: v.name }, "Download") : null) : null));
  if (!pvEl.open) { pvEl.tabIndex = -1; pvEl.showModal(); pvEl.focus({ preventScroll: true }); pushLayer("pv", () => { if (pvEl.open) pvEl.close() }) }
  if (v.node) pvEl.querySelector("#pvb").appendChild(v.node);
}
async function pvPaint(seq, v) {
  if (seq !== pvSeq) return;
  const k = kind(v.name);
  if (k === "pdf" || k === "img") { // nothing to load: the browser draws these itself
    const node = document.createElement(k === "pdf" ? "iframe" : "img");
    if (k === "pdf") { node.src = v.url + "#view=FitH&toolbar=0"; node.title = v.name }
    else { node.src = v.url; node.alt = v.name }
    return pvShell({ ...v, node });
  }
  pvShell({ ...v, loading: true });
  let node = null, note = null;
  try {
    const mod = await import("./preview.js"); // Word/Excel readers live here, and only load when needed
    if (seq !== pvSeq) return;
    node = await mod.render(v);
  } catch (e) { note = e.message || "Couldn\u2019t read this file." }
  if (seq !== pvSeq) return;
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
  } catch (e) { if (seq === pvSeq) pvShell({ name: j.file, error: e.message || "Couldn\u2019t open the file" }) }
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
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const UPI_APPS = IOS ? [["GPay", "gpay://upi/pay"], ["PhonePe", "phonepe://pay"], ["Paytm", "paytmmp://pay"]] : [["UPI", "upi://pay"]];
const upiUrl = (p, s) => `${s}?pa=${encodeURIComponent(p.upi)}&pn=${encodeURIComponent(p.who)}&am=${p.b.total}.00&cu=INR&tn=PrintLoop`;
function openPay(id) {
  const j = jobs.find(x => x.id === id); if (!j) return;
  pay = { id, step: "pick", mode: "", b: bill(j, me.id), file: j.file, pages: j.pages, who: nm(j.runner), upi: j.upi || "", left: false, busy: false, t: 0 };
  payEl.dataset.step = "pick";
  renderPay(); showPay();
  setTimeout(() => payEl.querySelector(".ib")?.focus(), 60);
}
const payStep = s => { pay.step = s; payEl.dataset.step = s; setTimeout(() => payEl.querySelector(`.bar[data-s="${s}"] .big:not([disabled])`)?.focus(), 60) };
function unlock() { if (pay?.step !== "upi") return; const k = $("#ok"), m = $("#okh"); if (k) k.disabled = false; if (m) m.textContent = "Back from your UPI app? Confirm only if the payment went through." }
function renderPay() {
  const p = pay, rs = n => "Rs " + n, T$ = rs(p.b.total);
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
        h("div", { class: "grow" }, h("div", { class: "fn" }, p.file), h("div", { class: "sub" }, p.pages + " pages")))),
      h("div", { class: "bill" },
        h("div", { class: "lbl", style: "margin:0 0 4px" }, "Bill details"),
        ...p.b.ls.map(l => h("div", { class: "bl" }, h("span", null, l.t, l.d ? h("small", null, l.d) : null), h("b", null, rs(l.a)))),
        h("div", { class: "bl tot" }, h("span", null, "To pay"), h("b", null, T$))),
      h("div", { class: "sub center", "data-s": "pick" }, `Trust based: you pay ${p.who} directly. PrintLoop never touches the money.`)),
    h("div", { class: "bar", "data-s": "pick" },
      h("div", { class: "cartrow" }, h("span", null, "To pay", h("small", null, ` \u00b7 ${p.b.ls.length} item${p.b.ls.length === 1 ? "" : "s"}`)), h("span", null, T$)),
      p.upi
        ? h("div", null, IOS ? h("div", { class: "sub center" }, `Pay ${T$} with UPI via`) : null,
          h("div", { class: "two" }, ...UPI_APPS.map(([n, s]) => h("a", { class: "big", "data-act": "upi", href: upiUrl(p, s) }, IOS ? n : `Pay ${T$} with UPI`))))
        : h("div", { class: "warn" }, `${p.who} hasn\u2019t set a UPI ID. Pay cash.`),
      h("button", { class: "big ghost", "data-act": "cash" }, "Pay cash")),
    h("div", { class: "bar", "data-s": "upi" },
      h("div", { class: "sub center", id: "okh", role: "status" }, "Finish in your UPI app and enter your UPI PIN there. PrintLoop never sees it."),
      h("button", { class: "big green", id: "ok", "data-act": "sure", disabled: true }, "Payment done"),
      h("button", { class: "big ghost", "data-act": "again" }, "Back")),
    h("div", { class: "bar", "data-s": "sure" },
      h("div", { class: "sub center" }, `Confirm only if the money actually left your account for ${p.who}.`),
      h("button", { class: "big green", "data-act": "confirm" }, `Yes, I paid ${T$}`),
      h("button", { class: "big ghost", "data-act": "again" }, "No, not yet")),
    h("div", { class: "bar", "data-s": "cash" },
      h("div", { class: "sub center" }, `Hand ${T$} to ${p.who}, then confirm.`),
      h("button", { class: "big green", "data-act": "confirm" }, `I\u2019ve handed over ${T$}`),
      h("button", { class: "big ghost", "data-act": "again" }, "Back")),
    h("div", { class: "bar", "data-s": "done" }, h("button", { class: "big", "data-act": "pclose" }, "Done")),
  ]);
}

/* ---------- WebRTC: runner phone -> shop PC ---------- */
async function sendAll(dc, files, max) {
  const CH = Math.min(max || 65536, 262144), n = files.length, acks = {}, again = [], resent = new Set(); let wake = null;
  dc.bufferedAmountLowThreshold = 1 << 20; // bigger chunks = far fewer sends; 256 KB is Chrome's cap
  dc.onmessage = e => { // the channel runs both ways: the PC acks each file, or asks for it once more
    let m; try { m = JSON.parse(e.data) } catch (_) { return }
    if (m.t === "ack") acks[m.i] = !!m.ok;
    else if (m.t === "resend" && !resent.has(m.i) && files[m.i]) { resent.add(m.i); again.push(m.i) }
    wake?.();
  };
  const one = async i => {
    const { j, buf } = files[i];
    dc.send(JSON.stringify({ t: "meta", i, n, name: j.file, size: buf.byteLength, pages: j.pages, colour: j.colour, two: j.two, copies: T(j), note: j.note, owner: nm(j.owner) }));
    for (let o = 0; o < buf.byteLength; o += CH) { if (dc.bufferedAmount > 4 << 20) await new Promise(r => dc.onbufferedamountlow = r); dc.send(buf.slice(o, o + CH)); if (o % (CH * 32) === 0) setSt(`Sending ${i + 1}/${n} · ${Math.round(o / buf.byteLength * 100)}%`) }
    dc.send(JSON.stringify({ t: "end", i }));
  };
  try {
    for (let i = 0; i < n; i++) await one(i);
    for (let until = Date.now() + 25000; ;) { // wait for every ack, re-sending what the PC asks for
      if (again.length) { const i = again.shift(); setSt(`Re-sending ${i + 1}/${n}…`); await one(i); until = Date.now() + 25000; continue }
      const got = Object.keys(acks).length;
      if (got >= n || Date.now() > until) break;
      setSt(`Delivered ${Object.values(acks).filter(Boolean).length}/${n}…`);
      await new Promise(r => { wake = r; setTimeout(r, 1000) });
    }
    dc.send(JSON.stringify({ t: "done" }));
    drop?.ws?.close(); // free the room's second seat now, so the next Send to PC can join at once
  } catch (_) { if (drop) drop.exp = 0; return setSt("Connection dropped · tap Send to PC again") }
  const ok = files.filter((_, i) => acks[i]).length;
  if (ok === n) return setSt(`Sent ✓ · ${n}/${n} on the PC · tap Job done after printing`);
  if (drop) drop.exp = 0; // let Send to PC run again for what didn't land
  setSt(`${ok}/${n} on the PC · missing: ${files.filter((_, i) => !acks[i]).map(f => f.j.file).join(", ")} · tap Send to PC again`);
}
async function startSender(files) {
  const [servers, tk] = await Promise.all([ice(), api("/api/ws-ticket", { method: "POST" }).then(d => d?.ticket || "", () => "")]); let pc, met = false;
  const w = new WebSocket(WSB + `/ws/d?code=${drop.code}&role=phone&t=${encodeURIComponent(tk)}`); drop.ws = w;
  // the room only exists while the PC sits in it: no peer within 20 s means its screen is gone
  const lone = setTimeout(() => { if (met || drop?.ws !== w) return; pairCode = ""; drop.exp = 0; w.close(); setSt("The shop PC isn’t connected · reload its screen, then tap Send to PC again") }, 20000);
  w.onmessage = async e => {
    const m = JSON.parse(e.data);
    if (m.t === "peer") {
      met = true; clearTimeout(lone);
      if (pc) pc.close(); setSt("PC found · connecting…");
      pc = new RTCPeerConnection({ iceServers: servers }); const dc = pc.createDataChannel("f"); dc.binaryType = "arraybuffer";
      pc.onicecandidate = ev => ev.candidate && w.send(JSON.stringify({ t: "ice", c: ev.candidate }));
      pc.onconnectionstatechange = () => { if (pc.connectionState === "failed" && drop) { drop.exp = 0; w.close(); setSt("Connection blocked · switch to mobile data, then tap Send to PC again") } };
      dc.onopen = () => sendAll(dc, files, pc.sctp?.maxMessageSize); await pc.setLocalDescription(await pc.createOffer()); w.send(JSON.stringify({ t: "sdp", d: pc.localDescription }));
    } else if (m.t === "sdp" && pc) await pc.setRemoteDescription(m.d);
    else if (m.t === "ice" && pc) try { await pc.addIceCandidate(m.c) } catch (_) { }
    else if (m.t === "left") setSt("PC disconnected");
  };
  w.onerror = () => { clearTimeout(lone); setSt("Couldn’t reach the server · tap Send to PC again") };
  w.onclose = e => { clearTimeout(lone); if (!met && drop?.ws === w && e.code !== 1000 && e.code !== 1005) setSt("The server refused the connection · scan the PC again") };
  w.onopen = () => setSt("Waiting for the PC…");
}
// adopt the PC's code for the whole run, then stream. Reused for later jobs without a second scan.
async function sendTo(code) {
  if (sending) return;
  sending = true;
  try {
    if (drop?.ws) { drop.ws.close(); drop = null }
    toast("Preparing files…");
    const files = [], missing = [];
    await Promise.all(myRun().map(async x => { if (isOrder(x)) return; const r = x.hasfile ? await getFile(x.id) : null, buf = r && await r.arrayBuffer().catch(() => null); buf ? files.push({ j: x, buf }) : missing.push(x.file) })); // parallel: ready after the slowest file, not the sum
    if (!files.length) { close(); return toast("No files left to send. Ask owners to repost.") }
    let err = "";
    const d = await api("/api/drops", { method: "POST", json: { ids: files.map(f => f.j.id), pair: code } }).catch(e => { err = e.message; return null });
    if (!d) { pairCode = ""; return pairSheet(err || "Couldn’t pair with the PC. Scan it again.") }
    pairCode = code;
    drop = { code: d.code, exp: d.exp, ids: myRun().map(x => x.id).sort(), status: "Waiting for the PC…" };
    startSender(files); statusSheet();
    if (missing.length) toast("Skipped, file expired: " + missing.join(", "));
  } finally { sending = false }
}

/* ---------- actions ---------- */
const post = (id, a, json = {}) => api(`/api/jobs/${id}/${a}`, { method: "POST", json });
const getFile = async id => { const r = await fetch(API + "/api/jobs/" + id + "/file", { headers: { Authorization: "Bearer " + token } }).catch(() => null); return r && r.ok ? r : null };
document.addEventListener("click", async e => {
  const t = e.target.closest("[data-act]"); if (!t) return;
  const a = t.dataset.act, id = t.dataset.id, j = jobs.find(x => x.id === id);
  if (a === "close") return close();
  if (a === "pvclose") return pvEl.close();
  if (a === "pv") return previewJob(id);
  if (a === "pvdraft") return draft?.fileObj ? previewFile(draft.fileObj, draft.pages) : null;
  if (a === "theme") { const r = document.documentElement; r.dataset.theme = getComputedStyle(r).colorScheme === "dark" ? "light" : "dark"; try { localStorage.setItem("pl-t", r.dataset.theme) } catch (_) { } return }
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
    const d = await run(() => api("/api/profile", { method: "PUT", json: { name: $("#pn").value, upi: $("#pu").value, branch: pf.branch, yr: pf.yr, sec: pf.sec } }));
    return d ? run(boot) : null;
  }
  if (a === "me") return meSheet();
  if (a === "board") return openBoard();
  if (a === "saveupi") { const d = await run(() => api("/api/profile", { method: "PUT", json: { ...me, upi: $("#mu").value } })); if (d) { me = d.me; close(); toast("UPI ID saved") } return }
  if (a === "logout") return logout();
  if (a === "nav") return setPage(t.dataset.p);
  if (a === "cart") { if (!shopMod) return; if (!cartReady) { shopMod.mountCart(cartEl, { onBack: hideCart }); cartReady = true } return showCart() }
  if (a === "sendorder") return orderSheet();
  if (a === "sendorder2") {
    const m = shopMod; if (!m) return;
    const fd = new FormData();
    fd.append("meta", JSON.stringify({ kind: "order", items: m.getCart().map(i => ({ id: i.id, qty: i.qty })), dueH: 4 }));
    const d = await run(() => api("/api/jobs", { method: "POST", body: fd }));
    if (!d) return;
    m.clear(); close(); await refresh(); return toast(`Sent to the group \u00b7 Rs ${d.amt}`);
  }
  if (a === "add") { draft = { file: "", fileObj: null, pages: 1, due: 4, colour: false, two: true, copies: 1, note: "", busy: false, counting: false }; return addSheet() }
  if (a === "run" || a === "more") {
    if (a === "run" && myRun().length) return showRun()
    picks.clear(); return pickSheet();
  }
  if (a === "back") return hideRun();
  if (a === "set") { draft.note = $("#nt").value; const v = t.dataset.v; draft[t.dataset.k] = t.dataset.k === "due" ? +v : v === "true"; return addSheet() }
  if (/^d[cp][+-]$/.test(a)) { draft.note = $("#nt").value; const k = a[1] === "c" ? "copies" : "pages"; draft[k] = clamp(draft[k] + (a[2] === "+" ? 1 : -1), 1, k === "copies" ? L.maxCopies : L.maxPages); return addSheet() }
  if (a === "send") {
    draft.note = $("#nt").value.trim(); draft.busy = true; addSheet();
    const fd = new FormData();
    fd.append("meta", JSON.stringify({ file: draft.file, pages: draft.pages, dueH: draft.due, colour: draft.colour, two: draft.two, copies: draft.copies, note: draft.note }));
    fd.append("file", draft.fileObj);
    const d = await run(() => api("/api/jobs", { method: "POST", body: fd }));
    if (!d) { draft.busy = false; return addSheet() }
    close(); await refresh(); return toast("Posted to group");
  }
  if (a === "take") {
    const ids = [...picks]; close();
    const d = await run(() => api("/api/jobs/batch", { method: "POST", json: { act: "take", ids } }));
    await refresh();
    if (d && d.failed?.length) toast(`${d.failed.length} job${d.failed.length === 1 ? "" : "s"} already gone`);
    if (myRun().length) showRun()
    return;
  }
  if (a === "share") {
    // a live pairing is only reusable when it already covers the whole run. A job taken after sending was
    // never sent, and finishing the run still marks every taken job printed, so send again instead.
    if (codeCovers(myRun())) return statusSheet();
    return pairCode ? sendTo(pairCode) : pairSheet();
  }
  if (a === "scan") return scanSheet();
  if (a === "typecode") { stopScan(); return typeSheet() }
  if (a === "paircode") { const c = ($("#pcode")?.value || "").replace(/\D/g, ""); return c.length === 6 ? sendTo(c) : toast("Enter the 6 digits shown on the PC") }
  if (a === "cancelask") return open([
    h("h2", null, "Cancel this run?"), h("div", { class: "sub" }, "Jobs go back to the group feed. Owners are told."),
    h("div", { class: "two", style: "margin-top:16px" }, h("button", { class: "big ghost", "data-act": "close" }, "Keep run"), h("button", { class: "big", style: "background:var(--urgent);color:#fff", "data-act": "cancel" }, "Cancel run"))]);
  if (a === "cancel") {
    const ids = myRun().map(x => x.id);
    await run(() => api("/api/jobs/batch", { method: "POST", json: { act: "release", ids } }));
    if (drop?.ws) drop.ws.close(); drop = null; close(); await refresh();
    return hideRun();
  }
  if (a === "pay") return openPay(id);
  if (a === "pclose") return hidePay();
  if (a === "upi") {
    const p = pay; p.mode = "upi"; p.left = false; payStep("upi");
    const k = $("#ok"); if (k) k.disabled = true;
    clearTimeout(p.t);
    p.t = setTimeout(() => {
      if (matchMedia("(pointer:coarse)").matches) { const m = $("#okh"); if (m) m.textContent = "No UPI app opened? Tap Back and pay cash." }
      else unlock();
    }, 8000);
    return;
  }
  if (a === "cash") { pay.mode = "cash"; return payStep("cash") }
  if (a === "sure") return payStep("sure");
  if (a === "again") { clearTimeout(pay.t); return payStep("pick") }
  if (a === "confirm") {
    const p = pay; if (!p || p.busy) return; p.busy = true; t.disabled = true;
    const d = await run(() => post(p.id, "paid", { mode: p.mode })); p.busy = false;
    if (!d) {
      await refresh(); const k = jobs.find(x => x.id === p.id);
      if (!k || k.pays?.[me.id]) payEl.querySelector('[data-act="pclose"]')?.click(); else t.disabled = false;
      return;
    }
    clearTimeout(p.t); payStep("done"); renderPay(); return refresh();
  }
  if (a === "wd") { await run(() => api("/api/jobs/" + id, { method: "DELETE" })); await refresh(); return toast("Withdrawn") }
  if (j && /^m[c][+-]$|^w[c][+-]$/.test(a)) return bump(j, a.slice(0, 2), a[2] === "+" ? 1 : -1);
});
// slide-to-finish (accidental taps can't end a run); Enter/Space on the knob is the keyboard path
async function finishRun() {
  if (finishing) return;
  const ids = myRun().map(x => x.id);
  if (!ids.length) return;
  finishing = true; syncRun();                       // the bar says "Finishing" on the tap, not on the reply
  let d = null;
  try { d = await api("/api/jobs/batch", { method: "POST", json: { act: "printed", ids } }) }
  catch (e) { toast(e.message || "Couldn't finish the job") }
  if (drop?.ws) { drop.ws.close(); drop = null }
  finishing = false;
  if (d) for (const id of d.done) { const j = jobs.find(x => x.id === id); if (j) j.status = "printed" } // move the screen now, reconcile after
  const left = myRun().length;
  if (!left) hideRun();
  sync();
  if (!left && d) toast(d.failed?.length ? `${d.done.length} finished \u00b7 ${d.failed.length} already gone` : "Job done \u00b7 classmates notified");
  await refresh();
}
document.addEventListener("pointerdown", e => {
  const k = e.target.closest("#kn"); if (!k || finishing) return;
  sd = { x: e.clientX, k, d: 0, max: Math.max(0, k.parentNode.clientWidth - k.offsetWidth - 8) };
  k.setPointerCapture(e.pointerId); k.classList.add("drag");
});
// one style write per frame, not one per pointer event
document.addEventListener("pointermove", e => {
  if (!sd) return;
  sd.d = clamp(e.clientX - sd.x, 0, sd.max);
  if (!slideRaf) slideRaf = requestAnimationFrame(() => { slideRaf = 0; if (sd) sd.k.style.transform = `translateX(${sd.d}px)` });
});
const slideEnd = () => {
  if (!sd) return;
  const s = sd; sd = null;
  if (slideRaf) { cancelAnimationFrame(slideRaf); slideRaf = 0 }
  s.k.classList.remove("drag");
  if (s.d >= s.max * .9) { s.k.style.transform = `translateX(${s.max}px)`; finishRun() }
  else s.k.style.transform = "";
};
document.addEventListener("pointerup", slideEnd);
document.addEventListener("pointercancel", slideEnd);
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && !sh.open && !pvEl.open && pay) payEl.querySelector('[data-act="pclose"]')?.click();
  if (e.target.id === "kn" && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); finishRun() }
  if (e.target.dataset?.act === "board" && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); e.target.click() }
});
document.addEventListener("change", async e => {
  if (e.target.id === "fi" && e.target.files[0]) {
    const f = e.target.files[0];
    if (f.size > L.maxFile) return toast("Max " + Math.round(L.maxFile / 1048576) + " MB");
    draft.note = $("#nt")?.value ?? draft.note;
    draft.file = f.name; draft.fileObj = f; draft.pages = 1; draft.counting = /pdf$/i.test(f.name); addSheet();
    const d = draft, n = await countPages(f);
    if (draft === d) { d.pages = n; d.counting = false; if (sh.open) addSheet() }
  }
  if (e.target.dataset.act === "pk") { const i = e.target.dataset.id; e.target.checked ? picks.add(i) : picks.delete(i); pickSheet() }
});
// confirm unlocks only after the person really left for the UPI app and came back (a PC has no UPI app, so it unlocks after 8s there)
document.addEventListener("visibilitychange", () => {
  if (pay?.step === "upi") { if (document.hidden) pay.left = true; else if (pay.left) unlock() }
  if (!document.hidden && me) kick();
});
addEventListener("hashchange", async () => {
  if (location.hash === "#shop" || location.hash === "") return location.reload();
  const h = new URLSearchParams(location.hash.slice(1));
  if ((h.has("login") || h.has("autherr")) && !(await finishLogin(h))) start();
});
addEventListener("offline", () => { online = false; syncHead(); toast("You\u2019re offline") });
addEventListener("online", () => { toast("Back online"); kick(); if (!ws) connect() });
setInterval(() => { if (me && !document.hidden && !sh.open && !pay) refresh() }, 45000);
try { if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => { }) } catch (_) { } // private mode can throw here; never take the app down with it
(async () => {
  if (location.hash === "#shop") return (await import("./shop.js")).shopView();
  const h = new URLSearchParams(location.hash.slice(1));
  if ((h.has("login") || h.has("autherr")) && await finishLogin(h)) return;
  start();
})();
