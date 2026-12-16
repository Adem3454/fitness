/* Antrenman Takip: service worker
   - HTML için önce ağ (her zaman güncel), ağ yoksa önbellek
   - diğer dosyalar için önbellek + arkaplanda yenile
   - yeni sürüm kendiliğinden devreye girmez; uygulama "Yenile" bildirimi gösterir */
const CACHE = 'fit-v15';
const CORE = ['./', './index.html', './manifest.json', './body-base.webp'];
const CDN = [
  'https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js'
];

self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(async c => {
    await Promise.all(CORE.map(u => fetch(u, { cache: 'reload' }).then(r => r.ok && c.put(u, r)).catch(() => {})));
    await Promise.all(CDN.map(u => fetch(u, { mode: 'no-cors' }).then(r => c.put(u, r)).catch(() => {})));
  })
));

self.addEventListener('message', e => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });

self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x)))).then(() => clients.claim())
));

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (r.mode === 'navigate' || (u.origin === location.origin && /\/(index\.html)?$/.test(u.pathname))) {
    e.respondWith(
      fetch(u.href, { cache: 'no-cache' })
        .then(res => { if (res.ok) { const cl = res.clone(); caches.open(CACHE).then(c => c.put('./index.html', cl)); } return res; })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }
  e.respondWith(caches.match(r, { ignoreSearch: true }).then(hit => {
    const net = fetch(r).then(res => {
      if (res && (res.ok || res.type === 'opaque')) { const cl = res.clone(); caches.open(CACHE).then(c => c.put(r, cl)); }
      return res;
    }).catch(() => hit);
    if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
    return net;
  }));
});
