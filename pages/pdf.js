// pdf-lib, loaded on first use and shared by the tools page and the shop PC's print button.
// The SRI hash pins the exact file; if you bump the version you must regenerate the hash.
const SRC = "https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js";
const SRI = "sha384-weMABwrltA6jWR8DDe9Jp5blk+tZQh7ugpCsF3JwSA53WZM9/14PjS5LAJNHNjAI";
let P = null;
export const lib = () => P || (P = new Promise((res, rej) => {
  if (window.PDFLib) return res(window.PDFLib);
  const s = document.createElement("script");
  s.src = SRC; s.integrity = SRI; s.crossOrigin = "anonymous";
  s.onload = () => res(window.PDFLib);
  s.onerror = () => { P = null; rej(new Error("Couldn\u2019t load the PDF engine. Check your connection.")) };
  document.head.appendChild(s);
}));
export const pdfPages = async f => (await (await lib()).PDFDocument.load(await f.arrayBuffer(), { ignoreEncryption: true })).getPageCount();
