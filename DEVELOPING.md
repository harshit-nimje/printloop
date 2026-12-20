# PrintLoop for developers

How it works, how to run it and how to deploy it. The short version is on the [README](README.md).

## The flow

1. **Sign in** with the `@student.sfit.ac.in` Google account → name, UPI, branch, year, div. No mail,
   no code to type, device stays signed in for a year.
2. **Post a file** — stored in KV until its job is deleted (3 days past due), or the moment everyone has paid.
   12 h past due the owner gets **Remove** or **Renew** (due again in 24 h); 3 days past due an untaken
   print is deleted with its file. Classmates see overdue prints folded under "Overdue".
3. **Anyone in the class can preview** a posted file before taking it.
4. **A runner takes jobs** (atomic claim, no double-take, Rs 200 cap) and taps *Send to PC*, then scans the QR on the shop PC (or types its six digits).
5. **Pair with the shop PC** — the PC shows a QR and six digits, the phone scans or types them. Files
   stream phone → PC over WebRTC; the server only relays the handshake.
6. **Shop tab** — add sheets and header pages to the cart; the bar above the dock sends the order to
   the group, priced on the server from the same item list the page renders.
8. **A claim is a loan, not a deed** — 30 minutes to finish, then the job goes back to the group.
   Once printed it stays with the runner until it is paid, however long collection takes.
9. **Job done → Received → Pay** with UPI (opens the app, confirm unlocks after returning) or cash.

## What each person sees

**A student posting work**
- One tap from the feed, preview before anyone accepts, live status, a receipt when it's paid.

**A runner heading to the xerox**
- A run page that shows every job, the pages and the money they're fronting against the Rs 200 cap.
- One batch call per action instead of one request per job.
- The 30-minute clock is visible on every card, turning urgent under five minutes.

**The shop PC (`/#shoppc`)** — and the counter's own screen, `/desk.html`
- No account: the PC reserves a code, shows it as a QR **and** six digits, and waits. The runner's phone
  scans or types it; one direction only, the phone never shows a code.
