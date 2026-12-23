// QR kod ile giriş: tablet ya da bilgisayar kod gösterir, hesabı açık telefon okutup onaylar.
// Koddaki harfler yalnız onaylamaya yarar; oturumu kodu gösteren cihaz, kodda yer almayan gizli anahtarla alır.
(function () {
const { el, button, sheet, toast, confirmBox } = UI;
const PREFIX = 'MFMQR1:';
const is = (v) => String(v || '').trim().toUpperCase().startsWith(PREFIX);
const pretty = (code) => { const c = String(code).toUpperCase().replace(/[^0-9A-Z]/g, ''); return c.slice(0, 4) + '-' + c.slice(4); };
// ekran adları her dilde kendi menü adlarıyla yazılır
const text = (key) => t(key).replace('{sync}', t('sync')).replace('{link}', t('qrLink')).replace('{login}', t('qrLogin'));
const failure = (e) => (e.status === 404 && e.data?.code !== 'srvQrGone' ? t('qrOldServer') : e.message);

// koyu temada da okunsun diye her zaman beyaz zemin ve dört modüllük boşluk
function draw(code) {
  const m = QRMatrix(PREFIX + code), quiet = 4, dot = 8, size = (m.length + quiet * 2) * dot;
  const canvas = el('canvas.qr', { width: size, height: size, role: 'img', 'aria-label': 'QR' });
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, size, size); g.fillStyle = '#000';
  m.forEach((row, y) => row.forEach((dark, x) => { if (dark) g.fillRect((x + quiet) * dot, (y + quiet) * dot, dot, dot); }));
  return canvas;
}

// ---- yeni cihaz (tablet, bilgisayar) ----
function show(done) {
  const url = el('input', { type: 'url', id: 'qr-url', dir: 'ltr', autocomplete: 'url', value: Sync.cfg?.url || (location.protocol === 'https:' && !window.Android ? location.origin : (window.MFM_SERVER || 'https://')) });
  const body = el('div.col.qrbox');
  let round = 0;
  const close = sheet(t('qrLogin'), [window.Android && window.MFM_SERVER ? null : el('label.field', el('span', t('serverUrl')), url), el('button.btn', { id: 'qr-start', onclick: () => start() }, t('qrShow')), body]);
  async function start() {
    const mine = ++round;
    const current = () => mine === round && body.isConnected;
    const end = (msg) => { round++; body.replaceChildren(el('p.warnbox', { id: 'qr-result' }, msg)); };
    body.replaceChildren(el('p.hint', t('loading')));
    let base, r;
    try {
      base = Sync.address(url.value);
      r = await Sync.api('/api/qr/start', {}, 'POST', base, null);
    } catch (e) { if (current()) end(failure(e)); return; }
    if (!current()) return;
    const until = Date.now() + r.expiresIn * 1000, left = el('p.hint');
    body.replaceChildren(el('p', text('qrHow')), draw(r.code), el('p.qrcode', { dir: 'ltr', id: 'qr-code' }, pretty(r.code)), el('p.hint', t('qrWaiting')), left);
    const tick = async () => {
      if (!current()) return;
      let out = null;
      // kısa ağ kesintisinde beklemeye devam edilir
      try { out = await Sync.api('/api/qr/poll', { id: r.id, secret: r.secret }, 'POST', base, null, 10000); } catch (e) { if (!e.network) { if (current()) end(e.message); return; } }
      if (out?.state === 'approved') {
        if (!current()) return drop(base, out.session); // pencere kapatıldıysa oturum kullanılmaz
        return finish(base, out.session, end);
      }
      if (!current()) return;
      if (out?.state === 'denied') return end(t('qrDenied'));
      if (out?.state === 'expired' || Date.now() >= until) return end(t('qrExpired'));
      left.textContent = Math.max(0, Math.ceil((until - Date.now()) / 1000)) + ' s';
      setTimeout(tick, 2000);
    };
    setTimeout(tick, 1500);
  }
  async function finish(base, session, end) {
    // kodu başkası okutmuş olabilir: hangi hesaba bağlanılacağı bu cihazda da onaylatılır
    try {
      if (!await confirmBox(t('qrAccept').replace('{user}', session.username))) { await drop(base, session); return end(t('qrDenied')); }
      if (!await Sync.accept(base, session, false)) return end(t('qrDenied'));
      close(); done?.(); toast(t('qrLinked'));
    } catch (e) { console.warn(e); end(e.message); }
  }
}
const drop = (base, session) => Sync.api('/api/logout', {}, 'POST', base, session.token).catch(() => {});

// ---- hesabı açık telefon ----
const refused = () => (!Sync.cfg?.token ? t('qrNeedLogin') : App.restricted() ? t('noPerm') : '');
function link() {
  if (refused()) return toast(refused());
  const input = el('input', { id: 'qr-input', dir: 'ltr', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: 20, placeholder: 'XXXX-XXXX' });
  const submit = () => { const v = input.value.trim(); if (!v) return; close(); approve(v); };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  const close = sheet(t('qrLink'), [el('p.hint', text('qrLinkHelp')),
    Scan.canRead() ? button(t('qrScan'), async () => { const v = await Scan.read(); if (!v) return; if (!is(v)) return toast(t('qrBadCode')); close(); approve(v); }, 'big', 'scan') : null,
    el('label.field', el('span', t('qrCode')), input), el('button.btn.ghost', { id: 'qr-next', onclick: submit }, t('next'))]);
}
async function approve(raw) {
  if (refused()) return toast(refused());
  const value = String(raw).trim(), code = is(value) ? value.slice(PREFIX.length) : value;
  let info;
  try { info = await Sync.api('/api/qr/info', { qr: code }); } catch (e) { return toast(failure(e)); }
  const otp = info.twofa ? el('input', { id: 'qr-otp', dir: 'ltr', autocomplete: 'one-time-code', maxlength: 20 }) : null;
  const err = el('p.error');
  let busy = false;
  const send = async (allow) => {
    if (busy) return; busy = true; err.textContent = '';
    try {
      await Sync.api(allow ? '/api/qr/approve' : '/api/qr/deny', { qr: code, code: otp?.value });
      close(); toast(t(allow ? 'qrLinked' : 'qrDenied'));
    } catch (e) { err.textContent = e.data?.needCode ? t(otp?.value ? 'codeWrong' : 'codeNeeded') : e.message; } finally { busy = false; }
  };
  const row = (label, v) => el('div.kv', el('span', label), el('b', { dir: 'auto' }, v));
  const close = sheet(t('qrLink'), [el('p', t('qrConfirm')),
    el('section.card', { id: 'qr-info' }, row(t('username'), Sync.cfg.username), row(t('qrDevice'), info.device), row(t('qrAddress'), info.ip), row(t('qrCode'), pretty(code))),
    el('p.warnbox', t('qrWarn')), otp ? el('label.field', el('span', t('twoFaCode')), otp) : null, err,
    el('div.actions', el('button.btn.ghost', { id: 'qr-deny', onclick: () => send(false) }, t('qrReject')), el('button.btn', { id: 'qr-allow', onclick: () => send(true) }, t('qrAllow')))]);
}

window.QrLogin = { show, link, approve, is };
})();
