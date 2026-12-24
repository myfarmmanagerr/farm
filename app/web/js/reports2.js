// Üreme, envanter, pedigri, karne ve kurban/adak raporları. Satır dizisi üretir: ilk satır başlıktır.
(function () {
const H = (...k) => k.map((x) => t(x));
const A = () => DB.all('animal');
const tagOf = (id) => DB.get(id)?.tag || '';
const nm = (id) => DB.get(id)?.name || '';
const r1 = (n) => Math.round(n * 10) / 10;
const pct = (a, b) => (b ? r1((a / b) * 100) : '');
const avg = (l) => (l.length ? r1(l.reduce((s, x) => s + x, 0) / l.length) : '');
const year = (d) => String(d || '').slice(0, 4);
const state = { animal: '', target: 0 };
const sp = (s) => t(s);

// bir doğumdaki erkek/dişi sayısı: elle girilmişse o, yoksa kayıtlı yavrulardan
function kids(b) {
  if (Number.isFinite(b.males) || Number.isFinite(b.females)) return { m: b.males || 0, f: b.females || 0 };
  const l = (b.offspringIds || []).map(DB.get).filter(Boolean);
  return { m: l.filter((a) => a.sex === 'm').length, f: l.filter((a) => a.sex === 'f').length };
}
const litter = (b) => b.type || ['single', 'single', 'twin', 'triplet'][(b.count || 0) + (b.stillborn || 0)] || 'multiple';
const births = (range) => DB.all('birth').filter((b) => D.validDate(b.date) && range(b.date)).sort((a, b) => a.date.localeCompare(b.date));
const months = (a, b) => Math.round((D.diffDays(a, b) / 30.44) * 10) / 10;
const group = (list, key) => { const m = new Map(); for (const x of list) { const k = key(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); } return [...m.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0]))); };
const speciesYear = (b) => `${year(b.date)}|${DB.get(b.motherId)?.species || ''}`;
const label = (k) => { const [y, s] = k.split('|'); return [y, s ? sp(s) : '—']; };

function inventory() {
  const act = A().filter((a) => a.status === 'active'), unitMo = t('unitMo'), unitY = t('unitY');
  const rows = [[t('invGroup'), t('invItem'), t('female'), t('male'), t('total')]];
  const line = (g, item, l) => rows.push([g, item, l.filter((a) => a.sex === 'f').length, l.filter((a) => a.sex === 'm').length, l.length]);
  for (const s of ['cattle', 'sheep', 'goat']) { const l = act.filter((a) => a.species === s); if (l.length) line(t('invSpecies'), sp(s), l); }
  line(t('invSpecies'), t('total'), act);
  const AG = [[0, 6, `0–6 ${unitMo}`], [6, 12, `6–12 ${unitMo}`], [12, 24, `1–2 ${unitY}`], [24, 48, `2–4 ${unitY}`], [48, 1e9, `4+ ${unitY}`]];
  const ageM = (a) => { const d = D.ageDays(a); return d === null ? null : d / 30.44; };
  for (const s of ['cattle', 'sheep', 'goat']) {
    const l = act.filter((a) => a.species === s); if (!l.length) continue;
    for (const [lo, hi, name] of AG) line(t('invAge'), `${sp(s)} · ${name}`, l.filter((a) => { const m = ageM(a); return m !== null && m >= lo && m < hi; }));
    const u = l.filter((a) => ageM(a) === null); if (u.length) line(t('invAge'), `${sp(s)} · ${t('unknown')}`, u);
  }
  for (const [k, l] of group(act, (a) => `${a.species}|${I18N.breed(a.breed) || t('unknown')}`)) { const [s, b] = k.split('|'); line(t('invBreed'), `${sp(s)} · ${b}`, l); }
  for (const [k, l] of group(act, (a) => nm(a.paddockId) || '—')) line(t('invPaddock'), k, l);
  const gone = A().filter((a) => a.status !== 'active');
  for (const [k, l] of group(gone, (a) => a.status)) line(t('invExit'), t(k), l);
  const wd = D.withdrawals(DB), preg = new Set(DB.all('mating').filter((m) => m.status === 'pregnant').map((m) => m.femaleId));
  line(t('invSpecial'), t('pregnant'), act.filter((a) => preg.has(a.id)));
  line(t('invSpecial'), t('withdrawal'), act.filter((a) => wd.has(a.id)));
  return rows;
}

