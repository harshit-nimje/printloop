// To-Do room backend. One user = one private room: tasks, reminders, notes, files, automations.
// Wired into src/worker.js with a 4-line hook (see PR description). Nothing here touches other tables
// except `jobs` (when an automation posts a file to the class group) and `users` (to find the group).
import { looks } from './sniff.js';
import { createJob } from './jobs.js';
import { pushEvent, pushReady, pushTo } from './push.js';
import { pdfPages } from './pdf.js';

// ── HOST: the only names that depend on how worker.js is set up. Verify with the grep commands in the PR. ──
export const HOST = {
  db: (env) => env.DB,            // D1 binding         (grep -n "binding" wrangler.toml)
  kv: (env) => env.FILES,         // KV binding         (same)
  jobOpen: 'open',                // status of a freshly posted job (grep -n "status" src/worker.js)
  jobFileKey: (id) => `f:${id}`,  // src/worker.js reads env.FILES.getWithMetadata("f:" + j.id)
  jobTtl: 349200,                 // due (24 h) + KEEP (3 days) + 1 h slack, so the file outlives its job
};

// total: KV is 1 GB on the free plan and print files live there too, so one room must stay small
// rows: Drive files and links cost us one D1 row each, the bytes are in the student's own Drive
const LIM = { file: 10 * 1024 * 1024, total: 25 * 1024 * 1024, files: 30, rows: 300, items: 400, title: 200, body: 20000 };
const DRIVE_ID = /^[\w-]{10,100}$/;
const rows = async (db, uid) => (await db.prepare('SELECT COUNT(*) c FROM todo_files WHERE uid=?').bind(uid).first())?.c || 0;
const ID = /^[A-Za-z0-9_-]{8,40}$/;
const KINDS = ['task', 'reminder', 'note', 'rule'];
const now = () => Date.now();
const J = (d, s = 200) =>
  new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const err = (e, s = 400) => J({ error: e }, s);
const int = (v, lo, hi, d = 0) => (Number.isFinite(+v) && v !== null && v !== '' ? Math.min(hi, Math.max(lo, Math.trunc(+v))) : d);
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
const parse = (s, d = {}) => { try { return JSON.parse(s) ?? d; } catch { return d; } };

function cleanMeta(kind, m = {}) {
  m = m && typeof m === 'object' ? m : {};
  if (kind === 'task') return { pri: int(m.pri, 0, 2), tag: str(m.tag, 24).replace(/[^\w-]/g, '') || null };
  if (kind === 'reminder') return { fired: int(m.fired, 0, 1), fileId: ID.test(m.fileId || '') ? m.fileId : null };
  if (kind === 'note') return { pin: int(m.pin, 0, 1) };
  return {
    trigger: m.trigger === 'task' ? 'task' : 'at',
    taskId: ID.test(m.taskId || '') ? m.taskId : null,
    fileId: ID.test(m.fileId || '') ? m.fileId : null,
    copies: int(m.copies, 1, 50, 1), colour: int(m.colour, 0, 1), two: int(m.two, 0, 1),
    note: str(m.note, 200), on: m.on === 0 ? 0 : 1, state: 'wait', err: null, jobId: null,
  };
}

const outItem = (r) => ({ id: r.id, kind: r.kind, title: r.title || '', body: r.body || '', due: r.due, done: r.done, meta: parse(r.meta), created: r.created, updated: r.updated });
const outFile = (r) => ({ id: r.id, name: r.name, mime: r.mime, size: r.size, src: r.src, ref: r.src === 'kv' ? null : r.ref, created: r.created });

// the same shape worker.js uses: write first, then count, so two calls cannot both slip under the limit
const limit = async (env, k, max, win) => {
  const t = now();
  await env.DB.prepare('INSERT INTO rl(k,ts) VALUES(?,?)').bind(k, t).run();
  return ((await env.DB.prepare('SELECT COUNT(*) n FROM rl WHERE k=? AND ts>?').bind(k, t - win).first())?.n || 0) > max;
};

