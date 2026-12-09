/* PrintLoop · Liquid Glass — WebGL2 layer (the primary engine, 5.9.6).
   ---------------------------------------------------------------------------------------------
   One fixed, full-viewport canvas sits under the floating controls and refracts the page behind
   them. The real buttons stay in the DOM and keep their taps: the canvas is pointer-events:none
   and paints below the dock (z-index 1 vs 2), so every label and icon lands on top of the glass.

   The four rules that keep it from being choppy, blocky or jittery:
   1. The background is ONE snapshot of the scrolling container, taken once and on change — never
      per frame. Scroll is a uniform. Each rAF reads scroller.scrollTop and compares; unchanged and
      nothing dirty means no draw at all, so an idle screen costs zero GPU.
   2. Blur is precomputed per snapshot with a dual-Kawase down/up chain (4 passes) into a second
      texture. A Gaussian per frame, or raw high-LOD mips, both show up as banding and boxes.
   3. Dispersion is a 7-tap spectral loop in the shader, one IOR per tap. Three taps ghost into
      coloured bands.
   4. Edge bending is a rounded-rect SDF with a convex bevel profile: normal from the SDF gradient,
      GLSL refract() with a real IOR, offset = refracted.xy / -refracted.z * thickness. The centre
      is flat, so the centre is untouched.
   Any failure — no WebGL2, no snapshot, context lost and not restored — hands over to glass.js
   (the SVG engine), which hands over to plain CSS tint + rim. Nothing throws at the user. */

const DPR_MAX = 2;          // quality ceiling; drops to 1.5 if frames run long
const DPR_MIN = 1.5;
const TILE_H = 4096;        // a taller snapshot is split into texture-array layers of this height
const MAX_LAYERS = 6;
const MAX_PIXELS = 26e6;    // guard: 26 MP is ~104 MB of RGBA at rest; past this we scale down


/* ------------------------------------------------------------------ shaders */

const VERT = `#version 300 es
void main(){
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
precision highp sampler2DArray;   // ES 3.00 wants the precision stated for array samplers too

uniform sampler2DArray uBg, uBlur;
uniform vec2  uTexSize;      // snapshot px (w, h)
uniform float uTileH;        // snapshot px per texture-array layer
uniform vec2  uFeedOrigin;   // canvas px, top-left of the scroller's viewport
uniform float uDpr;
uniform float uScroll;       // CSS px
uniform float uTexScale;     // snapshot px per CSS px
uniform vec2  uRectC, uRectH;// glass centre, half-size (canvas px)
uniform float uRadius, uBevel, uThick, uIOR, uDisp, uFrost, uSign;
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
   top, so the flip belongs here, once, on the fragment — not on the texture. Getting this wrong is
   the classic mirrored glass: content upside down and the rim reading inside-out. */
vec3 sampleBg(vec2 dPx){
  vec2 f = vec2(gl_FragCoord.x, uCanvasH - gl_FragCoord.y);
  vec2 css = (f + dPx - uFeedOrigin) / uDpr + vec2(0.0, uScroll);
  vec2 sp  = css * uTexScale;
  sp.y = clamp(sp.y, 0.0, uTexSize.y - 1.0);          // never read past the painted content
  sp.x = clamp(sp.x, 0.0, uTexSize.x - 1.0);
  float ly = clamp(floor(sp.y / uTileH), 0.0, 15.0);
  float inY = sp.y - ly * uTileH;
  vec2 uv = clamp(vec2(sp.x / uTexSize.x, inY / uTileH), vec2(0.0006), vec2(0.9994));
  vec3 sharp = texture(uBg,   vec3(uv, ly)).rgb;
  vec3 soft  = texture(uBlur, vec3(uv, ly)).rgb;
  return mix(mix(sharp, soft, uFrost), uFlat, uFlatMix);
}

void main(){
  vec2 frag = gl_FragCoord.xy;
  vec2 p = frag - uRectC;
  float sd = sdRR(p, uRectH, uRadius);
  float aa = max(fwidth(sd), 1e-4);
  float mask = 1.0 - smoothstep(-aa, aa, sd);
  if (mask < 0.001) { o = vec4(0.0); return; }

  // SDF gradient = outward normal of the rounded rect
  vec2 e = vec2(1.0, 0.0);
  vec2 n2 = normalize(vec2(
    sdRR(p + e.xy, uRectH, uRadius) - sdRR(p - e.xy, uRectH, uRadius),
    sdRR(p + e.yx, uRectH, uRadius) - sdRR(p - e.yx, uRectH, uRadius)) + 1e-5);

  // convex bevel: the surface tilts hard at the rim and is flat in the middle
  float t = clamp(-sd / uBevel, 0.0, 1.0);
  float x = 1.0 - t;
  float slope = min(x / sqrt(max(1.0 - x * x, 0.04)), 3.0) * step(0.001, x);
  vec3 N = normalize(vec3(n2 * slope, 1.0));

  // 7 taps, each a slightly different IOR, weighted along a spectrum curve and normalised
  vec3 acc = vec3(0.0), wsum = vec3(0.0);
  for (int i = 0; i < 7; i++){
    float k = float(i) / 6.0;
    float ior = uIOR + (k - 0.5) * uDisp;
    vec3 r = refract(vec3(0.0, 0.0, -1.0), N, 1.0 / ior);
    vec2 off = uSign * r.xy / max(-r.z, 0.2) * uThick;
    vec3 w = vec3(1.0 - k, 1.0 - abs(2.0 * k - 1.0), k);
    acc += sampleBg(vec2(off.x, -off.y)) * w;   // the lookup is top-down, the normal is GL-up
    wsum += w;
  }
  vec3 col = acc / wsum;

  // Fresnel rim plus a specular that follows the pointer / finger
  float fres = pow(1.0 - clamp(N.z, 0.0, 1.0), 2.5);
  vec2 L = normalize(uLight - frag);
  float spec = pow(max(dot(n2, -L), 0.0), 12.0) * fres;
  col += fres * 0.30 + spec * 0.85;

  col += (hash(frag) - 0.5) / 255.0;   // dither: kills the banding a smooth gradient shows on 8-bit
  o = vec4(col * mask, mask);          // premultiplied, matching the context's premultipliedAlpha
}`;

