// Service worker mínimo: guarda solo el "app shell" (HTML, JS, CSS, iconos). Nunca /api/*.
const CACHE = 'previene-shell-v2';
// Landing pública (/) y app interna (/app/).
const SHELL = ['/', '/index.html', '/app/', '/app/index.html', '/manifest.webmanifest', '/favicon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  // Navegación: red primero, el shell si no hay conexión.
  if (e.request.mode === 'navigate') {
    const shell = /^\/app(\/|$)/.test(url.pathname) ? '/app/index.html' : '/index.html';
    e.respondWith(fetch(e.request).catch(() => caches.match(shell)));
    return;
  }
  // Recursos del build (/assets/* llevan hash) e iconos: caché primero.
  if (url.pathname.startsWith('/assets/') || SHELL.includes(url.pathname)) {
    e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request).then((res) => {
      if (res.ok) { const copia = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copia)); }
      return res;
    })));
  }
});
