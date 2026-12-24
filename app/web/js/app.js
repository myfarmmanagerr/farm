// Uygulama kabuğu: açılış, kilit, yönlendirme, ana sayfa, ayarlar.
(function () {
const { el, icon, fmtDate, fmtNum, money, formSheet, list, item, badge, stat, section, button, toast, confirmBox, sheet, bars } = UI;
const CURRENCIES = ['TRY', 'USD', 'EUR', 'GBP', 'AZN', 'KZT', 'UZS', 'RUB', 'SAR', 'AED', 'IQD', 'SYP', 'EGP', 'MAD', 'DZD',
  'CNY', 'HKD', 'TWD', 'INR', 'PKR', 'BDT', 'IDR', 'JPY', 'KRW', 'VND', 'PHP', 'IRR', 'KES', 'TZS', 'UGX', 'NGN', 'ZAR', 'BRL', 'MXN', 'ARS', 'COP', 'CHF', 'CAD', 'AUD'];
const ROOT = ['home', 'animals', 'calendar', 'menu'];
let users = [], me = null, locked = false, syncTimer, remindTimer, hiddenAt = 0;
const view = () => document.getElementById('view');

const App = {
  VERSION: '2.2.0',
  menuEntries: () => menuEntries(), actions: () => allowedActions(), stored: (k, f) => stored(k, f),
  settings() {
    const s = DB.get('settings') || {};
    const durations = {};
    for (const k of Object.keys(D.DEFAULTS.durations)) durations[k] = { ...D.DEFAULTS.durations[k], ...s.durations?.[k] };
    const out = { farmName: '', currency: 'TRY', species: ['cattle', 'sheep', 'goat'], colors: D.DEFAULTS.colors.map((k) => t(k)),
      catIn: ['catMilkSale', 'catAnimalSale', 'catSupport', 'catOther'].map((k) => t(k)), catOut: ['catFeed', 'catVet', 'catMed', 'catLabor', 'catOther'].map((k) => t(k)),
      ...s, durations, stay: { ...D.DEFAULTS.stay, ...s.stay } };
    // kurulum dilinde kaydedilmiş hazır değerler geçerli dilde gösterilir
    for (const k of ['colors', 'catIn', 'catOut']) out[k] = out[k].map((v) => I18N.term(v));
    return out;
  },
  saveSettings(patch) { const s = DB.get('settings') || DB.rawGet('settings') || {}; return DB.save({ ...s, ...patch, id: 'settings', t: 'settings', del: 0 }); },
  userName: () => me?.name || Sync.cfg?.username || '',
  userCount: () => users.length,
  // paylaşılan cihazda sahip olmayan kullanıcı sunucu hesabını yönetemez
  restricted: () => !!me && me.role !== 'owner',
  // eşitleme hesabı ile cihaz kullanıcısından kısıtlı olan geçerlidir
  role() { const local = me?.role, remote = Sync.cfg?.role; return local && local !== 'owner' ? local : remote || local || 'owner'; },
  can(type, op) { return D.can(App.role(), type, op); },
  go(path) { UI.closeAll(); if (location.hash === '#/' + path) App.render(); else location.hash = '#/' + path; },
  render() {
    if (locked) return;
    if (!localStorage.getItem('onboarded')) return onboarding();
    const [name, ...params] = location.hash.replace(/^#\//, '').split('/');
    const route = ROUTES[name] || ROUTES.home;
    const key = ROUTES[name] ? name : 'home';
    document.title = t('appName');
    document.getElementById('title').textContent = typeof route[1] === 'function' ? route[1](params) : t(route[1]);
    document.getElementById('back').hidden = ROOT.includes(key);
    const keep = view().dataset.hash === location.hash ? window.scrollY : 0;
    try { view().replaceChildren(...[route[0](params)].flat(Infinity).filter(Boolean)); }
    catch (e) { console.error(e); view().replaceChildren(el('p.error', e.message)); }
    view().dataset.hash = location.hash; window.scrollTo(0, keep);
    nav(key); status();
  }
};

// ---- kabuk ----
function nav(active) {
  const b = (key, label, ic) => el('button' + (active === key ? '.on' : ''), { onclick: () => App.go(key), 'data-nav': key }, icon(ic), el('span', t(label)));
  document.getElementById('nav').replaceChildren(b('home', 'home', 'home'), b('animals', 'animals', 'animals'),
    el('button.fab', { onclick: quick, 'aria-label': t('quick'), id: 'fab' }, icon('plus')), b('calendar', 'calendar', 'calendar'), b('menu', 'menu', 'menu'));
}
function status() {
  const s = document.getElementById('status');
  const n = Sync.cfg ? Sync.pending() : 0;
  s.textContent = !navigator.onLine ? t('offline') + (n ? ` · ${n}` : '') : Sync.cfg ? (Sync.error ? '⚠' : n ? `↑ ${n}` : '✓') : '';
  s.className = !navigator.onLine || Sync.error ? 'warn' : '';
  s.title = Sync.error || '';
}
// Hızlı kayıt eylemleri; ana sayfa kısayolları da bunlardan seçilir.
const ACTIONS = {
  newAnimal: ['animal', 'c', 'animals', () => Animals.animalForm()], weigh: ['weight', 'c', 'weight', () => Animals.weighForm()], newHealth: ['health', 'c', 'health', () => Ops.healthForm()],
  newMilk: ['milk', 'c', 'milk', () => Ops.milkForm()], bulkMilk: ['milk', 'c', 'herd', () => Ops.bulkMilk()], newFeed: ['feed', 'c', 'feed', () => Ops.feedForm()],
  newMating: ['mating', 'c', 'genetics', () => Ops.matingForm()], newBirth: ['birth', 'c', 'repro', () => Ops.birthForm()], moveAnimals: ['move', 'c', 'move', () => Ops.moveForm()],
  bulkWeigh: ['weight', 'c', 'weight', () => Animals.bulkWeigh()], newTask: ['task', 'c', 'calendar', () => More.taskForm()], newTxn: ['txn', 'c', 'finance', () => More.txnForm()]
};
const DEFAULT_SHORTCUTS = ['newAnimal', 'newHealth', 'newMilk', 'weigh'];
const allowedActions = () => Object.entries(ACTIONS).filter(([, [ty, op]]) => !ty || App.can(ty, op));
const bubble = (ic, tone) => el('span.bubble' + (tone ? '.t-' + tone : ''), icon(ic));
const TONES = { health: 'red', newHealth: 'red', rx: 'red', milk: 'blue', newMilk: 'blue', bulkMilk: 'blue', weather: 'blue', feed: 'amber', newFeed: 'amber', repro: 'pink', newBirth: 'pink', newMating: 'purple', genetics: 'purple', finance: 'teal', newTxn: 'teal', calendar: 'teal', newTask: 'teal' };
const tile = (key, label, ic, onclick, attrs) => el('button.tile.center', { onclick, ...attrs }, bubble(ic, TONES[key]), el('span', label));

function quick() {
  const extra = Hooks.quickExtra.flatMap((fn) => fn());
  const close = sheet(t('quick'), el('div.grid3', allowedActions().map(([key, [, , ic, fn]]) => tile(key, t(key), ic, () => { close(); fn(); }, { 'data-quick': key })),
    extra.map((x) => tile(x.key, x.label, x.icon, () => { close(); x.run(); }, { 'data-quick': x.key }))));
}

// ---- ana sayfa ve menü ----
const stored = (key, fallback) => { try { const v = JSON.parse(localStorage.getItem(key)); return Array.isArray(v) ? v : fallback; } catch (e) { return fallback; } };
function home() {
  const act = DB.all('animal').filter((a) => a.status === 'active');
  const st = App.settings(), today = D.today();
  const tasks = D.buildTasks(DB, st.durations, { accounts: App.can('deal', 'c') }).filter((k) => D.diffDays(today, k.date) <= 7);
  const births = Ops.upcomingBirths(30);
  const alerts = [];
  const { list: pads } = D.paddockStatus(DB, st.stay);
  pads.filter((x) => x.over).forEach((x) => alerts.push(item(`${t('overcrowded')}: ${x.p.name}`, `${x.inside.length}/${x.cap}`, badge('!', 'bad'), () => App.go('paddock/' + x.p.id))));
  pads.filter((x) => x.late.length).forEach((x) => alerts.push(item(`${x.p.name}: ${x.late.length} ${t('overstay')}`, `> ${x.limit} ${t('days')}`, badge('!', 'warn'), () => App.go('paddock/' + x.p.id))));
  DB.all('stock').filter((s) => D.stockOnHand(DB, s) <= (s.minQty || 0)).forEach((s) => alerts.push(item(`${t('lowStock')}: ${s.name}`, `${fmtNum(D.stockOnHand(DB, s), 2)} ${I18N.term(s.unit) || ''}`, badge('!', 'warn'), () => App.go('feed/stock'))));
  const wd = [...D.withdrawals(DB)].filter(([id]) => DB.get(id)?.status === 'active');
  if (wd.length) alerts.push(item(`${t('withdrawal')}: ${wd.length}`, wd.slice(0, 5).map(([id]) => DB.get(id).tag).join(', '), badge('!', 'bad'), () => App.go('health/upcoming')));
  const lb = localStorage.getItem('lastBackup');
  if (!Sync.cfg && App.role() === 'owner' && act.length && (!lb || D.diffDays(lb, today) > 14)) alerts.push(item(t('backupDue'), `${t('lastBackup')}: ${lb ? fmtDate(lb) : '—'}`, null, () => App.go('backup')));
  const days = Array.from({ length: 7 }, (_, i) => D.addDays(today, i - 6));
  const milk = DB.all('milk');
  const month = More.totals(DB.all('txn').filter((x) => x.date.startsWith(today.slice(0, 7))));
  const shortcuts = stored('shortcuts', DEFAULT_SHORTCUTS), usable = allowedActions();
  const quickRow = [...shortcuts.map((k) => usable.find((x) => x[0] === k)).filter(Boolean).map(([key, [, , ic, fn]]) => tile(key, t(key), ic, fn, { 'data-shortcut': key })),
    ...Hooks.homeShortcuts.flatMap((fn) => fn()).map((x) => tile(x.key, x.label, x.icon, x.run, { 'data-shortcut': x.key }))];
  return [el('div.banner', el('div.grow', el('h2', st.farmName || t('appName')), el('p', `${fmtDate(today)}${me ? ' · ' + me.name : ''}`)), el('img', { src: 'icons/icon-192.png', alt: '', width: 52, height: 52 })),
    el('button.searchfake', { onclick: () => { App.go('animals'); setTimeout(() => document.getElementById('search')?.focus(), 80); } }, icon('search'), t('searchAnimal')),
    quickRow.length ? el('div.shortcuts', quickRow) : null,
    el('div.stats', stat(t('activeCount'), act.length, () => App.go('animals')), ...st.species.map((s) => stat(t(s), act.filter((a) => a.species === s).length)), App.can('txn', 'c') ? stat(`${t('thisMonth')} · ${t('net')}`, money(month.net), () => App.go('finance'), month.net < 0 ? 'bad wide' : 'ok wide') : null),
    Hooks.homeCards.map((fn) => fn()),
    section(t('tasks'), button(t('calendar'), () => App.go('calendar'), 'ghost small'), list(tasks.slice(0, 15), More.taskRow, t('noTasks'))),
    alerts.length ? section(t('alerts'), null, alerts) : null,
    section(`${t('due30')} (${births.length})`, null, list(births.slice(0, 20), Ops.matingRow)),
    milk.length ? section(`${t('milk')} (L)`, null, bars(days.map((d) => [fmtDate(d).slice(0, 5), D.sum(milk.filter((m) => m.date === d), (m) => m.liters)]))) : null];
}
// [yol, etiket anahtarı, simge, görünme koşulu, gizlenebilir mi]
const MENU = [
  ['gHerd', [['animals'], ['herds', 'herds', 'herd'], ['paddocks', 'paddocks', 'paddock'], ['young'], ['staff'], ['jobs'], ['scan']]],
  ['gRecords', [['health'], ['rx', 'rxList', 'rx'], ['repro'], ['milk'], ['feed']]],
  ['gAnalysis', [['assistant'], ['genetics'], ['finance', 'finance', null, () => App.can('txn', 'c')], ['accounts', 'accounts', null, () => App.can('deal', 'c')], ['calendar'], ['reports'], ['weather']]],
  ['gMine', []],
  ['gData', [['io'], ['sync'], ['backup', 'backup', null, () => App.role() === 'owner']]],
  ['gApp', [['help'], ['breeds', 'breeds', 'breed'], ['custom', 'customize', 'customize'], ['users', 'users', null, () => App.role() === 'owner'], ['plan', 'myPlans'], ['settings']]]
];
const FIXED = ['help', 'animals', 'io', 'sync', 'backup', 'custom', 'users', 'plan', 'settings']; // bunlar gizlenemez
function menuEntries() {
  return MENU.map(([group, items]) => [group, [
    ...items.filter(([path, , , cond]) => ROUTES[path] && (!cond || cond())).map(([path, label, ic]) => ({ path, label: t(label || path), icon: ic || path, fixed: FIXED.includes(path) })),
    ...Hooks.menuExtra.flatMap((fn) => fn(group))]]);
}
function menu() {
  const hidden = stored('menuHidden', []);
  return [menuEntries().map(([group, items]) => {
    const shown = items.filter((x) => x.fixed || x.path.includes('/') || !hidden.includes(x.path));
    return shown.length ? el('section.group', el('h2', t(group)), el('div.grid3', shown.map((x) => tile(x.tone || x.path, x.label, x.icon, () => App.go(x.path), { 'data-menu': x.path })))) : null;
  }), users.length ? button(t('lock'), lock, 'ghost', 'lock') : null];
}

// ---- ayarlar ----
const langSelect = (onchange) => { const s = el('select', { id: 'lang', onchange: () => { I18N.set(s.value); localStorage.setItem('lang', s.value); onchange(); } }, Object.entries(I18N.LANGS).filter(([k]) => I18N.dict[k]).map(([k, v]) => el('option', { value: k, lang: k }, v[0]))); s.value = I18N.lang; return s; };
const curSelect = (value) => { const s = el('select', { id: 'currency' }, CURRENCIES.map((c) => { let n = c; try { n = `${c} — ${new Intl.DisplayNames([I18N.locale], { type: 'currency' }).of(c)}`; } catch (e) { /* eski WebView */ } return el('option', { value: c }, n); })); s.value = value; return s; };
const lines = (s) => s.split('\n').map((x) => x.trim()).filter(Boolean);

function appearance() {
  const v = Theme.get();
  const group = (label, key, options) => el('div.field', el('span', t(label)), el('div.row', options.map(([value, text, swatch]) =>
    el('button.chip' + (v[key] === value ? '.on' : ''), { type: 'button', 'aria-pressed': String(v[key] === value), ['data-pick-' + key]: value, onclick: () => { Theme.set({ [key]: value }); App.render(); } },
      swatch ? el('i.swatch.sw-' + value) : null, el('span', t(text))))));
  return section(t('appearance'), null,
    group('themeMode', 'mode', [['system', 'themeSystem'], ['light', 'themeLight'], ['dark', 'themeDark']]),
    group('accent', 'accent', [['green', 'cGreen', 1], ['wheat', 'cWheat', 1], ['sunrise', 'cSunrise', 1], ['olive', 'cOlive', 1], ['stream', 'cStream', 1], ['lantern', 'cLantern', 1], ['blue', 'cBlue', 1], ['brown', 'cBrown', 1], ['purple', 'cPurple', 1], ['red', 'cRed', 1]]),
    group('textSize', 'size', [['normal', 'sizeNormal'], ['large', 'sizeLarge'], ['xlarge', 'sizeXL']]));
}

// Çıkış: hesap oturumu (varsa) ve uygulama. Android'de uygulama kapanır, Windows'ta program kapanır,
// tarayıcıda PIN varsa kilitlenir, yoksa sekme kapatılır.
async function quitApp() {
  if (!await confirmBox(t('exitAsk'))) return;
  if (window.Android?.exitApp) return window.Android.exitApp();
  if (location.hostname === '127.0.0.1' && location.port === '47615') {
    await fetch('/__mfm/quit', { method: 'POST', headers: { 'X-MFM-Quit': '1' } }).catch(() => {});
    document.body.replaceChildren(el('p.empty', t('exitDone')));
    return window.close();
  }
  if (users.length) return lock();
  window.close();
  toast(t('exitDone'));
}
function exitCard() {
  const c = Sync.cfg;
  return section(t('exitTitle'), null, el('div.col',
    c?.token && !App.restricted() ? button(`${t('logout')} (${c.username})`, async () => { if (await confirmBox(t('logoutAsk'))) { await Sync.signOut(); App.render(); } }, 'ghost', 'sync') : null,
    users.length ? button(t('lock'), lock, 'ghost', 'lock') : null,
    button(t('exitApp'), quitApp, 'ghost danger', 'close')));
}

function settingsView() {
  const st = App.settings(), owner = App.role() === 'owner';
  const out = [section(t('language'), null, langSelect(App.render)), appearance(),
    el('div.col', button(t('customize'), () => App.go('custom'), 'ghost', 'customize'), button(t('breeds'), () => App.go('breeds'), 'ghost', 'breed')),
    Hooks.settingsCards.map((fn) => fn()), exitCard()];
  if (!owner) return out;
  const DUR = [['gestation', 'gestation'], ['pregCheck', 'pregCheckD'], ['dryOff', 'dryOffD'], ['wean', 'weanD'], ['cycle', 'cycleD'], ['adultM', 'adultM']];
  const general = () => formSheet({ title: t('farmSettings'), values: { ...st, colors: st.colors.join('\n'), catIn: st.catIn.join('\n'), catOut: st.catOut.join('\n') },
    fields: [{ k: 'farmName', label: t('farmName') }, { k: 'currency', label: t('currency'), type: 'select', req: true, options: CURRENCIES.map((c) => [c, c]) },
      ...['cattle', 'sheep', 'goat'].map((s) => ({ k: 'sp_' + s, label: `${t('farmType')}: ${t(s)}`, type: 'check', def: st.species.includes(s) })),
      ...['colors:colorsList', 'catIn:catIn', 'catOut:catOut'].map((x) => ({ k: x.split(':')[0], label: t(x.split(':')[1]), type: 'textarea', rows: 5 }))],
    async onSave({ sp_cattle, sp_sheep, sp_goat, ...d }) {
      const species = [sp_cattle && 'cattle', sp_sheep && 'sheep', sp_goat && 'goat'].filter(Boolean);
      if (!species.length) throw new Error(t('pickSpecies'));
      await App.saveSettings({ farmName: d.farmName, currency: d.currency, species, colors: lines(d.colors), catIn: lines(d.catIn), catOut: lines(d.catOut) });
    } });
  const durations = () => formSheet({ title: t('durations'),
    values: Object.fromEntries([...st.species.flatMap((s) => DUR.map(([k]) => [`${s}_${k}`, st.durations[s][k]])), ...Object.entries(st.stay).map(([k, v]) => ['stay_' + k, v])]),
    fields: [...st.species.flatMap((s) => [{ type: 'title', label: t(s) }, ...DUR.map(([k, label]) => ({ k: `${s}_${k}`, label: t(label), type: 'number', req: true }))]), { type: 'title', label: t('limitsDays') }, ...Object.keys(st.stay).map((k) => ({ k: 'stay_' + k, label: t(k), type: 'number', req: true }))],
    async onSave(d) {
      const dur = { ...st.durations }; st.species.forEach((s) => { dur[s] = Object.fromEntries(DUR.map(([k]) => [k, Math.round(d[`${s}_${k}`]) || D.DEFAULTS.durations[s][k]])); });
      await App.saveSettings({ durations: dur, stay: Object.fromEntries(Object.keys(st.stay).map((k) => [k, d['stay_' + k]])) });
    } });
  out.push(section(t('farmSettings'), null, el('div.col', button(t('farmSettings'), general, 'ghost', 'settings'), button(t('durations'), durations, 'ghost', 'calendar'))),
    section(t('reminders'), null, window.Android ? button(localStorage.getItem('reminders') ? t('done') + ' ✓' : t('remindersOn'), () => { window.Android.requestNotifications(); localStorage.setItem('reminders', '1'); reminders(); App.render(); }, '', 'bell') : el('p.hint', t('remindersWeb'))),
    section(t('eraseAll'), null, button(t('eraseAll'), async () => { if (await confirmBox(t('eraseConfirm'))) { await Sync.signOut(); await DB.wipe(); window.Android?.scheduleReminders('[]'); localStorage.clear(); location.hash = ''; location.reload(); } }, 'ghost danger', 'trash')));
  return out;
}

// ---- eşitleme ve ekip ----
function syncView() {
  const c = Sync.cfg;
  if (!c?.token) {
    const form = (register) => {
      const f = formSheet({ title: t(register ? 'register' : 'login'), values: { url: c?.url || (location.protocol === 'https:' && !window.Android ? location.origin : (window.MFM_SERVER || 'https://')), username: c?.username, farmName: App.settings().farmName }, submit: t(register ? 'register' : 'login'),
        fields: [window.Android && window.MFM_SERVER ? null : { k: 'url', label: t('serverUrl'), req: true }, register ? { k: 'farmName', label: t('farmName'), req: true } : null, { k: 'username', label: t('username'), req: true }, { k: 'password', label: t('password'), type: 'password', req: true },
          register ? null : { k: 'code', label: t('twoFaCode') }],
        onSave: (d) => askCode(f, d.code, () => Sync.signIn(d.url || c?.url || window.MFM_SERVER, d.farmName, d.username, d.password, register, d.code)) });
      hideCode(f);
    };
    return [el('p', t('syncHelp')), Sync.error ? el('p.error', Sync.error) : null, el('div.row', button(t('login'), () => form(false), '', 'users'), button(t('register'), () => form(true), 'ghost', 'plus')),
      el('button.btn.ghost', { id: 'qr-login', onclick: () => QrLogin.show(() => App.render()) }, icon('scan'), t('qrLogin')),
      el('button.btn.ghost', { id: 'g-login', onclick: () => Google.signIn(() => App.render()) }, icon('users'), t('gSignIn'))];
  }
  const team = el('div'), owner = c.role === 'owner' && App.role() === 'owner';
  const restricted = App.restricted(); // paylaşılan cihazda kısıtlı kullanıcı oturumu kapatamaz
  const loadTeam = async () => {
    try {
      const { users: l } = await Sync.api('/api/users', null, 'GET');
      team.replaceChildren(...l.map((u) => item(u.username, t(u.role === 'vet' ? 'vetRole' : u.role), u.disabled ? badge(t('disabled'), 'bad') : null, u.id === c.userId ? null : () => {
        const patch = async (body) => { await Sync.api('/api/users/' + u.id, body, 'PATCH'); loadTeam(); };
        const close = sheet(u.username, el('div.actions', button(t(u.disabled ? 'enable' : 'disable'), () => { close(); patch({ disabled: !u.disabled }).catch((e) => toast(e.message)); }),
          u.twofa ? button(t('twoFaReset'), async () => { close(); if (await confirmBox(`${u.username} — ${t('twoFaReset')}?`)) patch({ reset2fa: true }).catch((e) => toast(e.message)); }, 'ghost', 'shield') : null,
          button(t('resetPw'), () => { close(); formSheet({ title: t('resetPw'), fields: [{ k: 'password', label: t('password'), type: 'password', req: true }], onSave: patch }); }, 'ghost')));
      })));
    } catch (e) { team.replaceChildren(el('p.error', e.message)); }
  };
  if (owner && navigator.onLine) loadTeam();
  return [el('section.card', el('div.kv', el('span', t('username')), el('b', `${c.username} · ${t(c.role === 'vet' ? 'vetRole' : c.role)}`)), window.Android && window.MFM_SERVER && String(c.url || '').replace(/\/+$/, '').toLowerCase() === String(window.MFM_SERVER).replace(/\/+$/, '').toLowerCase() ? null : el('div.kv', el('span', t('serverUrl')), el('b', c.url)), el('div.kv', el('span', t('pending')), el('b', Sync.pending())), el('div.kv', el('span', t('lastSync')), el('b', c.last ? new Date(c.last).toLocaleString(I18N.locale) : '—')), Sync.error ? el('p.error', Sync.error) : null),
    el('div.row', button(t('syncNow'), async () => { if (!navigator.onLine) return toast(t('offline')); const r = await Sync.run(); toast(r?.error ? `${t('syncFail')}: ${r.error}` : Sync.error || t('syncOk')); App.render(); }, '', 'sync'),
      restricted ? null : button(t('logout'), async () => { await Sync.signOut(); App.render(); }, 'ghost')),
    restricted ? null : el('button.btn', { id: 'qr-link', onclick: () => QrLogin.link() }, icon('scan'), t('qrLink')),
    restricted ? null : googleCard(),
    restricted ? null : button(t('changePw'), changePassword, 'ghost', 'shield'),
    restricted ? null : twoFactor(),
    owner ? section(t('team'), button(t('newUser'), () => formSheet({ title: t('newUser'), values: { role: 'worker' }, fields: [{ k: 'username', label: t('username'), req: true }, { k: 'password', label: t('password'), type: 'password', req: true }, { k: 'role', label: t('role'), type: 'select', req: true, options: [['worker', t('worker')], ['vet', t('vetRole')]] }], async onSave(d) { await Sync.api('/api/users', d); } }), 'small'), el('p.hint', t('rolesHelp')), team) : null,
    restricted ? null : section(t('deleteAccount'), null, el('p.hint', t('deleteAccountHelp')), button(t('deleteAccount'), () => {
      const f = formSheet({ title: t('deleteAccount'), submit: t('del'), fields: [pwField(), { k: 'code', label: t('twoFaCode') }],
        onSave: (d) => askCode(f, d.code, async () => { await Google.guard(() => Sync.api('/api/account/delete', d)); await Sync.store(null); await DB.metaSet('farm', null); }) });
      hideCode(f);
    }, 'ghost danger', 'trash'))];
}

// Google ile açılmış hesapta parola yoktur: hassas işlemlerde parola yerine Google onayı istenir
const pwField = () => (Sync.cfg?.nopass ? null : { k: 'password', label: t('password'), type: 'password', req: true });
function googleCard() {
  const box = el('div.col', el('p.hint', navigator.onLine ? t('loading') : t('offline')));
  const show = async () => {
    try {
      const s = await Sync.api('/api/google/status', null, 'GET');
      if (!!Sync.cfg.nopass !== s.nopass) await Sync.store({ ...Sync.cfg, nopass: s.nopass });
      box.replaceChildren(...(!s.enabled ? [el('p.hint', t('gOff'))]
        : s.linked ? [el('div.row', badge(t('gOn'), 'ok'), el('small', { dir: 'ltr' }, s.linked)), s.nopass ? el('p.hint', t('gNoPass')) : button(t('gUnlink'), () => Google.unlink(), 'ghost danger')]
          : [button(t('gLink'), () => Google.link(), '', 'users')]));
    } catch (e) { box.replaceChildren(el('p.error', e.message)); }
  };
  if (navigator.onLine) show();
  return section(t('gTitle'), null, el('p.hint', t('gHelp')), box);
}

// ---- iki adımlı doğrulama ----
// kod alanı yalnız sunucu isterse görünür
const hideCode = (f) => { const x = f.inputs.code; if (x) { x.node.hidden = true; x.input.setAttribute('autocomplete', 'one-time-code'); } };
async function askCode(f, code, action) {
  try { return await action(); } catch (e) {
    if (!e.data?.needCode) throw e;
    f.inputs.code.node.hidden = false; f.inputs.code.input.focus();
    throw new Error(t(code ? 'codeWrong' : 'codeNeeded'));
  }
}
function changePassword() {
  const f = formSheet({ title: t('changePw'), submit: t('changePw'), quiet: true, fields: [pwField(), { k: 'newPassword', label: t('newPw'), type: 'password', req: true }, { k: 'code', label: t('twoFaCode') }],
    onSave: (d) => askCode(f, d.code, async () => { await Google.guard(() => Sync.api('/api/password', d)); await Sync.store({ ...Sync.cfg, nopass: false }); toast(t('pwChanged')); }) });
  hideCode(f);
}
function recoveryCodes(codes) {
  const text = codes.join('\n');
  sheet(t('recoveryCodes'), [el('p.warnbox', t('recoveryHelp')), el('pre.codes', { id: 'recovery' }, text), button(t('saveFile'), () => Files.save('my-farm-manager-recovery.txt', text), 'ghost', 'backup')]);
}
function enableTwoFactor() {
  formSheet({ title: t('twoFaEnable'), submit: t('next'), quiet: true, fields: [pwField()],
    async onSave(d) {
      const r = await Google.guard(() => Sync.api('/api/2fa/setup', d));
      setTimeout(() => {
        const f = formSheet({ title: t('twoFaEnable'), submit: t('twoFaEnable'),
          fields: [{ type: 'info', label: t('twoFaSetup') }, { k: 'secret', label: t('twoFaSecret'), type: 'textarea', rows: 2 }, { k: 'code', label: t('twoFaCode'), req: true }],
          values: { secret: r.secret.replace(/(.{4})/g, '$1 ').trim() },
          async onSave(v) { const out = await Sync.api('/api/2fa/enable', { code: v.code }); setTimeout(() => { App.render(); recoveryCodes(out.recovery); }); } });
        f.inputs.secret.input.readOnly = true; f.inputs.secret.input.dir = 'ltr';
        // aynı telefondaki doğrulayıcı uygulamaya doğrudan ekleme
        f.inputs.secret.node.after(el('a.btn.ghost', { href: String(r.uri).startsWith('otpauth://') ? r.uri : null }, t('openAuth')));
      });
    } });
}
function twoFactor() {
  const box = el('div.col', el('p.hint', navigator.onLine ? t('loading') : t('offline')));
  const show = async () => {
    try {
      const s = await Sync.api('/api/2fa/status', null, 'GET');
      box.replaceChildren(...(s.enabled
        ? [el('div.row', badge(t('twoFaOn'), 'ok'), el('small', `${t('recoveryLeft')}: ${s.recoveryLeft}`)),
          button(t('twoFaDisable'), () => formSheet({ title: t('twoFaDisable'), submit: t('twoFaDisable'), fields: [pwField(), { k: 'code', label: t('twoFaCode'), req: true }], async onSave(d) { await Google.guard(() => Sync.api('/api/2fa/disable', d)); } }), 'ghost danger')]
        : [button(t('twoFaEnable'), enableTwoFactor, '', 'shield')]));
    } catch (e) { box.replaceChildren(el('p.error', e.message)); }
  };
  if (navigator.onLine) show();
  return section(t('twoFa'), null, el('p.hint', t('twoFaHelp')), box);
}

// ---- cihaz kullanıcıları ve kilit ----
async function hashPin(pin, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 150000, hash: 'SHA-256' }, base, 256);
  return Files.b64(new Uint8Array(bits));
}
async function setUsers(next) { users = next; await DB.metaSet('users', users); }
function userForm(u, forceRole) {
  const first = !users.length;
  formSheet({ title: first ? t('ownerPinFirst') : t(u ? 'edit' : 'newUser'), values: u ? { ...u, pin: '' } : { role: forceRole || (first ? 'owner' : 'worker') },
    fields: [{ k: 'name', label: t('name'), req: true }, first || u?.role === 'owner' ? null : { k: 'role', label: t('role'), type: 'select', req: true, options: [['worker', t('worker')], ['vet', t('vetRole')]] }, { k: 'pin', label: t('pin'), type: 'password', req: !u }],
    async onSave(d) {
      if (d.pin && !/^\d{4,12}$/.test(d.pin)) throw new Error(t('pinShort'));
      if (!u && !first && Plans.limit('users') && users.length >= Plans.limit('users')) throw new Error(`${t('userLimit')} (${Plans.limit('users')})`);
      const salt = DB.uid();
      const rec = { ...(u || { id: DB.uid(), role: first ? 'owner' : 'worker' }), name: d.name, ...(d.role ? { role: d.role } : {}), ...(d.pin ? { salt, hash: await hashPin(d.pin, salt) } : {}) };
      await setUsers(u ? users.map((x) => (x.id === u.id ? rec : x)) : [...users, rec]);
      if (first) { me = rec; DB.user = rec.name; }
    } });
}
function usersView() {
  if (App.role() !== 'owner') return [el('p.empty', t('noPerm'))];
  return [el('p.hint', t('rolesHelp')), button(t('newUser'), () => userForm(), '', 'plus'),
    list(users, (u) => item(u.name, t(u.role === 'vet' ? 'vetRole' : u.role), null, () => {
      const close = sheet(u.name, el('div.actions', button(t('edit'), () => { close(); userForm(u); }), (u.role !== 'owner' || users.length === 1) ? button(t('del'), async () => { close(); if (await confirmBox(t('confirmDel'))) { await setUsers(users.filter((x) => x.id !== u.id)); if (!users.length) { me = null; DB.user = ''; } App.render(); } }, 'ghost danger') : null));
    }))];
}
let fails = 0, blockedUntil = 0;
try { const s = JSON.parse(localStorage.getItem('pinLock')) || {}; fails = Number(s.fails) || 0; blockedUntil = Math.min(Number(s.until) || 0, Date.now() + 60000); } catch (e) { /* tarayıcı deposu kapalı */ }
const keepLock = () => { try { localStorage.setItem('pinLock', JSON.stringify({ fails, until: blockedUntil })); } catch (e) { /* tarayıcı deposu kapalı */ } };
function lock() {
  if (!users.length) return;
  locked = true; me = null; UI.closeAll(); view().replaceChildren(); document.getElementById('print').replaceChildren(); document.body.classList.add('locked');
  const root = document.getElementById('lock');
  const sel = el('select', { id: 'lock-user' }, users.map((u) => el('option', { value: u.id }, `${u.name} — ${t(u.role === 'vet' ? 'vetRole' : u.role)}`)));
  const pin = el('input', { type: 'password', inputmode: 'numeric', id: 'lock-pin', autocomplete: 'off' });
  const err = el('p.error');
  root.replaceChildren(el('form.card', { onsubmit: async (e) => {
    e.preventDefault();
    if (Date.now() < blockedUntil) { err.textContent = t('tooMany'); return; }
    const u = users.find((x) => x.id === sel.value);
    if (await hashPin(pin.value, u.salt) !== u.hash) { if (++fails >= 5) { blockedUntil = Date.now() + 60000; fails = 0; } keepLock(); err.textContent = t('pinWrong'); pin.value = ''; return; }
    fails = 0; keepLock(); me = u; DB.user = u.name; locked = false; document.body.classList.remove('locked'); root.replaceChildren(); App.render();
  } }, el('h2', t('whoAreYou')), el('label.field', el('span', t('name')), sel), el('label.field', el('span', 'PIN'), pin), err, el('button.btn', { type: 'submit', id: 'unlock' }, t('unlock'))));
}

// ---- ilk açılış ----
function onboarding() {
  document.getElementById('title').textContent = t('appName'); document.getElementById('back').hidden = true; document.getElementById('nav').replaceChildren();
  const farm = el('input', { id: 'farm', maxlength: 80, value: App.settings().farmName });
  const cur = curSelect(App.settings().currency);
  const checks = ['cattle', 'sheep', 'goat'].map((s) => [s, el('input', { type: 'checkbox', checked: true, 'data-species': s })]);
  const begin = async (demo) => {
    const species = checks.filter((c) => c[1].checked).map((c) => c[0]);
    if (!species.length) return toast(t('pickSpecies'));
    await App.saveSettings({ farmName: farm.value.trim(), currency: cur.value, species });
    if (demo) await Demo.load();
    localStorage.setItem('onboarded', '1'); localStorage.setItem('lang', I18N.lang); App.go('home');
  };
  view().replaceChildren(el('div.welcome', el('img', { src: 'icons/icon-192.png', alt: '', width: 88, height: 88 }), el('h2', t('welcome')), el('p', t('welcomeSub')),
    el('label.field', el('span', t('language')), langSelect(onboarding)), el('label.field', el('span', t('currency')), cur), el('label.field', el('span', t('farmName')), farm),
    el('div.field', el('span', t('farmType')), el('div.row', checks.map(([s, c]) => el('label.chip', c, el('span', t(s)))))),
    el('button.btn', { id: 'begin', onclick: () => begin(false) }, t('start')), el('button.btn.ghost', { id: 'demo', onclick: () => begin(true) }, t('startDemo')),
    // hesabı olan kullanıcı yeni tablet ya da bilgisayarda kurulum yapmadan telefonla giriş yapar
    el('button.btn.ghost', { id: 'g-welcome', onclick: () => Google.signIn(() => { localStorage.setItem('onboarded', '1'); localStorage.setItem('lang', I18N.lang); App.go('home'); }) }, icon('users'), t('gSignIn')),
    el('button.btn.ghost', { id: 'qr-welcome', onclick: () => QrLogin.show(() => { localStorage.setItem('onboarded', '1'); localStorage.setItem('lang', I18N.lang); App.go('home'); }) }, icon('scan'), t('qrLogin'))));
}

// ---- bildirimler ----
function reminders() {
  if (!window.Android || !localStorage.getItem('reminders')) return;
  const today = D.today(), byDate = {};
  for (const k of D.buildTasks(DB, App.settings().durations, { accounts: App.can('deal', 'c') })) {
    const date = k.date < today ? today : k.date;
    if (D.diffDays(today, date) <= 90) (byDate[date] = byDate[date] || []).push(k);
  }
  const out = [];
  for (let i = 0; i <= 90 && out.length < 60; i++) {
    const date = D.addDays(today, i), l = byDate[date]; if (!l) continue;
    const [y, m, d] = date.split('-').map(Number), at = new Date(y, m - 1, d, 8).getTime();
    if (at <= Date.now()) continue;
    // kilit ekranında hayvan ayrıntısı gösterilmez, yalnız iş türleri
    out.push({ at, title: `${t('appName')}: ${l.length} ${t('tasksDue')}`, body: [...new Set(l.map((k) => k.kind === 'task' || k.kind === 'job' ? t('task') : k.kind === 'health' ? t('upcomingTreat') : t(k.kind)))].join(', ') });
  }
  window.Android.scheduleReminders(JSON.stringify(out));
}

function autoSync() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(async () => {
    const before = DB.raw().reduce((a, r) => a + (r.u || 0), 0);
    await Sync.run();
    // form açıkken ya da yazarken ekran yenilenmez
    const busy = document.querySelector('.overlay') || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '');
    if (!busy && before !== DB.raw().reduce((a, r) => a + (r.u || 0), 0)) App.render(); else if (!locked && localStorage.getItem('onboarded')) status();
  }, 1500);
}

