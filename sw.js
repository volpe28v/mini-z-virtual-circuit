// Service Worker: 初回読み込み後はオフラインでも動く。配置ディレクトリがスコープになる。
// ファイル構成を変えたら ASSETS を更新し、CACHE のバージョンを上げる。
const CACHE = 'mzvc-v47';
const ASSETS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/style.css',
  'js/main.js',
  'js/settings.js',
  'js/track.js',
  'js/vehicle.js',
  'js/camera.js',
  'js/marks.js',
  'js/smoke.js',
  'js/weather.js',
  'js/daylight.js',
  'js/skids.js',
  'js/padart.js',
  'js/textures.js',
  'js/chunks.js',
  'js/rng.js',
  'js/quality.js',
  'js/renderer.js',
  'js/render/geometry.js',
  'js/render/patterns.js',
  'js/render/road.js',
  'js/render/tunnel.js',
  'js/render/bridge.js',
  'js/render/beach.js',
  'js/render/pad.js',
  'js/render/garage.js',
  'js/render/manga.js',
  'js/render/manga-scenery.js',
  'js/render/manga-fx.js',
  'js/manga-fx.js',
  'js/gallery.js',
  'js/render/manga-gallery.js',
  'js/render/markings.js',
  'js/render/lighting.js',
  'js/render/particles.js',
  'js/render/debug.js',
  'js/ui.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(ASSETS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// ネットワーク優先。取得できたらキャッシュを更新し、オフライン時はキャッシュから返す。
// (更新がすぐ反映され、初回読み込み後はオフラインでも動く)
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    // no-cache: ブラウザの HTTP キャッシュ (GitHub Pages は max-age=600) に頼らず、毎回サーバーに再検証する
    fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() =>
        caches
          .match(req, { ignoreSearch: true })
          .then((hit) => hit || (req.mode === 'navigate' ? caches.match('index.html') : Response.error())),
      ),
  );
});
