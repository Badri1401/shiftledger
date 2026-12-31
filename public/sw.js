// Shows push alerts, and opens the right screen when one is tapped.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => { const d = e.data ? e.data.json() : {}; e.waitUntil(self.registration.showNotification(d.title || 'ShiftLedger', { body: d.body, icon: 'icon-192.png', data: d.link || '#/' })); });
self.addEventListener('notificationclick', (e) => {
  e.notification.close(); const url = new URL(e.notification.data, self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((l) => (l[0] ? l[0].focus().then((c) => c.navigate(url)) : self.clients.openWindow(url))));
});
