// Görünüm: tema, vurgu rengi, yazı boyu. Her cihazın kendi tercihidir.
(function () {
const MODES = ['system', 'light', 'dark'], ACCENTS = ['green', 'wheat', 'sunrise', 'olive', 'stream', 'lantern', 'blue', 'brown', 'purple', 'red'], SIZES = ['normal', 'large', 'xlarge'];
const ANIMATED = ['green', 'wheat', 'sunrise', 'olive', 'stream', 'lantern'];
const media = window.matchMedia('(prefers-color-scheme: dark)');
function get() {
  let v = {};
  try { v = JSON.parse(localStorage.getItem('theme')) || {}; } catch (e) { /* bozuk kayıt: varsayılan */ }
  return { mode: MODES.includes(v.mode) ? v.mode : 'system', accent: ACCENTS.includes(v.accent) ? v.accent : 'green', size: SIZES.includes(v.size) ? v.size : 'normal' };
}
function apply() {
  const v = get(), root = document.documentElement;
  const dark = v.accent === 'lantern' || v.mode === 'dark' || (v.mode === 'system' && media.matches);
  root.dataset.theme = dark ? 'dark' : 'light'; root.dataset.accent = v.accent; root.dataset.size = v.size;
  if (ANIMATED.includes(v.accent)) root.dataset.anim = '1'; else delete root.dataset.anim;
  const bar = getComputedStyle(root).getPropertyValue('--brand').trim();
  if (!bar) return; // stil henüz yüklenmedi
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', bar);
  // Android durum çubuğu: renk ve üzerindeki simgelerin koyu olup olmayacağı
  const long = (c) => c.replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i, '#$1$1$2$2$3$3');
  window.Android?.setBars?.(long(bar), long(getComputedStyle(root).getPropertyValue('--card').trim()), dark);
}
function set(patch) { try { localStorage.setItem('theme', JSON.stringify({ ...get(), ...patch })); } catch (e) { /* depolama kapalı */ } apply(); }
media.addEventListener?.('change', apply);
apply();
window.Theme = { get, set, apply, MODES, ACCENTS, SIZES };
})();
