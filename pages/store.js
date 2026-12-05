import { h, mount as vmount } from "./ui.js";
// store.js: the Shop page. Preset xerox items as cards with a live +/- counter.
// Cart lives here (in memory); the cart page and "Send to group" read it through getCart().
// EDIT PRICES / NAMES HERE. Set `img` to a path (e.g. "img/sheets.jpg") to use a real photo instead of the drawing.
export const ITEMS = [
  { id: "sheets", name: "SFIT Sheets", price: 10, hue: "#2447F5", img: "" },
  { id: "assign", name: "Assignment Header Page", price: 10, hue: "#E8590C", img: "" },
  { id: "exp", name: "Experiment Header Page", price: 10, hue: "#1B7F4B", img: "" },
  { id: "blank", name: "SFIT One-Side Blank Sheets", price: 10, hue: "#7048E8", img: "" },
  { id: "cert", name: "Certificate Page", price: 2, hue: "#D9480F", img: "" },
  { id: "index", name: "Index Page", price: 2, hue: "#0C8599", img: "" },
];
const MAX = 50, cart = new Map(), subs = new Set();
let root = null;

export const getCart = () => ITEMS.filter(i => cart.get(i.id)).map(i => ({ ...i, qty: cart.get(i.id) }));
export const count = () => [...cart.values()].reduce((a, b) => a + b, 0);
export const total = () => getCart().reduce((a, i) => a + i.qty * i.price, 0);
export const onChange = fn => (subs.add(fn), () => subs.delete(fn));
const emit = () => subs.forEach(f => f());

function paint(card) {
  const q = cart.get(card.dataset.id) || 0;
  card.dataset.q = q;
  card.classList.toggle("has", q > 0);
  card.querySelector("b").textContent = q;
  card.querySelector(".sminus").disabled = q === 0;
  card.querySelector(".splus").disabled = q >= MAX;
}
export function setQty(id, q) {
  q = Math.max(0, Math.min(MAX, q));
  q ? cart.set(id, q) : cart.delete(id);
  const card = root?.querySelector(`[data-id="${id}"]`); if (card) paint(card);
  emit();
}
export function clear() { cart.clear(); root?.querySelectorAll(".scard").forEach(paint); emit() }

