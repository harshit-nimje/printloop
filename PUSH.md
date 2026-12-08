# Web Push — prototype 1 (v4.0) + reminder pushes (v5.9)

Notifications that reach a student with the site closed. Nothing here changes how the app behaves today: with
no VAPID secrets set, `pushReady()` is false, `/api/config` returns `push: null`, the client never asks for
permission, and the routes answer 503. Deleting the secrets turns the whole feature off again.

## What gets a notification

Only things a student must act on or would be upset to miss. Everything else stays a toast.

| Event | Who is woken | Text |
|---|---|---|
| `take` | owner (+ anyone riding along) | Riya accepted notes.pdf |
| `printing` | owner (+ riders) | Riya is printing notes.pdf |
| `printed` | owner (+ riders) | notes.pdf is ready · collect it from Riya |
| `cancel` / `expired` | owner (+ riders) | notes.pdf is back in the queue |
| `removed` | owner | notes.pdf was removed · not renewed for 3 days |
| `paid` | the runner | Aarav paid Rs 43 by UPI · notes.pdf |
| `reminder` | the student who set it | the reminder's title · "Reminder" |

`wants` (a +1 on a print), `copies`, `new`, `runnew`, `runstart` are deliberately silent. Waking a phone for
"more copies requested" is how a feature gets muted in a week.

## Setup

**1. Generate a VAPID key pair** (once per deployment; the same pair can be reused forever):

```bash
node -e '
const {publicKey, privateKey} = require("crypto").generateKeyPairSync("ec", {namedCurve:"prime256v1"});
const pub = publicKey.export({format:"der", type:"spki"}).subarray(-65);   // uncompressed point
const d = Buffer.from(privateKey.export({format:"jwk"}).d, "base64url");
const b = x => Buffer.from(x).toString("base64url");
console.log("VAPID_PUBLIC=" + b(pub)); console.log("VAPID_PRIVATE=" + b(d));
'
```

`VAPID_PUBLIC` must be 65 bytes (starts with the point prefix), `VAPID_PRIVATE` 32. The worker refuses
anything else with a clear error instead of sending garbage.

**2. Store them as secrets** — never in `wrangler.toml`:

```bash
npx wrangler secret put VAPID_PUBLIC
npx wrangler secret put VAPID_PRIVATE
npx wrangler secret put VAPID_SUB      # mailto:you@student.sfit.ac.in — the contact the push services see
```

**3. Migrate the database:**

```bash
npx wrangler d1 execute printloop --remote --file=./migrate-v3.7.sql
```

**4. Deploy** (`git push` to `main` runs `deploy.yml`, as usual).

## Where the prompt appears

A notification prompt on page load is the fastest way to get a permanent Block, so it only ever follows a tap:

| Where | When | Silent? |
|---|---|---|
| After signing in | every visit | **silent** — subscribes only if permission is already granted |
| After posting a print | the moment the post lands | asks, if permission is still default |
| After sending a shop order | the moment it lands | asks |
| Profile → Notifications → Turn on | whenever the student taps it | asks |

The Profile card is the important one: it is the only place that always exists, and it shows the real state —
On, Off, Blocked, or **Add to Home Screen** on iOS. With no VAPID secrets set the card is not rendered at all,
so a dormant deployment shows nothing rather than a dead button.

**iOS:** Safari in a tab cannot receive Web Push and cannot be asked for it. Only an app added to the Home
Screen (iOS 16.4+) can, so `askPush()` returns early there and the card explains the two taps instead.

## Checking it works

- Android Chrome or desktop: open the site, post a print, accept the prompt. Close the tab. From a second
  account, take the print. The notification should land in the tray within a few seconds.
- iPhone: Safari only delivers push to a PWA added to the Home Screen (iOS 16.4+). Install it first, then
  subscribe from inside the installed app.
- Server side: `npx wrangler tail` and look for `push` lines. A 404/410 there means the browser dropped the
  subscription; the worker deletes that row on its own.

## Reminders (v5.9)

A reminder used to be a timer on the page, so it only rang with PrintLoop open. `runDueReminders()` in
`src/todo.js` now pushes it from the every-minute cron, beside `runDueRules()` in `scheduled()`:

- Due within the last **12 hours**, `done=0`, `meta.fired` not already 1, **and** the student has a `push_sub`
  row. No VAPID secrets or no subscription means the row is not touched and the in-app tick still rings it.
- The claim (`meta.fired=1`) happens before the send, so two overlapping cron runs cannot double-send. It is
  rolled back when `pushTo()` delivered to nobody, so a dead subscription does not silence the reminder.
- The tag is `pl-<title>`, the same one `Notify.show()` uses, so an open app and a push replace each other.
- A reminder more than 12 hours overdue is not pushed; the app rings it the next time it is opened.

## What this does not do

- **No email fallback.** A student with no `push_sub` row simply gets nothing; `SENDERS` already exists if you
  want to mail them instead.
- **Best effort.** Push is not guaranteed delivery. A student who taps Block is unreachable until they clear it
  in site settings.
- **Four kilobytes.** The payload is a title, a body and an id. Never send a job object.
