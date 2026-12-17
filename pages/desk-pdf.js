// desk-pdf.js — the batch, as one document.
//
// The counter's whole promise is "hit print once". A browser cannot drive the printer, but it can hand the printer
// one file instead of twelve, with the copies already in it and a front page that says what the machine has to be
// set to. So this module does three things and nothing else:
//
//   · the copies are baked in (pages repeated), so the print dialog stays on 1 copy and nobody has to trust it
//   · a blank goes behind an odd two-sided file, so the next student's page 1 is not on the back of the last one's
//   · a cover sheet names every order, its code, its sheets and its price
//
// It is pure on purpose. No DOM, no fetch, no globals: the desk passes in the engine (pdf-lib) and a way to get
// bytes, so test/shop-pdf.test.mjs can run the same code in Node over real PDFs and count the pages it produces.
import { pickupCode, padFor, sheetsOf, money } from "./core.js";

const A4 = [595.28, 841.89];
const M = 42;

const cut = (t, n) => { t = String(t || ""); return t.length > n ? t.slice(0, n - 1) + "\u2026" : t };

/* What the operator has to set on the machine before pressing anything. 7.4.0 — this is the line that makes the
   batch honest: a colour file and a black-and-white one cannot come out of the same run, so the desk never puts
   them in one document, and the cover says which setting this document is for.
   7.36.0 — the rule moved to pages/rules.js: the desk's board counts what is coming in by this label, and that
   count happens in the worker, which imports rules.js and not this file. Re-exported so the batch builder's own
   importers stay as they were. */
export { printerOf } from "./rules.js";

/* The cover. Drawn rather than rendered from HTML because it has to live inside the same document as the pages it
   describes: one file, one print, nothing to pair up afterwards. Paginates at 34 rows. */
export async function cover(lib, doc, { name, group, orders, printer, at = new Date(), code }) {
  const font = await doc.embedFont(lib.StandardFonts.Helvetica);
  const bold = await doc.embedFont(lib.StandardFonts.HelveticaBold);
  const grey = lib.rgb(.42, .45, .5), ink = lib.rgb(.07, .09, .11), rule = lib.rgb(.8, .82, .85);
  const sheets = orders.reduce((s, o) => s + sheetsOf(o), 0);
  const total = orders.reduce((s, o) => s + o.amount, 0);
  const sides = [...new Set(orders.map(o => (o.two ? "2-sided" : "1-sided")))].join(" + ");
  const cols = { n: 0, file: 22, spec: 300, sheets: 372, paid: 404, code: 505 };

  let page, y;
  const fresh = (first) => {
    page = doc.addPage(A4);
    y = A4[1] - M;
    if (!first) {
      page.drawText((name || "PrintLoop") + " \u00b7 batch sheet (continued)", { x: M, y, size: 9, font: bold, color: grey });
      y -= 18;
    }
  };
  const text = (t, x, size, opts = {}) => page.drawText(String(t), { x: M + x, y, size, font: opts.bold ? bold : font, color: opts.grey ? grey : ink });
  const head = () => {
    page.drawText("#", { x: M + cols.n, y, size: 7.5, font: bold, color: grey });
    page.drawText("FILE", { x: M + cols.file, y, size: 7.5, font: bold, color: grey });
    page.drawText("SPEC", { x: M + cols.spec, y, size: 7.5, font: bold, color: grey });
    page.drawText("SHEETS", { x: M + cols.sheets, y, size: 7.5, font: bold, color: grey });
    page.drawText("PAID", { x: M + cols.paid, y, size: 7.5, font: bold, color: grey });
    page.drawText("CODE", { x: M + cols.code, y, size: 7.5, font: bold, color: grey });
    page.drawLine({ start: { x: M, y: y - 4 }, end: { x: A4[0] - M, y: y - 4 }, thickness: .7, color: rule });
    y -= 16;
  };

  fresh(true);
  page.drawText(name || "PrintLoop", { x: M, y, size: 15, font: bold, color: ink }); y -= 17;
  page.drawText("Batch sheet \u00b7 " + (group.name || "Class") + (group.batch ? " \u00b7 batch " + group.batch : "")
    + (code ? " \u00b7 code " + code : ""), { x: M, y, size: 11, font, color: ink }); y -= 14;
  // the one instruction the paper cannot carry: which machine, and how it is set
  page.drawText("Set the printer to: " + (printer || "Black & white \u00b7 A4") + " \u00b7 " + sides + " \u00b7 copies 1",
    { x: M, y, size: 9.5, font: bold, color: ink }); y -= 13;
  page.drawText(orders.length + " orders \u00b7 " + sheets + " sheets \u00b7 " + money(total) + " collected \u00b7 " + at.toLocaleString("en-IN"), { x: M, y, size: 8.5, font, color: grey }); y -= 22;
  head();

  orders.forEach((o, i) => {
    if (y < M + 40) { fresh(false); head() }
    text(String(i + 1).padStart(2, "0"), cols.n, 8.5, { grey: true });
    text(cut(o.file, 44), cols.file, 8.5);
    text((o.pages + "p\u00d7" + o.copies) + " " + (o.two ? "2s" : "1s"), cols.spec, 8);
    text(String(sheetsOf(o)), cols.sheets, 8.5);
    text(money(o.amount), cols.paid, 8.5);
    text(pickupCode(o.id), cols.code, 9, { bold: true });
    y -= 13;
  });

  if (y < M + 46) { fresh(false); head() }
  page.drawLine({ start: { x: M, y: y + 8 }, end: { x: A4[0] - M, y: y + 8 }, thickness: .7, color: rule });
  y -= 4;
  text("Total", cols.spec, 9, { bold: true });
  text(sheets + " sheets", cols.sheets, 9, { bold: true });
  text(money(total), cols.paid, 9, { bold: true });
  y -= 20;
  page.drawText("Paid before printing. Tick each file as it comes off the tray \u2014 the code is what the student shows at the counter.",
    { x: M, y, size: 7.5, font, color: grey });
}

