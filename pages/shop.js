// Shop PC: always the receiver. It reserves a code, shows it as a QR and as six digits, and keeps its
// socket open on that code so the phone that scans it finds the PC already in the room.
import { API, WSB, ice, parseRange } from "./core.js";
import { h, mount, list, fileIco } from "./ui.js";
import { lib } from "./pdf.js";
import qrcode from "./vendor/qrcode-generator-2.0.4.mjs";
const $ = s => document.querySelector(s), AUTO_CLEAR = 10 * 60000, ROLL = 9 * 60000, STALL = 25000;
const fileType = n => /\.pdf$/i.test(n) ? "application/pdf" : /\.(png|jpe?g)$/i.test(n) ? "image/" + n.split(".").pop().toLowerCase().replace("jpg", "jpeg") : "application/octet-stream";
const printable = n => /\.(pdf|png|jpe?g)$/i.test(n); // what pdf-lib can rebuild; Word etc. must be saved and printed from its own app
let ws = null, pc = null, servers = null, code = "", peered = false, batch = 0, files = [], fails = 0, busy = false, wired = false;
let raf = 0, clr = 0, rollT = 0, pollT = 0, retryT = 0;

export function shopView() {
  document.title = "PrintLoop · Shop PC";
  const app = $("#app");
  app.innerHTML = "";
  mount(app, h("div", { style: "display:flex;flex-direction:column;height:100%" },
    h("header", { class: "top" }, h("span", { class: "av", style: "--c:var(--accent)" }, "P"), // a <div> here is stretched by .top>div{flex:1}
      h("div", null, h("h1", null, "Shop PC"), h("p", null, "Scan this with the runner’s phone"))),
    h("div", { id: "runbody" },
      h("div", { class: "qrwrap" },
        h("div", { class: "qrbox", id: "qr", "aria-label": "Pairing QR code" }),
        h("div", { class: "qrdigits", id: "dg", "aria-label": "Pairing code" }),
        h("div", { class: "sub center", id: "sres", role: "status", "aria-live": "polite" }, "Getting a code…")),
      h("div", { id: "fl", style: "display:flex;flex-direction:column;gap:12px" }),
      h("div", { id: "pall", hidden: true, style: "display:flex;flex-direction:column;gap:8px" },
        h("button", { class: "big", "data-pc": "printall" }, "Print all"),
        h("div", { class: "sub center" }, "Copies and pages are built into the file: leave Copies at 1 in the print dialog. Colour and 2-sided can only be set there."),
        h("a", { id: "plink", class: "sub center", target: "_blank", rel: "noopener", hidden: true }, "No print dialog? Open the PDF")),
      h("button", { class: "big ghost", "data-pc": "clear", hidden: true, id: "nx" }, "Clear files · next runner"))));
  if (!wired) {
    wired = true;
    document.addEventListener("click", onClick); // [data-pc], so app.js's [data-act] handler never sees these
    document.addEventListener("input", e => { const t = e.target.closest("[data-pc=range]"); if (t) { const f = files.find(x => x.k === t.dataset.k); if (f) f.range = t.value } });
    addEventListener("beforeunload", () => { if (ws) { ws.onclose = null; ws.close() } }); // a stale socket holds one of the room's two seats
  }
  fresh();
}

// status line: patched as text, never by re-rendering the stage
const setSt = t => { const e = $("#sres"); if (e) e.textContent = t };
const okN = () => files.filter(f => f.state === "ok").length;
const idle = () => setSt(okN() ? `${okN()} file${okN() === 1 ? "" : "s"} received · waiting for the next phone` : "Waiting for a phone to scan");

