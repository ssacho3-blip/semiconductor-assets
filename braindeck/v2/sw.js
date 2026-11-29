/* BrainDeck V2.0 Official Release — Web-Only Offline Service Worker (Wave W4/W7).
 * Strictly registered ONLY on Web/iOS PWA (NEVER inside native Android Capacitor WebView).
 */
const CACHE_NAME = "braindeck-v2-shell-v2.0.0-b202";
const V2_SHELL_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./manifest.json",
  "./app.js",
  "./print_studio_view.js",
  "./library_view.js",
  "./persona_home_view.js",
  "./study_enhancements_view.js",
  "./domain/route_guard.js",
  "./domain/parental_gate.js",
  "./domain/mini_session_fsm.js",
  "./domain/print_table_parser.js",
  "./domain/image_occlusion.js",
  "./domain/study_interactions.js",
  "./domain/share_codec.js",
  "./viewmodels/shell_viewmodel.js",
  "./viewmodels/print_studio_viewmodel.js",
  "./viewmodels/library_viewmodel.js",
  "./viewmodels/persona_home_viewmodel.js",
  "../modules/rust_wasm_core.js",
  "../wasm/braindeck_core.wasm",
  "../icon.svg"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(V2_SHELL_ASSETS))
      .then(() => self.skipWaiting())
  );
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

  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.status === 200 && res.type === "basic") {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return res;
      });
    })
  );
});
