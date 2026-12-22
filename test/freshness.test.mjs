// 8.1.7 — the report: send a run to the shop, the run bar never moves, and the next open says "server busy".
//
// Two independent causes, both on the paths that report touched:
//   · /api/state re-runs a hand-written ALTER on every cold isolate and re-threw anything that was not a
//     duplicate-column error, so a D1 hiccup on a migration 500'd the feed itself;
//   · the lease sweep ran from /api/state as one SELECT plus up to fifty UPDATEs — 51 round trips on a GET the
//     whole class polls — and it was the heaviest thing the app did.
// These pin both, and the rule that a file at the counter is never released by a sweep.
import test from "node:test";
import assert from "node:assert/strict";
import { hasSqlite, makeEnv, req, json } from "./harness.mjs";
import { ensure, ready } from "../src/schema.js";
import { sweep } from "../src/cron.js";

const skip = hasSqlite ? false : "run `npm i -D better-sqlite3` to test the backend";
const ctx = () => { const w = []; return { waitUntil: p => w.push(p), all: w } };

test("ensure() logs a transient DDL failure instead of failing the request", { skip }, async () => {
  // `utr` is untouched by anything else in this process, so its memo is empty and the ALTER really runs.
  const env = { DB: { prepare: () => ({ run: async () => { throw new Error("D1_ERROR: database is locked") } }) } };
  await assert.rejects(ready(env, "utr"), /database is locked/, "ready() no longer surfaces a real failure to a write");
  assert.deepEqual(await ensure(env, "utr"), [false], "ensure() did not swallow the failure and carry on");
});

test("a migration race on a cold isolate does not 500 the feed", { skip }, async () => {
  const { env, db, ctx: c } = makeEnv();
  const w = await import("../src/worker.js");
  const api = { default: w.default, env, ctx: c, db };
  db.prepare("INSERT OR IGNORE INTO users(id,email,created) VALUES('u1','u1@student.sfit.ac.in',0)").run();
  const o = await json(await req(api, c, "/api/otp", { method: "POST", body: { email: "u1@student.sfit.ac.in" } }));
  const v = await json(await req(api, c, "/api/verify", { method: "POST", body: { email: "u1@student.sfit.ac.in", code: o.dev_code } }));
  await req(api, c, "/api/profile", { method: "PUT", token: v.token, body: { batch: 1, name: "Aarav", upi: "student@okbank", branch: "COMP", yr: "TE", sec: "A" } });
  // the first /api/ request from a fresh isolate is the one that runs the ALTERs: make it answer the way a busy
  // database does — "database is locked", not "duplicate column", which is the only error the memo tolerated
  const real = env.DB.prepare;
  let armed = true;
  env.DB.prepare = sql => {
    if (armed && /ALTER TABLE jobs ADD COLUMN pp/i.test(sql)) { armed = false; throw new Error("D1_ERROR: database is locked") }
    return real(sql);
  };
  const st = await json(await req(api, c, "/api/state", { token: v.token }));
  assert.equal(st.status, 200, "a migration race took the feed down: " + JSON.stringify(st));
  assert.ok(Array.isArray(st.jobs), "the feed came back without a feed");
});

test("the sweep is one statement, and it never releases a file the shop has", { skip }, async () => {
  const { env, db } = makeEnv();
  const ins = db.prepare("INSERT INTO jobs(id,gid,owner,file,pages,due,colour,two,copies,status,runner,lease,created,batch,shop) VALUES(?,?,?,?,1,?,0,1,1,?,?,?,?,NULL,?)");
  ins.run("a", "g", "o", "stale.pdf", 9e12, "taken", "r", 1, 0, "");        // expired claim: released
  ins.run("b", "g", "o", "shop.pdf", 9e12, "taken", "r", 1, 0, "paid");     // at the counter: untouched
  ins.run("c", "g", "o", "fresh.pdf", 9e12, "taken", "r", 9e12, 0, "");     // renewed: untouched
  ins.run("d", "g", "o", "open.pdf", 9e12, "open", null, null, 0, "");      // not a claim at all
  const n = await sweep(env, Date.now(), ctx());
  assert.equal(n, 1, `the sweep released ${n} rows, not 1`);
  const row = id => ({ ...db.prepare("SELECT status,runner,lease,shop FROM jobs WHERE id=?").get(id) });   // node:sqlite rows have no prototype
  assert.deepEqual(row("a"), { status: "open", runner: null, lease: null, shop: "" }, "an expired claim was not released");
  assert.deepEqual(row("b"), { status: "taken", runner: "r", lease: 1, shop: "paid" }, "the sweep released a file that is at the counter");
  assert.deepEqual(row("c"), { status: "taken", runner: "r", lease: 9e12, shop: "" }, "the sweep released a claim that was renewed");
});
