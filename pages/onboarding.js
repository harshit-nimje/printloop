/* PrintLoop onboarding — concept B, show the app.
   ---------------------------------------------------------------------------------------------
   One lazily imported ES module. app.js imports it only when there is no session, so a phone that has
   already signed in never downloads it; `?onboarding` runs it again on demand.

   WHAT IT IS. Four short screens that explain by showing static copies of the real UI: a feed card with its
   price, a runner ticking prints against the cap, the shop PC with its QR and six digits, then sign-in (Google,
   an email code, or the demo). No gestures to perform, nothing to read twice.

   THE HANDS-ON PART IS NOT HERE. "Start the walkthrough" opens the real app in demo mode (`?demo&coach`) and
   coach.js points a guiding hand at the real buttons. The first tour (5.26) was a mock-up of the app inside the
   app, and it had drifted from the facts: it showed the PHONE displaying the pairing code. The shop PC shows
   the code and the phone scans or types it. Moving the lesson onto the real screens removes that whole class
   of drift.

   MONEY. The prices on screen come from core.js (`sheets()`, `rate()`, `rateOf()`, `bill()`, `L.CAP`), so it can never differ from what the
   shop charges. Colours are app.css's tokens, including `data-theme="dark"`, `.amoled` and `.md`.

   ACCESSIBILITY. A real modal: `role="dialog"` + `aria-modal`, the page behind goes `inert`, focus is trapped and
   restored, Esc leaves, every step is announced through an aria-live heading, and arrow keys move between
   steps. prefers-reduced-motion stops the travel, not the feedback.                                  */

import { h, mk } from "./ui.js";
import { sheets, rate, rateOf, bill, money, L } from "./core.js";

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
.plob .ob-top{display:flex;align-items:center;justify-content:space-between;gap:8px;height:44px;width:100%;max-width:430px;margin:0 auto;flex:none}
.plob .ob-ib{border:0;background:none;color:var(--ob-mut);font:inherit;font-size:14px;font-weight:600;
  height:44px;padding:0 6px;cursor:pointer;border-radius:12px;min-width:56px;text-align:left}
.plob .ob-ib.sk{text-align:right}
.plob .gone{visibility:hidden}
.plob .dots{display:flex;gap:6px;align-items:center}
.plob .dots i{width:7px;height:7px;border-radius:9px;background:var(--ob-line);transition:width .4s var(--ob-pop),background .3s}
.plob .dots i.on{width:22px;background:var(--ob-ac)}
.plob .dots i.dn{background:var(--ob-ac);opacity:.4}

/* ---- stage: heading on top, the picture in the middle ---- */
.plob .stage{flex:1;display:flex;flex-direction:column;width:100%;max-width:430px;margin:0 auto;min-height:0;
  overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;padding-top:10px}
.plob .stage>*{animation:obIn .4s var(--ob-pop) both}
@keyframes obIn{from{opacity:0;translate:var(--dx,18px) 0;scale:.99}}
.plob h1{font-size:30px;line-height:1.1;letter-spacing:-.03em;margin:0 0 6px;font-weight:700}
.plob .sub{color:var(--ob-mut);margin:0 0 18px;font-size:15.5px}
.plob .fine{color:var(--ob-mut);font-size:13px;margin:0}
.plob .ob-mid{flex:1;display:flex;flex-direction:column;justify-content:center;gap:12px;min-height:0}

