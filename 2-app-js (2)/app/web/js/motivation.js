// Açılış motivasyon kartı: uygulama açılırken tam ekran bir söz gösterir, yukarı kaydırınca ana sayfa açılır.
// Beğeniler ve eklenen sözler bu cihazda tutulur (localStorage 'mq').
(function () {
const { el } = UI;
const Q = window.MQ;
const PHOTOS = 3; // img/mq/f1.jpg … f3.jpg
const BG = [['#14532d', '#b8540a'], ['#1d6b52', '#c24a2b'], ['#2b6a3f', '#8f6a00'], ['#1f7a4e', '#0b7a7a'], ['#3b5a1e', '#a4521e'], ['#0f3d2a', '#d98a4e']];
const lang = () => I18N.lang;
const base = () => (Q[lang()] ? lang() : 'en');
function load() { try { const v = JSON.parse(localStorage.getItem('mq')) || {}; return { custom: v.custom || [], liked: v.liked || [], off: !!v.off, last: v.last, photo: v.photo }; } catch (e) { return { custom: [], liked: [], off: false }; } }
function save(v) { try { localStorage.setItem('mq', JSON.stringify(v)); } catch (e) { /* depolama kapalı */ } }
function pool() {
  const v = load();
  return [...Q[base()].map((text, i) => ({ id: 'b' + i, text })), ...v.custom.map((c) => ({ id: c.id, text: c.text, mine: true }))];
}
const svg = (d, fill) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', '28'); s.setAttribute('height', '28'); s.setAttribute('fill', fill || 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); s.append(p); return s; };
const HEART = 'M12 21s-7.5-4.6-9.6-9.2C1 8.6 2.9 5 6.2 5c2 0 3.4 1.1 4.1 2.2h3.4C14.4 6.1 15.8 5 17.8 5c3.3 0 5.2 3.6 3.8 6.8C19.5 16.4 12 21 12 21z';
const SHARE = 'M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v13';

async function share(text) {
  const msg = `“${text}”\n— ${t('appName')}`;
  try {
    if (window.Android?.shareText) return window.Android.shareText(msg);
    if (navigator.share) return await navigator.share({ text: msg });
    await navigator.clipboard.writeText(msg); UI.toast(t('mqCopied'));
  } catch (e) { if (e.name !== 'AbortError') UI.toast(t('mqCopied')); }
}

let node = null;
function close(fast) {
  if (!node) return false;
  const n = node; node = null;
  document.removeEventListener('keydown', n._key);
  n.classList.add('gone'); setTimeout(() => n.remove(), fast ? 0 : 320);
  return true;
}
function show() {
  const v = load(), all = pool();
  if (!all.length) return;
  let pick; do { pick = all[Math.floor(Math.random() * all.length)]; } while (all.length > 1 && pick.id === v.last);
  v.last = pick.id; save(v);
  let ph; do { ph = 1 + Math.floor(Math.random() * PHOTOS); } while (PHOTOS > 1 && ph === v.photo); v.photo = ph; save(v);
  const idx = Math.floor(Math.random() * BG.length), [c1, c2] = BG[idx];
  const heart = el('button.mq-btn', { type: 'button', 'aria-label': t('mqLike') }, svg(HEART));
  const setHeart = () => { const on = load().liked.includes(pick.id); heart.classList.toggle('on', on); heart.firstChild.setAttribute('fill', on ? 'currentColor' : 'none'); heart.setAttribute('aria-pressed', String(on)); };
  heart.onclick = () => { const s = load(), i = s.liked.indexOf(pick.id); if (i < 0) s.liked.push(pick.id); else s.liked.splice(i, 1); save(s); setHeart(); heart.classList.remove('pop'); void heart.offsetWidth; heart.classList.add('pop'); };
  setHeart();
  const shareBtn = el('button.mq-btn', { type: 'button', 'aria-label': t('mqShare'), onclick: () => share(pick.text) }, svg(SHARE));
  const len = pick.text.length;
  const card = el('div.mq-card', { role: 'dialog', 'aria-label': t('mqTitle') },
    el('div.mq-top', el('img', { src: 'icons/icon-192.png', alt: '', width: 28, height: 28 }), el('span', t('appName'))),
    el('blockquote.mq-text' + (len > 110 ? '.long' : ''), pick.text),
    pick.mine ? el('p.mq-by', t('mqMine')) : null,
    el('div.mq-actions', heart, shareBtn),
    el('button.mq-go', { type: 'button', onclick: () => leave() }, el('span.mq-chev', '︿'), el('span', t('mqSwipe'))));
  card.style.setProperty('--mq-photo', `url(../img/mq/f${ph}.jpg)`); card.style.setProperty('--mq1', c1); card.style.setProperty('--mq2', c2);
  const wrap = el('div', { id: 'mq' }, card);
  const leave = () => { wrap.style.transition = 'transform .3s ease, opacity .3s'; wrap.style.transform = 'translateY(-100%)'; wrap.style.opacity = '0'; setTimeout(() => close(true), 300); };
  // kaydırma: parmakla birlikte yukarı gider, yeterince kayarsa ana sayfa açılır
  let y0 = null, dy = 0, t0 = 0;
  wrap.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; y0 = e.clientY; dy = 0; t0 = Date.now(); wrap.style.transition = 'none'; wrap.setPointerCapture?.(e.pointerId); });
  wrap.addEventListener('pointermove', (e) => { if (y0 == null) return; dy = Math.min(0, e.clientY - y0); wrap.style.transform = `translateY(${dy}px)`; });
  const up = () => { if (y0 == null) return; const fast = dy < -30 && (Date.now() - t0) < 350; y0 = null; if (dy < -90 || fast) leave(); else { wrap.style.transition = 'transform .25s'; wrap.style.transform = ''; } };
  wrap.addEventListener('pointerup', up); wrap.addEventListener('pointercancel', up);
  wrap.addEventListener('wheel', (e) => { if (e.deltaY > 20) leave(); }, { passive: true });
  wrap._key = (e) => { if (e.key === 'ArrowUp' || e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); leave(); } };
  document.addEventListener('keydown', wrap._key);
  node = wrap; document.body.append(wrap);
}

