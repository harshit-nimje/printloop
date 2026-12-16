// Self-hosted PrintLoop: the same src/worker.js, run by Miniflare (the local Workers runtime wrangler uses) instead
// of Cloudflare. D1, KV, R2 and the Hub Durable Object are kept on disk under DATA; pages/ is served from the same
// origin, so the front end needs no API URL. One process, one port.
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { cpSync, readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import http from "node:http";
import net from "node:net";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = process.env.DATA_DIR || join(ROOT, ".selfhost");
const PORT = +(process.env.PORT || 7420);
const URL_ = (process.env.PUBLIC_URL || `http://localhost:${PORT}`).replace(/\/$/, "");
const HOST = new URL(URL_).host;
// "1" when the only way in is a proxy or tunnel you run: its CF-Connecting-IP / X-Forwarded-For is then believed.
const TRUST = process.env.TRUST_PROXY === "1";

// The settings the worker reads (wrangler.toml [vars] and its secrets). Only what is set is passed on.
const KEYS = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_DRIVE_CLIENT_ID", "REQUIRE_HD", "DESK_PIN", "SHOP_UPI",
  "SHOP_NAME", "BREVO_API_KEY", "MAIL_FROM", "GMAIL_REFRESH_TOKEN", "GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "MJ_KEY",
  "MJ_SECRET", "TURN_KEY_ID", "TURN_KEY_TOKEN", "VAPID_PUBLIC", "VAPID_PRIVATE", "VAPID_SUB", "WORKER_ALERT_TO",
  "DEV_OTP", "DEV_OTP_HOST"];
const bindings = { ALLOW_ORIGIN: URL_ };
for (const k of KEYS) if (process.env[k]) bindings[k] = process.env[k];
if (bindings.GOOGLE_CLIENT_ID) bindings.OAUTH_REDIRECT = URL_ + "/auth/callback";

// pages/ with the API pointed at this origin. A copy, so the repo's config.js (the Cloudflare one) is untouched.
// One fixed folder per port, emptied first, so restarts do not pile copies up in /tmp.
const site = join(tmpdir(), `printloop-site-${PORT}`);
rmSync(site, { recursive: true, force: true });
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
  host: "127.0.0.1", port: 0,   // only the front server below talks to it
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
const up = await mf.ready;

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
    db.prepare("INSERT OR REPLACE INTO roster(email,gid,batch) VALUES(?,?,?)").bind(e.toLowerCase(), g, Number.isInteger(+b) && b ? +b : null)));
  console.log(`roster.csv: ${rows.length} rows`);
} catch (e) { if (e.code !== "ENOENT") throw e }

// wrangler.toml's two crons: every minute (To-Do rules) and :17 hourly (the sweep).
const worker = await mf.getWorker();
// Each run books the next one a second into the next minute: no drift, no overlap, no skipped :17.
const next = () => setTimeout(tick, 61_000 - Date.now() % 60_000);
const tick = async () => {
  const now = new Date();
  for (const cron of now.getUTCMinutes() === 17 ? ["* * * * *", "17 * * * *"] : ["* * * * *"])
    await worker.scheduled({ cron, scheduledTime: now }).catch(e => console.error("cron", cron, e && e.message));
  next();
};
next();

// The front server. Miniflare believes whatever CF-Connecting-IP a client sends and builds the request URL from the
// client's Host header; on Cloudflare the edge sets both. Here this does: the rate limits (desk PIN, sign-in codes)
// key on the real address, and Host is always PUBLIC_URL's, so a spoofed "Host: localhost" cannot unlock DEV_OTP.
const ipOf = req => {
  const fwd = TRUST && (req.headers["cf-connecting-ip"] || String(req.headers["x-forwarded-for"] || "").split(",").pop().trim());
  return fwd || String(req.socket.remoteAddress || "0").replace(/^::ffff:/, "");
};
const headersOf = req => ({ ...req.headers, host: HOST, "cf-connecting-ip": ipOf(req) });
// A body goes up only after the worker asks for it (Expect: 100-continue). The worker often answers before reading the
// body (signed out, 413, 429); with the body already streaming, that answer was lost to EPIPE and became a 502.
const front = http.createServer((req, res) => {
  const body = +req.headers["content-length"] > 0 || "transfer-encoding" in req.headers;
  const h = headersOf(req); delete h.expect;
  if (body) h.expect = "100-continue";
  let sent = false;
  const p = http.request({ host: up.hostname, port: up.port, method: req.method, path: req.url, headers: h }, r => {
    if (body && !sent) req.resume();   // answered without the body: let the client finish sending it into the void
    res.writeHead(r.statusCode, r.rawHeaders); r.pipe(res);
  });
  p.on("continue", () => { sent = true; req.pipe(p); });
  p.on("error", () => { if (!res.headersSent) res.writeHead(502); res.end(); });
  res.on("close", () => p.destroy());   // the client went away mid-upload or mid-download: so does the request
  if (!body) p.end();
});
// WebSockets (the live board, Share signalling): pass the upgrade on byte for byte, with the same two headers fixed.
front.on("upgrade", (req, sock, head) => {
  const u = net.connect(+up.port, up.hostname, () => {
    u.write(`${req.method} ${req.url} HTTP/1.1\r\n` + Object.entries(headersOf(req)).map(([k, v]) => `${k}: ${v}`).join("\r\n") + "\r\n\r\n");
    if (head.length) u.write(head);
    sock.pipe(u).pipe(sock);
  });
  const end = () => { u.destroy(); sock.destroy(); };
  u.on("error", end); sock.on("error", end);
});
await new Promise(ok => front.listen(PORT, "0.0.0.0", ok));

console.log(`PrintLoop on ${URL_} (port ${PORT}), data in ${DATA}`);
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, async () => { front.close(); await mf.dispose(); rmSync(site, { recursive: true, force: true }); process.exit(0); });
