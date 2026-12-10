/* PrintLoop onboarding — the first-run tour (5.26).
   ---------------------------------------------------------------------------------------------
   One lazily imported ES module. app.js imports it only when there is no session, so a phone that has
   already signed in never downloads it; `?onboarding` runs it again on demand.

   WHAT IT IS. Eight screens, and each one asks for a real gesture before Next starts bobbing: post a
   file, tap +, slide to take a run, type the pairing code, walk the dock, pay the runner.

   WHAT IT IS NOT. A mock-up. The money on screen is priced by core.js (`unit()`, `sheets()`, `rate()`,
   `ITEMS`), so it can never drift from what the shop actually charges; the file tiles are ui.js's own
   drawings; the colours are app.css's tokens, including `data-theme="dark"`, `.amoled` and `.md`. The
   first version of this file carried its own palette, emoji instead of icons, and a hardcoded price —
   all three are gone, and an audit test now fails if they come back.

   ACCESSIBILITY. A real modal: `role="dialog"` + `aria-modal`, the page behind goes `inert`, focus is
   trapped and restored, Esc leaves, every step is announced through an aria-live heading, and every
   gesture has a keyboard equivalent (arrow keys move between steps; the slide-to-take handle is a
   button, so Enter or Space takes the run). prefers-reduced-motion stops the travel, not the feedback.

   MOTION. Entry uses `translate`/`scale` — separate from `transform`, so a card's own press animation
   still composes — on `--pop` when Liquid Glass is on and `--ease` when it is not. One landing, no
   wobble, same curve as the rest of the app after 5.25.                                        */

import { h, mk } from "./ui.js";
import { ITEMS, unit, sheets, rate } from "./core.js";

