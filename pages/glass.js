/* PrintLoop · Liquid Glass — the SVG engine (5.9.7).
   ---------------------------------------------------------------------------------------------
   The glass lives ON the surfaces. Every floating thing — the dock, both pills, the tab bar, the
   cart bar, the toast, the sheets, the header discs — carries its own backdrop-filter, so what a
   surface refracts is the page actually behind it. There is no second layer drawing a picture of
   the page: a nested pill refracts its dock's glass, which refracts the feed, in that order, the
   way stacked glass does. (5.9.6 did the opposite — one canvas drew every pane from a snapshot and
   the buttons were holes cut in it, which is why text read through the labels.)

   Per surface, one filter:
     · a small gaussian first, so the backdrop is a wash and not readable text under a label;
     · a rounded-rect SDF displacement map, strongest at the rim and exactly zero in the middle,
       sampled INWARD so the rim never pulls transparent pixels into the surface;
     · three feDisplacementMap passes at staggered scales, each isolated to one channel with
       feColorMatrix and recombined with feBlend screen — that is the fringe;
     · a specular that follows the finger through two CSS custom properties, written once per
       frame. Filter attributes are never animated: that rebuilds the graph 60 times a second.
   The map is rebuilt only when a surface changes size, and cached by size.

   Tuning, in `cfg`:
     edges look inverted → flip `sign` (the `128 -` / `128 +` in makeMap)
     too wobbly          → strength 10
     rainbow too loud    → dispersion 0.1
     cheap phone         → dispersion 0 (one pass instead of three); this also happens by itself
                           when frames run long */

const SEL = [
  ".dock",                          // the dock bar
  ".dock .runpair",                 // Run pill
  ".dock .pill.main",               // Add a print
  ".navpill",                       // tab bar
  ".cartbar",                       // cart bar
  "#toast",                         // toast
  "#sheet",                         // Add Print sheet
  "#pgtodo .sheet",                 // To-Do sheets
  '#app>.top [data-act="theme"]',   // header moon button
  ".page .top .ib",                 // page header discs
  ".page .top .cartb"
];
const MAX_PANES = 12;

const cfg = {
  strength: 24,     // px of bend at the rim — this is the displacement you can see
  dispersion: 0.30, // how far the R and B taps sit from the G tap — this is the fringe
  bevel: 26,        // px over which the rim ramps back to flat. Tight: the bend lives at the edge,
                    // the middle stays flat so a label has somewhere quiet to sit
  blur: 3,          // stdDeviation of the diffusion pass, CSS px. Enough to turn the text behind a
                    // button into a wash, not enough to milk the surface out
  sign: 1           // flip to -1 when the edges read inside-out
};

let on = false, raf = 0, dirty = true, lightX = 0.5, lightY = 0;
let svg = null, defs = null, ro = null, mo = null, moTimer = 0;
let panes = [], mapCache = new Map(), degraded = false;
let frames = 0, lastT = 0, slow = 0;

/* ------------------------------------------------------------ the map (SDF) */

function sdRR(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r, qy = Math.abs(py) - by + r;
  const ax = Math.max(qx, 0), ay = Math.max(qy, 0);
  return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - r;
}

