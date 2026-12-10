// Servidor local de AlertMe (reto Territorio Previene). Uso: npm start  →  http://localhost:4321
// Variables: PORT (4321), IA=off (sin QVAC), IA_PRECALENTAR=n, CORS_ORIGINS, DEMO=1 (X-Rol sin login), AUTH_DB, SESION_HORAS, CONV_DB.
// Lee .env si existe (ver .env.example), antes de importar el resto: ver server/env.js.
import './env.js';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cargarTodo } from './datos/index.js';
import { crearRutas } from './api/rutas.js';
import { cors, json } from './api/http.js';
import { crearAuth } from './auth/index.js';
import { crearConversaciones } from './conversaciones/index.js';
import { iniciarIA } from './ia/index.js';
import { close as cerrarQVAC } from '@qvac/sdk';
import { iniciarMotor } from './agente/motor.js';
import { iniciarMonitoreo } from './monitoreo/ciclo.js';
import { iniciarDatosAbiertos } from './datos_abiertos/index.js';

const PORT = Number(process.env.PORT || 4321);
// Solo este equipo por defecto. HOST=0.0.0.0 abre la red local (con login; el modo demo se niega fuera de loopback).
const HOST = process.env.HOST || '127.0.0.1';
const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost']);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB = path.join(ROOT, 'web/dist');