function sexRatio(range) {
  const rows = [[t('year'), t('species'), t('birth'), t('kidsM'), t('kidsF'), `% ${t('male')}`, `% ${t('female')}`, t('unknown')]];
  for (const [k, l] of group(births(range), speciesYear)) {
    const c = l.reduce((s, b) => { const x = kids(b); return { m: s.m + x.m, f: s.f + x.f, n: s.n + (b.count || 0) }; }, { m: 0, f: 0, n: 0 });
    rows.push([...label(k), l.length, c.m, c.f, pct(c.m, c.m + c.f), pct(c.f, c.m + c.f), Math.max(0, c.n - c.m - c.f)]);
  }
  return rows;
}

function dams(range) {
  const out = [];
  for (const [id, l] of group(births(range), (b) => b.motherId)) { const a = DB.get(id); if (a) out.push({ a, l }); }
  return out.sort((x, y) => String(x.a.tag).localeCompare(String(y.a.tag)));
}

function firstBirth() {
  const rows = [[...H('tag', 'farmTag', 'species', 'breed', 'birthDate'), t('firstBirth'), t('ageMonths'), t('bornCount')]];
  const per = new Map();
  for (const { a, l } of dams(() => true)) {
    const b = l[0], m = D.validDate(a.birthDate) ? months(a.birthDate, b.date) : '';
    rows.push([a.tag, a.farmTag || '', sp(a.species), I18N.breed(a.breed) || '', a.birthDate || '', b.date, m, b.count || 0]);
    if (m !== '') { if (!per.has(a.species)) per.set(a.species, []); per.get(a.species).push(m); }
  }
  for (const [s, l] of per) rows.push(['', '', sp(s), '', '', t('average'), avg(l), '']);
  return rows;
}

function offspring(range) {
  const rows = [[...H('tag', 'farmTag', 'species'), t('birth'), t('totalKids'), t('kidsM'), t('kidsF'), t('stillborn'), t('twinBirths')]];
  const tot = { n: 0, k: 0, m: 0, f: 0, s: 0, tw: 0 };
  for (const { a, l } of dams(range)) {
    const k = l.reduce((s, b) => { const x = kids(b); return { m: s.m + x.m, f: s.f + x.f }; }, { m: 0, f: 0 });
    const live = l.reduce((s, b) => s + (b.count || 0), 0), still = l.reduce((s, b) => s + (b.stillborn || 0), 0), tw = l.filter((b) => litter(b) !== 'single').length;
    rows.push([a.tag, a.farmTag || '', sp(a.species), l.length, live, k.m, k.f, still, tw]);
    Object.assign(tot, { n: tot.n + l.length, k: tot.k + live, m: tot.m + k.m, f: tot.f + k.f, s: tot.s + still, tw: tot.tw + tw });
  }
  rows.push(['', '', t('total'), tot.n, tot.k, tot.m, tot.f, tot.s, tot.tw]);
  return rows;
}

function interval() {
  const rows = [[...H('tag', 'farmTag', 'species'), t('birth'), t('intervalDays'), t('min'), t('max')]];
  const per = new Map();
  for (const { a, l } of dams(() => true)) {
    if (l.length < 2) continue;
    const gaps = l.slice(1).map((b, i) => D.diffDays(l[i].date, b.date)).filter((d) => d > 0);
    if (!gaps.length) continue;
    rows.push([a.tag, a.farmTag || '', sp(a.species), l.length, avg(gaps), Math.min(...gaps), Math.max(...gaps)]);
    per.set(a.species, [...(per.get(a.species) || []), ...gaps]);
  }
  for (const [s, l] of per) rows.push(['', '', sp(s), t('average'), avg(l), Math.min(...l), Math.max(...l)]);
  return rows;
}

