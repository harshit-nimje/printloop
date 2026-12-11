<div align="center">

# PrintLoop

**One trip to the xerox shop, for the whole class.**

![version](https://img.shields.io/badge/version-6.3.1-2447F5?style=flat-square)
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
