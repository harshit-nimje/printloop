// pages/share.js — one device to another, over WebRTC, with the worker's socket as the floor.
//
// Not the shop flow. Nothing here is a print order, nothing is priced, nothing is stored: the server hands out
// a six-digit code and relays the handshake. The bytes go straight between the devices when ICE gets through,
// and through the room's own socket when it does not.
//
// Three things this file is careful about:
//
// 1. ENCRYPTION, both ways. Every chunk is AES-256-GCM sealed in the page before it leaves. The key is random
//    per session and rides in the QR fragment (`#share=…&k=…`), which browsers never send to a server, so a
//    scanned link is end to end. A typed code gets the same key over the signalling socket instead, which the
//    relay can see — the UI says which one you got. WebCrypto is hardware AES on every phone made since ~2015:
//    a 40 MB file costs tens of milliseconds, not seconds.
//
// 2. DEGRADE, NEVER CANCEL. Nothing in here fails a session. Direct → relay, dropped socket → reconnect and
//    resume at the byte it stopped on, chunk error → retry, no WebCrypto → plaintext with a label. The status
//    line always says which rung you are on.
//
// 3. QUIET. One primary action per state, one hairline, one accent. Motion is a 10px rise on an ease-out curve;
//    nothing bounces, nothing slides sideways, nothing blocks the transfer to animate.
import { WSB, ice } from "./core.js";
import { h, mountAll, fileIco } from "./ui.js";
import qrcode from "./qr.js";
import { startScan } from "./scan.js";
import { nfcDevice, nfcWanted, arm as nfcArm, disarm as nfcDisarm } from "./nfcmod.js";
import { aura, warmAura } from "./aura.js";

const qrImg = text => { const q = qrcode(0, "M"); q.addData(text); q.make(); return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(q.createSvgTag({ cellSize: 6, margin: 2, scalable: true })) };
const MAXFILE = 100 * 1024 * 1024;
const MAXALL = 200 * 1024 * 1024;
const CH = 16 * 1024;               // data channel: what every SCTP stack takes
const CHR = 64 * 1024;              // relay socket: fewer messages, well under the 1 MB frame limit
const HIGH = 1 << 20;               // buffered bytes before the pump waits
const size = n => n < 1024 ? n + " B" : n < 1048576 ? Math.round(n / 1024) + " KB" : (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + " MB";
const safeName = n => { const s = String(n || "file").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").replace(/^\.+/, "_").slice(-120); return s || "file" };
const pct = (a, b) => b ? Math.max(0, Math.min(100, Math.round(a / b * 100))) : 0;
// a metered connection deserves a longer attempt at the direct link: it is half the bytes of a relay
const conn = () => (typeof navigator !== "undefined" && navigator.connection) || {};
const saver = () => { try { const c = conn(); return !!(c.saveData || /^(slow-2g|2g)$/.test(c.effectiveType || "")) } catch (_) { return false } };
const relayWait = () => saver() ? 18000 : 12000; // a slow link is still a link: relaying is the fallback, not the default

/* ---------- crypto: AES-256-GCM, one random nonce per chunk, key never derived from the code ---------- */
const hasCrypto = () => { try { return !!(globalThis.crypto?.subtle && globalThis.crypto?.getRandomValues) } catch (_) { return false } };
const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = s => { const t = atob(String(s).replace(/-/g, "+").replace(/_/g, "/")); const u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u };
async function newKey() { try { return await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]) } catch (_) { return null } }
async function keyOut(k) { try { return b64u(await crypto.subtle.exportKey("raw", k)) } catch (_) { return "" } }
async function keyIn(s) { try { return await crypto.subtle.importKey("raw", unb64u(s), { name: "AES-GCM" }, false, ["encrypt", "decrypt"]) } catch (_) { return null } }
// 12-byte nonce || ciphertext || tag, one frame. The nonce is random per chunk, so a resumed file can never
// reuse one, and a replayed chunk fails the tag instead of landing in the file.
async function seal(k, buf) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, buf));
  const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12); return out.buffer;
}
async function unseal(k, buf) {
  const u = new Uint8Array(buf);
  if (u.length < 13) throw new Error("short frame");
  return await crypto.subtle.decrypt({ name: "AES-GCM", iv: u.subarray(0, 12) }, k, u.subarray(12));
}

