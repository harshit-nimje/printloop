# PrintLoop tap module (Android)

A headless Android app that lets a phone *be* an NFC tag, so two phones can hand a share link to each other with a
touch. The web app offers it from **Profile ▸ Tap to send** and installs it from a GitHub release.

It is the smallest native thing that could exist: no icon, no screen, no WebView, no INTERNET permission, no camera.
It holds one URL in memory and answers a reader.

## 1. Why it is a separate install

A web page cannot emulate an NFC tag. Web NFC reads and writes NDEF messages; ISO-DEP and Host Card Emulation are
out of scope for it. The sender's whole job is to *be* a tag, so that half has to be native.

Everything else stays in the browser. The **receiver** needs nothing installed: Chrome's WebAPK declares
`NDEF_DISCOVERED` filters for the site's scope, so a tap on a phone with the PWA installed opens the app and the page
joins from the link's fragment. This module is sender-only.

## 2. Set the production URL

`app/build.gradle.kts` → `siteUrl` (must be `https:`, with the trailing slash). It becomes `BuildConfig.SITE_URL`,
and the module refuses to broadcast any link whose host is not that one.

## 3. Build

**Without Android Studio (GitHub Actions).** Push a change under `android/`, or run the **android** workflow from the
Actions tab. It builds `app-debug.apk` and re-uploads it to the release tagged `nfc`, which is the URL the web app
downloads from:

```
https://github.com/harshit-nimje/printloop/releases/download/nfc/printloop-nfc.apk
```

That URL is stable and always the newest build — the release is a moving target, not a version. The run's own
*Artifacts* section also holds the APK, if you want the one from a specific commit.

- **Android Studio:** open this folder, let it sync (it creates the Gradle wrapper), then Build ▸ Build APK(s).
- **Command line:** `gradle wrapper` once (needs Gradle 8.7+), then `./gradlew assembleDebug`.
  APK: `app/build/outputs/apk/debug/app-debug.apk`.

The Gradle wrapper files are not committed: CI supplies Gradle 8.9 itself.

## 4. What the page calls

`pages/nfcmod.js` builds every one of these; `pages/share.js` fires them from a tap. This is the contract.

| intent | what the module does |
|---|---|
| `printloopnfc://on?link=<share link>&exp=<ms>` | arms the tag with that link, and remembers it (with its expiry) so a killed process can restore it |
| `printloopnfc://off` | clears the tag and the stored link |
| `printloopnfc://ping` | nothing. The page cannot tell whether this app is installed, and a launch that "did not navigate" is not proof — so nothing depends on it |

Every intent carries `S.browser_fallback_url=<the release APK>`, so a missing module is not an error to detect:
Chrome follows the fallback and the person lands on the download.

Chrome will not launch another app without a user gesture, so arming is a button on the Share screen, never a side
effect of the setting being on. The setting decides whether that button is offered.

## 5. Test

1. Install from the web app (**Profile ▸ Tap to send ▸ Get**), or sideload the APK. Nothing appears in the app
   drawer — that is correct.
2. Sender: Share ▸ Send ▸ add a file ▸ **Or let them tap your phone**. NFC on, screen on and unlocked.
3. **iPhone XS or newer (iOS 14+ is safest):** hold the top back of the iPhone to the back of the Android. A Safari
   banner appears; tap it. Older iPhones (7/8/X) have no background tag reading: add "NFC Tag Reader" to Control
   Center and tap it first.
4. **Another Android:** open Share ▸ Receive and just tap. The link opens in the browser and the page joins.

## Known limits

- The tag stays readable while it is armed: any phone that touches the back of yours gets the session link. It stops
  when the transfer starts, is stopped, the code expires, or the Share page is left. Arm it for the moment you are
  sharing, not before.
- No icon means no way to uninstall it from the drawer, and no way to see that it landed: Settings ▸ Apps ▸ PrintLoop.
- With NFC off the module arms and does nothing visible, so it raises a toast on the way in. That toast is the only
  signal the app can give — the page cannot read the phone's NFC state either.
- An APK from a CI run is debug-signed with a key GitHub generates per run, so a newer build will not install over
  an older one — uninstall first, then install.
