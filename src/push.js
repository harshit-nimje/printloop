// Web Push (RFC 8030 + 8291 + 8188) on nothing but Web Crypto. No npm dependency, so the worker stays one
// bundled file with no build step, exactly like the rest of src/.
//
// The whole module is dormant until VAPID_PRIVATE and VAPID_PUBLIC are set as secrets: pushReady() is false,
// pushTo() returns before it touches the database, and every route keeps behaving as it does today.
import { enc, b64u, unb64uBytes as unb64u } from "./crypto.js";
const cat = (...a) => { const n = a.reduce((s, x) => s + x.length, 0), o = new Uint8Array(n); let i = 0; for (const x of a) { o.set(x, i); i += x.length } return o };

const TTL = 12 * 3600;          // the push service may hold a message for 12h; the job is stale long before that
// 6.10.0 — a caller may ask for a shorter life. A reminder is the case that needs it: a phone in Doze does not
// receive the push, the service holds it for the whole TTL, and it lands when the screen comes back — twenty
// minutes late and no longer news. A print event is still worth 12h; a reminder is not. `ttl` on the message
// overrides, in seconds, and the To-Do cron sets it to 15 minutes.
const RS = 4096;                // record size in the aes128gcm header
const MAX_PAYLOAD = 3000;       // a push service drops a body over 4 KB; the header is 86 bytes and the tag 16
const DROP_AFTER = 5;           // consecutive failures before an endpoint is considered dead

export const pushReady = env => !!(env && env.VAPID_PRIVATE && env.VAPID_PUBLIC);

/* ---- VAPID: prove to the push service that this worker is the sender (RFC 8292) ---- */
export async function vapidHeader(env, endpoint) {
  const pub = unb64u(env.VAPID_PUBLIC), d = unb64u(env.VAPID_PRIVATE);
  if (pub.length !== 65 || d.length !== 32) throw new Error("VAPID_PUBLIC must be a 65-byte point and VAPID_PRIVATE a 32-byte scalar, both base64url");
  const key = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", d: b64u(d), x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)), ext: true },
    { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const hdr = b64u(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = b64u(enc.encode(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + TTL,
    sub: env.VAPID_SUB || "mailto:printloop@student.sfit.ac.in",
  })));
  // Web Crypto's ECDSA output is already the raw r||s pair a JWS wants, not DER
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(hdr + "." + claims));
  return `vapid t=${hdr}.${claims}.${b64u(sig)}, k=${env.VAPID_PUBLIC}`;
}

/* ---- payload: one aes128gcm record, sealed to the device's public key (RFC 8291) ---- */
export async function seal(payload, p256dh, auth) {
  const ua = unb64u(p256dh), secret = unb64u(auth);
  if (ua.length !== 65) throw new Error("p256dh is not an uncompressed P-256 point");
  if (secret.length !== 16) throw new Error("auth secret is not 16 bytes");
  const as = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const uaKey = await crypto.subtle.importKey("raw", ua, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, as.privateKey, 256);
  const asPub = new Uint8Array(await crypto.subtle.exportKey("raw", as.publicKey));
  // the auth secret salts the ECDH result and both public keys are bound into the info string, so a message
  // sealed for one device cannot be replayed to another
  const k1 = await crypto.subtle.importKey("raw", ecdh, "HKDF", false, ["deriveBits"]);
  const ikm = await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: secret, info: cat(enc.encode("WebPush: info\0"), ua, asPub) }, k1, 256);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const k2 = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const cek = await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info: enc.encode("Content-Encoding: aes128gcm\0") }, k2, 128);
  const nonce = await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info: enc.encode("Content-Encoding: nonce\0") }, k2, 96);
  const aes = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  // 0x02 is the "last record" delimiter; no padding, because one small JSON body never fills a record
  const plain = cat(enc.encode(JSON.stringify(payload)), new Uint8Array([2]));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, plain));
  const rs = new Uint8Array(4); new DataView(rs.buffer).setUint32(0, RS);
  return cat(salt, rs, new Uint8Array([asPub.length]), asPub, ct);
}

