// desk.js — the counter's own screen.
//
// Not part of the student PWA. That app is a phone app: a feed, a tab bar, a bottom sheet, a thumb reaching the top
// of the screen. This is a terminal next to a printer and a UPI phone, and it answers three questions all day: what
// came in, what is paid, what is still on the counter.
//
// 7.4.0 — the shop is now the *receiver*, not the gatekeeper. A student pays first and the order arrives already
// paid; the desk's only lever over it is "payment not received", which hands the file straight back. And a batch is
// one document per printer: colour and A3 cannot come out of the same run as black-and-white A4, so they are never
// clubbed. The cover sheet carries the setting the operator has to put on the machine.
import { pickupCode, sheetsOf, money, pl } from "./core.js";
import { tr, LANG, LANGS, setLang } from "./i18n.js";
import { mergeBatch, printerOf, batchCode } from "./desk-pdf.js";

const API = (globalThis.PL && globalThis.PL.API) || "";
const TK = "pl-desk-tk";
const PDFLIB = "https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js";
const $ = s => document.querySelector(s);

const el = (t, a = {}, ...k) => {
  const n = document.createElement(t);
  // attrs may be null: a wrapper element with no attributes is written el("div", null, …) all over this file
  for (const [k2, v] of Object.entries(a || {})) if (v != null && v !== false) n.setAttribute(k2, v);
  for (const c of k.flat()) if (c != null) n.append(c.nodeType ? c : document.createTextNode(tr(String(c))));
  return n;
};
const spec = o => [
  pl(o.pages, "page"),
  pl(o.copies, "copy"),
  o.colour ? "Colour" : "B&W",
  o.two ? "2-sided" : "1-sided",
  o.size && o.size !== "A4" ? o.size : null,
].filter(Boolean).join(" \u00b7 ");
const stateWord = s => s === "q" ? "Unpaid" : s === "paid" ? "Paid" : s === "collecting" ? "At counter" : "Printed";

let tk = "";
try { tk = localStorage.getItem(TK) || "" } catch (_) { }
let board = null, tab = "all", busy = "", timer = 0, err = "", lastIds = "", loadSeq = 0;
let ws = null, wsTries = 0, wsTimer = 0, wsLive = false;
const clock = () => new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
// 7.36.0 — a due time on the incoming strip. Same shape as the clock, so the two read as one screen.
const at = ts => new Date(ts).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });

// ---- talking to the worker ---------------------------------------------------
async function call(path, o = {}) {
  const h = { ...(o.headers || {}) };
  if (tk) h.authorization = "Bearer " + tk;
  if (o.json) { h["content-type"] = "application/json"; o.body = JSON.stringify(o.json) }
  const r = await fetch(API + path, { ...o, headers: h, cache: "no-store" });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && tk) signOut(true);
  if (!r.ok) throw new Error(d.error || "Request failed (" + r.status + ")");
  return d;
}

const fileOf = async id => {
  const r = await fetch(API + "/api/desk/file?id=" + encodeURIComponent(id), { headers: { authorization: "Bearer " + tk }, cache: "no-store" });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "Could not open the file");
  return r.blob();
};

function toast(t, act) {
  let n = $("#toast");
  if (!n) { n = el("div", { id: "toast", role: "status", "aria-live": "polite" }); document.body.append(n) }
  n.replaceChildren(el("span", null, t));
  // 7.16.0 — one optional action, for the things that settle an order. A hand-over is one tap and it used to be
  // final; this is the six seconds in which it is not.
  if (act) {
    const b = el("button", { class: "tact" }, act.label);
    b.onclick = () => { n.classList.remove("on"); clearTimeout(toast.t); act.fn() };
    n.append(b);
  }
  n.classList.add("on");
  clearTimeout(toast.t); toast.t = setTimeout(() => n.classList.remove("on"), act ? 6000 : 2800);
}

// a counter has a queue behind it and nobody watching the screen: one soft chime when something lands
function chime() {
  try {
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    const a = new C(), o = a.createOscillator(), g = a.createGain();
    o.type = "sine"; o.frequency.value = 880;
    g.gain.setValueAtTime(.0001, a.currentTime);
    g.gain.exponentialRampToValueAtTime(.1, a.currentTime + .02);
    g.gain.exponentialRampToValueAtTime(.0001, a.currentTime + .3);
    o.connect(g).connect(a.destination); o.start(); o.stop(a.currentTime + .31);
    setTimeout(() => a.close(), 600);
  } catch (_) { }
}

