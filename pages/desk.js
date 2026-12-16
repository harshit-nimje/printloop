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
import { pickupCode } from "./core.js";
import { mergeBatch, printerOf, batchCode } from "./desk-pdf.js";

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
const stateWord = s => s === "q" ? "Unpaid" : s === "paid" ? "Paid" : s === "collecting" ? "At counter" : "Printed";

let tk = "";
try { tk = localStorage.getItem(TK) || "" } catch (_) { }
let board = null, tab = "all", busy = "", timer = 0, err = "", lastIds = "", loadSeq = 0;
let ws = null, wsTries = 0, wsTimer = 0, wsLive = false;
const clock = () => new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });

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
  if (!n) { n = el("div", { id: "toast", role: "status", "aria-live": "polite" }); document.body.append(n) }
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
  ws.onmessage = () => { clearTimeout(wsTimer); wsTimer = setTimeout(() => { if (!busy) load() }, 250) };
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
const searchEl = el("input", { type: "search", id: "q", placeholder: "File, student or code", autocomplete: "off", spellcheck: "false", "aria-label": "Filter orders" });
const query = () => searchEl.value.trim().toLowerCase();
const matches = o => !query() || (o.file + " " + o.owner.name + " " + (o.gname || "") + " " + pickupCode(o.id)).toLowerCase().includes(query());
const inTab = o => tab === "all" || (tab === "new" ? o.state === "q" : tab === "paid" ? o.state === "paid" : o.state === "printed" || o.state === "collecting");

function row(o) {
  const act = [];
  // legacy rows queued before 7.4.0 (student paid at the counter, not on their phone)
  if (o.state === "q") {
    act.push(el("button", { class: "b primary", "data-mark": "paid", "data-id": o.id }, "Money in"));
    act.push(el("button", { class: "b quiet", "data-mark": "cancel", "data-id": o.id, title: "Send it back to the class feed" }, "Refuse"));
  }
  // the student says they paid. The desk cannot take that as true, and it cannot undo it either — what it can do
  // is say the money never arrived, which puts the file straight back in the student's hands.
  if (o.state === "paid") {
    act.push(el("button", { class: "b next", "data-mark": "printed", "data-id": o.id }, "Printed"));
    act.push(el("button", { class: "b quiet danger", "data-dispute": o.id, title: "No credit in the shop's UPI app \u2014 send it back" }, "Not received"));
  }
  if (o.state === "printed" || o.state === "collecting") act.push(el("button", { class: "b primary", "data-collect": o.id }, "Handed over"));
  // 7.6.0 — print, not open. Opening a file on the counter PC is a step the operator then has to finish by hand;
  // this builds the PDF with the copies baked in and calls the printer, exactly as the batch does.
  act.push(el("button", { class: "b print", "data-printone": o.id, title: "Print this one file" }, "Print"));
  // twenty rows of "Print" are indistinguishable to a screen reader: name the file
  for (const b of act) b.setAttribute("aria-label", b.textContent + " \u2014 " + o.file);
  return el("div", { class: "row", "data-s": o.state },
    el("div", { class: "main" },
      el("div", { class: "file" }, o.file),
      el("div", { class: "spec" }, spec(o), " \u00b7 ", plural(sheetsOf(o), "sheet", "sheets")),
      el("div", { class: "who" }, (o.owner.name || "Student") + (o.owner.batch ? " \u00b7 batch " + o.owner.batch : "") + " \u00b7 " + o.gname),
      o.note ? el("div", { class: "who" }, "\u201c" + o.note + "\u201d") : null,
      o.utr ? el("div", { class: "ref" }, "UPI " + o.utr + (o.dup ? " \u00b7 also on another order" : "")) : (o.state === "paid" ? el("div", { class: "ref warn" }, "no UPI reference \u2014 check your phone") : null)),
    el("div", { class: "code", title: "Pickup code \u2014 ask for this at the counter" }, pickupCode(o.id)),
    el("div", { class: "amount" }, money(o.amount)),
    el("div", { class: "state" }, stateWord(o.state)),
    el("div", { class: "acts" }, ...act));
}

/* A class is split by printer, not by student: colour and A3 cannot come out of the same run as black-and-white
   A4, so they are never clubbed into one document. The key is the setting, and the header says what to put on the
   machine before the first page comes out. */
