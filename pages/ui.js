// ui.js — 1.4 kB virtual DOM. Patch in place, never rebuild: no focus loss, no scroll jump, no replayed animation.
// h(tag, props, ...kids) -> vnode. mount(host, vnode) patches. list(host, items) keyed reconcile.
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
    const s = String(v);
    if (el && el.nodeType === 3) { if (el.nodeValue !== s) el.nodeValue = s; return el }
    const n = document.createTextNode(s); if (el) el.replaceWith(n); return n;
  }
  if (!el || el.nodeType !== 1 || el.tagName.toLowerCase() !== v.tag) {
    const n = create(v.tag); if (el) el.replaceWith(n); el = n;
  }
  const prev = el[P] || {}, next = v.props || {};
  for (const k in next) if (prev[k] !== next[k]) set(el, k, next[k]);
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

// Keyed list: keeps nodes, moves only what moved, animates only what is new.
export function list(host, items) {
  const have = new Map();
  for (const n of host.children) have.set(n.dataset.k, n);
  let ref = host.firstChild;
  for (const it of items) {
    let n = have.get(it.k);
    if (n) { have.delete(it.k); n = patch(n, it.v) }
    else {
      n = mk(it.v); n.dataset.k = it.k;
      n.classList.add("in");
      n.addEventListener("animationend", () => n.classList.remove("in"), { once: true });
    }
    if (n !== ref) host.insertBefore(n, ref); else ref = ref.nextSibling;
  }
  for (const n of have.values()) n.remove();
}
