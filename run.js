/* Antrenman Takip: uçtan uca testler (Playwright + Chromium)
   Çalıştırma:  npm install  →  npx playwright install chromium  →  npm test
   Uygulamayı yerel bir sunucudan açar, internet erişimini keser (CDN'ler yüklenmez) ve gerçek tıklamalarla dener. */
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };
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
test('açılış: Tailwind yok, konsol hatası yok, 4 sekme ve program günleri görünür', async () => {
  const pg = await open();
  eq(await pg.locator('script[src*=tailwind]').count(), 0, 'Tailwind hâlâ yükleniyor');
  eq(await pg.locator('#tb button').count(), 4);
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
  await pg.setInputFiles('input[type=file][accept*=json]', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{bozuk') }).catch(() => {});
  await pg.evaluate(() => go(3)); await pg.setInputFiles('input[type=file][accept*=json]', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{bozuk') });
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
  const t = await pg.evaluate(() => ({ top: suggest().list[0].p.name, bacak: wkSets()['Bacak'], mini: document.querySelectorAll('.mini svg').length }));
  ok(t.top !== 'Legs', 'yorgun bacak önerildi: ' + t.top); ok(t.bacak > 0, 'bacak seti sayılmadı'); eq(t.mini, 2);
  const txt = await pg.locator('#main').innerText(); ok(/Bugün ne çalışmalı/.test(txt) && /Haftalık kas hedefi/.test(txt), 'kartlar yok'); eq(pg.errors, []); await pg.ctx.close();
});
test('Strong CSV içe aktarma: ısınma seti, lb→kg, tekrar eklemeyi engelleme', async () => {
  const pg = await open();
  const csv = 'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE\n2024-03-01 18:00:00,Push,1h 5m,Bench Press (Barbell),1,60,10,0,0,,,\n2024-03-01 18:00:00,Push,1h 5m,Bench Press (Barbell),2,60,8,0,0,,,\n2024-03-01 18:00:00,Push,1h 5m,Overhead Press (Barbell),W,20,10,0,0,,,\n';
  const r = await pg.evaluate(c => { const R = csvToLogs(c, 'kg'); const l = R.logs[0]; return { n: R.logs.length, ex: l.ex.map(e => e.name + ':' + e.sets.map(s => s.t + s.w + 'x' + s.r).join(',')), vol: l.vol, dur: l.dur, day: !!l.dayId } }, csv);
  eq(r.n, 1); eq(r.ex, ['Bench Press:Ç60x10,Ç60x8', 'Overhead Press:I20x10']); eq(r.vol, 1080); eq(r.dur, 65 * 60000); ok(r.day, 'Push günü eşleşmedi');
  const lb = await pg.evaluate(c => csvToLogs(c, 'lb').logs[0].ex[0].sets[0].w, csv); eq(lb, 27.22, 'lb→kg');
  pg.on('dialog', d => d.accept());
  await pg.evaluate(c => { go(3); impCSV(new File([c], 'strong.csv')); }, csv); await pg.waitForSelector('text=antrenmanı ekle'); await pg.getByText('antrenmanı ekle').click(); await pg.waitForTimeout(500);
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
