/* PrintLoop · Liquid Glass — WebGL2 engine, second build (5.9.9).
   ---------------------------------------------------------------------------------------------
   One fixed, full-viewport canvas under the floating controls. The real buttons keep their taps and
   their labels sit on top; the canvas paints what is behind them.

   What went wrong in the first build, and what each fix is:

   1. THE PANES WERE WINDOWS. A 16% veil let the feed read through, so card text sat under the word
      "Run" and the accent button went tan over a warm card. A surface is a MATERIAL now: the core
      shows a deeply diffused backdrop, the rim shows a sharp one, and the two are mixed by distance
      from the edge. The blur is what makes a label win — not a coat of white, which is what turned
      the per-element build cloudy.

   2. THE DISPERSION HAD NOWHERE TO SHOW. Blurring everything killed the fringe. Sharp sampling is
      kept in the rim band, where the bevel actually bends light, so the spectral taps have edges to
      split.

   3. THE PANES DID NOT TRACK THEIR BUTTONS. Rects were measured on resize only, so a page transition
      left a mask behind at the old position. Every pane is now measured inside the same rAF that
      draws — six getBoundingClientRect calls, no forced layout — and the mask follows the button
      wherever it goes, mid-transition included.

   4. A PAGE SWITCH LEFT A PICTURE OF THE LAST PAGE. A snapshot is of one scroll container. On a page
      change the canvas is cleared the same frame, nothing paints until the new snapshot lands, and
      the new one is taken after the transition settles. Scroll is a uniform, never a re-snapshot.

   The optics, unchanged and correct: rounded-rect SDF, convex bevel, normal from the SDF gradient,
   GLSL refract() with a real IOR, offset = refracted.xy / -refracted.z * thickness, seven spectral
   taps normalised against a weight curve, Fresnel rim, pointer specular, dither, fwidth() AA. */

const DPR_MAX = 2;
const DPR_MIN = 1.5;
const TILE_H = 4096;
const MAX_LAYERS = 6;
const MAX_PIXELS = 26e6;

// Surfaces that live under the canvas (z-index 2+). Sheets are dialogs in the top layer, above the
// canvas, so they stay on CSS tint — the canvas can never paint over one.
/* The controls themselves, never the containers that hold them. ".dock" used to be in this list,
   which painted one rounded slab across the whole bar — the giant off-centre button — and on the
   To-Do page matched a full-bleed gradient wrapper instead of the composer. */
const PANE_SELECTORS = [
  ".dock .runpair",
  ".dock .pill.main",
  "#pgtodo .dock-in",
  ".navpill",
  ".cartbar",
  '.top [data-act="theme"]',
  ".page .top .ib",
  ".page .top .cartb"
];
const MAX_PANES = 8;

/* ------------------------------------------------------------------ shaders */