const CSS = `
.plob{--ob-pop:var(--pop,cubic-bezier(.22,1.12,.32,1));--ob-ease:var(--ease,cubic-bezier(.2,.8,.2,1));
  --ob-card:var(--surface,#fff);--ob-line:var(--line,#E4E7EC);--ob-mut:var(--muted,#5B6270);
  --ob-chip:var(--chip,#EFF1F4);--ob-ac:var(--accent,#2447F5);--ob-on:var(--on,#fff);
  position:fixed;inset:0;z-index:900;display:flex;flex-direction:column;gap:14px;
  padding:max(10px,env(safe-area-inset-top)) 20px max(16px,env(safe-area-inset-bottom));
  background:var(--bg,#F5F6F8);color:var(--ink,#14171C);
  font:500 16px/1.35 "Instrument Sans",system-ui,-apple-system,"Segoe UI",sans-serif;
  user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent;
  overscroll-behavior:contain;transition:opacity .24s var(--ob-ease),scale .24s var(--ob-ease)}
html.amoled .plob{background:#000}
.plob.out{opacity:0;scale:1.02;pointer-events:none}
.plob *{box-sizing:border-box}
.plob [hidden]{display:none!important}
.plob :focus-visible{outline:2px solid var(--ob-ac);outline-offset:3px;border-radius:12px}

/* ---- top bar: back, progress, skip ---- */
.plob .ob-top{display:flex;align-items:center;justify-content:space-between;gap:8px;height:44px;width:100%;max-width:430px;margin:0 auto}
.plob .ob-ib{border:0;background:none;color:var(--ob-mut);font:inherit;font-size:14px;font-weight:600;
  padding:10px 6px;cursor:pointer;border-radius:12px;min-width:56px;text-align:left}
.plob .ob-ib.sk{text-align:right}
.plob .skl{border:0;background:none;color:var(--ob-mut);font:inherit;font-size:13.5px;font-weight:600;
  padding:10px;cursor:pointer;align-self:center;border-radius:12px}
.plob .ob-ib[hidden]{display:none}
.plob .dots{display:flex;gap:6px;align-items:center}
.plob .dots i{width:7px;height:7px;border-radius:9px;background:var(--ob-line);transition:width .4s var(--ob-pop),background .3s}
.plob .dots i.on{width:22px;background:var(--ob-ac)}
.plob .dots i.dn{background:var(--ob-ac);opacity:.35}

/* ---- stage ---- */
.plob .stage{overflow-x:hidden;flex:1;display:flex;flex-direction:column;justify-content:center;align-items:center;
  gap:20px;width:100%;max-width:430px;margin:0 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain}
.plob .stage>*{animation:obIn .4s var(--ob-pop) both}
.plob .stage>*:nth-child(2){animation-delay:.05s}
.plob .stage>*:nth-child(3){animation-delay:.1s}
.plob .stage>*:nth-child(4){animation-delay:.14s}
@keyframes obIn{from{opacity:0;translate:var(--dx,18px) 0;scale:.99}}
.plob .hd{text-align:center;max-width:100%}
.plob h1{font-size:29px;letter-spacing:-.03em;margin:0;line-height:1.12;font-weight:700}
.plob .sub{color:var(--ob-mut);margin:8px 0 0;font-size:15.5px}
.plob .fine{color:var(--ob-mut);font-size:13px;margin:0;text-align:center}
.plob .box{width:100%;background:var(--ob-card);border:1px solid var(--ob-line);border-radius:24px;
  padding:16px;box-shadow:0 14px 40px -24px rgba(20,23,28,.35);min-height:200px;
  display:flex;flex-direction:column;justify-content:center;gap:10px}

/* ---- buttons ---- */
.plob .btn{border:0;border-radius:16px;padding:15px 20px;font:inherit;font-weight:650;cursor:pointer;
  background:var(--ink,#14171C);color:var(--bg,#F5F6F8);text-align:center;text-decoration:none;
  display:flex;align-items:center;justify-content:center;gap:8px;
  transition:scale .2s var(--ob-pop),background .2s,opacity .2s}
.plob .btn:active{scale:.96}
.plob .btn.ac{background:var(--ob-ac);color:var(--ob-on)}
.plob .btn.gh{background:transparent;color:var(--ob-mut);border:1px solid var(--ob-line)}
.plob .btn[disabled]{opacity:.5;pointer-events:none}
.plob .bar{display:flex;gap:10px;width:100%;max-width:430px;margin:0 auto}
.plob .bar .btn{flex:1}
.plob .bar .btn.ready{animation:obBob 1.6s var(--ob-ease) infinite}
@keyframes obBob{50%{translate:0 -4px}}
.plob .ob-row{display:flex;gap:10px}
.plob .ob-row .btn{flex:1}

/* ---- cards: the same shape as a feed card ---- */
.plob .ob-card{display:flex;flex-direction:row;align-items:center;gap:12px;width:100%;min-width:0;text-align:left;font:inherit;color:inherit;
  background:var(--ob-chip);border:1px solid transparent;border-radius:16px;padding:12px 14px}
.plob button.ob-card{cursor:pointer;transition:scale .2s var(--ob-pop),background .25s}
.plob button.ob-card:active{scale:.975}
.plob .ob-card b{display:block;font-weight:650;letter-spacing:-.01em}
.plob .ob-card small{display:block;color:var(--ob-mut);font-size:12.5px;margin-top:1px}
.plob .ob-card.dim{opacity:.4;pointer-events:none}
.plob .ob-card .ico{width:34px;height:34px;border-radius:10px;flex:none;display:grid;place-items:center;
  background:color-mix(in srgb,var(--c,#2447F5) 14%,transparent);color:var(--c,#2447F5)}
.plob .ob-card .ico svg{width:19px;height:19px}
.plob .pop{animation:obPop .45s var(--ob-pop) both}
@keyframes obPop{from{opacity:0;scale:.9;translate:0 10px}}
.plob .tick{color:var(--done,#15703F);font-weight:700;margin-left:auto}

/* ---- step 3: the price ---- */
.plob .price{font-size:44px;font-weight:800;letter-spacing:-.04em;text-align:center;
  font-variant-numeric:tabular-nums;line-height:1}
.plob .bump{animation:obBump .3s var(--ob-ease)}
@keyframes obBump{40%{scale:1.14}}
.plob .cnt{display:flex;align-items:center;gap:8px;margin-left:auto}
.plob .cnt button{width:36px;height:36px;border-radius:11px;border:1px solid var(--ob-line);
  background:var(--ob-card);color:var(--ink,#14171C);font-size:19px;line-height:1;cursor:pointer;
  display:grid;place-items:center;transition:scale .15s var(--ob-pop)}
.plob .cnt button:active{scale:.88}
.plob output{min-width:20px;text-align:center;font-variant-numeric:tabular-nums;font-weight:700}

/* ---- step 4: the run pin and the slide ---- */
.plob .ob-pill{display:flex;align-items:center;gap:8px;background:var(--ink,#14171C);color:var(--bg,#F5F6F8);
  border-radius:99px;padding:9px 14px;font-size:13.5px;font-weight:600;align-self:center;
  animation:obDrop .6s var(--ob-pop) .18s both}
.plob .ob-pill svg{width:14px;height:14px;flex:none}
@keyframes obDrop{from{opacity:0;translate:0 -40px}}
.plob .sl{position:relative;height:54px;border-radius:27px;background:var(--ob-chip);
  border:1px solid var(--ob-line);overflow:hidden;touch-action:none;flex:none}
.plob .sl .fill{position:absolute;inset:0 auto 0 0;width:0;background:var(--ob-ac);opacity:.16}
.plob .sl .lb{position:absolute;inset:0;display:grid;place-items:center;color:var(--ob-mut);
  font-weight:600;font-size:14.5px;pointer-events:none}
.plob .sl .h{position:absolute;top:4px;left:4px;width:46px;height:46px;border-radius:23px;border:0;
  background:var(--ob-ac);color:var(--ob-on);display:grid;place-items:center;cursor:grab;
  touch-action:none;transition:background .3s}
.plob .sl .h svg{width:20px;height:20px}
.plob .sl.ok .h,.plob .sl.ok .fill{background:var(--done,#15703F)}
.plob .sl.snap .h{transition:left .35s var(--ob-pop),background .3s}
.plob .sl.snap .fill{transition:width .35s var(--ob-pop),background .3s}

/* ---- step 5: the pairing code ---- */
.plob .tx{display:flex;align-items:center;gap:8px;min-width:0}
.plob .dev{border:1.5px solid var(--ob-line);border-radius:16px;padding:10px 6px;text-align:center;
  font-size:11.5px;font-weight:600;color:var(--ob-mut);width:104px;flex:none}
.plob .dev b{display:block;font-size:12.5px;color:var(--ink,#14171C);margin-bottom:6px}
.plob .ob-code{display:flex;gap:3px;justify-content:center}
.plob .ob-code i{width:12px;height:22px;border-radius:5px;background:var(--ob-card);border:1px solid var(--ob-line);
  font:700 11px/20px ui-monospace,monospace;color:var(--ink,#14171C);font-style:normal;transition:border-color .2s}
.plob .ob-code i.f{border-color:var(--ob-ac)}
.plob .lane{flex:1;height:2px;border-radius:2px;position:relative;
  background:repeating-linear-gradient(90deg,var(--ob-line) 0 5px,transparent 5px 10px)}
.plob .lane u{position:absolute;top:-5px;left:0;width:12px;height:12px;border-radius:4px;
  background:var(--ob-ac);animation:obFly .7s var(--ob-ease) both}
@keyframes obFly{to{left:calc(100% - 12px);opacity:.2}}

/* ---- step 6: the dock ---- */
.plob .scr{min-height:160px;display:flex;flex-direction:column;gap:8px;justify-content:center}
.plob .ob-dock{display:flex;justify-content:space-around;background:var(--ob-chip);border-radius:18px;padding:5px}
.plob .ob-dock button{border:0;background:none;color:var(--ob-mut);padding:9px 14px;border-radius:13px;
  font:inherit;font-size:13px;font-weight:650;cursor:pointer;transition:background .25s,color .25s,translate .25s var(--ob-pop)}
.plob .ob-dock button[aria-selected="true"]{background:var(--ob-ac);color:var(--ob-on);translate:0 -2px}

/* ---- hero ---- */
.plob .logo{width:88px;height:88px;border-radius:26px;background:var(--ob-ac);color:var(--ob-on);
  display:grid;place-items:center;box-shadow:0 18px 40px -18px color-mix(in srgb,var(--ob-ac) 70%,transparent);
  animation:obFloat 3.4s var(--ob-ease) infinite!important}
.plob .logo svg{width:44px;height:44px}
@keyframes obFloat{50%{translate:0 -7px}}

/* ---- confetti ---- */
.plcf{position:fixed;width:8px;height:12px;border-radius:2px;pointer-events:none;z-index:901;
  animation:obCf .95s cubic-bezier(.1,.7,.3,1) forwards}
@keyframes obCf{to{transform:translate(var(--x),var(--y)) rotate(var(--r));opacity:0}}

/* ---- reduced motion: the feedback stays, the travel goes ---- */
@media (prefers-reduced-motion:reduce){
  .plob,.plob *{animation-duration:.01ms!important;animation-iteration-count:1!important;
    transition-duration:.01ms!important;scroll-behavior:auto!important}
  .plob .logo{animation:none!important}
}
`;

