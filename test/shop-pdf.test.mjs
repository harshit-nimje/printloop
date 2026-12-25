// 7.1.0 — the batch document, tested over real PDFs. The merge is the whole point of the desk (one file, one print),
// so it is checked as a document and not as a promise: page counts, the padding rule, and a corrupt file that must
// be skipped rather than taking the batch down with it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pickupCode, padFor } from "../pages/core.js";

let lib = null;
try { lib = await import("pdf-lib") } catch { lib = null }
const skip = lib ? false : "npm i -D pdf-lib";

const pdf = async (pages) => {
  const d = await lib.PDFDocument.create();
  for (let i = 0; i < pages; i++) d.addPage([595.28, 841.89]);
  return d.save();
};

const group = { gid: "g1", name: "COMP · TE · A", batch: 1 };
const order = (id, pages, two, extra = {}) => ({
  id, file: id + ".pdf", pages, copies: 1, colour: false, two, size: "A4", amount: 10, state: "paid",
  at: 0, note: "", utr: "", owner: { name: "Student " + id, batch: 1 }, ...extra,
});

test("a batch is one document: every file, and a blank behind an odd two-sided one", { skip }, async () => {
  const { mergeBatch } = await import("../pages/desk-pdf.js");
  const orders = [order("a", 2, true), order("b", 3, true), order("c", 1, false)];
  const bytes = { a: await pdf(2), b: await pdf(3), c: await pdf(1) };
  const r = await mergeBatch(lib, { name: "SFIT Xerox", group, orders, getBytes: async id => bytes[id], at: new Date(0) });
  assert.equal(r.withCover, false);

  assert.equal(r.merged, 3);
  assert.deepEqual(r.failed, []);
  const out = await lib.PDFDocument.load(r.bytes);
  // 2 + (3 + 1 pad) + 1 = 7, no cover
  assert.equal(out.getPageCount(), 2 + 3 + padFor(3, true) + 1);
});

test("copies are baked in, and colour or A3 never shares a batch", { skip }, async () => {
  const { mergeBatch, printerOf } = await import("../pages/desk-pdf.js");
  const orders = [order("a", 2, false, { copies: 3 })];
  const r = await mergeBatch(lib, { name: "X", group, orders, getBytes: async () => await pdf(2) });
  // one order, so no cover: 2 pages x 3 copies
  assert.equal(r.withCover, false);
  assert.equal((await lib.PDFDocument.load(r.bytes)).getPageCount(), 6);
  const withCover = await mergeBatch(lib, { name: "X", group, orders, getBytes: async () => await pdf(2), withCover: true });
  assert.equal((await lib.PDFDocument.load(withCover.bytes)).getPageCount(), 1 + 6);
  // the desk buckets by these strings, so two orders that share one are printed together and two that do not are not
  assert.equal(printerOf(order("x", 1, false, { colour: false, size: "A4" })), "Black & white \u00b7 A4");
  assert.equal(printerOf(order("x", 1, false, { colour: true, size: "A4" })), "Colour \u00b7 A4");
  assert.equal(printerOf(order("x", 1, false, { colour: false, size: "A3" })), "Black & white \u00b7 A3");
});

test("one file prints as itself: no cover sheet in front of a single page", { skip }, async () => {
  const { mergeBatch } = await import("../pages/desk-pdf.js");
  const r = await mergeBatch(lib, { name: "X", group, orders: [order("a", 2, false)], getBytes: async () => await pdf(2) });
  assert.equal(r.withCover, false);
  assert.equal((await lib.PDFDocument.load(r.bytes)).getPageCount(), 2, "a single file carried a cover sheet");
  // two files are stitched back to back with no cover either; the cover is opt-in
  const two = await mergeBatch(lib, { name: "X", group, orders: [order("a", 1, false), order("b", 1, false)], getBytes: async () => await pdf(1) });
  assert.equal(two.withCover, false);
  assert.equal((await lib.PDFDocument.load(two.bytes)).getPageCount(), 1 + 1);
});

test("a PDF with no pages is a failure, not an empty merge", { skip }, async () => {
  const { mergeBatch } = await import("../pages/desk-pdf.js");
  // a real PDF with an empty page tree. pdf-lib parses it, finds no pages, and does not throw — the order counted as
  // merged and contributed nothing, so the batch printed the cover sheet alone and looked exactly like a bill.
  const empty = new TextEncoder().encode("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
  const r = await mergeBatch(lib, { name: "X", group, orders: [order("a", 1, false)], getBytes: async () => empty });
  assert.equal(r.merged, 0);
  assert.equal(r.failed.length, 1);
  assert.match(r.failed[0].error, /no readable pages|not a PDF/);
});

test("a photo of a page prints: a PNG is embedded, not skipped", { skip }, async () => {
  const { mergeBatch } = await import("../pages/desk-pdf.js");
  const png = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));
  const r = await mergeBatch(lib, { name: "X", group, orders: [order("a", 1, false, { copies: 2 })], getBytes: async () => png, withCover: false });
  assert.equal(r.merged, 1);
  assert.deepEqual(r.failed, []);
  assert.equal((await lib.PDFDocument.load(r.bytes)).getPageCount(), 2, "two copies of one photo are two pages");
});

test("a broken file is skipped, named, and the rest of the batch still prints", { skip }, async () => {
  const { mergeBatch } = await import("../pages/desk-pdf.js");
  const orders = [order("a", 1, false), order("bad", 1, false), order("c", 1, false)];
  const bytes = { a: await pdf(1), bad: new Uint8Array([1, 2, 3, 4]), c: await pdf(1) };
  const r = await mergeBatch(lib, { name: "X", group, orders, getBytes: async id => bytes[id] });
  assert.equal(r.merged, 2);
  assert.equal(r.failed.length, 1);
  assert.equal(r.failed[0].file, "bad.pdf");
  assert.equal((await lib.PDFDocument.load(r.bytes)).getPageCount(), 1 + 1);
});

test("a class of sixty, cover opted in: the cover still paginates", { skip }, async () => {
  const { mergeBatch } = await import("../pages/desk-pdf.js");
  const orders = Array.from({ length: 60 }, (_, i) => order("o" + i, 1, false));
  const one = await pdf(1);
  const r = await mergeBatch(lib, { name: "X", group, orders, getBytes: async () => one, withCover: true });
  const out = await lib.PDFDocument.load(r.bytes);
  // two cover sheets (34 rows a page) + sixty one-page files
  assert.ok(out.getPageCount() >= 60 + 2, "the cover did not paginate: " + out.getPageCount());
});

test("the pickup code is four digits, stable, and not a constant", () => {
  const seen = new Set();
  for (const id of ["aBc123", "zz", "k3j9f2", "x", "aBc123"]) {
    const c = pickupCode(id);
    assert.match(c, /^\d{4}$/);
    seen.add(c);
  }
  assert.ok(seen.size >= 4, "too many ids share a code");
  // 8.1.15 — the line that used to be here called pickupCode("aBc123") twice and compared the two answers: true
  // by definition. The desk, the batch PDF and the student's card show the same code because all three import
  // this function, so that is the claim: the number is pinned, and the three take it from core.js.
  assert.equal(pickupCode("aBc123"), "3799");
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  for (const f of ["pages/desk.js", "pages/desk-pdf.js", "pages/shopflow.js"])
    assert.match(read(f), /import \{[^}]*\bpickupCode\b[^}]*\} from "\.\/core\.js"/, `${f} does not take pickupCode from core.js`);
});
