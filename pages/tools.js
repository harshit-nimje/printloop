import { parseRange } from "./core.js";
import { h, mountAll, fileIco } from "./ui.js";
let P = null; // pdf-lib loaded on first use, not on page load
export const lib = () => P || (P = new Promise((res, rej) => {
  if (window.PDFLib) return res(window.PDFLib);
  // pinned version + SRI, so a swapped file on the CDN is refused instead of running next to the session token
  const s = document.createElement("script"); s.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js";
  s.integrity = "sha384-weMABwrltA6jWR8DDe9Jp5blk+tZQh7ugpCsF3JwSA53WZM9/14PjS5LAJNHNjAI"; s.crossOrigin = "anonymous";
  s.onload = () => res(window.PDFLib); s.onerror = () => { P = null; rej(new Error("Couldn\u2019t load the PDF engine. Check your connection.")) }; document.head.appendChild(s);
}));
export const pdfPages = async f => (await (await lib()).PDFDocument.load(await f.arrayBuffer(), { ignoreEncryption: true })).getPageCount();

let J = null, PJ = null; // zip and page-render engines, loaded on first use like pdf-lib
const cdn = (src, integrity, key) => new Promise((res, rej) => {
  const s = document.createElement("script"); s.src = src; s.integrity = integrity; s.crossOrigin = "anonymous";
  s.onload = () => res();
  s.onerror = () => { if (key === "zip") J = null; else PJ = null; rej(new Error("Couldn\u2019t load the " + (key === "zip" ? "zip" : "PDF reader") + " engine. Check your connection.")) };
  document.head.appendChild(s);
});
const jszip = () => J || (J = window.JSZip ? Promise.resolve(window.JSZip) : cdn("https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js", "sha384-+mbV2IY1Zk/X1p/nWllGySJSUN8uMs+gUAN10Or95UBH0fpj6GfKgPmgC5EXieXG", "zip").then(() => window.JSZip));
const pdfjs = () => PJ || (PJ = (window.pdfjsLib ? Promise.resolve(window.pdfjsLib) : cdn("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js", "sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e", "pdf").then(() => window.pdfjsLib))
  .then(p => { p.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js"; return p }));

/* ---------- helpers ---------- */
const bytes = async f => new Uint8Array(await f.arrayBuffer());
const kb = n => n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
const MM = 2.8346, A4 = [595, 842];
const san = t => String(t == null ? "" : t).replace(/\u20B9\s?/g, "Rs ").replace(/\t/g, " ").replace(/[^\x09\x0A\x0D\x20-\x7E\u00A0-\u00FF\u2018-\u201D\u2013\u2014\u2022\u2026]/g, "?");
const load = async (L, f) => L.PDFDocument.load(await f.arrayBuffer(), { ignoreEncryption: true });
const bmp = f => createImageBitmap(f).catch(() => { throw new Error("That image format can\u2019t be read here. Try a JPG or PNG.") });
async function canv(f, max, q, type = "image/png") {
  const bm = await bmp(f), k = Math.min(1, max / Math.max(bm.width, bm.height)), c = document.createElement("canvas");
  c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k);
  const x = c.getContext("2d"); if (type === "image/jpeg") { x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height) } // JPEG has no alpha: transparent pixels came out black
  x.drawImage(bm, 0, 0, c.width, c.height); bm.close();
  return new Promise(r => c.toBlob(r, type, q));
}
const wrap = (f, text, sz, max) => {
  const out = [];
  for (const para of san(text).split(/\r?\n/)) {
    let line = "";
    for (const w of para.split(/\s+/)) { const t = line ? line + " " + w : w; if (f.widthOfTextAtSize(t, sz) > max && line) { out.push(line); line = w } else line = t }
    out.push(line);
  }
  return out;
};
const fit = (f, t, sz, max) => { while (sz > 8 && f.widthOfTextAtSize(t, sz) > max) sz--; return sz };
// A page with /Rotate is shown turned, so draw in the coordinates the reader sees, not the raw page's
const view = (L, p) => {
  const r = ((p.getRotation().angle % 360) + 360) % 360, { width: w, height: hh } = p.getSize(), side = r % 180;
  return { width: side ? hh : w, height: side ? w : hh, rotate: a => L.degrees(a + r),
    put: (x, y) => r === 90 ? { x: w - y, y: x } : r === 180 ? { x: w - x, y: hh - y } : r === 270 ? { x: y, y: hh - x } : { x, y } };
};
const pdfBlob = async d => new Blob([await d.save()], { type: "application/pdf" });

/* ---------- page render + zip engines ---------- */
export const openPdf = async f => (await pdfjs()).getDocument({ data: new Uint8Array(await f.arrayBuffer()) }).promise;
async function pageCanvas(doc, n, scale) {
  const pg = await doc.getPage(n), vp = pg.getViewport({ scale }), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(vp.width)); c.height = Math.max(1, Math.round(vp.height));
  await pg.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
  return c;
}
async function splitPdf(L, f, n) {
  const src = await load(L, f), N = src.getPageCount(), zip = new (await jszip())(), base = f.name.replace(/\.pdf$/i, "");
  for (let i = 0; i < N; i += n) {
    const d = await L.PDFDocument.create(), ix = [];
    for (let j = i; j < Math.min(N, i + n); j++) ix.push(j);
    (await d.copyPages(src, ix)).forEach(p => d.addPage(p));
    zip.file(`${base}-${i + 1}${Math.min(N, i + n) > i + 1 ? "_" + Math.min(N, i + n) : ""}.pdf`, await d.save());
  }
  return { blob: await zip.generateAsync({ type: "blob" }), name: base + "-split.zip", note: Math.ceil(N / n) + " files \u00b7 " + N + " pages" };
}
async function pdfJpg(f, dpi) {
  const doc = await openPdf(f), zip = new (await jszip())(), base = f.name.replace(/\.pdf$/i, "");
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      const c = await pageCanvas(doc, p, dpi / 72), b = await new Promise(r => c.toBlob(r, "image/jpeg", .9));
      zip.file(`${base}-${String(p).padStart(2, "0")}.jpg`, b);
    }
  } finally { doc.destroy() }
  return { blob: await zip.generateAsync({ type: "blob" }), name: base + "-jpg.zip", note: doc.numPages + " images at " + dpi + " dpi" };
}
async function orderPdf(L, f, order) {
  if (!order.length) throw new Error("Keep at least one page");
  const src = await load(L, f), d = await L.PDFDocument.create();
  (await d.copyPages(src, order)).forEach(p => d.addPage(p));
  return { blob: await pdfBlob(d), name: f.name.replace(/\.pdf$/i, "") + "-ordered.pdf", note: order.length + " of " + src.getPageCount() + " pages kept" };
}
async function blackoutPdf(L, f, rects) {
  const d = await load(L, f), { rgb } = L;
  for (const p of d.getPages()) {
    const v = view(L, p);
    for (const r of rects) {
      const a = v.put(r.x * v.width, (1 - r.y - r.h) * v.height), b = v.put((r.x + r.w) * v.width, (1 - r.y) * v.height);
      p.drawRectangle({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y), color: rgb(0, 0, 0) });
    }
  }
  return { blob: await pdfBlob(d), name: f.name.replace(/\.pdf$/i, "") + "-blacked.pdf", note: rects.length + " box" + (rects.length === 1 ? "" : "es") + " on every page" };
}
async function scanPdf(L, files) {
  const d = await L.PDFDocument.create();
  for (const f of files) {
    const im = await d.embedJpg(await bytes(await scan(f, { m: "clean" }))), s = Math.min(535 / im.width, 782 / im.height);
    d.addPage([595, 842]).drawImage(im, { x: (595 - im.width * s) / 2, y: (842 - im.height * s) / 2, width: im.width * s, height: im.height * s });
  }
  return { blob: await pdfBlob(d), name: "scan.pdf", note: files.length + " page" + (files.length === 1 ? "" : "s") + " \u00b7 cleaned" };
}

/* ---------- tool engines (all on-device) ---------- */
async function textPdf(L, text) {
  const { PDFDocument, StandardFonts } = L, d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica);
  const W = 595, H = 842, mg = 56, sz = 11, lh = 15;
  let p = d.addPage([W, H]), y = H - mg;
  for (const l of wrap(f, text, sz, W - 2 * mg)) { if (y < mg) { p = d.addPage([W, H]); y = H - mg } p.drawText(l, { x: mg, y, size: sz, font: f }); y -= lh }
  return d;
}

