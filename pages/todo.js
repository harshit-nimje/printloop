// To-Do room: tasks · reminders · files (with automations on top). Self-contained ES module, no build step.
// Notes was retired in 5.4: the rows are still in the database, nothing reads them, nothing was deleted.
// The dock's To-Do tab is this page: app.js imports it on first tap and calls mount() once, show() each visit.

import { swipeDown, buzz } from './ui.js';
import { vq } from './version.js';
import { createNet } from './net.js';

// ── HOST: the only things this file needs from the rest of the app. Four names, so this module can be read (and
//    tested) without knowing how app.js boots. Anything added here is a dependency on the shell. ──
const HOST = {
  api: () => String(window.PL_API || window.API || window.CONFIG?.API || window.PL?.API || '').replace(/\/$/, ''),
  token: () => { try { return localStorage.getItem('pl-token') || '' } catch { return '' } },
  google: () => window.PL_GOOGLE || window.CONFIG?.GOOGLE || {}, // { clientId, apiKey } for the Drive picker
};

// ── tiny helpers ─────────────────────────────────────────────────────────────────────────────────────────────
const h = (t, a = {}, ...k) => {
  const e = document.createElement(t);
  for (const [n, v] of Object.entries(a)) {
    if (v == null || v === false) continue;
    if (n === 'class') e.className = v; else if (n === 'html') e.innerHTML = v;
    else if (n.startsWith('on')) e.addEventListener(n.slice(2), v); else e.setAttribute(n, v === true ? '' : v);
  }
  for (const c of k.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
};
const NS = 'http://www.w3.org/2000/svg';
// SVG needs createElementNS. createElement('svg') returns an HTMLUnknownElement: 0×0, draws nothing, which is
// why the progress ring beside "Your room" has been invisible since it was written.
const sEl = (t, a = {}, ...k) => {
  const e = document.createElementNS(NS, t);
  for (const [n, v] of Object.entries(a)) if (v != null && v !== false) e.setAttribute(n, v);
  for (const c of k.flat()) if (c != null && c !== false) e.append(c);
  return e;
};
const P = {
  back: '<path d="M15 5l-7 7 7 7"/>', plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', bell: '<path d="M6 16V11a6 6 0 0112 0v5l1.5 2h-15zM10 21h4"/>',
  file: '<path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8zM14 3v5h5"/>', note: '<path d="M5 4h14v12l-5 5H5zM14 21v-5h5M8 9h8M8 13h4"/>',
  up: '<path d="M12 19V5M5 12l7-7 7 7"/>', send: '<path d="M4 12l16-8-6 16-3-7z"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  bolt: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>', list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>', dl: '<path d="M12 4v11m-5-5l5 5 5-5M5 20h14"/>',
  drive: '<path d="M8 3h8l6 10-4 7H6l-4-7zM8 3l6 10h8M2 13h12l4 7"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', tag: '<path d="M3 12V4h8l10 10-8 8z"/>',
};
const ic = (n, s = 20) => h('span', { class: 'ic', html: `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n]}</svg>` });
const uid = () => crypto.randomUUID().replace(/-/g, '').slice(0, 20);
const DAY = 864e5, WK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const sod = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return +d; };
const eod = (t) => sod(t) + DAY - 60000;
const isEod = (t) => { const d = new Date(t); return d.getHours() === 23 && d.getMinutes() === 59; };
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).toLowerCase();
const dayName = (t) => {
  const n = Math.round((sod(t) - sod(Date.now())) / DAY);
  return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : n > 1 && n < 7 ? WK[new Date(t).getDay()] : new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' });
};
const when = (t) => (!t ? '' : isEod(t) ? dayName(t) : `${dayName(t)}, ${clock(t)}`);
const local = (t) => { const d = new Date(t - new Date(t).getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };
const bytes = (n) => (n < 1024 ? n + ' B' : n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB');
const ext = (n) => ((n.match(/\.([A-Za-z0-9]{1,4})$/) || [])[1] || 'FILE').toUpperCase();
const hue = (e) => ({ PDF: 6, DOC: 215, DOCX: 215, XLS: 142, XLSX: 142, CSV: 142, PPT: 24, PPTX: 24, PNG: 275, JPG: 275, JPEG: 275, WEBP: 275, TXT: 220 }[e] ?? 230);

// "tomorrow 5pm read ch3 #phy !"  →  {title, due, pri, tag}
function parseQuick(s) {
  let due = null, pri = 0, tag = null, day = null, tm = null, t = ` ${s} `;
  t = t.replace(/\s#([\w-]{1,24})(?=\s)/, (_, g) => { tag = g.toLowerCase(); return ' '; });
  t = t.replace(/\s(!{1,2})(?=\s)/, (_, g) => { pri = g.length; return ' '; });
  t = t.replace(/\b(today|tonight|tomorrow|tmrw|tmr)\b/i, (_, g) => { day = /^tm/i.test(g) || /^tomorrow/i.test(g) ? 1 : 0; return ' '; });
  t = t.replace(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i, (_, hh, mm, ap) => { tm = [(+hh % 12) + (/pm/i.test(ap) ? 12 : 0), +mm || 0]; return ' '; });
  if (day != null || tm) {
    const d = new Date(); d.setDate(d.getDate() + (day || 0));
    if (tm) { d.setHours(tm[0], tm[1], 0, 0); if (day == null && +d < Date.now()) d.setDate(d.getDate() + 1); } else d.setHours(23, 59, 0, 0);
    due = +d;
  }
  return { title: t.replace(/\s+/g, ' ').trim(), due, pri, tag };
}

// keyed, patch-in-place list (same idea as ui.js: only touch what changed, never replay enter animations)
function sync(box, entries, make, fill) {
  const have = new Map([...box.children].map((c) => [c.dataset.k, c]));
  entries.forEach((e, i) => {
    let el = have.get(e.k); have.delete(e.k);
    if (!el) { el = make(e); el.dataset.k = e.k; el.classList.add('in'); el._s = null; }
    if (el._s !== e.s) { fill(el, e); el._s = e.s; }
    if (box.children[i] !== el) box.insertBefore(el, box.children[i] || null);
  });
  have.forEach((c) => c.remove());
}

// sync() re-fills an element only when its signature changed, which is what stops a list rebuilding under a
// finger. After load() has replaced every object in S.items, a row whose data is identical would keep the
// handler it was drawn with — and that handler closes over the object load() just threw away. One pass clears
// that, so every row on screen is wired to the row the list now reads.
// 7.36.2 — the automations list was missing from this pass. Its rows close over `e.r` too (the switch writes
// `m.on`, the dots delete by id), so after a re-open every automation row kept a handler wired to the object
// load() had just thrown away: the switch flipped on screen, the server heard it, and the next draw put it back.
const resig = () => [els.taskList, els.remList, els.fileList, els.ruleList].forEach((b) => { for (const c of b?.children || []) c._s = null });

// ── backends: real API, or a local demo store when there is no API yet / ?demo ────────────────────────────────
const LOCAL = !HOST.api() || /[?&]demo\b/.test(location.search);
const mem = new Map(); // demo file bytes (session only)
const Local = {
  load() { const d = JSON.parse(localStorage.getItem('pl_todo_demo') || '{"items":[],"files":[]}'); return { ...d, lim: { file: 10 << 20, files: 30, total: 25 << 20 }, group: true }; },
  _w(fn) { const d = this.load(); fn(d); localStorage.setItem('pl_todo_demo', JSON.stringify({ items: d.items, files: d.files })); },
  put(it) { this._w((d) => { const i = d.items.findIndex((x) => x.id === it.id); i < 0 ? d.items.unshift(it) : (d.items[i] = it); }); },
  del(id) { this._w((d) => { d.items = d.items.filter((x) => x.id !== id); }); },
  async upload(file, on) { on(1); const f = { id: uid(), name: file.name, mime: file.type, size: file.size, src: 'kv', created: Date.now() }; mem.set(f.id, file); this._w((d) => d.files.unshift(f)); return f; },
  async link(b) { const f = { id: uid(), name: b.name, mime: b.mime || '', size: b.size || 0, src: 'drive', ref: b.url, created: Date.now() }; this._w((d) => d.files.unshift(f)); return f; },
  async rmFile(id) { mem.delete(id); this._w((d) => { d.files = d.files.filter((x) => x.id !== id); }); },
  async blob(f) { if (!mem.has(f.id)) throw new Error('Demo files only last until you reload'); return mem.get(f.id); },
  async toggle(id, on) { this._w((d) => { const r = d.items.find((x) => x.id === id); if (r) r.meta.on = on ? 1 : 0; }); },
  async fire(id) { let out; this._w((d) => { const r = d.items.find((x) => x.id === id); r.done = 1; r.meta.state = r.meta.on ? 'sent' : 'skip'; out = { state: r.meta.state }; }); return out; },
};
// One request module for the whole app (pages/net.js). This room has no sign-out of its own: a 401 here is the
// server's answer, so on401 declines it and the message comes through as it was sent.
const net = createNet({ api: () => HOST.api(), token: () => HOST.token(), on401: () => false });
const call = (method, path, body) => net.json('/api/todo' + path, { method, ...(body ? { json: body } : {}) });
// the job endpoints sit beside the todo ones, not under them
const call2 = (method, path, body) => net.json(path, { method, ...(body ? { json: body } : {}) });
const Remote = {
  load: () => call('GET', ''), put: (it) => call('POST', '/items', it), del: (id) => call('DELETE', '/items/' + id),
  link: (b) => call('POST', '/files/link', b), rmFile: (id) => call('DELETE', '/files/' + id),
  toggle: (id, on) => call('POST', `/rules/${id}/toggle`, { on }), fire: (id) => call('POST', `/rules/${id}/fire`),
  blob: (f) => net.blob(`/api/todo/files/${f.id}/raw`),
};
const BE = LOCAL ? Local : Remote;
Remote.gdrive = (b) => call('POST', '/files/gdrive', b);
Remote.stage = (id, blob, until) => net.json(`/api/todo/files/${id}/stage?until=${until}`, { method: 'POST', body: blob });

// ── Google Drive: uploads go to the student's own Drive, not our storage ───────────────────────────────────────
// drive.file: PrintLoop sees only the files it made. The worker holds the account's grant; this page holds an hour's token.
const GDA = 'https://www.googleapis.com/drive/v3/files', GDU = 'https://www.googleapis.com/upload/drive/v3/files';
// the hour's token is kept per student, so a reload inside the hour costs no request at all
const GDK = () => 'pl_gd:' + UID;
const GD = {
  tok: '', exp: 0, linked: false,
  ready: () => !!GD.tok && Date.now() < GD.exp - 60000,
  save() { try { localStorage.setItem(GDK(), JSON.stringify({ tok: GD.tok, exp: GD.exp })) } catch (_) { } },
  load() {
    GD.tok = ''; GD.exp = 0; GD.linked = false;
    try {
      const v = JSON.parse(localStorage.getItem(GDK()) || 'null');
      if (!v) return;
      GD.linked = true;
      if (v.exp > Date.now() + 60000) { GD.tok = v.tok; GD.exp = v.exp }
    } catch (_) { }
  },
  drop() { try { localStorage.removeItem(GDK()) } catch (_) { } GD.tok = ''; GD.exp = 0 },
  // The worker keeps this account's Drive grant (one trip to Google, ever) and mints an hour's token on request.
  // No Google window per hour, per device, or per action: it used to ask again for every PDF opened after the hour.
  async mint() {
    const r = await call2('POST', '/api/drive/token');
    GD.tok = r.token; GD.exp = r.exp; GD.linked = true; GD.save();
  },
  // the one call the rest of the page makes: token if we have it, a fresh one from the worker, or connect once
  async ensure() {
    if (GD.ready()) return;
    try { return await GD.mint() } catch (e) { if (e.status !== 404) throw e; }
    GD.linked = false; render();
    GD.ask();
    throw new Error('Connect Google Drive first');
  },
  ask() {
    const sh = sheet('Connect Google Drive',
      h('p', { style: 'margin:0 0 14px;color:var(--mut)' }, 'Once for this account. Your files go in a PrintLoop folder in your own Drive, PrintLoop can only see files it put there, and no phone or laptop you sign in on will ask again.'),
      h('button', { class: 'btn', onclick: () => { sh.close(); GD.connect().catch((e) => toast(e.message)); } }, 'Continue to Google'),
      h('button', { class: 'btn ghost', style: 'margin-top:8px', onclick: () => sh.close() }, 'Not now'));
  },
  async connect() { // this tab goes to Google and comes back with #drive=ok; nothing to allow, no pop-up to block
    const back = location.origin + location.pathname;
    const { url } = await call2('POST', '/api/drive/connect?return=' + encodeURIComponent(back));
    try { sessionStorage.setItem('pl-drive-back', S.tab || 'files'); } catch {}
    location.href = url;
  },
  async call(url, o = {}) {
    const r = await fetch(url, { ...o, headers: { ...o.headers, authorization: 'Bearer ' + GD.tok } });
    // a dead token is not a dead grant: forget the token, keep the link, and let ensure() mint a new one
    // an expired or revoked token: get a fresh one from the worker and try once more, instead of asking the student
    if (r.status === 401 && !o.again) { GD.drop(); await GD.ensure(); return GD.call(url, { ...o, again: 1 }); }
    if (r.status === 401) { GD.drop(); throw new Error('Google Drive refused the token. Try again'); }
    if (!r.ok && r.status !== 404) throw new Error(r.status === 403 ? 'Google Drive refused. Your college may block it' : 'Google Drive didn’t answer (' + r.status + ')');
    return r;
  },
  async dir() { // one "PrintLoop" folder per account; drive.file only ever lists folders this app made
    const k = 'pl_gd_dir:' + UID; let id = localStorage.getItem(k);
    if (id) return id;
    const q = encodeURIComponent("name='PrintLoop' and mimeType='application/vnd.google-apps.folder' and trashed=false");
    id = (await (await GD.call(`${GDA}?q=${q}&fields=files(id)&pageSize=1`)).json()).files?.[0]?.id;
    if (!id) id = (await (await GD.call(`${GDA}?fields=id`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'PrintLoop', mimeType: 'application/vnd.google-apps.folder' }) })).json()).id;
    try { localStorage.setItem(k, id); } catch {}
    return id;
  },
  async upload(file, on, again) { // resumable: one request opens the session, the bytes go up with progress
    const init = await GD.call(`${GDU}?uploadType=resumable&fields=id`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-upload-content-type': file.type || 'application/octet-stream' }, body: JSON.stringify({ name: file.name, parents: [await GD.dir()] }) });
    const loc = init.headers.get('location');
    // 404: the saved PrintLoop folder was deleted in Drive. Forget it and make a new one, once
    if (!loc && init.status === 404 && !again) { try { localStorage.removeItem('pl_gd_dir:' + UID); } catch {} return GD.upload(file, on, true); }
    if (!loc) throw new Error('Google Drive didn’t start the upload');
    return new Promise((res, rej) => {
      const x = new XMLHttpRequest(); x.open('PUT', loc);
      x.upload.onprogress = (e) => e.lengthComputable && on(e.loaded / e.total);
      x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch {} x.status < 300 && j.id ? res(j.id) : rej(new Error('The upload to Google Drive failed')); };
      x.onerror = () => rej(new Error('network')); x.send(file);
    });
  },
  get: async (id) => { const r = await GD.call(`${GDA}/${id}?alt=media`); if (r.status === 404) throw new Error('That file is gone from your Google Drive'); return r.blob(); },
  del: (id) => GD.call(`${GDA}/${id}`, { method: 'DELETE' }),
};
const inDrive = (f) => f.src === 'gdrive';
const postable = (f) => f.src === 'kv' || inDrive(f);
// a Drive file headed for the group: leave a copy with the server, which can't reach Drive when the post goes out
async function stage(f, until) {
  if (!inDrive(f) || LOCAL) return;
  await GD.ensure();
  const blob = await GD.get(f.ref);
  if (blob.size > S.lim.file) throw new Error(`Only files up to ${bytes(S.lim.file)} can be posted`);
  await BE.stage(f.id, blob, until);
}

