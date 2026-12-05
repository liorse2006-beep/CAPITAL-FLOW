var CACHE_NAME = 'vs-v6-private-pages-excluded';
// Only precache paths guaranteed to exist and stay stable across builds.
// Vite fingerprints every JS/CSS bundle with a content hash that changes on
// every build, so those can't be precached by name — they're picked up by
// the runtime cache-on-fetch handler below instead, the first time they're
// requested.
var STATIC_ASSETS = ['/', '/manifest.json', '/favicon.svg', '/icon-192.png', '/icon-512.png', '/default-avatar.svg'];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(STATIC_ASSETS);
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches
      .keys()
      .then(function (names) {
        return Promise.all(
          names
            .filter(function (n) {
              return n !== CACHE_NAME;
            })
            .map(function (n) {
              return caches.delete(n);
            })
        );
      })
      .then(function () {
        return clients.claim();
      })
  );
});

self.addEventListener('fetch', function (event) {
  if (event.request.method !== 'GET') return;
  var url = new URL(event.request.url);
  // Never retain or replay authenticated pages, even while offline. Express
  // routes are case-insensitive, so the exclusion must be case-insensitive too.
  if (url.origin !== self.location.origin || /^\/(?:api|admin|status)(?:\/|$)/i.test(url.pathname)) return;
  event.respondWith(
    fetch(event.request)
      .then(function (response) {
        if (
          response &&
          response.status === 200 &&
          !/no-store|private/i.test(response.headers.get('Cache-Control') || '')
        ) {
          var clone = response.clone();
          caches.open(CACHE_NAME).then(function (cache) {
            cache.put(event.request, clone);
          });
        }
        return response;
      })
      .catch(function () {
        return caches.match(event.request);
      })
  );
});

self.addEventListener('push', function (event) {
  var data = {};
  try {
    data = event.data.json();
  } catch (e) {
    data = {
      title: 'זוהה אות בשוק',
      body: event.data ? event.data.text() : 'פתח את האפליקציה כדי לראות.',
    };
  }

  // Hebrew copy: the notification is laid out right to left, and any
  // fallback text is Hebrew too, like the rest of the app.
  var title = data.title || 'זוהה אות בשוק';
  var options = {
    body: data.body || 'פתח את האפליקציה כדי לראות.',
    dir: 'rtl',
    lang: 'he',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: data.tag || 'volume-alert',
    renotify: true,
    requireInteraction: false,
    vibrate: [100, 50, 100],
    actions: [{ action: 'open', title: 'פתיחה' }],
    data: {
      url: (data.data && data.data.url) || '/',
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var targetUrl = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (var i = 0; i < clientList.length; i++) {
        var c = clientList[i];
        if ('focus' in c) {
          if (typeof c.navigate === 'function') c.navigate(targetUrl);
          return c.focus();
        }
      }
      if (clients.openWindow) return clients.openWindow(targetUrl);
    })
  );
});
