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
export const PACE = 1.15;

/** The four beats, in design milliseconds, before PACE. aura.js builds its CSS from these, so the orb it draws and
 *  the field it refracts through can never disagree about when anything happens. */
export const BEATS = { rise: [120, 620], pull: [620, 880], ring: [880, 1900], end: 2100 };

const T = BEATS.end;                     // the whole moment, design time
const ORB = 0.105;                       // the orb's radius, as a fraction of the viewport height
const ORB_A = 110;                       // px of surface height at the orb's centre: a lens, not a ripple. Its
                                         // steepest slope is 0.86*A/r_o, so this stays well under the ior of 1.5
const PULL = 30;                         // px the page is dragged toward the contact point at the top
const RING_W = 0.17;                     // the ripple's thickness, as a fraction of the height. Thick on purpose: this is
                                         // the exhale, not a hairline crest
const RING_A = 150;                      // px of surface height in the ripple at its strongest
const THICK = 46;                        // px of slab the refraction crosses: the dock's is 20, a swell is deeper
const SLOPE_MAX = 1.6;                   // the steepest the surface may get, in px/px
const GRID = 240;                        // px across the baked maps; they are fields, not pictures, so this is plenty

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) };
const span = (a, b, x) => smooth(a, a + (b - a) * 0.35, x) * (1 - smooth(b - (b - a) * 0.35, b, x));

/**
 * When each frame is taken. Dense where the field changes fast — the orb climbing, the pull, the ripple leaving —
 * and sparse where it barely moves. A ripple that jumps more than its own thickness stops being a ripple.
 */
export function schedule() {
  const t = [0];
  for (let i = 0; i <= 6; i++) t.push(BEATS.rise[0] + (BEATS.rise[1] - BEATS.rise[0]) * i / 6);
  for (let i = 1; i <= 3; i++) t.push(BEATS.pull[0] + (BEATS.pull[1] - BEATS.pull[0]) * i / 3);
  for (let i = 1; i <= 14; i++) t.push(BEATS.ring[0] + (BEATS.ring[1] - BEATS.ring[0]) * i / 14);
  t.push(1990, T);
  return t;
}

/**
 * The state of the surface at `t`, in design time.
 *
 *   orbY   the orb's centre, in px from the top: it starts below the bottom edge and climbs to the contact point
 *   orbA   how hard the orb bends what it passes over
 *   pull   how hard the page is dragged toward the contact point once the two orbs meet
 *   R, A   the ripple's radius and height: thick, slow, and gone by the end
 */
function state(t, W, H) {
  const rise = smooth(BEATS.rise[0], BEATS.rise[0] + 180, t) * (1 - smooth(BEATS.pull[0], BEATS.pull[0] + 120, t));
  const orbY = H * 1.06 + (-0.03 * H - H * 1.06) * smooth(BEATS.rise[0], BEATS.rise[1], t);
  const pull = span(BEATS.pull[0], BEATS.ring[0] + 160, t);
  const p = smooth(BEATS.ring[0], BEATS.ring[1], t);
  const R = -0.10 * H + (Math.hypot(W / 2, H * 1.05) + 0.30 * H) * p;
  const decay = 1 / (1 + 0.85 * Math.max(0, R) / H);        // the same energy over a longer ring
  const fade = 1 - smooth(BEATS.ring[1] - 260, T, t);
  return { orbY, orbA: ORB_A * rise, pull, R, A: RING_A * smooth(0, 0.10, p) * decay * fade };
}

/**
 * Bake one instant into a displacement map. No light map: this moment is pure refraction — a whiteness that tugs at
 * the page rather than a beam shining on it. `g` is the glass module, for its Snell table.
 */
const TAB_N = 2048, TAB_MAX = 4;         // slope range the table covers; the field's steepest is ~1.2
let tab = null;
/** offsetOf, tabulated. 3.6M calls of the Snell maths was most of the bake; a 2048-entry table is the same curve to
 *  within a thousandth of a pixel and costs an array read. Built once per bake, from the engine's own function. */
const off = s => {
  const u = (s + TAB_MAX) / (2 * TAB_MAX) * TAB_N, i = u | 0;
  return i <= 0 ? tab[0] : i >= TAB_N ? tab[TAB_N] : tab[i] + (tab[i + 1] - tab[i]) * (u - i);
};

