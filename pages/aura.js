// pages/aura.js — the NameDrop moment, for Liquid Glass.
//
// Two phones meet head to head; the light that was waiting at the top of the screen is pulled in, blooms at the
// ear-piece, and then leaves through the app. That is the whole animation, in three beats:
//
//   converge  three rings and a soft aura rush UP into the top edge (0 – 520 ms)
//   bloom     a blown-out core at the contact point, the way a camera sees two phones touching (460 – 780 ms)
//   release   a wave leaves from the same point and sweeps down over everything (620 – 1500 ms)
//
// Nothing here is a canvas and nothing touches the app's own layers: three absolutely-positioned gradients and one
// keyframe set, removed from the DOM when they finish. Glass is what makes it read as light rather than as a
// sticker, so it only plays when the Liquid Glass engine is on (`html.lg-svg`) — in Lite mode, on a browser with no
// backdrop-filter, or under prefers-reduced-motion, the moment is simply not offered.
const CSS = `
.pl-aura{position:fixed;inset:0;pointer-events:none;z-index:400;overflow:hidden;contain:strict}
.pl-aura i{position:absolute;top:0;left:50%;display:block;border-radius:50%;transform:translate(-50%,-50%);opacity:0}
/* the seed, not white: light has a colour, and additive white on a white page is just fog */
.pl-aura .ring{width:min(88vw,390px);aspect-ratio:1;
  border:1.5px solid color-mix(in srgb,var(--seed,#2447F5) 52%,#fff);
  background:radial-gradient(circle,transparent 60%,color-mix(in srgb,var(--seed,#2447F5) 10%,transparent) 80%,transparent 90%);
  box-shadow:0 0 28px color-mix(in srgb,var(--seed,#2447F5) 28%,transparent),inset 0 0 22px rgba(255,255,255,.3);
  animation:pl-aura-in .92s cubic-bezier(.34,.7,.2,1) forwards}
.pl-aura .ring:nth-child(2){animation-delay:.08s;width:min(66vw,290px)}
.pl-aura .ring:nth-child(3){animation-delay:.16s;width:min(46vw,200px)}
.pl-aura .core{width:min(54vw,230px);aspect-ratio:1;filter:blur(11px);
  background:radial-gradient(circle,rgba(255,255,255,.95) 0%,rgba(255,255,255,.75) 16%,color-mix(in srgb,var(--seed,#2447F5) 42%,transparent) 44%,transparent 68%);
  animation:pl-aura-core .95s ease-out forwards}
/* a RIPPLE, not a wash: an edge travelling out reads as light moving, a filled disc reads as a tint */
.pl-aura .wave{width:min(240vw,980px);aspect-ratio:1;
  background:radial-gradient(circle,transparent 46%,color-mix(in srgb,var(--seed,#2447F5) 26%,transparent) 57%,color-mix(in srgb,var(--seed,#2447F5) 10%,transparent) 66%,transparent 74%);
  animation:pl-aura-wave 1.25s cubic-bezier(.18,.86,.2,1) .4s forwards}
.pl-aura .echo{width:min(240vw,980px);aspect-ratio:1;
  background:radial-gradient(circle,transparent 52%,color-mix(in srgb,var(--seed,#2447F5) 22%,transparent) 60%,transparent 68%);
  animation:pl-aura-wave 1.35s cubic-bezier(.18,.86,.2,1) .66s forwards}
/* the release: light from a POINT at the top, so it dims at the sides the way a real spill does */
.pl-aura .sweep{left:0;top:0;width:100%;height:62%;border-radius:0;transform:none;
  background:radial-gradient(118% 100% at 50% 0%,rgba(255,255,255,.20) 0%,color-mix(in srgb,var(--seed,#2447F5) 9%,transparent) 36%,transparent 72%);
  animation:pl-aura-sweep 1.5s ease-out .34s forwards}
@keyframes pl-aura-in{
  0%{opacity:0;transform:translate(-50%,-50%) scale(2.6)}
  34%{opacity:.95}
  70%{opacity:.8;transform:translate(-50%,-50%) scale(1.02)}
  100%{opacity:0;transform:translate(-50%,-50%) scale(.3)}}
@keyframes pl-aura-core{
  0%{opacity:0;transform:translate(-50%,-50%) scale(.3)}
  30%{opacity:0}
  58%{opacity:1;transform:translate(-50%,-50%) scale(1)}
  100%{opacity:0;transform:translate(-50%,-50%) scale(1.26)}}
@keyframes pl-aura-wave{
  0%{opacity:0;transform:translate(-50%,-50%) scale(.06)}
  14%{opacity:1}
  72%{opacity:.75}
  100%{opacity:0;transform:translate(-50%,-50%) scale(1)}}
@keyframes pl-aura-sweep{
  0%{opacity:0}
  20%{opacity:.9}
  55%{opacity:.55}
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
export function aura() {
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
  wrap.innerHTML = '<i class="ring"></i><i class="ring"></i><i class="ring"></i>' +
    '<i class="core"></i><i class="wave"></i><i class="echo"></i><i class="sweep"></i>';
  document.body.appendChild(wrap);
  setTimeout(() => wrap.remove(), 2000);   // the longest keyframe plus its delay, and then nothing is left behind
  return true;
}
