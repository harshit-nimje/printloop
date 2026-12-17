// The contract between pj() (src/jobs.js) and the page.
//
// Nothing else in this repo checks it: pj() builds a 27-field object by hand and pages/app.js reads those fields by
// name in forty places, so a field that stops being sent is invisible — the client reads undefined and draws a
// blank line, a countdown that never ends, or a cap that never shows. This is the cheapest test that closes it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JOB_WIRE } from "../pages/core.js";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const worker = read("src/jobs.js");   // pj() lives with the rest of the job model
// 7.25.0 — the parameter is `meId`, not `me`: it is the viewer's USER ID. It used to be named `me`, and one call
// site passed the whole user object because of it. The name is the contract now, so this test holds it.
const pjLine = worker.match(/export const pj = \(r, meId\) =>[\s\S]*?\n/)?.[0];
assert.ok(pjLine, "pj() no longer takes (row, meId) — the field contract this file checks cannot be read");

test("JOB_WIRE has no duplicates, and pj() sends exactly it", () => {
  assert.equal(new Set(JOB_WIRE).size, JOB_WIRE.length, "JOB_WIRE names a field twice");
  // every key pj() builds, as `name:` at the top level of the returned object literal
  // split the returned object literal into its parts, at the top level only, then take each key — `name: value`
  // or the shorthand `name` that pj() uses for `pays` and `done`
  const body = pjLine.slice(pjLine.indexOf("({") + 2, pjLine.lastIndexOf("})"));
  const parts = []; let depth = 0, cur = "";
  for (const ch of body) {
    if ("([{".includes(ch)) depth++;
    if (")]}".includes(ch)) depth--;
    if (ch === "," && !depth) { parts.push(cur); cur = ""; continue }
    cur += ch;
  }
  parts.push(cur);
  const sent = new Set(parts.map(p => p.slice(0, p.includes(":") ? p.indexOf(":") : undefined).trim()).filter(Boolean));
  for (const f of JOB_WIRE) assert.ok(sent.has(f), `pj() does not send "${f}" any more, and the client still reads it`);
  for (const f of sent) assert.ok(JOB_WIRE.includes(f), `pj() sends "${f}", which is not in JOB_WIRE`);
});

test("every field on the wire is actually read by the client", () => {
  // the other direction: a field nobody reads is a field that can quietly rot
  const client = ["app", "shop", "core", "ledger", "todo", "rules"].map(f => read(`pages/${f}.js`)).join("\n");
  const unused = JOB_WIRE.filter(f => !new RegExp(`\\.${f}\\b`).test(client));
  assert.deepEqual(unused, [], `sent to the client and never read:\n  ${unused.join("\n  ")}`);
});