const VERT = `#version 300 es
void main(){
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
precision highp sampler2DArray;

uniform sampler2DArray uBg, uBlur;
uniform sampler2D uUi, uUiBlur;      // the app itself, flat: the backdrop for panes the feed is not under
uniform vec2  uAppOrigin, uAppSize;  // canvas px
uniform float uUiMode;               // 1.0 = sample the app, 0.0 = sample the scroller
uniform vec2  uTexSize;      // snapshot px (w, h)
uniform float uTileH;        // snapshot px per texture-array layer
uniform vec2  uFeedOrigin;   // canvas px, top-left of the scroller's viewport
uniform float uDpr;
uniform float uScroll;       // CSS px
uniform float uTexScale;     // snapshot px per CSS px
uniform vec2  uRectC, uRectH;// glass centre, half-size (canvas px)
uniform float uRadius, uBevel, uThick, uIOR, uDisp, uFrost, uSign, uCore;
uniform vec2  uLight;        // canvas px, GL orientation
uniform float uCanvasH;      // canvas px
uniform vec3  uFlat;         // colour behind a pane that sits on flat chrome
uniform float uFlatMix;      // 1.0 = ignore the snapshot, the backdrop is a solid
out vec4 o;

float sdRR(vec2 p, vec2 b, float r){
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

/* gl_FragCoord.y counts from the bottom of the framebuffer and every DOM rectangle counts from the
   top, so the flip belongs here, once, on the fragment — not on the texture. */
vec3 uvAt(vec2 dPx){
  vec2 f = vec2(gl_FragCoord.x, uCanvasH - gl_FragCoord.y);
  vec2 css = (f + dPx - uFeedOrigin) / uDpr + vec2(0.0, uScroll);
  vec2 sp  = css * uTexScale;
  sp.y = clamp(sp.y, 0.0, uTexSize.y - 1.0);
  sp.x = clamp(sp.x, 0.0, uTexSize.x - 1.0);
  float ly = clamp(floor(sp.y / uTileH), 0.0, 15.0);
  float inY = sp.y - ly * uTileH;
  return vec3(clamp(vec2(sp.x / uTexSize.x, inY / uTileH), vec2(0.0006), vec2(0.9994)), ly);
}

vec3 sampleBg(vec2 dPx, float soft){
  vec3 sharp, blur;
  if (uUiMode > 0.5){
    vec2 f = vec2(gl_FragCoord.x, uCanvasH - gl_FragCoord.y);
    vec2 uv = clamp((f + dPx - uAppOrigin) / uAppSize, vec2(0.0006), vec2(0.9994));
    uv.y = 1.0 - uv.y;
    sharp = texture(uUi, uv).rgb;
    blur  = texture(uUiBlur, uv).rgb;
  } else {
    vec3 uv = uvAt(dPx);
    sharp = texture(uBg,   vec3(uv.xy, uv.z)).rgb;
    blur  = texture(uBlur, vec3(uv.xy, uv.z)).rgb;
  }
  return mix(sharp, blur, soft);
}

void main(){
  vec2 frag = gl_FragCoord.xy;
  vec2 p = frag - uRectC;
  float sd = sdRR(p, uRectH, uRadius);
  // The gradient of a distance field is its unit normal, and the hardware hands it over for free.
  // Four extra sdRR evaluations per fragment — the old way — was the most expensive thing here.
  vec2 grad = vec2(dFdx(sd), dFdy(sd));
  float aa = max(length(grad), 1e-4);
  float mask = 1.0 - smoothstep(-aa, aa, sd);
  if (mask < 0.001) { o = vec4(0.0); return; }
  vec2 n2 = normalize(grad + 1e-5);

  // 1 at the rim, 0 once we are uBevel inside: the lens lives in this band
  float rim = 1.0 - smoothstep(0.0, uBevel, -sd);

  // convex bevel: the surface tilts hard at the rim and is flat in the middle
  float t = clamp(-sd / uBevel, 0.0, 1.0);
  float x = 1.0 - t;
  float slope = min(x / sqrt(max(1.0 - x * x, 0.04)), 3.0) * step(0.001, x);
  vec3 N = normalize(vec3(n2 * slope, 1.0));

  // seven taps, each a slightly different IOR, weighted along a spectrum curve and normalised.
  // Sampled SHARP: a fringe only exists where there is an edge to split.
  vec3 acc = vec3(0.0), wsum = vec3(0.0);
  for (int i = 0; i < 7; i++){
    float k = float(i) / 6.0;
    float ior = uIOR + (k - 0.5) * uDisp;
    vec3 r = refract(vec3(0.0, 0.0, -1.0), N, 1.0 / ior);
    vec2 off = uSign * r.xy / max(-r.z, 0.2) * uThick;
    vec3 w = vec3(1.0 - k, 1.0 - abs(2.0 * k - 1.0), k);
    acc += sampleBg(vec2(off.x, -off.y), 0.0) * w;   // lookup is top-down, the normal is GL-up
    wsum += w;
  }
  vec3 lens = acc / wsum;

  // the body of the surface: deeply diffused, which is what keeps a label readable
  vec3 body = sampleBg(vec2(0.0), 1.0);

  // rim shows the lens, core shows the body, the blend happens over the bevel
  vec3 col = mix(body, lens, rim);

  // Fresnel rim, a fixed key light through Blinn-Phong, and the pointer highlight on top
  float fres = pow(1.0 - clamp(N.z, 0.0, 1.0), 3.0);
  vec3 Lk = normalize(vec3(-0.35, -0.60, 0.72));      // upper left, slightly in front
  vec3 Hk = normalize(Lk + vec3(0.0, 0.0, 1.0));
  float key = pow(max(dot(N, Hk), 0.0), 48.0);        // 48 = glossiness of the lip
  vec2 Lp = normalize(uLight - frag);
  float follow = pow(max(dot(n2, -Lp), 0.0), 14.0) * fres;
  col += fres * 0.30 + key * 0.55 + follow * 0.70;

  col = mix(col, uFlat, uFlatMix);                     // kept at 0: every pane has a real backdrop now
  col += (hash(frag) - 0.5) / 255.0;                   // dither: kills 8-bit banding
  o = vec4(col * mask, mask);                          // premultiplied, matching the context
}`;

/* ------------------------------------------------------- snapshot rasteriser */

const STYLE_PROPS = [
  "position", "left", "top", "right", "bottom", "width", "height", "minWidth", "minHeight",
  "maxWidth", "maxHeight", "margin", "padding", "display", "flex", "flexDirection", "flexWrap",
  "flexGrow", "flexShrink", "flexBasis", "alignItems", "alignSelf", "justifyContent", "gap",
  "rowGap", "columnGap", "gridTemplateColumns", "gridTemplateRows", "gridColumn", "gridRow",
  "boxSizing", "overflow", "overflowX", "overflowY", "fontFamily", "fontSize", "fontWeight",
  "fontStyle", "lineHeight", "letterSpacing", "textAlign", "textDecoration", "textTransform",
  "whiteSpace", "wordBreak", "overflowWrap", "color", "background", "backgroundColor",
  "backgroundImage", "backgroundSize", "backgroundPosition", "backgroundRepeat", "border",
  "borderTop", "borderRight", "borderBottom", "borderLeft", "borderRadius", "borderColor",
  "borderWidth", "borderStyle", "boxShadow", "opacity", "transform", "transformOrigin",
  "mixBlendMode", "visibility", "listStyle", "verticalAlign", "textOverflow", "fontVariantNumeric",
  "aspectRatio", "objectFit"
];

