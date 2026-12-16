/* PrintLoop onboarding — the welcome film.
   Four scenes that play by themselves: tap right or left to move, hold to pause, Space pauses, Esc leaves.
   Lazily imported by app.js when there is no session; `?onboarding` runs it again. Prices come from core.js.
   prefers-reduced-motion gets still frames and no auto-advance. The hands-on tour stays in coach.js. */
import { h, mk } from "./ui.js";
const el = (tag, props, ...kids) => { const n = mk(h(tag, props)); n.append(...kids); return n };
import { sheets, rate, bill, money, L } from "./core.js";

const CSS = `
@font-face{font-family:"PL Serif";src:url(fonts/instrument-serif-latin-400-normal.woff2) format("woff2");font-display:swap}
@font-face{font-family:"PL Serif";src:url(fonts/instrument-serif-latin-400-italic.woff2) format("woff2");font-style:italic;font-display:swap}
.plob{--e:cubic-bezier(.22,1,.36,1);--a:var(--accent,#2447F5);position:fixed;inset:0;z-index:900;overflow:hidden;background:var(--bg,#F5F6F8);color:var(--ink,#14171C);
  font-family:"Instrument Sans",system-ui,sans-serif;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent;transition:opacity .4s var(--e)}
html.amoled .plob{background:#000}
.plob.out{opacity:0;pointer-events:none}
.plob *{box-sizing:border-box;margin:0;padding:0}
.plob :focus-visible{outline:2px solid var(--a);outline-offset:3px}
.plob .ob-top{position:absolute;z-index:5;left:0;right:0;top:env(safe-area-inset-top,0px);max-width:430px;margin:auto;padding:14px 28px;display:grid;grid-template-columns:repeat(4,1fr);gap:4px 6px;align-items:center}
.plob .ob-mast{grid-column:1/4;font:italic 22px "PL Serif",serif}
.plob .ob-skip{justify-self:end;border:0;background:none;color:inherit;font:500 14px "Instrument Sans",sans-serif;padding:10px 0 10px 12px;cursor:pointer}
.plob .ob-seg{height:1px;background:color-mix(in srgb,currentColor 18%,transparent)}
.plob .ob-seg i{display:block;height:2px;background:currentColor;transform-origin:left;transform:scaleX(0)}
.plob .ob-seg.dn i{transform:none}
.plob .ob-seg.on i{animation:ob-fill 6.5s linear forwards}
.plob .ob-sc{position:absolute;inset:0;max-width:430px;margin:auto;display:flex;flex-direction:column;padding:90px 28px max(22px,env(safe-area-inset-bottom));animation:ob-in .7s var(--e) both}
.plob .ob-sc[inert]{animation:ob-out .35s ease forwards}
.plob .ob-art{flex:1;min-height:0;display:flex;align-items:center;justify-content:center}
.plob svg{width:100%;height:100%;max-height:370px;overflow:visible;fill:none;stroke:currentColor;stroke-width:1.25;stroke-linecap:round;stroke-linejoin:round}
.plob svg text{fill:currentColor;stroke:none;font-family:"PL Serif",Georgia,serif}
.plob svg .s{font:500 13px "Instrument Sans",sans-serif}
.plob h1{font:400 clamp(44px,14vw,60px)/.98 "PL Serif",Georgia,serif;letter-spacing:-.02em}
.plob h1 span{display:block;overflow:hidden;padding-bottom:.08em}
.plob h1 b{display:block;font-weight:400;animation:ob-line 1.1s .15s var(--e) both}
.plob h1 span+span b{font-style:italic;color:var(--a);animation-delay:.28s}
.plob .ob-tx p{font-size:16px;line-height:1.5;margin-top:14px;padding-top:14px;border-top:1px solid color-mix(in srgb,currentColor 18%,transparent);animation:ob-rise 1s .5s var(--e) both}
.plob .ob-btn{display:block;width:100%;margin-top:18px;padding:16px;border:0;border-radius:99px;background:var(--ink,#14171C);color:var(--bg,#F5F6F8);font:600 16px "Instrument Sans",sans-serif;text-align:center;text-decoration:none;cursor:pointer}
.plob .ob-lnk{display:block;margin:12px auto 0;border:0;background:none;color:inherit;font:500 14px "Instrument Sans",sans-serif;text-decoration:underline;text-underline-offset:4px;cursor:pointer}
.plob .d{stroke-dasharray:1;animation:ob-draw 1.4s var(--d,0s) var(--e) both}
.plob .r{animation:ob-rise 1s var(--d,0s) var(--e) both}
.plob .a{stroke:var(--a)}
.plob .sheet{fill:var(--surface,#fff)}
.plob .spin{transform-origin:170px 170px;animation:ob-spin 36s linear infinite}
.plob .go{offset-path:path("M62 292C40 190 300 230 275 118");animation:ob-go 2.8s var(--d) cubic-bezier(.5,0,.3,1) infinite both}
.plob.hold,.plob.hold *{animation-play-state:paused!important}
@keyframes ob-fill{to{transform:scaleX(1)}}
@keyframes ob-in{from{opacity:0}}
@keyframes ob-out{to{opacity:0;transform:translateY(-10px)}}
@keyframes ob-line{from{transform:translateY(108%)}}
@keyframes ob-rise{from{opacity:0;transform:translateY(16px)}}
@keyframes ob-draw{from{stroke-dashoffset:1;opacity:0}8%{opacity:1}}
@keyframes ob-spin{to{transform:rotate(360deg)}}
@keyframes ob-go{0%{offset-distance:0%;opacity:0}20%,75%{opacity:1}100%{offset-distance:100%;opacity:0}}
@media (max-height:700px){.plob h1{font-size:42px}.plob .ob-sc{padding-top:76px}}
@media (prefers-reduced-motion:reduce){.plob,.plob *{animation:none!important;transition:none!important}.plob .go{display:none}}
`;

