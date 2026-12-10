// Descarga las vías con nombre del municipio desde OpenStreetMap (Overpass) y arma el índice local de calles
// que usa el geocodificador (server/geo/calles.js): data/calles/<territorio>.json.gz.
//
//   node scripts/calles-osm.mjs            # territorio de TERRITORIO (por defecto barranquilla)
//
// Con el índice en disco, una dirección con nomenclatura («Calle 60 # 28-12») se ubica en este equipo, sin red
// y sin enviar la dirección a ningún servicio. Datos © OpenStreetMap contributors (ODbL).
// La petición a Overpass solo lleva el nombre del municipio y su caja: ningún dato personal.
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { cargarTerritorio } from '../server/datos/index.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const SERVIDORES = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const AGENTE = 'AlertMe-demo/0.1 (indice de calles)';

const t = await cargarTerritorio();
const caja = t.validacion?.caja_municipio;
if (!Array.isArray(caja) || caja.length !== 4) throw new Error(`territorios/${t.id}.json no tiene validacion.caja_municipio`);
const [minLon, minLat, maxLon, maxLat] = caja;
const nombre = String(t.municipio).replace(/["\\]/g, '');
const consulta = `[out:json][timeout:120];
area["boundary"="administrative"]["admin_level"="6"]["name"="${nombre}"]->.m;
way["highway"]["name"](area.m)(${minLat},${minLon},${maxLat},${maxLon});
out tags geom qt;`;

let crudo = null;
for (const url of SERVIDORES) {
  for (let intento = 1; intento <= 3 && !crudo; intento++) {
    try {
      process.stdout.write(`Overpass ${new URL(url).host} (intento ${intento})… `);
      const r = await fetch(url, { method: 'POST', headers: { 'User-Agent': AGENTE, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ data: consulta }), signal: AbortSignal.timeout(150_000), redirect: 'error' });
      const txt = await r.text();
      if (!r.ok || !txt.trimStart().startsWith('{')) throw new Error(`HTTP ${r.status}`);
      const j = JSON.parse(txt);
      if (!Array.isArray(j.elements) || !j.elements.length) throw new Error('respuesta vacía');
      crudo = j;
      console.log(`${j.elements.length} tramos`);
    } catch (e) {
      console.log(`falló (${e.message})`);
      await new Promise((ok) => setTimeout(ok, 4000 * intento));
    }
  }
  if (crudo) break;
}
if (!crudo) { console.error('No se pudo descargar de Overpass. Intente más tarde.'); process.exit(1); }

// Una entrada por nombre de vía: todas sus líneas, con 5 decimales (cerca de 1 m).
const r5 = (x) => Math.round(x * 1e5) / 1e5;
const vias = new Map();
for (const e of crudo.elements) {
  const n = String(e.tags?.name ?? '').replace(/\s+/g, ' ').trim();
  if (!n || !Array.isArray(e.geometry) || e.geometry.length < 2) continue;
  const linea = [];
  for (const p of e.geometry) {
    const q = [r5(p.lon), r5(p.lat)];
    const u = linea[linea.length - 1];
    if (!u || u[0] !== q[0] || u[1] !== q[1]) linea.push(q);
  }
  if (linea.length < 2) continue;
  if (!vias.has(n)) vias.set(n, { n, a: new Set(), l: [] });
  const v = vias.get(n);
  v.l.push(linea);
  for (const k of ['alt_name', 'official_name', 'loc_name', 'old_name']) {
    for (const alt of String(e.tags?.[k] ?? '').split(';')) if (alt.trim() && alt.trim() !== n) v.a.add(alt.replace(/\s+/g, ' ').trim());
  }
}
const salida = {
  territorio: t.id, municipio: t.municipio,
  fuente: 'OpenStreetMap (Overpass API)', licencia: 'ODbL 1.0 · © OpenStreetMap contributors',
  fecha_osm: crudo.osm3s?.timestamp_osm_base ?? null, generado: new Date().toISOString(),
  vias: [...vias.values()].sort((a, b) => a.n.localeCompare(b.n, 'es', { numeric: true })).map((v) => ({ n: v.n, ...(v.a.size ? { a: [...v.a] } : {}), l: v.l })),
};
const dir = path.join(ROOT, 'data', 'calles');
await fs.mkdir(dir, { recursive: true });
const archivo = path.join(dir, `${t.id}.json.gz`);
const gz = zlib.gzipSync(JSON.stringify(salida), { level: 9 });
await fs.writeFile(archivo, gz);
console.log(`${salida.vias.length} vías con nombre → ${path.relative(ROOT, archivo)} (${(gz.length / 1024).toFixed(0)} KB)`);
