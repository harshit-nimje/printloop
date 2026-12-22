// Pure helpers + shared rules. Importable by app, shop, tools, tests — and by the worker, so the price rules exist once.
export const API = (globalThis.PL && globalThis.PL.API) || "", WSB = API.replace(/^http/, "ws");
// Rs per sheet, and the shop quotes four prices: a sheet printed one side or two, in B&W or colour. A
// two-side job puts two pages on one sheet, so it is charged per sheet, not per page — 10 pages two-side B&W
// is 5 sheets at Rs 5. A copy of a page costs what printing it costs: there is no second, cheaper copy rate.
const DEF = { RB: 3, RB2: 5, RC: 6, RC2: 12, CAP: 200, maxCopies: 50, maxWants: 20, maxPages: 500, maxFile: 20 * 1024 * 1024 };
export const L = { ...DEF }; // overwritten by /api/config -> limits
export const setLimits = c => { for (const k in DEF) if (c && Number.isFinite(c[k])) L[k] = c[k] };
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// The wire shape of a job: the exact keys src/worker.js's pj() sends and the client reads. One list, because a
// field that stops being sent is invisible on both sides — the client just reads undefined and renders a blank.
export const JOB_WIRE = ["id", "batch", "owner", "file", "pages", "due", "colour", "two", "size", "copies", "note",
  "status", "runner", "sent", "wants", "pp", "amt", "hasfile", "pays", "done", "lease", "run", "created", "edited",
  "vis", "shop", "unverified", "upi"];
export const T = j => j.copies + Object.values(j.wants || {}).reduce((a, b) => a + b, 0);
// Original = print rate. Every extra copy (owner extras + classmates' +1) costs the same as the print, so
// one number prices the whole job: sheets × Rs a sheet.
export const sheets = j => j.two ? Math.ceil(j.pages / 2) : j.pages;
// 6.7.3 — two documents chained into one print job share sheets. A document with an odd number of pages ends on
// the front of a sheet, so the next document's page 1 prints on its back: two students, one piece of paper, and
// no way to tell whose page is whose. A run that will print 2-sided is closed out with one blank page when it has
// an odd count, which puts whatever comes next back on a fresh sheet. Nothing follows the last run, so the caller
// decides about that one — this rule only answers "how many blanks does this run need behind it".
export const padFor = (pages, two) => two && pages > 0 && pages % 2 ? 1 : 0;
// 7.1.0 — the four digits the counter asks for when it hands the stack over. Derived from the job id, so both
// sides compute the same number without a column, a table or a round trip: the student's card shows it, the desk
// asks for it, and a sheet that walks away without its code is a sheet somebody has to explain.
// 7.11.0 — one spelling each. The desk and its PDF builder had their own copies of these two, and the desk's
// "plural" was a second, weaker version of `pl` below.
export const sheetsOf = j => sheets(j) * (j.copies || 1);
export const money = n => "Rs " + (Math.round(+n || 0));

