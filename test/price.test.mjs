// 6.10.0 — the price exists twice on purpose (the cap is checked inside the UPDATE), so the two copies are run
// against each other here instead of being kept in step by a comment. Every shape a job can take: sides, colour,
// A3, copies, a runner riding along, a frozen `pp` from an older price list, a cart order carrying its own total,
// a settled print whose `amt` is what was paid rather than a price, and a runner carrying their own print.
//
// 7.45.0 — the subject is `fronted()`: the money one row puts on the runner's tab, which is what the Rs CAP is
// about. `cost()` is a different number (what moves between classmates, 0 when you carry your own), and the cap
// SQL is compared to `fronted` for that reason.
import test from "node:test";
import assert from "node:assert/strict";
import { CE, SH, PP } from "../src/lib/price-sql.js";
import { cost, fronted, bill, sheets, rate, ppOf, billed } from "../pages/core.js";

let Db;
try { const M = (await import("better-sqlite3")).default; new M(":memory:"); Db = M }
catch { try { Db = (await import("node:sqlite")).DatabaseSync } catch { Db = null } }
const skip = Db ? false : "npm i -D better-sqlite3";

// a row shaped like `jobs`. `wants` is an object, because that is what core.js is given; the SQL side gets it
// as the JSON string the column actually holds.
const row = (o = {}) => ({ id: "j1", file: "a.pdf", pages: 4, copies: 1, colour: 0, two: 0, size: null, pp: null, wants: {}, runner: null, owner: "a", amt: null, status: "open", ...o });

function sqlCost(r) {
  const db = new Db(":memory:");
  db.exec("CREATE TABLE jobs(id TEXT, file TEXT, pages INT, copies INT, colour INT, two INT, size TEXT, pp INT, wants TEXT, runner TEXT, owner TEXT, amt INT, status TEXT)");
  db.prepare("INSERT INTO jobs VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").run(r.id, r.file, r.pages, r.copies, r.colour, r.two, r.size, r.pp, JSON.stringify(r.wants), r.runner, r.owner, r.amt, r.status);
  return db.prepare(`SELECT ${CE("jobs")} AS v FROM jobs`).get().v;
}

test("the cap SQL prices a job exactly like core.js fronted()", { skip }, () => {
  const shapes = [];
  for (const pages of [1, 2, 3, 8, 9, 40])
    for (const two of [0, 1])
      for (const colour of [0, 1])
        for (const size of [null, "A3"])
          for (const copies of [1, 3])
            for (const wants of [{}, { b: 2 }, { b: 1, c: 3 }])
              for (const pp of [null, 25])
                // who is holding the row: nobody yet, a classmate, or the owner themselves
                for (const runner of [null, "b", "a"])
                  shapes.push(row({ pages, two, colour, size, copies, wants, pp, runner, owner: "a" }));
  assert.equal(shapes.length, 6 * 2 * 2 * 2 * 2 * 3 * 2 * 3, "the matrix lost a dimension");
  let n = 0;
  for (const r of shapes) {
    const asJs = fronted(r, r.runner), asSql = sqlCost(r);
    assert.equal(asSql, asJs, `${JSON.stringify(r)} — SQL says ${asSql}, core.js says ${asJs}`);
    n++;
  }
  assert.ok(n > 500, "the matrix did not run");
});

test("a cart order is priced at its cart total, not at one sheet of paper", { skip }, () => {
  // 7.45.0 — the desk board read Rs 3 for a Rs 60 order and "Handed over" wrote that 3 back over the amount the
  // student had paid, so the ledger said 3 too. `amt` is the price of a row that carries one.
  const r = row({ file: "Shop order", pages: 1, copies: 1, amt: 60, status: "open" });
  assert.equal(sqlCost(r), 60, "the cap SQL priced a cart by its pages");
  assert.equal(fronted(r, null), 60);
  assert.equal(billed(r), 60);
  assert.equal(cost(r), 60);
  // and it stays its own total while it is queued, printed or collected
  // 8.1.15 — the loop variable was only the message: every pass rebuilt the row with status "open", so the
  // `status<>'paid'` arm of OWNS and the `file='Shop order'` arm were never exercised. A paid shop order is the
  // one the 7.45.0 bug was about, and this test could not see it.
  for (const status of ["open", "taken", "printed", "paid"]) assert.equal(sqlCost({ ...r, status }), 60, status);
});

test("a settled print is not re-priced from the total that was paid", { skip }, () => {
  // `amt` on a paid print is what the payers handed over, not a price: CE must fall through to pages × rate, or a
  // print that was discounted at the counter would keep that discount in every later sum
  const r = row({ pages: 4, copies: 1, amt: 999, status: "paid" });
  assert.equal(sqlCost(r), 12, "a paid print was priced from its settled total");
  assert.equal(fronted(r, null), 12);
});

test("the runner's own +1 copies come out of both", { skip }, () => {
  // the runner riding along pays the xerox directly, so their copies are not in the cap and not in a bill
  const r = row({ pages: 4, two: 0, copies: 1, wants: { b: 2 }, runner: "b", owner: "a" });
  assert.equal(sqlCost(r), fronted(r, "b"));
  assert.equal(fronted(r, "b"), cost(r));
  assert.equal(cost(r), bill(r, "a").total, "the owner pays for their own copies only");
});

test("carrying your own print costs nothing between classmates and full price at the counter", { skip }, () => {
  // 7.45.0 — this is the pair the take route confused. `cost()` is 0 (nobody owes anybody), the paper is not:
  // the SQL sum and the current job have to be the same number or ten self-carried prints walk past the Rs 200 cap
  const r = row({ pages: 4, copies: 1, runner: "a", owner: "a" });
  assert.equal(cost(r), 0, "the owner owes themselves nothing");
  assert.equal(fronted(r, "a"), 12, "the counter still charges for the paper");
  assert.equal(sqlCost(r), fronted(r, "a"));
});

test("a frozen pp beats today's rates on both sides", { skip }, () => {
  // a print posted before a price change keeps the number it was posted at, in the bill and in the cap
  const r = row({ pages: 9, two: 1, copies: 2, pp: 7, owner: "a", runner: null });
  assert.equal(sqlCost(r), fronted(r, null));
  assert.equal(sqlCost(r), 7 * 2, "the cap re-priced a frozen job");
  assert.equal(ppOf(r), 7);
});

test("sheets, rate and the SQL agree about sides and A3", { skip }, () => {
  for (const pages of [1, 2, 5, 9])
    for (const two of [0, 1])
      for (const colour of [0, 1])
        for (const size of [null, "A3"]) {
          const j = row({ pages, two, colour, size });
          // SH * PP is unit(): sheets x rate, which is what one copy costs before copies and wants
          const one = sqlCost({ ...j, copies: 1, wants: {} });
          assert.equal(one, sheets(j) * rate(j), `${JSON.stringify(j)}: SQL ${one}, core.js ${sheets(j) * rate(j)}`);
        }
});
