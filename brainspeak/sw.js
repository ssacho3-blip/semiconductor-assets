const CACHE_NAME = "brainspeak-v5.2.6-static";
const CACHE_PREFIX = "brainspeak-";

// Mandatory core app shell & V4 modules: installation MUST fail cleanly if any core asset fails to cache (P0-05).
const CORE_ASSETS = [
  "./",
  "./index.html",
  "./styles/v4-workbench.css",
  "./manifest.webmanifest",
  "./icon.svg",
  "./data/corpus_pack_v4.json",
  "./audio/v4_voice_sprites.json",
  "./src/generated/exam-phases.js",
  "./src/v3-arena-viewmodel.js",
  "./src/brainspeak-viewmodel.js",
  "./src/practice-tokenizer.js",
  "./src/script-schedule-viewmodel.js",
  "./src/script-practice-viewmodel.js",
  "./src/v4-app-viewmodel.js",
  "./src/v4-survey-viewmodel.js",
  "./src/edition-config.js",
  "./src/byok-ai-client.js",
  "./src/v4-byok-settings-panel.js",
  "./src/v4-migration.js",
  "./src/v4-sync-backup.js",
  "./src/v4-prosody-chart.js",
  "./src/v4-analytics-drawer.js",
  "./src/v4-step3-coach.js",
  "./src/v4-step3-memorize.js",
  "./src/offline-exam-helper.js",
  "./src/offline-script-builder.js",
  "./src/offline-v4-scripts-handler.js",
  "./src/offline-v4-cards-handler.js",
  "./src/offline-v4-router.js",
  "./src/idb-outbox.js",
  "./src/api-client.js",
  "./src/offline-script-fallback.js",
  "./src/offline-core.js",
  "./src/tts-cache.js",
  "./src/neural-voice-player.js",
  "./src/speech-playback.js",
  "./src/audio-bridge.js",
  "./src/recorder-worklet.js",
  "./src/v4-step1-view.js",
  "./src/v4-step2-draft-panel.js",
  "./src/v4-step2-drawers.js",
  "./src/v4-step2-practice-panel.js",
  "./src/v4-step2-voice-coach.js",
  "./src/v4-step2-view.js",
  "./src/v4-step3-view.js",
  "./src/v4-step4-history-panel.js",
  "./src/v4-step4-report-panel.js",
  "./src/v4-step4-view.js",
  "./src/v4-settings-drawer.js",
  "./src/app.js",
];

// Optional pre-baked audio & icon assets: best-effort caching so an optional MP3 never bricks installation.
const OPTIONAL_ASSETS = [
  "./styles.css",
  "./icons/icon-192.png",
  "./audio/q01_intro.mp3",
  "./audio/q01_intro_daily.mp3",
  "./audio/q01_intro_interests.mp3",
  "./audio/q01_intro_neighborhood.mp3",
  "./audio/fast10_q1_survey_desc.mp3",
  "./audio/fast10_q2_unexpected_past.mp3",
  "./audio/fast10_q3_roleplay_q12.mp3",
  "./audio/v4_voice_sprite_0.mp3",
  "./audio/v4_voice_sprite_1.mp3",
  "./audio/v4_voice_sprite_2.mp3",
  "./audio/v4_voice_sprite_3.mp3",
  "./audio/v4_voice_sprite_4.mp3",
  "./audio/v4_voice_sprite_5.mp3",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await cache.addAll(CORE_ASSETS);
      await Promise.allSettled(OPTIONAL_ASSETS.map((url) => cache.add(url)));
      await self.skipWaiting();
    }),
  );
});

// Purge ONLY BrainSpeak-owned stale caches (never touch unrelated origin caches) and claim open clients.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME)
            .map((k) => caches.delete(k)),
        ),
      )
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
