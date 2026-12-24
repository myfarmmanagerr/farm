// Motivasyon: açılışta tam ekran olumlama kartı + "Motivasyon" bölümü (söz, arka plan fotoğrafı, ses, ayarlar).
// Ayarlar, beğeniler ve eklenen sözler localStorage 'mq' içindedir; fotoğraf ve ses dosyaları cihazdaki IndexedDB 'mfm-mot' içindedir.
(function () {
const { el, button, toast, tabs } = UI;
const Q = window.MQ;
const BUILTIN = [1, 2, 3, 4]; // img/mq/f1.jpg … f4.jpg
const MAX_AUDIO = 8 * 1024 * 1024;
const BG = [['#14532d', '#b8540a'], ['#1d6b52', '#c24a2b'], ['#2b6a3f', '#8f6a00'], ['#1f7a4e', '#0b7a7a'], ['#3b5a1e', '#a4521e'], ['#0f3d2a', '#d98a4e']];
const lang = () => I18N.lang;
const base = () => (Q[lang()] ? lang() : 'en');
const norm = (x) => String(x || '').toLocaleLowerCase(lang()).trim();
const today = () => new Date().toISOString().slice(0, 10);

// ---- kayıt ----
const DEF = { custom: [], liked: [], off: false, mode: 'all', freq: 'always', anim: 'zoom', photosOff: [], cphotos: [], audios: [], audio: {} };
function load() { try { return { ...DEF, ...(JSON.parse(localStorage.getItem('mq')) || {}) }; } catch (e) { return { ...DEF }; } }
function save(v) { try { localStorage.setItem('mq', JSON.stringify(v)); } catch (e) { toast(t('mtTooBig')); } }
const edit = (fn) => { const v = load(); fn(v); save(v); return v; };
const uid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

// ---- IndexedDB: fotoğraf ve ses dosyaları ----
const open = () => new Promise((ok, no) => { const r = indexedDB.open('mfm-mot', 1); r.onupgradeneeded = () => { r.result.createObjectStore('photos', { keyPath: 'id' }); r.result.createObjectStore('audios', { keyPath: 'id' }); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const run = (store, mode, fn) => open().then((db) => new Promise((ok, no) => { const tr = db.transaction(store, mode); const rq = fn(tr.objectStore(store)); tr.oncomplete = () => { ok(rq?.result); db.close(); }; tr.onerror = () => no(tr.error); tr.onabort = () => no(tr.error); }));
const blobGet = (store, id) => run(store, 'readonly', (s) => s.get(id)).then((r) => r?.blob || null);
const blobPut = (store, id, blob) => run(store, 'readwrite', (s) => s.put({ id, blob }));
const blobDel = (store, id) => run(store, 'readwrite', (s) => s.delete(id));

// ---- yardımcılar ----
const svg = (d, fill, size) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size || '28'); s.setAttribute('height', size || '28'); s.setAttribute('fill', fill || 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); s.append(p); return s; };
const HEART = 'M12 21s-7.5-4.6-9.6-9.2C1 8.6 2.9 5 6.2 5c2 0 3.4 1.1 4.1 2.2h3.4C14.4 6.1 15.8 5 17.8 5c3.3 0 5.2 3.6 3.8 6.8C19.5 16.4 12 21 12 21z';
const SHARE = 'M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v13';
const PLAY = 'M7 4l13 8-13 8z';
const STOP = 'M6 6h12v12H6z';
const NOTE = 'M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM21 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z';

function allQuotes() {
  const v = load();
  return [...Q[base()].map((text, i) => ({ id: 'b' + i, text })), ...v.custom.map((c) => ({ id: c.id, text: c.text, mine: true }))];
}
function pool() {
  const v = load(), all = allQuotes();
  const sub = v.mode === 'liked' ? all.filter((q) => v.liked.includes(q.id)) : v.mode === 'mine' ? all.filter((q) => q.mine) : all;
  return sub.length ? sub : all;
}
async function share(text) {
  const msg = `“${text}”\n— ${t('appName')}`;
  try {
    if (window.Android?.shareText) return window.Android.shareText(msg);
    if (navigator.share) return await navigator.share({ text: msg });
    await navigator.clipboard.writeText(msg); toast(t('mqCopied'));
  } catch (e) { if (e.name !== 'AbortError') toast(t('mqCopied')); }
}
function toggleLike(id) { return edit((v) => { const i = v.liked.indexOf(id); if (i < 0) v.liked.push(id); else v.liked.splice(i, 1); }).liked.includes(id); }

// ---- ses çalma (tek seferde bir ses) ----
let player = null;
function stopSound() { if (player) { player.audio.pause(); URL.revokeObjectURL(player.url); player.done?.(); player = null; } }
async function playSound(id, done) {
  if (player?.id === id) return stopSound();
  stopSound();
  const blob = await blobGet('audios', id).catch(() => null);
  if (!blob) return toast(t('mtBadFile'));
  const url = URL.createObjectURL(blob), audio = new Audio(url);
  player = { id, audio, url, done };
  audio.onended = stopSound;
  try { await audio.play(); } catch (e) { stopSound(); toast(t('mtBadFile')); }
}

// ---- açılış kartı ----
let node = null;
function close(fast) {
  if (!node) return false;
  const n = node; node = null; stopSound();
  document.removeEventListener('keydown', n._key);
  n.classList.add('gone'); setTimeout(() => n.remove(), fast ? 0 : 320);
  return true;
}
async function pickPhoto(v) {
  const list = [...BUILTIN.filter((n) => !v.photosOff.includes(n)).map((n) => ({ url: `../img/mq/f${n}.jpg`, key: 'f' + n })), ...v.cphotos.filter((p) => p.on).map((p) => ({ id: p.id, key: p.id }))];
  if (!list.length) return null;
  let pick; do { pick = list[Math.floor(Math.random() * list.length)]; } while (list.length > 1 && pick.key === v.photo);
  edit((s) => { s.photo = pick.key; });
  if (pick.id) {
    const blob = await blobGet('photos', pick.id).catch(() => null);
    if (blob) return { url: URL.createObjectURL(blob), blob: true };
    return pickPhotoBuiltin(v);
  }
  return pick;
}
const pickPhotoBuiltin = (v) => { const l = BUILTIN.filter((n) => !v.photosOff.includes(n)); const n = l.length ? l[Math.floor(Math.random() * l.length)] : null; return n ? { url: `../img/mq/f${n}.jpg` } : null; };

async function render(force) {
  const v0 = load(), all = pool();
  if (!all.length || node) return;
  if (!force) { if (v0.off) return; if (v0.freq === 'daily' && v0.day === today()) return; edit((s) => { s.day = today(); }); }
  let pick; do { pick = all[Math.floor(Math.random() * all.length)]; } while (all.length > 1 && pick.id === v0.last);
  edit((s) => { s.last = pick.id; });
  const photo = await pickPhoto(load());
  if (node) return;
  const [c1, c2] = BG[Math.floor(Math.random() * BG.length)];
  const v = load();
  const heart = el('button.mq-btn', { type: 'button', 'aria-label': t('mqLike') }, svg(HEART));
  const setHeart = () => { const on = load().liked.includes(pick.id); heart.classList.toggle('on', on); heart.firstChild.setAttribute('fill', on ? 'currentColor' : 'none'); heart.setAttribute('aria-pressed', String(on)); };
  heart.onclick = () => { toggleLike(pick.id); setHeart(); heart.classList.remove('pop'); void heart.offsetWidth; heart.classList.add('pop'); };
  setHeart();
  const shareBtn = el('button.mq-btn', { type: 'button', 'aria-label': t('mqShare'), onclick: () => share(pick.text) }, svg(SHARE));
  const aid = v.audio[pick.id];
  let sound = null;
  if (aid) {
    sound = el('button.mq-btn', { type: 'button', 'aria-label': t('mtPlay') }, svg(PLAY, 'currentColor'));
    sound.onclick = () => { sound.firstChild.replaceWith(svg(STOP, 'currentColor')); playSound(aid, () => sound.firstChild.replaceWith(svg(PLAY, 'currentColor'))); };
  }
  const len = pick.text.length;
  const card = el('div.mq-card', { role: 'dialog', 'aria-label': t('mqTitle') },
    el('div.mq-bg' + (v.anim === 'pan' ? '.pan' : v.anim === 'off' ? '.still' : '.zoom')), el('div.mq-shade'),
    el('div.mq-top', el('img', { src: 'icons/icon-192.png', alt: '', width: 28, height: 28 }), el('span', t('appName'))),
    el('blockquote.mq-text' + (len > 110 ? '.long' : ''), pick.text),
    pick.mine ? el('p.mq-by', t('mqMine')) : null,
    el('div.mq-actions', heart, shareBtn, sound),
    el('button.mq-go', { type: 'button', onclick: () => leave() }, el('span.mq-chev', '︿'), el('span', t('mqSwipe'))));
  card.style.setProperty('--mq1', c1); card.style.setProperty('--mq2', c2);
  if (photo) card.querySelector('.mq-bg').style.backgroundImage = `url(${photo.url})`;
  const wrap = el('div', { id: 'mq' }, card);
  const leave = () => { wrap.style.transition = 'transform .3s ease, opacity .3s'; wrap.style.transform = 'translateY(-100%)'; wrap.style.opacity = '0'; setTimeout(() => { close(true); if (photo?.blob) URL.revokeObjectURL(photo.url); }, 300); };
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

// ---- Motivasyon bölümü ----
let tab = 'cards', search = '';
const iconBtn = (label, icon, on, run, cls) => el('button.btn.ghost.small.mq-ib' + (cls || ''), { type: 'button', 'aria-label': label, title: label, 'aria-pressed': on == null ? null : String(on), onclick: run }, icon);
const pickFiles = (accept, multiple) => new Promise((ok) => { const i = el('input', { type: 'file', accept, multiple: !!multiple, hidden: true }); i.onchange = () => { ok([...i.files]); i.remove(); }; document.body.append(i); i.click(); });

async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.8));
  } finally { URL.revokeObjectURL(url); }
}

