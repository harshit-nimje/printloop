// 8.1.1 — a run at the counter, end to end.
//
// The shape: the runner pays the shop's UPI first (sending is prepaid, there is no cash path), the counter prints
// every file, the runner says "I'm here", the counter hands the paper over — and the paper, not the hand-over, is
// what settles the money. The runner swipes to finish once the sheets are handed back, which is the act that turns
// each file into "printed" (classmates pay) or settles it (their own print, nobody to collect from).
import test from "node:test";
import assert from "node:assert/strict";
import { hasSqlite, makeEnv, req, json, PDF } from "./harness.mjs";

const skip = hasSqlite ? false : "run `npm i -D better-sqlite3` to test the backend";

async function boot() {
  const x = makeEnv(); Object.assign(x.env, { DESK_PIN: "4242", SHOP_UPI: "x@upi" });
  const api = { default: (await import("../src/worker.js")).default, ...x };
  const call = async (path, o) => json(await req(api, api.ctx, path, o));
  const user = async (n, batch = 1) => {
    const email = n + "@student.sfit.ac.in";
    x.db.prepare("INSERT INTO users(id,email,created) VALUES(?,?,0)").run(n, email);
    const o = await call("/api/otp", { method: "POST", body: { email } });
    const { token } = await call("/api/verify", { method: "POST", body: { email, code: o.dev_code } });
    await call("/api/profile", { method: "PUT", token, body: { batch, name: n, upi: n + "@ok", branch: "EXTC", yr: "FE", sec: "B" } });
    return token;
  };
  const post = async (tok, name, pages = 2) => {
    const fd = new FormData();
    fd.append("meta", JSON.stringify({ file: name, pages, dueH: 4, copies: 1 }));
    fd.append("file", new Blob([PDF()], { type: "application/pdf" }), name);
    return (await call("/api/jobs", { method: "POST", token: tok, body: fd, raw: true })).id;
  };
  const owner = await user("owner"), runner = await user("runner");
  const theirs = await post(owner, "theirs.pdf", 4), mine = await post(runner, "mine.pdf", 2);
  const ids = [theirs, mine];
  const { token: desk } = await call("/api/desk/login", { method: "POST", body: { pin: "4242" } });
  const row = id => x.db.prepare("SELECT status, shop, runner, amt, pays, hasfile FROM jobs WHERE id=?").get(id);
  const mark = to => call("/api/desk/mark", { method: "POST", token: desk, body: { ids, to } });
  const batch = (tok, act, list = ids) => call("/api/jobs/batch", { method: "POST", token: tok, body: { act, ids: list } });
  return { api, x, call, owner, runner, desk, theirs, mine, ids, row, mark, batch };
}

test("a run is prepaid: the shop is never handed a file nobody paid for", { skip }, async () => {
  const t = await boot();
  // the old client's `cash: true` is gone: the send is prepaid whatever the body says
  const sent = await t.call("/api/shop/send", { method: "POST", token: t.owner, body: { id: t.theirs, cash: true } });
  assert.equal(sent.status, 200);
  assert.equal(sent.shop, "paid", "a send was born unpaid: " + JSON.stringify(sent));
  assert.equal(t.row(t.theirs).shop, "paid");
});

test("a run goes to the shop whole, and the paper — not the hand-over — settles the money", { skip }, async () => {
  const t = await boot();
  await t.batch(t.runner, "take");
  assert.equal((await t.call("/api/shop/run", { method: "POST", token: t.runner, body: {} })).sent, 2);

  // the counter prints both files, then the runner says they are at the window
  assert.equal((await t.mark("printed")).changed, 2);
  assert.equal((await t.call("/api/shop/collect", { method: "POST", token: t.runner, body: { id: t.theirs } })).shop, "collecting");
  assert.equal(t.row(t.theirs).shop, "collecting");

  // handing the paper over does not touch the money: the runner still has to hand the sheets back
  assert.equal((await t.mark("collected")).changed, 2);
  for (const id of t.ids) {
    const r = t.row(id);
    assert.equal(r.shop, "collected");
    assert.equal(r.status, "taken", "the hand-over settled a row the runner had not finished");
    assert.equal(r.amt, null, "an amount was written before the sheets were handed back");
    assert.equal(r.pays, "{}", "a payment record appeared at the counter");
  }

  // the swipe to finish: their own file settles, the owner's becomes payable
  assert.deepEqual((await t.batch(t.runner, "printed")).done, t.ids);
  const own = t.row(t.mine), other = t.row(t.theirs);
  assert.equal(own.status, "paid", "the runner's own file did not settle on finish");
  // nothing moved between classmates on their own file, so the settled total is 0 — the paper price was never a
  // payment, and `amt` is what was settled
  assert.equal(own.amt, 0);
  assert.match(own.pays, /_done/, "a settled file left no record of when");
  assert.equal(other.status, "printed", "the owner's file is not payable after the finish");
  assert.equal(other.amt, null);

  // and the owner pays the runner, as it always worked
  assert.equal((await t.call(`/api/jobs/${t.theirs}/paid`, { method: "POST", token: t.owner, body: { mode: "upi" } })).status, 200);
  assert.equal(t.row(t.theirs).amt, 12);
});

