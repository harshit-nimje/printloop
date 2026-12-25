import { b64u, enc, num, rnd, sha, unb64uText } from "../crypto.js";
// 8.1.10 — the limits this endpoint publishes are the ones the worker enforces, so they are read from core.js's `L`
// rather than typed out again here. They were three literals; a rate change in core.js, or a fork that raises
// maxCopies, left the page clamping at 50 against a server that had never heard of the new number.
import { L } from "../../pages/core.js";
// Everything that answers before anyone is signed in: config, avatars, health, the two sign-in doors, the shop
// PC's pair codes and the two device-to-device rooms. One file because "above the sign-in wall" is a decision,
// and the decision is only readable when the routes that make it sit together.
// DEV_OTP puts the login code in the API response, which is a login as anyone the moment it reaches production.
// It is honoured only on a loopback host (wrangler dev), or on the one host a test names in DEV_OTP_HOST, so the
// variable alone, set by mistake on the deployed worker, does nothing.
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const devCodeAllowed = (env, url) => env.DEV_OTP === "1" && (LOOPBACK.has(url.hostname) || (!!env.DEV_OTP_HOST && url.hostname === env.DEV_OTP_HOST));

// the claims inside Google's id_token, or null. It came straight from Google over TLS, so no signature check (OIDC 3.1.3.7)
const claimsOf = tj => { try { return JSON.parse(unb64uText(tj.id_token.split(".")[1])) } catch { return null } };

