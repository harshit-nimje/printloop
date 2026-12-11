<div align="center">

# PrintLoop

**One trip to the xerox shop, for the whole class.**

![version](https://img.shields.io/badge/version-6.3.2-2447F5?style=flat-square)
![tests](https://img.shields.io/badge/tests-169%20passing-1B7F4B?style=flat-square)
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
