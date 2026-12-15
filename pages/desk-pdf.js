// desk-pdf.js — the batch, as one document.
//
// The counter's whole promise is "hit print once". A browser cannot drive the printer, but it can hand the printer
// one file instead of twelve, and that is the difference between a batch and twelve interruptions. So this module
// does the one thing that matters: every paid file in a class, in arrival order, behind a cover sheet the shop can
// tick off — order number, spec, sheet count, what was paid, and the four-digit pickup code for each.
//
// It is pure on purpose. No DOM, no fetch, no globals: the desk passes in the engine (pdf-lib) and a way to get
// bytes, so test/shop-pdf.test.mjs can run the same code in Node over real PDFs and count the pages it produces.
// That test is the reason this file exists as a file rather than as forty lines inside desk.js.
import { pickupCode, padFor } from "./core.js";

const A4 = [595.28, 841.89];
const M = 42;

const sheetsOf = o => (o.two ? Math.ceil(o.pages / 2) : o.pages) * o.copies;
const money = n => "Rs " + (Math.round(+n || 0));
const cut = (t, n) => { t = String(t || ""); return t.length > n ? t.slice(0, n - 1) + "\u2026" : t };

/* The cover. Drawn rather than rendered from HTML because it has to live inside the same document as the pages it
   describes: one file, one print, nothing to pair up afterwards. Paginates at 34 rows, so a class of sixty prints
   two cover sheets and still names every order. */
export async function cover(lib, doc, { name, group, orders, at = new Date() }) {
  const font = await doc.embedFont(lib.StandardFonts.Helvetica);
  const bold = await doc.embedFont(lib.StandardFonts.HelveticaBold);
  const grey = lib.rgb(.42, .45, .5), ink = lib.rgb(.07, .09, .11), rule = lib.rgb(.8, .82, .85);
  const sheets = orders.reduce((s, o) => s + sheetsOf(o), 0);
  const total = orders.reduce((s, o) => s + o.amount, 0);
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
  page.drawText("Batch sheet \u00b7 " + (group.name || "Class") + (group.batch ? " \u00b7 batch " + group.batch : ""), { x: M, y, size: 11, font, color: ink }); y -= 14;
  page.drawText(orders.length + " orders \u00b7 " + sheets + " sheets \u00b7 " + money(total) + " collected \u00b7 " + at.toLocaleString("en-IN"), { x: M, y, size: 8.5, font, color: grey }); y -= 22;
  head();

  orders.forEach((o, i) => {
    if (y < M + 40) { fresh(false); head() }
    text(String(i + 1).padStart(2, "0"), cols.n, 8.5, { grey: true });
    text(cut(o.file, 44), cols.file, 8.5);
    text((o.pages + "p\u00d7" + o.copies) + " " + (o.colour ? "clr" : "b&w") + " " + (o.two ? "2s" : "1s"), cols.spec, 8);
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

/* Every paid order in a class, merged. `getBytes(id)` is the caller's problem (the desk passes a fetch with the
   staff key), which is what keeps this file testable without a server. */
export async function mergeBatch(lib, { name, group, orders, getBytes, at = new Date() }) {
  const out = await lib.PDFDocument.create();
  await cover(lib, out, { name, group, orders, at });
  let ok = 0, failed = [];
  for (const o of orders) {
    try {
      const src = await lib.PDFDocument.load(await getBytes(o.id), { ignoreEncryption: true });
      for (const p of await out.copyPages(src, src.getPageIndices())) out.addPage(p);
      // a two-sided batch with an odd file would print the next student's page 1 on its back: pad it, the same rule
      // the runner flow has always used (pages/core.js padFor)
      for (let i = 0; i < padFor(o.pages, o.two); i++) out.addPage(A4);
      ok++;
    } catch (e) { failed.push({ id: o.id, file: o.file, error: e.message }) }
  }
  return { bytes: await out.save(), merged: ok, failed };
}
