// El build público (web/dist) no debe traer inmuebles ni hogares individuales: se descarga sin sesión.
// Solo se toleran los pocos ids de ejemplo escritos en la interfaz (sugerencias del chat), sin coordenadas ni datos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const DIST = path.resolve('web/dist');
const archivos = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? archivos(path.join(d, e.name)) : [path.join(d, e.name)]);

test('web/dist no contiene registros de inmuebles ni hogares', { skip: !fs.existsSync(DIST) && 'sin build (npm run build)' }, () => {
  const ids = new Set();
  for (const f of archivos(DIST).filter((f) => /\.(js|json|html|map)$/.test(f))) {
    const s = fs.readFileSync(f, 'utf8');
    const rel = path.relative(DIST, f);
    assert.doesNotMatch(s, /id_inmueble["']?\s*:\s*["']INM-/, `${rel} trae registros de inmuebles`);
    assert.doesNotMatch(s, /id_hogar["']?\s*:\s*["']/, `${rel} trae registros de hogares`);
    assert.doesNotMatch(s, /INM-\d+[^\n]{0,200}?["']?(lat|lon|latitud|longitud)["']?\s*:\s*-?\d/, `${rel} trae coordenadas de inmuebles`);
    for (const m of s.matchAll(/INM-\d{3,}/g)) ids.add(m[0]);
  }
  assert.ok(ids.size <= 5, `demasiados ids de inmueble en el build: ${ids.size}`);
});
