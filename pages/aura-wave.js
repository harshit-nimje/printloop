// pages/aura-wave.js — the NameDrop wave as a surface, not a shape.
//
// The first two attempts moved something: a tinted band, then a pane of glass, translated down the page. A thing that
// moves across the screen is a graphic of a wave. A wave is the screen ITSELF being deformed, a little differently every
// frame, with nothing that has an edge. So this module does not move an element. It owns one full-viewport pane that never
// moves, and changes the field that pane refracts through.
//
// Why that has to be a sequence. `backdrop-filter: url(#f)` is the only thing in a browser that can bend the real,
// live pixels behind an element, and a filter's parameters cannot be animated. So the field is evaluated at a few dozen
// instants, each instant is baked into a displacement map (PNG) and a light map (PNG), each pair becomes its own
// <filter> in the engine's <defs> (glass.js `sheet()`), and the pane swaps `--pl-f` as the clock passes each one. The
// page moves under a stationary lens.
//
// The material is the dock's. The surface is a radial swell spreading from the contact point at the top-centre; its
// height profile gives a slope, and
//   · the slope is turned into a bend by glass.js `offsetOf()` — Snell's law through a slab, the same function that
//     bends light at the rim of the Run pill;
//   · the crest is lit by glass.js `shine()` — the same Blinn-Phong + Fresnel the rim of every pane is lit with;
//   · the three-channel dispersion is glass.js `filterBody()`, so the crest fringes the way the dock does.
// What is new here is only the height field and the clock.
//
// `g` (the glass module) is passed IN, never imported: this file is loaded by `vq()`, and a bare `import "./glass.js"`
// would be a second instance of the engine with its own `on` flag, which is always off.

/** How much slower than the design timeline it plays. One number: it stretches the baked schedule (frames are
 *  swapped later) and the CSS beats in aura.js together, so nothing can drift out of step with anything else. */
export const PACE = 1.3;

const T = 1500;                          // ms, the whole moment — design time, before PACE
const CREST0 = 350, CREST1 = 1100;       // ms, the crest leaves the contact point / has left the viewport
const SIGMA = 92;                        // px, how wide the swell is (a crest much narrower than this reads as a ring)
const THICK = 46;                        // px of slab the light crosses: the dock's is 20, a swell is deeper than a lip
const SLOPE_MAX = 1.6;                   // the steepest the surface is allowed to get, in px/px
const PULL = 7;                          // px, the beat-1 inward pull at its strongest
const GRID = 240;                        // px across the baked maps; they are fields, not pictures, so this is plenty

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) };

/** When each frame is taken. Dense while the crest travels (a crest that jumps more than its own width stops being
 *  a wave), sparse where the field barely changes: the pull-in at the start and the settle at the end. */
export function schedule(crestFrames = 21) {
  const t = [0, 90, 180, 270];
  for (let i = 0; i < crestFrames; i++) t.push(CREST0 + (CREST1 - CREST0) * i / (crestFrames - 1));
  t.push(1200, 1300, 1400, T);
  return t;
}

/** The state of the surface at time `t`: where the crest is, how tall, how hard the pull-in is. */
function state(t, W, H) {
  const rmax = Math.hypot(W / 2, H * 1.03) + 1.8 * SIGMA;
  const p = Math.max(0, Math.min(1, (t - CREST0) / (CREST1 - CREST0)));
  const R = -2 * SIGMA + (rmax + 2 * SIGMA) * p;
  // swells build fast, thin out as they spread (the same energy over a longer ring), and the whole thing decays to flat
  const A = (t < CREST0 ? 0 : 1) * smooth(0, 0.14, p) * (1 / (1 + 0.55 * R / H)) * (1 - smooth(900, 1500, t));
  const pull = smooth(0, 200, t) * (1 - smooth(260, 520, t));
  return { R, A: A * SLOPE_MAX * SIGMA / 1.95, pull, fade: 1 - smooth(900, 1500, t) };
}

