// Küçük arayüz araç takımı: DOM kurucu, form, alt sayfa, liste, seçici.
(function () {
// el('div.sinif', {onclick}, çocuklar...) — metinler her zaman metin düğümü olur (XSS güvenli)
function el(sel, attrs, ...kids) {
  const [tag, ...cls] = sel.split('.');
  const n = document.createElement(tag || 'div');
  if (cls.length) n.className = cls.join(' ');
  if (attrs === 0 || (attrs && (attrs instanceof Node || typeof attrs !== 'object' || Array.isArray(attrs)))) { kids.unshift(attrs); attrs = null; }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'class') n.className += ' ' + v;
    else if (k === 'value') n.value = v;
    else if (k === 'checked') n.checked = !!v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c !== null && c !== undefined && c !== false && c !== '') n.append(c instanceof Node ? c : String(c));
  return n;
}
const icon = (name) => { const s = el('span.ic', { 'aria-hidden': 'true' }); s.innerHTML = Object.hasOwn(window.ICONS, name) ? window.ICONS[name] : ''; return s; }; // yalnız sabit simge SVG'leri

const fmtDate = (d) => d ? new Intl.DateTimeFormat(I18N.locale, { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(new Date(d + 'T00:00:00Z')) : '—';
const fmtNum = (n, d = 1) => new Intl.NumberFormat(I18N.locale, { maximumFractionDigits: d }).format(n || 0);
const money = (n) => new Intl.NumberFormat(I18N.locale, { style: 'currency', currency: App.settings().currency }).format(n || 0);

const sheets = [];
function sheet(title, body) {
  const close = () => { const i = sheets.indexOf(close); if (i < 0) return; sheets.splice(i, 1); wrap.remove(); };
  const wrap = el('div.overlay', { onclick: (e) => e.target === wrap && close() },
    el('div.sheet', { role: 'dialog', 'aria-modal': 'true' },
      el('header', el('h2', title), el('button.iconbtn', { onclick: close, 'aria-label': t('close') }, icon('close'))),
      el('div.sheet-body', body)));
  document.body.append(wrap); sheets.push(close);
  return close;
}
const closeTop = () => { if (!sheets.length) return false; sheets.at(-1)(); return true; };
const closeAll = () => { while (closeTop()); };

function toast(msg) {
  document.querySelector('.toast')?.remove();
  const n = el('div.toast', { role: 'status' }, msg);
  document.body.append(n); setTimeout(() => n.remove(), 3500);
}
function confirmBox(msg) {
  return new Promise((res) => {
    let answered = false;
    const answer = (v) => { answered = true; close(); res(v); };
    const close = sheet(t('record'), [el('p', msg), el('div.actions', el('button.btn.ghost', { onclick: () => answer(false) }, t('no')), el('button.btn', { id: 'confirm-yes', onclick: () => answer(true) }, t('yes')))]);
    const overlay = document.querySelectorAll('.overlay'); const node = overlay[overlay.length - 1];
    new MutationObserver((_, o) => { if (!node.isConnected) { o.disconnect(); if (!answered) res(false); } }).observe(document.body, { childList: true });
  });
}

const tagLabel = (a) => a ? a.tag + (a.name ? ' · ' + a.name : '') : '—';
// önce devlet küpe numarası, bulunamazsa işletme küpe numarası
const findByTag = (tag) => { const q = D.fold(String(tag || '').split(' · ')[0].trim()); return q ? DB.all('animal').find((a) => D.fold(a.tag) === q) || DB.all('animal').find((a) => a.farmTag && D.fold(a.farmTag) === q) || null : null; };

// çoklu hayvan seçici (grup bazlı kayıt)
function picker(list, selected) {
  const chosen = new Set(selected || []);
  const box = el('div.picklist'), counter = el('b');
  const q = el('input', { type: 'search', placeholder: t('searchAnimal'), oninput: () => draw() });
  const herdSel = el('select', { 'aria-label': t('wholeHerd'), onchange: () => { list.filter((a) => a.herdId === herdSel.value).forEach((a) => chosen.add(a.id)); herdSel.value = ''; draw(); } },
    el('option', { value: '' }, t('wholeHerd')), DB.all('herd').map((h) => el('option', { value: h.id }, h.name)));
  const filtered = () => { const s = D.fold(q.value); return list.filter((a) => !s || D.fold(`${a.tag} ${a.farmTag || ''} ${a.name || ''}`).includes(s)); };
  const draw = () => {
    counter.textContent = `${chosen.size} ${t('selected')}`;
    box.replaceChildren(...filtered().slice(0, 300).map((a) => el('label.pick',
      el('input', { type: 'checkbox', checked: chosen.has(a.id), onchange: (e) => { e.target.checked ? chosen.add(a.id) : chosen.delete(a.id); counter.textContent = `${chosen.size} ${t('selected')}`; node.dispatchEvent(new Event('pick', { bubbles: true })); } }),
      el('span', tagLabel(a)), el('small', t(a.species)))));
  };
  const scan = window.Scan?.available() ? Scan.trigger((code) => {
    const a = Scan.match(code, list);
    if (!a) return toast(`${t('tagUnknown')}: ${code}`);
    chosen.add(a.id); draw(); node.dispatchEvent(new Event('pick', { bubbles: true })); toast(`✓ ${tagLabel(a)}`);
  }) : null;
  const node = el('div.picker', el('div.toolbar', q, scan), el('div.row', herdSel, el('button.btn.ghost.small', { type: 'button', onclick: () => { filtered().forEach((a) => chosen.add(a.id)); draw(); } }, t('selectAll'))), counter, box);
  draw();
  node.value = () => [...chosen];
  return node;
}

let listSeq = 0;
// fields: {k,label,type,options:[[değer,etiket]],req,suggest:[], list:[hayvanlar]}
function buildForm(fields, values) {
  const inputs = {}, nodes = [];
  for (const f of fields) {
    if (!f) continue;
    if (f.type === 'title') { nodes.push(el('h3', f.label)); continue; }
    if (f.type === 'info') { const n = el('p.hint', f.label); inputs[f.k || '_' + nodes.length] = { node: n }; nodes.push(n); continue; }
    let v = values[f.k] ?? f.def ?? '';
    let input, extra = null;
    const options = typeof f.options === 'function' ? f.options(values) : f.options; // forma göre değişen seçenekler
    if (f.type === 'select') {
      input = el('select', f.req ? null : el('option', { value: '' }, '—'), options.map(([val, label]) => el('option', { value: val }, label)));
      input.value = v; if (f.req && input.selectedIndex < 0) input.selectedIndex = 0;
    } else if (f.type === 'addable') {
      // listede olmayan değer formdan çıkmadan eklenir
      input = el('select', el('option', { value: '' }, '—'), options.map(([val, label]) => el('option', { value: val }, label)));
      input.value = v;
      if (f.onAdd) {
        const sel = input, name = el('input', { type: 'text', maxlength: 40, 'aria-label': f.addLabel, 'data-new': f.k, onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); ok(); } } });
        const msg = el('p.error');
        const row = el('div.addrow', { hidden: true }, name, el('button.btn.small', { type: 'button', 'data-add-ok': f.k, onclick: () => ok() }, t('add')));
        const ok = async () => {
          msg.textContent = '';
          try {
            const val = await f.onAdd(name.value, inputs);
            if (![...sel.options].some((o) => o.value === val)) sel.append(el('option', { value: val }, val));
            sel.value = val; name.value = ''; row.hidden = true; sel.dispatchEvent(new Event('change', { bubbles: true }));
          } catch (e) { msg.textContent = e.message; }
        };
        extra = [el('button.link.add', { type: 'button', 'data-add': f.k, onclick: () => { row.hidden = !row.hidden; if (!row.hidden) name.focus(); } }, '+ ' + f.addLabel), row, msg];
      }
    } else if (f.type === 'icons') {
      const group = 'ic' + (++listSeq);
      input = el('div.iconpick', f.options.map((name) => el('label', el('input', { type: 'radio', name: group, value: name, checked: name === v }), icon(name))));
      input.value_ = () => input.querySelector('input:checked')?.value || '';
    } else if (f.type === 'textarea') input = el('textarea', { rows: f.rows || 2, value: v });
    else if (f.type === 'check') input = el('input', { type: 'checkbox', checked: v });
    else if (f.type === 'animals') input = picker(f.list, v);
    else if (f.type === 'file') input = el('input', { type: 'file', accept: 'image/*' });
    else if (f.type === 'animal') {
      const id = 'dl' + (++listSeq);
      const cur = v && DB.get(v);
      input = el('input', { type: 'text', list: id, value: cur ? cur.tag : '', autocomplete: 'off', placeholder: t('tag') });
      extra = el('datalist', { id }, (f.list || DB.all('animal')).slice(0, 3000).map((a) => el('option', { value: a.tag }, tagLabel(a))));
    } else {
      const id = f.suggest ? 'dl' + (++listSeq) : null;
      input = el('input', { type: f.type === 'number' ? 'number' : f.type || 'text', value: v, step: f.type === 'number' ? 'any' : null, min: f.type === 'number' ? 0 : null, inputmode: f.type === 'number' ? 'decimal' : null, list: id, autocomplete: f.type === 'password' ? 'new-password' : 'off', maxlength: f.type ? null : 200 });
      if (id) extra = el('datalist', { id }, f.suggest.map((s) => el('option', { value: s })));
    }
    if (f.k) input.setAttribute('data-k', f.k);
    // küpe alanlarının yanında okutma düğmesi
    let control = input;
    if ((f.type === 'animal' || f.scan) && window.Scan?.available()) {
      const field = input;
      control = el('div.toolbar', field, Scan.trigger((code) => {
        const a = Scan.match(code, f.type === 'animal' ? f.list : null);
        if (f.type === 'animal' && !a) return toast(`${t('tagUnknown')}: ${code}`);
        field.value = f.type === 'animal' ? a.tag : code.slice(0, 40);
        field.dispatchEvent(new Event('change', { bubbles: true }));
      }));
    }
    const label = f.label + (f.req ? ' *' : '');
    const node = f.type === 'check' ? el('label.field.check', input, el('span', label))
      : f.type === 'animals' || f.type === 'addable' || f.type === 'icons' ? el('div.field', el('span', label), input, extra)
        : control === input ? el('label.field', el('span', label), input, extra) : el('div.field', el('span', label), control, extra);
    inputs[f.k] = { input, f, node }; nodes.push(node);
  }
  const read = () => {
    const out = {};
    for (const [k, { input, f }] of Object.entries(inputs)) {
      if (!input) continue;
      let v;
      if (f.type === 'file') v = input.files[0] || null;
      else if (f.type === 'check') v = input.checked;
      else if (f.type === 'animals') v = input.value();
      else if (f.type === 'icons') v = input.value_();
      else if (f.type === 'animal') {
        const raw = input.value.trim();
        const a = raw ? findByTag(raw) : null;
        if (raw && !a) throw new Error(t('tagUnknown') + ': ' + raw);
        v = a ? a.id : '';
      } else if (f.type === 'number') v = input.value === '' ? '' : Number(input.value);
      else v = f.type === 'password' ? input.value : input.value.trim();
      if (f.req && (v === '' || (Array.isArray(v) && !v.length))) throw new Error(t('required') + ': ' + f.label);
      if (f.type === 'number' && v !== '' && (!isFinite(v) || v < 0)) throw new Error(f.label);
      out[k] = v;
    }
    return out;
  };
  return { nodes, inputs, read };
}

