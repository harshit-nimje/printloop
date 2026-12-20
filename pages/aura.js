// pages/aura.js — the NameDrop moment, for Liquid Glass.
//
// Two phones meet head to head. Light blows out the top edge where they touch, and from that point the whole screen
// behaves like one sheet of liquid glass that has been disturbed: what is underneath bends as the swell passes,
// brightens where the surface tilts toward the light, and carries a thin caustic behind the crest. Then it is flat
// again, and nothing is left behind.
//
//   rise     120 –  620 ms   a faint white orb climbs from the bottom edge to the contact point, bending what it passes
//   pull     620 –  880 ms   the two orbs meet; the page is dragged toward the point, hard
//   ripple   880 – 1900 ms   one thick, slow ring leaves it — the exhale, not a hairline crest
//   settle  1900 – 2100 ms   flat again, and nothing left behind
//
// 7.42.0 — the crest is a changing deformation of the surface (pages/aura-wave.js bakes the field at a few dozen
// instants and swaps the filter on one stationary pane), not an element that moves. The two sliding bands this file
// used to be are kept as `bands()`: they are the fallback when the baked field is not ready yet (the first session
// after a cold start, a phone too slow to bake it) and the flag `BANDS_ONLY` forces them for comparing the two.
//
// It only plays where glass is on (`html.lg-svg`): in Lite mode, on a browser without backdrop-filter, or under
// prefers-reduced-motion there is no material to move, and a wave of nothing is worse than no wave.
import { vq } from "./version.js";
import { PACE, BEATS } from "./aura-wave.js";
// one clock: every CSS beat is derived from the field's own timeline, in seconds
const secs = ms => (ms * PACE / 1000).toFixed(2) + "s";

const CSS = `
.pl-aura{position:fixed;inset:0;pointer-events:none;z-index:400;overflow:hidden}
/* the wave itself. A pane, not a gradient: glass.js fills it, bends with it, and lights its rim. */
.pl-aura .pl-wave{position:absolute;top:-26vh;left:-16%;width:132%;height:19vh;border-radius:50%;
  will-change:transform;animation:pl-aura-wave 1.3s cubic-bezier(.3,.35,.4,1) forwards}
.pl-aura .pl-wave.echo{top:-20vh;left:-10%;width:120%;height:13vh;animation-delay:.13s;animation-duration:1.4s}
/* the pane rule's own blur is tuned for a pill you look AT; a wave you look THROUGH wants the bend, not the milk */
html.lg-svg .pl-aura .pl-wave.pl-glass{-webkit-backdrop-filter:blur(.35px) var(--pl-f) saturate(1.6) brightness(1.07);
  backdrop-filter:blur(.35px) var(--pl-f) saturate(1.6) brightness(1.07);
  background-color:color-mix(in srgb,var(--g-veil) 45%,transparent)}
/* a brighter leading edge, so the band reads as a surface with a lit rim rather than a band of fog */
.pl-aura .pl-wave.pl-glass{box-shadow:inset 0 0 0 1px var(--g-rim),inset 0 14px 24px -18px rgba(255,255,255,.85),
  inset 0 -14px 24px -18px rgba(255,255,255,.5),0 -10px 34px -18px rgba(255,255,255,.5),var(--g-shadow)}
/* the orb: a faint white lens climbing from the bottom edge to the contact point. It is barely there on purpose —
   the refraction in the field is what you actually see; this is the whiteness that reads as the thing moving. */
.pl-aura .orb{position:absolute;left:50%;top:0;display:block;border-radius:50%;opacity:0;
  width:min(46vw,190px);aspect-ratio:1;filter:blur(9px);transform:translate(-50%,-50%);
  background:radial-gradient(circle,rgba(255,255,255,.62) 0%,rgba(255,255,255,.34) 34%,rgba(255,255,255,.10) 58%,transparent 74%);
  animation:pl-aura-orb ${secs(BEATS.rise[1] - BEATS.rise[0])} cubic-bezier(.35,.05,.3,1) ${secs(BEATS.rise[0])} forwards}
/* where the two orbs meet: one soft bloom, no rays and nothing that clips to white */
.pl-aura .core{position:absolute;top:0;left:50%;display:block;border-radius:50%;opacity:0;
  width:min(70vw,290px);aspect-ratio:1;filter:blur(18px);transform:translate(-50%,-50%);
  background:radial-gradient(circle,rgba(255,255,255,.85) 0%,rgba(255,255,255,.5) 26%,color-mix(in srgb,var(--seed,#2447F5) 14%,rgba(255,255,255,.22)) 52%,transparent 74%);
  animation:pl-aura-core ${secs(BEATS.ring[1] - BEATS.pull[0])} ease-out ${secs(BEATS.pull[0])} forwards}
/* the field pane: it never moves. What changes is the filter on it (aura-wave.js swaps --pl-f), and the light map */
/* 7.42.1 — the field carries the BEND only. The baked light map is a specular image built for a pill, and a
   viewport-sized pane painted it as a white sheet: the first real run of 7.42.0 was a blank screen at the crest.
   Light comes from the bloom layers above, which are gradients and cannot flood the page. */
.pl-field{position:fixed;left:0;top:0;display:block}
html.lg-svg .pl-field{-webkit-backdrop-filter:var(--pl-f) saturate(1.12) brightness(1.03);backdrop-filter:var(--pl-f) saturate(1.12) brightness(1.03)}
@keyframes pl-aura-orb{
  0%{opacity:0;transform:translate(-50%,-50%) translateY(112vh) scale(.85)}
  18%{opacity:.85}
  72%{opacity:.9}
  100%{opacity:0;transform:translate(-50%,-50%) translateY(0) scale(1.06)}}
@keyframes pl-aura-core{
  0%{opacity:0;transform:translate(-50%,-50%) scale(.42)}
  22%{opacity:.9;transform:translate(-50%,-50%) scale(.92)}
  46%{opacity:.55;transform:translate(-50%,-50%) scale(1.06)}
  100%{opacity:0;transform:translate(-50%,-50%) scale(1.22)}}
@media (prefers-reduced-motion:reduce){.pl-aura{display:none}}
`;

