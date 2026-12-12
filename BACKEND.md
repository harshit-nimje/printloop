# PrintLoop API — endpoints and hosting checklist

> Rebuilt from the routes `src/worker.js` actually serves (6.9.0). It had drifted: three admin routes that return
> 404, a session lifetime the table got wrong, and about fifteen routes that were never written down.

Everything below is served by the single Worker in `src/worker.js`. Bindings: `DB` (D1), `FILES` (KV),
`HUB` (Durable Object). CORS is locked to `ALLOW_ORIGIN` (comma-separated list allowed).

| Method | Path | Auth | What it does |
| --- | --- | --- | --- |
| GET | `/api/health` | – | `{ok, ver, d1, kv, do}` — hit this first after deploying |
| GET | `/api/config` | – | `auth: "google"\|"otp"`, branches / years / divs / limits / version |
| GET | `/api/ice` | – | STUN + TURN credentials for WebRTC |
| GET | `/api/auth/google/start` | – | 302 to Google with PKCE + single-use state |
| GET | `/api/auth/google/callback` | – | verifies the ID token, 302 back with a one-time `#login=` code |
| POST | `/api/auth/exchange` | – | handoff code → 90-day session token (code burned on use) |
| POST | `/api/otp` | – | fallback: email a 6-digit code, only to an address already in `users` or `roster`. Answers `{ok:true}` either way, so it never says which addresses are registered |
| POST | `/api/verify` | – | fallback: code → 90-day session token. 5 tries a code, 3 codes per 10 minutes, 10 wrong codes on one address locks it for an hour |
| POST | `/api/ws-ticket` | session | 2-minute WebSocket ticket |
| WS | `/ws/g?t=<ticket>` | ticket | group socket, server push only |
| WS | `/ws/d?code=<6 digits>&role=phone\|pc` | phone: session | transfer signalling, max 2 peers |
| POST | `/api/share` | session | mint a 6-digit share code (15 min, 30/hour per account) |
| GET | `/api/share?code=` | – | `{ok, exp, peers}` for a share code; unknown and expired look the same |
| WS | `/ws/s?code=<6 digits>&role=s\|r` | sender: session | device-to-device transfer signalling, max 2 peers, one receiver |
| PUT | `/api/profile` | session | name, UPI, branch, year, div → group; `batch` (1–3), a move you make yourself once a month. Replies `{me, needsBatch, nameAt, batchAt}` — the two clocks ride along, so the app knows the month is spent without a second GET |
| GET | `/api/profile` | session | `{me, since, stats: {posted, carried, pagesCarried, spent, collected}, change, canRequestAt}` |
| GET | `/api/state` | session | me, `needsBatch`, group, members, jobs (7 days, max 300, batch-filtered) |
| POST | `/api/jobs` | session | multipart: `meta` JSON + `file`; `meta.batch` = your batch for a batch-only print, empty for the whole class |
| GET | `/api/jobs/:id/file` | session | file bytes, any member of the group who can see the job |
| DELETE | `/api/jobs/:id` | session | withdraw an open job (owner only) |
| POST | `/api/jobs/:id/renew` | session | owner, open job: due again in 24 h, file kept until 3 days past the new due |
| POST | `/api/jobs/:id/:act` | session | `take`, `release`, `printed`, `paid`, `copies`, `wants` |
| POST | `/api/jobs/batch` | session | `{act, ids}` for a whole run in one call |
| GET | `/api/jobs/:id/paylog` | owner or runner | the payment trail: who said they paid, how much, in what mode, and when |
| GET | `/api/state` | session | also carries `truncated` when the 300-row cap cut the feed |
| POST | `/api/seen` · `GET /api/jobs/:id/seen` | session | who has looked at a print |
| POST | `/api/runs` · `/api/runs/:id/(start\|cancel)` | session | announce a xerox run, start it, cancel it |
| GET | `/api/leaderboard` | session | 30-day totals per classmate |
| POST | `/api/hide` | session | "delete for me" — a filter on your own window, never a delete |
| GET/POST | `/api/push/sub` | session | one row per device; 503 when the VAPID secrets are unset |
| GET | `/api/pfp/:id` | – | a classmate's picture |
| POST | `/api/drive/connect` · `GET /api/drive/token` | session | link the student's own Drive, then mint an hour's token |
| POST | `/api/pair` | session | pair a shop PC with a 6-digit code |
| GET/POST | `/api/todo`, `/api/todo/items`, `/api/todo/rules/:id/(toggle\|fire)`, `/api/todo/files/...` | session | the To-Do room, in `src/todo.js` |
| POST | `/api/drops` | session | 6-digit transfer code, 5 minutes |

### The host on Google's consent screen

While the OAuth brand is unverified, Google prints the **redirect URI's host** on "Choose an account to continue
to …", and a brand cannot be verified without a domain you own. On a `pages.dev` + `workers.dev` deployment that
means the screen names the worker — `harshitnimje08.workers.dev` — which reads as a personal Cloudflare account.

