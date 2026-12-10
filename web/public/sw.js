// Service worker de AlertMe (landing / y app /app/). Guarda el "app shell" y el fondo de calles local; nunca /api/*.
// Las respuestas de la API que el ciudadano consultó se guardan en el navegador desde src/lib/publico.ts, no aquí.
const SHELL_CACHE = 'alertme-shell-v6';
const TESELAS_CACHE = 'alertme-teselas-v1';
const MAX_TESELAS = 3000; // tope de teselas .mvt guardadas; al pasarse se borran las más antiguas
const PAGINAS = ['/', '/index.html', '/app/', '/app/index.html'];
const SHELL = [
  ...PAGINAS,
  '/manifest.webmanifest', '/app/manifest.webmanifest',
  '/favicon.svg', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/apple-touch-icon.png',
];

// JS y CSS que cada página pide al cargar (llevan hash), para que el shell abra sin conexión desde la primera visita.
const recursosDe = (html) => [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);

async function guardar(c, urls) {
  await Promise.all(urls.map(async (u) => {
    try { const r = await fetch(u, { cache: 'no-cache' }); if (r.ok && !r.redirected) await c.put(u, r); } catch {}
  }));
}

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(SHELL_CACHE);
    // Con APP_HOST la web pública no sirve /app/* (404) y el subdominio de la app manda / a /app/ (302):
    // se guarda solo lo que este host sirve de verdad, sin fallar la instalación por lo demás.
    await guardar(c, SHELL);
    const extra = new Set();
    for (const p of ['/index.html', '/app/index.html']) {
      const r = await c.match(p);
      if (r) for (const u of recursosDe(await r.text())) extra.add(u);
    }
    await guardar(c, [...extra]);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const vigentes = new Set([SHELL_CACHE, TESELAS_CACHE]);
    await Promise.all((await caches.keys()).filter((k) => !vigentes.has(k)).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

async function recortarTeselas() {
  const c = await caches.open(TESELAS_CACHE);
  const ks = await c.keys();
  for (const k of ks.slice(0, Math.max(0, ks.length - MAX_TESELAS))) await c.delete(k);
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  // Navegación: red primero (y se refresca la copia del shell); sin conexión, el shell guardado.
  if (e.request.mode === 'navigate') {
    const shell = /^\/app(\/|$)/.test(url.pathname) ? '/app/index.html' : '/index.html';
    e.respondWith(fetch(e.request).then((res) => {
      if (res.ok && !res.redirected && (url.pathname === '/' || url.pathname === '/app/')) {
        const copia = res.clone();
        caches.open(SHELL_CACHE).then((c) => c.put(shell, copia));
      }
      return res;
    }).catch(async () => (await caches.match(shell)) || Response.error()));
    return;
  }

  // Fondo de calles local (/basemap/…): caché primero; lo que se vio con conexión queda para después.
  if (url.pathname.startsWith('/basemap/')) {
    e.respondWith(caches.open(TESELAS_CACHE).then(async (c) => {
      const guardada = await c.match(e.request);
      if (guardada) return guardada;
      const res = await fetch(e.request);
      if (res.ok) c.put(e.request, res.clone()).then(recortarTeselas);
      return res;
    }).catch(async () => (await caches.match(e.request)) || Response.error()));
    return;
  }

  // Recursos del build (/assets/* llevan hash), íconos y manifiestos: caché primero.
  if (url.pathname.startsWith('/assets/') || SHELL.includes(url.pathname)) {
    e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request).then((res) => {
      if (res.ok) { const copia = res.clone(); caches.open(SHELL_CACHE).then((c) => c.put(e.request, copia)); }
      return res;
    })));
  }
});

// ---- Notificaciones push (Web Push con VAPID propio). El servidor manda { titulo, cuerpo, url, etiqueta }.
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { cuerpo: e.data?.text() }; }
  e.waitUntil(self.registration.showNotification(d.titulo || 'AlertMe', {
    body: d.cuerpo || 'Hay una novedad en AlertMe.',
    icon: '/icon-192.png', badge: '/icon-192.png',
    tag: d.etiqueta || 'alertme', renotify: true,
    data: { url: d.url || '/' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const destino = new URL(e.notification.data?.url || '/', self.location.origin).href;
  e.waitUntil((async () => {
    const abiertas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const misma = abiertas.find((c) => c.url.startsWith(destino));
    if (misma) return misma.focus();
    return self.clients.openWindow(destino);
  })());
});