function makeMap(w, h, radius, bevel) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cw = Math.max(2, Math.round(w * dpr)), chh = Math.max(2, Math.round(h * dpr));
  const key = cw + "x" + chh + ":" + radius.toFixed(1) + ":" + bevel.toFixed(1);
  const hit = mapCache.get(key);
  if (hit) return hit;

  const cv = document.createElement("canvas");
  cv.width = cw; cv.height = chh;
  const ctx = cv.getContext("2d");
  const img = ctx.createImageData(cw, chh);
  const data = img.data;
  const bx = cw / 2, by = chh / 2;
  const r = Math.max(0, Math.min(radius * dpr, Math.min(cw, chh) / 2));
  const bev = Math.max(1, bevel * dpr);

  for (let y = 0; y < chh; y++) {
    for (let x = 0; x < cw; x++) {
      const px = x + 0.5 - bx, py = y + 0.5 - by;
      const sd = sdRR(px, py, bx, by, r);          // negative inside
      // outward normal from the SDF gradient (1px central difference)
      const gx = sdRR(px + 1, py, bx, by, r) - sdRR(px - 1, py, bx, by, r);
      const gy = sdRR(px, py + 1, bx, by, r) - sdRR(px, py - 1, bx, by, r);
      const gl2 = Math.hypot(gx, gy) || 1;
      const nx = gx / gl2, ny = gy / gl2;

      // 0 at the rim, 1 in the middle: the centre is displaced by exactly nothing
      const t = Math.max(0, Math.min(1, -sd / bev));
      const fall = (1 - t) * (1 - t);

      // Encode the normal, normalised — not the displacement in pixels. feDisplacementMap's scale is
      // in CSS px, so baking strength*dpr into the map made the real offset strength²*dpr/255, which
      // saturates to 0/255 (a hard step) and changes with the screen. 126 keeps it inside the range,
      // and `scale` in the filter is then literally "px of bend at the rim".
      const dx = nx * fall * 126;
      const dy = ny * fall * 126;
      const i = (y * cw + x) * 4;
      data[i] = Math.max(0, Math.min(255, 128 - cfg.sign * dx));
      data[i + 1] = Math.max(0, Math.min(255, 128 - cfg.sign * dy));
      data[i + 2] = 128;
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // a hard SDF edge shows as a stair-step ring; one small blur costs nothing and happens once
  let out = cv;
  try {
    const soft = document.createElement("canvas");
    soft.width = cw; soft.height = chh;
    const sc = soft.getContext("2d");
    sc.filter = "blur(" + (1.2 * dpr).toFixed(1) + "px)";
    sc.drawImage(cv, 0, 0);
    out = soft;
  } catch (_) { }

  const url = out.toDataURL("image/png");
  if (mapCache.size > 32) mapCache.clear();
  mapCache.set(key, url);
  return url;
}

/* --------------------------------------------------------------- filter graph */

function filterFor(i, w, h, radius) {
  const id = "pl-lg-" + i;
  const url = makeMap(w, h, radius, cfg.bevel);
  const s = cfg.strength;
  const d = degraded ? 0 : cfg.dispersion;

  let body = '<feImage href="' + url + '" xlink:href="' + url + '" x="0" y="0" width="' + w +
    '" height="' + h + '" preserveAspectRatio="none" result="map"/>';

  // diffuse first: a label has to win against whatever is behind it
  let src = "SourceGraphic";
  if (cfg.blur > 0) {
    body += '<feGaussianBlur in="SourceGraphic" stdDeviation="' + cfg.blur + '" result="soft"/>';
    src = "soft";
  }

  if (d > 0) {
    const passes = [
      { scale: (s * (1 + d)).toFixed(2), keep: "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0", r: "R" },
      { scale: s.toFixed(2), keep: "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0", r: "G" },
      { scale: (s * (1 - d)).toFixed(2), keep: "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0", r: "B" }
    ];
    passes.forEach((p, k) => {
      body += '<feDisplacementMap in="' + src + '" in2="map" scale="' + p.scale +
        '" xChannelSelector="R" yChannelSelector="G" result="d' + k + '"/>';
      body += '<feColorMatrix in="d' + k + '" type="matrix" values="' + p.keep + '" result="' + p.r + '"/>';
    });
    body += '<feBlend in="R" in2="G" mode="screen" result="RG"/><feBlend in="RG" in2="B" mode="screen"/>';
  } else {
    // one pass, no fringe: the cheap-phone and long-frame path
    body += '<feDisplacementMap in="' + src + '" in2="map" scale="' + s.toFixed(2) +
      '" xChannelSelector="R" yChannelSelector="G"/>';
  }

  const f = document.createElementNS("http://www.w3.org/2000/svg", "filter");
  f.setAttribute("id", id);
  f.setAttribute("x", "0"); f.setAttribute("y", "0");
  f.setAttribute("width", "100%"); f.setAttribute("height", "100%");
  f.setAttribute("filterUnits", "userSpaceOnUse");
  f.setAttribute("primitiveUnits", "userSpaceOnUse");
  f.setAttribute("color-interpolation-filters", "sRGB");
  f.innerHTML = body;
  return f;
}

/* ------------------------------------------------------------------ lifecycle */

function buildSvg() {
  svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "pl-lg-defs");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;pointer-events:none";
  defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
  svg.appendChild(defs);
  document.body.appendChild(svg);
}

function paint(i, el, w, h) {
  const rad = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
  const f = filterFor(i, w, h, Math.min(rad, h / 2));
  const old = defs.querySelector("#pl-lg-" + i);
  if (old) defs.replaceChild(f, old); else defs.appendChild(f);
  el.style.setProperty("--pl-f", "url(#pl-lg-" + i + ")");
  el.classList.add("pl-glass");
}

