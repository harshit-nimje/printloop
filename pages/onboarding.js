/* PrintLoop onboarding — the welcome film.
   Four panels you swipe; layers drift at different depths. Arrows move, Esc leaves.
   Lazily imported by app.js when there is no session; `?onboarding` runs it again. Prices come from core.js.
   prefers-reduced-motion gets no parallax. The hands-on tour stays in coach.js. */
import { h, mk, buzz } from "./ui.js";
const el = (tag, props, ...kids) => { const n = mk(h(tag, props)); n.append(...kids); return n };
import { sheets, rate, bill, money, L } from "./core.js";

const CSS = `
/* 7.28.1 — a typed custom property, so --p is a number the browser can resolve without re-parsing a string on
   every frame, and so the translate below is a plain transform change instead of a style recalculation. */
@property --p{syntax:'<number>';inherits:true;initial-value:0}
.plob{position:fixed;inset:0;z-index:900;overflow:hidden;background:#0a0e1c;color:#f4f6fb;font-family:"Instrument Sans",system-ui,sans-serif;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent;transition:opacity .35s}
.plob.out{opacity:0;pointer-events:none}
.plob *{box-sizing:border-box;margin:0;padding:0}
.plob :focus-visible{outline:2px solid #9db0ff;outline-offset:3px}
.plob .ob-track{position:absolute;inset:0;display:flex;overflow:auto hidden;scroll-snap-type:x mandatory;scrollbar-width:none;overscroll-behavior:contain}
.plob .ob-track::-webkit-scrollbar{display:none}
.plob .ob-sc{flex:0 0 100%;height:100%;scroll-snap-align:start;scroll-snap-stop:always;display:flex;flex-direction:column;align-items:center;overflow:hidden;padding:56px 0 calc(188px + env(safe-area-inset-bottom));--p:0}
.plob .ob-art{flex:1;min-height:0;width:320px;position:relative}
.plob .ob-art>div{position:absolute;left:0;top:50%;width:320px;height:360px;translate:0 -50%}
/* the layer that moves gets its own compositing layer, and only while it is the one on screen: promoting all
   twenty-four layers of all four panels would cost more memory than it saves, and an inert panel is not moving */
.plob .ob-sc:not([inert]) .ob-z{will-change:translate}
.plob .ob-sc:not([inert]) .ob-tx{will-change:translate,opacity}
.plob .ob-z{position:absolute;translate:calc(var(--p) * var(--z) * 1px) 0}
.plob .ob-glow{width:380px;height:380px;left:-30px;top:-10px;border-radius:50%;background:radial-gradient(closest-side,#3a5bffaa,#3a5bff22 60%,transparent)}
.plob .ob-paper{width:184px;height:244px;left:68px;top:56px;border-radius:14px;background:linear-gradient(160deg,#fff,#e6e9f3);color:#111630;box-shadow:0 2px 2px #0003,0 30px 60px -12px #000a;padding:22px}
.plob .ob-paper b{display:block;font-size:16px;margin-bottom:16px}
.plob .ob-paper i{display:block;height:5px;border-radius:5px;background:#c9cfe0;margin-bottom:11px}
/* 7.28.1 — no backdrop-filter. Two of these move every frame, and a moving blur is the most expensive thing a
   mid-range phone can be asked to do: it re-reads and re-blurs the backdrop per layer per frame, which is what
   made the film feel like 30fps. The fill is a smoked dark instead of a white wash: the blur used to average the
   dark background in, so a dark panel is what the eye was already seeing — and it keeps the white type legible
   where the card crosses the white paper, which a translucent white one does not (that was the first attempt, and
   "Rs 25" disappeared into the sheet behind it). */
.plob .ob-glass{border-radius:20px;background:linear-gradient(150deg,#0b1024d9,#0b1024b8);border:1px solid #ffffff2b;box-shadow:inset 0 1px #ffffff26,0 24px 50px -16px #000b;padding:16px 20px}
.plob .ob-big{display:block;font-size:34px;font-weight:700;letter-spacing:-.03em;font-variant-numeric:tabular-nums}
.plob small{display:block;white-space:nowrap;font-size:13px;color:#b9c1da}
.plob .ob-row{display:flex;align-items:center;gap:12px;padding:9px 0;border-top:1px solid #ffffff1a;font-size:15px}
.plob .ob-row span{margin-left:auto;font-variant-numeric:tabular-nums}
.plob .ob-av{width:30px;height:30px;border-radius:50%;background:linear-gradient(140deg,var(--g),#1c2450);display:grid;place-items:center;font-size:12px;font-weight:600;font-style:normal}
.plob .ob-screen{width:300px;height:200px;left:10px;top:30px;border-radius:18px;background:linear-gradient(160deg,#1b2342,#0d1124);border:1px solid #ffffff24;box-shadow:0 40px 70px -20px #000;text-align:center;padding-top:48px}
.plob .ob-screen .ob-big{font-size:48px;letter-spacing:.06em}
.plob .ob-bar{height:5px;border-radius:5px;background:linear-gradient(90deg,#8fa2ff 72%,#ffffff22 72%);margin-top:12px}
.plob .ob-pass{width:264px;height:176px;left:28px;top:90px;border-radius:22px;background:linear-gradient(135deg,#5d78ff,#2447f5 45%,#141d66);box-shadow:inset 0 1px #ffffff55,0 34px 60px -18px #2447f5aa;padding:22px;transform:perspective(700px) rotateY(calc(var(--p) * -28deg)) rotateX(7deg)}
.plob .ob-float{animation:ob-float 7s ease-in-out infinite alternate}
@keyframes ob-float{to{transform:translateY(-9px)}}
.plob .ob-tx{width:100%;max-width:400px;padding:0 28px;text-align:center;translate:calc(var(--p) * 60px) 0;opacity:calc(1 - var(--p) * var(--p) * 1.6)}
.plob h1{font-size:clamp(28px,8.4vw,34px);line-height:1.12;letter-spacing:-.03em;font-weight:600;text-wrap:balance}
.plob p{font-size:16px;line-height:1.5;color:#aab3cd;margin-top:10px;text-wrap:balance}
.plob .ob-top{position:absolute;z-index:2;top:env(safe-area-inset-top,0px);left:0;right:0;max-width:430px;margin:auto;display:flex;justify-content:space-between;align-items:center;padding:12px 24px;font-weight:600}
.plob .ob-foot{position:absolute;z-index:2;left:0;right:0;bottom:env(safe-area-inset-bottom,0px);max-width:400px;margin:auto;padding:0 28px 14px;height:176px;text-align:center}
.plob .ob-dots{display:flex;justify-content:center;gap:7px;margin-bottom:20px}
.plob .ob-dots i{width:7px;height:7px;border-radius:7px;background:#ffffff38;transition:width .35s,background .35s}
.plob .ob-dots i.on{width:26px;background:#fff}
.plob .ob-btn{display:block;width:100%;padding:16px;border:0;border-radius:16px;background:#f4f6fb;color:#0a0e1c;font:600 16px "Instrument Sans",sans-serif;text-decoration:none;cursor:pointer}
.plob .ob-lnk,.plob .ob-skip{border:0;background:none;color:#aab3cd;font:500 14px "Instrument Sans",sans-serif;cursor:pointer;padding:8px}
.plob .ob-lnk{display:block;margin:4px auto 0}
@media (max-height:700px){.plob .ob-art>div{scale:.7}.plob .ob-sc{padding-top:40px}}
@media (prefers-reduced-motion:reduce){.plob *{animation:none!important;transition:none!important}.plob .ob-z,.plob .ob-tx{translate:none;opacity:1}.plob .ob-pass{transform:none}}
`;