/* One order's pages, appended to `out`, copies included.
   ---------------------------------------------------------------------------------------------
   7.6.0 — this used to be three lines inside the loop, and it printed a batch that was only the cover sheet. A PDF
   that pdf-lib cannot find a page tree in still *loads* (lenient parsing, zero pages, no throw), so the order counted
   as merged and contributed nothing: the counter got a bill and no documents. A file with no pages is now a failure
   with a sentence, and a photo of a page — which is most of what a class actually sends — is embedded instead. */
// the desk hands over a Blob (a fetch), a test hands over a Uint8Array: both are just bytes here
const bytesOf = async v => { const x = await v; return x instanceof Uint8Array ? x : x instanceof ArrayBuffer ? new Uint8Array(x) : new Uint8Array(await x.arrayBuffer()) };
const u8 = buf => (buf instanceof Uint8Array ? buf : new Uint8Array(buf));
const isPng = b => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
const isJpg = b => b.length > 3 && b[0] === 0xff && b[1] === 0xd8;

async function addOne(lib, out, o, buf) {
  const copies = Math.max(1, o.copies || 1);
  let pages = [];
  try {
    const src = await lib.PDFDocument.load(buf, { ignoreEncryption: true }), n = src.getPageCount();
    // the price is on the pages the student declared (the server only counts PDFs up to 8 MB): a file that holds
    // more than were paid for is held back, not printed at the smaller price
    if (n > (o.pages || 1)) throw new Error(`has ${n} pages, paid for ${o.pages || 1}`);
    if (n > 0) pages = await out.copyPages(src, src.getPageIndices());
    else throw new Error("no readable pages");
  } catch (e) {
    // not a PDF, or a PDF with nothing in it: a photograph of the page is still a page to print
    const b = u8(buf);
    if (/paid for/.test(e.message)) throw e;
    const img = isPng(b) ? await out.embedPng(buf).catch(() => null)
      : isJpg(b) ? await out.embedJpg(buf).catch(() => null) : null;
    if (!img) throw new Error(/no readable pages/.test(e.message) ? "no readable pages" : "not a PDF this browser can read");
    const m = 24, w = A4[0] - m * 2, h = A4[1] - m * 2;
    const k = Math.min(w / img.width, h / img.height);
    const dw = img.width * k, dh = img.height * k;
    // each copy is its own sheet, as it was priced: two-sided, the next copy must not land on this one's back
    for (let c = 0; c < copies; c++) {
      out.addPage(A4).drawImage(img, { x: (A4[0] - dw) / 2, y: (A4[1] - dh) / 2, width: dw, height: dh });
      for (let i = 0; i < padFor(1, o.two); i++) out.addPage(A4);
    }
    return;
  }
  // a two-sided print with an odd file would put the next page 1 (the next copy's, or the next student's) on its
  // back: pad after every copy, the same rule the runner flow has always used (pages/core.js padFor). The price
  // counts sheets per copy, so this is also what was paid for.
  for (let c = 0; c < copies; c++) {
    for (const p of pages) out.addPage(p);
    for (let i = 0; i < padFor(pages.length, o.two); i++) out.addPage(A4);
  }
}

/* Every order in a batch, merged. `getBytes(id)` is the caller's problem (the desk passes a fetch with the staff
   key), which is what keeps this file testable without a server. Copies are repeated here rather than left to the
   print dialog: a batch of sixty is printed by someone in a hurry.

   `withCover` is opt-in: a cover sheet in front of the stack reads as a bill, not a batch, so the desk passes false
   for every print. The cover() builder stays for anyone who asks for it with withCover: true. */
export async function mergeBatch(lib, { name, group, orders, printer, getBytes, at = new Date(), withCover, code }) {
  const out = await lib.PDFDocument.create();
  const coverWanted = withCover === true;
  if (coverWanted) await cover(lib, out, { name, group, orders, printer, at, code });
  let ok = 0, failed = [];
  // 7.28.0 — the bytes are fetched four at a time instead of one after another: a twenty-five-file batch was
  // twenty-five round trips before the printer started, which on the shop's wifi is the difference between "prints
  // while they wait" and "prints after they gave up". The merge itself stays serial and in the list's own order,
  // because the order of the stack is the thing the counter reads out loud.
  const got = new Map(), q = [...orders];
  await Promise.all(Array.from({ length: Math.min(4, q.length) }, async () => {
    while (q.length) {
      const o = q.shift();
      try { got.set(o.id, { buf: await bytesOf(getBytes(o.id)) }) }
      catch (e) { got.set(o.id, { error: e }) }
    }
  }));
  for (const o of orders) {
    const g = got.get(o.id) || { error: new Error("not fetched") };
    if (g.error) { failed.push({ id: o.id, file: o.file, error: g.error.message }); continue }
    try { await addOne(lib, out, o, g.buf); ok++ }
    catch (e) { failed.push({ id: o.id, file: o.file, error: e.message }) }
  }
  return { bytes: await out.save(), merged: ok, failed, withCover: coverWanted };
}

/* The batch's own four digits, so the counter and the student can name the same stack out loud. Derived from the
   order ids, so it needs no column: the same batch always says the same number. */
export const batchCode = ids => {
  let h = 11;
  for (const id of [...ids].sort().join(",")) h = (h * 31 + id.charCodeAt(0)) % 10000;
  return String(h).padStart(4, "0");
};
