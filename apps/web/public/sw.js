// Only public, immutable fallback resources are cached. Never cache requests from the panel.
const CACHE = 'zfr-public-v3';
const shell = ['/icon.svg', '/offline.html', '/offline-workout.js', '/fonts/estedad.woff2'];
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(shell))
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith('zfr-public-') && k !== CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});
self.addEventListener('fetch', (event) => {
  const req = event.request,
    u = new URL(req.url);
  if (req.method !== 'GET' || u.origin !== self.location.origin || u.pathname.startsWith('/api/'))
    return;
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(
        async () =>
          (await caches.match('/offline.html')) ||
          new Response('آفلاین هستید', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          }),
      ),
    );
  } else if (shell.includes(u.pathname))
    event.respondWith(fetch(req).catch(() => caches.match(u.pathname)));
});
self.addEventListener('push', (event) => {
  let tag = 'zfr';
  try {
    const id = event.data?.json()?.tag;
    if (/^[a-f0-9]{24}$/.test(id)) tag = id;
  } catch {
    /* Generic notification only. */
  }
  event.waitUntil(
    self.registration.showNotification('تیم ظفر', {
      body: 'اعلان تازه‌ای در پنل دارید.',
      lang: 'fa',
      dir: 'rtl',
      tag,
      icon: '/icon.svg',
    }),
  );
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      let path = '/login';
      try {
        const res = await fetch('/api/v1/auth/me', {
          cache: 'no-store',
          credentials: 'same-origin',
        });
        if (res.ok)
          path =
            (await res.json()).user.role === 'coach'
              ? '/coach/notifications'
              : '/student/notifications';
      } catch {
        /* Open the offline fallback if needed. */
      }
      return self.clients.openWindow(path);
    })(),
  );
});