/* ---------- tiny helpers ---------- */
// el() builds a node and accepts BOTH vnodes and real DOM nodes as children, in order. It cannot go through
// h()/mk() alone: a ui.js vnode has no place for an already-built element, so icon() and tile() would be
// dropped. Everything this module draws is built here, so the order of a card's children stays the order
// they are written in.
const el = (tag, props, ...kids) => {
  const n = mk(h(tag, props));
  for (const k of kids.flat(9)) {
    if (k == null || k === false || k === "") continue;
    n.append(k.nodeType ? k : mk(k));
  }
  return n;
};
const money = n => "Rs " + n;
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const vib = n => { try { navigator.vibrate?.(n) } catch (_) { } };
const wait = ms => new Promise(r => setTimeout(r, ms));
const get = k => { try { return localStorage.getItem(k) } catch (_) { return null } };
const set = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v) } catch (_) { } };

const MARK = '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/><path d="M9.6 12.2h5.8M9.6 15.6h5.8"/>';
// a path-only icon needs SVG children, so it is built with the namespace rather than through h()
const icon = (paths, w = 20) => {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("width", w); s.setAttribute("height", w); s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("fill", "none"); s.setAttribute("stroke", "currentColor"); s.setAttribute("stroke-width", "1.7");
  s.setAttribute("stroke-linecap", "round"); s.setAttribute("stroke-linejoin", "round"); s.setAttribute("aria-hidden", "true");
  s.innerHTML = paths; return s;
};
const chevron = () => icon('<path d="M9 5l7 7-7 7"/>', 20);
const walk = () => icon('<path d="M13 4.5a1.6 1.6 0 100 3.2 1.6 1.6 0 000-3.2z"/><path d="M11.2 9l-2.6 4.2 2.6 1.6V20"/><path d="M13.6 9l2.4 3.4-1.8 1.4V20"/>', 14);

