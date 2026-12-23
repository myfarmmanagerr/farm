// Excel (.xlsx) yazma/okuma, CSV, PDF okuma, dosya kaydetme. Harici bağımlılık yalnız pdf.js.
(function () {
const enc = new TextEncoder(), dec = new TextDecoder();
const CRC = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

function zip(files) {
  const parts = [], central = []; let off = 0;
  const le = (n, size) => Array.from({ length: size }, (_, i) => (n >>> (8 * i)) & 255);
  for (const [name, text] of files) {
    const n = enc.encode(name), d = enc.encode(text), c = crc32(d);
    const common = [...le(20, 2), ...le(0x800, 2), ...le(0, 2), ...le(0, 2), ...le(0x21, 2), ...le(c, 4), ...le(d.length, 4), ...le(d.length, 4), ...le(n.length, 2), ...le(0, 2)];
    parts.push(new Uint8Array([...le(0x04034b50, 4), ...common]), n, d);
    central.push(new Uint8Array([...le(0x02014b50, 4), ...le(20, 2), ...common, ...le(0, 2), ...le(0, 2), ...le(0, 2), ...le(0, 4), ...le(off, 4)]), n);
    off += 30 + n.length + d.length;
  }
  const csize = central.reduce((a, b) => a + b.length, 0);
  const end = new Uint8Array([...le(0x06054b50, 4), 0, 0, 0, 0, ...le(files.length, 2), ...le(files.length, 2), ...le(csize, 4), ...le(off, 4), 0, 0]);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
  let p = 0; for (const a of all) { out.set(a, p); p += a.length; }
  return out;
}

const xml = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const colName = (i) => { let s = ''; for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };

// sheets: [{name, rows: [[başlık...], [...]]}]
function xlsx(sheets, rtl) {
  const used = new Set();
  const names = sheets.map((s, i) => { let n = s.name.replace(/[\\/?*\[\]:]/g, ' ').slice(0, 28) || 'Sayfa'; if (used.has(n.toLowerCase())) n += ' ' + i; used.add(n.toLowerCase()); return n; });
  const sheetXml = (rows) => {
    const width = Math.max(1, ...rows.map((r) => r.length));
    return `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"${rtl ? ' rightToLeft="1"' : ''}><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="${width}" width="18" customWidth="1"/></cols><sheetData>` +
      rows.map((r, y) => `<row r="${y + 1}">` + r.map((v, x) => {
        const ref = colName(x) + (y + 1), st = y === 0 ? ' s="1"' : '';
        if (typeof v === 'number' && isFinite(v)) return `<c r="${ref}"${st}><v>${v}</v></c>`;
        return v === null || v === undefined || v === '' ? '' : `<c r="${ref}" t="inlineStr"${st}><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
      }).join('') + '</row>').join('') + '</sheetData></worksheet>';
  };
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  return zip([
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${R}"><sheets>${names.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${names.length + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', '<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>'],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s.rows)])
  ]);
}

async function unzip(buf) {
  const b = new Uint8Array(buf), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let e = b.length - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('zip');
  const files = {}; let p = v.getUint32(e + 16, true);
  for (let i = 0, n = v.getUint16(e + 10, true); i < n; i++) {
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), usize = v.getUint32(p + 24, true);
    const nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), lo = v.getUint32(p + 42, true);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nl));
    if (usize > 30e6) throw new Error('too big');
    const start = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true);
    const data = b.subarray(start, start + csize);
    files[name] = async () => {
      if (method === 0) return dec.decode(data);
      // bildirilen boyuta güvenilmez: açılan veri sınırı aşınca durulur (sıkıştırma bombası)
      const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), parts = [];
      for (let n = 0; ;) {
        const { done, value } = await reader.read();
        if (done) break;
        n += value.length;
        if (n > 30e6) { await reader.cancel(); throw new Error('too big'); }
        parts.push(value);
      }
      return new Blob(parts).text();
    };
    p += 46 + nl + xl + cl;
  }
  return files;
}

async function readXlsx(buf) {
  const f = await unzip(buf);
  const parse = async (n) => new DOMParser().parseFromString(await f[n](), 'application/xml');
  const els = (node, tag) => [...node.getElementsByTagNameNS('*', tag)];
  const shared = f['xl/sharedStrings.xml'] ? els(await parse('xl/sharedStrings.xml'), 'si').map((si) => els(si, 't').filter((t) => t.parentNode.localName !== 'rPh').map((t) => t.textContent).join('')) : [];
  const first = Object.keys(f).filter((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))[0];
  if (!first) throw new Error('sheet');
  return els(await parse(first), 'row').map((row) => {
    const out = []; let next = 0;
    for (const c of els(row, 'c')) {
      const ref = c.getAttribute('r');
      let x = next;
      if (ref) { x = 0; for (const ch of ref.replace(/\d/g, '')) x = x * 26 + ch.charCodeAt(0) - 64; x--; }
      if (x > 200) continue;
      next = x + 1;
      const type = c.getAttribute('t'), vEl = els(c, 'v')[0];
      let val = '';
      if (type === 'inlineStr') val = els(c, 't').map((t) => t.textContent).join('');
      else if (vEl) {
        val = type === 's' ? shared[+vEl.textContent] || '' : vEl.textContent;
        if (!type && /^\d+(\.\d+)?e\+?\d+$/i.test(val)) val = String(Number(val)); // uzun küpe numaraları
      }
      out[x] = val;
    }
    return Array.from(out, (v) => v || '');
  });
}

function readCsv(text) {
  text = text.replace(/^﻿/, '');
  const head = text.split('\n')[0];
  const sep = [';', '\t', ','].sort((a, b) => head.split(b).length - head.split(a).length)[0];
  const rows = [[]]; let cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"' && cur === '') q = true;
    else if (c === sep) { rows.at(-1).push(cur); cur = ''; }
    else if (c === '\n') { rows.at(-1).push(cur); cur = ''; rows.push([]); }
    else if (c !== '\r') cur += c;
  }
  rows.at(-1).push(cur);
  return rows.filter((r) => r.some((v) => v.trim() !== ''));
}
// Türkçe Excel CSV'yi çoğu zaman Windows-1254 ile kaydeder
const decodeText = (buf) => { try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { return new TextDecoder('windows-1254').decode(buf); } };
// Excel'in formül olarak çalıştırabileceği metinler etkisizleştirilir
const csv = (rows) => '﻿' + rows.map((r) => r.map((v) => {
  let s = v === null || v === undefined ? '' : String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}).join(';')).join('\r\n');

// PDF: önce doldurulabilir form alanları (alan_satır), yoksa metin tablosu
async function readPdf(buf, columns, isHeader) {
  const pdfjs = await import(new URL('vendor/pdf.min.mjs', document.baseURI).href);
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.mjs', document.baseURI).href;
  const task = pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false });
  const doc = await task.promise;
  const form = new Map(), table = []; let header = null;
  try {
    for (let n = 1; n <= Math.min(doc.numPages, 100); n++) {
      const page = await doc.getPage(n);
      for (const a of await page.getAnnotations()) {
        const m = /^([a-zA-Z]+)_(\d+)$/.exec(a.fieldName || '');
        if (!m || !columns.includes(m[1])) continue;
        const val = String(Array.isArray(a.fieldValue) ? a.fieldValue[0] : a.fieldValue || '').trim();
        if (!val) continue;
        if (!form.has(+m[2])) form.set(+m[2], {});
        form.get(+m[2])[m[1]] = val;
      }
      const items = (await page.getTextContent()).items.filter((i) => i.str.trim()).map((i) => ({ s: i.str.trim(), x: i.transform[4], y: i.transform[5], w: i.width }));
      items.sort((a, b) => b.y - a.y || a.x - b.x);
      const lines = [];
      for (const it of items) { const l = lines.at(-1); if (l && Math.abs(l.y - it.y) < 4) l.items.push(it); else lines.push({ y: it.y, items: [it] }); }
      for (const l of lines) {
        l.items.sort((a, b) => a.x - b.x);
        const cells = [];
        for (const it of l.items) { const c = cells.at(-1); if (c && it.x - (c.x + c.w) < 6) { c.s += ' ' + it.s; c.w = it.x + it.w - c.x; } else cells.push({ ...it }); }
        const keys = cells.map((c) => isHeader(c.s));
        if (keys.includes('tag') && keys.filter(Boolean).length >= 2) { header = cells.map((c, i) => ({ key: keys[i], x: c.x, mid: c.x + c.w / 2, label: c.s })); if (!table.length) table.push(header.map((h) => h.label)); continue; }
        if (!header) continue;
        const row = header.map(() => '');
        for (const c of cells) {
          let best = 0;
          header.forEach((h, i) => { if (c.x >= h.x - 8) best = i; });
          row[best] = row[best] ? row[best] + ' ' + c.s : c.s;
        }
        if (row[header.findIndex((h) => h.key === 'tag')]) table.push(row);
      }
    }
  } finally { await task.destroy(); }
  if (form.size) return [columns, ...[...form.keys()].sort((a, b) => a - b).map((k) => columns.map((c) => form.get(k)[c] || ''))];
  return table;
}

const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
const MIME = { xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv', pdf: 'application/pdf', json: 'application/json' };

function save(name, data) {
  const bytes = typeof data === 'string' ? enc.encode(data) : data;
  const mime = MIME[name.split('.').pop()] || 'application/octet-stream';
  if (window.Android) return window.Android.saveFile(name, mime, b64(bytes));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes], { type: mime })); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

window.Files = { xlsx, readXlsx, csv, readCsv, decodeText, readPdf, save, b64 };
})();
