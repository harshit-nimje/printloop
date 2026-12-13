// rules.js — the transition table, walked as a table.
//
// The point of the module is that this test needs no D1, no Worker and no DOM: a job is an object, an act is a
// string, and the answer is a status or a sentence. The same table decides in the worker (via check) and paints
// in the client (via apply), so a drift between them is now impossible instead of merely unlikely.
import test from "node:test";
import assert from "node:assert/strict";
import { ACTS, LEASE_TAKE, LEASE_SEND, OVER, check, apply } from "../pages/rules.js";

const OWNER = "u-owner", RUNNER = "u-runner", OTHER = "u-other";
const job = (over = {}) => ({
  id: "j1", status: "open", owner: OWNER, runner: null, copies: 1, wants: "{}", pages: 4, two: true, colour: false,
  lease: null, sent: 0, ...over,
});
const now = 1_700_000_000_000;

test("the leases are the ones the worker enforces", () => {
  assert.equal(LEASE_TAKE, 30 * 60000, "a claim is 30 minutes");
  assert.equal(LEASE_SEND, 60 * 60000, "the file gets an hour to reach the shop PC");
});

test("take: only an open print, and the claim is a loan", () => {
  const r = apply(job(), "take", RUNNER, now);
  assert.equal(r.job.status, "taken");
  assert.equal(r.job.runner, RUNNER);
  assert.equal(r.job.lease, now + LEASE_TAKE, "the lease is not 30 minutes from now");
  // your own print is takeable: a classmate who runs to the xerox may as well carry their own pages
  assert.equal(apply(job(), "take", OWNER, now).job.runner, OWNER);
  // and a print somebody already has is not
  for (const status of ["taken", "printed", "paid"]) {
    assert.deepEqual(apply(job({ status }), "take", RUNNER, now), { error: "Someone already took it", code: 409 }, `take on a ${status} print`);
  }
});

test("release and printed belong to the runner who took it", () => {
  const held = job({ status: "taken", runner: RUNNER, lease: now + LEASE_TAKE });
  const back = apply(held, "release", RUNNER, now).job;
  assert.equal(back.status, "open");
  assert.equal(back.runner, null);
  assert.equal(back.sent, false, "a released print is not still marked sent to the shop PC");
  assert.equal(back.lease, null);

  const done = apply(held, "printed", RUNNER, now).job;
  assert.equal(done.status, "printed");
  assert.equal(done.lease, null, "a printed print keeps a clock it no longer needs");

  // somebody else's claim is not yours to release, and a stranger's job is not yours to finish
  for (const act of ["release", "printed"]) {
    assert.deepEqual(apply(held, act, OTHER, now), { error: "That job changed. Refresh.", code: 409 }, `${act} by a stranger`);
    assert.deepEqual(apply(job(), act, RUNNER, now), { error: "That job changed. Refresh.", code: 409 }, `${act} on an open print`);
  }
});

test("paid is the server's to settle, and the client is told so", () => {
  // the client never paints a payment: the amount is computed server-side and the runner is never a payer
  assert.equal(apply(job({ status: "printed" }), "paid", OWNER, now).error, "The client does not paint this one");
  assert.equal(check(job({ status: "printed" }), "paid", OWNER), null, "the server may settle a printed print");
  assert.deepEqual(check(job(), "paid", OWNER), { error: "Nothing to pay on this one", code: 409 });
});

test("copies and +1s: owner and classmate, only while the print is open", () => {
  assert.equal(check(job(), "copies", OWNER), null);
  assert.deepEqual(check(job(), "copies", OTHER), { error: "That job changed. Refresh.", code: 409 });
  assert.deepEqual(check(job({ status: "taken" }), "copies", OWNER), { error: "That job changed. Refresh.", code: 409 });

  assert.equal(check(job(), "wants", OTHER), null, "a classmate cannot join their own print");
  assert.deepEqual(check(job(), "wants", OWNER), { error: "That job changed", code: 409 });
  assert.deepEqual(check(job({ status: "taken" }), "wants", OTHER), { error: "That job changed", code: 409 });
});

test("every act in the table has a guard, and an unknown act is refused", () => {
  for (const act of ACTS) {
    assert.notEqual(check(job(), act, RUNNER), undefined, `${act} has no guard`);
  }
  assert.deepEqual(check(job(), "teleport", RUNNER), { error: "Unknown action", code: 400 });
  assert.equal(check(job(), "take", RUNNER), null);
});

test("apply() hands back a copy, so a refusal never half-mutates the feed", () => {
  const before = job();
  const frozen = JSON.stringify(before);
  apply(before, "take", RUNNER, now);
  assert.equal(JSON.stringify(before), frozen, "apply() mutated the job it was given");
  // and a refused act returns no job at all
  const refused = apply(job({ status: "taken" }), "take", RUNNER, now);
  assert.equal(refused.job, undefined);
});

test("the cap sentence names the cap a runner actually fronts", () => {
  assert.match(OVER, /Rs \d+ a runner can front/);
});
