<div align="center">

# PrintLoop

**One trip to the xerox shop, for the whole class.**

![version](https://img.shields.io/badge/version-6.7.2-2447F5?style=flat-square)
![tests](https://img.shields.io/badge/tests-196%20passing-1B7F4B?style=flat-square)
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
