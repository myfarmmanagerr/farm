// Saf iş kuralları: tarih, süreler, görevler, akrabalık, yetkiler. DOM kullanmaz.
(function (g) {
const DAY = 86400000;
const pad = (n) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const toMs = (iso) => Date.parse(iso + 'T00:00:00Z');
const addDays = (iso, n) => new Date(toMs(iso) + n * DAY).toISOString().slice(0, 10);
const diffDays = (a, b) => Math.round((toMs(b) - toMs(a)) / DAY);
const validDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(toMs(s)) && new Date(toMs(s)).toISOString().slice(0, 10) === s;
// büyük/küçük harf ve I-ı-İ-i farkı gözetmeden karşılaştırma
const fold = (s) => String(s || '').toLocaleLowerCase('tr').replace(/ı/g, 'i');
const sum = (arr, f) => arr.reduce((a, x) => a + (Number(f(x)) || 0), 0);

const DEFAULTS = {
  durations: {
    cattle: { gestation: 283, pregCheck: 35, dryOff: 60, wean: 75, cycle: 21, adultM: 15 },
    sheep: { gestation: 150, pregCheck: 45, dryOff: 60, wean: 75, cycle: 17, adultM: 8 },
    goat: { gestation: 150, pregCheck: 45, dryOff: 60, wean: 75, cycle: 21, adultM: 8 }
  },
  stay: { quarantine: 21, maternity: 14, pasture: 21 },
  breeds: {
    cattle: ['Holstein', 'Simmental', 'Montofon', 'Yerli Kara', 'Jersey', 'Angus', 'Hereford', 'Charolais', 'Limousin', 'Sahiwal', 'Gir', 'Brahman'],
    sheep: ['Akkaraman', 'Morkaraman', 'Merinos', 'İvesi', 'Kıvırcık', 'Suffolk', 'Dorper', 'Texel'],
    goat: ['Saanen', 'Kıl Keçisi', 'Halep', 'Ankara Keçisi', 'Alpine', 'Boer', 'Toggenburg', 'Beetal', 'Jamnapari']
  },
  colors: ['colWhite', 'colBlack', 'colBrown', 'colSpotted', 'colYellow', 'colGrey'] // çeviri anahtarları
};

// eşitlenen ve yedeklenen kayıt türleri
const TYPES = ['settings', 'animal', 'herd', 'paddock', 'move', 'weight', 'milk', 'health', 'plan', 'mating', 'birth', 'feed', 'stock', 'stockin', 'txn', 'task', 'photo', 'trait', 'gtest', 'bplan', 'breed', 'cfield', 'cmodule', 'centry', 'rx', 'staff', 'shift', 'leave', 'care', 'job', 'jobdone', 'party', 'deal', 'pay', 'qurban'];

// ---- ırklar ----
// Her ırk türüne göre ayrı tutulur. Ekleme ve silme "breed" kaydıdır; silinen ırk hayvan kayıtlarında yazılı kalır.
const breedId = (species, name) => `breed:${species}:${fold(name).trim()}`;
function breedList(db, species) {
  const out = new Map((DEFAULTS.breeds[species] || []).map((n) => [fold(n), n]));
  const builtIn = new Set(Object.values(DEFAULTS.breeds).flat().map(fold));
  for (const n of db.get('settings')?.breeds || []) if (!builtIn.has(fold(n))) out.set(fold(n), n); // eski sürümde elle yazılanlar
  for (const b of db.all('breed')) {
    if (b.species !== species || typeof b.name !== 'string') continue; // bozuk eşitlenmiş kayıt listeyi bozmasın
    if (b.removed) out.delete(fold(b.name)); else out.set(fold(b.name), b.name);
  }
  return [...out.values()].sort((a, b) => a.localeCompare(b));
}

const PERMS = {
  owner: null, // her şey
  worker: { animal: 'cu', herd: '', paddock: '', health: 'cu', weight: 'cu', milk: 'cu', feed: 'cu', stockin: 'c', move: 'c', task: 'cu', plan: 'cu', mating: 'cu', birth: 'c', photo: 'c', trait: 'c', breed: 'cu', centry: 'cu', rx: '', care: 'cu', jobdone: 'cu' },
  vet: { animal: 'cu', health: 'cu', weight: 'c', move: 'c', task: 'cu', plan: 'cu', mating: 'cu', birth: 'cu', photo: 'c', trait: 'c', gtest: 'cu', breed: 'cu', centry: 'cu', rx: 'cu', care: 'cu', jobdone: 'cu' }
};
// izin ve rapor kayıtları (sağlık bilgisi içerebilir) yalnız sahibe gider
const money3 = ['txn', 'leave', 'party', 'deal', 'pay', 'qurban']; // yalnız işletme sahibine
const HIDDEN = { worker: money3, vet: money3 };
const can = (role, type, op) => role === 'owner' || !!(PERMS[role] && (PERMS[role][type] || '').includes(op));

// --- Soy ağacı ve Wright akrabalığı ---
function kinshipCalc(byId) {
  const depthMemo = new Map(), memo = new Map();
  const parent = (id, key) => { const a = byId(id); const p = a && a[key]; return p && byId(p) ? p : null; };
  const depth = (id, seen = new Set()) => {
    if (!id) return 0;
    if (depthMemo.has(id)) return depthMemo.get(id);
    if (seen.has(id)) return 0; // hatalı döngüye karşı
    seen.add(id);
    const d = 1 + Math.max(depth(parent(id, 'motherId'), seen), depth(parent(id, 'fatherId'), seen));
    seen.delete(id); depthMemo.set(id, d); return d;
  };
  const phi = (a, b, guard = 0) => {
    if (!a || !b || guard > 60) return 0;
    const key = a < b ? a + '|' + b : b + '|' + a;
    if (memo.has(key)) return memo.get(key);
    let v;
    if (a === b) v = 0.5 * (1 + phi(parent(a, 'motherId'), parent(a, 'fatherId'), guard + 1));
    else {
      const [x, y] = depth(a) >= depth(b) ? [a, b] : [b, a]; // genç olanı aç
      v = 0.5 * (phi(parent(x, 'motherId'), y, guard + 1) + phi(parent(x, 'fatherId'), y, guard + 1));
    }
    memo.set(key, v); return v;
  };
  const inbreeding = (id) => phi(parent(id, 'motherId'), parent(id, 'fatherId'));
  return {
    offspringF: (a, b) => phi(a, b), inbreeding,
    relationship: (a, b) => a === b ? 1 : 2 * phi(a, b) / Math.sqrt((1 + inbreeding(a)) * (1 + inbreeding(b))),
    label(a, b) {
      if (a === b) return 'relSelf';
      const A = byId(a), B = byId(b);
      const ps = (x) => [parent(x, 'motherId'), parent(x, 'fatherId')].filter(Boolean);
      if (ps(a).includes(b) || ps(b).includes(a)) return 'relParent';
      const m = A.motherId && A.motherId === B.motherId, f = A.fatherId && A.fatherId === B.fatherId;
      if (m && f) return 'relFull';
      if (m || f) return 'relHalf';
      if (ps(a).some((p) => ps(p).includes(b)) || ps(b).some((p) => ps(p).includes(a))) return 'relGrand';
      return phi(a, b) > 0 ? 'relOther' : 'relNone';
    }
  };
}

function ageText(birth, ref, units) {
  if (!birth) return '';
  const d = diffDays(birth, ref || today());
  if (d < 0) return '';
  if (d < 90) return `${d} ${units[0]}`;
  if (d < 730) return `${Math.floor(d / 30.44)} ${units[1]}`;
  return `${(d / 365.25).toFixed(1)} ${units[2]}`;
}

// db: all(type), get(id)
function stockOnHand(db, item) {
  return (Number(item.opening) || 0)
    + sum(db.all('stockin').filter((x) => x.stockId === item.id), (x) => x.qty)
    - sum(db.all('feed').filter((x) => x.stockId === item.id), (x) => x.qty)
    - sum(db.all('health').filter((x) => x.drugId === item.id), (x) => x.qty);
}

function withdrawals(db, ref = today()) {
  const map = new Map();
  for (const h of db.all('health')) {
    for (const [key, out] of [['meatDays', 'meat'], ['milkDays', 'milk']]) {
      const n = Number(h[key]);
      if (!n || !h.date || h.date > ref) continue;
      // birden çok gün süren tedavide süre son doz gününden başlar
      const until = addDays(h.date, n + Math.max(0, (Number(h.courseDays) || 1) - 1));
      if (until < ref) continue;
      const cur = map.get(h.animalId) || {};
      if (!cur[out] || cur[out] < until) cur[out] = until;
      map.set(h.animalId, cur);
    }
  }
  return map;
}

// Takvim görevleri: kayıtlardan kendiliğinden üretilir.
function buildTasks(db, durations, opts = {}) {
  const out = [];
  const act = (id) => { const a = db.get(id); return a && a.status === 'active' ? a : null; };
  const push = (kind, date, extra) => date && out.push({ kind, date, ...extra });
  for (const m of db.all('mating')) {
    const a = act(m.femaleId); if (!a) continue;
    const d = durations[a.species];
    if (m.status === 'open') {
      push('heatCheck', addDays(m.date, d.cycle), { animalId: a.id, ref: m.id, soft: true });
      push('pregCheck', addDays(m.date, d.pregCheck), { animalId: a.id, ref: m.id });
    }
    if (m.status === 'open' || m.status === 'pregnant') {
      if (m.status === 'pregnant' && !m.driedOff) push('dryOff', addDays(m.dueDate, -d.dryOff), { animalId: a.id, ref: m.id });
      push('birth', m.dueDate, { animalId: a.id, ref: m.id });
    }
  }
  for (const h of db.all('health')) if (h.nextDate && !h.nextDone && act(h.animalId)) push('health', h.nextDate, { animalId: h.animalId, ref: h.id, text: h.drug || '' });
  for (const p of db.all('plan')) if (!p.done) push('vaccine', p.date, { ref: p.id, text: p.name, herdId: p.herdId, species: p.species });
  const now = today();
  const care = new Set(db.all('care').filter((c) => c.kind === 'colostrum').map((c) => c.animalId));
  for (const a of db.all('animal')) {
    if (a.status === 'active' && validDate(a.birthDate) && !care.has(a.id) && diffDays(a.birthDate, now) >= 0 && diffDays(a.birthDate, now) <= 2) push('colostrum', a.birthDate, { animalId: a.id, ref: a.id });
    if (a.status !== 'active' || !a.birthDate || a.weaned) continue;
    const w = addDays(a.birthDate, durations[a.species].wean);
    if (diffDays(w, now) <= 14) push('weaning', w, { animalId: a.id, ref: a.id });
  }
  for (const k of db.all('task')) if (!k.done) push('task', k.date, { ref: k.id, text: k.title, animalId: k.animalId });
  for (const j of jobList(db)) if (j.repeat === 'once' && j.active !== false && !jobDone(db, j, j.date)) push('job', j.date, { ref: j.id, text: j.title });
  // vadeli satış ve alımlar: yalnız cari hesabı görebilen kullanıcıya
  if (opts.accounts) for (const p of db.all('party')) {
    const acc = partyAccount(db, p.id);
    for (const d of acc.deals) if (acc.open[d.id] > 0 && validDate(d.due)) push(d.dir === 'sale' ? 'collectDue' : 'payDue', d.due, { ref: p.id, text: p.name, amount: acc.open[d.id] });
  }
  // "yumuşak" hatırlatmalar bir hafta sonra kendiliğinden düşer
  return out.filter((x) => !(x.soft && diffDays(x.date, now) > 7)).sort((a, b) => a.date.localeCompare(b.date));
}

// okutulan kodu hayvana bağlar: aynı küpe -> aynı rakamlar -> tek eşleşen son rakamlar (en az 6)
function matchTag(animals, code) {
  const q = fold(code).trim();
  if (!q) return null;
  const one = (list) => (list.length === 1 ? list[0] : list.filter((a) => a.status === 'active').length === 1 ? list.find((a) => a.status === 'active') : null);
  const exact = animals.filter((a) => fold(a.tag).trim() === q);
  if (exact.length) return one(exact) || exact[0];
  const digits = (s) => String(s).replace(/\D/g, '');
  const d = digits(q);
  // işletme küpe numarası yalnız tam eşleşmeyle bulunur
  const own = animals.filter((a) => a.farmTag && fold(a.farmTag).trim() === q);
  if (own.length) return one(own) || own[0];
  if (d.length < 4) return null;
  const same = animals.filter((a) => digits(a.tag) === d);
  if (same.length) return one(same);
  if (d.length < 6) return null;
  return one(animals.filter((a) => { const x = digits(a.tag); return x.length >= 6 && (x.endsWith(d) || d.endsWith(x)); }));
}

// MET Norway saatlik dizisini günlere indirger. local(iso) -> {date, hour}
// THI (sıcaklık-nem indeksi) 72 ve üstü sığırda sıcaklık stresi sayılır.
function weatherDays(series, local) {
  const days = new Map();
  for (const s of series || []) {
    const x = s.data?.instant?.details;
    if (!x || typeof x.air_temperature !== 'number') continue;
    const { date, hour } = local(s.time), temp = x.air_temperature;
    if (!days.has(date)) days.set(date, { date, min: temp, max: temp, rain: 0, wind: 0, thi: null, sky: 'cloud', dist: 99 });
    const d = days.get(date);
    d.min = Math.min(d.min, temp); d.max = Math.max(d.max, temp); d.wind = Math.max(d.wind, x.wind_speed || 0);
    if (typeof x.relative_humidity === 'number') { const thi = 0.8 * temp + (x.relative_humidity / 100) * (temp - 14.4) + 46.4; d.thi = d.thi === null ? thi : Math.max(d.thi, thi); }
    const span = s.data.next_1_hours || s.data.next_6_hours;
    d.rain += span?.details?.precipitation_amount || 0;
    const code = (s.data.next_6_hours || s.data.next_1_hours || s.data.next_12_hours)?.summary?.symbol_code;
    if (code && Math.abs(hour - 12) < d.dist) {
      d.dist = Math.abs(hour - 12);
      d.sky = /snow|sleet/.test(code) ? 'snow' : /rain|thunder/.test(code) ? 'rain' : /fog/.test(code) ? 'fog' : /partlycloudy|fair/.test(code) ? 'partly' : /clearsky/.test(code) ? 'sun' : 'cloud';
    }
  }
  return [...days.values()].map(({ dist, ...d }) => ({ ...d, rain: Math.round(d.rain * 10) / 10, heat: d.thi !== null && d.thi >= 72, frost: d.min <= 0 }));
}

function daysInPaddock(db, animal, ref = today()) {
  const moves = db.all('move').filter((m) => m.animalId === animal.id && m.to === animal.paddockId).sort((a, b) => b.date.localeCompare(a.date) || b.u - a.u);
  return moves.length ? Math.max(0, diffDays(moves[0].date, ref)) : null;
}

function paddockStatus(db, stay) {
  const list = db.all('paddock').map((p) => {
    const inside = db.all('animal').filter((a) => a.paddockId === p.id && a.status === 'active');
    const cap = Number(p.capacity) || 0;
    const limit = stay[p.kind];
    const late = limit ? inside.filter((a) => (daysInPaddock(db, a) || 0) > limit) : [];
    return { p, inside, cap, rate: cap ? inside.length / cap : null, over: cap > 0 && inside.length > cap, late, limit };
  });
  const free = (x) => (x.cap ? x.cap - x.inside.length : Infinity);
  const suggestions = [];
  for (const x of list) {
    const needsRotate = x.p.kind === 'pasture' && x.late.length;
    const excess = x.over ? x.inside.length - x.cap : 0;
    if (!needsRotate && !excess) continue;
    const need = excess || x.late.length;
    const target = list.filter((y) => y !== x && y.p.kind === x.p.kind && free(y) >= need && !y.late.length && !y.over)
      .sort((a, b) => a.inside.length - b.inside.length)[0];
    suggestions.push({ from: x, to: target || null, n: need, why: excess ? 'overcrowded' : 'overstay' });
  }
  return { list, suggestions };
}

function pairSuggestions(db, target, durations) {
  const k = kinshipCalc((id) => db.get(id));
  const now = today();
  return db.all('animal')
    .filter((c) => c.status === 'active' && c.species === target.species && c.sex !== target.sex)
    .map((c) => {
      const f = k.offspringF(target.id, c.id);
      const months = c.birthDate ? diffDays(c.birthDate, now) / 30.44 : null;
      if (months !== null && months < durations[c.species].adultM) return null;
      let score = 100 - Math.min(80, f * 320);
      if (target.breed && c.breed !== target.breed) score -= 12;
      if (months === null) score -= 8; else if (months > 96) score -= 10;
      return { c, f, months, score: Math.max(0, Math.round(score)) };
    })
    .filter(Boolean).sort((a, b) => b.score - a.score || a.f - b.f);
}

// ---- personel ve vardiya ----
const SHIFT_PRESETS = { 2: [['06:00', '14:00'], ['14:00', '22:00']], 3: [['06:00', '14:00'], ['14:00', '22:00'], ['22:00', '06:00']] };
const LEAVE_KINDS = ['annual', 'sick', 'excuse', 'unpaid', 'other'];
const validTime = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const minutes = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
const grossMinutes = (s) => ((minutes(s.end) - minutes(s.start) + 1440) % 1440) || 1440; // gece vardiyası ertesi güne taşar
const netHours = (s) => Math.max(0, grossMinutes(s) - (Number(s.brk) || 0)) / 60;
const num = (v, d) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) || Number(v) < 0 ? d : Number(v));
// ayar bozuk ya da yoksa hazır 3 vardiya
function shiftConfig(settings) {
  const c = settings?.staffCfg || {};
  const ok = Array.isArray(c.shifts) && [2, 3].includes(c.shifts.length) && c.shifts.every((s) => s && validTime(s.start) && validTime(s.end));
  const shifts = (ok ? c.shifts : SHIFT_PRESETS[3].map(([start, end]) => ({ start, end }))).map((s, i) => ({ id: 's' + (i + 1), name: typeof s.name === 'string' ? s.name : '', start: s.start, end: s.end, brk: num(s.brk, 60), min: num(s.min, 1) }));
  return { shifts, minRest: num(c.minRest, 11), maxWeek: num(c.maxWeek, 45) };
}
const weekday = (iso) => new Date(toMs(iso)).getUTCDay(); // 0 pazar
const weekStart = (iso) => addDays(iso, -((weekday(iso) + 6) % 7)); // pazartesi
const offDay = (staff, date) => Array.isArray(staff.off) && staff.off.includes(weekday(date));
const shiftKey = (staffId, date) => `shift:${staffId}:${date}`;
const staffList = (db) => db.all('staff').filter((s) => typeof s.name === 'string').sort((a, b) => a.name.localeCompare(b.name));
// bozuk ya da bir yılı aşan kayıtlar hesaplara girmez
const leaveList = (db) => db.all('leave').filter((l) => validDate(l.from) && validDate(l.to) && l.from <= l.to && diffDays(l.from, l.to) <= 365);
const leaveOn = (db, staffId, date) => leaveList(db).find((l) => l.staffId === staffId && l.from <= date && date <= l.to) || null;
const dates = (from, to) => { const out = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; };
// [from, to] aralığına düşen izin günü; yıllık izinde hafta tatili sayılmaz, elle yazılan gün sayısı önceliklidir
function leaveCount(leave, staff, from = leave.from, to = leave.to) {
  const a = leave.from > from ? leave.from : from, b = leave.to < to ? leave.to : to;
  if (a > b) return 0;
  const count = (x, y) => dates(x, y).filter((d) => leave.kind !== 'annual' || !offDay(staff, d)).length;
  const manual = leave.days === '' || leave.days === undefined || leave.days === null ? NaN : Number(leave.days);
  if (!Number.isFinite(manual)) return count(a, b);
  if (a === leave.from && b === leave.to) return manual;
  // aralık kaydın bir bölümünü kapsıyorsa elle yazılan sayı orantılı bölünür
  const all = count(leave.from, leave.to);
  return all ? Math.round(manual * count(a, b) / all * 2) / 2 : 0;
}
// o gün fiilen çalışılan vardiya (izinliyse yok)
function workShift(db, cfg, staffId, date) {
  if (leaveOn(db, staffId, date)) return null;
  const r = db.get(shiftKey(staffId, date));
  return (r && cfg.shifts.find((s) => s.id === r.shift)) || null;
}
// ardışık iki günün vardiyaları arasındaki dinlenme süresi (saat)
const restHours = (first, next) => (1440 + minutes(next.start) - minutes(first.start) - grossMinutes(first)) / 60;
function weekIssues(db, cfg, people, monday) {
  const week = dates(monday, addDays(monday, 6)), counts = {}, rest = [], over = [];
  for (const d of week) counts[d] = Object.fromEntries(cfg.shifts.map((s) => [s.id, 0]));
  for (const p of people) {
    let total = 0;
    for (const d of week) {
      const s = workShift(db, cfg, p.id, d);
      if (!leaveOn(db, p.id, d)) total += Number(db.get(shiftKey(p.id, d))?.extra) || 0;
      if (!s) continue;
      counts[d][s.id]++; total += netHours(s);
      const before = workShift(db, cfg, p.id, addDays(d, -1));
      if (before && restHours(before, s) < cfg.minRest) rest.push({ staff: p, date: d, hours: restHours(before, s) });
    }
    // haftanın son günü ile sonraki pazartesi
    const last = workShift(db, cfg, p.id, week[6]), after = workShift(db, cfg, p.id, addDays(monday, 7));
    if (last && after && restHours(last, after) < cfg.minRest) rest.push({ staff: p, date: addDays(monday, 7), hours: restHours(last, after) });
    if (cfg.maxWeek && total > cfg.maxWeek) over.push({ staff: p, hours: total });
  }
  return { week, counts, rest, over };
}
// Haftayı doldurur. Sabit tercihliler kendi vardiyasına, dönüşümlüler haftalık sırayla (sabah → akşam → gece)
// ve en az personel sayısına en uzak vardiyaya yazılır. Dinlenme süresini bozacak gün boş bırakılır.
function autoRoster(db, cfg, people, monday, overwrite) {
  const week = dates(monday, addDays(monday, 6)), n = cfg.shifts.length;
  const planned = new Map(), put = [], remove = [];
  let filled = 0, skipped = 0;
  const inWeek = (d) => d >= week[0] && d <= week[6];
  const works = (p, d) => (!p.start || d >= p.start) && !leaveOn(db, p.id, d);
  // elle girilmiş geçerli hücre (üzerine yazılmayacaksa korunur)
  const kept = (p, d) => { const r = db.get(shiftKey(p.id, d)); return !overwrite && r && (r.shift === 'off' || cfg.shifts.some((s) => s.id === r.shift)) ? r : null; };
  const at = (p, d) => {
    if (!inWeek(d) || kept(p, d)) return workShift(db, cfg, p.id, d);
    return planned.get(shiftKey(p.id, d)) || null;
  };
  const clash = (p, d, s) => {
    const before = at(p, addDays(d, -1)), after = inWeek(addDays(d, 1)) && !kept(p, addDays(d, 1)) ? null : workShift(db, cfg, p.id, addDays(d, 1));
    return (!!before && restHours(before, s) < cfg.minRest) || (!!after && restHours(s, after) < cfg.minRest);
  };
  const active = people.filter((p) => p.active !== false);
  const fixed = (p) => cfg.shifts.findIndex((s) => s.id === p.pref);
  const fill = cfg.shifts.map(() => 0);
  // dönüşümlülerin geçebileceği vardiyalar: ilk iş gününde dinlenme süresini bozanlar "blocked"
  const info = new Map(active.map((p) => {
    const first = week.find((d) => works(p, d) && !offDay(p, d) && !kept(p, d));
    return [p, cfg.shifts.map((s) => (first && clash(p, first, s) ? 1 : 0))];
  }));
  const free = (p) => info.get(p).filter((x) => !x).length;
  // önce sabit tercihliler, sonra seçeneği en az olanlar: kısıtlı olan yerini alır, diğerleri boşluğu doldurur
  const order = [...active.filter((p) => fixed(p) >= 0), ...active.filter((p) => fixed(p) < 0).sort((a, b) => free(a) - free(b))];
  for (const p of order) {
    const days = week.filter((d) => works(p, d));
    if (!days.length) continue;
    let pick = fixed(p);
    if (pick < 0) {
      const seen = cfg.shifts.map(() => 0);
      for (let i = 1; i <= 7; i++) { const s = workShift(db, cfg, p.id, addDays(monday, -i)); if (s) seen[cfg.shifts.indexOf(s)]++; }
      const prev = Math.max(...seen) ? seen.indexOf(Math.max(...seen)) : -1, want = prev < 0 ? -1 : (prev + 1) % n;
      const blocked = info.get(p), score = (i) => (cfg.shifts[i].min ? fill[i] / cfg.shifts[i].min : 100 + fill[i]);
      pick = cfg.shifts.map((s, i) => i).sort((a, b) => blocked[a] - blocked[b] || score(a) - score(b) || (b === want) - (a === want) || a - b)[0];
    }
    fill[pick]++;
    for (const d of days) {
      if (kept(p, d)) continue;
      const id = shiftKey(p.id, d), old = db.get(id), s = cfg.shifts[pick];
      const rec = { ...old, id, t: 'shift', staffId: p.id, date: d, del: 0 };
      if (offDay(p, d)) { if (old?.shift !== 'off') { put.push({ ...rec, shift: 'off' }); filled++; } continue; }
      if (clash(p, d, s)) {
        skipped++;
        // fazla mesai yazılıysa hücre silinmez, yalnız vardiyası boşalır
        if (old && Number(old.extra)) put.push({ ...rec, shift: '' }); else if (old) remove.push(id);
        continue;
      }
      planned.set(id, s);
      if (old?.shift !== s.id) { put.push({ ...rec, shift: s.id }); filled++; }
    }
  }
  return { put, remove, filled, skipped };
}
// İzin kaydedilince o günlerin vardiyası "görevde değil" olur; izin değişir ya da silinirse eski vardiya geri gelir.
// old: değişmeden önceki kayıt, next: yeni kayıt (silmede null). Yazılacak vardiya kayıtlarını döndürür.
function leaveMarks(db, old, next) {
  const out = new Map();
  if (old) {
    for (const r of db.all('shift')) {
      if (r.leaveId !== old.id) continue;
      const { leaveId, was, ...rest } = r;
      out.set(r.id, was || Number(r.extra) ? { ...rest, shift: was || '' } : { id: r.id, t: 'shift', del: 1 });
    }
  }
  if (next) {
    for (const date of dates(next.from, next.to)) {
      const id = shiftKey(next.staffId, date);
      let base = out.get(id) || db.get(id);
      if (base?.del) base = null;
      const was = base ? (base.shift === 'away' ? base.was : base.shift) || '' : '';
      out.set(id, { ...base, id, t: 'shift', staffId: next.staffId, date, shift: 'away', was, leaveId: next.id, del: 0 });
    }
  }
  return [...out.values()];
}
function staffSummary(db, cfg, staff, from, to) {
  const out = { days: 0, hours: 0, extra: 0, annual: 0, sick: 0, other: 0 };
  for (const d of dates(from, to)) {
    if (leaveOn(db, staff.id, d)) continue;
    const s = workShift(db, cfg, staff.id, d), extra = Number(db.get(shiftKey(staff.id, d))?.extra) || 0;
    if (s) { out.days++; out.hours += netHours(s); }
    out.extra += extra; out.hours += extra;
  }
  for (const l of leaveList(db)) if (l.staffId === staff.id) out[l.kind === 'annual' || l.kind === 'sick' ? l.kind : 'other'] += leaveCount(l, staff, from, to);
  const year = from.slice(0, 4);
  const used = sum(leaveList(db).filter((l) => l.staffId === staff.id && l.kind === 'annual'), (l) => leaveCount(l, staff, year + '-01-01', year + '-12-31'));
  out.left = num(staff.allow, 14) - used;
  return out;
}