const ROUTES = {
  home: [home, 'home'], menu: [menu, 'menu'], animals: [(p) => Animals.animalsView(p), 'animals'], purposepick: [() => Animals.purposeView(), 'assignPurpose'], animal: [(p) => Animals.animalView(p), 'animal'], herds: [(p) => Animals.herdsView(p), 'herds'], herd: [(p) => Animals.herdView(p), 'herd'],
  health: [(p) => Ops.healthView(p), 'health'], repro: [(p) => Ops.reproView(p), 'repro'], milk: [() => Ops.milkView(), 'milk'], feed: [(p) => Ops.feedView(p), 'feed'], paddocks: [() => Ops.paddocksView(), 'paddocks'], paddock: [(p) => Ops.paddockView(p), 'paddock'],
  genetics: [(p) => More.geneticsView(p), 'genetics'], finance: [(p) => More.financeView(p), 'finance'], calendar: [() => More.calendarView(), 'calendar'], reports: [(p) => (p[0] === 'rFinance' && !App.can('txn', 'c') ? IO.reportsView([]) : IO.reportsView(p)), 'reports'], io: [() => IO.ioView(), 'io'],
  breeds: [(p) => Breeds.view(p), 'breeds'], backup: [() => (App.role() === 'owner' ? IO.backupView() : [el('p.empty', t('noPerm'))]), 'backup'], settings: [settingsView, 'settings'], users: [usersView, 'users'], sync: [syncView, 'sync']
};

