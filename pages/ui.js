// ui.js — 1.4 kB virtual DOM. Patch in place, never rebuild: no focus loss, no scroll jump, no replayed animation.
// h(tag, props, ...kids) -> vnode. mount(host, vnode) patches. list(host, items) keyed reconcile.
import { tr } from "./i18n.js";
const P = Symbol("p"), NS = "http://www.w3.org/2000/svg";
const SVG = new Set(["svg", "path", "circle", "rect", "line", "polyline", "polygon", "g", "use", "defs", "ellipse", "text", "tspan"]);
const create = tag => SVG.has(tag) ? document.createElementNS(NS, tag) : document.createElement(tag);

export const h = (tag, props, ...kids) => ({ tag, props: props || {}, kids: kids.flat(9).filter(k => k != null && k !== false && k !== "") });

// real boolean attributes map to a property; everything else keeps its value as text.
// (data-v="true" used to collapse to data-v="" — which is how the print options broke.)
const BOOL = new Set(["disabled", "checked", "selected", "hidden", "readonly", "multiple", "required"]);
const set = (el, k, v) => {
  if (k === "class") { const s = v == null ? "" : String(v); if (el.className !== s) el.className = s; return }
  if (k === "style") { const s = v == null ? "" : String(v); if (el.getAttribute("style") !== s) el.setAttribute("style", s); return }
  if (k === "value") { if (document.activeElement !== el && el.value !== String(v ?? "")) el.value = String(v ?? ""); return }
  if (BOOL.has(k)) { el[k] = !!v; return }
  if (k.startsWith("on") && typeof v === "function") { el[k] = v; return }
  if (v == null) { el.removeAttribute(k); return }
  const s = String(v);
  if (el.getAttribute(k) !== s) el.setAttribute(k, s);
};

export function patch(el, v) {
  if (v == null || v === false) return el;
  if (typeof v === "string" || typeof v === "number") {
    const s = tr(String(v));
    if (el && el.nodeType === 3) { if (el.nodeValue !== s) el.nodeValue = s; return el }
    const n = document.createTextNode(s); if (el) el.replaceWith(n); return n;
  }
  if (!el || el.nodeType !== 1 || el.tagName.toLowerCase() !== v.tag) {
    const n = create(v.tag); if (el) el.replaceWith(n); el = n;
  }
  const prev = el[P] || {}, next = v.props || {};
  // 6.7.2 — style is compared against the DOM, not against the last vnode. A drag writes --p or a transform
  // straight onto the element, and the next render carries the same style string as the one before it, so the
  // "did the prop change" test said no and the drift stayed on screen. Every other prop is still skipped when
  // it has not changed; style is re-applied every time, which costs one attribute read.
  for (const k in next) if (k === "style" || prev[k] !== next[k]) set(el, k, next[k]);
  for (const k in prev) if (!(k in next)) set(el, k, null);
  el[P] = next;
  const kids = v.kids || [], cn = el.childNodes;
  for (let i = 0; i < kids.length; i++) {
    if (cn[i]) patch(cn[i], kids[i]);
    else el.appendChild(mk(kids[i]));
  }
  while (el.childNodes.length > kids.length) el.removeChild(el.lastChild);
  return el;
}

export const mk = v => patch(null, v);

export function mount(host, v) {
  const first = host.firstChild;
  if (!first) { host.appendChild(mk(v)); return }
  patch(first, v);
  while (host.childNodes.length > 1) host.removeChild(host.lastChild);
}

export function mountAll(host, kids) {
  for (let i = 0; i < kids.length; i++) {
    if (host.childNodes[i]) patch(host.childNodes[i], kids[i]);
    else host.appendChild(mk(kids[i]));
  }
  while (host.childNodes.length > kids.length) host.removeChild(host.lastChild);
}

