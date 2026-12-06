# PrintLoop v2.2

Print pooling for one college class. Post a file, a classmate carries it to the xerox, everyone
collects and pays them directly over UPI or cash. No money passes through PrintLoop.

- **Frontend** — Cloudflare Pages, `pages/`, no build step, installable PWA.
- **Backend** — one Worker (`src/worker.js`) + D1 (data) + KV (file bytes) + one Durable Object (realtime and WebRTC signalling).

## What's new in 2.2 — sign in with the college Google account

No mail, no code to type, one tap. `/api/auth/google/start` sends you to Google with PKCE, Google
sends you back to `/api/auth/google/callback`, and the server reads the `sub`/`email` claims off the
ID token it got straight from Google over TLS. A `#login=` one-time code (120 s, single use) carries
the session back to the page, so a 1-year session token never appears in a URL.

- Refuses anything outside `@student.sfit.ac.in`, unverified addresses, a tampered `aud`, a replayed
  `state`, and a `return` URL pointing at someone else's site.
- Accounts are keyed on the stable `sub` claim, not the email, so a recycled address can't take over
  an account.
- **Email codes still work** and are used automatically when `GOOGLE_CLIENT_ID` is empty — your
  current deployment keeps running while you set up the OAuth client.

### Who is in which class

A class is not a dropdown. `/api/profile` checks `roster(email, gid)` first, and without a roster row
a student picks a class once and cannot change it — otherwise any college account could join any
class and read that class's files. `migrate-v2.4.sql` seeds the roster from everyone already joined,
so nobody is locked out. To add or move someone:

```bash
npx wrangler d1 execute printloop --remote --command "INSERT OR REPLACE INTO roster(email,gid) VALUES('name@student.sfit.ac.in','SE-COMP-A')"
```

An account that has signed in with Google cannot be opened with an email code — the same rule the
Google path already applied to a recycled address. A student whose Google account breaks has to be
unlinked by the admin.

### Why not just "no auth"?

The server needs one fact it can check. Without it, the first visitor becomes an account and anyone
can post as anyone — and the runner fronts up to Rs 200 of their own money, so "who took my job" has
to have an answer. Google is the cheapest way to get that answer without sending mail.

## What's new in 2.1

The 2.0 frontend rebuilt the whole feed with `innerHTML` on every event, so every tap replayed the
enter animation on every card, dropped the scroll position and threw away focus. 2.1 replaces that
with a small patch-in-place renderer (`pages/ui.js`): only the node that changed is touched.

- **No re-render jitter.** Tapping + / − updates one number node. Nothing re-animates, nothing moves, scroll stays put.
- **Panels slide** in and out instead of popping; the sheet closes with a transition; both keep their scroll.
- **Sheets update in place**, so the note you are typing survives a chip tap.
- **Document preview** — an eye on every card, a Preview button in the run page, in the Add sheet, and on every PDF-tools result. Rendered in an in-app overlay, not a popup tab.
- **One round trip per run** — taking, releasing and finishing a run are single batch calls instead of one request per job.
- Tabular numbers everywhere, so counts and prices don't shift the layout as they change.
- Service worker answers from cache instantly and refreshes in the background; a navigation still prefers the network.

## What's new in the API

- `POST /api/jobs/batch` — `{act: "take"|"release"|"printed", ids: []}` → `{done, failed}`.
- `POST /api/ws-ticket` — a 2-minute ticket, so the 30-day session token never sits in a WebSocket URL or in CF logs.
- `GET /api/health` — checks D1, KV and the Durable Object in one call. Hit this right after deploying.
- `GET /api/jobs/:id/file` — readable by any member of the group, which is what makes preview-before-accept possible. Runner and owner are no longer the only ones.
- `POST /api/ai` — the Tools → AI edit route, now actually implemented (needs `GEMINI_KEY`).
- `POST /api/logout` — deletes the session row, so a signed-out device (or a copied token) stops working.
- Uploads are sniffed by magic bytes; a renamed `.exe` is refused with 415.

### Bugs fixed

