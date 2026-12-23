// Genetik, finans, takvim.
(function () {
const { el, fmtDate, fmtNum, money, formSheet, list, item, badge, stat, tabs, section, button, toast, confirmBox, sheet, tagLabel, bars } = UI;
const go = (h) => App.go(h);
const tagOf = (id) => DB.get(id)?.tag || '—';
const pct = (x) => '%' + fmtNum(x * 100, 2);

// ---- genetik ----
const Genetics = { target: '', a: '', b: '' };
function geneticsView([tab = 'kin']) {
  if (!Plans.allows('genetics')) return [Plans.notice('genetics')];
  const defs = [['kin', t('kinCheck')], ['suggest', t('pairSuggest')], ['plans', t('bplans')]];
  const dl = el('datalist', { id: 'dl-gen' }, DB.all('animal').map((a) => el('option', { value: a.tag }, tagLabel(a))));
  const field = (label, val, on, id) => el('label.field', el('span', label), el('input', { list: 'dl-gen', id, value: val ? tagOf(val) : '', autocomplete: 'off', onchange: (e) => on(UI.findByTag(e.target.value), e.target.value) }));
  let body;
  if (tab === 'kin') {
    const out = el('div');
    const show = () => {
      const a = DB.get(Genetics.a), b = DB.get(Genetics.b);
      if (!a || !b) return out.replaceChildren();
      const k = D.kinshipCalc(DB.get), f = k.offspringF(a.id, b.id);
      out.replaceChildren(section(`${a.tag} ↔ ${b.tag}`, null,
        el('div.stats', stat(t('relCoef'), pct(k.relationship(a.id, b.id))), stat(t('inbreed'), pct(f), null, f >= 0.0625 ? 'bad' : '')),
        el('div.kv', el('span', t('relation')), el('b', t(k.label(a.id, b.id)))),
        a.sex === b.sex || a.species !== b.species ? el('p.hint', `${t('sex')} / ${t('species')}: ${t(a.sex === 'f' ? 'female' : 'male')} ${t(a.species)}, ${t(b.sex === 'f' ? 'female' : 'male')} ${t(b.species)}`) : null,
        el('p.hint', t('kinNote'))));
    };
    const set = (key) => (a, raw) => { Genetics[key] = a?.id || ''; if (raw && !a) toast(t('tagUnknown')); show(); };
    body = [field(t('animalA'), Genetics.a, set('a'), 'kin-a'), field(t('animalB'), Genetics.b, set('b'), 'kin-b'), button(t('calc'), show), out, dl]; show();
  } else if (tab === 'suggest') {
    const target = DB.get(Genetics.target);
    body = [field(t('animal'), Genetics.target, (a) => { Genetics.target = a?.id || ''; App.render(); }), dl,
      target ? [el('p.hint', t('kinNote')), list(D.pairSuggestions(DB, target, App.settings().durations).slice(0, 100), (s) => item(tagLabel(s.c), [I18N.breed(s.c.breed), s.months !== null && `${Math.floor(s.months)} ${t('unitMo')}`, `F ${pct(s.f)}`].filter(Boolean).join(' · '),
        badge(`${s.score}`, s.f >= 0.0625 ? 'bad' : s.score >= 80 ? 'ok' : 'warn'), () => go('animal/' + s.c.id + '/genetics')))] : null];
  } else {
    const form = (p) => formSheet({ title: t('newBplan'), values: p || {}, fields: [{ k: 'name', label: t('name'), req: true }, { k: 'species', label: t('species'), type: 'select', options: Animals.speciesOpts() }, { k: 'targets', label: t('targets'), type: 'textarea', req: true }, { k: 'note', label: t('note'), type: 'textarea' }], onSave: (d) => DB.save({ ...p, ...d, t: 'bplan' }) });
    body = [App.can('bplan', 'c') && button(t('newBplan'), () => form(), '', 'plus'),
      list(DB.all('bplan'), (p) => item(p.name, [p.species && t(p.species), p.targets, p.note].filter(Boolean).join(' · '), null, App.role() === 'owner' ? () => { const close = sheet(p.name, el('div.actions', button(t('edit'), () => { close(); form(p); }), button(t('del'), () => { close(); Animals.del(p); }, 'ghost danger'))); } : null))];
  }
  return [tabs(defs, tab, (k) => location.replace('#/genetics/' + k)), body];
}

// ---- finans ----
const F = { period: 'thisMonth', from: '', to: '', dir: '', category: '', q: '', tag: '' };
function txnForm(x, preset = {}) {
  const st = App.settings();
  let dir = x?.dir || preset.dir || 'expense';
  formSheet({
    title: x ? t('edit') : t('newTxn'), custom: 'txn', values: x ? { ...x, category: I18N.term(x.category) } : { dir, date: D.today(), method: 'cash', ...preset },
    fields: [{ k: 'dir', label: t('type'), type: 'select', req: true, options: [['income', t('income')], ['expense', t('expense')]] },
      { k: 'category', label: t('category'), req: true, suggest: [...st.catIn, ...st.catOut] }, { k: 'amount', label: `${t('amount')} (${st.currency})`, type: 'number', req: true }, { k: 'date', label: t('date'), type: 'date', req: true },
      { k: 'method', label: t('method'), type: 'select', options: ['cash', 'bank', 'card', 'credit'].map((k) => [k, t(k)]) }, { k: 'receipt', label: t('receipt') }, { k: 'animalId', label: t('tag'), type: 'animal' }, { k: 'note', label: t('desc') }],
    onInput(form) {
      const d = form.inputs.dir.input.value, input = form.inputs.category.input;
      const dlist = form.inputs.category.node.querySelector('datalist');
      dlist.replaceChildren(...(d === 'income' ? st.catIn : st.catOut).map((c) => el('option', { value: c })));
      if (d !== dir) { dir = d; input.value = ''; }
    },
    async onSave(d) { if (!d.amount) throw new Error(t('required')); await DB.save({ ...x, ...d, t: 'txn' }); }
  });
}
function periodRange() {
  const now = D.today();
  if (F.period === 'thisMonth') return [now.slice(0, 8) + '01', now.slice(0, 8) + '31'];
  if (F.period === 'thisYear') return [now.slice(0, 5) + '01-01', now.slice(0, 5) + '12-31'];
  if (F.period === 'custom') return [F.from, F.to];
  return ['', ''];
}
const totals = (l) => { const inc = D.sum(l.filter((x) => x.dir === 'income'), (x) => x.amount), exp = D.sum(l.filter((x) => x.dir === 'expense'), (x) => x.amount); return { inc, exp, net: inc - exp, margin: inc ? (inc - exp) / inc : null }; };
function financeView([tab = 'panel']) {
  if (!App.can('txn', 'c')) return [el('p.empty', t('noPerm'))];
  const defs = [['panel', t('finance')], ['list', `${t('income')} / ${t('expense')}`], ['charts', t('reports')]];
  const all = DB.all('txn'), [from, to] = periodRange();
  const inRange = all.filter((x) => (!from || x.date >= from) && (!to || x.date <= to));
  const per = el('select', { 'aria-label': t('period'), onchange: () => { F.period = per.value; App.render(); } }, [['thisMonth', t('thisMonth')], ['thisYear', t('thisYear')], ['all', t('all')], ['custom', `${t('from')} – ${t('to')}`]].map(([v, l]) => el('option', { value: v }, l)));
  per.value = F.period;
  const dateIn = (k) => el('input', { type: 'date', 'aria-label': t(k), value: F[k], onchange: (e) => { F[k] = e.target.value; App.render(); } });
  const periodBar = el('div.filters', per, F.period === 'custom' ? [dateIn('from'), dateIn('to')] : null);
  const catBars = (dir) => { const m = {}; inRange.filter((x) => x.dir === dir).forEach((x) => { const c = I18N.term(x.category); m[c] = (m[c] || 0) + x.amount; }); const e = Object.entries(m).sort((a, b) => b[1] - a[1]); return section(`${t('byCategory')} — ${t(dir)}`, null, e.length ? bars(e.map(([k, v]) => [k, v, money(v)])) : el('p.empty', t('noData'))); };
  let body;
  if (tab === 'charts') {
    const months = []; const d = new Date(D.today() + 'T00:00:00Z'); d.setUTCDate(1);
    for (let i = 0; i < 12; i++) { months.unshift(d.toISOString().slice(0, 7)); d.setUTCMonth(d.getUTCMonth() - 1); }
    const data = months.map((m) => ({ m, ...totals(all.filter((x) => x.date.startsWith(m))) }));
    const max = Math.max(1, ...data.flatMap((x) => [x.inc, x.exp]));
    body = [section(t('trend'), null, el('div.columns', data.map((x) => el('div.colgroup', { title: `${x.m}: ${money(x.inc)} / ${money(x.exp)}` }, el('div.cols', el('i.in', { style: `height:${x.inc / max * 100}%` }), el('i.out', { style: `height:${x.exp / max * 100}%` })), el('small', x.m.slice(5))))),
      el('p.legend', el('span.in', t('income')), el('span.out', t('expense')))), periodBar, catBars('income'), catBars('expense')];
  } else if (tab === 'list') {
    const results = el('div');
    const draw = () => {
      const q = D.fold(F.q), a = UI.findByTag(F.tag);
      const l = inRange.filter((x) => (!F.dir || x.dir === F.dir) && (!F.category || I18N.term(x.category) === I18N.term(F.category)) && (!F.tag || (a && x.animalId === a.id)) && (!q || D.fold(`${x.note || ''} ${x.receipt || ''}`).includes(q))).sort((x, y) => y.date.localeCompare(x.date) || y.u - x.u);
      const s = totals(l);
      results.replaceChildren(el('p.hint', `${l.length} · +${money(s.inc)} · −${money(s.exp)}`), list(l, (x) => item(I18N.term(x.category), [fmtDate(x.date), x.method && t(x.method), x.receipt, x.animalId && tagOf(x.animalId), x.note, Custom.text('txn', x)].filter(Boolean).join(' · '),
        el('b.' + (x.dir === 'income' ? 'plus' : 'minus'), (x.dir === 'income' ? '+' : '−') + money(x.amount)), () => { if (x.payId && DB.get(x.payId)) return Accounts.payForm(DB.get(x.payId)); // cari hesaptan gelen kayıt oradan düzenlenir
          const close = sheet(I18N.term(x.category), el('div.actions', button(t('edit'), () => { close(); txnForm(x); }), button(t('del'), () => { close(); Animals.del(x); }, 'ghost danger'))); })));
    };
    const sel = (key, label, opts) => { const s = el('select', { 'aria-label': label, onchange: () => { F[key] = s.value; draw(); } }, el('option', { value: '' }, `${label}: ${t('all')}`), opts.map(([v, l]) => el('option', { value: v }, l))); s.value = F[key]; return s; };
    draw();
    body = [periodBar, el('div.filters', sel('dir', t('type'), [['income', t('income')], ['expense', t('expense')]]), sel('category', t('category'), [...new Set(all.map((x) => I18N.term(x.category)))].map((c) => [c, c])),
      el('input', { type: 'search', placeholder: t('desc'), value: F.q, oninput: (e) => { F.q = e.target.value; draw(); } }), el('input', { type: 'search', placeholder: t('tag'), value: F.tag, oninput: (e) => { F.tag = e.target.value; draw(); } })), results];
  } else {
    const s = totals(inRange);
    body = [periodBar, el('div.stats.money', stat(t('income'), money(s.inc), null, 'ok'), stat(t('expense'), money(s.exp)), stat(t('net'), money(s.net), null, s.net < 0 ? 'bad' : 'ok'), stat(t('margin'), s.margin === null ? '—' : '%' + fmtNum(s.margin * 100))),
      catBars('expense')];
  }
  return [tabs(defs, tab, (k) => location.replace('#/finance/' + k)), el('div.row', button(t('newTxn'), () => txnForm(), '', 'plus'),
    button(t('excel'), () => { Files.save(`${t('finance').replace(/[\\/:*?"<>|\s]+/g, '-')}-${D.today()}.xlsx`, Files.xlsx([{ name: t('finance'), rows: IO.build('rFinance', from, to) }], I18N.rtl)); }, 'ghost', 'backup'),
    button(t('pdf'), () => UI.printDoc(t('rFinance'), UI.table(IO.build('rFinance', from, to))), 'ghost', 'print')), body];
}

// ---- takvim ve görevler ----
function taskForm(date) {
  formSheet({ title: t('newTask'), values: { date: date || D.today() }, fields: [{ k: 'title', label: t('title'), req: true }, { k: 'date', label: t('date'), type: 'date', req: true }, { k: 'animalId', label: t('tag'), type: 'animal' }], onSave: (d) => DB.save({ t: 'task', ...d }) });
}
function act(k) {
  if (k.kind === 'health') return App.can('health', 'c') ? Ops.doneHealth(DB.get(k.ref)) : toast(t('noPerm'));
  if (k.kind === 'vaccine') return App.can('plan', 'u') ? Ops.donePlan(DB.get(k.ref)) : toast(t('noPerm'));
  if (['pregCheck', 'heatCheck', 'birth', 'dryOff'].includes(k.kind)) return Ops.matingDetail(DB.get(k.ref));
  if (k.kind === 'colostrum') return App.can('care', 'c') ? Young.careForm(DB.get(k.ref), 'colostrum') : toast(t('noPerm'));
  if (k.kind === 'job') return App.go('jobs');
  if (k.kind === 'collectDue' || k.kind === 'payDue') return App.go('party/' + k.ref);
  const type = k.kind === 'task' ? 'task' : 'animal';
  if (!App.can(type, 'u')) return toast(t('noPerm'));
  confirmBox(`${taskTitle(k)} — ${t('markDone')}?`).then(async (yes) => { if (!yes) return; await DB.save({ ...DB.get(k.ref), ...(type === 'task' ? { done: true } : { weaned: true, weanDate: D.today() }) }); App.render(); });
}
const taskTitle = (k) => {
  const who = k.animalId ? tagLabel(DB.get(k.animalId)) : k.herdId ? DB.get(k.herdId)?.name : k.species ? t(k.species) : '';
  const what = k.kind === 'task' || k.kind === 'job' ? k.text : k.amount ? `${t(k.kind)}: ${k.text} · ${money(k.amount)}` : k.kind === 'vaccine' ? `${t('vaccine')}: ${k.text}` : k.kind === 'health' ? `${t('upcomingTreat')}: ${k.text}` : t(k.kind);
  return [what, who].filter(Boolean).join(' — ');
};
const taskRow = (k) => { const d = D.diffDays(D.today(), k.date); return item(taskTitle(k), fmtDate(k.date), badge(d < 0 ? `${t('overdue')} ${-d}` : d === 0 ? t('today') : `${d} ${t('days')}`, d < 0 ? 'bad' : d === 0 ? 'warn' : ''), () => act(k)); };

const C = { month: '', day: '' };
function calendarView() {
  const tasks = D.buildTasks(DB, App.settings().durations, { accounts: App.can('deal', 'c') });
  const month = C.month || D.today().slice(0, 7);
  const first = new Date(month + '-01T00:00:00Z');
  const shift = (n) => { const d = new Date(first); d.setUTCMonth(d.getUTCMonth() + n); C.month = d.toISOString().slice(0, 7); C.day = ''; App.render(); };
  const startPad = (first.getUTCDay() + 6) % 7;
  const nDays = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const count = {}; tasks.forEach((k) => { count[k.date] = (count[k.date] || 0) + 1; });
  // uzun gün adları dar ekrana sığmazsa en kısa biçim kullanılır
  const long = new Intl.DateTimeFormat(I18N.locale, { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 1))).length > 4;
  const wdStyle = I18N.rtl || long ? 'narrow' : 'short';
  const wd = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(I18N.locale, { weekday: wdStyle, timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 1 + i))));
  const cells = [...wd.map((w) => el('span.wd', w)), ...Array.from({ length: startPad }, () => el('span'))];
  for (let i = 1; i <= nDays; i++) {
    const d = `${month}-${String(i).padStart(2, '0')}`;
    cells.push(el('button.day' + (d === D.today() ? '.today' : '') + (d === C.day ? '.on' : ''), { onclick: () => { C.day = C.day === d ? '' : d; App.render(); } }, String(i), count[d] ? el('em' + (d < D.today() ? '.late' : ''), String(count[d])) : null));
  }
  const shown = C.day ? tasks.filter((k) => k.date === C.day) : tasks.filter((k) => k.date.startsWith(month) || (month === D.today().slice(0, 7) && k.date < D.today()));
  return [el('div.monthbar', el('button.iconbtn.flip', { onclick: () => shift(-1), 'aria-label': '‹' }, '‹'), el('h2', new Intl.DateTimeFormat(I18N.locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(first)), el('button.iconbtn.flip', { onclick: () => shift(1), 'aria-label': '›' }, '›')),
    el('div.cal', cells),
    el('div.row', App.can('task', 'c') && button(t('newTask'), () => taskForm(C.day), '', 'plus'), button(t('vaccinePlan'), () => go('health/plan'), 'ghost', 'health')),
    section(C.day ? fmtDate(C.day) : t('tasks'), null, list(shown, taskRow, t('noTasks')))];
}

Object.assign(window, { Genetics, More: { geneticsView, financeView, calendarView, txnForm, taskForm, taskRow, taskTitle, totals } });
})();
