// preview.js — show the file inside the app instead of handing over a download link.
// PDFs and images need nothing; Word and Excel files are read in the browser on first use.
// Nothing here ever writes document text as HTML: every value goes in through textContent,
// and mammoth's output is walked and stripped before it touches the page.

// Every script here carries an SRI hash: a wrong or swapped file on the CDN is refused instead of
// running with access to the session token in localStorage.
const CDN = {
  docx: { src: "https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.8.0/mammoth.browser.min.js", sri: "sha384-/cXAMbzovUIKbBERjPmR3SnPTh8siWr5lsvFYj1Uq4XP0yaJUZJmsh0YXyGv5P0y" },
  sheet: { src: "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js", sri: "sha384-vtjasyidUo0kW94K5MXDXntzOJpQgBKXmE7e2Ga4LG0skTTLeBi97eFAXsqewJjw" },
};
const pending = {};

function load(key, { src, sri }, ready) {
  if (ready()) return Promise.resolve();
  if (pending[key]) return pending[key];
  return (pending[key] = new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = src; s.integrity = sri; s.crossOrigin = "anonymous";
    s.onload = () => (ready() ? res() : rej(new Error("Reader loaded but didn't start.")));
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
  if (["xlsx", "xls", "ods", "csv", "tsv"].includes(e)) return "sheet";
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
      if (!ALLOWED.has(c.tagName)) { c.replaceWith(...c.childNodes); continue }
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

/* ---- Excel / CSV: one table per sheet, cell values as text ---- */
function grid(ws, XLSX) {
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false, defval: "", raw: false });
  const table = document.createElement("table");
  const body = document.createElement("tbody");
  rows.forEach((row, i) => {
    const tr = document.createElement("tr");
    for (const v of row) {
      const cell = document.createElement(i === 0 ? "th" : "td");
      cell.textContent = String(v ?? "");
      tr.appendChild(cell);
    }
    body.appendChild(tr);
  });
  table.appendChild(body);
  return table;
}

async function sheet(blob) {
  await load("sheet", CDN.sheet, () => !!window.XLSX);
  const XLSX = window.XLSX;
  const wb = XLSX.read(await blob.arrayBuffer(), { type: "array" });
  const names = wb.SheetNames.filter(n => wb.Sheets[n]);
  if (!names.length) throw new Error("This spreadsheet has no readable sheets.");

  const wrap = document.createElement("div");
  wrap.className = "xl";
  const body = document.createElement("div");
  body.className = "xlbody";
  const show = i => {
    body.replaceChildren(grid(wb.Sheets[names[i]], XLSX));
    tabs && [...tabs.children].forEach((b, n) => b.classList.toggle("on", n === i));
  };

  let tabs = null;
  if (names.length > 1) {
    tabs = document.createElement("div");
    tabs.className = "xltabs";
    names.forEach((n, i) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "opt"; b.textContent = n;
      b.onclick = () => show(i);
      tabs.appendChild(b);
    });
    wrap.appendChild(tabs);
  }
  wrap.appendChild(body);
  show(0);
  return wrap;
}

async function text(blob) {
  const pre = document.createElement("pre");
  pre.className = "txt";
  pre.textContent = (await blob.text()).slice(0, 400000);
  return pre;
}

// returns a DOM node, or null when we have no honest way to draw it
export async function render({ blob, name, url }) {
  switch (kindOf(name)) {
    case "docx": return word(blob);
    case "sheet": return sheet(blob);
    case "text": return text(blob);
    case "pdf": {
      const f = document.createElement("iframe");
      f.src = url + "#view=FitH&toolbar=0"; f.title = name;
      return f;
    }
    case "img": {
      const i = document.createElement("img");
      i.src = url; i.alt = name;
      return i;
    }
    default: return null;
  }
}