const CSS = `
.share{display:flex;flex-direction:column;gap:20px;padding-bottom:28px;--zen:cubic-bezier(.16,1,.3,1)}
.share *{min-width:0}
.zen-hero{display:flex;flex-direction:column;gap:10px;padding:6px 2px 2px}
.zen-hero h1{font-size:26px;line-height:1.18;font-weight:600;letter-spacing:-.022em;max-width:19ch}
.zen-hero p{font-size:13.5px;line-height:1.5;color:var(--muted);max-width:34ch}
.zen-tiles{display:grid;grid-template-columns:1fr 1fr;gap:10px}
/* 7.35.1 — the label wrapped one word per line: flex:1 on the title and a subtitle beside it split a 473px row
   three ways. Two columns and two rows instead, so the icon sits beside a stack and the title gets the width.
   (No backticks in this file: the whole stylesheet is a template literal.) */
.zen-tile.zen-wide{grid-column:1/-1;display:grid;grid-template-columns:auto 1fr;column-gap:12px;row-gap:2px;align-items:center;text-align:left}
.zen-tile.zen-wide .zi{grid-row:1/3;margin:0}
.zen-tile.zen-wide b{grid-column:2;white-space:normal}
.zen-tile.zen-wide small{grid-column:2}
.zen-tile{display:flex;flex-direction:column;align-items:flex-start;gap:10px;padding:18px;border-radius:20px;background:var(--surface);border:1px solid var(--line);text-align:left;transition:transform .5s var(--zen),border-color .3s var(--zen),background .3s var(--zen)}
.zen-tile:active{transform:scale(.982);border-color:color-mix(in srgb,var(--accent) 40%,var(--line))}
.zen-tile .zi{width:34px;height:34px;border-radius:12px;display:grid;place-items:center;background:color-mix(in srgb,var(--accent) 9%,transparent);color:var(--accent);transition:background .3s var(--zen)}
.zen-tile:active .zi{background:color-mix(in srgb,var(--accent) 18%,transparent)}
.zen-tile b{font-size:14px;font-weight:600;letter-spacing:-.01em}
.zen-tile small{font-size:11.5px;line-height:1.4;color:var(--muted)}
.zen-note{display:flex;gap:8px;align-items:flex-start;font-size:11.5px;line-height:1.5;color:var(--muted);padding:0 2px}
.zen-note svg{flex:none;margin-top:1px;opacity:.7}
.zen-stage{display:flex;flex-direction:column;align-items:center;gap:14px;padding:22px 18px;border-radius:22px;background:var(--surface);border:1px solid var(--line);text-align:center}
.zen-eyebrow{font-size:10.5px;font-weight:600;letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}
.zen-code{display:flex;gap:.34em;font-size:clamp(28px,9vw,38px);font-weight:500;letter-spacing:.04em;font-variant-numeric:tabular-nums;line-height:1}
.zen-code span{animation:zenDigit .5s var(--zen) both}
@keyframes zenDigit{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
.zen-rule{position:relative;width:min(240px,80%);height:1px;background:var(--line);overflow:hidden}
.zen-rule i{position:absolute;inset:0 auto 0 0;background:var(--accent);transition:width 1s linear}
.zen-qr{display:grid;place-items:center;padding:8px;border-radius:16px;background:#fff;border:1px solid var(--line)}
.zen-qr img{display:block;width:128px;height:128px}
.zen-row{display:flex;align-items:center;gap:10px;justify-content:center;flex-wrap:wrap}
.zen-chip{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 13px;border-radius:99px;background:var(--chip);color:var(--ink);font-size:12px;font-weight:600;transition:transform .3s var(--zen),background .3s var(--zen)}
.zen-chip:active{transform:scale(.96)}
.zen-meta{font-size:11.5px;color:var(--muted);font-variant-numeric:tabular-nums}
.st{display:flex;align-items:center;justify-content:center;gap:8px;min-height:18px;font-size:12.5px;line-height:1.35;color:var(--muted);text-align:center}
.st b{color:var(--ink);font-weight:600}
.st .dot{width:6px;height:6px;border-radius:99px;flex:none;background:var(--accent);animation:zenPulse 1.6s var(--zen) infinite}
.st.ok .dot{background:var(--done);animation:none}
.st.warn .dot{background:var(--urgent);animation:none}
@keyframes zenPulse{0%,100%{opacity:.28;transform:scale(.9)}50%{opacity:1;transform:scale(1)}}
.zen-files{display:flex;flex-direction:column}
.zen-file{display:grid;grid-template-columns:32px 1fr auto;align-items:center;gap:12px;padding:13px 2px;border-top:1px solid var(--line)}
.zen-file:first-child{border-top:0}
.zen-file .fi{width:32px;height:32px;border-radius:10px;display:grid;place-items:center;background:color-mix(in srgb,var(--c,var(--accent)) 10%,transparent);color:var(--c,var(--accent))}
.zen-file .fn{font-size:13px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.zen-file .fs{font-size:11.5px;color:var(--muted);font-variant-numeric:tabular-nums;margin-top:2px}
.zen-file .line{grid-column:2/-1;height:2px;border-radius:99px;background:var(--line);overflow:hidden;margin-top:8px}
.zen-file .line i{display:block;height:100%;border-radius:99px;background:var(--accent);transition:width .18s linear}
.zen-file.done .line i{background:var(--done)}
.zen-file.sent .line i{background:color-mix(in srgb,var(--accent) 55%,transparent)}
.zen-file a,.zen-file .sv{font-size:12px;font-weight:600;color:var(--accent);padding:6px 4px;border-radius:8px;white-space:nowrap}
.zen-drop{display:flex;flex-direction:column;align-items:center;gap:6px;padding:24px 16px;border-radius:20px;border:1px dashed var(--line);background:var(--surface);text-align:center}
.zen-drop b{font-size:13.5px;font-weight:600}
.zen-drop small{font-size:11.5px;color:var(--muted);line-height:1.45}
.zen-input{display:flex;gap:8px;align-items:center;width:100%;max-width:340px}
.zen-input input{flex:1;min-width:0;height:56px;border-radius:16px;background:var(--bg);border:1px solid var(--line);text-align:center;font-size:24px;font-weight:500;letter-spacing:.3em;font-variant-numeric:tabular-nums;color:var(--ink);font-family:inherit;transition:border-color .3s var(--zen),background .3s var(--zen)}
.zen-input input:focus{border-color:var(--accent);outline:none;background:var(--surface)}
.zen-input .go{width:auto;flex:none;padding:0 20px}
.zen-acts{display:flex;gap:8px}
.zen-acts .big{flex:1}
.zen-bar{width:100%;height:2px;border-radius:99px;background:var(--line);overflow:hidden}
.zen-bar i{display:block;height:100%;border-radius:99px;background:var(--accent);transition:width .18s linear}
.zen-tick{width:46px;height:46px;border-radius:99px;display:grid;place-items:center;background:color-mix(in srgb,var(--done) 12%,transparent);color:var(--done);margin:2px auto 0;animation:zenPop .55s var(--zen)}
@keyframes zenPop{0%{opacity:0;transform:scale(.8)}60%{transform:scale(1.04)}100%{opacity:1;transform:none}}
/* 7.35.3 — NOTHING RISES ON THE WAY IN. The 10 px rise was written as "content that just arrived", but Share is
   torn down on every exit (setPage empties #pgshare) and rebuilt on every entry, so the first paint of a visit was
   indistinguishable from new content: the whole page — the drop zone, every row, staggered by 50 ms — slid up on
   each open. A page that always opens in the same state does not need to announce itself; the two motions that do
   mark a real event stay: the code digits land once (zenDigit), and the tick pops when a transfer completes
   (zenPop). */
.zen-spin{width:26px;height:26px;border-radius:99px;border:2px solid var(--line);border-top-color:var(--accent);animation:zenSpin 1s linear infinite}
@keyframes zenSpin{to{transform:rotate(360deg)}}
.zen-warn{font-size:12px;line-height:1.45;color:var(--urgent);text-align:center}
.zen-scan{position:fixed;inset:0;z-index:40;background:#000;overflow:hidden;display:flex;flex-direction:column;
  padding:calc(14px + env(safe-area-inset-top,0px)) 16px calc(18px + env(safe-area-inset-bottom,0px));animation:zenFade .3s var(--zen)}
@keyframes zenFade{from{opacity:0}to{opacity:1}}
.zen-scan video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:#000}
.zen-scan .frame{position:relative;z-index:1;width:min(62vw,240px);aspect-ratio:1;margin:auto;border-radius:24px;
  box-shadow:0 0 0 1.5px rgba(255,255,255,.55),0 0 0 100vmax rgba(0,0,0,.6)}
.zen-scan .frame i{position:absolute;width:30px;height:30px;border:3px solid #fff;border-radius:6px}
.zen-scan .frame i:nth-child(1){top:-2px;left:-2px;border-right:0;border-bottom:0;border-radius:12px 0 0 0}
.zen-scan .frame i:nth-child(2){top:-2px;right:-2px;border-left:0;border-bottom:0;border-radius:0 12px 0 0}
.zen-scan .frame i:nth-child(3){bottom:-2px;left:-2px;border-right:0;border-top:0;border-radius:0 0 0 12px}
.zen-scan .frame i:nth-child(4){bottom:-2px;right:-2px;border-left:0;border-top:0;border-radius:0 0 12px 0}
.zen-scan .cap{position:relative;z-index:2;text-align:center;color:#fff;font-size:13px;line-height:1.45;text-shadow:0 1px 8px rgba(0,0,0,.6);margin-bottom:auto}
.zen-scan .cap b{display:block;font-size:15px;font-weight:600;margin-bottom:4px}
.zen-scan .cap small{font-size:12px;opacity:.8}
.zen-scan .x{position:relative;z-index:2;align-self:center;width:52px;height:52px;border-radius:99px;display:grid;place-items:center;background:rgba(20,23,28,.42);color:#fff;box-shadow:inset 0 0 0 1px rgba(255,255,255,.28)}
.zen-scan .x:active{transform:scale(.94)}
.zen-scan .fail{position:relative;z-index:2;margin:auto;max-width:34ch;text-align:center;color:#fff;font-size:13px;line-height:1.5}
.zen-scan .fail b{display:block;font-size:15px;margin-bottom:6px}
.zen-scan .fail small{display:block;margin-top:10px;font-size:11px;opacity:.6;word-break:break-word}
@media (prefers-reduced-motion:reduce){.share *{animation:none!important;transition:none!important}}
`;

