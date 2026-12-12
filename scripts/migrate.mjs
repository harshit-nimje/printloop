#!/usr/bin/env node
// Apply every migration this database has not seen, in filename order, and record it.
//
// The fifteen `migrate-*.sql` files were run by hand, which is fine until it is not: a file gets skipped, run
// twice, or run against the wrong database, and nothing says which of them the live D1 has actually had. This
// script keeps the files exactly where they are (they are the record of what was applied, and rewriting them would
// lose that) and adds the one thing they were missing — a ledger.
//
//   node scripts/migrate.mjs            # against the deployed database
//   node scripts/migrate.mjs --local    # against the local dev database
//   node scripts/migrate.mjs --dry      # say what would run, change nothing
//
// A migration that fails stops the run: the rest are not applied on top of a half-migrated table.
import { readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";

const DB = "printloop";
const args = process.argv.slice(2);
const local = args.includes("--local"), dry = args.includes("--dry");
const where = local ? "--local" : "--remote";

function wrangler(argv, { json = false } = {}) {
  const out = execFileSync("npx", ["wrangler", "d1", "execute", DB, where, ...argv, ...(json ? ["--json"] : [])],
    { encoding: "utf8", stdio: json ? ["ignore", "pipe", "inherit"] : "inherit" });
  return out;
}
function rows(out) {
  // wrangler --json prints one array per statement: [{ results: [...], success: true, meta: {...} }]
  try { const j = JSON.parse(out); return (Array.isArray(j) ? j[0] : j).results || [] } catch { return [] }
}

wrangler(["--command", "CREATE TABLE IF NOT EXISTS pl_migrations(name TEXT PRIMARY KEY, at INTEGER NOT NULL)"]);
const done = new Set(rows(wrangler(["--command", "SELECT name FROM pl_migrations"], { json: true })).map(r => r.name));

const files = readdirSync(new URL("../", import.meta.url))
  .filter(f => /^migrate-.*\.sql$/.test(f))
  .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));

const todo = files.filter(f => !done.has(f));
console.log(`${files.length} migrations on disk · ${done.size} recorded · ${todo.length} to run${local ? " (local)" : ""}`);
if (!todo.length) process.exit(0);
for (const f of todo) console.log("  +", f);
if (dry) { console.log("--dry: nothing applied"); process.exit(0); }

for (const f of todo) {
  console.log("→ applying", f);
  try {
    wrangler(["--file", new URL("../" + f, import.meta.url).pathname]);
  } catch (e) {
    console.error(`\n✗ ${f} failed. Nothing after it was applied.`);
    console.error("  Read the error above, fix the file (or apply the missing statement by hand), then run again.");
    process.exit(1);
  }
  const at = Date.now();
  wrangler(["--command", `INSERT OR REPLACE INTO pl_migrations(name, at) VALUES('${f}', ${at})`]);
}
console.log(`\n✓ ${todo.length} applied. ${files.length} on disk, all recorded.`);