function signOut(silent) {
  if (!silent && tk) call("/api/desk/out", { method: "POST" }).catch(() => { });
  tk = ""; try { localStorage.removeItem(TK) } catch (_) { }
  clearInterval(timer); timer = 0; board = null; err = "";
  try { ws?.close() } catch (_) { } ws = null; clearTimeout(wsTimer);
  chooser({ focus: "pin" });
}

/* The live channel. 7.5.0 — the board used to poll every five seconds, which is 17,280 requests a day from a screen
   that is idle most of the time. The socket carries the change the moment it happens; the poll is now a 30-second
   reconciliation for the case where the socket is down (a proxy that eats WebSockets, a sleeping PC). */
async function live() {
  if (!tk) return;
  // the staff key stays in the header; the socket URL carries a one-use, two-minute ticket
  try { const { ticket } = await call("/api/desk/ticket", { method: "POST" }); if (!tk) return; ws = new WebSocket(API.replace(/^http/, "ws") + "/ws/desk?t=" + ticket) }
  catch (_) { return wsRetry() }
  ws.onopen = () => { wsTries = 0; if (!wsLive) { wsLive = true; render() } };
  // an event is a hint, not a payload: one debounced reload for a burst of them
  ws.onmessage = ev => {
    clearTimeout(wsTimer); wsTimer = setTimeout(() => { if (!busy) load() }, 250);
    // 8.1.3 — a runner said their files never reached them: the order is back on the board, and this says why
    try { const m = JSON.parse(ev.data || "{}"); if (m.k === "shop-help") toast("A runner says the paper never reached them \u00b7 it is back on the counter"); } catch (_) { }
  };
  ws.onclose = () => { ws = null; if (wsLive) { wsLive = false; render() } wsRetry() };
  ws.onerror = () => { };
}
const wsRetry = () => { if (!tk) return; clearTimeout(wsTimer); wsTimer = setTimeout(live, Math.min(30000, 1000 * 2 ** Math.min(++wsTries, 5)) + Math.random() * 500) };

// ---- the shop door's PIN, inline on the landing -------------------------------
// 7.8.1 — this used to be its own screen: a centred field with nothing else on it, reached only after the board had
// been told to render and found no key. The landing has the field where the door is now, so signing in is one screen
// and one tap from the URL, and the "bland" half of the page is the shop's own way in.
function wirePin() {
  const inp = $("#pin"), go = $("#pingo"), msg = $("#pinmsg");
  if (!inp || inp.dataset.wired) return;
  inp.dataset.wired = "1";
  inp.oninput = () => { go.disabled = !inp.value.trim() };
  const submit = async () => {
    const pin = inp.value.trim(); if (!pin) return;
    go.disabled = true; go.textContent = "Checking\u2026";
    try {
      const d = await call("/api/desk/login", { method: "POST", json: { pin } });
      tk = d.token; try { localStorage.setItem(TK, tk) } catch (_) { }
      inp.value = ""; go.textContent = "Open \u2192"; if (msg) { msg.classList.remove("bad"); msg.textContent = "Set on the deployment as DESK_PIN." }
      startDesk();
    } catch (e) {
      if (msg) { msg.textContent = e.message; msg.classList.add("bad") }
      go.disabled = false; go.textContent = "Open \u2192";
    }
  };
  go.onclick = submit;
  inp.onkeydown = e => { if (e.key === "Enter") submit() };
}

// ---- the board --------------------------------------------------------------
const RANK = { collecting: 0, paid: 1, q: 2, printed: 3 };
const allOrders = () => (board?.groups || []).flatMap(g => g.orders.map(o => ({ ...o, gid: g.gid, gname: g.name })));

/* The search field is built once and moved, never rebuilt: a fresh <input> comes with its caret at position 0, so
   rebuilding it on every keystroke typed the query backwards. Typing repaints the list only. */
const closeMenus = () => { try { if (menuEl?.matches(":popover-open")) menuEl.hidePopover() } catch (_) { } };