/* ---- the code: reserve one per load, roll it before it dies, never reuse ---- */
async function fresh() {
  clearTimeout(rollT); clearTimeout(retryT); clearInterval(pollT); drop();
  setSt("Getting a code…");
  const r = await fetch(API + "/api/pair", { method: "POST" }).then(async r => ({ ok: r.ok, d: await r.json().catch(() => ({})) })).catch(() => null);
  if (!r?.ok || !/^\d{6}$/.test(r.d.code || "")) {
    const wait = Math.min(60000, 5000 * 2 ** fails++);
    setSt(`${r?.d?.error || "Can’t reach the PrintLoop server"} · trying again in ${wait / 1000} s`);
    retryT = setTimeout(fresh, wait); return;
  }
  code = r.d.code; draw(); connect();
  rollT = setTimeout(roll, ROLL); // codes live 10 min: swap a minute early so the screen never shows a dead one
  pollT = setInterval(poll, 60000); // each check writes a rate-limit row to D1: once a minute is plenty
}
const roll = () => peered ? (rollT = setTimeout(roll, 30000)) : fresh(); // never pull the code from under a phone that is sending

function draw() {
  const q = qrcode(0, "M"); q.addData(code, "Numeric"); q.make();
  $("#qr").innerHTML = q.createSvgTag({ cellSize: 4, margin: 8, scalable: true }); // filled after mount: ui.js would keep a stale child
  $("#dg").innerHTML = code.split("").map(c => `<span>${c}</span>`).join(""); // code is six digits, checked above
}

// is our own socket still in the room? 0 means it died without telling us
async function poll() {
  const r = await fetch(API + "/api/pair?code=" + code).then(r => r.json()).catch(() => null);
  if (r && r.peers === 0 && ws?.readyState === 1) { setSt("Lost the room · getting a new code…"); fresh() }
}

function drop() {
  if (ws) { ws.onclose = null; ws.close(); ws = null }
  if (pc) { pc.close(); pc = null }
  peered = false;
}

/* ---- signalling: the PC opens its socket the moment it shows the code ---- */
async function connect() {
  servers = servers || await ice();
  const w = ws = new WebSocket(WSB + `/ws/d?code=${code}&role=pc`);
  w.onopen = () => { if (ws === w) { fails = 0; idle() } };
  w.onclose = () => {
    if (ws !== w) return;
    ws = null; peered = false;
    const wait = Math.min(60000, 2000 * 2 ** fails++);
    setSt(`Disconnected from the server · new code in ${Math.round(wait / 1000)} s`);
    clearTimeout(retryT); retryT = setTimeout(fresh, wait);
  };
  w.onmessage = async e => {
    const m = JSON.parse(e.data);
    if (m.t === "peer") { peered = true; setSt("Phone connected · receiving…") }
    else if (m.t === "left") { peered = false; if (pc) { pc.close(); pc = null } idle() }
    else if (m.t === "sdp") {
      if (pc) pc.close();
      const p = pc = new RTCPeerConnection({ iceServers: servers });
      p.onicecandidate = ev => ev.candidate && w.send(JSON.stringify({ t: "ice", c: ev.candidate }));
      p.onconnectionstatechange = () => { if (p.connectionState === "failed" && pc === p) setSt("Couldn’t connect to the phone · put the phone on mobile data and send again") };
      p.ondatachannel = ev => receive(ev.channel);
      await p.setRemoteDescription(m.d); await p.setLocalDescription(await p.createAnswer()); w.send(JSON.stringify({ t: "sdp", d: p.localDescription }));
    } else if (m.t === "ice" && pc) try { await pc.addIceCandidate(m.c) } catch (_) { }
  };
}

