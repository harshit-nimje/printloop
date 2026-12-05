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

const bytes = async f => new Uint8Array(await f.arrayBuffer());
async function canv(f, max, q, type = "image/png") {
  const bm = await createImageBitmap(f), k = Math.min(1, max / Math.max(bm.width, bm.height)), c = document.createElement("canvas");
  c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k); c.getContext("2d").drawImage(bm, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(r, type, q));
}
const TOOLS = { merge: ["Merge PDFs", "application/pdf", 1], extract: ["Pick pages", "application/pdf", 0], img: ["Images \u2192 PDF", "image/*", 1], shrink: ["Shrink image", "image/*", 0], ai: ["AI edit", "", 0] };
const INS = ["Fix grammar", "Make shorter", "Make formal", "Summarize", "Bullet points"];
const BACK = h("svg", { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round" }, h("path", { d: "M15 5l-7 7 7 7" }));

async function textPdf(text) {
  const { PDFDocument, StandardFonts } = await lib(), d = await PDFDocument.create(), f = await d.embedFont(StandardFonts.Helvetica);
  const clean = text.replace(/[^\x09\x0A\x0D\x20-\x7E\u00A0-\u00FF\u2018-\u201D\u2013\u2014\u2022\u2026]/g, "?"), W = 595, H = 842, mg = 56, sz = 11, lh = 15;
  let p = d.addPage([W, H]), y = H - mg;
  for (const para of clean.split(/\r?\n/)) {
    let line = ""; const out = [];
    for (const w of para.split(/\s+/)) { const t = line ? line + " " + w : w; if (f.widthOfTextAtSize(t, sz) > W - 2 * mg && line) { out.push(line); line = w } else line = t }
    out.push(line);
    for (const l of out) { if (y < mg) { p = d.addPage([W, H]); y = H - mg } p.drawText(l, { x: mg, y, size: sz, font: f }); y -= lh }
  }
  return d.save();
}

export function mount(root, { onPrint, toast, api, preview, onBack }) {
  let tool = "merge", files = [], rg = "", q = .7, txt = "", ins = "", res = "", busy = false, err = "", out = null, outUrl = "";
  const $ = s => root.querySelector(s);

  const setOut = (blob, name) => {
    if (outUrl) URL.revokeObjectURL(outUrl);
    outUrl = URL.createObjectURL(blob);
    out = { blob, name, url: outUrl, size: blob.size };
  };

  const tabs = () => h("div", { class: "opts", role: "tablist" },
    ...Object.entries(TOOLS).map(([k, v]) => h("button", { class: "opt" + (k === tool ? " on" : ""), role: "tab", "aria-selected": String(k === tool), "data-t": k }, v[0])));

  const aiBody = () => [
    h("div", { class: "sub" }, "Text goes to Gemini through PrintLoop\u2019s server. Every other tool stays on your phone."),
    h("div", { class: "lbl" }, "Your text (paste or load .txt)"),
    h("textarea", { id: "tx", rows: "6", maxlength: "8000", placeholder: "Paste text\u2026" }, txt),
    h("label", { class: "act ghost", style: "margin-top:8px;cursor:pointer;display:inline-flex;align-items:center" }, "Load .txt", h("input", { type: "file", id: "tt", hidden: true, accept: ".txt,.md,text/plain" })),
    h("div", { class: "lbl" }, "What should change?"),
    h("div", { class: "opts" }, ...INS.map(i => h("button", { class: "opt" + (ins === i ? " on" : ""), "data-i": i }, i))),
    h("input", { type: "text", id: "in", placeholder: "or type your own instruction", maxlength: "200", style: "margin-top:8px", value: INS.includes(ins) ? "" : ins }),
    h("button", { class: "big", id: "go", style: "margin-top:16px", disabled: busy }, busy ? "Working\u2026" : "Edit with AI"),
    res ? h("div", { class: "lbl" }, "Result") : null,
    res ? h("textarea", { id: "rs", rows: "8" }, res) : null,
    res ? h("div", { class: "two", style: "margin-top:8px" }, h("button", { class: "big ghost", id: "cp" }, "Copy"), h("button", { class: "big", id: "mk" }, "Make PDF")) : null,
  ];

  const fileBody = () => [
    h("label", { class: "drop" },
      h("div", { class: "ico" }, files.length ? (kind(files[0].name) === "pdf" ? "PDF" : "IMG") : "+"),
      h("div", { class: "grow" },
        h("div", { class: "fn" }, files.length ? files.map(f => f.name).join(", ") : "Choose file" + (TOOLS[tool][2] ? "s" : "")),
        h("div", { class: "sub" }, files.length ? files.length + " selected" : "Tap to pick")),
      h("input", { type: "file", id: "tf", hidden: true, accept: TOOLS[tool][1], multiple: !!TOOLS[tool][2] })),
    files.length ? h("button", { class: "act ghost", style: "align-self:flex-start", "data-preview": "1" }, "Preview") : null,
    tool === "extract" ? h("div", { class: "lbl" }, "Pages, in the order you want (e.g. 1-3,5 or 4,2)") : null,
    tool === "extract" ? h("input", { type: "text", id: "rg", placeholder: "1-3,5", value: rg }) : null,
    tool === "shrink" ? h("div", { class: "lbl" }, "Quality") : null,
    tool === "shrink" ? h("div", { class: "opts" }, ...[["Small", .5], ["Medium", .7], ["High", .85]].map(([l, v]) => h("button", { class: "opt" + (q === v ? " on" : ""), "data-q": v }, l))) : null,
    h("button", { class: "big", id: "go", style: "margin-top:16px", disabled: !files.length || busy }, busy ? "Working\u2026" : "Run"),
  ];

  const resultArea = () => [
    busy ? h("div", { class: "prog" }, h("i")) : null,
    err ? h("div", { class: "warn" }, err) : null,
    out ? h("div", { class: "job" },
      h("div", { class: "file" },
        h("div", { class: "ico" }, kind(out.name) === "pdf" ? "PDF" : "IMG"),
        h("div", { class: "grow" }, h("div", { class: "fn" }, out.name), h("div", { class: "sub" }, Math.max(1, Math.round(out.size / 1024)) + " KB"))),
      h("div", { class: "two" },
        h("a", { class: "big green", href: out.url, download: out.name }, "Download"),
        h("button", { class: "big ghost", "data-preview": "1" }, "Preview")),
      h("button", { class: "big", "data-print": "1" }, "Send to print")) : null,
  ];

  const draw = () => mountAll(root, [
    h("header", { class: "top" },
      h("button", { class: "ib", id: "tb", "aria-label": "Back" }, BACK),
      h("div", null, h("h1", null, "PDF tools"), h("p", null, "Merge, pick pages, convert, shrink, AI edit"))),
    h("div", { id: "runbody" }, tabs(), ...(tool === "ai" ? aiBody() : fileBody()), ...resultArea()),
  ]);

  const work = async fn => {
    if (busy) return;
    busy = true; err = ""; draw();
    try { await fn() } catch (e) { err = e.message || "Something failed" }
    busy = false; draw();
  };

  root.onclick = async e => {
    const t = e.target.closest("button,a,label"); if (!t) return;
    if (t.id === "tb") return onBack ? onBack() : root.classList.remove("on");
    if (t.dataset.t) { tool = t.dataset.t; files = []; res = ""; err = ""; out = null; return draw() }
    if (t.dataset.q) { q = +t.dataset.q; return draw() }
    if (t.dataset.i) { txt = $("#tx").value; ins = t.dataset.i; return draw() }
    if (t.dataset.preview) { const f = out ? new File([out.blob], out.name, { type: out.blob.type }) : files[0]; return f && preview && preview(f) }
    if (t.dataset.print) return out && onPrint(new File([out.blob], out.name, { type: out.blob.type }));
    if (t.id === "cp") return navigator.clipboard.writeText($("#rs").value).then(() => toast("Copied"), () => toast("Copy failed"));
    if (t.id === "mk") return work(async () => { const b = await textPdf($("#rs")?.value || res); setOut(new Blob([b], { type: "application/pdf" }), "edited.pdf") });
    if (t.id !== "go") return;
    if (tool === "ai") {
      txt = $("#tx").value.trim(); ins = $("#in").value.trim() || ins;
      if (!txt || !ins) return toast("Add text and pick an instruction");
      return work(async () => { res = (await api("/api/ai", { method: "POST", json: { text: txt, instruction: ins } })).text || "" });
    }
    rg = $("#rg")?.value ?? rg;
    work(async () => {
      if (tool === "shrink") { const f = files[0], b = await canv(f, 1600, q, "image/jpeg"); return setOut(b, f.name.replace(/\.\w+$/, "") + "-small.jpg") }
      const { PDFDocument } = await lib(), d = await PDFDocument.create();
      if (tool === "merge") for (const f of files) { const s = await PDFDocument.load(await f.arrayBuffer(), { ignoreEncryption: true }); (await d.copyPages(s, s.getPageIndices())).forEach(p => d.addPage(p)) }
      if (tool === "extract") { const s = await PDFDocument.load(await files[0].arrayBuffer(), { ignoreEncryption: true }), ix = parseRange(rg, s.getPageCount()); if (!ix.length) throw new Error("No valid pages in that range"); (await d.copyPages(s, ix)).forEach(p => d.addPage(p)) }
      if (tool === "img") for (const f of files) {
        const b = await bytes(f), im = /jpe?g/i.test(f.type) ? await d.embedJpg(b) : f.type === "image/png" ? await d.embedPng(b) : await d.embedPng(await bytes(await canv(f, 4000, 1))), W = 595, H = 842, s = Math.min((W - 40) / im.width, (H - 40) / im.height, 1), w = im.width * s, hh = im.height * s;
        d.addPage([W, H]).drawImage(im, { x: (W - w) / 2, y: (H - hh) / 2, width: w, height: hh });
      }
      setOut(new Blob([await d.save()], { type: "application/pdf" }), tool === "merge" ? "merged.pdf" : tool === "extract" ? "pages.pdf" : "images.pdf");
    });
  };
  root.onchange = async e => {
    if (e.target.id === "tf") { files = [...e.target.files]; rg = $("#rg")?.value ?? rg; draw() }
    if (e.target.id === "tt" && e.target.files[0]) { txt = (await e.target.files[0].text()).slice(0, 8000); draw() }
  };
  root.oninput = e => { if (e.target.id === "tx") txt = e.target.value; if (e.target.id === "in") ins = e.target.value; if (e.target.id === "rg") rg = e.target.value };
  draw();
}
