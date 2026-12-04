// Demo mode: fake API + WebSocket in the browser. No server needed. Data resets on reload.
// On when config.js API is still the placeholder, or URL has ?demo
import { API, WSB, cost, bill, payers } from "./core.js";
window.__demo = 1; try { localStorage.setItem("pl-token", "demo") } catch (_) { }
const H = 36e5, now = () => Date.now(), real = window.fetch.bind(window), RealWS = window.WebSocket;
const ME = { id: "u1", email: "aarav@student.sfit.ac.in", name: "Aarav Mehta", upi: "aarav@okbank", branch: "EXTC", yr: "TE", sec: "B", gid: "TE-EXTC-B" };
const members = { u1: "Aarav Mehta", u2: "Riya Shah", u3: "Kabir Nair", u4: "Sneha Iyer" };
const mk = (id, owner, file, pages, dueH, o = {}) => ({ id, owner, file, pages, due: now() + dueH * H, colour: false, two: true, copies: 1, note: "", status: "open", runner: null, sent: false, wants: {}, pays: {}, amt: null, hasfile: true, ...o });
let jobs = [
  mk("a1", "u2", "DSP_Assignment3.pdf", 12, .8, { note: "Staple top-left", copies: 1 }),
  mk("a2", "u3", "Mech_Drawing_Sheet2.pdf", 4, 5, { colour: true, two: false, wants: { u4: 1 } }),
  mk("a3", "u4", "EXTC_Notes_Unit2.pdf", 28, 26, { copies: 2 }),
  mk("a4", "u2", "Viva_Questions.pdf", 6, 3, { status: "printed", runner: "u3", sent: true, upi: "kabir@okicici", wants: { u1: 1 } }),
  mk("a5", "u1", "Lab_Report_Exp4.pdf", 9, 2, { copies: 2, note: "Spiral bind if possible" }),
];
const sockets = new Set(), emit = ev => sockets.forEach(s => s.onmessage?.({ data: JSON.stringify(ev) }));
const PDF = () => new Blob(["%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj trailer<</Root 1 0 R>>"], { type: "application/pdf" });
const R = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json" } });
const out = j => ({ ...j, upi: (j.owner === "u1" || j.wants.u1) && j.status === "printed" ? j.upi || "kabir@okicici" : null });
function settle(j, u, mode) { j.pays[u] = { a: bill(j, u).total, m: mode === "cash" ? "cash" : "upi" }; if (payers(j).every(x => j.pays[x])) Object.assign(j, { status: "paid", amt: Object.values(j.pays).reduce((s, p) => s + p.a, 0), hasfile: false }) }
const after = (ms, f) => setTimeout(f, ms);

