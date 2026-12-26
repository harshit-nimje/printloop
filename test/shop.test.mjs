// 7.0.0 — the shop desk, end to end: a student hands a print to the counter, the desk signs in with a PIN, sees it,
// cannot print it before the money is confirmed, and the four steps are the only way the row moves.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hasSqlite, makeEnv, req, json, PDF } from "./harness.mjs";
import { L } from "../pages/core.js";

// 5 pages two-sided is 3 sheets, at the two-sided B&W rate, twice: priced by the same table the shop reads
const WANT = Math.ceil(5 / 2) * L.RB2 * 2;

const skip = hasSqlite ? false : "run `npm i -D better-sqlite3` to test the backend";

async function load(extra = {}) {
  const { env, db, kv, ctx } = makeEnv();
  env.DESK_PIN = "4242";
  env.SHOP_UPI = "xerox@sfit";
  env.SHOP_NAME = "SFIT Xerox";
  Object.assign(env, extra);
  const w = await import("../src/worker.js");
  return { default: w.default, env, ctx, db, kv };
}

const known = (api, email) => api.db.prepare("INSERT OR IGNORE INTO users(id,email,created) VALUES(?,?,0)").run(email.split("@")[0] + "-id", email);

async function signup(api, email, extra = {}) {
  known(api, email);
  const o = await json(await req(api, api.ctx, "/api/otp", { method: "POST", body: { email } }));
  const v = await json(await req(api, api.ctx, "/api/verify", { method: "POST", body: { email, code: o.dev_code } }));
  assert.equal(v.status, 200, JSON.stringify(v));
  const p = await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: v.token, body: { batch: 1, name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "TE", sec: "A", ...extra } }));
  assert.equal(p.status, 200, JSON.stringify(p));
  return v.token;
}

async function postJob(api, token, { name = "notes.pdf", pages = 4, copies = 1, two = true } = {}) {
  const fd = new FormData();
  fd.append("meta", JSON.stringify({ file: name, pages, dueH: 4, colour: false, two, copies, note: "" }));
  fd.append("file", new Blob([PDF()], { type: "application/pdf" }), name);
  return json(await req(api, api.ctx, "/api/jobs", { method: "POST", token, body: fd, raw: true }));
}

const desk = async (api, pin = "4242") => {
  const d = await json(await req(api, api.ctx, "/api/desk/login", { method: "POST", body: { pin } }));
  return d.token;
};

test("the desk refuses to exist without a PIN, and refuses a wrong one", { skip }, async () => {
  const api = await load({ DESK_PIN: "" });
  const r = await json(await req(api, api.ctx, "/api/desk/login", { method: "POST", body: { pin: "4242" } }));
  assert.equal(r.status, 503);
  const b = await json(await req(api, api.ctx, "/api/desk/board"));
  assert.equal(b.status, 401);
});

test("a wrong PIN is 401, the right one is a twelve-hour key", { skip }, async () => {
  const api = await load();
  const bad = await json(await req(api, api.ctx, "/api/desk/login", { method: "POST", body: { pin: "0000" } }));
  assert.equal(bad.status, 401);
  const d = await json(await req(api, api.ctx, "/api/desk/login", { method: "POST", body: { pin: "4242" } }));
  assert.equal(d.status, 200, JSON.stringify(d));
  assert.match(d.token, /^dk_[a-f0-9]{48}$/);
  assert.equal(d.upi, "xerox@sfit");
  const board = await json(await req(api, api.ctx, "/api/desk/board", { token: d.token }));
  assert.equal(board.status, 200);
  assert.deepEqual(board.groups, []);
  // and the key really is the thing that opens it
  const junk = await json(await req(api, api.ctx, "/api/desk/board", { token: "dk_" + "a".repeat(48) }));
  assert.equal(junk.status, 401);
});

