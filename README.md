<div align="center">

# PrintLoop

**One trip to the xerox shop, for the whole class.**

![version](https://img.shields.io/badge/version-7.38.0-2447F5?style=flat-square)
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
