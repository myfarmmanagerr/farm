// Çevrimdışı öncelikli eşitleme: bekleyen kayıtlar gönderilir, sunucudaki yenilikler alınır.
(function () {
let cfg = null, running = null;
// son eşitleme hatası: dil değişirse yeni dilde gösterilsin diye metin her seferinde yeniden üretilir
let failure = null;
// sunucu hata anahtarı gönderir; eski sunucunun metni olduğu gibi gösterilir
const message = (out, status) => (out.code && t(out.code) !== out.code ? t(out.code) : out.error || 'HTTP ' + status);
const Sync = {
  get error() { return failure ? failure() : ''; },
  get cfg() { return cfg; },
  async init() { cfg = (await DB.metaGet('sync')) || null; },
  async store(next) { cfg = next; await DB.metaSet('sync', cfg); },
  pending: () => DB.raw().filter((r) => r.dirty).length,
  async api(path, body, method = 'POST', base = cfg?.url, token = cfg?.token, wait = 30000) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), wait);
    try {
      let res;
      try {
        res = await fetch(base + path, { method, signal: ctl.signal, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: method === 'GET' ? undefined : JSON.stringify(body || {}) });
      } catch (cause) { const e = new Error(t('errNetwork')); e.network = true; e.cause = cause; throw e; }
      const out = await res.json().catch(() => ({}));
      if (!res.ok) { const e = new Error(message(out, res.status)); e.status = res.status; e.data = out; throw e; }
      return out;
    } finally { clearTimeout(timer); }
  },
  // sunucu adresi: yalnız HTTPS (bu cihazdaki deneme sunucusu dışında)
  address(url) {
    url = url.trim().replace(/\/+$/, '');
    if (!/^https:\/\//i.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(url)) throw new Error(t('httpsOnly'));
    return url;
  },
  async signIn(url, farmName, username, password, register, code) {
    url = Sync.address(url);
    const r = await Sync.api(register ? '/api/register' : '/api/login', { farmName, username, password, code }, 'POST', url, null);
    return Sync.accept(url, r, register);
  },
  // sunucunun verdiği oturumu bu cihaza bağlar (parola ya da QR ile giriş)
  async accept(url, r, register) {
    const known = await DB.metaGet('farm');
    if (known && known !== r.farmId) {
      if (!await UI.confirmBox(t('otherFarm'))) { await Sync.api('/api/logout', {}, 'POST', url, r.token).catch(() => {}); return false; }
      await DB.purge(() => true);
    } else if (!known && !register && DB.all('animal').length && !await UI.confirmBox(t('mergeLocal'))) {
      await Sync.api('/api/logout', {}, 'POST', url, r.token).catch(() => {}); return false;
    }
    if (known !== r.farmId) await DB.put(DB.raw().map((x) => ({ ...x, dirty: 1 })), { local: false });
    await DB.metaSet('farm', r.farmId);
    await Sync.store({ url, token: r.token, username: r.username, userId: r.userId, role: r.role, farmId: r.farmId, since: 0, limits: r.limits, plan: r.plan, plans: r.plans, nopass: !!r.nopass });
    await Sync.hide();
    await Sync.run();
    window.Plans?.refresh(); // cihazdaki abonelik bu hesaba bağlanır
    return true;
  },
  async hide() { const hidden = D.HIDDEN[cfg?.role] || []; if (hidden.length) await DB.purge((r) => hidden.includes(r.t) && !r.dirty); },
  async signOut() {
    if (cfg?.token) await Sync.api('/api/logout', {}).catch(() => {});
    await Sync.store(null);
  },
  run() {
    if (!cfg?.token || !navigator.onLine) return Promise.resolve(null);
    if (!running) running = cycle().finally(() => { running = null; });
    return running;
  }
};

async function cycle() {
  let rejected = 0, unpaid = 0;
  const tried = new Set();
  try {
    for (let guard = 0; guard < 2000; guard++) {
      // ilk turda yalnız indir: sunucudaki işletme ayarları yereldekine üstün gelir
      const first = !cfg.pulled;
      const batch = []; let size = 0;
      if (!first) for (const r of DB.raw()) {
        if (!r.dirty || tried.has(r.id + r.u) || D.HIDDEN[cfg.role]?.includes(r.t)) continue;
        const n = JSON.stringify(r).length;
        if (batch.length && (batch.length >= 200 || size + n > 2e6)) break;
        const { dirty, ...clean } = r; batch.push(clean); size += n;
      }
      const res = await Sync.api('/api/sync', { since: cfg.since, changes: batch });
      const rej = new Map((res.rejected || []).map((x) => [x.id, x]));
      const apply = [];
      for (const sent of batch) {
        tried.add(sent.id + sent.u);
        const x = rej.get(sent.id), cur = DB.rawGet(sent.id);
        if (!cur || cur.u !== sent.u) continue; // gönderim sırasında değişti: sonraki turda
        if (!x) apply.push({ ...cur, dirty: 0 });
        else {
          rejected++;
          if (x.reason === 'plan') unpaid++;
          // sunucudaki sürüm varsa o geçerli olur; yoksa (ya da paket/sınır engelinde) kayıt cihazda bekler, silinmez
          if (x.record && x.reason !== 'limit' && x.reason !== 'plan') apply.push({ ...x.record, dirty: 0 });
        }
      }
      for (const r of res.changes) {
        const cur = DB.rawGet(r.id);
        if (!cur || !cur.dirty || r.u >= cur.u || (first && r.t === 'settings')) apply.push({ ...r, dirty: 0 });
      }
      await DB.put(apply, { local: false });
      const roleChanged = res.role !== cfg.role;
      await Sync.store({ ...cfg, since: res.seq, role: res.role, limits: res.limits, plan: res.plan, plans: res.plans, last: new Date().toISOString(), pulled: !res.more || cfg.pulled });
      if (roleChanged) { await Sync.hide(); if (!D.HIDDEN[res.role]) await Sync.store({ ...cfg, since: 0, pulled: false }); }
      const more = DB.raw().some((r) => r.dirty && !tried.has(r.id + r.u) && !D.HIDDEN[cfg.role]?.includes(r.t));
      if (!res.more && !first && !more) break;
    }
    failure = unpaid ? () => t('planNoSync') : rejected ? () => `${rejected} ${t('rejected')}` : null;
    return { rejected };
  } catch (e) {
    if (e.status === 401) { await Sync.store({ ...cfg, token: null }); failure = () => t('sessionEnded'); }
    else if (e.network) failure = () => t('errNetwork');
    else if (e.data) failure = () => message(e.data, e.status);
    else failure = () => e.message;
    return { error: Sync.error };
  }
}
window.Sync = Sync;
})();
