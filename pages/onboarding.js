/* PrintLoop onboarding — two halves (6.1).
   ---------------------------------------------------------------------------------------------
   PART 1 · THE STORY (before sign-in). Three screens, one idea each, no fake UI to learn: the queue,
   the pooling, and "your turn". It used to be eight screens of mock-ups that taught a product that
   did not look like the product; this is the pitch, and it ends by handing over to the real thing.

   PART 2 · THE GUIDED HAND (after sign-in). `coach()` spotlights the actual buttons — the dock, Add a
   print, Run, Shop, your avatar — with a callout that says what each one does and when to use it. The
   scrim is pointer-events:none, so the app underneath stays tappable: it is a hand on the shoulder,
   not a modal. A step whose anchor is missing is skipped, so a re-skin can never strand anyone.

   Both are one lazily imported module. app.js imports it only when there is no session (the story) or
   once after the first boot (the guide), so a phone that has seen both never downloads it again.

   Facts, not vibes: only @student.sfit.ac.in accounts, no passwords, money never touches PrintLoop, and
   the shop PC is paired by a six-digit code or the QR it shows. Everything the callouts say is what the
   button under them actually does.                                                        */

import { h, mk } from "./ui.js";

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

.plob .top{display:flex;align-items:center;justify-content:space-between;gap:8px;height:44px;width:100%;max-width:430px;margin:0 auto}
.plob .ib{border:0;background:none;color:var(--ob-mut);font:inherit;font-size:14px;font-weight:600;
  padding:10px 6px;cursor:pointer;border-radius:12px;min-width:56px;text-align:left}
.plob .ib.sk{text-align:right}
.plob .ib.hide{visibility:hidden}
.plob .dots{display:flex;gap:6px;align-items:center}
.plob .dots i{width:7px;height:7px;border-radius:9px;background:var(--ob-line);transition:width .4s var(--ob-pop),background .3s}
.plob .dots i.on{width:22px;background:var(--ob-ac)}
.plob .dots i.dn{background:var(--ob-ac);opacity:.35}

.plob .stage{flex:1;display:flex;flex-direction:column;justify-content:center;align-items:center;
  gap:20px;width:100%;max-width:430px;margin:0 auto;min-height:0;overflow-x:hidden;overflow-y:auto}
.plob .stage>*{animation:obIn .4s var(--ob-pop) both}
.plob .stage>*:nth-child(2){animation-delay:.05s}
.plob .stage>*:nth-child(3){animation-delay:.1s}
@keyframes obIn{from{opacity:0;translate:var(--dx,18px) 0;scale:.99}}
.plob .hd{text-align:center;max-width:100%}
.plob h1{font-size:29px;letter-spacing:-.03em;margin:0;line-height:1.12;font-weight:700}
.plob .sub{color:var(--ob-mut);margin:10px 0 0;font-size:15.5px;line-height:1.45}
.plob .fine{color:var(--ob-mut);font-size:13px;margin:0;text-align:center}
.plob .box{width:100%;background:var(--ob-card);border:1px solid var(--ob-line);border-radius:24px;
  padding:16px;box-shadow:0 14px 40px -24px rgba(20,23,28,.35);min-height:180px;
  display:flex;flex-direction:column;justify-content:center;gap:10px}