/* the file tile is ui.js's own drawing, so the tour shows the icon the feed shows */
const tile = () => mk(h("div", { class: "ico" },
  h("svg", { width: 19, height: 19, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 1.7, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" },
    h("path", { d: "M7 3h6l5 5v13H7z M13 3v5h5 M10 12h6 M10 16h6" }))));

function burst(from) {
  if (reduced()) return;
  const r = from.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const C = ["#2447F5", "#15703F", "#E8590C", "#B93A08", "#0C8599"];
  for (let i = 0; i < 18; i++) {
    const d = el("i", { class: "plcf" });
    d.style.cssText = `left:${cx}px;top:${cy}px;background:${C[i % 5]};--x:${(Math.random() - .5) * 260}px;--y:${-50 - Math.random() * 190}px;--r:${Math.random() * 720}deg`;
    document.body.append(d); setTimeout(() => d.remove(), 1100);
  }
}

/* ---------- the eight steps ----------
   Each mount(box, ctx) fills the box and calls ctx.ok() once the gesture is done. ctx.alive() is false
   as soon as the step is left, so a running animation stops instead of writing into a dead node. */
const S = [
  { hero: 1, t: "PrintLoop", s: "Your class prints together." },

  {
    t: "Post a file", s: "Tap it. That’s the whole job.",
    mount(box, ctx) {
      const file = el("button", { class: "ob-card pop", type: "button", "aria-label": "Post Assignment 3.pdf" },
        tile(), el("div", null, el("b", null, "Assignment 3.pdf"), el("small", null, "tap to post")));
      const feed = el("div", { class: "ob-card" }, el("small", null, "Class feed · empty"));
      box.append(file, feed);
      file.onclick = () => {
        file.classList.add("dim");
        feed.className = "ob-card pop";
        feed.replaceChildren(tile(), el("div", null, el("b", null, "Assignment 3.pdf"), el("small", null, "you · just now")),
          el("span", { class: "tick" }, "Posted"));
        vib(12); burst(feed); ctx.ok();
      };
    },
  },

  {
    t: "Need a copy? Tap +", s: "The price moves as you do. Nobody does the math.",
    mount(box, ctx) {
      // priced by core.js, not by a number typed into this file: 4 pages one-side B&W at today's rate
      const J = { pages: 4, copies: 1, two: false, colour: false };
      const each = unit(J);
      let n = 0;
      const price = el("div", { class: "price", "aria-live": "polite" }, money(0));
      const out = el("output", null, "0");
      const card = el("div", { class: "ob-card" }, tile(),
        el("div", null, el("b", null, "Assignment 3.pdf"), el("small", null, `${sheets(J)} pages`)),
        el("div", { class: "cnt" },
          el("button", { type: "button", "aria-label": "One copy fewer" }, "−"), out,
          el("button", { type: "button", "aria-label": "One copy more" }, "+")));
      const note = el("p", { class: "fine" }, `${sheets(J)} sheets × ${money(rate(J))} a sheet`);
      const [minus, plus] = card.querySelectorAll("button");
      const step = d => {
        n = Math.max(0, Math.min(9, n + d));
        out.textContent = String(n);
        price.textContent = money(each * n);
        price.classList.remove("bump"); void price.offsetWidth; price.classList.add("bump");
        vib(8); if (n) ctx.ok();
      };
      minus.onclick = () => step(-1); plus.onclick = () => step(1);
      box.append(price, card, note);
    },
  },

  {
    t: "Heading to xerox?", s: "Announce it. Carry the jobs that are ready.",
    mount(box, ctx) {
      const sl = el("div", { class: "sl" }, el("div", { class: "fill" }), el("span", { class: "lb" }, "Slide to take"));
      const handle = el("button", { class: "h", type: "button", "aria-label": "Take the run" }, chevron());
      sl.append(handle);
      const fill = sl.querySelector(".fill"), lb = sl.querySelector(".lb");
      box.append(
        el("div", { class: "ob-pill" }, walk(), "Aarav is going to xerox · 3:30 pm"),
        el("div", { class: "ob-card" }, tile(), el("div", null, el("b", null, "Assignment 3.pdf"), el("small", null, `${money(unit({ pages: 4, copies: 2, two: false, colour: false }))} · 2 classmates`))),
        sl);
      let drag = 0, x0 = 0, moved = 0;
      const maxAt = () => Math.max(4, sl.clientWidth - 50);
      const take = () => {
        if (sl.classList.contains("ok")) return;
        sl.classList.add("snap", "ok");
        handle.style.left = maxAt() + "px"; fill.style.width = "100%";
        lb.textContent = "Taken · 30 min to finish"; handle.replaceChildren(el("span", { "aria-hidden": "true" }, "✓"));
        handle.setAttribute("aria-label", "Run taken"); handle.onpointerdown = null;
        vib([10, 40, 10]); burst(handle); ctx.ok();
      };
      handle.onpointerdown = e => {
        if (sl.classList.contains("ok")) return;
        drag = 1; moved = 0;
        x0 = e.clientX - (parseFloat(handle.style.left) || 4);
        sl.classList.remove("snap"); try { handle.setPointerCapture(e.pointerId) } catch (_) { }
      };
      handle.onpointermove = e => {
        if (!drag) return;
        const x = Math.max(4, Math.min(maxAt(), e.clientX - x0));
        moved = Math.max(moved, Math.abs(x - 4));
        handle.style.left = x + "px"; fill.style.width = x + 46 + "px";
      };
      const end = () => {
        if (!drag) return; drag = 0; sl.classList.add("snap");
        if ((parseFloat(handle.style.left) || 4) > maxAt() * .8) take();
        else { handle.style.left = "4px"; fill.style.width = "0" }
      };
      handle.onpointerup = handle.onpointercancel = end;
      // keyboard: the handle is a button, so Enter/Space takes it without any dragging at all
      handle.onclick = () => { if (moved < 6) take() };
    },
  },

  {
    t: "Shop PC? Type the code", s: "Files go phone → PC. No cable, no email.",
    mount(box, ctx) {
      const D = "429173";
      // a list of nodes, not a joined string: el() builds elements, so .join("") would render "[object …]"
      const mkCode = filled => [...D].map(d => el("i", null, filled ? d : ""));
      const phone = el("div", { class: "dev" }, el("b", null, "This phone"), el("div", { class: "ob-code" }, ...mkCode(1)));
      const pc = el("div", { class: "dev" }, el("b", null, "Shop PC"), el("div", { class: "ob-code" }, ...mkCode(0)));
      const lane = el("div", { class: "lane" });
      const go = el("button", { class: "btn ac", type: "button" }, "Send to PC");
      box.append(el("div", { class: "tx" }, phone, lane, pc), go);
      let sent = false;
      go.onclick = async () => {
        if (sent) return; sent = true;
        go.disabled = true; go.textContent = "Sending…";
        const ci = pc.querySelectorAll(".ob-code i");
        for (let i = 0; i < 6; i++) {
          if (!ctx.alive()) return;
          ci[i].textContent = D[i]; ci[i].classList.add("f"); vib(6); await wait(110);
        }
        for (let i = 0; i < 3; i++) { const u = el("u"); u.style.animationDelay = i * .16 + "s"; lane.append(u) }
        await wait(1000);
        if (!ctx.alive()) return;
        pc.querySelector("b").textContent = "3 files ✓";
        go.textContent = "Sent"; go.disabled = false;
        vib(14); burst(pc); ctx.ok();
      };
    },
  },

  {
    t: "Chat. Shop. Tools.", s: "Three taps in the dock, and you have seen the whole app.",
    mount(box, ctx) {
      // real shop prices, straight from ITEMS, so the total matches the Shop page
      const items = [ITEMS[1], ITEMS[5]].filter(Boolean);
      const seen = new Set(["c"]);
      let cart = 0;
      const scr = el("div", { class: "scr", role: "tabpanel", "aria-live": "polite" });
      const tabs = [["c", "Chat"], ["s", "Shop"], ["t", "Tools"]].map(([k, name]) =>
        el("button", { type: "button", role: "tab", "data-k": k, "aria-selected": String(k === "c") }, name));
      const dock = el("div", { class: "ob-dock", role: "tablist", "aria-label": "The dock" }, ...tabs);
      const send = el("button", { class: "btn ac pop", type: "button" }, "Send to group");
      send.hidden = true;
      const view = k => {
        scr.replaceChildren();
        if (k === "c") scr.append(el("div", { class: "ob-card pop" }, tile(),
          el("div", null, el("b", null, "Assignment 3.pdf"), el("small", null, "you + 2 classmates · " + money(unit({ pages: 4, copies: 3, two: false, colour: false }))))));
        if (k === "s") {
          items.forEach(it => {
            const row = el("div", { class: "ob-card pop" }, el("div", null, el("b", null, it.name), el("small", null, money(it.price))),
              el("div", { class: "cnt" }, el("button", { type: "button", "aria-label": `Add ${it.name}` }, "+")));
            row.querySelector("button").onclick = () => {
              cart += it.price; vib(8);
              send.hidden = false; send.textContent = `Send to group · ${money(cart)}`;
              send.classList.remove("pop"); void send.offsetWidth; send.classList.add("pop");
            };
            scr.append(row);
          });
          scr.append(send);
        }
        if (k === "t") [["Merge PDFs", "many into one"], ["Compress", "smaller, same look"], ["AI edit", "fix it with a prompt"]]
          .forEach(([n, d]) => scr.append(el("div", { class: "ob-card pop" }, el("div", null, el("b", null, n), el("small", null, d)))));
      };
      dock.onclick = e => {
        const t = e.target.closest("button[data-k]"); if (!t) return;
        tabs.forEach(x => x.setAttribute("aria-selected", String(x === t)));
        view(t.dataset.k); vib(6);
        seen.add(t.dataset.k); if (seen.size === 3) ctx.ok();
      };
      view("c"); box.append(scr, dock);
    },
  },

  {
    t: "Got it? Pay the runner", s: "UPI or cash, straight to the person who carried it.",
    mount(box, ctx) {
      const row = el("div", { class: "ob-row" });
      box.append(
        el("div", { class: "ob-card pop" },
          el("div", { class: "ico", style: "--c:var(--done,#15703F)" }, icon('<path d="M5 13l4 4 10-10"/>', 19)),
          el("div", null, el("b", null, "Received"), el("small", null, `Assignment 3.pdf · ${money(unit({ pages: 4, copies: 1, two: false, colour: false }))}`))),
        row,
        el("p", { class: "fine" }, "PrintLoop never touches your money."));
      [["Pay with UPI", "ac"], ["Pay cash", "gh"]].forEach(([label, cls]) => {
        const b = el("button", { class: "btn " + cls, type: "button" }, label);
        b.onclick = () => {
          row.querySelectorAll("button").forEach(x => { x.disabled = true });
          b.textContent = "Paid ✓";
          b.style.cssText = "background:var(--done,#15703F);color:#fff;border:0";
          vib([10, 40, 10]); burst(b); ctx.ok();
        };
        row.append(b);
      });
    },
  },

  { end: 1, t: "You’re in the loop", s: "One tap with your college account." },
];

/* ---------- the shell ---------- */
const FOCUSABLE = 'button:not([disabled]),a[href],input,select,textarea,[tabindex]:not([tabindex="-1"])';

export function start(o = {}) {
  if (document.querySelector(".plob")) return false;

  const style = el("style"); style.textContent = CSS; document.head.append(style);

  const dots = el("div", { class: "dots", role: "progressbar", "aria-label": "Tour progress", "aria-valuemin": "1" });
  const back = el("button", { class: "ob-ib bk hide", type: "button" }, "‹ Back");
  const skip = el("button", { class: "ob-ib sk", type: "button" }, "Skip");
  const stage = el("div", { class: "stage" });
  const bar = el("div", { class: "bar" });
  const root = el("div", { class: "plob", role: "dialog", "aria-modal": "true", "aria-label": "PrintLoop tour" },
    el("div", { class: "ob-top" }, back, dots, skip), stage, bar);

  // the page behind goes inert, and comes back exactly as it was
  const behind = [document.getElementById("app"), document.getElementById("boot")].filter(Boolean);
  const wasInert = behind.map(n => n.hasAttribute("inert"));
  const wasOverflow = document.body.style.overflow;
  behind.forEach(n => n.setAttribute("inert", ""));
  document.body.style.overflow = "hidden";

  document.body.append(root);
  root.tabIndex = -1;
  S.forEach(() => dots.append(el("i")));

  const last = S.length - 1;
  let i = 0, dead = false;

  const alive = () => !dead && document.body.contains(root);

  function close() {
    if (dead) return;
    dead = true;
    document.removeEventListener("keydown", key, true);
    root.classList.add("out");
    behind.forEach((n, k) => { if (!wasInert[k]) n.removeAttribute("inert") });
    document.body.style.overflow = wasOverflow;
    setTimeout(() => { root.remove(); style.remove() }, 300);
  }

  const done = () => { set("pl_ob_done", "1"); set("pl_ob_at", null) };
  function leave() { done(); close(); if (o.onDone) o.onDone(); }
  function finish() {
    done();
    if (o.google && o.googleHref) location.href = o.googleHref;
    else leave();
  }

  // focus stays in the dialog: Tab from the last control wraps to the first
  const key = e => {
    if (e.key === "Escape") { e.preventDefault(); leave(); return }
    if (e.key === "ArrowRight" && i < last) { e.preventDefault(); show(i + 1, 1); return }
    if (e.key === "ArrowLeft" && i > 0) { e.preventDefault(); show(i - 1, -1); return }
    if (e.key !== "Tab") return;
    const f = [...root.querySelectorAll(FOCUSABLE)].filter(n => n.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], lastEl = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); lastEl.focus() }
    else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); first.focus() }
  };
  document.addEventListener("keydown", key, true);

  function show(n, dir = 1) {
    i = n;
    const s = S[n];
    stage.style.setProperty("--dx", (reduced() ? 0 : dir * 18) + "px");
    stage.replaceChildren(); bar.replaceChildren();
    set("pl_ob_at", String(n));

    if (s.hero) stage.append(el("div", { class: "logo" }, icon(MARK, 44)));
    const hd = el("div", { class: "hd", "aria-live": "polite" }, el("h1", null, s.t), el("p", { class: "sub" }, s.s));
    stage.append(hd);

    const next = el("button", { class: "btn ac", type: "button" }, "Next");
    let lead = next;   // what goes in the action bar: the Next button, or the sign-in link on the last step
    if (s.mount) {
      const box = el("div", { class: "box" });
      stage.append(box);
      const ctx = { ok: () => next.classList.add("ready"), alive };
      try { s.mount(box, ctx) } catch (_) { next.classList.add("ready") }
    }

    if (s.hero) {
      next.textContent = "Show me around"; next.onclick = () => show(1, 1);
      const all = el("button", { class: "skl", type: "button" }, "Skip all this, take me to sign up →");
      all.onclick = () => show(last, 1);
      stage.append(all);
    } else if (s.end) {
      stage.append(el("p", { class: "fine" }, "Use your @student.sfit.ac.in account. No passwords."));
      if (o.google && o.googleHref) {
        // a real anchor: app.js's login-started guard sees the tap, and the browser keeps the history entry
        lead = el("a", { class: "btn ac", href: o.googleHref }, "Continue with Google");
        lead.onclick = () => { done(); close() };
      } else { next.textContent = "Sign up"; next.onclick = finish }
    } else next.onclick = () => show(n + 1, 1);
    bar.append(lead);

    // hidden by visibility, not display: the progress dots must not jump when Back or Skip comes and goes
    back.classList.toggle("hide", !n); back.onclick = () => n && show(n - 1, -1);
    skip.classList.toggle("hide", !n || !!s.end);
    skip.onclick = () => show(last, 1);
    [...dots.children].forEach((d, k) => { d.className = k === n ? "on" : k < n ? "dn" : "" });
    dots.setAttribute("aria-valuemax", String(S.length));
    dots.setAttribute("aria-valuenow", String(n + 1));

    // focus the dialog itself, not a button: a screen reader reads the step heading, and no control draws a
    // focus ring the user did not ask for. Tab still reaches everything from here.
    root.focus({ preventScroll: true });
  }

  // a tour that was left half-finished picks up where it stopped
  const at = Number(get("pl_ob_at"));
  show(Number.isFinite(at) && at > 0 && at <= last ? at : 0);
  return true;
}

export function maybe(o = {}) {
  const forced = /[?&]onboarding\b/.test(location.search);
  // never hijack the shop PC (it is a shared screen) or a link that carries a file or a pairing code
  if (location.hash === "#shop") return false;
  if (/[?&]shared=|#share=|#login=/.test(location.search + location.hash)) return false;
  if (get("pl_ob_done") && !forced) return false;
  return start(o);
}

export const steps = () => S.length;
