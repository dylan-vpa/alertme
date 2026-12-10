// Descarga capas abiertas reales de Barranquilla (Alcaldía Distrital) y las deja en web/public/abiertos como GeoJSON liviano.
// Uso: node scripts/datos-barranquilla.mjs      Fuentes y licencias: docs/datos-abiertos-barranquilla.md
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

const BASE = 'https://services3.arcgis.com/oGYAc07w6wsvgUYr/arcgis/rest/services';
const CAPAS = [
  { archivo: 'arroyos-barranquilla.geojson', url: `${BASE}/Arroyos/FeatureServer/1`, campos: { CODIGO: 'codigo', NOMBRE: 'nombre', TIPO_ESTAD: 'estado', CUENCA: 'cuenca', SECCION: 'seccion', LONGIT_M: 'longitud_m' } },
  { archivo: 'barrios-barranquilla.geojson', url: `${BASE}/Mapa_Capas_POT_WFL1/FeatureServer/0`, campos: { NOMBRE: 'nombre', LOCALIDAD: 'localidad', AREA_HAS: 'area_ha' } },
];
const destino = path.resolve(import.meta.dirname, '../web/public/abiertos');
await mkdir(destino, { recursive: true });
const redondear = (c) => (typeof c[0] === 'number' ? [Math.round(c[0] * 1e5) / 1e5, Math.round(c[1] * 1e5) / 1e5] : c.map(redondear));

for (const capa of CAPAS) {
  const features = [];
  for (let desde = 0; ; desde += 1000) {
    const q = new URLSearchParams({ where: '1=1', outFields: Object.keys(capa.campos).join(','), outSR: '4326', f: 'geojson', resultOffset: String(desde), resultRecordCount: '1000' });
    const r = await fetch(`${capa.url}/query?${q}`);
    if (!r.ok) throw new Error(`${capa.archivo}: HTTP ${r.status}`);
    const lote = (await r.json()).features ?? [];
    features.push(...lote);
    if (lote.length < 1000) break;
  }
  const limpio = features.filter((f) => f.geometry).map((f) => ({
    type: 'Feature',
    properties: Object.fromEntries(Object.entries(capa.campos).map(([de, a]) => [a, typeof f.properties[de] === 'string' ? f.properties[de].trim() : f.properties[de]])),
    geometry: { type: f.geometry.type, coordinates: redondear(f.geometry.coordinates) },
  }));
  await writeFile(path.join(destino, capa.archivo), JSON.stringify({ type: 'FeatureCollection', features: limpio }));
  console.log(capa.archivo, limpio.length, 'elementos');
}
