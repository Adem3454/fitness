/* Antrenman Takip: uçtan uca testler (Playwright + Chromium)
   Çalıştırma:  npm install  →  npx playwright install chromium  →  npm test
   Uygulamayı yerel bir sunucudan açar, internet erişimini keser (CDN'ler yüklenmez) ve gerçek tıklamalarla dener. */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp' };
const server = http.createServer((q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(f).pipe(r);
});
const tests = [], test = (n, fn) => tests.push([n, fn]);
const ok = (c, m) => { if (!c) throw new Error(m || 'koşul sağlanmadı'); };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || 'eşit değil') + ': ' + JSON.stringify(a) + ' ≠ ' + JSON.stringify(b)); };
let browser, base;

async function open(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: opts.sw ? 'allow' : 'block' });
  await ctx.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort());
  if (opts.seed) await ctx.addInitScript(s => { if (!localStorage.getItem('fitdb')) localStorage.setItem('fitdb', s); }, opts.seed);
  const pg = await ctx.newPage(); pg.errors = [];
  pg.on('pageerror', e => pg.errors.push(String(e).slice(0, 300)));
  await pg.goto(base + '/index.html'); await pg.waitForSelector('#main .card');
  pg.ctx = ctx; return pg;
}
/* gün index'ini baştan sona, tüm hareketlerin tüm setlerini w kg × r tekrar tamamlar ve bitirir */
const workout = (pg, day = 0, w = 60, r = 10) => pg.evaluate(([day, w, r]) => {
  startDay(db.program[day].id);
  for (let i = 0; i < db.draft.ex.length; i++) { opn(i); db.draft.ex[i].sets.forEach((s, j) => { s.w = w + j * 5; s.r = r; s.done = true; s.at = Date.now() + j * 1000; }); okEx(i); }
  finish(); return db.logs.length;
}, [day, w, r]);

