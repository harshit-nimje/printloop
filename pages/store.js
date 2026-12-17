import { h, mount as vmount, buzz } from "./ui.js";
import { ITEMS, L as LIMITS } from "./core.js";
// store.js: the Shop page. Preset xerox items as cards with a live +/- counter.
// Cart lives here (in memory); the cart page and "Send to group" read it through getCart().
// The items and their prices live in core.js, so the worker can price an order from the same list.
// Set `img` on an item to a path (e.g. "img/sheets.jpg") to use a real photo instead of the drawing.
//
// 6.14.0 — an item can now come in variants (a pen in blue or black, a file in plastic or paper). Each variant is
// its own row in core.js ITEMS, because that is the list the worker prices an order from, and a price is per thing
// sold. What the page draws is one card per group, with the variant picked inside it: two taps for two pens in two
// colours, and a cart line that says which one you asked for.
// 6.19.4 — the cap is L.maxCopies, the same number /api/config ships and the worker prices an order against. A
// second copy here meant raising it left the shop grid clamping at 50 while the server accepted more.
const MAX = () => LIMITS.maxCopies, cart = new Map(), subs = new Set();
let root = null;

// a group is a card; a group of one is just the item
const GROUPS = (() => {
  const m = new Map();
  for (const it of ITEMS) { const k = it.group || it.id; if (!m.has(k)) m.set(k, []); m.get(k).push(it) }
  return [...m.entries()].map(([key, list]) => ({ key, list }));
})();
const shown = new Map(GROUPS.map(g => [g.key, g.list[0].id]));   // group -> the variant on screen
const skuOf = g => g.list.find(i => i.id === shown.get(g.key)) || g.list[0];
const groupOf = id => GROUPS.find(g => g.list.some(i => i.id === id));
const esc = t => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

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
  card.querySelector(".splus").disabled = q >= MAX();
}
export function setQty(id, q) {
  q = Math.max(0, Math.min(MAX(), q));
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
  // a pen, laid on a slant, in the ink you picked: the card's --t is the variant's colour, so the same drawing
  // reads blue or black without a second file
  // 6.14.1 — a white barrel with the ink as the cap and the nib. The old drawing was solid currentColor, so the
  // black pen was a black shape on a dark card and simply disappeared.
  pen: `<g transform="rotate(-34 80 60)"><rect x="71" y="14" width="18" height="74" rx="9" fill="#fff" stroke="currentColor" stroke-width="2"/><rect x="71" y="14" width="18" height="25" rx="9" fill="currentColor"/><rect x="69" y="33" width="22" height="7" rx="3.5" fill="currentColor" fill-opacity=".9"/><path d="M71 88h18l-9 15z" fill="#fff" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M80 105l-2.8-6h5.6z" fill="currentColor"/><rect x="75" y="20" width="3.6" height="46" rx="1.8" fill="#fff" fill-opacity=".5"/></g>`,
  // a document file: the folder behind, the sheet in front
  // the cover is solid in the variant's colour, the sheet on it is white: a 20%-opacity wash of brown vanished
  // on a dark card
  file: `<path d="M38 26h30l9 11h45a6 6 0 0 1 6 6v52a6 6 0 0 1-6 6H38a6 6 0 0 1-6-6V32a6 6 0 0 1 6-6z" fill="currentColor" fill-opacity=".9"/><path d="M32 50h96v45a6 6 0 0 1-6 6H38a6 6 0 0 1-6-6z" fill="currentColor"/><rect x="58" y="24" width="44" height="40" rx="3.5" fill="#fff"/><path d="M66 36h28M66 45h28M66 54h18" stroke="currentColor" stroke-opacity=".55" stroke-width="2" stroke-linecap="round"/>`,
};

const art = it => it.img ? `<img src="${it.img}" alt="" loading="lazy">` : `<svg viewBox="0 0 160 120" aria-hidden="true">${ART[it.group || it.id] || ""}</svg>`;

const inner = (g, it) => `
  <div class="simg">${art(it)}${g.list.length > 1 ? `<div class="svar" role="group" aria-label="${esc(g.key)} variant" style="--n:${g.list.length};--i:${g.list.findIndex(v => v.id === it.id)}">
    <span class="svthumb" aria-hidden="true"></span>${g.list.map(v =>
    `<button class="sv${v.id === it.id ? " on" : ""}" data-v="${v.id}" aria-pressed="${v.id === it.id}"><i style="--v:${v.hue}"></i>${esc(v.variant || v.name)}</button>`).join("")}</div>` : ""}</div>
  <div class="sname">${esc(it.name)}</div>
  <div class="srow"><span class="sprice">Rs ${it.price}</span>
    <div class="sctl"><button class="sadd splus" data-d="1" aria-label="Add ${esc(it.name)}">+</button>
      <div class="sq" role="group" aria-label="${esc(it.name)} quantity"><button class="sminus" data-d="-1" aria-label="One less">\u2212</button><b aria-live="polite">0</b><button class="splus" data-d="1" aria-label="One more">+</button></div>
    </div></div>`;

const cardHTML = g => {
  const it = skuOf(g);
  return `<article class="scard" data-id="${it.id}" data-group="${g.key}" data-q="0" style="--t:${it.hue}">${inner(g, it)}</article>`;
};

// switching a variant swaps the whole card body: the price, the add button's colour and the cart line all follow
// the thing being sold, and the count that stays on screen is that variant's own
function drawCard(g) {
  const card = root?.querySelector(`.scard[data-group="${g.key}"]`); if (!card) return;
  const it = skuOf(g);
  card.dataset.id = it.id; card.style.setProperty("--t", it.hue);
  card.innerHTML = inner(g, it);
  paint(card);
}

export function mount(host) {
  root = host;
  host.innerHTML = `<div class="sgrid">${GROUPS.map(cardHTML).join("")}</div>`;
  host.querySelectorAll(".scard").forEach(paint);
  host.onclick = e => {
    const v = e.target.closest("[data-v]");
    if (v) { buzz(15); const g = groupOf(v.dataset.v); if (g) { shown.set(g.key, v.dataset.v); drawCard(g) } return }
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
  it.img ? h("img", { src: it.img, alt: "" }) : h("svg", { viewBox: "0 0 160 120", "aria-hidden": "true" }, h("use", { href: "#art-" + (it.group || it.id) })));
const row = it => h("div", { class: "crow", style: `--t:${it.hue}` },
  thumb(it),
  h("div", { class: "cinfo" }, h("div", { class: "sname" }, it.name), h("div", { class: "sub" }, R(it.price) + " each")),
  h("div", { class: "cside" },
    h("div", { class: "sq" },
      h("button", { "data-d": "-1", "data-id": it.id, "aria-label": "One less " + it.name }, "\u2212"),
      h("b", null, it.qty),
      h("button", { "data-d": "1", "data-id": it.id, "aria-label": "One more " + it.name, disabled: it.qty >= MAX() }, "+")),
    h("b", { class: "ctot" }, R(it.qty * it.price))));

export function mountCart(host, { onBack }) {
  sprite();
  // 6.19.4 — the unsubscribe used to be thrown away, and this runs on every visit to the page: each open added
  // another subscriber, so one tap redrew the cart once per past visit, forever.
  const off = onChange(() => render());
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
    if (b && !b.disabled) { buzz(15); setQty(b.dataset.id, (cart.get(b.dataset.id) || 0) + +b.dataset.d) }
  };
  render();
  return { stop: () => off() }
}
