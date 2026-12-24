// Dil altyapısı. Her dilin metinleri js/lang/<kod>.js dosyasındadır; eksik anahtar İngilizceye düşer.
(function () {
// kod: [kendi adıyla dil, yön, biçimlendirme yereli] — tarihler her dilde miladi takvim ve Latin rakamlarıyla
const LANGS = {
  en: ['English', 'ltr', 'en-GB'],
  zh: ['中文（普通话）', 'ltr', 'zh-CN'],
  hi: ['हिन्दी', 'ltr', 'hi-IN-u-nu-latn'],
  es: ['Español', 'ltr', 'es-ES'],
  ar: ['العربية', 'rtl', 'ar-u-ca-gregory-nu-latn'],
  fr: ['Français', 'ltr', 'fr-FR'],
  bn: ['বাংলা', 'ltr', 'bn-BD-u-ca-gregory-nu-latn'],
  pt: ['Português', 'ltr', 'pt-BR'],
  ru: ['Русский', 'ltr', 'ru-RU'],
  id: ['Bahasa Indonesia', 'ltr', 'id-ID'],
  ur: ['اردو', 'rtl', 'ur-PK-u-ca-gregory-nu-latn'],
  de: ['Deutsch', 'ltr', 'de-DE'],
  ja: ['日本語', 'ltr', 'ja-JP-u-ca-gregory'],
  sw: ['Kiswahili', 'ltr', 'sw-KE'],
  mr: ['मराठी', 'ltr', 'mr-IN-u-nu-latn'],
  te: ['తెలుగు', 'ltr', 'te-IN-u-nu-latn'],
  pnb: ['پنجابی (شاہ مکھی)', 'rtl', 'ur-PK-u-ca-gregory-nu-latn'],
  tr: ['Türkçe', 'ltr', 'tr-TR'],
  ta: ['தமிழ்', 'ltr', 'ta-IN-u-nu-latn'],
  yue: ['廣東話', 'ltr', 'zh-HK'],
  vi: ['Tiếng Việt', 'ltr', 'vi-VN'],
  tl: ['Filipino (Tagalog)', 'ltr', 'fil-PH'],
  wuu: ['吴语（上海话）', 'ltr', 'zh-CN'],
  ko: ['한국어', 'ltr', 'ko-KR'],
  fa: ['فارسی', 'rtl', 'fa-IR-u-ca-gregory-nu-latn']
};
const dict = {};
let lang = 'tr';
// Uygulamanın hazır değerleri (kategori, renk, birim) kayıtta metin olarak durur; ekranda geçerli dile çevrilir.
const TERMS = ['catMilkSale', 'catAnimalSale', 'catSupport', 'catOther', 'catFeed', 'catVet', 'catMed', 'catLabor', 'colWhite', 'colBlack', 'colBrown', 'colSpotted', 'colYellow', 'colGrey', 'unitDose', 'unitPiece'];
let terms = null;
// Türkçe adlı hazır ırkların uluslararası karşılığı; kayıttaki ad değişmez
const BREEDS = { Montofon: 'Brown Swiss', 'Yerli Kara': 'Native Black', 'İvesi': 'Awassi', Merinos: 'Merino', 'Kıvırcık': 'Kivircik', 'Kıl Keçisi': 'Hair Goat', Halep: 'Aleppo', 'Ankara Keçisi': 'Angora' };
window.I18N = {
  LANGS, dict,
  add(code, entries) { dict[code] = { ...dict[code], ...entries }; terms = null; },
  // herhangi bir dilde yazılmış hazır değeri geçerli dildeki karşılığına çevirir; kullanıcının kendi yazdığı aynen kalır
  term(value) {
    if (!value) return value;
    if (!terms) { terms = new Map(); for (const k of TERMS) for (const d of Object.values(dict)) if (d[k] && !terms.has(d[k])) terms.set(d[k], k); }
    const k = terms.get(value);
    return k ? t(k) : value;
  },
  breed(name) { return lang !== 'tr' && Object.hasOwn(BREEDS, name) ? BREEDS[name] : name; },
  // dışa aktarılan dosyadaki çevrilmiş ırk adı içe aktarılırken hazır ada döner
  breedKey(name) { const n = String(name || '').trim().toLowerCase(); return Object.keys(BREEDS).find((k) => BREEDS[k].toLowerCase() === n) || name; },
  get lang() { return lang; },
  get dir() { return LANGS[lang][1]; },
  get rtl() { return LANGS[lang][1] === 'rtl'; },
  get locale() { return LANGS[lang][2]; },
  set(l) { lang = LANGS[l] && dict[l] ? l : 'en'; // yazı tipi doğru seçilsin diye standart dil etiketi
    document.documentElement.lang = { pnb: 'pa-Arab', yue: 'zh-HK', wuu: 'zh-CN', zh: 'zh-CN' }[lang] || lang; document.documentElement.dir = LANGS[lang][1]; },
  // cihaz dilinden uygulama diline
  detect(tag) {
    const s = String(tag || '').toLowerCase(), base = s.split(/[-_]/)[0];
    if (/^(yue|zh[-_](hk|mo)|zh[-_]hant[-_](hk|mo))/.test(s)) return 'yue';
    if (base === 'fil') return 'tl';
    if (base === 'in') return 'id';
    if (base === 'pa') return /(pk|arab)/.test(s) ? 'pnb' : 'en';
    return LANGS[base] ? base : 'en';
  },
  // bir anahtarın bütün dillerdeki karşılıkları (içe aktarmada sütun başlığı tanımak için)
  all(key) { return [...new Set([key, ...Object.values(dict).map((d) => d[key]).filter(Boolean)])]; }
};
window.t = (k) => dict[lang]?.[k] ?? dict.en?.[k] ?? k;
})();
