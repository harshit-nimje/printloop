// Pure helpers + shared rules. Importable by app, shop, tools, tests — and by the worker, so the price rules exist once.
export const API = (globalThis.PL && globalThis.PL.API) || "", WSB = API.replace(/^http/, "ws");
const DEF = { RB: 2, RC: 8, XR: 2, FEE: 3, CAP: 200, maxCopies: 50, maxWants: 20, maxPages: 500, maxFile: 20 * 1024 * 1024 };
export const L = { ...DEF }; // overwritten by /api/config -> limits
export const setLimits = c => { for (const k in DEF) if (c && Number.isFinite(c[k])) L[k] = c[k] };
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const T = j => j.copies + Object.values(j.wants || {}).reduce((a, b) => a + b, 0);
// Original = print rate. Every extra copy (owner extras + classmates' +1) = xerox, per page (one side = one page).
export const rate = j => j.colour ? L.RC : L.RB, cr = j => j.colour ? L.RC : L.XR, unit = j => j.pages * cr(j);
// Who owes the runner money: the owner, plus every classmate who asked for +1 copies. The runner is never
// on this list — they are standing at the xerox, so their own extra copies are paid there and then, not to
// themselves. Without this, carrying a job you had also asked a copy of meant paying your own UPI.
export const payers = j => [j.owner, ...Object.keys(j.wants || {})]
  .filter((u, i, a) => a.indexOf(u) === i && (u === j.owner || u !== j.runner));
// The Shop page sells pages the xerox hands over. The list lives here so the worker can price an order
// itself instead of trusting a total sent by the browser.
export const ITEMS = [
  { id: "sheets", name: "SFIT Sheets", price: 10, hue: "#2447F5", img: "" },
  { id: "assign", name: "Assignment Header Page", price: 10, hue: "#E8590C", img: "" },
  { id: "exp", name: "Experiment Header Page", price: 10, hue: "#1B7F4B", img: "" },
  { id: "blank", name: "SFIT One-Side Blank Sheets", price: 10, hue: "#7048E8", img: "" },
  { id: "cert", name: "Certificate Page", price: 1, hue: "#D9480F", img: "" },
  { id: "index", name: "Index Page", price: 1, hue: "#0C8599", img: "" },
];

// what one person owes the runner: owner = print + extra copies + runner fee, +1 classmate = xerox copies only
export const bill = (j, u) => {
  // a shop order has one price for the whole cart, so it is one line — never pages × rate
  if (j.amt) return { ls: [{ t: "Shop order", d: "", a: j.amt }], total: j.amt };
  // carrying the job means you hand the xerox the money for your own copies: nobody owes anybody here
  if (u === j.runner && u !== j.owner) return { ls: [], total: 0 };
  const o = u === j.owner, n = o ? j.copies - 1 : j.wants?.[u] || 0, ls = [];
  if (o) ls.push({ t: "Print", d: `${j.pages} pg × Rs ${rate(j)}`, a: j.pages * rate(j) });
  if (n) ls.push({ t: o ? "Extra copies · xerox" : "+1 copies · xerox", d: `${n} × ${j.pages} pg × Rs ${cr(j)}`, a: n * unit(j) });
  if (o) ls.push({ t: "Runner fee", d: "", a: L.FEE });
  return { ls, total: ls.reduce((s, l) => s + l.a, 0) };
};
export const cost = j => j.amt ?? payers(j).reduce((s, u) => s + bill(j, u).total, 0);
const M = 60000;
export const due = (j, now = Date.now()) => { const d = j.due - now; if (d < 0) return ["Overdue", "urgent"]; if (d < 60 * M) return ["Due in " + Math.max(1, Math.round(d / M)) + "m", "urgent"]; if (d < 864e5) return ["Due in " + Math.round(d / 36e5) + "h", "due"]; if (d < 2 * 864e5) return ["Due tomorrow", "due"]; return ["Due in " + Math.round(d / 864e5) + "d", "due"] };
// minutes left on a runner's claim, or null when the job is not on a clock
// An open print nobody took is deleted KEEP after its due time; its file lives exactly that long, so Renew
// works right up to the end. From STALE past due the owner is offered Remove or Renew.
export const KEEP = 3 * 864e5, STALE = 12 * 36e5, DONE_KEEP = 864e5; // a paid job is deleted a day after the last payment
export const goneAt = j => j.due + KEEP;
export const stale = (j, now = Date.now()) => j.status === "open" && now - j.due > STALE;
export const left = (j, now = Date.now()) => j.lease ? Math.max(0, Math.round((j.lease - now) / 60000)) : null;
export const bucket = (j, now = Date.now()) => { const d = j.due - now; return d < 60 * M ? "Due soon" : d < 864e5 ? "Today" : "Later" };
// "1-3,5" -> [0,1,2,4] (0-based, in order, no repeats, within n pages)
export const parseRange = (s, n) => { const o = [], seen = new Set(); for (const part of String(s).split(",")) { const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/); if (!m) continue; let a = +m[1], b = +(m[2] ?? m[1]); const step = a <= b ? 1 : -1; for (let i = a; step > 0 ? i <= b : i >= b; i += step) if (i >= 1 && i <= n && !seen.has(i)) { seen.add(i); o.push(i - 1) } } return o };
export const ice = async () => (await fetch(API + "/api/ice").then(r => r.json()).catch(() => ({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] }))).iceServers;
// what to show in a preview: pdf gets an embed, images get an <img>, anything else gets a download card
export const kind = n => /\.pdf$/i.test(String(n)) ? "pdf" : /\.(png|jpe?g|webp|gif|bmp)$/i.test(String(n)) ? "img" : "other";
