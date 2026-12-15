#!/usr/bin/env node
// bump.mjs — one release, every place it is written.
//
//   node scripts/bump.mjs 6.16.2          the cache key goes up by one: pl-v169 -> pl-v170
//   node scripts/bump.mjs 6.16.2 pl-v200  or name the key yourself
//
// It rewrites the four files that hold a literal, drops a changelog skeleton into README.md, and prints what it
// touched. `npm test` then proves they agree (test/version.test.mjs).
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const rd = (p) => readFileSync(join(root, p), "utf8");
const wr = (p, s) => writeFileSync(join(root, p), s);

const [ver, keyArg] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+$/.test(ver || "")) {
  console.error("usage: node scripts/bump.mjs <major.minor.patch> [pl-vN]");
  process.exit(2);
}

const cur = rd("pages/version.js").match(/export const V = "(pl-v(\d+))"/);
if (!cur) { console.error("pages/version.js has no V — refusing to guess the cache key"); process.exit(1); }
const oldV = cur[1], oldVer = rd("pages/version.js").match(/export const VER = "([\d.]+)"/)?.[1];
const V = keyArg || `pl-v${Number(cur[2]) + 1}`;
if (!/^pl-v\d+$/.test(V)) { console.error(`not a cache key: ${V}`); process.exit(2); }

const touched = [];
const sub = (file, from, to, all = false) => {
  const s = rd(file);
  const n = all ? s.split(from).length - 1 : s.includes(from) ? 1 : 0;
  if (!n) { console.error(`  ! ${file}: "${from}" not found`); return; }
  wr(file, all ? s.split(from).join(to) : s.replace(from, to));
  touched.push(`${file}  ${from} -> ${to}${all && n > 1 ? `  (${n}x)` : ""}`);
};

// 1. the one module that holds both numbers
sub("pages/version.js", `export const VER = "${oldVer}";`, `export const VER = "${ver}";`);
sub("pages/version.js", `export const V = "${oldV}";`, `export const V = "${V}";`);
// 2. package.json — the release a tool reads
sub("package.json", `"version": "${oldVer}"`, `"version": "${ver}"`);
// 3. the README badge (the tests badge is the workflow badge now: a number nobody can keep true is worse than a status)
sub("README.md", `badge/version-${oldVer}-`, `badge/version-${ver}-`);
// 4. index.html — every entry-point tag
sub("pages/index.html", `?v=${oldV}`, `?v=${V}`, true);
// 7.1.0 — the shop desk is its own page, with its own three tags. Same rule: a deploy that changes desk.js and
// leaves a cached one on the counter is the failure this file exists to stop.
sub("pages/desk.html", `?v=${oldV}`, `?v=${V}`, true);
// 5. the service worker — nothing to rewrite, and this is the point: sw.js does `const C = V` off its import, and
// test/version.test.mjs fails if a literal ever comes back. The step here used to look for `const C = "pl-vN"`, so it
// warned "not found" on every run from 6.17.0 (when the literal was removed) until 6.20.8.

// 6. a changelog skeleton, above the newest entry, so the release cannot ship unrecorded
const md = rd("README.md");
const newest = md.match(/^## What's new in /m);
if (newest) {
  const skeleton = `## What's new in ${ver}\n\n**One line on what changed, then the why.**\n\n- **What** — and what it costs the reader.\n\n**Version.** ${ver}; the cache key moves to \`${V}\`.\n\n`;
  wr("README.md", md.slice(0, newest.index) + skeleton + md.slice(newest.index));
  touched.push(`README.md  new "What's new in ${ver}" section`);
} else {
  console.error("  ! README.md has no \"What's new in\" heading to insert above");
}

console.log(`bumped ${oldVer} -> ${ver}, ${oldV} -> ${V}`);
for (const t of touched) console.log("  " + t);
console.log("\nnext: fill in the changelog, then npm test");
