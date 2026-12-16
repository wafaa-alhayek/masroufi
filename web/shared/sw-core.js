// Offline support, shared by «مصروفي» and «مطبخي». Each app's sw.js sets APP
// and FILES, then imports this. The app shell is cached on install. API reads go to the
// network first and fall back to the last good copy, so every screen opened
// once still opens with no connection. Writes are never cached here: the
// app's own queue (js/api.js) keeps them until they can be sent.
// The API copies are shared: both apps read the same household.
const SHELL = `masroufi-${APP}-shell-v1`;
const DATA = "masroufi-data-v1";

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("masroufi-shell-") || (k.startsWith(`masroufi-${APP}-shell-`) && k !== SHELL)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.pathname.startsWith("/api/")) {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) { const copy = res.clone(); caches.open(DATA).then((c) => c.put(req, copy)); }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || Response.error()))
    );
    return;
  }
  if (url.origin === location.origin) {
    // Shell: network first too, so a new version shows up; cache when offline.
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) { const copy = res.clone(); caches.open(SHELL).then((c) => c.put(req, copy)); }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match("index.html")))
    );
  }
});
