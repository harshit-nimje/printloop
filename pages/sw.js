// App shell cached, network preferred for pages. API calls (other origin) are never cached.
//
// A module service worker, so the shell list and the cache key are imported rather than copied: assets.js is the
// one list, version.js the one key. Registering with { type: "module" } is what makes the imports legal.
import { V } from "./version.js";
import { CORE, REST } from "./assets.js";
const C = V;

// 8.1.4 — the saved copy app.js keeps (SCACHE in pages/app.js). It is NOT the shell: activate's cleanup below used
// to delete every cache whose name was not the shell or the share, so every deploy threw away the one feed a phone
// could still read offline. Named here so the cleanup can spare it, and so the two files agree on one string.
const STATE = "pl-state";

// 8.1.4 — the precache reads past the HTTP cache. `c.add(u)` is `fetch(u)` with the default cache mode, so a worker
// installing after a deploy could store the previous build's bytes under the new cache name — the one thing the
// cache name exists to prevent. `cache: "reload"` makes every precached file come from the network.
const fresh = u => new Request(u, { cache: "reload" });

self.addEventListener("install", e => e.waitUntil(
  // one file at a time: addAll() rejects as a unit, so a single 404 used to leave the whole shell empty and the
  // app blank offline. A missing file now costs that file and nothing else.
  caches.open(C).then(c => Promise.all(CORE.map(u => c.add(fresh(u)).catch(() => { })))).then(() => self.skipWaiting())));

self.addEventListener("activate", e => e.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter(x => x !== C && x !== SHARE && x !== STATE).map(x => caches.delete(x)));
  // the optional modules follow the shell, not the other way round: warmed here, after the app is interactive
  // on Data Saver or 2G they are not warmed at all: each is fetched (and then cached) the first time it is opened
  const net = self.navigator?.connection;
  if (!net?.saveData && !/2g/.test(net?.effectiveType || ""))
    await caches.open(C).then(c => Promise.all(REST.map(u => c.add(fresh(u)).catch(() => { }))));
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
// 6.17.0 — the cache key belongs to the cache, not to the URL.
// The shell is precached under bare names (`app.js`), because a statically imported module must be fetched under
// the exact name its importer uses — two copies of core.js are two copies of L. But the seven entry-point tags in
// index.html and every lazy `vq()` import DO carry `?v=`, and `caches.match()` compares the whole URL. So every one
// of those requests missed the precache, and offline the boot screen waited on a module it already had.
// One rule fixes both: a cached response is stored and looked up by path, with the query dropped. A new release
// changes the cache NAME (C = V), which is what makes an old build unreachable — the query was never the guard.
const key = r => { const x = new URL(r.url); return x.origin + x.pathname };
const hit = (r, opts) => caches.match(r, { ignoreSearch: true, ...opts });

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
  // self-host serves the API from this origin too: a reply there is one person's data, never an app file
  if (r.method !== "GET" || u.origin !== location.origin || /^\/(api|ws)\//.test(u.pathname)) return;
  // a navigation must be fresh when the network is there, and must still open offline
  if (r.mode === "navigate") {
    // the network gets 2.5 s, then the shell opens from cache. A dying 2G connection used to hold a white
    // screen for as long as the fetch took to fail, which on the college wifi is not a short time.
    // only a good answer is worth keeping: a 500 page from Pages used to become the offline shell
    const net = fetch(r);
    // 8.1.4 — the write is handed to waitUntil instead of floating. It used to run as `caches.open(C).then(put)`
    // with nothing holding the worker alive, so whenever the cached shell won the race below the worker settled,
    // Chrome stopped it, and the put died with it: the cached index.html then stayed at whichever release first
    // installed it, for ever. That is a shell that reloads to the same old page no matter how often you reload.
    // cloned before the cache opens: by then the page has read the body, and a used body cannot be cloned
    e.waitUntil(net.then(x => { if (!x.ok) return; const y = x.clone(); return caches.open(C).then(c => c.put(key(r), y)) }).catch(() => { }));
    const slow = new Promise(res => setTimeout(() => res(hit(r).then(c => c || caches.match("index.html")).catch(() => null)), 2500));
    e.respondWith(Promise.race([net, slow]).then(x => x || net).catch(() => caches.match("index.html")));
    return;
  }
  // code and styles: the cache name IS the release (C = V), and a deploy brings a new worker with a new cache, so a
  // hit here can never be an old build. Cache first means a boot on a bad line costs zero bytes and zero waiting;
  // it used to wait on the network for every module, every time. A ?v= that is not this release goes to the network.
  if (/\.(?:js|css)$/.test(u.pathname)) {
    const v = u.searchParams.get("v");
    e.respondWith((async () => {
      const c = await caches.open(C);
      const got = !v || v === V ? await c.match(key(r)) : null;
      if (got) return got;
      try { const x = await fetch(r); if (x.ok) { const y = x.clone(); e.waitUntil(c.put(key(r), y).catch(() => { })) } return x } catch (err) { const old = await hit(r); if (old) return old; throw err }
    })());
    return;
  }
  // everything else: answer from cache instantly, refresh in the background
  e.respondWith(hit(r).then(got => {
    const net = fetch(r);
    // 8.1.4 — same as the navigation branch: the refresh is kept alive by waitUntil, not left floating on a worker
    // that is about to be stopped. A cached file that never gets refreshed is a file this app never updates.
    e.waitUntil(net.then(x => { if (!x.ok) return; const y = x.clone(); return caches.open(C).then(c => c.put(key(r), y)) }).catch(() => { }));
    return got || net.catch(() => got);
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
