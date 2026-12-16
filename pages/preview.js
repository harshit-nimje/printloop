// preview.js — show the file inside the app instead of handing over a download link.
// PDFs and images need nothing; Word and Excel files are read in the browser on first use.
// Nothing here ever writes document text as HTML: every value goes in through textContent,
// and mammoth's output is walked and stripped before it touches the page.

// Every script here carries an SRI hash: a wrong or swapped file on the CDN is refused instead of
// running with access to the session token in localStorage.
import { vq } from "./version.js";
const CDN = {
  docx: { src: "https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.8.0/mammoth.browser.min.js", sri: "sha384-/cXAMbzovUIKbBERjPmR3SnPTh8siWr5lsvFYj1Uq4XP0yaJUZJmsh0YXyGv5P0y" },
};
const pending = {};

function load(key, { src, sri }, ready) {
  if (ready()) return Promise.resolve();
  if (pending[key]) return pending[key];
  return (pending[key] = new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = src; s.integrity = sri; s.crossOrigin = "anonymous";
    s.onload = () => (ready() ? res() : (pending[key] = null, rej(new Error("Reader loaded but didn't start."))));
    s.onerror = () => { pending[key] = null; rej(new Error("Couldn't load the " + (key === "docx" ? "Word" : "Excel") + " reader. Check your connection.")) };
    document.head.appendChild(s);
  }));
}

const ext = n => (String(n).toLowerCase().match(/\.([a-z0-9]{1,6})$/) || [, ""])[1];
// what we can draw, and how
export function kindOf(name) {
  const e = ext(name);
  if (e === "pdf") return "pdf";
  if (["png", "jpg", "jpeg", "webp", "gif", "bmp", "avif"].includes(e)) return "img";
  if (e === "docx") return "docx";
  // csv and tsv are text: parsed here in a dozen lines. xlsx/xls/ods need a spreadsheet engine, and the one
  // cdnjs still serves is 0.18.5 — published prototype-pollution and ReDoS flaws, no newer build. Those files
  // get the download card instead of a preview.
  if (e === "csv" || e === "tsv") return "sheet";
  if (["txt", "md", "log", "json", "xml", "html", "htm", "css", "js"].includes(e)) return "text";
  return "none"; // pptx, legacy .doc, .rtf — no honest way to draw these in a browser
}

/* ---- Word: mammoth gives HTML, which we strip before it goes near the page ---- */
const ALLOWED = new Set(["P", "H1", "H2", "H3", "H4", "H5", "H6", "UL", "OL", "LI", "TABLE", "THEAD", "TBODY", "TR", "TD", "TH", "STRONG", "EM", "B", "I", "U", "S", "BR", "HR", "BLOCKQUOTE", "SUP", "SUB", "SPAN", "DIV", "IMG", "A"]);
function clean(html) {
  const t = document.createElement("template");
  t.innerHTML = String(html);
  const walk = n => {
    for (const c of [...n.children]) {
      // clean the children *first*, then unwrap: otherwise <section><img onerror=…></section> moves the img
      // into the parent with its handler still on it
      if (!ALLOWED.has(c.tagName)) { walk(c); c.replaceWith(...c.childNodes); continue }
      for (const a of [...c.attributes]) {
        const keep = a.name === "colspan" || a.name === "rowspan" || a.name === "alt";
        if (!keep) c.removeAttribute(a.name);
      }
      walk(c);
    }
  };
  walk(t.content);
  return t.content;
}

async function word(blob) {
  await load("docx", CDN.docx, () => !!window.mammoth);
  const { value } = await window.mammoth.convertToHtml({ arrayBuffer: await blob.arrayBuffer() });
  const box = document.createElement("div");
  box.className = "docx";
  box.appendChild(clean(value));
  if (!box.textContent.trim()) box.textContent = "This document has no text to show.";
  return box;
}

/* ---- CSV / TSV: one table, parsed here. No library, no CDN, no CVE. ---- */
function grid(rows) {
  const table = document.createElement("table");
  const body = document.createElement("tbody");
  rows.slice(0, 2000).forEach((row, i) => {
    const tr = document.createElement("tr");
    for (const v of row.slice(0, 100)) {
      const cell = document.createElement(i === 0 ? "th" : "td");
      cell.textContent = String(v ?? "");
      tr.appendChild(cell);
    }
    body.appendChild(tr);
  });
  table.appendChild(body);
  return table;
}

// RFC 4180, the short version: quotes hold separators, "" is a literal quote, CRLF ends a row
function parseCsv(text, sep) {
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++ } else q = false } else cell += c }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = "" }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = "" }
    else if (c !== "\r") cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows;
}

async function sheet(blob, name) {
  const text = (await blob.text()).slice(0, 400000);
  const wrap = document.createElement("div");
  wrap.className = "xl";
  const body = document.createElement("div");
  body.className = "xlbody";
  body.appendChild(grid(parseCsv(text, /\.tsv$/i.test(name || "") ? "\t" : ",")));
  wrap.appendChild(body);
  return wrap;
}

async function text(blob) {
  const pre = document.createElement("pre");
  pre.className = "txt";
  pre.textContent = (await blob.text()).slice(0, 400000);
  return pre;
}

// A PDF in an iframe shows one frozen page on iOS, and on Android Chrome only a button that leaves the app.
// So pdf.js (already used by Tools) draws each page here, one after another, as a picture you scroll through.
async function pdf(blob) {
  const doc = await (await import(vq("./tools.js"))).openPdf(blob), box = document.createElement("div"), N = doc.numPages;
  box.className = "pdfp";
  const px = Math.min(devicePixelRatio || 1, 2) * Math.min(innerWidth, 820);   // sharp at full width, capped for phone memory
  (async () => {
    for (let n = 1; n <= N; n++) {
      await new Promise(requestAnimationFrame);
      if (n > 1 && !box.isConnected) break;   // the preview was closed: stop drawing
      const pg = await doc.getPage(n), vp = pg.getViewport({ scale: px / pg.getViewport({ scale: 1 }).width }), c = document.createElement("canvas");
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      await pg.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
      // a canvas per page would hold every page in memory at once; a JPEG the browser can drop and decode again does not
      const u = URL.createObjectURL(await new Promise(r => c.toBlob(r, "image/jpeg", .88))); c.width = c.height = 0;
      const im = new Image(); im.onload = () => URL.revokeObjectURL(u); im.src = u; im.alt = `Page ${n} of ${N}`; box.append(im);
    }
  })().catch(() => box.append(Object.assign(document.createElement("p"), { textContent: "Couldn\u2019t draw the rest of this PDF." }))).finally(() => doc.destroy());
  return box;
}

// returns a DOM node, or null when we have no honest way to draw it
export async function render({ blob, name, url }) {
  switch (kindOf(name)) {
    case "docx": return word(blob);
    case "sheet": return sheet(blob, name);
    case "text": return text(blob);
    case "pdf": return pdf(blob);
    case "img": {
      const i = document.createElement("img");
      i.src = url; i.alt = name;
      return i;
    }
    default: return null;
  }
}
