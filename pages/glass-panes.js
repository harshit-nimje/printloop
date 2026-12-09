/* Which elements wear the glass. Both engines (glass-gl.js, glass.js) ask here, so there is ONE list and one rule: the
   glass is mapped onto the real buttons and docks that are on screen right now, wherever they are, and follows them
   when they move, appear or go. It is not a set of maps painted for four fixed spots.
   Every element found gets the class .lg-pane; glass.css styles that class, so a new control joins by adding its
   selector below, with no engine or CSS change. */
export const SEL = [
  "#app>.dock",                 // the bottom dock
  ".runpair", ".dock .pill.main",   // Run and Add a print
  ".navpill",                   // the tab bar
  ".cartbar",                   // the order bar above the dock on Shop
  ".top .ib", ".top .cartb",    // header buttons: theme, cart, back
];
export const MAX = 10;   // one draw per pane: a handful of small rectangles, never a full-screen pass

// Visible, on screen, and not inside a full-screen panel: a panel paints over the canvas, so glass under it would be
// either hidden or, worse, left behind as a ghost.
export function findPanes() {
  const out = [];
  const all = document.querySelectorAll(SEL.join(","));
  for (let i = 0; i < all.length && out.length < MAX; i++) {
    const el = all[i];
    if (out.includes(el) || el.offsetParent === null || el.closest(".panel")) continue;
    if (getComputedStyle(el).visibility === "hidden") continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.right <= 0 || r.left >= innerWidth || r.bottom <= 0 || r.top >= innerHeight) continue;
    out.push(el);
  }
  const marked = document.querySelectorAll(".lg-pane");
  for (let i = 0; i < marked.length; i++) if (!out.includes(marked[i])) marked[i].classList.remove("lg-pane");
  for (const el of out) el.classList.add("lg-pane");
  return out;
}
export const sameSet = (a, b) => a.length === b.length && a.every((el, i) => el === b[i]);
export function clearPanes() {
  const marked = document.querySelectorAll(".lg-pane");
  for (let i = 0; i < marked.length; i++) marked[i].classList.remove("lg-pane");
}
