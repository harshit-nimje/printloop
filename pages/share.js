// pages/share.js — one device to another, over WebRTC.
//
// This is not the shop flow. Nothing here is a print order, nothing is priced, and nothing is stored: the
// server hands out a six-digit code and relays the handshake (offer, answer, ICE) through a Durable Object
// of its own. The bytes go straight between the two devices, so a 40 MB scan never touches D1, KV or the
// worker, and it costs nothing to run.
//
// Two roles, one room:
//   sender   signs in, asks for a code, shows it as digits and a QR, then offers a data channel
//   receiver types or scans the code, answers, and saves what arrives
//
// The engine is deliberately defensive, because the two ends are two phones on a college network:
//   · 16 KB chunks — the size every browser accepts, whatever it advertises as maxMessageSize
//   · the pump waits on bufferedAmountLow instead of flooding the channel and dropping the link
//   · every file is framed (meta → bytes → end) so a dropped chunk is a failed file, not a corrupt one
//   · the receiver enforces its own size caps: a sender cannot push more than the page can hold
//   · Stop, Retry and per-file state, because "sending…" with no way out is not a state, it is a trap
import { WSB, ice } from "./core.js";
import { h, mountAll, fileIco } from "./ui.js";
import qrcode from "./qr.js";

// the QR as a data URL, so it is a plain <img> the patcher can reconcile like any other node
const qrImg = text => { const q = qrcode(0, "M"); q.addData(text); q.make(); return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(q.createSvgTag({ cellSize: 6, margin: 2, scalable: true })) };
const MAXFILE = 100 * 1024 * 1024; // one file. A phone that holds more than this in memory loses the tab
const MAXALL = 200 * 1024 * 1024;
const CH = 16 * 1024;              // chunk size on the data channel: safe for every SCTP implementation
const CHR = 64 * 1024;             // chunk size over the relay socket: fewer round trips, well under the 1 MB limit
const RELAY_WAIT = 9000;           // how long to wait for a direct link before falling back to the relay
const HIGH = 1 << 20;              // stop feeding the channel past 1 MB of buffered bytes
const size = n => n < 1024 ? n + " B" : n < 1048576 ? Math.round(n / 1024) + " KB" : (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + " MB";
// a received name becomes a filename on someone's phone: no separators, no control characters, no dotfiles
const safeName = n => { const s = String(n || "file").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").replace(/^\.+/, "_").slice(-120); return s || "file" };
const pct = (a, b) => b ? Math.max(0, Math.min(100, Math.round(a / b * 100))) : 0;

const I = {
  send: h("svg", { width: 24, height: 24, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 1.9, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, h("path", { d: "M12 19V5M6 11l6-6 6 6" })),
  recv: h("svg", { width: 24, height: 24, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 1.9, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, h("path", { d: "M12 5v14M6 13l6 6 6-6" })),
  back: h("svg", { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2.2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, h("path", { d: "M15 5l-7 7 7 7" })),
  copy: h("svg", { width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 1.9, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, h("path", { d: "M9 9h10v10H9zM5 15V5h10" })),
  lock: h("svg", { width: 14, height: 14, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 1.9, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, h("path", { d: "M6 11h12v9H6zM9 11V8a3 3 0 016 0v3" })),
  tick: h("svg", { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2.6, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, h("path", { d: "M4.5 12.5l5 5 10-11" })),
};

const CSS = `
.share{display:flex;flex-direction:column;gap:14px;padding-bottom:24px}
.shcard{background:var(--surface);border:1px solid var(--line);border-radius:18px;padding:18px;display:flex;flex-direction:column;gap:12px}
.shcard.flat{background:transparent;border:0;padding:0}
.shlead{font-size:13.5px;line-height:1.45;color:var(--muted)}
.shlead b{color:var(--ink);font-weight:600}
.shsteps{display:flex;flex-direction:column;gap:10px;margin-top:2px}
.shstep{display:flex;gap:10px;align-items:flex-start;font-size:13px;line-height:1.4;color:var(--muted)}
.shstep i{flex:none;width:20px;height:20px;border-radius:99px;display:grid;place-items:center;font-size:11px;font-weight:700;font-style:normal;background:color-mix(in srgb,var(--accent) 12%,transparent);color:var(--accent);margin-top:1px}
.shstep b{color:var(--ink);font-weight:600}
.shpick{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.shpick button{display:flex;flex-direction:column;align-items:flex-start;gap:8px;padding:16px;border-radius:16px;background:var(--surface);border:1px solid var(--line);text-align:left;transition:border-color .15s,transform .12s}
.shpick button:active{transform:scale(.985)}
.shpick .shico{width:34px;height:34px;border-radius:11px;display:grid;place-items:center;background:color-mix(in srgb,var(--accent) 12%,transparent);color:var(--accent)}
.shpick b{font-size:14px;font-weight:600}
.shpick small{font-size:11.5px;line-height:1.35;color:var(--muted)}
.shcode{display:flex;justify-content:center;gap:6px}
.shcode span{width:42px;height:54px;border-radius:12px;background:var(--bg);border:1px solid var(--line);display:grid;place-items:center;font-size:24px;font-weight:600;font-variant-numeric:tabular-nums}
.shqr{display:grid;place-items:center;padding:10px;border-radius:16px;background:#fff;width:max-content;margin:0 auto;border:1px solid var(--line)}
.shqr img{display:block;width:160px;height:160px}
.shrow{display:flex;align-items:center;gap:8px;justify-content:center;flex-wrap:wrap}
.shmeta{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums}
.shcopy{display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 12px;border-radius:99px;background:var(--chip);color:var(--ink);font-size:12px;font-weight:600}
.shcopy:active{transform:scale(.97)}
.shdrop{display:flex;flex-direction:column;align-items:center;gap:6px;padding:22px 16px;border-radius:16px;border:1.5px dashed var(--line);background:var(--surface);text-align:center}
.shdrop b{font-size:14px;font-weight:600}.shdrop small{font-size:12px;color:var(--muted);line-height:1.4}
.shfiles{display:flex;flex-direction:column;gap:8px}
.shfile{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:14px;background:var(--surface);border:1px solid var(--line)}
.shfile .grow{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.shfile .fn{font-size:13px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.shfile .sub{font-size:11.5px;color:var(--muted);font-variant-numeric:tabular-nums}
.shp{height:4px;min-height:4px;border-radius:99px;background:var(--line);overflow:hidden;flex:none}
.shp i{display:block;height:4px;border-radius:99px;background:var(--accent);transition:width .15s linear}
.shfile.done .shp i{background:var(--done)}
.shfile.fail .shp i{background:var(--urgent)}
.shfile a,.shfile button.sv{font-size:12px;font-weight:600;color:var(--accent);padding:6px 8px;border-radius:10px;white-space:nowrap}
.shok{width:52px;height:52px;border-radius:99px;display:grid;place-items:center;background:color-mix(in srgb,var(--done) 14%,transparent);color:var(--done);margin:2px auto 4px}
.shbar{height:6px;border-radius:99px;background:var(--line);overflow:hidden}
.shbar i{display:block;height:100%;border-radius:99px;background:var(--accent);transition:width .15s linear}
.shtyped{display:flex;gap:8px;align-items:center}
.shtyped .big{width:auto;flex:none;padding:0 22px}
.shtyped input{flex:1;min-width:0;height:54px;border-radius:14px;background:var(--bg);border:1px solid var(--line);text-align:center;font-size:22px;font-weight:600;letter-spacing:.3em;font-variant-numeric:tabular-nums;color:var(--ink);font-family:inherit}
.shtyped input:focus{border-color:var(--accent);outline:none}
.shstate{display:flex;align-items:center;gap:8px;justify-content:center;font-size:13px;color:var(--muted);text-align:center;min-height:20px}
.shstate b{color:var(--ink);font-weight:600}
.shdot{width:7px;height:7px;border-radius:99px;background:var(--accent);flex:none;animation:shpulse 1.4s ease-in-out infinite}
.shdot.ok{background:var(--done);animation:none}
.shdot.bad{background:var(--urgent);animation:none}
@keyframes shpulse{0%,100%{opacity:.35}50%{opacity:1}}
.shacts{display:flex;gap:8px}
.shacts .big{flex:1}
.shnothing{display:flex;align-items:flex-start;gap:8px;font-size:12px;line-height:1.45;color:var(--muted)}
.shnothing svg{flex:none;margin-top:1px}
@media (prefers-reduced-motion:reduce){.shdot{animation:none}.shbar i,.shfile .bar i{transition:none}}
`;

export function mount(root, { api, toast, prefill }) {
  if (!document.getElementById("share-css")) { const s = document.createElement("style"); s.id = "share-css"; s.textContent = CSS; document.head.appendChild(s) }

  let mode = prefill ? "recv" : "pick";   // pick | send | recv
  let phase = "idle";                     // idle | code | wait | live | done | error
  let code = "", typed = prefill || "", exp = 0, copied = false;
  let msg = "", err = "";
  let out = [], got = [], total = 0;      // out: outgoing files, got: received files
  let pc = null, dc = null, ws = null, pumping = false, dead = false, aborted = false, linking = false;
  let relay = false, relayT = 0, srflx = 0, restarted = false; // relay: the worker carries the bytes when P2P cannot
  let cur = null;                         // the incoming file being assembled
  let want = 0;                           // how many files the sender announced
  let tick = 0, paintT = 0;

  const draw = () => { try { mountAll(root, view()) } catch (_) { } };
  // a transfer repaints on every chunk: cap it so a 40 MB file does not spend the tab on layout
  const paint = (now = false) => { if (now) { clearTimeout(paintT); paintT = 0; return draw() } if (paintT) return; paintT = setTimeout(() => { paintT = 0; draw() }, 110) };
  const say = (t, p) => { msg = t || ""; if (p) phase = p; paint(true) };

  function stop() {
    dead = true; aborted = true; clearInterval(tick); clearTimeout(paintT); clearTimeout(relayT); paintT = 0; relayT = 0;
    try { dc?.close() } catch (_) { } try { pc?.close() } catch (_) { } try { ws?.close() } catch (_) { }
    dc = pc = ws = null; cur = null;
    for (const g of got) if (g.url) URL.revokeObjectURL(g.url);
  }

  const clock = ms => { const s = Math.max(0, Math.round((ms - Date.now()) / 1000)); return s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : "expired" };
  const sentBytes = () => out.reduce((a, f) => a + (f.state === "done" ? f.size : f.sent), 0);
  const gotBytes = () => got.reduce((a, g) => a + g.size, 0) + (cur ? cur.got : 0);
  const recvPct = () => !want ? 0 : Math.min(100, Math.round((got.length + (cur && cur.size ? cur.got / cur.size : 0)) / want * 100));
  const outTotal = () => out.reduce((a, f) => a + f.size, 0);

  /* ---------- transport: a data channel when ICE gets through, the worker's socket when it cannot ----------
     Both carry the same framing (meta -> bytes -> end), so the pump and the receiver never care which is live.
     The relay costs nothing extra: the Durable Object room already forwards every message to the other socket,
     so a failed direct link degrades to "slower" instead of "add a TURN key". */
  let myRole = "";
  const open = () => relay ? (ws && ws.readyState === 1 ? ws : null) : (dc && dc.readyState === "open" ? dc : null);
  const push = d => { const c = open(); if (!c) throw new Error("no link"); c.send(d) };
  const backlog = () => relay ? (ws?.bufferedAmount || 0) : (dc?.bufferedAmount || 0);
  const CHUNK = () => relay ? CHR : CH;

  // wait until the pipe has drained enough to take another chunk
  const drain = async () => {
    if (relay) { while ((ws?.bufferedAmount || 0) > HIGH) { if (dead || aborted || !ws || ws.readyState !== 1) return; await new Promise(r => setTimeout(r, 15)) } return }
    if (!dc || dc.bufferedAmount <= HIGH) return;
    await new Promise(r => { dc.onbufferedamountlow = () => { dc.onbufferedamountlow = null; r() }; setTimeout(() => { try { dc.onbufferedamountlow = null } catch (_) { } r() }, 3000) });
  };

  function startRelay(why) {
    if (relay || dead || !ws || ws.readyState !== 1) return false;
    relay = true; clearTimeout(relayT); relayT = 0;
    try { dc?.close() } catch (_) { } dc = null;
    try { ws.send(JSON.stringify({ t: "relay" })) } catch (_) { return false }
    phase = "live";
    // srflx === 0 means no STUN server answered: the network blocks it, so a direct path was never possible
    say(why || (srflx ? "Relaying through PrintLoop \u00b7 slower, but it works on any network"
                      : "Relaying through PrintLoop \u00b7 this network blocks STUN, so there is no direct path"));
    for (const f of out) if (f.state !== "done" && f.state !== "sent") f.state = "wait";
    setTimeout(() => { if (!dead && out.length) pump() }, 30);
    return true;
  }

  // one handler for both pipes and both roles: bytes in, control out
  function onFrame(x) {
    if (typeof x.data !== "string") {
      if (myRole === "s" || !cur || cur.skip) return;
      cur.parts.push(x.data); cur.got += x.data.byteLength;
      if (cur.got > cur.size || gotBytes() > MAXALL) {
        cur.skip = true; cur.parts = []; aborted = true;
        try { push(JSON.stringify({ t: "abort" })) } catch (_) { }
        say(`That is over ${size(MAXALL)} \u00b7 stopped`, "error");
      } else paint();
      return;
    }
    let m; try { m = JSON.parse(x.data) } catch { return }
    if (m.t === "ack") { const f = out[m.i]; if (f) { f.state = "done"; paint() } return }
    if (m.t === "abort") { aborted = true; say("The other device stopped the transfer", "error"); return }
    if (m.t === "meta") {
      const s = m.size | 0;
      want = Math.max(want, m.n | 0, got.length + 1);
      cur = { i: m.i, name: safeName(m.name), type: String(m.type || "").slice(0, 100), size: s, got: 0, parts: [], skip: s > MAXFILE || total + s > MAXALL };
      if (cur.skip) say(`Skipped ${cur.name} \u00b7 over the ${s > MAXFILE ? size(MAXFILE) + " per file" : size(MAXALL) + " per session"} limit`);
      paint(true);
    } else if (m.t === "end" && cur) {
      if (!cur.skip) {
        const blob = new Blob(cur.parts, { type: cur.type }), url = URL.createObjectURL(blob);
        got.push({ name: cur.name, size: blob.size, url, blob }); total += blob.size;
        try { push(JSON.stringify({ t: "ack", i: m.i })) } catch (_) { }
      }
      cur = null; paint(true);
    } else if (m.t === "done") { phase = "done"; msg = ""; paint(true) }
  }

  /* ---------- sender ---------- */
  async function roll() {
    mode = "send"; phase = "code"; err = ""; msg = ""; code = ""; out = []; got = []; relay = false; myRole = "s"; draw();
    try {
      const d = await api("/api/share", { method: "POST" });
      if (!d?.code) throw new Error(d?.error || "No code");
      code = String(d.code); exp = d.exp; phase = "wait"; msg = "";
      draw(); room("s");
      clearInterval(tick); tick = setInterval(() => {
        if (dead) return clearInterval(tick);
        if (Date.now() > exp && phase !== "done" && phase !== "live") {
          clearInterval(tick); phase = "error"; err = "That code expired. Start again."; try { ws?.close() } catch (_) { } ws = null; draw();
        } else draw();
      }, 1000);
    } catch (e) { phase = "error"; err = e.message || "Couldn\u2019t get a code"; draw() }
  }

  async function room(role) {
    myRole = role;
    let tk = "";
    if (role === "s") { try { tk = (await api("/api/ws-ticket", { method: "POST" })).ticket || "" } catch (_) { } if (!tk) { phase = "error"; err = "Sign in again to share"; return draw() } }
    const w = ws = new WebSocket(WSB + `/ws/s?code=${code}&role=${role}${tk ? "&t=" + encodeURIComponent(tk) : ""}`);
    w.binaryType = "arraybuffer"; // relayed chunks arrive as ArrayBuffer, not Blob
    w.onopen = () => { if (role === "s" && phase === "wait") { msg = out.length ? "Waiting for the other device" : "Add files, then wait for the other device"; draw() } };
    w.onerror = () => { };
    w.onclose = () => {
      if (dead || w !== ws) return;
      ws = null;
      if (phase === "done") return;
      if (relay) { phase = "error"; err = "The relay connection dropped. Start again."; return draw() }
      if (phase === "live") return; // a direct link does not need the relay socket
      if (phase === "wait") { phase = "error"; err = role === "s" ? "Lost the server connection. Start again." : "Couldn\u2019t reach the sender. Check the code and try again."; draw() }
    };
    let chain = Promise.resolve();
    w.onmessage = e => {
      if (typeof e.data !== "string") { if (relay) onFrame(e); return } // a relayed chunk must not queue behind signalling
      let m = null; try { m = JSON.parse(e.data) } catch { return }
      if (m && (m.t === "meta" || m.t === "end" || m.t === "done" || m.t === "ack" || m.t === "abort")) { onFrame(e); return }
      chain = chain.then(() => onSig(e, role)).catch(() => { }); // an ICE candidate must never overtake the offer it belongs to
    };
  }

  async function onSig(e, role) {
    let m; try { m = JSON.parse(e.data) } catch { return }
    if (m.t === "peer") {
      // one offer at a time: a receiver retrying must not tear down a link that is already carrying a file
      if (role === "s") {
        if (linking || phase === "live" || pumping || relay) return;
        linking = true; say("Other device found \u00b7 connecting directly\u2026");
        offer().catch(() => { if (!startRelay()) say("Couldn\u2019t open the link \u00b7 try again", "error") }).finally(() => { linking = false });
      } else say("Sender found \u00b7 connecting\u2026");
    }
    else if (m.t === "sdp" && role === "r" && !pumping) answer(m.d).catch(() => say("Couldn\u2019t open the link \u00b7 ask for a new code", "error"));
    else if (m.t === "ice" && pc) { try { await pc.addIceCandidate(m.c || null) } catch (_) { } } // c:null = gathering finished
    else if (m.t === "relay") { // the sender gave up on the direct link and switched both of us to the relay
      relay = true; clearTimeout(relayT); phase = "live";
      try { dc?.close() } catch (_) { } dc = null;
      say("Relaying through PrintLoop \u00b7 slower, but it works on any network");
    }
    else if (m.t === "left" && role === "r" && phase !== "done") { phase = "wait"; say("The sender disconnected \u00b7 waiting for it to come back"); try { dc?.close() } catch (_) { } }
    else if (m.t === "left" && role === "s" && phase !== "done") { phase = "wait"; say("The other device left \u00b7 waiting for it to come back"); try { dc?.close() } catch (_) { } }
  }

  const rtc = async () => {
    if (pc) { try { pc.close() } catch (_) { } }
    const p = pc = new RTCPeerConnection({
      iceServers: await ice(),
      iceCandidatePoolSize: 4,     // start gathering before the offer exists, so connecting is a round trip shorter
      bundlePolicy: "max-bundle",  // one transport: one set of ports to get through, not three
      rtcpMuxPolicy: "require",
    });
    srflx = 0; restarted = false; // one ICE restart per peer connection
    p.onicecandidate = ev => {
      if (ws?.readyState !== 1) return;
      if (ev.candidate) {
        const t = String(ev.candidate.type || "");
        if (t === "srflx" || t === "relay") srflx++; // a public address came back: STUN itself is working
        ws.send(JSON.stringify({ t: "ice", c: ev.candidate }));
      } else ws.send(JSON.stringify({ t: "ice", c: null })); // gathering done, stop waiting on it
    };
    p.onconnectionstatechange = () => {
      if (p !== pc) return;
      const st = p.connectionState;
      if (st === "failed") {
        // one ICE restart before falling back: a NAT rebinding or a wifi blip usually recovers on the second try
        if (!restarted) { restarted = true; say("The direct link failed \u00b7 retrying\u2026"); renegotiate(); return }
        if (!startRelay()) { phase = "error"; err = "The direct link failed and the relay is unreachable. Check your connection and start again."; draw() }
      }
      if (st === "disconnected" && phase === "live") say("The link dropped \u00b7 trying to recover");
    };
    return p;
  };

  async function renegotiate() {
    const p = pc; if (!p) return;
    try {
      await p.setLocalDescription(await p.createOffer({ iceRestart: true }));
      if (ws?.readyState === 1) ws.send(JSON.stringify({ t: "sdp", d: p.localDescription }));
    } catch (_) { if (!startRelay()) { phase = "error"; err = "Couldn\u2019t restart the link"; draw() } }
  }

  async function offer() {
    const p = await rtc();
    dc = p.createDataChannel("f"); dc.binaryType = "arraybuffer"; dc.bufferedAmountLowThreshold = HIGH;
    dc.onopen = () => {
      if (relay) return; // already relayed: a late channel is not worth tearing the transfer down for
      clearTimeout(relayT); relayT = 0;
      phase = "live"; restarted = false;
      if (!out.length) say("Connected \u00b7 add files to send"); else { for (const f of out) if (f.state !== "done") f.state = "wait"; pump() }
    };
    // the receiver closing its tab must end the send, not leave the page saying "Sending" forever
    dc.onclose = () => { if (!relay && phase !== "done") { if (!startRelay("The other device dropped the direct link \u00b7 relaying")) { phase = "error"; err = "The other device disconnected"; draw() } } };
    dc.onerror = () => { };
    dc.onmessage = onFrame;
    await p.setLocalDescription(await p.createOffer());
    ws?.readyState === 1 && ws.send(JSON.stringify({ t: "sdp", d: p.localDescription }));
    // no channel after this long means ICE is not getting through: relay rather than fail
    clearTimeout(relayT);
    relayT = setTimeout(() => { if (!dead && !relay && (!dc || dc.readyState !== "open")) startRelay() }, RELAY_WAIT);
  }

  async function pump() {
    if (pumping || !open()) return;
    pumping = true; aborted = false;
    try {
      for (let i = 0; i < out.length; i++) {
        const f = out[i];
        if (dead || aborted || !open()) break;
        if (f.state === "done") continue;
        f.state = "sending"; f.sent = 0; paint(true);
        push(JSON.stringify({ t: "meta", i, n: out.length, name: f.name, size: f.size, type: f.type || "" }));
        const step = CHUNK();
        for (let o = 0; o < f.size; o += step) {
          if (dead || aborted || !open()) break;
          if (backlog() > HIGH) await drain();
          const end = Math.min(o + step, f.size);
          push(await f.file.slice(o, end).arrayBuffer());
          f.sent = end; paint();
        }
        if (dead || aborted || !open()) break;
        push(JSON.stringify({ t: "end", i }));
        f.state = "sent"; f.sent = f.size; paint(true); // the bytes are out; an ack turns it into "received"
      }
      if (!dead && !aborted && open()) { push(JSON.stringify({ t: "done" })); phase = "done"; msg = "" }
      else if (aborted) { phase = "error"; err = "Sending stopped" }
      else if (!open() && !dead) { if (!startRelay("The link dropped \u00b7 relaying through PrintLoop")) { phase = "error"; err = "The link dropped \u00b7 try again" } }
    } catch (_) { phase = "error"; err = "Sending stopped \u00b7 try again" }
    finally { pumping = false; paint(true) }
  }

  /* ---------- receiver ---------- */
  async function join(c) {
    const clean = String(c || "").replace(/\D/g, "");
    if (clean.length !== 6) { err = "Enter the six digits"; return draw() }
    mode = "recv"; phase = "wait"; err = ""; msg = "Looking for the sender\u2026"; got = []; cur = null; total = 0; want = 0; relay = false; myRole = "r"; draw();
    try {
      const d = await api(`/api/share?code=${clean}`);
      if (!d?.ok) { phase = "idle"; err = "That code is wrong or has expired"; msg = ""; return draw() }
      code = clean;
    } catch (_) { phase = "idle"; err = "Couldn\u2019t reach the server"; msg = ""; return draw() }
    phase = "wait"; msg = "Waiting for the sender to connect\u2026"; draw(); room("r");
  }

  async function answer(d) {
    const p = await rtc();
    p.ondatachannel = ev => {
      if (relay) { try { ev.channel.close() } catch (_) { } return } // the relay is already carrying it
      dc = ev.channel; dc.binaryType = "arraybuffer"; dc.bufferedAmountLowThreshold = HIGH;
      phase = "live"; say("Receiving\u2026");
      dc.onmessage = onFrame;
      dc.onclose = () => { if (!relay && phase !== "done") { phase = "error"; err = "The sender disconnected"; draw() } };
      dc.onerror = () => { if (!relay && phase !== "done") { phase = "error"; err = "The link failed mid-transfer"; draw() } };
    };
    await p.setRemoteDescription(d); await p.setLocalDescription(await p.createAnswer());
    ws?.readyState === 1 && ws.send(JSON.stringify({ t: "sdp", d: p.localDescription }));
  }
  const saveOne = g => { const a = document.createElement("a"); a.href = g.url; a.download = g.name; document.body.appendChild(a); a.click(); a.remove() };
  const saveAll = () => { for (const g of got) saveOne(g) };
  const canShare = () => typeof navigator.canShare === "function" && got.length > 0;
  const osShare = async () => { try { await navigator.share({ files: got.map(g => new File([g.blob], g.name, { type: g.blob.type || "application/octet-stream" })) }) } catch (_) { } };
  const copyCode = async () => { try { await navigator.clipboard.writeText(code); copied = true; draw(); setTimeout(() => { copied = false; draw() }, 1600) } catch (_) { toast("Code: " + code) } };

  /* ---------- view ---------- */
  const head = sub => h("header", { class: "top" },
    h("button", { class: "ib", "data-act": "shback", "aria-label": "Back" }, I.back),
    h("div", null, h("h1", null, "Share"), h("p", null, sub)));

  const fileRow = (name, sub, p, cls, bar = true) => h("div", { class: "shfile " + (cls || "") },
    fileIco(name), h("div", { class: "grow" }, h("div", { class: "fn" }, name), h("div", { class: "sub" }, sub),
      bar ? h("div", { class: "shp" }, h("i", { style: `width:${p}%` })) : null));

  // which pipe is carrying the bytes. Worth showing: relayed means slower, and it explains itself.
  const transportChip = () => relay ? h("span", { class: "chip" }, "Relayed \u00b7 slower") : null;
  const statusLine = () => {
    const ok = phase === "done", bad = phase === "error";
    const t = bad ? err : msg || (ok ? "" : "");
    if (!t) return null;
    return h("div", { class: "shstate" }, h("span", { class: "shdot" + (ok ? " ok" : bad ? " bad" : "") }), h("span", null, t));
  };

  function pickView() {
    return [head("Send a file to the phone next to you"),
      h("div", { class: "pgbody share" },
        h("div", { class: "shcard" },
          h("div", { class: "shlead" }, "Two devices, one code. Nothing is uploaded \u2014 the file goes straight from one to the other."),
          h("div", { class: "shsteps" },
            h("div", { class: "shstep" }, h("i", null, "1"), h("span", null, h("b", null, "One device shows a code."), " Six digits, or a QR to scan.")),
            h("div", { class: "shstep" }, h("i", null, "2"), h("span", null, h("b", null, "The other types it in."), " No account needed to receive.")),
            h("div", { class: "shstep" }, h("i", null, "3"), h("span", null, h("b", null, "Pick files and watch them land."), " Save them one by one or all at once.")))),
        h("div", { class: "shpick" },
          h("button", { "data-act": "shsend" }, h("div", { class: "shico" }, I.send), h("b", null, "Send"), h("small", null, "Show a code from this device")),
          h("button", { "data-act": "shrecv" }, h("div", { class: "shico" }, I.recv), h("b", null, "Receive"), h("small", null, "Type a code to get files"))),
        h("div", { class: "shnothing" }, I.lock, h("span", null, "Direct between the two devices when your networks allow it, relayed through PrintLoop when they do not. Either way nothing is stored: the bytes exist in this tab until you save them, and stop existing when you close it.")))];
  }

  function sendView() {
    if (!code) return [head("Sending from this device"),
      h("div", { class: "pgbody share" },
        h("div", { class: "shcard" }, err
          ? h("div", { class: "warn" }, err)
          : h("div", { class: "shdrop" }, h("div", { class: "shdot" }), h("b", null, "Getting a code\u2026"), h("small", null, "One moment."))),
        h("div", { class: "shacts" }, h("button", { class: "big ghost", "data-act": "shback" }, "Back")))];

    const live = phase === "live" || phase === "done";
    const overall = live || phase === "error" ? pct(sentBytes(), outTotal() || 1) : 0;
    return [head(phase === "done" ? "All files sent" : live ? "Sending" : "Waiting for the other device"),
      h("div", { class: "pgbody share" },
        // the code has done its job once the last byte is out: after that the card is a receipt, not a QR
        phase === "done"
          ? h("div", { class: "shcard", style: "text-align:center" },
              h("div", { class: "shok" }, I.tick),
              h("b", { style: "font-size:17px;font-weight:600" }, out.length === 1 ? "File sent" : `${out.length} files sent`),
              h("div", { class: "shmeta", style: "justify-content:center" }, `${size(outTotal())} \u00b7 ${relay ? "delivered through PrintLoop\u2019s relay" : "delivered straight to the other device"}`),
              relay ? h("div", { class: "shrow" }, transportChip()) : null)
          : h("div", { class: "shcard" },
              h("div", { class: "shlead", style: "text-align:center" }, live ? "Keep both screens on until this finishes." : "On the other device: Share \u2192 Receive, then type this."),
              h("div", { class: "shcode" }, ...[...code].map(c => h("span", null, c))),
              h("div", { class: "shqr" }, h("img", { src: qrImg(`${location.origin}${location.pathname}#share=${code}`), width: 160, height: 160, alt: "Code " + code })),
              h("div", { class: "shrow" },
                h("button", { class: "shcopy", "data-act": "shcopy" }, I.copy, copied ? "Copied" : "Copy code"),
                h("span", { class: "shmeta" }, Date.now() < exp ? `\u00b7 expires in ${clock(exp)}` : "\u00b7 expired")),
              statusLine(),
              transportChip() ? h("div", { class: "shrow" }, transportChip()) : null),

        out.length
          ? h("div", { class: "shfiles" }, ...out.map((f, i) => fileRow(f.name,
              f.state === "done" ? size(f.size) + " \u00b7 received" : f.state === "sent" ? size(f.size) + " \u00b7 sent" : f.state === "sending" ? `${size(f.sent)} of ${size(f.size)}` : size(f.size),
              pct(f.state === "done" ? f.size : f.sent, f.size), f.state === "done" ? "done" : "", f.state !== "wait")))
          : h("div", { class: "shdrop" },
            h("b", null, "Add files to send"),
            h("small", null, `PDFs, photos, anything up to ${size(MAXFILE)} each`),
            h("label", { class: "big ghost", style: "margin-top:8px", for: "shin" }, "Choose files"),
            h("input", { id: "shin", type: "file", multiple: true, hidden: true, "data-pick": "1" })),

        phase === "live" && out.length ? h("div", { class: "shbar" }, h("i", { style: `width:${overall}%` })) : null,

        h("div", { class: "shacts" },
          phase === "done"
            ? h("button", { class: "big", "data-act": "shagain" }, "Send something else")
            : live
              ? h("button", { class: "big ghost", "data-act": "shcancel" }, "Stop")
              : out.length
                ? [h("label", { class: "big ghost", for: "shin2" }, "Change files"),
                   h("input", { id: "shin2", type: "file", multiple: true, hidden: true, "data-pick": "1" })]
                : null),
        phase === "error" ? h("div", { class: "shacts" }, h("button", { class: "big ghost", "data-act": "shagain" }, "Start again")) : null)];
  }

  function recvView() {
    if (!code) return [head("Receiving on this device"),
      h("div", { class: "pgbody share" },
        h("div", { class: "shcard" },
          h("div", { class: "shlead" }, "Type the six digits the other device is showing."),
          h("div", { class: "shtyped" },
            h("input", { id: "shc", type: "text", inputmode: "numeric", autocomplete: "off", maxlength: "6", placeholder: "\u2022\u2022\u2022\u2022\u2022\u2022", value: typed, "data-typed": "1", "aria-label": "Six-digit share code" }),
            h("button", { class: "big", "data-act": "shjoin", disabled: typed.replace(/\D/g, "").length !== 6 }, "Join")),
          h("div", { class: "shnothing" }, I.lock, h("span", null, "Or scan the QR on the sending device with your camera \u2014 it opens this page with the code already filled in.")),
          err ? h("div", { class: "warn" }, err) : null),
        h("div", { class: "shacts" }, h("button", { class: "big ghost", "data-act": "shagain" }, "Back")))];

    const done = phase === "done";
    return [head(done ? "Received" : "Receiving"),
      h("div", { class: "pgbody share" },
        h("div", { class: "shcard" },
          done || phase === "live" ? h("div", { class: "shlead", style: "text-align:center" }, done ? "Save them before you close this page." : "Keep this screen on until it finishes.") : null,
          statusLine(),
          transportChip() ? h("div", { class: "shrow" }, transportChip()) : null,
          !done && phase !== "live" ? h("div", { class: "shmeta", style: "justify-content:center" }, "The code stops working 15 minutes after it was made.") : null,
          got.length || cur ? h("div", { class: "shbar" }, h("i", { style: `width:${done ? 100 : recvPct()}%` })) : null,
          h("div", { class: "shmeta", style: "justify-content:center" }, done ? `${got.length} file${got.length === 1 ? "" : "s"} \u00b7 ${size(gotBytes())}` : want ? `${Math.min(got.length + (cur ? 1 : 0), want)} of ${want} \u00b7 ${size(gotBytes())}` : "")),
        got.length ? h("div", { class: "shfiles" }, ...got.map(g => h("div", { class: "shfile done" },
          fileIco(g.name), h("div", { class: "grow" }, h("div", { class: "fn" }, g.name), h("div", { class: "sub" }, size(g.size) + " \u00b7 received")),
          h("a", { href: g.url, download: g.name }, "Save")))) : null,
        cur ? h("div", { class: "shfiles" }, fileRow(cur.name, `${size(cur.got)} of ${size(cur.size)}`, pct(cur.got, cur.size), "")) : null,
        got.length ? h("div", { class: "shacts" },
          h("button", { class: "big", "data-act": "shsaveall" }, got.length > 1 ? `Save all ${got.length}` : "Save"),
          canShare() ? h("button", { class: "big ghost", "data-act": "shoss" }, "Share\u2026") : null) : null,
        done ? h("div", { class: "shacts" }, h("button", { class: "big ghost", "data-act": "shagain" }, "Receive something else")) : null)];
  }

  function view() { return mode === "send" ? sendView() : mode === "recv" ? recvView() : pickView() }

  /* ---------- events ---------- */
  root.onclick = async e => {
    const b = e.target.closest("button,a,label"); if (!b) return;
    const act = b.dataset.act;
    // every action is namespaced: app.js listens on document for [data-act] and "send"/"cancel"/"back"
    // already mean post-the-print, release-the-run and close-the-run there
    if (act === "shback") {
      if (mode === "pick") { try { history.back() } catch (_) { } return } // leave the page, as the dock expects
      stop(); dead = false; aborted = false; mode = "pick"; code = ""; typed = ""; phase = "idle";
      out = []; got = []; err = ""; msg = ""; exp = 0; want = 0; copied = false; return draw();
    }
    if (act === "shsend") { stop(); dead = false; aborted = false; return roll() }
    if (act === "shrecv") { stop(); dead = false; mode = "recv"; typed = ""; code = ""; phase = "idle"; err = ""; msg = ""; return draw() }
    if (act === "shjoin") return join(typed);
    if (act === "shcopy") return copyCode();
    if (act === "shcancel") { aborted = true; try { dc?.send(JSON.stringify({ t: "abort" })) } catch (_) { } try { dc?.close() } catch (_) { } phase = "error"; err = "Stopped"; return draw() }
    if (act === "shagain") { stop(); dead = false; aborted = false; mode = "pick"; code = ""; typed = ""; phase = "idle"; out = []; got = []; err = ""; msg = ""; exp = 0; copied = false; want = 0; relay = false; restarted = false; return draw() }
    if (act === "shsaveall") return saveAll();
    if (act === "shoss") return osShare();
  };
  root.onchange = e => {
    const i = e.target; if (!i.dataset.pick) return;
    const list = [...i.files]; i.value = ""; if (!list.length) return;
    if (phase === "live" || pumping) return toast("Let the current transfer finish first");
    const big = list.find(f => f.size > MAXFILE);
    if (big) return toast(`${big.name} is over ${size(MAXFILE)}`);
    const all = list.reduce((a, f) => a + f.size, 0);
    if (all > MAXALL) return toast(`That is ${size(all)} \u00b7 keep it under ${size(MAXALL)}`);
    out = list.map(f => ({ file: f, name: safeName(f.name), type: f.type || "", size: f.size, sent: 0, state: "wait" }));
    if (phase === "wait") msg = ""; // the header line already says it
    if (dc?.readyState === "open") { phase = "live"; pump() }
    draw();
  };
  root.oninput = e => {
    if (!e.target.dataset.typed) return;
    const v = e.target.value.replace(/\D/g, "").slice(0, 6);
    if (v !== typed) { typed = v; draw() }
  };

  if (prefill) join(prefill); else draw();
  return { stop, refresh: draw };
}
