// 6.10.0 — the price exists twice on purpose (the cap is checked inside the UPDATE), so the two copies are run
// against each other here instead of being kept in step by a comment. Every shape a job can take: sides, colour,
// A3, copies, a runner riding along, a frozen `pp` from an older price list.
import test from "node:test";
import assert from "node:assert/strict";
import { CE, SH, PP } from "../src/lib/price-sql.js";
import { cost, bill, sheets, rate, ppOf } from "../pages/core.js";

let Db;
try { const M = (await import("better-sqlite3")).default; new M(":memory:"); Db = M }
catch { try { Db = (await import("node:sqlite")).DatabaseSync } catch { Db = null } }
const skip = Db ? false : "npm i -D better-sqlite3";

// a row shaped like `jobs`. `wants` is an object, because that is what core.js is given; the SQL side gets it
// as the JSON string the column actually holds.
const row = (o = {}) => ({ id: "j1", pages: 4, copies: 1, colour: 0, two: 0, size: null, pp: null, wants: {}, runner: null, owner: "a", ...o });

function sqlCost(r) {
  const db = new Db(":memory:");
  db.exec("CREATE TABLE jobs(id TEXT, pages INT, copies INT, colour INT, two INT, size TEXT, pp INT, wants TEXT, runner TEXT, owner TEXT)");
  db.prepare("INSERT INTO jobs VALUES(?,?,?,?,?,?,?,?,?,?)").run(r.id, r.pages, r.copies, r.colour, r.two, r.size, r.pp, JSON.stringify(r.wants), r.runner, r.owner);
  return db.prepare(`SELECT ${CE("jobs")} AS v FROM jobs`).get().v;
}

test("the cap SQL prices a job exactly like core.js bill()", { skip }, () => {
  const shapes = [];
  for (const pages of [1, 2, 3, 8, 9, 40])
    for (const two of [0, 1])
      for (const colour of [0, 1])
        for (const size of [null, "A3"])
          for (const copies of [1, 3])
            for (const wants of [{}, { b: 2 }, { b: 1, c: 3 }])
              for (const pp of [null, 25])
                shapes.push(row({ pages, two, colour, size, copies, wants, pp, runner: null, owner: "a" }));
  assert.equal(shapes.length, 6 * 2 * 2 * 2 * 2 * 3 * 2, "the matrix lost a dimension");
  let n = 0;
  for (const r of shapes) {
    const asJs = cost(r), asSql = sqlCost(r);
    assert.equal(asSql, asJs, `${JSON.stringify(r)} — SQL says ${asSql}, core.js says ${asJs}`);
    n++;
  }
  assert.ok(n > 500, "the matrix did not run");
});

test("the runner's own +1 copies come out of both", { skip }, () => {
  // the runner riding along pays the xerox directly, so their copies are not in the cap and not in a bill
  const r = row({ pages: 4, two: 0, copies: 1, wants: { b: 2 }, runner: "b", owner: "a" });
  assert.equal(sqlCost(r), cost(r));
  assert.equal(cost(r), bill(r, "a").total, "the owner pays for their own copies only");
});

test("a frozen pp beats today's rates on both sides", { skip }, () => {
  // a print posted before a price change keeps the number it was posted at, in the bill and in the cap
  const r = row({ pages: 9, two: 1, copies: 2, pp: 7, owner: "a", runner: null });
  assert.equal(sqlCost(r), cost(r));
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
