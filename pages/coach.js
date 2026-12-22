/* PrintLoop coach — a guiding hand on the real app (5.30, and the app tour in 8.1.11).
   ---------------------------------------------------------------------------------------------
   One engine, two scripts:

     `?demo&coach`  the walk through a fake class (pages/demo.js has swapped the backend for data held in
                    memory), ending at sign-in.
     the app tour   Profile ▸ The tour, and once by itself after the welcome film. Same rings, same hand,
                    same card — pointed at a signed-in student's own screens instead of a practice class.

   HOW IT WORKS. Each step finds a real element by selector, rings it, and parks a hand under it. A step either
   waits for the real tap (`tap`: the ring lets the tap through) or is read-only (the ring catches stray taps so a
   sheet does not open under the card) and moves on with Next. A step whose element is not on screen is skipped
   rather than pointing at nothing, so a changed layout shortens the walk instead of breaking it — but it is given
   ten beats first, because a page that has only just been asked for mounts a moment later.

   WHY NO STEPS INSIDE SHEETS. #sheet is a modal <dialog>: it sits in the top layer and makes everything outside
   it inert, which would kill this card's buttons. The walk stays on pages; the Add-a-print step describes the
   sheet instead of opening it.

   NOTHING IS POSTED. The app tour's steps are read-only or a tab switch, and the only thing it writes is one flag
   saying this phone has seen it. A tour that created a real print in the class feed to demonstrate a print would
   be a bug report waiting to happen.

   FACTS. Every line below is checked against the README's flow. Pairing at the shop PC is left to the Shop tab:
   the PC shows the QR and six digits, the phone scans or types them, the phone never shows a code.                        */

const css = `
.plco{position:fixed;inset:0;z-index:950;pointer-events:none;font:500 15px/1.35 "Instrument Sans",system-ui,sans-serif;color:var(--ink,#14171C)}
.plco .rg{position:fixed;border-radius:16px;box-shadow:0 0 0 9999px rgba(10,12,16,.55);pointer-events:none;
  outline:2px solid var(--accent,#2447F5);outline-offset:2px;
  transition:left .35s var(--ease,cubic-bezier(.2,.8,.2,1)),top .35s var(--ease,cubic-bezier(.2,.8,.2,1)),width .35s var(--ease,cubic-bezier(.2,.8,.2,1)),height .35s var(--ease,cubic-bezier(.2,.8,.2,1))}
.plco .rg.lock{pointer-events:auto}
.plco .hand{position:fixed;width:44px;height:44px;pointer-events:none;color:#fff;filter:drop-shadow(0 4px 8px rgba(0,0,0,.5));
  transition:left .35s var(--ease,cubic-bezier(.2,.8,.2,1)),top .35s var(--ease,cubic-bezier(.2,.8,.2,1))}
.plco .hand svg{width:44px;height:44px;animation:coTap 1.2s var(--ease,ease-in-out) infinite;transform-origin:30% 10%}
@keyframes coTap{0%,100%{translate:0 0}50%{translate:-2px -9px}}
.plco .cd{position:fixed;left:50%;translate:-50% 0;width:min(400px,calc(100vw - 24px));pointer-events:auto;
  background:var(--surface,#fff);border:1px solid var(--line,#E4E7EC);border-radius:22px;padding:14px 16px 12px;
  box-shadow:0 20px 50px -20px rgba(0,0,0,.55);animation:coIn .35s var(--pop,cubic-bezier(.2,.8,.2,1)) both}
@keyframes coIn{from{opacity:0;translate:-50% 12px}}
.plco .cd b{display:block;font-size:17px;letter-spacing:-.01em;margin-bottom:3px}
.plco .cd p{margin:0;color:var(--muted,#5B6270)}
.plco .row{display:flex;align-items:center;gap:8px;margin-top:12px}
.plco .row .st{flex:1;font-size:12.5px;color:var(--muted,#5B6270);font-weight:600}
.plco button{border:0;font:inherit;font-weight:650;cursor:pointer;border-radius:13px;padding:10px 16px}
.plco .go{background:var(--accent,#2447F5);color:var(--on,#fff)}
.plco .sk{background:none;color:var(--muted,#5B6270);padding:10px 6px;font-weight:600;font-size:13.5px}
.plco .go[disabled]{opacity:.45;cursor:default}
.plco .cd .mv{display:flex;align-items:center;gap:7px;margin:9px 0 0;padding:8px 11px;border-radius:12px;
  background:color-mix(in srgb,var(--accent,#2447F5) 10%,transparent);color:var(--accent,#2447F5);
  font-size:13px;font-weight:650}
.plco .cd .mv.done{background:color-mix(in srgb,#15703F 14%,transparent);color:#15703F}
.plco .cd .mv i{font-style:normal;font-size:15px;line-height:1}
@media (prefers-reduced-motion:reduce){.plco *{animation-duration:.01ms!important;transition-duration:.01ms!important}}
`;

