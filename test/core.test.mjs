import test from "node:test"; import assert from "node:assert/strict";
import { cost, bill, payers, T, due, bucket, parseRange, setLimits, L, pushState } from "../pages/core.js";
const j = (o = {}) => ({ owner: "o", pages: 10, copies: 1, wants: {}, colour: false, due: 0, ...o });
test("cost: B&W 10p x2 copies = 43", () => assert.equal(cost(j({ copies: 2 })), 10 * 2 * 2 + 3));
test("cost: colour + wants counted", () => assert.equal(cost(j({ colour: true, wants: { a: 2 } })), 10 * 3 * 8 + 3));
test("cost: final amt wins", () => assert.equal(cost(j({ amt: 99 })), 99));
test("T sums wants", () => assert.equal(T(j({ copies: 2, wants: { a: 1, b: 3 } })), 6));
test("limits from server override defaults", () => { setLimits({ RB: 3, bogus: 1 }); assert.equal(L.RB, 3); assert.equal(L.bogus, undefined); setLimits({ RB: 2 }) });
test("due chips", () => { const n = 1e12; assert.deepEqual(due({ due: n - 1 }, n), ["Overdue", "urgent"]); assert.deepEqual(due({ due: n + 30 * 6e4 }, n), ["Due in 30m", "urgent"]); assert.deepEqual(due({ due: n + 5 * 36e5 }, n), ["Due in 5h", "due"]); assert.deepEqual(due({ due: n + 30 * 36e5 }, n), ["Due tomorrow", "due"]); assert.deepEqual(due({ due: n + 72 * 36e5 }, n), ["Due in 3d", "due"]); assert.equal(bucket({ due: n + 2 * 864e5 }, n), "Later") });
test("parseRange", () => { assert.deepEqual(parseRange("1-3,5", 10), [0, 1, 2, 4]); assert.deepEqual(parseRange("4,2", 5), [3, 1]); assert.deepEqual(parseRange("2-2,2,9", 5), [1]); assert.deepEqual(parseRange("3-1", 5), [2, 1, 0]); assert.deepEqual(parseRange("x", 5), []) });
test("bill: owner pays print + extra xerox + fee", () => { const b = bill(j({ copies: 2 }), "o"); assert.deepEqual(b.ls.map(l => l.a), [20, 20, 3]); assert.equal(b.total, 43) });
test("bill: +1 classmate pays xerox only, Rs2 per page, no fee", () => assert.equal(bill(j({ wants: { a: 3 } }), "a").total, 3 * 10 * 2));
test("bill: colour copies use the colour rate", () => assert.equal(bill(j({ colour: true, wants: { a: 1 } }), "a").total, 80));
test("bill: a shop order is one line at its fixed amount, not pages x rate", () => { const o = j({ amt: 52, pages: 1 }); assert.equal(bill(o, "o").total, 52); assert.equal(bill(o, "o").ls.length, 1); assert.equal(cost(o), 52) });
test("everyone's bills add up to cost()", () => { const x = j({ copies: 2, wants: { a: 1, b: 2 }, colour: true }); assert.equal(payers(x).reduce((s, u) => s + bill(x, u).total, 0), cost(x)) });
test("the runner never pays themselves: carrying a job you asked a copy of is free", () => {
  const x = j({ copies: 1, wants: { a: 1 }, runner: "a" });
  assert.deepEqual(bill(x, "a"), { ls: [], total: 0 }, "no bill from yourself");
  assert.deepEqual(payers(x), ["o"], "the runner is not a payer");
  assert.equal(cost(x), 23, "cost is what the owner owes: 10x2 + 3");
  assert.equal(payers(x).reduce((s, u) => s + bill(x, u).total, 0), cost(x), "and the bills still add up");
});
test("a runner's own copies still count in T, so the pages printed stay honest", () => {
  const x = j({ copies: 1, wants: { a: 2, b: 1 }, runner: "a" });
  assert.equal(T(x), 4);
  assert.deepEqual(payers(x).sort(), ["b", "o"]);
});
test("overdue: stale 12h past due, deleted 3 days past due, only while open", async () => {
  const { stale, goneAt, KEEP } = await import("../pages/core.js");
  const n = 1e12, h = 36e5;
  assert.equal(stale({ status: "open", due: n - 11 * h }, n), false, "11h late is not stale yet");
  assert.equal(stale({ status: "open", due: n - 13 * h }, n), true);
  assert.equal(stale({ status: "taken", due: n - 50 * h }, n), false, "a job in someone's run is never stale");
  assert.equal(goneAt({ due: n }), n + KEEP);
  assert.equal(KEEP, 3 * 24 * h);
});

test("pushState: what the Notifications row says, in every case", () => {
  const base = { configured: true, supported: true, ios: false, standalone: false, permission: "default" };
  assert.equal(pushState({ ...base, configured: false }), "off", "no VAPID secrets: the feature does not exist");
  assert.equal(pushState({ ...base, supported: false }), "unsupported");
  assert.equal(pushState({ ...base, ios: true }), "ios-install", "an iPhone in a Safari tab cannot be asked at all");
  assert.equal(pushState({ ...base, ios: true, standalone: true }), "ask", "installed on iOS is a normal ask");
  assert.equal(pushState({ ...base, permission: "denied" }), "blocked");
  assert.equal(pushState({ ...base, permission: "granted" }), "on");
  assert.equal(pushState(base), "ask");
  // configured:false wins over everything, so a dormant deploy shows no row even on a blocked browser
  assert.equal(pushState({ ...base, configured: false, permission: "denied", ios: true }), "off");
});
test("a settled print is billed as a print, and a paid shop order keeps its cart price", () => {
  const paid = j({ status: "paid", amt: 23, runner: "r" }); // amt here is the settled total, not a cart
  assert.deepEqual(bill(paid, "o").ls.map(l => l.t), ["Print", "Runner fee"]);
  const order = j({ status: "paid", amt: 40, file: "Shop order", pages: 1 });
  assert.equal(cost(order), 40); assert.equal(bill(order, "o").total, 40);
});
