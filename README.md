<div align="center">

# PrintLoop

**One trip to the xerox shop, for the whole class.**

![version](https://img.shields.io/badge/version-8.1.16-2447F5?style=flat-square)
![tests](https://github.com/harshit-nimje/printloop/actions/workflows/deploy.yml/badge.svg)
![stack](https://img.shields.io/badge/Cloudflare-Workers%20%C2%B7%20D1%20%C2%B7%20KV%20%C2%B7%20DO-F38020?style=flat-square&logo=cloudflare&logoColor=white)
![frontend](https://img.shields.io/badge/frontend-no%20build%20step-5F6578?style=flat-square)

<img src="docs/screens/feed.png" width="200" alt="The class feed">&nbsp;
<img src="docs/screens/run.png" width="200" alt="Picking prints for a run">&nbsp;
<img src="docs/screens/shop.png" width="200" alt="The Shop tab">&nbsp;
<img src="docs/screens/dark.png" width="200" alt="The feed in dark mode">

</div>

## What it is

Sixty students, one xerox shop, sixty trips. PrintLoop turns that into one.

1. **Post a print.** Pick the file, say when you need it and how: copies, colour, sides.
2. **Someone takes it.** A classmate going to the shop ticks the prints they will carry.
3. **The shop PC gets the files.** The PC shows a QR code and six digits. The runner's phone scans it
   or types the digits, and the files go straight across. No pendrive.
4. **You pay the runner back.** UPI or cash, straight to them. No money passes through PrintLoop.

Prices come from one place (`pages/core.js`), so what you see is what is charged. A runner never
fronts more than Rs 200 per run.

Also in the app: a **Shop** for header pages and sheets, **Tools** for PDFs that never leave the
phone, **Share** for phone-to-phone files, and a **To-Do** list.

Want to run your own copy? It runs in Docker on any machine: [Host it yourself](#host-it-yourself).

<div align="center">
<img src="docs/screens/shop-pc.png" width="560" alt="The shop PC showing a QR code and six digits">
<br><sub>The shop PC. The runner's phone scans the QR or types the six digits.</sub>
<br><br>
<img src="docs/screens/story.png" width="200" alt="The first onboarding screen">&nbsp;
<img src="docs/screens/tools.png" width="200" alt="The Tools tab">
</div>

## What's new in 8.1.16

**Undo stops putting back a print whose file was deleted, the file route answers only a GET, and the ledger stops shadowing its own page counter.**

- **A hand-over whose bytes are gone can no longer be undone onto the counter.** 8.1.15 deletes the object when
  `POST /api/desk/mark` settles an order at the window, but `/api/desk/undo` still set `hasfile=1` on that row and
  answered `changed: 1` — the desk toasted "Back on the counter" for a print that had no file and could never be
  printed again. The undo now only takes a row a runner carried (its bytes go on the runner's own swipe, so they are
  still there), and the desk says "That order can't be put back — its file is gone" when the server refuses.
- **The ledger's person sheet shadowed the `T()` it calls.** `person()` declared `const T = totals(...)` over the
  imported `T` from `core.js`, so the page-count fallback `pl(j.pages * T(j), "page")` would have called an object.
  Every ledger row happens to carry a bill line, which is why it had never thrown; the local is `t` now.
- **`/api/jobs/:id/file` answered any method.** The route matched on the path alone, so a `POST` or `DELETE` to it
  returned the file. It is `GET` only now, like every other read.
- **`/api/hide` named an id it had already dropped.** The reply returned the set before the 400-id cap was applied,
  so hiding the 401st print told the client the first was still hidden while the row had let it go. The reply is the
  list that was stored.

**Tests.** `test/audit-8126.test.mjs` is new: four backend tests that fail before their fix, and one source test for
the shadow. Two older undo tests (`test/shop.test.mjs`, `test/audit-727.test.mjs`) asserted the 8.1.15 regression as
correct — they now assert the refusal, and the runner-carried undo has a behaviour test of its own.

## What's new in 8.1.15

**The file route stops serving what it should not, the leaderboard stops counting what it cannot see, and a green tick stops lying.**

- **A printed print's file is only its parties'.** `GET /api/jobs/:id/file` asked `sees()` and nothing else, so a
  classmate outside a printed print's party could still pull its bytes although `/api/state` had already hidden the
  row from them. The route now asks the same `PARTY` predicate the feed does, and refuses a row whose `hasfile` is 0
  — the hand-over at the desk said the file was gone while the object was still in the store.
- **Handing an order over deletes the bytes.** `POST /api/desk/mark` with `collected` wrote `hasfile=0` and left the
  object behind; it is deleted now, as the runner flow already did.
- **The leaderboard hides a batch print from the other batches.** `/api/state` filtered with `SEES`; the
  leaderboard's query did not, so a print posted for batch 1 still moved batch 2's numbers.
- **Rate limits on the routes that had none.** `GET /api/jobs/:id/file` (up to 20 MB per call), the per-job action
  routes and `POST /api/jobs/batch` were the writes left without a per-user budget, and each one is a D1 write plus a
  socket fan-out to the class.
- **Ten anonymous requests can no longer lock a classmate out.** `/api/verify` charged the per-address lockout when
  there was no live code to guess, so a stranger could spend the ten charges and lock the address for an hour. A
  failed attempt with nothing live is still a 400 and no longer a charge; wrong guesses against a live code still
  lock, which is what the limit is for.
- **A push outage no longer deletes a working device.** A 429 or a 5xx counted towards `DROP_AFTER`, so five minutes
  of the push service's own trouble removed a live subscription. Only a refusal that will not change (a 4xx other
  than 429) counts now; 404/410 still drops the row at once.
- **Share stops reporting success for a file that did not arrive.** The sender's `done` frame wiped the warning the
  receiver had just written, and both screens drew a green tick. The receiver compares what it got with the `meta`
  count, the sender counts acks, and neither ticks over a missing file.
- **The To-Do room's reminder toast could never appear.** It was gated on a class nothing adds; it is gated on the
  room being on screen, the same check the 15-second tick already uses. The files selection bar no longer floats
  over the Reminders tab, the "attach a file" chips no longer list a Drive link that can never be attached, and a
  refused automation toggle rolls back instead of leaving a rule on that the server has switched off.
- **The keyed list survives a tag change.** `list()` in `pages/ui.js` kept a reference to a node `patch()` had
  replaced, and the next `insertBefore` threw `NotFoundError`.

**Tests.** Eight vacuous or wrong tests are fixed: a loop whose variable was only the failure message
(`price.test.mjs`), an assertion that compared a field with itself (`shop.test.mjs`), a pure function compared with
itself (`shop-pdf.test.mjs`), a `data-act` guard blind to ternaries (`wiring.test.mjs`), a board test whose real
assertion sat behind `if (row)` (`backend-8110.test.mjs`), two duplicated tests (`hardening.test.mjs`), the SQLite
guard that only ran in CI (`engine.test.mjs`), and a "take is atomic" test that never had two requests in flight
(`worker.test.mjs`). `test/audit-8115.test.mjs` is new: every backend test in it fails before its fix.

**Version.** 8.1.15; the cache key moves to `pl-v281`.

## What's new in 8.1.14

**Holding the version line in Profile now shows the release notes, and PrintLoop Pro is gone.**

- **The hidden door opens something worth opening.** Since 6.2.3 a 600 ms hold on the version number at the bottom
  of Profile opened "PrintLoop Pro": Rs 99 a month for a badge and some confetti, a paywall that said in as many
  words that it charged nothing. It was funny once. The same hold now opens **What's new** — the newest six
  releases, the installed one marked, written in the words each release was written in.
- **The notes are generated from the README, so they cannot lie.** `scripts/changelog.mjs` turns README.md's
  "What's new in X" sections into `pages/changelog.js`, and `test/changelog.test.mjs` fails the moment the committed
  copy stops matching the README. `bump.py` runs it as part of every release, so a bump that forgets it fails its own
  test instead of shipping a sheet that shows the previous release.
- **It is one file and no network.** The notes are a static module in the app shell, like `core.js`: the sheet opens
  on a dead line, which is where somebody reads release notes.
- **The Pro joke is deleted, not hidden.** `openPro`, `proPay`, the `pl-pro` key, the PRO badge, the confetti and its
  keyframes are gone. The version line is now a `role="button"` with a label, and **Enter or Space** opens the same
  sheet — a long-press was never reachable from a keyboard.
- **A bullet is a bullet.** The README hard-wraps at 120 columns, so most entries span two or three lines; the parser
  joins them back into one block, keeps `**bold**` and `` `code` `` as the only inline markup, and drops the
  `**Version.**` line, which is build detail and not news.

**Tests.** `test/changelog.test.mjs` is new: seven tests over the generated file, the parser's wrapping rule, an
empty section that must not be published, and the door itself. `test/audit.test.mjs` loses the Pro test, which the
new file replaces and widens.

**Version.** 8.1.14; the cache key moves to `pl-v280`.

## What's new in 8.1.13

**Tap to send is gone, and there is a tour of the app that points at the real buttons.**

- **The tap is deleted, not hidden.** `pages/nfcmod.js`, the whole `android/` Gradle project, its
  `.github/workflows/android.yml`, its release APK, its setting, its three intents and its five tests are gone —
  about 700 lines and a second build system for one gesture. The QR on Share does the same job and needs nothing
  installed: the phone next to you scans it, or types the six digits. `nfcLink()` became `shareLink()`, because the
  QR is the only reader left and a function named after a deleted feature is the first thing to mislead the next
  reader. The Share screen's "Or let them tap your phone" row and the "the module is not installed" line under it
  went with it, and so did the paint-time rule that disarmed a stale tag — a rule about a tag that no longer exists
  is a `ReferenceError` on every paint, which is how the removal first showed itself here.
- **A tour of the app, separate from the welcome film.** The film says what PrintLoop is; the tour walks the two
  flows a new student actually gets wrong — a print that goes round the class, and a print that goes to the counter.
  Eight steps: the feed, Add a print, Announce a run, the run pill, then a real tap through to Shop, the one bill
  paid on the shop's UPI, the counter's four states, and the four digits the desk asks for.
- **It is the same engine the demo walkthrough already used.** `pages/coach.js` was a spotlight walk that only ever
  ran on `?demo&coach`, against fake data. It now takes its step list as an argument, so the demo walk is unchanged
  and the app tour is a second list — same ring, same hand, same card, same skip. Nothing was rebuilt.
- **Read-only, and it says so.** Every step rings a real element or switches a tab; it posts nothing, carries
  nothing and pays nothing. A tour that created a print to demonstrate a print would leave a job in the class feed
  every time somebody replayed it. It writes one flag.
- **Twice-reachable, once-automatic.** It runs by itself on the first signed-in open after the welcome film (both
  flags are `localStorage` and both are the person's: finishing the tour marks the tour, never the film), and
  Profile ▸ The tour ▸ **Walk through the app ▸ Start** replays it. Starting it from Profile comes home to the feed
  first — a step whose target is missing is skipped by design, and from Profile every target was missing.
- **A page that has only just been asked for is waited for.** A step's element is given ten beats before it is
  called missing: tapping through to Shop skipped the whole counter flow when the page had not painted yet.

**Tests.** 449 pass, 0 fail. `test/share-nfc.test.mjs` became `test/share-link.test.mjs` — the intent, the
preference key and the Android-only row went with the module, and what is left is the link and the parser that reads
it back off a scan. `test/audit.test.mjs` now counts the two walks separately and fails if the app tour grows past
ten steps, gains a step that creates something, or marks the welcome film as seen.

**Version.** 8.1.13; the cache key moves to `pl-v279`.

## What's new in 8.1.12

**The December audit: orders and payments, the 100-parameter limit, and tighter checks around sign-in and sharing.**

- **A shop cart stays a cart.** It can no longer be edited into a print at the cart's price, and a +1 or an extra
  copy no longer bills each person the full cart.
- **Confirming one payer confirms one payer.** "Yes, received" used to settle every claim on the print.
- **A print that has just gone to the shop is not overwritten** by an edit, a release or a "printed" that read the
  row a moment earlier, and the desk's undo leaves a settled print alone.
- **More than 100 rows is not an error.** D1 refuses a query with more than 100 bound parameters, which stopped the
  hourly cleanup, the desk board, a large run and class notifications. Those lists travel as one JSON parameter now.
- **A PDF whose pages cannot be seen is "not verified"**, instead of being counted as checked.
- **One failing automation no longer holds back the ones behind it.**
- **Deadlines.** Editing a print leaves a deadline nobody moved alone, and a later one keeps the file for longer.
- **Events say what happened.** "Expired" names the runner again, and the desk announces only prints that moved.
- **Bad input is a 400, not a 500**, and an oversized To-Do upload is refused before it is read.
- **Privacy and limits.** Stricter limits on codes, stricter checks on push addresses, no API replies in the
  self-host cache, and signing out removes the phone's notifications and its "print again" files.

**Tests.** `test/audit-812.test.mjs` is new: 21 tests, each failing on 8.1.10. The test database now refuses more than
100 bound parameters, as D1 does.

**Version.** 8.1.12; the cache key moves to `pl-v278`. 8.1.11 is not on `main`: it was merged into the 8.1.10 branch.

## What's new in 8.1.10

**The daily scan. Four ways one bad row took a screen down, and the release note that was written twice.**

- **An edit body that is not a number no longer writes NULL into `copies`.** `editJob` clamped with
  `Math.min(50, Math.max(1, o.copies))`, and `Math.max(1, "abc")` is `NaN`; SQLite binds `NaN` as `NULL`, and from
  that moment `T()`, `billed()` and `fronted()` on the row are `NaN`. A cap check that can never fail (`NaN > 200` is
  false) and a card that reads "Rs NaN". The post route has always coerced with `| 0`; the edit now does too.
- **One row whose `wants` is not JSON no longer takes the class feed and the counter's board with it.** SQLite's
  `json_each()` raises "malformed JSON" for the *statement*, not for the row, and `wants` is read that way in
  `PARTY` (every `/api/state`), in the desk board's own total, and in `CE()`. All of them are now guarded by the
  `json_valid` check `src/cron.js` already used for `pays` — one spelling, in `src/lib/price-sql.js`'s `WANTS`.
  `pays` is guarded in the state query too. The desk's own `JSON.parse(o.wants)` is now `wantsOf()`, which cannot throw.
- **The three limits have one source.** `/api/config` published `maxCopies: 50, maxWants: 20, maxPages: 500` as
  literals, and `src/routes/jobs.js` and `src/jobs.js` clamped against three more. Raising `maxCopies` in
  `pages/core.js` moved the shop page's clamp and nothing else: the grid allowed 60 and the server kept 50. They all
  read `L` now.
- **`rateOf` does not divide by zero.** A row with no page count divided by zero sheets and the bill line read
  "0 sheets × Rs NaN".
- **The changelog is written once.** `bump.py` wrote the body file's own `## What's new in X` heading back under the
  heading it had just inserted, so 8.1.4, 8.1.7, 8.1.8 and 8.1.9 each appeared twice on the repo's front page. The
  heading is stripped from the body, a second heading for the same release is refused instead of silently added, and
  the oldest section no longer raises `ValueError` for having nothing after it. `test/version.test.mjs` now asserts
  that no release is announced twice and that none is a bare heading — the test that passed all four times looked at
  the first heading, matched it, and moved on.
- **`pages/version.js` says what the bump actually does.** It named `sw.js` (which imports `V` and must not be
  rewritten) and carried `pl-v169` as its own example.

**Tests.** 457 pass, 0 fail. `test/backend-8110.test.mjs` is new: it patches a print with `"abc"`, `{}`, `[]`, `"2e"`
and `null` as `copies` and asserts an integer comes back; it moves `L.maxCopies` to 60 and asks both `/api/config`
and the post route what they think; and it writes `{not json` into a row's `wants` and opens the desk board and the
class feed. All three fail on 8.1.9 and pass here.

**Version.** 8.1.10; the cache key moves to `pl-v276`.

## What's new in 8.1.9

**Two corrections to 8.1.8, and nothing else.**

- **The lens fade is reverted.** 8.1.8 moved the puck's bend onto a child layer so its `opacity` could fade on
  release. It made the release worse, not better. The bend is back on the puck itself, `.moving` is a plain toggle
  again, and the lite tier is back to its own rule. The chop on release is where it was before 8.1.8 — still open,
  and it needs a real device to tune, not a guess.
- **Tools is transparent, which was the whole of the dock complaint.** The "patch behind the dock" on the tools page
  was never a stacking problem: `#app:not([data-page=chat])>.dock` is `display:none`, so nothing was covering the dock
  — it is not on that page at all. It was the panel's own background. Every other page is a `.page` or `#feed`, and
  those paint nothing, so the app background and the wallpaper show through and the floating glass has something to
  bend. `#tools` is a `.panel`, and `.panel` paints `var(--bg)`: one opaque rectangle over the whole page area, which
  the glass then refracted as a flat colour. `background:none`, and the 8.1.8 z-index change and its padding are
  reverted with it — neither was doing anything.

**Version.** 8.1.9; the cache key moves to `pl-v275`. It has to move: the shell is cache-first under that key, so a
fixed `app.css` that kept `pl-v274` would never reach a device that already had 8.1.8.

## What's new in 8.1.8

**Five things, five small ones.**

- **"Needed by" reaches three days again.** The picker has nine stops and the gesture layer counted eight intervals —
  `N = 7`, hardcoded, while the stop list lived twice (once in the sheet, once in `setDue`). The thumb stopped at
  index 7, which is 48 h, so the last dot was unreachable by drag, by `End`, and by a tap on the far end of the track.
  One list at module scope now, and the count is derived from it.
- **The lens's bend fades instead of cutting.** `backdrop-filter` is not interpolable — the displacement map is a
  `url()`, so the whole list is discrete — which means the lens could only ever switch its refraction on and off. Let
  go of the puck and `.moving` dropped, the lens fell back behind the tabs, and the icons it had been bending snapped
  crisp in one frame. The bend lives on the puck's own child layer now, and `opacity` on that layer *is* animatable: a
  faded layer contributes no backdrop, so the same pixels cross-fade out over 0.45 s. `.moving` is held for the length
  of the fade, so the lens stays above the icons while it lets go of them and the drop itself is invisible.
- **The dock is open on the tools page.** The floating dock is z-index 2 and the tools panel was 3, so the panel's own
  background painted over the glass and the dock read as a solid bar. Every other page is a sibling with no z-index,
  which is why only this one was covered. It is 1 now, and its list stops where the glass starts.
- **A payment is two statements, not one.** `pays[u]` was the payer's word and it erased the debt from both sides the
  moment it was written — the runner's "to collect" dropped, the payer's "to pay" dropped, and the only record that
  the money might not have arrived was a `pay_log` nobody opens. Now: the payer taps *Pay with UPI*, is asked whether
  it went through, and that is a **claim**; the runner opens the same row and taps **Yes, received**. Only then does it
  leave both ledgers. A half-confirmed row is possible and honest, because `r` is stamped per payer. Two new buckets
  in `totals()` (`claimC`, `claimP`) keep claims out of the totals while keeping them on screen.
- **"Print again" is one row.** It listed every kept print, which pushed "Needed by" off the sheet on a small phone —
  and the second-newest print is not what anyone means by "print again".

**Version.** 8.1.8; the cache key moves to `pl-v274`.

## What's new in 8.1.7

**"I sent the run to the shop, the bar didn't move, then it said server busy."** 8.1.6 fixed the common half of the
migration cost; this is the rest of that path.

- **The run bar waited for a second round trip to be told what it had just been told.** `send()` fired
  `/api/shop/run` and then waited for a full `/api/state` before repainting, so the bar stayed collapsed for as long as
  the feed took — and looked dead when the feed failed. That is the "nothing happens" half of the report. The shop now
  moves the bar on the server's own answer (`sent: n`) and lets the refresh reconcile behind it.
- **One DDL hiccup could still 500 the feed.** 8.1.6 stopped a *duplicate column* from re-sending the ALTER on every
  request. What was left is the cold-isolate case: the first request to wake an isolate is the one that sends it, and
  if D1 answers with a lock or a lost connection instead of "duplicate column", `ready()` re-throws and the request
  500s. It was also asymmetric — `/api/state` guarded `seen` with `.catch` and left `vis` bare, and `vis` is the one
  that throws. There is an `ensure()` now for the request path: log and carry on. A missing column still fails loudly
  in the query behind it, which is a better error than this one. `ready()` stays the version a write waits on.
- **The lease sweep was up to 51 round trips on a GET.** It runs from `/api/state`, which the whole class polls: one
  SELECT, then one UPDATE per expired claim, up to fifty. Now one indexed read decides whether there is anything to
  do, and a single `UPDATE … RETURNING` does all of it — the compare-and-swap moved into the row's own WHERE, where
  it can be atomic. A quiet poll costs one read; a busy one costs two statements instead of fifty-one. The read comes
  first because an UPDATE that matches nothing still takes D1's write lock, and this is a read path.

Two N+1s on the same paths: `/api/shop/help` asked D1 for one audience per file, one after another inside the request
(twenty-five files was twenty-five waits before it answered), and the desk's `announce()` asked once per runner. Both
are one query now.

**Version.** 8.1.7; the cache key moves to `pl-v273`.

## What's new in 8.1.6

**The server stops asking D1 the same question on every request, and a batch stops outrunning its own events.**

8.1.5 fixed what the app said about the server. This fixes the server underneath it: "offline", a UI that did not move
and a refresh that seemed to do nothing were mostly a `/api/state` that answered slowly.

- **Every API call ran an `ALTER TABLE`.** `ready()` in `src/schema.js` adds a column once per isolate and remembers
  it. On a migrated database the ALTER answers "duplicate column", and that branch forgot the answer too, so the same
  ALTER went to D1 on every request: about 200 ms on even `/api/config`, several per `/api/state`, and each one a
  write statement D1 has to serialise. A duplicate column is now remembered; only a real failure is retried.
- **A batch made one Durable Object call per file.** A desk marking 30 files, or a runner taking a run, pinged the
  class room once per file, and past the free plan's subrequest budget the rest failed silently, so the feed waited for
  the next poll. A request's events now go out as one `?many=1` call per class, each still to its own audience.
- **A new file in an edit is priced on that file.** With no `pages` in the body it kept the old count and was marked
  verified, so a 40-page PDF went out at a 1-page price.
- **"The paper never reached me" cannot reopen a finished run.** It now needs the row to still be `taken`; a stale tap
  used to put a finished print back on the counter and lock the classmates' Pay button.
- **Ditching a prepaid file is written down.** A run is paid before it reaches the counter, so a ditched file is money
  the shop holds. The row leaves the board; `pay_log` now records `ditched` with the amount.
- **A login code is taken in one statement** (`DELETE … RETURNING`), so two racing requests cannot both use it.
- `DESK_PIN` should be long and random: `wrangler.toml` now says why.

**Version.** 8.1.6; the cache key moves to `pl-v272`.

## What's new in 8.1.5

**8.1.4 fixed the caches. This fixes the app's story about itself, which was the louder half of the report: "stale,
reconnecting, server issues, offline mode".**

Every one of those four was a sentence the app was printing wrongly.

- **"Reconnecting…" was the socket, not the feed.** The header read `live ? "Live · N classmates" : online ?
  "Reconnecting…" : "Offline"`, where `live` means the WebSocket is open. A 1.2 s backoff, a wifi handover, one dropped
  frame — all of it printed "Reconnecting…", so a room that dropped for a minute read as an app that was down for a
  minute while the feed underneath was current. It now reports what a student actually wants to know: **Offline** only
  when the browser has no network, **Updating…** while a `/api/state` is in the air, **Live · N classmates** when the
  server answered in the last 90 s, **Reconnecting…** only when it has not. It moves on the 15 s clock, not on the next
  event.
- **A server error was announced as being offline.** `boot()` caught every failure the same way, so a 500 became
  "Offline · showing the saved copy" — a phone with four bars told it had no connection while the server was the one
  having the problem. And that path then returned: no socket, no retry, and the "Saved copy · updating" strip stayed
  up for the rest of the session even after the feed was current again. It now names the right cause, reconnects the
  room, and asks again.
- **A failed refresh was dropped in silence.** `refresh()` went through `run(..., true)`, which swallows the error, so
  the feed stopped moving with nothing on screen to say so and the next attempt was up to 45 s away. It now retries on
  a 1.5 s → 30 s backoff, so a server having a moment is a pause rather than a freeze.
- **And 8.1.4's heartbeat was making it worse.** It hung up on a socket the room had not answered for 45 s — which,
  if the keepalive is not answered, is a close every 45 s: onclose, backoff, reconnect, again. That is a reconnect
  storm, and it is exactly what "lots of reconnecting" describes. `live` is only the flag that lets the 45 s poll run,
  so a silent socket now downgrades `live` and is left alone; `onclose` still reconnects one that is really gone, and
  ten minutes of total silence earns one fresh socket. A slow retry, never a storm.

**Version.** 8.1.5; the cache key moves to `pl-v271`.

## What's new in 8.1.4

**The app stops showing you yesterday. Four ways a phone could be held on an old build or an old feed, all closed.**

- **The worker could install under the old cache name.** A module service worker fetches its own imports through the
  HTTP cache by default, and the import that matters is `version.js` — the file that says which cache this release
  owns. A new `sw.js` reading an old `version.js` precached the new files into the old cache and left the shell
  cache-first on the previous build. Fixed at both ends: the registration is `updateViaCache: "none"`, and
  `pages/_headers` now marks `/sw.js`, `/version.js`, `/assets.js` and the shell HTML `no-cache` (revalidate, not
  "do not store" — still cached, still cheap, just cannot be used without asking).
- **The precache stored whatever the HTTP cache handed it.** `c.add(u)` is `fetch(u)` in the default cache mode, so a
  worker could fill a brand-new cache with the previous release's bytes — the one thing the cache name exists to
  prevent. Both precache passes now go through `new Request(u, { cache: "reload" })`.
- **The cached shell's own refresh was a promise nobody waited for.** `caches.open(C).then(c => c.put(...))` ran
  outside `respondWith` and outside `waitUntil`, so when the cached shell won the 2.5 s race the worker settled,
  Chrome stopped it, and the write died. The cached `index.html` then stayed at whichever release first installed it
  — reload after reload, on a perfect connection. Every cache write is now inside `e.waitUntil`.
- **A socket that died without a close frame kept the feed frozen.** `live` gates the 45 s fallback poll and only
  `onclose` clears it. A wifi/cellular handover, a carrier NAT idle timeout or a phone asleep never sends a close
  frame: the app sat on a connection that was gone, refreshed once every 5 minutes, and showed a feed from minutes
  ago with nothing on screen to explain it. The client now sends `pl-ping` every 20 s and hangs up after 45 s of
  silence; the room answers from `setWebSocketAutoResponse`, so sixty phones pinging costs no Durable Object wake-ups.
- **And the saved copy is no longer deleted by a deploy or hours out of date.** `activate` deletes every cache that is
  not this release's, which included `pl-state` — the one feed a phone can still read on a dead line. The share cache
  got that guard in 6.17.0; this one was forgotten. `refresh()` also writes it now, at most once every 30 s, so
  "Saved copy from 4 h ago" stops being the literal truth.

**Version.** 8.1.4; the cache key moves to `pl-v270`.

## What's new in 8.1.3

**The run bar tells the runner where their files are, and stops pretending there is anything left to pay.**

- **Two slots the same width, one circle.** Send to PC and Pay for Xerox share the row evenly; the shop is a circle —
  48 × 48, because the bar forces a 48 px height and `border-radius:50%` on a wider slot draws an ellipse, which is
  what the first cut looked like.
- **Once every file is at the counter the bar becomes a status line.** The two left slots have nothing left to do, so
  they collapse and a strip takes their space beside the circle — the circle never changes shape: *Job accepted by
  Xerox* → *File printed at Xerox* → *Files handed over to you?* `max-width` transitions, so it grows instead of
  appearing.
- **"No" squeezes in from the right** on the last line, shortening the strip, in the app's red — it is the one thing
  on that bar that is a complaint. It is the runner saying the paper never
  reached them: the file goes back to `printed` — which is exactly where the desk board shows it again — and the
  counter's screen is told in words, not just by a row reappearing.
- **The slide is only a finish once the paper is in hand.** While the counter still has it the bar reads *Waiting for
  the counter* and neither the drag nor Enter can end the run.
- `.no` was already the step number in the run list, so the new button is `.deny` — a name collision made the first
  build of it absolutely positioned in the corner.

**Version.** 8.1.3; the cache key moves to `pl-v269`.

## What's new in 8.1.2

**The run bar's three buttons were a mess on a phone: fixed.**

- **Why it broke.** `.big` is `width:100%` with `flex-shrink:0` — correct in a column, and wrong three to a line. The
  first cut of the bar put the three slots in a bare flex row with inline `flex`, so "Pay for Xerox" took the whole
  row, "Send to PC" was crushed to a sliver of vertical letters and the shop icon overflowed off the edge.
- **The fix.** A `.rbar` row in `pages/app.css` where each slot names its own width: the PC send takes what is left,
  Pay for Xerox is a compact ghost, the shop is a fixed square. Under 350 px the two small slots give back a few
  pixels so "Send to PC" still holds one line on a 320 px phone. No slot sets `flex` inline again — `test/audit`
  fails if one does.
- **Checked, not assumed:** headless Chromium renders of the real markup and the real stylesheet at 360 px and
  320 px.

**Version.** 8.1.2; the cache key moves to `pl-v268`.

## What's new in 8.1.1

**A run at the counter is prepaid, and the paper — not the hand-over — is what settles the money.**

- **Sending to the shop is prepaid, always.** The shop icon on the run page opens the shop's own bill — every file in
  the run, one amount, editable — and pays it on the shop's UPI before anything is sent. The `cash` path is gone with
  the student's payment-method setting: a legacy `q` row still reads, but nothing new is born unpaid.
- **The bar is three buttons:** (Send to PC)(Pay for Xerox)(shop). The shop is the widest because it is the only one
  that opens a bill; Pay for Xerox is a compact ghost beside it, and it becomes "Send again" only while a pairing is
  live.
- **No countdown once the file is at the shop.** That clock was the counter's, and the runner had nothing left to do
  on it. Past it the card says **Late**, which is the one thing the class still needs to know.
- **Everyone hears that the shop printed it.** Every file of a run is announced, not just the runner's own; owners are
  told to collect from their runner. The runner hears once, when the last file is printed.
- **The runner collects their own run.** "I'm at the counter" now belongs to the runner for the files they carried
  (the owner still does it for a print nobody carried), the counter hands the paper over, and the swipe to finish is
  what turns each file into *printed* (classmates pay) or settles it (their own, nobody to collect from).
- **Cancel run is refused once the shop has printed.** Paper that exists cannot be withdrawn: the button disables, and
  the server refuses the release with the one instruction that is left — collect it and finish.

**Version.** 8.1.1; the cache key moves to `pl-v267`.

## What's new in 8.1.0

**A run goes to the shop as one batch.**

- **Send all.** The shop gets every file, has 30 minutes, and the runner is told once when all are printed.
- **Cancel run** withdraws files from the shop and tells owners.
- **Desk:** class chips and Undo work, print buttons show a loader, Hindi/Marathi live here only.
- **Removed:** payment method and language settings in the student app.

**Version.** 8.1.0; the cache key moves to `pl-v266`.

## What's new in 8.0.0

**The shop left the feed, and the counter can see the whole class. A major because the flow moved, not because
anything broke: nothing in the database, the API or a saved draft changed shape.**

- **One Shop button on the run page, not one on every card.** Every card in the feed carried a "Shop" button, which
  read as "buy this" on a print somebody else had posted. The one place the counter was ever reachable from is the
  run you are already on, so that is where it lives now — and a runner can hand over a print they have already
  claimed, which used to need the claim released first. Own prints with no +1s only: the counter's hand-over
  settles the row, and settling it would wipe what a classmate owes.
- **Cash is a preference, and unproven money is not released.** A shop order paid in cash is born unpaid
  (`shop='q'`) and the desk's "Payment in" is what releases it to print. UPI keeps paying first, as before.
- **The desk can now read the class.** Counts in the header, year / branch / division chips over the board, and
  "Did it print?" before a row moves — a cancelled dialog no longer marks an order printed.
- **Hindi and Marathi for the fixed labels.** Keys are the exact English strings, so a file name or a sentence with
  a number in it stays as written. `pages/i18n.js` is the whole vocabulary.
- **30 minutes is a deadline you can pick**, and a phone on Data Saver or 2G stops downloading in the background.
- **A new mark: the printer.** The ribbon P gives way to a xerox on the same blue — the machine the whole app is
  about, in the same paper white. `icon-192.png` and `icon-512.png` are replaced in place, so the manifest, the
  `<link rel="icon">`, the apple-touch icon, the notification icon and the service worker's precache list all keep
  naming the two files they already name. Both sit inside the maskable safe circle, so the same 512 is still what
  Android crops to a squircle. The tags carry no `?v=`, so the query is not what busts them — the cache name is:
  `pl-v265` is a different cache, so activation drops the old copies and the new mark cannot sit behind a stale one.

**Version.** 8.0.0; the cache key moves to `pl-v265`.

## What's new in 7.45.0

**The Rs 200 cap now counts the paper you carry for yourself, and the cap SQL prices a row that carries its own total.**

- **Ten of your own prints walked past the cap.** `take` priced the job in hand with `cost()` — the money that moves
  between classmates, which is 0 when you carry your own print — while the same statement summed the jobs already
  taken with `CE()`, which prices paper. So carrying your own prints was free against the cap until the next take
  counted them all: a Rs 200 run could front Rs 500 at the xerox. One function now prices both halves:
  `fronted()` in `pages/core.js`, mirrored by `CE()` in `src/lib/price-sql.js`.
- **A cart order is priced at its cart total in SQL too.** `CE()` read pages × rate, so a Rs 60 order of stationery
  was Rs 3 to anything that priced the row in SQL — the desk board's amount and its takings total. It is now the
  same branch `billed()`/`fronted()` take, so the two cannot disagree about a row that carries an `amt`.
- **`src/jobs.js` had a second copy of `rnd()`** under the name `hex`. It is gone.

**Version.** 7.45.0; the cache key moves to `pl-v263`.

## What's new in 7.44.0

**The same wave, a third of the work to bake it, and half the screen rasterised per frame.**

- **The Snell table was the bake.** 27 instants × 125 000 pixels each called `offsetOf()` — asin, sqrt, division — about
  3.6 million times. It is tabulated once per bake now (2048 entries over the slope range the field can reach), and
  `Math.hypot` is a `sqrt` of a sum. Measured back to back on the same machine: **293 ms → 184 ms**, with the same
  curve to a thousandth of a pixel.
- **Each frame declares the band it bends, not the viewport.** `glass.js sheet()` takes a region per filter and the
  baker computes it from the pixels that actually moved: **61% of the viewport on average** instead of 100%, and the
  orb's frames are 20–40% of it. The field is exactly zero outside the band, so nothing is lost.
- **Flat instants are not frames.** The first, second and last instants displaced nothing, and each still cost a
  backdrop pass to show the page unchanged: dropped, with their times. 27 frames → 24.
- **The filters are built while the page is idle.** Twenty-seven filters is twenty-seven bits of SVG to parse, and
  doing it on the first frame of the moment was the one hitch in it; `prime()` builds them during the warm phase and
  the moment only swaps ids.

**What did not change.** The optics, the beats, the amplitudes and the look. The cost that remains is one backdrop
re-raster per frame — that is the technique, and the only lever left is fewer frames, which is a visible loss of
smoothness rather than a saving.

**Version.** 7.44.0; the cache key moves to `pl-v262`.

## What's new in 7.43.0

**No rays. A whiteness that tugs at the page, climbs, meets, and lets go.**

- **The god rays are gone.** A conic fan of light, a clipped white disc and a top-of-screen wash all read as beams
  shining on the app. The moment is refraction now: nothing in it is brighter than the page, it is only bent.
- **It starts at the bottom.** A faint white orb climbs from the bottom edge to the contact point, bending what it
  passes — the digits, the card edges, the button it crosses. That is the "barely visible glasslike" part: the orb
  itself is soft, and the deformation is what you actually see.
- **They meet, and the page is pulled.** At the top the field drags content toward the contact point: a hard inward
  tug for ~260 ms, which is the collision the whole gesture is about.
- **Then the exhale.** One thick ring — a third of the screen, flat-topped, not a hairline crest — leaves the point
  and travels out slowly, decaying as it goes. Thick and bodiless: a band of bending, with no rim, no light and no
  edge to find.
- **One timeline, two consumers.** `BEATS` in `pages/aura-wave.js` holds the four beats; the baked field and every
  CSS beat in `pages/aura.js` are derived from it, so the orb the eye follows and the field it refracts through can
  never disagree. `PACE` (1.15) still stretches both together — about 2.4 s in total.

**Version.** 7.43.0; the cache key moves to `pl-v261`.

## What's new in 7.42.0

**The NameDrop wave is the screen itself being disturbed, not a band sliding over it.**

- **It was an element that moved; it is a surface that changes.** 7.41 slid two panes of glass down the page, and a pane's
  displacement map never changes, so the "wave" was a lens-shaped strip with a hard rim. Now one full-viewport pane stays
  put and the *field it refracts through* evolves: `pages/aura-wave.js` evaluates a radial swell from the contact point
  at 29 instants, bakes each into a displacement map and a light map, and the pane swaps its filter as the clock passes
  each one. Every pixel of the viewport is displaced by a smooth gradient at every frame; there is no edge to find.
- **Same material, not a lookalike.** The swell's slope goes through `offsetOf()` (Snell's law through a slab, the same
  function the dock's rim uses), the crest is lit by `shine()` (the dock's Blinn-Phong + Fresnel), and the filter is
  built by the same `filterBody()` as every pane. `glass.js` only gained those three helpers and `sheet()`.
- **Five beats.** Pull-in (0-250 ms), a white-hot bloom with rays at the top-centre (200-500), the crest crossing the
  viewport with a caustic just behind it (350-1100), settle (900-1500). Nothing is left in the DOM afterwards.
- **Baked off the critical path.** `warmAura()` runs when Share opens, a few frames per task, ~0.5 s of work in total on
  a desktop and keyed by viewport size. If a touch lands before it is ready, the 7.41 bands play instead (`FLAGS.bandsOnly`
  forces them) and the next session gets the real thing.
- **Cost, measured.** Software-rendered Chromium at 390x844: one displacement pass holds 60 fps (worst frame 16.8 ms,
  92 frames in 1.5 s). The dock's three-pass colour fringe does not at this size (worst 66 ms), so `FLAGS.dispersion`
  ships at 0. Not measured: a real phone GPU.

- **The first real run of it was a blank screen.** The baked light map is a specular image built for a pill, and a
  viewport-sized pane painted it as a white sheet at the crest; and a `backdrop-filter` pane *inside* the aura's
  fixed, clipped, stacked wrapper samples an empty backdrop root and paints white too. The field carries the bend
  only, it is a direct child of `<body>`, and its CSS selector follows it there. Light comes from the bloom layers,
  which are gradients and cannot flood the page.
- **One pace constant.** `PACE` in `pages/aura-wave.js` stretches the baked schedule and the CSS beats together, so
  the moment can be slowed without the light drifting out of step with the crest. It is 1.3 — about 1.95 s.

**Version.** 7.42.0; the cache key moves to `pl-v260`.

## What's new in 7.41.0

**The wave is made of the same glass the dock is.**

- **It was lines before; it is a material now.** The NameDrop used to draw rings and a ripple — a picture of light
  travelling over the page. It is two bands of the app's own Liquid Glass instead: `pages/glass.js` paints them with
  the same optics it paints the dock and the Run pill with, so the digits, the cards and the buttons are
  **refracted** as the wave crosses them, not tinted.
- **`tag()` is the one new thing in the engine.** Its selectors are the app's furniture, found by a walk of the
  document; a pane that exists for one second is not furniture, so it asks for the material directly. Same `paint()`,
  same cache, same teardown.
- **Travel, not scale.** The band's box never changes, so the engine builds one displacement map for it and the GPU
  moves it — a resize per frame would rebuild a 256-entry optics table per frame.
- **A page module loaded twice is two modules.** `aura.js` imported `./glass.js` while the app imports
  `./glass.js?v=pl-v258`, so the engine it asked for was a second instance whose `on` flag was false, and the wave
  silently did nothing. It goes through `vq()` now, like every other lazy import in this project.
- **A wave you look through wants the bend, not the milk.** The pane rule's blur is tuned for a pill you look at;
  the bands override it to a third of the blur and more saturation, and drop the veil to 45%.

**Version.** 7.41.0; the cache key moves to `pl-v259`.

## What's new in 7.40.0

**One phone can prove the transfer works, and the app stops claiming to know whether the module is installed.**

- **Share ▸ Try it on this phone** (`?demo` only) runs the real transfer with both ends inside the page: two peer
  connections wired to each other with no signalling server, so the key, the chunks, the acks and the aura on
  connect are all the production path. The send screen reports what came back — *Received here · 1 file · 156 KB ·
  End to end encrypted* — because a demo that does not show the bytes arriving proves nothing.
- **The receiving half got its own channel.** `dc` was doing double duty: on a real pair it is the incoming channel
  for the receiver and the outgoing one for the sender, so one page could not be both. `rdc` holds the receiving
  end's channel and the receiver's two replies — the ack and the abort — go back the way they came.
- **The "installed" flag is gone, because both versions of it lied.** "The tab did not navigate, so the app
  launched" is false when Chrome silently ignores an intent — a download click was enough to make the row say
  installed — and a remembered flag outlives an uninstall. A web page cannot see another app, so the row no longer
  pretends to: one switch, one Get, and a line that says plainly that a tap doing nothing means it is not there.
- **NFC off now says so.** The module cannot present a tag with NFC disabled and the phone gives no other sign, so
  arming with NFC off raises a toast pointing at Settings; the install sheet has the same step, and it tells you
  how to confirm the install (Settings ▸ Apps ▸ PrintLoop) since there is no icon to look for.

- **It cannot be pinched any more.** `user-scalable=no` plus `touch-action: pan-x pan-y` on the shell: a page that
  zooms under two fingers is a page that looks like a tab, and the double-tap zoom on the controls is gone with it.
  Panning is untouched — every drag in the app is pan-x or pan-y. `desk.html` keeps its zoom: that one is a browser
  on a wall, where browser zoom is an aid rather than a tell.

**Version.** 7.40.0; the cache key moves to `pl-v258`.

## What's new in 7.39.0

**Two phones meeting now looks like something, and getting the module stops being a dead end.**

- **The NameDrop moment, for Liquid Glass.** When a share session actually comes up — the sender's channel opening,
  the receiver's data channel arriving — light that was waiting at the top of the screen is pulled into the
  ear-piece, blooms at the contact point, and leaves as a ripple through the app. Three rings converging, one hot
  core, two waves and a spill; about 1.6 seconds, all CSS, no canvas.
- **It only plays where glass is on.** `pages/aura.js` checks `html.lg-svg`, so Lite mode, a browser without
  backdrop-filter and `prefers-reduced-motion` all get the plain session and nothing else. One rule, in one place.
- **The aura takes the app's colour.** White light on a white page is fog, which is exactly what the first version
  rendered as; the rings, core and waves are mixed from `--seed`, so a blue app gets blue light and a green one gets
  green. The release is a ripple edge, not a filled disc — an edge reads as light moving, a disc reads as a tint.
- **"Get" now explains the two prompts instead of dropping you at a file.** Download → allow this source → install
  anyway, each named, with the reason Play Protect flags every APK from outside the Play Store. The sheet says
  plainly not to turn Play Protect off for the whole phone: the prompt is per install, and that is the only
  difference between this and any other sideload.

**Version.** 7.39.0; the cache key moves to `pl-v256`.

## What's new in 7.38.1

**The check button works, and the repo loses 700 lines of changelog from its front page.**

- **"Already installed? Check" never repainted.** It fired the probe, the probe marked the module installed, and
  nothing redrew the card — so the row only changed after a full reload, and every press looked like it had done
  nothing but start the download again. The probe takes a callback now and the card redraws in place.
- **The card moved out of `pages/app.js`.** Its markup, its copy and its three taps live in `pages/nfcmod.js`, so
  app.js places one call and asks one function; a feature no longer grows the file every other screen also lives in.
- **README is a front page again.** 35 release sections had accumulated under the screenshots — every release since
  7.15.1 — while `CHANGELOG.md` says in its own first line that it holds everything before the latest. They are back
  where that line says they go: README 808 lines → 98, one section.
- **Four dead imports.** `ppOf`, `goneAt` and `V` in `pages/app.js`, `SHELL` in `pages/sw.js`.

**Version.** 7.38.1; the cache key moves to `pl-v255`.

## What's new in 7.38.0

**Tap to send is a setting, and the app stops offering settings that cannot work on your phone.**

- **The tap is installable from the app.** Profile ▸ **Tap to send** shows the module, a 0.8 MB download from a
  GitHub release, and switches the Share screen's tap button on once it is there. No store, no file manager, no
  "find the APK": one button, and the release URL is fixed, so it is always the newest build.
- **The module has no icon and no screen.** It is not the old WebView wrapper: no launcher activity, no WebView, no
  INTERNET, no camera. It holds one share link and answers a reader. Nothing appears in the app drawer because
  there is nothing to open — the page drives it with three intents (`on`, `off`, `ping`).
- **Arming is a button, not a setting.** Chrome will not launch another app without a tap behind it, so the tag is
  armed from the Share screen and stops with the session. The setting only decides whether that button is offered.
- **The receiver needs nothing installed.** A tap on a phone with the PWA opens the app and joins from the link's
  fragment, because Chrome's WebAPK already declares the tag filters for the site's scope. Only the sender needs
  native code, and the old in-app reader — with its ISO-DEP reader and its permission dance — is deleted.
- **Settings that cannot work on iOS are not shown.** Tap to send is the one setting on that page an iPhone can
  never honour: no iOS app may emulate a tag, only read one. The row is absent there instead of present and dead.

**Version.** 7.38.0; the cache key moves to `pl-v254`.

## Try it

```bash
cd pages && python3 -m http.server 8000     # open http://localhost:8000/?demo
```

Demo mode runs a fake class in the browser: no server, no sign-in. Add `&coach` for the guided walkthrough.

```bash
npm install && npm test
```

## Host it yourself

No Cloudflare account needed: one Docker container runs the same worker and the same pages, with the data kept in
`./data` on your machine.

```bash
cp .env.example .env        # set PUBLIC_URL and DESK_PIN; PORT is 7420 unless you change it
docker compose up -d --build   # open http://localhost:7420
```

HTTPS, sign-in (Google or emailed codes), the roster, backups and the limits: [docker/README.md](docker/README.md).

## Built with

| | |
|---|---|
| **Frontend** | Cloudflare Pages, `pages/`, no build step, installable PWA |
| **Backend** | one Worker (`src/worker.js`) + D1 (data) + KV (file bytes) + one Durable Object (realtime + WebRTC signalling) |
| **Money** | none of it touches the server — the owner pays the runner directly |
| **Scale** | one class, ~60 students, one shop PC, Rs 200 cap per run |

API, architecture, security, deploy and tests: [DEVELOPING.md](DEVELOPING.md).