test("send, print, at the counter, handed over — and no step can be skipped", { skip }, async () => {
  const api = await load();
  const stu = await signup(api, "a@student.sfit.ac.in");
  const { id } = await postJob(api, stu, { pages: 5, copies: 2, two: true });   // 3 sheets x 2 copies
  const key = await desk(api);

  // before it is sent, the desk has nothing and the file route refuses it
  let b = await json(await req(api, api.ctx, "/api/desk/board", { token: key }));
  assert.equal(b.groups.length, 0);

  // 7.4.0 — the student pays first, so the order is born paid
  const s = await json(await req(api, api.ctx, "/api/shop/send", { method: "POST", token: stu, body: { id } }));
  assert.equal(s.status, 200, JSON.stringify(s));
  assert.equal(s.shop, "paid");

  b = await json(await req(api, api.ctx, "/api/desk/board", { token: key }));
  assert.equal(b.groups.length, 1);
  const o = b.groups[0].orders[0];
  assert.equal(o.id, id);
  assert.equal(o.state, "paid");
  assert.equal(o.pages, 5);
  assert.equal(o.amount, WANT);
  assert.equal(b.stats.paid, 1);
  assert.equal(b.stats.money, WANT);

  // the bytes are the ones the class previews, served under the staff key
  const f = await req(api, api.ctx, "/api/desk/file?id=" + id, { token: key });
  assert.equal(f.status, 200);
  assert.equal(f.headers.get("content-type"), "application/pdf");
  // 7.3.3 — and readable across origins. The desk is pages.dev and this is workers.dev; a response with no
  // access-control-allow-origin is not a 4xx the page can report, it is "NetworkError when attempting to fetch".
  assert.equal(f.headers.get("access-control-allow-origin"), "https://printloop.pages.dev");

  // nothing may be collected before it is printed, and printed is not reachable from nowhere
  const early = await json(await req(api, api.ctx, "/api/desk/mark", { method: "POST", token: key, body: { ids: [id], to: "collected" } }));
  assert.equal(early.changed, 0);

  const pr = await json(await req(api, api.ctx, "/api/desk/mark", { method: "POST", token: key, body: { ids: [id], to: "printed" } }));
  assert.equal(pr.changed, 1);

  // the student says they are at the window: that is the only thing that fills the counter's "at the window" pile
  const here = await json(await req(api, api.ctx, "/api/shop/collect", { method: "POST", token: stu, body: { id } }));
  assert.equal(here.status, 200, JSON.stringify(here));
  b = await json(await req(api, api.ctx, "/api/desk/board", { token: key }));
  assert.equal(b.groups[0].orders[0].state, "collecting");
  assert.equal(b.stats.here, 1);

  const co = await json(await req(api, api.ctx, "/api/desk/mark", { method: "POST", token: key, body: { ids: [id], to: "collected" } }));
  assert.equal(co.changed, 1);

  // handed over: gone from the board, settled on the row, so the existing cleanup owns it from here
  b = await json(await req(api, api.ctx, "/api/desk/board", { token: key }));
  assert.equal(b.groups.length, 0);
  const row = api.db.prepare("SELECT status, shop, amt, hasfile FROM jobs WHERE id=?").get(id);
  assert.equal(row.status, "paid");
  assert.equal(row.shop, "collected");
  assert.equal(row.amt, WANT);
  assert.equal(row.hasfile, 0);
});

test("a shop order cannot be carried, and only a missing payment hands it back", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in");
  const b = await signup(api, "b@student.sfit.ac.in");
  const { id } = await postJob(api, a);
  const key = await desk(api);

  // somebody else's print
  const nope = await json(await req(api, api.ctx, "/api/shop/send", { method: "POST", token: b, body: { id } }));
  assert.equal(nope.status, 403);

  await json(await req(api, api.ctx, "/api/shop/send", { method: "POST", token: a, body: { id } }));
  const twice = await json(await req(api, api.ctx, "/api/shop/send", { method: "POST", token: a, body: { id } }));
  assert.equal(twice.status, 409);

  // the runner flow cannot take it out from under the counter
  const take = await json(await req(api, api.ctx, "/api/jobs/batch", { method: "POST", token: b, body: { act: "take", ids: [id] } }));
  assert.equal(take.failed?.length, 1, JSON.stringify(take));

  // the shop cannot refuse a paid order either: that is money taken for paper nobody hands over
  const no = await json(await req(api, api.ctx, "/api/desk/mark", { method: "POST", token: key, body: { ids: [id], to: "cancel" } }));
  assert.equal(no.changed, 0);

  // what it can do is say the money never arrived — and that puts the file straight back in the student's hands
  const dis = await json(await req(api, api.ctx, "/api/desk/dispute", { method: "POST", token: key, body: { ids: [id] } }));
  assert.equal(dis.changed, 1);
  const row = api.db.prepare("SELECT shop FROM jobs WHERE id=?").get(id);
  assert.equal(row.shop, "");
  const take2 = await json(await req(api, api.ctx, "/api/jobs/batch", { method: "POST", token: b, body: { act: "take", ids: [id] } }));
  assert.equal(take2.failed?.length || 0, 0, JSON.stringify(take2));
});

