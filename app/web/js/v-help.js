// Yardım ve Destek: kullanım kılavuzu, sık sorulan sorular ve geri bildirim.
// Metinler help/<dil>.js dosyalarındadır; {anahtar} yerine ekrandaki ad yazılır.
(function () {
const { el, button, toast, section, tabs } = UI;
const EMAIL = 'halilkanat55@gmail.com';
const MAX = 1500;
const TOPICS = [['start', 'home'], ['animals', 'animals'], ['herd', 'herds'], ['health', 'health'], ['repro', 'repro'], ['milk', 'milk'], ['money', 'finance', () => App.can('txn', 'c')], ['staff', 'staff'], ['data', 'backup', () => App.role() === 'owner'], ['assistant', 'assistant']];
const KINDS = ['fbSuggestion', 'fbProblem', 'fbQuestion', 'fbOther'];
let search = '';
const draft = { kind: 'fbSuggestion', text: '', info: true };

const fill = (s) => String(s).replace(/\{(\w+)\}/g, (m, k) => t(k));
const content = () => window.HELP?.[I18N.lang] || window.HELP?.en || { g: {}, f: [] };
const steps = (topic) => el('ol.steps', (content().g[topic] || []).slice(1).map((s) => el('li', fill(s))));
const title = (topic) => fill(content().g[topic]?.[0] || topic);

function printAll() {
  UI.printDoc(`${t('appName')} — ${t('hlpGuide')}`, TOPICS.map(([k]) => [el('h2', title(k)), steps(k)]),
    el('h2', t('hlpFaq')), content().f.map(([q, a]) => [el('h3', fill(q)), el('p', fill(a))]));
}
function guide(open) {
  const nodes = TOPICS.map(([k, path, can]) => el('details.finding.s1', { 'data-topic': k, open: k === open },
    el('summary', el('span.grow', title(k))), steps(k),
    !can || can() ? button(t('asOpen'), () => App.go(path), 'ghost small') : null));
  if (open) setTimeout(() => document.querySelector(`[data-topic="${CSS.escape(open)}"]`)?.scrollIntoView({ block: 'nearest' }), 0);
  return [button(t('hlpPrint'), printAll, 'ghost', 'print'), ...nodes];
}
function faq() {
  const box = el('div.col');
  const draw = () => {
    const q = Analysis.plain(search);
    const found = content().f.map((x) => x.map(fill)).filter(([a, b]) => !q || Analysis.plain(`${a} ${b}`).includes(q));
    box.replaceChildren(...(found.length ? found.map(([a, b]) => el('details.finding.s1.faq', el('summary', el('span.grow', a)), el('p', b))) : [el('p.empty', t('hlpNoMatch'))]));
  };
  const input = el('input.searchbox', { type: 'search', id: 'faq-search', placeholder: t('hlpSearch'), 'aria-label': t('hlpSearch'), value: search, oninput: () => { search = input.value; draw(); } });
  draw();
  return [input, box, el('section.card', el('p', t('hlpMore')), button(t('feedback'), () => App.go('help/feedback'), 'ghost', 'feedback'))];
}

// ---- geri bildirim: kullanıcının e-posta uygulamasıyla gönderilir; çiftlik kaydı eklenmez ----
const device = () => navigator.userAgent.replace(/^Mozilla\/5\.0 /, '').slice(0, 160);
const info = () => [`${t('appName')} ${App.VERSION}`, `${t('language')}: ${I18N.lang}`, device()].join('\n');
const body = () => [draft.text.trim(), draft.info ? `\n---\n${info()}` : ''].filter(Boolean).join('\n');
const subject = () => `My Farm Manager — ${t(draft.kind)}`;
const mailto = () => `mailto:${EMAIL}?subject=${encodeURIComponent(subject())}&body=${encodeURIComponent(body())}`;
async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* eski WebView: aşağıdaki yol denenir */ }
  const box = el('textarea', { value: text, readonly: true });
  document.body.append(box); box.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (e) { /* kopyalanamadı */ }
  box.remove(); return ok;
}
function feedback() {
  const preview = el('pre.preview', { dir: 'ltr', hidden: !draft.info }, info());
  const kind = el('select', { id: 'fb-kind', onchange: () => { draft.kind = kind.value; } }, KINDS.map((k) => el('option', { value: k }, t(k))));
  kind.value = draft.kind;
  const text = el('textarea', { id: 'fb-text', rows: 6, maxlength: MAX, value: draft.text, oninput: () => { draft.text = text.value; } });
  const check = el('input', { type: 'checkbox', id: 'fb-info', checked: draft.info, onchange: () => { draft.info = check.checked; preview.hidden = !check.checked; } });
  const empty = () => { if (draft.text.trim()) return false; toast(t('fbEmpty')); text.focus(); return true; };
  const send = el('a.btn', { id: 'fb-send', href: `mailto:${EMAIL}`, onclick: (e) => { if (empty()) return e.preventDefault(); send.setAttribute('href', mailto()); } }, UI.icon('mail'), t('fbSend'));
  return [el('section.card', el('label.field', el('span', t('fbType')), kind), el('label.field', el('span', t('fbMessage')), text),
    el('label.field.check', check, el('span', t('fbInfo'))), preview, el('p.hint', t('fbPrivacy')), send,
    button(t('fbCopy'), async () => { if (empty()) return; toast(t(await copy(`${EMAIL}\n${subject()}\n\n${body()}`) ? 'fbCopied' : 'fbCopyFail')); }, 'ghost', 'copy')),
    el('section.card', el('p.hint', t('fbHint')), el('p', el('b', { id: 'fb-email', dir: 'ltr' }, EMAIL)))];
}

function view([tab = 'guide', topic]) {
  const at = ['guide', 'faq', 'feedback'].includes(tab) ? tab : 'guide';
  return [tabs([['guide', t('hlpGuide')], ['faq', t('hlpFaq')], ['feedback', t('feedback')]], at, (k) => location.replace('#/help/' + k)),
    at === 'faq' ? faq() : at === 'feedback' ? feedback() : guide(topic),
    el('p.hint.version', `${t('appName')} ${App.VERSION}`)];
}

Hooks.routes.help = [view, 'help'];
Hooks.menuExtra.push((group) => (group === 'gApp' ? [{ path: 'help/feedback', label: t('feedback'), icon: 'feedback', fixed: true }] : []));
window.Help = { EMAIL, TOPICS: TOPICS.map((x) => x[0]) };
})();
