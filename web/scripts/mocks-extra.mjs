// Genera mocks extra (lluvia y consentimiento por zona) leyendo data/sample (solo lectura).
// Sirven para que la interfaz funcione sin API. No contienen datos personales: solo conteos.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv } from '../../server/datos/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const SAMPLE = path.resolve(here, '../../data/sample');
const OUT = path.resolve(here, '../src/mocks');
const leer = async (f) => parseCsv(await fs.readFile(path.join(SAMPLE, f), 'utf8'));

const [estaciones, lluvia, hogares, inmuebles] = await Promise.all(
  ['estaciones_lluvia.csv', 'lluvia_horaria_sep2026.csv', 'hogares.csv', 'inmuebles.csv'].map(leer));

const horas = [...new Set(lluvia.map((r) => r.fecha_hora))].sort();
const serie = {};
for (const e of estaciones) serie[e.id_estacion] = horas.map(() => 0);
const idx = new Map(horas.map((h, i) => [h, i]));
for (const r of lluvia) serie[r.id_estacion][idx.get(r.fecha_hora)] = Number(r.lluvia_mm) || 0;
await fs.writeFile(path.join(OUT, 'lluvia.json'), JSON.stringify({
  estaciones: estaciones.map((e) => ({ id: e.id_estacion, nombre: e.nombre, zonas: e.zonas_cubiertas.split(',').map((s) => s.trim()) })),
  horas, serie,
}));

const zonaDe = new Map(inmuebles.map((r) => [r.id_inmueble, r.id_zona]));
const notif = {};
for (const h of hogares) {
  const z = zonaDe.get(h.id_inmueble); if (!z) continue;
  const n = (notif[z] ??= { enviados: 0, omitidos_sin_consentimiento: 0, canales: {} });
  if (h.acepta_notificaciones === 'True') { n.enviados++; n.canales[h.canal_contacto_preferido] = (n.canales[h.canal_contacto_preferido] ?? 0) + 1; }
  else n.omitidos_sin_consentimiento++;
}
await fs.writeFile(path.join(OUT, 'notificaciones.json'), JSON.stringify(notif));
console.log('mocks extra:', horas.length, 'horas,', Object.keys(notif).length, 'zonas con hogares');
