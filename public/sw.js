// Guarda la aplicación y el motor para que abra al instante y funcione sin conexión.
const CACHE = 'repaso-v3'
// Aparte, para no volver a bajar 100 MB cuando cambia la aplicación.
const ENGINE = 'repaso-motor-19'
const CORE = ['./', './openings.json', './manifest.webmanifest', './icon.svg',
  './engine-host.js',
  ...['w', 'b'].flatMap((c) => [...'KQRBNP'].map((p) => `./pieces/${c}${p}.svg`))]

// Con estas cabeceras el navegador permite que Stockfish use varios hilos.
function isolated(res) {
  if (!res || !res.body || res.type === 'opaque') return res
  const headers = new Headers(res.headers)
  headers.set('Cross-Origin-Opener-Policy', 'same-origin')
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp')
  headers.set('Cross-Origin-Resource-Policy', 'same-origin')
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
}

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    await cache.addAll(CORE)
    await (await caches.open(ENGINE)).addAll(['./engine/stockfish-19-lite-single.js', './engine/stockfish-19-lite-single.0.wasm'])
    // El nombre de estos ficheros cambia en cada versión: se leen de la propia página.
    const html = await (await cache.match('./')).text()
    await cache.addAll([...html.matchAll(/(?:src|href)="(\.\/assets\/[^"]+)"/g)].map((m) => m[1]))
    await self.skipWaiting()
  })())
})
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith('repaso-') && k !== CACHE && k !== ENGINE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()))
})
self.addEventListener('fetch', (e) => {
  const { request } = e
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return
  const store = request.url.includes('/engine/') ? ENGINE : CACHE
  const keep = (key) => (res) => {
    if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(store).then((c) => c.put(key, copy)).catch(() => {})) }
    return res
  }
  // La página: primero la red, para recibir las versiones nuevas; sin conexión, la guardada.
  if (request.mode === 'navigate') {
    // Sin la parte «?text=…»: lo compartido no sale del dispositivo.
    e.respondWith(fetch('./').then(keep('./')).catch(() => caches.match('./')).then(isolated))
    return
  }
  e.respondWith(caches.match(request, { ignoreVary: true }).then((hit) => hit ?? fetch(request).then(keep(request))).then(isolated))
})
