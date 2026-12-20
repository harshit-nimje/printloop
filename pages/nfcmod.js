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

export const RELEASE = "https://github.com/harshit-nimje/printloop/releases/download/nfc/printloop-nfc.apk";
export const MODULE_MB = "0.8";
const PKG = "app.printloop.nfc", SCHEME = "printloopnfc", KEY = "pl-nfc-mod", PREF = "pl-nfc";

const get = k => { try { return localStorage.getItem(k) } catch (_) { return null } };
const set = (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k) } catch (_) { } };

// Android only, and never iOS: iOS cannot emulate a tag from an app either, so the row must not exist there.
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
 * "Is it installed?" — asked the only way the web can ask: launch it and watch whether the tab left. If the module
 * is missing, Chrome follows the fallback to the download and this page unloads, so the timer below never lands.
 * If it is there, the tab stays put and the module is remembered.
 */
export function probe() {
  const at = location.href;
  setTimeout(() => { if (location.href === at) set(KEY, "1") }, 1200);
  try { location.href = intentUrl("ping") } catch (_) { }
}
export const forget = () => set(KEY, "");