const searchEl = el("input", { type: "search", id: "q", placeholder: "File, student or code", autocomplete: "off", spellcheck: "false", "aria-label": "Filter orders" });
const query = () => searchEl.value.trim().toLowerCase();
const matches = o => !query() || (o.file + " " + o.owner.name + " " + (o.gname || "") + " " + pickupCode(o.id)).toLowerCase().includes(query());
// class filter. Group names are YEAR-BRANCH-DIV; the lists come from the server so they are edited in one place.
const pick = ["", "", ""];
let cls = { years: ["FE", "SE", "TE", "BE"], branches: ["COMP", "IT", "EXTC", "MECH", "AIDS"], divs: ["A", "B", "C", "D"] };
call("/api/config").then(c => { if (c.years) { cls = c; if (tk) render() } }).catch(() => { });
const inClass = name => { const p = String(name || "").split(/\s*[·-]\s*/); return pick.every((v, i) => !v || p[i] === v) };
const chipRows = () => el("div", { class: "chiprows" }, ...[cls.years, cls.branches, cls.divs].map((list, i) =>
  el("div", { class: "chiprow", role: "group", "aria-label": ["Year", "Branch", "Division"][i] },
    el("span", { class: "chiplabel" }, ["Year", "Branch", "Div"][i]), ...list.map(v =>
      el("button", { class: "fchip", "data-chip": i + "|" + v, "aria-pressed": pick[i] === v ? "true" : "false" }, v)))));
const inTab = o => tab === "all" || (tab === "new" ? o.state === "q" : tab === "paid" ? o.state === "paid" : o.state === "printed" || o.state === "collecting");

/* One action per row.
   ---------------------------------------------------------------------------------------------
   7.15.0 — a paid row used to carry three filled buttons in three different colours (blue "Printed", red
   "Not received", violet "Print"), next to a green batch button, next to a green "Handed over". Five colours and no
   order of operations: the shopkeeper had to work out which of them was the next thing to do, every row.
   Now every row offers exactly one button — the next step — in the one accent colour, and everything rare or
   destructive lives behind the three dots. State is a hairline and a word, not a button. */
const ICO = {
  print: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 8V3h10v5M7 18H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M7 14h10v7H7z"/></svg>',
  hand: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12.5l5 5L20 6.5"/></svg>',
  cash: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.6"/></svg>',
  dots: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></svg>',
};
const ico = k => { const n = el("span", { class: "ico" }); n.innerHTML = ICO[k]; return n };
const icon = (k, label, props) => el("button", { class: "ib", "aria-label": label, title: label, ...props }, ico(k));

// what this order needs next, and nothing else
const NEXT = {
  q: { k: "cash", mark: "paid", label: "Payment in" },
  paid: { k: "print", print: true, label: "Print" },
  printed: { k: "hand", mark: "collected", label: "Hand over" },
  collecting: { k: "hand", mark: "collected", label: "Hand over" },
};

/* The rare and the destructive: one menu, not three buttons in the row.
   7.15.1 — it used to be a child of the row, so the list's `overflow:hidden` cut it off and the last item was
   unreachable. It is one popover now: the top layer, above every card, immune to any ancestor's overflow, and
   light-dismissed by the browser. It springs open from the corner of the button it came from. */
function menuItems(o) {
  const items = [];
  if (o.state === "paid" && !o.runner) items.push({ t: "Payment didn't arrive \u00b7 send it back", act: "dispute", id: o.id, danger: true });
  if (o.state === "printed" || o.state === "collecting") {
    items.push({ t: "Print again", act: "printone", id: o.id });
    // 7.16.0 — a cancelled batch, or a jam: back to the queue instead of claiming paper that is not there
    items.push({ t: "Not printed?", act: "requeue", id: o.id, danger: true });
  }
  if (o.state === "q") items.push({ t: "Send back to the class", act: "cancel", id: o.id, danger: true });
  items.push({ t: "Open the file", act: "open", id: o.id });
  return items;
}

let menuEl = null, menuRow = "";
function openMenu(btn, o) {
  if (!menuEl) { menuEl = el("div", { id: "rowmenu", popover: "auto", role: "menu" }); document.body.append(menuEl) }
  const wasOpen = menuEl.matches(":popover-open");
  // 7.15.2 — the second row's dots used to just close the first row's menu, so switching rows took two taps.
  // Same row closes; a different row moves the menu and replays the open.
  if (wasOpen && menuRow === o.id) { menuEl.hidePopover(); return }
  menuRow = o.id;
  if (wasOpen) menuEl.hidePopover();
  menuEl.replaceChildren(...menuItems(o).map(i => el("button", { class: "mi" + (i.danger ? " danger" : ""), role: "menuitem", "data-mi": i.act, "data-id": i.id }, i.t)));
  // place it under the button, right-aligned; flip above when the row is near the bottom of the window
  const r = btn.getBoundingClientRect(), w = 216;
  const below = r.bottom + 6, flip = below + 150 > innerHeight;
  menuEl.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + "px";
  menuEl.style.top = (flip ? Math.max(8, r.top - 6 - 150) : below) + "px";
  menuEl.style.setProperty("--ox", "calc(100% - 18px)");
  menuEl.style.setProperty("--oy", flip ? "100%" : "0%");
  menuEl.showPopover();
}