let styled = false, busy = 0, warmed = false;
// the pane and its filters, built while the page is idle (warmAura) so the moment itself only swaps ids
let warmCtl = null;

/** `bandsOnly` forces the two sliding bands (the 7.41 look): the way to put the two side by side.
 *  `dispersion` is the crest's colour fringe, 0..~0.1 (the dock's is 0.16). It is 0 because it triples the work of a
 *  filter that now covers the whole viewport: measured in software-rendered Chromium at 390x844, one displacement
 *  pass holds 60 fps (worst frame 16.8 ms) and three do not (worst 66 ms, 23 of 49 frames over 20 ms). On a phone GPU
 *  it may be affordable; that is a number to take on a phone, not a thing to guess. */
export const FLAGS = { bandsOnly: false, dispersion: 0 };

/** Liquid Glass on and motion allowed. */
const ok = () => {
  try {
    return document.documentElement.classList.contains("lg-svg") && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch (_) { return false }
};
/** ...and not already playing. */
const allowed = () => ok() && Date.now() - busy > 1800;
const size = () => [document.documentElement.clientWidth || innerWidth, innerHeight];

/**
 * Bake the wave while nothing else is happening, so that the first session after a cold start is not the slow one.
 * Called when the Share page opens — long before two phones can touch — and it does nothing anywhere the effect would
 * not play. Baking is a few frames per task, off the critical path, and keyed by viewport size.
 */
export function warmAura() {
  if (warmed || FLAGS.bandsOnly || !ok()) return;
  warmed = true;
  const run = async () => {
    try {
      const g = await import(vq("./glass.js"));
      if (!g.running()) { warmed = false; return }
      const w = await import(vq("./aura-wave.js"));
      const [W, H] = size();
      const pack = await w.bake(g, W, H);
      if (!pack || FLAGS.bandsOnly) return;
      dropWarm();
      const el = document.createElement("i");
      el.className = "pl-field";
      el.style.cssText = `position:fixed;left:0;top:0;width:${W}px;height:${H}px;z-index:399;display:none`;
      document.body.appendChild(el);
      const ctl = w.prime(g, pack, el, FLAGS.dispersion);
      if (!ctl) { el.remove(); return }
      warmCtl = { el, ctl, pack, W, H };
    } catch (_) { warmed = false }
  };
  (window.requestIdleCallback ? f => requestIdleCallback(f, { timeout: 2500 }) : f => setTimeout(f, 500))(run);
}

function dropWarm() {
  if (!warmCtl) return;
  try { warmCtl.ctl.done() } catch (_) { }
  warmCtl.el.remove();
  warmCtl = null;
}

/** The 7.41 look: two panes of the dock's glass sliding down the page. Kept as the fallback. */
function bands(wrap, g) {
  wrap.insertAdjacentHTML("afterbegin", '<i class="pl-wave"></i><i class="pl-wave echo"></i>');
  return [...wrap.querySelectorAll(".pl-wave")].map(b => g.tag(b)).some(Boolean);
}

/**
 * Play the moment. Called when a share session actually comes up — the sender's channel opening or the receiver's
 * data channel arriving — never on a repaint, and never twice for one session (the caller owns that guard).
 */
export async function aura() {
  if (!allowed()) return false;
  busy = Date.now();
  if (!styled) {
    const s = document.createElement("style");
    s.id = "pl-aura-css"; s.textContent = CSS;
    document.head.appendChild(s);
    styled = true;
  }
  const wrap = document.createElement("div");
  wrap.className = "pl-aura";
  wrap.setAttribute("aria-hidden", "true");
  // the light starts NOW, whatever the wave needs: the bloom is CSS and costs nothing to begin
  wrap.innerHTML = '<i class="orb"></i><i class="core"></i>';
  document.body.appendChild(wrap);
  const hardStop = setTimeout(() => wrap.remove(), (BEATS.end + 240) * PACE);   // the longest keyframe plus its delay, whatever else happens
  // The wave is painted by THE engine instance the app is running, which is why this is `vq("./glass.js")` and not a
  // bare `./glass.js`: a page module loaded twice is two modules with two `on` flags, and the second one is always off.
  let played = false;
  try {
    const g = await import(vq("./glass.js"));
    if (!g.running()) throw 0;
    const [W, H] = size();
    let pack = null, w = null;
    if (!FLAGS.bandsOnly) {
      w = await import(vq("./aura-wave.js"));
      pack = w.ready(W, H);
    }
    if (pack) {
      // the primed pane, if it was built for this viewport: its filters already exist, so nothing is parsed on the
      // first frame of the moment. Otherwise build one now, exactly as before.
      const reuse = warmCtl && warmCtl.W === W && warmCtl.H === H && warmCtl.el.isConnected ? warmCtl : null;
      const field = reuse ? reuse.el : document.createElement("i");
      const pre = reuse ? reuse.ctl : null;
      if (reuse) { warmCtl = null; field.style.display = "block" }
      else {
        field.className = "pl-field";
        field.style.width = W + "px"; field.style.height = H + "px";
        // 7.42.1 — NOT inside .pl-aura. That wrapper is a fixed, clipped, stacked box, and a backdrop-filter pane
        // inside one samples an empty backdrop root and paints as a white sheet (the first real run of 7.42.0 was
        // exactly that). A direct child of <body> samples the page, which is what the whole effect is about.
        document.body.appendChild(field);
        field.style.zIndex = "399";
      }
      // the pane is full-viewport and never moves: the engine changes the field it refracts through, frame by frame
      played = await w.play(g, pack, field, FLAGS.dispersion, pre);
      field.remove();
    } else {
      played = bands(wrap, g);
      if (w && !FLAGS.bandsOnly) { warmed = false; warmAura() }   // the next session gets the real thing
    }
  } catch (_) { }
  if (!played) { clearTimeout(hardStop); wrap.remove(); document.querySelectorAll(".pl-field").forEach(f => f.remove()); dropWarm(); return false }   // no engine, no material: leave nothing behind
  return true;
}
