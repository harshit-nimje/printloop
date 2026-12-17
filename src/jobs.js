// One way to create a print job.
//
// The class feed (POST /api/jobs) and a To-Do automation (src/todo.js) both come through here, so a second
// caller cannot skip a cap the first one enforces. Before this, an automation had no active-jobs cap, no
// hourly limit and no Rs 200 check, and could put forty prints in the feed in one minute.
import { cost as costOf, unit as unitOf, L } from "../pages/core.js";
import { putFile } from "./files.js";
import { ready } from "./schema.js";

export const MAX_ACTIVE = 10, POSTS_PER_HOUR = 40;

// The two caps that apply to anything a person puts in the feed — a print or a shop order. They live here, and
// are exported, because the header above has already been wrong about this once: the shop-order branch inserted
// straight into jobs and skipped both, so one student could put sixty orders in the feed and ring sixty phones.
export async function postingBlock(env, me, limit) {
  if (limit && await limit("up:" + me.id, POSTS_PER_HOUR, 3600000)) return { error: "Slow down a little.", status: 429, why: "rate" };
  const n = (await env.DB.prepare("SELECT COUNT(*) n FROM jobs WHERE owner=? AND status IN ('open','taken','printed')").bind(me.id).first()).n;
  if (n >= MAX_ACTIVE) return { error: "Too many active jobs", status: 429, why: "active" };
  return null;
}
const hex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, "0")).join("");

// returns { id, cost } or { error, status, why } — `why` is a short code the To-Do UI can translate
export async function createJob(env, me, o) {
  // the INSERT below names these, and the cron path (src/todo.js) never passes through /api/ — so the job owns them
  await ready(env, "pp"); await ready(env, "vis"); await ready(env, "size"); await ready(env, "unverified");
  const pages = Math.max(1, o.pages | 0), copies = Math.max(1, o.copies | 0), colour = !!o.colour, two = !!o.two, size = o.size === "A3" ? "A3" : null;

  // 1. a runner may front at most Rs CAP. A print above it can never be taken, so it must never be posted:
  //    the owner would wait with no explanation and the job would be swept three days after its due time.
  const cost = costOf({ owner: me.id, pages, copies, colour, two, size, wants: {} });
  // the price of one copy, frozen now: this is what the job bills at for the rest of its life
  const pp = unitOf({ pages, colour, two, size });
  if (cost > L.CAP) return { error: `That print costs Rs ${cost} and a runner can only front Rs ${L.CAP}. Fewer pages or copies.`, status: 400, why: "cap" };

  // 2. one person cannot flood the feed, and ten active jobs each — the same two caps a shop order takes
  const blocked = await postingBlock(env, me, o.limit);
  if (blocked) return blocked;

  const id = o.id || hex(6);
  if (o.buf) await putFile(env, id, o.buf, o.ttl, o.type);
  await env.DB.prepare("INSERT INTO jobs(id,gid,owner,file,pages,due,colour,two,copies,note,status,hasfile,created,batch,vis,pp,size,unverified) VALUES(?,?,?,?,?,?,?,?,?,?,'open',?,?,?,?,?,?,?)")
    .bind(id, o.gid, me.id, o.name, pages, o.due, colour ? 1 : 0, o.two ? 1 : 0, copies, String(o.note || "").slice(0, 120), o.buf ? 1 : 0, o.now, o.batch || null, o.vis || null, pp, size, o.unverified ? 1 : 0).run();
  // ping() broadcasts to the group's sockets *and* sends the push; an automation used to do only the first.
  // A private print rings nobody: its whole point is that the class is not disturbed by it.
  if (o.ping && o.vis !== "self") { const ev = { k: "new", id, owner: me.id, actor: me.id }; if (o.batch) ev.b = o.batch; await o.ping(o.gid, ev) }
  return { id, cost };
}

// A print can be corrected for ten minutes after it is posted, by its owner, and only while nobody has taken
// it: a runner standing at the xerox with a claim on a file that changes under them is worse than a typo. The
// caps are createJob's, because an edit is a new price — and this is where a second caller would skip them.
export const EDIT_WINDOW = 10 * 60000;