Object.assign(ROUTES, Hooks.routes);
App.defaultShortcuts = DEFAULT_SHORTCUTS;

function back() { if (UI.closeTop()) return; if (history.length > 1) history.back(); else App.go('home'); }
// Android geri tuşu: işlendiyse true
window.appBack = () => {
  if (window.Motivation?.close()) return true;
  if (UI.closeTop()) return true;
  if (locked || !localStorage.getItem('onboarded')) return false;
  const key = location.hash.replace(/^#\//, '').split('/')[0] || 'home';
  if (key === 'home') return false;
  if (ROOT.includes(key) || history.length <= 1) App.go('home'); else history.back();
  return true;
};

async function boot() {
  const saved = localStorage.getItem('lang') || (navigator.language ? I18N.detect(navigator.language) : 'tr');
  I18N.set(saved);
  window.Motivation?.show();
  document.getElementById('back').append(icon('back'));
  document.getElementById('back').addEventListener('click', back);
  document.getElementById('status').addEventListener('click', () => App.go('sync'));
  try { await DB.open(); } catch (e) { view().replaceChildren(el('p.error', t('storageError') + ' ' + e.message)); return; }
  await Sync.init();
  await Plans.init();
  users = (await DB.metaGet('users')) || [];
  DB.onChange = () => { autoSync(); clearTimeout(remindTimer); remindTimer = setTimeout(reminders, 2000); };
  window.addEventListener('hashchange', () => { UI.closeAll(); App.render(); });
  window.addEventListener('online', () => { status(); autoSync(); });
  window.addEventListener('offline', status);
  window.addEventListener('afterprint', () => document.body.classList.remove('printing'));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else { if (users.length && hiddenAt && Date.now() - hiddenAt > 300000) lock(); else autoSync(); }
  });
  setInterval(() => { if (!document.hidden) autoSync(); }, 60000);
  if (users.length) lock(); else App.render();
  autoSync(); reminders();
  if ('serviceWorker' in navigator && !window.Android) navigator.serviceWorker.register('sw.js').catch(() => {});
}
window.App = App;
boot();
})();
