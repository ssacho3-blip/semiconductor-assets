const CACHE_NAME = "brainspeak-v3.2.0-static";
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./manifest.webmanifest",
  "./icon.svg",
  "./icons/icon-192.png",
  "./audio/q01_intro.mp3",
  "./audio/q01_intro_daily.mp3",
  "./audio/q01_intro_interests.mp3",
  "./audio/q01_intro_neighborhood.mp3",
  "./audio/fast10_q1_survey_desc.mp3",
  "./audio/fast10_q2_unexpected_past.mp3",
  "./audio/fast10_q3_roleplay_q12.mp3",
  "./src/generated/exam-phases.js",
  "./src/v3-arena-viewmodel.js",
  "./src/brainspeak-viewmodel.js",
  "./src/idb-outbox.js",
  "./src/api-client.js",
  "./src/offline-script-fallback.js",
  "./src/offline-core.js",
  "./src/speech-playback.js",
  "./src/audio-bridge.js",
  "./src/recorder-worklet.js",
  "./src/onboarding-view.js",
  "./src/home-view.js",
  "./src/cbt-hub-helpers.js",
  "./src/cbt-arena-view.js",
  "./src/report-view.js",
  "./src/wizard-view.js",
  "./src/roleplay-view.js",
  "./src/script-studio-view.js",
  "./src/story-view.js",
  "./src/shadow-lab-view.js",
  "./src/fsrs-arena-view.js",
  "./src/backup-settings-view.js",
  "./src/app.js",
];

// Immediately stage new service worker; active recording arenas defer page reload safely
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
