// 6.9.0 — the second half of the audit: staging, the payment trail, the cron, the OTP door, TURN, docs and the CSP.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hasSqlite, makeEnv, req, json, PDF } from "./harness.mjs";

const skip = hasSqlite ? false : "run `npm i -D better-sqlite3` to test the backend";
const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
async function load(opts) {
  const { env, db, kv, ctx } = makeEnv(opts);
  const w = await import("../src/worker.js");
  return { default: w.default, env, ctx, db, kv };
}
const known = (api, email) => api.db.prepare("INSERT OR IGNORE INTO users(id,email,created) VALUES(?,?,0)").run(email.split("@")[0] + "-id", email);
async function signup(api, email) {
  known(api, email);
  const o = await json(await req(api, api.ctx, "/api/otp", { method: "POST", body: { email } }));
  const v = await json(await req(api, api.ctx, "/api/verify", { method: "POST", body: { email, code: o.dev_code } }));
  assert.equal(v.status, 200, JSON.stringify(v));
  return v.token;
}
const me = { name: "Aarav", upi: "aarav@okbank", branch: "COMP", yr: "SE", sec: "A" };
const profile = async (api, token, p) => json(await req(api, api.ctx, "/api/profile", { method: "PUT", token, body: p }));
async function postJob(api, token, { name = "notes.pdf", pages = 4 } = {}) {
  const fd = new FormData();
  fd.append("meta", JSON.stringify({ file: name, pages, dueH: 4, colour: false, two: true, copies: 1, note: "", run: "" }));
  fd.append("file", new Blob([PDF()], { type: "application/pdf" }), name);
  return json(await req(api, api.ctx, "/api/jobs", { method: "POST", token, body: fd, raw: true }));
}

test("a staged Drive copy lives three days, not thirty-one", { skip }, async () => {
  const api = await load();
  const t = await signup(api, "a@student.sfit.ac.in");
  assert.equal((await profile(api, t, me)).status, 200);
  const made = await json(await req(api, api.ctx, "/api/todo/files/gdrive", { method: "POST", token: t, body: { id: "1AbCdEfGhIjKlMnOpQrStUvWxYz012345", name: "n.pdf", mime: "application/pdf", size: 1024 } }));
  assert.equal(made.id !== undefined, true, JSON.stringify(made));
  // the client asks for a month; the route has to refuse to believe it
  const until = Date.now() + 30 * 864e5;
  const r = await req(api, api.ctx, "/api/todo/files/" + made.id + "/stage?until=" + until, { method: "POST", token: t, raw: true, body: new Uint8Array([1, 2, 3]) });
  assert.equal(r.status, 200, await r.clone().text());
  const held = api.kv.get("tf:a-id:" + made.id);
  const days = (held.exp - Date.now()) / 864e5;
  assert.ok(days <= 4.1, `a staged copy is held for ${days.toFixed(1)} days, and the cap is 3 + 1`);
});

test("the To-Do file limit the page prints is the one the server enforces", { skip }, async () => {
  const api = await load();
  const t = await signup(api, "a@student.sfit.ac.in");
  const ins = api.db.prepare("INSERT INTO todo_files(id,uid,name,mime,size,src,ref,created) VALUES(?,?,?,?,?,?,?,?)");
  for (let i = 0; i < 30; i++) ins.run("f" + String(i).padStart(4, "0"), "a-id", "x.pdf", "application/pdf", 1, "gdrive", "ref", Date.now());
  const over = await json(await req(api, api.ctx, "/api/todo/files/gdrive", { method: "POST", token: t, body: { id: "1AbCdEfGhIjKlMnOpQrStUvWxYz012345", name: "n.pdf", mime: "application/pdf", size: 1 } }));
  assert.equal(over.status, 409, JSON.stringify(over));
  assert.match(over.error, /too-many-files/);
});

