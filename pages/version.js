// version.js — one release number and one cache key, in one place.
//
// The app is a no-build PWA, so every asset is fetched by name: the script tags in index.html, the service
// worker's cache name, and every module loaded on demand. A deploy that changes app.js but leaves a cached
// shop.js beside it is the failure this file exists to stop. `vq()` is the only way to name a module you
// import lazily, so a new page cannot be added without a cache key.
//
// Bump both numbers together: `npm run bump` (scripts/bump.mjs, or bump.py for the changelog too) rewrites this
// file, package.json, README.md, pages/index.html and pages/desk.html. sw.js imports V, so there is nothing to
// rewrite there, and a literal in it fails test/version.test.mjs.

export const VER = "8.1.16";     // the release: package.json, src/worker.js, the README badge
export const V = "pl-v282";      // the cache key: sw.js's cache name, every ?v= on a script tag or an import

// vq("./tools.js") -> "./tools.js?v=" + V. A path that already carries a query keeps it.
export const vq = (p) => p + (p.includes("?") ? "&" : "?") + "v=" + V;