async function nup(L, f, n) {
  const { PDFDocument, rgb } = L, src = await load(L, f), N = src.getPageCount(), out = await PDFDocument.create();
  const emb = await out.embedPdf(src, src.getPageIndices()), rot = src.getPages().map(p => ((p.getRotation().angle % 360) + 360) % 360);
  const land = n === 2, W = land ? 842 : 595, H = land ? 595 : 842, cols = 2, rows = land ? 1 : 2, cw = W / cols, ch = H / rows, m = 10;
  for (let i = 0; i < N; i += n) {
    const pg = out.addPage([W, H]);
    for (let j = 0; j < n && i + j < N; j++) {
      const e = emb[i + j], q = rot[i + j], ew = q % 180 ? e.height : e.width, eh = q % 180 ? e.width : e.height;
      const c = j % cols, r = Math.floor(j / cols), s = Math.min((cw - 2 * m) / ew, (ch - 2 * m) / eh), w = ew * s, hh = eh * s;
      const x = c * cw + (cw - w) / 2, y = H - (r + 1) * ch + (ch - hh) / 2;
      // /Rotate turns clockwise; drawPage turns counter-clockwise about its anchor, so anchor on the matching corner
      const at = q === 90 ? { x, y: y + hh } : q === 180 ? { x: x + w, y: y + hh } : q === 270 ? { x: x + w, y } : { x, y };
      pg.drawPage(e, { ...at, width: e.width * s, height: e.height * s, rotate: L.degrees(-q) });
      pg.drawRectangle({ x, y, width: w, height: hh, borderWidth: .4, borderColor: rgb(.8, .8, .8) });
    }
  }
  return { d: out, N, sheets: Math.ceil(N / n) };
}

async function photoPdf(L, f, o) {
  const { PDFDocument, rgb } = L, [mw, mh] = o.size, w = mw * MM, hh = mh * MM, gap = 6, mg = 20;
  const cols = Math.floor((A4[0] - 2 * mg + gap) / (w + gap)), rows = Math.floor((A4[1] - 2 * mg + gap) / (hh + gap)), tot = cols * rows;
  if (!tot) throw new Error("That photo size doesn\u2019t fit on A4");
  const n = o.n === "max" ? tot : Math.min(+o.n, tot);
  const bm = await bmp(f), ar = mw / mh, sw = Math.min(bm.width, bm.height * ar), sh = sw / ar, sx = (bm.width - sw) / 2, sy = (bm.height - sh) * .25;
  const c = document.createElement("canvas"); c.width = Math.round(mw * 12); c.height = Math.round(mh * 12);
  const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(bm, sx, sy, sw, sh, 0, 0, c.width, c.height);
  const d = await PDFDocument.create(), im = await d.embedJpg(await bytes(await new Promise(r => c.toBlob(r, "image/jpeg", .92)))), p = d.addPage(A4);
  const x0 = (A4[0] - (cols * w + (cols - 1) * gap)) / 2;
  for (let i = 0; i < n; i++) {
    const cx = x0 + (i % cols) * (w + gap), cy = A4[1] - mg - (Math.floor(i / cols) + 1) * hh - Math.floor(i / cols) * gap;
    p.drawImage(im, { x: cx, y: cy, width: w, height: hh });
    p.drawRectangle({ x: cx, y: cy, width: w, height: hh, borderWidth: .4, borderColor: rgb(.6, .6, .6) });
  }
  return { d, n };
}

async function scan(f, o) {
  const bm = await bmp(f), k = Math.min(1, 2400 / Math.max(bm.width, bm.height)), c = document.createElement("canvas");
  c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k);
  const x = c.getContext("2d", { willReadFrequently: true }); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(bm, 0, 0, c.width, c.height); bm.close();
  const im = x.getImageData(0, 0, c.width, c.height), d = im.data, clean = o.m === "clean";
  let lo = 0, hi = 255;
  if (clean) { // auto-levels: paper (most pixels) goes white, ink goes black
    const hist = new Uint32Array(256); for (let i = 0; i < d.length; i += 4) hist[Math.round(.299 * d[i] + .587 * d[i + 1] + .114 * d[i + 2])]++;
    const at = pc => { let s = 0, t = pc * c.width * c.height; for (let v = 0; v < 256; v++) { s += hist[v]; if (s >= t) return v } return 255 };
    lo = at(.03); hi = Math.max(lo + 40, at(.7) * .92);
  }
  for (let i = 0; i < d.length; i += 4) {
    let g = .299 * d[i] + .587 * d[i + 1] + .114 * d[i + 2];
    if (clean) g = Math.max(0, Math.min(255, (g - lo) * 255 / (hi - lo)));
    d[i] = d[i + 1] = d[i + 2] = g;
  }
  x.putImageData(im, 0, 0);
  return new Promise(r => c.toBlob(r, "image/jpeg", .9));
}

async function coverPdf(L, o) {
  const { PDFDocument, StandardFonts, rgb } = L, d = await PDFDocument.create();
  const R = await d.embedFont(StandardFonts.Helvetica), B = await d.embedFont(StandardFonts.HelveticaBold), [W, H] = A4, p = d.addPage(A4), ink = rgb(.08, .09, .11);
  p.drawRectangle({ x: 28, y: 28, width: W - 56, height: H - 56, borderWidth: 2, borderColor: ink });
  p.drawRectangle({ x: 36, y: 36, width: W - 72, height: H - 72, borderWidth: .6, borderColor: ink });
  const ctr = (t, y, f, s, max = W - 140) => { t = san(t); s = fit(f, t, s, max); p.drawText(t, { x: (W - f.widthOfTextAtSize(t, s)) / 2, y, size: s, font: f, color: ink }) };
  ctr(o.college.toUpperCase(), H - 110, B, 20);
  p.drawLine({ start: { x: 120, y: H - 128 }, end: { x: W - 120, y: H - 128 }, thickness: 1, color: ink });
  ctr((o.doc || "ASSIGNMENT").toUpperCase(), H - 250, B, 36);
  let y = H - 300; for (const l of wrap(R, o.topic || "", 16, W - 160).slice(0, 4)) { ctr(l, y, R, 16); y -= 22 }
  const rows = [["Subject", o.subject], ["Name", o.name], ["Roll No.", o.roll], ["Class", o.cls], ["Submitted to", o.to], ["Date", o.date]];
  y = 400;
  for (const [l, v] of rows) {
    p.drawText(l + ":", { x: 90, y, size: 12, font: B, color: ink });
    p.drawText(san(v), { x: 200, y: y + 2, size: fit(R, san(v), 14, W - 300), font: R, color: ink });
    p.drawLine({ start: { x: 200, y: y - 4 }, end: { x: W - 90, y: y - 4 }, thickness: .5, color: rgb(.5, .5, .5) });
    y -= 40;
  }
  return d;
}

async function sheetPdf(L, o) {
  const { PDFDocument, rgb } = L, d = await PDFDocument.create(), [W, H] = A4, line = (p, x1, y1, x2, y2, t, c) => p.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: t, color: c });
  const blue = rgb(.62, .72, .88), red = rgb(.9, .45, .45), grey = rgb(.78, .8, .84);
  for (let i = 0; i < +o.pages; i++) {
    const p = d.addPage(A4);
    if (o.t === "ruled" || o.t === "margin") for (let y = H - 70; y >= 40; y -= 24) line(p, 36, y, W - 36, y, .5, blue);
    if (o.t === "margin") { line(p, 72, 30, 72, H - 30, .9, red); line(p, 36, H - 52, W - 36, H - 52, .9, red); line(p, W - 36, 30, W - 36, H - 30, .5, red) }
    if (o.t === "graph") {
      const s = 5 * MM, nx = Math.floor((W - 40) / s), ny = Math.floor((H - 40) / s), x0 = (W - nx * s) / 2, y0 = (H - ny * s) / 2;
      for (let k = 0; k <= nx; k++) line(p, x0 + k * s, y0, x0 + k * s, y0 + ny * s, k % 5 ? .3 : .7, k % 5 ? grey : rgb(.55, .6, .7));
      for (let k = 0; k <= ny; k++) line(p, x0, y0 + k * s, x0 + nx * s, y0 + k * s, k % 5 ? .3 : .7, k % 5 ? grey : rgb(.55, .6, .7));
    }
  }
  return d;
}

