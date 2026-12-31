// Shows daily word goal reminders. Nothing is cached, so the app behaves the same without it.
self.addEventListener('push', (event) => {
  let message = {};
  try {
    message = event.data.json();
  } catch {
    // A push with no readable body still has to show something.
  }
  event.waitUntil(self.registration.showNotification(message.title || 'Story Weavers', {
    body: message.body || 'Your story is waiting.',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: 'daily-word-goal',
    data: { url: message.url || '/library' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/library', self.location.origin);
  if (target.origin !== self.location.origin) return;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = windows.find((client) => new URL(client.url).pathname === target.pathname);
    return open ? open.focus() : self.clients.openWindow(target.href);
  })());
});
