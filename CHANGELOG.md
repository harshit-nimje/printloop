# PrintLoop changelog

Every release before the latest. The latest is on the [README](README.md).

## What's new in 7.37.0

**A tap moves a share, and the Android wrapper finally exists in the repo.**

- **The wrapper was a zip, not a page.** It shipped in `android-nfc-wrapper/` expecting `AndroidNFC` and
  `window.__plNfc` to already be on the site, and neither was: nothing in `pages/` had ever heard of it, so the app
  loaded the site and did nothing. It lives in `android/` now, and `pages/share.js` holds its half — broadcast while
  a link is worth reading, listen while the receive screen waits for a code, and stop for everything else.
- **A tap and a scan are one link.** The wrapper expected `?r=<code>#<key>`; the QR carries
  `#share=<code>&k=<key>`. `nfcLink()` builds the second one for both, so a tap cannot land on a page that joins
  nothing, and the key still never leaves the fragment.
- **Android to Android was never going to work.** A phone emulating a tag is an ISO-DEP card, not an NDEF tag:
  `Ndef.get()` returns null for it, so the in-app receiver read nothing from the phone beside it. `Type4Reader.kt`
  speaks the Type 4 Tag sequence itself (SELECT app → CC → NDEF file → NLEN → message), and the platform reader is
  kept for real sticker tags.
- **The card told the reader a lie.** The capability container declared `MLe` 59 and then answered with up to 256
  bytes, and a four-byte `SELECT` with no `Lc` read past the end of the buffer and took the service down mid-tap.
  Both fixed, and every APDU read is bounds-checked.
- **The broadcast was any `https` link.** The README promised our host only; the bridge checked the scheme and
  nothing else. It now checks host and a six-digit `share=` code, and answers `true`/`false` so the page knows.
- **The camera could not be granted.** WebView hands the page a camera request that needs the app's runtime
  permission; granting it without asking throws, so the QR scanner failed on the first try. The wrapper asks now.
- **Tapping a link opens the app** (`VIEW` filter on the site host, host taken from `siteUrl` in
  `app/build.gradle.kts`, `singleTop` so it arrives in `onNewIntent`). The tag reader stops in `onPause`; the WebView
  does not, because freezing its timers would stall a transfer the moment someone switches apps to open the file.

**Version.** 7.37.0; the cache key moves to `pl-v253`.

## What's new in 7.36.3

**A record that does not jump, and two routes that answered a wrong shape with a 500.**

- **"Your record" counted a payment you made only after the print was deleted.** The live half of the read looked at
  rows where you are the owner or the runner; a classmate who asked for one extra copy is neither. Their Rs 10 sat in
  the row unread until the 35-day sweep wrote it into `tally`, so `spent` read 0 for five weeks and then jumped. The
  row set is the same one `src/tally.js` credits now: owner, runner, and everyone in `wants`.
- **`/api/seen` and `/api/jobs/batch` 500'd on a body that was not a list.** `(body.ids || []).slice(0, n).map(...)`:
  a string is truthy and has `.slice`, so `.map` threw out of the route and the caller got "Server error" for typing
  the wrong shape. `src/routes/files.js` has always guarded this field; the other two do now, and the answer is the
  same one an empty list gets — nothing selected.
- **`/api/desk/board` had a `const ip = new Map()`** inside a route whose own `ip` is the caller's address. It worked
  only because every read came after the declaration; it is `perPrinter` now.

**Test.** `length >= 4` in the SHOP-table test could not fail — drop a state and the count still passed — so it is an
exact set now. Two behaviour tests cover the record before and after the sweep, and a bad body on both routes.

**Version.** 7.36.3; the cache key moves to `pl-v252`.

## What's new in 7.36.2

**Two switches that lied, and a route that could not keep its promise.**

- **The automation switch stopped working on the second visit.** The To-Do room's lists are drawn from the objects
  in `S.items`, and `load()` replaces every one of them; `resig()` exists to unwire the rows drawn from the old
  copies. It listed the tasks, the reminders and the files — not the automations. So after closing and reopening the
  room, every automation row kept a handler holding the discarded object: the switch flipped under the thumb, the
  server heard it, and the next draw put it back. `els.ruleList` is in the list now.
- **One early attempt killed an automation for the rest of the session.** `tick()` fires a due rule and, on a
  failure, kept the rule's id in `tick.busy` when the answer was a 409 — on the reading that 409 meant "already
  fired". It does not: the only 409 `/rules/:id/fire` sends is `too-early`, which is a phone whose clock runs up to a
  minute ahead of the server's. The one answer that is genuinely final, `already-fired`, comes back 200 and marks the
  rule done. A transient answer now releases the id and waits a minute instead of disabling the automation until the
  tab is reloaded.
- **`/api/ice` could answer 500, the one thing it exists not to do.** The TURN reply is normalised into a list before
  it is used — except on the line that looks for a `turn:` entry, which called `.some()` on whatever Cloudflare sent.
  A reply whose `iceServers` was not an array threw out of the route, and the browser read the 500 as "no ICE at all"
  — the exact failure the surrounding code was written to prevent.
- **The test that pinned the first bug now pins the fix.** `test/audit.test.mjs` asserted the `resig()` line
  character for character, list included, so the three-list version passed as correct. It asserts all four now.

**Version.** 7.36.2; the cache key moves to `pl-v251`.

## What's new in 7.36.1

**Share is an ordinary page again.**

- **7.35.2 over-fixed it.** Share stopped sliding in at all, while every other tab still arrives from the side its
  dock button sits on. It is a tab like the other four and the motion was never the problem — the content moving
  inside it was, and 7.35.3 removed that. The `if (to === "share") return;` special case is pruned; no new motion was
  written.
- **Nothing inside re-animates.** `pageSlide()` runs after the module has mounted, so the slide carries the real
  content instead of playing on an empty box, and the rise that used to replay on every entry stays gone.
- **The header lost its chevron.** A back arrow made the page read as a sheet stacked on Chat; every other dock page
  has a header that is a title and nothing else, and the way out is the tab bar you came in on. The steps inside the
  flow keep their own way back — Receive had one, and Send's two screens have one each now.
- **A file sent to the shop PC says how many pages it has.** `pages: 0` was a literal, and the counter screen reads
  the count off the meta the sender puts in front of the bytes, so everything that arrived from this page read "0
  pages" and the page-range field had nothing to offer. It is the count a print already gets: the PDF's own pages,
  one for everything else. The pick sheet shows it too, before you send.

**Version.** 7.36.1; the cache key moves to `pl-v250`.

## What's new in 7.36.0

**The counter can see what is coming, the record survives the sweep, and a print you have already made is one tap.**

- **The shop had no idea what was walking in.** The desk's board only ever read rows with a `shop` state, so a
  classmate carrying six prints was invisible until they were at the window with a phone. Every one of those rows has
  carried pages, copies, sides, colour, size and a due time since it was posted, and the counter's screen already
  polls: a strip above the list now says how much paper is coming today, on which machine, and how much of it is
  already late — so the twenty-eight-page job can go on the printer before the runner arrives. It is a forecast, not
  an order: no file names, no bytes, and nothing on it is paid to the shop yet.
- **"Your record" reset itself every term.** The profile page summed it live from `jobs`, which the hourly sweep
  deletes at 35 days, under a heading that said lifetime. The sweep now writes what a row meant into a `tally` table
  on the way out — one row per person per month — and the page reads both halves. A job is in exactly one of them,
  because it is only ever tallied at the moment it is deleted.
- **The print you already made is the one you make most.** The Shop sells header sheets in tens because the same
  document goes again and again, and the only way to print it twice was to find the file and fill in five fields. The
  last four prints now stay on the phone (IndexedDB, cleared from the sheet) with the settings they went out with, and
  a row under the file picker fills the sheet back in.
- **The demo is on the front door.** A deployment is gated on one college's domain, so nobody else can ever sign in
  and the product was invisible to them. The sign-in wall now carries one line into `?demo&coach` — a whole fake
  class, no server, no account.

**Version.** 7.36.0; the cache key moves to `pl-v249`.

## What's new in 7.35.3

**The Share page stops announcing itself.**

- **Nothing rises on the way in.** The 10 px rise was written as "content that just arrived", but Share is torn down
  on every exit (`setPage` empties `#pgshare`) and rebuilt on every entry, so the first paint of a visit was
  indistinguishable from new content: the drop zone and every row slid up, staggered by 50 ms, each time the tab was
  tapped. 7.35.2 stopped the page itself sliding in; this is the motion inside it. `zenRise` and its five rules are
  gone.
- **What marks a real event stays.** The six code digits still land one after another (`zenDigit`), and the tick still
  pops when a transfer completes (`zenPop`). Those happen once, on a change of state, which is what the rise was
  trying to say.

**Version.** 7.35.3; the cache key moves to `pl-v248`.

## What's new in 7.35.2

**Four things that moved when they should have stayed still.**

- **The bottom of the app no longer falls off.** `#app` was sized `calc(100dvh - env(safe-area-inset-top))` inside a
  body that was `height:100%` — the initial containing block. Those are not the same number once the browser's own
  chrome moves, and a reload lands with the URL bar hidden, so `dvh` grew past the body, `body{overflow:hidden}` cut
  the bottom off the shell, and the dock ended up under the tab bar with the tab bar off the screen. `html` and `body`
  follow `dvh` now, and `#app` is `calc(100% - env(safe-area-inset-top))` of that: it cannot be taller than its parent.
- **"Server error" is no longer a thing you are shown.** A cold open fires `/api/state`, `/api/config` and a socket
  ticket at once, and one of them now and then lands on a hiccup and comes back 500 with the worker's own two words
  in it. The state read retries once quietly, a 500 that survives that shows the "can't reach PrintLoop" screen in
  words instead of toasting the server's sentence, and the config read — the last nicety of a boot that already
  worked — can no longer throw out of `boot()` and put an error over a working app.
- **Share arrives still.** It was the one page that slid in 26 px from the side, and it slid in on an empty box: the
  module mounts after the swap, so the move played alone and the content then appeared on top of it. Every other page
  is a tab beside the one you were on, which is what that motion was for. Share is not.
- **Smooth motion stays on, and the page measures when you look at it.** Data Saver and a battery under 15% used to
  answer with `setHr(false, true)`, and `setHr` writes the preference — so one flat afternoon on a bus deleted
  `pl-hr` and switched the mode off for good, with only a switch sitting at off to show for it. The saved choice is
  the owner's; a gate pauses the mode while the condition holds and brings it back when the charger goes in or Data
  Saver goes off. The Appearance page also re-measures on every entry now instead of quoting the first reading for
  the rest of the session, and rewrites the sentence under the switch in place rather than re-rendering the page from
  inside its own measurement.

**Version.** 7.35.2; the cache key moves to `pl-v247`.

## What's new in 7.35.1

**The shop tile reads properly, the picker takes more than one file, and a page can no longer come up blank.**

- **"Send to the shop" was one word per line.** The full-width tile was a flex row with `flex:1` on the title, so a
  473 px row split three ways and the title got 109 px. It is a two-column grid now: icon beside a stack, title and
  subtitle each on one line.
- **The picker was single-file.** `multiple: ""` reads as true and is not — `ui.js` sets boolean attributes with
  `el[k] = !!v`, and `!!""` is false. It is `multiple: true`.
- **A page could come up invisible.** The enter class (`in-r`/`in-l`) was removed only on `animationend`; an
  interrupted swap fires `animationcancel`, and a browser that skips animations fires neither, so the page kept the
  animation's first frame — opacity 0 — and read as blank. The class is cleared on both events and by a 400 ms timer.
- **And the Share page's content could stay invisible** for the same reason: its rows animated with `both`, which
  pins the element to the from-frame (opacity 0) until the animation runs. Nothing there has a delay, so the fill
  bought nothing and cost a blank page when the animation was skipped.

**Version.** 7.35.1; the cache key moves to `pl-v246`.

## What's new in 7.35.0

**Smooth motion is always offered, and the Share page can send files to the shop PC.**

- **The switch stopped disappearing.** It was drawn only when the screen had *measured* 90 Hz or more, and the
  measurement is the unreliable part: an adaptive panel idles at 60 Hz, so the same phone read 120 one morning and 60
  the next and the setting vanished. Hiding a setting because a measurement is unsure was the wrong call — the mode
  only makes each frame cheaper, which is worth having on a 60 Hz screen too. The card is always drawn now, the
  sentence under it says what was measured and what that means, and nothing switches the mode off behind your back.
- **Share → Send to the shop.** Pick one or several files, and the sheet shows them with the two doors every runner
  already knows: scan the QR on the counter screen, or type its six digits. Same handshake, same pipe, no run behind
  it — `/api/drops` now takes `files: true` and adopts the PC's code without touching a job.

**Version.** 7.35.0; the cache key moves to `pl-v245`.

## What's new in 7.34.0

**The shop PC says what the batch needs, a print at the window can go back to the queue, and the boot screen can no longer trap you.**

- **The 2-sided switch explains the batch instead of repeating one sentence.** Under it: how many documents asked for
  2-sided, how many end on an odd page, and therefore whether a blank back is needed at all — "every one of the 3
  ends on an even page, so no blank back is needed" instead of a line about blank backs over a batch that needs none.
  The switch itself still defaults to "every document asked for 2-sided": a 2-sided document printed on a 1-sided
  dialog puts every page on its own sheet, so turning it off because nothing needed a blank back would double the
  paper.
- **"Not printed · back to the queue" works from the window too.** The desk offered it for `printed` and
  `collecting`, but the state machine only allowed `printed → paid`, so from the window the tap matched no row and
  changed nothing. `collecting → paid` is allowed now, and the toast says "Back in the queue · not printed" instead
  of the `paid` step's "Money in · ready to print".
- **The boot screen cannot trap the app.** It left only when the app said it was ready, so a module that 404s against
  a shell cached from an older deploy, or a connection that dies mid-load, left the bar at 88% for ever. Two floors:
  the app reveals itself after six seconds whatever it thinks, and after nine the boot screen itself offers the one
  thing that fixes it — "tap to reload".

**Version.** 7.34.0; the cache key moves to `pl-v244`.

## What's new in 7.33.1

**Smooth motion stops appearing and disappearing on a screen that can do it.**

- **The reading is remembered.** The switch existed or not depending on one 31-frame sample taken the first time
  Appearance was opened. An adaptive panel (LTPO) idles at 60 Hz, and `requestAnimationFrame` is throttled to
  whatever the panel is doing right now — so a quiet moment read 60 on a 120 Hz screen and hid the card. The best
  reading this phone has ever given is kept in `localStorage`, and that is what the switch is tested against.
- **The sample is taken on every cold open**, during the boot animation, which is the one moment the panel is
  certainly at peak — not only when the Appearance page happens to be opened.
- **Warm-up frames are dropped** (the first six describe the page settling, not the panel), the sample runs 45
  frames instead of 31, and the reading uses the 5th percentile of the deltas rather than the 10th, because the
  panel's ceiling is what is being measured, not its average.

**Version.** 7.33.1; the cache key moves to `pl-v243`.

## What's new in 7.33.0

**The "Needed by" picker is the opacity slider's control, and haptics and notifications are switches.**

- **One slider, two jobs.** The due picker was the last native `<input type=range>` in the app. It is the wallpaper
  opacity slider's control now — a puck the finger owns, pointer capture so a drag that leaves the track still moves
  it, a thicker line under a finger, and no native range fighting the sheet for the gesture — keeping what the due
  picker had: eight named stops (1 h … 3 days), a readout in the unit the person thinks in, ticks that fill as the
  puck passes, and a tick per stop.
- **Haptics is a switch**, not a test button. Off means nothing in the app buzzes (the helper checks the preference,
  so no call site has to); turning it on fires the two-beat pattern, which is also the "does this phone buzz at all"
  answer. A browser with no vibration API shows the row disabled with the reason.
- **Notifications is a switch too.** On asks for permission as before; off drops the subscription at the push
  service and the row at the server, in that order. Blocked, unsupported, not-installed and not-configured are facts,
  not settings, so the switch is disabled and the row says which one it is.

**Version.** 7.33.0; the cache key moves to `pl-v242`.

## What's new in 7.32.0

**The tab puck is the Run pill's material, and it lifts over the icons while it travels.**

- **One material instead of three.** The selection puck had its own resting glass, its own clear-glass look under a
  finger, and a separate `.pl-glass.pl-lens` rule on top. The puck is the only pane the engine marks `pl-lens`, so
  its optics live with it now, and it wears the Run pill's fill (`rgba(255,255,255,.04)`).
- **In flight, or under a finger, it rides over the tabs** (`z-index:2`, `pointer-events:none`) — a
  `backdrop-filter` can only bend what is painted beneath it, so at rest the puck sits under the icons and the
  active label stays crisp, and while it moves the icons bend as it passes. Taps still go to the tabs.
- **The lens optics were retuned:** a wider, softer lip (bevel 12 → 18) and a quieter fringe (dispersion .34 → .30)
  on a slightly thinner slab (30 → 28).
- **A lite phone keeps its tier.** The puck's rule carries a doubled class so it can beat the generic pane rule
  without `!important` — which also meant it silently beat the lite override, putting the blur back on phones that
  were promised saturation only. The override names the puck now and wins again.

**Version.** 7.32.0; the cache key moves to `pl-v241`.

## What's new in 7.31.1

**The haptics were the right API at a duration no motor can reach.**

- **A tick is 15 ms now, a press 25.** 7.30.0 and 7.31.0 shipped 6–8 ms pulses. A rotating motor — what every
  budget and mid-range Android has — takes 20–50 ms to reach perceptible amplitude, and the system rounds a short
  pulse down to nothing. The one call anybody reported feeling was the To-Do long-press at 12 ms, which is the
  dose-response that says the API worked and the number did not.
- **Appearance has a "Feel it" row.** One button, one two-beat pattern (`20, 60, 40`), so "is it me or the app"
  takes five seconds instead of a laptop and a remote-debug session. On a browser with no vibration API — every
  iPhone — the row says so instead of offering a button that cannot work.
- **The test refuses anything under 12 ms**, so the durations cannot quietly go back to being unfelt.

**Version.** 7.31.1; the cache key moves to `pl-v240`.

## What's new in 7.31.0

**Haptics where your thumb actually is, and a refresh-rate mode that leaves the decision to the phone.**

- **The due-time slider ticks once per stop.** Eight sticky stops are eight detents, and the finger is on the track
  for the whole drag — the one gesture a phone is built to answer with a buzz. It was silent.
- **Add a print and Run tick.** So does every shop variant tap and every qty step in the cart, next to the copy
  steppers that started ticking in 7.30.0. Android only: iOS Safari has no vibrate API, and nothing waits on it.
- **The high-refresh mode now follows the screen it is running on.** A flag saved on a 120 Hz phone used to keep
  painting a 60 Hz one in a mode its owner never chose there, and only the Appearance page ever checked. It is
  checked once per cold open now, with the same two samples the card uses so one busy second cannot take the
  setting away.
- **And the card says what it is.** Nothing here asks for a refresh rate, caps one, or holds the panel above what
  the OS chose — a page cannot. With the mode off the app touches nothing and your phone decides exactly as it
  would anywhere else; with it on, each frame costs less to draw, so more of the screen's own frames arrive.

**Version.** 7.31.0; the cache key moves to `pl-v239`.

## What's new in 7.30.0

**A tap you can feel, in one place instead of five.**

- **One `buzz()` in `pages/ui.js`, and nothing calls `navigator.vibrate` directly.** The app had four hand-rolled
  calls with four different durations and no rule between them, and the two places a thumb actually wants a tick had
  none at all.
- **The copy steppers tick now** — `+` and `−` on a card, and the pages/copies stepper in the add sheet. Every one of
  them goes through `bump()`, so it is one line for the whole app.
- **The welcome film ticks when a panel lands** under the swipe, and once more on Continue or Skip. Not on the first
  paint — a buzz when the film opens reads as a notification.
- **Android only, on purpose.** iOS Safari has no vibrate API; the call is optional, so it is a silent no-op there
  rather than a broken one, and nothing in the UI waits on it. Durations are 6–12 ms: a tick, never a buzz.

**Version.** 7.30.0; the cache key moves to `pl-v238`.

## What's new in 7.29.0

**The batch is set once, and a picture shows up everywhere a person does.**

- **Your batch is set once and cannot be changed.** It decides which prints land in a feed, so moving it later
  re-files other people's prints under a different batch — a card that says "batch 2" half of batch 2 can no longer
  see, and the half that can see it was never meant to. It was one move a month; it is now the class rep's job,
  like the roll number. Two things may still set it: the roster, and a promotion, which moves the class and clears
  it. The card stops offering chips and a Save once it is set, and says why.
- **One avatar, everywhere.** `avV` drew initials while `avEl` drew the picture, so a classmate's photo appeared in
  Settings and nowhere else: not on their card in the chat, not in the ledger, not in a sheet. Both are one rule
  now. And the header circle set its own text, so the one avatar everybody looks at could never be a picture at
  all — it is the same markup as every other avatar now, and a picture you just saved reaches it on the same paint
  instead of waiting for the next poll.

**Version.** 7.29.0; the cache key moves to `pl-v237`.

## What's new in 7.28.1

**The welcome film glides at the display's rate instead of stepping.**

- **The parallax is one rAF loop, not a write per panel per scroll event.** `scroll` is delivered at the browser's
  own cadence and is throttled hard during iOS momentum, so the layers stepped instead of gliding — that is the
  30fps feel. The loop now reads the position once per frame, writes only the panel under the finger and its
  neighbour, and stops as soon as the track settles, so it is a display-rate glide while you swipe and nothing at
  all while you read.
- **The moving blur is gone.** `backdrop-filter` on the glass cards re-reads and re-blurs the backdrop per layer per
  frame, which is the most expensive thing a mid-range phone can be asked to do. The fill is a smoked dark instead
  of a white wash — the blur was averaging the dark background in anyway, so it looks the same or crisper, and the
  white type stays legible where the card crosses the white paper.
