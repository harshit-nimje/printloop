// App shell cached, network preferred for pages. API calls (other origin) are never cached.
const C = "pl-v95";
const S = ["./", "index.html", "app.css", "fonts/instrument-sans-latin.woff2", "app.js", "ui.js", "core.js", "tools.js", "shop.js", "scan.js", "qr.js", "store.js", "preview.js", "demo.js", "config.js", "todo.js", "todo.css", "glass.css", "glass.js", "glass-gl.js", "glass-panes.js", "manifest.webmanifest", "icon-192.png", "icon-512.png"];

self.addEventListener("install", e => e.waitUntil(
  caches.open(C).then(c => c.addAll(S)).catch(() => { }).then(() => self.skipWaiting())));

self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())));

self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== location.origin) return;
  // a navigation must be fresh when the network is there, and must still open offline
  if (r.mode === "navigate") {
    // the network gets 2.5 s, then the shell opens from cache. A dying 2G connection used to hold a white
    // screen for as long as the fetch took to fail, which on the college wifi is not a short time.
    const net = fetch(r).then(x => { const y = x.clone(); caches.open(C).then(c => c.put(r, y)); return x });
    const slow = new Promise(res => setTimeout(() => res(caches.match(r).then(c => c || caches.match("index.html")).catch(() => null)), 2500));
    e.respondWith(Promise.race([net, slow]).then(x => x || net).catch(() => caches.match("index.html")));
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

/* ---- Web Push: the OS wakes this worker with no tab open. If a window is already in front of the user the
   in-app toast has said it, so stay quiet instead of ringing twice. ---- */
self.addEventListener("push", e => {
  let m = {};
  try { m = e.data ? e.data.json() : {} } catch (_) { }
  e.waitUntil((async () => {
    const cs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (cs.some(c => c.visibilityState === "visible")) { cs.forEach(c => { try { c.postMessage({ t: "push", m }) } catch (_) { } }); return }
    await self.registration.showNotification(m.title || "PrintLoop", {
      body: m.body || "",
      tag: m.tag || m.id || "pl",          // one line per print: a second event replaces the first, never stacks
      icon: "icon-192.png",
      badge: "icon-192.png",
      data: { url: m.url || "./", id: m.id || "" },
    });
  })());
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  const data = e.notification.data || {};
  e.waitUntil((async () => {
    const cs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const hit = cs.find(c => c.url.startsWith(self.registration.scope)); // the PWA is already open: focus it
    if (hit) { try { await hit.focus(); hit.postMessage({ t: "open", id: data.id }) } catch (_) { } return }
    await self.clients.openWindow(new URL(data.url || "./", self.registration.scope).href);
  })());
});
