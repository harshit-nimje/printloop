// The optimistic write engine, on its own: no DOM, no fetch, no timers. These are the promises the rest of
// the app leans on — the screen moves before the request, and a refusal puts it back and says why.
import test from "node:test";
import assert from "node:assert/strict";
import { createWrites } from "../pages/opt.js";

// a stand-in for the page: one number that a write is allowed to touch
const rig = (over = {}) => {
  const log = [];
  let state = { n: 0 };
  const w = createWrites({
    snap: () => ({ ...state }),
    put: s => { state = s },
    paint: () => log.push("paint:" + state.n),
    say: t => log.push("say:" + t),
    after: () => log.push("after"),
    ...over,
  });
  return { w, log, get n() { return state.n }, set n(v) { state.n = v } };
};

test("the screen moves before the request is answered", async () => {
  const r = rig();
  let answered = false, release;
  const p = r.w.write(() => { r.n = 1 }, () => new Promise(res => { release = () => { answered = true; res({ ok: true }) } }), "Couldn't");
  assert.equal(r.n, 1, "the local state changed on the tap");
  assert.deepEqual(r.log, ["paint:1"], "and the screen was painted before any reply");
  assert.equal(answered, false, "the request had not been answered yet");
  release();
  assert.deepEqual(await p, { ok: true });
});

test("a refusal puts the old state back, then names the reason", async () => {
  const r = rig();
  const out = await r.w.write(() => { r.n = 7 }, async () => { throw new Error("Someone already took it") }, "Couldn't take");
  assert.equal(out, null, "a refused write returns null, so the caller stops");
  assert.equal(r.n, 0, "the old state is back");
  assert.deepEqual(r.log, ["paint:7", "paint:0", "say:Couldn't take — Someone already took it", "after"]);
});

test("without a label the server's own words are the toast", async () => {
  const r = rig();
  await r.w.write(() => { r.n = 3 }, async () => { throw new Error("Run cap is Rs 200") });
  assert.deepEqual(r.log.filter(x => x.startsWith("say:")), ["say:Run cap is Rs 200"]);
});

test("busy() is true for exactly as long as a write is in the air", async () => {
  const r = rig();
  assert.equal(r.w.busy(), false);
  const p = r.w.write(() => { r.n = 1 }, async () => 1);
  assert.equal(r.w.busy(), true, "a refresh must hold while this is true");
  await p;
  assert.equal(r.w.busy(), false);
});

test("a broken apply still sends the request, and a broken paint still reports the refusal", async () => {
  const r = rig();
  let sent = false;
  const out = await r.w.write(() => { throw new Error("bad apply") }, async () => { sent = true; return "ok" });
  assert.equal(sent, true);
  assert.equal(out, "ok");

  const r2 = rig({ paint: () => { throw new Error("bad paint") } });
  const out2 = await r2.w.write(() => { r2.n = 1 }, async () => { throw new Error("nope") }, "Couldn't");
  assert.equal(out2, null);
  assert.deepEqual(r2.log, ["say:Couldn't — nope", "after"], "the reason is still said");
});

test("two writes in the air are counted separately", async () => {
  const r = rig();
  let release;
  const p = r.w.write(() => { r.n = 1 }, () => new Promise(res => { release = res }));
  const q = r.w.write(() => { r.n = 2 }, async () => 2);
  await q;
  assert.equal(r.w.busy(), true, "the first write is still open");
  release(1);
  await p;
  assert.equal(r.w.busy(), false);
});

test("the snapshot is copied, so a later edit cannot rewrite the rollback", async () => {
  const r = rig();
  const obj = { deep: { v: 1 } };
  const w = createWrites({
    snap: () => ({ obj }), put: s => { r.n = s.obj.deep.v }, paint: () => { }, say: () => { }, after: () => { },
  });
  await w.write(() => { obj.deep.v = 9 }, async () => { throw new Error("no") });
  assert.equal(r.n, 1, "the copy taken at the tap is what came back, not the mutated object");
});

test("a refusal does not undo a second write that the server already accepted", async () => {
  // 7.28.0 — `before` is the screen from before THIS tap. With another write still in the air, putting it back also
  // threw away that write's change, which the server had accepted: two taps, the second refused, and the first one's
  // confirmed change vanished until the next refresh. The snapshot is only restored when this write is the only one.
  const r = rig();
  let releaseA, failB;
  const a = r.w.write(() => { r.n = 1 }, () => new Promise(res => { releaseA = () => res({ ok: true }) }), "A");
  const b = r.w.write(() => { r.n = 2 }, () => new Promise((_, no) => { failB = () => no(new Error("Busy")) }), "B");
  assert.equal(r.n, 2, "the second tap moved the screen");
  failB();
  await b;
  // A is still in the air, so B's refusal must not put the pre-A screen back
  assert.equal(r.n, 2, "the refused write rewound a sibling's change");
  releaseA();
  await a;
  assert.equal(r.n, 2, "the accepted write's change was lost");
});

test("a refusal with nothing else in the air still puts the screen back at once", async () => {
  // the case the snapshot exists for: one tap, one refusal, no waiting for a refresh
  const r = rig();
  await r.w.write(() => { r.n = 5 }, async () => { throw new Error("nope") }, "Couldn't");
  assert.equal(r.n, 0, "the old screen did not come back");
});
