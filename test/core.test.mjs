import test from "node:test"; import assert from "node:assert/strict";
import { cost, billed, bill, payers, T, sheets, rate, unit, ppOf, rateOf, due, bucket, parseRange, setLimits, L, pushState, padFor } from "../pages/core.js";
const j = (o = {}) => ({ owner: "o", pages: 10, copies: 1, wants: {}, colour: false, due: 0, ...o });
// rates are per sheet: Rs 3 B&W one side, Rs 5 B&W two side, Rs 6 colour one side, Rs 12 colour two side,
// and no runner fee anywhere. A copy costs what the print costs.
test("cost: B&W 10p x2 copies = 60", () => assert.equal(cost(j({ copies: 2 })), 2 * 10 * 3));
test("cost: colour + wants counted", () => assert.equal(cost(j({ colour: true, wants: { a: 2 } })), 3 * 10 * 6));
test("two-side is charged per sheet: 10 pages = 5 sheets", () => {
  assert.equal(sheets(j({ two: true })), 5);
  assert.equal(sheets(j({ two: true, pages: 9 })), 5, "an odd page still needs its own sheet");
  assert.equal(rate(j({ two: true })), 5, "B&W two side");
  assert.equal(rate(j({ two: true, colour: true })), 12, "colour two side");
  assert.equal(cost(j({ two: true })), 25, "5 sheets x Rs 5");
  assert.equal(cost(j({ two: true, pages: 10, copies: 2 })), 50);
  assert.equal(cost(j({ two: true, colour: true })), 60, "5 sheets x Rs 12");
});
test("a print bills at the price it was posted at, not today's", () => {
  // pp is the price of one copy, frozen on the row: a later price change is for new prints only
  const x = j({ pp: 40, copies: 2 });
  assert.equal(ppOf(x), 40);
  assert.equal(rateOf(x), 4, "40 for 10 sheets is Rs 4 a sheet, whatever the rate list says now");
  assert.equal(bill(x, "o").total, 80, "the print and its extra copy, both at the frozen price");
  assert.equal(billed(x), 80);
  // a row from before the column falls back to the live rates
  assert.equal(ppOf(j()), 30);
  assert.equal(ppOf(j({ pp: null })), 30);
});
test("no runner fee is charged to anyone", () => {
  const b = bill(j({ copies: 3 }), "o");
  assert.deepEqual(b.ls.map(l => l.t), ["Print", "Extra copies \u00b7 xerox"], "a fee line came back");
  assert.equal(b.total, 90);
});
test("cost: final amt wins", () => assert.equal(cost(j({ amt: 99 })), 99));
test("T sums wants", () => assert.equal(T(j({ copies: 2, wants: { a: 1, b: 3 } })), 6));
test("limits from server override defaults", () => {
  // restore the value that was there, not a number written into the test: hardcoding it here is how every
  // price below this line kept running at the old rate after the rates changed
  const was = L.RB;
  setLimits({ RB: was + 1, bogus: 1 });
  assert.equal(L.RB, was + 1);
  assert.equal(L.bogus, undefined);
  setLimits({ RB: was });
  assert.equal(L.RB, was);
});
test("due chips", () => { const n = 1e12; assert.deepEqual(due({ due: n - 1 }, n), ["Overdue", "urgent"]); assert.deepEqual(due({ due: n + 30 * 6e4 }, n), ["Due in 30m", "urgent"]); assert.deepEqual(due({ due: n + 5 * 36e5 }, n), ["Due in 5h", "due"]); assert.deepEqual(due({ due: n + 30 * 36e5 }, n), ["Due tomorrow", "due"]); assert.deepEqual(due({ due: n + 72 * 36e5 }, n), ["Due in 3d", "due"]); assert.equal(bucket({ due: n + 2 * 864e5 }, n), "Later") });
test("parseRange", () => { assert.deepEqual(parseRange("1-3,5", 10), [0, 1, 2, 4]); assert.deepEqual(parseRange("4,2", 5), [3, 1]); assert.deepEqual(parseRange("2-2,2,9", 5), [1]); assert.deepEqual(parseRange("3-1", 5), [2, 1, 0]); assert.deepEqual(parseRange("x", 5), []) });
test("bill: owner pays print + extra copies, and nothing else", () => { const b = bill(j({ copies: 2 }), "o"); assert.deepEqual(b.ls.map(l => l.a), [30, 30]); assert.equal(b.total, 60) });
test("bill: +1 classmate pays their copies at the same sheet price", () => assert.equal(bill(j({ wants: { a: 3 } }), "a").total, 3 * 10 * 3));
test("bill: colour copies use the colour rate", () => assert.equal(bill(j({ colour: true, wants: { a: 1 } }), "a").total, 10 * 6));
test("bill: a shop order is one line at its fixed amount, not pages x rate", () => { const o = j({ amt: 52, pages: 1 }); assert.equal(bill(o, "o").total, 52); assert.equal(bill(o, "o").ls.length, 1); assert.equal(cost(o), 52) });
test("billed: what the xerox charges, with no runner fee in it", () => {
  // carrying your own print: nothing changes hands, but the shop still wants its money
  const own = j({ pages: 10, copies: 1, runner: "o" });
  assert.equal(cost(own), 0, "a self-carried print costs the group nothing");
  assert.equal(billed(own), 30, "but ten B&W sheets are Rs 30 at the machine");
  // carrying earns nothing, so billed and cost are the same number for a carried print
  const carried = j({ pages: 10, copies: 1, runner: "r" });
  assert.equal(billed(carried), 30);
  assert.equal(cost(carried), 30, "no fee: the runner collects exactly what the machine charges");
  // every copy is a sheet at the same price
  assert.equal(billed(j({ pages: 10, copies: 3, wants: { a: 2 }, runner: "o" })), 5 * 30);
  // a shop order is its cart price, not pages x rate
  assert.equal(billed(j({ amt: 52, pages: 1 })), 52);
});

