// Where a print's bytes live.
//
// Until 6.15.0 that was KV, which is the wrong shape for files: a value is capped at 25 MB (a print is capped at
// 20, so it fits, but only just) and every write counts against a daily limit that a busy morning can spend — while
// a print is written twice (post, and renew) and read by every classmate who opens the preview.
//
// R2 is the right home: no value cap, a write is an operation rather than a quota, and bytes never sit in the
// key-value path at all. But R2 has to be switched on in the account first (it needs a payment method, even on the
// free tier), so this file is the seam: **if `env.R2` is bound, bytes go to R2; if it is not, they go to KV exactly
// as before.** One line in wrangler.toml moves the deployment over, and nothing else in the code has to know.
//
// Small things stay in KV on purpose — an OAuth state, a login handoff, a Drive token: they are a few hundred
// bytes with a short TTL, which is precisely what KV is good at, and they are already written that way.
export const fileStore = env => (env.R2 ? "r2" : "kv");

const key = id => "f:" + id;

export async function putFile(env, id, buf, ttl, type) {
  const t = String(type || "");
  if (env.R2) {
    // R2 has no TTL, so the expiry rides on the object and the hourly sweep reads it back. `until` is seconds,
    // which is what KV's expirationTtl is too — the two stores then expire a file at the same moment.
    const until = Math.floor(Date.now() / 1000) + Math.max(60, +ttl || 0);
    await env.R2.put(key(id), buf, { customMetadata: { type: t, until: String(until) } });
    return;
  }
  await env.FILES.put(key(id), buf, { expirationTtl: ttl, metadata: { type: t } });
}

// { value, type } — value is null when the file is gone, which every caller already had to handle
export async function getFile(env, id) {
  if (env.R2) {
    const o = await env.R2.get(key(id));
    if (!o) return { value: null, type: "" };
    return { value: await o.arrayBuffer(), type: (o.customMetadata && o.customMetadata.type) || "" };
  }
  const r = await env.FILES.getWithMetadata(key(id), "arrayBuffer");
  return { value: r.value || null, type: (r.metadata && r.metadata.type) || "" };
}

export async function delFile(env, id) {
  if (env.R2) { await env.R2.delete(key(id)); return }
  await env.FILES.delete(key(id));
}

// KV expires a file by itself; an R2 object has to be told. The hourly cron calls this: read the first page of
// objects, drop the ones whose `until` has passed, and stop — a page a run is 24 an hour, which is nothing next to
// the writes it is cleaning up after. A job deleted early (withdraw, paid) removes its own object in delFile, so
// this is only the tail: files whose job went at 35 days, or whose delete never ran.
export async function sweepFiles(env) {
  if (!env.R2) return 0;
  const now = Math.floor(Date.now() / 1000);
  let gone = 0, cursor;
  try {
    // 7.25.0 — one page an hour was all that was ever looked at: `cursor` was declared, passed as undefined and
    // never taken from the reply, so an expired object behind a hundred live ones waited for the live ones to
    // expire first. Walk every page instead; `truncated` is the only thing that says another page exists.
    do {
      const page = await env.R2.list({ prefix: "f:", limit: 100, cursor, include: ["customMetadata"] });
      for (const o of page.objects) {
        const until = +(o.customMetadata && o.customMetadata.until) || 0;
        if (!until || until < now) { await env.R2.delete(o.key); gone++ }
      }
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
  } catch (e) { console.error("sweepFiles", e && e.message) }
  return gone;
}
