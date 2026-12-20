// The link the QR carries and the link a tap carries are one string, built by one helper.
// A drift between them is silent: the tap lands on the site and joins nothing.
import test from "node:test";
import assert from "node:assert/strict";
import { parseScan, nfcLink } from "../pages/share.js";

test("a tap carries the same link as the QR, key in the fragment", () => {
  const l = nfcLink("https://printloop.pages.dev/", "482913", "Zm9vYmFy");
  assert.equal(l, "https://printloop.pages.dev/#share=482913&k=Zm9vYmFy");
  assert.deepEqual(parseScan(l), { code: "482913", key: "Zm9vYmFy" });
});

test("a session with no WebCrypto broadcasts a link without a key", () => {
  const l = nfcLink("https://printloop.pages.dev/", "482913", "");
  assert.equal(l, "https://printloop.pages.dev/#share=482913");
  assert.deepEqual(parseScan(l), { code: "482913", key: "" });
});

test("the key stays in the fragment, so the tap is end to end like the scan", () => {
  const u = new URL(nfcLink("https://printloop.pages.dev/", "482913", "Zm9vYmFy"));
  assert.equal(u.search, "");
  assert.equal(u.hash, "#share=482913&k=Zm9vYmFy");
});

// The module is launched by an intent, and every character of that string matters: Chrome parses the part after
// `intent://` as the URI, and everything from `#Intent;` as extras. A link that is not encoded once would split the
// extras delimiter, and the tag would arm with half a session.
import { intentUrl, RELEASE } from "../pages/nfcmod.js";

test("an intent carries the share link encoded once, and a fallback for a missing module", () => {
  const link = nfcLink("https://printloop.pages.dev/", "482913", "Zm9vYmFy");
  const u = intentUrl("on", { link, exp: 1730000000000 });
  assert.match(u, /^intent:\/\/on\?/);
  assert.match(u, /#Intent;scheme=printloopnfc;package=app\.printloop\.nfc;S\.browser_fallback_url=/);
  assert.ok(u.endsWith(";end"));
  // the share link's own `#` is encoded, so the only `#Intent;` is the real one
  assert.equal(u.split("#Intent;").length, 2);
  assert.ok(!u.includes("#share="), "the fragment of the share link leaked into the extras");
  assert.ok(u.includes("share%3D482913"), "the code is not in the intent");
  assert.ok(u.includes(encodeURIComponent(RELEASE)), "a missing module has nowhere to fall back to");
});

test("off and ping carry no session", () => {
  assert.equal(intentUrl("off"), "intent://off#Intent;scheme=printloopnfc;package=app.printloop.nfc;S.browser_fallback_url=" +
    encodeURIComponent(RELEASE) + ";end");
  assert.ok(intentUrl("ping").startsWith("intent://ping#Intent;"));
});

// The check button. It used to write the flag and never repaint, so the card kept saying "not installed" until the
// whole app was reloaded — and every press re-downloaded the module because nothing had been marked.
import { probe, nfcInstalled, setNfcWanted, nfcWanted } from "../pages/nfcmod.js";

// A browser where an intent that resolves leaves the tab where it is, and one that does not is followed as a
// navigation. That difference IS the detection, so the stub has to model it rather than pretend.
const fakeBrowser = (href, resolves = true) => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
  };
  let at = href;
  globalThis.location = {
    get href() { return at },
    set href(v) { if (!v.startsWith("intent:") || !resolves) at = v },
  };
  return store;
};

test("a launch that stays on the page marks the module installed and repaints", async () => {
  fakeBrowser("https://printloop.pages.dev/");
  assert.equal(nfcInstalled(), false);
  let repaints = 0;
  probe(() => repaints++);
  await new Promise(r => setTimeout(r, 1300));
  assert.equal(nfcInstalled(), true, "the module was reached but the page still calls it missing");
  assert.equal(repaints, 1, "nothing repainted: the row would only update on a full reload");
});

test("a launch that fell through to the download marks nothing", async () => {
  const store = fakeBrowser("https://printloop.pages.dev/", false);
  let repaints = 0;
  probe(() => repaints++);                // Chrome followed the fallback: the module is not there
  await new Promise(r => setTimeout(r, 1300));
  assert.equal(nfcInstalled(), false, "a missing module was marked installed");
  assert.equal(repaints, 0);
  assert.equal(store.has("pl-nfc-mod"), false);
});

test("the switch is the page's own state, not the module's", () => {
  fakeBrowser("https://printloop.pages.dev/");
  setNfcWanted(true);
  assert.equal(nfcWanted(), true);
  setNfcWanted(false);
  assert.equal(nfcWanted(), false);
});