// ---- yavru takibi (buzağı, kuzu, oğlak) ----
const CARE_KINDS = ['colostrum', 'navel', 'scours', 'pneumonia', 'other'];
function youngConfig(settings) {
  const c = settings?.youngCfg || {};
  const pos = (v, d) => (Number(v) > 0 ? Number(v) : d);
  return { days: pos(c.days, 180), colostrumHours: pos(c.colostrumHours, 6) };
}
const careOf = (db, animalId) => db.all('care').filter((c) => c.animalId === animalId && validDate(c.date)).sort((a, b) => b.date.localeCompare(a.date));
// ağız sütü durumu: ok, late (geç verildi), wait (yeni doğan, kayıt bekleniyor), none
function colostrumState(db, cfg, a, now = today()) {
  const l = careOf(db, a.id).filter((c) => c.kind === 'colostrum');
  if (l.length) {
    const hours = l.map((c) => (c.hours === '' || c.hours === undefined || c.hours === null ? NaN : Number(c.hours))).filter(Number.isFinite);
    return hours.length && Math.min(...hours) > cfg.colostrumHours ? 'late' : 'ok';
  }
  return diffDays(a.birthDate, now) <= 2 ? 'wait' : 'none';
}
// günlük canlı ağırlık artışı (gram): doğum ağırlığı ile tartımların ilki ve sonuncusu
function dailyGain(db, a) {
  const points = db.all('weight').filter((w) => w.animalId === a.id && validDate(w.date) && Number(w.kg) > 0).map((w) => [w.date, Number(w.kg)]);
  if (Number(a.birthWeight) > 0 && validDate(a.birthDate)) points.push([a.birthDate, Number(a.birthWeight)]);
  points.sort((x, y) => x[0].localeCompare(y[0]));
  if (points.length < 2) return null;
  const [d1, k1] = points[0], [d2, k2] = points[points.length - 1], days = diffDays(d1, d2);
  return days > 0 ? Math.round((k2 - k1) / days * 1000) : null;
}
const ageDays = (a, now = today()) => (validDate(a.birthDate) ? diffDays(a.birthDate, now) : null);
function youngList(db, cfg, now = today()) {
  return db.all('animal').filter((a) => { const d = ageDays(a, now); return a.status === 'active' && d !== null && d >= 0 && d <= cfg.days; })
    .sort((a, b) => b.birthDate.localeCompare(a.birthDate) || String(a.tag).localeCompare(String(b.tag)));
}
const recentlyIll = (db, a, now = today()) => careOf(db, a.id).some((c) => (c.kind === 'scours' || c.kind === 'pneumonia') && diffDays(c.date, now) >= 0 && diffDays(c.date, now) <= 7);
// son 12 ayda doğanlar: canlı, ölü doğan, yavruyken ölen, ağız sütü ve kilo artışı
function youngStats(db, cfg, now = today()) {
  const since = addDays(now, -365);
  const born = db.all('animal').filter((a) => validDate(a.birthDate) && a.birthDate > since && a.birthDate <= now);
  const stillborn = sum(db.all('birth').filter((b) => validDate(b.date) && b.date > since && b.date <= now), (b) => Number(b.stillborn) || 0);
  const died = born.filter((a) => a.status === 'dead' && validDate(a.statusDate) && diffDays(a.birthDate, a.statusDate) <= cfg.days);
  const states = born.map((a) => colostrumState(db, cfg, a, now)).filter((s) => s !== 'wait');
  const tracked = born.some((a) => careOf(db, a.id).some((c) => c.kind === 'colostrum'));
  const gains = {};
  for (const a of born) { const g = dailyGain(db, a); if (g !== null) (gains[a.species] = gains[a.species] || []).push(g); }
  const total = born.length + stillborn;
  return {
    born: born.length, stillborn, died, lossRate: total ? (died.length + stillborn) / total : null,
    colostrumRate: tracked && states.length ? states.filter((s) => s === 'ok').length / states.length : null,
    gains: Object.fromEntries(Object.entries(gains).map(([k, v]) => [k, Math.round(sum(v, (x) => x) / v.length)]))
  };
}

