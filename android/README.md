# PrintLoop NFC wrapper (Android)

A tiny Android app (no dependencies) that loads PrintLoop in a WebView and adds tap to share: the sender's phone
emulates an NFC Forum Type 4 Tag holding the session link, the receiver's phone reads it and the page joins from it.

It is a convenience, not a second client. The page owns the session, the code, the key and the transfer; the app
only moves one URL across a tap.

## 1. Set the production URL

`app/build.gradle.kts` → `siteUrl` (must be `https:`, with the trailing slash). It feeds two things from one value:
`BuildConfig.SITE_URL`, which the WebView loads and every link is checked against, and the manifest placeholder
`siteHost`, which is the host in the deep link.

The app broadcasts, accepts and opens links on that host only. Anything else goes to the real browser.

## 2. Build

Status: built by CI on every change under `android/` (Actions ▸ **android** ▸ latest run ▸ *Artifacts*). The
first green run of that workflow is the only evidence the Kotlin in this folder compiles.

**Without Android Studio (GitHub Actions, nothing installed locally).** Push to `main` with a change under
`android/`, or run the **android** workflow from the Actions tab (`Run workflow`). When it finishes, download
`printloop-nfc-debug-apk` from the run's *Artifacts* section: that zip holds `app-debug.apk`, which installs on a
phone (allow "install unknown apps" for your browser or file manager).

The APK is debug-signed with the key GitHub generates for that run, so it installs and runs but will not update over
an APK you built yourself — uninstall first. If you ever want a release-signed build, it needs a keystore in
repository secrets and a `release` step; nothing else here changes.

- **Android Studio:** open this folder, let it sync (it creates the Gradle wrapper), then Build ▸ Build APK(s).
- **Command line:** `gradle wrapper` once (needs Gradle 8.7+), then `./gradlew assembleDebug`.
  APK: `app/build/outputs/apk/debug/app-debug.apk`.

The Gradle wrapper files are not committed: nothing here can build an Android app without the SDK, so a checked-in
wrapper would be the only unverified part of the project. CI supplies Gradle 8.9 itself.

## 3. What the page calls

`pages/share.js` does all of this itself; this is the contract, for anyone changing either side.

| Call | When the page makes it |
|---|---|
| `AndroidNFC.isNfcSupported()` / `isNfcEnabled()` | to decide whether to offer tap at all |
| `AndroidNFC.startBroadcast(link)` | sender, once the code and the key exist and the link is worth reading |
| `AndroidNFC.stopBroadcast()` | transfer done, stopped, code expired, or the page left |
| `AndroidNFC.startListen()` | receiver, on the six-digit screen with no code yet |
| `AndroidNFC.stopListen()` | the moment a code is joined, or the page is left |
| `AndroidNFC.openNfcSettings()` | when NFC is off and the user taps the hint |

The app calls back into the page with `window.__plNfc(url)` when it reads a tag. That is the same handshake as a
scanned QR, so a tap and a scan cannot drift apart.

Link format, identical to the QR:

```
https://<host>/#share=<six digits>&k=<key>
```

The key stays in the `#fragment`, so the tap is end to end for the same reason the scan is.

## 4. Test

1. Install on the sender (NFC on, screen on and unlocked). Open Share ▸ Send, add a file.
2. **iPhone XS or newer (iOS 14+ is safest):** wake the screen and hold the top back of the iPhone to the back of
   the Android. A Safari banner appears; tap it. Older iPhones (7/8/X) have no background tag reading: add
   "NFC Tag Reader" to Control Center and tap it first.
3. **Another Android:** open Share ▸ Receive and just tap. Phones with this app read it in the app; unmodified
   phones open the link in the browser and join from there.

## Known limits

- Google blocks sign-in inside WebViews. The wrapper opens other hosts in the real browser, so Google sign-in
  returns to the browser, not the app. Use email-code sign-in in the wrapper (or sign in once in the browser).
- HCE needs the screen on. The link is readable by any phone that touches the back of yours while it waits: that is
  the point, so keep it to the moment you are sharing. It stops when the transfer starts, is stopped, the code
  expires, or the page is left.
- A phone emulating a tag is an ISO-DEP card, not an NDEF tag: `Ndef.get()` returns null for it. `Type4Reader.kt`
  speaks the Type 4 Tag sequence itself and keeps the platform reader only for real sticker tags.
