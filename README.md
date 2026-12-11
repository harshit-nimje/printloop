<div align="center">

# PrintLoop

**One trip to the xerox shop, for the whole class.**

![version](https://img.shields.io/badge/version-6.3.3-2447F5?style=flat-square)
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