function row(o) {
  const next = NEXT[o.state];
  const act = [];
  if (next) {
    const props = next.print ? { "data-printone": o.id } : { "data-mark": next.mark, "data-id": o.id };
    const wait = next.print && busy === o.id;
    act.push(el("button", { class: "go-btn" + (wait ? " wait" : ""), disabled: next.print && busy ? "" : null, "aria-busy": wait ? "true" : null, "aria-label": next.label + " \u2014 " + o.file, title: next.label, ...props },
      wait ? el("span", { class: "spin" }) : ico(next.k), el("span", null, wait ? "Preparing\u2026" : next.label)));
  }
  act.push(icon("dots", "More \u2014 " + o.file, { "data-menu": o.id, "aria-expanded": "false" }));
  return el("div", { class: "row", "data-s": o.state },
    el("div", { class: "main" },
      el("div", { class: "file" }, o.file),
      el("div", { class: "spec" }, spec(o), " \u00b7 ", pl(sheetsOf(o), "sheet")),
      el("div", { class: "who" }, (o.owner.name || "Student") + (o.owner.batch ? " \u00b7 batch " + o.owner.batch : "") + " \u00b7 " + o.gname),
      o.runner ? el("div", { class: "who" }, "Run \u00b7 " + o.runner + " pays at counter") : null,
      o.state === "paid" && o.by ? el("div", { class: "ref" + (o.by < Date.now() ? " late" : "") }, o.by < Date.now() ? "Late" : Math.ceil((o.by - Date.now()) / 60000) + "m left") : null,
      o.note ? el("div", { class: "who" }, "\u201c" + o.note + "\u201d") : null,
      o.utr ? el("div", { class: "ref" }, "UPI " + o.utr + (o.dup ? " \u00b7 also on another order" : ""))
        : (o.state === "paid" && !o.runner ? el("div", { class: "ref warn" }, "no UPI reference \u2014 check your phone") : null)),
    el("div", { class: "code", title: "The code the student reads out" }, pickupCode(o.id)),
    el("div", { class: "amount" }, money(o.amount)),
    el("div", { class: "state" }, o.runner && o.state === "paid" ? "Queued" : stateWord(o.state)),
    el("div", { class: "acts" }, ...act));
}

/* A class is split by printer, not by student: colour and A3 cannot come out of the same run as black-and-white
   A4, so they are never clubbed into one document. The key is the setting, and the header says what to put on the
   machine before the first page comes out. */
function buckets(g) {
  const rows = g.orders.filter(o => inClass(g.name) && inTab(o) && matches(o)).map(o => ({ ...o, gname: g.name, gid: g.gid }));
  const map = new Map();
  for (const o of rows) {
    const k = printerOf(o);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(o);
  }
  return [...map.entries()]
    .map(([printer, list]) => ({ printer, list: list.sort((a, b) => RANK[a.state] - RANK[b.state] || a.at - b.at) }))
    .sort((a, b) => a.printer.localeCompare(b.printer));
}

function classBlock(g) {
  const bs = buckets(g);
  if (!bs.length) return null;
  const all = bs.flatMap(b => b.list);
  return el("section", { class: "class" },
    el("div", { class: "class-head" },
      el("h2", null, g.name || "Class"),
      el("span", { class: "meta" }, pl(all.length, "order") + " \u00b7 "
        + pl(all.reduce((s, o) => s + sheetsOf(o), 0), "sheet") + " \u00b7 " + money(all.reduce((s, o) => s + o.amount, 0)))),
    ...bs.map(b => {
      const paid = b.list.filter(o => o.state === "paid");
      const key = g.gid + "|" + b.printer;
      return el("div", { class: "bucket" },
        el("div", { class: "bucket-head" },
          el("span", { class: "printer" }, b.printer),
          el("span", { class: "meta" }, pl(b.list.length, "file") + " \u00b7 " + paid.length + " paid"),
          el("div", { class: "go" },
            // the same violet, the same printer, as the row's own button: one action, one look
            el("button", { class: "go-btn" + (busy === key ? " wait" : ""), "data-print": key, disabled: busy || !paid.length ? "" : null },
              busy === key ? el("span", { class: "spin" }) : ico("print"), el("span", null, busy === key ? "Preparing\u2026" : paid.length ? "Print " + pl(paid.length, "file") : "Nothing paid")))),
        el("div", { class: "list" }, ...b.list.map(row)));
    }));
}

