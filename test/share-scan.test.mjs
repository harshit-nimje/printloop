// What a scanned QR can be: the sender's own link, a bare code, or a link with junk around it.
import test from "node:test";
import assert from "node:assert/strict";
import { parseScan } from "../pages/share.js";

test("a scanned link carries the code and the key", () => {
  assert.deepEqual(parseScan("https://printloop.pages.dev/#share=482913&k=Zm9vYmFy"), { code: "482913", key: "Zm9vYmFy" });
});

test("a scanned link without a key still yields the code", () => {
  assert.deepEqual(parseScan("https://printloop.pages.dev/#share=482913"), { code: "482913", key: "" });
});

test("a bare six digits works, and so does a code wrapped in noise", () => {
  assert.deepEqual(parseScan("482913"), { code: "482913", key: "" });
  assert.deepEqual(parseScan("code: 482913 — ask Aarav"), { code: "482913", key: "" });
});

test("anything else is refused instead of guessed", () => {
  assert.equal(parseScan(""), null);
  assert.equal(parseScan("https://example.com/hello"), null);
  assert.equal(parseScan("12345"), null);
  assert.equal(parseScan("1234567"), null);
});