// damızlık dişi: damızlık yaşına gelmiş, o yılın başından önce çıkmamış dişiler
function fertility(range) {
  const rows = [[t('year'), t('species'), t('breedingF'), t('damsBirthed'), t('birthRate'), t('liveKids'), t('kidsPer100'), t('perBirth'), t('stillborn')]];
  const dur = App.settings().durations, last = D.today();
  const ys = [...new Set(births(range).map((b) => year(b.date)))];
  for (const y of ys) for (const s of ['cattle', 'sheep', 'goat']) {
    const end = y === year(last) ? last : `${y}-12-31`, adult = dur[s]?.adultM ?? 12;
    const pool = A().filter((a) => a.species === s && a.sex === 'f' && D.validDate(a.birthDate) && D.diffDays(a.birthDate, end) / 30.44 >= adult && !(a.status !== 'active' && a.statusDate && a.statusDate < `${y}-01-01`));
    const l = births(range).filter((b) => year(b.date) === y && DB.get(b.motherId)?.species === s);
    if (!pool.length && !l.length) continue;
    const mothers = new Set(l.map((b) => b.motherId)).size, live = l.reduce((x, b) => x + (b.count || 0), 0), still = l.reduce((x, b) => x + (b.stillborn || 0), 0);
    rows.push([y, sp(s), pool.length, mothers, pct(mothers, pool.length), live, pct(live, pool.length), l.length ? r1(live / l.length) : '', still]);
  }
  return rows;
}

function multiple(range) {
  const rows = [[t('year'), t('species'), t('birth'), t('single'), t('twin'), t('triplet'), t('multiple'), `% ${t('twin')}`, `% ${t('multipleAll')}`]];
  for (const [k, l] of group(births(range), speciesYear)) {
    const c = (x) => l.filter((b) => litter(b) === x).length, multi = l.length - c('single');
    rows.push([...label(k), l.length, c('single'), c('twin'), c('triplet'), c('multiple'), pct(c('twin'), l.length), pct(multi, l.length)]);
  }
  return rows;
}

// Gebelik: gebe ya da doğurmuş; sonuç bekleyenler başarı oranına katılmaz
const good = (m) => m.status === 'pregnant' || m.status === 'born';
function insemination(range) {
  const rows = [[t('year'), t('species'), t('service'), t('mating'), t('conceived'), t('empty'), t('aborted'), t('open'), t('successRate')]];
  const list = DB.all('mating').filter((m) => D.validDate(m.date) && range(m.date));
  for (const [k, l] of group(list, (m) => `${year(m.date)}|${DB.get(m.femaleId)?.species || ''}|${m.service || ''}`)) {
    const [y, s, v] = k.split('|'), c = (f) => l.filter(f).length, done = l.length - c((m) => m.status === 'open');
    rows.push([y, s ? sp(s) : '—', v ? t(v === 'ai' ? 'artificial' : 'natural') : '—', l.length, c(good), c((m) => m.status === 'empty'), c((m) => m.status === 'aborted'), c((m) => m.status === 'open'), pct(c(good), done)]);
  }
  // dişi başına: ilk tohumlamada gebelik, gebelik başına tohumlama sayısı, servis periyodu
  const byFemale = group(list, (m) => m.femaleId);
  let first = 0, tried = 0, services = 0, conceived = 0; const gaps = [];
  for (const [id, l] of byFemale) {
    const s = l.sort((a, b) => a.date.localeCompare(b.date));
    const i = s.findIndex(good);
    if (s[0].status !== 'open') { tried++; if (i === 0) first++; }
    if (i >= 0) { conceived++; services += i + 1; }
    for (const m of s.filter(good)) {
      const prev = births(() => true).filter((b) => b.motherId === id && b.date < m.date).at(-1);
      if (prev) gaps.push(D.diffDays(prev.date, m.date));
    }
  }
  rows.push([], [t('sumTitle'), '', '', '', '', '', '', '', ''],
    [t('firstServiceRate'), '', '', tried, first, '', '', '', pct(first, tried)],
    [t('servicesPerConception'), '', '', conceived, conceived ? r1(services / conceived) : '', '', '', '', ''],
    [t('servicePeriod'), '', '', gaps.length, avg(gaps), '', '', '', '']);
  return rows;
}

