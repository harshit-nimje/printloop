// pages/share.js — one device to another, over WebRTC.
//
// This is not the shop flow. Nothing here is a print order, nothing is priced, and nothing is stored: the
// server hands out a six-digit code and relays the handshake (offer, answer, ICE) through the same Durable
// Object the shop pairing uses. The bytes themselves go straight between the two devices, so a 40 MB scan
// never touches D1, KV or the worker, and it costs nothing to run.
//
// Two roles, one room:
//   sender   signs in, asks for a code, shows it as digits and a QR, then offers a data channel
//   receiver types or scans the code, answers, and saves what arrives
import { WSB, ice } from "./core.js";
import { h, mountAll, fileIco } from "./ui.js";
import qrcode from "./qr.js";

// the QR as a data URL, so it is a plain <img> the patcher can reconcile like any other node
const qrImg = text => { const q = qrcode(0, "M"); q.addData(text); q.make(); return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(q.createSvgTag({ cellSize: 6, margin: 2, scalable: true })) };
const MAXFILE = 100 * 1024 * 1024; // one file. A phone that holds more than this in memory loses the tab
const MAXALL = 200 * 1024 * 1024;
const size = n => n < 1024 ? n + " B" : n < 1048576 ? Math.round(n / 1024) + " KB" : (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + " MB";
const BACK = h("svg", { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2.2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, h("path", { d: "M15 5l-7 7 7 7" }));
const TICK = h("svg", { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2.4, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, h("path", { d: "M4.5 12.5l5 5 10-11" }));

const CSS = `
.share{display:flex;flex-direction:column;gap:14px}
.shpick{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.shpick button{display:flex;flex-direction:column;align-items:center;gap:8px;padding:22px 12px;border-radius:18px;background:var(--surface);border:1px solid var(--line);font-weight:600;font-size:14px;color:var(--ink)}
.shpick button:active{transform:scale(.98)}
.shpick button small{font-weight:400;font-size:12px;color:var(--muted);text-align:center;line-height:1.35}
.shcode{display:flex;justify-content:center;gap:6px;margin:6px 0 2px}
.shcode span{width:42px;height:54px;border-radius:12px;background:var(--surface);border:1px solid var(--line);display:grid;place-items:center;font-size:24px;font-weight:600;font-variant-numeric:tabular-nums}
.shqr{display:grid;place-items:center;padding:10px;border-radius:18px;background:#fff;width:max-content;margin:0 auto}
.shqr svg{display:block;width:168px;height:168px}
.shdrop{display:flex;flex-direction:column;align-items:center;gap:6px;padding:24px 16px;border-radius:18px;border:1.5px dashed var(--line);background:var(--surface);text-align:center}
.shdrop b{font-size:14px}.shdrop small{font-size:12px;color:var(--muted)}
.shfiles{display:flex;flex-direction:column;gap:8px}
.shfile{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:14px;background:var(--surface);border:1px solid var(--line)}
.shfile .grow{flex:1;min-width:0}
.shfile .fn{font-size:13px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.shfile .sub{font-size:11.5px;color:var(--muted)}
.shfile a,.shfile button{font-size:12px;font-weight:600;color:var(--accent);background:none;border:0;padding:6px 8px;border-radius:10px}
.shtyped{display:flex;gap:8px;align-items:center}
.shtyped input{flex:1;height:52px;border-radius:14px;background:var(--surface);border:1px solid var(--line);text-align:center;font-size:22px;font-weight:600;letter-spacing:.32em;font-variant-numeric:tabular-nums;color:var(--ink)}
.shbar{height:4px;border-radius:99px;background:var(--line);overflow:hidden}
.shbar i{display:block;height:100%;background:var(--accent);border-radius:99px;transition:width .2s}
`;

export function mount(root, { api, toast, prefill }) {
  if (!document.getElementById("share-css")) { const s = document.createElement("style"); s.id = "share-css"; s.textContent = CSS; document.head.appendChild(s) }

  let mode = prefill ? "recv" : "pick";   // pick | send | recv
  let code = "", typed = prefill || "", exp = 0;
  let step = "idle";                      // idle | wait | live | done
  let err = "", note = "";
  let picked = [], got = [];
  let pc = null, dc = null, ws = null, pumping = false, dead = false;
  let queue = [], acked = new Set(), prog = { i: 0, n: 0, pct: 0 };
  let tick = 0;

  const draw = () => { try { mountAll(root, view()) } catch (_) { } };
  const say = t => { note = t; draw() };

  function stop() {
    dead = true; clearInterval(tick);
    try { dc?.close() } catch (_) { } try { pc?.close() } catch (_) { } try { ws?.close() } catch (_) { }
    dc = pc = ws = null;
    for (const g of got) if (g.url) URL.revokeObjectURL(g.url);
  }

  const clock = ms => { const s = Math.max(0, Math.round((ms - Date.now()) / 1000)); return s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : "expired" };

  /* ---------- sender ---------- */
  async function roll() {
    mode = "send"; step = "wait"; err = ""; picked = []; got = []; draw();
    try {
      const d = await api("/api/share", { method: "POST" });
      if (!d?.code) throw new Error(d?.error || "No code");
      code = String(d.code); exp = d.exp; step = "idle"; note = "";
      draw(); room("s");
      clearInterval(tick); tick = setInterval(() => { if (dead) return clearInterval(tick); if (Date.now() > exp) { clearInterval(tick); if (step !== "done") { say("That code expired. Start again."); step = "idle"; try { ws?.close() } catch (_) { } ws = null } } else draw() }, 1000);
    } catch (e) { step = "idle"; err = e.message || "Couldn\u2019t get a code"; draw() }
  }

  async function room(role) {
    let tk = "";
    if (role === "s") { try { tk = (await api("/api/ws-ticket", { method: "POST" })).ticket || "" } catch (_) { } if (!tk) { err = "Sign in again to share"; return draw() } }
    const w = ws = new WebSocket(WSB + `/ws/s?code=${code}&role=${role}${tk ? "&t=" + encodeURIComponent(tk) : ""}`);
    w.onopen = () => { if (role === "s" && step === "idle") { step = "wait"; note = picked.length ? "Waiting for the other device" : "Pick files, then wait for the other device"; draw() } };
    w.onerror = () => { };
    w.onclose = () => {
      if (dead || w !== ws) return;
      ws = null;
      if (step === "live" || step === "done") return;
      step = "idle"; say(role === "s" ? "Lost the server connection" : "Couldn\u2019t reach the other device");
    };
    let chain = Promise.resolve();
    w.onmessage = e => { chain = chain.then(() => onSig(e, role)).catch(() => { }) }; // an ICE candidate must never overtake the offer it belongs to
  }

  async function onSig(e, role) {
    let m; try { m = JSON.parse(e.data) } catch { return }
    if (m.t === "peer") { if (role === "s") { say("Other device found \u00b7 connecting\u2026"); offer().catch(() => say("Couldn\u2019t open the link \u00b7 try again")) } else say("Sender found \u00b7 connecting\u2026") }
    else if (m.t === "sdp" && role === "r") answer(m.d).catch(() => say("Couldn\u2019t open the link \u00b7 ask for a new code"));
    else if (m.t === "ice" && pc) { try { await pc.addIceCandidate(m.c) } catch (_) { } }
    else if (m.t === "left" && role === "s" && step !== "done") { step = "wait"; say("The other device left"); try { dc?.close() } catch (_) { } }
  }

  async function offer() {
    if (pc) { try { pc.close() } catch (_) { } }
    const p = pc = new RTCPeerConnection({ iceServers: await ice() });
    p.onicecandidate = ev => ev.candidate && ws?.readyState === 1 && ws.send(JSON.stringify({ t: "ice", c: ev.candidate }));
    p.onconnectionstatechange = () => { if (p !== pc) return; if (p.connectionState === "failed") { step = "wait"; say("The direct link failed. Put both devices on the same network, or add a TURN key to the worker.") } };
    dc = p.createDataChannel("f"); dc.binaryType = "arraybuffer";
    dc.onopen = () => { step = "live"; if (!picked.length) { say("Connected \u00b7 add files to send"); return } queue = picked.map((_, i) => i); acked = new Set(); pump() };
    dc.onmessage = x => { let m; try { m = JSON.parse(x.data) } catch { return } if (m.t === "ack") { acked.add(m.i); prog.pct = 100; draw() } };
    await p.setLocalDescription(await p.createOffer());
    ws?.readyState === 1 && ws.send(JSON.stringify({ t: "sdp", d: p.localDescription }));
  }

  async function pump() {
    if (pumping) return; pumping = true;
    try {
      while (queue.length && dc?.readyState === "open") {
        const i = queue.shift(), f = picked[i], CH = Math.min(pc?.sctp?.maxMessageSize || 65536, 262144);
        prog = { i, n: picked.length, pct: 0 }; draw();
        dc.send(JSON.stringify({ t: "meta", i, n: picked.length, name: f.name, size: f.size, type: f.type || "" }));
        dc.bufferedAmountLowThreshold = 1 << 20;
        for (let o = 0; o < f.size; o += CH) {
          if (dc.bufferedAmount > 4 << 20) await new Promise(r => dc.onbufferedamountlow = r);
          dc.send(await f.slice(o, o + CH).arrayBuffer());
          if (o % (CH * 16) === 0) { prog.pct = Math.round(o / f.size * 100); draw() }
        }
        dc.send(JSON.stringify({ t: "end", i }));
      }
      if (dc?.readyState === "open") dc.send(JSON.stringify({ t: "done" }));
      step = "done"; prog.pct = 100; say(""); draw();
    } catch (_) { say("Sending stopped \u00b7 try again") } finally { pumping = false }
  }

  /* ---------- receiver ---------- */
  async function join(c) {
    const clean = String(c || "").replace(/\D/g, "");
    if (clean.length !== 6) { err = "Enter the six digits"; return draw() }
    mode = "recv"; step = "idle"; err = ""; note = "Looking for the sender\u2026"; got = []; draw();
    try {
      const d = await api(`/api/share?code=${clean}`);
      if (!d?.ok) { err = "That code is wrong or has expired"; note = ""; return draw() }
      code = clean; exp = d.exp;
    } catch (_) { err = "Couldn\u2019t reach the server"; note = ""; return draw() }
    step = "wait"; draw(); room("r");
  }

  async function answer(d) {
    if (pc) { try { pc.close() } catch (_) { } }
    const p = pc = new RTCPeerConnection({ iceServers: await ice() });
    p.onicecandidate = ev => ev.candidate && ws?.readyState === 1 && ws.send(JSON.stringify({ t: "ice", c: ev.candidate }));
    p.onconnectionstatechange = () => { if (p !== pc) return; if (p.connectionState === "failed") { step = "wait"; say("The direct link failed. Put both devices on the same network.") } };
    p.ondatachannel = ev => {
      dc = ev.channel; dc.binaryType = "arraybuffer"; step = "live"; say("Receiving\u2026"); draw();
      let cur = null, parts = [];
      dc.onmessage = x => {
        if (typeof x.data !== "string") { if (cur) { parts.push(x.data); cur.bytes += x.data.byteLength; if (cur.bytes % (1 << 19) < x.data.byteLength) draw() } return }
        let m; try { m = JSON.parse(x.data) } catch { return }
        if (m.t === "meta") { cur = { i: m.i, n: m.n, name: String(m.name || "file"), type: m.type || "", size: m.size | 0, bytes: 0 }; parts = []; draw() }
        else if (m.t === "end" && cur) {
          const blob = new Blob(parts, { type: cur.type }), url = URL.createObjectURL(blob);
          got.push({ name: cur.name, size: blob.size, url, blob }); cur = null; parts = [];
          try { dc.send(JSON.stringify({ t: "ack", i: m.i })) } catch (_) { }
          draw();
        } else if (m.t === "done") { step = "done"; say(""); draw() }
      };
      dc.onclose = () => { if (step !== "done") { step = "wait"; say("The sender disconnected") } };
    };
    await p.setRemoteDescription(d); await p.setLocalDescription(await p.createAnswer());
    ws?.readyState === 1 && ws.send(JSON.stringify({ t: "sdp", d: p.localDescription }));
  }

  const saveAll = () => { for (const g of got) { const a = document.createElement("a"); a.href = g.url; a.download = g.name; document.body.appendChild(a); a.click(); a.remove() } };
  const canShare = () => typeof navigator.canShare === "function" && got.length > 0;
  const osShare = async () => { try { await navigator.share({ files: got.map(g => new File([g.blob], g.name, { type: g.blob.type || "application/octet-stream" })) }) } catch (_) { } };

  /* ---------- view ---------- */
  function view() {
    const head = h("header", { class: "top" },
      h("button", { class: "ib", "data-act": "back", "aria-label": "Back" }, BACK),
      h("div", null, h("h1", null, "Share"), h("p", null, "Send files to another device, device to device")));

    if (mode === "pick") return [head, h("div", { class: "pgbody share" },
      h("div", { class: "shpick" },
        h("button", { "data-act": "send" }, h("div", null, "\u2197"), "Send", h("small", null, "Show a code and send files from this device")),
        h("button", { "data-act": "recv" }, h("div", null, "\u2199"), "Receive", h("small", null, "Type or scan a code to get files"))),
      h("div", { class: "sub", style: "text-align:center" }, "Nothing is uploaded. Files travel straight between the two devices and stop existing when you close this page."))];

    if (mode === "send") return [head, h("div", { class: "pgbody share" },
      !code
        ? (err ? h("div", { class: "warn" }, err) : h("div", { class: "shdrop" }, h("div", { class: "spin" }), h("small", null, "Getting a code\u2026")))
        : [
          h("div", { class: "sub", style: "text-align:center" }, step === "done" ? "All files sent" : step === "live" ? `Sending ${prog.n ? prog.i + 1 : 1} of ${prog.n || 1}` : "Show this code to the other device"),
          h("div", { class: "shcode" }, ...[...code].map(c => h("span", null, c))),
          h("div", { class: "shqr" }, h("img", { src: qrImg(`${location.origin}${location.pathname}#share=${code}`), width: 168, height: 168, alt: "Code " + code })),
          h("div", { class: "sub", style: "text-align:center" }, `Scan it with the other device\u2019s camera, or type the digits. ${exp ? "Expires in " + clock(exp) : ""}`),
          step === "live" || step === "done"
            ? h("div", { class: "shbar" }, h("i", { style: `width:${prog.pct || 0}%` }))
            : h("div", { class: "shdrop" },
              h("b", null, picked.length ? `${picked.length} file${picked.length === 1 ? "" : "s"} ready` : "Add files to send"),
              h("small", null, picked.length ? picked.reduce((a, f) => a + f.size, 0) + " bytes" : "PDFs, photos, anything up to " + size(MAXFILE)),
              h("label", { class: "big ghost", style: "margin-top:8px", for: "shin" }, picked.length ? "Change files" : "Choose files"),
              h("input", { id: "shin", type: "file", multiple: true, hidden: true, "data-pick": "1" })),
          picked.length && step !== "live" && step !== "done"
            ? h("div", { class: "shfiles" }, ...picked.map(f => h("div", { class: "shfile" },
              fileIco(f.name), h("div", { class: "grow" }, h("div", { class: "fn" }, f.name), h("div", { class: "sub" }, size(f.size))))))
            : null,
          step === "done" ? h("button", { class: "big", "data-act": "again" }, "Send something else") : null,
        ],
      note ? h("div", { class: "sub", style: "text-align:center" }, note) : null,
      err ? h("div", { class: "warn" }, err) : null)];

    // receive
    const waiting = !code;
    return [head, h("div", { class: "pgbody share" },
      waiting ? [
        h("div", { class: "sub" }, "Type the six digits the other device is showing"),
        h("div", { class: "shtyped" },
          h("input", { id: "shc", type: "text", inputmode: "numeric", autocomplete: "off", maxlength: "6", placeholder: "\u2022\u2022\u2022\u2022\u2022\u2022", value: typed, "data-typed": "1" }),
          h("button", { class: "big", "data-act": "join", disabled: typed.replace(/\D/g, "").length !== 6 }, "Join")),
        h("div", { class: "sub", style: "text-align:center" }, "Or scan the QR on the sending device with your camera \u2014 it opens this page with the code filled in."),
      ] : [
        h("div", { class: "sub", style: "text-align:center" }, step === "done" ? "Received" : step === "live" ? "Receiving\u2026" : "Waiting for the sender\u2026"),
        step === "live" || step === "wait" ? h("div", { class: "shbar" }, h("i", { style: `width:${step === "live" ? 70 : 12}%` })) : null,
      ],
      got.length ? h("div", { class: "shfiles" }, ...got.map(g => h("div", { class: "shfile" },
        fileIco(g.name), h("div", { class: "grow" }, h("div", { class: "fn" }, g.name), h("div", { class: "sub" }, size(g.size))),
        h("a", { href: g.url, download: g.name }, "Save")))) : null,
      got.length > 1 ? h("div", { class: "two" },
        h("button", { class: "big", "data-act": "saveall" }, `Save all ${got.length}`),
        canShare() ? h("button", { class: "big ghost", "data-act": "osshare" }, "Share\u2026") : null) : null,
      step === "done" ? h("button", { class: "big ghost", "data-act": "again" }, "Receive something else") : null,
      note ? h("div", { class: "sub", style: "text-align:center" }, note) : null,
      err ? h("div", { class: "warn" }, err) : null)];
  }

  /* ---------- events ---------- */
  root.onclick = async e => {
    const b = e.target.closest("button,a,label"); if (!b) return;
    const act = b.dataset.act;
    if (act === "back") { stop(); return }
    if (act === "send") { stop(); dead = false; return roll() }
    if (act === "recv") { stop(); dead = false; mode = "recv"; typed = ""; code = ""; step = "idle"; err = ""; note = ""; return draw() }
    if (act === "join") return join(typed);
    if (act === "again") { stop(); dead = false; mode = "pick"; code = ""; typed = ""; step = "idle"; picked = []; got = []; err = ""; note = ""; exp = 0; return draw() }
    if (act === "saveall") return saveAll();
    if (act === "osshare") return osShare();
  };
  root.onchange = e => {
    const i = e.target; if (!i.dataset.pick) return;
    const list = [...i.files]; i.value = ""; if (!list.length) return;
    const big = list.find(f => f.size > MAXFILE);
    if (big) return toast(`${big.name} is over ${size(MAXFILE)}`);
    const all = list.reduce((a, f) => a + f.size, 0);
    if (all > MAXALL) return toast(`That is ${size(all)} \u00b7 keep it under ${size(MAXALL)}`);
    picked = list;
    if (step === "idle") { step = "wait"; note = "Waiting for the other device" }
    if (dc?.readyState === "open") { queue = picked.map((_, k) => k); acked = new Set(); pump() }
    draw();
  };
  root.oninput = e => { if (e.target.dataset.typed) { typed = e.target.value.replace(/\D/g, "").slice(0, 6); draw() } };

  if (prefill) join(prefill);
  draw();
  return { stop, refresh: draw };
}
