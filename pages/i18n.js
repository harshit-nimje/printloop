// i18n.js — Hindi and Marathi for the desk only; the student app is always English. Keys are the exact English strings; anything not listed
// (file names, names, sentences with numbers in them) stays as written.
const D = {
  "Year": ["साल", "वर्ष"],
  "Branch": ["ब्रांच", "शाखा"],
  "Div": ["डिवीज़न", "तुकडी"],
  "Everything": ["सब", "सर्व"],
  "Unpaid": ["बकाया", "बाकी"],
  "To print": ["प्रिंट बाकी", "प्रिंट बाकी"],
  "Counter": ["काउंटर", "काउंटर"],
  "Print": ["प्रिंट", "प्रिंट"],
  "Hand over": ["सौंप दें", "सुपूर्द करा"],
  "Payment in": ["पैसे मिले", "पैसे मिळाले"],
  "Preparing…": ["तैयार हो रहा है…", "तयार होत आहे…"],
  "Paid · to print": ["भुगतान · प्रिंट बाकी", "भरलेले · प्रिंट बाकी"],
  "On the counter": ["काउंटर पर", "काउंटरवर"],
  "Paid in": ["मिली रकम", "जमा रक्कम"],
  "Coming in": ["आने वाले", "येणारे"],
  "Sign out": ["साइन आउट", "साइन आउट"],
  "Nothing paid": ["कोई भुगतान नहीं", "भरणा नाही"],
  "At counter": ["काउंटर पर", "काउंटरवर"],
  "Open the file": ["फ़ाइल खोलें", "फाइल उघडा"],
  "Print again": ["फिर प्रिंट करें", "पुन्हा प्रिंट करा"],
};
const DESK = /\/desk(\.html)?$/.test(globalThis.location?.pathname || "");
const get = () => { if (!DESK) return "en"; try { return localStorage.getItem("pl-lang") || "en" } catch (_) { return "en" } };
export const LANG = get(), LANGS = [["en", "English"], ["hi", "हिन्दी"], ["mr", "मराठी"]];
const I = { hi: 0, mr: 1 }[LANG];
export const tr = s => {
  if (I == null) return s;
  const k = s.trim();
  return Object.hasOwn(D, k) ? s.replace(k, D[k][I]) : s;
};
export const setLang = v => { try { localStorage.setItem("pl-lang", v) } catch (_) { } location.reload() };
// the shell's own labels are written in index.html, not rendered, so they are swapped once on load
if (I != null && globalThis.document?.body) {
  document.documentElement.lang = LANG;
  const w = document.createTreeWalker(document.body, 4);
  while (w.nextNode()) w.currentNode.nodeValue = tr(w.currentNode.nodeValue);
}
