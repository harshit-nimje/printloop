import { WSB, API, parseRange } from "./core.js";
import { h, mount, list, fileIco } from "./ui.js";
import { lib } from "./pdf.js";

/* The shop PC end. Two ways in: the PC reserves a code and shows it as a QR (the phone scans it),
   or someone types the code the phone is showing. Both end up on the same socket. */

const AUTO_CLEAR = 10 * 60000;
const fileType = n => /\.pdf$/i.test(n) ? "application/pdf" : /\.(png|jpe?g)$/i.test(n) ? "image/" + n.split(".").pop().toLowerCase().replace("jpg", "jpeg") : "application/octet-stream";
const isPdf = n => /\.pdf$/i.test(String(n)), isImg = n => /\.(png|jpe?g)$/i.test(String(n));

let ws = null, raf = 0, clr = 0, got = 0, status = "", files = [], code = "", qrSvg = "", busy = false, failed = false;

export function shopView() {
  document.title = "PrintLoop \u00b7 Shop PC";
  const app = $("#app");
  app.innerHTML = "";
  render(app);
  reserve(app);
}

const $ = s => document.querySelector(s);
// status changes are frequent; rebuilding the whole stage on each one would replay the card
// animation for every file. Patch the header line, re-render only when the stage changes.
const setStatus = s => { status = s; const p = document.querySelector("#app .top p"); if (p) p.textContent = s };
const ago = t => { const s = Math.max(0, Math.round((t - Date.now()) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` };

function render(app) {
  const head = h("header", { class: "top" },
    h("div", { class: "av", style: "--c:var(--accent)" }, "P"),
    h("div", { class: "grow" }, h("h1", null, "Shop PC"), h("p", null, status || "Getting a code\u2026")),
    files.length ? h("button", { class: "ib", "data-pc": "clear", "aria-label": "Clear files" }, "\u2715") : null);

  const stage = files.length
    ? h("div", null,
        h("div", { class: "two", style: "margin-bottom:12px" },
          h("button", { class: "big", "data-pc": "all" }, `Print all ${files.length}`),
          h("button", { class: "big ghost", "data-pc": "clear" }, "Next runner")),
        h("div", { class: "sub", style: "margin-bottom:12px;text-align:center" }, "Copies and pages are applied before the dialog opens. Set B&W / 2-sided in the dialog itself."),
        h("div", { id: "fl", style: "display:flex;flex-direction:column;gap:12px" }))
    : h("div", { class: "qrwrap" },
        h("div", { class: "qrbox", id: "qr" }, qrSvg ? null : h("div", { class: "spin" })),
        code ? h("div", { class: "qrdigits" }, ...String(code).split("").map(c => h("span", null, c))) : null,
        h("div", { class: "sub center" }, code ? "Scan this with the phone that is sending" : " "),
        failed ? h("button", { class: "big", "data-pc": "retry" }, "Try again") : null,
        h("details", { class: "orcode" },
          h("summary", null, "Or type the code from the phone"),
          h("div", { class: "two", style: "margin-top:8px" },
            h("input", { type: "text", id: "sc", inputmode: "numeric", maxlength: "6", placeholder: "000000", autocomplete: "off" }),
            h("button", { class: "big", "data-pc": "use" }, "Connect"))));

  mount(app, h("div", { style: "display:flex;flex-direction:column;height:100%" }, head, h("div", { id: "runbody" }, stage)));
  if (qrSvg && $("#qr")) $("#qr").innerHTML = qrSvg;
  syncFiles();

  app.onclick = e => {
    const t = e.target.closest("[data-pc]"); if (!t) return;
    const a = t.dataset.pc;
    if (a === "clear") return reset(app);
    if (a === "retry") return reserve(app);
    if (a === "use") { const v = ($("#sc")?.value || "").trim(); if (!/^\d{6}$/.test(v)) return toast("Enter the 6 digits"); return useCode(app, v); }
    if (a === "all") return printJobs(files.map((f, i) => ({ f, copies: f.copies || 1, range: rangeOf(i) })).filter(x => x.f.state === "ok")).catch(err => toast(err.message));
    if (a === "print") { const i = +t.dataset.i; return printJobs([{ f: files[i], copies: files[i].copies || 1, range: rangeOf(i) }]).catch(err => toast(err.message)); }
    if (a === "copies") { const f = files[+t.dataset.i]; f.copies = Math.max(1, Math.min(10, (f.copies || 1) + (+t.dataset.d))); return syncFiles(); }
  };
  app.onkeydown = e => { if (e.key === "Enter" && e.target.id === "sc") { e.preventDefault(); const v = e.target.value.trim(); if (/^\d{6}$/.test(v)) useCode(app, v) } };
}

/* ---------- getting a code ---------- */
async function reserve(app) {
  status = "Getting a code\u2026"; render(app);
  try {
    const r = await fetch(API + "/api/pair", { method: "POST" });
    const d = await r.json();
    if (!d.code) throw new Error(d.error || "Couldn\u2019t get a code");
    failed = false;
    code = String(d.code);
    status = "Waiting for a phone to scan";
    const { default: qrcode } = await import("./vendor/qrcode.mjs");
    const q = qrcode(0, "M"); q.addData(code); q.make();
    qrSvg = q.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
    render(app);
    receive(app, code);
  } catch (e) { failed = true; status = e.message || "Couldn\u2019t get a code"; render(app); toast(status); }
}

function useCode(app, v) {
  busy = false;
  if (ws) { ws.onclose = null; ws.close(); ws = null }
  code = v; qrSvg = ""; status = "Connecting\u2026"; render(app);
  receive(app, v);
}

/* ---------- the transfer ---------- */
async function receive(app, c) {
  if (busy) return;
  busy = true;
  let pc = null, cur = null;
  const servers = await ice();
  const w = ws = new WebSocket(WSB + `/ws/d?code=${c}&role=pc`);
  const fail = m => { busy = false; status = m || "That code is wrong or has expired"; render(app) };
  w.onerror = () => fail();
  w.onclose = () => { if (!got && !pc) fail() };
  w.onmessage = async e => {
    let m; try { m = JSON.parse(e.data) } catch (_) { return }
    if (m.t === "sdp") {
      if (pc) pc.close();
      pc = new RTCPeerConnection({ iceServers: servers });
      pc.onicecandidate = ev => ev.candidate && w.send(JSON.stringify({ t: "ice", c: ev.candidate }));
      pc.onconnectionstatechange = () => { if (pc.connectionState === "failed" && !got) fail("Couldn\u2019t connect to the phone. Put it on mobile data and try a new code.") };
      pc.ondatachannel = ev => {
        const dc = ev.channel; dc.binaryType = "arraybuffer";
        setStatus("Connected \u00b7 receiving\u2026");
        let chunks = [];
        dc.onmessage = x => {
          if (typeof x.data !== "string") { chunks.push(x.data); if (cur) { cur.bytes += x.data.byteLength; if (!raf) raf = requestAnimationFrame(() => { raf = 0; syncFiles() }) } return }
          let d; try { d = JSON.parse(x.data) } catch (_) { return }
          if (d.t === "meta") {
            cur = { name: String(d.name || "file"), owner: String(d.owner || ""), pages: +d.pages | 0, colour: !!d.colour, two: !!d.two, copies: Math.max(1, +d.copies | 0), note: String(d.note || ""), size: +d.size || 0, bytes: 0, state: "recv", url: "", why: "", range: "" };
            chunks = []; files.push(cur); busy = false; files.length === 1 ? render(app) : syncFiles();
          } else if (d.t === "end" && cur) {
            if (!(cur.size > 0)) { cur.state = "bad"; cur.why = "File missing on the phone. Ask the owner to resend." }
            else if (cur.bytes !== cur.size) { cur.state = "bad"; cur.why = "Transfer incomplete. Run it again." }
            else { cur.url = URL.createObjectURL(new Blob(chunks, { type: fileType(cur.name) })); cur.state = "ok"; got++ }
            chunks = []; cur = null; syncFiles();
          } else if (d.t === "done") {
            setStatus(`${got} file${got === 1 ? "" : "s"} received \u00b7 clears in 10 min`);
            clr = setTimeout(() => reset(app), AUTO_CLEAR);
          }
        };
      };
      await pc.setRemoteDescription(m.d); await pc.setLocalDescription(await pc.createAnswer()); w.send(JSON.stringify({ t: "sdp", d: pc.localDescription }));
    } else if (m.t === "ice" && pc) try { await pc.addIceCandidate(m.c) } catch (_) { }
    else if (m.t === "left" && !got) fail("Phone disconnected");
  };
}

/* ---------- files ---------- */
function syncFiles() {
  const fl = $("#fl"); if (!fl) return;
  list(fl, files.map((f, i) => ({
    k: "f" + i, v: h("div", { class: "job" },
      h("div", { class: "file" }, fileIco(f.name),
        h("div", { class: "grow" }, h("div", { class: "fn" }, f.name),
          h("div", { class: "sub" }, `${f.owner} \u00b7 ${f.pages} pages \u00b7 ${Math.max(1, Math.round(f.size / 1024))} KB`))),
      h("div", { class: "chips" },
        h("span", { class: "chip due" }, f.copies + "\u00d7 copy"),
        h("span", { class: "spec" }, `${f.colour ? "Colour" : "B&W"} \u00b7 ${f.two ? "2-sided" : "1-sided"}`)),
      f.note ? h("div", { class: "note" }, f.note) : null,
      f.state === "recv" ? h("div", { class: "prog" }, h("i")) : null,
      f.state === "recv" ? h("div", { class: "sub" }, `Receiving\u2026 ${Math.round((f.bytes / Math.max(1, f.size)) * 100)}%`) : null,
      f.state === "bad" ? h("div", { class: "warn" }, f.why) : null,
      f.state === "ok" ? h("div", null,
        h("div", { class: "prow" },
          h("span", { class: "plbl" }, "Copies"),
          h("span", { class: "step" },
            h("button", { "data-pc": "copies", "data-i": i, "data-d": "-1", "aria-label": "One copy less" }, "\u2212"),
            h("b", null, String(f.copies)),
            h("button", { "data-pc": "copies", "data-i": i, "data-d": "1", "aria-label": "One copy more" }, "+"))),
        h("div", { class: "prow" },
          h("span", { class: "plbl" }, "Pages"),
          h("input", { type: "text", id: "rg" + i, placeholder: "all, or 1-3,5", value: f.range })),
        h("div", { class: "two" },
          h("button", { class: "big", "data-pc": "print", "data-i": i }, "Print"),
          h("a", { class: "big ghost", href: f.url, download: f.name }, "Save"))) : null
    )
  })));
}

/* Copies and the page range are baked into a fresh PDF before the dialog opens, because the browser
   gives no way to set copies or a range. Colour and duplex are the driver's job, not ours.
   Printing goes through a hidden iframe: window.open() after an await is blocked as a pop-up. */
const rangeOf = i => ($("#rg" + i)?.value || "").trim();

async function buildPdf(items) {
  const L = await lib();
  const out = await L.PDFDocument.create();
  for (const { f, copies, range } of items) {
    const blob = await (await fetch(f.url)).blob();
    if (isPdf(f.name)) {
      const src = await L.PDFDocument.load(await blob.arrayBuffer(), { ignoreEncryption: true });
      const idx = range ? parseRange(range, src.getPageCount()) : src.getPageIndices();
      if (!idx.length) throw new Error("No pages in that range for " + f.name);
      for (let c = 0; c < copies; c++) (await out.copyPages(src, idx)).forEach(pg => out.addPage(pg));
    } else if (isImg(f.name)) {
      const buf = await blob.arrayBuffer();
      const img = /jpe?g$/i.test(f.name) ? await out.embedJpg(buf) : await out.embedPng(buf);
      const s = Math.min(1, 515 / img.width, 762 / img.height);
      for (let c = 0; c < copies; c++) out.addPage([595, 842]).drawImage(img, { x: (595 - img.width * s) / 2, y: (842 - img.height * s) / 2, width: img.width * s, height: img.height * s });
    }
  }
  if (!out.getPageCount()) throw new Error("Nothing to print");
  return new Blob([await out.save()], { type: "application/pdf" });
}

async function printJobs(items) {
  if (!items.length) return toast("No files ready yet");
  const url = URL.createObjectURL(await buildPdf(items));
  const fr = document.createElement("iframe");
  fr.style.cssText = "position:fixed;left:-9999px;top:0;width:820px;height:620px;border:0";
  fr.src = url;
  document.body.appendChild(fr);
  await new Promise(r => { fr.onload = r; setTimeout(r, 1600) });
  setTimeout(() => { try { fr.contentWindow.focus(); fr.contentWindow.print() } catch (_) { toast("Printing is blocked here. Use Save and print from the file.") } }, 600);
  setTimeout(() => { fr.remove(); URL.revokeObjectURL(url) }, 180000);
}

function reset(app) {
  clearTimeout(clr); files.forEach(f => f.url && URL.revokeObjectURL(f.url));
  files = []; got = 0; busy = false; qrSvg = ""; code = "";
  if (ws) { ws.onclose = null; ws.close(); ws = null }
  status = ""; render(app); reserve(app);
}

function toast(t) { const e = document.getElementById("toast"); if (!e) return; try { e.textContent = t; e.hidePopover(); e.showPopover(); setTimeout(() => { try { e.hidePopover() } catch (_) { } }, 2600) } catch (_) { } }
