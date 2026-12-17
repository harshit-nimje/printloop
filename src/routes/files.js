import { aud } from "../visibility.js";
// Handing bytes to the shop PC: the runner adopts the code on that screen, and the 30-minute claim becomes a
// 60-minute loan from the moment the file is at the counter.
export async function fileRoutes(c) {
  let { env, req, p, now, J, limit, ping, me, gid, LEASE_SEND } = c;
  if (p === "/api/drops" && req.method === "POST") {
    if (await limit("drops:" + me.id, 30, 600000)) return J({ error: "Too many tries. Wait ten minutes." }, 429);
    const body = await req.json().catch(() => ({})), pair = body.pair ?? null, ids = (Array.isArray(body.ids) ? body.ids : []).slice(0, 25).map(String);
    // 7.35.0 — `files: true` is the Share page sending its own files to the shop PC: same room, same handshake, no
    // jobs behind it. Without the flag an empty list is still the runner-flow error it always was.
    const plain = body.files === true;
    if (!ids.length && !plain) return J({ error: "No jobs in your run" }, 400);
    const rs = ids.length ? (await env.DB.prepare(`SELECT id,owner,runner,file,batch,vis FROM jobs WHERE gid=? AND runner=? AND status='taken' AND id IN (${ids.map(() => "?").join(",")})`).bind(gid, me.id, ...ids).all()).results : [];
    if (!rs.length && !plain) return J({ error: "No jobs in your run" }, 400);
    // the phone only ever adopts the code the shop PC shows; it never makes one of its own
    if (pair == null) return J({ error: "Scan the QR on the shop PC first" }, 400);
    let code = null, exp = now + 300000;
    {
      // adopt the code the shop PC is showing. One statement: it is free (uid NULL) or already this runner's
      // (a second send to the same PC), and still alive. Anything else is somebody else's, or dead.
      exp = now + 600000;
      // 6.19.4 — and not across classes: `gid IS NULL` is a fresh PC code, `gid=?` is this runner's own earlier
      // send. A code already adopted by another class is somebody else's room, whatever the six digits say.
      if (!/^\d{6}$/.test(String(pair)) || !(await env.DB.prepare("UPDATE drops SET uid=?,gid=?,exp=? WHERE code=? AND (uid IS NULL OR uid=?) AND (gid IS NULL OR gid=?) AND exp>?").bind(me.id, gid, exp, String(pair), me.id, gid, now).run()).meta.changes)
        return J({ error: "That PC code expired or belongs to another runner. Look at the PC screen for the current code." }, 409);
      code = String(pair);
    }
    // the claim is a 30-minute loan, but the file is at the shop PC now: refresh it from this moment, or a
    // slow xerox queue sweeps the job back into the feed while it is already printed
    const lease = now + LEASE_SEND;
    for (const r of rs) {
      // the claim is a 30-minute loan and this loop is not atomic: if it lapsed and sweep() reopened the job,
      // stamping `sent` and a fresh lease on an open row leaves a countdown nobody owns
      const up = await env.DB.prepare("UPDATE jobs SET sent=1, lease=? WHERE id=? AND runner=? AND status='taken'").bind(lease, r.id, me.id).run();
      if (up.meta.changes) ping(gid, { k: "printing", id: r.id, owner: r.owner, file: r.file, actor: me.id, ...aud(r) });
    }
    return J({ code, exp });
  }
  return null;
}