// ---- görev dağılımı ----
const REPEATS = ['once', 'daily', 'weekly'];
const jobKey = (jobId, date) => `jobdone:${jobId}:${date}`;
const jobList = (db) => db.all('job').filter((j) => typeof j.title === 'string' && validDate(j.date));
function jobFalls(job, date) {
  if (date < job.date) return false;
  if (job.repeat === 'daily') return true;
  if (job.repeat === 'weekly') return Array.isArray(job.days) && job.days.includes(weekday(date));
  return date === job.date;
}
const jobDone = (db, job, date) => { const r = db.get(jobKey(job.id, date)); return r && r.done ? r : null; };
// O günün işleri. Bir kezlik, yapılmamış eski işler bugünün listesine "gecikmiş" olarak eklenir.
function jobsOn(db, date, now = today()) {
  const out = [];
  for (const job of jobList(db)) {
    if (job.active === false) continue;
    if (jobFalls(job, date)) out.push({ job, date, done: jobDone(db, job, date), late: false });
    else if (job.repeat === 'once' && date === now && job.date < now && !jobDone(db, job, job.date)) out.push({ job, date: job.date, done: null, late: true });
  }
  return out.sort((a, b) => String(a.job.shift || 's9').localeCompare(String(b.job.shift || 's9')) || a.job.title.localeCompare(b.job.title));
}
// işi o gün üstlenebilecekler: atanan kişi ya da vardiyadakiler; away = atanan kişi o gün görevde değil
function jobPeople(db, cfg, job, date) {
  if (job.staffId) {
    const p = db.get(job.staffId), r = db.get(shiftKey(job.staffId, date));
    return { people: p ? [p] : [], away: !!p && (!!leaveOn(db, p.id, date) || r?.shift === 'off' || r?.shift === 'away') };
  }
  if (job.shift) return { people: staffList(db).filter((p) => workShift(db, cfg, p.id, date)?.id === job.shift), away: false };
  return { people: [], away: false };
}
// son n günde yapılması gereken işlerin tamamlanma oranı (bugün dahil)
function jobRate(db, n = 7, now = today()) {
  let all = 0, done = 0;
  for (let i = 0; i < n; i++) {
    const date = addDays(now, -i);
    for (const job of jobList(db)) {
      if (job.active === false || !jobFalls(job, date)) continue;
      all++; if (jobDone(db, job, date)) done++;
    }
  }
  return { all, done, rate: all ? done / all : null };
}

