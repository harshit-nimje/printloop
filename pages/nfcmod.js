// pages/nfcmod.js — the tap module: a headless Android helper, driven from this page with intent:// links.
//
// Why a separate install exists at all: a web page cannot emulate an NFC tag. Web NFC reads and writes NDEF, and
// Host Card Emulation is out of scope for it — while the sender's whole job is to BE a tag. So the phone needs
// native code, and this is the smallest native code that can do the job: no icon, no WebView, no INTERNET, no
// camera. It listens for three intents from this page and holds one URL.
//
// Two constraints shape everything below.
//
// 1. Chrome will not launch another app without a tap. So arming is a button on the Share screen, never a side
//    effect of a setting being on. The setting decides whether that button is offered at all.
// 2. A web page cannot ask Android "is this package installed" — there is no API for it, and the two things that
//    looked like one both lied: "the tab did not navigate, so the app launched" is false when Chrome silently
//    ignores an intent, and a remembered flag survives the app being uninstalled. So nothing here claims the
//    module is installed. The switch is the page's own preference; whether a tap actually lands is a fact only the
//    other phone can settle, and the copy says so instead of guessing.
import { h } from "./ui.js";

export const RELEASE = "https://github.com/harshit-nimje/printloop/releases/download/nfc/printloop-nfc.apk";
export const MODULE_MB = "0.8";
const PKG = "app.printloop.nfc", SCHEME = "printloopnfc", PREF = "pl-nfc";

const get = k => { try { return localStorage.getItem(k) } catch (_) { return null } };
const set = (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k) } catch (_) { } };

// Android only, and never iOS: iOS cannot emulate a tag from an app either, so the card must not exist there.
export const nfcDevice = () => {
  try { return /Android/i.test(navigator.userAgent) && !/iPhone|iPad|iPod/i.test(navigator.userAgent) } catch (_) { return false }
};
export const nfcWanted = () => get(PREF) === "1";
export const setNfcWanted = on => set(PREF, on ? "1" : "");

/**
 * intent://<data>#Intent;scheme=…;package=…;S.browser_fallback_url=…;end
 *
 * `data` becomes the URI's opaque part, so `on?link=…` arrives as printloopnfc://on?link=…. Everything in the
 * query is encoded once by URLSearchParams, which is what keeps the share link's own `#` out of the extras
 * delimiter. A missing module is not an error to detect: Chrome follows the fallback, and the fallback is the
 * download. One code path, no guessing.
 */
export function intentUrl(path, query = {}) {
  const q = new URLSearchParams(query).toString();
  return `intent://${path}${q ? "?" + q : ""}#Intent;scheme=${SCHEME};package=${PKG}` +
    `;S.browser_fallback_url=${encodeURIComponent(RELEASE)};end`;
}

// Both of these must be called from a click: Chrome drops a launch that has no user gesture behind it.
export function arm(link, until) {
  try { location.href = intentUrl("on", { link, exp: until }) ; return true } catch (_) { return false }
}
export function disarm() {
  try { location.href = intentUrl("off"); return true } catch (_) { return false }
}

/**
 * The Settings card. It lives here, not in app.js, for the reason the 1k-line rule exists: the feature owns its
 * markup, its copy and its three states, and app.js only has to place one call and route three taps.
 *
 * Absent on iOS on purpose — no iOS app may emulate a tag, only read one, so a row there would be a control that
 * can never move.
 */
export function tapCard() {
  if (!nfcDevice()) return null;
  const on = nfcWanted();
  return h("div", { class: "pcard" }, h("h3", null, "Tap to send"),
    h("div", { class: "prow" }, h("span", null, "Touch two phones to send"),
      h("button", { class: "tgl", role: "switch", "aria-checked": String(on), "data-act": "nfctgl", "aria-label": "Tap to send" })),
    h("div", { class: "sub", style: "margin-top:8px;line-height:1.5" },
      on ? "Share offers a tap next to the code." : "Turn this on and Share offers a tap instead of a code."),
    // no "installed" claim: the page cannot see another app, and the two things that looked like a check both lied
    h("button", { class: "act ghost", style: "margin-top:8px", "data-act": "nfcget" }, "Get the module"),
    h("div", { class: "sub", style: "margin-top:6px;line-height:1.5" },
      "It is a separate 0.8 MB app with no icon. If a tap does nothing, it is not installed \u2014 the Share screen says the same thing rather than pretending."));
}

const download = () => { try { location.href = RELEASE } catch (_) { } };

/**
 * What "Get" opens: the three prompts Android shows between a browser download and an installed app.
 *
 * None of this is a trick and none of it disables anything. An APK that did not come from the Play Store is
 * always "unknown source", and one Play Protect has never seen is always "not scanned" \u2014 so the honest thing is
 * to say which prompt comes next and what the safe answer to it is. Switching Play Protect off for the whole
 * phone is the wrong answer and is not suggested here; the prompt is per install.
 */
export function installSheet() {
  return [
    h("h2", null, "Install the tap module"),
    h("div", { class: "sub" },
      `${MODULE_MB} MB from this project's own GitHub release. Android asks twice on the way in \u2014 both prompts are its normal sideload checks, not a problem with the file.`),
    h("div", { class: "bill" },
      ...[
        ["Download it", "Chrome saves printloop-nfc.apk to your Downloads."],
        ["Allow this source", "Open the file. Android says unknown apps are blocked: tap Settings on that prompt, allow Chrome, then come back and open it again."],
        ["Install anyway", "Play Protect may call it unscanned \u2014 every APK from outside the Play Store is. Tap More details \u2192 Install anyway. Do not turn Play Protect off for the whole phone; this prompt is per install."],
        ["Turn NFC on", "The module cannot present a tag with NFC off, and the phone gives no other sign. Settings \u2192 Connected devices \u2192 NFC."],
      ].map(([t, d], k) => h("div", { class: "bl" },
        h("span", null, `${k + 1} \u00b7 ${t}`, h("small", null, d))))),
    h("button", { class: "big", "data-act": "nfcdl" }, "Download the APK"),
    h("div", { class: "sub center", style: "margin-top:10px;line-height:1.5" },
      "No icon appears and there is nothing to open \u2014 that is the design, not a failed install. To confirm it landed: Settings \u2192 Apps \u2192 PrintLoop."),
  ];
}

// The card's taps, in one place. Returns true when it handled the action, so app.js can ask and move on.
export function tapAct(act, refresh, sheet) {
  if (act === "nfcget") { sheet ? sheet(installSheet()) : download(); return true }
  if (act === "nfcdl") { download(); return true }
  if (act === "nfctgl") { setNfcWanted(!nfcWanted()); refresh?.(); return true }
  return false;
}