test("a payment leaves a trail the owner and the runner can read", { skip }, async () => {
  const api = await load();
  const a = await signup(api, "a@student.sfit.ac.in");
  const b = await signup(api, "b@student.sfit.ac.in");
  assert.equal((await profile(api, a, me)).status, 200);
  assert.equal((await profile(api, b, { ...me, name: "Riya", upi: "riya@okbank" })).status, 200);
  const made = await postJob(api, a);
  assert.equal(made.status, 200, JSON.stringify(made));
  assert.equal((await req(api, api.ctx, "/api/jobs/" + made.id + "/take", { method: "POST", token: b })).status, 200);
  assert.equal((await req(api, api.ctx, "/api/jobs/" + made.id + "/printed", { method: "POST", token: b })).status, 200);
  const paid = await json(await req(api, api.ctx, "/api/jobs/" + made.id + "/paid", { method: "POST", token: a, body: { mode: "upi" } }));
  assert.equal(paid.status, 200, JSON.stringify(paid));
  const log = await json(await req(api, api.ctx, "/api/jobs/" + made.id + "/paylog", { token: b }));
  assert.equal(log.status, 200, JSON.stringify(log));
  const mine = log.log.filter((r) => r.act === "paid");
  assert.equal(mine.length, 1, "the payer's claim is not in the trail");
  assert.equal(mine[0].uid, "a-id");
  assert.ok(mine[0].ts > 0, "no timestamp on the claim");
  assert.equal(mine[0].mode, "upi");
  // the trail is the two people's, not the class's
  const c = await signup(api, "c@student.sfit.ac.in");
  assert.equal((await profile(api, c, { ...me, name: "Dev", upi: "dev@okbank" })).status, 200);
  assert.equal((await req(api, api.ctx, "/api/jobs/" + made.id + "/paylog", { token: c })).status, 404);
});