function frame(g, t, W, H, GW, GH, px, cv, row) {
  const { orbY, orbA, pull, R, A } = state(t, W, H);
  const ox = W / 2, oy = -0.02 * H, sx = W / GW, sy = H / GH;
  const ro = Math.max(8, ORB * H), rp = 0.40 * H, wr = Math.max(10, RING_W * H);
  const mimg = cv.mctx.createImageData(GW, GH);
  let bx0 = GW, by0 = GH, bx1 = -1, by1 = -1;                  // the band this instant touches, in grid cells
  new Uint32Array(mimg.data.buffer).fill(0xff808080);          // neutral: no displacement (as glass.js build() does)
  const md = mimg.data;
  const reachO = 3.2 * ro, reachR = 2.4 * wr;
  for (let y = 0; y < GH; y++) {
    const cy = (y + 0.5) * sy, wy = smooth(0, 30, cy) * smooth(0, 30, H - cy);
    for (let x = 0; x < GW; x++) {
      const cx = (x + 0.5) * sx;
      let d = 0;
      // 1. the orb: a lens climbing the page. h = A e^-u², so dh/dr = -2A u e^-u² / r_o — content bends toward it
      if (orbA > 0.05) {
        const dyo = cy - orbY, ro2 = ro * ro, q2 = (cx - ox) * (cx - ox) + dyo * dyo;
        if (q2 < reachO * reachO) {
          const rr = Math.sqrt(q2) || 1, u = rr / ro;
          const s = -2 * orbA * u * Math.exp(-u * u) / ro;
          d += off(s) * (rr / (rr + ro * 0.22));
        }
      }
      // 2. the pull: at the top the two orbs meet and the page is dragged toward the contact point
      if (pull > 0.004) {
        const dx = cx - ox, dy = cy - oy, rr = Math.sqrt(dx * dx + dy * dy) || 1, q = rr / rp;
        const t2 = Math.exp(1 - q * q) * pull;                 // strongest a little way out, none at the point itself
        d -= PULL * t2 * Math.min(1, rr / (rp * 0.35)) * (rr / rr);
      }
      // 3. the exhale: one thick, slow ring leaving the contact point
      if (A > 0.05) {
        const dx = cx - ox, dy = cy - oy, rr = Math.sqrt(dx * dx + dy * dy) || 1, dr = rr - R;
        if (Math.abs(dr) < reachR) {
          const u = dr / wr, s = A * (-2 * u * Math.exp(-u * u * 0.9)) / wr;   // Gaussian band, thick and flat-topped
          d += off(s) * (rr / (rr + wr * 0.22));
        }
      }
      if (!d) continue;
      if (x < bx0) bx0 = x; if (x > bx1) bx1 = x;
      if (y < by0) by0 = y; if (y > by1) by1 = y;
      const dx = cx - ox, dy = cy - oy, rr = Math.sqrt(dx * dx + dy * dy) || 1;
      const w = wx(cx, W) * wy;                                // tapered to nothing at the viewport edge: no sampling off-screen
      d = Math.max(-px / 2, Math.min(px / 2, d)) * w;
      const i = (y * GW + x) * 4;
      md[i] = 127.5 + dx / rr * d / px * 255;
      md[i + 1] = 127.5 + dy / rr * d / px * 255;
    }
  }
  cv.mctx.putImageData(mimg, 0, 0);
  if (bx1 < 0) return { map: cv.map.toDataURL("image/png") };  // a flat instant: no band, and nothing to bend
  // the band, in user px, padded by two cells and clipped to the viewport
  const x = Math.max(0, (bx0 - 2) * sx), y = Math.max(0, (by0 - 2) * sy);
  const w = Math.min(W - x, (bx1 - bx0 + 5) * sx), h = Math.min(H - y, (by1 - by0 + 5) * sy);
  return { map: cv.map.toDataURL("image/png"), box: { x: Math.round(x), y: Math.round(y), w: Math.ceil(w), h: Math.ceil(h) } };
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
    const times = schedule();
    const map = document.createElement("canvas");
    map.width = GW; map.height = GH;
    const cv = { map, mctx: map.getContext("2d") };
    const px = 2 * Math.abs(g.offsetOf(SLOPE_MAX, THICK)) + PULL;      // the displacement range every frame is encoded against
    tab = new Float32Array(TAB_N + 1);
    for (let i = 0; i <= TAB_N; i++) tab[i] = g.offsetOf(-TAB_MAX + 2 * TAB_MAX * i / TAB_N, THICK);
    const frames = [], t0 = performance.now();
    for (let i = 0; i < times.length; i++) {
      frames.push(frame(g, times[i], W, H, GW, GH, px, cv, i));
      if (performance.now() - t0 > budgetMs) return null;
      if (i % 3 === 2) await new Promise(r => setTimeout(r, 0));
    }
    // a flat instant is not a frame: it displaces nothing, so swapping to it costs a backdrop pass to show the page
    // unchanged. Dropped, with its time, so the sequence starts and ends on the first and last thing that moves.
    const live = frames.map((f, i) => [f, times[i]]).filter(([f]) => f.box);
    const pack = {
      frames: live.map(([f]) => f), times: live.map(([, t]) => t),
      px, W, H, bakeMs: Math.round(performance.now() - t0),
    };
    packs.set(key, pack);
    return pack;
  })().catch(() => null);
  baking = { key, p };
  p.then(() => { if (baking && baking.key === key) baking = null });
  return p;
}

export const ready = (W, H) => packs.get(W + "x" + H) || null;

/** Build the filters for a pack now, against `el`, and hand back a control `play()` can use later. */
export const prime = (g, pack, el, dispersion) => pack ? g.sheet(el, pack.frames, pack.W, pack.H, pack.px, dispersion) : null;

/** Frame-time record of the last run, for whoever has to prove it held 60 fps (see the worst field). */
export const stats = { n: 0, worst: 0, over: 0, frames: 0 };

/**
 * Play a baked sequence on `el`. Resolves when it has finished and given the pane its filter back.
 *
 * `pre` is a control already built by `prime()` — twenty-seven filters are twenty-seven bits of SVG to parse, and
 * doing that on the first frame of the moment was the one visible hitch in the whole effect. Built while the page
 * is idle instead, and the moment itself only swaps ids.
 */
export function play(g, pack, el, dispersion, pre) {
  const ctl = pre || g.sheet(el, pack.frames, pack.W, pack.H, pack.px, dispersion);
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
