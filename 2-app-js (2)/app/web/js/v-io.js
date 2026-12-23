// Raporlar, dışa aktarma, toplu içe aktarma, yedekleme.
(function () {
const { el, fmtDate, formSheet, list, item, badge, section, button, toast, confirmBox, table } = UI;
const tagOf = (id) => DB.get(id)?.tag || '';
const nm = (id) => DB.get(id)?.name || '';
const tr = (k) => (k ? t(k) : '');
const REPORTS = ['rInventory', 'rAnimals', 'rPurpose', 'rAgeClass', 'rLactation', 'rPedigree', 'rCard', 'rRepro', 'rSexRatio', 'rFirstBirth', 'rOffspring', 'rInterval', 'rFertility', 'rInsem', 'rMulti', 'rHealth', 'rGain', 'rYield', 'rFinance', 'rFeed', 'rQurban'];
// kurban/adak ve para raporları yalnız sahibe (kayıtlar çalışan ve veterinere eşitlenmez)
const allowed = () => REPORTS.filter((r) => (r !== 'rFinance' || App.can('txn', 'c')) && (r !== 'rQurban' || App.can('qurban', 'c')));

function build(kind, from = '', to = '') {
  const range = (d) => (!from || d >= from) && (!to || d <= to);
  const byDate = (l) => l.filter((x) => range(x.date)).sort((a, b) => a.date.localeCompare(b.date));
  const H = (...keys) => keys.map((k) => t(k));
  if (Rpt.has(kind)) return Rpt.build(kind, from, to);
  if (kind === 'rAnimals') {
    return [[...H('tag', 'farmTag', 'name', 'species', 'sex', 'breed', 'color', 'birthDate', 'motherTag', 'fatherTag', 'herd', 'paddock', 'status', 'birthWeight', 'lastWeight', 'note'), t('purpose'), t('ageClass'), t('lactation'), ...Custom.columns('animal')],
      ...DB.all('animal').sort(Animals.byTag).map((a) => {
        const w = DB.all('weight').filter((x) => x.animalId === a.id).sort((x, y) => y.date.localeCompare(x.date))[0];
        return [a.tag, a.farmTag || '', a.name || '', t(a.species), t(a.sex === 'f' ? 'female' : 'male'), I18N.breed(a.breed) || '', I18N.term(a.color) || '', a.birthDate || '', tagOf(a.motherId), tagOf(a.fatherId), nm(a.herdId), nm(a.paddockId), t(a.status), a.birthWeight || '', w ? w.kg : '', a.note || '', a.purpose ? t(a.purpose === 'breeding' ? 'purposeBreed' : 'purposeFatten') : '', (() => { const c = D.ageClass(DB, a); return c ? t('ac_' + c) : ''; })(), D.lactation(DB, a)?.on ? t('lactating') : '', ...Custom.cells('animal', a)];
      })];
  }
  if (kind === 'rRepro') {
    const births = DB.all('birth');
    const blank = Custom.columns('mating').map(() => '');
    return [[...H('female', 'sire', 'matingDate', 'status', 'checkDate', 'dueDate', 'birth', 'bornCount', 'stillborn', 'difficulty'), ...Custom.columns('mating')],
      ...byDate(DB.all('mating')).map((m) => { const b = births.find((x) => x.matingId === m.id); return [tagOf(m.femaleId), m.maleId ? tagOf(m.maleId) : m.sireText || '', m.date, t(m.status), m.checkDate || '', m.dueDate || '', b?.date || '', b ? b.count : '', b ? b.stillborn : '', b ? t(b.difficulty) : '', ...Custom.cells('mating', m)]; }),
      ...byDate(births.filter((b) => !b.matingId)).map((b) => [tagOf(b.motherId), tagOf(b.fatherId), '', t('born'), '', '', b.date, b.count, b.stillborn, t(b.difficulty), ...blank])];
  }
  if (kind === 'rHealth') {
    return [[...H('date', 'tag', 'type', 'drug', 'diagnosis', 'symptoms', 'severity', 'recovery', 'dose', 'qty', 'vet', 'meatDays', 'milkDays', 'nextDate', 'note'), ...Custom.columns('health')],
      ...byDate(DB.all('health')).map((h) => [h.date, tagOf(h.animalId), t(h.kind), h.drug || '', h.diagnosis || '', h.symptoms || '', tr(h.severity), tr(h.recovery), Ops.doseOf(h) || '', h.qty || '', h.vet || '', h.meatDays || '', h.milkDays || '', h.nextDate || '', h.note || '', ...Custom.cells('health', h)])];
  }
  if (kind === 'rYield') {
    const rows = new Map();
    const row = (key, label, herd) => { if (!rows.has(key)) rows.set(key, { label, herd, L: 0, n: 0, days: new Set(), w: [] }); return rows.get(key); };
    byDate(DB.all('milk')).forEach((m) => { const r = m.animalId ? row(m.animalId, tagOf(m.animalId), nm(DB.get(m.animalId)?.herdId)) : row('h' + m.herdId, `(${t('total')})`, nm(m.herdId)); r.L += m.liters; r.n++; r.days.add(m.date); });
    byDate(DB.all('weight')).forEach((w) => row(w.animalId, tagOf(w.animalId), nm(DB.get(w.animalId)?.herdId)).w.push(w));
    const r2 = (n) => Math.round(n * 100) / 100;
    return [[t('tag'), t('herd'), t('liters'), t('count'), `${t('liters')} / ${t('days')}`, `${t('kg')} (${t('from')})`, `${t('kg')} (${t('to')})`, `${t('dailyGain')} (g)`],
      ...[...rows.values()].map((r) => { const a = r.w[0], b = r.w.at(-1), d = a ? D.diffDays(a.date, b.date) : 0; return [r.label, r.herd, r.n ? r2(r.L) : '', r.n || '', r.days.size ? r2(r.L / r.days.size) : '', a?.kg ?? '', b?.kg ?? '', d > 0 ? Math.round((b.kg - a.kg) / d * 1000) : '']; })];
  }
  if (kind === 'rFinance') {
    const l = byDate(DB.all('txn'));
    const inc = D.sum(l.filter((x) => x.dir === 'income'), (x) => x.amount), exp = D.sum(l.filter((x) => x.dir === 'expense'), (x) => x.amount);
    const cur = App.settings().currency, r2 = (n) => Math.round(n * 100) / 100;
    const head = [t('date'), t('type'), t('category'), `${t('amount')} (${cur})`, t('method'), t('receipt'), t('tag'), t('note'), ...Custom.columns('txn')];
    const total = (label, v) => head.map((_, i) => ['', t('total'), label, v][i] ?? '');
    return [head,
      ...l.map((x) => [x.date, t(x.dir), I18N.term(x.category), x.amount, tr(x.method), x.receipt || '', tagOf(x.animalId), x.note || '', ...Custom.cells('txn', x)]),
      total(t('income'), r2(inc)), total(t('expense'), r2(exp)), total(t('net'), r2(inc - exp))];
  }
  const sum = (type, key, id) => D.sum(DB.all(type).filter((x) => x[key] === id && range(x.date)), (x) => x.qty);
  return [H('name', 'category', 'unit', 'stockIn', 'consumption', 'onHand'),
    ...DB.all('stock').map((s) => [s.name, t(s.category === 'feed' ? 'feedItem' : s.category), I18N.term(s.unit) || '', sum('stockin', 'stockId', s.id), sum('feed', 'stockId', s.id) + sum('health', 'drugId', s.id), Math.round(D.stockOnHand(DB, s) * 1000) / 1000])];
}

const rtl = () => I18N.rtl;
const stamp = () => D.today();
function exportReport(kind, fmt, from, to) {
  const rows = build(kind, from, to);
  const base = `${t(kind).replace(/\s+/g, '-')}-${stamp()}`;
  if (fmt === 'xlsx') Files.save(base + '.xlsx', Files.xlsx([{ name: t(kind), rows }], rtl()));
  else if (fmt === 'csv') Files.save(base + '.csv', Files.csv(rows));
  else UI.printDoc(t(kind), table(rows));
}
function exportAll() {
  const sheets = allowed().filter((k) => k !== 'rCard').map((k) => ({ name: t(k), rows: build(k) }));
  const raw = (type, title, cols, extra) => {
    const more = extra ? Custom.columns(extra) : [];
    sheets.push({ name: title, rows: [[...cols.map((c) => c[0]), ...more], ...DB.all(type).sort((a, b) => String(a.date || a.name).localeCompare(String(b.date || b.name))).map((x) => [...cols.map((c) => c[1](x) ?? ''), ...(extra ? Custom.cells(extra, x) : [])])] });
  };
  raw('weight', t('weighings'), [[t('date'), (x) => x.date], [t('tag'), (x) => tagOf(x.animalId)], [t('kg'), (x) => x.kg]], 'weight');
  raw('milk', t('milk'), [[t('date'), (x) => x.date], [t('tag'), (x) => tagOf(x.animalId)], [t('herd'), (x) => nm(x.herdId)], [t('session'), (x) => t(x.session === 'day' ? 'wholeDay' : x.session)], [t('liters'), (x) => x.liters], [t('fat'), (x) => x.fat], [t('protein'), (x) => x.protein]], 'milk');
  raw('feed', t('consumption'), [[t('date'), (x) => x.date], [t('herd'), (x) => nm(x.herdId)], [t('feedItem'), (x) => nm(x.stockId)], [t('qty'), (x) => x.qty]]);
  raw('move', t('transfers'), [[t('date'), (x) => x.date], [t('tag'), (x) => tagOf(x.animalId)], [t('from'), (x) => nm(x.from)], [t('to'), (x) => nm(x.to)], [t('reason'), (x) => t(x.reason === 'capacity' ? 'capacityR' : x.reason)]]);
  if (Custom.fields('herd').length) raw('herd', t('herds'), [[t('name'), (x) => x.name], [t('desc'), (x) => x.desc]], 'herd');
  if (Custom.fields('paddock').length) raw('paddock', t('paddocks'), [[t('name'), (x) => x.name], [t('code'), (x) => x.code]], 'paddock');
  if (DB.all('rx').length) sheets.push({ name: t('rxList'), rows: Rx.report() });
  for (const m of Custom.modules()) sheets.push({ name: m.name, rows: Custom.moduleTable(m) });
  sheets.push(...Staff.sheets(), ...Young.sheets(), ...Jobs.sheets(), ...Accounts.sheets());
  Files.save(`my-farm-manager-${stamp()}.xlsx`, Files.xlsx(sheets, rtl()));
}

const R = { from: '', to: '' };
function reportsView([kind]) {
  // paket raporları kapsamasa da tüm veriyi dışa aktarmak her zaman mümkündür
  if (!Plans.allows('reports')) return [Plans.notice('reports'), button(t('exportAll'), exportAll, '', 'backup')];
  const kinds = allowed();
  if (!kinds.includes(kind)) {
    return [el('div.grid2', kinds.map((k) => el('button.tile', { onclick: () => App.go('reports/' + k) }, el('strong', t(k))))), button(t('exportAll'), exportAll, '', 'backup')];
  }
  const date = (k) => el('label.field', el('span', t(k)), el('input', { type: 'date', value: R[k], onchange: (e) => { R[k] = e.target.value; App.render(); } }));
  const rows = build(kind, R.from, R.to);
  return [el('h2', t(kind)), Rpt.controls(kind, App.render), kind === 'rAnimals' || (Rpt.has(kind) && !Rpt.dated(kind)) ? null : el('div.row', date('from'), date('to')),
    el('div.row', button(t('excel'), () => exportReport(kind, 'xlsx', R.from, R.to), '', 'backup'), button(t('csv'), () => exportReport(kind, 'csv', R.from, R.to), 'ghost'), button(t('pdf'), () => exportReport(kind, 'pdf', R.from, R.to), 'ghost', 'print')),
    el('p.hint', `${t('preview')} · ${rows.length - 1} ${t('rows')}`), el('div.scroll', table(rows.slice(0, 51)))];
}

// ---- içe aktarma ----
const COLS = ['tag', 'farmTag', 'name', 'species', 'sex', 'breed', 'color', 'birthDate', 'motherTag', 'fatherTag', 'herd', 'paddock', 'birthWeight', 'note'];
const norm = (s) => D.fold(String(s || '')).replace(/[ıİ]/g, 'i').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/\(.*?\)|\*/g, '').replace(/[^\p{L}\p{M}\p{N}]/gu, '');
const EXTRA = { tag: ['küpe', 'küpe no', 'küpe numarası', 'devlet küpe numarası', 'tag', 'tag no', 'ear tag', 'tag number'], farmTag: ['işletme küpe', 'işletme küpe numarası', 'farm tag'], name: ['adı', 'isim'], species: ['tür', 'cins'], sex: ['gender'], breed: ['ırkı'], color: ['color'], birthDate: ['doğum', 'dob'], motherTag: ['anne', 'dam', 'mother'], fatherTag: ['baba', 'sire', 'father'] };
let aliasMap;
// sütunlar: hazır alanlar ve kullanıcının hayvan alanları
const importCols = () => [...COLS, ...Custom.fields('animal').map((f) => 'x_' + f.id)];
const colLabel = (k) => (k.startsWith('x_') ? DB.get(k.slice(2))?.label || k : t(k));
function header(label) {
  if (!aliasMap) { aliasMap = new Map(); for (const k of COLS) [...I18N.all(k), ...(EXTRA[k] || [])].forEach((a) => aliasMap.set(norm(a), k)); }
  const builtIn = aliasMap.get(norm(label));
  if (builtIn) return builtIn;
  const own = Custom.fields('animal').find((f) => norm(f.label) === norm(label));
  return own ? 'x_' + own.id : null;
}
const lookup = (groups) => { const m = new Map(); for (const [k, words] of Object.entries(groups)) [...I18N.all(k), ...words].forEach((w) => m.set(norm(w), k)); return (v) => m.get(norm(v)); };
const speciesOf = lookup({ cattle: ['inek', 'boğa', 'dana', 'düve', 'tosun', 'buzağı', 'büyükbaş', 'cow', 'bull'], sheep: ['koç', 'kuzu', 'toklu', 'lamb', 'ram', 'ewe'], goat: ['teke', 'oğlak', 'çebiç', 'kid', 'buck', 'doe'] });
const sexOf = lookup({ female: ['d', 'f', 'dişi'], male: ['e', 'm', 'erkek'] });
function parseDate(v, anyTime) {
  v = String(v || '').trim(); if (!v) return '';
  if (/^\d{5}(\.\d+)?$/.test(v)) return D.addDays('1899-12-30', Math.floor(+v));
  let m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(v);
  if (m) v = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  else if ((m = /^(\d{4})[./-](\d{1,2})[./-](\d{1,2})/.exec(v))) v = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  return D.validDate(v) && (anyTime || v <= D.today()) ? v : null;
}
function analyse(rows, defaults) {
  const hi = rows.findIndex((r) => r.some((c) => header(c) === 'tag'));
  if (hi < 0) throw new Error(t('noHeader'));
  const keys = rows[hi].map(header);
  const seen = new Set(DB.all('animal').map((a) => D.fold(a.tag)));
  const seenOwn = new Set(DB.all('animal').filter((a) => a.farmTag).map((a) => D.fold(a.farmTag)));
  const ok = [], bad = [];
  rows.slice(hi + 1).forEach((r, i) => {
    const o = {}; keys.forEach((k, x) => { if (k && !o[k]) o[k] = String(r[x] || '').trim(); });
    if (!Object.values(o).some(Boolean)) return;
    const errs = [];
    if (!o.tag) errs.push('errTag'); else if (seen.has(D.fold(o.tag))) errs.push('errDup');
    if (o.farmTag && seenOwn.has(D.fold(o.farmTag))) errs.push('errDup');
    const species = o.species ? speciesOf(o.species) : defaults.species;
    if (!species) errs.push('errSpecies');
    const sx = o.sex ? sexOf(o.sex) : null;
    const sex = o.sex ? (sx === 'female' ? 'f' : sx === 'male' ? 'm' : null) : defaults.sex;
    if (!sex) errs.push('errSex');
    const birthDate = parseDate(o.birthDate); if (birthDate === null) errs.push('errDate');
    const x = {};
    for (const f of Custom.fields('animal')) {
      const val = Custom.parse(f, o['x_' + f.id], parseDate);
      if (val === null) errs.push(`${f.label}: ${o['x_' + f.id]}`);
      else if (val !== '') x[f.id] = val;
    }
    if (errs.length) return bad.push({ row: hi + i + 2, tag: o.tag, errs });
    seen.add(D.fold(o.tag)); if (o.farmTag) seenOwn.add(D.fold(o.farmTag));
    const bw = Number(String(o.birthWeight || '').replace(',', '.'));
    ok.push({ ...o, species, sex, birthDate, birthWeight: bw > 0 ? bw : '', x });
  });
  return { ok, bad };
}
async function commit(items) {
  const batch = [], lower = (s) => D.fold(s);
  const named = (type, extra) => { const m = new Map(DB.all(type).map((x) => [lower(x.name), x.id])); return (n) => { if (!n) return ''; if (!m.has(lower(n))) { const id = DB.uid(); m.set(lower(n), id); batch.push({ id, t: type, name: n, ...extra }); } return m.get(lower(n)); }; };
  const herd = named('herd'), pad = named('paddock', { kind: 'barn' });
  if (!Plans.roomFor(items.length)) throw new Error(`${t('planLimit')} (${Plans.limit('animals')})`);
  const tags = new Map(DB.all('animal').map((a) => [lower(a.tag), a]));
  const created = items.map((o) => {
    const a = { id: DB.uid(), t: 'animal', tag: o.tag, farmTag: o.farmTag || '', name: o.name || '', species: o.species, sex: o.sex, breed: I18N.breedKey(o.breed) || '', color: o.color || '', birthDate: o.birthDate, birthWeight: o.birthWeight, note: o.note || '', herdId: herd(o.herd), paddockId: pad(o.paddock), motherId: '', fatherId: '', x: o.x || {}, status: 'active' };
    tags.set(lower(a.tag), a); return [a, o];
  });
  for (const [a, o] of created) {
    for (const [col, key, sex] of [['motherTag', 'motherId', 'f'], ['fatherTag', 'fatherId', 'm']]) {
      const p = o[col] && tags.get(lower(o[col]));
      if (p && p.id !== a.id && p.sex === sex && p.species === a.species) a[key] = p.id;
    }
    batch.push(a);
    if (a.paddockId) batch.push({ t: 'move', animalId: a.id, from: '', to: a.paddockId, date: D.today(), reason: 'routine' });
  }
  // dosyada geçen yeni ırklar listeye eklenir
  if (App.can('breed', 'c')) {
    const known = {};
    for (const [a] of created) {
      if (!a.breed || a.breed.length > 40) continue;
      known[a.species] = known[a.species] || new Set(D.breedList(DB, a.species).map(D.fold));
      if (known[a.species].has(lower(a.breed))) continue;
      known[a.species].add(lower(a.breed));
      batch.push({ id: D.breedId(a.species, a.breed), t: 'breed', species: a.species, name: a.breed, removed: false });
    }
  }
  await DB.put(batch);
  return created.length;
}

let preview = null;
function ioView() {
  const species = el('select', App.settings().species.map((s) => el('option', { value: s }, t(s))));
  const sex = el('select', el('option', { value: 'f' }, t('female')), el('option', { value: 'm' }, t('male')));
  const input = el('input', { type: 'file', id: 'import-file', accept: '.xlsx,.csv,.pdf', hidden: true, onchange: async () => {
    const f = input.files[0]; if (!f) return;
    try {
      if (f.size > 15e6) throw new Error(t('fileError'));
      const ext = f.name.split('.').pop().toLowerCase();
      const buf = await f.arrayBuffer();
      const rows = ext === 'xlsx' ? await Files.readXlsx(buf) : ext === 'pdf' ? await Files.readPdf(buf, importCols(), header) : Files.readCsv(Files.decodeText(buf));
      preview = analyse(rows, { species: species.value, sex: sex.value }); App.render();
    } catch (e) { console.error(e); preview = null; toast(e.message === t('noHeader') ? e.message : t('fileError')); }
    input.value = '';
  } });
  const template = () => {
    const cols = importCols(), sample = { tag: 'TR-0001', species: t(App.settings().species[0]), sex: t('female'), birthDate: '2025-03-15' };
    const rows = [cols.map(colLabel), cols.map((k) => sample[k] || '')];
    Files.save(`${t('animals').replace(/\s+/g, '-')}-template.xlsx`, Files.xlsx([{ name: t('animals'), rows }], rtl()));
  };
  const pdfTemplate = async () => {
    const n = `hayvan-formu-${I18N.lang === 'tr' ? 'tr' : 'en'}.pdf`, as = I18N.lang === 'tr' ? n : 'animal-form.pdf';
    try { Files.save(as, new Uint8Array(await (await fetch('templates/' + n)).arrayBuffer())); } catch (e) { toast(t('fileError')); }
  };
  if (!Plans.allows('import')) preview = null;
  return [!Plans.allows('import') ? Plans.notice('import') : section(t('importTitle'), null, el('p', t('importHelp')),
    el('div.row', button(t('tplExcel'), template, 'ghost', 'backup'), button(t('tplPdf'), pdfTemplate, 'ghost', 'backup')),
    el('div.row', el('label.field', el('span', t('defaultSpecies')), species), el('label.field', el('span', t('defaultSex')), sex)),
    App.can('animal', 'c') && App.role() !== 'vet' ? button(t('chooseFile'), () => input.click(), '', 'io') : el('p.hint', t('noPerm')), input),
  preview ? section(t('preview'), null,
    el('p', el('b', `${t('valid')}: ${preview.ok.length}`), ` · ${t('invalid')}: ${preview.bad.length}`),
    preview.bad.length ? list(preview.bad, (b) => item(`${t('row')} ${b.row} ${b.tag || ''}`, b.errs.map((e) => t(e)).join(', '), badge('!', 'bad'))) : null,
    preview.ok.length ? el('div.scroll', table([importCols().map(colLabel), ...preview.ok.slice(0, 30).map((o) => importCols().map((k) => k === 'species' ? t(o.species) : k === 'sex' ? t(o.sex === 'f' ? 'female' : 'male') : o[k] || ''))])) : null,
    el('div.actions', button(t('cancel'), () => { preview = null; App.render(); }, 'ghost'), preview.ok.length ? button(`${t('importBtn')} (${preview.ok.length})`, async () => { const p = preview; preview = null; try { const n = await commit(p.ok); toast(`${n} ${t('imported')}`); App.go('animals'); } catch (e) { console.error(e); preview = p; toast(e.message.startsWith(t('planLimit')) ? e.message : t('storageError')); App.render(); } }) : null)) : null,
  section(t('exportAll'), null, button(t('exportAll'), exportAll, '', 'backup'), button(t('reports'), () => App.go('reports'), 'ghost', 'reports'))];
}

// ---- yedekleme ----
const TYPES = D.TYPES;
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const ITER = 600000, OLD_ITER = 250000; // tur sayısı yedekte yazılıdır; 1.3 ve öncesi yazmazdı
async function key(pw, salt, iterations) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function backupText(pw) {
  const records = DB.raw().map(({ dirty, ...r }) => r);
  let out = { app: 'surudefterim', v: 1, date: new Date().toISOString(), records };
  if (pw) {
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(pw, salt, ITER), new TextEncoder().encode(JSON.stringify(out)));
    out = { app: 'surudefterim', enc: 1, iter: ITER, salt: Files.b64(salt), iv: Files.b64(iv), data: Files.b64(new Uint8Array(data)) };
  }
  return JSON.stringify(out);
}
async function restoreText(text, pw) {
  let o = JSON.parse(text);
  if (o.app !== 'surudefterim') throw new Error('app');
  if (o.enc) o = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv) }, await key(pw, unb64(o.salt), Math.min(Number(o.iter) || OLD_ITER, 5e6)), unb64(o.data))));
  const rows = o.records.filter((r) => r && typeof r.id === 'string' && TYPES.includes(r.t) && r.u > (DB.rawGet(r.id)?.u || 0)).map((r) => ({ ...r, dirty: 1 }));
  await DB.put(rows, { local: false });
  if (DB.onChange) DB.onChange();
  return rows.length;
}
function backupView() {
  const pw = el('input', { type: 'password', autocomplete: 'new-password' });
  const input = el('input', { type: 'file', id: 'restore-file', accept: '.json,application/json', hidden: true, onchange: async () => {
    const f = input.files[0]; input.value = ''; if (!f) return;
    if (!await confirmBox(t('restoreConfirm'))) return;
    try { const n = await restoreText(await f.text(), pw.value); toast(`${n} ${t('restored')}`); App.render(); } catch (e) { console.error(e); toast(t('badBackup')); }
  } });
  const last = localStorage.getItem('lastBackup');
  return [section(t('backup'), null, el('p', t('backupHelp')), el('label.field', el('span', t('backupPw')), pw),
    el('div.row', button(t('makeBackup'), async () => { Files.save(`my-farm-manager-backup-${stamp()}.json`, await backupText(pw.value)); localStorage.setItem('lastBackup', D.today()); App.render(); }, '', 'backup'), button(t('restore'), () => input.click(), 'ghost', 'io'), input),
    el('p.hint', `${t('lastBackup')}: ${last ? fmtDate(last) : '—'}`))];
}

window.IO = { build, reportsView, ioView, backupView, analyse, commit, backupText, restoreText, header, COLS, TYPES, exportAll };
})();