// rows only: what a keystroke and a tab both need, and nothing else
function paint() {
  const host = $("#list"); if (!host) return;
  const blocks = (board?.groups || []).map(classBlock).filter(Boolean);
  host.replaceChildren(...(blocks.length ? blocks : [el("div", { class: "empty" },
    board ? (query() || tab !== "all" || pick.some(Boolean) ? "Nothing matches that." : "Nothing in the queue. Orders land here the moment a student sends a file.")
      : err ? "Can't reach the server. Trying again every 30 seconds." : "Loading\u2026")]));
}

const TABS = [["all", "Everything"], ["new", "Unpaid"], ["paid", "To print"], ["printed", "Counter"]];

function render() {
  if (!tk) return;   // the landing owns the signed-out state now
  // the filter is moved, not rebuilt, and a moved input loses focus: a repaint mid-word took the keyboard away
  const typing = document.activeElement === searchEl, [a, b] = [searchEl.selectionStart, searchEl.selectionEnd];
  const st = board?.stats || { queued: 0, paid: 0, printed: 0, here: 0, money: 0, sheets: 0 };
  $("#app").replaceChildren(...[
    el("div", { class: "top" },
      el("div", { class: "brand" }, board?.name || "Shop desk", el("small", null, "PrintLoop \u00b7 counter")),
      el("div", { class: "spacer" }),
      el("div", { class: "stats" },
        el("div", { class: "tile p" }, el("span", null, "Paid \u00b7 to print"), el("b", null, st.paid)),
        el("div", { class: "tile r" }, el("span", null, "On the counter"), el("b", null, st.printed)),
        el("div", { class: "tile" }, el("span", null, "Paid in"), el("b", null, money(st.money)), el("i", null, pl(st.sheets, "sheet")))),
      el("div", { class: "spacer" }),
      el("div", { class: "status" + (err || !wsLive ? " off" : "") }, el("i"), err ? "no connection" : wsLive ? "live" : "reconnecting"),
      el("div", { class: "sep" }),
      el("div", { class: "clock", id: "clock" }, clock()),
      el("div", { class: "sep" }),
      el("div", { class: "seg" }, ...LANGS.map(([v, l]) => el("button", { "data-lang": v, "aria-pressed": LANG === v ? "true" : "false" }, l))),
      el("button", { class: "txt", "data-act": "out" }, "Sign out")),
    err ? el("div", { class: "err", role: "alert" }, err) : null,
    // 7.36.0 — the class's prints on their way here in someone's bag. None of it is paid to the shop, so it is not
    // an order and never joins the list below: it is the counter's day in paper, and the point of it is that the
    // twenty-eight-page job can go on the machine before the runner walks in.
    board?.incoming ? el("div", { class: "incoming", role: "status" },
      el("div", { class: "inc-head" },
        el("b", null, "Coming in"),
        el("span", { class: "inc-n" }, pl(board.incoming.n, "print") + " \u00b7 " + pl(board.incoming.sheets, "sheet")),
        el("span", { class: "inc-when" }, board.incoming.late
          ? pl(board.incoming.late, "print") + " already late"
          : "next " + at(board.incoming.next)))) : null,
    el("div", { class: "toolbar" },
      el("div", { class: "seg", role: "group", "aria-label": "Filter" },
        ...TABS.map(([k, l]) => el("button", { "data-tab": k, "aria-pressed": tab === k ? "true" : "false" }, l))),
      el("label", { class: "field" }, searchEl, el("kbd", null, "/"))),
    chipRows(),
    el("div", { id: "list" }),
    // 7.24.1 — the board is newest-first and capped, so a full board is a cut, not a filter: say which end was cut.
    board?.truncated ? el("div", { class: "hint", role: "status" }, "Showing the newest 300 orders \u2014 older ones that were never collected are not on this list.") : null,
  ].filter(Boolean));
  if (typing) { searchEl.focus(); searchEl.setSelectionRange(a, b) }
  paint();
}

async function load() {
  const my = ++loadSeq;   // a poll, a socket hint and a refocus can overlap: only the newest reply paints
  try {
    const d = await call("/api/desk/board");
    if (my !== loadSeq) return;
    const ids = d.groups.flatMap(g => g.orders.map(o => o.id)).sort().join(",");
    // any id not seen before, not a longer list: one order in and one out in the same poll is still news
    const old = new Set(lastIds.split(","));
    if (board && ids.split(",").some(id => id && !old.has(id))) chime();
    lastIds = ids;
    // the same board, again: repaint nothing. Most polls on a quiet morning are this.
    const same = board && d.stamp && d.stamp === board.stamp && !err;
    board = d; err = "";
    if (same) { const c = $("#clock"); if (c) c.textContent = clock(); paint(); return }
  } catch (e) { if (my !== loadSeq) return; err = e.message }
  render();
}