/* ---- drawings: stand-ins for photos. 160x120, drawn in the item's own colour via currentColor ---- */
const PG = '<rect x="48" y="12" width="64" height="96" rx="5" fill="#fff" stroke="#14171C" stroke-opacity=".12"/>';
const BAND = '<path d="M48 28V17a5 5 0 0 1 5-5h54a5 5 0 0 1 5 5v11z" fill="currentColor"/><circle cx="58" cy="20" r="3.2" fill="#fff" fill-opacity=".9"/><rect x="66" y="18" width="22" height="3.4" rx="1.7" fill="#fff" fill-opacity=".8"/>';
const ln = (d, o = .3) => `<path d="${d}" stroke="currentColor" stroke-opacity="${o}" stroke-width="1.8" stroke-linecap="round"/>`;
const ART = {
  sheets: `<g transform="rotate(-7 80 60)"><rect x="48" y="12" width="64" height="96" rx="5" fill="#fff" stroke="#14171C" stroke-opacity=".1"/></g>${PG}${BAND}${ln("M56 42h48M56 52h48M56 62h48M56 72h48M56 82h48M56 92h48", .25)}<path d="M62 34v68" stroke="#E5484D" stroke-opacity=".55" stroke-width="1.4"/>`,
  assign: `${PG}<rect x="58" y="22" width="44" height="8" rx="4" fill="currentColor"/><rect x="66" y="35" width="28" height="3.4" rx="1.7" fill="currentColor" fill-opacity=".4"/>${ln("M70 60h32M70 74h32M70 88h32")}<rect x="58" y="57" width="8" height="5" rx="1.5" fill="currentColor" fill-opacity=".5"/><rect x="58" y="71" width="8" height="5" rx="1.5" fill="currentColor" fill-opacity=".5"/><rect x="58" y="85" width="8" height="5" rx="1.5" fill="currentColor" fill-opacity=".5"/><g transform="rotate(32 116 84)"><rect x="112" y="58" width="8" height="34" rx="2" fill="#F59F00"/><rect x="112" y="58" width="8" height="6" rx="2" fill="#FF8787"/><path d="M112 92l4 9 4-9z" fill="#FFD8A8"/></g>`,
  exp: `${PG}<rect x="56" y="20" width="26" height="7" rx="3.5" fill="currentColor"/><rect x="88" y="19" width="16" height="12" rx="3" fill="none" stroke="currentColor" stroke-width="1.6"/>${ln("M56 38h48", .3)}<path d="M74 50h12M76.5 50v14l-9.5 17a4.5 4.5 0 0 0 4 6.5h18a4.5 4.5 0 0 0 4-6.5L83.5 64V50" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M70.5 80h19l3.2 5.8a3 3 0 0 1-2.6 4.5H70a3 3 0 0 1-2.6-4.5z" fill="currentColor" fill-opacity=".45"/><circle cx="78" cy="74" r="1.6" fill="currentColor" fill-opacity=".6"/><circle cx="84" cy="69" r="1.2" fill="currentColor" fill-opacity=".6"/>`,
  blank: `<rect x="40" y="20" width="64" height="92" rx="5" fill="#fff" stroke="#14171C" stroke-opacity=".08"/><rect x="46" y="15" width="64" height="92" rx="5" fill="#fff" stroke="#14171C" stroke-opacity=".1"/><rect x="52" y="10" width="64" height="92" rx="5" fill="#fff" stroke="#14171C" stroke-opacity=".14"/><circle cx="62" cy="21" r="3.4" fill="currentColor"/><rect x="69" y="19.3" width="16" height="3.4" rx="1.7" fill="currentColor" fill-opacity=".35"/>`,
  cert: `<rect x="20" y="22" width="120" height="82" rx="6" fill="#fff" stroke="#14171C" stroke-opacity=".12"/><rect x="27" y="29" width="106" height="68" rx="3" fill="none" stroke="currentColor" stroke-opacity=".5" stroke-dasharray="3 3"/><rect x="52" y="38" width="56" height="7" rx="3.5" fill="currentColor"/>${ln("M60 54h40M66 62h28", .3)}${ln("M40 86h32", .35)}<path d="M104 90l-4 12 8-4 8 4-4-12z" fill="currentColor" fill-opacity=".6"/><circle cx="108" cy="82" r="10" fill="currentColor"/><path d="M108 76.5l1.7 3.5 3.8.5-2.8 2.6.7 3.8-3.4-1.8-3.4 1.8.7-3.8-2.8-2.6 3.8-.5z" fill="#fff"/>`,
  index: `${PG}<rect x="56" y="20" width="30" height="7" rx="3.5" fill="currentColor"/><rect x="56" y="34" width="48" height="64" rx="3" fill="none" stroke="currentColor" stroke-opacity=".45" stroke-width="1.4"/><rect x="56" y="34" width="48" height="12" rx="3" fill="currentColor" fill-opacity=".18"/>${ln("M56 58h48M56 70h48M56 82h48", .3)}<path d="M66 34v64M92 34v64" stroke="currentColor" stroke-opacity=".3" stroke-width="1.4"/>`,
};

const card = it => {
  const art = it.img ? `<img src="${it.img}" alt="" loading="lazy">` : `<svg viewBox="0 0 160 120" aria-hidden="true">${ART[it.id] || ""}</svg>`;
  return `<article class="scard" data-id="${it.id}" data-q="0" style="--t:${it.hue}">
  <div class="simg">${art}</div>
  <div class="sname">${it.name}</div>
  <div class="srow"><span class="sprice">Rs ${it.price}</span>
    <div class="sctl"><button class="sadd splus" data-d="1" aria-label="Add ${it.name}">+</button>
      <div class="sq" role="group" aria-label="${it.name} quantity"><button class="sminus" data-d="-1" aria-label="One less">\u2212</button><b aria-live="polite">0</b><button class="splus" data-d="1" aria-label="One more">+</button></div>
    </div></div></article>`;
};

