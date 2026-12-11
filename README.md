<div align="center">

# PrintLoop

**One trip to the xerox shop, for the whole class.**

![version](https://img.shields.io/badge/version-6.7.4-2447F5?style=flat-square)
![tests](https://img.shields.io/badge/tests-199%20passing-1B7F4B?style=flat-square)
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

**Version.** 6.7.4; asset queries and the cache key move to `pl-v152`.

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

## Built with

| | |
|---|---|
| **Frontend** | Cloudflare Pages, `pages/`, no build step, installable PWA |
| **Backend** | one Worker (`src/worker.js`) + D1 (data) + KV (file bytes) + one Durable Object (realtime + WebRTC signalling) |
| **Money** | none of it touches the server — the owner pays the runner directly |
| **Scale** | one class, ~60 students, one shop PC, Rs 200 cap per run |

API, architecture, security, deploy and tests: [DEVELOPING.md](DEVELOPING.md).