let fontCss = "";

function readFont() {
  if (fontCss) return Promise.resolve(fontCss);
  return fetch("fonts/instrument-sans-latin.woff2")
    .then(r => r.ok ? r.blob() : Promise.reject(0))
    .then(b => new Promise(res => {
      const fr = new FileReader();
      fr.onload = () => {
        const b64 = String(fr.result).split(",")[1] || "";
        fontCss = '@font-face{font-family:"Instrument Sans";font-style:normal;font-weight:400 700;' +
          'src:url(data:font/woff2;base64,' + b64 + ') format("woff2")}';
        res(fontCss);
      };
      fr.onerror = () => res("");
      fr.readAsDataURL(b);
    }))
    .catch(() => "");
}

function inline(el, src) {
  const cs = getComputedStyle(src);
  let css = "";
  for (let i = 0; i < STYLE_PROPS.length; i++) {
    const k = STYLE_PROPS[i];
    const v = cs.getPropertyValue(k.replace(/[A-Z]/g, c => "-" + c.toLowerCase()));
    if (!v || v === "none" || v === "normal" || v === "auto") continue;
    css += k.replace(/[A-Z]/g, c => "-" + c.toLowerCase()) + ":" + v + ";";
  }
  // never bake a blur into the snapshot: the snapshot is what the glass refracts
  css += "backdrop-filter:none;-webkit-backdrop-filter:none;transition:none;animation:none;";
  el.setAttribute("style", css);
}

function inlineTree(clone, src) {
  inline(clone, src);
  const a = clone.children, b = src.children;
  for (let i = 0; i < a.length && i < b.length; i++) inlineTree(a[i], b[i]);
}

function toImage(node, w, h) {
  return readFont().then(font => {
    const holder = document.createElement("div");
    holder.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
    holder.style.cssText = "margin:0;padding:0;width:" + w + "px;height:" + h + "px;overflow:hidden;";
    if (font) {
      const st = document.createElement("style");
      st.textContent = font;
      holder.appendChild(st);
    }
    holder.appendChild(node);
    const xml = new XMLSerializer().serializeToString(holder);
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '">' +
      '<foreignObject width="100%" height="100%">' + xml + "</foreignObject></svg>";
    const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    return new Promise((res, rej) => {
      const img = new Image();
      img.decoding = "sync";
      img.onload = () => res(img);
      img.onerror = () => rej(new Error("snapshot decode failed"));
      img.src = url;
    });
  });
}

/* Dual-Kawase, six passes: down to an eighth and back. Three levels, because the body of the glass
   has to lose the text behind it — a quarter-size blur leaves it legible and it fights the label. */
function kawase(src, w, h) {
  const mk = (ww, hh) => { const c = document.createElement("canvas"); c.width = Math.max(1, ww | 0); c.height = Math.max(1, hh | 0); return c };
  const ctxOf = c => { const x = c.getContext("2d"); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high"; return x };
  const a = mk(w >> 1, h >> 1), b = mk(w >> 2, h >> 2), c3 = mk(w >> 3, h >> 3);
  const ac = ctxOf(a), bc = ctxOf(b), cc = ctxOf(c3);
  ac.drawImage(src, 0, 0, a.width, a.height);
  bc.drawImage(a, 0, 0, b.width, b.height);
  cc.drawImage(b, 0, 0, c3.width, c3.height);
  const u2 = mk(w >> 2, h >> 2), u1 = mk(w >> 1, h >> 1), out = mk(w, h);
  const u2c = ctxOf(u2), u1c = ctxOf(u1), oc = ctxOf(out);
  u2c.drawImage(c3, 0, 0, u2.width, u2.height);
  u1c.drawImage(u2, 0, 0, u1.width, u1.height);
  oc.drawImage(u1, 0, 0, w, h);
  return out;
}

/* --------------------------------------------------------------- GL plumbing */

let gl = null, canvas = null, prog = null, U = {}, bgTex = null, blurTex = null;
let lastError = null;
let ready = false, lost = false, enabled = false, dpr = 1;
let scroller = null, panes = [], raf = 0, lastScroll = -1, dirty = true, tick = 0;
let tex = { w: 0, h: 0, scale: 1, layers: 0, tileH: TILE_H };
let sharpCv = null, blurCv = null, sharpCtx = null;
let light = { x: 0, y: 0 };
let frameTimes = [], lowDpr = false;
let snapBusy = false, snapAgain = false, moving = 0;
let uiTex = null, uiBlurTex = null, uiCv = null, uiReady = false, uiBusy = false;
let bgRgb = [15, 17, 21];
let appBox = { x: 0, y: 0, w: 1, h: 1 };
let feedBox = { x: 0, y: 0, w: 0, h: 0 };
const radCache = new WeakMap();

const cfg = { ior: 1.46, disp: 0.06, thick: 20, bevel: 12, frost: 0.55, core: 0.9, sign: 1 };

function readPageBg() {
  const m = getComputedStyle(document.body).backgroundColor.match(/\d+(\.\d+)?/g);
  if (m && m.length >= 3) bgRgb = [Number(m[0]), Number(m[1]), Number(m[2])];
  return bgRgb;
}

/* 1x1 of the page colour. A pane is never black and never blank: before the first shot lands it
   reads as frosted page, which is what the surface would look like with no glass on it at all. */
function flatTex() {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE,
    new Uint8Array([bgRgb[0], bgRgb[1], bgRgb[2], 255]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

function upload2D(cv) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.generateMipmap(gl.TEXTURE_2D);
  return t;
}

function compile(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s);
    gl.deleteShader(s);
    throw new Error("shader: " + log);
  }
  return s;
}

