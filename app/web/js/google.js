// Google hesabı ile giriş. Google sayfası sistem tarayıcısında açılır; uygulamada görünen kod o sayfada yazılmadan
// hiçbir şey onaylanmaz. Oturumu yalnız isteği başlatan cihaz, gizli anahtarla ve bir kez alır.
(function () {
const { el, button, sheet, toast, confirmBox } = UI;
const pretty = (c) => String(c).toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/^(.{3})/, '$1-');
const failure = (e) => (e.status === 404 && !e.data?.code?.startsWith('srvGoogle') ? t('qrOldServer') : e.message);

// Android uygulaması: cihazdaki Google hesabı doğrudan seçtirilir (tarayıcı ve kod yok); Google'ın imzalı belirteci sunucuya gider.
// Cihazdaki hesap seçici (tek dokunuş). Başarısız olursa kullanıcı "Tarayıcıyla devam et" ile tarayıcılı yönteme geçer
const PREFER_NATIVE = true;
const native = () => PREFER_NATIVE && typeof window.Android?.googleSignIn === 'function';
// {token} | {error} | {unsupported:true} (sunucuda Google kapalı ya da eski sunucu)
async function nativeToken(base) {
  let cfg;
  try { cfg = await Sync.api('/api/google', null, 'GET', base, null, 10000); } catch (e) { return { unsupported: true }; }
  if (!cfg?.enabled || !cfg.clientId) return { unsupported: true };
  return new Promise((resolve) => {
    const timer = setTimeout(() => { window.onGoogleToken = null; resolve({ error: 'timeout' }); }, 180000);
    window.onGoogleToken = (token, err) => { clearTimeout(timer); window.onGoogleToken = null; resolve(token ? { token } : { error: err || 'fail' }); };
    window.Android.googleSignIn(cfg.clientId);
  });
}
function askCode() {
  return new Promise((resolve) => {
    const input = el('input', { id: 'g-otp', autocomplete: 'one-time-code', maxlength: 20, inputmode: 'numeric' });
    let answer = null;
    const close = sheet(t('twoFaCode'), [el('label.field', el('span', t('twoFaCode')), input),
      el('button.btn', { id: 'g-otp-ok', onclick: () => { answer = input.value.trim(); close(); } }, t('gContinue'))]);
    new MutationObserver((_, o) => { if (!input.isConnected) { o.disconnect(); resolve(answer); } }).observe(document.body, { childList: true, subtree: true });
  });
}
// hata gösterir; kullanıcı "Tarayıcıyla devam et"i seçerse true (eski yönteme dönülür)
function nativeError(code) {
  return new Promise((resolve) => {
    let sha = '', browser = false;
    try { sha = window.Android.signingSha1?.() || ''; } catch (e) {}
    const btn = el('button.btn', { id: 'g-browser', onclick: () => { browser = true; close(); } }, t('gBrowser'));
    const close = sheet(t('gSignIn'), [el('p.warnbox', t('gNativeFail').replace('{c}', code)), sha ? el('p.hint', { dir: 'ltr', id: 'g-sha' }, 'SHA-1: ' + sha) : null, btn]);
    new MutationObserver((_, o) => { if (!btn.isConnected) { o.disconnect(); resolve(browser); } }).observe(document.body, { childList: true, subtree: true });
  });
}
// true: işlendi (başarılı ya da kullanıcı vazgeçti); false: yerel giriş yok, eski yönteme dön
async function nativeSignIn(base, farmName, done) {
  const n = await nativeToken(base);
  if (n.unsupported) return false;
  if (!n.token) { if (n.error !== 'cancel') return !await nativeError(n.error); return true; }
  let code = '';
  for (;;) {
    try {
      const r = await Sync.api('/api/google/token', { idToken: n.token, farmName, code }, 'POST', base, null);
      if (await Sync.accept(base, r.session, false)) { done?.(); toast(t('qrLinked')); }
      return true;
    } catch (e) {
      if (!e.data?.needCode) { toast(failure(e)); return true; }
      const c = await askCode();
      if (!c) return true;
      code = c;
    }
  }
}
// oturum açık: yerel belirteçle bağla (link) ya da kimliği onayla (confirm). null: yerel yol yok
async function nativeAuth(mode) {
  if (!native()) return null;
  const n = await nativeToken(Sync.cfg.url);
  if (n.unsupported) return null;
  if (!n.token) { if (n.error !== 'cancel' && await nativeError(n.error)) return null; return { ok: false }; }
  try { return { ok: true, email: (await Sync.api('/api/google/link-token', { idToken: n.token, mode })).email }; } catch (e) { toast(failure(e)); return { ok: false }; }
}

// Android: Google hesabı tarayıcıda seçilir, uygulamaya myfarmmanager://google bağlantısıyla otomatik dönülür (kod yazılmaz).
// Oturumu yalnız hem uygulamadaki gizli anahtarı hem de tarayıcıdan dönen tek kullanımlık değeri bilen alır.
const hasReturn = () => typeof window.Android?.takeGoogleReturn === 'function';
const take = () => { try { const x = window.Android.takeGoogleReturn(); return x ? JSON.parse(x) : null; } catch (e) { return null; } };
const PKEY = 'mfm.gp';
let active = false;
const forget = () => { try { localStorage.removeItem(PKEY); } catch (e) {} };
const reason = (code) => { const m = code && t(code); return m && m !== code ? m : t('qrDenied'); };

function flowReturn({ mode, base, token, farmName, title }) {
  return new Promise((resolve) => {
    let finished = false, busy = false, r = null;
    const body = el('div.col.qrbox');
    const cleanup = () => { active = false; window.onGoogleReturn = resume; document.removeEventListener('visibilitychange', onVisible); forget(); };
    const done = (v) => { if (finished) return; finished = true; cleanup(); close(); resolve(v); };
    const close = sheet(title, body);
    const end = (msg) => { if (finished) return; finished = true; cleanup(); body.replaceChildren(el('p.warnbox', { id: 'g-result' }, msg)); resolve(null); };
    new MutationObserver((_, o) => { if (!body.isConnected) { o.disconnect(); done(null); } }).observe(document.body, { childList: true });
    const onVisible = () => { if (!document.hidden) check(); };
    async function check() {
      if (finished || busy || !r) return;
      const g = take();
      if (!g || g.id !== r.id) return;
      busy = true;
      if (g.e || !g.r) {
        let why = t('qrDenied');
        try { const o = await Sync.api('/api/google/poll', { id: r.id, secret: r.secret }, 'POST', base, null, 10000); if (o?.state === 'denied') why = reason(o.code); } catch (e) {}
        return end(why);
      }
      let code = '';
      for (;;) {
        try {
          const o = await Sync.api('/api/google/complete', { id: r.id, secret: r.secret, result: g.r, code }, 'POST', base, null);
          return done({ email: o.email, session: o.session, id: r.id, secret: r.secret, result: g.r, ret: true });
        } catch (e) {
          if (e.data?.needCode) { const c = await askCode(); if (!c) return end(t('qrDenied')); code = c; continue; }
          return end(failure(e));
        }
      }
    }
    (async () => {
      try {
        r = await Sync.api(mode === 'signin' ? '/api/google/start' : '/api/google/link', mode === 'signin' ? { farmName, ret: 'app' } : { mode, ret: 'app' }, 'POST', base, token);
      } catch (e) { return end(failure(e)); }
      if (!r.ret) { finished = true; cleanup(); close(); return resolve(flow({ mode, base, token, farmName, title, help: t(mode === 'signin' ? 'gHow' : 'gHowLink') })); } // eski sunucu
      active = true; window.onGoogleReturn = check; document.addEventListener('visibilitychange', onVisible);
      const until = Date.now() + r.expiresIn * 1000, left = el('p.hint');
      try { localStorage.setItem(PKEY, JSON.stringify({ id: r.id, secret: r.secret, base, mode, until })); } catch (e) {}
      const open = el('a.btn', { id: 'g-open', href: r.url, target: '_blank', rel: 'noopener noreferrer' }, t('gOpen'));
      body.replaceChildren(el('p', t('gHowNew')), open, el('p.hint', t('gWaitingNew')), left);
      setTimeout(() => { try { open.click(); } catch (e) {} }, 300);
      const tick = async () => {
        if (finished) return;
        if (Date.now() >= until) return end(t('qrExpired'));
        left.textContent = Math.max(0, Math.ceil((until - Date.now()) / 1000)) + ' s';
        if (!busy) {
          try {
            const o = await Sync.api('/api/google/poll', { id: r.id, secret: r.secret }, 'POST', base, null, 10000);
            if (o?.state === 'denied') return end(reason(o.code));
            if (o?.state === 'expired') return end(t('qrExpired'));
            if (o?.state === 'returned') check();
          } catch (e) { if (!e.network) return end(e.message); }
        }
        setTimeout(tick, 2500);
      };
      setTimeout(tick, 2500);
    })();
  });
}
// uygulama arka planda kapanmışsa: tarayıcıdan dönüşte oturum açmayı sürdürür (yalnız oturum açma)
async function resume() {
  if (!hasReturn() || active) return;
  let p = null;
  try { p = JSON.parse(localStorage.getItem(PKEY) || 'null'); } catch (e) {}
  if (!p || Date.now() > p.until) return forget();
  const g = take();
  if (!g || g.id !== p.id || !g.r || p.mode !== 'signin') return;
  forget(); active = true;
  try {
    let code = '';
    for (;;) {
      try {
        const o = await Sync.api('/api/google/complete', { id: p.id, secret: p.secret, result: g.r, code }, 'POST', p.base, null);
        if (await Sync.accept(p.base, o.session, false)) { toast(t('qrLinked')); App.render(); }
        return;
      } catch (e) {
        if (!e.data?.needCode) return toast(failure(e));
        const c = await askCode(); if (!c) return; code = c;
      }
    }
  } finally { active = false; }
}
window.onGoogleReturn = resume;
setTimeout(resume, 1500);
// Android'de dönüşlü yöntem, değilse kodlu yöntem
const run = (o) => (hasReturn() ? flowReturn(o) : flow(o));

// mode: signin | link | confirm. Dönüş: onaylanırsa {email, session?}, aksi halde null (kullanıcı pencereyi kapattı, reddetti ya da süre doldu)
function flow({ mode, base, token, farmName, title, help }) {
  return new Promise((resolve) => {
    let round = 0, finished = false;
    const body = el('div.col.qrbox');
    const done = (v) => { if (finished) return; finished = true; round++; close(); resolve(v); };
    const close = sheet(title, body);
    new MutationObserver((_, o) => { if (!body.isConnected) { o.disconnect(); done(null); } }).observe(document.body, { childList: true });
    const end = (msg) => { round++; finished = true; body.replaceChildren(el('p.warnbox', { id: 'g-result' }, msg)); resolve(null); };
    (async () => {
      let r;
      try {
        r = await Sync.api(mode === 'signin' ? '/api/google/start' : '/api/google/link', mode === 'signin' ? { farmName } : { mode }, 'POST', base, token);
      } catch (e) { return end(failure(e)); }
      const mine = ++round, until = Date.now() + r.expiresIn * 1000, left = el('p.hint');
      body.replaceChildren(el('p', help), el('a.btn', { id: 'g-open', href: r.url, target: '_blank', rel: 'noopener noreferrer' }, t('gOpen')),
        el('p.hint', t('gCodeHint')), el('p.qrcode', { dir: 'ltr', id: 'g-code' }, pretty(r.code)), el('p.hint', t('gWaiting')), left);
      const tick = async () => {
        if (mine !== round || finished) return;
        let out = null;
        try { out = await Sync.api('/api/google/poll', { id: r.id, secret: r.secret }, 'POST', base, null, 10000); } catch (e) { if (!e.network) return end(e.message); }
        if (mine !== round || finished) { if (out?.session) Sync.api('/api/logout', {}, 'POST', base, out.session.token).catch(() => {}); return; }
        if (out?.state === 'approved') { finished = true; round++; close(); return resolve({ email: out.email, session: out.session, id: r.id, secret: r.secret }); }
        if (out?.state === 'denied') return end(t('qrDenied'));
        if (out?.state === 'expired' || Date.now() >= until) return end(t('qrExpired'));
        left.textContent = Math.max(0, Math.ceil((until - Date.now()) / 1000)) + ' s';
        setTimeout(tick, 2000);
      };
      setTimeout(tick, 2000);
    })();
  });
}

// yeni cihaz: Google ile oturum aç
async function completeSignIn(base, farmName, done) {
  if (native() && await nativeSignIn(base, farmName, done)) return;
  const r = await run({ mode: 'signin', base, farmName, title: t('gSignIn'), help: t('gHow') });
  if (!r?.session) return;
  try {
    if (!r.ret && !await confirmBox(t('qrAccept').replace('{user}', r.session.username))) { await Sync.api('/api/logout', {}, 'POST', base, r.session.token).catch(() => {}); return; }
    if (await Sync.accept(base, r.session, false)) { done?.(); toast(t('qrLinked')); }
  } catch (e) { toast(e.message); }
}
async function signIn(done) {
  const known = Sync.cfg?.url || window.MFM_SERVER;
  // sunucu adresi hazırsa soru sormadan doğrudan Google hesabı seçimine geçilir
  if (known && window.Android) return completeSignIn(known, (App.settings().farmName || '').trim(), done);
  const url = el('input', { type: 'url', id: 'g-url', dir: 'ltr', autocomplete: 'url', value: Sync.cfg?.url || (location.protocol === 'https:' && !window.Android ? location.origin : (window.MFM_SERVER || 'https://')) });
  const farm = el('input', { id: 'g-farm', maxlength: 80, value: App.settings().farmName || '' });
  const close = sheet(t('gSignIn'), [el('label.field', el('span', t('serverUrl')), url), el('label.field', el('span', t('farmName')), farm), el('p.hint', t('gNewHint')),
    el('button.btn', { id: 'g-start', onclick: async () => {
      let base;
      try { base = Sync.address(url.value); } catch (e) { return toast(e.message); }
      close();
      await completeSignIn(base, farm.value.trim(), done);
    } }, t('gContinue'))]);
}

// oturum açık: Google hesabını bağla
async function link() {
  if (!Sync.cfg?.token) return toast(t('qrNeedLogin'));
  const nl = await nativeAuth('link');
  if (nl) { if (nl.ok) { toast(t('gLinked').replace('{email}', nl.email)); App.render(); } return; }
  const r = await run({ mode: 'link', base: Sync.cfg.url, token: Sync.cfg.token, title: t('gLink'), help: t('gHowLink') });
  if (!r) return;
  try { await Sync.api('/api/google/finish', { id: r.id, secret: r.secret, result: r.result }); toast(t('gLinked').replace('{email}', r.email)); App.render(); } catch (e) { toast(failure(e)); }
}
async function unlink() {
  if (!await confirmBox(t('gUnlinkAsk'))) return;
  try { await Sync.api('/api/google/unlink', {}); App.render(); } catch (e) { toast(failure(e)); }
}
// parolasız hesapta hassas işlemlerden önce Google ile kimlik onayı
async function reauth() {
  const nl = await nativeAuth('confirm');
  if (nl) return nl.ok;
  const r = await run({ mode: 'confirm', base: Sync.cfg.url, token: Sync.cfg.token, title: t('gReauth'), help: t('gHowLink') });
  if (!r) return false;
  try { await Sync.api('/api/google/finish', { id: r.id, secret: r.secret, result: r.result }); return true; } catch (e) { toast(failure(e)); return false; }
}
// işlemi dener; Google onayı istenirse onay alıp bir kez daha dener
async function guard(action) {
  try { return await action(); } catch (e) {
    if (!e.data?.needGoogle) throw e;
    if (!await reauth()) throw new Error(t('qrDenied'));
    return action();
  }
}
window.Google = { signIn, link, unlink, reauth, guard };
})();
