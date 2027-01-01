// Keeps the app working offline. Raise the number after changing any file.
const V = 'pine-pocket-22', F = ['./', 'index.html', 'app.js', 'render.js', 'draw.js', 'data.js', 'worker.js', 'starters.js', 'vendor/charts.js', 'vendor/pinets.js', 'data/sample.json', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];
addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(F.map(f => new Request(f, {cache: 'reload'})))).then(() => skipWaiting())));
addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V && x.startsWith('pine-pocket')).map(x => caches.delete(x)))).then(() => clients.claim())));
addEventListener('fetch', e => { if (new URL(e.request.url).origin !== location.origin) return; e.respondWith(caches.match(e.request, {ignoreSearch: true}).then(r => r || fetch(e.request))); });
