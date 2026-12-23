// Asistan: kayıtları cihazda çözümler, özet ve uyarı verir, soruları yanıtlar.
// İsteğe bağlı yapay zekâ modeli yalnız kullanıcının sunucusunda açıksa ve kullanıcı onaylayıp düğmeye basarsa kullanılır.
(function () {
const { el, icon, fmtDate, fmtNum, money, formSheet, list, item, badge, section, button, toast, sheet, tabs, tagLabel } = UI;
const MAX_QUESTION = 1000;
const LABELS = { summary: ['asSummary'], withdrawal: ['withdrawal'], health: ['health', 'disease', 'vaccine'], births: ['birth', 'pregnant', 'repro'], milk: ['milk'], weight: ['weigh', 'kg'], stock: ['stock', 'feed', 'lowStock'],
  finance: ['finance', 'income', 'expense'], accounts: ['accounts', 'receivable', 'payable'], tasks: ['jobs'], staff: ['staff', 'shiftWord', 'leaves'], young: ['young', 'colostrum'], paddocks: ['paddocks', 'paddock'], counts: ['activeCount', 'breed'], weather: ['weather'] };
const CHIPS = ['attention', 'summary', 'births', 'health', 'withdrawal', 'milk', 'stock', 'tasks', 'young', 'staff', 'finance', 'accounts', 'weather'];
const TONE = { 3: 'bad', 2: 'warn', 1: 'info' };
let chat = [], owner = '', draft = '';
let ai = { key: '', at: 0, enabled: false, model: '', remaining: 0 };

const storedWeather = () => { try { const v = JSON.parse(localStorage.getItem('weather')); return Array.isArray(v?.days) ? v.days : []; } catch (e) { return []; } };
function context(f) {
  return {
    today: D.today(), settings: App.settings(), allow: (k) => Plans.allows(k),
    can: { finance: App.can('txn', 'c'), accounts: App.can('deal', 'c'), owner: App.role() === 'owner' },
    synced: !!Sync.cfg, lastBackup: localStorage.getItem('lastBackup'), weather: storedWeather(),
    f: f || { t, date: fmtDate, num: (n) => fmtNum(n, 2), money, term: (v) => I18N.term(v), breed: (v) => I18N.breed(v), tag: tagLabel, taskTitle: More.taskTitle }
  };
}
// modele gidecek özet İngilizce hazırlanır; serbest metin ve kişi adları girmez
function englishContext() {
  const en = (k) => I18N.dict.en?.[k] ?? k;
  const taskTitle = (k) => {
    const about = k.animalId ? tagLabel(DB.get(k.animalId)) : k.herdId ? DB.get(k.herdId)?.name : k.species ? en(k.species) : '';
    const what = k.kind === 'vaccine' ? `${en('vaccine')}: ${k.text}` : k.kind === 'health' ? `${en('upcomingTreat')}: ${k.text}` : k.kind === 'task' ? en('newTask') : k.kind === 'job' ? en('jobs') : en(k.kind);
    return [what, about].filter(Boolean).join(' — ');
  };
  const round = (n) => String(Math.round((Number(n) || 0) * 100) / 100);
  return context({ t: en, date: (d) => d || '-', num: round, money: (n) => `${round(n)} ${App.settings().currency}`, term: (v) => v, breed: (v) => v, tag: tagLabel, taskTitle });
}
// konu anahtar sözcükleri: seçili dil, İngilizce ve ekrandaki adlar
function words() {
  const out = {};
  for (const k of Analysis.INTENTS) {
    const split = (lang) => (window.KEYWORDS?.[lang]?.[k] || '').split('|');
    out[k] = [...split(I18N.lang), ...split('en'), ...(LABELS[k] || []).map((key) => t(key)), t('asQ_' + k)];
  }
  return out;
}
const questionFor = (intent) => t('asQ_' + intent);

// ---- yanıt kartları ----
const row = (r) => (r.head ? el('h3', r.text) : item(r.text, r.sub, r.sev ? badge('!', TONE[r.sev]) : null, r.link ? () => App.go(r.link) : null));
function rows(all, limit = 12) {
  const box = el('div.list');
  const draw = (n) => box.replaceChildren(...all.slice(0, n).map(row), ...(all.length > n ? [button(`${t('more')} (${fmtNum(all.length - n)})`, () => draw(n + 40), 'ghost small')] : []));
  draw(limit);
  return box;
}
const finding = (x) => el('details.finding.s' + x.sev, { 'data-finding': x.id },
  el('summary', badge(t(x.sev === 3 ? 'asNow' : x.sev === 2 ? 'asSoon' : 'asInfo'), TONE[x.sev]), el('span.grow', x.title)),
  x.detail ? el('p.hint', x.detail) : null,
  x.rows.length ? rows(x.rows, 6) : null,
  x.link ? button(t('asOpen'), () => App.go(x.link), 'ghost small') : null);

function summaryTab(ctx) {
  if (!DB.all('animal').length) return [el('section.card', el('p.empty', t('asNoAnimals')), App.can('animal', 'c') ? button(t('newAnimal'), () => Animals.animalForm(), '', 'plus') : null)];
  const found = Analysis.findings(DB, ctx);
  // önce dikkat edilecekler, ardından genel özet
  return [section(`${t('asAttention')} (${fmtNum(found.length)})`, button(t('pdf'), () => report(ctx, found), 'ghost small', 'print'), found.length ? found.map(finding) : el('p.empty', t('asAllGood'))),
    section(t('asSummary'), null, list(Analysis.overview(DB, ctx), row)),
    el('p.hint', t('asLocalNote'))];
}
function report(ctx, found) {
  UI.printDoc(`${t('assistant')} — ${fmtDate(ctx.today)}`, el('h2', t('asSummary')), UI.table([[t('asTopic'), t('asValue')], ...Analysis.overview(DB, ctx).map((r) => [r.text, r.sub])]),
    el('h2', t('asAttention')), found.length ? found.map((x) => [el('h3', x.title), x.detail ? el('p', x.detail) : null, x.rows.length ? UI.table([[t('asTopic'), t('asValue')], ...x.rows.map((r) => [r.text, r.sub || ''])]) : null]) : el('p', t('asAllGood')));
}

// ---- soru sorma ----
function ask(text, intent) {
  const q = String(text || '').trim().slice(0, MAX_QUESTION);
  if (!q) return;
  draft = '';
  chat.unshift({ q, query: intent ? { intent } : Analysis.match(DB, q, words()) });
  chat.length = Math.min(chat.length, 20);
  if (location.hash === '#/assistant/ask') { App.render(); window.scrollTo(0, 0); } else App.go('assistant/ask');
}
function answerCard(entry, ctx) {
  const a = Analysis.answer(DB, ctx, entry.query);
  const body = a ? [el('h2', a.title), a.note ? el('p.hint', a.note) : null, a.rows.length ? rows(a.rows) : null, a.link ? button(t('asOpen'), () => App.go(a.link), 'ghost small') : null]
    : [el('p', t(ai.enabled ? 'asUnknownAi' : 'asUnknown'))];
  return el('div.qa', el('p.question', entry.q), el('section.card.answer', body, aiPart(entry)));
}

// ---- yapay zekâ modeli ----
const aiKey = () => (Sync.cfg ? `${Sync.cfg.url}|${Sync.cfg.userId}` : '');
async function checkAi() {
  const key = aiKey();
  if (key !== ai.key) ai = { key, at: 0, enabled: false, model: '', remaining: 0 };
  if (!key || !navigator.onLine || Date.now() - ai.at < 60000) return;
  ai.at = Date.now();
  try {
    const r = await Sync.api('/api/assistant', null, 'GET');
    if (aiKey() !== key) return;
    const before = ai.enabled;
    const locked = ai.locked;
    Object.assign(ai, { enabled: !!r.enabled, locked: !!r.planNeeded, model: String(r.model || ''), remaining: Number(r.remaining) || 0 });
    if ((before !== ai.enabled || !!locked !== ai.locked) && location.hash.startsWith('#/assistant')) App.render();
  } catch (e) { /* eski ya da ulaşılamayan sunucu: yalnız cihazdaki asistan */ }
}
const consented = () => { try { return localStorage.getItem('aiConsent') === aiKey(); } catch (e) { return false; } };
function consent(question, query) {
  if (consented()) return Promise.resolve(true);
  return new Promise((resolve) => {
    let ok = false;
    const preview = el('pre.preview', { hidden: true, dir: 'ltr' });
    const close = sheet(t('asAi'), [el('p', t('asConsent')), el('p.hint', `${t('asModel')}: ${ai.model}`),
      button(t('asShowData'), () => { preview.textContent = `${question}\n\n${Analysis.context(DB, englishContext(), query)}`; preview.hidden = !preview.hidden; }, 'ghost small'), preview,
      el('div.actions', button(t('cancel'), () => close(), 'ghost'), el('button.btn', { type: 'button', id: 'ai-accept', onclick: () => { ok = true; try { localStorage.setItem('aiConsent', aiKey()); } catch (e) { /* her seferinde sorulur */ } close(); } }, t('asAccept')))]);
    const node = [...document.querySelectorAll('.overlay')].pop();
    new MutationObserver((_, o) => { if (!node.isConnected) { o.disconnect(); resolve(ok); } }).observe(document.body, { childList: true });
  });
}
async function askAi(entry) {
  if (entry.ai?.state === 'wait' || !await consent(entry.q, entry.query)) return;
  const mine = owner;
  const history = chat.filter((x) => x !== entry && x.ai?.state === 'ok').slice(0, 3).reverse().flatMap((x) => [{ role: 'user', text: x.q }, { role: 'assistant', text: x.ai.text.slice(0, 2000) }]);
  entry.ai = { state: 'wait' }; App.render();
  try {
    const r = await Sync.api('/api/assistant', { question: entry.q, context: Analysis.context(DB, englishContext(), entry.query), history, lang: I18N.lang, consent: true }, 'POST', undefined, undefined, 75000);
    entry.ai = { state: 'ok', text: String(r.answer || ''), cut: !!r.truncated };
    ai.remaining = Number(r.remaining) || 0;
  } catch (e) { entry.ai = { state: 'error', text: e.message }; }
  if (mine === owner && location.hash.startsWith('#/assistant')) App.render();
}
function reportForm(entry) {
  formSheet({ title: t('asReport'), submit: t('asReportSend'), fields: [{ type: 'info', label: t('asReportHint') }, { k: 'reason', label: t('asReason'), type: 'textarea', rows: 3 }],
    async onSave({ reason }) {
      await Sync.api('/api/assistant/report', { question: entry.q, answer: entry.ai.text, reason: String(reason || '').slice(0, 1000) });
      entry.ai.reported = true; toast(t('asReported')); App.render();
    } });
}
function aiPart(entry) {
  const s = entry.ai;
  if (!s) return ai.enabled ? button(t('asAskAi'), () => askAi(entry), 'ghost', 'assistant')
    : ai.locked ? el('div.aibox', el('p.hint', `${t('fAi')}: ${t('planNeeded')}`), button(t('seePlans'), () => App.go('plan'), 'ghost small', 'subscription')) : null;
  if (s.state === 'wait') return el('p.hint', { role: 'status' }, t('asThinking'));
  if (s.state === 'error') return el('div.aibox', el('p.error', s.text), ai.enabled ? button(t('asRetry'), () => { entry.ai = null; askAi(entry); }, 'ghost small') : null);
  return el('div.aibox', el('h3', icon('assistant'), ` ${t('asAi')}`), el('p.aitext', { dir: 'auto' }, s.text), s.cut ? el('p.hint', t('asCut')) : null, el('p.hint', t('asAiWarn')),
    s.reported ? el('p.hint', `✓ ${t('asReported')}`) : button(t('asReport'), () => reportForm(entry), 'ghost small', 'flag'));
}

function askTab(ctx) {
  const input = el('input', { type: 'text', id: 'as-input', maxlength: MAX_QUESTION, placeholder: t('asPlaceholder'), 'aria-label': t('asAsk'), enterkeyhint: 'send', autocomplete: 'off', value: draft,
    oninput: () => { draft = input.value; }, onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); ask(input.value); } } });
  const chips = CHIPS.filter((k) => Analysis.allowed(ctx, k));
  return [el('section.card', el('div.toolbar', input, el('button.btn', { type: 'button', id: 'as-send', onclick: () => ask(input.value) }, t('asSend'))),
    el('div.chips', chips.map((k) => el('button.chip', { type: 'button', 'data-ask': k, onclick: () => ask(questionFor(k), k) }, questionFor(k)))),
    el('p.hint', t('asAskHint')), ai.enabled ? el('p.hint', `${t('asAiOn')} (${t('asLeft')}: ${fmtNum(ai.remaining)})`) : null),
    ...chat.map((x) => answerCard(x, ctx)),
    chat.length ? button(t('asClear'), () => { chat = []; App.render(); }, 'ghost', 'trash') : null];
}