// ── state ────────────────────────────────────────────────────────────────────────────────────────────────────
const S = { tab: 'tasks', items: [], files: [], up: [], lim: { file: 10 << 20, files: 30, total: 25 << 20 }, group: true, ready: false, showDone: false, showPast: false, draft: '', sel: new Set(), selOn: false, tSel: new Set(), tSelOn: false, autoFold: false };
// three tabs, not five. Notes is retired (its rows stay in the database, unread); automations moved to the
// top of Files, where the files they post from already live.
const TABS = [['tasks', 'Tasks'], ['rem', 'Remind'], ['files', 'Files']];
const of = (k) => S.items.filter((i) => i.kind === k);
const byId = (id) => S.items.find((i) => i.id === id);
const fileOf = (id) => S.files.find((f) => f.id === id);
let root, els = {}, q = Promise.resolve(), raf = 0, sheets = [];

// the offline copy is per account, so a shared phone never shows one student's room to the next
let UID = '';
const cache = () => { if (UID) try { localStorage.setItem('pl_todo_cache:' + UID, JSON.stringify({ items: S.items, files: S.files })); } catch {} };
const render = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(draw); };
function toast(msg) {
  const t = h('div', { class: 'toast', role: 'status' }, msg); root.append(t);
  requestAnimationFrame(() => t.classList.add('on'));
  setTimeout(() => { t.classList.remove('on'); setTimeout(() => t.remove(), 400); }, 2600);
}
const fail = (e) => toast(e.status === 401 ? 'Sign in again to sync' : e.message === 'too-big' ? 'That file is over 10 MB' : e.message === 'too-many-files' ? 'File limit reached. Delete one first' : e.message === 'rate' ? 'That’s a lot of files posted today. Try again tomorrow' : e.message === 'full' ? 'Your To-Do is full. Delete some finished items' : 'Couldn’t save that. Check your connection');
// the last copy the server confirmed, per row: a refusal puts that back instead of a guess about it
const SRV = new Map();
const seed = (items) => { SRV.clear(); for (const it of items || []) SRV.set(it.id, JSON.stringify(it)); };
const back = (was) => { try { return JSON.parse(was) } catch { return null } };
// a tap moves the list, the request follows, a refusal puts the row back where it was and says why
function put(it) {
  // 6.7.1 — the row a finger tapped may have been DRAWN from the cached copy: show() paints localStorage first
  // and then replaces every object in S.items with the server's. A handler that closed over the cached object
  // was therefore mutating something nothing on screen reads any more, and the tap looked like it did nothing.
  // Re-anchor on the live row by id before anything is written.
  const live = byId(it.id);
  if (live && live !== it) { Object.assign(live, { title: it.title, body: it.body, due: it.due, done: it.done, meta: it.meta }); it = live }
  it.updated = Date.now(); cache(); render();
  const stamp = it.updated, was = SRV.get(it.id);
  const send = () => BE.put(it);
  q = q.then(send)
    // a dropped connection is not a refusal: one retry, then let the revert path below decide
    .catch((e) => (e && e.status ? Promise.reject(e) : new Promise((r) => setTimeout(r, 1200)).then(send)))
    .then(() => SRV.set(it.id, JSON.stringify(it)))
    .catch((e) => {
      // the finger may have changed the row again while this was out, and putting the old copy back would undo
      // that change too: only the row that is still exactly what this request carried is rolled back
      const cur = byId(it.id); if (cur && cur.updated !== stamp) return fail(e);
      const old = was && back(was), i = S.items.findIndex((x) => x.id === it.id);
      if (old) { if (i >= 0) S.items[i] = old; else S.items.unshift(old) }
      else if (i >= 0) S.items.splice(i, 1);      // a row the server never took must not stay
      cache(); render(); fail(e);
    });
}
function drop(id) {
  const i = S.items.findIndex((x) => x.id === id), was = S.items[i];
  S.items = S.items.filter((x) => x.id !== id); cache(); render();
  q = q.then(() => BE.del(id)).then(() => SRV.delete(id)).catch((e) => {
    if (was) S.items.splice(Math.min(i, S.items.length), 0, was);   // back in its old place, not at the top
    cache(); render(); fail(e);
  });
}
const mk = (kind, p = {}) => ({ id: uid(), kind, title: '', body: '', due: null, done: 0, meta: {}, created: Date.now(), updated: Date.now(), ...p });