function pedigree() {
  const k = D.kinshipCalc(DB.get), p = (a, key) => (a && DB.get(a[key])) || null;
  const rows = [[...H('tag', 'farmTag', 'name', 'sex', 'birthDate', 'mother', 'father'), t('grandMM'), t('grandMF'), t('grandFM'), t('grandFF'), `${t('inbreeding')} %`]];
  for (const a of A().sort((x, y) => String(x.tag).localeCompare(String(y.tag)))) {
    const m = p(a, 'motherId'), f = p(a, 'fatherId');
    rows.push([a.tag, a.farmTag || '', a.name || '', t(a.sex === 'f' ? 'female' : 'male'), a.birthDate || '', m?.tag || '', f?.tag || '',
      p(m, 'motherId')?.tag || '', p(m, 'fatherId')?.tag || '', p(f, 'motherId')?.tag || '', p(f, 'fatherId')?.tag || '', m && f ? Math.round(k.inbreeding(a.id) * 10000) / 100 : '']);
  }
  return rows;
}

// Hayvan karnesi: tek hayvanın tüm dosyası
function card() {
  const a = DB.get(state.animal);
  if (!a) return [[t('tag')], [t('pickAnimal')]];
  const rows = [[t('cardSection'), t('date'), t('type'), t('desc'), t('value')]], sec = (s, l) => l.forEach((x, i) => rows.push([i ? '' : s, ...x]));
  const by = (type) => DB.all(type).filter((x) => x.animalId === a.id).sort((x, y) => x.date.localeCompare(y.date));
  const info = [[a.birthDate || '', t('tag'), a.tag, ''], [a.birthDate || '', t('farmTag'), a.farmTag || '', ''], [a.birthDate || '', t('name'), a.name || '', ''], ['', t('species'), sp(a.species), ''],
    ['', t('sex'), t(a.sex === 'f' ? 'female' : 'male'), ''], ['', t('breed'), I18N.breed(a.breed) || '', ''], ['', t('herd'), nm(a.herdId), ''], ['', t('paddock'), nm(a.paddockId), ''],
    ['', t('mother'), tagOf(a.motherId), ''], ['', t('father'), tagOf(a.fatherId), ''], [a.statusDate || '', t('status'), t(a.status), a.statusNote || '']];
  sec(t('info'), info.map(([d, ty, v, n]) => [d, ty, n, v]));
  sec(t('pedigree'), [['', t('inbreeding') + ' %', '', D.kinshipCalc(DB.get).inbreeding(a.id) * 100 ? Math.round(D.kinshipCalc(DB.get).inbreeding(a.id) * 10000) / 100 : 0]]);
  sec(t('health'), by('health').map((h) => [h.date, t(h.kind), [h.drug, h.diagnosis].filter(Boolean).join(' · '), h.dose || '']));
  sec(t('weighings'), by('weight').map((w) => [w.date, t('kg'), '', w.kg]));
  const own = DB.all('mating').filter((m) => m.femaleId === a.id || m.maleId === a.id).sort((x, y) => x.date.localeCompare(y.date));
  sec(t('mating'), own.map((m) => [m.date, m.femaleId === a.id ? t('female') : t('male'), `${tagOf(m.femaleId)} × ${m.maleId ? tagOf(m.maleId) : m.sireText || ''}`, t(m.status)]));
  const bl = DB.all('birth').filter((b) => b.motherId === a.id).sort((x, y) => x.date.localeCompare(y.date));
  sec(t('birth'), bl.map((b) => { const x = kids(b); return [b.date, t(litter(b)), (b.offspringIds || []).map(tagOf).join(', '), `${x.m} ${t('male')} / ${x.f} ${t('female')}`]; }));
  const milk = by('milk');
  sec(t('milk'), milk.length ? [['', t('total'), `${milk.length} ${t('rows')}`, Math.round(D.sum(milk, (m) => m.liters) * 10) / 10]] : []);
  sec(t('transfers'), by('move').map((m) => [m.date, nm(m.from) || '—', nm(m.to) || '—', '']));
  return rows;
}

