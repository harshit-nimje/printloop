<div align="center">

# PrintLoop

**One trip to the xerox shop, for the whole class.**

![version](https://img.shields.io/badge/version-7.16.0-2447F5?style=flat-square)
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
