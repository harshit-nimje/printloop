<div align="center">

# PrintLoop

**One trip to the xerox shop, for the whole class.**

![version](https://img.shields.io/badge/version-7.39.0-2447F5?style=flat-square)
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

## What's new in 7.39.0

**Two phones meeting now looks like something, and getting the module stops being a dead end.**

- **The NameDrop moment, for Liquid Glass.** When a share session actually comes up — the sender's channel opening,
  the receiver's data channel arriving — light that was waiting at the top of the screen is pulled into the
  ear-piece, blooms at the contact point, and leaves as a ripple through the app. Three rings converging, one hot
  core, two waves and a spill; about 1.6 seconds, all CSS, no canvas.
- **It only plays where glass is on.** `pages/aura.js` checks `html.lg-svg`, so Lite mode, a browser without
  backdrop-filter and `prefers-reduced-motion` all get the plain session and nothing else. One rule, in one place.
- **The aura takes the app's colour.** White light on a white page is fog, which is exactly what the first version
  rendered as; the rings, core and waves are mixed from `--seed`, so a blue app gets blue light and a green one gets
  green. The release is a ripple edge, not a filled disc — an edge reads as light moving, a disc reads as a tint.
- **"Get" now explains the two prompts instead of dropping you at a file.** Download → allow this source → install
  anyway, each named, with the reason Play Protect flags every APK from outside the Play Store. The sheet says
  plainly not to turn Play Protect off for the whole phone: the prompt is per install, and that is the only
  difference between this and any other sideload.

**Version.** 7.39.0; the cache key moves to `pl-v256`.

## What's new in 7.38.1

**The check button works, and the repo loses 700 lines of changelog from its front page.**

- **"Already installed? Check" never repainted.** It fired the probe, the probe marked the module installed, and
  nothing redrew the card — so the row only changed after a full reload, and every press looked like it had done
  nothing but start the download again. The probe takes a callback now and the card redraws in place.
- **The card moved out of `pages/app.js`.** Its markup, its copy and its three taps live in `pages/nfcmod.js`, so
  app.js places one call and asks one function; a feature no longer grows the file every other screen also lives in.
- **README is a front page again.** 35 release sections had accumulated under the screenshots — every release since
  7.15.1 — while `CHANGELOG.md` says in its own first line that it holds everything before the latest. They are back
  where that line says they go: README 808 lines → 98, one section.
- **Four dead imports.** `ppOf`, `goneAt` and `V` in `pages/app.js`, `SHELL` in `pages/sw.js`.

**Version.** 7.38.1; the cache key moves to `pl-v255`.

## What's new in 7.38.0

**Tap to send is a setting, and the app stops offering settings that cannot work on your phone.**

- **The tap is installable from the app.** Profile ▸ **Tap to send** shows the module, a 0.8 MB download from a
  GitHub release, and switches the Share screen's tap button on once it is there. No store, no file manager, no
  "find the APK": one button, and the release URL is fixed, so it is always the newest build.
- **The module has no icon and no screen.** It is not the old WebView wrapper: no launcher activity, no WebView, no
  INTERNET, no camera. It holds one share link and answers a reader. Nothing appears in the app drawer because
  there is nothing to open — the page drives it with three intents (`on`, `off`, `ping`).
- **Arming is a button, not a setting.** Chrome will not launch another app without a tap behind it, so the tag is
  armed from the Share screen and stops with the session. The setting only decides whether that button is offered.
- **The receiver needs nothing installed.** A tap on a phone with the PWA opens the app and joins from the link's
  fragment, because Chrome's WebAPK already declares the tag filters for the site's scope. Only the sender needs
  native code, and the old in-app reader — with its ISO-DEP reader and its permission dance — is deleted.
- **Settings that cannot work on iOS are not shown.** Tap to send is the one setting on that page an iPhone can
  never honour: no iOS app may emulate a tag, only read one. The row is absent there instead of present and dead.

**Version.** 7.38.0; the cache key moves to `pl-v254`.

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
