// App shell cached, network preferred for pages. API calls (other origin) are never cached.
const C = "pl-v161";
const S = ["./", "index.html", "boot.js", "boot-tips.js", "app.css", "fonts/instrument-sans-latin.woff2", "app.js", "opt.js", "ui.js", "core.js", "tools.js", "shop.js", "scan.js", "qr.js", "store.js", "preview.js", "demo.js", "config.js", "share.js", "jsqr.js", "todo.js", "todo.css", "glass.css", "glass.js", "onboarding.js", "coach.js", "manifest.webmanifest", "icon-192.png", "icon-512.png"];
// What the first paint needs. The rest of S is opened on demand (Share, To-Do, Tools, the QR scanner) and is
// warmed right after install: pulling 600 kB of it during install put it on the same 50 kB/s link as the shell,
// which is the one moment this app must not be slow.
const CORE = ["./", "index.html", "boot.js", "boot-tips.js", "app.css", "app.js", "core.js", "ui.js", "opt.js", "scan.js", "config.js", "fonts/instrument-sans-latin.woff2", "manifest.webmanifest", "icon-192.png", "icon-512.png"];
const REST = S.filter(u => !CORE.includes(u));

self.addEventListener("install", e => e.waitUntil(
  // one file at a time: addAll() rejects as a unit, so a single 404 used to leave the whole shell empty and the
  // app blank offline. A missing file now costs that file and nothing else.
  caches.open(C).then(c => Promise.all(CORE.map(u => c.add(u).catch(() => { })))).then(() => self.skipWaiting())));

self.addEventListener("activate", e => e.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter(x => x !== C && x !== SHARE).map(x => caches.delete(x)));
  // the optional modules follow the shell, not the other way round: warmed here, after the app is interactive
  await caches.open(C).then(c => Promise.all(REST.map(u => c.add(u).catch(() => { }))));
  // a share the app was never opened to collect (a redirect that died, a sign-in that took too long) must not
  // sit in the cache for ever
  try {
    const c = await caches.open(SHARE);
    for (const req of await c.keys()) {
      const r = await c.match(req), ts = +(r && r.headers.get("x-pl-ts") || 0);
      if (!ts || Date.now() - ts > 864e5) await c.delete(req);
    }
  } catch (_) { }
  await self.clients.claim();
})()));

// ---------- Share to PrintLoop ----------
// Android/Chrome only: the share sheet POSTs the file here (manifest.share_target), and Safari has no share
// target at all. The file is parked in its own cache and the page is sent to /?shared=<key>, which is where the
// Add a print sheet picks it up. A share with no file (just a link) still opens the app.
const SHARE = "pl-share", SHARE_ITEM = "/share-item/";
self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  if (r.method === "POST" && u.origin === location.origin && u.pathname === "/share") {
    e.respondWith((async () => {
      const go = to => new Response(null, { status: 303, headers: { location: to } });
      try {
        const f = await r.formData(), file = f.get("file");
        if (!file || typeof file === "string") return go("/");
        const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
        const c = await caches.open(SHARE);
        await c.put(SHARE_ITEM + id, new Response(file, { headers: {
          "content-type": file.type || "application/octet-stream",
          "x-pl-name": encodeURIComponent(file.name || "shared"),
          "x-pl-ts": String(Date.now()),
        } }));
        return go("/?shared=" + id);
      } catch (_) { return go("/") }
    })());
    return;
  }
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

/* ---- Web Push: the OS wakes this worker with no tab open.
   6.11.1 — this used to check whether a window was "visible" and, if one was, post it a message instead of showing
   a notification. Both halves of that were wrong:
     · `visibilityState` is "visible" for an installed app sitting in the recents stack on Android, so a phone with
       PrintLoop closed still looked like a phone looking at PrintLoop;
     · nothing in the app ever listened for that message — there is no `serviceWorker.addEventListener("message")`
       anywhere — so it was dropped on the floor.
   Between them, a reminder that the server sent, the push service accepted and the phone received was thrown away
   without a trace, and the row still said `fired: 0` in the page's cached copy, which is why it rang later when the
   app was opened.
   So: always show the notification. Ringing twice while the app is in front is a small annoyance; losing the one
   notification the feature exists for is not. ---- */
/* 6.11.2 — the notification is shown twice over, and the second attempt has no icon.
   `showNotification` rejects on some Android builds when the icon or badge will not resolve, and a rejected
   promise inside `waitUntil` loses the notification completely — the same silent drop as before, one layer down.
   The text is what the notification is for, so the icon is the part that gets sacrificed. */
async function show(m) {
  const base = {
    body: m.body || "",
    tag: m.tag || m.id || "pl",            // one line per print: a second event replaces the first, never stacks
    data: { url: m.url || "./", id: m.id || "" },
  };
  try {
    await self.registration.showNotification(m.title || "PrintLoop", { ...base, icon: "icon-192.png", badge: "icon-192.png" });
  } catch (err) {
    await self.registration.showNotification(m.title || "PrintLoop", base);
  }
}

self.addEventListener("push", e => {
  let m = {};
  try { m = e.data ? e.data.json() : {} } catch (_) { }
  e.waitUntil(show(m));
});

/* 6.11.2 — the app asks which version of this worker is running. A fix that is deployed is not a fix that is
   active: an installed app can sit on an old worker for days, and there was no way to tell from the phone.
   Profile → Notifications prints this, so "the code is live" and "the code is running" stop being the same guess. */
self.addEventListener("message", e => {
  const d = e.data || {};
  if (d.t === "version" && e.source) { try { e.source.postMessage({ t: "version", v: C, at: Date.now() }) } catch (_) { } }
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
