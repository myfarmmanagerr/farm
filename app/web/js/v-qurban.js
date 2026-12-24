// Kurban / adak / akika takibi: kim, hangi hayvan, kaç hisse, ödeme, kesim ve teslim durumu.
// Kayıtlar yalnız işletme sahibine görünür (para bilgisi içerir).
(function () {
const { el, fmtDate, fmtNum, money, formSheet, list, item, badge, section, button, toast, confirmBox, sheet, stat, tabs } = UI;
const KINDS = ['qurban', 'vow', 'aqiqah', 'thanks', 'other'];
const STATUS = ['planned', 'reserved', 'slaughtered', 'delivered', 'cancelled'];
const TONE = { planned: '', reserved: 'info', slaughtered: 'ok', delivered: 'ok', cancelled: 'bad' };
const S = { year: '', tab: 'open' };
const usable = () => Plans.allows('qurban') && App.can('qurban', 'c');
const cap = (species) => (species === 'cattle' ? 7 : 1); // büyükbaşta bir hayvana en çok 7 hisse
const yearOf = (x) => String(x.date || '').slice(0, 4);
const rows = () => DB.all('qurban').sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.u - a.u);
const left = (x) => (x.price || 0) - (x.paid || 0);

// ---- cari hesap ve finans ile otomatik eşitleme ----
// Her kurban/adak kaydı için: müşteri (cari kart), satış (deal-q-…), tahsilat (pay-q-…) ve gelir kaydı (txn-…) tutulur.
const acctOn = () => Plans.allows('accounts') && App.can('deal', 'c');
const ids = (q) => ({ deal: `deal-q-${q.id}`, pay: `pay-q-${q.id}`, txn: `txn-pay-pay-q-${q.id}` });
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
async function syncAcct(q) {
  if (!acctOn() || !q?.id) return 0;
  const k = ids(q), live = (x) => !!DB.get(x);
  const drop = (list) => { const l = list.filter(live); return l.length ? DB.remove(l) : null; };
  if (q.toAcct === false || q.status === 'cancelled' || !(q.price > 0) || !q.customer) { await drop([k.deal, k.pay, k.txn]); return 0; }
  const fold = D.fold(q.customer);
  const party = DB.all('party').find((p) => D.fold(p.name) === fold) || await DB.save({ t: 'party', name: q.customer, phone: q.phone || '', note: t('qurban') });
  const st = App.settings(), tag = q.animalId && DB.get(q.animalId)?.tag, n = q.shares || 1;
  const item = `${t('qk_' + q.kind)}${tag ? ' — ' + tag : ''}`, category = st.catIn[1] || t('catOther');
  const batch = [{ ...(DB.get(k.deal) || {}), id: k.deal, t: 'deal', del: 0, dir: 'sale', partyId: party.id, item, qty: n, unit: t('qShares'), price: r2(q.price / n), total: q.price, date: q.date || D.today(), due: q.deliveryDate || '', qId: q.id }];
  if (q.paid > 0) {
    const old = DB.get(k.pay), date = old && r2(old.amount) === r2(q.paid) ? old.date : D.today();
    batch.push({ ...(old || {}), id: k.pay, t: 'pay', del: 0, dir: 'in', partyId: party.id, amount: q.paid, date, method: old?.method || 'cash', toFinance: true, category, note: item, qId: q.id },
      { ...(DB.get(k.txn) || {}), id: k.txn, t: 'txn', del: 0, dir: 'income', category, amount: q.paid, date, method: old?.method || 'cash', note: [party.name, item].join(' — '), payId: k.pay });
  } else await drop([k.pay, k.txn]);
  await DB.put(batch);
  return 1;
}
async function syncAll(year) {
  if (!acctOn()) return toast(t('qSyncNoPlan'));
  let n = 0;
  for (const x of rows().filter((r) => !year || yearOf(r) === year)) n += await syncAcct(x);
  toast(`${n} ${t('qSyncCount')}`); App.render();
}

function form(q) {
  const animals = DB.all('animal').filter((a) => a.status === 'active' || a.id === q?.animalId);
  formSheet({
    title: q ? t('edit') : t('qNew'), values: q ? { ...q, toAcct: q.toAcct !== false } : { kind: 'qurban', status: 'planned', date: D.today(), shares: 1, toAcct: acctOn() },
    fields: [{ k: 'kind', label: t('qKind'), type: 'select', req: true, options: KINDS.map((k) => [k, t('qk_' + k)]) },
      { k: 'customer', label: t('name'), req: true }, { k: 'phone', label: t('phone'), type: 'tel' },
      { k: 'date', label: t('qOrderDate'), type: 'date', req: true },
      { k: 'animalId', label: t('qAnimal'), type: 'animal', list: animals }, { k: 'shares', label: t('qShares'), type: 'number', req: true },
      { k: 'price', label: t('qPrice'), type: 'number' }, { k: 'paid', label: t('qPaid'), type: 'number' },
      { k: 'status', label: t('status'), type: 'select', req: true, options: STATUS.map((k) => [k, t('qs_' + k)]) },
      { k: 'slaughterDate', label: t('qSlaughter'), type: 'date' }, { k: 'deliveryDate', label: t('qDelivery'), type: 'date' }, { k: 'note', label: t('note') },
      acctOn() ? { k: 'toAcct', label: `${t('qToAccounts')} (${t('qAcctHint')})`, type: 'check' } : null],
    async onSave(d) {
      const n = Math.floor(Number(d.shares));
      if (!(n >= 1) || n > 7) throw new Error(t('qShares'));
      if ((d.paid || 0) > (d.price || 0) && d.price) throw new Error(t('qPaid'));
      const a = d.animalId && DB.get(d.animalId);
      if (a) {
        const used = D.sum(DB.all('qurban').filter((x) => x.animalId === a.id && x.id !== q?.id && x.status !== 'cancelled'), (x) => x.shares || 1);
        if (d.status !== 'cancelled' && used + n > cap(a.species)) throw new Error(`${t('qCapacity')}: ${cap(a.species)} (${t('qShares')}: ${used})`);
      }
      const saved = await DB.save({ ...q, ...d, shares: n, species: a?.species || q?.species || '', t: 'qurban', toAcct: d.toAcct !== false });
      await syncAcct(saved);
    }
  });
}

async function setStatus(q, status) {
  const date = D.today(), patch = { status };
  if (status === 'slaughtered') patch.slaughterDate = q.slaughterDate || date;
  if (status === 'delivered') { patch.deliveryDate = date; patch.slaughterDate = q.slaughterDate || date; }
  await syncAcct(await DB.save({ ...DB.get(q.id), ...patch }));
  // kesilen hayvan sürüden çıkar (yalnız bu hayvana bağlı tüm kayıtlar kesildiyse sorulur)
  const a = q.animalId && DB.get(q.animalId);
  if (status === 'slaughtered' && a?.status === 'active' && await confirmBox(`${a.tag} — ${t('qLeaveHerd')}`)) await DB.save({ ...a, status: 'sold', statusDate: date, statusNote: t('qk_' + q.kind) });
  App.render();
}

function detail(q) {
  const a = q.animalId && DB.get(q.animalId);
  const kv = (k, v) => (v || v === 0 ? el('div.kv', el('span', k), el('b', { dir: 'auto' }, String(v))) : null);
  let close;
  const act = (fn) => () => { close(); fn(); };
  close = sheet(`${t('qk_' + q.kind)} — ${q.customer}`, [el('section.card', kv(t('status'), t('qs_' + q.status)), kv(t('phone'), q.phone), kv(t('qOrderDate'), fmtDate(q.date)), kv(t('tag'), a && UI.tagLabel(a)), kv(t('qShares'), q.shares || 1),
      kv(t('qPrice'), money(q.price)), kv(t('qPaid'), money(q.paid)), kv(t('openAmount'), money(left(q))), kv(t('qSlaughter'), q.slaughterDate && fmtDate(q.slaughterDate)), kv(t('qDelivery'), q.deliveryDate && fmtDate(q.deliveryDate)), kv(t('qInAccounts'), acctOn() ? t(DB.get(ids(q).deal) ? 'yes' : 'no') : null), kv(t('note'), q.note)),
    el('div.actions', ...['slaughtered', 'delivered', 'cancelled'].filter((s) => s !== q.status).map((s) => button(t('qs_' + s), act(() => setStatus(q, s)), s === 'cancelled' ? 'ghost' : '')),
      DB.get(ids(q).deal) ? button(t('accounts'), act(() => App.go('party/' + DB.get(ids(q).deal).partyId)), 'ghost') : null,
      button(t('edit'), act(() => form(DB.get(q.id))), 'ghost'), button(t('del'), act(async () => { if (await confirmBox(t('confirmDel'))) { const k = ids(q); await DB.remove([q.id, ...[k.deal, k.pay, k.txn].filter((i) => DB.get(i))]); App.render(); } }), 'ghost danger'))]);
}

function view([tab]) {
  if (!Plans.allows('qurban')) return [Plans.notice('qurban')];
  if (!App.can('qurban', 'c')) return [el('p.empty', t('noPerm'))];
  S.tab = tab || S.tab;
  const all = rows(), years = [...new Set([...all.map(yearOf), D.today().slice(0, 4)])].filter(Boolean).sort().reverse();
  if (!S.year || !years.includes(S.year)) S.year = D.today().slice(0, 4);
  const inYear = all.filter((x) => yearOf(x) === S.year), live = inYear.filter((x) => x.status !== 'cancelled');
  const shown = inYear.filter((x) => (S.tab === 'all' ? true : S.tab === 'open' ? ['planned', 'reserved'].includes(x.status) : S.tab === 'done' ? ['slaughtered', 'delivered'].includes(x.status) : x.status === 'cancelled'));
  const defs = [['open', t('qOpen')], ['done', t('qDone')], ['cancelled', t('qs_cancelled')], ['all', t('all')]];
  const yearSel = el('select', { id: 'q-year', 'aria-label': t('year'), onchange: (e) => { S.year = e.target.value; App.render(); } }, years.map((y) => el('option', { value: y, selected: y === S.year }, y)));
  return [el('div.row', yearSel, button(t('qNew'), () => form(), '', 'plus'), button(t('reports'), () => App.go('reports/rQurban'), 'ghost', 'reports'), acctOn() ? button(t('qSyncAll'), () => syncAll(S.year), 'ghost', 'sync') : null),
    el('div.stats.money', stat(t('count'), live.length), stat(t('qShares'), D.sum(live, (x) => x.shares || 1)), stat(t('qPrice'), money(D.sum(live, (x) => x.price))), stat(t('qCollected'), money(D.sum(live, (x) => x.paid))), stat(t('openAmount'), money(D.sum(live, left)), null, D.sum(live, left) > 0 ? 'bad' : 'ok')),
    tabs(defs, S.tab, (k) => { S.tab = k; App.render(); }),
    list(shown, (x) => item(`${x.customer} · ${t('qk_' + x.kind)}`, [fmtDate(x.date), x.animalId && DB.get(x.animalId)?.tag, `${x.shares || 1} ${t('qShares')}`, x.price ? `${t('openAmount')}: ${money(left(x))}` : ''].filter(Boolean).join(' · '), badge(t('qs_' + x.status), TONE[x.status]), () => detail(x)), t('noData'))];
}

function homeCard() {
  if (!usable()) return null;
  const open = rows().filter((x) => ['planned', 'reserved'].includes(x.status));
  return open.length ? section(`${t('qurban')} (${open.length})`, button(t('more'), () => App.go('qurban'), 'ghost small'), open.slice(0, 4).map((x) => item(x.customer, `${t('qk_' + x.kind)} · ${x.shares || 1} ${t('qShares')}`, badge(t('qs_' + x.status), TONE[x.status]), () => detail(x)))) : null;
}

Hooks.routes.qurban = [view, 'qurban'];
Hooks.menuExtra.push((group) => (group === 'gHerd' && usable() ? [{ path: 'qurban', label: t('qurban'), icon: 'star' }] : []));
Hooks.homeCards.push(homeCard);
Hooks.quickExtra.push(() => (usable() ? [{ key: 'qNew', label: t('qNew'), icon: 'star', run: () => form() }] : []));
})();