const get = k => { try { return localStorage.getItem(k) } catch (_) { return null } };
const set = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v) } catch (_) { } };

// example jobs, priced by core.js
const job = o => ({ owner: "me", runner: null, wants: {}, copies: 1, size: "A4", colour: false, two: false, pages: 1, ...o });
const EX = job({ pages: 10, two: true }), LAB = job({ pages: 5 });
const cost = j => bill(j, "me").total;
// each layer has a depth (--z): the further from 0, the faster it slides past
const z = (depth, inner, cls = "", style = "") => `<div class="ob-z ${cls ? "ob-" + cls : ""}" style="--z:${depth};${style}">${inner}</div>`;
const lines = [100, 84, 92, 64, 88, 72].map(w => `<i style="width:${w}%"></i>`).join("");
const who = (n, name, amt, g) => `<div class="ob-row"><em class="ob-av" style="--g:${g}">${n}</em>${name}<span>${amt}</span></div>`;

const S = [
  {
    h: "Skip the xerox queue", p: "Post your PDF to the class and see the price before anyone prints it.",
    art: () => z(40, "", "glow") + z(70, "", "paper", "rotate:-11deg;opacity:.35") + z(110, "", "paper", "rotate:8deg;opacity:.6")
      + z(170, `<b>Unit 3 notes</b>${lines}`, "paper")
      + z(300, `<div class="ob-float"><span class="ob-big">${money(cost(EX))}</span><small>${sheets(EX)} sheets, two-sided</small></div>`, "glass", "left:154px;top:248px"),
  },
  {
    h: "One trip, everyone’s prints", p: "A classmate carries the run. You pay them directly, by UPI or cash.",
    art: () => z(40, "", "glow") + z(90, "", "glass", "left:54px;top:34px;width:212px;height:280px;opacity:.5")
      + z(190, `<small style="padding-bottom:10px">Today’s run</small>${who("AD", "Aditi, runner", "", "#ff9a76")}${who("ME", "You", money(cost(EX)), "#7d93ff")}${who("KB", "Kabir", money(cost(LAB)), "#4fd1b5")}${who("RI", "Riya", money(cost(LAB)), "#d58cff")}`, "glass", "left:26px;top:64px;width:268px"),
  },
  {
    h: "Straight to the shop PC", p: "Your runner scans the code on the screen and the files go across. No pendrive.",
    art: () => z(40, "", "glow") + z(120, `<small>Code on the shop screen</small><span class="ob-big">482 173</span>`, "screen")
      + z(310, `<div class="ob-float">lab-record.pdf<div class="ob-bar"></div></div>`, "glass", "left:70px;top:204px;width:230px"),
  },
  { end: 1, h: "Your class is in the loop", p: "Sign in with your college account and join your division.",
    art: () => z(40, "", "glow") + z(110, `<small>B&amp;W, one side</small><span class="ob-big">${money(rate(LAB))}</span>`, "glass", "left:4px;top:26px")
      + z(150, `<small>Cap per run</small><span class="ob-big">${money(L.CAP)}</span>`, "glass", "right:0;top:248px")
      + z(230, `<b style="font-size:20px">PrintLoop</b><span class="ob-big" style="margin-top:50px;font-size:28px">TE EXTC B</span><small style="color:#dce2ff">Class pass</small>`, "pass"),
  },
];

