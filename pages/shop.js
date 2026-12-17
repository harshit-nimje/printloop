import { API, WSB, ice, parseRange, padFor } from "./core.js";
import { h, mount, list, fileIco } from "./ui.js";
import qrcode from "./qr.js";
import { vq } from "./version.js";
import { createNet } from "./net.js";
import { L } from "./core.js";
const $ = s => document.querySelector(s), AUTO_CLEAR = 10 * 60000, STALL = 25000;
// 6.19.4 — the same cap as the store and the worker (L.maxCopies), not a third copy of 50
const MAXC = () => L.maxCopies;
const kindOf = n => /\.pdf$/i.test(n) ? "pdf" : /\.png$/i.test(n) ? "png" : /\.jpe?g$/i.test(n) ? "jpg" : "other";
const MIME = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", other: "application/octet-stream" };
const qrSvg = text => { const q = qrcode(0, "M"); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 8, margin: 2, scalable: true }) };
let stopPrev = null;
const net = createNet({ api: () => API });

// The shop PC lives in its own layer over the class app, so switching to the class feed and back keeps the
// code, the room and every received file. preview(blob, name, pages) and onFile() come from app.js.
let title = "";
export function showShop(on) {
  const host = $("#shoppc"); if (!host) return;
  if (on && host.hidden !== false) title = document.title;
  host.hidden = !on; $("#app").style.maxWidth = on ? "720px" : "";
  document.title = on ? "PrintLoop \u00b7 Shop PC" : title || "PrintLoop";
}

