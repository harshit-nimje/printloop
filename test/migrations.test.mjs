// 6.10.0 — one source of truth for the schema.
//
// There are fifteen `migrate-*.sql` files, they are run by hand, and the worker also adds a few columns at runtime.
// That is three places a schema change can go wrong, and no way to tell which database has what. It cannot be
// collapsed to one place without rewriting history (those files are the record of what was already applied to the
// live database), but it can be made safe: schema.sql is the target, every migration is a step that has to land
// there, and this test fails when one does not.
//
// It reads statements, not text: `ALTER TABLE jobs ADD COLUMN pp INTEGER` is satisfied by `pp INTEGER` sitting
// inside `CREATE TABLE jobs(...)` in schema.sql, which is what actually happens.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const schema = read("schema.sql");
const strip = (s) => s.replace(/--[^\n]*/g, "");           // a commented-out statement is not a statement
const oneLine = (s) => s.replace(/\s+/g, " ").trim();

// CREATE TABLE x(...) bodies, so an ADD COLUMN can be looked for inside its table
const tables = {};
for (const m of schema.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)\s*\(([\s\S]*?)\);/g)) tables[m[1]] = m[2];
assert.ok(Object.keys(tables).length >= 10, "the schema parser found almost nothing, so this proves nothing");

const files = readdirSync(new URL("../", import.meta.url)).filter((f) => /^migrate-.*\.sql$/.test(f)).sort();
assert.ok(files.length >= 10, `only ${files.length} migrations found`);

const missing = [];
for (const f of files) {
  const sql = strip(read(f));
  for (const m of sql.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/gi)) {
    if (!tables[m[1]]) missing.push(`${f}: table ${m[1]} is not in schema.sql`);
  }
  for (const m of sql.matchAll(/CREATE (?:UNIQUE )?INDEX IF NOT EXISTS (\w+)/gi)) {
    if (!new RegExp(`CREATE (UNIQUE )?INDEX IF NOT EXISTS ${m[1]}\\b`).test(schema)) missing.push(`${f}: index ${m[1]} is not in schema.sql`);
  }
  for (const m of sql.matchAll(/ALTER TABLE (\w+) ADD COLUMN (\w+)/gi)) {
    const body = tables[m[1]];
    if (!body) { missing.push(`${f}: ALTER on ${m[1]}, and schema.sql has no such table`); continue }
    if (!new RegExp(`\\b${m[2]}\\b`).test(body)) missing.push(`${f}: ${m[1]}.${m[2]} was added by a migration and never reached schema.sql`);
  }
}

test("every migration lands in schema.sql", () => {
  assert.deepEqual(missing, [], `schema.sql has drifted from the migrations:\n  ${missing.join("\n  ")}`);
});

test("the migrations are applied in the order their names imply", () => {
  // v2.10 sorting before v2.9 is the classic way a hand-run set goes wrong
  const key = (f) => (f.match(/v(\d+)\.(\d+)/) || []).slice(1).map(Number);
  const named = files.filter((f) => /v\d+\.\d+/.test(f));
  const sorted = [...named].sort((a, b) => { const [a1, a2] = key(a), [b1, b2] = key(b); return a1 - b1 || a2 - b2 });
  assert.deepEqual(named, sorted, "a migration sorts out of order, so a hand-run set applied alphabetically is wrong");
  // and no two claim the same version
  const seen = new Map();
  for (const f of named) { const v = key(f).join("."); assert.ok(!seen.has(v), `${f} and ${seen.get(v)} are both v${v}`); seen.set(v, f) }
});

test("the columns the worker adds at runtime are in schema.sql too", () => {
  // ensurePp/visCol/sizeCol/editedCol exist so an older database keeps working. They are not a second schema —
  // they are the same columns, and a fresh database gets them from schema.sql.
  // 6.17.2 — the lazy ALTERs live in one place now (src/schema.js), not scattered through the worker
  const worker = read("src/schema.js");
  const cols = [...worker.matchAll(/ALTER TABLE (\w+) ADD COLUMN (\w+)/g)];
  assert.ok(cols.length >= 3, `the runtime ALTERs are gone from the worker (${cols.length}) — did they move?`);
  const bad = [];
  for (const [, t, c] of cols) {
    const body = tables[t];
    if (!body || !new RegExp(`\\b${c}\\b`).test(body)) bad.push(`${t}.${c}`);
  }
  assert.deepEqual(bad, [], `the worker adds columns schema.sql does not have: ${bad.join(", ")}`);
});
