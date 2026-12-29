// Only the app shell belongs here. Drawings are stored separately in IndexedDB.
const prefix = "whiteboard-shell-";
const version = prefix + "2";
const root = self.registration.scope;
const shell = ["./", "app.js", "style.css", "db.js", "manifest.webmanifest",
  "icon.svg", "icon-192.png", "icon-512.png", "apple-touch-icon.png"]
  .map(path => new URL(path, root).href);

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(version);
    await cache.addAll(shell.map(url => new Request(url, { cache: "reload" })));
    // Use the updated shell on the next navigation without reloading a live board.
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== version) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  const key = request.mode === "navigate" && [root, root + "index.html"].includes(url.origin + url.pathname)
    ? root : request.url;
  if (!shell.includes(key)) return;
  event.respondWith(caches.open(version).then(async cache => (await cache.match(key)) || fetch(request)));
});