function layout() {
  if (!on) return;
  const live = [];
  for (let i = 0; i < SEL.length && live.length < MAX_PANES; i++) {
    let nodes;
    try { nodes = document.querySelectorAll(SEL[i]) } catch (_) { continue }
    for (let n = 0; n < nodes.length && live.length < MAX_PANES; n++) {
      const el = nodes[n];
      if (live.includes(el)) continue;
      // measure instead of asking offsetParent: the sheet and the toast live in the top layer and are
      // position:fixed, which makes offsetParent null even while they are on screen
      const r0 = el.getBoundingClientRect();
      if (r0.width < 2 || r0.height < 2) continue;
      live.push(el);
    }
  }
  // anything that stopped being a surface loses its filter
  panes.forEach(el => { if (!live.includes(el)) unpaint(el) });
  panes = live;

  live.forEach((el, i) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    const now = Math.round(r.width) + "x" + Math.round(r.height) + ":" + (degraded ? 1 : 0);
    if (el.__plSize !== now) {
      el.__plSize = now;
      paint(i, el, Math.round(r.width), Math.round(r.height));
    }
  });
  // a surface that changed position under a new index needs its filter id back
  live.forEach((el, i) => {
    if (el.style.getPropertyValue("--pl-f") !== "url(#pl-lg-" + i + ")") {
      const r = el.getBoundingClientRect();
      if (r.width >= 2 && r.height >= 2) { el.__plSize = null; paint(i, el, Math.round(r.width), Math.round(r.height)) }
    }
  });
}

function unpaint(el) {
  el.classList.remove("pl-glass");
  el.style.removeProperty("--pl-f");
  delete el.__plSize;
}

function frame(ts) {
  raf = requestAnimationFrame(frame);
  // frame budget: three displacement passes on five surfaces is fine on a mid-range Android and
  // not on a 2019 one. If the median frame is long, drop to one pass for the rest of the session.
  if (lastT) {
    const dt = ts - lastT;
    if (dt > 22) slow++;
    if (++frames >= 90) {
      if (!degraded && slow > 55) { degraded = true; panes.forEach(el => { el.__plSize = null }); layout() }
      frames = 0; slow = 0;
    }
  }
  lastT = ts;
  if (!dirty) return;
  dirty = false;
  // only CSS custom properties move: animating the filter would rebuild the graph every frame
  const r = document.documentElement.style;
  r.setProperty("--pl-lx", (lightX * 100).toFixed(2) + "%");
  r.setProperty("--pl-ly", (lightY * 100).toFixed(2) + "%");
}

function pointer(e) {
  const t = e.touches && e.touches[0];
  lightX = (t ? t.clientX : e.clientX) / Math.max(1, innerWidth);
  lightY = (t ? t.clientY : e.clientY) / Math.max(1, innerHeight);
  dirty = true;
}

function scheduleLayout() {
  if (moTimer) return;
  moTimer = setTimeout(() => { moTimer = 0; layout(); dirty = true }, 180);
}

export function enable() {
  if (on) return Promise.resolve(true);
  // backdrop-filter: url(#…) is Chromium-only. Anywhere else this is a quiet no, and glass.css
  // carries the surfaces on tint alone (html.lg-fb).
  const ok = (window.CSS && CSS.supports && (CSS.supports("backdrop-filter", "url(#pl-lg-0)") ||
    CSS.supports("-webkit-backdrop-filter", "url(#pl-lg-0)")));
  if (!ok) return Promise.resolve(false);

  on = true;
  try {
    buildSvg();
    document.documentElement.classList.add("lg-svg");
    layout();
    ro = new ResizeObserver(scheduleLayout);
    panes.forEach(el => ro.observe(el));
    // a surface that appears later (the toast, a sheet, a page header) has to pick up a filter
    mo = new MutationObserver(scheduleLayout);
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "style", "open", "hidden"] });
    addEventListener("pointermove", pointer, { passive: true });
    addEventListener("touchmove", pointer, { passive: true });
    addEventListener("resize", scheduleLayout, { passive: true });
    addEventListener("hashchange", scheduleLayout);
    // a dialog or a popover opening fires `toggle` and changes no attribute: the sheet and the toast
    // would otherwise sit there as flat fills with no glass
    addEventListener("toggle", scheduleLayout, true);
    raf = requestAnimationFrame(frame);
    return Promise.resolve(true);
  } catch (_) {
    disable();
    return Promise.resolve(false);
  }
}

export function disable() {
  on = false;
  cancelAnimationFrame(raf);
  if (ro) { try { ro.disconnect() } catch (_) { } ro = null }
  if (mo) { try { mo.disconnect() } catch (_) { } mo = null }
  if (moTimer) { clearTimeout(moTimer); moTimer = 0 }
  removeEventListener("pointermove", pointer);
  removeEventListener("touchmove", pointer);
  removeEventListener("resize", scheduleLayout);
  removeEventListener("hashchange", scheduleLayout);
  removeEventListener("toggle", scheduleLayout, true);
  panes.forEach(unpaint);
  panes = [];
  document.documentElement.classList.remove("lg-svg");
  if (svg && svg.parentNode) svg.parentNode.removeChild(svg);
  svg = defs = null;
  degraded = false; frames = 0; slow = 0; lastT = 0;
}

export function refresh() { if (on) { panes.forEach(el => { el.__plSize = null }); layout(); dirty = true } }

export const isOn = () => on;
export const isDegraded = () => degraded;