test("a dispute is refused once the paper exists", { skip }, async () => {
  const api = await load();
  const stu = await signup(api, "a@student.sfit.ac.in");
  const { id } = await postJob(api, stu);
  const key = await desk(api);
  await json(await req(api, api.ctx, "/api/shop/send", { method: "POST", token: stu, body: { id } }));
  await json(await req(api, api.ctx, "/api/desk/mark", { method: "POST", token: key, body: { ids: [id], to: "printed" } }));
  const dis = await json(await req(api, api.ctx, "/api/desk/dispute", { method: "POST", token: key, body: { ids: [id] } }));
  assert.equal(dis.changed, 0, "a printed order was handed back as unpaid");
});

test("the student quotes a UPI reference and the desk sees it", { skip }, async () => {
  const api = await load();
  const stu = await signup(api, "a@student.sfit.ac.in");
  const { id } = await postJob(api, stu);
  const key = await desk(api);
  await json(await req(api, api.ctx, "/api/shop/send", { method: "POST", token: stu, body: { id } }));
  const bad = await json(await req(api, api.ctx, "/api/shop/utr", { method: "POST", token: stu, body: { id, utr: "x" } }));
  assert.equal(bad.status, 400);
  const ok = await json(await req(api, api.ctx, "/api/shop/utr", { method: "POST", token: stu, body: { id, utr: "432198765432" } }));
  assert.equal(ok.status, 200, JSON.stringify(ok));
  const b = await json(await req(api, api.ctx, "/api/desk/board", { token: key }));
  assert.equal(b.groups[0].orders[0].utr, "432198765432");
  assert.equal(b.groups[0].orders[0].state, "paid", "a quoted reference changes no state");
});

test("a roll number is set once and never re-chosen", { skip }, async () => {
  // 7.20.0 — a name is a person's own business; the roll number is how the class finds them. So it is written on the
  // first profile save and refused after that, and it rides along with the pictures so the group list can show it.
  const api = await load();
  const stu = await signup(api, "a@student.sfit.ac.in", { roll: "07" });
  const me = (await json(await req(api, api.ctx, "/api/profile", { token: stu }))).me;
  assert.equal(me.roll, "07", "the roll number was not saved on the first save");

  const again = await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: stu,
    body: { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "TE", sec: "A", roll: "99" } }));
  assert.equal(again.status, 409, "the roll number was changed: it is supposed to be immutable");
  assert.match(again.error, /set once/);

  // saving the same one again is not a change, so it is allowed
  const same = await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: stu,
    body: { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "TE", sec: "A", roll: "07" } }));
  assert.equal(same.status, 200);

  // and the group's state carries it, so the member list can draw the tag
  const st = await json(await req(api, api.ctx, "/api/state", { token: stu }));
  assert.equal(st.rolls[api.db.prepare("SELECT id FROM users WHERE email=?").get("a@student.sfit.ac.in").id], "07");
});

