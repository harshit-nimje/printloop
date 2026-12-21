// 8.1.8 — a payment is two statements, not one.
//
// `pays[u]` was the payer's word and it erased the debt from both sides the moment it was written: the runner's
// "to collect" dropped, the payer's "to pay" dropped, and the only record that the money might not have arrived was
// a pay_log nobody opens. Now the claim parks the row and the runner's confirmation (`pays[u].r`) clears it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hasSqlite, makeEnv, req, json, PDF } from "./harness.mjs";
import { totals } from "../pages/ledger.js";

const skip = hasSqlite ? false : "run `npm i -D better-sqlite3` to test the backend";
const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");

async function load() {
  const { env, db, ctx } = makeEnv();
  const w = await import("../src/worker.js");
  return { default: w.default, env, ctx, db };
}
const known = (api, email) => api.db.prepare("INSERT OR IGNORE INTO users(id,email,created) VALUES(?,?,0)").run(email.split("@")[0] + "-id", email);
async function signup(api, email) {
  known(api, email);
  const o = await json(await req(api, api.ctx, "/api/otp", { method: "POST", body: { email } }));
  const v = await json(await req(api, api.ctx, "/api/verify", { method: "POST", body: { email, code: o.dev_code } }));
  await req(api, api.ctx, "/api/profile", { method: "PUT", token: v.token, body: { batch: 1, name: email.split("@")[0], upi: "student@okbank", branch: "COMP", yr: "TE", sec: "A" } });
  return v.token;
}
async function postJob(api, token) {
  const fd = new FormData();
  fd.append("meta", JSON.stringify({ file: "notes.pdf", pages: 4, dueH: 4, colour: false, two: true, copies: 1, note: "" }));
  fd.append("file", new Blob([PDF()], { type: "application/pdf" }), "notes.pdf");
  return json(await req(api, api.ctx, "/api/jobs", { method: "POST", token, body: fd, raw: true }));
}
const state = async (api, token) => json(await req(api, api.ctx, "/api/state", { token }));

test("a claim does not settle the row; the runner's confirmation does", { skip }, async () => {
  const api = await load();
  const owner = await signup(api, "owner@student.sfit.ac.in");
  const runner = await signup(api, "runner@student.sfit.ac.in");
  const j = await postJob(api, owner);
  await req(api, api.ctx, `/api/jobs/${j.id}/take`, { method: "POST", token: runner, body: {} });
  await req(api, api.ctx, `/api/jobs/${j.id}/printed`, { method: "POST", token: runner, body: {} });

  const paid = await json(await req(api, api.ctx, `/api/jobs/${j.id}/paid`, { method: "POST", token: owner, body: { mode: "upi" } }));
  assert.equal(paid.status, 200, JSON.stringify(paid));

  // the claim is written, and nothing has been confirmed
  let row = (await state(api, runner)).jobs.find(x => x.id === j.id);
  assert.ok(row, "the row left the runner's feed the moment the payer tapped");
  assert.ok(row.pays["owner-id"], "the claim was not recorded");
  assert.equal(row.pays["owner-id"].r, undefined, "the row arrived already confirmed");

  // the runner's half
  const rec = await json(await req(api, api.ctx, `/api/jobs/${j.id}/received`, { method: "POST", token: runner, body: {} }));
  assert.equal(rec.status, 200, JSON.stringify(rec));
  row = (await state(api, runner)).jobs.find(x => x.id === j.id);
  assert.ok(row.pays["owner-id"].r, "the confirmation was not stamped");

  // and it is idempotent-safe: a second tap has nothing left to confirm
  const again = await json(await req(api, api.ctx, `/api/jobs/${j.id}/received`, { method: "POST", token: runner, body: {} }));
  assert.equal(again.status, 409, "a second confirmation was accepted");
});