test("the cron logs a failure and the other sweeps still run", { skip }, async () => {
  const api = await load();
  await signup(api, "a@student.sfit.ac.in");
  // a database with one broken statement: the otps sweep throws, everything else must still happen
  const real = api.env.DB.prepare.bind(api.env.DB);
  const errs = [];
  const origError = console.error;
  console.error = (...a) => errs.push(a.join(" "));
  try {
    api.env.DB = { ...api.env.DB, prepare: (sql) => { if (/DELETE FROM otps/.test(sql)) throw new Error("no such table: otps"); return real(sql) } };
    api.db.prepare("INSERT INTO sessions(hash,uid,exp) VALUES('dead','a-id',1)").run();
    const waits = [];
    await api.default.scheduled({ cron: "17 * * * *" }, api.env, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
    assert.equal(api.db.prepare("SELECT COUNT(*) n FROM sessions WHERE hash='dead'").get().n, 0, "one broken delete rolled back the rest");
    assert.ok(errs.some((e) => /cron otps/.test(e)), `nothing was logged: ${JSON.stringify(errs)}`);
  } finally { console.error = origError }
});

test("ten wrong codes lock that address for an hour", { skip }, async () => {
  const api = await load();
  await signup(api, "a@student.sfit.ac.in");
  const wrong = () => req(api, api.ctx, "/api/verify", { method: "POST", body: { email: "a@student.sfit.ac.in", code: "000000" } });
  let last = 0;
  for (let i = 0; i < 10; i++) last = (await wrong()).status;
  assert.equal(last, 400, "the tenth wrong code is still just wrong");
  const locked = await json(await wrong());
  assert.equal(locked.status, 429, JSON.stringify(locked));
  assert.match(locked.error, /hour/);
});

test("TURN is a short-lived credential behind a tight limit", { skip }, () => {
  const src = read("src/worker.js");
  assert.match(src, /limit\("ice:" \+ ip, 10, 3600000\)/, "the TURN endpoint is still handing out 300 an hour");
  assert.match(src, /body: JSON\.stringify\(\{ ttl: 600 \}\)/, "a TURN credential still lives an hour");
  // STUN is never withheld: a limited request gets STUN back, never a 429
  assert.match(src, /iceServers: stun, turn: false, limited: true/);
});

test("the docs describe the routes that exist", { skip }, () => {
  const doc = read("BACKEND.md");
  for (const gone of ["/api/admin/changes", "/api/profile/change"])
    assert.ok(!doc.includes(gone), `${gone} is documented and returns 404`);
  assert.ok(!/1-year session/.test(doc), "the session is 90 days, not a year");
  for (const real of ["/api/jobs/:id/paylog", "/api/runs", "/api/push/sub", "/api/leaderboard"])
    assert.ok(doc.includes(real), `${real} is served and undocumented`);
  assert.ok(!/^\s*#?\s*ADMINS\s*=/m.test(read("wrangler.toml")), "wrangler.toml still offers an ADMINS that does nothing");
  assert.ok(!/const admins = env =>/.test(read("src/worker.js")), "admins() is still there with no callers");
});

test("no inline script survives the CSP", { skip }, () => {
  const html = read("pages/index.html"), hd = read("pages/_headers"), sw = read("pages/sw.js");
  assert.match(hd, /script-src 'self' https:\/\/cdnjs/, "script-src still allows 'unsafe-inline'");
  assert.ok(!/script-src[^;]*'unsafe-inline'/.test(hd), "script-src still allows 'unsafe-inline'");
  // every <script> tag has a src
  for (const m of html.matchAll(/<script([^>]*)>/g)) assert.match(m[1], /src=/, `an inline script survived: ${m[0]}`);
  // and no inline event handler, which is an inline script wearing a hat
  assert.ok(!/\son[a-z]+="/i.test(html), "an on*= attribute survived, and script-src will block it");
  // the two files that replaced them have to survive offline, or the app boots unstyled
  assert.ok(/boot\.js/.test(sw) && /boot-tips\.js/.test(sw), "the boot files are not precached");
  assert.ok(read("pages/boot.js").includes("css.media = \"all\""), "nothing flips the stylesheet on");
});

test("a reminder that could not arrive in time is dropped, not delivered stale", { skip }, () => {
  // the phone is in Doze, the push service holds the message for the whole TTL, and it lands when the screen comes
  // back — twenty minutes late and no longer news. A reminder asks for 15 minutes; a print event keeps 12 hours.
  const push = read("src/push.js"), todo = read("src/todo.js");
  assert.match(todo, /ttl: 900/, "the reminder cron still asks for the 12-hour default");
  assert.match(push, /Math\.min\(TTL, msg\.ttl == null \? TTL : msg\.ttl \| 0\)/, "pushTo ignores a per-message ttl");
  assert.match(push, /const TTL = 12 \* 3600/, "the default lifetime changed for the print events");
});

test("Google is told to come back to the host students trust", { skip }, async () => {
  // Google prints the redirect URI's host on "Choose an account to continue to …" while the brand is unverified,
  // and a brand cannot be verified without a domain you own. So the redirect can be moved to the site the students
  // actually use, and the host on that screen moves with it.
  const api = await load({ google: true });
  const start = async () => {
    const r = await req(api, api.ctx, "/api/auth/google/start");
    assert.equal(r.status, 302, await r.clone().text());
    return new URL(r.headers.get("location")).searchParams.get("redirect_uri");
  };
  // unset: exactly what it always was — the worker's own origin
  assert.equal(await start(), "https://api.test/api/auth/google/callback");
  // set: the host on the consent screen, and the exchange has to use the same one or Google refuses the code
  api.env.OAUTH_REDIRECT = "https://printloop.pages.dev/auth/callback";
  assert.equal(await start(), "https://printloop.pages.dev/auth/callback");
  const src = read("src/worker.js");
  assert.equal((src.match(/redirect_uri: redirectUri\(env, url\)/g) || []).length, 3,
    "the authorize, the exchange and the drive trip must all name the same redirect_uri");
  // the forwarder exists and hands the query string on untouched
  assert.match(read("pages/auth/callback.js"), /\/api\/auth\/google\/callback" \+ location\.search/, "the forwarder drops the code");
  assert.match(read("pages/auth/callback.html"), /<script src="\/auth\/callback\.js">/, "the forwarder is not loaded as a file (the CSP has no 'unsafe-inline')");
});

test("the OAuth forwarder can find the worker", { skip }, () => {
  // the forwarder reads window.PL.API, which config.js sets. Shipping the page without that <script> left it with
  // nowhere to send the code, and it said "not configured" — pointing the owner at the worker for a missing tag.
  const html = read("pages/auth/callback.html");
  const js = html.indexOf("/config.js"), fwd = html.indexOf("/auth/callback.js");
  assert.ok(js >= 0, "callback.html does not load config.js, so window.PL.API is undefined");
  assert.ok(js < fwd, "config.js has to load before the forwarder reads window.PL.API");
  assert.match(read("pages/config.js"), /window\.PL = \{ API: "https:\/\//, "config.js no longer defines the worker URL");
});

test("the push handler always shows the notification", { skip }, () => {
  // A reminder that the server sent, the push service accepted and the phone received was thrown away: the worker
  // posted a message to any window it thought was visible, and nothing in the app ever listened for one. 6.11.2
  // moved the showing into `show()`, which retries without the icon because a rejected showNotification loses the
  // notification just as completely.
  const sw = read("pages/sw.js").replace(/\/\*[\s\S]*?\*\//g, "");   // the comment explains the old bug by name
  assert.ok(!/visibilityState/.test(sw), "the worker still decides whether to show it based on a window it cannot see");
  assert.match(sw, /async function show\(m\)/, "there is no single place that shows a notification");
  assert.match(sw, /try \{\s*\n?\s*await self\.registration\.showNotification/, "the first attempt is not the one with the icon");
  assert.match(sw, /catch \(err\) \{\s*\n?\s*await self\.registration\.showNotification/, "a rejected showNotification is not retried without the icon");
  const push = sw.slice(sw.indexOf('self.addEventListener("push"'), sw.indexOf('self.addEventListener("message"'));
  assert.match(push, /e\.waitUntil\(show\(m\)\)/, "the push handler does not go through show()");
});

test("the app can ask which service worker is running", { skip }, () => {
  // A fix that is deployed is not a fix that is running: an installed app can sit on an old worker for days. The
  // worker answers with its cache version and the profile card prints it.
  const sw = read("pages/sw.js"), app = read("pages/app.js");
  assert.match(sw, /self\.addEventListener\("message"/, "the worker cannot be asked its version");
  assert.match(sw, /e\.source\.postMessage\(\{ t: "version", v: C/, "the worker does not answer with its cache version");
  assert.match(app, /navigator\.serviceWorker\.controller/, "the app never asks the controlling worker anything");
  assert.match(app, /c\.postMessage\(\{ t: "version" \}\)/, "the app does not send the version ping");
  assert.match(app, /id: "swver"/, "the version is not printed anywhere");
});

test("there is a way to send one push without waiting for a cron", { skip }, async () => {
  // Three rounds of "it doesn't work" had to guess between no subscription, a refusal, and the phone swallowing it.
  const api = await load({ google: true });
  api.env.VAPID_PUBLIC = "BOiu-8pNVsoj1mxskWjKjnELBEutXuLHcGHIrKBt-pBZdgI6C6NQlqSd2BH6kxuZDhnDySHKZt9bXMUCvj_or28";
  api.env.VAPID_PRIVATE = "3yTgrkCdw669hVv2W0Pc5AvJffeihflqfY27YGp5SO8";
  const t = await signup(api, "a@student.sfit.ac.in");
  const anon = await json(await req(api, api.ctx, "/api/push/test", { method: "POST" }));
  assert.equal(anon.status, 401, "the test endpoint is open to anyone");
  const none = await json(await req(api, api.ctx, "/api/push/test", { method: "POST", token: t }));
  assert.equal(none.status, 200, JSON.stringify(none));
  assert.equal(none.ready, true, "the keys are set and it still says not ready");
  assert.equal(none.subs, 0, "it invented a device");
  assert.equal(none.sent, 0, "it claims to have sent to a device that does not exist");
  // with a subscription row it must actually try, and say how many the push service accepted
  api.db.prepare("INSERT INTO push_sub(uid,endpoint,p256dh,auth,created,fails) VALUES('a-id','https://fcm.googleapis.com/fcm/send/x','bad','bad',?,0)").run(Date.now());
  const one = await json(await req(api, api.ctx, "/api/push/test", { method: "POST", token: t }));
  assert.equal(one.subs, 1, "it cannot count the device it has");
  assert.equal(one.sent, 0, "a device with unusable keys was counted as delivered");
});

test("a delivered push says so in the log", { skip }, () => {
  // `wrangler tail` could not tell "delivered" from "never ran": pushTo logged failures only.
  const push = read("src/push.js");
  assert.match(push, /console\.log\("push sent"/, "a successful send is still invisible in the tail");
  assert.match(push, /console\.error\("push", r\.status/, "a failed send stopped logging");
});

test("every act in the click chain is reachable", { skip }, () => {
  // 6.11.2 shipped two buttons that did nothing: the handlers were inserted inside `if (a === "pushon") {`, so
  // `a` could never be "pushtest" there. A string search found them and passed. Indentation is the cheap proof
  // that an `if (a === …)` is a branch of the chain and not a branch of a branch.
  const app = read("pages/app.js");
  // the first click listener is the tiny sign-in one; the act chain is the last
  const start = app.lastIndexOf('document.addEventListener("click"');
  assert.ok(start > 0, "the click handler moved");
  const body = app.slice(start, app.indexOf("\n});", start));
  const branches = [...body.matchAll(/^(\s*)if \(a === "([\w]+)"\)/gm)].map((m) => ({ indent: m[1].length, act: m[2] }));
  assert.ok(branches.length > 20, `only ${branches.length} branches found, so this proves nothing`);
  const base = Math.min(...branches.map((b) => b.indent));
  const nested = branches.filter((b) => b.indent !== base);
  assert.deepEqual(nested, [], `these acts are nested and can never fire: ${nested.map((b) => b.act).join(", ")}`);
  const acts = new Set(branches.map((b) => b.act));
  for (const a of ["pushon", "pushtest", "pushsend"]) assert.ok(acts.has(a), `${a} has no branch at all`);
});

test("the To-Do sheet arrives with the shell, not with the first tap", { skip }, () => {
  // It used to be fetched the first time that tab was opened, so the rows painted before the sheet applied — a
  // flash of unstyled HTML that snapped. Two things made it worse: `import.meta.url` carried the ?v= so the request
  // never matched the worker's precached `todo.css`, and `build()` ran in the same tick as the link.
  const html = read("pages/index.html"), boot = read("pages/boot.js"), todo = read("pages/todo.js");
  assert.match(html, /<link rel="stylesheet" href="todo\.css\?v=pl-v\d+" media="print" id="todocss">/, "the To-Do sheet is not in the shell");
  assert.ok(html.indexOf('id="todocss"') < html.indexOf('<div id="app"'), "the sheet is loaded after the app markup");
  assert.match(boot, /getElementById\("todocss"\)/, "nothing flips the To-Do sheet to media=all");
  assert.match(boot, /tcss\.media = "all"/, "the To-Do sheet stays media=print");
  // the module must reuse that link rather than adding a second, and must not wait on a stylesheet forever
  assert.match(todo, /querySelector\('link\[href\*="todo\.css"\]'\)/, "todo.js does not reuse the shell's link");
  assert.match(todo, /setTimeout\(done, 1500\)/, "a slow stylesheet can hold the page hostage");
  assert.match(todo, /host\.style\.visibility = 'hidden'/, "the page can still paint before its sheet applies");
});

test("deleting a task asks first, and both delete paths go through the same question", { skip }, () => {
  // A task was deleted by a tap on a 30px × in the corner of a row, with no way back — the only trace was a toast.
  const todo = read("pages/todo.js");
  assert.match(todo, /function confirmSheet\(title, text, okLabel, onOk\)/, "there is no confirmation sheet");
  assert.match(todo, /function askDeleteTask\(id, row\)/, "the delete is not behind a question");
  // the row's × and the task sheet's Delete both route through it, or one of them is still a single tap
  assert.match(todo, /row\.querySelector\('\.x'\)\.onclick = \(\) => askDeleteTask\(row\._id, row\)/, "the row × deletes without asking");
  assert.match(todo, /class: 'btn danger', onclick: \(\) => \{ sh\.close\(\); askDeleteTask\(it\.id, null\); \}/, "the task sheet's Delete deletes without asking");
  assert.ok(!/setTimeout\(\(\) => drop\(row\._id\), 220\)/.test(todo), "a bare delete survived somewhere");
  assert.match(todo, /Keep it/, "there is no way to back out of the question");
});

test("the task row's two small controls have a thumb-sized target", { skip }, () => {
  // both sit inside a row that is itself a tap target, so a miss by three pixels used to open the task instead of
  // ticking it, or tick it instead of opening it
  const css = read("pages/todo.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const body = (sel) => {
    const i = css.indexOf(sel + "{");
    return i < 0 ? "" : css.slice(i + sel.length + 1, css.indexOf("}", i));
  };
  const target = (sel) => {
    const w = Number((body(sel).match(/width:(\d+)px/) || [0, 0])[1]);
    const inset = Number((body(sel + "::after").match(/inset:(-?\d+)px/) || [0, 0])[1]);
    return w + Math.abs(inset) * 2;
  };
  for (const [name, sel] of [["the tick ring", "#pgtodo .chk"], ["the delete x", "#pgtodo .row .x"]]) {
    const px = target(sel);
    assert.ok(px >= 44, `${name} is a ${px}px target, under the 44px a thumb needs`);
  }
});

test("a delivered push says so in the log", { skip }, () => {
  // `wrangler tail` could not tell "delivered" from "never ran": pushTo logged failures only.
  const push = read("src/push.js");
  assert.match(push, /console\.log\("push sent"/, "a successful send is still invisible in the tail");
  assert.match(push, /console\.error\("push", r\.status/, "a failed send stopped logging");
});

test("every act in the click chain is reachable", { skip }, () => {
  // 6.11.2 shipped two buttons that did nothing: the handlers were inserted inside `if (a === "pushon") {`, so
  // `a` could never be "pushtest" there. A string search found them and passed. Indentation is the cheap proof
  // that an `if (a === …)` is a branch of the chain and not a branch of a branch.
  const app = read("pages/app.js");
  // the first click listener is the tiny sign-in one; the act chain is the last
  const start = app.lastIndexOf('document.addEventListener("click"');
  assert.ok(start > 0, "the click handler moved");
  const body = app.slice(start, app.indexOf("\n});", start));
  const branches = [...body.matchAll(/^(\s*)if \(a === "([\w]+)"\)/gm)].map((m) => ({ indent: m[1].length, act: m[2] }));
  assert.ok(branches.length > 20, `only ${branches.length} branches found, so this proves nothing`);
  const base = Math.min(...branches.map((b) => b.indent));
  const nested = branches.filter((b) => b.indent !== base);
  assert.deepEqual(nested, [], `these acts are nested and can never fire: ${nested.map((b) => b.act).join(", ")}`);
  const acts = new Set(branches.map((b) => b.act));
  for (const a of ["pushon", "pushtest", "pushsend"]) assert.ok(acts.has(a), `${a} has no branch at all`);
});

test("the To-Do sheet arrives with the shell, not with the first tap", { skip }, () => {
  // It used to be fetched the first time that tab was opened, so the rows painted before the sheet applied — a
  // flash of unstyled HTML that snapped. Two things made it worse: `import.meta.url` carried the ?v= so the request
  // never matched the worker's precached `todo.css`, and `build()` ran in the same tick as the link.
  const html = read("pages/index.html"), boot = read("pages/boot.js"), todo = read("pages/todo.js");
  assert.match(html, /<link rel="stylesheet" href="todo\.css\?v=pl-v\d+" media="print" id="todocss">/, "the To-Do sheet is not in the shell");
  assert.ok(html.indexOf('id="todocss"') < html.indexOf('<div id="app"'), "the sheet is loaded after the app markup");
  assert.match(boot, /getElementById\("todocss"\)/, "nothing flips the To-Do sheet to media=all");
  assert.match(boot, /tcss\.media = "all"/, "the To-Do sheet stays media=print");
  // the module must reuse that link rather than adding a second, and must not wait on a stylesheet forever
  assert.match(todo, /querySelector\('link\[href\*="todo\.css"\]'\)/, "todo.js does not reuse the shell's link");
  assert.match(todo, /setTimeout\(done, 1500\)/, "a slow stylesheet can hold the page hostage");
  assert.match(todo, /host\.style\.visibility = 'hidden'/, "the page can still paint before its sheet applies");
});

test("deleting a task asks first, and both delete paths go through the same question", { skip }, () => {
  // A task was deleted by a tap on a 30px × in the corner of a row, with no way back — the only trace was a toast.
  const todo = read("pages/todo.js");
  assert.match(todo, /function confirmSheet\(title, text, okLabel, onOk\)/, "there is no confirmation sheet");
  assert.match(todo, /function askDeleteTask\(id, row\)/, "the delete is not behind a question");
  // the row's × and the task sheet's Delete both route through it, or one of them is still a single tap
  assert.match(todo, /row\.querySelector\('\.x'\)\.onclick = \(\) => askDeleteTask\(row\._id, row\)/, "the row × deletes without asking");
  assert.match(todo, /class: 'btn danger', onclick: \(\) => \{ sh\.close\(\); askDeleteTask\(it\.id, null\); \}/, "the task sheet's Delete deletes without asking");
  assert.ok(!/setTimeout\(\(\) => drop\(row\._id\), 220\)/.test(todo), "a bare delete survived somewhere");
  assert.match(todo, /Keep it/, "there is no way to back out of the question");
});

