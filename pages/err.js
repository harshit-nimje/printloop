/* Client errors, out of a phone nobody can open the console of.
   An uncaught throw on the upload button left no trace anywhere: the worker logs what the worker does, and this
   page's own crashes died with the tab. Two listeners, one beacon, no dependency and no CSP change — the request
   goes to the API origin the page already talks to, as text/plain so it stays a simple request with no preflight.
   Never the location: a hash can hold #login=<code> or #share=<code>, and a log is not the place for either.
   Twenty distinct messages per page load, so a render loop cannot turn into a thousand beacons. */
(() => {
  const seen = new Set();
  const API = (window.PL && window.PL.API) || "";
  const ua = navigator.userAgent.slice(0, 100);
  const send = m => {
    if (!API || seen.size > 20 || seen.has(m.msg)) return;
    seen.add(m.msg);
    try { navigator.sendBeacon(API + "/api/err", new Blob([JSON.stringify(m)], { type: "text/plain" })) } catch (_) { }
  };
  addEventListener("error", e => send({
    msg: String(e.message || "error").slice(0, 300),
    at: (String(e.filename || "").split("/").pop() || "") + ":" + (e.lineno || 0),
    ua,
  }));
  addEventListener("unhandledrejection", e => send({
    msg: String((e.reason && e.reason.message) || e.reason || "rejection").slice(0, 300),
    ua,
  }));
})();
