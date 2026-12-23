// Cihaz içi veritabanı (IndexedDB). Tüm kayıtlar bellekte de tutulur; yazma önce diske gider.
(function () {
let idb, byType = new Map(), byIdMap = new Map();
const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const done = (tx) => new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = tx.onabort = () => rej(tx.error); });
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 12));

function index(r) {
  const old = byIdMap.get(r.id);
  if (old && byType.has(old.t)) byType.get(old.t).delete(r.id);
  byIdMap.set(r.id, r);
  if (!r.del) { if (!byType.has(r.t)) byType.set(r.t, new Map()); byType.get(r.t).set(r.id, r); }
}

const DB = {
  uid, onChange: null, user: '',
  async open() {
    const o = indexedDB.open('surudefterim', 1);
    o.onupgradeneeded = () => { o.result.createObjectStore('rec', { keyPath: 'id' }); o.result.createObjectStore('meta'); };
    idb = await req(o);
    byType = new Map(); byIdMap = new Map();
    (await req(idb.transaction('rec').objectStore('rec').getAll())).forEach(index);
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  },
  all: (t) => [...(byType.get(t)?.values() || [])],
  get: (id) => { const r = byIdMap.get(id); return r && !r.del ? r : null; },
  raw: () => [...byIdMap.values()],
  rawGet: (id) => byIdMap.get(id),
  // kayıt listesi tek işlemde yazılır; hata olursa bellek değişmez
  async put(list, { local = true } = {}) {
    const rows = list.map((x) => {
      const r = { ...x };
      if (!r.id) r.id = uid();
      if (local) { const prev = byIdMap.get(r.id); r.u = Math.max(Date.now(), (prev?.u || 0) + 1); r.dirty = 1; r.by = DB.user; }
      return r;
    });
    const tx = idb.transaction('rec', 'readwrite');
    rows.forEach((r) => tx.objectStore('rec').put(r));
    await done(tx);
    rows.forEach(index);
    if (local && DB.onChange) DB.onChange();
    return rows;
  },
  async save(rec) { return (await DB.put([rec]))[0]; },
  async remove(ids) {
    const rows = ids.map((id) => byIdMap.get(id)).filter(Boolean).map((r) => ({ id: r.id, t: r.t, del: 1 }));
    return DB.put(rows);
  },
  async purge(filter) {
    const ids = DB.raw().filter(filter).map((r) => r.id);
    const tx = idb.transaction('rec', 'readwrite');
    ids.forEach((id) => tx.objectStore('rec').delete(id));
    await done(tx);
    ids.forEach((id) => { const r = byIdMap.get(id); byIdMap.delete(id); byType.get(r.t)?.delete(id); });
  },
  async metaGet(k) { return req(idb.transaction('meta').objectStore('meta').get(k)); },
  async metaSet(k, v) { const tx = idb.transaction('meta', 'readwrite'); tx.objectStore('meta').put(v, k); await done(tx); },
  async wipe() {
    const tx = idb.transaction(['rec', 'meta'], 'readwrite');
    tx.objectStore('rec').clear(); tx.objectStore('meta').clear();
    await done(tx); byType = new Map(); byIdMap = new Map();
  }
};
window.DB = DB;
})();