export const pickupCode = id => { let h = 7; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) % 10000; return String(h).padStart(4, "0") };
// 6.0.1 — paper size. One page is still one side of one sheet, whatever the size, so sheets() is unchanged; an
// A3 sheet is two A4 sheets of paper and is priced at twice the sheet rate. This is the only place the rule
// lives: the worker imports it, so the cap and the bill cannot disagree about an A3 job.
export const rate = j => {
  const r = j.colour ? (j.two ? L.RC2 : L.RC) : (j.two ? L.RB2 : L.RB);
  return j.size === "A3" ? r * 2 : r;
};
export const unit = j => sheets(j) * rate(j);
// One copy's price, frozen when the print is posted (`pp` on the row). A price change is for new prints; a job
// somebody already agreed to pay for keeps the number it was posted at, or two payers on one job would be
// charged from two different price lists. Rows from before the column fall back to today's rates.
export const ppOf = j => Number.isFinite(j.pp) && j.pp > 0 ? j.pp : unit(j);
// per sheet, for the label only. A row with no pages has no sheet to divide by — 0/0 is NaN, and the bill line
// read "0 sheets × Rs NaN" on a row that had lost its page count.
export const rateOf = j => { const sh = sheets(j); return sh ? Math.round(ppOf(j) / sh) : 0 };
// Who owes the runner money: the owner, plus every classmate who asked for +1 copies. The runner is never
// on this list — they are standing at the xerox, so their own extra copies are paid there and then, not to
// themselves. Without this, carrying a job you had also asked a copy of meant paying your own UPI.
// the runner never pays: carrying a job means handing the xerox the money for your own copies, so there is
// nobody to pay back — and that holds when the print you carry is your own
// A print that is printed or settled is between the people it concerns: its owner, its runner, and everyone
// who asked for a copy. Anyone else can no longer act on it, so it stops being their business — it drops out
// of their feed. Open and taken prints stay in the class chat, because anybody can still take them.
export const party = (j, id) => j.owner === id || j.runner === id || !!(j.wants && j.wants[id]);
export const settled = j => j.status === "printed" || j.status === "paid";
export const visible = (j, id) => !settled(j) || party(j, id);
export const payers = j => [j.owner, ...Object.keys(j.wants || {})]
  .filter((u, i, a) => a.indexOf(u) === i && u !== j.runner);
// The Shop page sells pages the xerox hands over. The list lives here so the worker can price an order
// itself instead of trusting a total sent by the browser.
export const ITEMS = [
  { id: "sheets", name: "SFIT Sheets (10N)", price: 10, hue: "#2447F5", img: "" },
  { id: "assign", name: "Assignment Header (10N)", price: 10, hue: "#E8590C", img: "" },
  { id: "exp", name: "Experiment Header (10N)", price: 10, hue: "#1B7F4B", img: "" },
  { id: "blank", name: "SFIT One-Side Sheets", price: 10, hue: "#7048E8", img: "" },
  { id: "cert", name: "Certificate Page", price: 1, hue: "#D9480F", img: "" },
  { id: "index", name: "Index Page", price: 1, hue: "#0C8599", img: "" },
  // 6.14.0 — things that come in two. One SKU per variant, because this list is what the worker prices an order
  // from: a price belongs to a thing sold, and "pen" is two things. `group` is only the card they share on screen.
  { id: "pen-blue", name: "Pen \u00b7 Blue", price: 10, hue: "#2447F5", img: "", group: "pen", variant: "Blue" },
  { id: "pen-black", name: "Pen \u00b7 Black", price: 10, hue: "#14171C", img: "", group: "pen", variant: "Black" },
  { id: "file-plastic", name: "File \u00b7 Plastic", price: 25, hue: "#0C8599", img: "", group: "file", variant: "Plastic" },
  { id: "file-paper", name: "File \u00b7 Paper", price: 25, hue: "#B26A00", img: "", group: "file", variant: "Paper" },
];

