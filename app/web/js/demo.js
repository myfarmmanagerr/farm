// "Örnek verilerle dene" için kurgusal işletme verisi.
window.Demo = {
  async load() {
    const today = D.today(), day = (n) => D.addDays(today, n), tr = I18N.lang === 'tr';
    const L = (a, b) => (tr ? a : b);
    const sp = App.settings().species, batch = [];
    const add = (t, o) => { const r = { id: DB.uid(), t, ...o }; batch.push(r); return r; };
    const pads = {
      mera: add('paddock', { name: L('Üst Mera', 'Upper Pasture'), code: 'M1', kind: 'pasture', capacity: 40, area: 12000 }),
      mera2: add('paddock', { name: L('Dere Merası', 'Creek Pasture'), code: 'M2', kind: 'pasture', capacity: 40, area: 9000 }),
      agil: add('paddock', { name: L('Ana Ağıl', 'Main Barn'), code: 'A1', kind: 'barn', capacity: 12, area: 220 }),
      dogum: add('paddock', { name: L('Doğum Bölmesi', 'Maternity Pen'), code: 'D1', kind: 'maternity', capacity: 6 }),
      kar: add('paddock', { name: L('Karantina', 'Quarantine'), code: 'K1', kind: 'quarantine', capacity: 4 })
    };
    const info = { cattle: ['TR-BS', 'Simmental', L('Sağmal İnekler', 'Dairy Cows'), pads.agil], sheep: ['TR-KY', 'Akkaraman', L('Damızlık Koyunlar', 'Breeding Ewes'), pads.mera], goat: ['TR-KC', 'Saanen', L('Sağmal Keçiler', 'Dairy Goats'), pads.mera2] };
    const names = ['Sarıkız', 'Pamuk', 'Boncuk', 'Karagöz', 'Nazlı', 'Duman', 'Fındık', 'Zeytin', 'Güneş', 'Ceylan', 'Lale', 'Papatya'];
    let n = 0;
    for (const s of sp) {
      const [prefix, breed, herdName, pad] = info[s];
      const herd = add('herd', { name: herdName, desc: '' });
      const animals = [];
      for (let i = 1; i <= 10; i++) {
        const male = i === 1;
        const a = add('animal', { tag: `${prefix}-${String(i).padStart(3, '0')}`, name: names[n++ % names.length], species: s, sex: male ? 'm' : 'f', breed, color: t('colSpotted'), birthDate: day(-1400 + i * 37), herdId: herd.id, paddockId: pad.id, status: 'active', motherId: '', fatherId: '' });
        animals.push(a);
        add('move', { animalId: a.id, from: '', to: pad.id, date: day(s === 'goat' ? -6 : -12 - (i % 3) * 8), reason: 'routine' });
        const base = s === 'cattle' ? 420 : 45;
        [-120, -60, -5].forEach((d, k) => add('weight', { animalId: a.id, date: day(d), kg: Math.round(base * (1 + k * 0.04) + i * (s === 'cattle' ? 6 : 1)) }));
      }
      // soy bağı: 9 ve 10 numara, 1 ve 2'nin yavrusu
      animals.slice(8).forEach((a) => { a.fatherId = animals[0].id; a.motherId = animals[1].id; a.birthDate = day(-420); });
      const g = App.settings().durations[s].gestation;
      [[1, 12], [2, 24], [3, 75]].forEach(([i, left]) => add('mating', { femaleId: animals[i].id, maleId: animals[0].id, date: day(left - g), dueDate: day(left), status: 'pregnant', checkDate: day(left - g + 45), driedOff: left < 60 ? day(left - 60) : '' }));
      add('mating', { femaleId: animals[4].id, maleId: animals[0].id, date: day(-44), dueDate: day(g - 44), status: 'open' });
      if (s !== 'sheep') for (let d = -13; d <= 0; d++) animals.slice(5, 8).forEach((a, k) => add('milk', { animalId: a.id, herdId: herd.id, date: day(d), session: 'day', liters: Math.round(((s === 'cattle' ? 22 : 3) + k + ((d * 7 + k) % 5) * 0.4) * 10) / 10 }));
      add('plan', { name: s === 'cattle' ? L('Şap aşısı', 'FMD vaccine') : L('Çiçek aşısı', 'Pox vaccine'), date: day(3 + sp.indexOf(s) * 4), repeatDays: 180, species: s, herdId: herd.id });
      add('health', { animalId: animals[5].id, kind: 'treatment', date: day(-2), drug: L('Örnek antibiyotik', 'Sample antibiotic'), dose: '5 ml', vet: L('Vet. Hek. Örnek', 'Dr. Sample'), meatDays: 14, milkDays: 4, nextDate: day(1) });
    }
    const feed = add('stock', { name: L('Süt yemi', 'Dairy feed'), category: 'feed', unit: 'kg', opening: 2400, minQty: 500, unitCost: 14 });
    add('stock', { name: L('Yonca', 'Alfalfa'), category: 'feed', unit: 'kg', opening: 300, minQty: 400, unitCost: 9 });
    batch.filter((r) => r.t === 'herd').forEach((h) => add('feed', { herdId: h.id, stockId: feed.id, qty: 120, date: day(-1) }));
    const st = App.settings();
    for (let m = 0; m < 6; m++) {
      add('txn', { dir: 'income', category: st.catIn[0], amount: 62000 - m * 3100, date: day(-m * 30), method: 'bank' });
      add('txn', { dir: 'expense', category: st.catOut[0], amount: 31000 - m * 900, date: day(-m * 30), method: 'cash' });
      add('txn', { dir: 'expense', category: st.catOut[1], amount: 4200 + m * 250, date: day(-m * 30), method: 'card' });
    }
    await DB.put(batch);
  }
};