function initGL() {
  canvas = document.createElement("canvas");
  canvas.id = "plglass";
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:1";
  const attrs = {
    alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false,
    preserveDrawingBuffer: false, powerPreference: "high-performance"
  };
  gl = canvas.getContext("webgl2", attrs);
  if (!gl) throw new Error("no webgl2");

  const v = compile(gl.VERTEX_SHADER, VERT);
  const f = compile(gl.FRAGMENT_SHADER, FRAG);
  prog = gl.createProgram();
  gl.attachShader(prog, v); gl.attachShader(prog, f); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error("link: " + gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.BLEND);

  const names = ["uBg", "uBlur", "uTexSize", "uTileH", "uFeedOrigin", "uDpr", "uScroll", "uTexScale",
    "uRectC", "uRectH", "uRadius", "uBevel", "uThick", "uIOR", "uDisp", "uFrost", "uSign", "uCore",
    "uLight", "uFlat", "uFlatMix", "uCanvasH", "uUi", "uUiBlur", "uAppOrigin", "uAppSize", "uUiMode"];
  U = {};
  names.forEach(n => { U[n] = gl.getUniformLocation(prog, n) });
  gl.uniform1i(U.uBg, 0);
  gl.uniform1i(U.uBlur, 1);
  gl.uniform1i(U.uUi, 2);
  gl.uniform1i(U.uUiBlur, 3);

  canvas.addEventListener("webglcontextlost", e => { e.preventDefault(); lost = true });
  canvas.addEventListener("webglcontextrestored", () => { lost = false; ready = false; boot() });

  document.body.appendChild(canvas);
  sizeCanvas();
  readPageBg();
  uiTex = flatTex();
  uiBlurTex = flatTex();
}

function sizeCanvas() {
  dpr = Math.min(window.devicePixelRatio || 1, lowDpr ? DPR_MIN : DPR_MAX);
  const w = Math.max(1, Math.round(innerWidth * dpr));
  const h = Math.max(1, Math.round(innerHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
}

function makeTex(layerCount) {
  const levels = Math.floor(Math.log2(Math.max(tex.w, tex.tileH))) + 1;
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, levels, gl.RGBA8, tex.w, tex.tileH, layerCount);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

/* texSubImage3D takes an ArrayBufferView, not a canvas — WebGL2 defines the DOM-source overload for
   texSubImage2D only. One getImageData per tile, once per snapshot, is the whole cost of that. */
function slice(cv, x, y, w, h) {
  return cv.getContext("2d").getImageData(x, y, w, h).data;
}

function uploadLayer(t, layer, source, yOff, hPx) {
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
  gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, tex.w, hPx, 1,
    gl.RGBA, gl.UNSIGNED_BYTE, slice(source, 0, yOff, tex.w, hPx), 0);
}

function uploadAll() {
  if (bgTex) gl.deleteTexture(bgTex);
  if (blurTex) gl.deleteTexture(blurTex);
  bgTex = makeTex(tex.layers);
  blurTex = makeTex(tex.layers);
  for (let i = 0; i < tex.layers; i++) {
    const y0 = i * tex.tileH;
    uploadLayer(bgTex, i, sharpCv, y0, tex.tileH);
    uploadLayer(blurTex, i, blurCv, y0, tex.tileH);
  }
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, bgTex); gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, blurTex); gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
}

/* ---------------------------------------------------------------- the snapshot */

function findScroller() {
  const feed = document.querySelector("#feed");
  if (feed && feed.getBoundingClientRect().height > 2) return feed;
  const bodies = document.querySelectorAll(".pg .pgbody, .profbody");
  for (let i = 0; i < bodies.length; i++) {
    const r = bodies[i].getBoundingClientRect();
    if (r.height > 2 && r.width > 2) return bodies[i];
  }
  return null;
}

