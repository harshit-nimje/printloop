// desk.js — the counter's own screen.
//
// Not part of the student PWA. That app is a phone app: a feed, a tab bar, a bottom sheet, a thumb reaching the top
// of the screen. This is a terminal next to a printer and a UPI phone, and it answers three questions all day: what
// came in, what is paid, what is still on the counter.
//
// The batch is one document. pdf-lib (the Tools tab's engine, same CDN, same CSP) merges every paid file in a class
// behind a drawn cover sheet — order numbers, specs, pickup codes, sheet count, total — so the counter prints one
// thing and has a front page to tick off. What a browser cannot do is press the button itself; that last step is a
// print agent on the PC, and it is named in the README rather than pretended away.
import { pickupCode } from "./core.js";
import { mergeBatch } from "./desk-pdf.js";

const API = (globalThis.PL && globalThis.PL.API) || "";
const TK = "pl-desk-tk";
const PDFLIB = "https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js";
const $ = s => document.querySelector(s);

const el = (t, a = {}, ...k) => {
  const n = document.createElement(t);
  // attrs may be null: a wrapper element with no attributes is written el("div", null, …) all over this file
  for (const [k2, v] of Object.entries(a || {})) if (v != null && v !== false) n.setAttribute(k2, v);
  for (const c of k.flat()) if (c != null) n.append(c.nodeType ? c : document.createTextNode(String(c)));
  return n;
};
const money = n => "Rs " + (Math.round(+n || 0));
const sheetsOf = o => (o.two ? Math.ceil(o.pages / 2) : o.pages) * o.copies;
const plural = (n, one, many) => n + " " + (n === 1 ? one : many);
const spec = o => [
  plural(o.pages, "page", "pages"),
  plural(o.copies, "copy", "copies"),
  o.colour ? "Colour" : "B&W",
  o.two ? "2-sided" : "1-sided",
  o.size && o.size !== "A4" ? o.size : null,
].filter(Boolean).join(" \u00b7 ");
const stateWord = s => s === "q" ? "Unpaid" : s === "paid" ? "Paid" : "On counter";

let tk = "";
try { tk = localStorage.getItem(TK) || "" } catch (_) { }
let board = null, tab = "all", busy = "", timer = 0, err = "", lastIds = "";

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

function toast(t) {
  let n = $("#toast");
  if (!n) { n = el("div", { id: "toast" }); document.body.append(n) }
  n.textContent = t; n.classList.add("on");
  clearTimeout(toast.t); toast.t = setTimeout(() => n.classList.remove("on"), 2800);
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
  clearInterval(timer); timer = 0; board = null; err = ""; render();
}

// ---- sign in ----------------------------------------------------------------
function gate() {
  const inp = el("input", { type: "password", inputmode: "numeric", autocomplete: "off", placeholder: "\u2022\u2022\u2022\u2022", maxlength: 12, "aria-label": "Desk PIN" });
  const go = el("button", { disabled: "" }, "Open the desk");
  const msg = el("div", { class: "hint" }, "The PIN is set on the deployment as DESK_PIN. It stays valid for 12 hours.");
  const submit = async () => {
    const pin = inp.value.trim(); if (!pin) return;
    go.disabled = true; go.textContent = "Checking\u2026";
    try {
      const d = await call("/api/desk/login", { method: "POST", json: { pin } });
      tk = d.token; try { localStorage.setItem(TK, tk) } catch (_) { }
      inp.value = ""; start();
    } catch (e) { msg.textContent = e.message; go.disabled = false; go.textContent = "Open the desk" }
  };
  go.onclick = submit;
  inp.onkeydown = e => { if (e.key === "Enter") submit() };
  $("#app").replaceChildren(el("div", { class: "gate" },
    el("h1", null, "Shop desk"),
    el("p", null, "PrintLoop \u00b7 the counter screen"),
    inp, go, msg));
  setTimeout(() => inp.focus(), 60);
}

// ---- the board --------------------------------------------------------------
const ORDER = { q: 0, paid: 1, printed: 2 };
const allOrders = () => (board?.groups || []).flatMap(g => g.orders.map(o => ({ ...o, gid: g.gid, gname: g.name })));
const groupOf = gid => (board?.groups || []).find(g => g.gid === gid);

/* The search field is built once and moved, never rebuilt. 7.3.3 — it used to be recreated on every keystroke, and a
   brand-new input comes with its caret at position 0, so "harshit" arrived as "tihsrah". Typing now repaints the
   list only; the field keeps its own value, its caret and its focus. */
