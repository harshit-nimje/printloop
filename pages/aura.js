// pages/aura.js — the NameDrop moment, for Liquid Glass.
//
// Two phones meet head to head and a wave of the app's own material goes down the screen: not a tint travelling
// over the page, but a pane of the same glass the dock and the Run pill are made of, so what it crosses is
// REFRACTED as it passes. That is the whole point of it being here and not in a canvas — `pages/glass.js` paints
// the bands with the same optics it paints every other pane with (its SDF, its bevel, its Snell table, its
// specular), and `tag()` is the one hook that lets a pane which exists for a second ask for the material directly.
//
// The light is the second half of the gesture:
//
//   bloom    a core at the contact point, the way a camera sees two phones touching (0 – 900 ms)
//   wave     two bands of the dock's glass travel down through the page (0 – 1 250 ms)
//   spill    light from that point, dimming at the sides the way a real spill does (0 – 1 500 ms)
//
// It only plays where glass is on (`html.lg-svg`): in Lite mode, on a browser without backdrop-filter, or under
// prefers-reduced-motion there is no material to move, and a wave of nothing is worse than no wave.
import { vq } from "./version.js";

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
.pl-aura .core{position:absolute;top:0;left:50%;display:block;border-radius:50%;opacity:0;
  width:min(54vw,230px);aspect-ratio:1;filter:blur(11px);transform:translate(-50%,-50%);
  background:radial-gradient(circle,rgba(255,255,255,.95) 0%,rgba(255,255,255,.72) 16%,color-mix(in srgb,var(--seed,#2447F5) 42%,transparent) 44%,transparent 68%);
  animation:pl-aura-core .95s ease-out forwards}
.pl-aura .sweep{position:absolute;left:0;top:0;width:100%;height:62%;display:block;opacity:0;
  background:radial-gradient(118% 100% at 50% 0%,rgba(255,255,255,.20) 0%,color-mix(in srgb,var(--seed,#2447F5) 9%,transparent) 36%,transparent 72%);
  animation:pl-aura-sweep 1.35s ease-out .1s forwards}
@keyframes pl-aura-core{
  0%{opacity:0;transform:translate(-50%,-50%) scale(.3)}
  30%{opacity:0}
  58%{opacity:1;transform:translate(-50%,-50%) scale(1)}
  100%{opacity:0;transform:translate(-50%,-50%) scale(1.26)}}
/* travel, not scale: the band's box never changes, so the engine builds ONE map for it and the GPU moves it */
@keyframes pl-aura-wave{
  0%{transform:translate3d(0,0,0);opacity:0}
  8%{opacity:1}
  82%{opacity:1}
  100%{transform:translate3d(0,158vh,0);opacity:0}}
@keyframes pl-aura-sweep{
  0%{opacity:0}
  20%{opacity:.9}
  55%{opacity:.5}
  100%{opacity:0}}
@media (prefers-reduced-motion:reduce){.pl-aura{display:none}}
`;

let styled = false, busy = 0;

/** Liquid Glass on, motion allowed, and not already playing. */
const allowed = () => {
  try {
    if (!document.documentElement.classList.contains("lg-svg")) return false;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
    return Date.now() - busy > 1800;
  } catch (_) { return false }
};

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
  wrap.innerHTML = '<i class="core"></i><i class="sweep"></i><i class="pl-wave"></i><i class="pl-wave echo"></i>';
  document.body.appendChild(wrap);
  // The bands are panes of the dock's material, so the engine paints them — and it has to be THE engine instance
  // the app is running, which is why this is `vq("./glass.js")` and not a bare `./glass.js`: a page module loaded
  // twice is two modules with two `on` flags, and the second one is always off. Imported here, awaited, and only
  // then are the bands in the document with a box to build a map from.
  let tagged = false;
  try {
    const { tag } = await import(vq("./glass.js"));
    tagged = [...wrap.querySelectorAll(".pl-wave")].some(b => tag(b));
  } catch (_) { }
  if (!tagged) { wrap.remove(); return false }   // no engine, no material: leave nothing behind
  setTimeout(() => wrap.remove(), 2000);   // the longest keyframe plus its delay, and then nothing is left behind
  return true;
}
