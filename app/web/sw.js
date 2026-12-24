// Web paneli internet kesildiğinde de açılsın diye uygulama dosyalarını saklar. Sürüm değişince V artırılır.
const V = 'sd-2.2.0';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'css/app.css', ...['config', 'theme', 'i18n', ...'en zh hi es ar fr bn pt ru id ur de ja sw mr te pnb tr ta yue vi tl wuu ko fa'.split(' ').map((c) => 'lang/' + c), 'icons', 'domain', 'db', 'files', 'ui', 'sync', 'drive-sync', 'v-animals', 'v-ops', 'v-more', 'v-io', 'v-breeds', 'plans', 'custom', 'scan', 'qrlogin', 'google', 'weather', 'v-rx', 'v-staff', 'v-young', 'v-jobs', 'v-qurban', 'v-accounts', 'reports2', 'analysis', 'keywords', 'v-assistant', 'mq-data', 'motivation', ...'en zh hi es ar fr bn pt ru id ur de ja sw mr te pnb tr ta yue vi tl wuu ko fa'.split(' ').map((c) => 'help/' + c), 'v-help', 'demo', 'app'].map((n) => `js/${n}.js`),
  'plans.json',
  'vendor/qrcode.js', 'vendor/pdf.min.mjs', 'vendor/pdf.worker.min.mjs', 'icons/icon-192.png', 'icons/icon-512.png', 'img/mq/f1.jpg', 'img/mq/f2.jpg', 'img/mq/f3.jpg', 'img/mq/f4.jpg', 'templates/hayvan-formu-tr.pdf', 'templates/hayvan-formu-en.pdf'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(V).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== V).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/api/') || u.pathname.endsWith('/delete-account')) return;
  // paket tanımı değişirse hemen görülsün; çevrimdışıyken saklanan kullanılır
  if (u.pathname.endsWith('/plans.json')) return e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((r) => r || fetch(e.request)));
});
