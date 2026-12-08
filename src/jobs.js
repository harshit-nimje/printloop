// One way to create a print job.
//
// The class feed (POST /api/jobs) and a To-Do automation (src/todo.js) both come through here, so a second
// caller cannot skip a cap the first one enforces. Before this, an automation had no active-jobs cap, no
// hourly limit and no Rs 200 check, and could put forty prints in the feed in one minute.
import { cost as costOf, L } from "../pages/core.js";

const MAX_ACTIVE = 10, POSTS_PER_HOUR = 40;
const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, "0")).join("");

// returns { id, cost } or { error, status, why } — `why` is a short code the To-Do UI can translate
export async function createJob(env, me, o) {
  const pages = Math.max(1, o.pages | 0), copies = Math.max(1, o.copies | 0), colour = !!o.colour;

  // 1. a runner may front at most Rs CAP. A print above it can never be taken, so it must never be posted:
  //    the owner would wait with no explanation and the job would be swept three days after its due time.
  const cost = costOf({ owner: me.id, pages, copies, colour, wants: {} });
  if (cost > L.CAP) return { error: `That print costs Rs ${cost} and a runner can only front Rs ${L.CAP}. Fewer pages or copies.`, status: 400, why: "cap" };

  // 2. one person cannot flood the feed
  if (o.limit && await o.limit("up:" + me.id, POSTS_PER_HOUR, 3600000)) return { error: "Slow down a little.", status: 429, why: "rate" };

  // 3. ten active jobs each, counted the same way for both callers
  const n = (await env.DB.prepare("SELECT COUNT(*) n FROM jobs WHERE owner=? AND status IN ('open','taken','printed')").bind(me.id).first()).n;
  if (n >= MAX_ACTIVE) return { error: "Too many active jobs", status: 429, why: "active" };

  const id = o.id || hex(6);
  if (o.buf) await env.FILES.put("f:" + id, o.buf, { expirationTtl: o.ttl, metadata: { type: o.type } });
  await env.DB.prepare("INSERT INTO jobs(id,gid,owner,file,pages,due,colour,two,copies,note,status,hasfile,created,batch) VALUES(?,?,?,?,?,?,?,?,?,?,'open',?,?,?)")
    .bind(id, o.gid, me.id, o.name, pages, o.due, colour ? 1 : 0, o.two ? 1 : 0, copies, String(o.note || "").slice(0, 120), o.buf ? 1 : 0, o.now, o.batch || null).run();
  // ping() broadcasts to the group's sockets *and* sends the push; an automation used to do only the first
  if (o.ping) { const ev = { k: "new", id, owner: me.id, actor: me.id }; if (o.batch) ev.b = o.batch; await o.ping(o.gid, ev) }
  return { id, cost };
}

export const JOB_LIMITS = { MAX_ACTIVE, POSTS_PER_HOUR };
