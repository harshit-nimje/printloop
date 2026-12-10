/* PrintLoop · Liquid Glass — per-element engine (5.10).
   ---------------------------------------------------------------------------------------------
   Why this is not WebGL any more. A canvas can only refract a SNAPSHOT of the page: it is stale the
   moment you scroll or animate, it loses every image and pseudo-element the rasteriser can't clone,
   and it paints on top of the live DOM, so it can never sit correctly between layers. The only
   thing in a browser that sees the REAL pixels behind an element, live, at 60fps, is
   `backdrop-filter`. And `backdrop-filter: url(#svg)` lets that filter be a real displacement map.

   So every glass element gets its own filter, built from its own box:

   · SHAPE     rounded-rect SDF taken from the element's own width / height / border-radius.
   · PROFILE   a convex-squircle bevel, h(u) = (1-(1-u)^4)^(1/4): vertical wall at the rim, flat in
               the middle. The slope of that profile is the surface tilt at every ring of the bevel.
   · OPTICS    Snell's law (GLSL refract(), eta = 1/ior) on that tilt, through a slab of real
               thickness: offset = refracted.xy / -refracted.z * thickness. Computed once into a
               256-entry table, then painted into the displacement map along the SDF normal.
               The centre is neutral, so the middle of the pill is untouched and the rim bends hard.
   · DISPERSION three displacement passes, one per channel, at scales proportional to the IOR of
               that wavelength (blue bends most). Recombined with additive blend.
   · LIGHT     a second baked image per element: Blinn-Phong specular from two lights (top-left
               strong, bottom-right weak) plus a Fresnel rim, from the same normals. Painted as the
               element's background, so it sits ON the glass, not under it.

   Nothing runs per frame. Maps are built when an element's size changes, cached by size, and shared
   between elements of the same size. No canvas over the page, no snapshot, no z-index fight.

   Browser support: Chromium (Chrome / Edge / Android). Elsewhere `enable()` resolves false and
   glass.css keeps the surfaces as tint + rim, which still reads as glass.

   Never put backdrop-filter on a wrapper AND on its children: a backdrop-filter element is a
   "backdrop root", so a child inside it can only see the parent's own pixels, not the page. That is
   why .dock (the wrapper) is not in the list below and .navpill .ind is allowed to refract the pill.

   Tuning (cfg):
     rim too violent      → thickness 14, or ior 1.4
     rim too timid        → thickness 26
     rainbow too loud     → dispersion 0.08            phone struggling → dispersion 0 (one pass)
     wider curved lip     → bevel 22                   edges look inside-out → sign -1 */

const SEL = [
  ".navpill",
  ".navpill .ind",
  ".dock .runpair",
  ".dock .pill.main",
  ".cartbar",
  "#app>.top .ib",
  ".page .top .ib",
  ".page .top .cartb",
  // Overlays, 5.11: everything that floats over the page has something to refract. NOT in this list, and
  // each for a reason: .scrim (a backdrop root would blind the sheet inside it), .panel and #auth (page-sized:
  // a surface the size of the screen has nothing behind it but itself, so it is tinted glass in glass.css
  // instead), and #pv (a document viewer: warping the page behind a PDF is a bug, not a look).
  "#sheet",
  "#toast",
  ".pin",
  "#pgtodo .sheet",
  "#auth>div"
];

const cfg = {
  ior: 1.5,          // glass
  thickness: 20,     // px of slab the ray crosses: bigger = stronger bend
  bevel: 18,         // px width of the curved lip (clamped to 40% of the short side)
  bevelHeight: 0.85, // lip rise as a fraction of its width: steeper = harder rim
  dispersion: 0.16,  // 0 turns the three-pass fringe off
  blur: 1.2,         // px, the slight frost Apple's glass has; 0 for none
  sat: 1.45,
  bright: 1.05,
  sign: 1
};

/* A phone that will struggle gets a cheaper engine rather than a broken one. Measured, not guessed: the
   dispersion pass is the only part that costs three displacements instead of one, and the four header buttons
   are the only panes whose job a flat tint does just as well. */
