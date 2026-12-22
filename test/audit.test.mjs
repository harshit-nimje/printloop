// The audit fixes: the Rs 200 cap at post time, the claim that survives a slow xerox queue, the polling
// that no longer writes a row per request, and the caps a To-Do automation now inherits.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { hasSqlite, makeEnv, req, json, PDF } from "./harness.mjs";
// the app shell is a list now, so the tests read it instead of grepping a service worker for it
import { SHELL, CORE, REST } from "../pages/assets.js";

// 6.20.1 — the routes live in src/routes/*.js now, so a test that asserts on the shape of a route reads the
// whole server, not one file: where a route sits is a refactor, what it does is the contract.
const srv = () => ["worker", "jobs", "cron", "mail", "hub", "routes/public", "routes/profile", "routes/state", "routes/files", "routes/jobs"]
  .map(f => readFileSync(new URL("../src/" + f + ".js", import.meta.url), "utf8")).join("\n");

const skip = hasSqlite ? false : "run `npm i -D better-sqlite3` to test the backend";
async function load() { const { env, db, kv, ctx } = makeEnv(); const w = await import("../src/worker.js"); return { default: w.default, env, ctx, db, kv }; }
const known = (api, email) => api.db.prepare("INSERT OR IGNORE INTO users(id,email,created) VALUES(?,?,0)").run(email.split("@")[0] + "-id", email);
async function signup(api, email, profile) {
  known(api, email);
  const o = await json(await req(api, api.ctx, "/api/otp", { method: "POST", body: { email } }));
  const v = await json(await req(api, api.ctx, "/api/verify", { method: "POST", body: { email, code: o.dev_code } }));
  assert.equal(v.status, 200, JSON.stringify(v));
  if (profile) assert.equal((await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: v.token, body: { batch: 1, ...profile } }))).status, 200);
  return v.token;
}
async function postJob(api, token, { name = "notes.pdf", pages = 4, copies = 1, colour = false, bytes = PDF() } = {}) {
  const fd = new FormData();
  fd.append("meta", JSON.stringify({ file: name, pages, dueH: 4, colour, two: true, copies, note: "", run: "" }));
  fd.append("file", new Blob([bytes], { type: "application/pdf" }), name);
  return json(await req(api, api.ctx, "/api/jobs", { method: "POST", token, body: fd, raw: true }));
}
const prof = { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" };

test("a print a runner could never carry is refused at post time", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", prof);
  // 120 B&W pages two side: 60 sheets x Rs 5 = Rs 300, over the Rs 200 a runner may front
  const r = await postJob(api, a, { pages: 120 });
  assert.equal(r.status, 400, JSON.stringify(r));
  assert.match(r.error, /200/);
  assert.equal(api.db.prepare("SELECT COUNT(*) n FROM jobs").get().n, 0, "nothing is stored");
  assert.equal(api.kv.size, 0, "and no file is written to KV");

  // the edge at Rs 5 a two-side sheet: 79 pages = 40 sheets = Rs 200 fits, 81 pages = 41 sheets = Rs 205 does not
  assert.equal((await postJob(api, a, { pages: 79 })).status, 200);
  assert.equal((await postJob(api, a, { pages: 81 })).status, 400);
});

test("a shop order keeps its own cap and is unaffected", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", prof);
  const fd = new FormData();
  fd.append("meta", JSON.stringify({ kind: "order", items: [{ id: "sheets", qty: 50 }], dueH: 4 }));
  const r = await json(await req(api, api.ctx, "/api/jobs", { method: "POST", token: a, body: fd, raw: true }));
  assert.equal(r.status, 400, "50 sheets at Rs 10 is Rs 500, over the cap");
});

test("a job that reached the shop PC keeps its claim: the lease is refreshed on send", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", prof);
  const b = await signup(api, "b@student.sfit.ac.in", { ...prof, name: "Riya", upi: "riya@okbank" });
  const { id } = await postJob(api, a, { pages: 4 });
  assert.equal((await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: b, body: {} })).status, 200);

  const before = api.db.prepare("SELECT lease FROM jobs WHERE id=?").get(id).lease;
  const { code } = await json(await req(api, api.ctx, "/api/pair", { method: "POST" }));
  assert.equal((await json(await req(api, api.ctx, "/api/drops", { method: "POST", token: b, body: { ids: [id], pair: code } }))).status, 200);

  const row = api.db.prepare("SELECT sent, lease FROM jobs WHERE id=?").get(id);
  assert.equal(row.sent, 1);
  assert.ok(row.lease > before, "sending to the PC refreshes the claim, so a slow queue cannot sweep it back");
  assert.ok(row.lease > Date.now() + 55 * 60000, "and it is an hour: the xerox queue's clock, not the 30-minute claim window");

  // the sweep leaves a fresh claim alone even if it was taken a long time ago
  api.db.prepare("UPDATE jobs SET lease=? WHERE id=?").run(Date.now() + 25 * 60000, id);
  const before2 = api.db.prepare("SELECT status, runner FROM jobs WHERE id=?").get(id);
  assert.deepEqual({ ...before2 }, { status: "taken", runner: "b-id" });
});

test("the shop PC polling does not write a rate-limit row per request", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", prof);
  const { id } = await postJob(api, a, { pages: 2 });
  const b = await signup(api, "b@student.sfit.ac.in", { ...prof, name: "Riya", upi: "riya@okbank" });
  await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: b, body: {} });
  const { code } = await json(await req(api, api.ctx, "/api/pair", { method: "POST" }));

  const rows = () => api.db.prepare("SELECT COUNT(*) n FROM rl WHERE k LIKE 'pairq:%'").get().n;
  const base = rows();
  for (let i = 0; i < 10; i++) await json(await req(api, api.ctx, `/api/pair?code=${code}`));
  assert.equal(rows() - base, 0, "ten polls of a live code write nothing");

  await json(await req(api, api.ctx, "/api/pair?code=000000"));
  assert.equal(rows() - base, 1, "a miss is still counted, because a miss is a guess");
});

test("guessing a share code is counted, joining a real one is not", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", prof);
  const { code } = await json(await req(api, api.ctx, "/api/share", { method: "POST", token: a }));
  const rows = () => api.db.prepare("SELECT COUNT(*) n FROM rl WHERE k LIKE 'shq:%'").get().n;
  const base = rows();
  for (let i = 0; i < 5; i++) await json(await req(api, api.ctx, `/api/share?code=${code}`));
  assert.equal(rows() - base, 0, "a live code costs nothing to check");
  await json(await req(api, api.ctx, "/api/share?code=000000"));
  assert.equal(rows() - base, 1);
});

test("the shop pairing has a guess budget of its own", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", prof);
  const { id } = await postJob(api, a, { pages: 2 });
  const b = await signup(api, "b@student.sfit.ac.in", { ...prof, name: "Riya", upi: "riya@okbank" });
  await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: b, body: {} });
  let last = 0;
  for (let i = 0; i < 32; i++) last = (await json(await req(api, api.ctx, "/api/drops", { method: "POST", token: b, body: { ids: [id], pair: "123456" } }))).status;
  assert.equal(last, 429, "the 31st attempt in ten minutes is refused");
});

test("a run of only your own prints can still pay the xerox", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const app = read("pages/app.js"), i = app.indexOf("function runV()");
  assert.ok(i > 0, "runV is gone");
  const run = app.slice(i, i + 8000);
  // the button is the machine's bill (xb), not the collect total (sum). Your own copies are nothing to collect
  // and they were exactly the reason the button was disabled on the one bill you actually had to pay.
  // 8.1.1 — one bar of three: (Send to PC)(Pay for Xerox)(shop). The pay button is always there and disabled on the
  // machine's bill, which is still the rule this test exists for.
  assert.match(run, /"data-act": "xpay", disabled: !\(xb > 0\)/, "the pay button is gated on the collect total");
  assert.doesNotMatch(run, /sum > 0/, "a run of only your own prints cannot reach the xerox bill");
  // and the collect side stays what it was: your own copies are not money anyone owes you
  assert.match(run, /h\("span", null, "To collect"\), h\("b", null, "Rs " \+ sum\)/, "the collect line moved");
});