/* ---- delivery ---- */
export async function pushTo(env, uids, msg) {
  const who = [...new Set(uids.filter(Boolean))];
  if (!pushReady(env) || !who.length) return 0;
  let subs = [];
  try {
    subs = (await env.DB.prepare(`SELECT endpoint,p256dh,auth,fails FROM push_sub WHERE uid IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(who)).all()).results || [];
  } catch { return 0 } // table not migrated yet: no notifications, nothing broken
  if (!subs.length) return 0;
  let safe = msg;
  try { if (JSON.stringify(msg).length > MAX_PAYLOAD) safe = { ...msg, body: String(msg.body || "").slice(0, 200) } } catch { return 0 }
  const out = await Promise.all(subs.map(async s => {
    const fail = async () => {
      await env.DB.prepare("UPDATE push_sub SET fails=COALESCE(fails,0)+1 WHERE endpoint=?").bind(s.endpoint).run();
      await env.DB.prepare("DELETE FROM push_sub WHERE endpoint=? AND fails>=?").bind(s.endpoint, DROP_AFTER).run();
    };
    let payload;
    // this device's keys cannot seal, and never will: count it like a refusal, or a reminder for this row rings
    // every minute for 12 h. (A bad VAPID key is the server's fault, not the device's, so it is not counted.)
    try { payload = await seal(safe, s.p256dh, s.auth) }
    catch (e) {
      console.error("push keys", e && e.message);
      await fail().catch(() => 0);
      return 0;
    }
    try {
      const auth = await vapidHeader(env, s.endpoint);
      const r = await fetch(s.endpoint, {
        method: "POST",
        headers: { authorization: auth, "content-encoding": "aes128gcm", "content-type": "application/octet-stream", ttl: String(Math.max(0, Math.min(TTL, msg.ttl == null ? TTL : msg.ttl | 0))), urgency: msg.urgent ? "high" : "normal" },
        body: payload,
      });
      if (r.ok) {
        if (s.fails) await env.DB.prepare("UPDATE push_sub SET fails=0 WHERE endpoint=?").bind(s.endpoint).run();
        // 6.11.1 — a send that worked used to log nothing at all, so `wrangler tail` could not tell "delivered" from
        // "never ran". The device is named by the last six characters of its endpoint, never in full.
        console.log("push sent", msg.k || "?", String(s.endpoint).slice(-6));
        return 1;
      }
      // 404/410 is the browser saying this device is gone (app uninstalled, site data cleared): forget it now
      if (r.status === 404 || r.status === 410) { await env.DB.prepare("DELETE FROM push_sub WHERE endpoint=?").bind(s.endpoint).run(); return 0 }
      console.error("push", r.status, s.endpoint.slice(0, 60), (await r.text().catch(() => "")).slice(0, 120));
      // 8.1.15 — a busy push service is not a dead device. A 429 or a 5xx used to count towards DROP_AFTER, so five
      // minutes of the push endpoint's own trouble deleted a working subscription and the student went silent
      // until they subscribed again by hand.
      if (r.status === 429 || r.status >= 500) return 0;
      await fail();
      return 0;
    } catch (e) { console.error("push", e && e.message); return 0 }
  }));
  return out.reduce((a, b) => a + b, 0);
}

/* ---- which events are worth waking a phone for ----
   Deliberately short. Everything the socket toasts is not worth a notification: a "+1 copies" ping at 1am
   gets the whole feature muted in a week. Only things a student must act on or would be upset to miss. */
const TITLES = {
  take: "Your print was accepted",
  printing: "Your print is being printed",
  printed: "Printed · collect it",
  cancel: "Back in the queue",
  expired: "Back in the queue",
  removed: "Print removed",
  paid: "Payment received",
  // the shop flow: a student who paid and walked away has to hear these two with the app closed
  "shop-printed": "Printed at the shop",
  "shop-dispute": "The shop didn't get your payment",
  "shop-ready": "Run printed · collect it",
  ditched: "Runner ditched",
};

export async function pushEvent(env, ev) {
  if (!pushReady(env) || !ev || !TITLES[ev.k]) return 0;
  try {
    const j = await env.DB.prepare("SELECT owner,wants,runner FROM jobs WHERE id=?").bind(ev.id).first().catch(() => null);
    let wants = {};
    try { wants = JSON.parse(j?.wants || "{}") } catch { }
    // payment news goes to the runner; every other event is news for the owner and whoever is riding along
    const ids = (ev.k === "paid" || ev.k === "shop-ready" ? [ev.runner || j?.runner] : [ev.owner || j?.owner, ...Object.keys(wants)])
      .filter(u => u && u !== ev.actor); // never wake the person who just did it
    if (!ids.length) return 0;
    // the actor is looked up too: "Riya accepted notes.pdf" beats "Someone accepted notes.pdf"
    const names = {}, look = [...new Set([...ids, ev.actor].filter(Boolean))];
    try {
      const rs = (await env.DB.prepare(`SELECT id,name,email FROM users WHERE id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(look)).all()).results || [];
      for (const u of rs) names[u.id] = u.name || String(u.email || "").split("@")[0] || "Someone";
    } catch { }
    const who = names[ev.actor] || "Someone", file = String(ev.file || "your file").slice(0, 80);
    const body = {
      take: `${who} accepted ${file}`,
      printing: `${who} is printing ${file}`,
      printed: `${file} is ready · collect it from ${who}`,
      cancel: `${file} is back in the queue`,
      expired: `${file} is back in the queue · ${who} ran out of time`,
      removed: `${file} was removed · not renewed for 3 days`,
      paid: `${who} paid Rs ${ev.amt ?? ""}${ev.mode === "cash" ? " in cash" : ""} · ${file}`,
      "shop-printed": `${file} is on the counter · collect it`,
      "shop-ready": "All your run's files are printed · collect them, then collect payment",
      ditched: `${who} ditched the run · ${file} is back in the queue`,
      "shop-dispute": `No payment arrived for ${file} · pay and send it again`,
    }[ev.k];
    return await pushTo(env, ids, { k: ev.k, id: ev.id, title: TITLES[ev.k], body: String(body).slice(0, 180), url: "./" });
  } catch (e) { console.error("pushEvent", e && e.message); return 0 }
}
