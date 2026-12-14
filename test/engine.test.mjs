// Every backend test is `{ skip: hasSqlite ? false : ... }`, and a skipped test is a green one. In CI that is a
// way to ship with nothing tested, so CI must fail if the real engine is missing, and say which one ran.
import test from "node:test";
import assert from "node:assert/strict";
import { hasSqlite, ENGINE } from "./harness.mjs";

test("the backend tests ran on a real SQLite", () => {
  console.log("# sqlite engine:", ENGINE);
  if (process.env.CI) {
    assert.ok(hasSqlite, "no SQLite: every backend test was skipped, and a skipped test is a green one");
    assert.equal(ENGINE, "better-sqlite3", "CI must run the engine production's D1 is modelled on, not the node:sqlite fallback");
  }
});