/* ---------------- testler ---------------- */
test('açılış: Tailwind yok, konsol hatası yok, 5 sekme ve Başla kartları görünür', async () => {
  const pg = await open();
  eq(await pg.locator('script[src*=tailwind]').count(), 0, 'Tailwind hâlâ yükleniyor');
  eq(await pg.locator('#tb button').count(), 5);
  ok(await pg.locator('#main .card').count() >= 3, 'program günleri yok');
  eq(pg.errors, []); await pg.ctx.close();
});
test('antrenman akışı: hareketi bitirince ekran boş kalmaz (siyah ekran regresyonu)', async () => {
  const pg = await open();
  await pg.evaluate(() => { startDay(db.program[0].id); opn(0); db.draft.ex[0].sets.forEach(s => { s.w = 60; s.r = 10 }); okEx(0); });
  await pg.waitForTimeout(500);
  const m = await pg.evaluate(() => { const e = document.querySelector('#main'), b = e.getBoundingClientRect(); return { h: b.height, pos: getComputedStyle(e).position, t: e.innerText } });
  ok(m.h > 200 && m.pos !== 'absolute', 'ana alan görünmüyor: ' + JSON.stringify(m));
  ok(/Sıradaki hareketi seç/.test(m.t), 'hareket listesi gelmedi');
  eq(pg.errors, []); await pg.ctx.close();
});
test('antrenmanı bitirince özet ve kas haritası açılır, set tamamlama otomatik', async () => {
  const pg = await open(); await workout(pg, 0);
  await pg.waitForSelector('#bm svg'); await pg.waitForTimeout(700); ok(await pg.locator('#bm [data-m]').count() > 30, 'kas parçaları yok');
  await pg.locator('#bm').scrollIntoViewIfNeeded(); await pg.waitForTimeout(300);
  await pg.locator('#bm [data-m="Orta Göğüs"] path').first().click({ force: true });
  eq(await pg.evaluate(() => sm), 'Orta Göğüs'); ok(await pg.locator('#sl.on').count() == 1, 'alt kart açılmadı');
  eq(await pg.evaluate(() => document.querySelectorAll('[id]').length - new Set([...document.querySelectorAll('[id]')].map(e => e.id)).size), 0, 'çakışan id var');
  eq(pg.errors, []); await pg.ctx.close();
});
test('service worker kurulur ve uygulama çevrimdışı açılır', async () => {
  const pg = await open({ sw: true });
  await pg.evaluate(() => navigator.serviceWorker.ready); await pg.waitForTimeout(800);
  const keys = await pg.evaluate(async () => (await caches.keys()).length); ok(keys >= 1, 'önbellek oluşmadı');
  await pg.ctx.setOffline(true); await pg.reload(); await pg.waitForSelector('#main .card');
  ok((await pg.locator('#main .card').count()) >= 3, 'çevrimdışı açılmadı'); await pg.ctx.close();
});
test('otomatik yedek: antrenman sonrası anlık görüntü oluşur ve geri yüklenir', async () => {
  const pg = await open(); await workout(pg, 0); await pg.waitForTimeout(600);
  const n = await pg.evaluate(async () => (await snaps()).length); ok(n >= 1, 'anlık görüntü yok');
  await pg.evaluate(() => { db.logs = []; save(); });
  const k = await pg.evaluate(async () => (await snaps())[0].k);
  pg.on('dialog', d => d.accept());
  await pg.evaluate(k => restoreSnap(k), k); await pg.waitForTimeout(500);
  eq(await pg.evaluate(() => db.logs.length), 1, 'geri yükleme çalışmadı'); await pg.ctx.close();
});
test('yedek içe aktarma: bozuk dosya reddedilir, geçerli dosya yüklenir', async () => {
  const pg = await open(); await workout(pg, 0);
  const good = await pg.evaluate(() => JSON.stringify(db));
  let msg = ''; pg.on('dialog', d => { msg = d.message(); d.accept(); });
  await pg.evaluate(() => openSettings()); await pg.setInputFiles('input[type=file][accept*=json]', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{bozuk') });
  await pg.waitForTimeout(300); ok(/bozuk|uyumsuz/i.test(msg), 'uyarı çıkmadı: ' + msg);
  await pg.evaluate(() => { db.logs = []; save(); });
  await pg.setInputFiles('input[type=file][accept*=json]', { name: 'y.json', mimeType: 'application/json', buffer: Buffer.from(good) }); await pg.waitForTimeout(400);
  eq(await pg.evaluate(() => db.logs.length), 1, 'geçerli yedek yüklenmedi'); await pg.ctx.close();
});
test('eski veri sürümü (v1) açılışta yeni şemaya taşınır', async () => {
  const v1 = JSON.stringify({ v: 1, program: [{ id: 'a', name: 'Push', ex: [{ id: 'b', name: 'Bench Press', sets: 3 }] }], logs: [], body: [], draft: null });
  const pg = await open({ seed: v1 });
  const r = await pg.evaluate(() => ({ v: db.v, ver: VER, m: db.program[0].ex[0].m, min: db.program[0].ex[0].min, unit: db.settings.unit }));
  eq(r.v, r.ver); eq(r.m, 'Orta Göğüs'); eq(r.min, 8); eq(r.unit, 'kg'); eq(pg.errors, []); await pg.ctx.close();
});


test('hareket kütüphanesi: antrenman sırasında arayıp hareket eklenir, özel hareket oluşturulur', async () => {
  const pg = await open();
  await pg.evaluate(() => startDay(db.program[0].id)); const n0 = await pg.evaluate(() => db.draft.ex.length);
  await pg.evaluate(() => libSheet(addEx)); await pg.fill('#lq', 'barfiks');
  ok(await pg.locator('#lbl .lbr').count() >= 1, 'Türkçe arama sonuç vermedi');
  await pg.locator('#lbl .lbr[data-n]').first().click(); await pg.waitForTimeout(300);
  eq(await pg.evaluate(() => db.draft.ex.length), n0 + 1, 'hareket eklenmedi'); eq(await pg.evaluate(() => db.draft.cur), n0, 'yeni hareket açılmadı');
  await pg.evaluate(() => { bk(); libSheet(addEx); }); await pg.fill('#lq', 'Benim Özel Hareketim'); await pg.locator('#lbl .lbr').first().click();
  await pg.selectOption('#lm', 'Lat'); await pg.getByText('Oluştur ve ekle').click(); await pg.waitForTimeout(300);
  eq(await pg.evaluate(() => db.custom.map(c => c.name + ':' + c.m)), ['Benim Özel Hareketim:Lat']);
  eq(await pg.evaluate(() => acts(db.draft.ex.at(-1)).p), ['Lat'], 'özel hareketin kası bağlanmadı'); eq(pg.errors, []); await pg.ctx.close();
});
test('ısınma seti: çalışma ağırlığından artan ısınma setleri üretilir', async () => {
  const pg = await open();
  const r = await pg.evaluate(() => { startDay(db.program[0].id); opn(0); db.draft.ex[0].sets[0].w = 100; warm(0); return db.draft.ex[0].sets.filter(s => s.t == 'I').map(s => [s.w, +s.r]) });
  ok(r.length >= 3, 'ısınma seti az: ' + JSON.stringify(r)); ok(r.every((x, i) => i == 0 || x[0] > r[i - 1][0]), 'ağırlıklar artmıyor'); ok(r.at(-1)[0] < 100, 'çalışma ağırlığına ulaşmamalı');
  eq(r[0], [20, 10], 'ilk set boş halter olmalı'); eq(pg.errors, []); await pg.ctx.close();
});
test('plaka hesaplayıcı: 100 kg = halter 20 + her tarafa 40 (25+15)', async () => {
  const pg = await open(); await pg.evaluate(() => plSheet(100));
  eq(await pg.evaluate(() => plCalc(100, 20)), { o: [25, 15], rem: 0 }); eq(await pg.evaluate(() => plCalc(102.5, 20)), { o: [25, 15, 1.25], rem: 0 });
  eq((await pg.evaluate(() => plCalc(15, 20))), null);
  const t = await pg.locator('#plr').innerText(); ok(/25 kg × 1/.test(t) && /15 kg × 1/.test(t), 'plakalar yazılmadı: ' + t); eq(pg.errors, []); await pg.ctx.close();
});


test('geçmiş düzenleme: set ağırlığı değişince hacim ve tarih güncellenir', async () => {
  const pg = await open(); await workout(pg, 0);
  const id = await pg.evaluate(() => db.logs[0].id), v0 = await pg.evaluate(() => db.logs[0].vol);
  await pg.evaluate(id => { closeSheet(); editLog(id); }, id); await pg.waitForTimeout(500);
  await pg.locator('#sb input[type=number]').first().fill('100'); await pg.locator('#sb input[type=date]').fill('2024-01-15');
  await pg.getByText('Kaydet', { exact: true }).click(); await pg.waitForTimeout(400);
  const r = await pg.evaluate(() => ({ vol: db.logs[0].vol, date: db.logs[0].date, w: db.logs[0].ex[0].sets[0].w }));
  eq(r.w, 100); eq(r.date, '2024-01-15'); ok(r.vol !== v0, 'hacim yeniden hesaplanmadı'); eq(pg.errors, []); await pg.ctx.close();
});
test('bugün ne çalışmalı: bacak antrenmanından sonra öneri bacak olmaz; haftalık hedef sayılır', async () => {
  const pg = await open(); await workout(pg, 2); await pg.evaluate(() => { closeSheet(); go(0); }); await pg.waitForTimeout(500);
  const t = await pg.evaluate(() => ({ top: suggest().list[0].p.name, bacak: wkSets()['Bacak'], mini: document.querySelectorAll('.hero .fg svg').length + document.querySelectorAll('.hero .fg img[src="body-base.webp"]').length }));
  ok(t.top !== 'Legs', 'yorgun bacak önerildi: ' + t.top); ok(t.bacak > 0, 'bacak seti sayılmadı'); eq(t.mini, 2, 'hero figür: 1 svg maske + 1 taban görsel');
  const txt = await pg.locator('#main').innerText(); ok(/Bugün Sıradaki/.test(txt), 'öneri kartı yok'); await pg.evaluate(() => go(3)); await pg.waitForTimeout(300); const t2 = await pg.locator('#main').innerText(); ok(/Haftalık kas hedefi/.test(t2), 'kas hedefi İstatistikler sekmesinde yok'); eq(pg.errors, []); await pg.ctx.close();
});
test('Strong CSV içe aktarma: ısınma seti, lb→kg, tekrar eklemeyi engelleme', async () => {
  const pg = await open();
  const csv = 'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE\n2024-03-01 18:00:00,Push,1h 5m,Bench Press (Barbell),1,60,10,0,0,,,\n2024-03-01 18:00:00,Push,1h 5m,Bench Press (Barbell),2,60,8,0,0,,,\n2024-03-01 18:00:00,Push,1h 5m,Overhead Press (Barbell),W,20,10,0,0,,,\n';
  const r = await pg.evaluate(c => { const R = csvToLogs(c, 'kg'); const l = R.logs[0]; return { n: R.logs.length, ex: l.ex.map(e => e.name + ':' + e.sets.map(s => s.t + s.w + 'x' + s.r).join(',')), vol: l.vol, dur: l.dur, day: !!l.dayId } }, csv);
  eq(r.n, 1); eq(r.ex, ['Bench Press:Ç60x10,Ç60x8', 'Overhead Press:I20x10']); eq(r.vol, 1080); eq(r.dur, 65 * 60000); ok(r.day, 'Push günü eşleşmedi');
  const lb = await pg.evaluate(c => csvToLogs(c, 'lb').logs[0].ex[0].sets[0].w, csv); eq(lb, 27.22, 'lb→kg');
  pg.on('dialog', d => d.accept());
  await pg.evaluate(c => { openSettings(); impCSV(new File([c], 'strong.csv')); }, csv); await pg.waitForSelector('text=antrenmanı ekle'); await pg.getByText('antrenmanı ekle').click(); await pg.waitForTimeout(500);
  eq(await pg.evaluate(() => db.logs.length), 1); await pg.evaluate(c => impCSV(new File([c], 'strong.csv')), csv); await pg.waitForSelector('text=zaten ekli');
  eq(await pg.evaluate(() => IMPL.fresh.length), 0, 'aynı dosya iki kez eklendi'); eq(pg.errors, []); await pg.ctx.close();
});
test('Hevy CSV içe aktarma: tarih biçimi, ısınma seti ve süre', async () => {
  const pg = await open();
  const csv = '"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"\n"Pull","11 Mar 2024, 18:30","11 Mar 2024, 19:20","","Lat Pulldown","","","0","normal","50","12","","",""\n"Pull","11 Mar 2024, 18:30","11 Mar 2024, 19:20","","Lat Pulldown","","","1","warmup","30","12","","",""\n"Pull","11 Mar 2024, 18:30","11 Mar 2024, 19:20","","Garip Hareket","","","0","normal","10","5","","",""\n';
  const r = await pg.evaluate(c => { const R = csvToLogs(c, 'kg'), l = R.logs[0]; return { hevy: R.hevy, date: l.date, dur: l.dur, sets: l.ex[0].sets.map(s => s.t), m: l.ex.map(e => e.m) } }, csv);
  eq(r.hevy, true); eq(r.date, '2024-03-11'); eq(r.dur, 50 * 60000); eq(r.sets, ['Ç', 'I']); eq(r.m, ['Lat', '']);
  let msg = ''; pg.on('dialog', d => { msg = d.message(); d.accept() });
  await pg.evaluate(() => impCSV(new File(['a,b\n1,2'], 'x.csv'))); await pg.waitForTimeout(300); ok(/Tanınmayan biçim/.test(msg), 'tanınmayan dosya uyarısı yok'); eq(pg.errors, []); await pg.ctx.close();
});
test('yeni sürüm bildirimi: service worker kendiliğinden devreye girmez, mesajla girer', async () => {
  const sw = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
  ok(sw.length > 500, 'service-worker.js boş veya eksik'); ok(!/install[\s\S]{0,400}skipWaiting\(\)/.test(sw.split("addEventListener('message'")[0]), 'install sırasında skipWaiting var');
  ok(/SKIP_WAITING/.test(sw), 'SKIP_WAITING mesajı yok'); ok(/APP_VER/.test(fs.readFileSync(path.join(root, 'index.html'), 'utf8')), 'sürüm numarası yok');
});


test('geçen seferki soluk değerler ısınma setlerinden kaymaz (çalışma seti çalışma setiyle eşleşir)', async () => {
  const pg = await open(); await workout(pg, 0, 60, 10);
  const r = await pg.evaluate(() => { startDay(db.program[0].id); opn(0); const prev = last(db.draft.ex[0].name).sets.filter(s => s.t == 'Ç')[0].w; warm(0);
    const a = db.draft.ex[0].sets, k = a.findIndex(s => s.t == 'Ç'); return { prev, ghost: gh(0, k).w, warmGhost: gh(0, 0).w, k } });
  ok(r.k >= 2, 'ısınma seti eklenmedi'); eq(r.ghost, r.prev, 'çalışma seti hayaleti kaydı'); eq(r.warmGhost, undefined, 'ısınma setinin geçen seferden hayaleti olmamalı');
  eq(pg.errors, []); await pg.ctx.close();
});


/* ---------------- v6 yeni testler ---------------- */
test('drop set (D): hacme girer, ağırlık önerisi (sug) bozulmaz, tür döngüsü Ç→I→D→Ç', async () => {
  const pg = await open();
  const r = await pg.evaluate(() => {
    const mk = (t, w, r, rpe) => ({ t, w, r, rpe, n: '', at: 0 });
    const ex = { name: 'Bench Press', m: 'Orta Göğüs', note: '', sets: [mk('Ç', 60, 12, 0), mk('Ç', 60, 12, 0), mk('D', 30, 5, 3)] };
    db.logs.push({ id: 'd1', ts: Date.now() - 864e5, date: ds(new Date(Date.now() - 864e5)), dayId: db.program[0].id, name: 'Push', dur: 1, vol: vol([ex]), prs: [], ex: [ex] });
    startDay(db.program[0].id); opn(0); const seq = []; for (let k = 0; k < 3; k++) { tg(0, 0); seq.push(db.draft.ex[0].sets[0].t); }
    return { sug: sug(last('Bench Press'), { min: 8, max: 12 }), vol: vol([ex]), seq };
  });
  eq(r.vol, 1590, 'drop set hacme girmeli'); ok(/\+2\.5 kg önerilir/.test(r.sug), 'drop set öneriyi bozdu: ' + r.sug); eq(r.seq, ['I', 'D', 'Ç']); eq(pg.errors, []); await pg.ctx.close();
});
test('hareket bazlı dinlenme: done() doğru süreyi başlatır (özel, genel, ısınma 45 sn)', async () => {
  const pg = await open();
  const r = await pg.evaluate(() => {
    startDay(db.program[0].id); opn(0); const e = db.draft.ex[0]; e.rest = 120; e.sets[0].w = 60; e.sets[0].r = 10;
    let t = Date.now(); done(0, 0); const a = db.draft.rest - t;
    e.rest = 0; e.sets[1].w = 60; e.sets[1].r = 10; t = Date.now(); done(0, 1); const b = db.draft.rest - t;
    e.sets[2].t = 'I'; e.sets[2].w = 20; e.sets[2].r = 10; t = Date.now(); done(0, 2); return { a, b, c: db.draft.rest - t, g: db.settings.rest };
  });
  ok(Math.abs(r.a - 120000) < 1500, 'özel süre: ' + r.a); ok(Math.abs(r.b - r.g * 1000) < 1500, 'genel süre: ' + r.b); ok(Math.abs(r.c - 45000) < 1500, 'ısınma süresi: ' + r.c);
  eq(pg.errors, []); await pg.ctx.close();
});
test('süperset: ilk harekette dinlenme başlamaz ve eş harekete geçilir, tur sonunda başlar', async () => {
  const pg = await open();
  await pg.evaluate(() => { db.program[0].ex[0].ss = 'A'; db.program[0].ex[1].ss = 'A'; save(); });
  const r = await pg.evaluate(() => {
    startDay(db.program[0].id); opn(0); const [a, b] = db.draft.ex; a.sets[0].w = 60; a.sets[0].r = 10; done(0, 0);
    const r1 = { rest: db.draft.rest, cur: db.draft.cur }; b.sets[0].w = 40; b.sets[0].r = 10; done(1, 0);
    return { r1, rest2: db.draft.rest - Date.now(), ss: db.draft.ex[0].ss };
  });
  eq(r.ss, 'A', 'ss taslağa taşınmadı'); eq(r.r1.rest, 0, 'ilk harekette dinlenme başladı'); eq(r.r1.cur, 1, 'eş harekete geçilmedi'); ok(r.rest2 > 0, 'tur sonunda dinlenme başlamadı');
  eq(pg.errors, []); await pg.ctx.close();
});
test('Programım: hareket sıralama (↑ / ↓) çalışır ve kaydedilir', async () => {
  const pg = await open(); await pg.evaluate(() => go(4));
  const n0 = await pg.evaluate(() => db.program[0].ex.map(e => e.name));
  await pg.getByText('↓', { exact: true }).first().click();
  eq(await pg.evaluate(() => db.program[0].ex.slice(0, 2).map(e => e.name)), [n0[1], n0[0]], '↓ çalışmadı');
  await pg.getByText('↑', { exact: true }).nth(1).click();
  eq(await pg.evaluate(() => db.program[0].ex.map(e => e.name)), n0, '↑ çalışmadı');
  eq(await pg.evaluate(() => JSON.parse(localStorage.getItem('fitdb')).program[0].ex.map(e => e.name)), n0, 'kaydedilmedi'); eq(pg.errors, []); await pg.ctx.close();
});
test('hareket içi hızlı geçmiş: son antrenmanlar tarih, set ve hacimle gösterilir', async () => {
  const pg = await open(); await workout(pg, 0); await workout(pg, 0);
  await pg.evaluate(() => { closeSheet(); startDay(db.program[0].id); opn(0); hist(0); });
  eq(await pg.locator('#sb .card').count(), 2, 'iki antrenman görünmeli');
  const t = await pg.locator('#sb').innerText(); ok(/Bench Press/.test(t) && /60×10/.test(t) && /hacim/.test(t), 'içerik eksik: ' + t); eq(pg.errors, []); await pg.ctx.close();
});
test('yardımcı kas %50: anahtar açılınca çift sayım olmadan yardımcı gruplara +0.5 set eklenir', async () => {
  const pg = await open();
  await pg.evaluate(() => { db.logs.push({ id: 't1', ts: Date.now(), date: today(), dayId: '', name: 'T', dur: 1, vol: 0, prs: [], ex: [{ name: 'Bench Press', m: 'Orta Göğüs', note: '', sets: [1, 2, 3].map(() => ({ t: 'Ç', w: 60, r: 10, rpe: 0, n: '', at: 0 })) }] }); save(); });
  const off = await pg.evaluate(() => ({ ...wkSets() })); eq(off, { 'Göğüs': 3 }, 'kapalıyken yalnızca ana grup');
  await pg.evaluate(() => go(3)); await pg.getByText('Yardımcı kaslar dahil (%50)').click(); await pg.waitForTimeout(200);
  const on = await pg.evaluate(() => ({ inc: db.settings.incSec, ...wkSets() }));
  eq(on.inc, true); eq(on['Göğüs'], 3); eq(on['~Omuz'], 1.5, 'Omuz +0.5/set'); eq(on['~Kol'], 1.5, 'Kol +0.5/set'); eq(on['~Göğüs'], undefined, 'Göğüs çift sayıldı'); eq(pg.errors, []); await pg.ctx.close();
});
test('serbest antrenman: boş taslak + kütüphane açılır, cmp() karşılaştırmaz; #bodyChart ile #bm çakışmaz', async () => {
  const pg = await open();
  await pg.evaluate(() => startFree()); await pg.waitForSelector('#lq');
  eq(await pg.evaluate(() => ({ id: db.draft.dayId, n: db.draft.name, c: db.draft.ex.length })), { id: '', n: 'Serbest Antrenman', c: 0 });
  const c = await pg.evaluate(() => { closeSheet(); db.draft = null; const mk = i => ({ id: 'f' + i, ts: Date.now() + i, date: today(), dayId: '', name: 'Serbest Antrenman', dur: 1, vol: 100, prs: [], ex: [{ name: 'Squat', m: '', note: '', sets: [{ t: 'Ç', w: 50, r: 5, rpe: 0, n: '', at: 0 }] }] }); db.logs.push(mk(1), mk(2)); return cmp(db.logs.at(-1)); });
  eq(c, null, 'serbest antrenmanlar karşılaştırıldı');
  await pg.evaluate(() => { db.body = [{ d: '2024-01-01', kg: 80, bel: 80, gogus: 100 }, { d: '2024-01-08', kg: 81, bel: 81, gogus: 101 }]; save(); sgm = 'body'; go(3); });
  eq(await pg.locator('#bodyChart').count(), 1); eq(await pg.locator('canvas#bm').count(), 0);
  await workout(pg, 0); await pg.waitForSelector('#bm svg');
  eq(await pg.evaluate(() => document.querySelectorAll('#bm').length), 1, '#bm çakışıyor');
  eq(await pg.evaluate(() => document.querySelectorAll('[id]').length - new Set([...document.querySelectorAll('[id]')].map(e => e.id)).size), 0, 'çakışan id var'); eq(pg.errors, []); await pg.ctx.close();
});


/* ---------------- UX cilası testleri ---------------- */
test('••• menüsü: kartta yalnızca Geçmiş + •••, ikincil araçlar menüde ve çalışır', async () => {
  const pg = await open(); await pg.evaluate(() => { startDay(db.program[0].id); opn(1); });
  const t = await pg.locator('#x1').innerText(); ok(!/Isınma|Plaka|Süperset|Dinlenme/.test(t), 'kartta ikincil buton var: ' + t);
  await pg.locator('#x1 .ib', { hasText: '•••' }).click(); await pg.waitForTimeout(400);
  const m = await pg.locator('#sb').innerText();
  for (const k of ['Isınma setleri ekle', 'Plaka hesaplayıcı', 'Hareket notu ekle', 'Dinlenme süresi', 'süperset bağla', 'Yukarı taşı', 'Aşağı taşı', 'Hareketi bu antrenmandan çıkar']) ok(m.includes(k), 'menüde yok: ' + k);
  await pg.getByText('Eş hareketle süperset bağla').click(); await pg.waitForTimeout(300);
  const ss = await pg.evaluate(() => [db.draft.ex[1].ss, db.draft.ex[2].ss]); ok(ss[0] && ss[0] == ss[1], 'süperset bağlanmadı: ' + ss);
  const n1 = await pg.evaluate(() => db.draft.ex[1].name); await pg.locator('#x1 .ib', { hasText: '•••' }).click(); await pg.waitForTimeout(300); await pg.getByText('Yukarı taşı').click(); await pg.waitForTimeout(300);
  eq(await pg.evaluate(() => db.draft.ex[0].name), n1, 'taşıma çalışmadı'); eq(pg.errors, []); await pg.ctx.close();
});
test('sabit üst çubuk: ad, süre, set sayacı ve Bitir butonu çalışır', async () => {
  const pg = await open(); await pg.evaluate(() => startDay(db.program[0].id));
  eq(await pg.locator('#ah').isVisible(), true, 'çubuk görünmüyor'); const t0 = await pg.locator('#ah').innerText(); ok(/Push/.test(t0) && /0\/\d+ set/.test(t0), t0);
  await pg.evaluate(() => { opn(0); const s = db.draft.ex[0].sets[0]; s.w = 60; s.r = 10; done(0, 0); }); await pg.waitForTimeout(300);
  ok(/1\/\d+ set/.test(await pg.locator('#ahc').innerText()), 'sayaç güncellenmedi');
  await pg.locator('#ah button', { hasText: 'Bitir' }).click(); await pg.waitForTimeout(500);
  eq(await pg.evaluate(() => db.logs.length), 1); eq(await pg.evaluate(() => document.body.classList.contains('act')), false, 'çubuk kapanmadı'); eq(pg.errors, []); await pg.ctx.close();
});
test('sıfır yazıyla tek tık: ✓ boş kutuları öncekiyle doldurur, yeni set hayaletle gelir', async () => {
  const pg = await open(); await pg.evaluate(() => { startDay(db.program[0].id); opn(0); const s = db.draft.ex[0].sets[0]; s.w = 60; s.r = 10; done(0, 0); });
  await pg.locator('.set[data-k="0,1"] .ck').click(); await pg.waitForTimeout(200);
  eq(await pg.evaluate(() => { const s = db.draft.ex[0].sets[1]; return [s.done, +s.w, +s.r]; }), [true, 60, 10], 'tek tık doldurmadı');
  await pg.evaluate(() => addSet(0)); const n = await pg.evaluate(() => db.draft.ex[0].sets.length - 1);
  eq((await pg.locator(`.set[data-k="0,${n}"] .pv`).innerText()).trim(), '60×10', 'hayalet gelmedi');
  await pg.locator(`.set[data-k="0,${n}"] .ck`).click(); await pg.waitForTimeout(200); eq(await pg.evaluate(n => db.draft.ex[0].sets[n].done, n), true);
  ok((await pg.locator('.set[data-k="0,0"] .stp').isVisible()) === false, 'eski setin RPE şeridi açık kaldı'); eq(pg.errors, []); await pg.ctx.close();
});
test('sarsıntısız güncelleme: ✓ ve klavye barı kartı yeniden çizmez, kaydırma ve odak korunur', async () => {
  const pg = await open(); await pg.evaluate(() => { startDay(db.program[0].id); opn(0); const s = db.draft.ex[0].sets[0]; s.w = 60; s.r = 10; }); await pg.waitForTimeout(900);
  const y0 = await pg.evaluate(() => { document.querySelector('#x0').__m = 1; scrollTo(0, 150); return scrollY; }); await pg.waitForTimeout(200);
  await pg.locator('.set[data-k="0,0"] .ck').click(); await pg.waitForTimeout(250);
  const r = await pg.evaluate(() => ({ m: document.querySelector('#x0').__m, an: getComputedStyle(document.querySelector('#x0')).animationName, y: scrollY }));
  eq(r.m, 1, 'kart yeniden oluşturuldu'); eq(r.an, 'none', 'kart animasyonu tekrar oynadı'); ok(Math.abs(r.y - y0) < 2, 'kaydırma zıpladı: ' + y0 + ' → ' + r.y);
  await pg.locator('.set[data-k="0,1"] [data-f=w]').focus(); await pg.waitForTimeout(300); eq(await pg.evaluate(() => document.body.classList.contains('kbo')), true, 'klavye modu yok');
  await pg.locator('#kb button').nth(1).click(); await pg.waitForTimeout(150);
  eq(await pg.evaluate(() => { const a = document.activeElement; return [a.dataset.f, a.value]; }), ['w', '62.5'], 'odak kayboldu veya değer artmadı (hayalet 60 + 2.5)'); eq(pg.errors, []); await pg.ctx.close();
});


/* ---------------- Faz 2: tasarım sistemi + Başla ---------------- */
test('Başla: haftalık şerit gerçek kayıtlardan beslenir (Pzt–Paz, bugün işaretli, antrenman günü noktalı)', async () => {
  const pg = await open();
  const r0 = await pg.evaluate(() => [...document.querySelectorAll('.wk .wd')].map(e => e.dataset.d + (e.classList.contains('dn') ? ':dn' : '')));
  eq(r0.length, 7); ok(r0.every(x => !x.endsWith(':dn')), 'kayıt yokken nokta olmamalı');
  eq(await pg.evaluate(() => [...document.querySelectorAll('.wk .wd span')].map(e => e.textContent)), ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz']);
  eq(await pg.evaluate(() => document.querySelector('.wk .wd.now').dataset.d), await pg.evaluate(() => today()), 'bugün işaretli değil');
  await workout(pg, 0); await pg.evaluate(() => { closeSheet(); go(0); }); await pg.waitForTimeout(300);
  eq(await pg.evaluate(() => document.querySelector('.wk .wd.dn').dataset.d), await pg.evaluate(() => today()), 'antrenman günü işaretlenmedi');
  const sets = await pg.evaluate(() => +document.querySelector('.gl2 .gs b').textContent), want = await pg.evaluate(() => db.logs[0].ex.reduce((a, e) => a + e.sets.filter(s => s.t != 'I').length, 0));
  eq(sets, want, 'Toplam Set gerçek kayıtla uyuşmuyor'); eq(pg.errors, []); await pg.ctx.close();
});
test('Başla: bugünkü öneri kartı + diğer günler (fotoğrafsız çizgi ikon) + serbest antrenman', async () => {
  const pg = await open();
  eq(await pg.locator('.hero').count(), 1); eq(await pg.locator('.dr').count(), 2, 'diğer iki gün satırı');
  eq(await pg.locator('.dr img').count(), 0, 'satırlarda fotoğraf olmamalı'); eq(await pg.locator('.dr .di svg').count(), 2);
  const id = (await pg.locator('.dr').first().getAttribute('onclick')).match(/'(.+)'/)[1];
  await pg.locator('.dr').first().click(); await pg.waitForTimeout(200);
  eq(await pg.evaluate(() => db.draft && db.draft.dayId), id, 'kısayol doğru günü başlatmadı'); eq(pg.errors, []); await pg.ctx.close();
});
test('480px kabuk: masaüstü genişliğinde sabit katmanlar kabuğa hizalı, yatay taşma yok', async () => {
  const pg = await open(); await pg.setViewportSize({ width: 1200, height: 800 }); await pg.waitForTimeout(200);
  const r = await pg.evaluate(() => { const b = e => document.querySelector(e).getBoundingClientRect(); return { tb: [b('#tb').left, b('#tb').width], main: b('#main').width, sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth } });
  eq(r.tb[1], 480); eq(r.tb[0], 360); ok(r.main <= 480, 'ana alan 480px üstü'); ok(r.sw <= r.cw, 'yatay taşma var');
  await pg.setViewportSize({ width: 390, height: 844 }); await pg.waitForTimeout(200);
  eq(await pg.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, '390px yatay taşma'); eq(pg.errors, []); await pg.ctx.close();
});
test('Vücut sekmesi: toparlanma haritası çizilir, sekme geçişi hatasız', async () => {
  const pg = await open(); await pg.evaluate(() => go(1)); await pg.waitForSelector('.vb .bm svg');
  ok(await pg.locator('.vb [data-m]').count() > 30, 'kas parçaları yok'); eq(pg.errors, []); await pg.ctx.close();
});

/* ---------------- çalıştırıcı ---------------- */
(async () => {
  await new Promise(r => server.listen(0, r)); base = 'http://localhost:' + server.address().port;
  browser = await chromium.launch(); let fail = 0;
  const only = process.argv[2];
  for (const [n, fn] of tests) {
    if (only && !n.includes(only)) continue;
    try { await fn(); console.log('  ✓', n); } catch (e) { fail++; console.log('  ✗', n, '\n     ', String(e.message).split('\n')[0]); }
  }
  await browser.close(); server.close();
  console.log(fail ? `\n${fail} test başarısız` : `\nTüm testler geçti (${tests.length})`); process.exit(fail ? 1 : 0);
})();