const $ = s => document.querySelector(s);
const vis = n => n && n.isConnected && n.getClientRects().length && getComputedStyle(n).visibility !== "hidden";
const HAND = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="#14171C" stroke-width="1" stroke-linejoin="round" aria-hidden="true"><path d="M9 11V5.5a1.5 1.5 0 013 0V10l5.2 1.1A2.5 2.5 0 0119 13.6V16a5 5 0 01-5 5h-2.2a4 4 0 01-3.3-1.8L5 14.6a1.5 1.5 0 012.3-1.9L9 14.4z"/></svg>';

/* `tap`  — wait for the real tap on the target, then move on.
   `do`   — the person has to finish a real action; the button says "Waiting…" until the app says it
            happened. `gate(before, now)` reads the counts app.js publishes on pl:state, so a step can
            only advance on an outcome (a print posted, a run announced, a job taken), never on a tap.
   A step whose element is missing is skipped, so a changed layout shortens the walk instead of breaking it. */
const DEMO = [
  { sel: "#feed", t: "A practice class", x: "Fake classmates and prints, nothing is saved. This is your class chat: every print a classmate posts lands here. Do what each card asks." },

  { sel: '[data-act="add"]', do: "Post a print of your own", t: "Post a print",
    x: "Tap Add a print, then \u201cUse a practice file\u201d. Set copies, check the price, post it.",
    gate: (a, b) => b.jobs > a.jobs },

  { sel: '[data-act="runnew"]', do: "Announce a run", t: "Going to the xerox?",
    x: "Say you are heading to the xerox. Classmates attach their prints to it and you carry them in one trip.",
    gate: (a, b) => b.runs > a.runs },

  { sel: "#runpill", do: "Carry a classmate\u2019s print", t: "This pill is your run",
    x: "Open the run, tick one of their prints and take it. You front the money at the counter; they pay you back.",
    gate: (a, b) => b.carried > a.carried },

  { do: "Pay the runner", t: "When it is printed, pay the runner",
    x: "Tap Pay on the print you carried: your UPI app opens, or choose cash. The money goes to the person, never through PrintLoop.",
    gate: (a, b) => b.paid > a.paid },

  { end: 1, endLabel: "Sign up", t: "That is the whole loop", x: "Post, carry, pay. The Shop, Tools, Share and To-Do tabs are there when you want them. Next: sign up with your college account." },
];

/* The app tour. Read-only, plus one tab switch it does with you. Two flows, because they are the two a new
   student gets wrong: a print that goes round the class, and a print that goes to the counter. A step with no
   `sel` is a card in the middle of the screen — used where the thing being explained is a state the screen only
   shows when there is data (the counter's four states), so the walk does not vanish for a student with no prints. */
