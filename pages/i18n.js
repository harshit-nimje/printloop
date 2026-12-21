// i18n.js — Hindi and Marathi for the fixed labels. Keys are the exact English strings; anything not listed
// (file names, names, sentences with numbers in them) stays as written.
const D = {
  "Add a print": ["प्रिंट जोड़ें", "प्रिंट जोडा"],
  "Run": ["ट्रिप", "फेरी"],
  "Chat": ["चैट", "चॅट"],
  "Shop": ["दुकान", "दुकान"],
  "Tools": ["टूल्स", "टूल्स"],
  "Share": ["शेयर", "शेअर"],
  "Profile": ["प्रोफ़ाइल", "प्रोफाइल"],
  "Send to group": ["ग्रुप में भेजें", "ग्रुपला पाठवा"],
  "Add print": ["प्रिंट जोड़ें", "प्रिंट जोडा"],
  "Edit print": ["प्रिंट बदलें", "प्रिंट बदला"],
  "Choose file": ["फ़ाइल चुनें", "फाइल निवडा"],
  "Needed by": ["कब तक चाहिए", "कधीपर्यंत हवे"],
  "from now": ["अब से", "आतापासून"],
  "30 minutes": ["30 मिनट", "30 मिनिटे"],
  "Print": ["प्रिंट", "प्रिंट"],
  "B&W": ["ब्लैक एंड व्हाइट", "ब्लॅक अँड व्हाइट"],
  "Colour": ["रंगीन", "रंगीत"],
  "2-sided": ["दोनों तरफ़", "दोन्ही बाजू"],
  "1-sided": ["एक तरफ़", "एक बाजू"],
  "Copies": ["कॉपी", "प्रती"],
  "Pages": ["पेज", "पाने"],
  "Who sees it": ["कौन देखेगा", "कोण पाहणार"],
  "Whole class": ["पूरी क्लास", "संपूर्ण वर्ग"],
  "Only me": ["सिर्फ़ मैं", "फक्त मी"],
  "Note (optional)": ["नोट (वैकल्पिक)", "टीप (ऐच्छिक)"],
  "Waiting for a runner": ["रनर का इंतज़ार", "रनरची वाट पाहत आहे"],
  "Carry it": ["मैं ले जाऊँगा", "मी घेऊन जातो"],
  "Withdraw": ["वापस लें", "मागे घ्या"],
  "In your run": ["आपकी ट्रिप में", "तुमच्या फेरीत"],
  "Open run": ["ट्रिप खोलें", "फेरी उघडा"],
  "Printed": ["प्रिंट हो गया", "प्रिंट झाले"],
  "✓ Received": ["✓ मिल गया", "✓ मिळाले"],
  "Need a copy too?": ["आपको भी कॉपी चाहिए?", "तुम्हालाही प्रत हवी?"],
  "Active run": ["चालू ट्रिप", "चालू फेरी"],
  "Owners see live updates": ["मालिकों को लाइव अपडेट दिखते हैं", "मालकांना लाइव्ह अपडेट दिसतात"],
  "+ Add jobs": ["+ काम जोड़ें", "+ कामे जोडा"],
  "Xerox bill": ["ज़ेरॉक्स बिल", "झेरॉक्स बिल"],
  "To collect": ["लेना है", "घ्यायचे"],
  "Send to PC": ["PC पर भेजें", "PC वर पाठवा"],
  "Pay for Xerox": ["ज़ेरॉक्स के पैसे दें", "झेरॉक्सचे पैसे द्या"],
  "Cancel run": ["ट्रिप रद्द करें", "फेरी रद्द करा"],
  "Slide to finish job": ["काम पूरा करने के लिए स्लाइड करें", "काम पूर्ण करण्यासाठी स्लाइड करा"],
  "Preview file": ["फ़ाइल देखें", "फाइल पहा"],
  "Send to the shop": ["दुकान पर भेजें", "दुकानात पाठवा"],
  "Send, pay cash": ["भेजें, नकद देंगे", "पाठवा, रोख देणार"],
  "Pay cash at the counter": ["काउंटर पर नकद दें", "काउंटरवर रोख द्या"],
  "Checkout": ["भुगतान", "पेमेंट"],
  "Cash": ["नकद", "रोख"],
  "Payment done": ["भुगतान हो गया", "पेमेंट झाले"],
  "Not yet": ["अभी नहीं", "अजून नाही"],
  "Back": ["पीछे", "मागे"],
  "Done": ["हो गया", "झाले"],
  "Open file": ["फ़ाइल खोलें", "फाइल उघडा"],
  "Select": ["चुनें", "निवडा"],
  "Save": ["सेव करें", "सेव्ह करा"],
  "Delete for me": ["मेरे लिए हटाएँ", "माझ्यासाठी हटवा"],
  "Payment method": ["भुगतान का तरीका", "पेमेंट पद्धत"],
  "Language": ["भाषा", "भाषा"],
  "Your class": ["आपकी क्लास", "तुमचा वर्ग"],
  "Your record": ["आपका रिकॉर्ड", "तुमची नोंद"],
  "Sign out": ["साइन आउट", "साइन आउट"],
  "Appearance": ["दिखावट", "स्वरूप"],
  "Ledger": ["हिसाब", "हिशोब"],
};
const get = () => { try { return localStorage.getItem("pl-lang") || "en" } catch (_) { return "en" } };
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
