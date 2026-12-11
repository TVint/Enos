/* =========================================================================
   ENOS ENERGIA — PROGRESSIVE WEB APP SERVICE WORKER (sw.js)
   Strategia ibrida:
   - Network-First con fallback cache + offline.html per documenti HTML e components/
   - Cache-First (con aggiornamento in background) per asset statici (CSS, JS, SVG, IMG)
   ========================================================================= */

const CACHE_VERSION = 'enos-pwa-v1.1.5';
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;

const PRECACHE_ASSETS = [
    './',
    './index.html',
    './chi-siamo.html',
    './cte.html',
    './preventivo.html',
    './contatti.html',
    './blog.html',
    './privacy.html',
    './offline.html',
    './manifest.json',
    './components/header.html',
    './components/footer.html',
    './css/style.css',
    './css/hero-animations.css',
    './css/cte.css',
    './css/preventivo.css',
    './js/crm-config.js',
    './js/main.js',
    './js/hero-engine.js',
    './js/preventivo.js',
    './img/logo_enos_white.svg',
    './img/logo_enos.svg',
    './img/icon-192.png',
    './img/icon-512.png'
];

// 1. INSTALLAZIONE: precache dell'app shell
self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(STATIC_CACHE)
            .then((cache) => {
                // Usa addAll tollerante ai singoli errori per non bloccare l'installazione
                return Promise.allSettled(
                    PRECACHE_ASSETS.map((url) =>
                        cache.add(url).catch(() => null)
                    )
                );
            })
            .then(() => self.skipWaiting())
    );
});

// 2. ATTIVAZIONE: pulizia delle cache obsolete
self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) =>
                Promise.all(
                    keys
                        .filter((key) => key !== STATIC_CACHE && key !== RUNTIME_CACHE)
                        .map((oldKey) => caches.delete(oldKey))
                )
            )
            .then(() => self.clients.claim())
    );
});

// Helper: identifica se la richiesta è un asset statico
function isStaticAsset(url) {
    return /\.(css|js|svg|png|jpe?g|webp|woff2?|ico)$/i.test(url.pathname);
}

// Helper: identifica HTML o componenti modulari
function isHtmlOrComponent(request, url) {
    return (
        request.mode === 'navigate' ||
        url.pathname.endsWith('.html') ||
        url.pathname === '/' ||
        url.pathname.includes('/components/')
    );
}

// 3. INTERCETTAZIONE FETCH
self.addEventListener('fetch', (event) => {
    const { request } = event;

    // Ignora metodi non-GET e richieste cross-origin (es. Google Fonts / API esterne)
    if (request.method !== 'GET') return;

    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;

    // Non mettere in cache i PDF pesanti per non saturare la quota mobile
    if (/\.pdf$/i.test(url.pathname)) return;

    // A) Network-First per pagine HTML e componenti (header/footer)
    if (isHtmlOrComponent(request, url)) {
        event.respondWith(
            fetch(request)
                .then((networkResponse) => {
                    if (networkResponse && networkResponse.ok) {
                        const clone = networkResponse.clone();
                        caches.open(RUNTIME_CACHE).then((cache) => {
                            // Normalizza la chiave senza query cache-buster (?v=...)
                            const cleanUrl = url.origin + url.pathname;
                            cache.put(cleanUrl, clone);
                        });
                    }
                    return networkResponse;
                })
                .catch(async () => {
                    const cleanUrl = url.origin + url.pathname;
                    const cached = (await caches.match(request)) || (await caches.match(cleanUrl));
                    if (cached) return cached;
                    if (request.mode === 'navigate') {
                        return caches.match('./offline.html');
                    }
                    return new Response('', { status: 503, statusText: 'Offline' });
                })
        );
        return;
    }

    // B) Cache-First con Stale-While-Revalidate per CSS, JS, SVG, immagini
    if (isStaticAsset(url)) {
        event.respondWith(
            caches.match(request).then((cachedResponse) => {
                const fetchPromise = fetch(request)
                    .then((networkResponse) => {
                        if (networkResponse && networkResponse.ok) {
                            const clone = networkResponse.clone();
                            caches.open(STATIC_CACHE).then((cache) => cache.put(request, clone));
                        }
                        return networkResponse;
                    })
                    .catch(() => null);

                return cachedResponse || fetchPromise;
            })
        );
    }
});