| Was | Now |
| --- | --- |
| Two classmates tapping + at once lost one update (read-modify-write) | Compare-and-swap retry on `wants` |
| The Rs 200 run cap was checked before the claim, not with it | Cap check and claim in one `UPDATE` |
| AI edit called a route that did not exist (404) | Implemented, rate-limited to 20/hour/user |
| `prev` opened a blank popup window then navigated it | In-app preview overlay |
| Preview impossible before accepting a job | Group-scoped file read |
| Every WebSocket message triggered a full `/api/state` + full DOM rebuild | 260 ms debounce, abortable fetch, patched DOM |
| Token in the WebSocket URL | 2-minute ticket |
| `hasfile` jobs could carry any file type | Magic-byte check |
| `state` returned an unbounded job list | `LIMIT 300` |
| Shop PC's "Clear files" button showed while `hidden` | `[hidden]{display:none!important}` |
| Sheet reopened while closing could close itself | Close timer cleared on open |
| Page count trusted from the app (a 100-page file sent as `pages: 1`) | The server counts `/Type /Page` in PDFs ≤ 8 MB and never goes below the app's number |
| Every WebSocket ticket was a KV write, against a 1,000/day free tier | Tickets are 2-minute `sessions` rows in D1, scoped to `/ws/*` |
| Any `role` other than `phone`/`pc` joined a transfer room unauthenticated, code unspent | Two roles only; unknown roles are refused and the PC's 3 tries are claimed atomically |
| 20 sign-in codes per hour for a whole campus behind one NAT | Per-address limit, wide per-IP budget |
| 12 wrong codes from one campus IP blocked every runner for 5 minutes | Wrong guesses are counted against the code, not the IP |
| A recycled email relinked a Google account | Link by email only when `google_sub IS NULL`, and say why when it is refused |
| Jobs taken after sharing never reached the PC, then finished as printed | A code is reused only while it covers the whole run |
| A signed-out device kept a working token for a year | `POST /api/logout` deletes the session row |
| CDN scripts ran without integrity checks | SRI hashes on mammoth, SheetJS and pdf-lib |
| `fails` table was created, cleaned, and never written | Removed |

## Deploy (about 10 minutes)

```bash
cd printloop
npx wrangler login

# 1. database + file storage
npx wrangler d1 create printloop            # copy database_id into wrangler.toml
npx wrangler d1 execute printloop --remote --file=schema.sql
npx wrangler kv namespace create FILES      # copy id into wrangler.toml

# 2. sign in with Google (no mail at all)
#    console.cloud.google.com -> APIs & Services -> Credentials -> Create OAuth client ID -> Web application
#    Authorised redirect URI:  https://printloop-api.<you>.workers.dev/api/auth/google/callback
#    then put the client id in wrangler.toml (GOOGLE_CLIENT_ID) and:
npx wrangler secret put GOOGLE_CLIENT_SECRET

# 3. optional: Tools -> AI edit
npx wrangler secret put GEMINI_KEY

# 4. deploy the API
npx wrangler deploy                         # prints https://printloop-api.<you>.workers.dev
curl https://printloop-api.<you>.workers.dev/api/health   # {"ok":true,"d1":true,"kv":true,"do":true}

# 5. point the site at it
#    edit pages/config.js -> API: "https://printloop-api.<you>.workers.dev"
npx wrangler pages deploy pages --project-name printloop   # gives https://printloop.pages.dev

# 6. lock CORS to your Pages URL, then redeploy the API
#    wrangler.toml -> ALLOW_ORIGIN = "https://printloop.pages.dev"
npx wrangler deploy
```

No OAuth client yet? Leave `GOOGLE_CLIENT_ID` empty and the app serves the emailed-code screen
instead (set `BREVO_API_KEY` + `MAIL_FROM`, or `DEV_OTP = "1"` to see the code as a toast). Turn
`DEV_OTP` back to `"0"` before real use.

With Google on, the sign-in screen still offers "Use an email code instead". Codes go out through
Brevo first (~300/day free), then the Gmail API (~500/day free), then Mailjet (~200/day free): each
one is tried only when the one before fails or hits its cap. A sender with no secrets is skipped.

Mailjet: make a free account, verify the `MAIL_FROM` address as a sender, then
`npx wrangler secret put MJ_KEY` and `MJ_SECRET` with the API key and secret key.

To set up Gmail sending:

1. Make a PrintLoop Gmail account. In the Google Cloud project, enable the Gmail API and add the
   `https://www.googleapis.com/auth/gmail.send` scope to the OAuth consent screen. Keep the app
   **In production**: in Testing mode, refresh tokens die after 7 days.
