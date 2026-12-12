const CACHE_NAME = "voxprep-v2-static";
const ASSETS = [
  "./",
  "./styles.css",
  "./manifest.webmanifest",
  "./src/app.js",
  "./src/api-client.js",
  "./src/offline-core.js",
  "./src/audio-bridge.js",
  "./src/recorder-worklet.js",
  "./src/exam-view.js",
  "./src/drill-view.js",
  "./src/shadow-fsrs-view.js",
  "./src/voxprep-viewmodel.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).catch(() => {}));
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" || event.request.url.includes("/api/")) return;
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request)),
  );
});