const lite = (() => {
  try {
    const m = navigator.deviceMemory, c = navigator.hardwareConcurrency;
    const save = navigator.connection && navigator.connection.saveData;
    const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent || "");
    // 4 GB or less is the budget tier on any platform; a 4-core phone is the same tier even when it reports
    // more memory. A 4-core laptop keeps the full fringe, because a desktop can afford three passes.
    return !!(save || (m && m <= 4) || (mobile && c && c <= 4));
  } catch (_) { return false }
})();
if (lite) cfg.dispersion = 0;

/* The tab lens is the one pane a finger drags across the screen, so it gets its own optics: a wider lip, a
   harder bend and a louder fringe. It is also the smallest pane in the app (~70x50), which is what makes a
   three-pass filter affordable on it when the same filter on a sheet is not. */
const LENS = { thickness: 30, bevel: 12, dispersion: lite ? 0 : 0.34 };
const optics = v => v === "lens" ? { ...cfg, ...LENS } : cfg;

let on = false, guard = null, svg = null, defs = null, ro = null, mo = null, panes = [];
const mapCache = new Map();   // key -> {map, shade, maxD}
const filters = new Map();    // key -> filter id

/* ----------------------------------------------------------------- optics */

function sdRR(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r, qy = Math.abs(py) - by + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function refractXY(slope, ior) {
  // N = normalize(slope * outward, 1); I = (0,0,-1); eta = 1/ior. Same maths as GLSL refract().
  const len = Math.hypot(slope, 1), nxy = slope / len, nz = 1 / len;
  const eta = 1 / ior, cosi = nz;                       // -dot(N, I) = nz
  const k = 1 - eta * eta * (1 - cosi * cosi);
  if (k < 0) return { xy: 0, z: -1 };
  const c = eta * cosi - Math.sqrt(k);
  return { xy: c * nxy, z: -eta + c * nz };             // xy is along the outward normal: c < 0, so it points inward
}

/* One table: for each ring u (0 = rim .. 1 = end of the lip), the surface slope and the inward
   sample offset in px. Built per (bevel, ior-set), not per pixel. */
function lipTable(bevelPx, ior, thick, rise) {
  const N = 256, slope = new Float32Array(N), off = new Float32Array(N);
  const h = u => Math.pow(Math.max(0, 1 - Math.pow(1 - u, 4)), 0.25);
  for (let i = 0; i < N; i++) {
    const u = (i + 0.5) / N, e = 1 / (N * 2);
    const dh = (h(Math.min(1, u + e)) - h(Math.max(0, u - e))) / (Math.min(1, u + e) - Math.max(0, u - e));
    const s = Math.min(dh * rise, 8);                   // vertical wall at the rim, capped
    slope[i] = s;
    const r = refractXY(s, ior);
    off[i] = -r.xy / Math.max(-r.z, 0.2) * thick; // positive px, inward
  }
  return { slope, off, N };
}

function keyFor(w, h, radius, v) {
  const c = optics(v), dpr = Math.min(window.devicePixelRatio || 1, lite ? 1.5 : 2);
  return [w, h, radius.toFixed(1), dpr, c.bevel, c.thickness, c.ior, c.dispersion, c.bevelHeight, v || ""].join("_");
}

function build(w, h, radius, v) {
  const c = optics(v), dpr = Math.min(window.devicePixelRatio || 1, lite ? 1.5 : 2);
  const key = keyFor(w, h, radius, v);
  const hit = mapCache.get(key);
  if (hit) return { key, ...hit };

  const cw = Math.max(2, Math.round(w * dpr)), ch = Math.max(2, Math.round(h * dpr));
  const bx = cw / 2, by = ch / 2;
  const r = Math.max(0, Math.min(radius * dpr, Math.min(cw, ch) / 2));
  const bev = Math.max(2, Math.min(c.bevel * dpr, Math.min(cw, ch) * 0.4));
  // a slab the size of a 40px button cannot bend light as far as a 300px bar: scale the thickness down
  const thick = c.thickness * Math.min(1, Math.min(w, h) / 64);

  // the table works in CSS px; scale the offsets to the bevel actually used
  const tbl = lipTable(bev / dpr, c.ior, thick, c.bevelHeight);
  const tblR = lipTable(bev / dpr, c.ior - c.ior * c.dispersion * 0.12, thick, c.bevelHeight);   // red: lower index
  const tblB = lipTable(bev / dpr, c.ior + c.ior * c.dispersion * 0.12, thick, c.bevelHeight);   // blue: higher
  let maxD = 0;
  for (let i = 0; i < tbl.N; i++) maxD = Math.max(maxD, tbl.off[i], tblB.off[i]);
  maxD = Math.max(maxD, 1);
  const scaleCss = maxD * 2;                            // feDisplacementMap: offset = scale * (C - 0.5)

  const map = document.createElement("canvas"); map.width = cw; map.height = ch;
  const shade = document.createElement("canvas"); shade.width = cw; shade.height = ch;
  const mctx = map.getContext("2d"), sctx = shade.getContext("2d");
  const mimg = mctx.createImageData(cw, ch), simg = sctx.createImageData(cw, ch);
  const md = mimg.data, sd8 = simg.data;

  // two lights, in the plane of the glass: top-left strong, bottom-right weak (screen y is down)
  const L1 = [-0.568, -0.823], L2 = [0.568, 0.823];   // unit vectors toward each light

  // every pixel starts neutral (128,128 = no displacement, alpha 255), so the loop below only ever has to
  // touch the lip. One native fill instead of four writes per pixel.
  new Uint32Array(mimg.data.buffer).fill(0xff808080);
  for (let y = 0; y < ch; y++) {
    const py = y + 0.5 - by;
    for (let x = 0; x < cw; x++) {
      const px = x + 0.5 - bx;
      // 5.25 — the flat middle is skipped BEFORE the SDF. With both axis terms negative the SDF is
      // max(qx,qy) - r, so the pixel is neutral whenever that is below -bev: a max and two compares instead
      // of a hypot, on the nine pixels in ten that make up a sheet. This is the build that used to land in
      // the middle of the open animation and stall it.
      const qx = (px < 0 ? -px : px) - bx + r, qy = (py < 0 ? -py : py) - by + r;
      if (qx < -bev && qy < -bev && (qx > qy ? qx : qy) < r - bev) continue;
      const sd = sdRR(px, py, bx, by, r);               // negative inside
      if (sd > 0.5 || sd < -bev) continue;              // neutral outside the shape and in the flat middle
      const i = (y * cw + x) * 4;

      const gx = sdRR(px + 1, py, bx, by, r) - sdRR(px - 1, py, bx, by, r);
      const gy = sdRR(px, py + 1, bx, by, r) - sdRR(px, py - 1, bx, by, r);
      const gl = Math.hypot(gx, gy) || 1, nx = gx / gl, ny = gy / gl;   // outward normal

      const u = Math.max(0, Math.min(0.9999, -sd / bev));
      const k = Math.floor(u * tbl.N);
      const d = tbl.off[k] / maxD * cfg.sign;           // 0..1 of the max offset, inward
      // sample inward: offset = -normal * d, encoded around 0.5
      md[i] = Math.max(0, Math.min(255, 127.5 - nx * d * 127.5));
      md[i + 1] = Math.max(0, Math.min(255, 127.5 - ny * d * 127.5));

      // ---- lighting from the same surface normal. Everything scales with the TILT of the surface, so
      // the flat middle and the gentle part of the lip get exactly zero: only the wall catches light.
      const s = Math.min(tbl.slope[k], 3);
      const tilt = s / Math.hypot(s, 1);                // 0 flat .. ~0.95 at the wall
      const lit1 = Math.max(0, nx * L1[0] + ny * L1[1]); // outward normal vs. direction to the light
      const lit2 = Math.max(0, nx * L2[0] + ny * L2[1]);
      const spec = Math.pow(lit1, 2) * Math.pow(tilt, 2.2) * 1.0 + Math.pow(lit2, 2) * Math.pow(tilt, 2.2) * 0.34;
      const fres = Math.pow(tilt, 3) * 0.26;            // thin even rim all the way round
      const a = Math.min(1, spec * 0.95 + fres);
      const edge = Math.max(0, Math.min(1, (0.5 - sd) / 1));   // soft outer edge, 1px
      simg.data[i] = 255; simg.data[i + 1] = 255; simg.data[i + 2] = 255;
      simg.data[i + 3] = Math.round(a * edge * 255);
    }
  }
  mctx.putImageData(mimg, 0, 0);
  sctx.putImageData(simg, 0, 0);

  // red / blue sit at slightly different scales (their IOR differs), so they get their own scale
  const scR = (tblR.off.reduce((a, b) => Math.max(a, b), 0) / maxD) * scaleCss;
  const scB = (tblB.off.reduce((a, b) => Math.max(a, b), 0) / maxD) * scaleCss;
  const scG = (tbl.off.reduce((a, b) => Math.max(a, b), 0) / maxD) * scaleCss;

  const out = { map: map.toDataURL("image/png"), shade: shade.toDataURL("image/png"), scale: scaleCss, scR, scG, scB };
  if (mapCache.size > 40) mapCache.clear();
  mapCache.set(key, out);
  return { key, ...out };
}

/* ---------------------------------------------------------------- filters */

function ensureFilter(w, h, radius, v) {
  const b = build(w, h, radius, v);
  let id = filters.get(b.key);
  if (id) return { id, shade: b.shade };
  id = "pl-lg-" + filters.size + "-" + Math.random().toString(36).slice(2, 6);
  filters.set(b.key, id);

  const c = optics(v), d = c.dispersion > 0;
  // every pass uses the SAME map and the SAME scale basis; what differs is how far that channel
  // travels. A pass scaled by (sc / base) is a pass of the map multiplied by that ratio.
  const base = b.scale;
  const pass = (n, sc) => '<feDisplacementMap in="SourceGraphic" in2="map" scale="' + sc.toFixed(3) +
    '" xChannelSelector="R" yChannelSelector="G" result="d' + n + '"/>';
  let body = '<feImage href="' + b.map + '" xlink:href="' + b.map + '" x="0" y="0" width="' + w + '" height="' + h +
    '" preserveAspectRatio="none" result="map"/>';
  if (d) {
    const K = {
      R: "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0",
      G: "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0",
      B: "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"
    };
    body += pass(0, base * (1 - c.dispersion * 0.5)) + '<feColorMatrix in="d0" type="matrix" values="' + K.R + '" result="R"/>';
    body += pass(1, base) + '<feColorMatrix in="d1" type="matrix" values="' + K.G + '" result="G"/>';
    body += pass(2, base * (1 + c.dispersion * 0.5)) + '<feColorMatrix in="d2" type="matrix" values="' + K.B + '" result="B"/>';
    body += '<feBlend in="R" in2="G" mode="screen" result="RG"/><feBlend in="RG" in2="B" mode="screen"/>';
  } else {
    body += pass(0, base);
  }

  const f = document.createElementNS("http://www.w3.org/2000/svg", "filter");
  f.setAttribute("id", id);
  f.setAttribute("x", "0"); f.setAttribute("y", "0");
  f.setAttribute("width", String(w)); f.setAttribute("height", String(h));
  f.setAttribute("filterUnits", "userSpaceOnUse");
  f.setAttribute("primitiveUnits", "userSpaceOnUse");
  f.setAttribute("color-interpolation-filters", "sRGB");
  f.innerHTML = body;
  defs.appendChild(f);
  return { id, shade: b.shade };
}

/* ----------------------------------------------------------------- panes */

// every pane the last scan found, so a transition/animation listener can answer in O(1) whether an event has
// anything to do with glass at all
const PANE = new Set();

// is this surface (or one of the four boxes above it) moving right now? A transition on a PARENT is the case
// that matters: .pinwrap grows its grid row, so the pin inside reports a new size on every frame it is open.
function busy(el) {
  if (!el || !el.getAnimations) return false;
  for (let n = el, i = 0; n && n.nodeType === 1 && i < 4; n = n.parentElement, i++) {
    try { if (n.getAnimations().some(a => a.playState === "running")) return true } catch (_) { }
  }
  return false;
}

// While it moves, a pane runs with the engine's filter off (glass.css: .pl-anim). Re-filtering a backdrop on
// every frame of a pop is what made the pops stutter. The fill and the rim are untouched, so nothing changes
// colour when the motion stops — only the lip starts to bend.
function syncAnim(el) {
  if (!PANE.has(el)) return;
  const b = busy(el);
  el.classList.toggle("pl-anim", b);
  if (b) setTimeout(() => syncAnim(el), 16);
  else scanNow();
}

// A pane that is mid-motion gets no map yet: this waits for it to land, then asks for one scan. Bounded, so a
// surface that never settles cannot keep a loop alive. Timers, not requestAnimationFrame: a tab the compositor
// has stopped drawing still gets its glass when it comes back.
function watch(el) {
  if (el.__plWatch) return;
  let n = 0;
  const step = () => {
    el.__plWatch = (!on || ++n > 120 || !busy(el)) ? 0 : setTimeout(step, 16);
    if (!el.__plWatch) scanNow();
  };
  el.__plWatch = setTimeout(step, 16);
}

function paint(el) {
  // Sizes come from the ResizeObserver, not from the DOM. Reading the box here cost three layout reads per
  // pane per scan, and 5.11 put a pane on every overlay, so the feed's own updates were forcing the page to
  // lay itself out again to answer a question the observer had already answered.
  let w, h;
  const box = el.__plBox;
  if (box) { w = box[0]; h = box[1] }
  else { const r = el.getBoundingClientRect(); w = Math.round(el.offsetWidth || r.width); h = Math.round(el.offsetHeight || r.height) }
  if (w < 4 || h < 4) return;
  const tag = w + "x" + h;
  if (el.__plSize === tag) return;
  // one computed style per size, not one per scan
  if (el.__plRadTag !== tag) {
    el.__plRad = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, h / 2, w / 2);
    el.__plRadTag = tag;
  }
  const rad = el.__plRad;
  // 5.25 — a surface that is arriving, leaving or growing reports a NEW size every frame, and a build is a
  // canvas loop plus two PNG encodes that the next frame throws away. Mid-motion the pane runs on its fill
  // alone and the glass arrives when the motion stops. A size already in the cache costs nothing, so the
  // second open of the same sheet is glass from the first frame.
  const v = el.__plVar !== undefined ? el.__plVar : (el.__plVar = el.matches(".navpill .ind") ? "lens" : "");
  if (busy(el) && Date.now() - (el.__plWait || (el.__plWait = Date.now())) < 1500 && !mapCache.has(keyFor(w, h, rad, v))) { watch(el); return }
  el.__plWait = 0;
  el.__plSize = tag;
  const f = ensureFilter(w, h, rad, v);
  el.style.setProperty("--pl-f", "url(#" + f.id + ")");
  el.style.setProperty("--pl-shade", "url(" + f.shade + ")");
  el.classList.add("pl-glass");
  if (v) el.classList.add("pl-" + v);   // glass.css keys the lens's stronger optics off this
}

