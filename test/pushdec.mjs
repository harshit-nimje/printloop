// The receiving half of Web Push, written the way a browser does it, so the tests can open a real payload
// instead of trusting the sender's own code.
const enc = new TextEncoder(), dec = new TextDecoder();
export const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const unb64u = s => { const b = atob(String(s).replace(/-/g, "+").replace(/_/g, "/")); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u };
export const cat = (...a) => { const n = a.reduce((s, x) => s + x.length, 0), o = new Uint8Array(n); let i = 0; for (const x of a) { o.set(x, i); i += x.length } return o };

// a device: its own P-256 keypair and a 16-byte auth secret, exactly what pushManager.subscribe() produces
export async function device() {
  const kp = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  return { kp, p256dh: b64u(await crypto.subtle.exportKey("raw", kp.publicKey)), auth: b64u(crypto.getRandomValues(new Uint8Array(16))) };
}

// RFC 8291 on the receiving side: header, ECDH, two HKDF steps, AES-GCM, strip the 0x02 delimiter
export async function open(body, d) {
  const salt = body.subarray(0, 16), idlen = body[20], asPub = body.subarray(21, 21 + idlen), ct = body.subarray(21 + idlen);
  const rs = new DataView(body.buffer, body.byteOffset + 16, 4).getUint32(0);
  const asKey = await crypto.subtle.importKey("raw", asPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = await crypto.subtle.deriveBits({ name: "ECDH", public: asKey }, d.kp.privateKey, 256);
  const k1 = await crypto.subtle.importKey("raw", ecdh, "HKDF", false, ["deriveBits"]);
  const ikm = await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: unb64u(d.auth), info: cat(enc.encode("WebPush: info\0"), unb64u(d.p256dh), asPub) }, k1, 256);
  const k2 = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const cek = await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info: enc.encode("Content-Encoding: aes128gcm\0") }, k2, 128);
  const nonce = await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info: enc.encode("Content-Encoding: nonce\0") }, k2, 96);
  const aes = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, aes, ct));
  return { rs, idlen, plain, text: dec.decode(plain.subarray(0, plain.length - 1)), json: () => JSON.parse(dec.decode(plain.subarray(0, plain.length - 1))) };
}

export async function vapidKeys() {
  const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  return { env: { VAPID_PRIVATE: b64u(unb64u(jwk.d)), VAPID_PUBLIC: b64u(raw), VAPID_SUB: "mailto:test@example.com" }, kp, pub: b64u(raw) };
}
