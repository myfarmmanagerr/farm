// Sunucusuz eşitleme: kayıtlar kullanıcının kendi Google Drive hesabındaki gizli uygulama klasörüne (appDataFolder) yazılır.
// Her cihaz yalnız KENDİ dosyasını (farm-<cihaz>.json) yazar, diğer cihazların dosyalarını okur; böylece iki cihaz aynı dosyayı
// ezemez. Çakışmada kayıt bazında son güncelleyen (u) kazanır; silmeler "del" işaretiyle yayılır (sunucu eşitlemesiyle aynı kural).
(function () {
let cfg = null, running = null, failure = null, transport = null;
const PREFIX = 'farm-', MAX_FILE = 20e6;
const empty = (v) => v === undefined || v === null;
const TEXT = ['tag', 'farmTag', 'customer', 'name', 'title', 'date', 'birthDate', 'species', 'sex', 'breed', 'color', 'note', 'category', 'item', 'kind', 'from', 'to', 'dir', 'method', 'unit', 'phone', 'job'];
const NUMBER = ['amount', 'total', 'qty', 'kg', 'liters', 'price', 'paid', 'shares', 'males', 'females'];
const LIST = ['animalIds', 'items', 'fields', 'off'];
// başka cihazdan gelen kayıt bozuksa uygulamaya alınmaz (ekranları bozmasın)
function valid(r) {
  if (!r || typeof r.id !== 'string' || !r.id || r.id.length > 80 || typeof r.t !== 'string' || !D.TYPES.includes(r.t) || !Number.isFinite(r.u)) return false;
  if (r.t === 'settings') return r.id === 'settings';
  if (r.id === 'settings') return false;
  return TEXT.every((k) => empty(r[k]) || typeof r[k] === 'string') && NUMBER.every((k) => empty(r[k]) || r[k] === '' || Number.isFinite(r[k])) && LIST.every((k) => empty(r[k]) || Array.isArray(r[k]));
}
const clean = (r) => { const { dirty, ...x } = r; return x; };

const DriveSync = {
  get error() { return failure ? failure() : ''; },
  get cfg() { return cfg; },
  get active() { return !!cfg?.device; },
  // aktarım: { list(), read(id), write(name, obj, id?) } — Google Drive REST ya da sınama için sahte
  use(t) { transport = t; },
  async init() { cfg = (await DB.metaGet('drive')) || null; },
  async store(next) { cfg = next; await DB.metaSet('drive', cfg); },
  pending: () => DB.raw().filter((r) => r.dirty).length,
  // bu cihazı Drive eşitlemesine bağlar: yereldeki her kayıt bir kez yüklenir
  async connect(account) {
    if (cfg?.device && cfg.account === account) return;
    await DB.put(DB.raw().map((x) => ({ ...x, dirty: 1 })), { local: false });
    await DriveSync.store({ device: DB.uid(), account, seen: {}, pulled: false });
  },
  async disconnect() { await DriveSync.store(null); },
  run() {
    if (!cfg?.device || !transport || !navigator.onLine) return Promise.resolve(null);
    if (!running) running = cycle().finally(() => { running = null; });
    return running;
  }
};

async function cycle() {
  try {
    const own = PREFIX + cfg.device + '.json';
    const files = await transport.list();
    const seen = { ...cfg.seen };
    const first = !cfg.pulled;
    let received = 0, skipped = 0;
    // 1) diğer cihazların dosyalarını oku ve birleştir
    for (const f of files) {
      if (!f.name.startsWith(PREFIX) || f.name === own) continue;
      if (seen[f.id] === f.modifiedTime) continue;
      let doc;
      try { doc = await transport.read(f.id); } catch (e) { if (e.network) throw e; skipped++; continue; }
      if (!doc || !Array.isArray(doc.records)) { skipped++; continue; }
      const apply = [];
      for (const r of doc.records) {
        if (!valid(r)) { skipped++; continue; }
        const cur = DB.rawGet(r.id);
        // yerelde gönderilmemiş değişiklik daha yeniyse o kalır; ilk bağlanmada uzaktaki işletme ayarları üstün gelir
        if (!cur || r.u > cur.u || (first && r.t === 'settings')) apply.push({ ...clean(r), dirty: 0 });
      }
      if (apply.length) { await DB.put(apply, { local: false }); received += apply.length; }
      seen[f.id] = f.modifiedTime;
    }
    // 2) gönderilecek yerel değişiklik varsa kendi dosyamı yeniden yaz (tüm kayıtlar: yeni cihaz da buradan başlayabilir)
    const dirty = DB.raw().filter((r) => r.dirty);
    const mine = files.find((f) => f.name === own);
    let sent = 0;
    if (dirty.length || !mine) {
      const all = DB.raw().map(clean);
      const doc = { v: 1, device: cfg.device, at: new Date().toISOString(), records: all };
      if (JSON.stringify(doc).length > MAX_FILE) throw Object.assign(new Error(t('driveTooBig')), { data: {} });
      const meta = await transport.write(own, doc, mine?.id);
      seen[meta.id] = meta.modifiedTime;
      const flip = [];
      for (const r of dirty) { const cur = DB.rawGet(r.id); if (cur && cur.u === r.u) flip.push({ ...cur, dirty: 0 }); }
      if (flip.length) await DB.put(flip, { local: false });
      sent = dirty.length;
    }
    await DriveSync.store({ ...cfg, seen, pulled: true, last: new Date().toISOString() });
    failure = skipped ? () => `${skipped} ${t('driveSkipped')}` : null;
    return { received, sent, skipped };
  } catch (e) {
    if (e.status === 401 || e.status === 403) failure = () => t('driveAuth');
    else if (e.network) failure = () => t('driveNet');
    else failure = () => e.message || 'Drive';
    return { error: DriveSync.error };
  }
}

// ---- Google Drive REST aktarımı ----
// token(): geçerli bir erişim anahtarı verir (Android/Windows girişi buraya bağlanır)
DriveSync.rest = function (token) {
  const api = 'https://www.googleapis.com';
  const call = async (url, opt = {}) => {
    let res;
    try { res = await fetch(url, { ...opt, headers: { Authorization: 'Bearer ' + await token(), ...(opt.headers || {}) } }); }
    catch (cause) { const e = new Error(t('driveNet')); e.network = true; e.cause = cause; throw e; }
    if (!res.ok) { const e = new Error('Drive HTTP ' + res.status); e.status = res.status; throw e; }
    return res;
  };
  return {
    async list() {
      const out = []; let page = '';
      do {
        const res = await call(`${api}/drive/v3/files?spaces=appDataFolder&pageSize=100&fields=nextPageToken,files(id,name,modifiedTime)${page ? '&pageToken=' + encodeURIComponent(page) : ''}`);
        const j = await res.json(); out.push(...(j.files || [])); page = j.nextPageToken || '';
      } while (page);
      return out;
    },
    async read(id) { return (await call(`${api}/drive/v3/files/${encodeURIComponent(id)}?alt=media`)).json(); },
    async write(name, obj, id) {
      const body = JSON.stringify(obj), fields = 'id,modifiedTime';
      if (id) return (await call(`${api}/upload/drive/v3/files/${encodeURIComponent(id)}?uploadType=media&fields=${fields}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body })).json();
      const b = 'mfm' + DB.uid().replace(/-/g, '');
      const multi = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: ['appDataFolder'] })}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${b}--`;
      return (await call(`${api}/upload/drive/v3/files?uploadType=multipart&fields=${fields}`, { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + b }, body: multi })).json();
    }
  };
};
window.DriveSync = DriveSync;
})();