const searchEl = el("input", { type: "search", id: "q", placeholder: "File, student or code", autocomplete: "off", spellcheck: "false", "aria-label": "Filter orders" });
const query = () => searchEl.value.trim().toLowerCase();
const matches = o => !query() || (o.file + " " + o.owner.name + " " + (o.gname || "") + " " + pickupCode(o.id)).toLowerCase().includes(query());
const inTab = o => tab === "all" || (tab === "new" ? o.state === "q" : tab === "paid" ? o.state === "paid" : o.state === "printed");

function row(o) {
  const act = [];
  // refuse is a queued-only door: once the money is in, the shop cannot hand the file back (the server enforces it)
  if (o.state === "q") {
    act.push(el("button", { class: "b primary", "data-mark": "paid", "data-id": o.id }, "Money in"));
    act.push(el("button", { class: "b quiet", "data-mark": "cancel", "data-id": o.id, title: "Send it back to the class feed" }, "Refuse"));
  }
  if (o.state === "paid") act.push(el("button", { class: "b next", "data-mark": "printed", "data-id": o.id }, "Printed"));
  if (o.state === "printed") act.push(el("button", { class: "b primary", "data-collect": o.id }, "Handed over"));
  act.push(el("button", { class: "b quiet", "data-open": o.id, title: "Open this file on its own" }, "Open"));
  return el("div", { class: "row", "data-s": o.state },
    el("div", { class: "main" },
      el("div", { class: "file" }, o.file),
      el("div", { class: "spec" }, spec(o), " \u00b7 ", plural(sheetsOf(o), "sheet", "sheets")),
      el("div", { class: "who" }, (o.owner.name || "Student") + (o.owner.batch ? " \u00b7 batch " + o.owner.batch : "") + " \u00b7 " + o.gname),
      o.note ? el("div", { class: "who" }, "\u201c" + o.note + "\u201d") : null,
      o.utr ? el("div", { class: "ref" }, "UPI " + o.utr) : null),
    el("div", { class: "code", title: "Pickup code \u2014 ask for this at the counter" }, pickupCode(o.id)),
    el("div", { class: "amount" }, money(o.amount)),
    el("div", { class: "state" }, stateWord(o.state)),
    el("div", { class: "acts" }, ...act));
}

function classBlock(g) {
  // the row prints the class name too, and a group's own orders do not carry it until it is added here
  const rows = g.orders.filter(o => inTab(o) && matches(o)).map(o => ({ ...o, gname: g.name, gid: g.gid }));
  if (!rows.length) return null;
  const paid = rows.filter(o => o.state === "paid");
  const sheets = rows.reduce((s, o) => s + sheetsOf(o), 0);
  const total = rows.reduce((s, o) => s + o.amount, 0);
  return el("section", { class: "class" },
    el("div", { class: "class-head" },
      el("h2", null, g.name || "Class"),
      el("span", { class: "meta" }, plural(rows.length, "order", "orders") + " \u00b7 " + plural(sheets, "sheet", "sheets") + " \u00b7 " + money(total)),
      el("div", { class: "go" },
        el("button", { class: "b primary", "data-batch": g.gid, disabled: busy || !paid.length ? "" : null },
          busy === g.gid ? "Merging\u2026" : paid.length ? "Print " + paid.length + " paid" : "Nothing paid yet"))),
    el("div", { class: "list" }, ...rows.map(row)));
}

// rows only: what a keystroke and a tab both need, and nothing else
function paint() {
  const host = $("#list"); if (!host) return;
  const blocks = (board?.groups || []).map(classBlock).filter(Boolean);
  host.replaceChildren(...(blocks.length ? blocks : [el("div", { class: "empty" },
    board ? (query() || tab !== "all" ? "Nothing matches that." : "Nothing in the queue. Orders land here the moment a student sends a file.")
      : "Loading\u2026")]));
}

const TABS = [["all", "Everything"], ["new", "Unpaid"], ["paid", "To print"], ["printed", "Counter"]];