/** Bake one instant into a displacement map and a light map. `g` is the glass module. Returns {map, shade} data URIs. */
function frame(g, t, W, H, GW, GH, px, cv) {
  const { R, A, pull, fade } = state(t, W, H);
  const ox = W / 2, oy = -0.03 * H, sx = W / GW, sy = H / GH, rp = 0.42 * H;
  const mimg = cv.mctx.createImageData(GW, GH), simg = cv.sctx.createImageData(GW, GH);
  new Uint32Array(mimg.data.buffer).fill(0xff808080);          // neutral: no displacement (as glass.js build() does)
  const md = mimg.data, sd = simg.data;
  const reach = 3.4 * SIGMA;
  for (let y = 0; y < GH; y++) {
    const cy = (y + 0.5) * sy, dy0 = cy - oy;
    const wy = smooth(0, 34, cy) * smooth(0, 34, H - cy);
    for (let x = 0; x < GW; x++) {
      const cx = (x + 0.5) * sx, dx0 = cx - ox;
      const r = Math.hypot(dx0, dy0) || 1;
      const d0 = r - R;
      const nearCrest = A > 0.01 && d0 > -reach && d0 < reach;
      if (!nearCrest && pull < 0.003) continue;
      const nx = dx0 / r, ny = dy0 / r;
      let d = 0, s = 0, u = 0;
      if (nearCrest) {
        u = d0 / SIGMA;
        // slope of a Ricker swell: h = A(1-2u²)e^-u², dh/dr = A(4u³-6u)e^-u² / σ
        s = A * (4 * u * u * u - 6 * u) * Math.exp(-u * u) / SIGMA;
        d = g.offsetOf(s, THICK);
      }
      if (pull > 0.003) { const q = r / rp; d += PULL * pull * q * Math.exp(1 - q * q) }
      const w = wx(cx, W) * wy;                                // tapered to nothing at the viewport edge: no sampling off-screen
      d = Math.max(-px / 2, Math.min(px / 2, d)) * w;
      const i = (y * GW + x) * 4;
      md[i] = 127.5 + nx * d / px * 255;
      md[i + 1] = 127.5 + ny * d / px * 255;
      if (nearCrest) {
        const as = Math.abs(s), tilt = as / Math.hypot(as, 1), sg = s < 0 ? 1 : -1;   // surface faces back toward the origin where s<0
        const lit = g.shine(nx * sg, ny * sg, tilt);
        // the caustic: light focused into a thin line just BEHIND the crest, where the swell has the most curvature
        const dc = (d0 + 0.62 * SIGMA) / 2.1;
        const caustic = Math.exp(-dc * dc) * Math.min(1, as / 0.7) * 0.85;
        const a = Math.min(1, lit * 1.15 + caustic) * fade * w;
        sd[i] = sd[i + 1] = sd[i + 2] = 255;
        sd[i + 3] = a * 255;
      }
    }
  }
  cv.mctx.putImageData(mimg, 0, 0); cv.sctx.putImageData(simg, 0, 0);
  return { map: cv.map.toDataURL("image/png"), shade: cv.shade.toDataURL("image/png") };
}
const wx = (x, W) => smooth(0, 34, x) * smooth(0, 34, W - x);

const packs = new Map();     // "WxH" -> {frames, times, px, W, H} | Promise
let baking = null;

/** Bake the whole sequence for this viewport, a few frames per task so the page never stalls. Resolves with the pack,
 *  or null if it took too long to be worth playing (a phone that cannot bake it cannot play it either). */
export function bake(g, W, H, budgetMs = 6000) {
  const key = W + "x" + H;
  if (packs.has(key)) return Promise.resolve(packs.get(key));
  if (baking && baking.key === key) return baking.p;
  const p = (async () => {
    const GW = Math.min(GRID, W), GH = Math.max(2, Math.round(GW * H / W));
    const mk = () => { const c = document.createElement("canvas"); c.width = GW; c.height = GH; return c };
    const map = mk(), shade = mk();
    const cv = { map, shade, mctx: map.getContext("2d"), sctx: shade.getContext("2d") };
    const px = 2 * Math.abs(g.offsetOf(SLOPE_MAX, THICK)) + PULL;      // the displacement range every frame is encoded against
    const times = schedule(), frames = [], t0 = performance.now();
    for (let i = 0; i < times.length; i++) {
      frames.push(frame(g, times[i], W, H, GW, GH, px, cv));
      if (performance.now() - t0 > budgetMs) return null;
      if (i % 3 === 2) await new Promise(r => setTimeout(r, 0));
    }
    const pack = { frames, times, px, W, H, bakeMs: Math.round(performance.now() - t0) };
    packs.set(key, pack);
    return pack;
  })().catch(() => null);
  baking = { key, p };
  p.then(() => { if (baking && baking.key === key) baking = null });
  return p;
}

export const ready = (W, H) => packs.get(W + "x" + H) || null;

/** Frame-time record of the last run, for whoever has to prove it held 60 fps (see the worst field). */
export const stats = { n: 0, worst: 0, over: 0, frames: 0 };

/** Play a baked sequence on `el`. Resolves when it has finished and given the pane its filter back. */
export function play(g, pack, el, dispersion) {
  const ctl = g.sheet(el, pack.frames, pack.W, pack.H, pack.px, dispersion);
  if (!ctl) return Promise.resolve(false);
  const { times } = pack;
  stats.n = 0; stats.worst = 0; stats.over = 0; stats.frames = 0;
  return new Promise(res => {
    const t0 = performance.now();
    let last = t0, k = 0;
    ctl.show(0);
    const step = now => {
      const t = now - t0;
      if (stats.n++ > 0) { const dt = now - last; stats.worst = Math.max(stats.worst, dt); if (dt > 20) stats.over++ }
      last = now;
      if (t >= T * PACE) { ctl.done(); return res(true) }
      while (k + 1 < times.length && times[k + 1] * PACE <= t) k++;
      ctl.show(k); stats.frames = k;
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}