function snapshot() {
  if (!scroller) return Promise.resolve(false);
  const w = scroller.clientWidth;
  const h = Math.max(scroller.scrollHeight, scroller.clientHeight);
  if (!w || !h) return Promise.resolve(false);

  let scale = dpr;
  if (w * scale * h * scale > MAX_PIXELS) scale = Math.sqrt(MAX_PIXELS / (w * h));
  const tw = Math.max(1, Math.min(4096, Math.round(w * scale)));
  const th = Math.max(1, Math.round(h * scale));
  scale = tw / w;

  const clone = scroller.cloneNode(true);
  clone.removeAttribute("id");
  inlineTree(clone, scroller);
  // after inlining: the computed style still carries overflow:auto and the viewport height, and the
  // snapshot needs the whole scroll height instead
  clone.style.overflow = "visible";
  clone.style.height = h + "px";
  clone.style.maxHeight = "none";
  clone.scrollTop = 0;

  return toImage(clone, w, h).then(img => {
    const tileH = Math.min(TILE_H, th);
    const layers = Math.max(1, Math.ceil(th / tileH));
    const padH = layers * tileH;          // whole tiles, so no transparent rows ever reach a mipmap
    if (!sharpCv) sharpCv = document.createElement("canvas");
    sharpCv.width = tw; sharpCv.height = padH;
    sharpCtx = sharpCv.getContext("2d");
    sharpCtx.imageSmoothingQuality = "high";
    // the strip below the last card is page background, not black: paint it before the content
    sharpCtx.fillStyle = getComputedStyle(document.body).backgroundColor || "#0F1115";
    sharpCtx.fillRect(0, 0, tw, padH);
    sharpCtx.drawImage(img, 0, 0, tw, th);
    blurCv = kawase(sharpCv, tw, padH);
    tex = { w: tw, h: th, tileH, layers: Math.min(MAX_LAYERS, layers), scale };
    uploadAll();
    return true;
  });
}

/* The app itself, viewport sized: the backdrop for every pane the feed is not under — the header
   discs, the To-Do composer, the dock on a page whose body ends above it. The panes are hidden
   inside the clone, otherwise each surface would sample a picture of itself. */
function snapshotUi() {
  if (uiBusy) return Promise.resolve(false);
  const app = document.querySelector("#app");
  if (!app) return Promise.resolve(false);
  const r = app.getBoundingClientRect();
  const w = Math.round(r.width), h = Math.round(r.height);
  if (w < 2 || h < 2) return Promise.resolve(false);
  uiBusy = true;
  const tw = Math.min(4096, Math.round(w * dpr)), th = Math.min(4096, Math.round(h * dpr));

  const clone = app.cloneNode(true);
  clone.removeAttribute("id");
  inlineTree(clone, app);
  try {
    clone.querySelectorAll(PANE_SELECTORS.join(",")).forEach(n => { n.style.visibility = "hidden" });
  } catch (_) { }
  clone.style.height = h + "px";
  clone.style.maxHeight = "none";

  return toImage(clone, w, h).then(img => {
    if (!uiCv) uiCv = document.createElement("canvas");
    uiCv.width = tw; uiCv.height = th;
    const c = uiCv.getContext("2d");
    c.fillStyle = "rgb(" + bgRgb[0] + "," + bgRgb[1] + "," + bgRgb[2] + ")";
    c.fillRect(0, 0, tw, th);
    c.drawImage(img, 0, 0, tw, th);
    const soft = kawase(uiCv, tw, th);
    if (uiTex) gl.deleteTexture(uiTex);
    if (uiBlurTex) gl.deleteTexture(uiBlurTex);
    uiTex = upload2D(uiCv);
    uiBlurTex = upload2D(soft);
    uiReady = true;
    uiBusy = false;
    dirty = true;
    return true;
  }).catch(e => { uiBusy = false; lastError = e; return false });
}

/* ------------------------------------------------------------------ the panes */

