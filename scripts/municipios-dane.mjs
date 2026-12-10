// Límites municipales del Atlántico (DANE, MGN 2025) para el contraste de la muestra (server/datos/contraste.js).
// Fuente: ytolosa/mapas-colombia (datos CC BY 4.0), fijado a un commit para que el archivo sea reproducible.
// Uso: node scripts/municipios-dane.mjs  → web/public/abiertos/municipios-atlantico.geojson
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const COMMIT = 'b54e57b441fbe1d553441c75af6184e58b5304d2';
const URL = `https://raw.githubusercontent.com/ytolosa/mapas-colombia/${COMMIT}/output/geojson/col_municipios_real_municipal.geojson`;
const DEPARTAMENTO = '08'; // Atlántico (DIVIPOLA)
const ATRIBUCION = 'Cartografía: Marco Geoestadístico Nacional 2025, DANE (Fuente: Departamento Administrativo Nacional de Estadística: www.dane.gov.co). ' +
  'Simplificación: https://github.com/ytolosa/mapas-colombia, CC BY 4.0.';
const SALIDA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../web/public/abiertos/municipios-atlantico.geojson');

const r = await fetch(URL);
if (!r.ok) throw new Error(`No se pudo descargar ${URL}: ${r.status}`);
const g = await r.json();
const redondear = (c) => (typeof c[0] === 'number' ? [+c[0].toFixed(5), +c[1].toFixed(5)] : c.map(redondear));
const features = g.features.filter((f) => f.properties.divipola_dep === DEPARTAMENTO).map((f) => ({
  type: 'Feature',
  properties: { divipola: f.properties.divipola_mun, nombre: f.properties.mpio_nombre, departamento: f.properties.dpto_nombre, area_km2: f.properties.area_km2 },
  geometry: { type: f.geometry.type, coordinates: redondear(f.geometry.coordinates) },
}));
await fs.writeFile(SALIDA, JSON.stringify({ type: 'FeatureCollection', atribucion: ATRIBUCION, features }));
console.log(`${features.length} municipios → ${path.relative(process.cwd(), SALIDA)}`);
