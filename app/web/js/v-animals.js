// Hayvanlar, hayvan sayfası, sürüler, tartım, fotoğraf.
(function () {
const { el, fmtDate, fmtNum, money, formSheet, list, item, badge, stat, tabs, section, button, toast, confirmBox, tagLabel, bars } = UI;
const go = (h) => App.go(h);
const speciesOpts = () => App.settings().species.map((s) => [s, t(s)]);
const herdOpts = () => DB.all('herd').map((h) => [h.id, h.name]).sort((a, b) => a[1].localeCompare(b[1]));
const paddockOpts = () => DB.all('paddock').map((p) => [p.id, p.name]).sort((a, b) => a[1].localeCompare(b[1]));
const byTag = (a, b) => a.tag.localeCompare(b.tag, undefined, { numeric: true });
const activeAnimals = (f) => DB.all('animal').filter((a) => a.status === 'active' && (!f || f(a))).sort(byTag);
const name = (type, id) => DB.get(id)?.name || '—';
const ageOf = (a) => D.ageText(a.birthDate, a.status === 'active' ? null : a.statusDate, [t('unitD'), t('unitMo'), t('unitY')]);
const purposeOpts = () => D.PURPOSES.map((p) => [p, t(p === 'breeding' ? 'purposeBreed' : 'purposeFatten')]);
const purposeName = (p) => (p === 'breeding' ? t('purposeBreed') : p === 'fattening' ? t('purposeFatten') : '');
const classOf = (a) => D.ageClass(DB, a);
const className = (a) => { const c = classOf(a); return c ? t('ac_' + c) : ''; };
const lactOf = (a) => D.lactation(DB, a);
const statusKind = { active: 'ok', sold: 'info', dead: 'bad', archived: '' };

async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const k = Math.min(1, 1000 / Math.max(img.width, img.height));
    const c = el('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.72);
  } finally { URL.revokeObjectURL(url); }
}

function checkParents(selfId, species, motherId, fatherId) {
  for (const [pid, sex] of [[motherId, 'f'], [fatherId, 'm']]) {
    if (!pid) continue;
    const p = DB.get(pid);
    const label = t(sex === 'f' ? 'mother' : 'father') + ': ' + p.tag;
    if (pid === selfId || p.sex !== sex || p.species !== species) throw new Error(label);
    const seen = new Set(), stack = [pid]; // kendi soyundan ebeveyn seçilemez
    while (stack.length) { const x = DB.get(stack.pop()); if (!x || seen.has(x.id)) continue; seen.add(x.id); if (x.id === selfId) throw new Error(label); stack.push(x.motherId, x.fatherId); }
  }
}

function animalForm(a, preset = {}) {
  const st = App.settings();
  const initial = a ? { ...a, color: I18N.term(a.color) } : { species: st.species[0], sex: 'f', ...preset };
  formSheet({
    title: a ? t('edit') : t('newAnimal'),
    values: initial, custom: 'animal',
    fields: [
      { k: 'tag', label: t('tag'), req: true, scan: true }, { k: 'farmTag', label: `${t('farmTag')} (${t('optional')})`, scan: true }, { k: 'name', label: t('name') },
      { k: 'species', label: t('species'), type: 'select', options: speciesOpts(), req: true },
      { k: 'sex', label: t('sex'), type: 'select', options: [['f', t('female')], ['m', t('male')]], req: true },
      { k: 'breed', label: t('breed'), type: 'addable', options: (v) => Breeds.options(v.species || initial.species, v.breed), addLabel: t('addBreed'),
        onAdd: App.can('breed', 'c') ? (name, inputs) => Breeds.add(inputs.species.input.value, name) : null },
      { k: 'color', label: t('color'), suggest: st.colors },
      { k: 'birthDate', label: t('birthDate'), type: 'date' }, { k: 'birthWeight', label: t('birthWeight'), type: 'number' },
      { k: 'motherId', label: t('motherTag'), type: 'animal', list: DB.all('animal').filter((x) => x.sex === 'f') },
      { k: 'fatherId', label: t('fatherTag'), type: 'animal', list: DB.all('animal').filter((x) => x.sex === 'm') },
      { k: 'purpose', label: t('purpose'), type: 'select', options: purposeOpts() },
      { k: 'lact', label: `${t('lactation')} (— = ${t('lactAuto')})`, type: 'select', options: [['yes', t('lactYes')], ['dry', t('lactDryOpt')]] },
      { k: 'herdId', label: t('herd'), type: 'select', options: herdOpts() },
      a ? null : { k: 'paddockId', label: t('paddock'), type: 'select', options: paddockOpts() },
      { k: 'note', label: t('note'), type: 'textarea' },
      { k: 'photo', label: t('addPhoto'), type: 'file' }
    ],
    onInput(form) {
      if (form.inputs.lact) form.inputs.lact.node.hidden = form.inputs.sex.input.value !== 'f';
      // her form kendi tür seçimini izler ("Kaydet ve yeni" ile yeniden açılan form dahil)
      const next = form.inputs.species.input.value, prev = form.species;
      form.species = next;
      if (prev === undefined || next === prev) return;
      const sel = form.inputs.breed.input;
      sel.replaceChildren(el('option', { value: '' }, '—'), ...Breeds.options(next).map(([v, l]) => el('option', { value: v }, l)));
      sel.value = '';
    },
    saveNew: a ? null : (d) => ({ species: d.species, sex: d.sex, purpose: d.purpose, breed: d.breed, color: d.color, birthDate: d.birthDate, herdId: d.herdId, paddockId: d.paddockId }),
    async onSave({ photo, ...d }) {
      const lower = D.fold(d.tag);
      if (DB.all('animal').some((x) => x.id !== a?.id && D.fold(x.tag) === lower)) throw new Error(t('tagExists'));
      const own = D.fold(d.farmTag || '');
      if (own && DB.all('animal').some((x) => x.id !== a?.id && D.fold(x.farmTag || '') === own)) throw new Error(`${t('tagExists')}: ${t('farmTag')} ${d.farmTag}`);
      if (d.birthDate && d.birthDate > D.today()) throw new Error(t('errDate'));
      // doğum kaydı sınıra takılmaz: olan olay her zaman kaydedilebilir
      if (!a && !Plans.roomFor(1)) throw new Error(`${t('planLimit')} (${Plans.limit('animals')})`);
      checkParents(a?.id, d.species, d.motherId, d.fatherId);
      const rec = { status: 'active', ...a, ...d, t: 'animal', id: a?.id || DB.uid() };
      const batch = [rec];
      if (!a && d.paddockId) batch.push({ t: 'move', animalId: rec.id, from: '', to: d.paddockId, date: D.today(), reason: 'routine' });
      if (photo) batch.push({ t: 'photo', animalId: rec.id, date: D.today(), data: await shrink(photo) });
      await DB.put(batch);
    }
  });
}

// ---- liste ----
const F = { q: '', species: '', breed: '', sex: '', status: 'active', herd: '', purpose: '', cls: '', lact: '', open: false };
let selecting = false; const sel = new Set();

// küçük resimler her çizimde bir kez toplanır
let thumbs = null;
function avatar(a) {
  if (!thumbs) {
    thumbs = new Map();
    DB.all('photo').forEach((p) => { const old = thumbs.get(p.animalId); if (!old || old.u < p.u) thumbs.set(p.animalId, p); });
    setTimeout(() => { thumbs = null; });
  }
  const data = thumbs.get(a.id)?.data;
  return el('span.avatar.' + a.species, { 'aria-hidden': 'true' }, /^data:image\//.test(data || '') ? el('img', { src: data, alt: '' }) : [...t(a.species)][0]);
}

function animalRow(a, onClick) {
  return item(tagLabel(a), [a.farmTag && `${t('farmTag')}: ${a.farmTag}`, t(a.species), t(a.sex === 'f' ? 'female' : 'male'), I18N.breed(a.breed), ageOf(a), className(a), purposeName(a.purpose), lactOf(a)?.on ? t('lactating') : '', a.herdId && name('herd', a.herdId)].filter(Boolean).join(' · '),
    a.status !== 'active' ? badge(t(a.status), statusKind[a.status]) : (a.paddockId ? el('small', name('paddock', a.paddockId)) : null), onClick || (() => go('animal/' + a.id)), avatar(a));
}

function animalsView() {
  const results = el('div'), bar = el('div.bulkbar', { hidden: true }), count = el('p.hint');
  let rows = [];
  const draw = () => {
    const q = D.fold(F.q).trim();
    rows = DB.all('animal').filter((a) => (!F.species || a.species === F.species) && (!F.breed || a.breed === F.breed) && (!F.sex || a.sex === F.sex) && (!F.status || a.status === F.status) && (!F.herd || a.herdId === F.herd) && (!F.purpose || (F.purpose === 'none' ? !a.purpose : a.purpose === F.purpose)) && (!F.cls || classOf(a) === F.cls) && (!F.lact || (F.lact === 'yes') === !!lactOf(a)?.on)
      && (!q || D.fold(a.tag).includes(q) || D.fold(a.farmTag || '').includes(q) || D.fold((a.name || '')).includes(q))).sort(byTag);
    count.textContent = `${t('total')}: ${rows.length}`;
    results.replaceChildren(list(rows, (a) => {
      if (!selecting) return animalRow(a);
      const n = animalRow(a, () => { sel.has(a.id) ? sel.delete(a.id) : sel.add(a.id); n.classList.toggle('sel', sel.has(a.id)); drawBar(); });
      n.classList.toggle('sel', sel.has(a.id)); return n;
    }));
    drawBar();
  };
  const chosen = () => [...sel].map(DB.get).filter(Boolean);
  const need = (fn) => () => chosen().length ? fn(chosen()) : toast(t('pickAnimals'));
  const drawBar = () => {
    bar.hidden = !selecting; if (!selecting) return;
    bar.replaceChildren(el('b', `${sel.size} ${t('selected')}`),
      button(t('selectAll'), () => { rows.forEach((a) => sel.add(a.id)); draw(); }, 'ghost small'),
      App.can('move', 'c') && button(t('assignPaddock'), need((l) => Ops.moveForm(l.map((a) => a.id))), 'small'),
      App.can('animal', 'u') && button(t('assignPurpose'), need((l) => assignPurpose(l)), 'small'),
      App.can('herd', 'u') && button(t('assignHerd'), need((l) => assignHerd(l)), 'small'),
      App.can('weight', 'c') && button(t('bulkWeigh'), need((l) => bulkWeigh(l)), 'small'),
      App.can('health', 'c') && button(t('bulkHealth'), need((l) => Ops.healthForm({ animals: l.map((a) => a.id) })), 'small'),
      App.role() === 'owner' && button(t('changeStatus'), need((l) => statusForm(l)), 'small'),
      App.role() === 'owner' && button(t('archive'), need(async (l) => { if (await confirmBox(`${l.length} × ${t('archive')}? ${t('historyKept')}`)) { await setStatus(l, 'archived', D.today(), ''); sel.clear(); App.render(); } }), 'small'));
  };
  const filter = (key, label, opts) => { const s = el('select', { 'aria-label': label, onchange: () => { F[key] = s.value; draw(); } }, el('option', { value: '' }, `${label}: ${t('all')}`), opts.map(([v, l]) => el('option', { value: v }, l))); s.value = F[key]; return s; };
  const breeds = [...new Set(DB.all('animal').map((a) => a.breed).filter(Boolean))].sort();
  const search = el('input.searchbox', { type: 'search', id: 'search', placeholder: t('searchAnimal'), value: F.q, oninput: (e) => { F.q = e.target.value; if (F.q && F.status === 'active') F.status = ''; draw(); statusSel.value = F.status; } });
  const statusSel = filter('status', t('status'), ['active', 'sold', 'dead', 'archived'].map((s) => [s, t(s)]));
  draw();
  const panel = el('div.filters', { hidden: !F.open }, filter('species', t('species'), speciesOpts()), statusSel, filter('herd', t('herd'), herdOpts()), filter('sex', t('sex'), [['f', t('female')], ['m', t('male')]]), filter('breed', t('breed'), breeds.map((b) => [b, I18N.breed(b)])),
    filter('purpose', t('purpose'), [...purposeOpts(), ['none', t('purposeNone')]]), filter('cls', t('ageClass'), D.AGE_CLASSES.map((c) => [c, t('ac_' + c)])), filter('lact', t('lactation'), [['yes', t('lactating')], ['no', t('lactDry')]]));
  const active = [F.species, F.herd, F.sex, F.breed, F.purpose, F.cls, F.lact, F.status !== 'active'].filter(Boolean).length;
  const toggle = el('button.btn.ghost.square' + (F.open ? '.on' : ''), { type: 'button', id: 'filter-toggle', 'aria-label': t('filters'), 'aria-expanded': String(F.open), onclick: () => { F.open = !F.open; panel.hidden = !F.open; toggle.setAttribute('aria-expanded', String(F.open)); } }, UI.icon('filter'), active ? el('em', String(active)) : null);
  const tools = el('div.toolbar', search, Scan.available() ? Scan.trigger((code) => Scan.open(code)) : null, toggle);
  return [
    tools,
    panel,
    el('div.row', App.can('animal', 'c') && button(t('newAnimal'), () => animalForm(), '', 'plus'), button(selecting ? t('cancel') : t('bulk'), () => { selecting = !selecting; sel.clear(); App.render(); }, 'ghost', 'check'), App.can('animal', 'u') && button(t('assignPurpose'), () => go('purposepick'), '', 'check'), button(t('importTitle'), () => go('io'), 'ghost', 'io')),
    count, bar, results
  ];
}

async function setStatus(animals, status, date, note) {
  const batch = [];
  for (const a of animals) {
    const leave = status !== 'active' && a.paddockId;
    if (leave) batch.push({ t: 'move', animalId: a.id, from: a.paddockId, to: '', date, reason: 'routine' });
    batch.push({ ...a, status, statusDate: date, statusNote: note, paddockId: leave ? '' : a.paddockId });
  }
  await DB.put(batch);
}

function statusForm(animals) {
  formSheet({
    title: t('changeStatus'), values: { status: animals[0].status, date: D.today() },
    fields: [{ type: 'info', label: t('historyKept') },
      { k: 'status', label: t('status'), type: 'select', req: true, options: ['active', 'sold', 'dead', 'archived'].map((s) => [s, t(s)]) },
      { k: 'date', label: t('date'), type: 'date', req: true },
      App.can('txn', 'c') ? { k: 'price', label: t('salePrice'), type: 'number' } : null,
      { k: 'note', label: t('note'), type: 'textarea' }],
    async onSave(d) {
      if (d.status === 'sold') {
        const w = D.withdrawals(DB, d.date);
        if (animals.some((a) => w.get(a.id)?.meat) && !await confirmBox(t('meatWarn'))) return false;
      }
      await setStatus(animals, d.status, d.date, d.note);
      if (d.status === 'sold' && d.price) await DB.save({ t: 'txn', dir: 'income', category: App.settings().catIn[1] || t('catAnimalSale'), amount: d.price, date: d.date, method: 'cash', animalId: animals.length === 1 ? animals[0].id : '', note: animals.map((a) => a.tag).join(', ') });
      sel.clear();
    }
  });
}

// Hızlı amaç seçimi: hayvanları işaretle, tek dokunuşla damızlık ya da besilik/kesimlik yap.
const PP = { q: '', species: '', p: '' };
function purposeView() {
  const chosen = new Set(), results = el('div.plist'), bar = el('div.pickbar'), info = el('p.hint');
  let rows = [];
  const canEdit = App.can('animal', 'u');
  const draw = () => {
    const q = D.fold(PP.q).trim();
    rows = activeAnimals((a) => (!PP.species || a.species === PP.species) && (!PP.p || (PP.p === 'none' ? !a.purpose : a.purpose === PP.p))
      && (!q || D.fold(a.tag).includes(q) || D.fold(a.farmTag || '').includes(q) || D.fold(a.name || '').includes(q)));
    info.textContent = `${t('total')}: ${rows.length}`;
    results.replaceChildren(...(rows.length ? rows.map(row) : [el('p.empty', t('noData'))]));
    drawBar();
  };
  const row = (a) => {
    const cb = el('input', { type: 'checkbox', 'aria-label': tagLabel(a), disabled: !canEdit });
    cb.checked = chosen.has(a.id);
    const n = el('label.item.prow' + (cb.checked ? '.sel' : ''), el('span.pmain', el('b', tagLabel(a)), el('small', [t(a.species), t(a.sex === 'f' ? 'female' : 'male'), ageOf(a), className(a)].filter(Boolean).join(' · '))),
      a.purpose ? badge(purposeName(a.purpose), a.purpose === 'breeding' ? 'ok' : 'info') : el('small.dim', t('purposeNone')), cb);
    cb.onchange = () => { cb.checked ? chosen.add(a.id) : chosen.delete(a.id); n.classList.toggle('sel', cb.checked); drawBar(); };
    return n;
  };
  const apply = async (purpose) => {
    const list = [...chosen].map(DB.get).filter(Boolean);
    if (!list.length) return toast(t('pickAnimals'));
    await DB.put(list.map((a) => ({ ...a, purpose })));
    toast(`✓ ${list.length} · ${purposeName(purpose) || t('purposeNone')}`);
    chosen.clear(); draw();
  };
  const drawBar = () => {
    const n = chosen.size;
    bar.replaceChildren(el('div.pickinfo', el('b', `${n} ${t('selected')}`), button(t('selectAll'), () => { rows.forEach((a) => chosen.add(a.id)); draw(); }, 'ghost small'), n ? button(t('cancel'), () => { chosen.clear(); draw(); }, 'ghost small') : null),
      canEdit ? el('div.pickbtns', button(t('purposeBreed'), () => apply('breeding'), n ? '' : 'ghost'), button(t('purposeFatten'), () => apply('fattening'), n ? '' : 'ghost'), n ? button(t('purposeNone'), () => apply(''), 'ghost small') : null) : null);
  };
  const seg = el('div.segs', [['', t('all')], ['none', t('purposeNone')], ['breeding', t('purposeBreed')], ['fattening', t('purposeFatten')]].map(([v, l]) => {
    const b = el('button.seg' + (PP.p === v ? '.on' : ''), { type: 'button', onclick: () => { PP.p = v; seg.querySelectorAll('.seg').forEach((x) => x.classList.toggle('on', x === b)); draw(); } }, l); return b;
  }));
  const sp = el('select', { 'aria-label': t('species'), onchange: () => { PP.species = sp.value; draw(); } }, el('option', { value: '' }, `${t('species')}: ${t('all')}`), speciesOpts().map(([v, l]) => el('option', { value: v }, l)));
  sp.value = PP.species;
  const search = el('input.searchbox', { type: 'search', placeholder: t('searchAnimal'), value: PP.q, oninput: (e) => { PP.q = e.target.value; draw(); } });
  draw();
  return [seg, search, sp, button(t('rPurpose'), () => go('reports/rPurpose'), 'ghost', 'reports'), info, results, bar];
}

function assignPurpose(animals) {
  formSheet({ title: t('assignPurpose'), fields: [{ k: 'purpose', label: t('purpose'), type: 'select', options: purposeOpts() }],
    async onSave({ purpose }) { await DB.put(animals.map((a) => ({ ...DB.get(a.id), purpose: purpose || '' }))); sel.clear(); } });
}

function assignHerd(animals) {
  formSheet({ title: t('assignHerd'), fields: [{ type: 'info', label: t('oneHerd') }, { k: 'herdId', label: t('herd'), type: 'select', options: herdOpts() }],
    async onSave({ herdId }) { await DB.put(animals.map((a) => ({ ...DB.get(a.id), herdId }))); sel.clear(); } });
}

function weighForm(a) {
  formSheet({ title: t('weigh') + ' — ' + (a ? a.tag : ''), custom: 'weight', values: { date: D.today(), animalId: a?.id },
    fields: [{ k: 'animalId', label: t('tag'), type: 'animal', req: true, list: activeAnimals() }, { k: 'date', label: t('date'), type: 'date', req: true }, { k: 'kg', label: t('kg'), type: 'number', req: true }, { k: 'note', label: t('note') }],
    saveNew: (d) => ({ date: d.date }),
    async onSave(d) { if (!d.kg) throw new Error(t('required')); await DB.save({ t: 'weight', ...d }); } });
}

function bulkWeigh(animals) {
  if (!animals) {
    return formSheet({ title: t('bulkWeigh'), fields: [{ k: 'animals', label: t('pickAnimals'), type: 'animals', list: activeAnimals(), req: true }], submit: t('ok'),
      onSave(d) { setTimeout(() => bulkWeigh(d.animals.map(DB.get))); } });
  }
  formSheet({ title: t('bulkWeigh'), values: { date: D.today() },
    fields: [{ k: 'date', label: t('date'), type: 'date', req: true }, ...animals.map((a) => ({ k: 'w_' + a.id, label: tagLabel(a) + ' — kg', type: 'number' }))],
    async onSave(d) {
      const batch = animals.filter((a) => d['w_' + a.id]).map((a) => ({ t: 'weight', animalId: a.id, date: d.date, kg: d['w_' + a.id] }));
      if (!batch.length) throw new Error(t('required'));
      await DB.put(batch); sel.clear();
    } });
}

// ---- soy ağacı ----
function tree(id, gens, link = true) {
  const a = id && DB.get(id);
  const box = el((link && a ? 'button' : 'div') + '.node' + (a ? '.' + a.sex : '.none'), { onclick: link && a ? () => go('animal/' + a.id) : null },
    a ? [el('b', a.tag), el('small', [a.name, I18N.breed(a.breed), a.birthDate && a.birthDate.slice(0, 4)].filter(Boolean).join(' · '))] : el('small', t('unknown')));
  if (gens <= 1) return el('div.tree', box);
  return el('div.tree', box, el('div.parents', tree(a?.fatherId, gens - 1, link), tree(a?.motherId, gens - 1, link)));
}
function certificate(a, gens) {
  const F2 = D.kinshipCalc(DB.get).offspringF(a.motherId, a.fatherId);
  UI.printDoc(`${t('certificate')} — ${a.tag}`,
    el('p', [tagLabel(a), t(a.species), I18N.breed(a.breed), t(a.sex === 'f' ? 'female' : 'male'), fmtDate(a.birthDate)].filter(Boolean).join(' · ')),
    el('p', `${t('inbreed')} (F): %${fmtNum(F2 * 100, 2)}`),
    el('p', `${t('generations')}: ${gens}`), tree(a.id, gens + 1, false));
}

// ---- hayvan sayfası ----
const sorted = (type, id, key = 'animalId') => DB.all(type).filter((x) => x[key] === id).sort((a, b) => b.date.localeCompare(a.date) || b.u - a.u);

function events(a) {
  const ev = [];
  if (a.birthDate) ev.push([a.birthDate, t('birth'), '']);
  sorted('health', a.id).forEach((h) => ev.push([h.date, t(h.kind), h.drug || h.diagnosis || '', () => Ops.healthDetail(h)]));
  sorted('weight', a.id).forEach((w) => ev.push([w.date, t('weigh'), [fmtNum(w.kg) + ' kg', Custom.text('weight', w)].filter(Boolean).join(' · '), () => del(w)]));
  Custom.modules().forEach((m) => Custom.entries(m).filter((e) => e.animalId === a.id).forEach((e) => ev.push([e.date, m.name, Custom.summary(m, e), () => Custom.entryDetail(m, e)])));
  sorted('milk', a.id).forEach((m) => ev.push([m.date, t('milk'), fmtNum(m.liters) + ' L', () => del(m)]));
  sorted('move', a.id).forEach((m) => ev.push([m.date, t('moveAnimals'), `${name('paddock', m.from)} → ${name('paddock', m.to)} (${t(m.reason === 'capacity' ? 'capacityR' : m.reason)})`]));
  DB.all('mating').filter((m) => m.femaleId === a.id || m.maleId === a.id).forEach((m) => ev.push([m.date, t('mating'), `${DB.get(m.femaleId)?.tag || '—'} × ${DB.get(m.maleId)?.tag || m.sireText || '—'} · ${t(m.status)}`, () => Ops.matingDetail(m)]));
  sorted('birth', a.id, 'motherId').forEach((b) => ev.push([b.date, t('birth'), `${t('bornCount')}: ${b.count}`]));
  if (a.status !== 'active') ev.push([a.statusDate, t(a.status), a.statusNote || '']);
  return ev.sort((x, y) => y[0].localeCompare(x[0]));
}
async function del(rec) { if (App.role() === 'owner' && await confirmBox(t('confirmDel'))) { await DB.remove([rec.id]); App.render(); } }

function weightsCard(a) {
  const w = sorted('weight', a.id);
  const rows = w.slice(0, 12).map((x, i) => {
    const prev = w[i + 1], days = prev ? D.diffDays(prev.date, x.date) : 0;
    return [fmtDate(x.date), x.kg, days > 0 ? `${fmtNum((x.kg - prev.kg) / days * 1000, 0)} g/${t('days')} · ${fmtNum(x.kg)} kg` : `${fmtNum(x.kg)} kg`];
  });
  return section(t('weighings'), App.can('weight', 'c') && button(t('add'), () => weighForm(a), 'small'), rows.length ? bars(rows.reverse()) : el('p.empty', t('noData')));
}

function animalView([id, tab = 'info']) {
  const a = DB.get(id);
  if (!a) return [el('p.empty', t('noData'))];
  const w = D.withdrawals(DB).get(a.id);
  const kv = (k, v, onclick) => el('div.kv', el('span', k), onclick ? el('button.link', { onclick }, v) : el('b', v || '—'));
  const parent = (pid) => pid && DB.get(pid) ? [tagLabel(DB.get(pid)), () => go('animal/' + pid)] : ['—'];
  const head = el('div.hero',
    el('div.grow', el('h2', tagLabel(a)), el('p', [t(a.species), t(a.sex === 'f' ? 'female' : 'male'), I18N.breed(a.breed), ageOf(a)].filter(Boolean).join(' · ')),
      badge(t(a.status), statusKind[a.status]), w?.meat ? badge(`${t('meatUntil')} ${fmtDate(w.meat)}`, 'bad') : null, w?.milk ? badge(`${t('milkUntil')} ${fmtDate(w.milk)}`, 'bad') : null),
    el('div.col', App.can('animal', 'u') && button(t('edit'), () => animalForm(a), 'ghost small', 'edit'), App.role() === 'owner' && button(t('changeStatus'), () => statusForm([a]), 'ghost small')));
  const defs = [['info', t('info')], ['health', t('health')], ['repro', t('repro')], ['yield', t('yieldTab')], ['paddock', t('paddock')], ['genetics', t('genetics')], ['history', t('history')], ['photos', t('photos')]];
  let body;
  if (tab === 'info') {
    const last = sorted('health', a.id)[0], kg = sorted('weight', a.id)[0], p = parent;
    body = [el('section.card', kv(t('tag'), a.tag), a.farmTag ? kv(t('farmTag'), a.farmTag) : null, kv(t('name'), a.name), kv(t('birthDate'), a.birthDate && fmtDate(a.birthDate)), kv(t('breed'), I18N.breed(a.breed)), kv(t('color'), I18N.term(a.color)), kv(t('purpose'), purposeName(a.purpose)), kv(t('ageClass'), className(a)), lactOf(a)?.on ? kv(t('lactation'), `${t('lactating')}${lactOf(a).dim !== null ? ` · ${t('daysInMilk')}: ${lactOf(a).dim}` : ''}`) : null,
      kv(t('herd'), a.herdId && name('herd', a.herdId), a.herdId ? () => go('herd/' + a.herdId) : null), kv(t('paddock'), a.paddockId && name('paddock', a.paddockId), a.paddockId ? () => go('paddock/' + a.paddockId) : null),
      kv(t('mother'), ...p(a.motherId)), kv(t('father'), ...p(a.fatherId)), kv(t('lastWeight'), kg && `${fmtNum(kg.kg)} kg (${fmtDate(kg.date)})`),
      kv(t('newHealth'), last && `${fmtDate(last.date)} · ${t(last.kind)} ${last.drug || last.diagnosis || ''}`), a.birthWeight ? kv(t('birthWeight'), fmtNum(a.birthWeight, 2)) : null, a.note ? kv(t('note'), a.note) : null, Custom.rows('animal', a).map(([k, v]) => kv(k, v))),
      Custom.animalSections(a),
      weightsCard(a), section(t('pedigree'), null, el('div.scroll', tree(a.id, 3)))];
  } else if (tab === 'health') {
    body = [App.can('health', 'c') && button(t('newHealth'), () => Ops.healthForm({ animals: [a.id] }), '', 'plus'), App.can('rx', 'c') && Plans.allows('rx') ? button(t('newRx'), () => Rx.rxForm(null, { animals: [a.id] }), 'ghost', 'rx') : null,
      list(sorted('health', a.id), Ops.healthRow), Rx.forAnimal(a)];
  } else if (tab === 'repro') {
    const m = DB.all('mating').filter((x) => x.femaleId === a.id || x.maleId === a.id).sort((x, y) => y.date.localeCompare(x.date));
    const kids = DB.all('animal').filter((x) => x.motherId === a.id || x.fatherId === a.id);
    body = [el('div.row', App.can('mating', 'c') && button(t('newMating'), () => Ops.matingForm(a.sex === 'f' ? { dams: [a.id] } : { maleId: a.id }), '', 'plus'), a.sex === 'f' && App.can('birth', 'c') && button(t('newBirth'), () => Ops.birthForm(null, a), 'ghost', 'repro')),
      section(t('mating'), null, list(m, Ops.matingRow)), section(`${t('offspring')} (${kids.length})`, null, list(kids.sort(byTag), (x) => animalRow(x)))];
  } else if (tab === 'yield') {
    body = [weightsCard(a), a.sex === 'f' ? section(t('milk'), App.can('milk', 'c') && button(t('add'), () => Ops.milkForm(a), 'small'),
      el('p', `${t('total')}: ${fmtNum(D.sum(sorted('milk', a.id), (x) => x.liters))} L`), list(sorted('milk', a.id), (m) => item(fmtDate(m.date), t(m.session === 'day' ? 'wholeDay' : m.session), fmtNum(m.liters) + ' L', () => del(m)))) : null];
  } else if (tab === 'paddock') {
    const moves = sorted('move', a.id);
    body = [App.can('move', 'c') && button(t('assignPaddock'), () => Ops.moveForm([a.id]), '', 'move'),
      list(moves, (m) => { const i = moves.indexOf(m); const end = i ? moves[i - 1].date : D.today(); return item(m.to ? name('paddock', m.to) : t('noPaddock'), `${fmtDate(m.date)} · ${t(m.reason === 'capacity' ? 'capacityR' : m.reason)}`, `${Math.max(0, D.diffDays(m.date, end))} ${t('days')}`); })];
  } else if (tab === 'genetics') {
    body = [!Plans.allows('genetics') ? Plans.notice('genetics') : section(t('certificate'), null, el('div.row', button(`3 ${t('generations')} PDF`, () => certificate(a, 3), 'ghost', 'print'), button(`4 ${t('generations')} PDF`, () => certificate(a, 4), 'ghost', 'print'), button(t('pairSuggest'), () => { Genetics.target = a.id; go('genetics/suggest'); }, '', 'genetics'))),
      section(t('pedigree'), null, el('div.scroll', tree(a.id, 4))),
      section(t('trait'), App.can('trait', 'c') && button(t('add'), () => formSheet({ title: t('newTrait'), values: { date: D.today() }, fields: [{ k: 'name', label: t('trait'), req: true, suggest: [...new Set(DB.all('trait').map((x) => x.name))] }, { k: 'value', label: t('value'), req: true }, { k: 'date', label: t('date'), type: 'date', req: true }], onSave: (d) => DB.save({ t: 'trait', animalId: a.id, ...d }) }), 'small'),
        list(sorted('trait', a.id), (x) => item(x.name, fmtDate(x.date), x.value, () => del(x)))),
      section(t('gtest'), App.can('gtest', 'c') && button(t('add'), () => formSheet({ title: t('gtest'), values: { date: D.today() }, fields: [{ k: 'test', label: t('testName'), req: true }, { k: 'result', label: t('result'), req: true }, { k: 'date', label: t('date'), type: 'date', req: true }], onSave: (d) => DB.save({ t: 'gtest', animalId: a.id, ...d }) }), 'small'),
        list(sorted('gtest', a.id), (x) => item(x.test, fmtDate(x.date), x.result, () => del(x))))];
  } else if (tab === 'history') {
    body = [list(events(a), ([d, title, sub, click]) => item(title, sub, el('small', fmtDate(d)), click))];
  } else {
    const input = el('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async () => { try { if (input.files[0]) { await DB.save({ t: 'photo', animalId: a.id, date: D.today(), data: await shrink(input.files[0]) }); App.render(); } } catch (e) { toast(t('fileError')); } } });
    body = [App.can('photo', 'c') && button(t('addPhoto'), () => input.click(), '', 'camera'), input,
      el('div.gallery', sorted('photo', a.id).map((p) => el('figure', el('img', { src: /^data:image\//.test(p.data) ? p.data : '', alt: a.tag, onclick: () => del(p) }), el('figcaption', fmtDate(p.date)))))];
  }
  const delBtn = App.role() === 'owner' && tab === 'info' ? button(t('del'), async () => {
    const linked = ['health', 'weight', 'milk', 'mating', 'birth', 'centry', 'care'].some((ty) => DB.all(ty).some((x) => [x.animalId, x.femaleId, x.maleId, x.motherId].includes(a.id))) || ['rx', 'deal'].some((ty) => DB.all(ty).some((x) => x.animalIds?.includes(a.id))) || DB.all('animal').some((x) => x.motherId === a.id || x.fatherId === a.id);
    if (linked) return toast(t('historyKept'));
    if (await confirmBox(t('confirmDel'))) { await DB.remove([a.id, ...DB.all('move').concat(DB.all('photo')).filter((x) => x.animalId === a.id).map((x) => x.id)]); go('animals'); }
  }, 'ghost danger', 'trash') : null;
  return [head, tabs(defs, tab, (k) => location.replace('#/animal/' + a.id + '/' + k)), body, delBtn];
}

// ---- sürüler ----
function herdForm(h) {
  formSheet({ title: h ? t('edit') : t('newHerd'), custom: 'herd', values: h || {}, fields: [{ k: 'name', label: t('name'), req: true }, { k: 'desc', label: t('desc'), type: 'textarea' }], onSave: (d) => DB.save({ ...h, ...d, t: 'herd' }) });
}
function herdsView() {
  return [App.can('herd', 'c') && button(t('newHerd'), () => herdForm(), '', 'plus'),
    list(DB.all('herd').sort((a, b) => a.name.localeCompare(b.name)), (h) => item(h.name, h.desc, badge(String(activeAnimals((a) => a.herdId === h.id).length)), () => go('herd/' + h.id)))];
}
function herdView([id]) {
  const h = DB.get(id);
  if (!h) return [el('p.empty', t('noData'))];
  const all = DB.all('animal').filter((a) => a.herdId === id), act = all.filter((a) => a.status === 'active').sort(byTag);
  const dist = {}; act.forEach((a) => { const k = a.paddockId ? name('paddock', a.paddockId) : t('noPaddock'); dist[k] = (dist[k] || 0) + 1; });
  const ids = act.map((a) => a.id);
  return [el('div.hero', el('div.grow', el('h2', h.name), el('p', h.desc || ''), Custom.rows('herd', h).length ? el('p', Custom.text('herd', h)) : null), App.can('herd', 'u') && button(t('edit'), () => herdForm(h), 'ghost small', 'edit')),
    el('div.stats', stat(t('activeCount'), act.length), stat(t('female'), act.filter((a) => a.sex === 'f').length), stat(t('male'), act.filter((a) => a.sex === 'm').length), stat(t('sold'), all.filter((a) => a.status === 'sold').length), stat(t('dead'), all.filter((a) => a.status === 'dead').length)),
    el('div.row',
      App.can('herd', 'u') && button(t('addToHerd'), () => formSheet({ title: t('addToHerd'), fields: [{ type: 'info', label: t('oneHerd') }, { k: 'animals', label: t('pickAnimals'), type: 'animals', req: true, list: activeAnimals((a) => a.herdId !== id) }], onSave: (d) => DB.put(d.animals.map((x) => ({ ...DB.get(x), herdId: id }))) }), '', 'plus'),
      App.can('weight', 'c') && act.length ? button(t('bulkWeigh'), () => bulkWeigh(act), 'ghost', 'weight') : null,
      App.can('health', 'c') && act.length ? button(t('bulkHealth'), () => Ops.healthForm({ animals: ids }), 'ghost', 'health') : null,
      App.can('feed', 'c') ? button(t('newFeed'), () => Ops.feedForm(id), 'ghost', 'feed') : null,
      App.can('milk', 'c') ? button(t('bulkMilk'), () => Ops.bulkMilk(id), 'ghost', 'milk') : null),
    section(t('herdPaddocks'), null, Object.keys(dist).length ? bars(Object.entries(dist)) : el('p.empty', t('noData'))),
    section(t('animals'), null, list(act, (a) => el('div.split', animalRow(a), App.can('herd', 'u') && el('button.iconbtn', { 'aria-label': t('removeFromHerd'), title: t('removeFromHerd'), onclick: async () => { await DB.save({ ...a, herdId: '' }); App.render(); } }, UI.icon('close'))))),
    App.role() === 'owner' && button(t('del'), async () => { if (await confirmBox(t('confirmDel'))) { await DB.put(all.map((a) => ({ ...a, herdId: '' }))); await DB.remove([id]); go('herds'); } }, 'ghost danger', 'trash')];
}

window.Animals = { purposeView, setStatus, animalForm, animalsView, animalView, herdsView, herdView, herdForm, weighForm, bulkWeigh, animalRow, activeAnimals, herdOpts, paddockOpts, speciesOpts, tree, del, byTag };
})();