function measure() {
  if (!scroller || !scroller.isConnected) scroller = findScroller();
  const live = [];
  for (let i = 0; i < PANE_SELECTORS.length && live.length < MAX_PANES; i++) {
    let nodes;
    try { nodes = document.querySelectorAll(PANE_SELECTORS[i]) } catch (_) { continue }
    for (let n = 0; n < nodes.length && live.length < MAX_PANES; n++) {
      const el = nodes[n];
      if (live.some(p => p.el === el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      const key = Math.round(r.width) + "x" + Math.round(r.height);
      let c = radCache.get(el);
      if (!c || c.key !== key) {           // the only style read left, and only on a size change
        c = { key, rad: parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0 };
        radCache.set(el, c);
      }
      live.push({ el, r, radius: Math.min(c.rad, r.height / 2) });
    }
  }
  panes = live;

  // the two boxes the shader needs, cached here so the frame path never touches layout
  const app = document.querySelector("#app");
  if (app) {
    const a = app.getBoundingClientRect();
    appBox = { x: a.left * dpr, y: a.top * dpr, w: Math.max(1, a.width * dpr), h: Math.max(1, a.height * dpr) };
  }
  if (scroller) {
    const f = scroller.getBoundingClientRect();
    feedBox = { x: f.left, y: f.top, w: f.width, h: f.height };
  }
}

/* True when a pane's rect moved since the last frame. Measured every frame on purpose: a page
   transition animates a transform, which fires no scroll and no resize, and a mask left behind at
   the old position is exactly the remnant this build exists to remove. */
function panesMoved() {
  if (!panes.length) return true;
  for (let i = 0; i < panes.length; i++) {
    const p = panes[i];
    if (!p.el.isConnected) return true;
    const r = p.el.getBoundingClientRect();
    if (Math.abs(r.top - p.r.top) > 0.5 || Math.abs(r.left - p.r.left) > 0.5 ||
        Math.abs(r.width - p.r.width) > 0.5 || Math.abs(r.height - p.r.height) > 0.5) return true;
  }
  return false;
}

/* ------------------------------------------------------------------- drawing */

function draw() {
  if (lost) return;
  if (!panes.length) { gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); return }
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.enable(gl.SCISSOR_TEST);

  const ch = canvas.height;
  const flat = [bgRgb[0] / 255, bgRgb[1] / 255, bgRgb[2] / 255];

  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, bgTex);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D_ARRAY, blurTex);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, uiTex);
  gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, uiBlurTex);
  gl.uniform2f(U.uAppOrigin, appBox.x, appBox.y);
  gl.uniform2f(U.uAppSize, appBox.w, appBox.h);

  gl.uniform2f(U.uTexSize, tex.w, tex.h);
  gl.uniform1f(U.uTileH, tex.tileH);
  gl.uniform2f(U.uFeedOrigin, feedBox.x * dpr, feedBox.y * dpr);
  gl.uniform1f(U.uDpr, dpr);
  gl.uniform1f(U.uScroll, scroller ? scroller.scrollTop : 0);
  gl.uniform1f(U.uTexScale, tex.scale);
  gl.uniform1f(U.uIOR, cfg.ior);
  gl.uniform1f(U.uDisp, cfg.disp);
  gl.uniform1f(U.uThick, cfg.thick * dpr);
  gl.uniform1f(U.uFrost, cfg.frost);
  gl.uniform1f(U.uCore, cfg.core);
  gl.uniform1f(U.uSign, cfg.sign);
  gl.uniform2f(U.uLight, light.x * dpr, ch - light.y * dpr);
  gl.uniform1f(U.uCanvasH, ch);
  gl.uniform3f(U.uFlat, flat[0], flat[1], flat[2]);

  for (let i = 0; i < panes.length; i++) {
    const p = panes[i], r = p.r;
    const x = Math.floor(r.left * dpr), y = Math.floor(r.top * dpr);
    const w = Math.ceil(r.width * dpr), h = Math.ceil(r.height * dpr);
    gl.scissor(x, ch - y - h, w, h);
    gl.uniform2f(U.uRectC, x + w / 2, ch - (y + h / 2));
    gl.uniform2f(U.uRectH, w / 2, h / 2);
    gl.uniform1f(U.uRadius, Math.min(p.radius * dpr, Math.min(w, h) / 2));
    gl.uniform1f(U.uBevel, Math.min(cfg.bevel * dpr, Math.min(w, h) * 0.25));
    // Which backdrop this pane sits on. Under the scroller's viewport: the scrolling content, whose
    // offset is a uniform. Anywhere else — the header, a composer below the body — the app snapshot,
    // because sampling the feed there would be sampling a region that is not on screen at all.
    const overFeed = ready && scroller &&
      r.top + r.height > feedBox.y && r.top < feedBox.y + feedBox.h &&
      r.left + r.width > feedBox.x && r.left < feedBox.x + feedBox.w;
    gl.uniform1f(U.uUiMode, overFeed ? 0 : 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  gl.disable(gl.SCISSOR_TEST);
}

function loop() {
  raf = requestAnimationFrame(loop);
  if (!ready || lost) return;

  // a page swap replaces the scroller. Checked by identity, not by re-querying the DOM every frame:
  // that querySelector plus a rect read was one of the things making the whole UI jitter.
  if (!scroller || !scroller.isConnected) { scroller = findScroller(); hardRefresh(); return }

  tick++;
  if ((tick & 31) === 0) measure();

  const scroll = scroller ? scroller.scrollTop : 0;
  // Reading every pane's rect every frame is a layout read every frame. Only do it while something
  // can actually be moving — a transition, an animation, a mutation, a scroll — and sample it
  // sparsely when nothing is. That is the difference between following a transition exactly and
  // making the whole screen jitter.
  const probe = performance.now() < moving || (tick & 7) === 0;
  const moved = probe ? panesMoved() : false;
  if (moved) measure();
  if (scroll !== lastScroll) { lastScroll = scroll; dirty = true; noteMoving() }
  if (!dirty && !moved) return;
  dirty = false;

  const t0 = performance.now();
  draw();
  frameTimes.push(performance.now() - t0);
  if (frameTimes.length > 40) {
    const avg = frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length;
    frameTimes = [];
    if (!lowDpr && avg > 9) { lowDpr = true; sizeCanvas(); hardRefresh() }
  }
}

/* --------------------------------------------------------- dynamic content
   A progress bar moves every few seconds. Re-snapshotting the whole feed for that is what makes
   glass stutter: rasterise only the node that changed and patch the region with texSubImage2D, at
   most ten times a second. */

const patchQueue = new Set();
let patchTimer = 0;

function markDirty(el) {
  const card = el && el.closest ? (el.closest(".card,.scard,.pin,.row,.tl") || el) : null;
  if (!card || !scroller || !scroller.contains(card)) return;
  patchQueue.add(card);
  if (patchTimer) return;
  patchTimer = setTimeout(flushPatches, 100);
}

function flushPatches() {
  patchTimer = 0;
  if (!ready || lost || !patchQueue.size) return;
  const list = [...patchQueue].slice(0, 4);
  patchQueue.clear();
  list.forEach(el => { try { patchNode(el) } catch (_) { } });
}

function patchNode(el) {
  if (!sharpCtx || !tex.scale) return;
  const r = el.getBoundingClientRect(), fr = scroller.getBoundingClientRect();
  const cx = r.left - fr.left + scroller.scrollLeft;
  const cy = r.top - fr.top + scroller.scrollTop;
  if (r.width < 2 || r.height < 2) return;
  const clone = el.cloneNode(true);
  inlineTree(clone, el);
  toImage(clone, r.width, r.height).then(img => {
    const s = tex.scale;
    const px = Math.round(cx * s), py = Math.round(cy * s);
    const pw = Math.round(r.width * s), ph = Math.round(r.height * s);
    sharpCtx.clearRect(px, py, pw, ph);
    sharpCtx.drawImage(img, px, py, pw, ph);
    const pad = Math.round(24 * s);
    const bx = Math.max(0, px - pad), by = Math.max(0, py - pad);
    const bw = Math.min(tex.w - bx, pw + pad * 2), bh = Math.min(tex.h - by, ph + pad * 2);
    if (bw > 0 && bh > 0) {
      const sub = document.createElement("canvas");
      sub.width = bw; sub.height = bh;
      sub.getContext("2d").drawImage(sharpCv, bx, by, bw, bh, 0, 0, bw, bh);
      const soft = kawase(sub, bw, bh);
      const bctx = blurCv.getContext("2d");
      bctx.clearRect(bx, by, bw, bh);
      bctx.drawImage(soft, bx, by);
    }
    uploadRegion(px, py, pw, ph);
    uploadRegion(Math.max(0, px - pad), Math.max(0, py - pad), bw, bh, true);
    dirty = true;
  }).catch(() => { });
}

function uploadRegion(px, py, pw, ph, isBlur) {
  if (pw <= 0 || ph <= 0) return;
  const y0 = Math.max(0, py), y1 = Math.min(tex.h, py + ph);
  if (y1 <= y0) return;
  const x0 = Math.max(0, px), x1 = Math.min(tex.w, px + pw);
  if (x1 <= x0) return;
  const first = Math.floor(y0 / tex.tileH), last = Math.floor((y1 - 1) / tex.tileH);
  const t = isBlur ? blurTex : bgTex;
  const src = isBlur ? blurCv : sharpCv;
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
  for (let layer = first; layer <= last && layer < tex.layers; layer++) {
    const ly0 = Math.max(y0, layer * tex.tileH);
    const ly1 = Math.min(y1, (layer + 1) * tex.tileH);
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, x0, ly0 - layer * tex.tileH, layer,
      x1 - x0, ly1 - ly0, 1, gl.RGBA, gl.UNSIGNED_BYTE, slice(src, x0, ly0, x1 - x0, ly1 - ly0), 0);
  }
  gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
}