function gain(range) {
  const rows = [[...H('tag', 'name', 'species'), t('gFirst'), 'kg', t('gLast'), 'kg', t('days'), `${t('dailyGain')} (g)`, t('gTarget'), t('gBelow')]], target = Number(state.target) || 0;
  for (const [id, l] of group(DB.all('weight').filter((w) => range(w.date)), (w) => w.animalId)) {
    const a = DB.get(id), s = l.sort((x, y) => x.date.localeCompare(y.date)); if (!a || s.length < 2) continue;
    const f = s[0], e = s.at(-1), d = D.diffDays(f.date, e.date); if (d <= 0) continue;
    const g = Math.round(((e.kg - f.kg) / d) * 1000);
    rows.push([a.tag, a.name || '', sp(a.species), f.date, f.kg, e.date, e.kg, d, g, target || '', target ? t(g < target ? 'yes' : 'no') : '']);
  }
  return rows;
}

// ---- kurban / adak ----
function qurban(range) {
  const rows = [[...H('date', 'qKind', 'name', 'phone', 'species', 'tag', 'qShares', 'qPrice', 'qPaid', 'openAmount', 'status', 'qSlaughter', 'qDelivery', 'note'), t('qInAccounts')]];
  const q = DB.all('qurban').filter((x) => !x.date || range(x.date)).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  for (const x of q) rows.push([x.date || '', t('qk_' + x.kind), x.customer || '', x.phone || '', x.species ? sp(x.species) : '', tagOf(x.animalId), x.shares || 1, x.price || 0, x.paid || 0, (x.price || 0) - (x.paid || 0), t('qs_' + x.status), x.slaughterDate || '', x.deliveryDate || '', x.note || '', DB.get('deal-q-' + x.id) ? t('yes') : t('no')]);
  const live = q.filter((x) => x.status !== 'cancelled'), sum = (f) => Math.round(D.sum(live, f) * 100) / 100;
  rows.push(['', t('total'), '', '', '', '', sum((x) => x.shares || 1), sum((x) => x.price), sum((x) => x.paid), sum((x) => (x.price || 0) - (x.paid || 0)), '', '', '', '', '']);
  for (const [k, l] of group(live, (x) => x.kind)) rows.push(['', `${t('qByKind')}: ${t('qk_' + k)}`, l.length, '', '', '', l.reduce((s, x) => s + (x.shares || 1), 0), Math.round(D.sum(l, (x) => x.price) * 100) / 100, Math.round(D.sum(l, (x) => x.paid) * 100) / 100, Math.round(D.sum(l, (x) => (x.price || 0) - (x.paid || 0)) * 100) / 100, '', '', '', '', '']);
  return rows;
}


// ---- amaç, yaş sınıfı ve laktasyon raporları ----
const PURPOSE = (p) => (p === 'breeding' ? t('purposeBreed') : p === 'fattening' ? t('purposeFatten') : t('purposeNone'));
const CLS = (a) => { const c = D.ageClass(DB, a); return c ? t('ac_' + c) : t('unknown'); };
const ageOrder = (a) => { const i = D.AGE_CLASSES.indexOf(D.ageClass(DB, a)); return i < 0 ? 99 : i; };
const lastKg = (id) => { const w = DB.all('weight').filter((x) => x.animalId === id).sort((x, y) => y.date.localeCompare(x.date))[0]; return w ? w.kg : ''; };
const active = () => A().filter((a) => a.status === 'active').sort((x, y) => x.species.localeCompare(y.species) || ageOrder(x) - ageOrder(y) || String(x.tag).localeCompare(String(y.tag), undefined, { numeric: true }));
const ageTxt = (a) => D.ageText(a.birthDate, null, [t('unitD'), t('unitMo'), t('unitY')]) || '';

function purposeReport() {
  const rows = [[...H('tag', 'farmTag', 'species', 'sex'), t('purpose'), t('ageClass'), t('age'), t('breed'), t('lastWeight')]];
  const l = active().sort((x, y) => String(x.purpose || 'z').localeCompare(String(y.purpose || 'z')) || x.species.localeCompare(y.species));
  for (const a of l) rows.push([a.tag, a.farmTag || '', sp(a.species), t(a.sex === 'f' ? 'female' : 'male'), PURPOSE(a.purpose), CLS(a), ageTxt(a), I18N.breed(a.breed) || '', lastKg(a.id)]);
  for (const [k, g] of group(l, (a) => `${a.purpose || 'z'}|${a.species}`)) {
    const [p, s] = k.split('|');
    rows.push(['', '', sp(s), `${t('female')}: ${g.filter((a) => a.sex === 'f').length} / ${t('male')}: ${g.filter((a) => a.sex === 'm').length}`, PURPOSE(p === 'z' ? '' : p), t('total'), g.length, '', '']);
  }
  return rows;
}

