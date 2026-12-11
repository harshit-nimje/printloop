<div align="center">

# PrintLoop

**One trip to the xerox shop, for the whole class.**

![version](https://img.shields.io/badge/version-6.2.4-2447F5?style=flat-square)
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