- Files arrive with owner, pages, copies and colour on each card. Per file: copies stepper, page range,
  **Print** (copies and range are baked into a fresh PDF; colour and 2-sided are the printer driver's).
  "Print all" merges the lot. "Clear · next runner" gets a fresh code; it also happens after 10 minutes.
- **Preview** shows each file exactly as it will print (copies and range applied); Word and Excel as sent.
- **Class feed** switches to the class page in the same tab and back with **Shop PC**; the code, the room
  and the received files stay. The PC needs no account: the class side just asks to sign in, with a way back.

**Everyone**
- **Tools** (10, all client-side): fit on sheet, merge, pick pages, remove pages, rotate, page
  numbers, watermark, images → PDF, clean scan, passport photos.
- **Leaderboard** — pages carried and money collected, per classmate. Paid jobs are deleted a day after
  the last payment, so it only counts jobs still in the database.

## Money rules

One source: `bill()` in `pages/core.js`, imported by `src/jobs.js`, so the screen and the recorded
amount cannot drift.

| | |
|---|---|
| Original print | Rs 3/page B&W, Rs 5/page colour |
| Extra copies and +1s | Rs 2/page B&W, Rs 5 colour (one side = one page) |
| Runner fee | Rs 3, charged to the owner only |
| Shop order | the cart total, priced on the server from `ITEMS` in `pages/core.js` |

## Schema changes

`npm run db:migrate` applies every `migrate-*.sql` this database has not seen, in order, and records it in
`pl_migrations` (`--local` for the dev database, `--dry` to see the list). `test/migrations.test.mjs` still holds the
other half: every migration has to land in `schema.sql`.

The deploy workflow runs `node scripts/migrate.mjs --ci` **before** the worker goes out. It applies only what the
ledger has not seen, and it does nothing until the ledger exists: several old files cannot be re-run, so a person has
to say once that they already happened. For the live database, once:

```
npm run db:migrate -- --baseline     # records every file on disk as applied, runs none of them
```

After that, a new `migrate-vX.Y.Z.sql` merged to `main` is applied by CI ahead of the code that needs it. (The API token
CI uses needs D1 Edit; without it the step warns and skips, it does not block the deploy.)

The script runs `node_modules/wrangler/bin/wrangler.js` through the node already running it, so it is the version
`npm ci` pinned and the same path on Windows. It used to call `npx`, which on Windows is `npx.cmd` — a name
`execFileSync` does not find without a shell, so the baseline could only be run from Linux. If the baseline reports
"no migration ledger (or no D1 access for this token)", check `CLOUDFLARE_API_TOKEN` has D1 Edit before anything else.

## Files

Print bytes go through `src/files.js`, which uses R2 when the `R2` binding exists and KV when it does not. Small
state (OAuth state, login handoff, Drive tokens) is always KV.

## API

| Route | What it does |
|---|---|
| `GET /api/config` | version, sign-in mode, branches/years/divisions, limits |
| `GET /api/health` | checks D1, KV and the Durable Object in one call |
| `POST /api/err` | public, 30/h/IP. A client crash as `text/plain`; logged as `client-error`, never stored |
| `POST /api/auth/google/start` · `/callback` · `POST /api/auth/exchange` | college Google sign-in with PKCE, single-use handoff code |
| `POST /api/otp` · `POST /api/verify` | email-code fallback (Brevo → Gmail API → Mailjet), only for addresses already in `users` or `roster`; 90-day session, same as Google |
| `PUT /api/profile` · `GET /api/profile` | name, UPI, class and batch (checked against the roster, then fixed); your own numbers |
| `POST /api/profile/change` · `/api/admin/changes` | class/batch change request, one a month; admins approve |
| `GET /api/state` · `GET /api/leaderboard` | the feed (LIMIT 300) and the totals |
| `POST /api/jobs` · `POST /api/jobs/batch` | post a file or a shop order; take/release/printed in one call |
| `GET /api/jobs/:id/file` | group- and batch-scoped read, which is what makes preview-before-accept possible |
| `POST /api/pair` | public, 30/h/IP. The shop PC reserves a code (10 min, owner NULL) |
| `GET /api/pair?code=` | public, 3000/h/IP. `{peers, exp}`: sockets in that room (PC included) |
| `POST /api/drops` | the runner shares a run. With `pair` it adopts the PC's code (409 if taken or dead); without, it mints one |
| `POST /api/ws-ticket` | 2-minute ticket so the session token never sits in a socket URL |
| `GET /api/ice` | STUN, plus TURN credentials when configured |
| `POST /api/logout` | deletes the session row |

Uploads are sniffed by magic bytes — a renamed `.exe` is refused with 415. A PDF's page count is
also read on the server, so a 100-page file can't be posted as `pages: 1`.

## Architecture

```
src/worker.js        the entry: CORS, who is signing in, the `c` bag, the route order, sign-in helpers
src/routes/*.js      the routes, by who may call them (public, desk, shop, profile, state, files, jobs)
src/jobs.js          the job model: create, edit, take/release/printed/paid (actOn), pj(), the money helpers
src/cron.js          both crons: To-Do rules and reminders every minute; sweeps, files, watchdog hourly
src/hub.js           the Durable Object that holds the sockets, and hubPing()
src/mail.js          the free email senders, tried in turn
src/todo.js          the To-Do room (its own router, mounted at /api/todo)
schema.sql           tables (idempotent) — run on a fresh database
migrate-v2.2/3/4/5.sql one-off upgrades for an existing database
pages/index.html     shell + CSS
pages/ui.js          ~60-line patch-in-place renderer (h / patch / mount / list)
pages/app.js         feed, sheets, run, checkout
pages/core.js        pure rules — imported by the browser *and* the worker
pages/shop.js        the shop PC end (loads on #shoppc, a layer over the class app)
pages/desk.html      the counter's own screen: prepaid orders, one merged batch per class (7.3.0)
pages/tools.js       the 10 PDF tools (loads on first use)
pages/preview.js     Word/Excel/CSV/text preview (mammoth + SheetJS on first use)
pages/_headers       security headers for Pages
pages/sw.js          app shell cache
android/             optional NFC wrapper: a WebView plus a Type 4 Tag, no dependency on the web build
```

Nothing is bundled. The browser loads `core.js`, `ui.js` and `app.js` (≈29 KB gzipped) and pulls
`shop.js`, `tools.js`, `preview.js` and `pdf.js` only when they're used.

## What may import what

The repo has three layers and the edges between them are written down here because an unwritten edge becomes a web:
one file reaches into another "just this once", and a year later changing a label breaks the worker.

`android/` is outside those layers: it is a WebView and two NFC halves that speak to `pages/share.js` over the
`AndroidNFC` bridge and nothing else. No page imports it, no build step reads it, and a change there cannot break
the site. The contract both sides honour is in `android/README.md`.

| From | May import | Not |
|---|---|---|
| `pages/*.js` | any other `pages/*.js` (acyclic) | anything in `src/` |
| `src/*.js`, `src/routes/*.js` | `src/*`, and **only** `pages/core.js`, `pages/rules.js`, `pages/version.js` | the rest of `pages/` |
| `test/*.mjs` | anything | — |

Why the server may touch those three: they are the shared model, not the UI. `core.js` is the price list and the
job wire shape, `rules.js` is the transition table, `version.js` is the release number — one copy, so the desk and
the worker cannot disagree about what a print costs. The cost of that choice is that **those three files must stay
DOM-free**: `document` in `core.js` would break the worker at import time, not at runtime.

`test/wiring.test.mjs` enforces all of it, plus the other direction of the same problem: **every `data-act` a page
draws must reach a handler.** A `data-act` is a string in one file and a branch in another; rename one side and
nothing throws — the button just stops working until somebody taps it in class. That check found one orphan
(`gosignin`, decoration on a real link) the first time it ran.

There is deliberately no reverse check ("a handler with no button"): `a === "all"` is a sort order and
`a === "take1"` is a button, and from source text alone the two look identical.

## Security model

- **Identity** — Google SSO with PKCE; the ID token is read straight from Google's token endpoint
  over TLS. Accounts are keyed on the stable `sub`, not the email, so a recycled address can't take
  over an account. Email codes remain a fallback but cannot open a Google-linked account.
- **Membership** — `roster(email, gid)`. The roster decides; without a row, a class is chosen once.
- **Sessions** — 90 days, revocable with `POST /api/logout`, never accepted in a URL.
- **Files** — group-scoped, magic-byte sniffed, live until 3 days past due (renew extends), deleted on payment.
- **Transfers** — a 6-digit code with two roles only (the runner's signed-in phone, and the first shop PC
  socket, since the code sits on a public screen), a 10-minute life, and an atomic claim.
- **Abuse** — rate limits keyed per address where a campus NAT would otherwise lock the class out.

`wrangler.toml` keeps `DEV_OTP = "0"`; `REQUIRE_HD = "0"` accepts any Google account on the college
domain, set it to `"1"` if SFIT runs Workspace and you want only Google-hosted accounts.

## Deploy (about 10 minutes)

```bash
cd printloop
npx wrangler login

# 1. database + file storage
npx wrangler d1 create printloop            # copy database_id into wrangler.toml
npx wrangler d1 execute printloop --remote --file=schema.sql
npx wrangler kv namespace create FILES      # copy id into wrangler.toml

# 2. sign in with Google
#    console.cloud.google.com -> APIs & Services -> Credentials -> Create OAuth client ID -> Web application
#    Authorised redirect URI:  https://printloop-api.<you>.workers.dev/api/auth/google/callback
npx wrangler secret put GOOGLE_CLIENT_SECRET

# 3. optional: TURN relay for wifi that blocks peer-to-peer (see below)
# 4. deploy the API
npx wrangler deploy                         # prints https://printloop-api.<you>.workers.dev
curl https://printloop-api.<you>.workers.dev/api/health   # {"ok":true,"d1":true,"kv":true,"do":true}

# 5. point the site at it, then deploy the site
#    edit pages/config.js -> API: "https://printloop-api.<you>.workers.dev"
npx wrangler pages deploy pages --project-name printloop

# 6. lock CORS to your Pages URL, then redeploy the API
#    wrangler.toml -> ALLOW_ORIGIN = "https://printloop.pages.dev"
npx wrangler deploy
```

Merging to `main` runs the tests and then deploys both halves automatically (`.github/workflows/deploy.yml`).

### Upgrading an existing database

```bash
npx wrangler d1 execute printloop --remote --file=schema.sql       # adds new tables, safe to re-run
npx wrangler d1 execute printloop --remote --file=migrate-v2.2.sql # users.google_sub, run once
npx wrangler d1 execute printloop --remote --file=migrate-v2.3.sql # jobs.lease, run once
npx wrangler d1 execute printloop --remote --file=migrate-v2.4.sql # roster, run once
npx wrangler d1 execute printloop --remote --file=migrate-v2.5.sql # runs table + jobs.run_id, run once
npx wrangler d1 execute printloop --remote --file=migrate-v2.6.sql # batches + change requests, run once, BEFORE deploying v2.6
```

`migrate-v2.2.sql` and `migrate-v2.6.sql` are not idempotent — `ALTER TABLE` can't be re-run. `migrate-v2.4.sql`
seeds the roster from everyone already in a class, so nobody is locked out.

To add or move a student:

```bash
npx wrangler d1 execute printloop --remote --command "INSERT OR REPLACE INTO roster(email,gid,batch) VALUES('name@student.sfit.ac.in','SE-COMP-A',2)"
```

`batch` may be left out (`NULL`): the student then picks it once. Moving someone to a new class
(promotion) clears their batch so they pick again. Students can also ask from their profile
(`POST /api/profile/change`); anyone listed in `ADMINS` approves with `POST /api/admin/changes/:id`.

### Email codes (when Google isn't configured)

Set `BREVO_API_KEY` + `MAIL_FROM` (~300/day free), or `GMAIL_REFRESH_TOKEN` (~500/day), or `MJ_KEY` +
`MJ_SECRET` (~200/day). Each is tried only when the one before fails. `DEV_OTP = "1"` shows the code
as a toast — turn it back to `"0"` before real use.

### Optional: TURN relay

Campus wifi that isolates clients blocks direct connections. Cloudflare dashboard → Realtime → TURN
→ create a key, then:

```bash
npx wrangler secret put TURN_KEY_ID
npx wrangler secret put TURN_KEY_TOKEN
```

Without it, transfers use STUN only and the phone needs mobile data or a hotspot. TURN is a fallback:
direct connections are always preferred, and only relayed bytes are billed (1,000 GB/month free).

## Edit the groups

`BRANCHES / YEARS / DIVS` at the top of `src/worker.js`. A group like `TE-EXTC-B` is created the first
time someone with those values joins it.

## Demo mode

```bash
cd pages && python3 -m http.server 8000     # then open http://localhost:8000/?demo
```

A fake backend in the browser: four classmates, seeded jobs, a classmate who takes your job after six
seconds and prints it at eighteen. No server, no sign-in, nothing deployed.

## Tests

```bash
npm install     # the only devDependency is better-sqlite3
npm test        # 167 tests
```

`test/harness.mjs` puts real SQLite behind the D1 API, so the SQL that runs in the tests — including
the Rs 200 cap and the claim — is the SQL that ships.

- `test/core.test.mjs` — pricing, bill splitting, due chips, page ranges.
- `test/auth.test.mjs` — the whole Google flow with a stubbed token endpoint: PKCE, replayed state,
  wrong domain, unverified email, tampered audience, open redirect, handoff code burned after use.
- `test/worker.test.mjs` — signup, profile, uploads (including a rejected fake PDF), the take race,
  the cap, batch actions, the wants race, the printed → paid → file-deleted flow, the transfer room's
  two roles, the shop order and the 30-minute lease.

## Notes for whoever hosts this

- Everything fits Cloudflare's free tier at classroom scale. D1 writes are the only real cost,
  roughly one per tap after a 400 ms debounce.
- The Durable Object holds two kinds of socket: `g:` one per group (server push only) and `d:` one per
  transfer code, capped at two peers.
- Files live in KV with a 48-hour TTL and are deleted the moment everyone has paid. Preview makes
  them readable by the whole group — the same people who could already take the job and print it.
- `wrangler.toml` has `[observability] enabled = true`, so `npx wrangler tail` shows logged errors.
- The service worker cache name (`pages/sw.js`) must be bumped whenever `pages/*.js` changes, or a
  phone that already has the shell serves the old script once more.

