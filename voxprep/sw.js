const CACHE_NAME = "voxprep-v2.3.0-static";
const ASSETS = [
  "./",
  "./index.html",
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

// Immediately activate new service worker so web PWA users get OTA updates automatically
self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).catch(() => {}));
});

// Purge stale cache buckets on version bump and claim open clients
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Network-First for static assets (always fresh online, seamless offline fallback when disconnected)
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" || event.request.url.includes("/api/")) return;
  event.respondWith(
    fetch(event.request)
      .then((networkRes) => {
        if (networkRes && networkRes.ok) {
          const clone = networkRes.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
        }
        return networkRes;
      })
      .catch(() => caches.match(event.request)),
  );
});
