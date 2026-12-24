const CACHE = "smishield-instrument-v6";
const FILES = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./slowly.js",
  "./three.module.min.js",
  "./model.json",
  "./metrics.json",
  "./robustness.json",
  "./manifest.webmanifest",
  "./favicon.svg",
  "./fonts/archivo-var.woff2",
  "./fonts/plex-mono-400.woff2",
  "./fonts/plex-mono-600.woff2",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  event.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
      return res;
    }).catch(() => caches.match("./index.html"))),
  );
});
