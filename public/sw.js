/* Service Worker para Calendario Compartido (PWA + notificaciones web) */

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const scopeUrl = self.registration?.scope || '/';
  const targetUrl =
    typeof data.url === 'string' && data.url
      ? new URL(data.url, scopeUrl).href
      : scopeUrl;

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          if (client.url && 'focus' in client) {
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});

self.addEventListener('push', (event) => {
  const scopeUrl = self.registration?.scope || '/';
  const iconUrl = new URL('icon-192.png', scopeUrl).href;
  let title = 'Calendario Compartido';
  let body = 'Tienes una actualización en tu calendario.';
  let data = { url: scopeUrl };

  if (event.data) {
    try {
      const payload = event.data.json();
      if (typeof payload.title === 'string' && payload.title.trim()) {
        title = payload.title;
      }
      if (typeof payload.body === 'string' && payload.body.trim()) {
        body = payload.body;
      }
      if (payload.data && typeof payload.data === 'object') {
        data = { url: scopeUrl, ...payload.data };
      }
    } catch {
      const text = event.data.text();
      if (text && text.trim()) {
        body = text.trim();
      }
    }
  }

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: iconUrl,
      badge: iconUrl,
      data,
    })
  );
});