// onSave(değerler) false dönerse form açık kalır
// custom: kullanıcının bu kayıt türüne eklediği alanlar forma katılır
function formSheet({ title, fields, values = {}, onSave, saveNew, submit, onInput, custom, quiet }) {
  if (custom && window.Custom) ({ fields, values, onSave } = Custom.wrap(custom, { fields, values, onSave }));
  const form = buildForm(fields, values);
  const err = el('p.error', { role: 'alert' });
  let busy = false, close;
  const run = async (again) => {
    if (busy) return; busy = true; err.textContent = '';
    try {
      const data = form.read();
      if (await onSave(data) !== false) {
        close(); App.render();
        if (again) { toast(t('saved')); formSheet({ title, fields, values: again(data), onSave, saveNew, submit, onInput }); }
        else if (!quiet) toast(t('saved'));
      }
    } catch (e) { if (e.name !== 'Error') console.error(e); err.textContent = e.name === 'QuotaExceededError' ? t('storageError') : e.message; err.scrollIntoView({ block: 'nearest' }); }
    busy = false;
  };
  const node = el('form', { onsubmit: (e) => { e.preventDefault(); run(); }, novalidate: true }, form.nodes, err,
    el('div.actions',
      saveNew ? el('button.btn.ghost', { type: 'button', id: 'save-new', onclick: () => run(saveNew) }, t('saveNew')) : null,
      el('button.btn', { type: 'submit', id: 'save' }, submit || t('save'))));
  if (onInput) { const f = (e) => onInput(form, e); node.addEventListener('change', f); node.addEventListener('pick', f); }
  close = sheet(title, node);
  if (onInput) onInput(form);
  return form;
}