function start() {
  clearInterval(timer);
  load();
  // a counter screen is left open for hours: poll only while it is the tab in front, and say so when it fails
  live();
  timer = setInterval(() => { if (document.visibilityState === "visible" && !busy) load() }, 30000);
}
// once, not per sign-in: start() runs on every login and each run used to stack another listener
document.addEventListener("visibilitychange", () => { if (tk && document.visibilityState === "visible") load() });

// ---- moving an order --------------------------------------------------------
async function mark(list, to, note, act) {
  try {
    const d = await call("/api/desk/mark", { method: "POST", json: { ids: list, to } });
    toast(note || ({ paid: "Money in \u00b7 ready to print", printed: "Printed \u00b7 on the counter", collected: "Handed over", cancel: "Sent back to the class" }[to])
      + (d.changed < list.length ? " (" + d.changed + "/" + list.length + ")" : ""), act);
    await load();
    return d;
  } catch (e) { toast(e.message); return null }
}

async function dispute(id, name) {
  try {
    const d = await call("/api/desk/dispute", { method: "POST", json: { ids: [id] } });
    toast(d.changed ? "Sent back \u00b7 " + name + " was told to pay again" : "That order had already moved");
    await load();
  } catch (e) { toast(e.message) }
}

/* 7.15.0 — handing over used to open a sheet and ask the shopkeeper to type the student's four digits. Nobody at a
   counter does that: the student reads the number, the shopkeeper looks at the row, the paper changes hands. The
   code is on the row for exactly that reason; typing it back in was a second handshake for a check a human had
   already done by eye. One tap now. */
async function handOver(o) {
  const d = await mark([o.id], "collected", "Handed over \u00b7 " + (o.owner.name || "student"));
  if (!d || !d.changed) return;
  toast("Handed over \u00b7 " + (o.owner.name || "student"), {
    label: "Undo",
    fn: async () => {
      try {
        // 8.1.16 — the server refuses a print whose file went with the hand-over; say so instead of claiming it is back
        const u = await call("/api/desk/undo", { method: "POST", json: { ids: [o.id] } });
        await load();
        toast(u.changed ? "Back on the counter" : "That order can't be put back \u2014 its file is gone");
      } catch (e) { toast(e.message) }
    },
  });
}

function showSheet(node) {
  let s = $("#sheet");
  if (!s) { s = el("div", { id: "sheet", class: "backdrop" }); document.body.append(s); s.onclick = e => { if (e.target === s) closeSheet() } }
  if (!s.classList.contains("on")) opener = document.activeElement;
  // a dialog for assistive tech, named by its heading; focus goes in so Tab and Enter act on it, not on the board behind
  node.setAttribute("role", "dialog"); node.setAttribute("aria-modal", "true");
  const h = node.querySelector("h2"); if (h) { h.id = "sheet-h"; node.setAttribute("aria-labelledby", "sheet-h") }
  s.replaceChildren(node); s.classList.add("on");
  node.querySelector("input, button")?.focus();
}
function closeSheet() {
  const s = $("#sheet");
  if (s) { s.classList.remove("on"); s.replaceChildren() }
  // back to the button that opened it (the board repaints, so it may be gone: then nothing, as before)
  if (opener?.isConnected) opener.focus();
  opener = null;
}

/* Printing. 7.4.0 — this is the legacy shop PC's own trick, which the desk did not have: the merged PDF goes into a
   hidden iframe and that frame calls print(). A window.open() after an await is a blocked pop-up; an iframe that
   has already loaded is not, and the print dialog opens on its own. */
function printPdf(blob) {
  let ready; const opened = new Promise(r => { ready = r; setTimeout(r, 15000) });
  const url = URL.createObjectURL(blob), fr = document.createElement("iframe");
  fr.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  fr.src = url;
  // the PDF viewer needs a beat after load, or the dialog opens on a blank page
  fr.onload = () => setTimeout(() => { try { fr.contentWindow.focus(); fr.contentWindow.print() } catch (_) { } ready() }, 700);
  document.body.append(fr);
  // 7.16.0 — the frame and its blob used to live for two minutes. They are done when the dialog closes.
  fr.contentWindow?.addEventListener?.("afterprint", () => setTimeout(() => { fr.remove(); URL.revokeObjectURL(url) }, 1500), { once: true });
  setTimeout(() => { fr.remove(); URL.revokeObjectURL(url) }, 120000);   // and never longer than that
  return opened;
}

