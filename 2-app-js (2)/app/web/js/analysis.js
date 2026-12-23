// Asistanın analiz çekirdeği: çiftlik kayıtlarından özet, uyarı ve soru yanıtları üretir.
// DOM kullanmaz, veriyi değiştirmez ve cihaz dışına bir şey göndermez.
// ctx = { today, settings, can:{finance,accounts,owner}, allow(özellik), synced, lastBackup, weather:[], private, f }
// f = { t, date, num, money, term, breed, tag, taskTitle }  — metin biçimleyicileri
// private: yapay zekâ modeline gidecek özet için; kişi/cari adları ve serbest metinler yazılmaz.
(function (g) {
const D = g.D || require('./domain.js');
const SHIFT_NAMES = ['shiftMorning', 'shiftEvening', 'shiftNight'];
const SPECIES = ['cattle', 'sheep', 'goat'];
const INTENTS = ['attention', 'summary', 'withdrawal', 'health', 'births', 'milk', 'weight', 'stock', 'finance', 'accounts', 'tasks', 'staff', 'young', 'paddocks', 'counts', 'weather'];
const GENERIC = { attention: 1, summary: 0, counts: 0 };
const TOPIC_FEATURE = { staff: 'staff', young: 'young', accounts: 'accounts', weather: 'weather' };
const MONEY_TOPICS = { finance: 'finance', accounts: 'accounts' };

const fill = (text, vars) => String(text).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
const say = (ctx, key, vars = {}) => fill(ctx.f.t(key), vars);
const allowed = (ctx, topic) => (!MONEY_TOPICS[topic] || !!ctx.can[MONEY_TOPICS[topic]]) && (!TOPIC_FEATURE[topic] || ctx.allow(TOPIC_FEATURE[topic]));
const num = (v) => Number(v) || 0;
const join = (...parts) => parts.filter(Boolean).join(' · ');
const active = (db) => db.all('animal').filter((a) => a.status === 'active');
const live = (db, id) => { const a = db.get(id); return a && a.status === 'active' ? a : null; };
const between = (x, from, to) => D.validDate(x) && x >= from && x <= to;
const pct = (ctx, x) => ctx.f.num(Math.round(x * 100));
const percent = (ctx, x) => say(ctx, 'asPct', { n: pct(ctx, x) });

// ---- ölçümler ----
function milkPeriod(db, from, to) {
  const days = new Set(), animals = new Map();
  let total = 0;
  for (const m of db.all('milk')) {
    if (!between(m.date, from, to)) continue;
    total += num(m.liters); days.add(m.date);
    if (!m.animalId) continue;
    const cur = animals.get(m.animalId) || { sum: 0, days: new Set() };
    cur.sum += num(m.liters); cur.days.add(m.date); animals.set(m.animalId, cur);
  }
  return { total, days: days.size, avg: days.size ? total / days.size : 0, animals };
}
// bugün sağım bitmemiş olabileceği için dönemler dünle biter
function milkTrend(db, today) {
  const now = milkPeriod(db, D.addDays(today, -7), D.addDays(today, -1)), prev = milkPeriod(db, D.addDays(today, -14), D.addDays(today, -8));
  const enough = now.days >= 3 && prev.days >= 3 && prev.avg > 0;
  const drop = enough ? (prev.avg - now.avg) / prev.avg : null;
  const falling = [];
  for (const [id, a] of now.animals) {
    const b = prev.animals.get(id);
    if (!live(db, id) || !b || a.days.size < 3 || b.days.size < 3) continue;
    const x = a.sum / a.days.size, y = b.sum / b.days.size;
    if (y > 0 && (y - x) / y >= 0.25) falling.push({ id, now: x, prev: y, drop: (y - x) / y });
  }
  return { now, prev, drop, falling: falling.sort((a, b) => b.drop - a.drop) };
}
function stockState(db, today) {
  const from = D.addDays(today, -29);
  return db.all('stock').map((s) => {
    const uses = [...db.all('feed').filter((x) => x.stockId === s.id), ...db.all('health').filter((x) => x.drugId === s.id)].filter((x) => between(x.date, from, today) && num(x.qty) > 0);
    const first = uses.reduce((d, x) => (x.date < d ? x.date : d), today);
    // birkaç günlük kayıttan tahmin yapılırken en az bir haftaya yayılır
    const rate = uses.length ? D.sum(uses, (x) => x.qty) / Math.max(7, D.diffDays(first, today) + 1) : 0;
    const onHand = D.stockOnHand(db, s), low = onHand <= num(s.minQty);
    const daysLeft = rate > 0 ? Math.max(0, Math.floor(onHand / rate)) : null;
    return { s, onHand, low, daysLeft, soon: !low && daysLeft !== null && daysLeft <= 14 };
  });
}
function latestWeights(db) {
  const map = new Map();
  for (const w of db.all('weight')) {
    if (!D.validDate(w.date) || !(num(w.kg) > 0)) continue;
    if (!map.has(w.animalId)) map.set(w.animalId, []);
    map.get(w.animalId).push(w);
  }
  for (const l of map.values()) l.sort((a, b) => b.date.localeCompare(a.date) || num(b.u) - num(a.u));
  return map;
}
function weightLoss(db, today) {
  const out = [];
  for (const [id, l] of latestWeights(db)) {
    if (!live(db, id) || D.diffDays(l[0].date, today) > 60) continue;
    const before = l.find((w) => w.date < l[0].date);
    if (!before) continue;
    const drop = (num(before.kg) - num(l[0].kg)) / num(before.kg);
    if (drop >= 0.05) out.push({ id, now: l[0], before, drop });
  }
  return out.sort((a, b) => b.drop - a.drop);
}
function money(db, from, to) {
  const rows = db.all('txn').filter((x) => between(x.date, from, to));
  const inc = D.sum(rows.filter((x) => x.dir === 'income'), (x) => x.amount), expRows = rows.filter((x) => x.dir === 'expense'), exp = D.sum(expRows, (x) => x.amount);
  const cats = new Map();
  for (const x of expRows) cats.set(x.category || '', (cats.get(x.category || '') || 0) + num(x.amount));
  return { inc, exp, net: inc - exp, expCount: expRows.length, cats: [...cats].sort((a, b) => b[1] - a[1]) };
}
const sick = (db) => db.all('health').filter((h) => h.kind === 'disease' && (h.recovery || 'ongoing') === 'ongoing' && live(db, h.animalId)).sort((a, b) => String(b.date).localeCompare(String(a.date)));
const withdrawing = (db, today) => [...D.withdrawals(db, today)].filter(([id]) => live(db, id));
const dueMatings = (db, today, days) => db.all('mating').filter((m) => ['open', 'pregnant'].includes(m.status) && live(db, m.femaleId) && between(m.dueDate, today, D.addDays(today, days))).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
function tasks(db, ctx) {
  const all = D.buildTasks(db, ctx.settings.durations, { accounts: !!ctx.can.accounts && ctx.allow('accounts') })
    .filter((k) => (k.kind !== 'job' || ctx.allow('jobs')) && (k.kind !== 'colostrum' || ctx.allow('young')));
  const rest = all.filter((k) => k.kind !== 'colostrum');
  return { colostrum: all.filter((k) => k.kind === 'colostrum'), overdue: rest.filter((k) => k.date < ctx.today), week: rest.filter((k) => between(k.date, ctx.today, D.addDays(ctx.today, 7))) };
}
function roster(db, ctx) {
  if (!ctx.allow('staff')) return null;
  const people = D.staffList(db).filter((p) => p.active !== false);
  if (!people.length) return null;
  const cfg = D.shiftConfig(ctx.settings);
  const shifts = cfg.shifts.map((s, i) => ({ s, name: s.name || ctx.f.t(SHIFT_NAMES[i]), on: people.filter((p) => D.workShift(db, cfg, p.id, ctx.today)?.id === s.id) }));
  // izin bilgisi yalnız işletme sahibine
  const absent = ctx.can.owner ? people.map((p) => ({ p, leave: D.leaveOn(db, p.id, ctx.today) })).filter((x) => x.leave) : [];
  const planned = shifts.some((x) => x.on.length);
  return { people, shifts, absent, planned, short: planned && ctx.can.owner ? shifts.filter((x) => x.on.length < x.s.min) : [] };
}
const openJobs = (db, ctx) => (ctx.allow('jobs') ? D.jobsOn(db, ctx.today, ctx.today).filter((x) => !x.done) : []);
const forecast = (ctx, days) => (ctx.allow('weather') ? (ctx.weather || []).filter((d) => between(d.date, ctx.today, D.addDays(ctx.today, days))) : []);

// ---- satır üreticileri ----
const animalLink = (id, tab) => `animal/${id}${tab ? '/' + tab : ''}`;
const who = (db, ctx, id) => { const a = db.get(id); return a ? ctx.f.tag(a) : '—'; };
const sickRow = (db, ctx, h) => ({ text: who(db, ctx, h.animalId), sub: join(h.diagnosis || h.drug, h.severity && ctx.f.t(h.severity), ctx.f.date(h.date)), link: animalLink(h.animalId, 'health') });
const wdRow = (db, ctx, [id, v]) => ({ text: who(db, ctx, id), sub: join(v.milk && `${ctx.f.t('milkUntil')} ${ctx.f.date(v.milk)}`, v.meat && `${ctx.f.t('meatUntil')} ${ctx.f.date(v.meat)}`), link: animalLink(id, 'health') });
const dueRow = (db, ctx, m) => ({ text: who(db, ctx, m.femaleId), sub: join(`${ctx.f.t('dueDate')}: ${ctx.f.date(m.dueDate)}`, ctx.f.t(m.status)), link: animalLink(m.femaleId, 'repro') });
const taskRow = (ctx, k) => ({ text: ctx.f.taskTitle(k), sub: ctx.f.date(k.date), link: k.animalId ? animalLink(k.animalId) : 'calendar' });
const stockRow = (ctx, x) => ({ text: x.s.name, sub: join(`${ctx.f.num(x.onHand)} ${ctx.f.term(x.s.unit) || ''}`.trim(), x.daysLeft !== null && say(ctx, 'asDaysLeft', { n: ctx.f.num(x.daysLeft) })), link: 'feed/stock' });
const fallRow = (db, ctx, x) => ({ text: who(db, ctx, x.id), sub: `${ctx.f.num(round(x.prev))} → ${ctx.f.num(round(x.now))} L (−${percent(ctx, x.drop)})`, link: animalLink(x.id, 'milk') });
const lossRow = (db, ctx, x) => ({ text: who(db, ctx, x.id), sub: `${ctx.f.num(x.before.kg)} → ${ctx.f.num(x.now.kg)} kg (−${percent(ctx, x.drop)}) · ${ctx.f.date(x.now.date)}`, link: animalLink(x.id, 'weight') });
const dealRow = (ctx, x) => ({ text: ctx.private ? ctx.f.t('accounts') : x.party.name, sub: join(ctx.f.money(x.open), ctx.f.date(x.deal.due)), link: 'party/' + x.party.id });
const weatherRow = (ctx, d) => ({ text: ctx.f.date(d.date), sub: join(`${ctx.f.num(Math.round(d.min))}° / ${ctx.f.num(Math.round(d.max))}°`, d.heat && ctx.f.t('heatRisk'), d.frost && ctx.f.t('frostRisk'), d.rain > 0 && `${ctx.f.num(d.rain)} mm`), sev: d.heat || d.frost ? 2 : 0, link: 'weather' });
const round = (x) => Math.round(x * 10) / 10;

// ---- dikkat edilecekler ----
// sev: 3 hemen, 2 yakında, 1 bilgi
function findings(db, ctx) {
  const out = [], today = ctx.today;
  const add = (id, sev, title, rows, link, detail) => out.push({ id, sev, title, rows: rows || [], link, detail });
  const group = (id, sev, key, list, row, link, detail) => { if (list.length) add(id, sev, say(ctx, key, { n: ctx.f.num(list.length) }), list.map(row), link, detail); };
  const task = tasks(db, ctx);
  group('colostrum', 3, 'fColostrum', task.colostrum, (k) => taskRow(ctx, k), 'young');
  group('disease', 3, 'fDisease', sick(db), (h) => sickRow(db, ctx, h), 'health');
  group('withdrawal', 3, 'fWithdraw', withdrawing(db, today), (x) => wdRow(db, ctx, x), 'health/upcoming', ctx.f.t('asWithdrawHint'));
  group('overdue', 3, 'fOverdue', task.overdue, (k) => taskRow(ctx, k), 'calendar');
  group('births', 2, 'fBirths', dueMatings(db, today, 14), (m) => dueRow(db, ctx, m), 'repro/due');
  const milk = milkTrend(db, today);
  if (milk.drop !== null && milk.drop >= 0.1) add('milk', 2, say(ctx, 'fMilkDown', { n: pct(ctx, milk.drop) }), [], 'milk', `${ctx.f.t('asDailyAvg')}: ${ctx.f.num(round(milk.prev.avg))} → ${ctx.f.num(round(milk.now.avg))} L`);
  group('milkAnimals', 2, 'fMilkAnimals', milk.falling, (x) => fallRow(db, ctx, x), 'milk');
  const stock = stockState(db, today);
  group('lowStock', 2, 'fLowStock', stock.filter((x) => x.low), (x) => stockRow(ctx, x), 'feed/stock');
  group('runOut', 2, 'fRunOut', stock.filter((x) => x.soon), (x) => stockRow(ctx, x), 'feed/stock');
  const pads = D.paddockStatus(db, ctx.settings.stay).list;
  group('overcrowded', 2, 'fOver', pads.filter((x) => x.over), (x) => ({ text: x.p.name, sub: `${x.inside.length}/${x.cap}`, link: 'paddock/' + x.p.id }), 'paddocks');
  const late = pads.flatMap((x) => x.late.map((a) => ({ a, x })));
  group('overstay', 2, 'fStay', late, ({ a, x }) => ({ text: ctx.f.tag(a), sub: x.p.name, link: animalLink(a.id, 'paddock') }), 'paddocks');
  group('weight', 2, 'fWeight', weightLoss(db, today), (x) => lossRow(db, ctx, x), 'animals');
  if (ctx.allow('young')) {
    const y = D.youngStats(db, D.youngConfig(ctx.settings), today);
    if (y.lossRate !== null && y.lossRate >= 0.05 && y.died.length + y.stillborn >= 2) add('youngLoss', 2, say(ctx, 'fYoungLoss', { n: pct(ctx, y.lossRate) }), y.died.map((a) => ({ text: ctx.f.tag(a), sub: ctx.f.date(a.statusDate), link: animalLink(a.id) })), 'young');
  }
  const wx = forecast(ctx, 2).filter((d) => d.heat || d.frost);
  if (wx.some((d) => d.heat)) add('heat', 2, ctx.f.t('heatRisk'), wx.filter((d) => d.heat).map((d) => weatherRow(ctx, d)), 'weather', ctx.f.t('heatAdvice'));
  if (wx.some((d) => d.frost)) add('frost', 2, ctx.f.t('frostRisk'), wx.filter((d) => d.frost).map((d) => weatherRow(ctx, d)), 'weather', ctx.f.t('frostAdvice'));
  const crew = roster(db, ctx);
  if (crew) group('staff', 2, 'fStaff', crew.short, (x) => ({ text: x.name, sub: `${x.on.length}/${x.s.min}`, link: 'staff' }), 'staff');
  group('jobs', 1, 'fJobs', openJobs(db, ctx), (x) => ({ text: ctx.private ? ctx.f.t('jobs') : x.job.title, sub: ctx.f.date(x.date), link: 'jobs' }), 'jobs');
  group('week', 1, 'fWeek', task.week, (k) => taskRow(ctx, k), 'calendar');
  if (ctx.can.finance) {
    const now = money(db, D.addDays(today, -29), today), prev = money(db, D.addDays(today, -59), D.addDays(today, -30));
    const detail = `${ctx.f.t('income')}: ${ctx.f.money(now.inc)} · ${ctx.f.t('expense')}: ${ctx.f.money(now.exp)}`;
    if (now.exp > now.inc) add('negative', 2, ctx.f.t('fNegative'), [], 'finance', detail);
    if (prev.expCount >= 2 && prev.exp > 0 && (now.exp - prev.exp) / prev.exp > 0.2) add('expense', 1, say(ctx, 'fExpense', { n: pct(ctx, (now.exp - prev.exp) / prev.exp) }), [], 'finance', detail);
  }
  if (ctx.can.accounts && ctx.allow('accounts')) {
    const due = D.accountsSummary(db, today).overdue;
    group('receivable', 2, 'fReceivable', due.filter((x) => x.deal.dir === 'sale'), (x) => dealRow(ctx, x), 'accounts');
    group('payable', 2, 'fPayable', due.filter((x) => x.deal.dir === 'purchase'), (x) => dealRow(ctx, x), 'accounts');
  }
  group('birthDate', 1, 'fNoBirthDate', active(db).filter((a) => !D.validDate(a.birthDate)), (a) => ({ text: ctx.f.tag(a), link: animalLink(a.id) }), 'animals');
  if (ctx.can.owner && !ctx.synced && active(db).length && (!D.validDate(ctx.lastBackup) || D.diffDays(ctx.lastBackup, today) > 14)) add('backup', 1, ctx.f.t('backupDue'), [], 'backup');
  // aynı önemde yazıldığı sıra korunur
  return out.sort((a, b) => b.sev - a.sev);
}

// ---- genel özet ----
function overview(db, ctx) {
  const t = ctx.f.t, today = ctx.today, since = D.addDays(today, -29);
  const all = active(db), animals = db.all('animal');
  const bySpecies = SPECIES.map((s) => [s, all.filter((a) => a.species === s).length]).filter(([, n]) => n);
  const pregnant = new Set(db.all('mating').filter((m) => m.status === 'pregnant' && live(db, m.femaleId)).map((m) => m.femaleId)).size;
  const rows = [
    { text: t('activeCount'), sub: join(ctx.f.num(all.length), ...bySpecies.map(([s, n]) => `${t(s)}: ${ctx.f.num(n)}`)), link: 'animals' },
    { text: `${t('female')} / ${t('male')}`, sub: `${ctx.f.num(all.filter((a) => a.sex === 'f').length)} / ${ctx.f.num(all.filter((a) => a.sex === 'm').length)}`, link: 'animals' },
    { text: t('pregnant'), sub: ctx.f.num(pregnant), link: 'repro' }
  ];
  if (ctx.allow('young')) rows.push({ text: t('young'), sub: ctx.f.num(D.youngList(db, D.youngConfig(ctx.settings), today).length), link: 'young' });
  const week = milkPeriod(db, D.addDays(today, -7), D.addDays(today, -1));
  if (week.days) rows.push({ text: t('asMilk7'), sub: `${ctx.f.num(round(week.total))} L · ${t('asDailyAvg')}: ${ctx.f.num(round(week.avg))} L`, link: 'milk' });
  rows.push({ text: t('asHealth30'), sub: ctx.f.num(db.all('health').filter((h) => between(h.date, since, today)).length), link: 'health' });
  const born = animals.filter((a) => between(a.birthDate, since, today)).length;
  const gone = (s) => animals.filter((a) => a.status === s && between(a.statusDate, since, today)).length;
  rows.push({ text: t('asChanges30'), sub: join(`${t('birth')}: ${ctx.f.num(born)}`, `${t('dead')}: ${ctx.f.num(gone('dead'))}`, `${t('sold')}: ${ctx.f.num(gone('sold'))}`), link: 'animals' });
  if (ctx.can.finance) {
    const m = money(db, since, today);
    rows.push({ text: t('asMoney30'), sub: join(`${t('income')}: ${ctx.f.money(m.inc)}`, `${t('expense')}: ${ctx.f.money(m.exp)}`, `${t('net')}: ${ctx.f.money(m.net)}`), link: 'finance' });
  }
  return rows;
}

// ---- soru yanıtları ----
function animalAnswer(db, ctx, a) {
  const t = ctx.f.t, today = ctx.today, link = (tab) => animalLink(a.id, tab);
  const rows = [{ text: ctx.f.tag(a), sub: join(t(a.species), t(a.sex === 'm' ? 'male' : 'female'), a.breed && ctx.f.breed(a.breed), D.ageText(a.birthDate, a.status === 'active' ? today : a.statusDate, [t('unitD'), t('unitMo'), t('unitY')]), t(a.status)), link: link() }];
  const herd = db.get(a.herdId), pad = db.get(a.paddockId);
  if (herd || pad) rows.push({ text: `${t('herd')} / ${t('paddock')}`, sub: join(herd?.name, pad?.name), link: link('paddock') });
  const w = latestWeights(db).get(a.id);
  if (w) { const gain = D.dailyGain(db, a); rows.push({ text: t('weigh'), sub: join(`${ctx.f.num(w[0].kg)} kg (${ctx.f.date(w[0].date)})`, gain !== null && `${t('dailyGain')}: ${ctx.f.num(gain)} g`), link: link('weight') }); }
  const milk = milkPeriod({ all: () => db.all('milk').filter((m) => m.animalId === a.id) }, D.addDays(today, -7), D.addDays(today, -1));
  if (milk.days) rows.push({ text: t('asMilk7'), sub: `${ctx.f.num(round(milk.total))} L · ${t('asDailyAvg')}: ${ctx.f.num(round(milk.avg))} L`, link: link('milk') });
  const wd = D.withdrawals(db, today).get(a.id);
  if (wd) rows.push({ ...wdRow(db, ctx, [a.id, wd]), text: t('withdrawal'), sev: 3 });
  for (const m of db.all('mating').filter((m) => m.femaleId === a.id && ['open', 'pregnant'].includes(m.status))) rows.push({ ...dueRow(db, ctx, m), text: t('repro') });
  for (const h of db.all('health').filter((h) => h.animalId === a.id && D.validDate(h.date)).sort((x, y) => y.date.localeCompare(x.date)).slice(0, 5)) {
    const ongoing = h.kind === 'disease' && (h.recovery || 'ongoing') === 'ongoing';
    rows.push({ text: `${t('health')}: ${t(h.kind)}`, sub: join(h.diagnosis, h.drug, ctx.f.date(h.date), h.kind === 'disease' && t(h.recovery || 'ongoing')), sev: ongoing ? 3 : 0, link: link('health') });
  }
  return { intent: 'animal', title: ctx.f.tag(a), rows };
}

const TITLES = { attention: 'asAttention', summary: 'asSummary', withdrawal: 'withdrawal', health: 'health', births: 'due30', milk: 'milk', weight: 'weigh', stock: 'stock', finance: 'finance', accounts: 'accounts', tasks: 'tasks', staff: 'staff', young: 'young', paddocks: 'paddocks', counts: 'activeCount', weather: 'weather' };

function answer(db, ctx, query) {
  if (query.animalId && db.get(query.animalId)) return animalAnswer(db, ctx, db.get(query.animalId));
  const intent = query.intent;
  if (!INTENTS.includes(intent)) return null;
  const t = ctx.f.t, today = ctx.today, rows = [];
  const res = { intent, title: t(TITLES[intent]), rows };
  if (!allowed(ctx, intent)) { res.note = t('noPerm'); return res; }
  const head = (text, list, sev) => { if (list.length) rows.push({ head: true, text: `${text} (${ctx.f.num(list.length)})`, sev }); return list; };
  const put = (list) => rows.push(...list);
  if (intent === 'attention') {
    for (const x of findings(db, ctx)) rows.push({ text: x.title, sub: join(x.detail, x.rows.slice(0, 5).map((r) => r.text).join(', ') + (x.rows.length > 5 ? ' …' : '')), sev: x.sev, link: x.link });
    if (!rows.length) res.note = t(active(db).length ? 'asAllGood' : 'asNoAnimals');
  } else if (intent === 'summary') {
    put(overview(db, ctx));
    const important = findings(db, ctx).filter((x) => x.sev >= 2);
    if (head(t('asAttention'), important, 2).length) put(important.map((x) => ({ text: x.title, sev: x.sev, link: x.link })));
  } else if (intent === 'health') {
    put(head(t('ongoing'), sick(db), 3).map((h) => sickRow(db, ctx, h)));
    put(head(t('upcomingTreat'), db.all('health').filter((h) => h.nextDate && !h.nextDone && live(db, h.animalId) && h.nextDate <= D.addDays(today, 30)).sort((a, b) => a.nextDate.localeCompare(b.nextDate)))
      .map((h) => ({ text: who(db, ctx, h.animalId), sub: join(t(h.kind), h.drug, ctx.f.date(h.nextDate)), sev: h.nextDate < today ? 3 : 0, link: animalLink(h.animalId, 'health') })));
    const chronic = db.all('health').filter((h) => h.kind === 'disease' && h.recovery === 'chronic' && live(db, h.animalId));
    put(head(t('chronic'), chronic).map((h) => sickRow(db, ctx, h)));
    put(head(t('withdrawal'), withdrawing(db, today), 3).map((x) => wdRow(db, ctx, x)));
  } else if (intent === 'withdrawal') {
    put(withdrawing(db, today).map((x) => wdRow(db, ctx, x)));
    if (rows.length) res.note = t('asWithdrawHint');
  } else if (intent === 'births') {
    put(dueMatings(db, today, 30).map((m) => dueRow(db, ctx, m)));
    const late = db.all('mating').filter((m) => ['open', 'pregnant'].includes(m.status) && live(db, m.femaleId) && D.validDate(m.dueDate) && m.dueDate < today);
    put(head(t('overdue'), late, 3).map((m) => dueRow(db, ctx, m)));
    const pregnant = db.all('mating').filter((m) => m.status === 'pregnant' && live(db, m.femaleId)).length;
    res.note = `${t('pregnant')}: ${ctx.f.num(pregnant)}`;
  } else if (intent === 'milk') {
    const m = milkTrend(db, today), todayTotal = D.sum(db.all('milk').filter((x) => x.date === today), (x) => x.liters);
    if (m.now.days || m.prev.days || todayTotal) {
      rows.push({ text: t('today'), sub: `${ctx.f.num(round(todayTotal))} L`, link: 'milk' },
        { text: t('asMilk7'), sub: `${ctx.f.num(round(m.now.total))} L · ${t('asDailyAvg')}: ${ctx.f.num(round(m.now.avg))} L`, link: 'milk' },
        { text: t('asPrev7'), sub: `${ctx.f.num(round(m.prev.total))} L · ${t('asDailyAvg')}: ${ctx.f.num(round(m.prev.avg))} L`, link: 'milk' });
      const top = [...m.now.animals].filter(([id]) => live(db, id)).map(([id, x]) => ({ id, avg: x.sum / x.days.size })).sort((a, b) => b.avg - a.avg);
      if (top.length) { rows.push({ head: true, text: t('asTopMilk') }); put(top.slice(0, 5).map((x) => ({ text: who(db, ctx, x.id), sub: `${ctx.f.num(round(x.avg))} L`, link: animalLink(x.id, 'milk') }))); }
      put(head(t('asFalling'), m.falling, 2).map((x) => fallRow(db, ctx, x)));
    }
  } else if (intent === 'weight') {
    put(head(t('asLosing'), weightLoss(db, today), 2).map((x) => lossRow(db, ctx, x)));
    const gains = active(db).map((a) => ({ a, g: D.dailyGain(db, a) })).filter((x) => x.g !== null).sort((a, b) => b.g - a.g);
    if (gains.length) { rows.push({ head: true, text: t('dailyGain') }); put(gains.slice(0, 8).map((x) => ({ text: ctx.f.tag(x.a), sub: `${ctx.f.num(x.g)} g`, link: animalLink(x.a.id, 'weight') }))); }
  } else if (intent === 'stock') {
    const rank = (x) => (x.low ? 0 : x.soon ? 1 : 2);
    put(stockState(db, today).sort((a, b) => rank(a) - rank(b) || String(a.s.name).localeCompare(String(b.s.name))).map((x) => ({ ...stockRow(ctx, x), sev: x.low ? 3 : x.soon ? 2 : 0 })));
  } else if (intent === 'finance') {
    const now = money(db, D.addDays(today, -29), today), prev = money(db, D.addDays(today, -59), D.addDays(today, -30)), month = money(db, today.slice(0, 7) + '-01', today);
    const line = (text, m) => ({ text, sub: join(`${t('income')}: ${ctx.f.money(m.inc)}`, `${t('expense')}: ${ctx.f.money(m.exp)}`, `${t('net')}: ${ctx.f.money(m.net)}`), sev: m.net < 0 ? 2 : 0, link: 'finance' });
    if (db.all('txn').length) {
      rows.push(line(t('thisMonth'), month), line(t('asMoney30'), now), line(t('asPrev30'), prev));
      if (now.cats.length) { rows.push({ head: true, text: `${t('expense')} · ${t('asMoney30')}` }); put(now.cats.slice(0, 6).map(([c, v]) => ({ text: ctx.f.term(c) || '—', sub: ctx.f.money(v), link: 'finance' }))); }
    }
  } else if (intent === 'accounts') {
    const s = D.accountsSummary(db, today);
    if (s.parties.length) rows.push({ text: t('receivable'), sub: ctx.f.money(s.receivable), link: 'accounts' }, { text: t('payable'), sub: ctx.f.money(s.payable), link: 'accounts' });
    for (const [dir, key] of [['sale', 'receivable'], ['purchase', 'payable']]) put(head(`${t('overdue')} · ${t(key)}`, s.overdue.filter((x) => x.deal.dir === dir), 2).map((x) => dealRow(ctx, x)));
  } else if (intent === 'tasks') {
    const k = tasks(db, ctx);
    put(head(t('colostrum'), k.colostrum, 3).map((x) => taskRow(ctx, x)));
    put(head(t('overdue'), k.overdue, 3).map((x) => taskRow(ctx, x)));
    put(head(t('asNext7'), k.week).map((x) => taskRow(ctx, x)));
    put(head(t('jobs'), openJobs(db, ctx)).map((x) => ({ text: ctx.private ? t('jobs') : x.job.title, sub: ctx.f.date(x.date), link: 'jobs' })));
  } else if (intent === 'staff') {
    const c = roster(db, ctx);
    if (c) {
      for (const x of c.shifts) rows.push({ text: `${x.name} (${x.s.start}–${x.s.end})`, sub: ctx.private ? `${x.on.length}/${x.s.min}` : x.on.map((p) => p.name).join(', ') || '—', sev: c.short.includes(x) ? 2 : 0, link: 'staff' });
      put(head(t('leaves'), c.absent, 2).map((x) => ({ text: ctx.private ? t('staff') : x.p.name, sub: ctx.private ? '' : t(LEAVE_LABEL[x.leave.kind] || 'lvOther'), link: 'staff/leave' })));
    }
  } else if (intent === 'young') {
    const cfg = D.youngConfig(ctx.settings), s = D.youngStats(db, cfg, today), list = D.youngList(db, cfg, today);
    if (list.length || s.born || s.stillborn) {
      rows.push({ text: t('young'), sub: ctx.f.num(list.length), link: 'young' }, { text: t('asBorn12'), sub: join(`${t('birth')}: ${ctx.f.num(s.born)}`, `${t('stillborn')}: ${ctx.f.num(s.stillborn)}`, `${t('dead')}: ${ctx.f.num(s.died.length)}`), link: 'young' });
      if (s.lossRate !== null) rows.push({ text: t('asLossRate'), sub: percent(ctx, s.lossRate), sev: s.lossRate >= 0.05 ? 2 : 0, link: 'young' });
      if (s.colostrumRate !== null) rows.push({ text: t('colostrum'), sub: percent(ctx, s.colostrumRate), link: 'young' });
      for (const [sp, g] of Object.entries(s.gains)) rows.push({ text: `${t('dailyGain')} · ${t(sp)}`, sub: `${ctx.f.num(g)} g`, link: 'young' });
      put(head(t('colostrum'), tasks(db, ctx).colostrum, 3).map((x) => taskRow(ctx, x)));
    }
  } else if (intent === 'paddocks') {
    const s = D.paddockStatus(db, ctx.settings.stay);
    put(s.list.map((x) => ({ text: x.p.name, sub: join(`${x.inside.length}${x.cap ? '/' + x.cap : ''}`, x.over && t('overcrowded'), x.late.length && `${x.late.length} ${t('overstay')}`), sev: x.over || x.late.length ? 2 : 0, link: 'paddock/' + x.p.id })));
    put(s.suggestions.filter((x) => x.to).map((x) => ({ text: `${x.from.p.name} → ${x.to.p.name}`, sub: `${t('asMove')}: ${ctx.f.num(x.n)}`, link: 'paddock/' + x.from.p.id })));
  } else if (intent === 'counts') {
    const all = active(db);
    for (const sp of SPECIES) {
      const l = all.filter((a) => a.species === sp);
      if (!l.length) continue;
      rows.push({ head: true, text: `${t(sp)}: ${ctx.f.num(l.length)}` });
      rows.push({ text: `${t('female')} / ${t('male')}`, sub: `${ctx.f.num(l.filter((a) => a.sex === 'f').length)} / ${ctx.f.num(l.filter((a) => a.sex === 'm').length)}`, link: 'animals' });
      const breeds = new Map();
      for (const a of l) breeds.set(a.breed || '', (breeds.get(a.breed || '') || 0) + 1);
      put([...breeds].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([b, n]) => ({ text: b ? ctx.f.breed(b) : t('asNoBreed'), sub: ctx.f.num(n), link: 'animals' })));
    }
    res.note = `${t('activeCount')}: ${ctx.f.num(all.length)}`;
  } else if (intent === 'weather') {
    put(forecast(ctx, 6).map((d) => weatherRow(ctx, d)));
    if (!rows.length) { res.note = t('asNoWeather'); res.link = 'weather'; }
  }
  if (!rows.length && !res.note) res.note = t('noData');
  return res;
}
const LEAVE_LABEL = { annual: 'lvAnnual', sick: 'lvSick', excuse: 'lvExcuse', unpaid: 'lvUnpaid', other: 'lvOther' };

// ---- sorunun konusunu bulma ----
// küçük harf, noktalama yok, Latin aksanları yok ("süt" = "sut")
const plain = (s) => D.fold(s).normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC')
  .replace(/[^\p{L}\p{M}\p{N}-]+/gu, ' ').trim();
// Sözcükleri boşlukla ayrılmayan ya da ek alan yazılarda anahtar sözcük metnin her yerinde aranır
const ANYWHERE = /[؀-ۿݐ-ݿऀ-෿฀-๿ᄀ-ᇿ぀-ヿ㐀-鿿가-힯]/;
function findAnimal(db, q) {
  const padded = ` ${q} `, list = db.all('animal');
  const rank = (a) => (a.status === 'active' ? 1 : 0);
  let best = null;
  for (const a of list) {
    for (const [value, min] of [[a.tag, 3], [a.name, 3]]) {
      const v = plain(value || '');
      if (v.length < min || !padded.includes(` ${v} `)) continue;
      if (!best || v.length > best.len || (v.length === best.len && rank(a) > rank(best.a))) best = { a, len: v.length };
    }
  }
  if (best) return best.a;
  // küpe numarasının son rakamları
  for (const token of q.split(' ')) if (/\d{4,}/.test(token)) { const a = D.matchTag(list, token); if (a) return a; }
  return null;
}
// words: { konu: ['anahtar sözcükler', ...] }
function match(db, question, words) {
  const q = plain(question);
  if (!q) return {};
  const animal = findAnimal(db, q);
  if (animal) return { animalId: animal.id };
  const padded = ` ${q}`;
  let best = null;
  for (const intent of INTENTS) {
    let score = 0;
    const seen = new Set();
    for (const raw of words[intent] || []) {
      const k = plain(raw);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      if (ANYWHERE.test(k) ? q.includes(k) : padded.includes(` ${k}`)) score += k.length * k.length;
    }
    // "süt durumu" gibi sorularda genel sözcük değil konu sözcüğü belirleyicidir
    const tier = GENERIC[intent] ?? 2;
    if (score && (!best || tier > best.tier || (tier === best.tier && score > best.score))) best = { intent, score, tier };
  }
  return best ? { intent: best.intent } : {};
}

// ---- yapay zekâ modeline gönderilecek özet ----
// Kişi ve cari adları, telefonlar, notlar, veteriner adı, görev başlıkları ve çiftlik adı yazılmaz.
function context(db, ctx, query = {}, limit = 24000) {
  const c = { ...ctx, private: true }, today = c.today, out = [];
  const line = (r) => (r.head ? `# ${r.text}` : `- ${r.text}${r.sub ? ': ' + r.sub : ''}`);
  const block = (title, rows, max = 15) => { if (rows.length) out.push(`\n## ${title}`, ...rows.slice(0, max).map(line), ...(rows.length > max ? [`- (+${rows.length - max} more)`] : [])); };
  out.push(`Date: ${today}`, `Currency: ${c.settings.currency}`);
  if (query.animalId) { const a = db.get(query.animalId); if (a) block('Animal asked about', animalAnswer(db, c, a).rows, 20); }
  block('Overview', overview(db, c), 20);
  const found = findings(db, c);
  if (found.length) out.push('\n## Attention list (severity 3 = urgent)');
  for (const x of found) out.push(`- [${x.sev}] ${x.title}${x.detail ? ' | ' + x.detail : ''}`, ...x.rows.slice(0, 8).map((r) => '  ' + line(r)));
  for (const topic of ['births', 'milk', 'stock', 'finance', 'accounts', 'staff', 'young', 'paddocks', 'counts', 'weather']) {
    if (!allowed(c, topic)) continue;
    const r = answer(db, c, { intent: topic });
    block(topic, r.rows, topic === 'counts' ? 30 : 15);
  }
  const weights = latestWeights(db), milk = milkPeriod(db, D.addDays(today, -7), D.addDays(today, -1)).animals;
  const pregnant = new Set(db.all('mating').filter((m) => m.status === 'pregnant').map((m) => m.femaleId));
  out.push('\n## Active animals (tag | species | sex | breed | birth date | last weight kg | milk L/day, 7 days | pregnant)');
  let size = out.join('\n').length, listed = 0;
  const herd = active(db);
  for (const a of herd) {
    const m = milk.get(a.id);
    const row = [a.tag, a.species, a.sex, a.breed || '', a.birthDate || '', weights.get(a.id)?.[0].kg ?? '', m ? round(m.sum / m.days.size) : '', pregnant.has(a.id) ? 'yes' : ''].join(' | ');
    if (size + row.length > limit - 80) break;
    out.push(row); size += row.length + 1; listed++;
  }
  if (listed < herd.length) out.push(`(+${herd.length - listed} animals not listed)`);
  return out.join('\n').slice(0, limit);
}

g.Analysis = { INTENTS, allowed, fill, milkTrend, stockState, weightLoss, findings, overview, answer, match, plain, context };
if (typeof module !== 'undefined') module.exports = g.Analysis;
})(typeof window !== 'undefined' ? window : globalThis);
