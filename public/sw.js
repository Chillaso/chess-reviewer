// Guarda la aplicación y el motor para que abra al instante y funcione sin conexión.
const CACHE = 'repaso-v2'
const CORE = ['./', './openings.json', './manifest.webmanifest', './icon.svg',
  './engine/stockfish-19-lite-single.js', './engine/stockfish-19-lite-single.wasm',
  ...['w', 'b'].flatMap((c) => [...'KQRBNP'].map((p) => `./pieces/${c}${p}.svg`))]

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    await cache.addAll(CORE)
    // El nombre de estos ficheros cambia en cada versión: se leen de la propia página.
    const html = await (await cache.match('./')).text()
    await cache.addAll([...html.matchAll(/(?:src|href)="(\.\/assets\/[^"]+)"/g)].map((m) => m[1]))
    await self.skipWaiting()
  })())
})
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith('repaso-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()))
})
self.addEventListener('fetch', (e) => {
  const { request } = e
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return
  const keep = (key) => (res) => {
    if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(key, copy))) }
    return res
  }
  // La página: primero la red, para recibir las versiones nuevas; sin conexión, la guardada.
  if (request.mode === 'navigate') {
    // Sin la parte «?text=…»: lo compartido no sale del dispositivo.
    e.respondWith(fetch('./').then(keep('./')).catch(() => caches.match('./')))
    return
  }
  e.respondWith(caches.match(request, { ignoreVary: true }).then((hit) => hit ?? fetch(request).then(keep(request))))
})