test("cancel run: allowed while the shop has not printed, refused the moment it has", { skip }, async () => {
  const t = await boot();
  await t.batch(t.runner, "take");
  await t.call("/api/shop/run", { method: "POST", token: t.runner, body: {} });

  // nothing printed yet: the runner may ditch the whole run and the files come back to the feed
  assert.equal((await t.batch(t.runner, "release", [t.mine])).done.length, 1);
  assert.deepEqual([t.row(t.mine).status, t.row(t.mine).shop, t.row(t.mine).runner], ["open", "", null]);

  // the other file is printed: it cannot be withdrawn, and the refusal says what to do instead
  assert.equal((await t.mark("printed")).changed, 1);
  const d = await t.batch(t.runner, "release", [t.theirs]);
  assert.equal(d.failed.length, 1, "a printed file was withdrawn from the counter");
  assert.match(String(d.failed[0].error), /printed/i);
  assert.equal(t.row(t.theirs).shop, "printed");
});

test("a classmate cannot collect a print the runner carried", { skip }, async () => {
  const t = await boot();
  await t.batch(t.runner, "take");
  await t.call("/api/shop/run", { method: "POST", token: t.runner, body: {} });
  await t.mark("printed");
  // the owner of the file is not the person at the counter: the runner is
  const r = await t.call("/api/shop/collect", { method: "POST", token: t.owner, body: { id: t.theirs } });
  assert.equal(r.status, 409, "an owner collected a file they did not carry");
  assert.equal(t.row(t.theirs).shop, "printed");
});

test("'no, the paper never reached me' puts the file back on the counter", { skip }, async () => {
  const t = await boot();
  await t.batch(t.runner, "take");
  await t.call("/api/shop/run", { method: "POST", token: t.runner, body: {} });
  await t.mark("printed");
  await t.mark("collected");
  assert.equal(t.row(t.mine).shop, "collected");

  // the runner says no: the file is the counter's again, which is where the desk board shows it
  const r = await t.call("/api/shop/help", { method: "POST", token: t.runner, body: { ids: t.ids } });
  assert.equal(r.status, 200);
  assert.equal(r.changed, 2);
  for (const id of t.ids) assert.equal(t.row(id).shop, "printed", "a denied file did not go back to the counter");

  // and only the runner carrying them can say it
  await t.mark("collected");
  const d = await t.call("/api/shop/help", { method: "POST", token: t.owner, body: { ids: t.ids } });
  assert.equal(d.status, 409, "a classmate answered for the runner's files");
  assert.equal(t.row(t.theirs).shop, "collected");
});

// 8.1.6 — "the paper never reached me" is only an answer while the run is still the runner's. After the swipe to
// finish, a tap from a stale screen used to put the print back on the counter and lock the classmates' Pay button.
test("'no, the paper never reached me' cannot reopen a run the runner already finished", { skip }, async () => {
  const t = await boot();
  await t.batch(t.runner, "take");
  await t.call("/api/shop/run", { method: "POST", token: t.runner, body: {} });
  await t.mark("printed");
  await t.mark("collected");
  await t.batch(t.runner, "printed");
  assert.equal(t.row(t.theirs).status, "printed");
  const r = await t.call("/api/shop/help", { method: "POST", token: t.runner, body: { ids: t.ids } });
  assert.equal(r.status, 409, "a finished run went back to the counter");
  assert.equal(t.row(t.theirs).shop, "collected");
  // and the owner can still pay the runner
  assert.equal((await t.call(`/api/jobs/${t.theirs}/paid`, { method: "POST", token: t.owner, body: { mode: "upi" } })).status, 200);
});

// 8.1.6 — a run is prepaid, so a ditched file is money the shop holds. The row leaves the board; pay_log keeps it.
test("ditching a prepaid file leaves a record of what was paid for it", { skip }, async () => {
  const t = await boot();
  await t.batch(t.runner, "take");
  await t.call("/api/shop/run", { method: "POST", token: t.runner, body: {} });
  assert.equal((await t.batch(t.runner, "release", [t.theirs])).done.length, 1);
  const log = t.x.db.prepare("SELECT uid, act, amt, mode FROM pay_log WHERE jid=?").all(t.theirs);
  assert.equal(log.length, 1, "the ditch left no record");
  assert.equal(log[0].act, "ditched"); assert.equal(log[0].uid, "runner"); assert.equal(log[0].mode, "shop");
  assert.ok(log[0].amt > 0, "the record says what was paid");
  // a plain release (nothing paid to the shop) writes nothing
  await t.batch(t.runner, "take", [t.theirs]);
  await t.batch(t.runner, "release", [t.theirs]);
  assert.equal(t.x.db.prepare("SELECT COUNT(*) n FROM pay_log WHERE jid=?").get(t.theirs).n, 1);
});
