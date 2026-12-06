// sniff the first bytes so a renamed .exe can't sit in KV wearing a .pdf hat
export const looks = (b, name) => {
  const h = new Uint8Array(b.slice(0, 1024));
  const has = (sig, off = 0) => sig.every((x, i) => h[off + i] === x);
  if (/%PDF/.test(new TextDecoder("latin1").decode(h))) return "application/pdf";
  if (has([0x89, 0x50, 0x4e, 0x47])) return "image/png";
  if (has([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (has([0x47, 0x49, 0x46, 0x38])) return "image/gif";
  if (has([0x52, 0x49, 0x46, 0x46]) && new TextDecoder("latin1").decode(h.slice(8, 12)) === "WEBP") return "image/webp";
  if (/\.(docx?|pptx?|xlsx?|odt|rtf)$/i.test(name) && /^(PK|\xd0\xcf\x11\xe0|{)/.test(new TextDecoder("latin1").decode(h.slice(0, 4)))) return "application/octet-stream"; // never the browser's type: "text/html" would render
  // plain text: printable, previewable, and it has no signature to check — so require it to look like text
  if (/\.(txt|md|csv|tsv|log|json)$/i.test(name) && !h.includes(0) && !/[\x00-\x08\x0e-\x1f]/.test(new TextDecoder("latin1").decode(h))) return "text/plain";
  return "";
};