function render() {
  if (!tk) return gate();
  const st = board?.stats || { queued: 0, paid: 0, printed: 0, money: 0, sheets: 0 };
  $("#app").replaceChildren(...[
    el("div", { class: "top" },
      el("div", { class: "brand" }, board?.name || "Shop desk", el("small", null, "PrintLoop \u00b7 counter")),
      el("div", { class: "spacer" }),
      el("div", { class: "status" + (err ? " off" : "") }, el("i"), err ? "reconnecting" : "live"),
      el("div", { class: "sep" }),
      el("div", { class: "clock" }, new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })),
      el("div", { class: "sep" }),
      el("button", { class: "txt", "data-act": "out" }, "Sign out")),
    err ? el("div", { class: "err" }, err) : null,
    el("div", { class: "stats" },
      el("div", { class: "tile n" }, el("span", null, "Unpaid"), el("b", null, st.queued)),
      el("div", { class: "tile p" }, el("span", null, "Paid \u00b7 to print"), el("b", null, st.paid)),
      el("div", { class: "tile r" }, el("span", null, "On the counter"), el("b", null, st.printed)),
      el("div", { class: "tile" }, el("span", null, "Collected"), el("b", null, money(st.money)), el("i", null, plural(st.sheets, "sheet", "sheets")))),
    el("div", { class: "toolbar" },
      el("div", { class: "seg", role: "group", "aria-label": "Filter" },
        ...TABS.map(([k, l]) => el("button", { "data-tab": k, "aria-pressed": tab === k ? "true" : "false" }, l))),
      el("label", { class: "field" }, searchEl, el("kbd", null, "/"))),
    el("div", { id: "list" }),
  ].filter(Boolean));
  paint();
  if (document.activeElement !== searchEl) searchEl.value = searchEl.value; // keep the field's own state
}

async function load() {
  try {
    const d = await call("/api/desk/board");
    // a new order is the one thing worth interrupting a shop for
    const ids = d.groups.flatMap(g => g.orders.map(o => o.id)).sort().join(",");
    if (board && ids !== lastIds && ids.length > lastIds.length) chime();
    lastIds = ids; board = d; err = "";
  } catch (e) { err = e.message }
  render();
}