// returns { id, cost } or { error, status, why }
export async function editJob(env, me, o) {
  await ready(env, "pp"); await ready(env, "vis"); await ready(env, "size"); await ready(env, "unverified");
  const j = await env.DB.prepare("SELECT * FROM jobs WHERE id=? AND gid=?").bind(o.id, o.gid).first();
  if (!j) return { error: "Not found", status: 404 };
  if (j.owner !== me.id) return { error: "Only the owner can edit a print", status: 403, why: "owner" };
  if (j.status !== "open") return { error: "Someone already took this print. Ask them to release it first.", status: 409, why: "taken" };
  if (o.now - (j.created || 0) > EDIT_WINDOW) return { error: "A print can only be edited in the first 10 minutes.", status: 409, why: "window" };
  // 6.8.0 — a classmate who joined this print agreed to a price. Editing the pages afterwards repriced their +1
  // with no say in it: a one-page print at Rs 5 became a twenty-page print at Rs 50, still carrying their name.
  // An edit with riders is a new print, so it is withdrawn and posted again.
  let riders = {};
  try { riders = JSON.parse(j.wants || "{}") || {} } catch (_) { }
  if (Object.keys(riders).length) return { error: "Others joined this print. Withdraw it and post again.", status: 409, why: "joined" };

  // 6.19.3 — merge, do not default. A partial edit (a retry, an older cached module, a script) used to turn a
  // five-copy colour two-side print into one copy black-and-white one-side, because every missing field fell to 0.
  const pages = Math.min(500, Math.max(1, o.pages ?? j.pages)), copies = Math.min(50, Math.max(1, o.copies ?? j.copies));
  const colour = o.colour == null ? !!j.colour : !!o.colour, two = o.two == null ? !!j.two : !!o.two;
  const size = o.size == null ? (j.size === "A3" ? "A3" : null) : (o.size === "A3" ? "A3" : null);
  // what a runner would have to front for it now; there is nobody riding along, so it is the owner's own copies
  const cost = costOf({ owner: j.owner, pages, copies, colour, two, size, wants: riders });
  // an edit is a new print at today's prices, so the frozen price moves with it
  const pp = unitOf({ pages, colour, two, size });
  if (cost > L.CAP) return { error: `That print costs Rs ${cost} and a runner can only front Rs ${L.CAP}. Fewer pages or copies.`, status: 400, why: "cap" };

  // 7.27.0 — the riders check above is a read; the write carries it. A classmate who tapped +1 between the two used
  // to be repriced anyway, which is the exact thing the check exists to stop. And the bytes go in only once the row
  // is ours: a new file written first landed under a runner who took the print in that same gap.
  const ok = await env.DB.prepare("UPDATE jobs SET file=?,pages=?,colour=?,two=?,copies=?,note=?,due=?,hasfile=?,edited=?,pp=?,size=?,unverified=? WHERE id=? AND status='open' AND COALESCE(wants,'{}')=?")
    .bind(o.name || j.file, pages, colour ? 1 : 0, two ? 1 : 0, copies, o.note == null ? j.note : String(o.note).slice(0, 120), o.due ?? j.due, o.buf ? 1 : j.hasfile, o.now, pp, size, o.unverified == null ? (j.unverified ? 1 : 0) : (o.unverified ? 1 : 0), j.id, j.wants || "{}").run();
  if (!ok.meta.changes) return { error: "That print changed while you were editing. Refresh and try again.", status: 409, why: "changed" };
  // a new file replaces the old one in place: same key, so every reader (preview, the shop PC) gets the new bytes
  if (o.buf) await putFile(env, j.id, o.buf, o.ttl, o.type);
  // a private print rings nobody, on an edit exactly as on a post: that is the whole promise of vis=self
  if (o.ping && j.vis !== "self") await o.ping(o.gid, { k: "edit", id: j.id, owner: j.owner, actor: me.id, file: o.name || j.file, b: j.batch || null });
  return { id: j.id, cost };
}
