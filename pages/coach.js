/* PrintLoop coach — a guiding hand on the real app (5.30).
   ---------------------------------------------------------------------------------------------
   Runs only on `?demo&coach`: demo.js has already swapped the backend for fake data held in memory, so every
   button this points at is the real one and nothing a person taps is saved or sent anywhere.

   HOW IT WORKS. Each step finds a real element by selector, rings it, and parks a hand under it. A step either
   waits for the real tap (`tap`: the ring lets the tap through) or is read-only (the ring catches stray taps so a
   sheet does not open under the card) and moves on with Next. A step whose element is not on screen is skipped
   rather than pointing at nothing, so a changed layout shortens the walk instead of breaking it.

   WHY NO STEPS INSIDE SHEETS. #sheet is a modal <dialog>: it sits in the top layer and makes everything outside
   it inert, which would kill this card's buttons. The walk stays on pages; the Add-a-print step describes the
   sheet instead of opening it.

   FACTS. Every line below is checked against the README's flow: the shop PC shows the QR and six digits, the
   phone scans or types them, the phone never shows a code.                                           */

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
.plco .pc{display:flex;gap:8px;margin-top:10px}
.plco .pc div{flex:1;border:1.5px solid var(--line,#E4E7EC);border-radius:14px;padding:9px 8px;text-align:center;font-size:12.5px;color:var(--muted,#5B6270);font-weight:600}
.plco .pc div b{font-size:12.5px;color:var(--ink,#14171C);margin:0 0 3px}
.plco .pc div i{display:block;font:700 15px ui-monospace,monospace;letter-spacing:.1em;color:var(--ink,#14171C);font-style:normal}
@media (prefers-reduced-motion:reduce){.plco *{animation-duration:.01ms!important;transition-duration:.01ms!important}}
`;

const $ = s => document.querySelector(s);
const vis = n => n && n.isConnected && n.getClientRects().length && getComputedStyle(n).visibility !== "hidden";
const HAND = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="#14171C" stroke-width="1" stroke-linejoin="round" aria-hidden="true"><path d="M9 11V5.5a1.5 1.5 0 013 0V10l5.2 1.1A2.5 2.5 0 0119 13.6V16a5 5 0 01-5 5h-2.2a4 4 0 01-3.3-1.8L5 14.6a1.5 1.5 0 012.3-1.9L9 14.4z"/></svg>';

// `tap` = wait for the real tap on the target. `at` = where the card sits when the target is in the middle.
const STEPS = [
  { t: "Welcome to a practice class", x: "Fake classmates, fake prints, nothing is saved. Tap where the hand points, or press Next." },
  { sel: "#feed", t: "This is your class chat", x: "Every print a classmate posts lands here. You can preview a file before you take it." },
  { sel: '[data-act="add"]', t: "Need a copy? Add a print", x: "It opens a sheet: choose your file, pick B&W or colour, set copies. The price shows before you post. You pay the runner after it is printed." },
  { sel: '[data-act="runnew"]', t: "Heading to the xerox?", x: "Tap this to announce a run. Classmates see it and add their prints to what you carry." },
  { sel: "#runpill", t: "This pill is the run", x: "It shows the run that is open. Tap it to see the jobs, their pages, and the money you are fronting against the cap." },
  { sel: '.nb[data-p="shop"]', tap: 1, t: "Tap Shop", x: "Sheets and header pages, for everyone." },
  { sel: "#pgshop", t: "Add to the cart, send to the group", x: "The bar above the dock sends the order to your class chat. The price is worked out by the server, so it always matches the shop." },
  { sel: '.nb[data-p="chat"]', tap: 1, t: "Back to Chat", x: "One more thing to see." },
  { pc: 1, t: "At the shop PC", x: "Open PrintLoop on the PC with #shop on the end. The PC shows a QR and six digits. On your phone tap Send to PC, then scan the QR or type the digits. The phone never shows a code." },
  { t: "When it is printed, pay the runner", x: "Tap Pay: your UPI app opens, or choose cash. The money goes straight to the person who carried it. PrintLoop never touches it." },
  { end: 1, t: "That is the whole loop", x: "Post, carry, pay. Next: sign up with your college Google account." },
];

export function start(o = {}) {
  if ($(".plco")) return false;
  const style = document.createElement("style"); style.textContent = css; document.head.append(style);
  const root = document.createElement("div"); root.className = "plco"; root.setAttribute("role", "region"); root.setAttribute("aria-label", "PrintLoop walkthrough");
  const ring = document.createElement("div"); ring.className = "rg";
  const hand = document.createElement("div"); hand.className = "hand"; hand.innerHTML = HAND;
  const card = document.createElement("div"); card.className = "cd"; card.setAttribute("aria-live", "polite");
  root.append(ring, hand, card); document.body.append(root);

  let i = -1, target = null, dead = false, tapOff = null;

  function finish(skipped) {
    if (dead) return; dead = true;
    try { localStorage.setItem("pl_ob_done", "1"); localStorage.removeItem("pl_ob_at") } catch (_) { }
    document.removeEventListener("keydown", key, true);
    clearInterval(poll); root.remove(); style.remove();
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
    if (tapOff) { tapOff(); tapOff = null }
    i = n;
    while (STEPS[i] && STEPS[i].sel && !vis($(STEPS[i].sel))) i += dir;   // a missing element is skipped, not pointed at
    if (i < 0) i = 0;
    if (i >= STEPS.length) return finish(false);
    const s = STEPS[i];
    target = s.sel ? $(s.sel) : null;
    if (target && s.sel === "#feed") target.scrollIntoView?.({ block: "nearest" });
    ring.classList.toggle("lock", !!target && !s.tap);
    card.replaceChildren();
    card.style.animation = "none"; void card.offsetWidth; card.style.animation = "";
    const b = document.createElement("b"); b.textContent = s.t;
    const p = document.createElement("p"); p.textContent = s.x;
    card.append(b, p);
    if (s.pc) {
      const pc = document.createElement("div"); pc.className = "pc";
      pc.innerHTML = "<div><b>Shop PC</b>shows the QR<i>• • • • • •</i></div><div><b>Your phone</b>Scan or type<i>Send to PC</i></div>";
      card.append(pc);
    }
    const row = document.createElement("div"); row.className = "row";
    const st = document.createElement("span"); st.className = "st"; st.textContent = `${i + 1} of ${STEPS.length}`;
    const sk = document.createElement("button"); sk.className = "sk"; sk.type = "button"; sk.textContent = s.end ? "" : "Skip";
    sk.onclick = () => finish(true);
    const go = document.createElement("button"); go.className = "go"; go.type = "button";
    go.textContent = s.end ? "Sign up" : s.tap ? "Show me" : i === 0 ? "Let’s go" : "Next";
    go.onclick = () => {
      if (s.end) return finish(false);
      if (s.tap && target) { try { target.click() } catch (_) { } }   // "Show me" does the tap for them
      else show(i + 1);
    };
    row.append(st, ...(s.end ? [] : [sk]), go); card.append(row);
    if (s.tap && target) {
      const on = e => { if (target.contains(e.target)) setTimeout(() => { if (!dead && STEPS[i] === s) show(i + 1) }, 380) };
      document.addEventListener("click", on, true); tapOff = () => document.removeEventListener("click", on, true);
    }
    place();
  }
  show(0);
  return true;
}