function start() {
  clearInterval(timer);
  load();
  // a counter screen is left open for hours: poll only while it is the tab in front, and say so when it fails
  timer = setInterval(() => { if (document.visibilityState === "visible" && !busy) load() }, 5000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") load() });
}

// ---- moving an order --------------------------------------------------------
async function mark(list, to, note) {
  try {
    const d = await call("/api/desk/mark", { method: "POST", json: { ids: list, to } });
    toast(note || ({ paid: "Money in \u00b7 ready to print", printed: "Printed \u00b7 on the counter", collected: "Handed over", cancel: "Sent back to the class" }[to]) + (d.changed < list.length ? " (" + d.changed + "/" + list.length + ")" : ""));
    await load();
    return d;
  } catch (e) { toast(e.message); return null }
}

// the code on the student's card, typed at the counter: a stack that leaves without one is a phone call later
function collectSheet(o) {
  const want = pickupCode(o.id);
  const inp = el("input", { class: "pin", inputmode: "numeric", maxlength: 4, placeholder: "\u2022\u2022\u2022\u2022", "aria-label": "Pickup code" });
  const msg = el("div", { class: "hint" }, "Ask the student for the code on their card, or hand it over without one.");
  const done = el("button", { class: "b primary", disabled: "" }, "Hand over");
  const over = el("button", { class: "b quiet" }, "No code");
  const check = () => { done.disabled = inp.value.trim() !== want };
  inp.oninput = check;
  inp.onkeydown = e => { if (e.key === "Enter" && !done.disabled) done.click() };
  done.onclick = async () => { closeSheet(); await mark([o.id], "collected", "Handed over \u00b7 code " + want) };
  over.onclick = async () => { closeSheet(); await mark([o.id], "collected", "Handed over without a code") };
  showSheet(el("div", { class: "sheet" },
    el("h2", null, o.file),
    el("div", { class: "sub" }, (o.owner.name || "Student") + " \u00b7 " + spec(o) + " \u00b7 " + money(o.amount)),
    inp, msg,
    el("div", { class: "row2" }, done, over),
    el("button", { class: "linkish", "data-close": "" }, "Cancel")));
  setTimeout(() => inp.focus(), 60);
}

function showSheet(node) {
  let s = $("#sheet");
  if (!s) { s = el("div", { id: "sheet", class: "backdrop" }); document.body.append(s); s.onclick = e => { if (e.target === s) closeSheet() } }
  s.replaceChildren(node); s.classList.add("on");
}
function closeSheet() { const s = $("#sheet"); if (s) { s.classList.remove("on"); s.replaceChildren() } }

async function openFile(id) {
  try {
    const b = await fileOf(id), u = URL.createObjectURL(b);
    const w = window.open(u, "_blank");
    if (!w) { const a = el("a", { href: u, download: "" }); document.body.append(a); a.click(); a.remove() }
    setTimeout(() => URL.revokeObjectURL(u), 180000);
  } catch (e) { toast(e.message) }
}

// ---- the batch: one cover sheet, one document, one print ---------------------
let LIB = null;
const loadLib = () => LIB || (LIB = window.PDFLib ? Promise.resolve(window.PDFLib) : new Promise((res, rej) => {
  const s = document.createElement("script");
  s.src = PDFLIB;
  s.onload = () => res(window.PDFLib);
  s.onerror = () => { LIB = null; rej(new Error("Couldn't load the PDF engine \u2014 check this PC's connection")) };
  document.head.appendChild(s);
}));

async function batch(gid) {
  const g = groupOf(gid); if (!g) return;
  const list = g.orders.filter(o => o.state === "paid");
  if (!list.length) return toast("Nothing paid in this class yet");
  busy = gid; render();
  try {
    const lib = await loadLib();
    // the bytes come over the staff key, one file at a time: a class of sixty is sixty small reads, not one spike
    const { bytes, merged, failed } = await mergeBatch(lib, { name: board?.name, group: g, orders: list, getBytes: fileOf });
    if (failed.length) toast(plural(failed.length, "file", "files") + " skipped \u2014 " + failed[0].file);
    const blob = new Blob([bytes], { type: "application/pdf" });
    const u = URL.createObjectURL(blob);
    const w = window.open(u, "_blank");
    if (!w) { const a = el("a", { href: u, download: (g.name || "batch").replace(/\W+/g, "-") + ".pdf" }); document.body.append(a); a.click(); a.remove() }
    setTimeout(() => URL.revokeObjectURL(u), 600000);
    // the file is on the tray; the row is not printed until somebody says so
    confirmPrinted(list.filter(o => !failed.some(f => f.id === o.id)), merged, g);
  } catch (e) { toast(e.message) }
  busy = ""; render();
}

function confirmPrinted(list, n, g) {
  const yes = el("button", { class: "b primary" }, "Mark " + n + " printed");
  yes.onclick = async () => { closeSheet(); await mark(list.map(o => o.id), "printed") };
  showSheet(el("div", { class: "sheet" },
    el("h2", null, "Batch ready to print"),
    el("div", { class: "sub" }, n + " of " + list.length + " files merged behind the cover sheet for " + (g.name || "this class") + "."),
    el("div", { class: "hint" }, "The PDF opened in a new tab \u2014 print it there. If the tab was blocked, allow pop-ups for this site and try again."),
    el("div", { class: "row2" }, yes, el("button", { class: "b quiet", "data-close": "" }, "Not yet"))));
}

// ---- wiring -----------------------------------------------------------------
document.addEventListener("click", async e => {
  const t = e.target.closest("[data-act],[data-tab],[data-mark],[data-open],[data-batch],[data-collect],[data-close]");
  if (!t) return;
  if (t.dataset.close != null) return closeSheet();
  if (t.dataset.act === "out") return signOut();
  if (t.dataset.tab) {
    tab = t.dataset.tab;
    for (const b of document.querySelectorAll("[data-tab]")) b.setAttribute("aria-pressed", b.dataset.tab === tab ? "true" : "false");
    return paint();
  }
  if (t.dataset.mark) return mark([t.dataset.id], t.dataset.mark);
  if (t.dataset.open) return openFile(t.dataset.open);
  if (t.dataset.batch) return batch(t.dataset.batch);
  if (t.dataset.collect) {
    const o = allOrders().find(x => x.id === t.dataset.collect); if (o) collectSheet(o);
  }
});

// typing repaints rows, never the field
searchEl.addEventListener("input", () => paint());

// the counter has no hand free: / focuses the filter, Esc clears it or closes the sheet
document.addEventListener("keydown", e => {
  if (e.key === "Escape") {
    if ($("#sheet") && $("#sheet").classList.contains("on")) return closeSheet();
    if (searchEl.value) { searchEl.value = ""; paint() }
    searchEl.blur(); return;
  }
  if (e.key === "/" && document.activeElement !== searchEl && document.activeElement.tagName !== "INPUT") {
    e.preventDefault(); searchEl.focus();
  }
});

render();
if (tk) start(); else gate();