test("the counter screen offers both doors, and the frame that needs it is allowed", () => {
  // 7.8.0 — /desk.html asks who is standing there. The student half is the old #shop screen framed, which is only
  // true if the CSP lets this origin frame itself and X-Frame-Options is not DENY — a failure that looks like a
  // blank rectangle, not a policy error, so it is asserted here rather than remembered.
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const html = read("pages/desk.html"), hdr = read("pages/_headers"), js = read("pages/desk.js");
  assert.match(html, /id="choose"/, "no chooser");
  assert.match(html, /href="\?as=student"/, "no student door");
  // the shop door is not a link any more: it carries the PIN field itself (7.8.1), and it says what it is for in
  // three plain steps, because the person reading it may never have seen this app before (7.9.0)
  assert.match(html, /<h2>Open the counter<\/h2>/, "no shop door");
  assert.match(html, /<h2>Print something<\/h2>/, "no student door");
  assert.equal((html.match(/<ol class="steps">/g) || []).length, 2, "a door explains itself without steps");
  assert.match(html, /<label class="pinlabel" for="pin">/, "the PIN field has no label");
  assert.match(html, /id="student"[\s\S]*?<iframe id="ss"/, "the student half is not a frame");
  assert.match(js, /index\.html#shoppc/, "the student frame does not open the old receiver");
  assert.match(js, /MODE === "student"/, "the mode is not read from the URL");
  assert.match(hdr, /X-Frame-Options: SAMEORIGIN/, "SAMEORIGIN is what lets the desk frame its own page");
  assert.match(hdr, /frame-src 'self'/, "the CSP would block the student frame");
  // and the shop door is still the one with the lock on it, with the field on the same page as the two doors
  assert.match(js, /if \(!tk\) return chooser\(\{ focus: "pin" \}\)/, "the shop door lost its PIN gate");
  assert.match(html, /id="pin"/, "the PIN field is not on the landing");
  assert.match(html, /id="pingo"/, "the PIN field has no submit");
  // the bug 7.8.1 fixes: a display rule beat the hidden attribute, so the landing covered every mode
  assert.match(read("pages/desk.css"), /\[hidden\]\{display:none !important\}/, "a panel told to go away stays on screen");
});

test("the desk asks for one thing per row, and never types the student's code", () => {
  // 7.15.0 — a paid row carried a blue "Printed", a red "Not received" and a violet "Print" at once, beside a green
  // batch button and a green "Handed over": five colours, no order of operations. One action per row now, and the
  // hand-over sheet that made the shopkeeper type the student's four digits is gone — the student reads it out.
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const js = read("pages/desk.js"), css = read("pages/desk.css");
  assert.ok(!/collectSheet/.test(js), "the code-typing sheet is back");
  assert.ok(!/class="pin"/.test(js), "the desk asks for the code again");
  assert.match(js, /const NEXT = \{/, "the next action is not declared in one place");
  for (const k of ["print", "hand", "cash", "dots"]) assert.ok(js.includes(k + ":"), `the ${k} icon is missing`);
  // the rare and the destructive live behind the dots, not beside the primary action
  assert.match(js, /data-mi/, "there is no overflow menu");
  assert.ok(!/data-dispute/.test(js), "the dispute is still a button in the row");
  // 7.15.1 — the menu is a popover, not a child of the row: the list clips its children, and the last item was
  // unreachable. `popover` puts it in the browser's top layer, where no ancestor's overflow can touch it.
  assert.match(js, /popover: "auto"/, "the row menu is not a popover");
  assert.match(js, /showPopover\(\)/, "the menu is never shown");
  assert.ok(!/class: "menu"/.test(js), "the menu is a child of the row again");
  assert.match(read("pages/desk.css"), /#rowmenu\{position:fixed/, "the menu is not positioned in the top layer");
  assert.match(read("pages/desk.css"), /@keyframes menu-in\{[^}]*filter:blur/, "the menu does not resolve out of a blur");
  // and a control may only be violet: state is a rule and a word
  assert.match(css, /\.go-btn\{display:inline-flex[\s\S]{0,200}var\(--violet\)/, "the row action is not the one accent");
  assert.ok(!/\.b\.primary\{background:var\(--green\)/.test(css), "the green filled button is back");
  assert.ok(!/\.row\[data-s="paid"\] \.state\{color/.test(css), "the state word is coloured again");
});

test("the card and the worker read one table: every shop state has a card, and no card invents one", () => {
  // 7.7.0 — this is the drift that made v7 a mess: eighteen WHERE clauses and three if-branches, no single
  // declaration. The table is in pages/rules.js, the card is a dispatcher in pages/app.js, and this fails if they
  // ever disagree — which is the only thing that keeps a second state machine from growing back.
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const rules = read("pages/rules.js"), app = read("pages/shopflow.js");   // 7.18.0 — the card moved out of app.js
  const table = rules.slice(rules.indexOf("export const SHOP = {"), rules.indexOf("};", rules.indexOf("export const SHOP = {")));
  const states = [...table.matchAll(/^  (\w*): \[/gm)].map(m => m[1]);
  // 7.36.3 — `states.length >= 4` was a test that could not fail: drop a state from the table and the count still
  // passed, so the loop below had one fewer state to check and the drift this test exists to catch went through.
  // The set is exact now: a new state has to come here and say what its card is.
  assert.deepEqual(states.filter(Boolean).sort(), ["collecting", "paid", "printed", "q"],
    "the SHOP table's states changed — a new state needs a card, a WHERE clause, and this line");
  // the regex above reads bare keys; the table's empty state is written `""`, and it must stay: it is what makes a
  // print with no shop value a print and not a shop order
  assert.match(table, /^\s*"": \[/m, "the table keeps its empty entry: a print with no shop value is not a shop order");
  // 8.1.1 — there are two dispatchers now: the owner's CARD (a print nobody carried) and RUNNER (a file a runner
  // took to the counter, which has its own "printed -> I'm here -> collected" life). The owner's map still must not
  // invent a "collected": that row is settled and falls through to the normal card.
  const cardAt = app.indexOf("const CARD = {");
  const card = app.slice(cardAt, app.indexOf("\n  };", cardAt));   // the map's own body, not the comment below it
  const runnerCard = app.slice(app.indexOf("const RUNNER = {"), app.indexOf("const card ="));
  for (const st of states) {
    if (!st) continue;                                     // "" is not a shop order
    assert.match(card, new RegExp("\\n\\s{2,6}" + st + ": "), `no card for shop state "${st}"`);
    assert.ok(!/"collected"|collected:/.test(card), "a settled order has a card of its own");
  }
  // the runner's map covers the states a runner row can be in, including the one that hands the paper back
  for (const st of ["paid", "printed", "collecting", "collected"]) assert.match(runnerCard, new RegExp("\\n\\s{2,6}" + st + ": "), `no runner card for shop state "${st}"`);
  // and the worker derives its WHERE from the same function, rather than restating the states
  const desk = read("src/routes/desk.js");
  assert.match(desk, /shopFrom\(to\)/, "the mark route restates the transitions instead of reading the table");
  assert.match(desk, /shopFrom\("dispute"\)/, "the dispute route restates the transitions");
});

test("a cancelled print goes back to the queue, and a mis-tap can be undone", { skip }, async () => {
  // 7.16.0 — the desk marks rows printed when it presses Print, because the browser cannot know whether the dialog
  // was confirmed. Two ways back, both cheap: a printed row returns to "paid" (a cancelled batch, a jam), and a
  // handed-over row returns to "printed" (a tap on the wrong row). Neither may leave the money wrong.
  const api = await load();
  const stu = await signup(api, "a@student.sfit.ac.in");
  const { id } = await postJob(api, stu, { pages: 4, copies: 1, two: false });
  await json(await req(api, api.ctx, "/api/shop/send", { method: "POST", token: stu, body: { id } }));
  const key = await desk(api);

  // printed -> paid: the money is not settled, the row is back in the queue and still priced
  await json(await req(api, api.ctx, "/api/desk/mark", { method: "POST", token: key, body: { ids: [id], to: "printed" } }));
  const back = await json(await req(api, api.ctx, "/api/desk/mark", { method: "POST", token: key, body: { ids: [id], to: "paid" } }));
  assert.equal(back.changed, 1, "a printed row cannot go back to the queue");
  let row = api.db.prepare("SELECT shop,status,amt FROM jobs WHERE id=?").get(id);
  assert.equal(row.shop, "paid");
  assert.equal(row.status, "open", "a requeued print is not open again");
  assert.equal(row.amt, null, "a requeued print kept the settled amount");

  // collected -> the undo. 8.1.16 — this print was carried by nobody, so 8.1.15 deleted its bytes at the hand-over
  // and there is nothing left to put back: the undo is refused instead of putting a dead row back on the counter.
  // (test/audit-8126.test.mjs covers the undo that still works, on a print a runner carried.)
  await json(await req(api, api.ctx, "/api/desk/mark", { method: "POST", token: key, body: { ids: [id], to: "printed" } }));
  await json(await req(api, api.ctx, "/api/desk/mark", { method: "POST", token: key, body: { ids: [id], to: "collected" } }));
  assert.equal(api.db.prepare("SELECT shop FROM jobs WHERE id=?").get(id).shop, "collected");
  const un = await json(await req(api, api.ctx, "/api/desk/undo", { method: "POST", token: key, body: { ids: [id] } }));
  assert.equal(un.changed, 0, "a hand-over whose file was deleted was put back on the counter");
  row = api.db.prepare("SELECT shop,status,amt,hasfile FROM jobs WHERE id=?").get(id);
  assert.equal(row.shop, "collected");
  assert.equal(row.hasfile, 0, "the row claims a file that is not in the store");
  // and only a collected row may be undone: the same call twice is a no-op, not a rewind of the queue
  assert.equal((await json(await req(api, api.ctx, "/api/desk/undo", { method: "POST", token: key, body: { ids: [id] } }))).changed, 0);
});

test("a post comes back with its own row, so the card is not a guess", { skip }, async () => {
  const api = await load();
  const stu = await signup(api, "a@student.sfit.ac.in");
  const r = await postJob(api, stu, { pages: 3 });
  assert.ok(r.id, "no id");
  assert.ok(r.job && r.job.id === r.id, "the reply carries no row");
  assert.equal(r.job.status, "open");
  assert.equal(r.job.pages, 3);
  // 8.1.15 — this compared r.job.owner with r.job.owner (both arms of the ternary were the same field), so it
  // could never fail. The fixture signs in as a@student.sfit.ac.in, whose id is a-id.
  assert.equal(r.job.owner, "a-id", "owner is set");
  assert.equal(r.job.shop, "", "a fresh post is not a shop order");
});

test("the desk socket needs the staff key, and refuses a plain GET", { skip }, async () => {
  const api = await load();
  const key = await desk(api);
  // no key, junk key, and a student session: all three are somebody who should not be listening to the counter
  for (const t of [undefined, "dk_" + "a".repeat(48)]) {
    const r = await json(await req(api, api.ctx, "/ws/desk", { token: t }));
    assert.equal(r.status, 401, "the desk socket answered " + t);
  }
  // a browser socket cannot send a header, so the key alone opens nothing: the socket takes a one-use ticket
  assert.equal((await json(await req(api, api.ctx, "/ws/desk", { token: key }))).status, 401);
  assert.equal((await json(await req(api, api.ctx, "/api/desk/ticket", { method: "POST" }))).status, 401);
  const { ticket } = await json(await req(api, api.ctx, "/api/desk/ticket", { method: "POST", token: key }));
  // with a ticket, a request that is not an upgrade is a 426, not a socket — and the ticket is spent
  assert.equal((await json(await req(api, api.ctx, "/ws/desk?t=" + ticket))).status, 426);
  assert.equal((await json(await req(api, api.ctx, "/ws/desk?t=" + ticket))).status, 401, "a ticket opened two sockets");
});

test("the shop info a phone needs is public, and says nothing else", { skip }, async () => {
  const api = await load();
  const r = await json(await req(api, api.ctx, "/api/shop/info"));
  assert.equal(r.status, 200);
  assert.deepEqual({ name: r.name, upi: r.upi }, { name: "SFIT Xerox", upi: "xerox@sfit" });
});

test("an unknown path under /api/shop/ gets the API's own 404, not one from inside the module", { skip }, async () => {
  // 7.28.0 — src/routes/shop.js answered its own `{error:"Not found"}` on its last line, so the API had two spellings
  // of "not found" and a route added to a later module under the same prefix could never answer. It returns null now.
  const api = await load();
  const stu = await signup(api, "a@student.sfit.ac.in");
  const shop404 = await json(await req(api, api.ctx, "/api/shop/nope", { token: stu }));
  const plain404 = await json(await req(api, api.ctx, "/api/nope", { token: stu }));
  assert.equal(shop404.status, 404, JSON.stringify(shop404));
  assert.equal(plain404.status, 404);
  assert.deepEqual(shop404, plain404, "an unknown /api/shop path answers differently from any other unknown path");
  // and with no session it is the gate's answer, because the chain reaches it: the prefix is no longer a wall
  const anon = await json(await req(api, api.ctx, "/api/shop/nope"));
  assert.equal(anon.status, 401, JSON.stringify(anon));
});

test("the Share page can adopt a PC code with no jobs behind it", { skip }, async () => {
  // 7.35.0 — /api/drops was the runner's handshake: it refused an empty id list because a run always has jobs. The
  // Share page sends files of its own, so `files: true` adopts the code and touches no job. Without the flag the old
  // refusal still stands.
  const api = await load();
  const stu = await signup(api, "a@student.sfit.ac.in");
  const pc = await json(await req(api, api.ctx, "/api/pair", { method: "POST" }));       // the shop PC's code
  assert.match(pc.code, /^\d{6}$/);
  const before = api.db.prepare("SELECT COUNT(*) n FROM jobs").get().n;
  const plain = await json(await req(api, api.ctx, "/api/drops", { method: "POST", token: stu, body: { files: true, pair: pc.code } }));
  assert.equal(plain.status, 200, JSON.stringify(plain));
  assert.equal(plain.code, pc.code, "the phone made its own code instead of adopting the PC's");
  assert.equal(api.db.prepare("SELECT COUNT(*) n FROM jobs").get().n, before, "a share touched the job table");
  assert.equal(api.db.prepare("SELECT uid FROM drops WHERE code=?").get(pc.code).uid, "a-id", "the code was not adopted");
  // and the runner flow's own refusal is intact
  const empty = await json(await req(api, api.ctx, "/api/drops", { method: "POST", token: stu, body: { ids: [], pair: pc.code } }));
  assert.equal(empty.status, 400, JSON.stringify(empty));
  assert.match(empty.error, /No jobs in your run/);
});