function view([tab = 'summary']) {
  // kullanıcı ya da hesap değişince önceki sohbet gösterilmez
  const now = `${App.userName()}|${App.role()}|${aiKey()}`;
  if (now !== owner) { owner = now; chat = []; draft = ''; }
  checkAi();
  const ctx = context();
  return [tabs([['summary', t('asSummary')], ['ask', t('asAsk')]], tab === 'ask' ? 'ask' : 'summary', (k) => location.replace('#/assistant/' + k)),
    tab === 'ask' ? askTab(ctx) : summaryTab(ctx),
    el('p.hint', el('button.link', { type: 'button', onclick: () => App.go('help/guide/assistant') }, t('asHow')))];
}

function homeCard() {
  if (!DB.all('animal').length) return null;
  const found = Analysis.findings(DB, context()).filter((x) => x.sev >= 2);
  return el('section.card', { id: 'assistant-card' }, el('div.card-head', el('h2', t('assistant')), button(t('asAsk'), () => App.go('assistant/ask'), 'ghost small', 'assistant')),
    found.length ? list(found.slice(0, 3), (x) => item(x.title, null, badge('!', TONE[x.sev]), () => App.go('assistant'))) : el('p.hint', t('asAllGood')),
    found.length > 3 ? button(`${t('asSeeAll')} (${fmtNum(found.length)})`, () => App.go('assistant'), 'ghost small') : null);
}

Hooks.routes.assistant = [view, 'assistant'];
Hooks.homeCards.unshift(homeCard);
window.Assistant = { context, englishContext, ask };
})();
