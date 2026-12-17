// Email: the free senders, tried in turn, and the one loop that walks them.
import { b64u, enc } from "./crypto.js";
/* ---- code email: try each free sender in turn, so one provider's daily cap (Brevo 300, Gmail ~500, Mailjet 200) isn't the app's.
   A sender without its secrets is skipped. ---- */
export const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const SENDERS = [
  ["brevo", env => env.BREVO_API_KEY, (env, to, subject, text) => fetch("https://api.brevo.com/v3/smtp/email", { method: "POST", headers: { "api-key": env.BREVO_API_KEY, "content-type": "application/json" }, body: JSON.stringify({ sender: { email: env.MAIL_FROM, name: "PrintLoop" }, to: [{ email: to }], subject, textContent: text }) })],
  // Gmail API as the account that granted the refresh token (gmail.send scope); the client defaults to the sign-in one
  ["gmail", env => env.GMAIL_REFRESH_TOKEN, async (env, to, subject, text) => {
    const t = await fetch(GOOGLE_TOKEN, { method: "POST", body: new URLSearchParams({ client_id: env.GMAIL_CLIENT_ID || env.GOOGLE_CLIENT_ID, client_secret: env.GMAIL_CLIENT_SECRET || env.GOOGLE_CLIENT_SECRET, refresh_token: env.GMAIL_REFRESH_TOKEN, grant_type: "refresh_token" }) });
    if (!t.ok) return t;
    const raw = b64u(enc.encode(`To: ${to}\r\nSubject: ${subject}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${text}`));
    return fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", { method: "POST", headers: { authorization: "Bearer " + (await t.json()).access_token, "content-type": "application/json" }, body: JSON.stringify({ raw }) });
  }],
  // Mailjet (~200/day free); MAIL_FROM must also be a verified sender there
  ["mailjet", env => env.MJ_KEY && env.MJ_SECRET, (env, to, subject, text) => fetch("https://api.mailjet.com/v3.1/send", { method: "POST", headers: { authorization: "Basic " + btoa(env.MJ_KEY + ":" + env.MJ_SECRET), "content-type": "application/json" }, body: JSON.stringify({ Messages: [{ From: { Email: env.MAIL_FROM, Name: "PrintLoop" }, To: [{ Email: to }], Subject: subject, TextPart: text }] }) })],
];
// one email, through the first sender that takes it; false when none did
export async function mail(env, to, subject, text) {
  for (const [name, ready, send] of SENDERS) {
    if (!ready(env)) continue;
    try { const r = await send(env, to, subject, text); if (r.ok) return true; console.error(name, r.status, await r.text().catch(() => "")) }
    catch (err) { console.error(name, err && err.message || err) }
  }
  return false;
}
export const sendCode = (env, to, code) => mail(env, to, code + " is your PrintLoop code",
  `Your PrintLoop code is ${code}. It expires in 10 minutes. If you didn't ask for it, ignore this email.`);
