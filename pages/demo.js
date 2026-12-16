// Demo mode: fake API + WebSocket in the browser. No server needed. Data resets on reload.
// On when config.js API is still the placeholder, or URL has ?demo
import { API, WSB, ITEMS, cost, bill, payers } from "./core.js";
// Nothing is written to storage: this used to set pl-token, so opening a ?demo link overwrote a real session
// and silently signed the user out. app.js hands the demo a token in memory instead.
window.__demo = 1;
const H = 36e5, now = () => Date.now(), real = window.fetch.bind(window), RealWS = window.WebSocket;
const ME = { id: "u1", email: "aarav@student.sfit.ac.in", name: "Aarav Mehta", upi: "aarav@okbank", branch: "EXTC", yr: "TE", sec: "B", gid: "TE-EXTC-B", batch: 2 };
const members = { u1: "Aarav Mehta", u2: "Riya Shah", u3: "Kabir Nair", u4: "Sneha Iyer" };
let runs = [{ id: "r0", gid: "TE-EXTC-B", runner: "u2", starts: now() + 25 * 60000, note: "Main gate", status: "open", created: now(), n: 2, sum: 14 }];
const mk = (id, owner, file, pages, dueH, o = {}) => ({ id, owner, file, pages, due: now() + dueH * H, colour: false, two: true, copies: 1, note: "", status: "open", runner: null, sent: false, wants: {}, pays: {}, amt: null, hasfile: true, ...o });
let jobs = [
  mk("a1", "u2", "DSP_Assignment3.pdf", 12, .8, { note: "Staple top-left", copies: 1 }),
  mk("a2", "u3", "Mech_Drawing_Sheet2.pdf", 4, 5, { colour: true, two: false, wants: { u4: 1 } }),
  mk("a3", "u4", "EXTC_Notes_Unit2.pdf", 28, 26, { copies: 2 }),
  mk("a4", "u2", "Viva_Questions.pdf", 6, 3, { status: "printed", runner: "u3", sent: true, upi: "kabir@okicici", wants: { u1: 1 } }),
  mk("a5", "u1", "Lab_Report_Exp4.pdf", 9, 2, { copies: 2, note: "Spiral bind if possible" }),
  mk("a6", "u4", "Viva_Questions.docx", 3, 6, { note: "Word doc, check the preview" }),
  mk("a7", "u2", "Marks_Sheet.csv", 1, 8, { note: "CSV of the class list" }),
  mk("a9", "u1", "Old_Lab_Notes.pdf", 5, -30, { note: "Overdue: shows Remove / Renew" }),
  mk("a10", "u3", "Seminar_Slides.pdf", 8, -20),
  mk("a8", "u1", "Viva_Answers.pdf", 6, -2, { status: "paid", runner: "u4", amt: 15, hasfile: false, pays: { u1: { a: 15, m: "upi" }, _done: now() - 2 * H } }),
  mk("a11", "u1", "Old_Submission.pdf", 4, -30, { status: "paid", runner: "u2", amt: 10, hasfile: false, pays: { u1: { a: 10, m: "cash" }, _done: now() - 26 * H } }),
];
const sockets = new Set(), emit = ev => sockets.forEach(s => s.onmessage?.({ data: JSON.stringify(ev) }));
const DOCX = "UEsDBBQAAAAIAKYJhV3JTxqw6wAAAK4BAAATAAAAW0NvbnRlbnRfVHlwZXNdLnhtbH1QvU7DMBDeeQrLK4odGBBCSTrwMwJDeYCTfUks7LPlc0v79jht6YAK4933q69b7YIXW8zsIvXyRrVSIJloHU29/Fi/NPdScAGy4CNhL/fIcjVcdet9QhZVTNzLuZT0oDWbGQOwigmpImPMAUo986QTmE+YUN+27Z02kQpSacriIYfuCUfY+CKed/V9LJLRsxSPR+KS1UtIyTsDpeJ6S/ZXSnNKUFV54PDsEl9XgtQXExbk74CT7q0uk51F8Q65vEKoLP0Vs9U2mk2oSvW/zYWecRydwbN+cUs5GmSukwevzkgARz/99WHu4RtQSwMEFAAAAAgApgmFXbmBRHGwAAAAKgEAAAsAAABfcmVscy8ucmVsc43POw7CMAwG4J1TRN5pWgaEUJMuCKkrKgeIEjeNaB5KwqO3JwMDIAZG278/y233sDO5YUzGOwZNVQNBJ70yTjM4D8f1DkjKwikxe4cMFkzQ8VV7wlnkspMmExIpiEsMppzDntIkJ7QiVT6gK5PRRytyKaOmQciL0Eg3db2l8d0A/mGSXjGIvWqADEvAf2w/jkbiwcurRZd/nPhKFFlEjZnB3UdF1atdFRYob+nHi/wJUEsDBBQAAAAIAKYJhV1BqZYj6wAAAK4BAAARAAAAd29yZC9kb2N1bWVudC54bWydkN1KxEAMhV8lzP12qoJIabssyF4vrD7AdCa2A50fJtmt9emdjqgIeuPNCSHky8lp969uhismssF34qaqBaDXwVg/duL56bh7EECsvFFz8NiJFUns+3ZpTNAXh54hAzw1Sycm5thISXpCp6gKEX2evYTkFOc2jXIJycQUNBJlvpvlbV3fS6esFxtyCGbdatwkFTmVMsi+lV9dOdlQVDr7iQkJ0xVF/3g+wSGDR19s3W0b/LFXNP5E/0WxpBMyAluHQCsxOoL8P/CE8LbjpDxtP1X/458vg7MMA2YGwjFZo9bfUPIzDvkddf8OUEsBAhQDFAAAAAgApgmFXclPGrDrAAAArgEAABMAAAAAAAAAAAAAAIABAAAAAFtDb250ZW50X1R5cGVzXS54bWxQSwECFAMUAAAACACmCYVduYFEcbAAAAAqAQAACwAAAAAAAAAAAAAAgAEcAQAAX3JlbHMvLnJlbHNQSwECFAMUAAAACACmCYVdQamWI+sAAACuAQAAEQAAAAAAAAAAAAAAgAH1AQAAd29yZC9kb2N1bWVudC54bWxQSwUGAAAAAAMAAwC5AAAADwMAAAAA";
const docxBytes = () => Uint8Array.from(atob(DOCX), c => c.charCodeAt(0));
const CSV = "Roll,Name,Marks\nEXTC01,Aarav,88\nEXTC02,Riya,91\nEXTC03,Kabir,74\n";
const PDF = () => new Blob(["%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj trailer<</Root 1 0 R>>"], { type: "application/pdf" });
const R = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json" } });
const out = j => { const { _done, ...pays } = j.pays || {}; return { ...j, pays, done: _done || null, upi: (j.owner === "u1" || j.wants.u1) && j.status === "printed" ? j.upi || "kabir@okicici" : null } };
function settle(j, u, mode) { j.pays[u] = { a: bill(j, u).total, m: mode === "cash" ? "cash" : "upi" }; if (payers(j).every(x => j.pays[x])) Object.assign(j, { status: "paid", amt: Object.values(j.pays).reduce((s, p) => s + p.a, 0), hasfile: false }) }
const after = (ms, f) => setTimeout(f, ms);
// carrying your own print finishes it on the spot — mirrors the worker, so the demo shows the real flow
function settleSelf(j) {
  if (payers(j).length) return;
  Object.assign(j, { status: "paid", amt: cost(j), hasfile: false, pays: { ...(j.pays || {}), _done: Date.now() } });
}