/* ------------------------------------------------------------------ lifecycle */

let ro = null, mo = null, onResize = null, onPointer = null, moTimer = 0, pageObserver = null;

function clearCanvas() {
  if (!gl) return;
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
}

/* hard = the picture we have is of a page that is gone. Blank immediately, then re-shoot. */
function hardRefresh() {
  ready = false;
  clearCanvas();
  readPageBg();
  scroller = findScroller();
  measure();
  // the chrome first, so the panes have a real backdrop immediately; then both again once the page
  // transition has finished, because a shot taken mid-animation is a picture of the last page
  snapshotUi();
  clearTimeout(hardT);
  hardT = setTimeout(() => { scheduleSnapshot(true); snapshotUi(); }, 340);
}
let hardT = 0;

/* Anything that can move a pane between two frames. A transition is the obvious one: a page slides
   for 260ms and its buttons slide with it. */
function noteMoving() { moving = performance.now() + 420; }

function scheduleSnapshot(hard) {
  if (hard) ready = false;
  if (snapBusy) { snapAgain = true; return }
  if (moTimer) clearTimeout(moTimer);
  moTimer = setTimeout(runSnapshot, hard ? 0 : 120);
}

function runSnapshot() {
  moTimer = 0;
  if (!enabled) return;
  if (snapBusy) { snapAgain = true; return }
  // Re-resolve here, not only when the old node leaves the DOM: a page switch sets the old scroller
  // to display:none but keeps it connected, so "isConnected" is not the question — "is it on screen"
  // is. Holding the old one is what painted the last page's feed inside the tab bar.
  const sc = findScroller();
  if (sc !== scroller) { scroller = sc; measure() }
  snapBusy = true;
  // never re-shoot while the finger is moving: the uniform handles scroll, the texture does not need it
  const scrolling = scroller && Math.abs(scroller.scrollTop - lastScroll) > 2;
  const wait = scrolling ? 140 : 0;
  setTimeout(() => {
    snapshot().then(ok => {
      snapBusy = false;
      ready = !!ok;                      // a failed shot must not leave the old texture live
      lastScroll = scroller ? scroller.scrollTop : 0;
      measure();
      dirty = true;
      if (snapAgain) { snapAgain = false; scheduleSnapshot(false) }
    }).catch(e => {
      lastError = e;
      snapBusy = false;
      if (snapAgain) { snapAgain = false; scheduleSnapshot(false) }
    });
  }, wait);
}

