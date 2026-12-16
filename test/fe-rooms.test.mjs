// Frontend audit of the To-Do, Share and coach pages: static source checks (these modules need a DOM).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = f => readFileSync(new URL("../pages/" + f, import.meta.url), "utf8");

test("share: a session that outlived its await cannot open a room, and stop() clears every timer and handler", () => {
  const s = read("share.js");
  assert.match(s, /gen\+\+; clearInterval\(tick\)/, "stop() does not bump the session counter");
  assert.match(s, /clearTimeout\(nudgeT\)/, "the 'still trying' nudge survives stop()");
  assert.match(s, /dc\.onclose = dc\.onerror = dc\.onmessage = null/, "a closed channel still reports a drop into the next session");
  assert.equal((s.match(/g !== gen/g) || []).length >= 6, true, "roll/join/room do not check their session");
});

test("share: a typed code never reuses the link's key or an old key", () => {
  const s = read("share.js");
  assert.match(s, /join\(typed, typed === prefill \? prefillKey : ""\)/);
  assert.match(s, /key = null; keySrc = "none";\s+\/\/ a key from an earlier code/);
});

test("share: files can be added once connected, and a short file is not saved", () => {
  const s = read("share.js");
  assert.match(s, /\(phase === "live" && out\.length\) \|\| pumping/);
  assert.match(s, /cur\.got !== cur\.size/);
});

test("todo: a failed post removes its rule so tick() cannot fire it later", () => {
  const t = read("todo.js");
  assert.match(t, /if \(!rule\.done\) \{ S\.items = S\.items\.filter\(\(x\) => x !== rule\)/);
  assert.match(t, /if \(rule && !rule\.done\) S\.items = S\.items\.filter/);
  assert.match(t, /go\.disabled = true; goMe\.disabled = true/);
});

test("todo: a load waits for queued writes and keeps rows made while it was out", () => {
  const t = read("todo.js");
  assert.match(t, /await q;\s+\/\/ let taps already on their way land first/);
  assert.match(t, /my !== loadN/);
  assert.match(t, /x\.updated >= t0/);
});

test("coach: finishing the walk removes the step's listeners", () => {
  const c = read("coach.js");
  assert.match(c, /if \(tapOff\) \{ tapOff\(\); tapOff = null \}/);
  assert.match(c, /removeEventListener\("scroll", place, true\)/);
});
