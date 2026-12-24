// Abonelik: paketler, sınırlar ve açılan özellikler plans.json dosyasından okunur.
// "enabled": false iken her şey ücretsiz ve sınırsızdır. Yedek alma ve tüm veriyi dışa aktarma hiçbir pakete bağlanmaz.
(function () {
const { el, section, button, toast, badge, fmtDate, fmtNum } = UI;
const FEATURES = { reports: 'fReports', import: 'fImport', genetics: 'fGenetics', custom: 'fCustom', rx: 'fRx', scan: 'fScan', weather: 'fWeather', staff: 'staff', young: 'young', jobs: 'jobs', qurban: 'qurban', accounts: 'accounts', sync: 'fSync', ai: 'fAi' };
const OFF = { enabled: false, defaultPlan: 'free', plans: [] };
let bundled = OFF, store = { owned: [], products: [] };

function clean(c) {
  if (!c || !Array.isArray(c.plans)) return OFF;
  const plans = c.plans.filter((p) => p && typeof p.id === 'string');
  return plans.some((p) => p.id === c.defaultPlan) ? { enabled: c.enabled === true, defaultPlan: c.defaultPlan, plans } : OFF;
}
// sunucuya bağlıyken sunucunun açık paket tanımı geçerlidir
const config = () => (Sync.cfg?.plans?.enabled ? clean(Sync.cfg.plans) : bundled);
// plans dizisindeki sıra paketlerin büyüklük sırasıdır: sahip olunan en büyük paket geçerlidir
function current() {
  const c = config();
  const held = new Set([c.defaultPlan]);
  const server = Sync.cfg?.plan;
  if (server && (!server.until || server.until > Date.now())) held.add(server.id);
  c.plans.forEach((p) => { if ((p.products || []).some((x) => store.owned.includes(x.playId))) held.add(p.id); });
  return [...c.plans].reverse().find((p) => held.has(p.id)) || null;
}
const allows = (feature) => { if (!config().enabled) return true; const f = current()?.features; return f === '*' || !!f?.includes(feature); };
// 0 = sınırsız
const limit = (name) => (config().enabled ? Number(current()?.limits?.[name]) || 0 : 0);
const roomFor = (n = 1) => { const max = limit('animals'); return !max || DB.all('animal').filter((a) => a.status === 'active').length + n <= max; };
// paket adı: dosyada bu dil için yazılan ad, yoksa hazır çeviri (nameKey), yoksa İngilizce ad
const name = (p) => (typeof p?.name === 'string' ? p.name : p?.name?.[I18N.lang] || (p?.nameKey ? t(p.nameKey) : p?.name?.en || p?.id || ''));
const notice = (feature) => el('section.card', el('p.warnbox', `${t(FEATURES[feature] || 'subscription')}: ${t('planNeeded')}`), button(t('seePlans'), () => App.go('plan'), '', 'subscription'));

// ---- Google Play ----
const save = () => { try { localStorage.setItem('purchases', JSON.stringify(store)); } catch (e) { console.warn(e); } };
const productIds = () => [...new Set(config().plans.flatMap((p) => (p.products || []).map((x) => x.playId)))];
let asked = false;
function refresh() {
  if (!config().enabled || !window.Android?.billingQuery) return;
  asked = true;
  window.Android.billingQuery(JSON.stringify(productIds()));
}
// Android köprüsü sonucu: {products, purchases, error, pending} (her ileti bunların bir kısmını taşır)
window.onBilling = (r) => {
  // çevrimdışı açılışta uyarı gösterilmez; yalnız abonelik ekranındayken
  if (r.error) { if (location.hash === '#/plan') toast(t('billingFail')); return; }
  const before = JSON.stringify(store);
  if (r.products) store.products = r.products;
  if (r.purchases) store.owned = [...new Set(r.purchases.filter((p) => p.state === 'purchased').flatMap((p) => p.products))];
  if (r.pending) toast(t('purchasePending'));
  save();
  // satın alma sunucudaki işletme hesabına bağlanır; sunucu Google'dan doğrular
  const owner = Sync.cfg?.token && Sync.cfg.role === 'owner';
  if (owner) for (const p of r.purchases || []) {
    if (p.state === 'purchased') Sync.api('/api/billing/play', { purchaseToken: p.token }).then(() => Sync.run()).catch((e) => console.warn(e.message));
  }
  if (JSON.stringify(store) !== before && !document.querySelector('.overlay')) App.render();
};

const periodKey = { P1W: 'perWeek', P1M: 'perMonth', P3M: 'perQuarter', P6M: 'perHalf', P1Y: 'perYear' };
const PERIODS = { monthly: 'perMonth', yearly: 'perYear' };
let period = 'yearly';
const owner = () => App.role() === 'owner';
const paid = (p) => !!p.products?.length || !!p.price;
// Play'in bildirdiği teklif; yoksa (web, bağlantı yok) dosyadaki liste fiyatı
const offer = (p, per) => {
  const x = (p.products || []).find((o) => o.basePlan === per);
  return x ? [x, store.products.find((s) => s.id === x.playId && s.basePlan === x.basePlan)] : [null, null];
};
function cash(n, currency) {
  const o = { style: 'currency', currency, minimumFractionDigits: Math.round(n * 100) % 100 ? 2 : 0, maximumFractionDigits: 2 };
  // para simgesi (₺) her dilde aynı görünsün; eski WebView bunu desteklemezse varsayılan biçim kullanılır
  try { return new Intl.NumberFormat(I18N.locale, { ...o, currencyDisplay: 'narrowSymbol' }).format(n); } catch (e) { return new Intl.NumberFormat(I18N.locale, o).format(n); }
}
function price(p, per) {
  const s = offer(p, per)[1];
  if (s) return { text: s.price, amount: s.micros / 1e6, currency: s.currency, store: true };
  const n = Number(p.price?.[per]);
  return n > 0 && p.price.currency ? { text: cash(n, p.price.currency), amount: n, currency: p.price.currency, store: false } : null;
}
// yıllık indirim yüzdesi: yalnız aynı kaynaktan gelen iki fiyat karşılaştırılır
function saving(p) {
  const m = price(p, 'monthly'), y = price(p, 'yearly');
  if (!m || !y || !(m.amount > 0) || !(y.amount > 0) || m.store !== y.store || m.currency !== y.currency) return 0;
  return Math.max(0, Math.round((1 - y.amount / (m.amount * 12)) * 100));
}
const percent = (n) => new Intl.NumberFormat(I18N.locale, { style: 'percent' }).format(n / 100);

// ---- kullanım ----
const used = () => ({ animals: DB.all('animal').filter((a) => a.status === 'active').length, users: Math.max(App.userCount(), Sync.cfg?.limits?.users || 0, 1) });
// sınırın %90'ı ve üstü uyarılır
const nearLimit = () => { const max = limit('animals'); return !!max && used().animals >= Math.ceil(max * 0.9); };
// hayvan sayısına yer bırakan en küçük paket (listede mevcut paketten sonrakiler)
function suggestion() {
  const list = config().plans, from = list.indexOf(current()), n = used().animals;
  return list.slice(from + 1).find((p) => !Number(p.limits?.animals) || Number(p.limits.animals) > n) || null;
}
function warning() {
  const max = limit('animals');
  if (!nearLimit()) return null;
  const next = suggestion();
  return [el('p.warnbox', t(used().animals >= max ? 'planFull' : 'planNear')), next ? el('p', `${t('planSuggest')}: `, el('b', name(next))) : null];
}
function meter(label, n, max) {
  return el('div.usage', el('div.kv', el('span', label), el('b', el('bdi', `${fmtNum(n)} / ${max ? fmtNum(max) : t('unlimited')}`))),
    max ? el('div.meter' + (n >= max ? '.full' : n >= max * 0.9 ? '.near' : ''), { role: 'progressbar', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': max, 'aria-valuenow': Math.min(n, max) }, el('i', { style: `width:${Math.min(100, Math.round((n / max) * 100))}%` })) : null);
}
function mineCard() {
  const mine = current(), until = Sync.cfg?.plan?.until, u = used();
  return el('section.card', { id: 'my-plan' }, el('div.card-head', el('h2', t('myPlan')), badge(name(mine), 'ok')),
    until && Sync.cfg.plan.id === mine.id ? el('p.hint', `${t('validUntil')}: ${fmtDate(new Date(until).toISOString().slice(0, 10))}`) : null,
    meter(t('maxAnimals'), u.animals, limit('animals')), meter(t('maxUsers'), u.users, limit('users')), warning());
}

function planCard(p, active) {
  const limits = p.limits || {}, cap = (n) => (Number(n) ? fmtNum(Number(n)) : t('unlimited'));
  const has = (f) => p.features === '*' || !!p.features?.includes(f);
  const mine = p.id === active?.id, free = !paid(p), cost = free ? null : price(p, period), save = period === 'yearly' ? saving(p) : 0;
  const [x, s] = offer(p, period), canBuy = !free && owner() && !!window.Android?.billingBuy;
  return el('section.card.plan' + (mine ? '.on' : ''), { 'data-plan': p.id },
    el('div.card-head', el('h2', name(p)), mine ? badge(t('yourPlan'), 'ok') : null),
    el('p.price', free ? el('b', t('priceFree')) : cost ? [el('b', el('bdi', cost.text)), ` ${t(PERIODS[period])}`] : null),
    save ? el('p.saving', badge(`${t('planSave')}: ${percent(save)}`, 'ok'), ` ${t('planMonthEq')}: `, el('bdi', cash(cost.amount / 12, cost.currency))) : null,
    el('div.kv', el('span', t('maxAnimals')), el('b', cap(limits.animals))), el('div.kv', el('span', t('maxUsers')), el('b', cap(limits.users))),
    has('ai') ? el('div.kv', el('span', t('aiPerDay')), el('b', cap(limits.aiDaily))) : null,
    el('ul.features', Object.keys(FEATURES).sort((a, b) => has(b) - has(a)).map((f) => el('li' + (has(f) ? '.yes' : '.no'), el('span', { 'aria-hidden': 'true' }, has(f) ? '✓' : '—'), ' ', has(f) ? t(FEATURES[f]) : el('s', t(FEATURES[f]))))),
    canBuy && s ? button(mine ? `${t('switchPeriod')}: ${s.price} ${t(periodKey[s.period] || PERIODS[period])}` : `${t('subscribe')} — ${s.price} ${t(periodKey[s.period] || PERIODS[period])}`, () => window.Android.billingBuy(x.playId, x.basePlan), mine ? 'ghost' : '') : null,
    canBuy && !s && !mine ? el('p.hint', t('buyNotReady')) : null);
}
function view() {
  const c = config(), lim = Sync.cfg?.limits, cap = (n, max) => `${n} / ${max || t('unlimited')}`;
  const server = lim ? section(t('serverLimits'), null, el('div.kv', el('span', t('maxAnimals')), el('b', cap(lim.animals, lim.maxAnimals))), el('div.kv', el('span', t('maxUsers')), el('b', cap(lim.users, lim.maxUsers)))) : null;
  if (!c.enabled) return [el('section.card', el('p', t('planText')), el('div.kv', el('span', t('maxAnimals')), el('b', t('unlimited'))), el('div.kv', el('span', t('maxUsers')), el('b', t('unlimited')))), server, el('p.hint', t('privacyNote'))];
  const mine = current();
  if (!asked) refresh();
  const best = Math.max(0, ...c.plans.map(saving));
  const choose = (per) => el('button.chip' + (period === per ? '.on' : ''), { type: 'button', 'data-period': per, 'aria-pressed': String(period === per), onclick: () => { period = per; App.render(); } },
    t(per === 'yearly' ? 'planYearly' : 'planMonthly'), per === 'yearly' && best ? ` (${t('planSave')}: ${percent(best)})` : '');
  return [mineCard(), el('h2.plans-title', t('allPlans')),
    c.plans.some((p) => p.products?.some((x) => x.basePlan === 'monthly')) ? el('div.chips.periods', choose('monthly'), choose('yearly')) : null,
    c.plans.map((p) => planCard(p, mine)),
    el('p.hint', t('planAll')), el('p.hint', t('plansText')), el('p.hint', t('priceNote')),
    !owner() ? el('p.hint', t('planOwnerOnly')) : window.Android?.billingQuery ? el('div.row', button(t('restorePurchases'), refresh, 'ghost', 'sync'), el('a.btn.ghost', { href: 'https://play.google.com/store/account/subscriptions' }, t('manageSub'))) : el('p.hint', t('buyInApp')),
    server, el('p.hint', t('dataAlwaysYours'))];
}
// ana sayfada: sahip sınıra yaklaşınca
Hooks.homeCards.push(() => (config().enabled && owner() && nearLimit() ? el('section.card', { id: 'plan-card' }, el('div.card-head', el('h2', t('myPlan')), badge(name(current()), 'warn')), meter(t('maxAnimals'), used().animals, limit('animals')), warning(), button(t('seePlans'), () => App.go('plan'), 'ghost', 'subscription')) : null));

async function init() {
  try { store = { ...store, ...JSON.parse(localStorage.getItem('purchases')) }; } catch (e) { /* bozuk kayıt */ }
  try { bundled = clean(await (await fetch('plans.json')).json()); } catch (e) { console.warn('plans.json', e.message); }
  refresh();
}

Hooks.routes.plan = [view, 'myPlans'];

window.Plans = { init, refresh, config, current, allows, limit, roomFor, notice, view, FEATURES, set(c) { bundled = clean(c); } };
})();