// ── sheets, fields ───────────────────────────────────────────────────────────────────────────────────────────
/* 6.12.0 — a task is deleted with a tap on a 30px × in the corner of a row, and there was no way back: drop()
   removes the row and the server copy, and the only trace is a toast. Deleting the wrong one meant retyping it.
   Everything destructive in this room goes through here now, so the question is asked once, in one shape. */
function confirmSheet(title, text, okLabel, onOk) {
  const sh = sheet(title,
    h('p', { style: 'margin:0 0 16px;color:var(--mut);line-height:1.5' }, text),
    h('button', { class: 'btn danger', onclick: () => { sh.close(); onOk(); } }, okLabel),
    h('button', { class: 'btn ghost', style: 'margin-top:8px', onclick: () => sh.close() }, 'Keep it'));
  return sh;
}
function askDeleteTask(id, row) {
  const t = byId(id); if (!t) return;
  const title = String(t.title || 'This task');
  confirmSheet('Delete this task?', `“${title}” will be removed for good. There is no undo.`, 'Delete task', () => {
    if (row) { row.style.transition = '.25s'; row.style.opacity = 0; row.style.transform = 'translateX(30px)'; setTimeout(() => drop(id), 220) }
    else drop(id);
    toast('Task deleted');
  });
}

function sheet(title, ...body) {
  const scrim = h('div', { class: 'scrim' });
  const sh = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('div', { class: 'grab' }),
    h('div', { class: 'sh-h' }, h('h2', {}, title), h('span', { class: 'saved', 'data-saved': '' })), ...body);  // no close button: swipe down or tap outside
  sh.close = () => { const i = sheets.indexOf(sh); if (i < 0) return; sheets.splice(i, 1); scrim.classList.remove('on'); sh.classList.remove('on'); sh.onclose?.(); setTimeout(() => { scrim.remove(); sh.remove(); }, 350); };
  scrim.onclick = () => sh.close(); swipeDown(sh, () => sh.close());
  root.append(scrim, sh); sheets.push(sh);
  requestAnimationFrame(() => { scrim.classList.add('on'); sh.classList.add('on'); sh.querySelector('input,textarea')?.focus({ preventScroll: true }); });
  return sh;
}
const fld = (label, input) => h('label', { class: 'fld' }, h('span', {}, label), input);
const inp = (a = {}) => h(a.rows ? 'textarea' : 'input', { class: 'inp', autocomplete: 'off', ...a });
function seg(opts, val, on) {
  const box = h('div', { class: 'seg', role: 'group' });
  opts.forEach(([v, l]) => box.append(h('button', { type: 'button', 'aria-pressed': String(v === val), onclick: () => { val = v; [...box.children].forEach((b, i) => b.setAttribute('aria-pressed', String(opts[i][0] === v))); on(v); } }, l)));
  return box;
}
const sw = (on, fn) => { const b = h('button', { class: 'sw', role: 'switch', 'aria-checked': String(!!on), onclick: () => { const v = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', String(v)); fn(v); } }); return b; };
const quickTimes = (set) => {
  const at = (add, H, M = 0) => { const d = new Date(Date.now() + add * DAY); d.setHours(H, M, 0, 0); return +d; };
  const list = [['In 1 hour', Date.now() + 36e5], ['Tonight 8pm', at(0, 20)], ['Tomorrow 9am', at(1, 9)], ['Monday 9am', (() => { const d = new Date(); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); d.setHours(9, 0, 0, 0); return +d; })()]];
  return h('div', { class: 'quick' }, list.filter(([, t]) => t > Date.now()).map(([l, t]) => h('button', { type: 'button', onclick: () => set(t) }, l)));
};

// ── tasks ────────────────────────────────────────────────────────────────────────────────────────────────────
function taskSheet(t) {
  const it = t || mk('task', { meta: { pri: 0, tag: null } });
  let pri = it.meta.pri || 0;
  const title = inp({ placeholder: 'What needs doing?', value: it.title, maxlength: 200 });
  const date = inp({ type: 'date', value: it.due ? local(it.due).slice(0, 10) : '' });
  const time = inp({ type: 'time', value: it.due && !isEod(it.due) ? local(it.due).slice(11) : '' });
  const tag = inp({ placeholder: 'e.g. physics', value: it.meta.tag || '', maxlength: 24 });
  const save = h('button', { class: 'btn', onclick: () => {
    if (!title.value.trim()) return title.focus();
    it.title = title.value.trim();
    it.due = date.value ? +new Date(date.value + 'T' + (time.value || '23:59')) : null;
    it.meta = { pri, tag: tag.value.trim().replace(/^#/, '').replace(/[^\w-]/g, '').toLowerCase() || null };
    if (!t) S.items.unshift(it); put(it); sh.close();
  } }, t ? 'Save' : 'Add task');
  const sh = sheet(t ? 'Edit task' : 'New task', fld('Task', title), h('div', { class: 'two' }, fld('Due date', date), fld('Time (optional)', time)),
    fld('Priority', seg([[0, 'Normal'], [1, 'Medium'], [2, 'High']], pri, (v) => (pri = v))), fld('Tag', tag), save,
    t && h('button', { class: 'btn danger', onclick: () => { sh.close(); askDeleteTask(it.id, null); } }, 'Delete'));
  title.addEventListener('keydown', (e) => e.key === 'Enter' && save.click());
}
function taskGroups() {
  const n = Date.now(), a = sod(n), b = a + DAY, open = of('task').filter((t) => !t.done);
  const srt = (x, y) => (x.due ?? 9e15) - (y.due ?? 9e15) || (y.meta.pri || 0) - (x.meta.pri || 0) || y.created - x.created;
  const g = [['over', 'Overdue', open.filter((t) => t.due && t.due < n && !(isEod(t.due) && t.due > a)).sort(srt)]];
  const used = new Set(g[0][2]);
  const rest = open.filter((t) => !used.has(t));
  g.push(['today', 'Today', rest.filter((t) => t.due && t.due < b).sort(srt)], ['soon', 'Upcoming', rest.filter((t) => t.due && t.due >= b).sort(srt)], ['any', 'Anytime', rest.filter((t) => !t.due).sort(srt)]);
  const done = of('task').filter((t) => t.done).sort((x, y) => y.updated - x.updated);
  return { g, done };
}
function taskMeta(t) {
  const m = [], n = Date.now();
  if (t.due) m.push(h('span', { class: 'chip ' + (t.due < n && !(isEod(t.due) && t.due > sod(n)) && !t.done ? 'bad' : '') }, ic('clock', 12), when(t.due)));
  if (t.meta.tag) m.push(h('span', { class: 'chip acc' }, '#' + t.meta.tag));
  if (t.meta.pri === 2) m.push(h('span', { class: 'chip bad' }, 'High')); else if (t.meta.pri === 1) m.push(h('span', { class: 'chip warn' }, 'Medium'));
  return m;
}
function drawTasks() {
  const { g, done } = taskGroups(), entries = [];
  const sigT = (t) => [t.title, t.due, t.done, t.meta.pri, t.meta.tag, Math.floor(Date.now() / 6e4), S.tSelOn ? 1 : 0, S.tSel.has(t.id) ? 1 : 0].join('|');
  for (const [k, label, list] of g) if (list.length) {
    entries.push({ k: 'h:' + k, kind: 'h', label, bad: k === 'over', s: label + list.length });
    list.forEach((t) => entries.push({ k: t.id, kind: 't', t, s: sigT(t) }));
  }
  if (done.length) {
    entries.push({ k: 'h:done', kind: 'h', label: `Completed · ${done.length}`, toggle: true, s: 'd' + done.length + S.showDone });
    if (S.showDone) done.forEach((t) => entries.push({ k: t.id, kind: 't', t, s: sigT(t) }));
  }
  sync(els.taskList, entries, (e) => {
    if (e.kind === 'h') return h('div', { class: 'gh' });
    const chk = h('button', { class: 'chk', 'aria-label': 'Complete' }, h('span', { html: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>' }));
    const row = h('div', { class: 'row' }, chk, h('div', { class: 'main' }, h('div', { class: 't' }), h('div', { class: 'm' })), h('button', { class: 'x', 'aria-label': 'Delete task' }, ic('x', 16)));
    row._chk = chk; row._t = row.querySelector('.t'); row._m = row.querySelector('.m');
    holdToSelect(row, () => { if (!S.tSelOn) { S.tSelOn = true; S.tSel.clear(); } S.tSel.add(row._id); render(); });
    chk.onclick = () => {
      if (S.tSelOn) return pickTask(row._id, row);
      const t = byId(row._id); t.done = t.done ? 0 : 1; row.classList.toggle('done', !!t.done); setTimeout(() => put(t), t.done ? 420 : 0);
    };
    row.querySelector('.main').onclick = () => (S.tSelOn ? pickTask(row._id, row) : taskSheet(byId(row._id)));
    row.querySelector('.x').onclick = () => askDeleteTask(row._id, row);
    return row;
  }, (el, e) => {
    if (e.kind === 'h') { el.className = 'gh' + (e.bad ? ' bad' : ''); el.replaceChildren(...[h('span', {}, e.label), e.toggle && h('button', { onclick: () => { S.showDone = !S.showDone; render(); } }, S.showDone ? 'Hide' : 'Show')].filter(Boolean)); return; }
    const t = e.t; el._id = t.id; el.classList.toggle('done', !!t.done);
    el.classList.toggle('picked', !!(S.tSelOn && S.tSel.has(t.id)));
    el.classList.toggle('selmode', !!S.tSelOn);
    if (el._chk) { el._chk.classList.toggle('on', !!(S.tSelOn && S.tSel.has(t.id))); el._chk.setAttribute('aria-label', S.tSelOn ? (S.tSel.has(t.id) ? 'Deselect task' : 'Select task') : 'Complete'); }
    const xb = el.querySelector('.x'); if (xb) xb.hidden = !!S.tSelOn;
    el._chk.className = 'chk' + (t.meta.pri ? ' p' + t.meta.pri : '') + (S.tSelOn && S.tSel.has(t.id) ? ' on' : ''); el._t.textContent = t.title; el._m.replaceChildren(...taskMeta(t));
  });
  const none = !of('task').length;
  els.taskEmpty.hidden = !none;
  const p = parseQuick(els.dockIn.value), chips = [];
  if (p.due) chips.push(h('span', { class: 'chip acc' }, ic('clock', 12), when(p.due)));
  if (p.tag) chips.push(h('span', { class: 'chip acc' }, '#' + p.tag));
  if (p.pri) chips.push(h('span', { class: 'chip ' + (p.pri > 1 ? 'bad' : 'warn') }, p.pri > 1 ? 'High' : 'Medium'));
  els.prev.replaceChildren(...chips); els.addBtn.disabled = !p.title;
}
function addQuick() {
  const p = parseQuick(els.dockIn.value); if (!p.title) return;
  const t = mk('task', { title: p.title, due: p.due, meta: { pri: p.pri, tag: p.tag } });
  S.items.unshift(t); els.dockIn.value = ''; put(t);
}

// ── reminders ────────────────────────────────────────────────────────────────────────────────────────────────
function remSheet() {
  let due = Date.now() + 36e5, fileId = null, auto = false;
  const title = inp({ placeholder: 'Remind me to…', maxlength: 200 });
  const dt = inp({ type: 'datetime-local', value: local(due) }); dt.oninput = () => (due = +new Date(dt.value));
  const files = S.files.filter(postable);
  const chips = h('div', { class: 'quick' });
  const drawChips = () => chips.replaceChildren(...files.map((f) => h('button', { type: 'button', style: f.id === fileId ? 'background:var(--acc);color:var(--acc-ink)' : '', onclick: () => { fileId = fileId === f.id ? null : f.id; drawChips(); autoRow.hidden = !(fileId && postable(fileOf(fileId) || {}) && S.group); } }, f.name.length > 22 ? f.name.slice(0, 20) + '…' : f.name)));
  drawChips();
  const autoRow = h('div', { class: 'opt', hidden: true }, h('span', {}, 'Also post it to my class group', h('small', {}, 'Sent as a print job when the reminder fires')), sw(false, (v) => (auto = v)));
  const go = h('button', { class: 'btn', onclick: async () => {
    if (!title.value.trim() || !(due > 0)) return title.focus();
    if (go.disabled) return; go.disabled = true;   // a second tap while the copy is staging made two reminders
    if (auto && fileId) try { await stage(fileOf(fileId), due); } catch (e) { go.disabled = false; return toast(e.message); }
    const r = mk('reminder', { title: title.value.trim(), due, meta: { fired: 0, fileId } }); S.items.unshift(r); put(r);
    if (auto && fileId) { const rule = ruleItem({ trigger: 'at', fileId, due, title: r.title }); S.items.unshift(rule); put(rule); }
    Notify.ask(); sh.close();
  } }, 'Set reminder');
  const sh = sheet('New reminder', fld('What', title), fld('When', dt), quickTimes((t) => { due = t; dt.value = local(t); }),
    files.length ? h('div', { style: 'margin-top:16px' }, fld('Attach a file (optional)', chips), autoRow) : null, h('p', { style: 'margin:10px 0 6px;font-size:13px;color:var(--muted)' }, 'Rings even when PrintLoop is closed, if notifications are on. Posting a file to the group happens on time even when it\u2019s closed.'), go);
  title.addEventListener('keydown', (e) => e.key === 'Enter' && go.click());
}
const Notify = {
  ask() { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().then(render); },
  async show(title, body) {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    try { const reg = await navigator.serviceWorker?.ready; reg?.showNotification ? reg.showNotification(title, { body, tag: 'pl-' + title, icon: undefined }) : new Notification(title, { body }); } catch { try { new Notification(title, { body }); } catch {} }
  },
};
function drawRem() {
  const n = Date.now(), all = of('reminder'), live = all.filter((r) => !r.done).sort((a, b) => a.due - b.due), past = all.filter((r) => r.done).sort((a, b) => b.due - a.due).slice(0, 12);
  const entries = [];
  live.forEach((r) => entries.push({ k: r.id, r, s: [r.title, r.due, r.done, r.meta.fileId, r.due <= n, S.files.length].join('|') }));
  if (past.length) entries.push({ k: 'h:past', kind: 'h', s: 'p' + past.length + S.showPast });
  if (S.showPast) past.forEach((r) => entries.push({ k: r.id, r, s: [r.title, r.done, 'past'].join('|') }));
  sync(els.remList, entries, (e) => (e.kind === 'h' ? h('div', { class: 'gh' }) : h('div', { class: 'row rem' })), (el, e) => {
    if (e.kind === 'h') { el.replaceChildren(h('span', {}, 'Earlier'), h('button', { onclick: () => { S.showPast = !S.showPast; render(); } }, S.showPast ? 'Hide' : 'Show')); return; }
    const r = e.r, isDue = !r.done && r.due <= Date.now(), f = r.meta.fileId && fileOf(r.meta.fileId);
    el.className = 'row rem' + (isDue ? ' due' : '') + (r.done ? ' done' : ''); el._id = r.id;
    const d = new Date(r.due), tm = clock(r.due).split(' ');
    el.replaceChildren(
      h('div', { class: 'when' }, h('b', {}, tm[0]), h('small', {}, (tm[1] || '') + ' · ' + (dayName(r.due).slice(0, 3)))),
      h('div', { class: 'main', style: 'cursor:default' }, h('div', { class: 't' }, r.title),
        h('div', { class: 'm' }, f && h('span', { class: 'chip acc' }, ic('file', 12), f.name.length > 24 ? f.name.slice(0, 22) + '…' : f.name), !r.done && !isDue && h('span', { class: 'chip' }, ic('bell', 12), dayName(r.due) === 'Today' ? 'Today' : when(r.due).replace(/,.*/, ''))),
        isDue && h('div', { class: 'acts' },
          h('button', { class: 'pill', onclick: () => { r.due = Date.now() + 6e5; r.meta.fired = 0; put(r); } }, 'Snooze 10m'),
          h('button', { class: 'pill acc', onclick: () => { r.done = 1; put(r); } }, 'Done'))),
      h('button', { class: 'x', 'aria-label': 'Delete reminder', onclick: () => drop(r.id) }, ic('x', 16)));
  });
  els.remEmpty.hidden = all.length > 0;
  els.remBanner.hidden = !('Notification' in window) || Notification.permission !== 'default' || !all.length;
}
function tick() {
  const n = Date.now();
  for (const r of of('reminder')) if (!r.done && !r.meta.fired && r.due <= n) { r.meta.fired = 1; put(r); Notify.show(r.title, 'Reminder'); if (root.offsetParent) toast('⏰ ' + r.title); }
  for (const r of of('rule')) if (!r.done && r.meta.on && r.due <= n && !tick.busy?.has(r.id)) {
    (tick.busy ||= new Set()).add(r.id);
    BE.fire(r.id).then((o) => { const c = byId(r.id) || r; c.done = 1; c.meta.state = o.state; c.meta.err = o.error || null; cache(); render(); if (o.state === 'sent') toast('Posted to your group'); })
      // 7.36.2 — the one 409 this route sends is `too-early` (the phone's clock is ahead of the server's by under a
      // minute), and the old `if (e.status !== 409)` kept the id in `busy` for exactly that case: one early attempt
      // and the automation never fired again in this tab. The only non-transient answer, `already-fired`, comes back
      // 200 and marks the rule done, so every error here is worth retrying — a minute later, not every 15 s.
      .catch((e) => { tick.busy.delete(r.id); if (e.status === 409) r.due = Math.max(r.due, Date.now() + 60000); });
  }
}

// ── files ────────────────────────────────────────────────────────────────────────────────────────────────────
async function addFiles(list) {
  if (!LOCAL) { try { await GD.ensure() } catch (e) { return toast(e.message) } }
  for (const f of [...list]) {
    if (LOCAL && f.size > S.lim.file) { toast(`${f.name} is over ${bytes(S.lim.file)}`); continue; }
    const u = { id: uid(), name: f.name, p: 0 }; S.up.push(u); render();
    const on = (p) => { u.p = p; const b = els.fileList.querySelector(`[data-k="up:${u.id}"] i`); if (b) b.style.width = p * 100 + '%'; };
    try { const row = LOCAL ? await BE.upload(f, on) : await BE.gdrive({ id: await GD.upload(f, on), name: f.name, mime: f.type, size: f.size }); S.files.unshift(row); }
    catch (e) { fail(e); } finally { S.up = S.up.filter((x) => x !== u); cache(); render(); }
  }
}
async function openFile(f) {
  if (f.src === 'drive') return window.open(f.ref, '_blank', 'noopener');
  let blob; try { if (inDrive(f) && !LOCAL) { await GD.ensure(); blob = await GD.get(f.ref); } else blob = await BE.blob(f); } catch (e) { return toast(e.message); }
  const url = URL.createObjectURL(blob);
  // the app's own reader (PDF pages, Word, Excel, text, images), so a file opens here instead of in another app
  let node = null; try { node = await (await import(vq('./preview.js'))).render({ blob, name: f.name, url }); } catch (_) { }
  const v = h('div', { class: 'viewer' }, h('header', {}, h('b', {}, f.name),
    h('a', { class: 'ibtn', href: url, download: f.name, 'aria-label': 'Download' }, ic('dl')), h('button', { class: 'ibtn', 'aria-label': 'Close', onclick: () => { v.classList.remove('on'); setTimeout(() => { v.remove(); URL.revokeObjectURL(url); }, 250); } }, ic('x'))),
    h('div', { class: 'stage' + (node && node.tagName !== 'IMG' ? ' doc' : '') }, node || h('div', { style: 'color:#fff;text-align:center' }, 'No preview for this type. Use the download button.')));
  root.append(v); requestAnimationFrame(() => v.classList.add('on'));
}
// Save a saved file back to the phone. Until now the only way was to open the preview and find the button in
// its header — and a PDF in an iframe does not always offer one.
async function saveFile(f) {
  if (f.src === 'drive') return window.open(f.ref, '_blank', 'noopener'); // a link is only a pointer: Drive hands it over
  let blob;
  try {
    if (inDrive(f) && !LOCAL) { await GD.ensure(); blob = await GD.get(f.ref); }
    else blob = await BE.blob(f);
  } catch (e) { return toast(e.message); }
  const url = URL.createObjectURL(blob), a = h('a', { href: url, download: f.name, style: 'display:none' });
  document.body.append(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000);
  toast('Saving ' + f.name);
}
function postSheet(f) {
  const o = { copies: 1, colour: 0, two: 0, note: '' }, cp = h('b', {}, '1');
  const stepper = h('div', { class: 'step' }, h('button', { onclick: () => { o.copies = Math.max(1, o.copies - 1); cp.textContent = o.copies; } }, '−'), cp, h('button', { onclick: () => { o.copies = Math.min(50, o.copies + 1); cp.textContent = o.copies; } }, '+'));
  const note = inp({ placeholder: 'Optional note for the runner', maxlength: 200 });
  // carrying it yourself is the same post with one more step: the file lands in the feed, then you claim it.
  // Nothing is owed on it — you hand the xerox the money at the counter.
  const send = (carry) => async (ev) => {
    go.disabled = true; goMe.disabled = true;   // either button: a tap on the other one posted the file twice
    o.note = note.value;
    const rule = ruleItem({ trigger: 'at', fileId: f.id, due: Date.now(), ...o, title: 'Post ' + f.name });
    try { await stage(f, Date.now()); } catch (e) { go.disabled = false; goMe.disabled = false; return toast(e.message); }
    S.items.unshift(rule); await q;
    try {
      await BE.put(rule);
      const r = await BE.fire(rule.id);
      rule.done = 1; rule.meta.state = r.state; rule.meta.err = r.error; cache(); render();
      if (r.state !== 'sent') return toast('Couldn’t post: ' + (r.error || r.state));
      if (!carry) return toast('Posted to your group');
      if (!r.jobId) return toast('Posted. Open the feed to carry it.');
      await call2('POST', '/api/jobs/batch', { act: 'take', ids: [r.jobId] });
      toast('Posted \u00b7 in your run');
    } catch (e) { if (!rule.done) { S.items = S.items.filter((x) => x !== rule); cache(); render(); } fail(e); } finally { sh.close(); }   // a rule the server never took would be fired by tick()
  };
  const go = h('button', { class: 'btn', onclick: send(false) }, 'Post to group');
  const goMe = h('button', { class: 'btn ghost', style: 'margin-top:8px', onclick: send(true) }, 'Post and carry it');
  const sh = sheet('Post to group', h('div', { class: 'row', style: 'box-shadow:none;background:var(--bg)' }, h('div', { class: 'fi', style: `--h:${hue(ext(f.name))}` }, ext(f.name).slice(0, 4)), h('div', { class: 'main', style: 'cursor:default' }, h('div', { class: 't' }, f.name), h('div', { class: 'm' }, h('span', { class: 'chip' }, bytes(f.size))))),
    h('div', { class: 'opt' }, 'Copies', stepper), h('div', { class: 'opt' }, 'Colour', sw(0, (v) => (o.colour = v ? 1 : 0))), h('div', { class: 'opt' }, 'Two-sided', sw(0, (v) => (o.two = v ? 1 : 0))), fld('Note', note), go, S.group ? goMe : null);
}
// one bar serves both tabs: same place, same shape, different verbs
function drawTaskBar() {
  if (!els.selbar) return;
  // 8.1.15 — nothing owned the bar on the reminders tab: a files selection left its bar floating over the list,
  // with a Cancel that set S.selOn=false and never hid it. The tab that owns no bar puts it away.
  if (S.tab === 'rem') { els.selbar.hidden = true; return; }
  if (S.tab !== 'tasks') return;
  const n = S.tSel.size;
  els.selbar.hidden = !S.tSelOn;
  if (S.tSelOn) els.selbar.replaceChildren(...[
    h('span', { class: 'seln' }, n ? `${n} selected` : 'Pick tasks'),
    h('button', { class: 'selact', disabled: !n, onclick: bulkTaskDone }, ic('check', 18), 'Done'),
    h('button', { class: 'selact del', disabled: !n, onclick: bulkTaskDelete }, ic('trash', 18), 'Delete'),
    h('button', { class: 'selact', onclick: () => toggleTaskSel(false) }, 'Cancel'),
  ].filter(Boolean));
  if (els.taskSelBtn) els.taskSelBtn.textContent = S.tSelOn ? 'Done' : 'Select';
}
function drawFiles() {
  const entries = [...S.up.map((u) => ({ k: 'up:' + u.id, u, s: 'u' + u.id })), ...S.files.map((f) => ({ k: f.id, f, s: [f.name, f.size, f.src, S.selOn ? 1 : 0, S.sel.has(f.id) ? 1 : 0].join('|') }))];
  sync(els.fileList, entries, () => { const el = h('div', { class: 'row file' }); holdToSelect(el, () => { if (!el._fid) return; if (!S.selOn) { S.selOn = true; S.sel.clear(); } S.sel.add(el._fid); drawFiles(); }); return el; }, (el, e) => {
    if (e.u) { el._fid = ''; el.replaceChildren(h('div', { class: 'fi', style: `--h:${hue(ext(e.u.name))}` }, ext(e.u.name).slice(0, 4)), h('div', { class: 'main', style: 'cursor:default' }, h('div', { class: 't' }, e.u.name), h('div', { class: 'fbar' }, h('i', { style: `width:${e.u.p * 100}%` })))); return; }
    const f = e.f, E = ext(f.name), mode = S.selOn, on = S.sel.has(f.id);
    el._fid = f.id; el.classList.toggle('picked', mode && on);
    const open = () => (mode ? pickFile(f.id) : openFile(f));
    el.replaceChildren(...[
      mode
        ? h('button', { class: 'tick' + (on ? ' on' : ''), 'aria-pressed': String(on), 'aria-label': (on ? 'Deselect ' : 'Select ') + f.name, onclick: () => pickFile(f.id) }, on ? ic('check', 16) : null)
        : h('div', { class: 'fi', style: `--h:${f.src === 'drive' ? 145 : hue(E)}` }, f.src === 'drive' ? ic('drive', 20) : E.slice(0, 4)),
      h('div', { class: 'main', onclick: open }, h('div', { class: 't' }, f.name), h('div', { class: 'm' }, h('span', { class: 'chip' }, f.src === 'drive' ? 'Google Drive link' : inDrive(f) ? 'In your Drive · ' + bytes(f.size) : bytes(f.size)), h('span', { class: 'chip' }, dayName(f.created)))),
      mode ? null : h('button', { class: 'ibtn', 'aria-label': 'Download ' + f.name, title: 'Download', onclick: () => saveFile(f) }, ic('dl', 18)),
      mode || !(postable(f) && S.group) ? null : h('button', { class: 'ibtn', 'aria-label': 'Post to group', onclick: () => postSheet(f) }, ic('send', 18)),
      mode ? null : h('button', { class: 'ibtn del', 'aria-label': 'Delete file', onclick: async () => {
        // a Drive file goes to the Drive bin too when Drive is connected; otherwise it only leaves this list
        if (inDrive(f) && GD.ready()) try { await GD.del(f.ref); } catch (er) { return toast(er.message); }
        const at = S.files.findIndex((x) => x.id === f.id);
        S.files = S.files.filter((x) => x.id !== f.id); cache(); render();
        // the row leaves the list on the tap and comes back in its old place if the server refuses
        try { await BE.rmFile(f.id) } catch (er) { S.files.splice(Math.min(at < 0 ? S.files.length : at, S.files.length), 0, f); cache(); render(); fail(er) } } }, ic('trash', 18)),
    ].filter(Boolean));   // replaceChildren() stringifies a null into "null": drop the gaps
  });
  drawTaskBar();
  // the files bar and the tasks bar share one element: whoever owns the tab writes it, the other leaves it alone
  if (S.tab === 'files') {
  const nSel = S.sel.size;
  els.selbar.hidden = !S.selOn;
  if (!els.selbar.hidden) els.selbar.replaceChildren(...[
    h('span', { class: 'seln' }, nSel ? `${nSel} selected` : 'Pick files'),
    h('button', { class: 'selact', disabled: !nSel, onclick: bulkDownload }, ic('dl', 18), 'Download'),
    S.group ? h('button', { class: 'selact', disabled: !nSel, onclick: () => bulkPost(false) }, ic('send', 18), 'Post') : null,
    S.group ? h('button', { class: 'selact', disabled: !nSel, onclick: () => bulkPost(true) }, ic('bolt', 18), 'To run') : null,
    h('button', { class: 'selact del', disabled: !nSel, onclick: bulkDelete }, ic('trash', 18), 'Delete'),
    h('button', { class: 'selact', onclick: () => toggleSel(false) }, 'Cancel'),
  ].filter(Boolean));
  els.fileCount.textContent = S.files.length ? String(S.files.length) : '';
  els.selBtn.textContent = S.selOn ? 'Done' : 'Select';
  els.selBtn.hidden = !S.files.length;
  }
  els.quota.textContent = LOCAL ? 'Demo · files last until you reload' : 'Files are saved in a PrintLoop folder in your own Google Drive.';
  const on = LOCAL || GD.ready() || GD.linked; // a previous grant is enough to show the drop zone
  els.connect.hidden = on; els.drop.hidden = !on;
}
function loadScript(src) { return new Promise((res, rej) => { if (document.querySelector(`script[src="${src}"]`)) return res(); const s = h('script', { src, async: true, onload: res, onerror: () => rej(new Error('Couldn’t reach Google')) }); document.head.append(s); }); }
async function pickDrive() {
  const { clientId, apiKey } = HOST.google();
  if (!clientId || !apiKey) return linkSheet();
  try {
    await loadScript('https://apis.google.com/js/api.js');
    await new Promise((r) => gapi.load('picker', r));
    await GD.ensure(); const tok = GD.tok;   // the worker's grant, not another Google window
    new google.picker.PickerBuilder().addView(google.picker.ViewId.DOCS).setOAuthToken(tok).setDeveloperKey(apiKey).setCallback(async (d) => {
      if (d.action !== 'picked') return;
      for (const x of d.docs) { try { S.files.unshift(await BE.link({ name: x.name, url: x.url, mime: x.mimeType, size: x.sizeBytes })); } catch (e) { fail(e); } }
      cache(); render();
    }).build().setVisible(true);
  } catch (e) { toast(e.message || 'Couldn’t open Drive'); linkSheet(); }
}
function linkSheet() {
  const name = inp({ placeholder: 'Name, e.g. Unit 3 notes' }), url = inp({ placeholder: 'https://drive.google.com/…', inputmode: 'url' });
  const go = h('button', { class: 'btn', onclick: async () => { if (!name.value.trim() || !/^https:\/\//.test(url.value)) return toast('Add a name and a full https link'); try { S.files.unshift(await BE.link({ name: name.value.trim(), url: url.value.trim() })); cache(); render(); sh.close(); } catch (e) { toast(e.message === 'drive-links-only' ? 'Only Google links for now' : 'Couldn’t add that link'); } } }, 'Add link');
  const sh = sheet('Add from Drive', h('p', { style: 'margin:0 0 14px;color:var(--mut)' }, 'Paste a share link from Google Drive or Docs. It stays in your Drive and opens from here.'), fld('Name', name), fld('Link', url), go);
}

// Hold a row to start selecting, the way a phone's gallery does. A finger that moves is a scroll, not a hold,
// and the click that ends a hold is eaten so it does not open or tick the row a second time.
function holdToSelect(el, start) {
  let t = 0, x = 0, y = 0;
  const stop = () => clearTimeout(t);
  el.addEventListener('pointerdown', (e) => {
    if (e.button || e.target.closest('.x,.ibtn,.tick')) return;
    el._held = 0; x = e.clientX; y = e.clientY; stop();   // iOS sends no click after a hold: clear it here, not only in click
    t = setTimeout(() => { el._held = 1; buzz(20); start(); }, 450);
  });
  el.addEventListener('pointermove', (e) => { if (Math.abs(e.clientX - x) + Math.abs(e.clientY - y) > 10) stop(); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(ev, stop);
  el.addEventListener('click', (e) => { if (el._held) { el._held = 0; e.stopPropagation(); e.preventDefault(); } }, true);
  el.addEventListener('contextmenu', (e) => e.preventDefault());   // Android's long-press menu would cover the bar
}

// ── selection and bulk actions ───────────────────────────────────────────────────────────────────────────────
// Two tabs share one selection model: a Set of ids and a mode flag. Nothing is fetched until an action runs,
// so entering the mode costs nothing on a slow phone.
const pickTask = (id, row) => {
  S.tSel.has(id) ? S.tSel.delete(id) : S.tSel.add(id);
  if (row) { row.classList.toggle('picked', S.tSel.has(id)); if (row._chk) row._chk.classList.toggle('on', S.tSel.has(id)) }
  drawTaskBar();
};
const toggleTaskSel = (v) => { S.tSelOn = v === undefined ? !S.tSelOn : v; S.tSel.clear(); render(); };
async function bulkTaskDone() {
  const ids = [...S.tSel]; if (!ids.length) return toast('Pick a task first');
  let n = 0;
  for (const id of ids) { const t = byId(id); if (!t || t.done) continue; t.done = 1; n++; put(t); }   // put() queues, retries and rolls back a refusal
  toggleTaskSel(false); toast(`${n} done`);
}
function bulkTaskDelete() {
  const ids = [...S.tSel]; if (!ids.length) return toast('Pick a task first');
  const sh = sheet(`Delete ${ids.length} task${ids.length === 1 ? '' : 's'}?`,
    h('p', { style: 'margin:0 0 14px;color:var(--mut)' }, 'They leave your room on every device.'),
    h('button', { class: 'btn', style: 'background:var(--urgent);color:#fff', onclick: async () => {
      sh.close(); for (const id of ids) { try { await drop(id) } catch (_) { } }
      toggleTaskSel(false); toast('Deleted');
    } }, 'Delete'),
    h('button', { class: 'btn ghost', style: 'margin-top:8px', onclick: () => sh.close() }, 'Keep them'));
}
const pickFile = (id) => { S.sel.has(id) ? S.sel.delete(id) : S.sel.add(id); drawFiles(); };
const toggleSel = (v) => { S.selOn = v === undefined ? !S.selOn : v; S.sel.clear(); drawFiles(); };

// A store-only zip, written here rather than pulled from a CDN: the files are PDFs and photos, which are
// already compressed, and an offline-first room should not need the network to get its own files back.
const CRC = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0 } return t })();
const crcOf = (u8) => { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0 };
function zipStore(entries) {
  const enc = new TextEncoder(), parts = [], cd = [];
  const u16 = (n) => [n & 255, (n >> 8) & 255], u32 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
  const d = new Date(), time = u16((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)), date = u16(((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate());
  let off = 0, cdLen = 0;
  for (const e of entries) {
    const name = enc.encode(e.name), crc = crcOf(e.data), n = e.data.length;
    const head = [].concat([0x50, 0x4b, 0x03, 0x04], u16(20), u16(0), u16(0), time, date, u32(crc), u32(n), u32(n), u16(name.length), u16(0));
    parts.push(new Uint8Array(head), name, e.data);
    const rec = [].concat([0x50, 0x4b, 0x01, 0x02], u16(20), u16(20), u16(0), u16(0), time, date, u32(crc), u32(n), u32(n), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(off));
    cd.push(new Uint8Array(rec), name); cdLen += rec.length + name.length;
    off += head.length + name.length + n;
  }
  const end = new Uint8Array([].concat([0x50, 0x4b, 0x05, 0x06], u16(0), u16(0), u16(entries.length), u16(entries.length), u32(cdLen), u32(off), u16(0)));
  return new Blob([...parts, ...cd, end], { type: 'application/zip' });
}
const selFiles = () => S.files.filter((f) => S.sel.has(f.id));
const saveBlob = (blob, name) => {
  const url = URL.createObjectURL(blob), a = h('a', { href: url, download: name, style: 'display:none' });
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(url); a.remove() }, 4000);
};
async function blobOf(f) {
  if (inDrive(f) && !LOCAL) { await GD.ensure(); return GD.get(f.ref) }
  return BE.blob(f);
}
async function bulkDownload() {
  const fs = selFiles(); if (!fs.length) return toast('Pick a file first');
  const links = fs.filter((f) => f.src === 'drive');
  const real = fs.filter((f) => f.src !== 'drive');
  if (!real.length) return toast('Drive links are pointers, not files: open them from the list');
  toast(`Packing ${real.length} file${real.length === 1 ? '' : 's'}…`);
  const entries = [];
  for (const f of real) {
    try { const b = await blobOf(f); entries.push({ name: f.name, data: new Uint8Array(await b.arrayBuffer()) }) }
    catch (e) { toast('Skipped ' + f.name) }
  }
  if (!entries.length) return toast('Couldn’t read those files');
  saveBlob(zipStore(entries), `printloop-${entries.length}-file${entries.length === 1 ? '' : 's'}.zip`);
  toast(`Saved as one zip${links.length ? ` · ${links.length} Drive link${links.length === 1 ? '' : 's'} left out` : ''}`);
}
async function bulkPost(carry) {
  const fs = selFiles().filter(postable);
  if (!fs.length) return toast('Nothing in that selection can be posted');
  let ok = 0, bad = 0;
  for (const f of fs) {
    let rule;
    try {
      await stage(f, Date.now());
      rule = ruleItem({ trigger: 'at', fileId: f.id, due: Date.now(), copies: 1, title: 'Post ' + f.name });
      S.items.unshift(rule); await q;
      await BE.put(rule);
      const r = await BE.fire(rule.id);
      rule.done = 1; rule.meta.state = r.state; rule.meta.err = r.error || null;
      if (r.state !== 'sent') { bad++; continue }
      ok++;
      if (carry && r.jobId) { try { await call2('POST', '/api/jobs/batch', { act: 'take', ids: [r.jobId] }) } catch (_) { } }
    } catch (e) { bad++; if (rule && !rule.done) S.items = S.items.filter((x) => x !== rule) }   // else tick() would fire it later
  }
  cache(); toggleSel(false); render();
  toast(bad ? `${ok} posted · ${bad} failed` : `${ok} posted${carry ? ' · in your run' : ' to your group'}`);
}
function bulkDelete() {
  const fs = selFiles(); if (!fs.length) return toast('Pick a file first');
  const sh = sheet(`Delete ${fs.length} file${fs.length === 1 ? '' : 's'}?`,
    h('p', { style: 'margin:0 0 14px;color:var(--mut)' }, 'They leave your room. Anything in your own Drive goes to the Drive bin as well.'),
    h('button', { class: 'btn', style: 'background:var(--urgent);color:#fff', onclick: async () => {
      sh.close();
      const ids = new Set(fs.map((f) => f.id));
      S.files = S.files.filter((x) => !ids.has(x.id)); cache(); toggleSel(false); render();   // gone on the tap
      const left = [];
      for (const f of fs) {
        if (inDrive(f) && GD.ready()) try { await GD.del(f.ref) } catch (e) { }
        try { await BE.rmFile(f.id) } catch (e) { left.push(f) }
      }
      if (left.length) { S.files = [...left, ...S.files]; cache(); render(); return toast(`Couldn’t delete ${left.length}`) }
      toast('Deleted');
    } }, 'Delete'),
    h('button', { class: 'btn ghost', style: 'margin-top:8px', onclick: () => sh.close() }, 'Keep them'));
}

// ── automations ──────────────────────────────────────────────────────────────────────────────────────────────
const ruleItem = ({ trigger, taskId = null, fileId, due, copies = 1, colour = 0, two = 0, note = '', title = '' }) =>
  mk('rule', { title, due, meta: { trigger, taskId, fileId, copies, colour, two, note, on: 1, state: 'wait', err: null, jobId: null } });
function ruleSheet() {
  if (!S.group) return toast('Join a class group to use automations');
  const files = S.files.filter(postable);
  if (!files.length) { toast('Add a file first. Automations post files from your room'); S.tab = 'files'; return render(); }
  const tasks = of('task').filter((t) => !t.done && t.due && t.due > Date.now() + 6e4);
  const o = { trigger: 'at', fileId: files[0].id, taskId: tasks[0]?.id || null, due: Date.now() + 36e5, copies: 1, colour: 0, two: 0, note: '' };
  const dt = inp({ type: 'datetime-local', value: local(o.due) }); dt.oninput = () => (o.due = +new Date(dt.value));
  const at = h('div', {}, fld('At', dt), quickTimes((t) => { o.due = t; dt.value = local(t); }));
  const tsel = h('select', { class: 'inp' }, tasks.map((t) => h('option', { value: t.id }, `${t.title} · ${when(t.due)}`))); tsel.onchange = () => (o.taskId = tsel.value);
  const onTask = h('div', { hidden: true }, fld('Task', tsel), h('p', { style: 'margin:-6px 0 14px;color:var(--mut);font-size:13px' }, 'Skipped automatically if you finish the task before it’s due.'));
  const fsel = h('select', { class: 'inp' }, files.map((f) => h('option', { value: f.id }, f.name))); fsel.onchange = () => (o.fileId = fsel.value);
  const cp = h('b', {}, '1'), step = h('div', { class: 'step' }, h('button', { onclick: () => { o.copies = Math.max(1, o.copies - 1); cp.textContent = o.copies; } }, '−'), cp, h('button', { onclick: () => { o.copies = Math.min(50, o.copies + 1); cp.textContent = o.copies; } }, '+'));
  const note = inp({ placeholder: 'Optional note for the runner', maxlength: 200 });
  const go = h('button', { class: 'btn', onclick: async () => {
    if (o.trigger === 'task') { const t = byId(o.taskId); if (!t) return toast('Pick a task with a due date'); o.due = t.due; }
    if (!(o.due > Date.now() + 3e4)) return toast('Pick a time in the future');
    // shortcut: the copy is kept until a day after this time; a task moved later than that fails with not-staged. Upgrade: re-stage when the task's due changes.
    try { go.disabled = true; await stage(fileOf(o.fileId), o.due); } catch (e) { go.disabled = false; return toast(e.message); }
    const r = ruleItem({ ...o, note: note.value, title: 'Post ' + fileOf(o.fileId).name }); S.items.unshift(r); put(r); Notify.ask(); sh.close();
  } }, 'Create automation');
  const sh = sheet('New automation', h('p', { style: 'margin:0 0 14px;color:var(--mut)' }, 'Post a file to your class group as a print job, automatically.'),
    fld('When', seg([['at', 'At a time'], ['task', 'Task is due']], 'at', (v) => { o.trigger = v; at.hidden = v !== 'at'; onTask.hidden = v !== 'task'; if (v === 'task' && !tasks.length) toast('You need an open task with a due date'); })),
    at, onTask, fld('Then post', fsel), h('div', { class: 'opt' }, 'Copies', step), h('div', { class: 'opt' }, 'Colour', sw(0, (v) => (o.colour = v ? 1 : 0))), h('div', { class: 'opt' }, 'Two-sided', sw(0, (v) => (o.two = v ? 1 : 0))), fld('Note', note), go);
}
function drawAuto() {
  const rules = of('rule').sort((a, b) => a.done - b.done || a.due - b.due);
  sync(els.ruleList, rules.map((r) => ({ k: r.id, r, s: [r.due, r.done, r.meta.on, r.meta.state, r.meta.err, S.files.length, S.items.length].join('|') })), () => h('div', { class: 'row rule' }), (el, e) => {
    const r = e.r, m = r.meta, f = fileOf(m.fileId), t = m.taskId && byId(m.taskId), st = m.state;
    const label = st === 'sent' ? 'Posted to your group' : st === 'skip' ? 'Skipped' : st === 'fail' ? 'Failed: ' + ({ 'no-group': 'you’re not in a group', 'file-missing': 'file was deleted', 'drive-link': 'Drive links can’t be printed' }[m.err] || m.err || 'unknown') : m.on ? 'Waiting · ' + when(r.due) : 'Paused';
    el.replaceChildren(
      h('div', { class: 'line' }, h('span', { class: 'k' }, 'WHEN'), h('span', {}, m.trigger === 'task' ? `“${t ? t.title : 'a task'}” is due · ${when(r.due)}` : when(r.due))),
      h('div', { class: 'line' }, h('span', { class: 'k' }, 'THEN'), h('span', {}, `Post “${f ? f.name : 'a deleted file'}” to my group`)),
      h('div', { class: 'm', style: 'margin:8px 0 0 52px' }, h('span', { class: 'chip' }, '×' + m.copies), h('span', { class: 'chip' }, m.colour ? 'Colour' : 'B&W'), m.two ? h('span', { class: 'chip' }, 'Two-sided') : null),
      h('div', { class: 'head' }, h('span', { class: 'dot ' + (st === 'sent' ? 'sent' : st === 'fail' ? 'fail' : m.on && !r.done ? 'wait' : '') }), h('span', { class: 'stt' }, label),
        !r.done && sw(m.on, (v) => { const was = m.on; m.on = v ? 1 : 0; cache(); render(); q = q.then(() => BE.toggle(r.id, v)).catch((e) => { m.on = was; cache(); render(); fail(e); }); }),
        h('button', { class: 'ibtn del', 'aria-label': 'Delete automation', onclick: () => drop(r.id) }, ic('trash', 18))));
  });
  els.autoEmpty.hidden = rules.length > 0;
  const onRules = rules.filter((r) => !r.done && r.meta.on).length;
  els.autoCount.textContent = rules.length ? (onRules ? `${onRules} on` : `${rules.length} paused`) : '';
}

// ── shell ────────────────────────────────────────────────────────────────────────────────────────────────────
function draw() {
  const n = Date.now(), tasks = of('task'), openT = tasks.filter((t) => !t.done), dueT = openT.filter((t) => t.due && t.due <= eod(n)), over = openT.filter((t) => t.due && t.due < sod(n)), a = sod(n);
  const doneToday = tasks.filter((t) => t.done && t.updated >= a).length, den = doneToday + dueT.length, pct = den ? doneToday / den : 0;
  els.sub.textContent = !S.ready ? 'Loading…' : over.length ? `${dueT.length - over.length} due today · ${over.length} overdue` : dueT.length ? `${dueT.length} due today` : openT.length ? `${openT.length} open · nothing due today` : 'All clear';
  els.ringFg.style.strokeDashoffset = 113.1 * (1 - pct); els.ringTxt.textContent = den ? `${doneToday}/${den}` : '✓';
  const live = { tasks: openT.length, rem: of('reminder').filter((r) => !r.done).length, files: S.files.length };
  els.tabs.style.setProperty('--i', TABS.findIndex(([k]) => k === S.tab));
  TABS.forEach(([k], i) => { const b = els.tabs.children[i]; b.setAttribute('aria-selected', String(k === S.tab)); b.querySelector('.n').textContent = live[k] || ''; els.panels[k].hidden = k !== S.tab; });
  els.dock.hidden = S.tab !== 'tasks'; els.fab.hidden = S.tab === 'tasks';
  els.fab.setAttribute('aria-label', { rem: 'New reminder', files: 'Add files' }[S.tab] || 'Add');
  drawTasks(); drawRem(); drawFiles(); drawAuto();
}
// the automations block is noise once it is set up: one tap folds it, and the choice sticks per device
function foldAuto(v, btn) {
  S.autoFold = v;
  try { localStorage.setItem('pl_td_autofold', v ? '1' : '0') } catch (_) { }
  if (els.autoBody) els.autoBody.hidden = v;
  const b = btn || els.autoBody?.parentElement?.querySelector('.sec-fold');
  if (b) b.setAttribute('aria-expanded', String(!v));
}
const empty = (icon, title, text) => h('div', { class: 'empty', hidden: true }, ic(icon, 30), h('b', {}, title), text);
function build(host) {
  root = h('div', { class: 'td', role: 'region', 'aria-label': 'To-Do room' });
  const C = 2 * Math.PI * 18; // r=18 → 113.1
  els.ringFg = sEl('circle', { class: 'fg', cx: 23, cy: 23, r: 18, 'stroke-dasharray': C, 'stroke-dashoffset': C }); els.ringTxt = h('b', {}, '');
  els.sub = h('div', { class: 'td-sub' }, '');
  root.append(h('div', { class: 'wrap td-head' }, h('div', {}, h('h1', {}, 'Your room'), els.sub),
    h('div', { class: 'td-ring' }, sEl('svg', { width: 46, height: 46, viewBox: '0 0 46 46' }, sEl('circle', { class: 'bg', cx: 23, cy: 23, r: 18 }), els.ringFg), els.ringTxt)));
  els.tabs = h('div', { class: 'td-tabs', role: 'tablist' }, TABS.map(([k, l]) => h('button', { role: 'tab', onclick: () => { S.tab = k; render(); els.body.scrollTo({ top: 0 }); } }, l, h('span', { class: 'n' }))));
  els.body = h('div', { class: 'td-body' });
  els.panels = {};
  const panel = (k, ...c) => (els.panels[k] = h('section', { class: 'wrap td-panel', hidden: true }, ...c));
  els.taskList = h('div'); els.taskEmpty = empty('list', 'Nothing here yet', 'Type below. Try “read ch3 tomorrow 5pm #physics !”');
  els.remList = h('div'); els.remEmpty = empty('bell', 'No reminders', 'Tap + to set one. They ring on time \u2014 with notifications on, even with PrintLoop closed.');
  els.remBanner = h('div', { class: 'banner', hidden: true }, h('span', {}, 'Turn on notifications so a reminder reaches you even with PrintLoop closed.'), h('button', { class: 'pill acc', onclick: () => Notify.ask() }, 'Enable'));
  els.fileList = h('div'); els.quota = h('div', { class: 'quota' });
  els.fileCount = h('span', { class: 'sec-n' });
  els.taskCount = h('span', { class: 'sec-n' });
  els.selbar = h('div', { class: 'selbar', hidden: true });
  const pickr = h('input', { type: 'file', multiple: true, hidden: true, onchange: () => { addFiles(pickr.files); pickr.value = ''; } });
  els.drop = h('div', { class: 'drop', tabindex: 0, role: 'button', onclick: () => pickr.click(), onkeydown: (e) => e.key === 'Enter' && pickr.click() }, ic('up', 22), h('b', {}, 'Drop files or tap to upload'), h('span', {}, 'Saved to your Google Drive. Private to you.'));
  // a separate tap: Google's window needs one, and the file picker needs another
  els.connect = h('div', { class: 'drop', tabindex: 0, role: 'button', hidden: true, onclick: () => GD.ensure().then(() => { toast('Google Drive connected'); render(); }).catch((e) => e.message !== 'Connect Google Drive first' && toast(e.message)), onkeydown: (e) => e.key === 'Enter' && e.currentTarget.click() },
    ic('drive', 22), h('b', {}, 'Connect Google Drive'), h('span', {}, 'Your files go in a PrintLoop folder in your own Drive. PrintLoop can only see files it put there.'));
  ['dragenter', 'dragover'].forEach((ev) => els.drop.addEventListener(ev, (e) => { e.preventDefault(); els.drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => els.drop.addEventListener(ev, (e) => { e.preventDefault(); els.drop.classList.remove('over'); }));
  els.drop.addEventListener('drop', (e) => addFiles(e.dataTransfer.files));
  els.ruleList = h('div', { class: 'rules' });
  els.autoEmpty = h('div', { class: 'sec-empty' }, 'Post a file to your group on a schedule, or when a task is due. It keeps running with this page closed.');
  els.autoCount = h('span', { class: 'sec-n' });
  els.dockIn = h('input', { placeholder: 'Add a task…', enterkeyhint: 'done', 'aria-label': 'New task', maxlength: 240, oninput: render, onkeydown: (e) => e.key === 'Enter' && addQuick() });
  panel('tasks',
    h('div', { class: 'sec-h' }, h('div', { class: 'sec-t' }, h('b', {}, 'Tasks'), els.taskCount), els.taskSelBtn = h('button', { class: 'mini', onclick: () => toggleTaskSel() }, 'Select')),
    els.taskList, els.taskEmpty); panel('rem', els.remBanner, els.remList, els.remEmpty);
  panel('files',
    h('section', { class: 'sec' },
      h('div', { class: 'sec-h' },
        h('button', { class: 'sec-fold', 'aria-expanded': 'true', onclick: (e) => foldAuto(!S.autoFold, e.currentTarget) },
          h('span', { class: 'sec-t' }, h('b', {}, 'Automations'), els.autoCount), ic('back', 14)),
        h('button', { class: 'mini', onclick: ruleSheet }, ic('plus', 13), 'New')),
      els.autoBody = h('div', {}, els.ruleList, els.autoEmpty)),
    h('div', { class: 'sec-h' }, h('div', { class: 'sec-t' }, h('b', {}, 'Files'), els.fileCount), els.selBtn = h('button', { class: 'mini', onclick: () => toggleSel() }, 'Select')),
    els.quota,
    els.connect, els.drop,
    h('div', { class: 'btnrow' }, h('button', { class: 'pill', onclick: pickDrive }, ic('drive', 18), 'From Google Drive'), pickr),
    els.fileList);
  els.body.append(...Object.values(els.panels)); root.append(els.tabs, els.body);
  els.addBtn = h('button', { class: 'round', 'aria-label': 'Add task', onclick: addQuick }, ic('up', 20));
  els.prev = h('div', { class: 'prev' });
  els.dock = h('div', { class: 'dock' }, h('div', { class: 'dock-in' }, h('div', { class: 'dock-row' }, els.dockIn, h('button', { class: 'round soft', 'aria-label': 'More options', onclick: () => taskSheet() }, ic('plus', 20)), els.addBtn), els.prev));
  els.fab = h('button', { class: 'fab', hidden: true, onclick: () => ({ rem: remSheet, files: () => (els.drop.hidden ? els.connect : els.drop).click() }[S.tab]?.()) }, ic('plus', 26));
  root.append(els.dock, els.fab, els.selbar);
  try { S.autoFold = localStorage.getItem('pl_td_autofold') === '1' } catch (_) { }
  foldAuto(S.autoFold);
  els.body.addEventListener('dragover', (e) => e.preventDefault()); els.body.addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer.files.length) { S.tab = 'files'; render(); addFiles(e.dataTransfer.files); } });
  host.append(root);
}
// the dock shows and hides this page; mount() puts it in #pgtodo once, show() refreshes it
export function mount(host) {
  if (booted) return;
  init(host);
}
let loadN = 0;
export async function show(tab, who = '') {
  if (!booted) return;
  if (who !== UID) { // another account (or none): drop the last one's room before drawing anything
    UID = who; S.items = []; S.files = []; S.ready = false; GD.load();
    if (!LOCAL && who && !GD.ready()) GD.mint().then(render, () => { });   // connected on another device: no button to tap here
    try { const c = who && JSON.parse(localStorage.getItem('pl_todo_cache:' + who) || '{}'); if (c) { S.items = c.items || []; S.files = c.files || []; } } catch {}
  }
  if (tab) S.tab = tab;
  render();
  const my = ++loadN, t0 = Date.now();
  try {
    await q;   // let taps already on their way land first, or the reply below wipes them from the screen
    const d = await BE.load(); if (who !== UID || my !== loadN) return;
    const mine = S.items.filter((x) => x.updated >= t0);   // made while the request was out: the reply cannot know them
    d.items = [...mine, ...d.items.filter((x) => !mine.some((m) => m.id === x.id))]; S.items = d.items; S.files = d.files; S.lim = d.lim || S.lim; S.group = d.group !== false; seed(S.items); resig(); cache(); }
  catch (e) { if (!S.ready) toast(e.status === 401 ? 'Sign in to open your room' : 'Offline. Showing what\u2019s saved on this device'); }
  S.ready = true; render(); tick();
}
let booted = false;
function init(host) {
  if (booted) return; booted = true;
  /* 6.11.2 — two bugs made this flash unstyled rows on the first tap.
     1. `import.meta.url` carries the `?v=pl-…` the module was imported with, so this asked for `todo.css?v=pl-…`
        while the service worker precaches `todo.css` — two cache keys, so the precached copy was never used.
     2. `build()` ran in the same tick as the link, so the rows painted before the sheet applied.
     The sheet is part of the shell now (index.html) and is found by prefix here; the hidden host is the belt to
     that braces, for a cached shell whose link has not applied yet. */
  const css = new URL('todo.css', import.meta.url); css.search = ''; css.hash = '';
  const href = css.href;
  let link = document.querySelector('link[href*="todo.css"]');
  const sheetReady = link && link.sheet ? Promise.resolve() : new Promise((res) => {
    if (!link) { link = h('link', { rel: 'stylesheet', href }); document.head.append(link) }
    const done = () => res();
    link.addEventListener('load', done, { once: true });
    link.addEventListener('error', done, { once: true });   // offline: show it unstyled rather than not at all
    setTimeout(done, 1500);                                  // never hold the page hostage to a stylesheet
  });
  host.style.visibility = 'hidden';
  sheetReady.then(() => { host.style.visibility = '' });
  try { localStorage.removeItem('pl_todo_cache'); } catch {} // old shared cache, from before it was per account
  build(host);
  document.addEventListener('keydown', (e) => { if (e.key !== 'Escape' || !sheets.length) return; sheets[sheets.length - 1].close(); });
  // only redraw while the dock is actually showing this page
  setInterval(() => { if (root.offsetParent && (S.ready || S.items.length)) { tick(); render(); } }, 15000);
  document.addEventListener('visibilitychange', () => !document.hidden && tick());
}
