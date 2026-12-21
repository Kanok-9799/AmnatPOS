// Minimal service worker: Chrome and Edge only offer "install as app" (one-click button on the login page)
// for a site that has one. It caches nothing: every request goes to the server as before, so updates show at once.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  if (e.request.mode === "navigate") e.respondWith(fetch(e.request));
});