// ---- the batch: one document, one print ---------------------
let LIB = null;
const loadLib = () => LIB || (LIB = window.PDFLib ? Promise.resolve(window.PDFLib) : new Promise((res, rej) => {
  const s = document.createElement("script");
  // the same pin and SRI hash as pages/tools.js: the desk holds a staff key that opens every shop order's file
  s.src = PDFLIB; s.integrity = "sha384-weMABwrltA6jWR8DDe9Jp5blk+tZQh7ugpCsF3JwSA53WZM9/14PjS5LAJNHNjAI"; s.crossOrigin = "anonymous";
  s.onload = () => res(window.PDFLib);
  s.onerror = () => { LIB = null; rej(new Error("Couldn't load the PDF engine \u2014 check this PC's connection")) };
  document.head.appendChild(s);
}));

async function printOne(o) {
  busy = o.id; render();
  try {
    const lib = await loadLib();
    const { bytes, merged, failed } = await mergeBatch(lib, {
      name: board?.name, group: { name: o.gname, batch: o.owner?.batch }, orders: [o], printer: printerOf(o),
      getBytes: fileOf, withCover: false,
    });
    if (!merged) return nothingToPrint(failed);
    await printPdf(new Blob([bytes], { type: "application/pdf" }));
    if (o.state === "paid") confirmPrinted([o.id], o.file);
  } catch (e) { toast(e.message) }
  // finally: an early return (nothing to print) used to leave `busy` set, and a busy desk skips every reload
  finally { busy = ""; render() }
}

// the browser never says whether the print dialog was cancelled, so ask. Closing this leaves the rows unprinted.
function confirmPrinted(list, what) {
  const no = el("button", { class: "b quiet" }, "No, cancelled"), yes = el("button", { class: "b" }, "Yes, printed");
  no.onclick = () => closeSheet();
  yes.onclick = () => { closeSheet(); mark(list, "printed", "Printed \u00b7 on the counter") };
  showSheet(el("div", { class: "sheet" },
    el("h2", null, "Did it print?"),
    el("div", { class: "sub" }, what),
    el("div", { class: "row2" }, no, yes)));
}

// a batch that could not read anything must say so instead of sending a cover sheet to the printer
function nothingToPrint(failed) {
  showSheet(el("div", { class: "sheet" },
    el("h2", null, "Nothing to print"),
    el("div", { class: "sub" }, "The file could not be read as a document, so no pages were built."),
    el("div", { class: "hint" }, failed.map(f => f.file + " \u2014 " + f.error).join("\n")),
    el("div", { class: "row2" }, el("button", { class: "b quiet", "data-close": "" }, "Close"))));
}

async function printBatch(gid, printer) {
  const g = (board?.groups || []).find(x => x.gid === gid);
  if (!g) return;
  const list = g.orders.map(o => ({ ...o, gname: g.name, gid: g.gid }))
    // the same filter the button counted: with a search on, "Print 1 file" used to print every paid file of the printer
    .filter(o => o.state === "paid" && printerOf(o) === printer && inClass(g.name) && inTab(o) && matches(o));
  if (!list.length) return toast("Nothing paid for " + printer + " yet");
  const key = gid + "|" + printer;
  busy = key; render();
  try {
    const lib = await loadLib();
    const code = batchCode(list.map(o => o.id));
    const { bytes, merged, failed } = await mergeBatch(lib, {
      name: board?.name, group: g, orders: list, printer, getBytes: fileOf, code,
      // 7.15.1 — Print all sends the files and nothing else. The cover sheet read as a bill at the front of the stack
      // and cost a sheet of paper; the codes, sheets and prices are already on the desk rows.
      withCover: false,
    });
    // 7.6.0 — a batch that merged nothing used to print the cover sheet and look like a bill. It stops here.
    if (!merged) return nothingToPrint(failed);
    if (failed.length) toast(pl(failed.length, "file") + " skipped \u2014 " + failed[0].file);
    await printPdf(new Blob([bytes], { type: "application/pdf" }));
    const sent = list.filter(o => !failed.some(f => f.id === o.id)).map(o => o.id);
    confirmPrinted(sent, pl(merged, "file") + " \u00b7 batch " + code);
  } catch (e) { toast(e.message) }
  finally { busy = ""; render() }
}

