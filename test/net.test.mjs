// net.js — the four rules that used to be copied into four clients, tested once.
//
// Nothing here touches a network, a browser or a Worker: fetch and XMLHttpRequest come in as arguments, which
// is the whole point of the module.
import test from "node:test";
import assert from "node:assert/strict";
import { createNet, TRIES, ATTEMPTS } from "../pages/net.js";

// A Response good enough for net.js: json() and blob() and a status.
const res = (status, body, type = "json") => ({
  status, ok: status >= 200 && status < 300,
  json: async () => { if (type !== "json") throw new Error("not json"); return body },
  blob: async () => ({ kind: "blob", body }),
});

function fakeFetch(...answers) {
  const calls = [];
  const f = async (url, o) => {
    calls.push({ url, ...o });
    const a = answers.length > 1 ? answers.shift() : answers[0];
    if (a instanceof Error) throw a;
    return a;
  };
  f.calls = calls;
  return f;
}

// An XHR that fails `plan` times and then succeeds, so the retry ladder can be walked without waiting for it.
function fakeXhr(plan, { status = 200, body = { ok: true } } = {}) {
  const sent = [];
  const cls = class {
    constructor() { this.upload = {}; this.headers = {} }
    open(method, url) { this.method = method; this.url = url }
    setRequestHeader(k, v) { this.headers[k] = v }
    send(payload) {
      sent.push({ url: this.url, payload });
      // the fake reports half the body leaving before it lands, like a real XHR does
      if (this.upload.onprogress) this.upload.onprogress({ lengthComputable: true, loaded: 50, total: 100 });
      const step = plan.shift() || { ok: true };
      setTimeout(() => {
        if (step.die) { this.onerror(); return }
        this.status = step.status ?? status;
        this.responseText = JSON.stringify(step.body ?? body);
        this.onload();
      }, 0);
    }
  };
  cls.sent = sent;
  return cls;
}

const noWait = () => {}; // the ladder's sleeps are the caller's business, not the test's

test("a request carries the token, and a 401 ends the session once", async () => {
  const seen = [];
  let signedOut = 0;
  const net = createNet({
    api: () => "https://api.test",
    token: () => "tok",
    on401: (p) => { seen.push(p); signedOut++; return true },
    fetch: fakeFetch(res(401, { error: "expired" })),
  });
  await assert.rejects(() => net.json("/api/state"), /Signed out/);
  assert.equal(signedOut, 1);
  assert.equal(seen[0], "/api/state", "the path is handed to on401, so a sign-in door can opt out");
});

test("a 401 on a sign-in door is an answer, not an expiry", async () => {
  let signedOut = 0;
  const net = createNet({
    api: () => "https://api.test",
    token: () => "tok",
    on401: (p) => (/otp|verify/.test(p) ? false : (signedOut++, true)),
    fetch: fakeFetch(res(401, { error: "That code is wrong" })),
  });
  await assert.rejects(() => net.json("/api/verify", { method: "POST", json: {} }), /That code is wrong/);
  assert.equal(signedOut, 0, "the app signed itself out while someone was typing a code");
});

test("no token means no header, and the server's sentence is what the caller sees", async () => {
  const f = fakeFetch(res(400, { error: "That would put the print over the Rs 200 a runner can front" }));
  const net = createNet({ api: () => "https://api.test", fetch: f });
  await assert.rejects(() => net.json("/api/jobs", { method: "POST", json: { pages: 500 } }), /over the Rs 200/);
  assert.deepEqual(f.calls[0].headers, { "content-type": "application/json" });
  assert.equal(f.calls[0].body, JSON.stringify({ pages: 500 }));
});

test("a dead connection is one plain sentence, not a TypeError from fetch", async () => {
  const net = createNet({ api: () => "", fetch: fakeFetch(new TypeError("Failed to fetch")) });
  await assert.rejects(() => net.json("/api/state"), (e) => e.message === "No connection");
});

test("a caller can name the fallback, and the status rides along on the error", async () => {
  const net = createNet({ api: () => "", fetch: fakeFetch(res(503, {})) });
  await assert.rejects(
    () => net.json("/api/pair", { method: "POST", fallback: (s) => "server said " + s }),
    (e) => e.message === "server said 503" && e.status === 503,
  );
});

test("the upload ladder is four attempts, and a 4xx is not one of them", async () => {
  assert.deepEqual(TRIES, [0, 1500, 4000, 9000]);
  assert.equal(ATTEMPTS, 4);

  // three dead sockets, then the file lands
  const X = fakeXhr([{ die: 1 }, { die: 1 }, { die: 1 }, { ok: true }]);
  const waits = [];
  const net = createNet({ api: () => "", token: () => "tok", xhr: () => new X() });
  const d = await net.upload("/api/jobs", "BODY", () => {}, (n, ms) => waits.push([n, ms]));
  assert.deepEqual(d, { ok: true });
  assert.equal(X.sent.length, 4, "a dropped connection did not get its retries");
  assert.deepEqual(waits, [[2, 1500], [3, 4000], [4, 9000]], "the wait between tries is not the ladder");
  assert.equal(X.sent[0].payload, "BODY", "the same body goes again, so the file is not lost");

  // a 413 is the server's answer: one attempt, and the count is reported
  const Y = fakeXhr([{ status: 413, body: { error: "Too big" } }]);
  const net2 = createNet({ api: () => "", xhr: () => new Y() });
  await assert.rejects(() => net2.upload("/api/jobs", "BODY", () => {}, noWait), (e) => {
    assert.equal(e.message, "Too big");
    assert.equal(e.tries, 1);
    assert.equal(e.final, true);
    return true;
  });
  assert.equal(Y.sent.length, 1, "a 413 was retried as if it were a bad connection");

  // a 500 is not: the server fell over, and the next attempt is free
  const Z = fakeXhr([{ status: 500 }, { ok: true }]);
  const net3 = createNet({ api: () => "", xhr: () => new Z() });
  await net3.upload("/api/jobs", "BODY", () => {}, noWait);
  assert.equal(Z.sent.length, 2);
});

test("upload progress is bytes that left the phone", async () => {
  const X = fakeXhr([{ ok: true }]);
  const net = createNet({ api: () => "", xhr: () => new X() });
  const seen = [];
  await net.upload("/api/jobs", "BODY", (p) => seen.push(p), noWait);
  assert.deepEqual(seen, [0.5], "the bar has nothing to draw");
  assert.equal(X.sent.length, 1);
});

test("blob() and raw() hand back bytes, and a refusal is the server's sentence", async () => {
  const net = createNet({ api: () => "", token: () => "tok", fetch: fakeFetch(res(200, { size: 3 }, "bytes")) });
  assert.deepEqual(await net.blob("/api/jobs/j1/file"), { kind: "blob", body: { size: 3 } });

  const gone = createNet({ api: () => "", fetch: fakeFetch(res(404, { error: "Not found" })) });
  await assert.rejects(() => gone.blob("/api/jobs/j1/file"), /Not found/);
  assert.equal(await gone.raw("/api/jobs/j1/file"), null, "raw() answers null instead of throwing at a caller that polls");
});