function buckets(g) {
  const rows = g.orders.filter(o => inTab(o) && matches(o)).map(o => ({ ...o, gname: g.name, gid: g.gid }));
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
      el("span", { class: "meta" }, plural(all.length, "order", "orders") + " \u00b7 "
        + plural(all.reduce((s, o) => s + sheetsOf(o), 0), "sheet", "sheets") + " \u00b7 " + money(all.reduce((s, o) => s + o.amount, 0)))),
    ...bs.map(b => {
      const paid = b.list.filter(o => o.state === "paid");
      const key = g.gid + "|" + b.printer;
      return el("div", { class: "bucket" },
        el("div", { class: "bucket-head" },
          el("span", { class: "printer" }, b.printer),
          el("span", { class: "meta" }, plural(b.list.length, "file", "files") + " \u00b7 " + plural(paid.length, "paid", "paid")),
          el("div", { class: "go" },
            el("button", { class: "b primary", "data-print": key, disabled: busy || !paid.length ? "" : null },
              busy === key ? "Merging\u2026" : paid.length ? "Print " + paid.length + (paid.length === 1 ? " file" : " files") : "Nothing paid"))),
        el("div", { class: "list" }, ...b.list.map(row)));
    }));
}

// rows only: what a keystroke and a tab both need, and nothing else
function paint() {
  const host = $("#list"); if (!host) return;
  const blocks = (board?.groups || []).map(classBlock).filter(Boolean);
  host.replaceChildren(...(blocks.length ? blocks : [el("div", { class: "empty" },
    board ? (query() || tab !== "all" ? "Nothing matches that." : "Nothing in the queue. Orders land here the moment a student sends a file.")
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
      el("div", { class: "status" + (err || !wsLive ? " off" : "") }, el("i"), err ? "no connection" : wsLive ? "live" : "reconnecting"),
      el("div", { class: "sep" }),
      el("div", { class: "clock", id: "clock" }, clock()),
      el("div", { class: "sep" }),
      el("button", { class: "txt", "data-act": "out" }, "Sign out")),
    err ? el("div", { class: "err", role: "alert" }, err) : null,
    el("div", { class: "stats" },
      el("div", { class: "tile p" }, el("span", null, "Paid \u00b7 to print"), el("b", null, st.paid)),
      el("div", { class: "tile r" }, el("span", null, "On the counter"), el("b", null, st.printed)),
      el("div", { class: "tile h" }, el("span", null, "At the window"), el("b", null, st.here || 0)),
      el("div", { class: "tile" }, el("span", null, "Paid in"), el("b", null, money(st.money)), el("i", null, plural(st.sheets, "sheet", "sheets")))),
    el("div", { class: "toolbar" },
      el("div", { class: "seg", role: "group", "aria-label": "Filter" },
        ...TABS.map(([k, l]) => el("button", { "data-tab": k, "aria-pressed": tab === k ? "true" : "false" }, l))),
      el("label", { class: "field" }, searchEl, el("kbd", null, "/"))),
    el("div", { id: "list" }),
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
    if (same) { const c = $("#clock"); if (c) c.textContent = clock(); return }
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
async function mark(list, to, note) {
  try {
    const d = await call("/api/desk/mark", { method: "POST", json: { ids: list, to } });
    toast(note || ({ paid: "Money in \u00b7 ready to print", printed: "Printed \u00b7 on the counter", collected: "Handed over", cancel: "Sent back to the class" }[to])
      + (d.changed < list.length ? " (" + d.changed + "/" + list.length + ")" : ""));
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

// the code on the student's card, typed at the counter: a stack that leaves without one is a phone call later
function collectSheet(o) {
  const want = pickupCode(o.id);
  const inp = el("input", { class: "pin", inputmode: "numeric", maxlength: 4, placeholder: "\u2022\u2022\u2022\u2022", "aria-label": "Pickup code" });
  const done = el("button", { class: "b primary", disabled: "" }, "Hand over");
  const over = el("button", { class: "b quiet" }, "No code");
  const check = () => { done.disabled = inp.value.trim() !== want };
  inp.oninput = check;
  inp.onkeydown = e => { if (e.key === "Enter" && !done.disabled) done.click() };
  done.onclick = async () => { closeSheet(); await mark([o.id], "collected", "Handed over \u00b7 code " + want) };
  over.onclick = async () => { closeSheet(); await mark([o.id], "collected", "Handed over without a code") };
  showSheet(el("div", { class: "sheet" },
    el("h2", null, o.file),
    el("div", { class: "sub" }, (o.owner.name || "Student") + " \u00b7 " + spec(o) + " \u00b7 " + money(o.amount)
      + (o.state === "collecting" ? " \u00b7 at the window" : "")),
    inp,
    el("div", { class: "hint" }, "Ask the student for the code on their card, or hand it over without one."),
    el("div", { class: "row2" }, done, over),
    el("button", { class: "linkish", "data-close": "" }, "Cancel")));
  setTimeout(() => inp.focus(), 60);
}

let opener = null;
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
  const url = URL.createObjectURL(blob), fr = document.createElement("iframe");
  fr.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  fr.src = url;
  // the PDF viewer needs a beat after load, or the dialog opens on a blank page
  fr.onload = () => setTimeout(() => { try { fr.contentWindow.focus(); fr.contentWindow.print() } catch (_) { } }, 700);
  document.body.append(fr);
  setTimeout(() => { fr.remove(); URL.revokeObjectURL(url) }, 120000);
}

// ---- the batch: one cover sheet, one document, one print ---------------------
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
    printPdf(new Blob([bytes], { type: "application/pdf" }));
    confirmPrinted([o], 1, printerOf(o), "");
  } catch (e) { toast(e.message) }
  // finally: an early return (nothing to print) used to leave `busy` set, and a busy desk skips every reload
  finally { busy = ""; render() }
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
    .filter(o => o.state === "paid" && printerOf(o) === printer && inTab(o) && matches(o));
  if (!list.length) return toast("Nothing paid for " + printer + " yet");
  const key = gid + "|" + printer;
  busy = key; render();
  try {
    const lib = await loadLib();
    const code = batchCode(list.map(o => o.id));
    const { bytes, merged, failed, withCover } = await mergeBatch(lib, {
      name: board?.name, group: g, orders: list, printer, getBytes: fileOf, code,
    });
    // 7.6.0 — a batch that merged nothing used to print the cover sheet and look like a bill. It stops here.
    if (!merged) return nothingToPrint(failed);
    if (failed.length) toast(plural(failed.length, "file", "files") + " skipped \u2014 " + failed[0].file);
    printPdf(new Blob([bytes], { type: "application/pdf" }));
    confirmPrinted(list.filter(o => !failed.some(f => f.id === o.id)), merged, printer, withCover ? code : "");
  } catch (e) { toast(e.message) }
  finally { busy = ""; render() }
}

function confirmPrinted(list, n, printer, code) {
  const yes = el("button", { class: "b primary" }, "Mark " + n + " printed");
  yes.onclick = async () => { closeSheet(); await mark(list.map(o => o.id), "printed") };
  showSheet(el("div", { class: "sheet" },
    el("h2", null, "Sent to the printer"),
    el("div", { class: "sub" }, n + " of " + list.length + " files, one document" + (code ? ", cover sheet first \u00b7 batch " + code : "") + " \u2014 " + printer + "."),
    el("div", { class: "hint" }, "Set the machine to " + printer + ", copies 1, 2-sided as the cover says. If the dialog did not open, allow printing for this site and try again."),
    el("div", { class: "row2" }, yes, el("button", { class: "b quiet", "data-close": "" }, "Not yet"))));
}

// ---- wiring -----------------------------------------------------------------
document.addEventListener("click", async e => {
  const t = e.target.closest("[data-act],[data-tab],[data-mark],[data-print],[data-printone],[data-collect],[data-dispute],[data-close]");
  if (!t) return;
  if (t.dataset.close != null) return closeSheet();
  if (t.dataset.act === "out") return signOut();
  if (t.dataset.tab) {
    tab = t.dataset.tab;
    for (const b of document.querySelectorAll("[data-tab]")) b.setAttribute("aria-pressed", b.dataset.tab === tab ? "true" : "false");
    return paint();
  }
  if (t.dataset.mark) return mark([t.dataset.id], t.dataset.mark);
  if (t.dataset.printone) {
    const o = allOrders().find(x => x.id === t.dataset.printone);
    return o ? printOne(o) : toast("That order moved");
  }
  if (t.dataset.print) { const [gid, printer] = t.dataset.print.split("|"); return printBatch(gid, printer) }
  if (t.dataset.dispute) {
    const o = allOrders().find(x => x.id === t.dataset.dispute);
    return dispute(t.dataset.dispute, o ? (o.owner.name || "the student") : "the student");
  }
  if (t.dataset.collect) {
    const o = allOrders().find(x => x.id === t.dataset.collect); if (o) collectSheet(o);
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
