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
//   node scripts/migrate.mjs --baseline # record every file on disk as already applied, run none of them
//   node scripts/migrate.mjs --ci       # what the deploy workflow runs, before the worker goes out (see below)
//
// --baseline is for a database that was migrated by hand before there was a ledger. Several of the old files are
// not idempotent (ALTER TABLE cannot be re-run), so the ledger must be told "these already happened" once, by a
// person who knows they did. Until then --ci applies nothing, says so in the workflow log, and lets the deploy go on:
// the worker still adds its own columns (src/schema.js), so an unbaselined database is slower to fix, not broken.
//
// A migration that fails stops the run: the rest are not applied on top of a half-migrated table.
import { readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const DB = "printloop";
const args = process.argv.slice(2);
const local = args.includes("--local"), dry = args.includes("--dry"), ci = args.includes("--ci"), baseline = args.includes("--baseline");
const where = local ? "--local" : "--remote";
// 6.20.7 — the pinned copy, run by the node already running this file. `npx` was wrong twice: on Windows the
// command is `npx.cmd` and Node does not append the extension without a shell, so every run died with
// `spawnSync npx ENOENT`; and npx would download a wrangler if the local one were missing, which is not the
// version CI deploys with. No shell also keeps the SQL in --command out of cmd.exe's quoting rules.
const WRANGLER = join(dirname(fileURLToPath(import.meta.url)), "..", "node_modules", "wrangler", "bin", "wrangler.js");

function wrangler(argv, { json = false } = {}) {
  const out = execFileSync(process.execPath, [WRANGLER, "d1", "execute", DB, where, ...argv, ...(json ? ["--json"] : [])],
    { encoding: "utf8", stdio: json ? ["ignore", "pipe", "inherit"] : "inherit" });
  return out;
}
function rows(out) {
  // wrangler --json prints one array per statement: [{ results: [...], success: true, meta: {...} }]
  try { const j = JSON.parse(out); return (Array.isArray(j) ? j[0] : j).results || [] } catch { return [] }
}

const note = (level, msg) => console.log(ci ? `::${level}::${msg}` : msg);
let done;
if (ci) {
  // read-only probe first: never create the ledger from CI, because an empty ledger means "replay everything"
  try { done = new Set(rows(wrangler(["--command", "SELECT name FROM pl_migrations"], { json: true })).map(r => r.name)) }
  catch { note("warning", "no migration ledger (or no D1 access for this token): nothing applied. Run `npm run db:migrate -- --baseline` once."); process.exit(0) }
  if (!done.size) { note("warning", "the migration ledger is empty: nothing applied. Run `npm run db:migrate -- --baseline` once."); process.exit(0) }
} else {
  wrangler(["--command", "CREATE TABLE IF NOT EXISTS pl_migrations(name TEXT PRIMARY KEY, at INTEGER NOT NULL)"]);
  done = new Set(rows(wrangler(["--command", "SELECT name FROM pl_migrations"], { json: true })).map(r => r.name));
}

const files = readdirSync(new URL("../", import.meta.url))
  .filter(f => /^migrate-.*\.sql$/.test(f))
  .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));

const todo = files.filter(f => !done.has(f));
console.log(`${files.length} migrations on disk · ${done.size} recorded · ${todo.length} to run${local ? " (local)" : ""}`);
if (!todo.length) process.exit(0);
for (const f of todo) console.log("  +", f);
if (dry) { console.log("--dry: nothing applied"); process.exit(0); }
if (baseline) {
  for (const f of todo) wrangler(["--command", `INSERT OR REPLACE INTO pl_migrations(name, at) VALUES('${f}', ${Date.now()})`]);
  console.log(`\n✓ baseline: ${todo.length} recorded as applied, none run.`);
  process.exit(0);
}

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