async function indexPdf(L, o) {
  const { PDFDocument, StandardFonts, rgb } = L, d = await PDFDocument.create(), B = await d.embedFont(StandardFonts.HelveticaBold), R = await d.embedFont(StandardFonts.Helvetica), [W, H] = A4, p = d.addPage(A4), ink = rgb(.1, .1, .12);
  const title = san(o.title || "INDEX").toUpperCase(); p.drawText(title, { x: (W - B.widthOfTextAtSize(title, 22)) / 2, y: H - 70, size: 22, font: B, color: ink });
  const sub = san(o.who); if (sub) p.drawText(sub, { x: 40, y: H - 98, size: 11, font: R, color: ink });
  const top = H - 115, bot = 40, hd = 30, rows = +o.rows, rh = (top - bot - hd) / rows, xs = [40, 82, 360, 410, 485, W - 40], labels = ["Sr.", "Title / Experiment", "Page", "Date", "Sign"];
  p.drawRectangle({ x: 40, y: bot, width: W - 80, height: top - bot, borderWidth: 1, borderColor: ink });
  for (let i = 0; i <= rows; i++) { const y = top - hd - i * rh; p.drawLine({ start: { x: 40, y }, end: { x: W - 40, y }, thickness: i ? .4 : 1, color: i ? rgb(.6, .6, .65) : ink }) }
  xs.slice(1, -1).forEach(x => p.drawLine({ start: { x, y: bot }, end: { x, y: top }, thickness: .6, color: ink }));
  labels.forEach((l, i) => p.drawText(l, { x: xs[i] + 6, y: top - 19, size: 10, font: B, color: ink }));
  return d;
}