export async function publicRoutes(c) {
  let { env, req, url, p, ip, now, J, limit, recent, hub, tk, wsTk, me, BATCHES, BRANCHES, CAP, DIVS, DOMAIN, GOOGLE_AUTH, GOOGLE_ISS, GOOGLE_TOKEN, MAXFILE, RB, RB2, RC, RC2, SESSION, SHARE_JOINS, STUN, VER, YEARS, back, fileStore, grantDel, grantGet, grantPut, handoffPut, handoffTake, iceCache, meOut, pushReady, redirectUri, safeReturn, sendCode } = c;
  if (p === "/api/config") return J({ ver: VER, auth: env.GOOGLE_CLIENT_ID ? "google" : "otp", google: env.GOOGLE_DRIVE_CLIENT_ID || env.GOOGLE_CLIENT_ID || null, branches: BRANCHES, years: YEARS, divs: DIVS, batches: BATCHES, push: pushReady(env) ? env.VAPID_PUBLIC : null, turn: !!(env.TURN_KEY_ID && env.TURN_KEY_TOKEN), limits: { RB, RB2, RC, RC2, CAP, maxCopies: L.maxCopies, maxWants: L.maxWants, maxPages: L.maxPages, maxFile: MAXFILE } });
  // 6.3.3 — before the auth gate on purpose: an <img> cannot send a token
  if (p.startsWith("/api/pfp/") && req.method === "GET") {
    // an <img> cannot send the token, so this one is open: it is a 256px avatar, and the id is random
    const id = p.slice(9);
    const u = await env.DB.prepare("SELECT pfp FROM users WHERE id=?").bind(id).first().catch(() => null);
    const m = u && u.pfp && /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(u.pfp);
    if (!m) return new Response("", { status: 404 });
    const bin = Uint8Array.from(atob(m[2]), c => c.charCodeAt(0));
    return new Response(bin, { headers: { "Content-Type": "image/" + m[1], "Cache-Control": "public, max-age=604800" } });
  }
  // 6.13.0 — the page's own crashes. A phone has no console anyone reads, so pages/err.js beacons the message
  // here and it lands in Workers Logs under "client-error" (filter the log on that word). No session on purpose:
  // a page that died during sign-in still has to be able to say so. Nothing is stored — the row is the log line,
  // and the same 30-an-hour per-IP limiter /api/pair uses (src/limit.js: a refused call writes nothing) keeps a render loop from becoming a D1 bill.
  if (p === "/api/err" && req.method === "POST") {
    if (await limit("err:" + ip, 30, 3600000)) return J({ ok: true });
    const m = (await req.text()).slice(0, 600);
    if (m) console.error("client-error", m);
    return J({ ok: true });
  }
  if (p === "/api/health") {
    const out = { ok: true, ver: VER, time: now };
    try { await env.DB.prepare("SELECT 1 x").first(); out.d1 = true } catch { out.d1 = false; out.ok = false }
    try { await env.FILES.get("health"); out.kv = true } catch { out.kv = false; out.ok = false }
    out.files = fileStore(env);
    if (env.R2) { try { await env.R2.list({ limit: 1 }); out.r2 = true } catch { out.r2 = false; out.ok = false } }
    // TURN is the one dependency whose absence is silent: without it a transfer between two networks just
    // fails. Health says so out loud instead.
    out.turn = !!(env.TURN_KEY_ID && env.TURN_KEY_TOKEN);
    out.alert = !!env.WORKER_ALERT_TO;
    try { out.do = !!(await hub("health").fetch("https://h/ping", { method: "POST", body: "{}" })).ok } catch { out.do = false }
    return J(out, out.ok ? 200 : 503);
  }
  if (p === "/api/ice") {
    // STUN is free and is always returned, even past the limit. Only minting a TURN credential costs
    // money, so only that part is rate limited — and a limited request gets STUN back, never a 429.
    // (A 429 here used to reach the browser as an empty iceServers list, which silently killed STUN and
    // made every cross-network transfer fail with "add a TURN key".)
    const stun = STUN; // one list, in pages/core.js, so the page and the worker cannot disagree
    if (!(env.TURN_KEY_ID && env.TURN_KEY_TOKEN)) return J({ iceServers: stun, turn: false });
    // 6.9.0 — 300 an hour from one address is a bandwidth bill waiting to happen, and each credential lived
    // an hour. A transfer needs one or two; ten an hour is generous, and the credential now dies in ten
    // minutes. The shop PC has no account and cannot be asked to sign in, so this stays open — it is the
    // limit and the lifetime that bound the exposure.
    if (await limit("ice:" + ip, 10, 3600000)) return J({ iceServers: stun, turn: false, limited: true });
    let iceServers = stun;
    const cached = iceCache.get(env);
    if (cached && cached.until > now) iceServers = cached.iceServers;
    else try {
      const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, { method: "POST", headers: { authorization: "Bearer " + env.TURN_KEY_TOKEN, "content-type": "application/json" }, body: JSON.stringify({ ttl: 600 }) });
      if (r.ok) { iceServers = (await r.json()).iceServers || stun; iceCache.set(env, { iceServers, until: now + 240000 }) } // the cache must outlive nothing: 4 min against a 10 min credential
    } catch { }
    // a TURN answer that came back without its stun entries still gets them: the relay is the bonus, not the base
    // 7.36.2 — `Array.isArray` was asked on the line above and then not used: a reply whose `iceServers` was not a
    // list reached `.some()` and threw, so the route that promises "never fail" answered 500. Normalise once.
    const list = Array.isArray(iceServers) ? iceServers : [];
    const has = list.some(s => String(s.urls).includes("stun:"));
    const turn = list.some(s => /^turns?:/.test(String(s.urls)));
    return J({ iceServers: has ? list : [...stun, ...list], turn });
  }
  /* ---- sign in with the college Google account: no mail, no code to type ---- */
  if (p === "/api/auth/google/start") {
    if (!env.GOOGLE_CLIENT_ID) return J({ error: "Google sign-in isn't set up on this deployment." }, 503);
    // 6.8.0 — this route wrote one KV key per hit with no login and no limit, and KV free is about 1,000
    // writes a day: one loop from anywhere took the whole app's uploads and logins down until midnight.
    if (await limit("gs:" + ip, 30, 3600000)) return J({ error: "Too many tries" }, 429);
    const ret = safeReturn(req, env, url), state = rnd(16), verifier = rnd(32);
    const challenge = b64u(await crypto.subtle.digest("SHA-256", enc.encode(verifier)));
    await handoffPut(env, "gs:" + state, JSON.stringify({ ret, v: verifier }), 600);
    const q = new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID, redirect_uri: redirectUri(env, url),
      response_type: "code", scope: "openid email profile", state, code_challenge: challenge,
      code_challenge_method: "S256", prompt: "select_account", access_type: "online",
    });
    return new Response(null, { status: 302, headers: { location: GOOGLE_AUTH + "?" + q, "cache-control": "no-store" } });
  }
  if (p === "/api/auth/google/callback") {
    const state = url.searchParams.get("state") || "", raw = await handoffTake(env, "gs:" + state); // single use
    if (!raw) return back(env, "", "badstate");
    const { ret, v, drive } = JSON.parse(raw);
    if (url.searchParams.get("error")) return drive ? back(env, ret, "", "", "denied") : back(env, ret, "denied");
    const code = url.searchParams.get("code") || "";
    if (!code || !env.GOOGLE_CLIENT_SECRET) return drive ? back(env, ret, "", "", "failed") : back(env, ret, "nogoogle");
    const tr = await fetch(GOOGLE_TOKEN, {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: redirectUri(env, url), grant_type: "authorization_code", code_verifier: v }),
    });
    if (!tr.ok) { console.error("google token", tr.status, await tr.text().catch(() => "")); return drive ? back(env, ret, "", "", "failed") : back(env, ret, "token") }
    const tj = await tr.json().catch(() => ({}));
    // the Drive trip (started by /api/drive/connect for a signed-in student): keep the refresh token, so every
    // device of this account gets Drive access from /api/drive/token without Google asking again
    if (drive) {
      // only the student's own Google account may be linked: a connect link made by one session and opened by a
      // classmate would otherwise file the classmate's Drive under the wrong PrintLoop account
      const c = claimsOf(tj) || {};
      const owner = await env.DB.prepare("SELECT email FROM users WHERE id=?").bind(drive).first();
      if (!owner || !GOOGLE_ISS.includes(c.iss) || c.aud !== env.GOOGLE_CLIENT_ID || String(c.email || "").toLowerCase() !== String(owner.email || "").toLowerCase()) return back(env, ret, "", "", "wrongaccount");
      if (!tj.refresh_token) return back(env, ret, "", "", "failed");
      await grantPut(env, drive, tj.refresh_token);
      return back(env, ret, "", "", "ok");
    }
    const claims = claimsOf(tj);
    if (!claims) return back(env, ret, "token");
    // the id_token came straight from Google over TLS, so the claims are the trust anchor (OIDC Core 3.1.3.7)
    const email = String(claims.email || "").toLowerCase();
    if (!GOOGLE_ISS.includes(claims.iss) || claims.aud !== env.GOOGLE_CLIENT_ID) return back(env, ret, "token");
    if (!(claims.exp * 1000 > now)) return back(env, ret, "token");
    if (claims.email_verified !== true && claims.email_verified !== "true") return back(env, ret, "unverified");
    if (!DOMAIN.test(email)) return back(env, ret, "domain");
    if (env.REQUIRE_HD === "1" && claims.hd !== email.split("@")[1]) return back(env, ret, "domain");
    const sub = String(claims.sub || "");
    let u = sub ? await env.DB.prepare("SELECT * FROM users WHERE google_sub=?").bind(sub).first() : null;
    if (!u) {
      // link by email only if the row has no Google account yet; a recycled address must not inherit someone's account
      u = await env.DB.prepare("SELECT * FROM users WHERE email=? AND google_sub IS NULL").bind(email).first();
      if (u) await env.DB.prepare("UPDATE users SET google_sub=? WHERE id=?").bind(sub || null, u.id).run();
      else {
        // the address already belongs to a different Google account: say so instead of looping on "try again"
        if (await env.DB.prepare("SELECT id FROM users WHERE email=?").bind(email).first()) return back(env, ret, "emailtaken");
        await env.DB.prepare("INSERT OR IGNORE INTO users(id,email,google_sub,name,created) VALUES(?,?,?,?,?)").bind(rnd(8), email, sub || null, String(claims.name || "").slice(0, 40), now).run();
        u = await env.DB.prepare("SELECT * FROM users WHERE email=? AND google_sub IS ?").bind(email, sub || null).first();
      }
    }
    if (!u) return back(env, ret, "token");
    const lc = "lc_" + rnd(24);
    await handoffPut(env, "lc:" + lc, u.id, 120); // one-time handoff: never put a session token in a URL
    return back(env, ret, "", lc);
  }
  /* ---- Google Drive for To-Do files: one grant per account, kept here, so no device and no action asks again ---- */
  if (p === "/api/drive/connect" && req.method === "POST") {
    if (!me) return J({ error: "Sign in first" }, 401);
    if (await limit("dc:" + me.id, 20, 3600000)) return J({ error: "Too many tries" }, 429); // one KV key per hit
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return J({ error: "Google Drive isn't set up on this deployment." }, 503);
    const ret = safeReturn(req, env, url), state = rnd(16), verifier = rnd(32);
    const challenge = b64u(await crypto.subtle.digest("SHA-256", enc.encode(verifier)));
    await handoffPut(env, "gs:" + state, JSON.stringify({ ret, v: verifier, drive: me.id }), 600);
    const q = new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID, redirect_uri: redirectUri(env, url),
      response_type: "code", scope: "openid email https://www.googleapis.com/auth/drive.file", state, code_challenge: challenge,
      code_challenge_method: "S256", access_type: "offline", prompt: "consent", login_hint: me.email || "",
    });
    return J({ url: GOOGLE_AUTH + "?" + q });
  }
  if (p === "/api/drive/token" && req.method === "POST") {
    if (!me) return J({ error: "Sign in first" }, 401);
    const rt = await grantGet(env, me.id);
    if (!rt) return J({ error: "nodrive" }, 404);
    if (await limit("dt:" + me.id, 60, 3600000)) return J({ error: "Too many Drive requests. Try again in a bit." }, 429);
    const r = await fetch(GOOGLE_TOKEN, {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, refresh_token: rt, grant_type: "refresh_token" }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    // access removed in the Google account, or the grant went unused for months: forget it, the app asks once more
    if (j.error === "invalid_grant") { await grantDel(env, me.id); return J({ error: "nodrive" }, 404) }
    if (!r?.ok || !j.access_token) return J({ error: "Google Drive didn't answer. Try again." }, 502);
    return J({ token: j.access_token, exp: now + (j.expires_in || 3600) * 1000 });
  }
  if (p === "/api/auth/exchange" && req.method === "POST") {
    const code = String((await req.json().catch(() => ({}))).code || "");
    if (!/^lc_[0-9a-f]{48}$/.test(code)) return J({ error: "Sign-in expired. Try again." }, 400);
    const uid = await handoffTake(env, "lc:" + code);
    if (!uid) return J({ error: "Sign-in expired. Try again." }, 400);
    const u = await env.DB.prepare("SELECT * FROM users WHERE id=?").bind(uid).first();
    if (!u) return J({ error: "Sign-in expired. Try again." }, 400);
    const t = rnd(32);
    await env.DB.prepare("INSERT INTO sessions(hash,uid,exp) VALUES(?,?,?)").bind(await sha(t), u.id, now + SESSION).run();
    return J({ token: t, me: meOut(u), needsProfile: !u.name || !u.gid, needsBatch: !u.batch });
  }
  if (p === "/api/otp" && req.method === "POST") {
    const e = String((await req.json().catch(() => ({}))).email || "").trim().toLowerCase();
    if (!DOMAIN.test(e)) return J({ error: "Use your @student.sfit.ac.in email" }, 400);
    // a whole class arrives behind one campus NAT, so the tight limit is per address and the IP
    // budget only exists to stop a single machine walking through the domain
    if (await limit("otp:" + ip, 300, 3600000)) return J({ error: "Too many codes from this network. Try later." }, 429, { "retry-after": "600" });
    // three codes per address, counted before the lookup: counted after it, only a registered address was ever refused
    if (await limit("otpe:" + e, 3, 600000)) return J({ error: "Too many codes. Try again in 10 minutes." }, 429);
    // only addresses we already know get an email: made-up names on the college domain would
    // otherwise burn the senders' daily quota and the Gmail sender's reputation
    // a Google-linked account can use a code too: the code proves the inbox, and that is one account, two doors
    let known = await env.DB.prepare("SELECT 1 x FROM users WHERE email=?").bind(e).first();
    if (!known) try { known = await env.DB.prepare("SELECT 1 x FROM roster WHERE email=?").bind(e).first() } catch { } // database older than v2.4
    // 6.9.0 — a 403 here told a stranger which college addresses are registered. The answer is the same
    // either way now; an unknown address simply gets no email, which is also what protects the senders'
    // daily quota and the Gmail sender's reputation.
    if (!known) return J({ ok: true });
    // the cap and the insert are one statement: a burst of parallel requests cannot mint more than three codes,
    // and so cannot widen the guess budget (5 tries a code) either
    const code = num();
    const minted = await env.DB.prepare("INSERT INTO otps(email,hash,exp,created) SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM otps WHERE email=? AND created>?) < 3")
      .bind(e, await sha(code + ":" + e), now + 600000, now, e, now - 600000).run();
    if (!minted.meta.changes) return J({ error: "Too many codes. Try again in 10 minutes." }, 429);
    if (devCodeAllowed(env, url)) return J({ ok: true, dev_code: code });
    if (!await sendCode(env, e, code)) return J({ error: "Couldn't send the email. Try again." }, 502);
    return J({ ok: true });
  }
  if (p === "/api/verify" && req.method === "POST") {
    const b = await req.json().catch(() => ({})), e = String(b.email || "").trim().toLowerCase();
    // no per-email limit: anyone could lock a classmate out with wrong codes. Guessing is already capped:
    // 5 tries a code, 3 codes per 10 minutes
    if (await limit("vfip:" + ip, 600, 600000)) return J({ error: "Too many tries from this network. Wait a few minutes." }, 429);
    // 6.9.0 — 15 guesses per ten minutes per address, forever, is a slow brute force. Ten wrong codes in an
    // hour locks that address for an hour. It is per address and not per IP so one classmate cannot lock out
    // a whole class, and it costs an attacker a whole hour per ten guesses instead of ten minutes.
    if (await recent("vfe:" + e, 3600000) >= 10) return J({ error: "Too many wrong codes. Try again in an hour." }, 429);
    const o = await env.DB.prepare("SELECT rowid r,* FROM otps WHERE email=? AND exp>? ORDER BY created DESC LIMIT 1").bind(e, now).first();
    // every way an attempt can fail counts towards the lockout, not only the wrong-hash one: the per-code
    // 5-try cap used to stop the counter at five, so ten failures in an hour never arrived
    const no = async (msg) => { await limit("vfe:" + e, 10, 3600000); return J({ error: msg }, 400) };
    // 8.1.15 — with no live code there is nothing to guess, and charging the lockout here let ten anonymous
    // requests lock a classmate out of the email door for an hour without ever asking for a code.
    if (!o) return J({ error: "Code expired. Ask for a new one." }, 400);
    // the attempt is spent first, in one statement that also checks the cap. Reading `tries`, comparing, and
    // incrementing afterwards let a parallel burst make far more than five guesses against one code.
    if (!(await env.DB.prepare("UPDATE otps SET tries=tries+1 WHERE rowid=? AND tries<5").bind(o.r).run()).meta.changes) return no("Code expired. Ask for a new one.");
    if (o.hash !== await sha(String(b.code || "") + ":" + e)) return no("Wrong code");
    await env.DB.prepare("DELETE FROM otps WHERE email=?").bind(e).run();
    await env.DB.prepare("DELETE FROM rl WHERE k=?").bind("otpe:" + e).run();   // signed in: the next sign-in starts fresh
    await env.DB.prepare("INSERT OR IGNORE INTO users(id,email,created) VALUES(?,?,?)").bind(rnd(8), e, now).run();
    const u = await env.DB.prepare("SELECT * FROM users WHERE email=?").bind(e).first();
    const t = rnd(32);
    await env.DB.prepare("INSERT INTO sessions(hash,uid,exp) VALUES(?,?,?)").bind(await sha(t), u.id, now + SESSION).run();
    return J({ token: t, me: meOut(u), needsProfile: !u.name || !u.gid, needsBatch: !u.batch });
  }
  // short-lived ticket: keeps the 90-day session token out of WebSocket URLs and CF logs
  if (p === "/api/ws-ticket" && req.method === "POST") {
    if (!me) return J({ error: "Please sign in" }, 401);
    if (await limit("wt:" + me.id, 60, 600000)) return J({ error: "Too many connections. Try again." }, 429);
    const ticket = "wt_" + rnd(16), exp = now + 120000;
    await env.DB.prepare("INSERT INTO sessions(hash,uid,exp) VALUES(?,?,?)").bind(await sha("ws:" + ticket), me.id, exp).run(); // D1, not KV: KV free tier is 1,000 writes/day
    return J({ ticket, exp });
  }

  // Web Push: the browser's subscription is the only address that survives a closed tab. One row per
  // device, so a phone and a laptop each get their own copy. Dormant until the VAPID secrets are set.
  if (p === "/api/push/sub" && req.method === "POST") {
    if (!me) return J({ error: "Please sign in" }, 401);
    if (!pushReady(env)) return J({ error: "Notifications are not set up" }, 503);
    const b = await req.json().catch(() => ({})), k = b.keys || {}, endpoint = String(b.endpoint || "");
    // a push service is a public host name; an IP, localhost or a bare name would aim this server at its own network
    const host = /^https:\/\//.test(endpoint) && URL.canParse(endpoint) ? new URL(endpoint).hostname : "";
    if (!/^[\w-]+(\.[\w-]+)*\.[a-z][a-z0-9-]*$/.test(host) || /\.(local|localhost|internal)$/.test(host) || endpoint.length > 800 || !k.p256dh || !k.auth) return J({ error: "Bad subscription" }, 400);
    if (await limit("ps:" + me.id, 40, 3600000)) return J({ error: "Too many devices. Try again later." }, 429);
    // an un-migrated database must answer, not 500: the secrets are set but migrate-v3.7.sql has not run
    try { await env.DB.prepare("INSERT OR REPLACE INTO push_sub(uid,endpoint,p256dh,auth,created,fails) VALUES(?,?,?,?,?,0)").bind(me.id, endpoint, String(k.p256dh), String(k.auth), now).run() }
    catch (e) { console.error("push sub", e && e.message); return J({ error: "Notifications are not set up" }, 503) }
    // newest five devices per student: re-subscribing on the same browser replaces its row, so a stale one
    // only piles up when a device is lost without unsubscribing
    await env.DB.prepare("DELETE FROM push_sub WHERE uid=? AND endpoint NOT IN (SELECT endpoint FROM push_sub WHERE uid=? ORDER BY created DESC LIMIT 5)").bind(me.id, me.id).run();
    return J({ ok: true });
  }
  if (p === "/api/push/sub" && req.method === "DELETE") {
    if (!me) return J({ error: "Please sign in" }, 401);
    const b = await req.json().catch(() => ({}));
    await env.DB.prepare("DELETE FROM push_sub WHERE uid=? AND endpoint=?").bind(me.id, String(b.endpoint || "")).run();
    return J({ ok: true });
  }

  // The shop PC has no account, so both pair routes sit above the sign-in wall. POST reserves a code for the
  // PC to show; the runner's phone adopts it later through /api/drops {pair}. GET only says how many sockets
  // are in the room (PC included), so the PC can tell "no phone yet" from "phone joined, link not up".
  if (p === "/api/pair" && req.method === "POST") {
    if (await limit("pair:" + ip, 30, 3600000)) return J({ error: "Too many codes from this network. Try again later." }, 429, { "retry-after": "600" });
    // 6.19.4 — the expired-code cleanup lives in the hourly cron. Doing it here too made every unauthenticated
    // call scan a table with no index on exp, for rows the cron was already going to take.
    for (let i = 0; i < 8; i++) {
      const c = num(), exp = now + 600000;
      if ((await env.DB.prepare("INSERT OR IGNORE INTO drops(code,uid,gid,exp) VALUES(?,NULL,NULL,?)").bind(c, exp).run()).meta.changes) return J({ code: c, exp });
    }
    return J({ error: "Try again" }, 503);
  }
  if (p === "/api/pair" && req.method === "GET") {
    const code = url.searchParams.get("code") || "";
    const d = /^\d{6}$/.test(code) ? await env.DB.prepare("SELECT exp FROM drops WHERE code=? AND exp>?").bind(code, now).first() : null;
    // only a miss is counted. The shop PC polls this every four seconds while it is open; charging each
    // poll a D1 write is what put a whole day's write budget on one idle tab. A hit means a real pair.
    if (!d) {
      if (await limit("pairq:" + ip, 3000, 3600000)) return J({ error: "Too many requests." }, 429);
      return J({ peers: 0, exp: 0 }); // unknown and expired look the same: no way to probe which codes exist
    }
    let peers = 0; try { peers = +(await (await hub("d:" + code).fetch("https://h/count")).text()) || 0 } catch { }
    return J({ peers, exp: d.exp });
  }
  if (p === "/ws/d") {
    const code = url.searchParams.get("code") || "", role = url.searchParams.get("role");
    // read beside the code row, so a pairing still waits for one round trip (7.12.0), and checked before the answer:
    // checked only on a wrong guess, a spent budget still let the right guess in, which is no budget at all.
    // Wrong guesses count against the code that was typed, with a wider budget for the IP: a college shares one NAT.
    const [d, tried, triedIp] = await Promise.all([
      env.DB.prepare("SELECT * FROM drops WHERE code=? AND exp>?").bind(code, now).first(),
      recent("wsd:" + code, 300000), recent("wsdi:" + ip, 300000)]);
    if (tried >= 12 || triedIp >= 60) return J({ error: "Too many tries. Wait 5 minutes." }, 429);
    // exactly two roles, and both are checked here: the runner's phone (signed in, owns the drop) and
    // the shop PC (no account). The PC's code is on a public screen, so it is not a secret: only the
    // first PC socket gets in, and a PC that reconnects reserves a fresh code (shop.js roll()).
    const bad = !d || (role !== "phone" && role !== "pc") || (role === "phone" && (!me || me.id !== d.uid)) || (role === "pc" && d.used >= 1);
    if (bad) {
      await limit("wsd:" + code, 12, 300000); await limit("wsdi:" + ip, 60, 300000);
      return J({ error: d?.used >= 1 ? "Code already used" : "Invalid or expired code" }, 400);
    }
    if (role === "pc" && !(await env.DB.prepare("UPDATE drops SET used=1 WHERE code=? AND used<1").bind(code).run()).meta.changes) return J({ error: "Code already used" }, 400);
    return hub("d:" + code).fetch(new Request("https://h/ws?k=d", req));
  }
  if (p === "/ws/g") { if (!me?.gid) return J({ error: "Sign in" }, 401); return hub("g:" + me.gid).fetch(new Request("https://h/ws?k=g&b=" + (me.batch || 0) + "&u=" + encodeURIComponent(me.id), req)) }

  /* ---- Share: two devices, one code, bytes peer to peer ----
     Deliberately not the shop drops above. A different table, a different room ("s:" not "d:"), and no
     print semantics: the code introduces two devices and then gets out of the way. The receiver needs no
     account, because the code is shown by the sender to a person standing next to them. */
  if (p === "/api/share" && req.method === "POST") {
    if (!me) return J({ error: "Please sign in" }, 401);
    if (await limit("sh:" + me.id, 30, 3600000)) return J({ error: "Too many codes. Try again later." }, 429);
    // 7.25.0 — the hourly cron owns this cleanup, exactly as the /api/pair comment above says it owns the drop
    // codes'. Doing it here too was one unindexed scan of `shares` on every code, for rows the cron was already
    // going to take.
    for (let i = 0; i < 8; i++) {
      const c = num(), exp = now + 900000; // 15 minutes: a share is a handshake, not a mailbox
      try {
        if ((await env.DB.prepare("INSERT OR IGNORE INTO shares(code,uid,exp,used,created) VALUES(?,?,?,0,?)").bind(c, me.id, exp, now).run()).meta.changes) return J({ code: c, exp });
      } catch (e) { console.error("share", e && e.message); return J({ error: "Sharing is not set up on this deployment" }, 503) }
    }
    return J({ error: "Try again" }, 503);
  }
  if (p === "/api/share" && req.method === "GET") {
    const c0 = url.searchParams.get("code") || "";
    // a spent budget refuses the right guess too, or the budget only hides the misses
    if (await recent("shq:" + ip, 3600000) >= 120) return J({ error: "Too many tries. Wait a few minutes." }, 429);
    const d = /^\d{6}$/.test(c0) ? await env.DB.prepare("SELECT code FROM shares WHERE code=? AND exp>? AND used<?").bind(c0, now, SHARE_JOINS).first() : null;
    // a miss is a guess, and guessing is what the budget is for; a hit is somebody joining a room
    if (!d && await limit("shq:" + ip, 120, 3600000)) return J({ error: "Too many tries. Wait a few minutes." }, 429);
    // one bit back: live or not. No expiry, no peer count, no hint about which codes exist beyond that,
    // and an unknown code answers exactly like a spent one.
    return J({ ok: !!d });
  }
  if (p === "/ws/s") {
    const c1 = url.searchParams.get("code") || "", role = url.searchParams.get("role");
    if (await recent("wss:" + c1, 300000) >= 12 || await recent("wssi:" + ip, 300000) >= 60) return J({ error: "Too many tries. Wait 5 minutes." }, 429);
    const d = /^\d{6}$/.test(c1) ? await env.DB.prepare("SELECT * FROM shares WHERE code=? AND exp>?").bind(c1, now).first() : null;
    // the sender must be the account that asked for the code; the receiver is whoever gets there first
    const bad = !d || (role !== "s" && role !== "r") || (role === "s" && (!me || me.id !== d.uid)) || (role === "r" && d.used >= SHARE_JOINS);
    if (bad) { await limit("wss:" + c1, 12, 300000); await limit("wssi:" + ip, 60, 300000); return J({ error: d && d.used >= SHARE_JOINS ? "That code has been used up" : "Invalid or expired code" }, 400) }
    // a receiver who joins and then loses the link must be able to try again while the code lives; the
    // room itself still holds exactly two sockets, so only one receiver can be in it at a time
    if (role === "r" && !(await env.DB.prepare("UPDATE shares SET used=used+1 WHERE code=? AND used<?").bind(c1, SHARE_JOINS).run()).meta.changes) return J({ error: "That code has been used up" }, 400);
    return hub("s:" + c1).fetch(new Request("https://h/ws?k=d", req));
  }

  if (p === "/api/logout" && req.method === "POST") { if (tk && !wsTk) await env.DB.prepare("DELETE FROM sessions WHERE hash=?").bind(await sha(tk)).run(); return J({ ok: true }) }
  return null;
}
