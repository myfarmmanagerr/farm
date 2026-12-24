// Yavru takibi (buzağı, kuzu, oğlak): ağız sütü, bakım ve hastalık gözlemi, sütten kesim,
// günlük kilo artışı ve kayıp oranı. Hayvan, tartım ve doğum kayıtlarını kullanır.
(function () {
const { el, fmtDate, fmtNum, formSheet, list, item, badge, section, button, toast, confirmBox, sheet, tabs, stat, table, printDoc, tagLabel } = UI;
const KIND = { colostrum: 'colostrum', navel: 'navel', scours: 'scours', pneumonia: 'pneumonia', other: 'other' };

const config = () => D.youngConfig(App.settings());
const pct = (x) => (x === null ? '—' : '%' + fmtNum(x * 100, 0));
const ageText = (a) => `${fmtNum(D.ageDays(a))} ${t('days')}`;
const gainText = (g) => (g === null ? '' : `${fmtNum(g)} ${t('gPerDay')}`);
const weanDue = (a) => !a.weaned && D.ageDays(a) >= App.settings().durations[a.species].wean - 7;

function careForm(animal, kind = 'colostrum') {
  const young = D.youngList(DB, config());
  formSheet({
    title: t('careNew'), values: { animalId: animal?.id, kind, date: D.today() },
    fields: [{ k: 'animalId', label: t('tag'), type: 'animal', req: true, list: young.length ? young : undefined },
      { k: 'kind', label: t('type'), type: 'select', req: true, options: D.CARE_KINDS.map((k) => [k, t(KIND[k])]) },
      { k: 'date', label: t('date'), type: 'date', req: true },
      { k: 'hours', label: t('hoursAfter'), type: 'number' }, { k: 'litres', label: t('liters'), type: 'number' },
      { k: 'note', label: t('note'), type: 'textarea' }],
    onInput(form) {
      const milk = form.inputs.kind.input.value === 'colostrum';
      form.inputs.hours.node.hidden = form.inputs.litres.node.hidden = !milk;
    },
    async onSave(d) {
      const a = DB.get(d.animalId);
      if (a?.birthDate && d.date < a.birthDate) throw new Error(`${t('date')}: ${t('errDate')}`);
      if (d.kind !== 'colostrum') { d.hours = ''; d.litres = ''; }
      await DB.save({ t: 'care', ...d });
    }
  });
}

async function wean(a) {
  if (await confirmBox(`${tagLabel(a)} — ${t('markWeaned')}?`)) { await DB.save({ ...DB.get(a.id), weaned: true, weanDate: D.today() }); App.render(); }
}

function badges(a, cfg) {
  const out = [], c = D.colostrumState(DB, cfg, a);
  if (c === 'wait') out.push(badge(t('colWait'), 'warn'));
  if (c === 'late') out.push(badge(t('colLate'), 'warn'));
  if (D.recentlyIll(DB, a)) out.push(badge(t('sick'), 'bad'));
  if (weanDue(a)) out.push(badge(t('weaning'), 'warn'));
  if (a.weaned) out.push(badge(t('weanedState'), 'ok'));
  return out.length ? el('span.stack', out) : null;
}

function youngSheet(a) {
  const cfg = config(), care = D.careOf(DB, a.id), mother = a.motherId && DB.get(a.motherId);
  const weights = DB.all('weight').filter((w) => w.animalId === a.id).sort((x, y) => y.date.localeCompare(x.date));
  const colText = { ok: t('colOk'), late: t('colLate'), wait: t('colWait'), none: t('colNone') }[D.colostrumState(DB, cfg, a)];
  const rows = [[t('age'), ageText(a)], [t('mother'), mother ? tagLabel(mother) : ''], [t('birthWeight'), a.birthWeight ? fmtNum(a.birthWeight, 1) : ''],
    [t('weigh'), weights[0] ? `${fmtNum(weights[0].kg, 1)} kg · ${fmtDate(weights[0].date)}` : ''], [t('adg'), gainText(D.dailyGain(DB, a))],
    [t('colostrum'), colText], [t('weaning'), a.weaned ? (a.weanDate ? fmtDate(a.weanDate) : t('weanedState')) : fmtDate(D.addDays(a.birthDate, App.settings().durations[a.species].wean))]];
  const then = (fn) => () => { close(); fn(); };
  const close = sheet(tagLabel(a), [rows.filter((r) => r[1]).map(([k, v]) => el('div.kv', el('span', k), el('b', v))),
    el('div.row',
      App.can('care', 'c') ? button(t('careNew'), then(() => careForm(a, care.some((c) => c.kind === 'colostrum') ? 'navel' : 'colostrum')), '', 'plus') : null,
      App.can('weight', 'c') ? button(t('weigh'), then(() => Animals.weighForm(a)), 'ghost', 'weight') : null,
      !a.weaned && App.can('animal', 'u') ? button(t('markWeaned'), then(() => wean(a)), 'ghost', 'young') : null,
      button(t('animals'), then(() => App.go('animal/' + a.id)), 'ghost', 'animals')),
    care.length ? list(care, (c) => item(t(KIND[c.kind] || 'other'), [fmtDate(c.date), c.hours ? `${t('hoursAfter')}: ${fmtNum(c.hours, 1)}` : '', c.litres ? `${fmtNum(c.litres, 2)} L` : '', c.note].filter(Boolean).join(' · '), null,
      App.role() === 'owner' ? () => { close(); Animals.del(c); } : null)) : null]);
}

function settingsForm() {
  formSheet({
    title: t('young'), values: config(),
    fields: [{ k: 'days', label: t('youngDays'), type: 'number', req: true }, { k: 'colostrumHours', label: t('colHours'), type: 'number', req: true }],
    async onSave(d) {
      if (!(d.days >= 1) || !(d.colostrumHours > 0)) throw new Error(t('required'));
      await App.saveSettings({ youngCfg: { days: Math.round(d.days), colostrumHours: d.colostrumHours } });
    }
  });
}

function listTab() {
  const cfg = config(), young = D.youngList(DB, cfg);
  return [el('div.row', App.can('care', 'c') ? button(t('careNew'), () => careForm(), '', 'plus') : null,
    App.role() === 'owner' ? button(t('settings'), settingsForm, 'ghost', 'settings') : null),
    el('p.hint', `${t('total')}: ${young.length} · ≤ ${fmtNum(cfg.days)} ${t('days')}`),
    list(young, (a) => item(tagLabel(a), [t(a.species), ageText(a), gainText(D.dailyGain(DB, a))].filter(Boolean).join(' · '), badges(a, cfg), () => youngSheet(a)), t('noYoung'))];
}

function rows() {
  const cfg = config();
  const states = { ok: 'colOk', late: 'colLate', wait: 'colWait', none: 'colNone' };
  return [[t('tag'), t('name'), t('type'), t('date'), `${t('age')} (${t('days')})`, `${t('adg')} (${t('gPerDay')})`, t('colostrum'), t('weaning')],
    ...D.youngList(DB, cfg).map((a) => [a.tag, a.name || '', t(a.species), a.birthDate, D.ageDays(a), D.dailyGain(DB, a) ?? '', t(states[D.colostrumState(DB, cfg, a)]), a.weaned ? a.weanDate || t('yes') : ''])];
}

function statsTab() {
  const cfg = config(), s = D.youngStats(DB, cfg);
  const all = rows(), base = `${t('young')}-${D.today()}`.replace(/\s+/g, '-');
  return [el('p.hint', t('born12')),
    el('div.stats', stat(t('bornAlive'), fmtNum(s.born)), stat(t('stillborn'), fmtNum(s.stillborn)), stat(t('lostYoung'), fmtNum(s.died.length)),
      stat(t('lossRate'), pct(s.lossRate), null, s.lossRate > 0.05 ? 'bad' : 'ok'), stat(t('colRate'), pct(s.colostrumRate))),
    Object.keys(s.gains).length ? section(t('adg'), null, Object.entries(s.gains).map(([k, v]) => el('div.kv', el('span', t(k)), el('b', gainText(v))))) : null,
    s.died.length ? section(t('lostYoung'), null, s.died.map((a) => item(tagLabel(a), [fmtDate(a.statusDate), `${fmtNum(D.diffDays(a.birthDate, a.statusDate))} ${t('days')}`, a.statusNote].filter(Boolean).join(' · '), null, () => App.go('animal/' + a.id)))) : null,
    el('div.row', button(t('excel'), () => Files.save(base + '.xlsx', Files.xlsx([{ name: t('young'), rows: all }], I18N.rtl)), '', 'backup'),
      button(t('pdf'), () => printDoc(t('young'), table(all)), 'ghost', 'print'))];
}

function sheets() {
  const care = DB.all('care').filter((c) => D.validDate(c.date)).sort((a, b) => a.date.localeCompare(b.date));
  if (!care.length) return [];
  return [{ name: t('young'), rows: [[t('date'), t('tag'), t('type'), t('hoursAfter'), t('liters'), t('note')],
    ...care.map((c) => [c.date, DB.get(c.animalId)?.tag || '', t(KIND[c.kind] || 'other'), c.hours || '', c.litres || '', c.note || ''])] }];
}

function view([tab]) {
  if (!Plans.allows('young')) return [Plans.notice('young')];
  const active = tab === 'summary' ? 'summary' : 'list';
  return [tabs([['list', t('young')], ['summary', t('summaryTab')]], active, (k) => App.go('young/' + k)), active === 'summary' ? statsTab() : listTab()];
}

// ana sayfa: ilgi bekleyen yavrular
function homeCard() {
  if (!Plans.allows('young')) return null;
  const cfg = config();
  const need = D.youngList(DB, cfg).filter((a) => D.colostrumState(DB, cfg, a) === 'wait' || D.recentlyIll(DB, a));
  return need.length ? section(`${t('young')} (${need.length})`, button(t('more'), () => App.go('young'), 'ghost small'),
    need.slice(0, 5).map((a) => item(tagLabel(a), ageText(a), badges(a, cfg), () => youngSheet(a)))) : null;
}

Hooks.routes.young = [view, 'young'];
Hooks.homeCards.push(homeCard);
Hooks.quickExtra.push(() => (App.can('care', 'c') && Plans.allows('young') && D.youngList(DB, config()).length ? [{ key: 'care', label: t('careNew'), icon: 'young', run: () => careForm() }] : []));
Hooks.homeChoices.push(() => [{ key: 'young', label: t('young') }]);
Hooks.homeShortcuts.push(() => (App.stored('shortcuts', App.defaultShortcuts).includes('young') && Plans.allows('young') ? [{ key: 'young', label: t('young'), icon: 'young', run: () => App.go('young') }] : []));

window.Young = { view, careForm, settingsForm, youngSheet, sheets };
})();
