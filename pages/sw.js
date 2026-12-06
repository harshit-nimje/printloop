// App shell cached, network preferred for pages. API calls (other origin) are never cached.
const C = "pl-v49";
const S = ["./", "index.html", "app.js", "ui.js", "core.js", "tools.js", "shop.js", "scan.js", "qr.js", "store.js", "preview.js", "demo.js", "config.js", "todo.js", "todo.css", "manifest.webmanifest", "icon-192.png", "icon-512.png"];

self.addEventListener("install", e => e.waitUntil(
  caches.open(C).then(c => c.addAll(S)).catch(() => { }).then(() => self.skipWaiting())));

self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())));

self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== location.origin) return;
  // a navigation must be fresh when the network is there, and must still open offline
  if (r.mode === "navigate") {
    e.respondWith(fetch(r).then(x => { const y = x.clone(); caches.open(C).then(c => c.put(r, y)); return x }).catch(() => caches.match(r).then(c => c || caches.match("index.html"))));
    return;
  }
  // code and styles go to the network first: a deploy must never be masked by an old cache
  if (/\.(?:js|css)$/.test(u.pathname)) {
    e.respondWith(fetch(r).then(x => { if (x.ok) { const y = x.clone(); caches.open(C).then(c => c.put(r, y)) } return x }).catch(() => caches.match(r)));
    return;
  }
  // everything else: answer from cache instantly, refresh in the background
  e.respondWith(caches.match(r).then(hit => {
    const net = fetch(r).then(x => { if (x.ok) { const y = x.clone(); caches.open(C).then(c => c.put(r, y)) } return x }).catch(() => hit);
    return hit || net;
  }));
});
