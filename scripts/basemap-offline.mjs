// Fondo de calles sin internet: extrae del build público de Protomaps (datos © OpenStreetMap, ODbL)
// solo las teselas vectoriales del recuadro del territorio y las guarda en data/basemap/{z}/{x}/{y}.mvt.
// La carpeta está en .gitignore. Uso:  node scripts/basemap-offline.mjs [AAAAMMDD] [zoom_max]
// Por defecto: el último build publicado y zoom máximo 15. Lee la caja de territorios/<TERRITORIO>.json.
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { PMTiles, FetchSource } from 'pmtiles';

const ROOT = path.resolve(import.meta.dirname, '..');
const terr = JSON.parse(await fs.readFile(path.join(ROOT, 'territorios', `${process.env.TERRITORIO || 'barranquilla'}.json`), 'utf8'));
const [minLon, minLat, maxLon, maxLat] = terr.validacion.caja_municipio;
const zMax = Number(process.argv[3] || 15);

let build = process.argv[2];
if (!build) {
  const lista = await (await fetch('https://build-metadata.protomaps.dev/builds.json')).json();
  build = lista.at(-1).key.replace('.pmtiles', '');
}
const url = `https://build.protomaps.com/${build}.pmtiles`;
const p = new PMTiles(new FetchSource(url));
const h = await p.getHeader();
const OUT = path.join(ROOT, 'data', 'basemap');

const lon2x = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const lat2y = (lat, z) => { const r = (lat * Math.PI) / 180; return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z); };

let n = 0, bytes = 0;
for (let z = 0; z <= Math.min(zMax, h.maxZoom); z++) {
  const [x0, x1] = [lon2x(minLon, z), lon2x(maxLon, z)];
  const [y0, y1] = [lat2y(maxLat, z), lat2y(minLat, z)];
  const trabajos = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) trabajos.push([x, y]);
  // De a 8 peticiones a la vez para no cargar el servidor de Protomaps.
  for (let i = 0; i < trabajos.length; i += 8) {
    await Promise.all(trabajos.slice(i, i + 8).map(async ([x, y]) => {
      const t = await p.getZxy(z, x, y);
      if (!t?.data) return;
      let buf = Buffer.from(t.data);
      if (buf[0] === 0x1f && buf[1] === 0x8b) buf = zlib.gunzipSync(buf);
      const f = path.join(OUT, String(z), String(x), `${y}.mvt`);
      await fs.mkdir(path.dirname(f), { recursive: true });
      await fs.writeFile(f, buf);
      n++; bytes += buf.length;
    }));
  }
  process.stdout.write(`z${z}: ${trabajos.length} teselas\n`);
}
await fs.writeFile(path.join(OUT, 'fuente.json'), JSON.stringify({
  build, url, caja: [minLon, minLat, maxLon, maxLat], zoom_max: Math.min(zMax, h.maxZoom), teselas: n, bytes,
  atribucion: '© OpenStreetMap contributors (ODbL) · Protomaps', generado: new Date().toISOString(),
}, null, 2));
console.log(`Listo: ${n} teselas, ${(bytes / 1e6).toFixed(1)} MB en ${OUT} (build ${build}).`);
