<div align="center">

# PrintLoop

**One trip to the xerox shop, for the whole class.**

![version](https://img.shields.io/badge/version-6.2.2-2447F5?style=flat-square)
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
