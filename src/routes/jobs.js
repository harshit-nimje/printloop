import { tellDesk } from "./desk.js";
import { rnd } from "../crypto.js";
import { countPages } from "../pdf.js";
// 8.1.10 — the cart line and the page count are capped by the same numbers /api/config ships and pages/store.js
// clamps to, so they come from core.js's `L` and not from a literal that can drift away from it.
import { L } from "../../pages/core.js";
import { PARTY, SEES, aud, seesParams } from "../visibility.js";
// A print's whole life: posted, edited, claimed, renewed, released, printed, paid, and the batch and run routes
// that do those in bulk. The cap and the claim are decided in one place — `actOn`, above.
export async function jobRoutes(c) {
  let { env, req, p, now, J, cors, limit, ping, me, gid, CAP, EDIT_WINDOW, ITEMS, MAXFILE, actOn, attachRun, batchOf, createJob, delFile, editJob, getFile, looks, pj, postingBlock, preload, putFile, ready, ttl } = c;
  let m;
  // a file from a form, checked the same way for a post and an edit: { buf, type, name } or { error, status }
  const readUpload = async (file, meta) => {
    if (file.size > MAXFILE) return { error: "Pick a file under 20 MB", status: 400 };
    if (!file.size) return { error: "That file is empty", status: 400 };
    const buf = await file.arrayBuffer(), name = String(meta.file || file.name).slice(0, 120), type = looks(buf, name);
    if (!type) return { error: "That file type isn't supported. Use a PDF, Office file, text file or image.", status: 415 };
    return { buf, type, name };
  };
  if (p === "/api/jobs" && req.method === "POST") {
    // 6.8.0 — formData() reads the whole body into memory first, so the size check below only ever saw a file
    // the Worker had already loaded. A 100 MB post was a 1102 before it was a 400.
    if (+(req.headers.get("content-length") || 0) > MAXFILE + 65536) return J({ error: "Pick a file under 20 MB" }, 413);
    const f = await req.formData().catch(() => null);
    if (!f) return J({ error: "Bad request" }, 400);
    const file = f.get("file");
    const meta = (() => { try { return JSON.parse(f.get("meta") || "{}") || {} } catch { return null } })();
    if (!meta || typeof meta !== "object") return J({ error: "Bad request" }, 400);
    const id = rnd(6), due = now + Math.min(72, Math.max(0.5, +meta.dueH || 4)) * 36e5;
    // for the whole class (no batch) or for your own batch only
    const batch = meta.batch == null || meta.batch === "" ? null : batchOf(meta.batch);
    if (meta.batch != null && meta.batch !== "" && (!batch || batch !== me.batch)) return J({ error: me.batch ? "You can post to your own batch or the whole class" : "Pick your batch in your profile first" }, 400);
    // a shop order: no file to print, and one price for the whole cart, worked out here from the same
    // list the page renders — the browser never sends an amount
    if (meta.kind === "order") {
      const picked = (Array.isArray(meta.items) ? meta.items : []).slice(0, 20)
        .map(i => ({ it: ITEMS.find(x => x.id === String(i?.id)), qty: Math.min(L.maxCopies, Math.max(0, i?.qty | 0)) }))
        .filter(i => i.it && i.qty > 0);
      if (!picked.length) return J({ error: "Your cart is empty" }, 400);
      const amt = picked.reduce((s, i) => s + i.it.price * i.qty, 0);
      if (amt > CAP) return J({ error: `A single order stays under Rs ${CAP}` }, 400);
      const note = picked.map(i => `${i.qty}\u00d7 ${i.it.name}`).join(", ").slice(0, 120);
      // 6.8.0 — an order is a post: it lands in the same feed and rings the same phones, so it takes the same
      // hourly and active-job caps. It used to go straight into jobs and skip both.
      const blocked = await postingBlock(env, me, limit);
      if (blocked) return J({ error: blocked.error }, blocked.status);
      await env.DB.prepare("INSERT INTO jobs(id,gid,owner,file,pages,due,colour,two,copies,note,status,amt,hasfile,created,batch) VALUES(?,?,?,'Shop order',1,?,0,0,1,?,'open',?,0,?,?)").bind(id, gid, me.id, due, note, amt, now, batch).run();
      await attachRun(env, gid, id, meta, now, batch);
      ping(gid, { k: "new", id, owner: me.id, actor: me.id, b: batch });
      return J({ id, amt });
    }
    if (!file || typeof file === "string") return J({ error: "Pick a file" }, 400);
    const up = await readUpload(file, meta);
    if (up.error) return J({ error: up.error }, up.status);
    const { buf, name, type } = up;
    // never price below what the file holds (src/pdf.js says which files the server can count)
    const real = countPages(buf, type), counted = real != null;
    const pages = Math.min(L.maxPages, Math.max(1, meta.pages | 0, real || 0)), copies = Math.min(L.maxCopies, Math.max(1, meta.copies | 0));
    // every cap a print has — the Rs 200 one, the hourly one, ten active — lives in createJob, so the
    // To-Do automations get exactly the same rules instead of none
    // only me: the print is real, it is priced, and nobody else ever sees it — not the feed, not a
    // preview, not a notification. It also cannot ride a shared run: a runner who cannot see it cannot
    // carry it, so a private print is carried by its own owner or not at all.
    const vis = meta.vis === "self" ? "self" : null;
    if (vis) await ready(env, "vis");
    const size = meta.size === "A3" ? "A3" : null;
    if (size) await ready(env, "size");
    const made = await createJob(env, me, {
      id, gid, name, pages, copies, colour: !!meta.colour, two: !!meta.two, size, due, vis,
      note: String(meta.note || ""), batch: vis ? null : batch, type, buf, ttl: ttl(due, now), now, limit, ping,
      unverified: !counted,   // the page count is the poster's, and the cap is priced on it
    });
    if (made.error) return J({ error: made.error }, made.status);
    if (!vis) await attachRun(env, gid, id, meta, now, batch);
    // 7.7.0 — the reply carries the row. The client used to wait for the next /api/state to learn that its own post
    // had landed, which is five minutes and a whole class of "did it work" bugs; the row is one read, on a post.
    const row = await env.DB.prepare("SELECT * FROM jobs WHERE id=?").bind(id).first();
    return J({ id, job: row ? pj(row, me.id) : null });   // pj takes the viewer's id, never the user object
  }
  // edit a print: metadata, or a new file, inside the first ten minutes and only while nobody has it
  const ed = p.match(/^\/api\/jobs\/(\w+)$/);
  if (ed && req.method === "PATCH") {
    if (await limit("ed:" + me.id, 20, 3600000)) return J({ error: "Slow down a little." }, 429);
    if (+(req.headers.get("content-length") || 0) > MAXFILE + 65536) return J({ error: "Pick a file under 20 MB" }, 413);
    // 6.8.0 — the ownership check lived inside editJob, which runs after the old file has been read out of KV
    // and parsed for a page count. Any student could make the Worker do that for any job id they liked; the
    // same three answers, given before the work instead of after it.
    const own = await env.DB.prepare("SELECT owner,status,created,due,COALESCE(shop,'') shop FROM jobs WHERE id=? AND gid=?").bind(ed[1], gid).first();
    if (!own) return J({ error: "Not found" }, 404);
    if (own.owner !== me.id) return J({ error: "Only the owner can edit a print" }, 403);
    if (own.shop) return J({ error: "That print is at the shop. Its price was fixed when you paid." }, 409);
    if (own.status !== "open") return J({ error: "Someone already took this print. Ask them to release it first." }, 409);
    if (now - (own.created || 0) > EDIT_WINDOW) return J({ error: "A print can only be edited in the first 10 minutes." }, 409);
    const multipart = /multipart\/form-data/i.test(req.headers.get("content-type") || "");
    const f = multipart ? await req.formData().catch(() => null) : null;
    if (multipart && !f) return J({ error: "Bad request" }, 400);
    const meta = f ? (() => { try { return JSON.parse(f.get("meta") || "{}") || {} } catch { return null } })() : await req.json().catch(() => ({}));
    if (!meta || typeof meta !== "object") return J({ error: "Bad request" }, 400);
    const file = f ? f.get("file") : null;
    let buf = null, type = null, name = String(meta.file || "").slice(0, 120);
    if (file && typeof file !== "string") {
      const up = await readUpload(file, meta);
      if (up.error) return J({ error: up.error }, up.status);
      ({ buf, type, name } = up);
    }
    // the same floor the post route has: an edit must not price a PDF below the pages it holds, the new file's
    // or, when only the numbers change, the one already stored. 8.1.6 — a new file with no `pages` in the body is
    // still floored: it used to keep the old count (and be marked verified), so 40 pages went out at a 1-page price.
    const src = buf ? { value: buf, type } : await getFile(env, ed[1]);
    const real = countPages(src.value, src.type), counted = real != null;
    // 6.19.3 — only a deadline the body actually names moves. A full form sends `dueH` every time, and rebasing
    // it on `now` pushed a one-hour print out to a full hour from the edit, nine minutes at a time.
    const due = meta.dueH == null ? null : now + Math.min(72, Math.max(0.5, +meta.dueH || 4)) * 36e5;
    // both rules at once: the size column must exist for an A3 edit, and an edit may not price a PDF below
    // the pages it actually holds (a 40-page file edited down to 1 used to undercharge the runner)
    await ready(env, "edited"); await ready(env, "size");
    const r = await editJob(env, me, { id: ed[1], gid, pages: meta.pages == null && !(buf && real) ? null : Math.max(1, meta.pages | 0, real || 0), copies: meta.copies, colour: meta.colour, two: meta.two, size: meta.size === "A3" ? "A3" : null, note: meta.note, name, due, buf, type, ttl: ttl(due ?? own.due, now), now, ping,
      // 7.27.0 — a new file is judged afresh; no new file keeps the row's flag unless the stored one was just counted.
      // Every edit used to write 0 here, so fixing a typo in the note cleared "count not verified" off a .docx.
      unverified: buf ? !counted : (counted ? false : null) });
    if (r.error) return J({ error: r.error }, r.status);
    // a later deadline keeps the stored file as long as the print: its clock was set from the old one
    if (!buf && src.value && due > own.due) await putFile(env, ed[1], src.value, ttl(due, now), src.type);
    return J({ id: r.id, cost: r.cost });
  }
  if ((m = p.match(/^\/api\/jobs\/(\w+)\/file$/)) && req.method === "GET") {   // 8.1.16 — any method used to be answered with the bytes
    // 8.1.15 — this route pulls up to 20 MB into memory per call and had no limit at all; the desk's twin got one
    // in 7.15.2. 240 a minute is four sixty-file batches.
    if (await limit("jf:" + me.id, 240, 60000)) return J({ error: "Too many file reads. Wait a minute." }, 429);
    // 8.1.15 — two rows were served to people who must not have them: a printed print whose bytes are only its
    // parties' business (PARTY is what /api/state filters by), and a settled one whose hasfile=0 said the file was
    // gone while the object was still in the store.
    const j = await env.DB.prepare(`SELECT j.* FROM jobs j WHERE j.id=? AND j.gid=? AND ${PARTY} AND ${SEES}`)
      .bind(m[1], gid, me.id, me.id, me.id, ...seesParams(me)).first();
    if (!j || !j.hasfile) return J({ error: "Not found" }, 404);
    const f = await getFile(env, j.id), value = f.value;
    if (!value) return J({ error: "File expired" }, 404);
    return new Response(value, { headers: { "content-type": f.type || "application/octet-stream", "content-length": String(value.byteLength), "content-disposition": "inline", "x-content-type-options": "nosniff", "cache-control": "private, max-age=120", ...cors } });
  }
  // renew a stale print: due again in 24 h, and the file saved again so it lives until the new delete time
  if ((m = p.match(/^\/api\/jobs\/(\w+)\/renew$/)) && req.method === "POST") {
    if (await limit("rn:" + me.id, 20, 3600000)) return J({ error: "Slow down a little." }, 429); // each renew is a KV write
    const j = await env.DB.prepare("SELECT id,owner,file,hasfile,batch,vis,COALESCE(shop,'') shop FROM jobs WHERE id=? AND gid=? AND owner=? AND status='open'").bind(m[1], gid, me.id).first();
    if (!j) return J({ error: "Only your own open prints can be renewed" }, 409);
    // 7.6.1 — a paid order is not renewable either. It buys nothing the counter reads, and every renew is a KV write:
    // the one thing a student could do with this route on a shop order is spend the deployment's write allowance.
    if (j.shop) return J({ error: "That print is at the shop. Nothing to renew." }, 409);
    const f = j.hasfile ? await getFile(env, j.id) : null;
    if (f && !f.value) return J({ error: "The file has already expired. Post it again." }, 410); // posted before files lived this long
    const due = now + 24 * 36e5;
    if (f) await putFile(env, j.id, f.value, ttl(due, now), f.type);
    // `created` is reset on purpose: it is the feed's recency clock (LIVE = created > now-7d), so a renewed
    // print has to count as alive again. It is also the edit window's clock, so a renew does buy ten more
    // minutes of editing — bounded by the rule in editJob that refuses an edit once anyone has joined, so it
    // can only ever be reopened against your own print, with nobody to reprice.
    await env.DB.prepare("UPDATE jobs SET created=?,due=? WHERE id=? AND status='open'").bind(now, due, j.id).run();
    ping(gid, { k: "renew", id: j.id, file: j.file, owner: me.id, actor: me.id, ...aud(j) });
    return J({ ok: true, due, created: now });
  }
  if ((m = p.match(/^\/api\/jobs\/(\w+)$/)) && req.method === "DELETE") {
    const was = await env.DB.prepare("SELECT owner,batch,vis,COALESCE(shop,'') shop FROM jobs WHERE id=? AND gid=?").bind(m[1], gid).first();
    const r = await env.DB.prepare("DELETE FROM jobs WHERE id=? AND gid=? AND owner=? AND status='open' AND COALESCE(shop,'') IN ('','q')").bind(m[1], gid, me.id).run();
    if (!r.meta.changes) return J({ error: was && was.shop ? "That print is paid and at the shop. Ask the counter." : "Can't withdraw now" }, 409);
    await delFile(env, m[1]); ping(gid, { k: "gone", id: m[1], actor: me.id, ...aud(was || {}) }); return J({ ok: true });
  }
  // one call for a whole run: taking 6 jobs or finishing them is a single round trip, not six
  // the app reports the classmates' prints that were on screen; only prints this student can see are recorded
  if (p === "/api/seen" && req.method === "POST") {
    // 7.36.3 — a body that is not a list is a bad request, not a server error. `("abc").slice(0,100).map` threw out of
    // the route, and the caller got a 500 for typing the wrong shape: src/routes/files.js has always guarded this field.
    const seenBody = await req.json().catch(() => ({}));
    const ids = [...new Set((Array.isArray(seenBody.ids) ? seenBody.ids : []).slice(0, 100).map(String))].filter(x => /^\w+$/.test(x));
    if (!ids.length || await limit("seen:" + me.id, 300, 3600000)) return J({ ok: true }); // a lost "seen" is harmless
    await ready(env, "seen"); await ready(env, "vis");
    await env.DB.prepare(`INSERT OR IGNORE INTO seen(jid,uid,ts) SELECT j.id,?,? FROM jobs j WHERE j.id IN (SELECT value FROM json_each(?)) AND j.gid=? AND j.owner!=? AND ${SEES}`)
      .bind(me.id, now, JSON.stringify(ids), gid, me.id, ...seesParams(me)).run();
    return J({ ok: true });
  }
  // only the print's owner gets the list: who saw it and when, and who it reaches that has not yet
  if ((m = p.match(/^\/api\/jobs\/(\w+)\/seen$/)) && req.method === "GET") {
    const j = await env.DB.prepare("SELECT owner,batch FROM jobs WHERE id=? AND gid=?").bind(m[1], gid).first();
    if (!j || j.owner !== me.id) return J({ error: "Not found" }, 404);
    await ready(env, "seen");
    const seen = (await env.DB.prepare("SELECT s.uid,s.ts,u.name FROM seen s JOIN users u ON u.id=s.uid WHERE s.jid=? ORDER BY s.ts DESC").bind(m[1]).all()).results;
    const not = (await env.DB.prepare("SELECT id uid,name FROM users WHERE gid=? AND id!=? AND (? IS NULL OR batch=?) AND id NOT IN (SELECT uid FROM seen WHERE jid=?) ORDER BY name").bind(gid, me.id, j.batch, j.batch, m[1]).all()).results;
    return J({ seen, not });
  }
  if (p === "/api/jobs/batch" && req.method === "POST") {
    // 8.1.15 — every accepted act is a D1 write plus a socket event to the whole class, and this route is up to 25
    // of them: the same per-user budget as the single-act route below.
    if (await limit("bat:" + me.id, 60, 60000)) return J({ error: "Slow down a little." }, 429);
    // 7.36.3 — same guard as /api/seen and src/routes/files.js: a non-array `ids` is nothing selected, never a 500
    const b = await req.json().catch(() => ({})), act = String(b.act || ""), ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).slice(0, 25).map(String))];
    if (!["take", "release", "printed"].includes(act)) return J({ error: "Unknown action" }, 400);
    if (!ids.length) return J({ error: "Nothing selected" }, 400);
    const done = [], failed = [], rows = await preload(env, gid, ids);
    for (const id of ids) {
      const r = await actOn(env, gid, me, id, act, {}, rows.get(id));
      if (r.error) failed.push({ id, error: r.error });
      else { done.push(id); if (r.ev) ping(gid, r.ev); if (r.ev?.k === "ditched") tellDesk(c) }
    }
    return J({ done, failed });
  }
  // a run is an announcement, not a new job state: joining only tags the print, and Start is the
  // same `take` the batch route already runs — same Rs 200 cap, same lease clock, no new state machine
  if (p === "/api/runs" && req.method === "POST") {
    if (await limit("run:" + me.id, 8, 3600000)) return J({ error: "Slow down a little." }, 429);
    const b = await req.json().catch(() => ({}));
    const starts = Math.round(+b.starts || 0), note = String(b.note || "").slice(0, 80);
    // 7.21.0 — a day, not half of one: "tomorrow before the lab" is the most common run anyone announces
    if (!(starts > now + 3e5 && starts < now + 24 * 36e5)) return J({ error: "Pick a time between 5 minutes and 24 hours from now" }, 400);
    await env.DB.prepare("UPDATE runs SET status='done' WHERE runner=? AND gid=? AND status='open'").bind(me.id, gid).run();
    const rid = rnd(6);
    await env.DB.prepare("INSERT INTO runs(id,gid,runner,starts,note,status,created) VALUES(?,?,?,?,?,'open',?)").bind(rid, gid, me.id, starts, note, now).run();
    ping(gid, { k: "runnew", id: rid, runner: me.id, actor: me.id });
    return J({ id: rid, starts });
  }
  if ((m = p.match(/^\/api\/runs\/(\w+)\/(start|cancel)$/)) && req.method === "POST") {
    const r = await env.DB.prepare("SELECT * FROM runs WHERE id=? AND gid=?").bind(m[1], gid).first();
    if (!r) return J({ error: "That run is gone" }, 404);
    if (r.runner !== me.id) return J({ error: "Only the runner can do that" }, 403);
    if (r.status !== "open") return J({ error: "That run is already done" }, 409);
    if (m[2] === "cancel") {
      await env.DB.prepare("UPDATE runs SET status='done' WHERE id=?").bind(r.id).run();
      await env.DB.prepare("UPDATE jobs SET run_id=NULL WHERE run_id=? AND status='open'").bind(r.id).run();
      ping(gid, { k: "runcancel", id: r.id, runner: me.id, actor: me.id });
      return J({ ok: true });
    }
    const ids = (await env.DB.prepare("SELECT id FROM jobs WHERE run_id=? AND gid=? AND status='open'").bind(r.id, gid).all()).results.map(x => x.id);
    const done = [], failed = [], rows = await preload(env, gid, ids);
    for (const id of ids) {
      const x = await actOn(env, gid, me, id, "take", {}, rows.get(id));
      if (x.error) failed.push({ id, error: x.error }); else { done.push(id); if (x.ev) ping(gid, x.ev) }
    }
    await env.DB.prepare("UPDATE runs SET status='done' WHERE id=?").bind(r.id).run();
    ping(gid, { k: "runstart", id: r.id, runner: me.id, actor: me.id });
    return J({ done, failed });
  }
  // GET /api/jobs/:id/paylog — who said they paid, how much, and when. Owner and runner only: it is their
  // disagreement, not the class's.
  if ((m = p.match(/^\/api\/jobs\/(\w+)\/paylog$/)) && req.method === "GET") {
    const j = await env.DB.prepare("SELECT owner,runner FROM jobs WHERE id=? AND gid=?").bind(m[1], gid).first();
    if (!j) return J({ error: "Not found" }, 404);
    if (me.id !== j.owner && me.id !== j.runner) return J({ error: "Not found" }, 404);
    let rows = [];
    try { rows = (await env.DB.prepare("SELECT uid,act,amt,mode,ts FROM pay_log WHERE jid=? ORDER BY ts").bind(m[1]).all()).results || [] } catch { }
    return J({ log: rows });
  }
  if ((m = p.match(/^\/api\/jobs\/(\w+)\/(take|release|printed|paid|received|copies|wants)$/)) && req.method === "POST") {
    // 8.1.15 — the create, edit and renew routes were limited and these were not, though each one writes D1 and
    // rings every phone in the class. A wants ping is a CAS loop of up to four of those.
    if (await limit("act:" + me.id, 240, 60000)) return J({ error: "Slow down a little." }, 429);
    const [, id, act] = m, b = await req.json().catch(() => ({}));
    const r = await actOn(env, gid, me, id, act, b);
    if (r.error) return J({ error: r.error }, r.code || 400);
    if (r.ev) { ping(gid, r.ev); if (r.ev.k === "ditched") tellDesk(c); }
    return J({ ok: true });
  }
  return null;
}
