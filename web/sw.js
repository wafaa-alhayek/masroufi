// The single app that used to live at /app/ registered this worker. Masroufi
// is now two apps with their own workers (money/sw.js, kitchen/sw.js), so this
// one clears its old cache and steps aside.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.delete("masroufi-shell-v2")
      .then(() => self.registration.unregister())
      .then(() => self.clients.matchAll())
      .then((clients) => clients.forEach((c) => c.navigate(c.url)))
  );
});
