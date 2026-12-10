// Búsqueda de lugares por nombre con Nominatim (OpenStreetMap): «Estadio Metropolitano», «Parque Venezuela»,
// un barrio. Solo se usa si la integración está activa (Configuración → Integraciones) y el texto no se pudo
// ubicar con el índice local de calles. La petición sale de este servidor y lleva únicamente el texto escrito
// y el nombre del municipio: nunca el teléfono ni la IP de quien consulta.
// Política de uso de Nominatim: máximo 1 consulta por segundo, con caché y un User-Agent que identifique la app.
// NOMINATIM_URL permite apuntar a una instancia propia o a un servicio compatible (con NOMINATIM_LLAVE como `key`).
const AGENTE = 'AlertMe/0.1 (consulta ciudadana de riesgo)';
const ESPERA_MS = 1100;
const VIDA_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE = 300;

const cache = new Map();
let cola = Promise.resolve();
let ultima = 0;

export function baseNominatim(env = process.env) {
  const u = new URL(String(env.NOMINATIM_URL ?? '').trim() || 'https://nominatim.openstreetmap.org');
  if (u.protocol !== 'https:' || u.username || u.password) throw new Error('NOMINATIM_URL debe ser https y sin credenciales');
  return u;
}

const sinTildes = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Lugares que coinciden con el texto dentro de la caja del municipio: [{ etiqueta, detalle, lon, lat, clase }].
 * Lanza si el servicio no responde; el geocodificador sigue entonces con la capa de demostración.
 */
export async function buscarLugares(texto, { caja, municipio, fetchImpl = globalThis.fetch, env = process.env, espera = ESPERA_MS } = {}) {
  const q = String(texto ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (q.length < 3) return [];
  const k = `${sinTildes(q)}|${municipio}`;
  const c = cache.get(k);
  if (c && Date.now() - c.t < VIDA_MS) return c.v;
  const base = baseNominatim(env);
  const url = new URL(`${base.pathname.replace(/\/$/, '')}/search`, base);
  const p = { q: municipio && !sinTildes(q).includes(sinTildes(municipio)) ? `${q}, ${municipio}` : q, format: 'json', limit: '6', countrycodes: 'co', addressdetails: '1', 'accept-language': 'es' };
  if (caja) Object.assign(p, { viewbox: `${caja[0]},${caja[3]},${caja[2]},${caja[1]}`, bounded: '1' });
  const llave = String(env.NOMINATIM_LLAVE ?? '').trim();
  if (llave) p.key = llave;
  url.search = new URLSearchParams(p);
  // Una consulta a la vez y con al menos un segundo entre ellas.
  const turno = cola.then(async () => {
    const falta = ultima + espera - Date.now();
    if (falta > 0) await new Promise((ok) => setTimeout(ok, falta));
    ultima = Date.now();
    const r = await fetchImpl(url, { headers: { 'User-Agent': AGENTE, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(7000) });
    if (!r.ok) throw new Error(`Nominatim respondió HTTP ${r.status}`);
    return r.json();
  });
  cola = turno.catch(() => {});
  const filas = await turno;
  if (!Array.isArray(filas)) throw new Error('Respuesta de Nominatim inesperada');
  const vistos = new Set();
  const v = [];
  for (const f of filas) {
    const lon = Number(f.lon), lat = Number(f.lat);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    if (caja && (lon < caja[0] || lon > caja[2] || lat < caja[1] || lat > caja[3])) continue;
    const a = f.address ?? {};
    const etiqueta = String(f.name || String(f.display_name ?? '').split(',')[0] || q).slice(0, 80);
    const detalle = [a.neighbourhood ?? a.quarter ?? a.suburb, a.neighbourhood || a.quarter ? a.suburb : null].filter(Boolean).join(' · ').slice(0, 80);
    const id = `${sinTildes(etiqueta)}|${sinTildes(detalle)}`;
    if (vistos.has(id)) continue;
    vistos.add(id);
    v.push({ etiqueta, detalle, lon: +lon.toFixed(5), lat: +lat.toFixed(5), clase: String(f.class ?? f.category ?? '') });
    if (v.length === 5) break;
  }
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
  cache.set(k, { t: Date.now(), v });
  return v;
}

/** Solo para pruebas. */
export function olvidarLugares() { cache.clear(); ultima = 0; }
