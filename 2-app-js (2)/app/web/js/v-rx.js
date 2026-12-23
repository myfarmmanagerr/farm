// Veteriner reçetesi: hazırlama, yazdırma ve hayvanlara uygulama (sağlık kaydı + arınma süresi + stok).
(function () {
const { el, fmtDate, fmtNum, formSheet, list, item, badge, section, button, toast, confirmBox, sheet, tagLabel, table, printDoc } = UI;
const MAX = 5;
const tags = (rx) => rx.animalIds.map((id) => DB.get(id)?.tag).filter(Boolean).join(', ');
const records = (rx) => DB.all('health').filter((h) => h.rxId === rx.id);
const medicines = () => DB.all('stock').filter((s) => s.category === 'medicine');
const sorted = () => DB.all('rx').sort((a, b) => b.date.localeCompare(a.date) || b.u - a.u);
function nextNo(date) {
  const base = 'R-' + date.replace(/-/g, ''), used = new Set(DB.all('rx').map((r) => r.no));
  let i = 1; while (used.has(`${base}-${i}`)) i++;
  return `${base}-${i}`;
}

function rxForm(rx, preset = {}) {
  const filled = {};
  (rx?.items || []).forEach((it, i) => Object.entries({ drug: it.drug, dose: it.dose, freq: it.freq, days: it.days, meat: it.meatDays, milk: it.milkDays }).forEach(([k, v]) => { filled[k + (i + 1)] = v ?? ''; }));
  const lines = [];
  for (let i = 1; i <= MAX; i++) lines.push({ type: 'title', label: `${t('drug')} ${i}` },
    { k: 'drug' + i, label: t('drug'), suggest: medicines().map((s) => s.name) }, { k: 'dose' + i, label: t('dose') }, { k: 'freq' + i, label: t('frequency') },
    { k: 'days' + i, label: t('courseDays'), type: 'number' }, { k: 'meat' + i, label: t('meatDays'), type: 'number' }, { k: 'milk' + i, label: t('milkDays'), type: 'number' });
  const seen = {};
  formSheet({
    title: rx ? t('edit') : t('newRx'),
    values: rx ? { ...rx, animals: rx.animalIds, count: rx.items.length, ...filled } : { date: D.today(), no: nextNo(D.today()), count: 1, vet: App.role() === 'vet' ? App.userName() : '', ...preset },
    fields: [{ k: 'no', label: t('rxNo'), req: true }, { k: 'date', label: t('date'), type: 'date', req: true }, { k: 'vet', label: t('vet'), req: true, suggest: [...new Set(DB.all('health').map((h) => h.vet).concat(DB.all('rx').map((r) => r.vet)).filter(Boolean))] },
      { k: 'animals', label: t('pickAnimals'), type: 'animals', req: true, list: Animals.activeAnimals() }, { k: 'diagnosis', label: t('diagnosis') },
      { k: 'count', label: t('drugCount'), type: 'select', req: true, options: Array.from({ length: MAX }, (_, i) => [i + 1, String(i + 1)]) }, ...lines, { k: 'note', label: t('rxUsage'), type: 'textarea' }],
    onInput(form) {
      const n = Number(form.inputs.count.input.value);
      form.nodes.filter((x) => x.tagName === 'H3').forEach((h, i) => { h.hidden = i >= n; });
      for (let i = 1; i <= MAX; i++) {
        ['drug', 'dose', 'freq', 'days', 'meat', 'milk'].forEach((k) => { form.inputs[k + i].node.hidden = i > n; });
        // stoktaki ilaç seçilince arınma süreleri gelir
        const name = form.inputs['drug' + i].input.value, prev = seen[i];
        seen[i] = name;
        if (prev === undefined || prev === name) continue;
        const s = medicines().find((m) => D.fold(m.name) === D.fold(name));
        if (s) { form.inputs['meat' + i].input.value = s.meatDays ?? ''; form.inputs['milk' + i].input.value = s.milkDays ?? ''; }
      }
    },
    async onSave(d) {
      if (DB.all('rx').some((r) => r.id !== rx?.id && D.fold(r.no) === D.fold(d.no))) throw new Error(t('rxNoUsed'));
      const items = [];
      for (let i = 1; i <= Number(d.count); i++) {
        const drug = d['drug' + i];
        if (!drug) throw new Error(`${t('required')}: ${t('drug')} ${i}`);
        items.push({ drug, drugId: medicines().find((m) => D.fold(m.name) === D.fold(drug))?.id || '', dose: d['dose' + i], freq: d['freq' + i], days: Math.round(d['days' + i]) || 1, meatDays: d['meat' + i], milkDays: d['milk' + i] });
      }
      await DB.save({ ...rx, t: 'rx', no: d.no, date: d.date, vet: d.vet, animalIds: d.animals, diagnosis: d.diagnosis, items, note: d.note });
    }
  });
}

function apply(rx) {
  const animals = rx.animalIds.map((id) => DB.get(id)).filter((a) => a?.status === 'active');
  if (!animals.length) return toast(t('noData'));
  formSheet({
    title: `${t('applyRx')} — ${rx.no}`, values: { date: D.today() }, submit: t('apply'),
    fields: [{ type: 'info', label: `${animals.length} ${t('head')}: ${animals.map((a) => a.tag).join(', ')}` }, { k: 'date', label: t('date'), type: 'date', req: true },
      ...rx.items.map((it, i) => (it.drugId && DB.get(it.drugId) ? { k: 'qty' + i, label: `${it.drug} — ${t('usedQty')} (${I18N.term(DB.get(it.drugId).unit) || ''})`, type: 'number' } : null))],
    async onSave(d) {
      if (d.date < rx.date) throw new Error(t('errDate'));
      if (records(rx).length && !await confirmBox(`${t('rxApplied')}. ${t('continueAnyway')}`)) return false;
      for (let i = 0; i < rx.items.length; i++) {
        const s = rx.items[i].drugId && DB.get(rx.items[i].drugId);
        if (s && d['qty' + i] > D.stockOnHand(DB, s) && !await confirmBox(`${t('lowStock')}: ${s.name}. ${t('continueAnyway')}`)) return false;
      }
      const batch = [], batchId = DB.uid();
      rx.items.forEach((it, i) => {
        const total = Number(d['qty' + i]) || 0, each = Math.floor(total / animals.length * 10000) / 10000;
        animals.forEach((a, n) => batch.push({ t: 'health', kind: 'treatment', animalId: a.id, date: d.date, drug: it.drug, drugId: it.drugId && DB.get(it.drugId) ? it.drugId : '', dose: [it.dose, it.freq].filter(Boolean).join(' · '), dosePlain: true, vet: rx.vet, diagnosis: rx.diagnosis, meatDays: it.meatDays, milkDays: it.milkDays, courseDays: it.days, rxId: rx.id, batchId, qty: n ? each : Math.round((total - each * (animals.length - 1)) * 10000) / 10000 }));
      });
      await DB.put(batch);
    }
  });
}

const itemRows = (rx) => [[t('drug'), t('dose'), t('frequency'), t('courseDays'), t('meatDays'), t('milkDays')], ...rx.items.map((it) => [it.drug, it.dose || '', it.freq || '', it.days, it.meatDays || '', it.milkDays || ''])];
function print(rx) {
  printDoc(`${t('rx')} ${rx.no}`,
    el('p', `${t('date')}: ${fmtDate(rx.date)} · ${t('vet')}: ${rx.vet}`),
    el('p', `${t('animals')}: ${rx.animalIds.map((id) => DB.get(id)).filter(Boolean).map((a) => `${tagLabel(a)} (${t(a.species)})`).join(', ')}`),
    rx.diagnosis ? el('p', `${t('diagnosis')}: ${rx.diagnosis}`) : null, table(itemRows(rx)),
    rx.note ? el('p', `${t('rxUsage')}: ${rx.note}`) : null, el('p.sign', `${t('signature')}: ______________________`), el('p', t('rxDisclaimer')));
}

function detail(rx) {
  const done = records(rx);
  return [el('section.card', [[t('rxNo'), rx.no], [t('date'), fmtDate(rx.date)], [t('vet'), rx.vet], [t('animals'), tags(rx)], [t('diagnosis'), rx.diagnosis], [t('rxUsage'), rx.note]].filter((r) => r[1]).map(([k, v]) => el('div.kv', el('span', k), el('b', v)))),
    section(t('drug'), done.length ? badge(`${t('rxApplied')} ${fmtDate(done.map((h) => h.date).sort().at(-1))}`, 'ok') : badge(t('rxWaiting'), 'warn'),
      rx.items.map((it) => item(it.drug, [it.dose, it.freq, `${it.days} ${t('days')}`, it.meatDays ? `${t('meatDays')}: ${fmtNum(it.meatDays)}` : '', it.milkDays ? `${t('milkDays')}: ${fmtNum(it.milkDays)}` : ''].filter(Boolean).join(' · ')))),
    el('div.row', App.can('health', 'c') ? button(t('applyRx'), () => apply(rx), '', 'check') : null, button(t('pdf'), () => print(rx), 'ghost', 'print'),
      App.can('rx', 'u') ? button(t('edit'), () => rxForm(rx), 'ghost', 'edit') : null,
      App.role() === 'owner' ? button(t('del'), async () => { if (await confirmBox(t('confirmDel'))) { await DB.remove([rx.id]); App.go('rx'); } }, 'ghost danger', 'trash') : null),
    el('p.hint', t('rxDisclaimer'))];
}
const row = (rx) => item(`${rx.no} — ${rx.items.map((i) => i.drug).join(', ')}`, [fmtDate(rx.date), rx.vet, tags(rx)].filter(Boolean).join(' · '),
  records(rx).length ? badge(t('rxApplied'), 'ok') : badge(t('rxWaiting'), 'warn'), () => App.go('rx/' + rx.id));
function view([id]) {
  if (!Plans.allows('rx')) return [Plans.notice('rx')];
  if (id) { const rx = DB.get(id); return rx?.t === 'rx' ? detail(rx) : [el('p.empty', t('noData'))]; }
  return [App.can('rx', 'c') ? button(t('newRx'), () => rxForm(), '', 'plus') : el('p.hint', t('rxVetOnly')), list(sorted(), row)];
}
const forAnimal = (a) => { const l = sorted().filter((r) => r.animalIds.includes(a.id)); return l.length && Plans.allows('rx') ? section(t('rxList'), null, list(l, row)) : null; };
function report() {
  const rows = [[t('rxNo'), t('date'), t('vet'), t('animals'), t('diagnosis'), t('drug'), t('dose'), t('frequency'), t('courseDays'), t('meatDays'), t('milkDays'), t('rxUsage')]];
  sorted().reverse().forEach((r) => r.items.forEach((it) => rows.push([r.no, r.date, r.vet, tags(r), r.diagnosis || '', it.drug, it.dose || '', it.freq || '', it.days, it.meatDays || '', it.milkDays || '', r.note || ''])));
  return rows;
}

Hooks.routes.rx = [view, 'rxList'];
Hooks.quickExtra.push(() => (App.can('rx', 'c') && Plans.allows('rx') ? [{ key: 'rx', label: t('newRx'), icon: 'rx', run: () => rxForm() }] : []));

window.Rx = { rxForm, apply, forAnimal, report };
})();