// The shop PC is always the receiver: it reserves a code, shows it as a QR and as six digits, and sits in the room.
// The runner's phone scans or types it. Nothing here needs an account.
export function shopView({ preview, onFile } = {}) {
  stopPrev?.();
  let app = $("#shoppc");
  if (!app) { app = document.createElement("div"); app.id = "shoppc"; $("#app").appendChild(app) }
  app.innerHTML = ""; showShop(true);
  mount(app, h("div", { style: "display:flex;flex-direction:column;height:100%" },
    h("header", { class: "top" }, h("span", { class: "av", style: "--c:var(--accent)" }, "P"), // a <span>: .top>div{flex:1} would stretch it
      h("div", null, h("h1", null, "Shop PC"), h("p", null, "On the runner\u2019s phone: Run \u2192 Send to PC")),
      h("button", { class: "act ghost", "data-pc": "feed" }, "Class feed")),
    h("div", { id: "runbody" },
      /* 7.23.0 — two panels on a desktop, one column on a phone. The page used to be a single 640px column centred in
         the window: on a 1920 counter screen that is a QR code in the middle with empty paper either side. The pair
         panel is what you look at once, the files are what you work through, so they sit side by side — and the left
         one sticks while the right one scrolls. No new script, no image: one grid and the same nodes. */
      h("div", { class: "pcgrid" },
        h("div", { class: "pcleft" },
          h("div", { class: "job center pcpair" },
            h("div", { class: "pclbl" }, "Scan to pair"),
            h("div", { id: "qr", class: "qrbox", "aria-label": "Pairing QR code" }),
            h("div", { class: "pcor" }, h("span", null, "or type the code")),
            h("div", { id: "pcode", class: "code", "aria-label": "Pairing code" }),
            h("div", { id: "sres", class: "sub", role: "status", "aria-live": "polite" }, "Getting a code\u2026"),
            h("div", { id: "sdiag", class: "sub", style: "opacity:.7" }))),
        h("div", { class: "pcright" },
          h("div", { class: "pchead" },
            h("h2", null, "Incoming"),
            h("span", { class: "pcsub", id: "pccount" }, "")),
          h("div", { id: "fl", style: "display:flex;flex-direction:column;gap:12px" }),
          h("div", { id: "pempty", class: "pcempty" },
            h("div", { class: "pcemark", "aria-hidden": "true" }, "\u2192"),
            h("div", null, h("b", null, "Nothing here yet"),
              h("div", { class: "sub" }, "Send from the runner\u2019s phone: Run \u2192 Send to PC. Files land here and print together."))),
      h("div", { id: "pbar", hidden: true },
        h("div", { class: "two" },
          h("button", { class: "big", "data-pc": "all" }, "Print all"),
          h("button", { class: "big ghost", "data-pc": "clear" }, "Clear \u00b7 next runner")),
        // 6.7.3 — 2-sided is the print dialog's setting, not the page's, so the page has to be told what the dialog
        // is about to do. With this on, a document with an odd number of pages is closed out with a blank back and
        // the next document starts on a fresh sheet, instead of on the back of somebody else's last page.
        h("div", { class: "prow", style: "margin-top:8px" },
          h("span", null, "Printing 2-sided",
            h("span", { class: "sub", id: "duplexwhy", style: "display:block;margin-top:2px" }, duplexWhy())),
          h("button", { class: "tgl", role: "switch", "data-pc": "duplex", "aria-checked": "true", "aria-label": "Printing 2-sided" }))),
      h("div", { id: "pnote", class: "note", hidden: true }, "Copies and page range are already built into what you print, so leave the print dialog on 1 copy. Colour and 2-sided can\u2019t be set from a web page \u2014 set the switch above to match the dialog."))),
      )));
  const qr = $("#qr"), codeEl = $("#pcode"), res = $("#sres"), diag = $("#sdiag"), fl = $("#fl"), pbar = $("#pbar"), pnote = $("#pnote");

  let icep = null, code = "", exp = 0, peers = 0, rws = null, pc = null, dc = null, up = false, mode = "wait", joinedAt = 0, fails = 0, rolling = false, dead = false;
  let files = [], cur = null, chunks = [], got = 0, clr = 0, raf = 0, rt = 0, tk = 0, wd = 0;
  // 6.7.3 — follows what the documents asked for until the operator says otherwise
  let duplex = true, duplexTouched = false;
  /* 7.34.0 — the switch says what the batch actually is, in the same words an operator would use after looking at the
     page counts. The odd/even analysis belongs here and not in the switch itself: a 2-sided document printed on a
     1-sided dialog puts every page on its own sheet, so turning the switch off because nothing needed a blank back
     would double the paper. What the odd pages decide is whether a blank back is needed at all. */
  function duplexWhy(ok = []) {   // a declaration, not a const: the markup above calls it while this scope is still building
    if (!ok.length) return "A document with an odd number of pages gets a blank back, so two never share a sheet";
    const two = ok.filter(f => f.two), odd = two.filter(f => f.pages % 2);
    if (two.length !== ok.length) return `Mixed \u2014 ${ok.length - two.length} of ${ok.length} asked for 1-sided, so the dialog is your call`;
    if (!odd.length) return `Every one of the ${ok.length} asked for 2-sided and ends on an even page, so no blank back is needed`;
    if (ok.length === 1) return `2-sided, ${odd[0].pages} pages: odd, and nothing follows it, so no blank back is needed`;
    return `2-sided, and ${odd.length} of ${ok.length} end on an odd page: each gets a blank back, so two never share a sheet`;
  }
  const say = (t, bad) => { res.textContent = t; res.className = bad ? "warn" : "sub" };
  const dg = () => { diag.textContent = `code ${code || "-"} \u00b7 server room: ${peers} socket${peers === 1 ? "" : "s"} \u00b7 link: ${up ? "up" : pc ? pc.connectionState : "none"}` };
  const send = o => { try { if (dc?.readyState === "open") { dc.send(JSON.stringify(o)); return true } } catch (_) { } return false };

  /* ---------- the code: reserve, show, sit in the room ---------- */
  function closeRoom() {
    if (rws) { rws.onclose = rws.onerror = rws.onmessage = null; try { rws.close() } catch (_) { } rws = null }
    if (pc) { try { pc.close() } catch (_) { } pc = null } dc = null; up = false; cur = null; chunks = [];
  }
  async function roll(why) {
    if (rolling || dead) return; rolling = true; // reset on every exit below (finally)
    clearTimeout(rt); closeRoom(); peers = 0; mode = "wait"; say(why || "Getting a code\u2026");
    try {
      const d = await net.json("/api/pair", { method: "POST", fallback: (s) => "server said " + s });
      code = d.code; exp = d.exp; fails = 0;
      qr.innerHTML = qrSvg(code); codeEl.innerHTML = [...code].map(c => `<span>${c}</span>`).join("");
      openRoom(); dg();
    } catch (e) {
      fails++; say(`Couldn\u2019t get a code (${e.message || "no connection"}). Trying again\u2026`, true);
      rt = setTimeout(() => roll(), Math.min(2000 * fails, 15000));
    } finally { rolling = false }
  }
  function openRoom() {
    const w = rws = new WebSocket(WSB + `/ws/d?code=${code}&role=pc`); // opened now, not when a phone arrives: the room only exists while someone is in it
    w.onopen = () => { if (mode === "wait") say("Waiting for a phone to scan") };
    w.onerror = () => { };
    w.onclose = () => {
      if (w !== rws || dead) return;
      if (up) return; // the data channel outlives its signalling socket; roll once it is idle
      fails++; say("Lost the server connection \u00b7 getting a new code\u2026", true);
      rt = setTimeout(() => roll(), Math.min(1500 * fails, 15000));
    };
    let chain = Promise.resolve(); icep = ice(); // handled one at a time: an ICE candidate must not overtake the offer it belongs to
    w.onmessage = e => { chain = chain.then(() => onSig(e)).catch(() => { }) };
    const onSig = async e => {
      let m; try { m = JSON.parse(e.data) } catch { return }
      if (m.t === "peer") { mode = "joined"; joinedAt = Date.now(); say("Phone joined \u00b7 connecting\u2026") }
      else if (m.t === "sdp") await answer(m.d);
      else if (m.t === "ice" && pc) try { await pc.addIceCandidate(m.c) } catch (_) { }
      else if (m.t === "left" && !up && mode !== "done") { mode = "wait"; say("The phone left before the link came up. Scan again.", true) }
    };
  }
  async function answer(d) {
    if (pc) { try { pc.close() } catch (_) { } } up = false;
    const p = pc = new RTCPeerConnection({ iceServers: await (icep || ice()) });
    p.onicecandidate = ev => ev.candidate && rws?.readyState === 1 && rws.send(JSON.stringify({ t: "ice", c: ev.candidate }));
    p.onconnectionstatechange = () => {
      if (p !== pc) return; dg();
      if (p.connectionState === "failed") { up = false; mode = "wait"; say("The direct link to the phone failed. Put the phone on mobile data and scan again.", true) }
    };
    p.ondatachannel = ev => {
      dc = ev.channel; dc.binaryType = "arraybuffer"; up = true; mode = "recv"; say("Phone connected \u00b7 receiving\u2026"); dg();
      dc.onclose = () => { if (p !== pc) return; up = false; if (files.some(f => f.state === "recv")) stall("The connection dropped mid-file. Scan again to resend.") };
      dc.onmessage = onData;
    };
    await p.setRemoteDescription(d); await p.setLocalDescription(await p.createAnswer());
    rws?.readyState === 1 && rws.send(JSON.stringify({ t: "sdp", d: p.localDescription }));
  }

  /* ---------- receiving ---------- */
  const sync = () => {
    // 7.23.0 — the right panel says how many are waiting, and says so plainly when there are none
    const n = files.length, cnt = $("#pccount"), empty = $("#pempty");
    if (cnt) cnt.textContent = n ? `${n} file${n === 1 ? "" : "s"} \u00b7 ${files.reduce((t, f) => t + (f.n || f.copies || 1), 0)} copies` : "";
    if (empty) empty.hidden = n > 0;
    list(fl, files.map(f => ({
      k: f.key, v: h("div", { class: "job" },
        h("div", { class: "file" }, fileIco(f.name),
          h("div", { class: "grow" }, h("div", { class: "fn" }, f.name), h("div", { class: "sub" }, `${f.owner} \u00b7 ${f.pages} page${f.pages === 1 ? "" : "s"}`))),
        h("div", { class: "chips" }, h("span", { class: "chip due" }, f.copies + "\u00d7 copy"), h("span", { class: "spec" }, `${f.colour ? "Colour" : "B&W"} \u00b7 ${f.two ? "2-sided" : "1-sided"}`)),
        f.note ? h("div", { class: "note" }, f.note) : null,
        f.state === "recv" ? h("div", { class: "prog" }, h("i")) : null,
        f.state === "recv" ? h("div", { class: "sub" }, `Receiving\u2026 ${Math.round((f.bytes / Math.max(1, f.size)) * 100)}%`) : null,
        f.state === "wait" ? h("div", { class: "warn" }, f.why) : null,
        f.state === "bad" ? h("div", { class: "warn" }, f.why) : null,
        f.state === "ok" && f.kind !== "other" ? h("div", { class: "prow" },
          h("div", { class: "step", role: "group", "aria-label": "Copies" },
            h("button", { "data-pc": "dn", "data-k": f.key, "aria-label": "Fewer copies" }, "\u2212"), h("b", null, String(f.n)), h("button", { "data-pc": "up", "data-k": f.key, "aria-label": "More copies" }, "+")),
          h("input", { type: "text", class: "rng", "data-pc": "rng", "data-k": f.key, placeholder: f.pages ? `Pages (all ${f.pages})` : "Pages (all)", value: f.range, "aria-label": "Page range, for example 1-3,5", oninput: e => { f.range = e.target.value } })) : null,
        f.state === "ok" && f.kind === "other" ? h("div", { class: "sub" }, "This type can\u2019t be printed from here. Save it and open it in its own app.") : null,
        f.state === "ok" ? h("div", { class: "two" },
          f.kind !== "other" ? h("button", { class: "big", "data-pc": "print", "data-k": f.key, disabled: f.busy }, f.busy ? "Preparing\u2026" : "Print") : null,
          preview ? h("button", { class: "big ghost", "data-pc": "pv", "data-k": f.key, disabled: f.busy }, "Preview") : null,
          h("a", { class: "big ghost", href: f.url, download: f.name }, "Save")) : null,
        f.err ? h("div", { class: "warn" }, f.err) : null)
    })));
    const ok = files.filter(f => f.state === "ok" && f.kind !== "other");
    // 6.7.3 — until the operator touches it, the chain follows the documents: every one of them asked for 2-sided,
    // so every odd one gets its blank back. A mixed chain is the operator's call, and the switch is right there.
    if (!duplexTouched) duplex = ok.length ? ok.every(f => f.two) : true;
    const why = $("#duplexwhy"); if (why) why.textContent = duplexWhy(ok);   // 7.34.0 — the caption follows the batch
    pbar.hidden = !files.length; pnote.hidden = !ok.length;
    pbar.querySelector('[data-pc="all"]').hidden = ok.length < 2;
    const tg = pbar.querySelector('[data-pc="duplex"]'); if (tg) tg.setAttribute("aria-checked", String(!!duplex));
  };
  const later = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; sync() }) };
  function onData(x) {
    if (typeof x.data !== "string") { if (cur) { chunks.push(x.data); cur.bytes += x.data.byteLength; cur.last = Date.now(); later() } return }
    let d; try { d = JSON.parse(x.data) } catch { return }
    if (d.t === "meta") {
      const key = (d.b || "x") + ":" + (d.i | 0);
      let f = files.find(y => y.key === key);
      if (!f) files.push(f = { key, n: 0, range: "" });
      Object.assign(f, { name: String(d.name || "file"), owner: String(d.owner || ""), pages: +d.pages | 0, colour: !!d.colour, two: !!d.two, copies: Math.max(1, +d.copies | 0), note: String(d.note || ""), size: +d.size || 0, bytes: 0, state: "recv", why: "", err: "", last: Date.now(), busy: false });
      f.kind = kindOf(f.name); f.n = Math.min(MAXC(), f.n || f.copies);
      if (f.url) { URL.revokeObjectURL(f.url); f.url = "" }
      cur = f; chunks = []; mode = "recv"; sync();
    } else if (d.t === "end" && cur && cur.key === (d.b || "x") + ":" + (d.i | 0)) {
      const f = cur; cur = null;
      if (f.size > 0 && f.bytes === f.size) { f.blob = new Blob(chunks, { type: MIME[f.kind] }); f.url = URL.createObjectURL(f.blob); f.state = "ok"; got++; send({ t: "ack", b: d.b, i: d.i, ok: true }); onFile?.() }
      else {
        send({ t: "ack", b: d.b, i: d.i, ok: false });
        if (!f.asked && f.size > 0) { f.asked = true; f.state = "wait"; f.why = "Arrived short \u00b7 asked the phone to send it again"; send({ t: "resend", b: d.b, i: d.i }) }
        else { f.state = "bad"; f.why = f.size > 0 ? "Transfer incomplete. Scan again to resend." : "File missing on the phone. Ask the owner to repost." }
      }
      chunks = []; sync();
    } else if (d.t === "done") {
      const bad = files.filter(f => f.state === "wait").length;
      if (!bad) { mode = "done"; say(`${got} file${got === 1 ? "" : "s"} received \u00b7 clears in 10 min`); clearTimeout(clr); clr = setTimeout(() => reset(), AUTO_CLEAR) }
    }
  }
  // a file that stops growing for 25 s is marked, asked for again once, and never left silently "receiving"
  function stall(why) {
    for (const f of files) if (f.state === "recv") {
      const [b, i] = f.key.split(":");
      if (!f.asked && send({ t: "resend", b, i: +i })) { f.asked = true; f.state = "wait"; f.why = why || "No data for 25 s \u00b7 asked the phone to send it again" }
      else { f.state = "bad"; f.why = why || "The transfer stalled. Scan again to resend." }
    }
    cur = null; chunks = []; sync();
  }

  /* ---------- printing: build a fresh PDF with the copies and the page range baked in ---------- */
  async function build(fs, two) {
    const { PDFDocument } = await (await import(vq("./tools.js"))).lib(), out = await PDFDocument.create();
    for (const f of fs) {
      const bytes = new Uint8Array(await f.blob.arrayBuffer()); let src;
      if (f.kind === "pdf") src = await PDFDocument.load(bytes, { ignoreEncryption: true });
      else { // an image becomes one A4 page, scaled to fit
        src = await PDFDocument.create(); const img = f.kind === "png" ? await src.embedPng(bytes) : await src.embedJpg(bytes);
        const W = 595.28, H = 841.89, s = Math.min(W / img.width, H / img.height, 1), w = img.width * s, ht = img.height * s;
        src.addPage([W, H]).drawImage(img, { x: (W - w) / 2, y: (H - ht) / 2, width: w, height: ht });
      }
      const n = src.getPageCount(), idx = f.range.trim() ? parseRange(f.range, n) : [...Array(n).keys()];
      if (!idx.length) throw new Error(`${f.name}: pages "${f.range}" match nothing (the file has ${n}).`);
      for (let c = 0; c < f.n; c++) {
        const pages = await out.copyPages(src, idx);
        for (const p of pages) out.addPage(p);
        // 6.7.3 — a copy that ends on a front side takes the next document's page 1 on its back. One blank closes
        // the run out on a whole sheet. The last copy of the last document ends the chain: nothing follows it, so
        // a blank there would be a sheet nobody asked for.
        const last = f === fs[fs.length - 1] && c === f.n - 1;
        for (let k = last ? 0 : padFor(pages.length, two); k > 0; k--) {
          const { width, height } = pages[0].getSize();
          out.addPage([width, height]);
        }
      }
    }
    return out.save();
  }
  function printPdf(bytes) { // a hidden iframe: window.open after an await is a blocked pop-up
    const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" })), fr = document.createElement("iframe");
    fr.style.cssText = "position:fixed;left:-9999px;width:820px;height:620px;border:0"; fr.setAttribute("aria-hidden", "true");
    fr.onload = () => setTimeout(() => { try { fr.contentWindow.focus(); fr.contentWindow.print() } catch (_) { } }, 700); // the PDF viewer needs a beat after load
    fr.src = url; document.body.appendChild(fr);
    setTimeout(() => { fr.remove(); URL.revokeObjectURL(url) }, 180000);
    return url;
  }
  let printing = false;
  async function print(fs, owner) {
    if (printing) return; printing = true; fs.forEach(f => { f.busy = true; f.err = "" }); sync();
    try { printPdf(await build(fs, duplex)) }
    catch (e) { (owner || fs[0] || {}).err = "Couldn\u2019t prepare it: " + (e.message || e) }
    finally { printing = false; fs.forEach(f => f.busy = false); sync() } // every exit clears the guard, or the second try silently does nothing
  }

  app.onclick = e => {
    const t = e.target.closest("[data-pc]"); if (!t) return;
    const a = t.dataset.pc, f = files.find(x => x.key === t.dataset.k);
    if (a === "clear") return reset();
    if (a === "feed") { location.hash = ""; return }
    if (a === "all") return print(files.filter(x => x.state === "ok" && x.kind !== "other"), null);
    if (a === "duplex") { duplex = !duplex; duplexTouched = true; return sync() }
    if (!f) return;
    if (a === "up") { f.n = Math.min(MAXC(), f.n + 1); sync() }
    else if (a === "dn") { f.n = Math.max(1, f.n - 1); sync() }
    else if (a === "print") print([f], f);
    else if (a === "pv") look(f);
  };
  // show exactly what will print: the copies and the page range already applied. Other types as they came.
  async function look(f) {
    if (f.kind === "other") return preview(f.blob, f.name, f.pages);
    f.busy = true; f.err = ""; sync();
    try { preview(new Blob([await build([f], duplex)], { type: "application/pdf" }), f.name.replace(/\.[^.]+$/, "") + " \u00b7 as it will print.pdf", null) }
    catch (e) { f.err = "Couldn\u2019t prepare the preview: " + (e.message || e) }
    finally { f.busy = false; sync() }
  }
  app.onkeydown = e => { if (e.key === "Enter" && e.target.dataset?.pc === "rng") { e.preventDefault(); e.target.closest(".job")?.querySelector('[data-pc="print"]')?.click() } };

  function reset() { // the next runner needs a fresh code: the old one already belongs to the last phone
    clearTimeout(clr); files.forEach(f => f.url && URL.revokeObjectURL(f.url)); files = []; got = 0; sync();
    return roll("New code for the next runner");
  }

  /* ---------- watchdog: poll the room, spot stalls, roll the code before it dies ---------- */
  async function tick() {
    if (dead || !code) return;
    try {
      const d = await net.json(`/api/pair?code=${code}`);
      peers = d.peers | 0; if (d.exp) exp = d.exp; else if (!up) exp = 1
    } catch (_) { }
    dg();
    const idle = !up && !rolling && mode !== "recv" && mode !== "joined";
    if (idle && exp && exp - Date.now() < 60000) return roll("Fresh code ready"); // a dead code must never stay on screen
    if (mode === "wait" && peers >= 2) { mode = "joined"; joinedAt = joinedAt || Date.now(); say("Phone joined \u00b7 connecting\u2026") }
    else if (mode === "joined" && !up && Date.now() - joinedAt > 20000) say("A phone joined but the direct link isn\u2019t coming up. Put the phone on mobile data and scan again.", true);
    else if (mode === "wait" && peers <= 1 && rws?.readyState === 1) say("Waiting for a phone to scan");
  }
  tk = setInterval(tick, 4000);
  wd = setInterval(() => { if (files.some(f => f.state === "recv" && Date.now() - f.last > STALL)) stall() }, 2000);
  const bye = () => { dead = true; clearTimeout(rt); clearTimeout(clr); clearInterval(tk); clearInterval(wd); closeRoom() }; // a lingering socket makes the next phone's join a 409
  // a tab restored from bfcache comes back dead: the code on screen is the one that died with the page, and the
  // phone that scans it gets a 409 while the PC looks fine. Wake up and roll a fresh one instead.
  const wake = e => {
    if (!e.persisted || !dead) return;
    dead = false; tk = setInterval(tick, 4000);
    wd = setInterval(() => { if (files.some(f => f.state === "recv" && Date.now() - f.last > STALL)) stall() }, 2000);
    roll("Fresh code ready");
  };
  addEventListener("pagehide", bye); addEventListener("beforeunload", bye); addEventListener("pageshow", wake);
  stopPrev = () => { bye(); removeEventListener("pagehide", bye); removeEventListener("beforeunload", bye); removeEventListener("pageshow", wake); files.forEach(f => f.url && URL.revokeObjectURL(f.url)) };
  sync(); roll();
}