test("PrintLoop Pro is a joke, and it never reaches for a real payment", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const app = read("pages/app.js");
  const i = app.indexOf("function openPro()"), j = app.indexOf("// the hidden door", i);
  assert.ok(i > 0 && j > i, "the Pro sheet is gone");
  const pro = app.slice(i, j);
  assert.match(pro, /This is a joke\. Nothing is charged/, "the joke does not say it is a joke");
  assert.doesNotMatch(pro, /upiUrl|api\(|fetch\(|XEROX_UPI/, "the fake payment reaches for a real one");
  assert.match(app, /if \(a === "propay"\) return proPay\(\);/, "the pay button goes nowhere");
  assert.match(app, /id: "pver"/, "the version line has no handle to hold");
  assert.match(app, /"#pver"/, "nothing listens for the hold");
});

test("one definition per layout primitive, and the sheet actions share a row", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const css = read("pages/app.css"), app = read("pages/app.js");
  // 6.3.5 — `.prow` was defined twice and the second one quietly changed the first one's gap. A primitive that
  // appears twice is a clash waiting to happen, and this is the cheap way to keep it from happening again.
  for (const sel of [".prow", ".two", ".bar", ".mact", ".amtrow"]) {
    const n = (css.match(new RegExp("^\\" + sel + "\\{", "gm")) || []).length;
    assert.equal(n, 1, `${sel} is defined ${n} times`);
  }
  // the footer rhythm: a pair of actions is one row, and the way out keeps its own width
  assert.match(css, /\.two>\.big\{[^}]*flex:1/, "a paired button does not take the room");
  assert.match(css, /\.two>\.big\.narrow\{[^}]*flex:0 0 auto/, "the way out is stretched to a slab");
  assert.match(css, /\.bar\{[^}]*gap:10px/, "the footer gap is not the rhythm");
  assert.match(css, /\.bar \.big\{height:48px/, "the footer buttons are not the sheet's size");
  // and no sheet stacks two full-width buttons under an input any more
  // 7.7.0 — the three payment objects are one, so the sheet reads `pay` whatever kind it is
  assert.match(app, /h\("div", \{ class: "two" \},\s*upiPay\(pay/, "the xerox sheet stacks its actions again");
  assert.match(app, /h\("div", \{ class: "two" \},\s*p\.upi \? upiPay/, "checkout stacks UPI over cash again");
});

test("nothing is selectable, the slider is a slider, and the dock sits on a line", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const css = read("pages/app.css"), app = read("pages/app.js");
  // a long press used to start Android's text selection: the card menu opened with the sheet highlighted, and
  // the opacity slider selected text instead of sliding
  assert.match(css, /html\{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none\}/, "text is still selectable app-wide");
  assert.match(css, /input,textarea,select,\[contenteditable="true"\]\{-webkit-user-select:text/, "a text field cannot be selected in");
  // the slider is a role="slider" with a value, not a native range styled to look like one
  assert.match(app, /class: "sld", id: "walla", role: "slider", tabindex: "0"/, "the opacity slider lost its role");
  assert.match(app, /"aria-valuenow": String\(wallPct\(\)\)/, "the slider has no value for a screen reader");
  // 7.21.0 allowed one native range (the "Needed by" picker). 7.33.0 took it away: the due picker is the opacity
  // slider's control now, so the count is zero and a native range anywhere is a regression again.
  const ranges = [...app.matchAll(/type: "range"/g)].length;
  assert.equal(ranges, 0, `a native range came back: ${ranges} of them`);
  // and the due picker is that control, with its eight stops and its own value for a screen reader
  assert.match(app, /class: "sld duesld", id: "duesld", role: "slider", tabindex: "0"/, "the due picker is not the slider control");
  assert.match(app, /"aria-valuemax": String\(n\)/, "the due picker has no range for a screen reader");
  assert.match(app, /const s = e\.target\.closest\?\.\("#duesld"\)/, "the due picker has no pointer capture");
  // and the dock has no invisible margin: the chats clip at the hairline
  assert.doesNotMatch(css, /html\.md \.dock\{[^}]*margin-top/, "the Android dock has a gap again");
  assert.match(css, /html\.md \.dock\{[^}]*border-top:1px solid/, "the Android dock has no line where the chat stops");
});

test("every module the page imports is in the app shell", () => {
  // the page is one static module and its imports are fetched by the service worker: a new one that is not in
  // the shell is a blank screen offline, which is the one thing this app must never do
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const shell = SHELL;
  const imports = [...read("pages/app.js").matchAll(/from "\.\/([^"]+)"/g)].map(m => m[1]);
  assert.ok(imports.length >= 3, "the import scan found nothing, so it proves nothing");
  assert.deepEqual(imports.filter(f => !shell.includes(f)), [], "imported but not in the app shell");
  // The on-demand imports are scanned in test/version.test.mjs, which walks every `import(` in pages/ with a
  // paren-matching scanner and checks the same shell list. One scanner, not two that disagree.
});

test("the card menu: long press opens it, and the seen line left the card", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const app = read("pages/app.js");
  // the gesture: a hold, a desktop right-click, and both cancel on a move so a scroll is never a menu
  assert.match(app, /feedEl\.addEventListener\("pointerdown"/, "no long press on the feed");
  assert.match(app, /setTimeout\(\(\) => \{ const id = lpId; lpCancel\(\); if \(id\)/, "the hold never fires");
  assert.match(app, /feedEl\.addEventListener\("pointermove"[\s\S]{0,200}lpCancel\(\)/, "a scroll would open the menu");
  assert.match(app, /feedEl\.addEventListener\("contextmenu"/, "no right-click path on desktop");
  assert.match(app, /function menuSheet\(id\)/, "no menu");
  // the seen line moved into the menu: the card must not render it any more
  assert.ok(!/seenV\(j\)/.test(app), "the card still renders the seen line");
  assert.match(app, /function seenLine\(j\)/, "the seen summary is gone too");
  assert.ok(app.includes('"data-act": "seen", "data-id": id }, h("span", null, "Views")'), "the menu has no Views row");
  // and the header carries the same file tile as the card, not a bare h2 of the whole filename
  assert.match(app, /h\("div", \{ class: "mhead" \},\s*\n\s*fileIco\(/, "the menu header has no file tile");
  // the requirements block
  for (const k of ["Pages", "Ink", "Sides", "Copies", "Due", "Visible to"]) assert.ok(app.includes(`row("${k}"`), `the menu has no ${k} row`);
  // selection: the bar, and only open prints can go on a run
  const html = read("pages/index.html") + read("pages/boot.js");
  assert.match(html, /id="selbar"[^>]*hidden/, "no selection bar");
  for (const a of ["selx", "seldl", "selrun"]) assert.ok(html.includes(`data-act="${a}"`), `the bar has no ${a}`);
  // 7.4.0 — and not a print that is at the shop: it is status 'open' but it belongs to the counter
  assert.match(app, /const selOpen = \(\) => \[\.\.\.sel\]\.filter\(id => \{ const j = jobs\.find\(x => x\.id === id\); return j\?\.status === "open" && !atShop\(j\) \}\)/, "the run button would carry non-open or counter prints");
  // and it wears the glass material like every other floating bar
  assert.match(read("pages/glass.css"), /html\.lg \.navpill,html\.lg \.cartbar,html\.lg #selbar/, "#selbar is not glass");
});

test("the file box has three targets, and the icon cannot be stretched", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const app = read("pages/app.js"), css = read("pages/app.css");
  // `.mhead>div` also matched the icon, which then flexed to fill the row: the text side is named now
  assert.ok(!/\.mhead>div\{/.test(css), "the menu header still sizes every child div");
  assert.match(css, /\.mhead>\.grow\{flex:1/, "the text side is not the grow column");
  // eye previews, pencil renames, everything else picks a file — and the box is not a label any more, so no
  // click can be claimed by two of them
  assert.match(app, /h\("div", \{ class: "drop", "data-act": "pick", tabindex: "0"/, "the box is not an explicit pick target");
  // and it must not claim role=button: two real buttons live inside it, which that role cannot contain
  assert.ok(!/class: "drop"[^}]*role: "button"/.test(app), "the file box wraps buttons in role=button");
  assert.ok(!/h\("label", \{ class: "drop"/.test(app), "the file box is still a label");
  assert.match(app, /if \(a === "pick"\) return \$\("#fi"\)\?\.click\(\)/, "pick does not open the file input");
});

test("share to PrintLoop: manifest, worker and hand-off agree", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const man = JSON.parse(read("pages/manifest.webmanifest"));
  const st = man.share_target || {};
  assert.equal(st.method, "POST", "a share target that carries a file must POST");
  assert.equal(st.enctype, "multipart/form-data");
  assert.ok(String(st.action).includes("share"), "the action is not the path the worker handles");
  assert.ok((st.params?.files || []).length, "no file is declared in the share target");
  const accept = st.params.files[0].accept || [];
  for (const t of ["application/pdf", "image/*"]) assert.ok(accept.includes(t), `${t} cannot be shared in`);
  // the service worker is the action target: it must park the file and hand the page a key
  const sw = read("pages/sw.js");
  assert.match(sw, /if \(r\.method === "POST" && u\.origin === location\.origin && u\.pathname === "\/share"\)/, "the worker does not answer the share POST");
  assert.match(sw, /go\("\/\?shared=" \+ id\)/, "the worker never hands the page a key");
  assert.ok(!/x !== C\)/.test(sw), "the activate cleanup would delete a share waiting in its cache");
  // and the page picks it up and starts a print with it
  assert.match(read("pages/app.js"), /async function takeShared\(\)/, "nothing reads a shared file");
  assert.match(read("pages/app.js"), /await startDraft\(new File\(\[blob\], name/, "the shared file never becomes a print");
});

test("the run bar is three slots on one line, and .big's full width cannot crush them", () => {
  // 8.1.1 — `.big` is width:100% with flex-shrink:0, which is right in a column and wrong three to a line: the first
  // version of this bar put them in a bare flex row and the shop slot overflowed off the edge while "Send to PC" was
  // crushed to a sliver of vertical letters. The slots name their own widths in the sheet; nothing sets flex inline.
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const app = read("pages/app.js"), css = read("pages/app.css");
  assert.match(app, /h\("div", \{ class: "rbar" \+/, "the run bar is not the three-slot row");
  assert.match(app, /class: "big pc"/, "no Send to PC slot");
  assert.match(app, /class: "big ghost pay"/, "no Pay for Xerox slot");
  assert.match(app, /class: "big shop"/, "no shop slot");
  assert.match(css, /\.rbar\{display:flex/, "the row has no layout");
  assert.match(css, /\.rbar>\.big\{width:auto;flex-shrink:1/, ".big keeps its full width inside the run bar");
  // a circle is as wide as it is tall: the bar forces height 48, so a wider slot with 50% radius draws an ellipse
  assert.match(css, /\.rbar>\.big\.shop\{flex:0 0 48px;width:48px/, "the shop slot is not a 48 x 48 circle");
  assert.match(css, /\.bar \.big\{height:48px/, "the bar's height moved: the circle's width has to follow it");
  const row = app.slice(app.indexOf('class: "rbar"'), app.indexOf('class: "rbar"') + 1800);
  assert.ok(!/style: "flex:/.test(row), "a slot sets its own flex inline again");
  // 8.1.3 — the two text slots share the row evenly, and the shop is a circle rather than a pill
  assert.match(css, /\.rbar>\.big\.pc,\.rbar>\.big\.pay\{flex:1 1 0;/, "Send to PC and Pay for Xerox are not the same width");
  assert.match(css, /\.rbar>\.big\.shop\{[^}]*border-radius:50%/, "the shop slot is not a circle");
  // once every file is at the counter the two left slots collapse and the shop becomes the status strip
  assert.match(css, /\.rbar\.sent>\.pc,\.rbar\.sent>\.pay\{flex-basis:0;max-width:0/, "the left slots do not collapse at the shop");
  assert.match(css, /\.rbar\.sent>\.stat\{flex:1 1 auto/, "the status strip does not grow into the row");
  assert.ok(!/\.rbar\.sent>\.shop\{flex:1 1 auto/.test(css), "the shop circle grows into a pill again");
  assert.match(app, /shopLabel\(at\)/, "the strip has no status text");
  for (const line of ["Job accepted by Xerox", "File printed at Xerox", "Files handed over to you?"]) assert.ok(app.includes(line), `the strip never says "${line}"`);
  // "No" is a class of its own: `.no` is the step number in the run list, and reusing it made this button absolute
  assert.match(app, /class: "big ghost deny danger"/, "the No button is missing");
  assert.match(css, /\.rbar\.got>\.deny\{max-width:/, "No has no squeeze-in state");
  assert.match(app, /class: "big ghost deny danger"/, "No has no reddish accent");
  assert.ok(!/\.rbar[^\n]*\.no\{/.test(css), "the No button is called .no again, which collides with the step number");
  // and the slide is not a finish while the counter still has the paper
  assert.match(app, /const shopWaiting = J =>/, "nothing holds the finish slide back");
  assert.match(app, /if \(shopWaiting\(myRun\(\)\)\) return toast/, "the keyboard path can finish a run the shop still holds");
});

test("the feed folds old prints away, and the bar can send again", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const app = read("pages/app.js");
  // 6.1.4: one fold for everything that is neither fresh nor paid — overdue, abandoned, a week old and
  // still open — instead of two (Overdue, Archive) that left your own stale prints sitting on top
  assert.match(app, /const staleNow = j => j\.status === "open" && \(stale\(j\) \|\| \(j\.created \|\| 0\) < Date\.now\(\) - WEEK\)/, "no stale fold");
  assert.match(app, /k: "s:stale"/, "the stale fold is never rendered");
  assert.match(app, /h\("span", null, "Stale"\)/, "the stale fold is not called Stale");
  assert.ok(!/k: "s:arch"/.test(app), "the old archive fold is back alongside the stale one");
  // the second send starts from nothing: the old socket, the claimed code and the sent list all go
  assert.match(app, /if \(a === "resend"\)/, "no Send again action");
  assert.match(app, /drop = null; pairC = null;\s*\n\s*await refresh\(\);/, "Send again does not drop the live pairing");
  // 8.1.1 — the left slot of the bar is the PC one, and it becomes "Send again" while a pairing is live
  assert.match(app, /"data-act": live \? "resend" : "share"/, "the bar does not offer Send again while live");
  // and a person is reminded what is waiting on them each time they walk into the chat
  assert.match(app, /nudgeT = setTimeout\(nudge, 450\)/, "the chat entry does not nudge");
  assert.match(app, /function nudge\(\)/, "no nudge at all");
});

test("private prints are gated in both forms, not just one", async () => {
  // sees() answers for a row in JS and SEES answers for a query in SQL. A privacy rule that only one of them
  // knows is worse than none: the feed would hide a print that the file route still served.
  // 6.20.6 — this imports the rule and runs it. It used to grep worker.js for the spelling of the declaration.
  const { sees, SEES, seesParams } = await import("../src/visibility.js");
  const owner = { id: "o", batch: 1 }, runner = { id: "r", batch: 2 }, other = { id: "x", batch: 1 };
  const priv = { vis: "self", owner: "o", runner: "r", batch: null };
  assert.equal(sees(priv, owner), true); assert.equal(sees(priv, runner), true);
  assert.equal(sees(priv, other), false, "a private print is visible to a classmate");
  const b2 = { vis: null, owner: "o", runner: null, batch: 2 };
  assert.equal(sees(b2, other), false, "a batch-2 print is visible to batch 1");
  assert.equal(sees(b2, runner), true);
  // and the parameters have to match the placeholders, or every read of the feed throws
  const slots = (SEES.match(/\?/g) || []).length;
  assert.equal(seesParams(owner).length, slots, `SEES wants ${slots} parameters and seesParams supplies ${seesParams(owner).length}`);
  // the SQL form agrees with the JS form on the same three rows
  const { default: Db } = await import("node:sqlite").catch(() => ({ default: null }));
  if (Db) {
    const db = new Db.DatabaseSync(":memory:");
    db.exec("CREATE TABLE jobs(id TEXT, vis TEXT, owner TEXT, runner TEXT, batch INTEGER)");
    db.exec("INSERT INTO jobs VALUES('p','self','o','r',NULL),('b','', 'o',NULL,2),('c','', 'o',NULL,NULL)");
    for (const me of [owner, runner, other]) {
      const sql = db.prepare(`SELECT id FROM jobs j WHERE ${SEES}`).all(...seesParams(me)).map(r => r.id).sort();
      const js = [["p", priv], ["b", b2], ["c", { vis: null, owner: "o", runner: null, batch: null }]].filter(([, j]) => sees(j, me)).map(([id]) => id).sort();
      assert.deepEqual(sql, js, `SQL and JS disagree for ${me.id}`);
    }
  }
  // a private print rings nobody: the ping is skipped for it
  assert.match(readFileSync(new URL("../src/jobs.js", import.meta.url), "utf8"), /if \(o\.ping && o\.vis !== "self"\)/, "a private print still notifies the class");
});

test("the edit window is one number, on both sides", () => {
  // the menu decides whether to offer Edit, and the server decides whether to accept it. If those two ever
  // disagree, the button is offered and then refused — the worst of both.
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const app = read("pages/app.js").match(/const EDIT_WINDOW = (\d+) \* 60000/)?.[1];
  const win = read("src/jobs.js").match(/export const EDIT_WINDOW = (\d+) \* 60000/)?.[1];
  assert.ok(app && win, "the window is not a plain number of minutes on both sides");
  assert.equal(app, win, "the menu and the server disagree about how long a print can be edited");
});

test("no two stylesheets define the same keyframe name", () => {
  // todo.css is loaded lazily, AFTER app.css. A second @keyframes fade there silently replaced app.css's
  // opacity-only one with a version that also slides, so the sheet's backdrop and every new feed card started
  // moving — but only for a student who had opened To-Do once. Two files, one namespace: this is the guard.
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const seen = new Map();
  for (const f of ["pages/app.css", "pages/todo.css", "pages/glass.css"]) {
    for (const m of read(f).matchAll(/@keyframes\s+([\w-]+)/g)) {
      const prev = seen.get(m[1]);
      assert.ok(!prev, `@keyframes ${m[1]} is defined in both ${prev} and ${f}`);
      seen.set(m[1], f);
    }
  }
  assert.ok(seen.size >= 10, "the keyframe scan found almost nothing, so it proves nothing");
});

test("the surfaces whose job is to be read keep a fill", () => {
  const css = readFileSync(new URL("../pages/glass.css", import.meta.url), "utf8");
  // the engine drops every pane to a 16% veil; a toast and the run pin have no dim behind them, so they need
  // the tint back or the words on them disappear over a photo or a busy feed
  assert.match(css, /#toast\.pl-glass[^{]*\{[^}]*background-color:var\(--g-tint\)/, "the toast has no fill of its own");
  assert.match(css, /\.pin\.pl-glass[^{]*\{[^}]*background-color:var\(--g-tint\)/, "the pin has no fill of its own");
});

test("the glass engine sits on overlays, never on a wrapper, and the pop exists", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const list = [...(read("pages/glass.js").match(/const SEL = \[([\s\S]*?)\n\];/)?.[1] || "").matchAll(/"([^"]+)"/g)].map(m => m[1]);
  assert.ok(list.length >= 2, "the pane list was not parsed, so this proves nothing");
  // 6.3.3 — the displacement engine paints the tab lens and nothing else: an overlay pane rebuilt a map every
  // time it opened, mid-animation, and that is what lagged. The menus are frosted in glass.css instead.
  assert.deepEqual(list.filter(s => /sheet|toast|\.pin|#auth/.test(s)), [], "an overlay is back in the pane list");
  assert.ok(list.includes(".navpill") && list.includes(".navpill .ind"), "the tab lens left the engine");
  // a backdrop-filter element is a backdrop root: a scrim or a full-screen panel in this list would blind
  // every pane inside it, which is the one mistake this engine's comments warn about
  assert.deepEqual(list.filter(s => /scrim|^\.panel$|^#auth$/.test(s)), [], "a wrapper is in the pane list");
  const css = read("pages/glass.css");
  assert.match(css, /html\.lg-svg #sheet,html\.lg-svg #toast,html\.lg-svg \.pin,html\.lg-svg #pgtodo \.sheet,html\.lg-svg #auth>div,html\.lg-svg \.cartbar\{[^}]*backdrop-filter:blur/,
    "the menus are not frosted");
  assert.ok(/@keyframes lgpop/.test(css) && /@keyframes lgsheetpop/.test(css), "the pop keyframes are missing");
  assert.ok(/#sheet\[open\]\{animation:lgsheetpop/.test(css), "the sheet does not pop");
  // the toast arrives on its own transition with the pop curve. An animation AND a transition on the same
  // property is the double-drive that read as a jitter, so it borrows the curve and keeps one mechanism.
  assert.ok(/#toast\{transition:[^}]*var\(--pop\)/.test(css), "the toast does not pop");
  assert.ok(!/lgpopcentred/.test(css), "the toast is driven twice");
  const rm = css.slice(css.indexOf("prefers-reduced-motion"));
  assert.ok(rm.includes("#sheet[open]") && rm.includes("animation:none"), "the pop ignores reduced motion");
});

test("a pop is one curve, and the glass never switches itself off", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const css = read("pages/glass.css"), js = read("pages/glass.js"), ui = read("pages/ui.js");
  // the overshoot lives in the curve, not in the keyframes: an overshooting curve over keyframes that also
  // bounce is what the pops looked like
  const pop = css.slice(css.indexOf("@keyframes lgpop{"), css.indexOf("@keyframes lgsheetpop{"));
  assert.equal((pop.match(/%\{/g) || []).length, 0, "the pop still has mid-keyframes");
  assert.ok(/--pop:cubic-bezier/.test(css), "the pop curve is gone");
  // 5.30: no state may strip a pane's backdrop filter. 5.25 did it while a surface moved, 5.28 while a scroller
  // moved, and both read as the glass blinking out under the finger.
  assert.ok(!/pl-anim/.test(css), "the moving-pane filter strip is back in the stylesheet");
  assert.ok(!/pl-anim/.test(js), "the engine still toggles a filter-stripping class");
  assert.ok(!/pl-glass\.pl-drag\{[^}]*backdrop-filter:none/.test(css), "a dragged sheet still loses its glass");
  assert.ok(!/pl-drag/.test(ui), "the sheet still announces a state that paints nothing");
  assert.ok(!/lg-scroll/.test(css) && !/lg-scroll/.test(js), "the scroll tier is back");
  // and no paint waits for the motion to stop: a pane is glass on its first frame
  assert.ok(!/busy\(el\)/.test(js), "a pane still waits for the motion before it gets its map");
  assert.ok(!/__plWatch|__plWait/.test(js), "the deferred-paint bookkeeping is back");
  // the build stays cheap, so painting immediately is affordable
  assert.ok(/\(qx > qy \? qx : qy\) < r - bev\) continue/.test(js), "the flat middle is still walked pixel by pixel");
  assert.ok(/Uint32Array\(mimg\.data\.buffer\)\.fill/.test(js), "the map is not pre-filled neutral");
});

test("the headers file is one block, and the CSP is inside it", () => {
  const s = readFileSync(new URL("../pages/_headers", import.meta.url), "utf8");
  const lines = s.split("\n").map(l => l.trim());
  assert.equal(lines.filter(l => l === "/*").length, 1, "exactly one block opens");
  assert.equal(lines.filter(l => l === "*/").length, 1, "and it closes");
  const block = s.slice(s.indexOf("/*"), s.indexOf("*/"));
  for (const h of ["X-Content-Type-Options", "X-Frame-Options", "Referrer-Policy", "Permissions-Policy", "Content-Security-Policy"]) {
    assert.ok(block.includes(h + ":"), `${h} is inside the block`);
  }
  // the Drive upload needs these, or the To-Do files page breaks silently
  for (const origin of ["https://accounts.google.com", "https://www.googleapis.com", "https://apis.google.com"]) {
    assert.ok(block.includes(origin), `${origin} is allowed`);
  }
});

test("the feed says when it was cut at 300 instead of dropping prints silently", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", prof);
  const st = async () => json(await req(api, api.ctx, "/api/state", { token: a }));
  assert.equal((await st()).truncated, false);
  const ins = api.db.prepare("INSERT INTO jobs(id,gid,owner,file,pages,due,colour,two,copies,note,status,hasfile,created) VALUES(?,'SE-COMP-A','a-id','x',1,?,0,0,1,'','open',0,?)");
  for (let i = 0; i < 301; i++) ins.run("cut" + i, Date.now() + 1e6 + i, Date.now());
  const s = await st();
  assert.equal(s.truncated, true); assert.equal(s.jobs.length, 300);
});

test("checkout: the amount is prefilled but editable, and the UPI app is a choice you keep", () => {
  const app = readFileSync(new URL("../pages/app.js", import.meta.url), "utf8");
  const css = readFileSync(new URL("../pages/app.css", import.meta.url), "utf8");
  // the field starts at the bill and is what the deep link is built from
  assert.match(app, /amtx: String\(b\.total\)/, "the amount field is not prefilled from the bill");
  assert.match(app, /const amtOf = p =>/, "no editable-amount resolver");
  assert.match(app, /am=\$\{amtOf\(p\)\.toFixed\(2\)\}/, "the UPI link still uses the bill, not the edited amount");
  assert.match(app, /"data-act": "amtreset"/, "an edited amount cannot be put back");
  assert.match(css, /\.amtrow input\{/, "the amount field has no layout");
  // 5.31: the amount is a field on the payment, always. It used to sit behind a "Fix wrong pricing?" link,
  // which is a hidden door to the one control that has to be visible when the bill is wrong.
  assert.match(app, /^    amountRow\(pay\),$/m, "the xerox payment has no amount field on screen");
  assert.match(app, /^      amountRow\(p\),$/m, "the checkout has no amount field on screen");
  assert.ok(!/fixprice/.test(app), "the Fix wrong pricing link is back");
  assert.ok(!/p\.fix \?/.test(app), "the amount is behind a toggle again");
  // the edited amount travels in the UPI note, with the original price beside it
  assert.match(app, /const noteOf = p => amtOf\(p\) === p\.b\.total \? p\.tn : `\$\{p\.tn\} .* of Rs \$\{p\.b\.total\}`/, "the note does not carry the original price");
  assert.match(app, /tn=\$\{encodeURIComponent\(noteOf\(p\)\)\}/, "the note never reaches the link");
  // the xerox is the same payment: its own sheet, its own editor, the same chooser
  assert.match(app, /function xeroxSheet\(\)/, "the xerox has no payment sheet");
  assert.match(app, /if \(!sum\) return toast\(/, "the xerox sheet will happily build an am=0.00 link");
  assert.match(app, /"data-act": "xpay"/, "Pay for Xerox still leaves the app");
  // 7.7.0 — one payment slot, so the chooser is handed `pay` whatever kind it is
  assert.match(app, /upiPay\(pay, T\$, "xupi"\)/, "the xerox does not share the chooser");
  // money stays the server's: the client posts the mode and nothing else
  assert.match(app, /post\(p\.id, "paid", \{ mode: p\.mode \}\)/, "the client now sends its own amount");
  assert.ok(!/post\(p\.id, "paid", \{[^}]*amt/.test(app), "the client sends an amount");
  // 5.31: one standard intent, and the phone's own chooser. No app grid, no remembered app, no once/always —
  // the system sheet lists the apps that are actually installed and asks the question itself.
  assert.match(app, /UPI_INTENT = .*"upi:\/\/pay"/, "the standard UPI intent is gone");
  assert.match(app, /href: upiUrl\(p, UPI_INTENT\)/, "the payment link no longer uses the standard intent");
  assert.ok(!/UPI_APPS/.test(app), "the hardcoded app grid is back");
  assert.ok(!/gpay:\/\/|phonepe:\/\/|paytmmp:\/\//.test(app), "a named app scheme is back");
  assert.ok(!/pl-upi-app|setUpiApp|upiAppName/.test(app), "the remembered-app storage is back");
  assert.ok(!/upiremember|upiapps|Just once|Always/.test(app), "the proprietary once/always toggle is back");
});

test("prices are per sheet, four of them, and no runner fee exists anywhere", () => {
  const core = readFileSync(new URL("../pages/core.js", import.meta.url), "utf8");
  const worker = srv();
  const app = readFileSync(new URL("../pages/app.js", import.meta.url), "utf8");
  assert.match(core, /const DEF = \{ RB: 3, RB2: 5, RC: 6, RC2: 12, CAP: 200/, "the four sheet prices are not the defaults");
  assert.ok(!/FEE/.test(core), "a runner fee is still defined");
  assert.ok(!/Runner fee/.test(core + app), "a runner fee is still shown");
  assert.match(core, /export const sheets = j => j\.two \? Math\.ceil\(j\.pages \/ 2\) : j\.pages/, "two-side is not half the sheets");
  // the cap SQL must price the same way as the app, sides and all, or the two disagree at the edge
  const priceSql = readFileSync(new URL("../src/lib/price-sql.js", import.meta.url), "utf8");
  assert.match(priceSql, /export const SH = \(t\) => `\(CASE \$\{t\}\.two WHEN 1 THEN \(\$\{t\}\.pages\+1\)\/2 ELSE \$\{t\}\.pages END\)`/, "the cap SQL has no sheet count");
  // 7.45.0 — a row that carries its own total (a cart order) is priced at that total; everything else is
  // sheets × the per-sheet rate. Either way the cap never prices per page.
  assert.match(priceSql, /COALESCE\(\$\{t\}\.pp, \$\{SH\(t\)\}\*\$\{PP\(t\)\}\)/, "the cap SQL still prices per page");
  assert.match(priceSql, /CASE WHEN .*THEN \$\{t\}\.amt ELSE/, "a row that carries its own total is no longer priced at it");
  assert.ok(!/\$\{FEE\}/.test(priceSql), "the cap SQL still adds a fee");
  // a job carries the price it was posted at; the live rates only price rows from before that column
  assert.match(core, /export const ppOf = j => Number\.isFinite\(j\.pp\)/, "no frozen price on the row");
  assert.match(readFileSync(new URL("../src/lib/price-sql.js", import.meta.url), "utf8"), /COALESCE\(\$\{t\}\.pp, \$\{SH\(t\)\}\*\$\{PP\(t\)\}\)/, "the cap SQL ignores the frozen price");
  assert.match(readFileSync(new URL("../migrate-v5.23.sql", import.meta.url), "utf8"), /ALTER TABLE jobs ADD COLUMN pp INTEGER/, "no migration for pp");
});

test("first paint: a boot screen before anything else, and a saved copy that beats the network", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const html = read("pages/index.html"), app = read("pages/app.js"), sw = read("pages/sw.js"), mf = read("pages/manifest.webmanifest");
  // the boot screen is markup plus an inline style, so it paints on the first packet instead of after app.css
  assert.match(html, /<div id="boot"/, "no boot screen");
  assert.match(html, /\.boot-bar i\{/, "no progress bar");
  assert.match(html, /id="boot-tip"/, "no tip line");
  assert.match(read("pages/boot-tips.js"), /Still loading/, "a spinner that lies: nothing admits a slow connection");
  assert.match(html, /#boot\{position:fixed;inset:0;z-index:99/, "the boot screen is not a full-screen layer");
  // app.css must not block that paint, and the page must still have a stylesheet without JavaScript
  // 6.9.0 — the flip used to be an onload= attribute, which is an inline script and is blocked now that
  // script-src is 'self'. The link keeps media="print"; boot.js flips it, and the test asserts both halves.
  assert.match(html, /rel="stylesheet" href="app\.css\?v=pl-v\d+" media="print" id="plcss"/, "app.css is render-blocking again");
  assert.match(read("pages/boot.js"), /css\.media = "all"/, "nothing flips the sheet to media=all any more");
  assert.match(html, /<noscript><link rel="stylesheet" href="app\.css/, "no stylesheet without JavaScript");
  // the four static imports are preloaded in parallel instead of discovered one round trip at a time
  for (const f of ["core.js", "ui.js", "opt.js", "scan.js"]) assert.ok(html.includes(`<link rel="modulepreload" href="${f}">`), `${f} is not preloaded`);
  // the reveal waits for the stylesheet and for content, and never hangs on either
  assert.match(app, /if \(bootGone \|\| !cssOk \|\| !painted\) return;/, "the reveal has no gate");
  assert.match(app, /setTimeout\(\(\) => \{ cssOk = true; reveal\(\) \}, 1600\)/, "a stylesheet that never fires onload traps the boot screen");
  // the saved copy: read before the network, written after it, dropped with the session
  assert.match(app, /const stateCache = \{/, "no saved copy");
  // the saved copy and the server race, and neither waits for the other
  assert.match(app, /const netP = api\("\/api\/state"\)\.then/, "the state request is not started before the cache is read");
  assert.match(app, /const savedP = token \? within\(stateCache\.get\(\), 1500, null\)/, "the saved copy has no bounded read");
  assert.match(app, /const first = await Promise\.race\(\[netP, savedP\.then\(s => \(\{ s \}\)\)\]\)/, "the two are serialised instead of raced");
  assert.match(app, /applyState\(r\.d\); stateCache\.put\(r\.d\); savedChip\(false\)/, "the saved copy is never refreshed");
  assert.match(app, /if \(!saved\) \{ const s = await savedP;/, "an offline open gives up on the cache it already has");
  assert.match(app, /stopScan\(\); stateCache\.drop\(\)/, "the saved copy outlives the session");
  // 8.1.5 — the same strip, but the sentence now names the right cause: a 500 is not an offline phone.
  assert.match(app, /toast\(off \? "Offline \\u00b7 showing the saved copy" : "The server is busy \\u00b7 showing the saved copy"\)/, "an offline open replaces a usable feed with a retry screen, or a server error is called offline");
  assert.match(app, /const off = navigator\.onLine === false \|\| !r\.e\.status;/, "the saved-copy path cannot tell a dead network from a 500");
  assert.match(app, /function skeletonFeed\(\)/, "no skeleton for a first open");
  // the worker downloads the shell first and the optional modules after
  assert.ok(CORE.length > 10 && REST.length > 3, "the core / rest split has collapsed");
  assert.deepEqual(CORE.filter(u => !SHELL.includes(u)), [], "a core asset is not in the shell list");
  assert.deepEqual(REST.filter(u => CORE.includes(u)), [], "an on-demand asset is also marked core");
  assert.match(sw, /CORE\.map\(u => c\.add/, "install still pulls the whole shell");
  assert.match(sw, /REST\.map\(u => c\.add/, "the optional modules are never warmed");
  assert.ok(!/install[\s\S]{0,200}SHELL\.map\(u => c\.add/.test(sw), "install still walks the whole shell");
  // the splash Chrome draws cannot be removed, so it is the same colour as the boot screen
  assert.match(mf, /"background_color": "#0F1115"/, "the splash flashes a different colour than the boot screen");
});

test("the first-run tour is wired, themed by the app, and namespaced", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const ob = read("pages/onboarding.js"), app = read("pages/app.js"), sw = read("pages/sw.js");
  // it is a module that takes its data and its icons from the app, not a self-contained mock-up
  assert.match(ob, /from "\.\/core\.js"/, "the tour prices nothing from core.js");
  assert.match(ob, /from "\.\/ui\.js"/, "the tour draws its own icons instead of ui.js's");
  for (const fn of ["sheets(", "rate("]) assert.ok(ob.includes(fn), `${fn} is not used: the money on screen is hardcoded`);
  // the first draft shipped its own palette and emoji; both are gone and must stay gone
  assert.ok(!/--ob-accent|--ob-bg/.test(ob), "the tour carries its own palette again");
  assert.ok(!/[\u{1F300}-\u{1FAFF}\u{1F900}-\u{1F9FF}]/u.test(ob), "the tour is using emoji for icons again");
  assert.ok(!/Rs 8\b/.test(ob), "a price is hardcoded again");
  // a real modal, not a div with a high z-index
  assert.match(ob, /role: "dialog", "aria-modal": "true"/, "the tour is not a modal dialog");
  assert.ok(ob.includes('setAttribute("inert"') || ob.includes('"inert", ""'), "the page behind is not inert");
  // every class it paints is namespaced, or app.css leaks in (.card is a feed card: column, min-width 250px)
  for (const bad of ["card", "pill", "row", "ib", "top", "code", "dock"]) {
    assert.ok(!new RegExp("\\n\\.plob \\.(" + bad + ")[{ .:]").test(ob), `.plob .${bad} still collides with app.css`);
  }
  // lazily imported with the cache key, and in the service worker's list
  assert.match(app, /await import\(vq\("\.\/onboarding\.js"\)\)/, "app.js does not import the tour lazily with a cache key");
  assert.ok(SHELL.includes("onboarding.js"), "onboarding.js is not in the app shell");
  // and it can never block sign-in
  assert.match(app, /catch \(_\) \{ return false \}/, "a failed tour import is not caught");
  // 7.28.0 — the film is v4: four panels on a scroll-snap track, layers at different depths. It does not advance
  // itself (the 7.14.0 film did, on a segment animation), so what has to hold is the swipe, the depth, and that
  // reduced motion stops the drift instead of the advance. The serif faces went with the old design and are no
  // longer in the shell, so a phone does not download 43 kB of type for a film that does not use it.
  const sh = read("pages/assets.js");
  assert.ok(!sh.includes("instrument-serif"), "the serif faces are still precached for a film that no longer sets them");
  assert.match(ob, /prefers-reduced-motion:reduce/, "the film has no reduced-motion rule");
  assert.match(ob, /const still = matchMedia\("\(prefers-reduced-motion: reduce\)"\)\.matches/, "reduced motion is not read");
  assert.match(ob, /scroll-snap-type:x mandatory/, "the panels do not snap: a swipe can rest between two of them");
  assert.match(ob, /translate:calc\(var\(--p\) \* var\(--z\) \* 1px\)/, "the layers share one depth, so there is no parallax");
  assert.match(ob, /\.plob \.ob-z,\.plob \.ob-tx\{translate:none;opacity:1\}/, "reduced motion still drifts the layers");
  assert.match(ob, /s\.toggleAttribute\("inert", k !== n\)/, "the panels that are off screen are still reachable");
  // 7.28.1 — the parallax is a rAF loop, not a style write per scroll event: `scroll` is delivered at the browser's
  // cadence (and is throttled during iOS momentum, which is what made the layers step), and the old code wrote all
  // four panels on every event. Three things make it cheap enough to run at the display's rate, and all three are
  // the sort of line a later edit removes without noticing.
  assert.match(ob, /raf = requestAnimationFrame\(frame\)/, "the parallax is not driven by rAF");
  assert.match(ob, /if \(!raf\) raf = requestAnimationFrame\(frame\)/, "every scroll event starts its own frame");
  assert.match(ob, /if \(Math\.abs\(x - seen\) > 0\.0008\)/, "the loop has no exit: it runs every frame for as long as the film is open");
  assert.match(ob, /if \(raf\) \{ cancelAnimationFrame\(raf\); raf = 0 \}/, "the loop is not cancelled when the film closes");
  assert.match(ob, /will-change:translate/, "the moving layers are not promoted, so each frame re-rasterises them");
  assert.match(ob, /@property --p\{syntax:'<number>'/, "--p is an untyped custom property again: a string re-parse per frame");
  // comments out first: the note explaining why the blur went is not the blur
  assert.ok(!/backdrop-filter/.test(ob.replace(/\/\*[\s\S]*?\*\//g, "")), "a moving backdrop-filter is back: it re-blurs the backdrop every frame and costs a mid-range phone the frame rate");
  assert.match(ob, /if \(lastP\[k\] === v\) return;/, "every panel is rewritten every frame, including the two screens away");
  // and the gate the patch itself did not carry: without it the welcome replays on every cold open, covers the
  // shop PC's own screen, and hijacks a share or login link that already knows where it is going.
  assert.match(ob, /export function maybe\(/, "the first-run gate is gone: the film now plays on every open");
  assert.match(ob, /location\.hash === "#shop" \|\| location\.hash === "#shoppc"/, "the film can cover the shop PC's screen");
  assert.match(ob, /shared=\|#share=\|#login=/, "the film hijacks a share or login link");
  assert.match(ob, /get\("pl_ob_done"\) && !forced/, "the film does not remember that it has been seen");
  // the hands-on part is the real app in demo mode, pointed at by coach.js, and it tells the truth about pairing
  const co = read("pages/coach.js");
  assert.match(ob, /\?demo&coach/, "the story does not hand off to the real-app walkthrough");
  assert.match(app, /import\(vq\("\.\/coach\.js"\)\)/, "app.js does not import the coach lazily with a cache key");
  assert.ok(SHELL.includes("coach.js"), "coach.js is not in the app shell");
  assert.ok(/window\.__demo && \/\[\?&\]coach/.test(app), "the coach can run outside demo mode");
  for (const sel of ['[data-act="add"]', '[data-act="runnew"]', "#runpill", "#feed"]) assert.ok(co.includes(sel), `coach no longer points at ${sel}`);
  // 6.1.4: the walk advances on a real outcome, not on a tap. The app publishes the counts; the coach
  // gates on them, and a gated step's Next stays dead until the thing actually happened.
  assert.match(app, /window\.__plState = \{/, "the app publishes no state for the walkthrough");
  assert.match(app, /new CustomEvent\("pl:state"/, "no state event for the walkthrough");
  assert.match(co, /gate: \(a, b\) => b\.jobs > a\.jobs/, "posting a print is not gated on a print being posted");
  assert.match(co, /go\.disabled = true/, "a gated step does not lock its Next button");
  assert.match(app, /"data-act": "sample"/, "no practice file, so posting cannot be done without one on the phone");
  assert.ok(read("pages/index.html").includes('data-act="runnew"') && read("pages/index.html").includes('data-p="shop"'), "a button the coach points at is gone from index.html");
  // the PC shows the code, the phone scans or types it: the first tour showed it the other way round
  assert.ok(!/This phone/.test(ob), "the tour shows a code on the phone again");
  assert.ok(/phone never shows a code/i.test(co), "the coach no longer says where the code lives");
  // concept B: four screens that show the app (post, carry, shop PC, sign-in); the walkthrough stays at five steps
  assert.ok((ob.match(/^  \{(\n| end: 1)/gm) || []).length === 4, "the story is no longer four screens");
  // 8.1.11 — coach.js holds two walks now: the demo's, unchanged, and the app tour's. Both stay bounded, and the
  // app tour is its own list rather than six more steps bolted onto the demo one — a step list that grows because
  // a second feature was appended to it is how a walkthrough becomes a slideshow nobody finishes.
  const demo = co.slice(co.indexOf("const DEMO = ["), co.indexOf("const APP = ["));
  const appSteps = co.slice(co.indexOf("const APP = ["), co.indexOf("export function start("));
  const steps = src => (src.match(/^  \{ (sel|do|end)/gm) || []).length;
  assert.ok(steps(demo) > 0 && steps(demo) <= 6, "the demo walkthrough grew past six steps");
  assert.ok(steps(appSteps) > 0 && steps(appSteps) <= 10, "the app tour grew past ten steps");
  // the app tour is read-only: it may switch a tab, never post, carry or pay
  assert.ok(!/\bdo:/.test(appSteps) && !/gate:/.test(appSteps), "a step of the app tour creates something real");
  assert.match(co, /export const appTour = /, "the app tour is not exported for app.js to start");
  assert.match(co, /if \(o\.mark\) \{ localStorage\.setItem\(o\.mark, "1"\)/, "finishing the app tour would mark the welcome film as seen");
  // and it is reachable from Profile and once after the film, not only on the first day
  assert.match(app, /"data-act": "guide"/, "Profile has no row that starts the app tour");
  assert.match(app, /if \(a === "guide"\) return guide\(\)/, "the Profile row is not wired to the app tour");
  assert.match(app, /if \(!localStorage\.getItem\("pl_ob_done"\) \|\| localStorage\.getItem\("pl_tour_done"\)\) return;/, "the app tour does not wait for the welcome film, or has no once-only flag");
  assert.match(app, /m\.appTour\(\{ onDone: \(\) => setPage\("chat"\) \}\)/, "the app tour does not hand back to the feed");
  // retakeable from Profile, not only on the first day
  assert.match(app, /"data-act": "tour"/, "Profile has no row that reruns the tour");
  assert.match(app, /if \(a === "tour"\) return tour\(true, true\)/, "the Profile row is not wired to a forced tour");
});

test("the tab lens is a ball on a spring, one page owner, and cheap where it must be", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const app = read("pages/app.js"), css = read("pages/glass.css"), js = read("pages/glass.js"), base = read("pages/app.css");
  // 6.0: position and velocity are integrated, not transitioned. A CSS transition restarts from wherever it is
  // on every retarget and takes the same time for one tab as for four — that is the cut this replaced.
  assert.match(app, /const K = 210, C = 22, SHOVE = 6, MAXV = 2000/, "the spring constants are gone");
  assert.match(app, /vel \+= Math\.max\(-MAXV, Math\.min\(MAXV, d \* SHOVE\)\)/, "a new target no longer gives the pill a shove");
  assert.match(app, /const a = K \* \(target - pos\) - C \* vel/, "the integrator is gone");
  assert.match(app, /if \(pos < 0\) \{ pos = 0; if \(vel < 0\) vel = 0 \}/, "the pill can leave the bar and clip again");
  assert.match(app, /lens\.to\(lens\.slot\(i\), false\)/, "a release adds a second shove on top of the finger's momentum");
  assert.match(app, /matchMedia\("\(prefers-reduced-motion: reduce\)"\)\.matches/, "reduced motion is ignored by the spring");
  assert.ok(!/transition:translate/.test(css + base), "a CSS transition still owns the pill's translate");
  assert.match(base + css, /will-change:translate/, "the pill is not kept on the compositor");
  // the newest tap owns the page, and no await may outlive it
  assert.match(app, /const my = \+\+pageSeq/, "setPage has no sequence number");
  assert.match(app, /\/\/ the tab marks itself[\s\S]{0,600}?markNav\(p\);/, "the tab is not marked before the first await");
  const guards = (app.match(/my !== pageSeq\) return/g) || []).length;
  assert.ok(guards >= 5, `only ${guards} awaits are guarded against a newer tap`);
  // the lens has its own optics and keeps them while it moves
  // 7.32.0 — the puck is the only `pl-lens` pane, so its optics moved from a `.pl-glass.pl-lens` rule into the puck's
  // own rule, and the numbers were retuned (a wider, softer lip and a quieter fringe). The pins follow the shape.
  assert.match(js, /const LENS = \{ thickness: 28, bevel: 18/, "the lens has no optics of its own");
  assert.match(js, /el\.__plVar = el\.matches\("\.navpill \.ind"\) \? "lens" : ""/, "the lens is not painted with the lens variant");
  // 8.1.9 — the puck carries its own optics again. The 8.1.8 attempt (a ::after layer whose opacity faded) made
  // the release worse and is reverted; this pins the shape back to what it was.
  assert.match(css, /html\.lg-svg \.navpill \.ind\.pl-glass\.pl-glass\{[^}]*backdrop-filter:[^}]*var\(--pl-f\)/, "the puck has no optics of its own");
  // it rides over the tabs while it moves — a backdrop-filter can only bend what is painted beneath it — and drops
  // back under at rest so the active label stays crisp. Pointer events stay with the tabs either way.
  assert.match(app, /const moving = on => bar\.classList\.toggle\("moving", on\)/, "the puck never says it is in flight");
  assert.match(app, /const run = \(\) => \{ moving\(true\);/, "the glide does not lift the puck over the tabs");
  assert.match(app, /pos = target; vel = 0; write\(\); raf = 0; moving\(false\); return/, "the puck never settles back under the tabs");
  assert.match(css, /html\.lg-svg \.navpill\.drag \.ind\.pl-glass,html\.lg-svg \.navpill\.moving \.ind\.pl-glass\{z-index:2;pointer-events:none\}/, "the puck does not ride over the tabs");
  // and the lite tier still wins for the puck: its own rule carries a doubled class, so the override needs six
  assert.match(css, /html\.lg-lite\.lg-svg \.navpill \.ind\.pl-glass\.pl-glass\{/, "a lite phone pays for the puck's blur again");
  // and the cheap tier that is left (the scroll tier was removed in 5.29: it read as a render glitch)
  assert.match(js, /classList\.toggle\("lg-lite", lite\)/, "a lite phone is not marked");
  assert.match(js, /const LIST = lite \? SEL\.filter/, "a lite phone still pays for the header buttons");
});

test("the glass stays on while the page moves, and the pops do not bounce", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const css = read("pages/glass.css"), js = read("pages/glass.js");
  // 5.28 switched every pane's filter off while a scroller moved. It looked like a render glitch: the dock went
  // flat under the thumb and popped back when the finger stopped. The tier is gone and must not come back.
  assert.ok(!/lg-scroll/.test(css), "the scroll tier is back in the stylesheet");
  assert.ok(!/lg-scroll/.test(js), "the engine is switching the glass off on scroll again");
  assert.ok(!/addEventListener\("scroll", onScroll/.test(js), "the engine still watches for scroll");
  // an overlay arrives on a plain decelerating curve: no overshoot in the bezier, no bounce in the keyframes
  assert.match(css, /--pop:cubic-bezier\(\.2,\.8,\.2,1\)/, "the pop curve is not the plain ease-out");
  const pop = css.slice(css.indexOf("@keyframes lgpop{"), css.indexOf("@keyframes lgsheetpop{"));
  assert.equal((pop.match(/%\{/g) || []).length, 0, "the pop has mid-keyframes again");
  assert.ok(!/cartbar\{animation:lgfloat [^}]*--spring/.test(css), "the cart bar still springs in");
});

test("the xerox bill is the machine's bill, your own print included", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const app = read("pages/app.js"), core = read("pages/core.js");
  // cost() is what classmates owe you, so a run of only your own prints summed to zero and the sheet refused
  assert.match(app, /const sum = J\.reduce\(\(a, j\) => a \+ billed\(j\), 0\)/, "the xerox sheet still bills cost()");
  assert.match(app, /At the machine/, "the xerox sheet does not itemise the run");
  assert.match(app, /Rs \$\{billed\(j\)\} at the xerox, nothing to collect/, "the run page hides what your own print costs");
  // the runner is shown their lines and charged nothing
  assert.match(core, /if \(u === j\.runner\) return \{ ls, total: 0, xerox: true \}/, "the runner's bill is empty again");
  assert.match(app, /if \(j\.runner === me\.id\) return toast\(/, "checkout still opens on a job you carry");
});

test("paper size is a chip on the page count, and A3 is priced by the server", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const app = read("pages/app.js"), core = read("pages/core.js"), jobs = read("src/jobs.js"),
    worker = read("src/worker.js"), css = read("pages/app.css");
  // 7.26.0 — the card moved to pages/feed.js. A rule about the card is pinned against the file that holds it now.
  const feed = read("pages/feed.js");
  // the control hangs off the page count instead of taking a row: the add sheet is the tallest thing in the app
  assert.match(app, /function paperV\(d\)/, "there is no paper dropdown");
  assert.match(app, /d\.file \? paperV\(d\) : null/, "the chip is not on the page-count line");
  assert.match(app, /"data-act": "paperset", "data-v": v/, "the menu has no options");
  assert.match(css, /\.papermenu\{position:absolute/, "the menu would push the sheet down instead of opening over it");
  assert.match(feed, /\$\{j\.size === "A3" \? " \\u00b7 A3" : ""\}/, "the card never says a print is A3");
  // A3 is a price, not a label: the rule lives in core.js, which the worker imports, and the cap SQL repeats it
  assert.match(core, /return j\.size === "A3" \? r \* 2 : r;/, "A3 is not priced");
  assert.match(jobs, /size = o\.size === "A3" \? "A3" : null/, "the job writer drops the size");
  assert.match(read("src/schema.js"), /size:\s*"ALTER TABLE jobs ADD COLUMN size TEXT"/, "the column is not added lazily");
  assert.match(readFileSync(new URL("../src/lib/price-sql.js", import.meta.url), "utf8"), /\(CASE \$\{t\}\.size WHEN 'A3' THEN 2 ELSE 1 END\)/, "the Rs 200 cap SQL does not price A3");
  assert.match(srv(), /const size = meta\.size === "A3" \? "A3" : null/, "a posted print cannot carry a size");
});

test("tools: zips are made, and marks land on the page the reader sees", () => {
  const t = readFileSync(new URL("../pages/tools.js", import.meta.url), "utf8");
  // jszip() resolves to the JSZip class: calling .file() on it threw, so Split and PDF -> JPG never worked
  assert.ok(!/=\s*await jszip\(\)/.test(t), "a zip is taken from jszip() without new");
  // stamped text and boxes go through view(), or a page with /Rotate gets them on its side
  for (const id of ["numbers", "mark", "edit"]) {
    const run = t.slice(t.indexOf(`id: "${id}"`), t.indexOf("\n  { id:", t.indexOf(`id: "${id}"`) + 1));
    assert.match(run, /view\(L, p\)/, `${id} draws on the raw page, not the turned one`);
  }
  assert.match(t.slice(t.indexOf("async function blackoutPdf")), /view\(L, p\)/, "Black out ignores /Rotate");
});

test("wallpaper: every preset ships, paints before the app, and stays on the phone", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const app = read("pages/app.js"), html = read("pages/index.html") + read("pages/boot.js"), css = read("pages/app.css"), hd = read("pages/_headers");
  const ids = [...app.match(/const WALLS = \[([\s\S]*?)\n\];/)[1].matchAll(/\["(\w+)", "/g)].map(m => m[1]);
  assert.ok(ids.length >= 4, "fewer than four presets");
  for (const id of ids) for (const f of [id + ".jpg", id + "-t.jpg"])
    assert.ok(existsSync(new URL("../pages/wall/" + f, import.meta.url)), `pages/wall/${f} is missing`);
  // every preset the carousel shows has to exist, and every preset that ships has to be in a section
  const sect = [...app.match(/const WSECT = \[([\s\S]*?)\n\];/)[1].matchAll(/\["(\w+)", \[([^\]]*)\]\]/g)]
    .map(m => ({ title: m[1], ids: (m[2].match(/"(\w+)"/g) || []).map(s => s.slice(1, -1)) }));
  assert.ok(sect.length >= 4, "the carousel lost its sections");
  assert.deepEqual(sect.flatMap(s => s.ids).filter(id => !ids.includes(id)), [], "the carousel shows a preset that does not ship");
  assert.deepEqual(ids.filter(id => !sect.some(s => s.ids.includes(id))), [], "a preset ships but no section shows it");
  // set in the head script, like the theme, so a reload never flashes the plain page first
  assert.match(html, /localStorage\.getItem\("pl-wall"\)/, "the wallpaper is not applied before first paint");
  assert.match(html, /\/\^\\w\+\$\/\.test\(w\)/, "the stored preset name reaches CSS unchecked");
  assert.match(html, /indexOf\("u:"\)===0/, "a saved photo is not found by its id on first paint");
  // the person's own photos are data: URLs kept in localStorage: never uploaded, and allowed by the CSP
  assert.match(app, /const WOWN = "pl-wall-own"/);
  assert.match(app, /localStorage\.setItem\(WOWN, JSON\.stringify\(list\)\)/);
  assert.ok(!/WOWN[^\n]*api\(/.test(app), "an own wallpaper is sent to the server");
  // 6.2.4 — a list of them now, so one can go without the others, and a deleted one cannot leave a gap on the wall
  assert.match(app, /function delOwnWall\(id\)/, "there is no way to delete a photo");
  assert.match(app, /list\.filter\(x => x\.id !== id\)/, "deleting does not filter the one photo out");
  assert.match(app, /if \(ls\("pl-wall"\) === "u:" \+ id\) setWall\(""\)/, "deleting the active photo leaves it on the wall");
  assert.match(app, /list\.length >= WMAX/, "the photo list has no cap");
  assert.match(hd, /img-src[^;]*data:/, "the CSP blocks the data: URL of an own wallpaper");
  assert.match(css, /html\.wall #app\[data-page=chat\]\{[^}]*var\(--wall\)/);
});

test("the print is in the chat before the server has the file", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const app = read("pages/app.js"), css = read("pages/app.css"), net = read("pages/net.js");
  const i = app.indexOf('if (a === "send") {');
  assert.ok(i > 0, "the send action is gone");
  const send = app.slice(i, i + 3200);
  // 6.4.0 — the block is drawn on the tap, and the sheet is gone by then. The upload used to run first and the
  // card appeared only after the reply, so the one thing the person wanted to see arrived last.
  assert.match(send, /const u = upStart\(mine\);\s*\n\s*draft = null; close\(\);/, "the block is not in the chat on the tap");
  assert.ok(send.indexOf("upStart(mine)") < send.indexOf("await sendFile("), "the upload starts before the block is drawn");
  // half there, the upload's own bytes across its top edge, and the bar goes the moment the row lands
  assert.match(css, /\.line1\.up\{opacity:\.5/, "the pending block is not half opacity");
  assert.match(css, /\.line1\.up\.updone\{opacity:1/, "the block never becomes solid");
  assert.match(css, /\.upbar\{[^}]*top:0/, "the progress bar is not at the top of the block");
  assert.match(app, /u\.done \? null : h\("div", \{ class: "upbar"/, "the bar survives the moment the row lands");
  // the number on the bar is bytes that left the phone: fetch cannot report those, an XHR can.
  // 6.16.2 — the XHR lives in pages/net.js now; app.js asks for an upload with progress.
  assert.match(net, /x\.upload\.onprogress/, "there is no upload progress to draw");
  assert.match(app, /net\.upload\("\/api\/jobs", body, onp, onwait\)/, "the send action no longer uploads with progress");
  // 7.7.0 — retired by one comparison, because the reply now carries the row: the block becomes the card on the
  // reply. The clock is the only fallback, for a worker that does not send the row.
  assert.match(app, /jobs\.some\(j => j\.id === u\.real\) \|\| Date\.now\(\) - \(u\.doneAt \|\| 0\) > 10000/, "a settled block is never retired");
  assert.match(app, /absorb\(d\.job\)/, "the row the reply carried is dropped on the floor");
  // it is not a print yet: nothing that acts on a print, and no state push, may see it
  assert.match(app, /const ups = new Map\(\)/, "the pending block has no home of its own");
  // a *pending* block is never a row; a row the server confirmed is (7.7.0 — absorb()), and that is the difference
  const start = app.slice(app.indexOf("function upStart"), app.indexOf("function upStart") + 700);
  assert.ok(!/jobs\.(push|unshift|splice)/.test(start), "the pending block is pushed into jobs");
  // and a refusal gives the sheet, and the file, back
  assert.match(send, /upFail\(u\)/, "a refusal leaves the block in the feed");
  assert.match(send, /if \(draft === null\) \{ draft = mine; mine\.busy = false; addSheet\(\) \}/, "a refusal loses the upload");
});

test("the wallpaper is behind the cards, and the chrome is not", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const css = read("pages/app.css");
  // 6.4.0 — the photo used to show only in the gaps between cards, so a wallpaper behind the class chat read as
  // a photo behind a stack of opaque boxes. The cards are sheets over it now, and the chrome stays solid.
  assert.match(css, /html\.wall:not\(\.lg\) #app\[data-page=chat\] \.card\{/, "the wallpaper stops at the edge of a card again");
  assert.match(css, /html\.wall \.top\{background:var\(--bg\)/, "the header went see-through over the photo");
  // glass.css owns its own surfaces: the two must not both paint the same background
  assert.ok(!/html\.wall #app\[data-page=chat\] \.card\{/.test(css), "the rule is not held back from glass mode");
  // a dark card at the light share over a bright photo is a washed mid-grey with white text on it
  assert.match(css, /:root\[data-theme="dark"\]\{--wall-card:90%\}/, "dark mode keeps the light share over a bright wallpaper");
});

test("the run hero leads with the xerox bill, and the slide fills under the finger", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const app = read("pages/app.js"), css = read("pages/app.css");
  const i = app.indexOf("function runV()"), run = app.slice(i, i + 4000);
  assert.ok(i > 0, "runV is gone");
  // 6.5.0 — the hero used to lead with "To collect", which could read Rs 0 while the machine still wanted Rs 50.
  // The bill comes first now, and the net collect sits beside it in the space the job count used to take.
  assert.match(run, /h\("span", null, "Xerox bill"\), h\("b", null, "Rs " \+ xb\)/, "the hero does not lead with the machine's bill");
  assert.match(run, /h\("span", null, "To collect"\), h\("b", null, "Rs " \+ sum\)/, "the net to collect is gone");
  assert.match(run, /of the bill is your own copies/, "the caption does not say what of the bill is your own");
  // the label is centred on the bar: it used to be pushed 40px right to clear the knob
  assert.match(css, /\.slt\{position:absolute;inset:0;display:grid;place-items:center/, "the label is not centred on the bar");
  assert.ok(!/\.slt\{[^}]*padding-left/.test(css), "the label is still pushed off centre by the knob");
  // a thick chevron, not the → glyph that sat off-centre in its own circle
  assert.match(app, /"stroke-width": 3\.2/, "the arrow is not the thick chevron");
  assert.match(app, /h\("path", \{ d: "M9 5\.5l6\.5 6\.5L9 18\.5" \}\)/, "the chevron path is gone");
  // --p is the drag as a number, and it must be inherited or the fill and the clipped label read the initial 0
  assert.match(css, /@property --p\{syntax:"<number>";inherits:true/, "--p is not inherited by the fill and the label");
  assert.match(css, /\.sfill\{[^}]*width:calc\(var\(--p\) \* 100%\)/, "the fill is not driven by the drag");
  assert.match(css, /\.slt-on\{[^}]*clip-path:inset\(0 calc\(\(1 - var\(--p\)\) \* 100%\)/, "the label does not turn over under the fill");
  assert.match(app, /sd\.sl\.style\.setProperty\("--p"/, "the drag never writes the fill");
});

test("the ledger is one row per person, and both sides add up", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  // 6.16.5 — the arithmetic and the two views moved to pages/ledger.js; the page and the taps stayed in app.js
  const app = read("pages/app.js"), led = read("pages/ledger.js");
  assert.match(led, /export function totals\(jobs, meId\)/, "there is no ledger");
  // a khatabook: the row is the person, not the print — three prints from one classmate are one debt
  assert.match(led, /const e = m\.get\(u\) \|\| \{ u, total: 0, jobs: \[\] \}/, "the ledger keys rows by print, not by person");
  // 8.1.8 — a claim is not a settlement. The payer's word parks the row in its own bucket until the runner
  // confirms it arrived; only `pays[u].r` is money that has moved.
  assert.match(led, /if \(u === meId\) continue;/, "the ledger stopped skipping the runner's own row");
  assert.match(led, /if \(!p\) add\(done \? coll : soonC, u, j, amt\);\s*\n\s*else if \(!p\.r\) add\(claimC, u, j, amt\);/, "a payer's claim settles the row without the runner confirming it");
  assert.match(led, /else if \(!p\.r\) add\(claimP, j\.runner, j, amt\);/, "the payer's own claim is not held open");
  // money that has not moved yet is out of the total and said underneath, not folded in
  assert.match(led, /add\(done \? coll : soonC, u, j, amt\)/, "a print still in a run is counted as collectable");
  assert.match(led, /add\(done \? pay : soonP, j\.runner, j, amt\)/, "a print still in a run is counted as owed");
  // the deep view bills the side that owes: passing the other person's id read Rs 0 on every line
  assert.match(led, /const who = name\(u\), money = n => "Rs " \+ n, side = on \? u : meId/, "the detail bills the wrong side");
  assert.match(led, /\.\.\.e\.jobs\.map\(\(\{ j, amt \}\)/, "the detail re-derives an amount the ledger already worked out");
  // reached from Profile, like Appearance, and drawn on the page it belongs to
  assert.match(app, /"data-act": "ledger"/, "there is no door to the ledger");
  assert.match(app, /if \(p === "ledger"\) renderLedger\(\);/, "the page never renders");
  assert.match(app, /if \(curPage === "ledger"\) renderLedger\(\);/, "the book goes stale while it is open");
});

test("a full-screen panel is frosted, not see-through", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const css = read("pages/glass.css");
  // 6.5.0 — 74% over a live feed put the feed's text under the run: two screens, one confused. The page behind
  // goes out of focus and the fill carries more of the page colour.
  assert.match(css, /html\.lg \.panel\{background:color-mix\(in srgb,var\(--bg\) 88%,transparent\)\}/, "the panel fill is see-through again");
  assert.match(css, /html\.lg #app:has\(\.panel\.on\)>#feed[^{]*\{filter:blur\(16px\)/, "the page behind a panel is not out of focus");
  // and it is still not a full-screen backdrop-filter: that is the cost 5.9.6 removed
  assert.ok(!/html\.lg \.panel\{[^}]*backdrop-filter/.test(css), "a full-screen backdrop-filter is back on the panel");
});

test("the bottom of the screen is the photo's, and the bars keep their own layout", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const css = read("pages/app.css"), glass = read("pages/glass.css");
  // 6.5.1 — the dock and the tab bar were the last slabs of page colour between the wallpaper and the edge.
  assert.match(css, /html\.wall \.dock,html\.wall \.nav\{background:none/, "the dock is still a slab over the photo");
  // the fade is a LAYER of the wallpaper background, sized from the bottom of the screen: an overlay has to be
  // stacked above the bars, and stacking is what broke Liquid Glass in 6.5.2.
  assert.match(css, /html\.wall #app\[data-page=chat\]\{[\s\S]{0,600}?linear-gradient\(to top,[\s\S]{0,300}?\) bottom\/100% calc\(var\(--navh\) \+ 104px\) no-repeat/, "the bottom fade is not a background layer");
  assert.ok(!/html\.wall[^{}]*#app\[data-page=chat\]::after/.test(css), "the fade is an overlay again");
  // and nothing in the wallpaper rules may position a bar: glass.css owns .dock (absolute, bottom: var(--navh))
  for (const rule of css.match(/html\.wall[^{]*\{[^}]*\}/g) || []) {
    const cut = rule.indexOf("{"), sel = rule.slice(0, cut), body = rule.slice(cut).replace(/\/\*[\s\S]*?\*\//g, "");
    if (!/\.(dock|nav)\b/.test(sel)) continue;
    assert.ok(!/position:|z-index:/.test(body), `a wallpaper rule positions a bar again: ${sel.trim()}`);
  }
  assert.match(glass, /html\.lg \.dock\{position:absolute;left:0;right:0;bottom:var\(--navh\)/, "glass no longer owns the dock's position");
  // the header keeps its own fill: it is the one bar the photo does not run under
  assert.match(css, /html\.wall \.top\{background:var\(--bg\)/, "the header lost its fill");
});

test("a stale shell cannot leave the ledger blank", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const app = read("pages/app.js");
  // 6.5.2 — app.js and app.css are network-first but a navigation is not: the shell gets 2.5 s of network and
  // then the cached index.html. A slow first load after a deploy therefore hands the new code an old page, and a
  // page whose section is missing must be created, not skipped — setPage has already switched the app to it.
  assert.match(app, /const ledgerHost = \(\) => \{/, "the ledger assumes its section is in the shell");
  assert.match(app, /document\.createElement\("section"\); el\.id = "pgledger"/, "the page is not created when the shell is old");
  assert.match(app, /const renderLedger = \(\) => mountAll\(ledgerHost\(\), led\.view\(jobs, me\.id\)\);/, "renderLedger still bails when the host is missing");
  assert.match(app, /to === "ledger" \? ledgerHost\(\)/, "the page slide still looks for a host that may not exist");
});

test("a debt cannot be hidden, and the price is never the client's", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in", prof);
  const { id } = await postJob(api, a, { pages: 4 });
  const b = await signup(api, "b@student.sfit.ac.in", { ...prof, name: "Riya", upi: "riya@okbank" });
  // Riya carries it and prints it, so Aarav owes her
  await req(api, api.ctx, `/api/jobs/${id}/take`, { method: "POST", token: b, body: {} });
  await req(api, api.ctx, `/api/jobs/${id}/printed`, { method: "POST", token: b, body: {} });
  // one copy, no +1s: the owner's share is the frozen price of one copy (pp), and that is the whole bill
  const share = api.db.prepare("SELECT pp FROM jobs WHERE id=?").get(id).pp;

  // 6.6.0 — "delete for me" is a window, not a ledger: the one who owes cannot file the print away
  const hidden = await json(await req(api, api.ctx, "/api/hide", { method: "POST", token: a, body: { id } }));
  assert.equal(hidden.status, 409, "a print you still owe on left your window");
  assert.match(hidden.error, /still owe/, "the refusal does not say why");
  // the runner who carried it is not a payer, so she can file it away like any other finished print
  const byRunner = await json(await req(api, api.ctx, "/api/hide", { method: "POST", token: b, body: { id } }));
  assert.equal(byRunner.status, 200, "the runner cannot hide a print she carried");

  // and the amount is the server's: a client that sends its own is ignored
  const paid = await json(await req(api, api.ctx, `/api/jobs/${id}/paid`, { method: "POST", token: a, body: { mode: "upi", amt: 1, a: 1 } }));
  assert.equal(paid.status, 200, "the payment did not land");
  const row = api.db.prepare("SELECT pays FROM jobs WHERE id=?").get(id);
  assert.equal(JSON.parse(row.pays)["a-id"].a, share, "a client-supplied amount reached the record");

  // settled: now the same hide is allowed
  const after = await json(await req(api, api.ctx, "/api/hide", { method: "POST", token: a, body: { id } }));
  assert.equal(after.status, 200, "a settled print cannot be filed away");
});

test("the ledger pays the person, for the amount the server priced", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const app = read("pages/app.js"), led = read("pages/ledger.js");
  const i = led.indexOf("function person("), fn = led.slice(i, i + 4200);
  assert.ok(i > 0, "led.person is gone");
  // two buttons on the to-pay side: the way out, and the way to actually pay it
  assert.match(fn, /h\("div", \{ class: "two", style: "margin-top:14px" \}/, "the pay row is not a pair");
  assert.match(fn, /"data-act": "close" \}, "Done"\)/, "the way out is gone");
  // the link is the standard UPI intent, the payee is the one the server already sends on a printed print (j.upi),
  // and the amount is the total of the rows above it
  assert.match(fn, /const upi = on \? "" : \(e\.jobs\.map\(x => x\.j\.upi\)\.find\(Boolean\) \|\| ""\)/, "the pay link does not use the server's upi id");
  assert.match(fn, /upiLink\(\{ upi, who, b: \{ total: e\.total \}, amtx: String\(e\.total\)/, "the pay link does not carry the debt");
  // the scheme is bound in app.js, where the sheet already knows it
  assert.match(app, /upi: p => upiUrl\(p, UPI_INTENT\)/, "the pay link is not a UPI intent");
  // no upi id means no link: an intent with an empty payee opens an app on a broken screen
  assert.match(fn, /"No UPI ID to pay"/, "an empty payee is still offered");
  // 8.1.8 — the collect side has two states now: a row still owed has one way out, a claim has the one tap that
  // settles it. Neither of them can pay anybody.
  assert.match(fn, /h\("button", \{ class: "big", onclick: \(\) => receive\(u, e\.jobs\) \}, "Yes, received"\)/, "the runner cannot confirm a payment");
  assert.match(fn, /"data-act": "close" \}, "Not yet"\)/, "a claim cannot be left alone");
  assert.ok(!/upiLink/.test(fn.slice(fn.indexOf("on\n        ? ("), fn.indexOf("on\n        ? (") + 400)), "the collect side grew a pay link");
});

test("Lite and Liquid Glass cannot both be on", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const app = read("pages/app.js"), boot = read("pages/boot.js"), glass = read("pages/glass.js");
  // one switch at a time, from either side: whichever is turned on stands the other down
  assert.match(app, /function setLite\(v\) \{\s*if \(v && glassOn\(\)\) glassSet\(false\)/,
    "turning Lite on does not stand glass down");
  assert.match(app, /function glassSet\(v\) \{\s*if \(v && liteOn\(\)\) setLite\(false\)/,
    "turning glass on does not stand Lite down");
  // and the tie is resolved before anything is painted, or the first frame wears both classes
  assert.match(boot, /var LI=localStorage\.getItem\("pl-lite"\)==="1",G=localStorage\.getItem\("pl-lg"\)==="1"&&!LI/,
    "the first-paint script does not resolve glass against Lite");
  assert.match(boot, /if\(LI\)\{localStorage\.removeItem\("pl-lg"\)/, "Lite does not clear the glass key at boot");
  // the engine is the second lock, not the only one
  assert.match(glass, /classList\.contains\("lite"\)\) return Promise\.resolve\(false\)/,
    "the glass engine starts on a Lite phone");
});

test("Lite takes the per-frame work out, and keeps the feedback", () => {
  const css = readFileSync(new URL("../pages/app.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const app = readFileSync(new URL("../pages/app.js", import.meta.url), "utf8");
  // the one thing a weak GPU cannot afford while the feed scrolls
  assert.match(css, /html\.lite \*,html\.lite \*::before,html\.lite \*::after\{[^}]*backdrop-filter:none!important/,
    "Lite still paints a backdrop blur");
  assert.match(css, /html\.lite \*,html\.lite \*::before,html\.lite \*::after\{[^}]*transition-duration:\.01ms!important/,
    "Lite still animates its transitions");
  // a 76% card with no blur behind it is a photo in the words
  assert.match(css, /html\.lite\{--wall-card:100%\}/, "Lite leaves the wallpaper card fill translucent");
  // feedback survives: something still fades in, and the skeleton still breathes
  assert.match(css, /html\.lite \.in,html\.lite #sheet\[open\][^{]*\{animation:litefade/,
    "nothing fades in under Lite, so an arrival looks like a jump");
  assert.match(css, /html\.lite \.skel\{animation:liteshade/, "the skeleton freezes under Lite");
  // the lens is a spring that runs a frame loop: under Lite it must land, not travel
  assert.match(app, /const still = \(\) => liteOn\(\) \|\| matchMedia\("\(prefers-reduced-motion: reduce\)"\)\.matches;/,
    "the tab lens still runs its spring under Lite");
});

test("High refresh rate is measured before it is offered, and shrinks the real cost", () => {
  const css = readFileSync(new URL("../pages/app.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const app = readFileSync(new URL("../pages/app.js", import.meta.url), "utf8");
  // measured, not assumed: a 60 Hz screen has no extra frames to give and the switch says so
  assert.match(app, /const HZ = \[60, 90, 120, 144\];/, "the panel rates are not enumerated");
  // 6.7.2 — the measurement decides whether the card exists at all. A switch that cannot be turned on is not a
  // setting, so a 60 Hz screen gets no card rather than a greyed one with an apology under it.
  // 7.33.1 — the test is the best reading this phone has ever given, not the one sample taken just now: an adaptive
  // panel idles at 60 Hz, so a quiet moment used to hide a switch the screen could use.
  assert.match(app, /const hrReady = \(\) => bestHz\(\) >= 90;/, "the screen's ceiling is not the test for the card");
  assert.match(app, /const bestHz = \(\) => Math\.max\(panelHz, hzStore\(\)\)/, "the remembered reading is not consulted");
  // 7.35.0 — the card is drawn whatever the reading says. 6.7.2 hid it under 90 Hz, and since the reading itself is
  // unreliable (an adaptive panel idles at 60) the setting used to vanish for days at a time.
  assert.match(app, /h\("div", \{ class: "pcard", id: "hrcard" \}, h\("h3", null, "High refresh rate"\)/, "the card is gated on the reading again");
  assert.match(app, /if \(a === "hr"\) return setHr\(/, "the switch is gated on the reading again");
  assert.doesNotMatch(app, /disabled: !!panelHz && panelHz < 90/, "a dead switch is drawn on a slow screen again");
  // 7.35.0 — and it acts on every screen: the mode only makes frames cheaper, which a 60 Hz phone benefits from too
  assert.match(app, /if \(a === "hr"\) return setHr\(t\.getAttribute\("aria-checked"\) !== "true"\)/, "the switch does not act");
  // and a refusal is never a single busy sample
  assert.match(app, /measureHz\(true\)/, "a low reading is not sampled again before the card is refused");
  assert.match(app, /panelHz = again \? Math\.max\(panelHz \|\| 0, hz\) : hz/, "a re-sample can lower the reading");
  // the two line items that actually cost a frame
  assert.match(css, /html\.hr \.top,html\.hr \.nav,html\.hr \.dock\{[^}]*blur\(6px\)/, "the chrome blur is not reduced");
  assert.match(css, /html\.hr\.wall:not\(\.lg\) #app\[data-page=chat\] \.card\{[^}]*backdrop-filter:none/,
    "a wallpapered feed still blurs behind every card");
  assert.match(css, /html\.hr #feed>\.line1,html\.hr \.card,html\.hr \.ledrow,html\.hr \.pcard\{contain:content\}/,
    "repaint scope is not contained per row");
  // and it gives the budget back on its own
  assert.match(app, /navigator\.connection/, "Data Saver is not watched");
  assert.match(app, /navigator\.getBattery/, "the battery is not watched");
  assert.match(app, /b\.level <= \.15/, "the mode survives a nearly flat battery");
});

test("the first-paint script resolves Lite against glass before anything is drawn", () => {
  // the boot script is the only place the tie is settled before the first frame: a phone that boots with both
  // classes on wears the glass engine over a Lite page, which is the one combination the app forbids
  // 6.9.0 — it is boot.js now, not an inline block: script-src is 'self' and an inline script would be blocked
  const src = readFileSync(new URL("../pages/boot.js", import.meta.url), "utf8");
  const boot = src.match(/try\{var R=document\.documentElement[\s\S]*?catch\(_\)\{\}/)?.[0];
  assert.ok(boot, "the boot script is gone");
  const run = (keys, search) => {
    const store = new Map(Object.entries(keys));
    const cls = new Set(), head = [], doc = { documentElement: { classList: { add: c => cls.add(c) } }, createElement: () => ({ rel: "", href: "", setAttribute() { } }), head: { appendChild: n => head.push(n) } };
    new Function("document", "localStorage", "location", boot)(doc,
      { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
      { search: search || "" });
    return { cls: [...cls].sort(), store, head };
  };
  // Lite on, glass was on: Lite wins and the glass key is cleared, so a reload cannot bring it back
  const a = run({ "pl-lite": "1", "pl-lg": "1" });
  assert.deepEqual(a.cls, ["lite"], `both looks booted together: ${a.cls}`);
  assert.ok(!a.store.has("pl-lg"), "the glass key survived a Lite boot");
  assert.equal(a.head.length, 0, "glass.css was loaded on a Lite boot");
  // glass alone still works, and Lite alone still works
  assert.deepEqual(run({ "pl-lg": "1" }).cls, ["lg"], "glass no longer boots on its own");
  assert.deepEqual(run({ "pl-lite": "1" }).cls, ["lite"], "Lite no longer boots on its own");
  // the switches are addressable from a link, the way ?lg=1 already was
  assert.deepEqual(run({}, "?lite=1").cls, ["lite"], "?lite=1 does not turn Lite on");
  assert.deepEqual(run({ "pl-hr": "1" }).cls, ["hr"], "high refresh rate does not survive a reload");
  // and nothing at all is the default
  assert.deepEqual(run({}).cls, [], "a fresh phone boots wearing a look");
});

test("a tap lands on the row the list reads, not on the copy it was drawn from", () => {
  const todo = readFileSync(new URL("../pages/todo.js", import.meta.url), "utf8");
  // show() paints the cached copy first and then replaces every object in S.items with the server's. A row whose
  // data is identical keeps the handler it was drawn with — and that handler closes over the object that was just
  // thrown away, so Done mutated a row nothing on screen reads and the button looked dead. put() re-anchors first.
  const put = todo.slice(todo.indexOf("function put(it)"), todo.indexOf("function drop(id)"));
  assert.match(put, /const live = byId\(it\.id\);/, "put() does not look the live row up by id");
  assert.match(put, /if \(live && live !== it\) \{ Object\.assign\(live,/, "put() does not carry the change onto the live row");
  assert.match(put, /it = live/, "put() still writes the object the handler was holding");
  // and the signatures are cleared once the objects are replaced, so the next draw rewires every row.
  // 7.36.2 — the automations list is one of those rows and was left out of the pass, which is why this line
  // asserts the whole set and not the first three: the bug was a list that stopped at `fileList`.
  assert.match(todo, /const resig = \(\) => \[els\.taskList, els\.remList, els\.fileList, els\.ruleList\]/, "there is no signature reset, or it skips a list");
  assert.match(todo, /seed\(S\.items\); resig\(\); cache\(\);/, "load() replaces the objects without resetting the rows drawn from the old ones");
});

test("a tap is not silently undone by the next request", () => {
  const todo = readFileSync(new URL("../pages/todo.js", import.meta.url), "utf8");
  const put = todo.slice(todo.indexOf("function put(it)"), todo.indexOf("function drop(id)"));
  // a dropped connection is not a refusal: one retry before anything is rolled back
  assert.match(put, /e && e\.status \? Promise\.reject\(e\) : new Promise/, "a transport error is treated as a refusal");
  assert.match(put, /setTimeout\(r, 1200\)\)\.then\(send\)/, "there is no retry");
  // two taps in flight: the older one failing must not restore a snapshot that predates the newer one
  assert.match(put, /const cur = byId\(it\.id\); if \(cur && cur\.updated !== stamp\) return fail\(e\);/, "a stale failure rolls the row back over a newer change");
});

test("the reminder pills are big enough to hit", () => {
  const css = readFileSync(new URL("../pages/todo.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const pill = css.match(/#pgtodo \.pill\{([^}]*)\}/)?.[1] || "";
  const hit = css.match(/#pgtodo \.pill::after\{([^}]*)\}/)?.[1] || "";
  assert.match(pill, /height:(\d+)px/, "the pill has no height");
  const h = Number(pill.match(/height:(\d+)px/)[1]);
  const inset = hit.match(/inset:(-?\d+)px/) || [null, "0"];
  const target = h + Math.abs(Number(inset[1])) * 2;
  assert.ok(target >= 44, `the tap target is ${target}px, under the 44px a thumb needs`);
});

test("the Received button is a deep green outline, not a slab", () => {
  const css = readFileSync(new URL("../pages/app.css", import.meta.url), "utf8");
  assert.doesNotMatch(css, /\.act\.green\{background:var\(--done\);color:#fff\}/, "the solid green slab is back");
  assert.doesNotMatch(css, /\.big\.green\{background:var\(--done\);color:#fff\}/, "the solid green slab is back");
  const rule = css.match(/\.act\.green,\.big\.green\{([\s\S]*?)\}/)?.[1] || "";
  assert.match(rule, /var\(--grain\)/, "the fill has no grain");
  // 7.22.0 — the ring is an inset shadow, not a border: a border on a 44px pill made the primary action taller than
  // the ghost buttons beside it. Same hairline, same colour, no geometry change.
  assert.match(rule, /box-shadow:inset 0 0 0 1\.5px color-mix\(in srgb,var\(--done\)/, "the outline is not a green hairline");
  assert.doesNotMatch(rule, /border:\s*1\.5px/, "a border came back on the green button: it changes the pill's height");
  assert.match(rule, /linear-gradient\(color-mix\(in srgb,var\(--done\) 34%,transparent\)/, "the fill is not a translucent wash");
  assert.match(css, /:root\{--grain:url\("data:image\/svg\+xml,/, "the grain tile is gone");
});

test("the Notifications row says it is not set up instead of vanishing", () => {
  const app = readFileSync(new URL("../pages/app.js", import.meta.url), "utf8");
  assert.doesNotMatch(app, /if \(st === "off"\) return null/, "the row is hidden again when the server has no push keys");
  assert.match(app, /off: \["Not set up",/, "there is no copy for the unconfigured state");
});

test("the finish slide cannot be left half way", () => {
  const app = readFileSync(new URL("../pages/app.js", import.meta.url), "utf8");
  const ui = readFileSync(new URL("../pages/ui.js", import.meta.url), "utf8");
  // the knob's transform and the bar's --p are written straight onto the DOM: no vnode prop can put them back, so
  // every way out of a drag has to go through one reset
  assert.match(app, /const slideClear = \(\) => \{/, "there is no single reset for a drag");
  assert.match(app, /s\.k\.style\.transform = ""; s\.sl\.style\.setProperty\("--p", "0"\)/,
    "the reset does not put the knob and the fill back home");
  assert.match(app, /const syncRun = \(\) => \{\n  slideClear\(\);/, "a re-render keeps the drag it interrupted");
  assert.match(app, /document\.addEventListener\("lostpointercapture", e => \{ if \(sd && e\.target === sd\.k\) slideClear\(\) \}\)/,
    "a capture taken away without a pointerup still leaves the trail");
  assert.match(app, /if \(document\.hidden\) slideClear\(\)/, "a backgrounded app keeps the drag");
  assert.match(app, /window\.addEventListener\("blur", slideClear\)/, "a lost focus keeps the drag");
  // one pointer owns the drag: a second finger used to drive one whose pointerdown it had replaced
  assert.match(app, /const slideMine = e => !!sd && \(e\.pointerId === undefined \|\| e\.pointerId === sd\.pid\)/,
    "a second pointer can still drive the drag");
  assert.match(app, /sd = \{ x: e\.clientX, pid: e\.pointerId,/, "the drag does not remember the pointer that owns it");
  // and the general form of the same bug: style is compared against the DOM, not against the last vnode
  assert.match(ui, /if \(k === "style" \|\| prev\[k\] !== next\[k\]\) set\(el, k, next\[k\]\);/,
    "patch() trusts the last vnode's style over what is on the element");
});

test("a saved batch is not offered a Save button until the month lets go", () => {
  const app = readFileSync(new URL("../pages/app.js", import.meta.url), "utf8");
  const worker = srv();
  // the lock and "already saved" are both no-button states; the old row drew one and disabled it on the lock only
  assert.match(app, /const bLock = batchLock\(\), bSame = \(cf\.batch \?\? null\) === \(me\.batch \?\? null\);/,
    "the button does not know the batch is already saved");
  assert.match(app, /bLock \|\| bSame \? null : h\("button", \{ class: "big", style: "margin-top:10px", "data-act": "savebatch"/,
    "the Save button is drawn on a batch with nothing to save");
  // and the save itself has to carry the new lock, or the button lives on until the next GET
  assert.match(worker, /return J\(\{ me: meOut\(u\), needsBatch: !u\.batch, nameAt: \(u\.name_at \|\| 0\) \+ SELF_GAP, batchAt: \(u\.batch_at \|\| 0\) \+ SELF_GAP \}\);/,
    "PUT /api/profile does not report the lock it just started");
  assert.match(app, /profD = \{ \.\.\.\(profD \|\| \{\}\), batchAt: d\.batchAt \?\? \(Date\.now\(\) \+ SELF_GAP\)/,
    "the reply's lock is thrown away");
});

test("the repo root holds no captured tool output", () => {
  const root = new URL("..", import.meta.url).pathname;
  const junk = readdirSync(root).filter(n => /^(how|sed|grep|curl|jq|cat|ls|git)\b/.test(n));
  assert.deepEqual(junk, [], `a mistyped shell command left files behind: ${junk.join(", ")}`);
});

test("a chained 2-sided print never puts two documents on one sheet", () => {
  const shop = readFileSync(new URL("../pages/shop.js", import.meta.url), "utf8");
  // the rule itself is unit-tested in core.test.mjs; what this checks is that the PC actually asks for it
  assert.match(shop, /async function build\(fs, two\)/, "build() does not know whether the chain prints 2-sided");
  assert.match(shop, /const last = f === fs\[fs\.length - 1\] && c === f\.n - 1;/,
    "the chain does not know which run is the last one");
  assert.match(shop, /for \(let k = last \? 0 : padFor\(pages\.length, two\); k > 0; k--\)/,
    "an odd document is not closed out on a whole sheet");
  assert.match(shop, /out\.addPage\(\[width, height\]\)/, "the blank page does not take the document's own size");
  assert.match(shop, /build\(fs, duplex\)/, "Print all does not pass the setting to build()");
  // 2-sided is the dialog's setting, so the page needs a switch that says what the dialog is about to do
  assert.match(shop, /"data-pc": "duplex"/, "there is no 2-sided switch on the shop PC");
  assert.match(shop, /if \(a === "duplex"\) \{ duplex = !duplex; duplexTouched = true; return sync\(\) \}/,
    "the 2-sided switch does not do anything");
  assert.match(shop, /if \(!duplexTouched\) duplex = ok\.length \? ok\.every\(f => f\.two\) : true;/,
    "the switch does not follow what the documents asked for");
});

test("the feed card counts in words, and its action row is two groups", () => {
  const app = readFileSync(new URL("../pages/app.js", import.meta.url), "utf8");
  // 7.26.0 — the card, its chips and its action row moved to pages/feed.js; the rules are pinned where the code is.
  const feed = readFileSync(new URL("../pages/feed.js", import.meta.url), "utf8");
  const css = readFileSync(new URL("../pages/app.css", import.meta.url), "utf8");
  // 6.16.5 — pl() moved to core.js, because the ledger needed it too and two copies of a pluraliser is one too many
  const core = readFileSync(new URL("../pages/core.js", import.meta.url), "utf8");
  assert.match(core, /export const pl = \(n, w\) =>/, "the pluraliser is gone");
  assert.match(app, /from "\.\/core\.js";/, "the app no longer imports core.js");
  assert.match(feed, /pl\(j\.pages, "page"\)/, "the card does not use the pluraliser");
  assert.match(app, /pl\(j\.pages \* T\(j\), "page"\)/, "the run list does not use the pluraliser");
  assert.match(app, /pl\(p\.pages, "page"\)/, "the picker does not use the pluraliser");
  assert.match(feed, /function row\(a\) \{/, "the action row is a flat space-between of four items again");
  assert.match(feed, /row\(action\(j\)\)/, "the card does not use the grouped row");
  // "Copies" and its stepper are one control; Withdraw and Carry it are one block
  assert.match(css, /\.row \.lead\{display:flex;align-items:center;gap:10px/, "the label and the stepper are not grouped");
  assert.match(css, /\.row \.acts\{display:flex;align-items:center;gap:8px;margin-left:auto/, "the buttons are not grouped");
  assert.match(css, /\.fn\.one\{[^}]*text-overflow:ellipsis/, "a long file name breaks mid-word again");
});

test("a crash on a student's phone has somewhere to go", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const html = read("pages/index.html"), err = read("pages/err.js"), worker = srv(), sw = read("pages/sw.js");
  // the reporter has to be listening before app.js runs, or a throw during the first paint is never heard
  assert.ok(html.indexOf("err.js") > 0 && html.indexOf("err.js") < html.indexOf("app.js?v="), "err.js does not load before app.js");
  assert.ok(SHELL.includes("err.js"), "the reporter is not in the app shell");
  assert.match(err, /sendBeacon/, "the report is not a beacon");
  assert.match(err, /unhandledrejection/, "a rejected promise says nothing");
  // a hash can hold a sign-in or a share code, and a log is not the place for either
  assert.ok(!/location\.(href|hash|search)/.test(err), "the page's own location is being sent with the report");
  assert.match(srv(), /p === "\/api\/err" && req\.method === "POST"/, "the server has no /api/err");
  assert.match(worker, /limit\("err:" \+ ip, 30, 3600000\)/, "the reporter is not rate limited");
  assert.match(worker, /console\.error\("client-error"/, "the report never reaches the log");
  // above the sign-in checks on purpose: a page that died during sign-in still has to be able to say so
  // 6.20.1 — the routes moved, so "above the sign-in check" is now "in the module that runs before the gate"
  const pub = read("src/routes/public.js");
  assert.ok(pub.includes('"/api/err"'), "the reporter is no longer one of the pre-gate routes");
  assert.ok(pub.indexOf('"/api/err"') < pub.indexOf("if (!me) return J("), "the reporter is behind a sign-in check");
});

test("a dropped connection costs a try, not the file, and a file just over the cap is not a dead end", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const app = read("pages/app.js"), tools = read("pages/tools.js"), net = read("pages/net.js");
  // 6.16.2 — the retry ladder moved into pages/net.js, and test/net.test.mjs exercises it against a fake XHR.
  // This stays as the shape check: four attempts, and a 4xx is final.
  assert.match(net, /const TRIES = \[0, 1500, 4000, 9000\]/, "one attempt is all a dropped upload gets");
  assert.match(net, /if \(e\.final\) break/, "a 4xx would be retried as if it were a bad connection");
  assert.match(app, /u\.wait \? "No connection/, "the wait between tries is invisible on the block");
  assert.match(app, /function tooBig\(f\)/, "the over-cap refusal has no way out");
  assert.match(app, /"data-act": "compress"/, "the refusal offers no compress button");
  assert.match(app, /toolSeed = \{ tool: \/pdf\$\/i\.test\(f\.name\) \? "squeeze" : "shrink", file: f \}/, "the compress button picks no tool");
  assert.match(tools, /const seedTool = \(\)/, "the tools page takes no file from the print sheet");
  assert.match(tools, /if \(BY\[s\.tool\]\.run\) work\(/, "a seeded tool does not start on its own");
});

test("a pen is two things, and the shop knows which one you asked for", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const core = read("pages/core.js"), store = read("pages/store.js");
  // one row per variant, because this list is what the worker prices an order from
  for (const [id, price] of [["pen-blue", 10], ["pen-black", 10], ["file-plastic", 25], ["file-paper", 25]]) {
    assert.match(core, new RegExp(`id: "${id}", name: "[^"]+", price: ${price},`), `${id} is not a Rs ${price} row`);
  }
  assert.match(core, /id: "pen-blue"[^}]*group: "pen", variant: "Blue"/, "the blue pen has no group or variant");
  assert.match(core, /id: "file-paper"[^}]*group: "file", variant: "Paper"/, "the paper file has no group or variant");
  // one card per group, and the variant chosen inside it
  assert.match(store, /const k = it\.group \|\| it\.id/, "cards are not grouped");
  assert.match(store, /data-v="\$\{v\.id\}"/, "there is no variant control on the card");
  assert.match(store, /card\.dataset\.id = it\.id/, "switching a variant does not move the card's own id");
});

test("compress rebuilds the pages instead of re-saving them", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const tools = read("pages/tools.js");
  const i = tools.indexOf('id: "squeeze"');
  assert.ok(i > 0, "Compress PDF is gone");
  const run = tools.slice(i, i + 2600);
  assert.match(run, /openPdf\(f\)/, "the pages are never rendered");
  assert.match(run, /embedJpg/, "the page is not re-embedded as an image");
  assert.match(run, /c\.width = 0; c\.height = 0/, "a phone holding sixty canvases loses the tab");
  assert.match(run, /if \(!dpi\)/, "the Keep text pass is gone");
  // never hand back a bigger file
  assert.match(run, /if \(blob\.size >= f\.size\)/, "a bigger output would be offered as a compression");
  assert.match(run, /prog && prog\(\(i - 1\) \/ n\)/, "the run cannot say how far it is");
});

test("the chat dock is nearly solid, and the dead band above it is gone", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const css = read("pages/app.css");
  assert.match(css, /html\.md \.dock\{background:color-mix\(in srgb,var\(--bg\) 9[0-9]%,transparent\)/, "the Android dock is see-through again");
  assert.match(css, /#feed\{flex:1;overflow-y:auto;padding:6px 16px 8px/, "the feed's top padding grew back");
  assert.match(css, /\.dock\{border-top:0;padding-top:6px;padding-bottom:9px\}/, "the dock grew back");
});

test("the shelf is one colour: ink prices, one accent, a sliding variant", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const css = read("pages/app.css"), store = read("pages/store.js"), glass = read("pages/glass.css");
  // the price is never a hue: it is the ink, at 700, on every card
  assert.match(css, /\.sprice\{font-weight:700;font-size:14\.5px;color:var\(--ink\)/, "the price is coloured again");
  assert.match(css, /\.sadd\{width:34px;height:34px;border-radius:99px;background:var\(--accent\)/, "the add button is per-item again");
  // the variant control is a slider: a track, a thumb that translates, and no chip background
  assert.match(store, /<span class="svthumb" aria-hidden="true"><\/span>/, "the slider has no thumb");
  assert.match(store, /style="--n:\$\{g\.list\.length\};--i:\$\{g\.list\.findIndex/, "the thumb is not told which half is on");
  assert.match(css, /\.svthumb\{position:absolute;[^}]*transform:translateX\(calc\(var\(--i,0\) \* 100%\)\)/, "the thumb does not slide");
  // and it adapts to glass instead of being left as the light-theme chip
  assert.match(glass, /html\.lg \.svthumb\{background:var\(--g-shine\),var\(--g-tint-strong\)/, "the glass thumb was not restyled");
  assert.match(glass, /html\.lg \.sprice,html\.lg \.ctot\{color:var\(--ink\)\}/, "glass lost the ink price");
  // compact, and equal: the grid stretches, the name block is always two lines, and the variant control is an
  // overlay — a row that only some cards carry is what made two neighbours 34px apart
  assert.match(css, /\.sgrid\{[^}]*align-items:stretch\}/, "the grid went ragged again");
  assert.match(css, /\.sname\{[^}]*min-height:2\.56em/, "a one-line name makes its card shorter than its neighbour");
  assert.match(css, /\.svar\{position:absolute;left:5px;right:5px;bottom:5px/, "the variant row is back in flow: it will resize the card");
  assert.match(css, /\.simg\{aspect-ratio:16\/10/, "the art grew back");
});

test("print bytes go through one seam, and the watchdog is wired to the cron", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const worker = srv(), jobs = read("src/jobs.js"), files = read("src/files.js"), wr = read("wrangler.toml");
  // no file byte may touch KV directly any more: one seam, so R2 is a binding and not a rewrite
  for (const [name, src] of [["src/worker.js", worker], ["src/jobs.js", jobs]]) {
    assert.ok(!/env\.FILES\.(put|getWithMetadata|delete)\(\s*"f:/.test(src), `${name} still touches the file store directly`);
  }
  assert.match(files, /export const fileStore = env => \(env\.R2 \? "r2" : "kv"\)/, "the store is not chosen by binding");
  assert.match(files, /customMetadata: \{ type: t, until: String\(until\) \}/, "an R2 object carries no expiry");
  assert.match(files, /export async function sweepFiles/, "nothing sweeps the R2 objects KV used to expire");
  // the hourly cron runs the sweep and the watchdog
  assert.match(worker, /ctx\.waitUntil\(sweepFiles\(env\)/, "the file sweep is not in the cron");
  assert.match(worker, /ctx\.waitUntil\(watchdog\(env, now\)/, "the watchdog is not in the cron");
  // the watchdog alerts once an hour, and re-arms
  assert.match(worker, /await env\.FILES\.put\("al:last", String\(now\), \{ expirationTtl: 3600 \}\)/, "the alert has no cooldown");
  assert.match(worker, /env\.FILES\.delete\("al:last"\)/, "the cooldown never re-arms after a recovery");
  // TURN is reported, not assumed
  assert.match(srv(), /out\.turn = !!\(env\.TURN_KEY_ID && env\.TURN_KEY_TOKEN\)/, "health does not report TURN");
  assert.match(worker, /turn: !!\(env\.TURN_KEY_ID && env\.TURN_KEY_TOKEN\)/, "config does not tell the page about TURN");
  // and the two seams are documented where they are switched on
  assert.match(wr, /\[\[r2_buckets\]\]/, "wrangler.toml does not show how to bind R2");
  assert.match(wr, /WORKER_ALERT_TO/, "wrangler.toml does not name the alert address");
});

test("the privacy note names the retention, the audience and the law", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const p = read("pages/privacy.html");
  assert.match(p, /48 hours/, "the 48-hour file retention is not stated");
  assert.match(p, /35 days/, "the job retention is not stated");
  assert.match(p, /AES-GCM/, "the end-to-end encryption of a share is not stated");
  assert.match(p, /Digital Personal Data Protection Act, 2023/, "the law is not named");
  assert.match(p, /Erase your account/, "there is no deletion route");
  assert.match(p, /private print/, "the private-print audience is not explained");
});

test("migrations can be applied without a human reading the folder", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const s = read("scripts/migrate.mjs"), pkg = JSON.parse(read("package.json"));
  assert.match(s, /pl_migrations/, "the runner keeps no ledger");
  assert.match(s, /--dry/, "there is no dry run");
  assert.match(s, /process\.exit\(1\)/, "a failed migration does not stop the run");
  assert.equal(pkg.scripts["db:migrate"], "node scripts/migrate.mjs", "npm run db:migrate is not wired");
});

// 6.16.9 — the poll and the socket must not both pull the feed. 45 s is the fallback for a dead socket; while the
// socket is up, a five-minute reconciliation is enough, because every change already arrives as an event.
test("the feed poll stands down while the socket is live", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const app = read("pages/app.js");
  assert.match(app, /!pay && !live\) refresh\(\) \}, 45000\)/, "the 45 s poll still runs with the socket open");
  assert.match(app, /\&\& live\) refresh\(\) \}, 300000\)/, "no slow reconciliation for a live socket");
  assert.match(app, /\blive = false\b/, "live is not a separate flag from online");
});

// 6.16.10 — the deploy is two calls that can half-succeed. These three lines are the whole guard, so they are
// checked like any other behaviour: a deploy that stops verifying itself is a regression, not a tidy-up.
test("the deploy verifies what is live and runs one at a time", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const yml = read(".github/workflows/deploy.yml");
  assert.match(yml, /concurrency:\s*\n\s*group: deploy-main/, "two deploys can still race");
  assert.match(yml, /Verify what is live/, "nothing checks that the worker and the site agree");
  assert.match(yml, /api\/health/, "the smoke check does not ask the worker what version it is");
});

// 6.16.11 — the page count is the poster's number for anything the server cannot read itself. That is allowed;
// pretending it is a fact is not, so the row says so and the runner sees it before they take the job.
test("a print whose page count the server could not read is marked, and a PDF is not", { skip }, async () => {
  const api = await load();
  const token = await signup(api, "unv@student.sfit.ac.in", prof);
  const post = async (name, bytes, type, pages) => {
    const fd = new FormData();
    fd.append("meta", JSON.stringify({ file: name, pages, dueH: 4, copies: 1, note: "" }));
    fd.append("file", new Blob([bytes], { type }), name);
    const r = await json(await req(api, api.ctx, "/api/jobs", { method: "POST", token, body: fd, raw: true }));
    assert.equal(r.status, 200, JSON.stringify(r));
    return api.db.prepare("SELECT unverified FROM jobs WHERE id=?").get(r.id).unverified;
  };
  const pdf = new Uint8Array([...new TextEncoder().encode("%PDF-1.4\n/Type /Page\n"), 0]);
  assert.equal(await post("real.pdf", pdf, "application/pdf", 1), 0, "a PDF the server counted was marked unverified");
  const doc = new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...new TextEncoder().encode("a .docx body the worker cannot count")]);
  assert.equal(await post("essay.docx", doc, "application/vnd.openxmlformats-officedocument.wordprocessingml.document", 1), 1, "a page count the server took on trust was not marked");
  const st = await json(await req(api, api.ctx, "/api/state", { token }));
  assert.ok(st.jobs.some(j => j.unverified === true), "the flag never reached the client");
});

// 6.17.1 — four client fixes that only a phone would ever report, so they are checked here as text. Each one
// regressed silently before: a dead escape hatch, a wrong number, a dead tap, and a time in the wrong zone.
test("the client fixes that have no other guard", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const app = read("pages/app.js"), shop = read("pages/shop.js"), feed = read("pages/feed.js");
  assert.match(app, /\+ "T" \+ tv \+ "\+05:30"/, "a run's start time is parsed in the device's zone again");
  assert.match(app, /timeZone: "Asia\/Kolkata"/, "the clock renders in each viewer's own zone");
  assert.match(app, /addEventListener\("message"/, "a tapped notification does nothing while the app is open");
  assert.match(feed, /ppOf\(j\)/, "the +1 quote prices at live rates while the bill charges the frozen one");
  assert.match(app, /d\.fileObj === f/, "a stale page count can land on the newly picked file");
  assert.match(app, /toolsSeed = t && t\.seed/, "the Tools seed is taken off the module namespace again");
  assert.match(shop, /addEventListener\("pageshow", wake\)/, "a shop PC restored from bfcache stays dead");
});

// 6.19.3 — an edit merges into the row. A partial body used to fall back to 0 for every field it did not name, so
// `{pages: 20}` alone turned a five-copy colour two-side print into one copy black-and-white one-side — and the
// deadline was rebased on `now`, so a typo fix pushed a one-hour print out to a full hour from the edit.
test("a partial edit keeps the fields it did not name, including the deadline", { skip }, async () => {
  const api = await load();
  const token = await signup(api, "edit@student.sfit.ac.in", prof);
  const fd = new FormData();
  fd.append("meta", JSON.stringify({ file: "p.pdf", pages: 4, dueH: 4, copies: 5, colour: true, two: true, note: "keep me" }));
  fd.append("file", new Blob([new TextEncoder().encode("%PDF-1.4\n/Type /Page\n")], { type: "application/pdf" }), "p.pdf");
  const made = await json(await req(api, api.ctx, "/api/jobs", { method: "POST", token, body: fd, raw: true }));
  assert.equal(made.status, 200, JSON.stringify(made));
  const before = api.db.prepare("SELECT * FROM jobs WHERE id=?").get(made.id);

  const ed = await json(await req(api, api.ctx, "/api/jobs/" + made.id, { method: "PATCH", token, body: { pages: 6 } }));
  assert.equal(ed.status, 200, JSON.stringify(ed));
  const after = api.db.prepare("SELECT * FROM jobs WHERE id=?").get(made.id);
  assert.equal(after.pages, 6, "the page count the body did name was ignored");
  assert.equal(after.copies, 5, "an edit reset the copies");
  assert.equal(after.colour, 1, "an edit reset the colour");
  assert.equal(after.two, 1, "an edit reset the sides");
  assert.equal(after.note, "keep me", "an edit wiped the note");
  assert.equal(after.due, before.due, "an edit moved the deadline");
});

test("the header reports whether the feed is current, not whether the socket is open", () => {
  // 8.1.5 — it read `live ? "Live · N classmates" : online ? "Reconnecting…" : "Offline"`, where `live` is the
  // WebSocket being open. So a 1.2 s backoff, a wifi handover or a heartbeat printed "Reconnecting…", and a room
  // that dropped for a minute read as an app that was down for a minute while the feed underneath was fine. What a
  // student needs from that line is whether what they are looking at is current.
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const app = read("pages/app.js");
  assert.ok(!/\$\("#meta"\)\.textContent = live \?/.test(app), "the header still reports the socket's state");
  assert.match(app, /function metaText\(\)/, "there is no single place that decides the header's sentence");
  assert.match(app, /if \(!online\) return "Offline";/, "Offline is not reserved for a browser that has no network");
  assert.match(app, /if \(inFlight\) return "Updating\\u2026";/, "a request in the air is not shown");
  assert.match(app, /if \(freshAt && Date\.now\(\) - freshAt < 90000\) return `Live \\u00b7 \$\{n\} classmates`;/, "Live is not tied to a recent answer from /api/state");
  assert.match(app, /return "Reconnecting\\u2026";/, "there is no stale state left to show");
  // and it has to move on its own: the sentence changes with the clock, not with the next event
  assert.match(app, /\{ syncPin\(\); metaTick\(\) \} \}, 15000\)/, "nothing re-reads the header as time passes");
});

test("a failed refresh asks again, and ends the saved-copy strip", () => {
  // Two halves of the same report. `run(..., true)` swallowed every failure, so the feed stopped moving with nothing
  // on screen to say so and the next attempt was up to 45 s away. And `savedChip(false)` lived in boot() alone, so
  // one failed open labelled a perfectly current feed "Saved copy · updating" for the rest of the session.
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const app = read("pages/app.js");
  const body = app.slice(app.indexOf("async function refresh()"), app.indexOf("const kick = "));
  assert.match(body, /if \(err\) \{ clearTimeout\(ft\); fails\+\+; ft = setTimeout\(refresh, Math\.min\(30000, 1500 \* 2 \*\* Math\.min\(fails, 5\)\)\) \}/, "a failed refresh is dropped in silence again");
  assert.ok(!/run\(\(\) => api\("\/api\/state"/.test(body), "refresh() is back behind the error-swallowing helper");
  assert.match(body, /inFlight\+\+; metaTick\(\);/, "the header cannot tell that a request is in the air");
  assert.match(body, /clearTimeout\(ft\); fails = 0; freshAt = Date\.now\(\);/, "a good answer does not clear the backoff or stamp freshness");
  assert.match(body, /applyState\(d, s\);\s*\n\s*\/\/ 8\.1\.5 — the "Saved copy/, "the strip is not ended by a server-sourced state");
  assert.match(body, /savedChip\(false\);/, "the saved-copy strip is never taken down");
  // and a boot that fell back to the saved copy has to start the socket and ask again, or it stays there for ever
  assert.match(app, /connect\(\); kick\(\);\s*\n\s*return true;/, "the saved-copy boot never reconnects or retries");
});
