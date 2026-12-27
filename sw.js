// Минимальный service worker — кэширует "оболочку" приложения для оффлайн-старта.
// Данные (павильоны, отправка чекинов) требуют сети.
const CACHE = 'priemka-v17';
const SHELL = ['./', 'index.html', 'app.js', 'manifest.json', 'vendor/qrcode.js', 'vendor/supabase.js', 'vendor/qr-scanner.umd.min.js', 'vendor/qr-scanner-worker.min.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(()=>self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
  ).then(()=>self.clients.claim()));
});

self.addEventListener('fetch', e => {
  if(e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if(url.hostname.includes('supabase.co')) return; // база всегда через сеть

  // HTML и app.js — сначала сеть (чтобы обновления доходили сразу), кэш — только при оффлайне
  const isShellCode = e.request.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('.html') || url.pathname.endsWith('app.js');
  if(isShellCode){
    e.respondWith(
      fetch(e.request).then(res => {
        if(res.ok && url.origin === location.origin){
          const clone = res.clone();
          caches.open(CACHE).then(c => c.put(e.request, clone));
        }
        return res;
      }).catch(() => caches.match(e.request).then(r => r || caches.match('index.html')))
    );
    return;
  }

  // остальная статика — с кэша, но в фоне обновляем кэш из сети
  e.respondWith(
    caches.match(e.request).then(cached => {
      const net = fetch(e.request).then(res => {
        if(res.ok && url.origin === location.origin){
          const clone = res.clone();
          caches.open(CACHE).then(c => c.put(e.request, clone));
        }
        return res;
      }).catch(() => cached);
      return cached || net;
    })
  );
});