function list(items, render, empty) {
  if (!items.length) return el('p.empty', empty || t('noData'));
  const box = el('div.list'); let shown = 0;
  const btn = el('button.btn.ghost.more', { onclick: () => step() }, t('more'));
  const step = () => { const part = items.slice(shown, shown + 60); shown += part.length; part.forEach((x) => box.insertBefore(render(x), btn.parentNode === box ? btn : null)); if (shown >= items.length) btn.remove(); };
  box.append(btn); step();
  return box;
}
// satır: başlık, alt metin, sağ taraf
const item = (title, sub, right, onclick, lead) => el((onclick ? 'button' : 'div') + '.item', { onclick, type: onclick ? 'button' : null },
  lead || null, el('div.grow', el('strong', title), sub ? el('small', sub) : null), right ? el('div.right', right) : null);
const badge = (text, kind) => el('span.badge' + (kind ? '.' + kind : ''), text);
const stat = (label, value, onclick, kind) => el((onclick ? 'button' : 'div') + '.stat' + (kind ? '.' + kind : ''), { onclick }, el('b', value), el('span', label));
const tabs = (defs, active, go) => el('nav.tabs', defs.map(([k, label]) => el('button' + (k === active ? '.on' : ''), { onclick: () => go(k), 'data-tab': k }, label)));
const section = (title, action, ...body) => el('section.card', el('div.card-head', el('h2', title), action), body);
const button = (label, onclick, kind, ic) => el('button.btn' + (kind ? '.' + kind : ''), { onclick, type: 'button' }, ic ? icon(ic) : null, label);
const table = (rows) => el('div.tablewrap', el('table', el('thead', el('tr', rows[0].map((c) => el('th', c)))), el('tbody', rows.slice(1).map((r) => el('tr', r.map((c) => el('td', c === null || c === undefined ? '' : c)))))));

