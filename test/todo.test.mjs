// To-Do room API against a real SQLite (better-sqlite3 if installed, else node:sqlite) behind a D1-shaped shim.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handleTodo, runDueRules, runDueReminders } from '../src/todo.js';
import { device, open, vapidKeys } from './pushdec.mjs';

let Db;
try { const M = (await import('better-sqlite3')).default; new M(':memory:'); Db = M; }
catch { try { Db = (await import('node:sqlite')).DatabaseSync; } catch { Db = null; } }
// Node 20 has neither built-in: skip the way harness.mjs does, instead of throwing at import
const skip = Db ? false : "npm i -D better-sqlite3";
const sql = ['../schema.sql', '../migrate-todo.sql'].map((f) => readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n');

function env() {
  const sqlite = new Db(':memory:'); sqlite.exec(sql);
  const kv = new Map();
  const DB = { prepare: (q) => { const st = sqlite.prepare(q); const mk = (a) => ({
    run: async () => { const r = st.run(...a); return { meta: { changes: r.changes } }; },
    first: async () => st.get(...a) ?? null, all: async () => ({ results: st.all(...a) }) });
    return { ...mk([]), bind: (...a) => mk(a) }; } };
  const meta = new Map(), pings = [];
  const FILES = { put: async (k, v, o) => { kv.set(k, v); meta.set(k, o?.metadata); }, get: async (k) => kv.get(k) ?? null, delete: async (k) => void kv.delete(k) };
  const HUB = { idFromName: (n) => n, get: (n) => ({ fetch: async (_u, o) => { pings.push([n, JSON.parse(o.body)]); return new Response('ok'); } }) };
  sqlite.exec("INSERT INTO users(id,gid) VALUES('uA','TE-EXTC-B'),('uB','TE-EXTC-B')");
  return { DB, FILES, HUB, sqlite, kv, meta, pings };
}
const A = { id: 'uA', gid: 'TE-EXTC-B' }, B = { id: 'uB', gid: 'TE-EXTC-B' };
const req = (m, p, body, headers = {}) => new Request('https://x.test' + p, { method: m, headers: { ...(body && !(body instanceof Uint8Array) ? { 'content-type': 'application/json' } : {}), ...headers }, body: body instanceof Uint8Array ? body : body ? JSON.stringify(body) : undefined });
const go = async (e, u, m, p, body, h) => { const r = await handleTodo(req(m, '/api/todo' + p, body, h), e, u); return [r.status, r.headers.get('content-type')?.includes('json') ? await r.json() : r]; };
// the KV upload route is gone (new To-Do files live in Drive), but rows stored there before still exist and must keep working
const kvFile = async (e, u, name, bytes, h = {}) => {
  const id = ('kvf' + Math.random().toString(36).slice(2)).padEnd(14, '0').slice(0, 14), mime = h['content-type'] || 'application/octet-stream', created = Date.now();
  e.sqlite.prepare("INSERT INTO todo_files(id,uid,name,mime,size,src,ref,created) VALUES(?,?,?,?,?,'kv',NULL,?)").run(id, u.id, name, mime, bytes.byteLength, created);
  await e.FILES.put(`tf:${u.id}:${id}`, bytes.slice().buffer);
  return [200, { id, name, mime, size: bytes.byteLength, src: 'kv', ref: null, created }];
};

test('items: create, update, list, delete — and nobody else can touch them', { skip }, async () => {
  const e = env();
  assert.equal((await go(e, A, 'POST', '/items', { id: 'task00000001', kind: 'task', title: 'read ch3', due: Date.now() + 1e5, meta: { pri: 2, tag: 'phy!' } }))[0], 200);
  await go(e, A, 'POST', '/items', { id: 'task00000001', kind: 'task', title: 'read ch3', done: 1, meta: { pri: 2, tag: 'phy' } });
  const [, list] = await go(e, A, 'GET', '');
  assert.equal(list.items.length, 1); assert.equal(list.items[0].done, 1); assert.equal(list.items[0].meta.tag, 'phy');
  assert.equal((await go(e, B, 'POST', '/items', { id: 'task00000001', kind: 'task', title: 'hijack' }))[0], 409);
  assert.equal((await go(e, B, 'GET', ''))[1].items.length, 0);
  await go(e, B, 'DELETE', '/items/task00000001');
  assert.equal((await go(e, A, 'GET', ''))[1].items.length, 1);
  await go(e, A, 'DELETE', '/items/task00000001');
  assert.equal((await go(e, A, 'GET', ''))[1].items.length, 0);
  assert.equal((await go(e, null, 'GET', ''))[0], 401);
});

test('files: an older KV file is private to its owner, Drive links only, delete clears KV', { skip }, async () => {
  const e = env();
  const [s, f] = await kvFile(e, A, 'notes.pdf', new Uint8Array([0x25, 0x50, 0x44, 0x46, 10]), { 'content-type': 'application/pdf' });
  assert.equal(s, 200); assert.equal(f.src, 'kv');
  const raw = await handleTodo(req('GET', `/api/todo/files/${f.id}/raw`), e, A);
  assert.equal(raw.status, 200); assert.equal(raw.headers.get('content-security-policy'), 'sandbox');
  assert.equal((await handleTodo(req('GET', `/api/todo/files/${f.id}/raw`), e, B)).status, 404);
  assert.equal((await go(e, A, 'POST', '/files/link', { name: 'x', url: 'https://evil.example/x' }))[0], 400);
  assert.equal((await go(e, A, 'POST', '/files/link', { name: 'Unit 3', url: 'https://drive.google.com/file/d/abc/view' }))[0], 200);
  await go(e, A, 'DELETE', '/files/' + f.id);
  assert.equal(e.kv.size, 0);
});

test('automation: fires once, posts a real job, skips when the task is already done', { skip }, async () => {
  const e = env();
  const [, f] = await kvFile(e, A, 'u3.pdf', new TextEncoder().encode('%PDF-1.4\n/Type /Page\n/Type /Page\n%%EOF\n'), { 'content-type': 'application/pdf' });
  await go(e, A, 'POST', '/items', { id: 'rule00000001', kind: 'rule', title: 'x', due: Date.now() - 1000, meta: { trigger: 'at', fileId: f.id, copies: 3, colour: 1 } });
  assert.equal((await go(e, A, 'POST', '/rules/rule00000001/fire'))[1].state, 'sent');
  assert.equal((await go(e, A, 'POST', '/rules/rule00000001/fire'))[1].error, 'already-fired');
  const job = e.sqlite.prepare('SELECT * FROM jobs').get();
  assert.equal(job.gid, 'TE-EXTC-B'); assert.equal(job.owner, 'uA'); assert.equal(job.pages, 2); assert.equal(job.copies, 3); assert.equal(job.colour, 1);
  assert.equal(e.sqlite.prepare('SELECT COUNT(*) c FROM jobs').get().c, 1);

  await go(e, A, 'POST', '/items', { id: 'task00000002', kind: 'task', title: 't', done: 1, due: Date.now() - 500 });
  await go(e, A, 'POST', '/items', { id: 'rule00000002', kind: 'rule', due: Date.now() - 500, meta: { trigger: 'task', taskId: 'task00000002', fileId: f.id } });
  assert.equal(await runDueRules(e), 1);
  assert.equal(e.sqlite.prepare('SELECT COUNT(*) c FROM jobs').get().c, 1);
  const r2 = (await go(e, A, 'GET', ''))[1].items.find((i) => i.id === 'rule00000002');
  assert.equal(r2.meta.state, 'skip');
  assert.equal((await go(e, A, 'POST', '/items', { id: 'rule00000003', kind: 'rule', due: Date.now() + 9e6, meta: { fileId: f.id } }).then(() => go(e, B, 'POST', '/rules/rule00000003/fire')))[0], 404);
});

test('the KV upload route is closed: new files go to Drive', { skip }, async () => {
  assert.equal((await go(env(), A, 'POST', '/files?name=n.txt', new Uint8Array([32])))[0], 404);
});

test('automation post: printable files only, stored with their type, and open feeds are told', { skip }, async () => {
  const e = env();
  const [, pdf] = await kvFile(e, A, 'u3.pdf', new TextEncoder().encode('%PDF-1.4\n/Type /Page\n'), { 'content-type': 'application/pdf' });
  const [, zip] = await kvFile(e, A, 'x.zip', new Uint8Array([0x50, 0x4b, 3, 4, 0, 0]));
  await go(e, A, 'POST', '/items', { id: 'rule0000000a', kind: 'rule', due: Date.now(), meta: { fileId: pdf.id } });
  await go(e, A, 'POST', '/items', { id: 'rule0000000b', kind: 'rule', due: Date.now() + 30000, meta: { fileId: zip.id } }); // 30 s early is within the slack
  const ok = (await go(e, A, 'POST', '/rules/rule0000000a/fire'))[1];
  assert.equal(ok.state, 'sent');
  assert.deepEqual(e.meta.get('f:' + ok.jobId), { type: 'application/pdf' });
  assert.deepEqual(e.pings, [['g:TE-EXTC-B', { k: 'new', id: ok.jobId, owner: 'uA', actor: 'uA' }]]);
  assert.deepEqual((await go(e, A, 'POST', '/rules/rule0000000b/fire'))[1].error, 'type-not-printable');
  assert.equal(e.sqlite.prepare('SELECT COUNT(*) c FROM jobs').get().c, 1);
});

test('Drive files: a row per file, private, posted only after the browser stages a copy', { skip }, async () => {
  const e = env();
  assert.equal((await go(e, A, 'POST', '/files/gdrive', { id: 'bad id!', name: 'x' }))[0], 400);
  const [s, f] = await go(e, A, 'POST', '/files/gdrive', { id: '1AbCdEfGhIjKlMnOp', name: 'unit3.pdf', mime: 'application/pdf', size: 123456789 });
  assert.equal(s, 200); assert.equal(f.src, 'gdrive'); assert.equal(f.ref, '1AbCdEfGhIjKlMnOp');
  assert.equal(e.kv.size, 0, 'the bytes are in Drive, not here');
  assert.equal((await go(e, B, 'GET', ''))[1].files.length, 0);
  assert.equal((await go(e, B, 'POST', `/files/${f.id}/stage`, new Uint8Array([1])))[0], 404);
  await go(e, A, 'POST', '/items', { id: 'rule0000000d', kind: 'rule', due: Date.now(), meta: { fileId: f.id } });
  await go(e, A, 'POST', '/items', { id: 'rule0000000e', kind: 'rule', due: Date.now(), meta: { fileId: f.id } });
  assert.equal((await go(e, A, 'POST', '/rules/rule0000000d/fire'))[1].error, 'not-staged');
  const pdf = new TextEncoder().encode('%PDF-1.4\n/Type /Page\n');
  assert.equal((await go(e, A, 'POST', `/files/${f.id}/stage?until=${Date.now()}`, pdf))[0], 200);
  const ok = (await go(e, A, 'POST', '/rules/rule0000000e/fire'))[1];
  assert.equal(ok.state, 'sent');
  assert.deepEqual(e.meta.get('f:' + ok.jobId), { type: 'application/pdf' });
  for (let i = 1; i < 20; i++) await go(e, A, 'POST', `/files/${f.id}/stage`, pdf);
  assert.deepEqual(await go(e, A, 'POST', `/files/${f.id}/stage`, pdf), [429, { error: 'rate' }], 'twenty staged copies a day, then KV is left for prints');
  await go(e, A, 'DELETE', '/files/' + f.id);
  assert.equal(e.kv.has(`tf:uA:${f.id}`), false, 'deleting the row drops the staged copy');
});

/* ---- 5.5: an automation goes through the same creator as a normal post ---- */
test('automation: the Rs 200 cap applies, and nothing is posted', { skip }, async () => {
  const e = env();
  const [s, f] = await kvFile(e, A, 'notes.pdf', new Uint8Array([0x25, 0x50, 0x44, 0x46, 10]), { 'content-type': 'application/pdf' });
  assert.equal(s, 200);
  // 1 page in colour x 50 copies = Rs 300, over the Rs 200 a runner may front
  await go(e, A, 'POST', '/items', { id: 'rule00000009', kind: 'rule', title: 'x', due: Date.now() - 1000, meta: { trigger: 'at', fileId: f.id, copies: 50, colour: 1 } });
  const [, out] = await go(e, A, 'POST', '/rules/rule00000009/fire');
  assert.equal(out.state, 'fail');
  assert.equal(out.error, 'over-cap');
  assert.equal(e.sqlite.prepare('SELECT COUNT(*) n FROM jobs').get().n, 0, 'no job row');
  assert.equal([...e.kv.keys()].filter(k => k.startsWith('f:')).length, 0, 'and no job file copied into KV');
});

test('automation: ten active prints is the ceiling here too', { skip }, async () => {
  const e = env();
  const [s, f] = await kvFile(e, A, 'notes.pdf', new Uint8Array([0x25, 0x50, 0x44, 0x46, 10]), { 'content-type': 'application/pdf' });
  assert.equal(s, 200);
  for (let i = 0; i < 10; i++) e.sqlite.prepare("INSERT INTO jobs(id,gid,owner,file,pages,due,colour,two,copies,note,status,hasfile,created) VALUES(?,?,?,'x',1,?,0,0,1,'','open',1,?)").run('job' + i, 'TE-EXTC-B', 'uA', Date.now() + 1e6, Date.now());
  await go(e, A, 'POST', '/items', { id: 'rule00000010', kind: 'rule', title: 'x', due: Date.now() - 1000, meta: { trigger: 'at', fileId: f.id } });
  const [, out] = await go(e, A, 'POST', '/rules/rule00000010/fire');
  assert.equal(out.state, 'fail');
  assert.equal(out.error, 'too-many');
  assert.equal(e.sqlite.prepare('SELECT COUNT(*) n FROM jobs').get().n, 10, 'still ten, none added');
});

test('automation: a run killed mid-post is retried, not lost', { skip }, async () => {
  const e = env();
  const [s, f] = await kvFile(e, A, 'notes.pdf', new Uint8Array([0x25, 0x50, 0x44, 0x46, 10]), { 'content-type': 'application/pdf' });
  assert.equal(s, 200);
  await go(e, A, 'POST', '/items', { id: 'rule00000011', kind: 'rule', title: 'x', due: Date.now() - 1000, meta: { trigger: 'at', fileId: f.id } });
  // simulate a worker that claimed the rule and died: state 'firing', done still 0
  e.sqlite.prepare("UPDATE todo_items SET meta=? WHERE id='rule00000011'").run(JSON.stringify({ trigger: 'at', fileId: f.id, on: 1, copies: 1, state: 'firing', firingAt: Date.now() }));
  const [, busy] = await go(e, A, 'POST', '/rules/rule00000011/fire');
  assert.equal(busy.error, 'in-flight', 'a second tick does not double-post');
  // the lease is two minutes: after that the rule is picked up again
  e.sqlite.prepare("UPDATE todo_items SET meta=? WHERE id='rule00000011'").run(JSON.stringify({ trigger: 'at', fileId: f.id, on: 1, copies: 1, state: 'firing', firingAt: Date.now() - 3 * 60000 }));
  const [, again] = await go(e, A, 'POST', '/rules/rule00000011/fire');
  assert.equal(again.state, 'sent', 'the print is not lost');
  assert.equal(e.sqlite.prepare('SELECT COUNT(*) n FROM jobs').get().n, 1);
});

test('reminders: the cron pushes a due reminder once, and only to a phone that is subscribed', { skip }, async () => {
  const e = env();
  const { env: vap } = await vapidKeys();
  Object.assign(e, vap); // VAPID_PUBLIC / VAPID_PRIVATE / VAPID_SUB, as `wrangler secret put` would
  const d = await device();
  e.sqlite.prepare('INSERT INTO push_sub(uid,endpoint,p256dh,auth,created,fails) VALUES(?,?,?,?,?,0)')
    .run('uA', 'https://fcm.googleapis.com/wp/abc123', d.p256dh, d.auth, Date.now());

  const t = Date.now();
  const mk = (id, uid, due, done = 0) => e.sqlite.prepare('INSERT INTO todo_items(id,uid,kind,title,body,due,done,meta,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?)')
    .run(id, uid, 'reminder', 'Submit DBMS assignment', '', due, done, JSON.stringify({ fired: 0, fileId: null }), t, t);
  mk('rem0000000001', 'uA', t - 60000);           // due a minute ago, phone subscribed
  mk('rem0000000002', 'uB', t - 60000);           // due, but uB never turned notifications on
  mk('rem0000000003', 'uA', t - 13 * 3600e3);     // overdue past the 12 h grace
  mk('rem0000000004', 'uA', t + 60000);           // not due yet
  mk('rem0000000005', 'uA', t - 60000, 1);        // already finished

  const fired = (id) => JSON.parse(e.sqlite.prepare('SELECT meta FROM todo_items WHERE id=?').get(id).meta).fired;
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, o) => { sent.push([url, o]); return new Response('', { status: 201 }) };
  try {
    assert.equal(await runDueReminders(e), 1, 'exactly one reminder is due for a subscribed phone');
    assert.equal(sent.length, 1);
    assert.equal(sent[0][0], 'https://fcm.googleapis.com/wp/abc123');
    assert.equal(sent[0][1].headers.urgency, 'high', 'a reminder is urgent, not a print update');
    const got = await open(new Uint8Array(sent[0][1].body), d);
    assert.equal(got.json().title, 'Submit DBMS assignment');
    assert.equal(got.json().tag, 'pl-Submit DBMS assignment', 'same tag the page uses, so the two replace each other');
    assert.equal(got.json().url, './');
    assert.equal(fired('rem0000000001'), 1, 'claimed');
    assert.equal(fired('rem0000000002'), 0, 'no subscription, so the app still rings it');
    assert.equal(fired('rem0000000003'), 0, 'too old to push');
    assert.equal(fired('rem0000000005'), 0, 'finished reminders are not claimed');
    // the next minute must not send it again
    assert.equal(await runDueReminders(e), 0);
    assert.equal(sent.length, 1);
    // a dead subscription must not swallow the reminder: nothing delivered, so the claim is rolled back and the
    // app rings it the next time it is opened. pushTo deletes the row on a 410, so the next run does not loop.
    e.sqlite.prepare("UPDATE todo_items SET meta=json_set(meta,'$.fired',0) WHERE id='rem0000000001'").run();
    globalThis.fetch = async () => new Response('gone', { status: 410 });
    assert.equal(await runDueReminders(e), 0, 'delivered to nobody');
    assert.equal(fired('rem0000000001'), 0, 'un-claimed');
    assert.equal(e.sqlite.prepare("SELECT COUNT(*) n FROM push_sub").get().n, 0, 'the dead endpoint is gone');
    assert.equal(await runDueReminders(e), 0, 'and it does not retry forever');
    globalThis.fetch = async (url, o) => { sent.push([url, o]); return new Response('', { status: 201 }) };
    // a deployment with no VAPID secrets claims nothing at all: the in-app tick has to keep working there
    e.sqlite.prepare("UPDATE todo_items SET meta=json_set(meta,'$.fired',0) WHERE id='rem0000000001'").run();
    delete e.VAPID_PRIVATE;
    assert.equal(await runDueReminders(e), 0);
    assert.equal(fired('rem0000000001'), 0);
  } finally { globalThis.fetch = realFetch }
});