const APP = [
  { sel: "#feed", t: "Your class feed", x: "Every print your class posts lands here: the file, the pages, the copies, and what it costs. Open a card for the full detail, or tap +1 to ride along on somebody else\u2019s print." },

  { sel: '[data-act="add"]', t: "Posting a print", x: "Add a print: pick a file, then set the pages, the copies, one side or two, colour, A3 and the deadline. The price on that sheet is the price the runner pays \u2014 it is worked out before you post, and a print can only be edited in its first ten minutes." },

  { sel: '[data-act="runnew"]', t: "Going to the xerox", x: "Announce a run before you leave. Classmates attach their prints to it, you carry them in one trip, and you front the money at the counter \u2014 everybody pays you back from their own phone, never through PrintLoop." },

  { sel: "#runpill", t: "Your run lives here", x: "This pill is the run you announced. Open it to take a classmate\u2019s print, mark the ones you have printed, and see who has paid you. The count beside it is how many are still waiting." },

  { sel: '[data-act="nav"][data-p="shop"]', tap: 1, t: "The other way: the shop", x: "PrintLoop\u2019s counter does the printing for you. Tap Shop and the tour comes with you." },

  { sel: "#pgshop", t: "One bill, paid before the paper", x: "Two things live on this page: the stationery list you can order, and the counter. From any print \u2014 or from your whole run at once \u2014 the shop button opens one bill. You pay it on the shop\u2019s own UPI, then confirm it on the same screen." },

  { t: "Then the paper", x: "The counter prints it and marks the print \u201cprinted\u201d. You tap I\u2019m here when you are at the window, and the card shows four digits \u2014 the desk types those before it hands the sheets over. Nobody has to recognise anybody." },

  { end: 1, endLabel: "Done", t: "That is the whole app", x: "Post and carry, or send it to the shop. The QR on Share hands a file to the phone next to you, and Profile \u25b8 The tour brings you back here whenever you want." },
];

