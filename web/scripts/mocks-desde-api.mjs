// Refresca src/mocks/*.json con las respuestas de la API real (http://localhost:4321), para que el respaldo
// sin API muestre las mismas cifras que la demo. Uso: node scripts/mocks-desde-api.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/mocks');
const BASE = process.env.API ?? 'http://localhost:4321';
const get = async (r) => {
  const res = await fetch(BASE + r, { headers: { 'X-Rol': 'funcionario' } });
  if (!res.ok) throw new Error(`${r}: HTTP ${res.status}`);
  return res.json();
};
const pares = { inmuebles: '/api/inmuebles', plan: '/api/plan', indicadores: '/api/indicadores', zonas: '/api/zonas', modelo: '/api/modelo' };
for (const [n, r] of Object.entries(pares)) {
  const d = await get(r);
  await fs.writeFile(path.join(OUT, `${n}.json`), JSON.stringify(d));
  console.log(n, Array.isArray(d) ? d.length : 'ok');
}
