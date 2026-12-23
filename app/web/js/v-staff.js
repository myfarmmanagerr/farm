// Personel ve iş gücü: 2 ya da 3 vardiya, haftalık çizelge, otomatik dağıtım, izin ve rapor, aylık özet.
// Herkes çizelgeyi görür; düzenleme, izin nedeni ve özet yalnız işletme sahibine açıktır.
(function () {
const { el, fmtDate, fmtNum, formSheet, list, item, badge, section, button, toast, confirmBox, sheet, tabs, table, printDoc } = UI;
const SHIFT_NAMES = ['shiftMorning', 'shiftEvening', 'shiftNight'];
const KIND = { annual: 'lvAnnual', sick: 'lvSick', excuse: 'lvExcuse', unpaid: 'lvUnpaid', other: 'lvOther' };
const S = { week: '', day: '', month: '' };

const config = () => D.shiftConfig(App.settings());
const owner = () => App.can('leave', 'c');
const people = () => D.staffList(DB);
const person = (id) => { const p = DB.get(id); return p?.t === 'staff' ? p : null; };
const shiftName = (s) => s.name || t(SHIFT_NAMES[Number(s.id.slice(1)) - 1]);
// sağdan sola dillerde saat aralığı ters dönmesin
const shiftTime = (s) => (I18N.rtl ? `\u2066${s.start}–${s.end}\u2069` : `${s.start}–${s.end}`);
const hours = (n) => `${fmtNum(n, 2)} ${t('hourShort')}`;
const dayFmt = (date, options) => new Intl.DateTimeFormat(I18N.locale, { ...options, timeZone: 'UTC' }).format(new Date(date + 'T00:00:00Z'));
// Pazar = 0 (5.10.2025 pazar günüdür)
const weekdayName = (n, style = 'long') => dayFmt(D.addDays('2025-10-05', n), { weekday: style });
const kindOf = (l) => t(KIND[l.kind] || 'lvOther');
const monthbar = (label, move) => el('div.monthbar', el('button.iconbtn.flip', { type: 'button', onclick: () => move(-1), 'aria-label': '‹', 'data-move': '-1' }, '‹'), el('h2', label), el('button.iconbtn.flip', { type: 'button', onclick: () => move(1), 'aria-label': '›', 'data-move': '1' }, '›'));

// ---- personel ----
function staffForm(p) {
  formSheet({
    title: p ? t('edit') : t('newStaff'),
    values: p ? { ...p, pref: config().shifts.some((s) => s.id === p.pref) ? p.pref : 'rot', ...Object.fromEntries((Array.isArray(p.off) ? p.off : []).map((n) => ['off' + n, true])), active: p.active !== false } : { pref: 'rot', active: true, off0: true, allow: 14 },
    fields: [{ k: 'name', label: t('name'), req: true }, { k: 'job', label: t('jobTitle'), suggest: [...new Set(people().map((x) => x.job).filter(Boolean))] }, { k: 'phone', label: t('phone') },
      { k: 'start', label: t('startDate'), type: 'date' },
      { k: 'pref', label: t('shiftPref'), type: 'select', req: true, options: [['rot', t('rotating')], ...config().shifts.map((s) => [s.id, shiftName(s)])] },
      { k: 'allow', label: t('annualAllow'), type: 'number' },
      { type: 'title', label: t('offDays') }, ...[1, 2, 3, 4, 5, 6, 0].map((n) => ({ k: 'off' + n, label: weekdayName(n), type: 'check' })),
      { k: 'active', label: t('active'), type: 'check' }, { k: 'note', label: t('note'), type: 'textarea' }],
    async onSave(d) {
      if (people().some((x) => x.id !== p?.id && D.fold(x.name) === D.fold(d.name))) throw new Error(t('staffExists'));
      const off = [0, 1, 2, 3, 4, 5, 6].filter((n) => d['off' + n]);
      for (let n = 0; n < 7; n++) delete d['off' + n];
      await DB.save({ ...p, ...d, t: 'staff', off });
    }
  });
}

async function removeStaff(p) {
  // geçmişi olan personel silinmez, pasife alınır
  if (DB.all('shift').some((r) => r.staffId === p.id) || DB.all('leave').some((l) => l.staffId === p.id)) return toast(`${t('historyKept')} → ${t('active')}: ${t('no')}`);
  if (await confirmBox(t('confirmDel'))) { await DB.remove([p.id]); App.render(); }
}

function personSheet(p) {
  const cfg = config(), mine = D.leaveList(DB).filter((l) => l.staffId === p.id).sort((a, b) => b.from.localeCompare(a.from));
  const pref = cfg.shifts.find((s) => s.id === p.pref);
  const rows = [[t('jobTitle'), p.job], [t('startDate'), p.start ? fmtDate(p.start) : ''], [t('shiftPref'), pref ? shiftName(pref) : t('rotating')],
    [t('offDays'), (Array.isArray(p.off) ? p.off : []).map((n) => weekdayName(n)).join(', ')], ...(owner() ? [[t('annualAllow'), fmtNum(p.allow === '' || p.allow === undefined ? 14 : p.allow)], [t('leaveLeft'), fmtNum(D.staffSummary(DB, cfg, p, D.today(), D.today()).left)], [t('note'), p.note]] : [])];
  const close = sheet(p.name, [rows.filter((r) => r[1]).map(([k, v]) => el('div.kv', el('span', k), el('b', v))),
    p.phone ? el('a.btn.ghost', { href: 'tel:' + String(p.phone).replace(/[^\d+]/g, '') }, `${t('phone')}: ${p.phone}`) : null,
    owner() ? el('div.row', button(t('newLeave'), () => { close(); leaveForm(null, { staffId: p.id }); }, '', 'calendar'), button(t('edit'), () => { close(); staffForm(p); }, 'ghost', 'edit'), button(t('del'), () => { close(); removeStaff(p); }, 'ghost danger', 'trash')) : null,
    owner() && mine.length ? list(mine.slice(0, 20), (l) => item(kindOf(l), leaveRange(l, p), null, () => { close(); leaveForm(l); })) : null]);
}

function staffTab() {
  const cfg = config();
  return [owner() ? button(t('newStaff'), () => staffForm(), '', 'plus') : null,
    list(people(), (p) => item(p.name, [p.job, p.phone].filter(Boolean).join(' · '),
      p.active === false ? badge(t('inactive'), 'bad') : badge(cfg.shifts.find((s) => s.id === p.pref) ? shiftName(cfg.shifts.find((s) => s.id === p.pref)) : t('rotating')), () => personSheet(p)))];
}

// ---- izin ve rapor ----
const leaveRange = (l, p) => `${fmtDate(l.from)} – ${fmtDate(l.to)} · ${fmtNum(D.leaveCount(l, p || {}))} ${t('days')}${l.note ? ' · ' + l.note : ''}`;

async function saveLeave(old, next) {
  const marks = D.leaveMarks(DB, old, next);
  await DB.put([...marks, next || { id: old.id, t: 'leave', del: 1 }]);
}

function leaveForm(l, preset = {}) {
  if (!people().length) return toast(t('noStaff'));
  const form = formSheet({
    title: l ? t('edit') : t('newLeave'),
    values: l ? { ...l } : { kind: 'annual', from: D.today(), to: D.today(), ...preset },
    fields: [{ k: 'staffId', label: t('staff'), type: 'select', req: true, options: people().filter((p) => p.active !== false || p.id === l?.staffId).map((p) => [p.id, p.name]) },
      { k: 'kind', label: t('leaveKind'), type: 'select', req: true, options: D.LEAVE_KINDS.map((k) => [k, t(KIND[k])]) },
      { k: 'from', label: t('from'), type: 'date', req: true }, { k: 'to', label: t('to'), type: 'date', req: true },
      { k: 'days', label: t('dayCount'), type: 'number' }, { type: 'info', label: t('leaveHint') }, { k: 'note', label: t('note'), type: 'textarea' }],
    async onSave(d) {
      if (d.to < d.from || D.diffDays(d.from, d.to) > 365) throw new Error(`${t('to')}: ${t('errDate')}`);
      if (D.leaveList(DB).some((x) => x.id !== l?.id && x.staffId === d.staffId && x.from <= d.to && d.from <= x.to)) throw new Error(t('leaveOverlap'));
      await saveLeave(l, { ...l, ...d, id: l?.id || DB.uid(), t: 'leave' });
    }
  });
  if (l) form.inputs.note.node.after(button(t('del'), async () => { if (await confirmBox(t('confirmDel'))) { await saveLeave(l, null); UI.closeAll(); App.render(); } }, 'ghost danger', 'trash'));
}

function leaveTab() {
  const today = D.today();
  return [button(t('newLeave'), () => leaveForm(), '', 'plus'),
    list(D.leaveList(DB).sort((a, b) => b.from.localeCompare(a.from)), (l) => {
      const p = person(l.staffId);
      return item(`${p?.name || '—'} — ${kindOf(l)}`, leaveRange(l, p),
        l.from <= today && today <= l.to ? badge(t('today'), l.kind === 'sick' ? 'bad' : 'warn') : null, () => leaveForm(l));
    })];
}

// ---- vardiya ayarları ----
function setupForm() {
  const cfg = config();
  const values = { count: cfg.shifts.length, minRest: cfg.minRest, maxWeek: cfg.maxWeek };
  let last = cfg.shifts.length;
  const fields = [{ k: 'count', label: t('shiftCount'), type: 'select', req: true, options: [[2, '2'], [3, '3']] }];
  for (let i = 0; i < 3; i++) {
    const s = cfg.shifts[i] || { name: '', start: D.SHIFT_PRESETS[3][i][0], end: D.SHIFT_PRESETS[3][i][1], brk: 60, min: 1 };
    Object.assign(values, { ['name' + i]: s.name, ['start' + i]: s.start, ['end' + i]: s.end, ['brk' + i]: s.brk, ['min' + i]: s.min });
    fields.push({ type: 'title', label: `${t('shiftWord')} ${i + 1} · ${t(SHIFT_NAMES[i])}` }, { k: 'name' + i, label: t('shiftName') },
      { k: 'start' + i, label: t('startTime'), type: 'time' }, { k: 'end' + i, label: t('endTime'), type: 'time' },
      { k: 'brk' + i, label: t('breakMin'), type: 'number' }, { k: 'min' + i, label: t('minStaff'), type: 'number' });
  }
  fields.push({ type: 'title', label: t('alerts') }, { k: 'minRest', label: t('minRest'), type: 'number' }, { k: 'maxWeek', label: t('maxWeek'), type: 'number' });
  formSheet({
    title: t('shiftSetup'), values, fields,
    onInput(form) {
      const n = Number(form.inputs.count.input.value);
      if (n !== last) {
        // elle değiştirilmemiş saatler yeni vardiya sayısının hazır saatlerine geçer
        for (let i = 0; i < n; i++) {
          const a = form.inputs['start' + i].input, b = form.inputs['end' + i].input, was = D.SHIFT_PRESETS[last][i];
          if (!was || (a.value === was[0] && b.value === was[1])) [a.value, b.value] = D.SHIFT_PRESETS[n][i];
        }
        last = n;
      }
      form.nodes.filter((x) => x.tagName === 'H3')[2].hidden = n < 3;
      ['name', 'start', 'end', 'brk', 'min'].forEach((k) => { form.inputs[k + 2].node.hidden = n < 3; });
    },
    async onSave(d) {
      const shifts = Array.from({ length: Number(d.count) }, (_, i) => {
        const start = String(d['start' + i]).slice(0, 5), end = String(d['end' + i]).slice(0, 5);
        if (!D.validTime(start) || !D.validTime(end) || start === end) throw new Error(`${t('shiftWord')} ${i + 1}: ${t('errShiftTime')}`);
        const brk = d['brk' + i] === '' ? 0 : Math.round(d['brk' + i]);
        const rec = { name: d['name' + i].slice(0, 30), start, end, brk, min: d['min' + i] === '' ? 0 : Math.round(d['min' + i]) };
        if (D.netHours(rec) <= 0) throw new Error(`${t('shiftWord')} ${i + 1}: ${t('breakMin')}`);
        return rec;
      });
      await App.saveSettings({ staffCfg: { shifts, minRest: d.minRest === '' ? 0 : d.minRest, maxWeek: d.maxWeek === '' ? 0 : d.maxWeek } });
    }
  });
}

// ---- haftalık çizelge ----
// hücrede görünen kısa işaret, rengi ve uzun açıklaması
function cell(cfg, p, date) {
  const leave = owner() && D.leaveOn(DB, p.id, date);
  if (leave) return leave.kind === 'sick' ? [t('shortSick'), 'sick', kindOf(leave)] : [t('shortLeave'), 'leave', kindOf(leave)];
  const r = DB.get(D.shiftKey(p.id, date));
  const i = cfg.shifts.findIndex((s) => s.id === r?.shift);
  const extra = Number(r?.extra) ? '+' : '';
  if (i >= 0) return [(i + 1) + extra, 's' + (i + 1), shiftName(cfg.shifts[i])];
  if (r?.shift === 'off') return ['—' + extra, 'off', t('dayOff')];
  if (r?.shift === 'away') return ['×', 'away', t('away')];
  return [extra || '·', 'empty', ''];
}

function cellForm(p, date) {
  const cfg = config(), leave = D.leaveOn(DB, p.id, date), title = `${p.name} — ${dayFmt(date, { weekday: 'short', day: 'numeric', month: 'short' })}`;
  if (leave) return leaveForm(leave);
  const id = D.shiftKey(p.id, date), r = DB.get(id);
  const form = formSheet({
    title, values: { shift: r?.shift === 'away' ? '' : r?.shift || '', extra: r?.extra || '' },
    fields: [{ k: 'shift', label: t('shiftWord'), type: 'select', options: [...cfg.shifts.map((s) => [s.id, `${shiftName(s)} ${shiftTime(s)}`]), ['off', t('dayOff')]] },
      { k: 'extra', label: t('extraHours'), type: 'number' }],
    async onSave(d) {
      if (d.extra > 24) throw new Error(t('extraHours'));
      const s = cfg.shifts.find((x) => x.id === d.shift);
      if (s) {
        const before = D.workShift(DB, cfg, p.id, D.addDays(date, -1)), after = D.workShift(DB, cfg, p.id, D.addDays(date, 1));
        const short = (before && D.restHours(before, s) < cfg.minRest) || (after && D.restHours(s, after) < cfg.minRest);
        if (short && !await confirmBox(`${t('restShort')}. ${t('continueAnyway')}`)) return false;
      }
      if (!d.shift && !d.extra) { if (r) await DB.remove([id]); return; }
      await DB.save({ id, t: 'shift', staffId: p.id, date, shift: d.shift, extra: d.extra || '', del: 0 });
    }
  });
  form.inputs.extra.node.after(button(t('newLeave'), () => { UI.closeAll(); leaveForm(null, { staffId: p.id, from: date, to: date }); }, 'ghost', 'calendar'));
}

function autoFill(monday) {
  formSheet({
    title: t('autoFill'), submit: t('apply'), quiet: true, values: {},
    fields: [{ type: 'info', label: t('autoHelp') }, { k: 'overwrite', label: t('overwrite'), type: 'check' }],
    async onSave(d) {
      const r = D.autoRoster(DB, config(), people(), monday, d.overwrite);
      const removed = r.remove.map((id) => ({ id, t: 'shift', del: 1 }));
      if (r.put.length || removed.length) await DB.put([...r.put, ...removed]);
      setTimeout(() => toast(`${t('filled')}: ${r.filled}${r.skipped ? ` · ${t('restSkipped')}: ${r.skipped}` : ''}`));
    }
  });
}

// çizelgede gösterilecekler: çalışanlar ve o hafta kaydı olan pasifler
const rosterPeople = (week) => people().filter((p) => p.active !== false || week.some((d) => DB.get(D.shiftKey(p.id, d))));

function weekRows(cfg, list_, week) {
  return [[t('staff'), ...week.map((d) => `${dayFmt(d, { weekday: 'short' })} ${fmtDate(d)}`)],
    ...list_.map((p) => [p.name, ...week.map((d) => {
      const [, cls, label] = cell(cfg, p, d), r = DB.get(D.shiftKey(p.id, d)), extra = Number(r?.extra) ? ` +${hours(Number(r.extra))}` : '';
      const s = cfg.shifts[Number(cls.slice(1)) - 1];
      return (cls.startsWith('s') && s ? `${label} ${shiftTime(s)}` : label) + extra;
    })])];
}

function rosterTab() {
  const cfg = config(), today = D.today();
  const monday = S.week || D.weekStart(today);
  const week = D.dates(monday, D.addDays(monday, 6));
  const shown = rosterPeople(week);
  if (!shown.length) return [el('p.empty', t('noStaff')), owner() ? button(t('newStaff'), () => staffForm(), '', 'plus') : null, owner() ? button(t('shiftSetup'), setupForm, 'ghost', 'settings') : null];
  const day = week.includes(S.day) ? S.day : week.includes(today) ? today : monday;
  const issues = D.weekIssues(DB, cfg, shown, monday);
  const move = (n) => { S.week = D.addDays(monday, 7 * n); S.day = ''; App.render(); };
  // kısa gün adı sığmıyorsa en kısa biçim
  const style = week.every((d) => dayFmt(d, { weekday: 'short' }).length <= 4) ? 'short' : 'narrow';
  const head = el('tr', el('th'), week.map((d) => el('th' + (d === today ? '.today' : '') + (d === day ? '.on' : ''),
    el('button', { type: 'button', 'data-day': d, onclick: () => { S.day = d; App.render(); } }, el('small', dayFmt(d, { weekday: style })), el('b', String(Number(d.slice(8))))))));
  const body = shown.map((p) => el('tr', el('th.who', el('button', { type: 'button', onclick: () => personSheet(p) }, p.name)), week.map((d) => {
    const [mark, cls, label] = cell(cfg, p, d);
    return el('td', el(owner() ? 'button' : 'span', { class: 'sc ' + cls, type: owner() ? 'button' : null, 'data-cell': `${p.id}|${d}`, 'aria-label': `${p.name} ${fmtDate(d)} ${label}`, title: label, onclick: owner() ? () => cellForm(p, d) : null }, mark));
  })));
  // vardiya başına günlük kişi sayısı; en azın altı kırmızı
  const foot = cfg.shifts.map((s, i) => el('tr.cover', el('th', el('span.sc.s' + (i + 1), String(i + 1)), ` ${t('total')}`),
    week.map((d) => el('td' + (issues.counts[d][s.id] < s.min ? '.low' : ''), { 'data-count': `${s.id}|${d}` }, String(issues.counts[d][s.id])))));
  const legend = el('div.shiftkey', cfg.shifts.map((s, i) => el('span', el('i.sc.s' + (i + 1), String(i + 1)), `${shiftName(s)} ${shiftTime(s)} · ${hours(D.netHours(s))} · ${t('minStaff')}: ${s.min}`)),
    el('span', el('i.sc.off', '—'), t('dayOff')), owner() ? [el('span', el('i.sc.leave', t('shortLeave')), t('leaveWord')), el('span', el('i.sc.sick', t('shortSick')), t('lvSick'))] : el('span', el('i.sc.away', '×'), t('away')));
  const dayList = cfg.shifts.map((s, i) => {
    const names = shown.filter((p) => D.workShift(DB, cfg, p.id, day)?.id === s.id).map((p) => p.name);
    return item(`${shiftName(s)} · ${shiftTime(s)}`, names.join(', ') || '—', badge(`${names.length}/${s.min}`, names.length < s.min ? 'bad' : 'ok'), null, el('span.sc.s' + (i + 1), String(i + 1)));
  });
  const absent = owner() ? shown.map((p) => [p, D.leaveOn(DB, p.id, day)]).filter((x) => x[1]) : [];
  const warnings = [...(owner() ? issues.rest.map((x) => item(x.staff.name, `${t('restShort')}: ${fmtDate(x.date)} · ${hours(Math.max(0, x.hours))}`, badge('!', 'bad'))) : []),
    ...(owner() ? issues.over.map((x) => item(x.staff.name, `${t('hoursOver')}: ${hours(x.hours)} > ${hours(cfg.maxWeek)}`, badge('!', 'warn'))) : [])];
  return [monthbar(`${dayFmt(monday, { day: 'numeric', month: 'short' })} – ${dayFmt(week[6], { day: 'numeric', month: 'short' })}`, move),
    monday !== D.weekStart(today) ? button(t('today'), () => { S.week = ''; S.day = ''; App.render(); }, 'ghost small') : null,
    el('div.scroll', el('table.roster', el('thead', head), el('tbody', body), el('tfoot', foot))),
    owner() ? el('div.row', button(t('autoFill'), () => autoFill(monday), '', 'sync'), button(t('shiftSetup'), setupForm, 'ghost', 'settings')) : null,
    el('div.row', button(t('excel'), () => Files.save(`${t('roster')}-${monday}.xlsx`.replace(/\s+/g, '-'), Files.xlsx([{ name: t('roster'), rows: weekRows(cfg, shown, week) }], I18N.rtl)), 'ghost', 'backup'),
      button(t('pdf'), () => printDoc(t('roster'), table(weekRows(cfg, shown, week))), 'ghost', 'print')),
    legend,
    warnings.length ? section(t('alerts'), null, warnings) : null,
    section(dayFmt(day, { weekday: 'long', day: 'numeric', month: 'long' }), null, dayList, absent.map(([p, l]) => item(p.name, kindOf(l), badge(l.kind === 'sick' ? t('shortSick') : t('shortLeave'), l.kind === 'sick' ? 'bad' : 'warn'))))];
}

// ---- aylık özet ----
function summaryRows(cfg, month) {
  const from = month + '-01', next = new Date(from + 'T00:00:00Z'); next.setUTCMonth(next.getUTCMonth() + 1);
  const to = D.addDays(next.toISOString().slice(0, 10), -1);
  const round = (n) => Math.round(n * 100) / 100;
  return people().map((p) => ({ p, s: D.staffSummary(DB, cfg, p, from, to) }))
    .filter(({ p, s }) => p.active !== false || s.days || s.hours || s.annual || s.sick || s.other)
    .map(({ p, s }) => [p.name, p.job || '', s.days, round(s.hours), round(s.extra), s.annual, s.sick, s.other, s.left]);
}
const summaryHead = () => [t('name'), t('jobTitle'), t('workDays'), t('workHours'), t('extraHours'), t('lvAnnual'), t('lvSick'), t('lvOther'), t('leaveLeft')];

function summaryTab() {
  const cfg = config(), month = S.month || D.today().slice(0, 7);
  const move = (n) => { const d = new Date(month + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); S.month = d.toISOString().slice(0, 7); App.render(); };
  const rows = summaryRows(cfg, month), all = [summaryHead(), ...rows], base = `${t('staff')}-${month}`.replace(/\s+/g, '-');
  const head = summaryHead();
  return [monthbar(dayFmt(month + '-01', { month: 'long', year: 'numeric' }), move),
    el('p.hint', t('summaryHint')),
    rows.length ? rows.map((r) => section(r[0], r[1] ? badge(r[1]) : null, head.slice(2).map((h, i) => el('div.kv', el('span', h), el('b', fmtNum(r[i + 2], 2)))))) : el('p.empty', t('noData')),
    el('div.row', button(t('excel'), () => Files.save(base + '.xlsx', Files.xlsx([{ name: t('staff'), rows: all }], I18N.rtl)), '', 'backup'), button(t('csv'), () => Files.save(base + '.csv', Files.csv(all)), 'ghost'),
      button(t('pdf'), () => printDoc(`${t('staff')} — ${month}`, table(all)), 'ghost', 'print'))];
}

// ---- tüm veriyi dışa aktarma sayfaları ----
function sheets() {
  const out = [], cfg = config(), name = (id) => person(id)?.name || '';
  if (!people().length) return out;
  out.push({ name: t('staff'), rows: [[t('name'), t('jobTitle'), t('phone'), t('startDate'), t('active'), t('note')],
    ...people().map((p) => [p.name, p.job || '', p.phone || '', p.start || '', p.active === false ? t('no') : t('yes'), owner() ? p.note || '' : ''])] });
  const shiftLabel = (v) => { const s = cfg.shifts.find((x) => x.id === v); return s ? shiftName(s) : v === 'off' ? t('dayOff') : v === 'away' ? t('away') : ''; };
  out.push({ name: t('roster'), rows: [[t('date'), t('name'), t('shiftWord'), t('extraHours')],
    ...DB.all('shift').filter((r) => D.validDate(r.date)).sort((a, b) => a.date.localeCompare(b.date) || name(a.staffId).localeCompare(name(b.staffId))).map((r) => [r.date, name(r.staffId), shiftLabel(r.shift), r.extra || ''])] });
  if (owner()) out.push({ name: t('leaves'), rows: [[t('name'), t('leaveKind'), t('from'), t('to'), t('days'), t('note')],
    ...D.leaveList(DB).sort((a, b) => a.from.localeCompare(b.from)).map((l) => [name(l.staffId), kindOf(l), l.from, l.to, D.leaveCount(l, person(l.staffId) || {}), l.note || ''])] });
  return out;
}

function view([tab]) {
  if (!Plans.allows('staff')) return [Plans.notice('staff')];
  const defs = [['roster', t('roster')], ['people', t('staff')], ...(owner() ? [['leave', t('leaves')], ['summary', t('summaryTab')]] : [])];
  const active = defs.some((d) => d[0] === tab) ? tab : 'roster';
  return [tabs(defs, active, (k) => App.go('staff/' + k)), { roster: rosterTab, people: staffTab, leave: leaveTab, summary: summaryTab }[active]()];
}

// ana sayfa: bugün kim hangi vardiyada
function homeCard() {
  if (!Plans.allows('staff') || !people().length) return null;
  const cfg = config(), today = D.today();
  const rows = cfg.shifts.map((s, i) => {
    const names = people().filter((p) => D.workShift(DB, cfg, p.id, today)?.id === s.id).map((p) => p.name);
    return names.length ? item(`${shiftName(s)} · ${shiftTime(s)}`, names.join(', '), badge(String(names.length)), () => App.go('staff'), el('span.sc.s' + (i + 1), String(i + 1))) : null;
  }).filter(Boolean);
  const absent = owner() ? people().filter((p) => D.leaveOn(DB, p.id, today)) : [];
  if (absent.length) rows.push(item(t('leaves'), absent.map((p) => `${p.name} (${kindOf(D.leaveOn(DB, p.id, today))})`).join(', '), badge(String(absent.length), 'warn'), () => App.go('staff/leave')));
  return rows.length ? section(`${t('staff')} · ${t('today')}`, button(t('roster'), () => { S.week = ''; S.day = ''; App.go('staff'); }, 'ghost small'), rows) : null;
}

Hooks.routes.staff = [view, 'staff'];
Hooks.homeCards.push(homeCard);
Hooks.quickExtra.push(() => (owner() && Plans.allows('staff') && people().some((p) => p.active !== false) ? [{ key: 'leave', label: t('newLeave'), icon: 'staff', run: () => leaveForm() }] : []));
Hooks.homeChoices.push(() => [{ key: 'staff', label: t('staff') }]);
Hooks.homeShortcuts.push(() => (App.stored('shortcuts', App.defaultShortcuts).includes('staff') && Plans.allows('staff') ? [{ key: 'staff', label: t('staff'), icon: 'staff', run: () => App.go('staff') }] : []));

window.Staff = { view, staffForm, leaveForm, setupForm, saveLeave, sheets, summaryRows, state: S };
})();