/* ------------------------------------------------------- snapshot rasteriser
   html-to-image style: clone, inline the computed styles we need, embed the font once, wrap in an
   SVG foreignObject and let the browser draw it. Not html2canvas: no re-implementation of layout,
   so what comes out is what the phone actually rendered. */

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
    let v = cs.getPropertyValue(k.replace(/[A-Z]/g, c => "-" + c.toLowerCase()));
    if (!v || v === "none" || v === "normal" || v === "auto") continue;
    if (k === "backgroundImage" && v === "none") continue;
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

/* dual-Kawase: two downs (1/2, 1/4) then two ups back to full. Four passes, done once per snapshot.
   Bilinear at a quarter size is smooth; a 3×3 box kernel at full size is what makes glass look
   like frosted plastic on a cheap panel. */
function kawase(src, w, h) {
  const mk = (ww, hh) => { const c = document.createElement("canvas"); c.width = ww; c.height = hh; return c };
  const half = mk(Math.max(1, w >> 1), Math.max(1, h >> 1));
  const quart = mk(Math.max(1, w >> 2), Math.max(1, h >> 2));
  const hc = half.getContext("2d"), qc = quart.getContext("2d");
  hc.imageSmoothingEnabled = qc.imageSmoothingEnabled = true;
  hc.imageSmoothingQuality = qc.imageSmoothingQuality = "high";
  hc.drawImage(src, 0, 0, half.width, half.height);
  qc.drawImage(half, 0, 0, quart.width, quart.height);
  // up one: the quarter buffer is stretched back to half, then half to full — both bilinear
  const mid = mk(half.width, half.height), mc = mid.getContext("2d");
  mc.imageSmoothingEnabled = true; mc.imageSmoothingQuality = "high";
  mc.drawImage(quart, 0, 0, mid.width, mid.height);
  const back = mk(w, h), bc = back.getContext("2d");
  bc.imageSmoothingEnabled = true; bc.imageSmoothingQuality = "high";
  bc.drawImage(mid, 0, 0, w, h);
  return back;
}

