// Pure helpers + shared rules. Importable by app, shop, tools and tests.
export const VER = "2.1.0";
export const API = (globalThis.PL && globalThis.PL.API) || "", WSB = API.replace(/^http/, "ws");
const DEF = { RB: 2, RC: 8, XR: 2, FEE: 3, CAP: 200, maxCopies: 50, maxWants: 20, maxPages: 500, maxFile: 20 * 1024 * 1024 };
export const L = { ...DEF }; // overwritten by /api/config -> limits
export const setLimits = c => { for (const k in DEF) if (c && Number.isFinite(c[k])) L[k] = c[k] };
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const T = j => j.copies + Object.values(j.wants || {}).reduce((a, b) => a + b, 0);
// Original = print rate. Every extra copy (owner extras + classmates' +1) = xerox, per page (one side = one page).
export const rate = j => j.colour ? L.RC : L.RB, cr = j => j.colour ? L.RC : L.XR, unit = j => j.pages * cr(j);
export const payers = j => [j.owner, ...Object.keys(j.wants || {})];
// what one person owes the runner: owner = print + extra copies + runner fee, +1 classmate = xerox copies only
export const bill = (j, u) => {
  const o = u === j.owner, n = o ? j.copies - 1 : j.wants?.[u] || 0, ls = [];
  if (o) ls.push({ t: "Print", d: `${j.pages} pg × Rs ${rate(j)}`, a: j.pages * rate(j) });
  if (n) ls.push({ t: o ? "Extra copies · xerox" : "+1 copies · xerox", d: `${n} × ${j.pages} pg × Rs ${cr(j)}`, a: n * unit(j) });
  if (o) ls.push({ t: "Runner fee", d: "", a: L.FEE });
  return { ls, total: ls.reduce((s, l) => s + l.a, 0) };
};
export const cost = j => j.amt ?? payers(j).reduce((s, u) => s + bill(j, u).total, 0);
const M = 60000;
export const due = (j, now = Date.now()) => { const d = j.due - now; if (d < 0) return ["Overdue", "urgent"]; if (d < 60 * M) return ["Due in " + Math.max(1, Math.round(d / M)) + "m", "urgent"]; if (d < 864e5) return ["Due in " + Math.round(d / 36e5) + "h", "due"]; return ["Due tomorrow", "due"] };
export const bucket = (j, now = Date.now()) => { const d = j.due - now; return d < 60 * M ? "Due soon" : d < 864e5 ? "Today" : "Later" };
// "1-3,5" -> [0,1,2,4] (0-based, in order, no repeats, within n pages)
export const parseRange = (s, n) => { const o = [], seen = new Set(); for (const part of String(s).split(",")) { const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/); if (!m) continue; let a = +m[1], b = +(m[2] ?? m[1]); const step = a <= b ? 1 : -1; for (let i = a; step > 0 ? i <= b : i >= b; i += step) if (i >= 1 && i <= n && !seen.has(i)) { seen.add(i); o.push(i - 1) } } return o };
export const ice = async () => (await fetch(API + "/api/ice").then(r => r.json()).catch(() => ({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] }))).iceServers;
// what to show in a preview: pdf gets an embed, images get an <img>, anything else gets a download card
export const kind = n => /\.pdf$/i.test(String(n)) ? "pdf" : /\.(png|jpe?g|webp|gif|bmp)$/i.test(String(n)) ? "img" : "other";