// ── router ───────────────────────────────────────────────────────────────────────────────────────────────
// `user` is whatever the worker's own auth gives back: needs { id, gid }.
export async function handleTodo(req, env, user) {
  if (!user || !user.id) return err('auth', 401);
  const db = HOST.db(env), kv = HOST.kv(env);
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api\/todo\/?/, '').split('/').filter(Boolean);
  const M = req.method;

  // GET /api/todo → everything this user owns
  if (!path.length && M === 'GET') {
    const [it, fl] = await Promise.all([
      db.prepare('SELECT * FROM todo_items WHERE uid=? ORDER BY created DESC LIMIT ?').bind(user.id, LIM.items + 50).all(),
      db.prepare('SELECT * FROM todo_files WHERE uid=? ORDER BY created DESC LIMIT ?').bind(user.id, LIM.files + 20).all(),
    ]);
    return J({ items: (it.results || []).map(outItem), files: (fl.results || []).map(outFile), lim: { file: LIM.file, files: LIM.files, total: LIM.total }, group: !!user.gid });
  }

  // POST /api/todo/items → create or update (rules are create-only; use /rules/:id/toggle)
  if (path[0] === 'items' && !path[1] && M === 'POST') {
    const b = await req.json().catch(() => null);
    if (!b || !ID.test(b.id || '') || !KINDS.includes(b.kind)) return err('bad-item');
    const n = await db.prepare('SELECT COUNT(*) c FROM todo_items WHERE uid=?').bind(user.id).first();
    const exists = await db.prepare('SELECT 1 x FROM todo_items WHERE id=? AND uid=?').bind(b.id, user.id).first();
    if (!exists && (n?.c || 0) >= LIM.items) return err('full', 409);
    const meta = JSON.stringify(cleanMeta(b.kind, b.meta));
    const due = b.due == null ? null : int(b.due, 0, 4102444800000, null);
    const t = now();
    if (b.kind === 'rule') {
      if (due == null) return err('rule-needs-time');
      const r = await db.prepare('INSERT INTO todo_items(id,uid,kind,title,body,due,done,meta,created,updated) VALUES(?,?,?,?,?,?,0,?,?,?) ON CONFLICT(id) DO NOTHING')
        .bind(b.id, user.id, 'rule', str(b.title, LIM.title), '', due, meta, t, t).run();
      return J({ ok: true, created: !!r.meta?.changes });
    }
    const r = await db.prepare(
      `INSERT INTO todo_items(id,uid,kind,title,body,due,done,meta,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET title=excluded.title, body=excluded.body, due=excluded.due, done=excluded.done, meta=excluded.meta, updated=excluded.updated
       WHERE todo_items.uid=excluded.uid AND todo_items.kind=excluded.kind`)
      .bind(b.id, user.id, b.kind, str(b.title, LIM.title), str(b.body, LIM.body), due, int(b.done, 0, 1), meta, t, t).run();
    return r.meta?.changes ? J({ ok: true }) : err('conflict', 409);
  }

  // DELETE /api/todo/items/:id
  if (path[0] === 'items' && path[1] && M === 'DELETE') {
    await db.prepare('DELETE FROM todo_items WHERE id=? AND uid=?').bind(path[1], user.id).run();
    return J({ ok: true });
  }

  // POST /api/todo/rules/:id/toggle {on}   ·   POST /api/todo/rules/:id/fire
  if (path[0] === 'rules' && path[1] && M === 'POST') {
    const r = await db.prepare("SELECT * FROM todo_items WHERE id=? AND uid=? AND kind='rule'").bind(path[1], user.id).first();
    if (!r) return err('not-found', 404);
    if (path[2] === 'toggle') {
      const b = await req.json().catch(() => ({}));
      const m = parse(r.meta); m.on = b.on ? 1 : 0;
      await db.prepare('UPDATE todo_items SET meta=?,updated=? WHERE id=?').bind(JSON.stringify(m), now(), r.id).run();
      return J({ ok: true });
    }
    if (path[2] === 'fire') {
      if (r.due > now() + 60000) return err('too-early', 409); // a minute of slack: the phone's clock sets due
      return J(await fireRule(env, user, r));
    }
  }

  // POST /api/todo/files?name=x  (raw bytes)   ·   POST /api/todo/files/link {name,url}
  if (path[0] === 'files' && !path[1] && M === 'POST') {
    const cnt = await db.prepare("SELECT COUNT(*) c, COALESCE(SUM(CASE WHEN src='kv' THEN size END),0) s FROM todo_files WHERE uid=?").bind(user.id).first();
    if ((cnt?.c || 0) >= LIM.files) return err('too-many-files', 409);
    const name = str(url.searchParams.get('name'), 120).replace(/[\\/\r\n"]/g, '_') || 'file';
    const bytes = await req.arrayBuffer();
    if (!bytes.byteLength) return err('empty');
    if (bytes.byteLength > LIM.file) return err('too-big', 413);
    if ((cnt?.s || 0) + bytes.byteLength > LIM.total) return err('room-full', 413);
    const head = new Uint8Array(bytes.slice(0, 4));
    if ((head[0] === 0x4d && head[1] === 0x5a) || (head[0] === 0x7f && head[1] === 0x45 && head[2] === 0x4c)) return err('type-not-allowed', 415);
    const id = crypto.randomUUID().replace(/-/g, '').slice(0, 20);
    await kv.put(`tf:${user.id}:${id}`, bytes);
    const row = { id, name, mime: str(req.headers.get('content-type'), 80) || 'application/octet-stream', size: bytes.byteLength, src: 'kv', ref: null, created: now() };
    await db.prepare('INSERT INTO todo_files(id,uid,name,mime,size,src,ref,created) VALUES(?,?,?,?,?,?,?,?)')
      .bind(id, user.id, row.name, row.mime, row.size, 'kv', null, row.created).run();
    return J(outFile(row));
  }
  // POST /api/todo/files/gdrive {id,name,mime,size}: the browser already put the bytes in the student's Drive
  if (path[0] === 'files' && path[1] === 'gdrive' && M === 'POST') {
    const b = await req.json().catch(() => ({}));
    if (!DRIVE_ID.test(b.id || '')) return err('bad-drive-id');
    if (await rows(db, user.id) >= LIM.rows) return err('too-many-files', 409);
    const id = crypto.randomUUID().replace(/-/g, '').slice(0, 20);
    const row = { id, name: str(b.name, 120).replace(/[\\/\r\n"]/g, '_') || 'file', mime: str(b.mime, 80), size: int(b.size, 0, 1e12), src: 'gdrive', ref: b.id, created: now() };
    await db.prepare('INSERT INTO todo_files(id,uid,name,mime,size,src,ref,created) VALUES(?,?,?,?,?,?,?,?)')
      .bind(id, user.id, row.name, row.mime, row.size, 'gdrive', row.ref, row.created).run();
    return J(outFile(row));
  }
  if (path[0] === 'files' && path[1] === 'link' && M === 'POST') {
    const b = await req.json().catch(() => ({}));
    if (await rows(db, user.id) >= LIM.rows) return err('too-many-files', 409);
    let u; try { u = new URL(b.url); } catch { return err('bad-url'); }
    if (u.protocol !== 'https:' || !/(^|\.)google\.com$/.test(u.hostname)) return err('drive-links-only');
    const id = crypto.randomUUID().replace(/-/g, '').slice(0, 20);
    const row = { id, name: str(b.name, 120) || 'Drive file', mime: str(b.mime, 80), size: int(b.size, 0, 1e12), src: 'drive', ref: u.href.slice(0, 500), created: now() };
    await db.prepare('INSERT INTO todo_files(id,uid,name,mime,size,src,ref,created) VALUES(?,?,?,?,?,?,?,?)')
      .bind(id, user.id, row.name, row.mime, row.size, 'drive', row.ref, row.created).run();
    return J(outFile(row));
  }

  // GET /api/todo/files/:id/raw   ·   DELETE /api/todo/files/:id
  if (path[0] === 'files' && path[1] && path[1] !== 'link') {
    const f = await db.prepare('SELECT * FROM todo_files WHERE id=? AND uid=?').bind(path[1], user.id).first();
    if (!f) return err('not-found', 404);
    // POST /api/todo/files/:id/stage?until=ms (raw bytes): a Drive file about to be posted to the group.
    // The cron can't reach anyone's Drive, so the browser leaves a copy here until the post is done.
    if (M === 'POST' && path[2] === 'stage' && f.src === 'gdrive') {
      const bytes = await req.arrayBuffer();
      if (!bytes.byteLength) return err('empty');
      if (bytes.byteLength > LIM.file) return err('too-big', 413);
      const until = int(url.searchParams.get('until'), 0, now() + 30 * 864e5, now());
      // shortcut: one copy per file, kept a day past the post; enough while staging only happens on a tap
      await kv.put(`tf:${user.id}:${f.id}`, bytes, { expirationTtl: Math.max(3600, Math.ceil((until - now()) / 1000) + 86400) });
      return J({ ok: true });
    }
    if (M === 'DELETE') {
      if (f.src !== 'drive') await kv.delete(`tf:${user.id}:${f.id}`); // a Drive file may have a staged copy
      await db.prepare('DELETE FROM todo_files WHERE id=? AND uid=?').bind(f.id, user.id).run();
      return J({ ok: true });
    }
    if (M === 'GET' && path[2] === 'raw' && f.src === 'kv') {
      const bytes = await kv.get(`tf:${user.id}:${f.id}`, 'arrayBuffer');
      if (!bytes) return err('gone', 404);
      const safe = /^(image\/(png|jpeg|gif|webp)|application\/pdf|text\/plain)$/.test(f.mime) ? f.mime : 'application/octet-stream';
      return new Response(bytes, { headers: {
        'content-type': safe, 'cache-control': 'private, max-age=300', 'x-content-type-options': 'nosniff',
        'content-security-policy': 'sandbox', 'content-disposition': `inline; filename="${f.name.replace(/[^\w.\- ]/g, '_')}"`,
      } });
    }
  }
  return err('not-found', 404);
}

// ── automations ──────────────────────────────────────────────────────────────────────────────────────────
async function postToGroup(env, user, m) {
  const db = HOST.db(env), kv = HOST.kv(env);
  if (!user.gid) throw new Error('no-group');
  const f = await db.prepare('SELECT * FROM todo_files WHERE id=? AND uid=?').bind(m.fileId, user.id).first();
  if (!f) throw new Error('file-missing');
  if (f.src === 'drive') throw new Error('drive-link');
  const bytes = await kv.get(`tf:${user.id}:${f.id}`, 'arrayBuffer');
  if (!bytes) throw new Error(f.src === 'gdrive' ? 'not-staged' : 'file-missing');
  const type = looks(bytes, f.name); // same check as a normal post, so the runner only gets printable files
  if (!type) throw new Error('type-not-printable');
  const pages = type === 'application/pdf' ? Math.max(1, pdfPages(new Uint8Array(bytes))) : 1;
  // the same creator the feed uses, so an automation inherits every cap: Rs 200, forty an hour, ten active
  const made = await createJob(env, user, {
    gid: user.gid, name: f.name, pages, copies: m.copies || 1, colour: !!m.colour, two: !!m.two,
    due: now() + 86400000, note: m.note || '', batch: null, type, buf: bytes, ttl: HOST.jobTtl, now: now(),
    limit: (k, max, win) => limit(env, k, max, win),
    // broadcast to the group *and* push, which is what worker.js's ping() does for a normal post
    ping: (gid, ev) => {
      try { env.HUB.get(env.HUB.idFromName('g:' + gid)).fetch('https://h/ping', { method: 'POST', body: JSON.stringify(ev) }); } catch { }
      try { pushEvent(env, ev); } catch { }
    },
  });
  if (made.error) throw new Error({ cap: 'over-cap', rate: 'rate', active: 'too-many' }[made.why] || made.error);
  return { jobId: made.id };
}

export async function fireRule(env, user, r) {
  const db = HOST.db(env);
  const m = parse(r.meta);
  // claim the row *without* finishing it: if this run is killed mid-post the print is not lost, and a second
  // tick cannot post the same rule twice. The lease is two minutes, so a dead run is retried rather than stuck.
  if (m.state === 'firing' && now() - (m.firingAt || 0) < 120000) return { ok: false, state: 'firing', error: 'in-flight' };
  // a stale 'firing' (a run that died) is claimable again; a live one is not
  const claim = await db.prepare("UPDATE todo_items SET meta=?,updated=? WHERE id=? AND uid=? AND kind='rule' AND done=0 AND (COALESCE(json_extract(meta,'$.state'),'wait')<>'firing' OR COALESCE(json_extract(meta,'$.firingAt'),0)<?)")
    .bind(JSON.stringify({ ...m, state: 'firing', firingAt: now() }), now(), r.id, user.id, now() - 120000).run();
  if (!claim.meta?.changes) return { ok: false, state: m.state || 'sent', error: 'already-fired' };
  let state = 'sent', error = null, jobId = null;
  try {
    if (!m.on) state = 'skip';
    else if (m.trigger === 'task' && m.taskId) {
      const t = await db.prepare("SELECT done FROM todo_items WHERE id=? AND uid=? AND kind='task'").bind(m.taskId, user.id).first();
      if (!t || t.done) state = 'skip';
    }
    if (state === 'sent') jobId = (await postToGroup(env, user, m)).jobId;
  } catch (e) { state = 'fail'; error = String(e.message || e).slice(0, 80); }
  // done only once the attempt has finished, either way: a failed post must not retry every minute forever
  Object.assign(m, { state, err: error, jobId });
  delete m.firingAt;
  await db.prepare('UPDATE todo_items SET done=1,meta=?,updated=? WHERE id=?').bind(JSON.stringify(m), now(), r.id).run();
  return { ok: state === 'sent', state, error, jobId };
}

// How far back a reminder is still worth waking a phone for. The app's own tick() rings anything older the
// next time it is opened, so this is only the window where a push beats the app.
const REMIND_GRACE = 12 * 3600e3;

// Cron: reminders, pushed from the server instead of rung by the page. The page used to be the only thing that
// could ring one, so a reminder only reached a student who happened to have PrintLoop open.
//
// Two rules keep this from making things worse than before:
//  - no VAPID secrets, or no push_sub row for that student → the row is left alone, `fired` stays 0, and the
//    in-app tick still rings it. Claiming it here would silently swallow the reminder on a push-less deploy.
//  - the claim comes before the send and is rolled back only when nothing was delivered, so two overlapping
//    cron runs cannot double-send and a dead subscription does not ring forever.
export async function runDueReminders(env, limit = 100) {
  if (!pushReady(env)) return 0;
  const t = now();
  let rows = [];
  try {
    rows = (await HOST.db(env).prepare(
      `SELECT r.id, r.uid, r.title FROM todo_items r
       WHERE r.kind='reminder' AND r.done=0 AND r.due<=? AND r.due>?
         AND COALESCE(json_extract(r.meta,'$.fired'),0)<>1
         AND EXISTS (SELECT 1 FROM push_sub p WHERE p.uid=r.uid)
       ORDER BY r.due LIMIT ?`).bind(t, t - REMIND_GRACE, limit).all()).results || [];
  } catch { return 0 } // push_sub not migrated: no notifications, and nothing to claim
  let n = 0;
  for (const r of rows) {
    const c = await HOST.db(env).prepare(
      `UPDATE todo_items SET meta=json_set(meta,'$.fired',1), updated=?
       WHERE id=? AND uid=? AND kind='reminder' AND done=0 AND COALESCE(json_extract(meta,'$.fired'),0)<>1`)
      .bind(t, r.id, r.uid).run();
    if (c.meta?.changes !== 1) continue; // another run claimed it, or the student finished it meanwhile
    const title = String(r.title || 'Reminder');
    const sent = await pushTo(env, [r.uid], { k: 'reminder', id: r.id, title, body: 'Reminder', tag: 'pl-' + title, urgent: true, url: './' });
    // nothing reached a device (the endpoint is gone, or the push service refused): un-claim, so the app can
    // still ring it. pushTo has already deleted a dead row, so the EXISTS filter above stops this from looping.
    if (sent) n++;
    else await HOST.db(env).prepare("UPDATE todo_items SET meta=json_set(meta,'$.fired',0) WHERE id=? AND uid=? AND kind='reminder'").bind(r.id, r.uid).run();
  }
  return n;
}

// Cron: call from `scheduled(event, env, ctx)` so automations still fire when nobody has the app open.
export async function runDueRules(env, limit = 40) {
  const rows = await HOST.db(env).prepare(
    `SELECT r.*, u.gid AS ugid FROM todo_items r JOIN users u ON u.id=r.uid
     WHERE r.kind='rule' AND r.done=0 AND r.due<=? ORDER BY r.due LIMIT ?`).bind(now(), limit).all();
  let n = 0;
  for (const r of rows.results || []) { await fireRule(env, { id: r.uid, gid: r.ugid }, r); n++; }
  return n;
}