function cardsTab() {
  const v = load(), liked = allQuotes().filter((q) => v.liked.includes(q.id));
  return [el('p.hint', t('mtIntro')), button(t('mtShowCard'), () => render(true), '', 'sun'),
    el('section.card', el('h3', t('mqLikedList') + (liked.length ? ` (${liked.length})` : '')),
      liked.length ? liked.map((q) => el('div.mq-row', el('span', q.text), iconBtn(t('mqShare'), svg(SHARE, '', 20), null, () => share(q.text)), iconBtn(t('mqLike'), svg(HEART, 'currentColor', 20), true, () => { toggleLike(q.id); App.render(); }, '.on'))) : el('p.empty', t('mtNoLiked'))) ];
}

function quoteForm(q) {
  UI.formSheet({ title: q ? t('mtEditQuote') : t('mqAdd'), values: { text: q?.text || '' }, fields: [{ k: 'text', label: t('mqText'), type: 'textarea', rows: 4, req: true }], quiet: false,
    async onSave(d) {
      const text = String(d.text || '').trim().slice(0, 240);
      if (text.length < 3) throw new Error(t('mqText'));
      edit((s) => { if (q) { const c = s.custom.find((x) => x.id === q.id); if (c) c.text = text; } else s.custom.push({ id: uid('u'), text }); });
    } });
}
function soundForm(q) {
  const v = load();
  UI.formSheet({ title: t('mtSoundFor'), values: { a: v.audio[q.id] || '' }, fields: [{ k: 'a', label: t('mtSoundFor'), type: 'select', options: v.audios.map((a) => [a.id, a.name]) }], quiet: false,
    async onSave(d) { edit((s) => { if (d.a) s.audio[q.id] = d.a; else delete s.audio[q.id]; }); } });
}
function quotesTab() {
  const v = load(), q0 = norm(search);
  const list = allQuotes().filter((q) => !q0 || norm(q.text).includes(q0));
  const box = el('div.col', list.map((q) => el('div.mq-row', el('span.grow', q.text, q.mine ? el('small.mq-own', ` ${t('mtOwn')}`) : null),
    el('div.mq-acts', iconBtn(t('mqLike'), svg(HEART, v.liked.includes(q.id) ? 'currentColor' : 'none', 20), v.liked.includes(q.id), () => { toggleLike(q.id); App.render(); }, v.liked.includes(q.id) ? '.on' : ''),
      iconBtn(t('mqShare'), svg(SHARE, '', 20), null, () => share(q.text)),
      iconBtn(t('mtSoundFor'), svg(NOTE, v.audio[q.id] ? 'currentColor' : 'none', 20), null, () => soundForm(q), v.audio[q.id] ? '.on' : ''),
      q.mine ? iconBtn(t('edit'), UI.icon('edit'), null, () => quoteForm(q)) : null,
      q.mine ? iconBtn(t('del'), UI.icon('trash'), null, async () => { if (await UI.confirmBox(t('confirmDel'))) { edit((s) => { s.custom = s.custom.filter((x) => x.id !== q.id); s.liked = s.liked.filter((x) => x !== q.id); delete s.audio[q.id]; }); App.render(); } }) : null))));
  const input = el('input.searchbox', { type: 'search', placeholder: t('mtSearch'), 'aria-label': t('mtSearch'), value: search, oninput: () => { search = input.value; App.render(); setTimeout(() => { const i = document.querySelector('.searchbox'); i?.focus(); i?.setSelectionRange(search.length, search.length); }, 0); } });
  return [button(t('mqAdd'), () => quoteForm(), '', 'plus'), input, box];
}

