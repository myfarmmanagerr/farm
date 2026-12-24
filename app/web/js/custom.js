// Esnek yapı: kullanıcı kendi alanlarını ve kendi kayıt bölümlerini uygulama içinden tanımlar.
//   cfield  : hazır bir forma eklenen alan (değeri kaydın x[alanKimliği] değerinde durur)
//   cmodule : kullanıcının kendi bölümü (alan listesiyle)
//   centry  : bölüme girilen kayıt
(function () {
const { el, icon, fmtDate, fmtNum, formSheet, list, item, section, button, toast, confirmBox, sheet, tagLabel, table, printDoc } = UI;
const TARGETS = { animal: 'animals', herd: 'herds', paddock: 'paddocks', health: 'health', weight: 'weighings', milk: 'milk', mating: 'mating', txn: 'finance' };
const KINDS = { text: 'kText', number: 'kNumber', date: 'date', select: 'kSelect', check: 'kCheck' };
const ICONS_FOR_MODULES = ['notebook', 'star', 'tag', 'pill', 'info', 'pin', 'drop', 'weight', 'bell', 'shield', 'breed', 'health'];
const owner = () => App.role() === 'owner';
const byOrder = (a, b) => (a.order || 0) - (b.order || 0) || a.label.localeCompare(b.label);

const fields = (target) => DB.all('cfield').filter((f) => f.target === target).sort(byOrder);
const modules = () => DB.all('cmodule').sort((a, b) => a.name.localeCompare(b.name));
const entries = (m) => DB.all('centry').filter((e) => e.moduleId === m.id).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || b.u - a.u);

// ---- değerler ----
// Alanın türü ya da seçenekleri sonradan değiştirilmiş olabilir: eski değer formda korunur, sessizce silinmez.
function toFormField(f, v) {
  const empty = v === undefined || v === null || v === '';
  let kind = f.kind;
  if (!empty) {
    if (typeof v === 'boolean') kind = 'check';
    else if (kind === 'check' || (kind === 'number' && !(Number(v) >= 0 && Number.isFinite(Number(v)))) || (kind === 'date' && !D.validDate(String(v)))) kind = 'text';
  }
  const options = kind === 'select' ? [...new Set([...(f.options || []), ...(empty ? [] : [String(v)])])].map((o) => [o, o]) : undefined;
  return { k: 'x_' + f.id, label: f.label, req: !!f.req && kind !== 'check', type: kind === 'text' ? undefined : kind, options };
}
// dışa aktarımda ham değer, ekranda biçimlenmiş değer
function raw(f, v) {
  if (v === undefined || v === null || v === '') return '';
  if (f.kind === 'check') return v ? t('yes') : t('no');
  return v;
}
function shown(f, v) {
  if (v === undefined || v === null || v === '' || (f.kind === 'check' && !v)) return '';
  if (f.kind === 'date') return fmtDate(v);
  if (f.kind === 'number') return fmtNum(v, 3);
  if (f.kind === 'check') return t('yes');
  return String(v);
}
const rows = (target, rec) => fields(target).map((f) => [f.label, shown(f, rec?.x?.[f.id])]).filter((r) => r[1]);
const text = (target, rec) => rows(target, rec).map(([k, v]) => `${k}: ${v}`).join(' · ');
const columns = (target) => fields(target).map((f) => f.label);
const cells = (target, rec) => fields(target).map((f) => raw(f, rec?.x?.[f.id]));

// hazır bir formu kullanıcının alanlarıyla genişletir
function wrap(target, o) {
  const defs = fields(target);
  if (!defs.length) return o;
  const values = { ...o.values };
  defs.forEach((f) => { values['x_' + f.id] = o.values?.x?.[f.id] ?? ''; });
  return {
    fields: [...o.fields, { type: 'title', label: t('extraFields') }, ...defs.map((f) => toFormField(f, o.values?.x?.[f.id]))],
    values,
    onSave(data) {
      const x = { ...o.values?.x };
      defs.forEach((f) => { x[f.id] = data['x_' + f.id]; delete data['x_' + f.id]; });
      return o.onSave({ ...data, x });
    }
  };
}

// metinden (içe aktarma) alan değerine; geçersizse null
function parse(f, v, parseDate) {
  v = String(v ?? '').trim(); if (!v) return '';
  if (f.kind === 'number') { const n = Number(v.replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) && n >= 0 ? n : null; }
  if (f.kind === 'date') return parseDate(v, true);
  if (f.kind === 'check') return ['1', 'x', '✓', 'true', 'yes', 'evet', ...I18N.all('yes')].some((w) => D.fold(w) === D.fold(v));
  if (f.kind === 'select') return (f.options || []).find((o) => D.fold(o) === D.fold(v)) ?? null;
  return v.slice(0, 200);
}

// ---- alan tanımlama ----
function fieldForm(def, { title, onSave, taken, reserved }) {
  formSheet({
    title, values: def ? { ...def, options: (def.options || []).join('\n') } : { kind: 'text' },
    fields: [{ k: 'label', label: t('fieldName'), req: true },
      { k: 'kind', label: t('fieldKind'), type: 'select', req: true, options: Object.entries(KINDS).map(([k, v]) => [k, t(v)]) },
      { k: 'options', label: t('fieldOptions'), type: 'textarea', rows: 4 },
      { k: 'req', label: t('fieldReq'), type: 'check' }],
    onInput(form) {
      const kind = form.inputs.kind.input.value;
      form.inputs.options.node.hidden = kind !== 'select';
      form.inputs.req.node.hidden = kind === 'check';
    },
    async onSave(d) {
      const label = d.label.slice(0, 60);
      if (reserved?.(label) || taken.some((x) => x.id !== def?.id && D.fold(x.label) === D.fold(label))) throw new Error(t('fieldExists'));
      const options = d.kind === 'select' ? [...new Set(d.options.split('\n').map((s) => s.trim().slice(0, 80)).filter(Boolean))].slice(0, 100) : [];
      if (d.kind === 'select' && !options.length) throw new Error(t('required') + ': ' + t('fieldOptions'));
      await onSave({ id: def?.id || DB.uid(), label, kind: d.kind, options, req: d.req, order: def?.order || Date.now() });
    }
  });
}
function itemActions(title, onEdit, onDelete) {
  const close = sheet(title, el('div.actions', button(t('edit'), () => { close(); onEdit(); }), button(t('del'), async () => { close(); if (await confirmBox(`${title} — ${t('fieldDelConfirm')}`)) { await onDelete(); App.render(); } }, 'ghost danger')));
}
const fieldSub = (f) => [t(KINDS[f.kind]), f.req ? t('fieldReq') : '', (f.options || []).slice(0, 4).join(', ')].filter(Boolean).join(' · ');
// hayvan alanı, içe aktarmanın tanıdığı hazır bir sütunla aynı adı alamaz (ör. "Not")
const reservedFor = (target) => (target === 'animal' ? (label) => { const k = IO.header(label); return !!k && !k.startsWith('x_'); } : null);
const newField = (target) => fieldForm(null, { title: `${t('newField')} — ${t(TARGETS[target])}`, taken: fields(target), reserved: reservedFor(target), onSave: (f) => DB.save({ ...f, t: 'cfield', target }) });

// ---- bölüm tanımlama ----
function moduleForm(m) {
  formSheet({
    title: m ? t('edit') : t('newModule'), values: m || { icon: 'notebook', link: 'animal' },
    fields: [{ k: 'name', label: t('moduleName'), req: true },
      { k: 'icon', label: t('moduleIcon'), type: 'icons', options: ICONS_FOR_MODULES, req: true },
      { k: 'link', label: t('moduleLink'), type: 'select', req: true, options: [['animal', t('linkAnimal')], ['none', t('linkNone')]] }],
    async onSave(d) {
      const name = d.name.slice(0, 40);
      if (modules().some((x) => x.id !== m?.id && D.fold(x.name) === D.fold(name))) throw new Error(t('moduleExists'));
      const rec = await DB.save({ fields: [], ...m, ...d, name, t: 'cmodule' });
      if (!m) setTimeout(() => App.go('custom/' + rec.id));
    }
  });
}
function moduleSetup(m) {
  const save = (next) => DB.save({ ...DB.get(m.id), fields: next });
  return [el('div.hero', bubble(m.icon), el('div.grow', el('h2', m.name), el('p', t(m.link === 'animal' ? 'linkAnimal' : 'linkNone'))), button(t('edit'), () => moduleForm(m), 'ghost small', 'edit')),
    section(t('moduleFields'), button(t('newField'), () => fieldForm(null, { title: t('newField'), taken: m.fields || [], onSave: (f) => save([...(DB.get(m.id).fields || []), f]) }), 'small'),
      list(m.fields || [], (f) => item(f.label, fieldSub(f), null, () => itemActions(f.label,
        () => fieldForm(f, { title: t('edit'), taken: m.fields, onSave: (n) => save(DB.get(m.id).fields.map((x) => (x.id === f.id ? n : x))) }),
        () => save(DB.get(m.id).fields.filter((x) => x.id !== f.id)))), t('noFields'))),
    button(t('openModule'), () => App.go('module/' + m.id), '', m.icon),
    button(t('delModule'), async () => { if (await confirmBox(`${m.name} — ${t('moduleDelConfirm')}`)) { await DB.remove([m.id, ...entries(m).map((e) => e.id)]); App.go('custom'); } }, 'ghost danger', 'trash')];
}
const bubble = (ic) => el('span.bubble', icon(ic));

// ---- bölüm kayıtları ----
function entryForm(m, entry, preset = {}) {
  formSheet({
    title: m.name,
    values: entry ? { ...entry, ...Object.fromEntries((m.fields || []).map((f) => ['x_' + f.id, entry.values?.[f.id] ?? ''])) } : { date: D.today(), ...preset },
    fields: [m.link === 'animal' ? { k: 'animalId', label: t('tag'), type: 'animal', req: true } : null, { k: 'date', label: t('date'), type: 'date', req: true }, ...(m.fields || []).map((f) => toFormField(f, entry?.values?.[f.id])), { k: 'note', label: t('note'), type: 'textarea' }],
    saveNew: entry ? null : (d) => ({ date: d.date }),
    async onSave(d) {
      const values = { ...entry?.values };
      (m.fields || []).forEach((f) => { values[f.id] = d['x_' + f.id]; });
      await DB.save({ ...entry, t: 'centry', moduleId: m.id, animalId: m.link === 'animal' ? d.animalId : entry?.animalId || '', date: d.date, note: d.note, values });
    }
  });
}
const summary = (m, e) => (m.fields || []).map((f) => { const v = shown(f, e.values?.[f.id]); return v ? `${f.label}: ${v}` : ''; }).filter(Boolean).join(' · ');
function entryDetail(m, e) {
  const info = [m.link === 'animal' ? [t('animal'), tagLabel(DB.get(e.animalId))] : null, [t('date'), fmtDate(e.date)], ...(m.fields || []).map((f) => [f.label, shown(f, e.values?.[f.id])]), [t('note'), e.note]].filter((r) => r && r[1]);
  const close = sheet(m.name, [info.map(([k, v]) => el('div.kv', el('span', k), el('b', v))),
    el('div.actions', App.can('centry', 'u') ? button(t('edit'), () => { close(); entryForm(m, e); }) : null,
      owner() ? button(t('del'), async () => { if (await confirmBox(t('confirmDel'))) { await DB.remove([e.id]); close(); App.render(); } }, 'ghost danger') : null)]);
}
const entryRow = (m, e) => item(m.link === 'animal' ? tagLabel(DB.get(e.animalId)) : fmtDate(e.date), [m.link === 'animal' ? fmtDate(e.date) : '', summary(m, e), e.note].filter(Boolean).join(' · '), null, () => entryDetail(m, e));

function moduleTable(m, l = entries(m)) {
  const head = [t('date'), ...(m.link === 'animal' ? [t('tag')] : []), ...(m.fields || []).map((f) => f.label), t('note')];
  return [head, ...l.slice().reverse().map((e) => [e.date, ...(m.link === 'animal' ? [DB.get(e.animalId)?.tag || ''] : []), ...(m.fields || []).map((f) => raw(f, e.values?.[f.id])), e.note || ''])];
}
const SEARCH = {};
function moduleView([id]) {
  const m = DB.get(id);
  if (!m || m.t !== 'cmodule') return [el('p.empty', t('noData'))];
  const results = el('div');
  const draw = () => {
    const q = D.fold(SEARCH[id] || '').trim();
    const l = entries(m).filter((e) => !q || D.fold(`${DB.get(e.animalId)?.tag || ''} ${summary(m, e)} ${e.note || ''}`).includes(q));
    const totals = (m.fields || []).filter((f) => f.kind === 'number').map((f) => [f.label, D.sum(l, (e) => e.values?.[f.id])]);
    results.replaceChildren(...[totals.length && l.length ? el('div.stats', totals.map(([k, v]) => UI.stat(`${t('total')} · ${k}`, fmtNum(v, 3)))) : null, list(l, (e) => entryRow(m, e))].filter(Boolean));
  };
  draw();
  const base = m.name.replace(/[^\p{L}\p{M}\p{N}]+/gu, '-');
  return [el('div.row', App.can('centry', 'c') && button(t('newEntry'), () => entryForm(m), '', 'plus'), owner() && button(t('customize'), () => App.go('custom/' + m.id), 'ghost', 'customize')),
    el('input.searchbox', { type: 'search', placeholder: t('search'), value: SEARCH[id] || '', oninput: (e) => { SEARCH[id] = e.target.value; draw(); } }),
    results,
    el('div.row', button(t('excel'), () => Files.save(`${base}-${D.today()}.xlsx`, Files.xlsx([{ name: m.name, rows: moduleTable(m) }], I18N.rtl)), 'ghost', 'backup'),
      button(t('csv'), () => Files.save(`${base}-${D.today()}.csv`, Files.csv(moduleTable(m))), 'ghost'), button(t('pdf'), () => printDoc(m.name, table(moduleTable(m))), 'ghost', 'print'))];
}
// hayvan sayfasında bağlı bölümler
function animalSections(a) {
  return modules().filter((m) => m.link === 'animal').map((m) => section(m.name, App.can('centry', 'c') ? button(t('add'), () => entryForm(m, null, { animalId: a.id }), 'small') : null,
    list(entries(m).filter((e) => e.animalId === a.id), (e) => item(fmtDate(e.date), [summary(m, e), e.note].filter(Boolean).join(' · '), null, () => entryDetail(m, e)))));
}

// ---- özelleştirme ekranı ----
const toggleList = (items, isOn, onToggle) => el('div.picklist.tall', items.map((x) => el('label.pick', el('input', { type: 'checkbox', checked: isOn(x.key), 'data-toggle': x.key, onchange: (e) => onToggle(x.key, e.target.checked) }), el('span', x.label))));
const remember = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { toast(t('storageError')); } };
function view([id]) {
  if (id) { const m = DB.get(id); return m?.t === 'cmodule' && owner() ? moduleSetup(m) : [el('p.empty', t('noPerm'))]; }
  const menu = App.menuEntries().flatMap(([, items]) => items).filter((x) => !x.fixed);
  const hidden = new Set(App.stored('menuHidden', []));
  const short = new Set(App.stored('shortcuts', App.defaultShortcuts));
  const actions = [...App.actions().map(([key]) => ({ key, label: t(key) })), ...Hooks.homeChoices.flatMap((fn) => fn())];
  const flip = (store, set) => (key, on) => { on ? set.add(key) : set.delete(key); remember(store, [...set]); };
  const paid = Plans.allows('custom');
  return [el('p.hint', t('customHelp')),
    owner() && !paid ? Plans.notice('custom') : null,
    owner() && paid ? section(t('myFields'), null, Object.entries(TARGETS).map(([target, label]) => el('div.col', el('div.card-head', el('h3', t(label)), el('button.btn.small.ghost', { type: 'button', 'data-newfield': target, onclick: () => App.can('cfield', 'c') && newField(target) }, t('newField'))),
      fields(target).map((f) => item(f.label, fieldSub(f), null, () => itemActions(f.label, () => fieldForm(f, { title: t('edit'), taken: fields(target), reserved: reservedFor(target), onSave: (n) => DB.save({ ...f, ...n }) }), () => DB.remove([f.id]))))))) : null,
    owner() && paid ? section(t('myModules'), el('button.btn.small', { type: 'button', id: 'new-module', onclick: () => moduleForm() }, t('newModule')),
      list(modules(), (m) => item(m.name, `${(m.fields || []).length} ${t('moduleFields')}`, null, () => App.go('custom/' + m.id), bubble(m.icon)), t('noModules'))) : null,
    section(t('menuItems'), null, el('p.hint', t('menuItemsHelp')), toggleList(menu.map((x) => ({ key: x.path, label: x.label })), (k) => !hidden.has(k), (k, on) => flip('menuHidden', hidden)(k, !on))),
    section(t('homeShortcutsTitle'), null, toggleList(actions, (k) => short.has(k), flip('shortcuts', short)))];
}

const moduleTone = (m) => ({ key: 'mod-' + m.id, label: m.name, icon: m.icon });
Hooks.routes.custom = [view, 'customize'];
Hooks.routes.module = [moduleView, (p) => DB.get(p[0])?.name || t('gMine')];
Hooks.menuExtra.push((group) => (group === 'gMine' ? modules().map((m) => ({ path: 'module/' + m.id, label: m.name, icon: m.icon })) : []));
Hooks.quickExtra.push(() => (App.can('centry', 'c') ? modules().map((m) => ({ ...moduleTone(m), run: () => entryForm(m) })) : []));
Hooks.homeChoices.push(() => modules().map(moduleTone));
Hooks.homeShortcuts.push(() => {
  const chosen = new Set(App.stored('shortcuts', App.defaultShortcuts));
  return App.can('centry', 'c') ? modules().filter((m) => chosen.has('mod-' + m.id)).map((m) => ({ ...moduleTone(m), run: () => entryForm(m) })) : [];
});

window.Custom = { fields, modules, entries, wrap, rows, text, columns, cells, parse, moduleTable, animalSections, summary, entryDetail, view };
})();
