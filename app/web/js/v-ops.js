// Sağlık, üreme, süt, yem/stok, padok.
(function () {
const { el, fmtDate, fmtNum, formSheet, list, item, badge, stat, tabs, section, button, toast, confirmBox, sheet, tagLabel, bars, money } = UI;
const go = (h) => App.go(h);
const A = () => window.Animals;
const tagOf = (id) => DB.get(id)?.tag || '—';
const nm = (id) => DB.get(id)?.name || '—';
const females = () => A().activeAnimals((a) => a.sex === 'f');
const stockOpts = (cat) => DB.all('stock').filter((s) => !cat || s.category === cat).map((s) => [s.id, `${s.name} (${fmtNum(D.stockOnHand(DB, s), 2)} ${I18N.term(s.unit) || ''})`]);
const reasonKey = (r) => (r === 'capacity' ? 'capacityR' : r);
const KINDS = ['vaccine', 'treatment', 'medicine', 'exam', 'surgery', 'disease'];

// ---- sağlık ----
function healthForm({ animals = [], values = {}, after } = {}) {
  let lastDrug = values.drugId || '';
  formSheet({
    title: t('newHealth'), custom: 'health',
    values: { kind: 'vaccine', date: D.today(), animals, recovery: 'ongoing', ...values },
    fields: [
      { k: 'kind', label: t('type'), type: 'select', req: true, options: KINDS.map((k) => [k, t(k)]) },
      { k: 'animals', label: t('pickAnimals'), type: 'animals', req: true, list: A().activeAnimals() },
      { k: 'date', label: t('date'), type: 'date', req: true },
      { k: 'diagnosis', label: t('diagnosis') }, { k: 'symptoms', label: t('symptoms'), type: 'textarea' },
      { k: 'severity', label: t('severity'), type: 'select', options: ['mild', 'moderate', 'severe'].map((k) => [k, t(k)]) },
      { k: 'recovery', label: t('recovery'), type: 'select', options: ['ongoing', 'recovered', 'chronic'].map((k) => [k, t(k)]) },
      { k: 'drugId', label: t('drugStock'), type: 'select', options: stockOpts('medicine') },
      { k: 'drug', label: t('drug') }, { k: 'dose', label: t('dose') }, { k: 'usedQty', label: t('usedQty'), type: 'number' },
      { k: 'vet', label: t('vet'), suggest: [...new Set(DB.all('health').map((h) => h.vet).filter(Boolean))] },
      { k: 'meatDays', label: t('meatDays'), type: 'number' }, { k: 'milkDays', label: t('milkDays'), type: 'number' },
      { k: 'nextDate', label: t('nextDate'), type: 'date' }, { k: 'note', label: t('note'), type: 'textarea' }],
    onInput(form) {
      const f = form.inputs, disease = f.kind.input.value === 'disease';
      ['diagnosis', 'symptoms', 'severity', 'recovery'].forEach((k) => { f[k].node.hidden = !disease; });
      f.usedQty.node.hidden = !f.drugId.input.value;
      const id = f.drugId.input.value;
      if (id !== lastDrug) {
        lastDrug = id; const s = DB.get(id);
        if (s) { f.drug.input.value = s.name; f.meatDays.input.value = s.meatDays ?? ''; f.milkDays.input.value = s.milkDays ?? ''; }
      }
    },
    async onSave({ animals: ids, usedQty, ...d }) {
      if (d.nextDate && d.nextDate <= d.date) throw new Error(t('nextDate'));
      if (d.kind !== 'disease') { delete d.diagnosis; delete d.symptoms; delete d.severity; delete d.recovery; }
      const total = d.drugId ? Number(usedQty) || 0 : 0;
      if (total && total > D.stockOnHand(DB, DB.get(d.drugId)) && !await confirmBox(`${t('lowStock')}. ${t('continueAnyway')}`)) return false;
      // toplam miktar hayvanlara bölünür; yuvarlama farkı ilk kayda eklenir
      const each = Math.floor(total / ids.length * 10000) / 10000;
      const batchId = DB.uid();
      await DB.put(ids.map((animalId, i) => ({ t: 'health', ...d, animalId, batchId, qty: i ? each : Math.round((total - each * (ids.length - 1)) * 10000) / 10000 })));
      if (after) await after(d);
    }
  });
}
// reçeteden gelen tedavide gün sayısı metne gömülmez, geçerli dilde eklenir
const doseOf = (h) => (h.dosePlain && h.courseDays ? [h.dose, `${h.courseDays} ${t('days')}`].filter(Boolean).join(' · ') : h.dose);
function healthDetail(h) {
  const rows = [[t('animal'), tagOf(h.animalId)], [t('date'), fmtDate(h.date)], [t('type'), t(h.kind)], [t('diagnosis'), h.diagnosis], [t('symptoms'), h.symptoms], [t('severity'), h.severity && t(h.severity)], [t('recovery'), h.recovery && t(h.recovery)], [t('drug'), h.drug], [t('dose'), doseOf(h)], [t('qty'), h.qty || ''], [t('vet'), h.vet], [t('meatDays'), h.meatDays], [t('milkDays'), h.milkDays], [t('nextDate'), h.nextDate && fmtDate(h.nextDate)], [t('note'), h.note], ...Custom.rows('health', h)];
  const close = sheet(t('newHealth'), [rows.filter((r) => r[1]).map(([k, v]) => el('div.kv', el('span', k), el('b', v))),
    el('div.actions',
      h.kind === 'disease' && App.can('health', 'u') ? button(t('recovery'), () => formSheet({ title: t('recovery'), values: h, fields: [{ k: 'recovery', label: t('recovery'), type: 'select', req: true, options: ['ongoing', 'recovered', 'chronic'].map((k) => [k, t(k)]) }, { k: 'note', label: t('note'), type: 'textarea' }], async onSave(d) { await DB.save({ ...DB.get(h.id), ...d }); close(); } }), 'ghost') : null,
      h.nextDate && !h.nextDone && App.can('health', 'c') ? button(t('markDone'), () => { close(); doneHealth(h); }) : null,
      App.role() === 'owner' ? button(t('del'), async () => { if (await confirmBox(t('confirmDel'))) { await DB.remove([h.id]); close(); App.render(); } }, 'ghost danger') : null)]);
}
const doneHealth = (h) => healthForm({ animals: [h.animalId], values: { kind: h.kind, drugId: h.drugId, drug: h.drug, dose: h.dose, vet: h.vet, meatDays: h.meatDays, milkDays: h.milkDays },
  after: async () => DB.save({ ...DB.get(h.id), nextDone: true }) });
const healthRow = (h) => item(`${t(h.kind)} — ${h.drug || h.diagnosis || ''}`, [tagOf(h.animalId), fmtDate(h.date), doseOf(h), h.vet].filter(Boolean).join(' · '),
  h.kind === 'disease' ? badge(t(h.recovery || 'ongoing'), h.recovery === 'recovered' ? 'ok' : 'bad') : (h.nextDate && !h.nextDone ? el('small', '→ ' + fmtDate(h.nextDate)) : null), () => healthDetail(h));

function planForm(p) {
  formSheet({ title: t('newPlan'), values: p || { date: D.today(), repeatDays: 0 },
    fields: [{ k: 'name', label: t('drug'), req: true }, { k: 'date', label: t('date'), type: 'date', req: true }, { k: 'repeatDays', label: t('repeatDays'), type: 'number' },
      { k: 'species', label: t('species'), type: 'select', options: A().speciesOpts() }, { k: 'herdId', label: t('herd'), type: 'select', options: A().herdOpts() }, { k: 'note', label: t('note') }],
    onSave: (d) => DB.save({ ...p, ...d, t: 'plan' }) });
}
function donePlan(p) {
  const targets = A().activeAnimals((a) => (!p.species || a.species === p.species) && (!p.herdId || a.herdId === p.herdId));
  healthForm({ animals: targets.map((a) => a.id), values: { kind: 'vaccine', drug: p.name },
    after: async (d) => {
      const batch = [{ ...DB.get(p.id), done: true, doneDate: d.date }];
      if (p.repeatDays > 0 && App.can('plan', 'c')) batch.push({ t: 'plan', name: p.name, species: p.species, herdId: p.herdId, repeatDays: p.repeatDays, note: p.note, date: D.addDays(d.date, p.repeatDays) });
      await DB.put(batch);
    } });
}
const planRow = (p) => item(p.name, [fmtDate(p.date), p.species ? t(p.species) : t('allSpecies'), p.herdId && nm(p.herdId)].filter(Boolean).join(' · '),
  p.done ? badge(t('done'), 'ok') : (p.date < D.today() ? badge(t('overdue'), 'bad') : badge(t('upcoming'))), () => {
    if (p.done) return A().del(p);
    const close = sheet(p.name, el('div.actions', App.can('plan', 'u') && button(t('markDone'), () => { close(); donePlan(p); }), App.can('plan', 'c') && button(t('edit'), () => { close(); planForm(p); }, 'ghost'), App.role() === 'owner' && button(t('del'), () => { close(); A().del(p); }, 'ghost danger')));
  });

const healthFilter = { kind: '' };
function healthView([tab = 'records']) {
  const defs = [['records', t('health')], ['plan', t('vaccinePlan')], ['upcoming', t('upcomingTreat')]];
  let body;
  if (tab === 'plan') body = [App.can('plan', 'c') && button(t('newPlan'), () => planForm(), '', 'plus'), list(DB.all('plan').sort((a, b) => Number(!!a.done) - Number(!!b.done) || a.date.localeCompare(b.date)), planRow)];
  else if (tab === 'upcoming') {
    const w = D.withdrawals(DB);
    body = [list(DB.all('health').filter((h) => h.nextDate && !h.nextDone && DB.get(h.animalId)?.status === 'active').sort((a, b) => a.nextDate.localeCompare(b.nextDate)), healthRow),
      section(t('withdrawal'), null, list([...w].filter(([id]) => DB.get(id)), ([id, v]) => item(tagLabel(DB.get(id)), [v.meat && `${t('meatUntil')} ${fmtDate(v.meat)}`, v.milk && `${t('milkUntil')} ${fmtDate(v.milk)}`].filter(Boolean).join(' · '), null, () => go('animal/' + id + '/health'))))];
  } else {
    const sel = el('select', { 'aria-label': t('type'), onchange: () => { healthFilter.kind = sel.value; App.render(); } }, el('option', { value: '' }, t('all')), KINDS.map((k) => el('option', { value: k }, t(k))));
    sel.value = healthFilter.kind;
    body = [el('div.row', App.can('health', 'c') && button(t('newHealth'), () => healthForm(), '', 'plus'), button(t('rxList'), () => go('rx'), 'ghost', 'rx'), button(t('rHealth'), () => go('reports/rHealth'), 'ghost', 'reports')), el('div.filters', sel),
      list(DB.all('health').filter((h) => !healthFilter.kind || h.kind === healthFilter.kind).sort((a, b) => b.date.localeCompare(a.date) || b.u - a.u), healthRow)];
  }
  return [tabs(defs, tab, (k) => location.replace('#/health/' + k)), body];
}

// ---- üreme ----
function matingForm({ dams = [], maleId = '' } = {}) {
  const males = A().activeAnimals((a) => a.sex === 'm');
  const worst = (m, ids) => { if (!m) return 0; const k = D.kinshipCalc(DB.get); return Math.max(0, ...ids.map((f) => k.offspringF(m, f))); };
  formSheet({
    title: t('newMating'), custom: 'mating', values: { date: D.today(), dams, maleId, service: 'natural' },
    fields: [{ k: 'maleId', label: t('sire'), type: 'animal', list: males }, { k: 'sireText', label: t('externalSire') }, { k: 'warn', type: 'info', label: '' },
      { k: 'date', label: t('matingDate'), type: 'date', req: true }, { k: 'service', label: t('service'), type: 'select', req: true, options: [['natural', t('natural')], ['ai', t('artificial')]] }, { k: 'dams', label: t('damsOnly'), type: 'animals', req: true, list: females() }, { k: 'note', label: t('note') }],
    onInput(form) {
      const m = UI.findByTag(form.inputs.maleId.input.value);
      const f = worst(m?.id, form.inputs.dams.input.value());
      const n = form.inputs.warn.node; n.hidden = !f; n.className = 'warnbox'; n.textContent = f ? `${t('kinWarn')}: %${fmtNum(f * 100, 2)}` : '';
    },
    async onSave(d) {
      if (!d.maleId && !d.sireText) throw new Error(t('required') + ': ' + t('sire'));
      const m = d.maleId && DB.get(d.maleId);
      const dl = d.dams.map(DB.get);
      if (m && (m.sex !== 'm' || dl.some((x) => x.species !== m.species))) throw new Error(t('sire') + ' / ' + t('species'));
      const busy = DB.all('mating').filter((x) => d.dams.includes(x.femaleId) && x.status === 'pregnant');
      if (busy.length) throw new Error(`${t('pregnant')}: ${busy.map((x) => tagOf(x.femaleId)).join(', ')}`);
      const f = worst(d.maleId, d.dams);
      if (f > 0 && !await confirmBox(`${t('kinWarn')}: %${fmtNum(f * 100, 2)}. ${t('continueAnyway')}`)) return false;
      const dur = App.settings().durations;
      // yeniden tohumlanan dişinin sonuç bekleyen eski kaydı "boş" olur
      const old = DB.all('mating').filter((x) => d.dams.includes(x.femaleId) && x.status === 'open').map((x) => ({ ...x, status: 'empty' }));
      await DB.put([...old, ...dl.map((x) => ({ t: 'mating', femaleId: x.id, maleId: d.maleId, sireText: d.sireText, date: d.date, service: d.service, note: d.note, x: d.x, status: 'open', dueDate: D.addDays(d.date, dur[x.species].gestation) }))]);
    }
  });
}
function checkForm(m) {
  formSheet({ title: `${t('pregCheck')} — ${tagOf(m.femaleId)}`, values: { checkDate: D.today(), status: 'pregnant', dueDate: m.dueDate },
    fields: [{ k: 'checkDate', label: t('checkDate'), type: 'date', req: true }, { k: 'status', label: t('result'), type: 'select', req: true, options: ['pregnant', 'empty', 'aborted'].map((k) => [k, t(k)]) }, { k: 'dueDate', label: t('dueDate'), type: 'date', req: true }, { k: 'checkNote', label: t('note') }],
    async onSave(d) { if (d.checkDate < m.date) throw new Error(t('errDate')); await DB.save({ ...DB.get(m.id), ...d }); } });
}
async function dryOff(m) { if (await confirmBox(`${tagOf(m.femaleId)} — ${t('driedOff')}?`)) { await DB.save({ ...DB.get(m.id), driedOff: D.today() }); App.render(); } }

function birthForm(mating, dam) {
  const MAX = 6;
  if (!mating && dam) mating = DB.all('mating').filter((m) => m.femaleId === dam.id && ['open', 'pregnant'].includes(m.status)).sort((a, b) => b.date.localeCompare(a.date))[0];
  if (mating) dam = DB.get(mating.femaleId);
  const kids = [];
  for (let i = 1; i <= MAX; i++) kids.push({ type: 'title', label: `${t('newbornN')} ${i}`, i },
    { k: 'tag' + i, label: t('tag') }, { k: 'own' + i, label: `${t('farmTag')} (${t('optional')})` }, { k: 'sex' + i, label: t('sex'), type: 'select', req: true, options: [['f', t('female')], ['m', t('male')]] }, { k: 'w' + i, label: t('birthWeight'), type: 'number' });
  formSheet({
    title: t('newBirth'), values: { date: D.today(), motherId: dam?.id, fatherId: mating?.maleId, count: 1, difficulty: 'easy', stillborn: 0 },
    fields: [{ k: 'motherId', label: t('motherTag'), type: 'animal', req: true, list: females() }, { k: 'fatherId', label: t('fatherTag'), type: 'animal', list: DB.all('animal').filter((a) => a.sex === 'm') },
      { k: 'date', label: t('date'), type: 'date', req: true },
      { k: 'count', label: t('bornCount'), type: 'select', req: true, options: Array.from({ length: MAX + 1 }, (_, i) => [i, String(i)]) },
      { k: 'stillborn', label: t('stillborn'), type: 'number' },
      // geçmişteki doğumlar: yavru kaydı açmadan yalnız sayılar girilir (raporlar için)
      { k: 'noKids', label: t('noKids'), type: 'check' }, { k: 'males', label: t('kidsM'), type: 'number' }, { k: 'females', label: t('kidsF'), type: 'number' },
      { k: 'difficulty', label: t('difficulty'), type: 'select', req: true, options: ['easy', 'assisted', 'hard', 'cesarean'].map((k) => [k, t(k)]) }, ...kids, { k: 'note', label: t('note') }],
    onInput(form) {
      const n = Number(form.inputs.count.input.value);
      let i = 0;
      for (const node of form.nodes) {
        if (node.tagName === 'H3') { i++; node.hidden = i > n; }
      }
      const past = form.inputs.noKids.input.checked;
      if (past) for (const node of form.nodes) if (node.tagName === 'H3') node.hidden = true;
      for (let j = 1; j <= MAX; j++) ['tag', 'own', 'sex', 'w'].forEach((k) => { form.inputs[k + j].node.hidden = past || j > n; });
      ['males', 'females'].forEach((k) => { form.inputs[k].node.hidden = !past; });
    },
    async onSave(d) {
      const mom = DB.get(d.motherId);
      if (mom.sex !== 'f') throw new Error(t('motherTag'));
      const dad = d.fatherId && DB.get(d.fatherId);
      if (dad && (dad.sex !== 'm' || dad.species !== mom.species)) throw new Error(t('fatherTag'));
      const count = Number(d.count), still = Number(d.stillborn) || 0;
      if (!count && !still) throw new Error(t('required') + ': ' + t('bornCount'));
      const m = mating && mating.femaleId === mom.id ? DB.get(mating.id)
        : DB.all('mating').filter((x) => x.femaleId === mom.id && ['open', 'pregnant'].includes(x.status) && x.date < d.date).sort((a, b) => b.date.localeCompare(a.date))[0];
      if (!d.fatherId && m?.maleId) d.fatherId = m.maleId;
      const used = new Set(DB.all('animal').map((a) => D.fold(a.tag)));
      const usedOwn = new Set(DB.all('animal').filter((a) => a.farmTag).map((a) => D.fold(a.farmTag)));
      const batch = [], ids = [];
      const males = Number(d.males) || 0, females = Number(d.females) || 0;
      if (d.noKids && males + females > count) throw new Error(`${t('kidsM')} + ${t('kidsF')} > ${t('bornCount')}`);
      for (let i = 1; !d.noKids && i <= count; i++) {
        const tag = d['tag' + i];
        if (!tag) throw new Error(`${t('required')}: ${t('newbornN')} ${i} ${t('tag')}`);
        if (used.has(D.fold(tag))) throw new Error(`${t('tagExists')}: ${tag}`);
        used.add(D.fold(tag));
        const own = d['own' + i];
        if (own && usedOwn.has(D.fold(own))) throw new Error(`${t('tagExists')}: ${own}`);
        if (own) usedOwn.add(D.fold(own));
        const id = DB.uid(); ids.push(id);
        batch.push({ id, t: 'animal', tag, farmTag: own, species: mom.species, sex: d['sex' + i], breed: mom.breed, color: '', birthDate: d.date, birthWeight: d['w' + i], motherId: mom.id, fatherId: d.fatherId, herdId: mom.herdId, paddockId: mom.paddockId, status: 'active' });
        if (mom.paddockId) batch.push({ t: 'move', animalId: id, from: '', to: mom.paddockId, date: d.date, reason: 'routine' });
        if (d['w' + i]) batch.push({ t: 'weight', animalId: id, date: d.date, kg: d['w' + i] });
      }
      const n = count + still;
      batch.push({ t: 'birth', motherId: mom.id, fatherId: d.fatherId, matingId: m?.id || '', date: d.date, count, stillborn: still, type: ['single', 'single', 'twin', 'triplet'][n] || 'multiple', difficulty: d.difficulty, offspringIds: ids, ...(d.noKids ? { males, females } : {}), note: d.note });
      if (m) batch.push({ ...m, status: 'born' });
      await DB.put(batch);
    }
  });
}

function matingDetail(m) {
  const live = ['open', 'pregnant'].includes(m.status);
  const rows = [[t('female'), tagOf(m.femaleId)], [t('sire'), m.maleId ? tagOf(m.maleId) : m.sireText], [t('matingDate'), fmtDate(m.date)], [t('service'), m.service && t(m.service === 'ai' ? 'artificial' : 'natural')], [t('status'), t(m.status)], [t('checkDate'), m.checkDate && fmtDate(m.checkDate)], [t('dueDate'), live && fmtDate(m.dueDate)], [t('driedOff'), m.driedOff && fmtDate(m.driedOff)], [t('note'), [m.note, m.checkNote].filter(Boolean).join(' · ')], ...Custom.rows('mating', m)];
  let close; const act = (fn) => () => { close(); fn(); };
  close = sheet(t('mating'), [rows.filter((r) => r[1]).map(([k, v]) => el('div.kv', el('span', k), el('b', v))),
    el('div.actions',
      live && App.can('mating', 'u') ? button(t('pregCheck'), act(() => checkForm(m))) : null,
      m.status === 'pregnant' && !m.driedOff && App.can('mating', 'u') ? button(t('dryOff'), act(() => dryOff(m)), 'ghost') : null,
      live && App.can('birth', 'c') ? button(t('newBirth'), act(() => birthForm(m))) : null,
      App.role() === 'owner' ? button(t('del'), act(() => A().del(m)), 'ghost danger') : null)]);
}
const matingRow = (m) => item(`${tagOf(m.femaleId)} × ${m.maleId ? tagOf(m.maleId) : m.sireText || '—'}`, `${fmtDate(m.date)}${['open', 'pregnant'].includes(m.status) ? ' · ' + t('dueDate') + ': ' + fmtDate(m.dueDate) : ''}`,
  badge(t(m.status), { pregnant: 'info', born: 'ok', aborted: 'bad', empty: '' }[m.status]), () => matingDetail(m));
const upcomingBirths = (days = 30) => { const lim = D.addDays(D.today(), days); return DB.all('mating').filter((m) => ['open', 'pregnant'].includes(m.status) && DB.get(m.femaleId)?.status === 'active' && m.dueDate <= lim).sort((a, b) => a.dueDate.localeCompare(b.dueDate)); };

function reproView([tab = 'matings']) {
  const defs = [['matings', t('mating')], ['due', t('due30')], ['births', t('birth')]];
  const all = DB.all('mating');
  let body;
  if (tab === 'due') body = list(upcomingBirths(), matingRow);
  else if (tab === 'births') body = list(DB.all('birth').sort((a, b) => b.date.localeCompare(a.date)), (b) => item(tagOf(b.motherId), `${fmtDate(b.date)} · ${t(b.type)} · ${t(b.difficulty)}${b.stillborn ? ' · ' + t('stillborn') + ': ' + b.stillborn : ''}`, badge(String(b.count), 'ok'), () => go('animal/' + b.motherId + '/repro')));
  else body = list(all.sort((a, b) => b.date.localeCompare(a.date)), matingRow);
  return [tabs(defs, tab, (k) => location.replace('#/repro/' + k)),
    el('div.stats', stat(t('open'), all.filter((m) => m.status === 'open').length), stat(t('pregnant'), all.filter((m) => m.status === 'pregnant').length), stat(t('due30'), upcomingBirths().length)),
    el('div.row', App.can('mating', 'c') && button(t('newMating'), () => matingForm(), '', 'plus'), App.can('birth', 'c') && button(t('newBirth'), () => birthForm(), 'ghost', 'repro')), body];
}

// ---- süt ----
function milkForm(a) {
  formSheet({ title: t('newMilk'), custom: 'milk', values: { date: D.today(), session: new Date().getHours() < 13 ? 'am' : 'pm', animalId: a?.id },
    fields: [{ type: 'info', label: t('herdTotal') }, { k: 'animalId', label: t('tag'), type: 'animal', list: females() }, { k: 'herdId', label: t('herd'), type: 'select', options: A().herdOpts() },
      { k: 'date', label: t('date'), type: 'date', req: true }, { k: 'session', label: t('session'), type: 'select', req: true, options: [['am', t('am')], ['pm', t('pm')], ['day', t('wholeDay')]] },
      { k: 'liters', label: t('liters'), type: 'number', req: true }, { k: 'fat', label: t('fat'), type: 'number' }, { k: 'protein', label: t('protein'), type: 'number' }],
    saveNew: (d) => ({ date: d.date, session: d.session, herdId: d.herdId }),
    async onSave(d) {
      if (!d.liters) throw new Error(t('required'));
      if (d.animalId && D.withdrawals(DB, d.date).get(d.animalId)?.milk && !await confirmBox(t('milkWarn'))) return false;
      if (d.animalId) d.herdId = DB.get(d.animalId).herdId || '';
      await DB.save({ t: 'milk', ...d });
    } });
}
function bulkMilk(herdId) {
  if (!herdId) return formSheet({ title: t('bulkMilk'), fields: [{ k: 'herdId', label: t('herd'), type: 'select', req: true, options: A().herdOpts() }], submit: t('ok'), onSave(d) { setTimeout(() => bulkMilk(d.herdId)); } });
  const l = A().activeAnimals((a) => a.herdId === herdId && a.sex === 'f');
  if (!l.length) return toast(t('noData'));
  const w = D.withdrawals(DB);
  formSheet({ title: `${t('bulkMilk')} — ${nm(herdId)}`, values: { date: D.today(), session: new Date().getHours() < 13 ? 'am' : 'pm' },
    fields: [{ k: 'date', label: t('date'), type: 'date', req: true }, { k: 'session', label: t('session'), type: 'select', req: true, options: [['am', t('am')], ['pm', t('pm')], ['day', t('wholeDay')]] },
      ...l.map((a) => ({ k: 'm_' + a.id, label: `${w.get(a.id)?.milk ? '⚠ ' : ''}${tagLabel(a)} — L`, type: 'number' }))],
    async onSave(d) {
      const got = l.filter((a) => d['m_' + a.id]);
      if (!got.length) throw new Error(t('required'));
      const wd = D.withdrawals(DB, d.date);
      if (got.some((a) => wd.get(a.id)?.milk) && !await confirmBox(t('milkWarn'))) return false;
      await DB.put(got.map((a) => ({ t: 'milk', animalId: a.id, herdId, date: d.date, session: d.session, liters: d['m_' + a.id] })));
    } });
}
function milkView() {
  const all = DB.all('milk');
  const days = Array.from({ length: 14 }, (_, i) => D.addDays(D.today(), i - 13));
  return [el('div.row', App.can('milk', 'c') && button(t('newMilk'), () => milkForm(), '', 'plus'), App.can('milk', 'c') && button(t('bulkMilk'), () => bulkMilk(), 'ghost', 'herd'), button(t('rYield'), () => go('reports/rYield'), 'ghost', 'reports')),
    section(t('last14'), null, bars(days.map((d) => [fmtDate(d).slice(0, 5), D.sum(all.filter((m) => m.date === d), (m) => m.liters)]))),
    list(all.sort((a, b) => b.date.localeCompare(a.date) || b.u - a.u), (m) => item(m.animalId ? tagOf(m.animalId) : (m.herdId ? nm(m.herdId) : t('total')), [fmtDate(m.date), t(m.session === 'day' ? 'wholeDay' : m.session), Custom.text('milk', m)].filter(Boolean).join(' · '), fmtNum(m.liters) + ' L', () => A().del(m)))];
}

// ---- yem ve stok ----
function stockForm(s) {
  formSheet({ title: s ? t('edit') : t('newStock'), values: s ? { ...s, unit: I18N.term(s.unit) } : { category: 'feed', unit: 'kg', opening: 0 },
    fields: [{ k: 'name', label: t('name'), req: true }, { k: 'category', label: t('category'), type: 'select', req: true, options: [['feed', t('feedItem')], ['medicine', t('medicine')], ['other', t('other')]] },
      { k: 'unit', label: t('unit'), suggest: ['kg', 'ton', 'L', 'ml', t('unitDose'), t('unitPiece')] }, { k: 'opening', label: t('opening'), type: 'number' }, { k: 'minQty', label: t('minQty'), type: 'number' },
      App.can('txn', 'c') ? { k: 'unitCost', label: t('unitCost'), type: 'number' } : null, { k: 'meatDays', label: t('meatDays'), type: 'number' }, { k: 'milkDays', label: t('milkDays'), type: 'number' }],
    onSave: (d) => DB.save({ ...s, ...d, t: 'stock' }) });
}
function stockIn(s) {
  formSheet({ title: `${t('stockIn')} — ${s.name}`, values: { date: D.today(), asExpense: true },
    fields: [{ k: 'date', label: t('date'), type: 'date', req: true }, { k: 'qty', label: `${t('qty')} (${I18N.term(s.unit) || ''})`, type: 'number', req: true },
      ...(App.can('txn', 'c') ? [{ k: 'cost', label: t('cost'), type: 'number' }, { k: 'asExpense', label: t('asExpense'), type: 'check' }] : [])],
    async onSave(d) {
      if (!d.qty) throw new Error(t('required'));
      const batch = [{ t: 'stockin', stockId: s.id, date: d.date, qty: d.qty }];
      if (d.cost && d.asExpense) { const cats = App.settings().catOut; batch.push({ t: 'txn', dir: 'expense', category: (s.category === 'medicine' ? cats[2] : cats[0]) || t('catOther'), amount: d.cost, date: d.date, method: 'cash', note: `${s.name} ${d.qty} ${I18N.term(s.unit) || ''}` }); }
      await DB.put(batch);
    } });
}
function feedForm(herdId) {
  formSheet({ title: t('newFeed'), values: { date: D.today(), herdId },
    fields: [{ k: 'herdId', label: t('herd'), type: 'select', req: true, options: A().herdOpts() }, { k: 'stockId', label: t('feedItem'), type: 'select', req: true, options: stockOpts('feed') }, { k: 'qty', label: t('qty'), type: 'number', req: true }, { k: 'date', label: t('date'), type: 'date', req: true }, { k: 'note', label: t('note') }],
    saveNew: (d) => ({ date: d.date, stockId: d.stockId }),
    async onSave(d) {
      if (!d.qty) throw new Error(t('required'));
      if (d.qty > D.stockOnHand(DB, DB.get(d.stockId)) && !await confirmBox(`${t('lowStock')}. ${t('continueAnyway')}`)) return false;
      await DB.save({ t: 'feed', ...d });
    } });
}
function feedView([tab = 'consumption']) {
  const defs = [['consumption', t('consumption')], ['stock', t('stock')]];
  let body;
  if (tab === 'stock') body = [App.can('stock', 'c') && button(t('newStock'), () => stockForm(), '', 'plus'),
    list(DB.all('stock').sort((a, b) => a.name.localeCompare(b.name)), (s) => {
      const q = D.stockOnHand(DB, s);
      return item(s.name, t(s.category === 'feed' ? 'feedItem' : s.category), [el('b', `${fmtNum(q, 2)} ${I18N.term(s.unit) || ''}`), q <= (s.minQty || 0) ? badge(t('lowStock'), 'bad') : null], () => {
        const close = sheet(s.name, el('div.actions', App.can('stockin', 'c') && button(t('stockIn'), () => { close(); stockIn(s); }), App.can('stock', 'u') && button(t('edit'), () => { close(); stockForm(s); }, 'ghost'), App.role() === 'owner' && button(t('del'), () => { close(); A().del(s); }, 'ghost danger')));
      });
    })];
  else body = [App.can('feed', 'c') && button(t('newFeed'), () => feedForm(), '', 'plus'),
    list(DB.all('feed').sort((a, b) => b.date.localeCompare(a.date) || b.u - a.u), (f) => { const s = DB.get(f.stockId); return item(`${s?.name || '—'} → ${nm(f.herdId)}`, fmtDate(f.date), [el('b', `${fmtNum(f.qty, 2)} ${I18N.term(s?.unit) || ''}`), App.can('txn', 'c') && s?.unitCost ? el('small', money(f.qty * s.unitCost)) : null], () => A().del(f)); })];
  return [tabs(defs, tab, (k) => location.replace('#/feed/' + k)), body];
}

// ---- padok ----
const PKINDS = ['pasture', 'barn', 'quarantine', 'maternity', 'nursery', 'milking', 'shearing'];
function paddockForm(p) {
  formSheet({ title: p ? t('edit') : t('newPaddock'), custom: 'paddock', values: p || { kind: 'barn' },
    fields: [{ k: 'name', label: t('name'), req: true }, { k: 'code', label: t('code') }, { k: 'kind', label: t('pkind'), type: 'select', req: true, options: PKINDS.map((k) => [k, t(k)]) }, { k: 'area', label: t('area'), type: 'number' }, { k: 'capacity', label: t('capacity'), type: 'number' }, { k: 'location', label: t('location') }],
    onSave: (d) => DB.save({ ...p, ...d, t: 'paddock' }) });
}
function moveForm(ids = [], to = '') {
  formSheet({ title: t('moveAnimals'), values: { animals: ids, to, date: D.today(), reason: 'routine' },
    fields: [{ k: 'to', label: t('paddock'), type: 'select', options: A().paddockOpts() }, { k: 'reason', label: t('reason'), type: 'select', req: true, options: ['routine', 'treatment', 'breeding', 'quarantine', 'nutrition', 'capacity'].map((k) => [k, t(reasonKey(k))]) },
      { k: 'date', label: t('date'), type: 'date', req: true }, { k: 'animals', label: t('pickAnimals'), type: 'animals', req: true, list: A().activeAnimals() }],
    async onSave(d) {
      const moving = d.animals.map(DB.get).filter((a) => (a.paddockId || '') !== d.to);
      const p = d.to && DB.get(d.to);
      if (p?.capacity && D.paddockStatus(DB, App.settings().stay).list.find((x) => x.p.id === p.id).inside.length + moving.length > p.capacity && !await confirmBox(`${t('overcrowded')}: ${p.name}. ${t('continueAnyway')}`)) return false;
      await DB.put(moving.flatMap((a) => [{ t: 'move', animalId: a.id, from: a.paddockId || '', to: d.to, date: d.date, reason: d.reason }, { ...a, paddockId: d.to }]));
    } });
}
const occ = (x) => el('div.occ' + (x.over ? '.over' : x.rate > 0.85 ? '.high' : ''), el('div.track', el('i', { style: `width:${Math.min(100, (x.rate || 0) * 100)}%` })), el('small', x.cap ? `${x.inside.length}/${x.cap} · %${Math.round(x.rate * 100)}` : String(x.inside.length)));
function paddocksView() {
  const { list: l, suggestions } = D.paddockStatus(DB, App.settings().stay);
  return [el('div.row', App.can('paddock', 'c') && button(t('newPaddock'), () => paddockForm(), '', 'plus'), App.can('move', 'c') && button(t('moveAnimals'), () => moveForm(), 'ghost', 'move')),
    suggestions.length ? section(t('rotation'), null, suggestions.map((s) => item(`${s.from.p.name} → ${s.to ? s.to.p.name : '?'}`, `${t(s.why)} · ${s.n} ${t('head')}`, s.to ? badge(t('suggest'), 'info') : badge(t('capacityR'), 'bad'),
      App.can('move', 'c') ? () => moveForm((s.why === 'overstay' ? s.from.late : s.from.inside.slice(0, s.n)).map((a) => a.id), s.to?.p.id) : null))) : null,
    el('div.grid2', l.sort((a, b) => a.p.name.localeCompare(b.p.name)).map((x) => el('button.tile', { onclick: () => go('paddock/' + x.p.id) }, el('strong', x.p.name), el('small', [t(x.p.kind), x.p.code].filter(Boolean).join(' · ')), occ(x), x.over ? badge(t('overcrowded'), 'bad') : null, x.late.length ? badge(`${x.late.length} ${t('overstay')}`, 'warn') : null))),
    l.length ? null : el('p.empty', t('noData'))];
}
function paddockView([id]) {
  const x = D.paddockStatus(DB, App.settings().stay).list.find((y) => y.p.id === id);
  if (!x) return [el('p.empty', t('noData'))];
  const p = x.p, moves = DB.all('move').filter((m) => m.from === id || m.to === id).sort((a, b) => b.date.localeCompare(a.date) || b.u - a.u);
  return [el('div.hero', el('div.grow', el('h2', p.name), el('p', [t(p.kind), p.code, p.area && p.area + ' m²', p.location, Custom.text('paddock', p)].filter(Boolean).join(' · ')), occ(x)), App.can('paddock', 'u') && button(t('edit'), () => paddockForm(p), 'ghost small', 'edit')),
    App.can('move', 'c') && button(t('moveAnimals'), () => moveForm([], id), '', 'move'),
    section(`${t('inside')} (${x.inside.length})`, null, list(x.inside.sort(A().byTag), (a) => { const d = D.daysInPaddock(DB, a); return item(tagLabel(a), d === null ? '' : `${t('stayDays')}: ${d} ${t('days')}`, x.late.includes(a) ? badge(t('overstay'), 'warn') : null, () => go('animal/' + a.id + '/paddock')); })),
    section(t('transfers'), null, list(moves, (m) => item(tagOf(m.animalId), `${fmtDate(m.date)} · ${t(reasonKey(m.reason))}`, el('small', `${nm(m.from)} → ${nm(m.to)}`)))),
    App.role() === 'owner' && button(t('del'), async () => { if (x.inside.length) return toast(`${t('inside')}: ${x.inside.length}`); if (await confirmBox(t('confirmDel'))) { await DB.remove([id]); go('paddocks'); } }, 'ghost danger', 'trash')];
}

window.Ops = { doseOf, healthForm, healthRow, healthDetail, doneHealth, healthView, planForm, donePlan, matingForm, matingRow, matingDetail, checkForm, birthForm, dryOff, reproView, upcomingBirths, milkForm, bulkMilk, milkView, feedForm, feedView, stockForm, moveForm, paddockForm, paddocksView, paddockView };
})();
