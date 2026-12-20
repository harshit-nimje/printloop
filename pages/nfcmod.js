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
// 2. A web page cannot ask Android "is this package installed" — there is no API for it. What it CAN see is
//    whether the launch fell through to the fallback URL. That is the only honest signal, and it is used once:
//    the page learns the module is there the first time it actually reaches it, and remembers.
import { h } from "./ui.js";

export const RELEASE = "https://github.com/harshit-nimje/printloop/releases/download/nfc/printloop-nfc.apk";
export const MODULE_MB = "0.8";
const PKG = "app.printloop.nfc", SCHEME = "printloopnfc", KEY = "pl-nfc-mod", PREF = "pl-nfc";

const get = k => { try { return localStorage.getItem(k) } catch (_) { return null } };
const set = (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k) } catch (_) { } };

// Android only, and never iOS: iOS cannot emulate a tag from an app either, so the card must not exist there.
export const nfcDevice = () => {
  try { return /Android/i.test(navigator.userAgent) && !/iPhone|iPad|iPod/i.test(navigator.userAgent) } catch (_) { return false }
};
export const nfcInstalled = () => get(KEY) === "1";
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
 * "Is it installed?" — asked the only way the web can ask: launch it and watch whether the tab left.
 *
 * If the module is missing, Chrome follows the fallback to the download and this page unloads, so `done` never
 * runs. If it is there, the tab stays put and `done` marks it. `done` is not optional politeness: without it the
 * card kept saying "not installed" until the whole app was reloaded, which is exactly what the first version of
 * this file did.
 */
export function probe(done) {
  const at = location.href;
  setTimeout(() => { if (location.href === at) { set(KEY, "1"); try { done?.() } catch (_) { } } }, 1200);
  try { location.href = intentUrl("ping") } catch (_) { }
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
  const have = nfcInstalled(), on = nfcWanted();
  return h("div", { class: "pcard" }, h("h3", null, "Tap to send"),
    h("div", { class: "prow" }, h("span", null, "Touch two phones to send"),
      have
        ? h("button", { class: "tgl", role: "switch", "aria-checked": String(on), "data-act": "nfctgl", "aria-label": "Tap to send" })
        : h("button", { class: "act ghost", "data-act": "nfcget" }, "Get")),
    h("div", { class: "sub", style: "margin-top:8px;line-height:1.5" },
      have
        ? (on ? "The Share screen offers a tap; the tag carries one session's link and stops with it."
              : "Turn this on and Share offers a tap instead of a code.")
        : `A ${MODULE_MB} MB module from GitHub. It installs with no icon and never opens on its own \u2014 it only answers a tap.`),
    have ? null : h("button", { class: "act ghost", style: "margin-top:8px", "data-act": "nfccheck" }, "Already installed? Check"));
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
      ].map(([t, d], k) => h("div", { class: "bl" },
        h("span", null, `${k + 1} \u00b7 ${t}`, h("small", null, d))))),
    h("button", { class: "big", "data-act": "nfcdl" }, "Download the APK"),
    h("div", { class: "sub center", style: "margin-top:10px;line-height:1.5" },
      "It installs with no icon and no screen to open. Come back to this row and it turns into a switch."),
  ];
}

// The card's taps, in one place. Returns true when it handled the action, so app.js can ask and move on.
export function tapAct(act, refresh, sheet) {
  if (act === "nfcget") { sheet ? sheet(installSheet()) : download(); return true }
  if (act === "nfcdl") { download(); return true }
  if (act === "nfccheck") { probe(refresh); return true }
  if (act === "nfctgl") { setNfcWanted(!nfcWanted()); refresh?.(); return true }
  return false;
}
