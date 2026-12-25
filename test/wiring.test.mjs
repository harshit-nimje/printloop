// The wiring: every button the app draws must reach a handler, and every handler must have a button.
//
// 7.19.0 — this is the guard against the tight webnet. A `data-act` is a string in one file and a branch in another;
// rename one side and nothing throws, the button just stops working, silently, until somebody taps it in a class.
// The check is textual because the handlers live inside modules that need a DOM — the same reason the rest of the
// frontend audit is textual. It costs a second and it fails loudly on the one change that used to be invisible.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const files = (dir) => readdirSync(new URL(`../${dir}/`, import.meta.url))
  .filter(f => f.endsWith(".js")).map(f => `${dir}/${f}`);
const pages = files("pages");
const src = [...pages, ...readdirSync(new URL("../pages/", import.meta.url))
  .filter(f => f.endsWith(".html")).map(f => `pages/${f}`)];

// Acts that are a real link or a real form: the navigation is the handler, so there is no branch to find.
const HREF = new Set([]);

const emitted = new Set();
for (const f of src) {
  const body = read(f);
  for (const m of body.matchAll(/(?:"data-act":\s*|data-act=)"([a-zA-Z0-9]+)"/g)) emitted.add(m[1]);
  // 8.1.15 — a data-act drawn through a ternary was invisible here: `live ? "resend" : "share"` and
  // `many ? "pincycle" : null` are buttons too, and a handler deleted from one of them left this guard green.
  for (const m of body.matchAll(/(?:"data-act":\s*|data-act=)[^,}]*?\?\s*"([a-zA-Z0-9]+)"\s*:\s*(?:"([a-zA-Z0-9]+)"|null)/g)) {
    emitted.add(m[1]); if (m[2]) emitted.add(m[2]);
  }
}
const handled = new Set();
for (const f of pages) for (const m of read(f).matchAll(/(?:\ba|act|k) === "([a-zA-Z0-9]+)"/g)) handled.add(m[1]);

test("every button the app draws reaches a handler", () => {
  const orphans = [...emitted].filter(a => !handled.has(a) && !HREF.has(a)).sort();
  assert.deepEqual(orphans, [], "these acts are drawn but nothing handles them:\n  " + orphans.join("\n  "));
});

// There is deliberately no reverse check. `a === "all"` is a sort order and `a === "take1"` is a button: from
// source text alone the two are the same shape, so a "handler with no button" rule would be a false-alarm machine.
// The direction that has no false positives is the one above — a drawn button with nothing behind it.