// ---- satış, alım ve cari hesap ----
const cents = (x) => Math.round((Number(x) || 0) * 100);
const byDate = (a, b) => a.date.localeCompare(b.date) || (a.u || 0) - (b.u || 0);
// Bakiye = satış − tahsilat − alım + ödeme (artı: alacağımız, eksi: borcumuz).
// Tahsilatlar satışları, ödemeler alımları en eskiden başlayarak kapatır.
function partyAccount(db, partyId, now = today()) {
  const mine = (type) => db.all(type).filter((x) => x.partyId === partyId && validDate(x.date)).sort(byDate);
  const deals = mine('deal'), pays = mine('pay'), open = {}, tot = {};
  for (const [dir, payDir] of [['sale', 'in'], ['purchase', 'out']]) {
    const list = deals.filter((d) => d.dir === dir), paid = pays.filter((p) => p.dir === payDir);
    let pool = sum(paid, (p) => cents(p.amount));
    tot[dir] = sum(list, (d) => cents(d.total)); tot[payDir] = pool;
    for (const d of list) { const used = Math.min(pool, cents(d.total)); open[d.id] = (cents(d.total) - used) / 100; pool -= used; }
  }
  const rows = [...deals.map((x) => ({ x, date: x.date, u: x.u, change: x.dir === 'sale' ? cents(x.total) : -cents(x.total) })),
    ...pays.map((x) => ({ x, date: x.date, u: x.u, change: x.dir === 'in' ? -cents(x.amount) : cents(x.amount) }))].sort(byDate);
  let run = 0;
  for (const r of rows) { run += r.change; r.change /= 100; r.balance = run / 100; }
  return { deals, pays, open, rows, balance: run / 100, sales: tot.sale / 100, purchases: tot.purchase / 100, received: tot.in / 100, paid: tot.out / 100,
    overdue: deals.filter((d) => open[d.id] > 0 && validDate(d.due) && d.due < now) };
}
function accountsSummary(db, now = today()) {
  const parties = db.all('party').map((p) => ({ p, ...partyAccount(db, p.id, now) }));
  return { parties, receivable: sum(parties, (a) => cents(Math.max(0, a.balance))) / 100, payable: sum(parties, (a) => cents(Math.max(0, -a.balance))) / 100,
    overdue: parties.flatMap((a) => a.overdue.map((d) => ({ party: a.p, deal: d, open: a.open[d.id] }))) };
}