Set `OAUTH_REDIRECT` to a URL on the host students already use:

```toml
OAUTH_REDIRECT = "https://printloop.pages.dev/auth/callback"
```

`pages/auth/callback.html` forwards the query string unchanged to `POST /api/auth/google/callback`, so the state,
the PKCE verifier and the exchange all stay on the worker that holds the client secret. The same exact URL must be
added to the OAuth client's **Authorized redirect URIs** in Google Cloud. Unset, the redirect is the worker's own
origin, exactly as before — this is opt-in and cannot break a deployment that ignores it.

The app name itself ("PrintLoop" rather than a host) still needs a domain you own and Google's brand verification.

## How sign-in works

```
app  ──GET /api/auth/google/start?return=<pages url>──▶ worker
                                                       stores {return, PKCE verifier} in KV, 10 min
     ◀──302 to accounts.google.com (scope=openid email profile, S256)──
Google ──302 /api/auth/google/callback?code&state──▶ worker
                                                       burns state, exchanges code at
                                                       oauth2.googleapis.com (client secret + verifier)
                                                       reads id_token claims, checks iss/aud/exp/
                                                       email_verified/domain
                                                       upserts users row keyed on `sub`
     ◀──302 <pages url>#login=lc_…──                    one-time code in KV, 120 s
app  ──POST /api/auth/exchange {code}──▶ worker ──▶ 90-day session token
```

The ID token is read straight from Google's token endpoint over TLS, so per OIDC Core 3.1.3.7 its
claims are the trust anchor and no JWKS signature check is needed. Everything else is checked
explicitly, including `aud` — without that, a token minted for another app would be accepted.

## Batches

Each class is split into batch 1, 2 and 3 (practicals at different times). A print posted for one
batch is seen only by that batch, plus its owner and runner. The check is on every route that reads
or acts on a job (feed, file, take, +1, pay, renew, batch route, runs), not only the feed, and live
updates go only to sockets tagged with that batch.

- `me.batch` is `null` until picked; `needsBatch: true` (sign-in, `/api/state`, `PUT /api/profile`)
  tells the app to ask. Accounts without a batch see only whole-class prints.
- A `roster.batch` set by the admin wins over the student's pick.
- Yours to move once a month since 6.3.3 (`users.batch_at`, 30 days). Only a move away from a value you
  already had burns the month, and the lock comes back as `batchAt` on both the GET and the PUT. The app hides
  the Save button while that lock is live, and while the chip on screen is the batch already saved.
- Promotion: when the roster moves a student to a new class, their batch clears and they pick again.
- Any other change is a request you make yourself, at most once a month — there is no admin to approve it. The
  `changes` table is kept only for the history it already holds; nothing writes to it.

## Correctness that lives in the SQL

- **Take** — the Rs 200 cap and the claim are one `UPDATE` with a correlated `SUM` over the runner's
  current jobs. Two runners cannot both slip under the cap, and a second claim on the same job changes
  zero rows.
- **Wants** — compare-and-swap on the raw `wants` string, retried up to four times. Two classmates
  tapping + at the same instant both land.
- **Paid** — compare-and-swap on `pays`; the amount is always computed on the server, never taken from
  the client.

## Hosting checklist

1. `npx wrangler d1 create printloop` → paste `database_id` into `wrangler.toml`.
2. `npx wrangler d1 execute printloop --remote --file=schema.sql` (idempotent; safe to re-run on an existing database). An existing database also needs the `migrate-v*.sql` files it has not had yet, before the new worker deploys.
3. `npx wrangler kv namespace create FILES` → paste `id`.
4. Google OAuth client (Web application) with redirect URI
   `https://<worker>.workers.dev/api/auth/google/callback`; put the id in `wrangler.toml`, then
   `npx wrangler secret put GOOGLE_CLIENT_SECRET`. No client? Leave the id empty and the app uses
   emailed codes instead.
5. `npx wrangler deploy`, then `curl .../api/health` — you want `"ok": true` and all three `true`.
6. `pages/config.js` → your `workers.dev` URL; `npx wrangler pages deploy pages --project-name printloop`.
7. Set `ALLOW_ORIGIN` to the Pages URL and deploy again.

Known limits of the free plan that matter here: 20 MB per upload (enforced), 48-hour KV file TTL
(enforced), one Durable Object per group and per transfer code.

## Still open (deliberately)

- `pages` in `meta` is sent by the client. A client that lies about the page count pays less. Counting
  pages server-side needs a PDF parser in the Worker; for a trust-based classroom app it isn't worth
  the bundle.
- The email-code fallback depends on Brevo's free tier (300 emails/day). With Google sign-in on, it
  is never used.
- Google's consent screen in "Testing" mode only lets in accounts you list as test users (100 max).
  Publish the app, or keep it in testing with your class added.
