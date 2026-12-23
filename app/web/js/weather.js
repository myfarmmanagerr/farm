// Hava durumu: MET Norway (api.met.no) açık verisi. Konum yalnız kullanıcı isterse alınır; saklanmadan ve gönderilmeden
// önce yaklaşık 2–4 km'lik bir ızgaraya yuvarlanır (Play'in "yaklaşık konum" tanımı: en az 3 km²).
(function () {
const { el, icon, fmtDate, fmtNum, formSheet, section, button, toast, badge } = UI;
const API = 'https://api.met.no/weatherapi/locationforecast/2.0/compact';
const KEY = 'weather';
const SKY = { sun: ['sun', 'wSun'], partly: ['weather', 'wPartly'], cloud: ['cloud', 'wCloud'], rain: ['rain', 'wRain'], snow: ['snow', 'wSnow'], fog: ['fog', 'wFog'] };
let busy = false, lastTry = 0, error = '';
const get = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
const put = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) { error = t('storageError'); } };
const snap = (n, step) => Number((Math.round(n / step) * step).toFixed(2));
const pad = (n) => String(n).padStart(2, '0');
// zaman damgası -> cihazın yerel günü ve saati
const local = (iso) => { const d = new Date(iso); return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, hour: d.getHours() }; };
const stale = (s) => !s.fetched || (Date.now() > (s.expires || 0) && Date.now() - s.fetched > 30 * 60000);
const visible = () => ['', 'home', 'weather'].includes(location.hash.replace(/^#\//, '').split('/')[0]);

async function refresh(force) {
  const s = get();
  if (busy || s.lat === undefined || !navigator.onLine || !Plans.allows('weather')) return;
  if (!force && (!stale(s) || Date.now() - lastTry < 5 * 60000)) return;
  busy = true; lastTry = Date.now(); error = '';
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await fetch(`${API}?lat=${s.lat}&lon=${s.lon}`, { signal: ctl.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const days = D.weatherDays((await res.json()).properties.timeseries, local).slice(0, 7);
    const now = get();
    // istek sürerken konum değiştiyse eski yanıt yazılmaz
    if (now.lat === s.lat && now.lon === s.lon) put({ ...now, days, fetched: Date.now(), expires: Date.parse(res.headers.get('Expires')) || 0 });
  } catch (e) { console.warn(e); error = t('weatherFail'); } finally {
    clearTimeout(timer); busy = false;
    if (!document.querySelector('.overlay') && visible()) App.render();
  }
}
function setPlace(lat, lon) {
  put({ lat: snap(lat, 0.02), lon: snap(lon, 0.04) }); lastTry = 0;
  App.render(); refresh(true);
}
function locate() {
  if (!navigator.geolocation) return toast(t('locationFail'));
  navigator.geolocation.getCurrentPosition((p) => setPlace(p.coords.latitude, p.coords.longitude), () => toast(t('locationFail')), { enableHighAccuracy: false, timeout: 20000, maximumAge: 600000 });
}
function manual() {
  formSheet({ title: t('location'), values: get(), fields: [{ k: 'lat', label: t('latitude'), req: true }, { k: 'lon', label: t('longitude'), req: true }],
    onSave(d) {
      const num = (v) => Number(String(v).trim().replace(',', '.'));
      const lat = num(d.lat), lon = num(d.lon);
      if (!(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) throw new Error(t('locationBad'));
      setPlace(lat, lon);
    } });
}
const upcoming = (s) => (s.days || []).filter((d) => d.date >= D.today());
const warnings = (d) => [d.heat ? badge(t('heatRisk'), 'bad') : null, d.frost ? badge(t('frostRisk'), 'info') : null];
const temps = (d) => `${fmtNum(d.min, 0)}° / ${fmtNum(d.max, 0)}°`;
const dayName = (date) => new Intl.DateTimeFormat(I18N.locale, { weekday: 'short', timeZone: 'UTC' }).format(new Date(date + 'T00:00:00Z'));

function card() {
  const s = get();
  if (s.lat === undefined || !Plans.allows('weather')) return null;
  setTimeout(() => refresh());
  const days = upcoming(s).slice(0, 3);
  if (!days.length) return null;
  const risk = days.slice(0, 2);
  return el('button.card.wcard', { type: 'button', id: 'weather-card', onclick: () => App.go('weather') },
    el('div.wdays', days.map((d) => el('div', el('small', d.date === D.today() ? t('today') : dayName(d.date)), icon(SKY[d.sky][0]), el('b', temps(d))))),
    el('div.row', risk.some((d) => d.heat) ? badge(t('heatRisk'), 'bad') : null, risk.some((d) => d.frost) ? badge(t('frostRisk'), 'info') : null));
}
function view() {
  if (!Plans.allows('weather')) return [Plans.notice('weather')];
  const s = get(), has = s.lat !== undefined;
  if (has) setTimeout(() => refresh());
  const days = upcoming(s);
  return [error ? el('p.error', error) : null,
    has ? (days.length ? days.map((d) => el('section.card.wrow', icon(SKY[d.sky][0]),
      el('div.grow', el('strong', `${d.date === D.today() ? t('today') : dayName(d.date)} · ${fmtDate(d.date)}`), el('small', [t(SKY[d.sky][1]), `${t('rainAmount')}: ${fmtNum(d.rain)} mm`, `${t('wind')}: ${fmtNum(d.wind)} m/s`, d.thi === null ? '' : `THI ${fmtNum(d.thi, 0)}`].filter(Boolean).join(' · ')), el('div.row', warnings(d))), el('b', temps(d))))
      : el('p.empty', navigator.onLine ? t('loading') : t('offline'))) : el('p.empty', t('weatherSetup')),
    days.some((d) => d.heat) ? el('p.warnbox', t('heatAdvice')) : null,
    days.some((d) => d.frost) ? el('p.warnbox', t('frostAdvice')) : null,
    el('div.row', button(t('useLocation'), locate, '', 'pin'), button(t('enterLocation'), manual, 'ghost'), has ? button(t('refresh'), () => refresh(true), 'ghost', 'sync') : null,
      has ? button(t('removeLocation'), () => { localStorage.removeItem(KEY); App.render(); }, 'ghost danger') : null),
    has ? el('p.hint', `${s.lat}, ${s.lon}${s.fetched ? ' · ' + t('updated') + ': ' + new Date(s.fetched).toLocaleString(I18N.locale) : ''}`) : null,
    el('p.hint', t('weatherPrivacy')),
    el('p.hint', el('a', { href: 'https://api.met.no/', target: '_blank', rel: 'noopener' }, 'MET Norway'), ' · CC BY 4.0')];
}

Hooks.routes.weather = [view, 'weather'];
Hooks.homeCards.push(card);

window.Weather = { refresh, setPlace, card };
})();
