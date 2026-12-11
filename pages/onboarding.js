/* PrintLoop onboarding — the story (5.30).
   ---------------------------------------------------------------------------------------------
   One lazily imported ES module. app.js imports it only when there is no session, so a phone that has
   already signed in never downloads it; `?onboarding` runs it again on demand.

   WHAT IT IS. Four short screens: the problem (one shop, a whole class walking to it), the fix (post, carry,
   pay), a door into the real app, and sign-in. No gestures to perform, nothing to read twice.

   THE HANDS-ON PART IS NOT HERE. "Start the walkthrough" opens the real app in demo mode (`?demo&coach`) and
   coach.js points a guiding hand at the real buttons. The first tour (5.26) was a mock-up of the app inside the
   app, and it had drifted from the facts: it showed the PHONE displaying the pairing code. The shop PC shows
   the code and the phone scans or types it. Moving the lesson onto the real screens removes that whole class
   of drift.

   MONEY. The price on screen comes from core.js (`sheets()`, `rate()`), so it can never differ from what the
   shop charges. Colours are app.css's tokens, including `data-theme="dark"`, `.amoled` and `.md`.

   ACCESSIBILITY. A real modal: `role="dialog"` + `aria-modal`, the page behind goes `inert`, focus is trapped and
   restored, Esc leaves, every step is announced through an aria-live heading, and arrow keys move between
   steps. prefers-reduced-motion stops the travel, not the feedback.                                  */

import { h, mk } from "./ui.js";
import { sheets, rate } from "./core.js";

const CSS = `
.plob{--ob-pop:var(--pop,cubic-bezier(.2,.8,.2,1));--ob-ease:var(--ease,cubic-bezier(.2,.8,.2,1));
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

/* ---- story: the queue, and the three beats ---- */
.plob .ob-q{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;padding:6px 4px}
.plob .ob-q i{width:26px;height:34px;border-radius:6px;background:var(--ob-chip);border:1px solid var(--ob-line);
  animation:obQ 1.8s var(--ob-ease) infinite both;animation-delay:calc(var(--k)*.09s)}
@keyframes obQ{0%,100%{translate:0 0;opacity:.55}50%{translate:6px 0;opacity:1}}
.plob .ob-big{font-size:34px;font-weight:800;letter-spacing:-.03em;text-align:center;line-height:1.05;font-variant-numeric:tabular-nums}
.plob .ob-n{flex:none;width:26px;height:26px;border-radius:9px;display:grid;place-items:center;font-size:13px;font-weight:750;
  background:color-mix(in srgb,var(--ob-ac) 14%,transparent);color:var(--ob-ac)}

/* ---- hero ---- */
.plob .logo{width:88px;height:88px;border-radius:26px;background:var(--ob-ac);color:var(--ob-on);
  display:grid;place-items:center;box-shadow:0 18px 40px -18px color-mix(in srgb,var(--ob-ac) 70%,transparent);
  animation:obFloat 3.4s var(--ob-ease) infinite!important}
.plob .logo svg{width:44px;height:44px}
@keyframes obFloat{50%{translate:0 -7px}}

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

/* the file tile is ui.js's own drawing, so the tour shows the icon the feed shows */
const tile = () => mk(h("div", { class: "ico" },
  h("svg", { width: 19, height: 19, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 1.7, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" },
    h("path", { d: "M7 3h6l5 5v13H7z M13 3v5h5 M10 12h6 M10 16h6" }))));

/* ---------- the story ----------
   Four screens and no gestures: the problem, the fix, and a door into the real app. The "hands-on" part is
   coach.js, which runs on the actual app in demo mode (?demo&coach), so the buttons it points at are the ones
   the person will tap tomorrow. */
const J = { pages: 4, copies: 1, two: false, colour: false };
const S = [
  { hero: 1, t: "PrintLoop", s: "Your class prints together." },

  {
    t: "One shop. A whole class walking to it.", s: "Everyone queues for a few pages. Everyone loses a break.",
    mount(box) {
      box.append(el("div", { class: "ob-q", "aria-hidden": "true" }, ...Array.from({ length: 18 }, (_, k) => { const n = el("i"); n.style.setProperty("--k", k); return n })),
        el("p", { class: "fine" }, "About 60 students. One xerox shop. 60 trips."));
    },
  },

  {
    t: "One person goes. Everyone else posts.", s: "Post, carry, pay. None of it is a trip.",
    mount(box) {
      const beat = (n, b, d) => el("div", { class: "ob-card pop" }, el("span", { class: "ob-n" }, n), el("div", null, el("b", null, b), el("small", null, d)));
      box.append(
        beat("1", "Post it", "Tap Add a print. The price shows before you post."),
        beat("2", "A classmate carries it", "They announce a xerox run and take the jobs."),
        beat("3", "Pay them back", `UPI or cash. ${sheets(J)} sheets of B&W is ${money(rate(J))} a sheet.`),
        el("p", { class: "fine" }, "PrintLoop never touches your money."));
    },
  },

  {
    go: 1, t: "Now try it for real", s: "A one-minute walk through the actual app, with a practice class. Fake classmates, nothing is saved.",
    mount(box) {
      box.append(...["Chat", "Add a print", "Run", "Shop", "Pay"].map((x, k) => el("div", { class: "ob-card" }, el("span", { class: "ob-n" }, String(k + 1)), el("b", null, x))));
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
    } else if (s.go) {
      // the hands-on part runs on the real app in demo mode; coach.js finishes the tour and hands back to sign-in
      next.textContent = "Start the walkthrough"; next.classList.add("ready");
      next.onclick = () => { set("pl_ob_at", null); location.href = location.pathname + "?demo&coach" };
      const all = el("button", { class: "skl", type: "button" }, "Skip, take me to sign up →");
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
