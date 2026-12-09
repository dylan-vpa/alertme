// Servidor local de Territorio Previene. Uso: npm start  →  http://localhost:4321
// Variables: PORT (4321), IA=off (sin QVAC), IA_PRECALENTAR=n, CORS_ORIGINS.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cargarTodo } from './datos/index.js';
import { crearRutas } from './api/rutas.js';
import { cors, json } from './api/http.js';
import { rolDe } from './api/privacidad.js';
import { iniciarIA } from './ia/index.js';

const PORT = Number(process.env.PORT || 4321);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB = path.join(ROOT, 'web/dist');

const t0 = Date.now();
const datos = await cargarTodo();
console.log(`Datos: ${datos.inmuebles.length} inmuebles, ${datos.plan.length} zonas, ${datos.hogares.length} hogares (${Date.now() - t0} ms)`);
const manejar = crearRutas(datos);

// Si existe la interfaz compilada (web/dist), se sirve en la misma URL.
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json','.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
async function estatico(res, pathname) {
  const f = path.resolve(WEB, '.' + path.posix.normalize(pathname));
  if (!f.startsWith(WEB)) return json(res, { error: 'Prohibido' }, 403);
  // Fallback de SPA: /app/* → la app interna (web/app/index.html); lo demás → la landing pública (web/index.html).
  const shell = /^\/app(\/|$)/.test(pathname) ? 'app/index.html' : 'index.html';
  for (const c of [f, path.join(WEB, shell)]) {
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
  if (!f.startsWith(BASEMAP)) return json(res, { error: 'Prohibido' }, 403);
  try {
    const buf = await fs.readFile(f);
    res.writeHead(200, { 'Content-Type': f.endsWith('.json') ? 'application/json' : 'application/vnd.mapbox-vector-tile', 'Cache-Control': 'public, max-age=86400' });
    return res.end(buf);
  } catch {
    if (f.endsWith('.json')) return json(res, { error: 'Sin fondo offline: corra node scripts/basemap-offline.mjs' }, 404);
    res.writeHead(204); return res.end();
  }
}

const server = http.createServer(async (req, res) => {
  cors(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const rol = rolDe(req);
  res.setHeader('X-Rol-Efectivo', rol);
  try {
    if (url.pathname.startsWith('/api/')) return await manejar(req, res, url, rol);
    if (url.pathname.startsWith('/basemap/')) return await basemap(res, url.pathname);
    return await estatico(res, url.pathname);
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500) console.error(e);
    if (!res.headersSent) json(res, { error: e.message }, status);
    else res.end();
  }
});

server.listen(PORT, () => {
  console.log(`Territorio Previene API en http://localhost:${PORT}  (docs/api.md)`);
  // La IA carga en segundo plano: el servidor responde desde ya y /api/estado muestra el progreso.
  iniciarIA(datos).catch((e) => console.error('[ia] no se pudo iniciar', e));
});

const cerrar = () => { server.close(); process.exit(0); };
process.on('SIGINT', cerrar);
process.on('SIGTERM', cerrar);
