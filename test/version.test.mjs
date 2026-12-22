// The release number and the cache key, checked against every place they are written.
//
// This is the one test that has to read source text, because the thing under test is the text: a no-build PWA
// names its own assets, and a stale name is the bug. Everything else about versioning is behaviour and lives in
// the module it belongs to.
import test from "node:test";
import assert from "node:assert/strict";

// every file under a directory, so a source-level rule cannot be dodged by a new folder
const glob = (dir, sub) => {
  const out = [];
  for (const e of readdirSync(new URL(`../${dir}/${sub}`, import.meta.url), { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const next = sub ? `${sub}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...glob(dir, next));
    else out.push(`${dir}/${next}`);
  }
  return out;
};
import { readFileSync, readdirSync } from "node:fs";
import { VER, V, vq } from "../pages/version.js";
import { SHELL } from "../pages/assets.js";

const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
// every page module. sw.js is not one: it is the worker, and the two files it imports are the list and the key
// themselves, so asking for them to be in their own list is a chicken and an egg.
const PAGES = readdirSync(new URL("../pages", import.meta.url)).filter(f => f.endsWith(".js") && f !== "sw.js");

// every `import(` in a page, as its argument text. A dynamic import is the only place a page can carry a key:
// a static `import x from "./y.js"` inherits app.js's own URL and cannot.
function lazyImports(src) {
  const out = [];
  const re = /(?<![.\w])import\(/g;
  let m;
  while ((m = re.exec(src))) {
    let i = m.index + m[0].length, depth = 1, q = "";
    const start = i;
    for (; i < src.length && depth; i++) {
      const c = src[i];
      if (q) { if (c === q && src[i - 1] !== "\\") q = ""; continue }
      if (c === '"' || c === "'" || c === "`") q = c;
      else if (c === "(") depth++;
      else if (c === ")") depth--;
    }
    out.push(src.slice(start, i - 1).trim());
  }
  return out;
}

test("vq() appends the cache key and keeps a query the path already has", () => {
  assert.equal(vq("./tools.js"), "./tools.js?v=" + V);
  assert.equal(vq("./x.js?a=1"), "./x.js?a=1&v=" + V);
  assert.ok(/^pl-v\d+$/.test(V), `the cache key is not a pl-vN key: ${V}`);
});

test("one release number in package.json, version.js and the worker", () => {
  assert.match(VER, /^\d+\.\d+\.\d+$/, "VER is not a release number");
  assert.equal(JSON.parse(read("package.json")).version, VER, "package.json and version.js disagree");
  // the worker answers /api/health with VER, so it must not keep a copy of its own
  assert.match(read("src/worker.js"), /import \{ VER \} from "\.\.\/pages\/version\.js"/, "the worker declares its own version");
  assert.doesNotMatch(read("src/worker.js"), /const VER = "/, "the worker still has a hardcoded VER");
});

test("the README badge and the newest changelog entry name the same release", () => {
  const md = read("README.md");
  assert.match(md, new RegExp(`badge/version-${VER.replace(/\./g, "\\.")}-`), "the version badge is stale");
  const newest = md.match(/## What's new in (\d+\.\d+\.\d+)/)?.[1];
  assert.equal(newest, VER, "the newest changelog entry is not this release");
});

test("no release is announced twice, and no release is a bare heading", () => {
  // 8.1.10 — `## What's new in 8.1.4` was immediately followed by `## What's new in 8.1.4` again, four releases
  // running (8.1.4, 8.1.7, 8.1.8, 8.1.9), because bump.py wrote the body file's own heading back under the heading
  // bump.mjs had inserted for it. Nothing noticed: this file read the first heading, matched it, and passed. The
  // front page of the repo said the same thing twice, four times over. A release is announced once, with a body.
  const md = read("README.md");
  const heads = [...md.matchAll(/^## What's new in (\d+\.\d+\.\d+)$/gm)].map(m => m[1]);
  const seen = new Set();
  assert.deepEqual(heads.filter(v => seen.has(v) || !seen.add(v)), [], "a release is announced twice");
  heads.forEach((v, i) => {
    const a = md.indexOf(`## What's new in ${v}`);
    const b = i + 1 < heads.length ? md.indexOf(`## What's new in ${heads[i + 1]}`, a) : md.length;
    assert.match(md.slice(a, b), /\*\*/, `the ${v} section is a heading with nothing under it`);
  });
});

test("no file hardcodes a cache key except the four that own it", () => {
  // 7.17.0 — boot.js carried `glass.css?v=pl-v162`, a key from release 6.x, in a string no test could see. With the
  // shell cache-first, a stale key is not a stale file, it is a file fetched from the network every time, for ever.
  // 8.1.14 — pages/changelog.js is generated from README.md and quotes old cache keys inside the release notes
  // ("boot.js carried `glass.css?v=pl-v162`"). It is not a hand-written literal that can go stale: it is a copy of
  // the README, and test/changelog.test.mjs fails the moment the copy stops matching the source.
  const OWN = ["pages/version.js", "pages/index.html", "pages/desk.html", "test/version.test.mjs", "scripts/bump.mjs", "pages/changelog.js"];
  const files = [...glob("pages", ""), ...glob("src", ""), ...glob("scripts", ""), ...glob("test", "")]
    .filter(f => /\.(?:js|mjs|html)$/.test(f) && !OWN.includes(f));
  for (const f of files) {
    const src = read(f);
    const hit = /pl-v\d+/.exec(src);
    assert.equal(hit, null, `${f} hardcodes ${hit && hit[0]}: it must come from version.js`);
  }
});

test("the service worker caches under the cache key, and imports it rather than copying it", () => {
  const sw = read("pages/sw.js");
  assert.match(sw, /import \{ V \} from "\.\/version\.js"/, "sw.js does not import the cache key");
  assert.match(sw, /const C = V;/, "sw.js caches under something other than V");
  assert.doesNotMatch(sw, /const C = "pl-v\d+"/, "sw.js has a second copy of the cache key");
  // and it is registered as a module worker, or those imports are a syntax error at runtime
  assert.match(read("pages/app.js"), /register\("sw\.js", \{ type: "module", updateViaCache: "none" \}\)/, "the service worker is registered as a classic script, or with imports a cache can answer");
});

test("every script and stylesheet tag in index.html carries the cache key", () => {
  const html = read("pages/index.html");
  // A modulepreload link must name the module exactly as the static import does, or the browser fetches it
  // twice — and two copies of core.js are two copies of L, so the shop page would price against the defaults.
  // Static imports are therefore never versioned, and neither are their preloads.
  for (const [, url, query] of html.matchAll(/<link rel="modulepreload" href="([^"]+)"(\?[^"]*)?/g)) {
    assert.equal(query, undefined, `${url} is preloaded with a query, but app.js imports it without one`);
  }
  const tags = [...html.matchAll(/<(?:script|link)[^>]*(?:src|href)="([^"]+?\.(?:js|css))([^"]*)"/g)]
    .filter(([whole, url]) => !/^https?:/.test(url) && !/modulepreload/.test(whole));
  // config.js is the one asset that must NOT be versioned: it is the file a fork edits to point at its own
  // worker, and a key baked into it would serve the previous deployment's URL.
  const config = tags.filter(([, url]) => url === "config.js");
  assert.equal(config.length, 1, "config.js is missing from index.html");
  assert.equal(config[0][2], "", "config.js carries a cache key, so editing it would not take effect");
  const keyed = tags.filter(([, url]) => url !== "config.js");
  assert.equal(keyed.length, 7, `expected 7 versioned entry-point tags in index.html, found ${keyed.length}`);
  for (const [, url, query] of keyed) {
    assert.equal(query, "?v=" + V, `${url} is tagged ${query || "with nothing"} in index.html`);
  }
});

test("every module loaded on demand carries the cache key", () => {
  const bad = [];
  for (const f of PAGES) {
    for (const arg of lazyImports(read("pages/" + f))) {
      if (!arg.startsWith("vq(")) bad.push(`pages/${f}: import(${arg})`);
    }
  }
  assert.deepEqual(bad, [], "a lazy import is named without a cache key:\n  " + bad.join("\n  "));
});

test("every module a page loads is in the app shell", () => {
  // static or lazy: a module the page needs and the shell does not hold is a blank screen offline
  const missing = new Set();
  for (const f of PAGES) {
    const src = read("pages/" + f);
    const files = [
      ...[...src.matchAll(/from "\.\/([^"]+)"/g)].map(m => m[1]),
      ...lazyImports(src).map(a => a.match(/["']\.\/([^"'?]+)["']/)?.[1]),
    ];
    for (const file of files) if (file && !SHELL.includes(file)) missing.add(`${f} -> ${file}`);
  }
  assert.deepEqual([...missing], [], "loaded but not in the app shell:\n  " + [...missing].join("\n  "));
});

test("the service worker's imports exist, and touch nothing a worker does not have", () => {
  const sw = read("pages/sw.js");
  const files = [...sw.matchAll(/^import .* from "\.\/([^"]+)"/gm)].map(m => m[1]).sort();
  assert.deepEqual(files, ["assets.js", "version.js"], "sw.js imports something unexpected");
  for (const f of files) {
    assert.ok(PAGES.includes(f), `pages/${f} is not a page module`);
    const src = read("pages/" + f);
    assert.doesNotMatch(src, /\b(document|window|localStorage|navigator)\b/, `pages/${f} touches a page global, and a service worker has none`);
  }
});

test("the precache stores bare names, and the worker matches them by path", () => {
  // The shell must stay bare: a statically imported module is fetched under the exact name its importer uses, and
  // two copies of core.js would be two copies of L. So the query is dropped at the cache, not at the list.
  for (const u of SHELL) assert.ok(!u.includes("?"), `${u} carries a query, but its importer does not`);
  const sw = read("pages/sw.js");
  assert.match(sw, /ignoreSearch: true/, "a ?v= request would miss the precached bare name");
  assert.match(sw, /c\.put\(key\(r\)/, "cache writes are not normalised to the path, so the two names never meet");
});

/* ---------- 8.1.4: a release that cannot be held back by a cache ---------- */

test("a new worker reads the new version.js, and the precache reads past the HTTP cache", () => {
  // The stuck shell. `C = V` only keeps an old build unreachable if the new worker actually reads the new version.js
  // and actually stores the new bytes. Both were assumptions: a module worker's own imports come from the HTTP cache
  // unless updateViaCache says otherwise, and `c.add()` / `fetch()` use the default cache mode too. A worker that
  // installed under the OLD cache name then left the shell cache-first on the previous build — reload after reload,
  // on a perfect connection.
  const app = read("pages/app.js"), sw = read("pages/sw.js"), hd = read("pages/_headers");
  assert.match(app, /register\("sw\.js", \{ type: "module", updateViaCache: "none" \}\)/, "the worker's imports are still served from the HTTP cache");
  for (const f of ["sw.js", "version.js", "assets.js"])
    assert.match(hd, new RegExp(`^/${f.replace(".", "\\.")}\n  Cache-Control: no-cache`, "m"), `_headers lets a browser answer /${f} from its own cache`);
  assert.match(sw, /new Request\(u, \{ cache: "reload" \}\)/, "the precache still stores whatever the HTTP cache hands it");
  assert.equal((sw.match(/c\.add\(fresh\(u\)\)/g) || []).length, 2, "one of the two precache passes does not go to the network");
});

test("a cache write is never a floating promise the worker can be stopped under", () => {
  // The navigation refresh ran as `caches.open(C).then(c => c.put(...))` with nothing holding the worker alive. When
  // the cached shell won the 2.5 s race, respondWith settled, Chrome stopped the worker, and the put died with it:
  // the cached index.html stayed at whichever release first installed it, for ever. waitUntil is what keeps the
  // worker alive for a write that outlives the response.
  const sw = read("pages/sw.js");
  assert.equal((sw.match(/caches\.open\(C\)\.then\(c => c\.put\(/g) || []).length, 2, "a cache write is back on a promise nothing waits for");
  // and the copy is taken before the cache opens: a body the page has already read cannot be cloned
  assert.equal((sw.match(/e\.waitUntil\(net\.then\(x => \{ if \(!x\.ok\) return; const y = x\.clone\(\); return caches\.open\(C\)\.then\(c => c\.put\(key\(r\), y\)\) \}\)/g) || []).length, 2, "a background refresh is not kept alive");
  assert.match(sw, /e\.waitUntil\(c\.put\(key\(r\), y\)\.catch/, "the code and stylesheet refresh is not kept alive");
});

test("a deploy does not delete the saved copy, and the saved copy is not hours old", () => {
  // activate deletes every cache that is not this release's — which included "pl-state", the one feed a phone can
  // still read on a dead line, so every deploy threw it away. The share cache got this guard in 6.17.0 and the state
  // cache was forgotten. And boot() was the only writer of it, so a phone left open all day showed the snapshot from
  // its last cold open: "Saved copy from 4 h ago" was the literal truth.
  const sw = read("pages/sw.js"), app = read("pages/app.js");
  assert.match(sw, /const STATE = "pl-state"/, "sw.js does not know the saved copy's cache by name");
  assert.match(sw, /x !== C && x !== SHARE && x !== STATE/, "the activate cleanup deletes the saved copy");
  assert.match(app, /const SCACHE = "pl-state"/, "app.js renamed its cache without renaming sw.js's guard");
  assert.match(app, /if \(Date\.now\(\) - snapAt > 30000\) \{ snapAt = Date\.now\(\); stateCache\.put\(d\) \}/, "refresh() does not keep the saved copy current");
});

test("a socket that dies without a close frame is noticed", () => {
  // `live` gates the 45 s fallback poll and only onclose clears it. A wifi/cellular handover, a carrier NAT idle
  // timeout or a phone asleep never sends a close frame, so the app sat on a connection that was gone, refreshed
  // once every 5 minutes, and showed a feed from minutes ago with nothing on screen to explain it.
  const app = read("pages/app.js"), hub = read("src/hub.js");
  assert.match(app, /ws\.send\("pl-ping"\)/, "the client never asks whether its socket is alive");
  assert.match(app, /const quiet = Date\.now\(\) - wsSeen;/, "nothing measures how long the room has been silent");
  // 8.1.5 — and it downgrades `live` rather than hanging up. Closing a healthy socket every 45 s is a reconnect
  // storm, and it was one: the header read "Reconnecting…" all day and the room was never actually the problem.
  assert.match(app, /if \(quiet > 45000\) \{\s*\n\s*if \(live\) \{ live = false; syncHead\(\) \}/, "a silent socket does not downgrade live, so the 45 s poll stays off");
  assert.match(app, /if \(quiet > 600000\) \{ try \{ ws\.close\(\) \} catch \(_\) \{ \} \}/, "nothing ever tries a fresh socket, or it tries one every 45 s");
  assert.match(app, /if \(e\.data === "pl-pong"\) return;/, "the keepalive would be parsed as an event");
  assert.match(hub, /setWebSocketAutoResponse\(new WebSocketRequestResponsePair\("pl-ping", "pl-pong"\)\)/, "the room does not answer the keepalive, so every ping wakes the Durable Object");
});
