// Service Worker - PWA için gerekli
// Arka planda çalışma + ana ekrana yükleme desteği

const CACHE = 'taksi-durak-v1';

// Service Worker kurulunca cache hazırla
self.addEventListener('install', e => {
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(clients.claim());
});

// Network-first stratejisi (canlı veri için)
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request).catch(() => caches.match(e.request))
  );
});

// Background Sync için placeholders (ileride kullanılabilir)
self.addEventListener('sync', e => {
  if (e.tag === 'location-sync') {
    console.log('Background sync tetiklendi');
  }
});

// Push notification desteği (ileride)
self.addEventListener('push', e => {
  const data = e.data ? e.data.text() : 'Yeni bildirim';
  e.waitUntil(
    self.registration.showNotification('Taksi Durağı', { body: data })
  );
});