// recents.js — the prints you have already made, kept on this phone.
//
// Most of what a class prints is the same document again: the lab manual, the assignment header, the experiment
// write-up. The app already knew that — the Shop sells header sheets in tens — but printing one twice meant finding
// the file again and filling in five fields. The file was on this phone a minute ago. This keeps the last few, with
// the settings they were printed at, so "print again" is one tap and the sheet opens already filled in.
//
// IndexedDB, not Cache Storage. This is somebody's own paperwork: it has to be deletable from the sheet that shows
// it, it must not be swept by the service worker clearing a cache, and nothing but the person should ever remove it.
//
// Every function here is best-effort and swallows its own failures on purpose. A phone in private mode has no
// IndexedDB, and the consequence of that must be "there is no shelf", never "the print did not post".
const NAME = "pl-recents", STORE = "prints", KEEP = 4, BYTES = 32 * 1048576;

const open = () => new Promise((res, rej) => {
  let r;
  try { r = indexedDB.open(NAME, 1) } catch (e) { return rej(e) }
  r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: "key" }) };
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
  r.onblocked = () => rej(new Error("blocked"));
});

const all = db => new Promise((res, rej) => {
  const q = db.transaction(STORE, "readonly").objectStore(STORE).getAll();
  q.onsuccess = () => res(q.result || []);
  q.onerror = () => rej(q.error);
});

const write = (db, fn) => new Promise((res, rej) => {
  const t = db.transaction(STORE, "readwrite");
  fn(t.objectStore(STORE));
  t.oncomplete = () => res(true);
  t.onerror = () => rej(t.error);
});

// newest first. Always an array: the sheet draws nothing for an empty shelf rather than waiting on a promise.
export async function recents() {
  let db = null;
  try {
    db = await open();
    const rows = await all(db);
    return rows.sort((a, b) => b.at - a.at);
  } catch (_) { return [] }
  finally { try { db?.close() } catch (_) { } }
}

// One entry per document, not per print: the same file name and size replaces the entry it already has, because four
// slots spent on four copies of this week's lab manual is not a shelf.
export async function remember(f) {
  if (!f || !f.file) return [];
  let db = null;
  try {
    db = await open();
    const key = f.name + "|" + (f.file.size || 0);
    const row = {
      key, at: Date.now(), name: f.name, pages: f.pages || 1, colour: !!f.colour, two: !!f.two,
      copies: f.copies || 1, size: f.size || "", note: f.note || "", file: f.file,
    };
    const keep = [row, ...(await all(db)).filter(x => x.key !== key)].slice(0, KEEP);
    // and a byte cap as well as a count: four 20 MB files is 80 MB of somebody's phone. The newest is always kept.
    const out = [];
    let bytes = 0;
    for (const x of keep) {
      const n = (x.file && x.file.size) || 0;
      if (out.length && bytes + n > BYTES) continue;
      bytes += n; out.push(x);
    }
    await write(db, s => { s.clear(); for (const x of out) s.put(x) });
    return out.sort((a, b) => b.at - a.at);
  } catch (_) { return [] }
  finally { try { db?.close() } catch (_) { } }
}

export async function forgetAll() {
  let db = null;
  try { db = await open(); await write(db, s => s.clear()) } catch (_) { }
  finally { try { db?.close() } catch (_) { } }
  return [];
}
