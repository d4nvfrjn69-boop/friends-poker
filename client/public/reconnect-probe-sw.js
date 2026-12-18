// Reconnect readiness probe. A browser writes a console error for every WebSocket, fetch, XHR or image request that is
// refused while the server is down, but a failed fetch made by a service worker is not logged on the page (checked in
// Playwright WebKit, http and self-signed https). The page asks this worker whether /healthz answers, and opens the
// WebSocket again only when it does, so a restart does not fill the console with refused-connection errors.
// The worker caches nothing and handles no fetch events.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('message', (e) => {
  const port = e.ports && e.ports[0];
  if (!port || !e.data || e.data.t !== 'probe') return;
  e.waitUntil(
    fetch('/healthz', { cache: 'no-store' }).then(
      (r) => port.postMessage({ ok: r.ok }),
      () => port.postMessage({ ok: false }),
    ),
  );
});