function ageClassReport() {
  const rows = [[...H('tag', 'farmTag', 'species', 'sex'), t('ageClass'), t('age'), t('purpose'), t('lactation'), t('breed')]];
  const l = active();
  for (const a of l) rows.push([a.tag, a.farmTag || '', sp(a.species), t(a.sex === 'f' ? 'female' : 'male'), CLS(a), ageTxt(a), PURPOSE(a.purpose), D.lactation(DB, a)?.on ? t('lactating') : '', I18N.breed(a.breed) || '']);
  for (const [k, g] of group(l, (a) => `${a.species}|${String(ageOrder(a)).padStart(2, '0')}|${CLS(a)}`)) {
    const [s, , c] = k.split('|');
    rows.push(['', '', sp(s), `${t('female')}: ${g.filter((a) => a.sex === 'f').length} / ${t('male')}: ${g.filter((a) => a.sex === 'm').length}`, c, t('total'), g.length, '', '']);
  }
  return rows;
}

function lactationReport() {
  const rows = [[...H('tag', 'farmTag', 'species', 'breed'), t('ageClass'), t('lastBirth'), t('daysInMilk'), t('lactNo'), t('avg7'), t('total30'), t('lactSource'), t('purpose')]];
  let n = 0, avgSum = 0, tot = 0;
  for (const a of active()) {
    const l = D.lactation(DB, a);
    if (!l?.on) continue;
    n++; avgSum += l.avg7; tot += l.total30;
    rows.push([a.tag, a.farmTag || '', sp(a.species), I18N.breed(a.breed) || '', CLS(a), l.lastBirth, l.dim ?? '', l.births || '', l.avg7, l.total30, t(l.mode === 'auto' ? 'lactAuto' : 'lactYes'), PURPOSE(a.purpose)]);
  }
  const dry = A().filter((a) => a.status === 'active' && a.sex === 'f' && D.lactation(DB, a) && !D.lactation(DB, a).on && ['cow', 'ewe', 'doe', 'heifer'].includes(D.ageClass(DB, a))).length;
  rows.push(['', '', t('total'), `${t('lactating')}: ${n}`, `${t('lactDry')}: ${dry}`, '', '', '', r1(avgSum), r1(tot), '', '']);
  return rows;
}

const KINDS = { rPurpose: purposeReport, rAgeClass: ageClassReport, rLactation: lactationReport, rInventory: inventory, rSexRatio: sexRatio, rFirstBirth: firstBirth, rOffspring: offspring, rInterval: interval, rFertility: fertility, rInsem: insemination, rMulti: multiple, rPedigree: pedigree, rCard: card, rGain: gain, rQurban: qurban };
const dated = new Set(['rSexRatio', 'rOffspring', 'rFertility', 'rInsem', 'rMulti', 'rGain', 'rQurban']);
window.Rpt = {
  kinds: Object.keys(KINDS), state, dated: (k) => dated.has(k),
  has: (k) => k in KINDS,
  build: (k, from = '', to = '') => KINDS[k]((d) => (!from || d >= from) && (!to || d <= to)),
  // rapora özgü giriş alanları
  controls(kind, redraw) {
    const { el } = UI;
    if (kind === 'rCard') {
      const id = 'rc-list', input = el('input', { type: 'text', id: 'rc-animal', list: id, autocomplete: 'off', placeholder: t('tag'), value: DB.get(state.animal)?.tag || '', onchange: (e) => { state.animal = UI.findByTag(e.target.value)?.id || ''; redraw(); } });
      return el('div.row', input, el('datalist', { id }, A().slice(0, 3000).map((a) => el('option', { value: a.tag }, UI.tagLabel(a)))));
    }
    if (kind === 'rGain') return el('label.field', el('span', t('gTarget')), el('input', { type: 'number', min: 0, id: 'rg-target', value: state.target || '', onchange: (e) => { state.target = Number(e.target.value) || 0; redraw(); } }));
    return null;
  }
};
})();
