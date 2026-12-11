<div align="center">

# PrintLoop

**One trip to the xerox shop, for the whole class.**

![version](https://img.shields.io/badge/version-6.7.1-2447F5?style=flat-square)
![tests](https://img.shields.io/badge/tests-193%20passing-1B7F4B?style=flat-square)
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

<div align="center">
<img src="docs/screens/shop-pc.png" width="560" alt="The shop PC showing a QR code and six digits">
<br><sub>The shop PC. The runner's phone scans the QR or types the six digits.</sub>
<br><br>
<img src="docs/screens/story.png" width="200" alt="The first onboarding screen">&nbsp;
<img src="docs/screens/tools.png" width="200" alt="The Tools tab">
</div>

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

## Try it

```bash
cd pages && python3 -m http.server 8000     # open http://localhost:8000/?demo
```

Demo mode runs a fake class in the browser: no server, no sign-in. Add `&coach` for the guided walkthrough.

```bash
npm install && npm test
```

## Built with

| | |
|---|---|
| **Frontend** | Cloudflare Pages, `pages/`, no build step, installable PWA |
| **Backend** | one Worker (`src/worker.js`) + D1 (data) + KV (file bytes) + one Durable Object (realtime + WebRTC signalling) |
| **Money** | none of it touches the server — the owner pays the runner directly |
| **Scale** | one class, ~60 students, one shop PC, Rs 200 cap per run |

API, architecture, security, deploy and tests: [DEVELOPING.md](DEVELOPING.md).