const get = k => { try { return localStorage.getItem(k) } catch (_) { return null } };
const set = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v) } catch (_) { } };

// example jobs, priced by core.js
const job = o => ({ owner: "me", runner: null, wants: {}, copies: 1, size: "A4", colour: false, two: false, pages: 1, ...o });
const EX = job({ pages: 10, two: true }), LAB = job({ pages: 5 });
const cost = j => bill(j, "me").total;
// one drawing per scene: ink lines that draw themselves, set like a magazine spread
const art = x => `<svg viewBox="0 0 340 340" aria-hidden="true">${x}</svg>`;
const line = (d, delay, cls = "") => `<path class="d ${cls}" style="--d:${delay}s" pathLength="1" d="${d}"/>`;
const word = (x, y, size, text, delay, more = "") => `<g class="r" style="--d:${delay}s"><text x="${x}" y="${y}" font-size="${size}" ${more}>${text}</text></g>`;
const sheet = "M80 34H222L260 72V300H80Z";

const S = [
  {
    h: ["Skip the", "xerox queue."], p: "Post your PDF to the class and see the price before anyone prints it.",
    art: () => art(`<g class="r"><path class="sheet" transform="rotate(-7 170 170)" d="${sheet}"/></g><g class="r" style="--d:.12s"><path class="sheet" transform="rotate(4 170 170)" d="${sheet}"/></g><path class="sheet" d="${sheet}"/>
      ${line(sheet, .2)}${line("M222 34V72H260", .9)}
      ${word(102, 92, 30, "Unit 3 notes", .45)}
      ${[118, 134, 150, 166].map((y, k) => line(`M102 ${y}H${k === 3 ? 180 : 238}`, .7 + k * .12)).join("")}
      ${word(102, 248, 68, money(cost(EX)), 1.3)}
      ${word(104, 274, 13, `${sheets(EX)} sheets, two-sided`, 1.5, 'class="s"')}
      ${line("M96 236C84 190 230 180 244 214C258 254 150 274 108 258C90 250 90 232 112 216", 1.8, "a")}`),
  },
  {
    h: ["One goes.", "All get prints."], p: "A classmate carries the run. You pay them directly, by UPI or cash.",
    art: () => art(`<defs><path id="ob-ring" d="M170 34a136 136 0 1 1-.1 0"/></defs>
      <g class="spin"><text font-size="27" font-style="italic"><textPath href="#ob-ring" textLength="850">Aditi carries, Kabir collects, Meera pays, Riya relaxes, </textPath></text></g>
      ${line("M170 66a104 104 0 1 1-.1 0", .3)}
      ${word(170, 220, 164, "1", .6, 'text-anchor="middle"')}
      ${word(170, 250, 13, "trip to the shop", .9, 'text-anchor="middle" class="s"')}
      ${line("M132 263C155 256 190 256 211 261", 1.5, "a")}`),
  },
  {
    h: ["Straight to", "the shop PC."], p: "Your runner scans the code on the screen and the files go across. No pendrive.",
    art: () => art(`${line("M108 24H332V142H108Z", .1)}${line("M196 142L188 164H254L246 142", .6)}
      ${[..."482173"].map((n, k) => word(132 + k * 32 + (k > 2 ? 14 : 0), 102, 62, n, .7 + k * .11, 'text-anchor="middle"')).join("")}
      ${line("M22 224h62q8 0 8 8v92q0 8-8 8H22q-8 0-8-8v-92q0-8 8-8ZM42 320h22", .4)}
      <path d="M62 292C40 190 300 230 275 118" stroke-dasharray="1 9" opacity=".5"/>
      ${[0, .9, 1.8].map(d => `<path class="go sheet a" style="--d:${1 + d}s" d="M-9-12H4L10-6V12H-9Z"/>`).join("")}
      ${word(120, 300, 24, "six digits, one run", 1.6, 'font-style="italic"')}`),
  },
  { end: 1, h: ["Your class", "is in the loop."], p: "Sign in with your college account and join your division.",
    art: () => art(`${line("M20 30H320M20 36H320", 0)}${word(20, 76, 34, "Price list", .25, 'font-style="italic"')}
      ${[["Your notes", money(cost(EX))], ["Lab record", money(cost(LAB))], ["B&amp;W, one side", money(rate(LAB))], ["Cap per run", money(L.CAP)]].map(([a, b], k) =>
        `<g class="r" style="--d:${.45 + k * .16}s"><text x="20" y="${124 + k * 48}" font-size="24">${a}</text><text x="320" y="${124 + k * 48}" font-size="30" text-anchor="end">${b}</text><path opacity=".25" d="M20 ${140 + k * 48}H320"/></g>`).join("")}
      ${word(170, 324, 38, "Received", 1.5, 'text-anchor="middle" font-style="italic"')}
      ${line("M245 298C190 276 75 290 82 318C90 348 245 342 263 314C270 298 235 286 190 288", 1.9, "a")}`),
  },
];