test("everyone's bills add up to cost()", () => { const x = j({ copies: 2, wants: { a: 1, b: 2 }, colour: true }); assert.equal(payers(x).reduce((s, u) => s + bill(x, u).total, 0), cost(x)) });
test("the runner never pays themselves: carrying a job you asked a copy of is free", () => {
  const x = j({ copies: 1, wants: { a: 1 }, runner: "a" });
  const b = bill(x, "a");
  assert.equal(b.total, 0, "no bill from yourself");
  assert.equal(b.xerox, true, "those copies are settled at the machine");
  assert.deepEqual(b.ls.map(l => [l.t, l.a]), [["+1 copies \u00b7 xerox", 30]], "and their value is on the bill, not hidden");
  assert.deepEqual(payers(x), ["o"], "the runner is not a payer");
  assert.equal(cost(x), 30, "cost is what the owner owes: 10 sheets x Rs 3, no fee");
  assert.equal(payers(x).reduce((s, u) => s + bill(x, u).total, 0), cost(x), "and the bills still add up");
});
test("carrying your own print: the value is shown, nothing is charged, and the xerox still gets paid", () => {
  const own = j({ pages: 10, copies: 1, runner: "o" });
  const b = bill(own, "o");
  assert.equal(b.total, 0, "nobody owes anybody");
  assert.equal(b.xerox, true, "you settle it at the machine");
  assert.deepEqual(b.ls.map(l => [l.t, l.a]), [["Print", 30]], "the print is on the bill at its full value");
  assert.equal(billed(own), 30, "which is exactly what the xerox will ask for");
  assert.equal(cost(own), 0, "and the group owes nothing");
  // a carried print of someone else's: the runner fronts the machine and collects from the owner
  const carried = j({ pages: 10, copies: 1, runner: "r" });
  assert.equal(bill(carried, "r").total, 0, "the runner still owes nobody");
  assert.equal(billed(carried), cost(carried), "and collects exactly what the machine charged");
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
  const paid = j({ status: "paid", amt: 30, runner: "r" }); // amt here is the settled total, not a cart
  assert.deepEqual(bill(paid, "o").ls.map(l => l.t), ["Print"], "a settled print has no fee line either");
  const order = j({ status: "paid", amt: 40, file: "Shop order", pages: 1 });
  assert.equal(cost(order), 40); assert.equal(bill(order, "o").total, 40);
});

test("a shop order you carry yourself is worth money and owes you nothing", () => {
  const own = { id: "s1", owner: "o", runner: "o", amt: 20, file: "Shop order", status: "taken" };
  assert.equal(billed(own), 20, "the cart is still Rs 20 at the counter");
  assert.equal(cost(own), 0, "nobody owes anybody");
  const b = bill(own, "o");
  assert.equal(b.total, 0, "and nothing is collectable");
  assert.equal(b.xerox, true, "it is settled at the machine");
  assert.deepEqual(b.ls.map(l => l.a), [20], "with the value on the bill");
  const carried = { ...own, id: "s2", owner: "x" };
  assert.equal(cost(carried), 20, "carrying someone else's cart collects the whole amount");
  assert.equal(billed(carried), 20);
});

test("A3 is two A4 sheets of paper, priced as one sheet at twice the rate", () => {
  const a4 = j({ pages: 10, copies: 1 });
  const a3 = j({ pages: 10, copies: 1, size: "A3" });
  assert.equal(billed(a4), 30, "10 B&W A4 sheets at Rs 3");
  assert.equal(billed(a3), 60, "the same job on A3 is twice the paper");
  assert.equal(sheets(a3), 10, "one page is still one side of one sheet");
  assert.equal(unit(a3), 60, "and the frozen copy price doubles with it");
  assert.equal(billed(j({ pages: 10, two: true, size: "A3" })), 5 * 10, "two-side A3: 5 sheets at Rs 5 x 2");
  assert.equal(billed(j({ pages: 10, colour: true, size: "A3" })), 10 * 12, "colour A3: 10 sheets at Rs 6 x 2");
  assert.equal(bill(a3, "o").total, 60, "and the bill follows the rate");
});

test("a printed print is only visible to the people it concerns", async () => {
  const { visible, party } = await import("../pages/core.js");
  const j = { owner: "a", runner: "b", wants: { c: 1 }, status: "open" };
  // open and taken stay in the class chat: anyone can still take them
  for (const st of ["open", "taken"]) for (const u of ["a", "b", "c", "d"]) assert.equal(visible({ ...j, status: st }, u), true);
  // printed and paid are between the owner, the runner and whoever asked for a copy
  for (const st of ["printed", "paid"]) {
    for (const u of ["a", "b", "c"]) assert.equal(visible({ ...j, status: st }, u), true, `${u} lost a ${st} print of their own`);
    assert.equal(visible({ ...j, status: st }, "d"), false, `a stranger keeps a ${st} print`);
  }
  // a print nobody asked for still belongs to its owner and its runner
  assert.equal(party({ owner: "a", runner: "b", wants: {} }, "a"), true);
  assert.equal(party({ owner: "a", runner: "b", wants: {} }, "d"), false);
});

test("padFor: an odd run takes one blank when the chain prints 2-sided", () => {
  assert.equal(padFor(3, true), 1, "3 pages end on a front, so the next document would start on its back");
  assert.equal(padFor(1, true), 1, "a single page is a front on its own");
  assert.equal(padFor(2, true), 0, "an even run already ends on a back");
  assert.equal(padFor(3, false), 0, "single-sided pages each get their own sheet, so nothing is shared");
  assert.equal(padFor(0, true), 0, "nothing to close out");
});
