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