export function mount(host) {
  root = host;
  host.innerHTML = `<div class="sgrid">${ITEMS.map(card).join("")}</div>`;
  host.querySelectorAll(".scard").forEach(paint);
  host.onclick = e => {
    const b = e.target.closest("[data-d]"); if (!b || b.disabled) return;
    const id = b.closest(".scard").dataset.id;
    setQty(id, (cart.get(id) || 0) + +b.dataset.d);
  };
}

/* ---------- cart page: item list + bill, patched in place so taps never jump or lose focus ---------- */
const BACK = h("svg", { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round" }, h("path", { d: "M15 5l-7 7 7 7" }));
const R = n => "Rs " + n;
function sprite() {
  if (document.getElementById("art-sprite")) return;
  const d = document.createElement("div");
  d.innerHTML = `<svg id="art-sprite" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${Object.entries(ART).map(([k, v]) => `<symbol id="art-${k}" viewBox="0 0 160 120">${v}</symbol>`).join("")}</defs></svg>`;
  document.body.appendChild(d.firstChild);
}
const thumb = it => h("div", { class: "cthumb", style: `--t:${it.hue}` },
  it.img ? h("img", { src: it.img, alt: "" }) : h("svg", { viewBox: "0 0 160 120", "aria-hidden": "true" }, h("use", { href: "#art-" + it.id })));
const row = it => h("div", { class: "crow", style: `--t:${it.hue}` },
  thumb(it),
  h("div", { class: "cinfo" }, h("div", { class: "sname" }, it.name), h("div", { class: "sub" }, R(it.price) + " each")),
  h("div", { class: "cside" },
    h("div", { class: "sq" },
      h("button", { "data-d": "-1", "data-id": it.id, "aria-label": "One less " + it.name }, "\u2212"),
      h("b", null, it.qty),
      h("button", { "data-d": "1", "data-id": it.id, "aria-label": "One more " + it.name, disabled: it.qty >= MAX }, "+")),
    h("b", { class: "ctot" }, R(it.qty * it.price))));

export function mountCart(host, { onBack }) {
  sprite();
  const render = () => {
    const L = getCart(), n = count();
    vmount(host, h("div", { class: "cartwrap" },
      h("header", { class: "top" },
        h("button", { class: "ib", "data-c": "back", "aria-label": "Back to shop" }, BACK),
        h("div", null, h("h1", null, "Cart"), h("p", null, n ? `${n} item${n === 1 ? "" : "s"} \u00b7 ${R(total())}` : "Nothing yet"))),
      h("div", { class: "cbody" },
        !L.length
          ? [h("div", { class: "empty" }, "Your cart is empty", h("div", { class: "sub" }, "Add something from the shop")), h("button", { class: "big ghost", "data-c": "back" }, "Browse shop")]
          : [h("div", { class: "lbl", style: "margin:0" }, "Items"),
             ...L.map(row),
             h("div", { class: "lbl", style: "margin:4px 0 0" }, "Bill"),
             h("div", { class: "bill" },
               ...L.map(i => h("div", { class: "bl" }, h("div", null, i.name, h("small", null, `${R(i.price)} \u00d7 ${i.qty}`)), h("span", null, R(i.qty * i.price)))),
               h("div", { class: "bl tot" }, h("span", null, "Total"), h("span", null, R(total())))),
             h("button", { class: "big ghost", "data-c": "clear" }, "Clear cart")])));
  };
  host.onclick = e => {
    const c = e.target.closest("[data-c]"), b = e.target.closest("[data-d]");
    if (c) return c.dataset.c === "back" ? onBack() : clear();
    if (b && !b.disabled) setQty(b.dataset.id, (cart.get(b.dataset.id) || 0) + +b.dataset.d);
  };
  onChange(render); render();
}