export function start(o = {}) {
  if (document.querySelector(".plob")) return false;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const style = el("style"); style.textContent = CSS; document.head.append(style);
  const track = el("div", { class: "ob-track" });
  const panels = S.map(s => {
    const sc = el("section", { class: "ob-sc" });
    sc.innerHTML = `<div class="ob-art" aria-hidden="true"><div>${s.art()}</div></div><div class="ob-tx"><h1>${s.h}</h1><p>${s.p}</p></div>`;
    track.append(sc);
    return sc;
  });
  const skip = el("button", { class: "ob-skip", type: "button" }, "Skip");
  const dots = el("div", { class: "ob-dots", "aria-hidden": "true" }, ...S.map(() => el("i")));
  const next = el("button", { class: "ob-btn", type: "button" }, "Continue");
  const main = o.google && o.googleHref
    ? el("a", { class: "ob-btn", href: o.googleHref }, "Continue with college Google")
    : el("button", { class: "ob-btn", type: "button" }, "Sign in with an email code");
  const demo = el("button", { class: "ob-lnk", type: "button" }, "Try the demo first");
  const mail = el("button", { class: "ob-lnk", type: "button" }, "Use an email code instead");
  const foot = el("div", { class: "ob-foot" }, dots, next, main, demo, ...(o.google ? [mail] : []));
  const root = el("div", { class: "plob", role: "dialog", "aria-modal": "true", "aria-label": "Welcome to PrintLoop", tabindex: "-1" },
    track, el("div", { class: "ob-top" }, el("span", {}, "PrintLoop"), skip), foot);
  const behind = ["app", "boot"].map(id => document.getElementById(id)).filter(n => n && !n.hasAttribute("inert"));
  behind.forEach(n => n.setAttribute("inert", ""));
  const overflow = document.body.style.overflow;
  document.body.style.overflow = "hidden";
  document.body.append(root);

  const last = S.length - 1;
  let i = -1;
  const done = () => { set("pl_ob_done", "1"); set("pl_ob_at", null) };
  function close() {
    document.removeEventListener("keydown", key, true);
    window.removeEventListener("resize", onResize);
    if (raf) { cancelAnimationFrame(raf); raf = 0 }
    root.classList.add("out");
    behind.forEach(n => n.removeAttribute("inert"));
    document.body.style.overflow = overflow;
    setTimeout(() => { root.remove(); style.remove() }, 360);
  }
  const leave = fn => { buzz(25); done(); close(); fn?.() };
  // a real anchor for Google, so app.js's login-started guard sees the tap
  main.onclick = () => o.google && o.googleHref ? (done(), close()) : leave(o.onDone);
  demo.onclick = () => { set("pl_ob_at", null); location.href = location.pathname + "?demo&coach" };
  mail.onclick = () => leave(o.onEmail || o.onDone);

  // 7.28.1 — the parallax is one rAF loop now, not a write per panel per scroll event. Two things made the old one
  // feel like 30fps: `scroll` is delivered at the browser's own cadence (and on iOS it is throttled hard during
  // momentum, so the layers stepped instead of gliding), and all four panels got a custom-property write on every
  // event even when they were two screens away. This reads the position once per frame, moves only the panel under
  // the finger and its neighbour, and stops as soon as the track settles — so it is a display-rate glide while you
  // swipe, and nothing at all while you read.
  const lastP = new Array(panels.length).fill(NaN);
  function apply(x) {
    const n = Math.round(x);
    panels.forEach((s, k) => {
      const d = k - x, v = still ? 0 : Math.abs(d) > 1 ? (d < 0 ? -1 : 1) : Math.max(-1, Math.min(1, d));
      if (lastP[k] === v) return;   // same depth as last frame: no style write at all
      lastP[k] = v;
      s.style.setProperty("--p", v);
    });
    if (n === i) return;
    // a panel landing under the finger is the one moment a swipe wants a tick; the first paint is not
    if (i >= 0) buzz(15);
    i = n;
    [...dots.children].forEach((d, k) => d.classList.toggle("on", k === n));
    panels.forEach((s, k) => s.toggleAttribute("inert", k !== n));
    next.hidden = n === last; skip.hidden = n === last;
    main.hidden = demo.hidden = mail.hidden = n !== last;
    main.style.display = n === last ? "block" : "none"; next.style.display = n === last ? "none" : "block";
    demo.style.display = mail.style.display = n === last ? "block" : "none";
    set("pl_ob_at", String(n));
  }
  const pos = () => (track.clientWidth ? track.scrollLeft / track.clientWidth : 0);
  let raf = 0, seen = NaN;
  const frame = () => {
    raf = 0;
    const x = pos();
    apply(x);
    if (Math.abs(x - seen) > 0.0008) { seen = x; raf = requestAnimationFrame(frame) }   // still moving: another frame
  };
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame) };
  const onResize = () => { seen = NaN; kick() };   // a rotation changes clientWidth, so every depth changes with it
  const go = (n, jump) => track.scrollTo({ left: Math.max(0, Math.min(last, n)) * track.clientWidth, behavior: jump || still ? "instant" : "smooth" });

  const key = e => {
    if (e.key === "Escape") { e.preventDefault(); leave(o.onDone) }
    else if (e.key === "ArrowRight") { e.preventDefault(); go(i + 1) }
    else if (e.key === "ArrowLeft") { e.preventDefault(); go(i - 1) }
    else if (e.key === "Tab") {
      const f = [...root.querySelectorAll("button,a[href]")].filter(x => x.offsetParent);
      const edge = e.shiftKey ? f[0] : f[f.length - 1];
      if (f.length && (document.activeElement === edge || document.activeElement === root)) { e.preventDefault(); (e.shiftKey ? f[f.length - 1] : f[0]).focus() }
    }
  };
  document.addEventListener("keydown", key, true);
  track.addEventListener("scroll", kick, { passive: true });
  window.addEventListener("resize", onResize);
  next.onclick = () => go(i + 1);
  skip.onclick = () => go(last);

  const resume = Number(get("pl_ob_at"));
  go(resume > 0 && resume < last ? resume : 0, true);
  apply(pos());
  seen = pos();
  root.focus({ preventScroll: true });
  return true;
}

/* 7.28.0 — the film above is v4's. These two are the gate in front of it, carried over unchanged from 7.14.0:
   without them the welcome would replay on every cold open, cover the shop PC's own screen (a shared counter, not
   somebody's phone) and hijack a share or login link that already knows where it is going. */
export function maybe(o = {}) {
  const forced = /[?&]onboarding\b/.test(location.search);
  if (location.hash === "#shop" || location.hash === "#shoppc") return false;
  if (/[?&]shared=|#share=|#login=/.test(location.search + location.hash)) return false;
  if (get("pl_ob_done") && !forced) return false;
  return start(o);
}
export const steps = () => S.length;