// a classmate picks up what you post: accepted -> printing -> printed
function simulate(id) {
  const j = jobs.find(x => x.id === id);
  after(6000, () => { if (j.status !== "open") return; Object.assign(j, { status: "taken", runner: "u3" }); emit({ k: "take", id, file: j.file, owner: "u1", runner: "u3", actor: "u3" }) });
  after(12000, () => { if (j.status !== "taken") return; j.sent = true; emit({ k: "printing", id, file: j.file, owner: "u1", runner: "u3", actor: "u3" }) });
  after(18000, () => { if (j.status !== "taken") return; j.status = "printed"; j.upi = "kabir@okicici"; emit({ k: "printed", id, file: j.file, owner: "u1", runner: "u3", actor: "u3" }) });
}
const seenOf = j => Object.keys(members).filter(u => u !== ME.id).slice(0, [...j.id].reduce((n, c) => n + c.charCodeAt(0), 0) % 4);
async function route(p, o = {}) {
  const m = o.method || "GET", b = typeof o.body === "string" ? JSON.parse(o.body) : o.body; await new Promise(r => after(120, r));
  if (p === "/api/config") return R({ branches: ["COMP", "IT", "EXTC", "MECH", "AIDS"], years: ["FE", "SE", "TE", "BE"], divs: ["A", "B", "C", "D"], limits: { RB: 3, RB2: 5, RC: 6, RC2: 12, CAP: 200, maxCopies: 50, maxWants: 20, maxPages: 500, maxFile: 20971520 } });
  if (p === "/api/ws-ticket") return R({ ticket: "demo" });
  if (p === "/api/health") return R({ ok: true, demo: true });
  if (p === "/api/jobs/batch") { // same shape as the worker: run a single act over many ids
    const done = [], failed = [];
    for (const id of b.ids || []) {
      const j = jobs.find(v => v.id === id);
      if (!j) { failed.push({ id, error: "Not found" }); continue }
      if (b.act === "take") { if (j.status !== "open") { failed.push({ id, error: "Someone already took it" }); continue } Object.assign(j, { status: "taken", runner: "u1" }) }
      else if (b.act === "release") { if (j.runner !== "u1") { failed.push({ id, error: "Not yours" }); continue } Object.assign(j, { status: "open", runner: null, sent: false }) }
      else if (b.act === "printed") { if (j.runner !== "u1" || j.status !== "taken") { failed.push({ id, error: "Not yours" }); continue } j.status = "printed"; j.upi = ME.upi; settleSelf(j) }
      done.push(id);
    }
    return R({ done, failed });
  }
  /* 7.5.0 — the shop, without a server. The demo counter is honest: it prints what it is paid for, a few seconds
     later, and emits the same event the worker would — so the whole arc (paid -> printed -> I'm here -> collected)
     is walkable on a plane. */
  if (p === "/api/shop/info") return R({ name: "SFIT Xerox", upi: "xerox@sfit" });
  if (p === "/api/shop/send") {
    const j = jobs.find(v => v.id === b?.id);
    if (!j) return R({ error: "No such print" }, 404);
    if (j.shop) return R({ error: "Already at the shop", shop: j.shop }, 409);
    j.shop = "paid";
    after(6000, () => { if (j.shop === "paid") { j.shop = "printed"; emit({ k: "shop-printed", id: j.id, owner: j.owner, file: j.file }) } });
    return R({ ok: true, shop: "paid", upi: "xerox@sfit", name: "SFIT Xerox" });
  }
  if (p === "/api/shop/collect") {
    const j = jobs.find(v => v.id === b?.id);
    if (!j || j.shop !== "printed") return R({ error: "That print is not on the counter yet" }, 409);
    j.shop = "collecting";
    return R({ ok: true, shop: "collecting" });
  }
  if (p === "/api/ice") return R({ iceServers: [] });
  if (p === "/api/otp") return R({ ok: true, dev_code: "123456" });
  if (p === "/api/verify") return R({ token: "demo", me: ME, needsProfile: false });
  if (p === "/api/profile") {
    if (b) Object.assign(ME, b);
    return R({ me: ME, stats: { posted: 3, carried: 1, pagesCarried: 41, spent: 26, collected: 0 }, change: null, canRequestAt: now() });
  }
  if (p === "/api/profile/change") return R({ id: "c1", decision: "pending" });
  if (p === "/api/runs") {
    const id = "r" + (runs.length + 1);
    runs.push({ id, gid: ME.gid, runner: ME.id, starts: +b.starts, note: b.note || "", status: "open", created: now(), n: 0, sum: 0 });
    return R({ id, starts: +b.starts });
  }
  const rm = p.match(/^\/api\/runs\/(\w+)\/(start|cancel)$/);
  if (rm) { const i = runs.findIndex(r => r.id === rm[1]); if (i > -1) runs.splice(i, 1); return R(rm[2] === "start" ? { done: [], failed: [] } : { ok: true }) }
  if (p === "/api/state") return R({ runs, me: ME, group: { id: ME.gid, name: "TE · EXTC · B" }, members, jobs: jobs.filter(j => j.status !== "paid" || ((j.pays && j.pays._done) || 0) > now() - 864e5).map(out).map(j => j.owner === ME.id ? { ...j, seen: seenOf(j) } : j) });
  // who has seen your prints: made up per print, same shape as the worker
  if (p === "/api/seen") return R({ ok: true });
  const sm = p.match(/^\/api\/jobs\/(\w+)\/seen$/);
  if (sm) { const j = jobs.find(x => x.id === sm[1]), s = j ? seenOf(j) : []; return R({ seen: s.map((u, i) => ({ uid: u, name: members[u], ts: now() - (i + 1) * 7 * 6e4 })), not: Object.keys(members).filter(u => u !== ME.id && !s.includes(u)).map(u => ({ uid: u, name: members[u] })) }) }
  if (p === "/api/leaderboard") {
    const st = new Map(Object.entries(members).map(([id, name]) => [id, { id, name, sent: 0, sentPages: 0, carried: 0, carriedPages: 0, joined: 0, spent: 0, active: 0 }]));
    const get = id => st.get(id) || (st.set(id, { id, name: "Someone", sent: 0, sentPages: 0, carried: 0, carriedPages: 0, joined: 0, spent: 0, active: 0 }), st.get(id));
    for (const j of jobs) {
      const tot = j.copies + Object.values(j.wants || {}).reduce((a, b) => a + b, 0), pg = j.pages * tot;
      const o = get(j.owner); o.sent++; o.sentPages += pg; if (j.status === "open") o.active++;
      if (j.runner) { const r = get(j.runner); r.carried++; r.carriedPages += pg }
      for (const u of Object.keys(j.wants || {})) get(u).joined++;
      for (const [u, v] of Object.entries(j.pays || {})) if (u !== "_done") get(u).spent += (v && v.a) || 0;
    }
    const rows = [...st.values()].sort((a, b) => b.carriedPages - a.carriedPages || b.sentPages - a.sentPages || a.name.localeCompare(b.name));
    return R({ since: now() - 30 * 864e5, rows });
  }
  if (p === "/api/pair") return R(m === "POST" ? { code: "246810", exp: now() + 6e5 } : { peers: 1, exp: now() + 6e5 }); // demo shop PC: no real room
  if (p === "/api/drops") return R({ code: String(100000 + Math.floor(Math.random() * 899999)), exp: now() + 3e5 });
  if (p === "/api/jobs" && m === "POST") {
    const mt = JSON.parse(b.get("meta")), id = "d" + Math.random().toString(36).slice(2, 7);
    if (mt.kind === "order") { // same shape the worker makes: no file, one price for the cart
      const picked = (mt.items || []).map(i => ({ it: ITEMS.find(x => x.id === i.id), qty: i.qty })).filter(i => i.it);
      const amt = picked.reduce((s, i) => s + i.it.price * i.qty, 0);
      const note = picked.map(i => `${i.qty}\u00d7 ${i.it.name}`).join(", ");
      jobs.push(mk(id, "u1", "Shop order", 1, mt.dueH || 4, { note, amt, hasfile: false })); simulate(id); return R({ id, amt });
    }
    const f = b.get("file");
    jobs.push(mk(id, "u1", mt.file || f.name, mt.pages, mt.dueH, { colour: !!mt.colour, two: !!mt.two, copies: mt.copies, note: mt.note })); simulate(id); return R({ id });
  }
  let x;
  if ((x = p.match(/^\/api\/jobs\/(\w+)\/file$/))) {
    const n = String(jobs.find(v => v.id === x[1])?.file || "");
    if (/\.docx$/i.test(n)) return new Response(docxBytes(), { headers: { "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document" } });
    if (/\.csv$/i.test(n)) return new Response(CSV, { headers: { "content-type": "text/plain; charset=utf-8" } });
    return new Response(PDF(), { headers: { "content-type": "application/pdf" } });
  }
  if ((x = p.match(/^\/api\/jobs\/(\w+)$/)) && m === "DELETE") { jobs = jobs.filter(j => j.id !== x[1]); emit({ k: "gone", id: x[1], actor: "u1" }); return R({ ok: true }) }
  if ((x = p.match(/^\/api\/jobs\/(\w+)\/renew$/))) { const j = jobs.find(y => y.id === x[1]); if (!j) return R({ error: "Not found" }, 404); j.due = now() + 24 * H; j.created = now(); emit({ k: "renew", id: j.id, actor: "u1" }); return R({ ok: true }) }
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