const I = {
  up: h("svg", { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, h("path", { d: "M12 19V5M6 11l6-6 6 6" })),
  down: h("svg", { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, h("path", { d: "M12 5v14M6 13l6 6 6-6" })),
  copy: h("svg", { width: 15, height: 15, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, h("path", { d: "M9 9h10v10H9zM5 15V5h10" })),
  lock: h("svg", { width: 13, height: 13, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 1.9, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, h("path", { d: "M6 11h12v9H6zM9 11V8a3 3 0 016 0v3" })),
  x: h("svg", { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "aria-hidden": "true" }, h("path", { d: "M6 6l12 12M18 6L6 18" })),
  tick: h("svg", { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2.4, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, h("path", { d: "M4.5 12.5l5 5 10-11" })),
};

// a scanned QR is a link with the code and the key in the fragment, or just the six digits
export const parseScan = text => {
  const t = String(text || "");
  const m = /share=(\d{6})(?:&k=([\w-]+))?/i.exec(t) || /(?:^|\D)(\d{6})(?!\d)/.exec(t);
  return m ? { code: m[1], key: m[2] || "" } : null;
};

// 7.37.0 — the same link the QR carries, so a tap and a scan are one handshake and cannot drift apart.
export const nfcLink = (base, code, key) => `${base}#share=${code}${key ? "&k=" + key : ""}`;

export function mount(root, { api, toast, prefill, prefillKey, onShop }) {
  warmAura();   // bake the NameDrop wave while the page is idle, so the first touch plays the real thing
  if (!document.getElementById("share-css")) { const s = document.createElement("style"); s.id = "share-css"; s.textContent = CSS; document.head.appendChild(s) }

  let mode = prefill ? "recv" : "pick";   // pick | send | recv
  let phase = "idle";                     // idle | code | wait | live | done
  let code = "", typed = prefill || "", exp = 0, copied = false;
  let msg = "", err = "", tone = "";      // tone: "" calm, "ok", "warn"
  let out = [], got = [], total = 0;
  let pc = null, dc = null, ws = null, pumping = false, dead = false, aborted = false, linking = false;
  let rdc = null, loopPeer = null, loop = false;   // the one-device loopback: both ends, one page
  let relay = false, relayT = 0, srflx = 0, restarted = false, tries = 0, retryT = 0, syncT = 0;
  let key = null, keySrc = prefillKey ? "link" : "none"; // link = fragment, socket = through the room, none = plaintext
  let keyText = "";                                       // the raw key, only for the QR and the handshake
  let peerVia = "";                                       // how the other device got the key: link | socket
  let cur = null, want = 0, myRole = "";
  let scanOn = false, scanH = null, scanErr = ""; // the camera, while the receive screen has it open
  let pendingIce = [];                  // candidates that arrived before the connection existed
  let relayAt = 0, nudgeT = 0;          // when the relay took over, and the "still trying" nudge
  let tick = 0, paintT = 0, gen = 0;   // gen: bumped by stop(), so an await that outlived its session can tell

  // a tag that answers with a dead session is worse than no tag at all: one rule, checked on every paint.
  // The NameDrop moment hangs off the same funnel: a session that comes up plays it once, and no repaint after that.
  let auraDone = false;
  const draw = () => {
    try {
      if (tapOn && !(mode === "send" && code && (phase === "wait" || phase === "live") && Date.now() < exp)) tapOff();
      if (phase === "live" && !auraDone) { auraDone = true; aura(); }
      mountAll(root, view());
    } catch (_) { }
  };
  const paint = (now = false) => { if (now) { clearTimeout(paintT); paintT = 0; return draw() } if (paintT) return; paintT = setTimeout(() => { paintT = 0; draw() }, 110) };
  const say = (t, o = {}) => { msg = t || ""; if (o.tone !== undefined) tone = o.tone; if (o.phase) phase = o.phase; paint(true) };
  const enc = () => !!key;

  /* ---------- tap to send: the headless module in android/ (pages/nfcmod.js holds its half) ----------
     Arming is a button and never a side effect: Chrome will not launch another app without a tap, so a setting can
     only decide whether the button is offered. Once armed, the tag carries this session's link and nothing else. */
  let tapOn = false;
  const tapCan = () => nfcDevice() && nfcWanted();   // the setting is the page's; whether the module is there is not knowable here
  function tapArm() {
    if (!tapCan() || !code) return;
    tapOn = nfcArm(nfcLink(location.origin + location.pathname, code, keyText), exp);
    draw();
  }
  function tapOff() {
    if (!tapOn) return;
    tapOn = false;
    try { nfcDisarm() } catch (_) { }
  }

  function stop() {
    dead = true; aborted = true; gen++; clearInterval(tick); clearTimeout(paintT); clearTimeout(relayT); clearTimeout(retryT); clearTimeout(syncT); clearTimeout(nudgeT);
    paintT = relayT = retryT = syncT = nudgeT = 0;
    // closing a channel fires its onclose later, after reset() has revived this session: that would report a drop that never happened
    if (dc) dc.onclose = dc.onerror = dc.onmessage = null;
    try { dc?.close() } catch (_) { } try { pc?.close() } catch (_) { } try { ws?.close() } catch (_) { }
    try { loopPeer?.close() } catch (_) { } loopPeer = null; rdc = null; loop = false;
    try { scanH?.stop?.() } catch (_) { }
    tapOff();   // leaving the flow is a stop: nothing of ours may stay readable on the back of the phone
    auraDone = false;   // the next session gets its own moment
    dc = pc = ws = null; cur = null; scanH = null; scanOn = false;
    for (const g of got) if (g.url) URL.revokeObjectURL(g.url);
  }

  const clock = ms => { const s = Math.max(0, Math.round((ms - Date.now()) / 1000)); return s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : "expired" };
  const sentBytes = () => out.reduce((a, f) => a + (f.state === "done" || f.state === "sent" ? f.size : f.sent), 0);
  const gotBytes = () => got.reduce((a, g) => a + g.size, 0) + (cur ? cur.got : 0);
  const recvPct = () => !want ? 0 : Math.min(100, Math.round((got.length + (cur && cur.size ? cur.got / cur.size : 0)) / want * 100));
  const outTotal = () => out.reduce((a, f) => a + f.size, 0);

  /* ---------- transport: a data channel when ICE gets through, the worker's socket when it cannot ---------- */
  const open = () => relay ? (ws && ws.readyState === 1 ? ws : null) : (dc && dc.readyState === "open" ? dc : null);
  // the receiving half's own channel. On a real pair `dc` IS the incoming channel and this stays null; in the
  // one-device loopback both ends live here, and a reply has to go back the way it came.
  const back = () => rdc && rdc.readyState === "open" ? rdc : open();
  const push = d => { const c = open(); if (!c) throw new Error("no link"); c.send(d) };
  const reply = d => { const c = back(); if (!c) throw new Error("no link"); c.send(d) };
  const backlog = () => relay ? (ws?.bufferedAmount || 0) : (dc?.bufferedAmount || 0);
  const CHUNK = () => relay ? CHR : CH;

  // ask the receiver where to resume. A 1.5 s fallback keeps an older peer (which ignores "sync") moving.
  const askSync = () => {
    try { ws?.send(JSON.stringify({ t: "sync" })) } catch (_) { }
    clearTimeout(syncT);
    syncT = setTimeout(() => { if (!dead && out.length) pump() }, 1500);
  };

  const drain = async () => {
    if (relay) { while ((ws?.bufferedAmount || 0) > HIGH) { if (dead || aborted || !ws || ws.readyState !== 1) return; await new Promise(r => setTimeout(r, 15)) } return }
    if (!dc || dc.bufferedAmount <= HIGH) return;
    await new Promise(r => { dc.onbufferedamountlow = () => { dc.onbufferedamountlow = null; r() }; setTimeout(() => { try { dc.onbufferedamountlow = null } catch (_) { } r() }, 3000) });
  };

  function startRelay(why) {
    if (relay || dead || !ws || ws.readyState !== 1) return false;
    relay = true; relayAt = Date.now(); clearTimeout(relayT); clearTimeout(nudgeT); relayT = nudgeT = 0;
    // the peer connection is left alive on purpose: if it comes up before a single byte has gone over the
    // relay, dc.onopen takes the transfer back. Closing it here is what made a slow-but-working link a relay.
    try { ws.send(JSON.stringify({ t: "relay" })) } catch (_) { return false }
    phase = "live"; tries = 0;
    // srflx === 0 means no STUN server answered at all, so a direct path was never on the table
    say(why || (srflx ? "Relayed \u00b7 works on any network" : "Relayed \u00b7 no STUN reply from this network, so there is no direct path"), { tone: "" });
    if (out.length) askSync(); // resume from what the receiver actually holds, not from what we pushed
    return true;
  }

  // one handler for both pipes and both roles: bytes in, control out. Queued, because a chunk must be
  // decrypted before the next one lands in the file — two awaits racing would reorder the parts.
  let frameQ = Promise.resolve();
  const onFrame = x => { frameQ = frameQ.then(() => handleFrame(x)).catch(() => { }) };

  async function handleFrame(x) {
    if (typeof x.data !== "string") {
      if (myRole === "s" || !cur || cur.skip) return;
      try {
        const plain = key ? await unseal(key, x.data) : x.data;
        cur.parts.push(plain); cur.got += plain.byteLength;
      } catch (_) {
        // a frame that fails its tag is dropped, not fatal: the file is checked by size at the end
        cur.bad = (cur.bad || 0) + 1; return paint();
      }
      if (cur.got > cur.size || gotBytes() > MAXALL) {
        cur.skip = true; cur.parts = []; aborted = true;
        try { reply(JSON.stringify({ t: "abort" })) } catch (_) { }
        say(`That is over ${size(MAXALL)} \u00b7 stopped`, { tone: "warn" });
      } else paint();
      return;
    }
    let m; try { m = JSON.parse(x.data) } catch { return }
    if (m.t === "ack") { const f = out[m.i]; if (f) { f.state = "done"; paint() } return }
    if (m.t === "abort") { aborted = true; say("The other device stopped the transfer", { tone: "warn" }); return }
    if (m.t === "meta") {
      const s = m.size | 0, at = m.at | 0;
      want = Math.max(want, m.n | 0, got.length + 1);
      // a resumed file keeps what already arrived: same index, same size, and we are exactly where it stopped
      const keep = at > 0 && cur && cur.i === m.i && cur.size === s && cur.got === at;
      if (!keep) cur = { i: m.i, name: safeName(m.name), type: String(m.type || "").slice(0, 100), size: s, got: 0, parts: [], skip: s > MAXFILE || total + s > MAXALL };
      if (cur.skip) say(`Skipped ${cur.name} \u00b7 over the ${s > MAXFILE ? size(MAXFILE) + " per file" : size(MAXALL) + " per session"} limit`, { tone: "warn" });
      paint(true);
    } else if (m.t === "end" && cur) {
      if (!cur.skip && cur.got !== cur.size) say(`${cur.name} did not arrive whole \u00b7 ask them to send it again`, { tone: "warn" });   // a dropped or bad chunk must not be saved as the file
      else if (!cur.skip) {
        const blob = new Blob(cur.parts, { type: cur.type }), url = URL.createObjectURL(blob);
        got.push({ name: cur.name, size: blob.size, url, blob }); total += blob.size;
        try { reply(JSON.stringify({ t: "ack", i: m.i })) } catch (_) { }
      }
      cur = null; paint(true);
    } else if (m.t === "done") { phase = "done"; tone = "ok"; msg = ""; paint(true) }
  }

  /* ---------- the camera: scan the other device's QR instead of typing ---------- */
  function openScan() {
    if (scanOn) return;
    scanOn = true; scanErr = ""; draw();
    requestAnimationFrame(() => {
      const v = root.querySelector(".zen-scan video"); // the vnode is not an element: this is the mounted node
      if (!v || !scanOn) return;
      scanH = startScan(v, text => {
        const p = parseScan(text);
        closeScan();
        if (p) join(p.code, p.key);
        else toast("That QR is not a PrintLoop code");
      }, f => { scanErr = f.msg || "The camera didn\u2019t start."; scanH = null; draw(); }, { raw: true });
    });
  }
  function closeScan() {
    if (!scanOn && !scanH) return;
    scanOn = false; scanErr = "";
    try { scanH?.stop?.() } catch (_) { }
    scanH = null; draw();
  }

  /* ---------- sender ---------- */
  async function roll() {
    mode = "send"; phase = "code"; err = ""; msg = ""; tone = ""; code = ""; out = []; got = []; relay = false; myRole = "s"; tries = 0;
    const g = ++gen;
    key = hasCrypto() ? await newKey() : null; keySrc = key ? "link" : "none";
    keyText = key ? await keyOut(key) : "";
    if (g !== gen) return;
    draw();
    try {
      const d = await api("/api/share", { method: "POST" });
      if (g !== gen) return;   // Back or a second tap while the code was on its way: that session is gone
      if (!d?.code) throw new Error(d?.error || "No code");
      code = String(d.code); exp = d.exp; phase = "wait"; msg = "";
      draw(); room("s");
      clearInterval(tick); tick = setInterval(() => {
        if (dead) return clearInterval(tick);
        if (Date.now() > exp && phase !== "done" && phase !== "live") {
          clearInterval(tick);
          say("That code expired \u00b7 start a new one when you are ready", { tone: "warn", phase: "code" });
          try { ws?.close() } catch (_) { } ws = null;
        } else draw();
      }, 1000);
    } catch (e) { if (g !== gen) return; phase = "code"; err = e.message || "Couldn\u2019t get a code"; draw() }
  }

  /* ---------- one device: the same transfer, with the other end inside this page ----------
     Demo only (?demo). Two peer connections wired to each other with no signalling server, so the whole path runs
     for real on one phone — the key, the chunks, the acks, the aura when the channel opens. The far end is not a
     second screen: it is a receiver that saves what arrives, and the send view says what it got. */
  async function loopback() {
    mode = "send"; phase = "code"; err = ""; msg = ""; tone = ""; code = ""; out = []; got = []; total = 0;
    relay = false; aborted = false; dead = false; loop = true;
    const g = ++gen;
    key = hasCrypto() ? await newKey() : null; keySrc = key ? "link" : "none";
    keyText = key ? await keyOut(key) : "";
    if (g !== gen) return;
    draw();
    let d = null;
    try { d = await api("/api/share", { method: "POST" }) } catch (_) { }
    if (g !== gen) return;
    // demo mode has no /api/share, so a plausible code is minted here: six digits, same shape as the real one
    code = String(d?.code || (100000 + Math.floor(Math.random() * 900000))); exp = d?.exp || Date.now() + 9e5;
    myRole = "r";   // the receiving half is the one that must accept bytes; sending works either way
    phase = "wait"; msg = "Both ends are this phone"; draw();
    try {
      const a = new RTCPeerConnection({ iceServers: [] });
      const b = new RTCPeerConnection({ iceServers: [] });
      pc = a; loopPeer = b;
      dc = a.createDataChannel("f"); dc.binaryType = "arraybuffer"; dc.bufferedAmountLowThreshold = HIGH;
      dc.onmessage = onFrame;
      dc.onclose = () => { if (phase !== "done") say("The loopback closed", { tone: "warn" }) };
      dc.onopen = () => {
        phase = "live"; tone = "ok";
        msg = out.length ? "Sending to this phone" : "Connected \u00b7 add files to send";
        if (out.length) { for (const f of out) if (f.state !== "done") f.state = "wait"; pump() }
        draw();
      };
      b.ondatachannel = ev => { rdc = ev.channel; rdc.binaryType = "arraybuffer"; rdc.onmessage = onFrame };
      a.onicecandidate = e => { if (e.candidate) b.addIceCandidate(e.candidate).catch(() => { }) };
      b.onicecandidate = e => { if (e.candidate) a.addIceCandidate(e.candidate).catch(() => { }) };
      await a.setLocalDescription(await a.createOffer());
      await b.setRemoteDescription(a.localDescription);
      await b.setLocalDescription(await b.createAnswer());
      await a.setRemoteDescription(b.localDescription);
    } catch (e) { say("The loopback did not come up \u00b7 " + (e.message || "unknown"), { tone: "warn" }); return }
    draw();
  }

  async function room(role) {
    myRole = role;
    const g = gen;
    let tk = "";
    if (role === "s") { try { tk = (await api("/api/ws-ticket", { method: "POST" })).ticket || "" } catch (_) { } if (g !== gen) return; if (!tk) { say("Sign in again to share", { tone: "warn" }); return draw() } }
    const w = ws = new WebSocket(WSB + `/ws/s?code=${code}&role=${role}${tk ? "&t=" + encodeURIComponent(tk) : ""}`);
    w.binaryType = "arraybuffer";
    w.onopen = () => {
      tries = 0;
      if (role === "s") {
        if (relay) try { w.send(JSON.stringify({ t: "relay" })) } catch (_) { }
        if (phase === "wait" || phase === "live") { msg = out.length ? "Waiting for the other device" : "Add files, then wait for the other device"; draw() }
      }
    };
    w.onerror = () => { };
    w.onclose = () => {
      if (dead || w !== ws) return;
      ws = null;
      if (phase === "done") return;
      // degrade, never cancel: keep the session and the place in the file, and come back
      if (tries < 3) {
        tries++;
        say(`Connection dropped \u00b7 reconnecting${tries > 1 ? " (" + tries + "/3)" : ""} \u00b7 keeping your place`, { tone: "" });
        retryT = setTimeout(() => { if (!dead) room(role) }, 700 * tries);
        return;
      }
      if (relay) { say("The relay is not reachable \u00b7 check your connection", { tone: "warn" }); return draw() }
      if (phase === "live") return; // a direct link does not need the socket
      say(role === "s" ? "Lost the server connection \u00b7 start again when you are ready" : "Couldn\u2019t reach the sender \u00b7 check the code and try again", { tone: "warn" });
    };
    let chain = Promise.resolve();
    w.onmessage = e => {
      if (typeof e.data !== "string") { if (relay) onFrame(e); return }
      let m = null; try { m = JSON.parse(e.data) } catch { return }
      if (m && (m.t === "meta" || m.t === "end" || m.t === "done" || m.t === "ack" || m.t === "abort")) { onFrame(e); return }
      chain = chain.then(() => onSig(e, role)).catch(() => { });
    };
  }

  async function onSig(e, role) {
    let m; try { m = JSON.parse(e.data) } catch { return }
    if (m.t === "key" && role === "r") {
      if (!key && m.k) { key = await keyIn(m.k); if (key) keySrc = "socket" }
      // tell the sender how it landed, so both screens describe the same session
      try { ws?.send(JSON.stringify({ t: "k", via: keySrc === "link" ? "link" : "socket" })) } catch (_) { }
      paint(true);
      return;
    }
    if (m.t === "k" && role === "s") { peerVia = m.via === "link" ? "link" : "socket"; paint(true); return; }
    // the receiver's position, in bytes, for the file it was mid-way through
    if (m.t === "at" && role === "s") {
      clearTimeout(syncT); syncT = 0;
      if ((m.i | 0) >= 0) { const f = out[m.i | 0]; if (f && f.state === "sending") f.sent = Math.min(Math.max(0, m.got | 0), f.size) }
      else for (const f of out) if (f.state === "sending") { f.state = "wait"; f.sent = 0 }
      pump(); return;
    }
    if (m.t === "sync" && role === "r") {
      try { ws?.send(JSON.stringify({ t: "at", i: cur ? cur.i : -1, got: cur ? cur.got : 0 })) } catch (_) { }
      return;
    }
    if (m.t === "peer") {
      if (role === "s") {
        // a typed code has no key yet: hand it over now that there is a socket to hand it to
        if (keyText) try { ws?.send(JSON.stringify({ t: "key", k: keyText })) } catch (_) { }
        // already relaying: the pipe is back, so ask where to pick up instead of re-offering
        if (relay) { if (out.length) askSync(); return; }
        if (linking || phase === "live" || pumping) return;
        linking = true; say("Linking the two devices\u2026");
        offer().catch(() => { if (!startRelay()) say("Couldn\u2019t open the link \u00b7 try again", { tone: "warn" }) }).finally(() => { linking = false });
      } else { try { ws?.send(JSON.stringify({ t: "k", via: keySrc === "link" ? "link" : "none" })) } catch (_) { } say("Sender found \u00b7 linking\u2026") }
    }
    // the sender's half: without the receiver's answer its connection can never come up, and every share fell to the relay
    else if (m.t === "sdp" && role === "s") { if (pc && !relay && m.d?.type === "answer") try { await pc.setRemoteDescription(m.d) } catch (_) { } }
    // awaited, so the sender's ICE candidates queued behind it find a connection that has the offer
    else if (m.t === "sdp" && role === "r" && !relay && !pumping) await answer(m.d, m.r).catch(() => say("Couldn\u2019t open the link \u00b7 ask for a new code", { tone: "warn" }));
    else if (m.t === "ice" && pc) { try { await pc.addIceCandidate(m.c || null) } catch (_) { } }
    else if (m.t === "direct") { if (!got.length && !cur) { relay = false; say("Direct link came up", { tone: "ok" }) } }
    else if (m.t === "relay") {
      relay = true; clearTimeout(relayT); phase = "live";
      try { dc?.close() } catch (_) { } dc = null;
      say("Relayed \u00b7 works on any network", { tone: "" });
    }
    else if (m.t === "left" && phase !== "done") { say(role === "r" ? "The sender stepped away \u00b7 waiting for them to come back" : "The other device stepped away \u00b7 waiting", { tone: "" }); try { dc?.close() } catch (_) { } }
  }

  const rtc = async () => {
    if (pc) { try { pc.close() } catch (_) { } }
    const p = pc = new RTCPeerConnection({
      iceServers: await ice(),
      iceCandidatePoolSize: 4,
      bundlePolicy: "max-bundle",
      rtcpMuxPolicy: "require",
    });
    srflx = 0; restarted = false;
    p.onicecandidate = ev => {
      if (ws?.readyState !== 1) return;
      if (ev.candidate) {
        const t = String(ev.candidate.type || "");
        if (t === "srflx" || t === "relay") srflx++;
        ws.send(JSON.stringify({ t: "ice", c: ev.candidate }));
      } else ws.send(JSON.stringify({ t: "ice", c: null }));
    };
    p.onconnectionstatechange = () => {
      if (p !== pc) return;
      const st = p.connectionState;
      if (st === "failed") {
        if (!restarted) { restarted = true; say("The direct link failed \u00b7 retrying\u2026"); renegotiate(); return }
        if (!startRelay()) say("The link failed \u00b7 start again when you are ready", { tone: "warn" });
      }
      if (st === "disconnected" && phase === "live") say("The link slipped \u00b7 trying to hold it");
    };
    return p;
  };

  async function renegotiate() {
    const p = pc; if (!p) return;
    try {
      await p.setLocalDescription(await p.createOffer({ iceRestart: true }));
      if (ws?.readyState === 1) ws.send(JSON.stringify({ t: "sdp", d: p.localDescription, r: 1 }));
    } catch (_) { if (!startRelay()) say("Couldn\u2019t restart the link", { tone: "warn" }) }
  }

  async function offer() {
    const p = await rtc();
    dc = p.createDataChannel("f"); dc.binaryType = "arraybuffer"; dc.bufferedAmountLowThreshold = HIGH;
    dc.onopen = () => {
      clearTimeout(relayT); clearTimeout(nudgeT); relayT = nudgeT = 0;
      // a channel that arrives late, before anything has crossed the relay, wins: direct is the faster path
      if (relay) {
        if (sentBytes() === 0 && !got.length && Date.now() - relayAt < 60000) {
          relay = false;
          try { ws?.send(JSON.stringify({ t: "direct" })) } catch (_) { }
          say("Direct link came up \u00b7 using it", { tone: "ok" });
        } else return; // mid-transfer: finishing on the relay beats switching under it
      }
      phase = "live"; restarted = false;
      if (!out.length) say("Connected \u00b7 add files to send", { tone: "ok" });
      else { say("Direct \u00b7 fastest", { tone: "ok" }); for (const f of out) if (f.state !== "done") f.state = "wait"; pump() }
    };
    dc.onclose = () => { if (!relay && phase !== "done") { if (!startRelay("The other device dropped the direct link \u00b7 relaying")) say("The other device disconnected", { tone: "warn" }) } };
    dc.onerror = () => { };
    dc.onmessage = onFrame;
    await p.setLocalDescription(await p.createOffer());
    ws?.readyState === 1 && ws.send(JSON.stringify({ t: "sdp", d: p.localDescription }));
    clearTimeout(relayT);
    clearTimeout(nudgeT);
    nudgeT = setTimeout(() => { if (!dead && !relay && (!dc || dc.readyState !== "open")) say("Still trying a direct link \u00b7 the relay is ready if it does not come up") }, 5000);
    relayT = setTimeout(() => { if (!dead && !relay && (!dc || dc.readyState !== "open")) startRelay() }, relayWait());
  }

  async function pump() {
    if (pumping || !open()) return;
    pumping = true; aborted = false;
    try {
      for (let i = 0; i < out.length; i++) {
        const f = out[i];
        if (dead || aborted || !open()) break;
        if (f.state === "done") continue;
        const at = f.state === "sending" ? f.sent : 0; // a reconnect resumes where it stopped, it does not restart
        f.state = "sending"; f.sent = at; paint(true);
        push(JSON.stringify({ t: "meta", i, n: out.length, name: f.name, size: f.size, type: f.type || "", at }));
        const step = CHUNK();
        for (let o = at; o < f.size; o += step) {
          if (dead || aborted || !open()) break;
          if (backlog() > HIGH) await drain();
          const end = Math.min(o + step, f.size);
          const raw = await f.file.slice(o, end).arrayBuffer();
          push(key ? await seal(key, raw) : raw);
          f.sent = end; paint();
        }
        if (dead || aborted || !open()) break;
        push(JSON.stringify({ t: "end", i }));
        f.state = "sent"; f.sent = f.size; paint(true);
      }
      if (!dead && !aborted && open()) { push(JSON.stringify({ t: "done" })); phase = "done"; tone = "ok"; msg = "" }
      else if (aborted) say("Sending stopped", { tone: "warn" });
      else if (!open() && !dead) { if (!startRelay("The link dropped \u00b7 relaying, keeping your place")) say("The link dropped \u00b7 try again", { tone: "warn" }) }
    } catch (_) { say("Sending paused \u00b7 it will pick up where it stopped", { tone: "" }) }
    finally { pumping = false; paint(true) }
  }

  /* ---------- receiver ---------- */
  async function join(c, k) {
    const clean = String(c || "").replace(/\D/g, "");
    if (clean.length !== 6) { err = "Enter the six digits"; return draw() }
    mode = "recv"; phase = "wait"; err = ""; tone = ""; msg = "Looking for the sender\u2026"; got = []; cur = null; total = 0; want = 0; relay = false; myRole = "r"; tries = 0;
    const g = ++gen;
    key = null; keySrc = "none";   // a key from an earlier code would fail every chunk of this one
    if (k) { key = await keyIn(k); keySrc = key ? "link" : "none" }
    if (g !== gen) return;
    draw();
    try {
      const d = await api(`/api/share?code=${clean}`);
      if (g !== gen) return;
      if (!d?.ok) { phase = "idle"; err = "That code is wrong or has expired"; msg = ""; return draw() }
      code = clean;
    } catch (_) { if (g !== gen) return; phase = "idle"; err = "Couldn\u2019t reach the server"; msg = ""; return draw() }
    phase = "wait"; msg = "Waiting for the sender to connect\u2026"; draw(); room("r");
  }

  async function answer(d, restart) {
    // an ICE restart renegotiates the connection that exists; a fresh offer gets a fresh connection
    const p = restart && pc && pc.signalingState !== "closed" ? pc : await rtc();
    p.ondatachannel = ev => {
      if (relay) { try { ev.channel.close() } catch (_) { } return }
      dc = ev.channel; dc.binaryType = "arraybuffer"; dc.bufferedAmountLowThreshold = HIGH;
      phase = "live"; say("Direct \u00b7 receiving", { tone: "ok" });
      dc.onmessage = onFrame;
      dc.onclose = () => { if (!relay && phase !== "done") say("The sender stepped away \u00b7 waiting", { tone: "" }) };
      dc.onerror = () => { if (!relay && phase !== "done") say("The link slipped \u00b7 waiting", { tone: "" }) };
    };
    await p.setRemoteDescription(d);
    const held = pendingIce; pendingIce = [];
    for (const c of held) { try { await p.addIceCandidate(c || null) } catch (_) { } }
    await p.setLocalDescription(await p.createAnswer());
    ws?.readyState === 1 && ws.send(JSON.stringify({ t: "sdp", d: p.localDescription }));
  }

  const saveOne = g => { const a = document.createElement("a"); a.href = g.url; a.download = g.name; document.body.appendChild(a); a.click(); a.remove() };
  const saveAll = () => { for (const g of got) saveOne(g) };
  const canShare = () => { try { return typeof navigator.canShare === "function" && got.length > 0 && navigator.canShare({ files: got.map(g => new File([g.blob], g.name, { type: g.blob.type || "application/octet-stream" })) }) } catch (_) { return false } };
  const osShare = async () => { try { await navigator.share({ files: got.map(g => new File([g.blob], g.name, { type: g.blob.type || "application/octet-stream" })) }) } catch (_) { } };
  const copyCode = async () => { try { await navigator.clipboard.writeText(code); copied = true; draw(); setTimeout(() => { copied = false; draw() }, 1500) } catch (_) { toast("Code: " + code) } };

  /* ---------- view ---------- */
  /* 7.36.1 — NO BACK BUTTON. Share is a dock page with its own tab, like Chat or Shop, and every other dock page has
     a header that is a title and nothing else: the way out is the tab bar you came in on. A chevron here made the
     page read as a sheet stacked on top of something. The steps inside the flow keep their own way back — Receive
     has one in its actions, and Send gets one below — because that is a step, not the page. */
  const head = sub => h("header", { class: "top" },
    h("div", null, h("h1", null, "Share"), h("p", null, sub)));

  // the header already names the state: a line only appears when it has something to add
  const status = () => (!msg && phase !== "live" && phase !== "done") || (phase === "done" && !msg) ? null : h("div", { class: "st " + tone },
    h("span", { class: "dot" }),
    h("span", null, err && phase !== "live" && phase !== "done" ? err : (msg || "Ready")));

  const transport = () => relay ? h("div", { class: "zen-row" }, h("span", { class: "zen-chip" }, "Relayed \u00b7 slower")) : null;

  // one quiet line about the crypto, and it never claims more than it does
  const cryptoNote = () => {
    if (!hasCrypto()) return "Not encrypted \u00b7 this browser has no WebCrypto on this connection (needs https).";
    if (!key) return "Not encrypted \u00b7 no key was exchanged.";
    if (myRole === "r") return keySrc === "link"
      ? "End to end encrypted \u00b7 the key came in the link, never through a server."
      : "Encrypted in transit \u00b7 the key crossed the room, so the relay could read it.";
    if (peerVia === "socket") return "Encrypted in transit \u00b7 they typed the code, so the key crossed the room.";
    if (peerVia === "link") return "End to end encrypted \u00b7 the key travelled in the QR link only.";
    return "Encrypted \u00b7 end to end if they scan the QR.";
  };

  const fileRow = (name, sub, p, cls, bar = true) => h("div", { class: "zen-file " + (cls || "") },
    fileIco(name),
    h("div", null, h("div", { class: "fn" }, name), h("div", { class: "fs" }, sub)),
    null,
    bar ? h("div", { class: "line" }, h("i", { style: `width:${p}%` })) : null);

  function pickView() {
    return [head("Files, device to device"),
      h("div", { class: "pgbody share zen-stack" },
        h("div", { class: "zen-hero" },
          h("h1", null, "Send a file to the phone next to you."),
          h("p", null, "No upload, no account. The bytes go straight across, or through our relay when your networks will not connect.")),
        h("div", { class: "zen-tiles" },
          h("button", { class: "zen-tile", "data-act": "shsend" }, h("span", { class: "zi" }, I.up), h("b", null, "Send"), h("small", null, "Show a code from this device")),
          h("button", { class: "zen-tile", "data-act": "shrecv" }, h("span", { class: "zi" }, I.down), h("b", null, "Receive"), h("small", null, "Type a code to get files"))),
        // 7.35.0 — the third door: the same files, to the shop's PC instead of the phone next to you. It is the
        // runner flow's last half without the run: pick files, then scan or type the code on the counter screen.
        h("button", { class: "zen-tile zen-wide", "data-act": "shshop" },
          h("span", { class: "zi" }, I.up), h("b", null, "Send to the shop"),
          h("small", null, "Pick files, then scan or type the code on the shop PC")),
        // demo only: the whole transfer, with the other end in this page, so one phone can prove it works
        typeof window !== "undefined" && window.__demo ? h("button", { class: "zen-tile zen-wide", "data-act": "shloop" },
          h("span", { class: "zi" }, I.down), h("b", null, "Try it on this phone"),
          h("small", null, "Demo: both ends in one tab, a real transfer between them")) : null,
        h("div", { class: "zen-note" }, I.lock, h("span", null, "Nothing is stored. Files live in this tab until you save them, and stop existing when you close it.")),
        saver() ? h("div", { class: "zen-note" }, I.lock, h("span", null, "Data saver is on \u00b7 a direct link uses half the data of a relay, so this page will try harder for one.")) : null)];
  }

  function sendView() {
    if (!code) return [head("Sending from this device"),
      h("div", { class: "pgbody share zen-stack" },
        h("div", { class: "zen-stage" }, err
          ? h("div", { class: "zen-warn" }, err)
          : [h("div", { class: "zen-spin" }), h("div", { class: "st" }, h("span", { class: "dot" }), h("span", null, "Getting a code\u2026"))]),
        // the header no longer carries a back chevron, so every step keeps its own way out of itself
        h("div", { class: "zen-acts" }, h("button", { class: "big ghost", "data-act": "shagain" }, "Back")))];

    const done = phase === "done";
    const live = phase === "live";
    const overall = pct(sentBytes(), outTotal() || 1);
    const left = Math.max(0, Math.min(100, Math.round((exp - Date.now()) / (15 * 60000) * 100)));

    return [head(done ? "Sent" : live ? "Sending" : "Waiting for the other device"),
      h("div", { class: "pgbody share zen-stack" },
        done
          ? h("div", { class: "zen-stage" },
              h("div", { class: "zen-tick" }, I.tick),
              h("div", { style: "font-size:17px;font-weight:600;letter-spacing:-.01em" }, out.length === 1 ? "File sent" : `${out.length} files sent`),
              h("div", { class: "zen-meta" }, `${size(outTotal())} \u00b7 ${relay ? "through the relay" : "straight across"}`),
              h("div", { class: "zen-meta", style: "max-width:30ch" }, cryptoNote()),
              relay ? h("div", { class: "zen-row" }, h("span", { class: "zen-chip" }, "Relayed \u00b7 slower")) : null)
          : h("div", { class: "zen-stage" },
              h("div", { class: "zen-eyebrow" }, live ? "Keep both screens awake" : "Read it out, or let them scan"),
              h("div", { class: "zen-code" }, ...[...code].map((c, i) => h("span", { style: `animation-delay:${i * 45}ms` }, c))),
              h("div", { class: "zen-rule" }, h("i", { style: `width:${live ? 0 : left}%` })),
              h("div", { class: "zen-qr" }, h("img", { src: qrImg(nfcLink(location.origin + location.pathname, code, keyText)), width: 128, height: 128, alt: "Code " + code })),
              h("div", { class: "zen-row" },
                h("button", { class: "zen-chip", "data-act": "shcopy" }, I.copy, copied ? "Copied" : "Copy code"),
                h("span", { class: "zen-meta" }, live ? "live" : Date.now() < exp ? `expires in ${clock(exp)}` : "expired")),
              status(),
              tapCan() ? h("button", { class: "big ghost", style: "margin-top:10px", "data-act": "shtap" },
                tapOn ? "Tap is on" : "Or let them tap your phone") : null,
              tapCan() && !tapOn ? h("div", { class: "zen-meta", style: "max-width:34ch;margin:8px auto 0" },
                "Nothing happens? The module is not installed \u2014 Profile \u25b8 Tap to send.") : null,
              transport()),

        out.length
          ? h("div", { class: "zen-files" }, ...out.map(f => fileRow(f.name,
              f.state === "done" ? size(f.size) + " \u00b7 received" : f.state === "sent" ? size(f.size) + " \u00b7 sent" : f.state === "sending" ? `${size(f.sent)} of ${size(f.size)}` : size(f.size),
              pct(f.state === "done" || f.state === "sent" ? f.size : f.sent, f.size), f.state === "done" ? "done" : f.state === "sent" ? "sent" : "", f.state !== "wait")))
          : h("div", { class: "zen-drop" },
              h("b", null, "Add files to send"),
              h("small", null, `PDFs, photos, anything up to ${size(MAXFILE)} each`),
              h("label", { class: "big ghost", style: "margin-top:10px", for: "shin" }, "Choose files"),
              h("input", { id: "shin", type: "file", multiple: true, hidden: true, "data-pick": "1" })),

        // the loopback's other end is this phone: say what it received, or the demo proves nothing
        loop ? h("div", { class: "zen-meta", style: "text-align:center" },
          got.length ? `Received here \u00b7 ${got.length} file${got.length === 1 ? "" : "s"} \u00b7 ${size(gotBytes())} \u00b7 ${cryptoNote()}` : "Waiting for bytes to come back") : null,

        live && out.length ? h("div", { class: "zen-bar" }, h("i", { style: `width:${overall}%` })) : null,

        h("div", { class: "zen-acts" },
          done ? h("button", { class: "big", "data-act": "shagain" }, "Send something else")
            : live ? h("button", { class: "big ghost", "data-act": "shcancel" }, "Stop")
              : [out.length ? [h("label", { class: "big ghost", for: "shin2" }, "Change files"),
                  h("input", { id: "shin2", type: "file", multiple: true, hidden: true, "data-pick": "1" })] : null,
                h("button", { class: "big ghost", "data-act": "shagain" }, "Back")].flat().filter(Boolean)))];
  }

  function recvView() {
    if (!code) return [head("Receiving on this device"),
      h("div", { class: "pgbody share zen-stack" },
        h("div", { class: "zen-stage" },
          h("div", { class: "zen-eyebrow" }, "Six digits"),
          h("div", { class: "zen-input" },
            h("input", { id: "shc", type: "text", inputmode: "numeric", autocomplete: "off", maxlength: "6", placeholder: "\u2022\u2022\u2022\u2022\u2022\u2022", value: typed, "data-typed": "1", "aria-label": "Six-digit share code" }),
            h("button", { class: "big go", "data-act": "shjoin", disabled: typed.replace(/\D/g, "").length !== 6 }, "Join")),
          h("button", { class: "big ghost", "data-act": "shscan" }, "Scan the QR with this camera"),
          h("div", { class: "zen-meta", style: "max-width:32ch" }, "Scanning also carries the encryption key, so the transfer stays end to end."),
          err ? h("div", { class: "zen-warn" }, err) : null),
        h("div", { class: "zen-acts" }, h("button", { class: "big ghost", "data-act": "shagain" }, "Back")))];

    const done = phase === "done";
    return [head(done ? "Received" : "Receiving"),
      h("div", { class: "pgbody share zen-stack" },
        h("div", { class: "zen-stage" },
          done ? h("div", { class: "zen-tick" }, I.tick) : null,
          done ? h("div", { style: "font-size:17px;font-weight:600;letter-spacing:-.01em" }, got.length === 1 ? "File received" : `${got.length} files received`) : null,
          status(),
          transport(),
          h("div", { class: "zen-bar" }, h("i", { style: `width:${done ? 100 : recvPct()}%` })),
          h("div", { class: "zen-meta" }, done ? `${size(gotBytes())} \u00b7 ${cryptoNote()}` : want ? `${Math.min(got.length + (cur ? 1 : 0), want)} of ${want} \u00b7 ${size(gotBytes())}` : "")),

        got.length ? h("div", { class: "zen-files" }, ...got.map(g => h("div", { class: "zen-file done" },
          fileIco(g.name),
          h("div", null, h("div", { class: "fn" }, g.name), h("div", { class: "fs" }, size(g.size) + " \u00b7 received")),
          h("a", { href: g.url, download: g.name }, "Save")))) : null,

        cur ? h("div", { class: "zen-files" }, fileRow(cur.name, `${size(cur.got)} of ${size(cur.size)}`, pct(cur.got, cur.size), "")) : null,

        got.length ? h("div", { class: "zen-acts" },
          h("button", { class: "big", "data-act": "shsaveall" }, got.length > 1 ? `Save all ${got.length}` : "Save"),
          canShare() ? h("button", { class: "big ghost", "data-act": "shoss" }, "Share\u2026") : null) : null,
        done ? h("div", { class: "zen-acts" }, h("button", { class: "big ghost", "data-act": "shagain" }, "Receive something else")) : null)];
  }

  function scanOverlay() {
    // the video node is created once and kept: the camera is attached to it, and a repaint must not drop it
    return h("div", { class: "zen-scan", role: "dialog", "aria-modal": "true", "aria-label": "Scan the QR" },
      h("video", { playsinline: true, autoplay: true, muted: true }),
      h("div", { class: "cap" }, h("b", {}, scanErr ? "Camera" : "Point at the QR on the other device"),
        h("small", {}, scanErr || "It is on their Share screen, under the six digits")),
      scanErr ? null : h("div", { class: "frame" }, h("i"), h("i"), h("i"), h("i")),
      h("button", { class: "x", "data-act": "shscanx", "aria-label": "Close the camera" }, I.x));
  }

  function view() {
    const v = mode === "send" ? sendView() : mode === "recv" ? recvView() : pickView();
    if (scanOn) v.push(scanOverlay()); // appended last, so a repaint never shifts what came before it
    return v;
  }

  /* ---------- events ---------- */
  const reset = () => { stop(); dead = false; aborted = false; mode = "pick"; code = ""; typed = ""; phase = "idle"; out = []; got = []; err = ""; msg = ""; tone = ""; exp = 0; copied = false; want = 0; relay = false; restarted = false; tries = 0; key = null; keySrc = "none"; keyText = ""; };

  root.onclick = async e => {
    const b = e.target.closest("button,a,label"); if (!b) return;
    const act = b.dataset.act;
    if (act === "shsend") { stop(); dead = false; aborted = false; return roll() }
    if (act === "shloop") { stop(); dead = false; aborted = false; return loopback() }
    if (act === "shrecv") { stop(); dead = false; mode = "recv"; typed = ""; code = ""; phase = "idle"; err = ""; msg = ""; tone = ""; return draw() }
    if (act === "shshop") return onShop?.();   // 7.35.0 — app.js owns the shop PC handshake; this page only offers the door
    if (act === "shjoin") return join(typed, typed === prefill ? prefillKey : "");   // the link's key belongs to the link's code only
    if (act === "shscan") return openScan();
    if (act === "shscanx") return closeScan();
    if (act === "shcopy") return copyCode();
    if (act === "shtap") return tapArm();
    if (act === "shcancel") { aborted = true; try { dc?.send(JSON.stringify({ t: "abort" })) } catch (_) { } try { dc?.close() } catch (_) { } say("Stopped \u00b7 nothing else was sent", { tone: "warn" }); return draw() }
    if (act === "shagain") { reset(); return draw() }
    if (act === "shsaveall") return saveAll();
    if (act === "shoss") return osShare();
  };
  root.onchange = e => {
    const i = e.target; if (!i.dataset.pick) return;
    const list = [...i.files]; i.value = ""; if (!list.length) return;
    if ((phase === "live" && out.length) || pumping) return toast("Let the current transfer finish first");
    const big = list.find(f => f.size > MAXFILE);
    if (big) return toast(`${big.name} is over ${size(MAXFILE)}`);
    const all = list.reduce((a, f) => a + f.size, 0);
    if (all > MAXALL) return toast(`That is ${size(all)} \u00b7 keep it under ${size(MAXALL)}`);
    out = list.map(f => ({ file: f, name: safeName(f.name), type: f.type || "", size: f.size, sent: 0, state: "wait" }));
    if (phase === "wait") msg = "";
    if (dc?.readyState === "open" || relay) { phase = "live"; pump() }
    draw();
  };
  root.oninput = e => {
    if (!e.target.dataset.typed) return;
    const v = e.target.value.replace(/\D/g, "").slice(0, 6);
    if (v !== typed) { typed = v; draw() }
  };

  // the key has to exist before the QR can carry it
  if (prefill) { key = null; keySrc = prefillKey ? "link" : "none"; join(prefill, prefillKey) }
  else draw();
  return { stop, refresh: draw };
}
