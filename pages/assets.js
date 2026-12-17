// assets.js — the app shell, in one list.
//
// This list used to live in pages/sw.js, and a page added anywhere else simply was not precached: the Share page
// and the QR scanner spent four releases missing from it, which is a blank screen offline. The service worker now
// imports the list instead of holding it, and test/version.test.mjs fails a module that is loaded but not here.
//
// `core` is what the first paint needs. The rest is opened on demand (Share, To-Do, Tools, the QR scanner) and is
// warmed right after install: pulling 600 kB of it during install put it on the same 50 kB/s link as the shell,
// which is the one moment this app must not be slow.

export const SHELL = ["./", "index.html", "boot.js", "boot-tips.js", "app.css", "fonts/instrument-sans-latin.woff2", "app.js", "opt.js", "ui.js", "feed.js", "core.js", "version.js", "net.js", "rules.js", "ledger.js", "tools.js", "shop.js", "shopflow.js", "desk-pdf.js", "scan.js", "qr.js", "store.js", "preview.js", "demo.js", "config.js", "share.js", "jsqr.js", "err.js", "todo.js", "todo.css", "glass.css", "glass.js", "onboarding.js", "fonts/instrument-serif-latin-400-normal.woff2", "fonts/instrument-serif-latin-400-italic.woff2", "coach.js", "manifest.webmanifest", "icon-192.png", "icon-512.png"];

export const CORE = ["./", "index.html", "boot.js", "boot-tips.js", "app.css", "app.js", "feed.js", "core.js", "version.js", "net.js", "rules.js", "ledger.js", "ui.js", "opt.js", "scan.js", "config.js", "err.js", "fonts/instrument-sans-latin.woff2", "manifest.webmanifest", "icon-192.png", "icon-512.png"];

// everything the first paint does not need, warmed once the app is interactive
export const REST = SHELL.filter(u => !CORE.includes(u));