const t0 = Date.now();
const datos = await cargarTodo();
console.log(`Datos: ${datos.inmuebles.length} inmuebles, ${datos.plan.length} zonas, ${datos.hogares.length} hogares (${Date.now() - t0} ms)`);
const manejar = crearRutas(datos);
iniciarDatosAbiertos(datos); // contexto de datos.gov.co en segundo plano (DATOS_ABIERTOS=off lo apaga)
iniciarMonitoreo(datos); // ciclo analizar → medir → alertar → avisar (MONITOREO=off lo apaga)
iniciarMotor(datos); // flujos del agente: revisa el clima real y las horas fijas (AGENTE_MOTOR=off lo apaga)
// Rol desde la sesión (cookie). X-Rol solo cuenta con DEMO=1.
const auth = crearAuth({ origenes: (process.env.CORS_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173').split(',').map((s) => s.trim()) });
if (auth.demo && !LOOPBACK.has(HOST)) {
  console.error(`[auth] DEMO=1 no se permite con HOST=${HOST}: cualquiera en la red entraría con cualquier rol sin login. Quite DEMO o use HOST=127.0.0.1.`);
  process.exit(1);
}
const conversaciones = crearConversaciones({ demo: auth.demo });
if (auth.demo) console.log('[auth] modo demo: el rol puede venir de la cabecera X-Rol sin login (solo en este equipo)');

// Si existe la interfaz compilada (web/dist), se sirve en la misma URL.
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json','.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
// APP_HOST (p. ej. app.alertme.gov.co; en local app.localhost:4321) separa la app interna de la web pública:
// la app, el login y /api/auth solo responden en ese subdominio; en cualquier otro host son 404 y la web pública
// no enlaza a la app por ningún lado. Sin APP_HOST (escritorio, pruebas) todo sigue en el mismo origen, bajo /app.
const APP_HOST = String(process.env.APP_HOST ?? '').trim().toLowerCase();
const RUTA_APP = /^\/app(\/|$)/;
const esHostApp = (req) => !APP_HOST || String(req.headers.host ?? '').toLowerCase() === APP_HOST;
function noEncontrado(res) { json(res, { error: 'No encontrado.' }, 404); }

async function estatico(res, pathname, enApp = true) {
  const login = pathname === '/login' || pathname === '/login/';
  if (APP_HOST && !enApp && (login || RUTA_APP.test(pathname))) return noEncontrado(res);
  if (login) { res.writeHead(302, { Location: '/app/login' }); return res.end(); }
  const f = path.resolve(WEB, '.' + path.posix.normalize(pathname));
  if (f !== WEB && !f.startsWith(WEB + path.sep)) return json(res, { error: 'Prohibido' }, 403);
  // Fallback de SPA: /app/* → la app interna (web/app/index.html); lo demás → la landing pública (web/index.html).
  const shell = RUTA_APP.test(pathname) ? 'app/index.html' : 'index.html';
  // En el subdominio de la app no hay landing: lo que no sea un archivo ni /app/* lleva a /app/.
  const aApp = () => { res.writeHead(302, { Location: '/app/' }); res.end(); };
  if (APP_HOST && enApp && pathname === '/') return aApp();
  for (const c of [f, path.join(WEB, shell)]) {
    if (APP_HOST && enApp && c !== f && shell === 'index.html') return aApp();
    try {
      const st = await fs.stat(c);
      if (!st.isFile()) continue;
      res.writeHead(200, { 'Content-Type': TIPOS[path.extname(c)] || 'application/octet-stream' });
      return res.end(await fs.readFile(c));
    } catch {}
  }
  json(res, { error: 'No encontrado. La API está en /api (ver docs/api.md).' }, 404);
}

// Fondo de calles sin internet (scripts/basemap-offline.mjs → data/basemap, fuera de git).
// Una tesela que no existe (fuera de la caja del territorio) responde 204: el mapa la deja vacía sin error.
const BASEMAP = path.join(ROOT, 'data/basemap');
async function basemap(res, pathname) {
  const f = path.resolve(BASEMAP, '.' + path.posix.normalize(pathname.slice('/basemap'.length)));
  if (!f.startsWith(BASEMAP + path.sep)) return json(res, { error: 'Prohibido' }, 403);
  try {
    const buf = await fs.readFile(f);
    res.writeHead(200, { 'Content-Type': f.endsWith('.json') ? 'application/json' : 'application/vnd.mapbox-vector-tile', 'Cache-Control': 'public, max-age=86400' });
    return res.end(buf);
  } catch {
    if (f.endsWith('.json')) return json(res, { error: 'Sin fondo offline: corra node scripts/basemap-offline.mjs' }, 404);
    res.writeHead(204); return res.end();
  }
}

// Cabeceras de seguridad en todas las respuestas: sin incrustar la app en otros sitios (clickjacking), sin adivinar tipos,
// sin filtrar la URL a terceros y solo los permisos del navegador que la app usa (micrófono para la voz, ubicación para fotos).
const COOKIE_SEGURA = ['1', 'true', 'si', 'sí', 'on'].includes(String(process.env.COOKIE_SEGURA ?? '').trim().toLowerCase());
function cabecerasSeguras(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'");
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self), payment=(), usb=(), interest-cohort=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  if (COOKIE_SEGURA) res.setHeader('Strict-Transport-Security', 'max-age=15552000'); // solo detrás de HTTPS (Caddy)
}

const server = http.createServer(async (req, res) => {
  cabecerasSeguras(res);
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { // Host o ruta inválidos: 400, sin tumbar el proceso
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' }); return res.end('{"error":"Petición inválida"}');
  }
  try {
    cors(req, res);
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    const ctx = auth.contexto(req);
    res.setHeader('X-Rol-Efectivo', ctx.rol);
    const enApp = esHostApp(req);
    if (!enApp && url.pathname.startsWith('/api/auth/')) return noEncontrado(res);
    if (url.pathname.startsWith('/api/')) return (await auth.manejar(req, res, url, ctx)) || (await conversaciones.manejar(req, res, url, ctx)) || await manejar(req, res, url, ctx.rol);
    if (url.pathname.startsWith('/basemap/')) return await basemap(res, url.pathname);
    return await estatico(res, url.pathname, enApp);
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500 && !e.detalles?.codigo) console.error(e);
    if (!res.headersSent) json(res, { error: e.message, ...e.detalles }, status);
    else res.end();
  }
});

server.listen(PORT, HOST, () => {
  const { port } = server.address();
  process.send?.({ tipo: 'escuchando', puerto: port });
  console.log(`AlertMe API en http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${port}  (docs/api.md)${LOOPBACK.has(HOST) ? ' · solo este equipo' : ` · abierto en la red (${HOST})`}`);
  // La IA carga en segundo plano: el servidor responde desde ya y /api/estado muestra el progreso.
  iniciarIA(datos).catch((e) => console.error('[ia] no se pudo iniciar', e));
});

let cerrando = false;
const cerrar = async () => {
  if (cerrando) return;
  cerrando = true;
  server.close();
  server.closeAllConnections();
  setTimeout(() => process.exit(0), 3500).unref();
  try { await cerrarQVAC(); } catch { /* El worker puede haberse cerrado antes. */ }
  process.exit(0);
};
process.on('SIGINT', cerrar);
process.on('SIGTERM', cerrar);
process.on('disconnect', cerrar);
