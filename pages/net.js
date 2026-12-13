// net.js — one request module for every client in the app.
//
// Before this file there were four: app.js's api() and postOnce(), todo.js's call() and call2() (the same nine
// lines with a different prefix), and two bare fetch() calls in shop.js. Only app.js knew that a 401 means the
// session is gone, and only uploads retried. Nothing here could be tested, because every copy read localStorage
// and called the global fetch itself.
//
// So the three things that made it untestable are arguments: where the API is, what the token is, and what a 401
// means. The rest is one interface: json(), send(), upload(), blob().
//
//   const net = createNet({ api: () => API, token: () => token, on401: (p) => { logout(); return true } });
//   await net.json("/api/state");
//   await net.json("/api/jobs", { method: "POST", json: meta });
//   await net.upload("/api/jobs", formData, onProgress, onWait);
//
// A thrown error carries `status` (the HTTP code, when there was one) and, for uploads, `tries` (how many
// attempts it took) and `final` (true when retrying cannot help: a 4xx, a 401, an abort).

export const TRIES = [0, 1500, 4000, 9000]; // ms to wait before attempts 2, 3 and 4
export const ATTEMPTS = TRIES.length;

export function createNet({ api = () => "", token = () => "", on401 = () => false, fetch: doFetch, xhr } = {}) {
  const get = doFetch || ((...a) => globalThis.fetch(...a));
  const open = xhr || (() => new XMLHttpRequest());
  const auth = () => { const t = token(); return t ? { Authorization: "Bearer " + t } : {} };
  const fail = (msg, status) => Object.assign(new Error(msg), status ? { status } : {});

  // The server's own sentence, or a plain one. A 401 is the session ending: `on401(path)` decides whether that
  // is this client's business (a signed-out OTP call is not) and returns true if it handled it.
  // `fallback` is the sentence when the body carries none: a string, or a function of the status code for the
  // callers that would rather report the code than a generic line.
  const handle = async (path, r, fallback) => {
    let d = {};
    try { d = await r.json() } catch (_) { }
    if (r.status === 401 && token() && on401(path)) throw fail("Signed out", 401);
    if (!r.ok) throw fail(d.error || (typeof fallback === "function" ? fallback(r.status) : fallback) || "Something went wrong", r.status);
    return d;
  };

  // JSON in, JSON out. `json` sets the content type and stringifies; `body` goes through untouched (FormData).
  async function json(path, o = {}) {
    const { json: payload, fallback, ...rest } = o;
    const body = payload === undefined ? rest.body : JSON.stringify(payload);
    const headers = payload === undefined ? auth() : { ...auth(), "content-type": "application/json" };
    let r;
    try { r = await get(api() + path, { ...rest, body, headers }) } catch (_) { throw fail("No connection") }
    return handle(path, r, fallback);
  }

  // One attempt, on an XHR: only XHR says how many bytes have left the phone, and that number is the bar in
  // the chat. Same answers as json() — the server's sentence, a 401 that ends the session.
  function send(path, body, onp) {
    return new Promise((res, rej) => {
      const x = open();
      x.open("POST", api() + path);
      const t = token(); if (t) x.setRequestHeader("Authorization", "Bearer " + t);
      x.upload.onprogress = e => { if (e.lengthComputable && e.total) onp && onp(e.loaded / e.total) };
      const no = (msg, final, status) => rej(Object.assign(fail(msg, status), { final }));
      x.onload = () => {
        let d = {}; try { d = JSON.parse(x.responseText) } catch (_) { }
        if (x.status === 401 && token() && on401(path)) return no("Signed out", true, 401);
        if (x.status < 200 || x.status >= 300) return no(d.error || "Something went wrong", x.status < 500 && x.status !== 429, x.status);
        res(d);
      };
      x.onerror = () => no("No connection", false);
      x.onabort = () => no("Upload cancelled", true);
      x.send(body);
    });
  }

  // Campus Wi-Fi drops mid-body, and a 20 MB scan that died at 80% used to cost the file, the sheet and the tap.
  // The same body goes again with a growing wait. A 4xx is the server's answer and is never retried — that is
  // not a bad connection — while a 5xx, a 429 and a dead socket are.
  async function upload(path, body, onp, onwait, tries = TRIES) {
    let last = fail("No connection"), n = 0;
    for (let i = 0; i < tries.length; i++) {
      if (i) { onwait && onwait(i + 1, tries[i]); await new Promise(r => setTimeout(r, tries[i])) }
      n++;
      try { return await send(path, body, onp) } catch (e) { last = e; if (e.final) break }
    }
    last.tries = n;
    throw last;
  }

  // Bytes out, for a file the caller is going to show. The body is not JSON, so a failed read of it is not an
  // error — the status is.
  async function blob(path, message = "Couldn’t open that file") {
    let r;
    try { r = await get(api() + path, { headers: auth() }) } catch (_) { throw fail("No connection") }
    if (!r.ok) {
      let d = {}; try { d = await r.json() } catch (_) { }
      throw fail(d.error || message, r.status);
    }
    return r.blob();
  }

  // The Response itself, for a caller that wants the bytes as a stream and not a buffer: the job file is up to
  // 20 MB and the reader in app.js hands it straight to the browser. null when the answer was not ok.
  async function raw(path, o = {}) {
    let r;
    try { r = await get(api() + path, { ...o, headers: auth() }) } catch (_) { return null }
    if (r.status === 401 && token() && on401(path)) throw fail("Signed out", 401);
    return r.ok ? r : null;
  }

  return { json, send, upload, blob, raw };
}
