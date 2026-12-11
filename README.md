<div align="center">

# PrintLoop

**One trip to the xerox shop, for the whole class.**

![version](https://img.shields.io/badge/version-6.3.0-2447F5?style=flat-square)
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