// a classmate picks up what you post: accepted -> printing -> printed
function simulate(id) {
  const j = jobs.find(x => x.id === id);
  after(6000, () => { if (j.status !== "open") return; Object.assign(j, { status: "taken", runner: "u3" }); emit({ k: "take", id, file: j.file, owner: "u1", runner: "u3", actor: "u3" }) });
  after(12000, () => { if (j.status !== "taken") return; j.sent = true; emit({ k: "printing", id, file: j.file, owner: "u1", runner: "u3", actor: "u3" }) });
  after(18000, () => { if (j.status !== "taken") return; j.status = "printed"; j.upi = "kabir@okicici"; emit({ k: "printed", id, file: j.file, owner: "u1", runner: "u3", actor: "u3" }) });
}
async function route(p, o = {}) {
  const m = o.method || "GET", b = typeof o.body === "string" ? JSON.parse(o.body) : o.body; await new Promise(r => after(120, r));
  if (p === "/api/config") return R({ branches: ["COMP", "IT", "EXTC", "MECH", "AIDS"], years: ["FE", "SE", "TE", "BE"], divs: ["A", "B", "C", "D"], limits: { RB: 2, RC: 8, XR: 2, FEE: 3, CAP: 200, maxCopies: 50, maxWants: 20, maxPages: 500, maxFile: 20971520 } });
  if (p === "/api/ws-ticket") return R({ ticket: "demo" });
  if (p === "/api/health") return R({ ok: true, demo: true });
  if (p === "/api/jobs/batch") { // same shape as the worker: run a single act over many ids
    const done = [], failed = [];
    for (const id of b.ids || []) {
      const j = jobs.find(v => v.id === id);
      if (!j) { failed.push({ id, error: "Not found" }); continue }
      if (b.act === "take") { if (j.status !== "open") { failed.push({ id, error: "Someone already took it" }); continue } Object.assign(j, { status: "taken", runner: "u1" }) }
      else if (b.act === "release") { if (j.runner !== "u1") { failed.push({ id, error: "Not yours" }); continue } Object.assign(j, { status: "open", runner: null, sent: false }) }
      else if (b.act === "printed") { if (j.runner !== "u1" || j.status !== "taken") { failed.push({ id, error: "Not yours" }); continue } j.status = "printed"; j.upi = ME.upi }
      done.push(id);
    }
    return R({ done, failed });
  }
  if (p === "/api/ice") return R({ iceServers: [] });
  if (p === "/api/otp") return R({ ok: true, dev_code: "123456" });
  if (p === "/api/verify") return R({ token: "demo", me: ME, needsProfile: false });
  if (p === "/api/profile") { Object.assign(ME, b); return R({ me: ME }) }
  if (p === "/api/state") return R({ me: ME, group: { id: ME.gid, name: "TE · EXTC · B" }, members, jobs: jobs.map(out) });
  if (p === "/api/ai") return R({ text: `(Demo) ${b.instruction}:\n\n` + b.text.replace(/\s+/g, " ").trim() });
  if (p === "/api/drops") return R({ code: String(100000 + Math.floor(Math.random() * 899999)), exp: now() + 3e5 });
  if (p === "/api/jobs" && m === "POST") {
    const f = b.get("file"), mt = JSON.parse(b.get("meta")), id = "d" + Math.random().toString(36).slice(2, 7);
    jobs.push(mk(id, "u1", mt.file || f.name, mt.pages, mt.dueH, { colour: !!mt.colour, two: !!mt.two, copies: mt.copies, note: mt.note })); simulate(id); return R({ id });
  }
  let x;
  if ((x = p.match(/^\/api\/jobs\/(\w+)\/file$/))) return new Response(PDF(), { headers: { "content-type": "application/pdf" } });
  if ((x = p.match(/^\/api\/jobs\/(\w+)$/)) && m === "DELETE") { jobs = jobs.filter(j => j.id !== x[1]); emit({ k: "gone", id: x[1], actor: "u1" }); return R({ ok: true }) }
  if ((x = p.match(/^\/api\/jobs\/(\w+)\/(take|release|printed|paid|copies|wants)$/))) {
    const j = jobs.find(v => v.id === x[1]); if (!j) return R({ error: "Not found" }, 404); const a = x[2];
    if (a === "take") { if (j.status !== "open") return R({ error: "Someone already took it" }, 409); const mine = jobs.filter(v => v.runner === "u1" && v.status === "taken").reduce((s, v) => s + cost(v), 0); if (mine + cost(j) > 200) return R({ error: "Run cap is Rs 200" }, 400); Object.assign(j, { status: "taken", runner: "u1" }) }
    else if (a === "release") Object.assign(j, { status: "open", runner: null, sent: false });
    else if (a === "printed") { j.status = "printed"; j.upi = ME.upi; payers(j).filter(u => u !== "u1").forEach((u, i) => after(5000 + i * 3000, () => { if (j.status !== "printed" || j.pays[u]) return; settle(j, u, i % 2 ? "cash" : "upi"); emit({ k: "paid", id: j.id, file: j.file, owner: j.owner, runner: "u1", actor: u, amt: j.pays[u].a, mode: j.pays[u].m }) })) }
    else if (a === "paid") { if (j.status !== "printed" || !(j.owner === "u1" || j.wants.u1) || j.pays.u1) return R({ error: "Nothing to pay on this one" }, 409); settle(j, "u1", b.mode) }
    else if (a === "copies") j.copies = Math.min(50, Math.max(1, b.n | 0));
    else { const n = Math.min(20, Math.max(0, b.n | 0)); n ? j.wants.u1 = n : delete j.wants.u1 }
    return R({ ok: true });
  }
  return R({ error: "Not found (demo)" }, 404);
}
window.fetch = (i, o) => { const u = String(i?.url || i); return u.startsWith(API) ? route(new URL(u).pathname, o) : real(i, o) };
window.WebSocket = class { constructor(u) { if (!String(u).startsWith(WSB)) return new RealWS(u); if (/\/ws\/g/.test(u)) sockets.add(this); after(50, () => this.onopen?.()) } send() { } close() { sockets.delete(this); this.onclose?.() } };
// shop PC view has no real phone in demo; nothing to receive.
after(9000, () => emit({ k: "new", id: "a1", owner: "u2", actor: "u2" }));