// on a lite phone the header icon buttons drop out of the engine: a 40px tinted disc reads as glass and costs
// nothing, and four fewer maps is four fewer canvas loops and eight fewer PNG encodes at boot
const LIST = lite ? SEL.filter(s => !/\.(ib|cartb)$/.test(s)) : SEL;

function scan() {
  if (!on) return;
  const seen = new Set();
  LIST.forEach(s => document.querySelectorAll(s).forEach(el => {
    if (seen.has(el)) return;
    seen.add(el);
    if (!el.__plObs) { el.__plObs = true; ro.observe(el) }
    paint(el);
  }));
  panes = [...seen];
  PANE.clear(); panes.forEach(p => PANE.add(p));
  // drop filters no pane points at any more
  const live = new Set(panes.map(p => (p.style.getPropertyValue("--pl-f").match(/#([^)]+)/) || [])[1]).filter(Boolean));
  [...defs.children].forEach(c => { if (!live.has(c.id)) { c.remove() } });
  [...filters.entries()].forEach(([k, id]) => { if (!live.has(id)) filters.delete(k) });
}

let pend = 0;
// One scan per burst. A frame-aligned scan ran on almost every mutation of the feed, and every scan walks
// fourteen selectors. 90 ms is under the eye and over the burst, so a card arriving still gets its glass
// before it finishes sliding in.
function soon() { if (pend) return; pend = setTimeout(() => { pend = 0; scan() }, 90) }

// A pane that has just stopped moving needs its glass now, not in 90 ms: the pop has landed and the material
// has to be there when it does. A 0 ms timer coalesces a burst of transitionend events into one scan, and
// unlike requestAnimationFrame it still arrives in a tab the compositor has stopped drawing.
let nowQ = 0;
function scanNow() { if (nowQ) return; nowQ = setTimeout(() => { nowQ = 0; scan() }, 0) }

// A transition or animation starting on a pane means its backdrop is about to be re-filtered on every frame
// of that motion: .pl-anim takes the filter off for the duration and the paint waits for the landing.
/* While a scroller moves, the page behind every pane is new on every frame, so each pane would re-filter it on
   every frame — the one cost a fixed dock over a feed cannot avoid while scrolling. The fill is untouched (the
   veil stays put), only the bend pauses, and it comes back 160 ms after the last scroll event. */
let scrollT = 0;
function onScroll() {
  const r = document.documentElement;
  if (!r.classList.contains("lg-scroll")) r.classList.add("lg-scroll");
  clearTimeout(scrollT);
  scrollT = setTimeout(() => r.classList.remove("lg-scroll"), 160);
}

const animH = e => syncAnim(e.target);
const ANIM = ["animationstart", "animationend", "animationcancel", "transitionrun", "transitionend", "transitioncancel"];

/* ------------------------------------------------------------- lifecycle */

export function enable() {
  if (on) return Promise.resolve(true);
  const ok = window.CSS && CSS.supports && (CSS.supports("backdrop-filter", "url(#a)") || CSS.supports("-webkit-backdrop-filter", "url(#a)"));
  if (!ok) return Promise.resolve(false);
  on = true;
  try {
    svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("width", "0"); svg.setAttribute("height", "0");
    svg.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;pointer-events:none";
    defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
    svg.appendChild(defs);
    document.body.appendChild(svg);
    document.documentElement.classList.add("lg-svg");
    // guard: a stale cached glass.css from the old engine paints a rim + veil on the .dock WRAPPER (the
    // "phantom pill" behind Run / Add a print). The wrapper must stay flat, whatever CSS version is loaded.
    guard = document.createElement("style");
    guard.textContent = "html.lg-svg .dock,html.lg-svg .nav{background:none!important;box-shadow:none!important;border:0!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}";
    document.head.appendChild(guard);
    ro = new ResizeObserver(entries => {
      for (const e of entries) {
        const b = e.borderBoxSize ? (e.borderBoxSize[0] || e.borderBoxSize) : null;
        if (b) e.target.__plBox = [Math.round(b.inlineSize), Math.round(b.blockSize)];
        e.target.__plSize = null;
      }
      soon();
    });
    // panes come and go (the cart bar, the page headers, the run pill): rescan on structure changes
    mo = new MutationObserver(soon);
    mo.observe(document.getElementById("app") || document.body, { childList: true, subtree: true });
    addEventListener("resize", soon, { passive: true });
    addEventListener("hashchange", soon);
    addEventListener("scroll", onScroll, { passive: true, capture: true });
    ANIM.forEach(t => document.addEventListener(t, animH, true));
    document.documentElement.classList.toggle("lg-lite", lite);
    scan();
    return Promise.resolve(true);
  } catch (_) {
    disable();
    return Promise.resolve(false);
  }
}

export function disable() {
  on = false;
  if (ro) { try { ro.disconnect() } catch (_) { } ro = null }
  if (mo) { try { mo.disconnect() } catch (_) { } mo = null }
  removeEventListener("resize", soon);
  removeEventListener("hashchange", soon);
  removeEventListener("scroll", onScroll, true);
  clearTimeout(scrollT);
  document.documentElement.classList.remove("lg-lite", "lg-scroll");
  ANIM.forEach(t => document.removeEventListener(t, animH, true));
  clearTimeout(pend); pend = 0;
  clearTimeout(nowQ); nowQ = 0;
  panes.forEach(el => {
    el.classList.remove("pl-glass", "pl-anim");
    if (el.__plWatch) { clearTimeout(el.__plWatch); el.__plWatch = 0 }
    el.style.removeProperty("--pl-f"); el.style.removeProperty("--pl-shade");
    el.classList.remove("pl-lens");
    delete el.__plSize; delete el.__plObs; delete el.__plBox; delete el.__plRad; delete el.__plRadTag; delete el.__plVar;
  });
  panes = [];
  PANE.clear();
  filters.clear();
  document.documentElement.classList.remove("lg-svg");
  if (guard && guard.parentNode) guard.parentNode.removeChild(guard);
  guard = null;
  if (svg && svg.parentNode) svg.parentNode.removeChild(svg);
  svg = defs = null;
}

export function refresh() { if (on) soon() }
export const isOn = () => on;
export const config = cfg;
export const SELECTORS = SEL;
