// Görev dağılımı: tek seferlik, günlük ya da haftalık işler; kişiye ya da vardiyaya atama; "yapıldı" onayı.
// İşi yalnız işletme sahibi tanımlar; herkes yapıldı olarak işaretleyebilir.
(function () {
const { el, fmtDate, fmtNum, formSheet, list, item, badge, section, button, toast, confirmBox, tabs } = UI;
const REPEAT = { once: 'repOnce', daily: 'repDaily', weekly: 'repWeekly' };
const SHIFT_NAMES = ['shiftMorning', 'shiftEvening', 'shiftNight'];
const S = { day: '' };

const config = () => D.shiftConfig(App.settings());
const owner = () => App.can('job', 'c');
const shiftName = (s) => s.name || t(SHIFT_NAMES[Number(s.id.slice(1)) - 1]);
const dayName = (n) => new Intl.DateTimeFormat(I18N.locale, { weekday: 'long', timeZone: 'UTC' }).format(new Date(D.addDays('2025-10-05', n) + 'T00:00:00Z'));
const dayTitle = (date) => new Intl.DateTimeFormat(I18N.locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(date + 'T00:00:00Z'));
function assigneeText(job, date) {
  const cfg = config(), found = D.jobPeople(DB, cfg, job, date), names = found.people.map((p) => p.name).join(', ');
  if (job.staffId) return names;
  const s = cfg.shifts.find((x) => x.id === job.shift);
  return s ? `${shiftName(s)}${names ? ': ' + names : ''}` : t('everyone');
}

function jobForm(job, date) {
  const cfg = config();
  const values = job ? { ...job, who: job.staffId || job.shift || 'all', ...Object.fromEntries((Array.isArray(job.days) ? job.days : []).map((n) => ['d' + n, true])) }
    : { repeat: 'once', date: date || D.today(), who: 'all' };
  const who = [['all', t('everyone')], ...cfg.shifts.map((s) => [s.id, `${t('shiftWord')}: ${shiftName(s)}`]), ...D.staffList(DB).filter((p) => p.active !== false || p.id === job?.staffId).map((p) => [p.id, p.name])];
  const form = formSheet({
    title: job ? t('edit') : t('newJob'), values,
    fields: [{ k: 'title', label: t('title'), req: true }, { k: 'repeat', label: t('repeat'), type: 'select', req: true, options: D.REPEATS.map((r) => [r, t(REPEAT[r])]) },
      { k: 'date', label: t('startDay'), type: 'date', req: true },
      ...[1, 2, 3, 4, 5, 6, 0].map((n) => ({ k: 'd' + n, label: dayName(n), type: 'check' })),
      { k: 'who', label: t('assignee'), type: 'select', req: true, options: who }, { k: 'note', label: t('note'), type: 'textarea' }],
    onInput(form) {
      const weekly = form.inputs.repeat.input.value === 'weekly';
      for (let n = 0; n < 7; n++) form.inputs['d' + n].node.hidden = !weekly;
    },
    async onSave(d) {
      const days = [0, 1, 2, 3, 4, 5, 6].filter((n) => d['d' + n]);
      if (d.repeat === 'weekly' && !days.length) throw new Error(t('errDays'));
      for (let n = 0; n < 7; n++) delete d['d' + n];
      const shift = /^s\d$/.test(d.who) ? d.who : '', staffId = d.who !== 'all' && !shift ? d.who : '';
      delete d.who;
      await DB.save({ active: true, ...job, ...d, t: 'job', days: d.repeat === 'weekly' ? days : [], shift, staffId });
    }
  });
  if (job) {
    form.inputs.note.node.after(el('div.row',
      button(job.active === false ? t('resume') : t('stopJob'), async () => { await DB.save({ ...job, active: job.active === false }); UI.closeAll(); App.render(); }, 'ghost'),
      button(t('del'), async () => { if (await confirmBox(t('confirmDel'))) { await DB.remove([job.id]); UI.closeAll(); App.render(); } }, 'ghost danger', 'trash')));
  }
}

async function toggle(x) {
  if (!App.can('jobdone', 'c')) return toast(t('noPerm'));
  await DB.save({ id: D.jobKey(x.job.id, x.date), t: 'jobdone', jobId: x.job.id, date: x.date, done: !x.done, by: x.done ? '' : App.userName(), del: 0 });
  App.render();
}

function jobRow(x) {
  const away = D.jobPeople(DB, config(), x.job, x.date).away;
  const sub = [assigneeText(x.job, x.date), x.job.note, x.done?.by ? `✓ ${x.done.by}` : ''].filter(Boolean).join(' · ');
  const check = el('button.jobcheck' + (x.done ? '.on' : ''), { type: 'button', role: 'checkbox', 'aria-checked': String(!!x.done), 'aria-label': `${x.job.title}: ${t('markDone')}`, 'data-job': x.job.id,
    onclick: (e) => { e.stopPropagation(); toggle(x); } }, x.done ? '✓' : '');
  const status = x.done ? null : x.late ? badge(`${t('overdue')} ${D.diffDays(x.date, D.today())}`, 'bad') : away ? badge(t('assigneeAway'), 'warn') : null;
  // onay kutusu ile satır ayrı düğmeler (iç içe düğme olmasın)
  return el('div.item.job', check, el('button.grow.plain', { type: 'button', onclick: owner() ? () => jobForm(x.job) : () => toggle(x) }, el('strong', x.job.title), sub ? el('small', sub) : null),
    status ? el('div.right', status) : null);
}

function dayTab() {
  const today = D.today(), day = S.day || today, jobs = D.jobsOn(DB, day);
  const move = (n) => { S.day = D.addDays(day, n); App.render(); };
  const done = jobs.filter((x) => x.done).length;
  return [el('div.monthbar', el('button.iconbtn.flip', { type: 'button', onclick: () => move(-1), 'aria-label': '‹', 'data-move': '-1' }, '‹'), el('h2', dayTitle(day)), el('button.iconbtn.flip', { type: 'button', onclick: () => move(1), 'aria-label': '›', 'data-move': '1' }, '›')),
    day !== today ? button(t('today'), () => { S.day = ''; App.render(); }, 'ghost small') : null,
    owner() ? button(t('newJob'), () => jobForm(null, day), '', 'plus') : null,
    jobs.length ? el('p.hint', `${t('done')}: ${fmtNum(done)}/${fmtNum(jobs.length)}`) : null,
    list(jobs, jobRow, t('noJobs'))];
}

function allTab() {
  const rate = D.jobRate(DB);
  const jobs = D.jobList(DB).sort((a, b) => (a.active === false) - (b.active === false) || a.title.localeCompare(b.title));
  return [button(t('newJob'), () => jobForm(), '', 'plus'),
    rate.all ? el('p.hint', `${t('rate7')}: %${fmtNum(rate.rate * 100, 0)} (${fmtNum(rate.done)}/${fmtNum(rate.all)})`) : null,
    list(jobs, (j) => item(j.title, [t(REPEAT[j.repeat] || 'repOnce'), j.repeat === 'weekly' ? (j.days || []).map(dayName).join(', ') : fmtDate(j.date), assigneeText(j, D.today())].filter(Boolean).join(' · '),
      j.active === false ? badge(t('inactive'), 'bad') : null, () => jobForm(j)), t('noJobs'))];
}

function sheets() {
  const done = DB.all('jobdone').filter((r) => r.done && D.validDate(r.date)).sort((a, b) => a.date.localeCompare(b.date));
  const jobs = D.jobList(DB);
  if (!jobs.length) return [];
  return [{ name: t('jobs'), rows: [[t('title'), t('repeat'), t('startDay'), t('active'), t('note')], ...jobs.map((j) => [j.title, t(REPEAT[j.repeat] || 'repOnce'), j.date, j.active === false ? t('no') : t('yes'), j.note || ''])] },
    { name: t('done'), rows: [[t('date'), t('title'), t('doneBy')], ...done.map((r) => [r.date, DB.get(r.jobId)?.title || '', r.by || ''])] }];
}

function view([tab]) {
  if (!Plans.allows('jobs')) return [Plans.notice('jobs')];
  const defs = [['day', t('dayJobs')], ...(owner() ? [['all', t('allJobs')]] : [])];
  const active = defs.some((d) => d[0] === tab) ? tab : 'day';
  return [defs.length > 1 ? tabs(defs, active, (k) => App.go('jobs/' + k)) : null, active === 'all' ? allTab() : dayTab()];
}

function homeCard() {
  if (!Plans.allows('jobs')) return null;
  const open = D.jobsOn(DB, D.today()).filter((x) => !x.done);
  return open.length ? section(`${t('dayJobs')} (${open.length})`, button(t('more'), () => { S.day = ''; App.go('jobs'); }, 'ghost small'), open.slice(0, 5).map(jobRow)) : null;
}

Hooks.routes.jobs = [view, 'jobs'];
Hooks.homeCards.push(homeCard);
Hooks.quickExtra.push(() => (owner() && Plans.allows('jobs') ? [{ key: 'job', label: t('newJob'), icon: 'jobs', run: () => jobForm() }] : []));
Hooks.homeChoices.push(() => [{ key: 'jobs', label: t('jobs') }]);
Hooks.homeShortcuts.push(() => (App.stored('shortcuts', App.defaultShortcuts).includes('jobs') && Plans.allows('jobs') ? [{ key: 'jobs', label: t('jobs'), icon: 'jobs', run: () => App.go('jobs') }] : []));

window.Jobs = { view, jobForm, toggle, sheets, state: S };
})();
