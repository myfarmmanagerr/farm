// Satış, alım ve cari hesap: müşteri ve tedarikçiler, vadeli satış/alım, tahsilat ve ödeme,
// hesap ekstresi. Tahsilat ve ödemeler istenirse gelir-gidere de işlenir. Yalnız işletme sahibi.
(function () {
const { el, fmtDate, fmtNum, money, formSheet, list, item, badge, section, button, toast, confirmBox, sheet, tabs, stat, table, printDoc } = UI;
const METHODS = ['cash', 'bank', 'card'];
const DEAL = { sale: 'sale', purchase: 'purchase' }, PAY = { in: 'payIn', out: 'payOut' };
const S = { q: '' };

const parties = () => DB.all('party').sort((a, b) => a.name.localeCompare(b.name));
const partyName = (id) => DB.get(id)?.name || '—';
const signed = (v) => (v > 0 ? `${t('receivable')}: ${money(v)}` : v < 0 ? `${t('payable')}: ${money(-v)}` : t('noBalance'));
const balanceBadge = (a) => badge(signed(a.balance), a.overdue.length ? 'bad' : a.balance > 0 ? 'ok' : a.balance < 0 ? 'warn' : '');

function partyForm(p, after) {
  formSheet({
    title: p ? t('edit') : t('newParty'), values: p || {},
    fields: [{ k: 'name', label: t('name'), req: true }, { k: 'phone', label: t('phone') }, { k: 'note', label: t('note'), type: 'textarea' }],
    async onSave(d) {
      if (DB.all('party').some((x) => x.id !== p?.id && D.fold(x.name) === D.fold(d.name))) throw new Error(t('partyExists'));
      const saved = await DB.save({ ...p, ...d, t: 'party' });
      if (after) setTimeout(() => after(saved));
    }
  });
}

const partyField = () => ({ k: 'partyId', label: t('party'), type: 'select', req: true, options: parties().map((p) => [p.id, p.name]) });

async function syncTxn(pay) {
  const id = `txn-pay-${pay.id}`;
  if (pay.toFinance) {
    await DB.save({ id, t: 'txn', dir: pay.dir === 'in' ? 'income' : 'expense', category: pay.category || t('catOther'), amount: pay.amount, date: pay.date, method: pay.method, note: [partyName(pay.partyId), pay.note].filter(Boolean).join(' — '), payId: pay.id, del: 0 });
  } else if (DB.get(id)) await DB.remove([id]);
}

const defaultCategory = (dir) => { const st = App.settings(); return (dir === 'in' ? st.catIn[1] : st.catOut[st.catOut.length - 1]) || t('catOther'); };

function payForm(x, preset = {}) {
  if (!DB.all('party').length) return partyForm(null, (p) => payForm(x, { ...preset, partyId: p.id }));
  const st = App.settings();
  const values = x ? { ...x, category: I18N.term(x.category) } : { dir: 'in', date: D.today(), method: 'cash', toFinance: true, ...preset };
  if (!x) values.category = values.category || defaultCategory(values.dir);
  let dir = values.dir;
  const form = formSheet({
    title: x ? t('edit') : t(PAY[values.dir]), values,
    fields: [{ k: 'dir', label: t('type'), type: 'select', req: true, options: [['in', t('payIn')], ['out', t('payOut')]] }, partyField(),
      { k: 'amount', label: `${t('amount')} (${st.currency})`, type: 'number', req: true }, { k: 'date', label: t('date'), type: 'date', req: true },
      { k: 'method', label: t('method'), type: 'select', req: true, options: METHODS.map((k) => [k, t(k)]) },
      { k: 'toFinance', label: t('toFinance'), type: 'check' }, { k: 'category', label: t('category'), suggest: [...st.catIn, ...st.catOut] }, { k: 'note', label: t('note'), type: 'textarea' }],
    onInput(form) {
      const now = form.inputs.dir.input.value;
      if (now !== dir) { dir = now; form.inputs.category.input.value = defaultCategory(now); }
      form.inputs.category.node.hidden = !form.inputs.toFinance.input.checked;
    },
    async onSave(d) {
      if (!(d.amount > 0)) throw new Error(`${t('required')}: ${t('amount')}`);
      const saved = await DB.save({ ...x, ...d, t: 'pay' });
      await syncTxn(saved);
    }
  });
  if (x) form.inputs.note.node.after(button(t('del'), async () => {
    if (!await confirmBox(t('confirmDel'))) return;
    const txn = `txn-pay-${x.id}`;
    await DB.remove([x.id, ...(DB.get(txn) ? [txn] : [])]); UI.closeAll(); App.render();
  }, 'ghost danger', 'trash'));
}

function dealForm(x, preset = {}) {
  if (!DB.all('party').length) return partyForm(null, (p) => dealForm(x, { ...preset, partyId: p.id }));
  const st = App.settings();
  const values = x || { dir: 'sale', date: D.today(), ...preset };
  const sale = values.dir === 'sale';
  const choices = DB.all('animal').filter((a) => a.status === 'active' || values.animalIds?.includes(a.id));
  const form = formSheet({
    title: x ? t('edit') : t(sale ? 'newSale' : 'newPurchase'), values,
    fields: [partyField(), { k: 'item', label: t('dealItem'), req: true },
      { k: 'qty', label: t('qty'), type: 'number' }, { k: 'unit', label: t('unit'), suggest: ['kg', 'L', t('animal')] }, { k: 'price', label: `${t('unitPriceShort')} (${st.currency})`, type: 'number' },
      { k: 'total', label: `${t('total')} (${st.currency})`, type: 'number', req: true }, { k: 'date', label: t('date'), type: 'date', req: true }, { k: 'due', label: t('dueDay'), type: 'date' },
      sale ? { k: 'animalIds', label: t('animals'), type: 'animals', list: choices } : null,
      sale ? { k: 'markSold', label: t('markSold'), type: 'check' } : null,
      x ? null : { k: 'paidNow', label: `${t('paidNow')} (${st.currency})`, type: 'number' },
      { type: 'info', label: t('dealHint') }, { k: 'note', label: t('note'), type: 'textarea' }],
    onInput(form, e) {
      const { qty, price, total } = form.inputs;
      if ((e?.target === qty.input || e?.target === price.input) && qty.input.value && price.input.value) total.input.value = Math.round(qty.input.value * price.input.value * 100) / 100;
    },
    async onSave(d) {
      if (!(d.total > 0)) throw new Error(`${t('required')}: ${t('total')}`);
      if (d.due && d.due < d.date) throw new Error(t('errDue'));
      const paidNow = d.paidNow || 0; delete d.paidNow;
      if (paidNow > d.total) throw new Error(t('errPaid'));
      const sold = d.markSold ? (d.animalIds || []).map((id) => DB.get(id)).filter((a) => a?.status === 'active') : [];
      if (sold.length) {
        const w = D.withdrawals(DB, d.date);
        if (sold.some((a) => w.get(a.id)?.meat) && !await confirmBox(t('meatWarn'))) return false;
      }
      const saved = await DB.save({ ...x, ...d, dir: values.dir, t: 'deal' });
      // hayvan kaydını herkes görür: açıklamaya alıcı adı yazılmaz
      if (sold.length) await Animals.setStatus(sold, 'sold', d.date, '');
      if (paidNow > 0) {
        const dir = values.dir === 'sale' ? 'in' : 'out';
        await syncTxn(await DB.save({ t: 'pay', partyId: saved.partyId, dir, amount: paidNow, date: saved.date, method: 'cash', toFinance: true, category: defaultCategory(dir), note: saved.item }));
      }
    }
  });
  if (x) form.inputs.note.node.after(button(t('del'), async () => { if (await confirmBox(t('confirmDel'))) { await DB.remove([x.id]); UI.closeAll(); App.render(); } }, 'ghost danger', 'trash'));
}

function dealRow(d, open, withName = true) {
  const late = open > 0 && d.due && d.due < D.today();
  const detail = [fmtDate(d.date), t(DEAL[d.dir] || 'sale'), d.qty ? `${fmtNum(d.qty, 2)} ${I18N.term(d.unit) || ''}`.trim() : '', d.due ? `${t('dueDay')}: ${fmtDate(d.due)}` : ''].filter(Boolean).join(' · ');
  const state = open > 0 ? badge(`${late ? t('overdue') : t('openAmount')}: ${money(open)}`, late ? 'bad' : 'warn') : badge(t('settled'), 'ok');
  return item(withName ? `${partyName(d.partyId)} — ${d.item}` : d.item, detail, el('span.stack', el('b', money(d.total)), state), () => dealForm(d));
}
const payRow = (p, withName = true) => item(withName ? partyName(p.partyId) : t(PAY[p.dir] || 'payIn'), [fmtDate(p.date), withName ? t(PAY[p.dir] || 'payIn') : '', p.method && t(p.method), p.note].filter(Boolean).join(' · '),
  el('b.' + (p.dir === 'in' ? 'plus' : 'minus'), (p.dir === 'in' ? '+' : '−') + money(p.amount)), () => payForm(p));

const actions = (preset = {}) => el('div.row',
  button(t('newSale'), () => dealForm(null, { ...preset, dir: 'sale' }), '', 'plus'),
  button(t('newPurchase'), () => dealForm(null, { ...preset, dir: 'purchase' }), 'ghost', 'plus'),
  button(t('payIn'), () => payForm(null, { ...preset, dir: 'in' }), 'ghost'),
  button(t('payOut'), () => payForm(null, { ...preset, dir: 'out' }), 'ghost'));

const exportRow = (name, rows) => el('div.row',
  button(t('excel'), () => Files.save(`${name}-${D.today()}.xlsx`.replace(/[\\/:*?"<>|\s]+/g, '-'), Files.xlsx([{ name: t('accounts'), rows }], I18N.rtl)), 'ghost', 'backup'),
  button(t('pdf'), () => printDoc(name, table(rows)), 'ghost', 'print'));

function balanceRows() {
  return [[t('party'), t('phone'), t('sale'), t('payIn'), t('purchase'), t('payOut'), t('balance'), t('overdue')],
    ...D.accountsSummary(DB).parties.sort((a, b) => a.p.name.localeCompare(b.p.name)).map((a) => [a.p.name, a.p.phone || '', a.sales, a.received, a.purchases, a.paid, a.balance, D.sum(a.overdue, (d) => a.open[d.id])])];
}
function statementRows(acc) {
  return [[t('date'), t('type'), t('desc'), t('amount'), t('balance')],
    ...acc.rows.map(({ x, change, balance }) => [x.date, x.t === 'deal' ? t(DEAL[x.dir] || 'sale') : t(PAY[x.dir] || 'payIn'), (x.t === 'deal' ? x.item : x.note) || '', change, balance])];
}

function partiesTab() {
  const s = D.accountsSummary(DB), results = el('div');
  const draw = () => {
    const q = D.fold(S.q);
    const found = s.parties.filter((a) => !q || D.fold(`${a.p.name} ${a.p.phone || ''}`).includes(q)).sort((a, b) => b.overdue.length - a.overdue.length || a.p.name.localeCompare(b.p.name));
    results.replaceChildren(list(found, (a) => item(a.p.name, a.p.phone || '', balanceBadge(a), () => App.go('party/' + a.p.id)), t('noParties')));
  };
  draw();
  return [el('div.stats.money', stat(t('receivable'), money(s.receivable), null, 'ok'), stat(t('payable'), money(s.payable)), stat(t('overdue'), fmtNum(s.overdue.length), null, s.overdue.length ? 'bad' : '')),
    el('div.row', button(t('newParty'), () => partyForm(), '', 'plus')), actions(),
    s.parties.length > 5 ? el('div.filters', el('input', { type: 'search', placeholder: t('search'), value: S.q, oninput: (e) => { S.q = e.target.value; draw(); } })) : null, results,
    s.parties.length ? exportRow(t('accounts'), balanceRows()) : null];
}

function dealsTab() {
  const open = Object.assign({}, ...D.accountsSummary(DB).parties.map((a) => a.open));
  const deals = DB.all('deal').filter((d) => D.validDate(d.date)).sort((a, b) => b.date.localeCompare(a.date) || b.u - a.u);
  return [actions(), list(deals, (d) => dealRow(d, open[d.id] || 0), t('noDeals'))];
}

function paysTab() {
  const pays = DB.all('pay').filter((p) => D.validDate(p.date)).sort((a, b) => b.date.localeCompare(a.date) || b.u - a.u);
  return [actions(), list(pays, (p) => payRow(p), t('noPays'))];
}

function partyView([id]) {
  if (!App.can('deal', 'c')) return [el('p.empty', t('noPerm'))];
  const p = DB.get(id);
  if (!p || p.t !== 'party') return [el('p.empty', t('noData'))];
  const acc = D.partyAccount(DB, p.id);
  const remove = async () => {
    if (acc.rows.length) return toast(t('partyUsed'));
    if (await confirmBox(t('confirmDel'))) { await DB.remove([p.id]); App.go('accounts'); }
  };
  return [el('div.hero', el('div.grow', el('h2', p.name), el('p', [p.phone, p.note].filter(Boolean).join(' · ')), balanceBadge(acc)),
    el('div.col', button(t('edit'), () => partyForm(p), 'ghost small', 'edit'), button(t('del'), remove, 'ghost small danger'))),
    el('div.stats.money', stat(t('sale'), money(acc.sales)), stat(t('payIn'), money(acc.received)), stat(t('purchase'), money(acc.purchases)), stat(t('payOut'), money(acc.paid))),
    actions({ partyId: p.id }),
    section(t('deals'), null, list([...acc.deals].reverse(), (d) => dealRow(d, acc.open[d.id], false), t('noDeals'))),
    section(t('pays'), null, list([...acc.pays].reverse(), (x) => payRow(x, false), t('noPays'))),
    acc.rows.length ? section(t('statement'), null, table(statementRows(acc).map((r, i) => (i ? [fmtDate(r[0]), r[1], r[2], money(r[3]), money(r[4])] : r))), exportRow(`${t('statement')} ${p.name}`, statementRows(acc))) : null];
}

function view([tab]) {
  if (!App.can('deal', 'c')) return [el('p.empty', t('noPerm'))];
  if (!Plans.allows('accounts')) return [Plans.notice('accounts')];
  const defs = [['parties', t('parties')], ['deals', t('deals')], ['pays', t('pays')]];
  const active = defs.some((d) => d[0] === tab) ? tab : 'parties';
  return [tabs(defs, active, (k) => App.go('accounts/' + k)), active === 'deals' ? dealsTab() : active === 'pays' ? paysTab() : partiesTab()];
}

function sheets() {
  if (!App.can('deal', 'c') || !DB.all('party').length) return [];
  const deals = DB.all('deal').filter((d) => D.validDate(d.date)).sort((a, b) => a.date.localeCompare(b.date));
  const pays = DB.all('pay').filter((p) => D.validDate(p.date)).sort((a, b) => a.date.localeCompare(b.date));
  return [{ name: t('accounts'), rows: balanceRows() },
    { name: t('deals'), rows: [[t('date'), t('party'), t('type'), t('dealItem'), t('qty'), t('unit'), t('unitPriceShort'), t('total'), t('dueDay'), t('note')], ...deals.map((d) => [d.date, partyName(d.partyId), t(DEAL[d.dir] || 'sale'), d.item, d.qty || '', I18N.term(d.unit) || '', d.price || '', d.total, d.due || '', d.note || ''])] },
    { name: t('pays'), rows: [[t('date'), t('party'), t('type'), t('amount'), t('method'), t('note')], ...pays.map((p) => [p.date, partyName(p.partyId), t(PAY[p.dir] || 'payIn'), p.amount, p.method ? t(p.method) : '', p.note || ''])] }];
}

// ana sayfa: vadesi geçen satış ve alımlar
function homeCard() {
  if (!App.can('deal', 'c') || !Plans.allows('accounts')) return null;
  const late = D.accountsSummary(DB).overdue;
  return late.length ? section(`${t('overdue')}: ${t('accounts')} (${late.length})`, button(t('more'), () => App.go('accounts'), 'ghost small'),
    late.slice(0, 5).map((x) => item(x.party.name, `${x.deal.item} · ${fmtDate(x.deal.due)}`, badge(money(x.open), 'bad'), () => App.go('party/' + x.party.id)))) : null;
}

Hooks.routes.accounts = [view, 'accounts'];
Hooks.routes.party = [partyView, 'accounts'];
Hooks.homeCards.push(homeCard);
const usable = () => App.can('deal', 'c') && Plans.allows('accounts');
Hooks.quickExtra.push(() => (usable() ? [{ key: 'deal', label: t('newSale'), icon: 'accounts', run: () => dealForm(null, { dir: 'sale' }) }] : []));
Hooks.homeChoices.push(() => (App.can('deal', 'c') ? [{ key: 'accounts', label: t('accounts') }] : []));
Hooks.homeShortcuts.push(() => (App.stored('shortcuts', App.defaultShortcuts).includes('accounts') && usable() ? [{ key: 'accounts', label: t('accounts'), icon: 'accounts', run: () => App.go('accounts') }] : []));

window.Accounts = { view, partyForm, dealForm, payForm, sheets };
})();
