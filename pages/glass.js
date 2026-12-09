/* PrintLoop · Liquid Glass — SVG engine (the fallback, 5.9.6).
   ---------------------------------------------------------------------------------------------
   Same four surfaces as the WebGL2 layer, built from what every Chromium ships: one generated
   displacement map and a filter graph that runs on the browser's own backdrop.

   · Edge bending — the map comes from a rounded-rect SDF: displacement is strongest at the rim and
     exactly zero in the middle, and it is sampled INWARD so the edges never pull transparent pixels
     into the pane (the "hollow rim" every naive displacement map has).
   · Dispersion — three feDisplacementMap passes at staggered scales, each isolated to one channel
     with feColorMatrix and recombined with feBlend screen. One pass has no fringe; three separate
     taps have three.
   · Specular rim — follows the pointer through two CSS custom properties, written once per frame in
     one rAF loop. SVG filter attributes are never animated: that re-runs the whole graph per frame.
   · The map is rebuilt only when a pane changes size, and cached by size.

   Tuning, in `cfg` below:
     edges look inverted  → flip `sign` (that is the `128 -` / `128 +` in makeMap)
     too wobbly           → strength 10
     rainbow fringe loud  → dispersion 0.1
     cheap phone          → dispersion 0 (one pass instead of three) */


const cfg = {
  strength: 20,     // displacement, px at the rim
  dispersion: 0.2,  // how far the R and B taps sit from the G tap
  radius: -1,       // -1 = take the element's own border-radius
  bevel: 26,        // px over which the rim ramps back to flat
  sign: 1           // flip to -1 when the edges read inside-out
};

let on = false, raf = 0, dirty = true, lightX = 0.5, lightY = 0;
let svg = null, defs = null;
let panes = [], ro = null, mapCache = new Map();

/* ------------------------------------------------------------ the map (SDF) */

function sdRR(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r, qy = Math.abs(py) - by + r;
  const ax = Math.max(qx, 0), ay = Math.max(qy, 0);
  return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - r;
}

function makeMap(w, h, radius, bevel, strength) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cw = Math.max(2, Math.round(w * dpr)), chh = Math.max(2, Math.round(h * dpr));
  const key = cw + "x" + chh + ":" + radius.toFixed(1) + ":" + bevel.toFixed(1) + ":" + strength;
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

      // 0 at the rim, 1 at the middle: the centre gets no displacement at all
      const t = Math.max(0, Math.min(1, -sd / bev));
      const fall = (1 - t) * (1 - t);

      // encoded so the filter samples INWARD: 128 - outward = inward
      const dx = nx * fall * strength * dpr;
      const dy = ny * fall * strength * dpr;
      const i = (y * cw + x) * 4;
      data[i] = Math.max(0, Math.min(255, 128 - cfg.sign * dx));
      data[i + 1] = Math.max(0, Math.min(255, 128 - cfg.sign * dy));
      data[i + 2] = 128;
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // a hard SDF edge shows as a stair-step ring; one small blur costs nothing and is done once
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
  if (mapCache.size > 24) mapCache.clear();
  mapCache.set(key, url);
  return url;
}

/* --------------------------------------------------------------- filter graph */

