// Self-hosted PrintLoop: the same src/worker.js, run by Miniflare (the local Workers runtime wrangler uses) instead
// of Cloudflare. D1, KV, R2 and the Hub Durable Object are kept on disk under DATA; pages/ is served from the same
// origin, so the front end needs no API URL. One process, one port.
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { cpSync, readFileSync, writeFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = process.env.DATA_DIR || join(ROOT, ".selfhost");
const PORT = +(process.env.PORT || 7420);
const URL_ = (process.env.PUBLIC_URL || `http://localhost:${PORT}`).replace(/\/$/, "");

// The settings the worker reads (wrangler.toml [vars] and its secrets). Only what is set is passed on.
const KEYS = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_DRIVE_CLIENT_ID", "REQUIRE_HD", "DESK_PIN", "SHOP_UPI",
  "SHOP_NAME", "BREVO_API_KEY", "MAIL_FROM", "GMAIL_REFRESH_TOKEN", "GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "MJ_KEY",
  "MJ_SECRET", "TURN_KEY_ID", "TURN_KEY_TOKEN", "VAPID_PUBLIC", "VAPID_PRIVATE", "VAPID_SUB", "WORKER_ALERT_TO",
  "DEV_OTP", "DEV_OTP_HOST"];
const bindings = { ALLOW_ORIGIN: URL_ };
for (const k of KEYS) if (process.env[k]) bindings[k] = process.env[k];
if (bindings.GOOGLE_CLIENT_ID) bindings.OAUTH_REDIRECT = URL_ + "/auth/callback";

// pages/ with the API pointed at this origin. A copy, so the repo's config.js (the Cloudflare one) is untouched.
const site = mkdtempSync(join(tmpdir(), "printloop-site-"));
cpSync(join(ROOT, "pages"), site, { recursive: true });
writeFileSync(join(site, "config.js"), "window.PL = { API: location.origin };\n");

// The worker and every file it imports, found by following its relative imports (it reaches into pages/ for the
// shared pricing and rules). Miniflare does not walk imports outside the script's folder on its own.
const modules = [], seen = new Set();
(function walk(f) {
  if (seen.has(f)) return; seen.add(f);
  const code = readFileSync(f, "utf8");
  modules.push({ type: "ESModule", path: f, contents: code });
  for (const m of code.matchAll(/(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g)) walk(join(dirname(f), m[1]));
})(join(ROOT, "src/worker.js"));

mkdirSync(DATA, { recursive: true });
const mf = new Miniflare(convertV4MiniflareOptions({
  host: "0.0.0.0", port: PORT,
  resourcePersistencePath: DATA,
  modulesRoot: ROOT, modules,
  compatibilityDate: readFileSync(join(ROOT, "wrangler.toml"), "utf8").match(/compatibility_date\s*=\s*"([^"]+)"/)[1],
  bindings,
  d1Databases: { DB: "printloop" },
  kvNamespaces: { FILES: "files" },
  r2Buckets: { R2: "files" },   // on Cloudflare R2 needs a card; here it is just a folder, so print bytes go there
  durableObjects: { HUB: "Hub" },
  assets: { directory: site, routerConfig: { has_user_worker: true } },
}));
await mf.ready;

// The tables. Every statement is IF NOT EXISTS, so this runs on every start; the worker adds newer columns itself.
const db = await mf.getD1Database("DB");
const sql = readFileSync(join(ROOT, "schema.sql"), "utf8").replace(/--.*$/gm, "");
await db.batch(sql.split(";").map(s => s.trim()).filter(Boolean).map(s => db.prepare(s)));

// DATA/roster.csv (email,class,batch per line) is loaded on every start. Emailed codes only go to addresses in the
// roster or already signed up, so without Google sign-in this is how the first students get in.
try {
  const rows = readFileSync(join(DATA, "roster.csv"), "utf8").split(/\r?\n/).map(l => l.split(",").map(s => s.trim()))
    .filter(([e, g]) => e && g && e.includes("@"));
  if (rows.length) await db.batch(rows.map(([e, g, b]) =>
    db.prepare("INSERT OR REPLACE INTO roster(email,gid,batch) VALUES(?,?,?)").bind(e.toLowerCase(), g, b ? +b : null)));
  console.log(`roster.csv: ${rows.length} rows`);
} catch (e) { if (e.code !== "ENOENT") throw e }

// wrangler.toml's two crons: every minute (To-Do rules) and :17 hourly (the sweep).
const worker = await mf.getWorker();
const tick = async () => {
  const now = new Date();
  for (const cron of now.getUTCMinutes() === 17 ? ["* * * * *", "17 * * * *"] : ["* * * * *"])
    await worker.scheduled({ cron, scheduledTime: now }).catch(e => console.error("cron", cron, e && e.message));
};
setTimeout(() => { tick(); setInterval(tick, 60_000); }, 60_000 - Date.now() % 60_000);

console.log(`PrintLoop on ${URL_} (port ${PORT}), data in ${DATA}`);
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, async () => { await mf.dispose(); process.exit(0); });