/* --------------------------------------------------------------- GL plumbing */

let gl = null, canvas = null, prog = null, U = {}, bgTex = null, blurTex = null;
let lastError = null;   // why the engine handed over, if it did: app.js keeps quiet, this is for a debugger
let ready = false, lost = false, enabled = false, dpr = 1;
let scroller = null, panes = [], raf = 0, lastScroll = -1, dirty = true;
let tex = { w: 0, h: 0, scale: 1, layers: 0 };
let sharpCv = null, blurCv = null, sharpCtx = null;
let light = { x: 0, y: 0 };
let frameTimes = [], lowDpr = false;

const cfg = { ior: 1.46, disp: 0.22, thick: 13, bevel: 26, frost: 0.55, sign: 1 };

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
    "uRectC", "uRectH", "uRadius", "uBevel", "uThick", "uIOR", "uDisp", "uFrost", "uSign",
    "uLight", "uFlat", "uFlatMix", "uCanvasH"];
  U = {};
  names.forEach(n => { U[n] = gl.getUniformLocation(prog, n) });
  gl.uniform1i(U.uBg, 0);
  gl.uniform1i(U.uBlur, 1);

  canvas.addEventListener("webglcontextlost", e => { e.preventDefault(); lost = true });
  canvas.addEventListener("webglcontextrestored", () => { lost = false; ready = false; boot() });

  document.body.appendChild(canvas);
  sizeCanvas();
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
  const layers = tex.layers;
  if (bgTex) gl.deleteTexture(bgTex);
  if (blurTex) gl.deleteTexture(blurTex);
  bgTex = makeTex(layers);
  blurTex = makeTex(layers);
  for (let i = 0; i < layers; i++) {
    const y0 = i * tex.tileH;
    uploadLayer(bgTex, i, sharpCv, y0, tex.tileH);   // every tile is full: the canvas is padded
    uploadLayer(blurTex, i, blurCv, y0, tex.tileH);
  }
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, bgTex); gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, blurTex); gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
}

/* ---------------------------------------------------------------- the snapshot */

function findScroller() {
  const feed = document.querySelector("#feed");
  if (feed && feed.offsetParent !== null) return feed;
  const bodies = document.querySelectorAll(".pg .pgbody");
  for (let i = 0; i < bodies.length; i++) if (bodies[i].offsetParent !== null) return bodies[i];
  return null;
}

/* The page colour as 0-255 RGB. getComputedStyle hands back whatever syntax the CSS used, and a current browser keeps
   oklch()/color-mix() as written ("oklch(0.985 0.015 266)"): reading the numbers out of that string as RGB made the flat
   colour behind the header buttons and the strip under the feed a saturated blue. A 1px canvas does the conversion. */
let rgbCtx = null, rgbKey = "", rgbVal = [15, 17, 21];
function pageRgb() {
  const css = getComputedStyle(document.body).backgroundColor;
  if (css === rgbKey) return rgbVal;
  rgbKey = css;
  try {
    if (!rgbCtx) rgbCtx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    rgbCtx.canvas.width = rgbCtx.canvas.height = 1;
    rgbCtx.clearRect(0, 0, 1, 1);
    rgbCtx.fillStyle = "#0f1115";          // what an unparseable colour leaves behind
    rgbCtx.fillStyle = css;
    rgbCtx.fillRect(0, 0, 1, 1);
    const d = rgbCtx.getImageData(0, 0, 1, 1).data;
    rgbVal = [d[0], d[1], d[2]];
  } catch (_) { }
  return rgbVal;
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
    const pc = pageRgb();
    sharpCtx.fillStyle = "rgb(" + pc[0] + "," + pc[1] + "," + pc[2] + ")";
    sharpCtx.fillRect(0, 0, tw, padH);
    sharpCtx.drawImage(img, 0, 0, tw, th);
    blurCv = kawase(sharpCv, tw, padH);
    tex = { w: tw, h: th, tileH, layers: Math.min(MAX_LAYERS, layers), scale };
    uploadAll();
    return true;
  });
}

/* ------------------------------------------------------------------ the panes */

