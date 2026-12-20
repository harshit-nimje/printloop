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

// The switch is the page's own preference and nothing more. The two versions that claimed to know whether the
// module was installed both lied: "the tab did not navigate, so the app launched" is false when Chrome silently
// ignores an intent, and a remembered flag outlives an uninstall. There is no probe to test because there is no
// probe: what is left is one key, and it is read by exactly the two functions below.
import { nfcWanted, setNfcWanted, nfcDevice } from "../pages/nfcmod.js";

const fakeBrowser = (ua = "Mozilla/5.0 (Linux; Android 14; Pixel 7)") => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
  };
  // Node 21+ ships a read-only global `navigator`, so assigning it throws on CI and passes on Node 20. Redefine it.
  Object.defineProperty(globalThis, "navigator", { value: { userAgent: ua }, configurable: true, writable: true });
  return store;
};

test("the switch is the only state the page keeps, and it defaults to off", () => {
  fakeBrowser();
  assert.equal(nfcWanted(), false);
  setNfcWanted(true);
  assert.equal(nfcWanted(), true);
  setNfcWanted(false);
  assert.equal(nfcWanted(), false);
});

test("nothing is remembered about the module itself", () => {
  const store = fakeBrowser();
  setNfcWanted(true);
  assert.deepEqual([...store.keys()], ["pl-nfc"], "a second key is a claim the page cannot make");
});

test("the row exists on Android and never on iOS", () => {
  fakeBrowser();
  assert.equal(nfcDevice(), true);
  fakeBrowser("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)");
  assert.equal(nfcDevice(), false);
});