// ---- wiring -----------------------------------------------------------------
document.addEventListener("click", async e => {
  const t = e.target.closest("[data-act],[data-tab],[data-mark],[data-print],[data-printone],[data-close],[data-menu],[data-mi],[data-chip],[data-lang]");
  // a tap anywhere else puts the three-dot menu away
  if (!t) { closeMenus(); return }
  if (t.dataset.close != null) return closeSheet();
  if (t.dataset.act === "out") return signOut();
  if (t.dataset.lang) return setLang(t.dataset.lang);
  if (t.dataset.chip) {
    const [i, v] = t.dataset.chip.split("|"); pick[i] = pick[i] === v ? "" : v;
    return render();
  }
  if (t.dataset.tab) {
    tab = t.dataset.tab;
    for (const b of document.querySelectorAll("[data-tab]")) b.setAttribute("aria-pressed", b.dataset.tab === tab ? "true" : "false");
    return paint();
  }
  if (t.dataset.mark === "collected") {
    const o = allOrders().find(x => x.id === t.dataset.id);
    if (o) return handOver(o);
  }
  if (t.dataset.mark) return mark([t.dataset.id], t.dataset.mark);
  if (t.dataset.printone) {
    const o = allOrders().find(x => x.id === t.dataset.printone);
    return o ? printOne(o) : toast("That order moved");
  }
  if (t.dataset.print) { const [gid, printer] = t.dataset.print.split("|"); return printBatch(gid, printer) }
  // the three dots: one popover, positioned against the button it came from
  if (t.dataset.menu) {
    const o = allOrders().find(x => x.id === t.dataset.menu);
    if (o) openMenu(t, o);
    return;
  }
  if (t.dataset.mi) {
    const id = t.dataset.id, act = t.dataset.mi;
    closeMenus();
    if (act === "open") return openFile(id);
    if (act === "printone") { const o = allOrders().find(x => x.id === id); return o ? printOne(o) : toast("That order moved") }
    if (act === "dispute") { const o = allOrders().find(x => x.id === id); return dispute(id, o ? (o.owner.name || "the student") : "the student") }
    if (act === "cancel") return mark([id], "cancel");
    if (act === "requeue") return mark([id], "paid", "Back in the queue \u00b7 not printed");
  }
});

// typing repaints rows, never the field
searchEl.addEventListener("input", () => paint());

// the counter has no hand free: / focuses the filter, Esc clears it or closes the sheet
document.addEventListener("keydown", e => {
  const sh = $("#sheet.on");
  if (sh && e.key === "Tab") {   // keep Tab inside the open sheet
    const f = [...sh.querySelectorAll("input, button:not(:disabled)")];
    if (!f.length) return e.preventDefault();
    const at = f.indexOf(document.activeElement);
    if (e.shiftKey ? at <= 0 : at === f.length - 1) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus() }
    return;
  }
  if (e.key === "Escape") {
    if ($("#sheet") && $("#sheet").classList.contains("on")) return closeSheet();
    if (searchEl.value) { searchEl.value = ""; paint() }
    searchEl.blur(); return;
  }
  if (e.key === "/" && document.activeElement !== searchEl && document.activeElement.tagName !== "INPUT") {
    e.preventDefault(); searchEl.focus();
  }
});

/* ---- which counter is this? ------------------------------------------------
   7.8.0 — /desk.html used to be the shop's board and nothing else. The old #shop screen still exists and still works
   (a QR, six digits, a peer-to-peer transfer, print), and a student who wants to print something themselves has no
   reason to lose it. So the page asks first: two cards, one each, and the choice rides in the URL so a bookmark
   goes straight in. The student half is that old screen in a frame — same document, same code, nothing re-done. */
const MODE = (new URLSearchParams(location.search).get("as") || "").toLowerCase();

function chooser(opts = {}) {
  $("#choose").hidden = false;
  $("#app").hidden = true;
  $("#student").hidden = true;
  $("#back").hidden = true;
  wirePin();
  if (opts.focus) setTimeout(() => $("#pin")?.focus(), 60);
}

function startStudent() {
  $("#choose").hidden = true;
  $("#app").hidden = true;
  $("#back").hidden = false;
  const st = $("#student"), fr = $("#ss");
  st.hidden = false;
  // the legacy receiver is its own page: it owns the camera, the pairing code and the transfer, and it keeps its
  // own stylesheet. Framing it is what makes "exactly like before" true rather than an approximation.
  if (fr.getAttribute("src") !== "index.html#shoppc") fr.setAttribute("src", "index.html#shoppc");
}

function startDesk() {
  // the shop door is the one with the lock: no key, no board, and the field to type one is right there
  if (!tk) return chooser({ focus: "pin" });
  $("#choose").hidden = true;
  $("#student").hidden = true;
  $("#app").hidden = false;
  $("#back").hidden = false;
  render(); start();
}

if (MODE === "student") startStudent();
else if (MODE === "shop") startDesk();
else chooser();
