// ledger.js — the khatabook, as a function of the feed.
//
// The arithmetic is the part that must not be wrong, and until 6.16.5 the only way to check it was to boot the app
// in a browser and read the screen. totals() is a pure function of jobs and an id, so it is a table here.
import test from "node:test";
import assert from "node:assert/strict";
import { totals, createLedger } from "../pages/ledger.js";

const ME = "u-me", AARAV = "u-aarav", RIYA = "u-riya";

// 4 pages, two-side, B&W: 2 sheets at Rs 5, so one copy is Rs 10. `pp` is frozen on the row, as the server does.
const job = (over = {}) => ({
  id: "j1", file: "notes.pdf", owner: AARAV, runner: null, status: "printed",
  pages: 4, two: true, colour: false, copies: 1, wants: {}, pays: {}, pp: 10,
  due: Date.now() + 36e5, ...over,
});

test("a print I carried: every payer who has not settled is one row, keyed by the person", () => {
  const jobs = [
    job({ id: "j1", runner: ME, owner: AARAV }),
    job({ id: "j2", runner: ME, owner: RIYA }),
    // three prints from one classmate are one debt, not three rows
    job({ id: "j3", runner: ME, owner: AARAV }),
  ];
  const L = totals(jobs, ME);
  assert.equal(L.cTotal, 30, "three Rs 10 prints carried for two people");
  assert.equal(L.coll.size, 2, "the ledger keys rows by print, not by person");
  assert.equal(L.coll.get(AARAV).total, 20);
  assert.equal(L.coll.get(AARAV).jobs.length, 2, "the detail view lost a print");
  assert.equal(L.coll.get(RIYA).total, 10);
});

test("a print somebody carried for me is a debt to them, not to the print", () => {
  const jobs = [job({ id: "j1", owner: ME, runner: RIYA })];
  const L = totals(jobs, ME);
  assert.equal(L.pTotal, 10);
  assert.equal(L.pay.get(RIYA).total, 10);
  assert.equal(L.cTotal, 0, "I am not owed for a print I asked somebody else to carry");
});

test("money that has already moved is out of the total", () => {
  const paid = totals([job({ runner: ME, owner: AARAV, pays: { [AARAV]: { a: 10 } } })], ME);
  assert.equal(paid.cTotal, 0, "the ledger counts money that has already been paid");
  assert.equal(paid.coll.size, 0);

  const mine = totals([job({ owner: ME, runner: RIYA, pays: { [ME]: { a: 10 } } })], ME);
  assert.equal(mine.pTotal, 0, "a settled debt is still on the book");
});

test("work not done yet is said underneath, never folded into the number", () => {
  const jobs = [
    job({ id: "j1", runner: ME, owner: AARAV, status: "printed" }),
    job({ id: "j2", runner: ME, owner: AARAV, status: "taken" }),
  ];
  const L = totals(jobs, ME);
  assert.equal(L.cTotal, 10, "a print still in a run is counted as collectable");
  assert.equal(L.cSoon, 10, "the print in the run is not counted separately");
  assert.equal(L.coll.get(AARAV).total, 10);
  assert.equal(L.soonC.get(AARAV).total, 10);
});

test("a +1 is a payer, and the runner is never one", () => {
  // Aarav asks for one extra copy: he owes for two, and it is still one row
  const L = totals([job({ runner: ME, owner: RIYA, wants: { [AARAV]: 1 } })], ME);
  assert.equal(L.cTotal, 20, "the +1 was not billed to the classmate who asked for it");
  assert.equal(L.coll.get(AARAV).total, 10);
  assert.equal(L.coll.get(RIYA).total, 10);

  // carrying my own print: nobody owes me, and I do not owe myself
  const own = totals([job({ runner: ME, owner: ME })], ME);
  assert.equal(own.cTotal, 0);
  assert.equal(own.pTotal, 0);
  assert.equal(own.coll.size + own.pay.size, 0, "a print you carried yourself is not a debt either way");
});

test("an empty feed is an empty book, not a crash", () => {
  const L = totals([], ME);
  assert.deepEqual([L.cTotal, L.pTotal, L.cSoon, L.pSoon], [0, 0, 0, 0]);
  assert.equal(L.coll.size + L.pay.size + L.soonC.size + L.soonP.size, 0);
});

// ---- the view, without a DOM: h() is injected, so a vnode is just an object ----
const h = (tag, props, ...kids) => ({ tag, props: props || {}, kids });
const led = createLedger({
  h, mountAll: () => {}, av: (id) => ({ tag: "span", props: { "data-av": id }, kids: [] }),
  name: (id) => ({ [ME]: "You", [AARAV]: "Aarav", [RIYA]: "Riya" }[id] || "Someone"),
  back: { tag: "svg" }, open: () => {}, upi: () => "upi://pay?pa=x",
});
const text = (v) => JSON.stringify(v);

test("the view draws one row per person, the tab's total, and says what is still in a run", () => {
  const jobs = [
    job({ id: "j1", runner: ME, owner: AARAV, status: "printed" }),
    job({ id: "j2", runner: ME, owner: AARAV, status: "taken" }),
  ];
  assert.equal(led.tab, "collect", "the book opens on what you are owed");
  const v = led.view(jobs, ME);
  assert.ok(Array.isArray(v), "the view is not a vnode list");
  const s = text(v);
  assert.match(s, /Rs 10/, "the total is not on the page");
  assert.match(s, /from 1 classmate/, "the row count is wrong");
  assert.match(s, /Rs 10 more to collect once your run is finished/, "work not done yet is folded into the total");

  led.tab = "pay";
  assert.equal(led.tab, "pay");
  const pay = text(led.view(jobs, ME));
  assert.match(pay, /nothing to pay/, "the pay side invented a debt");
  led.tab = "collect";
});

test("the view survives a book with nothing in it", () => {
  const s = text(led.view([], ME));
  assert.match(s, /nobody owes you/);
  assert.match(s, /Rs 0/);
});

test("the detail sheet bills the side that owes, and offers UPI only when there is a payee", () => {
  let opened = null;
  const l2 = createLedger({
    h, mountAll: () => {}, av: () => ({ tag: "span", props: {}, kids: [] }), name: () => "Riya",
    back: {}, open: (v) => { opened = v }, upi: (p) => "upi://pay?pa=" + p.upi,
  });
  // Riya carried my print and has a UPI id on the row
  const jobs = [job({ owner: ME, runner: RIYA, upi: "riya@okbank" })];
  l2.person(RIYA, false, jobs, ME);
  assert.ok(opened, "the sheet never opened");
  assert.match(text(opened), /upi:\/\/pay\?pa=riya@okbank/, "the pay link does not use the server's upi id");

  // and with no id on any print it says so instead of opening an intent with an empty payee
  opened = null;
  l2.person(RIYA, false, [job({ owner: ME, runner: RIYA, upi: "" })], ME);
  assert.match(text(opened), /No UPI ID to pay/);
  assert.doesNotMatch(text(opened), /upi:\/\/pay\?pa=($|")/, "an empty payee is still offered");
});
