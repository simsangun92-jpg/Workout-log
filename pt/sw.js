// PT Member Log 서비스워커 — 네트워크 우선, 오프라인일 때만 캐시
const CACHE = "ptlog-v22";
const CORE = [
  "./", "./index.html", "./app.css", "./config.js",
  "./js/app.js", "./js/store.js", "./js/seed.js", "./js/util.js", "./js/ui.js",
  "./js/charts.js", "./js/compare.js", "./js/ai.js", "./js/weight-ai.js", "./js/workout.js", "./js/quick-parse.js", "./js/member.js", "./js/photo.js", "./js/bodymap.js", "./js/period.js",
  "./manifest.json", "./img/wooni-workout.png", "./icon-192.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(CORE)).catch(() => {}).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Supabase·CDN 등 외부 요청은 캐시하지 않는다
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(req, { cache: "reload" })
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || caches.match("./index.html")))
  );
});
