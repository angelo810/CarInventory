// Service worker mínimo: lo exigen algunos navegadores (Samsung Internet) para instalar la página como app.
// No guarda nada en caché: siempre se ve la información al día.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  if (event.request.mode === "navigate") event.respondWith(fetch(event.request));
});
