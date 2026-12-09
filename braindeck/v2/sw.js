/* BrainDeck V2.0 Official Release — Web-Only Offline Service Worker (Wave W4/W7).
 * Strictly registered ONLY on Web/iOS PWA (NEVER inside native Android Capacitor WebView).
 */
const CACHE_NAME = "braindeck-v2-shell-v2.8.0-b230";
const V2_SHELL_ASSETS = [
  "./",
  "./index.html",
  "./licenses.html",
  "./styles.css",
  "./manifest.json",
  "./blob_store.js",
  "./native_bridge.js",
  "./app.js",
  "./auto_update_view.js",
  "./print_studio_view.js",
  "./library_view.js",
  "./deck_crud_view.js",
  "./study_analytics_view.js",
  "./ocr_card_view.js",
  "./persona_home_view.js",
  "./study_enhancements_view.js",
  "./daily_loop_view.js",
  "./deck_options_and_undo_view.js",
  "./domain/route_guard.js",
  "./domain/parental_gate.js",
  "./domain/mini_session_fsm.js",
  "./domain/print_table_parser.js",
  "./domain/image_occlusion.js",
  "./domain/study_interactions.js",
  "./domain/share_codec.js",
  "./domain/srs_scheduler.js",
  "./domain/study_policy.js",
  "./domain/day_outcome.js",
  "./viewmodels/shell_persistence.js",
  "./viewmodels/shell_viewmodel.js",
  "./viewmodels/print_studio_viewmodel.js",
  "./viewmodels/card_presenter_viewmodel.js",
  "./viewmodels/library_viewmodel.js",
  "./viewmodels/persona_home_viewmodel.js",
  "./viewmodels/fsrs_preview_viewmodel.js",
  "./viewmodels/deck_crud_viewmodel.js",
  "./viewmodels/auto_update_viewmodel.js",
  "./viewmodels/study_analytics_viewmodel.js",
  "./viewmodels/ocr_card_viewmodel.js",
  "../modules/rust_wasm_core.js",
  "../wasm/braindeck_core.wasm",
  "../icon.svg",
  "../privacy.html"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(V2_SHELL_ASSETS))
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "BRAINDECK_SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => (key.startsWith("braindeck-v2-") && key !== CACHE_NAME ? caches.delete(key) : Promise.resolve()))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;
  if (url.pathname.endsWith("/ota_manifest.json") || url.pathname.endsWith("/sw.js")) return;

  event.respondWith(
    caches
      .match(req, { ignoreSearch: true })
      .catch(() => undefined)
      .then((cached) => {
      if (cached) return cached;
      return fetch(req)
        .then((res) => {
          if (res && res.status === 200 && res.type === "basic") {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          }
          return res;
        })
        .catch(() => {
          if (req.mode !== "navigate") return Response.error();
          return caches
            .open(CACHE_NAME)
            .then((cache) => cache.match("./index.html"))
            .catch(() => null)
            .then(
              (fallback) =>
                fallback ||
                new Response("BrainDeck V2 Offline", {
                  status: 503,
                  headers: { "Content-Type": "text/plain; charset=utf-8" },
                })
            );
        });
    })
  );
});
