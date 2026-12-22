// The link the QR carries, and the parser that reads it back off a scan.
// A drift between the two is silent: the scan lands on the site and joins nothing.
//
// 8.1.11 — this file was share-nfc.test.mjs and half of it tested the tap-to-send module: the intent string Chrome
// parsed, the one preference key the page kept, and the Android-only row. The module, android/ and its workflow are
// gone; what is left is the link, which the QR is the only reader of now.
import test from "node:test";
import assert from "node:assert/strict";
import { parseScan, shareLink } from "../pages/share.js";

test("the link carries the code and the key in the fragment", () => {
  const l = shareLink("https://printloop.pages.dev/", "482913", "Zm9vYmFy");
  assert.equal(l, "https://printloop.pages.dev/#share=482913&k=Zm9vYmFy");
  assert.deepEqual(parseScan(l), { code: "482913", key: "Zm9vYmFy" });
});

test("a session with no WebCrypto broadcasts a link without a key", () => {
  const l = shareLink("https://printloop.pages.dev/", "482913", "");
  assert.equal(l, "https://printloop.pages.dev/#share=482913");
  assert.deepEqual(parseScan(l), { code: "482913", key: "" });
});

test("the key stays in the fragment, so a scanned link is end to end", () => {
  const u = new URL(shareLink("https://printloop.pages.dev/", "482913", "Zm9vYmFy"));
  assert.equal(u.search, "");
  assert.equal(u.hash, "#share=482913&k=Zm9vYmFy");
});

test("a six-digit code is read out of anything a scanner can hand over", () => {
  assert.deepEqual(parseScan("482913"), { code: "482913", key: "" });
  assert.deepEqual(parseScan("the code is 482913 ok"), { code: "482913", key: "" });
  assert.equal(parseScan("4829131"), null, "seven digits is not a code");
  assert.equal(parseScan("nothing here"), null);
});
