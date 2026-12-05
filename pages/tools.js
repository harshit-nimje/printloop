import { parseRange, kind } from "./core.js";
import { h, mountAll } from "./ui.js";
let P = null; // pdf-lib loaded on first use, not on page load
const lib = () => P || (P = new Promise((res, rej) => {
  if (window.PDFLib) return res(window.PDFLib);
  // pinned version + SRI, so a swapped file on the CDN is refused instead of running next to the session token
  const s = document.createElement("script"); s.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js";
  s.integrity = "sha384-weMABwrltA6jWR8DDe9Jp5blk+tZQh7ugpCsF3JwSA53WZM9/14PjS5LAJNHNjAI"; s.crossOrigin = "anonymous";
  s.onload = () => res(window.PDFLib); s.onerror = () => { P = null; rej(new Error("Couldn\u2019t load the PDF engine. Check your connection.")) }; document.head.appendChild(s);
}));
export const pdfPages = async f => (await (await lib()).PDFDocument.load(await f.arrayBuffer(), { ignoreEncryption: true })).getPageCount();

/* ---------- helpers ---------- */
const bytes = async f => new Uint8Array(await f.arrayBuffer());
const kb = n => n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
const MM = 2.8346, A4 = [595, 842];
const san = t => String(t == null ? "" : t).replace(/[^\x09\x0A\x0D\x20-\x7E\u00A0-\u00FF\u2018-\u201D\u2013\u2014\u2022\u2026]/g, "?");
const load = async (L, f) => L.PDFDocument.load(await f.arrayBuffer(), { ignoreEncryption: true });
const bmp = f => createImageBitmap(f).catch(() => { throw new Error("That image format can\u2019t be read here. Try a JPG or PNG.") });
async function canv(f, max, q, type = "image/png") {
  const bm = await bmp(f), k = Math.min(1, max / Math.max(bm.width, bm.height)), c = document.createElement("canvas");
  c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k); c.getContext("2d").drawImage(bm, 0, 0, c.width, c.height);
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
const pdfBlob = async d => new Blob([await d.save()], { type: "application/pdf" });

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
  const emb = await out.embedPdf(src, src.getPageIndices());
  const land = n === 2, W = land ? 842 : 595, H = land ? 595 : 842, cols = 2, rows = land ? 1 : 2, cw = W / cols, ch = H / rows, m = 10;
  for (let i = 0; i < N; i += n) {
    const pg = out.addPage([W, H]);
    for (let j = 0; j < n && i + j < N; j++) {
      const e = emb[i + j], c = j % cols, r = Math.floor(j / cols), s = Math.min((cw - 2 * m) / e.width, (ch - 2 * m) / e.height), w = e.width * s, hh = e.height * s;
      const x = c * cw + (cw - w) / 2, y = H - (r + 1) * ch + (ch - hh) / 2;
      pg.drawPage(e, { x, y, width: w, height: hh });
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
  const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(bm, 0, 0, c.width, c.height);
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
const CATS = { pdf: ["PDF tools", "var(--accent)"], img: ["Images & photos", "var(--done)"], doc: ["Print-ready pages", "var(--urgent)"] };
const RG = { k: "rg", t: "text", l: "Pages (e.g. 1-3,5)", ph: "1-3,5", def: "" };
const TL = [
  { id: "nup", cat: "pdf", name: "Fit on sheet", desc: "2 or 4 pages per sheet. Fewer pages, smaller bill.", ic: "M4 4h7v16H4zM13 4h7v16h-7z", acc: "application/pdf",
    f: [{ k: "n", t: "pick", l: "Pages per sheet", c: [["2 per sheet", 2], ["4 per sheet", 4]], def: 2 }],
    run: async (L, [f], o) => { const r = await nup(L, f, +o.n); return { blob: await pdfBlob(r.d), name: "fit-" + o.n + "up.pdf", note: r.N + " pages \u2192 " + r.sheets + " sheets" } } },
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
    run: async (L, [f], o) => { const s = await load(L, f), ft = await s.embedFont(L.StandardFonts.Helvetica), pg = s.getPages(); pg.forEach((p, i) => { const { width } = p.getSize(), t = o.of ? (i + 1) + " / " + pg.length : String(i + 1), w = ft.widthOfTextAtSize(t, 10); p.drawText(t, { x: o.pos === "c" ? (width - w) / 2 : o.pos === "r" ? width - 36 - w : 36, y: 20, size: 10, font: ft, color: L.rgb(.2, .2, .2) }) }); return { blob: await pdfBlob(s), name: "numbered.pdf", note: pg.length + " pages numbered" } } },
  { id: "mark", cat: "pdf", name: "Watermark", desc: "Light diagonal text on every page.", ic: "M4 20L12 4l8 16M7.5 14h9", acc: "application/pdf", f: [{ k: "t", t: "text", l: "Text", ph: "DRAFT", def: "DRAFT" }],
    run: async (L, [f], o) => { const s = await load(L, f), ft = await s.embedFont(L.StandardFonts.HelveticaBold), t = san(o.t.trim() || "DRAFT"), c = Math.SQRT1_2; s.getPages().forEach(p => { const { width: w, height: hh } = p.getSize(), sz = Math.min(110, Math.hypot(w, hh) * .7 / Math.max(t.length * .6, 1)), tw = ft.widthOfTextAtSize(t, sz); p.drawText(t, { x: w / 2 - tw / 2 * c + .3 * sz * c, y: hh / 2 - tw / 2 * c - .3 * sz * c, size: sz, font: ft, color: L.rgb(.55, .55, .55), opacity: .28, rotate: L.degrees(45) }) }); return { blob: await pdfBlob(s), name: "watermarked.pdf", note: "" } } },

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
];
const BY = Object.fromEntries(TL.map(t => [t.id, t]));
const defaults = t => Object.fromEntries((t.f || []).map(f => [f.k, typeof f.def === "function" ? f.def() : f.def ?? ""]));

const svg = (d, s = 22, sw = 1.8) => h("svg", { width: s, height: s, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": sw, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" }, h("path", { d }));
const BACK = svg("M15 5l-7 7 7 7", 20, 2);

const CSS = `
.tcat{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:600;letter-spacing:.05em;text-transform:uppercase;color:var(--muted);margin-top:8px}
.tcat i{width:8px;height:8px;border-radius:99px;background:var(--c);flex:none}.tcat em{margin-left:auto;font-style:normal;font-weight:500;letter-spacing:0;text-transform:none;font-variant-numeric:tabular-nums}
.tg{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.tc{display:flex;flex-direction:column;align-items:flex-start;gap:10px;text-align:left;padding:14px;min-height:120px;border-radius:18px;background:var(--surface);border:1px solid var(--line);transition:transform .12s var(--ease),border-color .15s,box-shadow .15s}
.tc:hover{border-color:color-mix(in srgb,var(--c) 45%,var(--line));box-shadow:0 6px 18px color-mix(in srgb,var(--c) 10%,transparent)}.tc:active{transform:scale(.97)}
.ti{width:42px;height:42px;border-radius:13px;display:grid;place-items:center;flex:none;background:color-mix(in srgb,var(--c) 13%,transparent);color:var(--c)}
.tc b{display:block;font-size:14px;font-weight:600;line-height:1.25}.tc small{display:block;font-size:12px;color:var(--muted);line-height:1.35;margin-top:2px}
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
@media (min-width:720px){.tg{grid-template-columns:repeat(3,minmax(0,1fr))}}
`;

export function mount(root, { onPrint, toast, preview, onBack }) {
  if (!document.getElementById("tools-css")) { const s = document.createElement("style"); s.id = "tools-css"; s.textContent = CSS; document.head.appendChild(s) }
  let tool = null, files = [], o = {}, busy = false, err = "", out = null, outUrl = "", hubY = 0, drawing = false;
  const $ = s => root.querySelector(s), col = t => CATS[t.cat][1];

  const setOut = r => { if (outUrl) URL.revokeObjectURL(outUrl); outUrl = URL.createObjectURL(r.blob); out = { blob: r.blob, name: r.name, url: outUrl, size: r.blob.size, note: r.note || "" } };
  const open = id => { hubY = $("#runbody")?.scrollTop || 0; tool = id; files = []; o = defaults(BY[id]); out = null; err = ""; draw(); $("#runbody").scrollTop = 0 };
  const home = () => { tool = null; files = []; out = null; err = ""; draw(); $("#runbody").scrollTop = hubY };
  const reset = () => { out = null; err = "" };

  const card = t => h("button", { class: "tc", style: `--c:${col(t)}`, "data-open": t.id }, h("div", { class: "ti" }, svg(t.ic)), h("div", null, h("b", null, t.name), h("small", null, t.desc)));
  const hub = () => [
    h("header", { class: "top" }, h("div", null, h("h1", null, "Tools"), h("p", null, "Everything runs on your phone"))),
    h("div", { id: "runbody" },
      h("button", { class: "trow", style: "--c:var(--accent)", "data-open": "nup" }, h("div", { class: "ti" }, svg(BY.nup.ic, 20)), h("div", null, h("b", null, "Print fewer pages"), h("small", null, "Fit 2 or 4 pages on one sheet")), h("span", { class: "cv" }, svg("M9 5l7 7-7 7", 18, 2))),
      ...Object.entries(CATS).flatMap(([c, [label, color]]) => [
        h("div", { class: "tcat", style: `--c:${color}` }, h("i"), label, h("em", null, String(TL.filter(t => t.cat === c).length))),
        h("div", { class: "tg" }, ...TL.filter(t => t.cat === c).map(card))]),
      h("div", { class: "tpriv" }, svg("M7 11V8a5 5 0 0110 0v3M6 11h12v9H6z", 14), "Files stay on this device. Nothing is uploaded.")),
  ];

  const field = f => {
    const lbl = h("div", { class: "lbl" }, f.l);
    if (f.t === "pick") return [lbl, h("div", { class: "opts" }, ...f.c.map(([l, v], i) => h("button", { class: "opt" + (JSON.stringify(o[f.k]) === JSON.stringify(v) ? " on" : ""), "data-pk": f.k, "data-pi": i }, l)))];
    if (f.t === "area") return [lbl, h("textarea", { "data-k": f.k, rows: String(f.rows || 6), placeholder: f.ph || "", value: o[f.k] || "", style: "height:auto;padding:12px;line-height:1.45;resize:vertical" })];
    return [lbl, h("input", { type: "text", "data-k": f.k, placeholder: f.ph || "", value: o[f.k] ?? "", maxlength: "120" })];
  };

  const fileRow = (f, i) => h("div", { class: "frow" },
    h("div", { class: "ico" }, kind(f.name) === "pdf" ? "PDF" : "IMG"),
    h("div", { class: "grow" }, h("div", { class: "fn" }, f.name), h("div", { class: "sub" }, kb(f.size))),
    tool && BY[tool].multi && files.length > 1 ? [
      h("button", { class: "fb", "data-up": i, disabled: i === 0, "aria-label": "Move up" }, svg("M6 15l6-6 6 6", 18, 2)),
      h("button", { class: "fb", "data-dn": i, disabled: i === files.length - 1, "aria-label": "Move down" }, svg("M6 9l6 6 6-6", 18, 2))] : null,
    h("button", { class: "fb", "data-rm": i, "aria-label": "Remove" }, svg("M6 6l12 12M18 6L6 18", 18, 2)));

  const picker = (t, add) => h("label", add ? { class: "act ghost", style: "align-self:flex-start;cursor:pointer" } : { class: "drop" },
    add ? "Add more" : [h("div", { class: "ico" }, "+"), h("div", { class: "grow" }, h("div", { class: "fn" }, "Choose file" + (t.multi ? "s" : "")), h("div", { class: "sub" }, t.acc === "application/pdf" ? "PDF" : "Photo or image"))],
    h("input", { type: "file", "data-fi": add ? "add" : "set", hidden: true, accept: t.acc, multiple: !!t.multi }));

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
        t.f && t.f.length ? [step("Options"), ...t.f.flatMap(field)] : null,
        h("button", { class: "big", id: "go", style: "margin-top:12px", disabled: busy || (t.acc && !files.length) }, busy ? "Working\u2026" : t.verb || "Run"),
        busy ? h("div", { class: "prog" }, h("i")) : null,
        err ? h("div", { class: "warn" }, err) : null,
        out ? h("div", { class: "job tres" },
          h("div", { class: "tdone" }, h("span", { class: "ck" }, svg("M5 12l5 5 9-10", 16, 2.4)), "Done"),
          h("div", { class: "file" }, h("div", { class: "ico" }, kind(out.name) === "pdf" ? "PDF" : "IMG"), h("div", { class: "grow" }, h("div", { class: "fn" }, out.name), h("div", { class: "tnote" }, [kb(out.size), out.note].filter(Boolean).join(" \u00b7 ")))),
          h("div", { class: "two" }, h("a", { class: "big green", href: out.url, download: out.name }, "Download"), h("button", { class: "big ghost", "data-preview": "1" }, "Preview")),
          t.noPrint ? null : h("button", { class: "big", "data-print": "1" }, "Send to print")) : null),
    ];
  };

  const draw = () => mountAll(root, tool ? toolView() : hub());
  const work = async fn => {
    if (busy) return;
    busy = true; err = ""; out = null; draw();
    try { setOut(await fn()) } catch (e) { err = e.message || "Something failed" }
    busy = false; draw();
  };
  const mv = (i, j) => { [files[i], files[j]] = [files[j], files[i]]; reset(); draw() };

  root.onclick = async e => {
    const b = e.target.closest("button,a,label"); if (!b) return;
    const d = b.dataset;
    if (d.open) return open(d.open);
    if (b.id === "hb") return home();
    if (d.pk) { const f = BY[tool].f.find(x => x.k === d.pk); o[d.pk] = f.c[+d.pi][1]; reset(); return draw() }
    if (d.up) return mv(+d.up, +d.up - 1);
    if (d.dn) return mv(+d.dn, +d.dn + 1);
    if (d.rm) { files.splice(+d.rm, 1); reset(); return draw() }
    if (d.preview) { const f = out ? new File([out.blob], out.name, { type: out.blob.type }) : files[0]; return f && preview && preview(f) }
    if (d.print) return out && onPrint(new File([out.blob], out.name, { type: out.blob.type }));
    if (b.id === "clr") { const c = $("#sg"); c.getContext("2d").clearRect(0, 0, c.width, c.height); return }
    if (b.id !== "go") return;
    const t = BY[tool];
    work(async () => { const L = await lib(), r = await t.run(L, files, o, root); return r });
  };
  root.onchange = async e => {
    const i = e.target, k = i.dataset.fi; if (!k) return;
    const picked = [...i.files]; i.value = ""; if (!picked.length) return;
    if (k === "txt") { o.t = (await picked[0].text()).slice(0, 60000); reset(); return draw() }
    files = k === "add" ? [...files, ...picked] : picked; reset(); draw();
  };
  root.oninput = e => { const k = e.target.dataset.k; if (!k) return; o[k] = e.target.value; if (out) { reset(); draw() } };

  // signature pad
  const pt = (c, e) => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height] };
  root.onpointerdown = e => { if (e.target.id !== "sg") return; const c = e.target, x = c.getContext("2d"); drawing = true; c.setPointerCapture(e.pointerId); x.strokeStyle = o.ink || "#14171C"; x.lineWidth = 4; x.lineCap = x.lineJoin = "round"; const [px, py] = pt(c, e); x.beginPath(); x.moveTo(px, py); x.lineTo(px + .1, py); x.stroke(); if (out) { reset(); draw() } };
  root.onpointermove = e => { if (!drawing || e.target.id !== "sg") return; const c = e.target, x = c.getContext("2d"), [px, py] = pt(c, e); x.lineTo(px, py); x.stroke(); x.beginPath(); x.moveTo(px, py) };
  root.onpointerup = root.onpointercancel = () => { drawing = false };
  draw();
}