function boot() {
  if (!enabled) return Promise.resolve(true);
  scroller = findScroller();
  measure();
  return snapshot().then(ok => {
    if (!ok) throw new Error("snapshot failed");
    ready = true;
    lastScroll = scroller ? scroller.scrollTop : 0;
    dirty = true;
    return true;
  });
}

export function enable() {
  if (enabled) return Promise.resolve(true);
  enabled = true;
  try {
    initGL();
  } catch (e) {
    lastError = e;
    enabled = false;
    return Promise.resolve(false);
  }
  onResize = () => { sizeCanvas(); hardRefresh() };
  onPointer = e => {
    const t = e.touches && e.touches[0];
    light.x = t ? t.clientX : e.clientX;
    light.y = t ? t.clientY : e.clientY;
    dirty = true;
  };
  addEventListener("resize", onResize, { passive: true });
  addEventListener("pointermove", onPointer, { passive: true });
  addEventListener("touchmove", onPointer, { passive: true });
  addEventListener("hashchange", hardRefresh);
  addEventListener("transitionrun", noteMoving, true);
  addEventListener("transitionend", noteMoving, true);
  addEventListener("animationstart", noteMoving, true);
  addEventListener("animationend", noteMoving, true);

  ro = new ResizeObserver(() => scheduleSnapshot(false));
  if (scroller) ro.observe(scroller);

  // the page element swaps on navigation and the feed mutates constantly; both mean the picture we
  // hold is out of date
  mo = new MutationObserver(list => {
    noteMoving();
    for (let i = 0; i < list.length && i < 8; i++) {
      const n = list[i];
      if (n.type === "attributes") {
        if (n.target.id === "app" || n.attributeName === "data-page" || n.attributeName === "data-theme") hardRefresh();
        else markDirty(n.target);
      } else if (n.type === "characterData") markDirty(n.target.parentElement);
      else n.addedNodes.forEach(x => x.nodeType === 1 && markDirty(x));
    }
  });

  return boot().then(() => {
    if (mo) {
      mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true, attributeFilter: ["class", "style", "data-page", "data-theme"] });
    }
    document.documentElement.classList.add("lg-gl");
    raf = requestAnimationFrame(loop);
    return true;
  }).catch(e => {
    lastError = e;
    disable();
    return false;
  });
}

export function disable() {
  enabled = false;
  ready = false;
  cancelAnimationFrame(raf);
  if (ro) { try { ro.disconnect() } catch (_) { } ro = null }
  if (mo) { try { mo.disconnect() } catch (_) { } mo = null }
  if (moTimer) { clearTimeout(moTimer); moTimer = 0 }
  if (hardT) { clearTimeout(hardT); hardT = 0 }
  if (onResize) removeEventListener("resize", onResize);
  if (onPointer) { removeEventListener("pointermove", onPointer); removeEventListener("touchmove", onPointer) }
  removeEventListener("hashchange", hardRefresh);
  removeEventListener("transitionrun", noteMoving, true);
  removeEventListener("transitionend", noteMoving, true);
  removeEventListener("animationstart", noteMoving, true);
  removeEventListener("animationend", noteMoving, true);
  document.documentElement.classList.remove("lg-gl");
  if (canvas && canvas.parentNode) canvas.parentNode.removeChild(canvas);
  if (gl && bgTex) gl.deleteTexture(bgTex);
  if (gl && blurTex) gl.deleteTexture(blurTex);
  if (gl && uiTex) gl.deleteTexture(uiTex);
  if (gl && uiBlurTex) gl.deleteTexture(uiBlurTex);
  bgTex = blurTex = uiTex = uiBlurTex = null; uiReady = false; uiBusy = false; canvas = null; gl = null; prog = null;
  panes = []; sharpCv = blurCv = null; snapBusy = false; snapAgain = false;
}

export function refresh() { if (enabled) hardRefresh() }

export const isOn = () => enabled;
export const error = () => lastError;
export const SHADERS = { vert: VERT, frag: FRAG };
export const state = () => ({
  tex, dpr, scroll: scroller ? scroller.scrollTop : 0,
  origin: scroller ? scroller.getBoundingClientRect() : null,
  canvas: canvas ? [canvas.width, canvas.height] : null,
  panes: panes.map(p => ({ t: p.r.top, l: p.r.left, w: p.r.width, h: p.r.height }))
});