.plob .btn{border:0;border-radius:16px;padding:15px 20px;font:inherit;font-weight:650;cursor:pointer;
  background:var(--ink,#14171C);color:var(--bg,#F5F6F8);text-align:center;text-decoration:none;
  display:flex;align-items:center;justify-content:center;gap:8px;transition:scale .2s var(--ob-pop),background .2s}
.plob .btn:active{scale:.96}
.plob .btn.ac{background:var(--ob-ac);color:var(--ob-on)}
.plob .bar{display:flex;gap:10px;width:100%;max-width:430px;margin:0 auto}
.plob .bar .btn{flex:1}

/* ---- the three story pictures: chat noise, then the three-step shape of the fix ---- */
.plob .chat{display:flex;flex-direction:column;gap:8px}
.plob .bub{max-width:82%;padding:9px 13px;border-radius:15px 15px 15px 5px;background:var(--ob-chip);
  font-size:13.5px;line-height:1.35;color:var(--ink,#14171C);animation:obPop .4s var(--ob-pop) both}
.plob .bub.me{align-self:flex-end;border-radius:15px 15px 5px 15px;background:color-mix(in srgb,var(--ob-ac) 16%,var(--ob-chip))}
.plob .bub small{display:block;color:var(--ob-mut);font-size:11px;margin-top:3px}
@keyframes obPop{from{opacity:0;scale:.94;translate:0 8px}}
.plob .flow{display:flex;align-items:center;justify-content:space-between;gap:6px}
.plob .step{flex:1;display:flex;flex-direction:column;align-items:center;gap:7px;text-align:center;font-size:11.5px;font-weight:600;color:var(--ob-mut)}
.plob .step b{width:34px;height:34px;border-radius:11px;background:var(--ob-chip);color:var(--ob-ac);
  display:grid;place-items:center;font-size:15px}
.plob .step em{font-style:normal;color:var(--ink,#14171C);font-size:12px}
.plob .arw{color:var(--ob-line);flex:none}

/* ---- the guided hand: a spotlight on a real button, and a callout that is not a modal ---- */
.plcoach{position:fixed;inset:0;z-index:880;pointer-events:none;
  font:500 15px/1.4 "Instrument Sans",system-ui,-apple-system,"Segoe UI",sans-serif}
.plspot{position:absolute;border-radius:16px;pointer-events:none;
  box-shadow:0 0 0 9999px rgba(8,10,14,.62),inset 0 0 0 2px color-mix(in srgb,var(--accent) 70%,transparent);
  transition:left .3s var(--ease),top .3s var(--ease),width .3s var(--ease),height .3s var(--ease)}
.plsay{position:absolute;pointer-events:auto;max-width:min(330px,calc(100vw - 28px));
  background:var(--surface);color:var(--ink);border:1px solid var(--line);border-radius:18px;
  padding:14px 16px 12px;box-shadow:0 20px 44px -20px rgba(0,0,0,.55);
  animation:obPop .3s var(--pop,cubic-bezier(.2,.8,.2,1)) both}
.plsay h3{margin:0 0 4px;font-size:16.5px;font-weight:700;letter-spacing:-.01em}
.plsay p{margin:0;font-size:13.5px;line-height:1.45;color:var(--muted)}
.plsay .r{display:flex;align-items:center;gap:8px;margin-top:12px}
.plsay .n{font-size:12px;color:var(--muted);margin-right:auto;font-variant-numeric:tabular-nums}
.plsay button{border:0;border-radius:11px;font:inherit;font-size:13.5px;font-weight:650;padding:9px 14px;cursor:pointer}
.plsay .go{background:var(--accent);color:var(--on)}
.plsay .sk{background:none;color:var(--muted);padding:9px 6px}
.plcoach.out{opacity:0;transition:opacity .2s}

@media (prefers-reduced-motion:reduce){
  .plob,.plob *,.plcoach,.plcoach *{animation-duration:.01ms!important;animation-iteration-count:1!important;
    transition-duration:.01ms!important}
}
`;

/* ---------- tiny helpers ---------- */
const el = (tag, props, ...kids) => {
  const n = mk(h(tag, props));
  for (const k of kids.flat(9)) {
    if (k == null || k === false || k === "") continue;
    n.append(k.nodeType ? k : mk(k));
  }
  return n;
};
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const vib = n => { try { navigator.vibrate?.(n) } catch (_) { } };
const get = k => { try { return localStorage.getItem(k) } catch (_) { return null } };
const set = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v) } catch (_) { } };
const money = n => "Rs " + n;

const icon = (paths, w = 20) => {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("width", w); s.setAttribute("height", w); s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("fill", "none"); s.setAttribute("stroke", "currentColor"); s.setAttribute("stroke-width", "1.7");
  s.setAttribute("stroke-linecap", "round"); s.setAttribute("stroke-linejoin", "round"); s.setAttribute("aria-hidden", "true");
  s.innerHTML = paths; return s;
};
const MARK = '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/><path d="M9.6 12.2h5.8M9.6 15.6h5.8"/>';

/* ================================================================================================
   PART 1 · THE STORY — three screens, before sign-in
   ================================================================================================ */
const S = [
  {
    t: "One xerox. Thirty of you.",
    s: "Every print in the class goes through the same shop, the same queue, and the same group chat. So someone is always asking who is going, and someone is always waiting.",
    pic(box) {
      const chat = el("div", { class: "chat" });
      const lines = [
        ["who's going to the xerox?", "Aarav · 9:14", ""],
        ["me, at 11", "Aarav · 9:15", "me"],
        ["mine has 40 pages, is that ok", "Neha · 9:16", ""],
        ["whose print is this??", "Rohan · 9:31", ""],
        ["did anyone pay me", "Aarav · 10:02", "me"],
      ];
      lines.forEach(([t, who, cls], i) => {
        const b = el("div", { class: "bub" + (cls ? " " + cls : "") }, t, el("small", null, who));
        b.style.animationDelay = i * 60 + "ms";
        chat.append(b);
      });
      box.append(chat);
    },
  },
  {
    t: "So we pooled it.",
    s: "Post the file. Whoever is already walking to the xerox carries it. Everyone pays them directly — UPI or cash. PrintLoop never touches the money.",
    pic(box) {
      const step = (n, title, sub) => el("div", { class: "step" }, el("b", null, n), el("em", null, title), el("span", null, sub));
      const arw = el("span", { class: "arw" }, icon('<path d="M9 6l6 6-6 6"/>', 16));
      box.append(el("div", { class: "flow" },
        step("1", "Post", "a file"),
        arw,
        step("2", "Carried", "by a classmate"),
        arw,
        step("3", "Paid", "straight to them")));
    },
  },
  { end: 1, t: "Your turn.", s: "Sign in with your college account — no passwords. Then I will point at the real buttons, one at a time." },
];

export function start(o = {}) {
  if (document.querySelector(".plob")) return false;

  const style = el("style"); style.textContent = CSS; document.head.append(style);
  const dots = el("div", { class: "dots", role: "progressbar", "aria-label": "Tour progress", "aria-valuemin": "1" });
  const back = el("button", { class: "ib bk hide", type: "button" }, "\u2039 Back");
  const skip = el("button", { class: "ib sk", type: "button" }, "Skip");
  const stage = el("div", { class: "stage" });
  const bar = el("div", { class: "bar" });
  const root = el("div", { class: "plob", role: "dialog", "aria-modal": "true", "aria-label": "PrintLoop tour" },
    el("div", { class: "top" }, back, dots, skip), stage, bar);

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

  const key = e => {
    if (e.key === "Escape") { e.preventDefault(); leave(); return }
    if (e.key === "ArrowRight" && i < last) { e.preventDefault(); show(i + 1, 1); return }
    if (e.key === "ArrowLeft" && i > 0) { e.preventDefault(); show(i - 1, -1); return }
    if (e.key !== "Tab") return;
    const f = [...root.querySelectorAll("button:not([disabled]),a[href]")].filter(n => n.getClientRects().length);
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
    // The last screen is the hand-off to sign-in, not a step. Persisting it meant a phone that
    // skipped — or that was closed on it — reopened the tour on that one screen, one button, every
    // single load, and never got back to the sign-in screen behind it.
    set("pl_ob_at", n === last ? null : String(n));

    const hd = el("div", { class: "hd", "aria-live": "polite" }, el("h1", null, s.t), el("p", { class: "sub" }, s.s));
    stage.append(hd);

    const next = el("button", { class: "btn ac", type: "button" }, "Next");
    let lead = next;

    if (s.pic) { const box = el("div", { class: "box" }); stage.append(box); try { s.pic(box) } catch (_) { } }

    if (s.end) {
      stage.append(el("p", { class: "fine" }, "Only @student.sfit.ac.in accounts. No passwords."));
      if (o.google && o.googleHref) {
        lead = el("a", { class: "btn ac", href: o.googleHref }, "Continue with Google");
        lead.onclick = () => { done(); close() };
      } else { next.textContent = "Sign in"; next.onclick = finish }
    } else {
      next.textContent = n === last - 1 ? "Show me the app" : "Next";
      next.onclick = () => show(n + 1, 1);
    }
    bar.append(lead);

    back.classList.toggle("hide", !n); back.onclick = () => n && show(n - 1, -1);
    skip.classList.toggle("hide", !!s.end);
    skip.onclick = () => leave();
    [...dots.children].forEach((d, k) => { d.className = k === n ? "on" : k < n ? "dn" : "" });
    dots.setAttribute("aria-valuemax", String(S.length));
    dots.setAttribute("aria-valuenow", String(n + 1));
    root.focus({ preventScroll: true });
  }

  const at = o.force ? 0 : Number(get("pl_ob_at"));
  show(Number.isFinite(at) && at > 0 && at < last ? at : 0);
  return true;
}

export function maybe(o = {}) {
  const forced = /[?&]onboarding\b/.test(location.search);
  if (location.hash === "#shop") return false;
  if (/[?&]shared=|#share=|#login=/.test(location.search + location.hash)) return false;
  if (get("pl_ob_done") && !forced) return false;
  return start(o);
}

/* ================================================================================================
   PART 2 · THE GUIDED HAND — the real app, one real button at a time
   ================================================================================================ */

/* Each step names a selector that exists in index.html or is built by app.js. If the anchor is missing (a
   re-skin, a screen that is not built yet, a job-less run), the step is skipped rather than pointing at
   nothing — the tour must never be able to strand someone on an empty screen. */
const G = [
  {
    sel: "#feed", page: "chat",
    t: "This is your class feed",
    s: "Every print anyone posts lands here, newest deadline first. Nothing is private unless its owner says so.",
    place: "in",
  },
  {
    sel: ".dock .pill.main", page: "chat",
    t: "Posting takes one tap",
    s: "Add a print: pick the file, choose pages, copies, A4 or A3 and how soon you need it. The price is worked out for you.",
    place: "above",
  },
  {
    sel: ".dock .runpair", page: "chat",
    t: "Going to the xerox anyway?",
    s: "Say so here. Classmates attach their prints to your run, you carry them all in one trip, and everyone pays you directly.",
    place: "above",
  },
  {
    sel: '.nb[data-p="shop"]', page: null,   // the tab bar is on every screen
    t: "The shop sells paper",
    s: "Sheets, header pages, blank pages. Its PC shows a six-digit code — your phone types it or scans the QR, and the files land on the counter's screen.",
    place: "above",
  },
  {
    sel: "#hav", page: "chat",
    t: "This is you",
    s: "Your name, your UPI ID, your batch, and the switch for Liquid Glass. You can replay this tour from Profile whenever you like.",
    place: "below",
  },
];

export function coach(o = {}) {
  if (document.querySelector(".plcoach")) return false;
  if (!o.force && get("pl_coach")) return false;
  if (document.querySelector(".plob")) return false;   // never over the story

  const style = el("style"); style.textContent = CSS; document.head.append(style);
  const spot = el("div", { class: "plspot" });
  const say = el("div", { class: "plsay", role: "dialog", "aria-modal": "false", "aria-live": "polite" });
  const root = el("div", { class: "plcoach" }, spot, say);
  document.body.append(root);

  /* Anchors are resolved per step, not once at open. Resolving at open meant the tour was whatever
     happened to be on screen at that moment: opened from Profile, #feed, the dock and the avatar are
     all display:none, so four of the five steps were dropped and the tour ran as "1 of 1" pointing at
     the only thing left — the Shop tab. Each step now says which page it lives on, the tour walks
     there first, and waits for the anchor instead of discarding it. */
  const steps = G.map(s => ({ ...s, node: null }));
  let i = -1, dead = false;
  const appEl = document.getElementById("app");
  const startPage = (appEl && appEl.dataset.page) || "chat";

  function goPage(p) {
    if (!p) return;
    if (appEl && appEl.dataset.page === p) return;
    // Profile is not a tab: it opens from the avatar
    const b = document.querySelector('.nb[data-p="' + p + '"]') ||
      (p === "profile" ? document.querySelector('[data-act="me"]') : null);
    if (b) { try { b.click() } catch (_) { } }
  }

  function anchorOf(s) {
    const n = document.querySelector(s.sel);
    return n && n.getClientRects().length ? n : null;
  }

  function close(all = true) {
    if (dead) return;
    dead = true;
    removeEventListener("resize", place); removeEventListener("scroll", place, true);
    document.removeEventListener("keydown", key, true);
    if (all) set("pl_coach", "1");
    if (startPage) setTimeout(() => goPage(startPage), 0);   // the tour walked them off their page
    root.classList.add("out");
    setTimeout(() => { root.remove(); style.remove() }, 220);
  }

  function place() {
    const s = steps[i];
    if (!s || !s.node || dead) return;
    const r = s.node.getBoundingClientRect(), pad = 6;
    spot.style.left = (r.left - pad) + "px";
    spot.style.top = (r.top - pad) + "px";
    spot.style.width = (r.width + pad * 2) + "px";
    spot.style.height = (r.height + pad * 2) + "px";
    // the callout goes where there is room: below a top-half anchor, above a bottom-half one
    const below = s.place === "below" || (s.place === "in" && r.top < innerHeight / 2);
    say.style.left = Math.max(14, Math.min(innerWidth - 344, r.left - 6)) + "px";
    say.style.top = (below ? Math.min(r.bottom + 12, innerHeight - 170) : Math.max(12, r.top - 12 - say.offsetHeight)) + "px";
  }

  function show(n, tries) {
    i = n;
    if (n >= steps.length) return close();
    if (tries === undefined) tries = 14;
    const s = steps[n];
    goPage(s.page);
    const node = anchorOf(s);
    if (!node) {
      // a page switch is async and slides for 260ms: wait for the anchor rather than dropping the step
      if (tries > 0) return setTimeout(() => { if (!dead && i === n) show(n, tries - 1) }, 50);
      return show(n + 1, 14);
    }
    s.node = node;
    say.replaceChildren(
      el("h3", null, s.t),
      el("p", null, s.s),
      el("div", { class: "r" },
        el("span", { class: "n" }, `${n + 1} of ${steps.length}`),
        el("button", { class: "sk", type: "button", "data-x": "skip" }, "Skip"),
        el("button", { class: "go", type: "button", "data-x": "next" }, n === steps.length - 1 ? "Done" : "Next")));
    place();
    requestAnimationFrame(place);   // after the callout has a height to measure
    setTimeout(() => { if (!dead && i === n) { place(); requestAnimationFrame(place) } }, 340);
    vib(6);
  }

  say.addEventListener("click", e => {
    const b = e.target.closest("[data-x]");
    if (!b) return;
    if (b.dataset.x === "skip") return close();
    show(i + 1);
  });

  const key = e => {
    if (e.key === "Escape") { e.preventDefault(); close() }
    if (e.key === "Enter" || e.key === "ArrowRight") { e.preventDefault(); show(i + 1) }
  };
  document.addEventListener("keydown", key, true);
  addEventListener("resize", place);
  addEventListener("scroll", place, { capture: true, passive: true });

  if (!steps.length) { close(false); return false }
  show(0);
  return true;
}

export const steps = () => S.length;
export const guideSteps = () => G.length;