/* ---- the data channel: meta, chunks, end per file; ack or one resend back ---- */
function receive(dc) {
  dc.binaryType = "arraybuffer";
  const b = ++batch; let cur = null;
  const tell = m => { try { dc.send(JSON.stringify(m)) } catch (_) { } };
  const retry = (f, why) => { // one resend per file, then give up and say so
    if (!f.resent && dc.readyState === "open") { f.resent = true; f.chunks = []; f.bytes = 0; f.why = why + " · asked the phone to send it again"; tell({ t: "resend", i: f.i }) }
    else { f.state = "bad"; f.why = why + ". Send again from the phone."; f.chunks = []; tell({ t: "ack", i: f.i, ok: false }) }
  };
  const dog = setInterval(() => { // stall watchdog: wifi died mid-file
    if (cur && Date.now() - cur.last > STALL) { const f = cur; cur = null; retry(f, "Transfer stalled"); sync() }
  }, 5000);
  dc.onclose = () => { clearInterval(dog); if (cur) { cur.state = "bad"; cur.why = "The phone disconnected mid-file. Send again."; cur = null; sync() } };
  dc.onmessage = x => {
    if (typeof x.data !== "string") {
      if (!cur) return; // tail of a file we already gave up on
      cur.chunks.push(x.data); cur.bytes += x.data.byteLength; cur.last = Date.now();
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; sync() });
      return;
    }
    const d = JSON.parse(x.data);
    if (d.t === "meta") {
      const k = b + ":" + (+d.i | 0), old = files.find(f => f.k === k);
      const f = { k, i: +d.i | 0, name: String(d.name || "file"), owner: String(d.owner || ""), pages: +d.pages | 0, colour: !!d.colour, two: !!d.two, copies: Math.max(1, +d.copies | 0), note: String(d.note || ""), size: +d.size || 0, bytes: 0, chunks: [], state: "recv", url: "", why: "", range: "", last: Date.now(), resent: !!old?.resent };
      if (old) { if (old.url) URL.revokeObjectURL(old.url); Object.assign(old, f); cur = old } else { files.push(f); cur = f } // a resent file replaces its row
      clearTimeout(clr); setSt(`Phone connected · receiving ${f.i + 1}/${+d.n || 1}…`); sync();
    } else if (d.t === "end" && cur && cur.i === +d.i) {
      const f = cur; cur = null;
      if (!(f.size > 0)) { f.state = "bad"; f.why = "File missing on the phone. Ask the owner to repost."; tell({ t: "ack", i: f.i, ok: false }) }
      else if (f.bytes !== f.size) retry(f, `Arrived short (${f.bytes} of ${f.size} bytes)`);
      else { f.blob = new Blob(f.chunks, { type: fileType(f.name) }); f.url = URL.createObjectURL(f.blob); f.chunks = []; f.state = "ok"; tell({ t: "ack", i: f.i, ok: true }) }
      sync();
    } else if (d.t === "done") {
      setSt(`${okN()} file${okN() === 1 ? "" : "s"} received · they clear in 10 min`);
      clearTimeout(clr); clr = setTimeout(clear, AUTO_CLEAR);
    }
  };
}

/* ---- the file cards ---- */
function sync() {
  list($("#fl"), files.map(f => ({
    k: f.k, v: h("div", { class: "job" },
      h("div", { class: "file" }, fileIco(f.name),
        h("div", { class: "grow" }, h("div", { class: "fn" }, f.name), h("div", { class: "sub" }, `${f.owner} · ${f.pages} page${f.pages === 1 ? "" : "s"}`))),
      h("div", { class: "chips" }, h("span", { class: "chip due" }, f.copies + "× copy"), h("span", { class: "spec" }, `${f.colour ? "Colour" : "B&W"} · ${f.two ? "2-sided" : "1-sided"}`)),
      f.note ? h("div", { class: "note" }, f.note) : null,
      f.state === "recv" ? h("div", { class: "prog" }, h("i", { style: `width:${Math.round(f.bytes / Math.max(1, f.size) * 100)}%` })) : null,
      f.state === "recv" ? h("div", { class: "sub" }, f.why || `Receiving… ${Math.round(f.bytes / Math.max(1, f.size) * 100)}%`) : null,
      f.state === "ok" && printable(f.name) ? h("div", { class: "prow" },
        h("span", { class: "plbl" }, "Copies"),
        h("span", { class: "step" },
          h("button", { "data-pc": "c-", "data-k": f.k, "aria-label": "One less copy" }, "−"),
          h("b", null, String(f.copies)),
          h("button", { "data-pc": "c+", "data-k": f.k, "aria-label": "One more copy" }, "+")),
        h("span", { class: "plbl", style: "margin-left:8px" }, "Pages"),
        h("input", { type: "text", "data-pc": "range", "data-k": f.k, value: f.range, placeholder: "all, or 1-3,5", "aria-label": "Pages to print", style: "flex:1;min-width:0" })) : null,
      f.state === "ok" ? h("div", { class: "two" },
        printable(f.name) ? h("button", { class: "big", "data-pc": "print", "data-k": f.k }, "Print") : h("a", { class: "big", href: f.url, target: "_blank", rel: "noopener" }, "Open"),
        h("a", { class: "big ghost", href: f.url, download: f.name }, "Save")) : null,
      f.state === "ok" && !printable(f.name) ? h("div", { class: "sub" }, "Save it, then print from its own app.") : null,
      f.state === "bad" ? h("div", { class: "warn" }, f.why) : null)
  })));
  $("#pall").hidden = !files.some(f => f.state === "ok" && printable(f.name));
  $("#nx").hidden = !files.length;
}