function measure() {
  // the glass goes on whatever buttons and docks are on screen now (glass-panes.js), not on four fixed spots
  panes = findPanes().map(el => {
    const r = el.getBoundingClientRect();
    const rad = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
    return { el, r, radius: Math.min(rad, r.height / 2) };
  });
  dirty = true;
}
// a few times a second, and on every frame for the panes already tracked: controls appear (the order bar), hide, and slide
// during a page change without telling anyone, and a pane left where its button was is a ghost
function track() {
  if ((tick & 7) === 0) {
    const now = findPanes();
    if (!sameSet(now, panes.map(p => p.el))) { measure(); return }
  }
  for (const p of panes) {
    const r = p.el.getBoundingClientRect();
    if (r.left !== p.r.left || r.top !== p.r.top || r.width !== p.r.width || r.height !== p.r.height) { p.r = r; dirty = true }
  }
}

/* ------------------------------------------------------------------- drawing */

function draw() {
  if (!ready || lost) return;
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  // a page with no glass controls (Share, Tools, To-Do) must leave the canvas EMPTY: returning before the clear kept
  // the last page's panes on screen as ghost blobs
  if (!panes.length) return;
  gl.enable(gl.SCISSOR_TEST);

  const ch = canvas.height;
  const fRect = scroller ? scroller.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
  const bg = pageRgb();
  const flat = [bg[0] / 255, bg[1] / 255, bg[2] / 255];

  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, bgTex);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D_ARRAY, blurTex);

  gl.uniform2f(U.uTexSize, tex.w, tex.h);
  gl.uniform1f(U.uTileH, tex.tileH);
  gl.uniform2f(U.uFeedOrigin, fRect.left * dpr, fRect.top * dpr);
  gl.uniform1f(U.uDpr, dpr);
  gl.uniform1f(U.uScroll, scroller ? scroller.scrollTop : 0);
  gl.uniform1f(U.uTexScale, tex.scale);
  gl.uniform1f(U.uIOR, cfg.ior);
  gl.uniform1f(U.uDisp, cfg.disp);
  gl.uniform1f(U.uThick, cfg.thick * dpr);
  gl.uniform1f(U.uFrost, cfg.frost);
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
    gl.uniform1f(U.uBevel, Math.min(cfg.bevel * dpr, Math.min(w, h) * 0.45));
    // the moon button floats on the header, which is a solid: refracting a flat colour is a no-op,
    // so it samples that colour instead of the feed's texture
    const overFeed = r.top + r.height > fRect.top && r.top < fRect.top + fRect.height;
    gl.uniform1f(U.uFlatMix, overFeed ? 0 : 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  gl.disable(gl.SCISSOR_TEST);
}

function loop() {
  raf = requestAnimationFrame(loop);
  if (!ready || lost) return;
  // a page swap replaces the scroller: re-bind instead of refracting a node that is gone
  if ((++tick & 63) === 0 && (!scroller || !scroller.isConnected)) refresh();
  track();
  const sc = scroller ? scroller.scrollTop : 0;
  if (sc !== lastScroll) { lastScroll = sc; dirty = true }
  if (!dirty) return;
  dirty = false;
  const t0 = performance.now();
  draw();
  // perf budget: a mid-range Android has to hold 60. If frames run long for a while, drop DPR once.
  frameTimes.push(performance.now() - t0);
  if (frameTimes.length > 40) {
    const avg = frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length;
    frameTimes = [];
    if (!lowDpr && avg > 9) { lowDpr = true; sizeCanvas(); snapshot().catch(() => { }); }
  }
}

/* --------------------------------------------------------- dynamic content
   A progress bar moves every few seconds. Re-snapshotting the whole feed for that is what makes
   glass feel like it stutters: the fix is to rasterise only the node that changed and patch the
   region with texSubImage2D, at most ten times a second. */

const patchQueue = new Set();
let patchTimer = 0;

function markDirty(el) {
  const card = el && el.closest ? (el.closest(".card,.scard,.pin,.row,.tl") || el) : null;
  if (!card || !scroller || !scroller.contains(card)) return;
  patchQueue.add(card);
  if (patchTimer) return;
  patchTimer = setTimeout(flushPatches, 100);   // 10 Hz
}

