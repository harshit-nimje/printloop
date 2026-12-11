import test from "node:test"; import assert from "node:assert/strict";
import { capTable, refractXY, LENS, opticsFor, config } from "../pages/glass.js";

/* The tab lens's optics, checked as physics rather than as pixels. glass.js builds the displacement map in
   the browser (it needs a canvas), but every number in it comes from these two functions, and they are pure.
   R = 25 is the puck: 64x50 inside a 62 px bar, so the short side decides the radius of the cap. */
const R = 25;
const mag = (t, i) => { const rho = ((i + 0.5) / t.N) * R; return 1 / (1 - t.off[i] / rho) };

test("Snell: a flat surface does not bend light, a denser glass bends it more", () => {
  assert.ok(refractXY(0, 1.5).xy === 0, "no tilt, no deflection");   // -0 === 0; equal() would split the hairs
  const a = Math.abs(refractXY(0.5, 1.4).xy), b = Math.abs(refractXY(0.5, 1.6).xy);
  assert.ok(b > a, "a higher index of refraction must deflect further");
  assert.ok(refractXY(0.5, 1.5).z < 0, "the refracted ray still travels into the glass");
});

test("the cap's normal is the sphere's normal: slope 0 in the middle, hardest at the rim", () => {
  const t = capTable(1.5, LENS.thickness, LENS.curv);
  for (let i = 1; i < t.N; i++) assert.ok(t.slope[i] > t.slope[i - 1], "slope must rise monotonically");
  assert.ok(t.slope[0] < 0.02, "the centre of a lens is flat to the eye");
  // tan(slope) at u -> 1 is 1/sqrt(curv^2 - 1), the exact rim normal of a sphere of radius curv*R
  assert.ok(Math.abs(t.slope[t.N - 1] - 1 / Math.sqrt(LENS.curv ** 2 - 1)) < 0.01);
});

test("the whole face magnifies, not just the lip — that is what makes it a lens", () => {
  const t = capTable(1.5, LENS.thickness, LENS.curv);
  const mid = mag(t, Math.round(t.N * 0.25)), rim = mag(t, t.N - 1);
  assert.ok(mid > 1.1, `the middle of the lens must magnify, got ${mid.toFixed(3)}`);
  assert.ok(rim > mid, "a real lens magnifies harder at the rim than at the centre");
  assert.ok(rim < 1.6, `the rim must not run away, got ${rim.toFixed(3)}`);
  for (let i = 0; i < t.N; i++) assert.ok(t.off[i] < ((i + 0.5) / t.N) * R, "every sample must land inside the puck");
});

test("blue bends further than red, which is the fringe", () => {
  const t = capTable(1.5, LENS.thickness, LENS.curv);
  const r = capTable(1.5 - 0.0612, LENS.thickness, LENS.curv), b = capTable(1.5 + 0.0612, LENS.thickness, LENS.curv);
  const at = t.N - 1;
  assert.ok(b.off[at] > t.off[at] && t.off[at] > r.off[at], "the three passes must not collapse into one");
});

test("the lens is the only pane with a full-face cap, and the slab keeps its bevel", () => {
  const l = opticsFor("lens"), s = opticsFor("");
  assert.equal(l.full, true);
  assert.equal(s.full, false);
  assert.equal(config.full, false, "every other pane in the app is still a bevelled slab");
  assert.ok(l.dispersion > s.dispersion, "the lens carries the loudest fringe");
  // a flatter cap (higher curv) must magnify less: the knob has to work in the direction it is documented
  const flat = mag(capTable(1.5, LENS.thickness, 3), capTable(1.5, LENS.thickness, 3).N - 1);
  const steep = mag(capTable(1.5, LENS.thickness, 1.6), capTable(1.5, LENS.thickness, 1.6).N - 1);
  assert.ok(steep > flat, "a tighter curvature radius must magnify more");
});