test("no module reaches across a layer it should not", () => {
  // The allowed edges, written down so the next change cannot invent a new one:
  //   pages/*  -> pages/*            (the client, freely, as long as it is acyclic)
  //   src/*    -> src/* and pages/{core,rules,version}.js   (the worker shares the pure model, not the DOM)
  //   nothing in pages/ may import from src/                (the client never bundles the server)
  for (const f of pages) {
    const body = read(f);
    assert.ok(!/from "\.\.\/src\//.test(body), `${f} imports from src/: the client does not bundle the server`);
  }
  for (const f of files("src").concat(readdirSync(new URL("../src/routes/", import.meta.url)).map(x => `src/routes/${x}`).filter(x => x.endsWith(".js")))) {
    const body = read(f);
    for (const m of body.matchAll(/from "\.\.\/\.\.\/pages\/([a-z0-9.-]+)"/g)) {
      assert.ok(["core.js", "rules.js", "version.js"].includes(m[1]),
        `${f} imports pages/${m[1]}: the worker may only share the pure model (core, rules, version)`);
    }
    // and the shared three must stay DOM-free, or the worker cannot load them
    for (const m of ["core.js", "rules.js", "version.js"]) {
      const pure = read("pages/" + m);
      assert.ok(!/\bdocument\.|\bwindow\./.test(pure), `pages/${m} touches the DOM, but the worker imports it`);
    }
  }
});

test("every self-applied column exists, and every caller can reach it", () => {
  // 7.20.0 — the worker adds columns to a live database itself (src/schema.js SELF), which is the fix for the six
  // copies of `let x = null; x ??= ALTER …` that used to live in worker.js. Two ways that still breaks, both silent
  // until a 500: a `ready(env, "typo")` throws "no such self-applied column", and a route that calls `ready` without
  // destructuring it out of the context throws ReferenceError. I hit the second one adding `roll`.
  const schema = read("src/schema.js");
  const names = new Set([...schema.matchAll(/^\s{2}([a-z_]+):\s+"/gm)].map(m => m[1]));
  assert.ok(names.size > 8, "the SELF table lost its entries");
  const srcFiles = files("src").concat(readdirSync(new URL("../src/routes/", import.meta.url))
    .map(f => `src/routes/${f}`).filter(f => f.endsWith(".js")));
  for (const f of srcFiles) {
    const body = read(f);
    for (const m of body.matchAll(/ready\(env, "([a-z_]+)"\)/g))
      assert.ok(names.has(m[1]), `${f} asks for a column SELF does not have: ${m[1]}`);
    if (/(?<![.\w])ready\(env,/.test(body) && !f.endsWith("src/schema.js")) {
      const takes = /\{[^}]*\bready\b[^}]*\}\s*=\s*c/.test(body) || /^import .*\bready\b/m.test(body);
      assert.ok(takes, `${f} calls ready() but never takes it from the context — that is a ReferenceError at runtime`);
    }
  }
});

test("the due picker covers every hour the server accepts, and the run window is a day", () => {
  // 7.21.0 — "Needed by" was three chips (1 hour / Today / Tomorrow) for a value the server takes in hours: a student
  // with a 3 pm lab could not say 2 hours, and one with a Monday deadline could not say three days. And a run could
  // only be announced 12 hours ahead, which ruled out "tomorrow before the lab". Both are pinned here because both
  // are a number in one file and a number in another.
  const app = read("pages/app.js"), jobs = read("src/routes/jobs.js");
  const stops = /const DUE_STOPS = \[([^\]]+)\]/.exec(app);
  assert.ok(stops, "the due slider lost its stops");
  const hours = stops[1].split(",").map(n => +n.trim());
  assert.deepEqual(hours, [0.5, 1, 2, 3, 6, 12, 24, 48, 72], "the stops are not the progressive ones");
  assert.ok(Math.max(...hours) <= 72, "a stop is past the server's 72-hour cap");
  // 7.33.0 — the picker is the opacity slider's control now, not a native range: one puck, eight stops, and the
  // same pointer-capture gesture layer. The stops above are what this test is really about, and they are unchanged.
  assert.match(app, /class: "sld duesld", id: "duesld", role: "slider"/, "the picker is not a slider");
  assert.match(app, /e\.key === "Home" \? 0 : e\.key === "End" \? N : null/, "the picker has no keyboard path");
  // the server's ceiling, and the client's, must be the same number of hours
  assert.match(jobs, /now \+ 24 \* 36e5/, "the server still refuses a run more than 12 hours out");
  assert.match(app, /RUN_MAX = 24 \* 36e5/, "the client still caps the picker at 12 hours");
});

test("every action in a row is the same pill", () => {
  // 7.22.0 — "Carry it" was a border taller than the two ghost buttons beside it, so the primary read as bigger
  // instead of brighter. The ring is an inset shadow now, and the row pins the height so no variant can drift.
  const css = read("pages/app.css");
  assert.match(css, /\.row \.acts>\.act\{height:44px;box-sizing:border-box;flex:none\}/, "the action row lost its height rule");
  assert.match(css, /\.row \.acts\{display:flex;align-items:center/, "the action row lost its alignment");
  // comments out first: this rule's own comment says the word "border:" and would fail its own check
  const green = (css.match(/\.act\.green,\.big\.green\{([\s\S]*?)\}/)?.[1] || "").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(green, /(^|[\s;])border:/, "the green button has a border again: it changes the pill's height");
});

test("the receiver is two panels on a desktop, and one column on a phone", () => {
  // 7.23.0 — the pair code and the incoming files used to be one 640px column centred in the window: on a counter
  // screen that is a QR code with empty paper either side. Two panels, one grid, no script — the shop PC is the
  // slowest machine this app runs on, so the layout must not cost bytes.
  const shop = read("pages/shop.js"), css = read("pages/app.css");
  assert.match(shop, /class: "pcgrid"/, "the receiver lost its grid");
  assert.match(shop, /class: "pcleft"/, "the pair panel is gone");
  assert.match(shop, /class: "pcright"/, "the files panel is gone");
  // the file list must live in the right panel, not beside the grid
  const right = shop.slice(shop.indexOf('class: "pcright"'), shop.indexOf('class: "pchead"') + 400);
  assert.match(right, /id: "fl"/, "the incoming list is outside the right panel");
  assert.match(right, /id: "pempty"/, "the empty state is outside the right panel");
  // and the layout must be grid on a desktop, one column below the breakpoint
  assert.match(css, /\.pcgrid\{display:grid;grid-template-columns:minmax\(300px,360px\)/, "the two-column grid is gone");
  assert.match(css, /@media\(max-width:899px\)\{\s*\.pcgrid\{grid-template-columns:1fr\}/, "the phone fallback is gone");
  // #shoppc is a full-window overlay: inside #app's 520px column it could never be a two-panel page
  assert.match(css, /#shoppc\{position:fixed;inset:0/, "#shoppc is confined to the phone column again");
});

test("everything you can press has an edge, and the destructive one says so", () => {
  // 7.24.0 — a ghost action and an unselected chip were fills with no border, so on a glass card they read as
  // patches of the card rather than as things to press. The hairline is the run pill's own --line. And a withdraw is
  // irreversible, so it carries the urgent colour before it is pressed, not after.
  // 7.26.0 — the card moved to pages/feed.js, so the withdraw buttons it draws are counted there too
  const css = read("pages/app.css"), app = read("pages/app.js") + read("pages/feed.js"), flow = read("pages/shopflow.js");
  assert.match(css, /\.act\.ghost\{[^}]*border:1px solid var\(--line\)/, "the ghost action lost its hairline");
  assert.match(css, /\.step\{[^}]*border:1px solid var\(--line\)/, "the copies stepper lost its hairline");
  assert.match(css, /\.opt\{[^}]*border:1px solid var\(--line\)/, "an unselected chip lost its hairline");
  assert.match(css, /\.act\.ghost\.danger\{[^}]*var\(--urgent\)/, "the destructive action lost its colour");
  // every withdraw/remove button carries the class, or the colour means nothing
  const wd = [...app.matchAll(/class: "act ghost[^"]*", "data-act": "wd"/g)].map(m => m[0]);
  assert.ok(wd.length >= 3, "the withdraw buttons are gone");
  for (const w of wd) assert.match(w, /danger/, `a withdraw button is not marked destructive: ${w}`);
  assert.match(flow, /class: "act ghost danger", "data-act": "wd"/, "the shop card's withdraw is not marked destructive");
  // and the stepper is the same height as the buttons beside it
  assert.match(css, /\.step\{[^}]*height:44px/, "the stepper is a different height again");
});

/* 7.25.0 — the bag, both ways round.
   src/worker.js builds one object (`c`) holding the request scope and hands it to each route module, which
   destructures the names it needs. Destructuring a name that is not there gives `undefined`, not an error, so a
   typo or a rename used to surface three functions later as "cannot read property of undefined" — or worse, as a
   silently missing field. The bag had also grown 26 keys no route ever read. Both directions are checkable from
   the source, the way this file already checks every data-act against its handler. */
test("the bag worker.js hands the routes holds exactly what the routes read", () => {
  const src = read("src/worker.js");
  const lit = src.match(/const c = \{([\s\S]*?)\n      \};/);
  assert.ok(lit, "src/worker.js no longer builds the `c` bag — update this test, not the bag");
  // comments out first: the literal carries prose, and prose is not a key
  const listed = lit[1].replace(/\/\/[^\n]*/g, "").split(/[,\s]+/).filter(x => /^[A-Za-z_$][\w$]*$/.test(x));
  // `gid` is added after the profile write (the route that gives you a class cannot require one), so assignments
  // count as keys too — and only in worker.js, which is the only place that builds the bag.
  const assigned = [...src.matchAll(/\bc\.([A-Za-z_$][\w$]*)\s*=/g)].map(m => m[1]);
  const put = new Set([...listed, ...assigned]);
  const destr = new Set(), prop = new Set();
  for (const f of readdirSync(new URL("../src/routes/", import.meta.url)).filter(n => n.endsWith(".js"))) {
    const t = readFileSync(new URL("../src/routes/" + f, import.meta.url), "utf8");
    for (const m of t.matchAll(/(?:let|const)\s*\{([^{}]*)\}\s*=\s*c;/g))
      for (const raw of m[1].split(",")) { const n = raw.trim().split(":")[0].trim(); if (n) destr.add(n) }
    for (const m of t.matchAll(/\bc\.([A-Za-z_$][\w$]*)/g)) if (put.has(m[1])) prop.add(m[1]);
  }
  for (const n of destr) assert.ok(put.has(n), `src/routes destructures "${n}" from the bag, which src/worker.js does not put there`);
  const dead = [...put].filter(k => !destr.has(k) && !prop.has(k));
  assert.deepEqual(dead, [], "the bag carries keys no route reads: " + dead.join(", "));
});

test("pj() is always called with the viewer's id, never the user object", () => {
  // 7.25.0 — `pj(row, me)` reads as correct and is not: with an object, `runner !== me` is always true and
  // `wantsOf(r)[me]` is the key "[object Object]", so the one field that depends on the viewer (`upi`) is
  // silently null. It was harmless only because the one call site that did it replies to a freshly posted row.
  for (const p of ["src/worker.js", "src/routes/state.js", "src/routes/jobs.js"]) {
    assert.ok(!/\bpj\([^,()]+,\s*me\s*\)/.test(read(p)), `${p} passes the user object to pj() — it takes the viewer's id`);
  }
});
