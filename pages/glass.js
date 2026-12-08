// PrintLoop Liquid Glass, on by default on iOS, opt-in on Android. index.html marks html.lgok on iPhone, iPad and Android
// when WebGL2 is there, and imports this file when it is on (iOS unless pl-lg=0, Android only if pl-lg=1). Switch: Profile > Look.
// Real refraction (the rim bends the backdrop and splits colour) in one small WebGL2 pass per glass shape.
// Idle cost is zero: frames run only while a spring settles, a finger is down, or the list scrolls.
(() => {
  const R = document.documentElement, app = document.getElementById("app");
  if (!app || !R.classList.contains("lgok")) return;
  const KEY = "pl-lg", PAGES = ["chat", "shop", "tools", "share", "todo"], S = 1 / 3;
  const reduce = matchMedia("(prefers-reduced-motion:reduce)").matches;
  // quality steps the frame-time governor walks down when a phone struggles: render scale, then colour split, then off
  const TIERS = [{ dpr: 2, disp: .16 }, { dpr: 1.5, disp: .16 }, { dpr: 1, disp: 0 }];
  const q = s => document.querySelector(s);
  let on = R.classList.contains("lg"), wired = false, lost = false, gl, cv, prog, tex, bgc, bx;
  let W = 0, H = 0, tier = 0, raf = 0, last = 0, ema = 16, fr = 0, sc = null, cands = [], off0 = 0, bgDirty = true;
  let cssBg = "#F5F6F8", dark = false, acc = [.14, .28, .96];
  const U = {};
  const dbg = /lgdebug/.test(location.search) ? Object.assign(document.createElement("div"), { style: "position:fixed;left:6px;top:calc(env(safe-area-inset-top,0px) + 4px);z-index:99;font:10px/1.3 monospace;color:#0f0;background:#000a;padding:2px 5px;pointer-events:none;max-width:90vw" }) : null;
  if (dbg) document.body.append(dbg);

  // glass shapes: the tab pill, the sliding lens inside it (geometry from the pill + a spring), the run pair, Add a print, the cart bar
  const shapes = [".navpill", null, ".dock .runpair", ".dock .pill.main", ".cartbar"].map((s, i) =>
    ({ el: s && q(s), k: ["bar", "ind", "bar", "acc", "acc"][i], r: null, p: { x: 1, v: 0, t: 1 } }));
  const FIXED = shapes.length, EXTRA = ".page .top .ib,.page .top .act,.page .top .cartb,#app>.top .ib,#app>.top .act";
  const ix = { x: 0, v: 0, t: 0 }, ia = { x: 1, v: 0, t: 1 };

  const VS = "#version 300 es\nuniform vec2 u_res;uniform vec4 u_box;out vec2 v_px;\n" +
    "void main(){vec2 c=vec2(float(gl_VertexID&1),float((gl_VertexID>>1)&1));vec2 p=u_box.xy+c*u_box.zw;v_px=p;gl_Position=vec4(p.x/u_res.x*2.-1.,1.-p.y/u_res.y*2.,0.,1.);}";
  const FS = "#version 300 es\nprecision highp float;in vec2 v_px;out vec4 o;\n" +
    "uniform vec2 u_res;uniform vec4 u_rect,u_tint;uniform float u_rad,u_bev,u_ref,u_disp,u_lift,u_shadow,u_op;uniform sampler2D u_bg;\n" +
    "float sd(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return min(max(q.x,q.y),0.)+length(max(q,0.))-r;}\n" +
    "void main(){\n" +
    " vec2 b=u_rect.zw*.5,p=v_px-(u_rect.xy+b);\n" +
    " float d=sd(p,b,u_rad),aa=max(fwidth(d),1e-4);\n" +
    " vec2 n=normalize(vec2(dFdx(d),dFdy(d))+1e-6);\n" +
    " vec4 sh=vec4(0.,0.,0.,u_shadow*.22*(1.-smoothstep(0.,24.,sd(p-vec2(0.,9.),b,u_rad))));\n" +
    " if(d>aa){o=sh*u_op;return;}\n" +
    // t: 0 at the rim, 1 once past the bevel. A convex squircle bevel: height h(t)=(1-(1-t)^4)^.25, slope -> Snell's law
    // (glass n=1.5) gives how far the ray shifts. Steep at the rim, zero in the flat middle: real edge bending.
    " float t=clamp(-d/u_bev,0.,1.),e1=max(t,.004),sl=pow(1.-e1,3.)*pow(max(1.-pow(1.-e1,4.),1e-4),-.75)*.8,a1=atan(sl),a2=asin(sin(a1)/1.5),rim=clamp(tan(a1-a2)/1.118,0.,1.)*(1.-t*.15);\n" +
    " vec2 off=n*u_ref*rim,uv=(v_px+off)/u_res;vec3 col;\n" +
    " if(u_disp>0.&&rim>.02)col=vec3(textureLod(u_bg,(v_px+off*(1.+u_disp))/u_res,1.1).r,textureLod(u_bg,uv,1.1).g,textureLod(u_bg,(v_px+off*(1.-u_disp))/u_res,1.1).b);\n" +
    " else col=textureLod(u_bg,uv,1.1).rgb;\n" +
    " col=mix(vec3(dot(col,vec3(.299,.587,.114))),col,1.3);\n" +
    " col=mix(col,u_tint.rgb,u_tint.a)+u_lift;\n" +
    " vec2 L=normalize(vec2(-.55,-.83));\n" +
    " float band=1.-smoothstep(0.,2.4,-d),s1=pow(max(dot(n,L),0.),1.6),s2=pow(max(dot(n,-L),0.),2.2);\n" +
    " col+=band*(.7*s1+.3*s2)+.09*rim+(1.-smoothstep(0.,7.,-d))*(.10*s1+.05*s2)-.10*rim*max(dot(n,-L),0.)*(1.-s2);\n" +
    " o=mix(sh,vec4(col,1.),1.-smoothstep(-aa,aa,d))*u_op;\n}";

  const spring = (o, dt, k, c) => {
    if (reduce) { o.x = o.t; o.v = 0; return false }
    o.v += (k * (o.t - o.x) - c * o.v) * dt; o.x += o.v * dt;
    if (Math.abs(o.t - o.x) < .0005 && Math.abs(o.v) < .005) { o.x = o.t; o.v = 0; return false }
    return true;
  };
  const step = dt => { let a = spring(ix, dt, 260, 17); a = spring(ia, dt, 200, 24) || a; for (const s of shapes) a = spring(s.p, dt, 420, 26) || a; return a };

  function geom(s) {
    let r = s.r;
    if (s.k === "ind") { const n = shapes[0].r; if (!n || ia.x < .01) return null; r = { x: n.x + 4 + ix.x * 64, y: n.y + 4, w: 64, h: n.h - 8 } }
    if (!r) return null;
    const k = s.p.x, w = r.w * k, h = r.h * k;
    return { x: r.x + (r.w - w) / 2, y: r.y + (r.h - h) / 2, w, h };
  }

  function draw() {
    gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(U.res, W, H); gl.uniform1f(U.disp, TIERS[tier].disp);
    const bar = dark ? [1, 1, 1, .10] : [.063, .078, .14, .62];   // dark smoke on a light page so white glyphs stay readable
    for (const s of shapes) {
      const g = geom(s); if (!g) continue;
      const ind = s.k === "ind", c = s.k === "btn" ? (dark ? [1, 1, 1, .12] : [.063, .078, .14, .55]) : s.k === "acc" ? [acc[0], acc[1], acc[2], .8] : ind ? (dark ? [1, 1, 1, .16] : [.063, .078, .14, .5]) : bar;
      gl.uniform4f(U.box, g.x - 30, g.y - 30, g.w + 60, g.h + 72); gl.uniform4f(U.rect, g.x, g.y, g.w, g.h); gl.uniform4fv(U.tint, c);
      gl.uniform1f(U.rad, Math.min(g.w, g.h) / 2); gl.uniform1f(U.bev, Math.min(g.h * .46, 24));
      gl.uniform1f(U.ref, ind ? 22 : 15); gl.uniform1f(U.lift, ind ? .14 : 0); gl.uniform1f(U.shadow, ind ? 0 : s.k === "btn" ? .4 : 1); gl.uniform1f(U.op, ind ? ia.x : 1);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  // The backdrop the glass bends: the page colour plus a low-res ghost of whatever sits behind it (cards, rows).
  // Rects are cached in content coordinates, so scrolling costs no layout reads, only a tiny texture upload.
  const rr = (x, a, b, c, d, r) => { x.beginPath(); x.roundRect ? x.roundRect(a, b, c, d, Math.min(r, c / 2, d / 2)) : x.rect(a, b, c, d); x.fill() };
  function paint() {
    const w = Math.ceil(W * S) || 1, h = Math.ceil(H * S) || 1;
    if (bgc.width !== w || bgc.height !== h) { bgc.width = w; bgc.height = h }
    bx.setTransform(S, 0, 0, S, 0, 0); bx.fillStyle = cssBg; bx.fillRect(0, 0, W, H);
    const st = sc ? sc.scrollTop : 0;
    for (const c of cands) { const y = c.y - st + off0; if (y > H || y + c.h < 0) continue; bx.fillStyle = c.c; rr(bx, c.x, y, c.w, c.h, c.r) }
    gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bgc); gl.generateMipmap(gl.TEXTURE_2D);
  }
  function scroller() {
    const p = app.dataset.page, root = p === "chat" ? q("#feed") : q(p === "tools" ? "#tools" : "#pg" + p); if (!root) return null;
    const sc1 = e => /auto|scroll/.test(getComputedStyle(e).overflowY);
    if (sc1(root)) return root;
    let n = 0; for (const e of root.querySelectorAll("*")) { if (++n > 150) break; if (sc1(e) && e.scrollHeight > e.clientHeight + 2) return e }
    return root;
  }
  function collect() {
    if (!on || !gl) return;
    sc = scroller(); cands = []; bgDirty = true;
    if (sc) {
      const a = app.getBoundingClientRect(), r0 = sc.getBoundingClientRect(), st = sc.scrollTop; off0 = r0.top - a.top; let n = 0;
      for (const e of sc.querySelectorAll("*")) {
        if (++n > 500) break;
        const r = e.getBoundingClientRect(); if (r.width < 24 || r.height < 16) continue;
        const cs = getComputedStyle(e), c = cs.backgroundColor;
        if ((!c || c === "rgba(0, 0, 0, 0)" || c === "transparent") && !e.firstElementChild && e.textContent.trim()) {   // a text line: ghost it as a bar
          const g = document.createRange(); g.selectNodeContents(e); const t = g.getBoundingClientRect(), fs = parseFloat(cs.fontSize) || 14;
          if (t.width > 8) cands.push({ x: t.left - a.left, y: t.top - r0.top + st + t.height * .2, w: t.width, h: Math.max(3, fs * .62), r: 2, c: cs.color.replace(/rgb\(([^)]+)\)/, "rgba($1,.5)") });
          continue;
        }
        if (!c || c === "rgba(0, 0, 0, 0)" || c === "transparent") continue;
        cands.push({ x: r.left - a.left, y: r.top - r0.top + st, w: r.width, h: r.height, r: parseFloat(cs.borderTopLeftRadius) || 0, c });
      }
    }
    need();
  }
  function theme() {
    const c = getComputedStyle(R); cssBg = c.getPropertyValue("--bg").trim() || "#F5F6F8"; dark = c.colorScheme === "dark";
    let a = c.getPropertyValue("--accent").trim();
    if (/^#[0-9a-f]{3,6}$/i.test(a)) { a = a.slice(1); if (a.length === 3) a = [...a].map(x => x + x).join(""); const n = parseInt(a, 16); acc = [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255] }
  }
  function size() { const d = Math.min(devicePixelRatio || 1, TIERS[tier].dpr); cv.width = Math.max(1, Math.round(W * d)); cv.height = Math.max(1, Math.round(H * d)); bgDirty = true }
  function sync() {
    const a = app.getBoundingClientRect(); if (a.width < 1) return;
    const ch = a.width !== W || a.height !== H; W = a.width; H = a.height;
    shapes.length = FIXED;   // header buttons of whichever page is showing become glass too
    for (const el of app.querySelectorAll(EXTRA)) { const r = el.getBoundingClientRect(); if (r.width < 20 || r.right < a.left || r.left > a.right || r.top > a.bottom || getComputedStyle(el).visibility === "hidden") continue;
      shapes.push(el._lgs || (el._lgs = { el, k: "btn", r: null, p: { x: 1, v: 0, t: 1 } })) }
    for (const s of shapes) { if (!s.el) continue; const r = s.el.getBoundingClientRect(); s.r = r.width > 1 && r.height > 1 ? { x: r.left - a.left, y: r.top - a.top, w: r.width, h: r.height } : null }
    if (ch && cv) size(); need();
  }
  function page() {
    const i = PAGES.indexOf(app.dataset.page); if (i >= 0) ix.t = i; ia.t = i < 0 ? 0 : 1;
    if (reduce) { ix.x = ix.t; ia.x = ia.t }
    setTimeout(() => { collect(); sync() }, 60); setTimeout(() => { collect(); sync() }, 340); setTimeout(sync, 700); need();   // second pass: the page slide-in has finished
  }

  const need = () => { if (on && gl && !raf && !document.hidden) raf = requestAnimationFrame(tick) };
  function tick(t) {
    raf = 0; if (!on || !gl) return;
    const gap = last ? t - last : 0, dt = Math.min((gap || 16) / 1000, 1 / 30); last = t;
    const anim = step(dt);
    if (document.querySelector(".panel.on,dialog[open]")) bgDirty = true;   // a sheet covers the glass: skip the work
    else { if (bgDirty) { paint(); bgDirty = false } draw() }
    if (gap > 0 && gap < 100) {
      ema = ema * .9 + gap * .1;
      if (++fr >= 40) { fr = 0; if (dbg) dbg.textContent = "lg tier " + tier + " ~" + ((1000 / ema) | 0) + "fps dpr " + (cv.width / W).toFixed(1); if (ema > (tier < 2 ? 24 : 45)) return down() }
    } else fr = 0;
    if (anim && !raf) raf = requestAnimationFrame(tick); else if (!anim && !raf) last = 0;
  }
  function down() { ema = 16; fr = 0; if (tier >= 2) return stop("auto"); tier++; size(); need() }
  // report what happened, so the switch in Profile can show it: "auto" means the governor gave up on this phone
  const say = (o, why) => document.dispatchEvent(new CustomEvent("pl-glass", { detail: { on: o, why: why || null } }));
  function stop(why) {
    on = false; R.classList.remove("lg"); cancelAnimationFrame(raf); raf = 0; last = 0; if (cv) cv.hidden = true;
    say(false, why);
  }
  function set(v, save) {
    if (save) try { localStorage.setItem(KEY, v ? "1" : "0") } catch (_) { }
    if (!v) return stop();
    if (!gl && !init()) return stop("fail");
    on = true; tier = 0; ema = 16; R.classList.add("lg"); cv.hidden = false;
    say(true);
    theme(); sync(); collect();
  }

  function revive() {
    if (!lost || document.hidden) return; lost = false;
    let pref = null; try { pref = localStorage.getItem(KEY) } catch (_) { }
    if (pref !== "0") setTimeout(() => set(true), 0);
  }

  function init() {
    try {
      cv = document.createElement("canvas"); cv.className = "lgc"; cv.setAttribute("aria-hidden", "true"); app.prepend(cv);
      gl = cv.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: "low-power" });
      if (!gl) throw "no webgl2";
      const sh = (t, src) => { const o = gl.createShader(t); gl.shaderSource(o, src); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw gl.getShaderInfoLog(o); return o };
      prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw gl.getProgramInfoLog(prog);
      gl.useProgram(prog);
      for (const n of ["res", "box", "rect", "tint", "rad", "bev", "ref", "disp", "lift", "shadow", "op"]) U[n] = gl.getUniformLocation(prog, "u_" + n);
      gl.uniform1i(gl.getUniformLocation(prog, "u_bg"), 0);
      tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      bgc = document.createElement("canvas"); bx = bgc.getContext("2d");
      // iOS drops WebGL contexts of backgrounded pages: not the phone failing, so nothing is saved and glass rebuilds once visible
      cv.addEventListener("webglcontextlost", e => { e.preventDefault(); stop("lost"); gl = null; cv.remove(); lost = true; revive() });
      W = 0; wire(); return true;   // W = 0 makes the next sync() size this canvas, which may be a rebuild after a lost context
    } catch (e) { if (dbg) dbg.textContent = "lg init failed: " + e; if (cv) cv.remove(); gl = null; return false }
  }

  function wire() {
    if (wired) return; wired = true;
    new ResizeObserver(sync).observe(app); for (const s of shapes) s.el && new ResizeObserver(sync).observe(s.el);
    new MutationObserver(page).observe(app, { attributes: true, attributeFilter: ["data-page"] });
    let t = 0;
    new MutationObserver(m => {
      if (!on || m.every(x => x.target.closest && x.target.closest(".nav,.dock,.lgc,.top"))) return;
      clearTimeout(t); t = setTimeout(collect, 160);
    }).observe(app, { childList: true, subtree: true, characterData: true });
    app.addEventListener("scroll", e => { if (e.target === sc) { bgDirty = true; need() } }, true);
    new MutationObserver(() => { theme(); collect() }).observe(R, { attributes: true, attributeFilter: ["class", "data-theme"] });
    matchMedia("(prefers-color-scheme:dark)").addEventListener("change", () => { theme(); collect() });
    app.addEventListener("animationend", e => { if (e.target.closest && e.target.closest(".cartbar,.dock,.nav")) sync() }, true);
    // a press swells the glass under the finger; the lens swells most
    addEventListener("pointerdown", e => { const a = app.getBoundingClientRect(); R.style.setProperty("--ox", (e.clientX - a.left) + "px"); R.style.setProperty("--oy", (e.clientY - a.top) + "px"); R.style.setProperty("--ovx", e.clientX + "px"); R.style.setProperty("--ovy", e.clientY + "px") }, { capture: true, passive: true });
    app.addEventListener("pointerdown", e => {
      const el = e.target.closest ? e.target : null; if (!el || reduce) return;
      const s = el.closest(".navpill") ? shapes[1] : shapes.find(x => x.el && x.el.contains(el));
      if (s) { s.p.t = s.k === "ind" ? 1.14 : 1.05; need() }
    }, { passive: true });
    const up = () => { for (const s of shapes) s.p.t = 1; need() };
    addEventListener("pointerup", up); addEventListener("pointercancel", up);
    document.addEventListener("visibilitychange", () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; last = 0 } else { bgDirty = true; need(); revive() } });
  }

  // Profile > Look owns the switch. This module is imported only when someone turns the preview on,
  // and it answers over the pl-glass event so the switch can show what the frame-time governor decided.
  window.plGlass = { set: v => set(!!v), on: () => on };
  { const i = PAGES.indexOf(app.dataset.page); if (i >= 0) ix.x = ix.t = i; ia.x = ia.t = i < 0 ? 0 : 1 }
  if (on) { on = false; set(true) } else stop();
})();
