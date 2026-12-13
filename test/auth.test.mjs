// Google SSO: start -> callback -> one-time code -> session. Google's token endpoint is stubbed.
import test from "node:test";
import assert from "node:assert/strict";
import { hasSqlite, makeEnv, req, json } from "./harness.mjs";

const skip = hasSqlite ? false : "run `npm i -D better-sqlite3` to test the backend";
const b64u = o => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = claims => [b64u({ alg: "RS256", typ: "JWT" }), b64u(claims), "sig"].join(".");

const CLAIMS = {
  iss: "https://accounts.google.com", aud: "test-client.apps.googleusercontent.com",
  sub: "109876543210987654321", email: "aarav@student.sfit.ac.in", email_verified: true,
  name: "Aarav Mehta", exp: Math.floor(Date.now() / 1000) + 3600,
};

async function load() {
  const { env, db, kv, ctx } = makeEnv({ google: true });
  const w = await import("../src/worker.js");
  return { default: w.default, env, ctx, db, kv };
}
// swap the token endpoint for a stub that returns whatever claims the test wants
async function withGoogle(claims, fn) {
  const real = globalThis.fetch;
  let seen = null;
  globalThis.fetch = async (u, o) => {
    if (String(u).includes("oauth2.googleapis.com")) {
      seen = { url: String(u), body: String(o.body) };
      return new Response(JSON.stringify({ id_token: jwt(claims), access_token: "a" }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return real(u, o);
  };
  try { return await fn(() => seen) } finally { globalThis.fetch = real }
}

const start = (api, ret = "https://printloop.pages.dev/") =>
  req(api, api.ctx, "/api/auth/google/start?return=" + encodeURIComponent(ret));

test("config advertises google sign-in when a client id is set", { skip }, async () => {
  const api = await load();
  const c = await json(await req(api, api.ctx, "/api/config"));
  assert.equal(c.auth, "google");
  assert.match(c.ver, /^\d+\.\d+\.\d+$/, "a version bump must not need a test edit");
});

test("start redirects to Google with PKCE and a single-use state", { skip }, async () => {
  const api = await load();
  const r = await start(api);
  assert.equal(r.status, 302);
  const loc = new URL(r.headers.get("location"));
  assert.equal(loc.origin + loc.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(loc.searchParams.get("client_id"), "test-client.apps.googleusercontent.com");
  assert.equal(loc.searchParams.get("code_challenge_method"), "S256");
  assert.equal(loc.searchParams.get("redirect_uri"), "https://api.test/api/auth/google/callback");
  assert.match(loc.searchParams.get("scope"), /openid/);
  const state = loc.searchParams.get("state");
  const kept = JSON.parse(api.db.prepare("SELECT v FROM handoff WHERE k=?").get("gs:" + state).v);
  assert.equal(kept.ret, "https://printloop.pages.dev/");
  assert.ok(kept.v.length >= 32, "PKCE verifier is kept for the token call");
});

test("full sign-in: callback hands back a one-time code, exchange hands back a session", { skip }, async () => {
  const api = await load();
  const loc = new URL((await start(api)).headers.get("location"));
  const state = loc.searchParams.get("state");

  const cb = await withGoogle(CLAIMS, async seen => {
    const r = await req(api, api.ctx, `/api/auth/google/callback?state=${state}&code=authcode`);
    assert.equal(r.status, 302);
    const body = seen().body;
    assert.match(body, /code_verifier=/);
    assert.match(body, /grant_type=authorization_code/);
    return r;
  });
  const back = cb.headers.get("location");
  assert.match(back, /^https:\/\/printloop\.pages\.dev\/#login=lc_[0-9a-f]{48}$/);

  const code = back.split("#login=")[1];
  const ex = await json(await req(api, api.ctx, "/api/auth/exchange", { method: "POST", body: { code } }));
  assert.equal(ex.status, 200);
  assert.equal(ex.me.email, "aarav@student.sfit.ac.in");
  assert.equal(ex.needsProfile, true);
  assert.equal(api.db.prepare("SELECT 1 x FROM handoff WHERE k=?").get("lc:" + code), undefined, "the handoff code is burned");
  const exp = api.db.prepare("SELECT exp FROM sessions ORDER BY exp DESC LIMIT 1").get().exp;
  assert.ok(Math.abs(exp - (Date.now() + 90 * 864e5)) < 60000, "a Google session lasts 90 days, the same as an email-code one");

  // second use of the same code fails
  const again = await json(await req(api, api.ctx, "/api/auth/exchange", { method: "POST", body: { code } }));
  assert.equal(again.status, 400);

  // the session works, and the account is keyed on sub
  const s = await json(await req(api, api.ctx, "/api/state", { token: ex.token }));
  assert.equal(s.status, 403, "profile still needed");
  const p = await json(await req(api, api.ctx, "/api/profile", { method: "PUT", token: ex.token, body: { name: "Aarav Mehta", upi: "aarav@okbank", branch: "EXTC", yr: "TE", sec: "B", batch: 2 } }));
  assert.equal(p.status, 200);
  const s2 = await json(await req(api, api.ctx, "/api/state", { token: ex.token }));
  assert.equal(s2.group.name, "TE · EXTC · B");
  assert.equal(api.db.prepare("SELECT google_sub FROM users").get().google_sub, CLAIMS.sub);

  // signing in again reuses the same row instead of making a second account
  const loc2 = new URL((await start(api)).headers.get("location"));
  const cb2 = await withGoogle(CLAIMS, () => req(api, api.ctx, `/api/auth/google/callback?state=${loc2.searchParams.get("state")}&code=c2`));
  const code2 = cb2.headers.get("location").split("#login=")[1];
  await req(api, api.ctx, "/api/auth/exchange", { method: "POST", body: { code: code2 } });
  assert.equal(api.db.prepare("SELECT COUNT(*) n FROM users").get().n, 1);
});

test("a recycled email can't take over an account that belongs to another Google account", { skip }, async () => {
  const api = await load();
  const signIn = async claims => {
    const loc = new URL((await start(api)).headers.get("location"));
    return (await withGoogle(claims, () => req(api, api.ctx, `/api/auth/google/callback?state=${loc.searchParams.get("state")}&code=x`))).headers.get("location");
  };
  assert.match(await signIn(CLAIMS), /#login=/);
  assert.match(await signIn({ ...CLAIMS, sub: "999" }), /#autherr=emailtaken$/, "same email, different Google account, and it says so");
  assert.equal(api.db.prepare("SELECT google_sub FROM users").get().google_sub, CLAIMS.sub, "the owner keeps the account");
  // an account made with an email code (no Google id yet) still links on first Google sign-in
  api.db.prepare("INSERT INTO users(id,email,created) VALUES('u2','riya@student.sfit.ac.in',0)").run();
  assert.match(await signIn({ ...CLAIMS, sub: "222", email: "riya@student.sfit.ac.in" }), /#login=/);
  assert.equal(api.db.prepare("SELECT google_sub FROM users WHERE id='u2'").get().google_sub, "222");
});

test("a Google account outside the college domain is refused", { skip }, async () => {
  const api = await load();
  const loc = new URL((await start(api)).headers.get("location"));
  const r = await withGoogle({ ...CLAIMS, email: "someone@gmail.com" }, () =>
    req(api, api.ctx, `/api/auth/google/callback?state=${loc.searchParams.get("state")}&code=x`));
  assert.match(r.headers.get("location"), /#autherr=domain$/);
  assert.equal(api.db.prepare("SELECT COUNT(*) n FROM users").get().n, 0);
});

test("unverified email, replayed state and a cancelled consent all bounce back safely", { skip }, async () => {
  const api = await load();

  const l1 = new URL((await start(api)).headers.get("location"));
  const un = await withGoogle({ ...CLAIMS, email_verified: false }, () =>
    req(api, api.ctx, `/api/auth/google/callback?state=${l1.searchParams.get("state")}&code=x`));
  assert.match(un.headers.get("location"), /#autherr=unverified$/);

  const l2 = new URL((await start(api)).headers.get("location"));
  const s2 = l2.searchParams.get("state");
  await withGoogle(CLAIMS, () => req(api, api.ctx, `/api/auth/google/callback?state=${s2}&code=a`));
  const replay = await withGoogle(CLAIMS, () => req(api, api.ctx, `/api/auth/google/callback?state=${s2}&code=b`));
  assert.match(replay.headers.get("location"), /#autherr=badstate$/);

  const l3 = new URL((await start(api)).headers.get("location"));
  const denied = await req(api, api.ctx, `/api/auth/google/callback?state=${l3.searchParams.get("state")}&error=access_denied`);
  assert.match(denied.headers.get("location"), /#autherr=denied$/);
});

test("a tampered audience is refused", { skip }, async () => {
  const api = await load();
  const loc = new URL((await start(api)).headers.get("location"));
  const r = await withGoogle({ ...CLAIMS, aud: "someone-elses-client" }, () =>
    req(api, api.ctx, `/api/auth/google/callback?state=${loc.searchParams.get("state")}&code=x`));
  assert.match(r.headers.get("location"), /#autherr=token$/);
});

test("return URL cannot be used as an open redirect", { skip }, async () => {
  const api = await load();
  const loc = new URL((await start(api, "https://evil.example/steal")).headers.get("location"));
  const cb = await withGoogle(CLAIMS, () =>
    req(api, api.ctx, `/api/auth/google/callback?state=${loc.searchParams.get("state")}&code=x`));
  const back = cb.headers.get("location");
  assert.ok(back.startsWith("https://printloop.pages.dev/"), back);
});

test("exchange rejects anything that is not a handoff code", { skip }, async () => {
  const api = await load();
  for (const code of ["", "lc_short", "../../etc", "x".repeat(60)]) {
    const r = await json(await req(api, api.ctx, "/api/auth/exchange", { method: "POST", body: { code } }));
    assert.equal(r.status, 400, code);
  }
});

test("email code falls back Brevo, Gmail, Mailjet in turn, and 502s when every sender fails", { skip }, async () => {
  const { env, ctx, db } = makeEnv({ devOtp: "0" });
  db.prepare("INSERT INTO users(id,email,created) VALUES('z','z@student.sfit.ac.in',0)").run(); // codes only go to known addresses
  Object.assign(env, { BREVO_API_KEY: "k", MAIL_FROM: "a@b.c", GOOGLE_CLIENT_ID: "cid", GOOGLE_CLIENT_SECRET: "cs", GMAIL_REFRESH_TOKEN: "rt", MJ_KEY: "mk", MJ_SECRET: "ms" });
  const api = { default: (await import("../src/worker.js")).default, env, ctx };
  const real = globalThis.fetch, hits = [];
  let gmailOk = true, mjOk = true;
  globalThis.fetch = async (u, o) => {
    const s = String(u); hits.push(s);
    if (s.includes("brevo")) return new Response("daily limit", { status: 429 });
    if (s.includes("oauth2.googleapis.com")) { assert.match(String(o.body), /refresh_token=rt/); return Response.json({ access_token: "at" }) }
    if (s.includes("gmail.googleapis.com")) {
      assert.equal(o.headers.authorization, "Bearer at");
      const mime = Buffer.from(JSON.parse(o.body).raw, "base64url").toString();
      assert.match(mime, /^To: z@student\.sfit\.ac\.in\r\nSubject: \d{6} is your PrintLoop code/);
      return new Response("{}", { status: gmailOk ? 200 : 500 });
    }
    if (s.includes("api.mailjet.com")) {
      assert.equal(o.headers.authorization, "Basic " + btoa("mk:ms"));
      assert.equal(JSON.parse(o.body).Messages[0].To[0].Email, "z@student.sfit.ac.in");
      return new Response("{}", { status: mjOk ? 200 : 401 });
    }
    return real(u, o);
  };
  try {
    const ok = await json(await req(api, ctx, "/api/otp", { method: "POST", body: { email: "z@student.sfit.ac.in" } }));
    assert.equal(ok.status, 200); assert.equal(ok.dev_code, undefined);
    assert.deepEqual(hits.map(h => new URL(h).hostname), ["api.brevo.com", "oauth2.googleapis.com", "gmail.googleapis.com"]);
    gmailOk = false; hits.length = 0;
    assert.equal((await json(await req(api, ctx, "/api/otp", { method: "POST", body: { email: "z@student.sfit.ac.in" } }))).status, 200);
    assert.equal(new URL(hits.at(-1)).hostname, "api.mailjet.com");
    mjOk = false;
    assert.equal((await json(await req(api, ctx, "/api/otp", { method: "POST", body: { email: "z@student.sfit.ac.in" } }))).status, 502);
  } finally { globalThis.fetch = real }
});

test("Drive: connect once, the worker keeps the grant, any device gets a token, a revoked grant asks again", { skip }, async () => {
  const api = await load();
  const { createHash } = await import("node:crypto");
  api.db.prepare("INSERT INTO users(id,email,created) VALUES('ud','aarav@student.sfit.ac.in',0)").run();
  api.db.prepare("INSERT INTO sessions(hash,uid,exp) VALUES(?,?,?)").run(createHash("sha256").update("tok-d").digest("hex"), "ud", Date.now() + 864e5);
  const token = "tok-d";

  // nothing kept yet: the app is told to connect, and an anonymous caller gets nothing
  assert.equal((await json(await req(api, api.ctx, "/api/drive/token", { method: "POST", token }))).error, "nodrive");
  assert.equal((await req(api, api.ctx, "/api/drive/token", { method: "POST" })).status, 401);

  const c = await json(await req(api, api.ctx, "/api/drive/connect?return=" + encodeURIComponent("https://printloop.pages.dev/"), { method: "POST", token }));
  const g = new URL(c.url);
  assert.match(g.searchParams.get("scope"), /^openid email https:\/\/www\.googleapis\.com\/auth\/drive\.file$/);
  assert.equal(g.searchParams.get("access_type"), "offline", "a refresh token, so no device asks again");
  assert.equal(g.searchParams.get("redirect_uri"), "https://api.test/api/auth/google/callback", "the sign-in callback: nothing new to register with Google");

  const real = globalThis.fetch; let grant = "ok", who = "aarav@student.sfit.ac.in";
  globalThis.fetch = async (u, o) => {
    if (!String(u).includes("oauth2.googleapis.com")) return real(u, o);
    const b = new URLSearchParams(String(o.body));
    if (b.get("grant_type") === "authorization_code") return Response.json({ access_token: "a0", refresh_token: "rt-1", expires_in: 3599, id_token: jwt({ ...CLAIMS, email: who }) });
    assert.equal(b.get("refresh_token"), "rt-1");
    return grant === "ok" ? Response.json({ access_token: "a1", expires_in: 3599 }) : Response.json({ error: "invalid_grant" }, { status: 400 });
  };
  try {
    // a classmate opening this student's connect link with their own Google account links nothing
    who = "riya@student.sfit.ac.in";
    const bad = await req(api, api.ctx, `/api/auth/google/callback?state=${g.searchParams.get("state")}&code=dc`);
    assert.equal(bad.headers.get("location"), "https://printloop.pages.dev/#drive=wrongaccount");
    assert.equal(api.db.prepare("SELECT rt FROM drive_grants WHERE uid='ud'").get(), undefined);
    who = "aarav@student.sfit.ac.in";
    const c2 = new URL((await json(await req(api, api.ctx, "/api/drive/connect?return=" + encodeURIComponent("https://printloop.pages.dev/"), { method: "POST", token }))).url);
    const cb = await req(api, api.ctx, `/api/auth/google/callback?state=${c2.searchParams.get("state")}&code=dc`);
    assert.equal(cb.headers.get("location"), "https://printloop.pages.dev/#drive=ok");
    // in D1, not KV: KV would still answer "missing" for a minute after the read above, and the app would ask again
    assert.equal(api.db.prepare("SELECT rt FROM drive_grants WHERE uid='ud'").get().rt, "rt-1");
    const t = await json(await req(api, api.ctx, "/api/drive/token", { method: "POST", token }));
    assert.equal(t.token, "a1"); assert.ok(t.exp > Date.now() + 3500e3);
    grant = "revoked";
    assert.equal((await json(await req(api, api.ctx, "/api/drive/token", { method: "POST", token }))).error, "nodrive");
    assert.equal(api.db.prepare("SELECT rt FROM drive_grants WHERE uid='ud'").get(), undefined, "a dead grant is forgotten, so the app asks to connect again");
    // a grant the first version saved in KV still works, and moves to D1
    grant = "ok"; api.kv.set("dt:ud", { v: "rt-1" });
    assert.equal((await json(await req(api, api.ctx, "/api/drive/token", { method: "POST", token }))).token, "a1");
    assert.equal(api.kv.get("dt:ud"), undefined);
    assert.equal(api.db.prepare("SELECT rt FROM drive_grants WHERE uid='ud'").get().rt, "rt-1");
  } finally { globalThis.fetch = real }
});