export function start(o = {}) {
  if ($(".plco")) return false;
  const STEPS = o.steps || DEMO;
  const style = document.createElement("style"); style.textContent = css; document.head.append(style);
  const root = document.createElement("div"); root.className = "plco"; root.setAttribute("role", "region"); root.setAttribute("aria-label", "PrintLoop walkthrough");
  const ring = document.createElement("div"); ring.className = "rg";
  const hand = document.createElement("div"); hand.className = "hand"; hand.innerHTML = HAND;
  const card = document.createElement("div"); card.className = "cd"; card.setAttribute("aria-live", "polite");
  root.append(ring, hand, card); document.body.append(root);

  let i = -1, target = null, dead = false, tapOff = null, gateOff = null, waitT = 0, waitN = 0;

  // what the app holds right now. The page comes from the DOM, not the state event: switching tabs does
  // not have to change the data, and a step that asks someone to visit Shop must notice the visit.
  const snap = () => Object.assign({}, window.__plState || {},
    { page: (document.getElementById("app") || {}).dataset?.page || "" });

  function finish(skipped) {
    if (dead) return; dead = true;
    // 8.1.11 — the walk is not the welcome film. Finishing it says this phone has seen the tour, not that it has
    // seen onboarding: marking pl_ob_done here would let the tour skip the film on a device that never watched it.
    try {
      if (o.mark) { localStorage.setItem(o.mark, "1"); if (o.clear) localStorage.removeItem(o.clear) }
      else { localStorage.setItem("pl_ob_done", "1"); localStorage.removeItem("pl_ob_at") }
    } catch (_) { }
    document.removeEventListener("keydown", key, true);
    clearInterval(poll); clearTimeout(waitT); root.remove(); style.remove();
    if (tapOff) { tapOff(); tapOff = null }   // the step's own click listener and gate timer outlived the walk
    removeEventListener("resize", place); removeEventListener("scroll", place, true);
    if (o.onDone) o.onDone(skipped);
  }
  const key = e => { if (e.key === "Escape") finish(true) };
  document.addEventListener("keydown", key, true);

  function place() {
    if (dead) return;
    if (target && vis(target)) {
      const r = target.getBoundingClientRect(), pad = 6, hh = Math.min(r.height, innerHeight * .5);
      Object.assign(ring.style, { left: r.left - pad + "px", top: r.top - pad + "px", width: r.width + pad * 2 + "px", height: hh + pad * 2 + "px", display: "" });
      hand.style.display = ""; hand.style.left = r.left + r.width / 2 - 14 + "px";
      hand.style.top = Math.min(r.top + hh * .6, innerHeight - 60) + "px";
      const low = r.top > innerHeight * .5;   // target low on the screen: card goes to the top, and the other way round
      card.style.top = low ? "max(12px,env(safe-area-inset-top))" : "auto";
      card.style.bottom = low ? "auto" : "max(12px,env(safe-area-inset-bottom))";
      card.style.translate = "-50% 0";
    } else {
      ring.style.display = "none"; hand.style.display = "none";
      card.style.top = "50%"; card.style.bottom = "auto"; card.style.translate = "-50% -50%";
    }
  }
  const poll = setInterval(place, 250);
  addEventListener("resize", place); addEventListener("scroll", place, true);

  function show(n, dir = 1) {
    if (dead) return;
    clearTimeout(waitT);
    if (tapOff) { tapOff(); tapOff = null }
    i = n;
    const s = STEPS[i];
    if (!s) return finish(false);
    // A page the previous step asked for mounts a beat later, so a missing target is waited for before it is
    // called missing: ten beats, a quarter second apart. Without this the Shop step skipped the whole counter
    // flow on a fast tap, because the page it had just opened had not painted yet.
    if (s.sel && !vis($(s.sel))) {
      if (waitN++ < 10) { waitT = setTimeout(() => show(i, dir), 250); return }
      waitN = 0;
      return show(i + dir, dir);   // a missing element shortens the walk instead of pointing at nothing
    }
    waitN = 0;
    target = s.sel ? $(s.sel) : null;
    if (target && s.sel === "#feed") target.scrollIntoView?.({ block: "nearest" });
    // a gated step must let the tap through: the ring only catches taps on read-only steps
    ring.classList.toggle("lock", !!target && !s.tap && !s.gate);
    card.replaceChildren();
    card.style.animation = "none"; void card.offsetWidth; card.style.animation = "";
    const b = document.createElement("b"); b.textContent = s.t;
    const p = document.createElement("p"); p.textContent = s.x;
    card.append(b, p);
    const row = document.createElement("div"); row.className = "row";
    const st = document.createElement("span"); st.className = "st"; st.textContent = `${i + 1} of ${STEPS.length}`;
    const sk = document.createElement("button"); sk.className = "sk"; sk.type = "button"; sk.textContent = s.end ? "" : "Skip";
    sk.onclick = () => finish(true);
    const go = document.createElement("button"); go.className = "go"; go.type = "button";
    go.textContent = s.end ? (s.endLabel || "Sign up") : s.gate ? "Waiting\u2026" : s.tap ? "Show me" : i === 0 ? "Let’s go" : "Next";
    go.onclick = () => {
      if (s.end) return finish(false);
      if (go.disabled) return;
      if (s.tap && target) { try { target.click() } catch (_) { } }   // "Show me" does the tap for them
      else show(i + 1);
    };
    row.append(st, ...(s.end ? [] : [sk]), go); card.append(row);

    if (s.gate) {
      // Dead until the app says the thing actually happened. Skip is always there, so nobody is trapped;
      // Next wakes up on its own and moves on a beat later, so the person sees what they just did.
      const before = snap();
      const mv = document.createElement("p"); mv.className = "mv";
      mv.innerHTML = "<i>\u25b8</i><span></span>";
      mv.lastChild.textContent = s.do || "Do this";
      card.insertBefore(mv, row);
      go.disabled = true;
      const check = () => {
        if (dead || STEPS[i] !== s) return;
        if (!s.gate(before, snap())) return;
        go.disabled = false; go.textContent = "Next";
        mv.className = "mv done";
        mv.innerHTML = "<i>\u2713</i><span></span>";
        mv.lastChild.textContent = s.do || "Done";
        if (gateOff) { gateOff(); gateOff = null }
        setTimeout(() => { if (!dead && STEPS[i] === s && !go.disabled) show(i + 1) }, 800);
      };
      const t2 = setInterval(check, 500);
      const drop = () => { clearInterval(t2); document.removeEventListener("pl:state", check) };
      gateOff = drop;
      document.addEventListener("pl:state", check);
      const prev = tapOff;
      tapOff = () => { if (prev) prev(); if (gateOff) { gateOff(); gateOff = null } };
      check();
    }
    if (s.tap && target) {
      const on = e => { if (target.contains(e.target)) setTimeout(() => { if (!dead && STEPS[i] === s) show(i + 1) }, 380) };
      document.addEventListener("click", on, true); tapOff = () => document.removeEventListener("click", on, true);
    }
    place();
  }
  show(0);
  return true;
}

/* The app tour, as app.js asks for it: the steps, and the flag that says this phone has seen it. */
export const appTour = o => start({ ...o, steps: APP, mark: "pl_tour_done" });
