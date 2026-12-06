// To-Do room API against a real SQLite (better-sqlite3 if installed, else node:sqlite) behind a D1-shaped shim.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handleTodo, runDueRules } from '../src/todo.js';

let Db;
try { const M = (await import('better-sqlite3')).default; new M(':memory:'); Db = M; } catch { Db = (await import('node:sqlite')).DatabaseSync; }
const sql = ['../schema.sql', '../migrate-todo.sql'].map((f) => readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n');

function env() {
  const sqlite = new Db(':memory:'); sqlite.exec(sql);
  const kv = new Map();
  const DB = { prepare: (q) => { const st = sqlite.prepare(q); const mk = (a) => ({
    run: async () => { const r = st.run(...a); return { meta: { changes: r.changes } }; },
    first: async () => st.get(...a) ?? null, all: async () => ({ results: st.all(...a) }) });
    return { ...mk([]), bind: (...a) => mk(a) }; } };
  const FILES = { put: async (k, v) => void kv.set(k, v), get: async (k) => kv.get(k) ?? null, delete: async (k) => void kv.delete(k) };
  sqlite.exec("INSERT INTO users(id,gid) VALUES('uA','TE-EXTC-B'),('uB','TE-EXTC-B')");
  return { DB, FILES, sqlite, kv };
}
const A = { id: 'uA', gid: 'TE-EXTC-B' }, B = { id: 'uB', gid: 'TE-EXTC-B' };
const req = (m, p, body, headers = {}) => new Request('https://x.test' + p, { method: m, headers: { ...(body && !(body instanceof Uint8Array) ? { 'content-type': 'application/json' } : {}), ...headers }, body: body instanceof Uint8Array ? body : body ? JSON.stringify(body) : undefined });
const go = async (e, u, m, p, body, h) => { const r = await handleTodo(req(m, '/api/todo' + p, body, h), e, u); return [r.status, r.headers.get('content-type')?.includes('json') ? await r.json() : r]; };

test('items: create, update, list, delete — and nobody else can touch them', async () => {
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

test('files: upload, private raw read, exe refused, delete clears KV', async () => {
  const e = env();
  const [s, f] = await go(e, A, 'POST', '/files?name=notes.pdf', new Uint8Array([0x25, 0x50, 0x44, 0x46, 10]), { 'content-type': 'application/pdf' });
  assert.equal(s, 200); assert.equal(f.src, 'kv');
  const raw = await handleTodo(req('GET', `/api/todo/files/${f.id}/raw`), e, A);
  assert.equal(raw.status, 200); assert.equal(raw.headers.get('content-security-policy'), 'sandbox');
  assert.equal((await handleTodo(req('GET', `/api/todo/files/${f.id}/raw`), e, B)).status, 404);
  assert.equal((await go(e, A, 'POST', '/files?name=a.exe', new Uint8Array([0x4d, 0x5a, 0, 0])))[0], 415);
  assert.equal((await go(e, A, 'POST', '/files/link', { name: 'x', url: 'https://evil.example/x' }))[0], 400);
  assert.equal((await go(e, A, 'POST', '/files/link', { name: 'Unit 3', url: 'https://drive.google.com/file/d/abc/view' }))[0], 200);
  await go(e, A, 'DELETE', '/files/' + f.id);
  assert.equal(e.kv.size, 0);
});

test('automation: fires once, posts a real job, skips when the task is already done', async () => {
  const e = env();
  const [, f] = await go(e, A, 'POST', '/files?name=u3.pdf', new TextEncoder().encode('%PDF-1.4\n/Type /Page\n/Type /Page\n'), { 'content-type': 'application/pdf' });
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