- **The layers are promoted while they move** (`will-change: translate` on the current panel's layers only), and
  `--p` is a typed `@property`, so a frame is a transform update rather than a style recalculation.

**Version.** 7.28.1; the cache key moves to `pl-v236`.

## What's new in 7.28.0

**A new welcome film, and the last five findings of the 7.24.0 audit.**

- **The welcome is v4: four panels you swipe, layers drifting at different depths.** A scroll-snap track with
  parallax — the paper stack, the glass price card, the class pass — instead of the 7.14.0 film's auto-advancing
  scenes. Prices still come from `core.js`, so the ₹25 on screen is what the shop charges. Two things the patch
  itself did not carry, added back: `maybe()`, without which the welcome replays on every cold open, covers the
  shop PC's own screen and hijacks a share or login link; and `steps()`, which the module already exported.
  Instrument Serif went with the old design, so its two faces (43 kB, precached) are out of the shell.
- **The dead `changes` table is no longer created.** The admin approval flow was removed in 6.3.3 and nothing has
  read or written the table since. `migrate-v2.6.sql` stays — it is the record of what a live database ran, and
  those rows are the only trace of what was approved before 6.3.3 — but a fresh database no longer makes a table
  for a feature that does not exist.
- **A refused tap no longer undoes a tap that succeeded.** The optimistic rollback restored a snapshot taken before
  *its own* write, so with two writes in the air the second one's refusal also threw away the first one's change,
  which the server had already accepted. It restores only when it is the only write in flight; otherwise the
  refresh is the authority.
- **A batch fetches its files four at a time.** Twenty-five files were twenty-five round trips before the printer
  started. The merge stays serial and in the desk's own order, because the stack's order is what the counter reads
  out loud.
- **One spelling of "not found".** `src/routes/shop.js` answered its own 404 on its last line, so an unknown
  `/api/shop/…` path replied differently from every other unknown path, and a route added to a later module under
  that prefix could never answer. It returns `null` now, like the other route modules.
- **A jam has a way back on screen.** "Printed" is stamped before the paper exists, and the undo lived behind the
  dots menu — not where anyone looks with a jammed printer and a student waiting. The print toast now carries
  "Nothing came out", which puts the order (or the whole batch) back in the queue.

**Version.** 7.28.0; the cache key moves to `pl-v235`.

## What's new in 7.27.0

**A private print stays private at the counter, and an edit stops undoing three things it should keep.**

- **Shop news goes to the people the print belongs to.** Every event the shop flow sends (sent to the shop, the UPI
  reference, printed, at the counter, handed over, disputed, undone) went to the whole class socket with the file
  name in it. A `vis=self` print promises the class never learns it exists, and a batch print is its batch's. They
  now carry the same audience (`aud()` in `src/visibility.js`) as every other event on the row.
- **An edit keeps "count not verified".** The edit route never passed the flag, so `editJob` wrote 0: fixing a typo
  in the note of a `.docx` told the runner its page count had been checked. A new file is judged afresh, and no new
  file keeps the row's flag unless the stored file is a PDF the server just counted.
- **An edit loses to a classmate who joined first.** "Others joined this print" was a read; the write did not
  carry it, so a +1 that landed in between was repriced anyway. The UPDATE now compares `wants`, and the new bytes
  go in only after the row is won, so a runner who took the print in that gap never gets a file swapped under them.
- **A new file on an edit lives as long as the job.** With no new deadline in the body, the file's lifetime was
  measured from a made-up four-hour due time, so it could expire while the print was still in the feed.
- **`/api/drops`** no longer deletes expired codes on every send (the hourly cron owns that, and the adopt query
  already ignores them), and a non-string id in the body is a string instead of a 500.

**And the worker is split by job instead of by history.** `src/worker.js` was the entry point, the Durable Object,
the email senders, the job state machine and both crons in one 496-line file. It is the entry now (190 lines: CORS,
the session, the bag, the route order). Nothing changes on the wire; every test runs unchanged apart from where it
looks for a line of source.

- **`src/jobs.js`** has the whole job model: `createJob` and `editJob` were already there, and `actOn`, `preload`,
  `attachRun`, `payLog`, `pj()` and the money helpers joined them.
- **`src/cron.js`** is both crons and the two sweeps; **`src/hub.js`** is the Durable Object and `hubPing()`;
  **`src/mail.js`** is the senders and one `mail()` loop (the code email and the watchdog each had their own).
- **One rule each, where there were copies.** `countPages()` in `src/pdf.js` decides which uploads the server can
  count (the post, the edit and a To-Do automation each spelled out "a PDF up to 8 MB"). One upload check for a
  post and an edit. The To-Do automation rings the class through `hubPing()` instead of its own copy. The desk's
  three "tell everyone" blocks and the two `tellDesk`s are one each, and Google's `id_token` is read in one place.
- **Dead names out:** eleven destructured-but-unread names in the route files, an orphan `let m;` in two of them,
  and `pdfPages` from the bag.

**Version.** 7.27.0; the cache key moves to `pl-v234`.

## What's new in 7.26.0

**The card in the chat is its own file, and the deployment's hosts are named once.**

- **`pages/feed.js` — the timeline, the action row, the chips and the card.** They were the middle of `app.js`
  (3,062 lines): a pure function of (job, viewer) sitting in the biggest file in the repo, where every feed change
  edited it. A card button carries `data-act` and `data-id` and app.js's one click listener does the rest, so the
  whole block needed no callbacks — the same seam `shopflow.js` took in 7.18.0. `stepperV` went to `ui.js` beside
  `fileIco` (the add-print sheet draws it too) and `isOrder` to `core.js` beside `isShop`. The run sheet stays
  where it is: it is threaded through the pay flow and the click dispatcher, not a render block, and half an
  extraction would be worse than none.
- **A printed card says it once.** The timeline read "Printed · collect from <runner>" and the action row below it
  read "Collect from <runner>" with the Received button — the same sentence twice, one line apart, with the name
  as the only thing that varies.
- **The two hosts this deployment answers on are named once.** `deploy.yml` had them inline in the verify step; they
  are now `API_HOST`/`SITE_HOST` at the top of the job, and `pages/_headers` says in words that its CSP pins the
  same two by hand. A worker rename or a custom domain is these places and nothing else — and getting it wrong
  fails in the two quietest ways there are: a console-only CSP error, or a "version skew" about something that is
  not a version.

**Version.** 7.26.0; the cache key moves to `pl-v233`.

## What's new in 7.25.0

**Six things that were quietly wrong underneath, none of them visible on screen.**

- **The R2 file sweep walks every page.** `cursor` was declared, passed as `undefined` and never taken from the
  reply, so one page of a hundred objects an hour was all that was ever examined. The test that covered it used a
  fake `list()` that ignored `limit` and `cursor`, so it could not fail. Both fixed: the sweep loops until
  `truncated` is false, and the fake pages like the real thing.
- **`pj()` takes the viewer's id, and now always gets one.** `src/routes/jobs.js` passed the whole user object,
  which made `runner !== me` always true and `wantsOf(r)[me]` the key `"[object Object]"` — the `upi` field was
  silently null instead of wrong. Harmless only because that reply is always a freshly posted, still-open row.
- **The bag lost 26 keys no route reads.** `CE`, `PP`, `SH`, `bill`, `check`, `costOf`, `payersOf`, `payLog`,
  `hubPing`, `pushEvent`, `pushTo`, `handleTodo`, `runDueReminders`, `runDueRules`, `sweepFiles`, `tidy`,
  `watchdog`, `L`, `HOME`, `OVER`, `LEASE_TAKE`, `DONE_KEEP`, `SENDERS`, `qt`, `swept`, `origin` — this file calls
  those itself. Each was a name a route could destructure into `undefined` without a word. The four groups left are
  what a route may actually ask for, and a new test fails CI if the bag and the routes disagree in either
  direction.
- **A share code no longer scans `shares`.** Creating one ran `DELETE FROM shares WHERE exp<=?` on an unindexed
  column — the same cleanup `/api/pair` had already had removed for exactly that reason. The hourly cron owns it.
- **`pay_log` is trimmed at a year.** It is the one table the job sweeps must not touch, and "must not be swept"
  had become "is never trimmed". A year outlives any argument over a ₹200 print.
- **The profile record is bounded.** `GET /api/profile` read every row you had ever owned or carried. It now takes
  the newest 2000 — bounded, not windowed, because the card says "Your record" and a window would quietly change
  what that number means.

**Version.** 7.25.0; the cache key moves to `pl-v232`.

## What's new in 7.24.1

**Three numbers that were wrong on the money path, found by an audit of 7.24.0.**

- **The counter board keeps the newest orders, not the oldest.** It was `ORDER BY gid, created LIMIT 300`, so the
  three hundred rows it kept were the three hundred *oldest*: once that many uncollected orders existed, a new paid
  order was not in the reply at all — money in, order invisible. Newest first now, and the reply carries
  `truncated` so the desk says which end it cut.
- **An order the shop never collected stops eating a board slot after fourteen days.** `shop IN
  ('paid','printed','collecting')` was excluded from *both* sweeps with no clock, so an abandoned order lived for
  ever — one board slot, permanently. It now settles to `collected` at fourteen days, which is the state that
  already means "the sweep owns it from here": gone at 35 days, `pay_log` keeps the claim.
- **The ₹200 run cap stops charging a runner for their own +1 copies.** At the moment of the `take`, `j.runner` is
  still null, so `cost(j)` billed the taker for paper they hand the xerox — the same copies the SQL half of the
  comparison already subtracts (`CEW`). A runner carrying ₹150 was refused a ₹50 print because their own copy made
  it read as ₹250 of fronting.

**Version.** 7.24.1; the cache key moves to `pl-v231`.

## What's new in 7.24.0

**Everything you can press has an edge, and the destructive one says so.**

- **The ghost buttons and the copies stepper get the run pill's hairline** — one line of `--line`, no shadow, no lift.
  A chip with no border on a glass card read as a patch of the card rather than as something to press, which is the
  contrast problem in the screenshot, not the text colour.
- **Withdraw is orange, before you press it.** `.act.ghost.danger` — the same hairline in `--urgent`, with a faint
  urgent wash on hover. Every withdraw/remove button in the app carries the class now, including the shop card's.
- **The stepper was 46px beside 44px buttons.** It is 44px with 38px keys: the difference was 2px and it read as a
  mistake in every card that had both.
- **A note is an aside, not a field.** The filled chip read as a disabled input and competed with the buttons under
  it. It is a 2px left rule and text now.
- **Unselected chips get the same hairline** (print, ink, batch, who-sees-it), so "selected" means the accent ring and
  nothing else has to change to say it.

All of it is CSS — no script, no new bytes worth measuring.

**Version.** 7.24.0; the cache key moves to `pl-v230`.

## What's new in 7.23.0

**The receiver is a two-panel page now.**

- **Left: the pair panel.** "Scan to pair", the QR, an *or type the code* rule, the six digits, the status and the
  diagnostics — one card that sticks in place while the right side scrolls.
- **Right: what is being received.** The files, the batch controls, and a plain empty state that says what to do
  ("Run → Send to PC") instead of a blank column.
- **Why it was broken:** the whole page was one `max-width:640px` column centred in the window, so a counter screen
  showed a QR code in the middle with empty paper either side. It was also *inside* `#app`, a 520px phone column —
  no layout could have filled a desktop while the overlay lived in that box. `#shoppc` is `position:fixed` now and
  takes the window.
- **It costs nothing.** One CSS grid, the same nodes, no new script and no image. Measured on the receiver:
  **469 kB total, 808 ms, 223 DOM nodes** — the two-panel change itself is about 1.5 kB of CSS, because a shop
  counter PC is the slowest machine this app runs on. The breakpoint is 899px; a phone still gets one column.

**Version.** 7.23.0; the cache key moves to `pl-v229`.

## What's new in 7.22.0

**The slider has a body, and the action row has one height.**

- **"Needed by" is a track, not a dot on a line.** A 4px rail, the part of it you have travelled filled in accent,
  eight dividers placed at the exact travel positions, and a thumb that lifts and gains a halo while you drag. The
  dividers grow as the thumb approaches and turn accent once it has passed, so the scale reads as progress with
  milestones. Everything moves on one spring (`cubic-bezier(.34,1.42,.5,1)`), so it behaves as one object.
- **The axis labels are gone.** The readout above already says "3 days from now" in the unit you think in; eight
  little labels under eight little ticks were twenty pixels of repetition on the tallest sheet in the app. The slider
  is ~20px shorter and reads faster.
- **The primary button is no longer taller than its neighbours.** `.act.green` had `border:1.5px`, so "Carry it" was
  3px taller than "Withdraw" and "Shop" beside it — the primary read as *bigger* instead of *brighter*. The ring is
  an inset shadow now, the row pins every action to 44px, and below 420px the actions share the width equally.
- **Contrast on the feed cards.** `--muted` was `#8A91A0` on dark, which failed on a glass card over a photo — the
  spec line and the "Copies" label were the worst of it. It is `#9AA2B1` now, and the light theme moved a shade
  darker too. The empty progress bars were drawn in `--line`, a hairline colour, so they read as a gap in the card;
  they are `13%` of the ink now.

**Version.** 7.22.0; the cache key moves to `pl-v228`.

## What's new in 7.21.0

**A due date you can actually say, a run you can announce the night before, and Settings that stays put.**

- **"Needed by" is a stepped slider, not three chips.** Eight sticky stops — 1h, 2h, 3h, 6h, 12h, 1d, 2d, 3d — for a
  value the server has always taken in hours. The chips offered 1 hour, today and tomorrow, so a 3 pm lab could not
  be said and a Monday deadline could not be said either. It reads in the unit you think in: hours while it is close,
  days once it is not.
- **A run may be announced a day ahead** (was 12 hours), in the picker and in the worker. "Tomorrow before the lab"
  is the most common thing a runner wants to announce, and the old ceiling refused it.
- **Back inside Settings goes back to Settings.** Appearance and Ledger are pages reached from Profile, and pages
  were never in the history at all — so the phone's back gesture left the app. They push one layer now, like any
  overlay, and back closes them onto Profile. The header's own back button closes the same layer, so the stack stays
  honest either way.
- **"Delete for me" has an edge.** A destructive action with no border read as a line of red text floating in the
  sheet. Same colour, a real border: it should look pressable right up until it is pressed.
- **The refresh is quieter.** It turned on an eased curve *with* a second hairline ring turning beside it, which read
  as decoration on a control you press for half a second. One arc, one speed, same 130 ms fade before the reload.

**Version.** 7.21.0; the cache key moves to `pl-v227`.

## What's new in 7.20.0

**Your picture, your roll number, and a wallet where the moon was.**

- **The picture is compressed to a budget, not a guess.** 256 px square, cropped from the centre with EXIF applied
  first (a phone photo used to be cropped sideways), then the lowest JPEG quality that fits **24 kB** — stepped down
  from 0.82. A 251 kB photo goes in, a 22.6 kB data URL comes out, and the route's 60 kB limit is never near.
- **The group list shows the picture.** It was being stored, served and drawn on your own card, and the one screen
  where you look at your classmates drew a letter anyway.
- **A roll number, set once.** In onboarding and in Settings, written on the first profile save and refused after
  that (`409`, with the reason). It appears as a quiet grey `#tag` beside a name in the group list — so a classmate
  who calls themselves something unguessable is still findable. It is not a chip and not a colour: a fact, not a
  state. Once set, the field is a value, not an input.
- **The moon is a wallet.** The header's theme toggle was the least-used control on the busiest screen, and the theme
  already lives on Appearance with the rest of the look. That slot opens the **ledger** now, which is the thing a
  student opens this app to check.
- **A profile page opened too early crashed.** `profileV` reads `me` on its first line, so tapping Profile before the
  state had landed threw inside a click handler and left the page half-painted. It says "Loading your profile…" and
  draws itself when the state arrives.

### On the migrations
They are consolidated: `src/schema.js` is one table of columns the worker adds to a live database itself, and its
header records what it replaced — six copies of `let x = null; x ??= ALTER …`, each with its own opinion about which
errors to swallow. The remaining sharp edge was that a caller had to *remember* to `ready(env, "col")` and to take
`ready` out of the context; I hit both while adding `roll` (a 500, caught by the suite). `test/wiring.test.mjs` now
fails on an unknown column name and on a caller that cannot reach `ready`.

**Version.** 7.20.0; the cache key moves to `pl-v226`.

## What's new in 7.19.0

**The counter on a phone, and a contract for what may import what.**

- **The desk was unusable on a phone, and nobody had looked.** Every header item wrapped onto two lines ("SFIT /
  Xerox", "04:35 / pm", "Sign / out"), and the row **dropped its pickup code** — the one thing the shopkeeper asks
  the student for. The code now sits on the action line, the state word goes (the 2px rule already says it), and the
  responsive rules live in **one** block instead of two that disagreed.
- **`test/wiring.test.mjs`** — every `data-act` a page draws must reach a handler, and no module may import across a
  layer it shouldn't. A `data-act` is a string in one file and a branch in another; rename one side and nothing
  throws, the button just stops working. It found one orphan on its first run.
- **The layer contract is written down** in `DEVELOPING.md`: `pages/` never imports `src/`, and the worker may share
  only `core.js`, `rules.js` and `version.js` — which must therefore stay DOM-free. That is the whole reason the
  worker and the client cannot disagree about a price.

**Version.** 7.19.0; the cache key moves to `pl-v225`.

## What's new in 7.18.0

**`app.js` lost its last feature.** 3,042 → 2,967 lines, and the thing that was growing it is a file of its own.

- **`pages/shopflow.js`** (118 lines) now holds the student's side of the counter: the sheet, the payment that
  survives a trip to a UPI app, the four card states, and the buttons behind them. It is a factory, because it needs
  the app's own machinery — the sheet, the API, the feed, the price list — and passing those in is cheaper to read
  than importing them and hoping nothing cycles. It prices nothing itself: `billed`, `amtOf` and the amount row all
  come from the app, which comes from `core.js`.
- **`app.js` is a shell again**: boot, auth, the feed, the run, the tools, the preview, the dispatcher. Every future
  shop change edits a 118-line file instead of the biggest one in the repo.
- **`pickupCode` left the import list** with the card that used it — the only import the move orphaned.

The honest accounting: total lines went **up** 43 (the new file has a header and a factory wrapper). What went down
is the number of reasons to open `app.js`, which is the number that was compounding.

**Next, not done here:** the payment sheets (`openPay`, `renderPay`, `payStep`, `xeroxSheet`, `amountRow`, `upiPay`)
are the last subsystem inside `app.js`, ~120 lines woven into the click dispatcher and the `#pay` element. They want
their own release with the browser test pointed at them first — that path is how every student pays.

**Version.** 7.18.0; the cache key moves to `pl-v224`.

## What's new in 7.17.0

**A cleanup pass: nothing new, less of it.**

- **The README was 1,495 lines with 74 release notes in it.** Its own `CHANGELOG.md` says "every release before the
  latest", and that had drifted by seventy releases. The README is **135 lines** now — what it is, the last three
  releases, how to try it, how to host it — and the rest is where the file said it belonged.
- **`boot.js` hardcoded `glass.css?v=pl-v162`**, a cache key from release 6.x, inside a string no test could see.
  With the shell cache-first that is not a stale file, it is a file fetched from the network on every boot, for ever.
  It reads the key from its own script URL now, and a test walks every file in `pages/`, `src/`, `scripts/` and
  `test/` to fail on any hardcoded `pl-v…` outside the four that own it.
- **Deleted dead CSS**: nine class groups from a leaderboard the app no longer draws (`.lbrow`, `.lbrank`, `.lbhead`,
  `.lbnum`, `.lbchev`, `.lbbar`, `.lbdet`, `.seenby`, `.xltabs`), and `.gate`, `.linkish`, `.num` from the desk.
- **Deleted four dead exports**: `glass.isOn`, `glass.SELECTORS`, `store.setQty`, `ui.fileType` — the last is still
  used inside its own file, so it lost the `export`, not the line.

Kept on purpose, after checking each: the sixteen `migrate-*.sql` files (PUSH.md and the README both tell you to run
them), `bump.py` (it fills the changelog skeleton `bump.mjs` leaves), and `pages/shop.js` (the student half of the
counter, framed by `/desk.html`).

**Version.** 7.17.0; the cache key moves to `pl-v223`.

## What's new in 7.16.0

**The audit's findings, fixed.** Ten of the fourteen; the rest are notes, and one is deliberately left for its own
release.

- **A cancelled print no longer claims paper.** The desk marks rows printed when it presses Print, because a browser
  cannot know whether the dialog was confirmed. A jam or a Cancel used to leave the board saying "on the counter"
  for a stack that does not exist. `printed → paid` is now an edge in the `SHOP` table and the dots offer
  **Not printed · back to the queue**.
- **A mis-tap can be undone.** `Hand over` settles the order in one tap, by design. It now raises a toast with
  **Undo** for six seconds, and `POST /api/desk/undo` puts the row back on the counter. The undo is not a row in the
  `SHOP` table on purpose: the table is the forward lifecycle, and a correction has its own fields to restore.
- **The student's shop routes left the desk module.** `src/routes/shop.js` holds `/api/shop/info`, `/send`,
  `/collect` and `/utr`. `src/routes/desk.js` no longer reads a student session at all, and `shop.js` no longer
  reads a staff key — one auth model per file.
- **The desk's untested half has a test.** `test/browser.test.mjs` now drives the real page against a stubbed API:
  one action per row, the popover in the top layer, the menu surviving a second row's dots. That is where both of
  last release's bugs lived.
- **`printPdf` releases its blob on `afterprint`**, not two minutes later.
- **Two audit findings were wrong** and are corrected rather than "fixed": the chime already compared sets (7.8.2),
  and `console.log("push sent")` is deliberate observability with a test that fails if it goes.

**Still owed:** `pages/shopflow.js` — the ~90 lines of student-side shop flow inside `app.js` (3,042 lines). It needs
a context object passed in, and it touches the most-used path in the app; it wants its own release, not a ride here.

**Version.** 7.16.0; the cache key moves to `pl-v222`.

## What's new in 7.15.2

**Three things the audit found, fixed in the same pass.**

- **`/api/desk/file` had no rate limit.** It streams up to 20 MB per call, behind a staff key that lives in
  `localStorage` for twelve hours — a leaked key could pull the whole class's paperwork. 240 reads a minute now,
  which is four times a sixty-file batch.
- **The second row's `⋯` closed the first row's menu**, so moving between rows took two taps. Same row closes, a
  different row moves the menu and replays the open.
- **Dead CSS deleted**: `.gate` (the gate screen folded into the landing in 7.8.1), `.linkish`, `.num`.

**Version.** 7.15.2; the cache key moves to `pl-v221`.

## What's new in 7.15.1

**The row menu was clipped, and the batch was printing a bill in front of the stack.**

- **`⋯` is a popover now.** It was a child of the row, and the list clips its children — so the last item was cut
  off and unreachable. `popover="auto"` puts it in the browser's top layer, above every card, immune to any
  ancestor's `overflow`, and light-dismissed for free. It is placed under the button it came from and flips above
  when the row is near the bottom of the window.
- **It springs.** A 260 ms open from the button's own corner with an overshoot and a blur that resolves (6px → 0),
  and the items stagger in behind it. Reduced motion gets the menu with no animation at all.
- **Print all no longer prepends a cover sheet.** The batch sheet read as a bill at the front of the stack and cost
  a sheet of paper; the codes, sheets and prices are already on the desk rows. `cover()` stays in `desk-pdf.js` for
  anyone who asks for it with `withCover: true` — it is opt-in now, not automatic above two files.
- **The batch code still gets named**, in the toast that follows the print, since the cover was its only home.

**Version.** 7.15.1; the cache key moves to `pl-v220`.

## What's new in 7.15.0

**The counter screen asked five questions per row.** A paid row carried a blue `Printed`, a red `Not received` and a
violet `Print` at once, beside a green batch button and a green `Handed over`: five colours, and no order of
operations. Every row now offers exactly one thing to do.

- **One action per row, in one colour.** `Print` (printer icon) while it is paid, `Hand over` (tick) once it is
  printed. Violet is the only colour a control may use, and it always means "the next step". State keeps its colour
  as a 2px rule and a neutral word — never as a button.
- **The rare and the destructive moved behind the dots.** `Payment didn't arrive · send it back`, `Print again` and
  `Open the file` are in a `⋯` menu, out of the row. The red button that sat beside the primary action is gone.
- **Handing over is one tap.** It used to open a sheet and make the shopkeeper type the student's four digits.
  Nobody at a counter does that: the student reads the number, the shopkeeper looks at the row, the paper changes
  hands. The code is still on the row, and still on the student's card — the typing was a second handshake for a
  check a human had already done by eye.
- **Printing moves the row.** No confirm sheet after the print dialog: the batch goes to the printer and its rows
  become `Printed` with it. A jam is a `Print again` from the dots.
- **The batch button is the same violet printer** as the row's, so the two print paths look like one idea.
- **`Iconography over prose`**: printer, tick, banknote, three dots — inline SVG, `aria-label` and `title` on every
  icon button, no icon font.

**Version.** 7.15.0; the cache key moves to `pl-v219`.

## What's new in 7.14.0

**The welcome is a film now.** 7.12.0's onboarding showed the app; this one sets a mood and then gets out of the way.

- **Four scenes that play themselves** — tap right or left to move, hold to pause, Space pauses, Esc leaves, Skip
  jumps to the sign-in. Progress is a hairline of four segments that fill as each scene plays, not a row of dots.
- **Set in Instrument Serif** with the accent on the second line: *Skip the / xerox queue.* The prices in the price
  list are `core.js`'s (`sheets`, `rate`, `L.CAP`), so the film cannot quote a number the shop does not charge.
- **Two font files, in the shell only** (+44 KB, warmed after install, not on the critical path). A missing font does
  not error — it silently renders the whole design in a fallback — so a test asserts both are in `SHELL`.
- **Reduced motion gets still frames and no auto-advance**: the film advances on an `animationend`, so with
  animations off it simply stops. Also asserted.
- **The modal contract survives the rewrite**: `role="dialog"`, `aria-modal`, `inert` on the page behind and restored
  on close, focus trapped and returned, `aria-live` on the copy, `pl_ob_at` resumes where it stopped.

**Version.** 7.14.0; the cache key moves to `pl-v218`.

## What's new in 7.13.0

**A boot that stops flashing, a refresh that stops cutting, and a transfer that stops waiting for its own plumbing.**

- **The skeleton is a fallback, not a step.** It painted on the same frame as the shell, so a fast open flashed five
  grey cards for one frame and then replaced them with the feed. It now waits 180 ms, and if the state lands first it
  never exists. The splash fade went from 260 ms + a 320 ms removal to 120 ms + 150 ms, so a fast boot is one clean
  paint instead of two.
- **The refresh is one motion.** The icon turns on an eased curve with a hairline ring beside it, a 260 ms floor keeps
  a fast check from reading as a blink, and the page fades for 130 ms before the reload so it lands on a fresh paint
  instead of vanishing mid-rotation. A second tap can no longer queue a second reload.
- **The transfer stops paying for its plumbing at the worst moment.** It used to fetch the ICE config and allocate a
  TURN relay *after* the code was typed. `warmIce()` does both when the app opens, and the peer connection plus its
  offer are built before the socket opens, so gathering and the relay allocation overlap the socket handshake.
  Candidates that arrive early are held and flushed on open.
- **Two D1 reads left the pairing path.** `/ws/d` read two rate-limit counters on every attempt, including every
  successful one; they exist to slow guessing down, so they are read only when a guess is wrong.

**Version.** 7.13.0; the cache key moves to `pl-v217`.

## What's new in 7.12.0

**The onboarding shows the app instead of describing it.** The old four screens were a glowing icon and a sentence each:
they looked like every other generated app and said nothing a first-year could picture.

- **Every screen is the real thing, drawn small.** A print card with its price, a runner ticking prints against the
  Rs 200 cap, the shop PC showing its QR and six digits, and a class feed with prints waiting, taken and paid.
- **The numbers are the app's own.** Every price on these screens comes from `bill()`, `sheets()` and `rateOf()` in
  `pages/core.js`, so the tour can never quote a price the shop does not charge.
- **The fine print is true:** only @student.sfit.ac.in accounts, a 6-digit email code, 90 days signed in.
- **Back is gone on the first screen.** It used a `.hide` class that had no CSS, so it showed and did nothing.
- **"Use an email code instead" opens the email form directly**, through a new `onEmail` hand-off from `app.js`.

**Version.** 7.12.0; the cache key moves to `pl-v216`.

## What's new in 7.11.0

**The review's leftovers, and a test that could not run honestly.** 7.10.0 came in as a patch; this is the rest of the
code-quality review's list, done by hand.

- **One spelling of "how many sheets" and "how much money".** `sheetsOf` and `money` lived twice — once in
  `pages/desk.js`, once in `pages/desk-pdf.js` — and the desk carried a third, weaker `plural()` beside `pl()` in
  `core.js` (which also knows "copies"). They are `core.js` exports now. This is the same drift
  `lib/price-sql.js` exists to stop, one layer up.
- **`test/docker.test.mjs` skips where workerd cannot run.** It spawns the self-hosted server, which needs ~1 GB of
  address space; on a small machine that dies with a tcmalloc `MmapAligned() failed` and the suite reported two
  failures that were the box, not the code. It now skips below 3 GB, the way `better-sqlite3` skips when it will not
  build — so `npm test` is meaningful on a laptop and unchanged on CI.

**Version.** 7.11.0; the cache key moves to `pl-v215`.

### Still owed from the review
B2 (`pages/shopflow.js` — the student-side shop code is ~90 lines inside `app.js`), B6 (`src/routes/shop.js`, so the
student endpoints stop living in the desk module) and B8 (the three test files' `signup`/`postJob` scaffolding into
`harness.mjs`). None are behaviour changes; all three are moves, and each wants its own release rather than a ride
on someone else's patch.

## What's new in 7.10.0

**A faster, lighter start on a bad line, a refresh button, and a UPI chooser that asks.**

- **Boot no longer waits on the network for code.** The service worker served every `.js` and `.css` network-first, so each open re-downloaded the shell and waited on it. The cache name is the release, so it is cache-first now; a deploy still lands because it brings a new worker and a new cache.
- **`/api/state` is three round trips, not nine.** Group, members and feed go out as one D1 batch; avatars, seen-by and runs run side by side. `/api/config` is fetched beside the feed, not after it.
- **Refresh button** left of the theme switch: checks for a new release (2.5 s cap), then reloads. No more force-closing.
- **UPI on Android** uses an `intent://` link with no package named, so Chrome lists the installed UPI apps instead of opening the first one.

**Version.** 7.10.0; the cache key moves to `pl-v214`.

## What's new in 7.9.1

**A front-end audit: double taps, late replies and leaks, fixed without changing the UI.**

- **Checkout and the shop.** Back from the UPI app with the shop sheet still open, the "did it go through?"
  question never came, so the order could not be sent. A double tap on "Yes, paid" sent twice and showed a failure.
  Closing a xerox or shop sheet left a payment behind that blocked the fallback poll and the stale-shell reload.
  Closing checkout before "I paid" came back threw.
- **Feed.** Signing out during a refresh repainted the old account's feed. A late page count replaced whatever
  sheet was open. Two quick taps on Shop opened nothing. Dead handlers and state are gone.
- **To-Do.** A reload wiped a task typed while it was in flight. "Post" then "Post and carry" posted twice. A failed
  post left a rule that fired 15 seconds later. Double tap on a reminder made two. Bulk done swallowed failures.
- **Share.** A file with lost chunks was saved as if whole. A key from an old link broke a typed code. A double
  tap or Back during the code request opened a second room. Files could not be added once the peer joined.
  "Share..." showed on desktops that cannot share files.
- **Tools.** A page range like `1-99999999999` froze the tab. Picking a new file kept the old file's pages in
  Organize and Black out. Transparent PNGs came out black. A tab in the cover text failed the tool. pdf.js
  documents and image bitmaps are freed.
- **Smaller.** Coach marks and boot tips stopped leaking timers; the onboarding focus trap held on step 0; a
  failed Word engine load no longer sticks until reload; keyed rows stopped replaying their animation; the QR
  scanner stopped polling after a quick close; two demo prints shared an id.

**Host it yourself.** One Docker container runs the same worker on Miniflare, with the pages on the same port
(7420 unless `PORT` says otherwise) and the data in `./data`. See [Host it yourself](#host-it-yourself).

**Version.** 7.9.1; the cache key moves to `pl-v213`.

## What's new in 7.9.0

**7.8.1 was clean and unreadable.** It read as a title page, which is right for a poster and wrong for a screen that a
shopkeeper and a first-year student both have to use without being told how.

- **Each door says what it is for, in three numbered steps.** *Scan the code on this screen with your phone · Pick
  your file and send it · Pay at the counter and collect your pages.* Nobody has to infer what "self service" means.
- **The headings are the verbs, not the audience.** "Print something" and "Open the counter", with *For students* /
  *For the shop* underneath as a smaller line — the audience is a label, the action is the title.
- **Things that are clickable look clickable.** A filled violet *Start printing*, a filled *Open*, a real bordered PIN
  field with a visible `Counter PIN` label above it instead of a bare underlined slot.
- **Two line icons**, inline SVG, 1.6px stroke — a printer and a padlock. No icon font, no images, nothing to load.
- **A way out for the unsure:** *Not sure which one? Ask at the counter — they will point you at the right half.*
- **The board's rows got 1px bigger** where it is read from an arm's length: file 14.5px, spec 12.5px, owner 12px.

Still no gradients, no shadows, no decoration. The difference is legibility, not ornament.

**Version.** 7.9.0; the cache key moves to `pl-v212`.

## What's new in 7.8.2

**The counter prints what was paid for, and a paid order outlives a shut weekend.**

- **The hourly sweep deleted paid shop orders.** A shop order keeps `status='open'`, and `tidy()` deleted every
  open print three days past its due time, file included. A one-hour print paid on Friday was gone by Monday. Both
  sweeps now leave `shop` in `paid`, `printed` or `collecting` alone. `tidy()` also ended on a `return` of a
  variable that only lived inside its loop, so every hourly run logged an error.
- **A +1 copy was paid for and never printed.** The owner pays for the classmates' copies, but the board sent only
  `copies` to the printer. The board now sends the total.
- **A file could hold more pages than were paid for.** The server counts PDFs up to 8 MB; past that the price is
  the student's own count. The desk now holds back a PDF with more pages than declared, and says so.
- **Two-sided copies ran into each other.** Copy 2's page 1 was printed on the back of copy 1's last page. Each
  copy now starts on a fresh sheet, which is also what the price counts.
- **The desk's live socket never connected.** The page put the staff key in the URL; the server read only the
  header. The socket now uses a one-use, two-minute ticket (`POST /api/desk/ticket`), so the key stays out of URLs.
- **The row Print button did nothing.** The click handler did not list `data-printone`. A print that built nothing
  also left the desk "busy", and a busy desk skipped every reload.
- **The board's stamp missed swaps.** It compared lengths, so one order replaced by another of the same shape did
  not repaint. It is a hash of every row now.
- **Desk polish, same layout.** The sheet is a
  real dialog (focus goes in, Tab stays in, focus returns); toasts and errors are announced; row buttons name their
  file; a failed first load says so instead of "Loading"; the visibility listener is added once, not per sign-in.
  A To-Do automation counts PDF pages only up to 8 MB, like a normal upload.
- **Smaller:** the desk loads pdf-lib with the same SRI hash as Tools; the PIN limit counts an IPv6 /64 as one
  address; a file sent to the shop is re-saved when it has under two days left, measured from its due time; and a
  student gets a push when the shop prints their order or says the money did not arrive.
- **Desk bugs:** with a search on, "Print 1 file" printed every paid file for that printer; a repaint took focus
  out of the search box mid-word; one order in and one out in the same poll made no chime; an older board reply
  could paint over a newer one; the "Collected" tile counted money for orders not yet handed over (now "Paid in");
  the whole board was re-read to screen readers on every repaint; the unused open-file path is gone.

**Version.** 7.8.2; the cache key moves to `pl-v212`.

## What's new in 7.8.1

**`?as=shop` looked like it did nothing.** It did: the board rendered underneath the landing page and stayed there.

- **A display rule beat the `hidden` attribute.** `.choose{display:grid}` outranks the browser's `[hidden]{display:none}`,
  so the landing covered the viewport in every mode — the student half hid it only because that panel is
  `position:fixed`. `[hidden]{display:none !important}` in `desk.css`, and a test asserts it: a panel that was told to
  go away must actually go away.
- **The PIN lives on the landing now.** It used to be its own screen — a centred field with nothing else on it,
  reached only after the board was told to render and found no key. The shop door has the field where the door is, so
  signing in is one screen and one tap from a bookmark, and the separate `gate()` is gone.
- **The landing is set like a title page**, not two cards floating in a void: a wordmark, one sentence, a rule, two
  numbered doors (`01 Student`, `02 Shop`) sharing a hairline, the PIN as a single underlined field. No cards, no
  shadows, no gradients.

**Version.** 7.8.1; the cache key moves to `pl-v211`.

## What's new in 7.8.0

**Both counters, one screen.** The v6 shop PC never went away — it is still the fastest thing in the app for one
person printing one file — and it has been sitting at `#shoppc` the whole time. `/desk.html` now asks who is standing
there.

- **Two doors.** *For students · self service, no PIN* and *For the shop · needs the counter PIN*. The choice rides in
  the URL (`?as=student`, `?as=shop`), so a bookmark opens straight into the right half, and a **Change mode** link
  sits in the corner of both.
- **The student half is the old screen, framed, not rewritten.** A QR, six digits, a peer-to-peer transfer, print —
  the same document at `index.html#shoppc`, in an iframe. Nothing about the pairing code, the camera or the transfer
  had to be rebuilt, which is the whole reason to frame it rather than port it.
- **That needed two policy changes, and they are the kind that fail silently:** `X-Frame-Options: DENY` →
  `SAMEORIGIN`, and `'self'` added to `frame-src`. A blocked frame is a blank rectangle, not an error, so a test
  asserts both.
- **The shop half is untouched**: PIN gate, board, printer buckets, merged batch, pickup codes.

**Version.** 7.8.0; the cache key moves to `pl-v210`.

## What's new in 7.7.0

**The shop flow was a second state machine bolted onto the first.** This release deletes the duplication instead of
tidying it. No behaviour changes; 321 tests, all green.

- **One table declares the shop's lifecycle.** v7 shipped it as eighteen `WHERE shop=…` clauses across three server
  files and three `if (j.shop === …)` branches in the card, with no file saying what the states were. `SHOP` in
  `pages/rules.js` is that declaration now: the worker derives its `WHERE` from `shopFrom()`, the card is a
  dispatcher with one entry per state, and `actOn`'s stapled `if (j.shop)` guard has a home. A test fails if the two
  ever disagree — which is the only thing that keeps a second state machine from growing back.
- **One payment slot, not three.** `pay` (classmate), `xp` (xerox run) and `sp` (shop) were near-copies of the same
  `{who, upi, b, amtx, tn}` object dispatched by a ternary chain. They are one object with a `kind` and a `SHEETS`
  map. The xerox sheet and the shop sheet now literally cannot drift apart, because they are the same editor.
- **The post reply carries the row.** `POST /api/jobs` returns `job`, so the upload block becomes the card on the
  reply instead of on the next `/api/state`. That deleted a three-way guess (match by id, match by file name, drop
  after ten seconds), a 1.2-second re-refresh and an 11-second timer — four mechanisms for one question.
- **`absorb()` is the one place a row may be added without a `/api/state`**: it is not a prediction, it is the
  server's own answer. The pending block still never enters `jobs`, and the test now says so directly.

**Version.** 7.7.0; the cache key moves to `pl-v209`.

## What's new in 7.6.1

**A paid order could still be changed by the people who did not pay for it.** Payment is the student's word until a
gateway exists, so the one thing the counter can rely on is that a paid order stops moving.

- **The owner could withdraw a paid order.** `DELETE /api/jobs/:id` only asked for `status='open'`, and a shop order
  is open. The file went with it and the money stayed at the counter. Withdraw is now for unsent and unpaid (`''`, `q`)
  prints; a paid one answers "ask the counter".
- **A classmate's +copies (and the owner's own copies change) re-priced it.** The price is computed from the row, so
  `+1` on a paid shop order raised the amount the desk showed. Every runner-flow act is refused on a row at the shop,
  in `actOn`, which the batch route goes through as well.
- **The ten-minute edit window did not know about the shop.** A paid print could be re-specified inside it. It is
  refused now, with a sentence.
- **And it could be renewed**, which buys nothing the counter reads and costs a KV write each time — a way to spend
  the deployment's write allowance without posting anything. Refused with the same sentence as withdraw.
- **The desk flags a UPI reference that is on two orders, and a paid order with none.** One payment did not buy two
  prints, and a blank reference is the thing to check the phone for. Both are shown on the row; nothing is blocked.
- test/shop-locked.test.mjs: five tests, four of which failed before the fix. 320 in all.

**Version.** 7.6.1; the cache key moves to `pl-v208`.

## What's new in 7.6.0

**A batch printed a bill and no documents.** Also: a post could leave a card with no buttons on it, for ever.

- **The merge was counting files it never added.** `PDFDocument.load` is lenient — a PDF it cannot find a page tree
  in *loads*, reports zero pages, and throws nothing. That order counted as merged and contributed no pages, so the
  printer got the cover sheet alone: one sheet, the batch sheet, no documents. A file with no pages is now a failure
  with a sentence, and the desk **refuses to print** a batch that merged nothing instead of sending a cover sheet.
- **A photo of a page now prints.** Most of what a class sends is a phone photo, and the old path dropped it as
  unreadable. A PNG or JPEG is embedded on an A4 page at its own aspect ratio, copies included.
- **One file prints as itself.** A single order is no longer wrapped in a cover sheet — a bill in front of one page
  is not a batch. Two or more keep the sheet, because that is the page with the codes on it, and it now carries the
  **batch code** (four digits derived from the order ids) so the counter and the student can name the same stack.
- **Every row has a purple Print.** It replaces Open: it builds the PDF with the copies baked in and calls the
  printer, the same path the batch uses. Opening a file on the counter PC was a step the operator then finished by
  hand.
- **The stuck "Posted · the class can see it" card is gone.** A block whose row never arrived stayed in the feed for
  ever with no actions on it. It is now matched by id, then by file name, then dropped after ten seconds — a block is
  a receipt for an upload, not a row. A reply with no id is a failure instead of a permanent block.

**Version.** 7.6.0; the cache key moves to `pl-v207`.

## What's new in 7.5.0

**Instant, and cheap.** The desk polled every five seconds — 17,280 requests a day from one idle counter screen — and
the student's card waited for its own five-minute refresh even when a socket event had already arrived.

- **The desk has a socket.** `/ws/desk` reuses the class feed's Durable Object in a room called `desk`, gated by the
  staff key. Every shop action broadcasts there and to the group, so the counter and the phone both move on the
  event. The poll drops from 5s to a 30-second reconciliation.
- **A board that has not changed repaints nothing.** `/api/desk/board` returns a `stamp`; an unchanged stamp updates
  the clock and stops. Most polls on a quiet morning are that.
- **The student's card hears the shop.** `shop-printed` and `shop-dispute` now have sentences: *printed · collect it
  at the counter* and *payment not received · send it to the shop again*.
- **No second KV write per order.** `send` used to read and rewrite up to 20 MB just to re-stamp a TTL that already
  runs for days. Only a file older than two days gets a fresh copy.
- **The demo walks the whole arc offline.** `?demo` answers `/api/shop/*`, and its counter prints what it was paid
  for six seconds later and emits the same event the worker does.

**Version.** 7.5.0; the cache key moves to `pl-v206`.

### What one class costs (free tier)

| | One class, one day | Free allowance | Headroom |
|---|---|---|---|
| Worker requests | ~9k (60 students × ~100 calls + desk 2.9k) | 100k/day | ~11× |
| D1 rows read | ~40k | 5M/day | ~125× |
| KV writes | ~60 (one per posted print) | 1,000/day | ~16× |
| KV reads | ~1.5k (previews, batch merge) | 100k/day | ~66× |
| Durable Object requests | ~600 + two long sockets | 1M/month | large |

The levers, in order of size: **the desk poll** (now 30s + socket), **the student refresh** (5 min, event-driven
between), **file bytes** (one write per print, never re-stamped), and **the batch merge** (one read per file, once
per print run). Nothing here scales with how long someone leaves the page open except the sockets, which are two
connections per class.

## What's new in 7.4.0

**The shop stops being the gatekeeper.** Paying is the student's job now, and the counter's only lever over a paid
order is to say the money never arrived.

- **Pay first, then send.** **Shop** opens the same bill-and-UPI sheet the xerox run uses, with an editable amount;
  the file reaches the shop only after the student confirms the payment went through. The pending payment is written
  to `localStorage` *before* the UPI app opens, because Android is free to kill the tab while it is away — on return
  (or on a cold start) the question is waiting: *Did the payment go through?* **Yes** sends, **Not yet** leaves the
  print exactly as it was.
- **No "Money in" at the counter.** A paid order arrives already paid. The desk's buttons are **Printed** and
  **Not received** — and the second one hands the file straight back to the student with a push, which is the whole
  dispute story. It is refused once the paper exists: at that point the exits are handed over, or a refund.
- **`paid → printed → collecting → collected`.** A printed order is a silent pile, so the card grows **I'm here**;
  that is what puts it in the desk's "at the window" pile with the pickup code on screen. Withdraw is gone — a shop
  order has nothing to withdraw.
- **Batches split by printer, not by student.** Colour and A3 cannot come out of the same run as black-and-white A4,
  so a class is bucketed by `colour · size` and each bucket prints its own document. The cover sheet carries the
  setting: *Set the printer to: Colour · A4 · 2-sided · copies 1*. Copies are baked into the PDF, so the dialog stays
  on 1.
- **The print button actually prints.** The merged PDF goes into a hidden iframe that calls `print()` — the legacy
  shop PC's own trick, and the reason the dialog opens instead of a blocked pop-up.
- **A print at the shop cannot be carried.** It is `status='open'` but `shop<>''`, so `take` refuses it and every
  picker (the run sheet, the selection bar) excludes it.

**Version.** 7.4.0; the cache key moves to `pl-v205`.

## What's new in 7.3.3

**The desk could not open the file it was looking at, and the search field typed backwards.**

- **`/api/desk/file` carried no CORS headers.** Every other reply on that route goes through `J()`, which adds them;
  the one that returns bytes did not. A cross-origin fetch of a PDF without `access-control-allow-origin` is not a
  4xx the page can report — the browser refuses the body and the desk shows `NetworkError when attempting to fetch
  resource`. The board worked, which is why it looked like a file problem.
- **The search field was rebuilt on every keystroke.** A brand-new `<input>` comes with its caret at position 0, so
  "harshit" arrived as "tihsrah". The field is now one node that is moved, never recreated, and typing repaints the
  list only — its value, caret and focus are its own.
- **Refuse is a queued-only door.** Once the money is in, the shop cannot hand the file back: that is money taken for
  paper nobody hands over. The button is gone from a paid row and `WHERE shop='q'` enforces it, so it holds even if
  the screen is stale.
- **The board is laid out, not decorated.** Hairlines instead of floating cards, five fixed columns so codes,
  amounts and state words line up down the page, tabular numerals, three muted state colours used only as a 2px rule
  and a word, buttons that move one pixel when pressed. No gradients.

**Version.** 7.3.3; the cache key moves to `pl-v204`.

## What's new in 7.3.2

**"Couldn't send it to the shop" told you nothing.** The card swallowed the server's sentence and printed a shrug, so
a missing `SHOP_UPI` — a one-line fix — read exactly like a print that had already moved on.

- **The server's own words reach the card.** `POST /api/shop/send` refuses with a reason (`No shop is set up on this
  deployment (SHOP_UPI)`, `That print is not yours`, `Already at the shop`); the toast now shows it.

**Version.** 7.3.2; the cache key moves to `pl-v203`.

## What's new in 7.3.1

**`#shop` is the desk now.** It still opened the old pairing receiver — a QR and six digits — which is not the screen
this concept has any more.

- **`#shop` → `desk.html`.** Both entry points (the hash router and the boot path) replace the address, so an old
  bookmark, the QR sheet's own link and a cold open all land on the counter's board.
- **The receiver is one hash over, at `#shoppc`.** It is not dead code: the runner flow hands a file to a shop PC
  through it, and deleting the screen would leave that flow with nothing to pair with. The button that opens it, the
  onboarding guard and `test/browser.test.mjs` all follow the new address.
- **The pair sheet says both**: `#shoppc` for the old hand-off, `/desk.html` for the counter.

**Version.** 7.3.1; the cache key moves to `pl-v202`.

## What's new in 7.3.0

**The shop desk ships in this deployment.** It was built on a fork, because a push to this repo is a deploy and the
class app had to keep working while it was being built. It works, the tests are green, and this is the direction — so
it comes home.

- **The whole 7.0.0 → 7.2.0 line, in one release.** A student can hand a print to the shop instead of to a
  classmate; the counter gets its own screen at `/desk.html`; a class batch is one merged PDF behind a cover sheet;
  hand-over asks for a four-digit code both screens compute. The runner flow is untouched and still works.
- **Nothing about this deployment moved.** The fork had been retargeted at its own worker, database, Pages project
  and origin (`printloop-shop-api`, `printloop-shop.pages.dev`) so it could run beside the class app. All of that is
  reverted here: same worker, same D1, same domain. The only new account-level things are the three secrets below.
- **One column, added by the worker itself.** `jobs.shop` (`''`, `q`, `paid`, `printed`, `collected`) and `jobs.utr`;
  `src/schema.js` applies them on the first desk request, and `migrate-v7.0.0.sql` is the hand-run copy.

**Version.** 7.3.0; the cache key moves to `pl-v201`.

### Turning the desk on

```bash
npx wrangler secret put DESK_PIN        # the counter's PIN — without it /api/desk/login answers 503
npx wrangler secret put SHOP_UPI        # the xerox's own UPI, e.g. xerox@sfit
npx wrangler secret put SHOP_NAME       # what the desk calls itself
```

Then open `https://printloop.pages.dev/desk.html` on the shop PC. The board is empty until a student taps **Shop** on
their print. No new worker, no new database, no new domain, no repo secret: this is the deployment that already exists.

## What's new in 7.1.0

**The counter presses print once.** 7.0.0 gave the shop a board; it still opened twelve files and printed twelve
times, which is the same work the runner flow asked of a student. This release makes the batch one document.

- **A class batch is a single PDF.** pdf-lib (already the Tools tab's engine, same CDN, same CSP) merges every paid
  file behind a drawn cover sheet — order number, spec, sheets, amount, pickup code — and the shop prints one thing.
  Odd two-sided files get the blank page the runner flow already used (`padFor`), so the next student's page 1 never
  lands on the back of the last one's.
- **`pages/desk-pdf.js` is pure, and tested as a document.** `test/shop-pdf.test.mjs` builds real PDFs, merges them,
  and asserts the page count: cover + pages + padding. A corrupt file is skipped and named instead of taking the
  batch down.
- **A pickup code both screens compute.** `pickupCode(id)` in `pages/core.js` — four digits, derived, no column and
  no round trip. The student's card shows it, the desk asks for it at hand-over, and "no code" is an explicit
  override rather than a silent tap.
- **The board earns its place on a counter:** search by file, student or code; `/` focuses it; a soft chime and a
  live dot when an order lands; every row carries its code, UPI reference and spec; per-file `Open` is still there
  for the one-off.
- **`desk.html` now carries the cache key**, and `scripts/bump.mjs` rewrites it — a deploy that changes `desk.js`
  and leaves a cached one on the counter was the obvious next version of a bug this repo has had before.

**Version.** 7.1.0; the cache key moves to `pl-v199`.

## What's new in 7.0.0

**The shop is a customer now, not a destination.** Print pooling still needs one person to stand at the counter —
that was always the weak joint. This release gives the counter its own screen, so nobody has to be that person.

- **The runner is optional.** A student taps **Shop** on their own print instead of **Carry it**. The file stays on
  the server (it was already there), the order appears on the shop's board, and the print is done before anyone walks
  over. The pool flow is untouched: same feed, same run, same cap, and a job sent to the shop cannot be taken by a
  runner.
- **Prepaid, enforced in the statement.** `UPDATE jobs SET shop='printed' WHERE shop='paid'` — an unpaid order
  cannot be printed by a stray tap, and there is no state in between. Money goes to the shop's own UPI; the desk
  confirms the credit it can see on its phone, and that tap is what unlocks the print button.
- **A new screen at `/desk.html`.** Not part of the PWA, on purpose: it is a terminal that sits on a counter, so it
  is bigger, flatter and quieter than the phone app. PIN sign-in (12-hour staff key), four tiles, one class per
  section, one **Print N paid** button per class that writes the batch cover sheet and opens the files chained.
- **One column, four states.** `jobs.shop` is `''`, `q`, `paid`, `printed`, `collected`. The worker adds the column
  itself (`src/schema.js`), so a deploy cannot outrun the migration; `migrate-v7.0.0.sql` is the hand-run copy.
- **`utr`** is the UPI reference a student can quote, so the desk can match a credit it did not have to type in.

**Version.** 7.0.0; the cache key moves to `pl-v198`.

### Setting it up

```
npx wrangler secret put DESK_PIN        # the counter's PIN; without it /api/desk/login answers 503
# in wrangler.toml [vars]
SHOP_UPI  = "xerox@sfit"                # where students pay — the shop's own UPI, never ours
SHOP_NAME = "SFIT Xerox"
```

Then open `/desk.html` on the shop PC and sign in.

### What this prototype does not do yet

- **The browser cannot press Ctrl+P.** A class batch is now one merged PDF behind a cover sheet, so the counter
  presses print once per class — but it is still a press. Closing that needs a local print agent (or Chrome
  `--kiosk-printing`) on the shop PC, which is a desktop install, not a deploy.
- **No payment gateway.** Money moves on the shop's own UPI and the desk confirms it by hand — deliberately, because
  a gateway means a merchant account, a settlement cycle and a fee on a Rs 12 order. The `utr` column is the hook a
  gateway or a UPI webhook would fill later.
- **No print settings on the desk.** Sides, colour and copies are chosen by the student; the desk cannot fix a wrong
  one. A "reprint as…" action is the obvious next step.
- **Collection proof is a shared code, not a signature.** 7.1.0 added `pickupCode()` — four digits, derived, shown on
  the card and typed at the counter — with an explicit override. It stops the accidental hand-over; it is not
  evidence.
- **The desk is one screen, one shop.** `SHOP_UPI`/`SHOP_NAME` are deployment-wide; two counters in one college would
  need a shop row and a shop id on the order.
- **Nothing here is wired into the deploy check.** `test/shop.test.mjs` covers the six-step flow, but `/desk.html`
  itself has no browser test.

## What's new in 6.20.10

**The Shop PC loaded behind the boot screen and never came out from behind it.**

- **`#shop` was unreachable on a cold open.** The boot sequence ends in `start()`, and `start()` is what sets
  `painted` — the flag `reveal()` checks before it will take the boot screen down. Opening the site at `#shop`
  returns from the top of the boot IIFE into `toShop(true)` and never reaches `start()` at all, so `painted` stayed
  false and `#boot` — `position:fixed; inset:0; z-index:99` — sat over a Shop PC that had drawn correctly underneath
  it. The pairing QR was there, the six digits were there, the code had been reserved; the screen said "loading" and
  would have said it forever. Every route into the shop from inside the app was fine, because those tabs had already
  booted: only the link itself, a reload on it, or the QR sheet's own `#shop` was broken.
- **`toShop` now owns its own reveal.** After `shopView()` it sets `painted` and calls `reveal()`, so the boot screen
  comes down on the shop path the same way it does on the feed's. The import is in a `try` as well: a stale cache or
  a dead connection used to leave the boot screen up for good, and now it says so in a toast and still gets out of
  the way.
- **`test/browser.test.mjs` opens the link.** It serves `pages/`, opens `index.html?demo#shop` in headless Chromium
  and asserts the boot screen is gone, `#shoppc` is visible, the header reads "Shop PC" and a six-digit pairing code
  is on screen. It failed on `boot: "stuck"` before this change, with the shop PC already drawn behind it.

**Version.** 6.20.10; the cache key moves to `pl-v197`.

## What's new in 6.20.9

**The deploy failed on its own check, 58 milliseconds too early.**

- **6.20.8's deploy went red and nothing was wrong.** `Deploy the site` printed `Deployment complete!` at 02:08:17.640; `Verify what is live` curled `version.js` at 02:08:17.698 and read the previous version. Pages finishes the upload before the production alias serves the new files, so the check compared the new `package.json` against the old site and failed a deploy that had worked. The worker was already on 6.20.8 — `api=6.20.8 web=6.20.7` is that race, not a skew.
- **The check now waits, and still fails.** It polls both endpoints every 5 seconds for up to 90, prints each attempt, and errors on real skew exactly as before. The one thing it can no longer do is read the CDN a frame after the upload and call it a broken release.

**Version.** 6.20.9; the cache key moves to `pl-v196`.

## What's new in 6.20.8

**Two warnings that were always there, and one that printed on every bump.**

- **`bump.mjs` warned "not found" on every release since 6.17.0.** It still tried to rewrite `const C = "pl-vN"` in `pages/sw.js`, a literal that file stopped holding when it moved to `const C = V` off its import. `test/version.test.mjs` had been asserting the literal must not come back, so the bumper was the only thing still looking for it — a warning everyone had learned to scroll past, which is how a real one gets missed. The step is gone and the comment says why.
- **`actions/checkout@v4` and `actions/setup-node@v4` ran on deprecated Node 20.** GitHub forces them onto Node 24 now and says so in every run. Both are `@v5`, which is Node 24 native. `setup-node@v5` auto-enables caching only when `package.json` has a `packageManager` field, and this one does not — the explicit `cache: npm` is untouched.

**Version.** 6.20.8; the cache key moves to `pl-v195`.

## What's new in 6.20.7

**The migration ledger could not be run from Windows.**

- **`scripts/migrate.mjs` called `npx` with no shell.** `execFileSync("npx", …)` looks for a file named exactly `npx`; on Windows the command is `npx.cmd`, and Node does not append the extension when no shell is involved, so every run died with `spawnSync npx ENOENT` before wrangler started. CI is Linux, which is why nothing caught it — including the deploy step that has been logging "no migration ledger" every run.
- **It now runs the pinned copy.** The command is `node_modules/wrangler/bin/wrangler.js`, through the `process.execPath` that is already running the script: no shell, so the SQL in `--command` keeps its quoting; no `npx`, which would download a wrangler if the local one were missing; one path on every OS. The pinned devDependency was always the intent.
- **`DEVELOPING.md`** says the baseline is runnable from PowerShell, since that is where it was found.

**Version.** 6.20.7; the cache key moves to `pl-v194`.

## What's new in 6.20.6

**Twelve names left the context bag, and one name stopped meaning two things.**

- **`src/crypto.js` and `src/visibility.js`.** `sha`, `rnd`, `num`, `enc`, `b64u` and the two decoders, and `sees`,
  `SEES`, `PARTY`, `seesParams`, `LIVE`, `aud` were defined in `worker.js` and handed to every route through the `c` bag.
  Routes now import them, so `c` is twelve names shorter and a route's dependencies are in its own import list.
  No behaviour changed; the privacy rules for a print now live in one file that says so.
- **`unb64u` was two functions.** `worker.js` returned decoded text (a JWT payload), `push.js` returned bytes (a push
  key). One name, two types, no error if you picked the wrong one. They are `unb64uText` and `unb64uBytes` now.
- **A test that grepped for a spelling now runs the rule.** "Private prints are gated in both forms" matched
  `const sees = …` in `worker.js`, so moving the code would have failed it and breaking the rule would not. It imports
  `sees`/`SEES`/`seesParams`, checks owner, runner, other batch and other class, and asks SQLite to agree with the JS.

**Version.** 6.20.6; the cache key moves to `pl-v193`.

## What's new in 6.20.5

**Sixteen lines nothing called.**

- `lbLine` and `meSheet` in `pages/app.js` (the old profile sheet, replaced by the Profile page; its `saveupi` and
  `logout` handlers are still used by the page that replaced it) and `JOB_LIMITS` in `src/jobs.js` were each defined and never referenced,
  in code, tests or strings. `bump.py` lost the two lines that built a changelog skeleton it never used (one of
  them computed a cache key that was always `pl-v0`); the part that writes the README section is untouched.

**Version.** 6.20.5; the cache key moves to `pl-v192`.

## What's new in 6.20.4

**The code could go live before the column it reads.**

- **The deploy ran no migrations.** `scripts/migrate.mjs` (the ledger) existed, but only a person ran it, so a worker
  that needed a new column could ship first, which is the gap `src/schema.js` papers over with `ALTER`s on live
  requests. The deploy workflow now runs `migrate.mjs --ci` before `wrangler deploy`.
- **It will not replay history.** `v2.2` and `v2.6` cannot be re-run, and a from-scratch local run proves it (v2.2 fails).
  So `--ci` is read-only until the ledger has rows: with no ledger it prints a warning and lets the deploy go on. New
  `--baseline` records every file as applied without running any, for the one person who knows the live database has had them.
- **Nothing was deleted yet.** `src/schema.js`'s self-applied columns stay until one deploy has gone green with a
  baselined ledger. Removing them is the follow-up, and it is a pure deletion once that is true.

**Version.** 6.20.4; the cache key moves to `pl-v191`.

## What's new in 6.20.3

**A skipped test is a green test, and CI could not tell.**

- **One backend test had never run on its own engine.** The harness falls back to `node:sqlite` when
  `better-sqlite3` has no native binary, and `node:sqlite` has no `.transaction()`, so "the 300-row cap" failed
  there with `api.db.transaction is not a function`. The harness now gives `node:sqlite` the same `.transaction()` shape.
- **CI's guard did not guard.** `require('better-sqlite3')` succeeds without a built binary. CI now instantiates it,
  and `test/engine.test.mjs` fails when `CI` is set and the engine is not `better-sqlite3` (or there is none, which
  would skip every backend test green). The engine that ran is printed in the test output.

**Version.** 6.20.3; the cache key moves to `pl-v190`.

## What's new in 6.20.2

**The front door could be hammered for free, and its login code could be guessed in parallel.**

- **The rate limiter billed D1 for refused calls.** `limit()` inserted a row first and counted after, so a request
  over the cap still wrote. `/api/err`, `/api/ice`, `/api/otp`, `/api/verify`, `/api/pair` and the share codes need
  no sign-in, so one address looping on them could spend D1's daily write allowance for the whole class. It is now one
  `INSERT … SELECT … WHERE count < max` (`src/limit.js`, shared with the To-Do room): still atomic, and a refused call writes nothing.
- **One login code could take more than five guesses.** `/api/verify` read `tries`, compared, then incremented, so a
  parallel burst all saw `tries = 0`. The attempt is now spent in one `UPDATE … WHERE tries < 5` before the compare, and
  a code is minted by one `INSERT … SELECT … WHERE count < 3`, so a burst cannot mint extra codes either.
- **`DEV_OTP=1` printed the login code on any host.** It is honoured only on `localhost`/`127.0.0.1` (wrangler dev) or the
  host named in `DEV_OTP_HOST`, which only the test harness sets. Set by mistake on the deployed worker, it now does nothing.

`test/abuse.test.mjs` fails on 6.20.1 for each of the three.

**Version.** 6.20.2; the cache key moves to `pl-v189`.

## What's new in 6.20.1

**The 787-line request handler is now a 40-line dispatcher and five files.**

- **What** — `export default { async fetch() }` was one function from line 228 to 1015: 43 route branches in a single closure, sharing one preamble by *position*. Whether a route sat above or below the sign-in check was a fact you read by scrolling, and `test/worker.test.mjs` is 89 KB because a route could only be reached through the whole worker.
- **Now** — the preamble stays, builds one context object, and hands it to `publicRoutes` (everything that must answer before anyone is signed in), then — after the sign-in check and the To-Do hook — to `profilePut`, and after the class gate to `profileRest`, `stateRoutes`, `fileRoutes` and `jobRoutes`. `src/worker.js` is 489 lines instead of 1189; each route area is a file you can read in one go.
- **Behaviour is unchanged** — the 292 tests, including the headless-browser one, passed with no route rewritten. Only assertions that pointed at a *file* needed moving, and they now read the whole server: where a route sits is a refactor, what it does is the contract.
- **Why a context object and not imports** — the routes use about ninety names this file defines (the cap SQL, `actOn`, the grant helpers, the SQL fragments). Importing them back would be a cycle; moving all ninety into modules would be a far bigger change than the split it enables. One object, built where everything is already in scope, keeps this a pure move.

**Version.** 6.20.1; the cache key moves to `pl-v188`.

## What's new in 6.20.0

**Two halves of the update guard, and a number for the bill.**

- **A stale shell now knows it is stale.** Every `/api/state` reply carries `ver`. The page compares it with its own and, when the worker has moved on — a half-finished deploy, or a tab left open across one — says so once and reloads itself at the one moment it cannot lose anything: the app is hidden, nothing is typed, nothing is uploading, no sheet is open. This is the client half of the deploy smoke check added in 6.16.10; either half alone leaves the other case silent.
- **The feed says what it costs.** `/api/state` logs `rows_read`, the job count and the group for every read, into the log Workers already keeps. That is the number the free tier counts and this is the route that spends it, so a day of those lines is the whole billing story — no new dashboard, no new table.

**Not done, and why.** The two structural moves in the audit (a route table for the 787-line `fetch`, and `pages/views.js` out of `app.js`) are still open: both are pure moves over code that closes on dozens of locals, with no behaviour change to show for the risk. And "let the event carry the change" is now a worse trade than it looked — the 260 ms debounce already collapses a burst into one fetch, and patching rows from an event means a second source of truth for the same job.

**Version.** 6.20.0; the cache key moves to `pl-v187`.

## What's new in 6.19.4

**The small things: one cap, one state, real tap targets, and four leaks.**

- **One quantity cap.** `store.js` had `MAX = 50`, `shop.js` had `MAXC = 50`, and `core.js` had `L.maxCopies` — which is the number `/api/config` ships and the worker prices an order against. Raising it left two of the three clamping at 50, so the server accepted an order the UI would not build. Both read `L.maxCopies` now.
- **The cart subscribed on every visit.** `onChange(render)` ran on each open and its unsubscribe was thrown away, so one tap redrew the cart once per past visit, for the life of the tab. `mountCart` returns a `stop` and app.js calls it, the way `share.js` already did.
- **A burst of taps rolled back to a guess.** Three quick `+` taps kept only the last `was`, so a refusal restored a number the server never had. The value the server last confirmed is captured once per burst.
- **One place copies `/api/state` into module state.** `applyState` and `refresh` were near-copies of the same seven assignments; a field added to one would have shown up as "right after a reload, wrong after a live update". `applyState(d, s)` takes the sequence number and drops a reply that lost the race.
- **A back gesture no longer reloads the app.** A hash-less history entry used to `location.reload()`, throwing away the feed, the open draft and any upload in flight.
- **Real tap targets.** The shop stepper was a 30 px dot, the add button 34 px, the selection bar 36 px. The two in the bar are 44 px now; the small ones keep their drawing and get a 44 px reach from a `::after` inset, so nothing moves on screen.
- **Three worker fixes.** `/api/pair` POST no longer runs a full-table delete of expired codes per unauthenticated call (the hourly cron owns it); a shop-PC code adopted by one class can no longer be adopted by another; the leaderboard is bounded at 2000 rows; and the one settlement that left no trail — a runner carrying their own print — now writes its `pay_log` row.

**Version.** 6.19.4; the cache key moves to `pl-v186`.

## What's new in 6.19.3

**An edit merges into the print; the sweeps catch up; the queries get their indexes.**

- **The edit merged nothing** — `PATCH /api/jobs/:id` rebuilt every field from the body, so anything the body did not name fell to 0. `{pages: 20}` alone turned a five-copy colour two-side print into one copy black-and-white one-side, and the deadline was rebased on `now`, so fixing a typo nine minutes in pushed a one-hour print out to a full hour from the edit. It merges into the row now: a field you did not send is a field that does not change, including `due`.
- **`tidy()` catches up** — it cleared 100 expired prints an hour with no second pass, so a quiet week left 400 of them in their parties' feeds for four hours. Five pages a run, and it stops early when there is nothing left.
- **The sweeps had no index** — `jobs_g` leads on `gid`, so `WHERE status='taken' AND lease<?` and `WHERE status='open' AND due<?` both scanned the table every hour, and `seen` had no index on `ts` at all. Four `CREATE INDEX IF NOT EXISTS`, added by the worker itself from `src/schema.js` on the hourly cron — idempotent, so no hand-run migration stands between a slow database and a fast one.

**Version.** 6.19.3; the cache key moves to `pl-v185`.

## What's new in 6.19.2

**Taking a run of 25 prints reads the feed once, not 25 times.**

- **What** — `/api/jobs/batch` and `/api/runs/:id/start` looped `actOn()` per print, and `actOn()` opens with its own `SELECT * FROM jobs WHERE id=?`. A full run was 25 SELECTs, 25 column-ensures and 25 conditional UPDATEs, serialised inside one request — a second of wall clock with "Taking…" on screen and no progress.
- **Now** — one `SELECT … WHERE id IN (…)` for the whole batch, handed to `actOn()` as the row it would have read. Every write still carries its own `WHERE`, so a stale copy can only lose a race, never win one; the number of round trips drops from ~125 to ~26.
- **Not done** — the UPDATEs themselves are still one per print. Batching them would mean rebuilding the cap-and-claim statement outside `actOn`, which is the one place in this app I do not want a second copy of.

**Version.** 6.19.2; the cache key moves to `pl-v184`.

## What's new in 6.19.0

**The job shape has a name, and a test that reads both sides.**

- **What** — `pj()` builds a 27-field object by hand and `pages/app.js` reads those fields by name in forty places. Nothing connected them: rename `lease`, drop `pp`, add `unverified`, and the client silently reads `undefined` — a countdown that never ends, a cap that never shows, a blank line where a number goes.
- **Now** — `JOB_WIRE` in `pages/core.js` is the list, and `test/wire.test.mjs` fails when `pj()` stops sending a field the client reads, when it sends one nobody listed, or when a listed field is read by no client module at all.
- **Why here** — `version.test.mjs` already proves five files agree on a number by reading their source. This is the same trick, one level up: the shape both sides have to agree on.

**Version.** 6.19.0; the cache key moves to `pl-v183`.

## What's new in 6.17.2

**Six worker fixes, and the schema seam they needed.**

- **A websocket ticket is one socket.** It was replayable for its two minutes, and the group room caps at 500 sockets per *room*, not per student — so one account, one ticket and a loop filled the class room and every other student's `/ws/g` got a 503. The ticket is consumed on use now. Every reconnect asks for its own, so a well-behaved client never notices.
- **A claim that expired mid-loop is not stamped.** `/api/drops` set `sent=1` and a fresh 60-minute lease on rows it had read before the loop; if a 30-minute claim lapsed in between, `sweep()` reopened the job and the row kept a countdown nobody owned. The UPDATE now carries `runner` and `status='taken'`.
- **A malformed `meta` part is a 400.** `JSON.parse` was unguarded on both the post and the edit route, so a bad body was logged as a server fault and answered 500.
- **One malformed `pays` row no longer blocks every cleanup.** `json_extract` raises for the whole statement, so a single hand-edited row meant no paid job was ever deleted again. `json_valid` first; a broken row is collected instead of fatal.
- **The payment trail outlives the job it is about.** `DONE_KEEP` was one day, so a settled print's row — and `/api/jobs/:id/paylog`, which authorises through it — were gone before anyone could disagree. The row now lives with the 35-day sweep, which is what the schema comment always claimed, and costs nothing in the feed because a paid row only shows for a day anyway.
- **`src/schema.js` is the only place a column is added at runtime.** Six copies of `let x = null; x ??= ALTER …`, with three different error policies, are now one `ready(env, name)`. `createJob` owns its own columns, so the every-minute To-Do cron — which never passes through `/api/` — stops 500ing on a database one migration behind.

**Version.** 6.17.2; the cache key moves to `pl-v182`.

## What's new in 6.17.1

**Five client bugs a phone finds and a laptop never does.**

- **The shop PC died and stayed dead** — `bye()` on `pagehide` cleared the code and the 4 s poll, and nothing listened for the tab coming back. After a bfcache restore (screen lock, the OS evicting the tab) the PC still showed the old QR, the phone scanning it got a 409, and only a reload — losing every received file — recovered it. A `pageshow` handler now clears `dead`, restarts the poll and rolls a fresh code.
- **"Shrink it" worked exactly once** — the escape hatch for a file over 20 MB stored the tools *module namespace* and called `.seed()` on it, but `seed` is a parameter of `mount()`, not an export, so the guard was always false and the parked file was never taken. It now keeps what `mount()` returns, the way `share.js` already did.
- **A stale page count landed on the new file** — the guard was `draft === d`, comparing the draft to itself; picking a 12-page PDF and then a 2-page one before the first count resolved priced twelve pages of a two-page file. The guard compares the file too.
- **A tapped notification did nothing while the app was open** — the worker focuses the window and posts `{t:"open", id}`; nothing ever listened. Six lines, next to the registration.
- **A run's start time was parsed in the device's zone** — `"2026-12-13T18:30"` is local time, so a PC or phone off IST announced the run hours out and every countdown disagreed between viewers. It is parsed as IST now, and the clock renders in IST.

**Also** — the "+ 1 copy · Rs …" quote prices with `ppOf()`, the frozen number the bill actually charges, not today's rate.

**Version.** 6.17.1; the cache key moves to `pl-v181`.

## What's new in 6.17.0

**Offline worked by luck: every `?v=` request missed the precache it was supposed to hit.**

- **What** — the shell is precached under bare names (`app.js`), because a statically imported module must be fetched under the exact name its importer uses — two copies of `core.js` would be two copies of `L`, and the shop page would price against the defaults. But the seven entry-point tags in `index.html` and every lazy `vq()` import carry `?v=`, and `caches.match()` compares the whole URL. Eleven of twelve entry-point URLs missed. Offline, the boot screen waited on a module it already had.
- **Now** — the cache key belongs to the cache, not the URL. Responses are stored and looked up by path with the query dropped (`ignoreSearch`), and a new release still changes the cache *name* (`C = V`), which is what makes an old build unreachable. The query was never the guard.
- **Also** — a failed navigation is no longer cached as the app shell; the two branches below it already checked `x.ok`, this one did not.

**Version.** 6.17.0; the cache key moves to `pl-v180`.

## What's new in 6.16.11

**A page count the server cannot read is now a stated fact, not a silent assumption.**

- **What** — the worker counts pages itself only for PDFs under 8 MB. For a DOCX, PPTX, image or text file it took `meta.pages` from the browser, which is the number the Rs 200 cap is priced on: a 200-page DOCX posted as "1 page" costs Rs 3, sails under the cap, and the runner fronts about Rs 900 at the counter on a promise the app made them.
- **Now** — the row carries `unverified`, and the take sheet says "count not verified" on the line and once above the total: *the shop may charge more than the cap*. Honesty is cheaper than accuracy here — the runner decides with the same information the server has, and the promise stays true because the exception is visible.
- **Underneath** — `src/schema.js`, one `ready(env, name)` for a column the worker adds to a live database itself. It replaces the pattern where each column got its own copy of that idea; the other six copies move over next.

**Version.** 6.16.11; the cache key moves to `pl-v179`.

## What's new in 6.16.10

**The deploy now proves what it shipped, and runs one at a time.**

- **What** — `wrangler deploy` then `wrangler pages deploy`: two calls that can half-succeed. If the second fails, the new worker is live in front of the old shell, the run goes red, and nothing says the app is now skewed. A `Verify what is live` step now compares `package.json`, `/api/health` and the live `version.js` and fails the run when they disagree, with the three numbers in the log and a one-line summary on the run page.
- **Also** — a `concurrency` group, because two pushes to main used to run two deploys side by side and whichever finished last won, so an older commit could overwrite a newer one. Tests and deploy now run on the same Node (22), instead of testing 20 and shipping 22.
- **And** — the tests badge is the workflow badge now. It said "250 passing" against 282 tests, because it was the one number in the README that nothing rewrote. A status you can click beats a count nobody can keep true.

**Version.** 6.16.10; the cache key moves to `pl-v178`.

## What's new in 6.16.9

**The feed poll and the socket were both pulling the whole feed.**

- **What** — a 45-second timer refreshed `/api/state` on every open tab whether or not the websocket was connected, and the socket already delivers every change as an event. On the free D1 tier that is roughly 3.6 M rows read a day for one class — about 72% of the daily budget — before a single event.
- **Now** — two flags, because they are two different things: `live` (the socket is open) and `online` (the browser has a network). The 45-second poll runs only when the socket is down; while it is up, a five-minute reconciliation covers a dropped event. The header reads both, so it can say "Offline" instead of "Reconnecting" forever.
- **Why it mattered** — the failure is not a slow app, it is every request answering 500 once the daily read limit is hit.

**Version.** 6.16.9; the cache key moves to `pl-v177`.

## What's new in 6.16.8

**The two values that gate a login lived in KV, where a fresh write is not always a fresh read.**

- **What** — the OAuth state (`gs:`) and the one-time login handoff (`lc:`) were written to KV and read back seconds later. KV is eventually consistent and caches a miss for up to a minute, so the callback could read its own state as absent: "Sign-in expired" on a login that had just worked, and no retry, because the read deletes what it finds.
- **Why it mattered** — this is the failure the 6.15.0 note already documents for Drive grants, which is why those live in D1. The two auth handoffs never moved.
- **Now** — one `handoff(k,v,exp)` table, read once, deleted on read, created on first use exactly like `drive_grants`, plus an hourly sweep for the rows nobody redeemed.

**Version.** 6.16.8; the cache key moves to `pl-v176`.

## What's new in 6.16.7

**Two places where an error was caught and turned into permission.**

- **What** — the roster read sits in a `try` whose `catch` was empty. Any failure (a D1 timeout, a half-migrated table) left `enrolled` and `seeded` at their defaults, which skipped the guard entirely: a brand-new account could pick any branch, year and division and read that class's feed. The catch now swallows only "no such column/table" — the not-yet-migrated case it was written for — and rethrows everything else.
- **What else** — `safeReturn()` honoured `ALLOW_ORIGIN="*"`, so a wildcard CORS setting also meant "302 the one-time login code to any origin you name". A wildcard CORS policy and a wildcard return URL are different decisions; only the first one is still allowed.
- **Why it mattered** — both are the account-takeover and cross-class-read shapes the 6.8.0 note describes closing, re-opened by a default.

**Version.** 6.16.7; the cache key moves to `pl-v175`.

## What's new in 6.16.6

**The hourly file sweep was deleting live files on any R2 deployment.**

- **What** — `sweepFiles()` read `customMetadata.until` off `R2.list()` results, but R2 does not return that field unless `include: ["customMetadata"]` is passed. Every object read back as `until = 0`, so every object in the first page was deleted — live ones included. The test fake returned the metadata the real API withholds, so 282 green tests agreed with the bug.
- **Why it mattered** — binding R2 is three uncommented lines in `wrangler.toml` and the comment recommends it. The first hour after that deploy would have wiped 100 files.
- **The fake is now no kinder than the API**, so the sweep test fails if the option is ever removed again.

**Version.** 6.16.6; the cache key moves to `pl-v174`.

## What's new in 6.16.5

**The Ledger is a module, and the first screen that can be tested without a browser.** It was 110 lines inside
`app.js` — arithmetic over the feed and two views over that arithmetic — and the only way to check any of it was to
boot the app and read the screen.

- **`pages/ledger.js`**: `totals(jobs, meId)` is pure, and the two views take the handful of helpers `app.js` owns
  — `h`, `mountAll`, the avatar, the name, the back arrow, the sheet, the UPI link — as arguments. The same seam
  `opt.js` and `net.js` use.
- **`app.js` keeps the page, the tab and the taps**, which is what it is for. It lost 118 lines.
- **`pl()` moved to `core.js`**, because the ledger needed a pluraliser and two copies of one is one too many.
- **`test/ledger.test.mjs`** walks the book as a table: one row per person, three prints from one classmate are one
  debt, settled money out of the total, work not done yet said underneath, a +1 billed to whoever asked, a print
  you carried yourself owing nothing either way, an empty book, and a detail sheet that offers UPI only when there
  is a payee.

This is step one of the larger change: `app.js` still holds the app's state in 33 module-level variables, and each
screen that comes out the same way is one fewer of them.

**Version.** 6.16.5; the cache key moves to `pl-v173`.

## What's new in 6.16.4

**The app shell is a list, and the service worker imports it.** The 33 files the app precaches lived in `sw.js`, and
a page added anywhere else simply was not precached — the Share page and the QR scanner spent four releases missing,
which is a blank screen offline. It was also the second-hottest file in the repo: 132 of 190 commits touched it.

- **`pages/assets.js`** holds `SHELL` and `CORE`; `REST` is now a filter over them instead of a second hand-written
  array. A page is one line, and `test/version.test.mjs` fails a module that a page loads but the shell does not hold.
- **`sw.js` is a module service worker** (`register("sw.js", { type: "module" })`), so it imports the list and the
  cache key instead of copying them. It is the only way a classic worker could hold the list: by hand.
- **The tests read the list.** `audit.test.mjs` and `hardening.test.mjs` import `SHELL` instead of grepping the
  worker for `"onboarding.js"`, and `assets.js` is checked for the page globals a worker does not have.

Module service workers need Chrome 91 or Safari 16.4. The app already needs the `popover` attribute (Safari 17), so
this asks for nothing new.

**Version.** 6.16.4; the cache key moves to `pl-v172`.

## What's new in 6.16.3

**The job state machine is written once.** It was in two places: welded into `actOn`'s SQL in the worker, and
copied into `localAct` in the client so the feed could move on the tap instead of on the reply. The two had to stay
identical by hand. When they drifted, the app painted a state the server would refuse, and the correction only
landed on the next `/api/state`.

- **`pages/rules.js`** is the table: `check(job, act, me)` for the six acts in the server's own words, and
  `apply(job, act, me, now)` for the three the client paints. It imports `core.js`, exactly as the worker already
  did for pricing.
- **The worker asks `check()` first** and keeps its compare-and-swap WHERE clauses, because those are not
  duplication — `take` is one statement precisely so two runners cannot both slip under the Rs 200 cap.
- **The client paints `apply()`**, so the state it draws is the state the server will accept.
- **`test/rules.test.mjs`** walks the table: every act × the statuses it is allowed on, owner vs runner vs
  stranger, and a check that `apply()` never mutates the job it was handed.

**Version.** 6.16.3; the cache key moves to `pl-v171`.

## What's new in 6.16.2

**Four request modules became one.** `app.js` had `api()` and `postOnce()`/`upload()`; `todo.js` had `call()` and
`call2()`, which were the same nine lines with a different path prefix; `shop.js` called `fetch` twice by hand.
Only `app.js` knew that a 401 means the session is over, so a To-Do request that expired threw a status code into
the UI instead of signing out, and only uploads retried. None of it could be imported by `node --test`, because
every copy read `localStorage` and called the global `fetch` itself.

- **`pages/net.js`** is one interface — `json`, `send`, `upload`, `blob`, `raw` — with the three things that made
  it untestable now arguments: `api()`, `token()`, `on401(path)`. `on401` returns whether it handled the 401, so
  the two sign-in doors still get the server's answer instead of a forced sign-out.
- **The retry ladder moved with it.** Four attempts, a growing wait, and a 4xx that is never retried. The error
  carries `status`, `tries` and `final`, so `app.js` still says how many tries an upload cost.
- **`test/net.test.mjs`** drives it against a fake `fetch` and a fake `XMLHttpRequest`: 401 handling, the
  fallback sentence, a dead socket, three drops then a landing, a 413 that is final and a 500 that is not.

The one API call that stays out of `net.js` is the sign-out itself, which would be circular, and Google Drive,
which is another origin with another token.

**Version.** 6.16.2; the cache key moves to `pl-v170`.

## What's new in 6.16.1

**One version number, one cache key.** The app had no build step, so `pl-v168` was written by hand in fourteen
places and the audit test could only compare three of them. Six modules were loaded with no cache key at all
(`share.js`, `tools.js`, `store.js`, `preview.js`, `shop.js`, `jsqr.js`), so a deploy could pair a fresh `app.js`
with a month-old `shop.js` out of the browser's own cache — the service worker is network-first for `.js`, the
HTTP cache is not.

- **`pages/version.js`** holds `VER` (the release) and `V` (the cache key). `vq("./tools.js")` returns
  `"./tools.js?v=pl-v169"`, and every one of the 15 lazy imports in `pages/` now goes through it.
- **`src/worker.js` imports `VER`** instead of declaring it, so the worker's `/api/health` answer cannot disagree
  with `package.json`.
- **`test/version.test.mjs`** walks every `import(` in `pages/` and fails a module without a key, checks all seven
  `?v=` tags in `index.html` against `V`, and checks the service worker's cache name. The old three-site check in
  `audit.test.mjs` is gone with it.

**Version.** 6.16.1; the cache key moves to `pl-v169`. Bumping is still four literals (`package.json`, `README.md`,
`index.html` ×7, `sw.js`) — `scripts/bump.mjs` in 6.16.3 does the rest.

## What's new in 6.16.0

**A first run that is shorter than the tour it replaced** — from @someonevro (#135).

- **Two story screens, not four.** The idea, then the door into the demo and sign-in. The two screens that explained
  the shop and the To-Do before a student had seen either are gone; both are reachable in one tap once you are in.
- **Five walkthrough steps, not thirteen:** post, run, carry, pay, done. The tab sightseeing and the pairing card left
  with them — pairing is taught by the shop PC, at the moment a person actually pairs.
- **A tour parked on a removed screen restarts from the top** instead of resuming into nothing.

The audit test now pins the shape: two story screens, no more than six walkthrough steps, and a coach that still
points at `[data-act="add"]`, `[data-act="runnew"]`, `#runpill` and `#feed`.

**Version.** 6.16.0; `onboarding.js` and `coach.js` are in the shell, so asset queries and the cache key move to
`pl-v168`.

## What's new in 6.15.2

**Two cards side by side are the same card.** The pen and the file were 34px taller than their neighbours, because the
variant slider was a row only they had — so a row's prices sat at two different heights. The control now floats over
the art, which is the one band every card has exactly one of, and the grid stretches again: equal heights, prices on
one line, one name block of two lines whatever the name's length.

**Names say what you get.** `SFIT Sheets (10N)`, `Assignment Header (10N)`, `Experiment Header (10N)` — the pack of ten
is in the name, not inferred from a price. `SFIT One-Side Blank Sheets` is `SFIT One-Side Sheets`.

**A frontend audit, wired in.** `test/browser.test.mjs` now taps through chat → tools → a tool → shop → the cart → the
Add a print sheet while listening for `error`, `unhandledrejection` and `console.error`, and fails on any of them. It
also measures every card on the shelf and fails if the heights disagree. That is the regression test for the
discrepancy above: it cannot come back unnoticed.

**Version.** 6.15.2; `core.js`, `store.js`, `app.css` and `glass.css` are all in the shell, so asset queries and the
cache key move to `pl-v167`.

## What's new in 6.15.1

**A price, and a sentence.** The plastic file is **Rs 25**, the same as paper — the price list in `core.js` is the one
the worker bills from, so a cart already holding one is priced correctly at checkout. Lite mode's line now reads "for
phones lagging currently" instead of "for a phone that cannot keep up", which described the phone rather than the
moment.

**Version.** 6.15.1; `core.js` and `app.js` are both in the shell, so asset queries and the cache key move to
`pl-v166`.

## What's new in 6.15.0

**Five things the app could not do for itself, and now can.**

- **Files have a home that fits them.** Print bytes were in KV, where a value is capped at 25 MB and every write
  spends a daily quota — while a print is written twice and read by everyone who previews it. `src/files.js` is the
  seam: bind an R2 bucket and the bytes move, unbind and they go back to KV, and nothing else in the code knows
  which. Small things (OAuth state, login handoff, a Drive token) stay in KV on purpose. R2 has no TTL, so the expiry
  rides on the object and the hourly cron sweeps it.
- **A watchdog, not a log.** Once an hour the cron asks the questions `/api/health` answers — D1, KV, R2, and whether
  a TURN key exists at all — and emails `WORKER_ALERT_TO` when one is bad. One email an hour, not sixty: the cooldown
  lives in KV and re-arms when the check passes.
- **TURN says so out loud.** It was already wired (Cloudflare Calls, `TURN_KEY_ID` / `TURN_KEY_TOKEN`) but silent:
  without the keys, a transfer between two networks just failed. `/api/health` now reports `turn`, `/api/config` tells
  the page, and the watchdog emails until it is set.
- **Migrations have a ledger.** The fifteen `migrate-*.sql` files stay where they are — they are the record of what
  was applied — and `npm run db:migrate` applies the ones this database has not seen, in order, recording each in
  `pl_migrations`. `--dry` says what would run; a failure stops the run instead of stacking on a half-migrated table.
- **The page is tested.** `test/browser.test.mjs` serves the real `pages/`, opens it in headless Chromium in demo
  mode, taps through chat → tools → shop, and asserts what landed on screen: 10 feed cards, 15+ tools, the pen card
  with its variant slider, and a tap putting Rs 10 in the cart. It skips where there is no Chromium rather than
  failing. It is **not** a WebRTC test — a peer connection needs two browsers and a signalling path — and that gap is
  named, not hidden.

**The privacy note is a real one now.** It says who can open your file (the class, your batch, or nobody), that files
die 48 hours after the deadline, that sharing to the shop PC is AES-GCM end-to-end so the server relays ciphertext it
cannot read, and how to have your account erased — with the DPDP Act 2023 named and a grievance address a person
answers.

**Version.** 6.15.0. No frontend asset changed, so the cache key stays `pl-v165`.

## What's new in 6.14.1

**One colour, and it is the ink.** The first cut of the shop gave every card its own hue — price, add button, variant
track — and six of those side by side read as a toy. Now the drawing keeps the item's own ink and nothing else does:
**the price is `var(--ink)` at 700** (white on dark, near-black on light, never a hue), one accent on the add button,
a neutral well behind the art.

**The variants are a slider.** One thumb slides to the half you picked, so the motion is the answer; each half still
carries a dot of the actual ink or cover. The track is `color-mix(var(--ink) 7%)`, not the theme's warm chip, and on
glass it becomes a hairline with a tinted thumb that catches its top edge.

**Cards are tighter.** Art 16:11 → 16:10, padding 11 → 9, gap 14 → 10, radius 20 → 18, add button 38 → 34, and the
grid aligns cards to their own content instead of stretching every card to the tallest in the row — which is what left
a band of empty card under a one-line name.

**Two drawings redrawn for dark.** The pen was solid `currentColor`, so the black pen was a black shape on a dark
card: it is a white barrel with the ink as cap and nib now. The file's 20%-opacity wash of brown vanished on dark; its
cover is solid in the variant's colour with a white sheet on it.

**Version.** 6.14.1; asset queries and the cache key move to `pl-v165`.

## What's new in 6.14.0

**Compress PDF is a compressor now, not a re-save.**

- **It throws pixels away, because that is the only way a scan gets smaller.** Each page is rendered once at the
  chosen resolution and re-embedded as a JPEG: Smallest (110 dpi), Balanced (150, the default), Sharp (200).
  A 20 MB scan of 30 pages lands around 2 MB instead of staying at 20.
- **"Keep text" is the old pass, kept for the one case it wins** — a text PDF that is already tight, where an image
  would be bigger and no longer selectable.
- **It never hands back something bigger.** If the rebuild comes out larger than the input, it falls to the re-save
  and says so; if even that is not smaller, it says the file is already compressed instead of wasting a download.
- **The bar moves.** A run reports how far it is (`prog`), so the progress bar fills per page rather than sweeping,
  and the result scrolls itself into view.

**Tools, tidier to use.** Organize pages keeps a one-step **Undo** beside Undo all and shows `n of m pages`; Black out
gained **Undo last box** and **Clear boxes**; every result card ends with **Start over**, so the file picker is one tap
away instead of a trip back to the hub.

**The shop is a shelf, and two of the things on it come in two.**

- **Pen** — blue or black, **Rs 10**. **File** — plastic **Rs 20**, paper **Rs 25**. One card each, with the variant
  picked inside it; the price, the button colour and the cart line all follow the variant.
- **Each variant is its own row in `core.js` `ITEMS`**, because that is the list the worker prices an order from: a
  price belongs to a thing sold. `group` is only the card they share, and the cart holds the variant you asked for.
- **Card pass:** the art sits in a tinted well of the item's own colour, the name is a touch heavier, the price carries
  that colour, and the add button is the colour of the thing rather than the app's accent. Price rows line up across
  the grid whatever the name length.

**The chat loses its dead band.** `#feed` top padding and the run strip's margin are tighter, the dock is tighter
still, and the Android dock went from 75% to 94% opaque: the feed showing through it was the "transparent margin"
above **Add a print**.

**Version.** 6.14.0; asset queries and the cache key move to `pl-v164`.

## What's new in 6.13.0

**You find out about a crash before a classmate tells you.**

- **A phone has no console anyone reads.** An uncaught throw on the upload button left no trace: the worker logs
  what the worker does, and the page's own crashes died with the tab. `pages/err.js` is 20 lines and no dependency —
  two listeners, one `sendBeacon`, and the report lands in Workers Logs under the word `client-error`, which is what
  you filter on. Twenty distinct messages per page load, so a render loop cannot become a thousand beacons.
- **What it deliberately does not send.** Never `location`: the hash can hold `#login=<code>` or `#share=<code>`, and
  a log is not the place for either. The body is `text/plain` on the API origin the page already talks to, so it is a
  simple request with no preflight and no CSP change. `POST /api/err` sits above every sign-in check — a page that
  died during sign-in still has to be able to say so — and is capped at 30 an hour per IP, answering `{ok:true}` even
  when it drops the report, so nothing retries.
- **No Sentry, on purpose.** The browser SDK would mean a third-party script and a looser CSP for a page that holds
  the session token in `localStorage`. The worker side is already covered by `[observability]`. Revisit only when you
  want email alerts.

**An upload survives campus Wi-Fi, and a file just over the cap has a way out.**

- **Four tries, not one.** The 20 MB scan that died at 80% used to cost the file, the sheet and the tap. The same
  `FormData` now goes again after 1.5 s, 4 s and 9 s, and the block in the chat says so: `No connection · retrying
  (2 of 4)…` with the bar emptied, because the next try sends those bytes from zero. A 4xx is the server's answer and
  is never retried; a 5xx, a 429 and a dead socket are. A final refusal still gives the sheet and the File back, so
  Send is the retry.
- **20–40 MB is a detour, not a wall.** The refusal now names the file and offers **Compress it**, which opens the
  tools page on that file with the engine already running — Compress PDF for a PDF, Shrink image for a photo. Download
  the smaller file and pick it here. Above 40 MB, or for a Word or Excel file these tools cannot read, the plain
  sentence stays: sending someone into a tool that fails would be worse than saying nothing.
- **The handoff is one call.** `toolSeed` in `pages/app.js` carries `{tool, file}` into `tools.mount()`, which takes it
  once through `seed()` and runs it. A second visit to Tools opens a clean tool.

**Version.** 6.13.0; asset queries and the cache key move to `pl-v163`.

## What's new in 6.11.0

**A new mark.** The plain white P is replaced by the ribbon P: one continuous stroke that leaves the page,
loops, and comes back — the letter is the cycle. Same blue `#2447F5`, same white, nothing else in the app
changes. `icon-192.png` and `icon-512.png` are replaced in place, so the manifest, the `<link rel="icon">` and
the service-worker precache list all keep pointing at the two filenames they already name.

**The cache key is the part that matters.** Both icons sit in the service worker's `CORE` list, so an install
holding `pl-v156` would have gone on serving the old P for as long as that cache lived — the new file would have
looked like a failed deploy. `pl-v157` drops it on next activation.

**Version.** 6.11.0; asset queries and the cache key move to `pl-v157`.

## What's new in 6.12.1

**The notification diagnostics are out of the settings.**

The three buttons on Profile → Notifications existed to find one broken hop. They found it, and then they stayed: a
student opening their settings was shown an instrument, not a setting. Gone with them are the readouts they needed —
the inline result line, the service-worker version, the `POST /api/push/test` endpoint and the worker's version ping.

What the card is for survives untouched: the status row, the sentence explaining it, and **Turn on notifications**.
The push path itself is unchanged — the 15-minute reminder TTL, the always-shown notification and the `push sent` log
line all stay.

**Version.** 6.12.1; asset queries and the cache key move to `pl-v162`.

## What's new in 6.12.0

**Deleting a task asks first, and the two small controls in a row are big enough to hit.**

- **A confirmation, in the shape the rest of the room uses.** A task used to be deleted by a tap on a 30px × in the
  corner of a row, with no way back — `drop()` removed the row and the server copy and the only trace was a toast.
  Deleting the wrong one meant retyping it. Both delete paths now go through one question: the row's ×, and the
  Delete inside the task sheet. It names the task, offers `Delete task` and `Keep it`, and nothing is removed until
  the first is tapped.
- **Thumb-sized targets.** The tick ring was 25px and the × was 30px, both inside a row that is itself a tap target,
  so a miss by three pixels opened the task instead of ticking it, or ticked it instead of opening it. Both are
  44px targets now — 28px and 32px of paint with an invisible inset under them, the same treatment the reminder
  pills got.

Verified in a browser: the sheet names the task, `Keep it` leaves the row and sends no request, `Delete task`
removes it and sends the DELETE.

**Version.** 6.12.0; asset queries and the cache key move to `pl-v161`.

## What's new in 6.11.3

**Two fixes that missed the deploy.** Both were committed to the 6.11.2 branch *after* that PR had already merged, so
neither ever reached `main` — the deployed app still had the broken versions. Same mistake twice; this branch is off
current `main` and nothing is pushed to a merged branch.

- **The two diagnostic buttons fire.** They had been inserted inside `if (a === "pushon") {`, so `a` could never be
  `"pushtest"` there and the click fell through. They are branches of the click chain now, and a new test parses that
  chain and fails if any `if (a === "…")` sits deeper than the rest — a string search passed on the broken code.
- **The To-Do page no longer flashes unstyled.** `todo.css` is fetched on the first tap of that tab, so the rows
  painted before the sheet applied. Worse, `import.meta.url` carries the `?v=` the module was imported with, so the
  request never matched the worker's precached `todo.css`. The sheet ships with the shell now, `todo.js` reuses that
  link, and the page is built behind a hidden host revealed when the sheet is in (1.5 s timeout).

**Version.** 6.11.3; asset queries and the cache key move to `pl-v160`.

## What's new in 6.11.2

**Notifications are now a three-hop instrument instead of a guess.**

Three rounds of "it doesn't work" were spent guessing between four different failures: no subscription stored, the
push service refusing, the phone swallowing it, or an old service worker still running. The server side was provably
working the whole time — `meta.fired = 1` means the push service accepted the message — so the guessing was the
actual defect.

Profile → Notifications now answers each hop separately:

- **Show one now (no server).** Calls `showNotification` directly. If it appears, the permission, the worker and the
  Android notification channel are all fine and the fault is in the push path. If it does not, the fault is here and
  nothing downstream matters.
- **Send one from the server.** `POST /api/push/test` calls the same `pushTo` the cron calls, right now, and reports
  `keys set · devices 1 · accepted by the push service 1`. No reminder, no cron, no `fired` flag.
- **Running worker `pl-v…`.** The service worker answers a version ping and the card prints which one is actually in
  charge. A fix that is deployed is not a fix that is running — an installed app can sit on an old worker for days,
  and there was no way to see that from the phone.

Also in this release: `showNotification` is retried without the icon if it rejects (a rejected promise inside
`waitUntil` loses the notification just as completely as the old `visibilityState` bug), and `pushTo` logs a
successful send, which it never did.

**And the To-Do page stops flashing unstyled.** `todo.css` was fetched on the first tap of that tab, so the rows
painted before the sheet applied and then snapped. Two things made it worse: `import.meta.url` carries the `?v=`
the module was imported with, so the request never matched the worker's precached `todo.css` — two cache keys, and
the precached copy was never used — and `build()` ran in the same tick as the link. The sheet ships with the shell
now (`media="print"`, flipped by `boot.js` like `app.css`), `todo.js` reuses that link instead of adding a second,
and the page is built behind a hidden host that is revealed when the sheet is in, with a 1.5 s timeout so a slow
stylesheet can never hold the page hostage. Verified in a browser: the sheet is `applied=true` before the tab can be
tapped.

**Version.** 6.11.2; asset queries and the cache key move to `pl-v159`.

## What's new in 6.11.1

**A notification the server sent, the push service accepted and the phone received was thrown away in the service
worker.**

`sw.js` asked whether any window was `visibilityState === "visible"` and, if one was, posted it a `{t:"push"}`
message instead of showing a notification. Both halves were wrong:

- On Android, an installed app sitting in the recents stack reports `"visible"`. So a phone with PrintLoop closed
  looked like a phone looking at PrintLoop.
- Nothing in the app ever listened for that message — there is no `serviceWorker.addEventListener("message")`
  anywhere in `pages/`. It was dropped on the floor.

That is why `meta.fired` came back `1` while nothing appeared: the server did its part. And it is why the reminder
rang later, stale, when the app was opened — the page's cached copy still said `fired: 0`, so the To-Do tick rang it
locally.

The notification is unconditional now. Ringing twice while the app is in front is a small annoyance; losing the one
notification the feature exists for is not.

**A delivered push now says so.** `pushTo` logged failures only, so `wrangler tail` could not tell "delivered" from
"never ran" — which is exactly the ambiguity that made this take three rounds. It logs `push sent <kind> <device>`,
naming the device by the last six characters of its endpoint.

**Version.** 6.11.1; asset queries and the cache key move to `pl-v158`.

## What's new in 6.10.1

**The OAuth forwarder did not load `config.js`, so it had nowhere to send the code.** `pages/auth/callback.html`
read `window.PL.API` from a file it never included, and fell back to "Sign-in is not configured on this
deployment" — which points at the worker when the fault was a missing `<script>` tag on that page. It loads
`config.js` now, before the forwarder, and says which file is missing if it ever fails again. Verified in a browser:
the page lands on `…workers.dev/api/auth/google/callback?state=…&code=…` with the query string intact.

**Version.** 6.10.1; asset queries and the cache key move to `pl-v156`.

## What's new in 6.10.0

**A code review said the structure and the docs were the weak part. Three of its points are now guarded by tests
instead of by comments.**

- **The price lives in one file and is proved equal to `core.js`.** The cap is checked inside a single
  `UPDATE ... WHERE cost <= 200`, so the database has to price the row itself — that duplication cannot be removed.
  The drift can: the four SQL builders are `src/lib/price-sql.js`, and `test/price.test.mjs` runs both
  implementations over 576 shapes (pages × sides × colour × A3 × copies × +1s × a frozen `pp`) and asserts they
  agree. Change a rate in `core.js` and it fails there.
- **`schema.sql` is the target and the migrations have to land in it.** Fifteen hand-run `migrate-*.sql` files plus
  runtime `ALTER`s is three places to go wrong. `test/migrations.test.mjs` reads the statements (not the text):
  every table, index and column a migration adds must exist in `schema.sql`, the version numbers must sort, and no
  two may claim the same one. It found a real one on the first run — `jobs_run` was in `migrate-v2.5.sql` and had
  never reached `schema.sql`, so a database built from `schema.sql` alone was missing it.
- **A reminder that could not arrive in time is dropped, not delivered stale.** A phone in Doze does not receive
  the push, the service holds it for the whole TTL, and it lands when the screen comes back — twenty minutes late
  and no longer news. Reminders now ask for a 15-minute TTL; print events keep 12 hours.
- **Two headers that pointed at a pull request nobody can open** now say what they mean. The `HOST` shim in
  `todo.js` is documented as the seam it is: four names, so the module can be read without knowing how `app.js`
  boots.
- **The Google sign-in screen can name your site, not your Cloudflare account.** While the OAuth brand is
  unverified Google prints the redirect URI's host, and the brand cannot be verified without a domain you own — so
  on `pages.dev` + `workers.dev` the screen said `harshitnimje08.workers.dev`. Set `OAUTH_REDIRECT` to
  `https://printloop.pages.dev/auth/callback` and it says that instead: `pages/auth/callback.html` forwards the code
  straight on, so the exchange is untouched. Opt-in; unset, nothing changes.

**Version.** 6.10.0 (previous); asset queries and the cache key move to `pl-v155`.

## What's new in 6.9.0

**The other eight findings. Every fix has a test, and all eight fail on 6.8.0.**

- **A staged Drive copy lives three days, not thirty-one.** `until` is a number the client chose; at 30 days and
  20 stages a day one account could park 6 GB in the 1 GB KV that print files need. Three days, 8 stages a day,
  so the worst case is 240 MB. And the To-Do file limit the page prints (30) is the one the server now enforces —
  it was enforcing `LIM.rows`, which is 300.
- **A payment leaves a trail.** The money moves in someone's UPI app; this server only ever heard "a payer tapped a
  button". There is no gate on that and there should not be one, but there was no record either. `pay_log` keeps
  who said they paid, how much, in what mode and when, in its own table because `jobs` is swept after 35 days and a
  dispute outlives the job. `GET /api/jobs/:id/paylog`, owner and runner only.
- **The cron says what broke.** Eight deletes in one `DB.batch` (one transaction) behind `.catch(() => 0)`: a single
  bad statement rolled back the other seven and said nothing, so a missing table meant sessions and rate-limit rows
  piled up until D1's limits hit. Each sweep now runs and fails on its own, and logs `cron <name>`.
- **Ten wrong codes lock that address for an hour.** The per-code 5-try cap used to stop the counter at five, so
  ten failures in an hour never arrived. Every failed attempt counts now.
- **`/api/otp` no longer says which addresses are registered.** A 403 for an unknown address, a 200 for a known one,
  was an enumeration oracle. Both get `{ok:true}`; an unknown address simply gets no email, which is also what
  protects the senders' quota.
- **TURN is a ten-minute credential behind a ten-an-hour limit**, down from an hour and 300. STUN is still never
  withheld — a limited request gets STUN back, never a 429, because a 429 there used to reach the browser as an
  empty `iceServers` list and kill cross-network transfers.
- **`BACKEND.md` is rebuilt from the routes the code serves.** Three admin routes that return 404 are gone, the
  session lifetime matches `SESSION`, about fifteen undocumented routes are in the table, and the `ADMINS` block in
  `wrangler.toml` is gone with the routes it guarded.
- **The CSP stops allowing inline scripts.** The three inline blocks in `index.html` are `boot.js` and
  `boot-tips.js`, the `onload=` on the stylesheet is a handler in `boot.js`, and `script-src` is `'self'` plus the
  three CDNs it needs. Both files are precached, and the boot was verified in a browser under the real header.
- **Dead code:** `admins()` (no callers) is gone. The lazy-ALTER helpers stay — they have 2–4 call sites each and
  they are what lets an older database work. The `changes` table stays too: it holds history, and nothing writes to
  it.

**Version.** 6.9.0 (previous); asset queries and the cache key move to `pl-v154`. Apply `migrate-v6.9.0.sql` for `pay_log`.

## What's new in 6.8.0

**Eleven audit findings, the ones that needed no product decision. Every fix has a test that fails on 6.7.4.**

- **A shop order takes the same posting caps a print takes.** The order branch inserted straight into `jobs` and
  skipped both, so one student could put sixty orders in the feed and ring sixty phones. `createJob`'s two caps are
  now `postingBlock()` in `src/jobs.js` — exported, and called by both paths, because that header comment had
  already been wrong about this once.
- **An unpaid debt no longer disappears after a week.** The feed returned only jobs created in the last 7 days, so
  a print that was printed but not yet paid fell out of `/api/state` — the runner's "to collect" and the payer's Pay
  button both lost it, and the runner ate the cost. Three lifetimes now, all in SQL: open/taken for 7 days, printed
  until it is paid, paid for one more day.
- **The 300-row cap cuts finished work, not the newest print.** The paid-and-old filter ran in JS *after* `LIMIT`,
  so a busy month of finished jobs filled the cap and new prints never appeared. The filter is in the `WHERE` now,
  before the `LIMIT`.
- **An edit is refused once a classmate has joined.** A one-page print at Rs 5 became a twenty-page print at Rs 50
  with the classmate's `+1` still attached. An edit with riders is a new print: withdraw and post again. (`renew`
  still resets `created`, which is the feed's recency clock; after this rule the reopened edit window can only ever
  affect your own print with nobody riding along.)
- **A class needs a roster row.** A college email proved you were a student, not that you were in this class — any
  SFIT account could read another class's feed and download its files. The roster decides now. One exception, on
  purpose: if the `roster` table is entirely empty the deployment is not seeded, and locking a live class out is the
  worse failure, so that case stays open and says so in the log. Saving the class you already have is always allowed.
- **The sign-in start route cannot burn the KV quota.** One key per hit, no login, no limit — about 1,000 requests
  took the app's uploads and logins down until midnight. 30 an hour per IP now, and the same on `/api/drive/connect`.
- **A missing `ALLOW_ORIGIN` fails closed.** It fell back to `"*"`, which made `safeReturn` accept any `return=`
  URL and hand the login code to it. It falls back to the Pages origin now.
- **An oversized body is refused before it is read.** `formData()` loaded the whole body first, so the 20 MB check
  only ever saw a file already in memory and a 100 MB post was a 1102. A `content-length` guard runs first, on both
  the post and the edit route.
- **Bad JSON is a 400, not a 500 with a stack trace.** Five routes now `.catch(() => ({}))` like the others.
- **An edit checks who owns the print before it reads the file.** The check lived inside `editJob`, which runs after
  the old file has been fetched from KV and parsed for a page count — for any job id a student cared to send.
- **The profile page has an index to read.** `WHERE owner=? OR runner=?` had neither indexed.
  `migrate-v6.8.0.sql` adds both:

  ```bash
  npx wrangler d1 execute printloop --remote --file=migrate-v6.8.0.sql
  ```

**Still open, next pass:** the KV staging cap and `LIM.files` (7), the payment dispute trail (8 — decision made: an
audit record, no gate), cron logging (10), OTP lockout and enumeration (11), `BACKEND.md` (12), dead code (13),
`'unsafe-inline'` in the CSP (18), and TURN exposure (19).

**Version.** 6.8.0 (previous); asset queries and the cache key move to `pl-v153`.

## What's new in 6.7.4

**The card that said "1 pages", and a row of four things pretending to be two.**

- **"1 pages" is gone.** `pl()` has been in `pages/app.js` all along — it already knew `copy` becomes `copies` —
  and three sites were concatenating the word by hand: the feed card, the run list and the picker. They use it now.
- **The action row is two groups, not four items spread by `space-between`.** That rule was written for
  "label … one button" and still ran on cards carrying a stepper *and* two buttons: the word "Copies" was pinned
  to the left edge, the stepper floated in the middle of the card with a chasm between them, Withdraw sat at the
  right and Carry it dropped to the next line under the label — three alignments in one row. The label and its
  stepper are now one `.lead` group, the buttons are one `.acts` group that stays together on the right (or wraps
  as a pair), and the gap between them is a gap.
- **A long file name is one line with an ellipsis.** `Harshit_Nimje_Resume_2026_ATS.pdf` broke mid-word into two
  lines under `overflow-wrap:anywhere` and pushed the page count down with it, so the header was two lines of name
  beside a 44 px icon. The full name is still in the tooltip and behind Preview; the card is a summary.
- Nothing else about the card moved: same chips, same timeline, same order of actions.

**Version.** 6.7.4 (previous); asset queries and the cache key move to `pl-v152`.

## What's new in 6.7.3

**Two students, one sheet of paper — the duplex bug in Print all.**

- **A chained 2-sided print no longer mixes two documents on one sheet.** "Print all" builds one PDF out of every
  received file and hands it to the print dialog, so the paper decides where one document ends and the next
  begins. On 2-sided that means a document with an odd number of pages ends on the *front* of a sheet, and the
  next student's page 1 prints on its *back* — two people's work on one piece of paper, cut apart by hand or not
  at all. A run that prints 2-sided is now closed out with one blank page when it has an odd count, so whatever
  comes next starts on a fresh sheet. `padFor()` in `pages/core.js` is the rule; `build()` in `pages/shop.js`
  applies it per copy-run, not per file, because two copies of an odd document have exactly the same problem
  between them.
- **Nothing is padded at the end of the chain.** The last copy of the last document has nothing after it, so a
  blank there would be a sheet nobody asked for. Page ranges count: a 3-page file printed as `1-2` is an even run
  and needs no blank.
- **The shop PC has a 2-sided switch**, because 2-sided is the print dialog's setting and a web page cannot read
  it. It follows the documents until the operator touches it — every received file asked for 2-sided, so the chain
  is padded — and then it stays where it is put. The note under it now says to match the dialog instead of only
  saying it cannot be set.
- **The bill is unchanged.** The blank is a printing artifact, not a page anybody asked for: `sheets()` still
  prices what the student posted.

Verified against pdf-lib itself: 3+2+1 pages at 1 copy gives 7 pages on 2-sided and 6 on 1-sided; two copies of a
3-page document give 4 pages per copy with the blank between them and none after the last; `1-2` of a 3-page file
takes no blank.

**Version.** 6.7.3; asset queries and the cache key move to `pl-v151`.

## What's new in 6.7.2

**A slide that leaves a trail, a Save button with nothing to save, and a switch that could never be turned on.**

- **The finish slide cannot leave a trail any more.** The knob's position and the bar's fill are written straight
  onto the DOM as an inline `transform` and a `--p` number, and neither is a vnode prop the renderer can put
  back: the knob has no `style` prop at all, and the bar's `--p:0` was the same string it had been before the
  drag, so the "did this prop change" test said no. Anything that ended a drag without a `pointerup` — a state
  push re-rendering the run mid-drag, the app going to the background, the OS handing the touch to a system
  gesture, a second finger on the knob — left the bar half filled with the knob off home, and it stayed that way
  until the screen was rebuilt. Every exit now goes through one `slideClear()`, and `lostpointercapture`,
  `visibilitychange`, `blur` and a re-render all land in it. A drag also belongs to the pointer that started it
  now, so a second finger can no longer drive a drag its own `pointerdown` replaced. `ui.js` re-applies `style`
  on every patch instead of trusting the last vnode's value, which is the general form of the same bug.
- **The batch Save button goes once the batch is saved.** It had one job, and it was still on the row after the
  job was done — on a batch the server would have refused a second change to, because the lock
  (`batch_at` + 30 days) only ever arrived on a `GET /api/profile` and the save never refreshed it. `PUT
  /api/profile` now returns `batchAt` and `nameAt` with the saved user, the app hides the button while the lock
  is live **and** while the chip on screen is the batch already saved, and the row says "Batch 2 is saved" in the
  meantime. It comes back when the month lets go and a different chip is picked.
- **High refresh rate is not offered where it cannot be switched on.** The card used to render everywhere with a
  greyed switch and "there are no extra frames to win" under it on a 60 Hz panel — a setting that exists only to
  be disabled. It is drawn only when the measured rate is 90 Hz or more, and a mode left on from another device
  is turned off when the measurement lands. The measurement now takes a second sample before it refuses a screen,
  and a re-sample can never lower the reading: the first frames after a cold open are the busiest the page ever
  is, and a fast panel must not lose the switch to them.
- **Housekeeping.** A stray file from a mistyped shell command — a saved tool-output JSON named `how --stat HEAD`
  — was committed in `fe6be75` and sat in the repo root; it is gone.

**Version.** 6.7.2; asset queries and the cache key move to `pl-v150`.

## What's new in 6.7.1

**A Done button that did nothing, a green button that shouted, and a row that told the truth about notifications.**

- **Done, on a due reminder, was a no-op — and the row stayed.** `show()` paints the cached copy first
  (`pl_todo_cache:<uid>`) and then replaces every object in `S.items` with the server's. `sync()` only re-fills a
  row whose signature changed, so a reminder whose data was identical kept the handler it had been drawn with —
  and that handler closed over the object `load()` had just thrown away. Tapping Done mutated a row nothing on
  screen read: the server recorded `done: 1`, the list did not move, and the only way to see it was to leave the
  page and come back. `put()` re-anchors on the live row by id before it writes anything, and `load()` now clears
  every row's signature (`resig()`) so the next draw rewires the whole list. Reproduced against a real worker with
  700 ms of API latency — the exact state a returning user is in — and confirmed fixed.
- **A tap is no longer silently undone.** `put()` rolled a row back on *any* failure, including a dropped
  connection, and a second tap that arrived while the first request was still out could be overwritten by the
  older request's snapshot. It now retries a transport error once, and rolls back only a row that has not moved on
  since the request was queued.
- **The reminder pills are 46px to hit, not 30.** `#pgtodo .pill` was 34px of paint with no expansion, sitting 8px
  from its neighbour, and a tap that missed by three pixels landed on the row and did nothing.
- **The Received button is a deep green outline now**, filled with a translucent wash of the same green and a
  static film of noise over it — one 120px SVG turbulence tile, cached like any image, nothing animating. The solid
  `--done` slab with white type is gone from `.act.green` and `.big.green`; pressed, it deepens rather than
  shrinking.
- **Notifications say they are not set up** instead of the row vanishing from Profile. The feature is complete —
  VAPID signing, RFC 8291 sealing, one `push_sub` row per device, and a per-minute cron that fires reminders
  server-side with nobody's app open — but it stays dormant until `VAPID_PRIVATE` and `VAPID_PUBLIC` are set as
  Worker secrets. Hiding the row made a missing secret look like a broken app. The To-Do empty state no longer
  promises "even with PrintLoop closed" before that is true.

**Version.** 6.7.1; asset queries and the cache key move to `pl-v149`.

## What's new in 6.7.0

**Two ways to make the page cheaper, and a rule that keeps them apart.**

- **Lite mode.** A switch on Appearance, under Liquid Glass. It is not a smaller app — same screens, same rows,
  same words. What it takes out is everything the browser has to work out over and over to draw them: the
  `backdrop-filter` behind every bar and card, the shadow under every card, the spring in the tab bar, the
  celebration on a finish, and every transition. Feedback survives, movement does not — a fade still says "this
  arrived", because a frozen loader says "this is broken". Cards over a wallpaper go solid (`--wall-card:100%`),
  because a 76% fill with no blur behind it is a photo in the words. `html.lite` in `app.css`; the switch, the
  storage key `pl-lite` and `setLite()` in `app.js`; the boot class in `index.html`, with `?lite=1` to force it on.
- **Only one of the two, ever.** Liquid Glass spends the frame budget on purpose and Lite refuses to spend it, so
  they answer the same question in opposite directions. `glassSet(true)` stands Lite down and `setLite(true)`
  stands glass down, and `index.html`'s first-paint script resolves the same tie the same way (Lite wins) before
  anything is drawn — so a phone never boots with both classes on. `glass.js` refuses to start on its own if the
  `lite` class is present, as a second lock.
- **High refresh rate.** A second switch, on the same page, that asks for the frame budget instead of the look.
  It is measured before it is offered: an rAF sample of 30 frames, taking the *low* end of the deltas because a
  busy main thread only ever makes a frame longer, snapped to the nearest of 60/90/120/144 Hz. On a 60 Hz screen
  the switch is disabled and says the measured rate, because there are no extra frames to win. On a 120 Hz screen
  it does the two things that actually cost a frame: the 14–16 px `backdrop-filter` on the chrome drops to 6 px,
  the card over a photo loses its 16 px backdrop blur entirely and takes a 94% fill instead, and every feed row
  gets `contain:content` so a change inside one stops dirtying the page around it. `html.hr` in `app.css`, the
  probe and `setHr()` in `app.js`, `?hr` state in `pl-hr`.
- **It turns itself off.** Browsers do not expose the battery-saver switch, so the closest honest signals are
  used: `navigator.connection.saveData`, and a battery at 15% or less while unplugged via `navigator.getBattery()`.
  Either one drops the mode and leaves the reason written under the switch.
- **Said out loud, not implied:** a 120 Hz panel does not need a mode to animate at 120 — nothing in this app caps
  the frame rate. What the mode changes is the cost of one frame. That is why it is measured and reported rather
  than claimed.

**Version.** 6.7.0; asset queries and the cache key moved to `pl-v148`.

## What's new in 6.6.0

**Two numbers on the run, a bar that fills under your finger, a khatabook, and a photo that runs to the
edge of the phone.**

- **Xerox bill, and what comes back.** The run's hero led with "To collect", which could read **Rs 0** while the
  machine still wanted Rs 50. It leads with the **xerox bill** now — every sheet in the run, your own copies
  included, the money you actually hand over — and **to collect** sits small and bold beside it: the bill minus
  your own copies, which is the money that comes back to you. The job count moved to the caption under the card,
  where a count belongs.
- **Slide to finish, rebuilt.** The label is centred on the bar instead of pushed 40px off it by the knob, and the
  `→` glyph — which sat off-centre in its own circle — is one thick chevron. `--p`, the drag as a 0..1 number,
  both moves the knob and widens a fill from the left, so the bar fills under your finger: the label turns over
  exactly where the green reaches it, the knob lifts and grows under the thumb, a 6 ms tick fires as it lands, and
  a short drag drains back on a spring instead of snapping.
- **Ledger** (Profile → Ledger). A khatabook: **To collect** and **To pay**, each tab carrying its own total, then
  one row per person — never one per print, because a print is not a debt, a person is. Every row opens into the
  bill it is made of, line by line, in `bill()`'s own words ("+1 copies · xerox · 1 × 3 sheets × Rs 5"). Money
  that has not moved yet — a print still in a run — stays out of the number and is said underneath, so the total
  is money that exists. Nothing in it touches the money: paying happens in your own UPI app.
- **Frosted, not see-through.** A full-screen panel in glass mode was a 74% fill with the live feed reading
  through it: two screens stacked, and no way to tell which one you were on. The page behind goes out of focus now
  — one blurred paint of the feed, not a `backdrop-filter` re-sampled on every frame of the slide, which is the
  cost 5.9.6 was written to remove — and the fill carries 88% of the page colour.
- **The bottom of the screen belongs to the photo.** The dock and the tab bar were the last slabs of page colour
  between the wallpaper and the edge of the phone. Both are clear now and a scrim carries the buttons: the page
  colour at the very bottom, fading to nothing by the top of the dock, so the photo runs to the edge and no label
  ever sits on a bright ridge of it. The buttons stay solid — down there they are the one thing that has to be
  readable at a glance.
- **The ledger survives a slow first load.** `app.js` and `app.css` are network-first, but a navigation is not: the
  shell gets 2.5 s of network and then the cached `index.html`. A load slower than that, right after a deploy,
  hands the new code an old page — and with no `#pgledger` in the document the ledger opened on an empty screen.
  The page is now created when the shell has not got it, the way `#pgtodo` already was.
- **Liquid Glass is back where it was.** The bottom fade shipped as an overlay, and to sit above it the bars were
  given `position:relative;z-index:1` — which overrode the glass dock's own `position:absolute;bottom:var(--navh)`
  and dropped it into the middle of the feed with the buttons on top of a card. The fade is a layer of the
  wallpaper background now, nothing re-positions a bar, and a test fails if any wallpaper rule ever positions
  `.dock` or `.nav` again.
- **The ledger pays the person.** The to-pay detail has two buttons now: **Pay** opens the standard UPI intent for
  the whole debt — the total of the rows above it, paid to the classmate who carried the prints — and **Done** is
  the way out. The payee is the UPI id the server already sends on a printed print that person carried (`j.upi`),
  so no new field, and no id you are not owed. Nothing is sent from PrintLoop: the phone's own UPI app opens, and
  the record still settles from the card, where the server prices it.
- **A debt cannot be filed away.** "Delete for me" is a filter on your own window, and the ledger reads that same
  state — so hiding a printed print you still owe money on used to take it out of your own book *and* out of the
  reminder that asks for it. The sheet no longer offers Delete on a print you owe on, and `POST /api/hide` refuses
  it with a sentence (`409`) for any client that skips the sheet. Once it is settled the same call is allowed.
- **The price is the server's, and now a test says so.** `pp` is frozen at post time and recomputed on an edit;
  `cost`/`bill` on the client are a rendering of it; `POST /api/jobs/:id/paid` computes the share itself and
  ignores any `amt` a client sends. A new test posts, carries, prints and pays with a tampered amount and asserts
  the record holds the server's number — and that the same print cannot be hidden while it is owed.

**Version.** 6.6.0; asset queries and the cache key moved to `pl-v147`.

## What's new in 6.4.0

**The photo is behind the whole chat, and your print is in the chat before the upload is.**

- **Wallpaper through the cards, not around them.** A wallpaper used to show only in the gaps between cards, so
  a photo behind the class chat read as a photo behind a stack of opaque boxes. Every card is a sheet of the page
  colour at 76% over the photo with the photo blurred behind it now: same picture, same place, Liquid Glass off.
  The header, the dock, the tab bar and the buttons are the exception and stay exactly as they are without a
  wallpaper — they are chrome, and chrome over a photo is what made the header read as a stripe. Glass mode is
  untouched (`:not(.lg)`): `glass.css` owns its own surfaces and the two would fight over the same background.
- **The print is in the chat on the tap.** "Send to group" used to leave the sheet open on "Uploading…" and the
  card turned up only after the reply, so the one thing you wanted to see was the last thing to arrive. The block
  lands in the feed the moment you tap: the whole block at **50% opacity**, a 3px bar across its top edge filled
  by the upload's own bytes — an `XMLHttpRequest`, because `fetch` cannot report them — and the file name over a
  live "Uploading 42% · 4 pages · 2 copies". The moment the server has the row, which is the moment the class can
  see it, the block goes to full opacity and the bar is gone in one frame, and the real card takes its place
  without the feed jumping: the block already sits in the bucket its card will land in.
- **A refusal does not cost you the upload.** The block goes, the sheet comes back with the file still in it, and
  the server's own sentence arrives in a toast.
- The block is held **outside `jobs`** on purpose: it is not a print yet, so take, pay, a run and the counts in
  the header never see it, and a state push mid-upload cannot mistake it for one. `?demo` fills the same bar on a
  clock, so the walkthrough shows the same thing without a server.

**Version.** 6.4.0; asset queries and the cache key move to `pl-v142`.

## What's new in 6.3.5

**One rhythm, and no wall of buttons.** Five sheets were stacking two full-width actions, and a footer stacked
three controls with 8px between them. Now:

- a **pair of actions is one row**: the primary takes the room, the way out keeps its own width (`.two` +
  `.narrow`). The xerox sheet, all three checkout steps, the card menu, the delete confirmation and the Pro joke
  each went from two slabs to one row.
- **14 above a footer, 10 between what is inside it**, and every action inside a sheet or a bar is **48 high** —
  a bar, the card menu and the checkout sheet stop looking like three different products.
- inside a sheet the children had no rhythm at all, which is why the amount field sat on the Pay button:
  `.sheetin > .amtrow` and `.sheetin > .two` are 14 apart now.
- `.prow` was defined **twice**, and the second one quietly changed the first one's gap. Merged. A test now
  fails if any of `.prow`, `.two`, `.bar`, `.mact`, `.amtrow` is defined more than once — a primitive that
  appears twice is a clash waiting to happen.
- `.pwho .av` was 54 and `.avbtn .av` 56 for the same circle; the profile page lost its 6px top padding; `.lbl`
  held its control 4px away instead of 6. Small, but they are the things that read as "not quite designed".

**Version.** 6.3.5; asset queries and the cache key move to `pl-v141`.

## What's new in 6.3.4

**A deploy that lands before its migration no longer breaks the profile page.** 6.3.3 added five columns to
`users`, and the pipeline deploys the worker without running `migrate-*.sql` — so between the deploy and the
migration, every profile save would have been a 500. The write now falls back to the columns that have always
existed, and the two features that need the new ones answer `503` with a sentence instead of a stack trace. The
monthly clocks simply do not start until the migration has run.

`npm test`: 174 tests, 174 pass — including one that drops those five columns and then saves a profile, reads the
state, and posts a picture, against the database a fresh deploy actually meets.

**Version.** 6.3.4; asset queries and the cache key move to `pl-v140`.

## What's new in 6.3.3

**No admin in the middle.** A batch change and a name change used to be a request an admin approved. Both are
yours to make, and the server keeps the clock: one of each a month. The first time you tell us either is not a
change — a typo at sign-up must not cost you the month — so only a move away from a value that was already
there is counted. `/api/profile/change` and `/api/admin/changes` are deleted; the `changes` table stays for the
history it already holds. `PUT /api/profile` answers `429` with `nameAt` / `batchAt`, and Profile shows the date
the field opens again.

**Profile pictures, changeable any time.** `POST /api/pfp` takes a 256px JPEG data URL (60 kB ceiling),
`GET /api/pfp/<id>` serves it back as bytes — open, because an `<img>` cannot send a token — and `/api/state`
carries only `{id: stamp}`, so sixty classmates cost a few hundred bytes, not a megabyte of base64. The avatar
in Profile is the button; the same `avEl()` draws the picture in the "seen by" list.

**The menus are frosted, not refracted.** Every pane in the glass engine built its own displacement map on a
canvas, and `#sheet` — the biggest surface in the app — rebuilt one every time it opened, mid-animation. That
is what lagged. The sheet, the toast, the run pin, the auth card and the cart bar left the engine and are one
`backdrop-filter: blur(18px) saturate(1.7)` in `glass.css`, composited on the GPU with nothing to rebuild. The
tab lens keeps the real optics: it is small, built once, and the bend is the point.

**"Delete for me" on a print.** Long press a card, and the menu has a way out of your own window. It is a
confirmation that says what it will not do — the print is not cancelled, everyone else keeps it, and if you owe
money on it you still owe it. `POST /api/hide` keeps the list on the user row, `/api/state` filters it, and
`on: false` undoes it, so a mis-tap is not permanent.

**The shell stays small.** Wallpapers were never in the service worker's list and nothing preloads them; the
picker's thumbnails are `loading="lazy"` and their rows are `content-visibility:auto`, so an off-screen row
costs no layout, no paint and no image. `/wall/*` gets a week of cache. `img-src` had to learn the API origin
or every avatar would have been blocked by the CSP.

**Version.** 6.3.3; asset queries and the cache key move to `pl-v139`.

## What's new in 6.3.2

**Nothing in this app is selectable any more.** A long press started Android's text selection wherever it
landed: the card menu opened with the whole sheet highlighted blue, and dragging the opacity slider selected
text instead of moving the thumb. `html{user-select:none}` — a field you type in is the only exception. A
long press now does nothing, or opens the card menu in the chat, which is the only place it ever meant
anything.

**The opacity slider is a line, not a range input.** 8px at rest — a line, not a hairline — and under a
finger it opens to 20px, its four divisions appear as dots, and it closes again on release. The puck is
semi-transparent glass with a hairline ring (real glass over the line when Liquid Glass is on). Geometry is
one custom property, `--p`, so a frame of dragging writes one number; the gestures are pointer events with
capture, so a drag that leaves the element still moves the thumb, and Arrow keys, Home and End work when it
has focus. It is a `role="slider"` with `aria-valuenow`, not a styled div.

**The dock sits on a line, not in a gap.** 6.3.1 gave the Android dock an 8px top margin, which was the wrong
reading of "a margin": what was wanted was a thin line where the chat stops. The margin is gone — measured
`gap: 0` between the feed's last pixel and the dock — and the dock's hairline is a touch firmer (16% ink) so
it still reads against a 75% dock.

**Version.** 6.3.2; asset queries and the cache key move to `pl-v138`.

## What's new in 6.3.1

**Light mode stopped washing the wallpaper out.** The chat page laid a fixed 55% of `--bg` over the photo, and
in light mode `--bg` is near-white — so every wallpaper arrived faded. That veil is gone. What replaces it is
an **opacity slider** in Appearance: 100% is the photo on its own, and it goes down to 25% for a calmer page
behind the chat. The value is `pl-wall-a`, applied as `--wall-a` before first paint like the theme, so a
reload never flashes the un-veiled photo.

The veil is `color-mix(in srgb, var(--bg) calc((1 - var(--wall-a)) * 100%), transparent)`, so it still uses
the page colour rather than a hardcoded white: in dark mode it darkens instead of washing out.

**Colour moved to Appearance.** The Android seed picker was the last look-setting stranded on Profile; the
whole Material palette is derived from it, so it belongs on the page about the look.

**The preview strip and the category chips are gone.** Five short rows did not need a jump bar, and the tiles
already show the photo. The wallpaper header now carries the one control the tiles cannot express.

**Android's dock is 75% opaque.** It was a solid slab of `--bg`, which is near-black in dark mode. It is now
`color-mix(in srgb, var(--bg) 75%, transparent)` with a 14px backdrop blur, and it sits 8px off the content
instead of butting against it.

**Version.** 6.3.1; asset queries and the cache key move to `pl-v137`.

## What's new in 6.3.0

**Thirty-one wallpapers instead of six.** Twenty-five new ones, all Pexels, free licence, each id kept in
`WALLS` so it can be traced back to its page. Five categories in the carousel — **Featured**, **Nature**,
**Night**, **Water**, **Abstract** — plus **Yours**. 900×1600 at JPEG 72 (~126 kB each) with a 216×384
thumbnail, so the picker is a couple of hundred kilobytes of thumbnails, not megabytes.

**The picker shows what it is changing.** A strip of the class chat sits on the wallpaper that is on right
now, with two bubbles and the name under it, so a tap has an answer on the same screen instead of only
after going back to the feed. A chip per category jumps to that section — thirty-one tiles is a long
scroll without them.

**Tiles are photographs, not backgrounds.** Each tile is an `<img loading="lazy">` with the app's own chat
bubbles drawn over it, so the wall of thumbnails looks like what it produces and a phone only decodes the
rows it can see.

**Three things found by measuring the page rather than looking at it:**

- `.apbody` is a column flex container, and a column flex container **shrinks its items** when the content
  is taller than the scroller: the preview strip and the chip row had both collapsed to nothing
  (`getBoundingClientRect().height` of 0 and 2). `flex:none` on the children.
- `scroll-snap-align:start` with `padding:16px` aligned the first tile to the *padding* box, so every
  carousel row sat 16 px to the left of the page's own margin and the selected ring was clipped at the
  edge. `scroll-padding-inline:16px` puts the snap point where the eye expects it.
- The delete × on a photo was a 24 px target. The dot stays 24 px; `::after{inset:-10px}` makes the target
  44.

**Version.** 6.3.0; asset queries and the cache key move to `pl-v136`.

## What's new in 6.2.4

**Appearance is a page of its own.** Profile had three cards stacked between "Colour" and the tour —
Liquid Glass, Dark mode, Wallpaper. They are one row now, **Appearance**, and the page behind it carries
all three.

- **Liquid Glass** — the same switch, on the page where the rest of the look lives.
- **Theme** — Light and Dark are explicit buttons instead of one control that flipped whatever was
  showing, with Dark grey / Pure black underneath. Those two are disabled while the theme is light,
  which is what they always meant.
- **Wallpaper** — a carousel per category: **Featured**, **Nature**, **Night**, **Yours**. Phone-shaped
  tiles, the ring and the tick on the one in use, scrolling edge to edge under a hidden scrollbar.

**Your own photos are a list now.** `pl-wall-own` held one data URL and the wallpaper was saved as
`"own"`; it holds `[{id, d}]` and the active one is `u:<id>`, so several photos can be kept, any one of
them deleted with the × on its tile, and deleting the one on the wall clears the wall instead of leaving
a gap. The old single photo is migrated where it is read — in `ownList()` and again in the first-paint
script, so a reload never flashes the plain page. Six is the cap: the shrink is 1200 px at JPEG .7 now
(~180 kB), which is what six of them cost in localStorage. They still never leave the phone.

**Version.** 6.2.4; asset queries and the cache key move to `pl-v135`.

## What's new in 6.2.3

**A run of only your own prints can pay the xerox.** The run page gated its "Pay for Xerox" button on
the *collect* total — what classmates owe you — so a run made of nothing but your own prints collected
Rs 0 from anybody and disabled the button on the one bill you actually had to pay. It is gated on
`billed()` now: the machine's bill for the whole run, your own copies at their full value. The collect
side is untouched — your own copies are still nothing anyone owes you, and the line above the button
still says so ("Xerox bill Rs 210 · Rs 60 of it is your own copies, paid at the counter").

**PrintLoop Pro: a subscription that charges nothing.** Hold the version number at the bottom of
Profile for half a second and a paywall opens — Rs 99 a month, a feature list that admits the wallpapers
were always free, and a Pay button. Paying it sets a PRO badge beside the version and drops confetti.
That is the whole of what you bought. It is a joke and it says so in the sheet: no card field, no UPI
link, no API call, nothing written anywhere but `localStorage`. The money rule still holds — money never
touches the server, so a fake payment must not look like it does.

**Version.** 6.2.3; asset queries and the cache key move to `pl-v134`.

## What's new in 6.2.2

**Wallpapers.** Profile → **Wallpaper** puts a photo behind the class chat: six presets, or **+** for a
photo of your own. The photo sits under a veil of the page colour, so cards and text stay readable in light
and dark, and the top bar, dock and tab bar go see-through over it (the glass look keeps its own style).

- **Presets** are Pexels photos (free licence), shrunk to 810×1440 and kept in `pages/wall/` with a small
  thumbnail each. Their Pexels ids are in `WALLS` in `app.js`: peaks 1323550, dusk 12480074,
  leaves 1546027, surf 3301326, aurora 7135116, night 11026690.
- **Your own photo** is shrunk to 1440px on the phone and kept in `localStorage`. It is never uploaded, so
  for now it stays on that one device.
- It is applied in the head script, like the theme, so a reload never flashes the plain page first.

**Every tool tested, and the broken ones fixed.** All 24 tools were run in a browser on real files, including
PDFs whose pages carry a `/Rotate` (what most phone scans are), and each output was opened and looked at.

- **Split PDF and PDF → JPG never worked.** Both called `.file()` on the JSZip class instead of a new
  zip, so they always failed with "zip.file is not a function". They now make a zip and fill it.
- **Rotated pages got their marks in the wrong place.** Page numbers, Add text, the watermark and
  Black out drew on the raw page, so on a turned page the number ran up the side and the black box
  missed what you dragged it over. They now draw where the reader sees the page (`view()` in
  `tools.js`). Fit on sheet also lost the turn and laid scans sideways; it now turns each page back.
- **Smaller things.** "1 sheets" reads "1 sheet", a split's last single page is `-5.pdf` rather than
  `-5_5.pdf`, and a typed ₹ becomes "Rs" instead of a "?" (the built-in PDF font has no ₹).

**Version.** 6.2.2; asset queries and the cache key move to `pl-v133`.

Older releases: [CHANGELOG.md](CHANGELOG.md).

## What's new in 6.2.1

**6.2.0 is reverted.** The spherical-cap tab lens, the `.navshine` layer fix and the velocity stretch
are out of `main` again — `pages/glass.js`, `glass.css`, `app.js`, `index.html` and
`test/glass.test.mjs` are back to their 6.1.5 state, and the tab bar's optics are back on `.navpill`.

The version and the cache key still move **forward** (`6.2.1`, `pl-v132`) rather than back to
`pl-v130`: a cache key that walks backwards hands phones the copy of `glass.js` they cached days ago,
which is how a revert turns into a stale-asset bug. Nothing else changed.

The work itself is not lost — it is commit `5aad50b` on `main`, and `git revert` of this one brings it
back.

**Version.** 6.2.1; asset queries and the cache key move to `pl-v132`.

## What's new in 6.2.0

**The tab lens is a lens.** It has always been a bevelled slab: a flat face with a curved lip, so it
bent its rim and left its middle alone. It is now a spherical cap — for a normalized radius
$$u = \rho/R$$ the surface normal is the exact normal of a sphere, $$\tan\theta = u/\sqrt{c^2-u^2}$$, and
Snell's law on that tilt gives the sample offset, which is the magnification. In the small-angle limit
$$m = 1/(1 - (n-1)/n \cdot t/R_c)$$: about **1.25x at the middle and 1.28x at the rim** on the 50 px
puck, so the face magnifies instead of just the edge. No curve was picked to look right; the geometry
is a sphere and the offset is what it produces.

**And the puck has never actually refracted anything.** `backdrop-filter` makes an element a backdrop
root, and Chromium will not run a backdrop-filter on a descendant of one. The puck lives inside
`.navpill`, which had the filter, so for every release since 5.10 the selection puck has been a tint
and a rim with no bend under it at all. Measured on a stripe target: 24 px period inside the puck and
24 px outside with the filter on the pill; 30 px inside with the filter moved onto an empty child,
`.navshine`, which is where it lives now. The pill keeps its layout, its tint and its shadow, and the
puck finally gets a real page to bend — 1.25x, which is exactly what the cap asks for.

**It stretches as it travels.** The spring in `app.js` already wrote the puck's position every frame;
it now writes a `transform` on the same frame: longer the faster it moves, thinner as it goes, round
again when it settles, capped at 1.16. `transform` rather than `scale`, because `scale` belongs to the
drag swell in CSS and a per-frame write to a transitioned property would start a 400 ms tween on every
frame. The layout box never changes, so the displacement map stays valid and the optics stretch with it.

**Material.** No frost on the lens face — frost is the one thing a lens must not have; clarity comes
from saturation instead. A crisp white arc on top and a softer one underneath, 9% accent so the page
arrives magnified rather than veiled, and the puck is 6 px taller than the bar so it sits *over* it.
The tab bar's veil drops from 30% to 22% white: the lens needs something to bend.

`test/glass.test.mjs` checks the optics as physics — flat surface bends nothing, a higher index bends
more, the cap's slope is the sphere's normal, the middle magnifies, blue bends further than red, and a
tighter curvature radius magnifies more.

**Version.** 6.2.0; asset queries and the cache key move to `pl-v131`.

## What's new in 6.1.5

**A printed print leaves the class chat.** Once a print is taken *and* printed, it belongs to the
people it concerns — its owner, the runner carrying it, and everyone who asked for a copy. Nobody
else can act on it any more, so nobody else keeps it: it drops out of their feed, out of their
Completed and Stale folds, and out of the state the server sends their phone.

The rule is one function in `core.js` (`visible`) applied twice: the state route withholds the row
(`PARTY` in `src/worker.js`, matched on the `wants` JSON), and the feed filters the copy already on
the phone, so a saved state from before the print was taken cannot leave a settled print behind.

Open and taken prints stay in the class chat for everyone — anybody can still take them. Paid prints
were already withheld this way; printed ones were not, which is why the whole class kept a dead print
on screen that none of them could do anything with.

**Version.** 6.1.5; asset queries and the cache key move to `pl-v130`.

Older releases: [CHANGELOG.md](CHANGELOG.md).

## What's new in 6.1.4

**One "Stale" fold instead of Overdue and Archive.** A print that is neither fresh nor paid — past the
12h stale mark, or a week old and still open — now folds into a single **Stale** pile, oldest
deadline first. Your own stale prints go in with everyone else's; they used to sit on top of the
feed, which meant a dead print from last week pushed a live one down the screen.

**The walkthrough asks for real work.** A step now advances on an outcome, not on a tap: post a
print, announce a run, carry a classmate's print, then visit Shop, Tools, Share and To-Do. Each of
those steps shows what to do, keeps Next dead ("Waiting…") until the app says it happened, and wakes
up on its own. Skip is always there, so nobody is trapped.

To make "post a print" possible on a phone with no file on it, demo mode grows a **Use a practice
file** button in the Add-a-print sheet. It exists only under `?demo`.

**Version.** 6.1.4; asset queries and the cache key move to `pl-v129`.

## What's new in 6.1.3

**The onboarding is rebuilt around the real app.** The story is five short screens — what the shop
queue costs a class, what pooling it fixes, a door into the real thing, and sign-up — and the
hands-on part is no longer a spotlight drawn over a live session. "Start the walkthrough" opens the
app in demo mode (`?demo&coach`), where `coach.js` points a hand at the actual buttons and waits for
the actual taps: eleven steps, a ring around the real control, a card that says what it does.

Nothing the walkthrough touches is saved or sent — demo.js swaps the backend for data held in
memory — so a first-time user can press anything without posting a print to their class.

The story prices nothing itself: it reads `sheets()` and `rate()` from `core.js`, so the number on
screen can never differ from what the shop charges. The phone never shows a pairing code either —
the shop PC does, and the phone scans or types it, which is the way round it actually works.

**Profile → The tour → Retake** reruns the story, which is where the walkthrough starts.

**Version.** 6.1.3; asset queries and the cache key move to `pl-v128`.

## What's new in 6.1.2

**The guided tour was "1 of 1" because it resolved its anchors once, on whatever page you opened it
from.** Replay lives on Profile, and on Profile `#feed`, the dock and the avatar are all
`display:none` — so four of the five steps were dropped at open and the tour ran as a single
callout pointing at the Shop tab, the only anchor left on screen.

Each step now says which page it lives on. The tour walks there through the real tab bar, waits for
the anchor instead of discarding it, and places the callout again once the 260ms page slide has
landed. It also returns you to the page you started from when it closes.

**Version.** 6.1.2; asset queries and the cache key move to `pl-v127`.

## What's new in 6.1.1

**Skip meant "jump to the last screen", and the last screen was the trap.** Skip ran
`show(last)` — it did not finish the tour — so the hand-off screen became the saved position.
`pl_ob_at` was written on every screen including that one, and `maybe()` reopens the tour whenever
`pl_ob_done` is unset. A phone that skipped, or that was closed on the hand-off screen, therefore
reopened the story on that one screen — a headline, a paragraph and a single button — on every
single load, and never got back to the sign-in screen behind it.

Skip finishes the tour now, the hand-off screen is never persisted as a resume point, and a stored
position equal to it is ignored on read, so a phone already stuck there starts the story from the
top. Retaking the tour from Profile also starts at the top instead of resuming.

**Version.** 6.1.1; asset queries and the cache key move to `pl-v126`.

## What's new in 6.1.0

**Onboarding is a story, then a hand on the shoulder.** It was eight screens of mock-ups teaching a product that did
not look like the product. Two halves now:

- **The story, before sign-in — three screens.** *One xerox. Thirty of you* (the queue and the group chat that never
  answers, drawn as the chat it is), *So we pooled it* (post → carried → paid, straight to the person; PrintLoop never
  touches the money), *Your turn* (the real sign-in button).
- **The guided hand, after sign-in — five callouts on the real app.** The feed, Add a print, Run, Shop and your avatar,
  each spotlighted where it actually sits. The scrim is `pointer-events:none`, so the app stays tappable while it
  explains; a step whose anchor is missing is skipped, so a re-skin cannot strand anyone. It runs once after the first
  boot, and Profile → The tour → **Replay** brings it back.

The copy is what the buttons do — including the shop PC: *its PC shows a six-digit code, your phone types it or scans
the QR*.

**And the audit fixes main was missing.** #88 landed on pl-v117 and never merged; all of it is in: an edit can no
longer price a PDF below the pages it holds, live socket events for an Only-me print reach only its owner and runner,
one live socket at a time, a push device that cannot seal counts as a failure, the boot screen stops hard-coding the
body colour (the Material tint and AMOLED black now reach the page), the run pin's shadow is no longer clipped flat,
and the glass Add-a-print pill keeps the accent at 84% instead of a washed-out 56%.

**Version.** 6.1.0 everywhere, cache key `pl-v125`.

## What's new in 6.0.1

**Paper size, without a new row.** A print can be A4 (the default) or A3. The control is a chip on the page-count
line inside the file box — `4 pages · A4 ▾` — that opens the app's own two-item menu *over* the sheet, so the add
sheet keeps the height it had and Send does not move. A native `<select>` would have handed the list to the OS and
broken the look, which is why it is drawn here.

**A3 is a price, not a label.** An A3 sheet is two A4 sheets of paper, so it is billed at twice the sheet rate — in
`core.js` `rate()`, which the worker imports, so the Rs 200 cap, the frozen copy price (`pp`) and every bill agree
by construction. The cap SQL repeats the rule (`CASE size WHEN 'A3' THEN 2 ELSE 1 END`) because it prices rows in
the database. The column is added lazily (`sizeCol`) the way `vis` and `edited` are, so an un-migrated database
keeps working and a job posted as A3 creates it on the way in; `migrate-v6.1.sql` is there for a database you would
rather migrate on purpose. The card says `B&W · 2-sided · A3 · 2 copies` in the spec line it already had.

**Version.** 6.0.1 everywhere, cache key `pl-v124`.

## What's new in 6.0.0

**The tab lens is a ball on a spring.** It used to be moved by a CSS transition on `translate` — one fixed curve
that restarted from wherever the pill happened to be, and that took the same time and the same speed for a one-tab
hop and a four-tab jump. That is why switching pages read as a cut. `app.js` now integrates position and velocity
every frame:

- a new target gives the pill an instantaneous shove proportional to the distance left (`d × 6`, clamped to
  2000 px/s), so a near tab is a nudge and four tabs is a throw;
- velocity is **never** reset, so a second tap mid-flight only changes the target and the pill curves into it
  carrying its momentum;
- a finger that takes over hands the ball its own velocity, so a flick glides on and a slow drag settles where it
  was let go — the drag no longer restarts from zero;
- the bar is a wall: a throw at either end settles against the edge instead of hanging the pill outside the rounded
  corner, which is what clipping looked like.

Constants measured, not guessed: one tab 512 ms with a 2.1 px settle, four tabs 229 ms into the wall, a mid-flight
reversal stays inside the bar. Reduced motion snaps.

**Audit: four defects, all visual.** `cost()` short-circuited a shop order to its cart price, so a cart you were
carrying yourself still showed **To collect Rs 20** on the same screen whose card said "nothing to collect" — it is
now 0 when the owner is the runner, with the value kept on the bill. The run hero said **"0 pages"** for a shop-only
run and now says "shop only", and shows the xerox bill when it is larger than what is collectable. A shop order's
card printed `cost()`, so your own cart read **"Rs 0"**; it prints the cart's value. And `manifest.theme_color` was
brand blue against a dark `background_color`, so the PWA splash and status bar disagreed — it now matches the splash
(`tint()` still sets the live one from the page).

**Version.** 6.0.0 everywhere, cache key `pl-v123`.

## What's new in 5.31.0

**Paying is one button, and the phone draws the chooser.** The checkout and the xerox sheet used to open their own
grid of four UPI apps, with their own Just once / Always toggle and a remembered app in localStorage. That is a worse
copy of a system dialog, and a list that goes stale the moment a student installs something else. Both now link to
the standard `upi://pay` intent, so Android answers with its own sheet — the apps that are actually installed, and
its own "just once / always" question. The named schemes (`gpay://`, `phonepe://`, `paytmmp://`), the app grid, the
toggle and the `pl-upi-app` key are gone. iOS gets the same single link; its apps register `upi://` too.

**The amount is on the payment, not behind a link.** "Fix wrong pricing?" was the only way to correct a bill, which
is the wrong place to hide the one control that has to be visible when a bill is wrong. The field now sits on both
payments, prefilled with the bill, and the note repeats the original price when it has been changed. A UPI intent
carries a fixed `am`, so whether the app lets it be edited afterwards is the app's business — this is the place the
app can offer it.

**Version.** 5.31.0 everywhere, cache key `pl-v122`.

## What's new in 5.30.0

**The glass is constant. Nothing switches it off.** Three releases in a row each stripped the backdrop filter to
save frames, and each one read as a render glitch rather than as a cheaper glass:

- 5.25 took it off any pane with a running transition (`.pl-anim`);
- 5.28 took it off every pane while a scroller moved (`.lg-scroll`);
- 5.11 took it off a sheet while a finger dragged it (`.pl-drag`).

All three are gone, along with the class toggling in `ui.js` and the deferred paint that made a sheet arrive without
its bend and gain it a beat later. A pane is glass on its first frame and stays glass through every state. The
cheap-phone tier is a smaller filter (one dispersion pass, 1.5× maps), never a filter that turns itself off — and it
now starts at 2 GB or Save-Data, so a 4 GB phone gets the same glass as a desktop.

**A pane that has just appeared gets its glass on that frame.** The ResizeObserver's box is trusted only when it has
one: a dialog that was closed when it was last observed reports 0×0, and a scan landing before the observer caught up
would skip the pane for a frame. A fresh pane now paints on the frame it appears instead of after the 90 ms scan
debounce.

**A tap slides the lens instead of dropping it.** From #90, by someonevro: pointerdown snapped the lens to the
fingertip, so a tap was a jump. It now springs to the tapped tab's own slot while it swells, and only a thumb that
travels more than 6 px takes it over 1:1. Their patch set the transition inline on pointerdown; that is dropped here —
`.ind` already carries the spring, and the drag switches it off the moment the thumb moves, so there is one curve in
one place.

**Version.** 5.30.0 everywhere, cache key `pl-v121`.

## What's new in 5.29.0

**The glass stays on while the page moves.** 5.28 switched every pane's backdrop filter off while a scroller was
moving, to save frames on cheap phones. It was a bad trade: the dock went flat under the thumb and popped back the
instant the finger stopped, which reads as a render glitch rather than as glass. The scroll tier is gone. What
remains is a cheaper filter on a phone that needs one (`lite`: one dispersion pass, smaller maps, the four header
buttons left as tinted discs) — not a filter that switches itself off mid-gesture.

**Pops decelerate instead of bouncing.** `--pop` was `cubic-bezier(.22,1.12,.32,1)`, a curve with a ~2% overshoot
on top of keyframes that already carried one. An overlay now arrives on `cubic-bezier(.2,.8,.2,1)` — the app's own
ease-out — and stops where it lands. The cart bar stopped springing in for the same reason. Press feedback keeps its
spring: a button that gives under a finger should feel like one.

**Your own print shows up on the bill.** Carrying your own print used to come back from `bill()` as an empty list
with a total of 0, which read as "this print costs nothing" on the one screen meant to say what the machine will
ask for — and `Pay the xerox` summed `cost()`, which is what classmates owe you, so a run of only your own prints
came to zero and the sheet refused to open. Now `bill()` returns the runner's lines with their real amounts and
`total: 0, xerox: true`: the value is on the bill, nothing is charged in the app, and the run's xerox sheet bills
`billed()` — the machine's number — itemised per job. Checkout no longer opens on a job you carry, because there is
nobody to pay in the app and no Received button to press when you are the runner yourself.

**Version.** 5.29.0 everywhere, cache key `pl-v119`.

## What's new in 5.28.0

**The tab lens stopped bouncing.** Two things made it stutter. A page switch marked the tab at the *end* of
`setPage()`, after every `await import()` — so a first visit to Shop or Tools held the lens still for a whole module
download, and two quick taps could each finish and fly it to different tabs, the stale one winning. `setPage()` now
has a sequence number, the newest tap owns the page, and every `await` is followed by a check that it is still the
newest. The tab marks itself on the first line, so the lens moves with the tap instead of after the download.

**And it keeps its optics while it flies.** someonevro's drag state swapped `transition` per state, which left the
release with no transition to start from — the jitter. One transition list now lives on `.ind`, the drag switches it
off inline, and a release restores it, so the flight always starts from where the thumb let go. The lens also stopped
losing its fringe: it is the smallest pane in the app (~70×50), so the three-pass filter that is too dear for a sheet
costs almost nothing on it. It now has its own map — a wider lip, a harder bend, a louder fringe (`--pl-f` from a
`lens` variant, built by `glass.js`) — and it keeps it while dragging and while flying.

**Cheap Android gets a cheaper engine, not a broken one.** Three tiers of cost, each measured rather than guessed:

- **While a scroller moves**, every pane would re-filter a new backdrop every frame. `.lg-scroll` pauses the bend for
  160 ms after the last scroll event and leaves the fill exactly where it was, so nothing flashes — the single
  biggest win for a feed scrolling under a fixed dock.
- **A lite phone** (`Save-Data`, ≤ 4 GB, or a ≤ 4-core mobile) gets one dispersion pass instead of three, maps capped
  at 1.5× instead of 2×, the four header icon buttons left as flat tinted discs, a lens that keeps its saturation but
  not the three-pass bend, and a cheaper shadow. Everything still reads as glass.
- **While any pane moves** it drops the filter entirely — now with `!important`, because `.navpill` and the Run pill
  are written at a higher specificity than that rule and were quietly ignoring it.

**Version.** 5.28.0 everywhere, cache key `pl-v118`.

## What's new in 5.27.0

**The dock glass is clearer, and the lens keeps up with the thumb.** From #86, by someonevro: the tab bar and the
Run pill drop to a thinner veil with more light bent through them and a stronger edge, browsers without the
displacement engine get a real 16px frosted blur instead of a flat tint, and the tab lens no longer trails the
finger — it eased toward it on a `.09s` transition, re-ran the displacement filter every frame and re-measured the
bar on every move. It now moves 1:1, measures the bar once on pointerdown, and carries the glass look on its swell,
rim and shadow alone.

**The tour can be retaken.** Profile → The tour → Retake runs all eight screens again on a device that has already
finished them, and closes back into the app instead of into a sign-in screen. It is the one place the whole product
is explained in a single pass, so it should not be a once-in-a-lifetime event.

**Everything in 5.25 and 5.26 lands with it.** The pop that lands once and the map that is never built mid-motion
(#84), and the first-run tour that prices itself from `core.js` (#85), on one branch: #86 measured the dock rect on
every pointer move, which is the same per-frame work 5.25 took out of the overlays.

**Version.** 5.27.0 everywhere, cache key `pl-v117`.

## What's new in 5.26.0

**A tour, before the sign-in screen.** Eight screens, and each one asks for a real gesture before Next starts
bobbing: post a file, tap +, slide to take a run, type the pairing code, walk the dock, pay the runner. It runs once
per device and hands straight back to the sign-in screen; `?onboarding` runs it again, signed in or not, and a tour
left half-finished resumes where it stopped. Lazily imported, so a phone that has already signed in never downloads
it, and a failed import falls through to sign-in instead of blocking it.

**It is not a mock-up.** The money on screen is priced by `core.js` — `unit()`, `sheets()`, `rate()` and `ITEMS` — so
the tour can never quote a price the shop does not charge, and the same edit that changes a rate changes the tour.
The file tiles are `ui.js`'s own drawings, the colours are `app.css`'s tokens, and it follows `data-theme="dark"`,
`.amoled` and `.md` because it reads the same variables as everything else. The first draft of this file carried its
own palette, emoji for icons and a hardcoded Rs 8; all three are gone, and an audit test fails if they come back.

**A real modal, not an overlay.** `role="dialog"` with `aria-modal`, the page behind goes `inert` and stops
scrolling, focus is trapped and handed back on the way out, Esc leaves, every step is announced through an
`aria-live` heading, and every gesture has a keyboard equivalent — arrow keys move between steps, and the
slide-to-take handle is a button, so Enter takes the run without a drag.

**Namespaced, so app.css cannot leak in.** `.card` in `app.css` is a feed card: `flex-direction:column`,
`min-width:250px`. The tour's first pass reused that name and the price step rendered as a column with the icon above
the title. Every tour class that could collide — card, pill, row, ib, top, code, dock — is now `ob-*`, and the tour
paints the same at 320px as at 430px.

**Version.** 5.26.0 everywhere, cache key `pl-v116`.

## What's new in 5.25.0

**The glass moved like it weighed nothing.** Every pop overshot twice — once in the curve
(`cubic-bezier(.22,1.18,.36,1)`) and three more times in the keyframes (104% → 98.8% → 100.6% → 100% over 560 ms),
which reads as a wobble, not a landing. A pop is now two keyframes and one curve: the surface travels, decelerates
once and stops. `translate` and `scale` instead of `transform`, so the toast's `translateX(-50%)` and the desktop
sheet's centring are never clobbered, and every animated property is compositor-only. The toast and the run pin each
had two mechanisms driving the same property — a transition *and* an animation — and now each has one.

**Nothing re-filters a moving backdrop.** A pane carried its three-pass displacement filter while it slid in, so the
browser re-filtered it every frame. That is the biggest single reason the overlays stuttered. `.pl-anim` now takes
the filter off for the duration of any animation or transition on a pane and puts it back when the surface lands.
The fill and the rim never change, so nothing clears when the motion stops: only the lip starts to bend.

**No build mid-motion.** `build()` ran a canvas loop plus two PNG encodes over the whole element, synchronously,
90 ms into the open animation, and a surface whose height animated (the run pin rides a grid row open) rebuilt on
every frame. The flat middle of the rect is now skipped before the SDF — with both axis terms negative the SDF is
`max(qx,qy) - r`, so a max and two compares replace a hypot on the nine pixels in ten that make up a sheet, and the
map is pre-filled neutral with one `Uint32Array.fill` — and a pane that is still moving gets no map until it lands.
A size already in the cache costs nothing, so the second open of a sheet is glass from the first frame.

**Less frost.** Sheets 0.86 → 0.70, cards and a sheet's body 0.62 → 0.54, the veil over an engine pane 0.16 → 0.13,
full-page panels 88% → 74% of the page colour, and the sheet's backdrop lost its 2px blur — a full-screen blur that
fades in re-samples the whole viewport on every frame. Dark mode follows.

**Version.** 5.25.0 everywhere, cache key `pl-v115`.

## What's new in 5.24.0

**The first open has a face now.** A cold start on a 50 kB/s link showed an empty black feed for seconds. `index.html`
carries a boot screen — mark, name, progress bar, a rotating tip — in its own inline style, so it paints on the first
packet instead of waiting for `app.css`. The stylesheet is no longer render-blocking (`media="print"` + `plCssReady`),
and the shell is revealed only when the sheet has applied *and* there is something to look at. A sheet that never
fires `onload` cannot trap anyone: a 1.6 s floor reveals anyway, and after 12 s the tip admits the connection is slow
instead of spinning.

**The saved copy races the network.** The last `/api/state` lives in Cache Storage. `boot()` starts the request and
the cache read together and paints whichever lands first, so a slow cache never delays a fast network and a slow
network never hides a feed this phone already had. While a saved copy is on screen a strip under the header says
`Saved copy · updating`, and it clears when the real answer lands. If the request fails — or `/api/config` cannot be
reached at all — the saved feed stays, with a toast instead of a retry screen. A copy older than a day is not used,
and logging out drops it.

**No saved copy means a skeleton.** A first open, or a new phone, gets five skeleton cards drawn before the first
round trip, so the boot screen is never what a signed-in open waits on.

**The shell downloads first, the rest after.** `sw.js` precached all 25 files at install, so ~600 kB of Share,
To-Do, Tools and the QR scanner competed with the shell on the same slow link. Install now takes the 13 files the
first paint needs and warms the rest in `activate`, after the app is interactive. Nothing left the shell, so offline
still works everywhere — it just stops paying for itself up front.

**The splash is the boot screen.** Chrome generates its own splash from `background_color` + icon, and a web app
cannot switch it off. `background_color` is now the dark app background, so the splash and the boot screen are one
continuous surface instead of a flash of white.

**Version.** 5.24.0 everywhere, cache key `pl-v115`.

## What's new in 5.23.0

**A print keeps the price it was posted at.** 5.22.0 changed the price list under jobs that were already live: a
print taken before the deploy and paid after it mixed two lists, and the settled total was the sum of both. Every
job now carries `pp`, the price of one copy, frozen in `createJob` and re-frozen on an edit. `bill()`, `billed()`
and the worker's cap SQL all read it — `COALESCE(t.pp, sheets × rate)` for rows from before the column, so old
prints price exactly as they did.

**The column adds itself.** The worker deploys on merge and the SQL is run by hand, so `ensurePp()` adds
`jobs.pp` on the first API request of an isolate and remembers it. `migrate-v5.23.sql` is there for a database you
would rather prepare ahead of the deploy; a missing column no longer breaks a post or a take in between.

**Small fixes.** The xerox sheet refuses a zero bill instead of building an `am=0.00` link — the button was
already disabled for it, and now the sheet says so too. The demo's stale Rs 11 order is Rs 10.

**Version.** 5.23.0 everywhere, cache key `pl-v113`.

## What's new in 5.22.1

**The chat opens at the top again.** 5.20.1 pinned the feed to its bottom on open and re-pinned it while data,
the dock and fonts settled. That pin is out: `feedStick`, `feedBottom`, the `ResizeObserver` on `#feed`, the
re-pin in `syncFeed()` and the one in `setPage()` are gone, so the feed behaves as it did before 5.20.1.

**Version.** 5.22.1 everywhere, cache key `pl-v112`.

## What's new in 5.22.0

**The runner fee is gone.** Carrying a print earned Rs 3 on every job. It earns nothing now: `bill()` has no
fee line, `billed()` and `cost()` are the same number for a carried print, and the worker's cap SQL no longer
adds it. A runner collects exactly what the xerox charges.

**Prices are per sheet, and there are four of them.** B&W one side Rs 3, B&W two side Rs 5, colour one side
Rs 6, colour two side Rs 12. A two-side job puts two pages on one sheet, so 10 pages two-side B&W is 5 sheets
and Rs 25 — `sheets()` is `ceil(pages / 2)` and every copy of the job costs what the print costs. The cap SQL
in `src/worker.js` prices a row the same way (`(pages+1)/2` is integer ceil in SQLite), so the app and the
server still agree at the Rs 200 edge.

**The amount is editable where the money leaves, not in a settings page.** Checkout and Pay for Xerox both
open a payment sheet; a quiet "Fix wrong pricing?" link at the bottom opens a prefilled amount field, and the
UPI note carries the correction: `PrintLoop xerox run · Rs 25 of Rs 30`, so the receiver's app shows both
numbers before they accept. Pay for Xerox is a sheet now, not a bare link, and shares the same app chooser,
the same Just once / Always key and the same editor.

**Version.** 5.22.0 everywhere, cache key `pl-v111`.

## What's new in 5.21.0

**The dock is a place you drag through, not five buttons you hit.** Touching the tab bar swells the selection
lens (about 1.3x, clear glass, stronger rim and shadow), and it follows the finger across all five tabs with
the tab under it highlighted. Lifting navigates there; releasing on the current tab, or cancelling, snaps back.
A plain tap still works.

The lens now moves with `translate`/`scale` driven by `--x`, set in `markNav()` and by the drag, which replaces
the per-page transform rules. Refraction shows only with Liquid Glass on; without it the lens is a
blur-and-brightness glass.

**Version.** 5.21.0 everywhere, cache key `pl-v111`.

## What's new in 5.20.1

**The chat opens at its bottom.** Opening PrintLoop showed the top of the feed. It now scrolls to its bottom
on open and stays pinned while data, the dock and the fonts settle: a `ResizeObserver` on `#feed` re-pins after
every `syncFeed()`, and the pin is applied again when Chat comes back from another tab. It lets go the first
time the person scrolls — touch, wheel or keys.

**Version.** 5.20.1 everywhere, cache key `pl-v109`.

## What's new in 5.20.0

The checkout asked you to pay, but not on your terms. Two fixes, both in `pages/app.js`.

**The UPI app is a choice you keep.** Android's own chooser cannot remember anything for a link that leaves
the page, so the sheet carries the list itself now: GPay, PhonePe, Paytm, or the generic intent. **Always**
stores the app you tapped under `pl-upi-app` and the next checkout is one button — **Change app** opens the
list again, **Just once** clears the key. The xerox button reads the same key, so one run stays one app.

**The amount is prefilled, not fixed.** `am` was the bill total and nothing else. The field now starts at the
bill and takes any amount, which is what you need when the runner quoted something else: the deep link, the
"To pay" line, the cash button and the confirmation all follow the field. What the server records does not —
`paid` still posts `{ mode }` alone and the worker computes the amount, so an edited figure cannot move a
tally. The bill is the truth; the field is what you hand over.

**Version.** 5.20.0 everywhere, cache key `pl-v108`.

## What's new in 5.19.0

An audit pass over the whole repo. Six defects, one of them a privacy leak.

**Two modules were missing from the app shell.** `share.js` and `jsqr.js` are loaded on demand, and the guard
only checked *static* imports — so the Share page and the QR scanner have not worked offline for four
releases. Both are in `S` now, and the test scans on-demand imports across every page module too.

**Editing a private print rang the whole class.** `editJob` pinged the group on every edit; `vis='self'` skips
that on a post but not on an edit, so correcting a private print sent a notification with its file name. It
skips it now, on both.

**The leaderboard counted private prints.** "Nobody else sees it" was true of the file and the feed but not of
the tally. The query leaves them out now: not the file, not the amount, not the count.

**One bad file in the precache emptied the whole shell.** `cache.addAll()` rejects as a unit, and the rejection
was swallowed — so a single 404 left *nothing* cached and the app blank offline. Each file is added on its own
now, and a missing one costs that file and nothing else.

**The file box claimed `role="button"` around two real buttons**, which that role cannot contain. The role is
gone; it keeps `tabindex` and its label, and Enter and Space still work. The rename pencil was a 26px tap
target and is 32px now.

**A share nobody opened sat in the cache for ever.** Entries carry a timestamp and are pruned on activation
after a day.

**Version.** 5.19.0 everywhere, cache key `pl-v107`.

## What's new in 5.18.2

**The share target needs Chrome, and now the app says so.** On Android a `share_target` is compiled into the
**WebAPK** that a browser mints at install time, as intent filters in its `AndroidManifest.xml`. Only browsers
with a trusted minting server make one — Chrome uses Google's, Samsung Internet uses Samsung's on Samsung
hardware. **Brave, Edge and Opera install a browser-badged shortcut instead, and a shortcut never appears in
the share sheet.** That is Brave's long-standing WebAPK gap, not anything this app can work around.

So `?diag` names the browser and answers the question directly: `Share target: no — Brave installs a shortcut,
and only a WebAPK reaches the share sheet. Install from Chrome.` Everything else in the report was already
green on a Brave install — manifest 200, `application/manifest+json`, `share_target present`, POST,
`/share`, `multipart/form-data`, 11 accepted types, service worker controlling — which is exactly why the
report needed to name the browser rather than leave it at "Chrome/158".

**Version.** 5.18.2 everywhere, cache key `pl-v106`.

## What's new in 5.18.1

**A share target is invisible when it is wrong**, which is the worst kind of bug: Chrome lists nothing and
says nothing. Open the app with `?diag` and it reports what this phone can actually see — the manifest URL and
the status it was fetched with, its content-type, whether `share_target` is in it, its method and action and
how many file types it accepts, whether the page is running as the installed app, and whether the service
worker controls it. Nothing there is secret, and a screenshot of it settles the question.

**The manifest is served as a manifest.** `pages/_headers` sets `Content-Type: application/manifest+json` on
`/manifest.webmanifest`. A manifest served as `text/plain` is not read at all, and the share target lives in
it — so this is one header that decides the whole feature rather than something to leave to the host's guess.

**Version.** 5.18.1 everywhere, cache key `pl-v105`.

## What's new in 5.18.0

**The menu's file tile is a square again.** `.mhead>div{flex:1}` matched *every* child div of the header —
including the icon — so the icon flexed to fill the row and the name lost the space. The text side is
`.mhead>.grow` now and the icon is `flex:none`: a 38px square, and the name gets the width.

**The file box has three unambiguous targets.** It is no longer a `<label>`, which is what made one tap
arguable between the picker and the buttons inside it. The eye previews, the pencil renames, and everything
else is a `data-act="pick"` box that opens the file input. Enter and Space work on it too.

**Share to PrintLoop (Android).** The manifest declares a `share_target` with `method: POST`, and the service
worker is its action: it parks the shared file in a `pl-share` cache and sends the page to `/?shared=<key>`,
where boot picks it up, starts a draft with it and opens the Add a print sheet. Share a PDF, image, Word,
Excel, slides or text file from any app and PrintLoop appears in the share sheet — once it is installed to the
home screen, which is the requirement the platform puts on it.

**iOS cannot do this.** Safari does not implement `share_target`; there is no manifest key, no worker hook and
no extension-free path to appear in the iOS share sheet. The branch simply never runs there.

**Version.** 5.18.0 everywhere, cache key `pl-v104`.

## What's new in 5.17.0

**Send again.** Once the shop PC is paired the run bar's left half becomes the transfer's status and the right
half sends it again — from nothing. The live socket closes, the claimed code and the file list go, the run is
re-read (a print taken since the last send has to be in the next one) and the pairing starts over. Pay for
Xerox moves to its own row while a transfer is live, so it never disappears.

**A week is the line for a print nobody is acting on.** The feed already folded paid prints and prints 12h
past due; anything still open after a week now folds into **Archive**, whoever owns it, instead of pushing a
live print down the screen.

**A nudge on entering the chat.** A print that is printed and unpaid, or money to collect, is a thing someone
else is waiting on and this person has forgotten. Entering the chat says it once — `Rs 21 to pay for 2 prints ·
Rs 30 to collect` — and says nothing when there is nothing. Once per entry, not per render: a nudge that
repeats is a nudge that gets ignored.

**The sheet, tightened.** The eye sits at the far right of the file box and is the only part of it that
previews; everywhere else is still the label, so a tap opens the picker to change the file. The explanatory
line under *Only me* is gone. And the card menu's file tile is a 38px square now — it is a label that says
what kind of file this is, and the name gets the width.

**Version.** 5.17.0 everywhere, cache key `pl-v103`.

## What's new in 5.16.0

**Editing was broken by a missing word.** `access-control-allow-methods` listed `GET,POST,PUT,DELETE,OPTIONS`
— no `PATCH`. So the browser refused the edit at the preflight, before a byte left the phone, `fetch`
rejected, and the sheet said "No connection" on a perfectly good network. The list has `PATCH` now, and a test
asserts every method the app uses is in it.

**The file box does more in less space.** The preview is an eye inside the box, on its left, instead of a row
underneath — and the file name has a pencil beside it that opens a 50-character title. The extension is kept,
because the reader picks the drawer from the name, so a renamed print still previews.

**The menu's tile is square.** It was the card's portrait tile; in the menu it is a label, not a row.

**The Views value hugs the chevron.** Three children under `space-between` had centred the value between the
label and the arrow; it is pinned against the arrow now.

**Previewing has a way out of every failure.** A fetch that fails offers *Try again* and refetches instead of
re-serving the cached blob. An image that cannot decode says so instead of showing nothing. A PDF the bundled
reader cannot draw falls back to the browser's own viewer. Anything undrawable gets *Open* and *Download*
beside the note. And an edit now drops the preview cache for that print, because the bytes under the id just
changed and the cache was still serving the old file.

**Version.** 5.16.0 everywhere, cache key `pl-v102`.

## What's new in 5.15.0

**Only me.** The Add a print sheet offers three visibilities now: the whole class, your batch, or *Only me*. A
private print is real and priced, and nobody else ever sees it — not the feed, not a preview, not a download,
not a seen list, and it rings no notification. The point is printing something for yourself on your own run
without telling the class about it.

**One gate, both forms.** `sees()` answers for a row in JS and `SEES` answers for a query in SQL, and both
learned about `vis` together — a privacy rule only one of them knows is worse than none, because the feed
would hide a print that the file route still served. `seesParams()` supplies the five placeholders, and a test
fails if the two ever drift apart.

**It cannot ride a shared run.** A runner who cannot see a print cannot carry it, so a private print takes no
batch, joins no announced run, and is carried by its owner or not at all. Posting one with `run` set drops the
run rather than half-attaching it.

**The column adds itself.** `vis` arrived after the table shipped and the worker adds it on first use, the
same lazy ensure as `seen` and `edited`; `migrate-v5.15.sql` exists for anyone who prefers to run it by hand.

**Version.** 5.15.0 everywhere, cache key `pl-v101`.

## What's new in 5.14.0

**Edit a print, for ten minutes.** The card menu grows an *Edit print* button when you own the print, it is
still open, and it was posted less than ten minutes ago. It opens the same sheet you posted from, filled in
with what is on the print: pages, copies, colour, sides, the deadline and the note. Choose a new file and it
replaces the old one in place, under the same key, so previews and the shop PC get the new bytes without a
new job. The card then says `· edited`, because a classmate who already read it deserves to know.

**Three refusals, all on the server.** Only the owner may edit. Only while `status = 'open'` — a runner
standing at the xerox must not have the file change under them. Only inside `EDIT_WINDOW`, which is the same
constant in `src/jobs.js` and `pages/app.js` and is asserted equal in the tests. When an edit is not possible
the menu says why instead of hiding the button: `already taken`, `closed after 10 min`.

**An edit is a new price.** It goes through the same Rs 200 check as posting, with the classmates who already
joined counted in, so editing is not a way to walk a print past what a runner may front.

**The column adds itself.** `edited` arrived after the table shipped, so the worker adds it on first use —
the same lazy ensure the `seen` table uses — and `migrate-v5.14.sql` exists for anyone who prefers to run it
by hand.

**Version.** 5.14.0 everywhere, cache key `pl-v101`.

## What's new in 5.13.1

**The card menu reads in the order a person does.** It opened with the filename as a 20px heading, so a
generated name like `file_000000000095ec82108a6828c0180e1b38.png` was the loudest thing on the screen. It is a
16px two-line clamp beside the same file tile the card uses now, with the owner and status under it.

**Two lists instead of one table.** *The print* (pages × copies = sides, ink and its rate, sides, who joined,
due, who can see it) and *Money* (the xerox bill or the settled total, and what you owe) are separate blocks
with a small caps label each. Rows are a hairline apart on one surface, not banded strips.

**One button rhythm.** Views is a row you can tap, in the same list language as the rest, instead of a pill
floating between the table and the buttons. The actions are a column: *Open file* and *Select* as a two-up,
*Save to this device* under them at the same height and radius.

**Version.** 5.13.1 everywhere, cache key `pl-v99`.

## What's new in 5.13.0

**Hold a card and it opens a menu.** 500 ms on any print — yours or a classmate's — or a right-click on a
desktop, and you get the card as one thing: what it asks of the shop (pages × copies = sides, ink and its rate,
one- or two-sided, who joined for copies, the due chip, which batch can see it, the xerox bill and what you
owe), then the two things you can do with a card whole — *Open file* and *Select*. A press that moves is a
scroll, a press on a button is that button, and a press that ends early is a tap, so none of them open it.

**The seen line left the card.** It was a row on every one of your prints, and it is a row in the menu now
(`Views`, same sheet, same names and times). A card is one glance again.

**Select, then batch.** *Select* turns the feed into a picker: a tap on a card picks it instead of doing what
the card does, picked cards wear the accent ring, and a bar sits where the cart bar does. *Save* writes each
picked file to the device in turn — one file per gesture is all a phone gives you, so a batch is a short queue
with a 400 ms gap and an honest count at the end. *Run* carries the picked prints, and only the eligible ones:
a print that is already taken cannot be carried twice, so the button says `Run (2)` when 2 of your 3 picks are
open, and the existing pick sheet shows the cap before anything is claimed.

**Version.** 5.13.0 everywhere, cache key `pl-v98`.

## What's new in 5.12.0

**New rates, and one honest number instead of two.** Rs 3 a page for a B&W original, Rs 2 a page for a B&W
xerox copy, Rs 5 a page for colour, Rs 3 runner fee unchanged. Every amount in the app, the worker and the
tests now derives from those three numbers in `pages/core.js:DEF`.

**Your own print now says what it costs.** `cost()` is the money that moves between classmates, and it is 0
when you carry your own pages — which made the card read "Rs 0 to collect", as if the print were free. The
new `billed()` is what the xerox actually charges (every page at its rate, no runner fee, because there is no
runner), so a self-carried print reads `Billed Rs 30 · you pay the xerox` and still charges nobody.

**Pay for Xerox.** The run page's action bar is two halves now: *Send to PC* on the left, *Pay for Xerox* on
the right. The right half is a UPI intent to the shop's fixed id `Q631060516@ybl` for the whole run total, so
the runner settles with the xerox in one tap instead of waiting to collect first. Disabled, with the reason
in its title, when there is nothing to pay.

**The cap is now the tight one.** At Rs 3 a page the Rs 200 front cap is ~65 pages, not ~98, and a colour
print runs out at 39 pages. That is a product decision I did not make for you: see the note in the PR.

**Version.** 5.12.0 everywhere, cache key `pl-v97`.

## What's new in 5.11.1

A visual and motion pass over the whole app. Five real defects, no new surfaces.

**Two stylesheets defined `@keyframes fade`.** `todo.css` is loaded lazily, after `app.css`, and its version
also *slid* the element. So once a student had opened To-Do even once, the sheet's backdrop, the preview and
every new feed card started moving 8px while they faded — a glitch nobody could reproduce from a fresh load.
It is `tdfade` now, and a test fails if any two stylesheets ever define the same keyframe name again.

**The toast and the run pin lost their fill in 5.11.** Making them engine panes dropped them to the 16% veil,
and unlike the sheet they have no dim behind them, so a toast over a photo was a toast nobody could read. Both
keep the tint; the engine still bends their rim.

**The glass scan was measuring the page on every mutation.** `paint()` read `getBoundingClientRect`,
`offsetWidth` and `offsetHeight` per pane, per scan, and 5.11 put a pane on every overlay. The sizes come from
the `ResizeObserver` now — which already knew them — and one scan serves a whole burst of mutations instead of
one per frame.

**FLIP was gliding every card during a scroll.** The feed's keyed list measured every child, twice, on every
update. It now skips the glide while the finger is moving and on lists over 80 rows, where the measurement
costs more frames than the animation is worth.

**Small ones.** The dock and tab bar no longer ghost through an open panel (an Add a print pill showing
through the checkout reads as a rendering bug). Dragging a sheet down drops its displacement filter for the
duration of the drag, which is the one thing this engine cannot afford per frame on a cheap phone.

**Version.** 5.11.1 everywhere, cache key `pl-v96`.

## What's new in 5.11.0

**The glass reaches the overlays.** The engine used to stop at the four floating controls, because a sheet
with 30px of blur behind a form read milky. The engine's blur is 1.2px, not 30, so the sheet is clear glass
now: the Add Print form sits on the live page, bent at the rim, and the dim behind the sheet is what keeps it
readable. `#toast`, the run pin, the To-Do page's sheets and the sign-in card are panes too.

**Two surfaces are deliberately not panes.** A `.scrim` and the full-page `.panel`s sit *behind* other
surfaces: a backdrop-filter element is a backdrop root, so a scrim in the pane list would blind the sheet
inside it. The panels are glass by fill instead — 88% of the page colour, so the feed shows through a cart or
a checkout — and they carry no filter at all, because a full-screen backdrop-filter that re-samples every
frame of a slide is the cost 5.9.6 was written to remove. `#pv` stays opaque: it is a document viewer, and
warping a PDF is a bug, not a look.

**The pop.** Every overlay arrives like an object: up from 90%, a visible overshoot past 100%, a small settle
(`@keyframes lgpop`, `lgsheetpop` for the sheets, `lgpopcentred` for the toast and the pin, which carry a
`translateX(-50%)` of their own). Sheets rise 64px as they pop. `prefers-reduced-motion` turns all of it off
and leaves the surfaces where they land.

**Version.** `package.json`, `package-lock.json`, `src/worker.js` and the badge above all say 5.11.0, and the
cache key moves to `pl-v95`.

## What's new in 5.10.0

**The screen moves on the tap, not on the reply.** Every state change in the app used to cost two round
trips before anything painted: the write, then a full `/api/state`. On the college wifi the second one was
the slow one, so a tap looked dead for a moment. Now the local state is changed and painted first, the
request goes out behind it, and the refresh that follows is only the reconcile.

**A refusal snaps back and says why.** `pages/opt.js` is the whole engine — about forty lines, no DOM, so
`test/optimistic.test.mjs` can hold it to that promise. It takes a snapshot, applies the change, paints, sends,
and on a refusal puts the snapshot back and toasts the server's own words (`Couldn't take — Run cap is Rs 200`).
A background refresh is held while a write is in the air, so a reply that left before the tap cannot land
after it and undo the guess on screen.

**What is optimistic now:** take, take a print from the run bar, finish a run, cancel a run, announce a run,
start a run, withdraw, renew, the +/− steppers (they already were), profile name and UPI, batch, a change
request, the cart's order row, and To-Do rows, files and deletes. The order row and an announced run show
under a temporary id and take the real one from the reply.

**What is not, on purpose:** signing in, uploading a file (there is no id to show until the server makes
one) and **marking a payment received**. Money is the one thing the server decides, so that button answers on
the tap with `Confirming…` and the claim still waits for the reply.

**Version.** `package.json`, `package-lock.json`, `src/worker.js` and the badge above all say 5.10.0, and the
cache key moves to `pl-v94`.

## What's new in 5.9.7

**The glass is per element now, and the canvas is gone.** `pages/glass-gl.js` (653 lines of WebGL2) is
deleted. Every glass surface builds its own SVG displacement map from its own width, height and corner
radius, and applies it through `backdrop-filter`, so it refracts the live page behind it instead of a
snapshot of it. There is no canvas to keep in sync with scroll, so the engine that had to be reverted twice
is no longer the default path. Browsers without `backdrop-filter: url()` (anything but Chromium) keep the
tint and the 1px rim, and nothing throws.

**A planted sign-in link can't log you into someone else's account.** `#login=` is only exchanged when this
browser started a Google sign-in in the last 15 minutes; iOS Home-Screen apps skip the check, because they
can come back with separate storage.

**The header title gets the full width,** and the meta line stays on one line.

**Version.** `package.json`, `package-lock.json`, `src/worker.js` and the badge above all say 5.9.7, and the
cache key moves to `pl-v93`. The 5.9.6 section below describes the WebGL2 canvas that 5.9.7 removed.

## What's new in 5.9.6

**The glass is real glass now, and the blur is gone.** Every surface used to run its own
`backdrop-filter: blur(22px)` — four full-screen blurs a frame, which is what made the dock drop frames on a
cheap phone and made a light page read as a milky slab. Nothing in `glass.css` blurs more than 2px any more
(the sheet's dim, nothing else). Cards and the Add Print sheet are a tint and a 1px rim: text sits on them, so
they stay readable over any file name.

**Refraction is an engine, not a CSS trick.** *(Removed in 5.9.7.)* `pages/glass-gl.js` put one full-viewport WebGL2 canvas under
the floating controls. It snapshots the scrolling feed once (SVG `foreignObject`, not html2canvas), blurs it
once with a dual-Kawase chain into a second texture, and then scroll is a uniform — the texture is never
re-rendered per frame. The shader bends the rim with a rounded-rect SDF and a real `refract()`, disperses
through seven spectral taps, adds a Fresnel rim plus a specular that follows the finger, dithers the gradient
and anti-aliases with `fwidth()`. Idle means no draw call at all.

**`pages/glass.js` is the fallback.** Where WebGL2 is missing it builds a rounded-rect SDF displacement map
and a three-pass filter graph — `feDisplacementMap` per channel at staggered scales, isolated with
`feColorMatrix`, recombined with `feBlend screen`. The map is rebuilt only on a size change, and the specular
point moves through two CSS custom properties, never by animating the filter.

**Four panes only.** The bottom dock, **Add a print**, the Run pill and the header moon button. The nav pill,
cart bar, toast, sheets and cards are tint and rim — same material, no engine, no cost. If both engines fail,
those four panes keep a 6px blur and everything else is unchanged.

**Version.** 5.9.5 shipped in the merge while the README badge said 5.9.5 and the worker said 5.9.5 — all
three, plus `package.json`, say 5.9.6, and the cache key moves to `pl-v90`.

## What's new in 5.9.5

**Tasks can be picked several at a time.** Select above the list turns each row's complete button into a tick,
and one bar marks everything picked done or deletes it. Same bar as the Files tab, same shape, different verbs.

**No more blue flash on tap.** The tap highlight is off for every element, not just buttons and links, and a
pointer tap no longer draws a focus ring; keyboard focus keeps its own.

**The version was drifting.** 5.9.4 shipped in the merge but `package.json`, the worker's `VER` and this badge
were left at 5.9.3, so the app reported a version it was not running. All three say 5.9.5 now, and the cache key
moves to `pl-v80`.

## What's new in 5.9.3

**The glass rebuild is reverted.** 5.9.2's composited backdrop looked worse than the renderer it replaced —
nested backdrop layers inside a rounded pill read as a milky slab on light pages, and the rim ring was either
invisible or a hard outline depending on the display. The preview is back on the 5.9.1 renderer, and it stays
off by default behind **Profile → Experimental**.

**Files can be picked several at a time.** Select in the Files header ticks every row; one bar then carries the
whole selection: **Download** packs them into a single zip, **Post** sends each to the group as a print job,
**To run** posts and claims them for your run, **Delete** removes them. The zip is written in the page, ~30 lines
of store-only ZIP, because the files are already compressed and an offline-first room should not need a CDN to
get its own files back. Drive links are pointers, so they are counted and skipped rather than silently dropped.

**Automations fold away.** They are a wall of cards once they are set up, so the heading is now the handle, and
the choice sticks per device.

## What's new in 5.9.2

> The composited renderer described in this section was **reverted in 5.9.3**: it looked worse than what it
> replaced. The preview is back on the 5.9.1 renderer and still off by default. Kept here because it shipped.

**Liquid Glass is a preview now, and it is off.** It shipped in 5.9.1 on by default on every phone with WebGL2,
which is the wrong way round: nobody's app should change shape because they opened it on a newer handset. The
glass sits behind a switch in **Profile → Experimental**, the choice is remembered per device, and until someone
flips it the head script only marks the device capable (`html.lgok`) and loads nothing.

**The glass is the page now, not a picture of it.** 5.9.1 bent a third-scale ghost of the cards behind it: flat
rounded rectangles, no text, uploaded as a texture on every dirty frame. That is why it looked chunky, why it
looked blurry, and why it trailed the real cards during a fling — WebGL cannot read the page, so whatever it
draws is a stand-in. The blur is now the compositor's `backdrop-filter`, which *is* the page, live, and costs no
frame work at all; the rim is a second backdrop layer masked to a 2px ring and scaled a little, which is what
bends the edge. `glass.js`, the canvas, the quality tiers, the frame-time governor and `?lgdebug` are all gone:
the preview is one stylesheet and one class on `<html>`.

**Light glass on light pages.** The bars used to be a 62% dark-navy slab so that white glyphs would read on
them, which made light mode look like dark plastic. The glass is now light where the page is light and dark where
it is dark, and the labels keep the app's own ink because they no longer have to be white. The primary action
keeps its accent as a blue glass. `?lg=1` and `?lg=0` still force it either way, for a device whose switch you
cannot reach.

## What's new in 5.9.1

**The dock is glass now, on iPhone and on Android.** The tab pill and the lens that slides inside it, the run
pair, **Add a print** and the cart bar are each drawn by one WebGL2 pass: the rim bends the page behind it,
splits colour slightly across the channels and carries a moving highlight. A droplet in the header switches it
off and back on, and the choice is remembered on that device. Nothing about it is load-bearing — the stylesheet
is scoped to `html.lg`, so the design you had is one class away and unchanged.

**Idle costs nothing.** Frames run only while a spring settles, a finger is down or a list scrolls; resolution is
capped at 2x and the GPU is asked for low-power. A frame-time governor walks down in steps — 1.5x, then 1x
without the colour split, then back to the plain design with the reason in the toggle's tooltip — and the glass
stops drawing entirely while a sheet or panel covers the dock. `?lgdebug` prints the tier and frame rate,
`?lg=0` turns it off for good on a device whose toggle you can no longer reach.

**Android gets the droplet too.** The old gate was `/iPhone/`, so the design was unreachable on any other phone.
It is now WebGL2 plus `/iPhone|Android/`, marked with `html.lgok` rather than `html.ip`, and the To-Do composer
and the Profile tail are held above the pill, where the nav being out of flow had let them slide underneath.

## What's new in 5.9.0

**A reminder now rings with the app closed.** It used to be a timer on the page: `tick()` in `pages/todo.js`
rung the reminder, so "remind me at 8pm" only worked if you happened to have PrintLoop open at 8pm, and the
sheet said so. The every-minute cron now pushes due reminders too, through the same Web Push path the print
events already used — `runDueReminders()` in `src/todo.js`, called beside `runDueRules()` in `scheduled()`.
Expect the ring within about a minute of the time you set, which is the cron's resolution.

**It cannot swallow a reminder.** The cron only claims a reminder when that student actually has a
`push_sub` row and VAPID is configured; otherwise `fired` is left at 0 and the in-app tick still rings it. A
claim is rolled back when nothing was delivered, so a dead subscription does not silence the reminder either.
The push tag is `pl-<title>`, the same tag the page uses, so a phone that is both open and subscribed shows
one notification, not two.

**Copy that is no longer true.** "Rings while PrintLoop is open" is gone from the New reminder sheet, the
empty state and the enable banner; all three now say a reminder reaches you with the app closed.
## What's new in 5.8.1

**Back inside Tools goes back to Tools.** Opening a tool never touched history, so the phone's back gesture left
the page for the chat window and the tool stayed open behind you. A tool now pushes its own history entry and
closes with the same `home()` the header arrow calls; leaving the page with a tool open closes it first, so no
stale entry is left to swallow a later back.

**Google Drive stays connected.** The Drive token lived only in memory, so every visit to To-Do → Files started
at "Connect Google Drive" again. The grant is kept per student in `localStorage` and re-minted silently from the
browser's own Google session before asking for a tap; the drop zone shows for a returning student instead of the
Connect wall. Logging out clears it, so a shared phone keeps nobody's Drive access.

**"✓ Received" is back.** The payer's button had been relabelled "I've paid Rs N"; it says Received again.

## What's new in 5.8.0

**You can carry your own print.** Taking a job used to be refused outright when the print was yours, so a
classmate who was already going to the xerox could carry six of their classmates' prints and not their own.
Take now accepts your own print, singly from the card's **Carry it** or in a batch from **+ Add jobs**, and it
travels through the same run, the same **Send to PC** pairing and the same cap as anything else.

**Nobody pays themselves.** The runner is not a payer on a job they carry — that was already true when the
runner was a classmate, and it now holds when the runner is the owner. A self-carried print with no +1 copies
settles itself the moment it is printed, with `amt` 0, instead of sitting in the feed waiting for a payment
that could never happen. If classmates joined, the job stays open and you collect from them, exactly as before.

**Files can be saved to the phone.** The download button was only inside the preview overlay, which is no use
for a format that does not preview. Every row in To-Do → Files now has one, next to Post and Delete, and the
same sheet gained **Post and carry it**: post the file to the group and claim it in one tap, so a file that
lives in your room can go straight to the xerox with you.

## What's new in 5.7

**Notifications can actually be turned on now.** The only non-silent prompt used to fire after sending a shop
order, so a student who never ordered from the shop PC was never asked — the feature looked broken because
nobody had said yes. Profile has a Notifications card with the real state (On / Off / Blocked / Add to Home
Screen), posting a print asks once right after it lands, and the server still stays silent when no VAPID keys
are set.

**The iPhone case is explained instead of failing.** iOS delivers Web Push only to an app added to the Home
Screen, so a Safari tab cannot be asked at all — asking there burns the one prompt the student would have seen.
On iOS the card says "Add to Home Screen" with the two taps, and `askPush()` refuses to run from a Safari tab.

**To-Do automations push like any other print.** They went through `createJob()` from 5.6, which calls the same
`ping()` as a normal post — that path broadcasts to the group *and* sends the push.

## What's new in 5.6

**A print a runner could never carry is refused when it is posted.** The Rs 200 front cap was only checked on
"take", so a 120-page job was accepted and every attempt to carry it answered `Run cap is Rs 200` — the owner
waited with no explanation and the job was swept three days later. The cap is now checked at post time, along
with the hourly limit and the ten-active cap, in one `createJob()` that the feed and the To-Do automations both
call. An automation had none of those before.

**A job that reached the shop PC keeps its claim.** Sending to the PC refreshes the 30-minute lease, so a slow
xerox queue no longer sweeps a printed job back into the feed. And a rule that is killed mid-post is retried
after two minutes instead of being marked done before the print exists.

**Polling stopped writing to the database.** The shop PC asks every four seconds whether a phone joined; each
poll used to insert a rate-limit row, which is roughly 43,000 row writes a day for one idle tab. Only a *miss*
is counted now, on both the shop and the Share code, so guessing is still budgeted and joining is free.

**Smaller:** the Share and shop code guess limits are real (30 per ten minutes on the shop pairing, 120 an hour
on Share); Send to group can no longer double-post; the Excel preview is gone rather than shipping SheetJS
0.18.5, whose prototype-pollution and ReDoS flaws have no fix on that CDN (CSV previews are parsed locally); the
Word preview cleans children before unwrapping them; `?demo` no longer overwrites a real session; `DEV_OTP`
moved out of the committed config; the CSP is on, with the Google origins the Drive upload needs; and one test
now fails the build if the cache key or the version drifts between `index.html`, `sw.js`, `app.js` and the worker.

## What's new in 5.5

**The Share tab scans its own QR.** The receive screen has a camera button now, so nobody has to leave the site
for their camera app: tap Scan, point at the other device, and the code *and* the encryption key arrive together
— which is what keeps a scanned transfer end to end. It reuses the scanner the shop pairing already ships
(`scan.js`), so BarcodeDetector where it exists and jsQR everywhere else.

**The direct link gets a fair chance.** The relay used to take over after nine seconds and close the peer
connection, so a slow-but-working link was thrown away and could never come back. Now the connection stays alive,
a channel that opens before a single byte has crossed the relay takes the transfer back, candidates that arrive
before the connection exists are queued instead of dropped, and the wait is 12 s (18 s on a metered connection)
with one honest "still trying" line at five.

**Android, full screen.** The app reserves `env(safe-area-inset-top)` now, so in standalone or full-screen mode
the header no longer sits under the status bar.

## What's new in 5.4

**The To-Do room, three tabs instead of five.** Tasks, Remind, and Files — Notes is retired (its rows stay in
the database, nothing reads them, nothing was deleted) and Automations moved to the top of Files, where the
files they post from already live. The merged page reads: automations, then the Drive card and drop zone, then
the list. The Google Drive upload path from #35 is untouched.

**And it looks like it belongs to the app now.** Hairlines instead of stacked shadows, one easing curve shared
with Share, a section header with a live count, automation cards that state WHEN and THEN in two lines, and a
quieter empty state. The sliding tab indicator is placed by `left`/`width` so it lands inside the bar at any
width — `.wrap`'s `margin:0 auto` was outranking `.td-tabs` and stretching the bar full-bleed.

**The progress ring had never rendered.** `document.createElement('svg')` returns an HTMLUnknownElement, not an
SVG element: it lays out at 0×0 and draws nothing, so the ring beside "Your room" has been invisible since it
was written. It is built with `createElementNS` now.

## What's new in 5.3

**Share, quiet and encrypted.** The page was rebuilt in the app's own language instead of borrowing one: one
primary action per state, one hairline, a 10 px rise on an ease-out curve, and nothing that moves while a file
is crossing. Every chunk is AES-256-GCM sealed in the page on both paths — the data channel and the relay — with
a random 256-bit key that rides in the QR fragment, so a scanned link is end to end and a typed code is
encrypted in transit. Both screens say which one you got.

**A dropped socket no longer costs the transfer.** The relay reconnects three times with backoff, and the sender
asks the receiver where to resume: the receiver answers with the file index and the bytes it actually holds.
The first version resumed from bytes *pushed* rather than bytes *received* — the two-tab test caught a 3.0 MB
file arriving as 1.8 MB. A metered connection gets a longer attempt at the direct link, because a direct
transfer is half the bytes of a relay.

## What's new in 5.1

**Nobody pays themselves.** A job you carry is not a job you owe on. Ask for a `+1` copy, then take the job to
the xerox, and the app used to bill you for your own copies — "Collect from *you*", a Received button that
opened checkout against your own UPI, and a print that could never reach Completed because it was waiting on
you to pay yourself. The runner is no longer a payer on a job they carry: their copies are money they hand
the xerox, so they come out of the bill, out of `cost()`, and out of the Rs 200 cap. A row that was already
stranded settles the moment the carrier opens it, instead of charging them.

**Share, encrypted and calm.** Every chunk is AES-256-GCM sealed in the page on both paths; the key is random
per session and rides in the QR fragment, which no server ever sees, so a scanned link is end to end and a typed
code is encrypted in transit. A dropped socket no longer costs the transfer: it reconnects and resumes at the
byte the receiver actually holds. The page was rebuilt quiet — one primary action per state, one hairline, a
10 px rise on an ease-out curve — and it says which rung of the ladder you are on instead of failing.

**Share works on any network, without TURN.** STUN was being handed out only 300 times an hour per IP, and a
campus NAT is one IP for the whole college; past the limit `/api/ice` answered 429, the browser read that as an
empty `iceServers` list, and every cross-network transfer failed with "add a TURN key". STUN now always comes
back, five providers deep, and the client validates the response and falls back on its own. When two devices
really are stuck behind symmetric NAT — where no STUN can help — the page relays through the worker's own
socket instead of failing: same framing, same acks, a **Relayed · slower** chip, and no TURN bill.

**Share, rebuilt.** The page had a fake progress bar (12% while waiting, a flat 70% while receiving). It now
has one honest line per phase, a row per file with real bytes, Stop mid-transfer, and a receipt instead of a
dead QR once everything has landed. The engine underneath got the same treatment: 16 KB chunks, backpressure
instead of flooding the channel, framed and acked files, receiver-side size caps, and sanitised filenames.
The backend audit is in [`SHARE.md`](SHARE.md): a code survives a dropped link (three joins, one receiver at a
time), the code check returns a single yes/no, and expired codes are cleaned up by the hourly cron.

**Also in this release**

- **Batch visibility moved above the note.** "Who sees it" decides who pays and who can see the print, so it
  sits with the print choices; the free-text note follows it.
- **The Share icon matches the dock.** It was 18.4 of 24 units tall against the Shop icon's 13.1; scaled to
  .78 about its centre, with the stroke compensated so it still reads at 1.8 like the rest.

## What's new in 5.0

**Share, a fifth tab in the dock.** Send files straight to another device — a friend's phone, your own laptop
— over WebRTC. The sender shows a six-digit code and a QR; the receiver types or scans it and the file crosses
device to device. Nothing is uploaded, nothing is stored, and the server only carries the handshake. Separate
from the shop pairing in every way that matters: its own table, its own room, no print semantics. Details in
[`SHARE.md`](SHARE.md).

**Also in this release**

- **Leaving Tools now animates like every other tab.** The tools panel was hidden with `visibility`, which was
  part of its 260 ms transition, so it stayed on top while the next page slid in underneath. The exit is
  instant now; the enter still slides.
- **Clear on the recently used row.** One button drops `pl-tools` and redraws the hub.
- **The running version on the profile page.** Read from `/api/config`, so it is the version the server is
  actually running — the README badge and `package.json` had drifted before for exactly that reason.
- **The live/connecting dot is gone.** "Live · 42 classmates" and "Reconnecting…" already say it.

## What's new in 4.0

**Notifications that arrive with the site closed.** Web Push, so a phone in a pocket still hears that its
print was accepted, is being printed, is ready to collect, or that the runner has been paid. The service
worker shows the notification; if a tab is already open and visible it stays quiet and the in-app toast
does the talking instead, so nothing ever rings twice.

- **No npm dependency.** VAPID signing and `aes128gcm` payload encryption are done with Web Crypto in
  `src/push.js`, so the worker is still one bundled file with no build step.
- **Dormant until you ask for it.** Without the `VAPID_*` secrets, `/api/config` returns `push: null`, the
  client never prompts, and `/api/push/sub` answers 503. Deleting the secrets turns it off again.
- **Only what matters.** Accepted, printing, printed, back in the queue, removed and payment received.
  A `+1` on someone's print stays a toast; that is how a notification feature gets muted in a week.
- **One prompt, at the right moment.** Permission is asked after a student's first post, never on page load.
  One row per device, newest five kept, and a 404/410 from the push service deletes the row on its own.

Setup, testing on a phone, and the off-switch are in [`PUSH.md`](PUSH.md).

## What's new in 3.5

**Trust and safety**

**Also in this release**

- **A class is not a dropdown.** Membership is checked against `roster(email, gid)`; without a roster
  row a student picks a class once and can't change it. An admin adds or moves anyone with one SQL
  line (below).
- **Batches.** Every student is in batch 1, 2 or 3, picked once. A print can be posted for one batch
  only; the other batches never see it, open its file, take it or hear about it live. Changing class
  or batch is a request an admin approves, at most one a month (`ADMINS` in `wrangler.toml`).
- **Email codes can't open a Google account.** `/api/verify` refuses an account that already has a
  `google_sub`, matching the rule the Google path already enforced.
- **Session tokens stay out of URLs.** `?t=` now accepts only a `wt_` socket ticket, and only on
  `/ws/*`.
- **`/api/ice` is hardened.** Still public (the shop PC has no account) but rate limited, and it
  reuses one TURN credential set for 10 minutes per isolate instead of minting on demand.
- **`pages/_headers`** ships nosniff, frame denial, no-referrer and a permissions policy. A full CSP
  is in the file, commented, with the exact line to enable after one browser check.

## Fixed along the way

| Was | Now |
| --- | --- |
| Two classmates tapping + at once lost one update | Compare-and-swap retry on `wants` |
| The Rs 200 cap was checked before the claim, not with it | Cap check and claim in one `UPDATE` |
| Every WebSocket message rebuilt the whole feed | 260 ms debounce, abortable fetch, patched DOM |
| Session token in the WebSocket URL | 2-minute ticket, scoped to `/ws/*` |
| A session token accepted in `?t=` | Tickets only, and only for sockets |
| Any `role` other than `phone`/`pc` joined a transfer room unauthenticated | Two roles only; the PC's three tries claimed atomically |
| 20 sign-in codes an hour for a whole campus behind one NAT | Per-address limit, wide per-IP budget |
| 12 wrong codes from one campus IP blocked every runner | Wrong guesses counted against the code, not the IP |
| A recycled email relinked a Google account | Link by email only when `google_sub IS NULL` |
| Any college account could join any class | Roster, and a class is chosen once |
| A printed shop order could never be paid | Falls through to the shared printed block |
| Jobs taken after sharing never reached the PC, then finished as printed | A code is reused only while it covers the whole run |
| A signed-out device kept a working token for a year | `POST /api/logout` |
| Page count trusted from the app (100 pages sent as 1) | The server counts `/Type /Page` and never goes below the app's number |
| CDN scripts ran without integrity checks | SRI on mammoth, SheetJS and pdf-lib |
| Every WebSocket ticket was a KV write against a 1,000/day tier | 2-minute rows in D1 |
| `fails` table created, cleaned, never written | Removed |