function thumb(style, on, label, toggle, remove, builtin) {
  const th = el('div.mq-thumb' + (on ? '.on' : ''), { style },
    el('button.mq-tick', { type: 'button', 'aria-label': label, 'aria-pressed': String(on), onclick: toggle }, on ? '✓' : ''),
    remove ? el('button.mq-x', { type: 'button', 'aria-label': t('del'), onclick: remove }, '×') : null,
    builtin ? el('span.mq-tag', t('mtBuiltin')) : null);
  return th;
}
function photosTab() {
  const v = load();
  const items = [...BUILTIN.map((n) => thumb(`background-image:url(img/mq/f${n}.jpg)`, !v.photosOff.includes(n), t('mtPhotos'), () => { edit((s) => { const i = s.photosOff.indexOf(n); if (i < 0) s.photosOff.push(n); else s.photosOff.splice(i, 1); }); App.render(); }, null, true)),
    ...v.cphotos.map((p) => { const th = thumb('', p.on, t('mtPhotos'), () => { edit((s) => { const c = s.cphotos.find((x) => x.id === p.id); if (c) c.on = !c.on; }); App.render(); }, async () => { if (await UI.confirmBox(t('confirmDel'))) { await blobDel('photos', p.id).catch(() => {}); edit((s) => { s.cphotos = s.cphotos.filter((x) => x.id !== p.id); }); App.render(); } });
      blobGet('photos', p.id).then((b) => { if (b) th.style.backgroundImage = `url(${URL.createObjectURL(b)})`; }).catch(() => {}); return th; })];
  return [el('p.hint', t('mtPhotoHint')),
    button(t('mtAddPhoto'), async () => {
      const files = await pickFiles('image/*', true); let n = 0;
      for (const f of files) { try { const b = await shrink(f); const id = uid('p'); await blobPut('photos', id, b); edit((s) => { s.cphotos.push({ id, on: true }); }); n++; } catch (e) { toast(t('mtBadFile')); } }
      if (n) App.render();
    }, '', 'camera'),
    el('div.mq-grid', items)];
}

