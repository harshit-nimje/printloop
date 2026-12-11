<div align="center">

# PrintLoop

**One trip to the xerox shop, for the whole class.**

![version](https://img.shields.io/badge/version-6.3.5-2447F5?style=flat-square)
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
