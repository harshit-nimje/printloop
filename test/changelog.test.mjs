// The release notes the app draws, and the door that opens them.
//
// pages/changelog.js is generated from README.md by scripts/changelog.mjs. A generated file that nothing checks is a
// file that rots on the first release somebody forgets, so the first test here is the whole point of the file: the
// committed copy must be byte-for-byte what the README generates today.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse, render, KEEP } from "../scripts/changelog.mjs";
import { CHANGELOG } from "../pages/changelog.js";
import { VER } from "../pages/version.js";

const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("pages/changelog.js is exactly what README.md generates", () => {
  assert.equal(read("pages/changelog.js"), render(parse(read("README.md"))),
    "the changelog is stale — run `node scripts/changelog.mjs`");
});

test("the newest entry is the release that is installed", () => {
  assert.equal(CHANGELOG[0]?.v, VER, "the sheet's first release is not the one running");
});

test("every release has something to say, and none of them is build detail", () => {
  assert.ok(CHANGELOG.length > 0, "the sheet is empty");
  assert.ok(CHANGELOG.length <= KEEP, `the sheet carries ${CHANGELOG.length} releases, more than KEEP`);
  for (const r of CHANGELOG) {
    assert.match(r.v, /^\d+\.\d+\.\d+$/, `${r.v} is not a release number`);
    assert.ok(r.blocks.length, `${r.v} has no blocks`);
    for (const b of r.blocks) {
      const text = b.li !== undefined ? b.li : b.p;
      assert.ok(typeof text === "string" && text.trim().length > 10, `${r.v} has an empty block`);
      // "**Version.** 8.1.12; the cache key moves to ..." is build detail, not news. The sheet's header already says
      // which release is installed.
      assert.ok(!/^\*\*Version\.\*\*/.test(text), `${r.v} still carries its cache key`);
    }
  }
});

test("a bullet that wrapped in the README is one bullet, not two", () => {
  // the parser's one real rule: the README hard-wraps at 120 columns, so most bullets span two or three lines
  const md = [
    "## What's new in 9.9.9",
    "",
    "**A summary.**",
    "",
    "- **A long one** that",
    "  wraps onto a second line.",
    "- **Another.**",
    "",
    "**Version.** 9.9.9; the cache key moves to `pl-vN`.",
    "",
  ].join("\n");
  const [r] = parse(md);
  assert.equal(r.v, "9.9.9");
  assert.deepEqual(r.blocks.map(b => (b.li ? "li" : "p")), ["p", "li", "li"], "the version line was not dropped");
  assert.match(r.blocks[1].li, /wraps onto a second line/, "a wrapped bullet was cut in half");
});

test("a release heading with nothing under it is not published", () => {
  const [r] = parse("## What's new in 9.9.9\n\n## What's new in 9.9.8\n\n**Something.**\n");
  assert.equal(r.v, "9.9.8", "an empty section was published");
});

test("the version line opens the notes, and the Pro joke is gone", () => {
  const app = read("pages/app.js"), css = read("pages/app.css");
  assert.match(app, /id: "pver"/, "the version line has no handle to hold");
  assert.match(app, /t = setTimeout\(\(\) => \{ cancel\(\); openChangelog\(\) \}, 600\)/, "the 600 ms hold is gone");
  // a long-press is not reachable from a keyboard, so the same door is a button that Enter or Space opens
  assert.match(app, /role: "button", tabindex: "0"/, "the version line is not focusable");
  assert.match(app, /if \(e\.key !== "Enter" && e\.key !== " "\) return;/, "Enter and Space do not open it");
  assert.match(app, /from "\.\/changelog\.js"/, "app.js does not import the generated notes");
  assert.match(read("pages/assets.js"), /"changelog\.js"/, "changelog.js is not in the app shell, so the sheet is empty offline");
  // code only: the comment above the hold says what the door used to be, and that note is worth keeping — it is
  // how the next reader learns that a paywall once lived here and why it went.
  const code = app.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  for (const dead of ["PrintLoop Pro", "pl-pro", "probadge", "openPro", "proPay", "confetti"])
    assert.ok(!code.includes(dead), `${dead} is still in app.js`);
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!rules.includes("probadge"), "the PRO badge rule is still in app.css");
  assert.ok(!rules.includes(".confetti"), "the confetti rules are still in app.css");
});