function bars(data) { // [[etiket, değer, metin]]
  const max = Math.max(1, ...data.map((d) => d[1]));
  return el('div.bars', data.map(([label, v, text]) => el('div.barrow', el('span', label), el('div.track', el('i', { style: `width:${Math.max(0, v / max * 100)}%` })), el('em', text ?? fmtNum(v)))));
}

// yazdır / PDF olarak kaydet
function printDoc(title, ...content) {
  const root = document.getElementById('print');
  root.replaceChildren(el('h1', title), el('p', [App.settings().farmName, fmtDate(D.today())].filter(Boolean).join(' — ')), ...content);
  document.body.classList.add('printing');
  if (window.Android) setTimeout(() => window.Android.print(title), 100);
  else setTimeout(() => window.print(), 50);
}

// Sonradan eklenen bölümler kendilerini buraya yazar; uygulama kabuğu en son yüklenip bunları okur.
const Hooks = { routes: {}, homeCards: [], homeShortcuts: [], homeChoices: [], quickExtra: [], menuExtra: [], settingsCards: [] };

Object.assign(window, { Hooks, UI: { el, icon, fmtDate, fmtNum, money, sheet, closeTop, closeAll, toast, confirmBox, formSheet, buildForm, picker, list, item, badge, stat, tabs, section, button, table, bars, printDoc, tagLabel, findByTag } });
})();