/* ---------- catalogue ---------- */
// state for the two tools that need a canvas: the page grid and the blackout sheet
let ord = [], ordImg = [], ordSel = -1, ordBusy = false, ordDead = false, ordHist = [], bx = [], bPage = 0, bxImg = null, bxPage = -1, bxDrag = null, bxBusy = false, bxDead = false;
const bxRect = d => ({ x: Math.min(d.x0, d.x1), y: Math.min(d.y0, d.y1), w: Math.abs(d.x1 - d.x0), h: Math.abs(d.y1 - d.y0) });
const CATS = { pdf: ["PDF tools", "var(--accent)"], img: ["Images & photos", "var(--done)"], doc: ["Print-ready pages", "var(--urgent)"] };
const RG = { k: "rg", t: "text", l: "Pages (e.g. 1-3,5)", ph: "1-3,5", def: "" };
const TL = [
  { id: "nup", cat: "pdf", name: "Fit on sheet", desc: "2 or 4 pages per sheet. Fewer pages, smaller bill.", ic: "M4 4h7v16H4zM13 4h7v16h-7z", acc: "application/pdf",
    f: [{ k: "n", t: "pick", l: "Pages per sheet", c: [["2 per sheet", 2], ["4 per sheet", 4]], def: 2 }],
    run: async (L, [f], o) => { const r = await nup(L, f, +o.n); return { blob: await pdfBlob(r.d), name: "fit-" + o.n + "up.pdf", note: r.N + " pages \u2192 " + r.sheets + (r.sheets === 1 ? " sheet" : " sheets") } } },
  { id: "merge", cat: "pdf", name: "Merge PDFs", desc: "Join files into one, in your order.", ic: "M4 7h10M4 12h10M4 17h10M18 9v6M15 12h6", acc: "application/pdf", multi: 1,
    run: async (L, files) => { const d = await L.PDFDocument.create(); for (const f of files) { const s = await load(L, f); (await d.copyPages(s, s.getPageIndices())).forEach(p => d.addPage(p)) } return { blob: await pdfBlob(d), name: "merged.pdf", note: d.getPageCount() + " pages" } } },
  { id: "extract", cat: "pdf", name: "Pick pages", desc: "Keep only the pages you list, in that order.", ic: "M7 3h7l5 5v13H7zM14 3v5h5", acc: "application/pdf", f: [{ ...RG, l: "Pages to keep, in order (e.g. 1-3,5 or 4,2)" }],
    run: async (L, [f], o) => { const s = await load(L, f), ix = parseRange(o.rg, s.getPageCount()); if (!ix.length) throw new Error("No valid pages in that range"); const d = await L.PDFDocument.create(); (await d.copyPages(s, ix)).forEach(p => d.addPage(p)); return { blob: await pdfBlob(d), name: "pages.pdf", note: ix.length + " of " + s.getPageCount() + " pages kept" } } },
  { id: "delete", cat: "pdf", name: "Remove pages", desc: "Drop the pages you don\u2019t want.", ic: "M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13", acc: "application/pdf", f: [{ ...RG, l: "Pages to remove (e.g. 2,4-6)" }],
    run: async (L, [f], o) => { const s = await load(L, f), n = s.getPageCount(), gone = new Set(parseRange(o.rg, n)); if (!gone.size) throw new Error("No valid pages in that range"); const keep = s.getPageIndices().filter(i => !gone.has(i)); if (!keep.length) throw new Error("That would remove every page"); const d = await L.PDFDocument.create(); (await d.copyPages(s, keep)).forEach(p => d.addPage(p)); return { blob: await pdfBlob(d), name: "trimmed.pdf", note: gone.size + " removed, " + keep.length + " left" } } },
  { id: "rotate", cat: "pdf", name: "Rotate pages", desc: "Fix sideways or upside-down pages.", ic: "M20 11a8 8 0 10-2.3 5.7M20 4v7h-7", acc: "application/pdf",
    f: [{ k: "a", t: "pick", l: "Turn", c: [["90\u00b0 right", 90], ["180\u00b0", 180], ["90\u00b0 left", 270]], def: 90 }, { ...RG, l: "Which pages? Leave empty for all" }],
    run: async (L, [f], o) => { const s = await load(L, f), pg = s.getPages(), ix = o.rg.trim() ? parseRange(o.rg, pg.length) : pg.map((_, i) => i); if (!ix.length) throw new Error("No valid pages in that range"); ix.forEach(i => pg[i].setRotation(L.degrees((pg[i].getRotation().angle + +o.a) % 360))); return { blob: await pdfBlob(s), name: "rotated.pdf", note: ix.length + (ix.length === 1 ? " page" : " pages") + " turned" } } },
  { id: "numbers", cat: "pdf", name: "Page numbers", desc: "Stamp 1, 2, 3\u2026 at the bottom.", ic: "M9 4L7 20M17 4l-2 16M4 9h16M3 15h16", acc: "application/pdf",
    f: [{ k: "pos", t: "pick", l: "Position", c: [["Centre", "c"], ["Right", "r"], ["Left", "l"]], def: "c" }, { k: "of", t: "pick", l: "Style", c: [["3", 0], ["3 / 12", 1]], def: 0 }],
    run: async (L, [f], o) => { const s = await load(L, f), ft = await s.embedFont(L.StandardFonts.Helvetica), pg = s.getPages(); pg.forEach((p, i) => { const v = view(L, p), width = v.width, t = o.of ? (i + 1) + " / " + pg.length : String(i + 1), w = ft.widthOfTextAtSize(t, 10); p.drawText(t, { ...v.put(o.pos === "c" ? (width - w) / 2 : o.pos === "r" ? width - 36 - w : 36, 20), rotate: v.rotate(0), size: 10, font: ft, color: L.rgb(.2, .2, .2) }) }); return { blob: await pdfBlob(s), name: "numbered.pdf", note: pg.length + " pages numbered" } } },
  { id: "mark", cat: "pdf", name: "Watermark", desc: "Light diagonal text on every page.", ic: "M4 20L12 4l8 16M7.5 14h9", acc: "application/pdf", f: [{ k: "t", t: "text", l: "Text", ph: "DRAFT", def: "DRAFT" }],
    run: async (L, [f], o) => { const s = await load(L, f), ft = await s.embedFont(L.StandardFonts.HelveticaBold), t = san(o.t.trim() || "DRAFT"), c = Math.SQRT1_2; s.getPages().forEach(p => { const v = view(L, p), w = v.width, hh = v.height, sz = Math.min(110, Math.hypot(w, hh) * .7 / Math.max(t.length * .6, 1)), tw = ft.widthOfTextAtSize(t, sz); p.drawText(t, { ...v.put(w / 2 - tw / 2 * c + .3 * sz * c, hh / 2 - tw / 2 * c - .3 * sz * c), size: sz, font: ft, color: L.rgb(.55, .55, .55), opacity: .28, rotate: v.rotate(45) }) }); return { blob: await pdfBlob(s), name: "watermarked.pdf", note: "" } } },

  { id: "img", cat: "img", name: "Images \u2192 PDF", desc: "Photos of notes into one PDF.", ic: "M4 5h16v14H4zM4 15l5-5 4 4 3-3 4 4", acc: "image/*", multi: 1,
    run: async (L, files) => { const d = await L.PDFDocument.create(); for (const f of files) { const b = await bytes(f), im = /jpe?g/i.test(f.type) ? await d.embedJpg(b) : f.type === "image/png" ? await d.embedPng(b) : await d.embedPng(await bytes(await canv(f, 4000, 1))), [W, H] = A4, s = Math.min((W - 40) / im.width, (H - 40) / im.height, 1), w = im.width * s, hh = im.height * s; d.addPage(A4).drawImage(im, { x: (W - w) / 2, y: (H - hh) / 2, width: w, height: hh }) } return { blob: await pdfBlob(d), name: "images.pdf", note: files.length + (files.length === 1 ? " page" : " pages") } } },
  { id: "scan", cat: "img", name: "Clean scan", desc: "Whiten paper, darken ink. Prints cheaper.", ic: "M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3M4 12h16", acc: "image/*",
    f: [{ k: "m", t: "pick", l: "Mode", c: [["Clean scan", "clean"], ["Grayscale", "gray"]], def: "clean" }],
    run: async (L, [f], o) => { const b = await scan(f, o); return { blob: b, name: f.name.replace(/\.\w+$/, "") + "-scan.jpg", note: "" } } },
  { id: "photo", cat: "img", name: "Passport photos", desc: "One photo \u2192 a cut-ready A4 sheet.", ic: "M12 12a3 3 0 100-6 3 3 0 000 6zM6 20a6 6 0 0112 0", acc: "image/*",
    f: [{ k: "size", t: "pick", l: "Size", c: [["35\u00d745 mm", [35, 45]], ["2\u00d72 in", [50.8, 50.8]], ["25\u00d735 mm", [25, 35]]], def: [35, 45] }, { k: "n", t: "pick", l: "How many", c: [["6", 6], ["12", 12], ["Fill page", "max"]], def: 12 }],
    run: async (L, [f], o) => { const r = await photoPdf(L, f, o); return { blob: await pdfBlob(r.d), name: "photos.pdf", note: r.n + " photos on one A4 sheet" } } },
  { id: "shrink", cat: "img", name: "Shrink image", desc: "Smaller file for uploads and forms.", ic: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5", acc: "image/*",
    f: [{ k: "q", t: "pick", l: "Quality", c: [["Small", .5], ["Medium", .7], ["High", .85]], def: .7 }, { k: "mx", t: "pick", l: "Longest side", c: [["1000 px", 1000], ["1600 px", 1600], ["2400 px", 2400]], def: 1600 }],
    run: async (L, [f], o) => { const b = await canv(f, o.mx, o.q, "image/jpeg"); return { blob: b, name: f.name.replace(/\.\w+$/, "") + "-small.jpg", note: kb(f.size) + " \u2192 " + kb(b.size) } } },
  { id: "sign", cat: "img", name: "Signature", desc: "Draw once, get a transparent PNG.", ic: "M3 17c3-6 5-9 6-9s-1 7 1 7 3-5 5-5 1 3 3 3M3 21h18", acc: null, noPrint: 1, verb: "Make PNG",
    f: [{ k: "ink", t: "pick", l: "Ink", c: [["Black", "#14171C"], ["Blue", "#1B3FBF"]], def: "#14171C" }],
    run: async (L, _f, o, root) => {
      const c = root.querySelector("#sg"), x = c.getContext("2d"), { width: w, height: hh } = c, d = x.getImageData(0, 0, w, hh).data;
      let x1 = w, y1 = hh, x2 = 0, y2 = 0; for (let y = 0; y < hh; y++) for (let xx = 0; xx < w; xx++) if (d[(y * w + xx) * 4 + 3]) { if (xx < x1) x1 = xx; if (xx > x2) x2 = xx; if (y < y1) y1 = y; if (y > y2) y2 = y }
      if (x2 < x1) throw new Error("Draw your signature first");
      const pad = 12, o2 = document.createElement("canvas"); o2.width = x2 - x1 + 1 + 2 * pad; o2.height = y2 - y1 + 1 + 2 * pad; o2.getContext("2d").drawImage(c, x1 - pad, y1 - pad, o2.width, o2.height, 0, 0, o2.width, o2.height);
      return { blob: await new Promise(r => o2.toBlob(r, "image/png")), name: "signature.png", note: "Transparent background" } } },

  { id: "cover", cat: "doc", name: "Cover page", desc: "Assignment or journal front page.", ic: "M6 3h12v18H6zM9 8h6M9 12h6M9 16h3", acc: null, noPrint: 0,
    f: [{ k: "college", t: "text", l: "College", def: "St. Francis Institute of Technology" }, { k: "doc", t: "text", l: "Heading", def: "Assignment" }, { k: "topic", t: "text", l: "Title / topic", ph: "Unit 2: Filter design" },
      { k: "subject", t: "text", l: "Subject" }, { k: "name", t: "text", l: "Name" }, { k: "roll", t: "text", l: "Roll no." }, { k: "cls", t: "text", l: "Class", ph: "TE EXTC B" }, { k: "to", t: "text", l: "Submitted to", ph: "Prof. " }, { k: "date", t: "text", l: "Date", def: () => new Date().toLocaleDateString("en-GB") }],
    run: async (L, _f, o) => ({ blob: await pdfBlob(await coverPdf(L, o)), name: "cover-page.pdf", note: "" }) },
  { id: "sheet", cat: "doc", name: "Ruled & graph sheets", desc: "Blank pages to print on demand.", ic: "M5 6h14M5 10h14M5 14h14M5 18h14", acc: null,
    f: [{ k: "t", t: "pick", l: "Type", c: [["Ruled", "ruled"], ["Margin ruled", "margin"], ["Graph (5 mm)", "graph"]], def: "ruled" }, { k: "pages", t: "pick", l: "Pages", c: [["1", 1], ["2", 2], ["5", 5], ["10", 10]], def: 1 }],
    run: async (L, _f, o) => ({ blob: await pdfBlob(await sheetPdf(L, o)), name: o.t + "-sheets.pdf", note: o.pages + (+o.pages === 1 ? " page" : " pages") }) },
  { id: "index", cat: "doc", name: "Index page", desc: "Journal index table with Sign column.", ic: "M4 5h16v14H4zM4 10h16M10 5v14", acc: null,
    f: [{ k: "title", t: "text", l: "Heading", def: "Index" }, { k: "who", t: "text", l: "Subject / name (optional)", ph: "DSP Lab \u00b7 Harshit \u00b7 Roll 42" }, { k: "rows", t: "pick", l: "Rows", c: [["10", 10], ["15", 15], ["20", 20]], def: 15 }],
    run: async (L, _f, o) => ({ blob: await pdfBlob(await indexPdf(L, o)), name: "index-page.pdf", note: "" }) },
  { id: "text", cat: "doc", name: "Text \u2192 PDF", desc: "Paste notes, get a clean PDF.", ic: "M5 5h14M12 5v14M9 19h6", acc: null, loadTxt: 1,
    f: [{ k: "t", t: "area", l: "Your text", ph: "Paste text\u2026", rows: 9 }],
    run: async (L, _f, o) => { if (!o.t.trim()) throw new Error("Add some text first"); return { blob: await pdfBlob(await textPdf(L, o.t)), name: "notes.pdf", note: "" } } },

  /* ---- added: split, crop, organize, add text, pdf\u2192jpg, compress, blackout, scan ---- */
  { id: "split", cat: "pdf", name: "Split PDF", desc: "One file into many, zipped.", ic: "M12 3v4M12 10v4M12 17v4M3 12h4M10 12h4M17 12h4", acc: "application/pdf", noPrint: 1,
    f: [{ k: "n", t: "pick", l: "Split into", c: [["Every page", 1], ["Every 2 pages", 2], ["Every 5 pages", 5], ["Every 10 pages", 10]], def: 1 }],
    run: async (L, [f], o) => splitPdf(L, f, +o.n) },
  { id: "crop", cat: "pdf", name: "Crop PDF", desc: "Trim the margins before printing.", ic: "M6 2v16h16M2 6h16v16", acc: "application/pdf",
    f: [{ k: "m", t: "pick", l: "Trim each side by", c: [["5 mm", 5], ["10 mm", 10], ["20 mm", 20]], def: 10 }],
    run: async (L, [f], o) => {
      const d = await load(L, f), m = +o.m * MM; let n = 0;
      for (const p of d.getPages()) {
        const b = p.getMediaBox(), w = b.width - 2 * m, hh = b.height - 2 * m;
        if (w < 60 || hh < 60) continue;
        p.setMediaBox(b.x + m, b.y + m, w, hh); p.setCropBox(b.x + m, b.y + m, w, hh); n++;
      }
      if (!n) throw new Error("Those margins are too big for this page size");
      return { blob: await pdfBlob(d), name: f.name.replace(/\.pdf$/i, "") + "-cropped.pdf", note: o.m + " mm off each side \u00b7 " + n + " pages" };
    } },
  { id: "organize", cat: "pdf", name: "Organize pages", desc: "Reorder and drop pages by tapping.", ic: "M4 5h6v6H4zM14 5h6v6h-6zM4 13h6v6H4zM14 13h6v6h-6z", acc: "application/pdf",
    run: async (L, [f]) => { if (!ord.length) throw new Error("Still reading the pages \u2014 give it a second"); return orderPdf(L, f, ord) } },
  { id: "edit", cat: "pdf", name: "Add text", desc: "Type a name, heading or note onto a page.", ic: "M4 20h4L18 10l-4-4L4 16zM14 6l4 4", acc: "application/pdf",
    f: [{ k: "t", t: "text", l: "Text to add", ph: "Your name, a heading, a note\u2026" },
      { k: "at", t: "pick", l: "Where", c: [["Top left", 0], ["Top centre", 1], ["Top right", 2], ["Middle", 4], ["Bottom left", 6], ["Bottom centre", 7], ["Bottom right", 8]], def: 1 },
      { k: "sz", t: "pick", l: "Size", c: [["Small", 9], ["Normal", 12], ["Large", 18], ["Title", 26]], def: 12 },
      { k: "pg", t: "pick", l: "On", c: [["First page", 0], ["Last page", 1], ["Every page", 2]], def: 0 }],
    run: async (L, [f], o) => {
      const t = san(o.t).trim(); if (!t) throw new Error("Type something first");
      const d = await load(L, f), font = await d.embedFont(L.StandardFonts.Helvetica), pages = d.getPages(), sz = +o.sz, at = +o.at, pg = +o.pg, mg = 36;
      const list = pg === 0 ? [pages[0]] : pg === 1 ? [pages[pages.length - 1]] : pages;
      for (const p of list) {
        const v = view(L, p), width = v.width, height = v.height, w = font.widthOfTextAtSize(t, sz), col = at % 3, row = Math.floor(at / 3);
        const x = Math.max(mg, Math.min(width - mg - w, mg + col * (width - 2 * mg - w) / 2));
        const y = Math.max(mg, height - mg - sz - row * (height - 2 * mg - sz) / 2);
        p.drawText(t, { ...v.put(x, y), rotate: v.rotate(0), size: sz, font, color: L.rgb(0, 0, 0) });
      }
      return { blob: await pdfBlob(d), name: f.name.replace(/\.pdf$/i, "") + "-text.pdf", note: list.length + (list.length === 1 ? " page" : " pages") + " marked" };
    } },
  { id: "p2jpg", cat: "pdf", name: "PDF \u2192 JPG", desc: "One image per page, zipped.", ic: "M4 5h16v14H4zM4 15l5-5 4 4 3-3 4 4", acc: "application/pdf", noPrint: 1,
    f: [{ k: "d", t: "pick", l: "Quality", c: [["Screen \u00b7 96 dpi", 96], ["Print \u00b7 150 dpi", 150], ["Sharp \u00b7 200 dpi", 200]], def: 150 }],
    run: async (_L, [f], o) => pdfJpg(f, +o.d) },
  { id: "squeeze", cat: "pdf", name: "Compress PDF", desc: "Rebuilds every page as a sharp image.", ic: "M12 3v6M12 21v-6M5 12h4M15 12h4M9 6l3 3 3-3M9 18l3-3 3 3", acc: "application/pdf",
    f: [{ k: "q", t: "pick", l: "How small", c: [["Smallest", 110], ["Balanced", 150], ["Sharp", 200], ["Keep text", 0]], def: 150 }],
    // 6.14.0 — this used to be a re-save: object streams, same pixels, so on a scan it saved nothing. A real
    // compressor has to throw pixels away, so each page is rendered once and re-embedded as a JPEG at the chosen
    // resolution. "Keep text" is the old pass, kept for the one case it wins: a text PDF that is already tight,
    // where an image would be both bigger and no longer selectable.
    run: async (L, [f], o, root, prog) => {
      const dpi = +o.q, name = f.name.replace(/\.pdf$/i, "") + "-small.pdf";
      const lossless = async () => {
        const d = await load(L, f), b = await d.save({ useObjectStreams: true, addDefaultPage: false });
        return new Blob([b], { type: "application/pdf" });
      };
      if (!dpi) { const blob = await lossless(); return { blob, name, note: kb(f.size) + " \u2192 " + kb(blob.size) + " \u00b7 text kept" } }
      const src = await openPdf(f), out = await L.PDFDocument.create(), n = src.numPages, scale = Math.min(3, dpi / 72);
      try {
        for (let i = 1; i <= n; i++) {
          prog && prog((i - 1) / n);
          const vp = (await src.getPage(i)).getViewport({ scale: 1 });
          const c = await pageCanvas(src, i, scale);
          const jpg = await new Promise(r => c.toBlob(r, "image/jpeg", 0.62 + dpi / 700));
          const im = await out.embedJpg(new Uint8Array(await jpg.arrayBuffer()));
          out.addPage([vp.width, vp.height]).drawImage(im, { x: 0, y: 0, width: vp.width, height: vp.height });
          c.width = 0; c.height = 0;   // a phone holding sixty canvases loses the tab
        }
      } catch (e) { throw new Error("Couldn\u2019t read every page \u2014 " + (e.message || "try another file")) } finally { src.destroy() }
      prog && prog(1);
      const blob = await pdfBlob(out);
      // never hand back something bigger than what went in: fall to the re-save, and say so
      if (blob.size >= f.size) {
        const b2 = await lossless();
        if (b2.size < f.size) return { blob: b2, name, note: kb(f.size) + " \u2192 " + kb(b2.size) + " \u00b7 already tight, re-saved instead" };
        throw new Error("Already compressed \u2014 " + kb(f.size) + " is as small as this file goes");
      }
      return { blob, name, note: kb(f.size) + " \u2192 " + kb(blob.size) + " \u00b7 " + n + (n === 1 ? " page" : " pages") + " at " + dpi + " dpi" };
    } },
  { id: "blackout", cat: "pdf", name: "Black out", desc: "Cover an area with a solid box.", ic: "M4 5h16v14H4zM8 9h8v4H8z", acc: "application/pdf",
    run: async (L, [f]) => { if (!bx.length) throw new Error("Drag a box on the page first"); return blackoutPdf(L, f, bx) } },
  { id: "cam", cat: "img", name: "Scan to PDF", desc: "Photograph pages, get a clean PDF.", ic: "M4 8h3l2-3h6l2 3h3v12H4zM12 17a4 4 0 100-8 4 4 0 000 8", acc: "image/*", multi: 1, capture: "environment",
    run: async (L, files) => scanPdf(L, files) },
];
const BY = Object.fromEntries(TL.map(t => [t.id, t]));
const defaults = t => Object.fromEntries((t.f || []).map(f => [f.k, typeof f.def === "function" ? f.def() : f.def ?? ""]));

const svg = (d, s = 22, sw = 1.8) => h("svg", { width: s, height: s, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": sw, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, h("path", { d }));
const BACK = svg("M15 5l-7 7 7 7", 20, 2);

const CSS = `
.tcat{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:var(--muted);margin-top:8px}
.tcat i{width:8px;height:8px;border-radius:99px;background:var(--c);flex:none}.tcat em{margin-left:auto;font-style:normal;font-weight:500;letter-spacing:0;text-transform:none;font-variant-numeric:tabular-nums}
.tcat .tclr{margin-left:2px;padding:2px 8px;border-radius:99px;background:none;border:1px solid var(--line);color:var(--muted);font:inherit;font-size:11px;letter-spacing:.02em;text-transform:none}.tcat .tclr:active{background:var(--chip);color:var(--ink)}
.tg{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.tc{display:flex;align-items:center;gap:10px;text-align:left;padding:10px;border-radius:14px;background:var(--surface);border:1px solid var(--line);transition:background .15s,border-color .15s}
.tc:hover{border-color:color-mix(in srgb,var(--c) 40%,var(--line))}.tc:active{background:var(--chip)}
.tc[hidden],.trow[hidden],.tsec[hidden]{display:none}
.ti{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;flex:none;background:color-mix(in srgb,var(--c) 13%,transparent);color:var(--c)}
.tcn{flex:1;min-width:0}
.tcn b{display:block;font-size:13px;font-weight:600;line-height:1.2}
.tcn small{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:11.5px;color:var(--muted);line-height:1.25;margin-top:1px}
.tsearch{display:flex;align-items:center;gap:8px;height:44px;padding:0 12px;border-radius:12px;background:var(--surface);border:1px solid var(--line);color:var(--muted);margin:2px 0 12px}
.tsearch input{flex:1;min-width:0;border:0;background:none;outline:none;font:inherit;font-size:14px;color:var(--ink)}
.tsearch input::placeholder{color:var(--muted)}
.og{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:4px}
.ogp{position:relative;padding:0;border:2px solid transparent;border-radius:10px;background:var(--chip);overflow:hidden;line-height:0}
.ogp img{display:block;width:100%;height:auto}
.ogp span{position:absolute;left:4px;bottom:4px;font-size:11px;font-weight:600;line-height:1.5;background:rgba(0,0,0,.62);color:#fff;border-radius:5px;padding:0 5px}
.ogp.on{border-color:var(--accent)}
.trow{display:flex;align-items:center;gap:12px;text-align:left;padding:12px 14px;border-radius:14px;background:var(--surface);border:1px solid var(--line);transition:background .15s,border-color .15s}.trow:hover{border-color:color-mix(in srgb,var(--c) 45%,var(--line))}.trow:active{background:var(--chip)}
.trow .ti{width:34px;height:34px;border-radius:10px}.trow b{display:block;font-size:14px;font-weight:600}.trow small{display:block;font-size:12px;color:var(--muted);margin-top:1px}.trow .cv{margin-left:auto;color:var(--muted);flex:none;display:grid;place-items:center}
.tpriv{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--muted);justify-content:center;padding:8px 0 4px}
#tools #runbody>*{flex-shrink:0}
.tstep{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;margin-top:6px}.tstep i{width:22px;height:22px;border-radius:99px;background:var(--accent);color:var(--on);display:grid;place-items:center;font-size:12px;font-style:normal;font-variant-numeric:tabular-nums}
.frow{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:14px;background:var(--surface);border:1px solid var(--line)}
.fb{width:40px;height:40px;border-radius:99px;display:grid;place-items:center;color:var(--muted);flex:none}.fb:hover{background:var(--chip)}.fb:active{background:var(--line)}.fb:disabled{opacity:.25}
.sgw{border:1px dashed var(--line);border-radius:14px;background:var(--surface);overflow:hidden}.sgw canvas{display:block;width:100%;height:auto;aspect-ratio:640/260;touch-action:none;cursor:crosshair}
.tdone{display:flex;align-items:center;gap:10px;font-weight:600;color:var(--done)}.tdone .ck{width:28px;height:28px;border-radius:99px;background:var(--dbg);display:grid;place-items:center;flex:none}
.tnote{font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums}
.tres{border-color:color-mix(in srgb,var(--done) 40%,var(--line));animation:cardIn .22s var(--ease) both}
/* 6.14.0 — a run that can count its pages fills the bar instead of sweeping it */
.prog.det i{width:0;animation:none;transition:width .28s linear}
@media (min-width:720px){.tg{grid-template-columns:repeat(3,minmax(0,1fr))}}
`;

export function mount(root, { onPrint, toast, preview, onBack, pushLayer, popLayer, seed }) {
  if (!document.getElementById("tools-css")) { const s = document.createElement("style"); s.id = "tools-css"; s.textContent = CSS; document.head.appendChild(s) }
  let tool = null, files = [], o = {}, busy = false, err = "", out = null, outUrl = "", hubY = 0, drawing = false, pct = 0;
  const $ = s => root.querySelector(s), col = t => CATS[t.cat][1];

  const setOut = r => { if (outUrl) URL.revokeObjectURL(outUrl); outUrl = URL.createObjectURL(r.blob); out = { blob: r.blob, name: r.name, url: outUrl, size: r.blob.size, note: r.note || "" } };
  // what organize and blackout read off the file: a different file must start from none of it
  const clr = () => { ord = []; ordImg = []; ordSel = -1; ordBusy = false; ordDead = false; ordHist = []; bx = []; bPage = 0; bxImg = null; bxPage = -1; bxDrag = null; bxBusy = false; bxDead = false };
  const open = id => {
    hubY = $("#runbody")?.scrollTop || 0; tool = id; files = []; o = defaults(BY[id]); out = null; err = "";
    clr();
    try { const k = JSON.parse(localStorage.getItem("pl-tools") || "[]").filter(x => x !== id); k.unshift(id); localStorage.setItem("pl-tools", JSON.stringify(k.slice(0, 3))) } catch (_) { }
    draw(); const rb = $("#runbody"); if (rb) rb.scrollTop = 0;
    if (pushLayer) pushLayer("tool", home); // the gesture and the header button then do the same thing
  };
  const home = () => { tool = null; files = []; out = null; err = ""; ordImg = []; ordDead = false; bxImg = null; bxPage = -1; bx = []; bxDead = false; draw(); const rb = $("#runbody"); if (rb) rb.scrollTop = hubY };
  // leave a tool: pop its history entry, which runs home(); if there is none, just go home
  const back = () => { if (!popLayer || !popLayer("tool")) home(); };
  const reset = () => { out = null; err = "" };

  // deliberate order: what people reach for first, first
  const ORDER = { pdf: ["merge", "split", "organize", "rotate", "extract", "delete", "numbers", "mark", "crop", "edit", "p2jpg", "squeeze", "blackout"], img: ["img", "cam", "scan", "photo", "shrink", "sign"], doc: ["cover", "sheet", "index", "text"] };
  const inCat = c => ORDER[c].map(id => BY[id]).filter(Boolean);
  const card = (t, plain) => h("button", { class: "tc", style: `--c:${col(t)}`, "data-open": t.id, "data-q": plain ? "" : (t.name + " " + t.desc).toLowerCase() },
    h("div", { class: "ti" }, svg(t.ic, 20)), h("div", { class: "tcn" }, h("b", null, t.name), h("small", null, t.desc)));
  const recent = () => { try { return JSON.parse(localStorage.getItem("pl-tools") || "[]").map(id => BY[id]).filter(Boolean).slice(0, 2) } catch { return [] } };
  const sec = (label, color, list, plain) => h("section", { class: "tsec", style: `--c:${color}` },
    h("div", { class: "tcat" }, h("i"), label, h("em", null, String(list.length))),
    h("div", { class: "tg" }, ...list.map(t => card(t, plain))));
  const hub = () => {
    const r = recent();
    return [
      h("header", { class: "top" }, h("div", null, h("h1", null, "Tools"), h("p", null, TL.length + " tools \u00b7 nothing leaves your phone"))),
      h("div", { id: "runbody" },
        h("label", { class: "tsearch" }, svg("M11 18a7 7 0 100-14 7 7 0 000 14M16.5 16.5L21 21", 18, 2),
          h("input", { id: "tsearch", type: "search", placeholder: "Search " + TL.length + " tools", autocomplete: "off", "aria-label": "Search tools" })),
        h("button", { class: "trow", style: "--c:var(--accent)", "data-open": "nup", "data-q": "print fewer pages fit on sheet nup" },
          h("div", { class: "ti" }, svg(BY.nup.ic, 20)),
          h("div", { class: "tcn" }, h("b", null, "Print fewer pages"), h("small", null, "Fit 2 or 4 pages on one sheet")),
          h("span", { class: "cv" }, svg("M9 5l7 7-7 7", 16, 2))),
        r.length ? h("section", { class: "tsec", style: "--c:var(--muted)" },
          h("div", { class: "tcat" }, h("i"), "Recently used",
            h("em", null, String(r.length)),
            h("button", { class: "tclr", "data-act": "rclear", "aria-label": "Clear recently used tools" }, "Clear")),
          h("div", { class: "tg" }, ...r.map(t => card(t, 1)))) : null,
        ...Object.entries(CATS).map(([c, [label, color]]) => sec(label, color, inCat(c))),
        h("div", { class: "tpriv" }, svg("M7 11V8a5 5 0 0110 0v3M6 11h12v9H6z", 14), "Files stay on this device. Nothing is uploaded.")),
    ];
  };

  const field = f => {
    const lbl = h("div", { class: "lbl" }, f.l);
    if (f.t === "pick") return [lbl, h("div", { class: "opts" }, ...f.c.map(([l, v], i) => h("button", { class: "opt" + (JSON.stringify(o[f.k]) === JSON.stringify(v) ? " on" : ""), "data-pk": f.k, "data-pi": i }, l)))];
    if (f.t === "area") return [lbl, h("textarea", { "data-k": f.k, "aria-label": f.l, rows: String(f.rows || 6), placeholder: f.ph || "", value: o[f.k] || "", style: "height:auto;padding:12px;line-height:1.45;resize:vertical" })];
    return [lbl, h("input", { type: "text", "data-k": f.k, "aria-label": f.l, placeholder: f.ph || "", value: o[f.k] ?? "", maxlength: "120" })];
  };

  const fileRow = (f, i) => h("div", { class: "frow" },
    fileIco(f.name),
    h("div", { class: "grow" }, h("div", { class: "fn" }, f.name), h("div", { class: "sub" }, kb(f.size))),
    tool && BY[tool].multi && files.length > 1 ? [
      h("button", { class: "fb", "data-up": i, disabled: i === 0, "aria-label": "Move up" }, svg("M6 15l6-6 6 6", 18, 2)),
      h("button", { class: "fb", "data-dn": i, disabled: i === files.length - 1, "aria-label": "Move down" }, svg("M6 9l6 6 6-6", 18, 2))] : null,
    h("button", { class: "fb", "data-rm": i, "aria-label": "Remove" }, svg("M6 6l12 12M18 6L6 18", 18, 2)));

  const picker = (t, add) => h("label", add ? { class: "act ghost", style: "align-self:flex-start;cursor:pointer" } : { class: "drop" },
    add ? "Add more" : [h("div", { class: "ico" }, "+"), h("div", { class: "grow" }, h("div", { class: "fn" }, "Choose file" + (t.multi ? "s" : "")), h("div", { class: "sub" }, t.acc === "application/pdf" ? "PDF" : "Photo or image"))],
    h("input", { type: "file", "data-fi": add ? "add" : "set", hidden: true, accept: t.acc, multiple: !!t.multi, capture: t.capture || null }));

  const toolView = () => {
    const t = BY[tool], n = (() => { let i = 0; return () => ++i })(), step = l => h("div", { class: "tstep" }, h("i", null, String(n())), l);
    return [
      h("header", { class: "top" }, h("button", { class: "ib", id: "hb", "aria-label": "Back to tools" }, BACK), h("div", null, h("h1", null, t.name), h("p", null, t.desc))),
      h("div", { id: "runbody" },
        t.acc ? step(t.multi ? "Add your files" : "Add your file") : null,
        t.acc && !files.length ? picker(t) : null,
        ...files.map(fileRow),
        t.acc && files.length && t.multi ? picker(t, 1) : null,
        files.length && !t.multi ? h("button", { class: "act ghost", style: "align-self:flex-start", "data-preview": "1" }, "Preview") : null,
        t.loadTxt ? h("label", { class: "act ghost", style: "align-self:flex-start;cursor:pointer" }, "Load .txt file", h("input", { type: "file", "data-fi": "txt", hidden: true, accept: ".txt,.md,text/plain" })) : null,
        t.id === "sign" ? [step("Sign below"), h("div", { class: "sgw" }, h("canvas", { id: "sg", width: "640", height: "260", "aria-label": "Signature pad" })), h("button", { class: "act ghost", id: "clr", style: "align-self:flex-start" }, "Clear")] : null,
        t.id === "organize" && files.length ? [step("Tap a page, then move or drop it"),
          h("div", { class: "og" }, ord.length ? ord.map((p, i) => h("button", { class: "ogp" + (ordSel === i ? " on" : ""), "data-oi": i, "aria-label": "Page " + (p + 1) + (ordSel === i ? ", selected" : "") },
            h("img", { src: ordImg[p] || "", alt: "" }), h("span", null, String(p + 1)))) : h("div", { class: "sub" }, "Reading pages\u2026")),
          h("div", { class: "two" }, h("button", { class: "act ghost", "data-omv": "-1", disabled: ordSel < 1 }, "Move left"), h("button", { class: "act ghost", "data-omv": "1", disabled: ordSel < 0 || ordSel >= ord.length - 1 }, "Move right")),
          h("div", { class: "two" }, h("button", { class: "act ghost", "data-orm": "1", disabled: ordSel < 0 }, "Drop page"), h("button", { class: "act ghost", "data-oundo": "1", disabled: !ordHist.length }, "Undo")),
          h("div", { class: "two" }, h("span", { class: "tnote" }, ord.length + " of " + ordImg.length + " pages"), h("button", { class: "act ghost", "data-ores": "1" }, "Undo all"))] : null,
        t.id === "blackout" && files.length ? [step("Drag a box over what to hide"),
          h("div", { class: "sgw" }, h("canvas", { id: "bk", width: "600", height: "800", "aria-label": "Page preview: drag to draw a black box" })),
          h("div", { class: "two" }, h("button", { class: "act ghost", "data-bpg": "-1", disabled: bPage < 1 }, "Previous page"), h("button", { class: "act ghost", "data-bpg": "1" }, "Next page")),
          h("div", { class: "two" }, h("button", { class: "act ghost", "data-bundo": "1", disabled: !bx.length }, "Undo last box"), h("button", { class: "act ghost", "data-bclr": "1", disabled: !bx.length }, "Clear boxes")),
          h("div", { class: "warn" }, "The box sits on top of the text \u2014 the words are still in the file underneath.")] : null,
        t.f && t.f.length ? [step("Options"), ...t.f.flatMap(field)] : null,
        h("button", { class: "big", id: "go", style: "margin-top:12px", disabled: busy || (t.acc && !files.length) }, busy ? "Working\u2026" : t.verb || "Run"),
        busy ? h("div", { class: "prog det" }, h("i", { style: "width:" + Math.round(pct * 100) + "%" })) : null,
        err ? h("div", { class: "warn" }, err) : null,
        out ? h("div", { class: "job tres" },
          h("div", { class: "tdone" }, h("span", { class: "ck" }, svg("M5 12l5 5 9-10", 16, 2.4)), "Done"),
          h("div", { class: "file" }, fileIco(out.name), h("div", { class: "grow" }, h("div", { class: "fn" }, out.name), h("div", { class: "tnote" }, [kb(out.size), out.note].filter(Boolean).join(" \u00b7 ")))),
          h("div", { class: "two" }, h("a", { class: "big green", href: out.url, download: out.name }, "Download"), h("button", { class: "big ghost", "data-preview": "1" }, "Preview")),
          t.noPrint ? null : h("button", { class: "big", "data-print": "1" }, "Send to print"),
          h("button", { class: "act ghost", "data-newf": "1", style: "align-self:flex-start" }, "Start over")) : null),
    ];
  };

  const drawBk = () => {
    const c = $("#bk"); if (!c || !bxImg) return;
    const x = c.getContext("2d"); x.clearRect(0, 0, c.width, c.height); x.drawImage(bxImg, 0, 0, c.width, c.height);
    x.fillStyle = "#000";
    for (const r of bx) x.fillRect(r.x * c.width, r.y * c.height, r.w * c.width, r.h * c.height);
    if (bxDrag) { const r = bxRect(bxDrag); x.fillStyle = "rgba(0,0,0,.45)"; x.fillRect(r.x * c.width, r.y * c.height, r.w * c.width, r.h * c.height) }
  };
  const renderBk = async () => {
    if (bxBusy || !files.length) return;
    bxBusy = true;
    const f0 = files[0]; let doc;
    try {
      doc = await openPdf(f0);
      if (bPage > doc.numPages - 1) bPage = Math.max(0, doc.numPages - 1);
      const pn = bPage, w = (await doc.getPage(pn + 1)).getViewport({ scale: 1 }).width, img = await pageCanvas(doc, pn + 1, Math.min(2, 600 / w));
      if (files[0] !== f0) return; // another file now: this picture is not its page
      bxImg = img; bxPage = pn;
      const c = $("#bk"); if (c) { c.width = bxImg.width; c.height = bxImg.height }
      drawBk();
    } catch (e) { if (files[0] === f0) { err = e.message || "Couldn\u2019t read that PDF"; bxDead = true } }
    finally { doc?.destroy() }
    if (files[0] !== f0) return;
    bxBusy = false;
    if (bxPage !== bPage && !bxDead) draw(); // the page was turned while this one drew: catch up
  };
  const ordInit = async () => {
    if (ordBusy || !files.length) return;
    ordBusy = true;
    const f0 = files[0], imgs = []; let doc;
    try {
      doc = await openPdf(f0);
      for (let i = 1; i <= doc.numPages; i++) { imgs.push((await pageCanvas(doc, i, .34)).toDataURL("image/jpeg", .6)); if (files[0] !== f0) return }
      ordImg = imgs; ord = imgs.map((_, i) => i); ordSel = -1;
    } catch (e) { if (files[0] === f0) { err = e.message || "Couldn\u2019t read that PDF"; ordDead = true } }
    finally { doc?.destroy() }
    if (files[0] !== f0) return; // the tool was left or the file swapped: that state belongs to someone else now
    ordBusy = false; draw();
  };
  const draw = () => {
    mountAll(root, tool ? toolView() : hub());
    if (tool === "organize" && files.length && !ordImg.length && !ordDead) ordInit();
    if (tool === "blackout" && files.length && bxPage !== bPage && !bxDead) renderBk();
  };
  // 6.13.0 — a handoff from the print sheet: a file over the 20 MB cap sends its person here, to the tool that can
  // make it smaller, with the file already in place and the engine already running. One file, one run, no taps
  // between the refusal and the answer. `seed` hands it over once, so a second visit opens a clean tool.
  const seedTool = () => {
    const s = seed && seed();
    if (!s || !s.tool || !BY[s.tool] || !s.file) return false;
    open(s.tool); files = [s.file]; reset(); draw();
    if (BY[s.tool].run) work(() => lib().then(L => BY[s.tool].run(L, files, o, root)));
    return true;
  };
  const work = async fn => {
    if (busy) return;
    busy = true; err = ""; out = null; pct = 0; draw();
    // 6.14.0 — a run can say how far it is: the compress engine walks pages one at a time, and a bar that moves is
    // the difference between "working" and "stuck" on a phone. A tool that cannot say leaves it indeterminate.
    try { setOut(await fn(p => { pct = Math.max(0, Math.min(1, p)); const i = root.querySelector(".prog i"); if (i) i.style.width = Math.round(pct * 100) + "%" })) }
    catch (e) { err = e.message || "Something failed" }
    busy = false; draw();
    if (out) try { root.querySelector(".tres")?.scrollIntoView({ block: "nearest" }) } catch (_) { }
  };
  const mv = (i, j) => { [files[i], files[j]] = [files[j], files[i]]; reset(); draw() };

  root.onclick = async e => {
    const b = e.target.closest("button,a,label"); if (!b) return;
    const d = b.dataset;
    if (d.act === "rclear") { try { localStorage.removeItem("pl-tools") } catch (_) { } return home(); } // back to a clean hub
    if (d.open) return open(d.open);
    if (b.id === "hb") return back();
    if (d.pk) { const f = BY[tool].f.find(x => x.k === d.pk); o[d.pk] = f.c[+d.pi][1]; reset(); return draw() }
    if (d.up) return mv(+d.up, +d.up - 1);
    if (d.dn) return mv(+d.dn, +d.dn + 1);
    if (d.rm) { files.splice(+d.rm, 1); reset(); return draw() }
    if (d.oi !== undefined) { ordSel = +d.oi; return draw() }
    if (d.oundo) { if (ordHist.length) { ord = ordHist.pop(); ordSel = -1; reset(); draw() } return }
    if (d.omv) { const j = ordSel + (+d.omv); if (j < 0 || j >= ord.length) return; ordHist.push(ord.slice()); [ord[ordSel], ord[j]] = [ord[j], ord[ordSel]]; ordSel = j; reset(); return draw() }
    if (d.orm) { if (ordSel < 0) return; ordHist.push(ord.slice()); ord.splice(ordSel, 1); ordSel = -1; reset(); return draw() }
    if (d.bundo) { bx.pop(); reset(); draw(); return drawBk() }
    if (d.bclr) { bx = []; reset(); draw(); return drawBk() }
    if (d.newf) { files = []; reset(); return draw() }
    if (d.ores) { ord = ordImg.map((_, i) => i); ordSel = -1; reset(); return draw() }
    if (d.bpg) { bPage = Math.max(0, bPage + (+d.bpg)); bx = []; bxImg = null; bxPage = -1; return draw() }
    if (d.preview) { const f = out ? new File([out.blob], out.name, { type: out.blob.type }) : files[0]; return f && preview && preview(f) }
    if (d.print) return out && onPrint(new File([out.blob], out.name, { type: out.blob.type }));
    if (b.id === "clr") { const c = $("#sg"); c.getContext("2d").clearRect(0, 0, c.width, c.height); return }
    if (b.id !== "go") return;
    const t = BY[tool];
    work(async p => { const L = await lib(), r = await t.run(L, files, o, root, p); return r });
  };
  root.onchange = async e => {
    const i = e.target, k = i.dataset.fi; if (!k) return;
    const picked = [...i.files]; i.value = ""; if (!picked.length) return;
    if (k === "txt") { o.t = (await picked[0].text()).slice(0, 60000); reset(); return draw() }
    if (k === "set") clr(); // Remove + choose another file used to keep the first file's page grid, and ran it on the new one
    files = k === "add" ? [...files, ...picked] : picked; reset(); draw();
  };
  root.oninput = e => {
    if (e.target.id === "tsearch") {
      const q = e.target.value.trim().toLowerCase();
      root.querySelectorAll("[data-q]").forEach(el => { el.hidden = !!q && !el.dataset.q.includes(q) });
      root.querySelectorAll(".tsec").forEach(s => {
        const n = [...s.querySelectorAll("[data-q]")].filter(el => !el.hidden).length;
        s.hidden = !n; const em = s.querySelector("em"); if (em) em.textContent = String(n);
      });
      return;
    }
    const k = e.target.dataset.k; if (!k) return; o[k] = e.target.value; if (out) { reset(); draw() }
  };

  // signature pad
  const pt = (c, e) => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height] };
  root.onpointerdown = e => {
    if (e.target.id === "bk") {
      if (!bxImg) return;
      const c = e.target, [px, py] = pt(c, e);
      bxDrag = { x0: px / c.width, y0: py / c.height, x1: px / c.width, y1: py / c.height };
      try { c.setPointerCapture(e.pointerId) } catch (_) { }
      return drawBk();
    }
    if (e.target.id !== "sg") return;
    const c = e.target, x = c.getContext("2d"); drawing = true; c.setPointerCapture(e.pointerId); x.strokeStyle = o.ink || "#14171C"; x.lineWidth = 4; x.lineCap = x.lineJoin = "round"; const [px, py] = pt(c, e); x.beginPath(); x.moveTo(px, py); x.lineTo(px + .1, py); x.stroke(); if (out) { reset(); draw() }
  };
  root.onpointermove = e => {
    if (e.target.id === "bk") {
      if (!bxDrag) return;
      const c = e.target, [px, py] = pt(c, e);
      bxDrag.x1 = px / c.width; bxDrag.y1 = py / c.height;
      return drawBk();
    }
    if (!drawing || e.target.id !== "sg") return;
    const c = e.target, x = c.getContext("2d"), [px, py] = pt(c, e); x.lineTo(px, py); x.stroke(); x.beginPath(); x.moveTo(px, py)
  };
  root.onpointerup = root.onpointercancel = () => {
    drawing = false;
    if (!bxDrag) return;
    const r = bxRect(bxDrag); bxDrag = null;
    if (r.w > .01 && r.h > .01) { bx.push(r); reset() }
    drawBk();
  };
  if (!seedTool()) draw();
  return { back, home, isOpen: () => !!tool, seed: seedTool };
}
