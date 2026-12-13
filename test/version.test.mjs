// The release number and the cache key, checked against every place they are written.
//
// This is the one test that has to read source text, because the thing under test is the text: a no-build PWA
// names its own assets, and a stale name is the bug. Everything else about versioning is behaviour and lives in
// the module it belongs to.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { VER, V, vq } from "../pages/version.js";

const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const PAGES = readdirSync(new URL("../pages", import.meta.url)).filter(f => f.endsWith(".js"));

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

test("the service worker's cache name is the cache key", () => {
  assert.match(read("pages/sw.js"), new RegExp(`const C = "${V}";`), "sw.js caches under a different key");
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

test("every module loaded on demand is in the service worker's precache list", () => {
  const sw = read("pages/sw.js");
  const missing = new Set();
  for (const f of PAGES) {
    for (const arg of lazyImports(read("pages/" + f))) {
      const file = arg.match(/["']\.\/([^"'?]+)["']/)?.[1];
      if (file && !sw.includes(`"${file}"`)) missing.add(file);
    }
  }
  assert.deepEqual([...missing], [], "not precached: " + [...missing].join(", "));
});
