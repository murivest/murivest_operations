/* Murivest Operations — service worker.
   Handles Web Push (device notifications in the OS notification bar/shade,
   even when the app is closed) and app installability. Page content is always
   fetched from the network so staff never see a stale cached app shell. */

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  // Network passthrough (required for installability); no stale caching.
  // Swallow network failures (e.g. a CORS-blocked background call) so they
  // surface as a plain 503 response instead of uncaught promise noise.
  event.respondWith(
    fetch(event.request).catch(() => new Response("", { status: 503 })),
  );
});

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (_) {
    payload = { body: event.data ? event.data.text() : "" };
  }

  const title = payload.title || "Murivest Operations";
  const url = payload.url || "/app/notifications";
  const options = {
    body: payload.body || "",
    icon: payload.icon || "/icons/app-icon-192x192.png",
    badge: payload.badge || "/icons/app-icon-192x192.png",
    tag: payload.tag || undefined,
    renotify: Boolean(payload.tag),
    timestamp: payload.timestamp || Date.now(),
    data: { url },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || "/app/notifications";
  const absolute = new URL(target, self.location.origin).href;

  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of clients) {
        if (client.url.startsWith(self.location.origin) && "focus" in client) {
          if ("navigate" in client) {
            try { await client.navigate(absolute); } catch (_) { /* use focus only */ }
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(absolute);
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});