// Keyed list: keeps nodes, moves only what moved, animates what is new and glides what shifted (FLIP).
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
// the last time anything scrolled: a glide during a scroll gesture is the one animation nobody sees and
// everybody feels, and measuring every card to build it costs more frames than the glide is worth
let lastScroll = 0;
// ui.js is imported by the node tests too, where there is no window: only listen when there is one
if (typeof addEventListener === "function") addEventListener("scroll", () => { lastScroll = Date.now() }, { passive: true, capture: true });
export function list(host, items) {
  // FLIP: remember where everything is, change the DOM, then slide each node from where it was to where it is.
  // Skipped on a long list and while the finger is moving — both are where it turns into jank.
  const flip = !still() && host.children.length <= 80 && Date.now() - lastScroll > 140 && host.getClientRects().length > 0;
  const first = new Map();
  if (flip) for (const n of host.children) first.set(n, n.getBoundingClientRect().top);
  const have = new Map();
  for (const n of host.children) have.set(n.dataset.k, n);
  let ref = host.firstChild;
  for (const it of items) {
    let n = have.get(it.k);
    if (n) { have.delete(it.k); const was = n; n = patch(n, it.v); n.dataset.k = it.k /* a tag change swaps the node: it must keep its key */; if (was !== n && was === ref) ref = n.nextSibling; }
    else {
      n = mk(it.v); n.dataset.k = it.k;
      n.classList.add("in");
      n.addEventListener("animationend", () => n.classList.remove("in"), { once: true });
    }
    if (n !== ref) host.insertBefore(n, ref); else ref = ref.nextSibling;
  }
  for (const n of have.values()) n.remove();
  if (!flip) return;
  for (const [n, y0] of first) {
    if (!n.isConnected || n.classList.contains("in")) continue;
    const dy = y0 - n.getBoundingClientRect().top;
    if (Math.abs(dy) > 1 && Math.abs(dy) < 900) n.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 260, easing: "cubic-bezier(.2,.8,.2,1)" });
  }
}

/* ---- file tiles: one drawing per type, coloured on the tile ---- */
const PAGE = "M7 3h6l5 5v13H7z M13 3v5h5";
const ICON = {
  pdf: PAGE + " M10 12h6 M10 16h6",
  doc: PAGE + " M10 11h6 M10 14h6 M10 17h6",
  xls: PAGE + " M10 11h7v7h-7z M13.5 11v7 M10 14.5h7",
  ppt: PAGE + " M10 18v-3 M13 18v-6 M16 18v-4",
  txt: "M4 7h16 M4 11h16 M4 15h10 M4 19h13",
  img: "M4 5h16v14H4z M4 15l4-4 4 4 3-3 5 5 M9.5 9a1.3 1.3 0 11-2.6 0 1.3 1.3 0 012.6 0",
  zip: PAGE + " M10.5 4v1.6 M12.5 5.6v1.6 M10.5 7.2v1.6 M12.5 8.8v1.6 M10.5 10.4v1.6 M12.5 12v1.6",
  audio: "M9 17V6l8-1.6v10.4 M9 17a2 2 0 11-4 0 2 2 0 014 0 M17 15a2 2 0 11-4 0 2 2 0 014 0",
  video: "M4 6h16v12H4z M10 9.4l5 2.6-5 2.6z",
  shop: "M5 8h14l-1 12H6z M9 8V6.2A3 3 0 0112 3a3 3 0 013 3.2V8",
  other: PAGE,
};
const TYPE = [[/^shop order$/i, "shop"], [/\.pdf$/i, "pdf"], [/\.(docx?|rtf|odt|pages)$/i, "doc"], [/\.(xlsx?|csv|tsv|ods|numbers)$/i, "xls"],
  [/\.(pptx?|odp|key)$/i, "ppt"], [/\.(png|jpe?g|webp|gif|bmp|heic|avif|svg)$/i, "img"], [/\.(zip|rar|7z|tar|gz)$/i, "zip"],
  [/\.(txt|md|log|json)$/i, "txt"], [/\.(mp3|wav|m4a|aac|ogg|flac)$/i, "audio"], [/\.(mp4|mov|webm|mkv|avi)$/i, "video"]];
