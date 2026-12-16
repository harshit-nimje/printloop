// Regression tests for the frontend audit (core.js, ui.js, tools.js, scan.js, boot-tips.js). Source-text checks
// where the code needs a browser, plain calls where it does not.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseRange } from "../pages/core.js";

const src = f => readFileSync(new URL("../pages/" + f, import.meta.url), "utf8");

test("parseRange: a huge or infinite bound is clamped, not walked", () => {
  const t = Date.now();
  assert.deepEqual(parseRange("1-99999999999", 3), [0, 1, 2]);
  assert.deepEqual(parseRange("99999999999-2", 3), [2, 1]);
  assert.deepEqual(parseRange("5-" + "9".repeat(400), 3), []);
  assert.deepEqual(parseRange("0-2", 5), [0, 1]);
  assert.deepEqual(parseRange("7-9", 5), []);
  assert.ok(Date.now() - t < 500);
});

test("tools: a swapped file drops the page grid and the blackout state of the old one", () => {
  const s = src("tools.js");
  assert.match(s, /const clr = \(\) => \{ ord = \[\]/);
  assert.match(s, /if \(k === "set"\) clr\(\)/);
});

test("tools: JPEG output is painted on white (JPEG has no alpha)", () => {
  const s = src("tools.js");
  assert.match(s, /type === "image\/jpeg"\) \{ x\.fillStyle = "#fff"/);
});

test("tools: a tab never reaches pdf-lib's WinAnsi encoder", () => {
  assert.match(src("tools.js"), /const san = [^\n]*\.replace\(\/\\t\/g, " "\)/);
});

test("ui.list: a node whose tag changed keeps its key", () => {
  assert.match(src("ui.js"), /n = patch\(n, it\.v\); n\.dataset\.k = it\.k/);
});

test("scan: no timer is started after stop()", () => {
  assert.match(src("scan.js"), /if \(stopped\) return;[^\n]*\n\s*const cv = /);
});

test("boot tips: nothing rotates once the app is up", () => {
  assert.match(src("boot-tips.js"), /if\(window\.plBootDone\) return;/);
});
