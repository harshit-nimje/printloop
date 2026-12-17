// Frontend audit of pages/app.js. The file needs a DOM, so these are source checks: each one pins the line that
// fixed a concrete failure, with the failure in the message.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../pages/app.js", import.meta.url), "utf8");
// 7.18.0 — the student's side of the counter moved to its own module. A rule about that code is pinned against the
// file that holds it now, so the test keeps naming the line that fixed the failure.
const shopf = readFileSync(new URL("../pages/shopflow.js", import.meta.url), "utf8");

test("coming back from the UPI app asks 'did it go through' even though the shop sheet is still open", () => {
  // the shop sheet stays open across the trip; `if (sh.open) return` made the question unreachable in a live tab
  assert.match(shopf, /if \(state\.sheetOpen\(\) && state\.pay\(\)\?\.kind !== "shop"\) return;/);
});

test("closing the xerox or shop sheet drops the payment, so polling and the stale-shell reload are not held for good", () => {
  assert.match(app, /popLayer\("sheet"\); if \(pay && pay\.kind !== "classmate"\) pay = null/);
});

test("closing checkout while 'Yes, I paid' is in flight does not crash on a null pay", () => {
  assert.match(app, /if \(pay === p\) \{ clearTimeout\(p\.t\); payStep\("done"\); renderPay\(\) \}/);
});

test("two quick taps on the Shop tab share one module load and still open the page", () => {
  assert.match(app, /shopLoading \|\|= run\(/);
  assert.doesNotMatch(app, /if \(shopLoading\) return;/);
  assert.match(app, /if \(!shopMod\) \{\s*m\.mount\(/);
});

test("'Yes, paid' cannot send the order twice", () => {
  assert.match(app, /a === "shopyes"\) \{ if \(t\.disabled\) return; t\.disabled = true;/);
});

test("signing out cancels the refresh in the air, so it cannot repaint the signed-out feed", () => {
  const i = app.indexOf("function logout()"), body = app.slice(i, app.indexOf("async function boot()"));
  assert.match(body, /ctl\?\.abort\(\); clearTimeout\(rt\); applied = \+\+seq;/);
});

test("a late page count only redraws the Add sheet when the Add sheet is the one on screen", () => {
  assert.match(app, /const addOpen = \(\) => sh\.open && !!sh\.querySelector\('\[data-act="send"\]'\)/);
  assert.equal((app.match(/if \(addOpen\(\)\) addSheet\(\)/g) || []).length, 2);
  assert.doesNotMatch(app, /if \(sh\.open\) addSheet\(\)/);
});

test("dead code stays out: no UPI-save handler without a field, no run-minutes picker without chips", () => {
  for (const w of ["saveupi", "runpick", "runMin", "boardSeq", "boardOpen"]) assert.ok(!app.includes(w), w);
});

test("the card is its own module, and it does not import the app", () => {
  // 7.26.0 — the timeline, the action row, the chips and the card moved out of pages/app.js (3,062 lines) into
  // pages/feed.js, the same way the student's side of the counter left in 7.18.0. The split is only worth having if
  // the direction is one-way: app.js imports the factory, the factory imports nothing from app.js.
  const feed = readFileSync(new URL("../pages/feed.js", import.meta.url), "utf8");
  assert.match(feed, /export function createFeed/, "the card factory is gone");
  assert.ok(!/from "\.\/app\.js"/.test(feed), "pages/feed.js imports pages/app.js — that is the cycle the split avoids");
  assert.ok(!/document\.|window\./.test(feed.replace(/\/\/[^\n]*/g, "")), "pages/feed.js touches the DOM directly; it renders through h()");
  for (const f of ["card", "row", "action", "timeline", "chips"])
    assert.match(feed, new RegExp(`\\b${f}\\b`), `feed.js no longer draws ${f}`);
  // and the app really uses it, rather than keeping a copy
  assert.match(app, /const feed = createFeed\(/, "app.js does not build the feed factory");
  assert.match(app, /feed\.card\(/, "app.js draws a card without it");
});