function filterFor(i, w, h, radius) {
  const id = "pl-lg-" + i;
  const url = makeMap(w, h, radius, cfg.bevel, cfg.strength);
  const s = cfg.strength;
  const d = cfg.dispersion;
  const passes = d > 0
    ? [
      { scale: (s * (1 + d)).toFixed(2), keep: "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0", r: "R" },
      { scale: s.toFixed(2), keep: "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0", r: "G" },
      { scale: (s * (1 - d)).toFixed(2), keep: "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0", r: "B" }
    ]
    : [{ scale: s.toFixed(2), keep: "", r: "one" }];

  let body = '<feImage href="' + url + '" xlink:href="' + url + '" x="0" y="0" width="' + w +
    '" height="' + h + '" preserveAspectRatio="none" result="map"/>';
  let prev = "";
  passes.forEach((p, k) => {
    body += '<feDisplacementMap in="SourceGraphic" in2="map" scale="' + p.scale +
      '" xChannelSelector="R" yChannelSelector="G" result="d' + k + '"/>';
    if (p.keep) body += '<feColorMatrix in="d' + k + '" type="matrix" values="' + p.keep + '" result="' + p.r + '"/>';
    else body += '<feOffset in="d' + k + '" result="one"/>';
  });
  if (d > 0) body += '<feBlend in="R" in2="G" mode="screen" result="RG"/><feBlend in="RG" in2="B" mode="screen"/>';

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

let uid = 0;
function paint(_i, el, w, h) {
  const i = el.__plId || (el.__plId = ++uid);   // one filter per element, whatever its place in the list
  const rad = cfg.radius >= 0 ? cfg.radius : (parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0);
  const f = filterFor(i, w, h, Math.min(rad, h / 2));
  const old = defs.querySelector("#pl-lg-" + i);
  if (old) defs.replaceChild(f, old); else defs.appendChild(f);
  el.style.setProperty("--pl-f", "url(#pl-lg-" + i + ")");
  el.classList.add("pl-glass");
}

function layout() {
  if (!on) return;
  const live = findPanes();   // whatever buttons and docks are on screen now (glass-panes.js)
  // a control that left the list stops wearing the glass: otherwise it keeps a stale filter and blur
  panes.forEach(el => { if (!live.includes(el)) { el.classList.remove("pl-glass"); el.style.removeProperty("--pl-f"); el.__plSize = "";
    const f = defs && defs.querySelector("#pl-lg-" + el.__plId); if (f) f.remove() } });
  live.forEach((el, i) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    const prev = el.__plSize;
    const now = Math.round(r.width) + "x" + Math.round(r.height);
    if (prev !== now) { el.__plSize = now; paint(i, el, Math.round(r.width), Math.round(r.height)) }
  });
  panes = live;
}

function frame() {
  raf = requestAnimationFrame(frame);
  if ((++frames & 7) === 0) layout();   // controls appear, hide and slide without telling anyone
  if (!dirty) return;
  dirty = false;
  // only CSS custom properties move: animating the filter itself would rebuild the graph every frame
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

import { findPanes, clearPanes } from "./glass-panes.js";
let frames = 0;
export function enable() {
  if (on) return Promise.resolve(true);
  // backdrop-filter: url(#…) is Chromium-only. Anywhere else this is a quiet no: glass.css then
  // carries the surfaces on tint and rim alone.
  const ok = (window.CSS && CSS.supports && (CSS.supports("backdrop-filter", "url(#pl-lg-0)") ||
    CSS.supports("-webkit-backdrop-filter", "url(#pl-lg-0)")));
  if (!ok) return Promise.resolve(false);

  on = true;
  try {
    buildSvg();
    document.documentElement.classList.add("lg-svg");
    layout();
    ro = new ResizeObserver(() => { layout(); dirty = true });
    panes.forEach(el => ro.observe(el));
    addEventListener("pointermove", pointer, { passive: true });
    addEventListener("touchmove", pointer, { passive: true });
    addEventListener("resize", layout, { passive: true });
    addEventListener("hashchange", layout);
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
  removeEventListener("pointermove", pointer);
  removeEventListener("touchmove", pointer);
  removeEventListener("resize", layout);
  removeEventListener("hashchange", layout);
  panes.forEach(el => {
    el.classList.remove("pl-glass");
    el.style.removeProperty("--pl-f");
    delete el.__plSize;
  });
  panes = [];
  clearPanes();
  document.documentElement.classList.remove("lg-svg");
  if (svg && svg.parentNode) svg.parentNode.removeChild(svg);
  svg = defs = null;
}

export function refresh() { if (on) { layout(); dirty = true } }

export const isOn = () => on;
