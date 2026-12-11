# PrintLoop changelog

Every release before the latest. The latest is on the [README](README.md).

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