export function start(o = {}) {
  if (document.querySelector(".plob")) return false;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const style = el("style"); style.textContent = CSS; document.head.append(style);
  const segs = S.map(() => el("span", { class: "ob-seg" }, el("i")));
  const skip = el("button", { class: "ob-skip", type: "button" }, "Skip");
  const top = el("div", { class: "ob-top" }, el("span", { class: "ob-mast" }, "PrintLoop"), skip, ...segs);
  const root = el("div", { class: "plob", role: "dialog", "aria-modal": "true", "aria-label": "Welcome to PrintLoop", tabindex: "-1" }, top);
  const behind = ["app", "boot"].map(id => document.getElementById(id)).filter(n => n && !n.hasAttribute("inert"));
  behind.forEach(n => n.setAttribute("inert", ""));
  const overflow = document.body.style.overflow;
  document.body.style.overflow = "hidden";
  document.body.append(root);

  const last = S.length - 1;
  let i = 0, down = 0;
  const done = () => { set("pl_ob_done", "1"); set("pl_ob_at", null) };
  function close() {
    document.removeEventListener("keydown", key, true);
    root.classList.add("out");
    behind.forEach(n => n.removeAttribute("inert"));
    document.body.style.overflow = overflow;
    setTimeout(() => { root.remove(); style.remove() }, 320);
  }
  const leave = fn => { done(); close(); fn?.() };

  function show(n) {
    if (n < 0 || n > last) return;
    i = n;
    const s = S[n], sc = el("div", { class: "ob-sc" });
    sc.innerHTML = `<div class="ob-art">${s.art()}</div><div class="ob-tx" aria-live="polite"><h1>${s.h.map(t => `<span><b>${t}</b></span>`).join(" ")}</h1><p>${s.p}</p></div>`;
    if (s.end) {
      const tx = sc.lastChild;
      const main = o.google && o.googleHref
        ? el("a", { class: "ob-btn", href: o.googleHref }, "Continue with college Google")
        : el("button", { class: "ob-btn", type: "button" }, "Sign in with an email code");
      // a real anchor for Google, so app.js's login-started guard sees the tap
      main.onclick = () => o.google && o.googleHref ? (done(), close()) : leave(o.onDone);
      const demo = el("button", { class: "ob-lnk", type: "button" }, "Try the demo first");
      demo.onclick = () => { set("pl_ob_at", null); location.href = location.pathname + "?demo&coach" };
      tx.append(main, demo);
      if (o.google) {
        const mail = el("button", { class: "ob-lnk", type: "button" }, "Use an email code instead");
        mail.onclick = () => leave(o.onEmail || o.onDone);
        tx.append(mail);
      }
    }
    const old = [...root.querySelectorAll(".ob-sc")];
    root.append(sc);
    setTimeout(() => old.forEach(x => x.remove()), still ? 0 : 400);
    old.forEach(x => x.setAttribute("inert", ""));
    skip.style.visibility = s.end ? "hidden" : "";
    segs.forEach((d, k) => { d.className = "ob-seg" + (k < n || (k === n && (still || s.end)) ? " dn" : k === n ? " on" : "") });
    set("pl_ob_at", String(n));
  }

  const key = e => {
    if (e.key === "Escape") { e.preventDefault(); leave(o.onDone) }
    else if (e.key === "ArrowRight") show(i + 1);
    else if (e.key === "ArrowLeft") show(i - 1);
    else if (e.key === " " && e.target === root) { e.preventDefault(); root.classList.toggle("hold") }
    else if (e.key === "Tab") {
      const f = [...root.querySelectorAll("button,a[href]")].filter(x => !x.closest("[inert]") && getComputedStyle(x).visibility !== "hidden");
      const edge = e.shiftKey ? f[0] : f[f.length - 1];
      if (f.length && (document.activeElement === edge || document.activeElement === root)) { e.preventDefault(); (e.shiftKey ? f[f.length - 1] : f[0]).focus() }
    }
  };
  document.addEventListener("keydown", key, true);
  root.addEventListener("animationend", e => { if (e.animationName === "ob-fill") show(i + 1) });
  root.onpointerdown = e => { if (!e.target.closest("button,a")) { down = Date.now(); root.classList.add("hold") } };
  root.onpointercancel = () => { down = 0; root.classList.remove("hold") };
  root.onpointerup = e => {
    root.classList.remove("hold");
    if (down && Date.now() - down < 250) show(i + (e.clientX < innerWidth / 3 ? -1 : 1));
    down = 0;
  };
  skip.onclick = () => show(last);

  const at = Number(get("pl_ob_at"));
  show(at > 0 && at < last ? at : 0);
  root.focus({ preventScroll: true });
  return true;
}

export function maybe(o = {}) {
  const forced = /[?&]onboarding\b/.test(location.search);
  // never hijack the shop PC (it is a shared screen) or a link that carries a file or a pairing code. 7.3.1 — the
  // shared screen is #shoppc; #shop is the desk, which is a page of its own and never reaches this file.
  if (location.hash === "#shop" || location.hash === "#shoppc") return false;
  if (/[?&]shared=|#share=|#login=/.test(location.search + location.hash)) return false;
  if (get("pl_ob_done") && !forced) return false;
  return start(o);
}

export const steps = () => S.length;