function flushPatches() {
  patchTimer = 0;
  if (!ready || lost || !patchQueue.size) return;
  const list = [...patchQueue].slice(0, 4);
  patchQueue.clear();
  list.forEach(el => { try { patchNode(el) } catch (_) { } });
}

function patchNode(el) {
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
    // re-blur a padded rect so the frosted texture keeps up with the sharp one
    const pad = Math.round(24 * s);
    const bx = Math.max(0, px - pad), by = Math.max(0, py - pad);
    const bw = Math.min(tex.w - bx, pw + pad * 2), bh = Math.min(tex.h - by, ph + pad * 2);
    if (bw > 0 && bh > 0) {
      const sub = document.createElement("canvas");
      sub.width = bw; sub.height = bh;
      const sc2 = sub.getContext("2d");
      sc2.drawImage(sharpCv, bx, by, bw, bh, 0, 0, bw, bh);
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

let ro = null, mo = null, onResize = null, onPointer = null, tick = 0;

function boot() {
  if (!enabled) return;
  scroller = findScroller();
  measure();
  return snapshot().then(ok => {
    if (!ok) throw new Error("snapshot failed");
    ready = true;
    lastScroll = scroller ? scroller.scrollTop : 0;
    dirty = true;
  });
}

import { findPanes, sameSet, clearPanes } from "./glass-panes.js";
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
  onResize = () => { sizeCanvas(); measure(); snapshot().catch(() => { }) };
  onPointer = e => {
    const t = e.touches && e.touches[0];
    light.x = t ? t.clientX : e.clientX;
    light.y = t ? t.clientY : e.clientY;
    dirty = true;
  };
  addEventListener("resize", onResize, { passive: true });
  addEventListener("hashchange", refresh);
  addEventListener("pointermove", onPointer, { passive: true });
  addEventListener("touchmove", onPointer, { passive: true });

  ro = new ResizeObserver(() => { measure(); snapshot().catch(() => { }) });
  if (scroller) ro.observe(scroller);

  mo = new MutationObserver(list => {
    for (let i = 0; i < list.length && i < 8; i++) {
      const n = list[i];
      if (n.type === "attributes") markDirty(n.target);
      else if (n.type === "characterData") markDirty(n.target.parentElement);
      else n.addedNodes.forEach(x => x.nodeType === 1 && markDirty(x));
    }
  });

  return boot().then(() => {
    if (mo && scroller) mo.observe(scroller, { subtree: true, childList: true, attributes: true, characterData: true, attributeFilter: ["class", "style", "data-p"] });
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
  if (onResize) removeEventListener("resize", onResize);
  removeEventListener("hashchange", refresh);
  if (onPointer) { removeEventListener("pointermove", onPointer); removeEventListener("touchmove", onPointer) }
  document.documentElement.classList.remove("lg-gl");
  clearPanes();
  if (canvas && canvas.parentNode) canvas.parentNode.removeChild(canvas);
  if (gl && bgTex) gl.deleteTexture(bgTex);
  if (gl && blurTex) gl.deleteTexture(blurTex);
  bgTex = blurTex = null; canvas = null; gl = null; prog = null;
  panes = []; sharpCv = blurCv = null;
}

/* Re-snapshot on demand: after a page switch, a new print, a theme flip. Debounced by the caller. */
export function refresh() {
  if (!enabled) return;
  scroller = findScroller();
  measure();
  if (ro && scroller) { try { ro.disconnect(); ro.observe(scroller) } catch (_) { } }
  snapshot().then(() => { dirty = true }).catch(() => { });
}

export const isOn = () => enabled;
export const error = () => lastError;
export const SHADERS = { vert: VERT, frag: FRAG };   // the test harness compiles these verbatim
export const state = () => ({
  tex, dpr, scroll: scroller ? scroller.scrollTop : 0,
  origin: scroller ? scroller.getBoundingClientRect() : null,
  canvas: canvas ? [canvas.width, canvas.height] : null,
  panes: panes.map(p => ({ r: { t: p.r.top, l: p.r.left, w: p.r.width, h: p.r.height } }))
});