// used by fileIco below, and by nothing outside this file: it lost its `export` in 7.17.0 because nothing imported it
const fileType = n => (TYPE.find(([re]) => re.test(String(n))) || [0, "other"])[1];
const HUE = { pdf: "#E5484D", doc: "#2447F5", xls: "#1B7F4B", ppt: "#E8590C", img: "#0C8599", zip: "#7048E8", txt: "#5B6270", audio: "#D9480F", video: "#D9480F", shop: "#2447F5", other: "#5B6270" };
// 7.26.0 — the copies stepper. It lived in app.js next to the card that draws it, but the add-print sheet draws
// the same control, and the card moved to pages/feed.js: a pure h() helper belongs with the other one (fileIco).
export const stepperV = (v, k, id = "") => h("span", { class: "step" },
  h("button", { "data-act": k + "-", "data-id": id, "aria-label": "One less" }, "\u2212"),
  h("b", null, String(v)),
  h("button", { "data-act": k + "+", "data-id": id, "aria-label": "One more" }, "+"));

// 7.30.0 — the whole app's haptics, in one line. A tick is the cheapest confirmation a tap can give: the screen
// already moves, and on a phone in a pocket-adjacent hand the buzz is what makes a stepper feel like a stepper.
// `navigator.vibrate` is Android Chrome only — iOS Safari has no vibrate API at all, so this is a silent no-op
// there rather than a broken call, and nothing in the UI waits on it.
//
// 7.31.1 — THE DURATION WAS THE BUG. 7.30.0 shipped 6–8 ms ticks, and almost nobody can feel 6 ms: a rotating
// motor (what every budget and mid-range Android has) takes 20–50 ms to reach perceptible amplitude, and the
// system rounds a short pulse down to nothing. The one call anybody reported feeling was the To-Do long-press at
// 12 ms, which is exactly the dose-response that says the API worked and the number did not. A tick is 15 ms and a
// press is 25; below 12 is a no-op in practice, and test/fe-app.test.mjs now refuses it.
// 7.33.0 — and it is a setting now, not a fact of the build. `pl-hv` is "0" when the person turned it off; anything
// else (including absent) means on, so a phone that has never opened Appearance keeps the haptics it had.
export const hvOn = () => { try { return localStorage.getItem("pl-hv") !== "0" } catch (_) { return true } };
export const setHv = v => { try { v ? localStorage.removeItem("pl-hv") : localStorage.setItem("pl-hv", "0") } catch (_) { } };
export const buzz = (ms = 15) => { try { if (!hvOn()) return; navigator.vibrate?.(ms) } catch (_) { } };

export const fileIco = n => {
  const t = fileType(n);
  return h("div", { class: "ico", style: `--c:${HUE[t]}` },
    h("svg", { width: 21, height: 21, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 1.7, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, h("path", { d: ICON[t] })));
};

// pull a bottom sheet down to close it, like a native iOS sheet. Only from the top of its scroll and only
// for a mostly vertical drag, so scrolling inside the sheet and swiping a chip row still work.
export function swipeDown(el, close) {
  let x0 = 0, y0 = null, t0 = 0, dy = 0, drag = false;
  el.addEventListener("touchstart", e => { y0 = e.touches.length === 1 && el.scrollTop <= 0 ? e.touches[0].clientY : null; x0 = e.touches[0].clientX; t0 = e.timeStamp; dy = 0; drag = false }, { passive: true });
  el.addEventListener("touchmove", e => {
    if (y0 == null) return;
    const t = e.touches[0]; dy = t.clientY - y0;
    if (!drag && (dy <= 0 || Math.abs(t.clientX - x0) > dy)) { y0 = null; return } // an upward or sideways move is the sheet's own
    drag = true; e.preventDefault();
    el.style.transition = "none"; el.style.transform = `translateY(${Math.max(0, dy)}px)`;
  }, { passive: false });
  const end = e => {
    y0 = null; if (!drag) return; drag = false;
    el.style.transition = "transform .16s ease-out"; el.style.transform = ""; // .16s matches closeSheet; back up, or on down from where the finger let go
    el.addEventListener("transitionend", () => { el.style.transition = "" }, { once: true });
    if (e.type === "touchend" && (dy > 90 || dy / Math.max(1, e.timeStamp - t0) > 0.6)) close();
  };
  el.addEventListener("touchend", end); el.addEventListener("touchcancel", end);
}