// ---- Ayarlar kartı ----
function settingsCard() {
  const v = load();
  const add = () => UI.formSheet({ title: t('mqAdd'), fields: [{ k: 'text', label: t('mqText'), type: 'textarea', rows: 4, req: true }], quiet: false,
    async onSave(d) { const text = String(d.text || '').trim().slice(0, 240); if (text.length < 3) throw new Error(t('mqText')); const s = load(); s.custom.push({ id: 'u' + Date.now().toString(36), text }); save(s); } });
  const row = (text, extra) => el('div.mq-row', el('span', text), extra);
  const mine = v.custom.map((c) => row(c.text, el('button.btn.ghost.danger', { type: 'button', onclick: async () => { if (await UI.confirmBox(t('confirmDel'))) { const s = load(); s.custom = s.custom.filter((x) => x.id !== c.id); s.liked = s.liked.filter((x) => x !== c.id); save(s); App.render(); } } }, t('del'))));
  const liked = pool().filter((p) => v.liked.includes(p.id)).map((p) => row(p.text, el('button.btn.ghost', { type: 'button', onclick: () => share(p.text) }, t('mqShare'))));
  return UI.section(t('mqTitle'), null,
    el('label.mq-switch', el('input', { type: 'checkbox', checked: !v.off, id: 'mq-on', onchange: (e) => { const s = load(); s.off = !e.target.checked; save(s); } }), el('span', t('mqShowOpen'))),
    UI.button(t('mqAdd'), add, 'ghost', 'plus'),
    mine.length ? el('div.mq-list', el('h3', t('mqMyList')), mine) : null,
    liked.length ? el('div.mq-list', el('h3', t('mqLikedList') + ` (${liked.length})`), liked) : null);
}
Hooks.settingsCards.unshift(settingsCard);
window.Motivation = { show() { if (!load().off) show(); }, close, share };
})();