2. Add `https://developers.google.com/oauthplayground` as a redirect URI on the OAuth client.
3. In the [OAuth Playground](https://developers.google.com/oauthplayground), tick "Use your own
   OAuth credentials", authorize `gmail.send` while signed in as the PrintLoop Gmail account, and
   exchange the code for tokens.
4. `npx wrangler secret put GMAIL_REFRESH_TOKEN` with the refresh token. The sign-in client is
   reused; set `GMAIL_CLIENT_ID` / `GMAIL_CLIENT_SECRET` only if you made a separate client.

Google does not need a Workspace tenant: students can create a Google account on their college
address once and Google verifies it. If SFIT *does* run Workspace, set `REQUIRE_HD = "1"` and only
accounts Google itself hosts for the college are accepted.

**Upgrading an existing database**

```bash
npx wrangler d1 execute printloop --remote --file=schema.sql      # adds `rl`, safe to re-run
npx wrangler d1 execute printloop --remote --file=migrate-v2.2.sql # adds users.google_sub, run once
npx wrangler d1 execute printloop --remote --file=migrate-v2.3.sql # adds jobs.lease, run once
npx wrangler d1 execute printloop --remote --file=migrate-v2.4.sql # adds roster, run once
```

`migrate-v2.2.sql` is the only non-idempotent file — `ALTER TABLE` cannot be re-run, so it is kept
separate on purpose. Skip it on a fresh database.

## Optional: TURN relay (campus wifi that blocks P2P)

Cloudflare dashboard → Realtime → TURN → create a key, then:

```bash
npx wrangler secret put TURN_KEY_ID
npx wrangler secret put TURN_KEY_TOKEN
```

Without it, transfers use STUN only and fail on client-isolated wifi (the phone then needs mobile
data or a hotspot).

## Edit the groups

`BRANCHES / YEARS / DIVS` at the top of `src/worker.js`. A group like `TE-EXTC-B` is created the
first time someone with those values signs up.

## Flow

1. Sign in with the `@student.sfit.ac.in` Google account → name, UPI, branch, year, div → auto-joined to the group. No mail, no code to type, and the device stays signed in for a year.
2. Owner posts a file (KV, auto-deletes in 48 h and on payment).
3. Anyone can **preview** a posted file before taking it.
4. Runner takes jobs (atomic, no double-claim, Rs 200 cap) → "Share all files to PC": the phone downloads the files and shows a 6-digit code.
5. Shop PC opens `https://<site>/#shop`, types the code, files stream phone → PC over WebRTC (the server only relays the handshake).
6. **Shop** tab: add sheets and header pages to the cart; the bar above the dock sends the order to the
group, priced on the server from the same item list (`ITEMS` in `pages/core.js`), so a classmate brings
them back and is paid the cart total.
7. A claim is a loan, not a deed: the runner has 30 minutes to finish, 30 more to hand over, and the
job goes back to the group after that (a job someone already paid on is never reopened).
8. Runner slides **Job done** → owner and every +1 classmate get a green **Received** → full-screen checkout → **Pay with UPI** (opens the UPI app; confirm unlocks only after returning from it) or **Pay cash**. Trust based.

Pricing (one source: `bill()` in `pages/core.js`, imported by `src/worker.js` so the screen and the
recorded amount cannot drift): original print Rs 2/page
B&W, Rs 8 colour; every extra copy and every +1 is xerox at Rs 2 per page (one side = one page;
colour copies Rs 8); Rs 3 runner fee, charged to the owner only.

## Frontend layout (no build step)

```
pages/index.html   shell + CSS
pages/ui.js        ~60-line patch-in-place renderer (h / patch / mount / list)
pages/app.js       feed, sheets, run, preview, checkout
pages/core.js      pure rules, shared with the worker, tested
pages/shop.js      loads only on #shop
pages/tools.js     loads on Tools tap; pdf-lib from cdnjs on first use
pages/preview.js   Word/Excel/CSV/text preview; mammoth + SheetJS from cdnjs on first use
pages/demo.js      fake backend for ?demo
pages/sw.js        app shell cache
```

Demo (no backend): `cd pages && python3 -m http.server 8000`, open `http://localhost:8000/?demo`.
Also auto-on while `config.js` still has the placeholder API.

## Tests

```bash
npm install          # only devDependency is better-sqlite3
npm test             # 42 tests: pricing rules + a full API run against real SQLite
```

`test/auth.test.mjs` drives the whole Google flow with a stubbed token endpoint: PKCE challenge,
state replay, wrong domain, unverified email, tampered audience, open-redirect attempt, and the
one-time handoff code being burned after use.

`test/worker.test.mjs` drives the actual Worker module: signup, profile, upload (including a rejected
fake PDF), preview by a classmate, the take race, the Rs 200 cap, batch take/release/printed, the
wants race, and the whole printed → paid → file-deleted flow. `test/harness.mjs` puts real SQLite
behind the D1 API, so the SQL — including the cap check — is the SQL that ships.

## Notes for whoever hosts this

- Everything runs on Cloudflare's free tier at classroom scale: D1 writes are the only cost, roughly one per tap after a 400 ms debounce.
- The Durable Object holds two kinds of socket: `g:` one per group (server push only) and `d:` one per transfer code, capped at two peers: the runner's signed-in phone, and one shop PC that spends the code (3 tries, so a failed connection can be retried).
- Sign-in needs one secret (`GOOGLE_CLIENT_SECRET`) and one public client id. No mail provider, no per-user cost, nothing to expire.
- Files live in KV with a 48-hour TTL and are deleted the moment everyone has paid. Preview makes them readable by the whole group — that is the same set of people who can already take the job and download the file to print it.
- `wrangler.toml` has `[observability] enabled = true`, so `npx wrangler tail` shows the logged errors.