// ---- amaç, yaş sınıfı ve laktasyon ----
const PURPOSES = ['breeding', 'fattening'];
const MONTH = 30.44;
// Yaş sınıfı: büyükbaşta buzağı (0-6 ay), düve (dişi, 6 aydan doğuma/24 aya kadar), dana (erkek, 6-24 ay), inek, boğa.
// Küçükbaşta kuzu/oğlak (0-6 ay), genç (6-12 ay), koyun/koç ya da keçi/teke. Doğum kaydı olan dişi her zaman yetişkindir.
function ageClass(db, a, now = today()) {
  const d = ageDays(a, now), months = d === null || d < 0 ? null : d / MONTH, f = a.sex === 'f';
  const calved = f && db.all('birth').some((b) => b.motherId === a.id && !b.del);
  const cattle = a.species === 'cattle', goat = a.species === 'goat';
  if (months === null) return calved ? (cattle ? 'cow' : goat ? 'doe' : 'ewe') : '';
  if (months < 6) return cattle ? 'calf' : goat ? 'kid' : 'lamb';
  if (cattle) return f ? (calved || months >= 24 ? 'cow' : 'heifer') : (months >= 24 ? 'bull' : 'steer');
  if (months < 12 && !calved) return 'youngSmall';
  return goat ? (f ? 'doe' : 'buck') : (f ? 'ewe' : 'ram');
}
const AGE_CLASSES = ['calf', 'heifer', 'steer', 'cow', 'bull', 'lamb', 'kid', 'youngSmall', 'ewe', 'ram', 'doe', 'buck'];
const LACT_DAYS = { cattle: 305, sheep: 180, goat: 270 };
// Laktasyon: elle seçilmediyse son 14 günde süt kaydı olan ya da süresi dolmamış doğumu olan dişi laktasyondadır.
function lactation(db, a, now = today()) {
  if (a.sex !== 'f' || a.status !== 'active') return null;
  const milk = db.all('milk').filter((m) => m.animalId === a.id && validDate(m.date) && m.date <= now && !m.del);
  const last7 = sum(milk.filter((m) => diffDays(m.date, now) <= 6), (m) => m.liters || 0);
  const births = db.all('birth').filter((b) => b.motherId === a.id && validDate(b.date) && b.date <= now).sort((x, y) => x.date.localeCompare(y.date));
  const lastBirth = births.length ? births[births.length - 1].date : '', dim = lastBirth ? diffDays(lastBirth, now) : null;
  const recentMilk = milk.some((m) => diffDays(m.date, now) <= 14 && (m.liters || 0) > 0);
  const byBirth = dim !== null && dim <= (LACT_DAYS[a.species] || 270);
  const mode = a.lact === 'yes' || a.lact === 'dry' ? a.lact : 'auto';
  const on = mode === 'yes' ? true : mode === 'dry' ? false : (recentMilk || byBirth);
  return { on, mode, lastBirth, dim, births: births.length, avg7: Math.round((last7 / 7) * 10) / 10, total30: Math.round(sum(milk.filter((m) => diffDays(m.date, now) <= 29), (m) => m.liters || 0) * 10) / 10 };
}

g.D = { partyAccount, PURPOSES, AGE_CLASSES, ageClass, lactation, accountsSummary, REPEATS, jobKey, jobList, jobFalls, jobDone, jobsOn, jobPeople, jobRate, CARE_KINDS, youngConfig, careOf, colostrumState, dailyGain, ageDays, youngList, recentlyIll, youngStats, SHIFT_PRESETS, LEAVE_KINDS, validTime, shiftConfig, netHours, weekday, weekStart, offDay, shiftKey, staffList, leaveList, leaveOn, leaveCount, workShift, restHours, weekIssues, autoRoster, leaveMarks, staffSummary, dates, TYPES, breedId, breedList, matchTag, weatherDays, DAY, fold, today, addDays, diffDays, validDate, sum, DEFAULTS, PERMS, HIDDEN, can, kinshipCalc, ageText, stockOnHand, withdrawals, buildTasks, daysInPaddock, paddockStatus, pairSuggestions };
if (typeof module !== 'undefined') module.exports = g.D;
})(typeof window !== 'undefined' ? window : globalThis);