/* ---- buttons ---- */
.plob .btn{border:0;border-radius:16px;min-height:52px;padding:0 20px;font:inherit;font-weight:650;cursor:pointer;
  background:var(--ink,#14171C);color:var(--bg,#F5F6F8);text-align:center;text-decoration:none;width:100%;
  display:flex;align-items:center;justify-content:center;gap:8px;transition:scale .15s var(--ob-pop),opacity .2s}
.plob .btn:active{scale:.97}
.plob .btn.ac{background:var(--ob-ac);color:var(--ob-on)}
.plob .btn.gh{background:transparent;color:var(--ink,#14171C);border:1px solid var(--ob-line)}
.plob .ob-lnk{border:0;background:none;color:var(--ob-mut);font:inherit;font-size:14.5px;font-weight:600;min-height:44px;width:100%;
  cursor:pointer;text-decoration:underline;text-underline-offset:3px;text-decoration-color:var(--ob-line)}
.plob .ob-bar{display:flex;flex-direction:column;gap:8px;width:100%;max-width:430px;margin:0 auto;flex:none}
.plob .ob-gg{width:20px;height:20px;border-radius:50%;background:#fff;color:#4285F4;font-weight:800;font-size:13px;display:grid;place-items:center;flex:none}

/* ---- the app, drawn small: a feed card, the run page, the shop PC ---- */
.plob .ob-card{background:var(--ob-card);border:1px solid var(--ob-line);border-radius:20px;padding:14px;display:flex;flex-direction:column;gap:10px}
.plob .ob-card.hl{border-color:var(--ob-ac);box-shadow:0 0 0 3px color-mix(in srgb,var(--ob-ac) 18%,transparent)}
.plob .ob-jr{display:flex;gap:12px;align-items:center;min-width:0}
.plob .ob-jr>div{min-width:0}
.plob .ob-jr b{display:block;font-weight:650;letter-spacing:-.01em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.plob .ob-jr small{display:block;color:var(--ob-mut);font-size:13px}
.plob .ob-ico{width:40px;height:40px;border-radius:12px;display:grid;place-items:center;flex:none;
  background:color-mix(in srgb,var(--ob-ac) 14%,transparent);color:var(--ob-ac)}
.plob .ob-price{margin-left:auto;font-weight:750;font-variant-numeric:tabular-nums;white-space:nowrap}
.plob .ob-chip{display:inline-flex;align-items:center;gap:6px;border-radius:99px;background:var(--ob-chip);padding:5px 11px;
  font-size:12.5px;font-weight:650;color:var(--ob-mut);white-space:nowrap}
.plob .ob-chip.ok{background:var(--dbg,color-mix(in srgb,var(--done,#15703F) 16%,transparent));color:var(--done,#15703F)}
.plob .ob-arrow{display:flex;align-items:center;justify-content:center;gap:8px;color:var(--ob-mut);font-size:13px;font-weight:600}
.plob .ob-ck{width:24px;height:24px;border-radius:8px;border:2px solid var(--ob-line);flex:none;display:grid;place-items:center;color:transparent}
.plob .ob-ck.on{background:var(--ob-ac);border-color:var(--ob-ac);color:var(--ob-on)}
.plob .ob-pick{flex-direction:row;align-items:center;gap:12px;padding:12px}
.plob .ob-meter{height:8px;border-radius:9px;background:var(--ob-chip);overflow:hidden}
.plob .ob-meter i{display:block;height:100%;border-radius:9px;background:var(--ob-ac)}
.plob .ob-cap{display:flex;justify-content:space-between;gap:10px;font-size:13.5px;color:var(--ob-mut)}
.plob .ob-cap b{color:var(--ink,#14171C);font-variant-numeric:tabular-nums}
.plob .ob-pc{background:#14171C;border:1px solid #2B2F37;border-radius:16px;padding:10px 10px 0;color:#fff}
.plob .ob-pc .ob-scrn{background:#F5F6F8;color:#14171C;border-radius:8px 8px 0 0;padding:12px;display:flex;gap:14px;align-items:center}
.plob .ob-pc .ob-scrn svg{flex:none}
.plob .ob-pc .ob-lbl{font-size:12.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#5B6270}
.plob .ob-digits{font-size:28px;font-weight:750;letter-spacing:.12em;font-variant-numeric:tabular-nums;line-height:1;margin-top:6px}
.plob .ob-pcbase{height:10px;background:#2B2F37;border-radius:0 0 8px 8px;margin:0 -10px}

/* ---- reduced motion: the feedback stays, the travel goes ---- */
@media (prefers-reduced-motion:reduce){
  .plob,.plob *{animation-duration:.01ms!important;animation-iteration-count:1!important;
    transition-duration:.01ms!important;scroll-behavior:auto!important}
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
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const get = k => { try { return localStorage.getItem(k) } catch (_) { return null } };
const set = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v) } catch (_) { } };

/* ---------- the story ----------
   Four screens and no gestures. Each draws the real UI as a static copy (never a live component), and every
   number on it is computed by core.js from an example job. The hands-on part is coach.js, which runs on the
   actual app in demo mode (?demo&coach). */
const svg = (w, d, sw = 1.7) => `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  file: svg(20, '<path d="M7 3h6l5 5v13H7z M13 3v5h5 M10 12h6 M10 16h6"/>'),
  tick: svg(14, '<path d="M5 12.5l4.5 4.5L19 7"/>', 3.2),
  down: svg(18, '<path d="M12 4v15M6 13l6 6 6-6"/>', 2),
};
// a drawn pattern, not a scannable code: seeded so it never changes between renders
function qr(n, px) {
  let s = 7, d = "";
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let on;
    if ((x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7)) {
      const lx = x >= n - 7 ? x - (n - 7) : x, ly = y >= n - 7 ? y - (n - 7) : y;
      on = Math.max(Math.abs(lx - 3), Math.abs(ly - 3)) !== 2;
    } else on = r() > .52;
    if (on) d += `M${x} ${y}h1v1h-1z`;
  }
  return `<svg width="${px}" height="${px}" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="QR code on the shop PC"><path d="${d}" fill="currentColor"/></svg>`;
}

// Example jobs, priced by core.js. bill(j, owner).total is what the owner owes the runner: sheets x rate x copies.
const job = o => ({ owner: "me", runner: null, wants: {}, copies: 1, size: "A4", colour: false, two: false, pages: 1, ...o });
const cost = j => bill(j, "me").total;
const EX = job({ pages: 10, two: true });                       // two pages a sheet: 5 sheets
const PICKS = [
  [job({ pages: 10, two: true }), "DSP Unit 3 notes.pdf", "Aditi", 1],
  [job({ pages: 5 }), "Lab record, exp 4.pdf", "Kabir", 1],
  [job({ pages: 4, colour: true }), "Circuit diagrams.pdf", "Meera", 0],
];
const sh = j => `${sheets(j)} ${sheets(j) === 1 ? "sheet" : "sheets"}`;
const CAP = L.CAP;

const gmark = () => { const n = el("span", { class: "ob-gg", "aria-hidden": "true" }); n.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24"><path fill="#4285F4" d="M23 12.3c0-.8-.1-1.5-.2-2.2H12v4.2h6.2a5.3 5.3 0 0 1-2.3 3.5v2.9h3.7c2.2-2 3.4-5 3.4-8.4z"/><path fill="#34A853" d="M12 23.5c3.1 0 5.7-1 7.6-2.8l-3.7-2.9c-1 .7-2.3 1.1-3.9 1.1-3 0-5.5-2-6.4-4.7H1.8v3C3.7 21 7.6 23.5 12 23.5z"/><path fill="#FBBC05" d="M5.6 14.2a6.9 6.9 0 0 1 0-4.4v-3H1.8a11.5 11.5 0 0 0 0 10.4z"/><path fill="#EA4335" d="M12 5.1c1.7 0 3.2.6 4.4 1.7l3.3-3.3A11.4 11.4 0 0 0 12 .5C7.6.5 3.7 3 1.8 6.8l3.8 3c.9-2.7 3.4-4.7 6.4-4.7z"/></svg>'; return n };

const S = [
  {
    t: "Post the print. See the price.", s: "Pick a file, say when you need it. That is the whole job.",
    body: () => `
      <div class="ob-card hl"><div class="ob-jr"><div class="ob-ico">${I.file}</div><div><b>DSP Unit 3 notes.pdf</b><small>${EX.pages} pages, two-sided, ${EX.copies} copy</small></div></div>
        <div class="ob-jr" style="gap:8px"><span class="ob-chip">B&amp;W</span><span class="ob-chip">Need by 4:30 pm</span><span class="ob-price">${money(cost(EX))}</span></div></div>
      <div class="ob-arrow">${sh(EX)} &times; ${money(rateOf(EX))} a sheet</div>
      <p class="fine" style="text-align:center">B&amp;W is ${money(L.RB)} a sheet one-sided and ${money(L.RB2)} two-sided (two pages a sheet). Each extra copy costs the same again.</p>`,
  },
  {
    t: "A classmate carries it.", s: "Going to the shop? Tick the prints you will take.",
    body: () => {
      const on = PICKS.filter(p => p[3]), tot = on.reduce((a, p) => a + cost(p[0]), 0);
      return PICKS.map(([j, f, who, k]) => `
        <div class="ob-card ob-pick"><span class="ob-ck ${k ?"on" : ""}">${I.tick}</span><div class="ob-jr" style="flex:1"><div><b>${f}</b><small>${who}, ${j.colour ? "colour, " : ""}${sh(j)}</small></div></div><span class="ob-price" style="font-size:15px">${money(cost(j))}</span></div>`).join("") + `
        <div class="ob-meter" role="img" aria-label="${money(tot)} of ${money(CAP)}"><i style="width:${Math.min(100, tot / CAP * 100)}%"></i></div>
        <div class="ob-cap"><span>Carrying ${on.length} prints: <b>${money(tot)}</b></span><span>Cap <b>${money(CAP)}</b> per run</span></div>`;
    },
  },
  {
    t: "The shop PC takes the files.", s: "No pendrive, no mail to yourself.",
    body: () => `
      <div class="ob-pc"><div class="ob-scrn">${qr(21, 104)}<div><div class="ob-lbl">Shop PC</div><div class="ob-digits">482 173</div><div style="font-size:12.5px;color:#5B6270;margin-top:6px">Scan or type</div></div></div><div class="ob-pcbase"></div></div>
      <div class="ob-arrow">${I.down} The runner&rsquo;s phone scans it, or types the six digits</div>
      <div class="ob-card"><div class="ob-jr"><span class="ob-chip ok">${I.tick} Sent</span><div><b>${PICKS.filter(p => p[3]).length} prints</b><small>Pay the runner by UPI or cash. PrintLoop never holds the money.</small></div></div></div>`,
  },
  {
    end: 1, t: "Your class is already printing.", s: "Sign in to see the feed. Or look around a demo first.",
    body: () => {
      const f = (j, name, who, state, cls) => `
        <div class="ob-card"><div class="ob-jr"><div class="ob-ico">${I.file}</div><div><b>${name}</b><small>${who}, ${sh(j)}</small></div><span class="ob-price">${money(cost(j))}</span></div>
          <div><span class="ob-chip ${cls}">${state}</span></div></div>`;
      return f(job({ pages: 8 }), "Maths 3 tutorial.pdf", "Riya", "Waiting for a runner", "") +
        f(job({ pages: 6, two: true }), "Lab record, exp 5.pdf", "Kabir", "Taken by Aditi", "") +
        f(job({ pages: 12 }), "Viva questions.pdf", "Meera", `${I.tick} Paid`, "ok");
    },
  },
];


/* ---------- the shell ---------- */
const FOCUSABLE = 'button:not([disabled]),a[href],input,select,textarea,[tabindex]:not([tabindex="-1"])';

export function start(o = {}) {
  if (document.querySelector(".plob")) return false;

  const style = el("style"); style.textContent = CSS; document.head.append(style);

  const dots = el("div", { class: "dots", role: "progressbar", "aria-label": "Tour progress", "aria-valuemin": "1" });
  const back = el("button", { class: "ob-ib bk gone", type: "button" }, "‹ Back");
  const skip = el("button", { class: "ob-ib sk", type: "button" }, "Skip");
  const stage = el("div", { class: "stage" });
  const bar = el("div", { class: "ob-bar" });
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
    const f = [...root.querySelectorAll(FOCUSABLE)].filter(n => n.offsetParent !== null && getComputedStyle(n).visibility !== "hidden");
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

    stage.append(el("div", { class: "ob-hd", "aria-live": "polite" }, el("h1", null, s.t), el("p", { class: "sub" }, s.s)));
    if (s.body) { const mid = el("div", { class: "ob-mid" }); mid.innerHTML = s.body(); stage.append(mid); }

    if (s.end) {
      const demo = el("button", { class: "btn gh", type: "button" }, "Try the demo first");
      // the hands-on part runs on the real app in demo mode; coach.js finishes the tour and hands back to sign-in
      demo.onclick = () => { set("pl_ob_at", null); location.href = location.pathname + "?demo&coach" };
      const mail = el("button", { class: "ob-lnk", type: "button" }, "Use an email code instead");
      // the email door is the sign-in screen's own form; onEmail opens it (a signed-in look-around just closes)
      mail.onclick = () => { done(); close(); (o.onEmail || o.onDone)?.() };
      stage.append(el("p", { class: "fine", style: "text-align:center" }, "Only @student.sfit.ac.in accounts. The email code is 6 digits. You stay signed in for 90 days."));
      if (o.google && o.googleHref) {
        // a real anchor: app.js's login-started guard sees the tap, and the browser keeps the history entry
        const g = el("a", { class: "btn ac", href: o.googleHref }, gmark(), "Continue with Google");
        g.onclick = () => { done(); close() };
        bar.append(g, mail, demo);
      } else {
        const go = el("button", { class: "btn ac", type: "button" }, "Sign in with an email code");
        go.onclick = finish;
        bar.append(go, demo);
      }
    } else {
      const next = el("button", { class: "btn ac", type: "button" }, "Next");
      next.onclick = () => show(n + 1, 1);
      bar.append(next);
    }

    // hidden by visibility, not display: the progress dots must not jump when Back or Skip comes and goes
    back.classList.toggle("gone", !n); back.onclick = () => n && show(n - 1, -1);
    skip.classList.toggle("gone", !!s.end);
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
  show(Number.isFinite(at) && at > 0 && at < last ? at : 0);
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
