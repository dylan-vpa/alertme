// Genera src/mocks/agregados-zona.json y agregados-barrio.json a partir de src/mocks/inmuebles.json.
// Son el único respaldo que usa el rol público: solo conteos por zona o barrio, ningún inmueble individual.
// Uso: node scripts/mocks-agregados.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MOCKS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/mocks');
const xs = JSON.parse(await fs.readFile(path.join(MOCKS, 'inmuebles.json'), 'utf8'));
for (const por of ['zona', 'barrio']) {
  const m = new Map();
  for (const x of xs) {
    const k = por === 'barrio' ? x.barrio : x.id_zona;
    const a = m.get(k) ?? { clave: k, inmuebles: 0, personas: 0, por_nivel: { critico: 0, alto: 0, medio: 0, bajo: 0 } };
    a.inmuebles++; a.personas += x.num_personas; a.por_nivel[x.nivel]++;
    m.set(k, a);
  }
  const out = [...m.values()].sort((a, b) => a.clave.localeCompare(b.clave, 'es'));
  await fs.writeFile(path.join(MOCKS, `agregados-${por}.json`), JSON.stringify(out));
  console.log(por, out.length);
}
