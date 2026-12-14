// Hashing, random ids and base64url: the small pure helpers the worker, the routes and Web Push all need.
// `unb64u` used to exist twice under one name, returning text in worker.js and bytes in push.js; now each says which.
export const enc = new TextEncoder();
export const sha = async s => [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)))].map(b => b.toString(16).padStart(2, "0")).join("");
export const rnd = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, "0")).join("");
export const num = () => String(100000 + crypto.getRandomValues(new Uint32Array(1))[0] % 900000);
export const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64uRaw = s => { const b = atob(String(s).replace(/-/g, "+").replace(/_/g, "/")); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u };
export const unb64uBytes = unb64uRaw;
export const unb64uText = s => new TextDecoder().decode(unb64uRaw(s));