test("only the runner may confirm, and only on a printed row", { skip }, async () => {
  const api = await load();
  const owner = await signup(api, "own2@student.sfit.ac.in");
  const runner = await signup(api, "run2@student.sfit.ac.in");
  const j = await postJob(api, owner);
  // nothing has been claimed yet, and the row is not printed: both refusals are the server's, not the sheet's
  const early = await json(await req(api, api.ctx, `/api/jobs/${j.id}/received`, { method: "POST", token: runner, body: {} }));
  assert.equal(early.status, 409, "a confirmation was accepted on an unprinted row");
  await req(api, api.ctx, `/api/jobs/${j.id}/take`, { method: "POST", token: runner, body: {} });
  await req(api, api.ctx, `/api/jobs/${j.id}/printed`, { method: "POST", token: runner, body: {} });
  await req(api, api.ctx, `/api/jobs/${j.id}/paid`, { method: "POST", token: owner, body: { mode: "upi" } });
  const wrong = await json(await req(api, api.ctx, `/api/jobs/${j.id}/received`, { method: "POST", token: owner, body: {} }));
  assert.ok(wrong.status >= 400, "the payer confirmed their own payment");
});

test("the ledger keeps a claim in its own bucket, and empties it on confirmation", { skip }, async () => {
  const ME = "me-id", AARAV = "aarav-id";
  const job = extra => ({ id: "j1", owner: AARAV, runner: ME, pages: 2, copies: 1, colour: 0, two: 1, size: null, wants: {}, pays: {}, status: "printed", due: Date.now() + 864e5, ...extra });
  // the amount is the ledger's own (bill() prices the row), never the number the claim carries
  const owed = totals([job({ pays: {} })], ME);
  assert.ok(owed.cTotal > 0, "the fixture owes nothing to begin with");
  const claimed = totals([job({ pays: { [AARAV]: { a: 1, m: "upi", t: 1 } } })], ME);
  assert.equal(claimed.cTotal, 0, "an unconfirmed claim is counted as money in hand");
  assert.equal(claimed.cClaim, owed.cTotal, "the claim is not shown at all");
  const confirmed = totals([job({ pays: { [AARAV]: { a: 1, m: "upi", t: 1, r: 2 } } })], ME);
  assert.equal(confirmed.cClaim, 0, "a confirmed payment is still in the ledger");
  assert.equal(confirmed.cTotal, 0);
  // the payer's side mirrors it
  const owes = totals([job({ owner: ME, runner: AARAV, pays: {} })], ME);
  assert.ok(owes.pTotal > 0, "the fixture owes nothing to begin with");
  const sent = totals([job({ owner: ME, runner: AARAV, pays: { [ME]: { a: 1, m: "upi", t: 1 } } })], ME);
  assert.equal(sent.pTotal, 0, "a sent claim is still counted as owed");
  assert.equal(sent.pClaim, owes.pTotal, "a sent claim is invisible to the payer");
});

test("the due slider reaches its last stop, and the shelf shows one print", () => {
  const app = read("pages/app.js");
  // nine stops, eight intervals: the gesture layer hardcoded 7, so 72 h was unreachable by drag or by End
  assert.match(app, /^const DUE_STOPS = \[0\.5, 1, 2, 3, 6, 12, 24, 48, 72\];/m, "the stop list is not at module scope");
  assert.equal((app.match(/const DUE_STOPS = /g) || []).length, 1, "the stop list is copied again, which is how the count drifted");
  assert.match(app, /const N = DUE_STOPS\.length - 1, PAD = 11;/, "the gesture layer counts its own intervals again");
  assert.ok(!/const N = 7, PAD/.test(app), "the drag still stops one dot short of three days");
  // and the shelf is the latest print, not a list of them
  assert.match(app, /\.\.\.again\.slice\(0, 1\)\.map\(/, "the print-again shelf lists every kept print");
});

test("the tools page is as transparent as every other page", () => {
  const css = read("pages/app.css");
  // 8.1.9 — the "patch behind the dock" on Tools was the panel's own opaque background. Every other page is a
  // `.page` or `#feed`, which paint nothing, so the app background and the wallpaper show through and the floating
  // glass has something to bend. `.panel` paints var(--bg), and #tools is the only panel that is a page.
  assert.match(css, /#app #tools\.panel\{[^}]*background:none;/, "the tools panel paints over the wallpaper again");
  // and z-index was never the cause: the dock is not rendered off the chat page at all
  assert.match(css, /#app:not\(\[data-page=chat\]\)>:is\(\.top,#feed,\.dock,#pinwrap\)\{display:none\}/, "the dock is no longer hidden off the chat page");
});