function soundsTab() {
  const v = load();
  return [el('p.hint', t('mtSoundHint')),
    button(t('mtAddSound'), async () => {
      const [f] = await pickFiles('audio/*', false); if (!f) return;
      if (f.size > MAX_AUDIO) return toast(t('mtTooBig'));
      try { const id = uid('a'); await blobPut('audios', id, f); edit((s) => { s.audios.push({ id, name: f.name.replace(/\.[^.]+$/, '').slice(0, 60) || t('mtSounds') }); }); App.render(); } catch (e) { toast(t('mtBadFile')); }
    }, '', 'plus'),
    v.audios.length ? v.audios.map((a) => {
      const pl = iconBtn(t('mtPlay'), svg(PLAY, 'currentColor', 20), null, () => { pl.firstChild.replaceWith(svg(STOP, 'currentColor', 20)); playSound(a.id, () => pl.firstChild?.replaceWith(svg(PLAY, 'currentColor', 20))); });
      const used = Object.entries(v.audio).filter(([, id]) => id === a.id).length;
      return el('div.mq-row', el('span.grow', a.name, used ? el('small.mq-own', ` · ${used}`) : null), pl,
        iconBtn(t('del'), UI.icon('trash'), null, async () => { if (await UI.confirmBox(t('confirmDel'))) { stopSound(); await blobDel('audios', a.id).catch(() => {}); edit((s) => { s.audios = s.audios.filter((x) => x.id !== a.id); for (const k of Object.keys(s.audio)) if (s.audio[k] === a.id) delete s.audio[k]; }); App.render(); } }));
    }) : el('p.empty', t('mtNoSounds'))];
}

function settingsTab() {
  const v = load();
  const sel = (key, label, opts) => el('label.field', el('span', label), el('select', { onchange: (e) => edit((s) => { s[key] = e.target.value; }) }, opts.map(([val, text]) => el('option', { value: val, selected: v[key] === val }, text))));
  return [el('label.mq-switch', el('input', { type: 'checkbox', checked: !v.off, onchange: (e) => edit((s) => { s.off = !e.target.checked; }) }), el('span', t('mqShowOpen'))),
    sel('freq', t('mtFreq'), [['always', t('mtFreqAlways')], ['daily', t('mtFreqDaily')]]),
    sel('mode', t('mtSource'), [['all', t('mtSrcAll')], ['liked', t('mtSrcLiked')], ['mine', t('mtSrcMine')]]),
    sel('anim', t('mtAnim'), [['zoom', t('mtAnimZoom')], ['pan', t('mtAnimPan')], ['off', t('mtAnimOff')]])];
}

function view() {
  const defs = [['cards', t('mtCards')], ['quotes', t('mtQuotes')], ['photos', t('mtPhotos')], ['sounds', t('mtSounds')], ['settings', t('settings')]];
  const body = { cards: cardsTab, quotes: quotesTab, photos: photosTab, sounds: soundsTab, settings: settingsTab }[tab]();
  return [tabs(defs, tab, (k) => { tab = k; stopSound(); App.render(); }), el('div.col.mq-body', body)];
}

Hooks.routes.motivation = [view, 'motivation'];
Hooks.menuExtra.push((group) => (group === 'gApp' ? [{ path: 'motivation', label: t('motivation'), icon: 'sun', tone: 'amber', fixed: true }] : []));
window.Motivation = { show() { return render(false); }, preview() { return render(true); }, close, share };
})();
