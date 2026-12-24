// Küpe okutma: barkod / karekod (kamera) ve klavye gibi yazan elektronik küpe (RFID) okuyucuları.
(function () {
const { el, icon, button, sheet, toast, item, section, tagLabel } = UI;
let waiting = null;
const camera = () => !!(window.BarcodeDetector && navigator.mediaDevices?.getUserMedia);
const available = () => Plans.allows('scan') && (!!window.Android?.scan || camera());

// Android: sonuç bu işlevle döner
window.onScan = (value, failed) => { const done = waiting; waiting = null; if (failed) toast(t('scanFail')); done?.(value || null); };

function webScan() {
  return new Promise((resolve) => {
    let stream = null, finished = false;
    const video = el('video.scanview', { playsinline: true, muted: true });
    const msg = el('p.hint', t('scanAim'));
    const finish = (v) => { if (finished) return; finished = true; stream?.getTracks().forEach((x) => x.stop()); watch.disconnect(); close(); resolve(v); };
    const close = sheet(t('scan'), [video, msg, button(t('cancel'), () => finish(null), 'ghost')]);
    const watch = new MutationObserver(() => { if (!video.isConnected) finish(null); });
    watch.observe(document.body, { childList: true });
    (async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (finished) return s.getTracks().forEach((x) => x.stop());
        stream = s; video.srcObject = s; await video.play();
        const detector = new BarcodeDetector();
        const tick = async () => {
          if (finished) return;
          try { const [hit] = await detector.detect(video); if (hit?.rawValue) return finish(hit.rawValue); } catch (e) { /* kare henüz hazır değil */ }
          setTimeout(tick, 200);
        };
        tick();
      } catch (e) { console.warn(e); msg.textContent = t('scanNoCamera'); msg.className = 'error'; }
    })();
  });
}
// okunan değer (vazgeçildiyse null)
function read() {
  if (window.Android?.scan) return new Promise((resolve) => { waiting?.(null); waiting = resolve; window.Android.scan(); });
  if (camera()) return webScan();
  toast(t('scanUnsupported'));
  return Promise.resolve(null);
}
const match = (code, list) => D.matchTag(list || DB.all('animal'), code);
// form alanının yanındaki okutma düğmesi
const trigger = (onCode) => el('button.btn.ghost.square', { type: 'button', 'aria-label': t('scan'), title: t('scan'), 'data-scan': '1', onclick: async () => { const code = await read(); if (code) onCode(code); } }, icon('scan'));

// bulunursa hayvan sayfası açılır, bulunmazsa o küpeyle yeni kayıt önerilir
function open(code, out) {
  const value = String(code || '').trim();
  if (!value) return;
  if (QrLogin.is(value)) return QrLogin.approve(value); // giriş kodu küpe sanılmasın
  const found = match(value);
  if (found) return App.go('animal/' + found.id);
  const box = section(`${t('tagUnknown')}: ${value}`, null, App.can('animal', 'c') ? button(t('newWithTag'), () => Animals.animalForm(null, { tag: value.slice(0, 40) }), '', 'plus') : null);
  if (out) out.replaceChildren(box);
  else { const close = sheet(t('scan'), box); box.addEventListener('click', (e) => { if (e.target.closest('button')) close(); }, true); }
}

function view() {
  const out = el('div');
  const input = el('input.searchbox', { type: 'text', id: 'scan-input', autocomplete: 'off', placeholder: t('tag'), enterkeyhint: 'search', onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); const v = input.value; input.value = ''; open(v, out); } } });
  setTimeout(() => input.focus(), 50);
  return [!Plans.allows('scan') ? Plans.notice('scan') : available() ? button(t('scanTag'), async () => open(await read(), out), 'big', 'scan') : el('p.warnbox', t('scanUnsupported')),
    el('section.card', el('label.field', el('span', t('scanManual')), el('div.toolbar', input, button(t('search'), () => { const v = input.value; input.value = ''; open(v, out); }, 'ghost'))), el('p.hint', t('scanRfid'))),
    out];
}

Hooks.routes.scan = [view, 'scan'];
Hooks.quickExtra.push(() => [{ key: 'scan', label: t('scan'), icon: 'scan', run: () => App.go('scan') }]);
Hooks.homeChoices.push(() => [{ key: 'scan', label: t('scan') }]);
Hooks.homeShortcuts.push(() => (App.stored('shortcuts', App.defaultShortcuts).includes('scan') ? [{ key: 'scan', label: t('scan'), icon: 'scan', run: () => App.go('scan') }] : []));

window.Scan = { read, match, trigger, available, open, canRead: () => !!window.Android?.scan || camera() };
})();