// 7.26.0 — a cart order (the Shop page's stationery list) is a different thing from a print that is at the shop,
// and both are called "shop" in the data: `isOrder` is the row, `isShop` below is how it is billed. Two names,
// because one is what the card says and the other is one line on a bill.
export const isOrder = j => j.file === "Shop order";
// amt on a live row is a cart price; on a paid row it is the settled total, unless the row is a shop order
const isShop = j => !!j.amt && (j.status !== "paid" || j.file === "Shop order");
// what one person owes the runner: owner = print + extra copies, +1 classmate = xerox copies only.
// The runner owes nobody, but their copies are not free: the xerox still charges for them, so the value is
// shown and the total is 0 (5.29). Carrying your own print used to come back as an empty bill, which read as
// "this print costs nothing" on the one screen that is meant to say what the machine will ask for.
export const bill = (j, u) => {
  // a shop order has one price for the whole cart, so it is one line — never pages × rate.
  // `amt` also holds the settled total of a paid print, which must not take this branch
  // a shop order is one line for the whole cart, and carrying your own means you settle it at the counter:
  // the value is shown, nothing is owed between classmates (6.0 — the run page used to promise "To collect"
  // the full amount on a cart you were carrying yourself, on the same screen that said "nothing to collect")
  if (isShop(j)) {
    const ls = [{ t: "Shop order", d: "", a: j.amt }];
    return u === j.runner ? { ls, total: 0, xerox: true } : { ls, total: j.amt };
  }
  const o = u === j.owner, n = o ? j.copies - 1 : j.wants?.[u] || 0, ls = [], sh = sheets(j), r = rateOf(j), pp = ppOf(j), sides = j.two ? "two-side" : "one side";
  if (o) ls.push({ t: "Print", d: `${sh} sheet${sh === 1 ? "" : "s"} × Rs ${r} · ${sides}`, a: pp });
  if (n) ls.push({ t: o ? "Extra copies · xerox" : "+1 copies · xerox", d: `${n} × ${sh} sheet${sh === 1 ? "" : "s"} × Rs ${r}`, a: n * pp });
  // carrying it means you settle these at the machine: the lines are the value, the total is what moves
  // between classmates, and for the runner that is nothing
  if (u === j.runner) return { ls, total: 0, xerox: true };
  return { ls, total: ls.reduce((s, l) => s + l.a, 0) };
};
export const cost = j => isShop(j) ? (j.runner === j.owner ? 0 : j.amt) : payers(j).reduce((s, u) => s + bill(j, u).total, 0);
// What the xerox charges for a print, whoever carries it: every sheet at its rate, and no runner fee, because
// there is no runner fee any more — carrying a print earns nothing, it just settles your own copies at the
// machine. cost() is the money that changes hands between classmates and it is 0 when you carry your own.
export const billed = j => isShop(j) ? j.amt : ppOf(j) * T(j);
// 7.45.0 — what one row puts on the runner's tab at the counter: a cart order's own total, else every copy on
// the row at its sheet rate, minus the runner's own +1 copies (they settle those at the machine, not with
// themselves). This is the number the Rs CAP is about. `cost()` is the money that moves between classmates and it
// is 0 when you carry your own print — which is why the take route used to price a self-carried print at nothing
// while the SQL sum beside it priced the same row in full, so ten of your own prints walked past the cap.
// src/lib/price-sql.js's CE() is this rule in SQL, and test/price.test.mjs runs the two against each other.
export const fronted = (j, runner) => isShop(j) ? j.amt : ppOf(j) * Math.max(0, T(j) - ((runner && j.wants && j.wants[runner]) || 0));
const M = 60000;
export const due = (j, now = Date.now()) => { const d = j.due - now; if (d < 0) return ["Overdue", "urgent"]; if (d < 60 * M) return ["Due in " + Math.max(1, Math.round(d / M)) + "m", "urgent"]; if (d < 864e5) return ["Due in " + Math.round(d / 36e5) + "h", "due"]; if (d < 2 * 864e5) return ["Due tomorrow", "due"]; return ["Due in " + Math.round(d / 864e5) + "d", "due"] };
// minutes left on a runner's claim, or null when the job is not on a clock
// An open print nobody took is deleted KEEP after its due time; its file lives exactly that long, so Renew
// works right up to the end. From STALE past due the owner is offered Remove or Renew.
// 6.17.2 — DONE_KEEP was one day, so a settled print's row was gone before anyone could disagree about it, and
// /api/jobs/:id/paylog (which authorises through that row) went with it. The separate pay_log table exists so a
// dispute outlives the job; the row now lives as long as the rest of the sweep, and costs nothing in the feed
// because a paid row only shows for a day anyway (the `_done > now-1d` clause in /api/state).
export const KEEP = 3 * 864e5, STALE = 12 * 36e5, DONE_KEEP = 35 * 864e5; // matches the `status!='printed'` sweep
export const goneAt = j => j.due + KEEP;
export const stale = (j, now = Date.now()) => j.status === "open" && now - j.due > STALE;
export const left = (j, now = Date.now()) => j.lease ? Math.max(0, Math.round((j.lease - now) / 60000)) : null;
export const bucket = (j, now = Date.now()) => { const d = j.due - now; return d < 60 * M ? "Due soon" : d < 864e5 ? "Today" : "Later" };
// "1-3,5" -> [0,1,2,4] (0-based, in order, no repeats, within n pages)
export const parseRange = (s, n) => { const o = [], seen = new Set(); for (const part of String(s).split(",")) { const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/); if (!m) continue; let a = +m[1], b = +(m[2] ?? m[1]); const step = a <= b ? 1 : -1; if (Math.max(a, b) < 1 || Math.min(a, b) > n) continue; a = clamp(a, 1, n); b = clamp(b, 1, n); /* "1-99999999999" used to walk every integer: a frozen tab */ for (let i = a; step > 0 ? i <= b : i >= b; i += step) if (i >= 1 && i <= n && !seen.has(i)) { seen.add(i); o.push(i - 1) } } return o };
// STUN servers, one entry each so ICE gathers a reflexive candidate from every provider: a network that
// blocks or breaks one does not block all five. The last two listen on 443/3478 for networks that allow
// nothing else. No TURN here — that is the server's job, and only when it has a key.
export const STUN = [
  "stun:stun.cloudflare.com:3478",
  "stun:stun.l.google.com:19302",
  "stun:stun1.l.google.com:19302",
  "stun:global.stun.twilio.com:3478",
  "stun:stun.nextcloud.com:443",
].map(urls => ({ urls }));
// The ICE config, and the one rule that matters: never hand back an empty list. A 429, a bad deploy or a
// captive portal used to come back as `{ error }`, which read as `iceServers: undefined` — a peer connection
// with no STUN at all, which works on the same wifi and fails everywhere else. Fall back, always.
export const ice = async () => {
  try {
    const c = JSON.parse(sessionStorage.getItem("pl-ice") || "null");
    if (c && c.until > Date.now() && Array.isArray(c.iceServers) && c.iceServers.length) return c.iceServers;
  } catch (_) { }
  let s = null;
  try { const r = await fetch(API + "/api/ice"); if (r.ok) s = await r.json() } catch (_) { }
  const iceServers = s && Array.isArray(s.iceServers) && s.iceServers.length ? s.iceServers : STUN;
  try { sessionStorage.setItem("pl-ice", JSON.stringify({ iceServers, until: Date.now() + 5 * 60000 })) } catch (_) { }
  return iceServers;
};
// what to show in a preview: pdf gets an embed, images get an <img>, anything else gets a download card
export const kind = n => /\.pdf$/i.test(String(n)) ? "pdf" : /\.(png|jpe?g|webp|gif|bmp)$/i.test(String(n)) ? "img" : "other";

// What the Notifications row should say, in one place so it can be tested without a browser.
// Order matters: an unconfigured server says nothing at all, iOS in a Safari tab cannot be asked (only an
// installed web app can), and only then does the permission itself decide.
export const pushState = ({ configured, supported, ios, standalone, permission }) => {
  if (!configured) return "off";            // no VAPID secrets: the feature does not exist yet, say nothing
  if (!supported) return "unsupported";
  if (ios && !standalone) return "ios-install"; // iOS 16.4+ delivers push only to a Home Screen app
  if (permission === "denied") return "blocked";
  if (permission === "granted") return "on";
  return "ask";
};

// "1 print" / "3 prints" / "2 copies". Pure, so both the app and the ledger can say it the same way.
export const pl = (n, w) => `${n} ${n === 1 ? w : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + "ies" : w + "s"}`;