function clear() {
  clearTimeout(clr); files.forEach(f => f.url && URL.revokeObjectURL(f.url)); files = []; sync(); idle();
  const fr = $("#pfr"); if (fr) { URL.revokeObjectURL(fr.dataset.u); fr.remove() }
  $("#plink").hidden = true;
}

function onClick(e) {
  const t = e.target.closest("[data-pc]"); if (!t) return;
  const a = t.dataset.pc, f = files.find(x => x.k === t.dataset.k);
  if (a === "clear") return clear();
  if ((a === "c-" || a === "c+") && f) { f.copies = Math.min(99, Math.max(1, f.copies + (a === "c+" ? 1 : -1))); return sync() }
  if (a === "print" && f) return print([f]);
  if (a === "printall") return print(files.filter(x => x.state === "ok" && printable(x.name)));
}

/* ---- print: rebuild one PDF with copies and pages baked in, print it from a hidden iframe ---- */
export async function build(sel, PDFLib) {
  const { PDFDocument } = PDFLib, out = await PDFDocument.create();
  for (const f of sel) {
    const bytes = await f.blob.arrayBuffer();
    if (/\.pdf$/i.test(f.name)) {
      const src = await PDFDocument.load(bytes, { ignoreEncryption: true }), n = src.getPageCount();
      const idx = f.range.trim() ? parseRange(f.range, n) : [...Array(n).keys()];
      if (!idx.length) throw new Error(`${f.name}: no pages match “${f.range}” (it has ${n})`);
      for (let c = 0; c < f.copies; c++) for (const p of await out.copyPages(src, idx)) out.addPage(p); // fresh copies per pass: one page object can't sit in a document twice
    } else {
      const img = /\.png$/i.test(f.name) ? await out.embedPng(bytes) : await out.embedJpg(bytes);
      for (let c = 0; c < f.copies; c++) out.addPage([img.width, img.height]).drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
    }
  }
  return out.save();
}

async function print(sel) {
  if (busy || !sel.length) return;
  busy = true; setSt("Preparing the print…");
  try {
    const url = URL.createObjectURL(new Blob([await build(sel, await lib())], { type: "application/pdf" }));
    const old = $("#pfr"); if (old) { URL.revokeObjectURL(old.dataset.u); old.remove() }
    // window.open after an await is a blocked pop-up; a hidden same-origin iframe can print instead
    const fr = document.createElement("iframe");
    fr.id = "pfr"; fr.dataset.u = url; fr.title = "Print"; fr.style.cssText = "position:fixed;left:-9999px;top:0;width:820px;height:620px;border:0";
    fr.onload = () => setTimeout(() => {
      try { fr.contentWindow.focus(); fr.contentWindow.print(); setSt("Print dialog opened · leave Copies at 1, set colour and 2-sided there") }
      catch (_) { setSt("The browser wouldn’t open the print dialog · use “Open the PDF” below") }
    }, 500); // the PDF viewer inside the frame needs a beat after load
    fr.src = url; document.body.appendChild(fr);
    const l = $("#plink"); l.href = url; l.hidden = false;
  } catch (err) { setSt("Couldn’t prepare the print: " + (err?.message || err)) }
  finally { busy = false }
}
