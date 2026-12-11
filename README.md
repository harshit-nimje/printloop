<div align="center">

# PrintLoop

**One trip to the xerox shop, for the whole class.**

![version](https://img.shields.io/badge/version-6.4.0-2447F5?style=flat-square)
![tests](https://img.shields.io/badge/tests-177%20passing-1B7F4B?style=flat-square)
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
