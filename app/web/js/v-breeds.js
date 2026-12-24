// Irk listesi: her kullanıcı listede olmayan ırkı ekleyebilir, istemediğini silebilir.
(function () {
const { el, formSheet, list, item, badge, tabs, button, toast, confirmBox } = UI;

const names = (species) => D.breedList(DB, species);
// seçim listesi; hayvanda kayıtlı ırk listeden silinmiş olsa da korunur
function options(species, current) {
  const l = names(species);
  if (current && !l.some((n) => D.fold(n) === D.fold(current))) l.unshift(current);
  return l.map((n) => [n, I18N.breed(n)]);
}
// aynı ırk hem kayıtlı adıyla hem ekranda görünen adıyla tanınır
const find = (species, name) => names(species).find((n) => D.fold(n) === D.fold(name) || D.fold(I18N.breed(n)) === D.fold(name));
async function add(species, raw) {
  const name = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!name || name.length > 40) throw new Error(t('breedNameErr'));
  const same = find(species, name);
  if (same) return same;
  await DB.save({ id: D.breedId(species, name), t: 'breed', species, name, removed: false });
  return name;
}
const remove = (species, name) => DB.save({ id: D.breedId(species, name), t: 'breed', species, name, removed: true });

function view([sp]) {
  const all = App.settings().species;
  const species = all.includes(sp) ? sp : all[0];
  const used = {};
  DB.all('animal').filter((a) => a.species === species && a.breed).forEach((a) => { used[D.fold(a.breed)] = (used[D.fold(a.breed)] || 0) + 1; });
  const form = () => formSheet({ title: `${t('addBreed')} — ${t(species)}`, fields: [{ k: 'name', label: t('breedName'), req: true }], saveNew: () => ({}),
    async onSave(d) {
      if (find(species, String(d.name || '').trim())) throw new Error(t('breedExists'));
      await add(species, d.name);
    } });
  return [tabs(all.map((s) => [s, t(s)]), species, (k) => location.replace('#/breeds/' + k)),
    el('p.hint', t('breedsHelp')),
    App.can('breed', 'c') && button(t('addBreed'), form, '', 'plus'),
    list(names(species), (name) => {
      const n = used[D.fold(name)] || 0;
      return el('div.split', item(I18N.breed(name), n ? `${n} ${t('head')}` : '', null),
        App.can('breed', 'u') && el('button.iconbtn.danger', { 'aria-label': `${t('del')}: ${I18N.breed(name)}`, 'data-del-breed': name, onclick: async () => {
          if (!await confirmBox(`${I18N.breed(name)} — ${t('breedDelConfirm')}`)) return;
          try { await remove(species, name); toast(t('deleted')); App.render(); } catch (e) { console.error(e); toast(t('storageError')); }
        } }, UI.icon('trash')));
    })];
}

window.Breeds = { view, add, remove, options, names };
})();
